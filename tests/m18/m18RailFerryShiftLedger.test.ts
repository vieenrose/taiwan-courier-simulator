// FILE: tests/m18/m18RailFerryShiftLedger.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CITATION_TYPE,
  LEDGER_BUCKET,
  SHIFT_LEG_TYPE,
  createM18ShiftLedger,
  finalizeM18Shift,
  isM18LedgerConserved,
  recordCitationDebit,
  recordLegSettlement,
} from '../../src/courier/m18/m18RailFerryShiftLedger.ts';
import type { CitationType, ShiftLegType } from '../../src/courier/m18/m18RailFerryShiftLedger.ts';

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('M18 Rail/Ferry Shift Ledger', () => {
  it('1. initializes 8-bucket Int32Array with exact initial balance and conservation', () => {
    const ledger = createM18ShiftLedger(5000);
    assert.equal(ledger.buckets.length, 8);
    assert.equal(ledger.buckets[LEDGER_BUCKET.INITIAL], 5000);
    assert.equal(ledger.buckets[LEDGER_BUCKET.BASE_FARE], 0);
    assert.equal(ledger.buckets[LEDGER_BUCKET.SURCHARGES], 0);
    assert.equal(ledger.buckets[LEDGER_BUCKET.BONUSES], 0);
    assert.equal(ledger.buckets[LEDGER_BUCKET.FINES], 0);
    assert.equal(ledger.buckets[LEDGER_BUCKET.REPAIR], 0);
    assert.equal(ledger.buckets[LEDGER_BUCKET.FUEL], 0);
    assert.equal(ledger.buckets[LEDGER_BUCKET.BALANCE], 5000);
    assert.equal(isM18LedgerConserved(ledger), true);
  });

  it('2. records ferry, rail-link, hilltown, locker/RMA, and coastal turnout legs in place', () => {
    const ledger = createM18ShiftLedger(1000);
    assert.equal(recordLegSettlement(ledger, SHIFT_LEG_TYPE.FERRY_PORT, 450, 180, 120, 60, 0, true), 0);
    assert.equal(recordLegSettlement(ledger, SHIFT_LEG_TYPE.RAIL_LINK, 520, 100, 150, 75, 0, true), 1);
    assert.equal(
      recordLegSettlement(ledger, SHIFT_LEG_TYPE.HILLTOWN_PRECISION, 600, 140, 220, 90, 0, true),
      2,
    );
    assert.equal(recordLegSettlement(ledger, SHIFT_LEG_TYPE.LOCKER_RMA, 380, 60, 90, 45, 0, true), 3);
    assert.equal(
      recordLegSettlement(ledger, SHIFT_LEG_TYPE.COASTAL_BUS_TURNOUT, 410, 80, 70, 50, 0, true),
      4,
    );

    assert.equal(ledger.legCount, 5);
    assert.equal(ledger.ferryLegsCompleted, 1);
    assert.equal(ledger.railLinkLegsCompleted, 1);
    assert.equal(ledger.hilltownLegsCompleted, 1);
    assert.equal(ledger.lockerRmaLegsCompleted, 1);
    assert.equal(ledger.coastalTurnoutLegsCompleted, 1);
    assert.equal(ledger.buckets[LEDGER_BUCKET.BASE_FARE], 2360);
    assert.equal(ledger.buckets[LEDGER_BUCKET.SURCHARGES], 560);
    assert.equal(ledger.buckets[LEDGER_BUCKET.BONUSES], 650);
    assert.equal(ledger.buckets[LEDGER_BUCKET.FUEL], 320);
    assert.equal(ledger.buckets[LEDGER_BUCKET.BALANCE], 1000 + 2360 + 560 + 650 - 320);
    assert.equal(isM18LedgerConserved(ledger), true);
  });

  it('3. records TRA crossing and curb fines and preserves exact NTD conservation', () => {
    const ledger = createM18ShiftLedger(2000);
    recordLegSettlement(ledger, SHIFT_LEG_TYPE.RAIL_LINK, 500, 100, 50, 80, 120, true);
    const c0 = recordCitationDebit(ledger, CITATION_TYPE.TRA_CROSSING_VIOLATION, 600, 12500);
    const c1 = recordCitationDebit(ledger, CITATION_TYPE.CURB_RED_LINE, 300, 24000);

    assert.equal(c0, 0);
    assert.equal(c1, 1);
    assert.equal(ledger.citationCount, 2);
    assert.equal(ledger.buckets[LEDGER_BUCKET.FINES], 900);
    assert.equal(ledger.buckets[LEDGER_BUCKET.BALANCE], 2000 + 500 + 100 + 50 - 80 - 120 - 900);
    assert.equal(isM18LedgerConserved(ledger), true);
  });

  it('4. awards deterministic grade S for clean high-profit multi-leg shift', () => {
    const ledger = createM18ShiftLedger(3000);
    recordLegSettlement(ledger, SHIFT_LEG_TYPE.FERRY_PORT, 600, 200, 150, 70, 0, true);
    recordLegSettlement(ledger, SHIFT_LEG_TYPE.RAIL_LINK, 550, 120, 140, 60, 0, true);
    recordLegSettlement(ledger, SHIFT_LEG_TYPE.HILLTOWN_PRECISION, 650, 160, 200, 80, 0, true);
    recordLegSettlement(ledger, SHIFT_LEG_TYPE.LOCKER_RMA, 500, 80, 100, 50, 0, true);

    const summary = finalizeM18Shift(ledger);
    assert.equal(summary.grade, 'S');
    assert.equal(summary.conserved, true);
    assert.equal(summary.onTimeBps, 10000);
    assert.equal(summary.netProfitNtd, 3190);
    assert.equal(ledger.finalized, true);
  });

  it('5. awards deterministic grade A when one minor citation or repair disqualifies S', () => {
    const ledger = createM18ShiftLedger(3000);
    recordLegSettlement(ledger, SHIFT_LEG_TYPE.FERRY_PORT, 600, 200, 150, 70, 0, true);
    recordLegSettlement(ledger, SHIFT_LEG_TYPE.RAIL_LINK, 550, 120, 140, 60, 0, true);
    recordLegSettlement(ledger, SHIFT_LEG_TYPE.HILLTOWN_PRECISION, 650, 160, 200, 80, 0, true);
    recordLegSettlement(ledger, SHIFT_LEG_TYPE.LOCKER_RMA, 500, 80, 100, 50, 0, true);
    recordCitationDebit(ledger, CITATION_TYPE.CURB_RED_LINE, 300, 40000);

    const summary = finalizeM18Shift(ledger);
    assert.equal(summary.grade, 'A');
    assert.equal(summary.conserved, true);
    assert.equal(summary.citationCount, 1);
  });

  it('6. awards deterministic grade B for moderate profit and on-time rate', () => {
    const ledger = createM18ShiftLedger(1000);
    recordLegSettlement(ledger, SHIFT_LEG_TYPE.FERRY_PORT, 450, 100, 50, 80, 0, true);
    recordLegSettlement(ledger, SHIFT_LEG_TYPE.LOCKER_RMA, 400, 60, 0, 70, 100, true);
    recordLegSettlement(ledger, SHIFT_LEG_TYPE.COASTAL_BUS_TURNOUT, 300, 0, 0, 90, 50, false);

    const summary = finalizeM18Shift(ledger);
    assert.equal(summary.grade, 'B');
    assert.equal(summary.onTimeBps, 6666);
    assert.equal(summary.netProfitNtd, 970);
    assert.equal(summary.conserved, true);
  });

  it('7. awards deterministic grade C for low-profit or single-leg shift', () => {
    const ledger = createM18ShiftLedger(1500);
    recordLegSettlement(ledger, SHIFT_LEG_TYPE.LOCKER_RMA, 250, 0, 0, 80, 0, false);
    recordCitationDebit(ledger, CITATION_TYPE.FERRY_CUTOFF_PENALTY, 400, 5500);

    const summary = finalizeM18Shift(ledger);
    assert.equal(summary.grade, 'C');
    assert.equal(summary.netProfitNtd, -230);
    assert.equal(summary.balanceNtd, 1270);
    assert.equal(summary.conserved, true);
  });

  it('8. freezes ledger mutations after finalizeM18Shift', () => {
    const ledger = createM18ShiftLedger(1200);
    recordLegSettlement(ledger, SHIFT_LEG_TYPE.FERRY_PORT, 400, 100, 50, 40, 0, true);
    const beforeSummary = finalizeM18Shift(ledger);

    assert.equal(recordLegSettlement(ledger, SHIFT_LEG_TYPE.RAIL_LINK, 500, 50, 50, 30, 0, true), -1);
    assert.equal(recordCitationDebit(ledger, CITATION_TYPE.CURB_RED_LINE, 300, 9000), -1);
    assert.equal(ledger.legCount, 1);
    assert.equal(ledger.citationCount, 0);
    assert.equal(ledger.buckets[LEDGER_BUCKET.BALANCE], beforeSummary.balanceNtd);
    assert.equal(isM18LedgerConserved(ledger), true);
  });

  it('9. enforces fixed-capacity typed-array bounds without resizing or allocation', () => {
    const ledger = createM18ShiftLedger(500, 2, 1);
    assert.equal(recordLegSettlement(ledger, SHIFT_LEG_TYPE.FERRY_PORT, 300, 50, 0, 20, 0, true), 0);
    assert.equal(recordLegSettlement(ledger, SHIFT_LEG_TYPE.RAIL_LINK, 300, 50, 0, 20, 0, true), 1);
    assert.equal(recordLegSettlement(ledger, SHIFT_LEG_TYPE.LOCKER_RMA, 300, 50, 0, 20, 0, true), -1);

    assert.equal(recordCitationDebit(ledger, CITATION_TYPE.CURB_RED_LINE, 200, 1000), 0);
    assert.equal(recordCitationDebit(ledger, CITATION_TYPE.CURB_RED_LINE, 200, 2000), -1);

    assert.equal(ledger.legCount, 2);
    assert.equal(ledger.citationCount, 1);
    assert.equal(isM18LedgerConserved(ledger), true);
  });

  it('10. truncates fractional inputs and clamps negative or non-finite values to zero float drift', () => {
    const ledger = createM18ShiftLedger(1000.99);
    recordLegSettlement(
      ledger,
      SHIFT_LEG_TYPE.HILLTOWN_PRECISION,
      333.9,
      111.7,
      55.5,
      Number.NaN,
      -250,
      true,
    );
    recordCitationDebit(ledger, CITATION_TYPE.BUS_TURNOUT_ENCROACHMENT, 199.8, Number.POSITIVE_INFINITY);

    assert.equal(ledger.buckets[LEDGER_BUCKET.INITIAL], 1000);
    assert.equal(ledger.buckets[LEDGER_BUCKET.BASE_FARE], 333);
    assert.equal(ledger.buckets[LEDGER_BUCKET.SURCHARGES], 111);
    assert.equal(ledger.buckets[LEDGER_BUCKET.BONUSES], 55);
    assert.equal(ledger.buckets[LEDGER_BUCKET.FUEL], 0);
    assert.equal(ledger.buckets[LEDGER_BUCKET.REPAIR], 0);
    assert.equal(ledger.buckets[LEDGER_BUCKET.FINES], 199);
    assert.equal(ledger.buckets[LEDGER_BUCKET.BALANCE], 1300);
    assert.equal(isM18LedgerConserved(ledger), true);
  });

  it('11. detects direct tampering on balance bucket via isM18LedgerConserved', () => {
    const ledger = createM18ShiftLedger(2500);
    recordLegSettlement(ledger, SHIFT_LEG_TYPE.FERRY_PORT, 400, 100, 80, 50, 0, true);
    assert.equal(isM18LedgerConserved(ledger), true);

    ledger.buckets[LEDGER_BUCKET.BALANCE] = (ledger.buckets[LEDGER_BUCKET.BALANCE] ?? 0) + 1;
    assert.equal(isM18LedgerConserved(ledger), false);
  });

  it('12. detects double-entry desynchronization when leg pool diverges from buckets', () => {
    const ledger = createM18ShiftLedger(2500);
    recordLegSettlement(ledger, SHIFT_LEG_TYPE.RAIL_LINK, 500, 100, 50, 40, 0, true);
    assert.equal(isM18LedgerConserved(ledger), true);

    ledger.legBonuses[0] = (ledger.legBonuses[0] ?? 0) + 10;
    assert.equal(isM18LedgerConserved(ledger), false);
  });

  it('13. rejects out-of-range legType and citationType without mutating state', () => {
    const ledger = createM18ShiftLedger(1000);
    assert.equal(
      recordLegSettlement(ledger, 99 as ShiftLegType, 500, 100, 50, 20, 0, true),
      -1,
    );
    assert.equal(
      recordCitationDebit(ledger, 77 as CitationType, 300, 5000),
      -1,
    );
    assert.equal(ledger.legCount, 0);
    assert.equal(ledger.citationCount, 0);
    assert.equal(ledger.buckets[LEDGER_BUCKET.BALANCE], 1000);
    assert.equal(isM18LedgerConserved(ledger), true);
  });

  it('14. maintains exact integer conservation across 64 seeded randomized legs and 16 citations', () => {
    const rng = createSeededRng(0x1818c0de);
    const ledger = createM18ShiftLedger(10000, 64, 16);

    for (let i = 0; i < 64; i += 1) {
      const legType = Math.floor(rng() * 5) as ShiftLegType;
      const base = 200 + Math.floor(rng() * 600);
      const surcharge = Math.floor(rng() * 250);
      const bonus = Math.floor(rng() * 200);
      const fuel = 30 + Math.floor(rng() * 120);
      const repair = rng() < 0.2 ? Math.floor(rng() * 300) : 0;
      const onTime = rng() > 0.15;

      const slot = recordLegSettlement(ledger, legType, base, surcharge, bonus, fuel, repair, onTime);
      assert.equal(slot, i);
    }

    for (let j = 0; j < 16; j += 1) {
      const citType = Math.floor(rng() * 5) as CitationType;
      const fine = 150 + Math.floor(rng() * 500);
      const ts = (j + 1) * 15000;
      const slot = recordCitationDebit(ledger, citType, fine, ts);
      assert.equal(slot, j);
    }

    assert.equal(isM18LedgerConserved(ledger), true);
    const summary = finalizeM18Shift(ledger);
    assert.equal(summary.conserved, true);
    assert.equal(summary.legCount, 64);
    assert.equal(summary.citationCount, 16);
    assert.equal(
      summary.balanceNtd,
      summary.initialNtd +
        summary.baseFareNtd +
        summary.surchargesNtd +
        summary.bonusesNtd -
        summary.finesNtd -
        summary.repairNtd -
        summary.fuelNtd,
    );
  });
});
