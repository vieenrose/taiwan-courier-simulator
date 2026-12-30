// FILE: tests/m19/m19DispatchGrammarAndVerifier.test.ts

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  M19_BUDGET_FAIL_AUDIO_VOICES,
  M19_BUDGET_FAIL_DRAWS,
  M19_BUDGET_FAIL_HARD_DRAWS,
  M19_BUDGET_FAIL_HARD_MATS,
  M19_BUDGET_FAIL_HARD_VRAM,
  M19_BUDGET_FAIL_M19_PLATES,
  M19_BUDGET_FAIL_MATS,
  M19_BUDGET_FAIL_STAGE2_COLD_MS,
  M19_BUDGET_FAIL_STEP_TIME_MS,
  M19_BUDGET_FAIL_UNIFIED_PLATES,
  M19_BUDGET_FAIL_VRAM,
  M19_BUDGET_LIMITS,
  M19_FAIL_CODES,
  M19_PARODY_BRANDS,
  M19_ZONE_AGRI_COOP,
  M19_ZONE_COUNTY193_ORCHARD,
  M19_ZONE_DAYLILY_RIDGE,
  M19_ZONE_MORNING_MARKET,
  M19_ZONE_SCHOOL_LANE,
  M19InvariantVerifier,
  type M19BudgetMetrics,
  type M19SimulationSnapshot,
  REQUIRED_M19_PLATE_IDS,
  checkM19BudgetGateMask,
  containsForbiddenTrademarkM19,
  isZeroTofuTraditionalChineseM19,
  m19PbrPlateManifest,
  synthesizeM19DispatchCallout,
  verifyM19ManifestMetadata,
} from '../../src/courier/m19/m19DispatchGrammarAndVerifier.ts';

function makeNominalSnapshot(): M19SimulationSnapshot {
  return {
    switchbackMaxRollDeg: 11.4,
    switchbackMaxWheelSlip: 0.18,
    switchbackOffRoadCount: 0,
    reeferTempC: 2.3,
    coldChainBreachSec: 0,
    marketPedestrianNearMissCount: 0,
    marketStallCollisionCount: 0,
    schoolLaneMaxSpeedKmh: 22.5,
    schoolLaneCurfewViolations: 0,
    ledgerConserved: true,
    ledgerNetDriftNtd: 0,
    budgetGateMask: 0,
    manifestValid: true,
    calloutValid: true,
    forbiddenTrademarkCount: 0,
  };
}

test('01. zone constants and parody brands match M19 specification exactly', () => {
  assert.equal(M19_ZONE_DAYLILY_RIDGE, 0);
  assert.equal(M19_ZONE_AGRI_COOP, 1);
  assert.equal(M19_ZONE_MORNING_MARKET, 2);
  assert.equal(M19_ZONE_SCHOOL_LANE, 3);
  assert.equal(M19_ZONE_COUNTY193_ORCHARD, 4);
  assert.deepEqual(M19_PARODY_BRANDS, [
    '縱谷農聯集配',
    '金針山莊冷鏈',
    '舞鶴茗茶產銷班',
    '玉穗早市商行',
    '花東學區安心站',
    '山海速運',
    '黑熊快遞',
    '東岸智取櫃',
  ]);
});

test('02. REQUIRED_M19_PLATE_IDS and m19PbrPlateManifest satisfy 1024/1024/512 OPENGL_PLUS_Y and 12.0 MiB BC7', () => {
  assert.deepEqual(REQUIRED_M19_PLATE_IDS, [
    'pbr_tw_liushishi_daylily_basalt_2k',
    'pbr_tw_agri_coop_precool_concrete_2k',
    'pbr_tw_morning_market_wet_alley_2k',
    'pbr_tw_valley_market_school_atlas_2k',
  ]);
  const res = verifyM19ManifestMetadata(m19PbrPlateManifest);
  assert.equal(res.ok, true);
  assert.equal(res.plateCount, 4);
  assert.equal(res.totalBc7Mib, 12.0);
  assert.equal(res.errorCode, 0);
});

test('03. verifyM19ManifestMetadata rejects wrong count, missing ID, or duplicate ID', () => {
  const truncated = verifyM19ManifestMetadata(m19PbrPlateManifest.slice(0, 3));
  assert.equal(truncated.ok, false);
  assert.equal(truncated.errorCode, 1);

  const dupManifest = [
    m19PbrPlateManifest[0],
    m19PbrPlateManifest[0],
    m19PbrPlateManifest[2],
    m19PbrPlateManifest[3],
  ];
  const dupRes = verifyM19ManifestMetadata(dupManifest);
  assert.equal(dupRes.ok, false);
  assert.equal(dupRes.errorCode, 2);
});

test('04. verifyM19ManifestMetadata rejects invalid dimensions, normal convention, or BC7 estimate', () => {
  const badOrm = m19PbrPlateManifest.map((p, idx) =>
    idx === 1 ? { ...p, ormSize: 1024 } : p,
  );
  assert.equal(verifyM19ManifestMetadata(badOrm).ok, false);

  const badNormal = m19PbrPlateManifest.map((p, idx) =>
    idx === 2 ? { ...p, normalConvention: 'DIRECTX_MINUS_Y' } : p,
  );
  assert.equal(verifyM19ManifestMetadata(badNormal).ok, false);

  const badBc7 = m19PbrPlateManifest.map((p, idx) =>
    idx === 3 ? { ...p, bc7EstimateMib: 4.0 } : p,
  );
  assert.equal(verifyM19ManifestMetadata(badBc7).ok, false);
});

test('05. containsForbiddenTrademarkM19 flags real corporate trademarks case-insensitively', () => {
  assert.equal(containsForbiddenTrademarkM19('請前往7-ELEVEN門市取貨'), true);
  assert.equal(containsForbiddenTrademarkM19('黑貓宅急便低溫專車'), true);
  assert.equal(containsForbiddenTrademarkM19('新竹物流花東站'), true);
  assert.equal(containsForbiddenTrademarkM19('FedEx Express priority'), true);
  assert.equal(containsForbiddenTrademarkM19('Isuzu ELF 貨車'), true);
});

test('06. containsForbiddenTrademarkM19 allows all 8 M19 parody brands and normal zh-TW dispatch text', () => {
  for (const brand of M19_PARODY_BRANDS) {
    assert.equal(containsForbiddenTrademarkM19(brand), false, `False positive on ${brand}`);
    assert.equal(isZeroTofuTraditionalChineseM19(brand), true, `Tofu check failed on ${brand}`);
  }
  assert.equal(containsForbiddenTrademarkM19('花東縱谷農會冷鏈急配單號已派發'), false);
});

test('07. isZeroTofuTraditionalChineseM19 accepts valid zh-TW and rejects empty or ASCII-only strings', () => {
  assert.equal(isZeroTofuTraditionalChineseM19('【縱谷農聯集配】六十石山稜線：請降檔慢行。'), true);
  assert.equal(isZeroTofuTraditionalChineseM19(''), false);
  assert.equal(isZeroTofuTraditionalChineseM19('   '), false);
  assert.equal(isZeroTofuTraditionalChineseM19('Dispatch #1024 OK'), false);
});

test('08. isZeroTofuTraditionalChineseM19 rejects simplified-only glyphs', () => {
  assert.equal(isZeroTofuTraditionalChineseM19('纵谷农联集配冷链急送'), false);
  assert.equal(isZeroTofuTraditionalChineseM19('请减速慢行注意货车'), false);
  assert.equal(isZeroTofuTraditionalChineseM19('花东学区安心站'), false);
});

test('09. isZeroTofuTraditionalChineseM19 rejects U+FFFD, PUA glyphs, control characters, and mojibake', () => {
  assert.equal(isZeroTofuTraditionalChineseM19('縱谷農聯\uFFFD集配'), false);
  assert.equal(isZeroTofuTraditionalChineseM19('縱谷農聯\uE001集配'), false);
  assert.equal(isZeroTofuTraditionalChineseM19('縱谷農聯\u0007集配'), false);
  assert.equal(isZeroTofuTraditionalChineseM19('縱谷農聯Ã©集配'), false);
  assert.equal(isZeroTofuTraditionalChineseM19('\uFEFF縱谷農聯集配'), false);
});

test('10. synthesizeM19DispatchCallout is deterministic and passes zero-tofu + zero-trademark across all 5 zones', () => {
  for (let zone = 0; zone <= 4; zone++) {
    for (let seed = 1; seed <= 12; seed++) {
      const a = synthesizeM19DispatchCallout(zone, seed * 97);
      const b = synthesizeM19DispatchCallout(zone, seed * 97);
      assert.equal(a, b);
      assert.equal(isZeroTofuTraditionalChineseM19(a), true, `Tofu failure: ${a}`);
      assert.equal(containsForbiddenTrademarkM19(a), false, `Trademark failure: ${a}`);
    }
  }
});

test('11. M19_BUDGET_LIMITS constants match exact M19 caps', () => {
  assert.equal(M19_BUDGET_LIMITS.maxMats, 185);
  assert.equal(M19_BUDGET_LIMITS.hardMaxMats, 200);
  assert.equal(M19_BUDGET_LIMITS.careerEstVramMb, 350.0);
  assert.equal(M19_BUDGET_LIMITS.hardCareerEstVramMb, 365.0);
  assert.equal(M19_BUDGET_LIMITS.maxDraws, 1050);
  assert.equal(M19_BUDGET_LIMITS.hardMaxDraws, 1100);
  assert.equal(M19_BUDGET_LIMITS.unifiedResidentPlates, 4);
  assert.equal(M19_BUDGET_LIMITS.m19ResidentPlates, 2);
  assert.equal(M19_BUDGET_LIMITS.stage2ColdMs, 3200);
  assert.equal(M19_BUDGET_LIMITS.stepTimeMs, 4.0);
  assert.equal(M19_BUDGET_LIMITS.audioVoices, 24);
});

test('12. checkM19BudgetGateMask returns 0 at exact boundary limits and sets exact bits on every breach', () => {
  const exactLimit: M19BudgetMetrics = {
    mats: 185,
    careerEstVramMb: 350.0,
    draws: 1050,
    unifiedResidentPlates: 4,
    m19ResidentPlates: 2,
    stage2ColdMs: 3200,
    stepTimeMs: 4.0,
    audioVoices: 24,
  };
  assert.equal(checkM19BudgetGateMask(exactLimit), 0);

  const softMatMask = checkM19BudgetGateMask({ ...exactLimit, mats: 190 });
  assert.equal(softMatMask, M19_BUDGET_FAIL_MATS);

  const hardAllBreach: M19BudgetMetrics = {
    mats: 201,
    careerEstVramMb: 366.0,
    draws: 1101,
    unifiedResidentPlates: 5,
    m19ResidentPlates: 3,
    stage2ColdMs: 3201,
    stepTimeMs: 4.1,
    audioVoices: 25,
  };
  const expectedAll =
    M19_BUDGET_FAIL_MATS |
    M19_BUDGET_FAIL_HARD_MATS |
    M19_BUDGET_FAIL_VRAM |
    M19_BUDGET_FAIL_HARD_VRAM |
    M19_BUDGET_FAIL_DRAWS |
    M19_BUDGET_FAIL_HARD_DRAWS |
    M19_BUDGET_FAIL_UNIFIED_PLATES |
    M19_BUDGET_FAIL_M19_PLATES |
    M19_BUDGET_FAIL_STAGE2_COLD_MS |
    M19_BUDGET_FAIL_STEP_TIME_MS |
    M19_BUDGET_FAIL_AUDIO_VOICES;
  assert.equal(checkM19BudgetGateMask(hardAllBreach), expectedAll);
});

test('13. M19InvariantVerifier passes all 6 invariants (SIM-19-01..06) with failCount === 0 on nominal snapshot', () => {
  const verifier = new M19InvariantVerifier();
  const fails = verifier.verifyAllInPlace(makeNominalSnapshot());
  assert.equal(fails, 0);
  assert.deepEqual(Array.from(verifier.results), [1, 1, 1, 1, 1, 1]);
  assert.deepEqual(Array.from(verifier.failCodes), [0, 0, 0, 0, 0, 0]);
});

test('14. M19InvariantVerifier sets exact fail codes 191..196 individually when each invariant fails', () => {
  const verifier = new M19InvariantVerifier();
  const base = makeNominalSnapshot();

  assert.equal(verifier.verifyAllInPlace({ ...base, switchbackMaxRollDeg: 21.5 }), 1);
  assert.equal(verifier.failCodes[0], M19_FAIL_CODES.SIM_19_01_SWITCHBACK_STABILITY);

  assert.equal(verifier.verifyAllInPlace({ ...base, reeferTempC: 5.2 }), 1);
  assert.equal(verifier.failCodes[1], M19_FAIL_CODES.SIM_19_02_COLD_CHAIN_INTEGRITY);

  assert.equal(verifier.verifyAllInPlace({ ...base, marketPedestrianNearMissCount: 1 }), 1);
  assert.equal(verifier.failCodes[2], M19_FAIL_CODES.SIM_19_03_MORNING_MARKET_CLEARANCE);

  assert.equal(verifier.verifyAllInPlace({ ...base, schoolLaneMaxSpeedKmh: 28.0 }), 1);
  assert.equal(verifier.failCodes[3], M19_FAIL_CODES.SIM_19_04_SCHOOL_LANE_SPEED_LIMIT);

  assert.equal(verifier.verifyAllInPlace({ ...base, ledgerConserved: false }), 1);
  assert.equal(verifier.failCodes[4], M19_FAIL_CODES.SIM_19_05_LEDGER_CONSERVATION);

  assert.equal(verifier.verifyAllInPlace({ ...base, budgetGateMask: M19_BUDGET_FAIL_VRAM }), 1);
  assert.equal(verifier.failCodes[5], M19_FAIL_CODES.SIM_19_06_BUDGET_AND_TEXT_HYGIENE);
});

test('15. M19InvariantVerifier resets results and failCodes in place across repeated calls with zero stale state', () => {
  const verifier = new M19InvariantVerifier();
  const resultsRef = verifier.results;
  const failCodesRef = verifier.failCodes;

  const failingSnap: M19SimulationSnapshot = {
    ...makeNominalSnapshot(),
    switchbackOffRoadCount: 1,
    coldChainBreachSec: 3,
  };
  assert.equal(verifier.verifyAllInPlace(failingSnap), 2);
  assert.equal(verifier.failCodes[0], 191);
  assert.equal(verifier.failCodes[1], 192);

  assert.equal(verifier.verifyAllInPlace(makeNominalSnapshot()), 0);
  assert.equal(verifier.results, resultsRef);
  assert.equal(verifier.failCodes, failCodesRef);
  assert.deepEqual(Array.from(verifier.results), [1, 1, 1, 1, 1, 1]);
  assert.deepEqual(Array.from(verifier.failCodes), [0, 0, 0, 0, 0, 0]);
});

test('16. M19InvariantVerifier detects combined multi-invariant failures and reports exact failure count', () => {
  const verifier = new M19InvariantVerifier();
  const worstCase: M19SimulationSnapshot = {
    switchbackMaxRollDeg: 24.0,
    switchbackMaxWheelSlip: 0.6,
    switchbackOffRoadCount: 2,
    reeferTempC: 7.5,
    coldChainBreachSec: 12,
    marketPedestrianNearMissCount: 1,
    marketStallCollisionCount: 1,
    schoolLaneMaxSpeedKmh: 36.0,
    schoolLaneCurfewViolations: 1,
    ledgerConserved: false,
    ledgerNetDriftNtd: 5,
    budgetGateMask: M19_BUDGET_FAIL_HARD_MATS,
    manifestValid: false,
    calloutValid: false,
    forbiddenTrademarkCount: 2,
  };

  assert.equal(verifier.verifyAllInPlace(worstCase), 6);
  assert.deepEqual(Array.from(verifier.results), [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(Array.from(verifier.failCodes), [191, 192, 193, 194, 195, 196]);
});
