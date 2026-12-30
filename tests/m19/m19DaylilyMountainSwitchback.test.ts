// FILE: tests/m19/m19DaylilyMountainSwitchback.test.ts

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DAYLILY_EVENT_BRAKE_CRITICAL,
  DAYLILY_EVENT_BRAKE_FADE,
  DAYLILY_EVENT_BUD_WILT,
  DAYLILY_EVENT_NONE,
  DAYLILY_EVENT_ONEWAY_ACTIVE,
  DAYLILY_EVENT_PROHIBITED_VEHICLE,
  DAYLILY_EVENT_WRONG_WAY,
  DAYLILY_HEADING_DOWNHILL,
  DAYLILY_HEADING_STATIONARY,
  DAYLILY_HEADING_UPHILL,
  DAYLILY_ROUTE_A_MEI_DONGLI_DOWNHILL,
  DAYLILY_ROUTE_ZHUTIAN_DESCENT,
  DAYLILY_ROUTE_ZHUTIAN_UPHILL,
  DaylilyVehicleClass,
  M19_DAYLILY_BRAKE_MAX_C,
  M19_DAYLILY_BRAKE_MIN_C,
  M19_DAYLILY_CHECKPOINT_COUNT,
  M19_DAYLILY_CRATE_MAX_C,
  M19_DAYLILY_CRATE_MIN_C,
  M19_DAYLILY_ONEWAY_END_MIN,
  M19_DAYLILY_ONEWAY_START_MIN,
  M19_DAYLILY_WILT_TEMP_C,
  M19_DAYLILY_WRONGWAY_FINE_NTD,
  createDaylilySwitchbackState,
  evaluateDaylilyCheckpointAccess,
  stepDaylilySwitchback,
} from '../../src/courier/m19/m19DaylilyMountainSwitchback.ts';

function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

describe('m19DaylilyMountainSwitchback', () => {
  it('1. exports expected Sixty-Stone Mountain regulatory constants', () => {
    assert.equal(M19_DAYLILY_ONEWAY_START_MIN, 480);
    assert.equal(M19_DAYLILY_ONEWAY_END_MIN, 1020);
    assert.equal(M19_DAYLILY_CHECKPOINT_COUNT, 8);
    assert.equal(M19_DAYLILY_WRONGWAY_FINE_NTD, 1800);
    assert.equal(M19_DAYLILY_WILT_TEMP_C, 12);
  });

  it('2. initializes fixed-capacity typed arrays with clamped defaults', () => {
    const state = createDaylilySwitchbackState(480, 10, -5);
    assert.equal(state.checkpointPassMask.length, 8);
    assert.equal(state.brakeTempC.length, 8);
    assert.equal(state.crateTempC.length, 8);
    assert.equal(state.brakeTempC[0], M19_DAYLILY_BRAKE_MIN_C);
    assert.equal(state.crateTempC[0], M19_DAYLILY_CRATE_MIN_C);
    assert.equal(state.wrongWayViolations, 0);
    assert.equal(state.wrongWayFineTotalNtd, 0);
  });

  it('3. rejects BUS_PROHIBITED at checkpoints both inside and outside one-way window', () => {
    const inside = evaluateDaylilyCheckpointAccess(
      0,
      600,
      DaylilyVehicleClass.BUS_PROHIBITED,
      DAYLILY_HEADING_UPHILL,
      DAYLILY_ROUTE_ZHUTIAN_UPHILL,
    );
    assert.equal(inside.allowed, false);
    assert.equal(inside.reasonCode, 'REJECT_BUS_PROHIBITED');

    const outside = evaluateDaylilyCheckpointAccess(
      3,
      1140,
      DaylilyVehicleClass.BUS_PROHIBITED,
      DAYLILY_HEADING_UPHILL,
      DAYLILY_ROUTE_ZHUTIAN_UPHILL,
    );
    assert.equal(outside.allowed, false);
    assert.equal(outside.reasonCode, 'REJECT_BUS_PROHIBITED');
  });

  it('4. allows T0_SCOOTER_125CC two-way on Zhutian descent during 08:00-17:00', () => {
    const downRes = evaluateDaylilyCheckpointAccess(
      4,
      720,
      DaylilyVehicleClass.T0_SCOOTER_125CC,
      DAYLILY_HEADING_DOWNHILL,
      DAYLILY_ROUTE_ZHUTIAN_DESCENT,
    );
    assert.equal(downRes.allowed, true);
    assert.equal(downRes.fineNtd, 0);
    assert.equal(downRes.reasonCode, 'OK_SCOOTER_ZHUTIAN_TWOWAY');

    const upRes = evaluateDaylilyCheckpointAccess(
      4,
      720,
      DaylilyVehicleClass.T0_SCOOTER_125CC,
      DAYLILY_HEADING_UPHILL,
      DAYLILY_ROUTE_ZHUTIAN_DESCENT,
    );
    assert.equal(upRes.allowed, true);
    assert.equal(upRes.fineNtd, 0);
  });

  it('5. flags wrong-way violation and NT$1,800 fine for 4-wheelers descending Zhutian during 480..1020', () => {
    const res = evaluateDaylilyCheckpointAccess(
      2,
      480,
      DaylilyVehicleClass.T1_FLATBED,
      DAYLILY_HEADING_DOWNHILL,
      DAYLILY_ROUTE_ZHUTIAN_DESCENT,
    );
    assert.equal(res.allowed, false);
    assert.equal(res.fineNtd, M19_DAYLILY_WRONGWAY_FINE_NTD);
    assert.equal(res.reasonCode, 'VIOLATION_WRONG_WAY');
  });

  it('6. flags wrong-way violation for uphill entry on A-Mei/Dongli descent corridor during 480..1020', () => {
    const res = evaluateDaylilyCheckpointAccess(
      6,
      1020,
      DaylilyVehicleClass.T2A_DRYBOX,
      DAYLILY_HEADING_UPHILL,
      DAYLILY_ROUTE_A_MEI_DONGLI_DOWNHILL,
    );
    assert.equal(res.allowed, false);
    assert.equal(res.fineNtd, M19_DAYLILY_WRONGWAY_FINE_NTD);
    assert.equal(res.reasonCode, 'VIOLATION_WRONG_WAY');
  });

  it('7. permits two-way traffic outside the 08:00-17:00 window for legal trucks', () => {
    const early = evaluateDaylilyCheckpointAccess(
      1,
      479,
      DaylilyVehicleClass.T2B_REEFER,
      DAYLILY_HEADING_DOWNHILL,
      DAYLILY_ROUTE_ZHUTIAN_UPHILL,
    );
    assert.equal(early.allowed, true);
    assert.equal(early.fineNtd, 0);
    assert.equal(early.reasonCode, 'OK_OUTSIDE_ONEWAY_WINDOW');

    const late = evaluateDaylilyCheckpointAccess(
      5,
      1021,
      DaylilyVehicleClass.T2B_REEFER,
      DAYLILY_HEADING_UPHILL,
      DAYLILY_ROUTE_A_MEI_DONGLI_DOWNHILL,
    );
    assert.equal(late.allowed, true);
    assert.equal(late.fineNtd, 0);
    assert.equal(late.reasonCode, 'OK_OUTSIDE_ONEWAY_WINDOW');
  });

  it('8. rejects out-of-range checkpoint indices cleanly', () => {
    const neg = evaluateDaylilyCheckpointAccess(
      -1,
      600,
      DaylilyVehicleClass.T1_FLATBED,
      DAYLILY_HEADING_UPHILL,
    );
    assert.equal(neg.allowed, false);
    assert.equal(neg.reasonCode, 'INVALID_CHECKPOINT');

    const over = evaluateDaylilyCheckpointAccess(
      M19_DAYLILY_CHECKPOINT_COUNT,
      600,
      DaylilyVehicleClass.T1_FLATBED,
      DAYLILY_HEADING_UPHILL,
    );
    assert.equal(over.allowed, false);
    assert.equal(over.reasonCode, 'INVALID_CHECKPOINT');
  });

  it('9. stepDaylilySwitchback sets wrong-way bit and accumulates NT$1,800 fine deterministically', () => {
    const state = createDaylilySwitchbackState(
      540,
      50,
      4,
      DAYLILY_ROUTE_ZHUTIAN_UPHILL,
    );
    const mask = stepDaylilySwitchback(
      state,
      1,
      20,
      11,
      28,
      DaylilyVehicleClass.T2A_DRYBOX,
      DAYLILY_HEADING_DOWNHILL,
    );
    assert.notEqual(mask & DAYLILY_EVENT_ONEWAY_ACTIVE, 0);
    assert.notEqual(mask & DAYLILY_EVENT_WRONG_WAY, 0);
    assert.equal(state.wrongWayViolations, 1);
    assert.equal(state.wrongWayFineTotalNtd, M19_DAYLILY_WRONGWAY_FINE_NTD);
    assert.equal(state.checkpointPassMask[0], 0);
  });

  it('10. scooter descending Zhutian in stepDaylilySwitchback does not trigger wrong-way violation', () => {
    const state = createDaylilySwitchbackState(
      600,
      45,
      5,
      DAYLILY_ROUTE_ZHUTIAN_DESCENT,
    );
    const mask = stepDaylilySwitchback(
      state,
      1,
      25,
      11,
      26,
      DaylilyVehicleClass.T0_SCOOTER_125CC,
      DAYLILY_HEADING_DOWNHILL,
    );
    assert.equal(mask & DAYLILY_EVENT_WRONG_WAY, 0);
    assert.equal(state.wrongWayViolations, 0);
    assert.equal(state.wrongWayFineTotalNtd, 0);
    assert.equal(state.checkpointPassMask[0], 1);
  });

  it('11. accumulates brake-fade heat on 11% downhill grade and clamps brakeTempC to [25, 420]', () => {
    const state = createDaylilySwitchbackState(
      600,
      60,
      4,
      DAYLILY_ROUTE_A_MEI_DONGLI_DOWNHILL,
    );
    let sawFade = false;
    let sawCritical = false;

    for (let i = 0; i < 120; i++) {
      const mask = stepDaylilySwitchback(
        state,
        1,
        35,
        11,
        30,
        DaylilyVehicleClass.T2B_REEFER,
        DAYLILY_HEADING_DOWNHILL,
      );
      if ((mask & DAYLILY_EVENT_BRAKE_FADE) !== 0) sawFade = true;
      if ((mask & DAYLILY_EVENT_BRAKE_CRITICAL) !== 0) sawCritical = true;
      assert.ok(state.brakeTempC[0] >= M19_DAYLILY_BRAKE_MIN_C);
      assert.ok(state.brakeTempC[0] <= M19_DAYLILY_BRAKE_MAX_C);
    }

    assert.equal(sawFade, true);
    assert.equal(sawCritical, true);
    assert.ok(state.brakeFadeFactor > 0);
  });

  it('12. cools brakes on uphill climb and never drops below 25°C floor', () => {
    const state = createDaylilySwitchbackState(
      500,
      180,
      4,
      DAYLILY_ROUTE_ZHUTIAN_UPHILL,
    );
    for (let i = 0; i < 300; i++) {
      stepDaylilySwitchback(
        state,
        1,
        30,
        11,
        5,
        DaylilyVehicleClass.T1_FLATBED,
        DAYLILY_HEADING_UPHILL,
      );
    }
    assert.equal(state.brakeTempC[0], M19_DAYLILY_BRAKE_MIN_C);
    assert.equal(state.brakeFadeFactor, 0);
  });

  it('13. T2B_REEFER keeps fresh daylily buds below 12°C wilt threshold in hot ambient air', () => {
    const state = createDaylilySwitchbackState(
      660,
      50,
      5,
      DAYLILY_ROUTE_ZHUTIAN_UPHILL,
    );
    let wiltMask = 0;
    for (let i = 0; i < 180; i++) {
      wiltMask |= stepDaylilySwitchback(
        state,
        1,
        22,
        11,
        34,
        DaylilyVehicleClass.T2B_REEFER,
        DAYLILY_HEADING_UPHILL,
      );
    }
    assert.equal(wiltMask & DAYLILY_EVENT_BUD_WILT, 0);
    assert.equal(state.wiltTriggered, false);
    assert.ok(state.crateTempC[0] < M19_DAYLILY_WILT_TEMP_C);
  });

  it('14. open flatbed in high ambient triggers daylily bud wilt (>12°C) and clamps crateTempC <= 45°C', () => {
    const state = createDaylilySwitchbackState(
      660,
      50,
      6,
      DAYLILY_ROUTE_ZHUTIAN_UPHILL,
    );
    let wiltSeen = false;
    for (let i = 0; i < 200; i++) {
      const mask = stepDaylilySwitchback(
        state,
        1,
        20,
        11,
        60,
        DaylilyVehicleClass.T1_FLATBED,
        DAYLILY_HEADING_UPHILL,
      );
      if ((mask & DAYLILY_EVENT_BUD_WILT) !== 0) wiltSeen = true;
      assert.ok(state.crateTempC[0] >= M19_DAYLILY_CRATE_MIN_C);
      assert.ok(state.crateTempC[0] <= M19_DAYLILY_CRATE_MAX_C);
    }
    assert.equal(wiltSeen, true);
    assert.equal(state.wiltTriggered, true);
    assert.ok(state.wiltAccumSec > 0);
    assert.equal(state.crateTempC[0], M19_DAYLILY_CRATE_MAX_C);
  });

  it('15. returns DAYLILY_EVENT_NONE on non-positive dtSec and marks BUS_PROHIBITED event on positive dtSec', () => {
    const state = createDaylilySwitchbackState(600, 50, 4);
    assert.equal(
      stepDaylilySwitchback(
        state,
        0,
        25,
        11,
        28,
        DaylilyVehicleClass.BUS_PROHIBITED,
        DAYLILY_HEADING_UPHILL,
      ),
      DAYLILY_EVENT_NONE,
    );

    const busMask = stepDaylilySwitchback(
      state,
      1,
      25,
      11,
      28,
      DaylilyVehicleClass.BUS_PROHIBITED,
      DAYLILY_HEADING_UPHILL,
    );
    assert.notEqual(busMask & DAYLILY_EVENT_PROHIBITED_VEHICLE, 0);
  });

  it('16. deterministic seeded fuzz run preserves all thermal clamps and checkpoint bounds', () => {
    const runSim = (
      seed: number,
    ): { brake: number; crate: number; fines: number; mask: number } => {
      const rng = createSeededRng(seed);
      const state = createDaylilySwitchbackState(
        475,
        45,
        5,
        DAYLILY_ROUTE_A_MEI_DONGLI_DOWNHILL,
      );
      const classes = [
        DaylilyVehicleClass.T0_SCOOTER_125CC,
        DaylilyVehicleClass.T1_FLATBED,
        DaylilyVehicleClass.T2A_DRYBOX,
        DaylilyVehicleClass.T2B_REEFER,
      ] as const;
      const headings = [
        DAYLILY_HEADING_UPHILL,
        DAYLILY_HEADING_STATIONARY,
        DAYLILY_HEADING_DOWNHILL,
      ] as const;

      let accMask = 0;
      for (let step = 0; step < 250; step++) {
        state.currentCheckpoint = step % M19_DAYLILY_CHECKPOINT_COUNT;
        const dt = 0.5 + rng() * 2.5;
        const speed = rng() * 45;
        const grade = 4 + rng() * 10;
        const ambient = 18 + rng() * 22;
        const vClass = classes[Math.floor(rng() * classes.length)];
        const heading = headings[Math.floor(rng() * headings.length)];
        accMask |= stepDaylilySwitchback(
          state,
          dt,
          speed,
          grade,
          ambient,
          vClass,
          heading,
        );

        for (let i = 0; i < M19_DAYLILY_CHECKPOINT_COUNT; i++) {
          assert.ok(state.brakeTempC[i] >= M19_DAYLILY_BRAKE_MIN_C);
          assert.ok(state.brakeTempC[i] <= M19_DAYLILY_BRAKE_MAX_C);
          assert.ok(state.crateTempC[i] >= M19_DAYLILY_CRATE_MIN_C);
          assert.ok(state.crateTempC[i] <= M19_DAYLILY_CRATE_MAX_C);
        }
      }
      return {
        brake: state.brakeTempC[0],
        crate: state.crateTempC[0],
        fines: state.wrongWayFineTotalNtd,
        mask: accMask,
      };
    };

    const runA = runSim(190190);
    const runB = runSim(190190);
    assert.deepEqual(runA, runB);
  });
});
