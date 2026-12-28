// FILE: tests/m17/m17ParcelFragilityAndMoisture.test.ts

import test from "node:test";
import assert from "node:assert/strict";
import {
  CHISHANG_RICE_MASS_KG,
  COD_FEE_TWD,
  CONSOLIDATION_DISCOUNT_PER_EXTRA_TWD,
  PARCEL_TYPE_CHISHANG_RICE_25KG,
  PARCEL_TYPE_GENERAL_DRY,
  PARCEL_TYPE_TAIMALI_CUSTARD_APPLE,
  PARODY_CARRIER_BRANDS,
  STACK_CRUSH_LIMIT_KGF,
  computeCodAndConsolidationLedger,
  createParcelFragilityPool,
  formatParcelStatusZhTw,
  getCarrierBrandNameZhTw,
  registerParcelSlot,
  removeParcelSlot,
  resetParcelFragilityPool,
  stepParcelFragility,
} from "../../src/courier/m17/m17ParcelFragilityAndMoisture";

test("1. pool initialization, registration, and clean reset", () => {
  const pool = createParcelFragilityPool(8);
  assert.equal(pool.capacity, 8);
  assert.equal(pool.activeCount, 0);

  const s0 = registerParcelSlot(
    { parcelType: PARCEL_TYPE_TAIMALI_CUSTARD_APPLE, brandId: 0 },
    pool
  );
  assert.equal(s0, 0);
  assert.equal(pool.activeCount, 1);
  assert.equal(pool.hasFivePlyFoilKraft[s0], 1);
  assert.equal(pool.hasEpeNetSleeve[s0], 1);
  assert.equal(pool.integrity01[s0], 1);

  resetParcelFragilityPool(pool);
  assert.equal(pool.activeCount, 0);
  assert.equal(pool.active[s0], 0);
  assert.equal(pool.stepCount, 0);
});

test("2. pool capacity returns -1 when full and reuses freed slots", () => {
  const pool = createParcelFragilityPool(2);
  const a = registerParcelSlot({ parcelType: PARCEL_TYPE_GENERAL_DRY, brandId: 1 }, pool);
  const b = registerParcelSlot({ parcelType: PARCEL_TYPE_GENERAL_DRY, brandId: 2 }, pool);
  const c = registerParcelSlot({ parcelType: PARCEL_TYPE_GENERAL_DRY, brandId: 3 }, pool);

  assert.equal(a, 0);
  assert.equal(b, 1);
  assert.equal(c, -1);

  assert.equal(removeParcelSlot(a, pool), true);
  assert.equal(removeParcelSlot(a, pool), false);
  const d = registerParcelSlot({ parcelType: PARCEL_TYPE_CHISHANG_RICE_25KG, brandId: 4 }, pool);
  assert.equal(d, 0);
});

test("3. zero-GC hot path reuses identical pre-allocated summary object reference", () => {
  const pool = createParcelFragilityPool(4);
  const s0 = registerParcelSlot(
    { parcelType: PARCEL_TYPE_TAIMALI_CUSTARD_APPLE, brandId: 0 },
    pool
  );
  const gLoads = new Float32Array([0.2, 0.1, 0.2]);
  const stackOrder = new Int32Array([s0]);

  const ref1 = stepParcelFragility(0.5, gLoads, 0.5, stackOrder, pool);
  const ref2 = stepParcelFragility(0.5, gLoads, 0.5, stackOrder, pool);

  assert.equal(ref1, ref2);
  assert.equal(ref1, pool.stepSummary);
  assert.equal(ref2.stepCount, 2);
});

test("4. EPE net sleeves attenuate multi-axis G-shock bruising on 太麻里大目釋迦", () => {
  const pool = createParcelFragilityPool(4);
  const sleeved = registerParcelSlot(
    {
      parcelType: PARCEL_TYPE_TAIMALI_CUSTARD_APPLE,
      brandId: 4,
      hasEpeNetSleeve: true,
      hasFivePlyFoilKraft: true,
    },
    pool
  );
  const bare = registerParcelSlot(
    {
      parcelType: PARCEL_TYPE_TAIMALI_CUSTARD_APPLE,
      brandId: 4,
      hasEpeNetSleeve: false,
      hasFivePlyFoilKraft: true,
    },
    pool
  );

  const gLoads = new Float32Array([1.2, 1.4, 2.0]);
  const stackOrder = new Int32Array([sleeved, bare]);

  stepParcelFragility(1.0, gLoads, 0.5, stackOrder, pool);

  assert.ok(pool.bruiseDamage01[bare] > 0.1, "bare fruit should bruise noticeably");
  assert.ok(
    pool.bruiseDamage01[sleeved] < pool.bruiseDamage01[bare] * 0.35,
    "EPE net sleeve should strongly attenuate bruising"
  );
  assert.ok(pool.integrity01[sleeved] > pool.integrity01[bare]);
});

test("5. multi-axis G-shock weights vertical bump G higher than longitudinal G", () => {
  const poolVert = createParcelFragilityPool(2);
  const poolLong = createParcelFragilityPool(2);
  const sV = registerParcelSlot(
    { parcelType: PARCEL_TYPE_TAIMALI_CUSTARD_APPLE, brandId: 0, hasEpeNetSleeve: false },
    poolVert
  );
  const sL = registerParcelSlot(
    { parcelType: PARCEL_TYPE_TAIMALI_CUSTARD_APPLE, brandId: 0, hasEpeNetSleeve: false },
    poolLong
  );

  const sumV = stepParcelFragility(1.0, new Float32Array([0, 0, 2.0]), 0.5, new Int32Array([sV]), poolVert);
  const sumL = stepParcelFragility(1.0, new Float32Array([2.0, 0, 0]), 0.5, new Int32Array([sL]), poolLong);

  assert.ok(sumV.compositeG > sumL.compositeG);
  assert.ok(poolVert.bruiseDamage01[sV] > poolLong.bruiseDamage01[sL]);
});

test("6. 5-ply foil/kraft liner dramatically slows humidity ingress and condensation", () => {
  const pool = createParcelFragilityPool(4);
  const foilBox = registerParcelSlot(
    {
      parcelType: PARCEL_TYPE_TAIMALI_CUSTARD_APPLE,
      brandId: 3,
      hasFivePlyFoilKraft: true,
    },
    pool
  );
  const plainBox = registerParcelSlot(
    {
      parcelType: PARCEL_TYPE_TAIMALI_CUSTARD_APPLE,
      brandId: 3,
      hasFivePlyFoilKraft: false,
    },
    pool
  );

  const gZero = new Float32Array([0, 0, 0]);
  const stackOrder = new Int32Array([foilBox, plainBox]);

  for (let i = 0; i < 15; i++) {
    stepParcelFragility(1.0, gZero, 0.96, stackOrder, pool);
  }

  assert.ok(pool.linerMoisture01[plainBox] > pool.linerMoisture01[foilBox] * 3.0);
  assert.ok(pool.condensationMl[plainBox] > pool.condensationMl[foilBox] * 3.0);
});

test("7. prolonged high humidity condensation causes moisture damage on unprotected fruit", () => {
  const pool = createParcelFragilityPool(2);
  const plainFruit = registerParcelSlot(
    {
      parcelType: PARCEL_TYPE_TAIMALI_CUSTARD_APPLE,
      brandId: 2,
      hasFivePlyFoilKraft: false,
    },
    pool
  );

  const gZero = new Float32Array([0, 0, 0]);
  const stackOrder = new Int32Array([plainFruit]);
  for (let i = 0; i < 20; i++) {
    stepParcelFragility(1.0, gZero, 0.98, stackOrder, pool);
  }

  assert.ok(pool.condensationMl[plainFruit] > 8.0);
  assert.ok(pool.moistureDamage01[plainFruit] > 0.05);
  assert.ok(pool.integrity01[plainFruit] < 0.95);
});

test("8. low humidity gradually dries liner moisture and condensation", () => {
  const pool = createParcelFragilityPool(2);
  const box = registerParcelSlot(
    { parcelType: PARCEL_TYPE_TAIMALI_CUSTARD_APPLE, brandId: 0, hasFivePlyFoilKraft: false },
    pool
  );
  const gZero = new Float32Array([0, 0, 0]);
  const stackOrder = new Int32Array([box]);

  for (let i = 0; i < 10; i++) {
    stepParcelFragility(1.0, gZero, 0.95, stackOrder, pool);
  }
  const wetLiner = pool.linerMoisture01[box];
  const wetCond = pool.condensationMl[box];

  for (let i = 0; i < 10; i++) {
    stepParcelFragility(1.0, gZero, 0.22, stackOrder, pool);
  }

  assert.ok(pool.linerMoisture01[box] < wetLiner);
  assert.ok(pool.condensationMl[box] < wetCond);
});

test("9. placing 池上米 25 kg atop 太麻里大目釋迦 triggers crush damage", () => {
  const pool = createParcelFragilityPool(4);
  const fruitSlot = registerParcelSlot(
    { parcelType: PARCEL_TYPE_TAIMALI_CUSTARD_APPLE, brandId: 4 },
    pool
  );
  const riceSlot = registerParcelSlot(
    { parcelType: PARCEL_TYPE_CHISHANG_RICE_25KG, brandId: 1, massKg: CHISHANG_RICE_MASS_KG },
    pool
  );

  const badStack = new Int32Array([fruitSlot, riceSlot]);
  const summary = stepParcelFragility(1.0, new Float32Array([0, 0, 0.2]), 0.55, badStack, pool);

  assert.equal(summary.riceAtopFruitCount, 1);
  assert.equal(pool.riceAtopFruitFlag[fruitSlot], 1);
  assert.ok(pool.stackLoadKgf[fruitSlot] >= 25);
  assert.ok(pool.crushDamage01[fruitSlot] > 0.25);
  assert.equal(pool.crushDamage01[riceSlot], 0);
});

test("10. placing 太麻里大目釋迦 atop 池上米 25 kg avoids crush damage", () => {
  const pool = createParcelFragilityPool(4);
  const riceSlot = registerParcelSlot(
    { parcelType: PARCEL_TYPE_CHISHANG_RICE_25KG, brandId: 1 },
    pool
  );
  const fruitSlot = registerParcelSlot(
    { parcelType: PARCEL_TYPE_TAIMALI_CUSTARD_APPLE, brandId: 4 },
    pool
  );

  const goodStack = new Int32Array([riceSlot, fruitSlot]);
  const summary = stepParcelFragility(1.0, new Float32Array([0, 0, 0.2]), 0.55, goodStack, pool);

  assert.equal(summary.riceAtopFruitCount, 0);
  assert.equal(summary.crushTriggeredCount, 0);
  assert.equal(pool.crushDamage01[fruitSlot], 0);
  assert.equal(pool.crushDamage01[riceSlot], 0);
  assert.equal(pool.integrity01[fruitSlot], 1);
});

test("11. stack load exceeding 638 kgf rule triggers structural crush damage", () => {
  const pool = createParcelFragilityPool(32);
  const stackOrder = new Int32Array(27);

  for (let i = 0; i < 27; i++) {
    stackOrder[i] = registerParcelSlot(
      { parcelType: PARCEL_TYPE_CHISHANG_RICE_25KG, brandId: 1, massKg: 25 },
      pool
    );
  }

  const summary = stepParcelFragility(1.0, new Float32Array([0, 0, 0]), 0.5, stackOrder, pool);

  assert.ok(summary.maxStackLoadKgf > STACK_CRUSH_LIMIT_KGF);
  assert.equal(summary.stackLimitExceededCount, 1);
  assert.ok(pool.crushDamage01[stackOrder[0]] > 0.2);
  assert.equal(pool.crushDamage01[stackOrder[26]], 0);
});

test("12. moisture-softened cartons lower effective stack crush limit", () => {
  const poolDry = createParcelFragilityPool(32);
  const poolWet = createParcelFragilityPool(32);
  const dryOrder = new Int32Array(25);
  const wetOrder = new Int32Array(25);

  for (let i = 0; i < 25; i++) {
    dryOrder[i] = registerParcelSlot(
      { parcelType: PARCEL_TYPE_CHISHANG_RICE_25KG, brandId: 1, hasFivePlyFoilKraft: false },
      poolDry
    );
    wetOrder[i] = registerParcelSlot(
      { parcelType: PARCEL_TYPE_CHISHANG_RICE_25KG, brandId: 1, hasFivePlyFoilKraft: false },
      poolWet
    );
  }

  const emptyOrder = new Int32Array(0);
  for (let t = 0; t < 12; t++) {
    stepParcelFragility(1.0, new Float32Array([0, 0, 0]), 0.98, emptyOrder, poolWet);
  }

  const drySum = stepParcelFragility(1.0, new Float32Array([0, 0, 0]), 0.45, dryOrder, poolDry);
  const wetSum = stepParcelFragility(1.0, new Float32Array([0, 0, 0]), 0.98, wetOrder, poolWet);

  assert.equal(drySum.stackLimitExceededCount, 0);
  assert.ok(wetSum.stackLimitExceededCount >= 1);
  assert.ok(poolWet.crushDamage01[wetOrder[0]] > poolDry.crushDamage01[dryOrder[0]]);
});

test("13. NT$40 COD fee ledger math computes principal, fees, and receivable accurately", () => {
  const pool = createParcelFragilityPool(8);
  registerParcelSlot(
    {
      parcelType: PARCEL_TYPE_TAIMALI_CUSTARD_APPLE,
      brandId: 0,
      isCod: true,
      codAmountTwd: 1200,
      baseFreightTwd: 160,
    },
    pool
  );
  registerParcelSlot(
    {
      parcelType: PARCEL_TYPE_CHISHANG_RICE_25KG,
      brandId: 1,
      isCod: true,
      codAmountTwd: 1850,
      baseFreightTwd: 220,
    },
    pool
  );
  registerParcelSlot(
    {
      parcelType: PARCEL_TYPE_GENERAL_DRY,
      brandId: 5,
      isCod: false,
      codAmountTwd: 999,
      baseFreightTwd: 90,
    },
    pool
  );

  const ledger = computeCodAndConsolidationLedger(pool);
  assert.equal(ledger, pool.ledgerSnapshot);
  assert.equal(ledger.totalParcels, 3);
  assert.equal(ledger.codParcelCount, 2);
  assert.equal(ledger.codPrincipalTwd, 3050);
  assert.equal(ledger.codFeeTotalTwd, 2 * COD_FEE_TWD);
  assert.equal(ledger.baseFreightTotalTwd, 470);
  assert.equal(ledger.netCarrierRevenueTwd, 80 + 470);
  assert.equal(ledger.grandTotalReceivableTwd, 3050 + 550);
});

test("14. consolidation group discount applies per additional parcel in group", () => {
  const pool = createParcelFragilityPool(8);
  registerParcelSlot({ parcelType: PARCEL_TYPE_GENERAL_DRY, brandId: 5, baseFreightTwd: 100, consolidationGroupId: 101 }, pool);
  registerParcelSlot({ parcelType: PARCEL_TYPE_GENERAL_DRY, brandId: 5, baseFreightTwd: 100, consolidationGroupId: 101 }, pool);
  registerParcelSlot({ parcelType: PARCEL_TYPE_GENERAL_DRY, brandId: 5, baseFreightTwd: 100, consolidationGroupId: 101 }, pool);
  registerParcelSlot({ parcelType: PARCEL_TYPE_GENERAL_DRY, brandId: 2, baseFreightTwd: 120, consolidationGroupId: 202 }, pool);
  registerParcelSlot({ parcelType: PARCEL_TYPE_GENERAL_DRY, brandId: 2, baseFreightTwd: 120, consolidationGroupId: 202 }, pool);
  registerParcelSlot({ parcelType: PARCEL_TYPE_GENERAL_DRY, brandId: 3, baseFreightTwd: 120, consolidationGroupId: 303 }, pool);

  const ledger = computeCodAndConsolidationLedger(pool);
  assert.equal(ledger.consolidationGroupCount, 2);
  assert.equal(ledger.consolidationDiscountTwd, 3 * CONSOLIDATION_DISCOUNT_PER_EXTRA_TWD);
  assert.equal(ledger.baseFreightTotalTwd, 660);
  assert.equal(ledger.netCarrierRevenueTwd, 660 - 45);
});

test("15. damaged parcel deduction reduces net carrier revenue and receivable totals", () => {
  const pool = createParcelFragilityPool(4);
  const fruit = registerParcelSlot(
    {
      parcelType: PARCEL_TYPE_TAIMALI_CUSTARD_APPLE,
      brandId: 4,
      isCod: true,
      codAmountTwd: 1500,
      baseFreightTwd: 180,
    },
    pool
  );
  const rice = registerParcelSlot(
    {
      parcelType: PARCEL_TYPE_CHISHANG_RICE_25KG,
      brandId: 1,
      isCod: false,
      baseFreightTwd: 220,
    },
    pool
  );

  const badStack = new Int32Array([fruit, rice]);
  stepParcelFragility(2.0, new Float32Array([0, 0, 0.5]), 0.6, badStack, pool);

  assert.equal(pool.damagedFlag[fruit], 1);
  const ledger = computeCodAndConsolidationLedger(pool);
  assert.equal(ledger.damagedParcelCount, 1);
  assert.equal(ledger.damageDeductionTwd, 350);
  assert.equal(ledger.netCarrierRevenueTwd, 40 + 400 - 350);
  assert.equal(ledger.grandTotalReceivableTwd, 1500 + 90);
});

test("16. NaN/Infinity guards and Traditional Chinese status with parody brands", () => {
  const pool = createParcelFragilityPool(4);
  const s0 = registerParcelSlot(
    { parcelType: PARCEL_TYPE_TAIMALI_CUSTARD_APPLE, brandId: 0 },
    pool
  );
  const s1 = registerParcelSlot(
    { parcelType: PARCEL_TYPE_CHISHANG_RICE_25KG, brandId: 5 },
    pool
  );

  const badG = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
  const badOrder = [-5, s1, s1, 999, s0, Number.NaN];
  const summary = stepParcelFragility(Number.NaN, badG, Number.POSITIVE_INFINITY, badOrder, pool);

  assert.equal(Number.isFinite(summary.compositeG), true);
  assert.equal(Number.isFinite(summary.minIntegrity01), true);
  assert.equal(summary.humidity01, 0);
  assert.equal(pool.integrity01[s0], 1);

  assert.equal(PARODY_CARRIER_BRANDS.length, 6);
  assert.equal(getCarrierBrandNameZhTw(0), "東榮速配");
  assert.equal(getCarrierBrandNameZhTw(5), "好鄰居智取店");

  const statusOk = formatParcelStatusZhTw(s0, pool);
  assert.ok(statusOk.includes("東榮速配"));
  assert.ok(statusOk.includes("太麻里大目釋迦"));
  assert.ok(statusOk.includes("狀態良好"));
});
