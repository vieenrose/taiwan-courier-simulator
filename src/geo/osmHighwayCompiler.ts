/**
 * Taiwan Truck Simulator — Phase 16 WP16.2 Part A (`pkg-16.2-osm-road-prism`)
 * Strict OSM highway route-relation & way ingestion, validation, cleanup,
 * part stitching, and canonical undirected edge deduplication.
 *
 * Coordinate convention:
 * All input and output polyline coordinates are EPSG:3826 local planar metres:
 *   x = east  = E - 292000  (extent [-30000, +30000])
 *   y = north = N - 2606000 (extent [-60000, +60000])
 *   z = DTM elevation in metres above sea level (NOT game Y-up).
 *
 * Browser-safe pure TypeScript: zero runtime or type imports, zero external dependencies.
 */

/** Whitelisted provincial highway route refs in the East Taiwan corridor. */
export type ApprovedRouteRef = '9' | '11' | '11甲' | '30';

/** Cardinal direction or single-relation designation of an approved route relation. */
export type RouteDirection = 'N' | 'S' | 'single';

/** Canonical ordered whitelist of the 6 approved OSM route relation IDs. */
export const APPROVED_RELATION_IDS: readonly number[] = [
  4477904, 4477919, 5699018, 5700143, 6129074, 3899211,
];

/** Stale relation IDs that must trigger an immediate hard ingestion error if present anywhere. */
export const STALE_RELATION_IDS: readonly number[] = [4477920, 5700144];

/** Expected metadata and dual-carriageway pairing for each approved OSM relation ID. */
export const APPROVED_RELATION_META: Readonly<
  Record<number, { routeRef: ApprovedRouteRef; direction: RouteDirection; pairedRelationId: number | null }>
> = {
  4477904: { routeRef: '9', direction: 'N', pairedRelationId: 4477919 },
  4477919: { routeRef: '9', direction: 'S', pairedRelationId: 4477904 },
  5699018: { routeRef: '11', direction: 'S', pairedRelationId: 5700143 },
  5700143: { routeRef: '11', direction: 'N', pairedRelationId: 5699018 },
  6129074: { routeRef: '11甲', direction: 'single', pairedRelationId: null },
  3899211: { routeRef: '30', direction: 'single', pairedRelationId: null },
};

/** Extracted OSM highway way record for an approved provincial route. */
export interface OsmWayRecord {
  osmWayId: number;
  coordinates: [number, number, number][];
  ref?: string;
  name?: string;
  routeRefs?: string[];
  oneway?: string;
  highway?: string;
  bridge?: string;
  tunnel?: string;
  layer?: string;
  surface?: string;
  width?: string;
}

/** Input GeoJSON feature from `roads_3826.geojson`. */
export interface RoadsGeoJsonFeature {
  id?: string | number;
  geometry: { type: string; coordinates: unknown };
  properties: Record<string, unknown> | null;
}

/** Input GeoJSON FeatureCollection from `roads_3826.geojson`. */
export interface RoadsGeoJson {
  type?: string;
  features: readonly RoadsGeoJsonFeature[];
}

/**
 * Canonical deduplicated undirected planar route edge.
 * Keys round planar `(x, y)` endpoints to `0.01 m` and exclude `z` so paired N/S
 * relations with slight DTM `z` differences collapse cleanly onto one canonical edge.
 */
export interface CompiledRouteEdge {
  key: string;
  a: [number, number, number];
  b: [number, number, number];
  ownerRelationIds: number[];
  primaryRelationId: number;
  routeRefs: string[];
  shared: boolean;
}

/** Compiled, cleaned, stitched, and edge-attributed approved highway route relation. */
export interface CompiledApprovedRoute {
  relationId: number;
  routeRef: ApprovedRouteRef;
  direction: RouteDirection;
  name: string;
  pairedRelationId: number | null;
  polylines: [number, number, number][][];
  ownedPolylines: [number, number, number][][];
  edgeKeysPerPolyline: string[][];
  edgeKeys: string[];
  wayIds: number[];
  sharedWayIds: number[];
  dualCarriageway: {
    pairedRelationId: number;
    medianSeparationM: number;
    pairedFractionUnder30m: number;
  } | null;
  stats: {
    inputParts: number;
    outputParts: number;
    inputPoints: number;
    outputPoints: number;
    removedDuplicatePoints: number;
    removedTangentReversals: number;
    stitchedPartCount: number;
    segmentCount: number;
    uniqueOwnedSegmentCount: number;
    sharedSegmentCount: number;
    totalLengthM: number;
    minTurnCos: number;
    zeroLengthSegments: 0;
    tangentFlips: 0;
  };
}

/** Full compiled output across all 6 approved East Taiwan provincial highway relations. */
export interface CompiledApprovedRoutes {
  routes: CompiledApprovedRoute[];
  edges: CompiledRouteEdge[];
  relationIds: number[];
  wayStats: {
    inputWayFeatures: number;
    approvedRouteWayFeatures: number;
    uniqueApprovedWays: number;
    duplicateWayRecordsRemoved: number;
    sharedWayIdsAcrossRoutes: number[];
  };
  edgeStats: {
    totalRouteSegments: number;
    uniqueEdges: number;
    sharedEdges: number;
    duplicateSegmentsCollapsed: number;
  };
}

type Pt3 = [number, number, number];

const APPROVED_ROUTE_REFS: readonly ApprovedRouteRef[] = ['9', '11', '11甲', '30'];
const WAY_ZERO_LEN_EPS_M = 1e-6;
const REL_DUPLICATE_PT_EPS_M = 0.01;
const STITCH_TOLERANCE_M = 0.5;
const TANGENT_FLIP_COS_THRESHOLD = -0.2;
const DUAL_CARRIAGEWAY_SAMPLE_STEP_M = 25;
const DUAL_CARRIAGEWAY_NEAR_THRESHOLD_M = 30;

function isApprovedRouteRef(token: string): token is ApprovedRouteRef {
  return token === '9' || token === '11' || token === '11甲' || token === '30';
}

function splitRefTokens(raw: unknown): string[] {
  const out: string[] = [];
  if (typeof raw === 'string') {
    for (const part of raw.split(';')) {
      const t = part.trim();
      if (t.length > 0) out.push(t);
    }
  } else if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string') {
        for (const sub of item.split(';')) {
          const t = sub.trim();
          if (t.length > 0) out.push(t);
        }
      }
    }
  }
  return out;
}

function parseCoordTriple(pt: unknown, context: string): Pt3 {
  if (!Array.isArray(pt) || pt.length < 3) {
    throw new Error(`Invalid [x,y,z] coordinate in ${context}`);
  }
  const x = pt[0];
  const y = pt[1];
  const z = pt[2];
  if (
    typeof x !== 'number' || typeof y !== 'number' || typeof z !== 'number' ||
    !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)
  ) {
    throw new Error(`Non-finite [x,y,z] coordinate in ${context}`);
  }
  return [x, y, z];
}

function clonePt(pt: readonly [number, number, number]): Pt3 {
  return [pt[0], pt[1], pt[2]];
}

function planarDist(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

function turnCosine(
  p0: readonly [number, number, number],
  p1: readonly [number, number, number],
  p2: readonly [number, number, number]
): number {
  const dx0 = p1[0] - p0[0];
  const dy0 = p1[1] - p0[1];
  const dx1 = p2[0] - p1[0];
  const dy1 = p2[1] - p1[1];
  const len0 = Math.hypot(dx0, dy0);
  const len1 = Math.hypot(dx1, dy1);
  if (len0 <= 0 || len1 <= 0) return -1;
  return Math.max(-1, Math.min(1, (dx0 * dx1 + dy0 * dy1) / (len0 * len1)));
}

/**
 * Parses an OSM way identifier from a positive safe integer or `"way/<digits>"` string.
 * Throws `Error` on malformed, non-positive, or unsafe values.
 */
export function parseOsmWayId(id: string | number): number {
  if (typeof id === 'number') {
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error(`Invalid numeric OSM way id: ${String(id)}`);
    return id;
  }
  if (typeof id === 'string') {
    const m = /^way\/(\d+)$/.exec(id);
    if (!m) throw new Error(`Invalid string OSM way id: "${id}"`);
    const parsed = Number(m[1]);
    if (!Number.isSafeInteger(parsed) || parsed <= 0) throw new Error(`Out-of-range OSM way id: "${id}"`);
    return parsed;
  }
  throw new Error(`Unsupported OSM way id type: ${typeof id}`);
}

function validateGeoJsonRoot(geojson: RoadsGeoJson): readonly RoadsGeoJsonFeature[] {
  if (geojson === null || typeof geojson !== 'object' || !Array.isArray(geojson.features)) {
    throw new Error('Invalid RoadsGeoJson: expected an object with a features array');
  }
  return geojson.features;
}

/**
 * Extracts all `road_way` features belonging to approved routes (`9`, `11`, `11甲`, `30`).
 * Non-approved ways are ignored completely. Approved ways must have `LineString`
 * geometry, a valid `way/<id>` identifier, and at least 2 finite `[x, y, z]` coordinates.
 */
export function extractOsmWayRecords(geojson: RoadsGeoJson): OsmWayRecord[] {
  const features = validateGeoJsonRoot(geojson);
  const records: OsmWayRecord[] = [];

  for (let i = 0; i < features.length; i++) {
    const feature = features[i];
    if (feature === null || typeof feature !== 'object') throw new Error(`Invalid feature at index ${i}`);
    const props = feature.properties;
    if (props === null || typeof props !== 'object' || props.kind !== 'road_way') continue;

    const refTokens = splitRefTokens(props.ref);
    const routeRefTokens = splitRefTokens(props.route_refs);
    const hasApproved =
      refTokens.some(isApprovedRouteRef) || routeRefTokens.some(isApprovedRouteRef);
    if (!hasApproved) continue;

    if (feature.id === undefined) throw new Error(`Approved road_way at index ${i} is missing id`);
    const osmWayId = parseOsmWayId(feature.id);
    const geom = feature.geometry;
    if (geom === null || typeof geom !== 'object' || geom.type !== 'LineString') {
      throw new Error(`Approved road_way way/${osmWayId} must have LineString geometry`);
    }
    if (!Array.isArray(geom.coordinates) || geom.coordinates.length < 2) {
      throw new Error(`Approved road_way way/${osmWayId} must have at least 2 coordinates`);
    }

    const coordinates: Pt3[] = new Array(geom.coordinates.length);
    for (let c = 0; c < geom.coordinates.length; c++) {
      coordinates[c] = parseCoordTriple(geom.coordinates[c], `way/${osmWayId}`);
    }

    const rec: OsmWayRecord = { osmWayId, coordinates };
    if (typeof props.ref === 'string') rec.ref = props.ref;
    if (typeof props.name === 'string') rec.name = props.name;
    if (routeRefTokens.length > 0) rec.routeRefs = routeRefTokens;
    if (typeof props.oneway === 'string') rec.oneway = props.oneway;
    if (typeof props.highway === 'string') rec.highway = props.highway;
    if (typeof props.bridge === 'string') rec.bridge = props.bridge;
    if (typeof props.tunnel === 'string') rec.tunnel = props.tunnel;
    if (typeof props.layer === 'string') rec.layer = props.layer;
    if (typeof props.surface === 'string') rec.surface = props.surface;
    if (typeof props.width === 'string') rec.width = props.width;
    records.push(rec);
  }
  return records;
}

function coordsEqual(a: readonly Pt3[], b: readonly Pt3[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i][0] !== b[i][0] || a[i][1] !== b[i][1] || a[i][2] !== b[i][2]) return false;
  }
  return true;
}

/**
 * Deduplicates OSM way records by `osmWayId` in first-occurrence order without mutating inputs.
 * Identical duplicate coordinate arrays collapse cleanly; differing coordinates for the same
 * `osmWayId` throw a `conflicting duplicate osmWayId` Error.
 */
export function dedupeOsmWaysByOsmWayId<T extends OsmWayRecord>(ways: readonly T[]): T[] {
  if (!Array.isArray(ways)) throw new Error('dedupeOsmWaysByOsmWayId: ways must be an array');
  const byId = new Map<number, T>();
  const out: T[] = [];

  for (let i = 0; i < ways.length; i++) {
    const way = ways[i];
    if (way === null || typeof way !== 'object') throw new Error(`Invalid way record at index ${i}`);
    if (!Number.isSafeInteger(way.osmWayId) || way.osmWayId <= 0) {
      throw new Error(`Invalid osmWayId at index ${i}: ${String(way.osmWayId)}`);
    }
    if (!Array.isArray(way.coordinates) || way.coordinates.length < 2) {
      throw new Error(`Way ${way.osmWayId} must have at least 2 coordinates`);
    }
    const clonedCoords: Pt3[] = new Array(way.coordinates.length);
    for (let c = 0; c < way.coordinates.length; c++) {
      clonedCoords[c] = parseCoordTriple(way.coordinates[c], `way/${way.osmWayId}`);
    }

    const existing = byId.get(way.osmWayId);
    if (existing !== undefined) {
      if (!coordsEqual(existing.coordinates, clonedCoords)) {
        throw new Error(`conflicting duplicate osmWayId: ${way.osmWayId}`);
      }
      continue;
    }

    const cloned: T = {
      ...way,
      coordinates: clonedCoords,
      ...(way.routeRefs !== undefined ? { routeRefs: [...way.routeRefs] } : {}),
    };
    byId.set(way.osmWayId, cloned);
    out.push(cloned);
  }
  return out;
}

function scanForStaleIds(value: unknown, pathLabel: string): void {
  if (typeof value === 'number') {
    if (STALE_RELATION_IDS.includes(value)) {
      throw new Error(`Stale relation id ${value} found at ${pathLabel}`);
    }
    return;
  }
  if (typeof value === 'string') {
    const m = /(?:^|[^0-9])(4477920|5700144)(?:$|[^0-9])/.exec(value);
    if (m) throw new Error(`Stale relation id ${m[1]} found in "${value}" at ${pathLabel}`);
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) scanForStaleIds(value[i], `${pathLabel}[${i}]`);
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      scanForStaleIds(k, `${pathLabel}.<key>`);
      scanForStaleIds(v, `${pathLabel}.${k}`);
    }
  }
}

function parseRelationIdValue(raw: unknown, context: string): number {
  if (typeof raw === 'number') {
    if (!Number.isSafeInteger(raw) || raw <= 0) throw new Error(`Invalid relation id in ${context}`);
    return raw;
  }
  if (typeof raw === 'string') {
    const m = /^(?:relation\/)?(\d+)$/.exec(raw.trim());
    if (!m) throw new Error(`Invalid string relation id in ${context}: "${raw}"`);
    const id = Number(m[1]);
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error(`Out-of-range relation id in ${context}`);
    return id;
  }
  throw new Error(`Unsupported relation id in ${context}`);
}

function extractRelationId(feature: RoadsGeoJsonFeature, index: number): number {
  const props = feature.properties;
  const hasFid = feature.id !== undefined && feature.id !== null;
  const hasPid = props !== null && typeof props === 'object' && props.relation_id !== undefined && props.relation_id !== null;
  if (!hasFid && !hasPid) throw new Error(`route_relation[${index}] missing relation_id`);
  const fid = hasFid ? parseRelationIdValue(feature.id, `feature[${index}].id`) : null;
  const pid = hasPid ? parseRelationIdValue(props.relation_id, `feature[${index}].properties.relation_id`) : null;
  if (fid !== null && pid !== null && fid !== pid) {
    throw new Error(`Mismatched relation id ${fid} vs ${pid} on feature[${index}]`);
  }
  return pid !== null ? pid : (fid as number);
}

function deriveDirectionFromName(name: string): RouteDirection {
  const hasN = name.includes('北向');
  const hasS = name.includes('南向');
  if (hasN && hasS) throw new Error(`Ambiguous direction in route relation name "${name}"`);
  return hasN ? 'N' : hasS ? 'S' : 'single';
}

function validateStrictApprovedWayGeometry(way: OsmWayRecord): void {
  const pts = way.coordinates;
  let prevUx = 0;
  let prevUy = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const dx = pts[i + 1][0] - pts[i][0];
    const dy = pts[i + 1][1] - pts[i][1];
    const len = Math.hypot(dx, dy);
    if (len < WAY_ZERO_LEN_EPS_M) {
      throw new Error(`Zero-length planar segment (${len} m) in approved way/${way.osmWayId}`);
    }
    const ux = dx / len;
    const uy = dy / len;
    if (i > 0 && prevUx * ux + prevUy * uy < TANGENT_FLIP_COS_THRESHOLD) {
      throw new Error(`Tangent reversal in approved way/${way.osmWayId}`);
    }
    prevUx = ux;
    prevUy = uy;
  }
}

function dropNearDuplicates(pts: readonly Pt3[]): { points: Pt3[]; removed: number } {
  if (pts.length === 0) return { points: [], removed: 0 };
  const out: Pt3[] = [clonePt(pts[0])];
  let removed = 0;
  for (let i = 1; i < pts.length; i++) {
    if (planarDist(out[out.length - 1], pts[i]) < REL_DUPLICATE_PT_EPS_M) removed++;
    else out.push(clonePt(pts[i]));
  }
  return { points: out, removed };
}

function assertCleanPolyline(pts: readonly Pt3[], relationId: number): void {
  if (pts.length < 2) throw new Error(`Relation ${relationId} polyline has < 2 vertices`);
  for (let i = 0; i < pts.length - 1; i++) {
    if (planarDist(pts[i], pts[i + 1]) < REL_DUPLICATE_PT_EPS_M) {
      throw new Error(`Relation ${relationId} retains sub-centimetre segment after cleanup`);
    }
  }
  for (let i = 1; i < pts.length - 1; i++) {
    if (!(turnCosine(pts[i - 1], pts[i], pts[i + 1]) > TANGENT_FLIP_COS_THRESHOLD)) {
      throw new Error(`Relation ${relationId} retains tangent reversal after cleanup`);
    }
  }
}

function cleanRelationPart(
  rawPart: readonly Pt3[],
  relationId: number
): { points: Pt3[]; removedDuplicatePoints: number; removedTangentReversals: number } {
  const init = dropNearDuplicates(rawPart);
  let pts = init.points;
  let removedDuplicatePoints = init.removed;
  let removedTangentReversals = 0;

  let changed = true;
  while (changed && pts.length >= 3) {
    changed = false;
    for (let i = 1; i < pts.length - 1; i++) {
      if (turnCosine(pts[i - 1], pts[i], pts[i + 1]) <= TANGENT_FLIP_COS_THRESHOLD) {
        pts.splice(i, 1);
        removedTangentReversals++;
        const reDedup = dropNearDuplicates(pts);
        pts = reDedup.points;
        removedDuplicatePoints += reDedup.removed;
        changed = true;
        break;
      }
    }
  }
  if (pts.length < 2) throw new Error(`Relation ${relationId} part collapsed below 2 points`);
  assertCleanPolyline(pts, relationId);
  return { points: pts, removedDuplicatePoints, removedTangentReversals };
}

function reversePart(pts: readonly Pt3[]): Pt3[] {
  const out: Pt3[] = new Array(pts.length);
  for (let i = 0; i < pts.length; i++) out[i] = clonePt(pts[pts.length - 1 - i]);
  return out;
}

function tryJoinChains(left: readonly Pt3[], right: readonly Pt3[]): Pt3[] | null {
  const tail = left[left.length - 1];
  const head = right[0];
  const gap = planarDist(tail, head);
  if (gap > STITCH_TOLERANCE_M) return null;

  const prev = left[left.length - 2];
  const next = right[1];

  if (gap < REL_DUPLICATE_PT_EPS_M) {
    if (planarDist(tail, next) < REL_DUPLICATE_PT_EPS_M) return null;
    if (turnCosine(prev, tail, next) <= TANGENT_FLIP_COS_THRESHOLD) return null;
    return [...left.map(clonePt), ...right.slice(1).map(clonePt)];
  }
  if (
    turnCosine(prev, tail, head) > TANGENT_FLIP_COS_THRESHOLD &&
    turnCosine(tail, head, next) > TANGENT_FLIP_COS_THRESHOLD
  ) {
    return [...left.map(clonePt), ...right.map(clonePt)];
  }
  if (
    planarDist(tail, next) >= REL_DUPLICATE_PT_EPS_M &&
    turnCosine(prev, tail, next) > TANGENT_FLIP_COS_THRESHOLD
  ) {
    return [...left.map(clonePt), ...right.slice(1).map(clonePt)];
  }
  return null;
}

function stitchRelationParts(
  cleanedParts: readonly Pt3[][],
  relationId: number
): { polylines: Pt3[][]; stitchedPartCount: number } {
  const n = cleanedParts.length;
  const used = new Uint8Array(n);
  const polylines: Pt3[][] = [];

  for (let seed = 0; seed < n; seed++) {
    if (used[seed] !== 0) continue;
    used[seed] = 1;
    let chain = cleanedParts[seed].map(clonePt);
    let extended = true;

    while (extended) {
      extended = false;
      // Order: (0) tail + part forward, (1) tail + part reversed, (2) part forward + head, (3) part reversed + head
      for (let mode = 0; mode < 4 && !extended; mode++) {
        for (let j = 0; j < n; j++) {
          if (used[j] !== 0) continue;
          const part = cleanedParts[j];
          const joined =
            mode === 0
              ? tryJoinChains(chain, part)
              : mode === 1
                ? planarDist(chain[chain.length - 1], part[part.length - 1]) <= STITCH_TOLERANCE_M
                  ? tryJoinChains(chain, reversePart(part))
                  : null
                : mode === 2
                  ? tryJoinChains(part, chain)
                  : planarDist(part[0], chain[0]) <= STITCH_TOLERANCE_M
                    ? tryJoinChains(reversePart(part), chain)
                    : null;
          if (joined !== null) {
            chain = joined;
            used[j] = 1;
            extended = true;
            break;
          }
        }
      }
    }
    assertCleanPolyline(chain, relationId);
    polylines.push(chain);
  }
  return { polylines, stitchedPartCount: n - polylines.length };
}

function fmtCm(v: number): string {
  const q = Math.round(v * 100) / 100;
  return (q === 0 ? 0 : q).toFixed(2);
}

function canonicalPlanarEdgeKey(a: readonly [number, number, number], b: readonly [number, number, number]): string {
  const pa = `${fmtCm(a[0])}|${fmtCm(a[1])}`;
  const pb = `${fmtCm(b[0])}|${fmtCm(b[1])}`;
  return pa <= pb ? `${pa}>${pb}` : `${pb}>${pa}`;
}

function pointToSegDistSq(
  px: number, py: number, ax: number, ay: number, dx: number, dy: number, invLenSq: number
): number {
  const t = invLenSq > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) * invLenSq)) : 0;
  const qx = ax + t * dx - px;
  const qy = ay + t * dy - py;
  return qx * qx + qy * qy;
}

function computeDualCarriagewayStats(
  polylinesA: readonly Pt3[][],
  polylinesB: readonly Pt3[][],
  pairedRelationId: number
): { pairedRelationId: number; medianSeparationM: number; pairedFractionUnder30m: number } {
  const segAx: number[] = [];
  const segAy: number[] = [];
  const segDx: number[] = [];
  const segDy: number[] = [];
  const segStartS: number[] = [];
  const segLen: number[] = [];
  let totalA = 0;

  for (const poly of polylinesA) {
    for (let i = 0; i < poly.length - 1; i++) {
      const ax = poly[i][0];
      const ay = poly[i][1];
      const dx = poly[i + 1][0] - ax;
      const dy = poly[i + 1][1] - ay;
      const len = Math.hypot(dx, dy);
      if (len > 0) {
        segAx.push(ax); segAy.push(ay); segDx.push(dx); segDy.push(dy);
        segStartS.push(totalA); segLen.push(len);
        totalA += len;
      }
    }
  }

  let countB = 0;
  for (const poly of polylinesB) countB += Math.max(0, poly.length - 1);
  if (segLen.length === 0 || countB === 0) {
    throw new Error(`Paired relation ${pairedRelationId} has empty geometry`);
  }

  const bAx: number[] = new Array(countB);
  const bAy: number[] = new Array(countB);
  const bDx: number[] = new Array(countB);
  const bDy: number[] = new Array(countB);
  const bInvLenSq: number[] = new Array(countB);
  const bMinX: number[] = new Array(countB);
  const bMaxX: number[] = new Array(countB);
  const bMinY: number[] = new Array(countB);
  const bMaxY: number[] = new Array(countB);

  let bi = 0;
  for (const poly of polylinesB) {
    for (let i = 0; i < poly.length - 1; i++) {
      const ax = poly[i][0]; const ay = poly[i][1];
      const bx = poly[i + 1][0]; const by = poly[i + 1][1];
      const dx = bx - ax; const dy = by - ay;
      const lenSq = dx * dx + dy * dy;
      bAx[bi] = ax; bAy[bi] = ay; bDx[bi] = dx; bDy[bi] = dy;
      bInvLenSq[bi] = lenSq > 0 ? 1 / lenSq : 0;
      bMinX[bi] = ax < bx ? ax : bx; bMaxX[bi] = ax > bx ? ax : bx;
      bMinY[bi] = ay < by ? ay : by; bMaxY[bi] = ay > by ? ay : by;
      bi++;
    }
  }

  const targets: number[] = [];
  for (let s = 0; s < totalA; s += DUAL_CARRIAGEWAY_SAMPLE_STEP_M) targets.push(s);
  if (targets.length === 0 || totalA - targets[targets.length - 1] > 1e-6) targets.push(totalA);

  const distances: number[] = new Array(targets.length);
  let cur = 0;
  let hintB = 0;
  let under30 = 0;

  for (let k = 0; k < targets.length; k++) {
    const ts = targets[k];
    while (cur < segLen.length - 1 && segStartS[cur] + segLen[cur] < ts) cur++;
    const t = Math.max(0, Math.min(1, (ts - segStartS[cur]) / segLen[cur]));
    const px = segAx[cur] + t * segDx[cur];
    const py = segAy[cur] + t * segDy[cur];

    let bestSq = pointToSegDistSq(px, py, bAx[hintB], bAy[hintB], bDx[hintB], bDy[hintB], bInvLenSq[hintB]);
    let bestD = Math.sqrt(bestSq);
    for (let j = 0; j < countB; j++) {
      if (py < bMinY[j] - bestD || py > bMaxY[j] + bestD || px < bMinX[j] - bestD || px > bMaxX[j] + bestD) continue;
      const dSq = pointToSegDistSq(px, py, bAx[j], bAy[j], bDx[j], bDy[j], bInvLenSq[j]);
      if (dSq < bestSq) {
        bestSq = dSq; bestD = Math.sqrt(dSq); hintB = j;
      }
    }
    distances[k] = bestD;
    if (bestD <= DUAL_CARRIAGEWAY_NEAR_THRESHOLD_M) under30++;
  }

  distances.sort((a, b) => a - b);
  const m = distances.length;
  const medianSeparationM = (m & 1) === 1 ? distances[(m - 1) >> 1] : 0.5 * (distances[(m >> 1) - 1] + distances[m >> 1]);
  return { pairedRelationId, medianSeparationM, pairedFractionUnder30m: under30 / m };
}

/**
 * Strictly validates, cleans, stitches, and deduplicates the 6 approved East Taiwan
 * provincial highway route relations (`4477904`, `4477919`, `5699018`, `5700143`,
 * `6129074`, `3899211`) and their underlying `road_way` features.
 */
export function compileApprovedRoutes(geojson: RoadsGeoJson): CompiledApprovedRoutes {
  const features = validateGeoJsonRoot(geojson);
  let inputWayFeatures = 0;
  const relationFeatureById = new Map<number, RoadsGeoJsonFeature>();

  for (let i = 0; i < features.length; i++) {
    const feature = features[i];
    if (feature === null || typeof feature !== 'object') throw new Error(`Invalid feature at index ${i}`);
    if (feature.id !== undefined) scanForStaleIds(feature.id, `features[${i}].id`);
    if (feature.properties !== null && feature.properties !== undefined) {
      if (typeof feature.properties !== 'object') throw new Error(`Invalid properties on feature[${i}]`);
      scanForStaleIds(feature.properties, `features[${i}].properties`);
      if (feature.properties.kind === 'road_way') {
        inputWayFeatures++;
      } else if (feature.properties.kind === 'route_relation') {
        const relId = extractRelationId(feature, i);
        if (APPROVED_RELATION_META[relId] === undefined) throw new Error(`Unapproved route_relation id: ${relId}`);
        if (relationFeatureById.has(relId)) throw new Error(`Duplicate route_relation id: ${relId}`);
        relationFeatureById.set(relId, feature);
      }
    }
  }

  for (const expectedId of APPROVED_RELATION_IDS) {
    if (!relationFeatureById.has(expectedId)) {
      throw new Error(`Missing required approved route_relation id: ${expectedId}`);
    }
  }

  const extractedWays = extractOsmWayRecords(geojson);
  const rawSeenWayIds = new Set<number>();
  for (const w of extractedWays) {
    if (rawSeenWayIds.has(w.osmWayId)) {
      throw new Error(`Duplicate raw approved-route osm_way_id: ${w.osmWayId}`);
    }
    rawSeenWayIds.add(w.osmWayId);
  }

  const dedupedWays = dedupeOsmWaysByOsmWayId(extractedWays);
  const duplicateWayRecordsRemoved = extractedWays.length - dedupedWays.length;

  const wayIdsByRef = new Map<ApprovedRouteRef, Set<number>>();
  for (const rRef of APPROVED_ROUTE_REFS) wayIdsByRef.set(rRef, new Set<number>());

  for (const way of dedupedWays) {
    validateStrictApprovedWayGeometry(way);
    const matched = new Set<ApprovedRouteRef>();
    for (const tok of splitRefTokens(way.ref)) if (isApprovedRouteRef(tok)) matched.add(tok);
    if (way.routeRefs !== undefined) {
      for (const rawTok of way.routeRefs) {
        const tok = rawTok.trim();
        if (isApprovedRouteRef(tok)) matched.add(tok);
      }
    }
    for (const rRef of matched) wayIdsByRef.get(rRef)?.add(way.osmWayId);
  }

  const membershipCount = new Map<number, number>();
  for (const rRef of APPROVED_ROUTE_REFS) {
    const rSet = wayIdsByRef.get(rRef);
    if (rSet !== undefined) for (const wid of rSet) {
      membershipCount.set(wid, (membershipCount.get(wid) ?? 0) + 1);
    }
  }
  const sharedWaySet = new Set<number>();
  for (const [wid, cnt] of membershipCount.entries()) if (cnt >= 2) sharedWaySet.add(wid);
  const sharedWayIdsAcrossRoutes = Array.from(sharedWaySet).sort((a, b) => a - b);

  const edges: CompiledRouteEdge[] = [];
  const edgeByKey = new Map<string, CompiledRouteEdge>();
  const routes: CompiledApprovedRoute[] = [];
  let totalRouteSegments = 0;

  for (const relationId of APPROVED_RELATION_IDS) {
    const meta = APPROVED_RELATION_META[relationId];
    const feature = relationFeatureById.get(relationId) as RoadsGeoJsonFeature;
    const props = feature.properties as Record<string, unknown>;

    if (typeof props.ref !== 'string' || props.ref.trim() !== meta.routeRef) {
      throw new Error(`Relation ${relationId} ref "${String(props.ref)}" !== "${meta.routeRef}"`);
    }
    if (typeof props.name !== 'string' || props.name.trim().length === 0) {
      throw new Error(`Relation ${relationId} missing valid string name`);
    }
    const name = props.name;
    const derivedDir = deriveDirectionFromName(name);
    if (derivedDir !== meta.direction) {
      throw new Error(`Relation ${relationId} ("${name}") direction "${derivedDir}" !== "${meta.direction}"`);
    }

    const geom = feature.geometry;
    if (geom === null || typeof geom !== 'object') throw new Error(`Relation ${relationId} missing geometry`);

    const rawParts: Pt3[][] = [];
    if (geom.type === 'LineString') {
      if (!Array.isArray(geom.coordinates) || geom.coordinates.length < 2) {
        throw new Error(`Relation ${relationId} LineString must have >= 2 points`);
      }
      rawParts.push(geom.coordinates.map((c: unknown) => parseCoordTriple(c, `relation/${relationId}`)));
    } else if (geom.type === 'MultiLineString') {
      if (!Array.isArray(geom.coordinates) || geom.coordinates.length === 0) {
        throw new Error(`Relation ${relationId} MultiLineString must have >= 1 part`);
      }
      for (let p = 0; p < geom.coordinates.length; p++) {
        const rc = geom.coordinates[p];
        if (!Array.isArray(rc) || rc.length < 2) {
          throw new Error(`Relation ${relationId} part ${p} must have >= 2 points`);
        }
        rawParts.push(rc.map((c: unknown) => parseCoordTriple(c, `relation/${relationId}[${p}]`)));
      }
    } else {
      throw new Error(`Relation ${relationId} unsupported geometry type "${geom.type}"`);
    }

    const inputParts = rawParts.length;
    let inputPoints = 0;
    let removedDuplicatePoints = 0;
    let removedTangentReversals = 0;
    const cleanedParts: Pt3[][] = new Array(inputParts);

    for (let p = 0; p < inputParts; p++) {
      inputPoints += rawParts[p].length;
      const cl = cleanRelationPart(rawParts[p], relationId);
      cleanedParts[p] = cl.points;
      removedDuplicatePoints += cl.removedDuplicatePoints;
      removedTangentReversals += cl.removedTangentReversals;
    }

    const stitched = stitchRelationParts(cleanedParts, relationId);
    const polylines = stitched.polylines;
    let outputPoints = 0;
    let segmentCount = 0;
    let uniqueOwnedSegmentCount = 0;
    let totalLengthM = 0;
    let minTurnCos = 1;
    let hasTriple = false;

    const ownedPolylines: Pt3[][] = [];
    const edgeKeysPerPolyline: string[][] = new Array(polylines.length);
    const edgeKeys: string[] = [];

    for (let p = 0; p < polylines.length; p++) {
      const poly = polylines[p];
      outputPoints += poly.length;
      const polyKeys: string[] = new Array(poly.length - 1);
      let ownedRun: Pt3[] = [];

      for (let i = 1; i < poly.length - 1; i++) {
        const cos = turnCosine(poly[i - 1], poly[i], poly[i + 1]);
        if (!hasTriple || cos < minTurnCos) {
          minTurnCos = cos;
          hasTriple = true;
        }
      }

      for (let i = 0; i < poly.length - 1; i++) {
        const ptA = poly[i];
        const ptB = poly[i + 1];
        totalLengthM += planarDist(ptA, ptB);
        segmentCount++;
        totalRouteSegments++;

        const key = canonicalPlanarEdgeKey(ptA, ptB);
        polyKeys[i] = key;
        edgeKeys.push(key);

        let edge = edgeByKey.get(key);
        let firstSeen = false;
        if (edge === undefined) {
          edge = {
            key,
            a: clonePt(ptA),
            b: clonePt(ptB),
            ownerRelationIds: [relationId],
            primaryRelationId: relationId,
            routeRefs: [meta.routeRef],
            shared: false,
          };
          edgeByKey.set(key, edge);
          edges.push(edge);
          firstSeen = true;
        } else {
          if (!edge.ownerRelationIds.includes(relationId)) {
            edge.ownerRelationIds.push(relationId);
            if (!edge.routeRefs.includes(meta.routeRef)) edge.routeRefs.push(meta.routeRef);
          }
          edge.shared = edge.ownerRelationIds.length > 1;
        }

        if (firstSeen && edge.primaryRelationId === relationId) {
          uniqueOwnedSegmentCount++;
          if (ownedRun.length === 0) ownedRun.push(clonePt(ptA), clonePt(ptB));
          else ownedRun.push(clonePt(ptB));
        } else if (ownedRun.length >= 2) {
          ownedPolylines.push(ownedRun);
          ownedRun = [];
        }
      }

      if (ownedRun.length >= 2) ownedPolylines.push(ownedRun);
      edgeKeysPerPolyline[p] = polyKeys;
    }

    const refSet = wayIdsByRef.get(meta.routeRef);
    const wayIds: number[] = refSet !== undefined ? Array.from(refSet).sort((a, b) => a - b) : [];
    const sharedWayIds = wayIds.filter((wid) => sharedWaySet.has(wid));

    routes.push({
      relationId,
      routeRef: meta.routeRef,
      direction: meta.direction,
      name,
      pairedRelationId: meta.pairedRelationId,
      polylines,
      ownedPolylines,
      edgeKeysPerPolyline,
      edgeKeys,
      wayIds,
      sharedWayIds,
      dualCarriageway: null,
      stats: {
        inputParts,
        outputParts: polylines.length,
        inputPoints,
        outputPoints,
        removedDuplicatePoints,
        removedTangentReversals,
        stitchedPartCount: stitched.stitchedPartCount,
        segmentCount,
        uniqueOwnedSegmentCount,
        sharedSegmentCount: segmentCount - uniqueOwnedSegmentCount,
        totalLengthM,
        minTurnCos: hasTriple ? minTurnCos : 1,
        zeroLengthSegments: 0,
        tangentFlips: 0,
      },
    });
  }

  const routeById = new Map<number, CompiledApprovedRoute>();
  for (const r of routes) routeById.set(r.relationId, r);
  for (const r of routes) {
    if (r.pairedRelationId !== null) {
      const paired = routeById.get(r.pairedRelationId);
      if (paired === undefined) throw new Error(`Missing paired route ${r.pairedRelationId}`);
      r.dualCarriageway = computeDualCarriagewayStats(r.polylines, paired.polylines, r.pairedRelationId);
    }
  }

  let sharedEdges = 0;
  for (const e of edges) if (e.shared) sharedEdges++;

  return {
    routes,
    edges,
    relationIds: [...APPROVED_RELATION_IDS],
    wayStats: {
      inputWayFeatures,
      approvedRouteWayFeatures: extractedWays.length,
      uniqueApprovedWays: dedupedWays.length,
      duplicateWayRecordsRemoved,
      sharedWayIdsAcrossRoutes,
    },
    edgeStats: {
      totalRouteSegments,
      uniqueEdges: edges.length,
      sharedEdges,
      duplicateSegmentsCollapsed: totalRouteSegments - edges.length,
    },
  };
}
