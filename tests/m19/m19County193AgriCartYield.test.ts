// FILE: tests/m19/m19County193AgriCartYield.test.ts

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  M19_AGRI_CART_SPEED_KMH,
  M19_CRATE_SAFE_LAT_G,
  M19_DITCH_EDGE_M,
  M19_DITCH_RECOVERY_NTD,
  M19_CRATE_BRUISE_NTD,
  M19_C193_EVENT_DITCH_DROP,
  M19_C193_EVENT_CRATE_BRUISE,
  M19_C193_EVENT_HORN_HARASSMENT,
  M19_CART_STATE_YIELDING_IN_POCKET,
  createCounty193CorridorState,
  stepCounty193Corridor,
  evaluatePassingPocketClearance,
} from '../../src/courier/m19/m19County193AgriCartYield.ts';

describe('WP19.1 m19County193AgriCartYield', () => {
  it('1. exports canonical County 193 constants accurately', () => {
    assert.equal(M19_AGRI_CART_SPEED_KMH, 18);
    assert.equal(M19_CRATE_SAFE_LAT_G, 0.35);
    assert.equal(M19_DITCH_EDGE_M, 2.85);
    assert.equal(M19_DITCH_RECOVERY_NTD, 1500);
    assert.equal(M19_CRATE_BRUISE_NTD, 400);
  });

  it('2. creates deterministic seeded corridor state with fixed-capacity typed-array pools', () => {
    const a = createCounty193CorridorState({ seed: 19301 });
    const b = createCounty193CorridorState({ seed: 19301 });

    assert.ok(a.cartActive instanceof Uint8Array);
    assert.ok(a.cartLongM instanceof Float32Array);
    assert.ok(a.cartDirection instanceof Int32Array);
    assert.ok(a.pocketStartM instanceof Float32Array);
    assert.ok(a.pocketOccupiedBy instanceof Int32Array);
    assert.deepEqual(Array.from(a.cartLongM), Array.from(b.cartLongM));
    assert.deepEqual(Array.from(a.pocketStartM), Array.from(b.pocketStartM));
    assert.equal(a.corridorDeadlockCount, 0);
  });

  it('3. cruises active agricultural carts at 18 km/h when unobstructed', () => {
    const state = createCounty193CorridorState({ seed: 19302, initialCartCount: 1 });
    state.cartLongM[0] = 500;
    state.cartDirection[0] = 1;
    const startLong = state.cartLongM[0];

    stepCounty193Corridor(state, 1.0, 15, 0.0, 0.05, false);

    assert.equal(state.cartSpeedKmh[0], M19_AGRI_CART_SPEED_KMH);
    assert.ok(Math.abs(state.cartLongM[0] - (startLong + 5.0)) < 1e-3);
  });

  it('4. triggers NT$1,500 ditch-drop recovery when playerLatM >= 2.85', () => {
    const state = createCounty193CorridorState({ seed: 19303, initialCartCount: 0 });
    const events = stepCounty193Corridor(state, 0.1, 20, M19_DITCH_EDGE_M, 0.1, false);

    assert.ok((events & M19_C193_EVENT_DITCH_DROP) !== 0);
    assert.equal(state.ditchDropCount, 1);
    assert.equal(state.totalPenaltyNtd, M19_DITCH_RECOVERY_NTD);
    assert.equal(state.inDitch, true);
  });

  it('5. does not double-charge ditch recovery while remaining in ditch, and re-arms after recovery', () => {
    const state = createCounty193CorridorState({ seed: 19304, initialCartCount: 0 });
    stepCounty193Corridor(state, 0.1, 10, 2.9, 0.0, false);
    stepCounty193Corridor(state, 0.1, 10, 3.0, 0.0, false);
    assert.equal(state.ditchDropCount, 1);
    assert.equal(state.totalPenaltyNtd, 1500);

    // Recover back inside lane (< 2.50m) then drop again
    stepCounty193Corridor(state, 0.1, 10, 1.5, 0.0, false);
    assert.equal(state.inDitch, false);
    stepCounty193Corridor(state, 0.1, 10, 2.86, 0.0, false);
    assert.equal(state.ditchDropCount, 2);
    assert.equal(state.totalPenaltyNtd, 3000);
  });

  it('6. increments bruised crate counter and charges NT$400 when latG > 0.35', () => {
    const state = createCounty193CorridorState({ seed: 19305, initialCartCount: 0 });
    const events = stepCounty193Corridor(state, 0.1, 28, 0.2, 0.42, false);

    assert.ok((events & M19_C193_EVENT_CRATE_BRUISE) !== 0);
    assert.equal(state.bruisedCrateCount, 1);
    assert.equal(state.totalPenaltyNtd, M19_CRATE_BRUISE_NTD);
  });

  it('7. keeps crates intact at or below 0.35 lateral G and handles negative lateral G symmetrically', () => {
    const state = createCounty193CorridorState({ seed: 19306, initialCartCount: 0 });
    stepCounty193Corridor(state, 0.1, 25, 0.0, M19_CRATE_SAFE_LAT_G, false);
    assert.equal(state.bruisedCrateCount, 0);

    stepCounty193Corridor(state, 0.6, 25, 0.0, -0.5, false);
    assert.equal(state.bruisedCrateCount, 1);
    assert.equal(state.totalPenaltyNtd, M19_CRATE_BRUISE_NTD);
  });

  it('8. sanitizes NaN and Infinity inputs without poisoning bruisedCrateCount or scalars', () => {
    const state = createCounty193CorridorState({ seed: 19307, initialCartCount: 1 });
    stepCounty193Corridor(state, Number.NaN, Number.POSITIVE_INFINITY, Number.NaN, Number.NaN, false);

    assert.equal(Number.isNaN(state.bruisedCrateCount), false);
    assert.equal(Number.isNaN(state.playerLongM), false);
    assert.equal(Number.isNaN(state.playerLatM), false);
    assert.equal(Number.isNaN(state.totalPenaltyNtd), false);
    assert.equal(state.bruisedCrateCount, 0);
  });

  it('9. deducts -10 rural reputation on horn harassment near an agricultural cart', () => {
    const state = createCounty193CorridorState({ seed: 19308, initialCartCount: 1 });
    state.playerLongM = 100;
    state.cartLongM[0] = 115;

    const events = stepCounty193Corridor(state, 0.1, 18, 0.0, 0.0, true);
    assert.ok((events & M19_C193_EVENT_HORN_HARASSMENT) !== 0);
    assert.equal(state.ruralReputation, 90);
    assert.equal(state.hornHarassmentCount, 1);
  });

  it('10. does not penalize rural reputation when honking far from any agricultural cart', () => {
    const state = createCounty193CorridorState({ seed: 19309, initialCartCount: 1 });
    state.playerLongM = 100;
    state.cartLongM[0] = 600;

    const events = stepCounty193Corridor(state, 0.1, 20, 0.0, 0.0, true);
    assert.equal(events & M19_C193_EVENT_HORN_HARASSMENT, 0);
    assert.equal(state.ruralReputation, 100);
    assert.equal(state.hornHarassmentCount, 0);
  });

  it('11. passing pocket widens left orchard clearance relative to narrow single-lane corridor', () => {
    const state = createCounty193CorridorState({ seed: 19310, initialCartCount: 0 });
    const pocketMid = 0.5 * (state.pocketStartM[0] + state.pocketEndM[0]);
    const outsideLong = Math.max(5.0, state.pocketStartM[0] - 20.0);

    const clearanceOutside = evaluatePassingPocketClearance(state, outsideLong, -0.9, 2.0);
    const clearanceInside = evaluatePassingPocketClearance(state, pocketMid, -0.9, 2.0);

    assert.ok(clearanceInside > clearanceOutside);
    assert.ok(clearanceInside > 1.5);
  });

  it('12. oncoming agricultural cart negotiates into a passing pocket and clears after player passes', () => {
    const state = createCounty193CorridorState({ seed: 19311, initialCartCount: 1 });
    const pocketMid = 0.5 * (state.pocketStartM[0] + state.pocketEndM[0]);
    state.playerLongM = pocketMid - 22.0;
    state.cartLongM[0] = pocketMid + 2.0;
    state.cartDirection[0] = -1;

    let enteredYield = false;
    for (let step = 0; step < 80; step++) {
      stepCounty193Corridor(state, 0.1, 22, 0.5, 0.1, false);
      if (state.cartYieldState[0] === M19_CART_STATE_YIELDING_IN_POCKET) {
        enteredYield = true;
      }
    }

    assert.equal(enteredYield, true);
    assert.ok(state.yieldNegotiationsCompleted >= 1);
    assert.equal(state.corridorDeadlockCount, 0);
  });

  it('13. maintains corridorDeadlockCount === 0 across a 300-tick multi-cart corridor traversal', () => {
    const state = createCounty193CorridorState({ seed: 19312, initialCartCount: 6 });

    for (let tick = 0; tick < 300; tick++) {
      const latOsc = Math.sin(tick * 0.05) * 0.4;
      stepCounty193Corridor(state, 0.1, 28, latOsc, 0.12, false);
      assert.equal(state.corridorDeadlockCount, 0);
    }
    assert.ok(state.playerLongM > 200);
  });

  it('14. preserves fixed-capacity typed-array pool identities across hot-path steps (zero reallocation)', () => {
    const state = createCounty193CorridorState({ seed: 19313, initialCartCount: 4 });
    const refActive = state.cartActive;
    const refLong = state.cartLongM;
    const refPocketOcc = state.pocketOccupiedBy;

    for (let tick = 0; tick < 120; tick++) {
      stepCounty193Corridor(state, 0.05, 24, 0.1, 0.2, false);
    }

    assert.equal(state.cartActive, refActive);
    assert.equal(state.cartLongM, refLong);
    assert.equal(state.pocketOccupiedBy, refPocketOcc);
    assert.equal(state.corridorDeadlockCount, 0);
  });
});
