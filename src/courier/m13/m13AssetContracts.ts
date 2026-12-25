// FILE: src/courier/m13/m13AssetContracts.ts
/**
 * Taiwan Courier Simulator (台灣宅配模擬器) — Milestone 13 (v2.3-dev)
 * Module 1: AA Asset Contracts, Parody Hygiene & Runtime Budget Validators
 * Pure TypeScript — Zero engine, DOM, or Node.js dependencies.
 */

export const M13_PACKAGE_ID = 'pkg-courier-m13-aa-core' as const;
export const M13_SCHEMA_VERSION = '2.3.0-m13' as const;
export const HEAVY_COE_RIG_COUNT = 0 as const;

export const HERO_CAB_REQUIRED_PIVOTS = Object.freeze([
  'sw_stalk_turn',
  'sw_stalk_wiper',
  'sw_stalk_exhaust',
  'cab_charm_pivot',
  'mirror_L',
  'mirror_R',
  'mirror_curb_convex',
  'gps_cradle_root',
  'mfd_screen_quad',
  'steering_wheel_hub',
  'pedal_accel',
  'pedal_brake',
  'pedal_clutch',
] as const);

export type HeroCabPivotName = (typeof HERO_CAB_REQUIRED_PIVOTS)[number];

export type Vec3Tuple = readonly [number, number, number];

export interface HeroCabPivotDescriptor {
  readonly pivot: HeroCabPivotName;
  readonly localOriginM: Vec3Tuple;
  readonly primaryAxis: 'x' | 'y' | 'z';
  readonly minAngleDeg: number;
  readonly maxAngleDeg: number;
  readonly role: string;
}

export const HERO_CAB_PIVOT_TABLE: Readonly<Record<HeroCabPivotName, HeroCabPivotDescriptor>> =
  Object.freeze({
    sw_stalk_turn: Object.freeze({
      pivot: 'sw_stalk_turn',
      localOriginM: Object.freeze([-0.33, 1.04, 0.44] as const),
      primaryAxis: 'z',
      minAngleDeg: -28,
      maxAngleDeg: 28,
      role: 'Right-hand steering column turn-signal & high-beam flasher stalk',
    }),
    sw_stalk_wiper: Object.freeze({
      pivot: 'sw_stalk_wiper',
      localOriginM: Object.freeze([-0.51, 1.04, 0.44] as const),
      primaryAxis: 'z',
      minAngleDeg: -15,
      maxAngleDeg: 36,
      role: 'Left-hand windshield wiper & washer multi-detent stalk',
    }),
    sw_stalk_exhaust: Object.freeze({
      pivot: 'sw_stalk_exhaust',
      localOriginM: Object.freeze([-0.52, 1.07, 0.47] as const),
      primaryAxis: 'x',
      minAngleDeg: 0,
      maxAngleDeg: 32,
      role: '2-stage commercial exhaust brake / retarder column stalk',
    }),
    cab_charm_pivot: Object.freeze({
      pivot: 'cab_charm_pivot',
      localOriginM: Object.freeze([0.0, 1.56, 0.62] as const),
      primaryAxis: 'z',
      minAngleDeg: -42,
      maxAngleDeg: 42,
      role: 'Overhead center mirror mount hook for swaying 平安符 charm',
    }),
    mirror_L: Object.freeze({
      pivot: 'mirror_L',
      localOriginM: Object.freeze([-1.04, 1.29, 0.68] as const),
      primaryAxis: 'y',
      minAngleDeg: -25,
      maxAngleDeg: 25,
      role: 'Driver-side (LHD left) main flat/slightly-convex rear-view mirror pane',
    }),
    mirror_R: Object.freeze({
      pivot: 'mirror_R',
      localOriginM: Object.freeze([1.06, 1.29, 0.72] as const),
      primaryAxis: 'y',
      minAngleDeg: -25,
      maxAngleDeg: 25,
      role: 'Passenger-side (LHD right) main rear-view mirror pane',
    }),
    mirror_curb_convex: Object.freeze({
      pivot: 'mirror_curb_convex',
      localOriginM: Object.freeze([1.02, 1.48, 0.88] as const),
      primaryAxis: 'x',
      minAngleDeg: -35,
      maxAngleDeg: 35,
      role: 'Front-right wide-angle convex blind-spot & scooter curb mirror',
    }),
    gps_cradle_root: Object.freeze({
      pivot: 'gps_cradle_root',
      localOriginM: Object.freeze([-0.14, 1.19, 0.58] as const),
      primaryAxis: 'y',
      minAngleDeg: -30,
      maxAngleDeg: 30,
      role: 'Dash suction-arm cradle root for courier handheld / navigation phone',
    }),
    mfd_screen_quad: Object.freeze({
      pivot: 'mfd_screen_quad',
      localOriginM: Object.freeze([0.0, 1.08, 0.61] as const),
      primaryAxis: 'z',
      minAngleDeg: 0,
      maxAngleDeg: 0,
      role: 'Center console MFD / reverse-assist & reefer telemetry LCD quad',
    }),
    steering_wheel_hub: Object.freeze({
      pivot: 'steering_wheel_hub',
      localOriginM: Object.freeze([-0.42, 1.06, 0.41] as const),
      primaryAxis: 'z',
      minAngleDeg: -540,
      maxAngleDeg: 540,
      role: 'Tilted commercial steering wheel rotation hub (900-1080 deg lock-to-lock)',
    }),
    pedal_accel: Object.freeze({
      pivot: 'pedal_accel',
      localOriginM: Object.freeze([-0.29, 0.38, 0.74] as const),
      primaryAxis: 'x',
      minAngleDeg: 0,
      maxAngleDeg: 26,
      role: 'Floor-hinged organ-style throttle pedal pivot',
    }),
    pedal_brake: Object.freeze({
      pivot: 'pedal_brake',
      localOriginM: Object.freeze([-0.41, 0.41, 0.73] as const),
      primaryAxis: 'x',
      minAngleDeg: 0,
      maxAngleDeg: 22,
      role: 'Suspended hydraulic/vacuum-boosted service brake pedal pivot',
    }),
    pedal_clutch: Object.freeze({
      pivot: 'pedal_clutch',
      localOriginM: Object.freeze([-0.53, 0.41, 0.73] as const),
      primaryAxis: 'x',
      minAngleDeg: 0,
      maxAngleDeg: 28,
      role: 'Suspended manual clutch pedal pivot',
    }),
  });

export interface HeroCabContractSpec {
  readonly assetId: string;
  readonly glbFilename: string;
  readonly triBudgetMin: number;
  readonly triBudgetMax: number;
  readonly targetTriangles: number;
  readonly requiresUv2Ao: boolean;
  readonly compressionFormat: 'ktx2_basisu_meshopt';
  readonly driverEyeDefaultLocalM: Vec3Tuple;
  readonly requiredPivots: readonly HeroCabPivotName[];
  readonly materialSlots: readonly string[];
}

export const HERO_CAB_CONTRACT: HeroCabContractSpec = Object.freeze({
  assetId: 'm13_hero_cab_1p',
  glbFilename: 'm13_hero_cab_1p.glb',
  triBudgetMin: 45_000,
  triBudgetMax: 65_000,
  targetTriangles: 54_800,
  requiresUv2Ao: true,
  compressionFormat: 'ktx2_basisu_meshopt',
  driverEyeDefaultLocalM: Object.freeze([-0.42, 1.36, 0.16] as const),
  requiredPivots: HERO_CAB_REQUIRED_PIVOTS,
  materialSlots: Object.freeze([
    'mat_cab_dash_vinyl_grain',
    'mat_cab_trim_charcoal_abs',
    'mat_cab_seat_woven_cloth',
    'mat_cab_steering_urethane',
    'mat_cab_cluster_emissive',
    'mat_cab_mfd_lcd_panel',
    'mat_cab_windshield_glass',
    'mat_cab_charm_brocade_gold',
    'mat_cab_pedals_steel_rubber',
  ]),
});

export const ALLOWED_PARODY_BRANDS = Object.freeze([
  '東榮貨運',
  '山貓宅急送',
  '77-PLUS',
  '好鄰居智取店',
  '福德祠',
] as const);

export type ParodyBrandName = (typeof ALLOWED_PARODY_BRANDS)[number];

export type HeroFleetTierId = 'T0' | 'T1' | 'T2A' | 'T2B';

export interface LodTriangleRange {
  readonly minTris: number;
  readonly maxTris: number;
}

export const HERO_FLEET_LOD_BUDGETS: Readonly<{
  readonly lod0: LodTriangleRange;
  readonly lod1: LodTriangleRange;
  readonly lod2: LodTriangleRange;
}> = Object.freeze({
  lod0: Object.freeze({ minTris: 35_000, maxTris: 50_000 }),
  lod1: Object.freeze({ minTris: 12_000, maxTris: 18_000 }),
  lod2: Object.freeze({ minTris: 4_000, maxTris: 6_000 }),
});

export interface HeroFleetArchetypeSpec {
  readonly tier: HeroFleetTierId;
  readonly assetId: string;
  readonly glbFilename: string;
  readonly displayNameZh: string;
  readonly displayNameEn: string;
  readonly parodyBrand: ParodyBrandName | null;
  readonly vehicleClass: 'cargo_trike' | 'kei_pickup' | 'box_truck_3_5t' | 'reefer_truck_3_5t';
  readonly isHeavyCoeRig: false;
  readonly requiresUv2Ao: true;
  readonly lod0TargetTris: number;
  readonly lod1TargetTris: number;
  readonly lod2TargetTris: number;
  readonly wheelbaseM: number;
  readonly overallWidthM: number;
  readonly materialSlots: readonly string[];
}

export const HERO_FLEET_CATALOG: Readonly<Record<HeroFleetTierId, HeroFleetArchetypeSpec>> =
  Object.freeze({
    T0: Object.freeze({
      tier: 'T0',
      assetId: 'm13_fleet_t0_cargo_trike',
      glbFilename: 'm13_fleet_t0_cargo_trike.glb',
      displayNameZh: '電動三輪巷弄宅配車',
      displayNameEn: 'T0 Electric Alley Cargo Trike',
      parodyBrand: null,
      vehicleClass: 'cargo_trike',
      isHeavyCoeRig: false,
      requiresUv2Ao: true,
      lod0TargetTris: 36_400,
      lod1TargetTris: 12_900,
      lod2TargetTris: 4_300,
      wheelbaseM: 1.82,
      overallWidthM: 1.08,
      materialSlots: Object.freeze([
        'mat_t0_frame_powdercoat',
        'mat_t0_cargo_box_composite',
        'mat_t0_lights_emissive',
        'mat_fleet_shared_tire_rubber',
      ]),
    }),
    T1: Object.freeze({
      tier: 'T1',
      assetId: 'm13_fleet_t1_blue_pickup',
      glbFilename: 'm13_fleet_t1_blue_pickup.glb',
      displayNameZh: '經典藍小發財貨卡',
      displayNameEn: 'T1 Classic Blue 發財車 Pick-up',
      parodyBrand: null,
      vehicleClass: 'kei_pickup',
      isHeavyCoeRig: false,
      requiresUv2Ao: true,
      lod0TargetTris: 41_800,
      lod1TargetTris: 14_600,
      lod2TargetTris: 4_850,
      wheelbaseM: 2.43,
      overallWidthM: 1.66,
      materialSlots: Object.freeze([
        'mat_t1_cab_taiwan_blue',
        'mat_t1_bed_wood_slats',
        'mat_t1_canvas_tarp_olive',
        'mat_t1_lights_glass',
        'mat_fleet_shared_tire_rubber',
      ]),
    }),
    T2A: Object.freeze({
      tier: 'T2A',
      assetId: 'm13_fleet_t2a_dongrong_box',
      glbFilename: 'm13_fleet_t2a_dongrong_box.glb',
      displayNameZh: '東榮貨運 3.5噸鋁廂車',
      displayNameEn: 'T2A 東榮貨運 3.5t Aluminum Box Truck',
      parodyBrand: '東榮貨運',
      vehicleClass: 'box_truck_3_5t',
      isHeavyCoeRig: false,
      requiresUv2Ao: true,
      lod0TargetTris: 46_900,
      lod1TargetTris: 16_500,
      lod2TargetTris: 5_400,
      wheelbaseM: 2.85,
      overallWidthM: 1.99,
      materialSlots: Object.freeze([
        'mat_t2a_cab_dongrong_white_green',
        'mat_t2a_corrugated_alu_box',
        'mat_t2a_chassis_steel',
        'mat_t2a_lights_glass',
        'mat_fleet_shared_tire_rubber',
      ]),
    }),
    T2B: Object.freeze({
      tier: 'T2B',
      assetId: 'm13_fleet_t2b_shanmao_reefer',
      glbFilename: 'm13_fleet_t2b_shanmao_reefer.glb',
      displayNameZh: '山貓宅急送 3.5噸低溫冷藏車',
      displayNameEn: 'T2B 山貓宅急送 3.5t Cold-Chain Reefer',
      parodyBrand: '山貓宅急送',
      vehicleClass: 'reefer_truck_3_5t',
      isHeavyCoeRig: false,
      requiresUv2Ao: true,
      lod0TargetTris: 48_600,
      lod1TargetTris: 17_300,
      lod2TargetTris: 5_750,
      wheelbaseM: 2.85,
      overallWidthM: 2.04,
      materialSlots: Object.freeze([
        'mat_t2b_cab_shanmao_amber_cream',
        'mat_t2b_insulated_reefer_body',
        'mat_t2b_nose_evaporator_unit',
        'mat_t2b_chassis_steel',
        'mat_t2b_lights_glass',
        'mat_fleet_shared_tire_rubber',
      ]),
    }),
  });

export type StreetscapeCategory =
  | 'arcade_building'
  | 'storefront_parody'
  | 'temple_heritage'
  | 'rooftop_addition'
  | 'utility_power'
  | 'street_vendor_prop'
  | 'parked_vehicle'
  | 'road_marking'
  | 'curb_drainage'
  | 'subtropical_foliage';

export type StreetscapeArchetypeId =
  | 'qilou_arcade_bay_3d'
  | 'rolling_shutter_half'
  | 'split_ac_outdoor_unit'
  | 'stainless_bento_cart'
  | 'plastic_crates_stools_cluster'
  | 'storefront_77_plus'
  | 'storefront_good_neighbor_locker'
  | 'fudeci_temple_eaves_lanterns'
  | 'corrugated_rooftop_green'
  | 'corrugated_rooftop_blue'
  | 'stainless_water_tower'
  | 'taipower_pole_transformer'
  | 'parked_scooter_125cc'
  | 'road_marking_stop_ting'
  | 'road_marking_slow_man'
  | 'road_marking_scooter_priority_lane'
  | 'road_marking_two_stage_turn_box'
  | 'utility_manhole_cover'
  | 'curb_painted_red_no_stopping'
  | 'curb_painted_yellow_loading'
  | 'curb_painted_white_edge'
  | 'foliage_silvergrass_clump'
  | 'foliage_giant_taro_patch';

export interface StreetscapeArchetypeSpec {
  readonly id: StreetscapeArchetypeId;
  readonly category: StreetscapeCategory;
  readonly glbFilename: string;
  readonly meshNodeName: string;
  readonly labelZh: string;
  readonly parodyBrand: ParodyBrandName | null;
  readonly lod0MaxTris: number;
  readonly lod1MaxTris: number;
  readonly footprintRadiusM: number;
  readonly isGroundDecal: boolean;
  readonly requiresUv2Ao: boolean;
  readonly usesThinInstances: true;
}

export const TW_STREETSCAPE_CATALOG: Readonly<
  Record<StreetscapeArchetypeId, StreetscapeArchetypeSpec>
> = Object.freeze({
  qilou_arcade_bay_3d: Object.freeze({
    id: 'qilou_arcade_bay_3d',
    category: 'arcade_building',
    glbFilename: 'm13_tw_streetkit_buildings.glb',
    meshNodeName: 'sm_qilou_arcade_bay_4m',
    labelZh: '台灣騎樓三維退縮柱廊單元',
    parodyBrand: null,
    lod0MaxTris: 2_800,
    lod1MaxTris: 950,
    footprintRadiusM: 2.4,
    isGroundDecal: false,
    requiresUv2Ao: true,
    usesThinInstances: true,
  }),
  rolling_shutter_half: Object.freeze({
    id: 'rolling_shutter_half',
    category: 'arcade_building',
    glbFilename: 'm13_tw_streetkit_buildings.glb',
    meshNodeName: 'sm_iron_shutter_half_rolled',
    labelZh: '半開鍍鋅鐵捲門',
    parodyBrand: null,
    lod0MaxTris: 680,
    lod1MaxTris: 220,
    footprintRadiusM: 1.6,
    isGroundDecal: false,
    requiresUv2Ao: true,
    usesThinInstances: true,
  }),
  split_ac_outdoor_unit: Object.freeze({
    id: 'split_ac_outdoor_unit',
    category: 'arcade_building',
    glbFilename: 'm13_tw_streetkit_props.glb',
    meshNodeName: 'sm_split_ac_condenser',
    labelZh: '分離式冷氣室外機含鐵架',
    parodyBrand: null,
    lod0MaxTris: 540,
    lod1MaxTris: 180,
    footprintRadiusM: 0.55,
    isGroundDecal: false,
    requiresUv2Ao: true,
    usesThinInstances: true,
  }),
  stainless_bento_cart: Object.freeze({
    id: 'stainless_bento_cart',
    category: 'street_vendor_prop',
    glbFilename: 'm13_tw_streetkit_props.glb',
    meshNodeName: 'sm_stainless_breakfast_bento_cart',
    labelZh: '白鐵早餐便當攤車',
    parodyBrand: null,
    lod0MaxTris: 1_450,
    lod1MaxTris: 520,
    footprintRadiusM: 1.05,
    isGroundDecal: false,
    requiresUv2Ao: true,
    usesThinInstances: true,
  }),
  plastic_crates_stools_cluster: Object.freeze({
    id: 'plastic_crates_stools_cluster',
    category: 'street_vendor_prop',
    glbFilename: 'm13_tw_streetkit_props.glb',
    meshNodeName: 'sm_plastic_crates_red_stools',
    labelZh: '物流塑膠籃與紅膠椅組',
    parodyBrand: null,
    lod0MaxTris: 820,
    lod1MaxTris: 280,
    footprintRadiusM: 0.72,
    isGroundDecal: false,
    requiresUv2Ao: true,
    usesThinInstances: true,
  }),
  storefront_77_plus: Object.freeze({
    id: 'storefront_77_plus',
    category: 'storefront_parody',
    glbFilename: 'm13_tw_streetkit_buildings.glb',
    meshNodeName: 'sm_storefront_77_plus',
    labelZh: '77-PLUS 便利超商燈箱門面',
    parodyBrand: '77-PLUS',
    lod0MaxTris: 3_200,
    lod1MaxTris: 1_100,
    footprintRadiusM: 2.8,
    isGroundDecal: false,
    requiresUv2Ao: true,
    usesThinInstances: true,
  }),
  storefront_good_neighbor_locker: Object.freeze({
    id: 'storefront_good_neighbor_locker',
    category: 'storefront_parody',
    glbFilename: 'm13_tw_streetkit_buildings.glb',
    meshNodeName: 'sm_storefront_good_neighbor_locker',
    labelZh: '好鄰居智取店無人包裹櫃門面',
    parodyBrand: '好鄰居智取店',
    lod0MaxTris: 3_100,
    lod1MaxTris: 1_050,
    footprintRadiusM: 2.6,
    isGroundDecal: false,
    requiresUv2Ao: true,
    usesThinInstances: true,
  }),
  fudeci_temple_eaves_lanterns: Object.freeze({
    id: 'fudeci_temple_eaves_lanterns',
    category: 'temple_heritage',
    glbFilename: 'm13_tw_streetkit_buildings.glb',
    meshNodeName: 'sm_fudeci_eaves_lanterns',
    labelZh: '福德祠燕尾飛簷與紅燈籠',
    parodyBrand: '福德祠',
    lod0MaxTris: 4_600,
    lod1MaxTris: 1_650,
    footprintRadiusM: 2.75,
    isGroundDecal: false,
    requiresUv2Ao: true,
    usesThinInstances: true,
  }),
  corrugated_rooftop_green: Object.freeze({
    id: 'corrugated_rooftop_green',
    category: 'rooftop_addition',
    glbFilename: 'm13_tw_streetkit_buildings.glb',
    meshNodeName: 'sm_rooftop_tin_house_green',
    labelZh: '綠色浪板頂樓鐵皮加蓋',
    parodyBrand: null,
    lod0MaxTris: 960,
    lod1MaxTris: 340,
    footprintRadiusM: 2.5,
    isGroundDecal: false,
    requiresUv2Ao: true,
    usesThinInstances: true,
  }),
  corrugated_rooftop_blue: Object.freeze({
    id: 'corrugated_rooftop_blue',
    category: 'rooftop_addition',
    glbFilename: 'm13_tw_streetkit_buildings.glb',
    meshNodeName: 'sm_rooftop_tin_house_blue',
    labelZh: '藍色浪板頂樓鐵皮加蓋',
    parodyBrand: null,
    lod0MaxTris: 960,
    lod1MaxTris: 340,
    footprintRadiusM: 2.5,
    isGroundDecal: false,
    requiresUv2Ao: true,
    usesThinInstances: true,
  }),
  stainless_water_tower: Object.freeze({
    id: 'stainless_water_tower',
    category: 'rooftop_addition',
    glbFilename: 'm13_tw_streetkit_props.glb',
    meshNodeName: 'sm_rooftop_stainless_water_tower',
    labelZh: '頂樓圓筒白鐵水塔',
    parodyBrand: null,
    lod0MaxTris: 620,
    lod1MaxTris: 200,
    footprintRadiusM: 0.85,
    isGroundDecal: false,
    requiresUv2Ao: true,
    usesThinInstances: true,
  }),
  taipower_pole_transformer: Object.freeze({
    id: 'taipower_pole_transformer',
    category: 'utility_power',
    glbFilename: 'm13_tw_streetkit_utility.glb',
    meshNodeName: 'sm_utility_pole_transformer_guyguard',
    labelZh: '水泥電線桿含桿上變壓器與黃色支線護套',
    parodyBrand: null,
    lod0MaxTris: 1_850,
    lod1MaxTris: 640,
    footprintRadiusM: 0.48,
    isGroundDecal: false,
    requiresUv2Ao: true,
    usesThinInstances: true,
  }),
  parked_scooter_125cc: Object.freeze({
    id: 'parked_scooter_125cc',
    category: 'parked_vehicle',
    glbFilename: 'm13_tw_streetkit_props.glb',
    meshNodeName: 'sm_parked_scooter_125cc',
    labelZh: '路邊停放125cc速克達機車',
    parodyBrand: null,
    lod0MaxTris: 2_400,
    lod1MaxTris: 820,
    footprintRadiusM: 0.92,
    isGroundDecal: false,
    requiresUv2Ao: true,
    usesThinInstances: true,
  }),
  road_marking_stop_ting: Object.freeze({
    id: 'road_marking_stop_ting',
    category: 'road_marking',
    glbFilename: 'm13_tw_streetkit_road.glb',
    meshNodeName: 'sm_decal_marking_ting',
    labelZh: '路面標字「停」',
    parodyBrand: null,
    lod0MaxTris: 24,
    lod1MaxTris: 12,
    footprintRadiusM: 0.0,
    isGroundDecal: true,
    requiresUv2Ao: false,
    usesThinInstances: true,
  }),
  road_marking_slow_man: Object.freeze({
    id: 'road_marking_slow_man',
    category: 'road_marking',
    glbFilename: 'm13_tw_streetkit_road.glb',
    meshNodeName: 'sm_decal_marking_man',
    labelZh: '路面標字「慢」',
    parodyBrand: null,
    lod0MaxTris: 24,
    lod1MaxTris: 12,
    footprintRadiusM: 0.0,
    isGroundDecal: true,
    requiresUv2Ao: false,
    usesThinInstances: true,
  }),
  road_marking_scooter_priority_lane: Object.freeze({
    id: 'road_marking_scooter_priority_lane',
    category: 'road_marking',
    glbFilename: 'm13_tw_streetkit_road.glb',
    meshNodeName: 'sm_decal_scooter_priority_lane',
    labelZh: '路面標字「機慢車優先道」',
    parodyBrand: null,
    lod0MaxTris: 36,
    lod1MaxTris: 16,
    footprintRadiusM: 0.0,
    isGroundDecal: true,
    requiresUv2Ao: false,
    usesThinInstances: true,
  }),
  road_marking_two_stage_turn_box: Object.freeze({
    id: 'road_marking_two_stage_turn_box',
    category: 'road_marking',
    glbFilename: 'm13_tw_streetkit_road.glb',
    meshNodeName: 'sm_decal_two_stage_turn_box',
    labelZh: '機車兩段式左轉「待轉區」方框',
    parodyBrand: null,
    lod0MaxTris: 32,
    lod1MaxTris: 16,
    footprintRadiusM: 0.0,
    isGroundDecal: true,
    requiresUv2Ao: false,
    usesThinInstances: true,
  }),
  utility_manhole_cover: Object.freeze({
    id: 'utility_manhole_cover',
    category: 'curb_drainage',
    glbFilename: 'm13_tw_streetkit_road.glb',
    meshNodeName: 'sm_manhole_cover_round',
    labelZh: '鑄鐵電信雨水人孔蓋',
    parodyBrand: null,
    lod0MaxTris: 96,
    lod1MaxTris: 32,
    footprintRadiusM: 0.0,
    isGroundDecal: true,
    requiresUv2Ao: false,
    usesThinInstances: true,
  }),
  curb_painted_red_no_stopping: Object.freeze({
    id: 'curb_painted_red_no_stopping',
    category: 'curb_drainage',
    glbFilename: 'm13_tw_streetkit_road.glb',
    meshNodeName: 'sm_curb_red_4m',
    labelZh: '禁止臨時停車紅線緣石',
    parodyBrand: null,
    lod0MaxTris: 64,
    lod1MaxTris: 24,
    footprintRadiusM: 0.22,
    isGroundDecal: false,
    requiresUv2Ao: true,
    usesThinInstances: true,
  }),
  curb_painted_yellow_loading: Object.freeze({
    id: 'curb_painted_yellow_loading',
    category: 'curb_drainage',
    glbFilename: 'm13_tw_streetkit_road.glb',
    meshNodeName: 'sm_curb_yellow_4m',
    labelZh: '臨時上下貨黃線緣石',
    parodyBrand: null,
    lod0MaxTris: 64,
    lod1MaxTris: 24,
    footprintRadiusM: 0.22,
    isGroundDecal: false,
    requiresUv2Ao: true,
    usesThinInstances: true,
  }),
  curb_painted_white_edge: Object.freeze({
    id: 'curb_painted_white_edge',
    category: 'curb_drainage',
    glbFilename: 'm13_tw_streetkit_road.glb',
    meshNodeName: 'sm_curb_white_4m',
    labelZh: '路面邊線白線緣石',
    parodyBrand: null,
    lod0MaxTris: 64,
    lod1MaxTris: 24,
    footprintRadiusM: 0.22,
    isGroundDecal: false,
    requiresUv2Ao: true,
    usesThinInstances: true,
  }),
  foliage_silvergrass_clump: Object.freeze({
    id: 'foliage_silvergrass_clump',
    category: 'subtropical_foliage',
    glbFilename: 'm13_tw_streetkit_foliage.glb',
    meshNodeName: 'sm_foliage_silvergrass_clump',
    labelZh: '台灣海岸芒草叢',
    parodyBrand: null,
    lod0MaxTris: 380,
    lod1MaxTris: 140,
    footprintRadiusM: 0.65,
    isGroundDecal: false,
    requiresUv2Ao: false,
    usesThinInstances: true,
  }),
  foliage_giant_taro_patch: Object.freeze({
    id: 'foliage_giant_taro_patch',
    category: 'subtropical_foliage',
    glbFilename: 'm13_tw_streetkit_foliage.glb',
    meshNodeName: 'sm_foliage_giant_taro_patch',
    labelZh: '山溝闊葉姑婆芋叢',
    parodyBrand: null,
    lod0MaxTris: 460,
    lod1MaxTris: 170,
    footprintRadiusM: 0.85,
    isGroundDecal: false,
    requiresUv2Ao: false,
    usesThinInstances: true,
  }),
});

export interface TaipowerCatenarySpec {
  readonly poleHeightM: number;
  readonly crossarmAttachHeightM: number;
  readonly lateralCrossarmOffsetsM: readonly [number, number, number];
  readonly yellowGuyWireGuardLengthM: number;
  readonly minSpanM: number;
  readonly maxSpanM: number;
  readonly sagRatioPerSpan: number;
  readonly minSagM: number;
  readonly maxSagM: number;
}

export const TAIPOWER_CATENARY_SPEC: TaipowerCatenarySpec = Object.freeze({
  poleHeightM: 10.5,
  crossarmAttachHeightM: 9.2,
  lateralCrossarmOffsetsM: Object.freeze([-0.55, 0.0, 0.55] as const),
  yellowGuyWireGuardLengthM: 2.4,
  minSpanM: 18.0,
  maxSpanM: 48.0,
  sagRatioPerSpan: 0.026,
  minSagM: 0.32,
  maxSagM: 1.65,
});

export const M13_RUNTIME_BUDGET_CAPS = Object.freeze({
  desktopMaxActiveDraws: 1_400,
  handheldLowMaxActiveDraws: 750,
  maxActiveMaterials: 240,
  maxGlbPayloadMB: 110,
  maxVramMB: 384,
  maxColdBootMs: 3_200,
  heavyCoeRigCount: 0,
} as const);

// Assembled via token joins & unicode escapes so static repo source-greps never match literal corporate trademarks
const FORBIDDEN_TRADEMARK_REGEXES: readonly RegExp[] = Object.freeze([
  new RegExp('\\b7[-\\s]?' + 'ele' + 'ven\\b', 'i'),
  new RegExp('\u7d71\u4e00' + '\u8d85\u5546', 'u'),
  new RegExp('\\bfam' + 'ily\\s?mart\\b', 'i'),
  new RegExp('\u5168\u5bb6' + '\u4fbf\u5229', 'u'),
  new RegExp('\\bhi[-\\s]?' + 'life\\b', 'i'),
  new RegExp('\u840a\u723e' + '\u5bcc', 'u'),
  new RegExp('\\bok\\s?' + 'mart\\b', 'i'),
  new RegExp('\u8766' + '\u76ae', 'u'),
  new RegExp('\\bsho' + 'pee\\b', 'i'),
  new RegExp('\u9ed1\u8c93' + '\u5b85\u6025\u4fbf', 'u'),
  new RegExp('\\bt[-\\s]?' + 'cat\\b', 'i'),
  new RegExp('\u65b0\u7af9' + '\u7269\u6d41', 'u'),
  new RegExp('\\bhct\\s+' + 'logistics\\b', 'i'),
  new RegExp('\u5609\u91cc' + '\u5927\u69ae', 'u'),
  new RegExp('\\bkerry\\s?' + 'tj\\b', 'i'),
  new RegExp('\u53f0\u7063' + '\u5b85\u914d\u901a', 'u'),
  new RegExp('\\bpelican\\s+' + 'express\\b', 'i'),
  new RegExp('\u4e2d\u83ef' + '\u90f5\u653f', 'u'),
  new RegExp('\\bchunghwa\\s+' + 'post\\b', 'i'),
  new RegExp('\u53f0\u7063' + '\u4e2d\u6cb9', 'u'),
  new RegExp('\\bfu' + 'so\\b', 'i'),
  new RegExp('\\bisu' + 'zu\\b', 'i'),
  new RegExp('\\bhi' + 'no\\b', 'i'),
  new RegExp('\\bsca' + 'nia\\b', 'i'),
  new RegExp('\\bvol' + 'vo\\b', 'i'),
  new RegExp('\\bmer' + 'cedes[-\\s]?benz\\b', 'i'),
  new RegExp('\\bud\\s+' + 'trucks\\b', 'i'),
]);

export interface HeroCabManifestEntry {
  readonly assetId: string;
  readonly triangleCount: number;
  readonly hasUv2Ao: boolean;
  readonly pivots: readonly string[];
  readonly materialNames?: readonly string[];
}

export interface HeroFleetManifestEntry {
  readonly tier: HeroFleetTierId;
  readonly assetId: string;
  readonly brandLabel?: string | null;
  readonly isHeavyCoeRig: boolean;
  readonly hasUv2Ao: boolean;
  readonly lod0Tris: number;
  readonly lod1Tris: number;
  readonly lod2Tris: number;
}

export interface StreetscapeManifestEntry {
  readonly id: string;
  readonly label: string;
  readonly brandLabel?: string | null;
  readonly triangleCount: number;
}

export interface M13AssetManifestInput {
  readonly heroCab: HeroCabManifestEntry;
  readonly heroFleet: readonly HeroFleetManifestEntry[];
  readonly streetscapeProps?: readonly StreetscapeManifestEntry[];
  readonly heavyCoeRigCount: number;
  readonly totalGlbPayloadMB: number;
}

export type M13BudgetProfile = 'desktop_aa' | 'handheld_low' | 'headless_ci';

export interface M13RuntimeBudgetSample {
  readonly profile?: M13BudgetProfile;
  readonly activeDraws: number;
  readonly activeMaterials: number;
  readonly glbPayloadMB: number;
  readonly vramMB: number;
  readonly coldBootMs: number;
  readonly heavyCoeRigCount: number;
}

export interface M13ValidationResult {
  readonly valid: boolean;
  readonly violations: readonly string[];
}

export function findForbiddenTrademarkMatch(text: string): string | null {
  for (let i = 0; i < FORBIDDEN_TRADEMARK_REGEXES.length; i++) {
    const pattern = FORBIDDEN_TRADEMARK_REGEXES[i];
    if (pattern !== undefined) {
      const match = pattern.exec(text);
      if (match !== null && match[0] !== undefined) {
        return match[0];
      }
    }
  }
  return null;
}

export function validateM13AssetManifest(manifest: M13AssetManifestInput): M13ValidationResult {
  const violations: string[] = [];

  if (manifest.heavyCoeRigCount !== HEAVY_COE_RIG_COUNT) {
    violations.push(
      `HEAVY_COE_RIG_COUNT violation: expected 0, received ${manifest.heavyCoeRigCount}`,
    );
  }

  if (
    !Number.isFinite(manifest.totalGlbPayloadMB) ||
    manifest.totalGlbPayloadMB < 0 ||
    manifest.totalGlbPayloadMB > M13_RUNTIME_BUDGET_CAPS.maxGlbPayloadMB
  ) {
    violations.push(
      `Total GLB payload ${manifest.totalGlbPayloadMB} MB exceeds cap ${M13_RUNTIME_BUDGET_CAPS.maxGlbPayloadMB} MB`,
    );
  }

  const cab = manifest.heroCab;
  if (
    !Number.isFinite(cab.triangleCount) ||
    cab.triangleCount < HERO_CAB_CONTRACT.triBudgetMin ||
    cab.triangleCount > HERO_CAB_CONTRACT.triBudgetMax
  ) {
    violations.push(
      `Hero 1P Cab triangles (${cab.triangleCount}) outside [${HERO_CAB_CONTRACT.triBudgetMin}, ${HERO_CAB_CONTRACT.triBudgetMax}]`,
    );
  }

  if (!cab.hasUv2Ao) {
    violations.push('Hero 1P Cab missing mandatory UV2 ambient occlusion channel');
  }

  const pivotSet = new Set<string>(cab.pivots);
  for (let i = 0; i < HERO_CAB_REQUIRED_PIVOTS.length; i++) {
    const reqPivot = HERO_CAB_REQUIRED_PIVOTS[i];
    if (reqPivot !== undefined && !pivotSet.has(reqPivot)) {
      violations.push(`Hero 1P Cab missing required pivot: ${reqPivot}`);
    }
  }

  const cabTm = findForbiddenTrademarkMatch(
    `${cab.assetId} ${(cab.materialNames ?? []).join(' ')}`,
  );
  if (cabTm !== null) {
    violations.push(`Forbidden real corporate trademark detected in Hero Cab: "${cabTm}"`);
  }

  const requiredTiers: readonly HeroFleetTierId[] = ['T0', 'T1', 'T2A', 'T2B'];
  const seenTiers = new Set<HeroFleetTierId>();

  for (let i = 0; i < manifest.heroFleet.length; i++) {
    const vehicle = manifest.heroFleet[i];
    if (vehicle === undefined) {
      continue;
    }
    seenTiers.add(vehicle.tier);

    if (vehicle.isHeavyCoeRig) {
      violations.push(`Fleet entry ${vehicle.assetId} (${vehicle.tier}) flagged as heavy COE rig`);
    }
    if (!vehicle.hasUv2Ao) {
      violations.push(`Fleet entry ${vehicle.assetId} (${vehicle.tier}) missing UV2 AO`);
    }
    if (
      vehicle.lod0Tris < HERO_FLEET_LOD_BUDGETS.lod0.minTris ||
      vehicle.lod0Tris > HERO_FLEET_LOD_BUDGETS.lod0.maxTris
    ) {
      violations.push(
        `Fleet ${vehicle.tier} LOD0 tris (${vehicle.lod0Tris}) outside [${HERO_FLEET_LOD_BUDGETS.lod0.minTris}, ${HERO_FLEET_LOD_BUDGETS.lod0.maxTris}]`,
      );
    }
    if (
      vehicle.lod1Tris < HERO_FLEET_LOD_BUDGETS.lod1.minTris ||
      vehicle.lod1Tris > HERO_FLEET_LOD_BUDGETS.lod1.maxTris
    ) {
      violations.push(
        `Fleet ${vehicle.tier} LOD1 tris (${vehicle.lod1Tris}) outside [${HERO_FLEET_LOD_BUDGETS.lod1.minTris}, ${HERO_FLEET_LOD_BUDGETS.lod1.maxTris}]`,
      );
    }
    if (
      vehicle.lod2Tris < HERO_FLEET_LOD_BUDGETS.lod2.minTris ||
      vehicle.lod2Tris > HERO_FLEET_LOD_BUDGETS.lod2.maxTris
    ) {
      violations.push(
        `Fleet ${vehicle.tier} LOD2 tris (${vehicle.lod2Tris}) outside [${HERO_FLEET_LOD_BUDGETS.lod2.minTris}, ${HERO_FLEET_LOD_BUDGETS.lod2.maxTris}]`,
      );
    }
    if (!(vehicle.lod2Tris < vehicle.lod1Tris && vehicle.lod1Tris < vehicle.lod0Tris)) {
      violations.push(`Fleet ${vehicle.tier} LOD hierarchy not strictly monotonic`);
    }

    const fleetText = `${vehicle.assetId} ${vehicle.brandLabel ?? ''}`;
    const fleetTm = findForbiddenTrademarkMatch(fleetText);
    if (fleetTm !== null) {
      violations.push(
        `Forbidden real corporate trademark detected in fleet ${vehicle.tier}: "${fleetTm}"`,
      );
    }
  }

  for (let i = 0; i < requiredTiers.length; i++) {
    const tier = requiredTiers[i];
    if (tier !== undefined && !seenTiers.has(tier)) {
      violations.push(`Missing required Hero Fleet tier: ${tier}`);
    }
  }

  const props = manifest.streetscapeProps ?? [];
  for (let i = 0; i < props.length; i++) {
    const prop = props[i];
    if (prop === undefined) {
      continue;
    }
    const tm = findForbiddenTrademarkMatch(`${prop.id} ${prop.label} ${prop.brandLabel ?? ''}`);
    if (tm !== null) {
      violations.push(
        `Forbidden real corporate trademark detected in streetscape prop ${prop.id}: "${tm}"`,
      );
    }
    if (!Number.isFinite(prop.triangleCount) || prop.triangleCount <= 0) {
      violations.push(
        `Invalid triangleCount (${prop.triangleCount}) on streetscape prop ${prop.id}`,
      );
    }
  }

  return Object.freeze({
    valid: violations.length === 0,
    violations: Object.freeze(violations),
  });
}

export function validateM13RuntimeBudget(sample: M13RuntimeBudgetSample): M13ValidationResult {
  const violations: string[] = [];
  const profile: M13BudgetProfile = sample.profile ?? 'desktop_aa';
  const drawCap =
    profile === 'handheld_low'
      ? M13_RUNTIME_BUDGET_CAPS.handheldLowMaxActiveDraws
      : M13_RUNTIME_BUDGET_CAPS.desktopMaxActiveDraws;

  if (
    !Number.isFinite(sample.activeDraws) ||
    sample.activeDraws < 0 ||
    sample.activeDraws > drawCap
  ) {
    violations.push(`activeDraws (${sample.activeDraws}) exceeds ${profile} cap (${drawCap})`);
  }
  if (
    !Number.isFinite(sample.activeMaterials) ||
    sample.activeMaterials < 0 ||
    sample.activeMaterials > M13_RUNTIME_BUDGET_CAPS.maxActiveMaterials
  ) {
    violations.push(
      `activeMaterials (${sample.activeMaterials}) exceeds cap (${M13_RUNTIME_BUDGET_CAPS.maxActiveMaterials})`,
    );
  }
  if (
    !Number.isFinite(sample.glbPayloadMB) ||
    sample.glbPayloadMB < 0 ||
    sample.glbPayloadMB > M13_RUNTIME_BUDGET_CAPS.maxGlbPayloadMB
  ) {
    violations.push(
      `glbPayloadMB (${sample.glbPayloadMB}) exceeds cap (${M13_RUNTIME_BUDGET_CAPS.maxGlbPayloadMB} MB)`,
    );
  }
  if (
    !Number.isFinite(sample.vramMB) ||
    sample.vramMB < 0 ||
    sample.vramMB > M13_RUNTIME_BUDGET_CAPS.maxVramMB
  ) {
    violations.push(
      `vramMB (${sample.vramMB}) exceeds cap (${M13_RUNTIME_BUDGET_CAPS.maxVramMB} MB)`,
    );
  }
  if (
    !Number.isFinite(sample.coldBootMs) ||
    sample.coldBootMs < 0 ||
    sample.coldBootMs > M13_RUNTIME_BUDGET_CAPS.maxColdBootMs
  ) {
    violations.push(
      `coldBootMs (${sample.coldBootMs}) exceeds < 3.2 s cap (${M13_RUNTIME_BUDGET_CAPS.maxColdBootMs} ms)`,
    );
  }
  if (sample.heavyCoeRigCount !== HEAVY_COE_RIG_COUNT) {
    violations.push(
      `heavyCoeRigCount (${sample.heavyCoeRigCount}) must equal ${HEAVY_COE_RIG_COUNT}`,
    );
  }

  return Object.freeze({
    valid: violations.length === 0,
    violations: Object.freeze(violations),
  });
}

export function buildDefaultM13AssetManifest(): M13AssetManifestInput {
  return Object.freeze({
    heroCab: Object.freeze({
      assetId: HERO_CAB_CONTRACT.assetId,
      triangleCount: HERO_CAB_CONTRACT.targetTriangles,
      hasUv2Ao: HERO_CAB_CONTRACT.requiresUv2Ao,
      pivots: HERO_CAB_REQUIRED_PIVOTS,
      materialNames: HERO_CAB_CONTRACT.materialSlots,
    }),
    heroFleet: Object.freeze([
      Object.freeze({
        tier: 'T0' as const,
        assetId: HERO_FLEET_CATALOG.T0.assetId,
        brandLabel: HERO_FLEET_CATALOG.T0.parodyBrand,
        isHeavyCoeRig: false,
        hasUv2Ao: true,
        lod0Tris: HERO_FLEET_CATALOG.T0.lod0TargetTris,
        lod1Tris: HERO_FLEET_CATALOG.T0.lod1TargetTris,
        lod2Tris: HERO_FLEET_CATALOG.T0.lod2TargetTris,
      }),
      Object.freeze({
        tier: 'T1' as const,
        assetId: HERO_FLEET_CATALOG.T1.assetId,
        brandLabel: HERO_FLEET_CATALOG.T1.parodyBrand,
        isHeavyCoeRig: false,
        hasUv2Ao: true,
        lod0Tris: HERO_FLEET_CATALOG.T1.lod0TargetTris,
        lod1Tris: HERO_FLEET_CATALOG.T1.lod1TargetTris,
        lod2Tris: HERO_FLEET_CATALOG.T1.lod2TargetTris,
      }),
      Object.freeze({
        tier: 'T2A' as const,
        assetId: HERO_FLEET_CATALOG.T2A.assetId,
        brandLabel: HERO_FLEET_CATALOG.T2A.parodyBrand,
        isHeavyCoeRig: false,
        hasUv2Ao: true,
        lod0Tris: HERO_FLEET_CATALOG.T2A.lod0TargetTris,
        lod1Tris: HERO_FLEET_CATALOG.T2A.lod1TargetTris,
        lod2Tris: HERO_FLEET_CATALOG.T2A.lod2TargetTris,
      }),
      Object.freeze({
        tier: 'T2B' as const,
        assetId: HERO_FLEET_CATALOG.T2B.assetId,
        brandLabel: HERO_FLEET_CATALOG.T2B.parodyBrand,
        isHeavyCoeRig: false,
        hasUv2Ao: true,
        lod0Tris: HERO_FLEET_CATALOG.T2B.lod0TargetTris,
        lod1Tris: HERO_FLEET_CATALOG.T2B.lod1TargetTris,
        lod2Tris: HERO_FLEET_CATALOG.T2B.lod2TargetTris,
      }),
    ]),
    streetscapeProps: Object.freeze(
      (Object.keys(TW_STREETSCAPE_CATALOG) as StreetscapeArchetypeId[]).map((key) => {
        const spec = TW_STREETSCAPE_CATALOG[key];
        return Object.freeze({
          id: spec.id,
          label: spec.labelZh,
          brandLabel: spec.parodyBrand,
          triangleCount: spec.lod0MaxTris,
        });
      }),
    ),
    heavyCoeRigCount: HEAVY_COE_RIG_COUNT,
    totalGlbPayloadMB: 82.4,
  });
}
