// FILE: tests/m18/m18FugangFerryCutoff.test.ts

import test from "node:test";
import assert from "node:assert/strict";
import {
  FERRY_DEST_GREEN_ISLAND,
  FERRY_DEST_ORCHID_ISLAND,
  FERRY_EVENT_DEPARTED,
  FERRY_EVENT_FINAL_CALL,
  FERRY_EVENT_GATE_CLOSED,
  FERRY_EVENT_HEAVY_SPRAY,
  FERRY_EVENT_MOISTURE_DAMAGE,
  FERRY_EVENT_NONE,
  FERRY_GATE_CLOSED,
  FERRY_GATE_DEPARTED,
  FERRY_GATE_FINAL_CALL,
  FERRY_GATE_OPEN,
  FERRY_GREEN_ISLAND_DEPARTURE_SEC,
  FERRY_MAX_PALLET_KG,
  FERRY_MOISTURE_PENALTY_NTD,
  FERRY_ORCHID_ISLAND_DEPARTURE_SEC,
  FERRY_REBOOK_FEE_NTD,
  FERRY_REJECT_GATE_CLOSED,
  FERRY_REJECT_INVALID_MASS,
  FERRY_REJECT_MANIFEST_FULL,
  FERRY_REJECT_OVERWEIGHT,
  MAX_FERRY_PALLETS,
  applySaltWrap,
  createFerryCutoffState,
  registerFerryPallet,
  settleFerryManifest,
  stepFerryCutoff,
} from "../../src/courier/m18/m18FugangFerryCutoff.ts";

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("1. initializes Green Island and Orchid Island timetables with OPEN gate", () => {
  const green = createFerryCutoffState(FERRY_DEST_GREEN_ISLAND);
  const orchid = createFerryCutoffState(FERRY_DEST_ORCHID_ISLAND);

  assert.equal(green.destination, FERRY_DEST_GREEN_ISLAND);
  assert.equal(green.departureTimeSec, FERRY_GREEN_ISLAND_DEPARTURE_SEC);
  assert.equal(green.gatePhase, FERRY_GATE_OPEN);

  assert.equal(orchid.destination, FERRY_DEST_ORCHID_ISLAND);
  assert.equal(orchid.departureTimeSec, FERRY_ORCHID_ISLAND_DEPARTURE_SEC);
  assert.equal(orchid.gatePhase, FERRY_GATE_OPEN);
});

test("2. allocates fixed-capacity typed-array pools of length MAX_FERRY_PALLETS (16)", () => {
  const state = createFerryCutoffState();
  assert.equal(MAX_FERRY_PALLETS, 16);
  assert.ok(state.palletMassKg instanceof Float32Array);
  assert.ok(state.palletMoisture01 instanceof Float32Array);
  assert.ok(state.palletWrapped instanceof Uint8Array);
  assert.ok(state.palletLoaded instanceof Uint8Array);
  assert.equal(state.palletMassKg.length, MAX_FERRY_PALLETS);
  assert.equal(state.palletMoisture01.length, MAX_FERRY_PALLETS);
  assert.equal(state.palletWrapped.length, MAX_FERRY_PALLETS);
  assert.equal(state.palletLoaded.length, MAX_FERRY_PALLETS);
});

test("3. registers valid pallet and updates mass and flags", () => {
  const state = createFerryCutoffState(FERRY_DEST_GREEN_ISLAND);
  const idx = registerFerryPallet(state, 125.5, 1);

  assert.equal(idx, 0);
  assert.equal(state.loadedCount, 1);
  assert.equal(state.loadedKg, 125.5);
  assert.equal(state.palletLoaded[0], 1);
  assert.equal(state.palletWrapped[0], 1);
  assert.equal(state.palletMassKg[0], 125.5);
});

test("4. accepts exact 180 kg weighbridge boundary and preserves mass conservation", () => {
  const state = createFerryCutoffState();
  const idx = registerFerryPallet(state, FERRY_MAX_PALLET_KG, false);

  assert.equal(idx, 0);
  assert.equal(state.loadedCount, 1);
  assert.equal(state.loadedKg, 180);
  assert.ok(state.loadedKg <= FERRY_MAX_PALLET_KG * state.loadedCount);
});

test("5. rejects overweight pallets (> 180 kg) without charging rebook fee", () => {
  const state = createFerryCutoffState();
  const res = registerFerryPallet(state, 180.01, true);

  assert.equal(res, FERRY_REJECT_OVERWEIGHT);
  assert.equal(state.loadedCount, 0);
  assert.equal(state.loadedKg, 0);
  assert.equal(state.rejectedOverweightCount, 1);
  assert.equal(state.rebookFeeNtd, 0);
});

test("6. rejects non-positive and NaN pallet masses cleanly", () => {
  const state = createFerryCutoffState();

  assert.equal(registerFerryPallet(state, 0), FERRY_REJECT_INVALID_MASS);
  assert.equal(registerFerryPallet(state, -12), FERRY_REJECT_INVALID_MASS);
  assert.equal(registerFerryPallet(state, Number.NaN), FERRY_REJECT_INVALID_MASS);
  assert.equal(state.loadedCount, 0);
  assert.equal(state.rebookFeeNtd, 0);
});

test("7. enforces MAX_FERRY_PALLETS capacity limit on 17th pallet", () => {
  const state = createFerryCutoffState();
  for (let i = 0; i < MAX_FERRY_PALLETS; i += 1) {
    assert.equal(registerFerryPallet(state, 100), i);
  }

  assert.equal(registerFerryPallet(state, 50), FERRY_REJECT_MANIFEST_FULL);
  assert.equal(state.loadedCount, MAX_FERRY_PALLETS);
  assert.equal(state.loadedKg, 1600);
});

test("8. transitions gate monotonically OPEN -> FINAL_CALL -> CLOSED -> DEPARTED", () => {
  const state = createFerryCutoffState(FERRY_DEST_GREEN_ISLAND, 600);

  const m1 = stepFerryCutoff(state, 400, 4, 0.2);
  assert.equal(state.gatePhase, FERRY_GATE_OPEN);
  assert.equal(m1 & FERRY_EVENT_FINAL_CALL, 0);

  const m2 = stepFerryCutoff(state, 20, 4, 0.2);
  assert.equal(state.gatePhase, FERRY_GATE_FINAL_CALL);
  assert.notEqual(m2 & FERRY_EVENT_FINAL_CALL, 0);

  const m3 = stepFerryCutoff(state, 120, 4, 0.2);
  assert.equal(state.gatePhase, FERRY_GATE_CLOSED);
  assert.notEqual(m3 & FERRY_EVENT_GATE_CLOSED, 0);

  const m4 = stepFerryCutoff(state, 60, 4, 0.2);
  assert.equal(state.gatePhase, FERRY_GATE_DEPARTED);
  assert.notEqual(m4 & FERRY_EVENT_DEPARTED, 0);
});

test("9. CLOSED gate rejects late pallets deterministically with exact NT$2,400 rebook fee", () => {
  const state = createFerryCutoffState(FERRY_DEST_GREEN_ISLAND, 600);
  assert.equal(registerFerryPallet(state, 90), 0);

  stepFerryCutoff(state, 540, 5, 0.3);
  assert.equal(state.gatePhase, FERRY_GATE_CLOSED);

  assert.equal(registerFerryPallet(state, 80), FERRY_REJECT_GATE_CLOSED);
  assert.equal(state.rejectedLateCount, 1);
  assert.equal(state.rebookFeeNtd, FERRY_REBOOK_FEE_NTD);

  assert.equal(registerFerryPallet(state, 70), FERRY_REJECT_GATE_CLOSED);
  assert.equal(state.rejectedLateCount, 2);
  assert.equal(state.rebookFeeNtd, FERRY_REBOOK_FEE_NTD * 2);
  assert.equal(state.loadedCount, 1);
});

test("10. DEPARTED gate also rejects late pallets with exact NT$2,400 rebook fee", () => {
  const state = createFerryCutoffState(FERRY_DEST_ORCHID_ISLAND, 300);
  stepFerryCutoff(state, 310, 6, 0.4);

  assert.equal(state.gatePhase, FERRY_GATE_DEPARTED);
  assert.equal(registerFerryPallet(state, 60), FERRY_REJECT_GATE_CLOSED);
  assert.equal(state.rebookFeeNtd, 2400);
});

test("11. waterproof wrap caps salt-spray moisture rate at <= 15% of unwrapped", () => {
  const state = createFerryCutoffState(FERRY_DEST_GREEN_ISLAND, 600);
  const unwrappedIdx = registerFerryPallet(state, 100, 0);
  const wrappedIdx = registerFerryPallet(state, 100, 1);

  assert.equal(unwrappedIdx, 0);
  assert.equal(wrappedIdx, 1);

  const mask = stepFerryCutoff(state, 10, 16, 0.85);
  assert.notEqual(mask & FERRY_EVENT_HEAVY_SPRAY, 0);

  const unwrappedMoisture = state.palletMoisture01[0] ?? 0;
  const wrappedMoisture = state.palletMoisture01[1] ?? 0;
  assert.ok(unwrappedMoisture > 0);
  assert.ok(wrappedMoisture > 0);
  assert.ok(wrappedMoisture / unwrappedMoisture <= 0.15);
});

test("12. applySaltWrap retrofits a loaded pallet and rejects invalid or departed targets", () => {
  const state = createFerryCutoffState(FERRY_DEST_GREEN_ISLAND, 600);
  const p0 = registerFerryPallet(state, 110, 0);
  const p1 = registerFerryPallet(state, 110, 0);

  assert.equal(applySaltWrap(state, -1), false);
  assert.equal(applySaltWrap(state, 5), false);
  assert.equal(applySaltWrap(state, p1), true);
  assert.equal(state.palletWrapped[p1], 1);

  stepFerryCutoff(state, 12, 10, 0.5);
  const m0 = state.palletMoisture01[p0] ?? 0;
  const m1 = state.palletMoisture01[p1] ?? 0;
  assert.ok(m1 / m0 <= 0.15);

  stepFerryCutoff(state, 600, 10, 0.5);
  assert.equal(state.gatePhase, FERRY_GATE_DEPARTED);
  assert.equal(applySaltWrap(state, p0), false);
});

test("13. moisture damage fires once per pallet and ingress halts after DEPARTED", () => {
  const state = createFerryCutoffState(FERRY_DEST_GREEN_ISLAND, 600);
  registerFerryPallet(state, 140, 0);

  let damageTriggers = 0;
  for (let i = 0; i < 40; i += 1) {
    const mask = stepFerryCutoff(state, 1, 18, 0.9);
    if ((mask & FERRY_EVENT_MOISTURE_DAMAGE) !== 0) {
      damageTriggers += 1;
    }
  }

  assert.equal(damageTriggers, 1);
  assert.equal(state.moistureDamagedCount, 1);

  stepFerryCutoff(state, 600, 0, 0);
  assert.equal(state.gatePhase, FERRY_GATE_DEPARTED);
  const moistureAtDeparture = state.palletMoisture01[0] ?? 0;
  stepFerryCutoff(state, 100, 25, 1.0);
  assert.equal(state.palletMoisture01[0], moistureAtDeparture);
});

test("14. handles dtSec <= 0 safely and emits all crossed phase bits on large step", () => {
  const state = createFerryCutoffState(FERRY_DEST_GREEN_ISLAND, 600);
  assert.equal(stepFerryCutoff(state, 0, 10, 0.5), FERRY_EVENT_NONE);
  assert.equal(stepFerryCutoff(state, -5, 10, 0.5), FERRY_EVENT_NONE);

  const mask = stepFerryCutoff(state, 700, 5, 0.2);
  assert.notEqual(mask & FERRY_EVENT_FINAL_CALL, 0);
  assert.notEqual(mask & FERRY_EVENT_GATE_CLOSED, 0);
  assert.notEqual(mask & FERRY_EVENT_DEPARTED, 0);
  assert.equal(state.gatePhase, FERRY_GATE_DEPARTED);
});

test("15. settleFerryManifest reports exact counts, penalties, and mass conservation", () => {
  const state = createFerryCutoffState(FERRY_DEST_ORCHID_ISLAND, 600);
  registerFerryPallet(state, 180, 0);
  registerFerryPallet(state, 120, 1);
  registerFerryPallet(state, 200, 0);

  stepFerryCutoff(state, 35, 18, 0.95);
  stepFerryCutoff(state, 510, 2, 0.1);
  registerFerryPallet(state, 50, 1);

  const settlement = settleFerryManifest(state);
  assert.equal(settlement.destination, FERRY_DEST_ORCHID_ISLAND);
  assert.equal(settlement.gatePhase, FERRY_GATE_CLOSED);
  assert.equal(settlement.loadedCount, 2);
  assert.equal(settlement.loadedKg, 300);
  assert.equal(settlement.wrappedCount, 1);
  assert.equal(settlement.damagedCount, 1);
  assert.equal(settlement.rejectedOverweightCount, 1);
  assert.equal(settlement.rejectedLateCount, 1);
  assert.equal(settlement.rebookFeeNtd, FERRY_REBOOK_FEE_NTD);
  assert.equal(settlement.damagePenaltyNtd, FERRY_MOISTURE_PENALTY_NTD);
  assert.equal(
    settlement.totalPenaltyNtd,
    FERRY_REBOOK_FEE_NTD + FERRY_MOISTURE_PENALTY_NTD,
  );
  assert.equal(settlement.massConservationOk, true);
});

test("16. deterministic seeded fuzz verifies all ferry invariants and replay parity", () => {
  const runScenario = (seed: number) => {
    const rng = createMulberry32(seed);
    const dest =
      rng() < 0.5 ? FERRY_DEST_GREEN_ISLAND : FERRY_DEST_ORCHID_ISLAND;
    const state = createFerryCutoffState(dest, 400 + Math.floor(rng() * 300));

    for (let step = 0; step < 60; step += 1) {
      if (rng() < 0.45) {
        const mass = 20 + rng() * 210;
        const wrapped = rng() < 0.5 ? 1 : 0;
        registerFerryPallet(state, mass, wrapped);
      }

      stepFerryCutoff(state, 5 + rng() * 15, rng() * 20, rng());

      assert.ok(
        state.loadedKg <= FERRY_MAX_PALLET_KG * state.loadedCount + 1e-4,
        "mass conservation violated",
      );
      assert.equal(
        state.rebookFeeNtd,
        state.rejectedLateCount * FERRY_REBOOK_FEE_NTD,
        "rebook fee mismatch",
      );
    }

    return settleFerryManifest(state);
  };

  for (let seed = 1801; seed <= 1850; seed += 1) {
    const first = runScenario(seed);
    const second = runScenario(seed);
    assert.deepEqual(first, second);
    assert.equal(first.massConservationOk, true);
  }
});
