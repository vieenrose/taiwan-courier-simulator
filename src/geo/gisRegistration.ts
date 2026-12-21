/**
 * Phase 16 WP16.1 game-corridor ↔ EPSG:3826 local GIS registration.
 *
 * The Phase 0–14 base world uses a stylized compressed East-Taiwan corridor
 * (coast-to-valley ≈ 3.3 km, Hualien→Chishang ≈ 6.7 km) while the real MOI/OSM
 * GIS package is 1:1 metres over E 262–322 km / N 2546–2666 km. To integrate
 * real DTM elevation + real OSM coastline WITHOUT re-authoring the Phase 0–15
 * road graph (WP16.2 owns road re-alignment), this module defines a smooth,
 * deterministic, invertible-on-the-coastal-side registration transform:
 *
 *   - Game Z → two monotone PCHIP northings: valley axis f_valley(z) anchored
 *     at 台9 landmarks (Hualien/Guangfu/Yuli/Chishang/…) and coastal axis
 *     f_coast(z) anchored at 台11 landmarks (Hualien Port/Fengbin/Chenggong/…).
 *   - Lateral blend t = clamp((x - gameX9(z)) / (gameX11(z)+70 - gameX9(z)), 0, 1)
 *     maps the game valley to the real OSM 台9 axis X and the game coastal
 *     corridor to the smoothed OSM coastline trend, using the real lateral
 *     scale at that northing.
 *
 * The real MOI 20 m DTM is sampled through the packaged `sampleDtm` (land-safe
 * default) at the registered EPSG:3826 local coordinates. Seaward heights use
 * the Gate 1a bathymetric ramp driven by the real OSM `surf_polyline`.
 */
import { sampleDtm, type DtmRaster } from "./dtmSampler";
import { buildDtmMipPyramid, sampleDtmFootprintMeters, type DtmMipPyramid } from "./dtmMipPyramid";
import { projectAnamorphicElevation } from "./anamorphicRelief";
import { getDtmRaster, getOsmCoastline, type OsmCoastlineData } from "./dtmAsset";
import {
  OSM_TAIWAN9_VALLEY_GRID_START_Z,
  OSM_TAIWAN9_VALLEY_GRID_STEP_Z,
  OSM_TAIWAN9_VALLEY_X_TABLE,
  OSM_VALLEY_CENTER_X_TABLE,
} from "./phase16GeneratedData";
import { SEA_RAMP_SPEC } from "./phase16Specs";
import type { EastTaiwanMapData } from "../world/eastTaiwanMap";
import type { RoadGraph } from "../world/roadGraph";

export const GIS_GRID_MIN_Z = -60000;
export const GIS_GRID_MAX_Z = 60000;
export const GIS_GRID_STEP_Z = 500;

/** Coastline trend smoothing sigma = 1.5 samples (750 m) on the 500 m grid. */
const COAST_TREND_SIGMA = 1.5;
const COAST_TREND_HALF = 5;

function lerpTable(z: number, z0: number, step: number, values: readonly number[]): number {
  const fi = (z - z0) / step;
  const n = values.length;
  if (fi <= 0) return values[0];
  if (fi >= n - 1) return values[n - 1];
  const i = Math.floor(fi);
  const t = fi - i;
  return values[i] + (values[i + 1] - values[i]) * t;
}

/** Monotone piecewise cubic Hermite interpolation (Fritsch–Carlson). */
function buildPchip(xs: readonly number[], ys: readonly number[]): (x: number) => number {
  const n = xs.length;
  const h = new Array<number>(n - 1);
  const delta = new Array<number>(n - 1);
  for (let i = 0; i < n - 1; i++) {
    h[i] = xs[i + 1] - xs[i];
    delta[i] = (ys[i + 1] - ys[i]) / h[i];
  }
  const m = new Array<number>(n).fill(0);
  if (n === 2) {
    m[0] = m[1] = delta[0];
  } else {
    for (let i = 1; i < n - 1; i++) {
      if (delta[i - 1] * delta[i] <= 0) m[i] = 0;
      else {
        const w1 = 2 * h[i] + h[i - 1];
        const w2 = h[i] + 2 * h[i - 1];
        m[i] = (w1 + w2) / (w1 / delta[i - 1] + w2 / delta[i]);
      }
    }
    const m0 = ((2 * h[0] + h[1]) * delta[0] - h[0] * delta[1]) / (h[0] + h[1]);
    m[0] = m0 * delta[0] <= 0 ? 0 : Math.abs(m0) > 3 * Math.abs(delta[0]) ? 3 * delta[0] : m0;
    const mn = ((2 * h[n - 2] + h[n - 3]) * delta[n - 2] - h[n - 2] * delta[n - 3]) / (h[n - 2] + h[n - 3]);
    m[n - 1] = mn * delta[n - 2] <= 0 ? 0 : Math.abs(mn) > 3 * Math.abs(delta[n - 2]) ? 3 * delta[n - 2] : mn;
  }
  return (x: number): number => {
    if (x <= xs[0]) return ys[0] + m[0] * (x - xs[0]);
    if (x >= xs[n - 1]) return ys[n - 1] + m[n - 1] * (x - xs[n - 1]);
    let lo = 0, hi = n - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (xs[mid] <= x) lo = mid;
      else hi = mid;
    }
    const t = (x - xs[lo]) / h[lo];
    const t2 = t * t, t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    return h00 * ys[lo] + h10 * h[lo] * m[lo] + h01 * ys[lo + 1] + h11 * h[lo] * m[lo + 1];
  };
}

function interpolateSorted(zs: readonly number[], xs: readonly number[], z: number): number {
  const n = zs.length;
  if (z <= zs[0]) return xs[0];
  if (z >= zs[n - 1]) return xs[n - 1];
  let lo = 0, hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (zs[mid] <= z) lo = mid;
    else hi = mid;
  }
  const span = zs[hi] - zs[lo];
  const t = span > 1e-9 ? (z - zs[lo]) / span : 0;
  return xs[lo] + (xs[hi] - xs[lo]) * t;
}

function buildGameRouteXTable(graph: RoadGraph, routeCode: string): { z0: number; step: number; xs: number[] } {
  const pts: [number, number][] = [];
  for (const e of graph.edges) {
    if (e.routeCode !== routeCode) continue;
    for (const s of e.samples) pts.push([s.z, s.x]);
  }
  pts.sort((a, b) => a[0] - b[0]);
  const z0 = -7000;
  const step = 50;
  const zMax = 7000;
  const count = Math.round((zMax - z0) / step) + 1;
  const raw = new Array<number>(count).fill(Number.NaN);
  for (const [zz, xx] of pts) {
    const k = Math.round((zz - z0) / step);
    if (k < 0 || k >= count) continue;
    if (Number.isNaN(raw[k])) raw[k] = xx;
    else raw[k] = (raw[k] + xx) * 0.5;
  }
  // Fill gaps with nearest known / linear interpolation.
  const knownIdx: number[] = [];
  for (let i = 0; i < count; i++) if (!Number.isNaN(raw[i])) knownIdx.push(i);
  if (knownIdx.length === 0) throw new Error(`No road samples for ${routeCode}`);
  const xs = new Array<number>(count);
  for (let i = 0; i < count; i++) {
    if (!Number.isNaN(raw[i])) { xs[i] = raw[i]; continue; }
    if (i < knownIdx[0]) { xs[i] = raw[knownIdx[0]]; continue; }
    if (i > knownIdx[knownIdx.length - 1]) { xs[i] = raw[knownIdx[knownIdx.length - 1]]; continue; }
    let j = 0;
    while (knownIdx[j + 1] < i) j++;
    const a = knownIdx[j], b = knownIdx[j + 1];
    const t = (i - a) / (b - a);
    xs[i] = raw[a] + (raw[b] - raw[a]) * t;
  }
  return { z0, step, xs };
}

function smoothCoast(values: readonly number[]): number[] {
  const n = values.length;
  const half = COAST_TREND_HALF;
  const sigma = COAST_TREND_SIGMA;
  const w: number[] = [];
  let wsum = 0;
  for (let k = -half; k <= half; k++) {
    const v = Math.exp(-0.5 * (k / sigma) ** 2);
    w.push(v);
    wsum += v;
  }
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (let k = -half; k <= half; k++) {
      let idx = i + k;
      if (idx < 0) idx = 0;
      else if (idx >= n) idx = n - 1;
      acc += values[idx] * w[k + half];
    }
    out[i] = acc / wsum;
  }
  return out;
}

function smoothstep01(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Builds a smooth game-Z -> road elevation (m) anchor table from route samples. */
function buildRouteYTable(graph: RoadGraph, routeCode: string): { z0: number; step: number; ys: number[] } {
  const pts: [number, number][] = [];
  for (const e of graph.edges) {
    if (e.routeCode !== routeCode) continue;
    for (const s of e.samples) pts.push([s.z, s.y]);
  }
  pts.sort((a, b) => a[0] - b[0]);
  const z0 = -7000;
  const zMax = 7000;
  const step = 100;
  const count = Math.round((zMax - z0) / step) + 1;
  const raw = new Array<number>(count).fill(Number.NaN);
  for (const [zz, yy] of pts) {
    const k = Math.round((zz - z0) / step);
    if (k < 0 || k >= count) continue;
    if (Number.isNaN(raw[k])) raw[k] = yy;
    else raw[k] = (raw[k] + yy) * 0.5;
  }
  const known: number[] = [];
  for (let i = 0; i < count; i++) if (!Number.isNaN(raw[i])) known.push(i);
  const ys = new Array<number>(count);
  if (known.length === 0) {
    ys.fill(0);
    return { z0, step, ys };
  }
  for (let i = 0; i < count; i++) {
    if (!Number.isNaN(raw[i])) { ys[i] = raw[i]; continue; }
    if (i < known[0]) { ys[i] = raw[known[0]]; continue; }
    if (i > known[known.length - 1]) { ys[i] = raw[known[known.length - 1]]; continue; }
    let j = 0;
    while (known[j + 1] < i) j++;
    const a = known[j], b = known[j + 1];
    const t = (i - a) / (b - a);
    ys[i] = raw[a] + (raw[b] - raw[a]) * t;
  }
  return { z0, step, ys };
}

export interface GameGisRegistration {
  readonly coastline: OsmCoastlineData;
  readonly raster: DtmRaster;
  /** WP16.1b deterministic L0..L6 land-safe DTM mip pyramid (built once at boot). */
  readonly pyramid: DtmMipPyramid;
  readonly pyramidBuildMs: number;
  readonly lateralJacobianCap: number;
  readonly coastTrendTable: readonly number[];
  readonly valleyXTable: readonly number[];
  readonly coastGameTable: readonly number[];
  readonly islandGamePolygons: readonly (readonly (readonly [number, number])[])[];
  readonly coastGameZ0: number;
  readonly coastGameStep: number;
  readonly valleyAnchors: readonly (readonly [number, number])[];
  readonly coastAnchors: readonly (readonly [number, number])[];
  mapGameToGis(x: number, z: number): { x: number; z: number; k: number; t: number; zValley: number; zCoast: number };
  /** Local finite-difference horizontal Jacobian magnitudes |d(E,N)/dx| and |d(E,N)/dz|. */
  localJacobian(x: number, z: number, stepM?: number): { jx: number; jz: number };
  /** Baseline corridor / valley-floor elevation envelope in 0..410 m for anamorphic relief projection. */
  corridorBaseHeight(x: number, z: number): number;
  /** WP16.1b projected game-space terrain sample (pyramid footprint prefilter -> anamorphic relief). */
  sampleProjectedTerrain(x: number, z: number, footprintMeters: number, precomputedJacobian?: { jx: number; jz: number }): {
    height: number; isSea: boolean; landFraction: number; gisX: number; gisZ: number; dtmClamped: boolean;
  };
  gisZFromGame(z: number, x?: number): number;
  coastXAtZ(z: number): number;
  coastSlopeAtZ(z: number): number;
  // eslint-disable-next-line no-unused-vars
  signedSeaDistance(x: number, z: number): number;
  seaRampHeight(dSea: number): number;
  sampleBaseTerrainHeight(x: number, z: number): number;
  sampleBaseTerrain(x: number, z: number): { height: number; isSea: boolean; gisX: number; gisZ: number; dtmClamped: boolean };
}

const registryCache = new WeakMap<RoadGraph, GameGisRegistration>();

/** Phase 16 WP16.2: bind a re-seated RoadGraph to the base registration transform
 *  (keeps the deterministic 13.6x13.4 km game frame + pyramid projection stable). */
export function bindGameGisRegistration(graph: RoadGraph, reg: GameGisRegistration): void {
  registryCache.set(graph, reg);
}

export function getGameGisRegistration(mapOrGraph: EastTaiwanMapData | RoadGraph): GameGisRegistration {
  const graph = (mapOrGraph as EastTaiwanMapData).graph ?? (mapOrGraph as RoadGraph);
  const hit = registryCache.get(graph);
  if (hit) return hit;
  const reg = createGameGisRegistration(graph);
  registryCache.set(graph, reg);
  return reg;
}

function createGameGisRegistration(graph: RoadGraph): GameGisRegistration {
  const raster = getDtmRaster();
  const coastline = getOsmCoastline();

  // --- Real 台9 valley axis X(Z) table (500 m grid, -60000..60000) ---
  const valleyXTable = OSM_TAIWAN9_VALLEY_X_TABLE;
  const valleyCenterTable = OSM_VALLEY_CENTER_X_TABLE;
  // --- Real OSM coastline X(Z) on the same grid ---
  const surf = coastline.surf_polyline;
  const sorted = [...surf].sort((a, b) => a[1] - b[1]);
  const surfZ = sorted.map((p) => p[1]);
  const surfX = sorted.map((p) => p[0]);
  const coastRaw: number[] = [];
  for (let Z = GIS_GRID_MIN_Z; Z <= GIS_GRID_MAX_Z; Z += GIS_GRID_STEP_Z) {
    coastRaw.push(interpolateSorted(surfZ, surfX, Z));
  }
  const coastTrendTable = smoothCoast(coastRaw);
  // Guarantee a minimum real coast-to-valley-floor width (4.2 km) in the northern
  // Hualien end where the real valley opens to the sea (coast trend is only ~275 m
  // east of the valley centre). Shifting the valley anchor inland keeps the game
  // coastal highway/valley corridor registered to land with a positive lateral scale.
  const effValleyCenter = valleyCenterTable.map((v, i) => Math.min(v, coastTrendTable[i] - 4200));

  // --- Game road centreline X(z) anchors ---
  const t9 = buildGameRouteXTable(graph, "台9線");
  const t11 = buildGameRouteXTable(graph, "台11線");
  // The authored Rift Valley corridor is centred around x ≈ -2000 m (the 台9 road
  // wiggles ±250 m around it); anchoring the valley side to this fixed centre keeps
  // the whole game valley floor registered to the real alluvial valley axis.
  const GAME_VALLEY_ANCHOR_X = -1980;
  // Alluvial valley floor scale (game metres -> real metres): the real flat Rift
  // Valley floor is ~4-5 km wide; game valley/paddy floor spans ~1 km, so 2.2×
  // maps the game valley floor inside the real flat floor while keeping slopes
  // playable (no horizontal-compression slope blow-up). East of the valley edge
  // game x_b=-1250 the mapping transitions to the real OSM coastline anchor.
  const VALLEY_LATERAL_SCALE = 2.2;
  /** WP16.1b bounded mountain-toe lateral warp (was up to 12x -> 39-58 deg walls). */
  const LATERAL_JACOBIAN_CAP = 4.5;
  const VALLEY_EAST_EDGE_GAME_X = -1250;
  const gameX9 = (_z: number): number => GAME_VALLEY_ANCHOR_X;
  const gameX11 = (z: number): number => lerpTable(z, t11.z0, t11.step, t11.xs);

  // --- Z anchors derived from real landmark EPSG:3826 northings ---
  const valleyAnchors: readonly (readonly [number, number])[] = [
    [-6500, -59800],
    [-4200, -58500],
    [-3420, -55000],
    [-2520, -50761],
    [-1020, -24476],
    [440, 1000],
    [1580, 12098],
    [2920, 21000],
    [4140, 46500],
    [4220, 47000],
    [6500, 59800],
  ];
  const coastAnchors: readonly (readonly [number, number])[] = [
    [-6500, -59800],
    [-4500, -58800],
    [-4180, -58500],
    [-3580, -57500],
    [-2930, -56000],
    [-2060, -50814],
    [-900, -15000],
    [380, -3500],
    [1650, 4489],
    [2880, 40000],
    [4220, 47839],
    [6500, 59800],
  ];
  const fValley = buildPchip(valleyAnchors.map((a) => a[0]), valleyAnchors.map((a) => a[1]));
  // WP16.1b lateral-Jacobian bound: use one consistent longitudinal (northing)
  // registration for valley + coast. The previous dual PCHIPs assigned different
  // real northings to the same game Z on coast vs valley (up to 19 km apart at
  // Hualien/Fengbin), creating 8-13x lateral shear / 50 deg walls. Coast planform
  // still follows the real OSM surf_polyline sampled at this northing.
  const fCoast = fValley;

  // --- WP16.1b baseline corridor/valley floor elevation envelope (0..410 m) ---
  const valleyYTable = buildRouteYTable(graph, "台9線");
  const coastYTable = buildRouteYTable(graph, "台11線");
  const baseAnchors: { x: number; z: number; y: number; r: number }[] = [];
  {
    const pushAnchor = (x: number, z: number, y: number, r: number) => {
      if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(y)) return;
      baseAnchors.push({ x, z, y: Math.max(0, Math.min(410, y)), r });
    };
    // Cross-mountain route envelopes (台11甲 光豐 + 台30 玉長 portals from MOI DTM baselines)
    for (const e of graph.edges) {
      if (e.routeCode !== "台11甲") continue;
      const stride = Math.max(1, Math.floor(e.samples.length / 14));
      for (let i = 0; i < e.samples.length; i += stride) {
        const s = e.samples[i];
        pushAnchor(s.x, s.z, s.y, 520);
      }
    }
    const tunnelEdge = graph.edges.find((e) => e.id === "e_ta30_yuchang_tunnel");
    if (tunnelEdge && tunnelEdge.samples.length > 1) {
      const w = tunnelEdge.samples[0];
      const eS = tunnelEdge.samples[tunnelEdge.samples.length - 1];
      // Real DTM portal baselines: west portal 405 m (OSM 3899211 endpoint), east portal ~366 m.
      pushAnchor(w.x, w.z, 405, 520);
      pushAnchor(eS.x, eS.z, 366, 440);
    }
  }
  const baseHeightImpl = (x: number, z: number): number => {
    const zClamped = Math.max(-7000, Math.min(7000, z));
    const vy = lerpTable(zClamped, valleyYTable.z0, valleyYTable.step, valleyYTable.ys);
    const cy = lerpTable(zClamped, coastYTable.z0, coastYTable.step, coastYTable.ys);
    // East of the Rift Valley floor use the lower coastal baseline so the
    // Coastal Range stays <= 540 m game Y; valley floor keeps max(vy, cy).
    const eastT = smoothstep01(-1450, -900, x);
    let b = (1 - eastT) * Math.max(vy, cy) + eastT * Math.max(60, cy);
    // Valley-floor envelope: preserve the real alluvial floor 1:1 (coarse L6
    // pyramid footprint ~1280 m) across the Rift Valley basin instead of only the
    // road centreline table; smoothly fades out toward mountain toes.
    const valleyDx = Math.abs(x - GAME_VALLEY_ANCHOR_X);
    const zMask = smoothstep01(-5200, -4700, z) * (1 - smoothstep01(4300, 4800, z));
    const valleyMask = (1 - smoothstep01(700, 1900, valleyDx)) * zMask;
    if (valleyMask > 0.001) {
      const g0 = mapGameToGis(x, z);
      const coarse = sampleDtmFootprintMeters(pyramid, g0.x, g0.z, 1024);
      if (coarse.landFraction > 0.1) {
        const floorCoarse = Math.max(0, Math.min(300, coarse.heightM));
        b = b * (1 - valleyMask) + Math.max(b, floorCoarse) * valleyMask;
      }
    }
    for (let i = 0; i < baseAnchors.length; i++) {
      const a = baseAnchors[i];
      const dx = x - a.x, dz = z - a.z;
      const d2 = dx * dx + dz * dz;
      if (d2 >= a.r * a.r) continue;
      const d = Math.sqrt(d2);
      const w = 1 - smoothstep01(a.r * 0.35, a.r, d);
      b = b * (1 - w) + a.y * w;
    }
    return Math.max(0, Math.min(410, b));
  };

  // --- WP16.1b deterministic DTM mip pyramid (built once from the decoded Uint16Array) ---
  const tPyramid0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  const pyramid = buildDtmMipPyramid(raster.data, raster.width, raster.height);
  const pyramidBuildMs = +(((typeof performance !== "undefined" ? performance.now() : Date.now()) - tPyramid0)).toFixed(1);

  const localJacobianImpl = (x: number, z: number, stepM = 4): { jx: number; jz: number } => {
    const h = stepM > 0 && Number.isFinite(stepM) ? stepM : 4;
    const gxp = mapGameToGis(x + h, z);
    const gxm = mapGameToGis(x - h, z);
    const gzp = mapGameToGis(x, z + h);
    const gzm = mapGameToGis(x, z - h);
    const jx = Math.hypot(gxp.x - gxm.x, gxp.z - gxm.z) / (2 * h);
    const jz = Math.hypot(gzp.x - gzm.x, gzp.z - gzm.z) / (2 * h);
    return { jx, jz };
  };

  const gisZFromGame = (z: number, x?: number): number => {
    if (x === undefined) return fCoast(z);
    const x9 = gameX9(z);
    const xc = gameX11(z) + 70;
    const span = Math.max(800, xc - x9);
    const t = Math.max(0, Math.min(1, (x - x9) / span));
    return fValley(z) * (1 - t) + fCoast(z) * t;
  };

  const mapGameToGis = (x: number, z: number): { x: number; z: number; k: number; t: number; zValley: number; zCoast: number } => {
    const x_v = GAME_VALLEY_ANCHOR_X;
    const xb = VALLEY_EAST_EDGE_GAME_X;
    const xc = gameX11(z) + 70;
    const spanEast = Math.max(800, xc - xb);
    const t = x <= xb ? 0 : Math.min(1, (x - xb) / spanEast);
    const zV = fValley(z);
    const zC = fCoast(z);
    const Z = zV * (1 - t) + zC * t;
    const Xvc = lerpTable(Z, GIS_GRID_MIN_Z, GIS_GRID_STEP_Z, effValleyCenter);
    if (x <= xb) {
      const X = Xvc + VALLEY_LATERAL_SCALE * (x - x_v);
      return { x: X, z: Z, k: VALLEY_LATERAL_SCALE, t: 0, zValley: zV, zCoast: zC };
    }
    const XcTrend = lerpTable(Z, GIS_GRID_MIN_Z, GIS_GRID_STEP_Z, coastTrendTable);
    const Xb = Xvc + VALLEY_LATERAL_SCALE * (xb - x_v);
    const kc = Math.max(0.25, Math.min(LATERAL_JACOBIAN_CAP, (XcTrend - Xb) / spanEast));
    if (x <= xc) {
      const X = Xb + kc * (x - xb);
      return { x: X, z: Z, k: kc, t, zValley: zV, zCoast: zC };
    }
    // Pacific extension beyond the coastal road: constant 1:1 east scale so
    // z-varying coastal warp never shears the far ocean/horizon shell.
    const XcMapped = Xb + kc * spanEast;
    const X = XcMapped + 1.0 * (x - xc);
    return { x: X, z: Z, k: 1.0, t, zValley: zV, zCoast: zC };
  };

  const seaRampHeight = (dSea: number): number => {
    const d = Math.max(0, dSea);
    return -Math.min(
      SEA_RAMP_SPEC.maxDepthM,
      -SEA_RAMP_SPEC.shoreBedY + SEA_RAMP_SPEC.linearM * d + SEA_RAMP_SPEC.quadraticM * d * d,
    );
  };

  const coastXAtZImpl = (z: number): number => {
    const Z = fCoast(z);
    const x_v = GAME_VALLEY_ANCHOR_X;
    const xb = VALLEY_EAST_EDGE_GAME_X;
    const xc = gameX11(z) + 70;
    const spanEast = Math.max(800, xc - xb);
    const XcTrend = lerpTable(Z, GIS_GRID_MIN_Z, GIS_GRID_STEP_Z, coastTrendTable);
    const Xvc = lerpTable(Z, GIS_GRID_MIN_Z, GIS_GRID_STEP_Z, effValleyCenter);
    const Xb = Xvc + VALLEY_LATERAL_SCALE * (xb - x_v);
    const kc = Math.max(0.25, Math.min(LATERAL_JACOBIAN_CAP, (XcTrend - Xb) / spanEast));
    const XcoastReal = interpolateSorted(surfZ, surfX, Z);
    const osmCoastX = xc + (XcoastReal - XcTrend) / kc;
    // Playability guard: never let an OSM bay/inlet push the transformed coast
    // west across the authored 台11 carriageway (keep >=35 m shoulder/shore offset).
    return Math.max(xc - 35, osmCoastX);
  };

  // Precompute game-space coastline X(z) every 10 m (used by ocean/tetrapods/minimap/depth).
  const coastGameZ0 = -7000;
  const coastGameStep = 10;
  const coastGameCount = Math.round(14000 / coastGameStep) + 1;
  const coastGameTable = new Array<number>(coastGameCount);
  for (let i = 0; i < coastGameCount; i++) {
    coastGameTable[i] = coastXAtZImpl(coastGameZ0 + i * coastGameStep);
  }
  const coastXAtZ = (z: number): number => lerpTable(z, coastGameZ0, coastGameStep, coastGameTable);
  const coastSlopeAtZ = (z: number): number => {
    return (coastXAtZ(z + 10) - coastXAtZ(z - 10)) / 20;
  };
  const signedSeaDistance = (x: number, z: number): number => {
    const slope = coastSlopeAtZ(z);
    return (x - coastXAtZ(z)) / Math.sqrt(1 + slope * slope);
  };

  // ---- Transform OSM surf_loops (三仙台 island etc.) into game corridor space ----
  const denseZGame = new Array<number>(1401);
  const denseZGis = new Array<number>(1401);
  for (let i = 0; i < 1401; i++) {
    const zz = -7000 + i * 10;
    denseZGame[i] = zz;
    denseZGis[i] = fCoast(zz);
  }
  const invFCoast = (Z: number): number => {
    if (Z <= denseZGis[0]) return denseZGame[0];
    if (Z >= denseZGis[1400]) return denseZGame[1400];
    let lo = 0, hi = 1400;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (denseZGis[mid] <= Z) lo = mid; else hi = mid;
    }
    const span = denseZGis[hi] - denseZGis[lo];
    const t = span > 1e-9 ? (Z - denseZGis[lo]) / span : 0;
    return denseZGame[lo] + (denseZGame[hi] - denseZGame[lo]) * t;
  };
  const gisPointNearCoastToGame = (X: number, Z: number): [number, number] => {
    const z = invFCoast(Z);
    const x_v = GAME_VALLEY_ANCHOR_X;
    const xb = VALLEY_EAST_EDGE_GAME_X;
    const xc = gameX11(z) + 70;
    const spanEast = Math.max(800, xc - xb);
    const XcTrend = lerpTable(Z, GIS_GRID_MIN_Z, GIS_GRID_STEP_Z, coastTrendTable);
    const Xvc = lerpTable(Z, GIS_GRID_MIN_Z, GIS_GRID_STEP_Z, effValleyCenter);
    const Xb = Xvc + VALLEY_LATERAL_SCALE * (xb - x_v);
    const kc = Math.max(0.25, Math.min(LATERAL_JACOBIAN_CAP, (XcTrend - Xb) / spanEast));
    return [xc + (X - XcTrend) / kc, z];
  };
  const islandGamePolygons: (readonly [number, number][])[] = [];
  for (const loop of coastline.surf_loops ?? []) {
    if (!Array.isArray(loop) || loop.length < 3) continue;
    const poly: [number, number][] = [];
    for (const pt of loop) {
      const [gx, gz] = gisPointNearCoastToGame(pt[0], pt[1]);
      poly.push([gx, gz]);
    }
    islandGamePolygons.push(poly);
  }
  const islandBounds = islandGamePolygons.map((poly) => {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [px, pz] of poly) {
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (pz < minZ) minZ = pz;
      if (pz > maxZ) maxZ = pz;
    }
    return { minX, maxX, minZ, maxZ };
  });
  const pointInPoly = (x: number, z: number, poly: readonly (readonly [number, number])[]): boolean => {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], zi = poly[i][1];
      const xj = poly[j][0], zj = poly[j][1];
      const hit = ((zi > z) !== (zj > z)) && (x < ((xj - xi) * (z - zi)) / (zj - zi) + xi);
      if (hit) inside = !inside;
    }
    return inside;
  };
  const isInIsland = (x: number, z: number): boolean => {
    for (let i = 0; i < islandGamePolygons.length; i++) {
      const b = islandBounds[i];
      if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
      if (pointInPoly(x, z, islandGamePolygons[i])) return true;
    }
    return false;
  };

  const footprintForPoint = (x: number, z: number, cellM = 20): number => {
    const j = localJacobianImpl(x, z, 4);
    return cellM * Math.max(j.jx, j.jz, 1);
  };

  const sampleProjectedTerrain = (x: number, z: number, footprintMeters: number, precomputedJacobian?: { jx: number; jz: number }): {
    height: number; isSea: boolean; landFraction: number; gisX: number; gisZ: number; dtmClamped: boolean;
  } => {
    const g = mapGameToGis(x, z);
    const coastX = coastXAtZ(z);
    const inIsland = isInIsland(x, z);
    const fp = Math.max(20, Number.isFinite(footprintMeters) ? footprintMeters : 20);
    const j = precomputedJacobian ?? localJacobianImpl(x, z, 4);
    const dtmClampedAt = (gx: number, gz: number): boolean => gx < -29990 || gx > 29990 || gz < -59990 || gz > 59990;

    if (!inIsland && x > coastX) {
      const dSea = signedSeaDistance(x, z); // positive seaward (legacy convention)
      const h = projectAnamorphicElevation({
        rawFilteredHeightM: -20,
        corridorBaseHeightM: 0,
        jacobianX: j.jx,
        jacobianZ: j.jz,
        seaSignedDistM: -Math.max(1e-4, dSea),
      });
      return { height: h, isSea: true, landFraction: 0, gisX: g.x, gisZ: g.z, dtmClamped: dtmClampedAt(g.x, g.z) };
    }

    let s = sampleDtmFootprintMeters(pyramid, g.x, g.z, fp);
    if (inIsland) {
      if (s.landFraction <= 0) return { height: 0.4, isSea: false, landFraction: 0, gisX: g.x, gisZ: g.z, dtmClamped: dtmClampedAt(g.x, g.z) };
      return { height: Math.max(0.4, s.heightM), isSea: false, landFraction: s.landFraction, gisX: g.x, gisZ: g.z, dtmClamped: dtmClampedAt(g.x, g.z) };
    }
    let gx = g.x, gz = g.z, lf = s.landFraction;
    if (lf <= 0) {
      // DTM sea/no-data inside OSM land: probe inland steps through the same pyramid footprint sampler.
      for (let step = 1; step <= 8; step++) {
        const gi = mapGameToGis(x - step * 30, z);
        const si = sampleDtmFootprintMeters(pyramid, gi.x, gi.z, fp);
        if (si.landFraction > 0) {
          s = si; gx = gi.x; gz = gi.z; lf = si.landFraction;
          break;
        }
      }
    }
    if (lf <= 0) {
      return { height: 0.4, isSea: false, landFraction: 0, gisX: gx, gisZ: gz, dtmClamped: dtmClampedAt(gx, gz) };
    }
    const raw = Math.max(0.4, s.heightM);
    const base = baseHeightImpl(x, z);
    const dSea = signedSeaDistance(x, z); // negative inland of the OSM coastline
    let h = projectAnamorphicElevation({
      rawFilteredHeightM: raw,
      corridorBaseHeightM: base,
      jacobianX: j.jx,
      jacobianZ: j.jz,
      seaSignedDistM: Math.max(1e-4, -dSea),
    });
    // WP16.2 coastal taper: blend the land bluff smoothly down to Y=0 over the
    // final 28 m inland of the OSM coastline so the rendered shoreline is a
    // continuous slope (no vertical shelf cliff / straight chunk-edge dogleg)
    // and nearshore ocean foam runs continuously along the waterline.
    if (!inIsland && dSea > -28 && dSea <= 0) {
      const inland = Math.max(0, -dSea);
      h *= smoothstep01(0, 28, inland);
    }
    return { height: h, isSea: false, landFraction: lf, gisX: gx, gisZ: gz, dtmClamped: dtmClampedAt(gx, gz) };
  };

  const sampleBaseTerrain = (x: number, z: number): { height: number; isSea: boolean; gisX: number; gisZ: number; dtmClamped: boolean } => {
    const p = sampleProjectedTerrain(x, z, footprintForPoint(x, z, 20));
    return { height: p.height, isSea: p.isSea, gisX: p.gisX, gisZ: p.gisZ, dtmClamped: p.dtmClamped };
  };

  const sampleBaseTerrainHeight = (x: number, z: number): number => sampleBaseTerrain(x, z).height;

  return {
    coastline,
    raster,
    pyramid,
    pyramidBuildMs,
    lateralJacobianCap: LATERAL_JACOBIAN_CAP,
    coastTrendTable,
    valleyXTable,
    coastGameTable,
    islandGamePolygons,
    coastGameZ0,
    coastGameStep,
    valleyAnchors,
    coastAnchors,
    mapGameToGis,
    localJacobian: localJacobianImpl,
    corridorBaseHeight: baseHeightImpl,
    sampleProjectedTerrain,
    gisZFromGame,
    coastXAtZ,
    coastSlopeAtZ,
    signedSeaDistance,
    seaRampHeight,
    sampleBaseTerrainHeight,
    sampleBaseTerrain,
  };
}
