// FILE: tests/m18/m18HotSpringHilltownThermal.test.ts

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BRAKE_FADE_WARN_01,
  COURTYARD_MIN_RADIUS_SCOOTER_M,
  COURTYARD_MIN_RADIUS_T2_M,
  HILLTOWN_MAX_GRADE_PCT,
  THERMAL_METRICS_POOL_LEN,
  ThermalMetricSlot,
  VISOR_WIPE_DURATION_SEC,
  createHilltownThermalState,
  evaluateCourtyardAccess,
  stepHilltownThermal,
  triggerVisorWipe,
} from '../../src/courier/m18/m18HotSpringHilltownThermal.ts';

test('1. createHilltownThermalState initializes bounded defaults and fixed Float32Array pool', () => {
  const state = createHilltownThermalState();
  assert.equal(HILLTOWN_MAX_GRADE_PCT, 16);
  assert.equal(BRAKE_FADE_WARN_01, 0.78);
  assert.equal(state.brakeHeat01, 0);
  assert.equal(state.visorFog01, 0);
  assert.equal(state.steamDensity01, 0);
  assert.ok(state.effectiveGrip01 > 0 && state.effectiveGrip01 <= 1);
  assert.equal(state.brakeFadeWarning, false);
  assert.equal(state.metricsPool instanceof Float32Array, true);
  assert.equal(state.metricsPool.length, THERMAL_METRICS_POOL_LEN);
});

test('2. hard braking on 16% wet-basalt descent heats brakes past BRAKE_FADE_WARN_01', () => {
  const state = createHilltownThermalState();
  for (let i = 0; i < 120; i += 1) {
    stepHilltownThermal(state, 0.1, 16, 1.0, 11.0, false);
  }
  assert.ok(
    state.brakeHeat01 >= BRAKE_FADE_WARN_01,
    `expected brakeHeat01 (${state.brakeHeat01}) >= ${BRAKE_FADE_WARN_01}`,
  );
  assert.equal(state.brakeFadeWarning, true);
  assert.ok(
    Math.abs(state.metricsPool[ThermalMetricSlot.BrakeHeat01] - state.brakeHeat01) < 1e-5,
  );
});

test('3. 16% grade generates more brake heat than 12% grade at equal speed and brake input', () => {
  const steep = createHilltownThermalState();
  const moderate = createHilltownThermalState();
  for (let i = 0; i < 40; i += 1) {
    stepHilltownThermal(steep, 0.1, 16, 0.9, 10.0, false);
    stepHilltownThermal(moderate, 0.1, 12, 0.9, 10.0, false);
  }
  assert.ok(
    steep.brakeHeat01 > moderate.brakeHeat01,
    `expected 16% heat (${steep.brakeHeat01}) > 12% heat (${moderate.brakeHeat01})`,
  );
});

test('4. releasing brakes allows convective cooling toward zero', () => {
  const state = createHilltownThermalState();
  for (let i = 0; i < 100; i += 1) {
    stepHilltownThermal(state, 0.1, 16, 1.0, 12.0, false);
  }
  const peakHeat = state.brakeHeat01;
  assert.ok(peakHeat > 0.5);

  for (let i = 0; i < 300; i += 1) {
    stepHilltownThermal(state, 0.1, 0, 0.0, 10.0, false);
  }
  assert.ok(state.brakeHeat01 < peakHeat);
  assert.equal(state.brakeHeat01, 0);
  assert.equal(state.brakeFadeWarning, false);
});

test('5. brakeHeat01 and visorFog01 remain strictly clamped to [0, 1] under extreme inputs', () => {
  const state = createHilltownThermalState();
  for (let i = 0; i < 200; i += 1) {
    stepHilltownThermal(state, 0.5, 45, 5.0, 60.0, true);
    assert.ok(state.brakeHeat01 >= 0 && state.brakeHeat01 <= 1);
    assert.ok(state.visorFog01 >= 0 && state.visorFog01 <= 1);
    assert.ok(state.steamDensity01 >= 0 && state.steamDensity01 <= 1);
    assert.ok(state.effectiveGrip01 >= 0 && state.effectiveGrip01 <= 1);
  }
  assert.equal(state.brakeHeat01, 1);
  assert.equal(state.visorFog01, 1);

  for (let i = 0; i < 200; i += 1) {
    stepHilltownThermal(state, 0.5, -10, -2.0, 15.0, false);
    assert.ok(state.brakeHeat01 >= 0 && state.brakeHeat01 <= 1);
    assert.ok(state.visorFog01 >= 0 && state.visorFog01 <= 1);
  }
  assert.equal(state.brakeHeat01, 0);
  assert.equal(state.visorFog01, 0);
});

test('6. entering geothermal sulfur steam vent raises steamDensity01 and visorFog01', () => {
  const state = createHilltownThermalState();
  for (let i = 0; i < 30; i += 1) {
    stepHilltownThermal(state, 0.1, 12, 0.2, 5.0, true);
  }
  assert.ok(state.steamDensity01 > 0.9);
  assert.ok(state.visorFog01 > 0.5);
});

test('7. exiting steam vent decays steamDensity01 and gradually defogs visor at speed', () => {
  const state = createHilltownThermalState();
  for (let i = 0; i < 35; i += 1) {
    stepHilltownThermal(state, 0.1, 12, 0.0, 4.0, true);
  }
  const fogAfterVent = state.visorFog01;
  assert.ok(fogAfterVent > 0.6);

  for (let i = 0; i < 100; i += 1) {
    stepHilltownThermal(state, 0.1, 4, 0.0, 12.0, false);
  }
  assert.equal(state.steamDensity01, 0);
  assert.ok(state.visorFog01 < fogAfterVent);
});

test('8. triggerVisorWipe reduces visorFog01 by >= 0.65 within <= 0.6s outside steam vent', () => {
  const state = createHilltownThermalState();
  state.visorFog01 = 0.95;
  state.steamDensity01 = 0.0;

  const started = triggerVisorWipe(state);
  assert.equal(started, true);
  assert.ok(VISOR_WIPE_DURATION_SEC <= 0.6);

  for (let i = 0; i < 6; i += 1) {
    stepHilltownThermal(state, 0.1, 12, 0.0, 8.0, false);
  }
  const reduction = 0.95 - state.visorFog01;
  assert.ok(reduction >= 0.65, `expected fog reduction (${reduction}) >= 0.65`);
  assert.equal(state.wipeTimerSec, 0);
});

test('9. triggerVisorWipe still achieves >= 0.65 net fog reduction within <= 0.6s inside active steam vent', () => {
  const state = createHilltownThermalState();
  state.visorFog01 = 0.98;
  state.steamDensity01 = 1.0;

  assert.equal(triggerVisorWipe(state), true);
  for (let i = 0; i < 5; i += 1) {
    stepHilltownThermal(state, 0.1, 14, 0.3, 0.0, true);
  }
  const reduction = 0.98 - state.visorFog01;
  assert.ok(
    reduction >= 0.65,
    `expected net fog reduction in active steam (${reduction}) >= 0.65`,
  );
});

test('10. triggerVisorWipe returns false while a wipe cycle is already active and re-arms after completion', () => {
  const state = createHilltownThermalState();
  state.visorFog01 = 0.9;
  assert.equal(triggerVisorWipe(state), true);
  assert.equal(triggerVisorWipe(state), false);

  stepHilltownThermal(state, 0.2, 0, 0, 5, false);
  assert.equal(triggerVisorWipe(state), false);

  stepHilltownThermal(state, 0.4, 0, 0, 5, false);
  assert.equal(state.wipeTimerSec, 0);
  assert.equal(triggerVisorWipe(state), true);
});

test('11. effectiveGrip01 degrades monotonically under steep wet-basalt grade, steam, and brake fade', () => {
  const flatDry = createHilltownThermalState();
  stepHilltownThermal(flatDry, 0.1, 0, 0, 8, false);

  const steepNoSteam = createHilltownThermalState();
  stepHilltownThermal(steepNoSteam, 0.1, 16, 0, 8, false);

  const steepSteam = createHilltownThermalState();
  steepSteam.steamDensity01 = 1.0;
  stepHilltownThermal(steepSteam, 0.1, 16, 0, 8, true);

  const steepSteamFaded = createHilltownThermalState();
  steepSteamFaded.steamDensity01 = 1.0;
  steepSteamFaded.brakeHeat01 = 0.95;
  stepHilltownThermal(steepSteamFaded, 0.1, 16, 1.0, 10, true);

  assert.ok(flatDry.effectiveGrip01 > steepNoSteam.effectiveGrip01);
  assert.ok(steepNoSteam.effectiveGrip01 > steepSteam.effectiveGrip01);
  assert.ok(steepSteam.effectiveGrip01 > steepSteamFaded.effectiveGrip01);
});

test('12. stepHilltownThermal ignores non-positive or NaN dtSec without corrupting state', () => {
  const state = createHilltownThermalState();
  stepHilltownThermal(state, 0.1, 14, 0.8, 10, true);
  const snapshot = {
    brakeHeat01: state.brakeHeat01,
    visorFog01: state.visorFog01,
    steamDensity01: state.steamDensity01,
    effectiveGrip01: state.effectiveGrip01,
    stepCount: state.stepCount,
  };

  stepHilltownThermal(state, 0, 16, 1, 15, true);
  stepHilltownThermal(state, -0.5, 16, 1, 15, true);
  stepHilltownThermal(state, Number.NaN, 16, 1, 15, true);

  assert.equal(state.brakeHeat01, snapshot.brakeHeat01);
  assert.equal(state.visorFog01, snapshot.visorFog01);
  assert.equal(state.steamDensity01, snapshot.steamDensity01);
  assert.equal(state.effectiveGrip01, snapshot.effectiveGrip01);
  assert.equal(state.stepCount, snapshot.stepCount);
});

test('13. evaluateCourtyardAccess allows T0_SCOOTER_125CC in tight courtyards and blocks T2A/T2B below 5.5m without mirror reverse', () => {
  const scooterTight = evaluateCourtyardAccess('T0_SCOOTER_125CC', 3.8, false);
  assert.equal(scooterTight.allowed, true);
  assert.equal(scooterTight.reason, 'OK');
  assert.equal(scooterTight.minTurnRadiusM, COURTYARD_MIN_RADIUS_SCOOTER_M);

  const t2aTight = evaluateCourtyardAccess('T2A', 5.49, false);
  assert.equal(t2aTight.allowed, false);
  assert.equal(t2aTight.requiresMirrorReverse, true);
  assert.equal(t2aTight.reason, 'TURN_RADIUS_TOO_TIGHT');
  assert.equal(t2aTight.minTurnRadiusM, COURTYARD_MIN_RADIUS_T2_M);

  const t2bTight = evaluateCourtyardAccess('T2B', 4.2, false);
  assert.equal(t2bTight.allowed, false);
  assert.equal(t2bTight.reason, 'TURN_RADIUS_TOO_TIGHT');

  const t2aWide = evaluateCourtyardAccess('T2A', 5.5, false);
  assert.equal(t2aWide.allowed, true);
  assert.equal(t2aWide.requiresMirrorReverse, false);
  assert.equal(t2aWide.reason, 'OK');
});

test('14. evaluateCourtyardAccess permits T2A/T2B below 5.5m when mirrorReverseActive is true and rejects invalid radii', () => {
  const t2aMirror = evaluateCourtyardAccess('T2A', 4.5, true);
  assert.equal(t2aMirror.allowed, true);
  assert.equal(t2aMirror.requiresMirrorReverse, true);
  assert.equal(t2aMirror.reason, 'MIRROR_REVERSE_ASSIST');

  const t2bMirror = evaluateCourtyardAccess('T2B', 5.0, true);
  assert.equal(t2bMirror.allowed, true);
  assert.equal(t2bMirror.reason, 'MIRROR_REVERSE_ASSIST');

  const invalidZero = evaluateCourtyardAccess('T2A', 0, true);
  assert.equal(invalidZero.allowed, false);
  assert.equal(invalidZero.reason, 'INVALID_RADIUS');

  const invalidNaN = evaluateCourtyardAccess('T0_SCOOTER_125CC', Number.NaN, false);
  assert.equal(invalidNaN.allowed, false);
  assert.equal(invalidNaN.reason, 'INVALID_RADIUS');
});
