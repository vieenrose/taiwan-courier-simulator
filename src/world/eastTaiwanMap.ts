import {
  RoadGraph,
  type RoadNode,
  type RoadEdgeInput,
  type DepotPlacement,
  type RoadRouteCode,
} from "./roadGraph";
import type { Vec3 } from "../engine/coords";

export interface TownZoneDef {
  readonly id: string;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly x: number;
  readonly z: number;
  readonly radiusM: number;
  readonly edgeId: string;
  readonly edgeS: number;
  readonly density: number;
}

export interface FuelStationPlacement {
  readonly id: string;
  readonly labelZh: string;
  readonly edgeId: string;
  readonly edgeS: number;
  readonly sideSign: 1 | -1;
  readonly offsetM: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly outward: Vec3;
  readonly radiusM: number;
}

export interface SpeedCameraPlacement {
  readonly id: string;
  readonly labelZh: string;
  readonly edgeId: string;
  readonly edgeS: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly limitKmh: number;
  readonly radiusM: number;
}

export interface LandmarkDef {
  readonly id: string;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly kind: "sanxiantai" | "donghe_bridge" | "yuchang_tunnel" | "xiuguluan_bridge" | "rice_valley" | "coastal_terrace";
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface EastTaiwanMapData {
  readonly graph: RoadGraph;
  readonly depots: readonly DepotPlacement[];
  readonly fuelStations: readonly FuelStationPlacement[];
  readonly speedCameras: readonly SpeedCameraPlacement[];
  readonly towns: readonly TownZoneDef[];
  readonly landmarks: readonly LandmarkDef[];
  /** Analytical baseline coastline X(z) immediately east (+X) of 台11線. */
  readonly coastXAtZ: (z: number) => number;
  /** Tunnel portal aperture boxes used for clean heightfield cutout & clearance verification. */
  readonly tunnelPortals: readonly {
    readonly id: string;
    readonly edgeId: string;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly dirX: number;
    readonly dirZ: number;
    readonly halfWidth: number;
    readonly cutoutDepth: number;
    readonly height: number;
  }[];
}

const NODE_INPUTS: Omit<RoadNode, "elevation" | "junctionRadius">[] = [
  // ---- East Corridor: 台11線 東海岸公路 (North -> South, X ≈ +960..+1450) ----
  { id: "n_hualien_port", nameZh: "花蓮港", nameEn: "Hualien Port", position: { x: 1020, y: 12, z: 4220 }, kind: "junction_y" },
  { id: "n_yanliao", nameZh: "鹽寮・磯崎", nameEn: "Yanliao / Jiqi", position: { x: 1290, y: 20, z: 2880 }, kind: "town" },
  { id: "n_fengbin", nameZh: "豐濱路口", nameEn: "Fengbin Jct", position: { x: 1260, y: 14, z: 1650 }, kind: "junction_t" },
  { id: "n_shitiping", nameZh: "石梯坪", nameEn: "Shitiping", position: { x: 1410, y: 16, z: 380 }, kind: "town" },
  { id: "n_changbin", nameZh: "長濱路口", nameEn: "Changbin Jct", position: { x: 1200, y: 14, z: -900 }, kind: "junction_t" },
  { id: "n_chenggong", nameZh: "成功漁港", nameEn: "Chenggong Harbour", position: { x: 1410, y: 12, z: -2060 }, kind: "town" },
  { id: "n_donghe_n", nameZh: "東河橋北", nameEn: "Donghe Bridge N", position: { x: 1240, y: 18, z: -2800 }, kind: "bridge_abutment" },
  { id: "n_donghe_s", nameZh: "東河橋南", nameEn: "Donghe Bridge S", position: { x: 1200, y: 18, z: -3060 }, kind: "bridge_abutment" },
  { id: "n_dulan", nameZh: "都蘭", nameEn: "Dulan", position: { x: 1130, y: 15, z: -3580 }, kind: "town" },
  { id: "n_fugang", nameZh: "富岡・臺東", nameEn: "Fugang / Taitung", position: { x: 960, y: 12, z: -4180 }, kind: "junction_y" },

  // ---- West Corridor: 台9線 花東縱谷公路 (North -> South, X ≈ -2080..-1720) ----
  { id: "n_jian", nameZh: "吉安・花蓮北", nameEn: "Ji'an / Hualien N", position: { x: -1880, y: 18, z: 4140 }, kind: "junction_y" },
  { id: "n_fenglin", nameZh: "鳳林", nameEn: "Fenglin", position: { x: -1980, y: 22, z: 2920 }, kind: "town" },
  { id: "n_guangfu", nameZh: "光復路口", nameEn: "Guangfu Jct", position: { x: -2020, y: 22, z: 1580 }, kind: "junction_t" },
  { id: "n_ruisui_n", nameZh: "秀姑巒溪橋北", nameEn: "Xiuguluan Bridge N", position: { x: -2040, y: 26, z: 440 }, kind: "bridge_abutment" },
  { id: "n_ruisui_s", nameZh: "秀姑巒溪橋南", nameEn: "Xiuguluan Bridge S", position: { x: -2050, y: 26, z: 200 }, kind: "bridge_abutment" },
  { id: "n_yuli", nameZh: "玉里路口", nameEn: "Yuli Jct", position: { x: -2060, y: 24, z: -1020 }, kind: "junction_t" },
  { id: "n_chishang", nameZh: "池上", nameEn: "Chishang", position: { x: -1920, y: 22, z: -2520 }, kind: "town" },
  { id: "n_guanshan", nameZh: "關山", nameEn: "Guanshan", position: { x: -1830, y: 19, z: -3420 }, kind: "town" },
  { id: "n_taitung_v", nameZh: "臺東縱谷口", nameEn: "Taitung Valley Jct", position: { x: -1720, y: 14, z: -4200 }, kind: "junction_y" },

  // ---- Cross-Corridor 1: 台11甲 光豐公路 Summit ----
  { id: "n_guangfeng_pass", nameZh: "光豐公路制高點", nameEn: "Guangfeng Pass", position: { x: -380, y: 118, z: 1760 }, kind: "town" },

  // ---- Cross-Corridor 2: 台30線 玉長公路 + 玉長隧道 Portals ----
  { id: "n_yuchang_w", nameZh: "玉長隧道西口", nameEn: "Yuchang Tunnel W", position: { x: -540, y: 90, z: -960 }, kind: "tunnel_portal" },
  { id: "n_yuchang_e", nameZh: "玉長隧道東口", nameEn: "Yuchang Tunnel E", position: { x: 80, y: 86, z: -960 }, kind: "tunnel_portal" },
];

const EDGE_INPUTS: RoadEdgeInput[] = [
  // =========================================================================
  // EAST CORRIDOR: 台11線 東海岸公路 (North -> South, Pacific Ocean on +X LEFT)
  // =========================================================================
  {
    id: "e_ta11_hualien_yanliao",
    nameZh: "台11線 花蓮港—鹽寮",
    routeCode: "台11線",
    fromNode: "n_hualien_port",
    toNode: "n_yanliao",
    startTangent: { x: 0.14, z: -0.99 },
    endTangent: { x: 0.08, z: -0.997 },
    waypoints: [
      { x: 1055, y: 12, z: 3980 }, // flat Hualien depot stretch
      { x: 1088, y: 12, z: 3820 },
      { x: 1155, y: 17, z: 3500 },
      { x: 1255, y: 24, z: 3200 }, // scenic coastal headland rise
    ],
    speedLimitKmh: 70,
    style: "coastal",
  },
  {
    id: "e_ta11_yanliao_fengbin",
    nameZh: "台11線 鹽寮—豐濱",
    routeCode: "台11線",
    fromNode: "n_yanliao",
    toNode: "n_fengbin",
    startTangent: { x: 0.08, z: -0.997 },
    endTangent: { x: 0, z: -1 },
    waypoints: [
      { x: 1340, y: 26, z: 2560 }, // Jiqi bluff vista
      { x: 1315, y: 21, z: 2220 },
      { x: 1275, y: 14, z: 1920 }, // flat Fengbin approach
      { x: 1262, y: 14, z: 1770 },
    ],
    speedLimitKmh: 80,
    style: "coastal",
  },
  {
    id: "e_ta11_fengbin_shitiping",
    nameZh: "台11線 豐濱—石梯坪",
    routeCode: "台11線",
    fromNode: "n_fengbin",
    toNode: "n_shitiping",
    startTangent: { x: 0, z: -1 },
    endTangent: { x: 0.04, z: -0.999 },
    waypoints: [
      { x: 1264, y: 14, z: 1470 }, // flat Fengbin depot terrace
      { x: 1276, y: 14, z: 1320 },
      { x: 1355, y: 19, z: 980 },
      { x: 1430, y: 20, z: 680 },
    ],
    speedLimitKmh: 70,
    style: "coastal",
  },
  {
    id: "e_ta11_shitiping_changbin",
    nameZh: "台11線 石梯坪—長濱",
    routeCode: "台11線",
    fromNode: "n_shitiping",
    toNode: "n_changbin",
    startTangent: { x: 0.04, z: -0.999 },
    endTangent: { x: 0, z: -1 },
    waypoints: [
      { x: 1390, y: 18, z: 60 },
      { x: 1320, y: 22, z: -260 },
      { x: 1235, y: 17, z: -580 },
      { x: 1204, y: 14, z: -780 },
    ],
    speedLimitKmh: 80,
    style: "coastal",
  },
  {
    id: "e_ta11_changbin_chenggong",
    nameZh: "台11線 長濱—成功漁港",
    routeCode: "台11線",
    fromNode: "n_changbin",
    toNode: "n_chenggong",
    startTangent: { x: 0, z: -1 },
    endTangent: { x: -0.05, z: -0.999 },
    waypoints: [
      { x: 1218, y: 14, z: -1150 },
      { x: 1310, y: 17, z: -1460 },
      { x: 1415, y: 14, z: -1760 },
      { x: 1416, y: 12, z: -1930 }, // flat Chenggong approach
    ],
    speedLimitKmh: 70,
    style: "coastal",
  },
  {
    id: "e_ta11_chenggong_donghe",
    nameZh: "台11線 成功—東河橋",
    routeCode: "台11線",
    fromNode: "n_chenggong",
    toNode: "n_donghe_n",
    startTangent: { x: -0.05, z: -0.999 },
    endTangent: { x: -0.15, z: -0.988 },
    waypoints: [
      { x: 1405, y: 12, z: -2220 }, // flat Chenggong depot stretch
      { x: 1378, y: 12, z: -2370 },
      { x: 1315, y: 15, z: -2590 },
    ],
    speedLimitKmh: 50,
    style: "town",
  },
  {
    id: "e_ta11_donghe_bridge",
    nameZh: "台11線 東河橋",
    routeCode: "台11線",
    fromNode: "n_donghe_n",
    toNode: "n_donghe_s",
    startTangent: { x: -0.15, z: -0.988 },
    endTangent: { x: -0.15, z: -0.988 },
    waypoints: [
      { x: 1220, y: 20.5, z: -2930 }, // gentle bridge arch crown over river mouth
    ],
    speedLimitKmh: 60,
    style: "bridge",
    doubleYellow: true,
  },
  {
    id: "e_ta11_donghe_dulan",
    nameZh: "台11線 東河橋—都蘭",
    routeCode: "台11線",
    fromNode: "n_donghe_s",
    toNode: "n_dulan",
    startTangent: { x: -0.15, z: -0.988 },
    endTangent: { x: -0.14, z: -0.99 },
    waypoints: [
      { x: 1170, y: 16, z: -3310 },
    ],
    speedLimitKmh: 70,
    style: "coastal",
  },
  {
    id: "e_ta11_dulan_fugang",
    nameZh: "台11線 都蘭—富岡臺東",
    routeCode: "台11線",
    fromNode: "n_dulan",
    toNode: "n_fugang",
    startTangent: { x: -0.14, z: -0.99 },
    endTangent: { x: -0.35, z: -0.936 },
    waypoints: [
      { x: 1090, y: 13, z: -3780 },
      { x: 1042, y: 12, z: -3920 }, // flat Fugang depot stretch
      { x: 1005, y: 12, z: -4040 },
    ],
    speedLimitKmh: 50,
    style: "town",
  },

  // =========================================================================
  // WEST CORRIDOR: 台9線 花東縱谷公路 (North -> South, X ≈ -2060..-1720)
  // =========================================================================
  {
    id: "e_ta9_jian_fenglin",
    nameZh: "台9線 吉安—鳳林",
    routeCode: "台9線",
    fromNode: "n_jian",
    toNode: "n_fenglin",
    startTangent: { x: -0.06, z: -0.998 },
    endTangent: { x: -0.04, z: -0.999 },
    waypoints: [
      { x: -1910, y: 19, z: 3740 },
      { x: -1955, y: 21, z: 3340 },
      { x: -1974, y: 22, z: 3090 },
    ],
    speedLimitKmh: 80,
    style: "valley",
  },
  {
    id: "e_ta9_fenglin_guangfu",
    nameZh: "台9線 鳳林—光復",
    routeCode: "台9線",
    fromNode: "n_fenglin",
    toNode: "n_guangfu",
    startTangent: { x: -0.04, z: -0.999 },
    endTangent: { x: 0, z: -1 },
    waypoints: [
      { x: -1986, y: 22, z: 2740 }, // flat Fenglin depot stretch
      { x: -1992, y: 22, z: 2560 },
      { x: -2018, y: 23, z: 2140 },
      { x: -2022, y: 22, z: 1780 },
    ],
    speedLimitKmh: 70,
    style: "valley",
  },
  {
    id: "e_ta9_guangfu_ruisui",
    nameZh: "台9線 光復—瑞穗",
    routeCode: "台9線",
    fromNode: "n_guangfu",
    toNode: "n_ruisui_n",
    startTangent: { x: 0, z: -1 },
    endTangent: { x: -0.04, z: -0.999 },
    waypoints: [
      { x: -2020, y: 22, z: 1380 }, // flat Guangfu depot stretch
      { x: -2022, y: 22, z: 1200 },
      { x: -2032, y: 24, z: 820 },
    ],
    speedLimitKmh: 70,
    style: "valley",
  },
  {
    id: "e_ta9_xiuguluan_bridge",
    nameZh: "台9線 秀姑巒溪橋",
    routeCode: "台9線",
    fromNode: "n_ruisui_n",
    toNode: "n_ruisui_s",
    startTangent: { x: -0.04, z: -0.999 },
    endTangent: { x: -0.04, z: -0.999 },
    waypoints: [
      { x: -2045, y: 28, z: 320 }, // gentle bridge arch over Xiuguluan river
    ],
    speedLimitKmh: 60,
    style: "bridge",
    doubleYellow: true,
  },
  {
    id: "e_ta9_ruisui_yuli",
    nameZh: "台9線 瑞穗—玉里",
    routeCode: "台9線",
    fromNode: "n_ruisui_s",
    toNode: "n_yuli",
    startTangent: { x: -0.04, z: -0.999 },
    endTangent: { x: 0, z: -1 },
    waypoints: [
      { x: -2065, y: 25, z: -180 },
      { x: -2072, y: 24, z: -560 },
      { x: -2062, y: 24, z: -860 },
    ],
    speedLimitKmh: 80,
    style: "valley",
  },
  {
    id: "e_ta9_yuli_chishang",
    nameZh: "台9線 玉里—池上",
    routeCode: "台9線",
    fromNode: "n_yuli",
    toNode: "n_chishang",
    startTangent: { x: 0, z: -1 },
    endTangent: { x: 0.08, z: -0.997 },
    waypoints: [
      { x: -2060, y: 24, z: -1240 }, // flat Yuli depot stretch
      { x: -2056, y: 24, z: -1420 },
      { x: -2010, y: 23, z: -1840 },
      { x: -1955, y: 22, z: -2220 },
    ],
    speedLimitKmh: 80,
    style: "valley",
  },
  {
    id: "e_ta9_chishang_guanshan",
    nameZh: "台9線 池上—關山",
    routeCode: "台9線",
    fromNode: "n_chishang",
    toNode: "n_guanshan",
    startTangent: { x: 0.08, z: -0.997 },
    endTangent: { x: 0.1, z: -0.995 },
    waypoints: [
      { x: -1908, y: 22, z: -2700 }, // flat Chishang rice-paddy depot stretch
      { x: -1894, y: 22, z: -2860 },
      { x: -1862, y: 20, z: -3140 },
    ],
    speedLimitKmh: 70,
    style: "town",
  },
  {
    id: "e_ta9_guanshan_taitung",
    nameZh: "台9線 關山—臺東",
    routeCode: "台9線",
    fromNode: "n_guanshan",
    toNode: "n_taitung_v",
    startTangent: { x: 0.1, z: -0.995 },
    endTangent: { x: 0.25, z: -0.968 },
    waypoints: [
      { x: -1795, y: 17, z: -3780 },
      { x: -1755, y: 15, z: -4020 },
    ],
    speedLimitKmh: 80,
    style: "valley",
  },

  // =========================================================================
  // NORTH & SOUTH CORRIDOR CONNECTORS (花蓮聯絡道 & 臺東聯絡道)
  // =========================================================================
  {
    id: "e_conn_north_hualien",
    nameZh: "花蓮北聯絡道",
    routeCode: "connector",
    fromNode: "n_jian",
    toNode: "n_hualien_port",
    startTangent: { x: 0.99, z: 0.12 },
    endTangent: { x: 0.99, z: -0.1 },
    waypoints: [
      { x: -1200, y: 18, z: 4290 },
      { x: -420, y: 20, z: 4380 },
      { x: 340, y: 15, z: 4330 },
    ],
    speedLimitKmh: 70,
    style: "town",
  },
  {
    id: "e_conn_south_taitung",
    nameZh: "臺東南聯絡道",
    routeCode: "connector",
    fromNode: "n_taitung_v",
    toNode: "n_fugang",
    startTangent: { x: 0.99, z: -0.08 },
    endTangent: { x: 0.99, z: 0.1 },
    waypoints: [
      { x: -1060, y: 14, z: -4310 },
      { x: -340, y: 15, z: -4360 },
      { x: 360, y: 13, z: -4290 },
    ],
    speedLimitKmh: 70,
    style: "town",
  },

  // =========================================================================
  // CROSS-CORRIDOR 1: 台11甲 光豐公路 (光復 <-> 豐濱, ~118m Mountain Pass)
  // =========================================================================
  {
    id: "e_ta11a_west_climb",
    nameZh: "台11甲 光豐公路西段",
    routeCode: "台11甲",
    fromNode: "n_guangfu",
    toNode: "n_guangfeng_pass",
    startTangent: { x: 1, z: 0 },
    endTangent: { x: 0.98, z: -0.15 },
    waypoints: [
      { x: -1820, y: 26, z: 1595 },
      { x: -1540, y: 42, z: 1715 },
      { x: -1280, y: 60, z: 1530 }, // scenic mountain bend
      { x: -960, y: 81, z: 1775 },
      { x: -670, y: 102, z: 1640 },
    ],
    speedLimitKmh: 60,
    style: "mountain_pass",
    doubleYellow: true,
  },
  {
    id: "e_ta11a_east_descent",
    nameZh: "台11甲 光豐公路東段",
    routeCode: "台11甲",
    fromNode: "n_guangfeng_pass",
    toNode: "n_fengbin",
    startTangent: { x: 0.98, z: -0.15 },
    endTangent: { x: 1, z: 0 },
    waypoints: [
      { x: -80, y: 106, z: 1630 },
      { x: 210, y: 84, z: 1845 }, // sweeping switchback overlooking ocean
      { x: 520, y: 61, z: 1585 },
      { x: 840, y: 38, z: 1765 },
      { x: 1070, y: 20, z: 1655 },
    ],
    speedLimitKmh: 60,
    style: "mountain_pass",
    doubleYellow: true,
  },

  // =========================================================================
  // CROSS-CORRIDOR 2: 台30線 玉長公路 + 玉長隧道 (玉里 <-> 長濱)
  // =========================================================================
  {
    id: "e_ta30_west_climb",
    nameZh: "台30線 玉長公路西段",
    routeCode: "台30線",
    fromNode: "n_yuli",
    toNode: "n_yuchang_w",
    startTangent: { x: 1, z: 0 },
    endTangent: { x: 1, z: 0 },
    waypoints: [
      { x: -1840, y: 27, z: -1020 },
      { x: -1560, y: 42, z: -910 },
      { x: -1240, y: 58, z: -1095 },
      { x: -920, y: 76, z: -945 },
      { x: -700, y: 87, z: -960 }, // clean straight alignment into West Portal
    ],
    speedLimitKmh: 60,
    style: "mountain_pass",
    doubleYellow: true,
  },
  {
    id: "e_ta30_yuchang_tunnel",
    nameZh: "台30線 玉長隧道",
    routeCode: "台30線",
    fromNode: "n_yuchang_w",
    toNode: "n_yuchang_e",
    startTangent: { x: 1, z: 0 },
    endTangent: { x: 1, z: 0 },
    waypoints: [
      { x: -340, y: 92, z: -960 },
      { x: -140, y: 91, z: -960 },
    ],
    speedLimitKmh: 60,
    style: "tunnel",
    doubleYellow: true,
  },
  {
    id: "e_ta30_east_descent",
    nameZh: "台30線 玉長公路東段",
    routeCode: "台30線",
    fromNode: "n_yuchang_e",
    toNode: "n_changbin",
    startTangent: { x: 1, z: 0 },
    endTangent: { x: 1, z: 0 },
    waypoints: [
      { x: 240, y: 78, z: -960 }, // clean straight exit from East Portal
      { x: 470, y: 62, z: -1115 }, // sweeping ocean-vista hairpin
      { x: 740, y: 42, z: -855 },
      { x: 990, y: 21, z: -910 },
    ],
    speedLimitKmh: 60,
    style: "mountain_pass",
    doubleYellow: true,
  },
];

interface DepotSpec {
  id: string;
  nameZh: string;
  nameEn: string;
  nodeId: string;
  edgeId: string;
  edgeS: number;
  /** +1 = edge left, -1 = edge right (on N->S edges, -1 = West/inland, driver's RIGHT heading south). */
  sideSign: 1 | -1;
  corridor: RoadRouteCode;
}

const DEPOT_SPECS: DepotSpec[] = [
  // East Corridor (台11線) — 4 depots (keeping exact Phase-0 IDs hualien, fengbin, chenggong, taitung!)
  { id: "hualien", nameZh: "花蓮港", nameEn: "Hualien Port", nodeId: "n_hualien_port", edgeId: "e_ta11_hualien_yanliao", edgeS: 260, sideSign: -1, corridor: "台11線" },
  { id: "fengbin", nameZh: "豐濱", nameEn: "Fengbin", nodeId: "n_fengbin", edgeId: "e_ta11_fengbin_shitiping", edgeS: 200, sideSign: -1, corridor: "台11線" },
  { id: "chenggong", nameZh: "成功漁港", nameEn: "Chenggong Harbour", nodeId: "n_chenggong", edgeId: "e_ta11_chenggong_donghe", edgeS: 210, sideSign: -1, corridor: "台11線" },
  { id: "taitung", nameZh: "富岡・臺東", nameEn: "Fugang / Taitung", nodeId: "n_fugang", edgeId: "e_ta11_dulan_fugang", edgeS: 360, sideSign: -1, corridor: "台11線" },
  // West Corridor (台9線) — 4 Rift Valley depots
  { id: "fenglin", nameZh: "鳳林", nameEn: "Fenglin", nodeId: "n_fenglin", edgeId: "e_ta9_fenglin_guangfu", edgeS: 220, sideSign: -1, corridor: "台9線" },
  { id: "guangfu", nameZh: "光復", nameEn: "Guangfu", nodeId: "n_guangfu", edgeId: "e_ta9_guangfu_ruisui", edgeS: 240, sideSign: -1, corridor: "台9線" },
  { id: "yuli", nameZh: "玉里", nameEn: "Yuli", nodeId: "n_yuli", edgeId: "e_ta9_yuli_chishang", edgeS: 260, sideSign: -1, corridor: "台9線" },
  { id: "chishang", nameZh: "池上", nameEn: "Chishang", nodeId: "n_chishang", edgeId: "e_ta9_chishang_guanshan", edgeS: 220, sideSign: -1, corridor: "台9線" },
];

let cachedMap: EastTaiwanMapData | null = null;

/**
 * Build (or return cached singleton of) the complete ~33 km East Taiwan road network:
 *  - 台11線 Pacific Coast + 台9線 Rift Valley + North/South Connectors
 *  - 台11甲 光豐公路 mountain pass (118 m) + 台30線 玉長公路 & 620 m 玉長隧道
 *  - 8 graded depots, 4 roadside fuel stations, speed cameras, towns & landmarks
 */
export function getEastTaiwanMap(): EastTaiwanMapData {
  if (cachedMap) return cachedMap;

  const graph = new RoadGraph(NODE_INPUTS, EDGE_INPUTS);

  // Precompute dense coastal highway X(z) lookup so the Pacific shoreline ALWAYS hugs 台11線 organically
  const coastalEdges = graph.edges.filter((e) => e.routeCode === "台11線");
  const coastTable: { z: number; x: number }[] = [];
  for (const e of coastalEdges) {
    for (const s of e.samples) {
      coastTable.push({ z: s.z, x: s.x });
    }
  }
  coastTable.sort((a, b) => a.z - b.z);

  const coastXAtZ = (z: number): number => {
    // Base X from 台11線 sorted by Z
    let baseX: number;
    if (z <= coastTable[0].z) {
      baseX = coastTable[0].x - (coastTable[0].z - z) * 0.12;
    } else if (z >= coastTable[coastTable.length - 1].z) {
      baseX = coastTable[coastTable.length - 1].x - (z - coastTable[coastTable.length - 1].z) * 0.08;
    } else {
      let lo = 0;
      let hi = coastTable.length - 1;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1;
        if (coastTable[mid].z <= z) lo = mid;
        else hi = mid;
      }
      const a = coastTable[lo], b = coastTable[hi];
      const frac = b.z > a.z ? (z - a.z) / (b.z - a.z) : 0;
      baseX = a.x + (b.x - a.x) * frac;
    }
    // Natural rocky headlands & coves 52..108 m east (+X) of 台11線
    const coveWave =
      Math.sin(z * 0.0021) * 18 +
      Math.cos(z * 0.0053 + 0.7) * 11 +
      Math.sin(z * 0.0115) * 6;
    // Deep river-mouth inlet right underneath 東河橋 (z ≈ -2930)
    const dongheDist = Math.abs(z - -2930);
    const dongheInlet = dongheDist < 145 ? -190 * Math.pow(Math.cos((dongheDist / 145) * (Math.PI * 0.5)), 2) : 0;
    return baseX + 74 + coveWave + dongheInlet;
  };

  // Build 8 depot placements strictly outside the highway shoulder
  const depots: DepotPlacement[] = DEPOT_SPECS.map((spec) => {
    const edge = graph.getEdge(spec.edgeId)!;
    const samp = graph.sampleEdgeAtS(edge, spec.edgeS);
    const outX = spec.sideSign === 1 ? samp.lx : samp.rx;
    const outZ = spec.sideSign === 1 ? samp.lz : samp.rz;
    const offsetM = 23.5; // well outside asphaltHalfWidth (4.8..5.6m) + shoulder (1.8m)
    return {
      id: spec.id,
      nameZh: spec.nameZh,
      nameEn: spec.nameEn,
      nodeId: spec.nodeId,
      edgeId: spec.edgeId,
      edgeS: spec.edgeS,
      sideSign: spec.sideSign,
      offsetM,
      padWidthM: 60,
      padDepthM: 42,
      elevation: samp.y,
      roadPoint: { x: samp.x, y: samp.y, z: samp.z },
      tangent: { x: samp.tx, y: 0, z: samp.tz },
      outward: { x: outX, y: 0, z: outZ },
      zoneCenter: {
        x: samp.x + outX * offsetM,
        y: samp.y,
        z: samp.z + outZ * offsetM,
      },
      yaw: samp.yaw,
      corridor: spec.corridor,
    };
  });

  // 4 distributed roadside fuel stations (keeping 'fuel-roadside' ID for headless QA compatibility)
  const fuelSpecs: { id: string; labelZh: string; edgeId: string; edgeS: number; sideSign: 1 | -1 }[] = [
    { id: "fuel-roadside", labelZh: "台11線 鹽寮加油站", edgeId: "e_ta11_yanliao_fengbin", edgeS: 540, sideSign: -1 },
    { id: "fuel-coast-south", labelZh: "台11線 長濱加油站", edgeId: "e_ta11_changbin_chenggong", edgeS: 520, sideSign: -1 },
    { id: "fuel-valley-north", labelZh: "台9線 鳳林加油站", edgeId: "e_ta9_jian_fenglin", edgeS: 620, sideSign: -1 },
    { id: "fuel-valley-south", labelZh: "台9線 玉里加油站", edgeId: "e_ta9_yuli_chishang", edgeS: 840, sideSign: -1 },
  ];

  const fuelStations: FuelStationPlacement[] = fuelSpecs.map((fs) => {
    const edge = graph.getEdge(fs.edgeId)!;
    const samp = graph.sampleEdgeAtS(edge, fs.edgeS);
    const outX = fs.sideSign === 1 ? samp.lx : samp.rx;
    const outZ = fs.sideSign === 1 ? samp.lz : samp.rz;
    const offsetM = 17.5;
    return {
      id: fs.id,
      labelZh: fs.labelZh,
      edgeId: fs.edgeId,
      edgeS: fs.edgeS,
      sideSign: fs.sideSign,
      offsetM,
      x: samp.x + outX * offsetM,
      y: samp.y,
      z: samp.z + outZ * offsetM,
      yaw: samp.yaw,
      outward: { x: outX, y: 0, z: outZ },
      radiusM: 12.5,
    };
  });

  // Speed cameras (preserving 'hwy-0' at 80 km/h for headless speed-trap regression check!)
  const camSpecs: { id: string; labelZh: string; edgeId: string; edgeS: number; limitKmh: number }[] = [
    { id: "hwy-0", labelZh: "台11線 磯崎測速 80", edgeId: "e_ta11_yanliao_fengbin", edgeS: 880, limitKmh: 80 },
    { id: "hwy-1", labelZh: "台11線 石梯坪測速 80", edgeId: "e_ta11_shitiping_changbin", edgeS: 680, limitKmh: 80 },
    { id: "town-dulan", labelZh: "都蘭市區測速 50", edgeId: "e_ta11_dulan_fugang", edgeS: 160, limitKmh: 50 },
    { id: "hwy-ta9-n", labelZh: "台9線 壽豐測速 80", edgeId: "e_ta9_jian_fenglin", edgeS: 920, limitKmh: 80 },
    { id: "hwy-ta9-s", labelZh: "台9線 瑞穗玉里測速 80", edgeId: "e_ta9_ruisui_yuli", edgeS: 620, limitKmh: 80 },
    { id: "tunnel-yuchang", labelZh: "玉長隧道區間測速 60", edgeId: "e_ta30_yuchang_tunnel", edgeS: 310, limitKmh: 60 },
  ];

  const speedCameras: SpeedCameraPlacement[] = camSpecs.map((cs) => {
    const edge = graph.getEdge(cs.edgeId)!;
    const samp = graph.sampleEdgeAtS(edge, cs.edgeS);
    return {
      id: cs.id,
      labelZh: cs.labelZh,
      edgeId: cs.edgeId,
      edgeS: cs.edgeS,
      x: samp.x,
      y: samp.y,
      z: samp.z,
      yaw: samp.yaw,
      limitKmh: cs.limitKmh,
      radiusM: 58,
    };
  });

  // Town clusters for realistic East Taiwan village buildings along both corridors
  const townSpecs: { id: string; nameZh: string; nameEn: string; edgeId: string; edgeS: number; radiusM: number; density: number }[] = [
    { id: "town_hualien", nameZh: "花蓮市區", nameEn: "Hualien", edgeId: "e_ta11_hualien_yanliao", edgeS: 90, radiusM: 180, density: 1.0 },
    { id: "town_yanliao", nameZh: "鹽寮村", nameEn: "Yanliao", edgeId: "e_ta11_yanliao_fengbin", edgeS: 80, radiusM: 130, density: 0.65 },
    { id: "town_fengbin", nameZh: "豐濱鄉", nameEn: "Fengbin", edgeId: "e_ta11_fengbin_shitiping", edgeS: 80, radiusM: 150, density: 0.75 },
    { id: "town_changbin", nameZh: "長濱鄉", nameEn: "Changbin", edgeId: "e_ta11_changbin_chenggong", edgeS: 90, radiusM: 150, density: 0.75 },
    { id: "town_chenggong", nameZh: "成功鎮", nameEn: "Chenggong", edgeId: "e_ta11_chenggong_donghe", edgeS: 90, radiusM: 180, density: 0.9 },
    { id: "town_dulan", nameZh: "都蘭村", nameEn: "Dulan", edgeId: "e_ta11_dulan_fugang", edgeS: 100, radiusM: 150, density: 0.8 },
    { id: "town_fenglin", nameZh: "鳳林鎮", nameEn: "Fenglin", edgeId: "e_ta9_fenglin_guangfu", edgeS: 80, radiusM: 160, density: 0.8 },
    { id: "town_guangfu", nameZh: "光復鄉", nameEn: "Guangfu", edgeId: "e_ta9_guangfu_ruisui", edgeS: 80, radiusM: 160, density: 0.85 },
    { id: "town_yuli", nameZh: "玉里鎮", nameEn: "Yuli", edgeId: "e_ta9_yuli_chishang", edgeS: 100, radiusM: 180, density: 0.9 },
    { id: "town_chishang", nameZh: "池上鄉", nameEn: "Chishang", edgeId: "e_ta9_chishang_guanshan", edgeS: 90, radiusM: 160, density: 0.75 },
    { id: "town_guanshan", nameZh: "關山鎮", nameEn: "Guanshan", edgeId: "e_ta9_guanshan_taitung", edgeS: 80, radiusM: 140, density: 0.7 },
    // Phase-6: 4 additional small towns (modular shophouse clusters via the chunk town builder)
    { id: "town_xincheng", nameZh: "新城鄉", nameEn: "Xincheng", edgeId: "e_ta11_hualien_yanliao", edgeS: 420, radiusM: 150, density: 0.7 },
    { id: "town_shoufeng", nameZh: "壽豐鄉", nameEn: "Shoufeng", edgeId: "e_ta9_jian_fenglin", edgeS: 300, radiusM: 150, density: 0.75 },
    { id: "town_fuli", nameZh: "富里鄉", nameEn: "Fuli", edgeId: "e_ta9_yuli_chishang", edgeS: 700, radiusM: 140, density: 0.65 },
    { id: "town_beinan", nameZh: "卑南鄉", nameEn: "Beinan", edgeId: "e_ta9_guanshan_taitung", edgeS: 650, radiusM: 140, density: 0.65 },
  ];

  const towns: TownZoneDef[] = townSpecs.map((ts) => {
    const edge = graph.getEdge(ts.edgeId)!;
    const samp = graph.sampleEdgeAtS(edge, ts.edgeS);
    return { ...ts, x: samp.x, z: samp.z };
  });

  // Landmarks
  const sanxiantaiZ = -1960;
  const landmarks: LandmarkDef[] = [
    { id: "lm_sanxiantai", nameZh: "三仙台", nameEn: "Sanxiantai", kind: "sanxiantai", x: coastXAtZ(sanxiantaiZ) + 12, y: 1, z: sanxiantaiZ },
    { id: "lm_donghe", nameZh: "東河橋", nameEn: "Donghe Bridge", kind: "donghe_bridge", x: 1220, y: 20.5, z: -2930 },
    { id: "lm_yuchang", nameZh: "玉長隧道", nameEn: "Yuchang Tunnel", kind: "yuchang_tunnel", x: -230, y: 91, z: -960 },
    { id: "lm_xiuguluan", nameZh: "秀姑巒溪橋", nameEn: "Xiuguluan Bridge", kind: "xiuguluan_bridge", x: -2045, y: 28, z: 320 },
    { id: "lm_chishang_rice", nameZh: "池上伯朗大道稻田", nameEn: "Chishang Rice Valley", kind: "rice_valley", x: -1780, y: 22, z: -2480 },
    { id: "lm_shitiping", nameZh: "石梯坪海蝕平台", nameEn: "Shitiping Coast", kind: "coastal_terrace", x: coastXAtZ(380) + 14, y: 2, z: 380 },
  ];

  // Tunnel portals for exact terrain aperture cutouts (West & East mouths of 玉長隧道)
  const tunnelEdge = graph.getEdge("e_ta30_yuchang_tunnel")!;
  const wSamp = tunnelEdge.samples[0];
  const eSamp = tunnelEdge.samples[tunnelEdge.samples.length - 1];
  const tunnelPortals = [
    {
      id: "yuchang_west",
      edgeId: tunnelEdge.id,
      x: wSamp.x,
      y: wSamp.y,
      z: wSamp.z,
      dirX: wSamp.tx, // points INTO the tunnel (+X)
      dirZ: wSamp.tz,
      halfWidth: 7.4,
      cutoutDepth: 26,
      height: 7.2,
    },
    {
      id: "yuchang_east",
      edgeId: tunnelEdge.id,
      x: eSamp.x,
      y: eSamp.y,
      z: eSamp.z,
      dirX: -eSamp.tx, // points INTO the tunnel (-X)
      dirZ: -eSamp.tz,
      halfWidth: 7.4,
      cutoutDepth: 26,
      height: 7.2,
    },
  ];

  cachedMap = {
    graph,
    depots,
    fuelStations,
    speedCameras,
    towns,
    landmarks,
    coastXAtZ,
    tunnelPortals,
  };
  return cachedMap;
}
