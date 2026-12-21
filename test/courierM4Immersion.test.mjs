import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  M4_PACKAGE_VERSION,
  FLEET_VEHICLE_TIERS,
  HEAVY_COE_RIG_ALLOWED,
  HEAVY_COE_RIG_COUNT,
  SAFE_PARODY_BRAND_IDS,
  EAST_TAIWAN_DEPOT_IDS,
  CAB_STEERING_RATIO,
  SCOOTER_STEERING_RATIO,
  WIPER_MAX_SWEEP_RAD,
  computeCockpitPose,
  createInitialWiperState,
  stepWiperAndWetness,
  shouldCullExteriorCargoIn1p,
  cycleWiperSpeedMode,
  buildCockpitTelemetryState,
  LEFT_STICK_DEADZONE,
  detectGamepadProfile,
  getGamepadGlyphMap,
  mapStandardGamepad,
  FOG_EXP2_MIN,
  FOG_EXP2_MAX,
  advanceShiftClock,
  sampleDiurnalAtmosphere,
  LANDMARK_DEFAULT_CULL_RADIUS_M,
  EAST_TAIWAN_M4_LANDMARKS,
  evaluateLandmarkProximity,
  NPC_FACING_TURN_RADIUS_M,
  stepNpcMicroInteractions,
} from '../src/courier/m4/index.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_M4_DIR = path.resolve(__dirname, '../src/courier/m4');

function makeButtons(overrides = {}) {
  const buttons = Array.from({ length: 16 }, () => 0);
  for (const [idxStr, val] of Object.entries(overrides)) {
    buttons[Number(idxStr)] = val;
  }
  return buttons;
}

describe('1. Package Invariants, M2/M3 Literal Alignment & Isolation', () => {
  it('1.1 exports M4_PACKAGE_VERSION 4.0.0 and complete public surface', () => {
    assert.equal(M4_PACKAGE_VERSION, '4.0.0');
    assert.equal(typeof computeCockpitPose, 'function');
    assert.equal(typeof stepWiperAndWetness, 'function');
    assert.equal(typeof mapStandardGamepad, 'function');
    assert.equal(typeof sampleDiurnalAtmosphere, 'function');
    assert.equal(typeof evaluateLandmarkProximity, 'function');
    assert.equal(typeof stepNpcMicroInteractions, 'function');
  });

  it('1.2 preserves exact 4-tier light fleet literals and forbids heavy COE rigs', () => {
    assert.deepEqual(FLEET_VEHICLE_TIERS, [
      'TIER_0_SCOOTER_125',
      'TIER_1_COMPACT_VAN',
      'TIER_2A_BOX_3T5',
      'TIER_2B_REEFER_DUAL',
    ]);
    assert.equal(HEAVY_COE_RIG_ALLOWED, false);
    assert.equal(HEAVY_COE_RIG_COUNT, 0);
  });

  it('1.3 preserves exact 12 SafeParodyBrandId literals from M2/M3', () => {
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
  });

  it('1.4 preserves exact 7 EastTaiwanDepotId literals from M3', () => {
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

  it('1.5 contains zero real corporate trademarks across exported labels and source files', () => {
    const forbiddenRealBrandsPattern = new RegExp(
      [
        '\\u9ed1\\u8c93',
        '\\u5b85\\u914d\\u901a',
        '\\u65b0\\u7af9\\u7269\\u6d41',
        '\\u5609\\u91cc\\u5927\\u69ae',
        '\\u8766\\u76ae',
        '\\u9177\\u6f8e',
        '\\u4e2d\\u83ef\\u90f5\\u653f',
        '\\u7d71\\u4e00\\u8d85\\u5546',
        '\\u5168\\u5bb6\\u4fbf\\u5229',
        '\\u840a\\u723e\\u5bcc',
        '\\u91d1\\u57ce\\u6b66\\u6a39',
        '\\b7-eleven\\b',
        '\\bfamilymart\\b',
        '\\bshopee\\b',
        '\\bcoupang\\b',
        '\\bpchome\\b',
        '\\byamato\\b',
        '\\btoyota\\b',
        '\\btown\\s*ace\\b',
        '\\bfuso\\b',
        '\\bhino\\b',
        '\\bisuzu\\b',
      ].join('|'),
      'i',
    );

    for (const brand of SAFE_PARODY_BRAND_IDS) {
      assert.equal(forbiddenRealBrandsPattern.test(brand), false, `Forbidden brand in ${brand}`);
    }
    for (const landmark of EAST_TAIWAN_M4_LANDMARKS) {
      assert.equal(forbiddenRealBrandsPattern.test(landmark.labelZhTw), false);
      assert.equal(forbiddenRealBrandsPattern.test(landmark.subtitleEn), false);
    }

    const sourceFiles = fs.readdirSync(SRC_M4_DIR).filter((f) => f.endsWith('.ts'));
    assert.equal(sourceFiles.length, 7);
    for (const file of sourceFiles) {
      const text = fs.readFileSync(path.join(SRC_M4_DIR, file), 'utf8');
      assert.equal(forbiddenRealBrandsPattern.test(text), false, `Trademark leak in ${file}`);
    }
  });

  it('1.6 enforces pure-TS module isolation, erasable syntax, and zero non-deterministic calls', () => {
    const sourceFiles = fs.readdirSync(SRC_M4_DIR).filter((f) => f.endsWith('.ts'));
    const bannedCodeTokens = [
      /\bimport\b[^;]*from\s+['"](?!\.\/[a-zA-Z0-9_]+\.ts['"])/,
      /\bDate\s*\.\s*now\b/,
      /\bMath\s*\.\s*random\b/,
      /\benum\s+[A-Za-z0-9_]+/,
      /\bnamespace\s+[A-Za-z0-9_]+/,
      /\bwindow\b/,
      /\bdocument\b/,
      /\bnavigator\b/,
    ];
    for (const file of sourceFiles) {
      const text = fs.readFileSync(path.join(SRC_M4_DIR, file), 'utf8');
      for (const regex of bannedCodeTokens) {
        assert.equal(regex.test(text), false, `Rule violation ${regex} in ${file}`);
      }
    }
  });
});

describe('2. cockpitRigModel — LHD Cab, Steering Ratios, Wipers & Cargo Culling', () => {
  it('2.1 places LHD driver eye on left side (x < 0) for van, box, and reefer tiers', () => {
    for (const tier of ['TIER_1_COMPACT_VAN', 'TIER_2A_BOX_3T5', 'TIER_2B_REEFER_DUAL']) {
      const pose = computeCockpitPose(tier, 0, 40, 0);
      assert.equal(pose.isLeftHandDriveCab, true);
      assert.ok(pose.baseEyeOffsetLocal.x < 0, `${tier} baseEye.x should be < 0`);
      assert.ok(pose.eyeOffsetLocal.x < 0, `${tier} eyeOffsetLocal.x should be < 0`);
      assert.equal(pose.withinCabBounds, true);
    }
  });

  it('2.2 places scooter rider eye strictly centered on handlebar axis (x === 0)', () => {
    const pose = computeCockpitPose('TIER_0_SCOOTER_125', 0.25, 45, 0.3);
    assert.equal(pose.isLeftHandDriveCab, false);
    assert.equal(pose.baseEyeOffsetLocal.x, 0);
    assert.equal(pose.eyeOffsetLocal.x, 0);
    assert.equal(pose.withinCabBounds, true);
  });

  it('2.3 applies exact 14.5:1 steering wheel ratio and clamps at +-420 deg for cab tiers', () => {
    assert.equal(CAB_STEERING_RATIO, 14.5);
    const smallSteerRad = 0.1;
    const poseLinear = computeCockpitPose('TIER_1_COMPACT_VAN', smallSteerRad, 20, 0);
    assert.ok(Math.abs(poseLinear.wheelVisualAngleRad - smallSteerRad * 14.5) < 1e-9);

    const maxPos = computeCockpitPose('TIER_2A_BOX_3T5', 1.2, 10, 0);
    const maxNeg = computeCockpitPose('TIER_2B_REEFER_DUAL', -1.2, 10, 0);
    assert.ok(Math.abs(maxPos.wheelVisualAngleDeg - 420) < 1e-6);
    assert.ok(Math.abs(maxNeg.wheelVisualAngleDeg - -420) < 1e-6);
  });

  it('2.4 applies exact 1:1 handlebar ratio and clamps at +-32 deg for 125cc scooter', () => {
    assert.equal(SCOOTER_STEERING_RATIO, 1.0);
    const smallSteerRad = 0.2;
    const poseLinear = computeCockpitPose('TIER_0_SCOOTER_125', smallSteerRad, 25, 0);
    assert.ok(Math.abs(poseLinear.wheelVisualAngleRad - smallSteerRad) < 1e-9);

    const clampedPos = computeCockpitPose('TIER_0_SCOOTER_125', 1.0, 15, 0);
    const clampedNeg = computeCockpitPose('TIER_0_SCOOTER_125', -1.0, 15, 0);
    assert.ok(Math.abs(clampedPos.wheelVisualAngleDeg - 32) < 1e-6);
    assert.ok(Math.abs(clampedNeg.wheelVisualAngleDeg - -32) < 1e-6);
  });

  it('2.5 clamps extreme suspension jolts inside cab headroom bounds without clipping', () => {
    for (const tier of FLEET_VEHICLE_TIERS) {
      const hardBump = computeCockpitPose(tier, 0.3, 85, 500);
      const hardDrop = computeCockpitPose(tier, -0.3, 85, -500);
      assert.equal(hardBump.withinCabBounds, true);
      assert.equal(hardDrop.withinCabBounds, true);
      assert.ok(Math.abs(hardBump.headBobOffsetY) <= hardBump.maxVerticalTravelM + 1e-9);
      assert.ok(Math.abs(hardDrop.headBobOffsetY) <= hardDrop.maxVerticalTravelM + 1e-9);
      assert.ok(hardBump.headBobOffsetY > 0);
      assert.ok(hardDrop.headBobOffsetY < 0);
    }
  });

  it('2.6 sanitizes non-finite cockpit inputs safely without producing NaN or -0', () => {
    const nanPose = computeCockpitPose('TIER_1_COMPACT_VAN', Number.NaN, Number.NaN, Number.NaN);
    assert.equal(nanPose.wheelVisualAngleRad, 0);
    assert.equal(Object.is(nanPose.wheelVisualAngleRad, -0), false);
    assert.equal(nanPose.withinCabBounds, true);
  });

  it('2.7 cycles wiper speed mode deterministically off -> intermittent -> low -> high -> off', () => {
    let mode = 'off';
    mode = cycleWiperSpeedMode(mode);
    assert.equal(mode, 'intermittent');
    mode = cycleWiperSpeedMode(mode);
    assert.equal(mode, 'low');
    mode = cycleWiperSpeedMode(mode);
    assert.equal(mode, 'high');
    mode = cycleWiperSpeedMode(mode);
    assert.equal(mode, 'off');
  });

  it('2.8 sweeps wipers across 0..1.92 rad in low/high modes with high exceeding low speed', () => {
    assert.equal(WIPER_MAX_SWEEP_RAD, 1.92);
    let lowState = createInitialWiperState();
    let highState = createInitialWiperState();

    const firstLow = stepWiperAndWetness(lowState, 'low', 0.5, 0.1);
    const firstHigh = stepWiperAndWetness(highState, 'high', 0.5, 0.1);
    assert.ok(firstHigh.bladeAngleRad > firstLow.bladeAngleRad);
    assert.ok(firstHigh.sweepDeltaRad > firstLow.sweepDeltaRad);

    let maxLowAngle = 0;
    let maxHighAngle = 0;
    for (let i = 0; i < 40; i += 1) {
      lowState = stepWiperAndWetness(lowState, 'low', 0.6, 0.04);
      highState = stepWiperAndWetness(highState, 'high', 0.6, 0.04);
      maxLowAngle = Math.max(maxLowAngle, lowState.bladeAngleRad);
      maxHighAngle = Math.max(maxHighAngle, highState.bladeAngleRad);
      assert.ok(lowState.bladeAngleRad >= 0 && lowState.bladeAngleRad <= 1.92 + 1e-9);
      assert.ok(highState.bladeAngleRad >= 0 && highState.bladeAngleRad <= 1.92 + 1e-9);
    }
    assert.ok(maxLowAngle > 1.85);
    assert.ok(maxHighAngle > 1.85);
  });

  it('2.9 pauses between sweeps in intermittent mode and parks smoothly at 0 in off mode', () => {
    let state = createInitialWiperState();
    let peakIntermittent = 0;
    let observedDwellPause = false;

    for (let i = 0; i < 45; i += 1) {
      state = stepWiperAndWetness(state, 'intermittent', 0.4, 0.05);
      peakIntermittent = Math.max(peakIntermittent, state.bladeAngleRad);
      if (state.dwellRemainingSec > 0 && state.bladeAngleRad === 0) {
        observedDwellPause = true;
      }
    }
    assert.ok(peakIntermittent > 1.8);
    assert.equal(observedDwellPause, true);

    let midSweep = stepWiperAndWetness(createInitialWiperState(), 'low', 0.5, 0.35);
    assert.ok(midSweep.bladeAngleRad > 0.8);
    for (let i = 0; i < 20; i += 1) {
      midSweep = stepWiperAndWetness(midSweep, 'off', 0, 0.08);
    }
    assert.equal(midSweep.bladeAngleRad, 0);
    assert.equal(midSweep.cyclePhase01, 0);
  });

  it('2.10 tracks windshield wetness accumulation, wiper cleared-arc rise, and rain decay', () => {
    let state = createInitialWiperState();
    for (let i = 0; i < 15; i += 1) {
      state = stepWiperAndWetness(state, 'off', 0.9, 0.1);
    }
    const soakedWetness = state.windshieldWetness01;
    assert.ok(soakedWetness > 0.45);
    assert.equal(state.clearedArcFactor01, 0);

    for (let i = 0; i < 8; i += 1) {
      state = stepWiperAndWetness(state, 'high', 0.3, 0.05);
    }
    const wipedClearedArc = state.clearedArcFactor01;
    assert.ok(wipedClearedArc > 0.35);
    assert.ok(state.windshieldWetness01 < soakedWetness);

    for (let i = 0; i < 25; i += 1) {
      state = stepWiperAndWetness(state, 'off', 1.0, 0.1);
    }
    assert.ok(state.clearedArcFactor01 < wipedClearedArc);
    assert.ok(state.windshieldWetness01 > 0.6);
  });

  it('2.11 culls exterior cargo strictly in cockpit_1p for enclosed cabs and builds telemetry', () => {
    assert.equal(shouldCullExteriorCargoIn1p('cockpit_1p', 'TIER_0_SCOOTER_125'), false);
    assert.equal(shouldCullExteriorCargoIn1p('cockpit_1p', 'TIER_1_COMPACT_VAN'), true);
    assert.equal(shouldCullExteriorCargoIn1p('cockpit_1p', 'TIER_2A_BOX_3T5'), true);
    assert.equal(shouldCullExteriorCargoIn1p('cockpit_1p', 'TIER_2B_REEFER_DUAL'), true);

    for (const tier of FLEET_VEHICLE_TIERS) {
      assert.equal(shouldCullExteriorCargoIn1p('chase_3p', tier), false);
    }

    const dryTelemetry = buildCockpitTelemetryState({
      tierId: 'TIER_1_COMPACT_VAN',
      perspective: 'cockpit_1p',
      pose: computeCockpitPose('TIER_1_COMPACT_VAN', 0, 38, 0),
      wiper: createInitialWiperState(),
      speedKmh: 38.2,
      headlightsOn: false,
      blinkerLeftOn: true,
      blinkerRightOn: false,
      tailLiftLocked: false,
    });
    assert.equal(dryTelemetry.reeferSetpointCelsius, null);

    const reeferTelemetry = buildCockpitTelemetryState({
      tierId: 'TIER_2B_REEFER_DUAL',
      perspective: 'cockpit_1p',
      pose: computeCockpitPose('TIER_2B_REEFER_DUAL', 0, 52, 0),
      wiper: createInitialWiperState(),
      speedKmh: 52.4,
      headlightsOn: true,
      blinkerLeftOn: false,
      blinkerRightOn: true,
      tailLiftLocked: false,
    });
    assert.equal(reeferTelemetry.cullExteriorCargo, true);
    assert.equal(reeferTelemetry.reeferSetpointCelsius, -18);
    assert.equal(reeferTelemetry.speedDisplayKmh, 52);
  });
});

describe('3. gamepadInputMapper — Profiles, Glyphs, Deadzone, Attenuation & Edge Toggles', () => {
  it('3.1 detects DualSense, DualShock 4, Xbox/XInput, and generic controller IDs', () => {
    assert.equal(
      detectGamepadProfile('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)'),
      'dualsense',
    );
    assert.equal(
      detectGamepadProfile('Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)'),
      'dualshock4',
    );
    assert.equal(detectGamepadProfile('DualShock 4 USB Receiver'), 'dualshock4');
    assert.equal(
      detectGamepadProfile('Xbox Wireless Controller (XInput STANDARD GAMEPAD Vendor: 045e)'),
      'xbox_standard',
    );
    assert.equal(detectGamepadProfile('8BitDo Ultimate Bluetooth Adapter'), 'generic');
    assert.equal(detectGamepadProfile('   '), 'generic');
  });

  it('3.2 returns exact PlayStation vs Xbox/generic button glyph sets', () => {
    const ps5 = getGamepadGlyphMap('dualsense');
    const ps4 = getGamepadGlyphMap('dualshock4');
    const xbox = getGamepadGlyphMap('xbox_standard');
    const gen = getGamepadGlyphMap('generic');

    for (const ps of [ps5, ps4]) {
      assert.equal(ps.confirm, '✕');
      assert.equal(ps.cancel, '○');
      assert.equal(ps.doorsLift, '□');
      assert.equal(ps.enterExit, '△');
      assert.equal(ps.brake, 'L2');
      assert.equal(ps.throttle, 'R2');
      assert.equal(ps.blinkerLeft, 'L1');
      assert.equal(ps.blinkerRight, 'R1');
      assert.equal(ps.toggleCamera, 'R3');
      assert.equal(ps.headlights, 'D↑');
      assert.equal(ps.wipers, 'D→');
    }

    for (const xb of [xbox, gen]) {
      assert.equal(xb.confirm, 'A');
      assert.equal(xb.cancel, 'B');
      assert.equal(xb.doorsLift, 'X');
      assert.equal(xb.enterExit, 'Y');
      assert.equal(xb.brake, 'LT');
      assert.equal(xb.throttle, 'RT');
      assert.equal(xb.blinkerLeft, 'LB');
      assert.equal(xb.blinkerRight, 'RB');
      assert.equal(xb.toggleCamera, 'R3');
      assert.equal(xb.headlights, 'D↑');
      assert.equal(xb.wipers, 'D→');
    }
  });

  it('3.3 enforces exact 0.08 Left Stick X deadzone without Y-axis drift leak', () => {
    assert.equal(LEFT_STICK_DEADZONE, 0.08);
    const emptyBtns = makeButtons();

    const insidePos = mapStandardGamepad([0.079, 0], emptyBtns, 0, false, emptyBtns, 'xbox_standard');
    const boundaryPos = mapStandardGamepad([0.08, 0], emptyBtns, 0, false, emptyBtns, 'xbox_standard');
    const boundaryNeg = mapStandardGamepad([-0.08, 0], emptyBtns, 0, false, emptyBtns, 'xbox_standard');
    const yDrift = mapStandardGamepad([0.05, 0.75], emptyBtns, 0, false, emptyBtns, 'xbox_standard');
    const outsidePos = mapStandardGamepad([0.09, 0], emptyBtns, 0, false, emptyBtns, 'xbox_standard');

    assert.equal(insidePos.steering, 0);
    assert.equal(boundaryPos.steering, 0);
    assert.equal(boundaryNeg.steering, 0);
    assert.equal(yDrift.steering, 0);
    assert.ok(outsidePos.steering > 0);
  });

  it('3.4 applies 1.65 exponent steering curve and smooth speed attenuation (0 km/h > 70 km/h >= 90 km/h)', () => {
    const emptyBtns = makeButtons();
    const midStickAt0 = mapStandardGamepad([0.54, 0], emptyBtns, 0, false, emptyBtns, 'dualsense');
    assert.ok(Math.abs(midStickAt0.deadzonedSteerAxis - 0.5) < 1e-9);
    assert.ok(Math.abs(midStickAt0.steering - Math.pow(0.5, 1.65)) < 1e-6);

    const fullAt0 = mapStandardGamepad([1.0, 0], emptyBtns, 0, false, emptyBtns, 'dualsense');
    const fullAt45 = mapStandardGamepad([1.0, 0], emptyBtns, 45, false, emptyBtns, 'dualsense');
    const fullAt70 = mapStandardGamepad([1.0, 0], emptyBtns, 70, false, emptyBtns, 'dualsense');
    const fullAt90 = mapStandardGamepad([1.0, 0], emptyBtns, 90, false, emptyBtns, 'dualsense');

    assert.equal(fullAt0.steering, 1.0);
    assert.ok(fullAt0.steering > fullAt45.steering);
    assert.ok(fullAt45.steering > fullAt70.steering);
    assert.ok(fullAt70.steering > fullAt90.steering);
    assert.ok(Math.abs(fullAt90.steering - 0.42) < 1e-6);
  });

  it('3.5 preserves antisymmetric left/right steering magnitudes across negative deflections', () => {
    const emptyBtns = makeButtons();
    const left = mapStandardGamepad([-0.72, 0], emptyBtns, 55, false, emptyBtns, 'xbox_standard');
    const right = mapStandardGamepad([0.72, 0], emptyBtns, 55, false, emptyBtns, 'xbox_standard');
    assert.ok(left.steering < 0);
    assert.ok(right.steering > 0);
    assert.ok(Math.abs(left.steering + right.steering) < 1e-12);
  });

  it('3.6 maps progressive RT throttle and LT brake across analog values and button objects', () => {
    const prev = makeButtons();
    const numericFrame = mapStandardGamepad([0, 0], makeButtons({ 6: 0.35, 7: 0.82 }), 30, false, prev, 'xbox_standard');
    assert.ok(Math.abs(numericFrame.brake - 0.35) < 1e-9);
    assert.ok(Math.abs(numericFrame.throttle - 0.82) < 1e-9);

    const objButtons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
    objButtons[6] = { pressed: true, value: 0.64 };
    objButtons[7] = { pressed: true, value: 0.91 };
    const objectFrame = mapStandardGamepad([0, 0], objButtons, 30, false, prev, 'dualsense');
    assert.ok(Math.abs(objectFrame.brake - 0.64) < 1e-9);
    assert.ok(Math.abs(objectFrame.throttle - 0.91) < 1e-9);
  });

  it('3.7 forces throttle === 0 when vehicleLockedByTailLift is true while keeping brake active', () => {
    const prev = makeButtons();
    const lockedFrame = mapStandardGamepad(
      [0, 0],
      makeButtons({ 6: 0.5, 7: 1.0 }),
      0,
      true,
      prev,
      'xbox_standard',
    );
    assert.equal(lockedFrame.vehicleLockedByTailLift, true);
    assert.equal(lockedFrame.throttle, 0);
    assert.equal(lockedFrame.brake, 0.5);
  });

  it('3.8 edge-detects driving toggles (LB, RB, R3, D-Up, D-Right) and suppresses held repeats', () => {
    const idle = makeButtons();
    const pressedDriving = makeButtons({ 4: 1, 5: 1, 11: 1, 12: 1, 15: 1 });

    const frame1 = mapStandardGamepad([0, 0], pressedDriving, 40, false, idle, 'xbox_standard');
    assert.equal(frame1.blinkerLeftToggleRequested, true);
    assert.equal(frame1.blinkerRightToggleRequested, true);
    assert.equal(frame1.activePerspectiveToggleRequested, true);
    assert.equal(frame1.headlightsToggleRequested, true);
    assert.equal(frame1.wiperCycleRequested, true);

    const frame2 = mapStandardGamepad(
      [0, 0],
      pressedDriving,
      40,
      false,
      frame1.pressedButtonsSnapshot,
      'xbox_standard',
    );
    assert.equal(frame2.blinkerLeftToggleRequested, false);
    assert.equal(frame2.blinkerRightToggleRequested, false);
    assert.equal(frame2.activePerspectiveToggleRequested, false);
    assert.equal(frame2.headlightsToggleRequested, false);
    assert.equal(frame2.wiperCycleRequested, false);
  });

  it('3.9 edge-detects courier action buttons (A/confirm, B/cancel, X/doors-lift, Y/enter-exit)', () => {
    const idle = makeButtons();
    const pressedActions = makeButtons({ 0: 1, 1: 1, 2: 1, 3: 1 });

    const rising = mapStandardGamepad([0, 0], pressedActions, 0, false, idle, 'dualsense');
    assert.equal(rising.scanConfirmPressed, true);
    assert.equal(rising.cancelPressed, true);
    assert.equal(rising.doorsTailLiftToggleRequested, true);
    assert.equal(rising.enterExitCabRequested, true);

    const held = mapStandardGamepad(
      [0, 0],
      pressedActions,
      0,
      false,
      rising.pressedButtonsSnapshot,
      'dualsense',
    );
    assert.equal(held.scanConfirmPressed, false);
    assert.equal(held.cancelPressed, false);
    assert.equal(held.doorsTailLiftToggleRequested, false);
    assert.equal(held.enterExitCabRequested, false);
  });

  it('3.10 emits deterministic rumble pulse descriptors for bridge joints, tail-lift latch, and scan', () => {
    const btns = makeButtons();
    const silent = mapStandardGamepad([0, 0], btns, 50, false, btns, 'dualsense');
    assert.equal(silent.rumbleEvents.length, 0);

    const allPulses = mapStandardGamepad([0, 0], btns, 50, false, btns, 'dualsense', {
      onBridgeJoint: true,
      tailLiftJustLatched: true,
      parcelJustScanned: true,
    });
    assert.equal(allPulses.rumbleEvents.length, 3);
    assert.deepEqual(
      allPulses.rumbleEvents.map((e) => e.reason),
      ['bridge_joint', 'tail_lift_latch', 'parcel_scan'],
    );
    for (const ev of allPulses.rumbleEvents) {
      assert.ok(ev.strongMagnitude >= 0 && ev.strongMagnitude <= 1);
      assert.ok(ev.weakMagnitude >= 0 && ev.weakMagnitude <= 1);
      assert.ok(ev.durationMs > 0);
    }
  });
});

describe('4. diurnalWeatherModel — Shift Clock, Diurnal Phases, Emissives, Fog & Rain', () => {
  it('4.1 advances shift clock deterministically and wraps cleanly into [0, 1440)', () => {
    assert.equal(advanceShiftClock(1435, 10), 5);
    assert.equal(advanceShiftClock(1439, 1, 60), 0);
    assert.equal(advanceShiftClock(600, 120, 30), 660);
    assert.equal(advanceShiftClock(5, -10, 60), 1435);
  });

  it('4.2 visits all 5 DiurnalPhase values across a 24-hour shift cycle', () => {
    const dawn = sampleDiurnalAtmosphere(340, 'clear', false);
    const morning = sampleDiurnalAtmosphere(600, 'clear', false);
    const goldenHour = sampleDiurnalAtmosphere(1000, 'clear', false);
    const dusk = sampleDiurnalAtmosphere(1080, 'clear', false);
    const night = sampleDiurnalAtmosphere(1320, 'clear', false);

    assert.equal(dawn.phase, 'dawn');
    assert.equal(morning.phase, 'morning');
    assert.equal(goldenHour.phase, 'golden_hour');
    assert.equal(dusk.phase, 'dusk');
    assert.equal(night.phase, 'night');
  });

  it('4.3 smoothsteps emissiveAutoFactor across evening 17:30-18:20 (1050..1100)', () => {
    const at1050 = sampleDiurnalAtmosphere(1050, 'clear', false).emissiveAutoFactor;
    const at1065 = sampleDiurnalAtmosphere(1065, 'clear', false).emissiveAutoFactor;
    const at1075 = sampleDiurnalAtmosphere(1075, 'clear', false).emissiveAutoFactor;
    const at1090 = sampleDiurnalAtmosphere(1090, 'clear', false).emissiveAutoFactor;
    const at1100 = sampleDiurnalAtmosphere(1100, 'clear', false).emissiveAutoFactor;
    const atMidnight = sampleDiurnalAtmosphere(60, 'clear', false).emissiveAutoFactor;

    assert.equal(at1050, 0);
    assert.ok(at1065 > 0 && at1065 < 0.5);
    assert.ok(Math.abs(at1075 - 0.5) < 1e-9);
    assert.ok(at1090 > 0.5 && at1090 < 1.0);
    assert.equal(at1100, 1.0);
    assert.equal(atMidnight, 1.0);
  });

  it('4.4 smoothsteps emissiveAutoFactor across dawn 05:20-06:00 (320..360) and 0.0 midday', () => {
    const at320 = sampleDiurnalAtmosphere(320, 'clear', false).emissiveAutoFactor;
    const at330 = sampleDiurnalAtmosphere(330, 'clear', false).emissiveAutoFactor;
    const at340 = sampleDiurnalAtmosphere(340, 'clear', false).emissiveAutoFactor;
    const at350 = sampleDiurnalAtmosphere(350, 'clear', false).emissiveAutoFactor;
    const at360 = sampleDiurnalAtmosphere(360, 'clear', false).emissiveAutoFactor;
    const atMidday = sampleDiurnalAtmosphere(720, 'clear', false).emissiveAutoFactor;

    assert.equal(at320, 1.0);
    assert.ok(at330 < 1.0 && at330 > 0.5);
    assert.ok(Math.abs(at340 - 0.5) < 1e-9);
    assert.ok(at350 < 0.5 && at350 > 0);
    assert.equal(at360, 0);
    assert.equal(atMidday, 0);
  });

  it('4.5 bounds fogDensityExp2 strictly within [0.0018, 0.0075] from clear morning to monsoon night', () => {
    assert.equal(FOG_EXP2_MIN, 0.0018);
    assert.equal(FOG_EXP2_MAX, 0.0075);

    const clearMorning = sampleDiurnalAtmosphere(600, 'clear', false);
    const monsoonDusk = sampleDiurnalAtmosphere(1090, 'monsoon_rain', false);
    const monsoonNight = sampleDiurnalAtmosphere(1350, 'monsoon_rain', false);

    assert.ok(Math.abs(clearMorning.fogDensityExp2 - 0.0018) < 1e-9);
    assert.ok(Math.abs(monsoonDusk.fogDensityExp2 - 0.0075) < 1e-9);
    assert.ok(Math.abs(monsoonNight.fogDensityExp2 - 0.0075) < 1e-9);

    const weathers = ['clear', 'overcast', 'light_rain', 'monsoon_rain'];
    for (let m = 0; m < 1440; m += 45) {
      for (const w of weathers) {
        for (const tunnel of [false, true]) {
          const sample = sampleDiurnalAtmosphere(m, w, tunnel);
          assert.ok(
            sample.fogDensityExp2 >= 0.0018 - 1e-9 && sample.fogDensityExp2 <= 0.0075 + 1e-9,
            `Fog out of bounds at m=${m}, w=${w}: ${sample.fogDensityExp2}`,
          );
        }
      }
    }
  });

  it('4.6 requires headlights at night, dusk, dawn, monsoon_rain, or tunnel, and not midday clear', () => {
    assert.equal(sampleDiurnalAtmosphere(720, 'clear', false).headlightsRequired, false);
    assert.equal(sampleDiurnalAtmosphere(720, 'overcast', false).headlightsRequired, false);
    assert.equal(sampleDiurnalAtmosphere(720, 'light_rain', false).headlightsRequired, false);
    assert.equal(sampleDiurnalAtmosphere(1000, 'clear', false).headlightsRequired, false);

    assert.equal(sampleDiurnalAtmosphere(340, 'clear', false).headlightsRequired, true);
    assert.equal(sampleDiurnalAtmosphere(1080, 'clear', false).headlightsRequired, true);
    assert.equal(sampleDiurnalAtmosphere(1300, 'clear', false).headlightsRequired, true);
    assert.equal(sampleDiurnalAtmosphere(720, 'monsoon_rain', false).headlightsRequired, true);
    assert.equal(sampleDiurnalAtmosphere(720, 'clear', true).headlightsRequired, true);
  });

  it('4.7 scales rainStreakIntensity01 and tireSprayIntensity01 monotonically by weatherKind', () => {
    const clear = sampleDiurnalAtmosphere(720, 'clear', false);
    const overcast = sampleDiurnalAtmosphere(720, 'overcast', false);
    const lightRain = sampleDiurnalAtmosphere(720, 'light_rain', false);
    const monsoon = sampleDiurnalAtmosphere(720, 'monsoon_rain', false);

    assert.equal(clear.rainStreakIntensity01, 0);
    assert.equal(clear.tireSprayIntensity01, 0);
    assert.equal(overcast.rainStreakIntensity01, 0);
    assert.equal(overcast.tireSprayIntensity01, 0);

    assert.ok(lightRain.rainStreakIntensity01 > 0 && lightRain.rainStreakIntensity01 < monsoon.rainStreakIntensity01);
    assert.ok(lightRain.tireSprayIntensity01 > 0 && lightRain.tireSprayIntensity01 < monsoon.tireSprayIntensity01);
    assert.equal(monsoon.rainStreakIntensity01, 1.0);
    assert.ok(monsoon.tireSprayIntensity01 > 0.85);
  });

  it('4.8 dims hemispheric outdoor bounce inside coastal/mountain tunnels compared to open sky', () => {
    const openNoon = sampleDiurnalAtmosphere(720, 'clear', false);
    const tunnelNoon = sampleDiurnalAtmosphere(720, 'clear', true);
    assert.ok(tunnelNoon.hemisphericDiffuseIntensity < openNoon.hemisphericDiffuseIntensity * 0.5);
    assert.ok(tunnelNoon.hemisphericGroundIntensity < openNoon.hemisphericGroundIntensity * 0.5);
  });

  it('4.9 keeps sky RGB normalized [0, 1] and wraps midnight lighting seamlessly at 0 vs 1440', () => {
    const atZero = sampleDiurnalAtmosphere(0, 'clear', false);
    const atWrap = sampleDiurnalAtmosphere(1440, 'clear', false);
    const atNoon = sampleDiurnalAtmosphere(720, 'clear', false);

    assert.deepEqual(atZero, atWrap);
    assert.ok(atNoon.sunElevationDeg > 65);
    assert.ok(atZero.sunElevationDeg < -30);
    assert.ok(atNoon.hemisphericDiffuseIntensity > atZero.hemisphericDiffuseIntensity);

    for (const c of [
      atNoon.skyZenithRgb.r,
      atNoon.skyZenithRgb.g,
      atNoon.skyZenithRgb.b,
      atNoon.skyHorizonRgb.r,
      atNoon.skyHorizonRgb.g,
      atNoon.skyHorizonRgb.b,
    ]) {
      assert.ok(c >= 0 && c <= 1);
    }
  });
});

describe('5. corridorLandmarks — 3 Authentic Safe-Parody Zones, 420m Culling & Bonuses', () => {
  it('5.1 defines all 3 East-Taiwan M4 landmarks with exact labels, 420m cull radius, and depot anchors', () => {
    assert.equal(LANDMARK_DEFAULT_CULL_RADIUS_M, 420);
    assert.equal(EAST_TAIWAN_M4_LANDMARKS.length, 3);

    const byId = new Map(EAST_TAIWAN_M4_LANDMARKS.map((l) => [l.id, l]));
    const hualien = byId.get('hualien_port');
    const chishang = byId.get('chishang_paddies');
    const chenggong = byId.get('chenggong_harbor');

    assert.ok(hualien);
    assert.equal(hualien.labelZhTw, '花蓮港紅燈塔與貨櫃碼頭');
    assert.equal(hualien.nearestDepotId, 'HUALIEN_MEILUN');
    assert.equal(hualien.cullRadiusM, 420);
    assert.equal(hualien.ambientAudioCueId, 'harbor_gulls');

    assert.ok(chishang);
    assert.equal(chishang.labelZhTw, '池上稻浪與奉茶樹景觀區');
    assert.equal(chishang.nearestDepotId, 'CHISHANG_FUXING');
    assert.equal(chishang.cullRadiusM, 420);
    assert.equal(chishang.ambientAudioCueId, 'paddy_wind');

    assert.ok(chenggong);
    assert.equal(chenggong.labelZhTw, '成功漁港鏢旗魚拍賣低溫理貨場');
    assert.equal(chenggong.nearestDepotId, 'CHENGGONG_HARBOR');
    assert.equal(chenggong.cullRadiusM, 420);
    assert.equal(chenggong.ambientAudioCueId, 'fish_auction');
  });

  it('5.2 toggles zone map enabling cleanly between 420 m (inside) and 421 m (culled outside)', () => {
    const port = EAST_TAIWAN_M4_LANDMARKS[0];
    const inside420 = evaluateLandmarkProximity({
      x: port.centerXZ.x + 420,
      z: port.centerXZ.z,
    });
    assert.equal(inside420.shouldEnableZoneMap, true);
    assert.equal(inside420.activeZones.length, 1);
    assert.equal(inside420.nearestLandmarkId, 'hualien_port');
    assert.equal(inside420.distanceM, 420);
    assert.equal(inside420.ambientAudioCueId, 'harbor_gulls');

    const outside421 = evaluateLandmarkProximity({
      x: port.centerXZ.x + 421,
      z: port.centerXZ.z,
    });
    assert.equal(outside421.shouldEnableZoneMap, false);
    assert.equal(outside421.activeZones.length, 0);
    assert.equal(outside421.distanceM, 421);
    assert.equal(outside421.ambientAudioCueId, null);
  });

  it('5.3 activates each landmark ambientAudioCueId when courier enters its zone', () => {
    for (const spec of EAST_TAIWAN_M4_LANDMARKS) {
      const res = evaluateLandmarkProximity({
        x: spec.centerXZ.x + 25,
        z: spec.centerXZ.z - 25,
      });
      assert.equal(res.shouldEnableZoneMap, true);
      assert.equal(res.nearestLandmarkId, spec.id);
      assert.equal(res.ambientAudioCueId, spec.ambientAudioCueId);
    }
  });

  it('5.4 grants specialty contract bonus multipliers strictly inside matching landmark zones', () => {
    const [port, paddies, harbor] = EAST_TAIWAN_M4_LANDMARKS;

    assert.equal(
      evaluateLandmarkProximity(port.centerXZ, { harborPriority: true }).bonusMultiplier,
      1.15,
    );
    assert.equal(
      evaluateLandmarkProximity(paddies.centerXZ, { agriHeavy: true }).bonusMultiplier,
      1.12,
    );
    assert.equal(
      evaluateLandmarkProximity(harbor.centerXZ, { coldChain: true }).bonusMultiplier,
      1.25,
    );

    assert.equal(evaluateLandmarkProximity(harbor.centerXZ, { harborPriority: true }).bonusMultiplier, 1.0);
    assert.equal(evaluateLandmarkProximity(harbor.centerXZ).bonusMultiplier, 1.0);
    assert.equal(
      evaluateLandmarkProximity(
        { x: harbor.centerXZ.x, z: harbor.centerXZ.z + 425 },
        { coldChain: true },
      ).bonusMultiplier,
      1.0,
    );
  });

  it('5.5 sorts overlapping active zones nearest-first and picks closest nearestLandmarkId', () => {
    const syntheticOverlap = [
      Object.assign({}, EAST_TAIWAN_M4_LANDMARKS[0], { centerXZ: { x: 0, z: 0 } }),
      Object.assign({}, EAST_TAIWAN_M4_LANDMARKS[1], { centerXZ: { x: 200, z: 0 } }),
    ];
    const res = evaluateLandmarkProximity({ x: 160, z: 0 }, { agriHeavy: true }, syntheticOverlap);
    assert.equal(res.shouldEnableZoneMap, true);
    assert.deepEqual(res.activeZoneIds, ['chishang_paddies', 'hualien_port']);
    assert.equal(res.nearestLandmarkId, 'chishang_paddies');
    assert.equal(res.distanceM, 40);
    assert.equal(res.ambientAudioCueId, 'paddy_wind');
    assert.equal(res.bonusMultiplier, 1.12);
  });

  it('5.6 handles empty landmark catalog gracefully with null nearestLandmarkId', () => {
    const emptyRes = evaluateLandmarkProximity({ x: 0, z: 0 }, { coldChain: true }, []);
    assert.equal(emptyRes.shouldEnableZoneMap, false);
    assert.equal(emptyRes.nearestLandmarkId, null);
    assert.equal(emptyRes.ambientAudioCueId, null);
    assert.equal(emptyRes.bonusMultiplier, 1.0);
  });
});

describe('6. npcInteractionDirector — 5 Procedural States, 8.5m Yaw & CVS Sliding Door', () => {
  const sampleNpcs = [
    {
      npcId: 'npc_recipient_01',
      stopId: 'STOP_RICE_MILL',
      role: 'recipient',
      positionXZ: { x: 10, z: 20 },
      defaultYawRad: 0.4,
    },
    {
      npcId: 'npc_guard_02',
      stopId: 'STOP_CONDO_GUARD',
      role: 'guard',
      positionXZ: { x: 50, z: 50 },
      defaultYawRad: -1.1,
    },
    {
      npcId: 'npc_cvs_walker_03',
      stopId: 'STOP_MART_8_12',
      role: 'cvs_walker',
      positionXZ: { x: 100, z: 100 },
      defaultYawRad: 0,
      cvsDoorPosXZ: { x: 100, z: 100 },
    },
  ];

  it('6.1 produces all 5 deterministic bone-free NpcAnimationState values', () => {
    const idleRes = stepNpcMicroInteractions(sampleNpcs, { x: 10, z: 24 }, 'STOP_RICE_MILL', 'idle', 1.0);
    const greetRes = stepNpcMicroInteractions(sampleNpcs, { x: 10, z: 24 }, 'STOP_RICE_MILL', 'greeting', 1.0);
    const scanRes = stepNpcMicroInteractions(sampleNpcs, { x: 10, z: 24 }, 'STOP_RICE_MILL', 'scanning', 1.0);
    const bowRes = stepNpcMicroInteractions(sampleNpcs, { x: 10, z: 24 }, 'STOP_RICE_MILL', 'accepted', 1.0);

    assert.equal(idleRes[0].animationState, 'idle_breathe');
    assert.equal(greetRes[0].animationState, 'wave_greeting');
    assert.equal(scanRes[0].animationState, 'hold_clipboard');
    assert.equal(bowRes[0].animationState, 'accept_parcel_bow');
    assert.equal(idleRes[2].animationState, 'cvs_door_walk');
  });

  it('6.2 transitions guard NPC to hold_clipboard when courier approaches guardhouse within 8.5 m', () => {
    const nearGuard = stepNpcMicroInteractions(sampleNpcs, { x: 50, z: 55 }, 'STOP_OTHER', 'idle', 1.2);
    const farGuard = stepNpcMicroInteractions(sampleNpcs, { x: 50, z: 70 }, 'STOP_OTHER', 'idle', 1.2);
    assert.equal(nearGuard[1].animationState, 'hold_clipboard');
    assert.equal(farGuard[1].animationState, 'idle_breathe');
  });

  it('6.3 retains exact defaultYawRad at >= 8.5 m and rotates smoothly toward courier strictly inside 8.5 m', () => {
    assert.equal(NPC_FACING_TURN_RADIUS_M, 8.5);
    const singleNpc = [
      {
        npcId: 'npc_yaw_check',
        stopId: 'STOP_A',
        role: 'recipient',
        positionXZ: { x: 0, z: 0 },
        defaultYawRad: 0,
      },
    ];

    const outside10m = stepNpcMicroInteractions(singleNpc, { x: 10, z: 0 }, 'STOP_A', 'approaching', 0)[0];
    const boundary8m5 = stepNpcMicroInteractions(singleNpc, { x: 8.5, z: 0 }, 'STOP_A', 'approaching', 0)[0];
    const inside6m = stepNpcMicroInteractions(singleNpc, { x: 6.0, z: 0 }, 'STOP_A', 'approaching', 0)[0];
    const inside1m5 = stepNpcMicroInteractions(singleNpc, { x: 1.5, z: 0 }, 'STOP_A', 'approaching', 0)[0];

    assert.equal(outside10m.facingYawRad, 0);
    assert.equal(boundary8m5.facingYawRad, 0);
    assert.ok(inside6m.facingYawRad > 0.2 && inside6m.facingYawRad < Math.PI / 2);
    assert.ok(Math.abs(inside1m5.facingYawRad - Math.PI / 2) < 1e-6);
  });

  it('6.4 interpolates shortest-arc facing yaw cleanly across +-PI wraparound', () => {
    const rearFacingNpc = [
      {
        npcId: 'npc_wrap_yaw',
        stopId: 'STOP_WRAP',
        role: 'guard',
        positionXZ: { x: 0, z: 0 },
        defaultYawRad: 3.0,
      },
    ];
    const turned = stepNpcMicroInteractions(rearFacingNpc, { x: -0.3, z: -2.0 }, 'STOP_WRAP', 'scanning', 0)[0];
    assert.ok(Math.abs(turned.facingYawRad) > 2.8, `Expected near +-PI, got ${turned.facingYawRad}`);
  });

  it('6.5 opens CVS sliding glass door smoothly (0..1) when courier approaches store entrance', () => {
    const cvsClerk = [
      {
        npcId: 'npc_cvs_clerk',
        stopId: 'STOP_CVS',
        role: 'recipient',
        positionXZ: { x: 0, z: -2 },
        defaultYawRad: 0,
        cvsDoorPosXZ: { x: 0, z: 0 },
      },
    ];

    const farCourier = stepNpcMicroInteractions(cvsClerk, { x: 0, z: 12 }, 'STOP_CVS', 'approaching', 0)[0];
    const midCourier = stepNpcMicroInteractions(cvsClerk, { x: 0, z: 2.2 }, 'STOP_CVS', 'approaching', 0)[0];
    const thresholdCourier = stepNpcMicroInteractions(cvsClerk, { x: 0, z: 0.6 }, 'STOP_CVS', 'greeting', 0)[0];

    assert.equal(farCourier.cvsDoorAperture01, 0);
    assert.ok(midCourier.cvsDoorAperture01 > 0.1 && midCourier.cvsDoorAperture01 < 0.9);
    assert.equal(thresholdCourier.cvsDoorAperture01, 1);
  });

  it('6.6 opens and closes CVS sliding door as cvs_door_walk patron traverses entrance while courier is far', () => {
    const walkerOnly = [sampleNpcs[2]];
    const farPlayer = { x: -500, z: -500 };

    const atDoor = stepNpcMicroInteractions(walkerOnly, farPlayer, null, 'idle', 0)[0];
    assert.equal(atDoor.cvsDoorAperture01, 1);

    const pastSensor = stepNpcMicroInteractions(walkerOnly, farPlayer, null, 'idle', Math.PI / (2 * 0.65))[0];
    assert.equal(pastSensor.cvsDoorAperture01, 0);
  });

  it('6.7 generates distinct procedural arm/torso/bob poses per state and deterministic time motion', () => {
    const tA = stepNpcMicroInteractions(sampleNpcs, { x: 10, z: 22 }, 'STOP_RICE_MILL', 'greeting', 0.25);
    const tB = stepNpcMicroInteractions(sampleNpcs, { x: 10, z: 22 }, 'STOP_RICE_MILL', 'greeting', 0.85);
    const tARepeat = stepNpcMicroInteractions(sampleNpcs, { x: 10, z: 22 }, 'STOP_RICE_MILL', 'greeting', 0.25);

    assert.deepEqual(tA, tARepeat);
    assert.notEqual(tA[0].armRaiseRad, tB[0].armRaiseRad);
    assert.ok(tA[0].armRaiseRad > 1.4, 'wave_greeting should raise arm significantly');

    const bowed = stepNpcMicroInteractions(sampleNpcs, { x: 10, z: 22 }, 'STOP_RICE_MILL', 'accepted', 0.5);
    assert.ok(bowed[0].torsoPitchRad >= 0.32, 'accept_parcel_bow should pitch torso forward');
    assert.notEqual(tB[2].walkOffsetLocal.z, 0, 'cvs_door_walk should translate along patrol axis');
  });
});
