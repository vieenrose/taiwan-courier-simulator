import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ALL_CONTRACT_KINDS,
  ALL_EAST_TAIWAN_DEPOT_IDS,
  ALL_EAST_TAIWAN_SURGE_EVENTS,
  ALL_FLEET_VEHICLE_TIERS,
  ALL_SAFE_PARODY_BRAND_IDS,
  ALL_VEHICLE_UPGRADE_IDS,
  CAREER_FLEET_CATALOG,
  CAREER_SANDBOX_FREE_SWITCH_DEFAULT,
  COLD_CHAIN_CERT_FEE_NTD,
  DRIVER_RANK_TITLES_ZHTW,
  DRIVER_RANK_XP_THRESHOLDS,
  EAST_TAIWAN_DEPOT_LIST,
  EAST_TAIWAN_DEPOTS,
  HEAVY_COE_RIG_ALLOWED,
  HEAVY_COE_RIG_COUNT,
  M3_PARODY_BRAND_META,
  SURGE_EVENT_TEMPLATES,
  VEHICLE_UPGRADE_CATALOG,
  acquireAndSelectCareerVehicle,
  advanceCareerCalendar,
  applyContractReputationDelta,
  applyRepair,
  assertZeroRealTrademarks,
  assertZeroRealTrademarksOrThrow,
  attemptReversePickup,
  canUnlockVehicleTier,
  certifyCareerColdChain,
  checkHoursOfServiceEligibility,
  createCargoHoldState,
  createDevHarnessFreeSwitchContext,
  createInitialCalendarState,
  createInitialCareerState,
  createInitialCarrierReputationMap,
  createInitialCodPouchState,
  createOwnedVehicleRecord,
  createStarterScooterRecord,
  depotSupportsTier,
  evaluatePreTripCheck,
  formatNtdZhTw,
  generateContractOffers,
  getActiveVehicle,
  getDepotById,
  getEffectiveVehicleCapacity,
  getReachableDepots,
  installUpgrade,
  isContractUnlocked,
  isPayoutBlockedByCod,
  issueColdChainCertification,
  listDepotsForCarrier,
  mulberry32,
  quoteMaintenanceRepair,
  reconcileCodAtDepot,
  recordCodCollection,
  repairActiveCareerVehicle,
  resolveAbsentRecipient,
  resolveCorridorRoute,
  resolveDriverRankFromXp,
  resolveSlaTierForReputation,
  rollShiftWeatherAndSurge,
  stepCareerEvent,
  tickVehicleWear,
  upgradeActiveCareerVehicle,
} from '../src/courier/m3/index.ts';

function collectStringsDeep(value, bucket = []) {
  if (typeof value === 'string') {
    bucket.push(value);
    return bucket;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectStringsDeep(item, bucket);
    }
    return bucket;
  }
  if (value !== null && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      collectStringsDeep(value[key], bucket);
    }
  }
  return bucket;
}

// ============================================================================
// 1. Brand Hygiene & Sanitizer Gate (Tests 1 - 4)
// ============================================================================

test('01. Brand sanitizer passes across all exported display strings, addresses, catalogs, and offers', () => {
  const strings = [];
  collectStringsDeep(EAST_TAIWAN_DEPOTS, strings);
  collectStringsDeep(M3_PARODY_BRAND_META, strings);
  collectStringsDeep(CAREER_FLEET_CATALOG, strings);
  collectStringsDeep(VEHICLE_UPGRADE_CATALOG, strings);
  collectStringsDeep(SURGE_EVENT_TEMPLATES, strings);
  collectStringsDeep(DRIVER_RANK_TITLES_ZHTW, strings);

  const summary = {
    dayIndex: 3,
    driverRank: 3,
    coldChainCertified: true,
    activeVehicleTier: 'TIER_2A_BOX_3T5',
    reputations: createInitialCarrierReputationMap(75),
  };
  for (const depotId of ALL_EAST_TAIWAN_DEPOT_IDS) {
    const offers = generateContractOffers(9001, summary, depotId, 6);
    collectStringsDeep(offers, strings);
  }

  const state0 = createInitialCareerState({ worldSeed: 4242 });
  const step1 = stepCareerEvent(state0, {
    type: 'SHIFT_STARTED',
    shiftId: 'SAN-01',
    depotId: 'HUALIEN_MEILUN',
    carrierId: 'lynx_home',
    plannedStops: 2,
    initialCargoKg: 10,
    initialCargoSlots: 3,
  });
  strings.push(step1.summaryZhTw);

  assert.ok(strings.length > 200);
  const scan = assertZeroRealTrademarks(strings);
  assert.equal(scan.ok, true);
  assert.equal(scan.violations.length, 0);
});

test('02. M2 literal alignment: 12 exact SafeParodyBrandId labels and zero heavy COE rigs', () => {
  assert.equal(HEAVY_COE_RIG_ALLOWED, false);
  assert.equal(HEAVY_COE_RIG_COUNT, 0);
  assert.equal(ALL_FLEET_VEHICLE_TIERS.length, 4);
  assert.equal(ALL_SAFE_PARODY_BRAND_IDS.length, 12);

  assert.equal(M3_PARODY_BRAND_META.lynx_home.labelZhTw, '山貓宅急送');
  assert.equal(M3_PARODY_BRAND_META.lynx_home.labelEn, 'LynxHome Express');
  assert.equal(M3_PARODY_BRAND_META.gull_way.labelZhTw, '台灣海鷗通');
  assert.equal(M3_PARODY_BRAND_META.wind_grid.labelZhTw, '竹風快運');
  assert.equal(M3_PARODY_BRAND_META.tung_jung.labelZhTw, '東榮貨運');
  assert.equal(M3_PARODY_BRAND_META.jupi_smartbox.labelZhTw, '橘皮智取店');
  assert.equal(M3_PARODY_BRAND_META.bobo_swift.labelZhTw, '波波購・波波速配');
  assert.equal(M3_PARODY_BRAND_META.pcfast_netdash.labelZhTw, 'PC快購 24h・網速配');
  assert.equal(M3_PARODY_BRAND_META.koowind.labelZhTw, '酷風購');
  assert.equal(M3_PARODY_BRAND_META.formosa_post.labelZhTw, '東華郵務 e郵櫃');
  assert.equal(M3_PARODY_BRAND_META.mart_8_12.labelZhTw, '8-TWELVE 便利通');
  assert.equal(M3_PARODY_BRAND_META.all_neighbor.labelZhTw, '全鄰超商');
  assert.equal(M3_PARODY_BRAND_META.lucky_haoke.labelZhTw, '來福好客超商');
});

test('03. Negative test: dynamically assembled forbidden corporate trademarks are caught', () => {
  const fromCodes = (...codes) => String.fromCharCode(...codes);
  const dynamicSamples = [
    `門市取件 ${fromCodes(0x0037, 0x002d, 0x0045, 0x004c, 0x0045, 0x0056, 0x0045, 0x004e)}`,
    `轉角 ${fromCodes(0x5168, 0x5bb6)} 便利店`,
    `冷鏈 ${fromCodes(0x9ed1, 0x8c93)}${fromCodes(0x5b85, 0x6025, 0x4fbf)}`,
    `幹線 ${fromCodes(0x65b0, 0x7af9, 0x7269, 0x6d41)}`,
    `貨運 ${fromCodes(0x5609, 0x91cc, 0x5927, 0x69ae)}`,
    `平台 ${fromCodes(0x8766, 0x76ae)} 店到店`,
    `郵箱 ${fromCodes(0x4e2d, 0x83ef, 0x90f5, 0x653f)} ${fromCodes(0x0069, 0x90f5, 0x7bb1)}`,
    `快遞 ${fromCodes(0x9806, 0x8c50)} 與 ${fromCodes(0x0053, 0x0046, 0x0020, 0x0045, 0x0078, 0x0070, 0x0072, 0x0065, 0x0073, 0x0073)}`,
    `底盤 ${fromCodes(0x0054, 0x006f, 0x0079, 0x006f, 0x0074, 0x0061)} / ${fromCodes(0x0048, 0x0069, 0x006e, 0x006f)} / ${fromCodes(0x0049, 0x0073, 0x0075, 0x007a, 0x0075)}`,
    `網購 ${fromCodes(0x006d, 0x006f, 0x006d, 0x006f)} 與 ${fromCodes(0x0050, 0x0043, 0x0068, 0x006f, 0x006d, 0x0065)}`,
  ];

  for (const badText of dynamicSamples) {
    const res = assertZeroRealTrademarks([badText]);
    assert.equal(res.ok, false, `Expected sanitizer to flag: ${badText}`);
    assert.ok(res.violations.length >= 1);
  }
});

test('04. assertZeroRealTrademarksOrThrow throws on violation and passes safe parody names', () => {
  assert.doesNotThrow(() => {
    assertZeroRealTrademarksOrThrow(['山貓宅急送', '橘皮智取店', '8-TWELVE 便利通']);
  });
  const forbidden = String.fromCharCode(0x0037, 0x002d, 0x0031, 0x0031);
  assert.throws(() => {
    assertZeroRealTrademarksOrThrow([`包裹送往 ${forbidden} 門市`]);
  }, /REAL_TRADEMARK_VIOLATION/);
});

// ============================================================================
// 2. East-Taiwan 7-Depot Topology & Corridor Routing (Tests 5 - 11)
// ============================================================================

test('05. All 7 authentic East-Taiwan hubs expose verified public street anchors', () => {
  assert.equal(EAST_TAIWAN_DEPOT_LIST.length, 7);
  assert.match(getDepotById('HUALIEN_MEILUN').streetAnchorZhTw, /美工九街5號/);
  assert.match(getDepotById('JIAN_ZHONGZHENG').streetAnchorZhTw, /南海十街142號/);
  assert.match(getDepotById('GUANGFU_SUGAR').streetAnchorZhTw, /中興路293號/);
  assert.match(getDepotById('RUISUI_STATION').streetAnchorZhTw, /中正南路一段120號/);
  assert.match(getDepotById('YULI_ZHONGSHAN').streetAnchorZhTw, /興國路一段150號/);
  assert.match(getDepotById('CHISHANG_FUXING').streetAnchorZhTw, /中山路201號/);
  assert.match(getDepotById('CHENGGONG_HARBOR').streetAnchorZhTw, /芝田路5之3號/);
});

test('06. getReachableDepots covers all 6 East-Taiwan trunk and mountain-pass highways', () => {
  const seenHighways = new Set();
  for (const depot of EAST_TAIWAN_DEPOT_LIST) {
    const neighbors = getReachableDepots(depot.depotId);
    assert.ok(neighbors.length >= 1);
    for (const edge of depot.connectedRoutes) {
      seenHighways.add(edge.primaryHighway);
      if (edge.washoutFallbackVia !== undefined) {
        seenHighways.add(edge.washoutFallbackVia.highway);
      }
    }
  }
  for (const hwy of [
    '台9線',
    '台11線',
    '台30線玉長公路',
    '193縣道',
    '花64瑞港公路',
    '台11甲光豐公路',
  ]) {
    assert.equal(seenHighways.has(hwy), true, `Missing highway ${hwy}`);
  }
});

test('07. Normal valley routing JIAN_ZHONGZHENG -> RUISUI_STATION uses 台9線 without detour', () => {
  const route = resolveCorridorRoute('JIAN_ZHONGZHENG', 'RUISUI_STATION', false);
  assert.notEqual(route, null);
  assert.deepEqual(route?.depotPath, [
    'JIAN_ZHONGZHENG',
    'GUANGFU_SUGAR',
    'RUISUI_STATION',
  ]);
  assert.deepEqual(route?.highwaysUsed, ['台9線']);
  assert.equal(route?.usedWashoutDetour, false);
  assert.equal(route?.totalDistanceKm, 60.4);
});

test('08. Washout routing switches 馬太鞍溪橋 corridor onto 193縣道 fallback', () => {
  const clearRoute = resolveCorridorRoute('JIAN_ZHONGZHENG', 'GUANGFU_SUGAR', false);
  const washoutRoute = resolveCorridorRoute('JIAN_ZHONGZHENG', 'GUANGFU_SUGAR', true);
  assert.notEqual(clearRoute, null);
  assert.notEqual(washoutRoute, null);
  assert.equal(washoutRoute?.usedWashoutDetour, true);
  assert.deepEqual(washoutRoute?.highwaysUsed, ['193縣道']);
  assert.ok((washoutRoute?.totalDistanceKm ?? 0) > (clearRoute?.totalDistanceKm ?? 0));
});

test('09. Cross-coastal mountain links resolve 台30線玉長公路 and 台11甲光豐公路 accurately', () => {
  const yuchang = resolveCorridorRoute('YULI_ZHONGSHAN', 'CHENGGONG_HARBOR', false);
  assert.notEqual(yuchang, null);
  assert.deepEqual(yuchang?.highwaysUsed, ['台30線玉長公路']);
  assert.equal(yuchang?.totalDistanceKm, 37.4);

  const sameOrigin = resolveCorridorRoute('YULI_ZHONGSHAN', 'YULI_ZHONGSHAN', false);
  assert.equal(sameOrigin?.totalDistanceKm, 0);
  assert.equal(sameOrigin?.segments.length, 0);
});

test('10. depotSupportsTier gates cold-chain dual-zone reefer and urban 125cc scooter docks', () => {
  assert.equal(depotSupportsTier('HUALIEN_MEILUN', 'TIER_2B_REEFER_DUAL'), true);
  assert.equal(depotSupportsTier('YULI_ZHONGSHAN', 'TIER_2B_REEFER_DUAL'), true);
  assert.equal(depotSupportsTier('CHENGGONG_HARBOR', 'TIER_2B_REEFER_DUAL'), true);
  assert.equal(depotSupportsTier('JIAN_ZHONGZHENG', 'TIER_2B_REEFER_DUAL'), false);
  assert.equal(depotSupportsTier('CHENGGONG_HARBOR', 'TIER_0_SCOOTER_125'), false);
  assert.equal(depotSupportsTier('JIAN_ZHONGZHENG', 'TIER_0_SCOOTER_125'), true);
});

test('11. listDepotsForCarrier covers every one of the 12 parody carriers', () => {
  for (const brandId of ALL_SAFE_PARODY_BRAND_IDS) {
    const depots = listDepotsForCarrier(brandId);
    assert.ok(depots.length >= 2, `Expected >=2 depots for ${brandId}`);
  }
});

// ============================================================================
// 3. Carrier Contracts & Reputation SLA Progression (Tests 12 - 16)
// ============================================================================

test('12. SLA tier thresholds map 0..100 reputation to BRONZE, SILVER, GOLD, PLATINUM', () => {
  assert.equal(resolveSlaTierForReputation(0), 'BRONZE');
  assert.equal(resolveSlaTierForReputation(39), 'BRONZE');
  assert.equal(resolveSlaTierForReputation(40), 'SILVER');
  assert.equal(resolveSlaTierForReputation(64), 'SILVER');
  assert.equal(resolveSlaTierForReputation(65), 'GOLD');
  assert.equal(resolveSlaTierForReputation(84), 'GOLD');
  assert.equal(resolveSlaTierForReputation(85), 'PLATINUM');
  assert.equal(resolveSlaTierForReputation(120), 'PLATINUM');
});

test('13. generateContractOffers is strictly deterministic per seed and depot', () => {
  const summary = {
    dayIndex: 2,
    driverRank: 2,
    coldChainCertified: false,
    activeVehicleTier: 'TIER_1_COMPACT_VAN',
    reputations: createInitialCarrierReputationMap(50),
  };
  const runA = generateContractOffers(778899, summary, 'YULI_ZHONGSHAN', 5);
  const runB = generateContractOffers(778899, summary, 'YULI_ZHONGSHAN', 5);
  const runC = generateContractOffers(112233, summary, 'YULI_ZHONGSHAN', 5);

  assert.deepEqual(runA, runB);
  assert.equal(runA.length, 5);
  assert.notDeepEqual(runA, runC);
  for (const offer of runA) {
    assert.ok(ALL_CONTRACT_KINDS.includes(offer.kind));
  }
});

test('14. applyContractReputationDelta promotes SLA tier on clean on-time shift', () => {
  const initial = createInitialCarrierReputationMap(37).lynx_home;
  assert.equal(initial.slaTier, 'BRONZE');

  const updated = applyContractReputationDelta(initial, {
    onTimeRatio01: 1.0,
    unauthorizedSkipCount: 0,
    coldChainBreach: false,
    parcelDamageCount: 0,
    completedAllStops: true,
  });

  assert.equal(updated.reputation, 44);
  assert.equal(updated.slaTier, 'SILVER');
  assert.equal(updated.completedContracts, 1);
  assert.equal(updated.breachCooldownShiftsRemaining, 0);
});

test('15. applyContractReputationDelta applies breach cooldown on cold-chain excursion and ticks down', () => {
  const goldRec = createInitialCarrierReputationMap(70).lynx_home;
  const breached = applyContractReputationDelta(goldRec, {
    onTimeRatio01: 0.85,
    unauthorizedSkipCount: 0,
    coldChainBreach: true,
    parcelDamageCount: 1,
    completedAllStops: true,
  });

  assert.ok(breached.reputation < goldRec.reputation);
  assert.equal(breached.breachCount, 1);
  assert.equal(breached.breachCooldownShiftsRemaining, 2);

  const ticked1 = applyContractReputationDelta(breached, {
    onTimeRatio01: 1,
    unauthorizedSkipCount: 0,
    coldChainBreach: false,
    parcelDamageCount: 0,
    completedAllStops: true,
    tickCooldownOnly: true,
  });
  assert.equal(ticked1.breachCooldownShiftsRemaining, 1);
});

test('16. isContractUnlocked checks cooldown, SLA tier, cold-chain cert, and vehicle tier', () => {
  const reps = createInitialCarrierReputationMap(50);
  const charterOffer = {
    contractId: 'TEST-CC-1',
    carrierId: 'lynx_home',
    originDepotId: 'CHENGGONG_HARBOR',
    destinationDepotId: 'YULI_ZHONGSHAN',
    kind: 'COLDCHAIN_CHARTER',
    requiredSlaTier: 'GOLD',
    requiredVehicleTiers: ['TIER_2B_REEFER_DUAL'],
    requiresColdChainCert: true,
    stopCount: 6,
    estimatedTotalWeightKg: 420,
    basePayoutNtd: 3600,
    slaBonusNtd: 800,
    breachPenaltyNtd: 1200,
    titleZhTw: '山貓宅急送｜冷鏈專車',
  };

  const lockedCheck = isContractUnlocked(charterOffer, {
    dayIndex: 4,
    driverRank: 2,
    coldChainCertified: false,
    activeVehicleTier: 'TIER_1_COMPACT_VAN',
    reputations: reps,
  });
  assert.equal(lockedCheck.unlocked, false);
  assert.ok(lockedCheck.blockReasons.includes('INSUFFICIENT_CARRIER_SLA_TIER'));
  assert.ok(lockedCheck.blockReasons.includes('COLD_CHAIN_CERT_REQUIRED'));
  assert.ok(lockedCheck.blockReasons.includes('INCOMPATIBLE_VEHICLE_TIER'));

  const goldReps = createInitialCarrierReputationMap(75);
  const unlockedCheck = isContractUnlocked(charterOffer, {
    dayIndex: 4,
    driverRank: 4,
    coldChainCertified: true,
    activeVehicleTier: 'TIER_2B_REEFER_DUAL',
    reputations: goldReps,
  });
  assert.equal(unlockedCheck.unlocked, true);
  assert.equal(unlockedCheck.blockReasons.length, 0);
});

// ============================================================================
// 4. Career Fleet Unlock Gating, Wear, Upgrades & Repairs (Tests 17 - 25)
// ============================================================================

test('17. Fleet payload kg and slot capacities match exact M3 tier table', () => {
  assert.equal(CAREER_FLEET_CATALOG.TIER_0_SCOOTER_125.maxPayloadKg, 28);
  assert.equal(CAREER_FLEET_CATALOG.TIER_0_SCOOTER_125.maxCargoSlots, 6);
  assert.equal(CAREER_FLEET_CATALOG.TIER_1_COMPACT_VAN.maxPayloadKg, 450);
  assert.equal(CAREER_FLEET_CATALOG.TIER_1_COMPACT_VAN.maxCargoSlots, 28);
  assert.equal(CAREER_FLEET_CATALOG.TIER_2A_BOX_3T5.maxPayloadKg, 1600);
  assert.equal(CAREER_FLEET_CATALOG.TIER_2A_BOX_3T5.maxCargoSlots, 90);
  assert.equal(CAREER_FLEET_CATALOG.TIER_2B_REEFER_DUAL.maxPayloadKg, 1350);
  assert.equal(CAREER_FLEET_CATALOG.TIER_2B_REEFER_DUAL.maxCargoSlots, 72);
});

test('18. Starter career mode defaults sandboxFreeSwitch=false and unlocks T0 at Meilun or Yuli', () => {
  assert.equal(CAREER_SANDBOX_FREE_SWITCH_DEFAULT, false);
  const sMeilun = createStarterScooterRecord('HUALIEN_MEILUN');
  const sYuli = createStarterScooterRecord('YULI_ZHONGSHAN');
  assert.equal(sMeilun.tier, 'TIER_0_SCOOTER_125');
  assert.equal(sYuli.assignedDepotId, 'YULI_ZHONGSHAN');

  const gate = canUnlockVehicleTier('TIER_0_SCOOTER_125', {
    driverRank: 1,
    bankrollNtd: 0,
    lynxHomeReputation: 0,
    coldChainCertified: false,
  });
  assert.equal(gate.allowed, true);
});

test('19. TIER_1_COMPACT_VAN requires driverRank >= 2 AND NT$ 18,000 deposit', () => {
  const rankBlocked = canUnlockVehicleTier('TIER_1_COMPACT_VAN', {
    driverRank: 1,
    bankrollNtd: 25000,
    lynxHomeReputation: 40,
    coldChainCertified: false,
  });
  assert.equal(rankBlocked.allowed, false);
  assert.ok(rankBlocked.blockReasons.includes('DRIVER_RANK_TOO_LOW'));

  const cashBlocked = canUnlockVehicleTier('TIER_1_COMPACT_VAN', {
    driverRank: 2,
    bankrollNtd: 17999,
    lynxHomeReputation: 40,
    coldChainCertified: false,
  });
  assert.equal(cashBlocked.allowed, false);
  assert.ok(cashBlocked.blockReasons.includes('INSUFFICIENT_DEPOSIT_NTD'));

  const unlocked = canUnlockVehicleTier('TIER_1_COMPACT_VAN', {
    driverRank: 2,
    bankrollNtd: 18000,
    lynxHomeReputation: 40,
    coldChainCertified: false,
  });
  assert.equal(unlocked.allowed, true);
  assert.equal(unlocked.requiredDepositNtd, 18000);
});

test('20. TIER_2A_BOX_3T5 requires driverRank >= 3 AND NT$ 45,000 deposit', () => {
  const rank2Blocked = canUnlockVehicleTier('TIER_2A_BOX_3T5', {
    driverRank: 2,
    bankrollNtd: 60000,
    lynxHomeReputation: 60,
    coldChainCertified: false,
  });
  assert.equal(rank2Blocked.allowed, false);

  const rank3ShortCash = canUnlockVehicleTier('TIER_2A_BOX_3T5', {
    driverRank: 3,
    bankrollNtd: 44900,
    lynxHomeReputation: 60,
    coldChainCertified: false,
  });
  assert.equal(rank3ShortCash.allowed, false);

  const rank3Ready = canUnlockVehicleTier('TIER_2A_BOX_3T5', {
    driverRank: 3,
    bankrollNtd: 45000,
    lynxHomeReputation: 60,
    coldChainCertified: false,
  });
  assert.equal(rank3Ready.allowed, true);
});

test('21. TIER_2B_REEFER_DUAL requires lynx_home rep >= 75, coldChainCertified, and NT$ 68,000 (dev harness override isolated)', () => {
  const noRep = canUnlockVehicleTier('TIER_2B_REEFER_DUAL', {
    driverRank: 4,
    bankrollNtd: 80000,
    lynxHomeReputation: 74,
    coldChainCertified: true,
  });
  assert.equal(noRep.allowed, false);
  assert.ok(noRep.blockReasons.includes('LYNX_HOME_REPUTATION_BELOW_75'));

  const noCert = canUnlockVehicleTier('TIER_2B_REEFER_DUAL', {
    driverRank: 4,
    bankrollNtd: 80000,
    lynxHomeReputation: 80,
    coldChainCertified: false,
  });
  assert.equal(noCert.allowed, false);
  assert.ok(noCert.blockReasons.includes('COLD_CHAIN_CERTIFICATION_REQUIRED'));

  const fullUnlock = canUnlockVehicleTier('TIER_2B_REEFER_DUAL', {
    driverRank: 3,
    bankrollNtd: 68000,
    lynxHomeReputation: 75,
    coldChainCertified: true,
  });
  assert.equal(fullUnlock.allowed, true);

  const devCtx = createDevHarnessFreeSwitchContext();
  assert.equal(canUnlockVehicleTier('TIER_2B_REEFER_DUAL', devCtx).allowed, true);
});

test('22. tickVehicleWear degrades health and evaluatePreTripCheck triggers exact 0.25 / 0.30 / 0.40 warnings', () => {
  const reefer = createOwnedVehicleRecord({
    vehicleUid: 'V-2B-01',
    tier: 'TIER_2B_REEFER_DUAL',
    ownershipMode: 'OWNED_FINANCED',
    plateNumber: 'KLC-2088',
    assignedDepotId: 'CHENGGONG_HARBOR',
  });

  const worn = tickVehicleWear(reefer, {
    distanceKm: 420,
    wetRatio01: 0.85,
    crosswindMultiplier: 1.8,
    tailLiftCycles: 95,
    reeferActiveHours: 14,
    curbStrikes: 2,
  });

  assert.equal(worn.odometerKm, 420);
  assert.ok(worn.tireHealth01 < 0.25);
  assert.ok(worn.tailLiftSealHealth01 < 0.3);
  assert.ok(worn.reeferChargeHealth01 < 0.4);

  const check = evaluatePreTripCheck(worn);
  assert.equal(check.wetSlipWarning, true);
  assert.equal(check.tailLiftJamRisk, true);
  assert.equal(check.coolingDriftWarning, true);
  assert.ok(check.warnings.includes('WET_SLIP_TIRE_WARNING'));
  assert.ok(check.warnings.includes('TAIL_LIFT_JAM_RISK'));
  assert.ok(check.warnings.includes('REEFER_COOLING_DRIFT_WARNING'));
});

test('23. All 5 upgrades install cleanly on compatible tiers and apply mechanical modifiers', () => {
  assert.equal(ALL_VEHICLE_UPGRADE_IDS.length, 5);

  let scooter = createStarterScooterRecord('HUALIEN_MEILUN');
  const linerRes = installUpgrade(scooter, 'SCOOTER_THERMAL_LINER', 5000);
  assert.equal(linerRes.ok, true);
  scooter = linerRes.vehicle;
  assert.equal(getEffectiveVehicleCapacity(scooter).maxPayloadKg, 30);

  const wetTiresRes = installUpgrade(scooter, 'TYPHOON_WET_COMPOUND_TIRES', 12000);
  assert.equal(wetTiresRes.ok, true);

  const stockWorn = tickVehicleWear(createStarterScooterRecord('HUALIEN_MEILUN'), {
    distanceKm: 100,
    wetRatio01: 0.8,
  });
  const upgradedWorn = tickVehicleWear(wetTiresRes.vehicle, {
    distanceKm: 100,
    wetRatio01: 0.8,
  });
  assert.ok(upgradedWorn.tireHealth01 > stockWorn.tireHealth01);

  const reefer = createOwnedVehicleRecord({
    vehicleUid: 'V-2B-UPG',
    tier: 'TIER_2B_REEFER_DUAL',
    ownershipMode: 'OWNED_PAID',
    plateNumber: 'KLC-2099',
    assignedDepotId: 'YULI_ZHONGSHAN',
  });
  assert.equal(installUpgrade(reefer, 'HEAVY_DUTY_PVC_CURTAIN', 10000).ok, true);
  assert.equal(installUpgrade(reefer, 'FOLDING_ALUMINUM_DOLLY', 10000).ok, true);
  assert.equal(installUpgrade(reefer, 'FAST_SCAN_RING_PDA', 10000).ok, true);
});

test('24. installUpgrade rejects incompatible tier, duplicate installation, and insufficient funds', () => {
  const scooter = createStarterScooterRecord('HUALIEN_MEILUN');
  const wrongTier = installUpgrade(scooter, 'HEAVY_DUTY_PVC_CURTAIN', 20000);
  assert.equal(wrongTier.ok, false);
  assert.equal(wrongTier.errorCode, 'UPGRADE_INCOMPATIBLE_WITH_TIER');

  const noCash = installUpgrade(scooter, 'SCOOTER_THERMAL_LINER', 500);
  assert.equal(noCash.ok, false);
  assert.equal(noCash.errorCode, 'INSUFFICIENT_FUNDS_FOR_UPGRADE');

  const installed = installUpgrade(scooter, 'SCOOTER_THERMAL_LINER', 5000);
  const dup = installUpgrade(installed.vehicle, 'SCOOTER_THERMAL_LINER', 5000);
  assert.equal(dup.ok, false);
  assert.equal(dup.errorCode, 'UPGRADE_ALREADY_INSTALLED');
});

test('25. quoteMaintenanceRepair and applyRepair restore health to 1.0 and enforce bankroll', () => {
  const van = tickVehicleWear(
    createOwnedVehicleRecord({
      vehicleUid: 'V-1-REP',
      tier: 'TIER_1_COMPACT_VAN',
      ownershipMode: 'OWNED_FINANCED',
      plateNumber: 'BVA-5518',
      assignedDepotId: 'HUALIEN_MEILUN',
    }),
    { distanceKm: 180, wetRatio01: 0.5, curbStrikes: 1 },
  );

  const quote = quoteMaintenanceRepair(van);
  assert.ok(quote.totalRepairNtd > 0);

  const failed = applyRepair(van, quote.totalRepairNtd - 1);
  assert.equal(failed.ok, false);
  assert.equal(failed.errorCode, 'INSUFFICIENT_FUNDS_FOR_REPAIR');

  const repaired = applyRepair(van, quote.totalRepairNtd + 500);
  assert.equal(repaired.ok, true);
  assert.equal(repaired.remainingBankrollNtd, 500);
  assert.equal(repaired.vehicle.tireHealth01, 1.0);
  assert.equal(repaired.vehicle.brakeHealth01, 1.0);
});

// ============================================================================
// 5. COD Pouch, Absent Recipient & Reverse-Pickup Exceptions (Tests 26 - 34)
// ============================================================================

test('26. COD cash pouch collecting NT$ 4,250 across 3 stops blocks shift payout', () => {
  let pouch = createInitialCodPouchState(1000);
  assert.equal(isPayoutBlockedByCod(pouch), false);

  const c1 = recordCodCollection(pouch, 1200);
  const c2 = recordCodCollection(c1.pouch, 1650);
  const c3 = recordCodCollection(c2.pouch, 1400);
  pouch = c3.pouch;

  assert.equal(pouch.collectedCashNtd, 4250);
  assert.equal(pouch.expectedRemittanceNtd, 4250);
  assert.equal(pouch.changeFloatNtd, 1000);
  assert.equal(isPayoutBlockedByCod(pouch), true);
});

test('27. Partial COD remittance stays blocked until full NT$ 4,250 reconciles to 0 discrepancy', () => {
  let pouch = createInitialCodPouchState(1000);
  pouch = recordCodCollection(pouch, 1200).pouch;
  pouch = recordCodCollection(pouch, 1650).pouch;
  pouch = recordCodCollection(pouch, 1400).pouch;

  const partial = reconcileCodAtDepot(pouch, 3000);
  assert.equal(partial.ok, true);
  assert.equal(partial.discrepancyNtd, -1250);
  assert.equal(partial.payoutBlocked, true);
  assert.equal(isPayoutBlockedByCod(partial.pouch), true);

  const settled = reconcileCodAtDepot(partial.pouch, 1250);
  assert.equal(settled.ok, true);
  assert.equal(settled.discrepancyNtd, 0);
  assert.equal(settled.payoutBlocked, false);
  assert.equal(isPayoutBlockedByCod(settled.pouch), false);
});

test('28. Over-remittance cash discrepancy keeps COD payout blocked', () => {
  const pouch = recordCodCollection(createInitialCodPouchState(1000), 1500).pouch;
  const over = reconcileCodAtDepot(pouch, 1600);
  assert.equal(over.discrepancyNtd, 100);
  assert.equal(over.payoutBlocked, true);
  assert.equal(isPayoutBlockedByCod(over.pouch), true);
});

test('29. Reverse pickup: 14 kg 瑞穗文旦 return on TIER_0_SCOOTER_125 with <14 kg free returns CARGO_FULL', () => {
  const cargo = createCargoHoldState({
    maxPayloadKg: 28,
    maxCargoSlots: 6,
    initialWeightKg: 18,
    initialUsedSlots: 3,
  });

  const pomeloTicket = {
    returnId: 'RET-POMELO-01',
    stopId: 'STOP-RUISUI-08',
    carrierId: 'tung_jung',
    itemLabelZhTw: '瑞穗文旦禮盒退件',
    weightKg: 14,
    slotUnits: 2,
    expectedBarcode: 'TW-RS-889901',
    scannedBarcode: 'TW-RS-889901',
    pickupFeeNtd: 95,
  };

  const attempt = attemptReversePickup(cargo, pomeloTicket);
  assert.equal(attempt.ok, false);
  assert.equal(attempt.reason, 'CARGO_FULL');
  assert.equal(attempt.cargoState.currentWeightKg, 18);
});

test('30. Reverse pickup succeeds when scooter has >=14 kg free and verifies barcode & duplicate IDs', () => {
  const cargo = createCargoHoldState({
    maxPayloadKg: 28,
    maxCargoSlots: 6,
    initialWeightKg: 10,
    initialUsedSlots: 2,
  });

  const badScan = attemptReversePickup(cargo, {
    returnId: 'RET-POMELO-02',
    stopId: 'STOP-RUISUI-09',
    carrierId: 'tung_jung',
    itemLabelZhTw: '瑞穗文旦禮盒退件',
    weightKg: 14,
    slotUnits: 2,
    expectedBarcode: 'TW-RS-889902',
    scannedBarcode: 'WRONG-CODE',
    pickupFeeNtd: 95,
  });
  assert.equal(badScan.ok, false);
  assert.equal(badScan.reason, 'BARCODE_MISMATCH');

  const goodTicket = {
    returnId: 'RET-POMELO-02',
    stopId: 'STOP-RUISUI-09',
    carrierId: 'tung_jung',
    itemLabelZhTw: '瑞穗文旦禮盒退件',
    weightKg: 14,
    slotUnits: 2,
    expectedBarcode: 'TW-RS-889902',
    scannedBarcode: 'TW-RS-889902',
    pickupFeeNtd: 95,
  };
  const accepted = attemptReversePickup(cargo, goodTicket);
  assert.equal(accepted.ok, true);
  assert.equal(accepted.barcodeVerified, true);
  assert.equal(accepted.cargoState.currentWeightKg, 24);
  assert.equal(accepted.remainingWeightKg, 4);

  const duplicate = attemptReversePickup(accepted.cargoState, goodTicket);
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.reason, 'DUPLICATE_RETURN_TICKET');
});

test('31. Absent recipient: <2 phone call attempts incurs unauthorized-skip SLA and reputation penalty', () => {
  const skipped = resolveAbsentRecipient({
    stopId: 'STOP-HL-03',
    carrierId: 'lynx_home',
    action: 'RETURN_TO_DEPOT_HOLD',
    callAttempts: 1,
    isGuardedStop: false,
    hasSmsConsentToken: false,
    baseDeliveryFeeNtd: 70,
  });

  assert.equal(skipped.ok, true);
  assert.equal(skipped.unauthorizedSkipPenalty, true);
  assert.equal(skipped.carrierRepPreserved, false);
  assert.ok(skipped.reputationDelta < 0);
  assert.equal(skipped.slaCredit01, 0);
});

test('32. Absent recipient: >=2 calls + BUILDING_GUARD_DROP at guarded 6F 華廈 preserves 100% carrier rep', () => {
  const guarded = resolveAbsentRecipient({
    stopId: 'STOP-JIAN-6F',
    carrierId: 'lynx_home',
    action: 'BUILDING_GUARD_DROP',
    callAttempts: 2,
    isGuardedStop: true,
    hasSmsConsentToken: false,
    baseDeliveryFeeNtd: 75,
  });

  assert.equal(guarded.ok, true);
  assert.equal(guarded.unauthorizedSkipPenalty, false);
  assert.equal(guarded.carrierRepPreserved, true);
  assert.equal(guarded.reputationDelta, 0);
  assert.equal(guarded.slaCredit01, 1.0);
  assert.equal(guarded.earnedDeliveryFeeNtd, 75);
});

test('33. Absent recipient rejects guard drop at unguarded stop and redirect without SMS consent token', () => {
  const unguarded = resolveAbsentRecipient({
    stopId: 'STOP-TOUTIAN-1',
    carrierId: 'gull_way',
    action: 'BUILDING_GUARD_DROP',
    callAttempts: 3,
    isGuardedStop: false,
    hasSmsConsentToken: false,
    baseDeliveryFeeNtd: 65,
  });
  assert.equal(unguarded.ok, false);
  assert.equal(unguarded.errorCode, 'GUARD_DROP_NOT_ALLOWED_UNGUARDED_STOP');

  const noSms = resolveAbsentRecipient({
    stopId: 'STOP-TOUTIAN-2',
    carrierId: 'jupi_smartbox',
    action: 'LOCKER_OR_CVS_REDIRECT',
    callAttempts: 2,
    isGuardedStop: false,
    hasSmsConsentToken: false,
    baseDeliveryFeeNtd: 65,
  });
  assert.equal(noSms.ok, false);
  assert.equal(noSms.errorCode, 'REDIRECT_REQUIRES_SMS_CONSENT_TOKEN');

  const withSms = resolveAbsentRecipient({
    stopId: 'STOP-TOUTIAN-2',
    carrierId: 'jupi_smartbox',
    action: 'LOCKER_OR_CVS_REDIRECT',
    callAttempts: 2,
    isGuardedStop: false,
    hasSmsConsentToken: true,
    baseDeliveryFeeNtd: 65,
  });
  assert.equal(withSms.ok, true);
  assert.equal(withSms.carrierRepPreserved, true);
});

test('34. Absent recipient SCHEDULE_REDELIVERY_WAVE and RETURN_TO_DEPOT_HOLD protect SLA at >=2 calls', () => {
  const redel = resolveAbsentRecipient({
    stopId: 'STOP-GF-04',
    carrierId: 'gull_way',
    action: 'SCHEDULE_REDELIVERY_WAVE',
    callAttempts: 2,
    isGuardedStop: false,
    hasSmsConsentToken: false,
    baseDeliveryFeeNtd: 68,
    currentWave: 'MORNING',
  });
  assert.equal(redel.ok, true);
  assert.equal(redel.carrierRepPreserved, true);
  assert.equal(redel.redeliveryTicket?.scheduledSlot, 'AFTERNOON');

  const depotHold = resolveAbsentRecipient({
    stopId: 'STOP-GF-05',
    carrierId: 'gull_way',
    action: 'RETURN_TO_DEPOT_HOLD',
    callAttempts: 2,
    isGuardedStop: false,
    hasSmsConsentToken: false,
    baseDeliveryFeeNtd: 68,
  });
  assert.equal(depotHold.ok, true);
  assert.equal(depotHold.earnedDeliveryFeeNtd, 0);
  assert.equal(depotHold.depotHoldLogged, true);
  assert.equal(depotHold.carrierRepPreserved, true);
  assert.equal(depotHold.slaCredit01, 1.0);
});

// ============================================================================
// 6. Seeded Weather/Surge Director & NTD Ledger Formatting (Tests 35 - 39)
// ============================================================================

test('35. mulberry32 PRNG is pure, bounded in [0, 1), and deterministic', () => {
  const rng1 = mulberry32(13579);
  const rng2 = mulberry32(13579);
  const seq1 = Array.from({ length: 12 }, () => rng1());
  const seq2 = Array.from({ length: 12 }, () => rng2());
  assert.deepEqual(seq1, seq2);
  for (const x of seq1) {
    assert.ok(x >= 0 && x < 1);
  }
});

test('36. rollShiftWeatherAndSurge deterministically produces all 6 EastTaiwanSurgeEvent types', () => {
  const seen = new Set();
  const corridors = ['TA9_RIFT_VALLEY', 'TA11_COASTAL', 'TA30_YUCHANG_CROSS'];
  const waves = ['MORNING', 'AFTERNOON', 'EVENING'];

  for (let day = 1; day <= 30; day += 1) {
    for (const corridor of corridors) {
      for (const wave of waves) {
        const p1 = rollShiftWeatherAndSurge(202603, day, corridor, wave);
        const p2 = rollShiftWeatherAndSurge(202603, day, corridor, wave);
        assert.deepEqual(p1, p2);
        seen.add(p1.surgeEvent);

        if (p1.surgeEvent === 'MATAAN_BRIDGE_WASHOUT_193') {
          assert.equal(p1.requiresWashoutDetour, true);
        }
        if (p1.surgeEvent === 'CHENGGONG_SASHIMI_EXPRESS') {
          assert.equal(p1.coldChainStrictZeroDrift, true);
        }
      }
    }
  }

  for (const ev of ALL_EAST_TAIWAN_SURGE_EVENTS) {
    assert.equal(seen.has(ev), true, `Expected surge roll to cover ${ev}`);
  }
});

test('37. formatNtdZhTw formats 0, 1300, 1740, -500, and 1250000 deterministically', () => {
  assert.equal(formatNtdZhTw(0), 'NT$ 0');
  assert.equal(formatNtdZhTw(1300), 'NT$ 1,300');
  assert.equal(formatNtdZhTw(1740), 'NT$ 1,740');
  assert.equal(formatNtdZhTw(-500), '-NT$ 500');
  assert.equal(formatNtdZhTw(1250000), 'NT$ 1,250,000');
});

test('38. Calendar wave progression restores stamina overnight and enforces maxShiftHours cap', () => {
  let cal = createInitialCalendarState(10);
  assert.equal(cal.dayIndex, 1);
  assert.equal(cal.wave, 'MORNING');

  cal = advanceCareerCalendar(cal, 4.5);
  assert.equal(cal.wave, 'AFTERNOON');
  assert.equal(cal.hoursWorkedToday, 4.5);

  cal = advanceCareerCalendar(cal, 4.0);
  assert.equal(cal.wave, 'EVENING');
  assert.equal(cal.hoursWorkedToday, 8.5);

  const hosBlocked = checkHoursOfServiceEligibility(cal, 2.5);
  assert.equal(hosBlocked.allowed, false);
  assert.equal(hosBlocked.errorCode, 'HOURS_OF_SERVICE_EXCEEDED');

  cal = advanceCareerCalendar(cal, 1.5);
  assert.equal(cal.dayIndex, 2);
  assert.equal(cal.wave, 'MORNING');
  assert.equal(cal.hoursWorkedToday, 0);
  assert.equal(cal.stamina01, 1.0);
});

test('39. Cold-chain certification gates on Rank >= 2 and NT$ 3,200 exam fee', () => {
  assert.equal(
    issueColdChainCertification({
      driverRank: 1,
      bankrollNtd: 10000,
      alreadyCertified: false,
    }).ok,
    false,
  );
  assert.equal(
    issueColdChainCertification({
      driverRank: 2,
      bankrollNtd: 2000,
      alreadyCertified: false,
    }).ok,
    false,
  );
  const okCert = issueColdChainCertification({
    driverRank: 2,
    bankrollNtd: 5000,
    alreadyCertified: false,
  });
  assert.equal(okCert.ok, true);
  assert.equal(okCert.coldChainCertified, true);
  assert.equal(okCert.bankrollNtd, 5000 - COLD_CHAIN_CERT_FEE_NTD);
});

// ============================================================================
// 7. End-to-End stepCareerEvent Multi-Shift Reducer Campaign (Tests 40 - 46)
// ============================================================================

test('40. createInitialCareerState initializes pure immutable Rank 1 T0 scooter state', () => {
  const s = createInitialCareerState({
    worldSeed: 888,
    startingDepotId: 'YULI_ZHONGSHAN',
    startingBankrollNtd: 6000,
  });
  assert.equal(s.currentDepotId, 'YULI_ZHONGSHAN');
  assert.equal(s.driverRank, 1);
  assert.equal(s.sandboxFreeSwitch, false);
  assert.equal(getActiveVehicle(s).tier, 'TIER_0_SCOOTER_125');
  assert.equal(resolveDriverRankFromXp(DRIVER_RANK_XP_THRESHOLDS[3]), 3);
});

test('41. End-to-end COD hold: NT$ 4,250 across 3 COD stops freezes shift net payout until remitted', () => {
  const s0 = createInitialCareerState({ worldSeed: 5150, startingBankrollNtd: 5000 });
  let res = stepCareerEvent(s0, {
    type: 'SHIFT_STARTED',
    shiftId: 'SHIFT-COD-1',
    depotId: 'HUALIEN_MEILUN',
    carrierId: 'lynx_home',
    plannedStops: 3,
    initialCargoKg: 9,
    initialCargoSlots: 3,
    slaBonusNtd: 300,
  });
  assert.equal(res.ok, true);

  const codStops = [1200, 1650, 1400];
  for (let i = 0; i < codStops.length; i += 1) {
    res = stepCareerEvent(res.state, {
      type: 'STOP_HANDOFF_COMPLETED',
      stopId: `COD-STOP-${i + 1}`,
      serviceType: 'COD_CASH',
      parcelWeightKg: 3,
      parcelSlots: 1,
      feeNtd: 350,
      onTime: true,
      codAmountNtd: codStops[i],
    });
    assert.equal(res.ok, true);
  }

  assert.equal(res.state.codPouch.expectedRemittanceNtd, 4250);

  const settled = stepCareerEvent(res.state, { type: 'SHIFT_SETTLED', actualShiftHours: 3 });
  assert.equal(settled.ok, true);
  assert.equal(settled.state.bankrollNtd, 5000);
  assert.ok(settled.state.codHeldPayoutNtd > 0);
  assert.equal(settled.state.codPouch.unremittedShiftCount, 1);

  const partialRemit = stepCareerEvent(settled.state, {
    type: 'COD_REMITTED_AT_DEPOT',
    remittedAmountNtd: 2250,
  });
  assert.equal(partialRemit.ok, true);
  assert.equal(partialRemit.state.bankrollNtd, 5000);
  assert.ok(partialRemit.state.codHeldPayoutNtd > 0);

  const finalRemit = stepCareerEvent(partialRemit.state, {
    type: 'COD_REMITTED_AT_DEPOT',
    remittedAmountNtd: 2000,
  });
  assert.equal(finalRemit.ok, true);
  assert.equal(finalRemit.state.codHeldPayoutNtd, 0);
  assert.ok(finalRemit.state.bankrollNtd > 5000);
});

test('42. Reducer handles RECIPIENT_ABSENT_LOGGED and RETURN_PARCEL_PICKED_UP capacity transitions', () => {
  let state = createInitialCareerState({ worldSeed: 77 });
  state = stepCareerEvent(state, {
    type: 'SHIFT_STARTED',
    shiftId: 'SHIFT-EXC-1',
    depotId: 'RUISUI_STATION',
    carrierId: 'tung_jung',
    plannedStops: 3,
    initialCargoKg: 20,
    initialCargoSlots: 4,
  }).state;

  const returnTicket = {
    returnId: 'RET-RS-99',
    stopId: 'RS-STOP-RET',
    carrierId: 'tung_jung',
    itemLabelZhTw: '瑞穗文旦14公斤退貨箱',
    weightKg: 14,
    slotUnits: 2,
    expectedBarcode: 'BC-9900',
    scannedBarcode: 'BC-9900',
    pickupFeeNtd: 120,
  };

  const fullTry = stepCareerEvent(state, {
    type: 'RETURN_PARCEL_PICKED_UP',
    ticket: returnTicket,
  });
  assert.equal(fullTry.ok, false);
  assert.equal(fullTry.errorCode, 'CARGO_FULL');

  const dropRes = stepCareerEvent(state, {
    type: 'STOP_HANDOFF_COMPLETED',
    stopId: 'RS-STOP-1',
    serviceType: 'DOORSTEP_SIGN',
    parcelWeightKg: 10,
    parcelSlots: 2,
    feeNtd: 220,
    onTime: true,
  });
  assert.equal(dropRes.ok, true);

  const absentRes = stepCareerEvent(dropRes.state, {
    type: 'RECIPIENT_ABSENT_LOGGED',
    stopId: 'RS-STOP-2',
    action: 'BUILDING_GUARD_DROP',
    callAttempts: 2,
    isGuardedStop: true,
    hasSmsConsentToken: false,
    parcelWeightKg: 5,
    parcelSlots: 1,
    baseFeeNtd: 180,
  });
  assert.equal(absentRes.ok, true);

  const okPickup = stepCareerEvent(absentRes.state, {
    type: 'RETURN_PARCEL_PICKED_UP',
    ticket: returnTicket,
  });
  assert.equal(okPickup.ok, true);
  assert.equal(okPickup.state.activeShift?.cargo.currentWeightKg, 19);
});

test('43. Reducer handles ROUTE_HAZARD_TRIGGERED and VEHICLE_WEAR_TICK deductions at settlement', () => {
  let state = createInitialCareerState({ worldSeed: 909, startingBankrollNtd: 8000 });
  state = stepCareerEvent(state, {
    type: 'SHIFT_STARTED',
    shiftId: 'SHIFT-HAZ-1',
    depotId: 'JIAN_ZHONGZHENG',
    destinationDepotId: 'GUANGFU_SUGAR',
    carrierId: 'gull_way',
    plannedStops: 1,
    initialCargoKg: 8,
    initialCargoSlots: 2,
  }).state;

  state = stepCareerEvent(state, {
    type: 'ROUTE_HAZARD_TRIGGERED',
    hazardKind: 'CURB_PARKING_FINE',
    fineNtd: 900,
  }).state;

  state = stepCareerEvent(state, {
    type: 'ROUTE_HAZARD_TRIGGERED',
    hazardKind: 'WASHOUT_DETOUR_REROUTE',
  }).state;
  assert.equal(state.activeShift?.resolvedRoute?.usedWashoutDetour, true);

  state = stepCareerEvent(state, {
    type: 'VEHICLE_WEAR_TICK',
    distanceKm: 25,
    curbStrikes: 1,
  }).state;
  assert.ok(getActiveVehicle(state).tireHealth01 < 1.0);

  state = stepCareerEvent(state, {
    type: 'STOP_HANDOFF_COMPLETED',
    stopId: 'GF-1',
    serviceType: 'SMART_LOCKER',
    parcelWeightKg: 8,
    parcelSlots: 2,
    feeNtd: 1800,
    onTime: true,
  }).state;

  const settled = stepCareerEvent(state, { type: 'SHIFT_SETTLED' });
  assert.equal(settled.ok, true);
  const lastEntry = settled.state.ledgerHistory[0];
  assert.equal(lastEntry?.curbViolationDeductionNtd, 900);
  assert.equal(settled.state.currentDepotId, 'GUANGFU_SUGAR');
});

test('44. Multi-shift career campaign ranks up to Rank 2 and acquires TIER_1_COMPACT_VAN + upgrade + repair', () => {
  let state = createInitialCareerState({
    worldSeed: 202612,
    startingDepotId: 'HUALIEN_MEILUN',
    startingBankrollNtd: 17500,
  });

  const earlyVanTry = acquireAndSelectCareerVehicle(state, {
    tier: 'TIER_1_COMPACT_VAN',
    ownershipMode: 'OWNED_FINANCED',
    plateNumber: 'BVA-8810',
  });
  assert.equal(earlyVanTry.ok, false);
  assert.equal(earlyVanTry.errorCode, 'DRIVER_RANK_TOO_LOW');

  for (let shiftIdx = 1; shiftIdx <= 2; shiftIdx += 1) {
    state = stepCareerEvent(state, {
      type: 'SHIFT_STARTED',
      shiftId: `CAMP-S${shiftIdx}`,
      depotId: 'HUALIEN_MEILUN',
      carrierId: 'lynx_home',
      plannedStops: 5,
      initialCargoKg: 20,
      initialCargoSlots: 5,
      slaBonusNtd: 450,
    }).state;

    for (let stop = 1; stop <= 5; stop += 1) {
      state = stepCareerEvent(state, {
        type: 'STOP_HANDOFF_COMPLETED',
        stopId: `S${shiftIdx}-P${stop}`,
        serviceType: 'DOORSTEP_SIGN',
        parcelWeightKg: 4,
        parcelSlots: 1,
        feeNtd: 480,
        onTime: true,
      }).state;
    }

    state = stepCareerEvent(state, {
      type: 'VEHICLE_WEAR_TICK',
      distanceKm: 18,
    }).state;

    state = stepCareerEvent(state, {
      type: 'SHIFT_SETTLED',
      actualShiftHours: 3.0,
    }).state;
  }

  assert.ok(state.driverRank >= 2);
  assert.ok(state.bankrollNtd >= 18000);

  const vanPurchase = acquireAndSelectCareerVehicle(state, {
    tier: 'TIER_1_COMPACT_VAN',
    ownershipMode: 'OWNED_FINANCED',
    plateNumber: 'BVA-8810',
  });
  assert.equal(vanPurchase.ok, true);
  state = vanPurchase.state;
  assert.equal(getActiveVehicle(state).tier, 'TIER_1_COMPACT_VAN');

  state = stepCareerEvent(state, {
    type: 'VEHICLE_WEAR_TICK',
    distanceKm: 40,
  }).state;

  const upg = upgradeActiveCareerVehicle(state, 'FOLDING_ALUMINUM_DOLLY');
  assert.equal(upg.ok, true);
  state = upg.state;

  const rep = repairActiveCareerVehicle(state);
  assert.equal(rep.ok, true);
  assert.equal(getActiveVehicle(rep.state).tireHealth01, 1.0);
});

test('45. Cold-chain career unlock acquires TIER_2B_REEFER_DUAL and runs CHENGGONG_HARBOR sashimi route', () => {
  let state = createInitialCareerState({
    worldSeed: 3030,
    startingDepotId: 'YULI_ZHONGSHAN',
    startingBankrollNtd: 85000,
    startingXp: 1200,
    startingReputation: 78,
  });

  const certRes = certifyCareerColdChain(state);
  assert.equal(certRes.ok, true);
  state = certRes.state;
  assert.equal(state.coldChainCertified, true);

  const reeferRes = acquireAndSelectCareerVehicle(state, {
    tier: 'TIER_2B_REEFER_DUAL',
    ownershipMode: 'OWNED_FINANCED',
    plateNumber: 'KLC-2088',
  });
  assert.equal(reeferRes.ok, true);
  state = reeferRes.state;

  const startRes = stepCareerEvent(state, {
    type: 'SHIFT_STARTED',
    shiftId: 'REEFER-CG-01',
    depotId: 'YULI_ZHONGSHAN',
    destinationDepotId: 'CHENGGONG_HARBOR',
    carrierId: 'lynx_home',
    contractKind: 'COLDCHAIN_CHARTER',
    plannedStops: 2,
    initialCargoKg: 620,
    initialCargoSlots: 24,
  });
  assert.equal(startRes.ok, true);
  assert.deepEqual(startRes.state.activeShift?.resolvedRoute?.highwaysUsed, [
    '台30線玉長公路',
  ]);
});

test('46. Reducer rejects out-of-order events and unsupported depot docks without mutating state', () => {
  const s0 = createInitialCareerState({ worldSeed: 123 });

  const noShiftStop = stepCareerEvent(s0, {
    type: 'STOP_HANDOFF_COMPLETED',
    stopId: 'X1',
    serviceType: 'DOORSTEP_SIGN',
    parcelWeightKg: 1,
    parcelSlots: 1,
    feeNtd: 50,
    onTime: true,
  });
  assert.equal(noShiftStop.ok, false);
  assert.equal(noShiftStop.errorCode, 'NO_ACTIVE_SHIFT');
  assert.equal(noShiftStop.state, s0);

  const badDock = stepCareerEvent(s0, {
    type: 'SHIFT_STARTED',
    shiftId: 'BAD-DOCK',
    depotId: 'CHENGGONG_HARBOR',
    carrierId: 'lynx_home',
    plannedStops: 2,
    initialCargoKg: 5,
    initialCargoSlots: 2,
  });
  assert.equal(badDock.ok, false);
  assert.equal(badDock.errorCode, 'DEPOT_TIER_UNSUPPORTED');
  assert.equal(badDock.state, s0);
});
