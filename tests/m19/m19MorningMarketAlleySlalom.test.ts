// FILE: tests/m19/m19MorningMarketAlleySlalom.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  M19_MARKET_OPEN_MIN,
  M19_MARKET_PEDESTRIAN_LOCK_MIN,
  M19_MARKET_CREEP_LIMIT_KMH,
  M19_MARKET_SPEED_FINE_KMH,
  M19_MARKET_SPEED_FINE_NTD,
  M19_MARKET_STALL_CLIP_NTD,
  M19_MARKET_STREAK_TIP_NTD,
  M19_STALL_POOL_CAP,
  M19_STALL_STATUS_PENDING,
  M19_STALL_STATUS_COMPLETED,
  createMorningMarketState,
  stepMorningMarketAlley,
  completeStallHandoff,
} from "../../src/courier/m19/m19MorningMarketAlleySlalom.ts";

test("1. exported constants match WP19.1 morning market spec", () => {
  assert.equal(M19_MARKET_OPEN_MIN, 390);
  assert.equal(M19_MARKET_PEDESTRIAN_LOCK_MIN, 510);
  assert.equal(M19_MARKET_CREEP_LIMIT_KMH, 12);
  assert.equal(M19_MARKET_SPEED_FINE_KMH, 15);
  assert.equal(M19_MARKET_SPEED_FINE_NTD, 600);
  assert.equal(M19_MARKET_STALL_CLIP_NTD, 1200);
  assert.equal(M19_MARKET_STREAK_TIP_NTD, 250);
  assert.equal(M19_STALL_POOL_CAP, 12);
});

test("2. createMorningMarketState allocates fixed-capacity typed-array pools deterministically", () => {
  const a = createMorningMarketState(2026, 8);
  const b = createMorningMarketState(2026, 8);

  assert.equal(a.stallCodNtd.length, M19_STALL_POOL_CAP);
  assert.equal(a.stallStatus.length, M19_STALL_POOL_CAP);
  assert.equal(a.pedestrianDensity.length, M19_STALL_POOL_CAP);
  assert.equal(a.activeStallCount, 8);
  assert.equal(a.mustPushWalk, 0);
  assert.equal(a.marketDeadlockCount, 0);

  for (let i = 0; i < M19_STALL_POOL_CAP; i += 1) {
    assert.equal(a.stallCodNtd[i], b.stallCodNtd[i]);
    assert.equal(a.stallStatus[i], b.stallStatus[i]);
    assert.equal(a.pedestrianDensity[i], b.pedestrianDensity[i]);
  }
});

test("3. creep speed at or below 12 km/h incurs zero warnings and zero penalties", () => {
  const state = createMorningMarketState(101, 6);
  const penalty = stepMorningMarketAlley(state, 1.0, 420, 12, 0.0);

  assert.equal(penalty, 0);
  assert.equal(state.speedWarningCount, 0);
  assert.equal(state.speedFineCount, 0);
  assert.equal(state.totalPenaltyNtd, 0);
});

test("4. speed between 12 and 15 km/h issues warning without fine", () => {
  const state = createMorningMarketState(102, 6);
  const penalty = stepMorningMarketAlley(state, 1.0, 420, 14.5, 0.0);

  assert.equal(penalty, 0);
  assert.equal(state.speedWarningCount, 1);
  assert.equal(state.speedFineCount, 0);
});

test("5. speed above 15 km/h triggers NT$600 citation and resets clean streak", () => {
  const state = createMorningMarketState(103, 6);
  completeStallHandoff(state, 0, true);
  assert.equal(state.cleanStreakCount, 1);

  const penalty = stepMorningMarketAlley(state, 1.0, 430, 18.0, 0.0);
  assert.equal(penalty, M19_MARKET_SPEED_FINE_NTD);
  assert.equal(state.speedFineCount, 1);
  assert.equal(state.cleanStreakCount, 0);
  assert.equal(state.totalPenaltyNtd, 600);
});

test("6. speed citation respects cooldown window before re-citing", () => {
  const state = createMorningMarketState(104, 6);
  const first = stepMorningMarketAlley(state, 1.0, 430, 20.0, 0.0);
  const duringCooldown = stepMorningMarketAlley(state, 1.0, 430, 20.0, 0.0);
  const afterCooldown = stepMorningMarketAlley(state, 2.5, 430, 20.0, 0.0);

  assert.equal(first, 600);
  assert.equal(duringCooldown, 0);
  assert.equal(afterCooldown, 600);
  assert.equal(state.speedFineCount, 2);
});

test("7. clipping stall tarp/basket beyond clearance triggers NT$1,200 penalty", () => {
  const state = createMorningMarketState(105, 6);
  const penalty = stepMorningMarketAlley(state, 1.0, 420, 8.0, 1.35);

  assert.equal(penalty, M19_MARKET_STALL_CLIP_NTD);
  assert.equal(state.stallClipCount, 1);
  assert.equal(state.totalPenaltyNtd, 1200);
});

test("8. negative lateral offset exceeding clearance also triggers stall clip fine", () => {
  const state = createMorningMarketState(106, 6);
  const penalty = stepMorningMarketAlley(state, 1.0, 420, 8.0, -1.4);

  assert.equal(penalty, M19_MARKET_STALL_CLIP_NTD);
  assert.equal(state.stallClipCount, 1);
});

test("9. simultaneous speeding and stall clip stacks both fines accurately", () => {
  const state = createMorningMarketState(107, 6);
  const penalty = stepMorningMarketAlley(state, 1.0, 440, 19.0, 1.5);

  assert.equal(penalty, M19_MARKET_SPEED_FINE_NTD + M19_MARKET_STALL_CLIP_NTD);
  assert.equal(state.speedFineCount, 1);
  assert.equal(state.stallClipCount, 1);
  assert.equal(state.totalPenaltyNtd, 1800);
});

test("10. clockMin >= 510 locks motorized entry with mustPushWalk = 1", () => {
  const state = createMorningMarketState(108, 6);
  stepMorningMarketAlley(state, 1.0, 509, 10.0, 0.0);
  assert.equal(state.mustPushWalk, 0);

  stepMorningMarketAlley(state, 1.0, 510, 10.0, 0.0);
  assert.equal(state.mustPushWalk, 1);
});

test("11. push-walk mode caps forward alley progress speed compared to scooter creep", () => {
  const scooterState = createMorningMarketState(109, 6);
  const pushState = createMorningMarketState(109, 6);

  stepMorningMarketAlley(scooterState, 2.0, 420, 11.0, 0.0);
  stepMorningMarketAlley(pushState, 2.0, 515, 11.0, 0.0);

  assert.equal(pushState.mustPushWalk, 1);
  assert.ok(pushState.alleyProgressM < scooterState.alleyProgressM);
});

test("12. long peak-rush simulation maintains zero pedestrian deadlocks invariant", () => {
  const state = createMorningMarketState(110, 12);
  for (let tick = 0; tick < 360; tick += 1) {
    const clockMin = 390 + (tick / 360) * 130;
    stepMorningMarketAlley(state, 0.5, clockMin, 10.0, 0.2);
    assert.equal(state.marketDeadlockCount, 0);
  }
  assert.ok(state.alleyProgressM > 0);
  assert.equal(state.marketDeadlockCount, 0);
});

test("13. pedestrian density wave peaks mid-morning and stays bounded in (0, 1)", () => {
  const state = createMorningMarketState(111, 8);
  stepMorningMarketAlley(state, 0.5, 380, 6.0, 0.0);
  const preOpenDensity = state.pedestrianDensity[1];

  stepMorningMarketAlley(state, 0.5, 450, 6.0, 0.0);
  const peakDensity = state.pedestrianDensity[1];

  assert.ok(peakDensity > preOpenDensity);
  for (let i = 0; i < state.activeStallCount; i += 1) {
    assert.ok(state.pedestrianDensity[i] > 0 && state.pedestrianDensity[i] < 1);
  }
});

test("14. completeStallHandoff collects COD and awards NT$250 streak tip every 3 clean handoffs", () => {
  const state = createMorningMarketState(112, 6);
  const cod0 = state.stallCodNtd[0];
  const cod1 = state.stallCodNtd[1];
  const cod2 = state.stallCodNtd[2];

  assert.equal(completeStallHandoff(state, 0, true), cod0);
  assert.equal(completeStallHandoff(state, 1, true), cod1);
  assert.equal(completeStallHandoff(state, 2, true), cod2 + M19_MARKET_STREAK_TIP_NTD);

  assert.equal(state.completedStallCount, 3);
  assert.equal(state.totalCodCollectedNtd, cod0 + cod1 + cod2);
  assert.equal(state.totalTipsEarnedNtd, M19_MARKET_STREAK_TIP_NTD);
  assert.equal(state.stallStatus[2], M19_STALL_STATUS_COMPLETED);
});

test("15. duplicate or out-of-range stall handoff returns 0 and preserves state", () => {
  const state = createMorningMarketState(113, 4);
  const first = completeStallHandoff(state, 1, true);
  assert.ok(first > 0);
  assert.equal(completeStallHandoff(state, 1, true), 0);
  assert.equal(completeStallHandoff(state, -1, true), 0);
  assert.equal(completeStallHandoff(state, 4, true), 0);
  assert.equal(state.completedStallCount, 1);
  assert.equal(state.stallStatus[0], M19_STALL_STATUS_PENDING);
});

test("16. zero or negative dtSec is a safe no-op returning 0", () => {
  const state = createMorningMarketState(114, 6);
  assert.equal(stepMorningMarketAlley(state, 0, 450, 25.0, 2.0), 0);
  assert.equal(stepMorningMarketAlley(state, -0.5, 450, 25.0, 2.0), 0);
  assert.equal(state.elapsedSec, 0);
  assert.equal(state.totalPenaltyNtd, 0);
});
