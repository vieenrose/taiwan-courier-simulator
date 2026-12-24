// POSL-NC v1.0 — Copyright (c) 2026 Luigi LIU

export type TransmissionGearId = 'P' | 'R' | 'N' | 'D';

export interface CameraRigState {
  readonly seatHeaveM: number;
  readonly seatHeaveVelMps: number;
  readonly stabilizedHorizonPitchRad: number;
  readonly lookAheadYawDeg: number;
  readonly elapsedMs: number;
}

export interface CameraRigStepInput {
  readonly chassisPitchRad: number;
  readonly chassisVerticalAccelMps2?: number;
  readonly roadBumpDisplacementM?: number;
  readonly speedKmh: number;
  readonly yawRateRadPerSec: number;
  readonly gear?: TransmissionGearId;
  readonly isReverse?: boolean;
  readonly dtSec: number;
}

export interface CameraRigStepOutput {
  readonly state: CameraRigState;
  readonly seatHeaveOffsetM: number;
  readonly pitchCompensationRad: number;
  readonly residualHorizonPitchRad: number;
  readonly horizonJitterDeg: number;
  readonly targetLookAheadYawDeg: number;
  readonly lookAheadYawDeg: number;
  readonly isReverseMirrorGlance: boolean;
}

export const SEAT_HEAVE_WN = 14.5;
export const SEAT_HEAVE_ZETA = 0.68;
export const HORIZON_LOCK_GAIN = 0.86;
export const MAX_APEX_LOOKAHEAD_DEG = 11.5;

export const APEX_LOOKAHEAD_MIN_SPEED_KMH = 12.0;
export const APEX_LOOKAHEAD_FULL_SPEED_KMH = 38.0;
export const REVERSE_MIRROR_GLANCE_DEG = -6.5;
export const MAX_HORIZON_JITTER_DEG = 0.25;

const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;
const SEAT_MAX_STROKE_M = 0.085;
const YAW_RATE_LOOKAHEAD_GAIN = 1.65;
const LOOKAHEAD_TAU_SEC = 0.14;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  if (value < min) {
    return min;
  }
  if (value > max) {
    return max;
  }
  return value;
}

function sanitizeZero(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Object.is(value, -0) || Math.abs(value) < 1e-12 ? 0 : value;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(edge1 - edge0, 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
}

function propagateSeatHeave(
  position: number,
  velocity: number,
  target: number,
  dtSec: number,
): { readonly position: number; readonly velocity: number } {
  if (dtSec <= 0 || !Number.isFinite(dtSec)) {
    return { position, velocity };
  }
  const wn = SEAT_HEAVE_WN;
  const zeta = SEAT_HEAVE_ZETA;
  const sqrtTerm = Math.sqrt(1 - zeta * zeta);
  const wd = wn * sqrtTerm;
  const err0 = position - target;
  const decay = Math.exp(-zeta * wn * dtSec);
  const cosTerm = Math.cos(wd * dtSec);
  const sinTerm = Math.sin(wd * dtSec);

  const c1 = err0;
  const c2 = (velocity + zeta * wn * err0) / wd;

  const rawPos = target + decay * (c1 * cosTerm + c2 * sinTerm);
  const rawVel =
    decay *
    ((c2 * wd - c1 * zeta * wn) * cosTerm - (c1 * wd + c2 * zeta * wn) * sinTerm);

  const clampedPos = clamp(rawPos, -SEAT_MAX_STROKE_M, SEAT_MAX_STROKE_M);
  const clampedVel = clampedPos !== rawPos ? 0 : rawVel;

  return {
    position: sanitizeZero(clampedPos),
    velocity: sanitizeZero(clampedVel),
  };
}

export function createInitialCameraRigState(): CameraRigState {
  return Object.freeze({
    seatHeaveM: 0,
    seatHeaveVelMps: 0,
    stabilizedHorizonPitchRad: 0,
    lookAheadYawDeg: 0,
    elapsedMs: 0,
  });
}

export function stepCockpitCameraRig(
  prevState: CameraRigState,
  input: CameraRigStepInput,
): CameraRigStepOutput {
  const safeDtSec = clamp(Number.isFinite(input.dtSec) ? input.dtSec : 0, 0, 0.25);
  const chassisPitchRad = sanitizeZero(input.chassisPitchRad);
  const vertAccel = sanitizeZero(input.chassisVerticalAccelMps2 ?? 0);
  const bumpDisp = sanitizeZero(input.roadBumpDisplacementM ?? 0);
  const speedKmh = Math.max(0, Number.isFinite(input.speedKmh) ? input.speedKmh : 0);
  const yawRate = sanitizeZero(input.yawRateRadPerSec);
  const inReverse = input.isReverse === true || input.gear === 'R';

  // Target seat suspension equilibrium deflection from inertial heave + road bump excitation
  const targetSeatHeaveM = clamp(
    -vertAccel / (SEAT_HEAVE_WN * SEAT_HEAVE_WN) + bumpDisp,
    -SEAT_MAX_STROKE_M,
    SEAT_MAX_STROKE_M,
  );
  const heaveNext = propagateSeatHeave(
    prevState.seatHeaveM,
    prevState.seatHeaveVelMps,
    targetSeatHeaveM,
    safeDtSec,
  );

  // Horizon decoupling: counter-rotate camera by -0.86 * chassisPitchRad and rate-clamp residual jitter <= 0.25 deg
  const pitchCompensationRad = sanitizeZero(-HORIZON_LOCK_GAIN * chassisPitchRad);
  const unsmoothedResidualRad = sanitizeZero(chassisPitchRad + pitchCompensationRad);
  const maxStepRad = MAX_HORIZON_JITTER_DEG * DEG_TO_RAD;
  const residualDelta = clamp(
    unsmoothedResidualRad - prevState.stabilizedHorizonPitchRad,
    -maxStepRad,
    maxStepRad,
  );
  const residualHorizonPitchRad =
    safeDtSec === 0
      ? prevState.stabilizedHorizonPitchRad
      : sanitizeZero(prevState.stabilizedHorizonPitchRad + residualDelta);
  const horizonJitterDeg = sanitizeZero(
    Math.abs(residualHorizonPitchRad - prevState.stabilizedHorizonPitchRad) * RAD_TO_DEG,
  );

  // Speed-gated yaw-rate apex look-ahead vs reverse-gear left RTT mirror glance
  let targetLookAheadYawDeg: number;
  if (inReverse) {
    targetLookAheadYawDeg = REVERSE_MIRROR_GLANCE_DEG;
  } else if (speedKmh < APEX_LOOKAHEAD_MIN_SPEED_KMH) {
    targetLookAheadYawDeg = 0;
  } else {
    const speedGate = smoothstep(
      APEX_LOOKAHEAD_MIN_SPEED_KMH,
      APEX_LOOKAHEAD_FULL_SPEED_KMH,
      speedKmh,
    );
    targetLookAheadYawDeg = sanitizeZero(
      MAX_APEX_LOOKAHEAD_DEG * speedGate * Math.tanh(yawRate * YAW_RATE_LOOKAHEAD_GAIN),
    );
  }

  const blend = safeDtSec === 0 ? 0 : 1 - Math.exp(-safeDtSec / LOOKAHEAD_TAU_SEC);
  const lookAheadYawDeg = sanitizeZero(
    clamp(
      prevState.lookAheadYawDeg + (targetLookAheadYawDeg - prevState.lookAheadYawDeg) * blend,
      -MAX_APEX_LOOKAHEAD_DEG,
      MAX_APEX_LOOKAHEAD_DEG,
    ),
  );

  const nextState: CameraRigState = Object.freeze({
    seatHeaveM: heaveNext.position,
    seatHeaveVelMps: heaveNext.velocity,
    stabilizedHorizonPitchRad: residualHorizonPitchRad,
    lookAheadYawDeg,
    elapsedMs: prevState.elapsedMs + safeDtSec * 1000,
  });

  return Object.freeze({
    state: nextState,
    seatHeaveOffsetM: heaveNext.position,
    pitchCompensationRad,
    residualHorizonPitchRad,
    horizonJitterDeg,
    targetLookAheadYawDeg,
    lookAheadYawDeg,
    isReverseMirrorGlance: inReverse,
  });
}
