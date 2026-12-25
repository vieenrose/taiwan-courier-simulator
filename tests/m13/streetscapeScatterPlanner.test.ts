// FILE: tests/m13/streetscapeScatterPlanner.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  composeColumnMajorTrsMatrix,
  computePointToCenterlineMarginXZ,
  computeScatterSummary,
  createMulberry32,
  createSplitMix32,
  FLOATS_PER_TRS_MATRIX,
  PG05_MIN_CLEARANCE_M,
  planTaiwaneseStreetscapeScatter,
  pruneForLaneClearance,
  type CorridorCenterlineSample,
  type ScatterPropCandidate,
} from '../../src/courier/m13/streetscapeScatterPlanner.js';

function buildMultiZoneCorridor(): CorridorCenterlineSample[] {
  return [
    {
      x: 0,
      y: 2,
      z: 0,
      drivableHalfWidthM: 4.5,
      zone: 'urban_arcade',
      isIntersectionApproach: true,
    },
    { x: 0, y: 2, z: 120, drivableHalfWidthM: 4.5, zone: 'urban_arcade' },
    {
      x: 40,
      y: 5,
      z: 240,
      drivableHalfWidthM: 4.0,
      zone: 'suburban_township',
      isIntersectionApproach: true,
    },
    { x: 120, y: 14, z: 400, drivableHalfWidthM: 3.75, zone: 'coastal_highway' },
    { x: 180, y: 28, z: 560, drivableHalfWidthM: 3.5, zone: 'mountain_gorge' },
  ];
}

describe('streetscapeScatterPlanner', () => {
  it('produces deterministic PRNG sequences for Mulberry32 and SplitMix32', () => {
    const m1 = createMulberry32(0x1337cafe);
    const m2 = createMulberry32(0x1337cafe);
    const mOther = createMulberry32(0x1337caff);

    const s1 = createSplitMix32(42);
    const s2 = createSplitMix32(42);

    for (let i = 0; i < 32; i++) {
      const v1 = m1();
      assert.equal(v1, m2());
      assert.ok(v1 >= 0 && v1 < 1);
      assert.equal(s1(), s2());
    }
    assert.notEqual(createMulberry32(1)(), mOther());
  });

  it('produces bit-identical ThinInstance transform buffers and catenary spans for the same seed', () => {
    const corridor = buildMultiZoneCorridor();
    const planA = planTaiwaneseStreetscapeScatter(corridor, { seed: 20261225 });
    const planB = planTaiwaneseStreetscapeScatter(corridor, { seed: 20261225 });

    assert.equal(planA.keptCandidates.length, planB.keptCandidates.length);
    assert.deepEqual(planA.catenarySpans, planB.catenarySpans);

    for (const key of Object.keys(planA.buffers) as (keyof typeof planA.buffers)[]) {
      const bufA = planA.buffers[key];
      const bufB = planB.buffers[key];
      assert.ok(bufA !== undefined && bufB !== undefined);
      assert.deepEqual(bufA.matrixBuffer, bufB.matrixBuffer);
    }
  });

  it('emits valid finite 4x4 column-major TRS matrices with positive determinant', () => {
    const plan = planTaiwaneseStreetscapeScatter(buildMultiZoneCorridor(), { seed: 77 });
    let checkedMatrices = 0;

    for (const key of Object.keys(plan.buffers) as (keyof typeof plan.buffers)[]) {
      const entry = plan.buffers[key];
      assert.ok(entry !== undefined);
      assert.equal(entry.matrixBuffer.length, entry.instanceCount * FLOATS_PER_TRS_MATRIX);

      const m = entry.matrixBuffer;
      for (let i = 0; i < entry.instanceCount; i++) {
        const o = i * 16;
        for (let k = 0; k < 16; k++) {
          assert.ok(Number.isFinite(m[o + k]));
        }
        assert.equal(m[o + 3], 0);
        assert.equal(m[o + 7], 0);
        assert.equal(m[o + 11], 0);
        assert.equal(m[o + 15], 1);

        const a00 = m[o + 0] ?? 0;
        const a10 = m[o + 1] ?? 0;
        const a20 = m[o + 2] ?? 0;
        const a01 = m[o + 4] ?? 0;
        const a11 = m[o + 5] ?? 0;
        const a21 = m[o + 6] ?? 0;
        const a02 = m[o + 8] ?? 0;
        const a12 = m[o + 9] ?? 0;
        const a22 = m[o + 10] ?? 0;
        const det =
          a00 * (a11 * a22 - a12 * a21) -
          a01 * (a10 * a22 - a12 * a20) +
          a02 * (a10 * a21 - a11 * a20);
        assert.ok(det > 0.1, `Invalid matrix determinant ${det}`);
        checkedMatrices++;
      }
    }
    assert.ok(checkedMatrices > 50);
  });

  it('populates poles, scooters, 騎樓/鐵捲門/AC/鐵皮屋/水塔, foliage, and TW road markings', () => {
    const plan = planTaiwaneseStreetscapeScatter(buildMultiZoneCorridor(), { seed: 9001 });
    const summary = computeScatterSummary(plan);
    const counts = summary.countsByArchetype;

    assert.ok((counts.taipower_pole_transformer ?? 0) > 0);
    assert.ok((counts.parked_scooter_125cc ?? 0) > 0);
    assert.ok((counts.qilou_arcade_bay_3d ?? 0) > 0);
    assert.ok((counts.rolling_shutter_half ?? 0) > 0);
    assert.ok((counts.split_ac_outdoor_unit ?? 0) > 0);
    assert.ok(
      (counts.corrugated_rooftop_green ?? 0) + (counts.corrugated_rooftop_blue ?? 0) > 0,
    );
    assert.ok((counts.stainless_water_tower ?? 0) > 0);
    assert.ok((counts.foliage_silvergrass_clump ?? 0) > 0);
    assert.ok((counts.foliage_giant_taro_patch ?? 0) > 0);
    assert.ok(
      (counts.road_marking_stop_ting ?? 0) +
        (counts.road_marking_slow_man ?? 0) +
        (counts.road_marking_scooter_priority_lane ?? 0) +
        (counts.road_marking_two_stage_turn_box ?? 0) >
        0,
    );
  });

  it('generates sagging Taipower catenary spans within physical span and sag bounds', () => {
    const plan = planTaiwaneseStreetscapeScatter(buildMultiZoneCorridor(), {
      seed: 1234,
      poleSpacingM: 28,
    });
    assert.ok(plan.catenarySpans.length > 4);

    for (const span of plan.catenarySpans) {
      assert.ok(span.spanLengthM >= 18 && span.spanLengthM <= 48);
      assert.ok(span.sagMeters >= 0.32 && span.sagMeters <= 1.65);
      const chordMidY = 0.5 * (span.anchorA[1] + span.anchorB[1]);
      assert.ok(Math.abs(chordMidY - span.midControlPoint[1] - span.sagMeters) < 1e-6);
      assert.equal(span.conductorCount, 3);
    }
  });

  it('angles parked 125cc scooters neatly into curb bays', () => {
    const straightUrban: CorridorCenterlineSample[] = [
      { x: 0, y: 0, z: 0, drivableHalfWidthM: 4.0, zone: 'urban_arcade' },
      { x: 0, y: 0, z: 100, drivableHalfWidthM: 4.0, zone: 'urban_arcade' },
    ];
    const plan = planTaiwaneseStreetscapeScatter(straightUrban, { seed: 5150 });
    const scooters = plan.keptCandidates.filter((c) => c.archetypeId === 'parked_scooter_125cc');
    assert.ok(scooters.length > 5);

    for (const sc of scooters) {
      assert.ok(Math.abs(sc.yawRad) > 0.85 && Math.abs(sc.yawRad) < 1.25);
    }
  });

  it('satisfies PG-05 invariant: zero kept obstacles encroach inside halfWidth + 0.45 m', () => {
    const corridor = buildMultiZoneCorridor();
    const plan = planTaiwaneseStreetscapeScatter(corridor, { seed: 8888 });

    for (const item of plan.keptCandidates) {
      if (!item.isObstacle) {
        continue;
      }
      const margin = computePointToCenterlineMarginXZ(
        item.x,
        item.z,
        item.footprintRadiusM,
        corridor,
      );
      assert.ok(
        margin + 1e-6 >= PG05_MIN_CLEARANCE_M,
        `Obstacle ${item.archetypeId} encroached with margin=${margin} m`,
      );
    }
  });

  it('prunes adversarial props inside lane or < 0.45 m margin while retaining >= 0.45 m props', () => {
    const centerline: CorridorCenterlineSample[] = [
      { x: 0, y: 0, z: 0, drivableHalfWidthM: 4.0, zone: 'urban_arcade' },
      { x: 0, y: 0, z: 50, drivableHalfWidthM: 4.0, zone: 'urban_arcade' },
    ];
    const mkProp = (x: number, radius: number, isObstacle = true): ScatterPropCandidate => ({
      archetypeId: 'parked_scooter_125cc',
      x,
      y: 0,
      z: 25,
      yawRad: 0,
      pitchRad: 0,
      rollRad: 0,
      scaleX: 1,
      scaleY: 1,
      scaleZ: 1,
      footprintRadiusM: radius,
      isObstacle,
    });

    const candidates: ScatterPropCandidate[] = [
      mkProp(0.0, 0.5),
      mkProp(3.8, 0.5),
      mkProp(4.0 + 0.5 + 0.43, 0.5),
      mkProp(4.0 + 0.5 + 0.46, 0.5),
    ];

    const res = pruneForLaneClearance(candidates, centerline, 0.45);
    assert.equal(res.prunedCount, 3);
    assert.equal(res.kept.length, 1);
    assert.ok(Math.abs(res.minObservedClearanceMarginM - 0.46) < 1e-5);
  });

  it('clamps requested minClearanceM upward to PG05_MIN_CLEARANCE_M (0.45 m) floor', () => {
    const centerline: CorridorCenterlineSample[] = [
      { x: 0, y: 0, z: 0, drivableHalfWidthM: 3.5, zone: 'coastal_highway' },
      { x: 0, y: 0, z: 40, drivableHalfWidthM: 3.5, zone: 'coastal_highway' },
    ];
    const borderline: ScatterPropCandidate = {
      archetypeId: 'taipower_pole_transformer',
      x: 3.5 + 0.48 + 0.25,
      y: 0,
      z: 20,
      yawRad: 0,
      pitchRad: 0,
      rollRad: 0,
      scaleX: 1,
      scaleY: 1,
      scaleZ: 1,
      footprintRadiusM: 0.48,
      isObstacle: true,
    };

    const res = pruneForLaneClearance([borderline], centerline, 0.1);
    assert.equal(res.effectiveMinClearanceM, 0.45);
    assert.equal(res.prunedCount, 1);
    assert.equal(res.kept.length, 0);
  });

  it('retains non-obstacle ground decals on the road while pruning NaN coordinates', () => {
    const centerline: CorridorCenterlineSample[] = [
      { x: 0, y: 0, z: 0, drivableHalfWidthM: 4.0, zone: 'urban_arcade' },
      { x: 0, y: 0, z: 40, drivableHalfWidthM: 4.0, zone: 'urban_arcade' },
    ];
    const decal: ScatterPropCandidate = {
      archetypeId: 'road_marking_stop_ting',
      x: 1.2,
      y: 0.01,
      z: 10,
      yawRad: 0,
      pitchRad: 0,
      rollRad: 0,
      scaleX: 1,
      scaleY: 1,
      scaleZ: 1,
      footprintRadiusM: 0,
      isObstacle: false,
    };
    const nanProp: ScatterPropCandidate = Object.assign({}, decal, {
      x: Number.NaN,
    });

    const res = pruneForLaneClearance([decal, nanProp], centerline);
    assert.equal(res.kept.length, 1);
    assert.equal(res.prunedCount, 1);
  });

  it('prunes inner-corner encroachments across sharp multi-segment bends', () => {
    const bend: CorridorCenterlineSample[] = [
      { x: 0, y: 0, z: 0, drivableHalfWidthM: 4.0, zone: 'mountain_gorge' },
      { x: 0, y: 0, z: 40, drivableHalfWidthM: 4.0, zone: 'mountain_gorge' },
      { x: 40, y: 0, z: 40, drivableHalfWidthM: 4.0, zone: 'mountain_gorge' },
    ];
    const cornerTrap: ScatterPropCandidate = {
      archetypeId: 'foliage_giant_taro_patch',
      x: 6.0,
      y: 0,
      z: 37.0,
      yawRad: 0,
      pitchRad: 0,
      rollRad: 0,
      scaleX: 1,
      scaleY: 1,
      scaleZ: 1,
      footprintRadiusM: 0.85,
      isObstacle: true,
    };

    const res = pruneForLaneClearance([cornerTrap], bend);
    assert.equal(res.prunedCount, 1);
    assert.equal(res.kept.length, 0);
  });

  it('computes accurate scatter summary totals and PG-05 compliance flag', () => {
    const plan = planTaiwaneseStreetscapeScatter(buildMultiZoneCorridor(), { seed: 31415 });
    const summary = computeScatterSummary(plan);

    assert.equal(summary.totalInstances, plan.keptCandidates.length);
    assert.equal(summary.totalMatrixFloats, summary.totalInstances * 16);
    assert.equal(summary.pg05Compliant, true);
    assert.ok(summary.minObservedClearanceMarginM >= PG05_MIN_CLEARANCE_M);
  });

  it('handles empty or single-sample centerlines gracefully without errors', () => {
    const emptyPlan = planTaiwaneseStreetscapeScatter([], { seed: 1 });
    const emptySummary = computeScatterSummary(emptyPlan);
    assert.equal(emptySummary.totalInstances, 0);
    assert.equal(emptySummary.catenarySpanCount, 0);
    assert.equal(emptySummary.pg05Compliant, true);

    const singleMargin = computePointToCenterlineMarginXZ(10, 0, 1.0, [
      { x: 0, y: 0, z: 0, drivableHalfWidthM: 4.0, zone: 'urban_arcade' },
    ]);
    assert.equal(singleMargin, 5.0);
  });

  it('composes exact translation components into indices [12, 13, 14] of TRS matrix', () => {
    const buf = new Float32Array(16);
    composeColumnMajorTrsMatrix(14.5, -2.25, 308.75, 0, 0, 0, 2, 3, 4, buf, 0);
    assert.equal(buf[0], 2);
    assert.equal(buf[5], 3);
    assert.equal(buf[10], 4);
    assert.equal(buf[12], 14.5);
    assert.equal(buf[13], -2.25);
    assert.equal(buf[14], 308.75);
    assert.equal(buf[15], 1);
  });
});
