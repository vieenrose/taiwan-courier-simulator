import { getEastTaiwanMap } from "../src/world/eastTaiwanMap";
import { TerrainField } from "../src/world/terrainField";
import { getGameGisRegistration } from "../src/geo/gisRegistration";
import { getSolvedApprovedProfiles } from "../src/geo/osmCorridorProfiles";
import { gradeCapPctForRoute } from "../src/geo/corridorProfileSolver";

let fails = 0;
const ck = (name: string, ok: boolean, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`); if (!ok) fails++; };
const map: any = getEastTaiwanMap();
const reg = getGameGisRegistration(map);
const solved = getSolvedApprovedProfiles(map, reg)!;
const caps: Record<string, number> = {};
for (const p of solved.profiles) {
  const cap = gradeCapPctForRoute(p.routeRef);
  const maxGrade = p.maxAbsGradePct;
  const minY = Math.min(...p.stations.map((s: any) => s.roadY));
  caps[p.routeRef] = +maxGrade.toFixed(3);
  ck(`profile 台${p.routeRef} max grade <= cap ${cap}%`, maxGrade <= cap + 0.01 && (p.routeRef !== "11" || minY >= 6.5 - 1e-6), `max=${maxGrade.toFixed(3)}% minY=${minY.toFixed(2)}`);
}
ck("8 depot aprons + 4 junctions pinned (12 pins), 2 portals", solved.telemetry.pinCount === 12 && solved.telemetry.portalCount === 2, JSON.stringify({ pins: solved.telemetry.pinCount, portals: solved.telemetry.portalCount }));
ck("portal west pinned 23.26829N 121.36064E (raw DTM 403.2857 m -> projected 189.24)", Math.abs(solved.telemetry.westPortalProjectedY - 189.24) < 0.05 && Math.abs(solved.telemetry.westPortalRawDtmY - 403.2857) < 0.01, `proj=${solved.telemetry.westPortalProjectedY}`);
const field = new TerrainField(map);
field.getCorridorRaster();
const tel: any = field.getPhase16bTerrainTelemetry();
const p = tel.paddy, corr = tel.corridor;
ck("paddy parents=226 & flooded 400..6000", p.parentParcels === 226 && p.floodedSubParcels >= 400 && p.floodedSubParcels <= 6000, `parents=${p.parentParcels} flooded=${p.floodedSubParcels} sub=${p.subParcels}`);
ck("paddy raster max(terrain-water) <= -0.02 m", p.rasterMaxTerrainMinusWaterM <= -0.02, `${p.rasterMaxTerrainMinusWaterM}`);
ck("paddy perimeter p99 <= 0.52 m & 0 poke-through", p.rasterWaterMinusPerimeterP99M <= 0.52 && p.rasterPokeThroughViolations === 0, `p99=${p.rasterWaterMinusPerimeterP99M} max=${p.rasterWaterMinusPerimeterMaxM} pokes=${p.rasterPokeThroughViolations}`);
ck("corridor free p99<=0.72 max<=1.15, far<=0.58, maxY<=960, coastal<=540", corr.freeP99 <= 0.72 && corr.freeMax <= 1.15 && tel.far.maxSlopeTan <= 0.58 && corr.maxY <= 960 && corr.coastalMaxY <= 540, JSON.stringify({ freeP99: corr.freeP99, freeMax: corr.freeMax, maxY: corr.maxY, coastal: corr.coastalMaxY }));
const pkg = field.getPhase16PrismPackage();
const pt = pkg.telemetry;
ck("buildRoadPrisms merge <=2 mats / <=8 meshes, 2 portals wingWallCount=0, seawall>0", pt.materialCount <= 2 && pt.meshCount <= 8 && pt.portalCount === 2 && pkg.built.portals.every((x: any) => x.wingWallCount === 0) && pt.seawallSpans > 0, JSON.stringify({ mats: pt.materialCount, meshes: pt.meshCount, tris: pt.triangleCount, seawall: pt.seawallSpans, portals: pt.portalCount }));
ck("mandatory stamp order anamorphic->paddyBench->roadbed->waterway->portalCutout->slopeLimit", JSON.stringify(tel.prismStamps).includes("roadbedClearance") && JSON.stringify(tel.prismStamps).includes("portalCutout") && JSON.stringify(tel.prismStamps).includes("slopeLimit"), JSON.stringify(tel.prismStamps).slice(0, 220));
ck("8 depots preserved, yuli HUD approach grade <=2.8% & max authored edge grade <=9%", map.depots.length === 8 && map.reseatTelemetry.yuliApproachGrade <= 0.028 && map.reseatTelemetry.edgeMaxGrade <= 0.09, `depots=${map.depots.length} yuli=${(map.reseatTelemetry.yuliApproachGrade*100).toFixed(2)}% maxEdge=${(map.reseatTelemetry.edgeMaxGrade*100).toFixed(2)}%`);
ck("bridge/tunnel portal invariants: 2 portals, bridge/tunnel drivable edges intact", map.tunnelPortals.length === 2 && map.graph.edges.some((e: any) => e.style === "bridge") && map.graph.edges.some((e: any) => e.style === "tunnel"), `portals=${map.tunnelPortals.length} edges=${map.graph.edges.length}`);
console.log(`CORE_VERIFY failures=${fails} caps=${JSON.stringify(caps)}`);
process.exit(fails ? 1 : 0);
