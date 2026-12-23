// Copyright (c) 2026 Luigi LIU. Licensed under POSL-NC-1.0.
// Taiwan Courier Simulator (台灣宅配模擬器) v1.4-dev — South-Link Waves & Deterministic FNV-1a Daily Seed.

import {
  APPROVED_PARODY_BRANDS,
  CAOPU_TUNNEL_HEADLIGHT_MANDATE_ZH,
  CAOPU_TUNNEL_LENGTH_M,
  CAOPU_TUNNEL_SPEED_LIMIT_KMH,
  COURIER_VEHICLE_TIER_IDS,
  EAST_TAIWAN_DAILY_CORRIDOR_IDS,
  SOUTH_LINK_WEATHER_PRESET_IDS,
} from './m11Types.ts';

import type {
  ApprovedParodyBrandId,
  CourierVehicleTierId,
  DailyChallengeBestRecord,
  DailyDispatchChallengeSpec,
  DailyMedalId,
  EastTaiwanDailyCorridorId,
  SouthLinkNodeId,
  SouthLinkWaveId,
  SouthLinkWaveSpec,
} from './m11Types.ts';

export function fnv1aHash32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export function fnv1aHex8(input: string): string {
  return fnv1aHash32(input).toString(16).padStart(8, '0');
}

export function formatConsignorCarrierLabelZh(consignorZh: string, carrierZh: string): string {
  return `委託：${consignorZh} · 承運：${carrierZh}`;
}

export const SOUTH_LINK_DISPATCH_WAVES: readonly SouthLinkWaveSpec[] = [
  {
    waveId: 'm11-taimali-sunrise-daylily-express',
    titleZh: '太麻里曙光金針花禮盒晨間宅配',
    consignorZh: '太麻里金針山農產合作社',
    carrierBrandId: 'lynxhome',
    carrierBrandZh: '山貓宅急送',
    dispatchLabelZh: formatConsignorCarrierLabelZh('太麻里金針山農產合作社', '山貓宅急送'),
    originNodeId: 'taitung_city',
    destinationNodeId: 'taimali',
    destinationDepotId: 'depot_taimali_lynxhome',
    allowedTiers: ['T1'],
    basePayoutNtd: 3600,
    parTimeSeconds: 1380,
    weatherPreset: 'clear_pacific',
    targetAcousticComfortScore: 84,
  },
  {
    waveId: 'm11-jinlun-viaduct-ocean-freight',
    titleZh: '金崙高架橋跨海郵務幹線聯運',
    consignorZh: '東華郵務太麻里支局',
    carrierBrandId: 'zhufeng',
    carrierBrandZh: '竹風快運',
    dispatchLabelZh: formatConsignorCarrierLabelZh('東華郵務太麻里支局', '竹風快運'),
    originNodeId: 'taimali',
    destinationNodeId: 'jinlun_viaduct',
    destinationDepotId: 'depot_taimali_donghua_post',
    allowedTiers: ['T2A'],
    basePayoutNtd: 4400,
    parTimeSeconds: 920,
    weatherPreset: 'coastal_crosswind',
    targetAcousticComfortScore: 80,
  },
  {
    waveId: 'm11-dawu-harbor-south-coldchain',
    titleZh: '大武漁港雙溫現流海產岸電冷鏈專車',
    consignorZh: '大武漁港現流漁獲產銷班',
    carrierBrandId: 'seagull',
    carrierBrandZh: '台灣海鷗通',
    dispatchLabelZh: formatConsignorCarrierLabelZh('大武漁港現流漁獲產銷班', '台灣海鷗通'),
    originNodeId: 'taitung_city',
    destinationNodeId: 'dawu',
    destinationDepotId: 'depot_dawu_seagull_coldchain',
    allowedTiers: ['T2B'],
    basePayoutNtd: 6200,
    parTimeSeconds: 3250,
    weatherPreset: 'sea_mist',
    targetAcousticComfortScore: 82,
    coldChainConstraint: {
      frozenCompartmentTargetC: -18.0,
      chilledCompartmentTargetC: 3.5,
      toleranceC: 1.5,
      requires220vShorePowerAtHarbor: true,
    },
  },
  {
    waveId: 'm11-caopu-tunnel-4617m-express',
    titleZh: '草埔森永隧道4617公尺南迴貫通特快',
    consignorZh: '橘皮智取店南迴聯運中心',
    carrierBrandId: 'dongrong',
    carrierBrandZh: '東榮貨運',
    dispatchLabelZh: formatConsignorCarrierLabelZh('橘皮智取店南迴聯運中心', '東榮貨運'),
    originNodeId: 'dawu',
    destinationNodeId: 'caopu_tunnel',
    destinationDepotId: 'depot_caopu_orangepick_relay',
    allowedTiers: ['T1', 'T2A', 'T2B'],
    basePayoutNtd: 5800,
    parTimeSeconds: 1680,
    weatherPreset: 'monsoon_downpour',
    targetAcousticComfortScore: 85,
    tunnelConstraint: {
      tunnelLengthM: CAOPU_TUNNEL_LENGTH_M,
      maxSpeedKmh: CAOPU_TUNNEL_SPEED_LIMIT_KMH,
      headlightSignZh: CAOPU_TUNNEL_HEADLIGHT_MANDATE_ZH,
      requiresHeadlightsOn: true,
      complianceBonusNtd: 900,
    },
  },
] as const;

export function getSouthLinkWaveById(waveId: SouthLinkWaveId): SouthLinkWaveSpec {
  for (const wave of SOUTH_LINK_DISPATCH_WAVES) {
    if (wave.waveId === waveId) {
      return wave;
    }
  }
  throw new Error(`Unknown SouthLinkWaveId: ${waveId}`);
}

const ISO_DATE_STRICT_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function isValidDailySeedDateIso(dateIso: string): boolean {
  const match = ISO_DATE_STRICT_RE.exec(dateIso);
  if (match === null) {
    return false;
  }
  const yearStr = match[1];
  const monthStr = match[2];
  const dayStr = match[3];
  if (yearStr === undefined || monthStr === undefined || dayStr === undefined) {
    return false;
  }

  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);

  if (year < 2000 || year > 2199 || month < 1 || month > 12 || day < 1) {
    return false;
  }

  const monthDays = [
    31,
    isLeapYear(year) ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];
  const maxDay = monthDays[month - 1];
  if (maxDay === undefined) {
    return false;
  }
  return day <= maxDay;
}

interface DailyCorridorCatalogEntry {
  readonly corridorId: EastTaiwanDailyCorridorId;
  readonly corridorNameZh: string;
  readonly consignorZh: string;
  readonly originNodeId: SouthLinkNodeId;
  readonly destinationNodeId: SouthLinkNodeId;
  readonly baseGoldSeconds: number;
  readonly requiresTunnelHeadlights: boolean;
}

const DAILY_CORRIDOR_CATALOG: Readonly<
  Record<EastTaiwanDailyCorridorId, DailyCorridorCatalogEntry>
> = {
  guanshan_luye_rift_valley: {
    corridorId: 'guanshan_luye_rift_valley',
    corridorNameZh: '花東縱谷關山—鹿野—台東南段聯運走廊',
    consignorZh: '關山鎮農會米國直銷站',
    originNodeId: 'taitung_city',
    destinationNodeId: 'taimali',
    baseGoldSeconds: 1260,
    requiresTunnelHeadlights: false,
  },
  taitung_fugang_harbor_link: {
    corridorId: 'taitung_fugang_harbor_link',
    corridorNameZh: '台東市區—富岡—太麻里海岸快遞走廊',
    consignorZh: '橘皮智取店台東傳廣門市',
    originNodeId: 'taitung_city',
    destinationNodeId: 'taimali_crossing',
    baseGoldSeconds: 1340,
    requiresTunnelHeadlights: false,
  },
  taimali_sunrise_daylily_coast: {
    corridorId: 'taimali_sunrise_daylily_coast',
    corridorNameZh: '太麻里北橋—平交道觀海金針花走廊',
    consignorZh: '太麻里金針山農產合作社',
    originNodeId: 'taitung_city',
    destinationNodeId: 'taimali',
    baseGoldSeconds: 1290,
    requiresTunnelHeadlights: false,
  },
  jinlun_viaduct_pacific_span: {
    corridorId: 'jinlun_viaduct_pacific_span',
    corridorNameZh: '太麻里—金崙高架橋太平洋跨海走廊',
    consignorZh: '東華郵務太麻里支局',
    originNodeId: 'taimali',
    destinationNodeId: 'jinlun_viaduct',
    baseGoldSeconds: 840,
    requiresTunnelHeadlights: false,
  },
  dawu_harbor_coldchain_express: {
    corridorId: 'dawu_harbor_coldchain_express',
    corridorNameZh: '金崙高架橋—大武漁港岸電冷鏈走廊',
    consignorZh: '大武漁港現流漁獲產銷班',
    originNodeId: 'jinlun_viaduct',
    destinationNodeId: 'dawu',
    baseGoldSeconds: 1120,
    requiresTunnelHeadlights: false,
  },
  caopu_tunnel_4617m_crossing: {
    corridorId: 'caopu_tunnel_4617m_crossing',
    corridorNameZh: '大武漁港—草埔森永隧道4617公尺貫通走廊',
    consignorZh: '橘皮智取店南迴聯運中心',
    originNodeId: 'dawu',
    destinationNodeId: 'caopu_tunnel',
    baseGoldSeconds: 1560,
    requiresTunnelHeadlights: true,
  },
} as const;

const DAILY_ELIGIBLE_CARRIER_IDS: readonly ApprovedParodyBrandId[] = [
  'lynxhome',
  'zhufeng',
  'dongrong',
  'seagull',
  'donghua_post',
] as const;

function nextDeterministicPrng(state: number): { readonly valueU32: number; readonly nextState: number } {
  // Deterministic Mulberry32 step over unsigned 32-bit integer
  const nextState = (state + 0x6d2b79f5) >>> 0;
  let t = nextState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const valueU32 = ((t ^ (t >>> 14)) >>> 0);
  return { valueU32, nextState };
}

export function generateDailyDispatchChallenge(dateIso: string): DailyDispatchChallengeSpec {
  if (!isValidDailySeedDateIso(dateIso)) {
    throw new Error(`Invalid Daily Dispatch date seed (expected real YYYY-MM-DD): ${dateIso}`);
  }

  const canonicalSeedString = `tts.m11.daily_dispatch.${dateIso}`;
  const seedHashU32 = fnv1aHash32(canonicalSeedString);
  const seedHex = seedHashU32.toString(16).padStart(8, '0');

  let prngState = seedHashU32;
  const pull = (): number => {
    const step = nextDeterministicPrng(prngState);
    prngState = step.nextState;
    return step.valueU32;
  };

  const corridorIdx = pull() % EAST_TAIWAN_DAILY_CORRIDOR_IDS.length;
  const corridorId = EAST_TAIWAN_DAILY_CORRIDOR_IDS[corridorIdx] ?? 'caopu_tunnel_4617m_crossing';
  const corridorMeta = DAILY_CORRIDOR_CATALOG[corridorId];

  const tierIdx = pull() % COURIER_VEHICLE_TIER_IDS.length;
  const assignedTier: CourierVehicleTierId =
    corridorId === 'dawu_harbor_coldchain_express'
      ? 'T2B'
      : (COURIER_VEHICLE_TIER_IDS[tierIdx] ?? 'T1');

  const carrierIdx = pull() % DAILY_ELIGIBLE_CARRIER_IDS.length;
  const carrierBrandId: ApprovedParodyBrandId =
    assignedTier === 'T2B'
      ? 'seagull'
      : (DAILY_ELIGIBLE_CARRIER_IDS[carrierIdx] ?? 'lynxhome');

  const brandObj = APPROVED_PARODY_BRANDS.find((b) => b.id === carrierBrandId);
  const carrierBrandZh = brandObj !== undefined ? brandObj.nameZh : '山貓宅急送';

  const weatherIdx = pull() % SOUTH_LINK_WEATHER_PRESET_IDS.length;
  const weatherPreset = SOUTH_LINK_WEATHER_PRESET_IDS[weatherIdx] ?? 'clear_pacific';

  const weatherAllowanceSec =
    weatherPreset === 'monsoon_downpour'
      ? 140
      : weatherPreset === 'coastal_crosswind'
        ? 85
        : weatherPreset === 'sea_mist'
          ? 95
          : 0;

  const jitterSec = (pull() % 45) - 20;
  const goldSeconds = Math.max(420, corridorMeta.baseGoldSeconds + weatherAllowanceSec + jitterSec);
  const silverSeconds = Math.round(goldSeconds * 1.14);
  const bronzeSeconds = Math.round(goldSeconds * 1.3);

  const baseGoldBonus = 2400 + (pull() % 5) * 200;
  const silverBonusNtd = Math.round((baseGoldBonus * 0.65) / 50) * 50;
  const bronzeBonusNtd = Math.round((baseGoldBonus * 0.38) / 50) * 50;
  const completionBonusNtd = 300;

  const ecoTargetScore = 78 + (pull() % 11);
  const acousticTargetScore = 80 + (pull() % 9);

  return {
    dateIso,
    seedHashU32,
    seedHex,
    corridorId,
    corridorNameZh: corridorMeta.corridorNameZh,
    originNodeId: corridorMeta.originNodeId,
    destinationNodeId: corridorMeta.destinationNodeId,
    assignedTier,
    carrierBrandId,
    carrierBrandZh,
    dispatchLabelZh: formatConsignorCarrierLabelZh(corridorMeta.consignorZh, carrierBrandZh),
    weatherPreset,
    parThresholds: {
      goldSeconds,
      silverSeconds,
      bronzeSeconds,
    },
    rewardsNtd: {
      goldBonusNtd: baseGoldBonus,
      silverBonusNtd,
      bronzeBonusNtd,
      completionBonusNtd,
    },
    ecoTargetScore,
    acousticTargetScore,
    requiresTunnelHeadlights: corridorMeta.requiresTunnelHeadlights,
  };
}

export interface DailyChallengeRunEvaluationInput {
  readonly elapsedSeconds: number;
  readonly achievedEcoScore: number;
  readonly achievedAcousticScore: number;
  readonly tunnelHeadlightsCompliant: boolean;
}

export interface DailyChallengeRunEvaluationResult {
  readonly medal: DailyMedalId;
  readonly baseMedalBonusNtd: number;
  readonly ecoGoalMet: boolean;
  readonly acousticGoalMet: boolean;
  readonly ecoAndAcousticExtraNtd: number;
  readonly totalDailyBonusNtd: number;
  readonly record: DailyChallengeBestRecord;
}

export function evaluateDailyDispatchRun(
  challenge: DailyDispatchChallengeSpec,
  run: DailyChallengeRunEvaluationInput,
): DailyChallengeRunEvaluationResult {
  const safeElapsed = Math.max(1, Math.round(run.elapsedSeconds));
  const tunnelOk = !challenge.requiresTunnelHeadlights || run.tunnelHeadlightsCompliant;

  let medal: DailyMedalId = 'completed';
  let baseMedalBonusNtd = challenge.rewardsNtd.completionBonusNtd;

  if (tunnelOk && safeElapsed <= challenge.parThresholds.goldSeconds) {
    medal = 'gold';
    baseMedalBonusNtd = challenge.rewardsNtd.goldBonusNtd;
  } else if (tunnelOk && safeElapsed <= challenge.parThresholds.silverSeconds) {
    medal = 'silver';
    baseMedalBonusNtd = challenge.rewardsNtd.silverBonusNtd;
  } else if (safeElapsed <= challenge.parThresholds.bronzeSeconds) {
    medal = 'bronze';
    baseMedalBonusNtd = challenge.rewardsNtd.bronzeBonusNtd;
  }

  const ecoGoalMet = run.achievedEcoScore >= challenge.ecoTargetScore;
  const acousticGoalMet = run.achievedAcousticScore >= challenge.acousticTargetScore;
  const ecoAndAcousticExtraNtd = (ecoGoalMet ? 250 : 0) + (acousticGoalMet ? 250 : 0);
  const totalDailyBonusNtd = baseMedalBonusNtd + ecoAndAcousticExtraNtd;

  return {
    medal,
    baseMedalBonusNtd,
    ecoGoalMet,
    acousticGoalMet,
    ecoAndAcousticExtraNtd,
    totalDailyBonusNtd,
    record: {
      dateIso: challenge.dateIso,
      seedHex: challenge.seedHex,
      bestElapsedSeconds: safeElapsed,
      bestMedal: medal,
      bestBonusNtd: totalDailyBonusNtd,
      ecoGoalMet,
      acousticGoalMet,
    },
  };
}
