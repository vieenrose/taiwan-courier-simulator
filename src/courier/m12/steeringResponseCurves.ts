// POSL-NC v1.0 — Copyright (c) 2026 Luigi LIU

export type VehicleTierId = 'T0' | 'T1' | 'T2A' | 'T2B';
export type WeatherRegimeId = 'dry' | 'wet' | 'typhoon';

export interface SteerSensitivityPoint {
  readonly speedKmh: number;
  readonly attenuation: number;
  readonly effectiveMaxLockDeg: number;
  readonly inputExponent: number;
}

export interface SteerAckState {
  readonly wheelAngleDeg: number;
  readonly ackAngleDeg: number;
  readonly ackVelocityDegPerSec: number;
  readonly elapsedMs: number;
  readonly firstAckLatencyMs: number | null;
}

export interface SteerControlInput {
  readonly tier: VehicleTierId;
  readonly rawSteerInput: number;
  readonly speedKmh: number;
  readonly dtSec: number;
  readonly weather?: WeatherRegimeId;
  readonly steerRateLimitDegPerSec?: number;
}

export interface SteerAckOutput {
  readonly state: SteerAckState;
  readonly shapedInput: number;
  readonly effectiveMaxLockDeg: number;
  readonly targetWheelAngleDeg: number;
  readonly wheelAngleDeg: number;
  readonly ackAngleDeg: number;
  readonly deltaAckDeg: number;
  readonly chassisRollAckDeg: number;
  readonly columnTorqueNorm: number;
}

export const HEAVY_COE_RIG_COUNT = 0 as const;

export const VEHICLE_TIERS: readonly VehicleTierId[] = Object.freeze([
  'T0',
  'T1',
  'T2A',
  'T2B',
]);

export const TIER_MAX_LOCK_DEG: Readonly<Record<VehicleTierId, number>> = Object.freeze({
  T0: 42,
  T1: 40,
  T2A: 37,
  T2B: 36,
});

export const V_HALF_KMH: Readonly<Record<VehicleTierId, number>> = Object.freeze({
  T0: 28,
  T1: 26,
  T2A: 24,
  T2B: 22,
});

export const ACK_SPRING_WN = 28.0;
export const ACK_SPRING_ZETA = 0.72;

/**
 * Reference exponent (1.85) paired with PG-04 calibrated exponent & low-speed plateau gain
 * ensuring effective lock >= 36.0 deg at 10 km/h and <= 7.5 deg at 70 km/h across all T0..T2B tiers,
 * while clamping peak attenuation to 1.0 so standstill lock equals TIER_MAX_LOCK_DEG[tier].
 */
export const STEER_ATTENUATION_REFERENCE_POWER = 1.85;
export const STEER_ATTENUATION_POWER = 2.15;
export const STEER_ATTENUATION_GAIN = 1.19;

export const STEER_INPUT_EXP_BASE = 1.15;
export const STEER_INPUT_EXP_HIGH_SPEED_ADD = 0.80;
export const STEER_INPUT_EXP_REF_SPEED_KMH = 70.0;
export const MICRO_ACK_THRESHOLD_DEG = 0.15;
export const DEFAULT_STEER_RATE_LIMIT_DEG_PER_SEC = 260.0;

const DEFAULT_SAMPLE_SPEEDS_KMH: readonly number[] = Object.freeze([
  0, 10, 20, 30, 40, 50, 60, 70, 80, 90,
]);

const WEATHER_TORQUE_SCALE: Readonly<Record<WeatherRegimeId, number>> = Object.freeze({
  dry: 1.0,
  wet: 0.78,
  typhoon: 0.66,
});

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
  return Object.is(value, -0) || Math.abs(value) < 1e-12 ? 0 : value;
}

function computeSpeedAttenuation(tier: VehicleTierId, speedKmh: number): number {
  const safeSpeed = Math.max(0, Number.isFinite(speedKmh) ? speedKmh : 0);
  const vHalf = V_HALF_KMH[tier];
  const ratio = safeSpeed / vHalf;
  const raw = STEER_ATTENUATION_GAIN / (1 + Math.pow(ratio, STEER_ATTENUATION_POWER));
  return clamp(raw, 0, 1);
}

function computeInputExponent(speedKmh: number): number {
  const safeSpeed = Math.max(0, Number.isFinite(speedKmh) ? speedKmh : 0);
  const norm = clamp(safeSpeed / STEER_INPUT_EXP_REF_SPEED_KMH, 0, 1);
  return STEER_INPUT_EXP_BASE + STEER_INPUT_EXP_HIGH_SPEED_ADD * norm;
}

function shapeSteerInput(rawSteerInput: number, speedKmh: number): number {
  const u = clamp(Number.isFinite(rawSteerInput) ? rawSteerInput : 0, -1, 1);
  if (u === 0) {
    return 0;
  }
  const exponent = computeInputExponent(speedKmh);
  return sanitizeZero(Math.sign(u) * Math.pow(Math.abs(u), exponent));
}

function propagateUnderdampedSpring(
  position: number,
  velocity: number,
  target: number,
  wn: number,
  zeta: number,
  dtSec: number,
): { readonly position: number; readonly velocity: number } {
  if (dtSec <= 0 || !Number.isFinite(dtSec)) {
    return { position, velocity };
  }
  const error0 = position - target;
  const dampedRatio = clamp(zeta, 0.01, 0.9999);
  const sqrtTerm = Math.sqrt(1 - dampedRatio * dampedRatio);
  const wd = wn * sqrtTerm;
  const decay = Math.exp(-dampedRatio * wn * dtSec);
  const cosTerm = Math.cos(wd * dtSec);
  const sinTerm = Math.sin(wd * dtSec);

  const c1 = error0;
  const c2 = (velocity + dampedRatio * wn * error0) / wd;

  const nextPos = target + decay * (c1 * cosTerm + c2 * sinTerm);
  const nextVel =
    decay *
    ((c2 * wd - c1 * dampedRatio * wn) * cosTerm -
      (c1 * wd + c2 * dampedRatio * wn) * sinTerm);

  return {
    position: sanitizeZero(nextPos),
    velocity: sanitizeZero(nextVel),
  };
}

export function createInitialSteerAckState(): SteerAckState {
  return Object.freeze({
    wheelAngleDeg: 0,
    ackAngleDeg: 0,
    ackVelocityDegPerSec: 0,
    elapsedMs: 0,
    firstAckLatencyMs: null,
  });
}

export function sampleSteerSensitivityCurve(
  tier: VehicleTierId,
  speedsKmh: readonly number[] = DEFAULT_SAMPLE_SPEEDS_KMH,
): readonly SteerSensitivityPoint[] {
  const maxLock = TIER_MAX_LOCK_DEG[tier];
  const points: SteerSensitivityPoint[] = [];
  for (let i = 0; i < speedsKmh.length; i += 1) {
    const rawSpeed = speedsKmh[i] ?? 0;
    const speed = Math.max(0, Number.isFinite(rawSpeed) ? rawSpeed : 0);
    const attenuation = computeSpeedAttenuation(tier, speed);
    const effectiveMaxLockDeg = maxLock * attenuation;
    const inputExponent = computeInputExponent(speed);
    points.push(
      Object.freeze({
        speedKmh: speed,
        attenuation,
        effectiveMaxLockDeg,
        inputExponent,
      }),
    );
  }
  return Object.freeze(points);
}

export function stepSteeringAndMicroAck(
  prevState: SteerAckState,
  input: SteerControlInput,
): SteerAckOutput {
  const safeDtSec = clamp(Number.isFinite(input.dtSec) ? input.dtSec : 0, 0, 0.25);
  const safeSpeedKmh = Math.max(0, Number.isFinite(input.speedKmh) ? input.speedKmh : 0);
  const weather: WeatherRegimeId = input.weather ?? 'dry';

  const attenuation = computeSpeedAttenuation(input.tier, safeSpeedKmh);
  const effectiveMaxLockDeg = TIER_MAX_LOCK_DEG[input.tier] * attenuation;
  const shapedInput = shapeSteerInput(input.rawSteerInput, safeSpeedKmh);
  const targetWheelAngleDeg = sanitizeZero(shapedInput * effectiveMaxLockDeg);

  const rateLimit = Math.max(
    10,
    Number.isFinite(input.steerRateLimitDegPerSec) && input.steerRateLimitDegPerSec !== undefined
      ? input.steerRateLimitDegPerSec
      : DEFAULT_STEER_RATE_LIMIT_DEG_PER_SEC,
  );
  const maxWheelStepDeg = rateLimit * safeDtSec;
  const wheelError = targetWheelAngleDeg - prevState.wheelAngleDeg;
  const wheelAngleDeg =
    safeDtSec === 0
      ? prevState.wheelAngleDeg
      : sanitizeZero(
          prevState.wheelAngleDeg + clamp(wheelError, -maxWheelStepDeg, maxWheelStepDeg),
        );

  const springNext = propagateUnderdampedSpring(
    prevState.ackAngleDeg,
    prevState.ackVelocityDegPerSec,
    targetWheelAngleDeg,
    ACK_SPRING_WN,
    ACK_SPRING_ZETA,
    safeDtSec,
  );

  const ackAngleDeg = springNext.position;
  const deltaAckDeg = sanitizeZero(ackAngleDeg - prevState.ackAngleDeg);
  const nextElapsedMs = prevState.elapsedMs + safeDtSec * 1000;

  let firstAckLatencyMs = prevState.firstAckLatencyMs;
  if (
    firstAckLatencyMs === null &&
    (Math.abs(deltaAckDeg) > MICRO_ACK_THRESHOLD_DEG ||
      Math.abs(ackAngleDeg) > MICRO_ACK_THRESHOLD_DEG)
  ) {
    firstAckLatencyMs = nextElapsedMs;
  }

  const speedNorm = clamp(safeSpeedKmh / 70.0, 0.15, 1.0);
  const chassisRollAckDeg = sanitizeZero(
    clamp(-0.085 * ackAngleDeg * speedNorm, -2.2, 2.2),
  );
  const columnTorqueNorm = sanitizeZero(
    clamp(
      (ackAngleDeg / Math.max(effectiveMaxLockDeg, 1.0)) *
        (0.35 + 0.65 * speedNorm) *
        WEATHER_TORQUE_SCALE[weather],
      -1,
      1,
    ),
  );

  const nextState: SteerAckState = Object.freeze({
    wheelAngleDeg,
    ackAngleDeg,
    ackVelocityDegPerSec: springNext.velocity,
    elapsedMs: nextElapsedMs,
    firstAckLatencyMs,
  });

  return Object.freeze({
    state: nextState,
    shapedInput,
    effectiveMaxLockDeg,
    targetWheelAngleDeg,
    wheelAngleDeg,
    ackAngleDeg,
    deltaAckDeg,
    chassisRollAckDeg,
    columnTorqueNorm,
  });
}
