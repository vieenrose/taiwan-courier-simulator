import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  P14_SHADOW_SPEC,
  P14_RAIN_SPEC,
  P14_OCEAN_SPEC,
  P14_PADDY_SPEC,
  P14_WET_SPEC,
  P14_RECLAIM_SPEC,
  P14_URBAN_SPEC,
  P14_AUDIO_PHYSICS_SPEC,
  P14_CAREER_SPEC,
  isPointInPaddyPolygon,
  countPointsInPaddyPolygons,
  countPointsInFloodedPaddyPolygons,
  wetApronMatchesRoad,
} from "../src/world/phase14Specs";
import { WET_PROFILES } from "../src/engine/wetSurfaces";

describe("Phase 14 Commit 1 gate: zero-draw fixes & budget reclamation specs", () => {
  it("CSM darkness raised into 0.12-0.18 band with tighter cascade-0 bias", () => {
    assert.ok(P14_SHADOW_SPEC.darkness >= 0.12 && P14_SHADOW_SPEC.darkness <= 0.18);
    assert.ok(P14_SHADOW_SPEC.cascade0Bias < 0.0008, "cascade-0 bias tighter than Phase 13");
    assert.ok(P14_SHADOW_SPEC.cascade0NormalBias < 0.04, "cascade-0 normalBias tighter than Phase 13");
    assert.equal(P14_SHADOW_SPEC.cascadeLambda, 0.72, "preserves verify-phase13 cascade lambda invariant");
    assert.ok(P14_SHADOW_SPEC.contactAoTireLift > 0);
  });

  it("rain tuning shrinks oversized drops, feathers wiper arc & clears mirror sightline", () => {
    assert.ok(P14_RAIN_SPEC.maxDropRadiusPx <= 3.6);
    assert.ok(P14_RAIN_SPEC.wiperArcHalfAngleRad >= 0.78);
    assert.ok(P14_RAIN_SPEC.wiperArcFeatherPx >= 6);
    assert.ok(P14_RAIN_SPEC.mirrorZoneClearFraction >= 0.5);
  });

  it("ocean shader adds crossed secondary swell to break 1D corduroy banding", () => {
    assert.equal(P14_OCEAN_SPEC.crossedSwell, true);
    assert.ok(P14_OCEAN_SPEC.swellComponentCount >= 4);
    assert.ok(P14_OCEAN_SPEC.crossedSwellAngleDeg >= 45);
    assert.equal(P14_OCEAN_SPEC.tiledFlatOcean, false);
  });

  it("paddy polygon exclusion rejects trees inside flooded and dry cells", () => {
    const cells = [
      { x: 0, z: 0, halfW: 19, halfD: 13.5, water: true },
      { x: 40, z: 0, halfW: 19, halfD: 13.5, water: false },
    ];
    assert.equal(isPointInPaddyPolygon(0, 0, cells), true);
    assert.equal(isPointInPaddyPolygon(18.5, 12.5, cells), true);
    assert.equal(isPointInPaddyPolygon(20, 0, cells), false);
    const trees = [{ x: 0, z: 0 }, { x: 40, z: 2 }, { x: 100, z: 100 }];
    assert.equal(countPointsInPaddyPolygons(trees, cells), 2);
    assert.equal(countPointsInFloodedPaddyPolygons(trees, cells), 1);
    assert.equal(P14_PADDY_SPEC.treesInsidePaddyPolygons, 0);
  });

  it("wet concrete aprons & shoulders share the wetness uniform response", () => {
    for (const p of [WET_PROFILES.depotConcrete, WET_PROFILES.weatheredConcrete, WET_PROFILES.shoulderGravel]) {
      assert.ok(p.albedoDarkening >= 0.3, `${p.name} soaked darkening`);
    }
    assert.ok(WET_PROFILES.depotConcrete.wetRoughness <= P14_WET_SPEC.apronRoughnessMax);
    assert.ok(WET_PROFILES.depotConcrete.albedoDarkening >= P14_WET_SPEC.apronAlbedoDarkeningMin);
    assert.ok((WET_PROFILES.shoulderGravel.standardSpecBoost ?? 0) >= P14_WET_SPEC.shoulderSpecularBoostMin);
    assert.equal(wetApronMatchesRoad({
      wetness: 1,
      asphaltRoughness: 0.14,
      asphaltAlbedoDarkening: 0.62,
      apronRoughness: 0.12,
      apronAlbedoDarkening: 0.56,
      apronClearcoat: 0.98,
      concreteStandardDarkening: 0.62,
      shoulderStandardDarkening: 0.64,
      shoulderSpecularBoost: 5.15,
    }), true);
    assert.equal(wetApronMatchesRoad({
      wetness: 1,
      asphaltRoughness: 0.14,
      asphaltAlbedoDarkening: 0.62,
      apronRoughness: 0.9,
      apronAlbedoDarkening: 0.95,
      apronClearcoat: 0,
      concreteStandardDarkening: 1,
      shoulderStandardDarkening: 1,
      shoulderSpecularBoost: 1,
    }), false);
  });

  it("reclamation target is a real 35-50 draw / 10-14 material reduction vs 607c405 peak", () => {
    assert.equal(P14_RECLAIM_SPEC.basePeakDraws, 298);
    assert.equal(P14_RECLAIM_SPEC.basePeakMats, 77);
    assert.equal(P14_RECLAIM_SPEC.minDrawsFreed, 35);
    assert.equal(P14_RECLAIM_SPEC.maxDrawsFreed, 50);
    assert.ok(P14_RECLAIM_SPEC.minMatsFreed >= 10 && P14_RECLAIM_SPEC.maxMatsFreed <= 14);
    assert.equal(P14_RECLAIM_SPEC.targetPeakDraws, 300);
    assert.equal(P14_RECLAIM_SPEC.targetPeakMats, 80);
  });
});

describe("Phase 14 WP14.1-14.3 specs exist and stay internally consistent", () => {
  it("urban, audio/physics and career specs pin the required feature sets", () => {
    assert.equal(P14_URBAN_SPEC.lowPolyHumanTriCount, 180);
    assert.equal(P14_URBAN_SPEC.lowPolyHumanPoses, 4);
    assert.equal(P14_URBAN_SPEC.enclosedGarageBays, 3);
    assert.equal(P14_URBAN_SPEC.configuratorStudioBackdrop, "enclosed-3bay-garage");
    assert.equal(P14_AUDIO_PHYSICS_SPEC.dieselLayers, 3);
    assert.equal(P14_AUDIO_PHYSICS_SPEC.retarderStages, 3);
    assert.equal(P14_CAREER_SPEC.driverSpecialties, 5);
    assert.equal(P14_CAREER_SPEC.hqTrendDays, 7);
    assert.deepEqual([...P14_CAREER_SPEC.ownedTrailers], ["container40", "reefer", "lowbed"]);
  });
});
