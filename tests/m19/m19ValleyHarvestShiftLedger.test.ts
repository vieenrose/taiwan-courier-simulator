// FILE: tests/m19/m19ValleyHarvestShiftLedger.test.ts

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  M19_ACC_COUNT,
  M19_ACC_GROSS_FARE,
  M19_ACC_NET,
  M19_BPS_SCALE,
  M19_LEDGER_DEFAULT_CAPACITY,
  M19_PILLAR_COUNT,
  M19PenaltyKind,
  M19RevenueKind,
  createM19ShiftLedger,
  recordM19PenaltyEvent,
  recordM19RevenueEvent,
  resetM19ShiftLedger,
  settleM19Shift,
  verifyM19LedgerConservation,
} from '../../src/courier/m19/m19ValleyHarvestShiftLedger.ts';

function createSeededPrng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('01. createM19ShiftLedger initializes zeroed int32 accumulators and fixed-capacity pools', () => {
  const ledger = createM19ShiftLedger(12500);
  assert.equal(ledger.capacity, M19_LEDGER_DEFAULT_CAPACITY);
  assert.equal(ledger.accumulators.length, M19_ACC_COUNT);
  assert.equal(ledger.pillarNetNtd.length, M19_PILLAR_COUNT);
  assert.equal(ledger.eventAmountPool.length, M19_LEDGER_DEFAULT_CAPACITY);
  assert.equal(ledger.startingWalletNtd, 12500);
  assert.equal(ledger.endingWalletNtd, 12500);
  assert.equal(ledger.netNtd, 0);
  assert.equal(ledger.settled, 0);
  assert.equal(verifyM19LedgerConservation(ledger), true);
});

test('02. BASE_FARE and integer bps cold-chain multiplier avoid floating-point drift', () => {
  const ledger = createM19ShiftLedger(0);
  const effective1 = recordM19RevenueEvent(ledger, M19RevenueKind.BASE_FARE, 1, 333, 12500);
  const effective2 = recordM19RevenueEvent(ledger, M19RevenueKind.BASE_FARE, 1, 777, 11500);

  assert.equal(effective1, 416);
  assert.equal(effective2, 893);
  assert.equal(ledger.grossFareNtd, 1309);
  assert.equal(ledger.netNtd, 1309);
  assert.equal(Number.isInteger(ledger.netNtd), true);
  assert.equal(verifyM19LedgerConservation(ledger), true);
});

test('03. SURGE_BONUS and COLD_CHAIN_BONUS accumulate into surgeBonusNtd with conservation', () => {
  const ledger = createM19ShiftLedger(5000);
  recordM19RevenueEvent(ledger, M19RevenueKind.BASE_FARE, 0, 800);
  recordM19RevenueEvent(ledger, M19RevenueKind.SURGE_BONUS, 0, 250);
  recordM19RevenueEvent(ledger, M19RevenueKind.COLD_CHAIN_BONUS, 1, 400, 15000);

  assert.equal(ledger.grossFareNtd, 800);
  assert.equal(ledger.surgeBonusNtd, 850);
  assert.equal(ledger.coldChainBonusNtd, 600);
  assert.equal(ledger.netNtd, 1650);
  assert.equal(verifyM19LedgerConservation(ledger), true);
});

test('04. MORNING_MARKET_TIP accumulates into tipNtd and attributes cleanly to pillar 2', () => {
  const ledger = createM19ShiftLedger(0);
  recordM19RevenueEvent(ledger, M19RevenueKind.MORNING_MARKET_TIP, 2, 120);
  recordM19RevenueEvent(ledger, M19RevenueKind.MORNING_MARKET_TIP, 2, 80);

  assert.equal(ledger.tipNtd, 200);
  assert.equal(ledger.netNtd, 200);
  assert.equal(ledger.pillarNetNtd[2], 200);
  assert.equal(ledger.pillarEventCounts[2], 2);
  assert.equal(verifyM19LedgerConservation(ledger), true);
});

test('05. COD_COLLECTION tracks escrow separately without inflating driver netNtd', () => {
  const ledger = createM19ShiftLedger(1000);
  recordM19RevenueEvent(ledger, M19RevenueKind.BASE_FARE, 2, 450);
  recordM19RevenueEvent(ledger, M19RevenueKind.COD_COLLECTION, 2, 3200);

  assert.equal(ledger.codCollectedNtd, 3200);
  assert.equal(ledger.grossFareNtd, 450);
  assert.equal(ledger.netNtd, 450);
  assert.equal(ledger.pillarNetNtd[2], 450);
  assert.equal(verifyM19LedgerConservation(ledger), true);

  const settlement = settleM19Shift(ledger);
  assert.equal(settlement.codCollectedNtd, 3200);
  assert.equal(settlement.codRemittedNtd, 3200);
  assert.equal(settlement.endingWalletNtd, 1450);
  assert.equal(settlement.conserved, true);
});

test('06. SCHOOL_LANE_FINE and SWITCHBACK_FINE deduct via fineNtd and track sub-accumulators', () => {
  const ledger = createM19ShiftLedger(0);
  recordM19RevenueEvent(ledger, M19RevenueKind.BASE_FARE, 0, 1500);
  recordM19PenaltyEvent(ledger, M19PenaltyKind.SCHOOL_LANE_FINE, 3, 600);
  recordM19PenaltyEvent(ledger, M19PenaltyKind.SWITCHBACK_FINE, 0, 300);

  assert.equal(ledger.fineNtd, 900);
  assert.equal(ledger.schoolLaneFineNtd, 600);
  assert.equal(ledger.switchbackFineNtd, 300);
  assert.equal(ledger.netNtd, 600);
  assert.equal(ledger.pillarNetNtd[0], 1200);
  assert.equal(ledger.pillarNetNtd[3], -600);
  assert.equal(verifyM19LedgerConservation(ledger), true);
});

test('07. CARGO_DAMAGE, COLD_CHAIN_SPOILAGE, and COD_SHORTAGE deduct via damageNtd', () => {
  const ledger = createM19ShiftLedger(0);
  recordM19RevenueEvent(ledger, M19RevenueKind.BASE_FARE, 4, 2000);
  recordM19PenaltyEvent(ledger, M19PenaltyKind.CARGO_DAMAGE, 4, 250);
  recordM19PenaltyEvent(ledger, M19PenaltyKind.COLD_CHAIN_SPOILAGE, 1, 350);
  recordM19PenaltyEvent(ledger, M19PenaltyKind.COD_SHORTAGE, 2, 150);

  assert.equal(ledger.damageNtd, 750);
  assert.equal(ledger.codShortageNtd, 150);
  assert.equal(ledger.netNtd, 1250);
  assert.equal(verifyM19LedgerConservation(ledger), true);
});

test('08. non-positive, NaN, and Infinity amounts are ignored with zero state mutation', () => {
  const ledger = createM19ShiftLedger(500);
  assert.equal(recordM19RevenueEvent(ledger, M19RevenueKind.BASE_FARE, 0, 0), 0);
  assert.equal(recordM19RevenueEvent(ledger, M19RevenueKind.BASE_FARE, 0, -400), 0);
  assert.equal(recordM19RevenueEvent(ledger, M19RevenueKind.BASE_FARE, 0, Number.NaN), 0);
  assert.equal(recordM19RevenueEvent(ledger, M19RevenueKind.BASE_FARE, 0, Number.POSITIVE_INFINITY), 0);
  assert.equal(recordM19PenaltyEvent(ledger, M19PenaltyKind.CARGO_DAMAGE, 0, -100), 0);
  assert.equal(recordM19PenaltyEvent(ledger, M19PenaltyKind.CARGO_DAMAGE, 0, Number.NaN), 0);

  assert.equal(ledger.eventCount, 0);
  assert.equal(ledger.netNtd, 0);
  assert.equal(verifyM19LedgerConservation(ledger), true);
});

test('09. post-settlement records are rejected and career wallet settlement is exact int32', () => {
  const ledger = createM19ShiftLedger(8000);
  recordM19RevenueEvent(ledger, M19RevenueKind.BASE_FARE, 0, 1200);
  recordM19RevenueEvent(ledger, M19RevenueKind.MORNING_MARKET_TIP, 2, 150);
  recordM19PenaltyEvent(ledger, M19PenaltyKind.CARGO_DAMAGE, 4, 100);

  const settled = settleM19Shift(ledger, 10000);
  assert.equal(settled.netNtd, 1250);
  assert.equal(settled.startingWalletNtd, 10000);
  assert.equal(settled.endingWalletNtd, 11250);
  assert.equal(settled.conserved, true);

  assert.equal(recordM19RevenueEvent(ledger, M19RevenueKind.BASE_FARE, 0, 999), 0);
  assert.equal(recordM19PenaltyEvent(ledger, M19PenaltyKind.SCHOOL_LANE_FINE, 3, 500), 0);
  assert.equal(ledger.netNtd, 1250);
  assert.equal(verifyM19LedgerConservation(ledger), true);
});

test('10. deterministic shift rank grades S, A, B, and C follow exact thresholds', () => {
  const sLedger = createM19ShiftLedger(0);
  for (let i = 0; i < 5; i++) {
    recordM19RevenueEvent(sLedger, M19RevenueKind.BASE_FARE, i, 700);
  }
  assert.equal(settleM19Shift(sLedger).rank, 'S');

  const aLedger = createM19ShiftLedger(0);
  recordM19RevenueEvent(aLedger, M19RevenueKind.BASE_FARE, 1, 2500);
  recordM19PenaltyEvent(aLedger, M19PenaltyKind.SWITCHBACK_FINE, 0, 200);
  assert.equal(settleM19Shift(aLedger).rank, 'A');

  const bLedger = createM19ShiftLedger(0);
  recordM19RevenueEvent(bLedger, M19RevenueKind.BASE_FARE, 2, 1400);
  recordM19PenaltyEvent(bLedger, M19PenaltyKind.CARGO_DAMAGE, 2, 300);
  assert.equal(settleM19Shift(bLedger).rank, 'B');

  const cLedger = createM19ShiftLedger(0);
  recordM19RevenueEvent(cLedger, M19RevenueKind.BASE_FARE, 3, 900);
  assert.equal(settleM19Shift(cLedger).rank, 'C');
});

test('11. fixed-capacity event pool handles overflow via droppedEvents while keeping conservation', () => {
  const ledger = createM19ShiftLedger(0, 8);
  for (let i = 0; i < 20; i++) {
    recordM19RevenueEvent(ledger, M19RevenueKind.BASE_FARE, i % M19_PILLAR_COUNT, 100);
  }

  assert.equal(ledger.eventCount, 8);
  assert.equal(ledger.droppedEvents, 12);
  assert.equal(ledger.grossFareNtd, 2000);
  assert.equal(ledger.netNtd, 2000);
  assert.equal(verifyM19LedgerConservation(ledger), true);
});

test('12. verifyM19LedgerConservation detects tampered netNtd, accumulator, and pillarNetNtd', () => {
  const ledger = createM19ShiftLedger(0);
  recordM19RevenueEvent(ledger, M19RevenueKind.BASE_FARE, 0, 1000);
  assert.equal(verifyM19LedgerConservation(ledger), true);

  ledger.netNtd = 999;
  assert.equal(verifyM19LedgerConservation(ledger), false);
  ledger.netNtd = 1000;
  assert.equal(verifyM19LedgerConservation(ledger), true);

  ledger.accumulators[M19_ACC_GROSS_FARE] = 1001;
  assert.equal(verifyM19LedgerConservation(ledger), false);
  ledger.accumulators[M19_ACC_GROSS_FARE] = 1000;
  assert.equal(verifyM19LedgerConservation(ledger), true);

  ledger.pillarNetNtd[0] = 950;
  assert.equal(verifyM19LedgerConservation(ledger), false);
  ledger.pillarNetNtd[0] = 1000;
  assert.equal(verifyM19LedgerConservation(ledger), true);
});

test('13. resetM19ShiftLedger reuses typed-array pools in place for zero-GC next shift', () => {
  const ledger = createM19ShiftLedger(1000, 32);
  const accRef = ledger.accumulators;
  const amountPoolRef = ledger.eventAmountPool;

  recordM19RevenueEvent(ledger, M19RevenueKind.BASE_FARE, 1, 900);
  settleM19Shift(ledger);
  assert.equal(ledger.settled, 1);

  resetM19ShiftLedger(ledger, 1900);
  assert.equal(ledger.accumulators, accRef);
  assert.equal(ledger.eventAmountPool, amountPoolRef);
  assert.equal(ledger.settled, 0);
  assert.equal(ledger.eventCount, 0);
  assert.equal(ledger.netNtd, 0);
  assert.equal(ledger.startingWalletNtd, 1900);
  assert.equal(verifyM19LedgerConservation(ledger), true);
});

test('14. seeded 5-pillar stress simulation (500 events) maintains exact conservation and determinism', () => {
  const runSim = (seed: number) => {
    const rng = createSeededPrng(seed);
    const ledger = createM19ShiftLedger(20000, 512);
    const revKinds: readonly M19RevenueKind[] = [
      M19RevenueKind.BASE_FARE,
      M19RevenueKind.SURGE_BONUS,
      M19RevenueKind.COLD_CHAIN_BONUS,
      M19RevenueKind.MORNING_MARKET_TIP,
      M19RevenueKind.COD_COLLECTION,
    ];
    const penKinds: readonly M19PenaltyKind[] = [
      M19PenaltyKind.SCHOOL_LANE_FINE,
      M19PenaltyKind.SWITCHBACK_FINE,
      M19PenaltyKind.COLD_CHAIN_SPOILAGE,
      M19PenaltyKind.CARGO_DAMAGE,
      M19PenaltyKind.COD_SHORTAGE,
    ];

    for (let i = 0; i < 500; i++) {
      const pillar = Math.floor(rng() * M19_PILLAR_COUNT);
      if (rng() < 0.78) {
        const kind = revKinds[Math.floor(rng() * revKinds.length)];
        const amount = 50 + Math.floor(rng() * 450);
        const bps = kind === M19RevenueKind.COLD_CHAIN_BONUS ? 12500 : M19_BPS_SCALE;
        recordM19RevenueEvent(ledger, kind, pillar, amount, bps);
      } else {
        const kind = penKinds[Math.floor(rng() * penKinds.length)];
        const amount = 50 + Math.floor(rng() * 250);
        recordM19PenaltyEvent(ledger, kind, pillar, amount);
      }
    }
    return settleM19Shift(ledger);
  };

  const runA = runSim(20260419);
  const runB = runSim(20260419);

  assert.deepEqual(runA, runB);
  assert.equal(runA.conserved, true);
  assert.equal(
    runA.netNtd,
    runA.grossFareNtd + runA.surgeBonusNtd + runA.tipNtd - runA.fineNtd - runA.damageNtd,
  );
  assert.equal(runA.endingWalletNtd, runA.startingWalletNtd + runA.netNtd);
});
