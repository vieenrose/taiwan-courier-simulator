// FILE: src/courier/m14/weather_regime_director.ts
/**
 * Taiwan Courier Simulator (台灣宅配模擬器) — Milestone 14 (v2.4-dev)
 * Module 8: Unified Weather & 24h ToD Preset / Transition Director
 * (`PACIFIC_DAWN`, `CLEAR_NOON`, `GOLDEN_HOUR`, `PURPLE_DUSK`, `RAIN_NEON_NIGHT`,
 * `TYPHOON_SQUALL`, `CAOPU_TUNNEL`) producing a single immutable `M14FrameState`
 * consumed identically by visual shaders, wiper FBO, headlamp/streetlamp pools, and WebAudio DSP.
 * Pure TypeScript — Zero engine, DOM, WebAudio, or Node.js dependencies.
 */

import {
  createDefaultLightingHysteresisState,
  smoothstepC1,
  solveSolarLunarEphemeris,
  type LightingHysteresisState,
  type SolarLunarEphemerisState,
  type Vec3Readonly,
} from './tod_solar_ephemeris.js';
import {
  buildM14SkyUniformPacket,
  type M14SkyUniformPacket,
} from './sky_atmosphere_glsl.js';
import {
  computeWetSurfaceUniforms,
  type WetSurfaceUniformPacket,
} from './wet_puddle_asphalt_glsl.js';
import {
  createInitialWiperKinematicsState,
  stepWiperKinematics,
  type WiperKinematicsState,
  type WiperModeM14,
} from './wiper_rain_fbo_contract.js';
import {
  solveDieselDrivetrainDsp,
  type DieselDrivetrainDspSnapshot,
  type DrivetrainGearCode,
} from './webaudio_diesel_drivetrain_dsp.js';
import {
  solveEnvironmentTunnelDsp,
  type EnvironmentTunnelDspSnapshot,
} from './webaudio_environment_tunnel_dsp.js';
import {
  createInitialDispatchSchedulerState,
  createInitialReverseAlertState,
  stepDispatchCalloutScheduler,
  stepReverseAlertScheduler,
  type DispatchCalloutId,
  type DispatchRadioSchedulerState,
  type ReverseAlertSchedulerState,
  type ReverseCameraPerspective,
} from './dispatch_reverse_cues.js';

export const M14_WEATHER_REGIME_IDS = Object.freeze([
  'PACIFIC_DAWN',
  'CLEAR_NOON',
  'GOLDEN_HOUR',
  'PURPLE_DUSK',
  'RAIN_NEON_NIGHT',
  'TYPHOON_SQUALL',
  'CAOPU_TUNNEL',
] as const);

export type M14WeatherRegimeId = (typeof M14_WEATHER_REGIME_IDS)[number];

export interface WeatherRegimePresetSpec {
  readonly id: M14WeatherRegimeId;
  readonly labelZh: string;
  readonly defaultTodHours: number;
  readonly rainIntensity01: number;
  readonly wetness01: number;
  readonly marineMist01: number;
  readonly windSpeedMps: number;
  readonly tunnelDepth01: number;
  readonly defaultWiperMode: WiperModeM14;
  readonly oceanChoppiness01: number;
  readonly oceanWhitecapFoam01: number;
}

export const M14_WEATHER_REGIME_PRESETS: Readonly<
  Record<M14WeatherRegimeId, WeatherRegimePresetSpec>
> = Object.freeze({
  PACIFIC_DAWN: Object.freeze({
    id: 'PACIFIC_DAWN',
    labelZh: '太平洋破曉晨曦',
    defaultTodHours: 5 + 50 / 60, // 05:50
    rainIntensity01: 0.0,
    wetness01: 0.14,
    marineMist01: 0.46,
    windSpeedMps: 5.2,
    tunnelDepth01: 0.0,
    defaultWiperMode: 'OFF',
    oceanChoppiness01: 0.24,
    oceanWhitecapFoam01: 0.12,
  }),
  CLEAR_NOON: Object.freeze({
    id: 'CLEAR_NOON',
    labelZh: '南迴正午碧海晴空',
    defaultTodHours: 12 + 15 / 60, // 12:15
    rainIntensity01: 0.0,
    wetness01: 0.0,
    marineMist01: 0.18,
    windSpeedMps: 6.0,
    tunnelDepth01: 0.0,
    defaultWiperMode: 'OFF',
    oceanChoppiness01: 0.28,
    oceanWhitecapFoam01: 0.18,
  }),
  GOLDEN_HOUR: Object.freeze({
    id: 'GOLDEN_HOUR',
    labelZh: '太麻里斜陽金暉',
    defaultTodHours: 17 + 15 / 60, // 17:15
    rainIntensity01: 0.0,
    wetness01: 0.04,
    marineMist01: 0.26,
    windSpeedMps: 5.5,
    tunnelDepth01: 0.0,
    defaultWiperMode: 'OFF',
    oceanChoppiness01: 0.25,
    oceanWhitecapFoam01: 0.15,
  }),
  PURPLE_DUSK: Object.freeze({
    id: 'PURPLE_DUSK',
    labelZh: '大武漁港紫暮霞光',
    defaultTodHours: 18 + 25 / 60, // 18:25
    rainIntensity01: 0.0,
    wetness01: 0.36,
    marineMist01: 0.34,
    windSpeedMps: 6.4,
    tunnelDepth01: 0.0,
    defaultWiperMode: 'OFF',
    oceanChoppiness01: 0.32,
    oceanWhitecapFoam01: 0.20,
  }),
  RAIN_NEON_NIGHT: Object.freeze({
    id: 'RAIN_NEON_NIGHT',
    labelZh: '雨夜霓虹騎樓積水',
    defaultTodHours: 21.0, // 21:00
    rainIntensity01: 0.58,
    wetness01: 0.90,
    marineMist01: 0.52,
    windSpeedMps: 11.5,
    tunnelDepth01: 0.0,
    defaultWiperMode: 'LO_1HZ',
    oceanChoppiness01: 0.56,
    oceanWhitecapFoam01: 0.44,
  }),
  TYPHOON_SQUALL: Object.freeze({
    id: 'TYPHOON_SQUALL',
    labelZh: '東台灣颱風暴風雨',
    defaultTodHours: 15.5, // 15:30
    rainIntensity01: 0.95,
    wetness01: 1.0,
    marineMist01: 0.82,
    windSpeedMps: 26.5,
    tunnelDepth01: 0.0,
    defaultWiperMode: 'HI_1_7HZ',
    oceanChoppiness01: 0.96,
    oceanWhitecapFoam01: 0.92,
  }),
  CAOPU_TUNNEL: Object.freeze({
    id: 'CAOPU_TUNNEL',
    labelZh: '草埔森永隧道長隧巡航',
    defaultTodHours: 14.5,
    rainIntensity01: 0.28,
    wetness01: 0.06,
    marineMist01: 0.20,
    windSpeedMps: 8.5,
    tunnelDepth01: 1.0,
    defaultWiperMode: 'OFF',
    oceanChoppiness01: 0.30,
    oceanWhitecapFoam01: 0.18,
  }),
});

export interface OceanAtmosphereCoupling {
  readonly deepWaterAlbedoRgb: Vec3Readonly;
  readonly shallowTurquoiseRgb: Vec3Readonly;
  readonly fresnelHorizonTintRgb: Vec3Readonly;
  readonly choppiness01: number;
  readonly whitecapFoam01: number;
}

export interface AnalyticClusterLightBudget {
  readonly maxActiveDynamicLightsPerCluster: 6;
  readonly extraShadowMaps: 0;
  readonly reverseWorkLampsActive: boolean;
  readonly tunnelLuminairesActive: boolean;
  readonly qilouNeonPoolsActive: boolean;
  readonly streetlampPoolsActive: boolean;
}

export interface M14FrameState {
  readonly regimeId: M14WeatherRegimeId;
  readonly targetRegimeId: M14WeatherRegimeId;
  readonly transitionProgress01: number;
  readonly timeSec: number;
  readonly todHours: number;
  readonly rainIntensity01: number;
  readonly wetness01: number;
  readonly marineMist01: number;
  readonly windSpeedMps: number;
  readonly tunnelDepth01: number;
  readonly wiperMode: WiperModeM14;
  readonly wiperAngleRad: number;
  readonly wiperAngleDeg: number;
  readonly ephemeris: SolarLunarEphemerisState;
  readonly skyUniforms: M14SkyUniformPacket;
  readonly wetSurfaceUniforms: WetSurfaceUniformPacket;
  readonly wiperKinematics: WiperKinematicsState;
  readonly oceanCoupling: OceanAtmosphereCoupling;
  readonly analyticLightBudget: AnalyticClusterLightBudget;
  readonly dieselDsp: DieselDrivetrainDspSnapshot;
  readonly envTunnelDsp: EnvironmentTunnelDspSnapshot;
  readonly reverseAlert: ReverseAlertSchedulerState;
  readonly dispatchRadio: DispatchRadioSchedulerState;
}

export interface WeatherRegimeDirectorState {
  readonly currentRegime: M14WeatherRegimeId;
  readonly targetRegime: M14WeatherRegimeId;
  readonly transitionElapsedSec: number;
  readonly transitionDurationSec: number;
  readonly timeSec: number;
  readonly todHours: number;
  readonly todClockRateMultiplier: number;
  readonly rainIntensity01: number;
  readonly wetness01: number;
  readonly marineMist01: number;
  readonly windSpeedMps: number;
  readonly tunnelDepth01: number;
  readonly manualWiperOverride: WiperModeM14 | null;
  readonly hysteresis: LightingHysteresisState;
  readonly wiperKinematics: WiperKinematicsState;
  readonly reverseAlert: ReverseAlertSchedulerState;
  readonly dispatchRadio: DispatchRadioSchedulerState;
  readonly lastFrame: M14FrameState;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

/** Parse `?tod=<HH:MM>` / `?weather=<PRESET>` / `?tunnel=1` URL query strings cleanly without DOM dependencies. */
export function parseM14UrlOverrides(queryString: string): {
  readonly todHours: number | null;
  readonly weatherRegime: M14WeatherRegimeId | null;
  readonly forceTunnel: boolean;
} {
  const clean = queryString.startsWith('?') ? queryString.slice(1) : queryString;
  let todHours: number | null = null;
  let weatherRegime: M14WeatherRegimeId | null = null;
  let forceTunnel = false;

  if (!clean) {
    return Object.freeze({ todHours, weatherRegime, forceTunnel });
  }

  for (const part of clean.split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    const rawK = eq >= 0 ? part.slice(0, eq) : part;
    const rawV = eq >= 0 ? decodeURIComponent(part.slice(eq + 1)) : '';
    const key = rawK.trim().toLowerCase();
    const val = rawV.trim();

    if (key === 'tod' && val) {
      if (val.includes(':')) {
        const [hhStr, mmStr] = val.split(':');
        const hh = Number(hhStr);
        const mm = Number(mmStr ?? '0');
        if (Number.isFinite(hh) && Number.isFinite(mm)) {
          todHours = (((hh + mm / 60) % 24) + 24) % 24;
        }
      } else {
        const num = Number(val);
        if (Number.isFinite(num)) {
          todHours = (((num) % 24) + 24) % 24;
        }
      }
    } else if (key === 'weather' && val) {
      const upper = val.toUpperCase() as M14WeatherRegimeId;
      if ((M14_WEATHER_REGIME_IDS as readonly string[]).includes(upper)) {
        weatherRegime = upper;
      }
    } else if (key === 'tunnel') {
      if (val === '1' || val.toLowerCase() === 'true') {
        forceTunnel = true;
      }
    }
  }

  if (forceTunnel && weatherRegime === null) {
    weatherRegime = 'CAOPU_TUNNEL';
  }

  return Object.freeze({ todHours, weatherRegime, forceTunnel });
}

export function cycleM14WeatherPreset(
  current: M14WeatherRegimeId,
  direction: 1 | -1 = 1,
): M14WeatherRegimeId {
  const idx = M14_WEATHER_REGIME_IDS.indexOf(current);
  const nextIdx =
    (idx + direction + M14_WEATHER_REGIME_IDS.length) % M14_WEATHER_REGIME_IDS.length;
  return M14_WEATHER_REGIME_IDS[nextIdx]!;
}

export interface DirectorVehicleStepInput {
  readonly dtSec: number;
  readonly targetRegime?: M14WeatherRegimeId;
  readonly transitionDurationSec?: number;
  readonly overrideTodHours?: number | null;
  readonly overrideRain01?: number | null;
  readonly overrideWetness01?: number | null;
  readonly overrideTunnelDepth01?: number | null;
  readonly overrideWiperMode?: WiperModeM14 | null;
  readonly rpm?: number;
  readonly throttle01?: number;
  readonly load01?: number;
  readonly exhaustBrakeStalkActive?: boolean;
  readonly gear?: DrivetrainGearCode;
  readonly perspective?: ReverseCameraPerspective;
  readonly speedKmh?: number;
  readonly elevationM?: number;
  readonly shorelineDistanceM?: number;
  readonly roadCenterXZ?: readonly [number, number];
  readonly roadTangentXZ?: readonly [number, number];
  readonly roadHalfWidthM?: number;
  readonly requestedDispatchCalloutId?: DispatchCalloutId | null;
}

function buildFrameFromScalars(params: {
  readonly regimeId: M14WeatherRegimeId;
  readonly targetRegimeId: M14WeatherRegimeId;
  readonly transitionProgress01: number;
  readonly timeSec: number;
  readonly todHours: number;
  readonly rainIntensity01: number;
  readonly wetness01: number;
  readonly marineMist01: number;
  readonly windSpeedMps: number;
  readonly tunnelDepth01: number;
  readonly choppiness01: number;
  readonly whitecapFoam01: number;
  readonly wiperMode: WiperModeM14;
  readonly wiperKinematics: WiperKinematicsState;
  readonly prevHysteresis: LightingHysteresisState;
  readonly prevTurboSpool01?: number;
  readonly prevReverseAlert: ReverseAlertSchedulerState;
  readonly prevDispatchRadio: DispatchRadioSchedulerState;
  readonly stepInput: DirectorVehicleStepInput;
}): M14FrameState {
  const ephemeris = solveSolarLunarEphemeris({
    timeOfDayHours: params.todHours,
    rainIntensity: params.rainIntensity01,
    marineMist01: params.marineMist01,
    tunnelDepth01: params.tunnelDepth01,
    previousHysteresis: params.prevHysteresis,
  });

  const skyUniforms = buildM14SkyUniformPacket({
    ephemeris,
    rainIntensity: params.rainIntensity01,
    marineMist01: params.marineMist01,
    timeSec: params.timeSec,
  });

  const isNightNeon = ephemeris.hysteresis.qilouSignboxesOn && ephemeris.dayFactor01 < 0.25;
  const puddleReflect: readonly [number, number, number] = isNightNeon
    ? [
        skyUniforms.uHorizonScatterRgb[0] * 0.55 + 0.36,
        skyUniforms.uHorizonScatterRgb[1] * 0.55 + 0.26,
        skyUniforms.uHorizonScatterRgb[2] * 0.55 + 0.22,
      ]
    : skyUniforms.uHorizonScatterRgb;

  const wetSurfaceUniforms = computeWetSurfaceUniforms({
    wetness01: params.wetness01,
    rainIntensity01: params.rainIntensity01,
    timeSec: params.timeSec,
    roadHalfWidthM: params.stepInput.roadHalfWidthM ?? 4.8,
    roadCenterXZ: params.stepInput.roadCenterXZ ?? [0, 0],
    roadTangentXZ: params.stepInput.roadTangentXZ ?? [0, 1],
    puddleSkyReflectRgb: puddleReflect,
  });

  const day = ephemeris.dayFactor01;
  const squallGrey = params.rainIntensity01 * 0.55;
  const oceanCoupling: OceanAtmosphereCoupling = Object.freeze({
    deepWaterAlbedoRgb: Object.freeze([
      Number(lerp(0.015, lerp(0.035, 0.12, squallGrey), day).toFixed(4)),
      Number(lerp(0.035, lerp(0.190, 0.20, squallGrey), day).toFixed(4)),
      Number(lerp(0.075, lerp(0.390, 0.25, squallGrey), day).toFixed(4)),
    ] as const),
    shallowTurquoiseRgb: Object.freeze([
      Number(lerp(0.025, lerp(0.080, 0.18, squallGrey), day).toFixed(4)),
      Number(lerp(0.065, lerp(0.410, 0.28, squallGrey), day).toFixed(4)),
      Number(lerp(0.095, lerp(0.480, 0.32, squallGrey), day).toFixed(4)),
    ] as const),
    fresnelHorizonTintRgb: skyUniforms.uHorizonScatterRgb,
    choppiness01: Number(params.choppiness01.toFixed(4)),
    whitecapFoam01: Number(params.whitecapFoam01.toFixed(4)),
  });

  const gear = params.stepInput.gear ?? 'D';
  const perspective = params.stepInput.perspective ?? '1P_CAB';

  const analyticLightBudget: AnalyticClusterLightBudget = Object.freeze({
    maxActiveDynamicLightsPerCluster: 6,
    extraShadowMaps: 0,
    reverseWorkLampsActive: gear === 'R',
    tunnelLuminairesActive: params.tunnelDepth01 > 0.08,
    qilouNeonPoolsActive: ephemeris.hysteresis.qilouSignboxesOn,
    streetlampPoolsActive: ephemeris.hysteresis.streetlampsOn,
  });

  const dieselDsp = solveDieselDrivetrainDsp({
    rpm: params.stepInput.rpm ?? 1450,
    throttle01: params.stepInput.throttle01 ?? 0.35,
    load01: params.stepInput.load01,
    stalkActive: Boolean(params.stepInput.exhaustBrakeStalkActive),
    gear,
    prevTurboSpool01: params.prevTurboSpool01,
    dtSec: Math.max(0.001, params.stepInput.dtSec),
  });

  const envTunnelDsp = solveEnvironmentTunnelDsp({
    timeOfDayHours: params.todHours,
    rainIntensity01: params.rainIntensity01,
    windSpeedMps: params.windSpeedMps,
    wiperStrokePhase01: params.wiperKinematics.strokePhase01,
    wiperReversalImpulse01: params.wiperKinematics.reversalImpulse01,
    wiperActive: params.wiperMode !== 'OFF',
    tunnelDepth01: params.tunnelDepth01,
    elevationM: params.stepInput.elevationM ?? 24,
    shorelineDistanceM: params.stepInput.shorelineDistanceM ?? 45,
    vehicleSpeedKmh: params.stepInput.speedKmh ?? 52,
  });

  const reverseAlert = stepReverseAlertScheduler(
    params.prevReverseAlert,
    gear,
    perspective,
    params.stepInput.dtSec,
  );

  const dispatchRadio = stepDispatchCalloutScheduler(
    params.prevDispatchRadio,
    params.stepInput.dtSec,
    params.stepInput.requestedDispatchCalloutId,
  );

  return Object.freeze({
    regimeId: params.regimeId,
    targetRegimeId: params.targetRegimeId,
    transitionProgress01: Number(params.transitionProgress01.toFixed(5)),
    timeSec: Number(params.timeSec.toFixed(4)),
    todHours: ephemeris.normalizedHours,
    rainIntensity01: Number(params.rainIntensity01.toFixed(5)),
    wetness01: Number(params.wetness01.toFixed(5)),
    marineMist01: Number(params.marineMist01.toFixed(5)),
    windSpeedMps: Number(params.windSpeedMps.toFixed(3)),
    tunnelDepth01: Number(params.tunnelDepth01.toFixed(5)),
    wiperMode: params.wiperMode,
    wiperAngleRad: params.wiperKinematics.sweepRad,
    wiperAngleDeg: params.wiperKinematics.sweepDeg,
    ephemeris,
    skyUniforms,
    wetSurfaceUniforms,
    wiperKinematics: params.wiperKinematics,
    oceanCoupling,
    analyticLightBudget,
    dieselDsp,
    envTunnelDsp,
    reverseAlert,
    dispatchRadio,
  });
}

export function createWeatherRegimeDirectorState(
  initialRegime: M14WeatherRegimeId = 'CLEAR_NOON',
  opts?: {
    readonly todHoursOverride?: number | null;
    readonly todClockRateMultiplier?: number;
  },
): WeatherRegimeDirectorState {
  const preset = M14_WEATHER_REGIME_PRESETS[initialRegime];
  const todHours =
    opts?.todHoursOverride !== undefined && opts.todHoursOverride !== null
      ? (((opts.todHoursOverride % 24) + 24) % 24)
      : preset.defaultTodHours;
  const wiperKin = createInitialWiperKinematicsState(preset.defaultWiperMode);
  const hyst = createDefaultLightingHysteresisState();
  const rev = createInitialReverseAlertState();
  const disp = createInitialDispatchSchedulerState();

  const frame = buildFrameFromScalars({
    regimeId: initialRegime,
    targetRegimeId: initialRegime,
    transitionProgress01: 1.0,
    timeSec: 0,
    todHours,
    rainIntensity01: preset.rainIntensity01,
    wetness01: preset.wetness01,
    marineMist01: preset.marineMist01,
    windSpeedMps: preset.windSpeedMps,
    tunnelDepth01: preset.tunnelDepth01,
    choppiness01: preset.oceanChoppiness01,
    whitecapFoam01: preset.oceanWhitecapFoam01,
    wiperMode: preset.defaultWiperMode,
    wiperKinematics: wiperKin,
    prevHysteresis: hyst,
    prevReverseAlert: rev,
    prevDispatchRadio: disp,
    stepInput: { dtSec: 0 },
  });

  return Object.freeze({
    currentRegime: initialRegime,
    targetRegime: initialRegime,
    transitionElapsedSec: 1.0,
    transitionDurationSec: 1.0,
    timeSec: 0,
    todHours: frame.todHours,
    todClockRateMultiplier: clamp(opts?.todClockRateMultiplier ?? 0, 0, 3600),
    rainIntensity01: preset.rainIntensity01,
    wetness01: preset.wetness01,
    marineMist01: preset.marineMist01,
    windSpeedMps: preset.windSpeedMps,
    tunnelDepth01: preset.tunnelDepth01,
    manualWiperOverride: null,
    hysteresis: frame.ephemeris.hysteresis,
    wiperKinematics: frame.wiperKinematics,
    reverseAlert: frame.reverseAlert,
    dispatchRadio: frame.dispatchRadio,
    lastFrame: frame,
  });
}

export function stepWeatherRegimeDirector(
  prev: WeatherRegimeDirectorState,
  input: DirectorVehicleStepInput,
): WeatherRegimeDirectorState {
  const dt = clamp(input.dtSec, 0, 1.0);
  const timeSec = prev.timeSec + dt;

  let currentRegime = prev.currentRegime;
  let targetRegime = prev.targetRegime;
  let transitionElapsedSec = prev.transitionElapsedSec;
  let transitionDurationSec = Math.max(0.05, input.transitionDurationSec ?? prev.transitionDurationSec);

  if (input.targetRegime && input.targetRegime !== prev.targetRegime) {
    currentRegime = prev.targetRegime;
    targetRegime = input.targetRegime;
    transitionDurationSec = Math.max(0.05, input.transitionDurationSec ?? 2.5);
    transitionElapsedSec = Math.min(transitionDurationSec, dt);
  } else {
    transitionElapsedSec = Math.min(transitionDurationSec, transitionElapsedSec + dt);
  }

  const rawProgress = clamp(transitionElapsedSec / transitionDurationSec, 0, 1);
  const blend = smoothstepC1(0, 1, rawProgress);
  if (rawProgress >= 1) {
    currentRegime = targetRegime;
  }

  const srcP = M14_WEATHER_REGIME_PRESETS[currentRegime];
  const dstP = M14_WEATHER_REGIME_PRESETS[targetRegime];

  // Shortest-arc 24h clock interpolation when crossfading presets, or continuous clock advance
  let todHours = prev.todHours;
  if (input.overrideTodHours !== undefined && input.overrideTodHours !== null) {
    todHours = (((input.overrideTodHours % 24) + 24) % 24);
  } else if (currentRegime !== targetRegime) {
    let deltaH = dstP.defaultTodHours - srcP.defaultTodHours;
    if (deltaH > 12) deltaH -= 24;
    if (deltaH < -12) deltaH += 24;
    todHours = (((srcP.defaultTodHours + deltaH * blend) % 24) + 24) % 24;
  } else if (prev.todClockRateMultiplier > 0) {
    todHours = (((prev.todHours + (dt * prev.todClockRateMultiplier) / 3600.0) % 24) + 24) % 24;
  }

  const rainIntensity01 =
    input.overrideRain01 !== undefined && input.overrideRain01 !== null
      ? clamp(input.overrideRain01, 0, 1)
      : lerp(srcP.rainIntensity01, dstP.rainIntensity01, blend);

  const wetness01 =
    input.overrideWetness01 !== undefined && input.overrideWetness01 !== null
      ? clamp(input.overrideWetness01, 0, 1)
      : lerp(srcP.wetness01, dstP.wetness01, blend);

  const tunnelDepth01 =
    input.overrideTunnelDepth01 !== undefined && input.overrideTunnelDepth01 !== null
      ? clamp(input.overrideTunnelDepth01, 0, 1)
      : lerp(srcP.tunnelDepth01, dstP.tunnelDepth01, blend);

  const marineMist01 = lerp(srcP.marineMist01, dstP.marineMist01, blend);
  const windSpeedMps = lerp(srcP.windSpeedMps, dstP.windSpeedMps, blend);
  const choppiness01 = lerp(srcP.oceanChoppiness01, dstP.oceanChoppiness01, blend);
  const whitecapFoam01 = lerp(srcP.oceanWhitecapFoam01, dstP.oceanWhitecapFoam01, blend);

  const manualWiperOverride =
    input.overrideWiperMode !== undefined ? input.overrideWiperMode : prev.manualWiperOverride;
  const activeWiperMode: WiperModeM14 =
    manualWiperOverride ??
    (blend >= 0.5 ? dstP.defaultWiperMode : srcP.defaultWiperMode);

  const nextWiperKin = stepWiperKinematics(prev.wiperKinematics, activeWiperMode, dt);

  const frame = buildFrameFromScalars({
    regimeId: currentRegime,
    targetRegimeId: targetRegime,
    transitionProgress01: blend,
    timeSec,
    todHours,
    rainIntensity01,
    wetness01,
    marineMist01,
    windSpeedMps,
    tunnelDepth01,
    choppiness01,
    whitecapFoam01,
    wiperMode: activeWiperMode,
    wiperKinematics: nextWiperKin,
    prevHysteresis: prev.hysteresis,
    prevTurboSpool01: prev.lastFrame.dieselDsp.turboSpool01,
    prevReverseAlert: prev.reverseAlert,
    prevDispatchRadio: prev.dispatchRadio,
    stepInput: input,
  });

  return Object.freeze({
    currentRegime,
    targetRegime,
    transitionElapsedSec,
    transitionDurationSec,
    timeSec,
    todHours: frame.todHours,
    todClockRateMultiplier: prev.todClockRateMultiplier,
    rainIntensity01: frame.rainIntensity01,
    wetness01: frame.wetness01,
    marineMist01: frame.marineMist01,
    windSpeedMps: frame.windSpeedMps,
    tunnelDepth01: frame.tunnelDepth01,
    manualWiperOverride,
    hysteresis: frame.ephemeris.hysteresis,
    wiperKinematics: frame.wiperKinematics,
    reverseAlert: frame.reverseAlert,
    dispatchRadio: frame.dispatchRadio,
    lastFrame: frame,
  });
}
