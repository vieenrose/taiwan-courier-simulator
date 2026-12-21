import type {
  DiurnalLightingSample,
  DiurnalPhase,
  Rgb01,
  WeatherKind,
} from './types.ts';

export const MINUTES_PER_DAY = 1440 as const;
/**
 * Default shift clock scale: 60 simulated seconds per 1 real second (1 real sec = 1 shift minute).
 */
export const DEFAULT_SHIFT_TIME_SCALE = 60 as const;

export const FOG_EXP2_MIN = 0.0018 as const;
export const FOG_EXP2_MAX = 0.0075 as const;

const DAWN_EMISSIVE_FADE_START_MIN = 320; // 05:20
const DAWN_EMISSIVE_FADE_END_MIN = 360; // 06:00
const DUSK_EMISSIVE_RISE_START_MIN = 1050; // 17:30
const DUSK_EMISSIVE_RISE_END_MIN = 1100; // 18:20

interface AtmosphereKeyframe {
  readonly minute: number;
  readonly sunElevationDeg: number;
  readonly sunAzimuthDeg: number;
  readonly skyZenithRgb: Rgb01;
  readonly skyHorizonRgb: Rgb01;
  readonly diffuseIntensity: number;
  readonly groundIntensity: number;
  readonly diurnalFogWeight01: number;
}

const DIURNAL_KEYFRAMES: readonly AtmosphereKeyframe[] = [
  {
    minute: 0,
    sunElevationDeg: -46,
    sunAzimuthDeg: 0,
    skyZenithRgb: { r: 0.025, g: 0.04, b: 0.09 },
    skyHorizonRgb: { r: 0.05, g: 0.075, b: 0.14 },
    diffuseIntensity: 0.14,
    groundIntensity: 0.06,
    diurnalFogWeight01: 0.3,
  },
  {
    minute: 300,
    sunElevationDeg: -12,
    sunAzimuthDeg: 74,
    skyZenithRgb: { r: 0.06, g: 0.09, b: 0.2 },
    skyHorizonRgb: { r: 0.24, g: 0.18, b: 0.26 },
    diffuseIntensity: 0.24,
    groundIntensity: 0.1,
    diurnalFogWeight01: 0.28,
  },
  {
    minute: 360,
    sunElevationDeg: 5,
    sunAzimuthDeg: 89,
    skyZenithRgb: { r: 0.22, g: 0.38, b: 0.64 },
    skyHorizonRgb: { r: 0.86, g: 0.54, b: 0.38 },
    diffuseIntensity: 0.56,
    groundIntensity: 0.24,
    diurnalFogWeight01: 0.18,
  },
  {
    minute: 450,
    sunElevationDeg: 28,
    sunAzimuthDeg: 106,
    skyZenithRgb: { r: 0.19, g: 0.49, b: 0.84 },
    skyHorizonRgb: { r: 0.62, g: 0.77, b: 0.92 },
    diffuseIntensity: 0.88,
    groundIntensity: 0.36,
    diurnalFogWeight01: 0,
  },
  {
    minute: 720,
    sunElevationDeg: 74,
    sunAzimuthDeg: 180,
    skyZenithRgb: { r: 0.16, g: 0.47, b: 0.86 },
    skyHorizonRgb: { r: 0.64, g: 0.8, b: 0.95 },
    diffuseIntensity: 1.0,
    groundIntensity: 0.42,
    diurnalFogWeight01: 0,
  },
  {
    minute: 960,
    sunElevationDeg: 26,
    sunAzimuthDeg: 248,
    skyZenithRgb: { r: 0.22, g: 0.46, b: 0.78 },
    skyHorizonRgb: { r: 0.84, g: 0.68, b: 0.5 },
    diffuseIntensity: 0.82,
    groundIntensity: 0.34,
    diurnalFogWeight01: 0.08,
  },
  {
    minute: 1050,
    sunElevationDeg: 3,
    sunAzimuthDeg: 268,
    skyZenithRgb: { r: 0.24, g: 0.28, b: 0.52 },
    skyHorizonRgb: { r: 0.92, g: 0.46, b: 0.28 },
    diffuseIntensity: 0.46,
    groundIntensity: 0.2,
    diurnalFogWeight01: 0.24,
  },
  {
    minute: 1120,
    sunElevationDeg: -14,
    sunAzimuthDeg: 284,
    skyZenithRgb: { r: 0.05, g: 0.07, b: 0.16 },
    skyHorizonRgb: { r: 0.14, g: 0.12, b: 0.22 },
    diffuseIntensity: 0.18,
    groundIntensity: 0.08,
    diurnalFogWeight01: 0.3,
  },
  {
    minute: 1440,
    sunElevationDeg: -46,
    sunAzimuthDeg: 360,
    skyZenithRgb: { r: 0.025, g: 0.04, b: 0.09 },
    skyHorizonRgb: { r: 0.05, g: 0.075, b: 0.14 },
    diffuseIntensity: 0.14,
    groundIntensity: 0.06,
    diurnalFogWeight01: 0.3,
  },
];

interface WeatherModifierSpec {
  readonly skyGreyBlend01: number;
  readonly lightAttenuation: number;
  readonly fogContribution01: number;
  readonly rainStreakIntensity01: number;
  readonly tireSprayIntensity01: number;
}

const WEATHER_MODIFIERS: Readonly<Record<WeatherKind, WeatherModifierSpec>> = {
  clear: {
    skyGreyBlend01: 0,
    lightAttenuation: 1.0,
    fogContribution01: 0,
    rainStreakIntensity01: 0,
    tireSprayIntensity01: 0,
  },
  overcast: {
    skyGreyBlend01: 0.55,
    lightAttenuation: 0.74,
    fogContribution01: 0.24,
    rainStreakIntensity01: 0,
    tireSprayIntensity01: 0,
  },
  light_rain: {
    skyGreyBlend01: 0.72,
    lightAttenuation: 0.6,
    fogContribution01: 0.48,
    rainStreakIntensity01: 0.45,
    tireSprayIntensity01: 0.38,
  },
  monsoon_rain: {
    skyGreyBlend01: 0.88,
    lightAttenuation: 0.42,
    fogContribution01: 0.76,
    rainStreakIntensity01: 1.0,
    tireSprayIntensity01: 0.94,
  },
};

function cleanZero(value: number): number {
  return value === 0 ? 0 : value;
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
  return value;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstepRange(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) {
    return x >= edge1 ? 1 : 0;
  }
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function wrapClockMinutes(clockMinutes: number): number {
  if (!Number.isFinite(clockMinutes)) {
    return 0;
  }
  const wrapped = ((clockMinutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return cleanZero(wrapped);
}

function lerpRgb(a: Rgb01, b: Rgb01, t: number): Rgb01 {
  return {
    r: cleanZero(clamp(lerp(a.r, b.r, t), 0, 1)),
    g: cleanZero(clamp(lerp(a.g, b.g, t), 0, 1)),
    b: cleanZero(clamp(lerp(a.b, b.b, t), 0, 1)),
  };
}

function desaturateTowardCloudDeck(rgb: Rgb01, blend01: number, attenuation: number): Rgb01 {
  const luma = 0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b;
  const slateTarget: Rgb01 = {
    r: clamp(luma * 0.88, 0.02, 0.65),
    g: clamp(luma * 0.91, 0.025, 0.68),
    b: clamp(luma * 0.96, 0.035, 0.72),
  };
  const mixed = lerpRgb(rgb, slateTarget, blend01);
  return {
    r: cleanZero(clamp(mixed.r * attenuation, 0, 1)),
    g: cleanZero(clamp(mixed.g * attenuation, 0, 1)),
    b: cleanZero(clamp(mixed.b * attenuation, 0, 1)),
  };
}

function classifyDiurnalPhase(clockMinutes: number): DiurnalPhase {
  if (clockMinutes >= 300 && clockMinutes < 390) {
    return 'dawn';
  }
  if (clockMinutes >= 390 && clockMinutes < 960) {
    return 'morning';
  }
  if (clockMinutes >= 960 && clockMinutes < 1050) {
    return 'golden_hour';
  }
  if (clockMinutes >= 1050 && clockMinutes < 1120) {
    return 'dusk';
  }
  return 'night';
}

function computeEmissiveAutoFactor(clockMinutes: number): number {
  if (clockMinutes < DAWN_EMISSIVE_FADE_START_MIN || clockMinutes >= DUSK_EMISSIVE_RISE_END_MIN) {
    return 1.0;
  }
  if (clockMinutes >= DAWN_EMISSIVE_FADE_END_MIN && clockMinutes <= DUSK_EMISSIVE_RISE_START_MIN) {
    return 0;
  }
  if (clockMinutes < DAWN_EMISSIVE_FADE_END_MIN) {
    return cleanZero(
      1 - smoothstepRange(DAWN_EMISSIVE_FADE_START_MIN, DAWN_EMISSIVE_FADE_END_MIN, clockMinutes),
    );
  }
  return cleanZero(
    smoothstepRange(DUSK_EMISSIVE_RISE_START_MIN, DUSK_EMISSIVE_RISE_END_MIN, clockMinutes),
  );
}

export function advanceShiftClock(
  clockMinutes: number,
  dtSec: number,
  timeScale: number = DEFAULT_SHIFT_TIME_SCALE,
): number {
  const safeBase = wrapClockMinutes(clockMinutes);
  const safeDt = Number.isFinite(dtSec) ? dtSec : 0;
  const safeScale = Number.isFinite(timeScale) ? timeScale : DEFAULT_SHIFT_TIME_SCALE;
  const deltaMinutes = (safeDt * safeScale) / 60;
  return wrapClockMinutes(safeBase + deltaMinutes);
}

export function sampleDiurnalAtmosphere(
  clockMinutes0To1440: number,
  weatherKind: WeatherKind,
  inTunnel: boolean,
): DiurnalLightingSample {
  const clockMinutes = wrapClockMinutes(clockMinutes0To1440);
  const phase = classifyDiurnalPhase(clockMinutes);
  const weather = WEATHER_MODIFIERS[weatherKind];

  const firstFrame = DIURNAL_KEYFRAMES[0];
  const lastFrame = DIURNAL_KEYFRAMES[DIURNAL_KEYFRAMES.length - 1];
  if (firstFrame === undefined || lastFrame === undefined) {
    throw new Error('Diurnal keyframe table must contain at least 2 entries.');
  }

  let k0: AtmosphereKeyframe = firstFrame;
  let k1: AtmosphereKeyframe = lastFrame;
  for (let i = 0; i < DIURNAL_KEYFRAMES.length - 1; i += 1) {
    const left = DIURNAL_KEYFRAMES[i];
    const right = DIURNAL_KEYFRAMES[i + 1];
    if (left !== undefined && right !== undefined && clockMinutes >= left.minute && clockMinutes <= right.minute) {
      k0 = left;
      k1 = right;
      break;
    }
  }

  const smoothT = smoothstepRange(k0.minute, k1.minute, clockMinutes);
  const sunElevationDeg = cleanZero(lerp(k0.sunElevationDeg, k1.sunElevationDeg, smoothT));
  const rawAzimuthDeg = lerp(k0.sunAzimuthDeg, k1.sunAzimuthDeg, smoothT);
  const sunAzimuthDeg = cleanZero(((rawAzimuthDeg % 360) + 360) % 360);

  const baseZenith = lerpRgb(k0.skyZenithRgb, k1.skyZenithRgb, smoothT);
  const baseHorizon = lerpRgb(k0.skyHorizonRgb, k1.skyHorizonRgb, smoothT);

  const tunnelBounceScale = inTunnel ? 0.28 : 1.0;
  const effectiveAttenuation = weather.lightAttenuation * tunnelBounceScale;

  const skyZenithRgb = desaturateTowardCloudDeck(
    baseZenith,
    weather.skyGreyBlend01,
    effectiveAttenuation,
  );
  const skyHorizonRgb = desaturateTowardCloudDeck(
    baseHorizon,
    weather.skyGreyBlend01,
    effectiveAttenuation,
  );

  const hemisphericDiffuseIntensity = cleanZero(
    clamp(lerp(k0.diffuseIntensity, k1.diffuseIntensity, smoothT) * effectiveAttenuation, 0.04, 1.2),
  );
  const hemisphericGroundIntensity = cleanZero(
    clamp(lerp(k0.groundIntensity, k1.groundIntensity, smoothT) * effectiveAttenuation, 0.02, 0.8),
  );

  const diurnalFogWeight01 = lerp(k0.diurnalFogWeight01, k1.diurnalFogWeight01, smoothT);
  const tunnelFogBoost01 = inTunnel ? 0.08 : 0;
  const combinedFog01 = clamp(diurnalFogWeight01 + weather.fogContribution01 + tunnelFogBoost01, 0, 1);
  const fogDensityExp2 = cleanZero(
    clamp(lerp(FOG_EXP2_MIN, FOG_EXP2_MAX, combinedFog01), FOG_EXP2_MIN, FOG_EXP2_MAX),
  );

  const emissiveAutoFactor = computeEmissiveAutoFactor(clockMinutes);

  const headlightsRequired =
    phase === 'night' ||
    phase === 'dusk' ||
    phase === 'dawn' ||
    weatherKind === 'monsoon_rain' ||
    inTunnel;

  return {
    clockMinutes,
    weatherKind,
    inTunnel,
    phase,
    sunElevationDeg,
    sunAzimuthDeg,
    skyZenithRgb,
    skyHorizonRgb,
    hemisphericDiffuseIntensity,
    hemisphericGroundIntensity,
    fogDensityExp2,
    emissiveAutoFactor,
    headlightsRequired,
    rainStreakIntensity01: weather.rainStreakIntensity01,
    tireSprayIntensity01: weather.tireSprayIntensity01,
  };
}
