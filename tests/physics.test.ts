import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  VehiclePhysics,
  TRACTOR_MASS_KG,
  EMPTY_TRAILER_MASS_KG,
} from "../src/physics/vehiclePhysics";
import {
  IDLE_RPM,
  dieselTorqueNm,
  GEAR_RATIOS,
} from "../src/physics/drivetrainModel";
import {
  testObbSat,
  resolveVehicleObbCollision,
  type Obb2D,
} from "../src/physics/obbCollision";
import {
  applySteeringCurve,
  DEFAULT_GAMEPAD_DEADZONE,
  DEFAULT_STEERING_NON_LINEARITY,
} from "../src/physics/steeringCurve";

const FLAT = () => 0;

function runSteps(
  phys: VehiclePhysics,
  seconds: number,
  fps: number,
  input: { throttle: number; brake: number; steer: number; handbrake: boolean },
  getGroundHeight: (x: number, z: number) => number = FLAT,
  obstacles?: readonly Obb2D[],
) {
  const dt = 1 / fps;
  const count = Math.round(seconds * fps);
  let snap = phys.getSnapshot();
  for (let i = 0; i < count; i++) {
    snap = phys.step(dt, input, { offroad: false, wrongWay: false, getGroundHeight, obstacles });
  }
  return snap;
}

describe("Phase 2: 12-Speed Heavy Diesel Drivetrain & Longitudinal Grade Physics", () => {
  it("idles strictly at 625 RPM in Neutral and delivers 2,250 Nm peak torque across 1,000–1,450 RPM", () => {
    const phys = new VehiclePhysics();
    phys.setPose(0, 0, 0, FLAT);
    const snap = runSteps(phys, 1.0, 60, { throttle: 0, brake: 0, steer: 0, handbrake: false });
    assert.equal(snap.gear, "N");
    assert.equal(snap.rpm, IDLE_RPM);
    assert.equal(dieselTorqueNm(1000), 2250);
    assert.equal(dieselTorqueNm(1250), 2250);
    assert.equal(dieselTorqueNm(1450), 2250);
    assert.equal(GEAR_RATIOS[1], 14.94);
    assert.equal(GEAR_RATIOS[11], 1.0);
    assert.equal(GEAR_RATIOS[12], 0.78);
  });

  it("upshifts progressively 1 -> 12 on flat highway and settles cleanly in A12 overdrive", () => {
    const phys = new VehiclePhysics();
    phys.setCargoMassTonnes(14);
    phys.setPose(0, 0, 0, FLAT);
    const gearsVisited = new Set<number>();
    for (let i = 0; i < 60 * 50; i++) {
      const s = phys.step(
        1 / 60,
        { throttle: 1, brake: 0, steer: 0, handbrake: false },
        { offroad: false, wrongWay: false, getGroundHeight: FLAT },
      );
      if (s.gearIndex > 0) gearsVisited.add(s.gearIndex);
    }
    const end = phys.getSnapshot();
    assert.ok(gearsVisited.has(1), "should launch in low gear 1 when loaded");
    assert.ok(gearsVisited.size >= 10, `expected progressive upshifts through 12 gears, saw ${[...gearsVisited]}`);
    assert.equal(end.gear, "A12", `expected final cruise gear A12, got ${end.gear} at ${end.speedKmh.toFixed(1)} km/h`);
    assert.ok(end.speedKmh >= 85 && end.speedKmh <= 92, `expected governed cruise near 90 km/h, got ${end.speedKmh.toFixed(1)}`);
  });

  it("forces downshift (gear <= 7) on +7.5% climb with 28 t load and climbs noticeably slower than 0 t bobtail", () => {
    const climb75 = (_x: number, z: number) => z * 0.075;

    // 0 t bobtail tractor (8.5 t)
    const bobtail = new VehiclePhysics();
    bobtail.setCargoMassTonnes(0);
    bobtail.setPose(0, 0, 0, climb75);
    bobtail.toggleCoupling(); // uncouple -> bobtail!
    bobtail.setSpeedMps(60 / 3.6);
    const bobSnap = runSteps(bobtail, 30, 60, { throttle: 1, brake: 0, steer: 0, handbrake: false }, climb75);

    // 28 t heavy loaded rig (43.3 t GCW)
    const heavy = new VehiclePhysics();
    heavy.setCargoMassTonnes(28);
    heavy.setPose(0, 0, 0, climb75);
    heavy.setSpeedMps(60 / 3.6);
    const heavySnap = runSteps(heavy, 30, 60, { throttle: 1, brake: 0, steer: 0, handbrake: false }, climb75);

    assert.equal(bobSnap.totalMassTonnes, TRACTOR_MASS_KG / 1000);
    assert.equal(heavySnap.totalMassTonnes, (TRACTOR_MASS_KG + EMPTY_TRAILER_MASS_KG + 28000) / 1000);
    assert.ok(heavySnap.gearIndex >= 5 && heavySnap.gearIndex <= 7,
      `expected heavy 28t +7.5% climb in gears 5..7, got ${heavySnap.gear} (${heavySnap.speedKmh.toFixed(1)} km/h)`);
    assert.ok(bobSnap.speedKmh > heavySnap.speedKmh + 30,
      `expected 0t bobtail (${bobSnap.speedKmh.toFixed(1)} km/h) much faster than 28t rig (${heavySnap.speedKmh.toFixed(1)} km/h)`);
    assert.ok(heavySnap.pitch > 0.06, `expected nose-up climb pitch > 0.06 rad, got ${heavySnap.pitch.toFixed(4)}`);
  });

  it("supports Sequential Manual shifting (R2 <-> R1 <-> N <-> 1..12) and blocks accidental reverse while moving forward", () => {
    const phys = new VehiclePhysics();
    phys.setTransmissionMode("sequential");
    phys.setPose(0, 0, 0, FLAT);
    assert.equal(phys.getSnapshot().gear, "N");
    assert.equal(phys.shiftUp(), true);
    assert.equal(phys.getSnapshot().gear, "M1");
    runSteps(phys, 2.5, 60, { throttle: 1, brake: 0, steer: 0, handbrake: false });
    assert.ok(phys.speed > 2.0);
    assert.equal(phys.shiftUp(), true);
    assert.equal(phys.getSnapshot().gear, "M2");

    // Shift back down to N, then verify shifting into R1 is blocked while rolling > 5 km/h forward
    phys.shiftDown(); // M1
    phys.shiftDown(); // N
    assert.equal(phys.shiftDown(), false, "should block R1 engagement while moving forward > 5 km/h");
  });
});

describe("Phase 2: Retarder, Air Brakes, Brake-Hold Latch, Handbrake & Cruise Control", () => {
  it("Retarder Stage 3 controls -7.5% descent with 28 t load without draining air vs Stage 0 runaway", () => {
    const descent75 = (_x: number, z: number) => -z * 0.075;

    const runDescent = (stage: 0 | 2 | 3) => {
      const p = new VehiclePhysics();
      p.setCargoMassTonnes(28);
      p.setPose(0, 0, 0, descent75);
      p.setSpeedMps(50 / 3.6);
      p.setRetarderStage(stage);
      const startAir = p.drivetrain.airPressureBar;
      const snap = runSteps(p, 20, 60, { throttle: 0, brake: 0, steer: 0, handbrake: false }, descent75);
      return { snap, startAir };
    };

    const r0 = runDescent(0);
    const r2 = runDescent(2);
    const r3 = runDescent(3);

    assert.ok(r0.snap.speedKmh > 78, `Stage 0 should accelerate away on -7.5% grade, got ${r0.snap.speedKmh.toFixed(1)} km/h`);
    assert.ok(r2.snap.speedKmh >= 42 && r2.snap.speedKmh <= 58, `Stage 2 should hold ~45-55 km/h, got ${r2.snap.speedKmh.toFixed(1)} km/h`);
    assert.ok(r3.snap.speedKmh <= 50 && r3.snap.speedKmh >= 28, `Stage 3 should hold controlled speed, got ${r3.snap.speedKmh.toFixed(1)} km/h`);
    assert.ok(r3.snap.airPressureBar >= r3.startAir - 0.05, `Retarder must not drain air reservoir (start=${r3.startAir}, end=${r3.snap.airPressureBar})`);
  });

  it("Brake-hold stop latch halts at 0.0 km/h with zero reverse creep, and Handbrake holds 0.0 km/h on 8% hill", () => {
    const phys = new VehiclePhysics();
    phys.setCargoMassTonnes(20);
    phys.setPose(0, 0, 0, FLAT);
    phys.setSpeedMps(45 / 3.6);

    // Hold full brake continuously for 6 seconds: speed must NEVER go negative!
    for (let i = 0; i < 60 * 6; i++) {
      const s = phys.step(
        1 / 60,
        { throttle: 0, brake: 1, steer: 0, handbrake: false },
        { offroad: false, wrongWay: false, getGroundHeight: FLAT },
      );
      assert.ok(s.speed >= 0, `crept backwards (${s.speed.toFixed(4)} m/s) while holding service brake`);
    }
    assert.equal(phys.getSnapshot().speedKmh, 0);
    assert.equal(phys.getSnapshot().gear, "N");

    // Releasing brake disarms latch; re-pressing engages R1 smoothly
    runSteps(phys, 0.25, 60, { throttle: 0, brake: 0, steer: 0, handbrake: false });
    const rev = runSteps(phys, 1.5, 60, { throttle: 0, brake: 1, steer: 0, handbrake: false });
    assert.ok(rev.speed < -0.5, `expected reverse after brake release & re-press, got ${rev.speed}`);
    assert.equal(rev.gear, "R1");

    // Handbrake holds 28 t loaded rig solidly at 0.0 km/h on an 8% hill!
    const hill8 = (_x: number, z: number) => z * 0.08;
    const hillTruck = new VehiclePhysics();
    hillTruck.setCargoMassTonnes(28);
    hillTruck.setPose(0, 0, 0, hill8);
    const startZ = hillTruck.z;
    const parked = runSteps(hillTruck, 5.0, 60, { throttle: 0, brake: 0, steer: 0, handbrake: true }, hill8);
    assert.equal(parked.speedKmh, 0);
    assert.ok(Math.abs(parked.z - startZ) < 0.01, `handbrake slipped on 8% grade: dz=${parked.z - startZ}`);
  });

  it("Cruise Control holds highway speed and cancels immediately on brake, handbrake, or retarder", () => {
    const phys = new VehiclePhysics();
    phys.setCargoMassTonnes(12);
    phys.setPose(0, 0, 0, FLAT);
    phys.setSpeedMps(70 / 3.6);
    assert.equal(phys.toggleCruise(), true);
    assert.equal(phys.drivetrain.cruiseTargetKmh, 70);

    const cruised = runSteps(phys, 6.0, 60, { throttle: 0, brake: 0, steer: 0, handbrake: false });
    assert.equal(cruised.cruiseEnabled, true);
    assert.ok(Math.abs(cruised.speedKmh - 70) < 2.5, `expected CC ~70 km/h, got ${cruised.speedKmh.toFixed(1)}`);

    // Cancel on manual retarder engagement
    phys.retarderUp();
    assert.equal(phys.drivetrain.cruiseEnabled, false, "retarder should immediately cancel cruise control");

    // Re-enable and verify cancel on service brake
    phys.setRetarderStage(0);
    phys.setSpeedMps(70 / 3.6);
    assert.equal(phys.toggleCruise(), true);
    const braked = runSteps(phys, 0.2, 60, { throttle: 0, brake: 0.4, steer: 0, handbrake: false });
    assert.equal(braked.cruiseEnabled, false, "service brake must immediately cancel cruise control");
  });
});

describe("Phase 2: Physical 3D Fifth-Wheel Coupling & Uncoupling", () => {
  it("uncouples trailer at ground height, switches to bobtail mass, rejects misaligned/far couple, and recouples within tolerance", () => {
    const gentleHill = (_x: number, z: number) => 14 + z * 0.02;
    const phys = new VehiclePhysics();
    phys.setCargoMassTonnes(28);
    phys.setPose(10, 20, 0, gentleHill);

    assert.equal(phys.coupled, true);
    assert.equal(phys.getSnapshot().totalMassTonnes, 43.3);

    // Uncouple at standstill
    const unc = phys.toggleCoupling();
    assert.equal(unc.ok, true);
    assert.equal(unc.action, "uncoupled");
    assert.equal(phys.coupled, false);
    assert.equal(phys.getSnapshot().totalMassTonnes, 8.5, "bobtail mass must drop to tractor dry mass (8.5 t)");

    const parkedKingpinX = phys.trailerKingpinX;
    const parkedKingpinZ = phys.trailerKingpinZ;
    const parkedGroundY = gentleHill(parkedKingpinX, parkedKingpinZ);

    // Drive bobtail forward ~8 metres while landing gear extends to 1.0
    const bobDriven = runSteps(phys, 2.5, 60, { throttle: 0.7, brake: 0, steer: 0, handbrake: false }, gentleHill);
    assert.ok(bobDriven.landingGearDeploy > 0.95, `expected landing gear fully extended, got ${bobDriven.landingGearDeploy}`);
    assert.ok(Math.hypot(phys.x - 10, phys.z - 20) > 4.0, "bobtail tractor should pull forward freely");
    assert.equal(phys.trailerKingpinX, parkedKingpinX, "parked trailer must not move when tractor pulls away");
    assert.equal(phys.trailerKingpinZ, parkedKingpinZ);
    assert.ok(Math.abs(phys.trailerY - parkedGroundY) < 0.05, "parked trailer must stay planted at exact ground elevation");

    // Stop bobtail far from trailer -> coupling must fail with "too_far"
    phys.setSpeedMps(0);
    const farAttempt = phys.toggleCoupling();
    assert.equal(farAttempt.ok, false);
    assert.equal(farAttempt.reason, "too_far");

    // Move tractor under kingpin but rotated 45° off -> coupling must fail with "misaligned"
    phys.setPose(10, 20, (45 * Math.PI) / 180, gentleHill, true);
    const misAttempt = phys.toggleCoupling();
    assert.equal(misAttempt.ok, false);
    assert.equal(misAttempt.reason, "misaligned");

    // Align tractor within coupling tolerance (0.4 m offset, 8° yaw diff) -> coupling succeeds!
    phys.setPose(10.2, 20.3, (8 * Math.PI) / 180, gentleHill, true);
    const check = phys.checkCouplingStatus();
    assert.equal(check.canCouple, true);
    const rec = phys.toggleCoupling();
    assert.equal(rec.ok, true);
    assert.equal(rec.action, "coupled");
    assert.equal(phys.coupled, true);
    assert.equal(phys.getSnapshot().totalMassTonnes, 43.3, "recoupling must restore full trailer + cargo mass");

    // Landing gear smoothly retracts back to 0 after recoupling
    const retracted = runSteps(phys, 1.5, 60, { throttle: 0, brake: 0, steer: 0, handbrake: true }, gentleHill);
    assert.ok(retracted.landingGearDeploy < 0.05, `expected landing gear retracted, got ${retracted.landingGearDeploy}`);
  });
});

describe("Phase 2: 3D OBB SAT Glancing Collisions & Dynamic Props", () => {
  it("deflects a 15° shallow wall graze smoothly preserving >65% tangential speed with zero wall penetration", () => {
    const wall: Obb2D = { cx: 3.0, cz: 20, halfW: 0.5, halfL: 45, yaw: 0, kind: "guardrail" };
    const phys = new VehiclePhysics();
    phys.setPose(-0.2, 0, (15 * Math.PI) / 180, FLAT);
    phys.setSpeedMps(60 / 3.6);

    let contacted = false;
    let speedBefore = 0;
    let speedRightAfter = 0;

    for (let i = 0; i < 60 * 2.5; i++) {
      const pre = phys.speed;
      const snap = phys.step(
        1 / 60,
        { throttle: 0, brake: 0, steer: 0, handbrake: false },
        { offroad: false, wrongWay: false, getGroundHeight: FLAT, obstacles: [wall] },
      );
      if (snap.hitSomething && !contacted) {
        contacted = true;
        speedBefore = pre;
        speedRightAfter = snap.speed;
      }
      // Verify ZERO wall penetration after every single frame!
      const sat = testObbSat(phys.getTractorObb(), wall);
      assert.equal(sat.hit, false, `tractor OBB penetrated wall at frame ${i} (depth=${sat.depth.toFixed(3)})`);
    }

    assert.equal(contacted, true, "truck must contact guardrail along 15° trajectory");
    const retention = speedRightAfter / speedBefore;
    assert.ok(retention > 0.65, `expected >65% tangential speed retained on 15° graze, got ${(retention * 100).toFixed(1)}%`);
    assert.ok(phys.getSnapshot().speedKmh > 38, `truck should keep gliding freely after graze, got ${phys.getSnapshot().speedKmh.toFixed(1)} km/h`);
  });

  it("applies realistic deceleration & impactKmh on a head-on wall collision", () => {
    const box: Obb2D = { cx: 0, cz: 0, halfW: 1.28, halfL: 3.45, yaw: 0 };
    const wall: Obb2D = { cx: 0, cz: 3.9, halfW: 6, halfL: 0.6, yaw: 0, kind: "building" };
    const res = resolveVehicleObbCollision(box, 50 / 3.6, wall);
    assert.equal(res.hit, true);
    assert.equal(res.isGlancing, false);
    assert.ok(res.impactKmh >= 48, `expected ~50 km/h head-on closing speed, got ${res.impactKmh.toFixed(1)}`);
    assert.ok(res.newSpeed <= 0, `head-on hit must arrest forward motion, got ${res.newSpeed}`);
  });

  it("applies finite-mass deceleration (never backwards catapult) when hitting an oncoming passenger car", () => {
    const truck: Obb2D = { cx: 0, cz: 0, halfW: 1.28, halfL: 3.45, yaw: 0 };
    const sedan: Obb2D = { cx: -1.8, cz: 5.2, halfW: 1.06, halfL: 2.25, yaw: Math.PI, vx: 0, vz: -14, kind: "traffic" };
    const res = resolveVehicleObbCollision(truck, 10, sedan);
    assert.equal(res.hit, true);
    assert.ok(res.newSpeed > 2 && res.newSpeed < 10, `heavy rig should decelerate realistically, not catapult backwards (got ${res.newSpeed.toFixed(2)} m/s)`);
  });
});

describe("Phase 2: Fixed-120 Hz Determinism, Steering Non-Linearity & Turn-Signal Auto-Cancel", () => {
  it("produces frame-rate independent physics across 30 / 60 / 120 FPS", () => {
    const runAtFps = (fps: number) => {
      const p = new VehiclePhysics();
      p.setCargoMassTonnes(18);
      p.setPose(0, 0, 0, (_x, z) => z * 0.03);
      return runSteps(p, 4.0, fps, { throttle: 1, brake: 0, steer: 0, handbrake: false }, (_x, z) => z * 0.03);
    };
    const s30 = runAtFps(30);
    const s60 = runAtFps(60);
    const s120 = runAtFps(120);
    assert.ok(Math.abs(s30.z - s120.z) < 0.05, `30 vs 120 FPS drift: z30=${s30.z} z120=${s120.z}`);
    assert.ok(Math.abs(s60.speedKmh - s120.speedKmh) < 0.05, `60 vs 120 FPS drift: v60=${s60.speedKmh} v120=${s120.speedKmh}`);
  });

  it("verifies gamepad deadzone and non-linear power steering curve math", () => {
    const dz = DEFAULT_GAMEPAD_DEADZONE;
    const nl = DEFAULT_STEERING_NON_LINEARITY;
    assert.equal(applySteeringCurve(0, dz, nl), 0);
    assert.equal(applySteeringCurve(dz * 0.95, dz, nl), 0);
    assert.equal(applySteeringCurve(-dz * 0.95, dz, nl), 0);
    assert.equal(applySteeringCurve(1, dz, nl), 1);
    assert.equal(applySteeringCurve(-1, dz, nl), -1);

    const mid = applySteeringCurve(0.55, dz, nl);
    const midLin = applySteeringCurve(0.55, dz, 1.0);
    assert.ok(mid > 0 && mid < midLin, `non-linear mid deflection (${mid.toFixed(3)}) must be finer than linear (${midLin.toFixed(3)})`);
    assert.ok(Math.abs(applySteeringCurve(-0.55, dz, nl) + mid) < 1e-9, "curve must be strictly odd-symmetric");
  });

  it("auto-cancels left/right turn signal after steering >18° and returning to center, while hazards stay on", () => {
    const phys = new VehiclePhysics();
    phys.setPose(0, 0, 0, FLAT);
    phys.setSpeedMps(6.0);
    phys.toggleBlinker("left");
    assert.equal(phys.blinker, "left");

    // Steer left > 18° (steer = +1 -> steerAngle < -0.314 rad)
    runSteps(phys, 0.8, 60, { throttle: 0.2, brake: 0, steer: 1, handbrake: false });
    assert.ok(phys.steerAngle < -(18 * Math.PI) / 180, `expected steerAngle < -18 deg, got ${(phys.steerAngle * 180 / Math.PI).toFixed(1)}`);

    // Straighten wheel back to center -> blinker auto-cancels!
    runSteps(phys, 1.0, 60, { throttle: 0.2, brake: 0, steer: 0, handbrake: false });
    assert.equal(phys.blinker, "off", "left blinker must auto-cancel after completing >18° turn");

    // Hazards must NOT auto-cancel after a turn
    phys.toggleBlinker("hazard");
    runSteps(phys, 0.8, 60, { throttle: 0.2, brake: 0, steer: 1, handbrake: false });
    runSteps(phys, 1.0, 60, { throttle: 0.2, brake: 0, steer: 0, handbrake: false });
    assert.equal(phys.blinker, "hazard", "hazards must remain active through turns");
  });
});
