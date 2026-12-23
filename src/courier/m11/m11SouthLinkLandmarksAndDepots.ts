// Copyright (c) 2026 Luigi LIU. Licensed under POSL-NC-1.0.
// Taiwan Courier Simulator (台灣宅配模擬器) v1.4-dev — South-Link Landmarks & Safe-Parody Depots.

import {
  APPROVED_PARODY_BRAND_IDS,
  CAOPU_TUNNEL_GANTRY_TEXT_ZH,
  CAOPU_TUNNEL_PORTAL_HOOD_TEXT_ZH,
  HEAVY_COE_RIG_ALLOWED,
  HEAVY_COE_RIG_COUNT,
  M11_MAX_LAZY_ATLAS_MATERIALS,
  M11_NEW_DYNAMIC_LIGHT_COUNT,
  M11_SOUTH_LINK_SIGN_ATLAS_MAT_ID,
  SOUTH_LINK_ZONE_IDS,
  SOUTH_LINK_ZONE_LOD_CULL_M,
} from './m11Types.ts';

import type {
  ApprovedParodyBrandId,
  ShorePowerBollardSpec,
  SouthLinkDepotDescriptor,
  SouthLinkLandmarkDescriptor,
  SouthLinkZoneId,
} from './m11Types.ts';

export const DAWU_HARBOR_SHORE_POWER_BOLLARD: ShorePowerBollardSpec = {
  bollardId: 'dawu_pier_bollard_220v_01',
  voltageV: 220,
  frequencyHz: 60,
  maxAmps: 32,
  supportsT2bReeferStandby: true,
  dieselIdleSmokeWhenConnected: false,
} as const;

export const SOUTH_LINK_DEPOTS: readonly SouthLinkDepotDescriptor[] = [
  {
    depotId: 'depot_taimali_lynxhome',
    zoneId: 'taimali',
    nodeId: 'taimali',
    brandId: 'lynxhome',
    brandNameZh: '山貓宅急送',
    depotNameZh: '山貓宅急送 太麻里營業所',
    addressZh: '台東縣太麻里鄉泰和村北橋81號',
    supportedTiers: ['T0', 'T1', 'T2A', 'T2B'],
    heavyCoeRigCount: HEAVY_COE_RIG_COUNT,
    dynamicLightCount: M11_NEW_DYNAMIC_LIGHT_COUNT,
    craftPieces: [
      {
        pieceId: 'taimali_lynxhome_canopy_bay',
        labelZh: '山貓宅急送太麻里理貨雨遮月台',
        triangleBudget: 240,
        vertexColorHexPalette: ['#F4C430', '#1F2937', '#F9FAFB'],
        materialMode: 'vertex_color_only',
        materialId: null,
        dynamicLightCount: 0,
      },
      {
        pieceId: 'taimali_lynxhome_fascia_sign',
        labelZh: '山貓宅急送太麻里營業所招牌面板',
        triangleBudget: 36,
        vertexColorHexPalette: ['#F4C430', '#111827'],
        materialMode: 'lazy_sign_atlas',
        materialId: M11_SOUTH_LINK_SIGN_ATLAS_MAT_ID,
        dynamicLightCount: 0,
      },
    ],
  },
  {
    depotId: 'depot_taimali_donghua_post',
    zoneId: 'taimali',
    nodeId: 'taimali',
    brandId: 'donghua_post',
    brandNameZh: '東華郵務',
    depotNameZh: '東華郵務 太麻里支局',
    addressZh: '台東縣太麻里鄉泰和村太麻里街192號',
    supportedTiers: ['T0', 'T1', 'T2A'],
    heavyCoeRigCount: HEAVY_COE_RIG_COUNT,
    dynamicLightCount: M11_NEW_DYNAMIC_LIGHT_COUNT,
    craftPieces: [
      {
        pieceId: 'taimali_donghua_post_arcade',
        labelZh: '東華郵務太麻里支局綠白騎樓立面',
        triangleBudget: 196,
        vertexColorHexPalette: ['#1E7A46', '#F3F4F6', '#D1D5DB'],
        materialMode: 'vertex_color_only',
        materialId: null,
        dynamicLightCount: 0,
      },
      {
        pieceId: 'taimali_donghua_post_sign_plaque',
        labelZh: '東華郵務太麻里支局銘牌與郵筒組',
        triangleBudget: 48,
        vertexColorHexPalette: ['#1E7A46', '#DC2626', '#FFFFFF'],
        materialMode: 'lazy_sign_atlas',
        materialId: M11_SOUTH_LINK_SIGN_ATLAS_MAT_ID,
        dynamicLightCount: 0,
      },
    ],
  },
  {
    depotId: 'depot_dawu_seagull_coldchain',
    zoneId: 'dawu',
    nodeId: 'dawu',
    brandId: 'seagull',
    brandNameZh: '台灣海鷗通',
    depotNameZh: '台灣海鷗通 大武漁港冷鏈點',
    addressZh: '台東縣大武鄉尚武村漁港路18號',
    supportedTiers: ['T1', 'T2A', 'T2B'],
    heavyCoeRigCount: HEAVY_COE_RIG_COUNT,
    dynamicLightCount: M11_NEW_DYNAMIC_LIGHT_COUNT,
    shorePowerBollard: DAWU_HARBOR_SHORE_POWER_BOLLARD,
    craftPieces: [
      {
        pieceId: 'dawu_seagull_insulated_dock',
        labelZh: '台灣海鷗通大武漁港雙溫冷鏈封閉月台',
        triangleBudget: 268,
        vertexColorHexPalette: ['#0284C7', '#E0F2FE', '#334155'],
        materialMode: 'vertex_color_only',
        materialId: null,
        dynamicLightCount: 0,
      },
      {
        pieceId: 'dawu_seagull_sign_and_temp_board',
        labelZh: '台灣海鷗通冷鏈站牌與雙溫狀態標示',
        triangleBudget: 40,
        vertexColorHexPalette: ['#0369A1', '#F8FAFC', '#38BDF8'],
        materialMode: 'lazy_sign_atlas',
        materialId: M11_SOUTH_LINK_SIGN_ATLAS_MAT_ID,
        dynamicLightCount: 0,
      },
      {
        pieceId: 'dawu_220v_shore_power_bollard_mesh',
        labelZh: '大武漁港220V岸電供電柱與防水插座箱',
        triangleBudget: 88,
        vertexColorHexPalette: ['#F59E0B', '#1E293B', '#38BDF8'],
        materialMode: 'vertex_color_only',
        materialId: null,
        dynamicLightCount: 0,
      },
    ],
  },
  {
    depotId: 'depot_caopu_orangepick_relay',
    zoneId: 'caopu_tunnel',
    nodeId: 'caopu_tunnel_north',
    brandId: 'orangepick',
    brandNameZh: '橘皮智取店',
    depotNameZh: '橘皮智取店 安朔南迴聯運站',
    addressZh: '台東縣達仁鄉安朔村復興路66號',
    supportedTiers: ['T0', 'T1', 'T2A', 'T2B'],
    heavyCoeRigCount: HEAVY_COE_RIG_COUNT,
    dynamicLightCount: M11_NEW_DYNAMIC_LIGHT_COUNT,
    craftPieces: [
      {
        pieceId: 'anshuo_orangepick_locker_kiosk',
        labelZh: '橘皮智取店南迴自助智取櫃亭',
        triangleBudget: 184,
        vertexColorHexPalette: ['#EA580C', '#FFF7ED', '#374151'],
        materialMode: 'vertex_color_only',
        materialId: null,
        dynamicLightCount: 0,
      },
      {
        pieceId: 'anshuo_orangepick_header_sign',
        labelZh: '橘皮智取店門楣招牌貼圖面',
        triangleBudget: 28,
        vertexColorHexPalette: ['#EA580C', '#FFFFFF'],
        materialMode: 'lazy_sign_atlas',
        materialId: M11_SOUTH_LINK_SIGN_ATLAS_MAT_ID,
        dynamicLightCount: 0,
      },
    ],
  },
] as const;

export const SOUTH_LINK_LANDMARKS: readonly SouthLinkLandmarkDescriptor[] = [
  {
    landmarkId: 'landmark_taimali_crossing_pacific_vista',
    zoneId: 'taimali',
    nodeId: 'taimali_crossing',
    nameZh: '太麻里平交道太平洋觀海意象',
    subtitleZh: '紅白平交道遮斷桿 · 太平洋海天一色 · 金針山花海山坡',
    signageTextsZh: ['太麻里平交道 · 當心火車', '太麻里曙光觀海坡道'],
    dynamicLightCount: M11_NEW_DYNAMIC_LIGHT_COUNT,
    heavyCoeRigCount: HEAVY_COE_RIG_COUNT,
    lodCullDistanceM: SOUTH_LINK_ZONE_LOD_CULL_M,
    craftPieces: [
      {
        pieceId: 'taimali_rail_crossing_gate',
        labelZh: '紅白相間鐵路平交道遮斷機與警鐘柱',
        triangleBudget: 164,
        vertexColorHexPalette: ['#DC2626', '#F9FAFB', '#FACC15', '#1F2937'],
        materialMode: 'vertex_color_only',
        materialId: null,
        dynamicLightCount: 0,
      },
      {
        pieceId: 'taimali_pacific_ocean_vista_shelf',
        labelZh: '太平洋漸層碧海視景台與白色護欄',
        triangleBudget: 140,
        vertexColorHexPalette: ['#0284C7', '#0EA5E9', '#BAE6FD', '#F8FAFC'],
        materialMode: 'vertex_color_only',
        materialId: null,
        dynamicLightCount: 0,
      },
      {
        pieceId: 'taimali_daylily_hillside_terraces',
        labelZh: '太麻里金針花橙黃色山坡花帶群',
        triangleBudget: 210,
        vertexColorHexPalette: ['#F59E0B', '#F97316', '#4D7C0F', '#65A30D'],
        materialMode: 'vertex_color_only',
        materialId: null,
        dynamicLightCount: 0,
      },
      {
        pieceId: 'taimali_crossing_warning_placard',
        labelZh: '平交道停看聽標誌牌',
        triangleBudget: 24,
        vertexColorHexPalette: ['#FACC15', '#111827'],
        materialMode: 'lazy_sign_atlas',
        materialId: M11_SOUTH_LINK_SIGN_ATLAS_MAT_ID,
        dynamicLightCount: 0,
      },
    ],
  },
  {
    landmarkId: 'landmark_jinlun_coastal_viaduct',
    zoneId: 'jinlun_viaduct',
    nodeId: 'jinlun_viaduct',
    nameZh: '金崙高架橋太平洋海岸景觀段',
    subtitleZh: '高聳濱海箱型梁橋墩 · 防風觀海護欄 · 鋼製梳齒伸縮縫標記',
    signageTextsZh: ['金崙大橋 · 注意強陣風', '台9線南迴海岸高架段'],
    dynamicLightCount: M11_NEW_DYNAMIC_LIGHT_COUNT,
    heavyCoeRigCount: HEAVY_COE_RIG_COUNT,
    lodCullDistanceM: SOUTH_LINK_ZONE_LOD_CULL_M,
    craftPieces: [
      {
        pieceId: 'jinlun_elevated_coastal_piers',
        labelZh: '金崙高架橋濱海雙柱式混凝土橋墩群',
        triangleBudget: 320,
        vertexColorHexPalette: ['#CBD5E1', '#94A3B8', '#64748B'],
        materialMode: 'vertex_color_only',
        materialId: null,
        dynamicLightCount: 0,
      },
      {
        pieceId: 'jinlun_ocean_parapets',
        labelZh: '低視線阻擋防風護欄與海景側緣石',
        triangleBudget: 192,
        vertexColorHexPalette: ['#E2E8F0', '#475569', '#0EA5E9'],
        materialMode: 'vertex_color_only',
        materialId: null,
        dynamicLightCount: 0,
      },
      {
        pieceId: 'jinlun_expansion_joint_markers',
        labelZh: '45公尺跨距鋼製伸縮縫齒板與反光導標',
        triangleBudget: 144,
        vertexColorHexPalette: ['#334155', '#94A3B8', '#F59E0B'],
        materialMode: 'vertex_color_only',
        materialId: null,
        dynamicLightCount: 0,
      },
    ],
  },
  {
    landmarkId: 'landmark_dawu_fishing_harbor_pier',
    zoneId: 'dawu',
    nodeId: 'dawu',
    nameZh: '大武漁港防波堤與岸電冷鏈碼頭',
    subtitleZh: '尚武混凝土繫船碼頭 · 消波塊海堤 · 220V冷鏈岸電樁',
    signageTextsZh: ['大武漁港冷鏈裝卸區', '220V 岸電待機專用車位'],
    dynamicLightCount: M11_NEW_DYNAMIC_LIGHT_COUNT,
    heavyCoeRigCount: HEAVY_COE_RIG_COUNT,
    lodCullDistanceM: SOUTH_LINK_ZONE_LOD_CULL_M,
    craftPieces: [
      {
        pieceId: 'dawu_concrete_mooring_pier',
        labelZh: '大武漁港混凝土繫船岸壁與防舷材',
        triangleBudget: 224,
        vertexColorHexPalette: ['#9CA3AF', '#4B5563', '#111827'],
        materialMode: 'vertex_color_only',
        materialId: null,
        dynamicLightCount: 0,
      },
      {
        pieceId: 'dawu_wave_breaker_tetrapods',
        labelZh: '外海防波堤交錯四腳消波塊群',
        triangleBudget: 296,
        vertexColorHexPalette: ['#D1D5DB', '#9CA3AF', '#6B7280'],
        materialMode: 'vertex_color_only',
        materialId: null,
        dynamicLightCount: 0,
      },
      {
        pieceId: 'dawu_pier_220v_shore_power_bollard',
        labelZh: '碼頭邊220V冷鏈岸電供電柱',
        triangleBudget: 92,
        vertexColorHexPalette: ['#F59E0B', '#0284C7', '#1E293B'],
        materialMode: 'vertex_color_only',
        materialId: null,
        dynamicLightCount: 0,
      },
    ],
  },
  {
    landmarkId: 'landmark_caopu_senyong_tunnel_portal',
    zoneId: 'caopu_tunnel',
    nodeId: 'caopu_tunnel',
    nameZh: '草埔森永隧道洞口門架與隧道內襯組',
    subtitleZh: '公路局標準隧道洞門 · 請開頭燈速限70門架 · 噴流風機與無動態光源LED燈帶',
    signageTextsZh: [CAOPU_TUNNEL_PORTAL_HOOD_TEXT_ZH, CAOPU_TUNNEL_GANTRY_TEXT_ZH],
    dynamicLightCount: M11_NEW_DYNAMIC_LIGHT_COUNT,
    heavyCoeRigCount: HEAVY_COE_RIG_COUNT,
    lodCullDistanceM: SOUTH_LINK_ZONE_LOD_CULL_M,
    craftPieces: [
      {
        pieceId: 'caopu_motc_portal_hood',
        labelZh: '草埔森永隧道長度4617公尺景觀洞門罩',
        triangleBudget: 280,
        vertexColorHexPalette: ['#D6D3D1', '#78716C', '#166534'],
        materialMode: 'lazy_sign_atlas',
        materialId: M11_SOUTH_LINK_SIGN_ATLAS_MAT_ID,
        dynamicLightCount: 0,
      },
      {
        pieceId: 'caopu_headlight_70_gantry',
        labelZh: '請開頭燈與速限70門架標誌組',
        triangleBudget: 132,
        vertexColorHexPalette: ['#15803D', '#FFFFFF', '#DC2626', '#64748B'],
        materialMode: 'lazy_sign_atlas',
        materialId: M11_SOUTH_LINK_SIGN_ATLAS_MAT_ID,
        dynamicLightCount: 0,
      },
      {
        pieceId: 'caopu_interior_jet_fan_housings',
        labelZh: '隧道拱頂雙聯裝縱流式噴流風機吊架',
        triangleBudget: 256,
        vertexColorHexPalette: ['#475569', '#94A3B8', '#1E293B'],
        materialMode: 'vertex_color_only',
        materialId: null,
        dynamicLightCount: 0,
      },
      {
        pieceId: 'caopu_rhythmic_led_luminaire_strips',
        labelZh: '頂點自發光色連續導引LED燈帶（零動態光源）',
        triangleBudget: 180,
        vertexColorHexPalette: ['#FEF9C3', '#FDE047', '#334155'],
        materialMode: 'vertex_color_only',
        materialId: null,
        dynamicLightCount: 0,
      },
    ],
  },
] as const;

export interface SouthLinkSceneBudgetAudit {
  readonly allFourZonesCovered: boolean;
  readonly totalDepots: number;
  readonly totalLandmarks: number;
  readonly totalDynamicLights: number;
  readonly distinctLazyMaterialIds: readonly string[];
  readonly lazyMaterialCountWithinCap: boolean;
  readonly heavyCoeRigAllowed: boolean;
  readonly heavyCoeRigCount: number;
  readonly allDepotBrandsApproved: boolean;
  readonly totalTriangleBudget: number;
}

export function auditSouthLinkLandmarksAndDepots(): SouthLinkSceneBudgetAudit {
  const coveredZones = new Set<SouthLinkZoneId>();
  const lazyMatIds = new Set<string>();
  let totalDynamicLights = 0;
  let heavyCoeRigCount = 0;
  let totalTriangleBudget = 0;

  const approvedSet = new Set<ApprovedParodyBrandId>(APPROVED_PARODY_BRAND_IDS);
  let allDepotBrandsApproved = true;

  for (const depot of SOUTH_LINK_DEPOTS) {
    coveredZones.add(depot.zoneId);
    totalDynamicLights += depot.dynamicLightCount;
    heavyCoeRigCount += depot.heavyCoeRigCount;
    if (!approvedSet.has(depot.brandId)) {
      allDepotBrandsApproved = false;
    }
    for (const piece of depot.craftPieces) {
      totalDynamicLights += piece.dynamicLightCount;
      totalTriangleBudget += piece.triangleBudget;
      if (piece.materialId !== null) {
        lazyMatIds.add(piece.materialId);
      }
    }
  }

  for (const landmark of SOUTH_LINK_LANDMARKS) {
    coveredZones.add(landmark.zoneId);
    totalDynamicLights += landmark.dynamicLightCount;
    heavyCoeRigCount += landmark.heavyCoeRigCount;
    for (const piece of landmark.craftPieces) {
      totalDynamicLights += piece.dynamicLightCount;
      totalTriangleBudget += piece.triangleBudget;
      if (piece.materialId !== null) {
        lazyMatIds.add(piece.materialId);
      }
    }
  }

  const distinctLazyMaterialIds = Array.from(lazyMatIds).sort();
  const allFourZonesCovered = SOUTH_LINK_ZONE_IDS.every((z) => coveredZones.has(z));

  return {
    allFourZonesCovered,
    totalDepots: SOUTH_LINK_DEPOTS.length,
    totalLandmarks: SOUTH_LINK_LANDMARKS.length,
    totalDynamicLights,
    distinctLazyMaterialIds,
    lazyMaterialCountWithinCap: distinctLazyMaterialIds.length <= M11_MAX_LAZY_ATLAS_MATERIALS,
    heavyCoeRigAllowed: HEAVY_COE_RIG_ALLOWED,
    heavyCoeRigCount,
    allDepotBrandsApproved,
    totalTriangleBudget,
  };
}

export function getDepotsBySouthLinkZone(
  zoneId: SouthLinkZoneId,
): readonly SouthLinkDepotDescriptor[] {
  return SOUTH_LINK_DEPOTS.filter((d) => d.zoneId === zoneId);
}

export function getLandmarksBySouthLinkZone(
  zoneId: SouthLinkZoneId,
): readonly SouthLinkLandmarkDescriptor[] {
  return SOUTH_LINK_LANDMARKS.filter((l) => l.zoneId === zoneId);
}
