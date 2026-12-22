import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  MAX_RAIN_RATE_MM_PER_HR,
  TYPHOON_PHASES,
  TYPHOON_PHASE_LABELS_ZH,
  beaufortMinSpeedMs,
  createDeterministicPrng,
  createTyphoonTimelineConfig,
  hashSeed32,
  msToBeaufort,
  sampleTyphoonTimelineSeries,
  sampleTyphoonWeather,
  seededUnitFloat,
} from '../src/courier/m9/typhoonWeatherTimeline.ts';

import {
  CORRIDOR_CONTROL_LABELS_ZH,
  CORRIDOR_HIGHWAYS,
  EAST_TAIWAN_CORRIDOR_EDGES,
  EAST_TAIWAN_CORRIDOR_NODES,
  areNodesConnected,
  evaluateCorridorClosureGraph,
  findDirectEdgeBetween,
  sampleCorridorGraphAtTime,
  verifyTransverseReachability,
} from '../src/courier/m9/corridorClosureGraph.ts';

import {
  planRockfallDetour,
  solvePassableShortestPath,
} from '../src/courier/m9/rockfallDetourPlanner.ts';

import {
  COASTAL_BRIDGE_EXPOSURE_MULTIPLIERS,
  COURIER_VEHICLE_CLASSES,
  HEAVY_COE_RIG_COUNT,
  VEHICLE_AERO_SPECS,
  computePortalShearProfile,
  stepCrosswindFromWeather,
  stepCrosswindImpulse,
} from '../src/courier/m9/crosswindImpulseModel.ts';

import {
  AMBIENT_ROTOR_TEMP_C,
  DRY_ASPHALT_MU,
  MIN_HYDROPLANE_MU,
  computeHydroplaneOnsetKmh,
  computeSteadyWaterFilmDepthMm,
  createInitialWetTractionState,
  stepWetHydroplaneTraction,
} from '../src/courier/m9/wetHydroplaneTraction.ts';

import {
  EMERGENCY_RELIEF_WAVES,
  RELIEF_MISSION_CATEGORIES,
  RELIEF_PUBLIC_HUBS,
  SAFE_PARODY_BRANDS,
  VEHICLE_MAX_ALLOWED_BEAUFORT,
  evaluateReliefEligibility,
  getFleetCatalogSummary,
  getReliefWaveById,
  listReliefWavesByCategory,
  quoteReliefDispatchPay,
} from '../src/courier/m9/emergencyReliefDispatch.ts';

import {
  CAREER_SCHEMA_V2,
  CAREER_SCHEMA_V3,
  HAZARD_LEDGER_LABELS_ZH,
  applySettlementToCareerV3,
  canonicalJsonStringify,
  computeFnv1a32,
  computeFnv1aHex,
  createCareerEnvelopeV2,
  createDefaultCareerProfileV3,
  deserializeCareerSave,
  migrateCareerV2ToV3,
  serializeCareerV2,
  serializeCareerV3,
  settleTyphoonHazardShift,
} from '../src/courier/m9/typhoonHazardLedger.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PKG_ROOT = path.resolve(__dirname, '..');

describe('1. typhoonWeatherTimeline — Seeded Atmospheric Curves & Warning Phases', () => {
  it('transitions deterministically across all 4 typhoon phases in order', () => {
    const seed = 20261222;
    const cfg = createTyphoonTimelineConfig(seed);
    const s0 = sampleTyphoonWeather(seed, cfg.outerRainbandEndSec * 0.4, cfg);
    const s1 = sampleTyphoonWeather(seed, cfg.outerRainbandEndSec + 120, cfg);
    const s2 = sampleTyphoonWeather(seed, cfg.landfallWarningEndSec + 200, cfg);
    const s3 = sampleTyphoonWeather(seed, cfg.peakSquallEndSec + 300, cfg);

    assert.equal(s0.phase, 'outer_rainband');
    assert.equal(s1.phase, 'landfall_warning');
    assert.equal(s2.phase, 'peak_squall');
    assert.equal(s3.phase, 'post_front');
    assert.deepEqual(TYPHOON_PHASES, [
      'outer_rainband',
      'landfall_warning',
      'peak_squall',
      'post_front',
    ]);
  });

  it('activates 海上陸上颱風警報 banner during landfall_warning and peak_squall', () => {
    const seed = 9091;
    const cfg = createTyphoonTimelineConfig(seed);
    const outer = sampleTyphoonWeather(seed, 100, cfg);
    const landfall = sampleTyphoonWeather(seed, cfg.outerRainbandEndSec + 100, cfg);
    const squall = sampleTyphoonWeather(seed, cfg.landfallWarningEndSec + 100, cfg);
    const post = sampleTyphoonWeather(seed, cfg.peakSquallEndSec + 400, cfg);

    assert.equal(outer.seaLandWarningActive, false);
    assert.equal(landfall.seaLandWarningActive, true);
    assert.equal(landfall.phaseLabelZh, '海上陸上颱風警報');
    assert.ok(landfall.warningBannerZh.includes('海上陸上颱風警報'));
    assert.equal(squall.seaLandWarningActive, true);
    assert.ok(squall.warningBannerZh.includes('海上陸上颱風警報'));
    assert.equal(post.seaLandWarningActive, false);
    assert.equal(TYPHOON_PHASE_LABELS_ZH.landfall_warning, '海上陸上颱風警報');
  });

  it('is strictly deterministic for identical seed+time and diverges across seeds', () => {
    const a1 = sampleTyphoonWeather(424242, 1785.5);
    const a2 = sampleTyphoonWeather(424242, 1785.5);
    const b1 = sampleTyphoonWeather(987654, 1785.5);

    assert.deepEqual(a1, a2);
    assert.notDeepEqual(a1, b1);
  });

  it('keeps hashSeed32, seededUnitFloat, and createDeterministicPrng pure and bounded', () => {
    assert.equal(hashSeed32(777, 3), hashSeed32(777, 3));
    const prngA = createDeterministicPrng(12345);
    const prngB = createDeterministicPrng(12345);
    for (let i = 0; i < 32; i += 1) {
      const vA = prngA();
      const vB = prngB();
      assert.equal(vA, vB);
      assert.ok(vA >= 0 && vA < 1);
      const u = seededUnitFloat(12345, i);
      assert.ok(u >= 0 && u < 1);
    }
  });

  it('maps m/s wind speeds accurately across Beaufort scale 0..12', () => {
    assert.equal(msToBeaufort(0), 0);
    assert.equal(msToBeaufort(0.29), 0);
    assert.equal(msToBeaufort(0.3), 1);
    assert.equal(msToBeaufort(5.5), 4);
    assert.equal(msToBeaufort(13.9), 7);
    assert.equal(msToBeaufort(17.19), 7);
    assert.equal(msToBeaufort(17.2), 8);
    assert.equal(msToBeaufort(24.5), 10);
    assert.equal(msToBeaufort(32.69), 11);
    assert.equal(msToBeaufort(32.7), 12);
    assert.equal(msToBeaufort(48.0), 12);

    for (let b = 0; b <= 12; b += 1) {
      const minMs = beaufortMinSpeedMs(b);
      assert.equal(msToBeaufort(minMs + 0.01), b);
    }
  });

  it('reaches lowest barometric pressure and highest wind intensity during peak_squall', () => {
    const seed = 5150;
    const cfg = createTyphoonTimelineConfig(seed);
    const start = sampleTyphoonWeather(seed, 0, cfg);
    const midSquall = sampleTyphoonWeather(
      seed,
      (cfg.landfallWarningEndSec + cfg.peakSquallEndSec) / 2,
      cfg,
    );
    const calmEnd = sampleTyphoonWeather(seed, cfg.calmHorizonSec, cfg);

    assert.ok(midSquall.pressureHpa < start.pressureHpa);
    assert.ok(midSquall.pressureHpa < calmEnd.pressureHpa);
    assert.ok(midSquall.sustainedWindMs > start.sustainedWindMs);
    assert.ok(midSquall.sustainedWindMs > calmEnd.sustainedWindMs);
    assert.ok(midSquall.visibilityM < start.visibilityM);
  });

  it('maintains gustWindMs within [sustainedWindMs, gustEnvelopeMaxMs] across timeline', () => {
    const series = sampleTyphoonTimelineSeries(8888, 4500, 45);
    assert.ok(series.length >= 100);
    for (const snap of series) {
      assert.ok(snap.gustWindMs >= snap.sustainedWindMs);
      assert.ok(snap.gustWindMs <= snap.gustEnvelopeMaxMs + 1e-6);
      assert.ok(snap.gustBeaufort >= snap.sustainedBeaufort);
    }
  });

  it('bounds rainRateMmPerHr within [0, 110] and visibilityM within realistic positive range', () => {
    for (const seed of [1, 77, 2026, 99999]) {
      const series = sampleTyphoonTimelineSeries(seed, 4800, 60);
      for (const snap of series) {
        assert.ok(snap.rainRateMmPerHr >= 0 && snap.rainRateMmPerHr <= MAX_RAIN_RATE_MM_PER_HR);
        assert.ok(snap.visibilityM >= 60 && snap.visibilityM <= 10000);
        assert.ok(snap.pressureHpa >= 935 && snap.pressureHpa <= 1020);
        assert.ok(snap.windDirectionDeg >= 0 && snap.windDirectionDeg < 360);
      }
    }
  });

  it('enforces strict monotone-calm-after-front behavior throughout post_front', () => {
    const seed = 314159;
    const cfg = createTyphoonTimelineConfig(seed);
    let prev = sampleTyphoonWeather(seed, cfg.peakSquallEndSec + 1, cfg);

    for (let t = cfg.peakSquallEndSec + 60; t <= cfg.calmHorizonSec + 600; t += 60) {
      const curr = sampleTyphoonWeather(seed, t, cfg);
      assert.equal(curr.phase, 'post_front');
      assert.ok(curr.sustainedWindMs <= prev.sustainedWindMs + 1e-9);
      assert.ok(curr.gustWindMs <= prev.gustWindMs + 1e-9);
      assert.ok(curr.rainRateMmPerHr <= prev.rainRateMmPerHr + 1e-9);
      assert.ok(curr.pressureHpa >= prev.pressureHpa - 1e-9);
      assert.ok(curr.visibilityM >= prev.visibilityM - 1e-9);
      prev = curr;
    }
  });

  it('handles negative, NaN, and huge elapsedSec inputs cleanly without NaN or -0', () => {
    const neg = sampleTyphoonWeather(101, -500);
    const zero = sampleTyphoonWeather(101, 0);
    const nanSnap = sampleTyphoonWeather(Number.NaN, Number.NaN);
    const far = sampleTyphoonWeather(101, 999999);

    assert.deepEqual(neg, zero);
    assert.equal(nanSnap.elapsedSec, 0);
    assert.ok(Number.isFinite(far.pressureHpa));
    assert.ok(!Object.is(neg.elapsedSec, -0));
  });

  it('matches point samples in sampleTyphoonTimelineSeries', () => {
    const seed = 6543;
    const series = sampleTyphoonTimelineSeries(seed, 600, 150);
    assert.equal(series.length, 5);
    for (const s of series) {
      assert.deepEqual(s, sampleTyphoonWeather(seed, s.elapsedSec));
    }
  });
});

describe('2. corridorClosureGraph — MOTC 預警性封閉, 單線雙向管制 & Reachability Invariant', () => {
  it('exposes authentic East-Taiwan nodes and all 4 highway corridors', () => {
    const nodeNames = EAST_TAIWAN_CORRIDOR_NODES.map((n) => n.nameZh);
    for (const expected of ['花蓮港', '豐濱', '長濱', '成功漁港', '光復', '玉里鎮公有市場', '池上']) {
      assert.ok(nodeNames.includes(expected), `Missing hub ${expected}`);
    }
    assert.deepEqual(CORRIDOR_HIGHWAYS, [
      '台11線',
      '台11甲線光豐公路',
      '台30線玉長公路',
      '台9線',
    ]);
    assert.equal(EAST_TAIWAN_CORRIDOR_EDGES.length, 13);
  });

  it('keeps all corridors open at low outer-rainband intensity', () => {
    const graph = sampleCorridorGraphAtTime(2026, 0);
    assert.equal(graph.closedEdgeIds.length, 0);
    assert.equal(graph.openEdgeIds.length, EAST_TAIWAN_CORRIDOR_EDGES.length);
    assert.equal(graph.transverseReachabilityGuaranteed, true);
  });

  it('transitions rockfall and coastal wave edges into 單線雙向管制 under moderate gale/rain', () => {
    const baseWeather = sampleTyphoonWeather(2026, 750);
    const modWeather = {
      ...baseWeather,
      rainRateMmPerHr: 46,
      sustainedWindMs: 15.2,
      gustWindMs: 18.0,
      sustainedBeaufort: 7,
      gustBeaufort: 8,
    };
    const graph = evaluateCorridorClosureGraph(modWeather);
    const t11a = graph.edgeMap.t11a_guangfu_fengbin;
    assert.equal(t11a.status, 'single_lane_alternating');
    assert.equal(t11a.statusLabelZh, '單線雙向管制');
    assert.equal(t11a.passable, true);
    assert.notEqual(t11a.alternatingGate, null);
    assert.ok(graph.alternatingGates.length >= 2);
  });

  it('cycles AlternatingControlGate signal phases and wait times deterministically', () => {
    const baseWeather = sampleTyphoonWeather(12, 100);
    const g0 = evaluateCorridorClosureGraph(
      { ...baseWeather, elapsedSec: 10 },
      { t11a_guangfu_fengbin: 'single_lane_alternating' },
    );
    const gMid = evaluateCorridorClosureGraph(
      { ...baseWeather, elapsedSec: 78 },
      { t11a_guangfu_fengbin: 'single_lane_alternating' },
    );
    const gRev = evaluateCorridorClosureGraph(
      { ...baseWeather, elapsedSec: 110 },
      { t11a_guangfu_fengbin: 'single_lane_alternating' },
    );

    const gate0 = g0.edgeMap.t11a_guangfu_fengbin.alternatingGate;
    const gateMid = gMid.edgeMap.t11a_guangfu_fengbin.alternatingGate;
    const gateRev = gRev.edgeMap.t11a_guangfu_fengbin.alternatingGate;

    assert.ok(gate0 && gateMid && gateRev);
    assert.equal(gate0.signalPhase, 'forward_green');
    assert.equal(gate0.estimatedWaitSec, 0);
    assert.equal(gateMid.signalPhase, 'clearance_all_red');
    assert.ok(gateMid.estimatedWaitSec > 0);
    assert.equal(gateRev.signalPhase, 'reverse_green');
    assert.ok(gateRev.estimatedWaitSec > 0);
  });

  it('triggers MOTC 預警性封閉 and hazard_blocked on 台11甲線 and 台11線 during peak squall', () => {
    const cfg = createTyphoonTimelineConfig(777);
    const peakWeather = sampleTyphoonWeather(
      777,
      (cfg.landfallWarningEndSec + cfg.peakSquallEndSec) / 2,
      cfg,
    );
    const graph = evaluateCorridorClosureGraph(peakWeather);

    assert.equal(graph.edgeMap.t11a_guangfu_fengbin.passable, false);
    assert.equal(graph.edgeMap.t11_yanliao_jiqi.passable, false);
    assert.ok(graph.closedEdgeIds.includes('t11a_guangfu_fengbin'));
    assert.ok(graph.closedEdgeIds.includes('t11_yanliao_jiqi'));
  });

  it('reopens corridors deterministically after post-front calming', () => {
    const cfg = createTyphoonTimelineConfig(777);
    const calmGraph = sampleCorridorGraphAtTime(777, cfg.calmHorizonSec + 300);
    assert.equal(calmGraph.closedEdgeIds.length, 0);
    assert.equal(calmGraph.edgeMap.t11a_guangfu_fengbin.passable, true);
  });

  it('guarantees structural transverse reachability when 台11甲線光豐公路 closes', () => {
    const graph = sampleCorridorGraphAtTime(2026, 400, {
      t11a_guangfu_fengbin: 'precautionary_closed',
    });
    assert.equal(graph.edgeMap.t11a_guangfu_fengbin.status, 'precautionary_closed');
    assert.equal(graph.transverseReachabilityGuaranteed, true);
    assert.equal(verifyTransverseReachability(graph.edges), true);
    assert.equal(areNodesConnected(graph.edges, 'guangfu_t9', 'chenggong_port'), true);
  });

  it('guarantees structural transverse reachability when all northern/central 台11線 wave zones close', () => {
    const graph = sampleCorridorGraphAtTime(2026, 1200, {
      t11_hualien_yanliao: 'hazard_blocked',
      t11_yanliao_jiqi: 'hazard_blocked',
      t11_jiqi_fengbin: 'precautionary_closed',
      t11_fengbin_shitiping: 'precautionary_closed',
      t11_shitiping_changbin: 'precautionary_closed',
      t11a_guangfu_fengbin: 'hazard_blocked',
    });

    assert.equal(graph.transverseReachabilityGuaranteed, true);
    assert.equal(graph.edgeMap.t30_yuli_changbin.passable, true);
    assert.equal(areNodesConnected(graph.edges, 'hualien_port', 'chenggong_port'), true);
    assert.equal(areNodesConnected(graph.edges, 'yuli_market', 'changbin_t11'), true);
  });

  it('preserves transverse reachability across every 60s tick of a full seeded typhoon', () => {
    for (let t = 0; t <= 4500; t += 60) {
      const graph = sampleCorridorGraphAtTime(202609, t);
      assert.equal(
        graph.transverseReachabilityGuaranteed,
        true,
        `Reachability broken at t=${t}`,
      );
    }
  });

  it('prevents simultaneous lockout of both transverse corridors via MOTC single-lane interlock', () => {
    const graph = sampleCorridorGraphAtTime(55, 1800, {
      t11a_guangfu_fengbin: 'hazard_blocked',
      t30_yuli_changbin: 'precautionary_closed',
      t9_guangfu_ruisui: 'precautionary_closed',
      t11_changbin_chenggong: 'precautionary_closed',
    });

    assert.equal(graph.edgeMap.t30_yuli_changbin.status, 'single_lane_alternating');
    assert.equal(graph.edgeMap.t9_guangfu_ruisui.status, 'single_lane_alternating');
    assert.equal(graph.edgeMap.t11_changbin_chenggong.status, 'single_lane_alternating');
    assert.equal(graph.transverseReachabilityGuaranteed, true);
  });

  it('sets passable=false, speed=0, and Infinity traversal time on closed edges', () => {
    const graph = sampleCorridorGraphAtTime(99, 500, {
      t11a_guangfu_fengbin: 'precautionary_closed',
    });
    const closed = graph.edgeMap.t11a_guangfu_fengbin;
    assert.equal(closed.passable, false);
    assert.equal(closed.effectiveSpeedKmh, 0);
    assert.equal(closed.traversalTimeSec, Number.POSITIVE_INFINITY);
    assert.equal(closed.alternatingGate, null);
  });

  it('identifies isolated coastal pocket nodes accurately with areNodesConnected', () => {
    const graph = sampleCorridorGraphAtTime(99, 500, {
      t11_yanliao_jiqi: 'hazard_blocked',
      t11_jiqi_fengbin: 'hazard_blocked',
    });
    assert.equal(areNodesConnected(graph.edges, 'jiqi_t11', 'yuli_market'), false);
    assert.equal(areNodesConnected(graph.edges, 'jiqi_t11', 'jiqi_t11'), true);
    assert.equal(areNodesConnected(graph.edges, 'hualien_port', 'chenggong_port'), true);
  });

  it('resolves bidirectional edges via findDirectEdgeBetween and returns null for non-neighbors', () => {
    const graph = sampleCorridorGraphAtTime(1, 0);
    const fwd = findDirectEdgeBetween(graph, 'yuli_market', 'changbin_t11');
    const rev = findDirectEdgeBetween(graph, 'changbin_t11', 'yuli_market');
    const none = findDirectEdgeBetween(graph, 'hualien_port', 'chishang_t9');

    assert.ok(fwd !== null && rev !== null);
    assert.equal(fwd.spec.id, 't30_yuli_changbin');
    assert.equal(rev.spec.id, 't30_yuli_changbin');
    assert.equal(none, null);
  });

  it('formats Traditional Chinese MOTC status banners accurately', () => {
    const graph = sampleCorridorGraphAtTime(1, 25, {
      t11a_guangfu_fengbin: 'precautionary_closed',
      t30_yuli_changbin: 'single_lane_alternating',
    });
    assert.ok(graph.edgeMap.t11a_guangfu_fengbin.motcBannerZh.includes('預警性封閉'));
    assert.ok(graph.edgeMap.t30_yuli_changbin.motcBannerZh.includes('單線雙向管制'));
    assert.equal(CORRIDOR_CONTROL_LABELS_ZH.precautionary_closed, '預警性封閉');
  });
});

describe('3. rockfallDetourPlanner — Live PDA Mid-Shift Reroute & Hold-Safe Turnaround', () => {
  it('maintains nominal route with zero detour delta when active corridor is open', () => {
    const graph = sampleCorridorGraphAtTime(10, 0);
    const plan = planRockfallDetour(
      {
        routeId: 'R-OPEN-01',
        waypoints: ['guangfu_t9', 'fengbin_t11'],
        currentWaypointIndex: 0,
        originalEtaSec: 1700,
        originalSlaDeadlineSec: 2400,
        currentElapsedSec: 100,
      },
      graph,
    );

    assert.equal(plan.status, 'on_route');
    assert.equal(plan.detourDistanceDeltaKm, 0);
    assert.equal(plan.slaGraceWindowSec, 0);
    assert.deepEqual(plan.splicedWaypoints, ['guangfu_t9', 'fengbin_t11']);
    assert.equal(plan.isDestinationReachable, true);
  });

  it('adds alternating-gate wait time and +240s SLA grace when on_route encounters 單線雙向管制', () => {
    const openGraph = sampleCorridorGraphAtTime(10, 50);
    const altGraph = sampleCorridorGraphAtTime(10, 50, {
      t11a_guangfu_fengbin: 'single_lane_alternating',
    });

    const openPlan = planRockfallDetour(
      {
        routeId: 'R-ALT-01',
        waypoints: ['guangfu_t9', 'fengbin_t11'],
        currentWaypointIndex: 0,
        originalEtaSec: 1700,
        originalSlaDeadlineSec: 2400,
        currentElapsedSec: 50,
      },
      openGraph,
    );
    const altPlan = planRockfallDetour(
      {
        routeId: 'R-ALT-01',
        waypoints: ['guangfu_t9', 'fengbin_t11'],
        currentWaypointIndex: 0,
        originalEtaSec: 1700,
        originalSlaDeadlineSec: 2400,
        currentElapsedSec: 50,
      },
      altGraph,
    );

    assert.equal(altPlan.status, 'on_route');
    assert.equal(altPlan.slaGraceWindowSec, 240);
    assert.ok(altPlan.revisedEtaSec > openPlan.revisedEtaSec);
    assert.ok(altPlan.pdaPromptZh.includes('單線雙向管制'));
  });

  it('reroutes 光復 -> 豐濱 via 台9線 + 台30線玉長公路 when 台11甲線 closes for rockfall', () => {
    const graph = sampleCorridorGraphAtTime(10, 600, {
      t11a_guangfu_fengbin: 'precautionary_closed',
    });

    const plan = planRockfallDetour(
      {
        routeId: 'R-DETOUR-T30',
        waypoints: ['guangfu_t9', 'fengbin_t11'],
        currentWaypointIndex: 0,
        originalEtaSec: 2300,
        originalSlaDeadlineSec: 3000,
        currentElapsedSec: 600,
      },
      graph,
    );

    assert.equal(plan.status, 'rerouted');
    assert.deepEqual(plan.blockedEdgeIdsAhead, ['t11a_guangfu_fengbin']);
    assert.equal(plan.primaryDetourHighway, '台30線玉長公路');
    assert.equal(plan.pdaPromptZh, '前方落石道路封閉 請改道台30線');
    assert.ok(plan.splicedWaypoints.includes('yuli_market'));
    assert.ok(plan.splicedWaypoints.includes('changbin_t11'));
    assert.ok(plan.detourDistanceDeltaKm > 50);
    assert.ok(plan.slaGraceWindowSec > 600);
    assert.equal(plan.revisedSlaDeadlineSec, 3000 + plan.slaGraceWindowSec);
  });

  it('reroutes coastal 花蓮港 -> 成功漁港 onto 台9線 + 台30線 when 台11線 overtops', () => {
    const graph = sampleCorridorGraphAtTime(22, 900, {
      t11_yanliao_jiqi: 'hazard_blocked',
      t11_jiqi_fengbin: 'precautionary_closed',
      t11a_guangfu_fengbin: 'precautionary_closed',
    });

    const plan = planRockfallDetour(
      {
        routeId: 'R-COAST-EVAC',
        waypoints: [
          'hualien_port',
          'yanliao_t11',
          'jiqi_t11',
          'fengbin_t11',
          'shitiping_t11',
          'changbin_t11',
          'chenggong_port',
        ],
        currentWaypointIndex: 0,
        originalEtaSec: 7200,
        originalSlaDeadlineSec: 8400,
        currentElapsedSec: 900,
      },
      graph,
    );

    assert.equal(plan.status, 'rerouted');
    assert.ok(plan.traversedEdgeIds.includes('t30_yuli_changbin'));
    assert.ok(plan.pdaPromptZh.includes('請改道台30線'));
    assert.equal(plan.isDestinationReachable, true);
  });

  it('scales SLA grace window and detourDistanceDeltaKm cleanly with extra mileage', () => {
    const graph = sampleCorridorGraphAtTime(10, 400, {
      t11a_guangfu_fengbin: 'hazard_blocked',
    });
    const plan = planRockfallDetour(
      {
        routeId: 'R-DELTA',
        waypoints: ['guangfu_t9', 'fengbin_t11'],
        currentWaypointIndex: 0,
        originalEtaSec: 2000,
        originalSlaDeadlineSec: 2600,
        currentElapsedSec: 400,
      },
      graph,
    );

    assert.equal(
      Number((plan.revisedRemainingKm - plan.baselineRemainingKm).toFixed(2)),
      plan.detourDistanceDeltaKm,
    );
    assert.ok(plan.revisedEtaSec > 400);
    assert.ok(plan.slaGraceWindowSec >= 600);
  });

  it('preserves completed prefix waypoints when splicing a mid-shift detour', () => {
    const graph = sampleCorridorGraphAtTime(10, 720, {
      t11a_guangfu_fengbin: 'precautionary_closed',
    });
    const plan = planRockfallDetour(
      {
        routeId: 'R-MIDSHIFT',
        waypoints: ['hualien_port', 'shoufeng_t9', 'guangfu_t9', 'fengbin_t11'],
        currentWaypointIndex: 2,
        originalEtaSec: 4000,
        originalSlaDeadlineSec: 4800,
        currentElapsedSec: 720,
      },
      graph,
    );

    assert.equal(plan.status, 'rerouted');
    assert.equal(plan.splicedWaypoints[0], 'hualien_port');
    assert.equal(plan.splicedWaypoints[1], 'shoufeng_t9');
    assert.equal(plan.splicedWaypoints[2], 'guangfu_t9');
    assert.equal(plan.splicedWaypoints[plan.splicedWaypoints.length - 1], 'fengbin_t11');
  });

  it('flags turnaroundNodeId when driver must reverse from coastal dead-end at 鹽寮', () => {
    const graph = sampleCorridorGraphAtTime(10, 1100, {
      t11_yanliao_jiqi: 'hazard_blocked',
    });
    const plan = planRockfallDetour(
      {
        routeId: 'R-TURNAROUND',
        waypoints: ['hualien_port', 'yanliao_t11', 'jiqi_t11', 'fengbin_t11'],
        currentWaypointIndex: 1,
        originalEtaSec: 3800,
        originalSlaDeadlineSec: 4500,
        currentElapsedSec: 1100,
      },
      graph,
    );

    assert.equal(plan.status, 'rerouted');
    assert.equal(plan.turnaroundNodeId, 'yanliao_t11');
    assert.equal(plan.splicedWaypoints[1], 'yanliao_t11');
    assert.equal(plan.splicedWaypoints[2], 'hualien_port');
    assert.ok(plan.pdaSubPromptZh.includes('折返'));
  });

  it('returns hold_at_turnaround with 請於鄰近迴轉點折返待命 when pocketed between dual closures', () => {
    const graph = sampleCorridorGraphAtTime(10, 1900, {
      t11_yanliao_jiqi: 'hazard_blocked',
      t11_jiqi_fengbin: 'hazard_blocked',
    });
    const plan = planRockfallDetour(
      {
        routeId: 'R-POCKET-HOLD',
        waypoints: ['yanliao_t11', 'jiqi_t11', 'fengbin_t11', 'changbin_t11'],
        currentWaypointIndex: 1,
        originalEtaSec: 4200,
        originalSlaDeadlineSec: 5000,
        currentElapsedSec: 1900,
      },
      graph,
    );

    assert.equal(plan.status, 'hold_at_turnaround');
    assert.equal(plan.isDestinationReachable, false);
    assert.equal(plan.isHoldSafe, true);
    assert.equal(plan.holdingBayNodeId, 'jiqi_t11');
    assert.ok(plan.pdaPromptZh.includes('請於鄰近迴轉點折返待命'));
    assert.equal(plan.slaGraceWindowSec, 1800);
  });

  it('assigns valid holding bay and finite metrics on hold_at_turnaround at豐濱 triple closure', () => {
    const graph = sampleCorridorGraphAtTime(10, 2100, {
      t11_jiqi_fengbin: 'precautionary_closed',
      t11_fengbin_shitiping: 'precautionary_closed',
      t11a_guangfu_fengbin: 'hazard_blocked',
    });
    const plan = planRockfallDetour(
      {
        routeId: 'R-FENGBIN-HOLD',
        waypoints: ['fengbin_t11', 'guangfu_t9'],
        currentWaypointIndex: 0,
        originalEtaSec: 2500,
        originalSlaDeadlineSec: 3200,
        currentElapsedSec: 2100,
      },
      graph,
    );

    assert.equal(plan.status, 'hold_at_turnaround');
    assert.equal(plan.holdingBayNodeId, 'fengbin_t11');
    assert.ok(Number.isFinite(plan.revisedEtaSec));
    assert.equal(plan.isHoldSafe, true);
  });

  it('stitches non-adjacent endpoint pairs cleanly on open or partially closed graphs', () => {
    const graph = sampleCorridorGraphAtTime(77, 1500, {
      t11a_guangfu_fengbin: 'precautionary_closed',
    });
    const plan = planRockfallDetour(
      {
        routeId: 'R-ENDPOINT-ONLY',
        waypoints: ['hualien_port', 'chenggong_port'],
        currentWaypointIndex: 0,
        originalEtaSec: 6800,
        originalSlaDeadlineSec: 7500,
        currentElapsedSec: 1500,
      },
      graph,
    );

    assert.equal(plan.isDestinationReachable, true);
    assert.equal(plan.splicedWaypoints[0], 'hualien_port');
    assert.equal(plan.splicedWaypoints[plan.splicedWaypoints.length - 1], 'chenggong_port');
    assert.ok(plan.splicedWaypoints.length >= 5);
  });

  it('is 100% deterministic across repeated solver invocations', () => {
    const graph = sampleCorridorGraphAtTime(404, 1850);
    const req = {
      routeId: 'R-DET-CHECK',
      waypoints: ['guangfu_t9', 'fengbin_t11'],
      currentWaypointIndex: 0,
      originalEtaSec: 3000,
      originalSlaDeadlineSec: 3600,
      currentElapsedSec: 1850,
    };
    const r1 = planRockfallDetour(req, graph);
    const r2 = planRockfallDetour(req, graph);
    assert.deepEqual(r1, r2);
  });

  it('never produces an impossible route across all 144 origin-destination pairs at peak squall', () => {
    const cfg = createTyphoonTimelineConfig(2026);
    const peakGraph = sampleCorridorGraphAtTime(2026, cfg.landfallWarningEndSec + 300);

    for (const origin of EAST_TAIWAN_CORRIDOR_NODES) {
      for (const dest of EAST_TAIWAN_CORRIDOR_NODES) {
        const plan = planRockfallDetour(
          {
            routeId: `${origin.id}->${dest.id}`,
            waypoints: [origin.id, dest.id],
            currentWaypointIndex: 0,
            originalEtaSec: 5000,
            originalSlaDeadlineSec: 6000,
            currentElapsedSec: 2000,
          },
          peakGraph,
        );
        assert.equal(plan.isHoldSafe, true);
        assert.ok(plan.splicedWaypoints.length >= 1);
        assert.ok(Number.isFinite(plan.revisedEtaSec));
        if (plan.isDestinationReachable) {
          const sp = solvePassableShortestPath(peakGraph, origin.id, dest.id);
          assert.equal(sp.reachable, true);
        } else {
          assert.equal(plan.status, 'hold_at_turnaround');
          assert.notEqual(plan.holdingBayNodeId, null);
        }
      }
    }
  });
});

describe('4. crosswindImpulseModel — Aerodynamic Force/Yaw Ordering, Bridges & 玉長東口 Shear', () => {
  it('orders lateral aerodynamic force strictly T2B > T2A > T1 > T0 > 0', () => {
    const outputs = COURIER_VEHICLE_CLASSES.map((vc) =>
      stepCrosswindImpulse({
        vehicleClass: vc,
        cargoFillRatio: 0.5,
        vehicleSpeedKmh: 60,
        vehicleHeadingDeg: 0,
        sustainedWindMs: 22,
        gustWindMs: 29,
        windDirectionDeg: 90,
        dtSec: 0.05,
      }),
    );

    const [t0, t1, t2a, t2b] = outputs;
    assert.ok(t0 && t1 && t2a && t2b);
    assert.ok(t2b.lateralForceN > t2a.lateralForceN);
    assert.ok(t2a.lateralForceN > t1.lateralForceN);
    assert.ok(t1.lateralForceN > t0.lateralForceN);
    assert.ok(t0.lateralForceN > 0);
  });

  it('orders yaw torque and roll moment strictly T2B > T2A > T1 > T0 > 0', () => {
    const outputs = COURIER_VEHICLE_CLASSES.map((vc) =>
      stepCrosswindImpulse({
        vehicleClass: vc,
        cargoFillRatio: 0.6,
        vehicleSpeedKmh: 55,
        vehicleHeadingDeg: 15,
        sustainedWindMs: 20,
        gustWindMs: 26,
        windDirectionDeg: 105,
        dtSec: 0.05,
      }),
    );

    const [t0, t1, t2a, t2b] = outputs;
    assert.ok(t0 && t1 && t2a && t2b);
    assert.ok(t2b.yawTorqueNm > t2a.yawTorqueNm);
    assert.ok(t2a.yawTorqueNm > t1.yawTorqueNm);
    assert.ok(t1.yawTorqueNm > t0.yawTorqueNm);
    assert.ok(t0.yawTorqueNm > 0);

    assert.ok(t2b.rollMomentNm > t2a.rollMomentNm);
    assert.ok(t2a.rollMomentNm > t1.rollMomentNm);
    assert.ok(t1.rollMomentNm > t0.rollMomentNm);
    assert.ok(t0.rollMomentNm > 0);
  });

  it('returns exact +0 across all force, torque, and impulse fields when wind is zero', () => {
    for (const vc of COURIER_VEHICLE_CLASSES) {
      const res = stepCrosswindImpulse({
        vehicleClass: vc,
        cargoFillRatio: 0.8,
        vehicleSpeedKmh: 75,
        vehicleHeadingDeg: 35,
        sustainedWindMs: 0,
        gustWindMs: 0,
        windDirectionDeg: 125,
        dtSec: 0.1,
        bridgeZone: 'chenggong_coastal_bridge',
        portalZone: 'yuchang_tunnel_east_portal',
        distancePastPortalM: 18,
      });

      assert.ok(Object.is(res.lateralForceN, 0));
      assert.ok(Object.is(res.yawTorqueNm, 0));
      assert.ok(Object.is(res.rollMomentNm, 0));
      assert.ok(Object.is(res.lateralImpulseNs, 0));
      assert.ok(Object.is(res.yawImpulseNms, 0));
      assert.ok(Object.is(res.lateralAccelMs2, 0));
      assert.equal(res.portalShearSpikeActive, false);
    }
  });

  it('yields zero lateral crosswind impulse under pure headwind or pure tailwind', () => {
    const head = stepCrosswindImpulse({
      vehicleClass: 'T2B',
      cargoFillRatio: 0.5,
      vehicleSpeedKmh: 60,
      vehicleHeadingDeg: 90,
      sustainedWindMs: 25,
      gustWindMs: 32,
      windDirectionDeg: 90,
      dtSec: 0.05,
    });
    const tail = stepCrosswindImpulse({
      vehicleClass: 'T2B',
      cargoFillRatio: 0.5,
      vehicleSpeedKmh: 60,
      vehicleHeadingDeg: 90,
      sustainedWindMs: 25,
      gustWindMs: 32,
      windDirectionDeg: 270,
      dtSec: 0.05,
    });

    assert.equal(head.lateralForceN, 0);
    assert.equal(head.yawTorqueNm, 0);
    assert.equal(tail.lateralForceN, 0);
    assert.equal(tail.yawTorqueNm, 0);
  });

  it('produces equal-magnitude opposite-sign lateral force and yaw torque for +/-90 deg wind', () => {
    const right = stepCrosswindImpulse({
      vehicleClass: 'T2A',
      cargoFillRatio: 0.4,
      vehicleSpeedKmh: 60,
      vehicleHeadingDeg: 0,
      sustainedWindMs: 18,
      gustWindMs: 24,
      windDirectionDeg: 90,
      dtSec: 0.05,
    });
    const left = stepCrosswindImpulse({
      vehicleClass: 'T2A',
      cargoFillRatio: 0.4,
      vehicleSpeedKmh: 60,
      vehicleHeadingDeg: 0,
      sustainedWindMs: 18,
      gustWindMs: 24,
      windDirectionDeg: -90,
      dtSec: 0.05,
    });

    assert.equal(right.lateralForceN, -left.lateralForceN);
    assert.equal(right.yawTorqueNm, -left.yawTorqueNm);
    assert.ok(right.lateralForceN > 0);
  });

  it('scales mass, effective CG height, force, yaw torque, and ballasted accel with cargoFillRatio', () => {
    const empty = stepCrosswindImpulse({
      vehicleClass: 'T2B',
      cargoFillRatio: 0,
      vehicleSpeedKmh: 60,
      vehicleHeadingDeg: 0,
      sustainedWindMs: 22,
      gustWindMs: 28,
      windDirectionDeg: 90,
      dtSec: 0.05,
    });
    const full = stepCrosswindImpulse({
      vehicleClass: 'T2B',
      cargoFillRatio: 1,
      vehicleSpeedKmh: 60,
      vehicleHeadingDeg: 0,
      sustainedWindMs: 22,
      gustWindMs: 28,
      windDirectionDeg: 90,
      dtSec: 0.05,
    });

    assert.ok(full.totalMassKg > empty.totalMassKg);
    assert.ok(full.effectiveCgHeightM > empty.effectiveCgHeightM);
    assert.ok(full.lateralForceN > empty.lateralForceN);
    assert.ok(full.yawTorqueNm > empty.yawTorqueNm);
    assert.ok(full.rollMomentNm > empty.rollMomentNm);
    assert.ok(empty.lateralAccelMs2 > full.lateralAccelMs2);
  });

  it('amplifies crosswind force on coastal bridges including 成功海濱景觀橋', () => {
    const baseInput = {
      vehicleClass: 'T2A',
      cargoFillRatio: 0.5,
      vehicleSpeedKmh: 58,
      vehicleHeadingDeg: 10,
      sustainedWindMs: 21,
      gustWindMs: 27,
      windDirectionDeg: 100,
      dtSec: 0.05,
    };
    const road = stepCrosswindImpulse({ ...baseInput, bridgeZone: 'none' });
    const hualien = stepCrosswindImpulse({ ...baseInput, bridgeZone: 'hualien_estuary_bridge' });
    const fengbin = stepCrosswindImpulse({ ...baseInput, bridgeZone: 'fengbin_coastal_viaduct' });
    const changbin = stepCrosswindImpulse({ ...baseInput, bridgeZone: 'changbin_wave_causeway' });
    const chenggong = stepCrosswindImpulse({ ...baseInput, bridgeZone: 'chenggong_coastal_bridge' });

    assert.ok(chenggong.lateralForceN > changbin.lateralForceN);
    assert.ok(changbin.lateralForceN > fengbin.lateralForceN);
    assert.ok(fengbin.lateralForceN > hualien.lateralForceN);
    assert.ok(hualien.lateralForceN > road.lateralForceN);
    assert.equal(
      COASTAL_BRIDGE_EXPOSURE_MULTIPLIERS.chenggong_coastal_bridge,
      1.52,
    );
  });

  it('shelters vehicle to zero impulse deep inside 玉長隧道 before portal exit', () => {
    const sheltered = stepCrosswindImpulse({
      vehicleClass: 'T2B',
      cargoFillRatio: 0.5,
      vehicleSpeedKmh: 55,
      vehicleHeadingDeg: 90,
      sustainedWindMs: 26,
      gustWindMs: 34,
      windDirectionDeg: 180,
      dtSec: 0.05,
      portalZone: 'yuchang_tunnel_east_portal',
      distancePastPortalM: -35,
    });

    assert.equal(sheltered.portalExposureFactor, 0);
    assert.equal(sheltered.lateralForceN, 0);
    assert.equal(sheltered.yawTorqueNm, 0);
    assert.equal(sheltered.portalShearSpikeActive, false);
  });

  it('triggers sharp wind-shear spike exiting 玉長隧道東口 compared to steady open slope', () => {
    const base = {
      vehicleClass: 'T2B',
      cargoFillRatio: 0.6,
      vehicleSpeedKmh: 54,
      vehicleHeadingDeg: 95,
      sustainedWindMs: 24,
      gustWindMs: 32,
      windDirectionDeg: 185,
      dtSec: 0.05,
      portalZone: 'yuchang_tunnel_east_portal',
    };
    const exitSpike = stepCrosswindImpulse({ ...base, distancePastPortalM: 22 });
    const steadyOpen = stepCrosswindImpulse({ ...base, distancePastPortalM: 220 });

    assert.equal(exitSpike.portalShearSpikeActive, true);
    assert.equal(steadyOpen.portalShearSpikeActive, false);
    assert.ok(exitSpike.lateralForceN > steadyOpen.lateralForceN * 1.6);
    assert.ok(exitSpike.yawTorqueNm > steadyOpen.yawTorqueNm * 3.0);
  });

  it('models stronger portal shear at Pacific-facing 玉長隧道東口 than inland 玉長隧道西口', () => {
    const east = computePortalShearProfile('yuchang_tunnel_east_portal', 24);
    const west = computePortalShearProfile('yuchang_tunnel_west_portal', 24);

    assert.equal(east.spikeActive, true);
    assert.equal(west.spikeActive, true);
    assert.ok(east.forceExposureFactor > west.forceExposureFactor);
    assert.ok(east.yawAsymmetryBoost > west.yawAsymmetryBoost);
  });

  it('decays portal shear smoothly back to 1.0x beyond 140m past portal', () => {
    const far = computePortalShearProfile('yuchang_tunnel_east_portal', 160);
    assert.equal(far.forceExposureFactor, 1.0);
    assert.equal(far.yawAsymmetryBoost, 1.0);
    assert.equal(far.spikeActive, false);
  });

  it('scales lateralImpulseNs and yawImpulseNms linearly with dtSec', () => {
    const dt1 = stepCrosswindImpulse({
      vehicleClass: 'T1',
      cargoFillRatio: 0.5,
      vehicleSpeedKmh: 50,
      vehicleHeadingDeg: 0,
      sustainedWindMs: 18,
      gustWindMs: 24,
      windDirectionDeg: 90,
      dtSec: 0.02,
    });
    const dt2 = stepCrosswindImpulse({
      vehicleClass: 'T1',
      cargoFillRatio: 0.5,
      vehicleSpeedKmh: 50,
      vehicleHeadingDeg: 0,
      sustainedWindMs: 18,
      gustWindMs: 24,
      windDirectionDeg: 90,
      dtSec: 0.04,
    });

    assert.equal(dt1.lateralForceN, dt2.lateralForceN);
    assert.ok(Math.abs(dt2.lateralImpulseNs - dt1.lateralImpulseNs * 2) < 1e-3);
    assert.ok(Math.abs(dt2.yawImpulseNms - dt1.yawImpulseNms * 2) < 1e-3);
  });

  it('integrates directly with TyphoonWeatherSnapshot via stepCrosswindFromWeather', () => {
    const weather = sampleTyphoonWeather(2026, 1800);
    const out = stepCrosswindFromWeather(weather, {
      vehicleClass: 'T2A',
      cargoFillRatio: 0.75,
      vehicleSpeedKmh: 52,
      vehicleHeadingDeg: 10,
      dtSec: 0.016,
      bridgeZone: 'chenggong_coastal_bridge',
    });

    assert.ok(Number.isFinite(out.lateralForceN));
    assert.ok(Number.isFinite(out.yawTorqueNm));
    assert.notEqual(out.lateralForceN, 0);
  });

  it('enforces HEAVY_COE_RIG_COUNT === 0 and monotonically ordered sideAreaM2 & baseCgHeightM', () => {
    assert.equal(HEAVY_COE_RIG_COUNT, 0);
    assert.ok(VEHICLE_AERO_SPECS.T2B.sideAreaM2 > VEHICLE_AERO_SPECS.T2A.sideAreaM2);
    assert.ok(VEHICLE_AERO_SPECS.T2A.sideAreaM2 > VEHICLE_AERO_SPECS.T1.sideAreaM2);
    assert.ok(VEHICLE_AERO_SPECS.T1.sideAreaM2 > VEHICLE_AERO_SPECS.T0.sideAreaM2);
    assert.ok(VEHICLE_AERO_SPECS.T2B.baseCgHeightM > VEHICLE_AERO_SPECS.T2A.baseCgHeightM);
    assert.ok(VEHICLE_AERO_SPECS.T2A.baseCgHeightM > VEHICLE_AERO_SPECS.T1.baseCgHeightM);
    assert.ok(VEHICLE_AERO_SPECS.T1.baseCgHeightM > VEHICLE_AERO_SPECS.T0.baseCgHeightM);
  });
});

describe('5. wetHydroplaneTraction — Film Depth, Friction μ Decay, Hydroplaning & Brake Thermal', () => {
  it('preserves DRY_ASPHALT_MU (0.88) and zero drag on dry pavement', () => {
    const out = stepWetHydroplaneTraction({
      state: createInitialWetTractionState(),
      dtSec: 1.0,
      rainRateMmPerHr: 0,
      drainageEfficiency01: 0.8,
      speedKmh: 70,
      tireWear01: 0.2,
    });

    assert.equal(out.effectiveWaterDepthMm, 0);
    assert.equal(out.lateralMu, DRY_ASPHALT_MU);
    assert.equal(out.isHydroplaning, false);
    assert.equal(out.submergedApronDragN, 0);
  });

  it('increases steady water-film depth with rain rate and poor drainage', () => {
    const lightGood = computeSteadyWaterFilmDepthMm(15, 0.9);
    const heavyGood = computeSteadyWaterFilmDepthMm(95, 0.9);
    const heavyPoor = computeSteadyWaterFilmDepthMm(95, 0.2);

    assert.ok(lightGood > 0);
    assert.ok(heavyGood > lightGood);
    assert.ok(heavyPoor > heavyGood);
  });

  it('accumulates water film over time during downpour and drains after rain stops', () => {
    let state = createInitialWetTractionState();
    for (let i = 0; i < 15; i += 1) {
      const step = stepWetHydroplaneTraction({
        state,
        dtSec: 2.0,
        rainRateMmPerHr: 100,
        drainageEfficiency01: 0.45,
        speedKmh: 50,
        tireWear01: 0.3,
      });
      assert.ok(step.nextState.waterFilmDepthMm >= state.waterFilmDepthMm);
      state = step.nextState;
    }
    const peakFilm = state.waterFilmDepthMm;
    assert.ok(peakFilm > 2.5);

    const drainStep = stepWetHydroplaneTraction({
      state,
      dtSec: 10.0,
      rainRateMmPerHr: 0,
      drainageEfficiency01: 0.8,
      speedKmh: 50,
      tireWear01: 0.3,
    });
    assert.ok(drainStep.nextState.waterFilmDepthMm < peakFilm);
  });

  it('decays lateral friction μ monotonically as speed increases on wet film', () => {
    const wetState = createInitialWetTractionState({ waterFilmDepthMm: 3.2 });
    const slow = stepWetHydroplaneTraction({
      state: wetState,
      dtSec: 0.1,
      rainRateMmPerHr: 85,
      drainageEfficiency01: 0.4,
      speedKmh: 25,
      tireWear01: 0.4,
    });
    const med = stepWetHydroplaneTraction({
      state: wetState,
      dtSec: 0.1,
      rainRateMmPerHr: 85,
      drainageEfficiency01: 0.4,
      speedKmh: 65,
      tireWear01: 0.4,
    });
    const fast = stepWetHydroplaneTraction({
      state: wetState,
      dtSec: 0.1,
      rainRateMmPerHr: 85,
      drainageEfficiency01: 0.4,
      speedKmh: 105,
      tireWear01: 0.4,
    });

    assert.ok(slow.lateralMu > med.lateralMu);
    assert.ok(med.lateralMu > fast.lateralMu);
    assert.ok(fast.lateralMu >= MIN_HYDROPLANE_MU);
  });

  it('reduces hydroplaning onset speed and wet lateral μ when tires are worn', () => {
    const wetState = createInitialWetTractionState({ waterFilmDepthMm: 3.4 });
    const fresh = stepWetHydroplaneTraction({
      state: wetState,
      dtSec: 0.1,
      rainRateMmPerHr: 80,
      drainageEfficiency01: 0.4,
      speedKmh: 78,
      tireWear01: 0.05,
    });
    const worn = stepWetHydroplaneTraction({
      state: wetState,
      dtSec: 0.1,
      rainRateMmPerHr: 80,
      drainageEfficiency01: 0.4,
      speedKmh: 78,
      tireWear01: 0.92,
    });

    assert.ok(worn.hydroplaneOnsetKmh < fresh.hydroplaneOnsetKmh);
    assert.ok(worn.lateralMu < fresh.lateralMu);
  });

  it('triggers dynamic hydroplaning above hydroplaneOnsetKmh on standing water', () => {
    const wetState = createInitialWetTractionState({ waterFilmDepthMm: 4.2 });
    const out = stepWetHydroplaneTraction({
      state: wetState,
      dtSec: 0.1,
      rainRateMmPerHr: 105,
      drainageEfficiency01: 0.25,
      speedKmh: 98,
      tireWear01: 0.85,
      tirePressureKpa: 220,
    });

    assert.ok(98 >= out.hydroplaneOnsetKmh);
    assert.equal(out.isHydroplaning, true);
    assert.ok(out.lateralMu <= 0.22);
    assert.ok(out.lateralMu >= MIN_HYDROPLANE_MU);
  });

  it('increases Horne hydroplaneOnsetKmh with higher commercial tire inflation pressure', () => {
    const lowP = computeHydroplaneOnsetKmh({
      effectiveWaterDepthMm: 3.0,
      tireWear01: 0.3,
      tirePressureKpa: 220,
    });
    const highP = computeHydroplaneOnsetKmh({
      effectiveWaterDepthMm: 3.0,
      tireWear01: 0.3,
      tirePressureKpa: 520,
    });
    assert.ok(highP > lowP);
  });

  it('generates submerged-apron hydrodynamic drag and engine wading torque on flooded harbor aprons', () => {
    const flooded = stepWetHydroplaneTraction({
      state: createInitialWetTractionState(),
      dtSec: 0.5,
      rainRateMmPerHr: 60,
      drainageEfficiency01: 0.3,
      speedKmh: 36,
      tireWear01: 0.25,
      submergedApronDepthMm: 45,
      vehicleMassKg: 3350,
    });

    assert.equal(flooded.effectiveWaterDepthMm, 45);
    assert.ok(flooded.submergedApronDragN > 400);
    assert.ok(flooded.engineWadingDragTorqueNm > 0);
  });

  it('accelerates hot downhill brake rotor cooldown under heavy rain and apron splash vs dry air', () => {
    const hotRotor = createInitialWetTractionState({ brakeRotorTempC: 460 });
    const dryCool = stepWetHydroplaneTraction({
      state: hotRotor,
      dtSec: 4.0,
      rainRateMmPerHr: 0,
      drainageEfficiency01: 0.8,
      speedKmh: 55,
      tireWear01: 0.2,
      brakePedal01: 0,
      downhillGradePct: 0,
    });
    const wetCool = stepWetHydroplaneTraction({
      state: hotRotor,
      dtSec: 4.0,
      rainRateMmPerHr: 95,
      drainageEfficiency01: 0.4,
      speedKmh: 55,
      tireWear01: 0.2,
      submergedApronDepthMm: 20,
      brakePedal01: 0,
      downhillGradePct: 0,
    });

    assert.ok(wetCool.brakeCoolingRateCPerSec > dryCool.brakeCoolingRateCPerSec);
    assert.ok(wetCool.nextState.brakeRotorTempC < dryCool.nextState.brakeRotorTempC);
  });

  it('models wet-rotor bite loss on soaked cold brakes and thermal fade on overheated downhill brakes', () => {
    const soakedCold = stepWetHydroplaneTraction({
      state: createInitialWetTractionState({
        brakeRotorTempC: AMBIENT_ROTOR_TEMP_C,
        rotorWetness01: 0.9,
      }),
      dtSec: 0.5,
      rainRateMmPerHr: 90,
      drainageEfficiency01: 0.3,
      speedKmh: 40,
      tireWear01: 0.2,
      submergedApronDepthMm: 35,
      brakePedal01: 0.05,
    });

    const overheated = stepWetHydroplaneTraction({
      state: createInitialWetTractionState({
        brakeRotorTempC: 540,
        rotorWetness01: 0,
      }),
      dtSec: 1.0,
      rainRateMmPerHr: 0,
      drainageEfficiency01: 0.8,
      speedKmh: 65,
      tireWear01: 0.2,
      brakePedal01: 0.85,
      downhillGradePct: 9,
    });

    assert.ok(soakedCold.wetBrakeBiteFactor < 0.85);
    assert.equal(soakedCold.thermalBrakeFadeFactor, 1.0);
    assert.ok(overheated.thermalBrakeFadeFactor < 0.75);
    assert.ok(overheated.effectiveBrakeEfficiency01 < 0.75);
  });

  it('clamps out-of-bounds and non-finite traction inputs safely', () => {
    const out = stepWetHydroplaneTraction({
      state: createInitialWetTractionState({ waterFilmDepthMm: -5, brakeRotorTempC: 9999 }),
      dtSec: Number.NaN,
      rainRateMmPerHr: -30,
      drainageEfficiency01: 5,
      speedKmh: -20,
      tireWear01: 9,
    });

    assert.ok(Number.isFinite(out.lateralMu));
    assert.ok(out.lateralMu >= MIN_HYDROPLANE_MU && out.lateralMu <= DRY_ASPHALT_MU);
    assert.equal(out.submergedApronDragN, 0);
  });
});

describe('6. emergencyReliefDispatch — East-Taiwan Waves, Safe-Parody Brands & T0 Lockout', () => {
  it('covers all 3 typhoon relief mission categories across 8 curated waves', () => {
    assert.equal(EMERGENCY_RELIEF_WAVES.length, 8);
    for (const cat of RELIEF_MISSION_CATEGORIES) {
      const waves = listReliefWavesByCategory(cat);
      assert.ok(waves.length >= 2, `Expected >=2 waves for ${cat}`);
    }
  });

  it('connects all 6 required authentic East-Taiwan public hubs across the dispatch catalog', () => {
    const usedHubs = new Set();
    for (const wave of EMERGENCY_RELIEF_WAVES) {
      usedHubs.add(wave.originHubZh);
      usedHubs.add(wave.destinationHubZh);
    }
    for (const hub of ['花蓮港', '成功漁港', '玉里鎮公有市場', '光復', '豐濱', '池上']) {
      assert.ok(RELIEF_PUBLIC_HUBS.includes(hub));
      assert.ok(usedHubs.has(hub), `Hub ${hub} missing from wave catalog`);
    }
  });

  it('uses strictly the 4 safe-parody brands and guarantees heavyCoeRigCount === 0', () => {
    const summary = getFleetCatalogSummary();
    assert.equal(summary.heavyCoeRigCount, 0);
    assert.deepEqual(SAFE_PARODY_BRANDS, [
      '山貓宅急送',
      '竹風快運',
      '台灣海鷗通',
      '東油加油站',
    ]);

    const seenBrands = new Set();
    for (const wave of EMERGENCY_RELIEF_WAVES) {
      assert.ok(SAFE_PARODY_BRANDS.includes(wave.sponsorBrand));
      seenBrands.add(wave.sponsorBrand);
    }
    assert.equal(seenBrands.size, 4);
  });

  it('permits T0 scooter on light dry-ration waves up to and including Beaufort 7', () => {
    for (const b of [0, 3, 5, 7]) {
      const elig = evaluateReliefEligibility('M9-RELIEF-03', 'T0', b);
      assert.equal(elig.eligible, true, `T0 should be eligible at Beaufort ${b}`);
      assert.equal(elig.lockoutCode, 'eligible');
      assert.equal(elig.maxAllowedBeaufort, 7);
    }
  });

  it('strictly locks out T0 scooter above Beaufort 7 (Beaufort 8..12)', () => {
    for (const b of [8, 9, 10, 11, 12]) {
      const elig = evaluateReliefEligibility('M9-RELIEF-03', 'T0', b);
      assert.equal(elig.eligible, false, `T0 must be locked out at Beaufort ${b}`);
      assert.equal(elig.lockoutCode, 't0_scooter_gale_lockout');
      assert.ok(elig.reasonZh.includes('T0'));
    }
    assert.equal(VEHICLE_MAX_ALLOWED_BEAUFORT.T0, 7);
  });

  it('rejects T0 scooter on cold-chain reefer waves even in calm wind', () => {
    const calmReefer = evaluateReliefEligibility('M9-RELIEF-07', 'T0', 3);
    assert.equal(calmReefer.eligible, false);
    assert.equal(calmReefer.lockoutCode, 'vehicle_class_not_permitted_for_cargo');
  });

  it('enforces upper hurricane Beaufort 12 wind ceiling lockouts on box trucks', () => {
    const t1At11 = evaluateReliefEligibility('M9-RELIEF-01', 'T1', 11);
    const t2aAt11 = evaluateReliefEligibility('M9-RELIEF-01', 'T2A', 11);
    const t2aAt12 = evaluateReliefEligibility('M9-RELIEF-01', 'T2A', 12);

    assert.equal(t1At11.eligible, false);
    assert.equal(t1At11.lockoutCode, 'vehicle_wind_ceiling_exceeded');
    assert.equal(t2aAt11.eligible, true);
    assert.equal(t2aAt12.eligible, false);
    assert.equal(t2aAt12.lockoutCode, 'vehicle_wind_ceiling_exceeded');
  });

  it('evaluates eligibility seamlessly from TyphoonWeatherSnapshot or raw m/s wind object', () => {
    const cfg = createTyphoonTimelineConfig(2026);
    const peakSnap = sampleTyphoonWeather(2026, cfg.landfallWarningEndSec + 200, cfg);
    const t0Peak = evaluateReliefEligibility('M9-RELIEF-04', 'T0', peakSnap);
    const t0CalmMs = evaluateReliefEligibility('M9-RELIEF-04', 'T0', { windSpeedMs: 11.5 });
    const unknown = evaluateReliefEligibility('NON-EXISTENT', 'T1', 4);

    assert.equal(t0Peak.eligible, false);
    assert.equal(t0Peak.lockoutCode, 't0_scooter_gale_lockout');
    assert.equal(t0CalmMs.eligible, true);
    assert.equal(unknown.eligible, false);
    assert.equal(unknown.lockoutCode, 'unknown_wave');
  });

  it('quotes integer NT$ relief pay including hazard allowance, detour subsidy, and cold-chain bonus', () => {
    const wave = getReliefWaveById('M9-RELIEF-07');
    assert.notEqual(wave, null);

    const quote = quoteReliefDispatchPay({
      waveId: 'M9-RELIEF-07',
      vehicleClass: 'T2B',
      beaufort: 9,
      detourExtraKm: 34.5,
    });

    assert.equal(quote.eligible, true);
    assert.equal(quote.heavyCoeRigCount, 0);
    assert.ok(Number.isInteger(quote.basePayTwd) && quote.basePayTwd > 0);
    assert.ok(Number.isInteger(quote.typhoonHazardAllowanceTwd) && quote.typhoonHazardAllowanceTwd > 0);
    assert.ok(Number.isInteger(quote.motcDetourSubsidyTwd) && quote.motcDetourSubsidyTwd > 0);
    assert.equal(quote.coldChainBackupBonusTwd, 450);
    assert.equal(
      quote.totalQuotedPayTwd,
      quote.basePayTwd +
        quote.typhoonHazardAllowanceTwd +
        quote.motcDetourSubsidyTwd +
        quote.coldChainBackupBonusTwd,
    );
  });
});

describe('7. typhoonHazardLedger — Double-Entry Settlement, Discrepancy=0 Proof & v2/v3 FNV-1a', () => {
  it('exposes exact required Traditional Chinese double-entry line-item labels', () => {
    assert.equal(HAZARD_LEDGER_LABELS_ZH.hazardAllowance, '颱風天災出勤津貼');
    assert.equal(HAZARD_LEDGER_LABELS_ZH.motcDetourSubsidy, 'MOTC 改道里程補貼');
    assert.equal(HAZARD_LEDGER_LABELS_ZH.cargoDamageDeduction, '強風／豪雨貨損扣款');
    assert.equal(HAZARD_LEDGER_LABELS_ZH.forceMajeureSlaWaiver, '不可抗力 SLA 豁免');
  });

  it('settles typhoon shift with MOTC detour subsidy and force-majeure SLA waiver at discrepancy === 0', () => {
    const receipt = settleTyphoonHazardShift({
      shiftId: 'SHIFT-M9-001',
      baseFreightTwd: 2400,
      typhoonHazardAllowanceTwd: 1150,
      detourDistanceKm: 42.3,
      motcPerKmRateTwd: 28,
      cargoValueTwd: 18000,
      windRainDamageRatio01: 0.05,
      rawLateMinutes: 26,
      latePenaltyPerMinTwd: 30,
      forceMajeureActive: true,
    });

    assert.equal(receipt.discrepancy, 0);
    assert.equal(receipt.totalDebitsTwd, receipt.totalCreditsTwd);
    assert.equal(receipt.rawSlaPenaltyTwd, 780);
    assert.equal(receipt.forceMajeureSlaWaiverTwd, 780);
    assert.equal(receipt.effectiveSlaPenaltyTwd, 0);
    assert.equal(receipt.motcDetourSubsidyTwd, Math.round(42.3 * 28));
    assert.equal(receipt.cargoDamageDeductionTwd, 900);

    const labels = receipt.lineItems.map((li) => li.labelZh);
    assert.ok(labels.includes('颱風天災出勤津貼'));
    assert.ok(labels.includes('MOTC 改道里程補貼'));
    assert.ok(labels.includes('強風／豪雨貨損扣款'));
    assert.ok(labels.includes('不可抗力 SLA 豁免'));
  });

  it('charges unwaived SLA late penalty when forceMajeureActive is false', () => {
    const receipt = settleTyphoonHazardShift({
      shiftId: 'SHIFT-NO-FM',
      baseFreightTwd: 2000,
      typhoonHazardAllowanceTwd: 500,
      detourDistanceKm: 0,
      cargoValueTwd: 10000,
      windRainDamageRatio01: 0.1,
      rawLateMinutes: 12,
      latePenaltyPerMinTwd: 25,
      forceMajeureActive: false,
    });

    assert.equal(receipt.discrepancy, 0);
    assert.equal(receipt.forceMajeureSlaWaiverTwd, 0);
    assert.equal(receipt.effectiveSlaPenaltyTwd, 300);
    assert.equal(receipt.netDriverPayoutTwd, 2000 + 500 - 1000 - 300);
  });

  it('maintains double-entry balance even when severe cargo damage exceeds gross earnings', () => {
    const receipt = settleTyphoonHazardShift({
      shiftId: 'SHIFT-HEAVY-DMG',
      baseFreightTwd: 1500,
      typhoonHazardAllowanceTwd: 600,
      detourDistanceKm: 10,
      motcPerKmRateTwd: 28,
      cargoValueTwd: 45000,
      windRainDamageRatio01: 0.4,
      rawLateMinutes: 20,
      forceMajeureActive: false,
    });

    assert.equal(receipt.discrepancy, 0);
    assert.equal(receipt.totalDebitsTwd, receipt.totalCreditsTwd);
    assert.ok(receipt.netDriverPayoutTwd < 0);
    assert.ok(Number.isInteger(receipt.netDriverPayoutTwd));
  });

  it('proves discrepancy === 0 across 250 deterministic randomized fuzz settlements', () => {
    const prng = createDeterministicPrng(20261222);
    for (let i = 0; i < 250; i += 1) {
      const receipt = settleTyphoonHazardShift({
        shiftId: `FUZZ-${i}`,
        baseFreightTwd: prng() * 8500 - 200,
        typhoonHazardAllowanceTwd: prng() * 3500,
        detourDistanceKm: prng() * 140 - 10,
        motcPerKmRateTwd: 15 + prng() * 35,
        cargoValueTwd: prng() * 120000,
        windRainDamageRatio01: prng() * 1.2 - 0.1,
        rawLateMinutes: prng() * 95 - 5,
        latePenaltyPerMinTwd: 10 + prng() * 40,
        forceMajeureActive: prng() >= 0.5,
      });

      assert.equal(receipt.discrepancy, 0);
      assert.equal(receipt.totalDebitsTwd, receipt.totalCreditsTwd);
      assert.ok(Number.isInteger(receipt.netDriverPayoutTwd));

      let dr = 0;
      let cr = 0;
      let driverNet = 0;
      for (const p of receipt.postings) {
        assert.ok(Number.isInteger(p.amountTwd) && p.amountTwd >= 0);
        dr += p.amountTwd;
        cr += p.amountTwd;
        if (p.creditAccount === 'acct_driver_settlement_payable') {
          driverNet += p.amountTwd;
        }
        if (p.debitAccount === 'acct_driver_settlement_payable') {
          driverNet -= p.amountTwd;
        }
      }
      assert.equal(dr, cr);
      assert.equal(driverNet, receipt.netDriverPayoutTwd);
    }
  });

  it('computes deterministic key-order-invariant FNV-1a 32-bit digests', () => {
    assert.equal(computeFnv1aHex(''), '811c9dc5');
    assert.equal(computeFnv1a32('foobar'), 0xbf9cf968);
    const jsonA = canonicalJsonStringify({ b: 2, a: 1, nested: { y: true, x: 'tw' } });
    const jsonB = canonicalJsonStringify({ nested: { x: 'tw', y: true }, a: 1, b: 2 });
    assert.equal(jsonA, jsonB);
    assert.equal(computeFnv1aHex(jsonA), computeFnv1aHex(jsonB));
  });

  it('round-trips tts.courier.career.v3 saves with verified FNV-1a checksum', () => {
    let profile = createDefaultCareerProfileV3('DRV-HUALIEN-09');
    const receipt = settleTyphoonHazardShift({
      shiftId: 'M9-S1',
      baseFreightTwd: 3100,
      typhoonHazardAllowanceTwd: 1200,
      detourDistanceKm: 25,
      cargoValueTwd: 20000,
      windRainDamageRatio01: 0,
      rawLateMinutes: 15,
      forceMajeureActive: true,
    });
    profile = applySettlementToCareerV3(profile, receipt);

    const rawJson = serializeCareerV3(profile);
    const loaded = deserializeCareerSave(rawJson);

    assert.equal(loaded.status, 'ok_v3');
    assert.equal(loaded.recovered, false);
    assert.equal(loaded.reasonCode, 'none');
    assert.equal(loaded.envelope.schema, CAREER_SCHEMA_V3);
    assert.deepEqual(loaded.envelope.payload, profile);
  });

  it('migrates tts.courier.career.v2 saves losslessly to v3 with FNV-1a verification', () => {
    const v2Payload = {
      driverId: 'DRV-M8-COLDCHAIN',
      balanceTwd: 148500,
      completedShifts: 42,
      reputationScore: 98,
      unlockedVehicles: ['T0', 'T1', 'T2A', 'T2B'],
      coldChainStats: {
        completedNightShifts: 14,
        shorePowerPrecoolCount: 11,
        zeroExcursionStreak: 9,
      },
      customTags: {
        homeDepot: '花蓮港',
        eastOilMember: true,
      },
    };

    const rawV2 = serializeCareerV2(v2Payload);
    const parsed = JSON.parse(rawV2);
    assert.equal(parsed.schema, CAREER_SCHEMA_V2);

    const res = deserializeCareerSave(rawV2);
    assert.equal(res.status, 'migrated_from_v2');
    assert.equal(res.recovered, false);
    assert.equal(res.envelope.schema, CAREER_SCHEMA_V3);
    assert.equal(res.envelope.migratedFromSchema, CAREER_SCHEMA_V2);
    assert.equal(res.envelope.payload.driverId, 'DRV-M8-COLDCHAIN');
    assert.equal(res.envelope.payload.balanceTwd, 148500);
    assert.equal(res.envelope.payload.completedShifts, 42);
    assert.deepEqual(res.envelope.payload.coldChainStats, v2Payload.coldChainStats);
    assert.deepEqual(res.envelope.payload.customTags, v2Payload.customTags);
    assert.equal(res.envelope.payload.typhoonShiftsCompleted, 0);

    const directMigrated = migrateCareerV2ToV3(createCareerEnvelopeV2(v2Payload));
    assert.deepEqual(directMigrated, res.envelope);
  });

  it('accumulates multi-shift ledger settlements accurately in CareerProfilePayloadV3', () => {
    let profile = createDefaultCareerProfileV3('DRV-ACCUM');
    const r1 = settleTyphoonHazardShift({
      shiftId: 'S-1',
      baseFreightTwd: 1500,
      typhoonHazardAllowanceTwd: 700,
      detourDistanceKm: 20,
      motcPerKmRateTwd: 28,
      cargoValueTwd: 5000,
      windRainDamageRatio01: 0,
      rawLateMinutes: 10,
      forceMajeureActive: true,
    });
    const r2 = settleTyphoonHazardShift({
      shiftId: 'S-2',
      baseFreightTwd: 2000,
      typhoonHazardAllowanceTwd: 800,
      detourDistanceKm: 0,
      cargoValueTwd: 10000,
      windRainDamageRatio01: 0.05,
      rawLateMinutes: 0,
      forceMajeureActive: false,
    });

    profile = applySettlementToCareerV3(profile, r1);
    profile = applySettlementToCareerV3(profile, r2);

    assert.equal(profile.typhoonShiftsCompleted, 2);
    assert.equal(profile.completedShifts, 2);
    assert.equal(profile.cumulativeHazardAllowanceTwd, 1500);
    assert.equal(profile.cumulativeMotcSubsidyTwd, 560);
    assert.equal(profile.forceMajeureWaiverCount, 1);
    assert.equal(profile.balanceTwd, r1.netDriverPayoutTwd + r2.netDriverPayoutTwd);
    assert.equal(profile.typhoonLedgerHistory.length, 2);
  });

  it('recovers non-throwingly from broken JSON, primitives, and unknown schemas', () => {
    const badJson = deserializeCareerSave('{broken_json:');
    const nullRoot = deserializeCareerSave(null);
    const badSchema = deserializeCareerSave(
      JSON.stringify({
        schema: 'tts.courier.career.v99',
        checksumFnv1a: '00000000',
        payload: { driverId: 'DRV-FUTURE' },
      }),
    );

    assert.equal(badJson.recovered, true);
    assert.equal(badJson.reasonCode, 'invalid_json');
    assert.equal(nullRoot.recovered, true);
    assert.equal(nullRoot.reasonCode, 'non_object_root');
    assert.equal(badSchema.recovered, true);
    assert.equal(badSchema.reasonCode, 'unsupported_schema');
    assert.equal(badSchema.envelope.payload.driverId, 'DRV-FUTURE');
  });

  it('detects tampered FNV-1a checksums and recovers without throwing', () => {
    const profile = createDefaultCareerProfileV3('DRV-TAMPER');
    const validObj = JSON.parse(serializeCareerV3(profile));
    validObj.payload.balanceTwd = 99999999;

    const tampered = deserializeCareerSave(JSON.stringify(validObj));
    assert.equal(tampered.status, 'recovered_corrupt');
    assert.equal(tampered.recovered, true);
    assert.equal(tampered.reasonCode, 'checksum_mismatch');
    assert.equal(tampered.envelope.payload.balanceTwd, 0);
  });

  it('recovers non-throwingly from malformed negative or missing payload fields', () => {
    const malformed = deserializeCareerSave({
      schema: CAREER_SCHEMA_V3,
      checksumFnv1a: 'deadbeef',
      payload: {
        driverId: 'DRV-BROKEN',
        balanceTwd: 500,
        completedShifts: -4,
        reputationScore: 90,
        unlockedVehicles: 'not-an-array',
      },
    });

    assert.equal(malformed.status, 'recovered_corrupt');
    assert.equal(malformed.recovered, true);
    assert.equal(malformed.reasonCode, 'malformed_payload');
    assert.equal(malformed.envelope.schema, CAREER_SCHEMA_V3);
  });
});

describe('8. End-to-End Typhoon Shift Pipeline & 7-Module Purity Lock', () => {
  it('executes full deterministic M9 typhoon dispatch workflow from weather to v3 save', () => {
    const seed = 20261222;
    const elapsedSec = 980;
    const weather = sampleTyphoonWeather(seed, elapsedSec);
    const graph = evaluateCorridorClosureGraph(weather, {
      t11a_guangfu_fengbin: 'precautionary_closed',
    });

    const wave = getReliefWaveById('M9-RELIEF-03');
    assert.ok(wave !== null);

    const eligT0 = evaluateReliefEligibility(wave.waveId, 'T0', weather);
    const eligT2A = evaluateReliefEligibility(wave.waveId, 'T2A', weather);
    assert.equal(eligT0.eligible, false);
    assert.equal(eligT2A.eligible, true);

    const detour = planRockfallDetour(
      {
        routeId: wave.waveId,
        waypoints: wave.defaultWaypoints,
        currentWaypointIndex: 0,
        originalEtaSec: elapsedSec + 1800,
        originalSlaDeadlineSec: elapsedSec + wave.slaWindowSec,
        currentElapsedSec: elapsedSec,
      },
      graph,
    );
    assert.equal(detour.status, 'rerouted');
    assert.equal(detour.primaryDetourHighway, '台30線玉長公路');

    const crosswind = stepCrosswindFromWeather(weather, {
      vehicleClass: 'T2A',
      cargoFillRatio: 0.7,
      vehicleSpeedKmh: 52,
      vehicleHeadingDeg: 95,
      dtSec: 0.05,
      portalZone: 'yuchang_tunnel_east_portal',
      distancePastPortalM: 25,
    });
    assert.equal(crosswind.portalShearSpikeActive, true);

    const traction = stepWetHydroplaneTraction({
      state: createInitialWetTractionState({ waterFilmDepthMm: 2.8, brakeRotorTempC: 390 }),
      dtSec: 1.0,
      rainRateMmPerHr: weather.rainRateMmPerHr,
      drainageEfficiency01: 0.45,
      speedKmh: 52,
      tireWear01: 0.25,
      brakePedal01: 0.35,
      downhillGradePct: 6,
    });
    assert.ok(traction.lateralMu < DRY_ASPHALT_MU);

    const quote = quoteReliefDispatchPay({
      waveId: wave.waveId,
      vehicleClass: 'T2A',
      beaufort: weather.sustainedBeaufort,
      detourExtraKm: detour.detourDistanceDeltaKm,
    });

    const receipt = settleTyphoonHazardShift({
      shiftId: wave.waveId,
      baseFreightTwd: quote.basePayTwd,
      typhoonHazardAllowanceTwd: quote.typhoonHazardAllowanceTwd,
      detourDistanceKm: detour.detourDistanceDeltaKm,
      cargoValueTwd: 24000,
      windRainDamageRatio01: 0,
      rawLateMinutes: 22,
      forceMajeureActive: true,
    });
    assert.equal(receipt.discrepancy, 0);

    const v2Json = serializeCareerV2({
      driverId: 'DRV-E2E-TW',
      balanceTwd: 50000,
      completedShifts: 10,
      reputationScore: 99,
      unlockedVehicles: ['T0', 'T1', 'T2A'],
    });
    const migrated = deserializeCareerSave(v2Json);
    const updatedProfile = applySettlementToCareerV3(migrated.envelope.payload, receipt);
    const roundTrip = deserializeCareerSave(serializeCareerV3(updatedProfile, CAREER_SCHEMA_V2));

    assert.equal(roundTrip.status, 'ok_v3');
    assert.equal(roundTrip.envelope.payload.balanceTwd, 50000 + receipt.netDriverPayoutTwd);
  });

  it('verifies all 7 M9 modules exist and are wired into root package.json test script', () => {
    const pkgJson = JSON.parse(
      fs.readFileSync(path.join(PKG_ROOT, 'package.json'), 'utf8'),
    );
    const expectedModules = [
      './src/courier/m9/typhoonWeatherTimeline.ts',
      './src/courier/m9/corridorClosureGraph.ts',
      './src/courier/m9/rockfallDetourPlanner.ts',
      './src/courier/m9/crosswindImpulseModel.ts',
      './src/courier/m9/wetHydroplaneTraction.ts',
      './src/courier/m9/emergencyReliefDispatch.ts',
      './src/courier/m9/typhoonHazardLedger.ts',
    ];
    for (const rel of expectedModules) {
      assert.equal(fs.existsSync(path.join(PKG_ROOT, rel)), true, `missing ${rel}`);
    }
    assert.equal(
      String(pkgJson.scripts?.test ?? '').includes('test/courierM9TyphoonDispatch.test.mjs'),
      true,
    );
  });

  it('enforces exact 7 .ts files in src/courier/m9/ and zero forbidden runtime/syntax tokens', () => {
    const m9Dir = path.join(PKG_ROOT, 'src', 'courier', 'm9');
    const files = fs.readdirSync(m9Dir).sort();
    assert.deepEqual(files, [
      'corridorClosureGraph.ts',
      'crosswindImpulseModel.ts',
      'emergencyReliefDispatch.ts',
      'rockfallDetourPlanner.ts',
      'typhoonHazardLedger.ts',
      'typhoonWeatherTimeline.ts',
      'wetHydroplaneTraction.ts',
    ]);

    const forbiddenPatterns = [
      /\benum\s+[A-Za-z_]/,
      /\bnamespace\s+[A-Za-z_]/,
      /\bwindow\b/,
      /\bdocument\b/,
      /\bnavigator\b/,
      /\blocalStorage\b/,
      /\bAudioContext\b/,
      /\bWebAudio\b/,
      /\bBabylon\b/i,
      /\bHavok\b/i,
      /Date\.now\s*\(/,
      /performance\.now\s*\(/,
      /\bsetTimeout\s*\(/,
      /Math\.random\s*\(/,
      new RegExp('\\b' + 'TO' + 'DO\\b'),
      new RegExp('\\b' + 'FIX' + 'ME\\b'),
    ];

    for (const file of files) {
      const content = fs.readFileSync(path.join(m9Dir, file), 'utf8');
      for (const pat of forbiddenPatterns) {
        assert.equal(
          pat.test(content),
          false,
          `Forbidden pattern ${pat} found in ${file}`,
        );
      }
    }
  });
});
