// Copyright (c) 2026 Luigi LIU. Licensed under POSL-NC-1.0.
// Taiwan Courier Simulator (台灣宅配模擬器) v1.4-dev — Deterministic DualSense/Xbox Gamepad Haptics Engine.

import { HAPTIC_MIN_RATE_LIMIT_MS } from './m11Types.ts';

import type {
  CourierVehicleTierId,
  GamepadHapticFrame,
  GamepadHapticSolverInput,
  GamepadProfileCapabilities,
  GamepadProfileId,
  HapticChannelId,
  HapticFoleyCueId,
  HapticRateLimiterState,
  HapticsUserSettings,
} from './m11Types.ts';

export const GAMEPAD_PROFILE_CAPABILITIES: Readonly<
  Record<GamepadProfileId, GamepadProfileCapabilities>
> = {
  dualsense: {
    profileId: 'dualsense',
    displayNameZh: 'DualSense 自適應扳機與雙頻震動設定檔',
    supportsDualRumble: true,
    supportsAdaptiveTriggers: true,
    highFreqCrispnessMultiplier: 1.08,
    lowFreqMassMultiplier: 1.0,
  },
  xbox_standard: {
    profileId: 'xbox_standard',
    displayNameZh: 'Xbox 標準雙馬達握把震動設定檔',
    supportsDualRumble: true,
    supportsAdaptiveTriggers: false,
    highFreqCrispnessMultiplier: 0.94,
    lowFreqMassMultiplier: 1.05,
  },
} as const;

export const DEFAULT_HAPTICS_USER_SETTINGS: HapticsUserSettings = {
  enabled: true,
  profileId: 'dualsense',
  masterIntensity01: 0.85,
  roadAndWeatherGain01: 0.9,
  foleyCueGain01: 0.95,
  adaptiveTriggersEnabled: true,
  minUpdateIntervalMs: HAPTIC_MIN_RATE_LIMIT_MS,
} as const;

interface TierRpmVibrationCurve {
  readonly idleRpm: number;
  readonly redlineRpm: number;
  readonly baseLow01: number;
  readonly peakLow01: number;
  readonly baseHigh01: number;
  readonly peakHigh01: number;
  readonly reeferIdleHigh01: number;
  readonly reasonZh: string;
}

const TIER_VIBRATION_CURVES: Readonly<Record<CourierVehicleTierId, TierRpmVibrationCurve>> = {
  T0: {
    idleRpm: 1400,
    redlineRpm: 8200,
    baseLow01: 0.04,
    peakLow01: 0.22,
    baseHigh01: 0.09,
    peakHigh01: 0.44,
    reeferIdleHigh01: 0,
    reasonZh: 'T0輕型機車單缸高轉震動',
  },
  T1: {
    idleRpm: 780,
    redlineRpm: 5800,
    baseLow01: 0.07,
    peakLow01: 0.34,
    baseHigh01: 0.05,
    peakHigh01: 0.28,
    reeferIdleHigh01: 0,
    reasonZh: 'T1廂型貨車引擎運轉震動',
  },
  T2A: {
    idleRpm: 680,
    redlineRpm: 3800,
    baseLow01: 0.13,
    peakLow01: 0.48,
    baseHigh01: 0.04,
    peakHigh01: 0.24,
    reeferIdleHigh01: 0,
    reasonZh: 'T2A中型框式貨車柴油扭力共鳴',
  },
  T2B: {
    idleRpm: 700,
    redlineRpm: 3600,
    baseLow01: 0.15,
    peakLow01: 0.52,
    baseHigh01: 0.06,
    peakHigh01: 0.26,
    reeferIdleHigh01: 0.08,
    reasonZh: 'T2B雙溫冷鏈貨車與壓縮機運轉',
  },
} as const;

interface FoleyCueHapticEnvelope {
  readonly durationMs: number;
  readonly lowPeak01: number;
  readonly highPeak01: number;
  readonly leftTriggerPeak01: number;
  readonly rightTriggerPeak01: number;
  readonly reasonZh: string;
}

const FOLEY_CUE_ENVELOPES: Readonly<Record<HapticFoleyCueId, FoleyCueHapticEnvelope>> = {
  pda_scan: {
    durationMs: 95,
    lowPeak01: 0.06,
    highPeak01: 0.62,
    leftTriggerPeak01: 0,
    rightTriggerPeak01: 0.22,
    reasonZh: '手持終端條碼掃描回饋',
  },
  locker_clunk: {
    durationMs: 160,
    lowPeak01: 0.68,
    highPeak01: 0.45,
    leftTriggerPeak01: 0.18,
    rightTriggerPeak01: 0.18,
    reasonZh: '橘皮智取櫃電磁門鎖扣合',
  },
  blinker_tick: {
    durationMs: 55,
    lowPeak01: 0.02,
    highPeak01: 0.26,
    leftTriggerPeak01: 0,
    rightTriggerPeak01: 0,
    reasonZh: '方向燈繼電器滴答回饋',
  },
  shore_power_plug: {
    durationMs: 220,
    lowPeak01: 0.76,
    highPeak01: 0.52,
    leftTriggerPeak01: 0.3,
    rightTriggerPeak01: 0.35,
    reasonZh: '大武漁港220V岸電插頭鎖定',
  },
  brake_squeal: {
    durationMs: 260,
    lowPeak01: 0.24,
    highPeak01: 0.74,
    leftTriggerPeak01: 0.72,
    rightTriggerPeak01: 0,
    reasonZh: '煞車來令片高頻摩擦回饋',
  },
} as const;

export function clampUnit01(value: number): number {
  if (!Number.isFinite(value) || Number.isNaN(value)) {
    return 0;
  }
  if (value <= 0) {
    return 0;
  }
  if (value >= 1) {
    return 1;
  }
  return Math.round(value * 10000) / 10000;
}

export function createSilentHapticFrame(
  timestampMs: number,
  profileId: GamepadProfileId,
  reasonZh: string,
): GamepadHapticFrame {
  const safeTs = Number.isFinite(timestampMs) ? timestampMs : 0;
  return {
    timestampMs: safeTs,
    profileId,
    low_frequency: 0,
    high_frequency: 0,
    adaptive_trigger_left: 0,
    adaptive_trigger_right: 0,
    isSilent: true,
    rateLimited: false,
    dominantChannel: 'none',
    activeHapticReasonZh: reasonZh,
  };
}

export function createInitialHapticRateLimiterState(
  profileId: GamepadProfileId = 'dualsense',
): HapticRateLimiterState {
  return {
    lastEmitTimestampMs: Number.NEGATIVE_INFINITY,
    lastEmittedFrame: createSilentHapticFrame(0, profileId, '初始待命靜音'),
  };
}

export interface HapticSolveOutcome {
  readonly frame: GamepadHapticFrame;
  readonly nextLimiterState: HapticRateLimiterState;
}

export function solveGamepadHaptics(
  input: GamepadHapticSolverInput,
  settings: HapticsUserSettings = DEFAULT_HAPTICS_USER_SETTINGS,
  limiterState?: HapticRateLimiterState,
): HapticSolveOutcome {
  const safeTimestampMs = Number.isFinite(input.timestampMs) ? input.timestampMs : 0;
  const masterGain = clampUnit01(settings.masterIntensity01);

  // Immediate safety cutoffs: Lobby, Pause, Disabled, or Zero master intensity never rumble
  if (input.inLobby) {
    const silent = createSilentHapticFrame(safeTimestampMs, settings.profileId, '大廳模式靜音保護');
    return {
      frame: silent,
      nextLimiterState: { lastEmitTimestampMs: safeTimestampMs, lastEmittedFrame: silent },
    };
  }
  if (input.isPaused) {
    const silent = createSilentHapticFrame(safeTimestampMs, settings.profileId, '暫停選單靜音保護');
    return {
      frame: silent,
      nextLimiterState: { lastEmitTimestampMs: safeTimestampMs, lastEmittedFrame: silent },
    };
  }
  if (!settings.enabled || masterGain === 0) {
    const silent = createSilentHapticFrame(safeTimestampMs, settings.profileId, '手把震動已關閉');
    return {
      frame: silent,
      nextLimiterState: { lastEmitTimestampMs: safeTimestampMs, lastEmittedFrame: silent },
    };
  }

  // Deterministic rate-limit check
  const minInterval = Math.max(
    1,
    Number.isFinite(settings.minUpdateIntervalMs)
      ? settings.minUpdateIntervalMs
      : HAPTIC_MIN_RATE_LIMIT_MS,
  );
  if (
    limiterState !== undefined &&
    Number.isFinite(limiterState.lastEmitTimestampMs) &&
    safeTimestampMs >= limiterState.lastEmitTimestampMs &&
    safeTimestampMs - limiterState.lastEmitTimestampMs < minInterval
  ) {
    const heldFrame: GamepadHapticFrame = {
      ...limiterState.lastEmittedFrame,
      timestampMs: safeTimestampMs,
      rateLimited: true,
    };
    return {
      frame: heldFrame,
      nextLimiterState: limiterState,
    };
  }

  const profileCaps = GAMEPAD_PROFILE_CAPABILITIES[settings.profileId];
  const roadGain = clampUnit01(settings.roadAndWeatherGain01);
  const foleyGain = clampUnit01(settings.foleyCueGain01);

  // 1. Continuous Vehicle Tier RPM & 220V Shore-Power Isolation
  const tierCurve = TIER_VIBRATION_CURVES[input.vehicleTier];
  const safeRpm = Number.isFinite(input.engineRpm) ? Math.max(0, input.engineRpm) : 0;
  const throttle01 = clampUnit01(input.throttle01);
  const brake01 = clampUnit01(input.brake01);

  let engineLow = 0;
  let engineHigh = 0;
  let dominantScore = 0;
  let dominantReasonZh = tierCurve.reasonZh;

  if (input.shorePowerConnected && input.speedKmh < 1) {
    // 220V shore power isolates diesel idle; only ultra-light electric standby hum remains
    engineLow = 0.015;
    engineHigh = 0.025;
    dominantScore = 0.04;
    dominantReasonZh = '220V岸電冷鏈待機微震隔離';
  } else if (safeRpm > 50) {
    const rpmSpan = Math.max(1, tierCurve.redlineRpm - tierCurve.idleRpm);
    const rpmRatio01 = clampUnit01((safeRpm - tierCurve.idleRpm) / rpmSpan);
    const loadBoost = 0.75 + 0.25 * throttle01;
    engineLow =
      (tierCurve.baseLow01 + (tierCurve.peakLow01 - tierCurve.baseLow01) * rpmRatio01) * loadBoost;
    engineHigh =
      (tierCurve.baseHigh01 + (tierCurve.peakHigh01 - tierCurve.baseHigh01) * rpmRatio01) *
        loadBoost +
      tierCurve.reeferIdleHigh01;
    dominantScore = engineLow + engineHigh * 0.8;
  }

  // 2. Jinlun Viaduct Expansion-Joint Thumps
  const joint01 = clampUnit01(input.expansionJointImpulse01) * roadGain;
  const jointLow = joint01 * 0.82;
  const jointHigh = joint01 * 0.56;
  if (jointLow + jointHigh > dominantScore && joint01 > 0.05) {
    dominantScore = jointLow + jointHigh;
    dominantReasonZh = '金崙高架橋伸縮縫衝擊';
  }

  // 3. Monsoon Downpour Hydroplaning Shudder (pure trigonometric phase from timestampMs)
  const hydro01 = clampUnit01(input.hydroplaning01) * roadGain;
  const shudderWave = 0.75 + 0.25 * Math.sin((safeTimestampMs * Math.PI * 2) / 64);
  const hydroLow = hydro01 * 0.34 * shudderWave;
  const hydroHigh = hydro01 * 0.86 * shudderWave;
  if (hydroLow + hydroHigh > dominantScore && hydro01 > 0.05) {
    dominantScore = hydroLow + hydroHigh;
    dominantReasonZh = '南迴豪雨積水打滑顫動';
  }

  // 4. Pacific Coastal Crosswind Buffeting
  const wind01 = clampUnit01(input.crosswindBuffeting01) * roadGain;
  const windSwell = 0.8 + 0.2 * Math.cos((safeTimestampMs * Math.PI * 2) / 320);
  const windLow = wind01 * 0.64 * windSwell;
  const windHigh = wind01 * 0.22 * windSwell;
  if (windLow + windHigh > dominantScore && wind01 > 0.05) {
    dominantScore = windLow + windHigh;
    dominantReasonZh = '太平洋海岸強側風晃動';
  }

  // 5. South-Link Downhill Exhaust Brake Resonance
  const exhaust01 = clampUnit01(input.downhillExhaustBrake01) * roadGain;
  const exhaustLow = exhaust01 * 0.66;
  const exhaustHigh = exhaust01 * 0.28;
  if (exhaustLow + exhaustHigh > dominantScore && exhaust01 > 0.05) {
    dominantScore = exhaustLow + exhaustHigh;
    dominantReasonZh = '南迴長下坡排氣煞車作動';
  }

  // 6. Discrete Foley Cue Impulses
  let cueLow = 0;
  let cueHigh = 0;
  let cueTrigLeft = 0;
  let cueTrigRight = 0;

  for (const trigger of input.activeCues) {
    const env = FOLEY_CUE_ENVELOPES[trigger.cueId];
    if (trigger.ageMs < 0 || trigger.ageMs > env.durationMs) {
      continue;
    }
    const decay01 = 1 - trigger.ageMs / env.durationMs;
    const strength01 = clampUnit01(trigger.strength01 ?? 1.0) * foleyGain;
    const weight = decay01 * strength01;

    const cLow = env.lowPeak01 * weight;
    const cHigh = env.highPeak01 * weight;
    cueLow += cLow;
    cueHigh += cHigh;
    cueTrigLeft += env.leftTriggerPeak01 * weight;
    cueTrigRight += env.rightTriggerPeak01 * weight;

    const cueScore = (cLow + cHigh) * 1.15;
    if (cueScore > dominantScore && weight > 0.05) {
      dominantScore = cueScore;
      dominantReasonZh = env.reasonZh;
    }
  }

  // Combine channels with profile shaping & strict [0, 1] safety clamping
  let rawLow =
    (engineLow + jointLow + hydroLow + windLow + exhaustLow + cueLow) *
    profileCaps.lowFreqMassMultiplier *
    masterGain;

  let rawHigh =
    (engineHigh + jointHigh + hydroHigh + windHigh + exhaustHigh + cueHigh) *
    profileCaps.highFreqCrispnessMultiplier *
    masterGain;

  const rawLeftTriggerBase =
    (brake01 * 0.65 + exhaust01 * 0.55 + hydro01 * 0.4 + cueTrigLeft) * masterGain;
  const rawRightTriggerBase =
    (throttle01 * 0.48 + joint01 * 0.25 + cueTrigRight) * masterGain;

  let adaptiveLeft = 0;
  let adaptiveRight = 0;

  if (profileCaps.supportsAdaptiveTriggers && settings.adaptiveTriggersEnabled) {
    adaptiveLeft = clampUnit01(rawLeftTriggerBase);
    adaptiveRight = clampUnit01(rawRightTriggerBase);
  } else {
    // Standard Xbox dual-rumble profile folds a subtle fraction of trigger load into rumble motors
    rawLow += rawLeftTriggerBase * 0.08;
    rawHigh += rawRightTriggerBase * 0.08;
    adaptiveLeft = 0;
    adaptiveRight = 0;
  }

  const low_frequency = clampUnit01(rawLow);
  const high_frequency = clampUnit01(rawHigh);

  const isSilent =
    low_frequency === 0 &&
    high_frequency === 0 &&
    adaptiveLeft === 0 &&
    adaptiveRight === 0;

  const channelPairs: readonly [HapticChannelId, number][] = [
    ['low_frequency', low_frequency],
    ['high_frequency', high_frequency],
    ['adaptive_trigger_left', adaptiveLeft],
    ['adaptive_trigger_right', adaptiveRight],
  ];

  let dominantChannel: HapticChannelId | 'none' = 'none';
  let maxChannelVal = 0;
  for (const [chId, chVal] of channelPairs) {
    if (chVal > maxChannelVal) {
      maxChannelVal = chVal;
      dominantChannel = chId;
    }
  }

  const frame: GamepadHapticFrame = {
    timestampMs: safeTimestampMs,
    profileId: settings.profileId,
    low_frequency,
    high_frequency,
    adaptive_trigger_left: adaptiveLeft,
    adaptive_trigger_right: adaptiveRight,
    isSilent,
    rateLimited: false,
    dominantChannel,
    activeHapticReasonZh: isSilent ? '待命無震動輸出' : dominantReasonZh,
  };

  return {
    frame,
    nextLimiterState: {
      lastEmitTimestampMs: safeTimestampMs,
      lastEmittedFrame: frame,
    },
  };
}
