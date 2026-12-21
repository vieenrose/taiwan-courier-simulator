import type { EastTaiwanCorridorId } from './eastTaiwanDepots.ts';

export type ShiftWaveId = 'MORNING' | 'AFTERNOON' | 'EVENING';

export const ALL_SHIFT_WAVES: readonly ShiftWaveId[] = [
  'MORNING',
  'AFTERNOON',
  'EVENING',
] as const;

export type EastTaiwanSurgeEvent =
  | 'NONE_ROUTINE'
  | 'NE_MONSOON_TA11_CROSSWIND'
  | 'MATAAN_BRIDGE_WASHOUT_193'
  | 'DOUBLE11_LOCKER_OVERFLOW'
  | 'RUISUI_POMELO_HARVEST_WAVE'
  | 'CHENGGONG_SASHIMI_EXPRESS';

export const ALL_EAST_TAIWAN_SURGE_EVENTS: readonly EastTaiwanSurgeEvent[] = [
  'NONE_ROUTINE',
  'NE_MONSOON_TA11_CROSSWIND',
  'MATAAN_BRIDGE_WASHOUT_193',
  'DOUBLE11_LOCKER_OVERFLOW',
  'RUISUI_POMELO_HARVEST_WAVE',
  'CHENGGONG_SASHIMI_EXPRESS',
] as const;

export interface SurgeModifierTemplate {
  readonly surgeEvent: EastTaiwanSurgeEvent;
  readonly weatherLabelZhTw: string;
  readonly crosswindMultiplier: number;
  readonly baseWetRatio: number;
  readonly lockerOverflowProbability: number;
  readonly parcelWeightMultiplier: number;
  readonly slaGraceMinutes: number;
  readonly payoutMultiplier: number;
  readonly coldChainStrictZeroDrift: boolean;
  readonly requiresWashoutDetour: boolean;
}

export interface ShiftWeatherAndSurgeProfile {
  readonly seedUsed: number;
  readonly dayIndex: number;
  readonly corridor: EastTaiwanCorridorId;
  readonly wave: ShiftWaveId;
  readonly surgeEvent: EastTaiwanSurgeEvent;
  readonly weatherLabelZhTw: string;
  readonly crosswindMultiplier: number;
  readonly wetRatio: number;
  readonly lockerOverflowProbability: number;
  readonly parcelWeightMultiplier: number;
  readonly slaGraceMinutes: number;
  readonly payoutMultiplier: number;
  readonly coldChainStrictZeroDrift: boolean;
  readonly requiresWashoutDetour: boolean;
}

export const SURGE_EVENT_TEMPLATES: Readonly<
  Record<EastTaiwanSurgeEvent, SurgeModifierTemplate>
> = {
  NONE_ROUTINE: {
    surgeEvent: 'NONE_ROUTINE',
    weatherLabelZhTw: '花東晴時多雲常規班次',
    crosswindMultiplier: 1.0,
    baseWetRatio: 0.08,
    lockerOverflowProbability: 0.08,
    parcelWeightMultiplier: 1.0,
    slaGraceMinutes: 0,
    payoutMultiplier: 1.0,
    coldChainStrictZeroDrift: false,
    requiresWashoutDetour: false,
  },
  NE_MONSOON_TA11_CROSSWIND: {
    surgeEvent: 'NE_MONSOON_TA11_CROSSWIND',
    weatherLabelZhTw: '東北季風台11線強側風驟雨',
    crosswindMultiplier: 1.85,
    baseWetRatio: 0.76,
    lockerOverflowProbability: 0.12,
    parcelWeightMultiplier: 1.0,
    slaGraceMinutes: 6,
    payoutMultiplier: 1.25,
    coldChainStrictZeroDrift: false,
    requiresWashoutDetour: false,
  },
  MATAAN_BRIDGE_WASHOUT_193: {
    surgeEvent: 'MATAAN_BRIDGE_WASHOUT_193',
    weatherLabelZhTw: '豪雨溪水暴漲・馬太鞍溪橋封閉改道193縣道',
    crosswindMultiplier: 1.35,
    baseWetRatio: 0.88,
    lockerOverflowProbability: 0.16,
    parcelWeightMultiplier: 1.05,
    slaGraceMinutes: 18,
    payoutMultiplier: 1.4,
    coldChainStrictZeroDrift: false,
    requiresWashoutDetour: true,
  },
  DOUBLE11_LOCKER_OVERFLOW: {
    surgeEvent: 'DOUBLE11_LOCKER_OVERFLOW',
    weatherLabelZhTw: '雙11電商爆倉・智取櫃滿格潮',
    crosswindMultiplier: 1.05,
    baseWetRatio: 0.14,
    lockerOverflowProbability: 0.72,
    parcelWeightMultiplier: 1.15,
    slaGraceMinutes: 8,
    payoutMultiplier: 1.35,
    coldChainStrictZeroDrift: false,
    requiresWashoutDetour: false,
  },
  RUISUI_POMELO_HARVEST_WAVE: {
    surgeEvent: 'RUISUI_POMELO_HARVEST_WAVE',
    weatherLabelZhTw: '瑞穗鶴岡文旦產季重件爆量潮',
    crosswindMultiplier: 1.1,
    baseWetRatio: 0.2,
    lockerOverflowProbability: 0.28,
    parcelWeightMultiplier: 1.65,
    slaGraceMinutes: 10,
    payoutMultiplier: 1.3,
    coldChainStrictZeroDrift: false,
    requiresWashoutDetour: false,
  },
  CHENGGONG_SASHIMI_EXPRESS: {
    surgeEvent: 'CHENGGONG_SASHIMI_EXPRESS',
    weatherLabelZhTw: '成功漁港現流旗魚生魚片零溫差急送專班',
    crosswindMultiplier: 1.4,
    baseWetRatio: 0.42,
    lockerOverflowProbability: 0.05,
    parcelWeightMultiplier: 1.2,
    slaGraceMinutes: 0,
    payoutMultiplier: 1.55,
    coldChainStrictZeroDrift: true,
    requiresWashoutDetour: false,
  },
};

export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function mixDeterministicSeed(
  baseSeed: number,
  saltA: number,
  saltB: number,
  saltC = 0,
): number {
  let h = baseSeed >>> 0;
  h ^= Math.imul((saltA + 0x9e3779b9) >>> 0, 0x85ebca6b);
  h = ((h << 13) | (h >>> 19)) >>> 0;
  h ^= Math.imul((saltB + 0x7f4a7c15) >>> 0, 0xc2b2ae35);
  h = ((h << 11) | (h >>> 21)) >>> 0;
  h ^= Math.imul((saltC + 0x165667b1) >>> 0, 0x27d4eb2f);
  return h >>> 0;
}

function corridorSalt(corridor: EastTaiwanCorridorId): number {
  switch (corridor) {
    case 'TA9_RIFT_VALLEY':
      return 101;
    case 'TA11_COASTAL':
      return 202;
    case 'TA30_YUCHANG_CROSS':
      return 303;
  }
}

function waveSalt(wave: ShiftWaveId): number {
  switch (wave) {
    case 'MORNING':
      return 11;
    case 'AFTERNOON':
      return 22;
    case 'EVENING':
      return 33;
  }
}

interface WeightedSurgeEntry {
  readonly event: EastTaiwanSurgeEvent;
  readonly weight: number;
}

function buildCorridorWeights(
  corridor: EastTaiwanCorridorId,
  wave: ShiftWaveId,
): readonly WeightedSurgeEntry[] {
  if (corridor === 'TA11_COASTAL') {
    return [
      { event: 'NONE_ROUTINE', weight: 28 },
      { event: 'NE_MONSOON_TA11_CROSSWIND', weight: 26 },
      { event: 'CHENGGONG_SASHIMI_EXPRESS', weight: wave === 'MORNING' ? 24 : 18 },
      { event: 'DOUBLE11_LOCKER_OVERFLOW', weight: 10 },
      { event: 'MATAAN_BRIDGE_WASHOUT_193', weight: 6 },
      { event: 'RUISUI_POMELO_HARVEST_WAVE', weight: 6 },
    ];
  }
  if (corridor === 'TA30_YUCHANG_CROSS') {
    return [
      { event: 'NONE_ROUTINE', weight: 26 },
      { event: 'CHENGGONG_SASHIMI_EXPRESS', weight: 24 },
      { event: 'NE_MONSOON_TA11_CROSSWIND', weight: 18 },
      { event: 'RUISUI_POMELO_HARVEST_WAVE', weight: 12 },
      { event: 'MATAAN_BRIDGE_WASHOUT_193', weight: 10 },
      { event: 'DOUBLE11_LOCKER_OVERFLOW', weight: 10 },
    ];
  }
  return [
    { event: 'NONE_ROUTINE', weight: 30 },
    { event: 'MATAAN_BRIDGE_WASHOUT_193', weight: 16 },
    { event: 'DOUBLE11_LOCKER_OVERFLOW', weight: wave === 'EVENING' ? 22 : 16 },
    { event: 'RUISUI_POMELO_HARVEST_WAVE', weight: 18 },
    { event: 'NE_MONSOON_TA11_CROSSWIND', weight: 10 },
    { event: 'CHENGGONG_SASHIMI_EXPRESS', weight: 10 },
  ];
}

export function getSurgeModifierTemplate(
  surgeEvent: EastTaiwanSurgeEvent,
): SurgeModifierTemplate {
  return SURGE_EVENT_TEMPLATES[surgeEvent];
}

export function rollShiftWeatherAndSurge(
  seed: number,
  dayIndex: number,
  corridor: EastTaiwanCorridorId,
  wave: ShiftWaveId,
): ShiftWeatherAndSurgeProfile {
  const mixedSeed = mixDeterministicSeed(
    seed,
    Math.max(0, Math.trunc(dayIndex)),
    corridorSalt(corridor),
    waveSalt(wave),
  );
  const rng = mulberry32(mixedSeed);

  const weights = buildCorridorWeights(corridor, wave);
  let totalWeight = 0;
  for (const item of weights) {
    totalWeight += item.weight;
  }

  const pickRoll = rng() * totalWeight;
  let cursor = 0;
  let chosenEvent: EastTaiwanSurgeEvent = 'NONE_ROUTINE';
  for (const item of weights) {
    cursor += item.weight;
    if (pickRoll <= cursor) {
      chosenEvent = item.event;
      break;
    }
  }

  const template = SURGE_EVENT_TEMPLATES[chosenEvent];
  const wetJitter = (rng() - 0.5) * 0.1;
  const windJitter = (rng() - 0.5) * 0.08;

  const wetRatio = Math.min(
    1,
    Math.max(0, Math.round((template.baseWetRatio + wetJitter) * 100) / 100),
  );
  const crosswindMultiplier = Math.max(
    1,
    Math.round((template.crosswindMultiplier + windJitter) * 100) / 100,
  );

  return {
    seedUsed: mixedSeed,
    dayIndex,
    corridor,
    wave,
    surgeEvent: chosenEvent,
    weatherLabelZhTw: template.weatherLabelZhTw,
    crosswindMultiplier,
    wetRatio,
    lockerOverflowProbability: template.lockerOverflowProbability,
    parcelWeightMultiplier: template.parcelWeightMultiplier,
    slaGraceMinutes: template.slaGraceMinutes,
    payoutMultiplier: template.payoutMultiplier,
    coldChainStrictZeroDrift: template.coldChainStrictZeroDrift,
    requiresWashoutDetour: template.requiresWashoutDetour,
  };
}
