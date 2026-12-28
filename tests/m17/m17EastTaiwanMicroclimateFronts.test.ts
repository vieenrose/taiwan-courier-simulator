// FILE: tests/m17/m17EastTaiwanMicroclimateFronts.test.ts

import test from "node:test";
import assert from "node:assert/strict";
import {
  CENTER_STAND_TIP_WIND_MPS,
  FOEHN_MAX_TEMP_C,
  FOEHN_MIN_TEMP_C,
  GUST_PULSE_WINDOW_SEC,
  PARODY_DISPATCH_BRANDS,
  REGIME_FOEHN_HEAT_SURGE,
  REGIME_NE_MONSOON_SPRAY,
  REGIME_NIGHT_RAIN_SQUALL,
  REGIME_PACIFIC_DAWN,
  SECONDS_PER_DAY,
  SIDE_STAND_TIP_WIND_MPS,
  STAND_CENTER,
  STAND_SIDE,
  createMicroclimateFrontState,
  createScooterStabilityResult,
  evaluateParkedScooterStability,
  formatFrontAdvisoryZhTw,
  resetMicroclimateFrontState,
  stepFronts,
} from "../../src/courier/m17/m17EastTaiwanMicroclimateFronts";

test("1. state creation, reset, and zero-GC reference reuse across stepFronts", () => {
  const state = createMicroclimateFrontState();
  const r1 = stepFronts(1.0, 27000, 1024, state);
  const r2 = stepFronts(1.0, 27001, 1024, state);

  assert.equal(r1, state);
  assert.equal(r2, state);
  assert.equal(state.stepCount, 2);
  assert.equal(state.accumulatedExposureSec, 2);

  resetMicroclimateFrontState(state);
  assert.equal(state.stepCount, 0);
  assert.equal(state.accumulatedExposureSec, 0);
  assert.equal(state.dominantRegimeIndex, REGIME_PACIFIC_DAWN);
});

test("2. diurnal scheduler activates PACIFIC_DAWN in early morning", () => {
  const state = createMicroclimateFrontState();
  stepFronts(1.0, 27000, 42, state);

  assert.equal(state.dominantRegimeIndex, REGIME_PACIFIC_DAWN);
  assert.equal(state.dominantRegime, "PACIFIC_DAWN");
  assert.ok(state.regimeWeights[REGIME_PACIFIC_DAWN] > 0.99);
  assert.ok(state.ambientTempC >= 22 && state.ambientTempC <= 28);
  assert.ok(state.humidity01 >= 0.65 && state.humidity01 <= 0.8);
});

test("3. diurnal scheduler activates FOEHN_HEAT_SURGE with 38.0-39.5 C dry leeward spike", () => {
  const state = createMicroclimateFrontState();
  for (let offset = -3600; offset <= 3600; offset += 600) {
    stepFronts(1.0, 46800 + offset, 777, state);
    assert.equal(state.dominantRegimeIndex, REGIME_FOEHN_HEAT_SURGE);
    assert.equal(state.dominantRegime, "FOEHN_HEAT_SURGE");
    assert.ok(
      state.ambientTempC >= FOEHN_MIN_TEMP_C && state.ambientTempC <= FOEHN_MAX_TEMP_C,
      `expected foehn temp within 38.0-39.5 C, got ${state.ambientTempC}`
    );
    assert.ok(state.humidity01 <= 0.28, "foehn should be dry leeward air");
  }
});

test("4. diurnal scheduler activates NE_MONSOON_SPRAY in late afternoon with high salt spray", () => {
  const state = createMicroclimateFrontState();
  stepFronts(1.0, 64800, 88, state);

  assert.equal(state.dominantRegimeIndex, REGIME_NE_MONSOON_SPRAY);
  assert.equal(state.dominantRegime, "NE_MONSOON_SPRAY");
  assert.ok(state.saltSpray01 > 0.8);
  assert.ok(state.humidity01 > 0.8);
  assert.ok(state.baseWindMps > 12);
});

test("5. diurnal scheduler activates NIGHT_RAIN_SQUALL overnight and wraps across midnight", () => {
  const state = createMicroclimateFrontState();
  stepFronts(1.0, 84600, 123, state);
  assert.equal(state.dominantRegimeIndex, REGIME_NIGHT_RAIN_SQUALL);
  assert.equal(state.dominantRegime, "NIGHT_RAIN_SQUALL");
  assert.ok(state.rainIntensity01 > 0.85);

  stepFronts(1.0, SECONDS_PER_DAY + 7200, 123, state);
  assert.equal(state.dominantRegimeIndex, REGIME_NIGHT_RAIN_SQUALL);
  assert.equal(state.clockSec, 7200);
  assert.ok(state.rainIntensity01 > 0.85);
});

test("6. continuous transitions keep regime weights normalized to 1.0 without abrupt jumps", () => {
  const state = createMicroclimateFrontState();
  let prevTemp = 0;

  for (let t = 36600; t <= 39000; t += 60) {
    stepFronts(60, t, 55, state);
    const wSum =
      state.regimeWeights[0] +
      state.regimeWeights[1] +
      state.regimeWeights[2] +
      state.regimeWeights[3];
    assert.ok(Math.abs(wSum - 1.0) < 1e-5, `weights must sum to 1, got ${wSum}`);

    if (t > 36600) {
      assert.ok(
        Math.abs(state.ambientTempC - prevTemp) < 1.2,
        "temperature transition per minute must be continuous"
      );
    }
    prevTemp = state.ambientTempC;
  }
});

test("7. foehn cold-chain thermal load multiplier spikes during FOEHN_HEAT_SURGE vs PACIFIC_DAWN", () => {
  const dawnState = createMicroclimateFrontState();
  const foehnState = createMicroclimateFrontState();

  stepFronts(1.0, 27000, 314, dawnState);
  stepFronts(1.0, 46800, 314, foehnState);

  assert.ok(dawnState.foehnColdChainMultiplier >= 1.0 && dawnState.foehnColdChainMultiplier < 1.25);
  assert.ok(foehnState.foehnColdChainMultiplier > 2.3);
  assert.ok(foehnState.foehnColdChainMultiplier > dawnState.foehnColdChainMultiplier * 2.0);
});

test("8. deterministic seeding yields bit-for-bit identical states", () => {
  const sA = createMicroclimateFrontState();
  const sB = createMicroclimateFrontState();

  for (let i = 0; i < 20; i++) {
    const t = 64000 + i * 3.5;
    stepFronts(3.5, t, 20261228, sA);
    stepFronts(3.5, t, 20261228, sB);

    assert.equal(sA.ambientTempC, sB.ambientTempC);
    assert.equal(sA.humidity01, sB.humidity01);
    assert.equal(sA.gustPulseMps, sB.gustPulseMps);
    assert.equal(sA.totalWindMps, sB.totalWindMps);
    assert.equal(sA.foehnColdChainMultiplier, sB.foehnColdChainMultiplier);
  }
});

test("9. different seeds produce distinct deterministic gust pulse sequences", () => {
  const sA = createMicroclimateFrontState();
  const sB = createMicroclimateFrontState();
  let diffCount = 0;

  for (let w = 0; w < 25; w++) {
    const t = 78000 + w * GUST_PULSE_WINDOW_SEC + GUST_PULSE_WINDOW_SEC * 0.5;
    stepFronts(1.0, t, 1001, sA);
    stepFronts(1.0, t, 9009, sB);
    if (Math.abs(sA.gustPulseMps - sB.gustPulseMps) > 1e-6) {
      diffCount += 1;
    }
  }

  assert.ok(diffCount >= 10, "different seeds should diverge across gust windows");
});

test("10. gust pulse envelope starts at zero on window boundary and peaks mid-window", () => {
  const state = createMicroclimateFrontState();
  let activeWindow = -1;
  for (let w = 0; w < 30; w++) {
    const midT = 79200 + w * GUST_PULSE_WINDOW_SEC + GUST_PULSE_WINDOW_SEC * 0.5;
    stepFronts(1.0, midT, 4096, state);
    if (state.gustPulseMps > 2.0) {
      activeWindow = w;
      break;
    }
  }
  assert.ok(activeWindow >= 0, "should find at least one active squall gust window");

  const startT = 79200 + activeWindow * GUST_PULSE_WINDOW_SEC;
  stepFronts(0.1, startT, 4096, state);
  const startGust = state.gustPulseMps;

  stepFronts(0.1, startT + GUST_PULSE_WINDOW_SEC * 0.5, 4096, state);
  const midGust = state.gustPulseMps;

  assert.ok(startGust < 1e-6, "gust pulse should start smoothly at 0 on window edge");
  assert.ok(midGust > 2.0, "gust pulse should peak at mid-window");
});

test("11. parked scooter side stand tips at lower wind threshold than center stand", () => {
  assert.ok(SIDE_STAND_TIP_WIND_MPS < CENTER_STAND_TIP_WIND_MPS);

  const state = createMicroclimateFrontState();
  let foundSideOnlyTip = false;

  for (let w = 0; w < 80; w++) {
    const t = 64800 + w * GUST_PULSE_WINDOW_SEC + GUST_PULSE_WINDOW_SEC * 0.5;
    stepFronts(1.0, t, 5150, state);
    if (state.sideStandTipped && !state.centerStandTipped) {
      foundSideOnlyTip = true;
      break;
    }
  }

  assert.equal(foundSideOnlyTip, true);
  assert.ok(state.sideStandTipRisk01 >= 1.0);
  assert.ok(state.centerStandTipRisk01 < 1.0);
});

test("12. extreme night squall gust pulse can exceed center stand tip threshold", () => {
  const state = createMicroclimateFrontState();
  let foundCenterTip = false;

  for (let w = 0; w < 120; w++) {
    const t = 79200 + w * GUST_PULSE_WINDOW_SEC + GUST_PULSE_WINDOW_SEC * 0.5;
    stepFronts(1.0, t, 8888, state);
    if (state.centerStandTipped) {
      foundCenterTip = true;
      break;
    }
  }

  assert.equal(foundCenterTip, true);
  assert.equal(state.sideStandTipped, true);
  assert.ok(state.totalWindMps >= CENTER_STAND_TIP_WIND_MPS);
});

test("13. evaluateParkedScooterStability accounts for cargo mass and slope with zero-GC reuse", () => {
  const state = createMicroclimateFrontState();
  state.totalWindMps = 15.5;

  const out = createScooterStabilityResult();
  const rLightFlat = evaluateParkedScooterStability(state, STAND_SIDE, 0, 0, out);
  const flatThreshold = rLightFlat.effectiveThresholdMps;
  const flatTipped = rLightFlat.tipped;

  const rHeavySloped = evaluateParkedScooterStability(state, STAND_SIDE, 25, 6, out);
  const heavySideThreshold = rHeavySloped.effectiveThresholdMps;
  assert.equal(rLightFlat, rHeavySloped);
  assert.equal(flatTipped, false);
  assert.ok(heavySideThreshold < flatThreshold);
  assert.equal(rHeavySloped.tipped, true);

  const rCenterHeavy = evaluateParkedScooterStability(state, STAND_CENTER, 25, 6, out);
  assert.equal(rCenterHeavy, out);
  assert.equal(rCenterHeavy.tipped, false);
  assert.ok(rCenterHeavy.effectiveThresholdMps > heavySideThreshold);
});

test("14. NaN/Infinity guards and Traditional Chinese advisories with parody brands", () => {
  const state = createMicroclimateFrontState();
  stepFronts(Number.NaN, Number.POSITIVE_INFINITY, Number.NaN, state);

  assert.equal(Number.isFinite(state.ambientTempC), true);
  assert.equal(Number.isFinite(state.humidity01), true);
  assert.equal(Number.isFinite(state.totalWindMps), true);
  assert.equal(Number.isFinite(state.foehnColdChainMultiplier), true);

  stepFronts(1.0, 46800, 12, state);
  const foehnMsg = formatFrontAdvisoryZhTw(state, 4);
  assert.equal(PARODY_DISPATCH_BRANDS.length, 6);
  assert.ok(foehnMsg.includes("花東急便"));
  assert.ok(foehnMsg.includes("焚風熱浪"));
  assert.ok(foehnMsg.includes("冷鏈熱負荷"));
});
