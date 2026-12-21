import test from 'node:test';
import assert from 'node:assert/strict';

import {
  AUTO_SORT_PENALTY_SECONDS,
  COMPACT_VAN_SPEC,
  COURIER_CAPSULE_SPEC,
  HEAVY_RAIN_MOISTURE_RATE_PCT_PER_SEC,
  LOADING_BAY_LIMIT_SEC,
  PARODY_BRAND_CATALOG,
  PDA_SCAN_MAX_DISTANCE_M,
  PDA_SCAN_REQUIRED_HOLD_SEC,
  TROLLEY_DEPLOY_DURATION_SEC,
  YELLOW_LINE_LIMIT_SEC,
  YELLOW_NO_FLASHER_ESCALATION_SEC,
  aabb2DOverlapRatio,
  assignLockerSlotForParcel,
  autoSortCargoBayLifo,
  calculateCarryEncumbrance,
  clearOverdueLockerCabinets,
  computeActiveCameraRigOffsets,
  computeCompactVanWheelForceN,
  computeDriverExitSpawnWorldPos,
  computePieceBaseRateNtd,
  createCodWaistPouch,
  createCurbParkingJudgeState,
  createOnFootStateMachine,
  createPdaScannerState,
  createVehicleCargoBayState,
  evaluateGuardLobbyStop,
  generateMorningSweepShift,
  getParodyBrandById,
  mapParcelSizeToLockerSlot,
  pointInAabb2D,
  popLifoParcelFromZone,
  reconcileCodWaistPouch,
  requestCollapsibleTrolleyDeploy,
  requestEnterCab,
  requestExitCab,
  resolveContextualInteractable,
  resolveCurbZoneOverlap,
  retrieveColdBoxParcelById,
  sampleCompactVanTorqueNm,
  scoreShiftSettlement,
  setCargoDoorTarget,
  setColdBoxLidOpen,
  settleCodCashPayment,
  settleCodEpayPayment,
  stepCurbParkingJudge,
  stepOnFootStateMachine,
  stepPdaBarcodeScanner,
  stepVehicleCargoBay,
  stowParcelInCargoBay,
  sumDenominationBills,
  tickFragileDecelerationDamage,
  tickRainMoisture,
  toggleOnFootCameraPerspective,
  vec3Distance,
  vec3HorizontalDistance,
  verifyDropPhotoDryZone,
} from '../src/courier/index.ts';

test('01. Parody brand catalog includes all 12 safe fictionalized Section 5 brands and zero real trademarks', () => {
  assert.equal(PARODY_BRAND_CATALOG.length, 12);

  const expectedZhNames = [
    '山貓宅急送',
    '台灣海鷗通',
    '竹風快運',
    '東榮貨運',
    '橘皮購 / 橘皮智取店',
    '波波購 / 波波速配',
    'PC快購 24h / 網速配',
    '酷風購',
    '東華郵務 / e郵櫃',
    '8-TWELVE 便利通',
    '全鄰超商',
    '來福 / 好客超商',
  ];
  assert.deepEqual(
    PARODY_BRAND_CATALOG.map((b) => b.zhName),
    expectedZhNames,
  );

  const hexPattern = /^#[0-9A-F]{6}$/i;
  for (const brand of PARODY_BRAND_CATALOG) {
    assert.match(brand.paletteHex.base, hexPattern);
    assert.match(brand.paletteHex.primaryAccent, hexPattern);
    assert.match(brand.paletteHex.secondaryAccent, hexPattern);
    assert.ok(brand.primaryVehicleHint.length > 4);
    assert.ok(brand.signaturePropHint.length > 4);
    assert.equal(getParodyBrandById(brand.id).zhName, brand.zhName);
  }

  const serialized = JSON.stringify(PARODY_BRAND_CATALOG);
  const forbiddenTrademarks = [
    '黑貓',
    'Yamato',
    '宅配通',
    '新竹物流',
    '嘉里大榮',
    'Kerry',
    '蝦皮',
    'Shopee',
    'momo',
    'PChome',
    '酷澎',
    'Coupang',
    '中華郵政',
    '7-ELEVEN',
    'FamilyMart',
    '全家',
    '萊爾富',
    'Hi-Life',
    'OK超商',
  ];
  for (const tm of forbiddenTrademarks) {
    assert.equal(
      serialized.includes(tm),
      false,
      `Catalog leaked real trademark token: ${tm}`,
    );
  }
});

test('02. Vec3 and Aabb2D geometry primitives compute distances and XZ overlaps accurately', () => {
  const a = { x: 0, y: 0, z: 0 };
  const b = { x: 3, y: 12, z: 4 };
  assert.equal(vec3HorizontalDistance(a, b), 5);
  assert.equal(vec3Distance(a, b), 13);

  const zone = { minX: 10, minZ: 20, maxX: 14, maxZ: 30 };
  assert.equal(pointInAabb2D({ x: 12, y: 99, z: 25 }, zone), true);
  assert.equal(pointInAabb2D({ x: 9.99, y: 0, z: 25 }, zone), false);

  const halfInside = { minX: 8, minZ: 20, maxX: 12, maxZ: 30 };
  assert.equal(aabb2DOverlapRatio(halfInside, zone), 0.5);
  assert.equal(aabb2DOverlapRatio({ minX: 0, minZ: 0, maxX: 0, maxZ: 5 }, zone), 0);
});

test('03. generateMorningSweepShift is deterministic per seed and follows 花蓮營業所 → 光復 → 玉里 7-stop layout', () => {
  const shiftA1 = generateMorningSweepShift(777);
  const shiftA2 = generateMorningSweepShift(777);
  const shiftB = generateMorningSweepShift(99991);

  assert.deepEqual(shiftA1, shiftA2);
  assert.notEqual(
    shiftA1.outboundParcels[0].trackingId,
    shiftB.outboundParcels[0].trackingId,
  );

  assert.equal(shiftA1.stops.length, 7);
  assert.equal(shiftA1.returnCheckInHubZh, '玉里營業所');
  assert.deepEqual(
    shiftA1.stops.map((s) => s.townZh),
    ['花蓮', '光復', '光復', '光復', '光復', '玉里', '玉里'],
  );
  assert.deepEqual(
    shiftA1.stops.map((s) => s.archetype),
    ['depot', 'ibox', 'toutian', 'toutian', 'cvs', 'smart_locker', 'guard_lobby'],
  );
  assert.ok(shiftA1.stops[1].nameZh.includes('光復糖廠'));
});

test('04. Morning Sweep manifest covers COD, absent call-to-hide under 採光罩, CVS totes, reverse 退貨, and 幽靈包裹 flag', () => {
  const shift = generateMorningSweepShift(20261221);

  const toutianStops = shift.stops.filter((s) => s.archetype === 'toutian');
  assert.equal(toutianStops.length, 2);

  const presentStop = toutianStops.find((s) => s.toutianRule?.recipientPresent === true);
  const absentStop = toutianStops.find((s) => s.toutianRule?.recipientPresent === false);
  assert.ok(presentStop);
  assert.ok(absentStop);
  assert.equal(absentStop.toutianRule?.safeHideSpotLabelZh, '採光罩');

  const presentParcels = shift.outboundParcels.filter(
    (p) => p.stopId === presentStop.stopId,
  );
  assert.ok(presentParcels.some((p) => p.codAmountNtd > 0 && !p.isScamSuspect));
  assert.ok(presentParcels.some((p) => p.isScamSuspect && p.codAmountNtd > 0));

  assert.ok(shift.reversePickupParcels.length >= 1);
  assert.ok(shift.reversePickupParcels.every((p) => p.isReversePickup === true));

  const cvsStop = shift.stops.find((s) => s.archetype === 'cvs');
  assert.ok(cvsStop?.cvsRule);
  assert.ok(cvsStop.cvsRule.inboundToteIds.length >= 1);
  assert.ok(cvsStop.cvsRule.returnToteIds.length >= 1);

  const shiftNoGhost = generateMorningSweepShift(20261221, {
    enableGhostParcelFlag: false,
  });
  assert.equal(
    shiftNoGhost.outboundParcels.some((p) => p.isScamSuspect),
    false,
  );
});

test('05. Smart locker S/M/L door-slot mapping, 5-day overdue clearing, and tilt jam check', () => {
  assert.equal(mapParcelSizeToLockerSlot('S60'), 'S');
  assert.equal(mapParcelSizeToLockerSlot('S90'), 'M');
  assert.equal(mapParcelSizeToLockerSlot('S120'), 'L');
  assert.equal(mapParcelSizeToLockerSlot('S150'), null);

  const shift = generateMorningSweepShift(2026);
  const lockerStop = shift.stops.find((s) => s.archetype === 'smart_locker');
  assert.ok(lockerStop?.lockerRule);

  const { updatedCabinets, clearedDoorIds } = clearOverdueLockerCabinets(
    lockerStop.lockerRule.cabinets,
  );
  assert.deepEqual(clearedDoorIds, ['A04', 'B12', 'R01']);
  assert.notEqual(
    updatedCabinets.find((c) => c.doorId === 'B11')?.occupiedParcelId,
    null,
  );

  const s120Parcel = shift.outboundParcels.find(
    (p) => p.stopId === lockerStop.stopId && p.sizeTier === 'S120',
  );
  assert.ok(s120Parcel);

  const jammedAttempt = assignLockerSlotForParcel(s120Parcel, updatedCabinets, 18);
  assert.equal(jammedAttempt.fits, false);
  assert.equal(jammedAttempt.jammed, true);

  const cleanAttempt = assignLockerSlotForParcel(s120Parcel, updatedCabinets, 3);
  assert.equal(cleanAttempt.fits, true);
  assert.equal(cleanAttempt.assignedDoorId, 'C02');

  const s150Parcel = { ...s120Parcel, trackingId: 'BIG-150', sizeTier: 'S150' };
  const s150Attempt = assignLockerSlotForParcel(s150Parcel, cleanAttempt.updatedCabinets, 0);
  assert.equal(s150Attempt.fits, false);
  assert.equal(s150Attempt.jammed, true);
});

test('06. Guard lobby enforces 12:00–13:00 lunch break and refuses cold-chain / COD parcels to intercom fallback', () => {
  const shift = generateMorningSweepShift(5150);
  const guardStop = shift.stops.find((s) => s.archetype === 'guard_lobby');
  assert.ok(guardStop?.guardLobbyRule);
  const parcels = shift.outboundParcels.filter((p) => p.stopId === guardStop.stopId);
  assert.equal(parcels.length, 3);

  const lunchEval = evaluateGuardLobbyStop(guardStop.guardLobbyRule, parcels, 12 * 60 + 30);
  assert.equal(lunchEval.guardOnLunchBreak, true);
  assert.equal(lunchEval.batchAcceptedParcelIds.length, 0);
  assert.equal(lunchEval.intercomFallbackParcelIds.length, 3);

  const morningEval = evaluateGuardLobbyStop(
    guardStop.guardLobbyRule,
    parcels,
    11 * 60 + 15,
  );
  assert.equal(morningEval.guardOnLunchBreak, false);
  assert.equal(morningEval.batchAcceptedParcelIds.length, 1);
  assert.equal(morningEval.intercomFallbackParcelIds.length, 2);
});

test('07. Carry encumbrance: 1-hand carry <=5 kg S60 allows 4.5 m/s, sprint, and free PDA', () => {
  const shift = generateMorningSweepShift(101);
  const smallS60 = {
    ...shift.outboundParcels[0],
    sizeTier: 'S60',
    weightKg: 4.8,
  };

  const res = calculateCarryEncumbrance({
    parcels: [smallS60],
    usingTrolley: false,
  });
  assert.equal(res.mode, 'one_hand');
  assert.equal(res.isValidLoad, true);
  assert.equal(res.speedMps, 4.5);
  assert.equal(res.pdaFree, true);
  assert.equal(res.canSprint, true);
  assert.equal(res.lowerFovObscured, false);
});

test('08. Carry encumbrance: 2-hand carry scales 3.2 -> 2.2 m/s across 5..20 kg, blocks PDA/sprint, and flags overload', () => {
  const base = generateMorningSweepShift(102).outboundParcels[0];

  const lightS90 = calculateCarryEncumbrance({
    parcels: [{ ...base, sizeTier: 'S90', weightKg: 5.0 }],
    usingTrolley: false,
  });
  assert.equal(lightS90.mode, 'two_hand');
  assert.equal(lightS90.speedMps, 3.2);
  assert.equal(lightS90.pdaFree, false);
  assert.equal(lightS90.canSprint, false);

  const midWeight = calculateCarryEncumbrance({
    parcels: [{ ...base, sizeTier: 'S120', weightKg: 12.5 }],
    usingTrolley: false,
  });
  assert.equal(midWeight.mode, 'two_hand');
  assert.equal(midWeight.speedMps, 2.7);

  const maxS150 = calculateCarryEncumbrance({
    parcels: [{ ...base, sizeTier: 'S150', weightKg: 20.0 }],
    usingTrolley: false,
  });
  assert.equal(maxS150.mode, 'two_hand');
  assert.equal(maxS150.speedMps, 2.2);
  assert.equal(maxS150.lowerFovObscured, true);

  const twoStackedS60 = calculateCarryEncumbrance({
    parcels: [
      { ...base, trackingId: 'A', sizeTier: 'S60', weightKg: 4.0 },
      { ...base, trackingId: 'B', sizeTier: 'S60', weightKg: 4.0 },
    ],
    usingTrolley: false,
  });
  assert.equal(twoStackedS60.mode, 'two_hand');
  assert.equal(twoStackedS60.isValidLoad, true);

  const invalidStack = calculateCarryEncumbrance({
    parcels: [
      { ...base, trackingId: 'C', sizeTier: 'S90', weightKg: 4.0 },
      { ...base, trackingId: 'D', sizeTier: 'S90', weightKg: 4.0 },
    ],
    usingTrolley: false,
  });
  assert.equal(invalidStack.mode, 'overloaded');
  assert.equal(invalidStack.isValidLoad, false);
});

test('09. Carry encumbrance: 4-wheel folding hand trolley handles smooth 3.6 m/s, rough rattle, stair block, and 6-parcel/3-tote/120kg caps', () => {
  const base = generateMorningSweepShift(103).outboundParcels[0];
  const sixBoxes = Array.from({ length: 6 }, (_, i) => ({
    ...base,
    trackingId: `TR-${i}`,
    toteId: `TOTE-${Math.floor(i / 2)}`,
    weightKg: 18,
  }));

  const smooth = calculateCarryEncumbrance({
    parcels: sixBoxes,
    usingTrolley: true,
    surface: 'smooth',
  });
  assert.equal(smooth.mode, 'trolley');
  assert.equal(smooth.isValidLoad, true);
  assert.equal(smooth.speedMps, 3.6);
  assert.equal(smooth.trolleyRattle, false);
  assert.equal(smooth.fragileDamageMultiplier, 1.0);

  const gravel = calculateCarryEncumbrance({
    parcels: sixBoxes,
    usingTrolley: true,
    surface: 'gravel',
  });
  assert.equal(gravel.trolleyRattle, true);
  assert.ok(gravel.fragileDamageMultiplier > 2.0);

  const stairs = calculateCarryEncumbrance({
    parcels: sixBoxes,
    usingTrolley: true,
    surface: 'stairs',
  });
  assert.equal(stairs.blockedByStairs, true);
  assert.equal(stairs.speedMps, 0);

  const sevenBoxes = [...sixBoxes, { ...base, trackingId: 'TR-7', weightKg: 2 }];
  const overloaded = calculateCarryEncumbrance({
    parcels: sevenBoxes,
    usingTrolley: true,
  });
  assert.equal(overloaded.mode, 'overloaded');
  assert.equal(overloaded.isValidLoad, false);
});

test('10. Rain moisture tick applies +8%/s uncovered in heavy rain and 0%/s under 採光罩, 騎樓, or closed tote', () => {
  const base = {
    ...generateMorningSweepShift(104).outboundParcels[0],
    isInClosedTote: false,
    moisturePct: 0,
  };

  assert.equal(HEAVY_RAIN_MOISTURE_RATE_PCT_PER_SEC, 8);

  const exposed3s = tickRainMoisture(base, 3.0, { heavyRain: true });
  assert.equal(exposed3s.moisturePct, 24);

  const underCanopy = tickRainMoisture(exposed3s, 5.0, {
    heavyRain: true,
    underCanopy: true,
  });
  assert.equal(underCanopy.moisturePct, 24);

  const insideArcade = tickRainMoisture(exposed3s, 5.0, {
    heavyRain: true,
    insideArcade: true,
  });
  assert.equal(insideArcade.moisturePct, 24);

  const closedToteParcel = { ...base, isInClosedTote: true };
  const toteInStorm = tickRainMoisture(closedToteParcel, 10.0, { heavyRain: true });
  assert.equal(toteInStorm.moisturePct, 0);
});

test('11. Fragile deceleration tick preserves integrity under gentle braking and degrades fragile boxes on hard stops/curb lips', () => {
  const base = generateMorningSweepShift(105).outboundParcels[0];
  const fragileBox = { ...base, isFragile: true, integrityPct: 100 };
  const sturdyBox = { ...base, isFragile: false, integrityPct: 100 };

  assert.equal(
    tickFragileDecelerationDamage(fragileBox, 1.0, {
      longitudinalDecelMps2: 3.8,
    }).integrityPct,
    100,
  );

  const hardBrakedFragile = tickFragileDecelerationDamage(fragileBox, 1.5, {
    longitudinalDecelMps2: 8.5,
  });
  const hardBrakedSturdy = tickFragileDecelerationDamage(sturdyBox, 1.5, {
    longitudinalDecelMps2: 8.5,
  });
  assert.ok(hardBrakedFragile.integrityPct < 85);
  assert.equal(hardBrakedSturdy.integrityPct, 100);

  const curbJolt = tickFragileDecelerationDamage(fragileBox, 0.5, {
    longitudinalDecelMps2: 4.5,
    verticalJoltMps2: 5.0,
    surfaceDamageMultiplier: 3.2,
  });
  assert.ok(curbJolt.integrityPct < 80);
});

test('12. COD waist-pouch change calculator computes exact TW bills, alerts when out of hundreds, and reconciles drawer', () => {
  const pouch = createCodWaistPouch({
    1000: 0,
    500: 1,
    100: 2,
    50: 1,
    10: 3,
  });
  assert.equal(pouch.openingFloatNtd, 780);

  const tx1 = settleCodCashPayment(pouch, 1340, { 1000: 2 });
  assert.equal(tx1.ok, true);
  assert.equal(tx1.changeDueNtd, 660);
  assert.deepEqual(tx1.changeBills, {
    1000: 0,
    500: 1,
    100: 1,
    50: 1,
    10: 1,
  });
  assert.ok(tx1.updatedPouch);
  assert.equal(
    sumDenominationBills(tx1.updatedPouch.bills),
    780 + 1340,
  );

  const txFail = settleCodCashPayment(tx1.updatedPouch, 620, { 1000: 1 });
  assert.equal(txFail.ok, false);
  assert.equal(txFail.insufficientChangeAlert, true);

  const afterEpay = settleCodEpayPayment(tx1.updatedPouch, 620);
  const balanced = reconcileCodWaistPouch(afterEpay, 1340, 620);
  assert.equal(balanced.isBalanced, true);
  assert.equal(balanced.shortfallDeductionNtd, 0);

  const shortPouch = {
    ...afterEpay,
    bills: { ...afterEpay.bills, 100: 0 },
  };
  const mismatch = reconcileCodWaistPouch(shortPouch, 1340, 620);
  assert.equal(mismatch.isBalanced, false);
  assert.equal(mismatch.shortfallDeductionNtd, 100);
});

test('13. Shift settlement scorer awards base piece rates and +20% SLA bonus on 100% compliance', () => {
  const shift = generateMorningSweepShift(2026);
  const base = shift.outboundParcels[0];

  const stdHome = { ...base, channel: 'home_delivery', tempTier: 'ambient', sizeTier: 'S90', isReversePickup: false };
  const coldHome = { ...base, channel: 'home_delivery', tempTier: 'frozen', currentTempC: -18, sizeTier: 'S120', isReversePickup: false };
  const lockerBulk = { ...base, channel: 'locker_replenish', tempTier: 'ambient', sizeTier: 'S60', isReversePickup: false };
  const reverseRet = { ...base, channel: 'reverse_return', tempTier: 'ambient', sizeTier: 'S90', isReversePickup: true };

  assert.ok(computePieceBaseRateNtd(stdHome) >= 25 && computePieceBaseRateNtd(stdHome) <= 45);
  assert.ok(computePieceBaseRateNtd(coldHome) >= 55 && computePieceBaseRateNtd(coldHome) <= 75);
  assert.ok(computePieceBaseRateNtd(lockerBulk) >= 15 && computePieceBaseRateNtd(lockerBulk) <= 20);
  assert.equal(computePieceBaseRateNtd(reverseRet), 40);

  const summary = scoreShiftSettlement({
    records: [
      { parcel: { ...stdHome, timeSlot: 'before_13' }, outcome: 'delivered', completedAtMinutes: 10 * 60 },
      { parcel: { ...coldHome, timeSlot: 'before_13' }, outcome: 'delivered', completedAtMinutes: 11 * 60 },
      { parcel: { ...lockerBulk, timeSlot: 'unassigned' }, outcome: 'delivered', completedAtMinutes: 11 * 60 + 30 },
      { parcel: { ...reverseRet, timeSlot: 'unassigned' }, outcome: 'reverse_picked_up', completedAtMinutes: 12 * 60 },
    ],
    trafficTicketFinesNtd: [],
    codShortfallNtd: 0,
  });

  const expectedBase = 32 + 68 + 15 + 40;
  assert.equal(summary.pieceEarningsNtd, expectedBase);
  assert.equal(summary.slaCompliancePct, 100);
  assert.equal(summary.slaBonusNtd, Math.round(expectedBase * 0.2));
  assert.equal(summary.totalDeductionsNtd, 0);
  assert.equal(summary.netPayoutNtd, expectedBase + Math.round(expectedBase * 0.2));
});

test('14. Shift settlement scorer deducts tickets, wet/crush/thaw claims, COD mismatch, and rewards 幽靈包裹 refusal advice', () => {
  const shift = generateMorningSweepShift(2026);
  const ghostParcel = shift.outboundParcels.find((p) => p.isScamSuspect);
  assert.ok(ghostParcel);

  const damagedCold = {
    ...shift.outboundParcels[0],
    townZh: '玉里',
    channel: 'home_delivery',
    tempTier: 'frozen',
    currentTempC: -2.0,
    moisturePct: 45,
    integrityPct: 50,
    timeSlot: 'before_13',
  };

  const summary = scoreShiftSettlement({
    records: [
      { parcel: ghostParcel, outcome: 'advised_scam_refusal', completedAtMinutes: 9 * 60 + 40 },
      { parcel: damagedCold, outcome: 'delivered', completedAtMinutes: 13 * 60 + 25 },
    ],
    trafficTicketFinesNtd: [600, 1200],
    codShortfallNtd: 50,
    initialTownStars: { 光復: 4.2, 玉里: 4.2 },
  });

  assert.equal(summary.slaBonusNtd, 0);
  assert.equal(summary.ticketDeductionNtd, 1800);
  assert.ok(summary.wetClaimDeductionNtd >= 300);
  assert.ok(summary.crushClaimDeductionNtd >= 300);
  assert.equal(summary.thawClaimDeductionNtd, 1200);
  assert.equal(summary.codMismatchDeductionNtd, 50);

  assert.equal(summary.townReputation['光復'].updatedStars, 4.55);
  assert.ok(summary.townReputation['玉里'].updatedStars < 3.2);
});

test('15. Curb parking judge: loading_bay grants 20 min legal window (貨車裝卸貨格) and cvs_lot is legal', () => {
  let judge = createCurbParkingJudgeState(42);

  const resBay = stepCurbParkingJudge(judge, {
    dtSeconds: 300,
    zoneType: 'loading_bay',
    vehicleClass: 'compact_van',
    speedMps: 0,
    hazardFlashersOn: false,
  });
  judge = resBay.state;
  assert.equal(resBay.isLegal, true);
  assert.equal(resBay.remainingLegalSec, LOADING_BAY_LIMIT_SEC - 300);
  assert.ok(resBay.hudAlerts.some((a) => a.textZh.includes('貨車裝卸貨格')));
  assert.equal(resBay.newTickets.length, 0);

  const resOver = stepCurbParkingJudge(judge, {
    dtSeconds: 950,
    zoneType: 'loading_bay',
    vehicleClass: 'compact_van',
    speedMps: 0,
    hazardFlashersOn: false,
  });
  assert.equal(resOver.isLegal, false);
  assert.equal(resOver.newTickets.length, 1);
  assert.equal(resOver.newTickets[0].fineNtd, 600);

  const resCvs = stepCurbParkingJudge(resOver.state, {
    dtSeconds: 1800,
    zoneType: 'cvs_lot',
    vehicleClass: 'compact_van',
    speedMps: 0,
    hazardFlashersOn: false,
  });
  assert.equal(resCvs.isLegal, true);
  assert.equal(resCvs.newTickets.length, 0);
});

test('16. Curb parking judge: yellow_line requires hazardFlashersOn <=180 s, else 請開啟雙黃燈 and NT$600 fine escalation', () => {
  let judge = createCurbParkingJudgeState(88);

  const legalStep = stepCurbParkingJudge(judge, {
    dtSeconds: 120,
    zoneType: 'yellow_line',
    vehicleClass: 'compact_van',
    speedMps: 0,
    hazardFlashersOn: true,
  });
  judge = legalStep.state;
  assert.equal(legalStep.isLegal, true);
  assert.ok(
    legalStep.hudAlerts.some((a) => a.textZh === '黃線臨停剩餘 01:00'),
  );
  assert.equal(legalStep.newTickets.length, 0);

  const overtimeStep = stepCurbParkingJudge(judge, {
    dtSeconds: 65,
    zoneType: 'yellow_line',
    vehicleClass: 'compact_van',
    speedMps: 0,
    hazardFlashersOn: true,
  });
  assert.equal(overtimeStep.isLegal, false);
  assert.equal(YELLOW_LINE_LIMIT_SEC, 180);
  assert.equal(overtimeStep.newTickets.length, 1);
  assert.equal(overtimeStep.newTickets[0].fineNtd, 600);

  let noFlashJudge = createCurbParkingJudgeState(89);
  const warnStep = stepCurbParkingJudge(noFlashJudge, {
    dtSeconds: 3,
    zoneType: 'yellow_line',
    vehicleClass: 'compact_van',
    speedMps: 0,
    hazardFlashersOn: false,
  });
  noFlashJudge = warnStep.state;
  assert.equal(warnStep.isLegal, false);
  assert.ok(warnStep.hudAlerts.some((a) => a.textZh === '請開啟雙黃燈'));
  assert.equal(warnStep.newTickets.length, 0);

  const escalatedStep = stepCurbParkingJudge(noFlashJudge, {
    dtSeconds: YELLOW_NO_FLASHER_ESCALATION_SEC,
    zoneType: 'yellow_line',
    vehicleClass: 'compact_van',
    speedMps: 0,
    hazardFlashersOn: false,
  });
  assert.equal(escalatedStep.isLegal, false);
  assert.equal(escalatedStep.newTickets.length, 1);
  assert.equal(escalatedStep.newTickets[0].fineNtd, 600);
});

test('17. Curb parking judge: red_line has 0 s grace (紅線違停警告) and deterministic seeded NT$900–1,200 fine', () => {
  let judgeA = createCurbParkingJudgeState(20261221);
  let judgeB = createCurbParkingJudgeState(20261221);

  const firstTick = stepCurbParkingJudge(judgeA, {
    dtSeconds: 0.5,
    zoneType: 'red_line',
    vehicleClass: 'compact_van',
    speedMps: 0,
    hazardFlashersOn: true,
    clockMinutesFromMidnight: 10 * 60,
  });
  assert.equal(firstTick.isLegal, false);
  assert.equal(firstTick.remainingLegalSec, 0);
  assert.ok(firstTick.hudAlerts.some((a) => a.textZh === '紅線違停警告'));

  for (let i = 0; i < 30; i += 1) {
    judgeA = stepCurbParkingJudge(judgeA, {
      dtSeconds: 1.0,
      zoneType: 'red_line',
      vehicleClass: 'compact_van',
      speedMps: 0,
      hazardFlashersOn: true,
      clockMinutesFromMidnight: 10 * 60,
    }).state;
    judgeB = stepCurbParkingJudge(judgeB, {
      dtSeconds: 1.0,
      zoneType: 'red_line',
      vehicleClass: 'compact_van',
      speedMps: 0,
      hazardFlashersOn: true,
      clockMinutesFromMidnight: 10 * 60,
    }).state;
  }

  assert.deepEqual(judgeA, judgeB);
  assert.equal(judgeA.totalTickets.length, 1);
  const fine = judgeA.totalTickets[0].fineNtd;
  assert.ok(fine >= 900 && fine <= 1200);

  const driveOff = stepCurbParkingJudge(judgeA, {
    dtSeconds: 1.0,
    zoneType: 'red_line',
    vehicleClass: 'compact_van',
    speedMps: 6.0,
    hazardFlashersOn: false,
  });
  assert.equal(driveOff.isParked, false);
  assert.equal(driveOff.state.dwellSec, 0);
  assert.equal(driveOff.state.totalTickets.length, 1);
});

test('18. Curb parking judge: scooter_bay legal only for scooter and resolveCurbZoneOverlap picks highest overlap', () => {
  const judge = createCurbParkingJudgeState(303);

  const scooterOk = stepCurbParkingJudge(judge, {
    dtSeconds: 60,
    zoneType: 'scooter_bay',
    vehicleClass: 'scooter',
    speedMps: 0,
    hazardFlashersOn: false,
  });
  assert.equal(scooterOk.isLegal, true);
  assert.equal(scooterOk.newTickets.length, 0);

  const vanIllegal = stepCurbParkingJudge(judge, {
    dtSeconds: 15,
    zoneType: 'scooter_bay',
    vehicleClass: 'compact_van',
    speedMps: 0,
    hazardFlashersOn: true,
  });
  assert.equal(vanIllegal.isLegal, false);
  assert.equal(vanIllegal.newTickets.length, 1);
  assert.equal(vanIllegal.newTickets[0].fineNtd, 600);

  const zones = [
    {
      zoneId: 'Z-RED',
      zoneType: 'red_line',
      bounds: { minX: 0, minZ: 0, maxX: 2, maxZ: 5 },
    },
    {
      zoneId: 'Z-YELLOW',
      zoneType: 'yellow_line',
      bounds: { minX: 0, minZ: 5, maxX: 2, maxZ: 12 },
    },
  ];
  const vanBox = { minX: 0.1, minZ: 5.5, maxX: 1.78, maxZ: 9.77 };
  assert.equal(resolveCurbZoneOverlap(vanBox, zones)?.zoneId, 'Z-YELLOW');
});

test('19. CompactVanSpec matches Tier 1 physical dimensions, 1.5L 5MT/4AT drivetrain, cab eye height, and 照地鏡', () => {
  assert.equal(COMPACT_VAN_SPEC.lengthM, 4.27);
  assert.equal(COMPACT_VAN_SPEC.widthM, 1.68);
  assert.equal(COMPACT_VAN_SPEC.heightM, 1.92);
  assert.equal(COMPACT_VAN_SPEC.wheelbaseM, 2.65);
  assert.equal(COMPACT_VAN_SPEC.curbMassKg, 1200);
  assert.equal(COMPACT_VAN_SPEC.maxPayloadKg, 850);
  assert.equal(COMPACT_VAN_SPEC.gvwKg, 2050);
  assert.equal(COMPACT_VAN_SPEC.turningRadiusM, 4.9);
  assert.equal(COMPACT_VAN_SPEC.cabEyeHeightM, 1.48);
  assert.ok(COMPACT_VAN_SPEC.rightCurbMirror.mountLocalOffset.x > 0.8);

  assert.equal(COMPACT_VAN_SPEC.transmissions['5MT'].forwardGears.length, 5);
  assert.equal(COMPACT_VAN_SPEC.transmissions['4AT'].forwardGears.length, 4);

  assert.equal(sampleCompactVanTorqueNm(4400), 134);
  const force1st = computeCompactVanWheelForceN(3600, '5MT', 1, 1.0);
  const force5th = computeCompactVanWheelForceN(3600, '5MT', 5, 1.0);
  assert.ok(force1st > force5th * 4);
  assert.ok(computeCompactVanWheelForceN(2000, '4AT', -1, 0.5) < 0);
});

test('20. VehicleCargoBayState enforces door-open requirement, 24 LIFO slots, 850 kg payload cap, and 120 s auto-sort', () => {
  const shift = generateMorningSweepShift(600);
  let bay = createVehicleCargoBayState({ installEutecticColdBox: false });

  const closedReject = stowParcelInCargoBay(
    bay,
    shift.outboundParcels[0],
    'curbside_door',
    true,
  );
  assert.equal(closedReject.ok, false);

  bay = setCargoDoorTarget(bay, 'curbside_right_sliding', 'open');
  bay = setCargoDoorTarget(bay, 'rear_tailgate', 'open');
  bay = stepVehicleCargoBay(bay, 1.5, 26);
  assert.equal(bay.doors.curbside_right_sliding.openRatio01, 1);
  assert.equal(bay.doors.rear_tailgate.openRatio01, 1);

  const sample = { ...shift.outboundParcels[0], weightKg: 10 };
  for (let i = 0; i < 12; i += 1) {
    const res = stowParcelInCargoBay(
      bay,
      { ...sample, trackingId: `CURB-${i}`, stopId: i % 2 === 0 ? 'S-LATE' : 'S-EARLY' },
      'curbside_door',
    );
    assert.equal(res.ok, true);
    bay = res.state;
  }
  assert.equal(
    stowParcelInCargoBay(bay, { ...sample, trackingId: 'OVER-CURB' }, 'curbside_door').ok,
    false,
  );

  for (let i = 0; i < 12; i += 1) {
    const res = stowParcelInCargoBay(
      bay,
      { ...sample, trackingId: `REAR-${i}`, stopId: 'S-LATE' },
      'rear_tailgate',
    );
    assert.equal(res.ok, true);
    bay = res.state;
  }
  assert.equal(
    stowParcelInCargoBay(bay, { ...sample, trackingId: 'SLOT-25' }, 'rear_tailgate').ok,
    false,
  );

  const popped = popLifoParcelFromZone(bay, 'curbside_door');
  assert.equal(popped.ok, true);
  assert.equal(popped.parcel?.trackingId, 'CURB-11');
  bay = popped.state;

  const sorted = autoSortCargoBayLifo(bay, { 'S-EARLY': 1, 'S-LATE': 5 });
  assert.equal(sorted.penaltySeconds, AUTO_SORT_PENALTY_SECONDS);
  const topAfterSort =
    sorted.state.curbsideLifoStack[sorted.state.curbsideLifoStack.length - 1];
  assert.equal(topAfterSort.stopId, 'S-EARLY');

  const heavyParcel = { ...sample, trackingId: 'HEAVY-700', weightKg: 700 };
  assert.equal(
    stowParcelInCargoBay(sorted.state, heavyParcel, 'curbside_door').ok,
    false,
  );
});

test('21. VehicleCargoBayState 6-slot eutectic cold box holds temp for 2 hours closed vs fast drift when open, plus 1.5 s trolley deploy', () => {
  const shift = generateMorningSweepShift(601);
  const frozenParcel = shift.outboundParcels.find((p) => p.tempTier === 'frozen');
  assert.ok(frozenParcel);

  let bay = createVehicleCargoBayState({
    installEutecticColdBox: true,
    initialColdBoxTempC: -16.0,
  });

  assert.equal(requestCollapsibleTrolleyDeploy(bay, true).ok, false);

  bay = setCargoDoorTarget(bay, 'rear_tailgate', 'open');
  bay = stepVehicleCargoBay(bay, 1.3, 30);
  for (let i = 0; i < 6; i += 1) {
    const res = stowParcelInCargoBay(
      bay,
      { ...frozenParcel, trackingId: `COLD-${i}` },
      'cold_box',
    );
    assert.equal(res.ok, true);
    bay = res.state;
  }
  assert.equal(
    stowParcelInCargoBay(bay, { ...frozenParcel, trackingId: 'COLD-7' }, 'cold_box').ok,
    false,
  );

  const deployReq = requestCollapsibleTrolleyDeploy(bay, true);
  assert.equal(deployReq.ok, true);
  bay = stepVehicleCargoBay(deployReq.state, TROLLEY_DEPLOY_DURATION_SEC, 30);
  assert.equal(bay.trolley.transitionProgress01, 1);
  assert.equal(bay.trolley.stowedInRearBay, false);

  bay = setCargoDoorTarget(bay, 'rear_tailgate', 'closed');
  bay = stepVehicleCargoBay(bay, 1.2, 30);
  const tempBeforeHold = bay.coldBox.internalTempC;
  const after2HoursClosed = stepVehicleCargoBay(bay, 7200, 30);
  const closedRise = after2HoursClosed.coldBox.internalTempC - tempBeforeHold;
  assert.ok(closedRise > 0 && closedRise < 3.6);

  let openBay = setCargoDoorTarget(bay, 'rear_tailgate', 'open');
  openBay = stepVehicleCargoBay(openBay, 1.2, 32);
  openBay = setColdBoxLidOpen(openBay, true);
  const tempBeforeAjar = openBay.coldBox.internalTempC;
  openBay = stepVehicleCargoBay(openBay, 180, 32);
  const openRise = openBay.coldBox.internalTempC - tempBeforeAjar;
  assert.ok(openRise >= 12.0);

  const retrieved = retrieveColdBoxParcelById(openBay, 'COLD-0');
  assert.equal(retrieved.ok, true);
  assert.equal(retrieved.state.coldBox.parcels.length, 5);
});

test('22. On-foot state machine enforces speedMps <= 0.5 && parkingBrakeOn for exit, driver-side spawn, camera perspectives, and empty-hand cab re-entry', () => {
  const vanPos = { x: 100, y: 12, z: 200 };
  let sm = createOnFootStateMachine(vanPos, 0);

  const tooFast = requestExitCab(sm, {
    speedMps: 0.8,
    parkingBrakeOn: true,
    vanPosition: vanPos,
    vanYawRad: 0,
  });
  assert.equal(tooFast.accepted, false);
  assert.equal(tooFast.rejectionCode, 'speed_above_threshold');

  const noBrake = requestExitCab(sm, {
    speedMps: 0.0,
    parkingBrakeOn: false,
    vanPosition: vanPos,
    vanYawRad: 0,
  });
  assert.equal(noBrake.accepted, false);
  assert.equal(noBrake.rejectionCode, 'parking_brake_not_set');

  const validExit = requestExitCab(sm, {
    speedMps: 0.1,
    parkingBrakeOn: true,
    vanPosition: vanPos,
    vanYawRad: 0,
  });
  assert.equal(validExit.accepted, true);
  assert.equal(validExit.state.phase, 'exiting_cab');
  assert.equal(
    validExit.state.playerPosition.x,
    vanPos.x + COURIER_CAPSULE_SPEC.driverDoorExitLocalOffset.x,
  );

  sm = stepOnFootStateMachine(validExit.state, { dtSeconds: 0.6 });
  assert.equal(sm.phase, 'on_foot');

  const cam1p = computeActiveCameraRigOffsets(sm, vanPos, 0);
  sm = toggleOnFootCameraPerspective(sm);
  const cam3p = computeActiveCameraRigOffsets(sm, vanPos, 0);
  assert.equal(sm.cameraPerspective, 'third_person');
  assert.ok(cam3p.worldEyePosition.z < cam1p.worldEyePosition.z);

  const blockedSpawn = computeDriverExitSpawnWorldPos(vanPos, 0, true);
  assert.ok(blockedSpawn.x > vanPos.x);

  const handsFull = requestEnterCab(sm, {
    vanPosition: vanPos,
    vanYawRad: 0,
    carryingParcelCount: 1,
    pushingTrolley: false,
  });
  assert.equal(handsFull.accepted, false);
  assert.equal(handsFull.rejectionCode, 'hands_not_empty');

  const validEnter = requestEnterCab(sm, {
    vanPosition: vanPos,
    vanYawRad: 0,
    carryingParcelCount: 0,
    pushingTrolley: false,
  });
  assert.equal(validEnter.accepted, true);
  assert.equal(validEnter.state.phase, 'entering_cab');
  sm = stepOnFootStateMachine(validEnter.state, {
    dtSeconds: 0.6,
    vanPosition: vanPos,
    vanYawRad: 0,
  });
  assert.equal(sm.phase, 'in_cab');
});

test('23. On-foot stamina drains ONLY when sprinting uphill or carrying >10 kg on stairs (zero drain on flat walking/sprinting)', () => {
  const exit = requestExitCab(createOnFootStateMachine(), {
    speedMps: 0,
    parkingBrakeOn: true,
    vanPosition: { x: 0, y: 0, z: 0 },
    vanYawRad: 0,
  });
  let sm = stepOnFootStateMachine(exit.state, { dtSeconds: 0.6 });
  assert.equal(sm.staminaPct, 100);

  sm = stepOnFootStateMachine(sm, {
    dtSeconds: 10,
    moveLocalVector: { x: 0, y: 0, z: 1 },
    effectiveSpeedMps: 2.3,
    isSprinting: false,
    slopeGradePct: 0,
    isOnStairs: false,
    carriedWeightKg: 18,
  });
  assert.equal(sm.staminaPct, 100);

  sm = stepOnFootStateMachine(sm, {
    dtSeconds: 5,
    isSprinting: true,
    slopeGradePct: 0.5,
  });
  assert.equal(sm.staminaPct, 100);

  sm = stepOnFootStateMachine(sm, {
    dtSeconds: 5,
    isOnStairs: true,
    carriedWeightKg: 10.0,
  });
  assert.equal(sm.staminaPct, 100);

  const afterUphill = stepOnFootStateMachine(sm, {
    dtSeconds: 3,
    isSprinting: true,
    slopeGradePct: 6.0,
  });
  assert.ok(afterUphill.staminaPct < 70);

  const afterHeavyStairs = stepOnFootStateMachine(afterUphill, {
    dtSeconds: 2,
    isOnStairs: true,
    carriedWeightKg: 16.0,
  });
  assert.ok(afterHeavyStairs.staminaPct < afterUphill.staminaPct);

  const recovered = stepOnFootStateMachine(afterHeavyStairs, {
    dtSeconds: 5,
    isSprinting: false,
    isOnStairs: false,
    slopeGradePct: 0,
  });
  assert.ok(recovered.staminaPct > afterHeavyStairs.staminaPct);
});

test('24. Contextual E/F interactable resolver resolves all 10 interactable kinds and enforces two-hand carry restrictions', () => {
  const exit = requestExitCab(createOnFootStateMachine({ x: 0, y: 0, z: 0 }, 0), {
    speedMps: 0,
    parkingBrakeOn: true,
    vanPosition: { x: 0, y: 0, z: 0 },
    vanYawRad: 0,
  });
  const sm = {
    ...stepOnFootStateMachine(exit.state, { dtSeconds: 0.6 }),
    playerPosition: { x: 0, y: 0, z: 0 },
  };

  const kinds = [
    'van_side_door',
    'van_rear_door',
    'trolley',
    'parcel',
    'doorbell',
    'intercom',
    'kiosk',
    'locker_slot',
    'guard_window',
    'pos_counter',
  ];

  for (const kind of kinds) {
    const resolved = resolveContextualInteractable({
      state: sm,
      lookForwardWorld: { x: 0, y: 0, z: 1 },
      targets: [
        {
          id: `TGT-${kind}`,
          kind,
          position: { x: 0, y: 1.2, z: 1.2 },
        },
      ],
      pdaFree: true,
    });
    assert.ok(resolved.primaryE, `Expected E prompt for ${kind}`);
    assert.equal(resolved.primaryE.kind, kind);
    assert.equal(resolved.primaryE.blockedByTwoHandCarry, false);
  }

  const blockedDoorbell = resolveContextualInteractable({
    state: sm,
    lookForwardWorld: { x: 0, y: 0, z: 1 },
    targets: [{ id: 'BELL-1', kind: 'doorbell', position: { x: 0, y: 1.2, z: 1.1 } }],
    pdaFree: false,
  });
  assert.equal(blockedDoorbell.primaryE?.blockedByTwoHandCarry, true);

  const allowedGuard = resolveContextualInteractable({
    state: sm,
    lookForwardWorld: { x: 0, y: 0, z: 1 },
    targets: [{ id: 'GW-1', kind: 'guard_window', position: { x: 0, y: 1.2, z: 1.3 } }],
    pdaFree: false,
  });
  assert.equal(allowedGuard.primaryE?.blockedByTwoHandCarry, false);
});

test('25. PDA 2D barcode scanner requires 0.3 s continuous hold within 0.35 m and resets on range/hand break', () => {
  assert.equal(PDA_SCAN_REQUIRED_HOLD_SEC, 0.3);
  assert.equal(PDA_SCAN_MAX_DISTANCE_M, 0.35);

  let scanner = createPdaScannerState();

  const step1 = stepPdaBarcodeScanner(scanner, {
    dtSeconds: 0.2,
    pdaRaised: true,
    pdaFree: true,
    targetBarcodeId: 'LH-03-888123',
    distanceToLabelM: 0.28,
    crosshairAngleErrorDeg: 4.0,
  });
  scanner = step1.state;
  assert.equal(step1.isLaserAligned, true);
  assert.equal(step1.scanJustCompleted, false);

  const broken = stepPdaBarcodeScanner(scanner, {
    dtSeconds: 0.15,
    pdaRaised: true,
    pdaFree: true,
    targetBarcodeId: 'LH-03-888123',
    distanceToLabelM: 0.42,
    crosshairAngleErrorDeg: 4.0,
  });
  assert.equal(broken.state.alignedHoldSec, 0);
  assert.equal(broken.scanJustCompleted, false);

  const re1 = stepPdaBarcodeScanner(broken.state, {
    dtSeconds: 0.15,
    pdaRaised: true,
    pdaFree: true,
    targetBarcodeId: 'LH-03-888123',
    distanceToLabelM: 0.32,
    crosshairAngleErrorDeg: 3.0,
  });
  const re2 = stepPdaBarcodeScanner(re1.state, {
    dtSeconds: 0.16,
    pdaRaised: true,
    pdaFree: true,
    targetBarcodeId: 'LH-03-888123',
    distanceToLabelM: 0.32,
    crosshairAngleErrorDeg: 3.0,
  });
  assert.equal(re2.scanJustCompleted, true);
  assert.equal(re2.beepTriggered, true);
  assert.deepEqual(re2.state.completedScanIds, ['LH-03-888123']);
});

test('26. Drop-photo dry-zone verifier validates dry 採光罩 zone + parcel/house-plate framing and rejects rain exposure', () => {
  const canopyZone = { minX: 452, minZ: -18913, maxX: 458, maxZ: -18907 };

  const okPod = verifyDropPhotoDryZone({
    parcelPosition: { x: 455, y: 135.1, z: -18910 },
    parcelMoisturePct: 4,
    drySafeZone: canopyZone,
    isRaining: true,
    cameraPosition: { x: 455, y: 136.5, z: -18912.4 },
    cameraForward: { x: 0, y: -0.35, z: 0.93 },
    housePlatePosition: { x: 455.4, y: 136.2, z: -18909.8 },
  });
  assert.equal(okPod.verified, true);

  const rainFail = verifyDropPhotoDryZone({
    parcelPosition: { x: 461, y: 135.0, z: -18910 },
    parcelMoisturePct: 12,
    drySafeZone: canopyZone,
    isRaining: true,
    cameraPosition: { x: 461, y: 136.5, z: -18912.5 },
    cameraForward: { x: 0, y: -0.35, z: 0.93 },
    housePlatePosition: { x: 461.2, y: 136.2, z: -18909.8 },
  });
  assert.equal(rainFail.verified, false);
  assert.equal(rainFail.failureCode, 'exposed_rain_complaint');

  const noPlate = verifyDropPhotoDryZone({
    parcelPosition: { x: 455, y: 135.1, z: -18910 },
    parcelMoisturePct: 0,
    drySafeZone: canopyZone,
    isRaining: false,
    cameraPosition: { x: 455, y: 136.5, z: -18912.4 },
    cameraForward: { x: 0, y: -0.45, z: 0.89 },
    housePlatePosition: { x: 459.0, y: 137.0, z: -18913.0 },
  });
  assert.equal(noPlate.verified, false);
  assert.equal(noPlate.failureCode, 'house_plate_out_of_frame');
});
