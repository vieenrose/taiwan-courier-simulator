// FILE: tests/m18/m18TraLevelCrossingController.test.ts

import test from "node:test";
import assert from "node:assert/strict";
import {
  CROSSING_EVENT_ATP_HOLD,
  CROSSING_EVENT_BAGGAGE_WINDOW_CLOSED,
  CROSSING_EVENT_BAGGAGE_WINDOW_OPEN,
  CROSSING_EVENT_GATE_IMPACT,
  CROSSING_EVENT_NONE,
  CROSSING_EVENT_PHASE_CHANGED,
  CROSSING_EVENT_TRAIN_PASSING,
  CROSSING_EVENT_YELLOW_BOX_FINE,
  CROSSING_PHASE,
  GATE_IMPACT_REPAIR_NTD,
  TRA_PRE_ALARM_MIN_SEC,
  TRA_TRAIN_INACTIVE_ETA,
  TRA_TRAIN_SLOT_COUNT,
  YELLOW_BOX_FINE_NTD,
  attemptBaggageHandoff,
  createTraCrossingState,
  evaluateCrossingCompliance,
  scheduleTraTrain,
  stepTraCrossing,
} from "../../src/courier/m18/m18TraLevelCrossingController.ts";

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("1. initializes OPEN crossing with Float32Array(4) inactive train ETA slots", () => {
  const state = createTraCrossingState();

  assert.equal(state.phase, CROSSING_PHASE.OPEN);
  assert.equal(state.gatePosition01, 0);
  assert.equal(state.flasherActive, 0);
  assert.ok(state.trainEtaSec instanceof Float32Array);
  assert.equal(state.trainEtaSec.length, TRA_TRAIN_SLOT_COUNT);
  for (let i = 0; i < TRA_TRAIN_SLOT_COUNT; i += 1) {
    assert.equal(state.trainEtaSec[i], TRA_TRAIN_INACTIVE_ETA);
  }
});

test("2. approaching train triggers OPEN -> PRE_ALARM and activates twin flasher", () => {
  const state = createTraCrossingState();
  assert.equal(scheduleTraTrain(state, 0, 20), true);

  const mask = stepTraCrossing(state, 0.25, 40, 10, false);
  assert.notEqual(mask & CROSSING_EVENT_PHASE_CHANGED, 0);
  assert.equal(state.phase, CROSSING_PHASE.PRE_ALARM);
  assert.equal(state.flasherActive, 1);
  assert.equal(state.gatePosition01, 0);
  assert.equal(state.cycleId, 1);
});

test("3. invariant: gate never lowers before PRE_ALARM completes (>= 10.0s)", () => {
  const state = createTraCrossingState();
  scheduleTraTrain(state, 0, 20);

  stepTraCrossing(state, 0.25, 30, 0, false);
  assert.equal(state.phase, CROSSING_PHASE.PRE_ALARM);

  for (let i = 0; i < 99; i += 1) {
    stepTraCrossing(state, 0.1, 30, 0, false);
    assert.equal(state.phase, CROSSING_PHASE.PRE_ALARM);
    assert.equal(state.gatePosition01, 0);
  }

  stepTraCrossing(state, 0.1, 30, 0, false);
  assert.equal(state.phase, CROSSING_PHASE.GATE_CLOSING);
  assert.equal(state.gatePosition01, 0);

  stepTraCrossing(state, 0.5, 30, 0, false);
  assert.ok(state.gatePosition01 > 0);
});

test("4. GATE_CLOSING lowers gate smoothly over 4.0s and enters CLOSED", () => {
  const state = createTraCrossingState();
  scheduleTraTrain(state, 0, 20);

  stepTraCrossing(state, 0.25, 25, 0, false);
  stepTraCrossing(state, TRA_PRE_ALARM_MIN_SEC, 25, 0, false);
  assert.equal(state.phase, CROSSING_PHASE.GATE_CLOSING);

  stepTraCrossing(state, 2.0, 25, 0, false);
  assert.equal(state.phase, CROSSING_PHASE.GATE_CLOSING);
  assert.ok(Math.abs(state.gatePosition01 - 0.5) < 1e-6);

  stepTraCrossing(state, 2.0, 25, 0, false);
  assert.equal(state.phase, CROSSING_PHASE.CLOSED);
  assert.equal(state.gatePosition01, 1);
});

test("5. twin-flasher alternates at 2 Hz while active and resets when OPEN", () => {
  const state = createTraCrossingState();
  scheduleTraTrain(state, 0, 18);

  stepTraCrossing(state, 0.25, 30, 0, false);
  assert.equal(state.flasherActive, 1);

  stepTraCrossing(state, 0.25, 30, 0, false);
  const sideA = state.flasherSide;
  stepTraCrossing(state, 0.5, 30, 0, false);
  const sideB = state.flasherSide;
  assert.notEqual(sideA, sideB);

  stepTraCrossing(state, 40, 30, 0, false);
  assert.equal(state.phase, CROSSING_PHASE.OPEN);
  assert.equal(state.flasherActive, 0);
  assert.equal(state.flasherSide, 0);
});

test("6. completes full crossing cycle through train passage and REOPENING back to OPEN", () => {
  const state = createTraCrossingState();
  scheduleTraTrain(state, 0, 18);

  let sawClosed = false;
  let sawPassing = false;
  let sawReopening = false;

  for (let i = 0; i < 160; i += 1) {
    const mask = stepTraCrossing(state, 0.25, 25, 0, false);
    if (state.phase === CROSSING_PHASE.CLOSED) sawClosed = true;
    if ((mask & CROSSING_EVENT_TRAIN_PASSING) !== 0) sawPassing = true;
    if (state.phase === CROSSING_PHASE.REOPENING) sawReopening = true;
  }

  assert.equal(sawClosed, true);
  assert.equal(sawPassing, true);
  assert.equal(sawReopening, true);
  assert.equal(state.phase, CROSSING_PHASE.OPEN);
  assert.equal(state.gatePosition01, 0);
});

test("7. yellow box occupancy during OPEN or PRE_ALARM does not trigger fine", () => {
  const state = createTraCrossingState();
  stepTraCrossing(state, 1.0, 0, 0, true);
  assert.equal(state.yellowBoxFineTotalNtd, 0);

  scheduleTraTrain(state, 0, 20);
  stepTraCrossing(state, 0.25, 0, 0, true);
  stepTraCrossing(state, 9.0, 0, 0, true);
  assert.equal(state.phase, CROSSING_PHASE.PRE_ALARM);
  assert.equal(state.yellowBoxFineTotalNtd, 0);
  assert.equal(state.yellowBoxViolationCount, 0);
});

test("8. invariant: inYellowBox && phase >= GATE_CLOSING fines NT$3,600 exactly once per cycle", () => {
  const state = createTraCrossingState();
  scheduleTraTrain(state, 0, 20);

  stepTraCrossing(state, 0.25, 0, 0, false);
  stepTraCrossing(state, 9.75, 0, 0, false);
  assert.equal(state.phase, CROSSING_PHASE.PRE_ALARM);

  let fineEvents = 0;
  for (let i = 0; i < 100; i += 1) {
    const mask = stepTraCrossing(state, 0.25, 0, 0, true);
    if ((mask & CROSSING_EVENT_YELLOW_BOX_FINE) !== 0) {
      fineEvents += 1;
    }
  }

  assert.equal(fineEvents, 1);
  assert.equal(state.yellowBoxViolationCount, 1);
  assert.equal(state.yellowBoxFineTotalNtd, YELLOW_BOX_FINE_NTD);
});

test("9. second distinct crossing cycle resets yellow-box fine latch cleanly", () => {
  const state = createTraCrossingState();

  scheduleTraTrain(state, 0, 18);
  stepTraCrossing(state, 35, 0, 0, true);
  assert.equal(state.phase, CROSSING_PHASE.OPEN);
  assert.equal(state.yellowBoxFineTotalNtd, YELLOW_BOX_FINE_NTD);

  scheduleTraTrain(state, 1, 18);
  stepTraCrossing(state, 35, 0, 0, true);
  assert.equal(state.phase, CROSSING_PHASE.OPEN);
  assert.equal(state.cycleId, 2);
  assert.equal(state.yellowBoxViolationCount, 2);
  assert.equal(state.yellowBoxFineTotalNtd, YELLOW_BOX_FINE_NTD * 2);
});

test("10. gate impact charges NT$8,000 repair fee once per cycle when moving into lowered gate", () => {
  const state = createTraCrossingState();
  scheduleTraTrain(state, 0, 20);

  stepTraCrossing(state, 12.25, 10, 0, false);
  assert.equal(state.phase, CROSSING_PHASE.GATE_CLOSING);
  assert.ok(state.gatePosition01 >= 0.5);

  const m1 = stepTraCrossing(state, 0.25, 0.8, 6.5, false);
  const m2 = stepTraCrossing(state, 0.25, 0.5, 5.0, false);

  assert.notEqual(m1 & CROSSING_EVENT_GATE_IMPACT, 0);
  assert.equal(m2 & CROSSING_EVENT_GATE_IMPACT, 0);
  assert.equal(state.gateImpactCount, 1);
  assert.equal(state.gateImpactTotalNtd, GATE_IMPACT_REPAIR_NTD);
});

test("11. stopped or distant vehicle does not trigger gate impact penalty", () => {
  const state = createTraCrossingState();
  scheduleTraTrain(state, 0, 18);

  stepTraCrossing(state, 15, 0.5, 0, false);
  stepTraCrossing(state, 2, 5.0, 12, false);

  assert.equal(state.gateImpactCount, 0);
  assert.equal(state.gateImpactTotalNtd, 0);
});

test("12. invariant: short-ETA train is held by ATP and never intersects OPEN gate", () => {
  const state = createTraCrossingState();
  scheduleTraTrain(state, 0, 3.0);

  let sawAtpHold = false;
  for (let i = 0; i < 120; i += 1) {
    const mask = stepTraCrossing(state, 0.25, 30, 0, false);
    if ((mask & CROSSING_EVENT_ATP_HOLD) !== 0) {
      sawAtpHold = true;
    }
    if (state.trainPassingNow === 1) {
      assert.equal(state.phase, CROSSING_PHASE.CLOSED);
    }
  }

  assert.equal(sawAtpHold, true);
  assert.equal(state.trainIntersectedOpenGateCount, 0);
  assert.equal(state.earlyGateLowerCount, 0);
});

test("13. overlapping trains across 4 ETA slots keep gate CLOSED until all trains clear", () => {
  const state = createTraCrossingState();
  scheduleTraTrain(state, 0, 16);
  scheduleTraTrain(state, 1, 22);
  scheduleTraTrain(state, 2, 28);
  scheduleTraTrain(state, 3, 34);

  stepTraCrossing(state, 14.5, 30, 0, false);
  assert.equal(state.phase, CROSSING_PHASE.CLOSED);

  stepTraCrossing(state, 20, 30, 0, false);
  assert.equal(state.phase, CROSSING_PHASE.CLOSED);

  stepTraCrossing(state, 15, 30, 0, false);
  assert.equal(state.phase, CROSSING_PHASE.OPEN);
  assert.equal(state.trainIntersectedOpenGateCount, 0);
});

test("14. train arriving during REOPENING restarts PRE_ALARM and maintains all invariants", () => {
  const state = createTraCrossingState();
  scheduleTraTrain(state, 0, 15);

  let reachedReopening = false;
  for (let i = 0; i < 120; i += 1) {
    stepTraCrossing(state, 0.25, 25, 0, false);
    if (state.phase === CROSSING_PHASE.REOPENING) {
      reachedReopening = true;
      scheduleTraTrain(state, 1, 8);
      break;
    }
  }

  assert.equal(reachedReopening, true);
  stepTraCrossing(state, 0.25, 25, 0, false);
  assert.equal(state.phase, CROSSING_PHASE.PRE_ALARM);

  stepTraCrossing(state, 30, 25, 0, false);
  assert.equal(state.trainIntersectedOpenGateCount, 0);
  assert.equal(state.earlyGateLowerCount, 0);
});

test("15. station baggage office express handoff window opens, accepts one handoff, and closes", () => {
  const state = createTraCrossingState(10, 25);

  assert.equal(attemptBaggageHandoff(state, true), false);
  assert.equal(stepTraCrossing(state, 0, 20, 0, false), CROSSING_EVENT_NONE);

  const mOpen = stepTraCrossing(state, 10, 20, 0, false);
  assert.notEqual(mOpen & CROSSING_EVENT_BAGGAGE_WINDOW_OPEN, 0);
  assert.equal(state.baggageWindowOpen, 1);

  assert.equal(attemptBaggageHandoff(state, false), false);
  assert.equal(attemptBaggageHandoff(state, true), true);
  assert.equal(attemptBaggageHandoff(state, true), false);

  const mClose = stepTraCrossing(state, 16, 20, 0, false);
  assert.notEqual(mClose & CROSSING_EVENT_BAGGAGE_WINDOW_CLOSED, 0);
  assert.equal(state.baggageWindowOpen, 0);
});

test("16. seeded deterministic fuzz and evaluateCrossingCompliance audit across 60 scenarios", () => {
  const runScenario = (seed: number) => {
    const rng = createMulberry32(seed);
    const state = createTraCrossingState(15, 90);

    for (let tick = 0; tick < 180; tick += 1) {
      if (rng() < 0.08) {
        const slot = Math.floor(rng() * TRA_TRAIN_SLOT_COUNT);
        if ((state.trainEtaSec[slot] ?? TRA_TRAIN_INACTIVE_ETA) <= -100) {
          scheduleTraTrain(state, slot, 2 + rng() * 26);
        }
      }

      const dt = 0.25 + rng() * 1.25;
      const dist = rng() * 12;
      const speed = rng() * 10;
      const inYellowBox = rng() < 0.2;

      stepTraCrossing(state, dt, dist, speed, inYellowBox);

      if (state.trainPassingNow === 1) {
        assert.notEqual(state.phase, CROSSING_PHASE.OPEN);
      }
      if (state.phase === CROSSING_PHASE.PRE_ALARM) {
        assert.equal(state.gatePosition01, 0);
      }
    }

    return evaluateCrossingCompliance(state);
  };

  for (let seed = 3301; seed <= 3360; seed += 1) {
    const reportA = runScenario(seed);
    const reportB = runScenario(seed);

    assert.deepEqual(reportA, reportB);
    assert.equal(reportA.preAlarmInvariantOk, true);
    assert.equal(reportA.trainOpenGateInvariantOk, true);
    assert.equal(
      reportA.yellowBoxFineTotalNtd,
      reportA.yellowBoxViolationCount * YELLOW_BOX_FINE_NTD,
    );
    assert.equal(
      reportA.gateImpactTotalNtd,
      reportA.gateImpactCount * GATE_IMPACT_REPAIR_NTD,
    );
  }
});
