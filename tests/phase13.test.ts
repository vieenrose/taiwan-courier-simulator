import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { getEastTaiwanMap } from "../src/world/eastTaiwanMap";
import { TerrainField } from "../src/world/terrainField";
import { computeTerracedPaddyLayout } from "../src/world/phase11Specs";
import { WET_PROFILES } from "../src/engine/wetSurfaces";
import {
  P13_SHADOW_SPEC,
  P13_SPRAY_GATE,
  P13_HEADLIGHT_SPEC,
  P13_CLIFF_SPEC,
  P13_PADDY_SPEC,
  P13_COASTAL_SPEC,
  computePaddyDitchAabbs,
  isPointInDitchAabb,
  countPointsInsideDitchAabbs,
  shouldEmitWheelSpray,
  computeMirrorExposure,
  computeMirrorAmbientFloor,
  paddyContourHash,
  rockStrataBand,
} from "../src/world/phase13Specs";

describe("Phase 13 WP13.1: night mirrors, headlights, wet response & rain sheet specs", () => {
  it("mirror exposure boost rises with night factor, stays bounded and non-black", () => {
    const day = computeMirrorExposure(0, 0);
    const night = computeMirrorExposure(1, 0);
    const rainyNight = computeMirrorExposure(1, 1);
    assert.equal(day, 1);
    assert.ok(night > 1.35 && night < 1.6, `night exposure ${night}`);
    assert.ok(rainyNight > night && rainyNight < 1.7);
    assert.ok(computeMirrorAmbientFloor(1) > computeMirrorAmbientFloor(0));
    assert.ok(computeMirrorAmbientFloor(1) > 0.03);
  });

  it("wet asphalt/concrete profiles drop below 0.35 roughness with soaked-albedo darkening", () => {
    for (const p of [WET_PROFILES.asphalt, WET_PROFILES.depotConcrete]) {
      assert.ok(p.dryRoughness > 0.7, `${p.name} dry roughness`);
      assert.ok(p.wetRoughness < 0.35, `${p.name} wet roughness must be <0.35`);
      assert.ok(p.albedoDarkening > 0.2, `${p.name} darkening`);
      assert.ok(p.wetEnv > p.dryEnv * 2, `${p.name} env sheen`);
      assert.ok(p.clearcoatIntensity > 0.8);
    }
  });

  it("projected headlight cookie spec has dual spots, standard falloff exponent and zero ground triangles", () => {
    assert.equal(P13_HEADLIGHT_SPEC.spotCount, 2);
    assert.equal(P13_HEADLIGHT_SPEC.falloffTypeStandard, 3);
    assert.ok(P13_HEADLIGHT_SPEC.exponent >= 2);
    assert.ok(P13_HEADLIGHT_SPEC.projectionCookieFarM > 100);
    assert.equal(P13_HEADLIGHT_SPEC.groundTriangles, 0);
  });
});

describe("Phase 13 WP13.2: cascaded shadows, soft-box contact AO & wheel spray gating", () => {
  it("2-cascade shadow & soft-box contact AO tuning constants stay pinned", () => {
    assert.equal(P13_SHADOW_SPEC.highCascades, 2);
    assert.equal(P13_SHADOW_SPEC.mediumCascades, 2);
    assert.equal(P13_SHADOW_SPEC.highMapSize, 2048);
    assert.ok(P13_SHADOW_SPEC.cascadeLambda > 0.6 && P13_SHADOW_SPEC.cascadeLambda < 0.85);
    assert.equal(P13_SHADOW_SPEC.contactAoFadeUnderDirectSun, true);
    assert.ok(P13_SHADOW_SPEC.contactAoNightAlpha > P13_SHADOW_SPEC.contactAoDayAlpha + 0.25);
    assert.equal(P13_SHADOW_SPEC.contactAoTextureShape, "oriented-softbox");
  });

  it("wheel spray gate only emits when raining, wet and above speed threshold", () => {
    assert.equal(shouldEmitWheelSpray(0, 1.0, 20), false, "dry must not spray");
    assert.equal(shouldEmitWheelSpray(0.92, 0.1, 20), false, "low wetness must not spray");
    assert.equal(shouldEmitWheelSpray(0.92, 1.0, 3.0), false, "low speed must not spray");
    assert.equal(shouldEmitWheelSpray(0.92, 1.0, 18, true), false, "inside tunnel must not spray");
    assert.equal(shouldEmitWheelSpray(0.92, 1.0, 18, false), true, "heavy rain + speed must spray");
    assert.equal(P13_SPRAY_GATE.mergedSystemCount, 1);
    assert.ok(P13_SPRAY_GATE.minSpeedMps >= 5);
  });
});

describe("Phase 13 WP13.3: tri-planar cliffs, coastal surf, tetrapods & organic reflective paddies", () => {
  it("cliff & coastal specs pin shared tri-planar material, strata detail and foam/tetrapods", () => {
    assert.equal(P13_CLIFF_SPEC.sharedMaterialName, "taiwanTerrainSplatMat");
    assert.equal(P13_CLIFF_SPEC.triplanarAxes, 3);
    assert.equal(P13_CLIFF_SPEC.rockStrataBands, true);
    assert.equal(P13_CLIFF_SPEC.rockStrataNormalPerturb, true);
    assert.equal(P13_CLIFF_SPEC.greenRampDetail, true);
    assert.equal(P13_CLIFF_SPEC.perRockDraws, 0);
    assert.equal(P13_COASTAL_SPEC.tetrapodMasterName, "globalCoastalTetrapods");
    assert.equal(P13_COASTAL_SPEC.tetrapodMaterialName, "bridgeConcreteMat");
    assert.ok(P13_COASTAL_SPEC.foamBreakerTrains >= 4);
    assert.equal(P13_COASTAL_SPEC.tiledFlatOcean, false);
  });

  it("rock strata banding and paddy contour hash are deterministic", () => {
    assert.ok(rockStrataBand(10, 0) >= 0 && rockStrataBand(10, 0) <= 1);
    assert.equal(rockStrataBand(12.3, 1.7), rockStrataBand(12.3, 1.7));
    assert.equal(paddyContourHash(4, 7, 11), paddyContourHash(4, 7, 11));
    const h = paddyContourHash(4, 7, 11);
    assert.ok(h >= 0 && h <= 1);
  });

  it("Chishang terraced paddies retain 226 strictly horizontal cells, bunds/ditches and AABB exclusion", () => {
    const map = getEastTaiwanMap();
    const field = new TerrainField(map);
    const centerX = -1978, centerZ = -2360;
    const layout = computeTerracedPaddyLayout({
      centerX, centerZ,
      cellsX: 14, cellsZ: 20, cellW: 38, cellD: 27, stepM: 0.45, seed: 1107,
      elevationAt: (x, z) => field.getTerrainHeight(x, z),
      skipAt: (x, z) => {
        if (map.graph.queryNearestRoad(x, z, 26)) return true;
        for (const d of map.depots) if (Math.hypot(x - d.zoneCenter.x, z - d.zoneCenter.z) < 44) return true;
        for (const fs of map.fuelStations) if (Math.hypot(x - fs.x, z - fs.z) < 34) return true;
        const nm = Math.hypot((x + 1978) / 560, (z + 2520) / 760);
        if (nm > 1.18) return true;
        const n = field.getTerrainNormal(x, z, 8);
        if (n.slopeDeg > 12) return true;
        return false;
      },
    });
    assert.equal(layout.cells.length, P13_PADDY_SPEC.expectedCells, "exact 226 Chishang terrace cells");
    assert.equal(layout.flatnessMaxDeltaM, 0);
    assert.equal(P13_PADDY_SPEC.flatnessMaxDeltaM, 0);
    assert.ok(layout.bunds.length >= 452);
    assert.ok(layout.ditches.length >= 190);
    for (const c of layout.cells) {
      assert.ok(Number.isFinite(c.levelY) && c.levelY > 180 && c.levelY < 340);
      assert.ok(c.water === true || c.water === false);
    }
    const flooded = layout.cells.filter((c) => c.water).length;
    assert.ok(flooded > 50 && flooded < layout.cells.length);

    const aabbs = computePaddyDitchAabbs(layout.ditches);
    assert.equal(aabbs.length, layout.ditches.length);
    for (let i = 0; i < Math.min(aabbs.length, 50); i++) {
      const d = layout.ditches[i];
      assert.equal(isPointInDitchAabb(d.x, d.z, aabbs), true, "ditch centre inside its AABB");
      assert.ok(aabbs[i].maxX > aabbs[i].minX && aabbs[i].maxZ > aabbs[i].minZ);
    }
    // Points well outside all AABBs are not blocked
    assert.equal(isPointInDitchAabb(99999, 99999, aabbs), false);
    // Exclusion filter rejects points inside ditches
    const pts = [{ x: layout.ditches[0].x, z: layout.ditches[0].z }, { x: 99999, z: 99999 }];
    assert.equal(countPointsInsideDitchAabbs(pts, aabbs), 1);
  });
});
