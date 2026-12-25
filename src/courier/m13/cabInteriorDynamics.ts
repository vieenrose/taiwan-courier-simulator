// FILE: src/courier/m13/cabInteriorDynamics.ts
/**
 * Taiwan Courier Simulator (台灣宅配模擬器) — Milestone 13 (v2.3-dev)
 * Module 5: Hero 1P Cab Secondary-Motion Kinematics (平安符 Charm Pendulum, Stalks & Mirror Frustums)
 * Pure TypeScript — Zero engine, DOM, or Node.js dependencies.
 */

import { type CabMirrorTargetId } from './aaRenderPipelineConfig.js';
import { HERO_CAB_CONTRACT, HERO_CAB_PIVOT_TABLE, type Vec3Tuple } from './m13AssetContracts.js';

export const CHARM_FIXED_SUBSTEP_S = 1 / 240;
export const CHARM_MAX_SUBSTEPS_PER_TICK = 32;
export const CHARM_MAX_ANGLE_RAD = 0.72;
export const CHARM_MAX_ANGULAR_VEL_RAD_S = 11.0;
export const CHARM_MAX_ENERGY_JOULES = 0.42;

const GRAVITY_MPS2 = 9.80665;
const MAX_INPUT_G = 4.5;
const MAX_BUMP_IMPULSE_MPS = 2.5;

export interface CharmPendulumParams {
  readonly cordLengthM: number;
  readonly charmMassKg: number;
  readonly torsionalSpringK: number;
  readonly viscousDampingC: number;
  readonly bumpToPitchCoupling: number;
  readonly bumpToRollCoupling: number;
}

export const DEFAULT_CHARM_PENDULUM_PARAMS: CharmPendulumParams = Object.freeze({
  cordLengthM: 0.125,
  charmMassKg: 0.028,
  torsionalSpringK: 4.5,
  viscousDampingC: 3.1,
  bumpToPitchCoupling: 0.36,
  bumpToRollCoupling: 0.22,
});

export interface CharmPendulumState {
  readonly pitchRad: number;
  readonly rollRad: number;
  readonly pitchVelRadS: number;
  readonly rollVelRadS: number;
  readonly accumulatorS: number;
  readonly mechanicalEnergyJ: number;
  readonly substepsExecuted: number;
}

export interface CharmExcitationInput {
  readonly dtSeconds: number;
  readonly longitudinalG: number;
  readonly lateralG: number;
  readonly verticalBumpImpulseMps?: number;
}

function sanitizeFinite(value: number | undefined, fallback = 0): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  return value;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return value < min ? min : value > max ? max : value;
}

export function createInitialCharmPendulumState(): CharmPendulumState {
  return Object.freeze({
    pitchRad: 0,
    rollRad: 0,
    pitchVelRadS: 0,
    rollVelRadS: 0,
    accumulatorS: 0,
    mechanicalEnergyJ: 0,
    substepsExecuted: 0,
  });
}

function computeMechanicalEnergyJ(
  pitchRad: number,
  rollRad: number,
  pitchVel: number,
  rollVel: number,
  params: CharmPendulumParams,
): number {
  const L = Math.max(0.04, params.cordLengthM);
  const m = Math.max(0.005, params.charmMassKg);
  const inertia = m * L * L;
  const kinetic = 0.5 * inertia * (pitchVel * pitchVel + rollVel * rollVel);
  const gravPotential =
    m * GRAVITY_MPS2 * L * ((1 - Math.cos(pitchRad)) + (1 - Math.cos(rollRad)));
  const springPotential =
    0.5 * inertia * params.torsionalSpringK * (pitchRad * pitchRad + rollRad * rollRad);
  return kinetic + gravPotential + springPotential;
}

export function stepCharmPendulum(
  prevState: CharmPendulumState,
  input: CharmExcitationInput,
  params: CharmPendulumParams = DEFAULT_CHARM_PENDULUM_PARAMS,
): CharmPendulumState {
  let pitch = clamp(
    sanitizeFinite(prevState.pitchRad, 0),
    -CHARM_MAX_ANGLE_RAD,
    CHARM_MAX_ANGLE_RAD,
  );
  let roll = clamp(
    sanitizeFinite(prevState.rollRad, 0),
    -CHARM_MAX_ANGLE_RAD,
    CHARM_MAX_ANGLE_RAD,
  );
  let pitchVel = clamp(
    sanitizeFinite(prevState.pitchVelRadS, 0),
    -CHARM_MAX_ANGULAR_VEL_RAD_S,
    CHARM_MAX_ANGULAR_VEL_RAD_S,
  );
  let rollVel = clamp(
    sanitizeFinite(prevState.rollVelRadS, 0),
    -CHARM_MAX_ANGULAR_VEL_RAD_S,
    CHARM_MAX_ANGULAR_VEL_RAD_S,
  );
  let accum = clamp(sanitizeFinite(prevState.accumulatorS, 0), 0, CHARM_FIXED_SUBSTEP_S);

  const rawDt = sanitizeFinite(input.dtSeconds, 0);
  if (rawDt <= 0) {
    const energy0 = Math.min(
      CHARM_MAX_ENERGY_JOULES,
      computeMechanicalEnergyJ(pitch, roll, pitchVel, rollVel, params),
    );
    return Object.freeze({
      pitchRad: pitch,
      rollRad: roll,
      pitchVelRadS: pitchVel,
      rollVelRadS: rollVel,
      accumulatorS: accum,
      mechanicalEnergyJ: energy0,
      substepsExecuted: 0,
    });
  }

  const maxStepWindowS = CHARM_FIXED_SUBSTEP_S * CHARM_MAX_SUBSTEPS_PER_TICK;
  const clampedDt = Math.min(rawDt, maxStepWindowS);

  const longG = clamp(sanitizeFinite(input.longitudinalG, 0), -MAX_INPUT_G, MAX_INPUT_G);
  const latG = clamp(sanitizeFinite(input.lateralG, 0), -MAX_INPUT_G, MAX_INPUT_G);
  const bumpImpulse = clamp(
    sanitizeFinite(input.verticalBumpImpulseMps, 0),
    -MAX_BUMP_IMPULSE_MPS,
    MAX_BUMP_IMPULSE_MPS,
  );

  const L = Math.max(0.04, sanitizeFinite(params.cordLengthM, 0.125));
  const m = Math.max(0.005, sanitizeFinite(params.charmMassKg, 0.028));
  const omegaSq = GRAVITY_MPS2 / L;
  const kSpring = Math.max(0, sanitizeFinite(params.torsionalSpringK, 4.5));
  const cDamp = Math.max(0.2, sanitizeFinite(params.viscousDampingC, 3.1));

  if (bumpImpulse !== 0) {
    pitchVel = clamp(
      pitchVel + (bumpImpulse / L) * params.bumpToPitchCoupling * 0.15,
      -CHARM_MAX_ANGULAR_VEL_RAD_S,
      CHARM_MAX_ANGULAR_VEL_RAD_S,
    );
    rollVel = clamp(
      rollVel + (bumpImpulse / L) * params.bumpToRollCoupling * 0.12,
      -CHARM_MAX_ANGULAR_VEL_RAD_S,
      CHARM_MAX_ANGULAR_VEL_RAD_S,
    );
  }

  accum += clampedDt;
  let substeps = 0;

  while (accum >= CHARM_FIXED_SUBSTEP_S && substeps < CHARM_MAX_SUBSTEPS_PER_TICK) {
    const h = CHARM_FIXED_SUBSTEP_S;
    accum -= h;
    substeps++;

    const drivePitchAcc = ((longG * GRAVITY_MPS2) / L) * Math.cos(pitch);
    const driveRollAcc = ((latG * GRAVITY_MPS2) / L) * Math.cos(roll);

    const pitchAcc =
      -omegaSq * Math.sin(pitch) - kSpring * pitch - cDamp * pitchVel + drivePitchAcc;
    const rollAcc =
      -omegaSq * Math.sin(roll) - kSpring * roll - cDamp * rollVel + driveRollAcc;

    pitchVel = clamp(
      pitchVel + pitchAcc * h,
      -CHARM_MAX_ANGULAR_VEL_RAD_S,
      CHARM_MAX_ANGULAR_VEL_RAD_S,
    );
    rollVel = clamp(
      rollVel + rollAcc * h,
      -CHARM_MAX_ANGULAR_VEL_RAD_S,
      CHARM_MAX_ANGULAR_VEL_RAD_S,
    );

    pitch += pitchVel * h;
    roll += rollVel * h;

    if (pitch > CHARM_MAX_ANGLE_RAD) {
      pitch = CHARM_MAX_ANGLE_RAD;
      if (pitchVel > 0) {
        pitchVel = -pitchVel * 0.2;
      }
    } else if (pitch < -CHARM_MAX_ANGLE_RAD) {
      pitch = -CHARM_MAX_ANGLE_RAD;
      if (pitchVel < 0) {
        pitchVel = -pitchVel * 0.2;
      }
    }

    if (roll > CHARM_MAX_ANGLE_RAD) {
      roll = CHARM_MAX_ANGLE_RAD;
      if (rollVel > 0) {
        rollVel = -rollVel * 0.2;
      }
    } else if (roll < -CHARM_MAX_ANGLE_RAD) {
      roll = -CHARM_MAX_ANGLE_RAD;
      if (rollVel < 0) {
        rollVel = -rollVel * 0.2;
      }
    }

    const rawEnergy = computeMechanicalEnergyJ(pitch, roll, pitchVel, rollVel, params);
    if (rawEnergy > CHARM_MAX_ENERGY_JOULES) {
      const inertia = m * L * L;
      const pot =
        m * GRAVITY_MPS2 * L * ((1 - Math.cos(pitch)) + (1 - Math.cos(roll))) +
        0.5 * inertia * kSpring * (pitch * pitch + roll * roll);
      const allowedKinetic = Math.max(0, CHARM_MAX_ENERGY_JOULES - pot);
      const currentKinetic = 0.5 * inertia * (pitchVel * pitchVel + rollVel * rollVel);
      if (currentKinetic > 1e-12) {
        const velScale = Math.sqrt(allowedKinetic / currentKinetic);
        pitchVel *= velScale;
        rollVel *= velScale;
      } else {
        const angleScale = Math.sqrt(CHARM_MAX_ENERGY_JOULES / Math.max(1e-9, rawEnergy));
        pitch *= angleScale;
        roll *= angleScale;
      }
    }
  }

  if (accum > CHARM_FIXED_SUBSTEP_S) {
    accum = 0;
  }

  const finalEnergy = Math.min(
    CHARM_MAX_ENERGY_JOULES,
    computeMechanicalEnergyJ(pitch, roll, pitchVel, rollVel, params),
  );

  return Object.freeze({
    pitchRad: Number.isFinite(pitch) ? pitch : 0,
    rollRad: Number.isFinite(roll) ? roll : 0,
    pitchVelRadS: Number.isFinite(pitchVel) ? pitchVel : 0,
    rollVelRadS: Number.isFinite(rollVel) ? rollVel : 0,
    accumulatorS: Number.isFinite(accum) ? accum : 0,
    mechanicalEnergyJ: Number.isFinite(finalEnergy) ? finalEnergy : 0,
    substepsExecuted: substeps,
  });
}

export type TurnStalkDetent =
  | 'left_full'
  | 'left_lane_tap'
  | 'neutral'
  | 'right_lane_tap'
  | 'right_full';
export type WiperStalkDetent = 'mist' | 'off' | 'intermittent' | 'low' | 'high';
export type ExhaustBrakeDetent = 'off' | 'stage1_exhaust' | 'stage2_retarder';
export type IgnitionKeyPosition = 'lock' | 'acc' | 'on' | 'start';

export interface CabControlsInput {
  readonly turnStalk: TurnStalkDetent;
  readonly highBeamFlashPull?: boolean;
  readonly wiperStalk: WiperStalkDetent;
  readonly washerSprayPull?: boolean;
  readonly exhaustBrakeStalk: ExhaustBrakeDetent;
  readonly ignitionKey: IgnitionKeyPosition;
  readonly hazardActive: boolean;
  readonly acFanStep: 0 | 1 | 2 | 3 | 4;
  readonly acTempNormalized: number;
  readonly steeringWheelDeg?: number;
  readonly throttleNormalized?: number;
  readonly brakeNormalized?: number;
  readonly clutchNormalized?: number;
}

export interface StalkEulerPose {
  readonly pivotName: 'sw_stalk_turn' | 'sw_stalk_wiper' | 'sw_stalk_exhaust';
  readonly primaryAngleDeg: number;
  readonly primaryAngleRad: number;
  readonly pullAngleDeg: number;
  readonly pullAngleRad: number;
}

export interface CabControlsPose {
  readonly sw_stalk_turn: StalkEulerPose;
  readonly sw_stalk_wiper: StalkEulerPose;
  readonly sw_stalk_exhaust: StalkEulerPose;
  readonly ignitionRotaryDeg: number;
  readonly hazardSwitchTravelM: number;
  readonly acFanRotaryDeg: number;
  readonly acTempRotaryDeg: number;
  readonly steeringWheelDeg: number;
  readonly pedalAccelDeg: number;
  readonly pedalBrakeDeg: number;
  readonly pedalClutchDeg: number;
}

const DEG_TO_RAD = Math.PI / 180;

export function solveCabControlsPose(input: CabControlsInput): CabControlsPose {
  let turnDeg = 0;
  switch (input.turnStalk) {
    case 'left_full':
      turnDeg = -24;
      break;
    case 'left_lane_tap':
      turnDeg = -11;
      break;
    case 'neutral':
      turnDeg = 0;
      break;
    case 'right_lane_tap':
      turnDeg = 11;
      break;
    case 'right_full':
      turnDeg = 24;
      break;
  }
  const turnPullDeg = input.highBeamFlashPull ? 10 : 0;

  let wiperDeg = 0;
  switch (input.wiperStalk) {
    case 'mist':
      wiperDeg = -12;
      break;
    case 'off':
      wiperDeg = 0;
      break;
    case 'intermittent':
      wiperDeg = 12;
      break;
    case 'low':
      wiperDeg = 24;
      break;
    case 'high':
      wiperDeg = 35;
      break;
  }
  const wiperPullDeg = input.washerSprayPull ? 9 : 0;

  let exhaustDeg = 0;
  switch (input.exhaustBrakeStalk) {
    case 'off':
      exhaustDeg = 0;
      break;
    case 'stage1_exhaust':
      exhaustDeg = 16;
      break;
    case 'stage2_retarder':
      exhaustDeg = 30;
      break;
  }

  let ignitionRotaryDeg = 0;
  switch (input.ignitionKey) {
    case 'lock':
      ignitionRotaryDeg = 0;
      break;
    case 'acc':
      ignitionRotaryDeg = 30;
      break;
    case 'on':
      ignitionRotaryDeg = 60;
      break;
    case 'start':
      ignitionRotaryDeg = 88;
      break;
  }

  const fanStep = clamp(sanitizeFinite(input.acFanStep, 0), 0, 4);
  const acFanRotaryDeg = -60 + fanStep * 30;
  const tempNorm = clamp(sanitizeFinite(input.acTempNormalized, 0.15), 0, 1);
  const acTempRotaryDeg = -110 + tempNorm * 220;

  const steeringWheelDeg = clamp(sanitizeFinite(input.steeringWheelDeg, 0), -540, 540);
  const pedalAccelDeg = clamp(sanitizeFinite(input.throttleNormalized, 0), 0, 1) * 26;
  const pedalBrakeDeg = clamp(sanitizeFinite(input.brakeNormalized, 0), 0, 1) * 22;
  const pedalClutchDeg = clamp(sanitizeFinite(input.clutchNormalized, 0), 0, 1) * 28;

  return Object.freeze({
    sw_stalk_turn: Object.freeze({
      pivotName: 'sw_stalk_turn',
      primaryAngleDeg: turnDeg,
      primaryAngleRad: turnDeg * DEG_TO_RAD,
      pullAngleDeg: turnPullDeg,
      pullAngleRad: turnPullDeg * DEG_TO_RAD,
    }),
    sw_stalk_wiper: Object.freeze({
      pivotName: 'sw_stalk_wiper',
      primaryAngleDeg: wiperDeg,
      primaryAngleRad: wiperDeg * DEG_TO_RAD,
      pullAngleDeg: wiperPullDeg,
      pullAngleRad: wiperPullDeg * DEG_TO_RAD,
    }),
    sw_stalk_exhaust: Object.freeze({
      pivotName: 'sw_stalk_exhaust',
      primaryAngleDeg: exhaustDeg,
      primaryAngleRad: exhaustDeg * DEG_TO_RAD,
      pullAngleDeg: 0,
      pullAngleRad: 0,
    }),
    ignitionRotaryDeg,
    hazardSwitchTravelM: input.hazardActive ? 0.0038 : 0,
    acFanRotaryDeg,
    acTempRotaryDeg,
    steeringWheelDeg,
    pedalAccelDeg,
    pedalBrakeDeg,
    pedalClutchDeg,
  });
}

export interface MirrorAngleAdjustmentDeg {
  readonly yawDeg?: number;
  readonly pitchDeg?: number;
}

export type CabMirrorAdjustments = Readonly<
  Partial<Record<CabMirrorTargetId, MirrorAngleAdjustmentDeg>>
>;

export interface MirrorCameraFrustum {
  readonly mirrorId: CabMirrorTargetId;
  readonly cameraOriginLocalM: Vec3Tuple;
  readonly aimDirectionLocal: Vec3Tuple;
  readonly lookAtTargetLocalM: Vec3Tuple;
  readonly mirrorNormalLocal: Vec3Tuple;
  readonly verticalFovDeg: number;
  readonly aspectRatio: number;
  readonly nearClipM: number;
  readonly farClipM: number;
}

function normalizeVec3(x: number, y: number, z: number): Vec3Tuple {
  const len = Math.hypot(x, y, z);
  if (!Number.isFinite(len) || len < 1e-8) {
    return Object.freeze([0, 0, -1]);
  }
  return Object.freeze([x / len, y / len, z / len]);
}

function computeMirrorNormal(
  baseYawDeg: number,
  basePitchDeg: number,
  adj?: MirrorAngleAdjustmentDeg,
): Vec3Tuple {
  const yawRad =
    (baseYawDeg + clamp(sanitizeFinite(adj?.yawDeg, 0), -18, 18)) * DEG_TO_RAD;
  const pitchRad =
    (basePitchDeg + clamp(sanitizeFinite(adj?.pitchDeg, 0), -18, 18)) * DEG_TO_RAD;

  const cp = Math.cos(pitchRad);
  const sp = Math.sin(pitchRad);
  const nx = Math.sin(yawRad) * cp;
  const ny = sp;
  const nz = -Math.cos(yawRad) * cp;
  return normalizeVec3(nx, ny, nz);
}

function reflectIncidentAcrossNormal(incident: Vec3Tuple, normal: Vec3Tuple): Vec3Tuple {
  const dotIN =
    incident[0] * normal[0] + incident[1] * normal[1] + incident[2] * normal[2];
  const rx = incident[0] - 2 * dotIN * normal[0];
  const ry = incident[1] - 2 * dotIN * normal[1];
  const rz = incident[2] - 2 * dotIN * normal[2];
  return normalizeVec3(rx, ry, rz);
}

export function computeCabMirrorCameraFrustums(
  driverEyeLocalM: Vec3Tuple = HERO_CAB_CONTRACT.driverEyeDefaultLocalM,
  adjustments?: CabMirrorAdjustments,
): Readonly<Record<CabMirrorTargetId, MirrorCameraFrustum>> {
  const defaultEye = HERO_CAB_CONTRACT.driverEyeDefaultLocalM;
  const eyeX = sanitizeFinite(driverEyeLocalM[0], defaultEye[0]);
  const eyeY = sanitizeFinite(driverEyeLocalM[1], defaultEye[1]);
  const eyeZ = sanitizeFinite(driverEyeLocalM[2], defaultEye[2]);

  const specs: readonly {
    id: CabMirrorTargetId;
    baseYawDeg: number;
    basePitchDeg: number;
    vFovDeg: number;
    farClipM: number;
  }[] = [
    { id: 'mirror_L', baseYawDeg: 24.5, basePitchDeg: -2.0, vFovDeg: 23.0, farClipM: 220 },
    { id: 'mirror_R', baseYawDeg: -36.5, basePitchDeg: -2.5, vFovDeg: 24.0, farClipM: 220 },
    {
      id: 'mirror_curb_convex',
      baseYawDeg: -33.0,
      basePitchDeg: -26.0,
      vFovDeg: 54.0,
      farClipM: 65,
    },
  ];

  const aspectRatio = 512 / 384;
  const result = {} as Record<CabMirrorTargetId, MirrorCameraFrustum>;

  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    if (spec === undefined) {
      continue;
    }
    const pivotOrigin = HERO_CAB_PIVOT_TABLE[spec.id].localOriginM;
    const normal = computeMirrorNormal(
      spec.baseYawDeg,
      spec.basePitchDeg,
      adjustments?.[spec.id],
    );

    const incident = normalizeVec3(
      pivotOrigin[0] - eyeX,
      pivotOrigin[1] - eyeY,
      pivotOrigin[2] - eyeZ,
    );
    const aim = reflectIncidentAcrossNormal(incident, normal);
    const lookDist = 15.0;
    const lookAtTargetLocalM: Vec3Tuple = Object.freeze([
      pivotOrigin[0] + aim[0] * lookDist,
      pivotOrigin[1] + aim[1] * lookDist,
      pivotOrigin[2] + aim[2] * lookDist,
    ]);

    result[spec.id] = Object.freeze({
      mirrorId: spec.id,
      cameraOriginLocalM: pivotOrigin,
      aimDirectionLocal: aim,
      lookAtTargetLocalM,
      mirrorNormalLocal: normal,
      verticalFovDeg: spec.vFovDeg,
      aspectRatio,
      nearClipM: 0.25,
      farClipM: spec.farClipM,
    });
  }

  return Object.freeze(result);
}
