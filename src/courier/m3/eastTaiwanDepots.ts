export type FleetVehicleTier =
  | 'TIER_0_SCOOTER_125'
  | 'TIER_1_COMPACT_VAN'
  | 'TIER_2A_BOX_3T5'
  | 'TIER_2B_REEFER_DUAL';

export const ALL_FLEET_VEHICLE_TIERS: readonly FleetVehicleTier[] = [
  'TIER_0_SCOOTER_125',
  'TIER_1_COMPACT_VAN',
  'TIER_2A_BOX_3T5',
  'TIER_2B_REEFER_DUAL',
] as const;

export const HEAVY_COE_RIG_ALLOWED = false as const;
export const HEAVY_COE_RIG_COUNT = 0 as const;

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

export const ALL_SAFE_PARODY_BRAND_IDS: readonly SafeParodyBrandId[] = [
  'lynx_home',
  'gull_way',
  'wind_grid',
  'tung_jung',
  'jupi_smartbox',
  'bobo_swift',
  'pcfast_netdash',
  'koowind',
  'formosa_post',
  'mart_8_12',
  'all_neighbor',
  'lucky_haoke',
] as const;

export type EastTaiwanDepotId =
  | 'HUALIEN_MEILUN'
  | 'JIAN_ZHONGZHENG'
  | 'GUANGFU_SUGAR'
  | 'RUISUI_STATION'
  | 'YULI_ZHONGSHAN'
  | 'CHISHANG_FUXING'
  | 'CHENGGONG_HARBOR';

export const ALL_EAST_TAIWAN_DEPOT_IDS: readonly EastTaiwanDepotId[] = [
  'HUALIEN_MEILUN',
  'JIAN_ZHONGZHENG',
  'GUANGFU_SUGAR',
  'RUISUI_STATION',
  'YULI_ZHONGSHAN',
  'CHISHANG_FUXING',
  'CHENGGONG_HARBOR',
] as const;

export type EastTaiwanCorridorId =
  | 'TA9_RIFT_VALLEY'
  | 'TA11_COASTAL'
  | 'TA30_YUCHANG_CROSS';

export type EastTaiwanHighwayName =
  | '台9線'
  | '台11線'
  | '台30線玉長公路'
  | '193縣道'
  | '花64瑞港公路'
  | '台11甲光豐公路';

export interface WashoutDetourFallback {
  readonly highway: EastTaiwanHighwayName;
  readonly distanceKm: number;
  readonly estimatedDriveMinutes: number;
}

export interface DepotRouteEdge {
  readonly toDepotId: EastTaiwanDepotId;
  readonly primaryHighway: EastTaiwanHighwayName;
  readonly distanceKm: number;
  readonly estimatedDriveMinutes: number;
  readonly washoutSensitive?: boolean;
  readonly washoutFallbackVia?: WashoutDetourFallback;
}

export interface EastTaiwanDepotSpec {
  readonly depotId: EastTaiwanDepotId;
  readonly nameZhTw: string;
  readonly nameEn: string;
  readonly streetAnchorZhTw: string;
  readonly townshipZhTw: string;
  readonly corridor: EastTaiwanCorridorId;
  readonly secondaryCorridor?: EastTaiwanCorridorId;
  readonly latitudeDeg: number;
  readonly longitudeDeg: number;
  readonly hasColdStorageDock: boolean;
  readonly hasRollCageHydraulicDock: boolean;
  readonly hasSmartLockerBank: boolean;
  readonly supportedTiers: readonly FleetVehicleTier[];
  readonly residentCarriers: readonly SafeParodyBrandId[];
  readonly specialtyNoteZhTw: string;
  readonly connectedRoutes: readonly DepotRouteEdge[];
}

export interface ResolvedRouteSegment {
  readonly fromDepotId: EastTaiwanDepotId;
  readonly toDepotId: EastTaiwanDepotId;
  readonly highway: EastTaiwanHighwayName;
  readonly distanceKm: number;
  readonly estimatedDriveMinutes: number;
  readonly isWashoutDetour: boolean;
}

export interface ResolvedCorridorRoute {
  readonly fromDepotId: EastTaiwanDepotId;
  readonly toDepotId: EastTaiwanDepotId;
  readonly depotPath: readonly EastTaiwanDepotId[];
  readonly segments: readonly ResolvedRouteSegment[];
  readonly highwaysUsed: readonly EastTaiwanHighwayName[];
  readonly totalDistanceKm: number;
  readonly totalEstimatedMinutes: number;
  readonly usedWashoutDetour: boolean;
}

export const EAST_TAIWAN_DEPOTS: Readonly<Record<EastTaiwanDepotId, EastTaiwanDepotSpec>> = {
  HUALIEN_MEILUN: {
    depotId: 'HUALIEN_MEILUN',
    nameZhTw: '花蓮美崙營業所',
    nameEn: 'Hualien Meilun Operations Hub',
    streetAnchorZhTw: '花蓮市美崙工業區美工九街5號 / 美工路55號 / 中美路398號',
    townshipZhTw: '花蓮縣花蓮市',
    corridor: 'TA9_RIFT_VALLEY',
    secondaryCorridor: 'TA11_COASTAL',
    latitudeDeg: 24.0018,
    longitudeDeg: 121.6334,
    hasColdStorageDock: true,
    hasRollCageHydraulicDock: true,
    hasSmartLockerBank: true,
    supportedTiers: [
      'TIER_0_SCOOTER_125',
      'TIER_1_COMPACT_VAN',
      'TIER_2A_BOX_3T5',
      'TIER_2B_REEFER_DUAL',
    ],
    residentCarriers: [
      'lynx_home',
      'gull_way',
      'wind_grid',
      'tung_jung',
      'jupi_smartbox',
      'pcfast_netdash',
      'bobo_swift',
      'koowind',
      'formosa_post',
    ],
    specialtyNoteZhTw: '北花蓮多品牌聯合轉運聚落，具備雙溫層冷凍庫與油壓尾門籠車月台',
    connectedRoutes: [
      {
        toDepotId: 'JIAN_ZHONGZHENG',
        primaryHighway: '台9線',
        distanceKm: 7.4,
        estimatedDriveMinutes: 15,
      },
      {
        toDepotId: 'GUANGFU_SUGAR',
        primaryHighway: '台11甲光豐公路',
        distanceKm: 54.2,
        estimatedDriveMinutes: 68,
      },
      {
        toDepotId: 'CHENGGONG_HARBOR',
        primaryHighway: '台11線',
        distanceKm: 114.6,
        estimatedDriveMinutes: 138,
      },
    ],
  },
  JIAN_ZHONGZHENG: {
    depotId: 'JIAN_ZHONGZHENG',
    nameZhTw: '吉安中正營業所',
    nameEn: 'Jian Zhongzheng Parcel & Locker Hub',
    streetAnchorZhTw: '花蓮縣吉安鄉南海十街142號 / 中山路三段415號',
    townshipZhTw: '花蓮縣吉安鄉',
    corridor: 'TA9_RIFT_VALLEY',
    secondaryCorridor: 'TA11_COASTAL',
    latitudeDeg: 23.9724,
    longitudeDeg: 121.5842,
    hasColdStorageDock: false,
    hasRollCageHydraulicDock: true,
    hasSmartLockerBank: true,
    supportedTiers: [
      'TIER_0_SCOOTER_125',
      'TIER_1_COMPACT_VAN',
      'TIER_2A_BOX_3T5',
    ],
    residentCarriers: [
      'jupi_smartbox',
      'koowind',
      'mart_8_12',
      'all_neighbor',
      'lucky_haoke',
      'lynx_home',
      'formosa_post',
    ],
    specialtyNoteZhTw: '南花蓮高密度住宅區與智取櫃超商籠車補貨核心據點',
    connectedRoutes: [
      {
        toDepotId: 'HUALIEN_MEILUN',
        primaryHighway: '台9線',
        distanceKm: 7.4,
        estimatedDriveMinutes: 15,
      },
      {
        toDepotId: 'GUANGFU_SUGAR',
        primaryHighway: '台9線',
        distanceKm: 39.8,
        estimatedDriveMinutes: 46,
        washoutSensitive: true,
        washoutFallbackVia: {
          highway: '193縣道',
          distanceKm: 49.6,
          estimatedDriveMinutes: 64,
        },
      },
    ],
  },
  GUANGFU_SUGAR: {
    depotId: 'GUANGFU_SUGAR',
    nameZhTw: '光復糖廠營業所',
    nameEn: 'Guangfu Sugar Mill Mid-Valley Relay',
    streetAnchorZhTw: '花蓮縣光復鄉大安村中興路293號 / 中正路一段124號',
    townshipZhTw: '花蓮縣光復鄉',
    corridor: 'TA9_RIFT_VALLEY',
    latitudeDeg: 23.6589,
    longitudeDeg: 121.4237,
    hasColdStorageDock: false,
    hasRollCageHydraulicDock: true,
    hasSmartLockerBank: true,
    supportedTiers: [
      'TIER_0_SCOOTER_125',
      'TIER_1_COMPACT_VAN',
      'TIER_2A_BOX_3T5',
    ],
    residentCarriers: [
      'gull_way',
      'tung_jung',
      'formosa_post',
      'mart_8_12',
      'all_neighbor',
    ],
    specialtyNoteZhTw: '縱谷中段轉運站，銜接193縣道與台11甲光豐公路越嶺節點',
    connectedRoutes: [
      {
        toDepotId: 'JIAN_ZHONGZHENG',
        primaryHighway: '台9線',
        distanceKm: 39.8,
        estimatedDriveMinutes: 46,
        washoutSensitive: true,
        washoutFallbackVia: {
          highway: '193縣道',
          distanceKm: 49.6,
          estimatedDriveMinutes: 64,
        },
      },
      {
        toDepotId: 'HUALIEN_MEILUN',
        primaryHighway: '台11甲光豐公路',
        distanceKm: 54.2,
        estimatedDriveMinutes: 68,
      },
      {
        toDepotId: 'RUISUI_STATION',
        primaryHighway: '台9線',
        distanceKm: 20.6,
        estimatedDriveMinutes: 25,
        washoutSensitive: true,
        washoutFallbackVia: {
          highway: '193縣道',
          distanceKm: 26.8,
          estimatedDriveMinutes: 36,
        },
      },
      {
        toDepotId: 'CHENGGONG_HARBOR',
        primaryHighway: '台11甲光豐公路',
        distanceKm: 76.5,
        estimatedDriveMinutes: 96,
      },
    ],
  },
  RUISUI_STATION: {
    depotId: 'RUISUI_STATION',
    nameZhTw: '瑞穗站前營業所',
    nameEn: 'Ruisui Station Agri-Parcel Hub',
    streetAnchorZhTw: '花蓮縣瑞穗鄉中正南路一段120號',
    townshipZhTw: '花蓮縣瑞穗鄉',
    corridor: 'TA9_RIFT_VALLEY',
    latitudeDeg: 23.4962,
    longitudeDeg: 121.3758,
    hasColdStorageDock: false,
    hasRollCageHydraulicDock: true,
    hasSmartLockerBank: false,
    supportedTiers: [
      'TIER_0_SCOOTER_125',
      'TIER_1_COMPACT_VAN',
      'TIER_2A_BOX_3T5',
    ],
    residentCarriers: [
      'tung_jung',
      'wind_grid',
      'lynx_home',
      'formosa_post',
      'lucky_haoke',
    ],
    specialtyNoteZhTw: '舞鶴蜜香紅茶與瑞穗文旦重件集散站，花64瑞港公路西口',
    connectedRoutes: [
      {
        toDepotId: 'GUANGFU_SUGAR',
        primaryHighway: '台9線',
        distanceKm: 20.6,
        estimatedDriveMinutes: 25,
        washoutSensitive: true,
        washoutFallbackVia: {
          highway: '193縣道',
          distanceKm: 26.8,
          estimatedDriveMinutes: 36,
        },
      },
      {
        toDepotId: 'YULI_ZHONGSHAN',
        primaryHighway: '台9線',
        distanceKm: 21.4,
        estimatedDriveMinutes: 26,
        washoutSensitive: true,
        washoutFallbackVia: {
          highway: '193縣道',
          distanceKm: 24.9,
          estimatedDriveMinutes: 33,
        },
      },
      {
        toDepotId: 'CHENGGONG_HARBOR',
        primaryHighway: '花64瑞港公路',
        distanceKm: 58.2,
        estimatedDriveMinutes: 78,
      },
    ],
  },
  YULI_ZHONGSHAN: {
    depotId: 'YULI_ZHONGSHAN',
    nameZhTw: '玉里中山營業所',
    nameEn: 'Yuli Zhongshan Valley Crossroads Hub',
    streetAnchorZhTw: '花蓮縣玉里鎮興國路一段150號・230號 / 中華路425之1號 / 中山路二段86號',
    townshipZhTw: '花蓮縣玉里鎮',
    corridor: 'TA9_RIFT_VALLEY',
    secondaryCorridor: 'TA30_YUCHANG_CROSS',
    latitudeDeg: 23.3365,
    longitudeDeg: 121.3148,
    hasColdStorageDock: true,
    hasRollCageHydraulicDock: true,
    hasSmartLockerBank: true,
    supportedTiers: [
      'TIER_0_SCOOTER_125',
      'TIER_1_COMPACT_VAN',
      'TIER_2A_BOX_3T5',
      'TIER_2B_REEFER_DUAL',
    ],
    residentCarriers: [
      'lynx_home',
      'gull_way',
      'wind_grid',
      'tung_jung',
      'jupi_smartbox',
      'mart_8_12',
      'all_neighbor',
    ],
    specialtyNoteZhTw: '四大車隊縱谷中樞與台30線玉長公路西口，具備低溫冷藏庫與籠車月台',
    connectedRoutes: [
      {
        toDepotId: 'RUISUI_STATION',
        primaryHighway: '台9線',
        distanceKm: 21.4,
        estimatedDriveMinutes: 26,
        washoutSensitive: true,
        washoutFallbackVia: {
          highway: '193縣道',
          distanceKm: 24.9,
          estimatedDriveMinutes: 33,
        },
      },
      {
        toDepotId: 'CHISHANG_FUXING',
        primaryHighway: '台9線',
        distanceKm: 27.8,
        estimatedDriveMinutes: 32,
      },
      {
        toDepotId: 'CHENGGONG_HARBOR',
        primaryHighway: '台30線玉長公路',
        distanceKm: 37.4,
        estimatedDriveMinutes: 45,
      },
    ],
  },
  CHISHANG_FUXING: {
    depotId: 'CHISHANG_FUXING',
    nameZhTw: '池上復興營業所',
    nameEn: 'Chishang Fuxing Rice-Valley Hub',
    streetAnchorZhTw: '台東縣池上鄉中山路201號 / 中東三路32號',
    townshipZhTw: '台東縣池上鄉',
    corridor: 'TA9_RIFT_VALLEY',
    latitudeDeg: 23.1246,
    longitudeDeg: 121.2189,
    hasColdStorageDock: false,
    hasRollCageHydraulicDock: true,
    hasSmartLockerBank: true,
    supportedTiers: [
      'TIER_0_SCOOTER_125',
      'TIER_1_COMPACT_VAN',
      'TIER_2A_BOX_3T5',
    ],
    residentCarriers: [
      'tung_jung',
      'gull_way',
      'formosa_post',
      'bobo_swift',
      'mart_8_12',
      'all_neighbor',
    ],
    specialtyNoteZhTw: '花東交界池上米鄉集貨站，支援縱谷南段宅配與超商幹線',
    connectedRoutes: [
      {
        toDepotId: 'YULI_ZHONGSHAN',
        primaryHighway: '台9線',
        distanceKm: 27.8,
        estimatedDriveMinutes: 32,
      },
    ],
  },
  CHENGGONG_HARBOR: {
    depotId: 'CHENGGONG_HARBOR',
    nameZhTw: '成功漁港低溫營業所',
    nameEn: 'Chenggong Harbor Cold-Chain Hub',
    streetAnchorZhTw: '台東縣成功鎮三仙里芝田路5之3號 / 中華路77號',
    townshipZhTw: '台東縣成功鎮',
    corridor: 'TA11_COASTAL',
    secondaryCorridor: 'TA30_YUCHANG_CROSS',
    latitudeDeg: 23.1014,
    longitudeDeg: 121.3796,
    hasColdStorageDock: true,
    hasRollCageHydraulicDock: true,
    hasSmartLockerBank: false,
    supportedTiers: [
      'TIER_1_COMPACT_VAN',
      'TIER_2A_BOX_3T5',
      'TIER_2B_REEFER_DUAL',
    ],
    residentCarriers: [
      'lynx_home',
      'gull_way',
      'wind_grid',
      'pcfast_netdash',
    ],
    specialtyNoteZhTw: '台11線東海岸旗魚生魚片-18°C/+3.5°C雙溫層冷鏈直發基地與籠車碼頭',
    connectedRoutes: [
      {
        toDepotId: 'YULI_ZHONGSHAN',
        primaryHighway: '台30線玉長公路',
        distanceKm: 37.4,
        estimatedDriveMinutes: 45,
      },
      {
        toDepotId: 'HUALIEN_MEILUN',
        primaryHighway: '台11線',
        distanceKm: 114.6,
        estimatedDriveMinutes: 138,
      },
      {
        toDepotId: 'RUISUI_STATION',
        primaryHighway: '花64瑞港公路',
        distanceKm: 58.2,
        estimatedDriveMinutes: 78,
      },
      {
        toDepotId: 'GUANGFU_SUGAR',
        primaryHighway: '台11甲光豐公路',
        distanceKm: 76.5,
        estimatedDriveMinutes: 96,
      },
    ],
  },
};

export const EAST_TAIWAN_DEPOT_LIST: readonly EastTaiwanDepotSpec[] =
  ALL_EAST_TAIWAN_DEPOT_IDS.map((id) => EAST_TAIWAN_DEPOTS[id]);

export function getDepotById(depotId: EastTaiwanDepotId): EastTaiwanDepotSpec {
  return EAST_TAIWAN_DEPOTS[depotId];
}

export function getReachableDepots(depotId: EastTaiwanDepotId): readonly EastTaiwanDepotSpec[] {
  const origin = EAST_TAIWAN_DEPOTS[depotId];
  return origin.connectedRoutes.map((edge) => EAST_TAIWAN_DEPOTS[edge.toDepotId]);
}

export function depotSupportsTier(
  depotId: EastTaiwanDepotId,
  tier: FleetVehicleTier,
): boolean {
  return EAST_TAIWAN_DEPOTS[depotId].supportedTiers.includes(tier);
}

export function listDepotsForCarrier(
  carrierId: SafeParodyBrandId,
): readonly EastTaiwanDepotSpec[] {
  return EAST_TAIWAN_DEPOT_LIST.filter((depot) =>
    depot.residentCarriers.includes(carrierId),
  );
}

function selectActiveEdgeMetrics(
  edge: DepotRouteEdge,
  washoutActive: boolean,
): {
  readonly highway: EastTaiwanHighwayName;
  readonly distanceKm: number;
  readonly estimatedDriveMinutes: number;
  readonly isWashoutDetour: boolean;
} {
  if (washoutActive && edge.washoutSensitive && edge.washoutFallbackVia !== undefined) {
    return {
      highway: edge.washoutFallbackVia.highway,
      distanceKm: edge.washoutFallbackVia.distanceKm,
      estimatedDriveMinutes: edge.washoutFallbackVia.estimatedDriveMinutes,
      isWashoutDetour: true,
    };
  }
  return {
    highway: edge.primaryHighway,
    distanceKm: edge.distanceKm,
    estimatedDriveMinutes: edge.estimatedDriveMinutes,
    isWashoutDetour: false,
  };
}

export function resolveCorridorRoute(
  from: EastTaiwanDepotId,
  to: EastTaiwanDepotId,
  washoutActive: boolean,
): ResolvedCorridorRoute | null {
  if (from === to) {
    return {
      fromDepotId: from,
      toDepotId: to,
      depotPath: [from],
      segments: [],
      highwaysUsed: [],
      totalDistanceKm: 0,
      totalEstimatedMinutes: 0,
      usedWashoutDetour: false,
    };
  }

  const bestDist = new Map<EastTaiwanDepotId, number>();
  const prevStep = new Map<
    EastTaiwanDepotId,
    {
      readonly fromId: EastTaiwanDepotId;
      readonly segment: ResolvedRouteSegment;
    }
  >();
  const visited = new Set<EastTaiwanDepotId>();

  for (const id of ALL_EAST_TAIWAN_DEPOT_IDS) {
    bestDist.set(id, Number.POSITIVE_INFINITY);
  }
  bestDist.set(from, 0);

  while (visited.size < ALL_EAST_TAIWAN_DEPOT_IDS.length) {
    let current: EastTaiwanDepotId | null = null;
    let currentBest = Number.POSITIVE_INFINITY;

    for (const id of ALL_EAST_TAIWAN_DEPOT_IDS) {
      if (visited.has(id)) {
        continue;
      }
      const d = bestDist.get(id) ?? Number.POSITIVE_INFINITY;
      if (d < currentBest) {
        currentBest = d;
        current = id;
      }
    }

    if (current === null || !Number.isFinite(currentBest)) {
      break;
    }
    if (current === to) {
      break;
    }

    visited.add(current);
    const depot = EAST_TAIWAN_DEPOTS[current];

    for (const edge of depot.connectedRoutes) {
      if (visited.has(edge.toDepotId)) {
        continue;
      }
      const active = selectActiveEdgeMetrics(edge, washoutActive);
      const candidateDist = currentBest + active.distanceKm;
      const existingDist = bestDist.get(edge.toDepotId) ?? Number.POSITIVE_INFINITY;

      if (candidateDist < existingDist) {
        bestDist.set(edge.toDepotId, candidateDist);
        prevStep.set(edge.toDepotId, {
          fromId: current,
          segment: {
            fromDepotId: current,
            toDepotId: edge.toDepotId,
            highway: active.highway,
            distanceKm: active.distanceKm,
            estimatedDriveMinutes: active.estimatedDriveMinutes,
            isWashoutDetour: active.isWashoutDetour,
          },
        });
      }
    }
  }

  if (!prevStep.has(to)) {
    return null;
  }

  const reversedSegments: ResolvedRouteSegment[] = [];
  let cursor: EastTaiwanDepotId = to;
  while (cursor !== from) {
    const step = prevStep.get(cursor);
    if (step === undefined) {
      return null;
    }
    reversedSegments.push(step.segment);
    cursor = step.fromId;
  }

  const segments = reversedSegments.reverse();
  const depotPath: EastTaiwanDepotId[] = [from, ...segments.map((s) => s.toDepotId)];
  const highwaysUsed: EastTaiwanHighwayName[] = [];
  let totalDistanceKm = 0;
  let totalEstimatedMinutes = 0;
  let usedWashoutDetour = false;

  for (const seg of segments) {
    if (!highwaysUsed.includes(seg.highway)) {
      highwaysUsed.push(seg.highway);
    }
    totalDistanceKm += seg.distanceKm;
    totalEstimatedMinutes += seg.estimatedDriveMinutes;
    if (seg.isWashoutDetour) {
      usedWashoutDetour = true;
    }
  }

  return {
    fromDepotId: from,
    toDepotId: to,
    depotPath,
    segments,
    highwaysUsed,
    totalDistanceKm: Math.round(totalDistanceKm * 10) / 10,
    totalEstimatedMinutes: Math.round(totalEstimatedMinutes),
    usedWashoutDetour,
  };
}
