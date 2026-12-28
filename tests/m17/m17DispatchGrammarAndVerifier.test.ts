// FILE: tests/m17/m17DispatchGrammarAndVerifier.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  BUDGET_FAIL_INVALID_INPUT,
  BUDGET_FAIL_MATS,
  BUDGET_FAIL_NONE,
  BUDGET_FAIL_RESIDENT_PLATES,
  BUDGET_FAIL_STAGE2_COLD,
  BUDGET_FAIL_VRAM,
  DISPATCH_CAT_FOEHN_COLD_CHAIN,
  DISPATCH_CAT_HARBOR_AUCTION,
  DISPATCH_CAT_HOOK_TURN_SLOWDOWN,
  DISPATCH_CAT_NIGHT_MARKET_CLOSURE,
  DISPATCH_CAT_WEATHER_SLA,
  M17_BUDGET_LIMITS,
  M17_PARODY_BRANDS,
  M17InvariantVerifier,
  SIM_17_01_COLD_CHAIN,
  SIM_17_02_NIGHT_MARKET_ROUTING,
  SIM_17_03_FRAGILITY_MOISTURE,
  SIM_17_04_MAINT_ECONOMY,
  SIM_17_05_DISPATCH_GRAMMAR,
  SIM_17_06_PBR_BUDGET_GATES,
  SIM_17_INVARIANT_COUNT,
  ZONE_BIT_HARBOR_AUCTION,
  ZONE_BIT_HUADONG_VALLEY,
  ZONE_BIT_NIGHT_MARKET,
  ZONE_BIT_TEMPLE_PRECINCT,
  ZONE_HARBOR_AUCTION,
  ZONE_HUADONG_VALLEY,
  ZONE_NIGHT_MARKET,
  ZONE_TEMPLE_PRECINCT,
  checkBudgetGateMask,
  countBitsU32,
  estimateResidentManifestVramMb,
  evaluateBudgetGates,
  isZeroTofuTraditionalChinese,
  m17PbrPlateManifest,
  selectResidentPlateMask,
  synthesizeDispatchCallout,
  verifyManifestMetadata,
  type DispatchCalloutCategory,
  type M17SimulationSnapshot,
} from "../../src/courier/m17/m17DispatchGrammarAndVerifier.ts";

function makeHealthySnapshot(): M17SimulationSnapshot {
  const brand = M17_PARODY_BRANDS[0];
  const callout = synthesizeDispatchCallout(DISPATCH_CAT_HARBOR_AUCTION, 1701, 0);
  return {
    boxTempC: 4.5,
    maxAllowedTempC: 7.0,
    nightMarketClosed: true,
    usingScooter125: true,
    detourEtaSec: 210,
    parcelIntegrity01: 0.96,
    parcelMoisture01: 0.08,
    rearTreadMm: 4.2,
    fuelLiters: 4.5,
    balanceNtd: 12450,
    expectedConservedBalanceNtd: 12450,
    dispatchCallout: callout,
    dispatchBrand: brand,
    careerEstVramMb: 356.7,
    maxMats: 196,
    stage2ColdMs: 2310.3,
    residentZonePlates: 5,
  };
}

test("01. all 5 dispatch callout categories synthesize valid zh-TW with parody brands", () => {
  const categories: readonly DispatchCalloutCategory[] = [
    DISPATCH_CAT_HARBOR_AUCTION,
    DISPATCH_CAT_FOEHN_COLD_CHAIN,
    DISPATCH_CAT_NIGHT_MARKET_CLOSURE,
    DISPATCH_CAT_HOOK_TURN_SLOWDOWN,
    DISPATCH_CAT_WEATHER_SLA,
  ];

  for (let i = 0; i < categories.length; i += 1) {
    const line = synthesizeDispatchCallout(categories[i], 4200 + i, i % M17_PARODY_BRANDS.length);
    assert.equal(isZeroTofuTraditionalChinese(line), true);
    assert.equal(line.includes(M17_PARODY_BRANDS[i % M17_PARODY_BRANDS.length]), true);
  }
});

test("02. deterministic seeded callout synthesis is reproducible across calls", () => {
  const a = synthesizeDispatchCallout(DISPATCH_CAT_FOEHN_COLD_CHAIN, 99123);
  const b = synthesizeDispatchCallout(DISPATCH_CAT_FOEHN_COLD_CHAIN, 99123);
  assert.equal(a, b);

  let foundDistinct = false;
  for (let s = 1; s <= 20; s += 1) {
    if (
      synthesizeDispatchCallout(DISPATCH_CAT_NIGHT_MARKET_CLOSURE, s) !==
      synthesizeDispatchCallout(DISPATCH_CAT_NIGHT_MARKET_CLOSURE, 0)
    ) {
      foundDistinct = true;
      break;
    }
  }
  assert.equal(foundDistinct, true);
});

test("03. zero-tofu validator rejects replacement char, control chars, PUA, surrogates, and simplified Chinese", () => {
  assert.equal(isZeroTofuTraditionalChinese("東榮速配：成功漁港早市起標完成"), true);
  assert.equal(isZeroTofuTraditionalChinese(""), false);
  assert.equal(isZeroTofuTraditionalChinese("   "), false);
  assert.equal(isZeroTofuTraditionalChinese("東榮速配\uFFFD異常"), false);
  assert.equal(isZeroTofuTraditionalChinese("東榮速配\u0007警告"), false);
  assert.equal(isZeroTofuTraditionalChinese("東榮速配\uE001測試"), false);
  assert.equal(isZeroTofuTraditionalChinese("東榮速配\uD800測試"), false);
  assert.equal(isZeroTofuTraditionalChinese("东荣速配：渔港起标"), false);
});

test("04. m17PbrPlateManifest declares exact 6 NB3 2K plates with required zones and texture specs", () => {
  assert.equal(m17PbrPlateManifest.length, 6);
  assert.equal(verifyManifestMetadata(), true);

  const expected: readonly [string, string][] = [
    ["pbr_tw_chenggong_harbor_quay_2k", ZONE_HARBOR_AUCTION],
    ["pbr_tw_nightmarket_wet_terrazzo_2k", ZONE_NIGHT_MARKET],
    ["pbr_tw_temple_hongzhuan_granite_2k", ZONE_TEMPLE_PRECINCT],
    ["pbr_tw_huadong_farm_gravel_shoulder_2k", ZONE_HUADONG_VALLEY],
    ["pbr_tw_harbor_styrofoam_icebox_atlas_2k", ZONE_HARBOR_AUCTION],
    ["pbr_tw_nightmarket_signage_awning_atlas_2k", ZONE_NIGHT_MARKET],
  ];

  for (let i = 0; i < expected.length; i += 1) {
    const plate = m17PbrPlateManifest[i];
    assert.equal(plate.id, expected[i][0]);
    assert.equal(plate.zone, expected[i][1]);
    assert.equal(plate.runtimeAlbedoNormalPx, 1024);
    assert.equal(plate.runtimeOrmPx, 512);
    assert.equal(plate.normalSpace, "OPENGL_PLUS_Y");
  }
});

test("05. zone-residency eviction caps resident plates at <= 5 even when all 4 zones are active", () => {
  const allZones =
    ZONE_BIT_HARBOR_AUCTION |
    ZONE_BIT_NIGHT_MARKET |
    ZONE_BIT_TEMPLE_PRECINCT |
    ZONE_BIT_HUADONG_VALLEY;

  const residentMask = selectResidentPlateMask(allZones);
  const residentCount = countBitsU32(residentMask);
  assert.equal(residentCount, M17_BUDGET_LIMITS.maxResidentZonePlates);
  assert.equal(residentMask & (1 << 5), 0);

  const estVram = estimateResidentManifestVramMb(residentMask);
  assert.ok(estVram > 0 && estVram < 20);
});

test("06. budget gate helpers pass at exact ceilings and flag each individual breach", () => {
  const atLimit = evaluateBudgetGates({
    careerEstVramMb: 365.0,
    maxMats: 200,
    stage2ColdMs: 3200,
    residentZonePlates: 5,
  });
  assert.equal(atLimit.passed, true);
  assert.equal(atLimit.failMask, BUDGET_FAIL_NONE);

  assert.equal(checkBudgetGateMask(365.1, 200, 3200, 5), BUDGET_FAIL_VRAM);
  assert.equal(checkBudgetGateMask(365.0, 201, 3200, 5), BUDGET_FAIL_MATS);
  assert.equal(checkBudgetGateMask(365.0, 200, 3201, 5), BUDGET_FAIL_STAGE2_COLD);
  assert.equal(checkBudgetGateMask(365.0, 200, 3200, 6), BUDGET_FAIL_RESIDENT_PLATES);
});

test("07. budget gate helpers reject NaN, Infinity, and negative telemetry", () => {
  assert.equal(checkBudgetGateMask(Number.NaN, 100, 1000, 3), BUDGET_FAIL_INVALID_INPUT);
  assert.equal(
    checkBudgetGateMask(300, Number.POSITIVE_INFINITY, 1000, 3),
    BUDGET_FAIL_INVALID_INPUT
  );
  assert.equal(checkBudgetGateMask(300, 100, -1, 3), BUDGET_FAIL_INVALID_INPUT);
  assert.equal(checkBudgetGateMask(300, 100, 1000, -2), BUDGET_FAIL_INVALID_INPUT);
});

test("08. SIM-17-01..06 verifier passes 6/6 on healthy M17 snapshot", () => {
  const verifier = new M17InvariantVerifier();
  const passed = verifier.verifyAllInPlace(makeHealthySnapshot());
  assert.equal(passed, SIM_17_INVARIANT_COUNT);
  assert.equal(verifier.allPassed(), true);
  for (let i = 0; i < SIM_17_INVARIANT_COUNT; i += 1) {
    assert.equal(verifier.results[i], 1);
    assert.equal(verifier.failCodes[i], 0);
  }
});

test("09. SIM-17-01, SIM-17-02, and SIM-17-03 detect thermal, closure-routing, and moisture violations", () => {
  const verifier = new M17InvariantVerifier();
  const base = makeHealthySnapshot();

  verifier.verifyAllInPlace({ ...base, boxTempC: 9.2 });
  assert.equal(verifier.results[SIM_17_01_COLD_CHAIN], 0);

  verifier.verifyAllInPlace({ ...base, nightMarketClosed: true, usingScooter125: false });
  assert.equal(verifier.results[SIM_17_02_NIGHT_MARKET_ROUTING], 0);

  verifier.verifyAllInPlace({ ...base, parcelMoisture01: 1.15 });
  assert.equal(verifier.results[SIM_17_03_FRAGILITY_MOISTURE], 0);
});

test("10. SIM-17-04 detects illegal rear tire tread (< 0.8 mm) and NT$ balance conservation drift", () => {
  const verifier = new M17InvariantVerifier();
  const base = makeHealthySnapshot();

  verifier.verifyAllInPlace({ ...base, rearTreadMm: 0.79 });
  assert.equal(verifier.results[SIM_17_04_MAINT_ECONOMY], 0);

  verifier.verifyAllInPlace({ ...base, balanceNtd: 12451, expectedConservedBalanceNtd: 12450 });
  assert.equal(verifier.results[SIM_17_04_MAINT_ECONOMY], 0);
});

test("11. SIM-17-05 detects tofu text or non-parody brand in dispatch callout", () => {
  const verifier = new M17InvariantVerifier();
  const base = makeHealthySnapshot();

  verifier.verifyAllInPlace({ ...base, dispatchBrand: "未授權物流" });
  assert.equal(verifier.results[SIM_17_05_DISPATCH_GRAMMAR], 0);

  verifier.verifyAllInPlace({ ...base, dispatchCallout: "東榮速配\uFFFD異常" });
  assert.equal(verifier.results[SIM_17_05_DISPATCH_GRAMMAR], 0);
});

test("12. SIM-17-06 detects budget breach and repeated zero-GC verifications do not leak prior failures", () => {
  const verifier = new M17InvariantVerifier();
  const base = makeHealthySnapshot();

  const failedPassCount = verifier.verifyAllInPlace({
    ...base,
    careerEstVramMb: 380.0,
    residentZonePlates: 6,
  });
  assert.equal(failedPassCount, 5);
  assert.equal(verifier.results[SIM_17_06_PBR_BUDGET_GATES], 0);
  assert.equal(verifier.allPassed(), false);

  const recoveredPassCount = verifier.verifyAllInPlace(base);
  assert.equal(recoveredPassCount, 6);
  assert.equal(verifier.results[SIM_17_06_PBR_BUDGET_GATES], 1);
  assert.equal(verifier.failCodes[SIM_17_06_PBR_BUDGET_GATES], 0);
  assert.equal(verifier.allPassed(), true);
});
