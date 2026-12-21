/**
 * Taiwan Truck Simulator — Phase 16 WP16.2 Part A (`pkg-16.2-osm-road-prism`)
 * Asymmetric cut/fill road-prism, coastal seawall, waterway bridge/culvert,
 * and Gate 1b 玉長隧道 (Yuchang) horseshoe-arch portal geometry + ordered raster stamps.
 *
 * Coordinate & rendering conventions:
 * - Game world space uses `(X, Y, Z)` metres with `(X, Z)` horizontal and `Y` up
 *   (`OCEAN_PLANE_Y = 0`).
 * - Waterway input polylines and portal anchor specs are in EPSG:3826 local planar
 *   metres `(gisX, gisY)` and intersect against station `(gisX, gisY)` segments.
 * - Coastline polylines / `shoreDistanceAt` are in game-space `(gameX, gameZ)` metres;
 *   coastal seawall trigger (`<= 55 m`) is strictly evaluated in game space on `台11`.
 * - Shared material budget is strictly capped to 2 materials (`civilConcrete`,
 *   `shotcreteDrain`) and merged scene-wide into `<= 8` (hard ceiling `<= 12`) meshes.
 * - Raster stamp stage ordering:
 *     anamorphic -> paddyBench -> roadbedClearance -> waterwayRecess -> portalCutout -> slopeLimit
 *   with `lockedMask` protecting stamped cells during final `slopeLimit` relaxation.
 *
 * Browser-safe pure TypeScript: zero runtime or type imports, zero external dependencies.
 */

/** Shared material slot identifier (strictly capped to two shared materials). */
export type PrismMaterial = 'civilConcrete' | 'shotcreteDrain';

/** Canonical ordered list of shared road-prism material names. */
export const PRISM_MATERIALS: readonly PrismMaterial[] = ['civilConcrete', 'shotcreteDrain'];

/** Strict uphill cut classification threshold above `roadY` (metres). */
export const CUT_TRIGGER_M = 1.2;
/** Strict downhill fill classification threshold below `roadY` (metres). */
export const FILL_TRIGGER_M = 1.0;
/** Battered concrete cut retaining-wall horizontal run per vertical rise (1V : 0.3H). */
export const CUT_WALL_SLOPE_H_PER_V = 0.3;
/** Maximum vertical height of the battered cut retaining wall before benching (metres). */
export const CUT_WALL_MAX_HEIGHT_M = 8.0;
/** Vegetated upper cut-bench slope angle above the 8 m wall (degrees). */
export const CUT_BENCH_SLOPE_DEG = 35;
/** Downhill fill embankment horizontal run per vertical drop (1V : 1.5H). */
export const FILL_SLOPE_H_PER_V = 1.5;
/** Half-width of paved carriageway from centerline (metres). */
export const ROADBED_HALF_WIDTH_M = 4.0;
/** Half-width to outer shoulder edge from centerline (metres). */
export const SHOULDER_HALF_WIDTH_M = 5.0;
/** Top width of uphill cut concrete V-ditch (metres). */
export const DITCH_TOP_WIDTH_M = 0.9;
/** Invert depth of uphill cut concrete V-ditch below `roadY` (metres). */
export const DITCH_DEPTH_M = 0.45;
/** Top rail elevation of downhill W-beam guardrail above `roadY` (metres). */
export const GUARDRAIL_TOP_HEIGHT_M = 0.72;
/** Maximum game-space shoreline distance triggering `台11` coastal seawall override (metres). */
export const SEAWALL_DISTANCE_M = 55.0;
/** Submerged concrete footing elevation of `台11` coastal seawall (metres, relative to Y=0 sea). */
export const SEAWALL_FOOTING_Y_M = -1.2;
/** Wave-return parapet height above `roadY` on `台11` seawall sections (metres). */
export const SEAWALL_PARAPET_HEIGHT_M = 0.80;
/** Top crest thickness of `台11` seawall wave parapet (metres). */
export const SEAWALL_PARAPET_TOP_WIDTH_M = 0.45;
/** Mandatory sub-roadbed terrain clearance depression below `roadY` (metres). */
export const ROADBED_CLEARANCE_M = 0.38;
/** Minimum permitted waterway recess depth below deck/culvert road surface (metres). */
export const WATERWAY_RECESS_MIN_M = 2.5;
/** Maximum permitted waterway recess depth below deck/culvert road surface (metres). */
export const WATERWAY_RECESS_MAX_M = 4.0;
/** Stream (`secondary` width class) box-culvert bed recess depth below `deckY` (metres). */
export const STREAM_RECESS_M = 2.8;
/** River (`primary` width class) bridge-deck channel recess depth below `deckY` (metres). */
export const RIVER_RECESS_M = 3.8;
/** Stream (`secondary` width class) box-culvert clear opening span along route (metres). */
export const STREAM_OPENING_SPAN_M = 8.0;
/** River (`primary` width class) bridge-deck clear opening span along route (metres). */
export const RIVER_OPENING_SPAN_M = 18.0;
/** Locked Gate 1b 玉長隧道 portal clear horseshoe opening width (metres). */
export const PORTAL_CLEAR_WIDTH_M = 10.8;
/** Locked Gate 1b 玉長隧道 portal clear crown height above road surface (metres). */
export const PORTAL_CLEAR_CROWN_HEIGHT_M = 6.85;
/** Locked Gate 1b 玉長隧道 concrete arch collar radial thickness (metres). */
export const PORTAL_COLLAR_THICKNESS_M = 0.85;
/** Locked Gate 1b portal collar forward reveal at curb level `y=0` (metres). */
export const PORTAL_REVEAL_CURB_M = 1.2;
/** Locked Gate 1b portal collar forward reveal at crown level `y=6.85` (metres). */
export const PORTAL_REVEAL_CROWN_M = 0.4;
/** Locked Gate 1b backfilled grass berm flank slope (1V : 1.7H, zero wing-walls). */
export const PORTAL_BERM_SLOPE_H_PER_V = 1.7;
/** Locked Gate 1b radial grass berm apron reach beyond arch opening half-width (metres). */
export const PORTAL_BERM_RADIAL_M = 6.5;
/** Portal bore terrain cutout depth inward along station tangent (metres). */
export const PORTAL_CUTOUT_DEPTH_M = 6.0;
/** Default contiguous game-arc chunk length for regional prism buffers (metres). */
export const DEFAULT_CHUNK_LENGTH_M = 2000;
/** Canonical deterministic terrain raster modification pipeline order. */
export const RASTER_STAGE_ORDER: readonly string[] = [
  'anamorphic', 'paddyBench', 'roadbedClearance', 'waterwayRecess', 'portalCutout', 'slopeLimit',
];

/** Input corridor profile station consumed by the road prism builder. */
export interface PrismProfileStation {
  index: number;
  chainIndex: number;
  chainStationIndex: number;
  gisX: number;
  gisY: number;
  gisZ: number;
  gameX: number;
  gameZ: number;
  terrainY: number;
  landFraction: number;
  roadY: number;
  sGameM: number;
  sGisM: number;
}

/** Input corridor profile for a single highway relation. */
export interface PrismRoadProfile {
  relationId: number;
  routeRef: string;
  direction?: string;
  stations: readonly PrismProfileStation[];
}

/** Side-offset game-space projected terrain sampler for cut/fill classification. */
export interface PrismTerrainSampler {
  sampleTerrainY(gameX: number, gameZ: number, footprintM: number): { heightM: number; landFraction: number };
}

/** Game-space coastline geometry and/or distance oracle for `台11` seawall detection. */
export interface PrismCoastlineInput {
  polylines?: ReadonlyArray<ReadonlyArray<readonly [number, number]>>;
  shoreDistanceAt?: (gameX: number, gameZ: number) => number;
}

/** EPSG:3826 local planar waterway centerline feature from `waterways_3826.geojson`. */
export interface PrismWaterwayInput {
  id: string;
  waterway: 'river' | 'stream' | 'canal' | 'ditch' | string;
  name?: string;
  coordinates: ReadonlyArray<readonly [number, number]>;
  intermittent?: string;
  tunnel?: string;
}

/** Tunnel portal placement specification in EPSG:3826 local planar metres. */
export interface TunnelPortalSpec {
  id: string;
  routeRef: string;
  gisX: number;
  gisY: number;
  direction?: 'west' | 'east' | string;
  searchToleranceM?: number;
}

/** Row-major game-space heightfield raster grid targeted by prism stamps. */
export interface RoadRasterGrid {
  heights: Float32Array;
  cols: number;
  rows: number;
  cellM: number;
  originX: number;
  originZ: number;
}

/** Cross-section profile vertex at positive outward lateral offset from centerline. */
export interface PrismSidePoint {
  lateralM: number;
  y: number;
}

/** Solved per-side cross-section classification and metric descriptor at a station. */
export interface PrismSideSection {
  side: 'left' | 'right';
  mode: 'flat' | 'cut' | 'fill';
  terrainY: number;
  points: PrismSidePoint[];
  cutHeightM: number;
  wallHeightM: number;
  wallBatterH: number;
  benchHeightM: number;
  benchRunM: number;
  ditchDepthM: number;
  fillDepthM: number;
  fillRunM: number;
  fillSlopeHPerV: number;
  guardrailTopY: number | null;
  seawall: {
    distanceM: number;
    footingY: number;
    parapetTopY: number;
    parapetTopWidthM: number;
    minY: number;
  } | null;
}

/** Solved asymmetric left/right cross-section descriptor for a station. */
export interface PrismStationSection {
  stationIndex: number;
  chainIndex: number;
  chainStationIndex: number;
  routeRef: string;
  gameX: number;
  gameZ: number;
  roadY: number;
  tangentX: number;
  tangentZ: number;
  left: PrismSideSection;
  right: PrismSideSection;
  waterwayCrossingId: string | null;
}

/** Detected road-waterway intersection with derived width class and span geometry. */
export interface WaterwayCrossing {
  id: string;
  chainIndex: number;
  stationIndex: number;
  arcFraction: number;
  gisX: number;
  gisY: number;
  gameX: number;
  gameZ: number;
  waterwayId: string;
  waterway: string;
  name?: string;
  widthClass: 'primary' | 'secondary' | 'tertiary' | 'minor';
  widthClassRank: 1 | 2 | 3 | 4;
  qualifies: boolean;
  structure: 'bridge_deck' | 'box_culvert' | 'none';
  openingSpanM: number;
  recessDepthM: number;
  deckY: number;
  bedY: number;
  spanStationStart: number;
  spanStationEnd: number;
}

/** Indexed heightfield raster modification stamp for a specific pipeline stage. */
export interface RasterStamp {
  kind: 'anamorphic' | 'paddyBench' | 'roadbedClearance' | 'waterwayRecess' | 'portalCutout';
  label: string;
  mode: 'set' | 'clampMax' | 'cutout';
  locked: boolean;
  cells: Uint32Array;
  targetY: Float32Array;
}

/** Per-chunk, per-material geometry buffer before scene-wide material batching. */
export interface PrismChunkBuffer {
  chunkId: string;
  material: PrismMaterial;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  vertexCount: number;
  triangleCount: number;
  bounds: { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number };
}

/** Merged regional/scene-wide mesh buffer for a single shared material slot. */
export interface MergedPrismMesh {
  meshIndex: number;
  material: PrismMaterial;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  vertexCount: number;
  triangleCount: number;
  bounds: { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number };
  sourceChunkIds: string[];
}

/** Result of merging per-chunk prism buffers into bounded draw-call meshes. */
export interface MergedPrismResult {
  materials: PrismMaterial[];
  materialCount: number;
  meshCount: number;
  meshes: MergedPrismMesh[];
  stats: {
    inputBuffers: number;
    inputVertices: number;
    inputTriangles: number;
    outputVertices: number;
    outputTriangles: number;
  };
}

/** Built 3D horseshoe portal collar, sloped grass berm, and exact planar cutout mask. */
export interface PortalBuildInfo {
  id: string;
  routeRef: string;
  stationIndex: number;
  chainIndex: number;
  gameX: number;
  gameZ: number;
  roadY: number;
  tangentX: number;
  tangentZ: number;
  clearWidthM: 10.8;
  clearCrownHeightM: 6.85;
  collarThicknessM: 0.85;
  revealAtCurbM: 1.2;
  revealAtCrownM: 0.4;
  bermSlopeHPerV: 1.7;
  bermRadialM: 6.5;
  wingWallCount: 0;
  collarMaterial: 'civilConcrete';
  bermMaterial: 'shotcreteDrain';
  cutoutMask: {
    originX: number;
    originZ: number;
    cols: number;
    rows: number;
    cellM: number;
    mask: Uint8Array;
  };
  cutoutStamp: RasterStamp;
}

/** Request payload for building road prisms, seawalls, crossings, portals, and stamps. */
export interface PrismBuildRequest {
  profiles: readonly PrismRoadProfile[];
  terrain: PrismTerrainSampler;
  rasterGrid: RoadRasterGrid;
  coastline?: PrismCoastlineInput;
  waterways?: readonly PrismWaterwayInput[];
  portals?: readonly TunnelPortalSpec[];
  serviceFlags?: {
    cutFill?: boolean;
    seawall?: boolean;
    waterwaySpans?: boolean;
    portals?: boolean;
  };
  chunkLengthM?: number;
  classifyOffsetM?: number;
  terrainFootprintM?: number;
}

/** Complete built road-prism package output including merged meshes and raster stamps. */
export interface BuiltRoadPrisms {
  chunkBuffers: PrismChunkBuffer[];
  sections: PrismStationSection[];
  crossings: WaterwayCrossing[];
  seawallSpans: Array<{
    chainIndex: number;
    routeRef: string;
    startStationIndex: number;
    endStationIndex: number;
    minY: number;
    maxDistanceM: number;
  }>;
  portals: PortalBuildInfo[];
  rasterStamps: RasterStamp[];
  merged: MergedPrismResult;
  stats: {
    profileCount: number;
    chunkCount: number;
    chunkBufferCount: number;
    vertexCount: number;
    triangleCount: number;
    cutSideCount: number;
    fillSideCount: number;
    flatSideCount: number;
    seawallStationCount: number;
    qualifyingCrossings: number;
    nonQualifyingCrossings: number;
    portalCount: number;
    stampCount: number;
    materialNames: string[];
    materialCount: number;
    meshCount: number;
  };
}

/** Request payload for deterministic stage-ordered raster stamp application and slope clamp. */
export interface ApplyRasterStampsRequest {
  grid: RoadRasterGrid;
  stamps: readonly RasterStamp[];
  lockedMask?: Uint8Array;
  cutoutMask?: Uint8Array;
  slopeLimit?: {
    maxSlopeTan: number;
    enforce: (grid: Float32Array, lockedMask: Uint8Array, cellM: number, maxSlopeTan: number) => void;
  };
}

/** Result summary of applying stage-ordered raster stamps and optional slope limiting. */
export interface ApplyRasterStampsResult {
  appliedStages: string[];
  lockedMask: Uint8Array;
  cutoutMask: Uint8Array;
  lockedCells: number;
  cutoutCells: number;
}

const TAN_CUT_BENCH = Math.tan((CUT_BENCH_SLOPE_DEG * Math.PI) / 180);
const GUARDRAIL_BOTTOM_OFFSET_M = 0.42;
const GUARDRAIL_INNER_LAT_M = 5.0;
const GUARDRAIL_OUTER_LAT_M = 5.08;
const SEAWALL_TOE_APRON_WIDTH_M = 0.60;
const CROSSING_MERGE_ARC_M = 15.0;
const PORTAL_COLLAR_BACK_V_M = 0.0;
const PORTAL_BERM_BACK_V_M = 2.0;
const DEFAULT_CLASSIFY_OFFSET_M = 6.0;
const DEFAULT_TERRAIN_FOOTPRINT_M = 40.0;
const DEFAULT_PORTAL_SEARCH_TOL_M = 150.0;
const DEFAULT_MAX_MESHES = 8;
const WATERWAY_GRID_CELL_M = 500;

type Vec3 = [number, number, number];
type Vec2 = [number, number];

interface GeometryAccumulator {
  pos: number[];
  nrm: number[];
  uv: number[];
  idx: number[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

function createAcc(): GeometryAccumulator {
  return {
    pos: [], nrm: [], uv: [], idx: [],
    minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity,
  };
}

function pushVert(acc: GeometryAccumulator, p: Vec3, n: Vec3, t: Vec2): number {
  const vIdx = acc.pos.length / 3;
  const px = Math.fround(p[0]);
  const py = Math.fround(p[1]);
  const pz = Math.fround(p[2]);
  acc.pos.push(px, py, pz);
  acc.nrm.push(Math.fround(n[0]), Math.fround(n[1]), Math.fround(n[2]));
  acc.uv.push(Math.fround(t[0]), Math.fround(t[1]));
  if (px < acc.minX) acc.minX = px;
  if (px > acc.maxX) acc.maxX = px;
  if (py < acc.minY) acc.minY = py;
  if (py > acc.maxY) acc.maxY = py;
  if (pz < acc.minZ) acc.minZ = pz;
  if (pz > acc.maxZ) acc.maxZ = pz;
  return vIdx;
}

function normalizeVec3(x: number, y: number, z: number): Vec3 | null {
  const len = Math.hypot(x, y, z);
  return len > 1e-8 && Number.isFinite(len) ? [x / len, y / len, z / len] : null;
}

function faceNormal(p0: Vec3, p1: Vec3, p2: Vec3): Vec3 | null {
  const ax = p1[0] - p0[0];
  const ay = p1[1] - p0[1];
  const az = p1[2] - p0[2];
  const bx = p2[0] - p0[0];
  const by = p2[1] - p0[1];
  const bz = p2[2] - p0[2];
  const cx = ay * bz - az * by;
  const cy = az * bx - ax * bz;
  const cz = ax * by - ay * bx;
  const area2 = Math.hypot(cx, cy, cz);
  return area2 > 1e-6 && Number.isFinite(area2) ? [cx / area2, cy / area2, cz / area2] : null;
}

function addOrientedTri(
  acc: GeometryAccumulator,
  a: Vec3, b: Vec3, c: Vec3,
  uvA: Vec2, uvB: Vec2, uvC: Vec2,
  desiredDir: Vec3,
  requireUpward: boolean
): void {
  const p0: Vec3 = [Math.fround(a[0]), Math.fround(a[1]), Math.fround(a[2])];
  let p1: Vec3 = [Math.fround(b[0]), Math.fround(b[1]), Math.fround(b[2])];
  let p2: Vec3 = [Math.fround(c[0]), Math.fround(c[1]), Math.fround(c[2])];
  let t1 = uvB;
  let t2 = uvC;

  let n = faceNormal(p0, p1, p2);
  if (n === null) return;

  const align = n[0] * desiredDir[0] + n[1] * desiredDir[1] + n[2] * desiredDir[2];
  const shouldFlip = requireUpward ? (Math.abs(n[1]) > 1e-5 ? n[1] < 0 : align < 0) : align < 0;
  if (shouldFlip) {
    const tmpP = p1; p1 = p2; p2 = tmpP;
    const tmpT = t1; t1 = t2; t2 = tmpT;
    n = faceNormal(p0, p1, p2);
    if (n === null) return;
  }
  if (requireUpward && !(n[1] > 1e-5)) return;

  const i0 = pushVert(acc, p0, n, uvA);
  const i1 = pushVert(acc, p1, n, t1);
  const i2 = pushVert(acc, p2, n, t2);
  acc.idx.push(i0, i1, i2);
}

function addOrientedQuad(
  acc: GeometryAccumulator,
  q0: Vec3, q1: Vec3, q2: Vec3, q3: Vec3,
  uv0: Vec2, uv1: Vec2, uv2: Vec2, uv3: Vec2,
  desiredDir: Vec3,
  requireUpward: boolean
): void {
  const p0: Vec3 = [Math.fround(q0[0]), Math.fround(q0[1]), Math.fround(q0[2])];
  let p1: Vec3 = [Math.fround(q1[0]), Math.fround(q1[1]), Math.fround(q1[2])];
  const p2: Vec3 = [Math.fround(q2[0]), Math.fround(q2[1]), Math.fround(q2[2])];
  let p3: Vec3 = [Math.fround(q3[0]), Math.fround(q3[1]), Math.fround(q3[2])];
  let t1 = uv1;
  let t3 = uv3;

  let nA = faceNormal(p0, p1, p2);
  let nB = faceNormal(p0, p2, p3);
  if (nA !== null && nB !== null) {
    const alignA = nA[0] * desiredDir[0] + nA[1] * desiredDir[1] + nA[2] * desiredDir[2];
    const flip = requireUpward ? (Math.abs(nA[1]) > 1e-5 ? nA[1] < 0 : alignA < 0) : alignA < 0;
    if (flip) {
      const tmpP = p1; p1 = p3; p3 = tmpP;
      const tmpT = t1; t1 = t3; t3 = tmpT;
      nA = faceNormal(p0, p1, p2);
      nB = faceNormal(p0, p2, p3);
    }
    if (nA !== null && nB !== null) {
      const coplanar = nA[0] * nB[0] + nA[1] * nB[1] + nA[2] * nB[2];
      const upwardOk = !requireUpward || (nA[1] > 1e-5 && nB[1] > 1e-5);
      if (coplanar > 0.96 && upwardOk) {
        const avg = normalizeVec3(nA[0] + nB[0], nA[1] + nB[1], nA[2] + nB[2]);
        if (avg !== null) {
          const base = pushVert(acc, p0, avg, uv0);
          pushVert(acc, p1, avg, t1);
          pushVert(acc, p2, avg, uv2);
          pushVert(acc, p3, avg, t3);
          acc.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
          return;
        }
      }
    }
  }
  addOrientedTri(acc, p0, p1, p2, uv0, t1, uv2, desiredDir, requireUpward);
  addOrientedTri(acc, p0, p2, p3, uv0, uv2, t3, desiredDir, requireUpward);
}

function finalizeChunk(acc: GeometryAccumulator, chunkId: string, material: PrismMaterial): PrismChunkBuffer | null {
  if (acc.idx.length === 0) return null;
  return {
    chunkId,
    material,
    positions: Float32Array.from(acc.pos),
    normals: Float32Array.from(acc.nrm),
    uvs: Float32Array.from(acc.uv),
    indices: Uint32Array.from(acc.idx),
    vertexCount: acc.pos.length / 3,
    triangleCount: acc.idx.length / 3,
    bounds: {
      minX: acc.minX, maxX: acc.maxX, minY: acc.minY, maxY: acc.maxY, minZ: acc.minZ, maxZ: acc.maxZ,
    },
  };
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function validateRasterGrid(grid: RoadRasterGrid): void {
  if (grid === null || typeof grid !== 'object') throw new RangeError('Invalid rasterGrid');
  if (!Number.isSafeInteger(grid.cols) || grid.cols <= 0 || !Number.isSafeInteger(grid.rows) || grid.rows <= 0) {
    throw new RangeError('rasterGrid cols and rows must be positive safe integers');
  }
  if (typeof grid.cellM !== 'number' || !Number.isFinite(grid.cellM) || grid.cellM <= 0 || !Number.isFinite(grid.originX) || !Number.isFinite(grid.originZ)) {
    throw new RangeError('rasterGrid cellM (>0), originX, and originZ must be finite');
  }
  if (!(grid.heights instanceof Float32Array) || grid.heights.length !== grid.cols * grid.rows) {
    throw new RangeError('rasterGrid.heights must be a Float32Array of length cols * rows');
  }
  for (let i = 0; i < grid.heights.length; i++) {
    if (!Number.isFinite(grid.heights[i])) throw new RangeError(`Non-finite height in rasterGrid at index ${i}`);
  }
}

function validateCoastlineInput(coastline: PrismCoastlineInput | undefined): void {
  if (coastline === undefined) return;
  if (coastline === null || typeof coastline !== 'object') throw new RangeError('coastline must be an object');
  if (coastline.shoreDistanceAt !== undefined && typeof coastline.shoreDistanceAt !== 'function') {
    throw new RangeError('coastline.shoreDistanceAt must be a function');
  }
  if (coastline.polylines !== undefined) {
    if (!Array.isArray(coastline.polylines)) throw new RangeError('coastline.polylines must be an array');
    for (let p = 0; p < coastline.polylines.length; p++) {
      const poly = coastline.polylines[p];
      if (!Array.isArray(poly) || poly.length < 2) throw new RangeError(`coastline.polylines[${p}] must have >= 2 points`);
      for (let i = 0; i < poly.length; i++) {
        const pt = poly[i];
        if (!Array.isArray(pt) || pt.length < 2 || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) {
          throw new RangeError(`Invalid coastline vertex at [${p}][${i}]`);
        }
      }
    }
  }
}

interface FlatCoastSegments {
  count: number;
  ax: number[]; az: number[]; dx: number[]; dz: number[]; invLenSq: number[];
  minX: number[]; maxX: number[]; minZ: number[]; maxZ: number[];
}

function buildFlatCoastSegments(coastline: PrismCoastlineInput | undefined): FlatCoastSegments | null {
  if (!coastline?.polylines || coastline.polylines.length === 0) return null;
  let total = 0;
  for (const poly of coastline.polylines) total += poly.length - 1;
  if (total === 0) return null;

  const ax: number[] = new Array(total);
  const az: number[] = new Array(total);
  const dx: number[] = new Array(total);
  const dz: number[] = new Array(total);
  const invLenSq: number[] = new Array(total);
  const minX: number[] = new Array(total);
  const maxX: number[] = new Array(total);
  const minZ: number[] = new Array(total);
  const maxZ: number[] = new Array(total);

  let k = 0;
  for (const poly of coastline.polylines) {
    for (let i = 0; i < poly.length - 1; i++) {
      const x0 = poly[i][0]; const z0 = poly[i][1];
      const x1 = poly[i + 1][0]; const z1 = poly[i + 1][1];
      const ddx = x1 - x0; const ddz = z1 - z0;
      const lSq = ddx * ddx + ddz * ddz;
      ax[k] = x0; az[k] = z0; dx[k] = ddx; dz[k] = ddz;
      invLenSq[k] = lSq > 0 ? 1 / lSq : 0;
      minX[k] = x0 < x1 ? x0 : x1; maxX[k] = x0 > x1 ? x0 : x1;
      minZ[k] = z0 < z1 ? z0 : z1; maxZ[k] = z0 > z1 ? z0 : z1;
      k++;
    }
  }
  return { count: total, ax, az, dx, dz, invLenSq, minX, maxX, minZ, maxZ };
}

function queryCoastDistanceAndSide(
  gameX: number, gameZ: number,
  leftX: number, leftZ: number, rightX: number, rightZ: number,
  coastline: PrismCoastlineInput | undefined,
  flatCoast: FlatCoastSegments | null,
  hintRef: { idx: number }
): { distanceM: number; seawardSide: 'left' | 'right' } {
  let nearestPt: [number, number] | null = null;
  let polyDistM = Infinity;

  if (flatCoast !== null && flatCoast.count > 0) {
    let bestIdx = Math.min(hintRef.idx, flatCoast.count - 1);
    const t0 = clamp01(((gameX - flatCoast.ax[bestIdx]) * flatCoast.dx[bestIdx] + (gameZ - flatCoast.az[bestIdx]) * flatCoast.dz[bestIdx]) * flatCoast.invLenSq[bestIdx]);
    let qx = flatCoast.ax[bestIdx] + t0 * flatCoast.dx[bestIdx];
    let qz = flatCoast.az[bestIdx] + t0 * flatCoast.dz[bestIdx];
    let bestSq = (qx - gameX) * (qx - gameX) + (qz - gameZ) * (qz - gameZ);
    let bestD = Math.sqrt(bestSq);

    for (let j = 0; j < flatCoast.count; j++) {
      if (gameZ < flatCoast.minZ[j] - bestD || gameZ > flatCoast.maxZ[j] + bestD || gameX < flatCoast.minX[j] - bestD || gameX > flatCoast.maxX[j] + bestD) continue;
      const t = flatCoast.invLenSq[j] > 0 ? clamp01(((gameX - flatCoast.ax[j]) * flatCoast.dx[j] + (gameZ - flatCoast.az[j]) * flatCoast.dz[j]) * flatCoast.invLenSq[j]) : 0;
      const cx = flatCoast.ax[j] + t * flatCoast.dx[j];
      const cz = flatCoast.az[j] + t * flatCoast.dz[j];
      const dSq = (cx - gameX) * (cx - gameX) + (cz - gameZ) * (cz - gameZ);
      if (dSq < bestSq) {
        bestSq = dSq; bestD = Math.sqrt(dSq); bestIdx = j; qx = cx; qz = cz;
      }
    }
    hintRef.idx = bestIdx;
    polyDistM = bestD;
    nearestPt = [qx, qz];
  }

  let distanceM = polyDistM;
  if (coastline?.shoreDistanceAt !== undefined) {
    const d = coastline.shoreDistanceAt(gameX, gameZ);
    if (!Number.isFinite(d) || d < 0) throw new RangeError(`shoreDistanceAt returned invalid distance ${d}`);
    distanceM = d;
  }
  if (!Number.isFinite(distanceM)) return { distanceM: Infinity, seawardSide: 'right' };

  if (nearestPt !== null) {
    const vx = nearestPt[0] - gameX;
    const vz = nearestPt[1] - gameZ;
    return { distanceM, seawardSide: vx * leftX + vz * leftZ > vx * rightX + vz * rightZ + 1e-9 ? 'left' : 'right' };
  }
  if (coastline?.shoreDistanceAt !== undefined) {
    const dL = coastline.shoreDistanceAt(gameX + leftX, gameZ + leftZ);
    const dR = coastline.shoreDistanceAt(gameX + rightX, gameZ + rightZ);
    if (!Number.isFinite(dL) || !Number.isFinite(dR)) throw new RangeError('shoreDistanceAt returned non-finite probe');
    return { distanceM, seawardSide: dL < dR - 1e-9 ? 'left' : 'right' };
  }
  return { distanceM, seawardSide: 'right' };
}

function classifySideSection(
  side: 'left' | 'right',
  roadY: number,
  terrainY: number,
  cutFillEnabled: boolean,
  seawallDistanceM: number | null
): PrismSideSection {
  if (seawallDistanceM !== null) {
    const underlyingMode: 'flat' | 'cut' | 'fill' =
      cutFillEnabled && terrainY > roadY + CUT_TRIGGER_M ? 'cut' : cutFillEnabled && roadY > terrainY + FILL_TRIGGER_M ? 'fill' : 'flat';
    const batterRun = FILL_SLOPE_H_PER_V * Math.max(0, roadY - SEAWALL_FOOTING_Y_M);
    const parapetOuterLat = 5.85 + SEAWALL_PARAPET_TOP_WIDTH_M;
    const toeLat = parapetOuterLat + batterRun;
    const parapetTopY = roadY + SEAWALL_PARAPET_HEIGHT_M;
    return {
      side,
      mode: underlyingMode,
      terrainY,
      points: [
        { lateralM: ROADBED_HALF_WIDTH_M, y: roadY },
        { lateralM: SHOULDER_HALF_WIDTH_M, y: roadY },
        { lateralM: 5.85, y: roadY },
        { lateralM: 5.85, y: parapetTopY },
        { lateralM: parapetOuterLat, y: parapetTopY },
        { lateralM: parapetOuterLat, y: roadY },
        { lateralM: toeLat, y: SEAWALL_FOOTING_Y_M },
        { lateralM: toeLat + SEAWALL_TOE_APRON_WIDTH_M, y: SEAWALL_FOOTING_Y_M },
      ],
      cutHeightM: 0, wallHeightM: 0, wallBatterH: 0, benchHeightM: 0, benchRunM: 0, ditchDepthM: 0,
      fillDepthM: 0, fillRunM: 0, fillSlopeHPerV: 0, guardrailTopY: null,
      seawall: {
        distanceM: seawallDistanceM,
        footingY: SEAWALL_FOOTING_Y_M,
        parapetTopY,
        parapetTopWidthM: SEAWALL_PARAPET_TOP_WIDTH_M,
        minY: SEAWALL_FOOTING_Y_M,
      },
    };
  }

  if (cutFillEnabled && terrainY > roadY + CUT_TRIGGER_M) {
    const cutHeightM = terrainY - roadY;
    const wallHeightM = Math.min(cutHeightM, CUT_WALL_MAX_HEIGHT_M);
    const wallBatterH = CUT_WALL_SLOPE_H_PER_V * wallHeightM;
    const benchHeightM = Math.max(0, cutHeightM - CUT_WALL_MAX_HEIGHT_M);
    const benchRunM = benchHeightM > 0 ? benchHeightM / TAN_CUT_BENCH : 0;
    const ditchCenterLat = SHOULDER_HALF_WIDTH_M + 0.5 * DITCH_TOP_WIDTH_M;
    const ditchOuterLat = SHOULDER_HALF_WIDTH_M + DITCH_TOP_WIDTH_M;
    const wallTopLat = ditchOuterLat + wallBatterH;
    const points: PrismSidePoint[] = [
      { lateralM: ROADBED_HALF_WIDTH_M, y: roadY },
      { lateralM: SHOULDER_HALF_WIDTH_M, y: roadY },
      { lateralM: ditchCenterLat, y: roadY - DITCH_DEPTH_M },
      { lateralM: ditchOuterLat, y: roadY },
      { lateralM: wallTopLat, y: roadY + wallHeightM },
    ];
    if (benchHeightM > 0) points.push({ lateralM: wallTopLat + benchRunM, y: terrainY });
    return {
      side, mode: 'cut', terrainY, points,
      cutHeightM, wallHeightM, wallBatterH, benchHeightM, benchRunM, ditchDepthM: DITCH_DEPTH_M,
      fillDepthM: 0, fillRunM: 0, fillSlopeHPerV: 0, guardrailTopY: null, seawall: null,
    };
  }

  if (cutFillEnabled && roadY > terrainY + FILL_TRIGGER_M) {
    const fillDepthM = roadY - terrainY;
    const fillRunM = FILL_SLOPE_H_PER_V * fillDepthM;
    return {
      side, mode: 'fill', terrainY,
      points: [
        { lateralM: ROADBED_HALF_WIDTH_M, y: roadY },
        { lateralM: SHOULDER_HALF_WIDTH_M, y: roadY },
        { lateralM: SHOULDER_HALF_WIDTH_M + fillRunM, y: terrainY },
      ],
      cutHeightM: 0, wallHeightM: 0, wallBatterH: 0, benchHeightM: 0, benchRunM: 0, ditchDepthM: 0,
      fillDepthM, fillRunM, fillSlopeHPerV: FILL_SLOPE_H_PER_V,
      guardrailTopY: roadY + GUARDRAIL_TOP_HEIGHT_M, seawall: null,
    };
  }

  return {
    side, mode: 'flat', terrainY,
    points: [
      { lateralM: ROADBED_HALF_WIDTH_M, y: roadY },
      { lateralM: SHOULDER_HALF_WIDTH_M, y: roadY },
    ],
    cutHeightM: 0, wallHeightM: 0, wallBatterH: 0, benchHeightM: 0, benchRunM: 0, ditchDepthM: 0,
    fillDepthM: 0, fillRunM: 0, fillSlopeHPerV: 0, guardrailTopY: null, seawall: null,
  };
}

interface IndexedWaterwaySegment {
  waterwayIdx: number;
  ax: number; ay: number; bx: number; by: number;
  minX: number; maxX: number; minY: number; maxY: number;
}

interface QualifiedWaterwayRecord {
  id: string;
  waterway: 'river' | 'stream' | 'canal' | 'ditch';
  name?: string;
  widthClass: 'primary' | 'secondary' | 'tertiary' | 'minor';
  widthClassRank: 1 | 2 | 3 | 4;
}

function parseAndIndexWaterways(waterways: readonly PrismWaterwayInput[] | undefined): {
  records: QualifiedWaterwayRecord[];
  segments: IndexedWaterwaySegment[];
  grid: Map<string, number[]>;
} {
  const records: QualifiedWaterwayRecord[] = [];
  const segments: IndexedWaterwaySegment[] = [];
  const grid = new Map<string, number[]>();
  if (waterways === undefined) return { records, segments, grid };
  if (!Array.isArray(waterways)) throw new RangeError('waterways must be an array');

  for (let i = 0; i < waterways.length; i++) {
    const w = waterways[i];
    if (w === null || typeof w !== 'object' || typeof w.id !== 'string' || w.id.trim().length === 0) {
      throw new RangeError(`Invalid waterway entry at index ${i}`);
    }
    if (typeof w.waterway !== 'string') throw new RangeError(`Waterway "${w.id}" missing waterway tag`);
    if (!Array.isArray(w.coordinates) || w.coordinates.length < 2) {
      throw new RangeError(`Waterway "${w.id}" must have >= 2 coordinates`);
    }
    for (let c = 0; c < w.coordinates.length; c++) {
      const pt = w.coordinates[c];
      if (!Array.isArray(pt) || pt.length < 2 || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) {
        throw new RangeError(`Non-finite coordinate on waterway "${w.id}" at [${c}]`);
      }
    }

    let widthClass: 'primary' | 'secondary' | 'tertiary' | 'minor';
    let widthClassRank: 1 | 2 | 3 | 4;
    if (w.waterway === 'river') { widthClass = 'primary'; widthClassRank = 1; }
    else if (w.waterway === 'stream') { widthClass = 'secondary'; widthClassRank = 2; }
    else if (w.waterway === 'canal') { widthClass = 'tertiary'; widthClassRank = 3; }
    else if (w.waterway === 'ditch') { widthClass = 'minor'; widthClassRank = 4; }
    else continue;

    const recIdx = records.length;
    records.push({
      id: w.id,
      waterway: w.waterway,
      ...(typeof w.name === 'string' ? { name: w.name } : {}),
      widthClass,
      widthClassRank,
    });

    for (let c = 0; c < w.coordinates.length - 1; c++) {
      const ax = w.coordinates[c][0]; const ay = w.coordinates[c][1];
      const bx = w.coordinates[c + 1][0]; const by = w.coordinates[c + 1][1];
      const minX = ax < bx ? ax : bx; const maxX = ax > bx ? ax : bx;
      const minY = ay < by ? ay : by; const maxY = ay > by ? ay : by;
      const segIdx = segments.length;
      segments.push({ waterwayIdx: recIdx, ax, ay, bx, by, minX, maxX, minY, maxY });

      const gx0 = Math.floor(minX / WATERWAY_GRID_CELL_M);
      const gx1 = Math.floor(maxX / WATERWAY_GRID_CELL_M);
      const gy0 = Math.floor(minY / WATERWAY_GRID_CELL_M);
      const gy1 = Math.floor(maxY / WATERWAY_GRID_CELL_M);
      for (let gx = gx0; gx <= gx1; gx++) {
        for (let gy = gy0; gy <= gy1; gy++) {
          const key = `${gx},${gy}`;
          let bucket = grid.get(key);
          if (bucket === undefined) { bucket = []; grid.set(key, bucket); }
          bucket.push(segIdx);
        }
      }
    }
  }
  return { records, segments, grid };
}

function intersectSegments2D(
  ax: number, ay: number, bx: number, by: number,
  cx: number, cy: number, dx: number, dy: number
): { t: number; x: number; y: number } | null {
  const rx = bx - ax; const ry = by - ay;
  const sx = dx - cx; const sy = dy - cy;
  const denom = rx * sy - ry * sx;
  const qpx = cx - ax; const qpy = cy - ay;
  const eps = 1e-9;

  if (Math.abs(denom) > 1e-12) {
    const t = (qpx * sy - qpy * sx) / denom;
    const u = (qpx * ry - qpy * rx) / denom;
    if (t >= -eps && t <= 1 + eps && u >= -eps && u <= 1 + eps) {
      const tc = clamp01(t);
      return { t: tc, x: ax + tc * rx, y: ay + tc * ry };
    }
    return null;
  }

  const lenR = Math.hypot(rx, ry);
  if (!(lenR > 0) || Math.abs(qpx * ry - qpy * rx) / lenR > 1e-6) return null;
  const invSq = 1 / (rx * rx + ry * ry);
  const t0 = (qpx * rx + qpy * ry) * invSq;
  const t1 = ((dx - ax) * rx + (dy - ay) * ry) * invSq;
  const lo = Math.max(0, Math.min(t0, t1));
  const hi = Math.min(1, Math.max(t0, t1));
  if (hi + eps < lo) return null;
  const tc = clamp01(0.5 * (lo + hi));
  return { t: tc, x: ax + tc * rx, y: ay + tc * ry };
}

function rasterizeOrientedRectMinTarget(
  grid: RoadRasterGrid,
  acc: Map<number, number>,
  centerX: number, centerZ: number,
  ux: number, uz: number,
  halfAlong: number, halfLatLo: number, halfLatHi: number,
  targetY: number
): void {
  const rx = uz;
  const rz = -ux;
  const maxLat = Math.max(Math.abs(halfLatLo), Math.abs(halfLatHi));
  const extX = Math.abs(ux) * halfAlong + Math.abs(rx) * maxLat;
  const extZ = Math.abs(uz) * halfAlong + Math.abs(rz) * maxLat;

  const colMin = Math.max(0, Math.floor((centerX - extX - grid.originX) / grid.cellM));
  const colMax = Math.min(grid.cols - 1, Math.ceil((centerX + extX - grid.originX) / grid.cellM));
  const rowMin = Math.max(0, Math.floor((centerZ - extZ - grid.originZ) / grid.cellM));
  const rowMax = Math.min(grid.rows - 1, Math.ceil((centerZ + extZ - grid.originZ) / grid.cellM));

  for (let row = rowMin; row <= rowMax; row++) {
    const dz = grid.originZ + (row + 0.5) * grid.cellM - centerZ;
    const rowOff = row * grid.cols;
    for (let col = colMin; col <= colMax; col++) {
      const dx = grid.originX + (col + 0.5) * grid.cellM - centerX;
      if (Math.abs(dx * ux + dz * uz) > halfAlong + 1e-9) continue;
      const lat = dx * rx + dz * rz;
      if (lat < halfLatLo - 1e-9 || lat > halfLatHi + 1e-9) continue;
      const idx = rowOff + col;
      const prev = acc.get(idx);
      if (prev === undefined || targetY < prev) acc.set(idx, targetY);
    }
  }
}

function buildStamp(
  kind: RasterStamp['kind'],
  label: string,
  mode: RasterStamp['mode'],
  locked: boolean,
  acc: Map<number, number>
): RasterStamp {
  const sorted = Array.from(acc.keys()).sort((a, b) => a - b);
  const cells = new Uint32Array(sorted.length);
  const targetY = new Float32Array(sorted.length);
  for (let i = 0; i < sorted.length; i++) {
    cells[i] = sorted[i];
    targetY[i] = acc.get(sorted[i]) as number;
  }
  return { kind, label, mode, locked, cells, targetY };
}

function sidePointToWorld(st: PrismStationSection, side: 'left' | 'right', lateralM: number, y: number): Vec3 {
  const nx = side === 'left' ? -st.tangentZ : st.tangentZ;
  const nz = side === 'left' ? st.tangentX : -st.tangentX;
  return [st.gameX + nx * lateralM, y, st.gameZ + nz * lateralM];
}

function emitSideStrip(
  acc: GeometryAccumulator,
  st0: PrismStationSection,
  st1: PrismStationSection,
  side: 'left' | 'right',
  pts0: readonly PrismSidePoint[],
  pts1: readonly PrismSidePoint[],
  s0: number,
  s1: number
): void {
  const maxLen = Math.max(pts0.length, pts1.length);
  if (maxLen < 2) return;

  const segDx = st1.gameX - st0.gameX;
  const segDz = st1.gameZ - st0.gameZ;
  const segLen = Math.hypot(segDx, segDz);
  const segTx = segLen > 0 ? segDx / segLen : st0.tangentX;
  const segTz = segLen > 0 ? segDz / segLen : st0.tangentZ;
  const sideNx = side === 'left' ? -segTz : segTz;
  const sideNz = side === 'left' ? segTx : -segTx;

  for (let k = 0; k < maxLen - 1; k++) {
    const a0 = pts0[Math.min(k, pts0.length - 1)];
    const a1 = pts0[Math.min(k + 1, pts0.length - 1)];
    const b0 = pts1[Math.min(k, pts1.length - 1)];
    const b1 = pts1[Math.min(k + 1, pts1.length - 1)];
    const dLat0 = a1.lateralM - a0.lateralM;
    const dY0 = a1.y - a0.y;
    const dLat1 = b1.lateralM - b0.lateralM;
    const dY1 = b1.y - b0.y;
    if (Math.hypot(dLat0, dY0) < 1e-6 && Math.hypot(dLat1, dY1) < 1e-6) continue;

    const avgDLat = 0.5 * (dLat0 + dLat1);
    const avgDY = 0.5 * (dY0 + dY1);
    const desiredDir: Vec3 = [-avgDY * sideNx, avgDLat, -avgDY * sideNz];
    const requireUpward = avgDLat > 1e-5;

    const p00 = sidePointToWorld(st0, side, a0.lateralM, a0.y);
    const p01 = sidePointToWorld(st0, side, a1.lateralM, a1.y);
    const p10 = sidePointToWorld(st1, side, b0.lateralM, b0.y);
    const p11 = sidePointToWorld(st1, side, b1.lateralM, b1.y);
    const uv00: Vec2 = [s0 * 0.1, a0.lateralM * 0.2];
    const uv01: Vec2 = [s0 * 0.1, a1.lateralM * 0.2];
    const uv10: Vec2 = [s1 * 0.1, b0.lateralM * 0.2];
    const uv11: Vec2 = [s1 * 0.1, b1.lateralM * 0.2];

    if ((p11[0] - p01[0]) * segTx + (p11[2] - p01[2]) * segTz < 0 && segLen > 0) {
      const pMid: Vec3 = [0.5 * (p01[0] + p11[0]), 0.5 * (p01[1] + p11[1]), 0.5 * (p01[2] + p11[2])];
      const uvMid: Vec2 = [0.5 * (uv01[0] + uv11[0]), 0.5 * (uv01[1] + uv11[1])];
      if (side === 'right') addOrientedTri(acc, p00, p10, pMid, uv00, uv10, uvMid, desiredDir, requireUpward);
      else addOrientedTri(acc, p00, pMid, p10, uv00, uvMid, uv10, desiredDir, requireUpward);
      continue;
    }
    if (side === 'right') addOrientedQuad(acc, p00, p10, p11, p01, uv00, uv10, uv11, uv01, desiredDir, requireUpward);
    else addOrientedQuad(acc, p00, p01, p11, p10, uv00, uv01, uv11, uv10, desiredDir, requireUpward);
  }
}

function emitGuardrailStrip(
  concreteAcc: GeometryAccumulator,
  st0: PrismStationSection,
  st1: PrismStationSection,
  side: 'left' | 'right',
  s0: number,
  s1: number
): void {
  const segDx = st1.gameX - st0.gameX;
  const segDz = st1.gameZ - st0.gameZ;
  const segLen = Math.hypot(segDx, segDz);
  const segTx = segLen > 0 ? segDx / segLen : st0.tangentX;
  const segTz = segLen > 0 ? segDz / segLen : st0.tangentZ;
  const sideNx = side === 'left' ? -segTz : segTz;
  const sideNz = side === 'left' ? segTx : -segTx;

  const inBot0 = sidePointToWorld(st0, side, GUARDRAIL_INNER_LAT_M, st0.roadY + GUARDRAIL_BOTTOM_OFFSET_M);
  const inTop0 = sidePointToWorld(st0, side, GUARDRAIL_INNER_LAT_M, st0.roadY + GUARDRAIL_TOP_HEIGHT_M);
  const outTop0 = sidePointToWorld(st0, side, GUARDRAIL_OUTER_LAT_M, st0.roadY + GUARDRAIL_TOP_HEIGHT_M);
  const outBot0 = sidePointToWorld(st0, side, GUARDRAIL_OUTER_LAT_M, st0.roadY + GUARDRAIL_BOTTOM_OFFSET_M);
  const inBot1 = sidePointToWorld(st1, side, GUARDRAIL_INNER_LAT_M, st1.roadY + GUARDRAIL_BOTTOM_OFFSET_M);
  const inTop1 = sidePointToWorld(st1, side, GUARDRAIL_INNER_LAT_M, st1.roadY + GUARDRAIL_TOP_HEIGHT_M);
  const outTop1 = sidePointToWorld(st1, side, GUARDRAIL_OUTER_LAT_M, st1.roadY + GUARDRAIL_TOP_HEIGHT_M);
  const outBot1 = sidePointToWorld(st1, side, GUARDRAIL_OUTER_LAT_M, st1.roadY + GUARDRAIL_BOTTOM_OFFSET_M);
  const u0 = s0 * 0.25;
  const u1 = s1 * 0.25;

  addOrientedQuad(concreteAcc, inBot0, inBot1, inTop1, inTop0, [u0, 0], [u1, 0], [u1, 0.3], [u0, 0.3], [-sideNx, 0, -sideNz], false);
  addOrientedQuad(concreteAcc, inTop0, inTop1, outTop1, outTop0, [u0, 0.3], [u1, 0.3], [u1, 0.38], [u0, 0.38], [0, 1, 0], true);
  addOrientedQuad(concreteAcc, outTop0, outTop1, outBot1, outBot0, [u0, 0.38], [u1, 0.38], [u1, 0.68], [u0, 0.68], [sideNx, 0, sideNz], false);
}

function emitWaterwayStructure(concreteAcc: GeometryAccumulator, cr: WaterwayCrossing, tx: number, tz: number): void {
  const rx = tz;
  const rz = -tx;
  const hs = 0.5 * cr.openingSpanM;
  const hw = SHOULDER_HALF_WIDTH_M;
  const wPt = (along: number, right: number, y: number): Vec3 => [
    cr.gameX + along * tx + right * rx, y, cr.gameZ + along * tz + right * rz,
  ];
  const uv0: Vec2 = [0, 0]; const uv1: Vec2 = [1, 0]; const uv2: Vec2 = [1, 1]; const uv3: Vec2 = [0, 1];
  addOrientedQuad(concreteAcc, wPt(-hs, -hw, cr.deckY), wPt(hs, -hw, cr.deckY), wPt(hs, hw, cr.deckY), wPt(-hs, hw, cr.deckY), uv0, uv1, uv2, uv3, [0, 1, 0], true);
  addOrientedQuad(concreteAcc, wPt(-hs, -hw, cr.bedY), wPt(-hs, hw, cr.bedY), wPt(-hs, hw, cr.deckY), wPt(-hs, -hw, cr.deckY), uv0, uv1, uv2, uv3, [-tx, 0, -tz], false);
  addOrientedQuad(concreteAcc, wPt(hs, -hw, cr.bedY), wPt(hs, -hw, cr.deckY), wPt(hs, hw, cr.deckY), wPt(hs, hw, cr.bedY), uv0, uv3, uv2, uv1, [tx, 0, tz], false);
  addOrientedQuad(concreteAcc, wPt(-hs, -hw, cr.bedY), wPt(-hs, -hw, cr.deckY), wPt(hs, -hw, cr.deckY), wPt(hs, -hw, cr.bedY), uv0, uv3, uv2, uv1, [-rx, 0, -rz], false);
  addOrientedQuad(concreteAcc, wPt(-hs, hw, cr.bedY), wPt(hs, hw, cr.bedY), wPt(hs, hw, cr.deckY), wPt(-hs, hw, cr.deckY), uv0, uv1, uv2, uv3, [rx, 0, rz], false);
}

function buildPortalGeometryAndMasks(
  spec: TunnelPortalSpec,
  station: PrismStationSection,
  concreteAcc: GeometryAccumulator,
  bermAcc: GeometryAccumulator,
  rasterGrid: RoadRasterGrid
): PortalBuildInfo {
  const ox = station.gameX;
  const oy = station.roadY;
  const oz = station.gameZ;
  const tx = station.tangentX;
  const tz = station.tangentZ;
  const ux = tz;
  const uz = -tx;
  const localToWorld = (u: number, yL: number, v: number): Vec3 => [ox + u * ux + v * tx, oy + yL, oz + u * uz + v * tz];

  const halfOpen = 0.5 * PORTAL_CLEAR_WIDTH_M;
  const springY = PORTAL_CLEAR_CROWN_HEIGHT_M - halfOpen;
  const outerR = halfOpen + PORTAL_COLLAR_THICKNESS_M;
  const revealAtY = (yL: number): number =>
    PORTAL_REVEAL_CURB_M + (PORTAL_REVEAL_CROWN_M - PORTAL_REVEAL_CURB_M) * clamp01(yL / PORTAL_CLEAR_CROWN_HEIGHT_M);

  const archSteps = 16;
  const innerCurve: Array<{ u: number; y: number; inU: number; inY: number }> = [{ u: -halfOpen, y: 0, inU: 1, inY: 0 }];
  const outerCurve: Array<{ u: number; y: number }> = [{ u: -outerR, y: 0 }];
  for (let j = 0; j <= archSteps; j++) {
    const theta = Math.PI - (j / archSteps) * Math.PI;
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    innerCurve.push({ u: halfOpen * c, y: springY + halfOpen * s, inU: -c, inY: -s });
    outerCurve.push({ u: outerR * c, y: springY + outerR * s });
  }
  innerCurve.push({ u: halfOpen, y: 0, inU: -1, inY: 0 });
  outerCurve.push({ u: outerR, y: 0 });

  const frontDir: Vec3 = [-tx, 0, -tz];
  for (let k = 0; k < innerCurve.length - 1; k++) {
    const in0 = innerCurve[k]; const in1 = innerCurve[k + 1];
    const out0 = outerCurve[k]; const out1 = outerCurve[k + 1];
    const vIn0 = -revealAtY(in0.y); const vIn1 = -revealAtY(in1.y);
    const vOut0 = -revealAtY(out0.y); const vOut1 = -revealAtY(out1.y);
    const uA = k / 18; const uB = (k + 1) / 18;

    addOrientedQuad(
      concreteAcc,
      localToWorld(in0.u, in0.y, vIn0), localToWorld(out0.u, out0.y, vOut0),
      localToWorld(out1.u, out1.y, vOut1), localToWorld(in1.u, in1.y, vIn1),
      [uA, 0], [uA, 1], [uB, 1], [uB, 0], frontDir, false
    );

    const avgInU = 0.5 * (in0.inU + in1.inU);
    const avgInY = 0.5 * (in0.inY + in1.inY);
    addOrientedQuad(
      concreteAcc,
      localToWorld(in0.u, in0.y, vIn0), localToWorld(in1.u, in1.y, vIn1),
      localToWorld(in1.u, in1.y, PORTAL_COLLAR_BACK_V_M), localToWorld(in0.u, in0.y, PORTAL_COLLAR_BACK_V_M),
      [uA, 0], [uB, 0], [uB, 1], [uA, 1], [avgInU * ux, avgInY, avgInU * uz], false
    );
    addOrientedQuad(
      concreteAcc,
      localToWorld(out0.u, out0.y, vOut0), localToWorld(out0.u, out0.y, PORTAL_COLLAR_BACK_V_M),
      localToWorld(out1.u, out1.y, PORTAL_COLLAR_BACK_V_M), localToWorld(out1.u, out1.y, vOut1),
      [uA, 0], [uA, 1], [uB, 1], [uB, 0], [-avgInU * ux, -avgInY, -avgInU * uz], false
    );
  }

  const bermToeLat = outerR + PORTAL_BERM_SLOPE_H_PER_V * springY;
  const bermOuterLat = halfOpen + PORTAL_BERM_RADIAL_M;
  for (const sgn of [-1, 1] as const) {
    const u0 = sgn * outerR;
    const u1 = sgn * bermToeLat;
    const u2 = sgn * bermOuterLat;
    addOrientedQuad(
      bermAcc,
      localToWorld(u0, springY, -PORTAL_REVEAL_CURB_M), localToWorld(u0, springY, PORTAL_BERM_BACK_V_M),
      localToWorld(u1, 0, PORTAL_BERM_BACK_V_M), localToWorld(u1, 0, -PORTAL_REVEAL_CURB_M),
      [0, 0], [1, 0], [1, 0.5], [0, 0.5], [sgn * ux, PORTAL_BERM_SLOPE_H_PER_V, sgn * uz], true
    );
    addOrientedQuad(
      bermAcc,
      localToWorld(u1, 0, -PORTAL_REVEAL_CURB_M), localToWorld(u1, 0, PORTAL_BERM_BACK_V_M),
      localToWorld(u2, 0, PORTAL_BERM_BACK_V_M), localToWorld(u2, 0, -PORTAL_REVEAL_CURB_M),
      [0, 0.5], [1, 0.5], [1, 1], [0, 1], [0, 1, 0], true
    );
  }

  const corners: readonly [number, number][] = [
    [-halfOpen, -PORTAL_REVEAL_CURB_M], [halfOpen, -PORTAL_REVEAL_CURB_M],
    [halfOpen, PORTAL_CUTOUT_DEPTH_M], [-halfOpen, PORTAL_CUTOUT_DEPTH_M],
  ];
  let minWX = Infinity; let maxWX = -Infinity; let minWZ = Infinity; let maxWZ = -Infinity;
  for (const [cu, cv] of corners) {
    const wp = localToWorld(cu, 0, cv);
    if (wp[0] < minWX) minWX = wp[0];
    if (wp[0] > maxWX) maxWX = wp[0];
    if (wp[2] < minWZ) minWZ = wp[2];
    if (wp[2] > maxWZ) maxWZ = wp[2];
  }

  const maskCellM = 1.0;
  const maskOriginX = Math.floor(minWX) - maskCellM;
  const maskOriginZ = Math.floor(minWZ) - maskCellM;
  const maskCols = Math.max(1, Math.ceil(maxWX) + 1 - Math.floor(minWX) + 1);
  const maskRows = Math.max(1, Math.ceil(maxWZ) + 1 - Math.floor(minWZ) + 1);
  const mask = new Uint8Array(maskCols * maskRows);

  for (let r = 0; r < maskRows; r++) {
    const dz = maskOriginZ + (r + 0.5) * maskCellM - oz;
    for (let c = 0; c < maskCols; c++) {
      const dx = maskOriginX + (c + 0.5) * maskCellM - ox;
      const uL = dx * ux + dz * uz;
      const vL = dx * tx + dz * tz;
      if (Math.abs(uL) <= halfOpen && vL >= -PORTAL_REVEAL_CURB_M && vL <= PORTAL_CUTOUT_DEPTH_M) {
        mask[r * maskCols + c] = 1;
      }
    }
  }

  // Exact 2D SAT overlap against rasterGrid cells so coarse grids (20-40 m) always cut open the bore
  const stampAcc = new Map<number, number>();
  const rColMin = Math.max(0, Math.floor((minWX - rasterGrid.originX) / rasterGrid.cellM) - 1);
  const rColMax = Math.min(rasterGrid.cols - 1, Math.ceil((maxWX - rasterGrid.originX) / rasterGrid.cellM) + 1);
  const rRowMin = Math.max(0, Math.floor((minWZ - rasterGrid.originZ) / rasterGrid.cellM) - 1);
  const rRowMax = Math.min(rasterGrid.rows - 1, Math.ceil((maxWZ - rasterGrid.originZ) / rasterGrid.cellM) + 1);
  const halfCell = 0.5 * rasterGrid.cellM;
  const vCenter = 0.5 * (PORTAL_CUTOUT_DEPTH_M - PORTAL_REVEAL_CURB_M);
  const vHalf = 0.5 * (PORTAL_CUTOUT_DEPTH_M + PORTAL_REVEAL_CURB_M);
  const boreCX = ox + vCenter * tx;
  const boreCZ = oz + vCenter * tz;
  const cellProjU = halfCell * (Math.abs(ux) + Math.abs(uz));
  const cellProjV = halfCell * (Math.abs(tx) + Math.abs(tz));
  const boreProjX = halfOpen * Math.abs(ux) + vHalf * Math.abs(tx);
  const boreProjZ = halfOpen * Math.abs(uz) + vHalf * Math.abs(tz);

  for (let r = rRowMin; r <= rRowMax; r++) {
    const cz = rasterGrid.originZ + (r + 0.5) * rasterGrid.cellM;
    if (Math.abs(cz - boreCZ) > halfCell + boreProjZ + 1e-9) continue;
    const dz = cz - oz;
    const rowOff = r * rasterGrid.cols;
    for (let c = rColMin; c <= rColMax; c++) {
      const cx = rasterGrid.originX + (c + 0.5) * rasterGrid.cellM;
      if (Math.abs(cx - boreCX) > halfCell + boreProjX + 1e-9) continue;
      const dx = cx - ox;
      if (Math.abs(dx * ux + dz * uz) > halfOpen + cellProjU + 1e-9) continue;
      if (Math.abs(dx * tx + dz * tz - vCenter) > vHalf + cellProjV + 1e-9) continue;
      stampAcc.set(rowOff + c, oy - 1.0);
    }
  }

  return {
    id: spec.id,
    routeRef: spec.routeRef,
    stationIndex: station.stationIndex,
    chainIndex: station.chainIndex,
    gameX: ox,
    gameZ: oz,
    roadY: oy,
    tangentX: tx,
    tangentZ: tz,
    clearWidthM: 10.8,
    clearCrownHeightM: 6.85,
    collarThicknessM: 0.85,
    revealAtCurbM: 1.2,
    revealAtCrownM: 0.4,
    bermSlopeHPerV: 1.7,
    bermRadialM: 6.5,
    wingWallCount: 0,
    collarMaterial: 'civilConcrete',
    bermMaterial: 'shotcreteDrain',
    cutoutMask: { originX: maskOriginX, originZ: maskOriginZ, cols: maskCols, rows: maskRows, cellM: maskCellM, mask },
    cutoutStamp: buildStamp('portalCutout', `portal:${spec.id}`, 'cutout', true, stampAcc),
  };
}

/**
 * Builds chunked asymmetric cut/fill road prisms, `台11` coastal seawalls,
 * qualifying river/stream bridge & box-culvert openings, Gate 1b 玉長隧道 portals,
 * scene-wide material-merged meshes (`<= 2` materials, `<= 8` meshes), and ordered raster stamps.
 */
export function buildRoadPrisms(request: PrismBuildRequest): BuiltRoadPrisms {
  if (request === null || typeof request !== 'object') throw new RangeError('buildRoadPrisms: request must be an object');
  if (!Array.isArray(request.profiles) || request.profiles.length === 0) {
    throw new RangeError('buildRoadPrisms: profiles must be a non-empty array');
  }
  if (request.terrain === null || typeof request.terrain !== 'object' || typeof request.terrain.sampleTerrainY !== 'function') {
    throw new RangeError('buildRoadPrisms: terrain.sampleTerrainY must be a function');
  }
  validateRasterGrid(request.rasterGrid);
  validateCoastlineInput(request.coastline);

  const chunkLengthM = request.chunkLengthM ?? DEFAULT_CHUNK_LENGTH_M;
  if (typeof chunkLengthM !== 'number' || !Number.isFinite(chunkLengthM) || chunkLengthM <= 0) {
    throw new RangeError('buildRoadPrisms: chunkLengthM must be finite > 0');
  }
  const classifyOffsetM = request.classifyOffsetM ?? DEFAULT_CLASSIFY_OFFSET_M;
  if (typeof classifyOffsetM !== 'number' || !Number.isFinite(classifyOffsetM) || classifyOffsetM <= SHOULDER_HALF_WIDTH_M) {
    throw new RangeError(`buildRoadPrisms: classifyOffsetM must be finite > ${SHOULDER_HALF_WIDTH_M}`);
  }
  const terrainFootprintM = request.terrainFootprintM ?? DEFAULT_TERRAIN_FOOTPRINT_M;
  if (typeof terrainFootprintM !== 'number' || !Number.isFinite(terrainFootprintM) || terrainFootprintM <= 0) {
    throw new RangeError('buildRoadPrisms: terrainFootprintM must be finite > 0');
  }

  const cutFillEnabled = request.serviceFlags?.cutFill ?? true;
  const seawallEnabled = request.serviceFlags?.seawall ?? true;
  const waterwayEnabled = request.serviceFlags?.waterwaySpans ?? true;
  const portalsEnabled = request.serviceFlags?.portals ?? true;

  const parsedWaterways = parseAndIndexWaterways(request.waterways);
  const waterwayIndex = waterwayEnabled
    ? parsedWaterways
    : { records: [], segments: [], grid: new Map<string, number[]>() };

  if (request.portals !== undefined) {
    if (!Array.isArray(request.portals)) throw new RangeError('portals must be an array');
    const seenPortalIds = new Set<string>();
    for (let i = 0; i < request.portals.length; i++) {
      const p = request.portals[i];
      if (
        p === null || typeof p !== 'object' || typeof p.id !== 'string' || p.id.trim().length === 0 ||
        typeof p.routeRef !== 'string' || p.routeRef.trim().length === 0 || !Number.isFinite(p.gisX) || !Number.isFinite(p.gisY)
      ) {
        throw new RangeError(`Invalid TunnelPortalSpec at index ${i}`);
      }
      if (seenPortalIds.has(p.id)) throw new RangeError(`Duplicate TunnelPortalSpec id "${p.id}"`);
      seenPortalIds.add(p.id);
      if (p.searchToleranceM !== undefined && (!Number.isFinite(p.searchToleranceM) || p.searchToleranceM <= 0)) {
        throw new RangeError(`Invalid searchToleranceM on portal "${p.id}"`);
      }
    }
  }

  const flatCoast = buildFlatCoastSegments(request.coastline);
  const coastHint = { idx: 0 };

  interface ChainGroup {
    relationId: number;
    routeRef: string;
    chainIndex: number;
    stationStartGlobal: number;
    stationEndGlobal: number;
  }

  const sections: PrismStationSection[] = [];
  const rawMeta: PrismProfileStation[] = [];
  const chainGroups: ChainGroup[] = [];
  let cutSideCount = 0;
  let fillSideCount = 0;
  let flatSideCount = 0;
  let seawallStationCount = 0;

  for (let pIdx = 0; pIdx < request.profiles.length; pIdx++) {
    const profile = request.profiles[pIdx];
    if (
      profile === null || typeof profile !== 'object' || !Number.isFinite(profile.relationId) ||
      typeof profile.routeRef !== 'string' || profile.routeRef.trim().length === 0 ||
      !Array.isArray(profile.stations) || profile.stations.length < 2
    ) {
      throw new RangeError(`Invalid PrismRoadProfile at index ${pIdx}`);
    }

    const stArr = profile.stations;
    let cursor = 0;
    while (cursor < stArr.length) {
      const chainIdx = stArr[cursor].chainIndex;
      if (!Number.isSafeInteger(chainIdx) || chainIdx < 0) {
        throw new RangeError(`Invalid chainIndex at profile ${pIdx} station ${cursor}`);
      }
      let end = cursor;
      while (end + 1 < stArr.length && stArr[end + 1].chainIndex === chainIdx) end++;
      if (end - cursor + 1 < 2) {
        throw new RangeError(`Chain ${chainIdx} in profile ${profile.relationId} must have >= 2 stations`);
      }

      const startGlobal = sections.length;
      for (let i = cursor; i <= end; i++) {
        const s = stArr[i];
        if (
          !Number.isFinite(s.gisX) || !Number.isFinite(s.gisY) || !Number.isFinite(s.gisZ) ||
          !Number.isFinite(s.gameX) || !Number.isFinite(s.gameZ) || !Number.isFinite(s.terrainY) ||
          !Number.isFinite(s.landFraction) || !Number.isFinite(s.roadY) || !Number.isFinite(s.sGameM) || !Number.isFinite(s.sGisM)
        ) {
          throw new RangeError(`Non-finite station values at profile ${profile.relationId} index ${i}`);
        }

        const prev = i > cursor ? stArr[i - 1] : s;
        const next = i < end ? stArr[i + 1] : s;
        let dtx = next.gameX - prev.gameX;
        let dtz = next.gameZ - prev.gameZ;
        let tLen = Math.hypot(dtx, dtz);
        if (!(tLen > 1e-8)) {
          dtx = i < end ? stArr[i + 1].gameX - s.gameX : s.gameX - stArr[i - 1].gameX;
          dtz = i < end ? stArr[i + 1].gameZ - s.gameZ : s.gameZ - stArr[i - 1].gameZ;
          tLen = Math.hypot(dtx, dtz);
        }
        const tangentX = tLen > 1e-8 ? dtx / tLen : 0;
        const tangentZ = tLen > 1e-8 ? dtz / tLen : 1;
        const leftNx = -tangentZ; const leftNz = tangentX;
        const rightNx = tangentZ; const rightNz = -tangentX;

        const leftSample = request.terrain.sampleTerrainY(s.gameX + leftNx * classifyOffsetM, s.gameZ + leftNz * classifyOffsetM, terrainFootprintM);
        const rightSample = request.terrain.sampleTerrainY(s.gameX + rightNx * classifyOffsetM, s.gameZ + rightNz * classifyOffsetM, terrainFootprintM);
        if (
          leftSample === null || typeof leftSample !== 'object' || !Number.isFinite(leftSample.heightM) ||
          rightSample === null || typeof rightSample !== 'object' || !Number.isFinite(rightSample.heightM)
        ) {
          throw new RangeError('terrain.sampleTerrainY returned non-finite side terrain height');
        }

        let leftSw: number | null = null;
        let rightSw: number | null = null;
        if (seawallEnabled && profile.routeRef === '11') {
          const cr = queryCoastDistanceAndSide(s.gameX, s.gameZ, leftNx, leftNz, rightNx, rightNz, request.coastline, flatCoast, coastHint);
          if (cr.distanceM <= SEAWALL_DISTANCE_M) {
            if (cr.seawardSide === 'left') leftSw = cr.distanceM;
            else rightSw = cr.distanceM;
            seawallStationCount++;
          }
        }

        const leftSec = classifySideSection('left', s.roadY, leftSample.heightM, cutFillEnabled, leftSw);
        const rightSec = classifySideSection('right', s.roadY, rightSample.heightM, cutFillEnabled, rightSw);
        for (const sec of [leftSec, rightSec]) {
          if (sec.mode === 'cut') cutSideCount++;
          else if (sec.mode === 'fill') fillSideCount++;
          else flatSideCount++;
        }

        sections.push({
          stationIndex: sections.length,
          chainIndex: chainIdx,
          chainStationIndex: i - cursor,
          routeRef: profile.routeRef,
          gameX: s.gameX,
          gameZ: s.gameZ,
          roadY: s.roadY,
          tangentX,
          tangentZ,
          left: leftSec,
          right: rightSec,
          waterwayCrossingId: null,
        });
        rawMeta.push(s);
      }

      chainGroups.push({
        relationId: profile.relationId,
        routeRef: profile.routeRef,
        chainIndex: chainIdx,
        stationStartGlobal: startGlobal,
        stationEndGlobal: sections.length - 1,
      });
      cursor = end + 1;
    }
  }

  const seawallSpans: BuiltRoadPrisms['seawallSpans'] = [];
  for (const cg of chainGroups) {
    if (cg.routeRef !== '11' || !seawallEnabled) continue;
    let spanStart = -1;
    let spanMaxDist = 0;
    for (let sIdx = cg.stationStartGlobal; sIdx <= cg.stationEndGlobal; sIdx++) {
      const sw = sections[sIdx].left.seawall ?? sections[sIdx].right.seawall;
      if (sw !== null) {
        if (spanStart < 0) { spanStart = sIdx; spanMaxDist = sw.distanceM; }
        else if (sw.distanceM > spanMaxDist) spanMaxDist = sw.distanceM;
      } else if (spanStart >= 0) {
        seawallSpans.push({
          chainIndex: cg.chainIndex, routeRef: cg.routeRef, startStationIndex: spanStart,
          endStationIndex: sIdx - 1, minY: SEAWALL_FOOTING_Y_M, maxDistanceM: spanMaxDist,
        });
        spanStart = -1; spanMaxDist = 0;
      }
    }
    if (spanStart >= 0) {
      seawallSpans.push({
        chainIndex: cg.chainIndex, routeRef: cg.routeRef, startStationIndex: spanStart,
        endStationIndex: cg.stationEndGlobal, minY: SEAWALL_FOOTING_Y_M, maxDistanceM: spanMaxDist,
      });
    }
  }

  const crossings: WaterwayCrossing[] = [];
  const crossingsByGroup: WaterwayCrossing[][] = new Array(chainGroups.length);
  let qualifyingCrossings = 0;
  let nonQualifyingCrossings = 0;
  const waterwayStamps: RasterStamp[] = [];

  for (let cgIdx = 0; cgIdx < chainGroups.length; cgIdx++) {
    crossingsByGroup[cgIdx] = [];
    if (!waterwayEnabled || waterwayIndex.segments.length === 0) continue;
    const cg = chainGroups[cgIdx];

    interface RawHit {
      stationIndex: number;
      arcFraction: number;
      sGameCross: number;
      gisX: number;
      gisY: number;
      gameX: number;
      gameZ: number;
      deckY: number;
      rec: QualifiedWaterwayRecord;
    }

    const rawHits: RawHit[] = [];
    const seenSegs = new Set<number>();

    for (let sIdx = cg.stationStartGlobal; sIdx < cg.stationEndGlobal; sIdx++) {
      const m0 = rawMeta[sIdx];
      const m1 = rawMeta[sIdx + 1];
      const minX = Math.min(m0.gisX, m1.gisX); const maxX = Math.max(m0.gisX, m1.gisX);
      const minY = Math.min(m0.gisY, m1.gisY); const maxY = Math.max(m0.gisY, m1.gisY);
      seenSegs.clear();

      const gx0 = Math.floor(minX / WATERWAY_GRID_CELL_M);
      const gx1 = Math.floor(maxX / WATERWAY_GRID_CELL_M);
      const gy0 = Math.floor(minY / WATERWAY_GRID_CELL_M);
      const gy1 = Math.floor(maxY / WATERWAY_GRID_CELL_M);
      for (let gx = gx0; gx <= gx1; gx++) {
        for (let gy = gy0; gy <= gy1; gy++) {
          const bucket = waterwayIndex.grid.get(`${gx},${gy}`);
          if (bucket === undefined) continue;
          for (const wSegIdx of bucket) {
            if (seenSegs.has(wSegIdx)) continue;
            seenSegs.add(wSegIdx);
            const ws = waterwayIndex.segments[wSegIdx];
            if (ws.maxX < minX - 1e-6 || ws.minX > maxX + 1e-6 || ws.maxY < minY - 1e-6 || ws.minY > maxY + 1e-6) continue;
            const hit = intersectSegments2D(m0.gisX, m0.gisY, m1.gisX, m1.gisY, ws.ax, ws.ay, ws.bx, ws.by);
            if (hit !== null) {
              const f = hit.t;
              rawHits.push({
                stationIndex: sIdx,
                arcFraction: f,
                sGameCross: m0.sGameM + f * (m1.sGameM - m0.sGameM),
                gisX: hit.x,
                gisY: hit.y,
                gameX: m0.gameX + f * (m1.gameX - m0.gameX),
                gameZ: m0.gameZ + f * (m1.gameZ - m0.gameZ),
                deckY: m0.roadY + f * (m1.roadY - m0.roadY),
                rec: waterwayIndex.records[ws.waterwayIdx],
              });
            }
          }
        }
      }
    }

    if (rawHits.length === 0) continue;
    rawHits.sort((a, b) =>
      a.sGameCross !== b.sGameCross
        ? a.sGameCross - b.sGameCross
        : a.rec.widthClassRank !== b.rec.widthClassRank
          ? a.rec.widthClassRank - b.rec.widthClassRank
          : a.rec.id < b.rec.id ? -1 : a.rec.id > b.rec.id ? 1 : 0
    );

    let cStart = 0;
    let ordinal = 0;
    while (cStart < rawHits.length) {
      let cEnd = cStart;
      const anchorS = rawHits[cStart].sGameCross;
      while (cEnd + 1 < rawHits.length && rawHits[cEnd + 1].sGameCross - anchorS <= CROSSING_MERGE_ARC_M) cEnd++;

      let best = rawHits[cStart];
      for (let k = cStart + 1; k <= cEnd; k++) {
        if (rawHits[k].rec.widthClassRank < best.rec.widthClassRank) best = rawHits[k];
      }

      const rank = best.rec.widthClassRank;
      const qualifies = rank <= 2;
      const structure: WaterwayCrossing['structure'] = rank === 1 ? 'bridge_deck' : rank === 2 ? 'box_culvert' : 'none';
      const openingSpanM = rank === 1 ? RIVER_OPENING_SPAN_M : rank === 2 ? STREAM_OPENING_SPAN_M : 0;
      const recessDepthM = rank === 1 ? RIVER_RECESS_M : rank === 2 ? STREAM_RECESS_M : 0;
      const deckY = best.deckY;
      const bedY = qualifies ? deckY - recessDepthM : deckY;
      const crossingId = `${cg.relationId}:${cg.chainIndex}:x${ordinal++}`;
      let spanStart = best.stationIndex;
      let spanEnd = best.stationIndex;

      if (qualifies) {
        qualifyingCrossings++;
        const halfSpan = 0.5 * openingSpanM;
        let first = -1;
        let last = -1;
        for (let sIdx = cg.stationStartGlobal; sIdx <= cg.stationEndGlobal; sIdx++) {
          const sv = rawMeta[sIdx].sGameM;
          if (sv >= best.sGameCross - halfSpan - 1e-6 && sv <= best.sGameCross + halfSpan + 1e-6) {
            if (first < 0) first = sIdx;
            last = sIdx;
            sections[sIdx].waterwayCrossingId = crossingId;
          }
        }
        if (first >= 0) {
          spanStart = first; spanEnd = last;
        } else {
          const nearestSt = best.arcFraction <= 0.5 ? best.stationIndex : Math.min(cg.stationEndGlobal, best.stationIndex + 1);
          spanStart = nearestSt; spanEnd = nearestSt;
          sections[nearestSt].waterwayCrossingId = crossingId;
        }
      } else {
        nonQualifyingCrossings++;
      }

      const crObj: WaterwayCrossing = {
        id: crossingId,
        chainIndex: cg.chainIndex,
        stationIndex: best.stationIndex,
        arcFraction: best.arcFraction,
        gisX: best.gisX,
        gisY: best.gisY,
        gameX: best.gameX,
        gameZ: best.gameZ,
        waterwayId: best.rec.id,
        waterway: best.rec.waterway,
        ...(best.rec.name !== undefined ? { name: best.rec.name } : {}),
        widthClass: best.rec.widthClass,
        widthClassRank: rank,
        qualifies,
        structure,
        openingSpanM,
        recessDepthM,
        deckY,
        bedY,
        spanStationStart: spanStart,
        spanStationEnd: spanEnd,
      };
      crossings.push(crObj);
      crossingsByGroup[cgIdx].push(crObj);

      if (qualifies) {
        const stSec = sections[best.stationIndex];
        const wAcc = new Map<number, number>();
        rasterizeOrientedRectMinTarget(
          request.rasterGrid, wAcc, best.gameX, best.gameZ, stSec.tangentX, stSec.tangentZ,
          0.5 * (openingSpanM + request.rasterGrid.cellM), -(SHOULDER_HALF_WIDTH_M + 1.0), SHOULDER_HALF_WIDTH_M + 1.0, bedY
        );
        if (wAcc.size > 0) waterwayStamps.push(buildStamp('waterwayRecess', `waterway:${crossingId}`, 'clampMax', true, wAcc));
      }
      cStart = cEnd + 1;
    }
  }

  const portalTasks: Array<{ spec: TunnelPortalSpec; stationGlobalIdx: number }> = [];
  if (portalsEnabled && request.portals !== undefined) {
    for (const spec of request.portals) {
      const tol = spec.searchToleranceM ?? DEFAULT_PORTAL_SEARCH_TOL_M;
      let bestSt = -1;
      let bestD = Infinity;
      for (let sIdx = 0; sIdx < sections.length; sIdx++) {
        if (sections[sIdx].routeRef !== spec.routeRef) continue;
        const d = Math.hypot(rawMeta[sIdx].gisX - spec.gisX, rawMeta[sIdx].gisY - spec.gisY);
        if (d < bestD) { bestD = d; bestSt = sIdx; }
      }
      if (bestSt < 0 || bestD > tol) {
        throw new Error(`Portal "${spec.id}" on routeRef "${spec.routeRef}" found no station within ${tol} m`);
      }
      portalTasks.push({ spec, stationGlobalIdx: bestSt });
    }
  }

  const chunkBuffers: PrismChunkBuffer[] = [];
  const roadbedStamps: RasterStamp[] = [];
  const portalInfos: Array<PortalBuildInfo | null> = new Array(portalTasks.length).fill(null);
  const portalEmitted = new Uint8Array(portalTasks.length);
  let chunkCount = 0;

  for (let cgIdx = 0; cgIdx < chainGroups.length; cgIdx++) {
    const cg = chainGroups[cgIdx];
    const qualCrossings = crossingsByGroup[cgIdx].filter((x) => x.qualifies);
    const crossingEmitted = new Uint8Array(qualCrossings.length);
    let chunkStart = cg.stationStartGlobal;
    let chunkOrd = 0;

    while (chunkStart < cg.stationEndGlobal) {
      const startArc = rawMeta[chunkStart].sGameM;
      let chunkEnd = chunkStart + 1;
      while (chunkEnd < cg.stationEndGlobal && rawMeta[chunkEnd + 1].sGameM - startArc <= chunkLengthM) chunkEnd++;

      const chunkId = `${cg.relationId}:${cg.chainIndex}:${chunkOrd++}`;
      chunkCount++;
      const concreteAcc = createAcc();
      const drainAcc = createAcc();
      const roadbedAcc = new Map<number, number>();
      const seawallAcc = new Map<number, number>();
      const chunkArcLo = rawMeta[chunkStart].sGameM;
      const chunkArcHi = rawMeta[chunkEnd].sGameM;

      for (let sIdx = chunkStart; sIdx < chunkEnd; sIdx++) {
        const st0 = sections[sIdx];
        const st1 = sections[sIdx + 1];
        const segArc0 = rawMeta[sIdx].sGameM;
        const segArc1 = rawMeta[sIdx + 1].sGameM;

        let suppressed = st0.waterwayCrossingId !== null || st1.waterwayCrossingId !== null;
        if (!suppressed) {
          for (const cr of qualCrossings) {
            const crS = rawMeta[cr.stationIndex].sGameM + cr.arcFraction * (rawMeta[cr.stationIndex + 1].sGameM - rawMeta[cr.stationIndex].sGameM);
            const hs = 0.5 * cr.openingSpanM;
            if (segArc1 > crS - hs + 1e-6 && segArc0 < crS + hs - 1e-6) { suppressed = true; break; }
          }
        }

        addOrientedQuad(
          concreteAcc,
          sidePointToWorld(st0, 'left', ROADBED_HALF_WIDTH_M, st0.roadY),
          sidePointToWorld(st1, 'left', ROADBED_HALF_WIDTH_M, st1.roadY),
          sidePointToWorld(st1, 'right', ROADBED_HALF_WIDTH_M, st1.roadY),
          sidePointToWorld(st0, 'right', ROADBED_HALF_WIDTH_M, st0.roadY),
          [0, segArc0 * 0.1], [0, segArc1 * 0.1], [1, segArc1 * 0.1], [1, segArc0 * 0.1], [0, 1, 0], true
        );

        const segDx = st1.gameX - st0.gameX;
        const segDz = st1.gameZ - st0.gameZ;
        const segLen = Math.hypot(segDx, segDz);
        const segUx = segLen > 0 ? segDx / segLen : st0.tangentX;
        const segUz = segLen > 0 ? segDz / segLen : st0.tangentZ;
        const midX = 0.5 * (st0.gameX + st1.gameX);
        const midZ = 0.5 * (st0.gameZ + st1.gameZ);
        const halfCell = 0.5 * request.rasterGrid.cellM;

        rasterizeOrientedRectMinTarget(
          request.rasterGrid, roadbedAcc, midX, midZ, segUx, segUz,
          0.5 * segLen + halfCell, -(SHOULDER_HALF_WIDTH_M + halfCell), SHOULDER_HALF_WIDTH_M + halfCell,
          Math.min(st0.roadY, st1.roadY) - ROADBED_CLEARANCE_M
        );

        if (!suppressed) {
          for (const side of ['left', 'right'] as const) {
            const sec0 = side === 'left' ? st0.left : st0.right;
            const sec1 = side === 'left' ? st1.left : st1.right;
            const isSw = sec0.seawall !== null || sec1.seawall !== null;
            emitSideStrip(isSw ? concreteAcc : drainAcc, st0, st1, side, sec0.points, sec1.points, segArc0, segArc1);
            if (!isSw && sec0.guardrailTopY !== null && sec1.guardrailTopY !== null) {
              emitGuardrailStrip(concreteAcc, st0, st1, side, segArc0, segArc1);
            }
            if (isSw) {
              const maxOut = Math.max(sec0.points[sec0.points.length - 1].lateralM, sec1.points[sec1.points.length - 1].lateralM);
              const latLo = side === 'left' ? -(maxOut + halfCell) : SHOULDER_HALF_WIDTH_M;
              const latHi = side === 'left' ? -SHOULDER_HALF_WIDTH_M : maxOut + halfCell;
              rasterizeOrientedRectMinTarget(
                request.rasterGrid, seawallAcc, midX, midZ, segUx, segUz,
                0.5 * segLen + halfCell, latLo, latHi, SEAWALL_FOOTING_Y_M
              );
            }
          }
        }
      }

      for (let x = 0; x < qualCrossings.length; x++) {
        if (crossingEmitted[x] !== 0) continue;
        const cr = qualCrossings[x];
        const crS = rawMeta[cr.stationIndex].sGameM + cr.arcFraction * (rawMeta[cr.stationIndex + 1].sGameM - rawMeta[cr.stationIndex].sGameM);
        if (crS >= chunkArcLo - 1e-6 && crS <= chunkArcHi + 1e-6) {
          emitWaterwayStructure(concreteAcc, cr, sections[cr.stationIndex].tangentX, sections[cr.stationIndex].tangentZ);
          crossingEmitted[x] = 1;
        }
      }

      const cBuf = finalizeChunk(concreteAcc, chunkId, 'civilConcrete');
      if (cBuf !== null) chunkBuffers.push(cBuf);
      const dBuf = finalizeChunk(drainAcc, chunkId, 'shotcreteDrain');
      if (dBuf !== null) chunkBuffers.push(dBuf);

      for (let p = 0; p < portalTasks.length; p++) {
        if (portalEmitted[p] !== 0) continue;
        const task = portalTasks[p];
        if (task.stationGlobalIdx >= chunkStart && task.stationGlobalIdx <= chunkEnd) {
          const pConc = createAcc();
          const pBerm = createAcc();
          portalInfos[p] = buildPortalGeometryAndMasks(task.spec, sections[task.stationGlobalIdx], pConc, pBerm, request.rasterGrid);
          const pChunkId = `portal:${task.spec.id}`;
          const pcBuf = finalizeChunk(pConc, pChunkId, 'civilConcrete');
          if (pcBuf !== null) chunkBuffers.push(pcBuf);
          const pbBuf = finalizeChunk(pBerm, pChunkId, 'shotcreteDrain');
          if (pbBuf !== null) chunkBuffers.push(pbBuf);
          portalEmitted[p] = 1;
        }
      }

      if (roadbedAcc.size > 0) roadbedStamps.push(buildStamp('roadbedClearance', `roadbed:${chunkId}`, 'clampMax', true, roadbedAcc));
      if (seawallAcc.size > 0) roadbedStamps.push(buildStamp('roadbedClearance', `seawall:${chunkId}`, 'clampMax', true, seawallAcc));
      chunkStart = chunkEnd;
    }
  }

  const portals: PortalBuildInfo[] = [];
  const portalStamps: RasterStamp[] = [];
  for (const info of portalInfos) {
    if (info !== null) {
      portals.push(info);
      if (info.cutoutStamp.cells.length > 0) portalStamps.push(info.cutoutStamp);
    }
  }

  const byLabel = (a: RasterStamp, b: RasterStamp): number => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0);
  roadbedStamps.sort(byLabel);
  waterwayStamps.sort(byLabel);
  portalStamps.sort(byLabel);
  const rasterStamps: RasterStamp[] = [...roadbedStamps, ...waterwayStamps, ...portalStamps];
  const merged = mergePrismBuffersByMaterial(chunkBuffers, { maxMeshes: DEFAULT_MAX_MESHES });

  return {
    chunkBuffers,
    sections,
    crossings,
    seawallSpans,
    portals,
    rasterStamps,
    merged,
    stats: {
      profileCount: request.profiles.length,
      chunkCount,
      chunkBufferCount: chunkBuffers.length,
      vertexCount: merged.stats.outputVertices,
      triangleCount: merged.stats.outputTriangles,
      cutSideCount,
      fillSideCount,
      flatSideCount,
      seawallStationCount,
      qualifyingCrossings,
      nonQualifyingCrossings,
      portalCount: portals.length,
      stampCount: rasterStamps.length,
      materialNames: [...merged.materials],
      materialCount: merged.materialCount,
      meshCount: merged.meshCount,
    },
  };
}

/**
 * Merges per-chunk prism buffers into at most `maxMeshes` (default 8, hard ceiling 12)
 * regional meshes grouped strictly by shared material (`civilConcrete`, `shotcreteDrain`).
 */
export function mergePrismBuffersByMaterial(
  buffers: readonly PrismChunkBuffer[],
  options?: { maxMeshes?: number }
): MergedPrismResult {
  if (!Array.isArray(buffers)) throw new RangeError('mergePrismBuffersByMaterial: buffers must be an array');
  if (options !== undefined && (options === null || typeof options !== 'object')) {
    throw new RangeError('mergePrismBuffersByMaterial: options must be an object');
  }
  const maxMeshes = options?.maxMeshes ?? DEFAULT_MAX_MESHES;
  if (!Number.isSafeInteger(maxMeshes) || maxMeshes < 1 || maxMeshes > 12) {
    throw new RangeError('mergePrismBuffersByMaterial: maxMeshes must be an integer in [1, 12]');
  }

  let inputVertices = 0;
  let inputTriangles = 0;
  const byMat = new Map<PrismMaterial, PrismChunkBuffer[]>([
    ['civilConcrete', []],
    ['shotcreteDrain', []],
  ]);

  for (let i = 0; i < buffers.length; i++) {
    const buf = buffers[i];
    if (buf === null || typeof buf !== 'object') throw new RangeError(`Invalid PrismChunkBuffer at ${i}`);
    if (buf.material !== 'civilConcrete' && buf.material !== 'shotcreteDrain') {
      throw new RangeError(`Unknown PrismMaterial "${String(buf.material)}" at ${i}`);
    }
    if (typeof buf.chunkId !== 'string' || buf.chunkId.length === 0) throw new RangeError(`Invalid chunkId at ${i}`);
    if (!Number.isSafeInteger(buf.vertexCount) || buf.vertexCount < 0 || !Number.isSafeInteger(buf.triangleCount) || buf.triangleCount < 0) {
      throw new RangeError(`Invalid counts on chunk "${buf.chunkId}"`);
    }
    if (
      !(buf.positions instanceof Float32Array) || buf.positions.length !== buf.vertexCount * 3 ||
      !(buf.normals instanceof Float32Array) || buf.normals.length !== buf.vertexCount * 3 ||
      !(buf.uvs instanceof Float32Array) || buf.uvs.length !== buf.vertexCount * 2 ||
      !(buf.indices instanceof Uint32Array) || buf.indices.length !== buf.triangleCount * 3
    ) {
      throw new RangeError(`Array length mismatch on chunk "${buf.chunkId}"`);
    }
    for (let k = 0; k < buf.positions.length; k++) {
      if (!Number.isFinite(buf.positions[k]) || !Number.isFinite(buf.normals[k])) {
        throw new RangeError(`Non-finite position/normal in "${buf.chunkId}"`);
      }
    }
    for (let k = 0; k < buf.uvs.length; k++) {
      if (!Number.isFinite(buf.uvs[k])) throw new RangeError(`Non-finite uv in "${buf.chunkId}"`);
    }
    for (let k = 0; k < buf.indices.length; k++) {
      if (buf.indices[k] >= buf.vertexCount) throw new RangeError(`Out-of-range index in "${buf.chunkId}"`);
    }
    if (buf.triangleCount > 0 && buf.vertexCount > 0) {
      byMat.get(buf.material)?.push(buf);
      inputVertices += buf.vertexCount;
      inputTriangles += buf.triangleCount;
    }
  }

  const presentMaterials = PRISM_MATERIALS.filter((m) => (byMat.get(m)?.length ?? 0) > 0);
  if (presentMaterials.length === 0) {
    return {
      materials: [], materialCount: 0, meshCount: 0, meshes: [],
      stats: { inputBuffers: buffers.length, inputVertices: 0, inputTriangles: 0, outputVertices: 0, outputTriangles: 0 },
    };
  }
  const materialCount = presentMaterials.length;
  if (maxMeshes < materialCount) {
    throw new RangeError(`maxMeshes (${maxMeshes}) < materialCount (${materialCount})`);
  }

  const meshes: MergedPrismMesh[] = [];
  let outputVertices = 0;
  let outputTriangles = 0;

  for (const mat of presentMaterials) {
    const list = (byMat.get(mat) as PrismChunkBuffer[]).slice();
    const groupCount = Math.min(list.length, Math.max(1, Math.floor(maxMeshes / materialCount)));
    for (let g = 0; g < groupCount; g++) {
      const startIdx = Math.floor((g * list.length) / groupCount);
      const endIdx = Math.floor(((g + 1) * list.length) / groupCount);
      let gVerts = 0;
      let gTris = 0;
      const sourceChunkIds: string[] = [];
      for (let b = startIdx; b < endIdx; b++) {
        gVerts += list[b].vertexCount;
        gTris += list[b].triangleCount;
        sourceChunkIds.push(list[b].chunkId);
      }

      const positions = new Float32Array(gVerts * 3);
      const normals = new Float32Array(gVerts * 3);
      const uvs = new Float32Array(gVerts * 2);
      const indices = new Uint32Array(gTris * 3);
      let minX = Infinity; let maxX = -Infinity;
      let minY = Infinity; let maxY = -Infinity;
      let minZ = Infinity; let maxZ = -Infinity;
      let vOff = 0;
      let iOff = 0;

      for (let b = startIdx; b < endIdx; b++) {
        const sub = list[b];
        positions.set(sub.positions, vOff * 3);
        normals.set(sub.normals, vOff * 3);
        uvs.set(sub.uvs, vOff * 2);
        for (let k = 0; k < sub.indices.length; k++) indices[iOff + k] = sub.indices[k] + vOff;
        iOff += sub.indices.length;
        vOff += sub.vertexCount;
        if (sub.bounds.minX < minX) minX = sub.bounds.minX;
        if (sub.bounds.maxX > maxX) maxX = sub.bounds.maxX;
        if (sub.bounds.minY < minY) minY = sub.bounds.minY;
        if (sub.bounds.maxY > maxY) maxY = sub.bounds.maxY;
        if (sub.bounds.minZ < minZ) minZ = sub.bounds.minZ;
        if (sub.bounds.maxZ > maxZ) maxZ = sub.bounds.maxZ;
      }

      outputVertices += gVerts;
      outputTriangles += gTris;
      meshes.push({
        meshIndex: meshes.length,
        material: mat,
        positions, normals, uvs, indices,
        vertexCount: gVerts,
        triangleCount: gTris,
        bounds: { minX, maxX, minY, maxY, minZ, maxZ },
        sourceChunkIds,
      });
    }
  }

  return {
    materials: presentMaterials,
    materialCount,
    meshCount: meshes.length,
    meshes,
    stats: { inputBuffers: buffers.length, inputVertices, inputTriangles, outputVertices, outputTriangles },
  };
}

const STAMP_STAGE_RANK: Readonly<Record<string, number>> = {
  anamorphic: 0,
  paddyBench: 1,
  roadbedClearance: 2,
  waterwayRecess: 3,
  portalCutout: 4,
};

/**
 * Applies raster stamps in canonical `RASTER_STAGE_ORDER` (`anamorphic` -> `paddyBench` ->
 * `roadbedClearance` -> `waterwayRecess` -> `portalCutout`) and invokes `slopeLimit.enforce`
 * last while keeping all `lockedMask` cells untouched.
 */
export function applyOrderedRasterStamps(request: ApplyRasterStampsRequest): ApplyRasterStampsResult {
  if (request === null || typeof request !== 'object') throw new RangeError('request must be an object');
  validateRasterGrid(request.grid);
  if (!Array.isArray(request.stamps)) throw new RangeError('stamps must be an array');

  const totalCells = request.grid.cols * request.grid.rows;
  if (request.lockedMask !== undefined && (!(request.lockedMask instanceof Uint8Array) || request.lockedMask.length !== totalCells)) {
    throw new RangeError('lockedMask must be a Uint8Array of length cols * rows');
  }
  if (request.cutoutMask !== undefined && (!(request.cutoutMask instanceof Uint8Array) || request.cutoutMask.length !== totalCells)) {
    throw new RangeError('cutoutMask must be a Uint8Array of length cols * rows');
  }
  const lockedMask = request.lockedMask !== undefined ? new Uint8Array(request.lockedMask) : new Uint8Array(totalCells);
  const cutoutMask = request.cutoutMask !== undefined ? new Uint8Array(request.cutoutMask) : new Uint8Array(totalCells);

  if (request.slopeLimit !== undefined) {
    if (
      request.slopeLimit === null || typeof request.slopeLimit !== 'object' ||
      typeof request.slopeLimit.maxSlopeTan !== 'number' || !Number.isFinite(request.slopeLimit.maxSlopeTan) ||
      request.slopeLimit.maxSlopeTan <= 0 || typeof request.slopeLimit.enforce !== 'function'
    ) {
      throw new RangeError('slopeLimit requires finite maxSlopeTan > 0 and enforce function');
    }
  }

  const ranked: Array<{ rank: number; order: number; stamp: RasterStamp }> = new Array(request.stamps.length);
  for (let i = 0; i < request.stamps.length; i++) {
    const s = request.stamps[i];
    if (s === null || typeof s !== 'object') throw new RangeError(`Invalid RasterStamp at ${i}`);
    const rank = STAMP_STAGE_RANK[s.kind];
    if (rank === undefined) throw new RangeError(`Unknown RasterStamp kind "${String(s.kind)}"`);
    if (s.mode !== 'set' && s.mode !== 'clampMax' && s.mode !== 'cutout') {
      throw new RangeError(`Unknown RasterStamp mode "${String(s.mode)}"`);
    }
    if (!(s.cells instanceof Uint32Array) || !(s.targetY instanceof Float32Array) || s.cells.length !== s.targetY.length) {
      throw new RangeError(`Malformed typed arrays on stamp "${s.label}"`);
    }
    for (let k = 0; k < s.cells.length; k++) {
      if (s.cells[k] >= totalCells) throw new RangeError(`Out-of-bounds cell ${s.cells[k]} on "${s.label}"`);
      if (!Number.isFinite(s.targetY[k])) throw new RangeError(`Non-finite targetY on "${s.label}"`);
    }
    ranked[i] = { rank, order: i, stamp: s };
  }

  ranked.sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.order - b.order));
  const heights = request.grid.heights;
  const appliedStages: string[] = [];
  let lastStage = '';

  for (const entry of ranked) {
    const s = entry.stamp;
    if (s.kind !== lastStage) { appliedStages.push(s.kind); lastStage = s.kind; }
    for (let k = 0; k < s.cells.length; k++) {
      const idx = s.cells[k];
      const ty = s.targetY[k];
      if (s.mode === 'set') heights[idx] = ty;
      else if (s.mode === 'clampMax') { if (ty < heights[idx]) heights[idx] = ty; }
      else { if (ty < heights[idx]) heights[idx] = ty; cutoutMask[idx] = 1; }
      if (s.locked) lockedMask[idx] = 1;
    }
  }

  if (request.slopeLimit !== undefined) {
    const snapshot = new Float32Array(totalCells);
    for (let i = 0; i < totalCells; i++) if (lockedMask[i] !== 0) snapshot[i] = heights[i];
    request.slopeLimit.enforce(heights, lockedMask, request.grid.cellM, request.slopeLimit.maxSlopeTan);
    for (let i = 0; i < totalCells; i++) {
      if (lockedMask[i] !== 0) heights[i] = snapshot[i];
      if (!Number.isFinite(heights[i])) throw new Error(`Non-finite height after slopeLimit at ${i}`);
    }
    appliedStages.push('slopeLimit');
  }

  let lockedCells = 0;
  let cutoutCells = 0;
  for (let i = 0; i < totalCells; i++) {
    if (lockedMask[i] !== 0) lockedCells++;
    if (cutoutMask[i] !== 0) cutoutCells++;
  }
  return { appliedStages, lockedMask, cutoutMask, lockedCells, cutoutCells };
}
