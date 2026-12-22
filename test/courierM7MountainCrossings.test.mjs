import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  BRAKE_THERMAL_FADE_TEMP_C,
  BRAKE_THERMAL_MAX_CAP_TEMP_C,
  BRAKE_THERMAL_WARNING_TEMP_C,
  CLEAN_SHIFT_MAX_STARS,
  DRIVING_PILL_DOM_SELECTOR,
  EAST_TAIWAN_DEPOT_IDS,
  EAST_TAIWAN_HIGHWAY_NAMES,
  FLEET_VEHICLE_TIERS,
  GAMEPAD_PROFILE_IDS,
  HEAVY_COE_RIG_ALLOWED,
  HEAVY_COE_RIG_COUNT,
  M7_MOUNTAIN_CROSSING_MISSIONS,
  MOUNTAIN_AMBIENT_TEMP_C,
  MOUNTAIN_CROSSING_CORRIDOR_IDS,
  ODOMETER_BASELINE_SUFFIX_ZH,
  SAFE_PARODY_BRAND_IDS,
  SAFE_PARODY_BRAND_LABELS_ZH,
  SAFE_PARODY_FUEL_BRAND_ID,
  SAFE_PARODY_FUEL_BRAND_LABEL_ZH,
  STEEP_GRADE_WEAR_THRESHOLD_PCT,
  TA11A_ADVISORY_MAX_KMH,
  TA11A_ADVISORY_MIN_KMH,
  TA11A_GUANGFENG_LENGTH_KM,
  TA11A_GUANGFENG_LENGTH_M,
  TA11A_GUANGFENG_MAX_GRADE_PCT,
  TA30_YUCHANG_MAX_GRADE_PCT,
  VIOLATION_STAR_RATING_CAP,
  YUCHANG_HEADLIGHT_VIOLATION_NTD,
  YUCHANG_LANE_CHANGE_VIOLATION_NTD,
  YUCHANG_PRE_PORTAL_LIGHT_PROMPT_M,
  YUCHANG_SAFE_FOLLOWING_DISTANCE_M,
  YUCHANG_SPEED_VIOLATION_NTD,
  YUCHANG_TUNNEL_BORE_LENGTH_M,
  YUCHANG_TUNNEL_EAST_PORTAL_ELEV_M,
  YUCHANG_TUNNEL_ENFORCEMENT_KMH,
  YUCHANG_TUNNEL_SPEED_GRACE_KMH,
  YUCHANG_TUNNEL_SPEED_LIMIT_KMH,
  YUCHANG_TUNNEL_WEST_PORTAL_ELEV_M,
  buildClosedLoopNetworkGraph,
  classifyBrakeThermalAlert,
  compareCrossCorridorRoutes,
  computeCappedShiftStarRating,
  computePortalEyeAdaptationLuminance,
  createInitialTunnelComplianceState,
  evaluateMountainMissionCompletion,
  formatOdometerBaselineLabel,
  getMountainCrossingMissionSpec,
  getMountainCrossingProfile,
  getVehicleTierMountainSpec,
  getYuchangTunnelComplianceRule,
  listMountainCrossingMissions,
  resolveCockpitHudVisibility,
  resolveTunnelComplianceBadge,
  sampleCorridorElevationAndGrade,
  stepMountainGradeThermalAndFuel,
  stepTunnelCompliance,
  verifyDepotReachabilityAndLoop,
} from '../src/courier/m7/index.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '../src/courier/m7');

describe('Suite 1 — Canonical M3–M6 Literals, Fleet Boundary & Pure-TS Source Hygiene', () => {
  it('1.01 enforces exact 4 FleetVehicleTier literals and zero heavy COE rigs', () => {
    assert.deepEqual(FLEET_VEHICLE_TIERS, [
      'TIER_0_SCOOTER_125',
      'TIER_1_COMPACT_VAN',
      'TIER_2A_BOX_3T5',
      'TIER_2B_REEFER_DUAL',
    ]);
    assert.equal(HEAVY_COE_RIG_ALLOWED, false);
    assert.equal(HEAVY_COE_RIG_COUNT, 0);
  });

  it('1.02 enforces exact 12 SafeParodyBrandId literals plus east_oil fuel parody', () => {
    assert.equal(SAFE_PARODY_BRAND_IDS.length, 12);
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
    assert.equal(SAFE_PARODY_FUEL_BRAND_ID, 'east_oil');
    assert.equal(SAFE_PARODY_FUEL_BRAND_LABEL_ZH, '東油加油站');
    assert.equal(SAFE_PARODY_BRAND_LABELS_ZH.east_oil, '東油加油站');
    assert.equal(SAFE_PARODY_BRAND_LABELS_ZH.jupi_smartbox, '橘皮智取店');
  });

  it('1.03 verifies every safe parody brand has a non-empty Traditional Chinese label', () => {
    const allIds = SAFE_PARODY_BRAND_IDS.concat([SAFE_PARODY_FUEL_BRAND_ID]);
    for (const id of allIds) {
      const label = SAFE_PARODY_BRAND_LABELS_ZH[id];
      assert.equal(typeof label, 'string');
      assert.ok(label.length >= 3);
    }
  });

  it('1.04 enforces exact 7 EastTaiwanDepotId literals', () => {
    assert.equal(EAST_TAIWAN_DEPOT_IDS.length, 7);
    assert.deepEqual(EAST_TAIWAN_DEPOT_IDS, [
      'HUALIEN_MEILUN',
      'JIAN_ZHONGZHENG',
      'GUANGFU_SUGAR',
      'RUISUI_STATION',
      'YULI_ZHONGSHAN',
      'CHISHANG_FUXING',
      'CHENGGONG_HARBOR',
    ]);
  });

  it('1.05 enforces exact 6 EastTaiwanHighwayName literals', () => {
    assert.deepEqual(EAST_TAIWAN_HIGHWAY_NAMES, [
      '台9線',
      '台11線',
      '台30線玉長公路',
      '193縣道',
      '花64瑞港公路',
      '台11甲光豐公路',
    ]);
  });

  it('1.06 enforces exact 4 GamepadProfileId literals and 2 M7 corridor IDs', () => {
    assert.deepEqual(GAMEPAD_PROFILE_IDS, [
      'xbox_standard',
      'dualshock4',
      'dualsense',
      'generic',
    ]);
    assert.deepEqual(MOUNTAIN_CROSSING_CORRIDOR_IDS, [
      'TA30_YUCHANG_CROSSING',
      'TA11A_GUANGFENG_CROSSING',
    ]);
  });

  it('1.07 verifies exact tunnel and mountain thermal canonical constants', () => {
    assert.equal(YUCHANG_TUNNEL_BORE_LENGTH_M, 2660);
    assert.equal(YUCHANG_TUNNEL_WEST_PORTAL_ELEV_M, 215);
    assert.equal(YUCHANG_TUNNEL_EAST_PORTAL_ELEV_M, 180);
    assert.equal(YUCHANG_TUNNEL_SPEED_LIMIT_KMH, 50);
    assert.equal(YUCHANG_TUNNEL_SPEED_GRACE_KMH, 5);
    assert.equal(YUCHANG_TUNNEL_ENFORCEMENT_KMH, 55);
    assert.equal(YUCHANG_PRE_PORTAL_LIGHT_PROMPT_M, 150);
    assert.equal(YUCHANG_HEADLIGHT_VIOLATION_NTD, 1200);
    assert.equal(YUCHANG_SPEED_VIOLATION_NTD, 1200);
    assert.equal(YUCHANG_LANE_CHANGE_VIOLATION_NTD, 900);
    assert.equal(YUCHANG_SAFE_FOLLOWING_DISTANCE_M, 50);
    assert.equal(MOUNTAIN_AMBIENT_TEMP_C, 35);
    assert.equal(BRAKE_THERMAL_WARNING_TEMP_C, 220);
    assert.equal(BRAKE_THERMAL_FADE_TEMP_C, 280);
    assert.equal(BRAKE_THERMAL_MAX_CAP_TEMP_C, 420);
    assert.equal(STEEP_GRADE_WEAR_THRESHOLD_PCT, 6.0);
    assert.equal(TA30_YUCHANG_MAX_GRADE_PCT, 8.5);
    assert.equal(TA11A_GUANGFENG_MAX_GRADE_PCT, 9.0);
  });

  it('1.08 verifies all exported canonical arrays are deeply Object.isFrozen', () => {
    assert.equal(Object.isFrozen(FLEET_VEHICLE_TIERS), true);
    assert.equal(Object.isFrozen(SAFE_PARODY_BRAND_IDS), true);
    assert.equal(Object.isFrozen(SAFE_PARODY_BRAND_LABELS_ZH), true);
    assert.equal(Object.isFrozen(EAST_TAIWAN_DEPOT_IDS), true);
    assert.equal(Object.isFrozen(EAST_TAIWAN_HIGHWAY_NAMES), true);
    assert.equal(Object.isFrozen(GAMEPAD_PROFILE_IDS), true);
    assert.equal(Object.isFrozen(MOUNTAIN_CROSSING_CORRIDOR_IDS), true);
  });

  it('1.09 scans all 7 TypeScript modules for zero engine/DOM/nondeterministic globals', () => {
    const files = fs.readdirSync(SRC_DIR).filter((f) => f.endsWith('.ts'));
    assert.equal(files.length, 7);
    const markerA = new RegExp(`\\b${'TO' + 'DO'}\\b`);
    const markerB = new RegExp(`\\b${'FIX' + 'ME'}\\b`);
    const forbiddenPatterns = [
      /\bBabylon/i,
      /\bHavok/i,
      /\bwindow\b/,
      /\bdocument\b/,
      /\bnavigator\b/,
      /\blocalStorage\b/,
      /\bAudioContext\b/,
      /Date\.now\s*\(/,
      /Math\.random\s*\(/,
      /\benum\s+[A-Za-z]/,
      /\bnamespace\s+[A-Za-z]/,
      markerA,
      markerB,
    ];
    for (const file of files) {
      const src = fs.readFileSync(path.join(SRC_DIR, file), 'utf8');
      for (const pat of forbiddenPatterns) {
        assert.equal(pat.test(src), false, `Forbidden pattern ${pat} found in ${file}`);
      }
    }
  });

  it('1.10 scans all 7 TypeScript modules for zero real corporate trademarks and relative .ts imports', () => {
    const files = fs.readdirSync(SRC_DIR).filter((f) => f.endsWith('.ts'));
    const bannedBrands = [
      /7-ELEVEN/i,
      /FamilyMart/i,
      /黑貓宅急便/,
      /新竹物流/,
      /宅配通/,
      /嘉里大榮/,
      /蝦皮/,
      /中華郵政/,
      /台灣中油/,
      /中國石油/,
      /\bToyota\b/i,
      /\bMitsubishi\b/i,
      /\bFuso\b/i,
      /\bHino\b/i,
      /\bIsuzu\b/i,
      /\bGogoro\b/i,
    ];
    for (const file of files) {
      const src = fs.readFileSync(path.join(SRC_DIR, file), 'utf8');
      for (const pat of bannedBrands) {
        assert.equal(pat.test(src), false, `Real trademark ${pat} leaked in ${file}`);
      }
      const importMatches = Array.from(src.matchAll(/from\s+['"]([^'"]+)['"]/g));
      for (const m of importMatches) {
        assert.ok(
          m[1].startsWith('./') && m[1].endsWith('.ts'),
          `Non-relative or non-.ts import ${m[1]} in ${file}`,
        );
      }
    }
  });
});

describe('Suite 2 — Mountain Corridor Topology (台30 玉長 + 台11甲 光豐 & Closed-Loop Graph)', () => {
  it('2.01 verifies 台30線玉長公路 exact 2,660 m bore and ~215 m -> ~180 m portals', () => {
    const ta30 = getMountainCrossingProfile('TA30_YUCHANG_CROSSING');
    assert.equal(ta30.highwayName, '台30線玉長公路');
    assert.equal(ta30.hasBoredTunnel, true);
    assert.equal(ta30.tunnelNameZh, '玉長隧道');
    assert.equal(ta30.tunnelBoreLengthM, 2660);
    assert.equal(ta30.westPortalElevM, 215);
    assert.equal(ta30.eastPortalElevM, 180);
    assert.equal(ta30.eastPortalDistanceM - ta30.westPortalDistanceM, 2660);
  });

  it('2.02 verifies 台30線玉長公路 maximum grade is strictly <= 8.5%', () => {
    const ta30 = getMountainCrossingProfile('TA30_YUCHANG_CROSSING');
    assert.ok(ta30.peakMeasuredGradePct <= 8.5);
    assert.ok(ta30.peakMeasuredGradePct >= 6.5);
    for (let d = 0; d <= ta30.totalLengthM; d += 100) {
      const sample = sampleCorridorElevationAndGrade('TA30_YUCHANG_CROSSING', d, 'VALLEY_TO_COAST');
      assert.ok(sample.absGradePct <= 8.5, `Grade ${sample.absGradePct}% exceeded 8.5% at ${d} m`);
    }
  });

  it('2.03 verifies 台11甲光豐公路 exact 19.2 km length, <= 9.0% grade, and 35–40 km/h advisory', () => {
    const ta11a = getMountainCrossingProfile('TA11A_GUANGFENG_CROSSING');
    assert.equal(ta11a.highwayName, '台11甲光豐公路');
    assert.equal(ta11a.totalLengthKm, TA11A_GUANGFENG_LENGTH_KM);
    assert.equal(ta11a.totalLengthKm, 19.2);
    assert.equal(ta11a.totalLengthM, 19200);
    assert.equal(ta11a.hasBoredTunnel, false);
    assert.equal(ta11a.tunnelBoreLengthM, 0);
    assert.equal(ta11a.advisorySpeedMinKmh, TA11A_ADVISORY_MIN_KMH);
    assert.equal(ta11a.advisorySpeedMaxKmh, TA11A_ADVISORY_MAX_KMH);
    assert.ok(ta11a.hairpinCount >= 10);
    assert.ok(ta11a.peakMeasuredGradePct <= 9.0);
    assert.ok(ta11a.peakMeasuredGradePct >= 8.0);
  });

  it('2.04 samples every 100 m along 台11甲光豐公路 confirming grade <= 9.0% and advisory 35–40 km/h', () => {
    for (let d = 0; d <= TA11A_GUANGFENG_LENGTH_M; d += 100) {
      const sample = sampleCorridorElevationAndGrade('TA11A_GUANGFENG_CROSSING', d, 'VALLEY_TO_COAST');
      assert.ok(sample.absGradePct <= 9.0, `Grade ${sample.absGradePct}% > 9.0% at ${d} m`);
      assert.ok(sample.advisorySpeedKmh >= 35 && sample.advisorySpeedKmh <= 40);
      assert.equal(sample.inTunnelBore, false);
      assert.equal(sample.signedDistanceFromEntryPortalM, null);
    }
  });

  it('2.05 samples west portal, mid-bore, and east portal inside 玉長隧道 accurately', () => {
    const ta30 = getMountainCrossingProfile('TA30_YUCHANG_CROSSING');
    const westSample = sampleCorridorElevationAndGrade(
      'TA30_YUCHANG_CROSSING',
      ta30.westPortalDistanceM,
      'VALLEY_TO_COAST',
    );
    const midSample = sampleCorridorElevationAndGrade(
      'TA30_YUCHANG_CROSSING',
      ta30.westPortalDistanceM + 1330,
      'VALLEY_TO_COAST',
    );
    const eastSample = sampleCorridorElevationAndGrade(
      'TA30_YUCHANG_CROSSING',
      ta30.eastPortalDistanceM,
      'VALLEY_TO_COAST',
    );

    assert.equal(westSample.inTunnelBore, true);
    assert.equal(westSample.elevationM, 215);
    assert.equal(westSample.signedDistanceFromEntryPortalM, 0);

    assert.equal(midSample.inTunnelBore, true);
    assert.equal(midSample.elevationM, 197.5);
    assert.equal(midSample.signedDistanceFromEntryPortalM, 1330);

    assert.equal(eastSample.inTunnelBore, true);
    assert.equal(eastSample.elevationM, 180);
    assert.equal(eastSample.signedDistanceFromEntryPortalM, 2660);
  });

  it('2.06 computes exact COAST_TO_VALLEY portal entry offset when entering 玉長隧道 from east coast', () => {
    const ta30 = getMountainCrossingProfile('TA30_YUCHANG_CROSSING');
    const eastEntryFromCoastM = ta30.totalLengthM - ta30.eastPortalDistanceM;
    const atEastPortal = sampleCorridorElevationAndGrade(
      'TA30_YUCHANG_CROSSING',
      eastEntryFromCoastM,
      'COAST_TO_VALLEY',
    );
    const atWestExit = sampleCorridorElevationAndGrade(
      'TA30_YUCHANG_CROSSING',
      eastEntryFromCoastM + 2660,
      'COAST_TO_VALLEY',
    );

    assert.equal(atEastPortal.inTunnelBore, true);
    assert.equal(atEastPortal.elevationM, 180);
    assert.equal(atEastPortal.signedDistanceFromEntryPortalM, 0);
    assert.ok(atEastPortal.signedGradePct > 0);

    assert.equal(atWestExit.inTunnelBore, true);
    assert.equal(atWestExit.elevationM, 215);
    assert.equal(atWestExit.signedDistanceFromEntryPortalM, 2660);
  });

  it('2.07 inverts signedGradePct symmetrically when crossing COAST_TO_VALLEY vs VALLEY_TO_COAST', () => {
    const ta30 = getMountainCrossingProfile('TA30_YUCHANG_CROSSING');
    const distFromWest = 9500;
    const distFromEast = ta30.totalLengthM - distFromWest;

    const v2c = sampleCorridorElevationAndGrade('TA30_YUCHANG_CROSSING', distFromWest, 'VALLEY_TO_COAST');
    const c2v = sampleCorridorElevationAndGrade('TA30_YUCHANG_CROSSING', distFromEast, 'COAST_TO_VALLEY');

    assert.equal(v2c.elevationM, c2v.elevationM);
    assert.equal(v2c.signedGradePct, -c2v.signedGradePct);
    assert.ok(v2c.signedGradePct < 0);
    assert.ok(c2v.signedGradePct > 0);
  });

  it('2.08 clamps out-of-range sample distances safely to [0, totalLengthM]', () => {
    const under = sampleCorridorElevationAndGrade('TA11A_GUANGFENG_CROSSING', -999, 'VALLEY_TO_COAST');
    const over = sampleCorridorElevationAndGrade('TA11A_GUANGFENG_CROSSING', 99999, 'VALLEY_TO_COAST');
    assert.equal(under.distanceAlongTraverseM, 0);
    assert.equal(under.elevationM, 128);
    assert.equal(over.distanceAlongTraverseM, 19200);
    assert.equal(over.elevationM, 16);
  });

  it('2.09 builds closed-loop network graph connecting all 7 depots and closing 台9 <-> 台11', () => {
    const graph = buildClosedLoopNetworkGraph();
    assert.equal(graph.closesTa9ToTa11Loop, true);
    assert.equal(graph.depotIds.length, 7);

    const verification = verifyDepotReachabilityAndLoop(graph);
    assert.equal(verification.allSevenDepotsReachable, true);
    assert.equal(verification.reachableDepotCount, 7);
    assert.equal(verification.hasTa9Ta30Ta11Ta11aClosedRing, true);
  });

  it('2.10 includes all 6 canonical East-Taiwan highway names and bidirectional symmetry in graph edges', () => {
    const graph = buildClosedLoopNetworkGraph();
    const edgeHighways = new Set(graph.edges.map((e) => e.highwayName));
    for (const hwy of EAST_TAIWAN_HIGHWAY_NAMES) {
      assert.equal(edgeHighways.has(hwy), true, `Missing highway ${hwy} in network graph`);
    }
    for (const edge of graph.edges) {
      const reverse = graph.edges.find(
        (e) =>
          e.fromNodeId === edge.toNodeId &&
          e.toNodeId === edge.fromNodeId &&
          e.highwayName === edge.highwayName,
      );
      assert.ok(reverse !== undefined, `Missing reverse edge for ${edge.edgeId}`);
      assert.equal(reverse.distanceKm, edge.distanceKm);
    }
  });
});

describe('Suite 3 — MOTC 玉長隧道 Compliance Engine (Lights, Speed, Lane Change, Spacing & Luminance)', () => {
  it('3.01 returns exact MOTC 玉長隧道 compliance rule contract', () => {
    const rule = getYuchangTunnelComplianceRule();
    assert.equal(rule.boreLengthM, 2660);
    assert.equal(rule.speedLimitKmh, 50);
    assert.equal(rule.speedGraceKmh, 5);
    assert.equal(rule.enforcementThresholdKmh, 55);
    assert.equal(rule.prePortalLightPromptM, 150);
    assert.equal(rule.headlightViolationNtd, 1200);
    assert.equal(rule.speedViolationNtd, 1200);
    assert.equal(rule.laneChangeViolationNtd, 900);
    assert.equal(rule.safeFollowingDistanceM, 50);
    assert.equal(rule.mandatoryHeadlightSignZh, '請開頭燈');
    assert.equal(rule.noLaneChangeSignZh, '禁變換車道');
  });

  it('3.02 stays compliant outside pre-portal zone (>150 m before portal) even with lights off', () => {
    const s0 = createInitialTunnelComplianceState();
    const s1 = stepTunnelCompliance(s0, {
      signedDistanceFromEntryPortalM: -180,
      speedKmh: 58,
      headlightsOn: false,
      laneChangeExecuted: false,
      followingDistanceM: 35,
      timestampMs: 1000,
    });
    assert.equal(s1.inPrePortalZone, false);
    assert.equal(s1.inTunnelBore, false);
    assert.equal(s1.prePortalLightPromptActive, false);
    assert.equal(s1.badgeState, '合規 ✓');
    assert.equal(s1.totalViolationsCount, 0);
    assert.equal(s1.totalPenaltyNtd, 0);
  });

  it('3.03 activates 150 m pre-portal headlight prompt at exact -150 m boundary without fining', () => {
    const s0 = createInitialTunnelComplianceState();
    const s1 = stepTunnelCompliance(s0, {
      signedDistanceFromEntryPortalM: -150,
      speedKmh: 48,
      headlightsOn: false,
      laneChangeExecuted: false,
      followingDistanceM: 80,
      timestampMs: 2000,
    });
    assert.equal(s1.inPrePortalZone, true);
    assert.equal(s1.inTunnelBore, false);
    assert.equal(s1.prePortalLightPromptActive, true);
    assert.equal(s1.badgeState, '請立即開頭燈');
    assert.equal(s1.totalViolationsCount, 0);
    assert.equal(s1.totalPenaltyNtd, 0);
  });

  it('3.04 clears pre-portal prompt when headlights are turned on within 150 m of portal', () => {
    const s0 = createInitialTunnelComplianceState();
    const s1 = stepTunnelCompliance(s0, {
      signedDistanceFromEntryPortalM: -75,
      speedKmh: 48,
      headlightsOn: true,
      laneChangeExecuted: false,
      followingDistanceM: 80,
      timestampMs: 2500,
    });
    assert.equal(s1.inPrePortalZone, true);
    assert.equal(s1.prePortalLightPromptActive, false);
    assert.equal(s1.badgeState, '合規 ✓');
  });

  it('3.05 charges NT$ 1,200 headlight violation upon entering 2,660 m bore with lights off (latched)', () => {
    let state = createInitialTunnelComplianceState();
    state = stepTunnelCompliance(state, {
      signedDistanceFromEntryPortalM: 25,
      speedKmh: 46,
      headlightsOn: false,
      laneChangeExecuted: false,
      followingDistanceM: null,
      timestampMs: 3000,
    });
    assert.equal(state.inTunnelBore, true);
    assert.equal(state.badgeState, '請立即開頭燈');
    assert.equal(state.totalViolationsCount, 1);
    assert.equal(state.totalPenaltyNtd, 1200);
    assert.equal(state.stepViolations[0]?.kind, 'HEADLIGHT_OFF_IN_BORE');

    const stateNext = stepTunnelCompliance(state, {
      signedDistanceFromEntryPortalM: 120,
      speedKmh: 46,
      headlightsOn: false,
      laneChangeExecuted: false,
      followingDistanceM: null,
      timestampMs: 4000,
    });
    assert.equal(stateNext.totalViolationsCount, 1);
    assert.equal(stateNext.totalPenaltyNtd, 1200);
  });

  it('3.06 re-arms headlight violation latch if driver turns headlights on then switches them off again mid-bore', () => {
    let state = createInitialTunnelComplianceState();
    state = stepTunnelCompliance(state, {
      signedDistanceFromEntryPortalM: 100,
      speedKmh: 45,
      headlightsOn: false,
      laneChangeExecuted: false,
      followingDistanceM: 60,
      timestampMs: 1000,
    });
    state = stepTunnelCompliance(state, {
      signedDistanceFromEntryPortalM: 400,
      speedKmh: 45,
      headlightsOn: true,
      laneChangeExecuted: false,
      followingDistanceM: 60,
      timestampMs: 2000,
    });
    assert.equal(state.badgeState, '合規 ✓');
    state = stepTunnelCompliance(state, {
      signedDistanceFromEntryPortalM: 800,
      speedKmh: 45,
      headlightsOn: false,
      laneChangeExecuted: false,
      followingDistanceM: 60,
      timestampMs: 3000,
    });
    assert.equal(state.totalViolationsCount, 2);
    assert.equal(state.totalPenaltyNtd, 2400);
  });

  it('3.07 warns without fining inside +5 km/h grace band including exact 55.0 km/h upper grace bound', () => {
    const s0 = createInitialTunnelComplianceState();
    const s1 = stepTunnelCompliance(s0, {
      signedDistanceFromEntryPortalM: 900,
      speedKmh: 55.0,
      headlightsOn: true,
      laneChangeExecuted: false,
      followingDistanceM: 65,
      timestampMs: 5000,
    });
    assert.equal(s1.isSpeedGraceWarning, true);
    assert.equal(s1.isOverspeedEnforced, false);
    assert.equal(s1.badgeState, '隧道超速警戒');
    assert.equal(s1.totalViolationsCount, 0);
    assert.equal(s1.totalPenaltyNtd, 0);
  });

  it('3.08 enforces NT$ 1,200 overspeed fine when speed exceeds 55 km/h inside bore', () => {
    const s0 = createInitialTunnelComplianceState();
    const s1 = stepTunnelCompliance(s0, {
      signedDistanceFromEntryPortalM: 1330,
      speedKmh: 58.2,
      headlightsOn: true,
      laneChangeExecuted: false,
      followingDistanceM: 70,
      timestampMs: 6000,
    });
    assert.equal(s1.isOverspeedEnforced, true);
    assert.equal(s1.badgeState, '隧道超速警戒');
    assert.equal(s1.totalViolationsCount, 1);
    assert.equal(s1.totalPenaltyNtd, 1200);
    assert.equal(s1.stepViolations[0]?.kind, 'TUNNEL_OVERSPEED');
  });

  it('3.09 enforces NT$ 900 illegal lane-change fine and 禁止變換車道 badge inside bore', () => {
    const s0 = createInitialTunnelComplianceState();
    const s1 = stepTunnelCompliance(s0, {
      signedDistanceFromEntryPortalM: 1800,
      speedKmh: 47,
      headlightsOn: true,
      laneChangeExecuted: true,
      followingDistanceM: 60,
      timestampMs: 7000,
    });
    assert.equal(s1.badgeState, '禁止變換車道');
    assert.equal(s1.totalViolationsCount, 1);
    assert.equal(s1.totalPenaltyNtd, 900);
    assert.equal(s1.stepViolations[0]?.kind, 'ILLEGAL_LANE_CHANGE');
  });

  it('3.10 accumulates simultaneous headlight + overspeed + lane-change fines (NT$ 3,300) in single step', () => {
    const s0 = createInitialTunnelComplianceState();
    const s1 = stepTunnelCompliance(s0, {
      signedDistanceFromEntryPortalM: 1000,
      speedKmh: 62,
      headlightsOn: false,
      laneChangeExecuted: true,
      followingDistanceM: 30,
      timestampMs: 7500,
    });
    assert.equal(s1.stepViolations.length, 3);
    assert.equal(s1.totalViolationsCount, 3);
    assert.equal(s1.totalPenaltyNtd, 1200 + 1200 + 900);
  });

  it('3.11 tracks 50 m safe following distance inside bore accurately (including null lead vehicle)', () => {
    const s0 = createInitialTunnelComplianceState();
    const unsafe = stepTunnelCompliance(s0, {
      signedDistanceFromEntryPortalM: 600,
      speedKmh: 48,
      headlightsOn: true,
      laneChangeExecuted: false,
      followingDistanceM: 49.5,
      timestampMs: 8000,
    });
    const safeExact = stepTunnelCompliance(unsafe, {
      signedDistanceFromEntryPortalM: 650,
      speedKmh: 48,
      headlightsOn: true,
      laneChangeExecuted: false,
      followingDistanceM: 50,
      timestampMs: 9000,
    });
    const safeClearRoad = stepTunnelCompliance(safeExact, {
      signedDistanceFromEntryPortalM: 700,
      speedKmh: 48,
      headlightsOn: true,
      laneChangeExecuted: false,
      followingDistanceM: null,
      timestampMs: 9500,
    });
    assert.equal(unsafe.isFollowingDistanceSafe, false);
    assert.equal(safeExact.isFollowingDistanceSafe, true);
    assert.equal(safeClearRoad.isFollowingDistanceSafe, true);
  });

  it('3.12 verifies all 4 exact compliance badge states via resolveTunnelComplianceBadge', () => {
    assert.equal(
      resolveTunnelComplianceBadge({
        inPrePortalZone: false,
        inTunnelBore: true,
        headlightsOn: true,
        speedKmh: 48,
        laneChangeExecuted: false,
      }),
      '合規 ✓',
    );
    assert.equal(
      resolveTunnelComplianceBadge({
        inPrePortalZone: true,
        inTunnelBore: false,
        headlightsOn: false,
        speedKmh: 48,
        laneChangeExecuted: false,
      }),
      '請立即開頭燈',
    );
    assert.equal(
      resolveTunnelComplianceBadge({
        inPrePortalZone: false,
        inTunnelBore: true,
        headlightsOn: true,
        speedKmh: 53,
        laneChangeExecuted: false,
      }),
      '隧道超速警戒',
    );
    assert.equal(
      resolveTunnelComplianceBadge({
        inPrePortalZone: false,
        inTunnelBore: true,
        headlightsOn: true,
        speedKmh: 48,
        laneChangeExecuted: true,
      }),
      '禁止變換車道',
    );
  });

  it('3.13 produces smooth, bounded [0, 1] portal eye-adaptation luminance curve across daylight & dusk', () => {
    let prev = computePortalEyeAdaptationLuminance(-300);
    assert.equal(prev, 1.0);

    for (let d = -290; d <= 2950; d += 10) {
      const lum = computePortalEyeAdaptationLuminance(d);
      assert.ok(lum >= 0 && lum <= 1, `Luminance ${lum} out of [0,1] at ${d} m`);
      assert.ok(Math.abs(lum - prev) < 0.06, `Discontinuous luminance jump at ${d} m`);
      prev = lum;
    }

    const midBore = computePortalEyeAdaptationLuminance(1330);
    const duskExterior = computePortalEyeAdaptationLuminance(-250, 2660, 0.55);
    assert.equal(midBore, 0.36);
    assert.equal(duskExterior, 0.55);
  });

  it('3.14 resets bore latches cleanly after exiting past 2,660 m east portal', () => {
    let state = createInitialTunnelComplianceState();
    state = stepTunnelCompliance(state, {
      signedDistanceFromEntryPortalM: 500,
      speedKmh: 60,
      headlightsOn: false,
      laneChangeExecuted: false,
      followingDistanceM: null,
      timestampMs: 10000,
    });
    assert.equal(state.totalPenaltyNtd, 2400);

    const exited = stepTunnelCompliance(state, {
      signedDistanceFromEntryPortalM: 2700,
      speedKmh: 60,
      headlightsOn: false,
      laneChangeExecuted: false,
      followingDistanceM: null,
      timestampMs: 15000,
    });
    assert.equal(exited.inTunnelBore, false);
    assert.equal(exited.headlightFineLatchedInBore, false);
    assert.equal(exited.speedFineLatchedInBore, false);
    assert.equal(exited.badgeState, '合規 ✓');
    assert.equal(exited.totalPenaltyNtd, 2400);
  });
});

describe('Suite 4 — 4-Tier Mountain Grade Fuel, Brake Thermal, Engine-Brake & Reefer Physics', () => {
  it('4.01 exposes distinct physical specs for all 4 canonical vehicle tiers', () => {
    const specs = FLEET_VEHICLE_TIERS.map((t) => getVehicleTierMountainSpec(t));
    assert.ok(specs[0].curbMassKg < specs[1].curbMassKg);
    assert.ok(specs[1].curbMassKg < specs[2].curbMassKg);
    assert.ok(specs[2].curbMassKg < specs[3].curbMassKg);
    assert.equal(specs[0].supportsDualZoneReefer, false);
    assert.equal(specs[1].supportsDualZoneReefer, false);
    assert.equal(specs[2].supportsDualZoneReefer, false);
    assert.equal(specs[3].supportsDualZoneReefer, true);
  });

  it('4.02 scales uphill fuel burn monotonically across T0 < T1 < T2A < T2B on 8% climb', () => {
    const fuelByTier = FLEET_VEHICLE_TIERS.map((tier) =>
      stepMountainGradeThermalAndFuel({
        vehicleTier: tier,
        signedGradePct: 8.0,
        speedKmh: 42,
        dtSeconds: 60,
        currentBrakeTempC: 35,
        gearState: 'D2',
        serviceBrakePedal01: 0,
      }),
    );

    assert.ok(fuelByTier[0].fuelConsumedLiters < fuelByTier[1].fuelConsumedLiters);
    assert.ok(fuelByTier[1].fuelConsumedLiters < fuelByTier[2].fuelConsumedLiters);
    assert.ok(fuelByTier[2].fuelConsumedLiters < fuelByTier[3].fuelConsumedLiters);
  });

  it('4.03 burns substantially more fuel climbing +8.5% than cruising 0% flat or coasting -8.5%', () => {
    const uphill = stepMountainGradeThermalAndFuel({
      vehicleTier: 'TIER_2A_BOX_3T5',
      signedGradePct: 8.5,
      speedKmh: 45,
      dtSeconds: 60,
      currentBrakeTempC: 35,
      gearState: 'D',
      serviceBrakePedal01: 0,
    });
    const flat = stepMountainGradeThermalAndFuel({
      vehicleTier: 'TIER_2A_BOX_3T5',
      signedGradePct: 0,
      speedKmh: 45,
      dtSeconds: 60,
      currentBrakeTempC: 35,
      gearState: 'D',
      serviceBrakePedal01: 0,
    });
    const downhill = stepMountainGradeThermalAndFuel({
      vehicleTier: 'TIER_2A_BOX_3T5',
      signedGradePct: -8.5,
      speedKmh: 45,
      dtSeconds: 60,
      currentBrakeTempC: 35,
      gearState: 'D2',
      serviceBrakePedal01: 0.2,
    });

    assert.ok(uphill.tractionFuelLiters > flat.tractionFuelLiters * 2.0);
    assert.ok(flat.tractionFuelLiters > downhill.tractionFuelLiters);
  });

  it('4.04 increases uphill fuel burn under heavy cargo load (100% vs 0% payload)', () => {
    const emptyVan = stepMountainGradeThermalAndFuel({
      vehicleTier: 'TIER_1_COMPACT_VAN',
      signedGradePct: 8.2,
      speedKmh: 40,
      dtSeconds: 60,
      currentBrakeTempC: 35,
      gearState: 'D2',
      serviceBrakePedal01: 0,
      cargoLoadRatio01: 0.0,
    });
    const fullVan = stepMountainGradeThermalAndFuel({
      vehicleTier: 'TIER_1_COMPACT_VAN',
      signedGradePct: 8.2,
      speedKmh: 40,
      dtSeconds: 60,
      currentBrakeTempC: 35,
      gearState: 'D2',
      serviceBrakePedal01: 0,
      cargoLoadRatio01: 1.0,
    });

    assert.ok(fullVan.tractionFuelLiters > emptyVan.tractionFuelLiters);
  });

  it('4.05 heats service brakes past 220°C WARNING and 280°C FADE on sustained -8.8% descent in D gear', () => {
    let tempC = MOUNTAIN_AMBIENT_TEMP_C;
    let sawWarning = false;
    let sawFade = false;
    let lastStep = null;

    for (let tick = 0; tick < 24; tick += 1) {
      lastStep = stepMountainGradeThermalAndFuel({
        vehicleTier: 'TIER_2A_BOX_3T5',
        signedGradePct: -8.8,
        speedKmh: 48,
        dtSeconds: 10,
        currentBrakeTempC: tempC,
        gearState: 'D',
        serviceBrakePedal01: 0.85,
        cargoLoadRatio01: 0.9,
      });
      tempC = lastStep.nextBrakeTempC;
      if (lastStep.thermalAlertLevel === 'WARNING') {
        sawWarning = true;
      }
      if (lastStep.thermalAlertLevel === 'FADE') {
        sawFade = true;
      }
    }

    assert.equal(sawWarning, true);
    assert.equal(sawFade, true);
    assert.ok(lastStep !== null && lastStep.nextBrakeTempC >= 280);
    assert.equal(lastStep.isBrakeFade, true);
    assert.ok(lastStep.brakeFadeEfficiency01 < 0.75);
  });

  it('4.06 cools overheated brakes when driver shifts into D2 / D1 / L engine-brake gears', () => {
    const startHotC = 255;
    const inD2 = stepMountainGradeThermalAndFuel({
      vehicleTier: 'TIER_1_COMPACT_VAN',
      signedGradePct: -7.5,
      speedKmh: 38,
      dtSeconds: 20,
      currentBrakeTempC: startHotC,
      gearState: 'D2',
      serviceBrakePedal01: 0.1,
    });
    const inD1 = stepMountainGradeThermalAndFuel({
      vehicleTier: 'TIER_1_COMPACT_VAN',
      signedGradePct: -7.5,
      speedKmh: 36,
      dtSeconds: 20,
      currentBrakeTempC: startHotC,
      gearState: 'D1',
      serviceBrakePedal01: 0.05,
    });
    const inL = stepMountainGradeThermalAndFuel({
      vehicleTier: 'TIER_1_COMPACT_VAN',
      signedGradePct: -7.5,
      speedKmh: 35,
      dtSeconds: 20,
      currentBrakeTempC: startHotC,
      gearState: 'L',
      serviceBrakePedal01: 0,
    });

    assert.ok(inD2.nextBrakeTempC < startHotC);
    assert.ok(inD1.nextBrakeTempC < inD2.nextBrakeTempC);
    assert.ok(inL.nextBrakeTempC < inD1.nextBrakeTempC);
    assert.ok(inL.engineBrakeRetardRatio01 > inD1.engineBrakeRetardRatio01);
  });

  it('4.07 never cools rotor temperature below 35°C ambient baseline and caps at 420°C', () => {
    const cool = stepMountainGradeThermalAndFuel({
      vehicleTier: 'TIER_0_SCOOTER_125',
      signedGradePct: 0,
      speedKmh: 50,
      dtSeconds: 120,
      currentBrakeTempC: 10,
      gearState: 'L',
      serviceBrakePedal01: 0,
    });
    const extreme = stepMountainGradeThermalAndFuel({
      vehicleTier: 'TIER_2B_REEFER_DUAL',
      signedGradePct: -9.0,
      speedKmh: 65,
      dtSeconds: 600,
      currentBrakeTempC: 410,
      gearState: 'D',
      serviceBrakePedal01: 1.0,
    });
    assert.equal(cool.nextBrakeTempC, 35);
    assert.ok(extreme.nextBrakeTempC <= BRAKE_THERMAL_MAX_CAP_TEMP_C);
  });

  it('4.08 classifies brake thermal alert levels across exact 220°C and 280°C thresholds', () => {
    assert.equal(classifyBrakeThermalAlert(219.9), 'NOMINAL');
    assert.equal(classifyBrakeThermalAlert(220.0), 'WARNING');
    assert.equal(classifyBrakeThermalAlert(279.9), 'WARNING');
    assert.equal(classifyBrakeThermalAlert(280.0), 'FADE');
  });

  it('4.09 applies dual-zone reefer power draw and fuel consumption exclusively on TIER_2B_REEFER_DUAL', () => {
    const t2a = stepMountainGradeThermalAndFuel({
      vehicleTier: 'TIER_2A_BOX_3T5',
      signedGradePct: 6.5,
      speedKmh: 40,
      dtSeconds: 60,
      currentBrakeTempC: 35,
      gearState: 'D2',
      serviceBrakePedal01: 0,
      reeferActive: true,
    });
    const t2bOn = stepMountainGradeThermalAndFuel({
      vehicleTier: 'TIER_2B_REEFER_DUAL',
      signedGradePct: 6.5,
      speedKmh: 40,
      dtSeconds: 60,
      currentBrakeTempC: 35,
      gearState: 'D2',
      serviceBrakePedal01: 0,
      reeferActive: true,
    });
    const t2bOff = stepMountainGradeThermalAndFuel({
      vehicleTier: 'TIER_2B_REEFER_DUAL',
      signedGradePct: 6.5,
      speedKmh: 40,
      dtSeconds: 60,
      currentBrakeTempC: 35,
      gearState: 'D2',
      serviceBrakePedal01: 0,
      reeferActive: false,
    });

    assert.equal(t2a.reeferPowerDrawKw, 0);
    assert.equal(t2a.reeferExtraFuelLiters, 0);
    assert.ok(t2bOn.reeferPowerDrawKw > 3.0);
    assert.ok(t2bOn.reeferExtraFuelLiters > 0);
    assert.equal(t2bOff.reeferPowerDrawKw, 0);
    assert.ok(t2bOn.fuelConsumedLiters > t2bOff.fuelConsumedLiters);
  });

  it('4.10 triggers accelerated brake & drivetrain wear on steep 6–9% mountain grades', () => {
    const gentle = stepMountainGradeThermalAndFuel({
      vehicleTier: 'TIER_2A_BOX_3T5',
      signedGradePct: -3.0,
      speedKmh: 45,
      dtSeconds: 60,
      currentBrakeTempC: 90,
      gearState: 'D',
      serviceBrakePedal01: 0.4,
    });
    const steep = stepMountainGradeThermalAndFuel({
      vehicleTier: 'TIER_2A_BOX_3T5',
      signedGradePct: -8.5,
      speedKmh: 45,
      dtSeconds: 60,
      currentBrakeTempC: 90,
      gearState: 'D',
      serviceBrakePedal01: 0.4,
    });

    assert.equal(gentle.isSteepGradeAcceleratedWear, false);
    assert.equal(steep.isSteepGradeAcceleratedWear, true);
    assert.ok(steep.brakeWearDeltaPct > gentle.brakeWearDeltaPct * 2.0);
    assert.ok(steep.drivetrainWearDeltaPct > gentle.drivetrainWearDeltaPct * 1.8);
  });
});

describe('Suite 5 — Multi-Hub Cross-Corridor Topological Router', () => {
  it('5.01 recommends 台30線玉長公路 shortcut for YULI_ZHONGSHAN -> CHENGGONG_HARBOR over northern perimeter', () => {
    const quote = compareCrossCorridorRoutes({
      originDepotId: 'YULI_ZHONGSHAN',
      destinationDepotId: 'CHENGGONG_HARBOR',
      vehicleTier: 'TIER_1_COMPACT_VAN',
      weather: 'CLEAR',
    });

    assert.equal(quote.recommendedOption.primaryCrossingCorridorId, 'TA30_YUCHANG_CROSSING');
    assert.equal(quote.recommendedOption.traversesYuchangTunnel, true);
    assert.equal(quote.recommendedOption.usesMountainShortcut, true);
    assert.equal(quote.recommendedOption.fuelStationBrandId, 'east_oil');
    assert.ok(quote.shortcutDistanceSavedKm > 100);
    assert.ok(quote.shortcutEtaSavedMinutes > 90);
    assert.ok(quote.recommendationZh.includes('玉長'));
    assert.ok(quote.recommendationZh.includes('東油加油站'));
  });

  it('5.02 evaluates both 台11甲光豐公路 and 台30線玉長公路 plus perimeter for GUANGFU_SUGAR -> CHENGGONG_HARBOR', () => {
    const quote = compareCrossCorridorRoutes({
      originDepotId: 'GUANGFU_SUGAR',
      destinationDepotId: 'CHENGGONG_HARBOR',
      vehicleTier: 'TIER_1_COMPACT_VAN',
      weather: 'CLEAR',
    });

    const hasTa11a = quote.options.some(
      (opt) => opt.primaryCrossingCorridorId === 'TA11A_GUANGFENG_CROSSING',
    );
    const hasTa30 = quote.options.some(
      (opt) => opt.primaryCrossingCorridorId === 'TA30_YUCHANG_CROSSING',
    );
    const hasPerimeter = quote.options.some((opt) => !opt.usesMountainShortcut);

    assert.equal(hasTa11a, true);
    assert.equal(hasTa30, true);
    assert.equal(hasPerimeter, true);
  });

  it('5.03 favors sheltered 台30線玉長隧道 route over coastal cliff hairpins during STORM_CROSSWIND', () => {
    const stormQuote = compareCrossCorridorRoutes({
      originDepotId: 'GUANGFU_SUGAR',
      destinationDepotId: 'CHENGGONG_HARBOR',
      vehicleTier: 'TIER_2B_REEFER_DUAL',
      weather: 'STORM_CROSSWIND',
    });

    assert.equal(stormQuote.recommendedOption.primaryCrossingCorridorId, 'TA30_YUCHANG_CROSSING');
    const ta11aOpt = stormQuote.options.find(
      (opt) => opt.primaryCrossingCorridorId === 'TA11A_GUANGFENG_CROSSING',
    );
    assert.ok(ta11aOpt !== undefined);
    assert.ok(stormQuote.recommendedOption.stormCrosswindRisk01 < ta11aOpt.stormCrosswindRisk01);
    assert.ok(stormQuote.recommendationZh.includes('強側風'));
  });

  it('5.04 increases stormCrosswindRisk01 monotonically across CLEAR < RAIN_BREEZE < STORM_CROSSWIND', () => {
    const clear = compareCrossCorridorRoutes({
      originDepotId: 'YULI_ZHONGSHAN',
      destinationDepotId: 'CHENGGONG_HARBOR',
      vehicleTier: 'TIER_1_COMPACT_VAN',
      weather: 'CLEAR',
    });
    const rain = compareCrossCorridorRoutes({
      originDepotId: 'YULI_ZHONGSHAN',
      destinationDepotId: 'CHENGGONG_HARBOR',
      vehicleTier: 'TIER_1_COMPACT_VAN',
      weather: 'RAIN_BREEZE',
    });
    const storm = compareCrossCorridorRoutes({
      originDepotId: 'YULI_ZHONGSHAN',
      destinationDepotId: 'CHENGGONG_HARBOR',
      vehicleTier: 'TIER_1_COMPACT_VAN',
      weather: 'STORM_CROSSWIND',
    });

    assert.ok(clear.recommendedOption.stormCrosswindRisk01 < rain.recommendedOption.stormCrosswindRisk01);
    assert.ok(rain.recommendedOption.stormCrosswindRisk01 < storm.recommendedOption.stormCrosswindRisk01);
    assert.ok(clear.recommendedOption.etaMinutes < storm.recommendedOption.etaMinutes);
  });

  it('5.05 increases fuel cost NTD for TIER_2B_REEFER_DUAL vs TIER_0_SCOOTER_125 on identical corridor', () => {
    const t0 = compareCrossCorridorRoutes({
      originDepotId: 'YULI_ZHONGSHAN',
      destinationDepotId: 'CHENGGONG_HARBOR',
      vehicleTier: 'TIER_0_SCOOTER_125',
    });
    const t2b = compareCrossCorridorRoutes({
      originDepotId: 'YULI_ZHONGSHAN',
      destinationDepotId: 'CHENGGONG_HARBOR',
      vehicleTier: 'TIER_2B_REEFER_DUAL',
    });

    assert.ok(t2b.recommendedOption.fuelCostNtd > t0.recommendedOption.fuelCostNtd * 4);
  });

  it('5.06 computes higher per-km brake wear on 台11甲光豐公路 hairpins than flat valley 台9線 route', () => {
    const valleyQuote = compareCrossCorridorRoutes({
      originDepotId: 'GUANGFU_SUGAR',
      destinationDepotId: 'YULI_ZHONGSHAN',
      vehicleTier: 'TIER_2A_BOX_3T5',
    });
    const crossQuote = compareCrossCorridorRoutes({
      originDepotId: 'GUANGFU_SUGAR',
      destinationDepotId: 'CHENGGONG_HARBOR',
      vehicleTier: 'TIER_2A_BOX_3T5',
    });
    const ta11aOpt = crossQuote.options.find(
      (o) => o.primaryCrossingCorridorId === 'TA11A_GUANGFENG_CROSSING',
    );
    assert.ok(ta11aOpt !== undefined);
    assert.ok(
      ta11aOpt.brakeWearDeltaPct / ta11aOpt.distanceKm >
        valleyQuote.recommendedOption.brakeWearDeltaPct / valleyQuote.recommendedOption.distanceKm,
    );
  });

  it('5.07 routes cleanly between CHISHANG_FUXING and HUALIEN_MEILUN and handles same-depot zero-distance quote', () => {
    const quote = compareCrossCorridorRoutes({
      originDepotId: 'CHISHANG_FUXING',
      destinationDepotId: 'HUALIEN_MEILUN',
      vehicleTier: 'TIER_1_COMPACT_VAN',
    });
    assert.ok(quote.options.length >= 2);
    assert.equal(quote.recommendedOption.nodePath[0], 'CHISHANG_FUXING');
    assert.equal(
      quote.recommendedOption.nodePath[quote.recommendedOption.nodePath.length - 1],
      'HUALIEN_MEILUN',
    );

    const selfQuote = compareCrossCorridorRoutes({
      originDepotId: 'RUISUI_STATION',
      destinationDepotId: 'RUISUI_STATION',
      vehicleTier: 'TIER_1_COMPACT_VAN',
    });
    assert.equal(selfQuote.recommendedOption.distanceKm, 0);
    assert.equal(selfQuote.recommendedOption.etaMinutes, 0);
  });

  it('5.08 routes CHISHANG_FUXING -> CHENGGONG_HARBOR via 台30線玉長公路 shortcut', () => {
    const quote = compareCrossCorridorRoutes({
      originDepotId: 'CHISHANG_FUXING',
      destinationDepotId: 'CHENGGONG_HARBOR',
      vehicleTier: 'TIER_2A_BOX_3T5',
    });
    assert.equal(quote.recommendedOption.primaryCrossingCorridorId, 'TA30_YUCHANG_CROSSING');
    assert.ok(quote.recommendedOption.highwaysTraversed.includes('台30線玉長公路'));
  });
});

describe('Suite 6 — Carbon v1.0.1 Polish Contracts (Star Cap, 1P Driving Pill & Odometer Baseline)', () => {
  it('6.01 awards full 5.0 stars on clean shift with zero breach penalties and zero tunnel violations', () => {
    const res = computeCappedShiftStarRating({
      totalStops: 8,
      onTimeStops: 8,
      cargoIntegrityPct: 100,
      breachPenaltyNtd: 0,
      tunnelViolationsCount: 0,
    });
    assert.equal(res.uncappedStars, 5.0);
    assert.equal(res.finalStars, 5.0);
    assert.equal(res.maxAllowedStars, CLEAN_SHIFT_MAX_STARS);
    assert.equal(res.isCappedByViolation, false);
  });

  it('6.02 caps shift stars at <= 4.5 whenever breachPenaltyNtd > 0 even with 100% SLA & integrity', () => {
    const res = computeCappedShiftStarRating({
      totalStops: 10,
      onTimeStops: 10,
      cargoIntegrityPct: 100,
      breachPenaltyNtd: 300,
      tunnelViolationsCount: 0,
    });
    assert.equal(res.uncappedStars, 5.0);
    assert.equal(res.finalStars, VIOLATION_STAR_RATING_CAP);
    assert.equal(res.finalStars, 4.5);
    assert.equal(res.isCappedByViolation, true);
    assert.ok(res.summaryZh.includes('4.5'));
  });

  it('6.03 caps shift stars at <= 4.5 whenever tunnelViolationsCount > 0 even with zero breach penalty', () => {
    const res = computeCappedShiftStarRating({
      totalStops: 6,
      onTimeStops: 6,
      cargoIntegrityPct: 100,
      breachPenaltyNtd: 0,
      tunnelViolationsCount: 1,
    });
    assert.equal(res.uncappedStars, 5.0);
    assert.equal(res.finalStars, 4.5);
    assert.equal(res.isCappedByViolation, true);
    assert.ok(res.summaryZh.includes('隧道違規'));
  });

  it('6.04 caps shift stars at <= 4.5 and cites both reasons when both breach penalty and tunnel violation occur', () => {
    const res = computeCappedShiftStarRating({
      totalStops: 10,
      onTimeStops: 10,
      cargoIntegrityPct: 100,
      breachPenaltyNtd: 500,
      tunnelViolationsCount: 2,
    });
    assert.equal(res.finalStars, 4.5);
    assert.ok(res.summaryZh.includes('違約扣款'));
    assert.ok(res.summaryZh.includes('隧道違規'));
  });

  it('6.05 preserves naturally lower star scores (< 4.5) when late deliveries degrade performance', () => {
    const res = computeCappedShiftStarRating({
      totalStops: 10,
      onTimeStops: 3,
      cargoIntegrityPct: 70,
      breachPenaltyNtd: 600,
      tunnelViolationsCount: 2,
    });
    assert.ok(res.finalStars < 4.5);
    assert.ok(res.finalStars >= 1.0);
    assert.equal(res.isCappedByViolation, true);
  });

  it('6.06 auto-hides #courierDrivingPill in cockpit_1p mode so full steering hub renders unoccluded', () => {
    const policy = resolveCockpitHudVisibility({
      cameraMode: 'cockpit_1p',
      isDrivingShiftActive: true,
    });
    assert.equal(policy.drivingPillSelector, DRIVING_PILL_DOM_SELECTOR);
    assert.equal(policy.drivingPillSelector, '#courierDrivingPill');
    assert.equal(policy.showDrivingPill, false);
    assert.equal(policy.drivingPillCssDisplay, 'none');
    assert.equal(policy.showDiegeticSteeringHubReadout, true);
    assert.equal(policy.steeringHubFullyUnoccluded, true);
  });

  it('6.07 shows #courierDrivingPill in chase_3p and hood_1p external camera modes', () => {
    const chase = resolveCockpitHudVisibility({ cameraMode: 'chase_3p' });
    const hood = resolveCockpitHudVisibility({ cameraMode: 'hood_1p' });

    assert.equal(chase.showDrivingPill, true);
    assert.equal(chase.drivingPillCssDisplay, 'flex');
    assert.equal(hood.showDrivingPill, true);
    assert.equal(hood.drivingPillCssDisplay, 'flex');
  });

  it('6.08 hides #courierDrivingPill in depot_orbit when shift is inactive and shows when active', () => {
    const idleOrbit = resolveCockpitHudVisibility({
      cameraMode: 'depot_orbit',
      isDrivingShiftActive: false,
    });
    const activeOrbit = resolveCockpitHudVisibility({
      cameraMode: 'depot_orbit',
      isDrivingShiftActive: true,
    });
    assert.equal(idleOrbit.showDrivingPill, false);
    assert.equal(activeOrbit.showDrivingPill, true);
  });

  it('6.09 formats odometer kilometer baseline with exact (含車隊移交里程) suffix and thousands separators', () => {
    const label = formatOdometerBaselineLabel(48215.6);
    assert.equal(label, '48,215.6 km (含車隊移交里程)');
    assert.ok(label.endsWith(ODOMETER_BASELINE_SUFFIX_ZH));

    const highLabel = formatOdometerBaselineLabel(125904.25, { decimals: 2 });
    assert.equal(highLabel, '125,904.25 km (含車隊移交里程)');
  });

  it('6.10 sanitizes negative and NaN odometer values safely to 0 km (含車隊移交里程)', () => {
    assert.equal(formatOdometerBaselineLabel(-15, { decimals: 0 }), '0 km (含車隊移交里程)');
    assert.equal(formatOdometerBaselineLabel(Number.NaN), '0.0 km (含車隊移交里程)');
  });
});

describe('Suite 7 — M7 Cross-Range Missions & End-to-End Deterministic Replay', () => {
  it('7.01 exports all 3 required M7 cross-range safe-parody mission specs', () => {
    const list = listMountainCrossingMissions();
    assert.equal(list.length, 3);
    assert.deepEqual(
      list.map((m) => m.missionId),
      [
        'M7_TA30_YULI_CHENGGONG_LOOP',
        'M7_TA11A_GUANGFU_FENGBIN_EXPRESS',
        'M7_FULL_COAST_VALLEY_RING',
      ],
    );

    for (const mission of list) {
      assert.equal(SAFE_PARODY_BRAND_IDS.includes(mission.clientBrandId), true);
      assert.equal(mission.refuelPartnerBrandId, 'east_oil');
    }
  });

  it('7.02 evaluates M7_TA30_YULI_CHENGGONG_LOOP clean 5.0-star completion with hazard bonus', () => {
    const spec = getMountainCrossingMissionSpec('M7_TA30_YULI_CHENGGONG_LOOP');
    const result = evaluateMountainMissionCompletion('M7_TA30_YULI_CHENGGONG_LOOP', {
      elapsedMinutes: 46,
      cargoIntegrityPct: 100,
      traversedCorridorIds: ['TA30_YUCHANG_CROSSING'],
      vehicleTierUsed: 'TIER_1_COMPACT_VAN',
      breachPenaltyNtd: 0,
      tunnelViolationsCount: 0,
      tunnelFineNtd: 0,
      peakBrakeTempC: 168,
    });

    assert.equal(result.completed, true);
    assert.equal(result.onTime, true);
    assert.equal(result.netPayoutNtd, spec.basePayoutNtd + spec.mountainHazardBonusNtd);
    assert.equal(result.starRating.finalStars, 5.0);
  });

  it('7.03 caps mission star rating to 4.5 and deducts fine when a 玉長隧道 violation occurs', () => {
    const spec = getMountainCrossingMissionSpec('M7_TA30_YULI_CHENGGONG_LOOP');
    const result = evaluateMountainMissionCompletion('M7_TA30_YULI_CHENGGONG_LOOP', {
      elapsedMinutes: 47,
      cargoIntegrityPct: 100,
      traversedCorridorIds: ['TA30_YUCHANG_CROSSING'],
      vehicleTierUsed: 'TIER_1_COMPACT_VAN',
      breachPenaltyNtd: 0,
      tunnelViolationsCount: 1,
      tunnelFineNtd: 1200,
      peakBrakeTempC: 155,
    });

    assert.equal(result.completed, true);
    assert.equal(result.starRating.finalStars, 4.5);
    assert.equal(result.starRating.isCappedByViolation, true);
    assert.equal(
      result.netPayoutNtd,
      spec.basePayoutNtd + spec.mountainHazardBonusNtd - 1200,
    );
  });

  it('7.04 withholds mountain hazard bonus when M7 mission completes late past target SLA', () => {
    const spec = getMountainCrossingMissionSpec('M7_TA11A_GUANGFU_FENGBIN_EXPRESS');
    const result = evaluateMountainMissionCompletion('M7_TA11A_GUANGFU_FENGBIN_EXPRESS', {
      elapsedMinutes: spec.targetSlaMinutes + 15,
      cargoIntegrityPct: 95,
      traversedCorridorIds: ['TA11A_GUANGFENG_CROSSING'],
      vehicleTierUsed: 'TIER_2A_BOX_3T5',
      breachPenaltyNtd: 250,
      tunnelViolationsCount: 0,
      tunnelFineNtd: 0,
      peakBrakeTempC: 210,
    });

    assert.equal(result.completed, true);
    assert.equal(result.onTime, false);
    assert.equal(result.netPayoutNtd, spec.basePayoutNtd - 250);
    assert.ok(result.starRating.finalStars <= 4.5);
  });

  it('7.05 fails M7_TA11A_GUANGFU_FENGBIN_EXPRESS when downhill brake temperature hits >= 280°C fade', () => {
    const result = evaluateMountainMissionCompletion('M7_TA11A_GUANGFU_FENGBIN_EXPRESS', {
      elapsedMinutes: 75,
      cargoIntegrityPct: 98,
      traversedCorridorIds: ['TA11A_GUANGFENG_CROSSING'],
      vehicleTierUsed: 'TIER_2A_BOX_3T5',
      breachPenaltyNtd: 0,
      tunnelViolationsCount: 0,
      tunnelFineNtd: 0,
      peakBrakeTempC: 292,
    });

    assert.equal(result.completed, false);
    assert.equal(result.netPayoutNtd, 0);
    assert.ok(result.failureReasonsZh.some((r) => r.includes('熱衰退')));
  });

  it('7.06 fails mission when cargoIntegrityPct drops below 60% minimum threshold', () => {
    const result = evaluateMountainMissionCompletion('M7_TA30_YULI_CHENGGONG_LOOP', {
      elapsedMinutes: 48,
      cargoIntegrityPct: 52,
      traversedCorridorIds: ['TA30_YUCHANG_CROSSING'],
      vehicleTierUsed: 'TIER_1_COMPACT_VAN',
      breachPenaltyNtd: 400,
      tunnelViolationsCount: 0,
      tunnelFineNtd: 0,
      peakBrakeTempC: 140,
    });
    assert.equal(result.completed, false);
    assert.equal(result.netPayoutNtd, 0);
    assert.ok(result.failureReasonsZh.some((r) => r.includes('貨件完整度過低')));
  });

  it('7.07 enforces TIER_2B_REEFER_DUAL cold-chain & both corridors on M7_FULL_COAST_VALLEY_RING', () => {
    const wrongVehicle = evaluateMountainMissionCompletion('M7_FULL_COAST_VALLEY_RING', {
      elapsedMinutes: 220,
      cargoIntegrityPct: 100,
      traversedCorridorIds: ['TA30_YUCHANG_CROSSING'],
      vehicleTierUsed: 'TIER_1_COMPACT_VAN',
      breachPenaltyNtd: 0,
      tunnelViolationsCount: 0,
      tunnelFineNtd: 0,
      peakBrakeTempC: 185,
      reeferMaintained: false,
    });
    assert.equal(wrongVehicle.completed, false);
    assert.equal(wrongVehicle.failureReasonsZh.length, 3);

    const validRing = evaluateMountainMissionCompletion('M7_FULL_COAST_VALLEY_RING', {
      elapsedMinutes: 232,
      cargoIntegrityPct: 100,
      traversedCorridorIds: ['TA30_YUCHANG_CROSSING', 'TA11A_GUANGFENG_CROSSING'],
      vehicleTierUsed: 'TIER_2B_REEFER_DUAL',
      breachPenaltyNtd: 0,
      tunnelViolationsCount: 0,
      tunnelFineNtd: 0,
      peakBrakeTempC: 204,
      reeferMaintained: true,
    });
    assert.equal(validRing.completed, true);
    assert.equal(
      validRing.netPayoutNtd,
      M7_MOUNTAIN_CROSSING_MISSIONS.M7_FULL_COAST_VALLEY_RING.basePayoutNtd +
        M7_MOUNTAIN_CROSSING_MISSIONS.M7_FULL_COAST_VALLEY_RING.mountainHazardBonusNtd,
    );
    assert.equal(validRing.starRating.finalStars, 5.0);
  });

  it('7.08 simulates full deterministic traverse across 台30線玉長公路 with identical bit-exact replay', () => {
    const runSimulation = () => {
      const profile = getMountainCrossingProfile('TA30_YUCHANG_CROSSING');
      let tunnelState = createInitialTunnelComplianceState();
      let brakeTempC = MOUNTAIN_AMBIENT_TEMP_C;
      let totalFuelL = 0;

      for (let distM = 0; distM <= profile.totalLengthM; distM += 200) {
        const sample = sampleCorridorElevationAndGrade(
          'TA30_YUCHANG_CROSSING',
          distM,
          'VALLEY_TO_COAST',
        );
        const speedKmh = sample.inTunnelBore ? 48 : 44;
        const gearState = sample.signedGradePct < -6 ? 'D1' : 'D';
        const pedal01 = sample.signedGradePct < -6 ? 0.15 : 0;

        tunnelState = stepTunnelCompliance(tunnelState, {
          signedDistanceFromEntryPortalM: sample.signedDistanceFromEntryPortalM ?? -500,
          speedKmh,
          headlightsOn: true,
          laneChangeExecuted: false,
          followingDistanceM: 68,
          timestampMs: distM * 80,
        });

        const phys = stepMountainGradeThermalAndFuel({
          vehicleTier: 'TIER_2B_REEFER_DUAL',
          signedGradePct: sample.signedGradePct,
          speedKmh,
          dtSeconds: 200 / (speedKmh / 3.6),
          currentBrakeTempC: brakeTempC,
          gearState,
          serviceBrakePedal01: pedal01,
          reeferActive: true,
        });
        brakeTempC = phys.nextBrakeTempC;
        totalFuelL += phys.fuelConsumedLiters;
      }

      return {
        finalBrakeTempC: brakeTempC,
        totalFuelL: Math.round(totalFuelL * 10000) / 10000,
        violations: tunnelState.totalViolationsCount,
      };
    };

    const runA = runSimulation();
    const runB = runSimulation();
    assert.deepEqual(runA, runB);
    assert.equal(runA.violations, 0);
    assert.ok(runA.finalBrakeTempC < BRAKE_THERMAL_WARNING_TEMP_C);
    assert.ok(runA.totalFuelL > 1.5);
  });
});
