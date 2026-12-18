import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { getEastTaiwanMap } from "../src/world/eastTaiwanMap";
import { TerrainField } from "../src/world/terrainField";
import {
  PHASE9_FACADE_REGIONS,
  PHASE9_FACADE_REGION_LIST,
} from "../src/engine/phase9Atlas";
import {
  P9_ROCK_SLOPE_DEG,
  P9_SHOPHOUSE,
  P9_REQUIRED_TOWN_SIGNS,
  P9_FOLIAGE_TEMPLATE_SPECS,
  P9_TERRAIN_CHANNELS,
  P9_TERRAIN_TEXTURE_FAMILIES,
  computeMoTcCrosswalk,
  computeNightMarketFrontage,
  shouldAbortDocking,
  pickShopWallRegion,
} from "../src/world/phase9Specs";

const ROOT = resolve(new URL("..", import.meta.url).pathname);
const PUBLIC = resolve(ROOT, "public");
const SCRIPTS = resolve(ROOT, "scripts");

function jpegSize(relPath: string): { w: number; h: number; bytes: number } {
  const b = readFileSync(resolve(PUBLIC, relPath));
  assert.equal(b[0], 0xff, `${relPath} SOI`);
  assert.equal(b[1], 0xd8, `${relPath} SOI`);
  let off = 2;
  while (off < b.length) {
    if (b[off] !== 0xff) { off++; continue; }
    const marker = b[off + 1];
    if (marker === 0xd8 || marker === 0xd9) { off += 2; continue; }
    const len = b.readUInt16BE(off + 2);
    if (marker >= 0xc0 && marker <= 0xc3) {
      return { w: b.readUInt16BE(off + 7), h: b.readUInt16BE(off + 5), bytes: b.length };
    }
    off += 2 + len;
  }
  throw new Error(`no SOF in ${relPath}`);
}

describe("Phase 9: terrain PBR splatting, Taiwanese 透天厝 kit & MOTC roads", () => {
  it("ships the 3 Nano Banana base sources and bakes all 4 terrain PBR sets + 2048² facade atlas", () => {
    for (const f of ["cliff-rock.jpg", "rice-paddies.jpg", "erdinggua.jpg"]) {
      const p = resolve(SCRIPTS, "phase9-texture-src", f);
      assert.ok(existsSync(p), `source ${f} committed`);
      assert.ok(statSync(p).size > 200_000, `source ${f} non-trivial`);
    }
    for (const fam of P9_TERRAIN_TEXTURE_FAMILIES) {
      for (const map of ["albedo", "normal", "orm"]) {
        const rel = `assets/pbr/${fam}-${map}.jpg`;
        assert.ok(existsSync(resolve(PUBLIC, rel)), `${rel} exists`);
        const sz = jpegSize(rel);
        assert.equal(sz.w, 1024, `${rel} width`);
        assert.equal(sz.h, 1024, `${rel} height`);
        assert.ok(sz.bytes > 40_000, `${rel} meaningful JPEG`);
      }
    }
    for (const map of ["albedo", "normal", "orm"]) {
      const rel = `assets/pbr/facade-atlas-${map}.jpg`;
      assert.ok(existsSync(resolve(PUBLIC, rel)), `${rel} exists`);
      const sz = jpegSize(rel);
      assert.equal(sz.w, 2048, `${rel} width`);
      assert.equal(sz.h, 2048, `${rel} height`);
      assert.ok(sz.bytes > 120_000, `${rel} meaningful JPEG`);
    }
    assert.ok(existsSync(resolve(SCRIPTS, "generate-phase9-textures.py")));
  });

  it("facade atlas TS layout matches the Python layout JSON with 13 non-overlapping cells", () => {
    const json = JSON.parse(readFileSync(resolve(SCRIPTS, "phase9-atlas-layout.json"), "utf8"));
    assert.equal(json.size, 2048);
    const pyRegions = json.facade as Record<string, { rect: number[] }>;
    assert.equal(PHASE9_FACADE_REGION_LIST.length, 13);
    assert.deepEqual(Object.keys(pyRegions).sort(), [...PHASE9_FACADE_REGION_LIST].sort());
    const rects = PHASE9_FACADE_REGION_LIST.map((name) => {
      const ts = PHASE9_FACADE_REGIONS[name];
      const py = pyRegions[name].rect;
      assert.deepEqual([...ts], py, `${name} TS/JSON rect parity`);
      const [u0, v0, u1, v1] = ts;
      assert.ok(u0 >= 0 && v0 >= 0 && u1 <= 1 && v1 <= 1 && u1 > u0 && v1 > v0, `${name} bounds`);
      return { name, u0, v0, u1, v1 };
    });
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i], b = rects[j];
        const overlap = a.u0 < b.u1 && a.u1 > b.u0 && a.v0 < b.v1 && a.v1 > b.v0;
        assert.equal(overlap, false, `${a.name} & ${b.name} must not overlap`);
      }
    }
    for (const required of ["tileWarm", "pebbleWash", "metalGreen", "metalBlue", "shutter", "acUnit", "windowFrame"]) {
      assert.ok(PHASE9_FACADE_REGION_LIST.includes(required as never), `facade cell ${required}`);
    }
  });

  it("4-channel splat weights select Chishang paddies, >38° slate rock and road-bed shoulder skirt", () => {
    assert.deepEqual([...P9_TERRAIN_CHANNELS], ["grass", "rock", "paddy", "road"]);
    assert.equal(P9_ROCK_SLOPE_DEG, 38);
    const MAP = getEastTaiwanMap();
    const field = new TerrainField(MAP);

    // Chishang valley floor: dominated by rice-paddy patchwork channel
    const chishangY = field.getTerrainHeight(-1975, -2210);
    const wPaddy = field.getSplatWeights(-1975, chishangY, -2210, 4.5, 0);
    assert.ok(wPaddy.paddy > 0.85, `Chishang paddy weight ${wPaddy.paddy}`);
    assert.ok(wPaddy.grass < 0.12, `Chishang grass weight ${wPaddy.grass}`);
    const sum1 = wPaddy.grass + wPaddy.rock + wPaddy.paddy + wPaddy.road;
    assert.ok(Math.abs(sum1 - 1) < 1e-6, "weights normalized");

    // Steep cliff > 38°: rock dominates; gentle 30° slope does not
    const wCliff = field.getSplatWeights(405, 250, -1192, 58, 0);
    assert.ok(wCliff.rock > 0.8, `cliff rock weight ${wCliff.rock}`);
    const wGentle = field.getSplatWeights(-1200, 50, 500, 28, 0);
    assert.ok(wGentle.rock < 0.05, `gentle slope rock weight ${wGentle.rock}`);

    // Road-bed / shoulder transition skirt channel
    const wRoad = field.getSplatWeights(-1200, 50, 500, 2, 1.0);
    assert.ok(wRoad.road > 0.9, `road skirt weight ${wRoad.road}`);

    // Coastal point outside valley is grass/scrub rather than paddy
    const wCoast = field.getSplatWeights(1200, 22, -900, 6, 0);
    assert.ok(wCoast.grass > 0.8, `coastal grass ${wCoast.grass}`);
    assert.ok(wCoast.paddy < 0.05, `coastal paddy ${wCoast.paddy}`);
  });

  it("MOTC crosswalk uses bold longitudinal 枕木紋 bars + dual thick stop lines + 機慢車道 offset", () => {
    const layout = computeMoTcCrosswalk(5.2, 3.6);
    assert.ok(layout.bars.length >= 8, `bars=${layout.bars.length}`);
    for (const b of layout.bars) {
      assert.ok(Math.abs(b.length - 4.2) < 1e-6, "longitudinal bar 4.2 m");
      assert.ok(Math.abs(b.width - 0.45) < 1e-6, "bold 0.45 m bar width");
      assert.ok(Math.abs(b.lat) <= 5.2 - 0.5, "bar inside carriageway");
    }
    // uniform pitch across road (bars longitudinal / 枕木紋)
    for (let i = 1; i < layout.bars.length; i++) {
      const pitch = layout.bars[i].lat - layout.bars[i - 1].lat;
      assert.ok(Math.abs(pitch - 0.90) < 0.03, `pitch ${pitch}`);
    }
    assert.equal(layout.stopBars.length, 2, "stop bars for both directions");
    for (const sb of layout.stopBars) {
      assert.ok(sb.depth >= 0.44, "thick stop line");
      assert.ok(Math.abs(sb.along) > 4.2 * 0.5 + 1.0, "stop bar ahead of crosswalk");
    }
    assert.ok(Math.abs(layout.slowLaneOffset - 3.6 * 0.48) < 1e-6);
    assert.ok(layout.crossingDepthM >= 4.0);
  });

  it("narrow 4.5–5.5 m 透天厝 spec, 3–4 floors, required Traditional Chinese signs & facade region picker", () => {
    assert.ok(P9_SHOPHOUSE.widthMinM >= 4.5 && P9_SHOPHOUSE.widthMaxM <= 5.5);
    assert.ok(P9_SHOPHOUSE.floorsMin === 3 && P9_SHOPHOUSE.floorsMax === 4);
    assert.ok(P9_SHOPHOUSE.arcadeDepthM >= 1.5, "騎樓 recessed arcade");
    for (const t of P9_REQUIRED_TOWN_SIGNS) {
      assert.ok(/^[\u4e00-\u9fff]+$/.test(t), `${t} Traditional Chinese only`);
    }
    for (const req of ["便利商店", "便當", "輪胎行", "海產", "茶飲", "五金", "機車行", "藥局"]) {
      assert.ok(P9_REQUIRED_TOWN_SIGNS.includes(req), `required shop sign ${req}`);
    }
    // Deterministic facade wall variety across the row
    const set = new Set<string>();
    for (let i = 0; i < 10; i++) set.add(pickShopWallRegion(i / 10));
    assert.ok(set.size >= 5, `facade variants ${set.size}`);
  });

  it("roadside night market frontage layout puts 11 stalls parallel behind curb barriers & arch at end", () => {
    const f = computeNightMarketFrontage(58, 11);
    assert.equal(f.stalls.length, 11);
    assert.ok(f.curbBarrierOut < f.stalls[0].out, "stalls set back behind curb barrier");
    assert.ok(f.archAlong < f.stalls[0].along, "夜市 arch framed before stall row");
    const minGap = Math.min(...f.stalls.slice(1).map((s, i) => s.along - f.stalls[i].along));
    assert.ok(minGap >= 4.0, `stall spacing ${minGap}`);
    assert.ok(f.padWidthM >= 10, "frontage visible from cab");
  });

  it("docking state aborts cleanly when teleported to a highway edge or leaving depot zone", () => {
    const depot = { zoneCenter: { x: 100, z: 100 }, radiusM: 46 };
    const bay = { centerX: 110, centerZ: 100 };
    assert.equal(shouldAbortDocking("docking", 104, 100, depot, bay), false);
    assert.equal(shouldAbortDocking("toDeliver", 900, 100, depot, bay), false);
    assert.equal(shouldAbortDocking("docking", 900, 100, depot, bay), true, "teleported to highway");
    assert.equal(shouldAbortDocking("docking", 100, 190, depot, bay), true, "left depot zone");
  });

  it("foliage curved-frond palm/betel templates target 100–160 tris each", () => {
    for (const [name, spec] of Object.entries(P9_FOLIAGE_TEMPLATE_SPECS)) {
      assert.ok(spec.minTris >= 100 && spec.maxTris <= 160, `${name} range`);
    }
  });
});
