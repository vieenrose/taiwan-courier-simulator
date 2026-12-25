// FILE: tests/m13/m13AssetContracts.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  ALLOWED_PARODY_BRANDS,
  buildDefaultM13AssetManifest,
  findForbiddenTrademarkMatch,
  HEAVY_COE_RIG_COUNT,
  HERO_CAB_CONTRACT,
  HERO_CAB_PIVOT_TABLE,
  HERO_CAB_REQUIRED_PIVOTS,
  HERO_FLEET_CATALOG,
  HERO_FLEET_LOD_BUDGETS,
  M13_RUNTIME_BUDGET_CAPS,
  TW_STREETSCAPE_CATALOG,
  validateM13AssetManifest,
  validateM13RuntimeBudget,
} from '../../src/courier/m13/m13AssetContracts.js';

describe('m13AssetContracts', () => {
  it('enforces HEAVY_COE_RIG_COUNT === 0 and zero heavy COE flags across fleet', () => {
    assert.equal(HEAVY_COE_RIG_COUNT, 0);
    assert.equal(M13_RUNTIME_BUDGET_CAPS.heavyCoeRigCount, 0);
    for (const tier of ['T0', 'T1', 'T2A', 'T2B'] as const) {
      assert.equal(HERO_FLEET_CATALOG[tier].isHeavyCoeRig, false);
    }
  });

  it('defines all 13 required Hero 1P Cab pivots with valid local origin tuples', () => {
    const expectedPivots = [
      'sw_stalk_turn',
      'sw_stalk_wiper',
      'sw_stalk_exhaust',
      'cab_charm_pivot',
      'mirror_L',
      'mirror_R',
      'mirror_curb_convex',
      'gps_cradle_root',
      'mfd_screen_quad',
      'steering_wheel_hub',
      'pedal_accel',
      'pedal_brake',
      'pedal_clutch',
    ];
    assert.deepEqual(Array.from(HERO_CAB_REQUIRED_PIVOTS), expectedPivots);
    for (const p of HERO_CAB_REQUIRED_PIVOTS) {
      const desc = HERO_CAB_PIVOT_TABLE[p];
      assert.equal(desc.pivot, p);
      assert.equal(desc.localOriginM.length, 3);
      assert.ok(desc.localOriginM.every((v) => Number.isFinite(v)));
    }
  });

  it('validates the canonical default M13 asset manifest with zero violations', () => {
    const manifest = buildDefaultM13AssetManifest();
    const res = validateM13AssetManifest(manifest);
    assert.equal(res.valid, true, `Unexpected violations: ${res.violations.join('; ')}`);
    assert.equal(res.violations.length, 0);
  });

  it('rejects Hero Cab manifests missing any single required pivot', () => {
    const base = buildDefaultM13AssetManifest();
    for (const missingPivot of ['cab_charm_pivot', 'mirror_curb_convex', 'sw_stalk_exhaust']) {
      const res = validateM13AssetManifest(
        Object.assign({}, base, {
          heroCab: Object.assign({}, base.heroCab, {
            pivots: HERO_CAB_REQUIRED_PIVOTS.filter((p) => p !== missingPivot),
          }),
        }),
      );
      assert.equal(res.valid, false);
      assert.ok(res.violations.some((v) => v.includes(missingPivot)));
    }
  });

  it('rejects Hero Cab triangle counts outside [45000, 65000] or missing UV2 AO', () => {
    const base = buildDefaultM13AssetManifest();
    const lowTri = validateM13AssetManifest(
      Object.assign({}, base, {
        heroCab: Object.assign({}, base.heroCab, { triangleCount: 44_999 }),
      }),
    );
    assert.equal(lowTri.valid, false);

    const highTri = validateM13AssetManifest(
      Object.assign({}, base, {
        heroCab: Object.assign({}, base.heroCab, { triangleCount: 65_001 }),
      }),
    );
    assert.equal(highTri.valid, false);

    const noUv2 = validateM13AssetManifest(
      Object.assign({}, base, {
        heroCab: Object.assign({}, base.heroCab, { hasUv2Ao: false }),
      }),
    );
    assert.equal(noUv2.valid, false);
    assert.ok(noUv2.violations.some((v) => v.includes('UV2')));
  });

  it('enforces Hero Fleet T0/T1/T2A/T2B LOD0 (35k-50k), LOD1 (12k-18k), LOD2 (4k-6k) budgets', () => {
    assert.equal(HERO_FLEET_LOD_BUDGETS.lod0.minTris, 35_000);
    assert.equal(HERO_FLEET_LOD_BUDGETS.lod0.maxTris, 50_000);
    assert.equal(HERO_FLEET_LOD_BUDGETS.lod1.minTris, 12_000);
    assert.equal(HERO_FLEET_LOD_BUDGETS.lod1.maxTris, 18_000);
    assert.equal(HERO_FLEET_LOD_BUDGETS.lod2.minTris, 4_000);
    assert.equal(HERO_FLEET_LOD_BUDGETS.lod2.maxTris, 6_000);

    for (const tier of ['T0', 'T1', 'T2A', 'T2B'] as const) {
      const spec = HERO_FLEET_CATALOG[tier];
      assert.ok(spec.lod0TargetTris >= 35_000 && spec.lod0TargetTris <= 50_000);
      assert.ok(spec.lod1TargetTris >= 12_000 && spec.lod1TargetTris <= 18_000);
      assert.ok(spec.lod2TargetTris >= 4_000 && spec.lod2TargetTris <= 6_000);
      assert.ok(
        spec.lod2TargetTris < spec.lod1TargetTris && spec.lod1TargetTris < spec.lod0TargetTris,
      );
    }
  });

  it('rejects missing fleet tiers or out-of-range fleet LOD triangle counts', () => {
    const base = buildDefaultM13AssetManifest();
    const missingT2B = validateM13AssetManifest(
      Object.assign({}, base, {
        heroFleet: base.heroFleet.filter((f) => f.tier !== 'T2B'),
      }),
    );
    assert.equal(missingT2B.valid, false);
    assert.ok(missingT2B.violations.some((v) => v.includes('T2B')));

    const bloatedLod0 = validateM13AssetManifest(
      Object.assign({}, base, {
        heroFleet: base.heroFleet.map((f) =>
          f.tier === 'T2A' ? Object.assign({}, f, { lod0Tris: 58_000 }) : f,
        ),
      }),
    );
    assert.equal(bloatedLod0.valid, false);
  });

  it('rejects heavy COE rig count > 0 or fleet vehicle flagged as heavy COE', () => {
    const base = buildDefaultM13AssetManifest();
    const coeCountFail = validateM13AssetManifest(
      Object.assign({}, base, { heavyCoeRigCount: 1 }),
    );
    assert.equal(coeCountFail.valid, false);

    const coeVehicleFail = validateM13AssetManifest(
      Object.assign({}, base, {
        heroFleet: base.heroFleet.map((f) =>
          f.tier === 'T2A' ? Object.assign({}, f, { isHeavyCoeRig: true }) : f,
        ),
      }),
    );
    assert.equal(coeVehicleFail.valid, false);
  });

  it('accepts all fictional Taiwanese parody brands without false-positive trademark hits', () => {
    assert.deepEqual(Array.from(ALLOWED_PARODY_BRANDS), [
      '東榮貨運',
      '山貓宅急送',
      '77-PLUS',
      '好鄰居智取店',
      '福德祠',
    ]);
    for (const brand of ALLOWED_PARODY_BRANDS) {
      assert.equal(findForbiddenTrademarkMatch(brand), null);
    }
  });

  it('blocks real convenience store and e-commerce locker trademarks', () => {
    const forbiddenRetail = [
      '7-ELEVEN',
      '7-Eleven',
      '統一超商',
      'FamilyMart',
      '全家便利',
      'Hi-Life',
      '萊爾富',
      '蝦皮店到店',
      'Shopee',
    ];
    for (const brand of forbiddenRetail) {
      assert.notEqual(findForbiddenTrademarkMatch(brand), null, `Expected block for ${brand}`);
    }
  });

  it('blocks real logistics carriers and commercial truck OEM trademarks in manifest', () => {
    const base = buildDefaultM13AssetManifest();
    for (const badBrand of [
      '黑貓宅急便',
      '新竹物流',
      '嘉里大榮',
      'Fuso Canter',
      'Isuzu Elf',
      'Hino 300',
      'Scania',
      'Volvo',
    ]) {
      const res = validateM13AssetManifest(
        Object.assign({}, base, {
          heroFleet: base.heroFleet.map((f) =>
            f.tier === 'T2B' ? Object.assign({}, f, { brandLabel: badBrand }) : f,
          ),
        }),
      );
      assert.equal(res.valid, false, `Manifest should reject real brand ${badBrand}`);
    }
  });

  it('covers full Taiwanese Streetscape Kit catalog archetypes', () => {
    const keys = Object.keys(TW_STREETSCAPE_CATALOG);
    assert.ok(keys.length >= 23);
    assert.equal(TW_STREETSCAPE_CATALOG.storefront_77_plus.parodyBrand, '77-PLUS');
    assert.equal(
      TW_STREETSCAPE_CATALOG.storefront_good_neighbor_locker.parodyBrand,
      '好鄰居智取店',
    );
    assert.equal(TW_STREETSCAPE_CATALOG.fudeci_temple_eaves_lanterns.parodyBrand, '福德祠');
    assert.equal(TW_STREETSCAPE_CATALOG.road_marking_stop_ting.isGroundDecal, true);
    assert.equal(TW_STREETSCAPE_CATALOG.road_marking_two_stage_turn_box.isGroundDecal, true);
    assert.equal(HERO_CAB_CONTRACT.requiresUv2Ao, true);
  });

  it('passes valid Desktop AA runtime budget samples up to 1400 draws and < 3.2 s cold boot', () => {
    const res = validateM13RuntimeBudget({
      profile: 'desktop_aa',
      activeDraws: 1_280,
      activeMaterials: 215,
      glbPayloadMB: 96.5,
      vramMB: 342,
      coldBootMs: 2_940,
      heavyCoeRigCount: 0,
    });
    assert.equal(res.valid, true);
    assert.equal(res.violations.length, 0);
  });

  it('enforces stricter <= 750 activeDraws cap on Handheld Low profile', () => {
    const failHandheld = validateM13RuntimeBudget({
      profile: 'handheld_low',
      activeDraws: 820,
      activeMaterials: 180,
      glbPayloadMB: 84,
      vramMB: 290,
      coldBootMs: 3_050,
      heavyCoeRigCount: 0,
    });
    assert.equal(failHandheld.valid, false);
    assert.ok(failHandheld.violations.some((v) => v.includes('750')));

    const passHandheld = validateM13RuntimeBudget({
      profile: 'handheld_low',
      activeDraws: 740,
      activeMaterials: 180,
      glbPayloadMB: 84,
      vramMB: 290,
      coldBootMs: 3_050,
      heavyCoeRigCount: 0,
    });
    assert.equal(passHandheld.valid, true);
  });

  it('rejects runtime budget breaches across materials, GLB MB, VRAM, coldBootMs, COE count, and NaN', () => {
    const res = validateM13RuntimeBudget({
      profile: 'desktop_aa',
      activeDraws: 1_450,
      activeMaterials: 245,
      glbPayloadMB: 115,
      vramMB: 390,
      coldBootMs: 3_250,
      heavyCoeRigCount: 1,
    });
    assert.equal(res.valid, false);
    assert.equal(res.violations.length, 6);

    const nanRes = validateM13RuntimeBudget({
      activeDraws: Number.NaN,
      activeMaterials: 100,
      glbPayloadMB: 50,
      vramMB: 200,
      coldBootMs: 2_000,
      heavyCoeRigCount: 0,
    });
    assert.equal(nanRes.valid, false);
  });
});
