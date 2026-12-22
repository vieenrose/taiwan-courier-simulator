import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  CAREER_SCHEMA_VERSION,
  CAREER_STORAGE_KEY,
  DEFAULT_STARTER_ODOMETER_KM,
  DISPATCH_LOBBY_HUB_CARDS,
  EAST_TAIWAN_DEPOT_IDS,
  EAST_TAIWAN_HIGHWAY_NAMES,
  FLEET_VEHICLE_TIERS,
  GAMEPAD_PROFILE_IDS,
  HEAVY_COE_RIG_ALLOWED,
  HEAVY_COE_RIG_COUNT,
  LANDMARK_TOUR_PRESETS,
  LANDMARK_ZONE_CENTERS,
  LANDMARK_ZONE_IDS,
  NAV_MINIMAP_FOOTER_TOP_Y,
  NAV_OFF_ROUTE_CLEAR_M,
  NAV_OFF_ROUTE_TRIGGER_M,
  ONBOARDING_STEP_ORDER,
  SAFE_PARODY_BRAND_IDS,
  TRAFFIC_HIGH_BEAM_DIP_RANGE_M,
  TRAFFIC_MAX_POOL_SIZE,
  TRAFFIC_MIN_SAFE_CLEARANCE_M,
  YUCHANG_TUNNEL_RULE_BANNER,
  advanceOnboardingOnEvent,
  applyShiftSettlementToCareer,
  buildCareerEnvelope,
  buildEastTaiwanNavGraph,
  buildOnboardingCoachPill,
  computeFnv1a32Hex,
  computeNavigationGuidance,
  createDefaultCareerPayload,
  createOnboardingState,
  createTrafficPool,
  deserializeCareerEnvelope,
  formatCameraTogglePrompt,
  getDispatchLobbyHubCatalog,
  getLandmarkTourPresetById,
  getLandmarkTourPresets,
  getLobbyHubCardById,
  loadCareerFromStorage,
  parseLaunchQueryFlags,
  projectWorldXZToMinimap,
  replayOnboarding,
  resolveLobbySelection,
  resolveNavStopId,
  saveCareerToStorage,
  serializeCareerEnvelope,
  skipOnboarding,
  stepTrafficBrain,
  syncManifestToZone,
} from '../src/courier/m5/index.ts';

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

describe('1. Canonical M3/M4/M5 Contracts & Brand Hygiene', () => {
  it('1.01 exports exact 4 FleetVehicleTier literals', () => {
    assert.deepEqual(FLEET_VEHICLE_TIERS, [
      'TIER_0_SCOOTER_125',
      'TIER_1_COMPACT_VAN',
      'TIER_2A_BOX_3T5',
      'TIER_2B_REEFER_DUAL',
    ]);
    assert.equal(Object.isFrozen(FLEET_VEHICLE_TIERS), true);
  });

  it('1.02 forbids heavy COE rigs with HEAVY_COE_RIG_ALLOWED=false and HEAVY_COE_RIG_COUNT=0', () => {
    assert.equal(HEAVY_COE_RIG_ALLOWED, false);
    assert.equal(HEAVY_COE_RIG_COUNT, 0);
  });

  it('1.03 exports exact 12 SafeParodyBrandId literals', () => {
    assert.deepEqual(SAFE_PARODY_BRAND_IDS, [
      'lynx_home',
      'gull_way',
      'wind_grid',
      'tung_jung',
      'jupi_smartbox',
      'bobo_swift',
      'pcfast_netdash',
      'koowind',
      'formosa_post',
      'mart_8_12',
      'all_neighbor',
      'lucky_haoke',
    ]);
    assert.equal(Object.isFrozen(SAFE_PARODY_BRAND_IDS), true);
  });

  it('1.04 exports exact 7 EastTaiwanDepotId literals', () => {
    assert.deepEqual(EAST_TAIWAN_DEPOT_IDS, [
      'HUALIEN_MEILUN',
      'JIAN_ZHONGZHENG',
      'GUANGFU_SUGAR',
      'RUISUI_STATION',
      'YULI_ZHONGSHAN',
      'CHISHANG_FUXING',
      'CHENGGONG_HARBOR',
    ]);
    assert.equal(Object.isFrozen(EAST_TAIWAN_DEPOT_IDS), true);
  });

  it('1.05 exports exact 3 LandmarkZoneId literals and canonical M4 world centers', () => {
    assert.deepEqual(LANDMARK_ZONE_IDS, [
      'hualien_port',
      'chishang_paddies',
      'chenggong_harbor',
    ]);
    assert.deepEqual(LANDMARK_ZONE_CENTERS.hualien_port, { x: 640, z: 480 });
    assert.deepEqual(LANDMARK_ZONE_CENTERS.chishang_paddies, { x: -320, z: -8450 });
    assert.deepEqual(LANDMARK_ZONE_CENTERS.chenggong_harbor, { x: 1480, z: -11200 });
  });

  it('1.06 exports exact GamepadProfileId and EastTaiwanHighwayName sets', () => {
    assert.deepEqual(GAMEPAD_PROFILE_IDS, [
      'xbox_standard',
      'dualshock4',
      'dualsense',
      'generic',
    ]);
    assert.deepEqual(EAST_TAIWAN_HIGHWAY_NAMES, [
      '台9線',
      '台11線',
      '台30線玉長公路',
      '193縣道',
      '花64瑞港公路',
      '台11甲光豐公路',
    ]);
  });

  it('1.07 exports canonical career storage key, schema version 1, and 14286.0 km starter ODO', () => {
    assert.equal(CAREER_STORAGE_KEY, 'tts.courier.career.v1');
    assert.equal(CAREER_SCHEMA_VERSION, 1);
    assert.equal(DEFAULT_STARTER_ODOMETER_KM, 14286.0);
  });

  it('1.08 contains zero real corporate trademarks across all exported strings and catalogs', () => {
    const bannedCodePointLists = [
      [0x37, 0x2d, 0x65, 0x6c, 0x65, 0x76, 0x65, 0x6e],
      [0x37, 0x2d, 0x31, 0x31],
      [0x66, 0x61, 0x6d, 0x69, 0x6c, 0x79, 0x6d, 0x61, 0x72, 0x74],
      [0x73, 0x68, 0x6f, 0x70, 0x65, 0x65],
      [0x70, 0x63, 0x68, 0x6f, 0x6d, 0x65],
      [0x63, 0x6f, 0x75, 0x70, 0x61, 0x6e, 0x67],
      [0x74, 0x6f, 0x79, 0x6f, 0x74, 0x61],
      [0x79, 0x61, 0x6d, 0x61, 0x68, 0x61],
      [0x67, 0x6f, 0x67, 0x6f, 0x72, 0x6f],
      [0x9ed1, 0x8c93],
      [0x5b85, 0x914d, 0x901a],
      [0x65b0, 0x7af9, 0x7269, 0x6d41],
      [0x5609, 0x91cc, 0x5927, 0x69ae],
      [0x8766, 0x76ae],
      [0x4e2d, 0x83ef, 0x90f5, 0x653f],
      [0x5168, 0x5bb6],
      [0x840a, 0x723e, 0x5bcc],
    ];
    const bannedWords = bannedCodePointLists.map((pts) =>
      pts.map((cp) => String.fromCodePoint(cp)).join(''),
    );

    const payloadsToScan = JSON.stringify({
      FLEET_VEHICLE_TIERS,
      SAFE_PARODY_BRAND_IDS,
      DISPATCH_LOBBY_HUB_CARDS,
      LANDMARK_TOUR_PRESETS,
      navGraph: buildEastTaiwanNavGraph(),
      coach: GAMEPAD_PROFILE_IDS.flatMap((p) =>
        ONBOARDING_STEP_ORDER.map((s) => buildOnboardingCoachPill(s, p)),
      ),
      manifests: [
        syncManifestToZone('hualien_port'),
        syncManifestToZone('chishang_paddies'),
        syncManifestToZone('chenggong_harbor'),
        syncManifestToZone('光復中正門市'),
      ],
    }).toLowerCase();

    for (const word of bannedWords) {
      assert.equal(payloadsToScan.includes(word), false, `Found banned mark ${word}`);
    }
  });
});

describe('2. Navigation Director (East-Taiwan Corridor Graph & Turn-by-Turn)', () => {
  const graph = buildEastTaiwanNavGraph();

  it('2.01 includes all 7 營業所 depots in waypoint graph', () => {
    for (const depotId of EAST_TAIWAN_DEPOT_IDS) {
      assert.ok(graph.waypoints[depotId], `Missing depot node ${depotId}`);
      assert.equal(graph.waypoints[depotId].depotId, depotId);
    }
  });

  it('2.02 includes 光復市區, 玉長隧道, 花蓮港, 池上, 成功漁港 anchors and zh-TW aliases', () => {
    assert.ok(graph.waypoints.GUANGFU_DOWNTOWN);
    assert.ok(graph.waypoints.YUCHANG_TUNNEL);
    assert.ok(graph.waypoints.HUALIEN_PORT);
    assert.ok(graph.waypoints.CHISHANG_PADDIES);
    assert.ok(graph.waypoints.CHENGGONG_HARBOR_PIER);
    assert.equal(resolveNavStopId(graph, '光復市區'), 'GUANGFU_DOWNTOWN');
    assert.equal(resolveNavStopId(graph, '玉長隧道'), 'YUCHANG_TUNNEL');
    assert.equal(resolveNavStopId(graph, '花蓮港'), 'HUALIEN_PORT');
    assert.equal(resolveNavStopId(graph, '池上'), 'CHISHANG_PADDIES');
    assert.equal(resolveNavStopId(graph, '成功漁港'), 'CHENGGONG_HARBOR_PIER');
  });

  it('2.03 connects 台9線, 台11線, 台30線玉長公路, 193縣道, 花64瑞港公路, 台11甲光豐公路', () => {
    const highwaysInEdges = new Set(graph.edges.map((e) => e.highway));
    for (const hwy of EAST_TAIWAN_HIGHWAY_NAMES) {
      assert.ok(highwaysInEdges.has(hwy), `Missing highway ${hwy} in graph edges`);
    }
    for (const e of graph.edges) {
      assert.ok(Number.isFinite(e.distanceM) && e.distanceM > 0);
    }
  });

  it('2.04 monotonically decreases distanceRemainingM as player advances along 台9線', () => {
    const route = ['HUALIEN_MEILUN', 'JIAN_ZHONGZHENG', 'GUANGFU_SUGAR'];
    const g0 = computeNavigationGuidance(graph, route, { x: 320, z: 360 }, 50);
    const g1 = computeNavigationGuidance(graph, route, { x: 220, z: -145 }, 50);
    const g2 = computeNavigationGuidance(graph, route, { x: 120, z: -650 }, 50);
    const g3 = computeNavigationGuidance(graph, route, { x: 0, z: -2000 }, 50);

    assert.ok(g0.distanceRemainingM > g1.distanceRemainingM);
    assert.ok(g1.distanceRemainingM > g2.distanceRemainingM);
    assert.ok(g2.distanceRemainingM > g3.distanceRemainingM);
    assert.equal(g0.activeHighway, '台9線');
    assert.equal(g0.instructionZh, '直行台9');
  });

  it('2.05 produces finite positive ETA across stopped, slow, and cruising player speeds', () => {
    const route = ['HUALIEN_MEILUN', 'RUISUI_STATION'];
    const pos = { x: 320, z: 360 };
    const gStop = computeNavigationGuidance(graph, route, pos, 0);
    const gFast = computeNavigationGuidance(graph, route, pos, 70);
    assert.ok(Number.isFinite(gStop.etaSeconds) && gStop.etaSeconds > 0);
    assert.ok(Number.isFinite(gFast.etaSeconds) && gFast.etaSeconds > 0);
    assert.ok(gFast.etaSeconds < gStop.etaSeconds);
  });

  it('2.06 activates 台30 玉長隧道 <= 50 km/h · 開燈 · 禁變換車道 rule and 進入玉長隧道請開頭燈', () => {
    const route = ['YULI_ZHONGSHAN', 'CHENGGONG_HARBOR'];
    const frame = computeNavigationGuidance(graph, route, { x: 500, z: -7660 }, 48);

    assert.equal(frame.activeHighway, '台30線玉長公路');
    assert.equal(frame.speedLimitKmh, 50);
    assert.equal(frame.tunnelRuleActive, true);
    assert.equal(frame.tunnelRuleBannerZh, YUCHANG_TUNNEL_RULE_BANNER);
    assert.equal(
      frame.tunnelRuleBannerZh,
      '台30 玉長隧道 <= 50 km/h · 開燈 · 禁變換車道',
    );
    assert.equal(frame.instructionZh, '進入玉長隧道請開頭燈');
  });

  it('2.07 deactivates tunnel rule outside tunnel segments on open 台9線 valley corridor', () => {
    const frame = computeNavigationGuidance(
      graph,
      ['HUALIEN_MEILUN', 'JIAN_ZHONGZHENG'],
      { x: 250, z: 0 },
      55,
    );
    assert.equal(frame.tunnelRuleActive, false);
    assert.equal(frame.tunnelRuleBannerZh, null);
  });

  it('2.08 emits 右轉入光復市區 when approaching Guangfu downtown junction', () => {
    const route = ['JIAN_ZHONGZHENG', 'GUANGFU_DOWNTOWN', 'FENGBIN_COAST'];
    const frame = computeNavigationGuidance(graph, route, { x: -80, z: -2850 }, 45);
    assert.equal(frame.instructionZh, '右轉入光復市區');
    assert.equal(frame.nextManeuverKind, 'turn_right');
  });

  it('2.09 emits 前方 150m 靠右停靠超商格 when approaching CVS curb bay stop', () => {
    const route = ['GUANGFU_DOWNTOWN', 'GUANGFU_CVS_BAY'];
    const frame = computeNavigationGuidance(graph, route, { x: 60, z: -3238 }, 28);
    assert.equal(frame.instructionZh, '前方 150m 靠右停靠超商格');
    assert.equal(frame.nextManeuverKind, 'curb_stop_right');
  });

  it('2.10 enforces off-route hysteresis (>28m trigger, <=18m clear) and increments recalculationCount', () => {
    assert.equal(NAV_OFF_ROUTE_TRIGGER_M, 28);
    assert.equal(NAV_OFF_ROUTE_CLEAR_M, 18);
    const route = ['GUANGFU_JUNCTION', 'GUANGFU_SUGAR'];

    const f1 = computeNavigationGuidance(graph, route, { x: -115 + 24, z: -3275 }, 40);
    assert.equal(f1.isOffRoute, false);
    assert.equal(f1.recalculationCount, 0);

    const f2 = computeNavigationGuidance(
      graph,
      route,
      { x: -115 + 32, z: -3275 },
      40,
      f1.offRouteState,
    );
    assert.equal(f2.isOffRoute, true);
    assert.equal(f2.recalculationCount, 1);

    const f3 = computeNavigationGuidance(
      graph,
      route,
      { x: -115 + 22, z: -3275 },
      40,
      f2.offRouteState,
    );
    assert.equal(f3.isOffRoute, true);
    assert.equal(f3.recalculationCount, 1);

    const f4 = computeNavigationGuidance(
      graph,
      route,
      { x: -115 + 16, z: -3275 },
      40,
      f3.offRouteState,
    );
    assert.equal(f4.isOffRoute, false);
    assert.equal(f4.recalculationCount, 1);

    const f5 = computeNavigationGuidance(
      graph,
      route,
      { x: -115 + 35, z: -3275 },
      40,
      f4.offRouteState,
    );
    assert.equal(f5.isOffRoute, true);
    assert.equal(f5.recalculationCount, 2);
  });

  it('2.11 normalizes 2D GPS minimap polyline into [0..1] with footer margin y <= 0.82', () => {
    const route = ['HUALIEN_PORT', 'HUALIEN_MEILUN', 'YULI_ZHONGSHAN', 'CHENGGONG_HARBOR_PIER'];
    const frame = computeNavigationGuidance(graph, route, { x: 640, z: 480 }, 55);

    assert.equal(frame.minimapFooterMarginTopY, 0.82);
    assert.equal(NAV_MINIMAP_FOOTER_TOP_Y, 0.82);
    assert.ok(frame.minimapPolyline.length >= 4);

    for (const pt of frame.minimapPolyline) {
      assert.ok(pt.x >= 0 && pt.x <= 1, `x out of range: ${pt.x}`);
      assert.ok(pt.y >= 0 && pt.y <= 0.82, `y intruded footer: ${pt.y}`);
    }

    const extremeSouth = projectWorldXZToMinimap(graph, { x: 5000, z: -25000 });
    assert.ok(extremeSouth.x >= 0 && extremeSouth.x <= 1);
    assert.ok(extremeSouth.y >= 0 && extremeSouth.y <= 0.82);
  });

  it('2.12 handles single-stop destination route and arrival threshold <= 8m cleanly', () => {
    const nearDest = computeNavigationGuidance(
      graph,
      ['CHISHANG_PADDIES'],
      { x: -320, z: -8446 },
      10,
    );
    assert.equal(nearDest.nextManeuverKind, 'arrive_destination');
    assert.ok(nearDest.distanceRemainingM <= 8);
  });
});

describe('3. Traffic Brain (IDM-Lite Headway, Opposing Cadence, Signals & High-Beam Dip)', () => {
  it('3.01 caps pooled vehicle count at <= 10 even if oversized counts are requested', () => {
    assert.equal(TRAFFIC_MAX_POOL_SIZE, 10);
    const pool = createTrafficPool({ southboundCount: 9, northboundCount: 8 });
    assert.equal(pool.length, 10);
  });

  it('3.02 smoothly brakes behind stopped/curb-parking player with minClearanceM >= 4.5 and 0 collisions', () => {
    assert.equal(TRAFFIC_MIN_SAFE_CLEARANCE_M, 4.5);
    let pool = createTrafficPool({
      southboundCount: 4,
      northboundCount: 4,
      desiredSpeedKmh: 54,
    });

    const followerId = 'traffic_sb_1';
    const initialSpeed = pool.find((a) => a.agentId === followerId).speedMps;
    let sawDecel = false;

    for (let step = 0; step < 120; step += 1) {
      const res = stepTrafficBrain(pool, {
        dtSeconds: 0.1,
        isNight: false,
        playerSplineS: 85,
        playerSpeedMps: 0,
        playerLaneDirection: 'southbound',
        playerCurbParking: true,
        playerHazardLights: true,
      });
      assert.equal(res.collisionCount, 0);
      assert.ok(
        res.minClearanceM >= 4.5,
        `minClearanceM dropped below 4.5: ${res.minClearanceM}`,
      );
      for (const a of res.agents) {
        assert.ok(Number.isFinite(a.speedMps) && a.speedMps >= 0);
      }
      const f = res.agents.find((a) => a.agentId === followerId);
      if (f.accelMps2 < -0.3) {
        sawDecel = true;
      }
      pool = res.agents;
    }

    const finalFollower = pool.find((a) => a.agentId === followerId);
    assert.equal(sawDecel, true);
    assert.ok(finalFollower.speedMps < initialSpeed);
    assert.ok(finalFollower.speedMps <= 0.05);
    assert.equal(finalFollower.yieldReason, 'player_ahead_or_curb_park');
    assert.equal(finalFollower.turnIndicator, 'hazard');
  });

  it('3.03 smoothly matches speed behind a slower moving lead player without rear-ending', () => {
    let pool = createTrafficPool({
      southboundCount: 3,
      northboundCount: 2,
      desiredSpeedKmh: 60,
    });
    let playerS = 70;
    const slowPlayerMps = 5.0;

    for (let step = 0; step < 100; step += 1) {
      const res = stepTrafficBrain(pool, {
        dtSeconds: 0.1,
        isNight: false,
        playerSplineS: playerS,
        playerSpeedMps: slowPlayerMps,
      });
      assert.equal(res.collisionCount, 0);
      assert.ok(res.minClearanceM >= 4.5);
      playerS += slowPlayerMps * 0.1;
      pool = res.agents;
    }
    const sb1 = pool.find((a) => a.agentId === 'traffic_sb_1');
    assert.ok(sb1.speedMps <= slowPlayerMps + 1.5);
  });

  it('3.04 maintains 18–35 m coastal opposing-lane spacing cadence across simulation steps', () => {
    let pool = createTrafficPool({
      southboundCount: 3,
      northboundCount: 5,
      coastalOpposingSpacingM: 26,
      corridorHighway: '台11線',
    });

    for (let step = 0; step < 50; step += 1) {
      const res = stepTrafficBrain(pool, {
        dtSeconds: 0.1,
        isNight: false,
        playerSplineS: 40 + step * 1.2,
        playerSpeedMps: 12,
      });
      assert.ok(
        res.opposingMeanSpacingM >= 18 && res.opposingMeanSpacingM <= 35,
        `Opposing mean spacing out of 18-35m cadence: ${res.opposingMeanSpacingM}`,
      );
      for (const gapM of res.opposingPassIntervalsM) {
        assert.ok(gapM >= 18 && gapM <= 35, `Interval out of [18,35]: ${gapM}`);
      }
      assert.equal(res.collisionCount, 0);
      pool = res.agents;
    }
  });

  it('3.05 clamps out-of-bounds coastalOpposingSpacingM config into [18, 35] m safe window', () => {
    const tooTight = createTrafficPool({ northboundCount: 4, coastalOpposingSpacingM: 5 });
    const nbTight = tooTight.filter((a) => a.laneDirection === 'northbound');
    assert.equal(nbTight[1].splineS - nbTight[0].splineS, 18);

    const tooWide = createTrafficPool({ northboundCount: 4, coastalOpposingSpacingM: 90 });
    const nbWide = tooWide.filter((a) => a.laneDirection === 'northbound');
    assert.equal(nbWide[1].splineS - nbWide[0].splineS, 35);
  });

  it('3.06 yields cleanly at red town intersection signals and occupied crosswalks', () => {
    let pool = createTrafficPool({
      corridorLengthM: 400,
      southboundCount: 2,
      northboundCount: 0,
    });
    let lastRes = null;
    for (let step = 0; step < 50; step += 1) {
      lastRes = stepTrafficBrain(pool, {
        dtSeconds: 0.1,
        corridorLengthM: 400,
        isNight: false,
        playerSplineS: 380,
        playerSpeedMps: 15,
        intersections: [
          {
            splineS: 55,
            stopLineRadiusM: 45,
            signalPhase: 'red',
            crosswalkOccupied: false,
            turnIntent: 'right',
          },
          {
            splineS: 160,
            stopLineRadiusM: 45,
            signalPhase: 'green',
            crosswalkOccupied: true,
            turnIntent: 'left',
          },
        ],
      });
      pool = lastRes.agents;
    }

    const sb1 = lastRes.agents.find((a) => a.agentId === 'traffic_sb_1');
    const sb2 = lastRes.agents.find((a) => a.agentId === 'traffic_sb_2');
    assert.equal(sb1.yieldReason, 'red_or_amber_signal');
    assert.equal(sb1.turnIndicator, 'right');
    assert.ok(sb1.splineS < 55);
    assert.equal(sb2.yieldReason, 'crosswalk_pedestrian');
    assert.equal(sb2.turnIndicator, 'left');
    assert.ok(sb2.splineS < 160);
  });

  it('3.07 yields on left turn when opposing traffic is crossing the intersection', () => {
    const pool = createTrafficPool({
      corridorLengthM: 300,
      southboundCount: 1,
      northboundCount: 1,
    });
    const res = stepTrafficBrain(pool, {
      dtSeconds: 0.1,
      corridorLengthM: 300,
      isNight: false,
      playerSplineS: 280,
      playerSpeedMps: 10,
      intersections: [
        {
          splineS: 42,
          stopLineRadiusM: 30,
          signalPhase: 'green',
          crosswalkOccupied: false,
          turnIntent: 'left',
        },
      ],
    });
    const sb1 = res.agents.find((a) => a.agentId === 'traffic_sb_1');
    assert.equal(sb1.yieldReason, 'opposing_turn_conflict');
    assert.equal(sb1.turnIndicator, 'left');
  });

  it('3.08 exposes all four amber turn indicator states (none, left, right, hazard)', () => {
    const basePool = createTrafficPool({
      corridorLengthM: 400,
      southboundCount: 2,
      northboundCount: 1,
    });

    const freeRes = stepTrafficBrain(basePool, {
      dtSeconds: 0.1,
      corridorLengthM: 400,
      isNight: false,
      playerSplineS: 380,
      playerSpeedMps: 15,
    });
    assert.equal(freeRes.agents[0].turnIndicator, 'none');

    const turnRes = stepTrafficBrain(basePool, {
      dtSeconds: 0.1,
      corridorLengthM: 400,
      isNight: false,
      playerSplineS: 380,
      playerSpeedMps: 15,
      intersections: [
        {
          splineS: 45,
          stopLineRadiusM: 35,
          signalPhase: 'red',
          crosswalkOccupied: false,
          turnIntent: 'left',
        },
        {
          splineS: 155,
          stopLineRadiusM: 45,
          signalPhase: 'red',
          crosswalkOccupied: false,
          turnIntent: 'right',
        },
      ],
    });
    const indicators = new Set(turnRes.agents.map((a) => a.turnIndicator));
    assert.ok(indicators.has('left'));
    assert.ok(indicators.has('right'));

    let hazardPool = basePool;
    let hazardRes = null;
    for (let i = 0; i < 40; i += 1) {
      hazardRes = stepTrafficBrain(hazardPool, {
        dtSeconds: 0.1,
        corridorLengthM: 400,
        isNight: false,
        playerSplineS: 38,
        playerSpeedMps: 0,
        playerCurbParking: true,
        playerHazardLights: true,
      });
      hazardPool = hazardRes.agents;
    }
    assert.equal(hazardRes.agents[0].turnIndicator, 'hazard');
  });

  it('3.09 dips night high beams within <= 60 m and enables high beams when clear > 60 m', () => {
    assert.equal(TRAFFIC_HIGH_BEAM_DIP_RANGE_M, 60);
    const pool = createTrafficPool({ southboundCount: 2, northboundCount: 1 });
    const nightRes = stepTrafficBrain(pool, {
      dtSeconds: 0.05,
      isNight: true,
      playerSplineS: 50,
      playerSpeedMps: 10,
    });

    const nearPlayerAgent = nightRes.agents.find((a) => a.agentId === 'traffic_sb_1');
    const farClearAgent = nightRes.agents.find((a) => a.agentId === 'traffic_sb_2');

    assert.equal(nearPlayerAgent.lowBeamActive, true);
    assert.equal(nearPlayerAgent.highBeamActive, false);
    assert.equal(farClearAgent.lowBeamActive, true);
    assert.equal(farClearAgent.highBeamActive, true);
    assert.ok(nightRes.dippedHighBeamCount >= 2);
  });

  it('3.10 keeps daytime high beams and low beams off when isNight is false', () => {
    const pool = createTrafficPool({ southboundCount: 2, northboundCount: 2 });
    const dayRes = stepTrafficBrain(pool, {
      dtSeconds: 0.05,
      isNight: false,
      playerSplineS: 500,
      playerSpeedMps: 12,
    });
    for (const a of dayRes.agents) {
      assert.equal(a.highBeamActive, false);
      assert.equal(a.lowBeamActive, false);
    }
    assert.equal(dayRes.dippedHighBeamCount, 0);
  });

  it('3.11 is 100% deterministic across repeated identical simulation runs', () => {
    const runSim = () => {
      let p = createTrafficPool({ southboundCount: 5, northboundCount: 5 });
      const snapshots = [];
      for (let i = 0; i < 25; i += 1) {
        const r = stepTrafficBrain(p, {
          dtSeconds: 0.05,
          isNight: i % 2 === 0,
          playerSplineS: 110 + i * 0.4,
          playerSpeedMps: 8,
          playerCurbParking: i > 15,
        });
        snapshots.push(r);
        p = r.agents;
      }
      return snapshots;
    };

    assert.deepEqual(runSim(), runSim());
  });
});

describe('4. Career Persistence (FNV-1a Checksum, Corruption Recovery & Settlement)', () => {
  it('4.01 matches standard IETF 32-bit FNV-1a reference vectors and UTF-8 Chinese input', () => {
    assert.equal(computeFnv1a32Hex(''), '811c9dc5');
    assert.equal(computeFnv1a32Hex('a'), 'e40c292c');
    assert.equal(computeFnv1a32Hex('foobar'), 'bf9cf968');
    const zhHash1 = computeFnv1a32Hex('台灣宅配模擬器:14286.0');
    const zhHash2 = computeFnv1a32Hex('台灣宅配模擬器:14286.0');
    assert.equal(zhHash1, zhHash2);
    assert.match(zhHash1, /^[0-9a-f]{8}$/);
  });

  it('4.02 creates default career payload with 14286.0 km ODO, T0+T1 unlocked, and all 7 hubs', () => {
    const def = createDefaultCareerPayload();
    assert.equal(def.odometerKm, 14286.0);
    assert.deepEqual(def.unlockedVehicleTiers, [
      'TIER_0_SCOOTER_125',
      'TIER_1_COMPACT_VAN',
    ]);
    assert.equal(def.activeVehicleTier, 'TIER_1_COMPACT_VAN');
    assert.equal(def.onboardingCompleted, false);
    assert.deepEqual(def.completedRouteBadges, []);
    assert.equal(Object.keys(def.hubReputation).length, 7);
    for (const depotId of EAST_TAIWAN_DEPOT_IDS) {
      assert.equal(typeof def.hubReputation[depotId], 'number');
    }
  });

  it('4.03 round-trips serializeCareerEnvelope and deserializeCareerEnvelope cleanly', () => {
    const payload = createDefaultCareerPayload();
    const iso = '2026-12-22T04:00:00.000Z';
    const raw = serializeCareerEnvelope(payload, iso);
    const loaded = deserializeCareerEnvelope(raw);

    assert.equal(loaded.status, 'ok');
    assert.equal(loaded.reason, null);
    assert.deepEqual(loaded.payload, payload);
    assert.equal(loaded.envelope.savedAtIso, iso);
    assert.equal(loaded.envelope.schemaVersion, 1);
    assert.equal(loaded.envelope.storageKey, 'tts.courier.career.v1');
  });

  it('4.04 recovers safely without throwing on malformed JSON or non-string input', () => {
    for (const bad of ['', '{broken_json', 'null', '[]', null, undefined, 42]) {
      const res = deserializeCareerEnvelope(bad);
      assert.equal(res.status, 'recovered_corrupt');
      assert.ok(typeof res.reason === 'string' && res.reason.length > 0);
      assert.equal(res.payload.odometerKm, 14286.0);
      assert.equal(res.envelope, null);
    }
  });

  it('4.05 rejects wrong schemaVersion or wrong storageKey with recovered_corrupt', () => {
    const env = buildCareerEnvelope(
      createDefaultCareerPayload(),
      '2026-12-22T04:00:00.000Z',
    );
    const badSchema = deserializeCareerEnvelope(
      JSON.stringify(Object.assign({}, env, { schemaVersion: 99 })),
    );
    assert.equal(badSchema.status, 'recovered_corrupt');
    assert.equal(badSchema.reason, 'schema_version_mismatch');

    const badKey = deserializeCareerEnvelope(
      JSON.stringify(Object.assign({}, env, { storageKey: 'wrong.key' })),
    );
    assert.equal(badKey.status, 'recovered_corrupt');
    assert.equal(badKey.reason, 'storage_key_mismatch');
  });

  it('4.06 detects tampered checksum when odometer or wallet is edited in raw JSON', () => {
    const raw = serializeCareerEnvelope(
      createDefaultCareerPayload(),
      '2026-12-22T04:00:00.000Z',
    );
    const tampered = raw.replace('14286', '99999');
    const res = deserializeCareerEnvelope(tampered);

    assert.equal(res.status, 'recovered_corrupt');
    assert.equal(res.reason, 'checksum_mismatch');
    assert.equal(res.payload.odometerKm, 14286.0);
  });

  it('4.07 rejects unknown vehicle tier (including heavy COE rig) safely', () => {
    const base = buildCareerEnvelope(
      createDefaultCareerPayload(),
      '2026-12-22T04:00:00.000Z',
    );
    const forgedPayload = Object.assign({}, base.payload, {
      activeVehicleTier: 'TIER_9_HEAVY_COE_TRACTOR',
      unlockedVehicleTiers: ['TIER_0_SCOOTER_125', 'TIER_9_HEAVY_COE_TRACTOR'],
    });
    const forged = Object.assign({}, base, { payload: forgedPayload });
    const res = deserializeCareerEnvelope(JSON.stringify(forged));
    assert.equal(res.status, 'recovered_corrupt');
    assert.match(res.reason, /unknown_vehicle_tier/);
  });

  it('4.08 rejects NaN, negative, and out-of-range numeric fields safely', () => {
    const base = buildCareerEnvelope(
      createDefaultCareerPayload(),
      '2026-12-22T04:00:00.000Z',
    );
    const badOdo = Object.assign({}, base, {
      payload: Object.assign({}, base.payload, { odometerKm: -50 }),
    });
    const resOdo = deserializeCareerEnvelope(JSON.stringify(badOdo));
    assert.equal(resOdo.status, 'recovered_corrupt');
    assert.match(resOdo.reason, /odometerKm/);

    const nanPayload = Object.assign({}, createDefaultCareerPayload(), {
      walletNtd: Number.NaN,
    });
    const nanRaw = serializeCareerEnvelope(nanPayload, '2026-12-22T04:00:00.000Z');
    const resNan = deserializeCareerEnvelope(nanRaw);
    assert.equal(resNan.status, 'recovered_corrupt');
    assert.match(resNan.reason, /walletNtd/);
  });

  it('4.09 accumulates ODO km, wallet NTD, hub reputation, tier unlocks, repairs, and badges', () => {
    const start = createDefaultCareerPayload();
    const afterShift1 = applyShiftSettlementToCareer(start, {
      drivenDistanceKm: 42.65,
      netPayoutNtd: 3800,
      repairCostNtd: 300,
      depotId: 'YULI_ZHONGSHAN',
      reputationDelta: 30,
      unlockVehicleTiers: ['TIER_2A_BOX_3T5'],
      activeVehicleTier: 'TIER_2A_BOX_3T5',
      wearDeltaByTier: { TIER_1_COMPACT_VAN: -12 },
      earnedRouteBadgeIds: ['badge_tai9_rift_valley', 'badge_yuchang_tunnel'],
      markOnboardingCompleted: true,
    });

    assert.equal(afterShift1.odometerKm, 14328.65);
    assert.equal(afterShift1.walletNtd, start.walletNtd + 3500);
    assert.equal(afterShift1.hubReputation.YULI_ZHONGSHAN, 30);
    assert.ok(afterShift1.unlockedVehicleTiers.includes('TIER_2A_BOX_3T5'));
    assert.equal(afterShift1.activeVehicleTier, 'TIER_2A_BOX_3T5');
    assert.equal(afterShift1.vehicleConditionByTier.TIER_1_COMPACT_VAN, 88);
    assert.deepEqual(afterShift1.completedRouteBadges, [
      'badge_tai9_rift_valley',
      'badge_yuchang_tunnel',
    ]);
    assert.equal(afterShift1.completedShiftCount, 1);
    assert.equal(afterShift1.onboardingCompleted, true);

    const afterRepair = applyShiftSettlementToCareer(afterShift1, {
      drivenDistanceKm: 18.35,
      netPayoutNtd: 2200,
      repairCostNtd: 500,
      depotId: 'YULI_ZHONGSHAN',
      reputationDelta: 15,
      repairedConditionByTier: { TIER_1_COMPACT_VAN: 100 },
      earnedRouteBadgeIds: ['badge_yuchang_tunnel', 'badge_tai11_coast'],
    });
    assert.equal(afterRepair.odometerKm, 14347.0);
    assert.equal(afterRepair.vehicleConditionByTier.TIER_1_COMPACT_VAN, 100);
    assert.deepEqual(afterRepair.completedRouteBadges, [
      'badge_tai9_rift_valley',
      'badge_yuchang_tunnel',
      'badge_tai11_coast',
    ]);
    assert.equal(afterRepair.completedShiftCount, 2);
  });

  it('4.10 saves and loads via pure KeyValueStorageLike adapter including throwing storage fallback', () => {
    const storage = createMemoryStorage();
    const emptyLoad = loadCareerFromStorage(storage);
    assert.equal(emptyLoad.status, 'empty_default');
    assert.equal(emptyLoad.payload.odometerKm, 14286.0);

    const updated = applyShiftSettlementToCareer(emptyLoad.payload, {
      drivenDistanceKm: 14.0,
      netPayoutNtd: 1600,
      depotId: 'GUANGFU_SUGAR',
      reputationDelta: 12,
    });
    saveCareerToStorage(storage, updated, '2026-12-22T05:30:00.000Z');

    const validLoad = loadCareerFromStorage(storage);
    assert.equal(validLoad.status, 'ok');
    assert.equal(validLoad.payload.odometerKm, 14300.0);

    const throwingStorage = {
      getItem() {
        throw new Error('QuotaExceededOrSecurityBlocked');
      },
      setItem() {},
    };
    const errLoad = loadCareerFromStorage(throwingStorage);
    assert.equal(errLoad.status, 'recovered_corrupt');
    assert.equal(errLoad.reason, 'storage_read_error');
  });
});

describe('5. Onboarding Flow (5-Step Coach State Machine, Query Flags & Camera Prompts)', () => {
  it('5.01 defines exact 5-step onboarding sequence', () => {
    assert.deepEqual(ONBOARDING_STEP_ORDER, [
      'choose_hub_or_quickplay',
      'cockpit_controls_check',
      'legal_bay_park',
      'pda_scan_and_deliver',
      'shift_settlement_complete',
    ]);
  });

  it('5.02 formats exact camera toggle prompt strings per gamepad profile', () => {
    assert.equal(formatCameraTogglePrompt('dualsense'), 'R3 1P/3P');
    assert.equal(formatCameraTogglePrompt('dualshock4'), 'R3 1P/3P');
    assert.equal(formatCameraTogglePrompt('xbox_standard'), 'RS 1P/3P');
    assert.equal(formatCameraTogglePrompt('generic'), 'V 1P/3P');
  });

  it('5.03 advances forward through all 5 steps to completion', () => {
    let st = createOnboardingState('dualsense');
    assert.equal(st.currentStepId, 'choose_hub_or_quickplay');

    st = advanceOnboardingOnEvent(st, 'lobby_confirmed');
    assert.equal(st.currentStepId, 'cockpit_controls_check');

    st = advanceOnboardingOnEvent(st, 'cockpit_checked');
    assert.equal(st.currentStepId, 'legal_bay_park');

    st = advanceOnboardingOnEvent(st, 'bay_parked');
    assert.equal(st.currentStepId, 'pda_scan_and_deliver');

    st = advanceOnboardingOnEvent(st, 'parcel_delivered');
    assert.equal(st.currentStepId, 'shift_settlement_complete');
    assert.equal(st.isCompleted, false);

    st = advanceOnboardingOnEvent(st, 'settlement_confirmed');
    assert.equal(st.isCompleted, true);
    assert.equal(st.completedSteps.length, 5);
  });

  it('5.04 supports step_back transition and clamps cleanly at step 0', () => {
    let st = createOnboardingState('xbox_standard');
    const clampedAtZero = advanceOnboardingOnEvent(st, 'step_back');
    assert.equal(clampedAtZero.stepIndex, 0);
    assert.equal(clampedAtZero.currentStepId, 'choose_hub_or_quickplay');

    st = advanceOnboardingOnEvent(st, 'lobby_confirmed');
    st = advanceOnboardingOnEvent(st, 'cockpit_checked');
    assert.equal(st.currentStepId, 'legal_bay_park');

    st = advanceOnboardingOnEvent(st, 'step_back');
    assert.equal(st.currentStepId, 'cockpit_controls_check');
    assert.equal(st.isCompleted, false);
  });

  it('5.05 ignores out-of-order gameplay events while updating controller profile if switched', () => {
    const st = createOnboardingState('generic');
    const switched = advanceOnboardingOnEvent(st, 'parcel_delivered', 'dualsense');
    assert.equal(switched.currentStepId, 'choose_hub_or_quickplay');
    assert.equal(switched.gamepadProfile, 'dualsense');
    assert.equal(switched.coachPill.cameraPrompt, 'R3 1P/3P');
  });

  it('5.06 supports skipOnboarding and replayOnboarding incrementing replayCount', () => {
    const initial = createOnboardingState('xbox_standard');
    const skipped = skipOnboarding(initial);
    assert.equal(skipped.isSkipped, true);

    const afterEvent = advanceOnboardingOnEvent(skipped, 'lobby_confirmed');
    assert.equal(afterEvent.currentStepId, 'choose_hub_or_quickplay');
    assert.equal(afterEvent.isSkipped, true);

    const replayed = replayOnboarding(afterEvent, 'generic');
    assert.equal(replayed.isSkipped, false);
    assert.equal(replayed.isCompleted, false);
    assert.equal(replayed.currentStepId, 'choose_hub_or_quickplay');
    assert.equal(replayed.replayCount, 1);
    assert.equal(replayed.coachPill.cameraPrompt, 'V 1P/3P');
  });

  it('5.07 produces non-empty Traditional Chinese coach pills for all 20 step x profile pairs', () => {
    for (const profile of GAMEPAD_PROFILE_IDS) {
      for (const stepId of ONBOARDING_STEP_ORDER) {
        const pill = buildOnboardingCoachPill(stepId, profile);
        assert.equal(pill.stepId, stepId);
        assert.equal(pill.totalSteps, 5);
        assert.equal(pill.nonBlocking, true);
        assert.ok(pill.titleZh.length >= 6);
        assert.ok(pill.hintZh.length >= 10);
        assert.ok(pill.primaryActionPromptZh.length >= 3);
        assert.equal(pill.cameraPrompt, formatCameraTogglePrompt(profile));
      }
    }
  });

  it('5.08 parses autostart, hub, landmark query parameters and malformed percent escapes safely', () => {
    const f1 = parseLaunchQueryFlags('?autostart=1&hub=guangfu_sugar&landmark=CHISHANG_PADDIES');
    assert.equal(f1.autostart, true);
    assert.equal(f1.hubId, 'GUANGFU_SUGAR');
    assert.equal(f1.landmarkId, 'chishang_paddies');

    const f2 = parseLaunchQueryFlags(
      'https://sim.local/play?autostart=0&hub=INVALID_HUB&landmark=chenggong_harbor&bad=%E0%A4%A#cockpit',
    );
    assert.equal(f2.autostart, false);
    assert.equal(f2.hubId, null);
    assert.equal(f2.landmarkId, 'chenggong_harbor');

    const fEmpty = parseLaunchQueryFlags('');
    assert.equal(fEmpty.autostart, false);
    assert.equal(fEmpty.hubId, null);
    assert.equal(fEmpty.landmarkId, null);
  });
});

describe('6. Dispatch Lobby Catalog, Real Street Anchors & Landmark Manifest Sync', () => {
  it('6.01 lists all 7 East-Taiwan 營業所 hubs in catalog order', () => {
    const catalog = getDispatchLobbyHubCatalog();
    assert.equal(catalog.length, 7);
    assert.deepEqual(
      catalog.map((c) => c.depotId),
      EAST_TAIWAN_DEPOT_IDS,
    );
  });

  it('6.02 verifies 花蓮, 吉安, 光復, 瑞穗 street anchors match M3 real addresses', () => {
    const expectedNorthMid = {
      HUALIEN_MEILUN: ['花蓮市美崙工業區美工九街5號', '美工路55號', '中美路398號'],
      JIAN_ZHONGZHENG: ['吉安鄉南海十街142號', '中山路三段415號'],
      GUANGFU_SUGAR: ['光復鄉大安村中興路293號', '中正路一段124號'],
      RUISUI_STATION: ['瑞穗鄉中正南路一段120號'],
    };
    for (const [depotId, substrings] of Object.entries(expectedNorthMid)) {
      const card = getLobbyHubCardById(depotId);
      assert.ok(card);
      const joined = card.streetAnchorsZh.join(' | ');
      for (const s of substrings) {
        assert.ok(joined.includes(s), `${depotId} missing ${s}`);
      }
    }
  });

  it('6.03 verifies 玉里, 池上, 成功 street anchors match M3 real addresses', () => {
    const expectedSouthCoast = {
      YULI_ZHONGSHAN: ['玉里鎮興國路一段150號・230號', '中華路425之1號', '中山路二段86號'],
      CHISHANG_FUXING: ['池上鄉中山路201號', '中東三路32號'],
      CHENGGONG_HARBOR: ['成功鎮三仙里芝田路5之3號', '中華路77號'],
    };
    for (const [depotId, substrings] of Object.entries(expectedSouthCoast)) {
      const card = getLobbyHubCardById(depotId);
      assert.ok(card);
      const joined = card.streetAnchorsZh.join(' | ');
      for (const s of substrings) {
        assert.ok(joined.includes(s), `${depotId} missing ${s}`);
      }
    }
  });

  it('6.04 exposes exact 3 Free-Roam Landmark Tour presets with canonical M4 centers and headers', () => {
    const presets = getLandmarkTourPresets();
    assert.equal(presets.length, 3);

    const port = getLandmarkTourPresetById('hualien_port');
    assert.equal(port.headerZh, '花蓮港碼頭貨櫃聯運調度');
    assert.deepEqual(port.centerXZ, { x: 640, z: 480 });
    assert.equal(port.cullRadiusM, 420);

    const chishang = getLandmarkTourPresetById('chishang_paddies');
    assert.equal(chishang.headerZh, '台9 縱谷池上稻浪農產專線');
    assert.deepEqual(chishang.centerXZ, { x: -320, z: -8450 });
    assert.equal(chishang.cullRadiusM, 420);

    const chenggong = getLandmarkTourPresetById('chenggong_harbor');
    assert.equal(chenggong.headerZh, '台11 成功漁港鮮魚冷鏈專線');
    assert.deepEqual(chenggong.centerXZ, { x: 1480, z: -11200 });
    assert.equal(chenggong.cullRadiusM, 420);
  });

  it('6.05 syncManifestToZone for hualien_port, chishang_paddies, chenggong_harbor never leaks stale 光復 default', () => {
    for (const [zoneId, expectedHeader] of [
      ['hualien_port', '花蓮港碼頭貨櫃聯運調度'],
      ['chishang_paddies', '台9 縱谷池上稻浪農產專線'],
      ['chenggong_harbor', '台11 成功漁港鮮魚冷鏈專線'],
    ]) {
      const m = syncManifestToZone(zoneId);
      assert.equal(m.headerZh, expectedHeader);
      assert.equal(m.headerZh.includes('光復'), false);
      assert.equal(JSON.stringify(m.stops).includes('光復'), false);
      assert.ok(m.stops.length >= 2);
    }
  });

  it('6.06 syncManifestToZone returns 光復中正門市 CVS showcase manifest when explicitly requested', () => {
    const mGuangfuCvs = syncManifestToZone('光復中正門市');
    assert.equal(mGuangfuCvs.zoneKey, 'guangfu_zhongzheng_cvs');
    assert.ok(mGuangfuCvs.headerZh.includes('光復中正門市'));
    assert.ok(mGuangfuCvs.stops.some((s) => s.labelZh === '光復中正門市'));
    assert.ok(
      mGuangfuCvs.stops.some((s) => s.addressZh.includes('光復鄉中正路一段124號')),
    );
  });

  it('6.07 resolveLobbySelection validates continue and starter hub_shift launches', () => {
    const starterCareer = createDefaultCareerPayload();

    const cont = resolveLobbySelection(starterCareer, { mode: 'continue' });
    assert.equal(cont.allowed, true);
    assert.equal(cont.resolvedDepotId, 'HUALIEN_MEILUN');
    assert.equal(cont.resolvedVehicleTier, 'TIER_1_COMPACT_VAN');

    const guangfuShift = resolveLobbySelection(starterCareer, {
      mode: 'hub_shift',
      depotId: 'GUANGFU_SUGAR',
    });
    assert.equal(guangfuShift.allowed, true);
    assert.equal(guangfuShift.resolvedDepotId, 'GUANGFU_SUGAR');
  });

  it('6.08 resolveLobbySelection rejects locked hubs and locked vehicle tiers until unlocked', () => {
    const starterCareer = createDefaultCareerPayload();

    const lockedHub = resolveLobbySelection(starterCareer, {
      mode: 'hub_shift',
      depotId: 'CHENGGONG_HARBOR',
    });
    assert.equal(lockedHub.allowed, false);
    assert.ok(lockedHub.rejectionReason !== null);

    const lockedTier = resolveLobbySelection(starterCareer, {
      mode: 'hub_shift',
      depotId: 'HUALIEN_MEILUN',
      vehicleTier: 'TIER_2B_REEFER_DUAL',
    });
    assert.equal(lockedTier.allowed, false);
    assert.equal(lockedTier.rejectionReason, 'vehicle_tier_locked');

    const veteranCareer = applyShiftSettlementToCareer(starterCareer, {
      drivenDistanceKm: 120,
      netPayoutNtd: 9500,
      depotId: 'CHENGGONG_HARBOR',
      reputationDelta: 55,
      unlockVehicleTiers: ['TIER_2A_BOX_3T5', 'TIER_2B_REEFER_DUAL'],
    });
    const unlockedChenggong = resolveLobbySelection(veteranCareer, {
      mode: 'hub_shift',
      depotId: 'CHENGGONG_HARBOR',
    });
    assert.equal(unlockedChenggong.allowed, true);
    assert.equal(unlockedChenggong.resolvedVehicleTier, 'TIER_2B_REEFER_DUAL');
  });

  it('6.09 resolveLobbySelection supports free_roam_landmark and rejects missing landmarkId', () => {
    const starterCareer = createDefaultCareerPayload();

    const freeRoam = resolveLobbySelection(starterCareer, {
      mode: 'free_roam_landmark',
      landmarkId: 'chenggong_harbor',
    });
    assert.equal(freeRoam.allowed, true);
    assert.equal(freeRoam.resolvedLandmarkId, 'chenggong_harbor');
    assert.deepEqual(freeRoam.spawnXZ, { x: 1480, z: -11200 });
    assert.equal(freeRoam.manifestSync.headerZh, '台11 成功漁港鮮魚冷鏈專線');

    const missingLm = resolveLobbySelection(starterCareer, {
      mode: 'free_roam_landmark',
    });
    assert.equal(missingLm.allowed, false);
    assert.equal(missingLm.rejectionReason, 'invalid_or_missing_landmark_id');
  });

  it('6.10 resolveLobbySelection supports controls_calibration and enforces tier unlock', () => {
    const starterCareer = createDefaultCareerPayload();

    const calibOk = resolveLobbySelection(starterCareer, {
      mode: 'controls_calibration',
      depotId: 'JIAN_ZHONGZHENG',
      vehicleTier: 'TIER_0_SCOOTER_125',
    });
    assert.equal(calibOk.allowed, true);
    assert.equal(calibOk.resolvedDepotId, 'JIAN_ZHONGZHENG');
    assert.equal(calibOk.resolvedVehicleTier, 'TIER_0_SCOOTER_125');

    const calibLocked = resolveLobbySelection(starterCareer, {
      mode: 'controls_calibration',
      vehicleTier: 'TIER_2A_BOX_3T5',
    });
    assert.equal(calibLocked.allowed, false);
    assert.equal(calibLocked.rejectionReason, 'vehicle_tier_locked');
  });
});
