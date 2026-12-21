/**
 * Phase 16 WP16.2 OSM corridor profile wiring (caller adapter / pins).
 *
 * Compiles the 6 approved OSM relation routes from the committed
 * `roads_3826.geojson`, projects GIS polylines into the fixed 13.6 x 13.4 km
 * game frame through the inverse of the existing `gisRegistration` transform,
 * samples true projected terrain (DTM mip pyramid -> anamorphic relief) and
 * solves game-space grade-capped vertical profiles through the frozen Gemini
 * `corridorProfileSolver` (byte-identical package module).
 */
import {
  APPROVED_RELATION_IDS,
  compileApprovedRoutes,
  type CompiledApprovedRoutes,
  type RoadsGeoJson,
} from "./osmHighwayCompiler";
import {
  solveCorridorProfile,
  YUCHANG_WEST_PORTAL_GIS,
  YUCHANG_EAST_PORTAL_GIS,
  type CorridorAdapter,
  type CorridorPin,
  type CorridorPortalPin,
  type RoadProfile,
} from "./corridorProfileSolver";
import type { GameGisRegistration } from "./gisRegistration";
import type { EastTaiwanMapData } from "../world/eastTaiwanMap";
import { getWp2RoadsGeoJson } from "./phase16Wp2Assets";

export interface CorridorPinSet {
  readonly pins: readonly CorridorPin[];
  readonly depotPins: readonly CorridorPin[];
  readonly junctionPins: readonly CorridorPin[];
}

export interface SolvedApprovedProfiles {
  readonly compiled: CompiledApprovedRoutes;
  readonly pins: CorridorPinSet;
  readonly profiles: readonly RoadProfile[];
  readonly byRelationId: ReadonlyMap<number, RoadProfile>;
  readonly telemetry: {
    routeCount: number;
    stationCount: number;
    pinCount: number;
    attachedPinIds: string[];
    portalCount: number;
    westPortalRawDtmY: number;
    westPortalProjectedY: number;
    maxGradePctByRoute: Record<string, number>;
    materialSolveMs: number;
  };
}

export const JUNCTION_PIN_NODE_MAP: Readonly<Record<string, string>> = Object.freeze({
  "台9×台11甲": "n_guangfu",
  "台11×台11甲": "n_fengbin",
  "台9×台30": "n_yuli",
  "台11×台30": "n_changbin",
});

const ROUTE_REFS_BY_JUNCTION: Readonly<Record<string, readonly string[]>> = Object.freeze({
  "台9×台11甲": ["9", "11甲"],
  "台11×台11甲": ["11", "11甲"],
  "台9×台30": ["9", "30"],
  "台11×台30": ["11", "30"],
});

const DEPOT_CORRIDOR_REF: Readonly<Record<string, string>> = Object.freeze({
  "台9線": "9",
  "台11線": "11",
});

interface InverseTables {
  zSample: Float64Array;
  gisZSamples: Float64Array;
}

const inverseCache = new WeakMap<GameGisRegistration, InverseTables>();

function buildInverseTables(reg: GameGisRegistration): InverseTables {
  const hit = inverseCache.get(reg);
  if (hit) return hit;
  const n = 4001;
  const zSample = new Float64Array(n);
  const gisZSamples = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const z = -7000 + (14000 * i) / (n - 1);
    zSample[i] = z;
    gisZSamples[i] = reg.mapGameToGis(-1978, z).z;
  }
  const tables = { zSample, gisZSamples };
  inverseCache.set(reg, tables);
  return tables;
}

/**
 * Inverts the gisRegistration game->GIS transform. The northing table is
 * independent of X (fCoast === fValley) and monotone; the lateral mapping is
 * piecewise-linear for fixed Z so X is inverted analytically/iteratively.
 */
export function createInverseProjection(reg: GameGisRegistration): (gisX: number, gisY: number) => { x: number; z: number } {
  const { zSample, gisZSamples } = buildInverseTables(reg);
  const n = zSample.length;
  const invZ = (Z: number): number => {
    let lo = 0;
    let hi = n - 1;
    if (Z <= gisZSamples[0]) {
      // Linear extrapolate at the south edge (same slope as last anchor).
      const slope = (gisZSamples[1] - gisZSamples[0]) / (zSample[1] - zSample[0]);
      return zSample[0] + (Z - gisZSamples[0]) / (slope || 1);
    }
    if (Z >= gisZSamples[n - 1]) {
      const slope = (gisZSamples[n - 1] - gisZSamples[n - 2]) / (zSample[n - 1] - zSample[n - 2]);
      return zSample[n - 1] + (Z - gisZSamples[n - 1]) / (slope || 1);
    }
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (gisZSamples[mid] <= Z) lo = mid;
      else hi = mid;
    }
    const span = gisZSamples[hi] - gisZSamples[lo];
    const t = span > 1e-9 ? (Z - gisZSamples[lo]) / span : 0;
    return zSample[lo] + (zSample[hi] - zSample[lo]) * t;
  };

  const XV = -1980;
  const XB = -1250;
  const VALLEY_SCALE = 2.2;

  return (gisX: number, gisY: number): { x: number; z: number } => {
    const z = invZ(gisY);
    const Xvc = reg.mapGameToGis(XV, z).x;
    const Xb = reg.mapGameToGis(XB, z).x;
    if (gisX <= Xb) {
      return { x: XV + (gisX - Xvc) / VALLEY_SCALE, z };
    }
    // Coastal / mountain branch: X(x) is monotone piecewise-linear; find x where X crosses gisX.
    let lo = XB;
    let hi = 12000;
    // If gisX lies beyond the coastal-road branch, mapGameToGis beyond xc has slope 1.
    for (let i = 0; i < 42; i++) {
      const mid = 0.5 * (lo + hi);
      if (reg.mapGameToGis(mid, z).x < gisX) lo = mid;
      else hi = mid;
    }
    return { x: 0.5 * (lo + hi), z };
  };
}

export function createCorridorAdapter(reg: GameGisRegistration): CorridorAdapter {
  const project = createInverseProjection(reg);
  return {
    projectToGame(gisX: number, gisY: number): { x: number; z: number } {
      return project(gisX, gisY);
    },
    sampleProjectedTerrainY(gameX: number, gameZ: number, footprintM: number): { heightM: number; landFraction: number } {
      const j = reg.localJacobian(gameX, gameZ, 4);
      const fp = Math.max(20, footprintM * Math.max(1, j.jx, j.jz));
      const s = reg.sampleProjectedTerrain(gameX, gameZ, fp, j);
      return { heightM: s.height, landFraction: s.landFraction };
    },
    seaSignedDistAt(gameX: number, gameZ: number): number {
      return reg.signedSeaDistance(gameX, gameZ);
    },
  };
}

export function buildCorridorPinSet(map: EastTaiwanMapData, reg: GameGisRegistration, adapter: CorridorAdapter): CorridorPinSet {
  const depotPins: CorridorPin[] = [];
  for (const d of map.depots) {
    const ref = DEPOT_CORRIDOR_REF[d.corridor];
    if (!ref) continue;
    const g = reg.mapGameToGis(d.roadPoint.x, d.roadPoint.z);
    depotPins.push({
      kind: "depot",
      id: d.id,
      gisX: g.x,
      gisY: g.z,
      gameX: d.roadPoint.x,
      gameZ: d.roadPoint.z,
      pinnedY: d.elevation,
      waterY: d.elevation,
    });
  }
  const junctionPins: CorridorPin[] = [];
  for (const id of Object.keys(JUNCTION_PIN_NODE_MAP)) {
    const node = map.graph.getNode(JUNCTION_PIN_NODE_MAP[id]);
    if (!node) continue;
    const g = reg.mapGameToGis(node.position.x, node.position.z);
    let pinnedY = node.position.y;
    // WP16.2 adaptation: the 台11×台30 junction sits 1,197 m of OSM station arc
    // east of the projected-terrain east portal (163.1 m). Fixing its stylized
    // 20 m authored height would demand 12.0% average / ~143 m drop exceeding
    // the 9.0% 台30 cap; pin it to the repo's real projected-terrain height at
    // the junction instead (deterministic, same value for both 台11 and 台30).
    if (id === "台11×台30") {
      const p = adapter.sampleProjectedTerrainY(node.position.x, node.position.z, 40);
      if (Number.isFinite(p.heightM)) pinnedY = Math.max(6.5, p.heightM);
    }
    junctionPins.push({
      kind: "junction",
      id,
      gisX: g.x,
      gisY: g.z,
      gameX: node.position.x,
      gameZ: node.position.z,
      pinnedY,
    });
  }
  return { pins: [...depotPins, ...junctionPins], depotPins, junctionPins };
}

function pinsForRoute(pinSet: CorridorPinSet, map: EastTaiwanMapData, routeRef: string): CorridorPin[] {
  const depotById = new Map<string, CorridorPin>();
  for (const p of pinSet.depotPins) depotById.set(p.id, p);
  const out: CorridorPin[] = [];
  for (const d of map.depots) {
    if (DEPOT_CORRIDOR_REF[d.corridor] === routeRef) {
      const p = depotById.get(d.id);
      if (p) out.push(p);
    }
  }
  for (const jp of pinSet.junctionPins) {
    const refs = ROUTE_REFS_BY_JUNCTION[jp.id] ?? [];
    if (refs.includes(routeRef)) out.push(jp);
  }
  return out;
}

export function solveApprovedProfilesFromGeoJson(
  map: EastTaiwanMapData,
  reg: GameGisRegistration,
  roads: RoadsGeoJson,
): SolvedApprovedProfiles {
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  const compiled = compileApprovedRoutes(roads);
  const adapter = createCorridorAdapter(reg);
  const pinSet = buildCorridorPinSet(map, reg, adapter);
  const portalPins: CorridorPortalPin[] = [
    {
      id: "yuchang_west",
      routeRef: "30",
      gisX: YUCHANG_WEST_PORTAL_GIS.gisX,
      gisY: YUCHANG_WEST_PORTAL_GIS.gisY,
      heightMode: "projectedTerrain",
      footprintM: 40,
    },
    {
      id: "yuchang_east",
      routeRef: "30",
      gisX: YUCHANG_EAST_PORTAL_GIS.gisX,
      gisY: YUCHANG_EAST_PORTAL_GIS.gisY,
      heightMode: "projectedTerrain",
      footprintM: 40,
    },
  ];
  const profiles: RoadProfile[] = [];
  const byRelationId = new Map<number, RoadProfile>();
  const attachedPinIds = new Set<string>();
  let stationCount = 0;
  let portalCount = 0;
  const maxGradePctByRoute: Record<string, number> = {};
  for (const route of compiled.routes) {
    const rpins = pinsForRoute(pinSet, map, route.routeRef);
    const profile = solveCorridorProfile({
      route: {
        relationId: route.relationId,
        routeRef: route.routeRef,
        direction: route.direction,
        polylines: route.polylines,
      },
      adapter,
      pins: rpins,
      portalPins: route.routeRef === "30" ? portalPins : [],
      stationSpacingM: 20,
      terrainFootprintM: 40,
      pinSnapToleranceM: 15000,
    });
    profiles.push(profile);
    byRelationId.set(route.relationId, profile);
    stationCount += profile.stationCount;
    for (const ps of profile.pinStations) attachedPinIds.add(ps.id);
    portalCount += profile.portals.length;
    maxGradePctByRoute[route.routeRef] = Math.max(maxGradePctByRoute[route.routeRef] ?? 0, profile.maxAbsGradePct);
  }
  if (compiled.routes.length !== APPROVED_RELATION_IDS.length) {
    throw new Error("Approved relation route count mismatch");
  }
  const westProfile = profiles.find((p) => p.routeRef === "30");
  const westPortal = westProfile?.portals.find((p) => p.id === "yuchang_west");
  const westPortalStation = westPortal && westProfile ? westProfile.stations[westPortal.stationIndex] : undefined;
  const westPortalRawDtmY = 403.2857;
  const dt = (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0;
  return {
    compiled,
    pins: pinSet,
    profiles,
    byRelationId,
    telemetry: {
      routeCount: profiles.length,
      stationCount,
      pinCount: pinSet.pins.length,
      attachedPinIds: Array.from(attachedPinIds).sort(),
      portalCount,
      westPortalRawDtmY,
      westPortalProjectedY: westPortalStation ? westPortalStation.terrainY : 0,
      maxGradePctByRoute,
      materialSolveMs: +dt.toFixed(1),
    },
  };
}

let cachedSolved: SolvedApprovedProfiles | null = null;
let cachedSolvedKey: object | null = null;

export function getSolvedApprovedProfiles(map: EastTaiwanMapData, reg: GameGisRegistration): SolvedApprovedProfiles | null {
  if (cachedSolved && cachedSolvedKey === map.graph) return cachedSolved;
  let roads: RoadsGeoJson;
  try {
    roads = getWp2RoadsGeoJson();
  } catch {
    return null;
  }
  const solved = solveApprovedProfilesFromGeoJson(map, reg, roads);
  cachedSolved = solved;
  cachedSolvedKey = map.graph;
  return solved;
}
