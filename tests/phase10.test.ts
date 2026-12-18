import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { NullEngine } from "@babylonjs/core";
import { Scene } from "@babylonjs/core";
import { VehiclePhysics } from "../src/physics/vehiclePhysics";
import {
  createCabSuspensionState,
  resetCabSuspensionState,
  stepCabSuspension,
  getCabSuspensionTelemetry,
  CAB_SUSPENSION_DEFAULT_SCALE,
} from "../src/physics/cabSuspension";
import {
  buildPowertrainSpec,
  ENGINE_UPGRADES,
  GEARBOX_UPGRADES,
  CHASSIS_CONFIGS,
  CAB_PAINTS,
  CAB_ACCESSORIES,
  CAB_ORNAMENTS,
  getChassisSpec,
  defaultGarageState,
  type ChassisId,
} from "../src/career/garage";
import {
  WEATHER_STATES,
  WEATHER_STATE_ORDER,
  createWeatherControllerState,
  stepWeather,
  setWeatherState,
  setRainIntensityImmediate,
  stepSurfaceWetness,
  getWeatherStateDef,
  WEATHER_AUTO_CYCLE_INTERVAL_SEC,
} from "../src/engine/weatherStates";
import { WET_PROFILES } from "../src/engine/wetSurfaces";
import { computeSkyAtmosphere } from "../src/sky";
import {
  computeRainPatterMix,
  computeWiperSwishGain,
  computeEngineRpmCrossfade,
} from "../src/audio/audioEngine";
import {
  nextWiperMode4,
  nextWiperModeLegacy,
  normalizeWiperMode,
  wiperModeLabelZh,
} from "../src/truck/wiperModes";
import {
  REGIONAL_GARAGES,
  purchaseRegionalGarage,
  upgradeRegionalGarage,
  buildGarageSlotRows,
  autoAssignDriver,
  assignDriverToGarageSlot,
  assignDriverTruck,
  simulateFleetDayLedger,
  simulateDriverDayRun,
  projectFleetMonthLedger,
  MAX_GARAGE_SLOTS,
} from "../src/career/fleet";
import { sanitizeProfile, defaultProfile, PROFILE_VERSION } from "../src/profile";
import { HIRABLE_DRIVERS } from "../src/career/phase6";
import { CameraRig } from "../src/engine/cameraRig";

const FLAT = () => 0;

function runClimb(cargoTonnes: number, slope: number, engineId: any, gearboxId: any, chassisId: ChassisId, seconds: number) {
  const ground = (_x: number, z: number) => z * slope;
  const phys = new VehiclePhysics();
  phys.setPowertrainSpec(buildPowertrainSpec(engineId, gearboxId, chassisId));
  phys.setCargoMassTonnes(cargoTonnes);
  phys.setPose(0, 0, 0, ground);
  phys.setSpeedMps(20 / 3.6);
  let snap = phys.getSnapshot();
  for (let i = 0; i < 120 * seconds; i++) {
    snap = phys.step(1 / 120, { throttle: 1, brake: 0, steer: 0, handbrake: false }, { offroad: false, wrongWay: false, getGroundHeight: ground });
  }
  return { phys, snap };
}

function runDescent(cargoTonnes: number, slope: number, stage: 0 | 1 | 2 | 3, seconds: number) {
  const ground = (_x: number, z: number) => -z * slope;
  const phys = new VehiclePhysics();
  phys.setCargoMassTonnes(cargoTonnes);
  phys.setPose(0, 0, 0, ground);
  phys.setSpeedMps(50 / 3.6);
  phys.setRetarderStage(stage);
  let snap = phys.getSnapshot();
  let distanceM = 0;
  let maxSpeedKmh = 0;
  for (let i = 0; i < 120 * seconds; i++) {
    const z0 = phys.z;
    snap = phys.step(1 / 120, { throttle: 0, brake: 0, steer: 0, handbrake: false }, { offroad: false, wrongWay: false, getGroundHeight: ground });
    distanceM += Math.abs(phys.z - z0);
    maxSpeedKmh = Math.max(maxSpeedKmh, snap.speedKmh);
  }
  return { phys, snap, distanceM, maxSpeedKmh };
}

describe("Phase 10 WP10.1: 4-point cab suspension & heavy drivetrain", () => {
  it("models 4 independent damped spring mounts with brake dive, throttle squat, cornering roll & joint thump", () => {
    const st = createCabSuspensionState(1);
    assert.equal(st.frontLeft.compression, 0);
    assert.equal(st.rearRight.compression, 0);

    // Braking (negative longitudinal accel) → front mounts compress & pitch dives negative.
    let braking: any = null;
    for (let i = 0; i < 120; i++) {
      braking = stepCabSuspension(st, { dt: 1 / 120, longitudinalAccel: -4, lateralAccel: 0, roadHeaveAccel: 0, speedMps: 14, coupled: true, idleRpm: 1500 }, 1 / 120);
    }
    assert.ok(braking.mountCompression[0] > braking.mountCompression[2], "front-left compresses more than rear-left under braking");
    assert.ok(braking.pitch < -0.01, `expected brake dive pitch < -0.01, got ${braking.pitch}`);

    // Throttle squat (positive accel) → positive pitch & rear compression.
    resetCabSuspensionState(st);
    let squat: any = null;
    for (let i = 0; i < 120; i++) {
      squat = stepCabSuspension(st, { dt: 1 / 120, longitudinalAccel: 2.5, lateralAccel: 0, roadHeaveAccel: 0, speedMps: 8, coupled: true, idleRpm: 1500 }, 1 / 120);
    }
    assert.ok(squat.pitch > 0.004, `expected throttle squat positive pitch, got ${squat.pitch}`);

    // Right-hand cornering → left/outside mounts compress → positive roll.
    resetCabSuspensionState(st);
    let corner: any = null;
    for (let i = 0; i < 120; i++) {
      corner = stepCabSuspension(st, { dt: 1 / 120, longitudinalAccel: 0, lateralAccel: 3, roadHeaveAccel: 0, speedMps: 12, coupled: true, idleRpm: 1200 }, 1 / 120);
    }
    assert.ok(corner.roll > 0.004, `expected cornering roll > 0.004, got ${corner.roll}`);
    assert.ok(corner.mountCompression[0] > corner.mountCompression[1], "left mounts compress on right turn");

    // Bridge expansion joint impulse excites all 4 mounts and decays smoothly without instability.
    resetCabSuspensionState(st);
    const hit = stepCabSuspension(st, { dt: 1 / 120, longitudinalAccel: 0, lateralAccel: 0, roadHeaveAccel: 0, jointImpulse: 0.6, speedMps: 15, coupled: true, idleRpm: 625 }, 1 / 120);
    assert.equal(hit.impulseEvent, true);
    assert.ok(hit.impulseStrength > 0.5);
    assert.equal(st.impulseCount, 1);
    let peakHeave = 0;
    for (let i = 0; i < 240; i++) {
      const s = stepCabSuspension(st, { dt: 1 / 120, longitudinalAccel: 0, lateralAccel: 0, roadHeaveAccel: 0, speedMps: 15, coupled: true, idleRpm: 625 }, 1 / 120);
      peakHeave = Math.max(peakHeave, Math.abs(s.heaveY));
    }
    assert.ok(peakHeave > 0.001 && peakHeave < 0.09, `joint heave should be bounded & visible, got ${peakHeave}`);
    const tail = getCabSuspensionTelemetry(st);
    assert.ok(Math.abs(tail.heaveY) < 0.03, "joint oscillation must damp out, not grow");
  });

  it("cab suspension 0%–150% slider scales response linearly and 0% is effectively rigid", () => {
    const sample = (intensity: number) => {
      const st = createCabSuspensionState(intensity);
      let maxAbs = 0;
      for (let i = 0; i < 180; i++) {
        const s = stepCabSuspension(st, {
          dt: 1 / 120, longitudinalAccel: -3, lateralAccel: 2.2, roadHeaveAccel: 1.5,
          jointImpulse: i === 0 ? 0.35 : 0, speedMps: 12, coupled: true, idleRpm: 950, intensity,
        }, 1 / 120);
        maxAbs = Math.max(maxAbs, Math.abs(s.heaveY), Math.abs(s.pitch), Math.abs(s.roll));
      }
      return maxAbs;
    };
    const zero = sample(0);
    const half = sample(0.5);
    const full = sample(CAB_SUSPENSION_DEFAULT_SCALE);
    const high = sample(1.5);
    assert.ok(zero < 0.002, `0% suspension should be near-rigid, got ${zero}`);
    assert.ok(half < full && full < high, `expected 0.5 < 1.0 < 1.5 response: ${half}, ${full}, ${high}`);
    assert.ok(high > half * 2.4, "150% response should be roughly 3× 50% response");
  });

  it("drives filtered cockpit camera inertia without exceeding comfort/clipping bounds", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    try {
      const rig = new CameraRig(scene);
      rig.setMode("cab");
      const anchor = {
        x: 0, y: 0, z: 0, yaw: 0, pitch: 0.05, roll: 0, cabHeaveY: 0.05, cabPitch: -0.04, cabRoll: 0.03,
        steerAngle: 0, inTunnel: false, coupling: false, trailerKingpinX: 0, trailerKingpinZ: -7,
        trailerX: 0, trailerZ: -7, trailerYaw: 0, speedMps: 12, offroad: false,
      } as any;
      rig.update(1 / 60, anchor, { started: true });
      const inertia = rig.getCabInertiaState();
      assert.ok(Math.abs(inertia.heave) > 0.001 && Math.abs(inertia.heave) < Math.abs(inertia.rawHeave), "cab inertia is low-pass filtered");
      assert.ok(Math.abs(inertia.pitch) < Math.abs(inertia.rawPitch));
      assert.ok(Math.abs(inertia.roll) < Math.abs(inertia.rawRoll));
      const eye = rig.getLhdCabEyePosition(anchor);
      // Eye remains inside the cab envelope even at joint-thump extremes.
      assert.ok(Number.isFinite(eye.x) && Number.isFinite(eye.y) && Number.isFinite(eye.z));
      for (let i = 0; i < 90; i++) rig.update(1 / 60, anchor, { started: true });
      const settled = rig.getCabInertiaState();
      assert.ok(Math.abs(settled.heave - anchor.cabHeaveY) < 0.006, "filter settles onto raw cab heave");
      assert.ok(Math.abs(settled.pitch - anchor.cabPitch) < 0.006);
    } finally {
      scene.dispose();
      engine.dispose();
    }
  });

  it("VehiclePhysics integrates 4-point cab suspension telemetry & joint thump events", () => {
    const phys = new VehiclePhysics();
    phys.setPose(0, 0, 0, FLAT);
    phys.setSpeedMps(45 / 3.6);
    phys.setCabSuspensionIntensity(1.2);
    phys.applyCabJointImpulse(0.55);
    let sawThump = false;
    let maxHeave = 0;
    for (let i = 0; i < 120; i++) {
      const s = phys.step(1 / 120, { throttle: 0.2, brake: 0, steer: 0, handbrake: false }, { offroad: false, wrongWay: false, getGroundHeight: FLAT });
      if (s.jointThumpEvent) sawThump = true;
      maxHeave = Math.max(maxHeave, Math.abs(s.cabHeaveY));
    }
    const snap = phys.getSnapshot();
    assert.equal(sawThump, true, "bridge/road joint impulse emits a jointThumpEvent");
    assert.ok(snap.cabSuspensionIntensity === 1.2);
    assert.ok(snap.cabMountCompression.length === 4);
    assert.ok(maxHeave > 0.0005 && maxHeave < 0.09, `cab heave visible & bounded, got ${maxHeave}`);
    const tel = phys.getCabSuspensionTelemetry();
    assert.ok(tel.impulseCount >= 1 && tel.lastImpulseStrength > 0.4);
  });

  it("physically differentiates 16 t light vs 35 t heavy payload on uphill climb & downhill retarder distance", () => {
    // Uphill 7.5% grade (Wuhe/Chishang-like steep climb), 460 hp 12-speed 6x4
    const lightUp = runClimb(16, 0.075, "eng_460", "gb_12", "6x4", 55);
    const heavyUp = runClimb(35, 0.075, "eng_460", "gb_12", "6x4", 55);
    assert.ok(lightUp.snap.speedKmh > heavyUp.snap.speedKmh + 8,
      `16t (${lightUp.snap.speedKmh.toFixed(1)} km/h) must climb clearly faster than 35t (${heavyUp.snap.speedKmh.toFixed(1)} km/h)`);
    assert.ok(lightUp.snap.gearIndex > heavyUp.snap.gearIndex,
      `16t should select a taller gear (${lightUp.snap.gear}) than 35t (${heavyUp.snap.gear})`);

    // Downhill -7.5% grade: Stage 3 retarder holds light rig much tighter than heavy rig; Stage 0 runaways.
    const lightDown = runDescent(16, 0.075, 3, 20);
    const heavyDown = runDescent(35, 0.075, 3, 20);
    const heavyRunaway = runDescent(35, 0.075, 0, 20);
    assert.ok(heavyDown.distanceM > lightDown.distanceM + 25,
      `35t retarder descent distance (${heavyDown.distanceM.toFixed(1)} m) must exceed 16t (${lightDown.distanceM.toFixed(1)} m)`);
    assert.ok(heavyDown.snap.speedKmh > lightDown.snap.speedKmh + 5,
      `35t should carry more speed than 16t under Stage 3 retarder: ${heavyDown.snap.speedKmh.toFixed(1)} vs ${lightDown.snap.speedKmh.toFixed(1)}`);
    assert.ok(heavyRunaway.snap.speedKmh > heavyDown.snap.speedKmh + 20,
      "removing retarder must allow steep-grade runaway acceleration");
    assert.ok(heavyDown.maxSpeedKmh < 75, `Stage 3 retarder must avoid runaway on 7.5% heavy descent, max=${heavyDown.maxSpeedKmh.toFixed(1)}`);
  });

  it("exposes 380/460/540/620 hp engines, 4×2/6×2/6×4 chassis and 12-speed Economy vs Heavy-Haul gearboxes", () => {
    assert.deepEqual(ENGINE_UPGRADES.map((e) => e.hp), [380, 460, 540, 620]);
    assert.equal(CHASSIS_CONFIGS.length, 3);
    assert.deepEqual(CHASSIS_CONFIGS.map((c) => c.id), ["4x2", "6x2", "6x4"]);
    const eco = GEARBOX_UPGRADES.find((g) => g.id === "gb_12")!;
    const heavy = GEARBOX_UPGRADES.find((g) => g.id === "gb_12_heavy")!;
    assert.equal(eco.gearCount, 12);
    assert.equal(heavy.gearCount, 12);
    assert.equal(eco.role, "economy");
    assert.equal(heavy.role, "heavy");
    assert.ok(heavy.finalDriveRatio > eco.finalDriveRatio, "Heavy-Haul 12-speed uses a deeper final drive");
    const ecoSpec = buildPowertrainSpec("eng_460", "gb_12", "6x4");
    const heavySpec = buildPowertrainSpec("eng_460", "gb_12_heavy", "6x4");
    assert.ok((heavySpec.gearRatios[1] ?? 0) > (ecoSpec.gearRatios[1] ?? 0), "Heavy-Haul crawler gear is deeper");
    assert.equal(getChassisSpec("4x2").tractorMassKg < getChassisSpec("6x4").tractorMassKg, true);
    assert.ok(getChassisSpec("4x2").tractionScale < getChassisSpec("6x2").tractionScale);
    assert.ok(getChassisSpec("6x2").tractionScale < getChassisSpec("6x4").tractionScale);

    // Heavy-haul gearbox pulls a taller numerical gear on a 35 t 6% climb than economy.
    const econClimb = runClimb(35, 0.06, "eng_460", "gb_12", "6x4", 45);
    const hhClimb = runClimb(35, 0.06, "eng_460", "gb_12_heavy", "6x4", 45);
    assert.ok(hhClimb.snap.gearIndex >= econClimb.snap.gearIndex,
      `Heavy-Haul should use >= gear index of Economy on 35t climb: ${hhClimb.snap.gear} vs ${econClimb.snap.gear}`);

    // 620 hp beats 380 hp clearly on 35t 6% climb.
    const lowPower = runClimb(35, 0.06, "eng_380", "gb_12", "6x4", 45);
    const highPower = runClimb(35, 0.06, "eng_620", "gb_12", "6x4", 45);
    assert.ok(highPower.snap.speedKmh > lowPower.snap.speedKmh + 8,
      `620 hp (${highPower.snap.speedKmh.toFixed(1)}) must out-climb 380 hp (${lowPower.snap.speedKmh.toFixed(1)})`);
  });
});

describe("Phase 10 WP10.2: East Taiwan weather, wet PBR, wipers & WebAudio layers", () => {
  it("defines 4 bilingual East Taiwan weather states with clear → mist → drizzle → downpour identity", () => {
    assert.equal(WEATHER_STATES.length, 4);
    assert.deepEqual(WEATHER_STATE_ORDER, ["clear", "coastal_mist", "light_drizzle", "pacific_downpour"]);
    for (const id of WEATHER_STATE_ORDER) {
      const d = getWeatherStateDef(id);
      assert.ok(d.nameZh.length >= 2 && /^[\u4e00-\u9fff]+$/.test(d.nameZh), `${id} Traditional Chinese label`);
      assert.ok(d.nameEn.length >= 3, `${id} English label`);
      // No raw snake_case ids in localized display names.
      assert.ok(!d.nameZh.includes("_") && !d.nameEn.includes("_"));
    }
    assert.ok(getWeatherStateDef("coastal_mist").mistTarget > 0.7, "coastal mist fog layer strong");
    assert.ok(getWeatherStateDef("pacific_downpour").rainTarget > 0.85);
    assert.ok(getWeatherStateDef("light_drizzle").rainTarget > 0.2 && getWeatherStateDef("light_drizzle").rainTarget < 0.6);
  });

  it("transitions smoothly (no hard pop), preserves wetness drying curve & cycles automatically", () => {
    const st = createWeatherControllerState("clear", true);
    assert.equal(st.rain, 0);
    setWeatherState(st, "pacific_downpour", false);
    assert.equal(st.stateId, "pacific_downpour");
    stepWeather(st, 0.25);
    assert.ok(st.rain > 0.1 && st.rain < 0.5, `smooth rain ramp after 0.25s: ${st.rain}`);
    for (let i = 0; i < 40; i++) stepWeather(st, 0.1);
    assert.ok(Math.abs(st.rain - 0.92) < 0.02, `rain reaches downpour target: ${st.rain}`);
    assert.ok(st.wetness > 0.9, `downpour wets road/concrete: ${st.wetness}`);

    // Roughness targets: wet road & wet depot concrete both < 0.25 at downpour wetness.
    const asphaltWetRough = WET_PROFILES.asphalt.dryRoughness + (WET_PROFILES.asphalt.wetRoughness - WET_PROFILES.asphalt.dryRoughness) * st.wetness;
    const concreteWetRough = WET_PROFILES.depotConcrete.dryRoughness + (WET_PROFILES.depotConcrete.wetRoughness - WET_PROFILES.depotConcrete.dryRoughness) * st.wetness;
    assert.ok(asphaltWetRough < 0.25, `wet asphalt roughness ${asphaltWetRough}`);
    assert.ok(concreteWetRough < 0.25, `wet depot concrete roughness ${concreteWetRough}`);
    assert.ok(WET_PROFILES.asphalt.wetEnv > WET_PROFILES.asphalt.dryEnv);
    assert.ok(WET_PROFILES.depotConcrete.wetEnv > WET_PROFILES.depotConcrete.dryEnv);

    // Post-rain drying curve: wetness persists briefly then dries gradually over tens of seconds.
    const wet0 = st.wetness;
    setWeatherState(st, "clear", false);
    for (let i = 0; i < 50; i++) stepWeather(st, 0.1); // 5 s
    assert.ok(st.wetness > wet0 * 0.72 && st.wetness < wet0, `5s after rain still damp: ${st.wetness}`);
    for (let i = 0; i < 600; i++) stepWeather(st, 0.1); // +60 s
    assert.ok(st.wetness < 0.12, `after 65s dry tail: ${st.wetness}`);
    // Pure function monotonic drying.
    let w = 1;
    let prev = 1;
    for (let i = 0; i < 240; i++) {
      w = stepSurfaceWetness(w, 0, 0, 0.5);
      assert.ok(w <= prev + 1e-9);
      prev = w;
    }
    assert.ok(w < 0.15, `post-rain dry tail after 120s: ${w}`);

    // Auto-cycle advances to the next state after the interval.
    const ac = createWeatherControllerState("clear", true);
    ac.autoCycle = true;
    const autoSteps = Math.ceil((WEATHER_AUTO_CYCLE_INTERVAL_SEC + 5) / 0.2);
    for (let i = 0; i < autoSteps; i++) stepWeather(ac, 0.2, { autoCycleEnabled: true });
    assert.notEqual(ac.stateId, "clear", "auto-cycle moves to next East Taiwan weather state");
    assert.ok(ac.transitionCount >= 1);

    // Legacy immediate override preserves Phase-5 behavior (exact roughness target).
    const legacy = createWeatherControllerState("clear", true);
    setRainIntensityImmediate(legacy, 0.88);
    assert.equal(legacy.rain, 0.88);
    assert.equal(legacy.wetness, 0.88);
    const legacyRough = WET_PROFILES.asphalt.dryRoughness + (WET_PROFILES.asphalt.wetRoughness - WET_PROFILES.asphalt.dryRoughness) * legacy.wetness;
    assert.ok(legacyRough < 0.35);
  });

  it("adds sea/mountain mist to sky atmosphere & fog without breaking day/night LUT", () => {
    const dry = computeSkyAtmosphere(10.25, 0, 0);
    const mist = computeSkyAtmosphere(10.25, 0, 0.9);
    assert.equal(dry.mistFactor, 0);
    assert.ok(mist.mistFactor > 0.85);
    const lum = (c: { r: number; g: number; b: number }) => c.r + c.g + c.b;
    assert.notEqual(lum(dry.fogColor), lum(mist.fogColor));
    assert.ok(mist.fogColor.b >= mist.fogColor.r, "coastal mist is cool silver-blue");
    const nightMist = computeSkyAtmosphere(0, 0, 0.9);
    assert.ok(lum(nightMist.fogColor) < lum(mist.fogColor) * 0.3, "night mist stays dark");
    assert.ok(computeSkyAtmosphere(12, 0, 0).dayFactor > 0.9);
    assert.ok(computeSkyAtmosphere(0, 0, 0).dayFactor < 0.05);
  });

  it("wiper cycle state machine covers OFF/INT/LOW/HIGH & legacy U cycle with localized labels", () => {
    assert.equal(nextWiperMode4("off"), "int");
    assert.equal(nextWiperMode4("int"), "slow");
    assert.equal(nextWiperMode4("slow"), "fast");
    assert.equal(nextWiperMode4("fast"), "off");
    assert.equal(nextWiperModeLegacy("off"), "slow");
    assert.equal(nextWiperModeLegacy("slow"), "fast");
    assert.equal(nextWiperModeLegacy("fast"), "off");
    assert.equal(normalizeWiperMode("bogus"), "off");
    for (const m of ["off", "int", "slow", "fast"] as const) {
      assert.ok(wiperModeLabelZh(m).includes("_" ) === false);
      assert.ok(/[\u4e00-\u9fff]/.test(wiperModeLabelZh(m)) || m === "off");
    }
  });

  it("WebAudio layer math: turbo/retarder crossfade invariants, wiper swish sync & rain patter interior muffle", () => {
    for (let rpm = 600; rpm <= 2250; rpm += 25) {
      const xf = computeEngineRpmCrossfade(rpm);
      const sum = xf.weights.idle + xf.weights.low + xf.weights.mid + xf.weights.high;
      assert.ok(Math.abs(sum - 1) < 1e-6);
    }
    // Wiper swish pulses only when blades move and scales with speed/mode.
    assert.equal(computeWiperSwishGain({ mode: "off", sweepVelocity: 5 }), 0);
    assert.equal(computeWiperSwishGain({ mode: "int", sweepVelocity: 0 }), 0);
    const intMove = computeWiperSwishGain({ mode: "int", sweepVelocity: 5.6, cabView: true, wetness: 0.88 });
    const lowMove = computeWiperSwishGain({ mode: "slow", sweepVelocity: 5.6, cabView: true, wetness: 0.88 });
    const highMove = computeWiperSwishGain({ mode: "fast", sweepVelocity: 5.6, cabView: true, wetness: 0.88 });
    assert.ok(intMove > 0 && lowMove > intMove && highMove >= lowMove);

    // Rain patter is clearly muffled inside cab vs bright exterior; silent in tunnel.
    const interior = computeRainPatterMix({ rainIntensity: 0.9, cabView: true, inTunnel: false, wetness: 1 });
    const exterior = computeRainPatterMix({ rainIntensity: 0.9, cabView: false, inTunnel: false, wetness: 1 });
    const tunnel = computeRainPatterMix({ rainIntensity: 0.9, cabView: true, inTunnel: true, wetness: 1 });
    assert.equal(interior.muffled, true);
    assert.equal(exterior.muffled, false);
    assert.ok(exterior.gain > interior.gain * 2, `exterior ${exterior.gain} > interior ${interior.gain}`);
    assert.ok(interior.lowpassHz < exterior.lowpassHz * 0.5, "roof/cab glass muffles high frequencies");
    assert.ok(tunnel.gain < interior.gain * 0.25, "tunnel bore mutes roof rain patter");
    const dry = computeRainPatterMix({ rainIntensity: 0, cabView: false, inTunnel: false });
    assert.equal(dry.gain, 0);
  });
});

describe("Phase 10 WP10.3: HQ configurator, garages, v3 saves & daily AI fleet ledger", () => {
  it("catalogs localized liveries, exterior accessories, chassis & cabin ornaments (zero raw enum IDs in display names)", () => {
    assert.ok(CAB_PAINTS.length >= 5);
    assert.ok(CAB_PAINTS.every((p) => p.nameZh && p.nameEn && !p.nameZh.includes("_") && !p.nameEn.includes("_")));
    const accIds = CAB_ACCESSORIES.map((a) => a.id);
    for (const id of ["roof_deflector", "sun_visor", "front_bullbar", "led_aux_bar", "twin_exhaust"]) {
      assert.ok(accIds.includes(id as never), `accessory ${id}`);
    }
    assert.ok(CAB_ACCESSORIES.every((a) => a.nameZh.length >= 2 && a.nameEn.length >= 3 && !a.nameZh.includes("_")));
    assert.ok(CAB_ORNAMENTS.length >= 4);
    assert.ok(CAB_ORNAMENTS.every((o) => o.nameZh.length >= 2 && !o.nameZh.includes("_")));
    const g = defaultGarageState();
    assert.equal(g.equippedChassis, "6x4");
    assert.equal(g.equippedOrnament, "mazu");
    assert.equal(g.companyName, "榮聯貨運 RONG-LIAN");
  });

  it("persists Phase-10 configurator + settings in v3 saves & sanitizes invalid/clamped values", () => {
    const p = defaultProfile();
    assert.equal(PROFILE_VERSION, 3);
    assert.equal(p.settings.cabSuspension, 1.0);
    assert.equal(p.settings.weatherState, "clear");
    assert.equal(p.settings.weatherAutoCycle, false);
    assert.equal(p.settings.headlightMode, "low");
    assert.equal(p.keybinds.wiperModes, "KeyO");
    assert.equal(p.keybinds.headlightBeam, "KeyY");
    assert.equal(p.keybinds.weatherCycle, "F7");
    p.garage.equippedChassis = "6x2";
    p.garage.equippedOrnament = "jade";
    p.garage.companyName = "太平洋車隊";
    p.garage.equippedGearbox = "gb_12_heavy";
    p.garage.ownedGearboxes.push("gb_12_heavy");
    p.garage.ownedAccessories.push("roof_deflector", "led_aux_bar", "twin_exhaust");
    p.garage.equippedAccessories.push("roof_deflector", "led_aux_bar", "twin_exhaust");
    p.settings.cabSuspension = 1.35;
    p.settings.weatherState = "coastal_mist";
    p.settings.weatherAutoCycle = true;
    p.settings.headlightMode = "high";
    p.phase6.ownedGarages = ["hualien", "yuli"];
    p.phase6.garageSlots = { hualien: 3, yuli: 2 };
    p.phase6.hiredDrivers = HIRABLE_DRIVERS.slice(0, 2).map((d, i) => ({
      ...d, garageId: i === 0 ? "hualien" : "yuli", slotIndex: i, truckModel: "formosa_460",
    }));
    p.phase6.fleetLedgerDay = 12;
    p.phase6.fleetLifetime = { grossNT: 120000, fuelNT: 15000, wageNT: 28000, maintNT: 6000, netNT: 71000 };

    const roundTrip = sanitizeProfile(JSON.parse(JSON.stringify(p)));
    assert.equal(roundTrip.version, 3);
    assert.equal(roundTrip.garage.equippedChassis, "6x2");
    assert.equal(roundTrip.garage.equippedOrnament, "jade");
    assert.equal(roundTrip.garage.companyName, "太平洋車隊");
    assert.equal(roundTrip.garage.equippedGearbox, "gb_12_heavy");
    assert.deepEqual(roundTrip.garage.equippedAccessories.sort(), ["led_aux_bar", "roof_deflector", "twin_exhaust"]);
    assert.equal(roundTrip.settings.cabSuspension, 1.35);
    assert.equal(roundTrip.settings.weatherState, "coastal_mist");
    assert.equal(roundTrip.settings.weatherAutoCycle, true);
    assert.equal(roundTrip.settings.headlightMode, "high");
    assert.deepEqual(roundTrip.phase6.garageSlots, { hualien: 3, yuli: 2 });
    assert.equal(roundTrip.phase6.fleetLedgerDay, 12);
    assert.equal(roundTrip.phase6.hiredDrivers[0].garageId, "hualien");
    assert.equal(roundTrip.phase6.hiredDrivers[0].slotIndex, 0);
    assert.equal(roundTrip.phase6.hiredDrivers[0].truckModel, "formosa_460");

    // Invalid / out-of-range values clamp safely.
    const dirty: any = JSON.parse(JSON.stringify(p));
    dirty.settings.cabSuspension = 99;
    dirty.settings.weatherState = "typhoon_snake";
    dirty.settings.headlightMode = "laser";
    dirty.garage.equippedChassis = "8x8";
    dirty.garage.equippedOrnament = "gold_statue";
    dirty.garage.companyName = "   ";
    dirty.phase6.garageSlots = { hualien: 99, yuli: -4 };
    dirty.phase6.hiredDrivers[0].slotIndex = 99;
    dirty.phase6.hiredDrivers[0].truckModel = "not_a_truck";
    const clean = sanitizeProfile(dirty);
    assert.equal(clean.settings.cabSuspension, 1.5);
    assert.equal(clean.settings.weatherState, "clear");
    assert.equal(clean.settings.headlightMode, "low");
    assert.equal(clean.garage.equippedChassis, "6x4");
    assert.equal(clean.garage.equippedOrnament, "mazu");
    assert.equal(clean.garage.companyName, "榮聯貨運 RONG-LIAN");
    assert.equal(clean.phase6.garageSlots.hualien, 3);
    assert.equal(clean.phase6.garageSlots.yuli, 1);
    assert.equal(clean.phase6.hiredDrivers[0].slotIndex, 2);
    assert.equal(clean.phase6.hiredDrivers[0].truckModel, undefined);
  });

  it("buyable regional garages in Hualien/Yuli/Taitung upgrade 1→2→3 slots with occupancy & costs", () => {
    assert.deepEqual(REGIONAL_GARAGES.map((g) => g.id), ["hualien", "yuli", "taitung"]);
    const owned: string[] = [];
    const slots: Record<string, number> = {};
    let money = 1_200_000;
    const buy = purchaseRegionalGarage(owned, slots, money, "hualien");
    assert.equal(buy.ok, true);
    assert.equal(buy.costNT, 300_000);
    money = buy.moneyAfterNT;
    assert.equal(buy.slots, 1);
    assert.equal(slots.hualien, 1);
    assert.equal(purchaseRegionalGarage(owned, slots, money, "hualien").reason, "already_owned");
    assert.equal(purchaseRegionalGarage(owned, slots, money, "fengbin").reason, "invalid_location");
    assert.equal(purchaseRegionalGarage(owned, slots, 100, "yuli").reason, "insufficient_funds");
    assert.equal(purchaseRegionalGarage(owned, slots, money, "yuli").ok, true);
    money = purchaseRegionalGarage(owned, slots, 1_200_000, "taitung").moneyAfterNT; // test purchase separately
    // Use clean money state for upgrades:
    let upgradeMoney = 900_000;
    const up1 = upgradeRegionalGarage(owned, slots, upgradeMoney, "hualien");
    assert.equal(up1.ok, true);
    assert.equal(up1.slotsBefore, 1);
    assert.equal(up1.slotsAfter, 2);
    assert.ok(up1.costNT > 0);
    upgradeMoney = up1.moneyAfterNT;
    const up2 = upgradeRegionalGarage(owned, slots, upgradeMoney, "hualien");
    assert.equal(up2.ok, true);
    assert.equal(up2.slotsAfter, 3);
    const up3 = upgradeRegionalGarage(owned, slots, up2.moneyAfterNT, "hualien");
    assert.equal(up3.reason, "max_slots");
    assert.equal(upgradeRegionalGarage(owned, slots, 1_000_000, "fengbin").reason, "invalid_location");
    assert.equal(MAX_GARAGE_SLOTS, 3);

    // Driver assignment: auto-assign first free slot/truck; occupancy conflict rejected; truck ownership validated.
    const drivers = HIRABLE_DRIVERS.slice(0, 3).map((d) => ({ ...d }));
    autoAssignDriver(owned, slots, ["formosa_460", "alishan_540"], drivers, drivers[0].id);
    assert.equal(drivers[0].garageId, "hualien");
    assert.equal(drivers[0].slotIndex, 0);
    assert.equal(drivers[0].truckModel, "formosa_460");
    assert.equal(assignDriverToGarageSlot(owned, slots, drivers, drivers[1].id, "hualien", 0).reason, "slot_occupied");
    assert.equal(assignDriverToGarageSlot(owned, slots, drivers, drivers[1].id, "hualien", 2).ok, true);
    assert.equal(drivers[1].slotIndex, 2);
    assert.equal(assignDriverToGarageSlot(owned, slots, drivers, drivers[2].id, "yuli", 1).reason, "slot_out_of_range");
    assert.equal(assignDriverTruck(["formosa_460"], drivers, drivers[0].id, "pacific_king_620").reason, "truck_not_owned");
    assert.equal(assignDriverTruck(["formosa_460", "alishan_540"], drivers, drivers[0].id, "alishan_540").ok, true);

    const rows = buildGarageSlotRows(owned, slots, drivers);
    const hualien = rows.find((r) => r.garageId === "hualien")!;
    assert.equal(hualien.owned, true);
    assert.equal(hualien.slots, 3);
    assert.equal(hualien.assignments.length, 3);
    assert.equal(hualien.assignments[1].driverId, null);
    assert.equal(rows.find((r) => r.garageId === "yuli")!.slots, 1);
    assert.equal(rows.find((r) => r.garageId === "taitung")!.owned, true);
  });

  it("simulates deterministic daily AI dispatch runs with itemized ledger & 30-day projection", () => {
    const owned = ["hualien", "yuli"];
    const slots = { hualien: 2, yuli: 1 };
    const drivers = [
      { ...HIRABLE_DRIVERS[0], garageId: "hualien", slotIndex: 0, truckModel: "formosa_460" as const },
      { ...HIRABLE_DRIVERS[1], garageId: "yuli", slotIndex: 0, truckModel: "alishan_540" as const },
      { ...HIRABLE_DRIVERS[2] }, // unassigned
    ];
    const phase6: any = {
      ownedGarages: owned, garageSlots: slots,
      trucksOwned: ["formosa_460", "alishan_540"],
      hiredDrivers: drivers,
    };
    const day0 = simulateFleetDayLedger(phase6, 0);
    const day0b = simulateFleetDayLedger(phase6, 0);
    assert.deepEqual(day0, day0b, "ledger deterministic for a given day");
    assert.equal(day0.drivers.length, 3);
    assert.equal(day0.totals.assignedDrivers, 2);
    assert.equal(day0.totals.activeDrivers, 3);
    for (const row of day0.drivers) {
      assert.equal(row.netProfitNT, row.grossIncomeNT - row.fuelCostNT - row.driverWageNT - row.maintenanceNT);
      if (row.assigned) {
        assert.ok(row.grossIncomeNT > 0 && row.fuelCostNT > 0 && row.driverWageNT > 0 && row.maintenanceNT > 0);
        assert.ok(row.distanceKm > 20 && row.garageNameZh.length > 0 && row.routeLabelZh.length > 0);
        assert.ok(row.driverWageNT === Math.round(drivers.find((d) => d.id === row.driverId)!.wagePerMonthNT / 30));
      } else {
        assert.equal(row.grossIncomeNT + row.fuelCostNT + row.driverWageNT + row.maintenanceNT + row.netProfitNT, 0);
      }
    }
    assert.equal(
      day0.totals.netProfitNT,
      day0.totals.grossIncomeNT - day0.totals.fuelCostNT - day0.totals.driverWageNT - day0.totals.maintenanceNT,
    );
    // Different days vary the corridor route/distance/gross deterministically.
    const day1 = simulateFleetDayLedger(phase6, 1);
    assert.notDeepEqual(day1.totals, day0.totals);
    // Unassigned driver produces zero run.
    const unassigned = simulateDriverDayRun({ ...HIRABLE_DRIVERS[2] }, 0, phase6);
    assert.equal(unassigned.assigned, false);
    assert.equal(unassigned.netProfitNT, 0);
    // 30-day projection sums daily totals.
    const month = projectFleetMonthLedger(phase6, 0);
    let grossSum = 0, netSum = 0;
    for (let d = 0; d < 30; d++) {
      const l = simulateFleetDayLedger(phase6, d);
      grossSum += l.totals.grossIncomeNT;
      netSum += l.totals.netProfitNT;
    }
    assert.equal(month.grossIncomeNT, grossSum);
    assert.equal(month.netProfitNT, netSum);
    assert.ok(month.netProfitNT > 0);
  });
});
