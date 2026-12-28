// FILE: tests/m17/m17TownshipMultiStopShift.test.ts

import test from "node:test";
import assert from "node:assert/strict";
import {
  COD_ZERO_DISCREPANCY_BONUS_NTD,
  COLD_CHAIN_BREACH_PENALTY_NTD,
  EVENT_COD_DISCREPANCY,
  EVENT_COLD_CHAIN_BREACH,
  EVENT_SHIFT_FINISHED,
  EVENT_SLA_BONUS,
  EVENT_SLA_PENALTY,
  EVENT_STOP_COMPLETED,
  EVENT_SWAP_COMPLETED,
  EVENT_SWAP_STARTED,
  EVENT_WRONG_VEHICLE_REJECTED,
  SHIFT_PHASE_COMPLETED,
  SHIFT_PHASE_RUNNING,
  SHIFT_PHASE_SWAPPING_VEHICLE,
  SHIFT_STOP_COUNT,
  SLA_EARLY_BONUS_NTD,
  SLA_MAX_LATE_PENALTY_NTD,
  TOWNSHIP_SHIFT_STOPS,
  VEHICLE_SWAP_DURATION_SEC,
  VEHICLE_T0_SCOOTER,
  VEHICLE_T2B_REEFER,
  createTownshipMultiStopShift,
} from "../../src/courier/m17/m17TownshipMultiStopShift";
import type { ShiftStepInput } from "../../src/courier/m17/m17TownshipMultiStopShift";

function makeIdleInput(): ShiftStepInput {
  return {
    atCurrentStop: false,
    confirmStopAction: false,
    atDepotSwapBay: false,
    requestVehicleSwap: false,
    codTenderedNtd: 0,
    ambientTempC: 26,
  };
}

test("1. initializes 6-stop mixed-tier East Taiwan manifest with Traditional Chinese parody brands", () => {
  const director = createTownshipMultiStopShift(0x20260101);
  assert.equal(TOWNSHIP_SHIFT_STOPS.length, SHIFT_STOP_COUNT);
  assert.equal(SHIFT_STOP_COUNT, 6);
  assert.equal(director.getStopSpec(0).nameZh, "池上碾米廠");
  assert.equal(director.getStopSpec(1).nameZh, "成功漁港拍賣場");
  assert.equal(director.getStopSpec(2).nameZh, "廟口柑仔店");
  assert.equal(director.getStopSpec(3).nameZh, "太麻里果園");
  assert.equal(director.getStopSpec(4).nameZh, "玉里夜市攤商");
  assert.equal(director.getStopSpec(5).nameZh, "好鄰居智取店／營業所");

  const allowedBrands = new Set([
    "東榮速配",
    "東榮貨運",
    "山貓宅急送",
    "太平洋快送",
    "花東急便",
    "好鄰居智取店",
  ]);
  for (let i = 0; i < SHIFT_STOP_COUNT; i++) {
    assert.ok(allowedBrands.has(director.getStopSpec(i).brandZh));
  }
});

test("2. completes T2B stops 0 and 1 and activates harbor auction cold-chain timer", () => {
  const director = createTownshipMultiStopShift(101);
  const input = makeIdleInput();

  input.atCurrentStop = true;
  input.confirmStopAction = true;
  const r0 = director.stepShift(1.0, input);
  assert.equal((r0.eventFlags & EVENT_STOP_COMPLETED) !== 0, true);
  assert.equal(r0.completedStopCount, 1);
  assert.equal(r0.cargoInCustodyUnits, 8);
  assert.equal(r0.activeColdChainCount, 0);

  const r1 = director.stepShift(1.0, input);
  assert.equal((r1.eventFlags & EVENT_STOP_COMPLETED) !== 0, true);
  assert.equal(r1.completedStopCount, 2);
  assert.equal(r1.cargoInCustodyUnits, 14);
  assert.equal(r1.activeColdChainCount, 1);
  assert.equal(r1.minColdChainRemainingSec, 900);
});

test("3. rejects servicing T0-only stop 2 while still operating T2B reefer", () => {
  const director = createTownshipMultiStopShift(102);
  const input = makeIdleInput();
  input.atCurrentStop = true;
  input.confirmStopAction = true;

  director.stepShift(1.0, input);
  director.stepShift(1.0, input);

  input.codTenderedNtd = 1850;
  const r2 = director.stepShift(1.0, input);
  assert.equal((r2.eventFlags & EVENT_WRONG_VEHICLE_REJECTED) !== 0, true);
  assert.equal(r2.completedStopCount, 2);
  assert.equal(r2.activeStopIndex, 2);
  assert.equal(r2.currentVehicle, VEHICLE_T2B_REEFER);
});

test("4. performs mid-shift depot hot-swap T2B -> T0 while conserving 100% cargo custody", () => {
  const director = createTownshipMultiStopShift(103);
  const input = makeIdleInput();
  input.atCurrentStop = true;
  input.confirmStopAction = true;
  director.stepShift(1.0, input);
  director.stepShift(1.0, input);

  const custodyBefore = director.stepShift(0, makeIdleInput()).cargoInCustodyUnits;
  assert.equal(custodyBefore, 14);

  input.atCurrentStop = false;
  input.confirmStopAction = false;
  input.atDepotSwapBay = true;
  input.requestVehicleSwap = true;
  const startSwap = director.stepShift(1.0, input);
  assert.equal((startSwap.eventFlags & EVENT_SWAP_STARTED) !== 0, true);
  assert.equal(startSwap.phase, SHIFT_PHASE_SWAPPING_VEHICLE);
  assert.equal(startSwap.cargoInCustodyUnits, 14);
  assert.equal(startSwap.custodyConserved, true);

  input.requestVehicleSwap = false;
  let res = startSwap;
  for (let s = 0; s < VEHICLE_SWAP_DURATION_SEC; s++) {
    res = director.stepShift(1.0, input);
  }
  assert.equal((res.eventFlags & EVENT_SWAP_COMPLETED) !== 0, true);
  assert.equal(res.phase, SHIFT_PHASE_RUNNING);
  assert.equal(res.currentVehicle, VEHICLE_T0_SCOOTER);
  assert.equal(res.swapCount, 1);
  assert.equal(res.cargoInCustodyUnits, custodyBefore);
  assert.equal(res.custodyConserved, true);
});

test("5. preserves and continuously ticks cold-chain timers across T2B <-> T0 vehicle hot-swap", () => {
  const director = createTownshipMultiStopShift(104);
  const input = makeIdleInput();
  input.atCurrentStop = true;
  input.confirmStopAction = true;
  director.stepShift(1.0, input);
  const afterPickup = director.stepShift(1.0, input);
  const coldBeforeSwap = afterPickup.minColdChainRemainingSec;
  assert.equal(coldBeforeSwap, 900);

  input.atCurrentStop = false;
  input.confirmStopAction = false;
  input.atDepotSwapBay = true;
  input.requestVehicleSwap = true;
  director.stepShift(1.0, input);

  input.requestVehicleSwap = false;
  let res = director.stepShift(2.0, input);
  const coldMidSwap = res.minColdChainRemainingSec;
  assert.ok(coldMidSwap < coldBeforeSwap);

  for (let i = 0; i < 4; i++) {
    res = director.stepShift(2.0, input);
  }
  assert.equal(res.currentVehicle, VEHICLE_T0_SCOOTER);
  assert.equal(res.activeColdChainCount, 1);
  assert.ok(res.minColdChainRemainingSec < coldMidSwap);
  assert.ok(res.minColdChainRemainingSec > 850);
});

test("6. supports reverse depot hot-swap T0 -> T2B for final locker and depot handover", () => {
  const director = createTownshipMultiStopShift(105);
  const input = makeIdleInput();

  input.atDepotSwapBay = true;
  input.requestVehicleSwap = true;
  director.stepShift(1.0, input);
  input.requestVehicleSwap = false;
  for (let i = 0; i < 5; i++) {
    director.stepShift(2.0, input);
  }
  assert.equal(director.stepShift(0, makeIdleInput()).currentVehicle, VEHICLE_T0_SCOOTER);

  input.atDepotSwapBay = true;
  input.requestVehicleSwap = true;
  director.stepShift(1.0, input);
  input.requestVehicleSwap = false;
  let res = director.stepShift(2.0, input);
  for (let i = 0; i < 4; i++) {
    res = director.stepShift(2.0, input);
  }
  assert.equal(res.currentVehicle, VEHICLE_T2B_REEFER);
  assert.equal(res.swapCount, 2);
});

test("7. denies depot vehicle hot-swap when not at a depot swap bay", () => {
  const director = createTownshipMultiStopShift(106);
  const input = makeIdleInput();
  input.atDepotSwapBay = false;
  input.atCurrentStop = false;
  input.requestVehicleSwap = true;

  const res = director.stepShift(1.0, input);
  assert.equal((res.eventFlags & EVENT_SWAP_STARTED) === 0, true);
  assert.equal(res.phase, SHIFT_PHASE_RUNNING);
  assert.equal(res.currentVehicle, VEHICLE_T2B_REEFER);
  assert.ok(res.statusMessageZh.includes("換車區"));
});

test("8. completes full 6-stop mixed-tier shift with exact cargo custody conservation", () => {
  const director = createTownshipMultiStopShift(107);
  const input = makeIdleInput();

  input.atCurrentStop = true;
  input.confirmStopAction = true;
  director.stepShift(2.0, input);
  director.stepShift(2.0, input);

  input.atCurrentStop = false;
  input.confirmStopAction = false;
  input.atDepotSwapBay = true;
  input.requestVehicleSwap = true;
  director.stepShift(1.0, input);
  input.requestVehicleSwap = false;
  for (let i = 0; i < 5; i++) {
    director.stepShift(2.0, input);
  }

  input.atDepotSwapBay = false;
  input.atCurrentStop = true;
  input.confirmStopAction = true;
  input.codTenderedNtd = 1850;
  director.stepShift(2.0, input);
  input.codTenderedNtd = 0;
  director.stepShift(2.0, input);
  input.codTenderedNtd = 3200;
  director.stepShift(2.0, input);

  input.atCurrentStop = false;
  input.confirmStopAction = false;
  input.atDepotSwapBay = true;
  input.requestVehicleSwap = true;
  director.stepShift(1.0, input);
  input.requestVehicleSwap = false;
  for (let i = 0; i < 5; i++) {
    director.stepShift(2.0, input);
  }

  input.atDepotSwapBay = false;
  input.atCurrentStop = true;
  input.confirmStopAction = true;
  input.codTenderedNtd = 1450;
  const finalRes = director.stepShift(2.0, input);

  assert.equal(finalRes.phase, SHIFT_PHASE_COMPLETED);
  assert.equal((finalRes.eventFlags & EVENT_SHIFT_FINISHED) !== 0, true);
  assert.equal(finalRes.completedStopCount, 6);
  assert.equal(finalRes.totalPickedUpUnits, 19);
  assert.equal(finalRes.cargoDeliveredUnits, 19);
  assert.equal(finalRes.cargoInCustodyUnits, 0);
  assert.equal(finalRes.custodyConserved, true);
  assert.equal(finalRes.activeColdChainCount, 0);
  assert.equal(finalRes.swapCount, 2);
});

test("9. awards SLA early-completion bonus when stops finish ahead of early margin", () => {
  const director = createTownshipMultiStopShift(108);
  const input = makeIdleInput();
  input.atCurrentStop = true;
  input.confirmStopAction = true;

  const r0 = director.stepShift(5.0, input);
  assert.equal((r0.eventFlags & EVENT_SLA_BONUS) !== 0, true);
  assert.equal(r0.slaBonusNtd, SLA_EARLY_BONUS_NTD);
  assert.equal(r0.slaPenaltyNtd, 0);
});

test("10. applies capped SLA late penalty when a stop completes past deadline", () => {
  const director = createTownshipMultiStopShift(109);
  const input = makeIdleInput();

  for (let i = 0; i < 120; i++) {
    director.stepShift(5.0, input);
  }
  input.atCurrentStop = true;
  input.confirmStopAction = true;
  const r0 = director.stepShift(1.0, input);

  assert.equal((r0.eventFlags & EVENT_SLA_PENALTY) !== 0, true);
  assert.equal(r0.slaPenaltyNtd, SLA_MAX_LATE_PENALTY_NTD);
  assert.equal(r0.slaBonusNtd, 0);
});

test("11. awards COD zero-discrepancy bonus when all 6,500 NTD COD stops reconcile exactly", () => {
  const director = createTownshipMultiStopShift(110);
  const input = makeIdleInput();

  input.atCurrentStop = true;
  input.confirmStopAction = true;
  director.stepShift(1.0, input);
  director.stepShift(1.0, input);

  input.atCurrentStop = false;
  input.confirmStopAction = false;
  input.atDepotSwapBay = true;
  input.requestVehicleSwap = true;
  director.stepShift(1.0, input);
  input.requestVehicleSwap = false;
  for (let i = 0; i < 5; i++) {
    director.stepShift(2.0, input);
  }

  input.atDepotSwapBay = false;
  input.atCurrentStop = true;
  input.confirmStopAction = true;
  input.codTenderedNtd = 1850;
  director.stepShift(1.0, input);
  input.codTenderedNtd = 0;
  director.stepShift(1.0, input);
  input.codTenderedNtd = 3200;
  director.stepShift(1.0, input);

  input.atCurrentStop = false;
  input.confirmStopAction = false;
  input.atDepotSwapBay = true;
  input.requestVehicleSwap = true;
  director.stepShift(1.0, input);
  input.requestVehicleSwap = false;
  for (let i = 0; i < 5; i++) {
    director.stepShift(2.0, input);
  }

  input.atDepotSwapBay = false;
  input.atCurrentStop = true;
  input.confirmStopAction = true;
  input.codTenderedNtd = 1450;
  const finalRes = director.stepShift(1.0, input);

  assert.equal(finalRes.codExpectedTotalNtd, 6500);
  assert.equal(finalRes.codCollectedNtd, 6500);
  assert.equal(finalRes.codDiscrepancyNtd, 0);
  assert.equal(finalRes.codZeroDiscrepancy, true);
  assert.equal(finalRes.codBonusNtd, COD_ZERO_DISCREPANCY_BONUS_NTD);
});

test("12. flags COD discrepancy and voids zero-discrepancy bonus on short or over payment", () => {
  const director = createTownshipMultiStopShift(111);
  const input = makeIdleInput();

  input.atCurrentStop = true;
  input.confirmStopAction = true;
  director.stepShift(1.0, input);
  director.stepShift(1.0, input);

  input.atCurrentStop = false;
  input.confirmStopAction = false;
  input.atDepotSwapBay = true;
  input.requestVehicleSwap = true;
  director.stepShift(1.0, input);
  input.requestVehicleSwap = false;
  for (let i = 0; i < 5; i++) {
    director.stepShift(2.0, input);
  }

  input.atDepotSwapBay = false;
  input.atCurrentStop = true;
  input.confirmStopAction = true;
  input.codTenderedNtd = 1800;
  const r2 = director.stepShift(1.0, input);
  assert.equal((r2.eventFlags & EVENT_COD_DISCREPANCY) !== 0, true);
  assert.equal(r2.codDiscrepancyNtd, 50);
  assert.equal(r2.codZeroDiscrepancy, false);

  input.codTenderedNtd = 0;
  director.stepShift(1.0, input);
  input.codTenderedNtd = 3200;
  director.stepShift(1.0, input);

  input.atCurrentStop = false;
  input.confirmStopAction = false;
  input.atDepotSwapBay = true;
  input.requestVehicleSwap = true;
  director.stepShift(1.0, input);
  input.requestVehicleSwap = false;
  for (let i = 0; i < 5; i++) {
    director.stepShift(2.0, input);
  }

  input.atDepotSwapBay = false;
  input.atCurrentStop = true;
  input.confirmStopAction = true;
  input.codTenderedNtd = 1450;
  const finalRes = director.stepShift(1.0, input);
  assert.equal(finalRes.codDiscrepancyNtd, 50);
  assert.equal(finalRes.codBonusNtd, 0);
});

test("13. detects cold-chain breach when timer expires before delivery and applies spoilage penalty", () => {
  const director = createTownshipMultiStopShift(112);
  const input = makeIdleInput();
  input.atCurrentStop = true;
  input.confirmStopAction = true;
  director.stepShift(1.0, input);
  director.stepShift(1.0, input);

  input.atCurrentStop = false;
  input.confirmStopAction = false;
  input.ambientTempC = 36;

  let breachSeen = false;
  let last = director.stepShift(5.0, input);
  for (let i = 0; i < 240; i++) {
    last = director.stepShift(5.0, input);
    if ((last.eventFlags & EVENT_COLD_CHAIN_BREACH) !== 0) {
      breachSeen = true;
      break;
    }
  }
  assert.equal(breachSeen, true);
  assert.equal(last.coldChainBreachCount, 1);
  assert.equal(last.coldChainPenaltyNtd, COLD_CHAIN_BREACH_PENALTY_NTD);
});

test("14. drains cold-chain faster on T0 scooter insulated box than on T2B active reefer in heat", () => {
  const dirReefer = createTownshipMultiStopShift(113);
  const dirScooter = createTownshipMultiStopShift(113);

  const pickup = makeIdleInput();
  pickup.atCurrentStop = true;
  pickup.confirmStopAction = true;
  dirReefer.stepShift(1.0, pickup);
  dirReefer.stepShift(1.0, pickup);
  dirScooter.stepShift(1.0, pickup);
  dirScooter.stepShift(1.0, pickup);

  const swapIn = makeIdleInput();
  swapIn.atDepotSwapBay = true;
  swapIn.requestVehicleSwap = true;
  dirScooter.stepShift(1.0, swapIn);
  swapIn.requestVehicleSwap = false;
  for (let i = 0; i < 5; i++) {
    dirScooter.stepShift(2.0, swapIn);
  }

  const hotIdle = makeIdleInput();
  hotIdle.ambientTempC = 34;
  const reeferBefore = dirReefer.stepShift(0, hotIdle).minColdChainRemainingSec;
  const scooterBefore = dirScooter.stepShift(0, hotIdle).minColdChainRemainingSec;

  for (let i = 0; i < 4; i++) {
    dirReefer.stepShift(5.0, hotIdle);
    dirScooter.stepShift(5.0, hotIdle);
  }

  const reeferDrain = reeferBefore - dirReefer.stepShift(0, hotIdle).minColdChainRemainingSec;
  const scooterDrain = scooterBefore - dirScooter.stepShift(0, hotIdle).minColdChainRemainingSec;
  assert.ok(scooterDrain > reeferDrain);
});

test("15. guards against NaN, Infinity, negative dt, and invalid COD or temperature inputs", () => {
  const director = createTownshipMultiStopShift(Number.NaN);
  const badInput: ShiftStepInput = {
    atCurrentStop: false,
    confirmStopAction: false,
    atDepotSwapBay: false,
    requestVehicleSwap: false,
    codTenderedNtd: Number.NaN,
    ambientTempC: Number.POSITIVE_INFINITY,
  };

  const r1 = director.stepShift(Number.NaN, badInput);
  const r2 = director.stepShift(Number.POSITIVE_INFINITY, badInput);
  const r3 = director.stepShift(-100, badInput);

  assert.equal(Number.isFinite(r1.shiftElapsedSec), true);
  assert.equal(Number.isFinite(r2.shiftElapsedSec), true);
  assert.equal(Number.isFinite(r3.shiftElapsedSec), true);
  assert.equal(r1.shiftElapsedSec, 0);
  assert.equal(r2.shiftElapsedSec, 0);
  assert.equal(r3.shiftElapsedSec, 0);
  assert.equal(Number.isFinite(r3.netPayoutNtd), true);
});

test("16. preserves zero-GC reused result reference and deterministic outputs for equal seeds", () => {
  const a = createTownshipMultiStopShift(0x55aa17);
  const b = createTownshipMultiStopShift(0x55aa17);
  const input = makeIdleInput();

  const firstRef = a.stepShift(1.0, input);
  const secondRef = a.stepShift(1.0, input);
  assert.equal(firstRef, secondRef);

  b.stepShift(1.0, input);
  const bSecond = b.stepShift(1.0, input);
  assert.equal(a.getManifestCode(), b.getManifestCode());
  assert.equal(secondRef.shiftElapsedSec, bSecond.shiftElapsedSec);
  assert.equal(secondRef.netPayoutNtd, bSecond.netPayoutNtd);
});
