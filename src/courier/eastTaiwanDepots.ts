/**
 * Verified East-Taiwan (花蓮–台東) Carrier Hub, Satellite Station, Smart Locker & Post Office Directory.
 *
 * Authentic Taiwanese public geography, highways (`台9線/台11線/台30線/台11甲線`), industrial parks,
 * and street addresses are preserved while ALL corporate trademarks are replaced with safe fictionalized
 * parody brands from `PARODY_BRAND_CATALOG` (plus safe regional parody names for cold-chain/express liaisons).
 */

import type { RoadGraph, RoadRouteCode } from "../world/roadGraph.ts";
import type { CorridorTownZh, ParodyBrandId, Vec3 } from "./parcelSystem.ts";

export type HubRole =
  | "main_hub"
  | "satellite_station"
  | "cross_dock"
  | "cold_chain_dc"
  | "cvs_dc"
  | "smart_locker"
  | "post_office"
  | "express_point"
  | "freight_liaison";

export type HubExpansionStatus = "active_corridor" | "future_south_expansion";

export type HubCorridorZone =
  | "hualien_north_cluster"
  | "ta9_valley_mid"
  | "ta11_east_coast"
  | "taitung_south_gateway";

export interface EastTaiwanDepotEntry {
  readonly id: string;
  readonly townZh: CorridorTownZh | "瑞穗" | "關山" | "台東" | "太麻里";
  readonly clusterZone: HubCorridorZone;
  readonly expansionStatus: HubExpansionStatus;
  readonly parodyBrandId: ParodyBrandId | "regional_express" | "regional_freight" | "regional_cold_dc";
  readonly parodyBrandZh: string;
  readonly branchNameZh: string;
  readonly addressZh: string;
  readonly corridorHighwayZh: RoadRouteCode | "台9線/台11線" | "台9線/台30線";
  readonly role: HubRole;
  readonly supportsColdChain: boolean;
  readonly hasIboxLocker?: boolean;
  readonly operatingHoursZh: string;
  /** Verified fixed weekly coastal run metadata (e.g. 竹風快運 豐濱 週二・五配). */
  readonly coastalWaveDays?: readonly ("Tue" | "Fri")[];
  readonly notesZh: string;
  /** OSM RoadGraph snap anchor for active corridor stations. */
  readonly snapAnchor?: {
    readonly edgeId: string;
    readonly edgeFrac: number;
    /** Lateral offset from road centerline in metres (+ = right side heading along edge). */
    readonly lateralOffsetM: number;
    readonly forwardOffsetM?: number;
  };
  /** Optional relative cluster partner tag (e.g. Yuli 興國路一段 80m pair). */
  readonly clusterPairId?: string;
  readonly pairDistanceM?: number;
}

export interface SnappedEastTaiwanDepot extends EastTaiwanDepotEntry {
  readonly position: Vec3;
  readonly roadYawRad: number;
  readonly tangent: Vec3;
  readonly right: Vec3;
}

/**
 * Full verified directory of East-Taiwan 營業所 / 集配站 / 智取店 / 郵局.
 * Zero real corporate trademarks appear in any exported string.
 */
export const EAST_TAIWAN_CARRIER_DEPOTS: readonly EastTaiwanDepotEntry[] = [
  // =========================================================================
  // 1. 花蓮美崙 / 吉安 / 新城 (North Super-Hub Cluster)
  // =========================================================================
  {
    id: "DEPOT-HL-LYNX-MEILUN",
    townZh: "花蓮",
    clusterZone: "hualien_north_cluster",
    expansionStatus: "active_corridor",
    parodyBrandId: "lynx_home",
    parodyBrandZh: "山貓宅急送",
    branchNameZh: "花蓮營業所（美崙冷鏈總站）",
    addressZh: "花蓮市美工九街5號",
    corridorHighwayZh: "台11線",
    role: "main_hub",
    supportsColdChain: true,
    operatingHoursZh: "週一至週六 08:00–19:00（週日休）",
    notesZh: "北區主冷鏈與常溫集配總站；晨間縱谷掃街起點",
    snapAnchor: { edgeId: "e_conn_north_hualien", edgeFrac: 0.88, lateralOffsetM: -14 },
  },
  {
    id: "DEPOT-HL-LYNX-JIAN",
    townZh: "吉安",
    clusterZone: "hualien_north_cluster",
    expansionStatus: "active_corridor",
    parodyBrandId: "lynx_home",
    parodyBrandZh: "山貓宅急送",
    branchNameZh: "吉安衛星站",
    addressZh: "吉安鄉南海十街142號",
    corridorHighwayZh: "台11線",
    role: "satellite_station",
    supportsColdChain: true,
    operatingHoursZh: "週一至週六 08:00–19:00（週日休）",
    notesZh: "鄰近南海八街206之2號冷鏈聚落，支援吉安市區配送",
    snapAnchor: { edgeId: "e_conn_north_hualien", edgeFrac: 0.14, lateralOffsetM: 12 },
  },
  {
    id: "DEPOT-HL-WIND-MEILUN",
    townZh: "花蓮",
    clusterZone: "hualien_north_cluster",
    expansionStatus: "active_corridor",
    parodyBrandId: "wind_grid",
    parodyBrandZh: "竹風快運",
    branchNameZh: "花蓮營業所",
    addressZh: "花蓮市民運里中美路398號",
    corridorHighwayZh: "台11線",
    role: "main_hub",
    supportsColdChain: false,
    coastalWaveDays: ["Tue", "Fri"],
    operatingHoursZh: "週一至週六 08:30–18:30",
    notesZh: "北區主站；發派中/南區幹線與豐濱/鹽寮週二・五沿海固定車次",
    snapAnchor: { edgeId: "e_conn_north_hualien", edgeFrac: 0.82, lateralOffsetM: 14 },
  },
  {
    id: "DEPOT-HL-TUNGJUNG-MEILUN",
    townZh: "花蓮",
    clusterZone: "hualien_north_cluster",
    expansionStatus: "active_corridor",
    parodyBrandId: "tung_jung",
    parodyBrandZh: "東榮貨運",
    branchNameZh: "花蓮營業所（美工九街）",
    addressZh: "花蓮市美崙工業區美工九街9號",
    corridorHighwayZh: "台11線",
    role: "main_hub",
    supportsColdChain: false,
    operatingHoursZh: "週一至週六 08:00–18:30",
    notesZh: "大型件與常溫集配主站，與美工九街5號相鄰（另備新城鄉嘉里路15號B1點）",
    snapAnchor: { edgeId: "e_conn_north_hualien", edgeFrac: 0.90, lateralOffsetM: -14 },
  },
  {
    id: "DEPOT-HL-GULL-MEILUN",
    townZh: "花蓮",
    clusterZone: "hualien_north_cluster",
    expansionStatus: "active_corridor",
    parodyBrandId: "gull_way",
    parodyBrandZh: "台灣海鷗通",
    branchNameZh: "花蓮營業所",
    addressZh: "花蓮市美工路55號",
    corridorHighwayZh: "台11線",
    role: "main_hub",
    supportsColdChain: true,
    operatingHoursZh: "週一至週六 08:00–19:00",
    notesZh: "美崙工業區主站，支援蓄冷籠車配送",
    snapAnchor: { edgeId: "e_conn_north_hualien", edgeFrac: 0.86, lateralOffsetM: 14 },
  },
  {
    id: "DEPOT-HL-REGEXP-GUOXING",
    townZh: "花蓮",
    clusterZone: "hualien_north_cluster",
    expansionStatus: "active_corridor",
    parodyBrandId: "regional_express",
    parodyBrandZh: "順風快遞",
    branchNameZh: "花蓮速運營業點",
    addressZh: "花蓮市國興一街76號1樓",
    corridorHighwayZh: "台9線",
    role: "express_point",
    supportsColdChain: false,
    operatingHoursZh: "週一至週六 09:00–19:00",
    notesZh: "市區快件收寄營業點",
    snapAnchor: { edgeId: "e_conn_north_hualien", edgeFrac: 0.45, lateralOffsetM: 12 },
  },
  {
    id: "DEPOT-HL-REGFRT-JIAN",
    townZh: "吉安",
    clusterZone: "hualien_north_cluster",
    expansionStatus: "active_corridor",
    parodyBrandId: "regional_freight",
    parodyBrandZh: "通達貨運",
    branchNameZh: "花蓮聯絡處",
    addressZh: "吉安鄉中興路88號",
    corridorHighwayZh: "台9線",
    role: "freight_liaison",
    supportsColdChain: false,
    operatingHoursZh: "週一至週五 08:30–17:30",
    notesZh: "區域貨運聯絡點",
    snapAnchor: { edgeId: "e_conn_north_hualien", edgeFrac: 0.22, lateralOffsetM: -12 },
  },
  {
    id: "DEPOT-HL-812-COLD-JIAN",
    townZh: "吉安",
    clusterZone: "hualien_north_cluster",
    expansionStatus: "active_corridor",
    parodyBrandId: "eight_twelve",
    parodyBrandZh: "8-TWELVE 冷鏈中心",
    branchNameZh: "花蓮所／吉安DC",
    addressZh: "吉安鄉南海八街206號",
    corridorHighwayZh: "台11線",
    role: "cvs_dc",
    supportsColdChain: true,
    operatingHoursZh: "每日 05:00–22:00",
    notesZh: "超商冷藏/冷凍鮮食配送中心",
    snapAnchor: { edgeId: "e_conn_north_hualien", edgeFrac: 0.30, lateralOffsetM: -13 },
  },
  {
    id: "DEPOT-HL-ALLNEIGHBOR-DC",
    townZh: "吉安",
    clusterZone: "hualien_north_cluster",
    expansionStatus: "active_corridor",
    parodyBrandId: "all_neighbor",
    parodyBrandZh: "全鄰物流中心",
    branchNameZh: "花蓮物流中心",
    addressZh: "吉安鄉南濱路一段552號",
    corridorHighwayZh: "台11線",
    role: "cvs_dc",
    supportsColdChain: true,
    operatingHoursZh: "每日 06:00–21:00",
    notesZh: "超商常溫與溫層補貨物流中心",
    snapAnchor: { edgeId: "e_conn_north_hualien", edgeFrac: 0.72, lateralOffsetM: -14 },
  },
  {
    id: "DEPOT-HL-ALLDAY-COLD",
    townZh: "花蓮",
    clusterZone: "hualien_north_cluster",
    expansionStatus: "active_corridor",
    parodyBrandId: "regional_cold_dc",
    parodyBrandZh: "全天冷鏈轉運站",
    branchNameZh: "花蓮物流中心",
    addressZh: "花蓮市民生路136號",
    corridorHighwayZh: "台11線",
    role: "cold_chain_dc",
    supportsColdChain: true,
    operatingHoursZh: "週一至週六 06:00–20:00",
    notesZh: "鄰近花蓮港與中美路冷鏈幹線轉運",
    snapAnchor: { edgeId: "e_conn_north_hualien", edgeFrac: 0.78, lateralOffsetM: 12 },
  },
  {
    id: "DEPOT-HL-POST-MAIN",
    townZh: "花蓮",
    clusterZone: "hualien_north_cluster",
    expansionStatus: "active_corridor",
    parodyBrandId: "formosa_post",
    parodyBrandZh: "東華郵務 / e郵櫃",
    branchNameZh: "花蓮郵局",
    addressZh: "花蓮市中山路408號",
    corridorHighwayZh: "台9線/台11線",
    role: "post_office",
    supportsColdChain: false,
    hasIboxLocker: true,
    operatingHoursZh: "郵局平日 08:30–17:30／e郵櫃 24h",
    notesZh: "全線郵務與 24h e郵櫃核心局點",
    snapAnchor: { edgeId: "e_conn_north_hualien", edgeFrac: 0.52, lateralOffsetM: -12 },
  },
  // 4 Hualien / Ji'an unmanned smart locker shops (橘皮智取店)
  {
    id: "LOCKER-JIAN-ZHONGSHAN",
    townZh: "吉安",
    clusterZone: "hualien_north_cluster",
    expansionStatus: "active_corridor",
    parodyBrandId: "jupi_mall",
    parodyBrandZh: "橘皮智取店",
    branchNameZh: "吉安中山 智取店",
    addressZh: "吉安鄉中山路三段415號1樓",
    corridorHighwayZh: "台9線",
    role: "smart_locker",
    supportsColdChain: false,
    operatingHoursZh: "24 小時無人營業",
    notesZh: "北區智取店（5日未取需下架清櫃）",
    snapAnchor: { edgeId: "e_conn_north_hualien", edgeFrac: 0.08, lateralOffsetM: 11 },
  },
  {
    id: "LOCKER-JIAN-ZIQIANG",
    townZh: "吉安",
    clusterZone: "hualien_north_cluster",
    expansionStatus: "active_corridor",
    parodyBrandId: "jupi_mall",
    parodyBrandZh: "橘皮智取店",
    branchNameZh: "吉安自強 智取店",
    addressZh: "吉安鄉自強路246之1號",
    corridorHighwayZh: "台9線",
    role: "smart_locker",
    supportsColdChain: false,
    operatingHoursZh: "24 小時無人營業",
    notesZh: "北區智取店（雙槽現金繳費機）",
    snapAnchor: { edgeId: "e_conn_north_hualien", edgeFrac: 0.18, lateralOffsetM: 11 },
  },
  {
    id: "LOCKER-HL-ZHONGZHENG",
    townZh: "花蓮",
    clusterZone: "hualien_north_cluster",
    expansionStatus: "active_corridor",
    parodyBrandId: "jupi_mall",
    parodyBrandZh: "橘皮智取店",
    branchNameZh: "花蓮中正 智取店",
    addressZh: "花蓮市中正路277號",
    corridorHighwayZh: "台9線/台11線",
    role: "smart_locker",
    supportsColdChain: false,
    operatingHoursZh: "24 小時無人營業",
    notesZh: "市區中正路商圈 24h 智取店",
    snapAnchor: { edgeId: "e_conn_north_hualien", edgeFrac: 0.60, lateralOffsetM: 11 },
  },
  {
    id: "LOCKER-HL-FUQIAN",
    townZh: "花蓮",
    clusterZone: "hualien_north_cluster",
    expansionStatus: "active_corridor",
    parodyBrandId: "jupi_mall",
    parodyBrandZh: "橘皮智取店",
    branchNameZh: "花蓮府前 智取店",
    addressZh: "花蓮市府前路590號",
    corridorHighwayZh: "台11線",
    role: "smart_locker",
    supportsColdChain: false,
    operatingHoursZh: "24 小時無人營業",
    notesZh: "美崙府前路住宅區 24h 智取店",
    snapAnchor: { edgeId: "e_conn_north_hualien", edgeFrac: 0.76, lateralOffsetM: -11 },
  },

  // =========================================================================
  // 2. 台9線 花東縱谷 Mid-Corridor (光復 · 瑞穗 · 玉里 · 池上 · 關山)
  // =========================================================================
  {
    id: "DEPOT-GF-LYNX-SAT",
    townZh: "光復",
    clusterZone: "ta9_valley_mid",
    expansionStatus: "active_corridor",
    parodyBrandId: "lynx_home",
    parodyBrandZh: "山貓宅急送",
    branchNameZh: "光復衛星所",
    addressZh: "光復鄉大安村中興路293號",
    corridorHighwayZh: "台9線",
    role: "satellite_station",
    supportsColdChain: true,
    operatingHoursZh: "週一至週六 08:00–19:00（週日休）",
    notesZh: "縱谷中段衛星集配站，銜接台11甲光豐公路",
    snapAnchor: { edgeId: "e_ta9_guangfu_ruisui", edgeFrac: 0.06, lateralOffsetM: -11 },
  },
  {
    id: "LOCKER-GF-ZHONGSHAN",
    townZh: "光復",
    clusterZone: "ta9_valley_mid",
    expansionStatus: "active_corridor",
    parodyBrandId: "jupi_mall",
    parodyBrandZh: "橘皮智取店",
    branchNameZh: "光復中山 智取店",
    addressZh: "光復鄉中山路二段279號1樓",
    corridorHighwayZh: "台9線",
    role: "smart_locker",
    supportsColdChain: false,
    operatingHoursZh: "24 小時無人營業",
    notesZh: "光復市區 24h 無人智取站",
    snapAnchor: { edgeId: "e_guangfu_cross_w", edgeFrac: 0.55, lateralOffsetM: 9 },
  },
  {
    id: "DEPOT-GF-POST-SUGARMILL",
    townZh: "光復",
    clusterZone: "ta9_valley_mid",
    expansionStatus: "active_corridor",
    parodyBrandId: "formosa_post",
    parodyBrandZh: "東華郵務 / e郵櫃",
    branchNameZh: "光復郵局（含光復糖廠 e郵櫃）",
    addressZh: "光復鄉中正路一段124號",
    corridorHighwayZh: "台9線",
    role: "post_office",
    supportsColdChain: false,
    hasIboxLocker: true,
    operatingHoursZh: "郵局平日 08:30–17:00／e郵櫃 24h",
    notesZh: "含光復糖廠等 3 處 Gen-4 e郵櫃據點",
    snapAnchor: { edgeId: "e_ta9_guangfu_ruisui", edgeFrac: 0.14, lateralOffsetM: 10 },
  },
  {
    id: "DEPOT-RS-LYNX-SAT",
    townZh: "瑞穗",
    clusterZone: "ta9_valley_mid",
    expansionStatus: "active_corridor",
    parodyBrandId: "lynx_home",
    parodyBrandZh: "山貓宅急送",
    branchNameZh: "瑞穗營業所／衛星所",
    addressZh: "瑞穗鄉中正南路一段120號",
    corridorHighwayZh: "台9線",
    role: "satellite_station",
    supportsColdChain: true,
    operatingHoursZh: "週一至週六 08:00–19:00（週日休）",
    notesZh: "縱谷中段鮮乳與農產低溫集散點（另參照 48-1號）",
    snapAnchor: { edgeId: "e_ta9_guangfu_ruisui", edgeFrac: 0.92, lateralOffsetM: -11 },
  },
  // ---- 玉里 4-carrier crossroads ----
  {
    id: "DEPOT-YL-GULL-XINGGUO150",
    townZh: "玉里",
    clusterZone: "ta9_valley_mid",
    expansionStatus: "active_corridor",
    parodyBrandId: "gull_way",
    parodyBrandZh: "台灣海鷗通",
    branchNameZh: "玉里營業所",
    addressZh: "玉里鎮中城里興國路一段150號",
    corridorHighwayZh: "台9線/台30線",
    role: "main_hub",
    supportsColdChain: true,
    operatingHoursZh: "週一至週六 08:00–18:30",
    clusterPairId: "yuli_xingguo_80m",
    pairDistanceM: 80,
    notesZh: "與東榮貨運玉里集配站僅距 80 m，構成玉里四家物流十字樞紐",
    snapAnchor: { edgeId: "e_ta9_yuli_chishang", edgeFrac: 0.05, lateralOffsetM: -11 },
  },
  {
    id: "DEPOT-YL-TUNGJUNG-XINGGUO230",
    townZh: "玉里",
    clusterZone: "ta9_valley_mid",
    expansionStatus: "active_corridor",
    parodyBrandId: "tung_jung",
    parodyBrandZh: "東榮貨運",
    branchNameZh: "玉里集配站",
    addressZh: "玉里鎮興國路一段230號",
    corridorHighwayZh: "台9線/台30線",
    role: "cross_dock",
    supportsColdChain: false,
    operatingHoursZh: "週一至週六 08:00–18:30",
    clusterPairId: "yuli_xingguo_80m",
    pairDistanceM: 80,
    notesZh: "與台灣海鷗通玉里營業所僅距 80 m",
    snapAnchor: { edgeId: "e_ta9_yuli_chishang", edgeFrac: 0.11, lateralOffsetM: -11 },
  },
  {
    id: "DEPOT-YL-WIND-DAYU",
    townZh: "玉里",
    clusterZone: "ta9_valley_mid",
    expansionStatus: "active_corridor",
    parodyBrandId: "wind_grid",
    parodyBrandZh: "竹風快運",
    branchNameZh: "玉里營業所",
    addressZh: "玉里鎮大禹里酸柑一鄰13之1號",
    corridorHighwayZh: "台9線",
    role: "main_hub",
    supportsColdChain: false,
    operatingHoursZh: "週一至週六 08:30–18:30",
    notesZh: "涵蓋玉里／瑞穗／卓溪／富里縱谷配送區",
    snapAnchor: { edgeId: "e_ta9_ruisui_yuli", edgeFrac: 0.90, lateralOffsetM: 12 },
  },
  {
    id: "DEPOT-YL-LYNX-ZHONGHUA",
    townZh: "玉里",
    clusterZone: "ta9_valley_mid",
    expansionStatus: "active_corridor",
    parodyBrandId: "lynx_home",
    parodyBrandZh: "山貓宅急送",
    branchNameZh: "玉里衛星所",
    addressZh: "玉里鎮中華路425之1號",
    corridorHighwayZh: "台9線/台30線",
    role: "satellite_station",
    supportsColdChain: true,
    operatingHoursZh: "週一至週六 08:00–19:00（週日休）",
    notesZh: "四家物流十字樞紐冷鏈站（另參照民生街44巷2-1號）；晨間掃街結算點",
    snapAnchor: { edgeId: "e_yuli_cross_w", edgeFrac: 0.48, lateralOffsetM: -10 },
  },
  {
    id: "LOCKER-YL-ZHONGSHAN",
    townZh: "玉里",
    clusterZone: "ta9_valley_mid",
    expansionStatus: "active_corridor",
    parodyBrandId: "jupi_mall",
    parodyBrandZh: "橘皮智取店",
    branchNameZh: "玉里中山 智取店",
    addressZh: "玉里鎮中山路二段86號1樓",
    corridorHighwayZh: "台9線",
    role: "smart_locker",
    supportsColdChain: false,
    operatingHoursZh: "24 小時無人營業",
    notesZh: "玉里主要無人智取店（晨間掃街第6站，含5日逾期未取清櫃）",
    snapAnchor: { edgeId: "e_yuli_cross_w", edgeFrac: 0.72, lateralOffsetM: 9 },
  },
  {
    id: "LOCKER-YL-RENAI",
    townZh: "玉里",
    clusterZone: "ta9_valley_mid",
    expansionStatus: "active_corridor",
    parodyBrandId: "jupi_mall",
    parodyBrandZh: "橘皮智取店",
    branchNameZh: "玉里仁愛 智取店",
    addressZh: "玉里鎮仁愛路一段196號1樓",
    corridorHighwayZh: "台9線",
    role: "smart_locker",
    supportsColdChain: false,
    operatingHoursZh: "24 小時無人營業",
    notesZh: "玉里備援 24h 無人智取店",
    snapAnchor: { edgeId: "e_yuli_cross_w", edgeFrac: 0.85, lateralOffsetM: -9 },
  },
  {
    id: "DEPOT-YL-POST",
    townZh: "玉里",
    clusterZone: "ta9_valley_mid",
    expansionStatus: "active_corridor",
    parodyBrandId: "formosa_post",
    parodyBrandZh: "東華郵務 / e郵櫃",
    branchNameZh: "玉里郵局",
    addressZh: "玉里鎮光復路111號",
    corridorHighwayZh: "台9線",
    role: "post_office",
    supportsColdChain: false,
    hasIboxLocker: true,
    operatingHoursZh: "郵局平日 08:30–17:00／e郵櫃 24h",
    notesZh: "玉里鎮郵務與 24h e郵櫃核心局點",
    snapAnchor: { edgeId: "e_yuli_cross_w", edgeFrac: 0.30, lateralOffsetM: 9 },
  },
  {
    id: "LOCKER-CS-STATION",
    townZh: "池上",
    clusterZone: "ta9_valley_mid",
    expansionStatus: "active_corridor",
    parodyBrandId: "jupi_mall",
    parodyBrandZh: "橘皮智取店",
    branchNameZh: "池上車站 智取店",
    addressZh: "池上鄉中東三路32號1樓",
    corridorHighwayZh: "台9線",
    role: "smart_locker",
    supportsColdChain: false,
    operatingHoursZh: "24 小時無人營業",
    notesZh: "緊鄰池上車站；稻米禮盒旺季高周轉點",
    snapAnchor: { edgeId: "e_ta9_chishang_guanshan", edgeFrac: 0.06, lateralOffsetM: -10 },
  },
  {
    id: "DEPOT-CS-POST",
    townZh: "池上",
    clusterZone: "ta9_valley_mid",
    expansionStatus: "active_corridor",
    parodyBrandId: "formosa_post",
    parodyBrandZh: "東華郵務 / e郵櫃",
    branchNameZh: "池上郵局",
    addressZh: "池上鄉中山路201號",
    corridorHighwayZh: "台9線",
    role: "post_office",
    supportsColdChain: false,
    hasIboxLocker: true,
    operatingHoursZh: "郵局平日 08:30–17:00／e郵櫃 24h",
    notesZh: "池上鄉郵局與 24h e郵櫃",
    snapAnchor: { edgeId: "e_ta9_chishang_guanshan", edgeFrac: 0.12, lateralOffsetM: 10 },
  },
  {
    id: "DEPOT-GS-LYNX-FUTURE",
    townZh: "關山",
    clusterZone: "ta9_valley_mid",
    expansionStatus: "future_south_expansion",
    parodyBrandId: "lynx_home",
    parodyBrandZh: "山貓宅急送",
    branchNameZh: "關山營業所",
    addressZh: "關山鎮新福里順興路5之6號",
    corridorHighwayZh: "台9線",
    role: "satellite_station",
    supportsColdChain: true,
    operatingHoursZh: "週一至週六 08:00–19:00（週日休）",
    notesZh: "保留作未來南向縱谷延伸據點",
  },

  // =========================================================================
  // 3. 台11線 東海岸 (豐濱 · 長濱 · 成功)
  // =========================================================================
  {
    id: "DEPOT-FB-POST",
    townZh: "豐濱",
    clusterZone: "ta11_east_coast",
    expansionStatus: "active_corridor",
    parodyBrandId: "formosa_post",
    parodyBrandZh: "東華郵務 / e郵櫃",
    branchNameZh: "豐濱郵局（含竹風 週二・五配 點位）",
    addressZh: "豐濱鄉光豐路48號",
    corridorHighwayZh: "台11線",
    role: "post_office",
    supportsColdChain: false,
    hasIboxLocker: true,
    coastalWaveDays: ["Tue", "Fri"],
    operatingHoursZh: "郵局平日 08:30–17:00／e郵櫃 24h",
    notesZh: "東海岸無橘皮智取店；竹風快運固定週二・五配覆蓋豐濱與鹽寮/水璉",
    snapAnchor: { edgeId: "e_ta11_fengbin_shitiping", edgeFrac: 0.14, lateralOffsetM: -11 },
  },
  {
    id: "DEPOT-CB-POST",
    townZh: "長濱",
    clusterZone: "ta11_east_coast",
    expansionStatus: "active_corridor",
    parodyBrandId: "formosa_post",
    parodyBrandZh: "東華郵務",
    branchNameZh: "長濱郵局",
    addressZh: "長濱鄉長濱村中興路16號",
    corridorHighwayZh: "台11線",
    role: "post_office",
    supportsColdChain: false,
    hasIboxLocker: false,
    operatingHoursZh: "郵局平日 08:30–17:00",
    notesZh: "人工局點（e郵櫃待實地確認）",
    snapAnchor: { edgeId: "e_ta11_changbin_chenggong", edgeFrac: 0.08, lateralOffsetM: -11 },
  },
  {
    id: "DEPOT-CG-LYNX-CHENGGONG",
    townZh: "成功",
    clusterZone: "ta11_east_coast",
    expansionStatus: "active_corridor",
    parodyBrandId: "lynx_home",
    parodyBrandZh: "山貓宅急送",
    branchNameZh: "成功營業所",
    addressZh: "成功鎮三仙里芝田路5之3號",
    corridorHighwayZh: "台11線",
    role: "main_hub",
    supportsColdChain: true,
    operatingHoursZh: "週一至週六 08:00–19:00（週日休）",
    notesZh: "海岸線低溫樞紐，銜接台30線玉長隧道跨線配送",
    snapAnchor: { edgeId: "e_ta11_chenggong_donghe", edgeFrac: 0.12, lateralOffsetM: -12 },
  },
  {
    id: "DEPOT-CG-POST",
    townZh: "成功",
    clusterZone: "ta11_east_coast",
    expansionStatus: "active_corridor",
    parodyBrandId: "formosa_post",
    parodyBrandZh: "東華郵務 / e郵櫃",
    branchNameZh: "成功郵局",
    addressZh: "成功鎮中華路77號",
    corridorHighwayZh: "台11線",
    role: "post_office",
    supportsColdChain: false,
    hasIboxLocker: true,
    operatingHoursZh: "郵局平日 08:30–17:00／e郵櫃 24h",
    notesZh: "成功鎮郵務與 24h e郵櫃",
    snapAnchor: { edgeId: "e_ta11_chenggong_donghe", edgeFrac: 0.18, lateralOffsetM: 11 },
  },

  // =========================================================================
  // 4. 台東 South Gateway (Future Map Expansion Metadata Only)
  // =========================================================================
  {
    id: "DEPOT-TT-LYNX-FUTURE",
    townZh: "台東",
    clusterZone: "taitung_south_gateway",
    expansionStatus: "future_south_expansion",
    parodyBrandId: "lynx_home",
    parodyBrandZh: "山貓宅急送",
    branchNameZh: "台東營業所",
    addressZh: "台東市中山路187號",
    corridorHighwayZh: "台9線/台11線",
    role: "main_hub",
    supportsColdChain: true,
    operatingHoursZh: "週一至週六 08:00–19:00",
    notesZh: "未來南向地圖延伸保留據點",
  },
  {
    id: "DEPOT-TM-LYNX-FUTURE",
    townZh: "太麻里",
    clusterZone: "taitung_south_gateway",
    expansionStatus: "future_south_expansion",
    parodyBrandId: "lynx_home",
    parodyBrandZh: "山貓宅急送",
    branchNameZh: "太麻里營業所",
    addressZh: "太麻里鄉泰和村北橋81號",
    corridorHighwayZh: "台9線",
    role: "satellite_station",
    supportsColdChain: true,
    operatingHoursZh: "週一至週六 08:00–19:00",
    notesZh: "未來南向地圖延伸保留據點",
  },
  {
    id: "DEPOT-TT-WIND-FUTURE",
    townZh: "台東",
    clusterZone: "taitung_south_gateway",
    expansionStatus: "future_south_expansion",
    parodyBrandId: "wind_grid",
    parodyBrandZh: "竹風快運",
    branchNameZh: "台東營業所",
    addressZh: "台東市豐年里中興路三段579巷101弄1號",
    corridorHighwayZh: "台9線",
    role: "main_hub",
    supportsColdChain: false,
    operatingHoursZh: "週一至週六 08:30–18:30",
    notesZh: "未來南向地圖延伸保留據點",
  },
  {
    id: "DEPOT-TT-TUNGJUNG-FUTURE",
    townZh: "台東",
    clusterZone: "taitung_south_gateway",
    expansionStatus: "future_south_expansion",
    parodyBrandId: "tung_jung",
    parodyBrandZh: "東榮貨運",
    branchNameZh: "台東營業所",
    addressZh: "台東市豐田里中興路四段2巷1號",
    corridorHighwayZh: "台9線",
    role: "main_hub",
    supportsColdChain: false,
    operatingHoursZh: "週一至週六 08:00–18:30",
    notesZh: "未來南向地圖延伸保留據點（另參照正氣路300之1號）",
  },
  {
    id: "DEPOT-TT-GULL-FUTURE",
    townZh: "台東",
    clusterZone: "taitung_south_gateway",
    expansionStatus: "future_south_expansion",
    parodyBrandId: "gull_way",
    parodyBrandZh: "台灣海鷗通",
    branchNameZh: "台東營業所",
    addressZh: "台東市更生路1311巷40號",
    corridorHighwayZh: "台9線",
    role: "main_hub",
    supportsColdChain: true,
    operatingHoursZh: "週一至週六 08:00–19:00",
    notesZh: "未來南向地圖延伸保留據點",
  },
  {
    id: "DEPOT-TT-REGEXP-FUTURE",
    townZh: "台東",
    clusterZone: "taitung_south_gateway",
    expansionStatus: "future_south_expansion",
    parodyBrandId: "regional_express",
    parodyBrandZh: "順風快遞",
    branchNameZh: "台東速運營業點",
    addressZh: "台東市志航路一段176號1樓",
    corridorHighwayZh: "台11線",
    role: "express_point",
    supportsColdChain: false,
    operatingHoursZh: "週一至週六 09:00–19:00",
    notesZh: "未來南向地圖延伸保留據點",
  },
  {
    id: "DEPOT-TT-ALLDAY-FUTURE",
    townZh: "台東",
    clusterZone: "taitung_south_gateway",
    expansionStatus: "future_south_expansion",
    parodyBrandId: "regional_cold_dc",
    parodyBrandZh: "全天冷鏈轉運站",
    branchNameZh: "台東轉運中心",
    addressZh: "台東市中華路四段861巷356號",
    corridorHighwayZh: "台11線",
    role: "cold_chain_dc",
    supportsColdChain: true,
    operatingHoursZh: "週一至週六 06:00–20:00",
    notesZh: "未來南向地圖延伸保留據點",
  },
  {
    id: "LOCKER-TT-CHUANGUANG-FUTURE",
    townZh: "台東",
    clusterZone: "taitung_south_gateway",
    expansionStatus: "future_south_expansion",
    parodyBrandId: "jupi_mall",
    parodyBrandZh: "橘皮智取店",
    branchNameZh: "台東傳廣 智取店",
    addressZh: "台東市傳廣路451號1樓",
    corridorHighwayZh: "台9線/台11線",
    role: "smart_locker",
    supportsColdChain: false,
    operatingHoursZh: "24 小時無人營業",
    notesZh: "未來南向地圖延伸保留據點",
  },
] as const;

export function getActiveEastTaiwanDepots(): readonly EastTaiwanDepotEntry[] {
  return EAST_TAIWAN_CARRIER_DEPOTS.filter(
    (d) => d.expansionStatus === "active_corridor",
  );
}

export function getFutureSouthExpansionDepots(): readonly EastTaiwanDepotEntry[] {
  return EAST_TAIWAN_CARRIER_DEPOTS.filter(
    (d) => d.expansionStatus === "future_south_expansion",
  );
}

export function getEastTaiwanDepotById(
  id: string,
): EastTaiwanDepotEntry | undefined {
  return EAST_TAIWAN_CARRIER_DEPOTS.find((d) => d.id === id);
}

/**
 * Snaps every active corridor carrier depot / smart locker / post office onto
 * the live East-Taiwan OSM `RoadGraph`.
 */
export function resolveEastTaiwanDepotsOnGraph(
  graph: RoadGraph,
): SnappedEastTaiwanDepot[] {
  const results: SnappedEastTaiwanDepot[] = [];
  for (const entry of EAST_TAIWAN_CARRIER_DEPOTS) {
    if (entry.expansionStatus !== "active_corridor" || !entry.snapAnchor) {
      continue;
    }
    const edge = graph.getEdge(entry.snapAnchor.edgeId);
    if (!edge) {
      continue;
    }
    const s = Math.max(
      0,
      Math.min(
        edge.length,
        edge.length * entry.snapAnchor.edgeFrac +
          (entry.snapAnchor.forwardOffsetM ?? 0),
      ),
    );
    const sample = graph.sampleEdgeAtS(edge, s);
    // Babylon LH Y-up: right of tangent (tx, tz) is (tz, -tx)
    const rightX = sample.tz;
    const rightZ = -sample.tx;
    const lat = entry.snapAnchor.lateralOffsetM;
    results.push({
      ...entry,
      position: {
        x: Number((sample.x + rightX * lat).toFixed(3)),
        y: Number(sample.y.toFixed(3)),
        z: Number((sample.z + rightZ * lat).toFixed(3)),
      },
      roadYawRad: Math.atan2(sample.tx, sample.tz),
      tangent: { x: sample.tx, y: 0, z: sample.tz },
      right: { x: rightX, y: 0, z: rightZ },
    });
  }
  return results;
}
