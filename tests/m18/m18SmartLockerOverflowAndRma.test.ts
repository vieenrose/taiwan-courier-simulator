// FILE: tests/m18/m18SmartLockerOverflowAndRma.test.ts

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BaySlotState,
  CURB_FINE_NTD,
  CURB_LIMIT_SEC,
  LockerBrandCode,
  MAX_LOCKER_STOPS,
  MAX_VEHICLE_BAYS,
  RMA_MIX_PENALTY_NTD,
  attemptLockerDrop,
  collectRmaTote,
  createLockerOverflowPool,
  rerouteOverflowStop,
  stepCurbEnforcement,
} from '../../src/courier/m18/m18SmartLockerOverflowAndRma.ts';

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('1. createLockerOverflowPool initializes fixed-capacity typed arrays and clamps stops to MAX_LOCKER_STOPS', () => {
  const configs = Array.from({ length: 15 }, (_, i) => ({
    brand: i % 2 === 0 ? ('HAOLINJU_SMART_LOCKER' as const) : ('SEVEN_SEVEN_PLUS' as const),
    capacity: 20,
    occupied: 5,
    outboundParcels: 4,
    rmaTotes: 1,
  }));
  const pool = createLockerOverflowPool(configs);

  assert.equal(CURB_LIMIT_SEC, 120);
  assert.equal(CURB_FINE_NTD, 900);
  assert.equal(RMA_MIX_PENALTY_NTD, 500);
  assert.equal(MAX_LOCKER_STOPS, 12);
  assert.equal(pool.stopCount, MAX_LOCKER_STOPS);
  assert.equal(pool.capacity instanceof Uint16Array, true);
  assert.equal(pool.occupied instanceof Uint16Array, true);
  assert.equal(pool.outboundBaySlots instanceof Uint8Array, true);
  assert.equal(pool.rmaBaySlots instanceof Uint8Array, true);
  assert.equal(pool.capacity.length, MAX_LOCKER_STOPS);
  assert.equal(pool.outboundBaySlots.length, MAX_VEHICLE_BAYS);
  assert.equal(pool.stopBrand[0], LockerBrandCode.HaolinjuSmartLocker);
  assert.equal(pool.stopBrand[1], LockerBrandCode.SevenSevenPlus);
  assert.equal(pool.totalOutbound, MAX_LOCKER_STOPS * 4);
});

test('2. createLockerOverflowPool clamps occupied slots to capacity and preserves initial outbound total', () => {
  const pool = createLockerOverflowPool([
    { brand: 'HAOLINJU_SMART_LOCKER', capacity: 10, occupied: 18, outboundParcels: 7 },
    { brand: 'SEVEN_SEVEN_PLUS', capacity: 12, occupied: 2, outboundParcels: 5 },
  ]);

  assert.equal(pool.occupied[0], 10);
  assert.equal(pool.occupied[1], 2);
  assert.equal(pool.totalOutbound, 12);
  assert.equal(pool.totalDelivered + pool.totalRerouted + pool.totalRemaining, pool.totalOutbound);
});

test('3. attemptLockerDrop delivers all parcels when locker has sufficient capacity', () => {
  const pool = createLockerOverflowPool([
    { brand: 'HAOLINJU_SMART_LOCKER', capacity: 30, occupied: 10, outboundParcels: 8 },
  ]);
  const res = attemptLockerDrop(pool, 0, 8);

  assert.equal(res.delivered, 8);
  assert.equal(res.overflow, 0);
  assert.equal(res.remainingAtStop, 0);
  assert.equal(res.stopFull, false);
  assert.equal(pool.occupied[0], 18);
  assert.equal(pool.totalDelivered + pool.totalRerouted + pool.totalRemaining, pool.totalOutbound);
});

test('4. attemptLockerDrop reports partial delivery and overflow when peak-season locker fills up', () => {
  const pool = createLockerOverflowPool([
    { brand: 'SEVEN_SEVEN_PLUS', capacity: 24, occupied: 21, outboundParcels: 9 },
  ]);
  const res = attemptLockerDrop(pool, 0, 9);

  assert.equal(res.delivered, 3);
  assert.equal(res.overflow, 6);
  assert.equal(res.remainingAtStop, 6);
  assert.equal(res.stopFull, true);
  assert.equal(pool.occupied[0], 24);
  assert.equal(pool.totalDelivered, 3);
  assert.equal(pool.totalRemaining, 6);
  assert.equal(pool.totalDelivered + pool.totalRerouted + pool.totalRemaining, pool.totalOutbound);
});

test('5. attemptLockerDrop caps delivery to outboundRemaining at stop', () => {
  const pool = createLockerOverflowPool([
    { brand: 'HAOLINJU_SMART_LOCKER', capacity: 50, occupied: 0, outboundParcels: 4 },
  ]);
  const res = attemptLockerDrop(pool, 0, 12);

  assert.equal(res.delivered, 4);
  assert.equal(res.overflow, 0);
  assert.equal(res.remainingAtStop, 0);
  assert.equal(pool.totalDelivered, 4);
  assert.equal(pool.totalRemaining, 0);
});

test('6. rerouteOverflowStop transfers overflow parcels to neighbor store and preserves parcel conservation', () => {
  const pool = createLockerOverflowPool([
    { brand: 'HAOLINJU_SMART_LOCKER', capacity: 20, occupied: 18, outboundParcels: 7 },
    { brand: 'SEVEN_SEVEN_PLUS', capacity: 25, occupied: 10, outboundParcels: 3 },
  ]);

  const drop = attemptLockerDrop(pool, 0, 7);
  assert.equal(drop.delivered, 2);
  assert.equal(drop.overflow, 5);

  const reroute = rerouteOverflowStop(pool, 0, 1);
  assert.equal(reroute.rerouted, 5);
  assert.equal(reroute.remainingAtSource, 0);
  assert.equal(reroute.targetFreeSlots, 10);
  assert.equal(pool.occupied[1], 15);
  assert.equal(pool.totalDelivered, 2);
  assert.equal(pool.totalRerouted, 5);
  assert.equal(pool.totalRemaining, 3);
  assert.equal(pool.totalDelivered + pool.totalRerouted + pool.totalRemaining, pool.totalOutbound);
});

test('7. rerouteOverflowStop partially reroutes when neighbor store has limited free capacity', () => {
  const pool = createLockerOverflowPool([
    { brand: 'HAOLINJU_SMART_LOCKER', capacity: 10, occupied: 10, outboundParcels: 6 },
    { brand: 'HAOLINJU_SMART_LOCKER', capacity: 10, occupied: 7, outboundParcels: 0 },
  ]);

  const reroute = rerouteOverflowStop(pool, 0, 1, 6);
  assert.equal(reroute.rerouted, 3);
  assert.equal(reroute.remainingAtSource, 3);
  assert.equal(reroute.targetFreeSlots, 0);
  assert.equal(pool.totalDelivered + pool.totalRerouted + pool.totalRemaining, pool.totalOutbound);
});

test('8. rerouteOverflowStop rejects self-rerouting or out-of-bounds indices without mutating totals', () => {
  const pool = createLockerOverflowPool([
    { brand: 'SEVEN_SEVEN_PLUS', capacity: 15, occupied: 5, outboundParcels: 5 },
  ]);

  const selfRes = rerouteOverflowStop(pool, 0, 0, 5);
  assert.equal(selfRes.rerouted, 0);
  assert.equal(pool.totalRerouted, 0);
  assert.equal(pool.totalRemaining, 5);

  const oobRes = rerouteOverflowStop(pool, 0, 4, 5);
  assert.equal(oobRes.rerouted, 0);
  assert.equal(pool.totalDelivered + pool.totalRerouted + pool.totalRemaining, pool.totalOutbound);
});

test('9. multi-stop seeded peak-season simulation maintains strict parcel conservation at every step', () => {
  const rand = mulberry32(20261229);
  const configs = Array.from({ length: MAX_LOCKER_STOPS }, (_, i) => {
    const capacity = 16 + Math.floor(rand() * 20);
    const occupied = Math.floor(rand() * (capacity + 1));
    const outboundParcels = 2 + Math.floor(rand() * 12);
    return {
      brand: i % 2 === 0 ? ('HAOLINJU_SMART_LOCKER' as const) : ('SEVEN_SEVEN_PLUS' as const),
      capacity,
      occupied,
      outboundParcels,
      rmaTotes: Math.floor(rand() * 3),
    };
  });
  const pool = createLockerOverflowPool(configs);

  for (let i = 0; i < pool.stopCount; i += 1) {
    const drop = attemptLockerDrop(pool, i, pool.outboundRemaining[i]);
    assert.equal(
      pool.totalDelivered + pool.totalRerouted + pool.totalRemaining,
      pool.totalOutbound,
    );
    if (drop.overflow > 0) {
      const neighbor = (i + 1) % pool.stopCount;
      rerouteOverflowStop(pool, i, neighbor, drop.overflow);
      assert.equal(
        pool.totalDelivered + pool.totalRerouted + pool.totalRemaining,
        pool.totalOutbound,
      );
    }
  }
});

test('10. collectRmaTote into dedicated RMA_BAY succeeds with zero penalty and updates slot', () => {
  const pool = createLockerOverflowPool([
    { brand: 'HAOLINJU_SMART_LOCKER', capacity: 20, occupied: 5, outboundParcels: 2, rmaTotes: 2 },
  ]);
  const res = collectRmaTote(pool, 0, 'RMA_BAY', 0);

  assert.equal(res.collected, true);
  assert.equal(res.contaminated, false);
  assert.equal(res.penaltyNtd, 0);
  assert.equal(res.remainingRmaAtStop, 1);
  assert.equal(pool.rmaBaySlots[0], BaySlotState.SegregatedCargo);
  assert.equal(pool.rmaCollected[0], 1);
  assert.equal(pool.totalRmaPenaltyNtd, 0);
});

test('11. collectRmaTote into OUTBOUND_BAY triggers RMA_MIX_PENALTY_NTD and marks slot contaminated', () => {
  const pool = createLockerOverflowPool([
    { brand: 'SEVEN_SEVEN_PLUS', capacity: 20, occupied: 5, outboundParcels: 2, rmaTotes: 2 },
  ]);
  const res = collectRmaTote(pool, 0, 'OUTBOUND_BAY', 3);

  assert.equal(res.collected, true);
  assert.equal(res.contaminated, true);
  assert.equal(res.penaltyNtd, RMA_MIX_PENALTY_NTD);
  assert.equal(res.remainingRmaAtStop, 1);
  assert.equal(pool.outboundBaySlots[3], BaySlotState.RmaContaminated);
  assert.equal(pool.totalRmaPenaltyNtd, RMA_MIX_PENALTY_NTD);
});

test('12. collectRmaTote fails cleanly when no RMA totes remain or target RMA slot is occupied', () => {
  const pool = createLockerOverflowPool([
    { brand: 'HAOLINJU_SMART_LOCKER', capacity: 10, occupied: 0, outboundParcels: 1, rmaTotes: 1 },
  ]);
  assert.equal(collectRmaTote(pool, 0, 'RMA_BAY', 0).collected, true);

  const emptyStop = collectRmaTote(pool, 0, 'RMA_BAY', 1);
  assert.equal(emptyStop.collected, false);
  assert.equal(emptyStop.penaltyNtd, 0);

  const pool2 = createLockerOverflowPool([
    { brand: 'HAOLINJU_SMART_LOCKER', capacity: 10, occupied: 0, outboundParcels: 1, rmaTotes: 2 },
  ]);
  assert.equal(collectRmaTote(pool2, 0, 'RMA_BAY', 2).collected, true);
  const occupiedSlot = collectRmaTote(pool2, 0, 'RMA_BAY', 2);
  assert.equal(occupiedSlot.collected, false);
  assert.equal(occupiedSlot.remainingRmaAtStop, 1);
});

test('13. stepCurbEnforcement does not fine at or below CURB_LIMIT_SEC (120s)', () => {
  const pool = createLockerOverflowPool([
    { brand: 'HAOLINJU_SMART_LOCKER', capacity: 20, occupied: 10, outboundParcels: 4 },
  ]);
  let fines = 0;
  for (let i = 0; i < 240; i += 1) {
    fines += stepCurbEnforcement(pool, 0.5, true);
  }
  assert.equal(pool.curbDwellSec[0], CURB_LIMIT_SEC);
  assert.equal(fines, 0);
  assert.equal(pool.curbFined[0], 0);
  assert.equal(pool.totalCurbFinesNtd, 0);
});

test('14. stepCurbEnforcement fires CURB_FINE_NTD (900) exactly once when red-curb dwell exceeds 120s', () => {
  const pool = createLockerOverflowPool([
    { brand: 'SEVEN_SEVEN_PLUS', capacity: 20, occupied: 10, outboundParcels: 4 },
  ]);

  assert.equal(stepCurbEnforcement(pool, 120, true), 0);
  assert.equal(stepCurbEnforcement(pool, 0.5, true), CURB_FINE_NTD);
  assert.equal(pool.curbFined[0], 1);
  assert.equal(pool.totalCurbFinesNtd, CURB_FINE_NTD);

  for (let i = 0; i < 30; i += 1) {
    assert.equal(stepCurbEnforcement(pool, 5, true), 0);
  }
  assert.equal(pool.totalCurbFinesNtd, CURB_FINE_NTD);
});

test('15. stepCurbEnforcement pauses dwell when not parked on red curb and ignores non-positive/NaN dtSec', () => {
  const pool = createLockerOverflowPool([
    { brand: 'HAOLINJU_SMART_LOCKER', capacity: 20, occupied: 10, outboundParcels: 4 },
  ]);

  assert.equal(stepCurbEnforcement(pool, 60, true), 0);
  assert.equal(stepCurbEnforcement(pool, 90, false), 0);
  assert.equal(stepCurbEnforcement(pool, 0, true), 0);
  assert.equal(stepCurbEnforcement(pool, -10, true), 0);
  assert.equal(stepCurbEnforcement(pool, Number.NaN, true), 0);

  assert.equal(pool.curbDwellSec[0], 60);
  assert.equal(pool.totalCurbFinesNtd, 0);
});

test('16. stepCurbEnforcement tracks independent red-curb timers and one-time fines per stop', () => {
  const pool = createLockerOverflowPool([
    { brand: 'HAOLINJU_SMART_LOCKER', capacity: 20, occupied: 5, outboundParcels: 2 },
    { brand: 'SEVEN_SEVEN_PLUS', capacity: 20, occupied: 5, outboundParcels: 2 },
  ]);

  attemptLockerDrop(pool, 0, 1);
  assert.equal(stepCurbEnforcement(pool, 121, true), CURB_FINE_NTD);
  assert.equal(stepCurbEnforcement(pool, 10, true), 0);

  attemptLockerDrop(pool, 1, 1);
  assert.equal(stepCurbEnforcement(pool, 100, true), 0);
  assert.equal(stepCurbEnforcement(pool, 25, true), CURB_FINE_NTD);
  assert.equal(stepCurbEnforcement(pool, 25, true), 0);

  assert.equal(pool.curbFined[0], 1);
  assert.equal(pool.curbFined[1], 1);
  assert.equal(pool.totalCurbFinesNtd, CURB_FINE_NTD * 2);
});
