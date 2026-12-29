// FILE: src/courier/m18/m18HotSpringHilltownThermal.ts

export const HILLTOWN_MAX_GRADE_PCT = 16;
export const BRAKE_FADE_WARN_01 = 0.78;
export const COURTYARD_MIN_RADIUS_T2_M = 5.5;
export const COURTYARD_MIN_RADIUS_SCOOTER_M = 1.8;
export const VISOR_WIPE_DURATION_SEC = 0.5;
export const VISOR_WIPE_RATE_PER_SEC = 1.7;

export type HilltownVehicleClass = 'T0_SCOOTER_125CC' | 'T2A' | 'T2B';

export type CourtyardAccessReason =
  | 'OK'
  | 'MIRROR_REVERSE_ASSIST'
  | 'TURN_RADIUS_TOO_TIGHT'
  | 'INVALID_RADIUS';

export interface CourtyardAccessResult {
  readonly allowed: boolean;
  readonly requiresMirrorReverse: boolean;
  readonly minTurnRadiusM: number;
  readonly reason: CourtyardAccessReason;
}

export const enum ThermalMetricSlot {
  BrakeHeat01 = 0,
  VisorFog01 = 1,
  SteamDensity01 = 2,
  EffectiveGrip01 = 3,
  WipeTimerSec = 4,
  GradeFactor01 = 5,
  FadePenalty01 = 6,
  BasaltWetness01 = 7,
}

export const THERMAL_METRICS_POOL_LEN = 8;

export interface HilltownThermalState {
  brakeHeat01: number;
  visorFog01: number;
  steamDensity01: number;
  effectiveGrip01: number;
  brakeFadeWarning: boolean;
  wipeTimerSec: number;
  stepCount: number;
  readonly metricsPool: Float32Array;
}

const ACCESS_SCOOTER_OK: CourtyardAccessResult = Object.freeze({
  allowed: true,
  requiresMirrorReverse: false,
  minTurnRadiusM: COURTYARD_MIN_RADIUS_SCOOTER_M,
  reason: 'OK',
});

const ACCESS_SCOOTER_TIGHT: CourtyardAccessResult = Object.freeze({
  allowed: false,
  requiresMirrorReverse: false,
  minTurnRadiusM: COURTYARD_MIN_RADIUS_SCOOTER_M,
  reason: 'TURN_RADIUS_TOO_TIGHT',
});

const ACCESS_T2_OK: CourtyardAccessResult = Object.freeze({
  allowed: true,
  requiresMirrorReverse: false,
  minTurnRadiusM: COURTYARD_MIN_RADIUS_T2_M,
  reason: 'OK',
});

const ACCESS_T2_MIRROR_REVERSE: CourtyardAccessResult = Object.freeze({
  allowed: true,
  requiresMirrorReverse: true,
  minTurnRadiusM: COURTYARD_MIN_RADIUS_T2_M,
  reason: 'MIRROR_REVERSE_ASSIST',
});

const ACCESS_T2_TIGHT: CourtyardAccessResult = Object.freeze({
  allowed: false,
  requiresMirrorReverse: true,
  minTurnRadiusM: COURTYARD_MIN_RADIUS_T2_M,
  reason: 'TURN_RADIUS_TOO_TIGHT',
});

const ACCESS_INVALID_SCOOTER: CourtyardAccessResult = Object.freeze({
  allowed: false,
  requiresMirrorReverse: false,
  minTurnRadiusM: COURTYARD_MIN_RADIUS_SCOOTER_M,
  reason: 'INVALID_RADIUS',
});

const ACCESS_INVALID_T2: CourtyardAccessResult = Object.freeze({
  allowed: false,
  requiresMirrorReverse: false,
  minTurnRadiusM: COURTYARD_MIN_RADIUS_T2_M,
  reason: 'INVALID_RADIUS',
});

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

export function createHilltownThermalState(): HilltownThermalState {
  const metricsPool = new Float32Array(THERMAL_METRICS_POOL_LEN);
  const initialGrip = 0.88;
  metricsPool[ThermalMetricSlot.BrakeHeat01] = 0;
  metricsPool[ThermalMetricSlot.VisorFog01] = 0;
  metricsPool[ThermalMetricSlot.SteamDensity01] = 0;
  metricsPool[ThermalMetricSlot.EffectiveGrip01] = initialGrip;
  metricsPool[ThermalMetricSlot.WipeTimerSec] = 0;
  metricsPool[ThermalMetricSlot.GradeFactor01] = 0;
  metricsPool[ThermalMetricSlot.FadePenalty01] = 0;
  metricsPool[ThermalMetricSlot.BasaltWetness01] = 0.35;

  return {
    brakeHeat01: 0,
    visorFog01: 0,
    steamDensity01: 0,
    effectiveGrip01: initialGrip,
    brakeFadeWarning: false,
    wipeTimerSec: 0,
    stepCount: 0,
    metricsPool,
  };
}

export function triggerVisorWipe(state: HilltownThermalState): boolean {
  if (state.wipeTimerSec > 0) {
    return false;
  }
  state.wipeTimerSec = VISOR_WIPE_DURATION_SEC;
  state.metricsPool[ThermalMetricSlot.WipeTimerSec] = VISOR_WIPE_DURATION_SEC;
  return true;
}

export function stepHilltownThermal(
  state: HilltownThermalState,
  dtSec: number,
  gradePct: number,
  brakeInput01: number,
  speedMps: number,
  inSteamVent: boolean,
): void {
  if (!Number.isFinite(dtSec) || dtSec <= 0) {
    return;
  }

  const clampedGradePct = Number.isFinite(gradePct)
    ? clamp(gradePct, 0, HILLTOWN_MAX_GRADE_PCT)
    : 0;
  const gradeFactor = clampedGradePct / HILLTOWN_MAX_GRADE_PCT;
  const brake = Number.isFinite(brakeInput01) ? clamp01(brakeInput01) : 0;
  const speed = Number.isFinite(speedMps) && speedMps > 0 ? speedMps : 0;
  const speedNorm = Math.min(speed / 15, 1.5);
  const airflowNorm = Math.min(speedNorm, 1.0);

  const nextSteam = inSteamVent
    ? clamp01(state.steamDensity01 + 0.85 * dtSec)
    : clamp01(state.steamDensity01 - 0.45 * dtSec);

  const heatGenRate = brake * speedNorm * (0.045 + 0.14 * gradeFactor);
  const coolingRate = (0.032 + 0.025 * airflowNorm) * (inSteamVent ? 0.65 : 1.0);
  const nextBrakeHeat = clamp01(state.brakeHeat01 + (heatGenRate - coolingRate) * dtSec);

  const fogGain =
    nextSteam > 0.01 ? 0.28 * nextSteam * (1.0 - 0.15 * airflowNorm) * dtSec : 0;
  const airflowClear = !inSteamVent ? (0.04 + 0.05 * airflowNorm) * dtSec : 0;

  let wipeClear = 0;
  let nextWipeTimer = state.wipeTimerSec;
  if (nextWipeTimer > 0) {
    const activeWipeDt = dtSec < nextWipeTimer ? dtSec : nextWipeTimer;
    wipeClear = VISOR_WIPE_RATE_PER_SEC * activeWipeDt;
    nextWipeTimer = nextWipeTimer > dtSec ? nextWipeTimer - dtSec : 0;
  }

  const nextVisorFog = clamp01(state.visorFog01 + fogGain - airflowClear - wipeClear);

  const fadePenalty =
    nextBrakeHeat > BRAKE_FADE_WARN_01
      ? ((nextBrakeHeat - BRAKE_FADE_WARN_01) / (1.0 - BRAKE_FADE_WARN_01)) * 0.35
      : 0;
  const basaltWetness = clamp01(0.35 + 0.45 * gradeFactor + 0.2 * nextSteam);
  const nextGrip = clamp01(0.88 - 0.18 * gradeFactor - 0.16 * nextSteam - fadePenalty);

  state.brakeHeat01 = nextBrakeHeat;
  state.visorFog01 = nextVisorFog;
  state.steamDensity01 = nextSteam;
  state.effectiveGrip01 = nextGrip;
  state.brakeFadeWarning = nextBrakeHeat >= BRAKE_FADE_WARN_01;
  state.wipeTimerSec = nextWipeTimer;
  state.stepCount += 1;

  const pool = state.metricsPool;
  pool[ThermalMetricSlot.BrakeHeat01] = nextBrakeHeat;
  pool[ThermalMetricSlot.VisorFog01] = nextVisorFog;
  pool[ThermalMetricSlot.SteamDensity01] = nextSteam;
  pool[ThermalMetricSlot.EffectiveGrip01] = nextGrip;
  pool[ThermalMetricSlot.WipeTimerSec] = nextWipeTimer;
  pool[ThermalMetricSlot.GradeFactor01] = gradeFactor;
  pool[ThermalMetricSlot.FadePenalty01] = fadePenalty;
  pool[ThermalMetricSlot.BasaltWetness01] = basaltWetness;
}

export function evaluateCourtyardAccess(
  vehicleClass: HilltownVehicleClass,
  turnRadiusM: number,
  mirrorReverseActive: boolean,
): CourtyardAccessResult {
  const isScooter = vehicleClass === 'T0_SCOOTER_125CC';
  if (!Number.isFinite(turnRadiusM) || turnRadiusM <= 0) {
    return isScooter ? ACCESS_INVALID_SCOOTER : ACCESS_INVALID_T2;
  }

  if (isScooter) {
    return turnRadiusM >= COURTYARD_MIN_RADIUS_SCOOTER_M
      ? ACCESS_SCOOTER_OK
      : ACCESS_SCOOTER_TIGHT;
  }

  if (turnRadiusM >= COURTYARD_MIN_RADIUS_T2_M) {
    return ACCESS_T2_OK;
  }

  return mirrorReverseActive ? ACCESS_T2_MIRROR_REVERSE : ACCESS_T2_TIGHT;
}
