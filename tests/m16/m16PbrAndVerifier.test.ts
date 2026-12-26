import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  M15_BASELINE_CAREER_VRAM_MB,
  M16_CAREER_HARD_VRAM_CAP_MB,
  M16_CAREER_TARGET_VRAM_CAP_MB,
  M16_PBR_PLATE_MANIFEST,
  auditM16PbrVramBudget,
  computePlateSetRuntimeVramBytes,
  computeSingleTextureMipmappedVramBytes,
  getPbrPlateById,
} from '../../src/courier/m16/m16PbrPlateManifest';
import {
  evaluateSim16Probe01ScooterAndArticle88,
  evaluateSim16Probe02RockfallSingleLaneCycle,
  evaluateSim16Probe03JinlunCrosswindComparison,
  evaluateSim16Probe04GarageAndDispatchRadio,
  evaluateSim16Probe05BudgetsAndZeroGcInvariants,
  runAllM16SimProbes,
} from '../../src/courier/m16/m16TelemetryVerifier';

describe('M16 PbrPlateManifest & TelemetryVerifier — Nano Banana 3 VRAM Budget & SIM-16-01..05', () => {
  it('registers all 5 exact Nano Banana 3 2K PBR plates at 2048 master -> 1024 runtime resolution', () => {
    assert.equal(M16_PBR_PLATE_MANIFEST.length, 5);
    const ids = M16_PBR_PLATE_MANIFEST.map((p) => p.plateId);
    assert.deepEqual(ids, [
      'pbr_tw_xishizi_qilou_2k',
      'pbr_tw_toutian_mosaic_tile_2k',
      'pbr_tw_tai9_weathered_asphalt_2k',
      'pbr_tw_tiepiwu_corrugated_2k',
      'pbr_tw_scooter_topbox_atlas_2k',
    ]);
    for (const plate of M16_PBR_PLATE_MANIFEST) {
      assert.equal(plate.masterResolutionPx, 2048);
      assert.equal(plate.runtimeResolutionPx, 1024);
    }
  });

  it('enables seamless tiling & corner watermark healing ONLY on the 4 architectural/road plates, NEVER on scooter atlas', () => {
    for (const plate of M16_PBR_PLATE_MANIFEST) {
      if (plate.plateId === 'pbr_tw_scooter_topbox_atlas_2k') {
        assert.equal(plate.seamlessTileable, false);
        assert.equal(plate.watermarkHealBottomRight, false);
        assert.equal(plate.uvTilingScaleU, 1.0);
      } else {
        assert.equal(plate.seamlessTileable, true);
        assert.equal(plate.watermarkHealBottomRight, true);
      }
    }
  });

  it('encodes Carbon physical ORM [R=AO, G=Roughness, B=Metallic] ranges accurately per material class', () => {
    const xishizi = getPbrPlateById('pbr_tw_xishizi_qilou_2k');
    assert.equal(xishizi.ormPacking.aoMin, 0.65);
    assert.equal(xishizi.ormPacking.roughnessMin, 0.78);
    assert.equal(xishizi.ormPacking.metallicMax, 0.0);

    const mosaic = getPbrPlateById('pbr_tw_toutian_mosaic_tile_2k');
    assert.equal(mosaic.ormPacking.roughnessMin, 0.28);
    assert.equal(mosaic.ormPacking.roughnessMax, 0.88);

    const asphalt = getPbrPlateById('pbr_tw_tai9_weathered_asphalt_2k');
    assert.equal(asphalt.ormPacking.wetPuddleMinRoughness, 0.08);

    const tiepiwu = getPbrPlateById('pbr_tw_tiepiwu_corrugated_2k');
    assert.equal(tiepiwu.ormPacking.metallicMax, 0.85);

    const atlas = getPbrPlateById('pbr_tw_scooter_topbox_atlas_2k');
    assert.equal(atlas.ormPacking.aoMin, 0.9);
    assert.equal(atlas.ormPacking.metallicMax, 0.15);
  });

  it('binds PBR material sampler keys to albedoTexture / bumpTexture / metallicTexture with OpenGL +Y normal flags', () => {
    for (const plate of M16_PBR_PLATE_MANIFEST) {
      const b = plate.materialBinding;
      assert.equal(b.albedoSamplerProp, 'albedoTexture');
      assert.equal(b.normalSamplerProp, 'bumpTexture');
      assert.equal(b.ormSamplerProp, 'metallicTexture');
      assert.equal(b.useAmbientOcclusionFromMetallicTextureRed, true);
      assert.equal(b.useRoughnessFromMetallicTextureGreen, true);
      assert.equal(b.useMetallnessFromMetallicTextureBlue, true);
      assert.equal(b.normalTangentSpace, 'OPENGL_PLUS_Y');
      assert.equal(b.invertNormalMapX, false);
      assert.equal(b.invertNormalMapY, false);
    }
  });

  it('computes exact 11-level mipmap pyramid GPU bytes for 1024x1024 BC7 (1,398,128 B) and RGBA8 (5,592,404 B)', () => {
    const bc7Bytes = computeSingleTextureMipmappedVramBytes(1024, 'BC7_OR_ASTC_8BPP_MIPMAPPED');
    const rgbaBytes = computeSingleTextureMipmappedVramBytes(1024, 'RGBA8_UNCOMPRESSED_MIPMAPPED');
    assert.equal(bc7Bytes, 1398128);
    assert.equal(rgbaBytes, 5592404);

    const singlePlateTriplet = computePlateSetRuntimeVramBytes(
      getPbrPlateById('pbr_tw_xishizi_qilou_2k'),
      'BC7_OR_ASTC_8BPP_MIPMAPPED',
    );
    assert.equal(singlePlateTriplet, 3 * 1398128);
  });

  it('verifies M16 Career GPU VRAM budget: M15 337.3 MB + 19.4 MB net delta = 356.7 MB <= 365.0 MB target (<= 384.0 MB hard cap)', () => {
    const budget = auditM16PbrVramBudget('BC7_OR_ASTC_8BPP_MIPMAPPED');
    assert.equal(budget.heavyCoeRigCount, 0);
    assert.equal(budget.plateCount, 5);
    assert.equal(budget.totalTextureMaps, 15);
    assert.equal(budget.baselineM15CareerVramMb, M15_BASELINE_CAREER_VRAM_MB);
    assert.equal(budget.netM16VramDeltaMb, 19.4);
    assert.equal(budget.projectedM16CareerVramMb, 356.7);
    assert.equal(budget.withinCareerTargetCap, true);
    assert.equal(budget.withinHardCap, true);
    assert.ok(budget.projectedM16CareerVramMb <= M16_CAREER_TARGET_VRAM_CAP_MB);
    assert.ok(budget.projectedM16CareerVramMb <= M16_CAREER_HARD_VRAM_CAP_MB);
    assert.ok(budget.headroomToTargetMb >= 8.0);
    assert.ok(budget.headroomToHardCapMb >= 27.0);
  });

  it('flags Career target cap breach if uncompressed 15x RGBA8 maps were uploaded without GPU compression', () => {
    const uncompressedAudit = auditM16PbrVramBudget('RGBA8_UNCOMPRESSED_MIPMAPPED');
    assert.equal(uncompressedAudit.withinCareerTargetCap, false);
  });

  it('passes SIM-16-01: 125cc counter-steer, <= 34 deg lean clamp, wet slip recovery, Article 88 >80 kg rejection & top-box custody', () => {
    const p1 = evaluateSim16Probe01ScooterAndArticle88();
    assert.equal(p1.probeId, 'SIM-16-01');
    assert.equal(p1.passed, true);
    assert.equal(p1.counterSteerOppositeSignVerified, true);
    assert.ok(p1.maxObservedLeanDeg <= 34.0001);
    assert.equal(p1.overload80KgRejected, true);
    assert.ok(p1.overloadFineNt >= 300 && p1.overloadFineNt <= 600);
    assert.equal(p1.topBoxCustodyConserved, true);
    assert.equal(p1.nanCount, 0);
  });

  it('passes SIM-16-02: full NORTH_GREEN -> ALL_RED_CLEARANCE -> SOUTH_GREEN cycle with 0 head-on collisions', () => {
    const p2 = evaluateSim16Probe02RockfallSingleLaneCycle();
    assert.equal(p2.probeId, 'SIM-16-02');
    assert.equal(p2.passed, true);
    assert.equal(p2.headOnChokeCollisions, 0);
    assert.equal(p2.simulatedViolationFineNt, 1800);
    assert.ok(p2.completedPhaseTransitions >= 4);
  });

  it('passes SIM-16-03: Jinlun 24 m/s crosswind T2B roll > 2.2x T1, 125cc counter-steered in lane, and debris mu=0.34', () => {
    const p3 = evaluateSim16Probe03JinlunCrosswindComparison();
    assert.equal(p3.probeId, 'SIM-16-03');
    assert.equal(p3.passed, true);
    assert.ok(p3.t2bToT1RollRatio > 2.2);
    assert.ok(p3.t2bToT1MomentRatio > 2.2);
    assert.ok(p3.scooterCounterSteeredMaxDriftM <= 1.25);
    assert.equal(p3.wetHighwayMu, 0.85);
    assert.equal(p3.wetDebrisPatchMu, 0.34);
  });

  it('passes SIM-16-04: Career Garage unlock, ledger conservation, fleet swap, dispatch radio & zero-tofu CJK', () => {
    const p4 = evaluateSim16Probe04GarageAndDispatchRadio();
    assert.equal(p4.probeId, 'SIM-16-04');
    assert.equal(p4.passed, true);
    assert.equal(p4.ledgerConserved, true);
    assert.equal(p4.roundTripRestored, true);
    assert.equal(p4.caopuScooterDetourTriggered, true);
    assert.equal(p4.zeroTofuVerified, true);
  });

  it('passes SIM-16-05: 600-frame zero-NaN active loop, VRAM <= 365 MB, 112/112 locked hashes & M14 DSP lock', () => {
    const p5 = evaluateSim16Probe05BudgetsAndZeroGcInvariants({
      measuredHeapGrowthMb: 0.0,
      lockedM1ToM15HashCount: 112,
      m14DspProbesPassed: 5,
      stage2ColdBootMs: 2380.0,
    });
    assert.equal(p5.probeId, 'SIM-16-05');
    assert.equal(p5.passed, true);
    assert.equal(p5.heavyCoeRigCount, 0);
    assert.equal(p5.activeFramesSimulated, 600);
    assert.equal(p5.nanCount, 0);
  });

  it('fails SIM-16-05 cleanly if heapGrowthMb >= 1.0 MB', () => {
    const badHeap = evaluateSim16Probe05BudgetsAndZeroGcInvariants({
      measuredHeapGrowthMb: 1.45,
      lockedM1ToM15HashCount: 112,
      m14DspProbesPassed: 5,
      stage2ColdBootMs: 2200.0,
    });
    assert.equal(badHeap.heapGrowthWithin1Mb, false);
    assert.equal(badHeap.passed, false);
  });

  it('fails SIM-16-05 cleanly if locked m1..m15 hash count deviates from 112 or stage2Cold exceeds 3,200 ms', () => {
    const badHash = evaluateSim16Probe05BudgetsAndZeroGcInvariants({
      measuredHeapGrowthMb: 0.0,
      lockedM1ToM15HashCount: 111,
      m14DspProbesPassed: 5,
      stage2ColdBootMs: 2200.0,
    });
    assert.equal(badHash.lockedHashes112Intact, false);
    assert.equal(badHash.passed, false);

    const slowBoot = evaluateSim16Probe05BudgetsAndZeroGcInvariants({
      measuredHeapGrowthMb: 0.0,
      lockedM1ToM15HashCount: 112,
      m14DspProbesPassed: 5,
      stage2ColdBootMs: 3450.0,
    });
    assert.equal(slowBoot.stage2ColdWithin3200Ms, false);
    assert.equal(slowBoot.passed, false);
  });

  it('executes runAllM16SimProbes() end-to-end with allPassed === true across SIM-16-01..05', () => {
    const suite = runAllM16SimProbes();
    assert.equal(suite.allPassed, true);
    assert.equal(suite.sim16_01.passed, true);
    assert.equal(suite.sim16_02.passed, true);
    assert.equal(suite.sim16_03.passed, true);
    assert.equal(suite.sim16_04.passed, true);
    assert.equal(suite.sim16_05.passed, true);
  });

  it('throws descriptive error if getPbrPlateById is queried with an invalid key at runtime boundary', () => {
    assert.throws(() => {
      getPbrPlateById('pbr_nonexistent_plate' as never);
    }, /Unknown M16 PBR plate ID/);
  });
});
