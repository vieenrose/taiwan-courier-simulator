/**
 * Taiwan Courier Simulator (台灣宅配模擬器) v1.3-dev — Milestone 10
 * Taitung Southern Landmarks & Safe-Parody Depots (4 Zones):
 *   1. 關山 (Guanshan)
 *   2. 鹿野高台 (Luye Highland)
 *   3. 台東市南向轉運聚落 (Taitung City South Gateway Cluster)
 *   4. 富岡漁港 (Fugang / Jialan Harbor Island Supply Pier)
 *
 * Craft Discipline:
 *   - Shared vertex-colored material (`m6_sharedVertexColorMat`) + `m6_signAtlasTex` reuse
 *   - <= 1 unique lazy material across the entire southern extension (`m10_luyeBalloonCanopyLazyMat`)
 *   - 0 new dynamic lights (`dynamicLightCount === 0`)
 *   - HEAVY_COE_RIG_COUNT === 0
 */

import {
  APPROVED_PARODY_BRANDS,
  HEAVY_COE_RIG_ALLOWED,
  HEAVY_COE_RIG_COUNT,
  SOUTHERN_LANDMARK_ZONE_IDS,
  SOUTHERN_ZONE_LOD_RADIUS_M,
  type SouthernDepotRecord,
  type SouthernLandmarkRecord,
  type SouthernLandmarkZoneId,
  type StylizedCraftDescriptor,
} from './m10Types.ts';

export const LAZY_SOUTH_MATERIAL_BUDGET_MAX = 1 as const;
export const NEW_DYNAMIC_LIGHT_BUDGET_MAX = 0 as const;

function makeStandardVertexCraft(
  estimatedDrawCalls: number,
  triangleCount: number,
  paletteHexStops: readonly string[],
): StylizedCraftDescriptor {
  return {
    sharedVertexColorMaterialId: 'm6_sharedVertexColorMat',
    reusedSignAtlasId: 'm6_signAtlasTex',
    lazyMaterialId: null,
    lazyMaterialCount: 0,
    dynamicLightCount: 0,
    estimatedDrawCalls,
    triangleCount,
    paletteHexStops,
  };
}

export const SOUTHERN_DEPOT_CATALOG: readonly SouthernDepotRecord[] = [
  {
    id: 'depot_guanshan_lynxhome',
    zoneId: 'guanshan',
    brandId: 'lynxhome_express',
    brandNameZh: APPROVED_PARODY_BRANDS.lynxhome_express.nameZh,
    depotTitleZh: '山貓宅急送 關山營業所',
    publicAddressZh: '關山鎮新福里順興路5之6號',
    nodeId: 'node_guanshan_shunxing',
    localOffsetM: { eastM: 28, elevM: 0, southM: -18 },
    supportsColdChain: true,
    supportsShorePower: false,
    supportsSmartLocker: false,
    unlockByDefault: true,
    craft: makeStandardVertexCraft(3, 1420, ['#F3C623', '#1F2937', '#E5E7EB']),
  },
  {
    id: 'depot_luye_highland_tea_kiosk',
    zoneId: 'luye_highland',
    brandId: 'donghua_post',
    brandNameZh: APPROVED_PARODY_BRANDS.donghua_post.nameZh,
    depotTitleZh: '東華郵務 鹿野高台茶農代收亭',
    publicAddressZh: '鹿野鄉永安村高台路42巷茶園寄件亭',
    nodeId: 'node_luye_highland_plateau',
    localOffsetM: { eastM: -22, elevM: 2, southM: 34 },
    supportsColdChain: false,
    supportsShorePower: false,
    supportsSmartLocker: true,
    unlockByDefault: false,
    craft: makeStandardVertexCraft(2, 980, ['#2E6F40', '#D9B382', '#F8FAFC']),
  },
  {
    id: 'depot_taitung_lynxhome',
    zoneId: 'taitung_city_south_hub',
    brandId: 'lynxhome_express',
    brandNameZh: APPROVED_PARODY_BRANDS.lynxhome_express.nameZh,
    depotTitleZh: '山貓宅急送 台東營業所',
    publicAddressZh: '台東市中山路187號',
    nodeId: 'node_taitung_downtown_zhongshan',
    localOffsetM: { eastM: -35, elevM: 0, southM: 24 },
    supportsColdChain: true,
    supportsShorePower: true,
    supportsSmartLocker: false,
    unlockByDefault: false,
    craft: makeStandardVertexCraft(3, 1680, ['#F3C623', '#111827', '#CBD5E1']),
  },
  {
    id: 'depot_taitung_zhufeng',
    zoneId: 'taitung_city_south_hub',
    brandId: 'zhufeng_express',
    brandNameZh: APPROVED_PARODY_BRANDS.zhufeng_express.nameZh,
    depotTitleZh: '竹風快運 台東營業所',
    publicAddressZh: '台東市豐年里中興路三段579巷101弄1號',
    nodeId: 'node_taitung_zhongxing_cluster',
    localOffsetM: { eastM: -48, elevM: 0, southM: -30 },
    supportsColdChain: false,
    supportsShorePower: false,
    supportsSmartLocker: false,
    unlockByDefault: false,
    craft: makeStandardVertexCraft(3, 1740, ['#0F766E', '#F1F5F9', '#334155']),
  },
  {
    id: 'depot_taitung_dongrong',
    zoneId: 'taitung_city_south_hub',
    brandId: 'dongrong_freight',
    brandNameZh: APPROVED_PARODY_BRANDS.dongrong_freight.nameZh,
    depotTitleZh: '東榮貨運 台東營業所',
    publicAddressZh: '台東市豐田里中興路四段2巷1號',
    nodeId: 'node_taitung_zhongxing_cluster',
    localOffsetM: { eastM: 44, elevM: 0, southM: -64 },
    supportsColdChain: true,
    supportsShorePower: true,
    supportsSmartLocker: false,
    unlockByDefault: false,
    craft: makeStandardVertexCraft(4, 1920, ['#EA580C', '#1E293B', '#E2E8F0']),
  },
  {
    id: 'depot_taitung_seagull',
    zoneId: 'taitung_city_south_hub',
    brandId: 'taiwan_seagull_link',
    brandNameZh: APPROVED_PARODY_BRANDS.taiwan_seagull_link.nameZh,
    depotTitleZh: '台灣海鷗通 台東營業所',
    publicAddressZh: '台東市更生路1311巷40號',
    nodeId: 'node_taitung_zhongxing_cluster',
    localOffsetM: { eastM: 62, elevM: 0, southM: 38 },
    supportsColdChain: true,
    supportsShorePower: false,
    supportsSmartLocker: false,
    unlockByDefault: false,
    craft: makeStandardVertexCraft(3, 1610, ['#0284C7', '#F8FAFC', '#F59E0B']),
  },
  {
    id: 'depot_taitung_jupi_chuanguang',
    zoneId: 'taitung_city_south_hub',
    brandId: 'jupi_smart_locker',
    brandNameZh: APPROVED_PARODY_BRANDS.jupi_smart_locker.nameZh,
    depotTitleZh: '橘皮智取店 台東傳廣',
    publicAddressZh: '台東市傳廣路451號1樓',
    nodeId: 'node_taitung_downtown_zhongshan',
    localOffsetM: { eastM: 52, elevM: 0, southM: -26 },
    supportsColdChain: false,
    supportsShorePower: false,
    supportsSmartLocker: true,
    unlockByDefault: false,
    craft: makeStandardVertexCraft(2, 1120, ['#F97316', '#FFF7ED', '#374151']),
  },
  {
    id: 'depot_taitung_east_oil_zhongxing',
    zoneId: 'taitung_city_south_hub',
    brandId: 'east_oil',
    brandNameZh: APPROVED_PARODY_BRANDS.east_oil.nameZh,
    depotTitleZh: '東油加油站 台東中興補給站',
    publicAddressZh: '台東市中興路三段臨港補給島',
    nodeId: 'node_taitung_zhongxing_cluster',
    localOffsetM: { eastM: -12, elevM: 0, southM: 55 },
    supportsColdChain: false,
    supportsShorePower: true,
    supportsSmartLocker: false,
    unlockByDefault: true,
    craft: makeStandardVertexCraft(3, 1340, ['#1D4ED8', '#DC2626', '#F8FAFC']),
  },
  {
    id: 'depot_fugang_island_coldchain_pier',
    zoneId: 'fugang_harbor',
    brandId: 'taiwan_seagull_link',
    brandNameZh: APPROVED_PARODY_BRANDS.taiwan_seagull_link.nameZh,
    depotTitleZh: '台灣海鷗通 富岡漁港離島冷鏈碼頭站',
    publicAddressZh: '台東市富岡街297號綠島・蘭嶼冷鏈候船碼頭',
    nodeId: 'node_fugang_harbor_pier',
    localOffsetM: { eastM: 18, elevM: 0, southM: 14 },
    supportsColdChain: true,
    supportsShorePower: true,
    supportsSmartLocker: false,
    unlockByDefault: false,
    craft: makeStandardVertexCraft(4, 1880, ['#0284C7', '#E0F2FE', '#475569']),
  },
] as const;

export const SOUTHERN_LANDMARK_CATALOG: readonly SouthernLandmarkRecord[] = [
  {
    id: 'landmark_guanshan_rice_barn_bikeway',
    zoneId: 'guanshan',
    titleZh: '關山米倉與自行車道意象',
    subtitleZh: '縱谷稻浪穀倉斜頂與環鎮自行車木棧護欄',
    nodeId: 'node_guanshan_shunxing',
    localOffsetM: { eastM: -64, elevM: 1, southM: 42 },
    lodCullRadiusM: SOUTHERN_ZONE_LOD_RADIUS_M,
    motifsZh: ['關山縱谷米倉斜頂穀倉', '關山環鎮自行車道木棧拱門', '金黃稻穗色塊田埂'],
    tetheredBalloonCount: 0,
    craft: makeStandardVertexCraft(4, 2180, ['#D4A373', '#606C38', '#FEFAE0']),
  },
  {
    id: 'landmark_luye_highland_tea_balloons',
    zoneId: 'luye_highland',
    titleZh: '鹿野高台茶園與熱氣球草坡',
    subtitleZh: '紅烏龍梯田茶園・繫留彩繪頂點著色熱氣球與高台寄件亭',
    nodeId: 'node_luye_highland_plateau',
    localOffsetM: { eastM: 40, elevM: 8, southM: -30 },
    lodCullRadiusM: SOUTHERN_ZONE_LOD_RADIUS_M,
    motifsZh: [
      '繫留式幾何色帶熱氣球三座',
      '鹿野紅烏龍等高線茶園梯田',
      '大草坡觀景木平台與茶農寄件亭',
    ],
    tetheredBalloonCount: 3,
    craft: {
      sharedVertexColorMaterialId: 'm6_sharedVertexColorMat',
      reusedSignAtlasId: 'm6_signAtlasTex',
      lazyMaterialId: 'm10_luyeBalloonCanopyLazyMat',
      lazyMaterialCount: 1,
      dynamicLightCount: 0,
      estimatedDrawCalls: 5,
      triangleCount: 3240,
      paletteHexStops: ['#E63946', '#FFB703', '#2A9D8F', '#3A5A40'],
    },
  },
  {
    id: 'landmark_taitung_rail_art_carp_hill',
    zoneId: 'taitung_city_south_hub',
    titleZh: '台東鐵道藝術村 / 鯉魚山',
    subtitleZh: '舊台東車站月台雨棚桁架與鯉魚山都會綠意背景',
    nodeId: 'node_taitung_downtown_zhongshan',
    localOffsetM: { eastM: -85, elevM: 3, southM: 70 },
    lodCullRadiusM: SOUTHERN_ZONE_LOD_RADIUS_M,
    motifsZh: ['舊台東驛木造月台雨棚', '臂木式號誌機剪影', '鯉魚山稜線展望亭輪廓'],
    tetheredBalloonCount: 0,
    craft: makeStandardVertexCraft(4, 2460, ['#6D4C41', '#386641', '#BC4749']),
  },
  {
    id: 'landmark_fugang_jialan_island_pier',
    zoneId: 'fugang_harbor',
    titleZh: '富岡漁港 (伽藍漁港) 離島補給碼頭',
    subtitleZh: '綠島・蘭嶼冷鏈候船碼頭・防波堤燈杆・岸電樁與補給船席位',
    nodeId: 'node_fugang_harbor_pier',
    localOffsetM: { eastM: 58, elevM: 0, southM: -40 },
    lodCullRadiusM: SOUTHERN_ZONE_LOD_RADIUS_M,
    motifsZh: [
      '綠島・蘭嶼冷鏈候船碼頭船席',
      '碼頭懸臂吊桿與220V岸電接電箱',
      '伽藍防波堤紅白導航燈塔柱(頂點自發光色塊・零動態光源)',
    ],
    tetheredBalloonCount: 0,
    craft: makeStandardVertexCraft(5, 2890, ['#0077B6', '#E63946', '#F1FAEE', '#457B9D']),
  },
] as const;

const DEPOT_MAP: ReadonlyMap<string, SouthernDepotRecord> = new Map(
  SOUTHERN_DEPOT_CATALOG.map((d) => [d.id, d]),
);

export function getSouthernDepotById(depotId: string): SouthernDepotRecord | undefined {
  return DEPOT_MAP.get(depotId);
}

export function getSouthernDepotsByZone(
  zoneId: SouthernLandmarkZoneId,
): readonly SouthernDepotRecord[] {
  return SOUTHERN_DEPOT_CATALOG.filter((d) => d.zoneId === zoneId);
}

export function getSouthernLandmarksByZone(
  zoneId: SouthernLandmarkZoneId,
): readonly SouthernLandmarkRecord[] {
  return SOUTHERN_LANDMARK_CATALOG.filter((l) => l.zoneId === zoneId);
}

export function getDefaultUnlockedSouthernDepotIds(): readonly string[] {
  return SOUTHERN_DEPOT_CATALOG.filter((d) => d.unlockByDefault).map((d) => d.id);
}

export interface SouthernCraftBudgetAudit {
  readonly zoneCount: number;
  readonly depotCount: number;
  readonly landmarkCount: number;
  readonly uniqueLazyMaterialCount: number;
  readonly totalDynamicLights: number;
  readonly heavyCoeRigAllowed: false;
  readonly heavyCoeRigCount: 0;
  readonly totalEstimatedDrawCalls: number;
  readonly withinMaterialAndLightBudget: boolean;
}

/**
 * Audits Milestone 10 southern landmarks & depots to guarantee:
 * - all 4 southern zones populated
 * - unique lazy material count <= 1
 * - 0 new dynamic lights
 * - 0 heavy COE rigs
 */
export function auditSouthernCraftBudget(): SouthernCraftBudgetAudit {
  const lazyMatIds = new Set<string>();
  let totalDynamicLights = 0;
  let totalEstimatedDrawCalls = 0;

  for (const depot of SOUTHERN_DEPOT_CATALOG) {
    if (depot.craft.lazyMaterialId !== null) {
      lazyMatIds.add(depot.craft.lazyMaterialId);
    }
    totalDynamicLights += depot.craft.dynamicLightCount;
    totalEstimatedDrawCalls += depot.craft.estimatedDrawCalls;
  }

  for (const landmark of SOUTHERN_LANDMARK_CATALOG) {
    if (landmark.craft.lazyMaterialId !== null) {
      lazyMatIds.add(landmark.craft.lazyMaterialId);
    }
    totalDynamicLights += landmark.craft.dynamicLightCount;
    totalEstimatedDrawCalls += landmark.craft.estimatedDrawCalls;
  }

  const coveredZones = new Set<SouthernLandmarkZoneId>();
  for (const zoneId of SOUTHERN_LANDMARK_ZONE_IDS) {
    if (
      getSouthernDepotsByZone(zoneId).length > 0 &&
      getSouthernLandmarksByZone(zoneId).length > 0
    ) {
      coveredZones.add(zoneId);
    }
  }

  return {
    zoneCount: coveredZones.size,
    depotCount: SOUTHERN_DEPOT_CATALOG.length,
    landmarkCount: SOUTHERN_LANDMARK_CATALOG.length,
    uniqueLazyMaterialCount: lazyMatIds.size,
    totalDynamicLights,
    heavyCoeRigAllowed: HEAVY_COE_RIG_ALLOWED,
    heavyCoeRigCount: HEAVY_COE_RIG_COUNT,
    totalEstimatedDrawCalls,
    withinMaterialAndLightBudget:
      coveredZones.size === SOUTHERN_LANDMARK_ZONE_IDS.length &&
      lazyMatIds.size <= LAZY_SOUTH_MATERIAL_BUDGET_MAX &&
      totalDynamicLights === NEW_DYNAMIC_LIGHT_BUDGET_MAX,
  };
}
