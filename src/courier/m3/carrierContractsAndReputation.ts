import {
  ALL_SAFE_PARODY_BRAND_IDS,
  depotSupportsTier,
  getDepotById,
  getReachableDepots,
  type EastTaiwanDepotId,
  type FleetVehicleTier,
  type SafeParodyBrandId,
} from './eastTaiwanDepots.ts';
import { mixDeterministicSeed, mulberry32 } from './weatherAndSurgeDirector.ts';

export type ParodyBrandCategory =
  | 'HOME_DELIVERY'
  | 'FREIGHT_LTL'
  | 'ECOM_LOCKER_PLATFORM'
  | 'POSTAL_LOCKER'
  | 'CVS_CHAIN';

export interface ParodyBrandMeta {
  readonly brandId: SafeParodyBrandId;
  readonly labelZhTw: string;
  readonly labelEn: string;
  readonly category: ParodyBrandCategory;
  readonly supportsColdChain: boolean;
  readonly supportsCod: boolean;
  readonly baseStopFeeNtd: number;
}

export const M3_PARODY_BRAND_META: Readonly<Record<SafeParodyBrandId, ParodyBrandMeta>> = {
  lynx_home: {
    brandId: 'lynx_home',
    labelZhTw: '山貓宅急送',
    labelEn: 'LynxHome Express',
    category: 'HOME_DELIVERY',
    supportsColdChain: true,
    supportsCod: true,
    baseStopFeeNtd: 68,
  },
  gull_way: {
    brandId: 'gull_way',
    labelZhTw: '台灣海鷗通',
    labelEn: 'GullWay Express',
    category: 'HOME_DELIVERY',
    supportsColdChain: true,
    supportsCod: true,
    baseStopFeeNtd: 64,
  },
  wind_grid: {
    brandId: 'wind_grid',
    labelZhTw: '竹風快運',
    labelEn: 'WindGrid Logistics',
    category: 'FREIGHT_LTL',
    supportsColdChain: true,
    supportsCod: true,
    baseStopFeeNtd: 82,
  },
  tung_jung: {
    brandId: 'tung_jung',
    labelZhTw: '東榮貨運',
    labelEn: 'TungJung Express',
    category: 'FREIGHT_LTL',
    supportsColdChain: false,
    supportsCod: true,
    baseStopFeeNtd: 78,
  },
  jupi_smartbox: {
    brandId: 'jupi_smartbox',
    labelZhTw: '橘皮智取店',
    labelEn: 'JuPi SmartBox',
    category: 'ECOM_LOCKER_PLATFORM',
    supportsColdChain: false,
    supportsCod: false,
    baseStopFeeNtd: 46,
  },
  bobo_swift: {
    brandId: 'bobo_swift',
    labelZhTw: '波波購・波波速配',
    labelEn: 'BoBo Swift',
    category: 'ECOM_LOCKER_PLATFORM',
    supportsColdChain: false,
    supportsCod: true,
    baseStopFeeNtd: 54,
  },
  pcfast_netdash: {
    brandId: 'pcfast_netdash',
    labelZhTw: 'PC快購 24h・網速配',
    labelEn: 'PCFast NetDash',
    category: 'ECOM_LOCKER_PLATFORM',
    supportsColdChain: true,
    supportsCod: false,
    baseStopFeeNtd: 58,
  },
  koowind: {
    brandId: 'koowind',
    labelZhTw: '酷風購',
    labelEn: 'KooWind',
    category: 'ECOM_LOCKER_PLATFORM',
    supportsColdChain: false,
    supportsCod: true,
    baseStopFeeNtd: 50,
  },
  formosa_post: {
    brandId: 'formosa_post',
    labelZhTw: '東華郵務 e郵櫃',
    labelEn: 'Formosa Post e-PostBox',
    category: 'POSTAL_LOCKER',
    supportsColdChain: false,
    supportsCod: true,
    baseStopFeeNtd: 52,
  },
  mart_8_12: {
    brandId: 'mart_8_12',
    labelZhTw: '8-TWELVE 便利通',
    labelEn: '8-12 Mart',
    category: 'CVS_CHAIN',
    supportsColdChain: true,
    supportsCod: true,
    baseStopFeeNtd: 95,
  },
  all_neighbor: {
    brandId: 'all_neighbor',
    labelZhTw: '全鄰超商',
    labelEn: 'AllNeighbor Mart',
    category: 'CVS_CHAIN',
    supportsColdChain: true,
    supportsCod: true,
    baseStopFeeNtd: 92,
  },
  lucky_haoke: {
    brandId: 'lucky_haoke',
    labelZhTw: '來福好客超商',
    labelEn: 'LuckyMart HaoKe',
    category: 'CVS_CHAIN',
    supportsColdChain: false,
    supportsCod: true,
    baseStopFeeNtd: 88,
  },
};

export type CarrierSlaTier = 'BRONZE' | 'SILVER' | 'GOLD' | 'PLATINUM';

export const MIN_REPUTATION_FOR_SLA_TIER: Readonly<Record<CarrierSlaTier, number>> = {
  BRONZE: 0,
  SILVER: 40,
  GOLD: 65,
  PLATINUM: 85,
};

export type ContractKind =
  | 'SPOT_SUBCONTRACT'
  | 'FIXED_WAVE_ROUTE'
  | 'COLDCHAIN_CHARTER'
  | 'SURGE_RELIEF';

export const ALL_CONTRACT_KINDS: readonly ContractKind[] = [
  'SPOT_SUBCONTRACT',
  'FIXED_WAVE_ROUTE',
  'COLDCHAIN_CHARTER',
  'SURGE_RELIEF',
] as const;

export interface CarrierReputationRecord {
  readonly carrierId: SafeParodyBrandId;
  readonly reputation: number;
  readonly slaTier: CarrierSlaTier;
  readonly completedContracts: number;
  readonly breachCount: number;
  readonly breachCooldownShiftsRemaining: number;
}

export interface ContractOfferStateSummary {
  readonly dayIndex: number;
  readonly driverRank: number;
  readonly coldChainCertified: boolean;
  readonly activeVehicleTier: FleetVehicleTier;
  readonly reputations: Readonly<Record<SafeParodyBrandId, CarrierReputationRecord>>;
}

export interface CarrierContractOffer {
  readonly contractId: string;
  readonly carrierId: SafeParodyBrandId;
  readonly originDepotId: EastTaiwanDepotId;
  readonly destinationDepotId: EastTaiwanDepotId;
  readonly kind: ContractKind;
  readonly requiredSlaTier: CarrierSlaTier;
  readonly requiredVehicleTiers: readonly FleetVehicleTier[];
  readonly requiresColdChainCert: boolean;
  readonly stopCount: number;
  readonly estimatedTotalWeightKg: number;
  readonly basePayoutNtd: number;
  readonly slaBonusNtd: number;
  readonly breachPenaltyNtd: number;
  readonly titleZhTw: string;
}

export interface ReputationDeltaInput {
  readonly onTimeRatio01: number;
  readonly unauthorizedSkipCount: number;
  readonly coldChainBreach: boolean;
  readonly parcelDamageCount: number;
  readonly completedAllStops: boolean;
  readonly tickCooldownOnly?: boolean;
}

export function clampReputation(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value)));
}

export function resolveSlaTierForReputation(reputation: number): CarrierSlaTier {
  const clamped = clampReputation(reputation);
  if (clamped >= MIN_REPUTATION_FOR_SLA_TIER.PLATINUM) {
    return 'PLATINUM';
  }
  if (clamped >= MIN_REPUTATION_FOR_SLA_TIER.GOLD) {
    return 'GOLD';
  }
  if (clamped >= MIN_REPUTATION_FOR_SLA_TIER.SILVER) {
    return 'SILVER';
  }
  return 'BRONZE';
}

export function createInitialCarrierReputationMap(
  startingReputation = 35,
): Record<SafeParodyBrandId, CarrierReputationRecord> {
  const clamped = clampReputation(startingReputation);
  const tier = resolveSlaTierForReputation(clamped);
  const map = {} as Record<SafeParodyBrandId, CarrierReputationRecord>;
  for (const id of ALL_SAFE_PARODY_BRAND_IDS) {
    map[id] = {
      carrierId: id,
      reputation: clamped,
      slaTier: tier,
      completedContracts: 0,
      breachCount: 0,
      breachCooldownShiftsRemaining: 0,
    };
  }
  return map;
}

export function applyContractReputationDelta(
  record: CarrierReputationRecord,
  outcome: ReputationDeltaInput,
): CarrierReputationRecord {
  if (outcome.tickCooldownOnly === true) {
    return {
      ...record,
      breachCooldownShiftsRemaining: Math.max(
        0,
        record.breachCooldownShiftsRemaining - 1,
      ),
    };
  }

  let delta = 0;
  if (
    outcome.completedAllStops &&
    outcome.onTimeRatio01 >= 0.95 &&
    outcome.unauthorizedSkipCount === 0 &&
    !outcome.coldChainBreach &&
    outcome.parcelDamageCount === 0
  ) {
    delta += 7;
  } else if (outcome.completedAllStops && outcome.onTimeRatio01 >= 0.82) {
    delta += 4;
  } else if (outcome.onTimeRatio01 < 0.7 || !outcome.completedAllStops) {
    delta -= 9;
  }

  delta -= outcome.unauthorizedSkipCount * 8;
  delta -= outcome.parcelDamageCount * 4;
  if (outcome.coldChainBreach) {
    delta -= 15;
  }

  const severeBreach =
    outcome.coldChainBreach ||
    outcome.unauthorizedSkipCount > 0 ||
    outcome.onTimeRatio01 < 0.6;

  const nextReputation = clampReputation(record.reputation + delta);
  const nextCooldown = severeBreach
    ? Math.max(record.breachCooldownShiftsRemaining, 2)
    : Math.max(0, record.breachCooldownShiftsRemaining - 1);

  return {
    carrierId: record.carrierId,
    reputation: nextReputation,
    slaTier: resolveSlaTierForReputation(nextReputation),
    completedContracts:
      outcome.completedAllStops && !severeBreach
        ? record.completedContracts + 1
        : record.completedContracts,
    breachCount: severeBreach ? record.breachCount + 1 : record.breachCount,
    breachCooldownShiftsRemaining: nextCooldown,
  };
}

export function isContractUnlocked(
  offer: CarrierContractOffer,
  stateSummary: ContractOfferStateSummary,
): { readonly unlocked: boolean; readonly blockReasons: readonly string[] } {
  const reasons: string[] = [];
  const repRecord = stateSummary.reputations[offer.carrierId];

  if (repRecord.breachCooldownShiftsRemaining > 0) {
    reasons.push('CARRIER_BREACH_COOLDOWN');
  }
  if (repRecord.reputation < MIN_REPUTATION_FOR_SLA_TIER[offer.requiredSlaTier]) {
    reasons.push('INSUFFICIENT_CARRIER_SLA_TIER');
  }
  if (offer.requiresColdChainCert && !stateSummary.coldChainCertified) {
    reasons.push('COLD_CHAIN_CERT_REQUIRED');
  }
  if (!offer.requiredVehicleTiers.includes(stateSummary.activeVehicleTier)) {
    reasons.push('INCOMPATIBLE_VEHICLE_TIER');
  }

  return {
    unlocked: reasons.length === 0,
    blockReasons: reasons,
  };
}

function contractKindLabelZhTw(kind: ContractKind): string {
  switch (kind) {
    case 'SPOT_SUBCONTRACT':
      return '臨時支援外包單';
    case 'FIXED_WAVE_ROUTE':
      return '固定波段區段約';
    case 'COLDCHAIN_CHARTER':
      return '雙溫層冷鏈專車';
    case 'SURGE_RELIEF':
      return '爆倉疏運加班單';
  }
}

function tiersForContractKind(
  kind: ContractKind,
  originDepotId: EastTaiwanDepotId,
): readonly FleetVehicleTier[] {
  let candidates: readonly FleetVehicleTier[];
  switch (kind) {
    case 'SPOT_SUBCONTRACT':
      candidates = ['TIER_0_SCOOTER_125', 'TIER_1_COMPACT_VAN', 'TIER_2A_BOX_3T5'];
      break;
    case 'FIXED_WAVE_ROUTE':
      candidates = ['TIER_1_COMPACT_VAN', 'TIER_2A_BOX_3T5', 'TIER_2B_REEFER_DUAL'];
      break;
    case 'COLDCHAIN_CHARTER':
      candidates = ['TIER_2B_REEFER_DUAL'];
      break;
    case 'SURGE_RELIEF':
      candidates = [
        'TIER_0_SCOOTER_125',
        'TIER_1_COMPACT_VAN',
        'TIER_2A_BOX_3T5',
        'TIER_2B_REEFER_DUAL',
      ];
      break;
  }
  const filtered = candidates.filter((t) => depotSupportsTier(originDepotId, t));
  return filtered.length > 0 ? filtered : ['TIER_1_COMPACT_VAN', 'TIER_2A_BOX_3T5'];
}

export function generateContractOffers(
  seed: number,
  stateSummary: ContractOfferStateSummary,
  depotId: EastTaiwanDepotId,
  count: number,
): readonly CarrierContractOffer[] {
  const safeCount = Math.max(0, Math.min(24, Math.trunc(count)));
  if (safeCount === 0) {
    return [];
  }

  const originDepot = getDepotById(depotId);
  const reachable = getReachableDepots(depotId);
  const depotSalt = originDepot.nameEn.length * 37 + originDepot.residentCarriers.length;
  const rng = mulberry32(
    mixDeterministicSeed(seed, stateSummary.dayIndex, depotSalt, stateSummary.driverRank),
  );

  const offers: CarrierContractOffer[] = [];
  const carriers = originDepot.residentCarriers;

  for (let i = 0; i < safeCount; i += 1) {
    const carrierIdx = Math.floor(rng() * carriers.length);
    const carrierId = carriers[carrierIdx] ?? 'lynx_home';
    const brandMeta = M3_PARODY_BRAND_META[carrierId];

    let kind: ContractKind;
    if (i === 0) {
      kind = depotSupportsTier(depotId, stateSummary.activeVehicleTier)
        ? 'SPOT_SUBCONTRACT'
        : 'FIXED_WAVE_ROUTE';
    } else {
      const kindRoll = rng();
      if (kindRoll < 0.32) {
        kind = 'SPOT_SUBCONTRACT';
      } else if (kindRoll < 0.62) {
        kind = 'FIXED_WAVE_ROUTE';
      } else if (kindRoll < 0.82 && brandMeta.supportsColdChain && originDepot.hasColdStorageDock) {
        kind = 'COLDCHAIN_CHARTER';
      } else {
        kind = 'SURGE_RELIEF';
      }
    }

    const destPick =
      kind === 'SPOT_SUBCONTRACT' || reachable.length === 0
        ? originDepot
        : (reachable[Math.floor(rng() * reachable.length)] ?? originDepot);

    let requiredSlaTier: CarrierSlaTier = 'BRONZE';
    if (kind === 'FIXED_WAVE_ROUTE') {
      requiredSlaTier = 'SILVER';
    } else if (kind === 'COLDCHAIN_CHARTER') {
      requiredSlaTier = 'GOLD';
    } else if (kind === 'SURGE_RELIEF' && i > 1 && rng() > 0.5) {
      requiredSlaTier = 'PLATINUM';
    }

    const requiredVehicleTiers = tiersForContractKind(kind, depotId);
    const includesScooter = requiredVehicleTiers.includes('TIER_0_SCOOTER_125');
    const stopCount = includesScooter
      ? 5 + Math.floor(rng() * 5)
      : 8 + Math.floor(rng() * 10);
    const avgParcelKg = kind === 'COLDCHAIN_CHARTER' ? 14 : includesScooter ? 2.4 : 11.5;
    const estimatedTotalWeightKg = Math.round(stopCount * avgParcelKg * 10) / 10;

    const kindMultiplier =
      kind === 'COLDCHAIN_CHARTER'
        ? 2.2
        : kind === 'SURGE_RELIEF'
          ? 1.5
          : kind === 'FIXED_WAVE_ROUTE'
            ? 1.25
            : 1.0;
    const basePayoutNtd =
      Math.round((stopCount * brandMeta.baseStopFeeNtd * kindMultiplier + 450) / 10) * 10;
    const slaBonusNtd = Math.round((basePayoutNtd * 0.22) / 10) * 10;
    const breachPenaltyNtd = Math.round((basePayoutNtd * 0.35) / 10) * 10;

    offers.push({
      contractId: `M3-${depotId}-${stateSummary.dayIndex}-${i + 1}`,
      carrierId,
      originDepotId: depotId,
      destinationDepotId: destPick.depotId,
      kind,
      requiredSlaTier,
      requiredVehicleTiers,
      requiresColdChainCert: kind === 'COLDCHAIN_CHARTER',
      stopCount,
      estimatedTotalWeightKg,
      basePayoutNtd,
      slaBonusNtd,
      breachPenaltyNtd,
      titleZhTw: `${brandMeta.labelZhTw}｜${originDepot.nameZhTw}→${destPick.nameZhTw} ${contractKindLabelZhTw(kind)}`,
    });
  }

  return offers;
}

interface EncodedForbiddenPattern {
  readonly codes: readonly number[];
  readonly wordBoundary: boolean;
}

const FORBIDDEN_CORPORATE_CODEPOINTS: readonly EncodedForbiddenPattern[] = [
  { codes: [0x0037, 0x002d, 0x0045, 0x004c, 0x0045, 0x0056, 0x0045, 0x004e], wordBoundary: false },
  { codes: [0x0037, 0x002d, 0x0031, 0x0031], wordBoundary: false },
  { codes: [0x5168, 0x5bb6], wordBoundary: false },
  { codes: [0x0046, 0x0061, 0x006d, 0x0069, 0x006c, 0x0079, 0x004d, 0x0061, 0x0072, 0x0074], wordBoundary: true },
  { codes: [0x9ed1, 0x8c93], wordBoundary: false },
  { codes: [0x5b85, 0x6025, 0x4fbf], wordBoundary: false },
  { codes: [0x0059, 0x0061, 0x006d, 0x0061, 0x0074, 0x006f], wordBoundary: true },
  { codes: [0x65b0, 0x7af9, 0x7269, 0x6d41], wordBoundary: false },
  { codes: [0x65b0, 0x7af9, 0x8ca8, 0x904b], wordBoundary: false },
  { codes: [0x5609, 0x91cc, 0x5927, 0x69ae], wordBoundary: false },
  { codes: [0x5927, 0x69ae, 0x8ca8, 0x904b], wordBoundary: false },
  { codes: [0x004b, 0x0065, 0x0072, 0x0072, 0x0079], wordBoundary: true },
  { codes: [0x5b85, 0x914d, 0x901a], wordBoundary: false },
  { codes: [0x0050, 0x0065, 0x006c, 0x0069, 0x0063, 0x0061, 0x006e], wordBoundary: true },
  { codes: [0x8766, 0x76ae], wordBoundary: false },
  { codes: [0x0053, 0x0068, 0x006f, 0x0070, 0x0065, 0x0065], wordBoundary: true },
  { codes: [0x4e2d, 0x83ef, 0x90f5, 0x653f], wordBoundary: false },
  { codes: [0x0069, 0x90f5, 0x7bb1], wordBoundary: false },
  { codes: [0x9806, 0x8c50], wordBoundary: false },
  { codes: [0x0053, 0x0046, 0x0020, 0x0045, 0x0078, 0x0070, 0x0072, 0x0065, 0x0073, 0x0073], wordBoundary: true },
  { codes: [0x0054, 0x006f, 0x0079, 0x006f, 0x0074, 0x0061], wordBoundary: true },
  { codes: [0x0043, 0x004d, 0x0043], wordBoundary: true },
  { codes: [0x0048, 0x0069, 0x006e, 0x006f], wordBoundary: true },
  { codes: [0x0046, 0x0075, 0x0073, 0x006f], wordBoundary: true },
  { codes: [0x0049, 0x0073, 0x0075, 0x007a, 0x0075], wordBoundary: true },
  { codes: [0x006d, 0x006f, 0x006d, 0x006f], wordBoundary: true },
  { codes: [0x0050, 0x0043, 0x0068, 0x006f, 0x006d, 0x0065], wordBoundary: true },
];

interface CompiledForbiddenMatcher {
  readonly label: string;
  readonly regex: RegExp;
}

function escapeRegexLiteral(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const COMPILED_FORBIDDEN_MATCHERS: readonly CompiledForbiddenMatcher[] =
  FORBIDDEN_CORPORATE_CODEPOINTS.map((entry) => {
    const decoded = String.fromCharCode(...entry.codes);
    const escaped = escapeRegexLiteral(decoded);
    const source = entry.wordBoundary ? `\\b${escaped}\\b` : escaped;
    return {
      label: decoded,
      regex: new RegExp(source, 'iu'),
    };
  });

export interface TrademarkViolation {
  readonly text: string;
  readonly pattern: string;
}

export interface TrademarkScanResult {
  readonly ok: boolean;
  readonly violations: readonly TrademarkViolation[];
}

export function assertZeroRealTrademarks(texts: readonly string[]): TrademarkScanResult {
  const violations: TrademarkViolation[] = [];
  for (const text of texts) {
    for (const matcher of COMPILED_FORBIDDEN_MATCHERS) {
      if (matcher.regex.test(text)) {
        violations.push({
          text,
          pattern: matcher.label,
        });
      }
    }
  }
  return {
    ok: violations.length === 0,
    violations,
  };
}

export function assertZeroRealTrademarksOrThrow(texts: readonly string[]): void {
  const result = assertZeroRealTrademarks(texts);
  if (!result.ok) {
    const first = result.violations[0];
    const detail = first !== undefined ? `${first.pattern} in "${first.text}"` : 'unknown';
    throw new Error(`REAL_TRADEMARK_VIOLATION: ${detail}`);
  }
}
