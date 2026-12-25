// FILE: src/courier/m14/tod_solar_ephemeris.ts
/**
 * Taiwan Courier Simulator (台灣宅配模擬器) — Milestone 14 (v2.4-dev)
 * Module 1: 24h Taitung / South-Link (22.60 deg N, 121.00 deg E) Solar & Lunar Ephemeris,
 * Rayleigh/Mie/Chappuis-Ozone Sky Coefficients, C1 CSM Sun/Moon Handoff, ACES EV100 Curve,
 * and Hysteresis Anti-Flicker Thresholds for Streetlamps, Headlamps & 騎樓 Signboxes.
 * Pure TypeScript — Zero engine, DOM, WebAudio, or Node.js dependencies.
 */

export const TAITUNG_SOUTH_LINK_LAT_DEG = 22.60 as const;
export const TAITUNG_SOUTH_LINK_LON_DEG = 121.00 as const;
export const TAIWAN_UTC_OFFSET_HOURS = 8.0 as const;
/** Mid-spring East-Taiwan reference ordinal day placing Pacific-East sunrise squarely in 05:35-06:15. */
export const DEFAULT_EAST_TAIWAN_DAY_OF_YEAR = 108 as const;

export type Vec3Readonly = readonly [number, number, number];
export type HeadlampBeamMode = 'OFF' | 'LOW_BEAM' | 'HIGH_BEAM';

export type QilouParodySignboxId =
  | '77-PLUS'
  | '好鄰居智取店'
  | '東台茶行'
  | '福德祠';

export interface QilouSignboxLightingSpec {
  readonly brandId: QilouParodySignboxId;
  readonly labelZh: string;
  readonly colorLinearRgb: Vec3Readonly;
  readonly dayIdleEmissive: number;
  readonly nightLitEmissive: number;
  readonly maxSafeAcrylicBackingEmissive: number;
}

export const QILOU_SIGNBOX_SPECS: Readonly<Record<QilouParodySignboxId, QilouSignboxLightingSpec>> =
  Object.freeze({
    '77-PLUS': Object.freeze({
      brandId: '77-PLUS',
      labelZh: '77-PLUS 便利超商橫招燈箱',
      colorLinearRgb: Object.freeze([0.96, 0.56, 0.16] as const),
      dayIdleEmissive: 0.08,
      nightLitEmissive: 0.96,
      maxSafeAcrylicBackingEmissive: 0.98,
    }),
    '好鄰居智取店': Object.freeze({
      brandId: '好鄰居智取店',
      labelZh: '好鄰居智取店橘白門頭燈箱',
      colorLinearRgb: Object.freeze([0.98, 0.44, 0.10] as const),
      dayIdleEmissive: 0.08,
      nightLitEmissive: 0.94,
      maxSafeAcrylicBackingEmissive: 0.96,
    }),
    '東台茶行': Object.freeze({
      brandId: '東台茶行',
      labelZh: '東台茶行直立壓克力招牌',
      colorLinearRgb: Object.freeze([0.24, 0.84, 0.46] as const),
      dayIdleEmissive: 0.06,
      nightLitEmissive: 0.92,
      maxSafeAcrylicBackingEmissive: 0.95,
    }),
    '福德祠': Object.freeze({
      brandId: '福德祠',
      labelZh: '福德祠燕尾飛簷紅燈籠串',
      colorLinearRgb: Object.freeze([0.95, 0.14, 0.08] as const),
      dayIdleEmissive: 0.14,
      nightLitEmissive: 1.48,
      maxSafeAcrylicBackingEmissive: 1.52,
    }),
  });

export interface LightingHysteresisState {
  readonly streetlampsOn: boolean;
  readonly headlampMode: HeadlampBeamMode;
  readonly qilouSignboxesOn: boolean;
  readonly signboxEmissiveByBrand: Readonly<Record<QilouParodySignboxId, number>>;
}

export interface EphemerisSolveInput {
  readonly timeOfDayHours: number;
  readonly dayOfYear?: number;
  readonly lunarPhase01?: number;
  readonly rainIntensity?: number;
  readonly marineMist01?: number;
  readonly tunnelDepth01?: number;
  readonly oncomingTrafficNearby?: boolean;
  readonly streetlitCorridor?: boolean;
  readonly previousHysteresis?: LightingHysteresisState;
}

export interface SolarLunarEphemerisState {
  readonly normalizedHours: number;
  readonly latitudeDeg: number;
  readonly longitudeDeg: number;
  readonly dayOfYear: number;
  readonly solarElevationDeg: number;
  readonly solarAzimuthDegFromNorthCw: number;
  /** Unit vector from world origin toward sun (+X = Pacific East, +Y = Up, +Z = North, -Z = South). */
  readonly sunDirWorld: Vec3Readonly;
  readonly lunarElevationDeg: number;
  readonly lunarAzimuthDegFromNorthCw: number;
  readonly moonDirWorld: Vec3Readonly;
  readonly lunarPhase01: number;
  readonly rayleighBetaScale: number;
  readonly rayleighZenithRgb: Vec3Readonly;
  readonly mieTurbidity: number;
  readonly mieAnisotropyG: number;
  readonly chappuisOzoneWeight: number;
  readonly purpleDuskIntensity01: number;
  readonly pacificSunriseGlow01: number;
  readonly dayFactor01: number;
  readonly ambientLuxNormalized01: number;
  readonly sunCsmWeight: number;
  readonly moonCsmWeight: number;
  readonly activeCsmCaster: 'SUN' | 'MOON' | 'CROSSFADE';
  /** Unit light travel vector (from active sky caster toward ground, guaranteed y <= -0.22 for stable CSM). */
  readonly activeCsmLightTravelDir: Vec3Readonly;
  readonly activeCsmIntensity: number;
  readonly activeCsmColorRgb: Vec3Readonly;
  readonly ev100: number;
  readonly acesExposureMultiplier: number;
  readonly starfieldGate01: number;
  readonly hysteresis: LightingHysteresisState;
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

function wrapHours24(hours: number): number {
  if (!Number.isFinite(hours)) return 12.0;
  const wrapped = hours % 24.0;
  return wrapped < 0 ? wrapped + 24.0 : wrapped;
}

/** C1-continuous cubic Hermite smoothstep with zero endpoint derivative. */
export function smoothstepC1(edge0: number, edge1: number, x: number): number {
  if (Math.abs(edge1 - edge0) < 1e-9) {
    return x >= edge1 ? 1 : 0;
  }
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** C2-continuous quintic smootherstep for ultra-smooth CSM intensity handoff. */
export function smootherstepC2(edge0: number, edge1: number, x: number): number {
  if (Math.abs(edge1 - edge0) < 1e-9) {
    return x >= edge1 ? 1 : 0;
  }
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function normalize3(x: number, y: number, z: number): Vec3Readonly {
  const len = Math.hypot(x, y, z);
  if (!Number.isFinite(len) || len < 1e-9) {
    return Object.freeze([0, 1, 0] as const);
  }
  return Object.freeze([x / len, y / len, z / len] as const);
}

function lerp3(a: Vec3Readonly, b: Vec3Readonly, t: number): Vec3Readonly {
  const u = clamp(t, 0, 1);
  return Object.freeze([
    a[0] + (b[0] - a[0]) * u,
    a[1] + (b[1] - a[1]) * u,
    a[2] + (b[2] - a[2]) * u,
  ] as const);
}

export function createDefaultLightingHysteresisState(): LightingHysteresisState {
  return Object.freeze({
    streetlampsOn: false,
    headlampMode: 'OFF',
    qilouSignboxesOn: false,
    signboxEmissiveByBrand: Object.freeze({
      '77-PLUS': QILOU_SIGNBOX_SPECS['77-PLUS'].dayIdleEmissive,
      '好鄰居智取店': QILOU_SIGNBOX_SPECS['好鄰居智取店'].dayIdleEmissive,
      '東台茶行': QILOU_SIGNBOX_SPECS['東台茶行'].dayIdleEmissive,
      '福德祠': QILOU_SIGNBOX_SPECS['福德祠'].dayIdleEmissive,
    }),
  });
}

/**
 * Schmitt-trigger hysteresis solver preventing twilight / rain-threshold chatter on
 * streetlamps, vehicle low/high headlamps, and 騎樓 acrylic signboxes.
 */
export function evaluateLightingHysteresis(params: {
  readonly ambientLuxNormalized01: number;
  readonly rainIntensity: number;
  readonly tunnelDepth01: number;
  readonly oncomingTrafficNearby: boolean;
  readonly streetlitCorridor: boolean;
  readonly previous?: LightingHysteresisState;
}): LightingHysteresisState {
  const prev = params.previous ?? createDefaultLightingHysteresisState();
  const lux = clamp(params.ambientLuxNormalized01, 0, 1);
  const rain = clamp(params.rainIntensity, 0, 1);
  const tunnel = clamp(params.tunnelDepth01, 0, 1);

  // 1. Sodium / LED streetlamps: ON below 0.33 lux-norm, OFF above 0.45 lux-norm
  let streetlampsOn = prev.streetlampsOn;
  if (!streetlampsOn && lux < 0.33) {
    streetlampsOn = true;
  } else if (streetlampsOn && lux > 0.45) {
    streetlampsOn = false;
  }

  // 2. 騎樓 acrylic signboxes & 福德祠 lanterns: ON below 0.44 lux-norm or heavy rain > 0.68, OFF above 0.56 & rain < 0.50
  let qilouSignboxesOn = prev.qilouSignboxesOn;
  if (!qilouSignboxesOn && (lux < 0.44 || rain > 0.68)) {
    qilouSignboxesOn = true;
  } else if (qilouSignboxesOn && lux > 0.56 && rain < 0.50) {
    qilouSignboxesOn = false;
  }

  // 3. Automatic truck low/high beams:
  //    - LOW_BEAM engages in twilight/night (lux < 0.40), inside 草埔森永隧道 (tunnel > 0.24), or storm rain (> 0.48)
  //    - Releases only when bright daylight returns (lux > 0.52 && tunnel < 0.12 && rain < 0.34)
  //    - HIGH_BEAM engages only on dark unlit open road (lux < 0.075, no streetlamps, outside tunnel, no oncoming traffic)
  const prevAnyBeam = prev.headlampMode !== 'OFF';
  let anyBeamOn = prevAnyBeam;
  if (!anyBeamOn && (lux < 0.40 || tunnel > 0.24 || rain > 0.48)) {
    anyBeamOn = true;
  } else if (anyBeamOn && lux > 0.52 && tunnel < 0.12 && rain < 0.34) {
    anyBeamOn = false;
  }

  let headlampMode: HeadlampBeamMode = 'OFF';
  if (anyBeamOn) {
    const prevHigh = prev.headlampMode === 'HIGH_BEAM';
    const forbidHigh =
      params.oncomingTrafficNearby ||
      params.streetlitCorridor ||
      tunnel > 0.10;
    if (forbidHigh) {
      headlampMode = 'LOW_BEAM';
    } else if (!prevHigh && lux < 0.075) {
      headlampMode = 'HIGH_BEAM';
    } else if (prevHigh && lux > 0.135) {
      headlampMode = 'LOW_BEAM';
    } else {
      headlampMode = prevHigh ? 'HIGH_BEAM' : 'LOW_BEAM';
    }
  }

  const signboxEmissiveByBrand: Record<QilouParodySignboxId, number> = {
    '77-PLUS': qilouSignboxesOn
      ? Math.min(
          QILOU_SIGNBOX_SPECS['77-PLUS'].nightLitEmissive,
          QILOU_SIGNBOX_SPECS['77-PLUS'].maxSafeAcrylicBackingEmissive,
        )
      : QILOU_SIGNBOX_SPECS['77-PLUS'].dayIdleEmissive,
    '好鄰居智取店': qilouSignboxesOn
      ? Math.min(
          QILOU_SIGNBOX_SPECS['好鄰居智取店'].nightLitEmissive,
          QILOU_SIGNBOX_SPECS['好鄰居智取店'].maxSafeAcrylicBackingEmissive,
        )
      : QILOU_SIGNBOX_SPECS['好鄰居智取店'].dayIdleEmissive,
    '東台茶行': qilouSignboxesOn
      ? Math.min(
          QILOU_SIGNBOX_SPECS['東台茶行'].nightLitEmissive,
          QILOU_SIGNBOX_SPECS['東台茶行'].maxSafeAcrylicBackingEmissive,
        )
      : QILOU_SIGNBOX_SPECS['東台茶行'].dayIdleEmissive,
    '福德祠': qilouSignboxesOn
      ? QILOU_SIGNBOX_SPECS['福德祠'].nightLitEmissive
      : QILOU_SIGNBOX_SPECS['福德祠'].dayIdleEmissive,
  };

  return Object.freeze({
    streetlampsOn,
    headlampMode,
    qilouSignboxesOn,
    signboxEmissiveByBrand: Object.freeze(signboxEmissiveByBrand),
  });
}

/**
 * Solve 24h spherical-astronomy solar/lunar ephemeris, Rayleigh/Mie/Chappuis sky optics,
 * C1-continuous CSM directional shadow handoff, ACES EV100 exposure curve, and lighting hysteresis
 * for Taitung / South-Link (22.60 deg N, 121.00 deg E).
 */
export function solveSolarLunarEphemeris(input: EphemerisSolveInput): SolarLunarEphemerisState {
  const h = wrapHours24(input.timeOfDayHours);
  const dayOfYear = Math.round(clamp(input.dayOfYear ?? DEFAULT_EAST_TAIWAN_DAY_OF_YEAR, 1, 365));
  const lunarPhase01 = clamp(input.lunarPhase01 ?? 0.72, 0, 1);
  const rain = clamp(input.rainIntensity ?? 0, 0, 1);
  const mist = clamp(input.marineMist01 ?? 0.18, 0, 1);
  const tunnel = clamp(input.tunnelDepth01 ?? 0, 0, 1);

  const latRad = TAITUNG_SOUTH_LINK_LAT_DEG * DEG_TO_RAD;
  const sinLat = Math.sin(latRad);
  const cosLat = Math.cos(latRad);

  // Fractional solar year angle gamma (rad)
  const gamma = ((2 * Math.PI) / 365) * (dayOfYear - 1 + (h - 12) / 24);
  // Spencer solar declination (rad)
  const declRad =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);

  // Equation of time (minutes) + 121.00E vs 120.00E (UTC+8) +4 min longitude offset
  const eqTimeMin =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));
  const lonOffsetMin = 4.0 * (TAITUNG_SOUTH_LINK_LON_DEG - 15.0 * TAIWAN_UTC_OFFSET_HOURS);
  const trueSolarTimeHours = h + (eqTimeMin + lonOffsetMin) / 60.0;
  const hourAngleRad = (trueSolarTimeHours - 12.0) * 15.0 * DEG_TO_RAD;

  const sinDecl = Math.sin(declRad);
  const cosDecl = Math.cos(declRad);
  const sinEl = clamp(
    sinLat * sinDecl + cosLat * cosDecl * Math.cos(hourAngleRad),
    -1,
    1,
  );
  const geometricElRad = Math.asin(sinEl);
  const geometricElDeg = geometricElRad * RAD_TO_DEG;
  // Smooth Bennett atmospheric refraction near horizon (+0.54 deg at horizon, smoothly decaying)
  const refractionDeg =
    geometricElDeg > -3.5 && geometricElDeg < 25.0
      ? 0.54 * Math.exp(-Math.max(0, geometricElDeg + 1.5) * 0.24) * smoothstepC1(-3.5, -0.8, geometricElDeg)
      : 0.0;
  const solarElevationDeg = clamp(geometricElDeg + refractionDeg, -90, 90);
  const elRad = solarElevationDeg * DEG_TO_RAD;
  const cosEl = Math.max(1e-6, Math.cos(elRad));

  // Local ENU horizontal coordinates:
  //   East (+X)  = -cos(decl) * sin(H)
  //   North (+Z) =  cos(lat) * sin(decl) - sin(lat) * cos(decl) * cos(H)
  const rawEast = -cosDecl * Math.sin(hourAngleRad);
  const rawNorth = cosLat * sinDecl - sinLat * cosDecl * Math.cos(hourAngleRad);
  const horizNorm = Math.hypot(rawEast, rawNorth) || 1;
  const azSin = rawEast / horizNorm;
  const azCos = rawNorth / horizNorm;
  let solarAzimuthDegFromNorthCw = Math.atan2(azSin, azCos) * RAD_TO_DEG;
  if (solarAzimuthDegFromNorthCw < 0) solarAzimuthDegFromNorthCw += 360;

  // World vector (+X East over Pacific Ocean, +Y Up, +Z North, -Z South)
  const sunDirWorld = normalize3(
    cosEl * azSin,
    Math.sin(elRad),
    cosEl * azCos,
  );

  // Lunar ephemeris: anti-solar offset modulated by lunar phase so nocturnal Pacific coast is bathed in crisp silver moonlight
  const phaseOffsetRad = (0.88 + 0.24 * lunarPhase01) * Math.PI;
  const moonHourAngleRad = hourAngleRad + phaseOffsetRad;
  const moonDeclRad = -declRad * 0.65 + 0.14;
  const sinMoonEl = clamp(
    sinLat * Math.sin(moonDeclRad) + cosLat * Math.cos(moonDeclRad) * Math.cos(moonHourAngleRad),
    -1,
    1,
  );
  const lunarElevationDeg = Math.asin(sinMoonEl) * RAD_TO_DEG;
  const moonElRad = lunarElevationDeg * DEG_TO_RAD;
  const cosMoonEl = Math.max(1e-6, Math.cos(moonElRad));
  const moonRawEast = -Math.cos(moonDeclRad) * Math.sin(moonHourAngleRad);
  const moonRawNorth =
    cosLat * Math.sin(moonDeclRad) - sinLat * Math.cos(moonDeclRad) * Math.cos(moonHourAngleRad);
  const moonHorizNorm = Math.hypot(moonRawEast, moonRawNorth) || 1;
  const moonAzSin = moonRawEast / moonHorizNorm;
  const moonAzCos = moonRawNorth / moonHorizNorm;
  let lunarAzimuthDegFromNorthCw = Math.atan2(moonAzSin, moonAzCos) * RAD_TO_DEG;
  if (lunarAzimuthDegFromNorthCw < 0) lunarAzimuthDegFromNorthCw += 360;
  const moonDirWorld = normalize3(
    cosMoonEl * moonAzSin,
    Math.sin(moonElRad),
    cosMoonEl * moonAzCos,
  );

  // Rayleigh / Mie turbidity & Chappuis-band ozone purple-dusk (18:05-18:45)
  const dayFactor01 = clamp(
    smootherstepC2(-6.0, 14.0, solarElevationDeg) * (1 - rain * 0.18),
    0,
    1,
  );
  const rayleighBetaScale = Number((1.0 + 0.22 * (1 - dayFactor01) - 0.15 * rain).toFixed(5));
  const mieTurbidity = Number((2.05 + mist * 2.35 + rain * 4.10).toFixed(4));
  const mieAnisotropyG = Number(clamp(0.77 + mist * 0.05 + rain * 0.04, 0.72, 0.89).toFixed(4));

  // Chappuis ozone band peaks when optical path traverses stratospheric ozone at solar elevation [-8.5 deg, +3.5 deg]
  const twilightSolarBand =
    smoothstepC1(-10.5, -3.2, solarElevationDeg) * (1.0 - smoothstepC1(0.8, 7.5, solarElevationDeg));
  const isEveningHalf = h >= 12.0;
  // Emphasize iconic East-Taiwan purple dusk (18:05-18:45) while keeping Pacific dawn (05:35-06:15) golden-pink
  const eveningDuskClockBell = isEveningHalf
    ? smoothstepC1(17.75, 18.12, h) * (1.0 - smoothstepC1(18.70, 19.20, h))
    : 0.0;
  const chappuisOzoneWeight = Number(
    clamp(
      (twilightSolarBand * (isEveningHalf ? 0.92 : 0.44) + eveningDuskClockBell * 0.28) *
        (1.0 - rain * 0.55),
      0,
      1,
    ).toFixed(5),
  );
  const purpleDuskIntensity01 = Number(
    clamp(
      (isEveningHalf ? Math.max(twilightSolarBand * 0.95, eveningDuskClockBell * 0.92) : twilightSolarBand * 0.18) *
        (1.0 - rain * 0.48),
      0,
      1,
    ).toFixed(5),
  );

  const morningDawnClockBell = !isEveningHalf
    ? smoothstepC1(5.35, 5.68, h) * (1.0 - smoothstepC1(6.35, 6.95, h))
    : 0.0;
  const pacificSunriseGlow01 = Number(
    clamp(
      Math.max(
        morningDawnClockBell,
        !isEveningHalf
          ? smoothstepC1(-5.5, 0.5, solarElevationDeg) * (1.0 - smoothstepC1(6.5, 14.0, solarElevationDeg))
          : 0,
      ) * (1.0 - rain * 0.65),
      0,
      1,
    ).toFixed(5),
  );

  // Zenith color shifts from deep cobalt-azure at noon -> Chappuis violet-indigo at 18:25 -> nocturnal ink blue at night
  const noonZenith: Vec3Readonly = [0.065, 0.265, 0.640];
  const dawnZenith: Vec3Readonly = [0.160, 0.300, 0.580];
  const purpleDuskZenith: Vec3Readonly = [0.245, 0.115, 0.395];
  const nightZenith: Vec3Readonly = [0.014, 0.026, 0.064];
  let zenith = lerp3(nightZenith, noonZenith, dayFactor01);
  zenith = lerp3(zenith, dawnZenith, pacificSunriseGlow01 * 0.65);
  zenith = lerp3(zenith, purpleDuskZenith, purpleDuskIntensity01 * 0.88);
  const rainZenith: Vec3Readonly = [0.26, 0.31, 0.38];
  const rayleighZenithRgb = lerp3(zenith, rainZenith, rain * (0.22 + 0.48 * dayFactor01));

  // Smooth C1/C2 Sun <-> Moon CSM Directional Caster Handoff (zero jump or derivative kink)
  const sunCsmWeight = smootherstepC2(-8.5, 6.5, solarElevationDeg);
  const moonCsmWeight =
    (1.0 - smootherstepC2(-9.5, 5.0, solarElevationDeg)) * (0.35 + 0.65 * lunarPhase01);

  // Keep directional shadow caster safely elevated (>= 22 deg above horizon) so 3-cascade CSM texels never smear
  const safeSunToSky = normalize3(
    sunDirWorld[0],
    Math.max(0.42, sunDirWorld[1]),
    sunDirWorld[2],
  );
  const safeMoonToSky = normalize3(
    moonDirWorld[0],
    Math.max(0.48, Math.abs(moonDirWorld[1]) * 0.75 + 0.34),
    moonDirWorld[2],
  );
  const moonShare = smoothstepC1(6.5, -11.5, solarElevationDeg);
  // C2-smooth quadratic Bezier celestial arch (sun -> zenith twilight crown -> moon) with zero kink or chord speed spike!
  const zenithCrown: Vec3Readonly = [0.0, 0.96, -0.28];
  const omt = 1.0 - moonShare;
  const w0 = omt * omt;
  const w1 = 2.0 * omt * moonShare;
  const w2 = moonShare * moonShare;
  const blendedToSky = normalize3(
    w0 * safeSunToSky[0] + w1 * zenithCrown[0] + w2 * safeMoonToSky[0],
    w0 * safeSunToSky[1] + w1 * zenithCrown[1] + w2 * safeMoonToSky[1],
    w0 * safeSunToSky[2] + w1 * zenithCrown[2] + w2 * safeMoonToSky[2],
  );
  const activeCsmLightTravelDir = normalize3(
    -blendedToSky[0],
    -blendedToSky[1],
    -blendedToSky[2],
  );

  const activeCsmCaster: 'SUN' | 'MOON' | 'CROSSFADE' =
    sunCsmWeight > 0.02 && moonCsmWeight > 0.02
      ? 'CROSSFADE'
      : sunCsmWeight >= moonCsmWeight
        ? 'SUN'
        : 'MOON';

  const sunPeakIntensity = (2.45 - rain * 1.35) * (1.0 - tunnel * 0.92);
  const moonPeakIntensity = (0.34 - rain * 0.16) * (1.0 - tunnel * 0.92);
  const activeCsmIntensity = Number(
    (sunCsmWeight * sunPeakIntensity + moonCsmWeight * moonPeakIntensity).toFixed(5),
  );

  const noonSunColor: Vec3Readonly = [1.0, 0.97, 0.92];
  const lowSunColor: Vec3Readonly = [1.0, 0.62, 0.34];
  const duskSunColor: Vec3Readonly = [0.92, 0.44, 0.56];
  const moonLightColor: Vec3Readonly = [0.56, 0.68, 0.92];
  const lowSunMix = 1.0 - smoothstepC1(4.0, 26.0, solarElevationDeg);
  let sunColor = lerp3(noonSunColor, lowSunColor, lowSunMix);
  sunColor = lerp3(sunColor, duskSunColor, purpleDuskIntensity01 * 0.62);
  const activeCsmColorRgb = lerp3(sunColor, moonLightColor, moonShare);

  // Continuous ACES EV100 Exposure Curve:
  //   14.2 at high noon (el >= 65 deg) -> 8.5 at civil dusk (~18:25, el ~ -3 deg) -> 3.2 at neon night (el <= -18 deg)
  const nightToDuskT = smootherstepC2(-18.0, -3.1, solarElevationDeg);
  const duskToNoonT = smootherstepC2(-3.1, 68.0, solarElevationDeg);
  let ev100 = 3.2 + (8.5 - 3.2) * nightToDuskT + (14.2 - 8.5) * duskToNoonT;
  ev100 -= rain * (1.35 * dayFactor01 + 0.25);
  ev100 = Number(clamp(ev100, 2.8, 14.6).toFixed(4));

  // Auto-exposure post-ACES multiplier preserving bright daytime contrast, saturated dusk sky, and rich non-crushed neon night
  const acesExposureMultiplier = Number(
    clamp(
      1.04 + (1.0 - dayFactor01) * 0.20 + purpleDuskIntensity01 * 0.08 - tunnel * 0.06,
      0.92,
      1.34,
    ).toFixed(4),
  );

  // Starfield shimmer strictly gated below solar elevation -4.0 deg (0.0 whenever solarElevationDeg >= -4.0)
  const starfieldGate01 =
    solarElevationDeg >= -4.0
      ? 0.0
      : Number(
          clamp(smoothstepC1(-4.0, -10.5, solarElevationDeg) * (1.0 - rain * 0.92), 0, 1).toFixed(5),
        );

  const ambientLuxNormalized01 = Number(
    clamp(
      smootherstepC2(-7.5, 22.0, solarElevationDeg) * (1.0 - rain * 0.34) * (1.0 - tunnel * 0.88),
      0,
      1,
    ).toFixed(5),
  );

  const hysteresis = evaluateLightingHysteresis({
    ambientLuxNormalized01,
    rainIntensity: rain,
    tunnelDepth01: tunnel,
    oncomingTrafficNearby: Boolean(input.oncomingTrafficNearby),
    streetlitCorridor: input.streetlitCorridor ?? true,
    previous: input.previousHysteresis,
  });

  return Object.freeze({
    normalizedHours: Number(h.toFixed(6)),
    latitudeDeg: TAITUNG_SOUTH_LINK_LAT_DEG,
    longitudeDeg: TAITUNG_SOUTH_LINK_LON_DEG,
    dayOfYear,
    solarElevationDeg: Number(solarElevationDeg.toFixed(5)),
    solarAzimuthDegFromNorthCw: Number(solarAzimuthDegFromNorthCw.toFixed(5)),
    sunDirWorld,
    lunarElevationDeg: Number(lunarElevationDeg.toFixed(5)),
    lunarAzimuthDegFromNorthCw: Number(lunarAzimuthDegFromNorthCw.toFixed(5)),
    moonDirWorld,
    lunarPhase01,
    rayleighBetaScale,
    rayleighZenithRgb,
    mieTurbidity,
    mieAnisotropyG,
    chappuisOzoneWeight,
    purpleDuskIntensity01,
    pacificSunriseGlow01,
    dayFactor01,
    ambientLuxNormalized01,
    sunCsmWeight: Number(sunCsmWeight.toFixed(5)),
    moonCsmWeight: Number(moonCsmWeight.toFixed(5)),
    activeCsmCaster,
    activeCsmLightTravelDir,
    activeCsmIntensity,
    activeCsmColorRgb,
    ev100,
    acesExposureMultiplier,
    starfieldGate01,
    hysteresis,
  });
}
