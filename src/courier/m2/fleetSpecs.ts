/**
 * @file fleetSpecs.ts
 * @description Milestone 2 pure-TypeScript vehicle physical specs, Taiwan 2020 5-ton
 * small-truck reform limits, curb-zone legality matrix, fuel/battery consumption curves,
 * and wet-weather braking/traction dynamics. Zero DOM / Babylon.js / Havok dependencies.
 */

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface Aabb2D {
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
}

export type FleetVehicleTier =
  | 'TIER_0_SCOOTER_125'
  | 'TIER_1_COMPACT_VAN'
  | 'TIER_2A_BOX_3T5'
  | 'TIER_2B_REEFER_DUAL';

export type SizeTier = 'S60' | 'S90' | 'S120' | 'S150';

export type TempTier = 'ambient' | 'chilled' | 'frozen';

export type TimeSlot = 'unassigned' | 'before_13' | 'slot_14_18';

export type StopArchetype =
  | 'depot'
  | 'ibox'
  | 'toutian'
  | 'cvs'
  | 'smart_locker'
  | 'guard_lobby';

export type SurfaceCondition = 'dry' | 'wet' | 'sea_spray';

export type CurbZoneType =
  | 'scooter_bay'
  | 'narrow_alley'
  | 'yellow_line'
  | 'red_line'
  | 'loading_bay'
  | 'cvs_apron'
  | 'depot_dock';

export type SafeParodyBrandId =
  | 'lynx_home'
  | 'gull_way'
  | 'wind_grid'
  | 'tung_jung'
  | 'jupi_smartbox'
  | 'bobo_swift'
  | 'pcfast_netdash'
  | 'koowind'
  | 'formosa_post'
  | 'mart_8_12'
  | 'all_neighbor'
  | 'lucky_haoke';

export interface ParodyBrandMeta {
  readonly id: SafeParodyBrandId;
  readonly nameZhTw: string;
  readonly nameEn: string;
  readonly primaryHex: string;
  readonly accentHex: string;
  readonly roleHint: string;
}

export const M2_PARODY_BRANDS: Readonly<Record<SafeParodyBrandId, ParodyBrandMeta>> =
  Object.freeze({
    lynx_home: Object.freeze({
      id: 'lynx_home',
      nameZhTw: '山貓宅急送',
      nameEn: 'LynxHome Express',
      primaryHex: '#F3EAD8',
      accentHex: '#1F6E58',
      roleHint: 'Dual-zone cold-chain carrier & regional 營業所 operator',
    }),
    gull_way: Object.freeze({
      id: 'gull_way',
      nameZhTw: '台灣海鷗通',
      nameEn: 'GullWay Express',
      primaryHex: '#FFFFFF',
      accentHex: '#F26B4E',
      roleHint: 'Corridor compact van & eutectic roll-cage carrier',
    }),
    wind_grid: Object.freeze({
      id: 'wind_grid',
      nameZhTw: '竹風快運',
      nameEn: 'WindGrid Logistics',
      primaryHex: '#F8FAFC',
      accentHex: '#0284C7',
      roleHint: 'Coastal Tue/Fri fixed-wave & 3.5t–5t box truck operator',
    }),
    tung_jung: Object.freeze({
      id: 'tung_jung',
      nameZhTw: '東榮貨運',
      nameEn: 'TungJung Express',
      primaryHex: '#F1F5F9',
      accentHex: '#D97706',
      roleHint: 'Town commercial parcel & town-plaza shuttle freight',
    }),
    jupi_smartbox: Object.freeze({
      id: 'jupi_smartbox',
      nameZhTw: '橘皮智取店',
      nameEn: 'JuPi SmartBox',
      primaryHex: '#FFF7ED',
      accentHex: '#EA580C',
      roleHint: '24h unmanned smart-locker storefront network',
    }),
    bobo_swift: Object.freeze({
      id: 'bobo_swift',
      nameZhTw: '波波購・波波速配',
      nameEn: 'BoBo Swift',
      primaryHex: '#FDF2F8',
      accentHex: '#DB2777',
      roleHint: 'Festival promotion B2C marketplace',
    }),
    pcfast_netdash: Object.freeze({
      id: 'pcfast_netdash',
      nameZhTw: 'PC快購 24h・網速配',
      nameEn: 'PCFast NetDash',
      primaryHex: '#FEF2F2',
      accentHex: '#DC2626',
      roleHint: '24h electronics & fragile parcel shipper',
    }),
    koowind: Object.freeze({
      id: 'koowind',
      nameZhTw: '酷風購',
      nameEn: 'KooWind',
      primaryHex: '#EFF6FF',
      accentHex: '#2563EB',
      roleHint: 'High-density household parcel e-commerce shipper',
    }),
    formosa_post: Object.freeze({
      id: 'formosa_post',
      nameZhTw: '東華郵務 e郵櫃',
      nameEn: 'Formosa Post e-PostBox',
      primaryHex: '#ECFDF5',
      accentHex: '#15803D',
      roleHint: 'Public smart postal locker & Tier 0 scooter parcel service',
    }),
    mart_8_12: Object.freeze({
      id: 'mart_8_12',
      nameZhTw: '8-TWELVE 便利通',
      nameEn: '8-12 Mart',
      primaryHex: '#FFFBEB',
      accentHex: '#16A34A',
      roleHint: '24h convenience store pickup, roll-cage dock & locker overflow partner',
    }),
    all_neighbor: Object.freeze({
      id: 'all_neighbor',
      nameZhTw: '全鄰超商',
      nameEn: 'AllNeighbor Mart',
      primaryHex: '#F0FDF4',
      accentHex: '#0EA5E9',
      roleHint: '24h convenience store cold-chain & roll-cage partner',
    }),
    lucky_haoke: Object.freeze({
      id: 'lucky_haoke',
      nameZhTw: '來福好客超商',
      nameEn: 'LuckyMart HaoKe',
      primaryHex: '#FEFCE8',
      accentHex: '#E11D48',
      roleHint: 'Highway rest-stop & town corner convenience store',
    }),
  });

export const ALL_FLEET_VEHICLE_TIERS: readonly FleetVehicleTier[] = Object.freeze([
  'TIER_0_SCOOTER_125',
  'TIER_1_COMPACT_VAN',
  'TIER_2A_BOX_3T5',
  'TIER_2B_REEFER_DUAL',
] as const);

export const SIZE_TIER_RANK: Readonly<Record<SizeTier, number>> = Object.freeze({
  S60: 1,
  S90: 2,
  S120: 3,
  S150: 4,
});

/**
 * Taiwan MOTC 2020 5-ton small-truck reform & East-Taiwan tunnel envelope limits.
 * Heavy COE semi-rigs are strictly excluded everywhere (heavyCoeRigAllowed === false).
 */
export const TAIWAN_5T_REFORM_LIMITS = Object.freeze({
  maxSmallTruckLengthM: 6.0,
  maxSmallTruckGvwKg: 5000,
  yuchangTunnelMaxLengthM: 12.2,
  yuchangTunnelMaxGvwKg: 21000,
  heavyCoeRigAllowed: false as const,
  heavyCoeRigCount: 0 as const,
});

export type EnergyUnit = 'L_FUEL' | 'KWH_BATTERY';

export interface EnergyConsumptionCurve {
  readonly unit: EnergyUnit;
  readonly tankOrPackCapacity: number;
  readonly idlePerHour: number;
  readonly baseCruisePerKm: number;
  readonly aerodynamicDragPerKmAt80Kmh: number;
  readonly payloadPerTonKm: number;
  readonly climbPerPctGradeKm: number;
  readonly reeferAuxPerHour: number;
}

export interface WetSurfaceDynamics {
  readonly dryFrictionMu: number;
  readonly wetTractionMultiplier: number;
  readonly seaSprayTractionMultiplier: number;
  readonly wetBrakingDistanceMultiplier: number;
  readonly seaSprayBrakingDistanceMultiplier: number;
  readonly absEquipped: boolean;
}

export interface FleetVehicleSpec {
  readonly tier: FleetVehicleTier;
  readonly labelZhTw: string;
  readonly labelEn: string;
  readonly inspirationArchetype: string;
  readonly lengthM: number;
  readonly widthM: number;
  readonly heightM: number;
  readonly wheelbaseM: number;
  readonly curbMassKg: number;
  readonly maxPayloadKg: number;
  readonly gvwKg: number;
  readonly turningRadiusM: number;
  readonly maxClimbGradePct: number;
  readonly maxCruiseSpeedKmh: number;
  readonly cabEyeHeightM: number;
  readonly maxParcelCount: number;
  readonly maxAllowedSizeTier: SizeTier;
  readonly maxRollCages: number;
  readonly hasHydraulicTailLift: boolean;
  readonly hasDualZoneReefer: boolean;
  readonly supportedTempTiers: readonly TempTier[];
  readonly dismountCycleSec: number;
  readonly heavyCoeRigAllowed: false;
  readonly consumptionCurve: EnergyConsumptionCurve;
  readonly wetDynamics: WetSurfaceDynamics;
}

export const FLEET_VEHICLE_SPECS: Readonly<Record<FleetVehicleTier, FleetVehicleSpec>> =
  Object.freeze({
    TIER_0_SCOOTER_125: Object.freeze({
      tier: 'TIER_0_SCOOTER_125',
      labelZhTw: '125cc 國民商用速配機車',
      labelEn: '125cc Commercial Delivery Scooter',
      inspirationArchetype: '野狼125 / 商用寬架速克達 / 郵務保溫箱機車',
      lengthM: 1.86,
      widthM: 0.72,
      heightM: 1.18,
      wheelbaseM: 1.28,
      curbMassKg: 118,
      maxPayloadKg: 45,
      gvwKg: 163,
      turningRadiusM: 2.05,
      maxClimbGradePct: 18.0,
      maxCruiseSpeedKmh: 78,
      cabEyeHeightM: 1.38,
      maxParcelCount: 7,
      maxAllowedSizeTier: 'S90',
      maxRollCages: 0,
      hasHydraulicTailLift: false,
      hasDualZoneReefer: false,
      supportedTempTiers: Object.freeze(['ambient', 'chilled'] as const),
      dismountCycleSec: 0.4,
      heavyCoeRigAllowed: false,
      consumptionCurve: Object.freeze({
        unit: 'L_FUEL',
        tankOrPackCapacity: 6.2,
        idlePerHour: 0.22,
        baseCruisePerKm: 0.021,
        aerodynamicDragPerKmAt80Kmh: 0.008,
        payloadPerTonKm: 0.045,
        climbPerPctGradeKm: 0.0024,
        reeferAuxPerHour: 0,
      }),
      wetDynamics: Object.freeze({
        dryFrictionMu: 0.82,
        wetTractionMultiplier: 0.72,
        seaSprayTractionMultiplier: 0.64,
        wetBrakingDistanceMultiplier: 1.38,
        seaSprayBrakingDistanceMultiplier: 1.54,
        absEquipped: true,
      }),
    }),
    TIER_1_COMPACT_VAN: Object.freeze({
      tier: 'TIER_1_COMPACT_VAN',
      labelZhTw: '1.5L 輕型商用廂型車',
      labelEn: '1.5L Compact Delivery Van',
      inspirationArchetype: 'Town Ace Van / CMC J Space 1.5L',
      lengthM: 4.27,
      widthM: 1.68,
      heightM: 1.92,
      wheelbaseM: 2.65,
      curbMassKg: 1200,
      maxPayloadKg: 850,
      gvwKg: 2050,
      turningRadiusM: 4.9,
      maxClimbGradePct: 22.0,
      maxCruiseSpeedKmh: 110,
      cabEyeHeightM: 1.48,
      maxParcelCount: 28,
      maxAllowedSizeTier: 'S150',
      maxRollCages: 0,
      hasHydraulicTailLift: false,
      hasDualZoneReefer: false,
      supportedTempTiers: Object.freeze(['ambient', 'chilled', 'frozen'] as const),
      dismountCycleSec: 1.1,
      heavyCoeRigAllowed: false,
      consumptionCurve: Object.freeze({
        unit: 'L_FUEL',
        tankOrPackCapacity: 43,
        idlePerHour: 0.75,
        baseCruisePerKm: 0.072,
        aerodynamicDragPerKmAt80Kmh: 0.019,
        payloadPerTonKm: 0.018,
        climbPerPctGradeKm: 0.0075,
        reeferAuxPerHour: 0.08,
      }),
      wetDynamics: Object.freeze({
        dryFrictionMu: 0.88,
        wetTractionMultiplier: 0.78,
        seaSprayTractionMultiplier: 0.71,
        wetBrakingDistanceMultiplier: 1.28,
        seaSprayBrakingDistanceMultiplier: 1.4,
        absEquipped: true,
      }),
    }),
    TIER_2A_BOX_3T5: Object.freeze({
      tier: 'TIER_2A_BOX_3T5',
      labelZhTw: '五噸級升降尾門乾貨廂車',
      labelEn: '3.5t–5t Commercial Dry Box Truck',
      inspirationArchetype: '2020五噸新制 Hino 300 / Fuso Canter 14尺乾貨車',
      lengthM: 5.85,
      widthM: 1.99,
      heightM: 2.78,
      wheelbaseM: 3.38,
      curbMassKg: 2750,
      maxPayloadKg: 2150,
      gvwKg: 4900,
      turningRadiusM: 5.6,
      maxClimbGradePct: 24.0,
      maxCruiseSpeedKmh: 100,
      cabEyeHeightM: 1.86,
      maxParcelCount: 76,
      maxAllowedSizeTier: 'S150',
      maxRollCages: 4,
      hasHydraulicTailLift: true,
      hasDualZoneReefer: false,
      supportedTempTiers: Object.freeze(['ambient'] as const),
      dismountCycleSec: 1.35,
      heavyCoeRigAllowed: false,
      consumptionCurve: Object.freeze({
        unit: 'L_FUEL',
        tankOrPackCapacity: 100,
        idlePerHour: 1.25,
        baseCruisePerKm: 0.128,
        aerodynamicDragPerKmAt80Kmh: 0.036,
        payloadPerTonKm: 0.022,
        climbPerPctGradeKm: 0.016,
        reeferAuxPerHour: 0,
      }),
      wetDynamics: Object.freeze({
        dryFrictionMu: 0.84,
        wetTractionMultiplier: 0.76,
        seaSprayTractionMultiplier: 0.69,
        wetBrakingDistanceMultiplier: 1.32,
        seaSprayBrakingDistanceMultiplier: 1.45,
        absEquipped: true,
      }),
    }),
    TIER_2B_REEFER_DUAL: Object.freeze({
      tier: 'TIER_2B_REEFER_DUAL',
      labelZhTw: '五噸級雙溫層冷凍冷藏升降車',
      labelEn: '3.5t–5t Dual-Zone Reefer Box Truck',
      inspirationArchetype: '2020五噸新制雙溫層保溫車厢 (-18°C / 0–7°C) + 升降尾門',
      lengthM: 5.95,
      widthM: 2.04,
      heightM: 2.88,
      wheelbaseM: 3.4,
      curbMassKg: 3050,
      maxPayloadKg: 1900,
      gvwKg: 4950,
      turningRadiusM: 5.7,
      maxClimbGradePct: 21.0,
      maxCruiseSpeedKmh: 98,
      cabEyeHeightM: 1.88,
      maxParcelCount: 68,
      maxAllowedSizeTier: 'S150',
      maxRollCages: 4,
      hasHydraulicTailLift: true,
      hasDualZoneReefer: true,
      supportedTempTiers: Object.freeze(['ambient', 'chilled', 'frozen'] as const),
      dismountCycleSec: 1.4,
      heavyCoeRigAllowed: false,
      consumptionCurve: Object.freeze({
        unit: 'L_FUEL',
        tankOrPackCapacity: 100,
        idlePerHour: 1.4,
        baseCruisePerKm: 0.136,
        aerodynamicDragPerKmAt80Kmh: 0.039,
        payloadPerTonKm: 0.024,
        climbPerPctGradeKm: 0.018,
        reeferAuxPerHour: 1.65,
      }),
      wetDynamics: Object.freeze({
        dryFrictionMu: 0.83,
        wetTractionMultiplier: 0.75,
        seaSprayTractionMultiplier: 0.68,
        wetBrakingDistanceMultiplier: 1.35,
        seaSprayBrakingDistanceMultiplier: 1.48,
        absEquipped: true,
      }),
    }),
  });

export interface CurbZoneRule {
  readonly zone: CurbZoneType;
  readonly allowed: boolean;
  readonly maxLegalDwellSec: number | null;
  readonly requiresHazardFlashers: boolean;
  readonly tailLiftDeployAllowed: boolean;
  readonly minAlleyOrApronWidthM: number;
  readonly baseFineNtd: number;
  readonly heavyCoeRigAllowed: false;
}

export const CURB_LEGALITY_MATRIX: Readonly<
  Record<FleetVehicleTier, Readonly<Record<CurbZoneType, CurbZoneRule>>>
> = Object.freeze({
  TIER_0_SCOOTER_125: Object.freeze({
    scooter_bay: Object.freeze({
      zone: 'scooter_bay',
      allowed: true,
      maxLegalDwellSec: null,
      requiresHazardFlashers: false,
      tailLiftDeployAllowed: false,
      minAlleyOrApronWidthM: 0.9,
      baseFineNtd: 0,
      heavyCoeRigAllowed: false,
    }),
    narrow_alley: Object.freeze({
      zone: 'narrow_alley',
      allowed: true,
      maxLegalDwellSec: 600,
      requiresHazardFlashers: false,
      tailLiftDeployAllowed: false,
      minAlleyOrApronWidthM: 1.5,
      baseFineNtd: 0,
      heavyCoeRigAllowed: false,
    }),
    yellow_line: Object.freeze({
      zone: 'yellow_line',
      allowed: true,
      maxLegalDwellSec: 180,
      requiresHazardFlashers: true,
      tailLiftDeployAllowed: false,
      minAlleyOrApronWidthM: 1.2,
      baseFineNtd: 600,
      heavyCoeRigAllowed: false,
    }),
    red_line: Object.freeze({
      zone: 'red_line',
      allowed: false,
      maxLegalDwellSec: 0,
      requiresHazardFlashers: false,
      tailLiftDeployAllowed: false,
      minAlleyOrApronWidthM: 1.2,
      baseFineNtd: 600,
      heavyCoeRigAllowed: false,
    }),
    loading_bay: Object.freeze({
      zone: 'loading_bay',
      allowed: true,
      maxLegalDwellSec: 1200,
      requiresHazardFlashers: false,
      tailLiftDeployAllowed: false,
      minAlleyOrApronWidthM: 2.0,
      baseFineNtd: 600,
      heavyCoeRigAllowed: false,
    }),
    cvs_apron: Object.freeze({
      zone: 'cvs_apron',
      allowed: true,
      maxLegalDwellSec: 1800,
      requiresHazardFlashers: false,
      tailLiftDeployAllowed: false,
      minAlleyOrApronWidthM: 2.0,
      baseFineNtd: 0,
      heavyCoeRigAllowed: false,
    }),
    depot_dock: Object.freeze({
      zone: 'depot_dock',
      allowed: true,
      maxLegalDwellSec: null,
      requiresHazardFlashers: false,
      tailLiftDeployAllowed: false,
      minAlleyOrApronWidthM: 2.0,
      baseFineNtd: 0,
      heavyCoeRigAllowed: false,
    }),
  }),
  TIER_1_COMPACT_VAN: Object.freeze({
    scooter_bay: Object.freeze({
      zone: 'scooter_bay',
      allowed: false,
      maxLegalDwellSec: 0,
      requiresHazardFlashers: false,
      tailLiftDeployAllowed: false,
      minAlleyOrApronWidthM: 2.2,
      baseFineNtd: 900,
      heavyCoeRigAllowed: false,
    }),
    narrow_alley: Object.freeze({
      zone: 'narrow_alley',
      allowed: false,
      maxLegalDwellSec: 0,
      requiresHazardFlashers: false,
      tailLiftDeployAllowed: false,
      minAlleyOrApronWidthM: 2.8,
      baseFineNtd: 900,
      heavyCoeRigAllowed: false,
    }),
    yellow_line: Object.freeze({
      zone: 'yellow_line',
      allowed: true,
      maxLegalDwellSec: 180,
      requiresHazardFlashers: true,
      tailLiftDeployAllowed: false,
      minAlleyOrApronWidthM: 2.2,
      baseFineNtd: 600,
      heavyCoeRigAllowed: false,
    }),
    red_line: Object.freeze({
      zone: 'red_line',
      allowed: false,
      maxLegalDwellSec: 0,
      requiresHazardFlashers: false,
      tailLiftDeployAllowed: false,
      minAlleyOrApronWidthM: 2.2,
      baseFineNtd: 900,
      heavyCoeRigAllowed: false,
    }),
    loading_bay: Object.freeze({
      zone: 'loading_bay',
      allowed: true,
      maxLegalDwellSec: 1200,
      requiresHazardFlashers: false,
      tailLiftDeployAllowed: false,
      minAlleyOrApronWidthM: 2.5,
      baseFineNtd: 600,
      heavyCoeRigAllowed: false,
    }),
    cvs_apron: Object.freeze({
      zone: 'cvs_apron',
      allowed: true,
      maxLegalDwellSec: 1800,
      requiresHazardFlashers: false,
      tailLiftDeployAllowed: false,
      minAlleyOrApronWidthM: 2.8,
      baseFineNtd: 0,
      heavyCoeRigAllowed: false,
    }),
    depot_dock: Object.freeze({
      zone: 'depot_dock',
      allowed: true,
      maxLegalDwellSec: null,
      requiresHazardFlashers: false,
      tailLiftDeployAllowed: false,
      minAlleyOrApronWidthM: 3.0,
      baseFineNtd: 0,
      heavyCoeRigAllowed: false,
    }),
  }),
  TIER_2A_BOX_3T5: Object.freeze({
    scooter_bay: Object.freeze({
      zone: 'scooter_bay',
      allowed: false,
      maxLegalDwellSec: 0,
      requiresHazardFlashers: false,
      tailLiftDeployAllowed: false,
      minAlleyOrApronWidthM: 3.2,
      baseFineNtd: 1200,
      heavyCoeRigAllowed: false,
    }),
    narrow_alley: Object.freeze({
      zone: 'narrow_alley',
      allowed: false,
      maxLegalDwellSec: 0,
      requiresHazardFlashers: false,
      tailLiftDeployAllowed: false,
      minAlleyOrApronWidthM: 3.5,
      baseFineNtd: 1200,
      heavyCoeRigAllowed: false,
    }),
    yellow_line: Object.freeze({
      zone: 'yellow_line',
      allowed: true,
      maxLegalDwellSec: 180,
      requiresHazardFlashers: true,
      tailLiftDeployAllowed: false,
      minAlleyOrApronWidthM: 2.8,
      baseFineNtd: 600,
      heavyCoeRigAllowed: false,
    }),
    red_line: Object.freeze({
      zone: 'red_line',
      allowed: false,
      maxLegalDwellSec: 0,
      requiresHazardFlashers: false,
      tailLiftDeployAllowed: false,
      minAlleyOrApronWidthM: 2.8,
      baseFineNtd: 1200,
      heavyCoeRigAllowed: false,
    }),
    loading_bay: Object.freeze({
      zone: 'loading_bay',
      allowed: true,
      maxLegalDwellSec: 1200,
      requiresHazardFlashers: true,
      tailLiftDeployAllowed: true,
      minAlleyOrApronWidthM: 3.2,
      baseFineNtd: 600,
      heavyCoeRigAllowed: false,
    }),
    cvs_apron: Object.freeze({
      zone: 'cvs_apron',
      allowed: true,
      maxLegalDwellSec: 1800,
      requiresHazardFlashers: true,
      tailLiftDeployAllowed: true,
      minAlleyOrApronWidthM: 3.5,
      baseFineNtd: 0,
      heavyCoeRigAllowed: false,
    }),
    depot_dock: Object.freeze({
      zone: 'depot_dock',
      allowed: true,
      maxLegalDwellSec: null,
      requiresHazardFlashers: false,
      tailLiftDeployAllowed: true,
      minAlleyOrApronWidthM: 3.5,
      baseFineNtd: 0,
      heavyCoeRigAllowed: false,
    }),
  }),
  TIER_2B_REEFER_DUAL: Object.freeze({
    scooter_bay: Object.freeze({
      zone: 'scooter_bay',
      allowed: false,
      maxLegalDwellSec: 0,
      requiresHazardFlashers: false,
      tailLiftDeployAllowed: false,
      minAlleyOrApronWidthM: 3.2,
      baseFineNtd: 1200,
      heavyCoeRigAllowed: false,
    }),
    narrow_alley: Object.freeze({
      zone: 'narrow_alley',
      allowed: false,
      maxLegalDwellSec: 0,
      requiresHazardFlashers: false,
      tailLiftDeployAllowed: false,
      minAlleyOrApronWidthM: 3.5,
      baseFineNtd: 1200,
      heavyCoeRigAllowed: false,
    }),
    yellow_line: Object.freeze({
      zone: 'yellow_line',
      allowed: true,
      maxLegalDwellSec: 180,
      requiresHazardFlashers: true,
      tailLiftDeployAllowed: false,
      minAlleyOrApronWidthM: 2.8,
      baseFineNtd: 600,
      heavyCoeRigAllowed: false,
    }),
    red_line: Object.freeze({
      zone: 'red_line',
      allowed: false,
      maxLegalDwellSec: 0,
      requiresHazardFlashers: false,
      tailLiftDeployAllowed: false,
      minAlleyOrApronWidthM: 2.8,
      baseFineNtd: 1200,
      heavyCoeRigAllowed: false,
    }),
    loading_bay: Object.freeze({
      zone: 'loading_bay',
      allowed: true,
      maxLegalDwellSec: 1200,
      requiresHazardFlashers: true,
      tailLiftDeployAllowed: true,
      minAlleyOrApronWidthM: 3.2,
      baseFineNtd: 600,
      heavyCoeRigAllowed: false,
    }),
    cvs_apron: Object.freeze({
      zone: 'cvs_apron',
      allowed: true,
      maxLegalDwellSec: 1800,
      requiresHazardFlashers: true,
      tailLiftDeployAllowed: true,
      minAlleyOrApronWidthM: 3.5,
      baseFineNtd: 0,
      heavyCoeRigAllowed: false,
    }),
    depot_dock: Object.freeze({
      zone: 'depot_dock',
      allowed: true,
      maxLegalDwellSec: null,
      requiresHazardFlashers: false,
      tailLiftDeployAllowed: true,
      minAlleyOrApronWidthM: 3.5,
      baseFineNtd: 0,
      heavyCoeRigAllowed: false,
    }),
  }),
});

export interface Taiwan5tComplianceResult {
  readonly compliant: boolean;
  readonly lengthWithin6m: boolean;
  readonly gvwWithin5000Kg: boolean;
  readonly massAccountingExact: boolean;
  readonly yuchangTunnelLegal: boolean;
  readonly heavyCoeRigAllowed: false;
}

export function validateTaiwan5tReformCompliance(
  tier: FleetVehicleTier,
): Taiwan5tComplianceResult {
  const spec = FLEET_VEHICLE_SPECS[tier];
  const lengthWithin6m = spec.lengthM <= TAIWAN_5T_REFORM_LIMITS.maxSmallTruckLengthM;
  const gvwWithin5000Kg = spec.gvwKg <= TAIWAN_5T_REFORM_LIMITS.maxSmallTruckGvwKg;
  const massAccountingExact = spec.curbMassKg + spec.maxPayloadKg === spec.gvwKg;
  const yuchangTunnelLegal =
    spec.lengthM <= TAIWAN_5T_REFORM_LIMITS.yuchangTunnelMaxLengthM &&
    spec.gvwKg <= TAIWAN_5T_REFORM_LIMITS.yuchangTunnelMaxGvwKg;

  return Object.freeze({
    compliant:
      lengthWithin6m &&
      gvwWithin5000Kg &&
      massAccountingExact &&
      yuchangTunnelLegal &&
      spec.heavyCoeRigAllowed === false,
    lengthWithin6m,
    gvwWithin5000Kg,
    massAccountingExact,
    yuchangTunnelLegal,
    heavyCoeRigAllowed: false,
  });
}

export interface CurbEvaluationInput {
  readonly tier: FleetVehicleTier;
  readonly zone: CurbZoneType;
  readonly dwellSec: number;
  readonly hazardFlashersOn: boolean;
  readonly requestingTailLift: boolean;
  readonly rearApronClearanceM?: number;
  readonly availableWidthM?: number;
}

export interface CurbEvaluationVerdict {
  readonly legalParking: boolean;
  readonly tailLiftPermitted: boolean;
  readonly remainingGraceSec: number | null;
  readonly fineNtd: number;
  readonly violationCode:
    | 'NONE'
    | 'SCOOTER_BAY_ILLEGAL_FOR_FOUR_WHEEL'
    | 'NARROW_ALLEY_WIDTH_BARRED'
    | 'RED_LINE_ZERO_GRACE'
    | 'YELLOW_LINE_HAZARDS_REQUIRED'
    | 'DWELL_LIMIT_EXCEEDED'
    | 'TAIL_LIFT_REQUIRES_COMMERCIAL_APRON'
    | 'TAIL_LIFT_REAR_CLEARANCE_INSUFFICIENT';
  readonly hudAlertZhTw: string;
  readonly heavyCoeRigAllowed: false;
}

export function evaluateFleetCurbLegality(
  input: CurbEvaluationInput,
): CurbEvaluationVerdict {
  const spec = FLEET_VEHICLE_SPECS[input.tier];
  const rule = CURB_LEGALITY_MATRIX[input.tier][input.zone];
  const rearClearance = input.rearApronClearanceM ?? 3.0;
  const widthM = input.availableWidthM ?? rule.minAlleyOrApronWidthM;

  if (!rule.allowed) {
    if (input.zone === 'scooter_bay') {
      return Object.freeze({
        legalParking: false,
        tailLiftPermitted: false,
        remainingGraceSec: 0,
        fineNtd: rule.baseFineNtd,
        violationCode: 'SCOOTER_BAY_ILLEGAL_FOR_FOUR_WHEEL',
        hudAlertZhTw: '違規佔用機車格：四輪貨車禁止停放機車格',
        heavyCoeRigAllowed: false,
      });
    }
    if (input.zone === 'narrow_alley') {
      return Object.freeze({
        legalParking: false,
        tailLiftPermitted: false,
        remainingGraceSec: 0,
        fineNtd: rule.baseFineNtd,
        violationCode: 'NARROW_ALLEY_WIDTH_BARRED',
        hudAlertZhTw: '窄巷禁入警告：車寬過大禁止駛入或臨停窄巷',
        heavyCoeRigAllowed: false,
      });
    }
    return Object.freeze({
      legalParking: false,
      tailLiftPermitted: false,
      remainingGraceSec: 0,
      fineNtd: rule.baseFineNtd,
      violationCode: 'RED_LINE_ZERO_GRACE',
      hudAlertZhTw: '紅線違停警告：全時段禁止臨時停車',
      heavyCoeRigAllowed: false,
    });
  }

  if (widthM < rule.minAlleyOrApronWidthM) {
    return Object.freeze({
      legalParking: false,
      tailLiftPermitted: false,
      remainingGraceSec: 0,
      fineNtd: Math.max(600, rule.baseFineNtd),
      violationCode: 'NARROW_ALLEY_WIDTH_BARRED',
      hudAlertZhTw: '空間淨寬不足：阻礙巷道通行',
      heavyCoeRigAllowed: false,
    });
  }

  if (rule.requiresHazardFlashers && !input.hazardFlashersOn) {
    return Object.freeze({
      legalParking: false,
      tailLiftPermitted: false,
      remainingGraceSec: 0,
      fineNtd: Math.max(600, rule.baseFineNtd),
      violationCode: 'YELLOW_LINE_HAZARDS_REQUIRED',
      hudAlertZhTw: '請開啟雙黃燈：商用臨停未開啟危險警告燈',
      heavyCoeRigAllowed: false,
    });
  }

  const remainingGraceSec =
    rule.maxLegalDwellSec === null
      ? null
      : Math.max(0, rule.maxLegalDwellSec - input.dwellSec);

  if (rule.maxLegalDwellSec !== null && input.dwellSec > rule.maxLegalDwellSec) {
    return Object.freeze({
      legalParking: false,
      tailLiftPermitted: false,
      remainingGraceSec: 0,
      fineNtd: Math.max(600, rule.baseFineNtd),
      violationCode: 'DWELL_LIMIT_EXCEEDED',
      hudAlertZhTw: '臨停逾時違規：已超過法定裝卸貨時間上限',
      heavyCoeRigAllowed: false,
    });
  }

  const rawTailLiftAllowed =
    spec.hasHydraulicTailLift &&
    rule.tailLiftDeployAllowed &&
    (input.zone === 'depot_dock' || input.hazardFlashersOn);

  if (input.requestingTailLift) {
    if (!spec.hasHydraulicTailLift || !rule.tailLiftDeployAllowed) {
      return Object.freeze({
        legalParking: true,
        tailLiftPermitted: false,
        remainingGraceSec,
        fineNtd: 0,
        violationCode: 'TAIL_LIFT_REQUIRES_COMMERCIAL_APRON',
        hudAlertZhTw: '黃線禁止展開升降尾門：請駛入超商腹地、裝卸貨格或營業所碼頭',
        heavyCoeRigAllowed: false,
      });
    }
    if (rearClearance < 2.2) {
      return Object.freeze({
        legalParking: true,
        tailLiftPermitted: false,
        remainingGraceSec,
        fineNtd: 0,
        violationCode: 'TAIL_LIFT_REAR_CLEARANCE_INSUFFICIENT',
        hudAlertZhTw: '車尾淨空不足 2.2 公尺：禁止展開液壓升降尾門',
        heavyCoeRigAllowed: false,
      });
    }
  }

  const mm =
    remainingGraceSec === null
      ? ''
      : ` ${String(Math.floor(remainingGraceSec / 60)).padStart(2, '0')}:${String(
          Math.floor(remainingGraceSec % 60),
        ).padStart(2, '0')}`;

  const zoneLabelZh =
    input.zone === 'scooter_bay'
      ? '機車格合法停靠'
      : input.zone === 'narrow_alley'
        ? '巷弄機車臨停合法'
        : input.zone === 'yellow_line'
          ? `黃線臨停剩餘${mm}`
          : input.zone === 'loading_bay'
            ? `貨車裝卸貨格剩餘${mm}`
            : input.zone === 'cvs_apron'
              ? '超商卸貨腹地合法停靠'
              : '營業所月台合法停靠';

  return Object.freeze({
    legalParking: true,
    tailLiftPermitted: rawTailLiftAllowed && rearClearance >= 2.2,
    remainingGraceSec,
    fineNtd: 0,
    violationCode: 'NONE',
    hudAlertZhTw: zoneLabelZh,
    heavyCoeRigAllowed: false,
  });
}

export interface ManifestLoadCandidate {
  readonly trackingId: string;
  readonly weightKg: number;
  readonly sizeTier: SizeTier;
  readonly tempTier: TempTier;
}

export interface PayloadFitValidation {
  readonly fits: boolean;
  readonly totalParcelMassKg: number;
  readonly rollCageTareMassKg: number;
  readonly combinedPayloadKg: number;
  readonly remainingPayloadKg: number;
  readonly rejectionReasons: readonly string[];
}

export function validateFleetPayloadFit(
  tier: FleetVehicleTier,
  parcels: readonly ManifestLoadCandidate[],
  rollCageCount: number = 0,
  rollCageTareKgEach: number = 45,
): PayloadFitValidation {
  const spec = FLEET_VEHICLE_SPECS[tier];
  const reasons: string[] = [];

  if (rollCageCount < 0 || rollCageCount > spec.maxRollCages) {
    reasons.push(
      `Roll cage count ${rollCageCount} exceeds ${spec.tier} limit ${spec.maxRollCages}`,
    );
  }
  if (parcels.length > spec.maxParcelCount) {
    reasons.push(
      `Parcel count ${parcels.length} exceeds ${spec.tier} limit ${spec.maxParcelCount}`,
    );
  }

  const maxRank = SIZE_TIER_RANK[spec.maxAllowedSizeTier];
  let parcelMass = 0;
  for (const p of parcels) {
    parcelMass += p.weightKg;
    if (SIZE_TIER_RANK[p.sizeTier] > maxRank) {
      reasons.push(
        `Parcel ${p.trackingId} size ${p.sizeTier} exceeds ${spec.maxAllowedSizeTier}`,
      );
    }
    if (!spec.supportedTempTiers.includes(p.tempTier)) {
      reasons.push(
        `Parcel ${p.trackingId} temp ${p.tempTier} unsupported on ${spec.tier}`,
      );
    }
  }

  const cageTare = Math.max(0, rollCageCount) * rollCageTareKgEach;
  const combinedPayloadKg = Number((parcelMass + cageTare).toFixed(3));
  if (combinedPayloadKg > spec.maxPayloadKg) {
    reasons.push(
      `Combined payload ${combinedPayloadKg} kg exceeds ${spec.tier} max ${spec.maxPayloadKg} kg`,
    );
  }

  return Object.freeze({
    fits: reasons.length === 0,
    totalParcelMassKg: Number(parcelMass.toFixed(3)),
    rollCageTareMassKg: Number(cageTare.toFixed(3)),
    combinedPayloadKg,
    remainingPayloadKg: Number((spec.maxPayloadKg - combinedPayloadKg).toFixed(3)),
    rejectionReasons: Object.freeze(reasons),
  });
}

export interface SegmentEnergyInput {
  readonly tier: FleetVehicleTier;
  readonly distanceKm: number;
  readonly durationSec: number;
  readonly avgSpeedKmh: number;
  readonly payloadKg: number;
  readonly avgGradePct: number;
  readonly reeferCompressorActive?: boolean;
}

export interface SegmentEnergyResult {
  readonly unit: EnergyUnit;
  readonly consumed: number;
  readonly rangeRemainingKmEstimate: number;
}

export function evaluateSegmentEnergyConsumption(
  input: SegmentEnergyInput,
): SegmentEnergyResult {
  const spec = FLEET_VEHICLE_SPECS[input.tier];
  const c = spec.consumptionCurve;
  const clampedPayloadTons = Math.max(0, input.payloadKg) / 1000;
  const positiveGrade = Math.max(0, input.avgGradePct);
  const downhillCredit = Math.min(0, input.avgGradePct) * 0.25 * c.climbPerPctGradeKm;
  const aeroRatio = Math.pow(Math.max(0, input.avgSpeedKmh) / 80, 2);

  const perKm = Math.max(
    c.baseCruisePerKm * 0.35,
    c.baseCruisePerKm +
      c.aerodynamicDragPerKmAt80Kmh * aeroRatio +
      c.payloadPerTonKm * clampedPayloadTons +
      c.climbPerPctGradeKm * positiveGrade +
      downhillCredit,
  );

  const hours = Math.max(0, input.durationSec) / 3600;
  const idleHours =
    input.avgSpeedKmh < 3
      ? hours
      : Math.max(0, hours - input.distanceKm / Math.max(5, input.avgSpeedKmh));
  const reeferLoad = input.reeferCompressorActive ? c.reeferAuxPerHour * hours : 0;

  const consumed = Number(
    (Math.max(0, input.distanceKm) * perKm + idleHours * c.idlePerHour + reeferLoad).toFixed(4),
  );
  const remainingCap = Math.max(0, c.tankOrPackCapacity - consumed);
  const rangeRemainingKmEstimate = Number((remainingCap / Math.max(0.005, perKm)).toFixed(1));

  return Object.freeze({
    unit: c.unit,
    consumed,
    rangeRemainingKmEstimate,
  });
}

export function getEffectiveTractionMu(
  tier: FleetVehicleTier,
  surface: SurfaceCondition,
): number {
  const w = FLEET_VEHICLE_SPECS[tier].wetDynamics;
  const mult =
    surface === 'dry'
      ? 1.0
      : surface === 'wet'
        ? w.wetTractionMultiplier
        : w.seaSprayTractionMultiplier;
  return Number((w.dryFrictionMu * mult).toFixed(4));
}

export function computeStoppingDistanceMeters(
  tier: FleetVehicleTier,
  speedKmh: number,
  surface: SurfaceCondition,
  roadGradePct: number = 0,
  payloadKg: number = 0,
): number {
  if (speedKmh <= 0) {
    return 0;
  }
  const spec = FLEET_VEHICLE_SPECS[tier];
  const w = spec.wetDynamics;
  const speedMps = speedKmh / 3.6;
  const g = 9.80665;
  const loadRatio = Math.min(1.25, Math.max(0, payloadKg) / Math.max(1, spec.maxPayloadKg));
  const loadPenalty = 1 + 0.14 * loadRatio;
  const surfaceBrakeMult =
    surface === 'dry'
      ? 1.0
      : surface === 'wet'
        ? w.wetBrakingDistanceMultiplier
        : w.seaSprayBrakingDistanceMultiplier;

  const gradeDecimal = roadGradePct / 100;
  const effectiveDecelG = Math.max(0.12, w.dryFrictionMu / surfaceBrakeMult + gradeDecimal);
  const reactionSec = 0.45;
  const reactionDist = speedMps * reactionSec;
  const brakeDist = ((speedMps * speedMps) / (2 * g * effectiveDecelG)) * loadPenalty;
  return Number((reactionDist + brakeDist).toFixed(2));
}
