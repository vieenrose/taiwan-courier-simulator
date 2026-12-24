// POSL-NC v1.0 — Copyright (c) 2026 Luigi LIU

import type { VehicleTierId, WeatherRegimeId } from './steeringResponseCurves.ts';
import type { Vec3 } from './glancingCollisionSolver.ts';

export interface MassAndGripInput {
  readonly tier: VehicleTierId;
  readonly payloadRatio: number;
  readonly weather: WeatherRegimeId;
  readonly windPhaseRad?: number;
  readonly seed?: number;
  readonly lateralAccelG?: number;
  readonly lateralAccelMps2?: number;
}

export interface MassAndGripProfile {
  readonly tier: VehicleTierId;
  readonly payloadRatio: number;
  readonly weather: WeatherRegimeId;
  readonly baseMassKg: number;
  readonly payloadMassKg: number;
  readonly grossMassKg: number;
  readonly comOffsetM: Vec3;
  readonly baseYawInertiaKgM2: number;
  readonly izzMultiplier: number;
  readonly yawInertiaIzzKgM2: number;
  readonly surfaceMu: number;
  readonly effectiveTireMu: number;
  readonly brakeFadeEta: number;
  readonly effectiveDecelMps2: number;
  readonly typhoonGustForceN: Vec3;
  readonly lateralAccelG: number;
  readonly cargoShiftRattle: boolean;
  readonly cargoRattleIntensity: number;
}

export const HEAVY_COE_RIG_COUNT = 0 as const;

export const BASE_MASS_KG: Readonly<Record<VehicleTierId, number>> = Object.freeze({
  T0: 215,
  T1: 1420,
  T2A: 2850,
  T2B: 3400,
});

export const MAX_PAYLOAD_KG: Readonly<Record<VehicleTierId, number>> = Object.freeze({
  T0: 45,
  T1: 1180,
  T2A: 2450,
  T2B: 3400,
});

export const SURFACE_MU: Readonly<Record<WeatherRegimeId, number>> = Object.freeze({
  dry: 0.88,
  wet: 0.58,
  typhoon: 0.49,
});

export const CARGO_RATTLE_LAT_G_THRESHOLD = 0.28;
export const BRAKE_FADE_QUAD_COEFF = 0.14;

const GRAVITY_MPS2 = 9.80665;
const TIRE_LOAD_SENSITIVITY_EXP = 0.25;
const CALIPER_THERMAL_LOAD_COEFF = 0.12;

const FULL_LOAD_COM_SHIFT_M: Readonly<Record<VehicleTierId, Vec3>> = Object.freeze({
  T0: Object.freeze({ x: 0, y: 0.14, z: -0.16 }),
  T1: Object.freeze({ x: 0, y: 0.28, z: -0.24 }),
  T2A: Object.freeze({ x: 0, y: 0.38, z: -0.32 }),
  T2B: Object.freeze({ x: 0, y: 0.44, z: -0.38 }),
});

const BASE_YAW_INERTIA_KGM2: Readonly<Record<VehicleTierId, number>> = Object.freeze({
  T0: 95,
  T1: 2450,
  T2A: 7200,
  T2B: 10800,
});

const FULL_LOAD_IZZ_MULTIPLIER: Readonly<Record<VehicleTierId, number>> = Object.freeze({
  T0: 1.24,
  T1: 1.48,
  T2A: 1.62,
  T2B: 1.72,
});

const TIER_BRAKE_HARDWARE_EFFICIENCY: Readonly<Record<VehicleTierId, number>> = Object.freeze({
  T0: 1.0,
  T1: 0.96,
  T2A: 0.91,
  T2B: 0.87,
});

const TYPHOON_PEAK_LATERAL_GUST_N: Readonly<Record<VehicleTierId, number>> = Object.freeze({
  T0: 310,
  T1: 1850,
  T2A: 3400,
  T2B: 4650,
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
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Object.is(value, -0) || Math.abs(value) < 1e-12 ? 0 : value;
}

/**
 * Deterministic SplitMix32 integer hash returning normalized [0, 1) float without external PRNG state.
 */
function seededUnitFloat(seed: number, salt: number): number {
  let h = ((seed | 0) + Math.imul(salt | 0, 0x9e3779b9)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function computeTyphoonGustForceN(
  tier: VehicleTierId,
  weather: WeatherRegimeId,
  windPhaseRad: number,
  seed: number,
): Vec3 {
  if (weather !== 'typhoon') {
    return Object.freeze({ x: 0, y: 0, z: 0 });
  }
  const safePhase = Number.isFinite(windPhaseRad) ? windPhaseRad : 0;
  const safeSeed = Number.isFinite(seed) ? Math.trunc(seed) : 0;

  const phaseOffset1 = seededUnitFloat(safeSeed, 1) * Math.PI * 2;
  const phaseOffset2 = seededUnitFloat(safeSeed, 2) * Math.PI * 2;
  const phaseOffset3 = seededUnitFloat(safeSeed, 3) * Math.PI * 2;
  const signBias = seededUnitFloat(safeSeed, 4) >= 0.5 ? 1 : -1;

  const primary = 0.55 * Math.sin(safePhase + phaseOffset1);
  const secondary = 0.30 * Math.sin(2.37 * safePhase + phaseOffset2);
  const squallBurst = 0.15 * Math.cos(4.13 * safePhase + phaseOffset3);
  const steadyBias = 0.28 * signBias;

  const normLat = clamp(steadyBias + primary + secondary + squallBurst, -1.15, 1.15);
  const peakN = TYPHOON_PEAK_LATERAL_GUST_N[tier];

  const fx = sanitizeZero(peakN * normLat);
  const fy = sanitizeZero(Math.abs(fx) * 0.06);
  const fz = sanitizeZero(-peakN * 0.18 * (0.5 + 0.5 * Math.cos(safePhase + phaseOffset2)));

  return Object.freeze({ x: fx, y: fy, z: fz });
}

export function computeMassAndGripProfile(input: MassAndGripInput): MassAndGripProfile {
  const lambda = clamp(input.payloadRatio, 0, 1);
  const baseMassKg = BASE_MASS_KG[input.tier];
  const payloadMassKg = sanitizeZero(lambda * MAX_PAYLOAD_KG[input.tier]);
  const grossMassKg = baseMassKg + payloadMassKg;

  const fullCom = FULL_LOAD_COM_SHIFT_M[input.tier];
  const comOffsetM: Vec3 = Object.freeze({
    x: sanitizeZero(fullCom.x * lambda),
    y: sanitizeZero(fullCom.y * lambda),
    z: sanitizeZero(fullCom.z * lambda),
  });

  const baseYawInertiaKgM2 = BASE_YAW_INERTIA_KGM2[input.tier];
  const izzMultiplier = 1 + lambda * (FULL_LOAD_IZZ_MULTIPLIER[input.tier] - 1);
  const yawInertiaIzzKgM2 = baseYawInertiaKgM2 * izzMultiplier;

  const surfaceMu = SURFACE_MU[input.weather];
  const loadSensitivity = Math.pow(baseMassKg / grossMassKg, TIRE_LOAD_SENSITIVITY_EXP);
  const effectiveTireMu = surfaceMu * loadSensitivity;

  const brakeFadeEta = 1 - BRAKE_FADE_QUAD_COEFF * lambda * lambda;
  const thermalLoadFactor = 1 / (1 + CALIPER_THERMAL_LOAD_COEFF * lambda);
  const hardwareEfficiency = TIER_BRAKE_HARDWARE_EFFICIENCY[input.tier];

  const effectiveDecelMps2 =
    GRAVITY_MPS2 * effectiveTireMu * brakeFadeEta * thermalLoadFactor * hardwareEfficiency;

  const typhoonGustForceN = computeTyphoonGustForceN(
    input.tier,
    input.weather,
    input.windPhaseRad ?? 0,
    input.seed ?? 202612,
  );

  const rawLatG =
    input.lateralAccelG !== undefined && Number.isFinite(input.lateralAccelG)
      ? input.lateralAccelG
      : sanitizeZero(input.lateralAccelMps2 ?? 0) / GRAVITY_MPS2;
  const lateralAccelG = sanitizeZero(rawLatG);
  const absLatG = Math.abs(lateralAccelG);

  const cargoShiftRattle = lambda > 0 && absLatG > CARGO_RATTLE_LAT_G_THRESHOLD;
  const cargoRattleIntensity = cargoShiftRattle
    ? clamp(((absLatG - CARGO_RATTLE_LAT_G_THRESHOLD) / 0.42) * (0.35 + 0.65 * lambda), 0.05, 1.0)
    : 0;

  return Object.freeze({
    tier: input.tier,
    payloadRatio: lambda,
    weather: input.weather,
    baseMassKg,
    payloadMassKg,
    grossMassKg,
    comOffsetM,
    baseYawInertiaKgM2,
    izzMultiplier,
    yawInertiaIzzKgM2,
    surfaceMu,
    effectiveTireMu,
    brakeFadeEta,
    effectiveDecelMps2,
    typhoonGustForceN,
    lateralAccelG,
    cargoShiftRattle,
    cargoRattleIntensity,
  });
}

export function estimateStoppingDistanceM(
  speedKmh: number,
  tier: VehicleTierId,
  payloadRatio: number,
  weather: WeatherRegimeId,
): number {
  const safeSpeedKmh = Math.max(0, Number.isFinite(speedKmh) ? speedKmh : 0);
  if (safeSpeedKmh === 0) {
    return 0;
  }
  const speedMps = safeSpeedKmh / 3.6;
  const profile = computeMassAndGripProfile({
    tier,
    payloadRatio,
    weather,
  });
  return (speedMps * speedMps) / (2 * profile.effectiveDecelMps2);
}
