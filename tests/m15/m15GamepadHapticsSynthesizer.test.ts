import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { M15_HAPTICS_CONSTANTS } from '../../src/courier/m15/m15LivingWorldContracts';
import {
  type GamepadHapticsInput,
  createGamepadHapticsState,
  evaluateAbsSquareSinePulse01,
  resetGamepadHapticsState,
  stepGamepadHaptics,
} from '../../src/courier/m15/m15GamepadHapticsSynthesizer';

function makeHapticsInput(overrides?: Partial<GamepadHapticsInput>): GamepadHapticsInput {
  return {
    dtSec: 1.0 / 60.0,
    surfaceProfile: 'HIGHWAY_SMOOTH_ASPHALT',
    speedMps: 14.0,
    cabJounceVelMps: 0.0,
    cabVerticalPeakG: 1.0,
    engineRpm: 1800.0,
    throttle01: 0.35,
    brake01: 0.0,
    exhaustBrakeActive: false,
    wetness01: 0.0,
    wheelSlipRatio: 0.02,
    payloadMassKg: 400.0,
    gradePct: 0.0,
    gear: 'D',
    dockBumperImpact01: 0.0,
    paused: false,
    focusBlurred: false,
    onFoot: false,
    ...overrides,
  };
}

describe('M15 GamepadHapticsSynthesizer — Dual-Rumble, 12 Hz Wet ABS & Thermal Safety', () => {
  it('initializes and resets all 4 haptics channels and thermal accumulator to zero', () => {
    const state = createGamepadHapticsState();
    assert.equal(state.channels.lowFreqHeavy, 0.0);
    assert.equal(state.channels.highFreqCrisp, 0.0);
    assert.equal(state.channels.leftTriggerBrakeAbs, 0.0);
    assert.equal(state.channels.rightTriggerThrottleLoad, 0.0);

    stepGamepadHaptics(state, makeHapticsInput({ cabVerticalPeakG: 2.1, throttle01: 0.9 }));
    assert.ok(state.channels.lowFreqHeavy > 0.0);

    resetGamepadHapticsState(state);
    assert.equal(state.absPhaseSec, 0.0);
    assert.equal(state.thermalEnergy01, 0.0);
    assert.equal(state.channels.lowFreqHeavy, 0.0);
    assert.equal(state.channels.rightTriggerThrottleLoad, 0.0);
  });

  it('separates heavy low-freq expansion-joint thuds from crisp high-freq tunnel rumble strips', () => {
    const jointState = createGamepadHapticsState();
    const jointOut = stepGamepadHaptics(
      jointState,
      makeHapticsInput({
        surfaceProfile: 'BRIDGE_EXPANSION_JOINT',
        speedMps: 16.0,
        cabJounceVelMps: 0.32,
        cabVerticalPeakG: 1.55,
      }),
    );

    const rumbleState = createGamepadHapticsState();
    const rumbleOut = stepGamepadHaptics(
      rumbleState,
      makeHapticsInput({
        surfaceProfile: 'TUNNEL_PORTAL_RUMBLE_STRIP',
        speedMps: 16.67,
        cabJounceVelMps: 0.08,
        cabVerticalPeakG: 1.12,
      }),
    );

    assert.ok(jointOut.lowFreqHeavy > jointOut.highFreqCrisp);
    assert.ok(rumbleOut.highFreqCrisp > rumbleOut.lowFreqHeavy);
  });

  it('orders road micro-texture crisp rumble across smooth highway < qilou < harbor concrete seams', () => {
    const smooth = stepGamepadHaptics(
      createGamepadHapticsState(),
      makeHapticsInput({ surfaceProfile: 'HIGHWAY_SMOOTH_ASPHALT', speedMps: 15.0 }),
    ).highFreqCrisp;
    const qilou = stepGamepadHaptics(
      createGamepadHapticsState(),
      makeHapticsInput({ surfaceProfile: 'TOWNSHIP_PATCHED_QILOU', speedMps: 15.0 }),
    ).highFreqCrisp;
    const harbor = stepGamepadHaptics(
      createGamepadHapticsState(),
      makeHapticsInput({ surfaceProfile: 'HARBOR_CONCRETE_SLAB_SEAM', speedMps: 15.0 }),
    ).highFreqCrisp;

    assert.ok(smooth < qilou);
    assert.ok(qilou < harbor);
  });

  it('synthesizes heavy low-frequency engine lugging vibration when RPM < 1,100 at throttle > 0.65', () => {
    const lugging = stepGamepadHaptics(
      createGamepadHapticsState(),
      makeHapticsInput({ engineRpm: 820.0, throttle01: 0.9, speedMps: 6.0 }),
    );
    const healthyRpm = stepGamepadHaptics(
      createGamepadHapticsState(),
      makeHapticsInput({ engineRpm: 1950.0, throttle01: 0.9, speedMps: 6.0 }),
    );

    assert.ok(lugging.lowFreqHeavy > healthyRpm.lowFreqHeavy + 0.35);
  });

  it('synthesizes crisp 排氣煞車 exhaust-brake valve rasp at coasting high RPM and suppresses under throttle', () => {
    const exhaustOn = stepGamepadHaptics(
      createGamepadHapticsState(),
      makeHapticsInput({
        exhaustBrakeActive: true,
        throttle01: 0.0,
        engineRpm: 2450.0,
      }),
    );
    const exhaustOverridden = stepGamepadHaptics(
      createGamepadHapticsState(),
      makeHapticsInput({
        exhaustBrakeActive: true,
        throttle01: 0.45,
        engineRpm: 2450.0,
      }),
    );

    assert.ok(exhaustOn.highFreqCrisp > exhaustOverridden.highFreqCrisp + 0.45);
  });

  it('delivers pronounced heavy low-frequency dock thud on GEAR R bumper contact', () => {
    const reverseDock = stepGamepadHaptics(
      createGamepadHapticsState(),
      makeHapticsInput({
        speedMps: 0.8,
        gear: 'R',
        dockBumperImpact01: 0.92,
      }),
    );
    assert.ok(reverseDock.lowFreqHeavy >= 0.65);
  });

  it('modulates leftTriggerBrakeAbs with a 12 Hz square-sine pulse train over wet puddles above slip threshold', () => {
    const state = createGamepadHapticsState();
    const dt = 1.0 / 240.0;
    let upwardCrossings = 0;
    let prev = 0.0;
    let minVal = 1.0;
    let maxVal = 0.0;

    for (let step = 0; step < 240; step += 1) {
      const out = stepGamepadHaptics(
        state,
        makeHapticsInput({
          dtSec: dt,
          brake01: 0.85,
          wetness01: 0.82,
          wheelSlipRatio: 0.36,
          speedMps: 13.0,
        }),
      );
      const v = out.leftTriggerBrakeAbs;
      minVal = Math.min(minVal, v);
      maxVal = Math.max(maxVal, v);
      if (prev <= 0.25 && v > 0.25) {
        upwardCrossings += 1;
      }
      prev = v;
    }

    assert.ok(minVal <= 0.06);
    assert.ok(maxVal >= 0.55);
    assert.ok(
      upwardCrossings >= 11 && upwardCrossings <= 13,
      `Expected 12 +/- 1 Hz ABS pulse crossings over 1.0s, got ${upwardCrossings}`,
    );
  });

  it('maintains smooth non-pulsing hydraulic brake feedback on dry asphalt below slip threshold', () => {
    const state = createGamepadHapticsState();
    const samples: number[] = [];
    for (let i = 0; i < 20; i += 1) {
      const out = stepGamepadHaptics(
        state,
        makeHapticsInput({
          brake01: 0.7,
          wetness01: 0.05,
          wheelSlipRatio: 0.06,
        }),
      );
      samples.push(out.leftTriggerBrakeAbs);
    }
    for (const v of samples) {
      assert.ok(Math.abs(v - 0.14) < 1e-6);
    }
    assert.equal(evaluateAbsSquareSinePulse01(0.06), 0.0);
  });

  it('scales rightTriggerThrottleLoad monotonically with parcel payload mass (0..1,450 kg)', () => {
    const empty = stepGamepadHaptics(
      createGamepadHapticsState(),
      makeHapticsInput({ throttle01: 0.85, payloadMassKg: 0.0, gradePct: 0.0 }),
    ).rightTriggerThrottleLoad;
    const halfLoad = stepGamepadHaptics(
      createGamepadHapticsState(),
      makeHapticsInput({ throttle01: 0.85, payloadMassKg: 725.0, gradePct: 0.0 }),
    ).rightTriggerThrottleLoad;
    const fullLoad = stepGamepadHaptics(
      createGamepadHapticsState(),
      makeHapticsInput({ throttle01: 0.85, payloadMassKg: 1450.0, gradePct: 0.0 }),
    ).rightTriggerThrottleLoad;

    assert.ok(empty < halfLoad);
    assert.ok(halfLoad < fullLoad);
  });

  it('scales rightTriggerThrottleLoad monotonically with uphill South-Link road grade (%)', () => {
    const flat = stepGamepadHaptics(
      createGamepadHapticsState(),
      makeHapticsInput({ throttle01: 0.8, payloadMassKg: 900.0, gradePct: 0.0 }),
    ).rightTriggerThrottleLoad;
    const midClimb = stepGamepadHaptics(
      createGamepadHapticsState(),
      makeHapticsInput({ throttle01: 0.8, payloadMassKg: 900.0, gradePct: 4.5 }),
    ).rightTriggerThrottleLoad;
    const steepClimb = stepGamepadHaptics(
      createGamepadHapticsState(),
      makeHapticsInput({ throttle01: 0.8, payloadMassKg: 900.0, gradePct: 9.5 }),
    ).rightTriggerThrottleLoad;

    assert.ok(flat < midClimb);
    assert.ok(midClimb < steepClimb);
  });

  it('enforces continuous thermal duty cap <= 0.85 across all 4 channels under extreme saturation', () => {
    const state = createGamepadHapticsState();
    for (let i = 0; i < 60; i += 1) {
      const out = stepGamepadHaptics(
        state,
        makeHapticsInput({
          dtSec: 0.05,
          surfaceProfile: 'DEPOT_SPEED_HUMP',
          speedMps: 25.0,
          cabJounceVelMps: 1.5,
          cabVerticalPeakG: 3.8,
          engineRpm: 720.0,
          throttle01: 1.0,
          brake01: 1.0,
          wetness01: 1.0,
          wheelSlipRatio: 0.8,
          payloadMassKg: 2000.0,
          gradePct: 18.0,
          gear: 'R',
          dockBumperImpact01: 1.0,
        }),
      );
      assert.ok(out.lowFreqHeavy <= M15_HAPTICS_CONSTANTS.THERMAL_DUTY_CAP);
      assert.ok(out.highFreqCrisp <= M15_HAPTICS_CONSTANTS.THERMAL_DUTY_CAP);
      assert.ok(out.leftTriggerBrakeAbs <= M15_HAPTICS_CONSTANTS.THERMAL_DUTY_CAP);
      assert.ok(out.rightTriggerThrottleLoad <= M15_HAPTICS_CONSTANTS.THERMAL_DUTY_CAP);
    }
  });

  it('accumulates thermal protection headroom under sustained high rumble and cools at rest', () => {
    const state = createGamepadHapticsState();
    for (let i = 0; i < 40; i += 1) {
      stepGamepadHaptics(
        state,
        makeHapticsInput({
          dtSec: 0.1,
          surfaceProfile: 'TUNNEL_PORTAL_RUMBLE_STRIP',
          cabJounceVelMps: 0.9,
          cabVerticalPeakG: 2.5,
          engineRpm: 800.0,
          throttle01: 1.0,
          brake01: 1.0,
          wetness01: 0.9,
          wheelSlipRatio: 0.5,
          payloadMassKg: 1450.0,
          gradePct: 10.0,
        }),
      );
    }
    const hotThermal = state.thermalEnergy01;
    assert.ok(hotThermal > 0.05);

    for (let i = 0; i < 30; i += 1) {
      stepGamepadHaptics(state, makeHapticsInput({ dtSec: 0.1, speedMps: 0.0, throttle01: 0.0 }));
    }
    assert.ok(state.thermalEnergy01 < hotThermal);
  });

  it('instantly zeroes all 4 channels to exact 0.0 when paused is true', () => {
    const state = createGamepadHapticsState();
    stepGamepadHaptics(state, makeHapticsInput({ cabVerticalPeakG: 2.4, throttle01: 0.9 }));
    const out = stepGamepadHaptics(
      state,
      makeHapticsInput({ paused: true, cabVerticalPeakG: 2.4, throttle01: 0.9 }),
    );
    assert.deepEqual(out, {
      lowFreqHeavy: 0.0,
      highFreqCrisp: 0.0,
      leftTriggerBrakeAbs: 0.0,
      rightTriggerThrottleLoad: 0.0,
    });
  });

  it('instantly zeroes all 4 channels to exact 0.0 when focusBlurred is true', () => {
    const state = createGamepadHapticsState();
    const out = stepGamepadHaptics(
      state,
      makeHapticsInput({ focusBlurred: true, dockBumperImpact01: 1.0, gear: 'R' }),
    );
    assert.deepEqual(out, {
      lowFreqHeavy: 0.0,
      highFreqCrisp: 0.0,
      leftTriggerBrakeAbs: 0.0,
      rightTriggerThrottleLoad: 0.0,
    });
  });

  it('instantly zeroes all 4 channels to exact 0.0 during SIM-03 ON_FOOT_CARRY dismount', () => {
    const state = createGamepadHapticsState();
    const out = stepGamepadHaptics(
      state,
      makeHapticsInput({
        onFoot: true,
        throttle01: 1.0,
        brake01: 1.0,
        cabVerticalPeakG: 3.0,
      }),
    );
    assert.deepEqual(out, {
      lowFreqHeavy: 0.0,
      highFreqCrisp: 0.0,
      leftTriggerBrakeAbs: 0.0,
      rightTriggerThrottleLoad: 0.0,
    });
  });
});
