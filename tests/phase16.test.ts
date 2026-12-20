import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import zlib from "node:zlib";

import {
  DTM_WIDTH, DTM_HEIGHT, DTM_PIXEL_COUNT, DTM_RAW_BYTES, DTM_U16_MIN, DTM_U16_MAX,
  validateDtmRaster, decodeDtmU16, sampleDtm, sampleDtmHeight, sampleDtmNormal,
  colToX, rowToZ, heightFromU16,
} from "../src/geo/dtmSampler";
import { buildTerrainTile, terrainStrideForTier } from "../src/terrain/terrainBuffers";
import {
  DTM_ASSET_HEIGHT, DTM_ASSET_LAND_PIXELS, DTM_ASSET_RAW_BYTES, DTM_ASSET_SEA_PIXELS,
  DTM_ASSET_U16_MAX, DTM_ASSET_U16_MIN, DTM_ASSET_WIDTH, DTM_GZ_BYTES, DTM_GZ_SHA256,
  DTM_RAW_SHA256, COASTLINE_ASSET_SHA256, COASTLINE_ASSET_BYTES,
} from "../src/geo/phase16GeneratedData";
import {
  DTM_GZ_PATH, getDtmRaster, getOsmCoastline, loadDtmAsset, loadCoastlineAsset,
} from "../src/geo/dtmAsset";
import {
  OSM_RELATION_IDS, OSM_ROUTE_RELATION_WHITELIST, OSM_STALE_RELATION_IDS,
  YULI_TUNNEL_WEST_PORTAL, YULI_TUNNEL_EAST_PORTAL_REF, LEGACY_OFFROUTE_YULI_940_6,
  SEA_LEVEL_Y, SEA_RAMP_SPEC, routeRelationIdsForRef, dedupeOsmWaysByOsmWayId,
  osmWayKey, P16_BUDGET_SPEC,
} from "../src/geo/phase16Specs";
import { getGameGisRegistration } from "../src/geo/gisRegistration";
import { getEastTaiwanMap } from "../src/world/eastTaiwanMap";
import { TerrainField, CORRIDOR_GRID, ROAD_BED_DEPTH_M } from "../src/world/terrainField";

const ROOT = resolve(new URL("..", import.meta.url).pathname);
const PUBLIC = resolve(ROOT, "public");
const DIST = resolve(ROOT, "dist");

function sha256(buf: Uint8Array | string): string {
  return createHash("sha256").update(buf).digest("hex");
}

function hashTile(t: ReturnType<typeof buildTerrainTile>): string {
  const h = createHash("sha256");
  for (const arr of [t.positions, t.normals, t.uvs, t.indices, t.landMask]) {
    h.update(new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength));
  }
  return h.digest("hex");
}

function crossY(pos: Float32Array, idx: Uint32Array, tri: number): number {
  const ia = idx[tri * 3], ib = idx[tri * 3 + 1], ic = idx[tri * 3 + 2];
  const ax = pos[ia * 3], ay = pos[ia * 3 + 1], az = pos[ia * 3 + 2];
  const bx = pos[ib * 3], by = pos[ib * 3 + 1], bz = pos[ib * 3 + 2];
  const cx = pos[ic * 3], cy = pos[ic * 3 + 1], cz = pos[ic * 3 + 2];
  const ux = bx - ax, uy = by - ay, uz = bz - az;
  const vx = cx - ax, vy = cy - ay, vz = cz - az;
  // (u x v).y = uz*vx - ux*vz
  return uz * vx - ux * vz;
}

const SYNTH_U16 = new Uint16Array([
  800, 800, 1250, 1500,
  800, 1100, 1200, 1400,
  1050, 1150, 1300, 1450,
  1000, 1200, 1350, 800,
]);
const SYNTH = { width: 4, height: 4, data: SYNTH_U16 };

describe("Phase 16 WP16.1: 16-bit DTM ingest & real MOI data contract", () => {
  it("ships deterministic gzip raw-u16 DTM asset with exact bytes/hash/stats (no 8-bit path)", () => {
    const gzPath = resolve(PUBLIC, DTM_GZ_PATH);
    assert.equal(existsSync(gzPath), true, "public/data DTM gzip asset missing");
    const gz = readFileSync(gzPath);
    assert.equal(gz.byteLength, DTM_GZ_BYTES);
    assert.equal(sha256(gz), DTM_GZ_SHA256);
    const raw = new Uint8Array(zlib.gunzipSync(gz));
    assert.equal(raw.byteLength, DTM_ASSET_RAW_BYTES);
    assert.equal(DTM_ASSET_RAW_BYTES, 36_000_000);
    assert.equal(sha256(raw), DTM_RAW_SHA256);
    const data = new Uint16Array(raw.buffer, raw.byteOffset, DTM_PIXEL_COUNT);
    const raster = decodeDtmU16(data, DTM_ASSET_WIDTH, DTM_ASSET_HEIGHT, { strict: true });
    const stats = validateDtmRaster(raster, { strict: true });
    assert.equal(stats.width, 3000);
    assert.equal(stats.height, 6000);
    assert.equal(stats.u16Min, 800);
    assert.equal(stats.u16Max, 36591);
    assert.equal(stats.seaPixels, DTM_ASSET_SEA_PIXELS);
    assert.equal(stats.landPixels, DTM_ASSET_LAND_PIXELS);
    assert.equal(DTM_ASSET_SEA_PIXELS + DTM_ASSET_LAND_PIXELS, 18_000_000);
    // runtime telemetry populated by the same loader path
    const loaded = getDtmRaster();
    assert.equal(loaded.data.length, 18_000_000);
    assert.equal(loaded.data instanceof Uint16Array, true);
  });

  it("real DTM landmarks through packaged sampleDtm match MOI values", () => {
    const r = getDtmRaster();
    const cases: [string, number, number, number][] = [
      ["花蓮港", 22409.3, 47838.8, 3.7],
      ["池上", -20221.7, -50760.5, 266.2],
      ["成功漁港", -2960.6, -50814.0, 5.5],
      ["光復", 943.3, 12097.7, 123.1],
      ["豐濱", 10865.5, 4488.9, 15.0],
      ["玉里", -10300.3, -24475.8, 135.5],
    ];
    for (const [name, x, z, exp] of cases) {
      const s = sampleDtm(r, x, z);
      assert.equal(s.isSea, false, `${name} should be land`);
      assert.ok(Math.abs(s.height - exp) <= 0.6, `${name} expected ${exp}±0.6, got ${s.height.toFixed(2)}`);
    }
    const ocean = sampleDtm(r, 29990, 0);
    assert.equal(ocean.isSea, true);
    assert.equal(ocean.height, -20);
    const n = sampleDtmNormal(r, -5103.3, -31962.0);
    assert.ok(Math.abs(Math.hypot(n.x, n.y, n.z) - 1) < 1e-6 && n.y > 0);
  });

  it("Node decoder script locks sharp grey16/ushort + all Gate 1a assertions", () => {
    const src = readFileSync(resolve(ROOT, "scripts/decodeDtm.mjs"), "utf8");
    assert.ok(src.includes(".toColourspace('grey16')"));
    assert.ok(src.includes(".raw({ depth: 'ushort' })"));
    for (const token of ["3000", "6000", "36_000_000", "800", "36591"]) {
      assert.ok(src.includes(token), `decodeDtm.mjs missing assertion token ${token}`);
    }
    assert.ok(!/createImageBitmap|HTMLImageElement|texImage2D/.test(src.replace(/NEVER[\s\S]*?8-bit/gi, "")));
    const ts = readFileSync(resolve(ROOT, "src/geo/dtmSampler.ts"), "utf8");
    assert.ok(ts.includes("DTM_RAW_BYTES = 36_000_000"));
  });
});

describe("Phase 16 WP16.1: Gate 1a patches (portal, relations, dedupe)", () => {
  it("Yuli tunnel west portal uses OSM 3899211 tunnel=yes endpoint lat 23.2683 lon 121.3606 (~405 m), not 940.6 m ridge", () => {
    const west = YULI_TUNNEL_WEST_PORTAL;
    assert.ok(Math.abs(west.lat - 23.26829) < 1e-4);
    assert.ok(Math.abs(west.lon - 121.36064) < 1e-4);
    assert.ok(Math.abs(west.x - -5103.3) < 8, `local x ${west.x}`);
    assert.ok(Math.abs(west.z - -31962.0) < 8, `local z ${west.z}`);
    const r = getDtmRaster();
    const h = sampleDtm(r, west.x, west.z).height;
    assert.ok(Math.abs(h - 405) <= 8, `west portal DTM ${h.toFixed(2)} should be ≈405 m`);
    assert.deepEqual(LEGACY_OFFROUTE_YULI_940_6.forbiddenForPortalPlacement, true);
    const oldH = sampleDtm(r, LEGACY_OFFROUTE_YULI_940_6.localX, LEGACY_OFFROUTE_YULI_940_6.localZ).height;
    assert.ok(oldH > 900, `legacy ridge sample ${oldH} remains ~940.6 m and must not equal portal height`);
    const east = YULI_TUNNEL_EAST_PORTAL_REF;
    const eh = sampleDtm(r, east.x, east.z).height;
    assert.ok(eh > 340 && eh < 390, `east portal reference DTM ${eh.toFixed(1)}`);
  });

  it("route relation whitelist replaces stale IDs with six current OSM directional relations", () => {
    const ids = OSM_ROUTE_RELATION_WHITELIST.map((r) => r.osm_way_id);
    assert.deepEqual(ids, [4477904, 4477919, 5699018, 5700143, 6129074, 3899211]);
    assert.deepEqual(routeRelationIdsForRef("9"), [4477904, 4477919]);
    assert.deepEqual(routeRelationIdsForRef("11"), [5699018, 5700143]);
    assert.deepEqual(routeRelationIdsForRef("11甲"), [6129074]);
    assert.deepEqual(routeRelationIdsForRef("30"), [3899211]);
    assert.deepEqual(OSM_RELATION_IDS, {
      tai9North: 4477904, tai9South: 4477919, tai11South: 5699018,
      tai11North: 5700143, tai11a: 6129074, tai30: 3899211,
    });
    assert.deepEqual([...OSM_STALE_RELATION_IDS], [4477920, 5700144]);
    for (const stale of OSM_STALE_RELATION_IDS) {
      assert.equal(ids.includes(stale), false, `stale relation ${stale}`);
    }
  });

  it("dedupes shared osm_way_id ways while keeping parallel divided carriageway ways", () => {
    const sharedA = { properties: { osm_way_id: 12345 }, geometry: { type: "LineString", coordinates: [[0, 0], [1, 1]] } };
    const sharedB = { properties: { osm_way_id: 12345 }, geometry: { type: "LineString", coordinates: [[0, 0], [1, 1]] } };
    const nb = { properties: { osm_way_id: 22222 }, geometry: { type: "LineString", coordinates: [[0, 0], [1, 0]] } };
    const sb = { properties: { osm_way_id: 22223 }, geometry: { type: "LineString", coordinates: [[0, 10], [1, 10]] } };
    assert.equal(osmWayKey(sharedA), "way:12345");
    const out = dedupeOsmWaysByOsmWayId([sharedA, sharedB, nb, sb]);
    assert.equal(out.length, 3);
    assert.equal(out[0], sharedA);
    assert.equal(out[1], nb);
    assert.equal(out[2], sb);
  });

  it("existing game graph A* connectivity and 8 depots remain intact after GIS patch", () => {
    const map = getEastTaiwanMap();
    assert.equal(map.depots.length, 8);
    assert.equal(map.graph.edges.filter((e) => e.routeCode === "台9線").length > 0, true);
    assert.equal(map.graph.edges.filter((e) => e.routeCode === "台11線").length > 0, true);
    for (const e of map.graph.edges) assert.ok(e.maxGrade <= 0.095, `${e.id} grade ${e.maxGrade}`);
  });
});

describe("Phase 16 WP16.1: terrainBuffers package semantics & corridor tiers", () => {
  it("synthetic 4×4 tile matches packaged registration, winding, land-safe sea mask & determinism", () => {
    assert.equal(terrainStrideForTier("near"), 1);
    assert.equal(terrainStrideForTier("mid"), 2);
    assert.equal(terrainStrideForTier("far"), 8);
    const tile = buildTerrainTile(SYNTH, { originCol: 0, originRow: 0, cols: 4, rows: 4, stride: 1 });
    assert.equal(tile.vertexCount, 16);
    assert.equal(tile.triangleCount, 18);
    assert.equal(tile.indices.length, 54);
    assert.equal(tile.metadata.droppedTriangles, 0);
    // Vertex 0 sea gets -20, vertex 5 (u16 1100) land gets 10 m, vertex 10 (1050) 5 m.
    assert.equal(tile.landMask[0], 0);
    assert.equal(tile.positions[1], -20);
    assert.equal(tile.landMask[5], 1);
    assert.equal(tile.positions[5 * 3 + 1], heightFromU16(1100));
    assert.equal(tile.positions[10 * 3 + 1], heightFromU16(1300));
    assert.equal(tile.positions[0], 0); // tile-local x at col0
    assert.equal(tile.positions[3], 20); // tile-local x at col1 (20 m)
    assert.equal(tile.bounds.minX, colToX(0));
    assert.equal(tile.bounds.maxZ, rowToZ(0));
    assert.equal(tile.normals[0 * 3 + 1], 1); // sea normal flat
    for (let t = 0; t < tile.triangleCount; t++) assert.ok(crossY(tile.positions, tile.indices, t) > 0, `tri ${t} +Y`);
    for (let i = 0; i < tile.vertexCount; i++) {
      const l = Math.hypot(tile.normals[i * 3], tile.normals[i * 3 + 1], tile.normals[i * 3 + 2]);
      assert.ok(Math.abs(l - 1) < 1e-5 && tile.normals[i * 3 + 1] > 0);
    }
    const dropped = buildTerrainTile(SYNTH, { originCol: 0, originRow: 0, cols: 4, rows: 4, stride: 1, dropAllSeaTriangles: true });
    assert.equal(dropped.metadata.droppedTriangles, 1);
    assert.equal(dropped.triangleCount, 17);
    assert.equal(hashTile(tile), hashTile(buildTerrainTile(SYNTH, { originCol: 0, originRow: 0, cols: 4, rows: 4, stride: 1 })));
    assert.throws(() => buildTerrainTile(SYNTH, { originCol: 3, originRow: 0, cols: 2, rows: 2, stride: 2 }), /exceed|range|col/i);
  });

  it("real DTM near 401×401 tile matches verified counts, normal seams, winding & determinism", () => {
    const r = getDtmRaster();
    const t0 = Date.now();
    const near = buildTerrainTile(r, { originCol: 1000, originRow: 5300, cols: 401, rows: 401, stride: 1 });
    const ms = Date.now() - t0;
    assert.equal(near.vertexCount, 160_801);
    assert.equal(near.triangleCount, 320_000);
    assert.equal(near.indices.length, 960_000);
    assert.equal(near.bounds.minX, -9990);
    assert.equal(near.bounds.maxX, -1990);
    assert.equal(near.bounds.minZ, -54010);
    assert.equal(near.bounds.maxZ, -46010);
    assert.ok(ms < 5000, `near tile build ${ms}ms`);
    let land = 0;
    for (let i = 0; i < near.vertexCount; i++) land += near.landMask[i];
    assert.equal(land, 133_808);
    assert.equal(near.vertexCount - land, 26_993);
    for (let t = 0; t < 400; t++) assert.ok(crossY(near.positions, near.indices, t * 797) > 0);
    const drop = buildTerrainTile(r, { originCol: 1000, originRow: 5300, cols: 401, rows: 401, stride: 1, dropAllSeaTriangles: true });
    assert.equal(drop.metadata.droppedTriangles, 52_999);
    assert.equal(drop.triangleCount, 320_000 - 52_999);
    const again = buildTerrainTile(r, { originCol: 1000, originRow: 5300, cols: 401, rows: 401, stride: 1 });
    assert.equal(hashTile(near), hashTile(again));

    const mid = buildTerrainTile(r, { originCol: 1000, originRow: 5300, cols: 201, rows: 201, stride: 2 });
    assert.equal(mid.vertexCount, 40_401);
    assert.equal(mid.triangleCount, 80_000);
    const far = buildTerrainTile(r, { originCol: 1000, originRow: 5300, cols: 51, rows: 51, stride: 8 });
    assert.equal(far.vertexCount, 2_601);
    assert.equal(far.triangleCount, 5_000);
  });

  it("corridor 3-tier specs match counts, winding, shared-seam normals and deterministic builds", () => {
    const map = getEastTaiwanMap();
    const f = new TerrainField(map);
    const { raster, info } = f.getCorridorRaster();
    assert.equal(info.cols, CORRIDOR_GRID.cols);
    assert.equal(info.rows, CORRIDOR_GRID.rows);
    assert.equal(info.cellM, 20);
    const near = buildTerrainTile(raster, { originCol: 120, originRow: 136, cols: 401, rows: 401, stride: 1 });
    assert.equal(near.vertexCount, 160_801);
    assert.equal(near.triangleCount, 320_000);
    const mid = buildTerrainTile(raster, { originCol: 0, originRow: 0, cols: 86, rows: 113, stride: 2 });
    assert.equal(mid.vertexCount, 9_718);
    assert.equal(mid.triangleCount, 19_040);
    const far = buildTerrainTile(raster, { originCol: 0, originRow: 0, cols: 86, rows: 85, stride: 8 });
    assert.equal(far.vertexCount, 7_310);
    assert.equal(far.triangleCount, 14_280);
    for (let t = 0; t < 50; t++) {
      assert.ok(crossY(near.positions, near.indices, t * 577) > 0);
      assert.ok(crossY(mid.positions, mid.indices, t * 331) > 0);
      assert.ok(crossY(far.positions, far.indices, t * 173) > 0);
    }
    // Shared grid vertex normal seam: near(origin 120,136 stride1) vertex (r20,c20)
    // => global grid col 140,row 156; mid sector (origin0,0 stride2) r78,c70.
    const ni = 20 * 401 + 20, mi = 78 * 86 + 70;
    assert.ok(Math.abs(near.normals[ni * 3] - mid.normals[mi * 3]) < 1e-6);
    assert.ok(Math.abs(near.normals[ni * 3 + 1] - mid.normals[mi * 3 + 1]) < 1e-6);
    assert.ok(Math.abs(near.normals[ni * 3 + 2] - mid.normals[mi * 3 + 2]) < 1e-6);
    assert.equal(hashTile(near), hashTile(buildTerrainTile(raster, { originCol: 120, originRow: 136, cols: 401, rows: 401, stride: 1 })));
    assert.equal(hashTile(far), hashTile(buildTerrainTile(raster, { originCol: 0, originRow: 0, cols: 86, rows: 85, stride: 8 })));
  });
});

describe("Phase 16 WP16.1: OSM coastline, sea plane, road seating & firewall", () => {
  it("uses OSM surf_polyline (not procedural formula) for coastXAtZ and keeps sea ramp below Y=0", () => {
    const map = getEastTaiwanMap();
    const reg = getGameGisRegistration(map);
    const coast = getOsmCoastline();
    assert.equal(coast.surf_polyline.length, 1659);
    assert.equal(coast.land_polygons.length, 2);
    assert.equal(sha256(readFileSync(resolve(ROOT, "public/data/coastline_3826.json"))), COASTLINE_ASSET_SHA256);
    assert.equal(COASTLINE_ASSET_BYTES, 74892);
    // coastXAtZ must equal the transformed OSM surf point x at this z, not a sine wave.
    const z = 380;
    const Z = reg.gisZFromGame(z, reg.coastXAtZ(z));
    const surf = [...coast.surf_polyline].sort((a, b) => a[1] - b[1]);
    // interpolate real coastline at Z and compare against game-space mapping invariant
    let lo = 0, hi = surf.length - 1;
    while (lo + 1 < hi) { const m = (lo + hi) >> 1; if (surf[m][1] <= Z) lo = m; else hi = m; }
    const t = (Z - surf[lo][1]) / Math.max(1e-9, surf[hi][1] - surf[lo][1]);
    const Xcoast = surf[lo][0] + (surf[hi][0] - surf[lo][0]) * t;
    const g = reg.mapGameToGis(reg.coastXAtZ(z), z);
    assert.ok(Math.abs(g.x - Xcoast) < 120, `game coast maps to real OSM coast (delta ${(g.x - Xcoast).toFixed(1)} m)`);
    assert.equal(SEA_LEVEL_Y, 0);
    assert.equal(SEA_RAMP_SPEC.shoreBedY, -0.35);
    const f = new TerrainField(map);
    const cx = map.coastXAtZ(0);
    const hLand = f.getTerrainHeight(cx - 12, 0);
    const hSea20 = f.getTerrainHeight(cx + 20, 0);
    const hSeaFar = f.getTerrainHeight(cx + 800, 0);
    assert.ok(hLand > 0, `coastal land height ${hLand}`);
    assert.ok(hSea20 < -0.3 && hSea20 > -20, `nearshore ramp ${hSea20}`);
    assert.ok(hSeaFar <= -19.9, `deep sea ${hSeaFar}`);
    // Seaward ramp exact formula at d=20
    const d = reg.signedSeaDistance(cx + 20, 0);
    assert.ok(Math.abs(hSea20 - reg.seaRampHeight(d)) < 0.6);
  });

  it("roads stay seated: terrain under road ribbons >=0.25 m below deck; depots/tunnel/bridge invariants hold", () => {
    assert.equal(ROAD_BED_DEPTH_M, 0.35);
    const map = getEastTaiwanMap();
    const f = new TerrainField(map);
    let checked = 0;
    for (const e of map.graph.edges) {
      if (e.style === "bridge" || e.style === "tunnel") continue;
      for (let s = 30; s < e.length - 30; s += Math.max(40, e.length / 12)) {
        const p = map.graph.sampleEdgeAtS(e, s);
        const h = f.getTerrainHeight(p.x, p.z);
        assert.ok(h <= p.y - 0.25 + 1e-6, `${e.id}@${s.toFixed(0)} terrain ${h.toFixed(2)} vs road ${p.y.toFixed(2)}`);
        checked++;
      }
    }
    assert.ok(checked > 100);
    const tunnel = map.graph.getEdge("e_ta30_yuchang_tunnel")!;
    const mid = map.graph.sampleEdgeAtS(tunnel, tunnel.length * 0.5);
    assert.ok(f.getTerrainHeight(mid.x, mid.z) - f.getGroundHeight(mid.x, mid.z) > 120);
    const donghe = map.graph.getEdge("e_ta11_donghe_bridge")!;
    const bm = map.graph.sampleEdgeAtS(donghe, donghe.length * 0.5);
    assert.ok(f.getTerrainHeight(bm.x, bm.z) < -1.0);
    for (const d of map.depots) {
      assert.ok(Math.abs(f.getGroundHeight(d.zoneCenter.x, d.zoneCenter.z) - (d.elevation + 0.02)) <= 0.05);
    }
  });

  it("budget spec pins WP16.1 cap <=264 draws / 66 mats and hard ceiling 294/79", () => {
    assert.equal(P16_BUDGET_SPEC.wp161CapDraws, 264);
    assert.equal(P16_BUDGET_SPEC.wp161CapMats, 66);
    assert.equal(P16_BUDGET_SPEC.hardCapDraws, 294);
    assert.equal(P16_BUDGET_SPEC.hardCapMats, 79);
    assert.ok(P16_BUDGET_SPEC.wp161CapDraws > P16_BUDGET_SPEC.baselineDraws);
  });

  it("calibration/Commons firewall: zero forbidden files/hashes in repo, public/ and dist/", () => {
    const fw = JSON.parse(readFileSync(resolve(ROOT, "scripts/phase16-firewall.json"), "utf8")) as {
      forbiddenNames: string[]; forbiddenFrameRegex: string; forbiddenHashes: string[];
    };
    const forbiddenNames = new Set(fw.forbiddenNames);
    const frameRe = new RegExp(fw.forbiddenFrameRegex, "i");
    const forbiddenHashes = new Set(fw.forbiddenHashes);
    const tracked = execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" })
      .split("\n").filter(Boolean);
    const checkPath = (absPath: string, rel: string) => {
      const base = absPath.split("/").pop() ?? "";
      assert.equal(forbiddenNames.has(base), false, `forbidden calibration filename in repo: ${rel}`);
      assert.equal(frameRe.test(base), false, `forbidden Commons frame filename in repo: ${rel}`);
      if (statSync(absPath).isFile() && statSync(absPath).size < 8_000_000) {
        const h = sha256(readFileSync(absPath));
        assert.equal(forbiddenHashes.has(h), false, `forbidden Commons/calibration file bytes found: ${rel}`);
      }
    };
    for (const rel of tracked) {
      const abs = resolve(ROOT, rel);
      if (existsSync(abs)) checkPath(abs, rel);
    }
    const walk = (dir: string, relBase: string) => {
      if (!existsSync(dir)) return;
      for (const name of readdirSync(dir)) {
        const abs = join(dir, name);
        const rel = `${relBase}/${name}`;
        const st = statSync(abs);
        if (st.isDirectory()) walk(abs, rel);
        else checkPath(abs, rel);
      }
    };
    walk(PUBLIC, "public");
    walk(DIST, "dist");
    // No source/test/script may reference/import the calibration harvest directory;
    // the firewall test/script may only contain the forbidden filename constants.
    for (const rel of tracked) {
      if (!/^(src|tests|scripts)\//.test(rel) || !/\.(ts|mjs|js|json)$/.test(rel)) continue;
      if (rel === "tests/phase16.test.ts" || rel === "scripts/verify-phase16.mjs" || rel === "scripts/phase16-firewall.json") continue;
      const text = readFileSync(resolve(ROOT, rel), "utf8");
      assert.equal(/calibration_harvest/.test(text), false, `calibration harvest reference in ${rel}`);
      assert.equal(/phase16_calibration_sheet\.jpg|sources\.json|gaps\.md/.test(text), false, `calibration file reference in ${rel}`);
    }
  });
});
