/**
 * Phase 16 WP16.1 authoritative GIS data contract & Gate 1a/1b patches.
 *
 * Pure TypeScript (no Babylon/DOM/Node imports) shared by runtime, tests and
 * scripts/verify-phase16.mjs. Source dataset: verified GIS package
 * answers/taiwan_gis_build/ (MOI 20 m DTM 2026 + OSM Overpass 2026-12-20).
 */

export const GIS_ORIGIN_EPSG3826 = Object.freeze([292000, 2606000] as const);
export const GIS_CRS_NAME = "EPSG:3826 (TWD97 / TM2 zone 121)";
export const GIS_VERTICAL_DATUM = "TWVD2001";
export const SEA_LEVEL_Y = 0.0;

/** Sea floor bathymetric ramp constants (Gate 1a §2). */
export const SEA_RAMP_SPEC = Object.freeze({
  shoreBedY: -0.35,
  maxDepthM: 20.0,
  linearM: 0.12,
  quadraticM: 0.0004,
  // Y_sea(d) = -min(20, 0.35 + 0.12*d + 0.0004*d^2), d>=0 seaward of OSM surf_polyline.
});

export const OSM_ROUTE_RELATION_WHITELIST = Object.freeze([
  Object.freeze({ osm_way_id: 4477904, ref: "9", nameZh: "省道台9線(北向)", direction: "north" }),
  Object.freeze({ osm_way_id: 4477919, ref: "9", nameZh: "省道台9線(南向)", direction: "south" }),
  Object.freeze({ osm_way_id: 5699018, ref: "11", nameZh: "省道台11線 (南向)", direction: "south" }),
  Object.freeze({ osm_way_id: 5700143, ref: "11", nameZh: "省道台11線 (北向)", direction: "north" }),
  Object.freeze({ osm_way_id: 6129074, ref: "11甲", nameZh: "省道台11甲線", direction: "both" }),
  Object.freeze({ osm_way_id: 3899211, ref: "30", nameZh: "省道台30線", direction: "both" }),
] as const);

/** Absent/stale relation IDs from the earlier Carbon brief — MUST NOT be referenced as live. */
export const OSM_STALE_RELATION_IDS = Object.freeze([4477920, 5700144] as const);

export const OSM_RELATION_IDS = Object.freeze({
  tai9North: 4477904,
  tai9South: 4477919,
  tai11South: 5699018,
  tai11North: 5700143,
  tai11a: 6129074,
  tai30: 3899211,
} as const);

export function routeRelationIdsForRef(ref: string): readonly number[] {
  return OSM_ROUTE_RELATION_WHITELIST.filter((r) => r.ref === ref).map((r) => r.osm_way_id);
}

/**
 * OSM way-level dedupe (Gate 1a mandatory WP16.2 consumer rule):
 * shared undivided 2-lane ways appear in BOTH NB/SB directional relations with
 * the same `osm_way_id`; emit only one bidirectional prism. Way key resolution:
 *   properties.osm_way_id ?? properties.way_id ?? properties.osm_id ?? properties.id ??
 *   top-level osm_way_id/way_id/id; geometry hash fallback keeps keyless fixtures deduped.
 */
export interface OsmWayLike {
  readonly osm_way_id?: string | number;
  readonly way_id?: string | number;
  readonly osm_id?: string | number;
  readonly id?: string | number;
  readonly properties?: Record<string, unknown>;
  readonly geometry?: unknown;
}

export function osmWayKey(way: OsmWayLike | null | undefined): string | null {
  if (!way || typeof way !== "object") return null;
  const p = way.properties ?? {};
  const raw = way.osm_way_id ?? way.way_id ?? way.osm_id ?? way.id
    ?? p.osm_way_id ?? p.way_id ?? p.osm_id ?? p.id;
  if (raw !== undefined && raw !== null && String(raw).length > 0) return `way:${String(raw)}`;
  if (way.geometry !== undefined) {
    try {
      return `geom:${JSON.stringify(way.geometry)}`;
    } catch {
      return null;
    }
  }
  return null;
}

export function dedupeOsmWaysByOsmWayId<T extends OsmWayLike>(ways: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const w of ways) {
    const key = osmWayKey(w);
    if (key !== null) {
      if (seen.has(key)) continue;
      seen.add(key);
    }
    out.push(w);
  }
  return out;
}

/** EPSG:3826 TM2 forward projection from WGS84/GRS80 lat/lon degrees to local metres. */
export function epsg3826ForwardLocal(latDeg: number, lonDeg: number): { e: number; n: number; x: number; z: number } {
  const a = 6378137.0;
  const f = 1 / 298.257222101;
  const e2 = f * (2 - f);
  const k0 = 0.9999;
  const lon0 = (121.0 * Math.PI) / 180;
  const phi = (latDeg * Math.PI) / 180;
  const lam = (lonDeg * Math.PI) / 180;
  const sinPhi = Math.sin(phi);
  const tanPhi = Math.tan(phi);
  const cosPhi = Math.cos(phi);
  const N = a / Math.sqrt(1 - e2 * sinPhi * sinPhi);
  const T = tanPhi * tanPhi;
  const C = (e2 / (1 - e2)) * cosPhi * cosPhi;
  const A = cosPhi * (lam - lon0);
  const M = a * (
    (1 - e2 / 4 - (3 * e2 * e2) / 64 - (5 * e2 * e2 * e2) / 256) * phi
    - ((3 * e2) / 8 + (3 * e2 * e2) / 32 + (45 * e2 * e2 * e2) / 1024) * Math.sin(2 * phi)
    + ((15 * e2 * e2) / 256 + (45 * e2 * e2 * e2) / 1024) * Math.sin(4 * phi)
    - ((35 * e2 * e2 * e2) / 3072) * Math.sin(6 * phi)
  );
  const e = 250000 + k0 * N * (
    A + ((1 - T + C) * A * A * A) / 6
    + ((5 - 18 * T + T * T + 72 * C - (58 * e2) / (1 - e2)) * Math.pow(A, 5)) / 120
  );
  const n = k0 * (
    M + N * tanPhi * (
      (A * A) / 2
      + ((5 - T + 9 * C + 4 * C * C) * Math.pow(A, 4)) / 24
      + ((61 - 58 * T + T * T + 600 * C - (330 * e2) / (1 - e2)) * Math.pow(A, 6)) / 720
    )
  );
  return { e, n, x: e - GIS_ORIGIN_EPSG3826[0], z: n - GIS_ORIGIN_EPSG3826[1] };
}

/**
 * Gate 1a/1b patch 3 — 玉長隧道 (台30 relation 3899211) portals from OSM
 * tunnel=yes endpoints (replaces the erroneous 940.6 m off-route ridge point).
 */
export const YULI_TUNNEL_WEST_PORTAL = Object.freeze({
  lat: 23.26829,
  lon: 121.36064,
  elevationM: 405.0,
  ...epsg3826ForwardLocal(23.26829, 121.36064),
  source: "OSM relation 3899211 tunnel=yes west portal endpoint (MOTC 台30線 26.2K)",
});

export const YULI_TUNNEL_EAST_PORTAL_REF = Object.freeze({
  lat: 23.2639,
  lon: 121.3863,
  elevationM: 405.0,
  ...epsg3826ForwardLocal(23.2639, 121.3863),
  note: "Reference east portal (~366 m DTM); do not use old 940.6 m ridge point for portal placement.",
});

export const LEGACY_OFFROUTE_YULI_940_6 = Object.freeze({
  localX: -3981.4,
  localZ: -32179.5,
  dElevationM: 940.6,
  forbiddenForPortalPlacement: true,
});

export const GIS_ATTRIBUTION = Object.freeze({
  dtmZh: "內政部地政司 [2026] [2026年版全臺灣20公尺網格數值地形模型DTM資料]",
  dtmLicenseZh: "此開放資料依政府資料開放授權條款 (Open Government Data License, v1.0, https://data.gov.tw/license) 進行公眾釋出，使用者於遵守本條款各項規定之前提下，得利用之。",
  osm: "© OpenStreetMap contributors — ODbL 1.0, https://www.openstreetmap.org/copyright",
});

/** Phase 16 WP16.1 draw/material budget gate. */
export const P16_BUDGET_SPEC = Object.freeze({
  baselineDraws: 260,
  baselineMats: 66,
  wp161CapDraws: 264,
  wp161CapMats: 66,
  hardCapDraws: 294,
  hardCapMats: 79,
  terrainMaterialName: "taiwanTerrainSplatMat",
  nearTier: "401x401 stride1 20m sliding 8km window",
  midTier: "12 x 40m stride2 sectors",
  farTier: "1 x 160m stride8 corridor shell",
});
