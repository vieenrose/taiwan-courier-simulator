// FILE: src/courier/m17/m17EastTaiwanMicroclimateFronts.ts

export const SECONDS_PER_DAY = 86400;
export const TRANSITION_WINDOW_SEC = 1800;
export const GUST_PULSE_WINDOW_SEC = 12;

export const REGIME_PACIFIC_DAWN = 0 as const;
export const REGIME_FOEHN_HEAT_SURGE = 1 as const;
export const REGIME_NE_MONSOON_SPRAY = 2 as const;
export const REGIME_NIGHT_RAIN_SQUALL = 3 as const;

export type MicroclimateRegimeIndex = 0 | 1 | 2 | 3;

export const REGIME_IDS = [
  "PACIFIC_DAWN",
  "FOEHN_HEAT_SURGE",
  "NE_MONSOON_SPRAY",
  "NIGHT_RAIN_SQUALL",
] as const;

export type MicroclimateRegimeId = (typeof REGIME_IDS)[number];

export const REGIME_LABELS_ZH = [
  "太平洋晨曦",
  "焚風熱浪",
  "東北季風鹽霧",
  "夜間強降雨陣風",
] as const;

export const PARODY_DISPATCH_BRANDS = [
  "東榮速配",
  "東榮貨運",
  "山貓宅急送",
  "太平洋快送",
  "花東急便",
  "好鄰居智取店",
] as const;

export const STAND_SIDE = 0 as const;
export const STAND_CENTER = 1 as const;
export type ScooterStandMode = 0 | 1;

export const SIDE_STAND_TIP_WIND_MPS = 16.5;
export const CENTER_STAND_TIP_WIND_MPS = 24.5;
export const FOEHN_MIN_TEMP_C = 38.0;
export const FOEHN_MAX_TEMP_C = 39.5;

export interface MicroclimateFrontState {
  clockSec: number;
  seed: number;
  dominantRegimeIndex: MicroclimateRegimeIndex;
  dominantRegime: MicroclimateRegimeId;
  readonly regimeWeights: Float32Array;
  ambientTempC: number;
  humidity01: number;
  baseWindMps: number;
  gustPulseMps: number;
  totalWindMps: number;
  rainIntensity01: number;
  saltSpray01: number;
  foehnColdChainMultiplier: number;
  sideStandTipRisk01: number;
  centerStandTipRisk01: number;
  sideStandTipped: boolean;
  centerStandTipped: boolean;
  gustPulsePhase01: number;
  accumulatedExposureSec: number;
  stepCount: number;
}

export interface ScooterStabilityResult {
  standMode: ScooterStandMode;
  effectiveThresholdMps: number;
  effectiveWindMps: number;
  tipRisk01: number;
  tipped: boolean;
}

const DAWN_START_SEC = 18000;
const FOEHN_START_SEC = 37800;
const MONSOON_START_SEC = 55800;
const SQUALL_START_SEC = 73800;

const REGIME_BASE_HUMIDITY = new Float32Array([0.72, 0.22, 0.87, 0.94]);
const REGIME_BASE_WIND_MPS = new Float32Array([4.8, 10.5, 13.8, 15.2]);
const REGIME_GUST_AMPLITUDE_MPS = new Float32Array([2.5, 6.8, 9.4, 12.6]);
const REGIME_RAIN_INTENSITY = new Float32Array([0.04, 0.0, 0.28, 0.92]);
const REGIME_SALT_SPRAY = new Float32Array([0.18, 0.05, 0.88, 0.42]);

function sanitizeFinite(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function wrapDaySeconds(clockSec: number): number {
  if (!Number.isFinite(clockSec)) return 0;
  const mod = clockSec % SECONDS_PER_DAY;
  return mod < 0 ? mod + SECONDS_PER_DAY : mod;
}

function sanitizeSeed(seed: number): number {
  if (!Number.isFinite(seed)) return 0x9e3779b9;
  return (Math.floor(seed) >>> 0) || 1;
}

function hashUnit01(windowIndex: number, salt: number, seed: number): number {
  let h = (windowIndex * 374761393) ^ (salt * 668265263) ^ (seed * 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

function computeRegimeWeights(clockWrapped: number, outWeights: Float32Array): void {
  const half = TRANSITION_WINDOW_SEC * 0.5;

  const sDawn = smoothstep(DAWN_START_SEC - half, DAWN_START_SEC + half, clockWrapped);
  const sFoehn = smoothstep(FOEHN_START_SEC - half, FOEHN_START_SEC + half, clockWrapped);
  const sMonsoon = smoothstep(MONSOON_START_SEC - half, MONSOON_START_SEC + half, clockWrapped);
  const sSquall = smoothstep(SQUALL_START_SEC - half, SQUALL_START_SEC + half, clockWrapped);

  const wDawn = sDawn * (1 - sFoehn);
  const wFoehn = sFoehn * (1 - sMonsoon);
  const wMonsoon = sMonsoon * (1 - sSquall);
  const wSquall = (1 - sDawn) + sSquall;

  const sum = wDawn + wFoehn + wMonsoon + wSquall;
  const inv = sum > 0 ? 1 / sum : 0.25;

  outWeights[REGIME_PACIFIC_DAWN] = wDawn * inv;
  outWeights[REGIME_FOEHN_HEAT_SURGE] = wFoehn * inv;
  outWeights[REGIME_NE_MONSOON_SPRAY] = wMonsoon * inv;
  outWeights[REGIME_NIGHT_RAIN_SQUALL] = wSquall * inv;
}

export function createMicroclimateFrontState(): MicroclimateFrontState {
  const weights = new Float32Array(4);
  weights[REGIME_PACIFIC_DAWN] = 1;
  return {
    clockSec: DAWN_START_SEC,
    seed: 1,
    dominantRegimeIndex: REGIME_PACIFIC_DAWN,
    dominantRegime: "PACIFIC_DAWN",
    regimeWeights: weights,
    ambientTempC: 25.0,
    humidity01: 0.72,
    baseWindMps: 4.8,
    gustPulseMps: 0,
    totalWindMps: 4.8,
    rainIntensity01: 0.04,
    saltSpray01: 0.18,
    foehnColdChainMultiplier: 1.0,
    sideStandTipRisk01: 0,
    centerStandTipRisk01: 0,
    sideStandTipped: false,
    centerStandTipped: false,
    gustPulsePhase01: 0,
    accumulatedExposureSec: 0,
    stepCount: 0,
  };
}

const DEFAULT_FRONT_STATE: MicroclimateFrontState = createMicroclimateFrontState();
const DEFAULT_STABILITY_RESULT: ScooterStabilityResult = {
  standMode: STAND_SIDE,
  effectiveThresholdMps: SIDE_STAND_TIP_WIND_MPS,
  effectiveWindMps: 0,
  tipRisk01: 0,
  tipped: false,
};

export function getDefaultMicroclimateFrontState(): MicroclimateFrontState {
  return DEFAULT_FRONT_STATE;
}

export function createScooterStabilityResult(): ScooterStabilityResult {
  return {
    standMode: STAND_SIDE,
    effectiveThresholdMps: SIDE_STAND_TIP_WIND_MPS,
    effectiveWindMps: 0,
    tipRisk01: 0,
    tipped: false,
  };
}

export function resetMicroclimateFrontState(
  state: MicroclimateFrontState = DEFAULT_FRONT_STATE
): void {
  state.clockSec = DAWN_START_SEC;
  state.seed = 1;
  state.dominantRegimeIndex = REGIME_PACIFIC_DAWN;
  state.dominantRegime = "PACIFIC_DAWN";
  state.regimeWeights[0] = 1;
  state.regimeWeights[1] = 0;
  state.regimeWeights[2] = 0;
  state.regimeWeights[3] = 0;
  state.ambientTempC = 25.0;
  state.humidity01 = 0.72;
  state.baseWindMps = 4.8;
  state.gustPulseMps = 0;
  state.totalWindMps = 4.8;
  state.rainIntensity01 = 0.04;
  state.saltSpray01 = 0.18;
  state.foehnColdChainMultiplier = 1.0;
  state.sideStandTipRisk01 = 0;
  state.centerStandTipRisk01 = 0;
  state.sideStandTipped = false;
  state.centerStandTipped = false;
  state.gustPulsePhase01 = 0;
  state.accumulatedExposureSec = 0;
  state.stepCount = 0;
}

export function stepFronts(
  dt: number,
  clockSec: number,
  seed: number,
  state: MicroclimateFrontState = DEFAULT_FRONT_STATE
): MicroclimateFrontState {
  const safeDt = Math.max(0, Math.min(60, sanitizeFinite(dt, 0)));
  const wrappedClock = wrapDaySeconds(clockSec);
  const safeSeed = sanitizeSeed(seed);

  const weights = state.regimeWeights;
  computeRegimeWeights(wrappedClock, weights);

  const wDawn = weights[REGIME_PACIFIC_DAWN];
  const wFoehn = weights[REGIME_FOEHN_HEAT_SURGE];
  const wMonsoon = weights[REGIME_NE_MONSOON_SPRAY];
  const wSquall = weights[REGIME_NIGHT_RAIN_SQUALL];

  let domIdx: MicroclimateRegimeIndex = REGIME_PACIFIC_DAWN;
  let maxW = wDawn;
  if (wFoehn > maxW) {
    maxW = wFoehn;
    domIdx = REGIME_FOEHN_HEAT_SURGE;
  }
  if (wMonsoon > maxW) {
    maxW = wMonsoon;
    domIdx = REGIME_NE_MONSOON_SPRAY;
  }
  if (wSquall > maxW) {
    domIdx = REGIME_NIGHT_RAIN_SQUALL;
  }

  const foehnMidSec = (FOEHN_START_SEC + MONSOON_START_SEC) * 0.5;
  const foehnHalfSpan = (MONSOON_START_SEC - FOEHN_START_SEC) * 0.5;
  const foehnBell = clamp01(1 - Math.abs(wrappedClock - foehnMidSec) / foehnHalfSpan);
  const foehnSeedOffset = hashUnit01(Math.floor(wrappedClock / 300), 17, safeSeed) * 0.3;
  const foehnTargetTempC = Math.min(
    FOEHN_MAX_TEMP_C,
    Math.max(FOEHN_MIN_TEMP_C, FOEHN_MIN_TEMP_C + foehnBell * 1.2 + foehnSeedOffset)
  );

  const dawnTempC = 24.5 + 2.0 * Math.sin((wrappedClock / SECONDS_PER_DAY) * Math.PI * 2);
  const monsoonTempC = 23.8;
  const squallTempC = 21.4;

  const targetTempC =
    wDawn * dawnTempC +
    wFoehn * foehnTargetTempC +
    wMonsoon * monsoonTempC +
    wSquall * squallTempC;

  const targetHumidity = clamp01(
    wDawn * REGIME_BASE_HUMIDITY[0] +
      wFoehn * REGIME_BASE_HUMIDITY[1] +
      wMonsoon * REGIME_BASE_HUMIDITY[2] +
      wSquall * REGIME_BASE_HUMIDITY[3]
  );

  const baseWind =
    wDawn * REGIME_BASE_WIND_MPS[0] +
    wFoehn * REGIME_BASE_WIND_MPS[1] +
    wMonsoon * REGIME_BASE_WIND_MPS[2] +
    wSquall * REGIME_BASE_WIND_MPS[3];

  const gustAmp =
    wDawn * REGIME_GUST_AMPLITUDE_MPS[0] +
    wFoehn * REGIME_GUST_AMPLITUDE_MPS[1] +
    wMonsoon * REGIME_GUST_AMPLITUDE_MPS[2] +
    wSquall * REGIME_GUST_AMPLITUDE_MPS[3];

  const rainIntensity = clamp01(
    wDawn * REGIME_RAIN_INTENSITY[0] +
      wFoehn * REGIME_RAIN_INTENSITY[1] +
      wMonsoon * REGIME_RAIN_INTENSITY[2] +
      wSquall * REGIME_RAIN_INTENSITY[3]
  );

  const saltSpray = clamp01(
    wDawn * REGIME_SALT_SPRAY[0] +
      wFoehn * REGIME_SALT_SPRAY[1] +
      wMonsoon * REGIME_SALT_SPRAY[2] +
      wSquall * REGIME_SALT_SPRAY[3]
  );

  const rawClockForPulse = sanitizeFinite(clockSec, 0);
  const windowIndex = Math.floor(rawClockForPulse / GUST_PULSE_WINDOW_SEC);
  const phase01 =
    ((rawClockForPulse - windowIndex * GUST_PULSE_WINDOW_SEC) / GUST_PULSE_WINDOW_SEC + 1) % 1;
  const sinPhase = Math.sin(phase01 * Math.PI);
  const pulseEnvelope = sinPhase * sinPhase;

  const gustTriggerRoll = hashUnit01(windowIndex, 31, safeSeed);
  const gustStrengthRoll = hashUnit01(windowIndex, 73, safeSeed);
  const activeGustFloor = 0.25 + 0.75 * gustStrengthRoll;
  const gustTriggerThreshold = 0.35 - 0.25 * (wMonsoon + wSquall);
  const gustPulseMps =
    gustTriggerRoll >= gustTriggerThreshold ? gustAmp * activeGustFloor * pulseEnvelope : 0;

  const totalWindMps = Math.max(0, baseWind + gustPulseMps);

  const heatExcessC = Math.max(0, targetTempC - 26.0);
  const drynessBoost = wFoehn * Math.max(0, 0.5 - targetHumidity) * 1.1;
  const foehnColdChainMultiplier = Math.max(
    1.0,
    1.0 + heatExcessC * 0.085 + wFoehn * 0.25 + drynessBoost
  );

  const sideRisk = clamp01(totalWindMps / SIDE_STAND_TIP_WIND_MPS);
  const centerRisk = clamp01(totalWindMps / CENTER_STAND_TIP_WIND_MPS);

  state.clockSec = wrappedClock;
  state.seed = safeSeed;
  state.dominantRegimeIndex = domIdx;
  state.dominantRegime = REGIME_IDS[domIdx];
  state.ambientTempC = targetTempC;
  state.humidity01 = targetHumidity;
  state.baseWindMps = baseWind;
  state.gustPulseMps = gustPulseMps;
  state.totalWindMps = totalWindMps;
  state.rainIntensity01 = rainIntensity;
  state.saltSpray01 = saltSpray;
  state.foehnColdChainMultiplier = foehnColdChainMultiplier;
  state.sideStandTipRisk01 = sideRisk;
  state.centerStandTipRisk01 = centerRisk;
  state.sideStandTipped = totalWindMps >= SIDE_STAND_TIP_WIND_MPS;
  state.centerStandTipped = totalWindMps >= CENTER_STAND_TIP_WIND_MPS;
  state.gustPulsePhase01 = phase01;
  state.accumulatedExposureSec += safeDt;
  state.stepCount += 1;

  return state;
}

export function evaluateParkedScooterStability(
  state: MicroclimateFrontState,
  standMode: ScooterStandMode,
  cargoMassKg: number = 0,
  slopeDeg: number = 0,
  out: ScooterStabilityResult = DEFAULT_STABILITY_RESULT
): ScooterStabilityResult {
  const mode: ScooterStandMode = standMode === STAND_CENTER ? STAND_CENTER : STAND_SIDE;
  const safeCargo = Math.max(0, Math.min(80, sanitizeFinite(cargoMassKg, 0)));
  const safeSlope = Math.min(20, Math.abs(sanitizeFinite(slopeDeg, 0)));

  const baseThreshold =
    mode === STAND_CENTER ? CENTER_STAND_TIP_WIND_MPS : SIDE_STAND_TIP_WIND_MPS;
  const cargoPenalty = mode === STAND_CENTER ? safeCargo * 0.025 : safeCargo * 0.06;
  const slopePenalty = mode === STAND_CENTER ? safeSlope * 0.18 : safeSlope * 0.35;
  const effectiveThreshold = Math.max(8.0, baseThreshold - cargoPenalty - slopePenalty);

  const wind = Math.max(0, sanitizeFinite(state.totalWindMps, 0));
  const risk = clamp01(wind / effectiveThreshold);

  out.standMode = mode;
  out.effectiveThresholdMps = effectiveThreshold;
  out.effectiveWindMps = wind;
  out.tipRisk01 = risk;
  out.tipped = wind >= effectiveThreshold;
  return out;
}

export function formatFrontAdvisoryZhTw(
  state: MicroclimateFrontState,
  brandIndex: number = 4
): string {
  const safeBrandIdx =
    Number.isInteger(brandIndex) && brandIndex >= 0 && brandIndex < PARODY_DISPATCH_BRANDS.length
      ? brandIndex
      : 4;
  const brand = PARODY_DISPATCH_BRANDS[safeBrandIdx];
  const regimeZh = REGIME_LABELS_ZH[state.dominantRegimeIndex];
  const tempStr = state.ambientTempC.toFixed(1);
  const windStr = state.totalWindMps.toFixed(1);

  if (state.centerStandTipped) {
    return `${brand}氣象快報｜${regimeZh}（${tempStr}°C、陣風 ${windStr} m/s）：極端強陣風，連中柱均有傾倒風險，請立即尋找遮蔽停車`;
  }
  if (state.sideStandTipped) {
    return `${brand}氣象快報｜${regimeZh}（${tempStr}°C、陣風 ${windStr} m/s）：側柱已有倒車風險，停靠配送務必立起中柱`;
  }
  if (state.dominantRegimeIndex === REGIME_FOEHN_HEAT_SURGE) {
    const multStr = state.foehnColdChainMultiplier.toFixed(2);
    return `${brand}氣象快報｜${regimeZh}（${tempStr}°C、冷鏈熱負荷 ${multStr}x）：背風焚風高溫乾燥，請加強車廂保冷並縮短開門時間`;
  }
  return `${brand}氣象快報｜${regimeZh}（${tempStr}°C、風速 ${windStr} m/s）：天候正常，請注意路況`;
}
