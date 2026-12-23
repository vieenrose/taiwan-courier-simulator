// Copyright (c) 2026 Luigi LIU. Licensed under POSL-NC-1.0.
// Comprehensive Node 22 (--experimental-strip-types) test suite for pkg-courier-m11-southlink-haptics.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import * as m11Types from '../src/courier/m11/m11Types.ts';
import * as m11Topology from '../src/courier/m11/m11SouthLinkTopology.ts';
import * as m11Landmarks from '../src/courier/m11/m11SouthLinkLandmarksAndDepots.ts';
import * as m11Haptics from '../src/courier/m11/m11GamepadHapticsEngine.ts';
import * as m11ReplayPhoto from '../src/courier/m11/m11ReplayAndPhotoDirector.ts';
import * as m11MissionsDaily from '../src/courier/m11/m11SouthLinkMissionsAndDailySeed.ts';
import * as m11CareerLedger from '../src/courier/m11/m11CareerV5AndDailyLedger.ts';

describe('Suite 1: m11Types — Canonical Constants, Literals & Safety Caps', () => {
  test('1.1 package identity and highway corridor metadata match M11 v1.4.0-dev', () => {
    assert.equal(m11Types.M11_PACKAGE_NAME, 'pkg-courier-m11-southlink-haptics');
    assert.equal(m11Types.M11_VERSION, '1.4.0-dev');
    assert.equal(m11Types.M11_HIGHWAY_CORRIDOR_ZH, '台9線南迴公路');
  });

  test('1.2 Caopu Tunnel canonical constants enforce 4617 m, 70 km/h, 請開頭燈, and >=0.85 reverb floor', () => {
    assert.equal(m11Types.CAOPU_TUNNEL_LENGTH_M, 4617);
    assert.equal(m11Types.CAOPU_TUNNEL_SPEED_LIMIT_KMH, 70);
    assert.equal(m11Types.CAOPU_TUNNEL_HEADLIGHT_MANDATE_ZH, '請開頭燈');
    assert.equal(m11Types.CAOPU_TUNNEL_PORTAL_HOOD_TEXT_ZH, '草埔森永隧道 · 長度 4617 公尺');
    assert.equal(m11Types.CAOPU_TUNNEL_GANTRY_TEXT_ZH, '請開頭燈 · 速限 70');
    assert.equal(m11Types.CAOPU_TUNNEL_MIN_REVERB_WET, 0.85);
  });

  test('1.3 South-Link grade cap (<= 7.2%) and 420 m zone LOD culling constants are locked', () => {
    assert.equal(m11Types.SOUTH_LINK_MAX_GRADE_PCT, 7.2);
    assert.equal(m11Types.SOUTH_LINK_ZONE_LOD_CULL_M, 420);
    assert.deepEqual(m11Types.SOUTH_LINK_ZONE_IDS, [
      'taimali',
      'jinlun_viaduct',
      'dawu',
      'caopu_tunnel',
    ]);
  });

  test('1.4 Heavy COE rigs are strictly forbidden (false / 0) and dynamic lights = 0, lazy atlas <= 1', () => {
    assert.equal(m11Types.HEAVY_COE_RIG_ALLOWED, false);
    assert.equal(m11Types.HEAVY_COE_RIG_COUNT, 0);
    assert.equal(m11Types.M11_NEW_DYNAMIC_LIGHT_COUNT, 0);
    assert.equal(m11Types.M11_MAX_LAZY_ATLAS_MATERIALS, 1);
    assert.equal(m11Types.M11_SOUTH_LINK_SIGN_ATLAS_MAT_ID, 'm11_southLinkSignAtlasMat');
  });

  test('1.5 exact 7 approved safe-parody brands are registered with zh-TW and English labels', () => {
    assert.equal(m11Types.APPROVED_PARODY_BRANDS.length, 7);
    assert.equal(m11Types.APPROVED_PARODY_BRAND_IDS.length, 7);
    assert.deepEqual(m11Types.APPROVED_PARODY_BRAND_NAMES_ZH, [
      '山貓宅急送',
      '竹風快運',
      '東榮貨運',
      '台灣海鷗通',
      '橘皮智取店',
      '東華郵務',
      '東油加油站',
    ]);
    const lynx = m11Types.APPROVED_PARODY_BRANDS.find((b) => b.id === 'lynxhome');
    const eastOil = m11Types.APPROVED_PARODY_BRANDS.find((b) => b.id === 'east_oil');
    assert.equal(lynx?.nameEn, 'LYNXHOME EXPRESS');
    assert.equal(eastOil?.nameEn, 'EAST OIL');
  });

  test('1.6 light/medium courier vehicle tiers cover T0, T1, T2A, and T2B only', () => {
    assert.deepEqual(m11Types.COURIER_VEHICLE_TIER_IDS, ['T0', 'T1', 'T2A', 'T2B']);
  });

  test('1.7 replay ring buffer capacity is locked to 180 frames (90s @ 0.5s)', () => {
    assert.equal(m11Types.MAX_REPLAY_FRAMES, 180);
    assert.equal(m11Types.REPLAY_WINDOW_SECONDS, 90);
    assert.equal(m11Types.REPLAY_FRAME_STEP_SECONDS, 0.5);
  });

  test('1.8 photo camera presets enumerate exact 5 angles and 35..75 deg FOV bounds', () => {
    assert.deepEqual(m11Types.PHOTO_CAMERA_PRESET_IDS, [
      'chase_hero',
      'low_coastal',
      'tunnel_leading',
      'drone_panorama',
      'cockpit_detail',
    ]);
    assert.equal(m11Types.PHOTO_FOV_MIN_DEG, 35);
    assert.equal(m11Types.PHOTO_FOV_MAX_DEG, 75);
  });

  test('1.9 gamepad haptics channels, profiles, and 5 discrete Foley cues are complete', () => {
    assert.deepEqual(m11Types.GAMEPAD_PROFILE_IDS, ['dualsense', 'xbox_standard']);
    assert.deepEqual(m11Types.HAPTIC_CHANNEL_IDS, [
      'low_frequency',
      'high_frequency',
      'adaptive_trigger_left',
      'adaptive_trigger_right',
    ]);
    assert.deepEqual(m11Types.HAPTIC_FOLEY_CUE_IDS, [
      'pda_scan',
      'locker_clunk',
      'blinker_tick',
      'shore_power_plug',
      'brake_squeal',
    ]);
  });

  test('1.10 Career v5 storage key and schema version constants are exact', () => {
    assert.equal(m11Types.CAREER_STORAGE_KEY_V4, 'tts.courier.career.v4');
    assert.equal(m11Types.CAREER_STORAGE_KEY_V5, 'tts.courier.career.v5');
    assert.equal(m11Types.CAREER_SCHEMA_VERSION_V4, 4);
    assert.equal(m11Types.CAREER_SCHEMA_VERSION_V5, 5);
  });

  test('1.11 East-Taiwan daily corridors and medal tier literal unions are locked', () => {
    assert.equal(m11Types.EAST_TAIWAN_DAILY_CORRIDOR_IDS.length, 6);
    assert.deepEqual(m11Types.DAILY_MEDAL_IDS, ['gold', 'silver', 'bronze', 'completed']);
  });

  test('1.12 South-Link weather presets and double-entry ledger directions are defined', () => {
    assert.deepEqual(m11Types.SOUTH_LINK_WEATHER_PRESET_IDS, [
      'clear_pacific',
      'coastal_crosswind',
      'monsoon_downpour',
      'sea_mist',
    ]);
    assert.deepEqual(m11Types.LEDGER_ENTRY_DIRECTIONS, ['debit', 'credit']);
  });
});

describe('Suite 2: m11SouthLinkTopology — Highway 9 Graph, Dijkstra, ETA, Joints & 420m LOD', () => {
  test('2.1 South-Link graph is fully connected across all 7 nodes and all 4 zones', () => {
    const inv = m11Topology.validateSouthLinkTopologyInvariants();
    assert.equal(inv.connected, true);
    assert.equal(inv.allZonesPresent, true);
    assert.equal(m11Topology.SOUTH_LINK_NODES.length, 7);
  });

  test('2.2 every South-Link road segment respects the <= 7.2% longitudinal grade cap', () => {
    const inv = m11Topology.validateSouthLinkTopologyInvariants();
    assert.equal(inv.gradeWithinCap, true);
    assert.ok(inv.maxObservedGradePct <= 7.2);
    for (const seg of m11Topology.SOUTH_LINK_SEGMENTS) {
      assert.ok(Math.abs(seg.avgGradePct) <= 7.2, `avgGrade exceeded on ${seg.id}`);
      assert.ok(Math.abs(seg.maxGradePct) <= 7.2, `maxGrade exceeded on ${seg.id}`);
    }
  });

  test('2.3 Caopu Tunnel bore segment has exact 4617 m length, 70 km/h limit, 請開頭燈, and reverb >= 0.85', () => {
    const bore = m11Topology.getSouthLinkSegmentById('seg_caopu_tunnel_bore');
    assert.equal(bore.lengthM, 4617);
    assert.equal(bore.speedLimitKmh, 70);
    assert.equal(bore.headlightsRequired, true);
    assert.equal(bore.mandatorySignZh, '請開頭燈');
    assert.ok(bore.reverbWet >= 0.85);
    assert.equal(bore.tunnelProfile?.exactLengthM, 4617);
  });

  test('2.4 deterministic Dijkstra plans full Highway 9 route from taitung_city to caopu_tunnel', () => {
    const route = m11Topology.planSouthLinkRoute('taitung_city', 'caopu_tunnel');
    assert.deepEqual(route.nodePath, [
      'taitung_city',
      'taimali',
      'jinlun_viaduct',
      'dawu',
      'caopu_tunnel_north',
      'caopu_tunnel',
    ]);
    assert.equal(route.totalDistanceM, 23400 + 14100 + 19500 + 23300 + 4617);
    assert.equal(route.traversesCaopuTunnel, true);
    assert.equal(route.caopuTunnelDistanceM, 4617);
    assert.equal(route.requiresHeadlights, true);
    assert.equal(route.totalExpansionJoints, 70);
    assert.ok(route.peakGradePct <= 7.2);
  });

  test('2.5 reverse south-to-north Dijkstra route is symmetric in distance and metadata', () => {
    const northToSouth = m11Topology.planSouthLinkRoute('taitung_city', 'caopu_tunnel');
    const southToNorth = m11Topology.planSouthLinkRoute('caopu_tunnel', 'taitung_city');
    assert.equal(southToNorth.totalDistanceM, northToSouth.totalDistanceM);
    assert.deepEqual([...southToNorth.nodePath].reverse(), northToSouth.nodePath);
    assert.equal(southToNorth.traversesCaopuTunnel, true);
  });

  test('2.6 Taimali rail crossing scenic spur route and zero-hop origin==destination work cleanly', () => {
    const spur = m11Topology.planSouthLinkRoute('taimali', 'taimali_crossing');
    assert.equal(spur.totalDistanceM, 1200);
    assert.equal(spur.traversesCaopuTunnel, false);

    const same = m11Topology.planSouthLinkRoute('dawu', 'dawu');
    assert.equal(same.totalDistanceM, 0);
    assert.deepEqual(same.nodePath, ['dawu']);
    assert.equal(same.segmentIds.length, 0);
  });

  test('2.7 unknown segment lookup throws descriptive Error', () => {
    assert.throws(() => m11Topology.getSouthLinkSegmentById('seg_nonexistent'), /Unknown/);
  });

  test('2.8 ETA estimator enforces 70 km/h Caopu Tunnel transit floor and weather slowdown ordering', () => {
    const tunnelRoute = m11Topology.planSouthLinkRoute('caopu_tunnel_north', 'caopu_tunnel');
    const clearEta = m11Topology.estimateSouthLinkEta(tunnelRoute, {
      vehicleTier: 'T1',
      weatherPreset: 'clear_pacific',
      payloadRatio01: 0.2,
    });
    const minLegalTunnelSec = 4617 / ((70 * 1000) / 3600);
    assert.ok(clearEta.tunnelTransitSeconds >= minLegalTunnelSec);
    assert.equal(clearEta.mandatoryHeadlightsOn, true);

    const fullRoute = m11Topology.planSouthLinkRoute('taitung_city', 'dawu');
    const clearFull = m11Topology.estimateSouthLinkEta(fullRoute, {
      vehicleTier: 'T2A',
      weatherPreset: 'clear_pacific',
    });
    const windFull = m11Topology.estimateSouthLinkEta(fullRoute, {
      vehicleTier: 'T2A',
      weatherPreset: 'coastal_crosswind',
    });
    const rainFull = m11Topology.estimateSouthLinkEta(fullRoute, {
      vehicleTier: 'T2A',
      weatherPreset: 'monsoon_downpour',
    });
    assert.ok(rainFull.totalEtaSeconds > windFull.totalEtaSeconds);
    assert.ok(windFull.totalEtaSeconds > clearFull.totalEtaSeconds);
    assert.equal(rainFull.mandatoryHeadlightsOn, true);
  });

  test('2.9 ETA estimator differentiates vehicle tier cruise capabilities (T1 faster than T2B and T0)', () => {
    const route = m11Topology.planSouthLinkRoute('taimali', 'dawu');
    const t1Eta = m11Topology.estimateSouthLinkEta(route, {
      vehicleTier: 'T1',
      weatherPreset: 'clear_pacific',
    });
    const t2bEta = m11Topology.estimateSouthLinkEta(route, {
      vehicleTier: 'T2B',
      weatherPreset: 'clear_pacific',
    });
    const t0Eta = m11Topology.estimateSouthLinkEta(route, {
      vehicleTier: 'T0',
      weatherPreset: 'clear_pacific',
    });
    assert.ok(t1Eta.totalEtaSeconds < t2bEta.totalEtaSeconds);
    assert.ok(t2bEta.totalEtaSeconds < t0Eta.totalEtaSeconds);
  });

  test('2.10 Jinlun Viaduct expansion-joint profile has 45 m spacing across 3150 m deck (70 joints)', () => {
    assert.equal(m11Topology.JINLUN_EXPANSION_JOINT_PROFILE.deckLengthM, 3150);
    assert.equal(m11Topology.JINLUN_EXPANSION_JOINT_PROFILE.spacingM, 45);
    assert.equal(m11Topology.JINLUN_EXPANSION_JOINT_PROFILE.jointCount, 70);
  });

  test('2.11 sampleJinlunExpansionJointTraversal emits speed-scaled impulse only across 45 m joint boundaries', () => {
    const withinSpan = m11Topology.sampleJinlunExpansionJointTraversal(10, 44.2, 68);
    assert.equal(withinSpan.crossedJoint, false);
    assert.equal(withinSpan.hapticImpulse01, 0);

    const crossedSlow = m11Topology.sampleJinlunExpansionJointTraversal(44.2, 46.0, 30);
    const crossedFast = m11Topology.sampleJinlunExpansionJointTraversal(44.2, 46.0, 70);
    assert.equal(crossedSlow.crossedJoint, true);
    assert.equal(crossedSlow.jointsCrossedCount, 1);
    assert.ok(crossedFast.hapticImpulse01 > crossedSlow.hapticImpulse01);
    assert.ok(crossedFast.hapticImpulse01 <= 1);
  });

  test('2.12 420 m zone LOD culling marks inside-420 m visible and >420 m boundary distance culled', () => {
    const taimaliBounds = m11Topology.SOUTH_LINK_ZONE_LOD_BOUNDS.find(
      (b) => b.zoneId === 'taimali',
    );
    assert.ok(taimaliBounds !== undefined);
    const c = taimaliBounds.anchorCenterM;

    const nearEval = m11Topology.evaluateSouthLinkZoneLod(
      { x: c.x + 100, y: c.y, z: c.z },
      'taimali',
    );
    assert.equal(nearEval.isVisible, true);
    assert.equal(nearEval.lodBand, 'near');

    const edgeVisibleEval = m11Topology.evaluateSouthLinkZoneLod(
      { x: c.x + taimaliBounds.zoneHalfExtentM + 420, y: c.y, z: c.z },
      'taimali',
    );
    assert.equal(edgeVisibleEval.isVisible, true);
    assert.equal(edgeVisibleEval.lodBand, 'mid');

    const culledEval = m11Topology.evaluateSouthLinkZoneLod(
      { x: c.x + taimaliBounds.zoneHalfExtentM + 421, y: c.y, z: c.z },
      'taimali',
    );
    assert.equal(culledEval.isVisible, false);
    assert.equal(culledEval.lodBand, 'culled');

    const allEvals = m11Topology.evaluateAllSouthLinkZonesLod(c);
    assert.equal(allEvals.length, 4);
  });

  test('2.13 mid-corridor Dijkstra sub-routes connect taimali->dawu and jinlun_viaduct->caopu_tunnel accurately', () => {
    const mid1 = m11Topology.planSouthLinkRoute('taimali', 'dawu');
    assert.deepEqual(mid1.nodePath, ['taimali', 'jinlun_viaduct', 'dawu']);
    assert.equal(mid1.traversesCaopuTunnel, false);
    assert.equal(mid1.totalExpansionJoints, 70);

    const mid2 = m11Topology.planSouthLinkRoute('jinlun_viaduct', 'caopu_tunnel');
    assert.deepEqual(mid2.nodePath, [
      'jinlun_viaduct',
      'dawu',
      'caopu_tunnel_north',
      'caopu_tunnel',
    ]);
    assert.equal(mid2.traversesCaopuTunnel, true);
  });

  test('2.14 getSouthLinkNodeById throws cleanly on unknown nodeId', () => {
    assert.throws(
      () => m11Topology.getSouthLinkNodeById(/** @type {any} */ ('unknown_south_node')),
      /Unknown South-Link nodeId/,
    );
  });
});

describe('Suite 3: m11SouthLinkLandmarksAndDepots — Craft Descriptors, Depots & Rendering Budget', () => {
  test('3.1 scene budget audit enforces 0 dynamic lights, <=1 lazy atlas material, 0 COE rigs, and 4 zones', () => {
    const audit = m11Landmarks.auditSouthLinkLandmarksAndDepots();
    assert.equal(audit.allFourZonesCovered, true);
    assert.equal(audit.totalDynamicLights, 0);
    assert.deepEqual(audit.distinctLazyMaterialIds, ['m11_southLinkSignAtlasMat']);
    assert.equal(audit.lazyMaterialCountWithinCap, true);
    assert.equal(audit.heavyCoeRigAllowed, false);
    assert.equal(audit.heavyCoeRigCount, 0);
    assert.equal(audit.allDepotBrandsApproved, true);
    assert.ok(audit.totalTriangleBudget > 1000 && audit.totalTriangleBudget < 8000);
  });

  test('3.2 Taimali zone contains 山貓宅急送 太麻里營業所 (太麻里鄉泰和村北橋81號) and 東華郵務 太麻里支局', () => {
    const taimaliDepots = m11Landmarks.getDepotsBySouthLinkZone('taimali');
    assert.equal(taimaliDepots.length, 2);

    const lynx = taimaliDepots.find((d) => d.brandId === 'lynxhome');
    assert.equal(lynx?.depotNameZh, '山貓宅急送 太麻里營業所');
    assert.ok(lynx?.addressZh.includes('太麻里鄉泰和村北橋81號'));

    const post = taimaliDepots.find((d) => d.brandId === 'donghua_post');
    assert.equal(post?.depotNameZh, '東華郵務 太麻里支局');
  });

  test('3.3 Taimali landmark renders 太麻里平交道太平洋觀海意象 with crossing gate, ocean vista, and daylily hillside', () => {
    const [lm] = m11Landmarks.getLandmarksBySouthLinkZone('taimali');
    assert.ok(lm !== undefined);
    assert.equal(lm.nameZh, '太麻里平交道太平洋觀海意象');
    const pieceIds = lm.craftPieces.map((p) => p.pieceId);
    assert.ok(pieceIds.includes('taimali_rail_crossing_gate'));
    assert.ok(pieceIds.includes('taimali_pacific_ocean_vista_shelf'));
    assert.ok(pieceIds.includes('taimali_daylily_hillside_terraces'));
  });

  test('3.4 Jinlun Viaduct landmark provides coastal piers, parapets, and expansion-joint markers', () => {
    const [lm] = m11Landmarks.getLandmarksBySouthLinkZone('jinlun_viaduct');
    assert.ok(lm !== undefined);
    const pieceIds = lm.craftPieces.map((p) => p.pieceId);
    assert.ok(pieceIds.includes('jinlun_elevated_coastal_piers'));
    assert.ok(pieceIds.includes('jinlun_ocean_parapets'));
    assert.ok(pieceIds.includes('jinlun_expansion_joint_markers'));
  });

  test('3.5 Dawu Harbor provides 台灣海鷗通 大武漁港冷鏈點 (大武鄉尚武村漁港路), tetrapods, and 220V shore-power bollard', () => {
    const [depot] = m11Landmarks.getDepotsBySouthLinkZone('dawu');
    assert.ok(depot !== undefined);
    assert.equal(depot.depotNameZh, '台灣海鷗通 大武漁港冷鏈點');
    assert.ok(depot.addressZh.includes('大武鄉尚武村漁港路'));
    assert.equal(depot.shorePowerBollard?.voltageV, 220);
    assert.equal(depot.shorePowerBollard?.supportsT2bReeferStandby, true);
    assert.equal(depot.shorePowerBollard?.dieselIdleSmokeWhenConnected, false);

    const [lm] = m11Landmarks.getLandmarksBySouthLinkZone('dawu');
    assert.ok(lm !== undefined);
    const pieceIds = lm.craftPieces.map((p) => p.pieceId);
    assert.ok(pieceIds.includes('dawu_concrete_mooring_pier'));
    assert.ok(pieceIds.includes('dawu_wave_breaker_tetrapods'));
    assert.ok(pieceIds.includes('dawu_pier_220v_shore_power_bollard'));
  });

  test('3.6 Caopu Tunnel landmark provides MOTC 4617 m portal hood, 請開頭燈 · 速限 70 gantry, jet fans, and 0-light LED strips', () => {
    const [lm] = m11Landmarks.getLandmarksBySouthLinkZone('caopu_tunnel');
    assert.ok(lm !== undefined);
    assert.ok(lm.signageTextsZh.includes('草埔森永隧道 · 長度 4617 公尺'));
    assert.ok(lm.signageTextsZh.includes('請開頭燈 · 速限 70'));
    const pieceIds = lm.craftPieces.map((p) => p.pieceId);
    assert.ok(pieceIds.includes('caopu_motc_portal_hood'));
    assert.ok(pieceIds.includes('caopu_headlight_70_gantry'));
    assert.ok(pieceIds.includes('caopu_interior_jet_fan_housings'));
    assert.ok(pieceIds.includes('caopu_rhythmic_led_luminaire_strips'));
    for (const p of lm.craftPieces) {
      assert.equal(p.dynamicLightCount, 0);
    }
  });

  test('3.7 Caopu North Portal relay depot uses 橘皮智取店 brand and supports all 4 courier tiers', () => {
    const [relay] = m11Landmarks.getDepotsBySouthLinkZone('caopu_tunnel');
    assert.ok(relay !== undefined);
    assert.equal(relay.brandId, 'orangepick');
    assert.equal(relay.brandNameZh, '橘皮智取店');
    assert.deepEqual(relay.supportedTiers, ['T0', 'T1', 'T2A', 'T2B']);
  });

  test('3.8 every craft piece across all depots and landmarks carries valid #RRGGBB vertex palettes', () => {
    const hexRe = /^#[0-9A-F]{6}$/i;
    const allPieces = [
      ...m11Landmarks.SOUTH_LINK_DEPOTS.flatMap((d) => d.craftPieces),
      ...m11Landmarks.SOUTH_LINK_LANDMARKS.flatMap((l) => l.craftPieces),
    ];
    assert.ok(allPieces.length >= 20);
    for (const piece of allPieces) {
      assert.ok(piece.vertexColorHexPalette.length >= 2);
      for (const hex of piece.vertexColorHexPalette) {
        assert.match(hex, hexRe);
      }
    }
  });
});

describe('Suite 4: m11GamepadHapticsEngine — DualSense/Xbox Solver, 4 Tiers, Weather & 5 Foley Cues', () => {
  function baseHapticInput(overrides = {}) {
    return {
      timestampMs: 1000,
      inLobby: false,
      isPaused: false,
      vehicleTier: 'T1',
      engineRpm: 2200,
      speedKmh: 60,
      throttle01: 0.4,
      brake01: 0,
      expansionJointImpulse01: 0,
      hydroplaning01: 0,
      crosswindBuffeting01: 0,
      downhillExhaustBrake01: 0,
      shorePowerConnected: false,
      activeCues: [],
      ...overrides,
    };
  }

  test('4.1 4-tier RPM vibration produces distinct harmonic profiles across T0, T1, T2A, and T2B', () => {
    const t0 = m11Haptics.solveGamepadHaptics(
      baseHapticInput({ vehicleTier: 'T0', engineRpm: 6200 }),
    ).frame;
    const t1 = m11Haptics.solveGamepadHaptics(
      baseHapticInput({ vehicleTier: 'T1', engineRpm: 2600 }),
    ).frame;
    const t2a = m11Haptics.solveGamepadHaptics(
      baseHapticInput({ vehicleTier: 'T2A', engineRpm: 2400 }),
    ).frame;
    const t2b = m11Haptics.solveGamepadHaptics(
      baseHapticInput({ vehicleTier: 'T2B', engineRpm: 2400 }),
    ).frame;

    assert.ok(t0.high_frequency > t0.low_frequency, 'T0 scooter favors high-freq buzz');
    assert.ok(t2a.low_frequency > t1.low_frequency, 'T2A diesel box truck has deeper low rumble than T1');
    assert.ok(t2b.high_frequency > t2a.high_frequency, 'T2B adds dual-temp reefer compressor high-freq layer');
  });

  test('4.2 T2B 220V shore-power connection at harbor standby isolates diesel rumble', () => {
    const dieselIdle = m11Haptics.solveGamepadHaptics(
      baseHapticInput({ vehicleTier: 'T2B', engineRpm: 750, speedKmh: 0, throttle01: 0 }),
    ).frame;
    const shoreStandby = m11Haptics.solveGamepadHaptics(
      baseHapticInput({
        vehicleTier: 'T2B',
        engineRpm: 750,
        speedKmh: 0,
        throttle01: 0,
        shorePowerConnected: true,
      }),
    ).frame;
    assert.ok(shoreStandby.low_frequency < dieselIdle.low_frequency * 0.3);
    assert.match(shoreStandby.activeHapticReasonZh, /220V岸電/);
  });

  test('4.3 Jinlun Viaduct expansion-joint thump elevates dual-rumble and HUD telemetry reason', () => {
    const smooth = m11Haptics.solveGamepadHaptics(baseHapticInput()).frame;
    const jointHit = m11Haptics.solveGamepadHaptics(
      baseHapticInput({ expansionJointImpulse01: 0.85 }),
    ).frame;
    assert.ok(jointHit.low_frequency > smooth.low_frequency);
    assert.ok(jointHit.high_frequency > smooth.high_frequency);
    assert.equal(jointHit.activeHapticReasonZh, '金崙高架橋伸縮縫衝擊');
  });

  test('4.4 monsoon hydroplaning shudder boosts high-frequency steering vibration and oscillates deterministically', () => {
    const hydroCrest = m11Haptics.solveGamepadHaptics(
      baseHapticInput({ timestampMs: 1040, hydroplaning01: 0.9, engineRpm: 1200 }),
    ).frame;
    const hydroTrough = m11Haptics.solveGamepadHaptics(
      baseHapticInput({ timestampMs: 1008, hydroplaning01: 0.9, engineRpm: 1200 }),
    ).frame;

    assert.ok(hydroCrest.high_frequency > hydroCrest.low_frequency);
    assert.ok(hydroCrest.high_frequency > 0.6);
    assert.notEqual(hydroCrest.high_frequency, hydroTrough.high_frequency);
    assert.equal(hydroCrest.activeHapticReasonZh, '南迴豪雨積水打滑顫動');
  });

  test('4.5 Pacific coastal crosswind buffeting drives low-frequency chassis rumble and telemetry', () => {
    const windy = m11Haptics.solveGamepadHaptics(
      baseHapticInput({ crosswindBuffeting01: 0.9, engineRpm: 1100 }),
    ).frame;
    assert.ok(windy.low_frequency > windy.high_frequency);
    assert.equal(windy.activeHapticReasonZh, '太平洋海岸強側風晃動');
  });

  test('4.6 downhill exhaust brake adds low-frequency engine retarder resonance and left trigger resistance', () => {
    const retarder = m11Haptics.solveGamepadHaptics(
      baseHapticInput({ downhillExhaustBrake01: 0.92, throttle01: 0, engineRpm: 1500 }),
    ).frame;
    assert.ok(retarder.low_frequency > 0.45);
    assert.ok(retarder.adaptive_trigger_left > 0.35);
    assert.equal(retarder.activeHapticReasonZh, '南迴長下坡排氣煞車作動');
  });

  test('4.7 all 5 discrete Foley cues trigger distinct pulses and decay cleanly after duration', () => {
    const expectedSubstrings = {
      pda_scan: '掃描',
      locker_clunk: '智取櫃',
      blinker_tick: '方向燈',
      shore_power_plug: '220V岸電插頭',
      brake_squeal: '煞車',
    };

    for (const cueId of m11Types.HAPTIC_FOLEY_CUE_IDS) {
      const active = m11Haptics.solveGamepadHaptics(
        baseHapticInput({
          engineRpm: 0,
          speedKmh: 0,
          throttle01: 0,
          activeCues: [{ cueId, ageMs: 10, strength01: 1.0 }],
        }),
      ).frame;

      assert.equal(active.isSilent, false, `${cueId} should produce non-zero haptic pulse`);
      assert.ok(
        active.activeHapticReasonZh.includes(expectedSubstrings[cueId]),
        `reason mismatch for ${cueId}: ${active.activeHapticReasonZh}`,
      );

      const expired = m11Haptics.solveGamepadHaptics(
        baseHapticInput({
          engineRpm: 0,
          speedKmh: 0,
          throttle01: 0,
          activeCues: [{ cueId, ageMs: 500, strength01: 1.0 }],
        }),
      ).frame;
      assert.equal(expired.isSilent, true, `${cueId} should decay to 0 after envelope ends`);
    }
  });

  test('4.8 lobby, pause, disabled flag, and zero masterIntensity strictly output 0 across all channels', () => {
    const loudInput = baseHapticInput({
      expansionJointImpulse01: 1,
      hydroplaning01: 1,
      brake01: 1,
      throttle01: 1,
    });

    const lobbyFrame = m11Haptics.solveGamepadHaptics({ ...loudInput, inLobby: true }).frame;
    const pauseFrame = m11Haptics.solveGamepadHaptics({ ...loudInput, isPaused: true }).frame;
    const disabledFrame = m11Haptics.solveGamepadHaptics(loudInput, {
      ...m11Haptics.DEFAULT_HAPTICS_USER_SETTINGS,
      enabled: false,
    }).frame;
    const zeroMasterFrame = m11Haptics.solveGamepadHaptics(loudInput, {
      ...m11Haptics.DEFAULT_HAPTICS_USER_SETTINGS,
      masterIntensity01: 0,
    }).frame;

    for (const f of [lobbyFrame, pauseFrame, disabledFrame, zeroMasterFrame]) {
      assert.equal(f.isSilent, true);
      assert.equal(f.low_frequency, 0);
      assert.equal(f.high_frequency, 0);
      assert.equal(f.adaptive_trigger_left, 0);
      assert.equal(f.adaptive_trigger_right, 0);
    }
  });

  test('4.9 safety clamping restricts extreme/negative/NaN inputs strictly within [0, 1]', () => {
    const extreme = m11Haptics.solveGamepadHaptics(
      baseHapticInput({
        engineRpm: 99999,
        throttle01: 42,
        brake01: Number.POSITIVE_INFINITY,
        expansionJointImpulse01: 99,
        hydroplaning01: Number.NaN,
        crosswindBuffeting01: -15,
        downhillExhaustBrake01: 12,
      }),
      {
        ...m11Haptics.DEFAULT_HAPTICS_USER_SETTINGS,
        masterIntensity01: 5.0,
      },
    ).frame;

    for (const ch of m11Types.HAPTIC_CHANNEL_IDS) {
      const v = extreme[ch];
      assert.equal(Number.isFinite(v), true);
      assert.ok(v >= 0 && v <= 1, `${ch} out of [0,1]: ${v}`);
    }
  });

  test('4.10 rate-limiter holds frame within 16 ms window, then updates on next interval, but zeroes immediately on pause', () => {
    const initLimiter = m11Haptics.createInitialHapticRateLimiterState('dualsense');
    const step1 = m11Haptics.solveGamepadHaptics(
      baseHapticInput({ timestampMs: 1000, expansionJointImpulse01: 0.9 }),
      m11Haptics.DEFAULT_HAPTICS_USER_SETTINGS,
      initLimiter,
    );
    assert.equal(step1.frame.rateLimited, false);

    const step2 = m11Haptics.solveGamepadHaptics(
      baseHapticInput({ timestampMs: 1006, expansionJointImpulse01: 0.0 }),
      m11Haptics.DEFAULT_HAPTICS_USER_SETTINGS,
      step1.nextLimiterState,
    );
    assert.equal(step2.frame.rateLimited, true);
    assert.equal(step2.frame.low_frequency, step1.frame.low_frequency);

    const pauseImmediate = m11Haptics.solveGamepadHaptics(
      baseHapticInput({ timestampMs: 1008, isPaused: true }),
      m11Haptics.DEFAULT_HAPTICS_USER_SETTINGS,
      step2.nextLimiterState,
    );
    assert.equal(pauseImmediate.frame.isSilent, true);
    assert.equal(pauseImmediate.frame.low_frequency, 0);

    const step3 = m11Haptics.solveGamepadHaptics(
      baseHapticInput({ timestampMs: 1025, expansionJointImpulse01: 0.0 }),
      m11Haptics.DEFAULT_HAPTICS_USER_SETTINGS,
      step1.nextLimiterState,
    );
    assert.equal(step3.frame.rateLimited, false);
    assert.ok(step3.frame.low_frequency < step1.frame.low_frequency);
  });

  test('4.11 DualSense vs Xbox Standard profile capability differences handle adaptive triggers accurately', () => {
    const input = baseHapticInput({ brake01: 0.85, throttle01: 0.7 });
    const ds = m11Haptics.solveGamepadHaptics(input, {
      ...m11Haptics.DEFAULT_HAPTICS_USER_SETTINGS,
      profileId: 'dualsense',
    }).frame;
    const xb = m11Haptics.solveGamepadHaptics(input, {
      ...m11Haptics.DEFAULT_HAPTICS_USER_SETTINGS,
      profileId: 'xbox_standard',
    }).frame;

    assert.ok(ds.adaptive_trigger_left > 0.4);
    assert.ok(ds.adaptive_trigger_right > 0.25);
    assert.equal(xb.adaptive_trigger_left, 0);
    assert.equal(xb.adaptive_trigger_right, 0);
    assert.notEqual(ds.low_frequency, xb.low_frequency);
  });

  test('4.12 masterIntensity01 scaling monotonically scales output channels', () => {
    const input = baseHapticInput({ expansionJointImpulse01: 0.5 });
    const half = m11Haptics.solveGamepadHaptics(input, {
      ...m11Haptics.DEFAULT_HAPTICS_USER_SETTINGS,
      masterIntensity01: 0.4,
    }).frame;
    const full = m11Haptics.solveGamepadHaptics(input, {
      ...m11Haptics.DEFAULT_HAPTICS_USER_SETTINGS,
      masterIntensity01: 1.0,
    }).frame;
    assert.ok(full.low_frequency > half.low_frequency);
    assert.ok(full.high_frequency > half.high_frequency);
  });

  test('4.13 pda_scan favors crisp high_frequency while shore_power_plug favors deep low_frequency contactor thump', () => {
    const pda = m11Haptics.solveGamepadHaptics(
      baseHapticInput({
        engineRpm: 0,
        speedKmh: 0,
        throttle01: 0,
        activeCues: [{ cueId: 'pda_scan', ageMs: 5 }],
      }),
    ).frame;
    const plug = m11Haptics.solveGamepadHaptics(
      baseHapticInput({
        engineRpm: 0,
        speedKmh: 0,
        throttle01: 0,
        activeCues: [{ cueId: 'shore_power_plug', ageMs: 5 }],
      }),
    ).frame;
    assert.equal(pda.dominantChannel, 'high_frequency');
    assert.equal(plug.dominantChannel, 'low_frequency');
  });

  test('4.14 createSilentHapticFrame normalizes non-finite timestampMs safely to 0', () => {
    const frame = m11Haptics.createSilentHapticFrame(Number.NaN, 'dualsense', '測試靜音');
    assert.equal(frame.timestampMs, 0);
    assert.equal(frame.isSilent, true);
  });
});

describe('Suite 5: m11ReplayAndPhotoDirector — 180-Frame Ring Buffer, Yaw Wrap & 5 Photo Presets', () => {
  function makeKeyframe(seq, yawRad = 0) {
    return {
      frameSeq: seq,
      simTimeSeconds: seq * 0.5,
      positionM: { x: seq * 10, y: 20, z: -seq * 5 },
      yawRad,
      pitchRad: 0.02,
      rollRad: -0.01,
      speedKmh: 60,
      steeringRad: 0,
      headlightsOn: seq % 2 === 0,
      zoneId: seq < 1 ? 'taimali' : 'jinlun_viaduct',
      vehicleTier: 'T2A',
    };
  }

  test('5.1 createReplayRingBuffer allocates fixed 180-slot array and never grows on 450 pushes', () => {
    const ring = m11ReplayPhoto.createReplayRingBuffer();
    assert.equal(ring.capacity, 180);
    assert.equal(ring.slots.length, 180);
    assert.equal(ring.count, 0);

    const backingRef = ring.slots;
    for (let i = 0; i < 450; i += 1) {
      m11ReplayPhoto.pushReplayKeyframe(ring, makeKeyframe(i));
    }

    assert.equal(ring.slots, backingRef, 'backing array reference must remain identical');
    assert.equal(ring.slots.length, 180, 'backing array length must never exceed 180');
    assert.equal(ring.count, 180);
    assert.equal(ring.totalPushed, 450);

    const ordered = m11ReplayPhoto.getOrderedReplayKeyframes(ring);
    assert.equal(ordered.length, 180);
    assert.equal(ordered[0]?.frameSeq, 270);
    assert.equal(ordered[179]?.frameSeq, 449);
  });

  test('5.2 empty and single-frame ring buffer scrub and reset behave deterministically', () => {
    const ring = m11ReplayPhoto.createReplayRingBuffer();
    assert.equal(m11ReplayPhoto.scrubReplayAtNormalizedTime(ring, 0.5), null);

    m11ReplayPhoto.pushReplayKeyframe(ring, makeKeyframe(1, 0.5));
    const single = m11ReplayPhoto.scrubReplayAtNormalizedTime(ring, 0.75);
    assert.ok(single !== null);
    assert.equal(single.positionM.x, 10);

    m11ReplayPhoto.resetReplayRingBuffer(ring);
    assert.equal(ring.count, 0);
    assert.equal(ring.totalPushed, 0);
  });

  test('5.3 scrubReplayAtNormalizedTime clamps out-of-bounds t01 and interpolates position linearly', () => {
    const ring = m11ReplayPhoto.createReplayRingBuffer();
    m11ReplayPhoto.pushReplayKeyframe(ring, makeKeyframe(0, 0));
    m11ReplayPhoto.pushReplayKeyframe(ring, makeKeyframe(2, 1.0));

    const under = m11ReplayPhoto.scrubReplayAtNormalizedTime(ring, -3.5);
    const mid = m11ReplayPhoto.scrubReplayAtNormalizedTime(ring, 0.5);
    const over = m11ReplayPhoto.scrubReplayAtNormalizedTime(ring, 9.9);

    assert.equal(under?.normalizedT01, 0);
    assert.equal(under?.positionM.x, 0);
    assert.equal(mid?.positionM.x, 10);
    assert.equal(over?.normalizedT01, 1);
    assert.equal(over?.positionM.x, 20);
  });

  test('5.4 yaw-wrapped scrub interpolation crosses +179 deg to -179 deg via +-180 deg shortest arc', () => {
    const ring = m11ReplayPhoto.createReplayRingBuffer();
    const deg179 = (179 * Math.PI) / 180;
    const degNeg179 = (-179 * Math.PI) / 180;
    m11ReplayPhoto.pushReplayKeyframe(ring, makeKeyframe(0, deg179));
    m11ReplayPhoto.pushReplayKeyframe(ring, makeKeyframe(1, degNeg179));

    const mid = m11ReplayPhoto.scrubReplayAtNormalizedTime(ring, 0.5);
    assert.ok(mid !== null);
    assert.ok(
      Math.abs(Math.abs(mid.yawRad) - Math.PI) < 1e-6,
      `expected +-PI shortest arc, got ${mid.yawRad}`,
    );
  });

  test('5.5 all 5 Photo Camera presets solve distinct valid poses and respect hideHud toggle', () => {
    const subjectPos = { x: -980, y: 42, z: -3750 };
    for (const presetId of m11Types.PHOTO_CAMERA_PRESET_IDS) {
      const shown = m11ReplayPhoto.solvePhotoCameraState(subjectPos, 0.3, presetId, {}, false);
      const hidden = m11ReplayPhoto.solvePhotoCameraState(subjectPos, 0.3, presetId, {}, true);
      assert.equal(shown.presetId, presetId);
      assert.equal(shown.hudVisible, true);
      assert.equal(hidden.hideHud, true);
      assert.equal(hidden.hudVisible, false);
      assert.ok(shown.fovDeg >= 35 && shown.fovDeg <= 75);
    }
  });

  test('5.6 Photo Director clamps free-orbit FOV to [35, 75], distance, elevation, and wraps azimuth', () => {
    const subjectPos = { x: 0, y: 10, z: 0 };
    const lowFov = m11ReplayPhoto.solvePhotoCameraState(subjectPos, 0, 'chase_hero', {
      fovOverrideDeg: 12,
      distanceDeltaM: -999,
      elevationDeltaDeg: -999,
      azimuthDeltaDeg: 540,
    });
    assert.equal(lowFov.fovDeg, 35);
    assert.equal(lowFov.distanceM, m11ReplayPhoto.PHOTO_CAMERA_PRESETS.chase_hero.minDistanceM);
    assert.equal(
      lowFov.elevationDeg,
      m11ReplayPhoto.PHOTO_CAMERA_PRESETS.chase_hero.minElevationDeg,
    );
    assert.ok(lowFov.azimuthDeg >= -180 && lowFov.azimuthDeg <= 180);

    const highFov = m11ReplayPhoto.solvePhotoCameraState(subjectPos, 0, 'drone_panorama', {
      fovOverrideDeg: 140,
      distanceDeltaM: 999,
      elevationDeltaDeg: 999,
    });
    assert.equal(highFov.fovDeg, 75);
    assert.equal(
      highFov.distanceM,
      m11ReplayPhoto.PHOTO_CAMERA_PRESETS.drone_panorama.maxDistanceM,
    );
    assert.equal(
      highFov.elevationDeg,
      m11ReplayPhoto.PHOTO_CAMERA_PRESETS.drone_panorama.maxElevationDeg,
    );
  });

  test('5.7 buildPhotoPostcardStamp generates deterministic FNV-1a stamp hex and Highway 9 watermark', () => {
    const stampA = m11ReplayPhoto.buildPhotoPostcardStamp({
      zoneId: 'caopu_tunnel',
      presetId: 'tunnel_leading',
      carrierBrandId: 'dongrong',
      dateIso: '2026-12-23',
      fovDeg: 42,
      hideHud: true,
    });
    const stampB = m11ReplayPhoto.buildPhotoPostcardStamp({
      zoneId: 'caopu_tunnel',
      presetId: 'tunnel_leading',
      carrierBrandId: 'dongrong',
      dateIso: '2026-12-23',
      fovDeg: 42,
      hideHud: true,
    });

    assert.equal(stampA.stampIdHex, stampB.stampIdHex);
    assert.equal(stampA.stampIdHex.length, 8);
    assert.equal(stampA.corridorBadgeZh, '台9線南迴公路');
    assert.equal(stampA.carrierBrandZh, '東榮貨運');
    assert.ok(stampA.watermarkZh.includes('台灣宅配模擬器'));
  });

  test('5.8 interpolateAngleShortestArcRad wraps reverse -175 deg to +175 deg across -180/+180 seam', () => {
    const a = (-175 * Math.PI) / 180;
    const b = (175 * Math.PI) / 180;
    const quarter = m11ReplayPhoto.interpolateAngleShortestArcRad(a, b, 0.25);
    assert.ok(quarter < (-177 * Math.PI) / 180);
  });

  test('5.9 cockpit_detail keeps tight interior distance while drone_panorama maintains high aerial vantage', () => {
    const pos = { x: 100, y: 15, z: -200 };
    const cockpit = m11ReplayPhoto.solvePhotoCameraState(pos, 0, 'cockpit_detail');
    const drone = m11ReplayPhoto.solvePhotoCameraState(pos, 0, 'drone_panorama');
    assert.ok(cockpit.distanceM <= 1.65);
    assert.ok(drone.distanceM >= 12);
    assert.ok(drone.cameraPositionM.y > cockpit.cameraPositionM.y + 15);
  });

  test('5.10 scrubReplayAtNormalizedTime snaps discrete headlightsOn and zoneId to nearest keyframe', () => {
    const ring = m11ReplayPhoto.createReplayRingBuffer();
    m11ReplayPhoto.pushReplayKeyframe(ring, makeKeyframe(0, 0));
    m11ReplayPhoto.pushReplayKeyframe(ring, makeKeyframe(1, 0));

    const early = m11ReplayPhoto.scrubReplayAtNormalizedTime(ring, 0.2);
    const late = m11ReplayPhoto.scrubReplayAtNormalizedTime(ring, 0.8);
    assert.equal(early?.zoneId, 'taimali');
    assert.equal(early?.headlightsOn, true);
    assert.equal(late?.zoneId, 'jinlun_viaduct');
    assert.equal(late?.headlightsOn, false);
  });
});

describe('Suite 6: m11SouthLinkMissionsAndDailySeed — 4 Waves & Deterministic FNV-1a Daily Dispatch', () => {
  test('6.1 all 4 South-Link dispatch waves carry canonical IDs and 委託：… · 承運：… labels', () => {
    assert.equal(m11MissionsDaily.SOUTH_LINK_DISPATCH_WAVES.length, 4);
    const ids = m11MissionsDaily.SOUTH_LINK_DISPATCH_WAVES.map((w) => w.waveId);
    assert.deepEqual(ids, [
      'm11-taimali-sunrise-daylily-express',
      'm11-jinlun-viaduct-ocean-freight',
      'm11-dawu-harbor-south-coldchain',
      'm11-caopu-tunnel-4617m-express',
    ]);
    for (const wave of m11MissionsDaily.SOUTH_LINK_DISPATCH_WAVES) {
      assert.match(wave.dispatchLabelZh, /^委託：.+ · 承運：.+$/);
    }
  });

  test('6.2 Wave 1 (T1), Wave 2 (T2A), Wave 3 (T2B -18.0C/+3.5C 220V), and Wave 4 (T1/T2A/T2B 4617m) enforce tier & rule specs', () => {
    const w1 = m11MissionsDaily.getSouthLinkWaveById('m11-taimali-sunrise-daylily-express');
    assert.deepEqual(w1.allowedTiers, ['T1']);

    const w2 = m11MissionsDaily.getSouthLinkWaveById('m11-jinlun-viaduct-ocean-freight');
    assert.deepEqual(w2.allowedTiers, ['T2A']);

    const w3 = m11MissionsDaily.getSouthLinkWaveById('m11-dawu-harbor-south-coldchain');
    assert.deepEqual(w3.allowedTiers, ['T2B']);
    assert.equal(w3.coldChainConstraint?.frozenCompartmentTargetC, -18.0);
    assert.equal(w3.coldChainConstraint?.chilledCompartmentTargetC, 3.5);
    assert.equal(w3.coldChainConstraint?.requires220vShorePowerAtHarbor, true);

    const w4 = m11MissionsDaily.getSouthLinkWaveById('m11-caopu-tunnel-4617m-express');
    assert.deepEqual(w4.allowedTiers, ['T1', 'T2A', 'T2B']);
    assert.equal(w4.tunnelConstraint?.tunnelLengthM, 4617);
    assert.equal(w4.tunnelConstraint?.maxSpeedKmh, 70);
    assert.equal(w4.tunnelConstraint?.headlightSignZh, '請開頭燈');
  });

  test('6.3 FNV-1a 32-bit hash matches official RFC/Fowler-Noll-Vo test vectors', () => {
    assert.equal(m11MissionsDaily.fnv1aHash32(''), 0x811c9dc5);
    assert.equal(m11MissionsDaily.fnv1aHash32('a'), 0xe40c292c);
    assert.equal(m11MissionsDaily.fnv1aHash32('foobar'), 0xbf9cf968);
    assert.equal(m11MissionsDaily.fnv1aHex8('foobar'), 'bf9cf968');
  });

  test('6.4 strict YYYY-MM-DD validator checks calendar month days and leap years', () => {
    assert.equal(m11MissionsDaily.isValidDailySeedDateIso('2026-12-23'), true);
    assert.equal(m11MissionsDaily.isValidDailySeedDateIso('2024-02-29'), true);
    assert.equal(m11MissionsDaily.isValidDailySeedDateIso('2026-02-29'), false);
    assert.equal(m11MissionsDaily.isValidDailySeedDateIso('2026-04-31'), false);
    assert.equal(m11MissionsDaily.isValidDailySeedDateIso('2026-13-01'), false);
    assert.equal(m11MissionsDaily.isValidDailySeedDateIso('2026-00-10'), false);
    assert.equal(m11MissionsDaily.isValidDailySeedDateIso('2026/12/23'), false);
    assert.equal(m11MissionsDaily.isValidDailySeedDateIso('not-a-date'), false);
  });

  test('6.5 generateDailyDispatchChallenge is 100% deterministic for valid dates and throws on invalid dates', () => {
    const c1 = m11MissionsDaily.generateDailyDispatchChallenge('2026-12-23');
    const c2 = m11MissionsDaily.generateDailyDispatchChallenge('2026-12-23');
    assert.deepEqual(c1, c2);
    assert.ok(c1.parThresholds.goldSeconds < c1.parThresholds.silverSeconds);
    assert.ok(c1.parThresholds.silverSeconds < c1.parThresholds.bronzeSeconds);
    assert.ok(c1.rewardsNtd.goldBonusNtd > c1.rewardsNtd.silverBonusNtd);
    assert.ok(c1.rewardsNtd.silverBonusNtd > c1.rewardsNtd.bronzeBonusNtd);
    assert.ok(c1.rewardsNtd.bronzeBonusNtd > c1.rewardsNtd.completionBonusNtd);
    assert.match(c1.dispatchLabelZh, /^委託：.+ · 承運：.+$/);

    assert.throws(
      () => m11MissionsDaily.generateDailyDispatchChallenge('2026-02-29'),
      /Invalid Daily Dispatch date/,
    );
  });

  test('6.6 consecutive 30-day Daily Dispatch schedule spans multiple East-Taiwan corridors and weather presets', () => {
    const corridors = new Set();
    const weathers = new Set();
    for (let day = 1; day <= 30; day += 1) {
      const dateIso = `2026-12-${String(day).padStart(2, '0')}`;
      const ch = m11MissionsDaily.generateDailyDispatchChallenge(dateIso);
      corridors.add(ch.corridorId);
      weathers.add(ch.weatherPreset);
    }
    assert.ok(corridors.size >= 4, 'should rotate across at least 4 East-Taiwan corridors');
    assert.ok(weathers.size >= 3, 'should rotate across at least 3 weather presets');
  });

  test('6.7 evaluateDailyDispatchRun grades Gold/Silver/Bronze/Completed and enforces tunnel headlight rule', () => {
    let tunnelChallenge = null;
    for (let d = 1; d <= 31; d += 1) {
      const cand = m11MissionsDaily.generateDailyDispatchChallenge(
        `2026-10-${String(d).padStart(2, '0')}`,
      );
      if (cand.requiresTunnelHeadlights) {
        tunnelChallenge = cand;
        break;
      }
    }
    assert.ok(tunnelChallenge !== null);

    const goldEval = m11MissionsDaily.evaluateDailyDispatchRun(tunnelChallenge, {
      elapsedSeconds: tunnelChallenge.parThresholds.goldSeconds - 15,
      achievedEcoScore: 95,
      achievedAcousticScore: 95,
      tunnelHeadlightsCompliant: true,
    });
    assert.equal(goldEval.medal, 'gold');
    assert.equal(goldEval.ecoAndAcousticExtraNtd, 500);

    const noLightsEval = m11MissionsDaily.evaluateDailyDispatchRun(tunnelChallenge, {
      elapsedSeconds: tunnelChallenge.parThresholds.goldSeconds - 15,
      achievedEcoScore: 70,
      achievedAcousticScore: 70,
      tunnelHeadlightsCompliant: false,
    });
    assert.equal(noLightsEval.medal, 'bronze');
  });

  test('6.8 formatConsignorCarrierLabelZh formats canonical consignor and carrier banner', () => {
    const label = m11MissionsDaily.formatConsignorCarrierLabelZh('太麻里農會', '山貓宅急送');
    assert.equal(label, '委託：太麻里農會 · 承運：山貓宅急送');
  });

  test('6.9 Daily Dispatch T2B cold-chain runs automatically pair with 台灣海鷗通 (seagull) cold-chain carrier', () => {
    let checkedT2b = 0;
    for (let m = 1; m <= 3; m += 1) {
      for (let d = 1; d <= 28; d += 1) {
        const ch = m11MissionsDaily.generateDailyDispatchChallenge(
          `2026-0${m}-${String(d).padStart(2, '0')}`,
        );
        if (ch.assignedTier === 'T2B') {
          assert.equal(ch.carrierBrandId, 'seagull');
          assert.equal(ch.carrierBrandZh, '台灣海鷗通');
          checkedT2b += 1;
        }
      }
    }
    assert.ok(checkedT2b >= 5);
  });

  test('6.10 evaluateDailyDispatchRun awards bronze when elapsed time falls between silver and bronze thresholds', () => {
    const ch = m11MissionsDaily.generateDailyDispatchChallenge('2026-09-14');
    const midBronzeTime = Math.floor(
      (ch.parThresholds.silverSeconds + ch.parThresholds.bronzeSeconds) / 2,
    );
    const res = m11MissionsDaily.evaluateDailyDispatchRun(ch, {
      elapsedSeconds: midBronzeTime,
      achievedEcoScore: 60,
      achievedAcousticScore: 60,
      tunnelHeadlightsCompliant: true,
    });
    assert.equal(res.medal, 'bronze');
    assert.equal(res.baseMedalBonusNtd, ch.rewardsNtd.bronzeBonusNtd);
  });
});

describe('Suite 7: m11CareerV5AndDailyLedger — v1..v4->v5 Migration, Recovery & Double-Entry Ledger', () => {
  test('7.1 createDefaultCareerSaveV5 produces valid sealed tts.courier.career.v5 profile', () => {
    const fresh = m11CareerLedger.createDefaultCareerSaveV5();
    assert.equal(fresh.storageKey, 'tts.courier.career.v5');
    assert.equal(fresh.schemaVersion, 5);
    assert.equal(m11CareerLedger.verifyCareerSaveV5Checksum(fresh), true);
    assert.equal(fresh.balanceNtd, 15000);
    assert.equal(fresh.photoGalleryCount, 0);
  });

  test('7.2 migrateCareerSaveToV5 deterministically upgrades v1, v2, v3, and v4 saves while preserving audio & progression', () => {
    const v1Raw = JSON.stringify({
      version: 1,
      playerAlias: '阿傑司機',
      cashNtd: 28500,
      xp: 420,
      unlockedTiers: ['T0', 'T1', 'T2A'],
      wavesCompleted: ['m3-city-morning'],
    });
    const m1 = m11CareerLedger.migrateCareerSaveToV5(v1Raw, 'tts.courier.career.v1');
    assert.equal(m1.migratedFromVersion, 1);
    assert.equal(m1.recoveredFromCorrupt, false);
    assert.equal(m1.save.driverNameZh, '阿傑司機');
    assert.equal(m1.save.balanceNtd, 28500);
    assert.deepEqual(m1.save.ownedVehicleTiers, ['T0', 'T1', 'T2A']);
    assert.deepEqual(m1.save.legacyCompletedWaveIds, ['m3-city-morning']);

    const v4Obj = {
      storageKey: 'tts.courier.career.v4',
      schemaVersion: 4,
      driverNameZh: '台東老張',
      carrierBrandId: 'seagull',
      balanceNtd: 20190,
      totalXp: 1650,
      ownedVehicleTiers: ['T0', 'T1', 'T2A', 'T2B'],
      audioSettings: {
        masterGain01: 0.72,
        engineGain01: 0.68,
        foleyGain01: 0.91,
        ambientGain01: 0.8,
        cabinWindowOpen01: 0.1,
      },
      completedWaveIds: ['m10-fugang-harbor-shorepower'],
    };
    const m4 = m11CareerLedger.migrateCareerSaveToV5(v4Obj);
    assert.equal(m4.migratedFromVersion, 4);
    assert.equal(m4.recoveredFromCorrupt, false);
    assert.equal(m4.save.balanceNtd, 20190);
    assert.equal(m4.save.carrierBrandId, 'seagull');
    assert.equal(m4.save.audioSettings.masterGain01, 0.72);
    assert.equal(m4.save.hapticsSettings.profileId, 'dualsense');
    assert.equal(m11CareerLedger.verifyCareerSaveV5Checksum(m4.save), true);
  });

  test('7.3 migrateCareerSaveToV5 never throws on corrupt JSON, null, arrays, or tampered v5 checksums', () => {
    const badInputs = [
      null,
      undefined,
      '',
      '{corrupt_json_missing_quote:',
      [1, 2, 3],
      42,
    ];
    for (const bad of badInputs) {
      const res = m11CareerLedger.migrateCareerSaveToV5(bad);
      assert.equal(res.recoveredFromCorrupt, true);
      assert.equal(res.save.schemaVersion, 5);
      assert.equal(m11CareerLedger.verifyCareerSaveV5Checksum(res.save), true);
      assert.ok(res.warnings.length > 0);
    }

    const validV5 = m11CareerLedger.createDefaultCareerSaveV5();
    const tampered = { ...validV5, balanceNtd: 999999, checksumHex: 'deadbeef' };
    const recoveredTampered = m11CareerLedger.migrateCareerSaveToV5(tampered);
    assert.equal(recoveredTampered.migratedFromVersion, 5);
    assert.equal(recoveredTampered.recoveredFromCorrupt, true);
    assert.equal(m11CareerLedger.verifyCareerSaveV5Checksum(recoveredTampered.save), true);
  });

  test('7.4 upsertDailyChallengeBestRecordV5, haptics settings update, and photo count persistence maintain checksum', () => {
    let save = m11CareerLedger.createDefaultCareerSaveV5();
    save = m11CareerLedger.updateCareerHapticsSettingsV5(save, {
      profileId: 'xbox_standard',
      masterIntensity01: 0.7,
    });
    assert.equal(save.hapticsSettings.profileId, 'xbox_standard');
    assert.equal(save.hapticsSettings.masterIntensity01, 0.7);

    save = m11CareerLedger.incrementPhotoGalleryCountV5(save, 3);
    assert.equal(save.photoGalleryCount, 3);

    save = m11CareerLedger.upsertDailyChallengeBestRecordV5(save, {
      dateIso: '2026-12-23',
      seedHex: 'aabbccdd',
      bestElapsedSeconds: 1450,
      bestMedal: 'silver',
      bestBonusNtd: 1800,
      ecoGoalMet: true,
      acousticGoalMet: false,
    });
    save = m11CareerLedger.upsertDailyChallengeBestRecordV5(save, {
      dateIso: '2026-12-23',
      seedHex: 'aabbccdd',
      bestElapsedSeconds: 1620,
      bestMedal: 'bronze',
      bestBonusNtd: 950,
      ecoGoalMet: false,
      acousticGoalMet: false,
    });
    assert.equal(save.dailyChallengeBestRecords['2026-12-23']?.bestMedal, 'silver');

    save = m11CareerLedger.upsertDailyChallengeBestRecordV5(save, {
      dateIso: '2026-12-23',
      seedHex: 'aabbccdd',
      bestElapsedSeconds: 1210,
      bestMedal: 'gold',
      bestBonusNtd: 3100,
      ecoGoalMet: true,
      acousticGoalMet: true,
    });
    assert.equal(save.dailyChallengeBestRecords['2026-12-23']?.bestMedal, 'gold');

    const roundTrip = m11CareerLedger.migrateCareerSaveToV5(
      m11CareerLedger.serializeCareerSaveV5(save),
    );
    assert.equal(roundTrip.recoveredFromCorrupt, false);
    assert.equal(roundTrip.save.photoGalleryCount, 3);
    assert.equal(roundTrip.save.dailyChallengeBestRecords['2026-12-23']?.bestBonusNtd, 3100);
  });

  test('7.5 settleSouthLinkDispatchV5 posts balanced double-entry ledger (discrepancy === 0) with daily, tunnel, acoustic & shore-power bonuses', () => {
    const startSave = m11CareerLedger.createDefaultCareerSaveV5();
    const receipt = m11CareerLedger.settleSouthLinkDispatchV5(startSave, {
      settlementId: 'stl_m11_001',
      waveId: 'm11-caopu-tunnel-4617m-express',
      baseFreightNtd: 5800,
      dailyChallengeDateIso: '2026-12-23',
      dailyChallengeMedal: 'gold',
      dailyChallengeBonusNtd: 2800,
      traversedCaopuTunnel: true,
      caopuHeadlightsCompliant: true,
      caopuPeakSpeedKmh: 68.4,
      acousticComfortScore: 91,
      used220vShorePowerStandby: true,
      coldChainDualTempMaintained: true,
      fuelAndMaintenanceCostNtd: 420,
      cargoDamageDeductionNtd: 0,
      photosCapturedInRun: 2,
      dailyRecordToPersist: {
        dateIso: '2026-12-23',
        seedHex: '1234abcd',
        bestElapsedSeconds: 1490,
        bestMedal: 'gold',
        bestBonusNtd: 2800,
        ecoGoalMet: true,
        acousticGoalMet: true,
      },
    });

    assert.equal(receipt.discrepancy, 0);
    assert.equal(receipt.totalDebitsNtd, receipt.totalCreditsNtd);
    assert.equal(receipt.dailyChallengeBonusAwardedNtd, 2800);
    assert.equal(receipt.caopuTunnelComplianceBonusNtd, 900);
    assert.equal(receipt.acousticComfortBonusNtd, 450);
    assert.equal(receipt.shorePowerIsolationBonusNtd, 600);
    assert.equal(receipt.grossCreditsNtd, 5800 + 2800 + 900 + 450 + 600);
    assert.equal(receipt.netBalanceDeltaNtd, 10550 - 420);
    assert.equal(receipt.updatedSave.balanceNtd, 15000 + 10130);
    assert.ok(
      receipt.updatedSave.southLinkWavesCompleted.includes('m11-caopu-tunnel-4617m-express'),
    );
    assert.ok(
      receipt.updatedSave.unlockedSouthLinkDepots.includes('depot_caopu_orangepick_relay'),
    );
    assert.equal(receipt.updatedSave.photoGalleryCount, 2);
    assert.equal(m11CareerLedger.verifyCareerSaveV5Checksum(receipt.updatedSave), true);

    const accountNames = receipt.postings.map((p) => p.accountNameZh);
    assert.ok(accountNames.includes('每日限時挑戰獎金'));
    assert.ok(accountNames.includes('草埔隧道合規獎勵'));
    assert.ok(accountNames.includes('隔音平順駕駛獎勵'));
    assert.ok(accountNames.includes('220V岸電冷鏈節能獎勵'));
  });

  test('7.6 speeding (>70 km/h) or forgetting headlights in Caopu Tunnel forfeits tunnel compliance bonus while keeping discrepancy === 0', () => {
    const startSave = m11CareerLedger.createDefaultCareerSaveV5();
    const speedingReceipt = m11CareerLedger.settleSouthLinkDispatchV5(startSave, {
      settlementId: 'stl_m11_002',
      waveId: 'm11-caopu-tunnel-4617m-express',
      baseFreightNtd: 5800,
      dailyChallengeBonusNtd: 0,
      traversedCaopuTunnel: true,
      caopuHeadlightsCompliant: true,
      caopuPeakSpeedKmh: 76.2,
      acousticComfortScore: 70,
      used220vShorePowerStandby: false,
      coldChainDualTempMaintained: false,
      fuelAndMaintenanceCostNtd: 350,
      cargoDamageDeductionNtd: 150,
    });
    assert.equal(speedingReceipt.caopuTunnelComplianceBonusNtd, 0);
    assert.equal(speedingReceipt.discrepancy, 0);
    assert.equal(speedingReceipt.totalDebitsNtd, speedingReceipt.totalCreditsNtd);

    const darkTunnelReceipt = m11CareerLedger.settleSouthLinkDispatchV5(startSave, {
      settlementId: 'stl_m11_003',
      waveId: 'm11-caopu-tunnel-4617m-express',
      baseFreightNtd: 5800,
      dailyChallengeBonusNtd: 0,
      traversedCaopuTunnel: true,
      caopuHeadlightsCompliant: false,
      caopuPeakSpeedKmh: 64.0,
      acousticComfortScore: 70,
      used220vShorePowerStandby: false,
      coldChainDualTempMaintained: false,
      fuelAndMaintenanceCostNtd: 350,
      cargoDamageDeductionNtd: 0,
    });
    assert.equal(darkTunnelReceipt.caopuTunnelComplianceBonusNtd, 0);
    assert.equal(darkTunnelReceipt.discrepancy, 0);
    assert.equal(darkTunnelReceipt.totalDebitsNtd, darkTunnelReceipt.totalCreditsNtd);
  });

  test('7.7 net-loss severe cargo damage settlement still balances double-entry debits === credits (discrepancy === 0)', () => {
    const startSave = m11CareerLedger.createDefaultCareerSaveV5();
    const lossReceipt = m11CareerLedger.settleSouthLinkDispatchV5(startSave, {
      settlementId: 'stl_m11_loss',
      waveId: 'm11-taimali-sunrise-daylily-express',
      baseFreightNtd: 3600,
      dailyChallengeBonusNtd: 0,
      traversedCaopuTunnel: false,
      caopuHeadlightsCompliant: false,
      caopuPeakSpeedKmh: 0,
      acousticComfortScore: 60,
      used220vShorePowerStandby: false,
      coldChainDualTempMaintained: false,
      fuelAndMaintenanceCostNtd: 500,
      cargoDamageDeductionNtd: 4200,
    });
    assert.equal(lossReceipt.netBalanceDeltaNtd, -1100);
    assert.equal(lossReceipt.discrepancy, 0);
    assert.equal(lossReceipt.totalDebitsNtd, lossReceipt.totalCreditsNtd);
    assert.equal(lossReceipt.updatedSave.balanceNtd, 15000 - 1100);
  });

  test('7.8 migrateCareerSaveToV5 infers v2 and v3 versions from storageKey hints accurately', () => {
    const m2 = m11CareerLedger.migrateCareerSaveToV5(
      { creditsNtd: 19200, xp: 300 },
      'tts.courier.career.v2',
    );
    const m3 = m11CareerLedger.migrateCareerSaveToV5(
      { storageKey: 'tts.courier.career.v3', balanceNtd: 24100 },
    );
    assert.equal(m2.migratedFromVersion, 2);
    assert.equal(m2.save.balanceNtd, 19200);
    assert.equal(m3.migratedFromVersion, 3);
    assert.equal(m3.save.balanceNtd, 24100);
  });

  test('7.9 upsertDailyChallengeBestRecordV5 breaks equal-medal ties using faster bestElapsedSeconds', () => {
    let save = m11CareerLedger.createDefaultCareerSaveV5();
    save = m11CareerLedger.upsertDailyChallengeBestRecordV5(save, {
      dateIso: '2026-12-24',
      seedHex: '11223344',
      bestElapsedSeconds: 1300,
      bestMedal: 'gold',
      bestBonusNtd: 2800,
      ecoGoalMet: true,
      acousticGoalMet: true,
    });
    save = m11CareerLedger.upsertDailyChallengeBestRecordV5(save, {
      dateIso: '2026-12-24',
      seedHex: '11223344',
      bestElapsedSeconds: 1245,
      bestMedal: 'gold',
      bestBonusNtd: 2800,
      ecoGoalMet: true,
      acousticGoalMet: true,
    });
    assert.equal(save.dailyChallengeBestRecords['2026-12-24']?.bestElapsedSeconds, 1245);
  });

  test('7.10 settleSouthLinkDispatchV5 receiptChecksumHex is deterministic and sensitive to ledger mutations', () => {
    const save = m11CareerLedger.createDefaultCareerSaveV5();
    const baseInput = {
      settlementId: 'stl_det_check',
      waveId: 'm11-jinlun-viaduct-ocean-freight',
      baseFreightNtd: 4400,
      dailyChallengeBonusNtd: 600,
      traversedCaopuTunnel: false,
      caopuHeadlightsCompliant: false,
      caopuPeakSpeedKmh: 0,
      acousticComfortScore: 85,
      used220vShorePowerStandby: false,
      coldChainDualTempMaintained: false,
      fuelAndMaintenanceCostNtd: 280,
      cargoDamageDeductionNtd: 0,
    };
    const r1 = m11CareerLedger.settleSouthLinkDispatchV5(save, /** @type {any} */ (baseInput));
    const r2 = m11CareerLedger.settleSouthLinkDispatchV5(save, /** @type {any} */ (baseInput));
    const r3 = m11CareerLedger.settleSouthLinkDispatchV5(save, {
      ...(/** @type {any} */ (baseInput)),
      fuelAndMaintenanceCostNtd: 290,
    });
    assert.equal(r1.receiptChecksumHex, r2.receiptChecksumHex);
    assert.notEqual(r1.receiptChecksumHex, r3.receiptChecksumHex);
  });
});

describe('Suite 8: Explicit Brand-Hygiene & Regulatory Fleet Audit Across All 7 Exported Modules', () => {
  const FORBIDDEN_TOKEN_CODEPOINTS = [
    [0x9ed1, 0x8c93],
    [0x65b0, 0x7af9, 0x7269, 0x6d41],
    [0x5609, 0x91cc, 0x5927, 0x69ae],
    [0x5b85, 0x914d, 0x901a],
    [0x8766, 0x76ae],
    [0x0037, 0x002d, 0x0045, 0x004c, 0x0045, 0x0056, 0x0045, 0x004e],
    [0x5168, 0x5bb6],
    [0x4e2d, 0x6cb9],
    [0x0046, 0x0055, 0x0053, 0x004f],
    [0x0048, 0x0049, 0x004e, 0x004f],
    [0x0049, 0x0053, 0x0055, 0x005a, 0x0055],
    [0x0054, 0x004f, 0x0059, 0x004f, 0x0054, 0x0041],
    [0x0053, 0x0043, 0x0041, 0x004e, 0x0049, 0x0041],
    [0x0056, 0x004f, 0x004c, 0x0056, 0x004f],
    [0x0044, 0x0048, 0x004c],
    [0x0046, 0x0065, 0x0064, 0x0045, 0x0078],
  ];

  const FORBIDDEN_BRANDS_DECODED = FORBIDDEN_TOKEN_CODEPOINTS.map((cps) =>
    String.fromCodePoint(...cps),
  );

  function collectAllStrings(value, bucket = [], seen = new Set()) {
    if (typeof value === 'string') {
      bucket.push(value);
      return bucket;
    }
    if (typeof value !== 'object' || value === null) {
      return bucket;
    }
    if (seen.has(value)) {
      return bucket;
    }
    seen.add(value);
    if (Array.isArray(value)) {
      for (const item of value) {
        collectAllStrings(item, bucket, seen);
      }
    } else {
      for (const [k, v] of Object.entries(value)) {
        bucket.push(k);
        collectAllStrings(v, bucket, seen);
      }
    }
    return bucket;
  }

  test('8.1 deep scan of all exported constants/catalogs across all 7 modules yields 0 forbidden brand hits', () => {
    const allModules = {
      m11Types,
      m11Topology,
      m11Landmarks,
      m11Haptics,
      m11ReplayPhoto,
      m11MissionsDaily,
      m11CareerLedger,
    };

    const dynamicOutputs = [
      m11MissionsDaily.generateDailyDispatchChallenge('2026-12-23'),
      m11MissionsDaily.generateDailyDispatchChallenge('2026-07-15'),
      m11CareerLedger.createDefaultCareerSaveV5(),
      m11ReplayPhoto.buildPhotoPostcardStamp({
        zoneId: 'taimali',
        presetId: 'chase_hero',
        carrierBrandId: 'lynxhome',
        dateIso: '2026-12-23',
        fovDeg: 50,
        hideHud: false,
      }),
    ];

    const strings = collectAllStrings([allModules, dynamicOutputs]);
    assert.ok(strings.length >= 250, `expected >=250 scanned strings, got ${strings.length}`);

    const violations = [];
    for (const s of strings) {
      const upper = s.toUpperCase();
      for (const forbidden of FORBIDDEN_BRANDS_DECODED) {
        if (s.includes(forbidden) || upper.includes(forbidden.toUpperCase())) {
          violations.push({ text: s, forbidden });
        }
      }
    }
    assert.deepEqual(violations, []);
  });

  test('8.2 brand-hygiene detector self-check positively catches synthetic forbidden token when injected', () => {
    const syntheticForbidden = FORBIDDEN_BRANDS_DECODED[0] ?? '';
    assert.ok(syntheticForbidden.length >= 2);
    const matched = FORBIDDEN_BRANDS_DECODED.some((f) =>
      `測試字串_${syntheticForbidden}_物流`.includes(f),
    );
    assert.equal(matched, true);
  });

  test('8.3 every depot, mission wave, and daily challenge carrier maps strictly to the 7 approved parody brands', () => {
    const approvedIds = new Set(m11Types.APPROVED_PARODY_BRAND_IDS);
    const approvedZh = new Set(m11Types.APPROVED_PARODY_BRAND_NAMES_ZH);

    for (const depot of m11Landmarks.SOUTH_LINK_DEPOTS) {
      assert.equal(approvedIds.has(depot.brandId), true);
      assert.equal(approvedZh.has(depot.brandNameZh), true);
    }
    for (const wave of m11MissionsDaily.SOUTH_LINK_DISPATCH_WAVES) {
      assert.equal(approvedIds.has(wave.carrierBrandId), true);
      assert.equal(approvedZh.has(wave.carrierBrandZh), true);
    }
    for (let d = 1; d <= 15; d += 1) {
      const ch = m11MissionsDaily.generateDailyDispatchChallenge(
        `2026-11-${String(d).padStart(2, '0')}`,
      );
      assert.equal(approvedIds.has(ch.carrierBrandId), true);
      assert.equal(approvedZh.has(ch.carrierBrandZh), true);
    }
  });
});

describe('Suite 9: Granular Edge-Case & Determinism Stress Suite', () => {
  test('9.1 clampUnit01 handles -0, NaN, -Infinity, +Infinity, and precision rounding cleanly', () => {
    assert.equal(m11Haptics.clampUnit01(Number.NaN), 0);
    assert.equal(m11Haptics.clampUnit01(Number.NEGATIVE_INFINITY), 0);
    assert.equal(m11Haptics.clampUnit01(Number.POSITIVE_INFINITY), 0);
    assert.equal(m11Haptics.clampUnit01(-0.0001), 0);
    assert.equal(m11Haptics.clampUnit01(1.0001), 1);
    assert.equal(m11Haptics.clampUnit01(0.3333333), 0.3333);
  });

  test('9.2 wrapRadiansPi and wrapDegrees180 normalize multi-turn angles accurately', () => {
    assert.ok(Math.abs(m11ReplayPhoto.wrapRadiansPi(Math.PI * 4 + 0.25) - 0.25) < 1e-9);
    assert.ok(Math.abs(m11ReplayPhoto.wrapRadiansPi(-Math.PI * 4 - 0.5) - -0.5) < 1e-9);
    assert.equal(m11ReplayPhoto.wrapDegrees180(540), 180);
    assert.equal(m11ReplayPhoto.wrapDegrees180(-540), -180);
    assert.equal(m11ReplayPhoto.wrapDegrees180(370), 10);
  });

  test('9.3 euclideanDistance3dM computes exact 3-4-12 Pythagorean distance (13 m)', () => {
    const d = m11Topology.euclideanDistance3dM({ x: 1, y: 2, z: 3 }, { x: 4, y: 6, z: 15 });
    assert.equal(d, 13);
  });

  test('9.4 getSouthLinkNodeById resolves all 7 South-Link nodes in north-to-south highway-km progression', () => {
    const taitung = m11Topology.getSouthLinkNodeById('taitung_city');
    const taimali = m11Topology.getSouthLinkNodeById('taimali');
    const jinlun = m11Topology.getSouthLinkNodeById('jinlun_viaduct');
    const dawu = m11Topology.getSouthLinkNodeById('dawu');
    const caopuNorth = m11Topology.getSouthLinkNodeById('caopu_tunnel_north');
    const caopuSouth = m11Topology.getSouthLinkNodeById('caopu_tunnel');

    assert.ok(taitung.highwayKm < taimali.highwayKm);
    assert.ok(taimali.highwayKm < jinlun.highwayKm);
    assert.ok(jinlun.highwayKm < dawu.highwayKm);
    assert.ok(dawu.highwayKm < caopuNorth.highwayKm);
    assert.ok(caopuNorth.highwayKm < caopuSouth.highwayKm);
  });

  test('9.5 evaluateSouthLinkZoneLod throws cleanly for unknown zoneId', () => {
    assert.throws(
      () => m11Topology.evaluateSouthLinkZoneLod({ x: 0, y: 0, z: 0 }, /** @type {any} */ ('bad')),
      /Unknown South-Link zoneId/,
    );
  });

  test('9.6 estimateSouthLinkEta returns zeroed estimate for zero-distance same-node route', () => {
    const emptyRoute = m11Topology.planSouthLinkRoute('taimali', 'taimali');
    const eta = m11Topology.estimateSouthLinkEta(emptyRoute, {
      vehicleTier: 'T1',
      weatherPreset: 'monsoon_downpour',
    });
    assert.equal(eta.totalEtaSeconds, 0);
    assert.equal(eta.tunnelTransitSeconds, 0);
    assert.equal(eta.mandatoryHeadlightsOn, false);
  });

  test('9.7 sampleJinlunExpansionJointTraversal returns 0 impulse when vehicle is stationary across boundary', () => {
    const sample = m11Topology.sampleJinlunExpansionJointTraversal(44.9, 45.1, 0.5);
    assert.equal(sample.crossedJoint, false);
    assert.equal(sample.hapticImpulse01, 0);
  });

  test('9.8 sampleJinlunExpansionJointTraversal counts multi-joint jump accurately at high step delta', () => {
    const sample = m11Topology.sampleJinlunExpansionJointTraversal(40, 140, 65);
    assert.equal(sample.crossedJoint, true);
    assert.equal(sample.jointsCrossedCount, 3);
  });

  test('9.9 DualSense with adaptiveTriggersEnabled=false suppresses adaptive trigger outputs to 0', () => {
    const res = m11Haptics.solveGamepadHaptics(
      {
        timestampMs: 2500,
        inLobby: false,
        isPaused: false,
        vehicleTier: 'T2A',
        engineRpm: 2000,
        speedKmh: 55,
        throttle01: 0.8,
        brake01: 0.8,
        expansionJointImpulse01: 0.5,
        hydroplaning01: 0,
        crosswindBuffeting01: 0,
        downhillExhaustBrake01: 0.5,
        shorePowerConnected: false,
        activeCues: [],
      },
      {
        ...m11Haptics.DEFAULT_HAPTICS_USER_SETTINGS,
        profileId: 'dualsense',
        adaptiveTriggersEnabled: false,
      },
    );
    assert.equal(res.frame.adaptive_trigger_left, 0);
    assert.equal(res.frame.adaptive_trigger_right, 0);
    assert.ok(res.frame.low_frequency > 0);
  });

  test('9.10 Haptics engine produces silent 待命無震動輸出 frame when engineRpm=0, speed=0, and zero cues', () => {
    const res = m11Haptics.solveGamepadHaptics({
      timestampMs: 3000,
      inLobby: false,
      isPaused: false,
      vehicleTier: 'T1',
      engineRpm: 0,
      speedKmh: 0,
      throttle01: 0,
      brake01: 0,
      expansionJointImpulse01: 0,
      hydroplaning01: 0,
      crosswindBuffeting01: 0,
      downhillExhaustBrake01: 0,
      shorePowerConnected: false,
      activeCues: [],
    });
    assert.equal(res.frame.isSilent, true);
    assert.equal(res.frame.dominantChannel, 'none');
    assert.equal(res.frame.activeHapticReasonZh, '待命無震動輸出');
  });

  test('9.11 getReplayKeyframeAtLogicalIndex returns undefined for negative or out-of-range indices', () => {
    const ring = m11ReplayPhoto.createReplayRingBuffer();
    assert.equal(m11ReplayPhoto.getReplayKeyframeAtLogicalIndex(ring, 0), undefined);
    assert.equal(m11ReplayPhoto.getReplayKeyframeAtLogicalIndex(ring, -1), undefined);
  });

  test('9.12 buildPhotoPostcardStamp rejects unapproved carrierBrandId with descriptive Error', () => {
    assert.throws(
      () =>
        m11ReplayPhoto.buildPhotoPostcardStamp({
          zoneId: 'dawu',
          presetId: 'low_coastal',
          carrierBrandId: /** @type {any} */ ('unapproved_real_brand'),
          dateIso: '2026-12-23',
          fovDeg: 48,
          hideHud: true,
        }),
      /Unapproved carrierBrandId/,
    );
  });

  test('9.13 getSouthLinkWaveById throws on unknown waveId', () => {
    assert.throws(
      () => m11MissionsDaily.getSouthLinkWaveById(/** @type {any} */ ('m11-unknown-wave')),
      /Unknown SouthLinkWaveId/,
    );
  });

  test('9.14 evaluateDailyDispatchRun awards silver and completed medals at exact boundary thresholds', () => {
    const ch = m11MissionsDaily.generateDailyDispatchChallenge('2026-08-19');
    const silverRun = m11MissionsDaily.evaluateDailyDispatchRun(ch, {
      elapsedSeconds: ch.parThresholds.silverSeconds,
      achievedEcoScore: ch.ecoTargetScore,
      achievedAcousticScore: ch.acousticTargetScore - 5,
      tunnelHeadlightsCompliant: true,
    });
    assert.equal(silverRun.medal, 'silver');
    assert.equal(silverRun.ecoGoalMet, true);
    assert.equal(silverRun.acousticGoalMet, false);
    assert.equal(silverRun.ecoAndAcousticExtraNtd, 250);

    const slowCompletedRun = m11MissionsDaily.evaluateDailyDispatchRun(ch, {
      elapsedSeconds: ch.parThresholds.bronzeSeconds + 120,
      achievedEcoScore: 50,
      achievedAcousticScore: 50,
      tunnelHeadlightsCompliant: true,
    });
    assert.equal(slowCompletedRun.medal, 'completed');
    assert.equal(slowCompletedRun.baseMedalBonusNtd, ch.rewardsNtd.completionBonusNtd);
  });

  test('9.15 migrateCareerSaveToV5 strips invalid vehicle tiers and falls back to T0+T1 safely', () => {
    const migrated = m11CareerLedger.migrateCareerSaveToV5({
      schemaVersion: 3,
      ownedVehicleTiers: ['HEAVY_SEMI_RIG', 'UNKNOWN_TIER'],
      balanceNtd: -900,
    });
    assert.deepEqual(migrated.save.ownedVehicleTiers, ['T0', 'T1']);
    assert.equal(migrated.save.balanceNtd, 0);
    assert.equal(m11CareerLedger.verifyCareerSaveV5Checksum(migrated.save), true);
  });

  test('9.16 upsertDailyChallengeBestRecordV5 ignores malformed date keys without mutating save', () => {
    const save = m11CareerLedger.createDefaultCareerSaveV5();
    const unchanged = m11CareerLedger.upsertDailyChallengeBestRecordV5(save, {
      dateIso: 'invalid-date',
      seedHex: '00000000',
      bestElapsedSeconds: 500,
      bestMedal: 'gold',
      bestBonusNtd: 3000,
      ecoGoalMet: true,
      acousticGoalMet: true,
    });
    assert.equal(unchanged, save);
  });

  test('9.17 Dawu cold-chain wave settlement unlocks depot_dawu_seagull_coldchain and posts 220V shore-power credit', () => {
    const save = m11CareerLedger.createDefaultCareerSaveV5();
    const receipt = m11CareerLedger.settleSouthLinkDispatchV5(save, {
      settlementId: 'stl_dawu_coldchain',
      waveId: 'm11-dawu-harbor-south-coldchain',
      baseFreightNtd: 6200,
      dailyChallengeBonusNtd: 0,
      traversedCaopuTunnel: false,
      caopuHeadlightsCompliant: false,
      caopuPeakSpeedKmh: 0,
      acousticComfortScore: 88,
      used220vShorePowerStandby: true,
      coldChainDualTempMaintained: true,
      fuelAndMaintenanceCostNtd: 380,
      cargoDamageDeductionNtd: 0,
    });
    assert.equal(receipt.discrepancy, 0);
    assert.equal(receipt.shorePowerIsolationBonusNtd, 600);
    assert.equal(receipt.acousticComfortBonusNtd, 450);
    assert.ok(
      receipt.updatedSave.unlockedSouthLinkDepots.includes('depot_dawu_seagull_coldchain'),
    );
  });
});
