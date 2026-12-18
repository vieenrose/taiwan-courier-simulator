/**
 * Phase 10: East Taiwan Dynamic Weather State Machine.
 *
 * Pure TypeScript (zero DOM/Babylon dependencies) shared by the render
 * pipeline, weather/rain overlay, audio layer and unit tests.
 *
 * Four East Taiwan coastal/rift-valley weather states:
 *   clear            — 晴空萬里   Clear Sky (dry, crisp Pacific visibility)
 *   coastal_mist     — 海岸薄霧   Coastal Mist (sea/mountain mist fog, damp road)
 *   light_drizzle    — 輕微細雨   Light Drizzle (fine rain, wet sheen building)
 *   pacific_downpour — 太平洋暴雨 Pacific Downpour (heavy coastal squall)
 *
 * Transitions are smooth, and road/concrete wetness follows a gradual
 * post-rain drying curve (wetness persists then evaporates slowly).
 */

export type WeatherStateId = "clear" | "coastal_mist" | "light_drizzle" | "pacific_downpour";

export interface WeatherStateDef {
  readonly id: WeatherStateId;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly shortZh: string;
  readonly shortEn: string;
  /** Target rain visual intensity [0..1]. */
  readonly rainTarget: number;
  /** Target mist/fog density factor [0..1]. */
  readonly mistTarget: number;
  /** Fog density multiplier when fully settled (relative to dry baseline). */
  readonly fogMultiplier: number;
  /** Target surface wetness [0..1] (drives wet PBR roughness & clearcoat). */
  readonly wetnessTarget: number;
  /** Wind slant factor [0..1] (rain curtain angle + wiper rhythm ambience). */
  readonly wind: number;
  /** Pacific sea mist / salt spray contribution [0..1]. */
  readonly seaMist: number;
  /** Dashboard/forecast icon. */
  readonly icon: string;
}

export const WEATHER_STATES: readonly WeatherStateDef[] = Object.freeze([
  {
    id: "clear",
    nameZh: "晴空萬里",
    nameEn: "Clear Sky",
    shortZh: "晴朗",
    shortEn: "Clear",
    rainTarget: 0,
    mistTarget: 0,
    fogMultiplier: 1.0,
    wetnessTarget: 0,
    wind: 0.12,
    seaMist: 0.04,
    icon: "☀",
  },
  {
    id: "coastal_mist",
    nameZh: "海岸薄霧",
    nameEn: "Coastal Mist",
    shortZh: "薄霧",
    shortEn: "Mist",
    rainTarget: 0.05,
    mistTarget: 0.82,
    fogMultiplier: 2.35,
    wetnessTarget: 0.34,
    wind: 0.26,
    seaMist: 0.92,
    icon: "🌫",
  },
  {
    id: "light_drizzle",
    nameZh: "輕微細雨",
    nameEn: "Light Drizzle",
    shortZh: "細雨",
    shortEn: "Drizzle",
    rainTarget: 0.36,
    mistTarget: 0.42,
    fogMultiplier: 1.78,
    wetnessTarget: 0.60,
    wind: 0.48,
    seaMist: 0.52,
    icon: "🌦",
  },
  {
    id: "pacific_downpour",
    nameZh: "太平洋暴雨",
    nameEn: "Pacific Downpour",
    shortZh: "暴雨",
    shortEn: "Downpour",
    rainTarget: 0.92,
    mistTarget: 0.30,
    fogMultiplier: 2.15,
    wetnessTarget: 1.0,
    wind: 1.0,
    seaMist: 0.72,
    icon: "🌧",
  },
]);

export const WEATHER_STATE_ORDER: readonly WeatherStateId[] = Object.freeze([
  "clear",
  "coastal_mist",
  "light_drizzle",
  "pacific_downpour",
]);

export const WEATHER_AUTO_CYCLE_INTERVAL_SEC = 95;

export function isWeatherStateId(v: unknown): v is WeatherStateId {
  return v === "clear" || v === "coastal_mist" || v === "light_drizzle" || v === "pacific_downpour";
}

export function getWeatherStateDef(id: WeatherStateId): WeatherStateDef {
  return WEATHER_STATES.find((w) => w.id === id) ?? WEATHER_STATES[0];
}

export function weatherStateLabelZh(id: WeatherStateId): string {
  const d = getWeatherStateDef(id);
  return `${d.icon} ${d.nameZh}`;
}

export interface WeatherControllerState {
  stateId: WeatherStateId;
  /** Current smoothly-blended rain intensity [0..1]. */
  rain: number;
  targetRain: number;
  /** Current mist/fog layer [0..1]. */
  mist: number;
  targetMist: number;
  /** Current fog density multiplier. */
  fogMultiplier: number;
  targetFogMultiplier: number;
  /** Current road/concrete surface wetness [0..1]. */
  wetness: number;
  /** Target wetness of active weather state. */
  wetnessTarget: number;
  /** Smoothed wind slant [0..1]. */
  wind: number;
  /** Pacific sea-mist exposure [0..1]. */
  seaMist: number;
  /** Elapsed seconds in current state (auto-cycle clock). */
  stateElapsedSec: number;
  autoCycle: boolean;
  autoCycleIndex: number;
  transitionCount: number;
}

export function createWeatherControllerState(initial: WeatherStateId = "clear", instant = true): WeatherControllerState {
  const def = getWeatherStateDef(initial);
  const idx = Math.max(0, WEATHER_STATE_ORDER.indexOf(initial));
  return {
    stateId: def.id,
    rain: instant ? def.rainTarget : 0,
    targetRain: def.rainTarget,
    mist: instant ? def.mistTarget : 0,
    targetMist: def.mistTarget,
    fogMultiplier: instant ? def.fogMultiplier : 1,
    targetFogMultiplier: def.fogMultiplier,
    wetness: instant ? def.wetnessTarget : 0,
    wetnessTarget: def.wetnessTarget,
    wind: def.wind,
    seaMist: def.seaMist,
    stateElapsedSec: 0,
    autoCycle: false,
    autoCycleIndex: idx,
    transitionCount: 0,
  };
}

/**
 * Pure wet-surface drying/wetting curve (also exported for unit tests).
 *  - Wetting while rain falls is fairly quick (runoff hides pores).
 *  - Once rainfall stops, wetness persists and decays gradually (asphalt/concrete
 *    retains a damp film for tens of seconds before returning to dry roughness).
 */
export function stepSurfaceWetness(current: number, target: number, rainNow: number, dt: number): number {
  const cur = Math.max(0, Math.min(1, Number.isFinite(current) ? current : 0));
  const tgt = Math.max(0, Math.min(1, Number.isFinite(target) ? target : 0));
  const r = Math.max(0, Math.min(1, Number.isFinite(rainNow) ? rainNow : 0));
  const step = Math.max(0, Math.min(0.2, Number.isFinite(dt) ? dt : 0));
  if (step <= 0) return cur;
  if (tgt > cur) {
    // Wetting: quick during rain, slower in mist-only damp air.
    const k = r > 0.05 ? 0.78 : 0.14;
    return Math.min(1, cur + (tgt - cur) * Math.min(1, step * k));
  }
  if (tgt < cur) {
    if (r > 0.08) {
      // Still raining lighter: evaporation is slow while drizzle persists.
      return Math.max(tgt, cur - (cur - tgt) * Math.min(1, step * 0.055));
    }
    // Post-rain drying curve: ~35–50 s time constant, gradual tail.
    const dryRate = 0.006 + cur * 0.030;
    return Math.max(tgt, cur - step * dryRate);
  }
  return cur;
}

/** Smooth a value toward target with an exponential time constant. */
function approach(current: number, target: number, rate: number, dt: number): number {
  return current + (target - current) * Math.min(1, dt * rate);
}

export function setWeatherState(
  state: WeatherControllerState,
  id: WeatherStateId,
  instant = false,
): WeatherControllerState {
  if (!isWeatherStateId(id)) return state;
  const def = getWeatherStateDef(id);
  if (state.stateId !== id) {
    state.stateId = id;
    state.transitionCount++;
    state.stateElapsedSec = 0;
  }
  state.autoCycleIndex = Math.max(0, WEATHER_STATE_ORDER.indexOf(id));
  state.targetRain = def.rainTarget;
  state.targetMist = def.mistTarget;
  state.targetFogMultiplier = def.fogMultiplier;
  state.wetnessTarget = def.wetnessTarget;
  state.wind = def.wind;
  state.seaMist = def.seaMist;
  if (instant) {
    state.rain = def.rainTarget;
    state.mist = def.mistTarget;
    state.fogMultiplier = def.fogMultiplier;
    state.wetness = def.wetnessTarget;
  }
  return state;
}

/**
 * Legacy direct rain override (`setRainIntensity` / F6 toggle). Applies
 * immediately to preserve Phase-5 contracts while updating the weather state
 * label/wetness coherently.
 */
export function setRainIntensityImmediate(state: WeatherControllerState, intensity: number): WeatherControllerState {
  const v = Math.max(0, Math.min(1, Number.isFinite(intensity) ? intensity : 0));
  const id: WeatherStateId = v <= 0.01 ? "clear" : v < 0.5 ? "light_drizzle" : "pacific_downpour";
  const def = getWeatherStateDef(id);
  if (state.stateId !== id) {
    state.stateId = id;
    state.transitionCount++;
    state.stateElapsedSec = 0;
  }
  state.autoCycleIndex = Math.max(0, WEATHER_STATE_ORDER.indexOf(id));
  state.rain = v;
  state.targetRain = v;
  state.mist = def.mistTarget * Math.min(1, v * 1.4);
  state.targetMist = state.mist;
  state.fogMultiplier = 1 + (def.fogMultiplier - 1) * Math.min(1, v * 1.2);
  state.targetFogMultiplier = state.fogMultiplier;
  state.wetness = v;
  state.wetnessTarget = v;
  state.wind = 0.12 + v * 0.88;
  state.seaMist = def.seaMist;
  return state;
}

/** Advance the weather state machine by `dt` real seconds (0 when paused). */
export function stepWeather(
  state: WeatherControllerState,
  dt: number,
  opts?: { autoCycleEnabled?: boolean; cycleIntervalSec?: number; allowAutoCycle?: boolean },
): WeatherControllerState {
  const safeDt = Math.max(0, Math.min(0.25, Number.isFinite(dt) ? dt : 0));
  if (safeDt <= 0) return state;

  // Auto-cycle through East Taiwan weather states while driving.
  const autoEnabled = opts?.autoCycleEnabled ?? state.autoCycle;
  if (opts?.autoCycleEnabled !== undefined) state.autoCycle = autoEnabled;
  if (autoEnabled && opts?.allowAutoCycle !== false) {
    state.stateElapsedSec += safeDt;
    const interval = opts?.cycleIntervalSec ?? WEATHER_AUTO_CYCLE_INTERVAL_SEC;
    if (state.stateElapsedSec >= interval) {
      const nextIdx = (state.autoCycleIndex + 1) % WEATHER_STATE_ORDER.length;
      setWeatherState(state, WEATHER_STATE_ORDER[nextIdx], false);
      state.stateElapsedSec = 0;
    }
  } else if (!autoEnabled) {
    state.stateElapsedSec = Math.max(0, state.stateElapsedSec);
  }

  // Smooth rain/fog/mist transitions (≈1.3–2.4 s to settle, never a hard pop).
  state.rain = approach(state.rain, state.targetRain, 1.85, safeDt);
  state.mist = approach(state.mist, state.targetMist, 1.35, safeDt);
  state.fogMultiplier = approach(state.fogMultiplier, state.targetFogMultiplier, 1.15, safeDt);
  state.wetness = stepSurfaceWetness(state.wetness, state.wetnessTarget, state.rain, safeDt);

  if (Math.abs(state.rain - state.targetRain) < 0.0008) state.rain = state.targetRain;
  if (Math.abs(state.mist - state.targetMist) < 0.0008) state.mist = state.targetMist;
  if (Math.abs(state.fogMultiplier - state.targetFogMultiplier) < 0.0008) state.fogMultiplier = state.targetFogMultiplier;
  // Hard floor to fully dry eventually.
  if (state.wetness < 0.002 && state.wetnessTarget <= 0.001) state.wetness = 0;
  return state;
}

export interface WeatherVisualState {
  stateId: WeatherStateId;
  nameZh: string;
  nameEn: string;
  icon: string;
  rainIntensity: number;
  targetRainIntensity: number;
  wetness: number;
  mist: number;
  fogMultiplier: number;
  wind: number;
  seaMist: number;
  autoCycle: boolean;
  autoCycleProgress: number;
  transitioning: boolean;
}

export function getWeatherVisualState(state: WeatherControllerState): WeatherVisualState {
  const def = getWeatherStateDef(state.stateId);
  const transitioning =
    Math.abs(state.rain - state.targetRain) > 0.01 ||
    Math.abs(state.mist - state.targetMist) > 0.01 ||
    Math.abs(state.wetness - state.wetnessTarget) > 0.03;
  return {
    stateId: state.stateId,
    nameZh: def.nameZh,
    nameEn: def.nameEn,
    icon: def.icon,
    rainIntensity: +state.rain.toFixed(3),
    targetRainIntensity: +state.targetRain.toFixed(3),
    wetness: +state.wetness.toFixed(3),
    mist: +state.mist.toFixed(3),
    fogMultiplier: +state.fogMultiplier.toFixed(3),
    wind: +state.wind.toFixed(3),
    seaMist: +state.seaMist.toFixed(3),
    autoCycle: state.autoCycle,
    autoCycleProgress: Math.min(1, state.stateElapsedSec / WEATHER_AUTO_CYCLE_INTERVAL_SEC),
    transitioning,
  };
}
