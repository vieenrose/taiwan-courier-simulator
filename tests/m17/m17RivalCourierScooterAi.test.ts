// FILE: tests/m17/m17RivalCourierScooterAi.test.ts

import test from "node:test";
import assert from "node:assert/strict";
import {
  CENTER_STAND_DWELL_SEC,
  CURB_MAX_LEGAL_OFFSET_M,
  MAX_CRUISE_SPEED_MPS,
  MAX_RIVALS,
  MIN_STANDSTILL_GAP_M,
  RIVAL_BRAND_HUADONG,
  RIVAL_BRAND_NAMES_ZH,
  RIVAL_BRAND_PACIFIC,
  RIVAL_MODE_CRUISE,
  RIVAL_MODE_CURB_DISMOUNT,
  RIVAL_MODE_TWO_STAGE_WAIT,
  RIVAL_MODE_YIELD_PLAYER_BAY,
  createRivalCourierScooterAi,
} from "../../src/courier/m17/m17RivalCourierScooterAi";
import type { RivalPlayerState } from "../../src/courier/m17/m17RivalCourierScooterAi";

function makeClearPlayerState(): RivalPlayerState {
  return {
    x: 500,
    z: 500,
    headingRad: 0,
    speedMps: 0,
    bayActive: false,
    bayX: 500,
    bayZ: 500,
    bayRadiusM: 3.0,
  };
}

test("1. enforces fixed MAX_RIVALS=8 SoA pool and Traditional Chinese parody brands only", () => {
  const ai = createRivalCourierScooterAi(2026);
  assert.equal(MAX_RIVALS, 8);
  assert.equal(ai.active.length, 8);
  assert.equal(ai.posX.length, 8);
  assert.equal(ai.posZ.length, 8);
  assert.deepEqual([...RIVAL_BRAND_NAMES_ZH], ["太平洋快送", "花東急便"]);

  const s0 = ai.spawnRival({
    brand: RIVAL_BRAND_PACIFIC,
    laneId: 0,
    x: 0,
    z: 0,
    headingRad: 0,
    desiredSpeedMps: 9.0,
  });
  const s1 = ai.spawnRival({
    brand: RIVAL_BRAND_HUADONG,
    laneId: 1,
    x: 0,
    z: 10,
    headingRad: 0,
    desiredSpeedMps: 9.0,
  });
  assert.equal(ai.getBrandNameZh(s0), "太平洋快送");
  assert.equal(ai.getBrandNameZh(s1), "花東急便");
});

test("2. rejects spawns beyond MAX_RIVALS=8 without allocating or expanding pools", () => {
  const ai = createRivalCourierScooterAi(2027);
  for (let i = 0; i < MAX_RIVALS; i++) {
    const slot = ai.spawnRival({
      brand: i % 2 === 0 ? RIVAL_BRAND_PACIFIC : RIVAL_BRAND_HUADONG,
      laneId: i,
      x: i * 15,
      z: 0,
      headingRad: 0,
      desiredSpeedMps: 8.5,
    });
    assert.equal(slot, i);
  }
  const overflow = ai.spawnRival({
    brand: RIVAL_BRAND_PACIFIC,
    laneId: 9,
    x: 200,
    z: 0,
    headingRad: 0,
    desiredSpeedMps: 8.5,
  });
  assert.equal(overflow, -1);
  assert.equal(ai.active.length, MAX_RIVALS);
});

test("3. advances cruising scooters kinematically up to MAX_CRUISE_SPEED_MPS", () => {
  const ai = createRivalCourierScooterAi(2028);
  const slot = ai.spawnRival({
    brand: RIVAL_BRAND_PACIFIC,
    laneId: 0,
    x: 0,
    z: 0,
    headingRad: 0,
    desiredSpeedMps: 20.0,
  });
  const player = makeClearPlayerState();

  for (let t = 1; t <= 60; t++) {
    ai.stepRivals(0.2, t, player);
  }

  assert.equal(ai.mode[slot], RIVAL_MODE_CRUISE);
  assert.ok(ai.posX[slot] > 80);
  assert.ok(ai.speedMps[slot] <= MAX_CRUISE_SPEED_MPS + 1e-5);
});

test("4. executes legal arcade curb stop without exceeding CURB_MAX_LEGAL_OFFSET_M", () => {
  const ai = createRivalCourierScooterAi(2029);
  const slot = ai.spawnRival({
    brand: RIVAL_BRAND_HUADONG,
    laneId: 0,
    x: 0,
    z: 0,
    headingRad: 0,
    desiredSpeedMps: 8.0,
  });
  assert.equal(ai.assignCurbStop(slot, 12, 0), true);

  const player = makeClearPlayerState();
  let summary = ai.stepRivals(0.1, 1, player);
  for (let t = 2; t <= 80; t++) {
    summary = ai.stepRivals(0.1, t, player);
    assert.ok(ai.lateralOffsetM[slot] <= CURB_MAX_LEGAL_OFFSET_M);
  }
  assert.equal(summary.arcadeIntrusionCount, 0);
});

test("5. engages center stand and rider dismount at zero speed then remounts cleanly", () => {
  const ai = createRivalCourierScooterAi(2030);
  const slot = ai.spawnRival({
    brand: RIVAL_BRAND_PACIFIC,
    laneId: 0,
    x: 0,
    z: 0,
    headingRad: 0,
    desiredSpeedMps: 7.0,
  });
  ai.assignCurbStop(slot, 6, 0);
  const player = makeClearPlayerState();

  let sawDismount = false;
  let tick = 0;
  for (let i = 0; i < 60; i++) {
    tick += 1;
    ai.stepRivals(0.1, tick, player);
    if (ai.mode[slot] === RIVAL_MODE_CURB_DISMOUNT) {
      sawDismount = true;
      assert.equal(ai.speedMps[slot], 0);
      assert.equal(ai.centerStandDown[slot], 1);
      assert.equal(ai.riderDismounted[slot], 1);
      break;
    }
  }
  assert.equal(sawDismount, true);

  const dwellSteps = Math.ceil((CENTER_STAND_DWELL_SEC + 1.0) / 0.2);
  for (let i = 0; i < dwellSteps; i++) {
    tick += 1;
    ai.stepRivals(0.2, tick, player);
  }
  assert.equal(ai.centerStandDown[slot], 0);
  assert.equal(ai.riderDismounted[slot], 0);
  assert.equal(ai.curbStopsCompleted[slot], 1);
  assert.equal(ai.mode[slot], RIVAL_MODE_CRUISE);
});

test("6. enters two-stage left-turn waiting box and holds at zero speed until orthogonal green", () => {
  const ai = createRivalCourierScooterAi(2031);
  const player = makeClearPlayerState();
  for (let t = 1; t <= 11; t++) {
    ai.stepRivals(1.0, t, player);
  }

  const slot = ai.spawnRival({
    brand: RIVAL_BRAND_HUADONG,
    laneId: 0,
    x: 0,
    z: 0,
    headingRad: 0,
    desiredSpeedMps: 6.0,
  });
  ai.assignTwoStageLeftTurn(slot, 4, 0);

  let waitingObserved = false;
  for (let t = 12; t <= 40; t++) {
    const s = ai.stepRivals(0.1, t, player);
    if (ai.mode[slot] === RIVAL_MODE_TWO_STAGE_WAIT) {
      waitingObserved = true;
      assert.equal(ai.speedMps[slot], 0);
      assert.equal(s.twoStageWaitCount, 1);
      break;
    }
  }
  assert.equal(waitingObserved, true);
});

test("7. releases orthogonally (+PI/2) from two-stage box on cross-street green phase", () => {
  const ai = createRivalCourierScooterAi(2032);
  const player = makeClearPlayerState();

  for (let t = 1; t <= 11; t++) {
    ai.stepRivals(1.0, t, player);
  }

  const slot = ai.spawnRival({
    brand: RIVAL_BRAND_PACIFIC,
    laneId: 0,
    x: 0,
    z: 0,
    headingRad: 0,
    desiredSpeedMps: 8.0,
  });
  ai.assignTwoStageLeftTurn(slot, 4, 0);

  let tick = 11;
  for (let i = 0; i < 150; i++) {
    tick += 1;
    ai.stepRivals(0.1, tick, player);
  }

  assert.equal(ai.twoStageTurnsCompleted[slot], 1);
  assert.ok(Math.abs(ai.headingRad[slot] - Math.PI * 0.5) < 1e-6);
  assert.ok(ai.posZ[slot] > 5.0);
});

test("8. maintains headway-safe following gap >= MIN_STANDSTILL_GAP_M behind slower lead scooter", () => {
  const ai = createRivalCourierScooterAi(2033);
  const lead = ai.spawnRival({
    brand: RIVAL_BRAND_PACIFIC,
    laneId: 1,
    x: 15,
    z: 0,
    headingRad: 0,
    desiredSpeedMps: 4.0,
  });
  const trail = ai.spawnRival({
    brand: RIVAL_BRAND_HUADONG,
    laneId: 1,
    x: 0,
    z: 0,
    headingRad: 0,
    desiredSpeedMps: 11.5,
  });

  const player = makeClearPlayerState();
  for (let t = 1; t <= 120; t++) {
    const s = ai.stepRivals(0.1, t, player);
    assert.ok(ai.posX[lead] > ai.posX[trail]);
    assert.ok(s.minInterRivalGapM >= MIN_STANDSTILL_GAP_M - 0.15);
  }
});

test("9. preserves collision-free invariant against active player loading bay", () => {
  const ai = createRivalCourierScooterAi(2034);
  const slot = ai.spawnRival({
    brand: RIVAL_BRAND_PACIFIC,
    laneId: 0,
    x: 0,
    z: 0,
    headingRad: 0,
    desiredSpeedMps: 10.0,
  });

  const player: RivalPlayerState = {
    x: 20,
    z: 0,
    headingRad: 0,
    speedMps: 0,
    bayActive: true,
    bayX: 20,
    bayZ: 0,
    bayRadiusM: 3.5,
  };

  let yielded = false;
  let last = ai.stepRivals(0.1, 1, player);
  for (let t = 2; t <= 100; t++) {
    last = ai.stepRivals(0.1, t, player);
    assert.equal(last.playerBayCollisionCount, 0);
    assert.ok(last.minPlayerBayClearanceM >= 0);
    if (ai.mode[slot] === RIVAL_MODE_YIELD_PLAYER_BAY) {
      yielded = true;
    }
  }
  assert.equal(yielded, true);
  assert.equal(ai.speedMps[slot], 0);
});

test("10. resumes cruise cleanly once active player loading bay clears", () => {
  const ai = createRivalCourierScooterAi(2035);
  const slot = ai.spawnRival({
    brand: RIVAL_BRAND_HUADONG,
    laneId: 0,
    x: 0,
    z: 0,
    headingRad: 0,
    desiredSpeedMps: 9.0,
  });

  const player: RivalPlayerState = {
    x: 15,
    z: 0,
    headingRad: 0,
    speedMps: 0,
    bayActive: true,
    bayX: 15,
    bayZ: 0,
    bayRadiusM: 3.0,
  };

  for (let t = 1; t <= 60; t++) {
    ai.stepRivals(0.1, t, player);
  }
  assert.equal(ai.mode[slot], RIVAL_MODE_YIELD_PLAYER_BAY);

  const stoppedX = ai.posX[slot];
  player.bayActive = false;
  for (let t = 61; t <= 90; t++) {
    ai.stepRivals(0.1, t, player);
  }
  assert.equal(ai.mode[slot], RIVAL_MODE_CRUISE);
  assert.ok(ai.posX[slot] > stoppedX + 5.0);
});

test("11. defers curb stop when curb target overlaps an active player bay without colliding", () => {
  const ai = createRivalCourierScooterAi(2036);
  const slot = ai.spawnRival({
    brand: RIVAL_BRAND_PACIFIC,
    laneId: 0,
    x: 0,
    z: 0,
    headingRad: 0,
    desiredSpeedMps: 8.0,
  });
  ai.assignCurbStop(slot, 18, 0);

  const player: RivalPlayerState = {
    x: 18,
    z: 0,
    headingRad: 0,
    speedMps: 0,
    bayActive: true,
    bayX: 18,
    bayZ: 0,
    bayRadiusM: 3.5,
  };

  let last = ai.stepRivals(0.1, 1, player);
  for (let t = 2; t <= 80; t++) {
    last = ai.stepRivals(0.1, t, player);
    assert.equal(last.playerBayCollisionCount, 0);
  }
  assert.equal(ai.mode[slot], RIVAL_MODE_YIELD_PLAYER_BAY);
  assert.equal(ai.curbStopsCompleted[slot], 0);
});

test("12. guards against NaN, Infinity, negative dt/tick, and malformed playerState", () => {
  const ai = createRivalCourierScooterAi(Number.NaN);
  const slot = ai.spawnRival({
    brand: RIVAL_BRAND_PACIFIC,
    laneId: 0,
    x: Number.NaN,
    z: Number.POSITIVE_INFINITY,
    headingRad: Number.NaN,
    desiredSpeedMps: Number.POSITIVE_INFINITY,
  });

  const malformedPlayer: RivalPlayerState = {
    x: Number.NaN,
    z: Number.NEGATIVE_INFINITY,
    headingRad: Number.NaN,
    speedMps: Number.NaN,
    bayActive: true,
    bayX: Number.NaN,
    bayZ: Number.NaN,
    bayRadiusM: Number.NaN,
  };

  const s1 = ai.stepRivals(Number.NaN, -5, malformedPlayer);
  const s2 = ai.stepRivals(Number.POSITIVE_INFINITY, Number.NaN, malformedPlayer);
  const s3 = ai.stepRivals(-2.0, 3, malformedPlayer);

  assert.equal(Number.isFinite(ai.posX[slot]), true);
  assert.equal(Number.isFinite(ai.posZ[slot]), true);
  assert.equal(Number.isFinite(ai.speedMps[slot]), true);
  assert.equal(Number.isFinite(s1.simTimeSec), true);
  assert.equal(Number.isFinite(s2.simTimeSec), true);
  assert.equal(Number.isFinite(s3.simTimeSec), true);
});

test("13. produces bit-identical deterministic trajectories across repeated seeded runs", () => {
  const run = () => {
    const ai = createRivalCourierScooterAi(0x17beef);
    ai.spawnRival({
      brand: RIVAL_BRAND_PACIFIC,
      laneId: 0,
      x: 0,
      z: 0,
      headingRad: 0,
      desiredSpeedMps: 9.5,
    });
    ai.spawnRival({
      brand: RIVAL_BRAND_HUADONG,
      laneId: 0,
      x: -10,
      z: 0,
      headingRad: 0,
      desiredSpeedMps: 10.5,
    });
    const player = makeClearPlayerState();
    for (let t = 1; t <= 50; t++) {
      ai.stepRivals(0.1, t, player);
    }
    return [ai.posX[0], ai.posZ[0], ai.speedMps[0], ai.posX[1], ai.posZ[1], ai.speedMps[1]];
  };

  assert.deepEqual(run(), run());
});

test("14. preserves zero-GC hot path with reused summary reference and fixed TypedArray buffers", () => {
  const ai = createRivalCourierScooterAi(2039);
  ai.spawnRival({
    brand: RIVAL_BRAND_PACIFIC,
    laneId: 0,
    x: 0,
    z: 0,
    headingRad: 0,
    desiredSpeedMps: 8.0,
  });
  const posXBuf = ai.posX.buffer;
  const modeBuf = ai.mode.buffer;
  const player = makeClearPlayerState();

  const ref1 = ai.stepRivals(0.1, 1, player);
  const ref2 = ai.stepRivals(0.1, 2, player);

  assert.equal(ref1, ref2);
  assert.equal(ai.posX.buffer, posXBuf);
  assert.equal(ai.mode.buffer, modeBuf);
});
