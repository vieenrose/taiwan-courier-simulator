/**
 * Phase 16 WP16.2 runtime road-prism package wiring.
 *
 * Builds game-aligned prism profiles directly from the re-seated road graph
 * (so every concrete ditch / retaining wall / guardrail / seawall / culvert /
 * portal collar sits exactly on the rendered road ribbons and Havok/ground
 * corridor), projects the true pyramid->anamorphic terrain, the real OSM
 * game-space coastline and real EPSG:3826 waterways into the frozen Gemini
 * `buildRoadPrisms` package, and caches the merged meshes + ordered raster
 * stamps for TerrainField and ChunkStreamer.
 */
import type { EastTaiwanMapData } from "./eastTaiwanMap";
import type { GameGisRegistration } from "../geo/gisRegistration";
import { getWp2PrismWaterways } from "../geo/phase16Wp2Assets";
import {
  buildRoadPrisms,
  PRISM_MATERIALS,
  type BuiltRoadPrisms,
  type PrismRoadProfile,
  type PrismProfileStation,
  type PrismWaterwayInput,
  type TunnelPortalSpec,
} from "./roadPrismBuilder";
import { YUCHANG_WEST_PORTAL_GIS, YUCHANG_EAST_PORTAL_GIS } from "../geo/corridorProfileSolver";
import { CORRIDOR_GRID } from "./terrainField";

export interface Phase16PrismPackage {
  readonly built: BuiltRoadPrisms;
  readonly profiles: readonly PrismRoadProfile[];
  readonly telemetry: {
    profileCount: number;
    chainCount: number;
    stationCount: number;
    seawallSpans: number;
    qualifyingCrossings: number;
    nonQualifyingCrossings: number;
    portalCount: number;
    stampCount: number;
    materialCount: number;
    meshCount: number;
    vertexCount: number;
    triangleCount: number;
    cutSideCount: number;
    fillSideCount: number;
    flatSideCount: number;
    buildMs: number;
    materials: string[];
    portalWest: { x: number; z: number; roadY: number } | null;
    portalEast: { x: number; z: number; roadY: number } | null;
  };
}

const ROUTE_CODE_TO_REF: Readonly<Record<string, string>> = Object.freeze({
  "台9線": "9",
  "台11線": "11",
  "台11甲": "11甲",
  "台30線": "30",
});

/** Build game-space coast polyline from the transformed OSM coastline table. */
export function buildGameSpaceCoastPolyline(map: EastTaiwanMapData, reg: GameGisRegistration): [number, number][] {
  const pts: [number, number][] = [];
  for (let z = -6720; z <= 6720; z += 10) {
    pts.push([map.coastXAtZ(z), z]);
  }
  void reg;
  return pts;
}

function buildProfilesFromGraph(map: EastTaiwanMapData, reg: GameGisRegistration): { profiles: PrismRoadProfile[]; chainCount: number; stationCount: number } {
  const profiles: PrismRoadProfile[] = [];
  let chainCount = 0;
  let stationCount = 0;
  let globalStationIndex = 0;
  let relationIdBase = 9009;
  const routeRefs = ["9", "11", "11甲", "30"] as const;
  for (const routeRef of routeRefs) {
    const code = Object.keys(ROUTE_CODE_TO_REF).find((k) => ROUTE_CODE_TO_REF[k] === routeRef);
    if (!code) continue;
    // Bridge/tunnel carriageways are already authored with their own deck/railings
    // and terrain gorges; excluding them from prism roadbed stamps prevents a
    // spurious locked roadbed rectangle across deep river gorges/tunnel bores
    // while portal collars still match the adjacent approach endpoints.
    const edges = map.graph.edges.filter((e) => e.routeCode === code && e.style !== "bridge" && e.style !== "tunnel");
    const stations: PrismProfileStation[] = [];
    let chainIdx = 0;
    for (const edge of edges) {
      if (edge.samples.length < 2) continue;
      let sGis = 0;
      let prevGis: { x: number; z: number } | null = null;
      for (let i = 0; i < edge.samples.length; i++) {
        const s = edge.samples[i];
        const g = reg.mapGameToGis(s.x, s.z);
        if (prevGis) sGis += Math.hypot(g.x - prevGis.x, g.z - prevGis.z);
        prevGis = g;
        const j = reg.localJacobian(s.x, s.z, 4);
        const terr = reg.sampleProjectedTerrain(s.x, s.z, Math.max(20, 40 * Math.max(1, j.jx, j.jz)), j);
        stations.push({
          index: globalStationIndex++,
          chainIndex: chainIdx,
          chainStationIndex: i,
          gisX: g.x,
          gisY: g.z,
          gisZ: s.y,
          gameX: s.x,
          gameZ: s.z,
          terrainY: terr.height,
          landFraction: terr.landFraction,
          roadY: s.y,
          sGameM: s.s,
          sGisM: sGis,
        });
        stationCount++;
      }
      chainIdx++;
      chainCount++;
    }
    if (stations.length >= 2) {
      profiles.push({
        relationId: relationIdBase++,
        routeRef,
        direction: "single",
        stations,
      });
    }
  }
  return { profiles, chainCount, stationCount };
}

const packageCache = new WeakMap<EastTaiwanMapData, Phase16PrismPackage>();

export function buildOrGetPhase16PrismPackage(
  map: EastTaiwanMapData,
  reg: GameGisRegistration,
  corridorTerrainY?: (gameX: number, gameZ: number) => number,
): Phase16PrismPackage {
  const hit = packageCache.get(map);
  if (hit) return hit;
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  const { profiles, chainCount, stationCount } = buildProfilesFromGraph(map, reg);
  const rasterGrid = {
    heights: new Float32Array(CORRIDOR_GRID.cols * CORRIDOR_GRID.rows),
    cols: CORRIDOR_GRID.cols,
    rows: CORRIDOR_GRID.rows,
    cellM: CORRIDOR_GRID.cellM,
    originX: CORRIDOR_GRID.xMin,
    originZ: CORRIDOR_GRID.zMin,
  };
  const coastPoly = buildGameSpaceCoastPolyline(map, reg);
  const waterways: PrismWaterwayInput[] = getWp2PrismWaterways().map((w) => ({
    id: w.id,
    waterway: w.waterway,
    ...(w.name ? { name: w.name } : {}),
    coordinates: w.coordinates,
  }));
  const portals: TunnelPortalSpec[] = [
    {
      id: "yuchang_west",
      routeRef: "30",
      gisX: YUCHANG_WEST_PORTAL_GIS.gisX,
      gisY: YUCHANG_WEST_PORTAL_GIS.gisY,
      direction: "west",
      searchToleranceM: 500,
    },
    {
      id: "yuchang_east",
      routeRef: "30",
      gisX: YUCHANG_EAST_PORTAL_GIS.gisX,
      gisY: YUCHANG_EAST_PORTAL_GIS.gisY,
      direction: "east",
      searchToleranceM: 500,
    },
  ];
  const built = buildRoadPrisms({
    profiles,
    terrain: {
      sampleTerrainY(gameX: number, gameZ: number, footprintM: number) {
        if (corridorTerrainY) {
          // Match the rendered corridor terrain (pyramid->anamorphic + graded road bench).
          return { heightM: corridorTerrainY(gameX, gameZ), landFraction: 1 };
        }
        const j = reg.localJacobian(gameX, gameZ, 4);
        const terr = reg.sampleProjectedTerrain(gameX, gameZ, Math.max(20, footprintM * Math.max(1, j.jx, j.jz)), j);
        return { heightM: terr.height, landFraction: terr.landFraction };
      },
    },
    classifyOffsetM: 40,
    rasterGrid,
    coastline: {
      polylines: [coastPoly],
      shoreDistanceAt: (x: number, z: number) => Math.abs(reg.signedSeaDistance(x, z)),
    },
    waterways,
    portals,
    chunkLengthM: 20000,
  });
  const dt = (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0;
  const west = built.portals.find((p) => p.id === "yuchang_west") ?? null;
  const east = built.portals.find((p) => p.id === "yuchang_east") ?? null;
  const pkg: Phase16PrismPackage = {
    built,
    profiles,
    telemetry: {
      profileCount: profiles.length,
      chainCount,
      stationCount,
      seawallSpans: built.seawallSpans.length,
      qualifyingCrossings: built.stats.qualifyingCrossings,
      nonQualifyingCrossings: built.stats.nonQualifyingCrossings,
      portalCount: built.portals.length,
      stampCount: built.stats.stampCount,
      materialCount: built.merged.materialCount,
      meshCount: built.merged.meshCount,
      vertexCount: built.stats.vertexCount,
      triangleCount: built.stats.triangleCount,
      cutSideCount: built.stats.cutSideCount,
      fillSideCount: built.stats.fillSideCount,
      flatSideCount: built.stats.flatSideCount,
      buildMs: +dt.toFixed(1),
      materials: [...PRISM_MATERIALS],
      portalWest: west ? { x: west.gameX, z: west.gameZ, roadY: west.roadY } : null,
      portalEast: east ? { x: east.gameX, z: east.gameZ, roadY: east.roadY } : null,
    },
  };
  packageCache.set(map, pkg);
  return pkg;
}
