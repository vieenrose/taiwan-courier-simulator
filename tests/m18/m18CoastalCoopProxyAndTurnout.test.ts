// FILE: tests/m18/m18CoastalCoopProxyAndTurnout.test.ts

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BUS_POOL_CAPACITY,
  MAX_OTP_ATTEMPTS,
  MAX_PROXY_SLOTS,
  MIN_SAFE_CLEARANCE_M,
  PROXY_LEDGER_STRIDE,
  PROXY_ROLE_CARE_STATION,
  PROXY_ROLE_GROCERY,
  PROXY_ROLE_NEIGHBOR,
  PROXY_STATUS,
  TURNOUT_STATE,
  armOncomingBus,
  createCoastalTurnoutState,
  getCreditedProxyCount,
  getProxyStatus,
  getTurnoutClearanceM,
  isProxyDropCredited,
  requestProxySignoff,
  stepOncomingBusYield,
  verifyProxyCode,
} from '../../src/courier/m18/m18CoastalCoopProxyAndTurnout.ts';

test('1. createCoastalTurnoutState initializes fixed typed-array pools and zero credited drops', () => {
  const state = createCoastalTurnoutState(1801);
  assert.ok(state.busDistanceM instanceof Float32Array);
  assert.ok(state.busSpeedMps instanceof Float32Array);
  assert.ok(state.busClearanceM instanceof Float32Array);
  assert.ok(state.proxyLedger instanceof Int32Array);
  assert.equal(state.busDistanceM.length, BUS_POOL_CAPACITY);
  assert.equal(state.proxyLedger.length, MAX_PROXY_SLOTS * PROXY_LEDGER_STRIDE);
  assert.equal(state.turnoutState, TURNOUT_STATE.APPROACHING);
  assert.equal(state.creditedDrops, 0);
  assert.equal(state.collisionCount, 0);
});

test('2. yielding stopped inside turnout guarantees zero collision and clearance >= 1.2m through CLEARED', () => {
  const state = createCoastalTurnoutState(1802, {
    initialBusDistanceM: 90,
    initialBusSpeedMps: 14,
  });

  const seenStates = new Set<number>();
  for (let i = 0; i < 60; i++) {
    const nextState = stepOncomingBusYield(state, 0.25, true, 0);
    seenStates.add(nextState);
    assert.notEqual(nextState, TURNOUT_STATE.COLLISION);
    assert.ok(
      getTurnoutClearanceM(state) >= MIN_SAFE_CLEARANCE_M,
      `Expected clearance >= ${MIN_SAFE_CLEARANCE_M}, got ${getTurnoutClearanceM(state)}`,
    );
  }

  assert.equal(state.turnoutState, TURNOUT_STATE.CLEARED);
  assert.equal(state.collisionCount, 0);
  assert.equal(state.turnoutsCleared, 1);
  assert.ok(seenStates.has(TURNOUT_STATE.YIELDING_SAFE));
  assert.ok(seenStates.has(TURNOUT_STATE.PASSING));
  assert.ok(seenStates.has(TURNOUT_STATE.CLEARED));
});

test('3. yielding inside turnout while creeping still maintains clearance >= 1.2m and zero collision', () => {
  const state = createCoastalTurnoutState(1803, {
    initialBusDistanceM: 50,
    initialBusSpeedMps: 12,
  });

  for (let i = 0; i < 50; i++) {
    const code = stepOncomingBusYield(state, 0.2, true, 8.0);
    assert.notEqual(code, TURNOUT_STATE.COLLISION);
    assert.ok(getTurnoutClearanceM(state) >= MIN_SAFE_CLEARANCE_M);
  }

  assert.equal(state.turnoutState, TURNOUT_STATE.CLEARED);
  assert.equal(state.collisionCount, 0);
});

test('4. staying on single-lane shelf without yielding triggers YIELD_REQUIRED then COLLISION', () => {
  const state = createCoastalTurnoutState(1804, {
    initialBusDistanceM: 60,
    initialBusSpeedMps: 15,
  });

  const warnState = stepOncomingBusYield(state, 0.5, false, 10);
  assert.equal(warnState, TURNOUT_STATE.YIELD_REQUIRED);
  assert.equal(state.collisionCount, 0);

  let finalState: number = warnState;
  for (let i = 0; i < 20; i++) {
    finalState = stepOncomingBusYield(state, 0.25, false, 10);
    if (finalState === TURNOUT_STATE.COLLISION) {
      break;
    }
  }

  assert.equal(finalState, TURNOUT_STATE.COLLISION);
  assert.equal(state.collisionCount, 1);
  assert.equal(state.busSpeedMps[0], 0);
  assert.equal(getTurnoutClearanceM(state), 0);
});

test('5. late yield recovery from YIELD_REQUIRED into turnout clears safely without collision', () => {
  const state = createCoastalTurnoutState(1805, {
    initialBusDistanceM: 55,
    initialBusSpeedMps: 14,
  });

  // Approach outside turnout into YIELD_REQUIRED zone
  assert.equal(stepOncomingBusYield(state, 1.0, false, 8), TURNOUT_STATE.YIELD_REQUIRED);
  assert.ok(state.busDistanceM[0] > 20);

  // Pull into turnout pocket before collision
  for (let i = 0; i < 40; i++) {
    const code = stepOncomingBusYield(state, 0.2, true, 0);
    assert.notEqual(code, TURNOUT_STATE.COLLISION);
    assert.ok(getTurnoutClearanceM(state) >= MIN_SAFE_CLEARANCE_M);
  }

  assert.equal(state.turnoutState, TURNOUT_STATE.CLEARED);
  assert.equal(state.collisionCount, 0);
  assert.equal(state.turnoutsCleared, 1);
});

test('6. swept collision check prevents tunneling on large dtSec when not in turnout', () => {
  const state = createCoastalTurnoutState(1806, {
    initialBusDistanceM: 25,
    initialBusSpeedMps: 14,
  });

  const code = stepOncomingBusYield(state, 5.0, false, 12);
  assert.equal(code, TURNOUT_STATE.COLLISION);
  assert.equal(state.collisionCount, 1);
});

test('7. non-positive or non-finite dtSec is ignored without corrupting bus kinematics', () => {
  const state = createCoastalTurnoutState(1807, {
    initialBusDistanceM: 80,
    initialBusSpeedMps: 13,
  });

  assert.equal(stepOncomingBusYield(state, 0, true, 0), TURNOUT_STATE.APPROACHING);
  assert.equal(stepOncomingBusYield(state, -1, false, 5), TURNOUT_STATE.APPROACHING);
  assert.equal(stepOncomingBusYield(state, Number.NaN, false, 5), TURNOUT_STATE.APPROACHING);
  assert.equal(state.busDistanceM[0], 80);
  assert.equal(state.busSpeedMps[0], 13);
});

test('8. armOncomingBus re-arms consecutive coastal turnout encounters cleanly', () => {
  const state = createCoastalTurnoutState(1808, { startIdle: true });
  assert.equal(state.turnoutState, TURNOUT_STATE.IDLE);
  assert.equal(stepOncomingBusYield(state, 0.5, false, 10), TURNOUT_STATE.IDLE);

  const armed = armOncomingBus(state, 40, 10);
  assert.equal(armed, TURNOUT_STATE.YIELD_REQUIRED);

  for (let i = 0; i < 40; i++) {
    stepOncomingBusYield(state, 0.25, true, 0);
  }
  assert.equal(state.turnoutState, TURNOUT_STATE.CLEARED);
  assert.equal(state.turnoutsCleared, 1);

  armOncomingBus(state, 95, 12);
  assert.equal(state.turnoutState, TURNOUT_STATE.APPROACHING);
  for (let i = 0; i < 60; i++) {
    stepOncomingBusYield(state, 0.25, true, 0);
  }
  assert.equal(state.turnoutState, TURNOUT_STATE.CLEARED);
  assert.equal(state.turnoutsCleared, 2);
});

test('9. requestProxySignoff issues 4-digit OTPs across neighbor, 柑仔店, and 文健站 with zero unverified credit', () => {
  const state = createCoastalTurnoutState(1809);

  const otpNeighbor = requestProxySignoff(state, 101, PROXY_ROLE_NEIGHBOR, 4321);
  const otpGrocery = requestProxySignoff(state, 102, PROXY_ROLE_GROCERY, 8765);
  const otpCare = requestProxySignoff(state, 103, PROXY_ROLE_CARE_STATION, 1122);

  for (const otp of [otpNeighbor, otpGrocery, otpCare]) {
    assert.ok(Number.isInteger(otp));
    assert.ok(otp >= 1000 && otp <= 9999);
  }

  assert.equal(state.proxyCount, 3);
  assert.equal(state.creditedDrops, 0);
  assert.equal(getCreditedProxyCount(state), 0);
  assert.equal(isProxyDropCredited(state, 101), false);
  assert.equal(getProxyStatus(state, 102), PROXY_STATUS.PENDING);
});

test('10. deterministic OTP generation reproduces identically for same seed and varies across seeds/phones', () => {
  const stateA = createCoastalTurnoutState(2026);
  const stateB = createCoastalTurnoutState(2026);
  const stateC = createCoastalTurnoutState(9090);

  const otpA = requestProxySignoff(stateA, 501, PROXY_ROLE_GROCERY, 5678);
  const otpB = requestProxySignoff(stateB, 501, PROXY_ROLE_GROCERY, 5678);
  const otpC = requestProxySignoff(stateC, 501, PROXY_ROLE_GROCERY, 5678);
  const otpDifferentPhone = requestProxySignoff(stateA, 502, PROXY_ROLE_GROCERY, 5679);

  assert.equal(otpA, otpB);
  assert.notEqual(otpA, otpC);
  assert.notEqual(otpA, otpDifferentPhone);
});

test('11. verifyProxyCode credits exactly once on matching OTP and blocks double-crediting', () => {
  const state = createCoastalTurnoutState(1811);
  const otp = requestProxySignoff(state, 701, PROXY_ROLE_CARE_STATION, 3344);

  assert.equal(verifyProxyCode(state, 701, otp), true);
  assert.equal(state.creditedDrops, 1);
  assert.equal(getCreditedProxyCount(state), 1);
  assert.equal(isProxyDropCredited(state, 701), true);
  assert.equal(getProxyStatus(state, 701), PROXY_STATUS.VERIFIED);

  // Re-submitting the same OTP must not double-credit
  assert.equal(verifyProxyCode(state, 701, otp), false);
  assert.equal(state.creditedDrops, 1);
  assert.equal(getCreditedProxyCount(state), 1);
});

test('12. wrong OTP codes are rejected, credit zero drops, and lock after MAX_OTP_ATTEMPTS failures', () => {
  const state = createCoastalTurnoutState(1812);
  const otp = requestProxySignoff(state, 801, PROXY_ROLE_NEIGHBOR, 9988);
  const wrongOtp = otp === 9999 ? 1000 : otp + 1;

  for (let attempt = 1; attempt < MAX_OTP_ATTEMPTS; attempt++) {
    assert.equal(verifyProxyCode(state, 801, wrongOtp), false);
    assert.equal(getProxyStatus(state, 801), PROXY_STATUS.REJECTED);
    assert.equal(state.creditedDrops, 0);
  }

  assert.equal(verifyProxyCode(state, 801, wrongOtp), false);
  assert.equal(getProxyStatus(state, 801), PROXY_STATUS.LOCKED);
  assert.equal(state.creditedDrops, 0);

  // Even submitting the real OTP after lockout must fail
  assert.equal(verifyProxyCode(state, 801, otp), false);
  assert.equal(state.creditedDrops, 0);
  assert.equal(isProxyDropCredited(state, 801), false);
});

test('13. invalid inputs, unknown parcels, and pool capacity overflow fail safely without credit', () => {
  const state = createCoastalTurnoutState(1813);

  assert.equal(requestProxySignoff(state, 0, PROXY_ROLE_NEIGHBOR, 1234), -1);
  assert.equal(requestProxySignoff(state, -5, PROXY_ROLE_GROCERY, 1234), -1);
  assert.equal(requestProxySignoff(state, 10, 99, 1234), -1);
  assert.equal(verifyProxyCode(state, 9999, 1234), false);

  for (let i = 1; i <= MAX_PROXY_SLOTS; i++) {
    const otp = requestProxySignoff(state, i, PROXY_ROLE_NEIGHBOR, i);
    assert.ok(otp >= 1000 && otp <= 9999);
  }
  assert.equal(state.proxyCount, MAX_PROXY_SLOTS);

  // 17th parcel exceeds fixed-capacity ledger
  assert.equal(requestProxySignoff(state, MAX_PROXY_SLOTS + 1, PROXY_ROLE_GROCERY, 77), -1);
  assert.equal(state.creditedDrops, 0);
});

test('14. hot-path stability preserves typed-array pool identities and invariants across 1000 steps', () => {
  const state = createCoastalTurnoutState(1814);
  const distRef = state.busDistanceM;
  const speedRef = state.busSpeedMps;
  const clearRef = state.busClearanceM;
  const ledgerRef = state.proxyLedger;

  const otpA = requestProxySignoff(state, 301, PROXY_ROLE_GROCERY, 2468);
  const otpB = requestProxySignoff(state, 302, PROXY_ROLE_CARE_STATION, 1357);

  for (let step = 0; step < 1000; step++) {
    if (state.turnoutState === TURNOUT_STATE.CLEARED) {
      armOncomingBus(state, 65, 13);
    }
    const code = stepOncomingBusYield(state, 0.1, true, 1.5);
    assert.notEqual(code, TURNOUT_STATE.COLLISION);
    assert.ok(getTurnoutClearanceM(state) >= MIN_SAFE_CLEARANCE_M);
  }

  assert.equal(verifyProxyCode(state, 301, otpA), true);
  assert.equal(verifyProxyCode(state, 302, otpB === 1000 ? 1001 : otpB - 1), false);

  assert.equal(state.busDistanceM, distRef);
  assert.equal(state.busSpeedMps, speedRef);
  assert.equal(state.busClearanceM, clearRef);
  assert.equal(state.proxyLedger, ledgerRef);
  assert.equal(state.creditedDrops, 1);
  assert.equal(getCreditedProxyCount(state), 1);
  assert.ok(state.turnoutsCleared > 10);
});
