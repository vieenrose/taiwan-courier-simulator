/**
 * Taiwan Truck Simulator — Phase 16 WP16.2 Part A (`pkg-16.2-osm-road-prism`)
 * Pinned C2 game-space corridor registration and grade-capped vertical profile solver.
 *
 * Coordinate & grade-law conventions:
 * - Input polylines and pin GIS anchors use EPSG:3826 local planar metres:
 *     gisX = east  = E - 292000
 *     gisY = north = N - 2606000
 *     gisZ = raw GIS elevation (metres above sea level; informational only).
 * - Game horizontal coordinates are `(gameX, gameZ)` from `adapter.projectToGame(gisX, gisY)`.
 * - Heights (`terrainY`, `roadY`, `pinnedY`, `waterY`) are metres above `OCEAN_PLANE_Y = 0`
 *   and come exclusively from the caller's projected-terrain callback or explicit pin heights
 *   (never from raw 1:1 DTM).
 * - Grade law: ALL segment grades and grade caps are evaluated against compressed
 *   game-space step length `dsGame = Math.hypot(dGameX, dGameZ)`, NEVER raw EPSG `dsGis`.
 *
 * Browser-safe pure TypeScript: zero runtime or type imports, zero external dependencies.
 */

/** Kind of horizontal + vertical corridor anchor pin. */
export type CorridorPinKind = 'depot' | 'junction';

/** Mandatory depot apron or route-junction anchor pin. */
export interface CorridorPin {
  kind: CorridorPinKind;
  id: string;
  gisX: number;
  gisY: number;
  gameX: number;
  gameZ: number;
  pinnedY?: number;
  waterY?: number;
}

/** Tunnel portal height-anchor pin (pins elevation without warping horizontal coordinates). */
export interface CorridorPortalPin {
  id: string;
  routeRef: string;
  gisX: number;
  gisY: number;
  heightMode: 'projectedTerrain' | 'fixed';
  pinnedY?: number;
  footprintM?: number;
}

/** Projection and projected-terrain sampling adapter provided by the world builder. */
export interface CorridorAdapter {
  projectToGame(gisX: number, gisY: number): { x: number; z: number };
  sampleProjectedTerrainY(gameX: number, gameZ: number, footprintM: number): { heightM: number; landFraction: number };
  seaSignedDistAt?(gameX: number, gameZ: number): number;
}

/** Input route polylines in EPSG:3826 local planar metres. */
export interface CorridorRouteInput {
  relationId: number;
  routeRef: string;
  direction?: string;
  polylines: ReadonlyArray<ReadonlyArray<readonly [number, number, number]>>;
}

/** Request payload for solving a single highway relation's game-space corridor profile. */
export interface CorridorProfileRequest {
  route: CorridorRouteInput;
  adapter: CorridorAdapter;
  pins: readonly CorridorPin[];
  portalPins?: readonly CorridorPortalPin[];
  stationSpacingM?: number;
  terrainFootprintM?: number;
  pinSnapToleranceM?: number;
}

/** Resampled game-space corridor station with solved vertical alignment and grade metrics. */
export interface CorridorStation {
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
  gradePct: number;
  absGradePct: number;
  sGameM: number;
  sGisM: number;
  pinId?: string;
  pinKind?: 'depot' | 'junction' | 'portal';
  waterY?: number;
  seaSignedDistM?: number;
}

/** Complete solved game-space horizontal & vertical road profile across all chains of a route. */
export interface RoadProfile {
  relationId: number;
  routeRef: string;
  direction: string;
  stations: CorridorStation[];
  chains: Array<{
    chainIndex: number;
    stationStart: number;
    stationEnd: number;
    lengthGameM: number;
    lengthGisM: number;
    maxAbsGradePct: number;
    minRoadY: number;
    maxRoadY: number;
  }>;
  lengthGameM: number;
  lengthGisM: number;
  stationCount: number;
  maxGradePct: number;
  maxAbsGradePct: number;
  maxUphillPct: number;
  maxDownhillPct: number;
  gradeCapPct: number;
  minRoadY: number;
  maxRoadY: number;
  pinStations: Array<{
    id: string;
    kind: 'depot' | 'junction' | 'portal';
    stationIndex: number;
    chainIndex: number;
    gameX: number;
    gameZ: number;
    roadY: number;
  }>;
  portals: Array<{
    id: string;
    stationIndex: number;
    terrainY: number;
    roadY: number;
    heightMode: 'projectedTerrain' | 'fixed';
  }>;
  gradeSummary: {
    capPct: number;
    maxAbsPct: number;
    maxUphillPct: number;
    maxDownhillPct: number;
    violations: number;
    meetsCap: boolean;
  };
  zeroNaN: true;
}

/** Maximum permitted longitudinal grade (%) in game-space ds per approved route ref. */
export const GRADE_CAP_PCT: Readonly<Record<'9' | '11' | '11甲' | '30', number>> = {
  '9': 2.8,
  '11': 4.5,
  '11甲': 9.0,
  '30': 9.0,
};

/** Whitelisted canonical route-junction pin identifiers. */
export const JUNCTION_PIN_IDS: readonly string[] = [
  '台9×台11甲', '台11×台11甲', '台9×台30', '台11×台30',
];

/** Locked Gate 1b WGS84 & EPSG:3826 local coordinate for 玉長隧道 (Yuchang) west portal. */
export const YUCHANG_WEST_PORTAL_GIS: Readonly<{ lat: number; lon: number; gisX: number; gisY: number }> = {
  lat: 23.26829,
  lon: 121.36064,
  gisX: -5103.270470752963,
  gisY: -31961.959357162938,
};

/** Locked Gate 1b WGS84 & EPSG:3826 local coordinate for 玉長隧道 (Yuchang) east portal. */
export const YUCHANG_EAST_PORTAL_GIS: Readonly<{ lat: number; lon: number; gisX: number; gisY: number }> = {
  lat: 23.26391,
  lon: 121.38634,
  gisX: -2472.609757124679,
  gisY: -32440.22262238525,
};

const MIN_STATION_SPACING_M = 8;
const MAX_STATION_SPACING_M = 20;
const DEFAULT_STATION_SPACING_M = 20;
const DEFAULT_TERRAIN_FOOTPRINT_M = 40;
const DEFAULT_PIN_SNAP_TOLERANCE_M = 200;
const TA11_MIN_ROAD_Y_M = 6.5;
const MAX_GS_SWEEPS = 512;
const GRADE_CONVERGE_EPS_M = 1e-6;
const GRADE_VIOLATION_TOL_PCT = 1e-4;

/**
 * Returns the game-space longitudinal grade cap (%) for an approved route ref.
 * Throws `RangeError` if `routeRef` is not one of `'9'`, `'11'`, `'11甲'`, `'30'`.
 */
export function gradeCapPctForRoute(routeRef: string): number {
  if (routeRef === '9' || routeRef === '11' || routeRef === '11甲' || routeRef === '30') {
    return GRADE_CAP_PCT[routeRef];
  }
  throw new RangeError(`Unsupported routeRef "${String(routeRef)}"`);
}

interface ChainGisData {
  pts: [number, number, number][];
  baseGameX: number[];
  baseGameZ: number[];
  cumGisS: number[];
  totalGisM: number;
  cumBaseGameS: number[];
  totalBaseGameM: number;
}

interface AttachedAnchor {
  u: number;
  kind: 'depot' | 'junction' | 'portal';
  id: string;
  hasTargetGameXZ: boolean;
  targetGameX: number;
  targetGameZ: number;
  heightMode: 'free' | 'fixedPin' | 'portalProjected' | 'portalFixed';
  fixedY: number;
  waterY?: number;
  footprintM?: number;
}

interface QuinticOffsetWarp1D {
  u: number[];
  delta: number[];
  isZero: boolean;
}

function buildQuinticOffsetWarp(uNodes: readonly number[], deltaNodes: readonly number[]): QuinticOffsetWarp1D {
  if (uNodes.length !== deltaNodes.length) {
    throw new Error('Quintic offset warp requires matching u and delta node counts');
  }
  const k = uNodes.length;
  const u = uNodes.slice();
  const delta = deltaNodes.slice();
  for (let i = 0; i < k - 1; i++) {
    if (!(u[i + 1] - u[i] > 0)) {
      throw new Error('Quintic offset warp requires strictly increasing u nodes');
    }
  }
  const allZero = delta.every((v) => Math.abs(v) === 0);
  return { u, delta, isZero: allZero };
}

function evalQuinticOffsetWarp(warp: QuinticOffsetWarp1D, uQuery: number): number {
  if (warp.isZero || warp.u.length === 0) return 0;
  const { u, delta } = warp;
  const k = u.length;
  if (k === 1 || uQuery <= u[0]) return delta[0];
  if (uQuery >= u[k - 1]) return delta[k - 1];

  let lo = 0;
  let hi = k - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (u[mid] <= uQuery) lo = mid;
    else hi = mid;
  }
  if (uQuery <= u[lo]) return delta[lo];
  const span = u[hi] - u[lo];
  const rawT = (uQuery - u[lo]) / span;
  const t = rawT <= 0 ? 0 : rawT >= 1 ? 1 : rawT;
  const s = t * t * t * (t * (t * 6 - 15) + 10);
  return delta[lo] + (delta[hi] - delta[lo]) * s;
}

function interpolateChainAtU(
  chain: ChainGisData,
  uQuery: number
): { gisX: number; gisY: number; gisZ: number; baseX: number; baseZ: number; sGisM: number; sBaseGameM: number } {
  const targetS = Math.max(0, Math.min(1, uQuery)) * chain.totalGisM;
  const { cumGisS, cumBaseGameS, pts, baseGameX, baseGameZ } = chain;
  const last = pts.length - 1;
  if (targetS <= 0) {
    return {
      gisX: pts[0][0], gisY: pts[0][1], gisZ: pts[0][2],
      baseX: baseGameX[0], baseZ: baseGameZ[0], sGisM: 0, sBaseGameM: 0,
    };
  }
  if (targetS >= chain.totalGisM) {
    return {
      gisX: pts[last][0], gisY: pts[last][1], gisZ: pts[last][2],
      baseX: baseGameX[last], baseZ: baseGameZ[last], sGisM: chain.totalGisM, sBaseGameM: chain.totalBaseGameM,
    };
  }
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cumGisS[mid] <= targetS) lo = mid;
    else hi = mid;
  }
  const span = cumGisS[hi] - cumGisS[lo];
  const t = span > 0 ? Math.max(0, Math.min(1, (targetS - cumGisS[lo]) / span)) : 0;
  return {
    gisX: pts[lo][0] + t * (pts[hi][0] - pts[lo][0]),
    gisY: pts[lo][1] + t * (pts[hi][1] - pts[lo][1]),
    gisZ: pts[lo][2] + t * (pts[hi][2] - pts[lo][2]),
    baseX: baseGameX[lo] + t * (baseGameX[hi] - baseGameX[lo]),
    baseZ: baseGameZ[lo] + t * (baseGameZ[hi] - baseGameZ[lo]),
    sGisM: targetS,
    sBaseGameM: cumBaseGameS[lo] + t * (cumBaseGameS[hi] - cumBaseGameS[lo]),
  };
}

function findNearestPointOnChains(
  chains: readonly ChainGisData[],
  gx: number,
  gy: number
): { chainIndex: number; u: number; distM: number } {
  let bestChain = 0;
  let bestU = 0;
  let bestSq = Infinity;

  for (let c = 0; c < chains.length; c++) {
    const ch = chains[c];
    const pts = ch.pts;
    for (let i = 0; i < pts.length - 1; i++) {
      const ax = pts[i][0];
      const ay = pts[i][1];
      const dx = pts[i + 1][0] - ax;
      const dy = pts[i + 1][1] - ay;
      const lenSq = dx * dx + dy * dy;
      const t = lenSq > 0 ? Math.max(0, Math.min(1, ((gx - ax) * dx + (gy - ay) * dy) / lenSq)) : 0;
      const qx = ax + t * dx - gx;
      const qy = ay + t * dy - gy;
      const dSq = qx * qx + qy * qy;
      if (dSq < bestSq) {
        bestSq = dSq;
        bestChain = c;
        const segS = ch.cumGisS[i] + t * (ch.cumGisS[i + 1] - ch.cumGisS[i]);
        bestU = ch.totalGisM > 0 ? Math.max(0, Math.min(1, segS / ch.totalGisM)) : 0;
      }
    }
  }
  return { chainIndex: bestChain, u: bestU, distM: Math.sqrt(bestSq) };
}

function solveChainHeights(
  preferredY: readonly number[],
  dsGame: readonly number[],
  capPct: number,
  fixedMask: Uint8Array,
  fixedValues: readonly number[],
  floorY: number
): number[] {
  const n = preferredY.length;
  const y: number[] = new Array(n).fill(0);
  if (n === 0) return y;
  if (n === 1) {
    if (fixedMask[0] !== 0) {
      if (fixedValues[0] < floorY) throw new Error(`Fixed height ${fixedValues[0]} < floor ${floorY}`);
      y[0] = fixedValues[0];
    } else {
      y[0] = Math.max(floorY, preferredY[0]);
    }
    return y;
  }

  const limit: number[] = new Array(n - 1);
  for (let i = 0; i < n - 1; i++) limit[i] = (capPct / 100) * dsGame[i];

  const minBound: number[] = new Array(n);
  const maxBound: number[] = new Array(n);
  for (let i = 0; i < n; i++) {
    if (fixedMask[i] !== 0) {
      if (fixedValues[i] < floorY) throw new Error(`Fixed pin height ${fixedValues[i]} < floor ${floorY}`);
      minBound[i] = fixedValues[i];
      maxBound[i] = fixedValues[i];
    } else {
      minBound[i] = floorY;
      maxBound[i] = Infinity;
    }
  }
  for (let i = 1; i < n; i++) {
    minBound[i] = Math.max(minBound[i], minBound[i - 1] - limit[i - 1]);
    maxBound[i] = Math.min(maxBound[i], maxBound[i - 1] + limit[i - 1]);
  }
  for (let i = n - 2; i >= 0; i--) {
    minBound[i] = Math.max(minBound[i], minBound[i + 1] - limit[i]);
    maxBound[i] = Math.min(maxBound[i], maxBound[i + 1] + limit[i]);
  }
  for (let i = 0; i < n; i++) {
    if (minBound[i] > maxBound[i] + 1e-8) {
      throw new Error(`Infeasible fixed pin heights vs grade cap ${capPct}% at station ${i}`);
    }
    if (minBound[i] > maxBound[i]) {
      const mid = fixedMask[i] !== 0 ? fixedValues[i] : 0.5 * (minBound[i] + maxBound[i]);
      minBound[i] = mid;
      maxBound[i] = mid;
    }
    y[i] = fixedMask[i] !== 0 ? fixedValues[i] : Math.min(maxBound[i], Math.max(minBound[i], preferredY[i]));
  }

  let maxViolationM = 0;
  for (let sweep = 0; sweep < MAX_GS_SWEEPS; sweep++) {
    maxViolationM = 0;
    for (let i = 0; i < n - 1; i++) {
      const lim = limit[i];
      const diff = y[i + 1] - y[i];
      const absDiff = Math.abs(diff);
      if (absDiff > lim) {
        const excess = absDiff - lim;
        if (excess > maxViolationM) maxViolationM = excess;
        const sign = diff >= 0 ? 1 : -1;
        const f0 = fixedMask[i] !== 0;
        const f1 = fixedMask[i + 1] !== 0;
        if (!f0 && !f1) {
          y[i] += 0.5 * excess * sign;
          y[i + 1] -= 0.5 * excess * sign;
        } else if (f0 && !f1) {
          y[i + 1] = y[i] + sign * lim;
        } else if (!f0 && f1) {
          y[i] = y[i + 1] - sign * lim;
        } else {
          throw new Error(`Infeasible adjacent fixed pins at stations ${i}..${i + 1}`);
        }
        if (!f0) y[i] = Math.min(maxBound[i], Math.max(minBound[i], y[i]));
        if (!f1) y[i + 1] = Math.min(maxBound[i + 1], Math.max(minBound[i + 1], y[i + 1]));
      }
    }
    if (maxViolationM <= GRADE_CONVERGE_EPS_M) break;
  }

  if (maxViolationM > GRADE_CONVERGE_EPS_M) {
    const yFwd: number[] = new Array(n);
    const yBwd: number[] = new Array(n);
    yFwd[0] = fixedMask[0] !== 0 ? fixedValues[0] : y[0];
    for (let i = 1; i < n; i++) {
      yFwd[i] =
        fixedMask[i] !== 0
          ? fixedValues[i]
          : Math.min(
              Math.min(maxBound[i], yFwd[i - 1] + limit[i - 1]),
              Math.max(Math.max(minBound[i], yFwd[i - 1] - limit[i - 1]), y[i])
            );
    }
    yBwd[n - 1] = fixedMask[n - 1] !== 0 ? fixedValues[n - 1] : y[n - 1];
    for (let i = n - 2; i >= 0; i--) {
      yBwd[i] =
        fixedMask[i] !== 0
          ? fixedValues[i]
          : Math.min(
              Math.min(maxBound[i], yBwd[i + 1] + limit[i]),
              Math.max(Math.max(minBound[i], yBwd[i + 1] - limit[i]), y[i])
            );
    }
    for (let i = 0; i < n; i++) {
      y[i] = fixedMask[i] !== 0 ? fixedValues[i] : 0.5 * (yFwd[i] + yBwd[i]);
    }
  }

  let finalExcess = 0;
  for (let i = 0; i < n - 1; i++) {
    const ex = Math.abs(y[i + 1] - y[i]) - limit[i];
    if (ex > finalExcess) finalExcess = ex;
  }
  if (finalExcess > 1e-4) throw new Error(`Height profile solver did not converge (excess=${finalExcess} m)`);
  for (let i = 0; i < n; i++) {
    if (fixedMask[i] !== 0) y[i] = fixedValues[i];
    if (!Number.isFinite(y[i])) throw new Error(`Non-finite solved roadY at station ${i}`);
  }
  return y;
}

/**
 * Solves C2-registered game-space corridor stations and longitudinal grade-capped
 * vertical road profiles pinned through attached depots, junctions, and tunnel portals.
 */
export function solveCorridorProfile(request: CorridorProfileRequest): RoadProfile {
  if (request === null || typeof request !== 'object') {
    throw new RangeError('solveCorridorProfile: request must be an object');
  }
  const { route, adapter, pins } = request;
  if (route === null || typeof route !== 'object' || !Number.isFinite(route.relationId)) {
    throw new RangeError('solveCorridorProfile: invalid route object');
  }
  const gradeCapPct = gradeCapPctForRoute(route.routeRef);
  if (route.direction !== undefined && typeof route.direction !== 'string') {
    throw new RangeError('solveCorridorProfile: route.direction must be a string');
  }
  const direction = route.direction ?? 'single';
  if (!Array.isArray(route.polylines) || route.polylines.length === 0) {
    throw new RangeError('solveCorridorProfile: route.polylines must be a non-empty array');
  }
  if (
    adapter === null || typeof adapter !== 'object' ||
    typeof adapter.projectToGame !== 'function' || typeof adapter.sampleProjectedTerrainY !== 'function'
  ) {
    throw new RangeError('solveCorridorProfile: invalid adapter callbacks');
  }
  if (adapter.seaSignedDistAt !== undefined && typeof adapter.seaSignedDistAt !== 'function') {
    throw new RangeError('solveCorridorProfile: adapter.seaSignedDistAt must be a function');
  }
  if (!Array.isArray(pins)) throw new RangeError('solveCorridorProfile: pins must be an array');

  const stationSpacingM = request.stationSpacingM ?? DEFAULT_STATION_SPACING_M;
  if (
    typeof stationSpacingM !== 'number' || !Number.isFinite(stationSpacingM) ||
    stationSpacingM < MIN_STATION_SPACING_M || stationSpacingM > MAX_STATION_SPACING_M
  ) {
    throw new RangeError(`stationSpacingM must be finite in [${MIN_STATION_SPACING_M}, ${MAX_STATION_SPACING_M}]`);
  }
  const terrainFootprintM = request.terrainFootprintM ?? DEFAULT_TERRAIN_FOOTPRINT_M;
  if (typeof terrainFootprintM !== 'number' || !Number.isFinite(terrainFootprintM) || terrainFootprintM <= 0) {
    throw new RangeError('terrainFootprintM must be finite > 0');
  }
  const pinSnapToleranceM = request.pinSnapToleranceM ?? DEFAULT_PIN_SNAP_TOLERANCE_M;
  if (typeof pinSnapToleranceM !== 'number' || !Number.isFinite(pinSnapToleranceM) || pinSnapToleranceM <= 0) {
    throw new RangeError('pinSnapToleranceM must be finite > 0');
  }

  const seenIds = new Set<string>();
  for (let i = 0; i < pins.length; i++) {
    const p = pins[i];
    if (p === null || typeof p !== 'object' || typeof p.id !== 'string' || p.id.trim().length === 0) {
      throw new RangeError(`Invalid pin at index ${i}`);
    }
    if (seenIds.has(p.id)) throw new RangeError(`Duplicate pin id "${p.id}"`);
    seenIds.add(p.id);
    if (p.kind !== 'depot' && p.kind !== 'junction') throw new RangeError(`Invalid pin kind on "${p.id}"`);
    if (p.kind === 'junction' && !JUNCTION_PIN_IDS.includes(p.id)) {
      throw new RangeError(`Invalid junction pin id "${p.id}"`);
    }
    if (!Number.isFinite(p.gisX) || !Number.isFinite(p.gisY) || !Number.isFinite(p.gameX) || !Number.isFinite(p.gameZ)) {
      throw new RangeError(`Non-finite coordinates on pin "${p.id}"`);
    }
    if (p.pinnedY !== undefined && !Number.isFinite(p.pinnedY)) throw new RangeError(`Non-finite pinnedY on "${p.id}"`);
    if (p.waterY !== undefined && !Number.isFinite(p.waterY)) throw new RangeError(`Non-finite waterY on "${p.id}"`);
  }

  const portalPins = request.portalPins ?? [];
  if (!Array.isArray(portalPins)) throw new RangeError('portalPins must be an array');
  for (let i = 0; i < portalPins.length; i++) {
    const pp = portalPins[i];
    if (pp === null || typeof pp !== 'object' || typeof pp.id !== 'string' || pp.id.trim().length === 0) {
      throw new RangeError(`Invalid portalPin at index ${i}`);
    }
    if (seenIds.has(pp.id)) throw new RangeError(`Duplicate portalPin id "${pp.id}"`);
    seenIds.add(pp.id);
    if (typeof pp.routeRef !== 'string' || pp.routeRef.trim().length === 0) {
      throw new RangeError(`portalPin "${pp.id}" missing routeRef`);
    }
    if (!Number.isFinite(pp.gisX) || !Number.isFinite(pp.gisY)) {
      throw new RangeError(`Non-finite coordinates on portalPin "${pp.id}"`);
    }
    if (pp.heightMode !== 'projectedTerrain' && pp.heightMode !== 'fixed') {
      throw new RangeError(`Invalid heightMode on portalPin "${pp.id}"`);
    }
    if (pp.heightMode === 'fixed' && (typeof pp.pinnedY !== 'number' || !Number.isFinite(pp.pinnedY))) {
      throw new RangeError(`portalPin "${pp.id}" fixed mode requires finite pinnedY`);
    }
    if (pp.pinnedY !== undefined && !Number.isFinite(pp.pinnedY)) {
      throw new RangeError(`Non-finite pinnedY on portalPin "${pp.id}"`);
    }
    if (pp.footprintM !== undefined && (typeof pp.footprintM !== 'number' || !Number.isFinite(pp.footprintM) || pp.footprintM <= 0)) {
      throw new RangeError(`Invalid footprintM on portalPin "${pp.id}"`);
    }
  }

  const chainDataList: ChainGisData[] = new Array(route.polylines.length);
  const anchorsPerChain: AttachedAnchor[][] = new Array(route.polylines.length);

  for (let c = 0; c < route.polylines.length; c++) {
    const rawPoly = route.polylines[c];
    if (!Array.isArray(rawPoly) || rawPoly.length < 2) {
      throw new RangeError(`Polyline chain ${c} must have >= 2 points`);
    }
    const pts: [number, number, number][] = new Array(rawPoly.length);
    const baseGameX: number[] = new Array(rawPoly.length);
    const baseGameZ: number[] = new Array(rawPoly.length);
    const cumGisS: number[] = new Array(rawPoly.length);
    const cumBaseGameS: number[] = new Array(rawPoly.length);
    let accGis = 0;
    let accBaseGame = 0;

    for (let i = 0; i < rawPoly.length; i++) {
      const p = rawPoly[i];
      if (!Array.isArray(p) || p.length < 3 || !Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(p[2])) {
        throw new RangeError(`Invalid coordinate at polyline[${c}][${i}]`);
      }
      pts[i] = [p[0], p[1], p[2]];
      const proj = adapter.projectToGame(p[0], p[1]);
      if (proj === null || typeof proj !== 'object' || !Number.isFinite(proj.x) || !Number.isFinite(proj.z)) {
        throw new RangeError(`adapter.projectToGame returned non-finite coordinates at chain ${c}`);
      }
      baseGameX[i] = proj.x;
      baseGameZ[i] = proj.z;
      if (i > 0) {
        accGis += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        accBaseGame += Math.hypot(baseGameX[i] - baseGameX[i - 1], baseGameZ[i] - baseGameZ[i - 1]);
      }
      cumGisS[i] = accGis;
      cumBaseGameS[i] = accBaseGame;
    }
    if (!(accGis > 0)) throw new RangeError(`Polyline chain ${c} has zero planar GIS length`);
    chainDataList[c] = {
      pts,
      baseGameX,
      baseGameZ,
      cumGisS,
      totalGisM: accGis,
      cumBaseGameS,
      totalBaseGameM: accBaseGame,
    };
    anchorsPerChain[c] = [];
  }

  for (const p of pins) {
    const proj = adapter.projectToGame(p.gisX, p.gisY);
    if (proj === null || typeof proj !== 'object' || !Number.isFinite(proj.x) || !Number.isFinite(proj.z)) {
      throw new RangeError(`adapter.projectToGame returned non-finite value for pin "${p.id}"`);
    }
    const nearest = findNearestPointOnChains(chainDataList, p.gisX, p.gisY);
    if (nearest.distM <= pinSnapToleranceM) {
      if (route.routeRef === '11' && p.pinnedY !== undefined && p.pinnedY < TA11_MIN_ROAD_Y_M) {
        throw new RangeError(`台11 pin "${p.id}" pinnedY=${p.pinnedY} < ${TA11_MIN_ROAD_Y_M} m`);
      }
      anchorsPerChain[nearest.chainIndex].push({
        u: nearest.u,
        kind: p.kind,
        id: p.id,
        hasTargetGameXZ: true,
        targetGameX: p.gameX,
        targetGameZ: p.gameZ,
        heightMode: p.pinnedY !== undefined ? 'fixedPin' : 'free',
        fixedY: p.pinnedY ?? 0,
        ...(p.waterY !== undefined ? { waterY: p.waterY } : {}),
      });
    }
  }

  for (const pp of portalPins) {
    if (pp.routeRef !== route.routeRef) continue;
    const proj = adapter.projectToGame(pp.gisX, pp.gisY);
    if (proj === null || typeof proj !== 'object' || !Number.isFinite(proj.x) || !Number.isFinite(proj.z)) {
      throw new RangeError(`adapter.projectToGame returned non-finite value for portalPin "${pp.id}"`);
    }
    const nearest = findNearestPointOnChains(chainDataList, pp.gisX, pp.gisY);
    if (nearest.distM <= pinSnapToleranceM) {
      if (route.routeRef === '11' && pp.heightMode === 'fixed' && (pp.pinnedY as number) < TA11_MIN_ROAD_Y_M) {
        throw new RangeError(`台11 portalPin "${pp.id}" pinnedY=${pp.pinnedY} < ${TA11_MIN_ROAD_Y_M} m`);
      }
      anchorsPerChain[nearest.chainIndex].push({
        u: nearest.u,
        kind: 'portal',
        id: pp.id,
        hasTargetGameXZ: false,
        targetGameX: 0,
        targetGameZ: 0,
        heightMode: pp.heightMode === 'fixed' ? 'portalFixed' : 'portalProjected',
        fixedY: pp.pinnedY ?? 0,
        ...(pp.footprintM !== undefined ? { footprintM: pp.footprintM } : {}),
      });
    }
  }

  const floorY = route.routeRef === '11' ? TA11_MIN_ROAD_Y_M : -Infinity;
  const allStations: CorridorStation[] = [];
  const chainSummaries: RoadProfile['chains'] = [];
  const pinStations: RoadProfile['pinStations'] = [];
  const portalsOut: RoadProfile['portals'] = [];
  const hasSeaDist = typeof adapter.seaSignedDistAt === 'function';

  let totalLengthGameM = 0;
  let totalLengthGisM = 0;
  let globalMaxAbsPct = 0;
  let globalMaxUphillPct = 0;
  let globalMaxDownhillPct = 0;
  let globalMinRoadY = Infinity;
  let globalMaxRoadY = -Infinity;
  let totalViolations = 0;

  for (let c = 0; c < chainDataList.length; c++) {
    const chain = chainDataList[c];
    const anchors = anchorsPerChain[c].slice().sort((a, b) => a.u - b.u);
    for (let i = 1; i < anchors.length; i++) {
      if (Math.abs(anchors[i].u - anchors[i - 1].u) <= 1e-9) {
        throw new Error(`Co-located anchors "${anchors[i - 1].id}" and "${anchors[i].id}" on chain ${c}`);
      }
    }

    for (let i = 0; i < anchors.length; i++) {
      const anc = anchors[i];
      const baseAtAnc = interpolateChainAtU(chain, anc.u);
      const distStartM = baseAtAnc.sBaseGameM;
      const distEndM = chain.totalBaseGameM - baseAtAnc.sBaseGameM;
      if (distStartM < MIN_STATION_SPACING_M || distEndM < MIN_STATION_SPACING_M) {
        anc.u = distStartM <= distEndM ? 0 : 1;
      }
    }
    for (let i = 1; i < anchors.length; i++) {
      if (Math.abs(anchors[i].u - anchors[i - 1].u) <= 1e-9) {
        throw new Error(`Co-located anchors "${anchors[i - 1].id}" and "${anchors[i].id}" on chain ${c}`);
      }
    }

    const hasStart = anchors.length > 0 && anchors[0].u <= 1e-9;
    const hasEnd = anchors.length > 0 && anchors[anchors.length - 1].u >= 1 - 1e-9;
    const warpU: number[] = hasStart ? [] : [0];
    const warpDX: number[] = hasStart ? [] : [0];
    const warpDZ: number[] = hasStart ? [] : [0];

    for (let i = 0; i < anchors.length; i++) {
      const anc = anchors[i];
      anc.u = i === 0 && hasStart ? 0 : i === anchors.length - 1 && hasEnd ? 1 : anc.u;
      const base = interpolateChainAtU(chain, anc.u);
      warpU.push(anc.u);
      warpDX.push(anc.hasTargetGameXZ ? anc.targetGameX - base.baseX : 0);
      warpDZ.push(anc.hasTargetGameXZ ? anc.targetGameZ - base.baseZ : 0);
    }
    if (!hasEnd) {
      warpU.push(1);
      warpDX.push(0);
      warpDZ.push(0);
    }

    const warpX = buildQuinticOffsetWarp(warpU, warpDX);
    const warpZ = buildQuinticOffsetWarp(warpU, warpDZ);
    const evalReg = (uVal: number) => {
      const it = interpolateChainAtU(chain, uVal);
      return {
        gisX: it.gisX, gisY: it.gisY, gisZ: it.gisZ, sGisM: it.sGisM,
        gameX: it.baseX + evalQuinticOffsetWarp(warpX, uVal),
        gameZ: it.baseZ + evalQuinticOffsetWarp(warpZ, uVal),
      };
    };

    const splitU: number[] = [0];
    const splitAnc: Array<AttachedAnchor | null> = [hasStart ? anchors[0] : null];
    for (let i = 0; i < anchors.length; i++) {
      if ((i === 0 && hasStart) || (i === anchors.length - 1 && hasEnd)) continue;
      splitU.push(anchors[i].u);
      splitAnc.push(anchors[i]);
    }
    if (!(hasStart && hasEnd && anchors.length === 1)) {
      splitU.push(1);
      splitAnc.push(hasEnd ? anchors[anchors.length - 1] : null);
    }

    const vertexU = chain.cumGisS.map((s) => s / chain.totalGisM);
    const stationU: number[] = [splitU[0]];
    const stationAnc: Array<AttachedAnchor | null> = [splitAnc[0]];
    let curveGameLenM = 0;

    for (let seg = 0; seg < splitU.length - 1; seg++) {
      const uA = splitU[seg];
      const uB = splitU[seg + 1];
      const ancA = splitAnc[seg];
      const ancB = splitAnc[seg + 1];

      const knots: number[] = [uA];
      for (let v = 1; v < vertexU.length - 1; v++) {
        if (vertexU[v] > uA + 1e-12 && vertexU[v] < uB - 1e-12) knots.push(vertexU[v]);
      }
      knots.push(uB);

      const minPerKnot = Math.max(1, Math.ceil(32 / (knots.length - 1)));
      const sampleUs: number[] = [uA];
      for (let k = 0; k < knots.length - 1; k++) {
        const k0 = knots[k];
        const k1 = knots[k + 1];
        const p0 = evalReg(k0);
        const p1 = evalReg(k1);
        const subCount = Math.max(minPerKnot, Math.ceil(Math.hypot(p1.gameX - p0.gameX, p1.gameZ - p0.gameZ) / 2));
        for (let s = 1; s <= subCount; s++) sampleUs.push(k0 + (s / subCount) * (k1 - k0));
      }

      const cumSubS: number[] = new Array(sampleUs.length);
      cumSubS[0] = 0;
      let prevPt = evalReg(sampleUs[0]);
      let accSub = 0;
      for (let s = 1; s < sampleUs.length; s++) {
        const curPt = evalReg(sampleUs[s]);
        accSub += Math.hypot(curPt.gameX - prevPt.gameX, curPt.gameZ - prevPt.gameZ);
        cumSubS[s] = accSub;
        prevPt = curPt;
      }
      curveGameLenM += accSub;

      const nSteps = Math.max(1, Math.ceil(accSub / stationSpacingM));
      const isPinBounded = ancA !== null || ancB !== null;
      if (!isPinBounded && accSub >= MIN_STATION_SPACING_M && accSub / nSteps < MIN_STATION_SPACING_M) {
        throw new RangeError(`Chain ${c} subinterval ${accSub.toFixed(2)} m cannot partition into [8, ${stationSpacingM}] m`);
      }

      for (let step = 1; step < nSteps; step++) {
        const targetArc = (step / nSteps) * accSub;
        let lo = 0;
        let hi = cumSubS.length - 1;
        while (hi - lo > 1) {
          const mid = (lo + hi) >> 1;
          if (cumSubS[mid] <= targetArc) lo = mid;
          else hi = mid;
        }
        const span = cumSubS[hi] - cumSubS[lo];
        const frac = span > 0 ? (targetArc - cumSubS[lo]) / span : 0;
        stationU.push(sampleUs[lo] + frac * (sampleUs[hi] - sampleUs[lo]));
        stationAnc.push(null);
      }
      stationU.push(uB);
      stationAnc.push(ancB);
    }

    if (curveGameLenM < MIN_STATION_SPACING_M) {
      throw new RangeError(`Chain ${c} game length ${curveGameLenM.toFixed(3)} m < 8 m minimum`);
    }

    const count = stationU.length;
    const chainStartGlobal = allStations.length;
    const stGisX: number[] = new Array(count);
    const stGisY: number[] = new Array(count);
    const stGisZ: number[] = new Array(count);
    const stSgis: number[] = new Array(count);
    const stGameX: number[] = new Array(count);
    const stGameZ: number[] = new Array(count);
    const stSgame: number[] = new Array(count);
    const stTerrainY: number[] = new Array(count);
    const stLandFrac: number[] = new Array(count);
    const stSeaDist: number[] = new Array(count).fill(0);
    const preferredY: number[] = new Array(count);
    const fixedMask = new Uint8Array(count);
    const fixedValues: number[] = new Array(count).fill(0);

    for (let i = 0; i < count; i++) {
      const reg = evalReg(stationU[i]);
      const anc = stationAnc[i];
      stGisX[i] = reg.gisX;
      stGisY[i] = reg.gisY;
      stGisZ[i] = reg.gisZ;
      stSgis[i] = i === 0 ? 0 : reg.sGisM;
      stGameX[i] = anc !== null && anc.hasTargetGameXZ ? anc.targetGameX : reg.gameX;
      stGameZ[i] = anc !== null && anc.hasTargetGameXZ ? anc.targetGameZ : reg.gameZ;
      stSgame[i] = i > 0 ? stSgame[i - 1] + Math.hypot(stGameX[i] - stGameX[i - 1], stGameZ[i] - stGameZ[i - 1]) : 0;

      const fp = anc !== null && anc.footprintM !== undefined ? anc.footprintM : terrainFootprintM;
      const sample = adapter.sampleProjectedTerrainY(stGameX[i], stGameZ[i], fp);
      if (sample === null || typeof sample !== 'object' || !Number.isFinite(sample.heightM) || !Number.isFinite(sample.landFraction)) {
        throw new RangeError(`sampleProjectedTerrainY returned non-finite result at chain ${c} station ${i}`);
      }
      stTerrainY[i] = sample.heightM;
      stLandFrac[i] = sample.landFraction;

      if (hasSeaDist && adapter.seaSignedDistAt !== undefined) {
        const sd = adapter.seaSignedDistAt(stGameX[i], stGameZ[i]);
        if (!Number.isFinite(sd)) throw new RangeError(`seaSignedDistAt returned non-finite value at station ${i}`);
        stSeaDist[i] = sd;
      }

      preferredY[i] = route.routeRef === '11' && sample.heightM < TA11_MIN_ROAD_Y_M ? TA11_MIN_ROAD_Y_M : sample.heightM;
      if (anc !== null) {
        if (anc.heightMode === 'fixedPin' || anc.heightMode === 'portalFixed') {
          fixedMask[i] = 1;
          fixedValues[i] = anc.fixedY;
        } else if (anc.heightMode === 'portalProjected') {
          if (route.routeRef === '11' && sample.heightM < TA11_MIN_ROAD_Y_M) {
            throw new RangeError(`台11 portal "${anc.id}" projected terrain ${sample.heightM} < ${TA11_MIN_ROAD_Y_M} m`);
          }
          fixedMask[i] = 1;
          fixedValues[i] = sample.heightM;
        }
      }
    }

    const chainTotalGameM = stSgame[count - 1];
    if (chainTotalGameM < MIN_STATION_SPACING_M) {
      throw new RangeError(`Chain ${c} chord game length ${chainTotalGameM.toFixed(3)} m < 8 m minimum`);
    }

    const dsGameArr: number[] = new Array(count - 1);
    for (let i = 0; i < count - 1; i++) {
      dsGameArr[i] = stSgame[i + 1] - stSgame[i];
      if (!(dsGameArr[i] > 0)) throw new Error(`Zero game-space station spacing at chain ${c} segment ${i}`);
    }

    const solvedRoadY = solveChainHeights(preferredY, dsGameArr, gradeCapPct, fixedMask, fixedValues, floorY);
    const segGrades: number[] = new Array(count - 1);
    let chainMaxAbsGrade = 0;

    for (let i = 0; i < count - 1; i++) {
      const g = ((solvedRoadY[i + 1] - solvedRoadY[i]) / dsGameArr[i]) * 100;
      segGrades[i] = g;
      const absG = Math.abs(g);
      if (absG > chainMaxAbsGrade) chainMaxAbsGrade = absG;
      if (absG > globalMaxAbsPct) globalMaxAbsPct = absG;
      if (g > globalMaxUphillPct) globalMaxUphillPct = g;
      if (g < globalMaxDownhillPct) globalMaxDownhillPct = g;
      if (absG > gradeCapPct + GRADE_VIOLATION_TOL_PCT) totalViolations++;
    }

    let chainMinY = Infinity;
    let chainMaxY = -Infinity;
    for (let i = 0; i < count; i++) {
      const globalIdx = chainStartGlobal + i;
      const ry = solvedRoadY[i];
      if (ry < chainMinY) chainMinY = ry;
      if (ry > chainMaxY) chainMaxY = ry;
      if (ry < globalMinRoadY) globalMinRoadY = ry;
      if (ry > globalMaxRoadY) globalMaxRoadY = ry;

      const gradePct = i === 0 ? (count > 1 ? segGrades[0] : 0) : segGrades[i - 1];
      const anc = stationAnc[i];
      const station: CorridorStation = {
        index: globalIdx,
        chainIndex: c,
        chainStationIndex: i,
        gisX: stGisX[i],
        gisY: stGisY[i],
        gisZ: stGisZ[i],
        gameX: stGameX[i],
        gameZ: stGameZ[i],
        terrainY: stTerrainY[i],
        landFraction: stLandFrac[i],
        roadY: ry,
        gradePct,
        absGradePct: Math.abs(gradePct),
        sGameM: stSgame[i],
        sGisM: stSgis[i],
        ...(hasSeaDist ? { seaSignedDistM: stSeaDist[i] } : {}),
      };

      if (anc !== null) {
        station.pinId = anc.id;
        station.pinKind = anc.kind;
        if (anc.waterY !== undefined) station.waterY = anc.waterY;
        pinStations.push({
          id: anc.id, kind: anc.kind, stationIndex: globalIdx, chainIndex: c,
          gameX: stGameX[i], gameZ: stGameZ[i], roadY: ry,
        });
        if (anc.kind === 'portal') {
          portalsOut.push({
            id: anc.id,
            stationIndex: globalIdx,
            terrainY: stTerrainY[i],
            roadY: ry,
            heightMode: anc.heightMode === 'portalFixed' ? 'fixed' : 'projectedTerrain',
          });
        }
      }
      allStations.push(station);
    }

    const chainLenGis = stSgis[count - 1];
    totalLengthGameM += chainTotalGameM;
    totalLengthGisM += chainLenGis;
    chainSummaries.push({
      chainIndex: c,
      stationStart: chainStartGlobal,
      stationEnd: chainStartGlobal + count - 1,
      lengthGameM: chainTotalGameM,
      lengthGisM: chainLenGis,
      maxAbsGradePct: chainMaxAbsGrade,
      minRoadY: chainMinY,
      maxRoadY: chainMaxY,
    });
  }

  return {
    relationId: route.relationId,
    routeRef: route.routeRef,
    direction,
    stations: allStations,
    chains: chainSummaries,
    lengthGameM: totalLengthGameM,
    lengthGisM: totalLengthGisM,
    stationCount: allStations.length,
    maxGradePct: globalMaxAbsPct,
    maxAbsGradePct: globalMaxAbsPct,
    maxUphillPct: globalMaxUphillPct,
    maxDownhillPct: globalMaxDownhillPct,
    gradeCapPct,
    minRoadY: globalMinRoadY,
    maxRoadY: globalMaxRoadY,
    pinStations,
    portals: portalsOut,
    gradeSummary: {
      capPct: gradeCapPct,
      maxAbsPct: globalMaxAbsPct,
      maxUphillPct: globalMaxUphillPct,
      maxDownhillPct: globalMaxDownhillPct,
      violations: totalViolations,
      meetsCap: totalViolations === 0,
    },
    zeroNaN: true,
  };
}
