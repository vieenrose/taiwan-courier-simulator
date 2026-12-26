import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  ARTICLE_88_MASK_FORWARD_OVERHANG,
  ARTICLE_88_MASK_HEIGHT_ABOVE_SHOULDERS,
  ARTICLE_88_MASK_MASS_OVER_80KG,
  ARTICLE_88_MASK_REAR_AXLE_OVERHANG,
  ARTICLE_88_MASK_WIDTH_OVER_LIMIT,
  HEAVY_COE_RIG_COUNT,
  M16_SCOOTER_CONSTANTS,
  computeScooterCgHeightM,
  computeScooterMinTurnRadiusM,
  createArticle88ValidationResult,
  createM16Rng,
  createScooterKinematicsState,
  getScooterForkSteerDeg,
  getScooterLeanDeg,
  nextM16RngFloat,
  nextM16RngInt,
  nextM16RngRange,
  resetScooterKinematicsState,
  resolveScooterSurfaceFrictionMu,
  stepScooterKinematics,
  triggerVisorGloveWipe,
  validateScooterCargoArticle88,
  validateScooterCargoArticle88Into,
} from '../../src/courier/m16/m16ScooterKinematics';
import {
  MAX_TOPBOX_PARCEL_SLOTS,
  auditTopBoxCustodyConservation,
  canRideWithTopBoxState,
  closeAndLockTopBoxLid,
  completeCarriedTopBoxParcelHandoff,
  createScooterTopBoxState,
  loadParcelIntoTopBox,
  openTopBoxLid,
  resetScooterTopBoxState,
  stepTopBoxThermalSimulation,
  takeParcelFromTopBox,
  unlatchTopBox,
  unlockTopBoxToClosed,
} from '../../src/courier/m16/m16ScooterTopBoxManifest';

describe('M16 ScooterKinematics & TopBoxManifest — 125cc Dynamics, Article 88 & Thermal Custody', () => {
  it('enforces immutable fleet law HEAVY_COE_RIG_COUNT === 0 and 1.26 m wheelbase', () => {
    const s = createScooterKinematicsState();
    assert.equal(HEAVY_COE_RIG_COUNT, 0);
    assert.equal(s.wheelbaseM, 1.26);
    assert.equal(s.cgHeightM, 0.56);
    assert.equal(s.kickstandDown, true);
    assert.equal(s.nanCount, 0);
  });

  it('produces bit-identical deterministic sequences from xorshift32 PRNG across identical seeds', () => {
    const rngA = createM16Rng(1601);
    const rngB = createM16Rng(1601);
    const rngZero = createM16Rng(0);

    for (let i = 0; i < 32; i += 1) {
      assert.equal(nextM16RngFloat(rngA), nextM16RngFloat(rngB));
      assert.equal(nextM16RngInt(rngA, -5, 15), nextM16RngInt(rngB, -5, 15));
      const r = nextM16RngRange(rngZero, 10.0, 20.0);
      assert.ok(r >= 10.0 && r < 20.0);
    }
  });

  it('interpolates scooter CG height linearly from 0.56 m unloaded to 0.68 m at 80 kg cargo', () => {
    assert.ok(Math.abs(computeScooterCgHeightM(0.0) - 0.56) < 1e-6);
    assert.ok(Math.abs(computeScooterCgHeightM(40.0) - 0.62) < 1e-6);
    assert.ok(Math.abs(computeScooterCgHeightM(80.0) - 0.68) < 1e-6);
    assert.ok(Math.abs(computeScooterCgHeightM(120.0) - 0.68) < 1e-6);
  });

  it('achieves exact 1.85 m minimum turning radius for narrow qilou and rural alley maneuvers', () => {
    const alleyR = computeScooterMinTurnRadiusM(0.9, M16_SCOOTER_CONSTANTS.MU_DRY_ASPHALT);
    assert.ok(Math.abs(alleyR - 1.85) < 1e-6);

    const state = createScooterKinematicsState();
    for (let i = 0; i < 90; i += 1) {
      stepScooterKinematics(state, {
        dtSec: 1.0 / 60.0,
        throttle01: 0.16,
        brake01: 0.0,
        steerCommand: 1.0,
        cargoMassKg: 10.0,
        surfaceCondition: 'DRY_ASPHALT',
        rainIntensity01: 0.0,
      });
    }
    assert.ok(state.speedMps > 0.5 && state.speedMps < 3.0);
    assert.ok(Math.abs(state.instantaneousTurnRadiusM - 1.85) < 0.08);
    assert.ok(getScooterForkSteerDeg(state) > 25.0);
  });

  it('initiates out-tracking counter-steer fork impulse when steering quickly above threshold speed', () => {
    const state = createScooterKinematicsState();
    for (let i = 0; i < 240; i += 1) {
      stepScooterKinematics(state, {
        dtSec: 1.0 / 60.0,
        throttle01: 0.75,
        brake01: 0.0,
        steerCommand: 0.0,
        cargoMassKg: 20.0,
        surfaceCondition: 'DRY_ASPHALT',
        rainIntensity01: 0.0,
      });
    }
    assert.ok(state.speedMps > 11.0);

    stepScooterKinematics(state, {
      dtSec: 1.0 / 60.0,
      throttle01: 0.65,
      brake01: 0.0,
      steerCommand: 0.9,
      cargoMassKg: 20.0,
      surfaceCondition: 'DRY_ASPHALT',
      rainIntensity01: 0.0,
    });
    assert.ok(state.counterSteerImpulseRad < -0.005);
  });

  it('converges toward positive speed-dependent roll lean in a steady right turn and clamps at 34 deg', () => {
    const state = createScooterKinematicsState();
    let maxAbsLeanDeg = 0.0;
    for (let i = 0; i < 360; i += 1) {
      stepScooterKinematics(state, {
        dtSec: 1.0 / 60.0,
        throttle01: 0.88,
        brake01: 0.0,
        steerCommand: 1.0,
        cargoMassKg: 35.0,
        surfaceCondition: 'DRY_ASPHALT',
        rainIntensity01: 0.0,
      });
      const absDeg = Math.abs(getScooterLeanDeg(state));
      if (absDeg > maxAbsLeanDeg) {
        maxAbsLeanDeg = absDeg;
      }
    }
    assert.ok(getScooterLeanDeg(state) > 24.0);
    assert.ok(maxAbsLeanDeg <= M16_SCOOTER_CONSTANTS.MAX_LEAN_DEG + 1e-4);
  });

  it('Produces symmetric negative lean angle for left-hand cornering and returns upright when straightened', () => {
    const state = createScooterKinematicsState();
    for (let i = 0; i < 200; i += 1) {
      stepScooterKinematics(state, {
        dtSec: 1.0 / 60.0,
        throttle01: 0.65,
        brake01: 0.0,
        steerCommand: -0.75,
        cargoMassKg: 15.0,
        surfaceCondition: 'DRY_ASPHALT',
        rainIntensity01: 0.0,
      });
    }
    assert.ok(getScooterLeanDeg(state) < -15.0);

    for (let i = 0; i < 180; i += 1) {
      stepScooterKinematics(state, {
        dtSec: 1.0 / 60.0,
        throttle01: 0.35,
        brake01: 0.0,
        steerCommand: 0.0,
        cargoMassKg: 15.0,
        surfaceCondition: 'DRY_ASPHALT',
        rainIntensity01: 0.0,
      });
    }
    assert.ok(Math.abs(getScooterLeanDeg(state)) < 0.5);
  });

  it('orders surface friction mu strictly DRY_ASPHALT > WET_ASPHALT > WET_ROCK_DEBRIS and honors wet tire bonus', () => {
    const dryMu = resolveScooterSurfaceFrictionMu('DRY_ASPHALT', 0.0);
    const wetMu = resolveScooterSurfaceFrictionMu('WET_ASPHALT', 0.9);
    const wetUpgradedMu = resolveScooterSurfaceFrictionMu('WET_ASPHALT', 0.9, 0.06);
    const debrisMu = resolveScooterSurfaceFrictionMu('WET_ROCK_DEBRIS', 1.0);

    assert.ok(dryMu > wetMu);
    assert.ok(wetUpgradedMu > wetMu);
    assert.ok(wetMu > debrisMu);
    assert.ok(Math.abs(debrisMu - 0.34) < 1e-4);
  });

  it('elevates tire slip & triggers lowside warning under harsh wet-debris braking, then recovers smoothly', () => {
    const state = createScooterKinematicsState();
    for (let i = 0; i < 180; i += 1) {
      stepScooterKinematics(state, {
        dtSec: 1.0 / 60.0,
        throttle01: 0.7,
        brake01: 0.0,
        steerCommand: 0.0,
        cargoMassKg: 75.0,
        surfaceCondition: 'DRY_ASPHALT',
        rainIntensity01: 0.0,
      });
    }

    let sawLowsideWarn = false;
    for (let i = 0; i < 60; i += 1) {
      stepScooterKinematics(state, {
        dtSec: 1.0 / 60.0,
        throttle01: 0.0,
        brake01: 1.0,
        steerCommand: 0.95,
        cargoMassKg: 75.0,
        surfaceCondition: 'WET_ROCK_DEBRIS',
        rainIntensity01: 1.0,
      });
      if (state.lowsideWarningActive) {
        sawLowsideWarn = true;
      }
    }
    assert.equal(sawLowsideWarn, true);

    for (let i = 0; i < 90; i += 1) {
      stepScooterKinematics(state, {
        dtSec: 1.0 / 60.0,
        throttle01: 0.1,
        brake01: 0.0,
        steerCommand: 0.0,
        cargoMassKg: 75.0,
        surfaceCondition: 'WET_ASPHALT',
        rainIntensity01: 0.5,
      });
    }
    assert.equal(state.lowsideWarningActive, false);
    assert.ok(state.combinedSlipRatio < 0.15);
  });

  it('accumulates rain-visor droplets & low-speed fogging, shedding with airflow and glove wipe', () => {
    const state = createScooterKinematicsState();
    for (let i = 0; i < 180; i += 1) {
      stepScooterKinematics(state, {
        dtSec: 1.0 / 30.0,
        throttle01: 0.05,
        brake01: 0.0,
        steerCommand: 0.0,
        cargoMassKg: 10.0,
        surfaceCondition: 'WET_ASPHALT',
        rainIntensity01: 0.95,
        ambientHumidity01: 0.98,
      });
    }
    const dropletsBeforeWipe = state.visorDropletDensity01;
    const fogBeforeWipe = state.visorFogging01;
    assert.ok(dropletsBeforeWipe > 0.35);
    assert.ok(fogBeforeWipe > 0.15);

    triggerVisorGloveWipe(state);
    assert.ok(state.visorDropletDensity01 < dropletsBeforeWipe * 0.25);
    assert.ok(state.visorFogging01 < fogBeforeWipe * 0.8);
  });

  it('safely ignores zero, negative, and NaN dtSec without advancing state or incrementing nanCount', () => {
    const state = createScooterKinematicsState();
    for (const badDt of [0.0, -0.05, Number.NaN]) {
      stepScooterKinematics(state, {
        dtSec: badDt,
        throttle01: 1.0,
        brake01: 0.0,
        steerCommand: 0.5,
        cargoMassKg: 25.0,
        surfaceCondition: 'DRY_ASPHALT',
        rainIntensity01: 0.0,
      });
      assert.equal(state.substepsLastTick, 0);
      assert.equal(state.speedMps, 0.0);
      assert.equal(state.nanCount, 0);
    }
  });

  it('resets scooter kinematics cleanly back to stationary kickstand-down neutral pose', () => {
    const state = createScooterKinematicsState();
    stepScooterKinematics(state, {
      dtSec: 0.05,
      throttle01: 0.8,
      brake01: 0.0,
      steerCommand: 0.4,
      cargoMassKg: 50.0,
      surfaceCondition: 'WET_ASPHALT',
      rainIntensity01: 0.7,
    });
    assert.equal(state.kickstandDown, false);
    resetScooterKinematicsState(state);
    assert.equal(state.speedMps, 0.0);
    assert.equal(state.leanRad, 0.0);
    assert.equal(state.kickstandDown, true);
  });

  it('approves legal 125cc cargo at exact Article 88 statutory boundary limits with NT$0 fine', () => {
    const res = validateScooterCargoArticle88({
      cargoMassKg: 80.0,
      cargoTopAboveSeatM: 0.62,
      riderShoulderHeightAboveSeatM: 0.62,
      cargoWidthM: 0.9,
      handlebarWidthM: 0.7,
      forwardOverhangPastSeatRearM: 0.0,
      rearOverhangFromAxleM: 0.5,
    });
    assert.equal(res.legal, true);
    assert.equal(res.dispatchAllowed, true);
    assert.equal(res.violationCount, 0);
    assert.equal(res.fineAmountNt, 0);
    assert.equal(res.maxAllowedWidthM, 0.9);
  });

  it('rejects > 80 kg cargo mass under Article 88 and issues Article 31 NT$300..600 penalty descriptor', () => {
    const res = validateScooterCargoArticle88({
      cargoMassKg: 80.5,
      cargoTopAboveSeatM: 0.48,
      cargoWidthM: 0.78,
      forwardOverhangPastSeatRearM: 0.0,
      rearOverhangFromAxleM: 0.42,
    });
    assert.equal(res.legal, false);
    assert.equal(res.dispatchAllowed, false);
    assert.ok((res.violationMask & ARTICLE_88_MASK_MASS_OVER_80KG) !== 0);
    assert.equal(res.fineAmountNt, 300);
    assert.ok(res.statuteCitationZh.includes('第88條'));
    assert.ok(res.penaltyCitationZh.includes('第31條'));
  });

  it('flags height, width (> handlebar + 0.20 m), forward overhang (> 0), and rear overhang (> 0.50 m) violations', () => {
    const out = createArticle88ValidationResult();
    validateScooterCargoArticle88Into(
      {
        cargoMassKg: 72.0,
        cargoTopAboveSeatM: 0.68,
        riderShoulderHeightAboveSeatM: 0.62,
        cargoWidthM: 0.94,
        handlebarWidthM: 0.7,
        forwardOverhangPastSeatRearM: 0.04,
        rearOverhangFromAxleM: 0.55,
      },
      out,
    );
    assert.equal(out.legal, false);
    assert.equal(out.violationCount, 4);
    assert.ok((out.violationMask & ARTICLE_88_MASK_HEIGHT_ABOVE_SHOULDERS) !== 0);
    assert.ok((out.violationMask & ARTICLE_88_MASK_WIDTH_OVER_LIMIT) !== 0);
    assert.ok((out.violationMask & ARTICLE_88_MASK_FORWARD_OVERHANG) !== 0);
    assert.ok((out.violationMask & ARTICLE_88_MASK_REAR_AXLE_OVERHANG) !== 0);
    assert.equal(out.fineAmountNt, 600);
  });

  it('assigns intermediate NT$450 Article 31 fine when exactly 2 non-severe dimension rules fail', () => {
    const res = validateScooterCargoArticle88({
      cargoMassKg: 55.0,
      cargoTopAboveSeatM: 0.45,
      cargoWidthM: 0.96,
      handlebarWidthM: 0.7,
      forwardOverhangPastSeatRearM: 0.0,
      rearOverhangFromAxleM: 0.58,
    });
    assert.equal(res.violationCount, 2);
    assert.equal(res.fineAmountNt, 450);
  });

  it('enforces top-box CLOSED -> UNLATCHED -> OPEN -> CLOSED_LOCKED lid state transitions & hinge angles', () => {
    const box = createScooterTopBoxState();
    const dismounted = { onFootDismounted: true, scooterSpeedKmh: 0.0, kickstandDown: true };
    assert.equal(box.lidState, 'CLOSED');
    assert.equal(canRideWithTopBoxState(box), false);

    // Cannot jump directly from CLOSED to OPEN without unlatching
    const skipped = openTopBoxLid(box, dismounted);
    assert.equal(skipped.ok, false);
    assert.equal(skipped.reason, 'INVALID_LID_STATE_TRANSITION');

    const u = unlatchTopBox(box, dismounted);
    assert.equal(u.ok, true);
    assert.equal(box.lidState, 'UNLATCHED');
    assert.equal(box.lidHingeAngleDeg, 4.5);

    const o = openTopBoxLid(box, dismounted);
    assert.equal(o.ok, true);
    assert.equal(box.lidState, 'OPEN');
    assert.equal(box.lidHingeAngleDeg, 92.0);

    const cl = closeAndLockTopBoxLid(box, dismounted);
    assert.equal(cl.ok, true);
    assert.equal(box.lidState, 'CLOSED_LOCKED');
    assert.equal(box.lidHingeAngleDeg, 0.0);
    assert.equal(canRideWithTopBoxState(box), true);

    const unlocked = unlockTopBoxToClosed(box, dismounted);
    assert.equal(unlocked.ok, true);
    assert.equal(box.lidState, 'CLOSED');
  });

  it('blocks top-box unlatching when rider is mounted, scooter is moving, or kickstand is up', () => {
    const box = createScooterTopBoxState();
    assert.equal(
      unlatchTopBox(box, { onFootDismounted: false, scooterSpeedKmh: 0.0, kickstandDown: true })
        .reason,
      'RIDER_STILL_MOUNTED',
    );
    assert.equal(
      unlatchTopBox(box, { onFootDismounted: true, scooterSpeedKmh: 2.2, kickstandDown: true })
        .reason,
      'SCOOTER_NOT_STATIONARY',
    );
    assert.equal(
      unlatchTopBox(box, { onFootDismounted: true, scooterSpeedKmh: 0.0, kickstandDown: false })
        .reason,
      'KICKSTAND_NOT_DEPLOYED',
    );
  });

  it('loads up to 6 B2C parcels into top-box slots and rejects a 7th parcel when full', () => {
    const box = createScooterTopBoxState();
    const ctx = { onFootDismounted: true, scooterSpeedKmh: 0.0, kickstandDown: true };
    unlatchTopBox(box, ctx);
    openTopBoxLid(box, ctx);

    for (let i = 0; i < MAX_TOPBOX_PARCEL_SLOTS; i += 1) {
      const res = loadParcelIntoTopBox(box, {
        parcelId: `PKG-${i}`,
        skuTitleZh: `池上米禮盒 #${i}`,
        brand: '東榮速配',
        massKg: 4.5,
        volumeLiters: 9.0,
        requiresChilled: false,
        initialTempC: 22.0,
        targetMaxTempC: 35.0,
        codAmountNt: 300,
      });
      assert.equal(res.ok, true);
      assert.equal(res.slotIndex, i);
    }

    const overflow = loadParcelIntoTopBox(box, {
      parcelId: 'PKG-OVERFLOW',
      skuTitleZh: '第7件超額包裹',
      brand: '東榮速配',
      massKg: 2.0,
      volumeLiters: 5.0,
      requiresChilled: false,
      initialTempC: 22.0,
      targetMaxTempC: 35.0,
      codAmountNt: 0,
    });
    assert.equal(overflow.ok, false);
    assert.equal(overflow.reason, 'TOPBOX_SLOTS_FULL');
  });

  it('rejects duplicate parcel IDs, closed-lid loading, volume overflow, and single-parcel > 24 kg', () => {
    const box = createScooterTopBoxState();
    const ctx = { onFootDismounted: true, scooterSpeedKmh: 0.0, kickstandDown: true };

    assert.equal(
      loadParcelIntoTopBox(box, {
        parcelId: 'CLOSED-TRY',
        skuTitleZh: '測試件',
        brand: '山貓快遞',
        massKg: 3.0,
        volumeLiters: 6.0,
        requiresChilled: false,
        initialTempC: 20.0,
        targetMaxTempC: 30.0,
        codAmountNt: 0,
      }).reason,
      'LID_NOT_OPEN',
    );

    unlatchTopBox(box, ctx);
    openTopBoxLid(box, ctx);

    const ok1 = loadParcelIntoTopBox(box, {
      parcelId: 'DUP-01',
      skuTitleZh: '茶葉組',
      brand: '東台茶行',
      massKg: 5.0,
      volumeLiters: 40.0,
      requiresChilled: false,
      initialTempC: 20.0,
      targetMaxTempC: 30.0,
      codAmountNt: 0,
    });
    assert.equal(ok1.ok, true);

    assert.equal(
      loadParcelIntoTopBox(box, {
        parcelId: 'DUP-01',
        skuTitleZh: '重複條碼',
        brand: '東台茶行',
        massKg: 2.0,
        volumeLiters: 5.0,
        requiresChilled: false,
        initialTempC: 20.0,
        targetMaxTempC: 30.0,
        codAmountNt: 0,
      }).reason,
      'DUPLICATE_PARCEL_ID',
    );

    assert.equal(
      loadParcelIntoTopBox(box, {
        parcelId: 'HEAVY-29KG',
        skuTitleZh: '超重單件',
        brand: '東榮貨運',
        massKg: 29.0,
        volumeLiters: 10.0,
        requiresChilled: false,
        initialTempC: 20.0,
        targetMaxTempC: 30.0,
        codAmountNt: 0,
      }).reason,
      'SINGLE_PARCEL_MASS_EXCEEDED',
    );

    assert.equal(
      loadParcelIntoTopBox(box, {
        parcelId: 'VOL-OVER',
        skuTitleZh: '超大材積箱',
        brand: '好鄰居智取店',
        massKg: 4.0,
        volumeLiters: 38.0,
        requiresChilled: false,
        initialTempC: 20.0,
        targetMaxTempC: 30.0,
        codAmountNt: 0,
      }).reason,
      'VOLUME_CAPACITY_EXCEEDED',
    );
  });

  it('retains chilled temperature far longer when CLOSED_LOCKED with liner upgrade than when left OPEN', () => {
    const sealedUpgraded = createScooterTopBoxState(3.5, 1.0, 3);
    const leftOpen = createScooterTopBoxState(3.5, 1.0, 0);
    const ctx = { onFootDismounted: true, scooterSpeedKmh: 0.0, kickstandDown: true };

    unlatchTopBox(sealedUpgraded, ctx);
    openTopBoxLid(sealedUpgraded, ctx);
    loadParcelIntoTopBox(sealedUpgraded, {
      parcelId: 'CHILL-A',
      skuTitleZh: '初鹿鮮乳甜點盒',
      brand: 'FROSTLINK',
      massKg: 2.4,
      volumeLiters: 8.0,
      requiresChilled: true,
      initialTempC: 3.8,
      targetMaxTempC: 7.5,
      codAmountNt: 450,
    });
    closeAndLockTopBoxLid(sealedUpgraded, ctx);

    unlatchTopBox(leftOpen, ctx);
    openTopBoxLid(leftOpen, ctx);
    loadParcelIntoTopBox(leftOpen, {
      parcelId: 'CHILL-B',
      skuTitleZh: '初鹿鮮乳甜點盒',
      brand: 'FROSTLINK',
      massKg: 2.4,
      volumeLiters: 8.0,
      requiresChilled: true,
      initialTempC: 3.8,
      targetMaxTempC: 7.5,
      codAmountNt: 450,
    });

    stepTopBoxThermalSimulation(sealedUpgraded, 420.0, 34.0);
    stepTopBoxThermalSimulation(leftOpen, 420.0, 34.0);

    assert.ok(sealedUpgraded.internalAirTempC < 6.0);
    assert.equal(sealedUpgraded.thermalExcursionCount, 0);
    assert.ok(leftOpen.internalAirTempC > 22.0);
    assert.equal(leftOpen.thermalExcursionCount, 1);
    assert.ok(sealedUpgraded.coldPackCharge01 > leftOpen.coldPackCharge01);
  });

  it('conserves 100% parcel custody across induct -> carry -> consignee & smart-cabinet handoffs', () => {
    const box = createScooterTopBoxState();
    const ctx = { onFootDismounted: true, scooterSpeedKmh: 0.0, kickstandDown: true };
    unlatchTopBox(box, ctx);
    openTopBoxLid(box, ctx);

    loadParcelIntoTopBox(box, {
      parcelId: 'CUST-1',
      skuTitleZh: '太麻里金針乾貨',
      brand: '東華郵務',
      massKg: 1.8,
      volumeLiters: 6.0,
      requiresChilled: false,
      initialTempC: 24.0,
      targetMaxTempC: 35.0,
      codAmountNt: 520,
    });
    loadParcelIntoTopBox(box, {
      parcelId: 'CUST-2',
      skuTitleZh: '77-PLUS 店到店小包',
      brand: '77-PLUS',
      massKg: 1.2,
      volumeLiters: 5.0,
      requiresChilled: false,
      initialTempC: 24.0,
      targetMaxTempC: 35.0,
      codAmountNt: 0,
    });

    assert.equal(auditTopBoxCustodyConservation(box).conserved, true);

    const t1 = takeParcelFromTopBox(box, 'CUST-1');
    assert.equal(t1.ok, true);
    // Cannot carry a second parcel before handing off the first
    assert.equal(takeParcelFromTopBox(box, 'CUST-2').reason, 'RIDER_HANDS_ALREADY_OCCUPIED');
    assert.equal(auditTopBoxCustodyConservation(box).carriedCount, 1);

    assert.equal(completeCarriedTopBoxParcelHandoff(box, 'CUST-1', false, 520), true);
    assert.equal(box.collectedCodNt, 520);

    const t2 = takeParcelFromTopBox(box, 'CUST-2');
    assert.equal(t2.ok, true);
    assert.equal(completeCarriedTopBoxParcelHandoff(box, 'CUST-2', true, 0), true);

    closeAndLockTopBoxLid(box, ctx);
    const finalAudit = auditTopBoxCustodyConservation(box);
    assert.equal(finalAudit.conserved, true);
    assert.equal(finalAudit.totalInductedCount, 2);
    assert.equal(finalAudit.inBoxCount, 0);
    assert.equal(finalAudit.carriedCount, 0);
    assert.equal(finalAudit.deliveredCount, 2);
  });

  it('resets top-box state cleanly to empty CLOSED baseline', () => {
    const box = createScooterTopBoxState();
    const ctx = { onFootDismounted: true, scooterSpeedKmh: 0.0, kickstandDown: true };
    unlatchTopBox(box, ctx);
    openTopBoxLid(box, ctx);
    loadParcelIntoTopBox(box, {
      parcelId: 'RST-1',
      skuTitleZh: '重設測試包裹',
      brand: '台灣海鷗通',
      massKg: 2.0,
      volumeLiters: 5.0,
      requiresChilled: false,
      initialTempC: 18.0,
      targetMaxTempC: 30.0,
      codAmountNt: 100,
    });
    resetScooterTopBoxState(box, 5.0, 0.9);
    assert.equal(box.lidState, 'CLOSED');
    assert.equal(box.inBoxCount, 0);
    assert.equal(box.totalInductedCount, 0);
    assert.equal(box.internalAirTempC, 5.0);
  });

  it('increases roll response settling inertia slightly under 80 kg full cargo vs unloaded 0 kg', () => {
    const light = createScooterKinematicsState();
    const heavy = createScooterKinematicsState();

    for (let i = 0; i < 120; i += 1) {
      stepScooterKinematics(light, {
        dtSec: 1.0 / 60.0,
        throttle01: 0.7,
        brake01: 0.0,
        steerCommand: 0.0,
        cargoMassKg: 0.0,
        surfaceCondition: 'DRY_ASPHALT',
        rainIntensity01: 0.0,
      });
      stepScooterKinematics(heavy, {
        dtSec: 1.0 / 60.0,
        throttle01: 0.7,
        brake01: 0.0,
        steerCommand: 0.0,
        cargoMassKg: 80.0,
        surfaceCondition: 'DRY_ASPHALT',
        rainIntensity01: 0.0,
      });
    }
    assert.ok(light.speedMps > heavy.speedMps);
    assert.ok(heavy.cgHeightM > light.cgHeightM);
  });

  it('leans into an opposing lateral wind force to maintain scooter roll equilibrium', () => {
    const state = createScooterKinematicsState();
    for (let i = 0; i < 180; i += 1) {
      stepScooterKinematics(state, {
        dtSec: 1.0 / 60.0,
        throttle01: 0.65,
        brake01: 0.0,
        steerCommand: 0.0,
        cargoMassKg: 20.0,
        surfaceCondition: 'DRY_ASPHALT',
        rainIntensity01: 0.0,
        lateralWindForceN: 320.0,
      });
    }
    assert.ok(getScooterLeanDeg(state) < -5.0);
  });
});
