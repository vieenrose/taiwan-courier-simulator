import type { CorridorNodeId } from './corridorClosureGraph.ts';
import {
  HEAVY_COE_RIG_COUNT,
  type CourierVehicleClass,
} from './crosswindImpulseModel.ts';
import {
  msToBeaufort,
  type BeaufortScale,
  type TyphoonWeatherSnapshot,
} from './typhoonWeatherTimeline.ts';

export { HEAVY_COE_RIG_COUNT };

export const SAFE_PARODY_BRANDS = [
  '山貓宅急送',
  '竹風快運',
  '台灣海鷗通',
  '東油加油站',
] as const;

export type SafeParodyBrand = (typeof SAFE_PARODY_BRANDS)[number];

export const SAFE_PARODY_BRAND_CODES: Readonly<Record<SafeParodyBrand, string>> = {
  山貓宅急送: 'LYNX_EXPRESS',
  竹風快運: 'BAMBOO_WIND',
  台灣海鷗通: 'FORMOSA_GULL',
  東油加油站: 'EAST_OIL',
} as const;

export const RELIEF_PUBLIC_HUBS = [
  '花蓮港',
  '成功漁港',
  '玉里鎮公有市場',
  '光復',
  '豐濱',
  '池上',
] as const;

export type ReliefPublicHubZh = (typeof RELIEF_PUBLIC_HUBS)[number];

export const RELIEF_MISSION_CATEGORIES = [
  'disaster_relief_dry_rations',
  'cold_chain_medical_vaccine',
  'pre_landfall_harbor_evac',
] as const;

export type ReliefMissionCategory = (typeof RELIEF_MISSION_CATEGORIES)[number];

export const RELIEF_RISK_TIERS = ['tier_1_elevated', 'tier_2_severe', 'tier_3_extreme'] as const;

export type ReliefRiskTier = (typeof RELIEF_RISK_TIERS)[number];

export const VEHICLE_MAX_ALLOWED_BEAUFORT: Readonly<Record<CourierVehicleClass, BeaufortScale>> = {
  T0: 7,
  T1: 10,
  T2A: 11,
  T2B: 11,
} as const;

export interface ReliefDispatchWave {
  readonly waveId: string;
  readonly category: ReliefMissionCategory;
  readonly categoryLabelZh: string;
  readonly sponsorBrand: SafeParodyBrand;
  readonly sponsorBrandEn: string;
  readonly titleZh: string;
  readonly originNodeId: CorridorNodeId;
  readonly originHubZh: ReliefPublicHubZh;
  readonly destinationNodeId: CorridorNodeId;
  readonly destinationHubZh: ReliefPublicHubZh;
  readonly defaultWaypoints: readonly CorridorNodeId[];
  readonly nominalDistanceKm: number;
  readonly slaWindowSec: number;
  readonly riskTier: ReliefRiskTier;
  readonly allowedVehicleClasses: readonly CourierVehicleClass[];
  readonly requiresColdChain: boolean;
  readonly targetTempC: number | null;
  readonly basePayTwd: number;
  readonly hazardBonusMultiplier: number;
}

export interface FleetCatalogSummary {
  readonly allowedVehicleClasses: readonly CourierVehicleClass[];
  readonly heavyCoeRigCount: 0;
  readonly brands: readonly SafeParodyBrand[];
  readonly publicHubs: readonly ReliefPublicHubZh[];
}

export type ReliefLockoutCode =
  | 'eligible'
  | 'unknown_wave'
  | 't0_scooter_gale_lockout'
  | 'vehicle_wind_ceiling_exceeded'
  | 'vehicle_class_not_permitted_for_cargo';

export interface ReliefEligibilityResult {
  readonly eligible: boolean;
  readonly waveId: string;
  readonly vehicleClass: CourierVehicleClass;
  readonly effectiveBeaufort: BeaufortScale;
  readonly maxAllowedBeaufort: BeaufortScale;
  readonly lockoutCode: ReliefLockoutCode;
  readonly reasonZh: string;
}

export interface ReliefPayQuote {
  readonly waveId: string;
  readonly sponsorBrand: SafeParodyBrand;
  readonly riskTier: ReliefRiskTier;
  readonly eligible: boolean;
  readonly basePayTwd: number;
  readonly typhoonHazardAllowanceTwd: number;
  readonly motcDetourSubsidyTwd: number;
  readonly coldChainBackupBonusTwd: number;
  readonly totalQuotedPayTwd: number;
  readonly heavyCoeRigCount: 0;
}

export const EMERGENCY_RELIEF_WAVES: readonly ReliefDispatchWave[] = [
  {
    waveId: 'M9-RELIEF-01',
    category: 'pre_landfall_harbor_evac',
    categoryLabelZh: '登陸前港區撤離搶運',
    sponsorBrand: '台灣海鷗通',
    sponsorBrandEn: 'FORMOSA GULL LOGISTICS',
    titleZh: '花蓮港海事儀器登陸前撤離專車',
    originNodeId: 'hualien_port',
    originHubZh: '花蓮港',
    destinationNodeId: 'guangfu_t9',
    destinationHubZh: '光復',
    defaultWaypoints: ['hualien_port', 'shoufeng_t9', 'guangfu_t9'],
    nominalDistanceKm: 46.1,
    slaWindowSec: 3600,
    riskTier: 'tier_2_severe',
    allowedVehicleClasses: ['T1', 'T2A', 'T2B'],
    requiresColdChain: false,
    targetTempC: null,
    basePayTwd: 2400,
    hazardBonusMultiplier: 1.35,
  },
  {
    waveId: 'M9-RELIEF-02',
    category: 'pre_landfall_harbor_evac',
    categoryLabelZh: '登陸前港區撤離搶運',
    sponsorBrand: '台灣海鷗通',
    sponsorBrandEn: 'FORMOSA GULL LOGISTICS',
    titleZh: '成功漁港急凍漁獲與航標撤離轉運',
    originNodeId: 'chenggong_port',
    originHubZh: '成功漁港',
    destinationNodeId: 'yuli_market',
    destinationHubZh: '玉里鎮公有市場',
    defaultWaypoints: ['chenggong_port', 'changbin_t11', 'yuli_market'],
    nominalDistanceKm: 32.7,
    slaWindowSec: 3300,
    riskTier: 'tier_3_extreme',
    allowedVehicleClasses: ['T2A', 'T2B'],
    requiresColdChain: true,
    targetTempC: -18.0,
    basePayTwd: 3100,
    hazardBonusMultiplier: 1.55,
  },
  {
    waveId: 'M9-RELIEF-03',
    category: 'disaster_relief_dry_rations',
    categoryLabelZh: '防颱救災乾糧物資配送',
    sponsorBrand: '山貓宅急送',
    sponsorBrandEn: 'LYNX EXPRESS',
    titleZh: '光復至豐濱收容所防颱口糧緊急補給',
    originNodeId: 'guangfu_t9',
    originHubZh: '光復',
    destinationNodeId: 'fengbin_t11',
    destinationHubZh: '豐濱',
    defaultWaypoints: ['guangfu_t9', 'fengbin_t11'],
    nominalDistanceKm: 19.2,
    slaWindowSec: 2700,
    riskTier: 'tier_2_severe',
    allowedVehicleClasses: ['T0', 'T1', 'T2A'],
    requiresColdChain: false,
    targetTempC: null,
    basePayTwd: 1650,
    hazardBonusMultiplier: 1.4,
  },
  {
    waveId: 'M9-RELIEF-04',
    category: 'disaster_relief_dry_rations',
    categoryLabelZh: '防颱救災乾糧物資配送',
    sponsorBrand: '竹風快運',
    sponsorBrandEn: 'BAMBOO WIND FREIGHT',
    titleZh: '池上至玉里鎮公有市場真空米糧戰備配送',
    originNodeId: 'chishang_t9',
    originHubZh: '池上',
    destinationNodeId: 'yuli_market',
    destinationHubZh: '玉里鎮公有市場',
    defaultWaypoints: ['chishang_t9', 'yuli_market'],
    nominalDistanceKm: 28.2,
    slaWindowSec: 2400,
    riskTier: 'tier_1_elevated',
    allowedVehicleClasses: ['T0', 'T1', 'T2A', 'T2B'],
    requiresColdChain: false,
    targetTempC: null,
    basePayTwd: 1500,
    hazardBonusMultiplier: 1.25,
  },
  {
    waveId: 'M9-RELIEF-05',
    category: 'disaster_relief_dry_rations',
    categoryLabelZh: '防颱救災乾糧物資配送',
    sponsorBrand: '東油加油站',
    sponsorBrandEn: 'EAST OIL',
    titleZh: '東油加油站防災發電機備援乾電瓶補給',
    originNodeId: 'hualien_port',
    originHubZh: '花蓮港',
    destinationNodeId: 'fengbin_t11',
    destinationHubZh: '豐濱',
    defaultWaypoints: ['hualien_port', 'yanliao_t11', 'jiqi_t11', 'fengbin_t11'],
    nominalDistanceKm: 51.4,
    slaWindowSec: 4200,
    riskTier: 'tier_3_extreme',
    allowedVehicleClasses: ['T1', 'T2A'],
    requiresColdChain: false,
    targetTempC: null,
    basePayTwd: 2750,
    hazardBonusMultiplier: 1.5,
  },
  {
    waveId: 'M9-RELIEF-06',
    category: 'cold_chain_medical_vaccine',
    categoryLabelZh: '冷鏈醫療疫苗備援專車',
    sponsorBrand: '山貓宅急送',
    sponsorBrandEn: 'LYNX EXPRESS',
    titleZh: '花蓮港至玉里醫療冷藏疫苗備援專車',
    originNodeId: 'hualien_port',
    originHubZh: '花蓮港',
    destinationNodeId: 'yuli_market',
    destinationHubZh: '玉里鎮公有市場',
    defaultWaypoints: ['hualien_port', 'shoufeng_t9', 'guangfu_t9', 'ruisui_t9', 'yuli_market'],
    nominalDistanceKm: 90.3,
    slaWindowSec: 5400,
    riskTier: 'tier_2_severe',
    allowedVehicleClasses: ['T1', 'T2A', 'T2B'],
    requiresColdChain: true,
    targetTempC: 3.5,
    basePayTwd: 3600,
    hazardBonusMultiplier: 1.45,
  },
  {
    waveId: 'M9-RELIEF-07',
    category: 'cold_chain_medical_vaccine',
    categoryLabelZh: '冷鏈醫療疫苗備援專車',
    sponsorBrand: '竹風快運',
    sponsorBrandEn: 'BAMBOO WIND FREIGHT',
    titleZh: '玉里至成功漁港衛生所雙溫層血漿疫苗專車',
    originNodeId: 'yuli_market',
    originHubZh: '玉里鎮公有市場',
    destinationNodeId: 'chenggong_port',
    destinationHubZh: '成功漁港',
    defaultWaypoints: ['yuli_market', 'changbin_t11', 'chenggong_port'],
    nominalDistanceKm: 32.7,
    slaWindowSec: 3300,
    riskTier: 'tier_3_extreme',
    allowedVehicleClasses: ['T2A', 'T2B'],
    requiresColdChain: true,
    targetTempC: -18.0,
    basePayTwd: 3400,
    hazardBonusMultiplier: 1.6,
  },
  {
    waveId: 'M9-RELIEF-08',
    category: 'cold_chain_medical_vaccine',
    categoryLabelZh: '冷鏈醫療疫苗備援專車',
    sponsorBrand: '東油加油站',
    sponsorBrandEn: 'EAST OIL',
    titleZh: '池上至光復岸電預冷醫療試劑支援車',
    originNodeId: 'chishang_t9',
    originHubZh: '池上',
    destinationNodeId: 'guangfu_t9',
    destinationHubZh: '光復',
    defaultWaypoints: ['chishang_t9', 'yuli_market', 'ruisui_t9', 'guangfu_t9'],
    nominalDistanceKm: 72.4,
    slaWindowSec: 4500,
    riskTier: 'tier_2_severe',
    allowedVehicleClasses: ['T1', 'T2A', 'T2B'],
    requiresColdChain: true,
    targetTempC: 3.5,
    basePayTwd: 2950,
    hazardBonusMultiplier: 1.38,
  },
] as const;

export function getFleetCatalogSummary(): FleetCatalogSummary {
  return {
    allowedVehicleClasses: ['T0', 'T1', 'T2A', 'T2B'],
    heavyCoeRigCount: HEAVY_COE_RIG_COUNT,
    brands: SAFE_PARODY_BRANDS,
    publicHubs: RELIEF_PUBLIC_HUBS,
  };
}

export function getReliefWaveById(waveId: string): ReliefDispatchWave | null {
  for (const wave of EMERGENCY_RELIEF_WAVES) {
    if (wave.waveId === waveId) {
      return wave;
    }
  }
  return null;
}

export function listReliefWavesByCategory(
  category: ReliefMissionCategory,
): readonly ReliefDispatchWave[] {
  return EMERGENCY_RELIEF_WAVES.filter((w) => w.category === category);
}

function resolveEffectiveBeaufort(
  windInput: BeaufortScale | TyphoonWeatherSnapshot | { readonly windSpeedMs: number },
): BeaufortScale {
  if (typeof windInput === 'number') {
    const clamped = Math.min(12, Math.max(0, Math.trunc(windInput)));
    return clamped as BeaufortScale;
  }
  if ('gustBeaufort' in windInput) {
    return Math.max(windInput.sustainedBeaufort, msToBeaufort(windInput.gustWindMs * 0.9)) as BeaufortScale;
  }
  return msToBeaufort(windInput.windSpeedMs);
}

export function evaluateReliefEligibility(
  waveId: string,
  vehicleClass: CourierVehicleClass,
  windInput: BeaufortScale | TyphoonWeatherSnapshot | { readonly windSpeedMs: number },
): ReliefEligibilityResult {
  const effectiveBeaufort = resolveEffectiveBeaufort(windInput);
  const maxAllowedBeaufort = VEHICLE_MAX_ALLOWED_BEAUFORT[vehicleClass];
  const wave = getReliefWaveById(waveId);

  if (wave === null) {
    return {
      eligible: false,
      waveId,
      vehicleClass,
      effectiveBeaufort,
      maxAllowedBeaufort,
      lockoutCode: 'unknown_wave',
      reasonZh: `查無防颱救災班次代號：${waveId}`,
    };
  }

  if (vehicleClass === 'T0' && effectiveBeaufort > 7) {
    return {
      eligible: false,
      waveId,
      vehicleClass,
      effectiveBeaufort,
      maxAllowedBeaufort,
      lockoutCode: 't0_scooter_gale_lockout',
      reasonZh: `蒲氏風級達 ${effectiveBeaufort} 級（超過 7 級上限），T0 宅配機車依防颱職安規範強制鎖定禁止出勤`,
    };
  }

  if (effectiveBeaufort > maxAllowedBeaufort) {
    return {
      eligible: false,
      waveId,
      vehicleClass,
      effectiveBeaufort,
      maxAllowedBeaufort,
      lockoutCode: 'vehicle_wind_ceiling_exceeded',
      reasonZh: `蒲氏風級達 ${effectiveBeaufort} 級（超過 ${vehicleClass} 車種上限 ${maxAllowedBeaufort} 級），暫停派車`,
    };
  }

  if (!wave.allowedVehicleClasses.includes(vehicleClass)) {
    const cargoNote = wave.requiresColdChain ? '需溫控冷藏／冷凍廂體' : '載重容積不符';
    return {
      eligible: false,
      waveId,
      vehicleClass,
      effectiveBeaufort,
      maxAllowedBeaufort,
      lockoutCode: 'vehicle_class_not_permitted_for_cargo',
      reasonZh: `${vehicleClass} 車種不符本班次規格（${cargoNote}）`,
    };
  }

  return {
    eligible: true,
    waveId,
    vehicleClass,
    effectiveBeaufort,
    maxAllowedBeaufort,
    lockoutCode: 'eligible',
    reasonZh: `${wave.sponsorBrand}｜${wave.titleZh} 符合出勤資格`,
  };
}

export function quoteReliefDispatchPay(params: {
  readonly waveId: string;
  readonly vehicleClass: CourierVehicleClass;
  readonly beaufort: BeaufortScale;
  readonly detourExtraKm?: number;
}): ReliefPayQuote {
  const wave = getReliefWaveById(params.waveId);
  if (wave === null) {
    return {
      waveId: params.waveId,
      sponsorBrand: '山貓宅急送',
      riskTier: 'tier_1_elevated',
      eligible: false,
      basePayTwd: 0,
      typhoonHazardAllowanceTwd: 0,
      motcDetourSubsidyTwd: 0,
      coldChainBackupBonusTwd: 0,
      totalQuotedPayTwd: 0,
      heavyCoeRigCount: HEAVY_COE_RIG_COUNT,
    };
  }

  const eligibility = evaluateReliefEligibility(params.waveId, params.vehicleClass, params.beaufort);
  const safeDetourKm = Math.max(0, Number.isFinite(params.detourExtraKm) ? (params.detourExtraKm ?? 0) : 0);

  const beaufortStepBonus = Math.max(0, params.beaufort - 5) * 180;
  const tierFlatTwd =
    wave.riskTier === 'tier_3_extreme'
      ? 950
      : wave.riskTier === 'tier_2_severe'
        ? 600
        : 350;
  const typhoonHazardAllowanceTwd = Math.round(
    tierFlatTwd * wave.hazardBonusMultiplier + beaufortStepBonus,
  );
  const motcDetourSubsidyTwd = Math.round(safeDetourKm * 28);
  const coldChainBackupBonusTwd = wave.requiresColdChain ? 450 : 0;
  const totalQuotedPayTwd =
    wave.basePayTwd +
    typhoonHazardAllowanceTwd +
    motcDetourSubsidyTwd +
    coldChainBackupBonusTwd;

  return {
    waveId: wave.waveId,
    sponsorBrand: wave.sponsorBrand,
    riskTier: wave.riskTier,
    eligible: eligibility.eligible,
    basePayTwd: wave.basePayTwd,
    typhoonHazardAllowanceTwd,
    motcDetourSubsidyTwd,
    coldChainBackupBonusTwd,
    totalQuotedPayTwd,
    heavyCoeRigCount: HEAVY_COE_RIG_COUNT,
  };
}
