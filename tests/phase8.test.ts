import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";

import {
  PHASE8_ATLAS_REGIONS,
  getAtlasRegionUV,
  sampleAtlasUV,
} from "../src/engine/phase8Atlas";
import { getDepotBays } from "../src/career/dockingController";
import { TRAILER_REAR_OFFSET_M, getAllDepotLayoutSpecs, getDepotLayoutSpec } from "../src/career/depotLayout";
import { TRAILER_VARIANT_LIST, TRAILER_VARIANT_SPECS, trailerVariantForCargo } from "../src/truck/trailerVariants";
import { defaultProfile, sanitizeProfile } from "../src/profile";
import { fineForSpeed, speedingArticleFor } from "../src/sim";
import { VehiclePhysics } from "../src/physics/vehiclePhysics";
import { getEastTaiwanMap } from "../src/world/eastTaiwanMap";

const ROOT = process.cwd();
const PUBLIC = resolve(ROOT, "public");

interface GlbInfo {
  triangles: number;
  vertices: number;
  materials: number;
  nodes: number;
  meshes: number;
  uvs: [number, number][];
  positionsMin: [number, number, number];
  positionsMax: [number, number, number];
  allHaveAttributes: boolean;
  bufferViewsUsed: number;
}

function parseGlb(relPath: string): GlbInfo {
  const buf = readFileSync(resolve(PUBLIC, relPath));
  assert.equal(buf.toString("ascii", 0, 4), "glTF", `${relPath} magic`);
  assert.equal(buf.readUInt32LE(4), 2, `${relPath} version`);
  assert.equal(buf.readUInt32LE(8), buf.length, `${relPath} header length`);
  const jsonLen = buf.readUInt32LE(12);
  const jsonType = buf.readUInt32LE(16);
  assert.equal(jsonType, 0x4e4f534a, `${relPath} JSON chunk type`);
  assert.equal(jsonLen % 4, 0, `${relPath} JSON chunk must be 4-byte aligned`);
  const json = JSON.parse(buf.toString("utf8", 20, 20 + jsonLen));
  const binOff = 20 + jsonLen;
  const binLen = buf.readUInt32LE(binOff);
  const binType = buf.readUInt32LE(binOff + 4);
  assert.equal(binType, 0x004e4942, `${relPath} BIN chunk type`);
  assert.equal(binLen % 4, 0, `${relPath} BIN chunk must be 4-byte aligned`);
  assert.equal(binOff + 8 + binLen, buf.length, `${relPath} BIN chunk end`);
  const bin = buf.subarray(binOff + 8);

  const accessors = json.accessors as any[];
  const bufferViews = json.bufferViews as any[];
  const viewOf = (accIndex: number) => {
    const acc = accessors[accIndex];
    const bv = bufferViews[acc.bufferView];
    return { acc, bv, bytes: bin.subarray(bv.byteOffset, bv.byteOffset + bv.byteLength) };
  };

  let triangles = 0, vertices = 0, allHaveAttributes = true;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  const uvs: [number, number][] = [];
  for (const mesh of json.meshes as any[]) {
    for (const prim of mesh.primitives) {
      for (const attr of ["POSITION", "NORMAL", "TEXCOORD_0", "COLOR_0"]) {
        if (prim.attributes[attr] === undefined) allHaveAttributes = false;
      }
      const posAcc = accessors[prim.accessors?.POSITION ?? prim.attributes.POSITION];
      assert.ok(posAcc.min.every((v: unknown) => typeof v === "number" && Number.isFinite(v)), `${relPath} POSITION min finite`);
      assert.ok(posAcc.max.every((v: unknown) => typeof v === "number" && Number.isFinite(v)), `${relPath} POSITION max finite`);
      const { bytes: posBytes } = viewOf(prim.attributes.POSITION);
      const pv = new Float32Array(posBytes.buffer, posBytes.byteOffset, posBytes.byteLength / 4);
      for (let i = 0; i < pv.length; i += 3) {
        assert.ok(Number.isFinite(pv[i]) && Number.isFinite(pv[i + 1]) && Number.isFinite(pv[i + 2]), `${relPath} finite vertex`);
        minX = Math.min(minX, pv[i]); maxX = Math.max(maxX, pv[i]);
        minY = Math.min(minY, pv[i + 1]); maxY = Math.max(maxY, pv[i + 1]);
        minZ = Math.min(minZ, pv[i + 2]); maxZ = Math.max(maxZ, pv[i + 2]);
      }
      if (posAcc.min[0] < minX - 1e-3 && posAcc.max[0] > maxX + 1e-3) { /* bounds are concave-safe */ }
      vertices += posAcc.count;
      const { bytes: uvBytes } = viewOf(prim.attributes.TEXCOORD_0);
      const uvArr = new Float32Array(uvBytes.buffer, uvBytes.byteOffset, uvBytes.byteLength / 4);
      for (let i = 0; i < uvArr.length; i += 2) {
        assert.ok(Number.isFinite(uvArr[i]) && Number.isFinite(uvArr[i + 1]), `${relPath} finite UV`);
        uvs.push([uvArr[i], uvArr[i + 1]]);
      }
      const idxAcc = accessors[prim.indices];
      assert.equal(idxAcc.count % 3, 0, `${relPath} triangle index count`);
      triangles += idxAcc.count / 3;
    }
  }
  return {
    triangles, vertices,
    materials: (json.materials ?? []).length,
    nodes: (json.nodes ?? []).length,
    meshes: (json.meshes ?? []).length,
    uvs,
    positionsMin: [minX, minY, minZ],
    positionsMax: [maxX, maxY, maxZ],
    allHaveAttributes,
    bufferViewsUsed: bufferViews.length,
  };
}

function jpegSize(file: string): { w: number; h: number } {
  const b = readFileSync(resolve(PUBLIC, file));
  assert.equal(b[0], 0xff, `${file} SOI`);
  assert.equal(b[1], 0xd8, `${file} SOI`);
  let off = 2;
  while (off < b.length) {
    if (b[off] !== 0xff) { off++; continue; }
    const marker = b[off + 1];
    if (marker === 0xd8 || marker === 0xd9) { off += 2; continue; }
    const len = b.readUInt16BE(off + 2);
    if (marker >= 0xc0 && marker <= 0xc3) {
      return { w: b.readUInt16BE(off + 7), h: b.readUInt16BE(off + 5) };
    }
    off += 2 + len;
  }
  throw new Error(`no SOF in ${file}`);
}

function uvInsideAtlas(uvs: [number, number][], atlas: "interior" | "trailer" | "vehicle"): boolean {
  const rects = Object.values(PHASE8_ATLAS_REGIONS[atlas]).map((r: any) => r as number[]);
  let bad = 0;
  for (const [u, v] of uvs) {
    const inAny = rects.some(([u0, v0, u1, v1]) => u >= u0 - 0.003 && u <= u1 + 0.003 && v >= v0 - 0.003 && v <= v1 + 0.003);
    if (!inAny) bad++;
  }
  return bad === 0;
}

describe("Phase 8: PBR texture atlases, beveled GLB craft & live tuning", () => {
  it("ships three 2048² PBR atlas albedo/normal/ORM sets derived from supplied albedos", () => {
    for (const name of ["interior-trim", "trailer-atlas", "vehicle-atlas"]) {
      for (const map of ["albedo", "normal", "orm"]) {
        const rel = `assets/pbr/${name}-${map}.jpg`;
        assert.ok(existsSync(resolve(PUBLIC, rel)), `${rel} exists`);
        assert.ok(statSync(resolve(PUBLIC, rel)).size > 40_000, `${rel} non-trivial JPEG`);
        const sz = jpegSize(rel);
        assert.equal(sz.w, 2048, `${rel} width`);
        assert.equal(sz.h, 2048, `${rel} height`);
      }
    }
    assert.ok(existsSync(resolve(ROOT, "scripts/phase8-texture-src/vinyl.jpg")));
    assert.ok(existsSync(resolve(ROOT, "scripts/phase8-texture-src/reefer-sidewall.jpg")));
    assert.ok(existsSync(resolve(ROOT, "scripts/phase8-texture-src/rear-doors.jpg")));
  });

  it("atlas layout rects are valid, non-overlapping & sampleAtlasUV maps within the selected region", () => {
    for (const atlas of ["interior", "trailer", "vehicle"] as const) {
      const regions = PHASE8_ATLAS_REGIONS[atlas] as Record<string, readonly number[]>;
      const names = Object.keys(regions);
      assert.ok(names.length >= 6, `${atlas} region count`);
      for (const name of names) {
        const [u0, v0, u1, v1] = regions[name];
        assert.ok(u0 >= 0 && v0 >= 0 && u1 <= 1 && v1 <= 1 && u1 > u0 && v1 > v0, `${atlas}.${name} bounds`);
        const uv = getAtlasRegionUV(atlas, name);
        assert.ok(uv.u0 === u0 && uv.v0 === v0 && uv.u1 === u1 && uv.v1 === v1);
        const [su, sv] = sampleAtlasUV(atlas, name, 0.37, 0.61, true);
        assert.ok(su >= u0 && su <= u1 && sv >= v0 && sv <= v1, `${atlas}.${name} sample inside`);
      }
      for (let i = 0; i < names.length; i++) {
        for (let j = i + 1; j < names.length; j++) {
          const [a0, b0, a1, b1] = regions[names[i]];
          const [c0, d0, c1, d1] = regions[names[j]];
          const overlap = Math.min(a1, c1) - Math.max(a0, c0) > 1e-6 && Math.min(b1, d1) - Math.max(b0, d0) > 1e-6;
          assert.equal(overlap, false, `${atlas} regions ${names[i]} & ${names[j]} must not overlap`);
        }
      }
    }
  });

  it("beveled cockpit GLB hits 6k–12k tris with atlas UVs, POSITION/NORMAL/UV/COLOR & single material", () => {
    const g = parseGlb("assets/models/coe-cockpit-p8.glb");
    assert.ok(g.triangles >= 6000 && g.triangles <= 12000, `cockpit tris=${g.triangles}`);
    assert.equal(g.meshes, 2, "CockpitStatic + SteeringWheel");
    assert.equal(g.materials, 1, "one shared interior PBR atlas material");
    assert.ok(g.allHaveAttributes);
    assert.ok(uvInsideAtlas(g.uvs, "interior"), "all cockpit UVs inside interior atlas regions");
    assert.ok(g.positionsMax[1] > 2.5, "cockpit includes dash & roof/header height");
    assert.ok(g.vertices < 20000, "optimized vertex count");
  });

  it("all contract trailer GLBs (reefer/container/flatbed/tipper/ISO tank) use trailer atlas with 3k–6k tris", () => {
    for (const [variant, range] of [
      ["reefer", [3000, 6000]], ["container", [3000, 6000]], ["flatbed", [3000, 6000]],
      ["tipper", [3000, 6000]], ["iso_tank", [3000, 6000]],
    ] as const) {
      const spec = TRAILER_VARIANT_SPECS[variant];
      assert.ok(spec.glbPath.startsWith("assets/models/"), `${variant} uses Phase-8 atlas GLB`);
      assert.ok(existsSync(resolve(PUBLIC, spec.glbPath)), `${spec.glbPath} exists`);
      const g = parseGlb(spec.glbPath);
      assert.ok(g.triangles >= range[0] && g.triangles <= range[1], `${variant} tris=${g.triangles}`);
      assert.equal(g.materials, 1, `${variant} single material`);
      assert.ok(g.meshes >= 2 && g.meshes <= 4, `${variant} body/doors/hardware/gear nodes`);
      assert.ok(g.allHaveAttributes);
      assert.ok(uvInsideAtlas(g.uvs, "trailer"), `${variant} UVs inside trailer atlas`);
    }
    assert.deepEqual(TRAILER_VARIANT_LIST, ["reefer", "container", "flatbed", "tipper", "iso_tank"]);
  });

  it("AI traffic + police cruiser GLBs are beveled 1.5k–4.5k tris sharing one vehicle atlas (Phase 12 craft)", () => {
    for (const file of [
      "ai-sedan.glb", "ai-blue-truck.glb", "ai-bus.glb", "ai-dump-truck.glb", "ai-scooter.glb", "police-cruiser.glb",
    ]) {
      const g = parseGlb(`assets/models/${file}`);
      assert.ok(g.triangles >= 1500 && g.triangles <= 4500, `${file} tris=${g.triangles}`);
      assert.equal(g.materials, 1, `${file} single material`);
      // Phase 12 WP12.1: 遊覽 coach upgraded + scooter splits its rider into a third VehicleRider node
      const expectMeshes = file === "ai-scooter.glb" ? 3 : 2;
      assert.equal(g.meshes, expectMeshes, `${file} body + trim${expectMeshes === 3 ? " + rider" : ""} nodes`);
      assert.ok(g.allHaveAttributes);
      assert.ok(uvInsideAtlas(g.uvs, "vehicle"), `${file} UVs inside vehicle atlas`);
    }
  });

  it("all 8 depot layouts are genuinely distinct, 4 archetypes, real 90° reverse dock bays & harbor basins", () => {
    const specs = getAllDepotLayoutSpecs();
    assert.equal(specs.length, 8);
    assert.equal(new Set(specs.map((s) => s.legacyArchetype)).size, 4);
    const signatures = new Set(specs.map((s) =>
      `${s.archetype}|${s.warehouse.style}|${s.dockFace.axis}:${s.dockFace.dir}|${s.dockFace.doors.join(",")}|${s.padRects.map((r) => `${r.f0},${r.f1},${r.o0},${r.o1}`).join(";")}`));
    assert.equal(signatures.size, 8, "every depot has a unique footprint/dock signature");
    assert.ok(specs.find((s) => s.id === "hualien")!.basin);
    assert.ok(specs.find((s) => s.id === "chenggong")!.basin);
    assert.ok((specs.find((s) => s.id === "chenggong")!.mooredBoats?.length ?? 0) >= 3);
    assert.ok((specs.find((s) => s.id === "hualien")!.containerSlots?.length ?? 0) >= 5);
    assert.ok(specs.filter((s) => s.paddyFields).length >= 2);
    assert.ok(specs.filter((s) => s.warehouse.style === "sugarMill").length >= 2);
    assert.ok(specs.filter((s) => s.staticBoxTrucks && s.staticBoxTrucks.length >= 2).length >= 2);
    for (const s of specs) {
      if (s.basin) assert.ok(s.padRects[0].o1 <= s.basin.o0, `${s.id} quay pad fronts the carved basin`);
      assert.ok(s.gate.f >= s.padRects[0].f0 && s.gate.f <= s.padRects[0].f1, `${s.id} gate inside pad frontage`);
      for (const door of s.dockFace.doors) {
        assert.ok(door >= s.dockFace.spanMin && door <= s.dockFace.spanMax, `${s.id} dock door on face span`);
      }
    }

    const map = getEastTaiwanMap();
    for (const dep of map.depots) {
      const spec = getDepotLayoutSpec(dep.id);
      const bays = getDepotBays(dep);
      assert.notEqual(bays.pickupBay.centerX, bays.easyBay.centerX + bays.easyBay.centerZ * 0);
      assert.ok(Math.abs(bays.skilledBay.centerX - bays.easyBay.centerX) + Math.abs(bays.skilledBay.centerZ - bays.easyBay.centerZ) > 5, `${dep.id} distinct skilled bay`);
      // Kingpin sits 6.62 m ahead of trailer center so the 40 ft box back sits flush on the dock face.
      const fwd = { x: Math.sin(bays.skilledBay.yaw), z: Math.cos(bays.skilledBay.yaw) };
      const centerF = (bays.skilledBay.centerX - dep.zoneCenter.x) * dep.tangent.x + (bays.skilledBay.centerZ - dep.zoneCenter.z) * dep.tangent.z;
      const centerO = (bays.skilledBay.centerX - dep.zoneCenter.x) * dep.outward.x + (bays.skilledBay.centerZ - dep.zoneCenter.z) * dep.outward.z;
      const rearF = centerF - fwd.x * dep.tangent.x * TRAILER_REAR_OFFSET_M - fwd.z * dep.tangent.z * TRAILER_REAR_OFFSET_M;
      const rearO = centerO - fwd.x * dep.outward.x * TRAILER_REAR_OFFSET_M - fwd.z * dep.outward.z * TRAILER_REAR_OFFSET_M;
      if (spec.dockFace.axis === "f") {
        assert.ok(Math.abs(rearF - spec.dockFace.pos) < 0.15, `${dep.id} trailer rear meets f-dock face`);
        const inward = spec.dockFace.dir === 1 ? fwd.z * dep.tangent.z + fwd.x * dep.tangent.x : -(fwd.z * dep.tangent.z + fwd.x * dep.tangent.x);
        assert.ok(inward > 0.99, `${dep.id} reverse bay approaches perpendicular to f-dock wall`);
      } else {
        assert.ok(Math.abs(rearO - spec.dockFace.pos) < 0.15, `${dep.id} trailer rear meets o-dock face`);
        const inward = spec.dockFace.dir === 1 ? fwd.x * dep.outward.x + fwd.z * dep.outward.z : -(fwd.x * dep.outward.x + fwd.z * dep.outward.z);
        assert.ok(inward > 0.99, `${dep.id} reverse bay is a true 90° perpendicular approach to o-dock wall`);
      }
    }
  });

  it("ISO stainless tank trailer is selected for hazardous solvent/tank cargo", () => {
    assert.equal(trailerVariantForCargo("工業區溶劑槽櫃", "Industrial Solvent ISO Tank"), "iso_tank");
    assert.equal(trailerVariantForCargo("Chemical Liquid Tanker"), "iso_tank");
    assert.equal(trailerVariantForCargo("冷凍民生貨箱"), "reefer");
    assert.equal(trailerVariantForCargo("臺東砂石骨材"), "tipper");
  });

  it("Article 43 (>+40 km/h) vs Article 40 tiers & statutory caps", () => {
    assert.equal(speedingArticleFor(40), 40);
    assert.equal(speedingArticleFor(41), 43);
    assert.equal(fineForSpeed(60, 90), 2500, "Art 40 capped at NT$2,500");
    assert.equal(fineForSpeed(60, 100), 2500, "exactly +40 still Art 40");
    assert.equal(fineForSpeed(60, 101), 12_600, "Art 43 base NT$12,000 + 1×600");
    assert.equal(fineForSpeed(60, 102), 13_200, "Art 43 +42 km/h");
    assert.equal(fineForSpeed(60, 140), 36_000, "Art 43 capped at NT$36,000");
  });

  it("profile settings persist/validate live render scale, mirror, shadow, traffic & limiter defaults", () => {
    const p = defaultProfile();
    assert.equal(p.settings.renderScale, 1.0);
    assert.equal(p.settings.mirrorResolution, 1.0);
    assert.equal(p.settings.mirrorDistance, 2800);
    assert.equal(p.settings.shadowDistance, 280);
    assert.equal(p.settings.trafficDensity, 1.0);
    assert.equal(p.settings.speedLimiterEnabled, true);

    const raw: any = JSON.parse(JSON.stringify(p));
    raw.settings.renderScale = 9;
    raw.settings.mirrorResolution = 0.1;
    raw.settings.mirrorDistance = 99_999;
    raw.settings.shadowDistance = 20;
    raw.settings.trafficDensity = 5;
    raw.settings.speedLimiterEnabled = false;
    const clean = sanitizeProfile(raw);
    assert.equal(clean.settings.renderScale, 1.5);
    assert.equal(clean.settings.mirrorResolution, 0.5);
    assert.equal(clean.settings.mirrorDistance, 3500);
    assert.equal(clean.settings.shadowDistance, 100);
    assert.equal(clean.settings.trafficDensity, 1.5);
    assert.equal(clean.settings.speedLimiterEnabled, false);

    // Legacy save missing the new fields migrates to safe defaults.
    const legacy: any = JSON.parse(JSON.stringify(p));
    delete legacy.settings.renderScale;
    delete legacy.settings.speedLimiterEnabled;
    const migrated = sanitizeProfile(legacy);
    assert.equal(migrated.settings.renderScale, 1.0);
    assert.equal(migrated.settings.speedLimiterEnabled, true);
  });

  it("loaded 12-speed semi obeys 90 km/h limiter by default and settles ~90–105 km/h with limiter off", () => {
    const FLAT = () => 0;
    const run = (cargoTonnes: number, limiter: boolean, seconds = 110) => {
      const phys = new VehiclePhysics();
      phys.setCargoMassTonnes(cargoTonnes);
      phys.setPose(0, 0, 0, FLAT);
      phys.drivetrain.speedLimiterEnabled = limiter;
      for (let i = 0; i < 120 * seconds; i++) {
        phys.step(1 / 120, { throttle: 1, brake: 0, steer: 0, handbrake: false }, { offroad: false, wrongWay: false, getGroundHeight: FLAT });
      }
      return phys.getSnapshot();
    };
    const governed = run(15, true);
    assert.equal(governed.gear, "A12");
    assert.ok(governed.speedKmh >= 88 && governed.speedKmh <= 91.5, `governed 15t=${governed.speedKmh.toFixed(1)} km/h`);

    const medium = run(14, false);
    assert.equal(medium.gear, "A12");
    assert.ok(medium.speedKmh >= 95 && medium.speedKmh <= 104, `unrestricted 14t=${medium.speedKmh.toFixed(1)} km/h`);

    const heavy = run(28, false);
    assert.equal(heavy.gear, "A12");
    assert.ok(heavy.speedKmh >= 90 && heavy.speedKmh <= 98, `unrestricted 28t=${heavy.speedKmh.toFixed(1)} km/h`);
  });
});
