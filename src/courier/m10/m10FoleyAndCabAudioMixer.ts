/**
 * Taiwan Courier Simulator (台灣宅配模擬器) v1.3-dev — Milestone 10
 * Deterministic Foley Synth Recipes (14 cues), 16-Voice Budget Pool,
 * 1P Cab Interior Low-Pass vs On-Foot Open-Air Mixer, Ducking & Autoplay State Machine.
 */

import {
  AUDIO_BUS_IDS,
  FOLEY_CUE_IDS,
  MAX_ACTIVE_VOICES,
  type AcousticTelemetrySnapshot,
  type ActiveFoleyVoice,
  type AudioBusId,
  type AudioBusSettings,
  type AudioPresetId,
  type AudioSceneMode,
  type AutoplayUnlockStage,
  type EngineSynthSnapshot,
  type FoleyCueId,
  type FoleyCueRecipe,
  type ListenerPerspective,
  type VoicePoolState,
  type WeatherReeferSynthSnapshot,
} from './m10Types.ts';

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) {
    return min;
  }
  return val < min ? min : val > max ? max : val;
}

function round4(val: number): number {
  return Math.round(val * 10000) / 10000;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

export const CAB_CLOSED_LOWPASS_HZ = 1350 as const;
export const CAB_WINDOW_AJAR_LOWPASS_HZ = 4200 as const;
export const ON_FOOT_OPEN_AIR_LOWPASS_HZ = 18000 as const;

export const LOBBY_DUCKING_GAIN = 0.28 as const;
export const PAUSED_DUCKING_GAIN = 0 as const;
export const ACTIVE_SCENE_GAIN = 1.0 as const;

/**
 * Complete deterministic procedural synthesis recipes for all 14 Milestone 10 Foley cues.
 */
export const FOLEY_CUE_RECIPES: Readonly<Record<FoleyCueId, FoleyCueRecipe>> = {
  pda_scan: {
    cueId: 'pda_scan',
    labelZh: '掃描條碼成功提示音',
    targetBus: 'ui',
    priority: 9,
    exteriorOrigin: false,
    peakGain: 0.72,
    oscillator: { waveform: 'sine', startHz: 1760, endHz: 2640, pitchExponent: 1.0 },
    noiseFilter: { color: 'white', noiseMix01: 0.04, filterMode: 'bandpass', centerHz: 2400, qFactor: 4.5 },
    envelope: { attackMs: 4, decayMs: 45, sustainLevel01: 0.35, releaseMs: 46, durationMs: 95 },
  },
  pda_error: {
    cueId: 'pda_error',
    labelZh: '掃描條碼異常警示音',
    targetBus: 'ui',
    priority: 10,
    exteriorOrigin: false,
    peakGain: 0.78,
    oscillator: { waveform: 'square', startHz: 420, endHz: 280, pitchExponent: 1.2 },
    noiseFilter: { color: 'pink', noiseMix01: 0.08, filterMode: 'lowpass', centerHz: 1100, qFactor: 1.4 },
    envelope: { attackMs: 5, decayMs: 110, sustainLevel01: 0.55, releaseMs: 105, durationMs: 220 },
  },
  blinker_tick: {
    cueId: 'blinker_tick',
    labelZh: '方向燈繼電器滴答聲',
    targetBus: 'foley',
    priority: 5,
    exteriorOrigin: false,
    peakGain: 0.42,
    oscillator: { waveform: 'triangle', startHz: 1150, endHz: 620, pitchExponent: 2.0 },
    noiseFilter: { color: 'white', noiseMix01: 0.48, filterMode: 'bandpass', centerHz: 1950, qFactor: 3.8 },
    envelope: { attackMs: 1, decayMs: 16, sustainLevel01: 0.05, releaseMs: 15, durationMs: 32 },
  },
  wiper_sweep: {
    cueId: 'wiper_sweep',
    labelZh: '雨刷膠條刮水掃掠聲',
    targetBus: 'weather',
    priority: 4,
    exteriorOrigin: true,
    peakGain: 0.38,
    oscillator: { waveform: 'sine', startHz: 145, endHz: 210, pitchExponent: 0.9 },
    noiseFilter: { color: 'pink', noiseMix01: 0.82, filterMode: 'bandpass', centerHz: 1280, qFactor: 1.9 },
    envelope: { attackMs: 45, decayMs: 180, sustainLevel01: 0.42, releaseMs: 135, durationMs: 360 },
  },
  door_open: {
    cueId: 'door_open',
    labelZh: '貨車車門卡榫開啟聲',
    targetBus: 'foley',
    priority: 7,
    exteriorOrigin: true,
    peakGain: 0.64,
    oscillator: { waveform: 'triangle', startHz: 220, endHz: 340, pitchExponent: 1.1 },
    noiseFilter: { color: 'brown', noiseMix01: 0.56, filterMode: 'bandpass', centerHz: 680, qFactor: 2.1 },
    envelope: { attackMs: 8, decayMs: 120, sustainLevel01: 0.25, releaseMs: 152, durationMs: 280 },
  },
  door_close: {
    cueId: 'door_close',
    labelZh: '貨車車門厚實閉合聲',
    targetBus: 'foley',
    priority: 7,
    exteriorOrigin: false,
    peakGain: 0.74,
    oscillator: { waveform: 'sine', startHz: 155, endHz: 62, pitchExponent: 1.8 },
    noiseFilter: { color: 'brown', noiseMix01: 0.62, filterMode: 'lowpass', centerHz: 420, qFactor: 1.2 },
    envelope: { attackMs: 3, decayMs: 95, sustainLevel01: 0.18, releaseMs: 142, durationMs: 240 },
  },
  locker_clunk: {
    cueId: 'locker_clunk',
    labelZh: '智取店格位電磁門扣彈開聲',
    targetBus: 'foley',
    priority: 8,
    exteriorOrigin: true,
    peakGain: 0.69,
    oscillator: { waveform: 'square', startHz: 510, endHz: 175, pitchExponent: 1.6 },
    noiseFilter: { color: 'white', noiseMix01: 0.52, filterMode: 'bandpass', centerHz: 1420, qFactor: 2.8 },
    envelope: { attackMs: 2, decayMs: 70, sustainLevel01: 0.20, releaseMs: 98, durationMs: 170 },
  },
  cod_chime: {
    cueId: 'cod_chime',
    labelZh: '貨到付款收訖清脆雙音鈴',
    targetBus: 'ui',
    priority: 9,
    exteriorOrigin: false,
    peakGain: 0.76,
    oscillator: { waveform: 'triangle', startHz: 1046.5, endHz: 1567.98, pitchExponent: 0.85 },
    noiseFilter: { color: 'white', noiseMix01: 0.05, filterMode: 'highpass', centerHz: 1800, qFactor: 1.5 },
    envelope: { attackMs: 6, decayMs: 130, sustainLevel01: 0.40, releaseMs: 184, durationMs: 320 },
  },
  footstep_asphalt: {
    cueId: 'footstep_asphalt',
    labelZh: '柏油路面配送步伐聲',
    targetBus: 'foley',
    priority: 2,
    exteriorOrigin: true,
    peakGain: 0.34,
    oscillator: { waveform: 'sine', startHz: 135, endHz: 78, pitchExponent: 1.5 },
    noiseFilter: { color: 'pink', noiseMix01: 0.68, filterMode: 'bandpass', centerHz: 920, qFactor: 1.7 },
    envelope: { attackMs: 3, decayMs: 42, sustainLevel01: 0.10, releaseMs: 50, durationMs: 95 },
  },
  footstep_gravel: {
    cueId: 'footstep_gravel',
    labelZh: '茶園碎石坡道步伐聲',
    targetBus: 'foley',
    priority: 2,
    exteriorOrigin: true,
    peakGain: 0.40,
    oscillator: { waveform: 'triangle', startHz: 180, endHz: 110, pitchExponent: 1.3 },
    noiseFilter: { color: 'white', noiseMix01: 0.88, filterMode: 'bandpass', centerHz: 2650, qFactor: 1.3 },
    envelope: { attackMs: 4, decayMs: 58, sustainLevel01: 0.16, releaseMs: 68, durationMs: 130 },
  },
  handtruck_roll: {
    cueId: 'handtruck_roll',
    labelZh: '手推車載貨滾輪行進聲',
    targetBus: 'foley',
    priority: 3,
    exteriorOrigin: true,
    peakGain: 0.46,
    oscillator: { waveform: 'sawtooth', startHz: 92, endHz: 108, pitchExponent: 1.0 },
    noiseFilter: { color: 'brown', noiseMix01: 0.74, filterMode: 'bandpass', centerHz: 540, qFactor: 1.6 },
    envelope: { attackMs: 35, decayMs: 160, sustainLevel01: 0.58, releaseMs: 185, durationMs: 380 },
  },
  brake_squeal: {
    cueId: 'brake_squeal',
    labelZh: '重載煞車來令片高頻尖鳴',
    targetBus: 'foley',
    priority: 6,
    exteriorOrigin: true,
    peakGain: 0.58,
    oscillator: { waveform: 'sawtooth', startHz: 3150, endHz: 2780, pitchExponent: 1.1 },
    noiseFilter: { color: 'white', noiseMix01: 0.36, filterMode: 'bandpass', centerHz: 2950, qFactor: 6.2 },
    envelope: { attackMs: 28, decayMs: 190, sustainLevel01: 0.50, releaseMs: 202, durationMs: 420 },
  },
  typhoon_gust: {
    cueId: 'typhoon_gust',
    labelZh: '橫風切變強陣風呼嘯警示',
    targetBus: 'weather',
    priority: 8,
    exteriorOrigin: true,
    peakGain: 0.80,
    oscillator: { waveform: 'sine', startHz: 110, endHz: 195, pitchExponent: 0.75 },
    noiseFilter: { color: 'pink', noiseMix01: 0.90, filterMode: 'bandpass', centerHz: 620, qFactor: 1.1 },
    envelope: { attackMs: 110, decayMs: 260, sustainLevel01: 0.62, releaseMs: 280, durationMs: 650 },
  },
  shore_power_plug: {
    cueId: 'shore_power_plug',
    labelZh: '冷鏈岸電插頭旋鎖接合聲',
    targetBus: 'reefer',
    priority: 8,
    exteriorOrigin: true,
    peakGain: 0.68,
    oscillator: { waveform: 'triangle', startHz: 290, endHz: 480, pitchExponent: 1.25 },
    noiseFilter: { color: 'pink', noiseMix01: 0.44, filterMode: 'bandpass', centerHz: 1180, qFactor: 2.5 },
    envelope: { attackMs: 5, decayMs: 90, sustainLevel01: 0.32, releaseMs: 125, durationMs: 220 },
  },
} as const;

export function getFoleyCueRecipe(cueId: FoleyCueId): FoleyCueRecipe {
  return FOLEY_CUE_RECIPES[cueId];
}

export function listAllFoleyCueRecipes(): readonly FoleyCueRecipe[] {
  return FOLEY_CUE_IDS.map((id) => FOLEY_CUE_RECIPES[id]);
}

export function createInitialVoicePoolState(): VoicePoolState {
  return {
    nextSerial: 1,
    droppedCount: 0,
    stolenCount: 0,
    voices: [],
  };
}

/**
 * Deterministically retires voices whose duration has elapsed at `currentTickMs`.
 */
export function pruneExpiredVoices(pool: VoicePoolState, currentTickMs: number): VoicePoolState {
  const safeTick = Number.isFinite(currentTickMs) ? currentTickMs : 0;
  const remaining = pool.voices.filter((v) => v.endTickMs > safeTick);
  if (remaining.length === pool.voices.length) {
    return pool;
  }
  return {
    nextSerial: pool.nextSerial,
    droppedCount: pool.droppedCount,
    stolenCount: pool.stolenCount,
    voices: remaining,
  };
}

/**
 * Triggers a foley cue while strictly enforcing `voices.length <= MAX_ACTIVE_VOICES (16)`.
 * If all 16 voice slots are active, deterministically steals the lowest-priority (oldest tie-break)
 * voice when incoming priority >= victim priority; otherwise drops the incoming cue.
 */
export function triggerFoleyCue(
  pool: VoicePoolState,
  cueId: FoleyCueId,
  currentTickMs: number,
  gainScale = 1.0,
): VoicePoolState {
  const safeTick = Math.max(0, Number.isFinite(currentTickMs) ? currentTickMs : 0);
  const pruned = pruneExpiredVoices(pool, safeTick);
  const recipe = FOLEY_CUE_RECIPES[cueId];
  const scaledGain = round4(clamp(recipe.peakGain * clamp(gainScale, 0, 1.5), 0, 1));

  const candidateVoice: ActiveFoleyVoice = {
    voiceSerial: pruned.nextSerial,
    cueId,
    targetBus: recipe.targetBus,
    priority: recipe.priority,
    exteriorOrigin: recipe.exteriorOrigin,
    startTickMs: safeTick,
    endTickMs: safeTick + recipe.envelope.durationMs,
    peakGain: scaledGain,
  };

  if (pruned.voices.length < MAX_ACTIVE_VOICES) {
    return {
      nextSerial: pruned.nextSerial + 1,
      droppedCount: pruned.droppedCount,
      stolenCount: pruned.stolenCount,
      voices: [...pruned.voices, candidateVoice],
    };
  }

  // Find lowest priority active voice; break ties by earliest endTickMs then lowest voiceSerial.
  let victimIndex = 0;
  for (let i = 1; i < pruned.voices.length; i += 1) {
    const currentVictim = pruned.voices[victimIndex];
    const contender = pruned.voices[i];
    if (currentVictim === undefined || contender === undefined) {
      continue;
    }
    if (
      contender.priority < currentVictim.priority ||
      (contender.priority === currentVictim.priority &&
        (contender.endTickMs < currentVictim.endTickMs ||
          (contender.endTickMs === currentVictim.endTickMs &&
            contender.voiceSerial < currentVictim.voiceSerial)))
    ) {
      victimIndex = i;
    }
  }

  const victim = pruned.voices[victimIndex];
  if (victim === undefined || candidateVoice.priority < victim.priority) {
    return {
      nextSerial: pruned.nextSerial,
      droppedCount: pruned.droppedCount + 1,
      stolenCount: pruned.stolenCount,
      voices: pruned.voices,
    };
  }

  const nextVoices = pruned.voices.map((v, idx) => (idx === victimIndex ? candidateVoice : v));
  return {
    nextSerial: pruned.nextSerial + 1,
    droppedCount: pruned.droppedCount,
    stolenCount: pruned.stolenCount + 1,
    voices: nextVoices,
  };
}

export interface PerspectiveAcousticFilter {
  readonly lowpassCutoffHz: number;
  readonly exteriorGainMultiplier: number;
  readonly cabInsulationDbReduction: number;
}

/**
 * 1P closed-cab shell insulation vs side-glass-ajar vs on-foot open-air listener acoustics.
 */
export function resolvePerspectiveAcousticFilter(
  perspective: ListenerPerspective,
): PerspectiveAcousticFilter {
  switch (perspective) {
    case 'cab_1p_closed':
      return {
        lowpassCutoffHz: CAB_CLOSED_LOWPASS_HZ,
        exteriorGainMultiplier: 0.44,
        cabInsulationDbReduction: 9.5,
      };
    case 'cab_1p_window_ajar':
      return {
        lowpassCutoffHz: CAB_WINDOW_AJAR_LOWPASS_HZ,
        exteriorGainMultiplier: 0.74,
        cabInsulationDbReduction: 3.8,
      };
    case 'on_foot_open_air':
      return {
        lowpassCutoffHz: ON_FOOT_OPEN_AIR_LOWPASS_HZ,
        exteriorGainMultiplier: 1.0,
        cabInsulationDbReduction: 0,
      };
  }
}

export function resolveSceneDuckingGain(sceneMode: AudioSceneMode): number {
  switch (sceneMode) {
    case 'active_drive':
    case 'on_foot_delivery':
      return ACTIVE_SCENE_GAIN;
    case 'lobby_ducked':
      return LOBBY_DUCKING_GAIN;
    case 'paused_muted':
      return PAUSED_DUCKING_GAIN;
  }
}

export type AutoplayTransitionEvent =
  | 'user_gesture_received'
  | 'audio_graph_resumed'
  | 'user_gesture_and_resumed'
  | 'page_background_suspended';

/**
 * Deterministic browser-policy autoplay unlock state machine (pure state transition, no DOM).
 */
export function stepAutoplayUnlockState(
  stage: AutoplayUnlockStage,
  event: AutoplayTransitionEvent,
): AutoplayUnlockStage {
  switch (event) {
    case 'user_gesture_and_resumed':
      return 'unlocked_running';
    case 'user_gesture_received':
      return stage === 'locked_suspended' ? 'gesture_pending' : stage;
    case 'audio_graph_resumed':
      return stage === 'gesture_pending' || stage === 'unlocked_running'
        ? 'unlocked_running'
        : 'locked_suspended';
    case 'page_background_suspended':
      return stage === 'locked_suspended' ? 'locked_suspended' : 'gesture_pending';
  }
}

export function createDefaultAudioBusSettings(
  preset: AudioPresetId = 'balanced_cab',
): AudioBusSettings {
  const baseVolumes: Record<AudioBusId, number> = {
    master: 0.85,
    engine: 0.80,
    weather: 0.78,
    reefer: 0.65,
    foley: 0.84,
    ui: 0.88,
    ambience: 0.70,
  };

  if (preset === 'night_quiet') {
    baseVolumes.master = 0.68;
    baseVolumes.engine = 0.62;
    baseVolumes.reefer = 0.50;
  } else if (preset === 'open_window') {
    baseVolumes.weather = 0.92;
    baseVolumes.ambience = 0.88;
  } else if (preset === 'broadcast_clean') {
    baseVolumes.weather = 0.64;
    baseVolumes.reefer = 0.52;
    baseVolumes.ui = 0.92;
  }

  const busMuted: Record<AudioBusId, boolean> = {
    master: false,
    engine: false,
    weather: false,
    reefer: false,
    foley: false,
    ui: false,
    ambience: false,
  };

  return {
    preset,
    masterMuted: false,
    busVolumes: baseVolumes,
    busMuted,
  };
}

export interface CabAudioMixInput {
  readonly engine: EngineSynthSnapshot;
  readonly weatherReefer: WeatherReeferSynthSnapshot;
  readonly voicePool: VoicePoolState;
  readonly settings: AudioBusSettings;
  readonly perspective: ListenerPerspective;
  readonly sceneMode: AudioSceneMode;
  readonly autoplayStage: AutoplayUnlockStage;
  readonly baseAmbienceGain?: number;
}

/**
 * Deterministic 7-bus cab/exterior audio mixer & dBA acoustic telemetry estimator.
 */
export function mixCabAudioTelemetry(input: CabAudioMixInput): AcousticTelemetrySnapshot {
  const perspectiveFilter = resolvePerspectiveAcousticFilter(input.perspective);
  const duckingGain = resolveSceneDuckingGain(input.sceneMode);
  const autoplayUnlocked = input.autoplayStage === 'unlocked_running';

  const masterEnabled =
    autoplayUnlocked &&
    !input.settings.masterMuted &&
    !input.settings.busMuted.master &&
    duckingGain > 0;

  const masterScale = masterEnabled
    ? clamp(input.settings.busVolumes.master, 0, 1) * duckingGain
    : 0;

  const busScale = (busId: Exclude<AudioBusId, 'master'>, nonDuckedUi = false): number => {
    if (!autoplayUnlocked || input.settings.masterMuted || input.settings.busMuted.master) {
      return 0;
    }
    if (input.settings.busMuted[busId] || input.sceneMode === 'paused_muted') {
      return 0;
    }
    const masterVol = clamp(input.settings.busVolumes.master, 0, 1);
    const chVol = clamp(input.settings.busVolumes[busId], 0, 1);
    const sceneScale = nonDuckedUi && input.sceneMode === 'lobby_ducked' ? 0.85 : duckingGain;
    return masterVol * chVol * sceneScale;
  };

  // Aggregate active foley voices per bus
  const foleyVoicesPeakByBus: Record<AudioBusId, number> = {
    master: 0,
    engine: 0,
    weather: 0,
    reefer: 0,
    foley: 0,
    ui: 0,
    ambience: 0,
  };

  const activeVoices = input.voicePool.voices.slice(0, MAX_ACTIVE_VOICES);
  for (const voice of activeVoices) {
    const extFactor = voice.exteriorOrigin ? perspectiveFilter.exteriorGainMultiplier : 1.0;
    const effectiveVoicePeak = voice.peakGain * extFactor;
    if (effectiveVoicePeak > foleyVoicesPeakByBus[voice.targetBus]) {
      foleyVoicesPeakByBus[voice.targetBus] = effectiveVoicePeak;
    }
  }

  const extMult = perspectiveFilter.exteriorGainMultiplier;

  const engineRaw =
    input.engine.masterEngineGain * (input.perspective === 'cab_1p_closed' ? 0.72 : 0.94);
  const weatherRaw = Math.max(
    (input.weatherReefer.rainPatterGain * 0.75 +
      input.weatherReefer.windRoarGain * 0.82 +
      input.weatherReefer.portalRoarGain * 0.65 +
      input.weatherReefer.hydroplaneHissGain * 0.60) *
      0.62 *
      extMult,
    foleyVoicesPeakByBus.weather,
  );
  const reeferRaw = Math.max(
    input.weatherReefer.reeferHumGain * extMult,
    foleyVoicesPeakByBus.reefer,
  );
  const foleyRaw = foleyVoicesPeakByBus.foley;
  const uiRaw = foleyVoicesPeakByBus.ui;
  const ambienceBase = clamp(input.baseAmbienceGain ?? 0.18, 0, 1);
  const ambienceRaw =
    (ambienceBase + input.weatherReefer.tunnelReverbWet * 0.28) * (0.45 + 0.55 * extMult);

  const enginePeak = round4(clamp(engineRaw * busScale('engine'), 0, 1));
  const weatherPeak = round4(clamp(weatherRaw * busScale('weather'), 0, 1));
  const reeferPeak = round4(clamp(reeferRaw * busScale('reefer'), 0, 1));
  const foleyPeak = round4(clamp(foleyRaw * busScale('foley'), 0, 1));
  const uiPeak = round4(clamp(uiRaw * busScale('ui', true), 0, 1));
  const ambiencePeak = round4(clamp(ambienceRaw * busScale('ambience'), 0, 1));

  const combinedEnergy =
    enginePeak * enginePeak +
    weatherPeak * weatherPeak +
    reeferPeak * reeferPeak +
    foleyPeak * foleyPeak +
    uiPeak * uiPeak +
    ambiencePeak * ambiencePeak;
  const masterPeak = masterScale === 0 ? 0 : round4(clamp(Math.sqrt(combinedEnergy), 0, 1));

  const busPeakGains: Record<AudioBusId, number> = {
    master: masterPeak,
    engine: enginePeak,
    weather: weatherPeak,
    reefer: reeferPeak,
    foley: foleyPeak,
    ui: uiPeak,
    ambience: ambiencePeak,
  };

  // Ensure every bus key from AUDIO_BUS_IDS is populated
  for (const id of AUDIO_BUS_IDS) {
    busPeakGains[id] = round4(clamp(busPeakGains[id], 0, 1));
  }

  // Acoustic SPL dBA inside cab / at listener ear:
  // Combines engine source dBA (attenuated by cab shell), weather/wind/tunnel buildup, and reefer hum.
  let cabDba = 34.0;
  if (masterScale > 0) {
    const insulatedEngineDba =
      input.engine.estimatedSourceDba - perspectiveFilter.cabInsulationDbReduction * 0.65;
    const weatherAddonDb =
      (input.weatherReefer.windRoarGain * 11.5 +
        input.weatherReefer.portalRoarGain * 6.0 +
        input.weatherReefer.rainPatterGain * 6.8 +
        input.weatherReefer.hydroplaneHissGain * 5.2) *
      extMult;
    const tunnelBuildUpDb = input.weatherReefer.tunnelReverbWet * 6.5;
    const reeferAddonDb = input.weatherReefer.reeferHumGain * 5.0 * extMult;
    const volumeTrimDb = (masterScale - 0.85) * 12.0;
    cabDba = round2(
      clamp(
        insulatedEngineDba + weatherAddonDb + tunnelBuildUpDb + reeferAddonDb + volumeTrimDb,
        36,
        98,
      ),
    );
  }

  return {
    cabDba,
    tunnelReverbWet: input.weatherReefer.tunnelReverbWet,
    windRoarGain: round4(input.weatherReefer.windRoarGain * extMult),
    rainPatterGain: round4(input.weatherReefer.rainPatterGain * extMult),
    compressorHz: input.weatherReefer.compressorHz,
    activeVoiceCount: activeVoices.length,
    lowpassCutoffHz: perspectiveFilter.lowpassCutoffHz,
    duckingGain,
    autoplayUnlocked,
    busPeakGains,
  };
}
