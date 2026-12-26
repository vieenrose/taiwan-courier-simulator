import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  M16_ROCKFALL_SITES,
  MAX_ROCKFALL_AI_AGENTS,
  ROCKFALL_ALL_RED_CLEARANCE_SEC,
  ROCKFALL_CHOKE_LENGTH_M,
  ROCKFALL_FULL_CYCLE_SEC,
  ROCKFALL_GREEN_DURATION_SEC,
  ROCKFALL_RED_LIGHT_FINE_NT,
  ROCKFALL_RED_LIGHT_SAFETY_DEDUCTION,
  buildRockfallZoneGeometryLayout,
  createRockfallSignalDirector,
  evaluatePlayerStopBarEntry,
  getRockfallFleetLawConstant,
  resetRockfallSignalDirector,
  spawnRockfallAiVehicle,
  stepRockfallSignalDirector,
} from '../../src/courier/m16/m16RockfallSignalDirector';

describe('M16 RockfallSignalDirector — 落石警戒單線雙向管制 State Machine & Queue Safety', () => {
  it('anchors both 台9線 392.5K 太麻里 and 421.5K 尚武 sites with exact 260 m choke length', () => {
    assert.equal(getRockfallFleetLawConstant(), 0);
    assert.equal(M16_ROCKFALL_SITES.TAI9_392K5_TAIMALI.chokeLengthM, 260.0);
    assert.equal(
      M16_ROCKFALL_SITES.TAI9_392K5_TAIMALI.northStopBarRouteM -
        M16_ROCKFALL_SITES.TAI9_392K5_TAIMALI.southStopBarRouteM,
      260.0,
    );
    assert.equal(M16_ROCKFALL_SITES.TAI9_421K5_SHANGWU.chokeLengthM, 260.0);
    assert.equal(ROCKFALL_FULL_CYCLE_SEC, 114.0);
  });

  it('initializes at NORTH_GREEN with 45 s northbound green countdown and 57 s southbound red wait', () => {
    const dir = createRockfallSignalDirector('TAI9_392K5_TAIMALI');
    assert.equal(dir.phase, 'NORTH_GREEN');
    assert.equal(dir.northboundAspect, 'GREEN');
    assert.equal(dir.southboundAspect, 'RED');
    assert.equal(dir.northboundCountdownSec, 45);
    assert.equal(dir.southboundCountdownSec, 57);
    assert.equal(dir.headOnChokeCollisions, 0);
  });

  it('transitions deterministically from NORTH_GREEN (45 s) to ALL_RED_CLEARANCE (12 s)', () => {
    const dir = createRockfallSignalDirector();
    stepRockfallSignalDirector(dir, 44.5);
    assert.equal(dir.phase, 'NORTH_GREEN');
    assert.equal(dir.northboundCountdownSec, 1);

    stepRockfallSignalDirector(dir, 0.6);
    assert.equal(dir.phase, 'ALL_RED_CLEARANCE');
    assert.equal(dir.northboundAspect, 'RED');
    assert.equal(dir.southboundAspect, 'RED');
    assert.equal(dir.southboundCountdownSec, 12);
  });

  it('transitions from first ALL_RED_CLEARANCE (12 s) to SOUTH_GREEN (45 s)', () => {
    const dir = createRockfallSignalDirector();
    stepRockfallSignalDirector(dir, ROCKFALL_GREEN_DURATION_SEC + ROCKFALL_ALL_RED_CLEARANCE_SEC + 0.2);
    assert.equal(dir.phase, 'SOUTH_GREEN');
    assert.equal(dir.northboundAspect, 'RED');
    assert.equal(dir.southboundAspect, 'GREEN');
    assert.equal(dir.southboundCountdownSec, 45);
    assert.equal(dir.northboundCountdownSec, 57);
  });

  it('transitions from SOUTH_GREEN (45 s) to second ALL_RED_CLEARANCE (12 s) and back to NORTH_GREEN', () => {
    const dir = createRockfallSignalDirector();
    stepRockfallSignalDirector(dir, 102.2);
    assert.equal(dir.phase, 'ALL_RED_CLEARANCE');
    assert.equal(dir.northboundAspect, 'RED');
    assert.equal(dir.southboundAspect, 'RED');

    stepRockfallSignalDirector(dir, 12.0);
    assert.equal(dir.phase, 'NORTH_GREEN');
    assert.equal(dir.northboundAspect, 'GREEN');
    assert.equal(dir.completedPhaseTransitions, 4);
  });

  it('holds emergency all-red occupancy interlock if a slow vehicle has not finished clearing the 260 m choke', () => {
    const dir = createRockfallSignalDirector();
    stepRockfallSignalDirector(dir, 44.9);
    // Inject a slow northbound tractor/truck midway inside the 260 m choke right as green ends
    const slot = spawnRockfallAiVehicle(dir, {
      direction: 'NORTHBOUND',
      localPosSM: 80.0,
      initialSpeedMps: 6.0,
      desiredSpeedMps: 6.5,
    });
    assert.ok(slot >= 0);

    // Step past the nominal 12 s ALL_RED_CLEARANCE window (needs ~28 s to exit 260 m at 6.5 m/s)
    stepRockfallSignalDirector(dir, 14.0);
    assert.equal(dir.phase, 'ALL_RED_CLEARANCE');
    assert.equal(dir.allRedOccupancyHoldActive, true);
    assert.equal(dir.southboundAspect, 'RED');

    // Once the slow vehicle clears s >= 260 m, SOUTH_GREEN releases immediately
    stepRockfallSignalDirector(dir, 20.0);
    assert.equal(dir.allRedOccupancyHoldActive, false);
    assert.equal(dir.phase, 'SOUTH_GREEN');
    assert.equal(dir.headOnChokeCollisions, 0);
  });

  it('holds southbound AI vehicles cleanly behind the north stop bar (s >= 260 m) during NORTH_GREEN', () => {
    const dir = createRockfallSignalDirector();
    const s0 = spawnRockfallAiVehicle(dir, {
      direction: 'SOUTHBOUND',
      localPosSM: 274.0,
      initialSpeedMps: 10.0,
      desiredSpeedMps: 14.0,
      halfLengthM: 2.4,
    });
    const s1 = spawnRockfallAiVehicle(dir, {
      direction: 'SOUTHBOUND',
      localPosSM: 292.0,
      initialSpeedMps: 10.0,
      desiredSpeedMps: 14.0,
      halfLengthM: 2.4,
    });

    for (let t = 0; t < 300; t += 1) {
      stepRockfallSignalDirector(dir, 0.1);
    }
    assert.equal(dir.phase, 'NORTH_GREEN');
    assert.ok((dir.agentPosSM[s0] ?? 0) > ROCKFALL_CHOKE_LENGTH_M);
    assert.ok((dir.agentPosSM[s1] ?? 0) > (dir.agentPosSM[s0] ?? 0) + 4.5);
    assert.equal(dir.agentSpeedMps[s0], 0.0);
    assert.equal(dir.southboundQueuedCount, 2);
  });

  it('holds northbound AI vehicles cleanly behind the south stop bar (s <= 0 m) during SOUTH_GREEN', () => {
    const dir = createRockfallSignalDirector();
    stepRockfallSignalDirector(dir, 57.5);
    assert.equal(dir.phase, 'SOUTH_GREEN');

    const n0 = spawnRockfallAiVehicle(dir, {
      direction: 'NORTHBOUND',
      localPosSM: -16.0,
      initialSpeedMps: 9.5,
      desiredSpeedMps: 13.0,
      halfLengthM: 2.4,
    });
    for (let t = 0; t < 200; t += 1) {
      stepRockfallSignalDirector(dir, 0.1);
    }
    assert.ok((dir.agentPosSM[n0] ?? 1) < 0.0);
    assert.equal(dir.agentSpeedMps[n0], 0.0);
    assert.equal(dir.northboundQueuedCount, 1);
  });

  it('maintains strictly 0 head-on choke collisions across 3 full cycles with opposing bi-directional queues', () => {
    const dir = createRockfallSignalDirector('TAI9_421K5_SHANGWU');
    for (let k = 0; k < 6; k += 1) {
      spawnRockfallAiVehicle(dir, {
        direction: 'NORTHBOUND',
        localPosSM: -10.0 - k * 15.0,
        initialSpeedMps: 8.0,
        desiredSpeedMps: 14.0,
      });
      spawnRockfallAiVehicle(dir, {
        direction: 'SOUTHBOUND',
        localPosSM: 270.0 + k * 15.0,
        initialSpeedMps: 8.0,
        desiredSpeedMps: 14.0,
      });
    }

    const totalSteps = Math.round((ROCKFALL_FULL_CYCLE_SEC * 3) / 0.05);
    for (let step = 0; step < totalSteps; step += 1) {
      stepRockfallSignalDirector(dir, 0.05);
      assert.equal(dir.headOnChokeCollisions, 0);
    }
    assert.ok(dir.completedPhaseTransitions >= 12);
  });

  it('prevents late-green AI entry when remaining green + clearance cannot clear the 260 m choke', () => {
    const dir = createRockfallSignalDirector();
    stepRockfallSignalDirector(dir, 44.0); // Only 1.0s left in NORTH_GREEN (< 2.0s guard)
    const lateSlot = spawnRockfallAiVehicle(dir, {
      direction: 'NORTHBOUND',
      localPosSM: -6.0,
      initialSpeedMps: 4.0,
      desiredSpeedMps: 12.0,
      halfLengthM: 2.2,
    });
    for (let i = 0; i < 40; i += 1) {
      stepRockfallSignalDirector(dir, 0.05);
    }
    assert.ok((dir.agentPosSM[lateSlot] ?? 1) < 0.0);
  });

  it('allows legal player choke entry on GREEN with NT$0 fine and 0 violations', () => {
    const dir = createRockfallSignalDirector();
    assert.equal(dir.northboundAspect, 'GREEN');
    const before = evaluatePlayerStopBarEntry(dir, 'NORTHBOUND', -3.0);
    const enter = evaluatePlayerStopBarEntry(dir, 'NORTHBOUND', 4.0);
    assert.equal(before.violated, false);
    assert.equal(enter.violated, false);
    assert.equal(enter.fineAmountNt, 0);
    assert.equal(dir.playerViolationCount, 0);
  });

  it('penalizes player red-light intrusion during opposing green with NT$1,800 fine and 25 safety pts', () => {
    const dir = createRockfallSignalDirector();
    // During NORTH_GREEN, SOUTHBOUND signal is RED
    evaluatePlayerStopBarEntry(dir, 'SOUTHBOUND', 265.0);
    const redRun = evaluatePlayerStopBarEntry(dir, 'SOUTHBOUND', 256.0);
    assert.equal(redRun.violated, true);
    assert.equal(redRun.fineAmountNt, ROCKFALL_RED_LIGHT_FINE_NT);
    assert.equal(redRun.safetyScoreDeduction, ROCKFALL_RED_LIGHT_SAFETY_DEDUCTION);
    assert.equal(redRun.phaseAtViolation, 'NORTH_GREEN');
    assert.ok(redRun.statuteCitationZh.includes('第53條'));
  });

  it('penalizes player intrusion during ALL_RED_CLEARANCE and deduplicates continuous frames inside choke', () => {
    const dir = createRockfallSignalDirector();
    stepRockfallSignalDirector(dir, 46.0);
    assert.equal(dir.phase, 'ALL_RED_CLEARANCE');

    evaluatePlayerStopBarEntry(dir, 'NORTHBOUND', -1.5);
    const firstFrameInside = evaluatePlayerStopBarEntry(dir, 'NORTHBOUND', 2.0);
    const secondFrameInside = evaluatePlayerStopBarEntry(dir, 'NORTHBOUND', 5.0);

    assert.equal(firstFrameInside.violated, true);
    assert.equal(secondFrameInside.violated, false);
    assert.equal(dir.playerViolationCount, 1);
    assert.equal(dir.playerAccumulatedFinesNt, 1800);
  });

  it('caps AI pool at MAX_ROCKFALL_AI_AGENTS (32) and returns -1 when full without throwing', () => {
    const dir = createRockfallSignalDirector();
    for (let i = 0; i < MAX_ROCKFALL_AI_AGENTS; i += 1) {
      const slot = spawnRockfallAiVehicle(dir, {
        direction: 'NORTHBOUND',
        localPosSM: -10.0 - i * 8.0,
        initialSpeedMps: 0.0,
        desiredSpeedMps: 12.0,
      });
      assert.equal(slot, i);
    }
    const extra = spawnRockfallAiVehicle(dir, {
      direction: 'NORTHBOUND',
      localPosSM: -300.0,
      initialSpeedMps: 0.0,
      desiredSpeedMps: 12.0,
    });
    assert.equal(extra, -1);
  });

  it('retires downstream AI agents once they travel > 180 m past the choke exit so slots recycle', () => {
    const dir = createRockfallSignalDirector();
    const slot = spawnRockfallAiVehicle(dir, {
      direction: 'NORTHBOUND',
      localPosSM: 250.0,
      initialSpeedMps: 20.0,
      desiredSpeedMps: 20.0,
    });
    stepRockfallSignalDirector(dir, 12.0);
    assert.equal(dir.agentActive[slot], 0);
  });

  it('builds complete rockfall geometry layout with warning tripods, LED trailers, 16 taper cones & jersey barriers', () => {
    const layout = buildRockfallZoneGeometryLayout('TAI9_392K5_TAIMALI');
    const tripods = layout.filter((p) => p.archetype === 'TRIPOD_WARNING_BOARD');
    const trailers = layout.filter((p) => p.archetype === 'SIGNAL_TRAILER');
    const cones = layout.filter((p) => p.archetype === 'TRAFFIC_CONE');
    const barriers = layout.filter((p) => p.archetype === 'JERSEY_BARRIER');

    assert.equal(tripods.length, 2);
    assert.equal(trailers.length, 2);
    assert.equal(cones.length, 16);
    assert.equal(barriers.length, 26);
    assert.equal(trailers[0]?.meshKey, 'signal_head_pivot');
    assert.equal(barriers[0]?.meshKey, 'jersey_barrier_01');
    assert.equal(cones[0]?.meshKey, 'tw_cone_01');
  });

  it('keeps countdown digits strictly within [1..99] two-digit LED display bounds across entire cycle', () => {
    const dir = createRockfallSignalDirector();
    for (let i = 0; i < 1200; i += 1) {
      stepRockfallSignalDirector(dir, 0.1);
      assert.ok(dir.northboundCountdownSec >= 1 && dir.northboundCountdownSec <= 99);
      assert.ok(dir.southboundCountdownSec >= 1 && dir.southboundCountdownSec <= 99);
    }
  });

  it('ignores non-positive or NaN dtSec without corrupting timer or phase state', () => {
    const dir = createRockfallSignalDirector();
    stepRockfallSignalDirector(dir, 0.0);
    stepRockfallSignalDirector(dir, -1.5);
    stepRockfallSignalDirector(dir, Number.NaN);
    assert.equal(dir.totalElapsedSec, 0.0);
    assert.equal(dir.phase, 'NORTH_GREEN');
  });

  it('resets signal director, active queues, and player fine counters cleanly', () => {
    const dir = createRockfallSignalDirector();
    spawnRockfallAiVehicle(dir, {
      direction: 'SOUTHBOUND',
      localPosSM: 270.0,
      initialSpeedMps: 5.0,
      desiredSpeedMps: 12.0,
    });
    stepRockfallSignalDirector(dir, 50.0);
    evaluatePlayerStopBarEntry(dir, 'NORTHBOUND', 10.0);
    assert.equal(dir.playerViolationCount, 1);

    resetRockfallSignalDirector(dir);
    assert.equal(dir.phase, 'NORTH_GREEN');
    assert.equal(dir.totalElapsedSec, 0.0);
    assert.equal(dir.playerViolationCount, 0);
    assert.equal(dir.playerAccumulatedFinesNt, 0);
  });

  it('produces identical geometry layout coordinates across both 392.5K and 421.5K 260m templates', () => {
    const layoutA = buildRockfallZoneGeometryLayout('TAI9_392K5_TAIMALI');
    const layoutB = buildRockfallZoneGeometryLayout('TAI9_421K5_SHANGWU');
    assert.equal(layoutA.length, layoutB.length);
    assert.deepEqual(layoutA[0], layoutB[0]);
  });

  it('maintains safe inter-vehicle queue spacing (>= 3.0 m) when 4 trucks stack behind a red stop bar', () => {
    const dir = createRockfallSignalDirector();
    const slots: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      slots.push(
        spawnRockfallAiVehicle(dir, {
          direction: 'SOUTHBOUND',
          localPosSM: 272.0 + i * 16.0,
          initialSpeedMps: 11.0,
          desiredSpeedMps: 13.0,
          halfLengthM: 2.5,
        }),
      );
    }
    for (let t = 0; t < 350; t += 1) {
      stepRockfallSignalDirector(dir, 0.1);
    }
    for (let i = 0; i < 3; i += 1) {
      const frontS = dir.agentPosSM[slots[i] ?? 0] ?? 0;
      const rearS = dir.agentPosSM[slots[i + 1] ?? 0] ?? 0;
      const bumperClearanceM = rearS - frontS - 5.0;
      assert.ok(bumperClearanceM >= 3.0);
    }
  });
});
