export const TYPHOON_PHASES = [
  'outer_rainband',
  'landfall_warning',
  'peak_squall',
  'post_front',
] as const;

export type TyphoonPhase = (typeof TYPHOON_PHASES)[number];

export type BeaufortScale = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;

export const TYPHOON_PHASE_LABELS_ZH: Readonly<Record<TyphoonPhase, string>> = {
  outer_rainband: '外圍環流雨帶',
  landfall_warning: '海上陸上颱風警報',
  peak_squall: '暴風圈強陣風峰值',
  post_front: '颱風過境減弱期',
} as const;

export const MAX_RAIN_RATE_MM_PER_HR = 110 as const;
export const MIN_PRESSURE_HPA = 935 as const;
export const AMBIENT_PRESSURE_HPA = 1009.5 as const;

const BEAUFORT_UPPER_BOUNDS_MS: readonly number[] = [
  0.3,
  1.6,
  3.4,
  5.5,
  8.0,
  10.8,
  13.9,
  17.2,
  20.8,
  24.5,
  28.5,
  32.7,
] as const;

export interface TyphoonTimelineConfig {
  readonly seed: number;
  readonly outerRainbandEndSec: number;
  readonly landfallWarningEndSec: number;
  readonly peakSquallEndSec: number;
  readonly calmHorizonSec: number;
  readonly ambientPressureHpa: number;
  readonly minCentralPressureHpa: number;
  readonly baseWindMs: number;
  readonly peakSustainedWindMs: number;
  readonly peakGustFactor: number;
  readonly peakRainRateMmPerHr: number;
  readonly clearVisibilityM: number;
  readonly minVisibilityM: number;
  readonly baseWindDirectionDeg: number;
}

export interface TyphoonWeatherSnapshot {
  readonly seed: number;
  readonly elapsedSec: number;
  readonly phase: TyphoonPhase;
  readonly phaseIndex: 0 | 1 | 2 | 3;
  readonly phaseProgress01: number;
  readonly phaseLabelZh: string;
  readonly warningBannerZh: string;
  readonly seaLandWarningActive: boolean;
  readonly intensity01: number;
  readonly pressureHpa: number;
  readonly sustainedWindMs: number;
  readonly gustWindMs: number;
  readonly gustEnvelopeMaxMs: number;
  readonly sustainedBeaufort: BeaufortScale;
  readonly gustBeaufort: BeaufortScale;
  readonly visibilityM: number;
  readonly rainRateMmPerHr: number;
  readonly windDirectionDeg: number;
}

function normalizeZero(value: number): number {
  return value === 0 || Object.is(value, -0) ? 0 : value;
}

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
  return normalizeZero(value);
}

function smoothstep01(t: number): number {
  const u = clamp(t, 0, 1);
  return normalizeZero(u * u * (3 - 2 * u));
}

function lerp(a: number, b: number, t: number): number {
  return normalizeZero(a + (b - a) * clamp(t, 0, 1));
}

export function hashSeed32(seed: number, salt = 0): number {
  const s = (Math.trunc(seed) ^ Math.imul(Math.trunc(salt) + 0x9e3779b9, 0x85ebca6b)) >>> 0;
  let h = (s + 0x6d2b79f5) >>> 0;
  h = Math.imul(h ^ (h >>> 15), h | 1) >>> 0;
  h ^= (h + Math.imul(h ^ (h >>> 7), h | 61)) >>> 0;
  return (h ^ (h >>> 14)) >>> 0;
}

export function seededUnitFloat(seed: number, channel: number): number {
  const h = hashSeed32(seed, channel);
  return h / 4294967296;
}

export function createDeterministicPrng(seed: number): () => number {
  let state = hashSeed32(seed, 0x517cc1b7);
  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let z = state;
    z = Math.imul(z ^ (z >>> 15), z | 1) >>> 0;
    z ^= (z + Math.imul(z ^ (z >>> 7), z | 61)) >>> 0;
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
}

export function msToBeaufort(speedMs: number): BeaufortScale {
  const v = Number.isFinite(speedMs) && speedMs > 0 ? speedMs : 0;
  for (let i = 0; i < BEAUFORT_UPPER_BOUNDS_MS.length; i += 1) {
    const bound = BEAUFORT_UPPER_BOUNDS_MS[i];
    if (bound !== undefined && v < bound) {
      return i as BeaufortScale;
    }
  }
  return 12;
}

export function beaufortMinSpeedMs(scale: BeaufortScale): number {
  if (scale <= 0) {
    return 0;
  }
  const prev = BEAUFORT_UPPER_BOUNDS_MS[scale - 1];
  return prev !== undefined ? prev : 32.7;
}

export function createTyphoonTimelineConfig(seed: number): TyphoonTimelineConfig {
  const normSeed = Math.trunc(Number.isFinite(seed) ? seed : 0);
  const u0 = seededUnitFloat(normSeed, 1);
  const u1 = seededUnitFloat(normSeed, 2);
  const u2 = seededUnitFloat(normSeed, 3);
  const u3 = seededUnitFloat(normSeed, 4);
  const u4 = seededUnitFloat(normSeed, 5);
  const u5 = seededUnitFloat(normSeed, 6);
  const u6 = seededUnitFloat(normSeed, 7);
  const u7 = seededUnitFloat(normSeed, 8);
  const u8 = seededUnitFloat(normSeed, 9);

  const outerRainbandEndSec = Math.round(600 + u0 * 180);
  const landfallWarningEndSec = outerRainbandEndSec + Math.round(840 + u1 * 240);
  const peakSquallEndSec = landfallWarningEndSec + Math.round(720 + u2 * 240);
  const calmHorizonSec = peakSquallEndSec + Math.round(1440 + u3 * 360);

  const minCentralPressureHpa = Number((948 + u4 * 18).toFixed(2));
  const peakSustainedWindMs = Number((27.5 + u5 * 6.5).toFixed(3));
  const peakGustFactor = Number((1.28 + u6 * 0.14).toFixed(4));
  const peakRainRateMmPerHr = Number(clamp(88 + u7 * 22, 75, MAX_RAIN_RATE_MM_PER_HR).toFixed(3));
  const minVisibilityM = Math.round(95 + u8 * 75);
  const baseWindDirectionDeg = Number((62 + seededUnitFloat(normSeed, 10) * 44).toFixed(2));

  return {
    seed: normSeed,
    outerRainbandEndSec,
    landfallWarningEndSec,
    peakSquallEndSec,
    calmHorizonSec,
    ambientPressureHpa: AMBIENT_PRESSURE_HPA,
    minCentralPressureHpa,
    baseWindMs: 5.2,
    peakSustainedWindMs,
    peakGustFactor,
    peakRainRateMmPerHr,
    clearVisibilityM: 8500,
    minVisibilityM,
    baseWindDirectionDeg,
  };
}

function computeGustTurbulence01(seed: number, elapsedSec: number): number {
  const phi1 = seededUnitFloat(seed, 21) * Math.PI * 2;
  const phi2 = seededUnitFloat(seed, 22) * Math.PI * 2;
  const phi3 = seededUnitFloat(seed, 23) * Math.PI * 2;
  const w1 = Math.sin(elapsedSec * 0.173 + phi1);
  const w2 = Math.sin(elapsedSec * 0.419 + phi2);
  const w3 = Math.cos(elapsedSec * 0.083 + phi3);
  const raw = 0.5 + 0.26 * w1 + 0.15 * w2 + 0.09 * w3;
  return clamp(raw, 0, 1);
}

export function sampleTyphoonWeather(
  seed: number,
  elapsedSec: number,
  customConfig?: TyphoonTimelineConfig,
): TyphoonWeatherSnapshot {
  const cfg = customConfig ?? createTyphoonTimelineConfig(seed);
  const t = clamp(Number.isFinite(elapsedSec) ? elapsedSec : 0, 0, 86400 * 3);

  let phase: TyphoonPhase;
  let phaseIndex: 0 | 1 | 2 | 3;
  let phaseProgress01: number;
  let intensity01: number;

  if (t < cfg.outerRainbandEndSec) {
    phase = 'outer_rainband';
    phaseIndex = 0;
    phaseProgress01 = clamp(t / Math.max(1, cfg.outerRainbandEndSec), 0, 1);
    intensity01 = lerp(0.16, 0.46, smoothstep01(phaseProgress01));
  } else if (t < cfg.landfallWarningEndSec) {
    phase = 'landfall_warning';
    phaseIndex = 1;
    const span = Math.max(1, cfg.landfallWarningEndSec - cfg.outerRainbandEndSec);
    phaseProgress01 = clamp((t - cfg.outerRainbandEndSec) / span, 0, 1);
    intensity01 = lerp(0.46, 0.84, smoothstep01(phaseProgress01));
  } else if (t < cfg.peakSquallEndSec) {
    phase = 'peak_squall';
    phaseIndex = 2;
    const span = Math.max(1, cfg.peakSquallEndSec - cfg.landfallWarningEndSec);
    phaseProgress01 = clamp((t - cfg.landfallWarningEndSec) / span, 0, 1);
    const crestArch = Math.sin(phaseProgress01 * Math.PI);
    intensity01 = clamp(0.84 + 0.16 * crestArch, 0.84, 1);
  } else {
    phase = 'post_front';
    phaseIndex = 3;
    const span = Math.max(1, cfg.calmHorizonSec - cfg.peakSquallEndSec);
    phaseProgress01 = clamp((t - cfg.peakSquallEndSec) / span, 0, 1);
    const tailExtra = t > cfg.calmHorizonSec ? Math.min(0.05, (t - cfg.calmHorizonSec) / 7200 * 0.05) : 0;
    intensity01 = clamp(lerp(0.84, 0.08, smoothstep01(phaseProgress01)) - tailExtra, 0.03, 0.84);
  }

  const pressureDrop = (cfg.ambientPressureHpa - cfg.minCentralPressureHpa) * Math.pow(intensity01, 1.15);
  const pressureHpa = clamp(cfg.ambientPressureHpa - pressureDrop, MIN_PRESSURE_HPA, 1020);

  const sustainedWindMs = clamp(
    lerp(cfg.baseWindMs, cfg.peakSustainedWindMs, Math.pow(intensity01, 1.05)),
    0,
    65,
  );

  const gustAddonSpan = sustainedWindMs * ((cfg.peakGustFactor - 1) * (0.45 + 0.55 * intensity01));
  const gustEnvelopeMaxMs = clamp(sustainedWindMs + gustAddonSpan, sustainedWindMs, 85);

  let gustWindMs: number;
  if (phase === 'post_front') {
    const postDecayFactor = 0.72 * intensity01;
    gustWindMs = clamp(sustainedWindMs + gustAddonSpan * postDecayFactor, sustainedWindMs, gustEnvelopeMaxMs);
  } else {
    const turb01 = computeGustTurbulence01(cfg.seed, t);
    gustWindMs = clamp(
      sustainedWindMs + gustAddonSpan * (0.35 + 0.65 * turb01),
      sustainedWindMs,
      gustEnvelopeMaxMs,
    );
  }

  const rainCurve = phase === 'post_front'
    ? Math.pow(intensity01 / 0.84, 1.45) * 0.78
    : Math.pow(intensity01, 1.35);
  const rainRateMmPerHr = clamp(cfg.peakRainRateMmPerHr * rainCurve, 0, MAX_RAIN_RATE_MM_PER_HR);

  const visPenalty = Math.pow(intensity01, 0.85);
  const visibilityM = clamp(
    lerp(cfg.clearVisibilityM, cfg.minVisibilityM, visPenalty),
    60,
    10000,
  );

  const backingShiftDeg = phaseIndex <= 2
    ? phaseIndex * 12 + phaseProgress01 * 10
    : 34 + phaseProgress01 * 28;
  const windDirectionDeg = normalizeZero((cfg.baseWindDirectionDeg + backingShiftDeg) % 360);

  const sustainedBeaufort = msToBeaufort(sustainedWindMs);
  const gustBeaufort = msToBeaufort(gustWindMs);
  const phaseLabelZh = TYPHOON_PHASE_LABELS_ZH[phase];
  const seaLandWarningActive = phase === 'landfall_warning' || phase === 'peak_squall';
  const warningBannerZh = seaLandWarningActive
    ? `中央氣象署 海上陸上颱風警報｜${phaseLabelZh}`
    : phase === 'outer_rainband'
      ? `海上颱風警報預警｜${phaseLabelZh}`
      : `陸上警戒解除減弱｜${phaseLabelZh}`;

  return {
    seed: cfg.seed,
    elapsedSec: t,
    phase,
    phaseIndex,
    phaseProgress01,
    phaseLabelZh,
    warningBannerZh,
    seaLandWarningActive,
    intensity01,
    pressureHpa: normalizeZero(Number(pressureHpa.toFixed(3))),
    sustainedWindMs: normalizeZero(Number(sustainedWindMs.toFixed(3))),
    gustWindMs: normalizeZero(Number(gustWindMs.toFixed(3))),
    gustEnvelopeMaxMs: normalizeZero(Number(gustEnvelopeMaxMs.toFixed(3))),
    sustainedBeaufort,
    gustBeaufort,
    visibilityM: normalizeZero(Number(visibilityM.toFixed(2))),
    rainRateMmPerHr: normalizeZero(Number(rainRateMmPerHr.toFixed(3))),
    windDirectionDeg: normalizeZero(Number(windDirectionDeg.toFixed(2))),
  };
}

export function sampleTyphoonTimelineSeries(
  seed: number,
  durationSec: number,
  stepSec: number,
): readonly TyphoonWeatherSnapshot[] {
  const safeStep = Math.max(1, Number.isFinite(stepSec) ? stepSec : 60);
  const safeDuration = Math.max(0, Number.isFinite(durationSec) ? durationSec : 0);
  const cfg = createTyphoonTimelineConfig(seed);
  const snapshots: TyphoonWeatherSnapshot[] = [];
  for (let t = 0; t <= safeDuration; t += safeStep) {
    snapshots.push(sampleTyphoonWeather(seed, t, cfg));
  }
  return snapshots;
}
