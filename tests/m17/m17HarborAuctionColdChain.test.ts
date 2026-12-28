// FILE: tests/m17/m17HarborAuctionColdChain.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  AUCTION_PHASE,
  COOLING_MODE,
  FISH_SPECIES,
  FISH_SPECIES_TABLE,
  HARBOR_AUCTION_WINDOW,
  LOT_STATUS,
  MANIFEST_ERR,
  PARODY_COLD_CHAIN_CARRIERS,
  createHarborAuctionState,
  resolveAuctionPhase,
  seedHarborAuctionLots,
  setLotCoolingMode,
  setLotPaymentTerms,
  stepAuctionWindow,
  validateManifestBatch,
  validatePrepaidManifest,
} from "../../src/courier/m17/m17HarborAuctionColdChain.ts";

test("1. exported const tables define 成功新港漁市場 15:00–16:30 window, 3 species, and parody brands only", () => {
  assert.equal(HARBOR_AUCTION_WINDOW.marketNameZh, "成功新港漁市場");
  assert.equal(HARBOR_AUCTION_WINDOW.auctionStartSec, 15 * 3600);
  assert.equal(HARBOR_AUCTION_WINDOW.auctionEndSec, 16 * 3600 + 30 * 60);
  assert.equal(FISH_SPECIES_TABLE.length, 3);
  assert.equal(FISH_SPECIES_TABLE[FISH_SPECIES.SAILFISH].nameZh, "白肉旗魚");
  assert.equal(FISH_SPECIES_TABLE[FISH_SPECIES.MAHI_MAHI].nameZh, "鬼頭刀");
  assert.equal(FISH_SPECIES_TABLE[FISH_SPECIES.YELLOWFIN_TUNA].nameZh, "黃鰭鮪");
  assert.deepEqual(PARODY_COLD_CHAIN_CARRIERS, [
    "東榮速配",
    "東榮貨運",
    "山貓宅急送",
    "太平洋快送",
    "花東急便",
    "好鄰居智取店",
  ]);
});

test("2. deterministic seeding produces identical lots for identical seed and diverges for different seeds", () => {
  const s1 = createHarborAuctionState(20261701);
  const s2 = createHarborAuctionState(20261701);
  const s3 = createHarborAuctionState(99991702);

  assert.deepEqual(Array.from(s1.lotSpecies), Array.from(s2.lotSpecies));
  assert.deepEqual(Array.from(s1.lotFishMassKg), Array.from(s2.lotFishMassKg));
  assert.deepEqual(Array.from(s1.lotBidPriceNtd), Array.from(s2.lotBidPriceNtd));
  assert.deepEqual(Array.from(s1.lotCarrierIndex), Array.from(s2.lotCarrierIndex));

  let diffCount = 0;
  for (let i = 0; i < s1.lotCount; i++) {
    if (s1.lotBidPriceNtd[i] !== s3.lotBidPriceNtd[i]) {
      diffCount++;
    }
  }
  assert.ok(diffCount > 0);
});

test("3. auction phase resolves accurately across CLOSED, STAGING, LIVE_AUCTION, POST_DISPATCH", () => {
  assert.equal(resolveAuctionPhase(14 * 3600), AUCTION_PHASE.CLOSED);
  assert.equal(resolveAuctionPhase(14 * 3600 + 45 * 60), AUCTION_PHASE.STAGING);
  assert.equal(resolveAuctionPhase(15 * 3600), AUCTION_PHASE.LIVE_AUCTION);
  assert.equal(resolveAuctionPhase(16 * 3600 + 29 * 60), AUCTION_PHASE.LIVE_AUCTION);
  assert.equal(resolveAuctionPhase(16 * 3600 + 30 * 60), AUCTION_PHASE.POST_DISPATCH);
  assert.equal(resolveAuctionPhase(16 * 3600 + 45 * 60), AUCTION_PHASE.CLOSED);
});

test("4. live auction window progresses monotonically from 15:00 to 16:30 and transitions lots to WON_STAGED", () => {
  const state = createHarborAuctionState(1701);
  const rStart = stepAuctionWindow(1, 15 * 3600, 28, state);
  assert.equal(rStart.phase, AUCTION_PHASE.LIVE_AUCTION);
  assert.equal(rStart.windowProgress01, 0);

  const rMid = stepAuctionWindow(1, 15 * 3600 + 45 * 60, 28, state);
  assert.ok(Math.abs(rMid.windowProgress01 - 0.5) < 1e-6);

  const rEnd = stepAuctionWindow(1, 16 * 3600 + 30 * 60, 28, state);
  assert.equal(rEnd.phase, AUCTION_PHASE.POST_DISPATCH);
  assert.equal(rEnd.windowProgress01, 1);

  for (let i = 0; i < state.lotCount; i++) {
    assert.equal(state.lotStatus[i], LOT_STATUS.WON_STAGED);
  }
});

test("5. ice-slurry holds core temp near 0.5°C while ice lasts, then warms once ice depletes", () => {
  const state = createHarborAuctionState(1702);
  seedHarborAuctionLots(1702, state, 1);
  setLotCoolingMode(0, COOLING_MODE.ICE_SLURRY, state);
  state.lotCoreTempC[0] = 1.0;
  state.lotIceMassKg[0] = 5.0;

  stepAuctionWindow(5, 15 * 3600 + 60, 32, state);
  assert.ok(state.lotCoreTempC[0] < 1.0);
  assert.ok(state.lotIceMassKg[0] < 5.0);

  state.lotIceMassKg[0] = 0;
  for (let i = 0; i < 60; i++) {
    stepAuctionWindow(10, 15 * 3600 + 120 + i * 10, 34, state);
  }
  assert.ok(state.lotCoreTempC[0] > 15.0);
});

test("6. -18°C reefer actively pulls warm fish core temp toward -18°C and keeps freshness intact", () => {
  const state = createHarborAuctionState(1703);
  seedHarborAuctionLots(1703, state, 1);
  setLotCoolingMode(0, COOLING_MODE.REEFER_MINUS_18, state);
  state.lotCoreTempC[0] = 2.0;
  state.lotFreshness01[0] = 1.0;

  for (let i = 0; i < 80; i++) {
    stepAuctionWindow(10, 15 * 3600 + i * 10, 35, state);
  }
  assert.ok(state.lotCoreTempC[0] < -15.0);
  assert.ok(state.lotFreshness01[0] > 0.95);
  assert.notEqual(state.lotStatus[0], LOT_STATUS.SPOILED);
});

test("7. ambient quay exposure triggers rapid thermal decay and transitions lot to SPOILED", () => {
  const state = createHarborAuctionState(1704);
  seedHarborAuctionLots(1704, state, 1);
  setLotCoolingMode(0, COOLING_MODE.AMBIENT_QUAY, state);
  state.lotCoreTempC[0] = 4.0;
  state.lotIceMassKg[0] = 0;

  for (let i = 0; i < 60; i++) {
    stepAuctionWindow(10, 15 * 3600 + i * 10, 36, state);
  }
  assert.equal(state.lotStatus[0], LOT_STATUS.SPOILED);
  assert.equal(state.stepOut.spoiledLotCount, 1);
});

test("8. meltwater mass shift transfers melted ice into retained meltwater and shifts lateral CoG", () => {
  const state = createHarborAuctionState(1705);
  seedHarborAuctionLots(1705, state, 1);
  setLotCoolingMode(0, COOLING_MODE.ICE_SLURRY, state);
  state.lotFishMassKg[0] = 30.0;
  state.lotIceMassKg[0] = 12.0;
  state.lotMeltwaterKg[0] = 0;

  for (let i = 0; i < 120; i++) {
    stepAuctionWindow(10, 15 * 3600 + i * 10, 35, state);
  }

  assert.ok(state.lotIceMassKg[0] < 12.0);
  assert.ok(state.lotMeltwaterKg[0] > 0.5);
  assert.ok(state.lotSloshOffsetM[0] > 0);
  assert.ok(state.stepOut.cgShiftLateralM > 0);
  const expectedTotal = state.lotFishMassKg[0] + state.lotIceMassKg[0] + state.lotMeltwaterKg[0];
  assert.ok(Math.abs(state.stepOut.totalCargoMassKg - expectedTotal) < 1e-4);
});

test("9. -18°C reefer refreezes residual meltwater back to ice and eliminates CoG slosh shift", () => {
  const state = createHarborAuctionState(1706);
  seedHarborAuctionLots(1706, state, 1);
  setLotCoolingMode(0, COOLING_MODE.REEFER_MINUS_18, state);
  state.lotCoreTempC[0] = -10.0;
  state.lotIceMassKg[0] = 6.0;
  state.lotMeltwaterKg[0] = 2.0;

  for (let i = 0; i < 40; i++) {
    stepAuctionWindow(10, 15 * 3600 + i * 10, 32, state);
  }
  assert.equal(state.lotMeltwaterKg[0], 0);
  assert.ok(state.lotIceMassKg[0] > 7.9);
  assert.equal(state.stepOut.cgShiftLateralM, 0);
});

test("10. prepaid no-COD manifest validation approves valid prepaid, fresh, in-temp lot", () => {
  const state = createHarborAuctionState(1707);
  seedHarborAuctionLots(1707, state, 2);
  setLotCoolingMode(0, COOLING_MODE.ICE_SLURRY, state);
  state.lotCoreTempC[0] = 1.2;
  state.lotFreshness01[0] = 0.95;
  setLotPaymentTerms(0, true, 0, state);

  const res = validatePrepaidManifest(0, state);
  assert.equal(res.valid, true);
  assert.equal(res.errorMask, MANIFEST_ERR.NONE);
  assert.ok(res.messageZh.includes("預付"));
  assert.ok(PARODY_COLD_CHAIN_CARRIERS.includes(res.carrierNameZh));
});

test("11. prepaid no-COD manifest validation rejects COD lot with MANIFEST_ERR.COD_FORBIDDEN", () => {
  const state = createHarborAuctionState(1708);
  seedHarborAuctionLots(1708, state, 2);
  setLotPaymentTerms(0, true, 6500, state);

  const res = validatePrepaidManifest(0, state);
  assert.equal(res.valid, false);
  assert.ok((res.errorMask & MANIFEST_ERR.COD_FORBIDDEN) !== 0);
  assert.ok(res.messageZh.includes("COD"));
  assert.equal(state.lotStatus[0], LOT_STATUS.REJECTED_COD);
});

test("12. prepaid no-COD manifest validation rejects unpaid lot with MANIFEST_ERR.UNPAID", () => {
  const state = createHarborAuctionState(1709);
  seedHarborAuctionLots(1709, state, 1);
  setLotPaymentTerms(0, false, 0, state);

  const res = validatePrepaidManifest(0, state);
  assert.equal(res.valid, false);
  assert.ok((res.errorMask & MANIFEST_ERR.UNPAID) !== 0);
  assert.ok(res.messageZh.includes("預付"));
});

test("13. manifest validation rejects spoiled and over-temperature lots with distinct bitmask flags", () => {
  const state = createHarborAuctionState(1710);
  seedHarborAuctionLots(1710, state, 2);
  setLotCoolingMode(0, COOLING_MODE.REEFER_MINUS_18, state);
  state.lotCoreTempC[0] = -4.0;
  state.lotFreshness01[0] = 0.9;

  const overTempRes = validatePrepaidManifest(0, state);
  assert.equal(overTempRes.valid, false);
  assert.ok((overTempRes.errorMask & MANIFEST_ERR.OVER_TEMP) !== 0);

  state.lotStatus[1] = LOT_STATUS.SPOILED;
  state.lotFreshness01[1] = 0.1;
  const spoiledRes = validatePrepaidManifest(1, state);
  assert.equal(spoiledRes.valid, false);
  assert.ok((spoiledRes.errorMask & MANIFEST_ERR.SPOILED) !== 0);
});

test("14. validateManifestBatch tallies approved and rejected counts without allocating new result objects", () => {
  const state = createHarborAuctionState(1711);
  seedHarborAuctionLots(1711, state, 4);
  for (let i = 0; i < 4; i++) {
    setLotCoolingMode(i, COOLING_MODE.ICE_SLURRY, state);
    state.lotCoreTempC[i] = 1.0;
    state.lotFreshness01[i] = 0.95;
    setLotPaymentTerms(i, true, 0, state);
  }
  setLotPaymentTerms(1, true, 2400, state);
  state.lotStatus[2] = LOT_STATUS.SPOILED;
  state.lotCoreTempC[3] = 8.0;

  const b1 = validateManifestBatch(state);
  const b2 = validateManifestBatch(state);
  assert.equal(b1, b2);
  assert.equal(b1.totalChecked, 4);
  assert.equal(b1.approvedCount, 1);
  assert.equal(b1.rejectedCount, 3);
  assert.equal(b1.codRejectedCount, 1);
  assert.equal(b1.spoiledRejectedCount, 1);
  assert.equal(b1.overTempRejectedCount, 1);
});

test("15. NaN, Infinity, and negative inputs are safely clamped without corrupting typed-array state", () => {
  const state = createHarborAuctionState(1712);
  const res = stepAuctionWindow(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, state);
  assert.ok(Number.isFinite(res.windowProgress01));
  assert.ok(Number.isFinite(res.meanCoreTempC));
  assert.ok(Number.isFinite(res.totalCargoMassKg));
  assert.ok(Number.isFinite(res.cgShiftLateralM));
  assert.equal(res.ambientClampedC, 26.0);

  const resNeg = stepAuctionWindow(-5, -100, 999, state);
  assert.equal(resNeg.ambientClampedC, HARBOR_AUCTION_WINDOW.maxAmbientC);
  assert.ok(Number.isFinite(state.lotCoreTempC[0]));
});

test("16. zero-GC hot path reuses stepOut reference and supports 3-argument stepAuctionWindow(dt, clockSec, ambientC)", () => {
  const r1 = stepAuctionWindow(0.5, 15 * 3600 + 300, 29.5);
  const r2 = stepAuctionWindow(0.5, 15 * 3600 + 300.5, 29.5);
  assert.equal(r1, r2);
  assert.equal(r2.phase, AUCTION_PHASE.LIVE_AUCTION);
  assert.ok(r2.activeLotCount > 0);
});
