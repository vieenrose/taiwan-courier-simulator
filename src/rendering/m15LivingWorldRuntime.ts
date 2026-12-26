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

const ARCHETYPE_SOURCES: readonly {
  readonly kind: TrafficAgentKind;
  readonly name: string;
  readonly glb: string;
  readonly nodeName: string;
  readonly capacity: number;
  readonly baseYawRad: number;
}[] = [
  { kind: AGENT_KIND_SCOOTER_125CC, name: "scooter_125cc", glb: "assets/m13/m13_tw_streetkit_props.glb", nodeName: "sm_parked_scooter_125cc", capacity: 48, baseYawRad: Math.PI * 0.5 },
  { kind: AGENT_KIND_SEDAN, name: "sedan", glb: "assets/m13/m13_fleet_t1_blue_pickup.glb", nodeName: "LOD0", capacity: 24, baseYawRad: Math.PI * 0.5 },
  { kind: AGENT_KIND_COURIER_T1_FLATBED, name: "t1_flatbed", glb: "assets/m13/m13_fleet_t1_blue_pickup.glb", nodeName: "LOD0", capacity: 24, baseYawRad: Math.PI * 0.5 },
  { kind: AGENT_KIND_COURIER_T2A_DRYBOX, name: "t2a_drybox", glb: "assets/m13/m13_fleet_t2a_dongrong_box.glb", nodeName: "LOD0", capacity: 24, baseYawRad: Math.PI * 0.5 },
  { kind: AGENT_KIND_COURIER_T2B_REEFER, name: "t2b_reefer", glb: "assets/m13/m13_fleet_t2b_shanmao_reefer.glb", nodeName: "LOD0", capacity: 24, baseYawRad: Math.PI * 0.5 },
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

  private async mountTemplates(): Promise<void> {
    try {
      this.trafficRoot = new TransformNode("m15_trafficRoot", this.scene);
      const assetsMgr = M13AaAssetsManager.forScene(this.scene);
      const tmpV = new Vector3();
      interface BakeBucket {
        readonly mat: Material;
        readonly pos: number[];
        readonly norm: number[];
        readonly uv: number[];
        readonly tan: number[];
        readonly idx: number[];
        hasTan: boolean;
      }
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
          // Bake each matched source sub-mesh into its own independent geometry (grouped per material) so
          // later streetscape kit instantiations sharing the same GLB container can never clobber our
          // thin-instance world0..3 / instanceColor vertex buffers.
          const buckets = new Map<Material, BakeBucket>();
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
            let bucket = buckets.get(srcMat);
            if (!bucket) {
              bucket = { mat: srcMat, pos: [], norm: [], uv: [], tan: [], idx: [], hasTan: Boolean(tan) };
              buckets.set(srcMat, bucket);
            }
            if (!tan) bucket.hasTan = false;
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
            const matName = (bucket.mat as unknown as { name?: string }).name ?? "";
            const colorBound = /cab_taiwan_blue|cab_dongrong|insulated_reefer_body|scooter_body|lights_glass/i.test(matName);
            let useMat: Material = bucket.mat;
            if (colorBound && typeof (bucket.mat as PBRMaterial).clone === "function") {
              const cloned = (bucket.mat as PBRMaterial).clone(`m15ti_${spec.name}_${matName}_colMat`);
              if (cloned) useMat = cloned;
            }
            const mesh = new Mesh(`m15ti_${spec.name}_${idxMat}_${matName || "mat"}`, this.scene);
            idxMat += 1;
            mesh.parent = this.trafficRoot;
            mesh.position.set(0, 0, 0);
            mesh.rotation.set(0, 0, 0);
            mesh.scaling.set(1, 1, 1);
            const vCount = bucket.pos.length / 3;
            // No COLOR_0 vertex data is copied (avoids Babylon 7 VERTEXCOLOR && INSTANCESCOLOR && !INSTANCES pitfall)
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
            if (colorBound) {
              mesh.thinInstanceSetBuffer("color", signalsRaw, 4, false);
            }
            mesh.thinInstanceCount = 0;
            mesh.setEnabled(false);
            entries.push({ mesh, colorBound });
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
    for (const kind of allKinds) {
      const rec = this.archetypes.get(kind);
      if (!rec) continue;
      const active = writeThinInstanceMatricesAndSignals(this.pool, rec.matricesRaw, rec.signalsRaw, kind);
      rec.activeCount = active;
      for (const e of rec.meshes) {
        if (active === 0) {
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
    // Raised into the lower-right 1P view cone (eye local 0, 1.62, 0.08) so the screen faces the camera
    group.position.set(0.20, 1.39, 0.58);
    group.rotation.set(0.42, 0.36, 0.04);
    const body = MeshBuilder.CreateBox("m15_scannerBody", { width: 0.25, height: 0.20, depth: 0.02 }, this.scene);
    body.parent = group;
    body.position.set(0, 0, 0.012);
    body.material = this.pbr.get("pbrV2_vertexPaint");
    this.paintVtxColor(body, "#1E252B");
    const grip = MeshBuilder.CreateBox("m15_scannerGrip", { width: 0.055, height: 0.14, depth: 0.036 }, this.scene);
    grip.parent = group;
    grip.position.set(0.065, -0.145, 0.02);
    grip.material = body.material;
    this.paintVtxColor(grip, "#262E35");
    const tex = this.makeDiegeticCanvas("m15_manifestScanTex", 512, 400, false, (ctx, w, h) => {
      ctx.fillStyle = "#07141B";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = accentHex;
      ctx.fillRect(0, 0, w, 56);
      ctx.fillStyle = "#06121A";
      ctx.font = "bold 30px sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(titleZh, 18, 39);
      ctx.font = "bold 22px sans-serif";
      let y = 96;
      for (const ln of linesZh) {
        const isScan = ln.includes("掃描") || ln.startsWith("▣");
        ctx.fillStyle = isScan ? "#FDE047" : "#E2E8F0";
        ctx.fillText(ln.slice(0, 30), 18, y);
        y += 39;
      }
      ctx.fillStyle = "#F8FAFC";
      for (let i = 0; i < 46; i += 1) {
        const bw = i % 3 === 0 ? 6 : i % 2 === 0 ? 3 : 2;
        ctx.fillRect(20 + i * 8.6, h - 62, bw, 38);
      }
      ctx.fillStyle = "#67E8F9";
      ctx.font = "bold 18px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("▣ 花東配送 PDA · 條碼掃描", 256, h - 80);
    });
    const screen = MeshBuilder.CreatePlane("m15_scannerScreen", { width: 0.228, height: 0.178 }, this.scene);
    screen.parent = group;
    screen.position.set(0, 0, 0.001);
    screen.material = this.makeUnlitScreenMat("m15_manifestScreenMat", tex, 1.25);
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

  private addTruckSignalLamps(p: TruckPose, gy: number, mode: "right" | "hazard", longHalf = 3.05): void {
    const root = this.stageRoot!;
    const parts: Mesh[] = [];
    // [fwd, rightM, upM]: rear/front corners + a side cargo-box lamp so the amber blinker is unmistakable in 3P
    const list: [number, number, number][] =
      mode === "hazard"
        ? [
            [-longHalf, 1.08, 0.95],
            [longHalf - 0.25, 1.08, 0.95],
            [-longHalf, -1.08, 0.95],
            [longHalf - 0.25, -1.08, 0.95],
            [0.7, 1.12, 1.42],
            [0.7, -1.12, 1.42],
          ]
        : [
            [-longHalf, 1.08, 0.95],
            [longHalf - 0.25, 1.08, 0.95],
            [0.7, 1.14, 1.42],
            [-0.9, 1.14, 1.42],
          ];
    for (const [fwd, rightM, upM] of list) {
      const [wx, , wz] = this.wp(p, fwd, 0, rightM);
      this.addPaintedBox(parts, [0.27, 0.17, 0.10], [wx, gy + upM, wz], HAZARD_YELLOW, p.yaw);
    }
    const merged = this.mergePainted(`m15_amberSignalLamps_${mode}`, parts, root);
    if (merged) {
      const mat = new StandardMaterial(`m15_amberSignalMat_${mode}`, this.scene);
      mat.diffuseColor = new Color3(0, 0, 0);
      mat.specularColor = new Color3(0, 0, 0);
      mat.emissiveColor = new Color3(2.35, 1.32, 0.16);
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
      // pool-convention forward = (cos h, sin h) in XZ
      const isScooter = s.kind === AGENT_KIND_SCOOTER_125CC;
      const halfLen = isScooter ? 0.92 : 2.25;
      const halfWid = isScooter ? 0.36 : 0.86;
      if (s.oncoming) {
        for (const side of [-0.62, 0.62]) {
          const off = isScooter ? 0.28 : 0.62;
          const x = s.x + ch * (s.kind === AGENT_KIND_SEDAN || s.kind === AGENT_KIND_COURIER_T1_FLATBED ? 2.25 : 2.95) + -sh * (side * off / 0.62);
          const z = s.z + sh * (s.kind === AGENT_KIND_SEDAN || s.kind === AGENT_KIND_COURIER_T1_FLATBED ? 2.25 : 2.95) + ch * (side * off / 0.62);
          this.addPaintedBox(warmParts, [0.34, 0.2, 0.09], [x, s.y + (isScooter ? 0.68 : 0.64), z], "#FFF2C8", s.headingRad);
        }
      } else if ((s.brake ?? 0) > 0.3) {
        for (const side of [-1, 1]) {
          const lat = halfWid * 0.72 * side;
          const x = s.x - ch * (halfLen + 0.08) - sh * lat;
          const z = s.z - sh * (halfLen + 0.08) + ch * lat;
          this.addPaintedBox(redParts, [0.30, 0.17, 0.08], [x, s.y + (isScooter ? 0.66 : 0.80), z], "#FF2A12", s.headingRad);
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
        mat.emissiveColor = new Color3(2.6, 0.18, 0.08);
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
        mat.emissiveColor = new Color3(2.3, 1.9, 1.15);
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
    // Parcel roll cages + stacked kraft cartons behind/right of truck bay
    const parts: Mesh[] = [];
    const cages: readonly { fwd: number; right: number; yaw: number }[] = [
      { fwd: -3.3, right: 2.0, yaw: 0.22 },
      { fwd: -1.1, right: 3.15, yaw: -0.28 },
      { fwd: -4.9, right: 3.55, yaw: 0.46 },
    ];
    cages.forEach((cg, ci) => {
      const [cx, , cz] = this.wp(p, cg.fwd, 0, cg.right);
      const ry = p.yaw + cg.yaw;
      const ic = Math.cos(ry);
      const is = Math.sin(ry);
      // helper in cage local frame: local x = across (cage right), z = along
      const loc = (lx: number, ly: number, lz: number): [number, number, number] => [cx + ic * lx + is * lz, gy + ly, cz - is * lx + ic * lz];
      // 4 steel corner posts + deck + mid shelf
      for (const sx of [-0.42, 0.42]) {
        for (const sz of [-0.34, 0.34]) {
          this.addPaintedBox(parts, [0.045, 1.42, 0.045], loc(sx, 0.71, sz), STEEL_GREY, ry);
        }
      }
      this.addPaintedBox(parts, [0.9, 0.055, 0.74], loc(0, 0.14, 0), "#6B7480", ry);
      this.addPaintedBox(parts, [0.9, 0.04, 0.74], loc(0, 0.82, 0), "#6B7480", ry);
      this.addPaintedBox(parts, [0.9, 0.04, 0.045], loc(0, 1.38, -0.34), STEEL_GREY, ry);
      this.addPaintedBox(parts, [0.9, 0.04, 0.045], loc(0, 1.38, 0.34), STEEL_GREY, ry);
      // Stacked parcels (kraft cartons + white labels/tape)
      const boxSpecs: readonly [number, number, number, number, number, number, string][] = [
        [-0.16, 0.20, 0.0, 0.44, 0.36, 0.48, KRAFT_BROWN],
        [0.22, 0.20, 0.04, 0.36, 0.36, 0.42, "#C79660"],
        [-0.02, 0.48, 0.02, 0.52, 0.26, 0.44, "#AE7E4C"],
        [0.1, 0.92, -0.05, 0.46, 0.36, 0.42, "#BE8D58"],
        [-0.08, 1.24, 0.02, 0.4, 0.24, 0.36, "#A97A49"],
      ];
      for (const [lx, ly, lz, bw, bh, bd, hex] of boxSpecs) {
        this.addPaintedBox(parts, [bw, bh, bd], loc(lx, ly, lz), hex, ry);
        // white shipping label strip on the forward-facing side
        const [px, py, pz] = loc(lx, ly + 0.03, lz - bd * 0.5 - 0.005);
        this.addPaintedBox(parts, [bw * 0.46, bh * 0.34, 0.012], [px, py, pz], "#F3F4F6", ry);
        void ci;
      }
    });
    this.mergePainted("m15_depotParcelCages", parts, root);

    // Handheld diegetic manifest scanner / clipboard (1P on-foot)
    this.buildHandheldScanner("東榮貨運 · 花東配送清單", [
      "05:58 營業所月台 A · 裝車完成",
      "A1 東台茶行 鹿野紅烏龍禮盒 ×2",
      "A2 好鄰居智取店 智取櫃 A04 B07",
      "B1 東華郵務 太麻里支局 掛號 ×3",
      "C1 大武漁港 FROSTLINK -18°C COD",
      "▣ 掃描條碼 ▣▣▣ 掃描器就緒",
    ], "#F59E0B");

    this.stageOnFootFirstPerson(p, gy, {
      forwardM: _opts.onFootForwardM ?? -4.5,
      rightM: _opts.onFootRightM ?? 1.75,
      lookForwardM: _opts.lookForwardM ?? -1.0,
      lookRightM: _opts.lookRightM ?? 2.45,
      lookUpM: _opts.lookUpM ?? 1.2,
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
    // Projecting vertical 東台茶行 day signbox hanging from the arcade column line (visible down the street)
    const vertTex = this.makeDiegeticCanvas("m15_teaVertSignTex", 256, 512, false, (ctx, w, h) => {
      ctx.fillStyle = "#0F3D28";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#D9B45A";
      ctx.lineWidth = 10;
      ctx.strokeRect(8, 8, w - 16, h - 16);
      ctx.fillStyle = "#F7E6B2";
      ctx.textAlign = "center";
      ctx.font = "bold 92px serif";
      ["東", "台", "茶", "行"].forEach((ch, i) => ctx.fillText(ch, w / 2, 118 + i * 102));
      ctx.fillStyle = "#FDE68A";
      ctx.font = "bold 26px sans-serif";
      ctx.fillText("鹿野紅烏龍", w / 2, 488);
    });
    const [vtx, , vtz] = this.wp(p, -1.45, 0, 2.12);
    const vertSign = MeshBuilder.CreatePlane("m15_teaVertSign", { width: 0.86, height: 1.92, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    vertSign.position.set(vtx, gy + 2.95, vtz);
    vertSign.rotation.y = p.yaw;
    vertSign.material = this.makeUnlitScreenMat("m15_teaVertSignMat", vertTex, 1.0);
    vertSign.parent = root;
    vertSign.isPickable = false;
    // Striped green/cream awning + tea gift boxes stacked on doorstep bench
    const parts: Mesh[] = [];
    {
      const [ax, , az] = this.wp(p, -0.3, 0, 3.32);
      this.addPaintedBox(parts, [4.0, 0.12, 0.9], [ax, gy + 2.64, az], "#14532D", p.yaw);
      this.addPaintedBox(parts, [4.04, 0.06, 0.93], [ax, gy + 2.58, az], "#F5F0E1", p.yaw);
      const [bx2, , bz2] = this.wp(p, -1.2, 0, 3.0);
      this.addPaintedBox(parts, [1.5, 0.36, 0.55], [bx2, gy + 0.18, bz2], "#5B4230", p.yaw);
      this.addPaintedBox(parts, [0.42, 0.28, 0.32], [bx2 - p.fx * 0.25, gy + 0.5, bz2 - p.fz * 0.25], "#145E4A", p.yaw);
      this.addPaintedBox(parts, [0.38, 0.24, 0.30], [bx2 + p.fx * 0.35, gy + 0.48, bz2 + p.fz * 0.35], "#8C2F2F", p.yaw);
    }
    this.mergePainted("m15_teaShopProps", parts, root);

    // 1P on-foot carried 3D `鹿野紅烏龍禮盒` parcel box
    const hr = this.ensureHandheldRoot();
    const carry = new TransformNode("m15_carriedTeaBox", this.scene);
    carry.parent = hr;
    // Held in the lower-centre 1P view cone (eye local 0, 1.62, 0.08)
    carry.position.set(0.10, 1.38, 1.00);
    carry.rotation.set(-0.10, 0.10, 0.02);
    const giftBox = MeshBuilder.CreateBox("m15_teaGiftBox", { width: 0.42, height: 0.30, depth: 0.30 }, this.scene);
    giftBox.parent = carry;
    giftBox.material = this.pbr.get("pbrV2_vertexPaint");
    this.paintVtxColor(giftBox, "#145E4A");
    const ribbonParts: Mesh[] = [];
    this.addPaintedBox(ribbonParts, [0.06, 0.302, 0.004], [0, 0, -0.151], "#D4AF37");
    this.addPaintedBox(ribbonParts, [0.422, 0.05, 0.004], [0, 0.02, -0.151], "#D4AF37");
    const ribbon = this.mergePainted("m15_teaGiftRibbon", ribbonParts, carry);
    if (ribbon) ribbon.parent = carry;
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
    const label = MeshBuilder.CreatePlane("m15_teaBoxLabel", { width: 0.34, height: 0.23 }, this.scene);
    label.parent = carry;
    label.position.set(0, 0.02, -0.160);
    label.material = this.makeUnlitScreenMat("m15_teaBoxLabelMat", labelTex, 1.0);

    this.addTruckSignalLamps(p, gy, "hazard", 3.05);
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
    const trailing: readonly { fwd: number; right: number }[] = [
      { fwd: -4.4, right: 2.0 },
      { fwd: -7.2, right: 2.25 },
      { fwd: -10.2, right: 2.5 },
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
    // One curb-filtering scooter alongside the right shoulder ahead of the truck
    {
      const [x, , z] = this.wp(p, 5.2, 0, 3.15);
      this.stageAgentWorld({
        kind: AGENT_KIND_SCOOTER_125CC,
        x,
        y: gy + 0.02,
        z,
        headingRad: corridorH,
        speedMps: 4.2,
        desiredSpeedMps: 9.5,
        laneLat: -3.15,
        state: SCOOTER_STATE_CRUISE_SHOULDER,
        brake: 0,
        blinkerDir: 0,
        tint: [0.72, 0.74, 0.78],
      });
    }
    this.addTruckSignalLamps(p, gy, "right", 3.05);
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
    // Oncoming lane traffic inside 草埔森永隧道 (left lane) + one same-lane scooter ahead
    const oncomingList: M15WorldTrafficSpec[] = [];
    const specs: readonly { kind: TrafficAgentKind; fwd: number; right: number; speed: number }[] = [
      { kind: AGENT_KIND_SEDAN, fwd: 13.0, right: -3.05, speed: 13.5 },
      { kind: AGENT_KIND_SCOOTER_125CC, fwd: 17.0, right: -3.0, speed: 9.5 },
      { kind: AGENT_KIND_SCOOTER_125CC, fwd: 21.5, right: -3.15, speed: 9.2 },
      { kind: AGENT_KIND_SEDAN, fwd: 27.0, right: -3.05, speed: 14.0 },
      { kind: AGENT_KIND_COURIER_T1_FLATBED, fwd: 37.0, right: -3.1, speed: 12.5 },
    ];
    specs.forEach((s, idx) => {
      const [x, , z] = this.wp(p, s.fwd, 0, s.right);
      oncomingList.push({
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
        tint: idx % 2 === 0 ? [0.3, 0.34, 0.4] : [0.84, 0.86, 0.9],
      });
    });
    {
      const [x, , z] = this.wp(p, 13.5, 0, 0.42);
      oncomingList.push({
        kind: AGENT_KIND_SCOOTER_125CC,
        x,
        y: gy + 0.02,
        z,
        headingRad: corridorH,
        speedMps: 10,
        desiredSpeedMps: 11,
        laneLat: 0,
        state: SCOOTER_STATE_CRUISE_SHOULDER,
        brake: 0,
        blinkerDir: -1,
        tint: [0.86, 0.88, 0.92],
      });
    }
    this.stageWorldTrafficList(oncomingList);
    this.addVehicleGlowPoints(oncomingList, gy);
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
    // Standalone sidewalk parcel-locker kiosk in front of the arcade columns (clear line of sight from the road)
    const [lx, , lz] = this.wp(p, -2.5, 0, 2.3);
    // `好鄰居智取店 24H 自助包裹智取櫃` smart-locker bank (4 banks A..D x 12 compartments)
    const lockerTex = this.makeDiegeticCanvas("m15_smartLockerTex", 1024, 768, false, (ctx, w, h) => {
      ctx.fillStyle = "#1C2329";
      ctx.fillRect(0, 0, w, h);
      // Orange header canopy band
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
      ctx.fillText("掃碼取件 ▸", 790, 62);
      // 4 banks A..D, each 2 columns x 6 rows = 12 doors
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
            const isOpen = id === "B04";
            if (isOpen) {
              // Popped-open compartment interior: bright cold-white LED cavity + parcel
              ctx.fillStyle = "#0B1015";
              ctx.fillRect(dx, dy, doorW, doorH);
              const ig = ctx.createLinearGradient(dx, dy, dx, dy + doorH);
              ig.addColorStop(0, "#D7F7FF");
              ig.addColorStop(1, "#4EA8C4");
              ctx.fillStyle = ig;
              ctx.fillRect(dx + 10, dy + 10, doorW - 20, doorH - 20);
              ctx.fillStyle = "#B98955";
              ctx.fillRect(dx + 26, dy + 34, doorW - 52, doorH - 46);
              ctx.fillStyle = "#F8FAFC";
              ctx.fillRect(dx + 36, dy + 42, doorW - 72, 12);
              ctx.fillStyle = "#0B1015";
              ctx.font = "bold 22px sans-serif";
              ctx.fillText(id + " 已開啟", dx + doorW * 0.5, dy + doorH - 2);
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
    const bankPlane = MeshBuilder.CreatePlane("m15_smartLockerFace", { width: 3.05, height: 2.28, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    bankPlane.position.set(lx, gy + 1.22, lz);
    bankPlane.rotation.y = faceYaw;
    bankPlane.material = this.makeUnlitScreenMat("m15_smartLockerMat", lockerTex, 1.16);
    bankPlane.parent = root;
    bankPlane.isPickable = false;
    // Cabinet shell & orange canopy box
    const shellParts: Mesh[] = [];
    const [sx0, , sz0] = this.wp(p, -2.5, 0, 2.68);
    this.addPaintedBox(shellParts, [3.25, 2.46, 0.5], [sx0, gy + 1.24, sz0], "#1E242A", p.yaw + Math.PI / 2);
    const [cx0, , cz0] = this.wp(p, -2.5, 0, 2.14);
    this.addPaintedBox(shellParts, [3.45, 0.24, 0.92], [cx0, gy + 2.55, cz0], "#EA580C", p.yaw + Math.PI / 2);
    // A few node side receipts/scrolls? keep clean
    this.mergePainted("m15_smartLockerCabinet", shellParts, root);
    // Pop-open 3D compartment door on B04 hinge, swung toward road, with cold LED interior strip
    const openParts: Mesh[] = [];
    {
      const [ox, , oz] = this.wp(p, -3.02, 0, 2.02);
      this.addPaintedBox(openParts, [0.5, 0.54, 0.03], [ox, gy + 1.36, oz], "#FDBA74", faceYaw, 0, -0.12);
    }
    const openDoor = this.mergePainted("m15_lockerOpenDoorB04", openParts, root);
    if (openDoor) {
      const dm = new StandardMaterial("m15_lockerOpenDoorMat", this.scene);
      dm.diffuseColor = new Color3(0.92, 0.55, 0.26);
      dm.emissiveColor = new Color3(0.42, 0.22, 0.08);
      dm.specularColor = new Color3(0.15, 0.15, 0.15);
      this.stageOwnedMaterials.push(dm);
      openDoor.material = dm;
      openDoor.receiveShadows = false;
    }
    // Cold-white interior LED glow inside opened B04 compartment
    const glowParts: Mesh[] = [];
    {
      const [gx, , gz] = this.wp(p, -3.02, 0, 2.06);
      this.addPaintedBox(glowParts, [0.46, 0.5, 0.02], [gx, gy + 1.36, gz], "#DFF9FF", faceYaw);
    }
    const glow = this.mergePainted("m15_lockerInteriorGlow", glowParts, root);
    if (glow) {
      const gm = new StandardMaterial("m15_lockerInteriorGlowMat", this.scene);
      gm.diffuseColor = new Color3(0, 0, 0);
      gm.emissiveColor = new Color3(0.72, 1.55, 1.85);
      gm.disableLighting = true;
      this.stageOwnedMaterials.push(gm);
      glow.material = gm;
      glow.receiveShadows = false;
    }

    this.buildHandheldScanner("好鄰居智取店 · 智取櫃掃描", [
      "20:47 智能櫃 B 排 條碼掃描",
      "B04 置物門已開啟 POPPED_OPEN",
      "放入包裹：鹿野紅烏龍禮盒",
      "▣ 掃描條碼 ▣▣▣ 確認置入",
    ], "#F97316");

    this.addTruckSignalLamps(p, gy, "hazard", 3.05);
    this.stageOnFootFirstPerson(p, gy, {
      forwardM: opts.onFootForwardM ?? -8.0,
      rightM: opts.onFootRightM ?? -1.25,
      lookForwardM: opts.lookForwardM ?? -2.5,
      lookRightM: opts.lookRightM ?? 2.3,
      lookUpM: opts.lookUpM ?? 1.25,
    });
  }

  private stageStill09(p: TruckPose, gy: number, _opts: M15StageOptions): void {
    const root = this.stageRoot!;
    if (_opts.rearOpen !== false) {
      this.deps.courierDebug?.m8?.setDoorState?.({ rearOpen: true });
    }
    // Insulated FROSTLINK seafood crates & cold-storage COD handoff bay behind the open reefer
    const parts: Mesh[] = [];
    const crates: readonly { fwd: number; right: number; yaw: number; yOff?: number }[] = [
      { fwd: -4.35, right: 0.95, yaw: 0.16 },
      { fwd: -4.45, right: 0.25, yaw: -0.10 },
      { fwd: -4.35, right: 0.72, yaw: 0.22, yOff: 0.42 },
      { fwd: -5.35, right: -0.55, yaw: 0.42 },
      { fwd: -3.85, right: -0.82, yaw: -0.28 },
    ];
    for (const c of crates) {
      const [x, , z] = this.wp(p, c.fwd, c.yOff ?? 0, c.right);
      const ry = p.yaw + c.yaw;
      const y = gy + (c.yOff ?? 0) + 0.2;
      this.addPaintedBox(parts, [0.64, 0.4, 0.44], [x, y, z], "#E8F1F2", ry);
      this.addPaintedBox(parts, [0.68, 0.07, 0.48], [x, y + 0.235, z], "#0E7490", ry);
      this.addPaintedBox(parts, [0.5, 0.09, 0.02], [x, y + 0.02, z - 0.225], "#F8FAFC", ry);
    }
    // Steel handoff dolly/trolley beside crates
    {
      const [x, , z] = this.wp(p, -5.25, 0, 0.85);
      const ry = p.yaw + 0.5;
      this.addPaintedBox(parts, [0.62, 0.05, 0.46], [x, gy + 0.12, z], "#7C8792", ry);
      for (const dx of [-0.26, 0.26]) {
        this.addPaintedBox(parts, [0.045, 0.86, 0.045], [x + p.fx * dx, gy + 0.55, z + p.fz * dx], "#9AA4AD", ry);
      }
      this.addPaintedBox(parts, [0.62, 0.045, 0.045], [x, gy + 0.98, z], "#9AA4AD", ry);
    }
    this.mergePainted("m15_frostlinkSeafoodCrates", parts, root);

    // Open T2B rear cargo bay visual (dark cold-storage interior recess + swung-open reefer door panels)
    const bayParts: Mesh[] = [];
    {
      const [b0x, , b0z] = this.wp(p, -3.07, 0, 0.0);
      this.addPaintedBox(bayParts, [1.86, 1.74, 0.05], [b0x, gy + 1.54, b0z], "#070C10", p.yaw);
      // Cold-storage crates visible inside the dark open cargo bay
      const [b1x, , b1z] = this.wp(p, -3.12, 0, -0.42);
      this.addPaintedBox(bayParts, [0.64, 0.42, 0.07], [b1x, gy + 1.12, b1z], "#D5E4E7", p.yaw);
      this.addPaintedBox(bayParts, [0.68, 0.08, 0.08], [b1x, gy + 1.37, b1z], "#0E7490", p.yaw);
      const [b2x, , b2z] = this.wp(p, -3.12, 0, 0.46);
      this.addPaintedBox(bayParts, [0.62, 0.40, 0.07], [b2x, gy + 1.14, b2z], "#CBDEE2", p.yaw);
      this.addPaintedBox(bayParts, [0.66, 0.08, 0.08], [b2x, gy + 1.38, b2z], "#0E7490", p.yaw);
      this.addPaintedBox(bayParts, [0.58, 0.36, 0.07], [b2x, gy + 1.62, b2z], "#D5E4E7", p.yaw);
      const [b3x, , b3z] = this.wp(p, -3.12, 0, 0.0);
      this.addPaintedBox(bayParts, [1.42, 0.045, 0.07], [b3x, gy + 2.27, b3z], "#8FE9F5", p.yaw);
      // Two rear doors swung open ~32 deg outward on their hinges
      const [dlx, , dlz] = this.wp(p, -3.28, 0, -1.54);
      this.addPaintedBox(bayParts, [1.0, 1.74, 0.055], [dlx, gy + 1.54, dlz], "#DCE5EA", p.yaw + 0.56);
      this.addPaintedBox(bayParts, [1.0, 0.14, 0.07], [dlx, gy + 2.26, dlz], "#2DD4BF", p.yaw + 0.56);
      const [drx, , drz] = this.wp(p, -3.28, 0, 1.54);
      this.addPaintedBox(bayParts, [1.0, 1.74, 0.055], [drx, gy + 1.54, drz], "#DCE5EA", p.yaw - 0.56);
      this.addPaintedBox(bayParts, [1.0, 0.14, 0.07], [drx, gy + 2.26, drz], "#2DD4BF", p.yaw - 0.56);
    }
    this.mergePainted("m15_t2bOpenRearBayAndDoors", bayParts, root);

    // FROSTLINK cold-chain label plane facing 3P camera
    const labelTex = this.makeDiegeticCanvas("m15_frostlinkLabelTex", 640, 256, false, (ctx, w, h) => {
      ctx.fillStyle = "#0E4C5A";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#67E8F9";
      ctx.lineWidth = 10;
      ctx.strokeRect(8, 8, w - 16, h - 16);
      ctx.textAlign = "center";
      ctx.fillStyle = "#E0FBFF";
      ctx.font = "bold 68px sans-serif";
      ctx.fillText("FROSTLINK", w / 2, 90);
      ctx.fillStyle = "#FFFFFF";
      ctx.font = "bold 44px sans-serif";
      ctx.fillText("大武漁港 · 極凍冷鏈 -18°C", w / 2, 156);
      ctx.fillStyle = "#FDE047";
      ctx.font = "bold 34px sans-serif";
      ctx.fillText("Cold Chain COD Handoff", w / 2, 214);
    });
    const [lbx, , lbz] = this.wp(p, -5.58, 0, 0.35);
    const label = MeshBuilder.CreatePlane("m15_frostlinkHandoffLabel", { width: 0.98, height: 0.40, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    label.position.set(lbx, gy + 0.98, lbz);
    const camX9 = p.x - p.fx * 8.8 + p.rx * 4.6;
    const camZ9 = p.z - p.fz * 8.8 + p.rz * 4.6;
    label.rotation.y = Math.atan2(-(camX9 - lbx), -(camZ9 - lbz));
    label.material = this.makeUnlitScreenMat("m15_frostlinkLabelMat", labelTex, 1.28);
    label.parent = root;
    label.isPickable = false;

    // Cyan FROSTLINK reef LED accents on crate lids
    const ledParts: Mesh[] = [];
    crates.forEach((c) => {
      const [x, , z] = this.wp(p, c.fwd, (c.yOff ?? 0) + 0.29, c.right);
      this.addPaintedBox(ledParts, [0.42, 0.03, 0.05], [x, gy + (c.yOff ?? 0) + 0.29, z], "#34D399", p.yaw + c.yaw);
    });
    const leds = this.mergePainted("m15_frostlinkCrateLeds", ledParts, root);
    if (leds) {
      const lm = new StandardMaterial("m15_frostlinkLedMat", this.scene);
      lm.diffuseColor = new Color3(0, 0, 0);
      lm.emissiveColor = new Color3(0.3, 1.55, 1.85);
      lm.disableLighting = true;
      this.stageOwnedMaterials.push(lm);
      leds.material = lm;
      leds.receiveShadows = false;
    }

    // Harbor scooters (thin-instanced 125cc) + one harbor sedan around Dawu pier
    const harborSpecs: readonly { kind: TrafficAgentKind; fwd: number; right: number; yawOff: number; tint: readonly [number, number, number] }[] = [
      { kind: AGENT_KIND_SCOOTER_125CC, fwd: 1.2, right: 4.4, yawOff: 0.5, tint: [0.86, 0.88, 0.92] },
      { kind: AGENT_KIND_SCOOTER_125CC, fwd: 3.0, right: 4.8, yawOff: 0.4, tint: [0.62, 0.13, 0.18] },
      { kind: AGENT_KIND_SCOOTER_125CC, fwd: 8.6, right: 6.2, yawOff: 0.9, tint: [0.24, 0.27, 0.31] },
      { kind: AGENT_KIND_SCOOTER_125CC, fwd: 11.8, right: 6.8, yawOff: 1.25, tint: [0.50, 0.14, 0.20] },
      { kind: AGENT_KIND_SCOOTER_125CC, fwd: 14.6, right: 5.6, yawOff: -0.35, tint: [0.16, 0.30, 0.48] },
      { kind: AGENT_KIND_SEDAN, fwd: 16.5, right: 3.4, yawOff: 0.15, tint: [0.74, 0.77, 0.81] },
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
