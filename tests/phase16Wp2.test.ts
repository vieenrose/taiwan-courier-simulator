import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { APPROVED_RELATION_IDS, STALE_RELATION_IDS, compileApprovedRoutes } from "../src/geo/osmHighwayCompiler";
import { YUCHANG_WEST_PORTAL_GIS, YUCHANG_EAST_PORTAL_GIS, gradeCapPctForRoute } from "../src/geo/corridorProfileSolver";
import { buildRoadPrisms, mergePrismBuffersByMaterial, RASTER_STAGE_ORDER } from "../src/world/roadPrismBuilder";
import { getEastTaiwanMap } from "../src/world/eastTaiwanMap";
import { getGameGisRegistration } from "../src/geo/gisRegistration";
import { getSolvedApprovedProfiles } from "../src/geo/osmCorridorProfiles";
import { TerrainField } from "../src/world/terrainField";
import { PADDY_RASTER_CONTRACT } from "../src/world/terrainField";

const ROOT = resolve(new URL("..", import.meta.url).pathname);
const sha = (rel: string) => createHash("sha256").update(readFileSync(resolve(ROOT, rel))).digest("hex");

describe("Phase 16 WP16.2 package + integration", () => {
  it("byte-identical package/protected files and real Gamma data", () => {
    assert.equal(sha("src/geo/osmHighwayCompiler.ts"), "2ea392374b2deada53e19534d3e68bf55b848ba5824484d7e502e95ac8de3fc1");
    assert.equal(sha("src/geo/corridorProfileSolver.ts"), "bd56f5d0a935f4113bb62a19a1623cbdb25f494f4df070061807e192ead6f70b");
    assert.equal(sha("src/world/roadPrismBuilder.ts"), "22c3e126a08099f8560f76dc427b2778ab4de78d4ccb2271efa44f510a3d4c9c");
    assert.equal(sha("src/geo/dtmSampler.ts"), "ee60f2eb052172c4eb59836c5abc7bc4cd6a1f92c0c72c5c84c79be81562922e");
    assert.equal(sha("src/geo/dtmMipPyramid.ts"), "b400439e0f943685abd15316ac51f0b2e0d33d065e502fa8d273c93a7c8002f6");
    assert.equal(sha("src/geo/anamorphicRelief.ts"), "8f770a37417622c571430145f1a775ceb5dda003b77a5b74356ce886affb2eb0");
    assert.equal(sha("src/world/paddyTerraceSolver.ts"), "69dc5cf839212581c41036da9ff447604dfb55c418d202f2859583a6df9cb75e");
    assert.equal(sha("public/data/roads_3826.geojson"), "e376b6b19e04c3404ae859f76c88d350b24567dfb0705c3ae4a830dca1f3f990");
    assert.equal(sha("public/data/waterways_3826.geojson"), "a6e752d111f5ed598617193790f9eb1a2979bbef929500e7a4c000f5f33fde0f");
  });

  it("OSM compiler contract: approved relations, stale hard fail, dedupe", () => {
    assert.equal(APPROVED_RELATION_IDS.length, 6);
    assert.ok((STALE_RELATION_IDS as readonly number[]).includes(4477920) && (STALE_RELATION_IDS as readonly number[]).includes(5700144));
    const fc = JSON.parse(readFileSync(resolve(ROOT, "public/data/roads_3826.geojson"), "utf8"));
    const compiled = compileApprovedRoutes(fc);
    assert.equal(compiled.routes.length, 6);
    const refs = new Set(compiled.routes.map((r: any) => r.routeRef));
    for (const ref of ["9", "11", "11甲", "30"]) assert.ok(refs.has(ref));
    for (const r of compiled.routes as any[]) {
      const ids = r.wayIds as number[];
      assert.ok(ids.length > 0 && new Set(ids).size === ids.length, "deduped by osm_way_id");
      assert.ok(r.polylines.length > 0 && r.edgeKeys.length > 0);
    }
    const stale = JSON.parse(JSON.stringify(fc));
    stale.features.push({ ...stale.features[0], id: "relation/4477920", properties: { ...stale.features[0].properties, relation_id: 4477920 } });
    assert.throws(() => compileApprovedRoutes(stale));
  });

  it("solved profiles honor grade caps, portal pin and pins; graph reseated", () => {
    const map: any = getEastTaiwanMap();
    const reg = getGameGisRegistration(map);
    const solved = getSolvedApprovedProfiles(map, reg)!;
    assert.ok(solved);
    assert.equal(solved.profiles.length, 6);
    for (const p of solved.profiles) {
      const cap = gradeCapPctForRoute(p.routeRef);
      assert.ok((p as any).maxAbsGradePct <= cap + 0.01, `${p.routeRef} max ${(p as any).maxAbsGradePct} > ${cap}`);
      for (const s of p.stations as any[]) assert.ok(typeof s.roadY === "number" && Number.isFinite(s.roadY));
    }
    assert.ok(solved.telemetry.pinCount === 12 && solved.telemetry.portalCount === 2);
    assert.ok(Math.abs(solved.telemetry.westPortalProjectedY - 189.24) < 0.05);
    assert.ok(YUCHANG_WEST_PORTAL_GIS && YUCHANG_EAST_PORTAL_GIS);
    assert.equal(map.depots.length, 8);
    assert.ok(map.reseatTelemetry.edgeMaxGrade <= 9.0 / 100);
    assert.ok(map.tunnelPortals.length === 2);
  });

  it("prism package merges <=2 materials / <=8 meshes, portals zero wing walls, ordered stamps", () => {
    const map: any = getEastTaiwanMap();
    const field = new TerrainField(map);
    const pkg = field.getPhase16PrismPackage();
    const tel = pkg.telemetry;
    assert.equal(tel.materialCount <= 2, true);
    assert.equal(tel.meshCount <= 8, true);
    assert.equal(tel.portalCount, 2);
    assert.equal(tel.seawallSpans > 0, true);
    assert.ok(tel.triangleCount > 10000 && tel.vertexCount > 5000);
    assert.deepEqual(RASTER_STAGE_ORDER.slice(0, 5), ["anamorphic","paddyBench","roadbedClearance","waterwayRecess","portalCutout"]);
    for (const p of pkg.built.portals) assert.equal(p.wingWallCount, 0);
    const merged = mergePrismBuffersByMaterial(pkg.built.chunkBuffers);
    assert.ok(merged.materialCount <= 2 && merged.meshCount <= 8);
  });

  it("terrain/paddy raster contract + prism stamps + 226 parents + 400-6000 flooded + 0 poke", () => {
    const map: any = getEastTaiwanMap();
    const field = new TerrainField(map);
    field.getCorridorRaster();
    const tel: any = field.getPhase16bTerrainTelemetry();
    const p = tel.paddy;
    assert.equal(p.parentParcels, 226);
    assert.ok(p.floodedSubParcels >= 400 && p.floodedSubParcels <= 6000, `flooded=${p.floodedSubParcels}`);
    assert.ok(p.rasterMaxTerrainMinusWaterM <= -0.02, `maxTM=${p.rasterMaxTerrainMinusWaterM}`);
    assert.ok(p.rasterPokeThroughViolations === 0);
    assert.ok(p.rasterWaterMinusPerimeterP99M <= 0.52, `p99=${p.rasterWaterMinusPerimeterP99M}`);
    assert.equal(PADDY_RASTER_CONTRACT.maxCrossLeafSlopeTan, 0.045);
    const stamps: any = tel.prismStamps;
    assert.ok(stamps && /roadbedClearance/.test(JSON.stringify(stamps)) && /slopeLimit/.test(JSON.stringify(stamps)));
  });
});
