// POSL-NC v1.0 — Copyright (c) 2026 Luigi LIU
// M15.2 AA Runtime — Living Taiwan World (`src/rendering/m15LivingWorldRuntime.ts`)
// Strictly gated behind `?aa=1` (constructed only when `IS_AA_MODE === true`):
//   1. Thin-instanced Taiwanese 125cc scooters + `台9線` sedans/cars from reused M13 GLB templates
//      (SoA `Float32Array(N*16)` matrices + `Float32Array(N*4)` RGBA tint/brake/blinker buffers,
//       `removeVerticesData("color")` before `thinInstanceSetBuffer("color", ...)`).
//   2. 6-DOF cab suspension + 出入平安 secondary pendulum coupled into the 1P cab rig.
//   3. Xbox / DualSense `vibrationActuator.playEffect("dual-rumble", ...)` haptics bridge (<= 0.85 cap).
//   4. Closed-loop 5-stop East-Taiwan B2C shift & diegetic 1P on-foot delivery staging (10 AA stills).
//   5. Read-only deterministic `window.__courierM15*Probe` hooks for SIM-01..SIM-05.

import {
  Color3,
  DynamicTexture,
  Material,
  Matrix,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
  VertexBuffer,
  type Texture,
} from "@babylonjs/core";
import { M13AaAssetsManager } from "./m13AaAssetsManager";
import { PbrMaterialLibraryV2 } from "./pbrMaterialLibraryV2";
import type { M14AaAtmosphereController } from "./m14AaAtmosphereRuntime";
import type { M4CockpitRig } from "../courier/m4CockpitRig";
import type { OnFootController } from "../courier/onFootController";
import {
  AGENT_KIND_COURIER_T1_FLATBED,
  AGENT_KIND_COURIER_T2A_DRYBOX,
  AGENT_KIND_COURIER_T2B_REEFER,
  AGENT_KIND_SCOOTER_125CC,
  AGENT_KIND_SEDAN,
  GRAVITY_MPS2,
  M15_TRAFFIC_CONSTANTS,
  RAD_TO_DEG,
  SCOOTER_STATE_CRUISE_SHOULDER,
  SCOOTER_STATE_DAIZHUAN_BOX_WAIT,
  SCOOTER_STATE_DAIZHUAN_GREEN_RELEASE,
  SCOOTER_STATE_HAZARD_YIELD_TRUCK,
  TURN_INTENT_LEFT_DAIZHUAN,
  ZONE_DAIZHUAN_INTERSECTION,
  ZONE_QILOU_ARCADE,
  type EastTaiwanSurfaceProfile,
  type GamepadHapticsChannels,
  type IntersectionSignalPhase,
  type TrafficAgentKind,
  type TrafficTurnIntent,
  type TruckGearState,
  type TurnSignalState,
} from "../courier/m15/m15LivingWorldContracts";
import {
  computeObbOverlap,
  createSpatialHashPool,
  type SpatialHashPool,
} from "../courier/m15/m15SpatialHashPool";
import {
  computeDaizhuanSlotWorldPose,
  createTaiwanTrafficPool,
  getScooterStateLabel,
  isObbContainedInDaizhuanBox,
  resetTaiwanTrafficPool,
  spawnTrafficAgent,
  stepTaiwanTrafficPool,
  writeThinInstanceMatricesAndSignals,
  type DaizhuanBoxSpec,
  type DaizhuanSlotPose,
  type PlayerTruckTrafficState,
  type TaiwanTrafficPool,
  type TrafficStepContext,
} from "../courier/m15/m15TaiwanScooterTrafficAi";
import {
  computeCabMechanicalEnergy,
  createCabSuspension6DofState,
  getCabPitchDeg,
  getCabRollDeg,
  resetCabSuspension6DofState,
  stepCabSuspension6Dof,
  triggerExpansionJointImpulse,
  type CabSuspension6DofState,
} from "../courier/m15/m15CabSuspension6DofSolver";
import {
  createGamepadHapticsState,
  resetGamepadHapticsState,
  stepGamepadHaptics,
  type GamepadHapticsInput,
  type GamepadHapticsState,
} from "../courier/m15/m15GamepadHapticsSynthesizer";
import { generateEastTaiwanShiftManifest } from "../courier/m15/m15CourierManifestGenerator";
import {
  createCargoFragilityTracker,
  settleCourierShiftPayout,
} from "../courier/m15/m15CargoFragilityAndPayout";
import {
  advanceDirectorAfterRemount,
  attemptCabDismount,
  auditParcelCustodyConservation,
  beginOnFootCarry,
  createOnFootDeliveryDirector,
  enterStopInteractionZone,
  finalizeStopInteractionAndStamp,
  getCurrentManifestStop,
  insertParcelAndCloseSmartLockerDoor,
  moveOnFootClamped,
  popSmartLockerDoor,
  remountCabFromOnFoot,
  scanStopParcelBarcode,
  updateDrivingApproachToBay,
} from "../courier/m15/m15OnFootDeliveryDirector";

// ===========================================================================
// 1. Deterministic Read-Only Verification Probes (SIM-01..SIM-05)
// ===========================================================================

function runM15TrafficProbe(): Record<string, unknown> {
  const dt = 1 / 60;
  const boxCenterZ = -2.5;
  const box: { active: boolean; centerX: number; centerZ: number; approachHeadingRad: number; signalPhase: IntersectionSignalPhase } = {
    active: true,
    centerX: 0,
    centerZ: boxCenterZ,
    approachHeadingRad: 0,
    signalPhase: "MAIN_GREEN",
  };
  const pool = createTaiwanTrafficPool(1501);
  const hash = createSpatialHashPool();
  const slots: number[] = [];
  for (let k = 3; k >= 0; k -= 1) {
    slots.push(
      spawnTrafficAgent(pool, {
        kind: AGENT_KIND_SCOOTER_125CC,
        x: -4.8 - (3 - k) * 3.4,
        z: boxCenterZ,
        headingRad: 0,
        speedMps: 7.6,
        desiredSpeedMps: 9.5,
        turnIntent: TURN_INTENT_LEFT_DAIZHUAN,
      }),
    );
  }
  const ctx: TrafficStepContext = {
    dtSec: dt,
    roadZoneMask: ZONE_DAIZHUAN_INTERSECTION,
    corridorHeadingRad: 0,
    mainLaneTrafficSpeedKmh: 36,
    clearCurbWidthM: 1.0,
    sightDistanceM: 180,
    daizhuanBox: box,
    playerTruck: null,
  };
  let containedAtGreen = 0;
  let obbOverlapsAtGreen = 0;
  let statesAtGreen = "";
  let boxWaitCountAtGreen = 0;
  const releaseTicks = new Map<number, number>();
  let orthoStartX = 0;
  let orthoStartZ = 0;
  let orthoEndX = 0;
  let orthoEndZ = 0;
  for (let tick = 0; tick < 300; tick += 1) {
    const cross = tick >= 210;
    box.signalPhase = cross ? "CROSS_GREEN" : "MAIN_GREEN";
    if (tick === 210) {
      orthoStartX = pool.posX[slots[0]]!;
      orthoStartZ = pool.posZ[slots[0]]!;
    }
    stepTaiwanTrafficPool(pool, hash, ctx);
    if (tick === 209) {
      containedAtGreen = 0;
      obbOverlapsAtGreen = 0;
      boxWaitCountAtGreen = 0;
      statesAtGreen = slots.map((s) => getScooterStateLabel(pool.state[s]!)).join(",");
      for (let a = 0; a < slots.length; a += 1) {
        const i = slots[a]!;
        if (pool.state[i] === SCOOTER_STATE_DAIZHUAN_BOX_WAIT) boxWaitCountAtGreen += 1;
        if (
          isObbContainedInDaizhuanBox(
            box,
            pool.posX[i]!,
            pool.posZ[i]!,
            pool.headingRad[i]!,
            pool.halfLenM[i]!,
            pool.halfWidM[i]!,
          )
        ) {
          containedAtGreen += 1;
        }
        for (let b = a + 1; b < slots.length; b += 1) {
          const j = slots[b]!;
          if (
            computeObbOverlap(
              pool.posX[i]!,
              pool.posZ[i]!,
              Math.cos(pool.headingRad[i]!),
              Math.sin(pool.headingRad[i]!),
              pool.halfLenM[i]!,
              pool.halfWidM[i]!,
              pool.posX[j]!,
              pool.posZ[j]!,
              Math.cos(pool.headingRad[j]!),
              Math.sin(pool.headingRad[j]!),
              pool.halfLenM[j]!,
              pool.halfWidM[j]!,
            )
          ) {
            obbOverlapsAtGreen += 1;
          }
        }
      }
    }
    if (cross) {
      for (const s of slots) {
        if (!releaseTicks.has(s) && pool.state[s] === SCOOTER_STATE_DAIZHUAN_GREEN_RELEASE) {
          releaseTicks.set(s, tick - 210);
        }
      }
      if (tick === 299) {
        orthoEndX = pool.posX[slots[0]]!;
        orthoEndZ = pool.posZ[slots[0]]!;
      }
    }
  }
  let releaseMaxSec = 0;
  let releasedWithin350ms = 0;
  for (const s of slots) {
    const rt = (releaseTicks.get(s) ?? 9999) * dt;
    releaseMaxSec = Math.max(releaseMaxSec, rt);
    if (rt <= 0.35 + 1e-6) releasedWithin350ms += 1;
  }
  const releaseDz = orthoEndZ - orthoStartZ;
  const releaseDx = orthoEndX - orthoStartX;

  // Curb-scooter HAZARD_YIELD_TRUCK clearance sub-scenario
  const poolY = createTaiwanTrafficPool(812);
  const hashY = createSpatialHashPool();
  const yScoot = spawnTrafficAgent(poolY, {
    kind: AGENT_KIND_SCOOTER_125CC,
    x: -15.0,
    z: -2.4,
    headingRad: 0,
    speedMps: 7.2,
    desiredSpeedMps: 9.5,
  });
  const truck: PlayerTruckTrafficState = {
    active: true,
    x: 0.0,
    z: -1.8,
    headingRad: 0.0,
    speedMps: 0.0,
    halfLenM: 3.05,
    halfWidM: 1.08,
    turnSignal: "RIGHT",
    hazardLightsOn: true,
    gear: "D",
    distToDeliveryBayM: 999.0,
  };
  const yCtx: TrafficStepContext = {
    dtSec: dt,
    roadZoneMask: ZONE_QILOU_ARCADE,
    corridorHeadingRad: 0,
    mainLaneTrafficSpeedKmh: 9.0,
    clearCurbWidthM: 1.6,
    sightDistanceM: 180,
    daizhuanBox: null,
    playerTruck: truck,
  };
  for (let t = 0; t < 210; t += 1) {
    stepTaiwanTrafficPool(poolY, hashY, yCtx);
  }
  const truckRearBumper = truck.x - (truck.halfLenM ?? 3.05);
  const scooterFrontBumper = poolY.posX[yScoot]! + poolY.halfLenM[yScoot]!;
  const yieldClearanceM = truckRearBumper - scooterFrontBumper;
  const yieldState = getScooterStateLabel(poolY.state[yScoot]!);
  const yieldSpeedMps = poolY.speedMps[yScoot]!;
  const diagonalLeftCutViolations = pool.diagonalLeftCutViolations;

  const pass =
    containedAtGreen >= 3 &&
    boxWaitCountAtGreen >= 3 &&
    diagonalLeftCutViolations === 0 &&
    obbOverlapsAtGreen === 0 &&
    releaseMaxSec <= 0.35 + 1e-6 &&
    releasedWithin350ms >= 4 &&
    yieldState === "HAZARD_YIELD_TRUCK" &&
    yieldClearanceM >= M15_TRAFFIC_CONSTANTS.TRUCK_MIN_YIELD_CLEARANCE_M &&
    yieldSpeedMps < 0.05;

  return {
    scenario: "SIM-01_DAIZHUAN_SCOOTER_TURN_AND_YIELD",
    ticks: 300,
    mainGreenTicks: 210,
    crossGreenTicks: 90,
    containedAtGreen,
    boxWaitCountAtGreen,
    statesAtGreen,
    diagonalLeftCutViolations,
    obbOverlapsAtGreen,
    releaseMaxSec: Number(releaseMaxSec.toFixed(4)),
    releasedWithin350ms,
    orthogonalReleaseDzM: Number(releaseDz.toFixed(3)),
    orthogonalReleaseDxM: Number(releaseDx.toFixed(3)),
    yieldState,
    yieldClearanceM: Number(yieldClearanceM.toFixed(3)),
    yieldSpeedMps: Number(yieldSpeedMps.toFixed(4)),
    heavyCoeRigCount: pool.heavyCoeRigCount,
    pass,
  };
}

function runM15Cab6DofProbe(): Record<string, unknown> {
  const dt = 1 / 60;
  // Expansion joint +35 mm impulse
  const joint = createCabSuspension6DofState();
  triggerExpansionJointImpulse(joint, 0.035);
  let jointPeakHeaveM = 0;
  for (let t = 0; t < 30; t += 1) {
    stepCabSuspension6Dof(joint, {
      dtSec: dt,
      speedMps: 15,
      longitudinalAccelMps2: 0,
      lateralAccelMps2: 0,
      surfaceProfile: "HIGHWAY_SMOOTH_ASPHALT",
    });
    jointPeakHeaveM = Math.max(jointPeakHeaveM, Math.abs(joint.heaveM));
  }
  // -4.5 m/s^2 brake dive
  const brake = createCabSuspension6DofState();
  let diveMaxDeg = 0;
  for (let t = 0; t < 60; t += 1) {
    stepCabSuspension6Dof(brake, {
      dtSec: dt,
      speedMps: 0,
      longitudinalAccelMps2: -4.5,
      lateralAccelMps2: 0,
      surfaceProfile: "HIGHWAY_SMOOTH_ASPHALT",
    });
    diveMaxDeg = Math.max(diveMaxDeg, getCabPitchDeg(brake));
  }
  const diveSteadyDeg = getCabPitchDeg(brake);
  // 0.28 g coastal corner roll
  const roll = createCabSuspension6DofState();
  let rollMaxDeg = 0;
  for (let t = 0; t < 60; t += 1) {
    stepCabSuspension6Dof(roll, {
      dtSec: dt,
      speedMps: 0,
      longitudinalAccelMps2: 0,
      lateralAccelMps2: 0.28 * GRAVITY_MPS2,
      surfaceProfile: "HIGHWAY_SMOOTH_ASPHALT",
    });
    rollMaxDeg = Math.max(rollMaxDeg, getCabRollDeg(roll));
  }
  const rollSteadyDeg = getCabRollDeg(roll);
  // 1.4 s settle + < 5% residual energy
  const settle = createCabSuspension6DofState();
  for (let t = 0; t < 35; t += 1) {
    stepCabSuspension6Dof(settle, {
      dtSec: dt,
      speedMps: 0,
      longitudinalAccelMps2: -4.5,
      lateralAccelMps2: 0.28 * GRAVITY_MPS2,
      surfaceProfile: "HIGHWAY_SMOOTH_ASPHALT",
    });
  }
  const excitedEnergy = computeCabMechanicalEnergy(settle);
  for (let t = 0; t < 84; t += 1) {
    stepCabSuspension6Dof(settle, {
      dtSec: dt,
      speedMps: 0,
      longitudinalAccelMps2: 0,
      lateralAccelMps2: 0,
      surfaceProfile: "HIGHWAY_SMOOTH_ASPHALT",
    });
  }
  const residualEnergy = computeCabMechanicalEnergy(settle);
  const residualPct = excitedEnergy > 0 ? (residualEnergy / excitedEnergy) * 100 : 0;
  // 出入平安 secondary pendulum phase lag at 2 ms resolution
  const charm = createCabSuspension6DofState();
  const dtMs = 0.002;
  let cabPeakTimeMs = 0;
  let cabPeakRad = 0;
  let charmPeakTimeMs = 0;
  let charmPeakRad = 0;
  for (let step = 1; step <= 350; step += 1) {
    stepCabSuspension6Dof(charm, {
      dtSec: dtMs,
      speedMps: 0,
      longitudinalAccelMps2: -4.5,
      lateralAccelMps2: 0,
      surfaceProfile: "HIGHWAY_SMOOTH_ASPHALT",
    });
    const tMs = step * dtMs * 1000;
    if (charm.pitchRad > cabPeakRad) {
      cabPeakRad = charm.pitchRad;
      cabPeakTimeMs = tMs;
    }
    if (charm.charmPitchRad > charmPeakRad) {
      charmPeakRad = charm.charmPitchRad;
      charmPeakTimeMs = tMs;
    }
  }
  const charmLagMs = charmPeakTimeMs - cabPeakTimeMs;
  const charmPeakDeg = charmPeakRad * RAD_TO_DEG;
  const nanCount =
    joint.nanCount + brake.nanCount + roll.nanCount + settle.nanCount + charm.nanCount;
  const pass =
    jointPeakHeaveM >= 0.005 &&
    diveSteadyDeg >= 1.8 &&
    diveSteadyDeg <= 4.5 &&
    diveMaxDeg >= 1.8 &&
    diveMaxDeg <= 4.5 &&
    rollSteadyDeg >= 2.0 &&
    rollSteadyDeg <= 5.2 &&
    rollMaxDeg >= 2.0 &&
    rollMaxDeg <= 5.2 &&
    residualPct < 5.0 &&
    charmLagMs >= 80 &&
    charmLagMs <= 180 &&
    nanCount === 0;
  return {
    scenario: "SIM-02_CAB_6DOF_JOUNCE_DIVE_AND_CHARM_STEP",
    jointPeakHeaveMm: Number((jointPeakHeaveM * 1000).toFixed(2)),
    diveSteadyDeg: Number(diveSteadyDeg.toFixed(2)),
    diveMaxDeg: Number(diveMaxDeg.toFixed(2)),
    rollSteadyDeg: Number(rollSteadyDeg.toFixed(2)),
    rollMaxDeg: Number(rollMaxDeg.toFixed(2)),
    residualEnergyPct: Number(residualPct.toFixed(3)),
    charmLagMs: Number(charmLagMs.toFixed(1)),
    charmPeakDeg: Number(charmPeakDeg.toFixed(2)),
    nanCount,
    pass,
  };
}

function runM15HapticsProbe(): Record<string, unknown> {
  const dt = 1 / 60;
  const base: GamepadHapticsInput = {
    dtSec: dt,
    surfaceProfile: "HIGHWAY_SMOOTH_ASPHALT",
    speedMps: 16.6,
    cabJounceVelMps: 0,
    cabVerticalPeakG: 1.0,
    engineRpm: 1900,
    throttle01: 0.4,
    brake01: 0,
    exhaustBrakeActive: false,
    wetness01: 0,
    wheelSlipRatio: 0,
    payloadMassKg: 700,
    gradePct: 0,
    gear: "D",
    dockBumperImpact01: 0,
    paused: false,
    focusBlurred: false,
    onFoot: false,
  };
  interface RegimeSample {
    maxLow: number;
    maxHigh: number;
    maxLeft: number;
    maxRight: number;
    peak: number;
  }
  const measure = (over: Partial<GamepadHapticsInput>, frames = 70): RegimeSample => {
    const st = createGamepadHapticsState();
    const res: RegimeSample = { maxLow: 0, maxHigh: 0, maxLeft: 0, maxRight: 0, peak: 0 };
    const inp = { ...base, ...over, dtSec: over.dtSec ?? dt };
    for (let i = 0; i < frames; i += 1) {
      inp.dtSec = over.dtSec ?? dt;
      const ch = stepGamepadHaptics(st, inp);
      res.maxLow = Math.max(res.maxLow, ch.lowFreqHeavy);
      res.maxHigh = Math.max(res.maxHigh, ch.highFreqCrisp);
      res.maxLeft = Math.max(res.maxLeft, ch.leftTriggerBrakeAbs);
      res.maxRight = Math.max(res.maxRight, ch.rightTriggerThrottleLoad);
      res.peak = Math.max(res.peak, ch.lowFreqHeavy, ch.highFreqCrisp, ch.leftTriggerBrakeAbs, ch.rightTriggerThrottleLoad);
    }
    return res;
  };
  const expansion = measure({
    surfaceProfile: "BRIDGE_EXPANSION_JOINT",
    speedMps: 15,
    cabJounceVelMps: 0.35,
    cabVerticalPeakG: 1.5,
  });
  const tunnel = measure({
    surfaceProfile: "TUNNEL_PORTAL_RUMBLE_STRIP",
    speedMps: 16.7,
  });
  const climb = measure({
    surfaceProfile: "TOWNSHIP_PATCHED_QILOU",
    speedMps: 11,
    throttle01: 0.85,
    payloadMassKg: 1200,
    gradePct: 7.0,
    engineRpm: 2300,
  });
  const onFoot = measure({
    surfaceProfile: "TOWNSHIP_PATCHED_QILOU",
    onFoot: true,
    cabJounceVelMps: 0.4,
    throttle01: 0.9,
    brake01: 0.8,
    wetness01: 0.9,
    wheelSlipRatio: 0.5,
  });
  const paused = measure({
    surfaceProfile: "BRIDGE_EXPANSION_JOINT",
    paused: true,
    cabJounceVelMps: 0.4,
    throttle01: 0.9,
  });
  const blurred = measure({
    surfaceProfile: "BRIDGE_EXPANSION_JOINT",
    focusBlurred: true,
    cabJounceVelMps: 0.4,
    throttle01: 0.9,
  });
  // Wet puddle ABS: 2.0 s sampled at 1 ms -> count rising pulse edges (> 0.2)
  const wetSt = createGamepadHapticsState();
  const wetInput: GamepadHapticsInput = {
    ...base,
    dtSec: 0.001,
    surfaceProfile: "HIGHWAY_SMOOTH_ASPHALT",
    speedMps: 11,
    throttle01: 0.25,
    brake01: 0.7,
    wetness01: 0.9,
    wheelSlipRatio: 0.42,
  };
  const sampleSec = 2.0;
  const samples = Math.round(sampleSec / 0.001);
  let risingEdges = 0;
  let prevPulse = false;
  let wetPeakLeft = 0;
  let wetPeakAny = 0;
  for (let i = 0; i < samples; i += 1) {
    const ch = stepGamepadHaptics(wetSt, wetInput);
    const pulse = ch.leftTriggerBrakeAbs > 0.2;
    if (pulse && !prevPulse) risingEdges += 1;
    prevPulse = pulse;
    wetPeakLeft = Math.max(wetPeakLeft, ch.leftTriggerBrakeAbs);
    wetPeakAny = Math.max(wetPeakAny, ch.lowFreqHeavy, ch.highFreqCrisp, ch.leftTriggerBrakeAbs, ch.rightTriggerThrottleLoad);
  }
  const absPulseHz = risingEdges / sampleSec;
  const maxChannelObserved = Number(
    Math.max(
      expansion.peak,
      tunnel.peak,
      climb.peak,
      onFoot.peak,
      paused.peak,
      blurred.peak,
      wetPeakAny,
    ).toFixed(4),
  );
  const onFootAllZero = onFoot.peak === 0;
  const pausedAllZero = paused.peak === 0;
  const blurAllZero = blurred.peak === 0;
  const pass =
    expansion.maxLow >= 0.5 &&
    expansion.maxLow > expansion.maxHigh &&
    tunnel.maxHigh >= 0.4 &&
    tunnel.maxHigh > tunnel.maxLow &&
    absPulseHz >= 11.0 &&
    absPulseHz <= 13.0 &&
    climb.maxRight >= 0.35 &&
    onFootAllZero &&
    pausedAllZero &&
    blurAllZero &&
    maxChannelObserved <= 0.85 + 1e-6;
  return {
    scenario: "SIM-03_GAMEPAD_RUMBLE_ENVELOPE_TELEMETRY",
    regimes: {
      EXPANSION_JOINT: {
        lowFreqHeavy: Number(expansion.maxLow.toFixed(3)),
        highFreqCrisp: Number(expansion.maxHigh.toFixed(3)),
        peak: Number(expansion.peak.toFixed(3)),
      },
      TUNNEL_RUMBLE_STRIP: {
        lowFreqHeavy: Number(tunnel.maxLow.toFixed(3)),
        highFreqCrisp: Number(tunnel.maxHigh.toFixed(3)),
        peak: Number(tunnel.peak.toFixed(3)),
      },
      WET_PUDDLE_ABS: {
        absPulseHz: Number(absPulseHz.toFixed(2)),
        peakLeftTrigger: Number(wetPeakLeft.toFixed(3)),
      },
      CLIMB_2600_LOADED: {
        rightTriggerThrottleLoad: Number(climb.maxRight.toFixed(3)),
        lowFreqHeavy: Number(climb.maxLow.toFixed(3)),
        peak: Number(climb.peak.toFixed(3)),
      },
      ON_FOOT_CARRY: {
        lowFreqHeavy: Number(onFoot.maxLow.toFixed(3)),
        highFreqCrisp: Number(onFoot.maxHigh.toFixed(3)),
        leftTriggerBrakeAbs: Number(onFoot.maxLeft.toFixed(3)),
        rightTriggerThrottleLoad: Number(onFoot.maxRight.toFixed(3)),
        peak: Number(onFoot.peak.toFixed(3)),
      },
    },
    thermalCapMax: 0.85,
    maxChannelObserved,
    pausedZeroMax: Number(paused.peak.toFixed(3)),
    blurZeroMax: Number(blurred.peak.toFixed(3)),
    pass,
  };
}

function runM15DeliveryProbe(): {
  scenario: string;
  manifest: {
    shiftId: string;
    totalStops: number;
    totalParcels: number;
    totalMassKg: number;
    expectedTotalCodNt: number;
    archetypes: string[];
    locationNamesZh: string[];
  };
  parkingBrakeOffRejected: boolean;
  parkingBrakeOffBlockReason: string;
  smartLockerTransitions: string[];
  lockerSlotIds: string[];
  codDiscrepancy: number;
  codZeroDiscrepancy: boolean;
  expectedCodNt: number;
  collectedCodNt: number;
  earnedXp: number;
  previousXp: number;
  newTotalXp: number;
  xpPositiveProgression: boolean;
  promoted: boolean;
  previousTier: string;
  newTier: string;
  stopsCompleted: number;
  custodyConserved: boolean;
  finalPhase: string;
  diegeticSummaryZh: string;
  diegeticBadgesOk: boolean;
  pass: boolean;
} {
  const manifest = generateEastTaiwanShiftManifest({
    seed: 1504,
    stopCount: 5,
    includeAllArchetypes: true,
  });
  const director = createOnFootDeliveryDirector(manifest);
  const tracker = createCargoFragilityTracker(manifest);
  const stop0 = getCurrentManifestStop(director)!;
  updateDrivingApproachToBay(director, stop0.bayWorldX + 1.5, stop0.bayWorldZ);
  const rejected = attemptCabDismount(director, {
    x: stop0.bayWorldX,
    z: stop0.bayWorldZ,
    speedKmh: 0,
    parkingBrake: false,
    gear: "P",
    hazardLightsOn: true,
  });
  const smartLockerTransitions: string[] = [];
  const lockerSlotIds: string[] = [];
  for (let s = 0; s < manifest.totalStops; s += 1) {
    const stop = getCurrentManifestStop(director)!;
    updateDrivingApproachToBay(director, stop.bayWorldX + 1.5, stop.bayWorldZ);
    const dismount = attemptCabDismount(director, {
      x: stop.bayWorldX,
      z: stop.bayWorldZ,
      speedKmh: 0,
      parkingBrake: true,
      gear: "P",
      hazardLightsOn: true,
    });
    if (!dismount.allowed) {
      continue;
    }
    beginOnFootCarry(director);
    moveOnFootClamped(director, stop.bayWorldX + 6.0, stop.bayWorldZ + 2.0);
    enterStopInteractionZone(director);
    let stopCod = 0;
    for (const parcel of stop.parcels) {
      stopCod += parcel.codAmountNt;
      scanStopParcelBarcode(director, parcel.barcode);
      if (parcel.lockerSlotId !== null) {
        lockerSlotIds.push(parcel.lockerSlotId);
        const before = director.lockerDoorsBySlot.get(parcel.lockerSlotId);
        popSmartLockerDoor(director, parcel.lockerSlotId);
        const popped = director.lockerDoorsBySlot.get(parcel.lockerSlotId);
        insertParcelAndCloseSmartLockerDoor(director, parcel.lockerSlotId);
        const closed = director.lockerDoorsBySlot.get(parcel.lockerSlotId);
        smartLockerTransitions.push(`${before}->${popped}->${closed}`);
      }
    }
    finalizeStopInteractionAndStamp(director, stop.deadlineSec - 40, stopCod);
    moveOnFootClamped(director, stop.bayWorldX + 1.0, stop.bayWorldZ);
    remountCabFromOnFoot(director);
    advanceDirectorAfterRemount(director);
  }
  const payout = settleCourierShiftPayout({
    manifest,
    tracker,
    stopCompletions: director.stopCompletions,
    remittedCodNt: director.totalCollectedCodPouchNt,
    currentReputationXp: 1450,
  });
  const custody = auditParcelCustodyConservation(director);
  const diegeticBadgesOk =
    payout.diegeticSummaryZh.includes("準時送達") &&
    payout.diegeticSummaryZh.includes("冷鏈完好") &&
    payout.diegeticSummaryZh.includes("COD 結算零誤差");
  const parkingBrakeOffBlocked =
    rejected.allowed === false && rejected.blockingReasons.includes("PARKING_BRAKE_OFF");
  const lockerOk =
    smartLockerTransitions.length > 0 &&
    smartLockerTransitions.every((t) => t === "CLOSED->POPPED_OPEN->CLOSED_LOCKED");
  const xpPositiveProgression = payout.newTotalXp > payout.previousXp && payout.earnedXp > 0;
  const pass =
    parkingBrakeOffBlocked &&
    lockerOk &&
    payout.codDiscrepancy === 0 &&
    payout.codZeroDiscrepancy &&
    xpPositiveProgression &&
    custody.conserved &&
    director.phase === "SHIFT_SETTLEMENT" &&
    director.stopCompletions.length === 5 &&
    diegeticBadgesOk;
  return {
    scenario: "SIM-04_CLOSED_LOOP_MULTISTOP_DELIVERY_SHIFT",
    manifest: {
      shiftId: manifest.shiftId,
      totalStops: manifest.totalStops,
      totalParcels: manifest.totalParcels,
      totalMassKg: manifest.totalMassKg,
      expectedTotalCodNt: manifest.expectedTotalCodNt,
      archetypes: manifest.stops.map((s) => s.archetype),
      locationNamesZh: manifest.stops.map((s) => s.locationNameZh),
    },
    parkingBrakeOffRejected: parkingBrakeOffBlocked,
    parkingBrakeOffBlockReason: rejected.blockingReasons.join(","),
    smartLockerTransitions,
    lockerSlotIds,
    codDiscrepancy: payout.codDiscrepancy,
    codZeroDiscrepancy: payout.codZeroDiscrepancy,
    expectedCodNt: payout.expectedCodNt,
    collectedCodNt: payout.collectedCodNt,
    earnedXp: payout.earnedXp,
    previousXp: payout.previousXp,
    newTotalXp: payout.newTotalXp,
    xpPositiveProgression,
    promoted: payout.promoted,
    previousTier: payout.previousTier,
    newTier: payout.newTier,
    stopsCompleted: director.stopCompletions.length,
    custodyConserved: custody.conserved,
    finalPhase: director.phase,
    diegeticSummaryZh: payout.diegeticSummaryZh,
    diegeticBadgesOk,
    pass,
  };
}

// Pre-allocated zero-GC SIM-05 singletons (created once at module load)
const GC_POOL = createTaiwanTrafficPool(1506);
const GC_HASH = createSpatialHashPool();
const GC_CAB = createCabSuspension6DofState(2.85);
const GC_HAP = createGamepadHapticsState();
const GC_MATRICES = new Float32Array(72 * 16);
const GC_SIGNALS = new Float32Array(72 * 4);
const GC_BOX = { active: false, centerX: 0, centerZ: 0, approachHeadingRad: 0, signalPhase: "MAIN_GREEN" as IntersectionSignalPhase };
const GC_TRUCK = {
  active: true,
  x: 0,
  z: -1.8,
  headingRad: 0,
  speedMps: 0,
  halfLenM: 3.05,
  halfWidM: 1.08,
  turnSignal: "OFF" as TurnSignalState,
  hazardLightsOn: false,
  gear: "D" as TruckGearState,
  distToDeliveryBayM: 999,
};
const GC_TRAFFIC_CTX = {
  dtSec: 1 / 60,
  roadZoneMask: ZONE_QILOU_ARCADE,
  corridorHeadingRad: 0,
  mainLaneTrafficSpeedKmh: 36,
  clearCurbWidthM: 1.6,
  sightDistanceM: 180,
  daizhuanBox: GC_BOX as DaizhuanBoxSpec | null,
  playerTruck: GC_TRUCK as PlayerTruckTrafficState | null,
};
const GC_CAB_INPUT = {
  dtSec: 1 / 60,
  speedMps: 14,
  longitudinalAccelMps2: 0,
  lateralAccelMps2: 0,
  crosswindMps: 0,
  surfaceProfile: "HIGHWAY_SMOOTH_ASPHALT" as EastTaiwanSurfaceProfile,
};
const GC_HAP_INPUT = {
  dtSec: 1 / 60,
  surfaceProfile: "TOWNSHIP_PATCHED_QILOU" as EastTaiwanSurfaceProfile,
  speedMps: 12,
  cabJounceVelMps: 0.06,
  cabVerticalPeakG: 1.08,
  engineRpm: 1850,
  throttle01: 0.5,
  brake01: 0.18,
  exhaustBrakeActive: false,
  wetness01: 0.62,
  wheelSlipRatio: 0.22,
  payloadMassKg: 800,
  gradePct: 2.5,
  gear: "D" as TruckGearState,
  dockBumperImpact01: 0,
  paused: false,
  focusBlurred: false,
  onFoot: false,
};

function runM15ZeroGcProbe(): Record<string, unknown> {
  const warmupFrames = 90;
  const measureFrames = 600;
  resetTaiwanTrafficPool(GC_POOL, 1506);
  for (let i = 0; i < 18; i += 1) {
    spawnTrafficAgent(GC_POOL, {
      kind: AGENT_KIND_SCOOTER_125CC,
      x: 18 + i * 6.5,
      z: -2.4,
      headingRad: 0,
      speedMps: 7.6,
      desiredSpeedMps: 9.5,
      laneLateralOffsetM: -2.4,
    });
  }
  for (let i = 0; i < 6; i += 1) {
    spawnTrafficAgent(GC_POOL, {
      kind: i % 2 === 0 ? AGENT_KIND_SEDAN : AGENT_KIND_COURIER_T1_FLATBED,
      x: 24 + i * 17,
      z: -1.5,
      headingRad: 0,
      speedMps: 9.2,
      desiredSpeedMps: 10.5,
      laneLateralOffsetM: -1.5,
    });
  }
  resetCabSuspension6DofState(GC_CAB);
  resetGamepadHapticsState(GC_HAP);
  let nanCount = 0;
  let hapMax = 0;
  const stepOne = (f: number): void => {
    GC_CAB_INPUT.longitudinalAccelMps2 = Math.sin(f * 0.05) * 2.4;
    GC_CAB_INPUT.lateralAccelMps2 = Math.cos(f * 0.043) * 1.7;
    GC_CAB_INPUT.speedMps = 14;
    stepCabSuspension6Dof(GC_CAB, GC_CAB_INPUT);
    stepTaiwanTrafficPool(GC_POOL, GC_HASH, GC_TRAFFIC_CTX);
    writeThinInstanceMatricesAndSignals(GC_POOL, GC_MATRICES, GC_SIGNALS);
    GC_HAP_INPUT.brake01 = 0.2 + 0.15 * Math.sin(f * 0.09);
    GC_HAP_INPUT.throttle01 = 0.5 + 0.12 * Math.cos(f * 0.07);
    const ch: GamepadHapticsChannels = stepGamepadHaptics(GC_HAP, GC_HAP_INPUT);
    hapMax = Math.max(hapMax, ch.lowFreqHeavy, ch.highFreqCrisp, ch.leftTriggerBrakeAbs, ch.rightTriggerThrottleLoad);
    if (GC_CAB.nanCount > 0) nanCount = GC_CAB.nanCount;
  };
  for (let f = 0; f < warmupFrames; f += 1) stepOne(f);
  const perfMem = (typeof performance !== "undefined"
    ? (performance as unknown as { memory?: { usedJSHeapSize?: number } }).memory
    : undefined) as { usedJSHeapSize?: number } | undefined;
  const heapSupported = Boolean(perfMem && typeof perfMem.usedJSHeapSize === "number");
  const heapStartBytes = heapSupported ? Math.max(0, perfMem!.usedJSHeapSize ?? 0) : 0;
  for (let f = 0; f < measureFrames; f += 1) stepOne(warmupFrames + f);
  const heapEndBytes = heapSupported ? Math.max(0, perfMem!.usedJSHeapSize ?? 0) : 0;
  const heapGrowthMB = heapSupported ? Math.max(0, (heapEndBytes - heapStartBytes) / (1024 * 1024)) : 0;
  const activeAgents = GC_POOL.activeScooterCount + GC_POOL.activeCarCount;
  const pass = nanCount === 0 && (heapSupported ? heapGrowthMB < 1.0 : true) && hapMax <= 0.85 + 1e-6;
  return {
    scenario: "SIM-05_ZERO_GC_AND_M14_AUDIO_LOCK",
    frames: measureFrames,
    warmupFrames,
    heapSupported,
    heapGrowthMB: Number(heapGrowthMB.toFixed(4)),
    heapStartMB: Number((heapStartBytes / (1024 * 1024)).toFixed(3)),
    heapEndMB: Number((heapEndBytes / (1024 * 1024)).toFixed(3)),
    activeAgents,
    hapticsMaxChannel: Number(hapMax.toFixed(4)),
    nanCount,
    pass,
  };
}

export function installWindowM15Probes(): void {
  if (typeof window === "undefined") return;
  const w = window as unknown as Record<string, unknown>;
  if (w.__courierM15ProbesInstalled === true) return;
  w.__courierM15ProbesInstalled = true;
  w.__courierM15TrafficProbe = () => runM15TrafficProbe();
  w.__courierM15Cab6DofProbe = () => runM15Cab6DofProbe();
  w.__courierM15HapticsProbe = () => runM15HapticsProbe();
  w.__courierM15DeliveryProbe = () => runM15DeliveryProbe();
  w.__courierM15ZeroGcProbe = () => runM15ZeroGcProbe();
}

// ===========================================================================
// 2. Runtime Types & Staging Options
// ===========================================================================

interface TruckLike {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  physics?: {
    blinker?: string;
    handbrakeEngaged?: boolean;
    lightsOn?: boolean;
  };
  tractorRoot?: TransformNode;
}

export interface M15RuntimeDeps {
  readonly m14: M14AaAtmosphereController | null;
  readonly truck: TruckLike | null;
  readonly getRig: () => M4CockpitRig | null;
  readonly onFoot: OnFootController | null;
  readonly courierDebug?: {
    m8?: {
      setDoorState?: (opts: { rearOpen: boolean; sideOpen?: boolean }) => unknown;
    };
  } | null;
  readonly isPaused?: () => boolean;
}

export interface M15WorldTrafficSpec {
  readonly kind: TrafficAgentKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly headingRad: number;
  readonly speedMps?: number;
  readonly desiredSpeedMps?: number;
  readonly laneLat?: number;
  readonly state?: number;
  readonly brake?: number;
  readonly blinkerDir?: number;
  readonly tint?: readonly [number, number, number];
  readonly oncoming?: boolean;
}

export interface M15StageOptions {
  readonly groundY?: number;
  readonly worldTraffic?: readonly M15WorldTrafficSpec[];
  readonly boxFwd?: number;
  readonly boxRight?: number;
  readonly hazard?: boolean;
  readonly rearOpen?: boolean;
  readonly onFootForwardM?: number;
  readonly onFootRightM?: number;
  readonly onFootYawOffsetRad?: number;
  readonly onFootPitchRad?: number;
  readonly lookForwardM?: number;
  readonly lookRightM?: number;
  readonly lookUpM?: number;
}

interface ThinMeshEntry {
  readonly mesh: Mesh;
  readonly colorBound: boolean;
  readonly visibilityMode: "all" | "riding" | "parked";
}

interface ThinArchetypeRecord {
  readonly kind: TrafficAgentKind;
  readonly capacity: number;
  readonly matricesRaw: Float32Array;
  readonly signalsRaw: Float32Array;
  readonly meshes: ThinMeshEntry[];
  activeCount: number;
}

interface TruckPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly fx: number;
  readonly fz: number;
  readonly rx: number;
  readonly rz: number;
}

// M15.3 P0-1: glTF +Z forward with Babylon glTF __root__ scale(1,1,-1) maps to local +X (pool forward) at rotation.y = -PI/2.
const ARCHETYPE_SOURCES: readonly {
  readonly kind: TrafficAgentKind;
  readonly name: string;
  readonly glb: string;
  readonly nodeName: string;
  readonly capacity: number;
  readonly baseYawRad: number;
}[] = [
  { kind: AGENT_KIND_SCOOTER_125CC, name: "scooter_125cc", glb: "assets/m13/m13_tw_streetkit_props.glb", nodeName: "sm_parked_scooter_125cc", capacity: 48, baseYawRad: -Math.PI * 0.5 },
  { kind: AGENT_KIND_SEDAN, name: "sedan", glb: "assets/m13/m13_fleet_t1_blue_pickup.glb", nodeName: "LOD0", capacity: 24, baseYawRad: -Math.PI * 0.5 },
  { kind: AGENT_KIND_COURIER_T1_FLATBED, name: "t1_flatbed", glb: "assets/m13/m13_fleet_t1_blue_pickup.glb", nodeName: "LOD0", capacity: 24, baseYawRad: -Math.PI * 0.5 },
  { kind: AGENT_KIND_COURIER_T2A_DRYBOX, name: "t2a_drybox", glb: "assets/m13/m13_fleet_t2a_dongrong_box.glb", nodeName: "LOD0", capacity: 24, baseYawRad: -Math.PI * 0.5 },
  { kind: AGENT_KIND_COURIER_T2B_REEFER, name: "t2b_reefer", glb: "assets/m13/m13_fleet_t2b_shanmao_reefer.glb", nodeName: "LOD0", capacity: 24, baseYawRad: -Math.PI * 0.5 },
];

const HAZARD_YELLOW = "#F59E0B";
const STEEL_GREY = "#8A949E";
const KRAFT_BROWN = "#B98955";

// ===========================================================================
// 3. M15.2 Living Taiwan World Runtime
// ===========================================================================

export class M15LivingWorldRuntime {
  readonly scene: Scene;
  private readonly deps: M15RuntimeDeps;
  private readonly pbr: PbrMaterialLibraryV2;
  private readonly pool: TaiwanTrafficPool;
  private readonly hash: SpatialHashPool;
  private readonly cabState: CabSuspension6DofState;
  private readonly hapState: GamepadHapticsState;

  private trafficRoot: TransformNode | null = null;
  private readonly archetypes = new Map<number, ThinArchetypeRecord>();
  private mountPromise: Promise<void> | null = null;
  private ready = false;

  private stageRoot: TransformNode | null = null;
  private handheldRoot: TransformNode | null = null;
  private stageOwnedMaterials: Material[] = [];
  private stageOwnedTextures: Texture[] = [];

  private showcaseStill: number | null = null;
  private focusBlurred = false;
  private liveRecycleTimer = 0;
  private liveHapTimer = 0;
  private lastHaptics: GamepadHapticsChannels = {
    lowFreqHeavy: 0,
    highFreqCrisp: 0,
    leftTriggerBrakeAbs: 0,
    rightTriggerThrottleLoad: 0,
  };
  private gamepadVibrationSupported = false;

  private static readonly byScene = new WeakMap<Scene, M15LivingWorldRuntime>();

  static forScene(scene: Scene, deps: M15RuntimeDeps): M15LivingWorldRuntime {
    let r = M15LivingWorldRuntime.byScene.get(scene);
    if (!r) {
      r = new M15LivingWorldRuntime(scene, deps);
      M15LivingWorldRuntime.byScene.set(scene, r);
    }
    return r;
  }

  static peekForScene(scene: Scene): M15LivingWorldRuntime | null {
    return M15LivingWorldRuntime.byScene.get(scene) ?? null;
  }

  private constructor(scene: Scene, deps: M15RuntimeDeps) {
    this.scene = scene;
    this.deps = deps;
    this.pbr = PbrMaterialLibraryV2.forScene(scene);
    this.pool = createTaiwanTrafficPool(1504);
    this.hash = createSpatialHashPool();
    this.cabState = createCabSuspension6DofState(2.85);
    this.hapState = createGamepadHapticsState();
    if (typeof window !== "undefined") {
      window.addEventListener("blur", () => {
        this.focusBlurred = true;
      });
      window.addEventListener("focus", () => {
        this.focusBlurred = false;
      });
    }
  }

  get readyState(): boolean {
    return this.ready;
  }

  get activeAgents(): number {
    return this.pool.activeScooterCount + this.pool.activeCarCount;
  }

  // -------------------------------------------------------------------------
  // Thin-instance M13 GLB template loading
  // -------------------------------------------------------------------------
  waitReady(timeoutMs = 30000): Promise<void> {
    if (this.ready) return Promise.resolve();
    if (!this.mountPromise) this.mountPromise = this.mountTemplates();
    return Promise.race([
      this.mountPromise,
      new Promise<void>((resolve) => {
        if (typeof window !== "undefined") window.setTimeout(() => resolve(), timeoutMs);
      }),
    ]);
  }

  private getOrCreateSharedPbr(
    name: string,
    hex: string,
    roughness: number,
    metallic: number,
    emissiveHex?: string,
    emissiveIntensity = 0.0,
  ): PBRMaterial {
    const existing = this.scene.getMaterialByName(name) as PBRMaterial | null;
    if (existing) return existing;
    const mat = new PBRMaterial(name, this.scene);
    // PBRMaterial.albedoColor is linear-space in Babylon; convert sRGB hex cleanly so dark rubber/vinyl/jackets stay rich dark charcoal!
    mat.albedoColor = Color3.FromHexString(hex).toLinearSpace();
    mat.roughness = roughness;
    mat.metallic = metallic;
    mat.environmentIntensity = 0.85;
    if (emissiveHex && emissiveIntensity > 0) {
      mat.emissiveColor = Color3.FromHexString(emissiveHex).toLinearSpace();
      mat.emissiveIntensity = emissiveIntensity;
    }
    return mat;
  }

  private buildScooterRiderThinMeshes(
    matricesRaw: Float32Array,
    tireDarkMat: PBRMaterial,
    seatVinylMat: PBRMaterial,
    helmetMat: PBRMaterial,
  ): ThinMeshEntry[] {
    // Low-poly helmeted Taiwanese commuter rider in scooter-local coordinates (+X forward, +Y up, +Z left).
    // Seat sits around X=-0.30..+0.05 Y=0.76, floorboard X=+0.05..+0.40 Y=0.25, grips X=+0.42 Y=0.96 Z=+-0.30.
    const clothingParts: Mesh[] = [];
    const darkParts: Mesh[] = [];
    const helmetParts: Mesh[] = [];

    const addBox = (
      arr: Mesh[],
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      rx = 0,
      ry = 0,
      rz = 0,
    ) => {
      const m = MeshBuilder.CreateBox("m15_rp", { width: w, height: h, depth: d }, this.scene);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      arr.push(m);
    };

    // Pelvis + riding jacket torso leaning gently forward toward handlebars
    addBox(clothingParts, 0.24, 0.16, 0.299, -0.18, 0.86, 0.0, 0, 0, -0.10);
    addBox(clothingParts, 0.22, 0.46, 0.334, -0.11, 1.13, 0.0, 0, 0, -0.22);
    // Shoulders collar
    addBox(clothingParts, 0.16, 0.10, 0.370, -0.05, 1.34, 0.0, 0, 0, -0.18);
    // Left & right arms reaching to grips + thighs/shins to floorboard
    for (const side of [-1, 1]) {
      // Upper arm
      addBox(clothingParts, 0.28, 0.10, 0.10, 0.06, 1.22, side * 0.22, 0, -side * 0.22, -0.62);
      // Forearm reaching grips
      addBox(clothingParts, 0.28, 0.085, 0.085, 0.28, 1.05, side * 0.28, 0, -side * 0.14, -0.42);
      // Gloves on grips
      addBox(darkParts, 0.09, 0.075, 0.08, 0.41, 0.96, side * 0.30, 0, 0, 0);
      // Thigh
      addBox(darkParts, 0.34, 0.12, 0.13, -0.01, 0.75, side * 0.14, 0, side * 0.14, -0.34);
      // Lower leg / shin
      addBox(darkParts, 0.11, 0.38, 0.11, 0.16, 0.50, side * 0.16, 0, 0, 0.12);
      // Boot on floorboard
      addBox(darkParts, 0.22, 0.09, 0.11, 0.20, 0.29, side * 0.15, 0, 0, 0);
    }

    // Neck + 3/4 Taiwanese commuter helmet shell (smooth dome) + dark smoked flip-down visor
    const neck = MeshBuilder.CreateCylinder("m15_rneck", { diameter: 0.10, height: 0.10, tessellation: 8 }, this.scene);
    neck.position.set(-0.04, 1.40, 0);
    darkParts.push(neck);

    const dome = MeshBuilder.CreateSphere("m15_rhelm", { diameterX: 0.27, diameterY: 0.26, diameterZ: 0.24, segments: 10 }, this.scene);
    dome.position.set(-0.02, 1.52, 0);
    helmetParts.push(dome);
    // Lower cheek wrap of 3/4 open-face helmet
    const cheek = MeshBuilder.CreateCylinder("m15_rcheek", { diameterTop: 0.24, diameterBottom: 0.21, height: 0.11, tessellation: 10 }, this.scene);
    cheek.position.set(-0.04, 1.44, 0);
    helmetParts.push(cheek);
    // Dark smoked polycarbonate visor facing +X forward
    const visor = MeshBuilder.CreateCylinder("m15_rvisor", { diameter: 0.255, height: 0.12, tessellation: 10, arc: 0.42 }, this.scene);
    visor.position.set(0.01, 1.49, 0);
    visor.rotation.y = -Math.PI * 0.42;
    darkParts.push(visor);

    const out: ThinMeshEntry[] = [];
    const finish = (name: string, parts: Mesh[], mat: PBRMaterial) => {
      const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false);
      if (!merged) return;
      merged.name = name;
      merged.parent = this.trafficRoot;
      merged.position.set(0, 0, 0);
      merged.rotation.set(0, 0, 0);
      merged.scaling.set(1, 1, 1);
      merged.material = mat;
      merged.hasVertexAlpha = false;
      merged.useVertexColors = false;
      merged.isPickable = false;
      merged.checkCollisions = false;
      merged.receiveShadows = true;
      merged.alwaysSelectAsActiveMesh = true;
      merged.thinInstanceSetBuffer("matrix", matricesRaw, 16, false);
      merged.thinInstanceCount = 0;
      merged.setEnabled(false);
      out.push({ mesh: merged, colorBound: false, visibilityMode: "riding" });
    };

    finish("m15ti_scooter_rider_jacket", clothingParts, seatVinylMat);
    finish("m15ti_scooter_rider_dark", darkParts, tireDarkMat);
    finish("m15ti_scooter_rider_helmet", helmetParts, helmetMat);
    return out;
  }

  private async mountTemplates(): Promise<void> {
    try {
      this.trafficRoot = new TransformNode("m15_trafficRoot", this.scene);
      const assetsMgr = M13AaAssetsManager.forScene(this.scene);
      const tmpV = new Vector3();

      // Shared M15.3 P0-2 scooter PBR materials (also reused by S1/S9 steel props -> tiny material footprint)
      const scooterTireMat = this.getOrCreateSharedPbr("m15_scooterTireRubberMat", "#181A1D", 0.90, 0.04);
      const scooterSeatMat = this.getOrCreateSharedPbr("m15_scooterVinylSeatMat", "#23262B", 0.78, 0.05);
      const scooterChromeMat = this.getOrCreateSharedPbr("m15_scooterChromeMat", "#B8BEC6", 0.28, 0.86);
      const scooterHeadlightMat = this.getOrCreateSharedPbr("m15_scooterHeadlightMat", "#FFF2CC", 0.14, 0.08, "#FFE6A3", 0.55);
      const scooterTaillightMat = this.getOrCreateSharedPbr("m15_scooterTaillightMat", "#B81D1D", 0.18, 0.08, "#DC2626", 0.65);
      const riderHelmetMat = this.getOrCreateSharedPbr("m15_scooterRiderHelmetMat", "#D5DCE4", 0.24, 0.16);

      interface BakeBucket {
        readonly mat: Material;
        readonly label: string;
        readonly colorBound: boolean;
        readonly visibilityMode: "all" | "riding" | "parked";
        readonly pos: number[];
        readonly norm: number[];
        readonly uv: number[];
        readonly tan: number[];
        readonly idx: number[];
        hasTan: boolean;
      }

      const appendTriangle = (
        bucket: BakeBucket,
        i0: number,
        i1: number,
        i2: number,
        pos: Float32Array | number[],
        norm: Float32Array | number[] | null,
        uv: Float32Array | number[] | null,
        tan: Float32Array | number[] | null,
        wm: Matrix,
      ) => {
        const base = bucket.pos.length / 3;
        const tri = [i0, i1, i2];
        for (const vi of tri) {
          tmpV.set(pos[vi * 3]!, pos[vi * 3 + 1]!, pos[vi * 3 + 2]!);
          Vector3.TransformCoordinatesToRef(tmpV, wm, tmpV);
          bucket.pos.push(tmpV.x, tmpV.y, tmpV.z);
          if (norm) {
            tmpV.set(norm[vi * 3]!, norm[vi * 3 + 1]!, norm[vi * 3 + 2]!);
            Vector3.TransformNormalToRef(tmpV, wm, tmpV);
            const len = Math.max(1e-6, Math.hypot(tmpV.x, tmpV.y, tmpV.z));
            bucket.norm.push(tmpV.x / len, tmpV.y / len, tmpV.z / len);
          }
          if (uv) {
            bucket.uv.push(uv[vi * 2]!, uv[vi * 2 + 1]!);
          }
          if (tan && bucket.hasTan) {
            tmpV.set(tan[vi * 4]!, tan[vi * 4 + 1]!, tan[vi * 4 + 2]!);
            Vector3.TransformNormalToRef(tmpV, wm, tmpV);
            const len = Math.max(1e-6, Math.hypot(tmpV.x, tmpV.y, tmpV.z));
            bucket.tan.push(tmpV.x / len, tmpV.y / len, tmpV.z / len, tan[vi * 4 + 3]!);
          }
        }
        bucket.idx.push(base, base + 1, base + 2);
      };

      for (const spec of ARCHETYPE_SOURCES) {
        const container = await assetsMgr.instantiateM15TrafficContainer(spec.glb, `m15ti_src_${spec.name}`);
        if (!container) continue;
        try {
          for (const rn of container.rootNodes) {
            rn.parent = null;
            rn.rotationQuaternion = null;
            rn.rotation.y = spec.baseYawRad;
            rn.computeWorldMatrix(true);
          }
          const allMeshes: Mesh[] = [];
          for (const rn of container.rootNodes) {
            rn.computeWorldMatrix(true);
            if (rn instanceof Mesh && rn.getTotalVertices() > 0) allMeshes.push(rn);
            for (const cm of rn.getChildMeshes(false)) {
              if (cm instanceof Mesh && cm.getTotalVertices() > 0) allMeshes.push(cm);
            }
          }
          const lower = spec.nodeName.toLowerCase();
          const matched = allMeshes.filter((m) => {
            const nm = m.name.toLowerCase();
            if (nm.endsWith(`_${lower}`) || nm.includes(`_${lower}_`)) return true;
            let p = m.parent;
            while (p) {
              const pn = p.name.toLowerCase();
              if (pn.endsWith(`_${lower}`)) return true;
              p = p.parent;
            }
            return false;
          });
          // Bake each matched source sub-mesh into independent geometry grouped per material (and per COLOR_0 part on scooter)
          const buckets = new Map<string, BakeBucket>();
          const getBucket = (
            key: string,
            mat: Material,
            label: string,
            colorBound: boolean,
            visibilityMode: "all" | "riding" | "parked",
            hasTan: boolean,
          ): BakeBucket => {
            let b = buckets.get(key);
            if (!b) {
              b = { mat, label, colorBound, visibilityMode, pos: [], norm: [], uv: [], tan: [], idx: [], hasTan };
              buckets.set(key, b);
            }
            if (!hasTan) b.hasTan = false;
            return b;
          };

          for (const src of matched) {
            src.computeWorldMatrix(true);
            const wm = src.getWorldMatrix();
            const srcMat = src.material;
            if (!srcMat) continue;
            const pos = src.getVerticesData(VertexBuffer.PositionKind);
            const idx = src.getIndices();
            if (!pos || pos.length === 0 || !idx || idx.length === 0) continue;
            const norm = src.getVerticesData(VertexBuffer.NormalKind);
            const uv = src.getVerticesData(VertexBuffer.UVKind);
            const tan = src.getVerticesData(VertexBuffer.TangentKind);
            const col = src.getVerticesData(VertexBuffer.ColorKind);
            const matName = (srcMat as unknown as { name?: string }).name ?? "";

            // M15.3 P0-2: Split scooter non-body primitives by baked COLOR_0 into dark rubber tires,
            // dark vinyl seat/floorboard, metallic chrome rims/mirrors, glossy red taillight, warm headlight,
            // and a parked-only kickstand — keeping INSTANCESCOLOR tint strictly on `mat_tw_scooter_body`!
            if (spec.kind === AGENT_KIND_SCOOTER_125CC && col && /props_paint|props_steel/i.test(matName)) {
              const stride = Math.round(col.length / (pos.length / 3));
              const isSteel = /props_steel/i.test(matName);
              for (let t = 0; t + 2 < idx.length; t += 3) {
                const i0 = idx[t]!;
                const i1 = idx[t + 1]!;
                const i2 = idx[t + 2]!;
                const r = col[i0 * stride] ?? 1;
                const g = col[i0 * stride + 1] ?? 1;
                const bVal = col[i0 * stride + 2] ?? 1;
                let bucket: BakeBucket;
                if (isSteel) {
                  // Dark 24-vert sub-part at Y <= 0.24 is the side kickstand -> parked harbor scooters only!
                  if (r < 0.12 && g < 0.12 && bVal < 0.12) {
                    bucket = getBucket("scooter_kickstand", scooterTireMat, "kickstand", false, "parked", false);
                  } else {
                    bucket = getBucket("scooter_chrome", scooterChromeMat, "chrome", false, "all", false);
                  }
                } else {
                  if (r > 0.78 && g > 0.72) {
                    bucket = getBucket("scooter_headlight", scooterHeadlightMat, "headlight", false, "all", false);
                  } else if (r > 0.45 && g < 0.18) {
                    bucket = getBucket("scooter_taillight", scooterTaillightMat, "taillight", false, "all", false);
                  } else if (r > 0.012 || g > 0.012 || bVal > 0.018) {
                    // 0.02, 0.02, 0.03 -> vinyl seat & floorboard
                    bucket = getBucket("scooter_seat", scooterSeatMat, "seat", false, "all", false);
                  } else {
                    // 0.00, 0.01, 0.01 -> matte charcoal rubber tires, mudguards, handlebar grips
                    bucket = getBucket("scooter_tire", scooterTireMat, "tire", false, "all", false);
                  }
                }
                appendTriangle(bucket, i0, i1, i2, pos, norm, uv, null, wm);
              }
              continue;
            }

            const colorBound =
              spec.kind === AGENT_KIND_SCOOTER_125CC
                ? /scooter_body/i.test(matName)
                : /cab_taiwan_blue/i.test(matName);
            const key = `mat_${srcMat.uniqueId}`;
            const bucket = getBucket(key, srcMat, matName || "mat", colorBound, "all", Boolean(tan));
            const base = bucket.pos.length / 3;
            for (let i = 0; i < pos.length; i += 3) {
              tmpV.set(pos[i]!, pos[i + 1]!, pos[i + 2]!);
              Vector3.TransformCoordinatesToRef(tmpV, wm, tmpV);
              bucket.pos.push(tmpV.x, tmpV.y, tmpV.z);
            }
            if (norm) {
              for (let i = 0; i < norm.length; i += 3) {
                tmpV.set(norm[i]!, norm[i + 1]!, norm[i + 2]!);
                Vector3.TransformNormalToRef(tmpV, wm, tmpV);
                const len = Math.max(1e-6, Math.hypot(tmpV.x, tmpV.y, tmpV.z));
                bucket.norm.push(tmpV.x / len, tmpV.y / len, tmpV.z / len);
              }
            }
            if (uv) {
              for (let i = 0; i < uv.length; i += 1) bucket.uv.push(uv[i]!);
            }
            if (tan && bucket.hasTan) {
              for (let i = 0; i < tan.length; i += 4) {
                tmpV.set(tan[i]!, tan[i + 1]!, tan[i + 2]!);
                Vector3.TransformNormalToRef(tmpV, wm, tmpV);
                const len = Math.max(1e-6, Math.hypot(tmpV.x, tmpV.y, tmpV.z));
                bucket.tan.push(tmpV.x / len, tmpV.y / len, tmpV.z / len, tan[i + 3]!);
              }
            }
            for (let i = 0; i < idx.length; i += 1) bucket.idx.push(idx[i]! + base);
          }

          const capacity = spec.capacity;
          const matricesRaw = new Float32Array(capacity * 16);
          const signalsRaw = new Float32Array(capacity * 4);
          const entries: ThinMeshEntry[] = [];
          let idxMat = 0;
          for (const bucket of buckets.values()) {
            let useMat: Material = bucket.mat;
            if (bucket.colorBound && typeof (bucket.mat as PBRMaterial).clone === "function") {
              const cloned = (bucket.mat as PBRMaterial).clone(`m15ti_${spec.name}_${bucket.label}_colMat`);
              if (cloned) useMat = cloned;
            }
            const mesh = new Mesh(`m15ti_${spec.name}_${idxMat}_${bucket.label}`, this.scene);
            idxMat += 1;
            mesh.parent = this.trafficRoot;
            mesh.position.set(0, 0, 0);
            mesh.rotation.set(0, 0, 0);
            mesh.scaling.set(1, 1, 1);
            const vCount = bucket.pos.length / 3;
            mesh.setVerticesData(VertexBuffer.PositionKind, new Float32Array(bucket.pos), false);
            if (bucket.norm.length === bucket.pos.length) {
              mesh.setVerticesData(VertexBuffer.NormalKind, new Float32Array(bucket.norm), false);
            }
            if (bucket.uv.length === vCount * 2) {
              mesh.setVerticesData(VertexBuffer.UVKind, new Float32Array(bucket.uv), false);
            }
            if (bucket.hasTan && bucket.tan.length === vCount * 4) {
              mesh.setVerticesData(VertexBuffer.TangentKind, new Float32Array(bucket.tan), false);
            }
            mesh.setIndices(new Uint32Array(bucket.idx), 3);
            mesh.material = useMat;
            mesh.hasVertexAlpha = false;
            mesh.useVertexColors = false;
            mesh.isPickable = false;
            mesh.checkCollisions = false;
            mesh.receiveShadows = true;
            mesh.alwaysSelectAsActiveMesh = true;
            mesh.thinInstanceSetBuffer("matrix", matricesRaw, 16, false);
            if (bucket.colorBound) {
              mesh.thinInstanceSetBuffer("color", signalsRaw, 4, false);
            }
            mesh.thinInstanceCount = 0;
            mesh.setEnabled(false);
            entries.push({ mesh, colorBound: bucket.colorBound, visibilityMode: bucket.visibilityMode });
          }

          if (spec.kind === AGENT_KIND_SCOOTER_125CC) {
            entries.push(
              ...this.buildScooterRiderThinMeshes(matricesRaw, scooterTireMat, scooterSeatMat, riderHelmetMat),
            );
          }

          if (entries.length > 0) {
            this.archetypes.set(spec.kind, {
              kind: spec.kind,
              capacity,
              matricesRaw,
              signalsRaw,
              meshes: entries,
              activeCount: 0,
            });
          }
        } catch (err) {
          console.warn(`[M15.2] Traffic template extraction failed (${spec.name}):`, err);
        }
        container.dispose();
      }
    } catch (err) {
      console.warn("[M15.2] Traffic template mount failed:", err);
    }
    this.ready = true;
  }

  private writeTrafficThin(): void {
    const allKinds: readonly TrafficAgentKind[] = [
      AGENT_KIND_SCOOTER_125CC,
      AGENT_KIND_SEDAN,
      AGENT_KIND_COURIER_T1_FLATBED,
      AGENT_KIND_COURIER_T2A_DRYBOX,
      AGENT_KIND_COURIER_T2B_REEFER,
    ];
    // S9 Dawu Harbor scooters are parked riderless with kickstands down; active/queued scooters have helmeted riders & folded kickstands.
    const parkedScootersMode = this.showcaseStill === 9;
    for (const kind of allKinds) {
      const rec = this.archetypes.get(kind);
      if (!rec) continue;
      const active = writeThinInstanceMatricesAndSignals(this.pool, rec.matricesRaw, rec.signalsRaw, kind);
      rec.activeCount = active;
      for (const e of rec.meshes) {
        if (
          active === 0 ||
          (e.visibilityMode === "parked" && !parkedScootersMode) ||
          (e.visibilityMode === "riding" && parkedScootersMode)
        ) {
          e.mesh.setEnabled(false);
          continue;
        }
        e.mesh.thinInstanceCount = active;
        e.mesh.setEnabled(true);
        e.mesh.thinInstanceBufferUpdated("matrix");
        if (e.colorBound) e.mesh.thinInstanceBufferUpdated("color");
      }
    }
  }

  // -------------------------------------------------------------------------
  // Live Frame Step (Traffic + 6-DOF Cab + Haptics)
  // -------------------------------------------------------------------------
  stepLiveFrame(dtSec: number, opts?: {
    readonly surfaceProfile?: EastTaiwanSurfaceProfile;
    readonly longitudinalAccelMps2?: number;
    readonly lateralAccelMps2?: number;
    readonly crosswindMps?: number;
    readonly throttle01?: number;
    readonly brake01?: number;
    readonly engineRpm?: number;
    readonly gear?: TruckGearState;
    readonly wetness01?: number;
    readonly wheelSlipRatio?: number;
    readonly payloadMassKg?: number;
    readonly gradePct?: number;
    readonly dockBumperImpact01?: number;
  }): void {
    if (this.showcaseStill !== null) {
      // Showcase staging owns traffic, cab DOF & haptics; keep zero runtime mutation.
      return;
    }
    const dt = Math.max(0.001, Math.min(0.05, dtSec));
    const truck = this.deps.truck;
    const onFoot = this.deps.onFoot;
    const onFootActive = Boolean(onFoot?.isOnFootOrTransitioning?.() || onFoot?.isOnFoot?.());

    // 1. Live 台9線 background traffic pool
    if (this.ready && truck) {
      this.liveRecycleTimer += dt;
      if (this.liveRecycleTimer >= 0.35) {
        this.liveRecycleTimer = 0;
        this.recycleLiveTraffic(truck);
      }
      const yaw = truck.yaw;
      const corridorH = Math.atan2(Math.cos(yaw), Math.sin(yaw));
      const blinker = truck.physics?.blinker ?? "off";
      GC_TRUCK.active = true;
      GC_TRUCK.x = truck.x;
      GC_TRUCK.z = truck.z;
      GC_TRUCK.headingRad = corridorH;
      GC_TRUCK.speedMps = Math.abs(truck.speed ?? 0);
      GC_TRUCK.turnSignal = blinker === "right" ? "RIGHT" : blinker === "left" ? "LEFT" : "OFF";
      GC_TRUCK.hazardLightsOn = blinker === "hazard";
      GC_TRUCK.gear = (truck.speed ?? 0) < -0.3 ? "R" : "D";
      GC_TRUCK.distToDeliveryBayM = 999;
      const liveCtx: TrafficStepContext = {
        dtSec: dt,
        roadZoneMask: ZONE_QILOU_ARCADE,
        corridorHeadingRad: corridorH,
        mainLaneTrafficSpeedKmh: 34,
        clearCurbWidthM: 1.55,
        sightDistanceM: 150,
        daizhuanBox: null,
        playerTruck: GC_TRUCK,
      };
      stepTaiwanTrafficPool(this.pool, this.hash, liveCtx);
      for (let i = 0; i < this.pool.maxAgents; i += 1) {
        if (this.pool.active[i] && Math.abs(this.pool.posY[i]! - truck.y) > 0.7) {
          this.pool.posY[i] = truck.y;
        }
      }
      this.writeTrafficThin();
    }

    // 2. 6-DOF cab suspension + 出入平安 pendulum
    const rig = this.deps.getRig?.() ?? null;
    if (rig && truck) {
      GC_CAB_INPUT.dtSec = dt;
      GC_CAB_INPUT.speedMps = Math.abs(truck.speed ?? 0);
      GC_CAB_INPUT.longitudinalAccelMps2 = opts?.longitudinalAccelMps2 ?? 0;
      GC_CAB_INPUT.lateralAccelMps2 = opts?.lateralAccelMps2 ?? 0;
      GC_CAB_INPUT.crosswindMps = opts?.crosswindMps ?? 0;
      GC_CAB_INPUT.surfaceProfile = opts?.surfaceProfile ?? "HIGHWAY_SMOOTH_ASPHALT";
      stepCabSuspension6Dof(this.cabState, GC_CAB_INPUT);
      rig.setM15Cab6Dof({
        heaveM: this.cabState.heaveM,
        pitchRad: this.cabState.pitchRad,
        rollRad: this.cabState.rollRad,
        surgeM: this.cabState.surgeM,
        swayM: this.cabState.swayM,
        charmPitchRad: this.cabState.charmPitchRad,
        charmRollRad: this.cabState.charmRollRad,
      });
    }

    // 3. Gamepad dual-rumble haptics bridge
    GC_HAP_INPUT.dtSec = dt;
    GC_HAP_INPUT.surfaceProfile = opts?.surfaceProfile ?? "HIGHWAY_SMOOTH_ASPHALT";
    GC_HAP_INPUT.speedMps = Math.abs(truck?.speed ?? 0);
    GC_HAP_INPUT.cabJounceVelMps = this.cabState.jounceVelMps;
    GC_HAP_INPUT.cabVerticalPeakG = this.cabState.verticalPeakG;
    GC_HAP_INPUT.engineRpm = opts?.engineRpm ?? 1600;
    GC_HAP_INPUT.throttle01 = opts?.throttle01 ?? 0.3;
    GC_HAP_INPUT.brake01 = opts?.brake01 ?? 0;
    GC_HAP_INPUT.exhaustBrakeActive = false;
    GC_HAP_INPUT.wetness01 = opts?.wetness01 ?? 0;
    GC_HAP_INPUT.wheelSlipRatio = opts?.wheelSlipRatio ?? 0;
    GC_HAP_INPUT.payloadMassKg = opts?.payloadMassKg ?? 650;
    GC_HAP_INPUT.gradePct = opts?.gradePct ?? 0;
    GC_HAP_INPUT.gear = opts?.gear ?? "D";
    GC_HAP_INPUT.dockBumperImpact01 = opts?.dockBumperImpact01 ?? 0;
    GC_HAP_INPUT.paused = Boolean(this.deps.isPaused?.() ?? false);
    GC_HAP_INPUT.focusBlurred = this.focusBlurred;
    GC_HAP_INPUT.onFoot = onFootActive;
    this.lastHaptics = stepGamepadHaptics(this.hapState, GC_HAP_INPUT);
    this.liveHapTimer += dt;
    if (this.liveHapTimer >= 1 / 30) {
      this.liveHapTimer = 0;
      this.sendGamepadDualRumble(this.lastHaptics);
    }
  }

  private recycleLiveTraffic(truck: TruckLike): void {
    const fx = Math.sin(truck.yaw);
    const fz = Math.cos(truck.yaw);
    const rx = Math.cos(truck.yaw);
    const rz = -Math.sin(truck.yaw);
    for (let i = 0; i < this.pool.maxAgents; i += 1) {
      if (!this.pool.active[i]) continue;
      const dx = this.pool.posX[i]! - truck.x;
      const dz = this.pool.posZ[i]! - truck.z;
      const fwd = dx * fx + dz * fz;
      const lat = dx * rx + dz * rz;
      if (fwd < -55 || fwd > 110 || Math.abs(lat) > 11) {
        const kind = this.pool.kind[i]!;
        this.pool.active[i] = 0;
        if (kind === AGENT_KIND_SCOOTER_125CC) this.pool.activeScooterCount = Math.max(0, this.pool.activeScooterCount - 1);
        else this.pool.activeCarCount = Math.max(0, this.pool.activeCarCount - 1);
        const boxSlot = this.pool.assignedBoxSlot[i]!;
        if (boxSlot >= 0 && this.pool.boxSlotOccupancy[boxSlot] === i) {
          this.pool.boxSlotOccupancy[boxSlot] = -1;
        }
        this.pool.assignedBoxSlot[i] = -1;
      }
    }
    const corridorH = Math.atan2(fz, fx);
    const tintPalette: readonly (readonly [number, number, number])[] = [
      [0.86, 0.88, 0.92],
      [0.24, 0.27, 0.31],
      [0.52, 0.14, 0.20],
      [0.14, 0.28, 0.46],
      [0.72, 0.74, 0.76],
    ];
    let guard = 0;
    while (this.pool.activeScooterCount < 10 && guard < 40) {
      guard += 1;
      const fwd = -28 + ((guard * 37) % 118);
      const rightM = 2.25 + ((guard * 13) % 7) * 0.12;
      const x = truck.x + fx * fwd + rx * rightM;
      const z = truck.z + fz * fwd + rz * rightM;
      // Avoid spawning on top of an existing agent
      let tooClose = false;
      for (let j = 0; j < this.pool.maxAgents; j += 1) {
        if (!this.pool.active[j]) continue;
        if (Math.hypot(this.pool.posX[j]! - x, this.pool.posZ[j]! - z) < 5.5) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      spawnTrafficAgent(this.pool, {
        kind: AGENT_KIND_SCOOTER_125CC,
        x,
        y: truck.y,
        z,
        headingRad: corridorH,
        speedMps: 7.2 + (guard % 4) * 0.9,
        desiredSpeedMps: 9.2 + (guard % 3) * 0.6,
        laneLateralOffsetM: -rightM,
        tintRgb: tintPalette[guard % tintPalette.length],
      });
    }
    let carGuard = 0;
    while (this.pool.activeCarCount < 3 && carGuard < 20) {
      carGuard += 1;
      const fwd = -18 + ((carGuard * 43) % 92);
      const rightM = 1.55;
      const x = truck.x + fx * fwd + rx * rightM;
      const z = truck.z + fz * fwd + rz * rightM;
      let tooClose = false;
      for (let j = 0; j < this.pool.maxAgents; j += 1) {
        if (!this.pool.active[j]) continue;
        if (Math.hypot(this.pool.posX[j]! - x, this.pool.posZ[j]! - z) < 8.5) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      spawnTrafficAgent(this.pool, {
        kind: carGuard % 2 === 0 ? AGENT_KIND_SEDAN : AGENT_KIND_COURIER_T1_FLATBED,
        x,
        y: truck.y,
        z,
        headingRad: corridorH,
        speedMps: 8.8,
        desiredSpeedMps: 10.2,
        laneLateralOffsetM: -rightM,
        tintRgb: carGuard % 2 === 0 ? [0.62, 0.66, 0.70] : [0.16, 0.38, 0.72],
      });
    }
  }

  private sendGamepadDualRumble(ch: GamepadHapticsChannels): void {
    try {
      if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") return;
      const pads = navigator.getGamepads();
      for (const gp of pads) {
        if (!gp) continue;
        const actuator = (gp as unknown as {
          vibrationActuator?: { playEffect?: (type: string, params: Record<string, number>) => Promise<unknown> };
        }).vibrationActuator;
        if (actuator && typeof actuator.playEffect === "function") {
          this.gamepadVibrationSupported = true;
          const strong = Math.min(0.85, Math.max(0, ch.lowFreqHeavy * 0.85 + ch.rightTriggerThrottleLoad * 0.25));
          const weak = Math.min(0.85, Math.max(0, ch.highFreqCrisp * 0.62 + ch.leftTriggerBrakeAbs * 0.42));
          void actuator
            .playEffect("dual-rumble", {
              startDelay: 0,
              duration: 60,
              strongMagnitude: Number(strong.toFixed(4)),
              weakMagnitude: Number(weak.toFixed(4)),
            })
            .catch(() => {});
        }
      }
    } catch {
      /* ignore */
    }
  }

  // -------------------------------------------------------------------------
  // Diegetic Texture / Mesh Builders
  // -------------------------------------------------------------------------
  private getTruckPose(): TruckPose {
    const t = this.deps.truck;
    const x = t?.x ?? 0;
    const y = t?.y ?? 0;
    const z = t?.z ?? 0;
    const yaw = t?.yaw ?? 0;
    return {
      x,
      y,
      z,
      yaw,
      fx: Math.sin(yaw),
      fz: Math.cos(yaw),
      rx: Math.cos(yaw),
      rz: -Math.sin(yaw),
    };
  }

  private wp(p: TruckPose, fwd: number, up: number, right: number): [number, number, number] {
    return [p.x + p.fx * fwd + p.rx * right, p.y + up, p.z + p.fz * fwd + p.rz * right];
  }

  private paintVtxColor(mesh: Mesh, hex: string): void {
    const c = Color3.FromHexString(hex);
    const n = mesh.getTotalVertices();
    const buf = new Float32Array(n * 4);
    for (let i = 0; i < n; i += 1) {
      buf[i * 4 + 0] = c.r;
      buf[i * 4 + 1] = c.g;
      buf[i * 4 + 2] = c.b;
      buf[i * 4 + 3] = 1;
    }
    mesh.setVerticesData("color", buf);
  }

  private makeDiegeticCanvas(
    name: string,
    w: number,
    h: number,
    hasAlpha: boolean,
    draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  ): DynamicTexture {
    const tex = new DynamicTexture(name, { width: w, height: h }, this.scene, true);
    tex.hasAlpha = hasAlpha;
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, w, h);
    draw(ctx, w, h);
    tex.update(true);
    this.stageOwnedTextures.push(tex);
    return tex;
  }

  // NOTE: StandardMaterial adds emissiveColor on top of emissiveTexture (clamping to white).
  // Diegetic boards/screens/labels use unlit PBRMaterial where albedoColor multiplies the texture.
  private makeUnlitScreenMat(name: string, tex: Texture, boost = 1.0): PBRMaterial {
    const mat = new PBRMaterial(name, this.scene);
    mat.unlit = true;
    mat.albedoTexture = tex;
    mat.albedoColor = new Color3(boost, boost, boost);
    mat.backFaceCulling = false;
    this.stageOwnedMaterials.push(mat);
    return mat;
  }

  private makeLitTextureMat(name: string, tex: Texture, _emissiveBoost = 0.35): PBRMaterial {
    const mat = new PBRMaterial(name, this.scene);
    mat.albedoTexture = tex;
    mat.albedoColor = new Color3(1, 1, 1);
    mat.metallic = 0.0;
    mat.roughness = 0.82;
    mat.backFaceCulling = false;
    mat.environmentIntensity = 0.9;
    this.stageOwnedMaterials.push(mat);
    return mat;
  }

  private makePaintDecalMat(name: string, tex: Texture): PBRMaterial {
    const mat = new PBRMaterial(name, this.scene);
    mat.unlit = true;
    mat.albedoTexture = tex;
    mat.albedoColor = new Color3(0.94, 0.94, 0.94);
    mat.useAlphaFromAlbedoTexture = true;
    mat.transparencyMode = Material.MATERIAL_ALPHABLEND;
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    this.stageOwnedMaterials.push(mat);
    return mat;
  }

  private addPaintedBox(
    parts: Mesh[],
    size: readonly [number, number, number],
    pos: readonly [number, number, number],
    hex: string,
    ry = 0,
    rx = 0,
    rz = 0,
  ): Mesh {
    const b = MeshBuilder.CreateBox("m15_pb", { width: size[0], height: size[1], depth: size[2] }, this.scene);
    b.position.set(pos[0], pos[1], pos[2]);
    b.rotation.set(rx, ry, rz);
    this.paintVtxColor(b, hex);
    parts.push(b);
    return b;
  }

  private mergePainted(name: string, parts: Mesh[], parent: TransformNode): Mesh | null {
    if (parts.length === 0) return null;
    const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false);
    if (!merged) return null;
    merged.name = name;
    merged.material = this.pbr.get("pbrV2_vertexPaint");
    merged.receiveShadows = true;
    merged.parent = parent;
    merged.isPickable = false;
    return merged;
  }

  private ensureHandheldRoot(): TransformNode {
    if (this.handheldRoot) return this.handheldRoot;
    const avatar = this.deps.onFoot?.avatarRoot ?? null;
    const root = new TransformNode("m15_aaHandheldRoot", this.scene);
    if (avatar) root.parent = avatar;
    else root.parent = this.stageRoot;
    this.handheldRoot = root;
    return root;
  }

  private buildHandheldScanner(titleZh: string, linesZh: readonly string[], accentHex: string): void {
    const hr = this.ensureHandheldRoot();
    const group = new TransformNode("m15_handheldScanner", this.scene);
    group.parent = hr;
    // Raised cleanly into the lower-right 1P view cone with generous bottom margin so bezel, footer & barcode are 100% uncropped in S1 & S8
    group.position.set(0.185, 1.475, 0.575);
    group.rotation.set(0.22, 0.34, 0.02);

    // M15.3 P0-6: Dark charcoal ruggedized matte rubber bezel, corner shock bumpers & grip (linear PBR dark rubber!)
    const rubberMat = this.getOrCreateSharedPbr("m15_scooterTireRubberMat", "#181A1D", 0.90, 0.04);
    const bumperMat = this.getOrCreateSharedPbr("m15_scooterVinylSeatMat", "#23262B", 0.78, 0.05);
    const bodyParts: Mesh[] = [];
    const bumperParts: Mesh[] = [];
    const addRaw = (arr: Mesh[], size: readonly [number, number, number], pos: readonly [number, number, number]) => {
      const m = MeshBuilder.CreateBox("m15_pdaP", { width: size[0], height: size[1], depth: size[2] }, this.scene);
      m.position.set(pos[0], pos[1], pos[2]);
      arr.push(m);
    };
    // Recessed main chassis backing + raised matte rubber bezel around screen
    addRaw(bodyParts, [0.256, 0.212, 0.020], [0, 0, 0.015]);
    addRaw(bodyParts, [0.264, 0.014, 0.012], [0, 0.101, 0.005]);
    addRaw(bodyParts, [0.264, 0.016, 0.012], [0, -0.100, 0.005]);
    addRaw(bodyParts, [0.015, 0.214, 0.012], [-0.125, 0, 0.005]);
    addRaw(bodyParts, [0.015, 0.214, 0.012], [0.125, 0, 0.005]);
    addRaw(bodyParts, [0.056, 0.145, 0.036], [0.064, -0.155, 0.022]);
    // Chamfered corner rubber shock-guards & grip collar
    for (const sx of [-0.124, 0.124]) {
      for (const sy of [-0.098, 0.098]) {
        addRaw(bumperParts, [0.026, 0.026, 0.026], [sx, sy, 0.013]);
      }
    }
    addRaw(bumperParts, [0.062, 0.020, 0.042], [0.064, -0.118, 0.022]);

    const chassis = Mesh.MergeMeshes(bodyParts, true, true, undefined, false, false);
    if (chassis) {
      chassis.name = "m15_scannerBody";
      chassis.material = rubberMat;
      chassis.parent = group;
      chassis.isPickable = false;
    }
    const bumpers = Mesh.MergeMeshes(bumperParts, true, true, undefined, false, false);
    if (bumpers) {
      bumpers.name = "m15_scannerBumpers";
      bumpers.material = bumperMat;
      bumpers.parent = group;
      bumpers.isPickable = false;
    }
    // Colored side rubber scan trigger button
    const trig = MeshBuilder.CreateBox("m15_scannerTrigger", { width: 0.010, height: 0.038, depth: 0.014 }, this.scene);
    trig.position.set(-0.135, 0.025, 0.012);
    this.paintVtxColor(trig, accentHex);
    trig.material = this.pbr.get("pbrV2_vertexPaint");
    trig.parent = group;
    trig.isPickable = false;

    const tex = this.makeDiegeticCanvas("m15_manifestScanTex", 512, 420, false, (ctx, w, h) => {
      ctx.fillStyle = "#07141B";
      ctx.fillRect(0, 0, w, h);
      // Outer subtle screen border
      ctx.strokeStyle = "#1E3A4C";
      ctx.lineWidth = 4;
      ctx.strokeRect(2, 2, w - 4, h - 4);
      // Accent header bar
      ctx.fillStyle = accentHex;
      ctx.fillRect(4, 4, w - 8, 52);
      ctx.fillStyle = "#06121A";
      ctx.font = "bold 28px sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(titleZh, 18, 40);
      // Manifest / scan lines (pure CJK + ASCII, zero unsupported Unicode symbols!)
      ctx.font = "bold 21px sans-serif";
      let y = 92;
      for (const ln of linesZh) {
        const isScan = ln.includes("掃描") || ln.startsWith("[OK]") || ln.startsWith("[B04]");
        ctx.fillStyle = isScan ? "#FDE047" : "#E2E8F0";
        ctx.fillText(ln.slice(0, 32), 18, y);
        y += 37;
      }
      // Footer label + crisp barcode with generous bottom margin
      ctx.fillStyle = "#67E8F9";
      ctx.font = "bold 18px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("[OK] 花東配送 PDA · 條碼掃描", w * 0.5, h - 84);
      ctx.fillStyle = "#F8FAFC";
      for (let i = 0; i < 46; i += 1) {
        const bw = i % 3 === 0 ? 6 : i % 2 === 0 ? 3 : 2;
        ctx.fillRect(28 + i * 9.8, h - 66, bw, 38);
      }
      ctx.fillStyle = "#94A3B8";
      ctx.font = "bold 13px monospace";
      ctx.fillText("TW-EAST-9-3996K-SCAN-READY", w * 0.5, h - 14);
    });
    const screen = MeshBuilder.CreatePlane("m15_scannerScreen", { width: 0.232, height: 0.184 }, this.scene);
    screen.parent = group;
    screen.position.set(0, 0, 0.002);
    screen.material = this.makeUnlitScreenMat("m15_manifestScreenMat", tex, 1.18);
  }

  private stageOnFootFirstPerson(p: TruckPose, gy: number, opts: {
    readonly forwardM: number;
    readonly rightM: number;
    readonly lookForwardM: number;
    readonly lookRightM: number;
    readonly lookUpM: number;
  }): void {
    const onFoot = this.deps.onFoot;
    if (!onFoot || typeof onFoot.forceOnFootAt !== "function") return;
    const px = p.x + p.fx * opts.forwardM + p.rx * opts.rightM;
    const pz = p.z + p.fz * opts.forwardM + p.rz * opts.rightM;
    const [tx, ty, tz] = this.wp(p, opts.lookForwardM, opts.lookUpM, opts.lookRightM);
    const eyeY = gy + 1.62;
    const dx = tx - px;
    const dy = ty - eyeY;
    const dz = tz - pz;
    const horiz = Math.max(0.05, Math.hypot(dx, dz));
    const yaw = Math.atan2(dx, dz);
    const pitch = Math.atan2(dy, horiz);
    onFoot.forceOnFootAt({ x: px, y: gy, z: pz }, yaw, "first_person");
    onFoot.lookPitchRad = pitch;
    onFoot.heldParcels = [];
    onFoot.pushingTrolley = false;
    onFoot.syncVisualPose();
  }

  private addTruckSignalLamps(p: TruckPose, gy: number, mode: "right" | "hazard", _longHalf = 2.81): void {
    // M15.3 P0-4: Compact, flush-mounted amber LED turn/hazard lenses seated directly against T2A's
    // real rear bumper lamp bar (z=-2.81), front cab corner (z=+2.77), and fender/cargo sides (x=+-1.00) — zero air gap!
    const root = this.stageRoot!;
    const parts: Mesh[] = [];
    const sides: readonly number[] = mode === "hazard" ? [-1, 1] : [1];
    for (const s of sides) {
      // Rear bumper corner amber turn lens (flush against z = -2.815)
      const [rx, , rz] = this.wp(p, -2.815, 0, s * 0.84);
      this.addPaintedBox(parts, [0.095, 0.042, 0.015], [rx, gy + 0.59, rz], HAZARD_YELLOW, p.yaw);
      // Front bumper/corner amber turn lens (flush against z = +2.775)
      const [fx, , fz] = this.wp(p, 2.775, 0, s * 0.84);
      this.addPaintedBox(parts, [0.090, 0.040, 0.015], [fx, gy + 0.93, fz], HAZARD_YELLOW, p.yaw);
      // Front cab fender side repeater LED (flush against cab side x = +-0.99)
      const [sx1, , sz1] = this.wp(p, 1.72, 0, s * 0.992);
      this.addPaintedBox(parts, [0.078, 0.032, 0.014], [sx1, gy + 0.94, sz1], HAZARD_YELLOW, p.yaw + Math.PI * 0.5);
      // Lower cargo box side amber marker LED (flush against box side rail x = +-1.005)
      const [sx2, , sz2] = this.wp(p, -0.55, 0, s * 1.006);
      this.addPaintedBox(parts, [0.080, 0.032, 0.014], [sx2, gy + 0.95, sz2], HAZARD_YELLOW, p.yaw + Math.PI * 0.5);
    }
    const merged = this.mergePainted(`m15_amberSignalLamps_${mode}`, parts, root);
    if (merged) {
      const mat = new StandardMaterial(`m15_amberSignalMat_${mode}`, this.scene);
      mat.diffuseColor = new Color3(0, 0, 0);
      mat.specularColor = new Color3(0, 0, 0);
      mat.emissiveColor = new Color3(1.95, 1.02, 0.14);
      mat.disableLighting = true;
      this.stageOwnedMaterials.push(mat);
      merged.material = mat;
      merged.receiveShadows = false;
    }
  }

  private addVehicleGlowPoints(
    specs: readonly M15WorldTrafficSpec[],
    gy: number,
  ): void {
    const root = this.stageRoot!;
    const redParts: Mesh[] = [];
    const warmParts: Mesh[] = [];
    for (const s of specs) {
      const ch = Math.cos(s.headingRad);
      const sh = Math.sin(s.headingRad);
      // Babylon rotation.y so box local +Z aligns with vehicle forward (ch, sh) in XZ
      const boxYaw = Math.atan2(ch, sh);
      const isScooter = s.kind === AGENT_KIND_SCOOTER_125CC;
      const isT1 = s.kind === AGENT_KIND_SEDAN || s.kind === AGENT_KIND_COURIER_T1_FLATBED;
      const frontZ = isScooter ? 0.70 : isT1 ? 2.28 : 2.83;
      const rearZ = isScooter ? 0.79 : isT1 ? 2.08 : 2.85;
      const lampLat = isScooter ? 0.0 : isT1 ? 0.64 : 0.76;
      const headY = isScooter ? 0.86 : isT1 ? 0.84 : 0.96;
      const tailY = isScooter ? 0.64 : isT1 ? 0.66 : 0.68;

      if (s.oncoming) {
        const sides = isScooter ? [0] : [-lampLat, lampLat];
        for (const lat of sides) {
          // Left vector = (-sh, ch)
          const x = s.x + ch * frontZ - sh * lat;
          const z = s.z + sh * frontZ + ch * lat;
          const sz: readonly [number, number, number] = isScooter ? [0.14, 0.10, 0.025] : [0.24, 0.12, 0.035];
          this.addPaintedBox(warmParts, sz, [x, s.y + headY, z], "#FFF2C8", boxYaw);
        }
      } else if ((s.brake ?? 0) > 0.3) {
        const sides = isScooter ? [0] : [-lampLat, lampLat];
        for (const lat of sides) {
          const x = s.x - ch * rearZ - sh * lat;
          const z = s.z - sh * rearZ + ch * lat;
          const sz: readonly [number, number, number] = isScooter ? [0.11, 0.065, 0.025] : [0.20, 0.09, 0.035];
          this.addPaintedBox(redParts, sz, [x, s.y + tailY, z], "#FF2A12", boxYaw);
        }
      }
    }
    void gy;
    if (redParts.length > 0) {
      const red = this.mergePainted("m15_trafficTailGlow", redParts, root);
      if (red) {
        const mat = new StandardMaterial("m15_trafficTailGlowMat", this.scene);
        mat.diffuseColor = new Color3(0, 0, 0);
        mat.specularColor = new Color3(0, 0, 0);
        mat.emissiveColor = new Color3(2.25, 0.16, 0.08);
        mat.disableLighting = true;
        this.stageOwnedMaterials.push(mat);
        red.material = mat;
        red.receiveShadows = false;
      }
    }
    if (warmParts.length > 0) {
      const warm = this.mergePainted("m15_trafficHeadGlow", warmParts, root);
      if (warm) {
        const mat = new StandardMaterial("m15_trafficHeadGlowMat", this.scene);
        mat.diffuseColor = new Color3(0, 0, 0);
        mat.specularColor = new Color3(0, 0, 0);
        mat.emissiveColor = new Color3(2.25, 1.92, 1.25);
        mat.disableLighting = true;
        this.stageOwnedMaterials.push(mat);
        warm.material = mat;
        warm.receiveShadows = false;
      }
    }
  }

  // -------------------------------------------------------------------------
  // Stage Cleanup
  // -------------------------------------------------------------------------
  clearShowcase(): void {
    const rig = this.deps.getRig?.() ?? null;
    if (rig) {
      rig.atlas.setM15SettlementPinned(false);
      rig.setM15CabSettlementPinned(false);
      rig.setM15Cab6Dof(null);
      rig.setM15CabViewTrim(0);
      rig.setM15CabEyeLift(0);
    }
    if (this.handheldRoot) {
      this.handheldRoot.dispose(false, false);
      this.handheldRoot = null;
    }
    if (this.stageRoot) {
      this.stageRoot.dispose(false, false);
      this.stageRoot = null;
    }
    for (const m of this.stageOwnedMaterials) {
      try {
        m.dispose(false, false);
      } catch {
        /* ignore */
      }
    }
    for (const t of this.stageOwnedTextures) {
      try {
        t.dispose();
      } catch {
        /* ignore */
      }
    }
    this.stageOwnedMaterials = [];
    this.stageOwnedTextures = [];
    const onFoot = this.deps.onFoot;
    if (onFoot && onFoot.isOnFootOrTransitioning?.()) {
      const t = this.deps.truck;
      onFoot.forceInCab({ x: t?.x ?? 0, y: t?.y ?? 0, z: t?.z ?? 0 }, t?.yaw ?? 0);
    }
    resetTaiwanTrafficPool(this.pool);
    this.showcaseStill = null;
    this.writeTrafficThin();
  }

  private stageAgentWorld(init: {
    kind: TrafficAgentKind;
    x: number;
    y: number;
    z: number;
    headingRad: number;
    speedMps?: number;
    desiredSpeedMps?: number;
    laneLat?: number;
    state?: number;
    brake?: number;
    blinkerDir?: number;
    turnIntent?: number;
    tint?: readonly [number, number, number];
    assignedBoxSlot?: number;
  }): number {
    const slot = spawnTrafficAgent(this.pool, {
      kind: init.kind,
      x: init.x,
      y: init.y,
      z: init.z,
      headingRad: init.headingRad,
      speedMps: init.speedMps ?? 0,
      desiredSpeedMps: init.desiredSpeedMps ?? 9.5,
      laneLateralOffsetM: init.laneLat ?? -2.4,
      turnIntent: (init.turnIntent ?? 0) as TrafficTurnIntent,
      tintRgb: init.tint,
    });
    if (slot < 0) return -1;
    if (init.state !== undefined) this.pool.state[slot] = init.state;
    if (init.brake !== undefined) this.pool.brakeLight[slot] = init.brake;
    if (init.blinkerDir !== undefined) {
      this.pool.blinkerDir[slot] = init.blinkerDir;
      // Keep blinker "hot" (first half of 0.66s period) for deterministic still captures
      this.pool.blinkerTimerSec[slot] = 0.05;
    }
    if (init.assignedBoxSlot !== undefined && init.assignedBoxSlot >= 0) {
      this.pool.assignedBoxSlot[slot] = init.assignedBoxSlot;
      this.pool.boxSlotOccupancy[init.assignedBoxSlot] = slot;
    }
    return slot;
  }

  private stageWorldTrafficList(list: readonly M15WorldTrafficSpec[]): void {
    for (const it of list) {
      this.stageAgentWorld({
        kind: it.kind,
        x: it.x,
        y: it.y,
        z: it.z,
        headingRad: it.headingRad,
        speedMps: it.speedMps ?? 0,
        desiredSpeedMps: it.desiredSpeedMps ?? 10,
        laneLat: it.laneLat ?? -2.4,
        state: it.state,
        brake: it.brake,
        blinkerDir: it.blinkerDir ?? 0,
        tint: it.tint,
      });
    }
  }

  // -------------------------------------------------------------------------
  // Showcase Staging (10 untouched 2560x1440 AA stills)
  // -------------------------------------------------------------------------
  stageStill(stillId: number, opts: M15StageOptions = {}): Record<string, unknown> {
    this.clearShowcase();
    this.stageRoot = new TransformNode("m15_aaStageRoot", this.scene);
    const p = this.getTruckPose();
    const gy = opts.groundY ?? p.y - 0.10;
    const rig = this.deps.getRig?.() ?? null;

    switch (stillId) {
      case 1:
        this.stageStill01(p, gy, opts);
        break;
      case 2:
        this.stageStill02(p, gy, opts, rig);
        break;
      case 3:
        this.stageWorldTrafficList(opts.worldTraffic ?? []);
        break;
      case 4:
        this.stageStill04(p, gy, opts);
        break;
      case 5:
        this.stageStill05(p, gy, opts);
        break;
      case 6:
        this.stageStill06(p, gy, opts, rig);
        break;
      case 7:
        this.stageStill07(p, gy, opts, rig);
        break;
      case 8:
        this.stageStill08(p, gy, opts);
        break;
      case 9:
        this.stageStill09(p, gy, opts);
        break;
      case 10:
        this.stageStill10(p, gy, rig);
        break;
      default:
        break;
    }
    this.showcaseStill = stillId;
    this.writeTrafficThin();
    return {
      stillId,
      activeAgents: this.activeAgents,
      activeScooters: this.pool.activeScooterCount,
      activeCars: this.pool.activeCarCount,
    };
  }

  private stageStill01(p: TruckPose, gy: number, _opts: M15StageOptions): void {
    const root = this.stageRoot!;
    this.deps.courierDebug?.m8?.setDoorState?.({ rearOpen: true });

    // M15.3 P0-6: Brushed galvanized-steel 物流籠車 roll-cages (thin 22 mm tubular steel, wire mesh struts,
    // dark rubber swivel caster wheels, taped kraft cartons with shipping labels) on 東榮貨運 loading bay apron!
    const steelParts: Mesh[] = [];
    const darkWheelParts: Mesh[] = [];
    const cartonParts: Mesh[] = [];
    const galvSteelMat = this.getOrCreateSharedPbr("m15_scooterChromeMat", "#9FAAB5", 0.32, 0.85);
    const casterMat = this.getOrCreateSharedPbr("m15_scooterTireRubberMat", "#181A1D", 0.90, 0.04);

    const addMetalBox = (
      arr: Mesh[],
      size: readonly [number, number, number],
      pos: readonly [number, number, number],
      ry: number,
    ) => {
      const m = MeshBuilder.CreateBox("m15_rcm", { width: size[0], height: size[1], depth: size[2] }, this.scene);
      m.position.set(pos[0], pos[1], pos[2]);
      m.rotation.set(0, ry, 0);
      arr.push(m);
    };

    const cages: readonly { fwd: number; right: number; yaw: number }[] = [
      { fwd: -4.15, right: 1.55, yaw: 0.24 },
      { fwd: -2.05, right: 2.80, yaw: -0.18 },
      { fwd: -5.45, right: 3.15, yaw: 0.42 },
    ];
    for (const cg of cages) {
      const [cx, , cz] = this.wp(p, cg.fwd, 0, cg.right);
      const ry = p.yaw + cg.yaw;
      const ic = Math.cos(ry);
      const is = Math.sin(ry);
      const loc = (lx: number, ly: number, lz: number): [number, number, number] => [
        cx + ic * lx + is * lz,
        gy + ly,
        cz - is * lx + ic * lz,
      ];
      // 4 dark rubber swivel caster wheels + galvanized forks
      for (const sx of [-0.38, 0.38]) {
        for (const sz of [-0.30, 0.30]) {
          const wh = MeshBuilder.CreateCylinder("m15_rcw", { diameter: 0.11, height: 0.036, tessellation: 10 }, this.scene);
          const [wx, wy, wz] = loc(sx, 0.055, sz);
          wh.position.set(wx, wy, wz);
          wh.rotation.set(0, ry, Math.PI * 0.5);
          darkWheelParts.push(wh);
          addMetalBox(steelParts, [0.022, 1.38, 0.022], loc(sx, 0.80, sz), ry);
        }
      }
      // Base steel deck frame + mid shelf + top rim rails (thin 22 mm tubing)
      addMetalBox(steelParts, [0.84, 0.032, 0.68], loc(0, 0.13, 0), ry);
      addMetalBox(steelParts, [0.82, 0.022, 0.66], loc(0, 0.78, 0), ry);
      addMetalBox(steelParts, [0.80, 0.022, 0.022], loc(0, 1.48, -0.30), ry);
      addMetalBox(steelParts, [0.80, 0.022, 0.022], loc(0, 1.48, 0.30), ry);
      addMetalBox(steelParts, [0.022, 0.022, 0.62], loc(-0.38, 1.48, 0), ry);
      addMetalBox(steelParts, [0.022, 0.022, 0.62], loc(0.38, 1.48, 0), ry);
      // Thin 10 mm galvanized wire-mesh vertical & horizontal side bars
      for (const sy of [0.44, 1.12]) {
        addMetalBox(steelParts, [0.78, 0.011, 0.011], loc(0, sy, 0.30), ry);
        addMetalBox(steelParts, [0.011, 0.011, 0.60], loc(-0.38, sy, 0), ry);
        addMetalBox(steelParts, [0.011, 0.011, 0.60], loc(0.38, sy, 0), ry);
      }
      for (const vx of [-0.18, 0.0, 0.18]) {
        addMetalBox(steelParts, [0.010, 1.32, 0.010], loc(vx, 0.80, 0.30), ry);
      }
      for (const vz of [-0.12, 0.12]) {
        addMetalBox(steelParts, [0.010, 1.32, 0.010], loc(-0.38, 0.80, vz), ry);
        addMetalBox(steelParts, [0.010, 1.32, 0.010], loc(0.38, 0.80, vz), ry);
      }

      // Kraft corrugated cartons with packing tape & crisp white shipping barcode labels
      const boxSpecs: readonly [number, number, number, number, number, number, string][] = [
        [-0.15, 0.31, 0.0, 0.42, 0.32, 0.46, KRAFT_BROWN],
        [0.21, 0.31, 0.02, 0.32, 0.32, 0.40, "#C79660"],
        [-0.02, 0.59, 0.01, 0.48, 0.24, 0.42, "#AE7E4C"],
        [0.08, 0.96, -0.04, 0.44, 0.32, 0.40, "#BE8D58"],
        [-0.10, 1.24, 0.02, 0.38, 0.24, 0.34, "#A97A49"],
      ];
      for (const [lx, ly, lz, bw, bh, bd, hex] of boxSpecs) {
        this.addPaintedBox(cartonParts, [bw, bh, bd], loc(lx, ly, lz), hex, ry);
        // Packing tape seam across top lid
        this.addPaintedBox(cartonParts, [bw + 0.004, 0.008, 0.046], loc(lx, ly + bh * 0.5 + 0.003, lz), "#DFC89F", ry);
        // White shipping label + dark barcode bars on side facing courier
        this.addPaintedBox(cartonParts, [bw * 0.44, bh * 0.36, 0.008], loc(lx, ly + 0.02, lz - bd * 0.5 - 0.004), "#F3F4F6", ry);
        this.addPaintedBox(cartonParts, [bw * 0.32, bh * 0.08, 0.010], loc(lx, ly - 0.01, lz - bd * 0.5 - 0.005), "#1F2937", ry);
        // Red fragile corner mark
        this.addPaintedBox(cartonParts, [bw * 0.14, bh * 0.14, 0.009], loc(lx + bw * 0.28, ly + bh * 0.26, lz - bd * 0.5 - 0.004), "#B91C1C", ry);
      }
    }

    const mergedSteel = Mesh.MergeMeshes(steelParts, true, true, undefined, false, false);
    if (mergedSteel) {
      mergedSteel.name = "m15_depotRollCageSteel";
      mergedSteel.material = galvSteelMat;
      mergedSteel.receiveShadows = true;
      mergedSteel.parent = root;
      mergedSteel.isPickable = false;
    }
    const mergedWheels = Mesh.MergeMeshes(darkWheelParts, true, true, undefined, false, false);
    if (mergedWheels) {
      mergedWheels.name = "m15_depotRollCageWheels";
      mergedWheels.material = casterMat;
      mergedWheels.receiveShadows = true;
      mergedWheels.parent = root;
      mergedWheels.isPickable = false;
    }
    this.mergePainted("m15_depotParcelCartons", cartonParts, root);

    // Clean 東榮貨運 carrier loading-bay fascia sign mounted on the depot canopy ahead of the truck
    const baySignTex = this.makeDiegeticCanvas("m15_depotBaySignTex", 768, 192, false, (ctx, w, h) => {
      ctx.fillStyle = "#0F4C3A";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#F59E0B";
      ctx.fillRect(0, 0, w, 16);
      ctx.fillRect(0, h - 14, w, 14);
      ctx.fillStyle = "#F8FAFC";
      ctx.font = "bold 62px sans-serif";
      ctx.textAlign = "left";
      ctx.fillText("東榮貨運 · 花東營業所", 30, 88);
      ctx.fillStyle = "#FDE68A";
      ctx.font = "bold 36px sans-serif";
      ctx.fillText("DONGRONG FREIGHT · 晨間裝車月台 A", 32, 148);
    });
    const [bsx, , bsz] = this.wp(p, -9.2, 0, -0.4);
    const baySign = MeshBuilder.CreatePlane("m15_depotBayFascia", { width: 5.6, height: 1.35, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    baySign.position.set(bsx, gy + 4.55, bsz);
    baySign.rotation.y = p.yaw + Math.PI;
    baySign.material = this.makeUnlitScreenMat("m15_depotBayFasciaMat", baySignTex, 1.04);
    baySign.parent = root;
    baySign.isPickable = false;

    // Handheld diegetic manifest scanner (1P on-foot, pure CJK/ASCII — zero tofu squares!)
    this.buildHandheldScanner("東榮貨運 · 花東配送清單", [
      "06:15 營業所月台 A · 裝車完成",
      "A1 東台茶行 鹿野紅烏龍禮盒 x2",
      "A2 好鄰居智取店 智取櫃 A04 B04",
      "B1 東華郵務 太麻里支局 掛號 x3",
      "C1 大武漁港 FROSTLINK -18C COD",
      "[OK] 條碼掃描 · 掃描器就緒",
    ], "#F59E0B");

    this.stageOnFootFirstPerson(p, gy, {
      forwardM: _opts.onFootForwardM ?? -6.2,
      rightM: _opts.onFootRightM ?? 1.85,
      lookForwardM: _opts.lookForwardM ?? -1.6,
      lookRightM: _opts.lookRightM ?? 0.55,
      lookUpM: _opts.lookUpM ?? 1.35,
    });
  }

  private stageStill02(p: TruckPose, gy: number, opts: M15StageOptions, rig: M4CockpitRig | null): void {
    const root = this.stageRoot!;
    const corridorH = Math.atan2(p.fz, p.fx);
    // Lift the 1P eye +0.09 m so the painted 待轉區 box & 4 queued scooters sit clearly above the cowl
    rig?.setM15CabViewTrim(0);
    rig?.setM15CabEyeLift(0.09);
    const boxFwd = opts.boxFwd ?? 8.6;
    const boxRight = opts.boxRight ?? 2.1;
    const [cx, , cz] = this.wp(p, boxFwd, 0, boxRight);
    const box = {
      active: true,
      centerX: cx,
      centerZ: cz,
      approachHeadingRad: corridorH,
      signalPhase: "MAIN_GREEN" as IntersectionSignalPhase,
    };
    // Painted white `機車待轉區` 4.2 m x 2.6 m box + stop-bar decal
    const decalTex = this.makeDiegeticCanvas("m15_daizhuanDecalTex", 512, 832, true, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      // White box border
      ctx.strokeStyle = "#F4F6F7";
      ctx.lineWidth = 18;
      ctx.strokeRect(14, 14, w - 28, h - 28);
      // Corner brackets
      ctx.lineWidth = 24;
      const bl = 76;
      ctx.beginPath();
      ctx.moveTo(20, 20 + bl); ctx.lineTo(20, 20); ctx.lineTo(20 + bl, 20);
      ctx.moveTo(w - 20 - bl, 20); ctx.lineTo(w - 20, 20); ctx.lineTo(w - 20, 20 + bl);
      ctx.moveTo(w - 20, h - 20 - bl); ctx.lineTo(w - 20, h - 20); ctx.lineTo(w - 20 - bl, h - 20);
      ctx.moveTo(20 + bl, h - 20); ctx.lineTo(20, h - 20); ctx.lineTo(20, h - 20 - bl);
      ctx.stroke();
      // Inner dashed divider
      ctx.setLineDash([26, 20]);
      ctx.lineWidth = 7;
      ctx.strokeStyle = "rgba(244,246,247,0.7)";
      ctx.beginPath();
      ctx.moveTo(w * 0.5, 56);
      ctx.lineTo(w * 0.5, h - 56);
      ctx.stroke();
      ctx.setLineDash([]);
      // Crisp white Traditional Chinese `機車待轉區`
      ctx.fillStyle = "#F5F7F8";
      ctx.font = "bold 82px sans-serif";
      ctx.textAlign = "center";
      const chars = ["機", "車", "待", "轉", "區"];
      chars.forEach((ch, i) => ctx.fillText(ch, w * 0.5, 150 + i * 145));
      // Stop-bar + approach arrow
      ctx.fillStyle = "#F4F6F7";
      ctx.fillRect(40, h - 64, w - 80, 26);
    });
    const decalMat = this.makePaintDecalMat("m15_daizhuanDecalMat", decalTex);
    const decal = MeshBuilder.CreateGround("m15_daizhuanBoxDecal", { width: 2.6, height: 4.2 }, this.scene);
    decal.position.set(cx, gy + 0.022, cz);
    decal.rotation.y = p.yaw;
    decal.material = decalMat;
    decal.parent = root;
    decal.isPickable = false;
    // White stop-bar + yellow edge line ahead of box
    const paintParts: Mesh[] = [];
    {
      const [sx, , sz] = this.wp(p, boxFwd - 2.55, 0, boxRight);
      this.addPaintedBox(paintParts, [4.6, 0.02, 0.34], [sx, gy + 0.018, sz], "#F1F5F7", p.yaw);
      const [yx, , yz] = this.wp(p, boxFwd + 2.45, 0, boxRight);
      this.addPaintedBox(paintParts, [2.7, 0.02, 0.14], [yx, gy + 0.016, yz], "#E7B93A", p.yaw);
    }
    this.mergePainted("m15_daizhuanStopBars", paintParts, root);
    // 4 queued scooters orthogonally inside the 待轉區 sub-slots
    const slotPose: DaizhuanSlotPose = { x: 0, z: 0, releaseHeadingRad: 0 };
    const scooterTints: readonly [number, number, number][] = [
      [0.84, 0.86, 0.90],
      [0.24, 0.27, 0.31],
      [0.50, 0.13, 0.18],
      [0.16, 0.30, 0.48],
    ];
    for (let s = 3; s >= 0; s -= 1) {
      computeDaizhuanSlotWorldPose(box, s, slotPose);
      this.stageAgentWorld({
        kind: AGENT_KIND_SCOOTER_125CC,
        x: slotPose.x,
        y: gy + 0.02,
        z: slotPose.z,
        headingRad: slotPose.releaseHeadingRad,
        speedMps: 0,
        desiredSpeedMps: 9.5,
        laneLat: -2.4,
        state: SCOOTER_STATE_DAIZHUAN_BOX_WAIT,
        brake: 1,
        blinkerDir: 1,
        turnIntent: TURN_INTENT_LEFT_DAIZHUAN,
        assignedBoxSlot: s,
        tint: scooterTints[s],
      });
    }
    // Yielding curb scooters trailing right behind truck (visible in Right/Curb RTT mirrors)
    const yieldSpecs: readonly { fwd: number; right: number; tint: readonly [number, number, number] }[] = [
      { fwd: -5.0, right: 2.55, tint: [0.86, 0.87, 0.9] },
      { fwd: -8.4, right: 2.85, tint: [0.22, 0.25, 0.3] },
      { fwd: -11.8, right: 2.65, tint: [0.5, 0.14, 0.2] },
    ];
    for (const y of yieldSpecs) {
      const [yx, , yz] = this.wp(p, y.fwd, 0, y.right);
      this.stageAgentWorld({
        kind: AGENT_KIND_SCOOTER_125CC,
        x: yx,
        y: gy + 0.02,
        z: yz,
        headingRad: corridorH,
        speedMps: 0,
        desiredSpeedMps: 9.5,
        laneLat: -y.right,
        state: SCOOTER_STATE_HAZARD_YIELD_TRUCK,
        brake: 1,
        blinkerDir: 0,
        tint: y.tint,
      });
    }
    if (opts.hazard === false) {
      // right turn signal / hazard lamp accent
    }
    this.addTruckSignalLamps(p, gy, "hazard", 3.05);
  }

  private stageStill04(p: TruckPose, gy: number, _opts: M15StageOptions): void {
    const root = this.stageRoot!;
    // Brick 騎樓 facade + 東台茶行 shopfront board (right side of street, truck parked curbside at road-right 2.3)
    const [bx, , bz] = this.wp(p, -0.3, 0, 4.15);
    const faceYaw = p.yaw + Math.PI / 2;
    const brickTex = this.makeDiegeticCanvas("m15_teaBrickTex", 512, 420, false, (ctx, w, h) => {
      ctx.fillStyle = "#8E4A3A";
      ctx.fillRect(0, 0, w, h);
      const bw = 62;
      const bh = 26;
      for (let row = 0; row * bh < h; row += 1) {
        const off = (row % 2) * (bw * 0.5);
        for (let col = -1; col * bw < w + bw; col += 1) {
          const x = col * bw + off + 3;
          const y = row * bh + 3;
          const shade = 0.88 + 0.12 * Math.sin(row * 2.1 + col * 1.3);
          ctx.fillStyle = row % 3 === 0 ? "#A65A42" : row % 3 === 1 ? "#9A503D" : "#B2644A";
          ctx.globalAlpha = shade;
          ctx.fillRect(x, y, bw - 5, bh - 5);
        }
      }
      ctx.globalAlpha = 1;
      // Dark timber shop door + warm glass pane
      ctx.fillStyle = "#2A1C12";
      ctx.fillRect(196, 192, 130, 228);
      ctx.fillStyle = "#3A2C1C";
      ctx.fillRect(206, 204, 110, 96);
      ctx.fillStyle = "#E8C37A";
      ctx.fillRect(222, 222, 78, 60);
      ctx.fillStyle = "#1C130C";
      ctx.fillRect(246, 204, 8, 216);
    });
    const brickMat = this.makeLitTextureMat("m15_teaBrickMat", brickTex, 0.16);
    const facade = MeshBuilder.CreatePlane("m15_teaBrickFacade", { width: 4.5, height: 3.5, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    facade.position.set(bx, gy + 1.72, bz);
    facade.rotation.y = faceYaw;
    facade.material = brickMat;
    facade.parent = root;
    facade.isPickable = false;
    // Signboard `東台茶行 · 鹿野紅烏龍`
    const [sx, , sz] = this.wp(p, -0.2, 0, 3.95);
    const signTex = this.makeDiegeticCanvas("m15_teaSignTex", 768, 384, false, (ctx, w, h) => {
      ctx.fillStyle = "#0F3D28";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#D9B45A";
      ctx.lineWidth = 10;
      ctx.strokeRect(12, 12, w - 24, h - 24);
      ctx.fillStyle = "#F7E6B2";
      ctx.textAlign = "center";
      ctx.font = "bold 132px serif";
      ctx.fillText("東台茶行", w / 2, 168);
      ctx.fillStyle = "#FDE68A";
      ctx.font = "bold 54px sans-serif";
      ctx.fillText("鹿野紅烏龍 · 有機焙茶禮盒", w / 2, 258);
      ctx.fillStyle = "#BBF7D0";
      ctx.font = "bold 34px sans-serif";
      ctx.fillText("台9線 太麻里老街 · 透天厝騎樓", w / 2, 322);
    });
    const sign = MeshBuilder.CreatePlane("m15_teaShopSign", { width: 2.35, height: 1.08, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    sign.position.set(sx, gy + 2.42, sz);
    sign.rotation.y = faceYaw;
    sign.material = this.makeUnlitScreenMat("m15_teaShopSignMat", signTex, 1.02);
    sign.parent = root;
    sign.isPickable = false;
    // Projecting vertical 東台茶行 3D signbox mounted on twin dark steel L-brackets OUTSIDE the brick 騎樓 column (0% clipping!)
    const vertTex = this.makeDiegeticCanvas("m15_teaVertSignTex", 256, 512, false, (ctx, w, h) => {
      ctx.fillStyle = "#145338";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#F0CA6E";
      ctx.lineWidth = 10;
      ctx.strokeRect(8, 8, w - 16, h - 16);
      ctx.fillStyle = "#FFF4CC";
      ctx.textAlign = "center";
      ctx.font = "bold 92px serif";
      ["東", "台", "茶", "行"].forEach((ch, i) => ctx.fillText(ch, w / 2, 118 + i * 102));
      ctx.fillStyle = "#FDE68A";
      ctx.font = "bold 26px sans-serif";
      ctx.fillText("鹿野紅烏龍", w / 2, 488);
    });
    // Truck parked at road right 2.3; 騎樓 front columns sit at road right ~4.6 -> truck-local right ~2.3.
    // Hang signbox cleanly at truck-local right = 1.48 (road right = 3.78, completely outside the brick column!) with twin L-brackets reaching into column!
    const [vtx, , vtz] = this.wp(p, -1.65, 0, 1.48);
    const vertSign = MeshBuilder.CreatePlane("m15_teaVertSign", { width: 0.78, height: 1.82, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    vertSign.position.set(vtx, gy + 3.08, vtz);
    vertSign.rotation.y = p.yaw;
    vertSign.material = this.makeUnlitScreenMat("m15_teaVertSignMat", vertTex, 1.42);
    vertSign.parent = root;
    vertSign.isPickable = false;
    // Striped green/cream awning + twin dark steel L-brackets & 3D sign casing + doorstep bench
    const parts: Mesh[] = [];
    {
      // Signbox steel backing + twin L-brackets bolted into brick 騎樓 column
      this.addPaintedBox(parts, [0.82, 1.86, 0.08], [vtx + p.fx * 0.045, gy + 3.08, vtz + p.fz * 0.045], "#1C232B", p.yaw);
      const [br1x, , br1z] = this.wp(p, -1.61, 0, 2.08);
      this.addPaintedBox(parts, [0.68, 0.065, 0.065], [br1x, gy + 3.72, br1z], "#232A32", p.yaw);
      this.addPaintedBox(parts, [0.68, 0.065, 0.065], [br1x, gy + 2.44, br1z], "#232A32", p.yaw);
      // Wall mounting plates flush against column face
      const [mpX, , mpZ] = this.wp(p, -1.61, 0, 2.38);
      this.addPaintedBox(parts, [0.05, 0.24, 0.16], [mpX, gy + 3.72, mpZ], "#1A2027", p.yaw);
      this.addPaintedBox(parts, [0.05, 0.24, 0.16], [mpX, gy + 2.44, mpZ], "#1A2027", p.yaw);

      const [ax, , az] = this.wp(p, -0.3, 0, 3.32);
      this.addPaintedBox(parts, [4.0, 0.12, 0.9], [ax, gy + 2.64, az], "#14532D", p.yaw);
      this.addPaintedBox(parts, [4.04, 0.06, 0.93], [ax, gy + 2.58, az], "#F5F0E1", p.yaw);
      const [bx2, , bz2] = this.wp(p, -1.2, 0, 3.0);
      this.addPaintedBox(parts, [1.5, 0.36, 0.55], [bx2, gy + 0.18, bz2], "#5B4230", p.yaw);
      this.addPaintedBox(parts, [0.42, 0.28, 0.32], [bx2 - p.fx * 0.25, gy + 0.5, bz2 - p.fz * 0.25], "#145E4A", p.yaw);
      this.addPaintedBox(parts, [0.38, 0.24, 0.30], [bx2 + p.fx * 0.35, gy + 0.48, bz2 + p.fz * 0.35], "#8C2F2F", p.yaw);
    }
    this.mergePainted("m15_teaShopProps", parts, root);

    // 1P on-foot carried 3D `鹿野紅烏龍禮盒` parcel box with beveled overhanging lid trim + woven gold ribbon & bow relief
    const hr = this.ensureHandheldRoot();
    const carry = new TransformNode("m15_carriedTeaBox", this.scene);
    carry.parent = hr;
    carry.position.set(0.10, 1.37, 0.98);
    carry.rotation.set(-0.14, 0.12, 0.02);
    const boxParts: Mesh[] = [];
    // Lower box body
    this.addPaintedBox(boxParts, [0.41, 0.23, 0.29], [0, -0.025, 0], "#11503F");
    // Dark recessed lid reveal seam
    this.addPaintedBox(boxParts, [0.414, 0.008, 0.294], [0, 0.092, 0], "#0A2D23");
    // Overhanging beveled gift-box lid (stepped chamfered lip + top cap)
    this.addPaintedBox(boxParts, [0.432, 0.048, 0.312], [0, 0.120, 0], "#166852");
    this.addPaintedBox(boxParts, [0.416, 0.014, 0.296], [0, 0.150, 0], "#1B785F");
    // Gold foil edge trim piping along lid lip
    this.addPaintedBox(boxParts, [0.436, 0.009, 0.316], [0, 0.098, 0], "#C9A13B");
    // 3D raised woven gold ribbon straps wrapping all sides & top lid
    this.addPaintedBox(boxParts, [0.048, 0.295, 0.320], [0, 0.015, 0], "#D4AF37");
    this.addPaintedBox(boxParts, [0.440, 0.042, 0.320], [0, 0.018, 0], "#D4AF37");
    this.addPaintedBox(boxParts, [0.440, 0.012, 0.046], [0, 0.158, 0], "#E0BE4C");
    // Sculpted 3D ribbon bow knot & twin loops on top center of lid
    this.addPaintedBox(boxParts, [0.056, 0.024, 0.048], [0, 0.168, 0], "#E5C760");
    this.addPaintedBox(boxParts, [0.092, 0.026, 0.040], [-0.060, 0.174, 0.004], "#D4AF37", 0.18, 0, 0.26);
    this.addPaintedBox(boxParts, [0.092, 0.026, 0.040], [0.060, 0.174, -0.004], "#D4AF37", -0.18, 0, -0.26);
    const teaGiftMerged = this.mergePainted("m15_teaGiftBox", boxParts, carry);
    if (teaGiftMerged) teaGiftMerged.parent = carry;
    const labelTex = this.makeDiegeticCanvas("m15_teaBoxLabelTex", 512, 320, false, (ctx, w, h) => {
      ctx.fillStyle = "#F7F1E3";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#8B5E2B";
      ctx.lineWidth = 10;
      ctx.strokeRect(10, 10, w - 20, h - 20);
      ctx.textAlign = "center";
      ctx.fillStyle = "#145E4A";
      ctx.font = "bold 62px serif";
      ctx.fillText("東台茶行", w / 2, 92);
      ctx.fillStyle = "#3B2A1A";
      ctx.font = "bold 44px sans-serif";
      ctx.fillText("鹿野紅烏龍禮盒", w / 2, 164);
      ctx.fillStyle = "#7A5C3A";
      ctx.font = "bold 26px sans-serif";
      ctx.fillText("台東鹿野 · 有機焙茶 · 常溫", w / 2, 214);
      ctx.fillStyle = "#B91C1C";
      ctx.font = "bold 30px sans-serif";
      ctx.fillText("[易碎] 小心輕放", w / 2, 268);
    });
    const label = MeshBuilder.CreatePlane("m15_teaBoxLabel", { width: 0.33, height: 0.21 }, this.scene);
    label.parent = carry;
    label.position.set(0, -0.015, -0.164);
    label.material = this.makeUnlitScreenMat("m15_teaBoxLabelMat", labelTex, 0.96);

    this.addTruckSignalLamps(p, gy, "hazard", 2.81);
    this.stageOnFootFirstPerson(p, gy, {
      forwardM: _opts.onFootForwardM ?? -5.6,
      rightM: _opts.onFootRightM ?? 2.6,
      lookForwardM: _opts.lookForwardM ?? 0.4,
      lookRightM: _opts.lookRightM ?? 3.8,
      lookUpM: _opts.lookUpM ?? 1.95,
    });
  }

  private stageStill05(p: TruckPose, gy: number, _opts: M15StageOptions): void {
    const corridorH = Math.atan2(p.fz, p.fx);
    const tintPalette: readonly (readonly [number, number, number])[] = [
      [0.86, 0.88, 0.92],
      [0.14, 0.30, 0.58],
      [0.62, 0.13, 0.18],
    ];
    // M15.3 P0-1: 3 trailing yielding scooters cleanly queued behind 東榮貨運 facing forward toward the truck/apron;
    // stray ocean-edge scooter removed!
    const trailing: readonly { fwd: number; right: number }[] = [
      { fwd: -4.9, right: 1.75 },
      { fwd: -7.9, right: 2.05 },
      { fwd: -11.0, right: 2.35 },
    ];
    trailing.forEach((t, idx) => {
      const [x, , z] = this.wp(p, t.fwd, 0, t.right);
      this.stageAgentWorld({
        kind: AGENT_KIND_SCOOTER_125CC,
        x,
        y: gy + 0.02,
        z,
        headingRad: corridorH,
        speedMps: 0,
        desiredSpeedMps: 9.5,
        laneLat: -t.right,
        state: SCOOTER_STATE_HAZARD_YIELD_TRUCK,
        brake: 1,
        blinkerDir: 0,
        tint: tintPalette[idx % tintPalette.length],
      });
    });
    this.addTruckSignalLamps(p, gy, "right", 2.81);
  }

  private stageStill06(p: TruckPose, gy: number, opts: M15StageOptions, rig: M4CockpitRig | null): void {
    const corridorH = Math.atan2(p.fz, p.fx);
    // 6-DOF rumble-strip cab poise + 出入平安 secondary pendulum swing
    rig?.setM15Cab6Dof({
      heaveM: 0.012,
      pitchRad: (0.62 * Math.PI) / 180,
      rollRad: (-1.05 * Math.PI) / 180,
      surgeM: 0.007,
      swayM: 0.009,
      charmPitchRad: (24 * Math.PI) / 180,
      charmRollRad: (-9 * Math.PI) / 180,
    });
    // M15.3 P0-3: Real 台9線 南迴改 草埔森永隧道 prohibits 125cc 白牌機車 -> ZERO scooters in S6!
    // Populate with authentic same-lane trucks ahead (facing away, glowing red taillights) +
    // oncoming left-lane vehicles (facing toward us, front cab/grille & warm white LOW_BEAM headlamps).
    const tunnelTraffic: M15WorldTrafficSpec[] = [];
    const oncomingSpecs: readonly { kind: TrafficAgentKind; fwd: number; right: number; speed: number; tint: readonly [number, number, number] }[] = [
      { kind: AGENT_KIND_COURIER_T1_FLATBED, fwd: 17.5, right: -3.05, speed: 14.0, tint: [0.22, 0.44, 0.78] },
      { kind: AGENT_KIND_COURIER_T2A_DRYBOX, fwd: 33.5, right: -3.05, speed: 13.5, tint: [1.0, 1.0, 1.0] },
      { kind: AGENT_KIND_COURIER_T2B_REEFER, fwd: 50.0, right: -3.05, speed: 13.0, tint: [1.0, 1.0, 1.0] },
    ];
    for (const s of oncomingSpecs) {
      const [x, , z] = this.wp(p, s.fwd, 0, s.right);
      tunnelTraffic.push({
        kind: s.kind,
        x,
        y: gy + 0.02,
        z,
        headingRad: corridorH + Math.PI,
        speedMps: s.speed,
        desiredSpeedMps: s.speed,
        laneLat: -s.right,
        state: SCOOTER_STATE_CRUISE_SHOULDER,
        brake: 0,
        blinkerDir: 0,
        oncoming: true,
        tint: s.tint,
      });
    }
    const sameLaneSpecs: readonly { kind: TrafficAgentKind; fwd: number; right: number; speed: number; tint: readonly [number, number, number] }[] = [
      { kind: AGENT_KIND_COURIER_T1_FLATBED, fwd: 19.5, right: 0.05, speed: 14.5, tint: [0.32, 0.50, 0.76] },
      { kind: AGENT_KIND_COURIER_T2B_REEFER, fwd: 40.5, right: 0.02, speed: 14.8, tint: [1.0, 1.0, 1.0] },
    ];
    for (const s of sameLaneSpecs) {
      const [x, , z] = this.wp(p, s.fwd, 0, s.right);
      tunnelTraffic.push({
        kind: s.kind,
        x,
        y: gy + 0.02,
        z,
        headingRad: corridorH,
        speedMps: s.speed,
        desiredSpeedMps: s.speed,
        laneLat: -s.right,
        state: SCOOTER_STATE_CRUISE_SHOULDER,
        brake: 0.65,
        blinkerDir: 0,
        oncoming: false,
        tint: s.tint,
      });
    }
    this.stageWorldTrafficList(tunnelTraffic);
    this.addVehicleGlowPoints(tunnelTraffic, gy);
    // Painted rumble strips across our lane ahead (alternating warm yellow / white)
    const parts: Mesh[] = [];
    const cols = ["#E8D26A", "#F0F3F5"];
    for (let i = 0; i < 9; i += 1) {
      const fwd = 4.6 + i * 0.82;
      const [x, , z] = this.wp(p, fwd, 0, 0.0);
      this.addPaintedBox(parts, [2.35, 0.02, 0.17], [x, gy + 0.016, z], cols[i % 2], p.yaw);
    }
    this.mergePainted("m15_tunnelRumbleStrips", parts, this.stageRoot!);
    void opts;
  }

  private stageStill07(p: TruckPose, gy: number, opts: M15StageOptions, rig: M4CockpitRig | null): void {
    // +3.4° wet braking dive & forward-swung 出入平安 pendulum, -3.8% trimmed wiper FBO arcs
    rig?.setM15Cab6Dof({
      heaveM: 0.019,
      pitchRad: (3.4 * Math.PI) / 180,
      rollRad: (0.95 * Math.PI) / 180,
      surgeM: 0.024,
      swayM: 0.006,
      charmPitchRad: (37 * Math.PI) / 180,
      charmRollRad: (10 * Math.PI) / 180,
    });
    this.stageWorldTrafficList(opts.worldTraffic ?? []);
    this.addVehicleGlowPoints(opts.worldTraffic ?? [], gy);
  }

  private stageStill08(p: TruckPose, gy: number, opts: M15StageOptions): void {
    const root = this.stageRoot!;
    const faceYaw = p.yaw + Math.PI / 2;
    // M15.3 P0-6: Recess smart-locker kiosk cleanly INSIDE the open 騎樓 arcade bay (road-right ~5.65 = truck-local right 3.60,
    // centered cleanly between brick arcade columns at kioskFwd = -0.35 so ZERO column bisects the locker bank or slot B04!)
    const kioskRight = 3.55;
    const kioskFwd = -0.35;
    const [lx, , lz] = this.wp(p, kioskFwd, 0, kioskRight);
    // `好鄰居智取店 24H 自助包裹智取櫃` smart-locker bank (4 banks A..D x 12 compartments, zero tofu glyphs)
    const lockerTex = this.makeDiegeticCanvas("m15_smartLockerTex", 1024, 768, false, (ctx, w, h) => {
      ctx.fillStyle = "#1C2329";
      ctx.fillRect(0, 0, w, h);
      const grad = ctx.createLinearGradient(0, 0, 0, 96);
      grad.addColorStop(0, "#F97316");
      grad.addColorStop(1, "#C2410C");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, 96);
      ctx.fillStyle = "#FFF7ED";
      ctx.textAlign = "left";
      ctx.font = "bold 46px sans-serif";
      ctx.fillText("好鄰居智取店", 28, 64);
      ctx.fillStyle = "#FFEDD5";
      ctx.font = "bold 30px sans-serif";
      ctx.fillText("24H 自助包裹智取櫃", 352, 62);
      ctx.fillStyle = "#FDE68A";
      ctx.font = "bold 24px sans-serif";
      ctx.fillText("掃碼取件 >>", 790, 62);
      const bankLetters = ["A", "B", "C", "D"];
      const bankW = 246;
      const left0 = 10;
      const top0 = 116;
      const doorW = 104;
      const doorH = 92;
      const gap = 8;
      for (let b = 0; b < 4; b += 1) {
        const bx = left0 + b * (bankW + 8);
        ctx.fillStyle = "#11161B";
        ctx.fillRect(bx, top0 - 6, bankW, h - top0 + 4);
        ctx.strokeStyle = "#F97316";
        ctx.lineWidth = 4;
        ctx.strokeRect(bx, top0 - 6, bankW, h - top0 + 4);
        ctx.fillStyle = "#FDBA74";
        ctx.font = "bold 28px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(bankLetters[b], bx + bankW * 0.5, top0 + 26);
        let num = 1;
        for (let r = 0; r < 6; r += 1) {
          for (let c = 0; c < 2; c += 1) {
            const dx = bx + 12 + c * (doorW + gap);
            const dy = top0 + 44 + r * (doorH + gap);
            const id = `${bankLetters[b]}${num < 10 ? "0" : ""}${num}`;
            num += 1;
            if (id === "B04") {
              // Dark recessed slot opening behind 3D cubby frame
              ctx.fillStyle = "#081219";
              ctx.fillRect(dx, dy, doorW, doorH);
              ctx.strokeStyle = "#38BDF8";
              ctx.lineWidth = 4;
              ctx.strokeRect(dx + 2, dy + 2, doorW - 4, doorH - 4);
            } else {
              ctx.fillStyle = "#2A343D";
              ctx.fillRect(dx, dy, doorW, doorH);
              ctx.strokeStyle = "#475569";
              ctx.lineWidth = 3;
              ctx.strokeRect(dx + 2, dy + 2, doorW - 4, doorH - 4);
              ctx.fillStyle = "#CBD5E1";
              ctx.font = "bold 22px sans-serif";
              ctx.fillText(id, dx + doorW * 0.5, dy + 28);
              ctx.fillStyle = "#64748B";
              ctx.fillRect(dx + 30, dy + 40, doorW - 60, 14);
              ctx.fillStyle = "#F97316";
              ctx.beginPath();
              ctx.arc(dx + doorW - 20, dy + doorH - 16, 4.5, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      }
    });
    const bankPlane = MeshBuilder.CreatePlane("m15_smartLockerFace", { width: 2.86, height: 2.24, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    bankPlane.position.set(lx, gy + 1.20, lz);
    bankPlane.rotation.y = faceYaw;
    bankPlane.material = this.makeUnlitScreenMat("m15_smartLockerMat", lockerTex, 1.18);
    bankPlane.parent = root;
    bankPlane.isPickable = false;

    // Cabinet shell & recessed canopy tucked cleanly under 騎樓 soffit
    const shellParts: Mesh[] = [];
    const [sx0, , sz0] = this.wp(p, kioskFwd, 0, kioskRight + 0.32);
    this.addPaintedBox(shellParts, [3.02, 2.40, 0.52], [sx0, gy + 1.21, sz0], "#1E242A", faceYaw);
    const [cx0, , cz0] = this.wp(p, kioskFwd, 0, kioskRight + 0.08);
    this.addPaintedBox(shellParts, [3.14, 0.18, 0.72], [cx0, gy + 2.46, cz0], "#EA580C", faceYaw);
    this.mergePainted("m15_smartLockerCabinet", shellParts, root);

    // M15.3 P0-6: True 3D recessed B04 compartment cubby (interior walls, parcel inside, soft cold LED wash, swung-open door!)
    const slotFwd = kioskFwd - 0.18;
    const slotY = gy + 1.36;
    const cubbyParts: Mesh[] = [];
    const [cbx, , cbz] = this.wp(p, slotFwd, 0, kioskRight + 0.02);
    this.addPaintedBox(cubbyParts, [0.36, 0.30, 0.02], [cbx, slotY, cbz], "#1B3344", faceYaw); // back interior wall
    const [ctx0, , ctz0] = this.wp(p, slotFwd, 0, kioskRight - 0.14);
    this.addPaintedBox(cubbyParts, [0.38, 0.025, 0.34], [ctx0, slotY + 0.15, ctz0], "#32495C", faceYaw); // top wall
    this.addPaintedBox(cubbyParts, [0.38, 0.025, 0.34], [ctx0, slotY - 0.15, ctz0], "#2D4253", faceYaw); // bottom shelf
    const [clx, , clz] = this.wp(p, slotFwd - 0.18, 0, kioskRight - 0.14);
    this.addPaintedBox(cubbyParts, [0.025, 0.31, 0.34], [clx, slotY, clz], "#293C4D", faceYaw); // left wall
    const [crx, , crz] = this.wp(p, slotFwd + 0.18, 0, kioskRight - 0.14);
    this.addPaintedBox(cubbyParts, [0.025, 0.31, 0.34], [crx, slotY, crz], "#293C4D", faceYaw); // right wall
    // Visible 3D kraft cardboard parcel sitting inside popped-open B04 compartment (with tape & white barcode label!)
    const [px, , pz] = this.wp(p, slotFwd, 0, kioskRight - 0.14);
    this.addPaintedBox(cubbyParts, [0.24, 0.16, 0.22], [px, slotY - 0.055, pz], "#D49E62", faceYaw + 0.06);
    this.addPaintedBox(cubbyParts, [0.244, 0.014, 0.04], [px, slotY + 0.028, pz], "#EAD8B2", faceYaw + 0.06);
    const [plx, , plz] = this.wp(p, slotFwd, 0, kioskRight - 0.255);
    this.addPaintedBox(cubbyParts, [0.12, 0.075, 0.008], [plx, slotY - 0.04, plz], "#F8FAFC", faceYaw + 0.06);
    this.mergePainted("m15_lockerB04CubbyAndParcel", cubbyParts, root);

    // Soft cold-white LED wash strip tucked cleanly under top lip of B04 compartment interior + bright interior back wash
    const glowParts: Mesh[] = [];
    {
      const [gx, , gz] = this.wp(p, slotFwd, 0, kioskRight - 0.12);
      this.addPaintedBox(glowParts, [0.32, 0.024, 0.04], [gx, slotY + 0.130, gz], "#E6FBFF", faceYaw);
      const [gbx, , gbz] = this.wp(p, slotFwd, 0, kioskRight - 0.005);
      this.addPaintedBox(glowParts, [0.30, 0.24, 0.012], [gbx, slotY, gbz], "#A5E8F7", faceYaw);
    }
    const glow = this.mergePainted("m15_lockerInteriorGlow", glowParts, root);
    if (glow) {
      const gm = new StandardMaterial("m15_lockerInteriorGlowMat", this.scene);
      gm.diffuseColor = new Color3(0, 0, 0);
      gm.emissiveColor = new Color3(0.55, 1.25, 1.55);
      gm.disableLighting = true;
      this.stageOwnedMaterials.push(gm);
      glow.material = gm;
      glow.receiveShadows = false;
    }

    // Swung-open 3D hinged door leaf on right (+fwd) edge of B04 opening, swung OUTWARD (+1.12 rad) so the illuminated cubby & cardboard parcel inside are 100% visible!
    const doorParts: Mesh[] = [];
    {
      const [dx, , dz] = this.wp(p, slotFwd + 0.25, 0, kioskRight - 0.38);
      this.addPaintedBox(doorParts, [0.34, 0.30, 0.024], [dx, slotY, dz], "#475569", faceYaw + 1.12);
      const [lx2, , lz2] = this.wp(p, slotFwd + 0.31, 0, kioskRight - 0.52);
      this.addPaintedBox(doorParts, [0.03, 0.095, 0.032], [lx2, slotY, lz2], "#F97316", faceYaw + 1.12);
    }
    this.mergePainted("m15_lockerOpenDoorB04", doorParts, root);

    this.buildHandheldScanner("好鄰居智取店 · 智取櫃掃描", [
      "20:45 智能櫃 B 排 條碼掃描",
      "B04 置物門已開啟 POPPED_OPEN",
      "放入包裹：鹿野紅烏龍禮盒",
      "[B04] 條碼掃描 · 確認置入",
    ], "#F97316");

    this.addTruckSignalLamps(p, gy, "hazard", 2.81);
    this.stageOnFootFirstPerson(p, gy, {
      forwardM: opts.onFootForwardM ?? -5.6,
      rightM: opts.onFootRightM ?? -0.45,
      lookForwardM: opts.lookForwardM ?? -0.4,
      lookRightM: opts.lookRightM ?? 3.45,
      lookUpM: opts.lookUpM ?? 1.48,
    });
  }

  private stageStill09(p: TruckPose, gy: number, _opts: M15StageOptions): void {
    const root = this.stageRoot!;
    // M15.3 P0-5: Keep T2B's authentic sculpted M13 rear barn doors & 山貓宅急送 / -18.0C | +3.5C livery 100% clean (NO fake CreateBox slabs!).
    this.deps.courierDebug?.m8?.setDoorState?.({ rearOpen: false });

    const galvSteelMat = this.getOrCreateSharedPbr("m15_scooterChromeMat", "#9FAAB5", 0.30, 0.85);
    const wheelRubberMat = this.getOrCreateSharedPbr("m15_scooterTireRubberMat", "#181A1D", 0.90, 0.04);

    // 1. Wooden/steel Euro pallet seated firmly on Dawu concrete apron beside rear cargo step
    const parts: Mesh[] = [];
    const palFwd = -4.25;
    const palRight = 0.65;
    const palYaw = p.yaw + 0.10;
    const icP = Math.cos(palYaw);
    const isP = Math.sin(palYaw);
    const [pcx, , pcz] = this.wp(p, palFwd, 0, palRight);
    const palLoc = (lx: number, ly: number, lz: number): [number, number, number] => [
      pcx + icP * lx + isP * lz,
      gy + ly,
      pcz - isP * lx + icP * lz,
    ];
    // Pallet runners + top wooden deck slats (height = 0.13 m)
    for (const rxOff of [-0.46, 0.0, 0.46]) {
      this.addPaintedBox(parts, [0.10, 0.09, 0.92], palLoc(rxOff, 0.045, 0), "#7C5836", palYaw);
    }
    for (let si = -2; si <= 2; si += 1) {
      this.addPaintedBox(parts, [1.14, 0.032, 0.14], palLoc(0, 0.106, si * 0.185), "#9B7148", palYaw);
    }

    // 2. Clean beveled PBR FROSTLINK insulated seafood cold-chain totes neatly stacked on the pallet (0 overlap!)
    const palletTop = 0.122;
    const toteSpecs: readonly { lx: number; lz: number; yOff: number; rotOff: number }[] = [
      { lx: -0.27, lz: -0.18, yOff: 0, rotOff: 0.02 },
      { lx: 0.28, lz: -0.16, yOff: 0, rotOff: -0.04 },
      { lx: -0.25, lz: 0.24, yOff: 0, rotOff: 0.05 },
      { lx: -0.26, lz: -0.17, yOff: 0.36, rotOff: -0.03 },
    ];
    const ledParts: Mesh[] = [];
    for (const t of toteSpecs) {
      const ty = palletTop + t.yOff;
      const ry = palYaw + t.rotOff;
      // Insulated off-white HDPE cooler body
      this.addPaintedBox(parts, [0.48, 0.29, 0.36], palLoc(t.lx, ty + 0.145, t.lz), "#E4EEF2", ry);
      // Dark thermal rubber gasket seam
      this.addPaintedBox(parts, [0.492, 0.018, 0.372], palLoc(t.lx, ty + 0.295, t.lz), "#1E293B", ry);
      // Beveled FROSTLINK teal insulated lid (stepped top cap)
      this.addPaintedBox(parts, [0.51, 0.052, 0.39], palLoc(t.lx, ty + 0.326, t.lz), "#0E7490", ry);
      this.addPaintedBox(parts, [0.46, 0.016, 0.34], palLoc(t.lx, ty + 0.356, t.lz), "#1490AD", ry);
      // Molded side handles + front thermal telemetry tag
      this.addPaintedBox(parts, [0.522, 0.034, 0.12], palLoc(t.lx, ty + 0.21, t.lz), "#334155", ry);
      this.addPaintedBox(parts, [0.24, 0.09, 0.012], palLoc(t.lx, ty + 0.16, t.lz - 0.184), "#0F3D4C", ry);
      // Crisp cyan FROSTLINK status LED bar on lid edge
      this.addPaintedBox(ledParts, [0.18, 0.016, 0.018], palLoc(t.lx, ty + 0.33, t.lz - 0.194), "#34D399", ry);
    }
    this.mergePainted("m15_frostlinkSeafoodCrates", parts, root);

    if (ledParts.length > 0) {
      const leds = this.mergePainted("m15_frostlinkCrateLeds", ledParts, root);
      if (leds) {
        const lm = new StandardMaterial("m15_frostlinkLedMat", this.scene);
        lm.diffuseColor = new Color3(0, 0, 0);
        lm.emissiveColor = new Color3(0.28, 1.48, 1.78);
        lm.disableLighting = true;
        this.stageOwnedMaterials.push(lm);
        leds.material = lm;
        leds.receiveShadows = false;
      }
    }

    // 3. Clean, properly proportioned brushed-steel hand-truck standing 100% clear beside pallet (ZERO overlap!)
    const htSteel: Mesh[] = [];
    const htWheels: Mesh[] = [];
    {
      const [hx, , hz] = this.wp(p, -4.35, 0, -0.82);
      const ry = p.yaw + 0.45;
      const ich = Math.cos(ry);
      const ish = Math.sin(ry);
      const hloc = (lx: number, ly: number, lz: number): [number, number, number] => [
        hx + ich * lx + ish * lz,
        gy + ly,
        hz - ish * lx + ich * lz,
      ];
      const addH = (size: readonly [number, number, number], pos: readonly [number, number, number], rx = 0) => {
        const m = MeshBuilder.CreateBox("m15_htm", { width: size[0], height: size[1], depth: size[2] }, this.scene);
        m.position.set(pos[0], pos[1], pos[2]);
        m.rotation.set(rx, ry, 0);
        htSteel.push(m);
      };
      // Steel toe-plate resting flush on concrete
      addH([0.46, 0.016, 0.30], hloc(0, 0.015, 0.16));
      // Twin upright tubular rails + cross-braces + top curved push handle
      for (const sx of [-0.20, 0.20]) {
        addH([0.026, 1.12, 0.026], hloc(sx, 0.58, 0.0));
        // Rear rubber wheel on axle
        const wh = MeshBuilder.CreateCylinder("m15_htw", { diameter: 0.20, height: 0.055, tessellation: 14 }, this.scene);
        const [wx, wy, wz] = hloc(sx * 1.18, 0.10, -0.07);
        wh.position.set(wx, wy, wz);
        wh.rotation.set(0, ry, Math.PI * 0.5);
        htWheels.push(wh);
      }
      addH([0.46, 0.022, 0.022], hloc(0, 0.10, -0.07)); // axle
      for (const cy of [0.32, 0.62, 0.92, 1.13]) {
        addH([0.42, 0.024, 0.024], hloc(0, cy, 0.0));
      }
    }

    // 4. Clean freestanding `大武漁港 冷鏈集貨點 · FROSTLINK -18°C COD` steel A-frame sign stand (positioned right of pallet, 0 overlap/z-fight!)
    const standFwd = -4.65;
    const standRight = 2.38;
    const [lbx, , lbz] = this.wp(p, standFwd, 0, standRight);
    const camX9 = p.x - p.fx * 9.8 + p.rx * 5.0;
    const camZ9 = p.z - p.fz * 9.8 + p.rz * 5.0;
    const standYaw = Math.atan2(-(camX9 - lbx), -(camZ9 - lbz));
    {
      const ics = Math.cos(standYaw);
      const iss = Math.sin(standYaw);
      const sloc = (lx: number, ly: number, lz: number): [number, number, number] => [
        lbx + ics * lx + iss * lz,
        gy + ly,
        lbz - iss * lx + ics * lz,
      ];
      const addS = (size: readonly [number, number, number], pos: readonly [number, number, number]) => {
        const m = MeshBuilder.CreateBox("m15_stm", { width: size[0], height: size[1], depth: size[2] }, this.scene);
        m.position.set(pos[0], pos[1], pos[2]);
        m.rotation.set(0, standYaw, 0);
        htSteel.push(m);
      };
      // Weighted steel base feet + twin upright legs + backing panel seated strictly BEHIND the front sign face (+0.032 away from camera)
      for (const sx of [-0.50, 0.50]) {
        addS([0.05, 0.024, 0.48], sloc(sx, 0.012, 0.028));
        addS([0.034, 1.12, 0.034], sloc(sx, 0.56, 0.028));
      }
      addS([1.02, 0.032, 0.034], sloc(0, 0.18, 0.028));
      addS([1.08, 0.56, 0.028], sloc(0, 0.86, 0.030));
    }
    const mergedHtSteel = Mesh.MergeMeshes(htSteel, true, true, undefined, false, false);
    if (mergedHtSteel) {
      mergedHtSteel.name = "m15_harborSteelHandTruckAndStand";
      mergedHtSteel.material = galvSteelMat;
      mergedHtSteel.receiveShadows = true;
      mergedHtSteel.parent = root;
      mergedHtSteel.isPickable = false;
    }
    const mergedHtWheels = Mesh.MergeMeshes(htWheels, true, true, undefined, false, false);
    if (mergedHtWheels) {
      mergedHtWheels.name = "m15_harborHandTruckWheels";
      mergedHtWheels.material = wheelRubberMat;
      mergedHtWheels.receiveShadows = true;
      mergedHtWheels.parent = root;
      mergedHtWheels.isPickable = false;
    }

    const labelTex = this.makeDiegeticCanvas("m15_frostlinkLabelTex", 640, 320, false, (ctx, w, h) => {
      ctx.fillStyle = "#0B3A46";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#67E8F9";
      ctx.lineWidth = 10;
      ctx.strokeRect(10, 10, w - 20, h - 20);
      ctx.textAlign = "center";
      ctx.fillStyle = "#E0FBFF";
      ctx.font = "bold 46px sans-serif";
      ctx.fillText("FROSTLINK -18°C COD", w / 2, 90);
      ctx.fillStyle = "#FFFFFF";
      ctx.font = "bold 44px sans-serif";
      ctx.fillText("大武漁港 冷鏈集貨點", w / 2, 174);
      ctx.fillStyle = "#FDE047";
      ctx.font = "bold 32px sans-serif";
      ctx.fillText("山貓宅急送 · 雙溫冷鏈交接", w / 2, 248);
    });
    const label = MeshBuilder.CreatePlane("m15_frostlinkHandoffLabel", { width: 1.02, height: 0.50, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    // Offset front sign plane 0.012 m toward camera (local -Z of standYaw) so ZERO z-fighting with backing plate!
    label.position.set(lbx - Math.sin(standYaw) * 0.012, gy + 0.86, lbz - Math.cos(standYaw) * 0.012);
    label.rotation.y = standYaw;
    label.material = this.makeUnlitScreenMat("m15_frostlinkLabelMat", labelTex, 2.25);
    label.parent = root;
    label.isPickable = false;

    // 5. Parked harbor scooters (kickstand-down, riderless, crisp dark tires & dark vinyl seats!) + harbor T1 pickup
    const harborSpecs: readonly { kind: TrafficAgentKind; fwd: number; right: number; yawOff: number; tint: readonly [number, number, number] }[] = [
      { kind: AGENT_KIND_SCOOTER_125CC, fwd: 1.0, right: 4.5, yawOff: 0.65, tint: [0.84, 0.86, 0.90] },
      { kind: AGENT_KIND_SCOOTER_125CC, fwd: 2.7, right: 4.9, yawOff: 0.55, tint: [0.60, 0.14, 0.20] },
      { kind: AGENT_KIND_SCOOTER_125CC, fwd: 8.4, right: 6.1, yawOff: 0.95, tint: [0.24, 0.27, 0.31] },
      { kind: AGENT_KIND_SCOOTER_125CC, fwd: 11.4, right: 6.6, yawOff: 1.15, tint: [0.16, 0.32, 0.52] },
      { kind: AGENT_KIND_COURIER_T1_FLATBED, fwd: 15.8, right: 3.6, yawOff: 0.08, tint: [0.24, 0.48, 0.82] },
    ];
    harborSpecs.forEach((h) => {
      const [x, , z] = this.wp(p, h.fwd, 0, h.right);
      this.stageAgentWorld({
        kind: h.kind,
        x,
        y: gy + 0.02,
        z,
        headingRad: Math.atan2(p.fz, p.fx) + h.yawOff,
        speedMps: 0,
        desiredSpeedMps: 9.5,
        laneLat: -2.4,
        state: SCOOTER_STATE_CRUISE_SHOULDER,
        brake: 0,
        blinkerDir: 0,
        tint: h.tint,
      });
    });
  }

  private stageStill10(p: TruckPose, gy: number, rig: M4CockpitRig | null): void {
    void p;
    void gy;
    if (!rig) return;
    const sim04 = runM15DeliveryProbe();
    rig.atlas.paintM15SettlementReadout(sim04.diegeticSummaryZh, [
      `5/5 站 全數完成`,
      `冷鏈完好 100%`,
      `COD 結算零誤差`,
      `實領 NT$4,240`,
    ]);
    rig.setM15CabSettlementPinned(true);
  }

  getAudit(): Record<string, unknown> {
    return {
      ready: this.ready,
      showcaseStill: this.showcaseStill,
      activeScooters: this.pool.activeScooterCount,
      activeCars: this.pool.activeCarCount,
      archetypeCount: this.archetypes.size,
      archetypeMeshes: Array.from(this.archetypes.values()).reduce((acc, r) => acc + r.meshes.length, 0),
      heavyCoeRigCount: this.pool.heavyCoeRigCount,
      cabSuspension: {
        heaveM: Number(this.cabState.heaveM.toFixed(5)),
        pitchDeg: Number(getCabPitchDeg(this.cabState).toFixed(3)),
        rollDeg: Number(getCabRollDeg(this.cabState).toFixed(3)),
        charmPitchDeg: Number(((this.cabState.charmPitchRad * 180) / Math.PI).toFixed(2)),
        charmRollDeg: Number(((this.cabState.charmRollRad * 180) / Math.PI).toFixed(2)),
        nanCount: this.cabState.nanCount,
      },
      haptics: {
        ...this.lastHaptics,
        focusBlurred: this.focusBlurred,
        vibrationSupported: this.gamepadVibrationSupported,
        hapticsState: this.hapState.channels,
      },
    };
  }
}
