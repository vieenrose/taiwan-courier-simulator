import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  HEAVY_COE_RIG_COUNT,
  M15_PARODY_BRANDS,
  isValidLockerSlotId,
} from '../../src/courier/m15/m15LivingWorldContracts';
import {
  generateEastTaiwanShiftManifest,
  validateManifestParodyCompliance,
} from '../../src/courier/m15/m15CourierManifestGenerator';
import {
  type StopCompletionRecord,
  createCargoFragilityTracker,
  getParcelIntegrityPct,
  markStopParcelsDeliveredInTracker,
  recordScooterSafetyViolation,
  resolveReputationTier,
  settleCourierShiftPayout,
  stepCargoFragilityPhysics,
} from '../../src/courier/m15/m15CargoFragilityAndPayout';

// Escaped forbidden real-world corporate tokens so test source itself contains zero real trademarks
const FORBIDDEN_TRADEMARK_TOKENS: readonly string[] = Object.freeze([
  '\u9ed1\u8c93',
  '\u5b85\u6025\u4fbf',
  '\u7d71\u4e00',
  '\u0037-\u0045\u004c\u0045\u0056\u0045\u004e',
  '\u5168\u5bb6',
  '\u8766\u76ae',
  '\u5609\u91cc\u5927\u69ae',
  '\u65b0\u7af9\u7269\u6d41',
  '\u5b85\u914d\u901a',
  '\u9806\u8c50',
  '\u4e2d\u83ef\u90f5\u653f',
  '\u0049\u0073\u0075\u007a\u0075',
  '\u0048\u0069\u006e\u006f',
  '\u004d\u0069\u0074\u0073\u0075\u0062\u0069\u0073\u0068\u0069',
  '\u0054\u006f\u0079\u006f\u0074\u0061',
  '\u0046\u0075\u0073\u006f',
]);

describe('M15 CourierManifestGenerator & CargoFragilityAndPayout — East-Taiwan B2C Economy', () => {
  it('generates byte-for-byte deterministic manifests for identical seeds and varies across seeds', () => {
    const a = generateEastTaiwanShiftManifest(20261226);
    const b = generateEastTaiwanShiftManifest(20261226);
    const c = generateEastTaiwanShiftManifest(99887766);
    assert.deepEqual(a, b);
    assert.notEqual(a.shiftId, c.shiftId);
  });

  it('bounds generated shifts strictly within 4..7 stops starting at DEPOT_LOADOUT', () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const manifest = generateEastTaiwanShiftManifest(seed * 7919);
      assert.ok(manifest.totalStops >= 4 && manifest.totalStops <= 7);
      assert.equal(manifest.stops.length, manifest.totalStops);
      assert.equal(manifest.stops[0].archetype, 'DEPOT_LOADOUT');
    }
  });

  it('covers all 5 stop archetypes in monotonic Tai-9 corridor distance order on a 5-stop shift', () => {
    const manifest = generateEastTaiwanShiftManifest({
      seed: 1515,
      stopCount: 5,
      includeAllArchetypes: true,
    });
    assert.equal(manifest.totalStops, 5);
    const archetypes = new Set(manifest.stops.map((s) => s.archetype));
    assert.equal(archetypes.has('DEPOT_LOADOUT'), true);
    assert.equal(archetypes.has('TOUTIAN_DOORSTEP'), true);
    assert.equal(archetypes.has('SMART_LOCKER_BARCODE'), true);
    assert.equal(archetypes.has('POSTAL_COUNTER_BULK'), true);
    assert.equal(archetypes.has('HARBOR_FROSTLINK_COD'), true);

    for (let i = 1; i < manifest.stops.length; i += 1) {
      assert.ok(manifest.stops[i].routeKmFromOrigin >= manifest.stops[i - 1].routeKmFromOrigin);
    }
  });

  it('passes 100% fictional Taiwan parody brand audit with zero forbidden real trademarks across 30 seeds', () => {
    const allowedSet = new Set<string>(M15_PARODY_BRANDS);
    assert.equal(HEAVY_COE_RIG_COUNT, 0);

    for (let seed = 100; seed < 130; seed += 1) {
      const manifest = generateEastTaiwanShiftManifest(seed);
      const audit = validateManifestParodyCompliance(manifest);
      assert.equal(audit.valid, true);
      assert.equal(audit.heavyCoeRigCount, 0);

      for (const stop of manifest.stops) {
        assert.equal(allowedSet.has(stop.brand), true);
        for (const parcel of stop.parcels) {
          assert.equal(allowedSet.has(parcel.brand), true);
          const combinedText = `${stop.locationNameZh} ${parcel.skuTitleZh} ${parcel.consigneeZh} ${parcel.brand}`;
          for (const banned of FORBIDDEN_TRADEMARK_TOKENS) {
            assert.equal(
              combinedText.toLowerCase().includes(banned.toLowerCase()),
              false,
              `Unexpected forbidden token in: ${combinedText}`,
            );
          }
        }
      }
    }
  });

  it('assigns T2B_REEFER, targetMaxTempC <= -16.0°C, and integer COD NT$ on HARBOR_FROSTLINK_COD stops', () => {
    const manifest = generateEastTaiwanShiftManifest({ seed: 3030, stopCount: 6 });
    assert.equal(manifest.truckVariant, 'T2B_REEFER');
    const harborStop = manifest.stops.find((s) => s.archetype === 'HARBOR_FROSTLINK_COD');
    assert.ok(harborStop !== undefined);
    for (const p of harborStop.parcels) {
      assert.equal(p.requiresColdChain, true);
      assert.ok(p.targetMaxTempC !== null && p.targetMaxTempC <= -16.0);
      assert.equal(Number.isInteger(p.codAmountNt), true);
      assert.ok(p.codAmountNt > 0);
    }
    assert.ok(manifest.expectedTotalCodNt >= harborStop.parcels[0].codAmountNt);
  });

  it('validates smart-locker compartment IDs strictly within A01..D12', () => {
    assert.equal(isValidLockerSlotId('A01'), true);
    assert.equal(isValidLockerSlotId('B12'), true);
    assert.equal(isValidLockerSlotId('D09'), true);
    assert.equal(isValidLockerSlotId('A00'), false);
    assert.equal(isValidLockerSlotId('C13'), false);
    assert.equal(isValidLockerSlotId('E04'), false);
    assert.equal(isValidLockerSlotId('A1'), false);

    const manifest = generateEastTaiwanShiftManifest({ seed: 4040, stopCount: 7 });
    const seenSlots = new Set<string>();
    for (const stop of manifest.stops) {
      if (stop.archetype === 'SMART_LOCKER_BARCODE') {
        for (const p of stop.parcels) {
          assert.ok(p.lockerSlotId !== null && isValidLockerSlotId(p.lockerSlotId));
          assert.equal(seenSlots.has(p.lockerSlotId), false);
          seenSlots.add(p.lockerSlotId);
        }
      }
    }
  });

  it('requires curbside hazard flashers on qilou TOUTIAN_DOORSTEP stops and not at depot bay', () => {
    const manifest = generateEastTaiwanShiftManifest({ seed: 5050, stopCount: 5 });
    assert.equal(manifest.stops[0].curbsideQilouHazardRequired, false);
    const toutian = manifest.stops.find((s) => s.archetype === 'TOUTIAN_DOORSTEP');
    assert.ok(toutian !== undefined);
    assert.equal(toutian.curbsideQilouHazardRequired, true);
  });

  it('preserves 100% parcel integrity during smooth compliant driving and -18.0°C reefer cooling', () => {
    const manifest = generateEastTaiwanShiftManifest({ seed: 6060, stopCount: 5 });
    const tracker = createCargoFragilityTracker(manifest);

    for (let t = 0; t < 300; t += 1) {
      stepCargoFragilityPhysics(tracker, {
        dtSec: 1.0 / 60.0,
        verticalPeakG: 1.32,
        lateralAccelG: 0.31,
        brakingJerkMps3: 9.5,
        reeferTempC: -18.0,
      });
    }

    for (let i = 0; i < tracker.totalParcels; i += 1) {
      assert.equal(getParcelIntegrityPct(tracker, i), 100.0);
    }
  });

  it('degrades parcel integrity on >1.65G vertical jounce with 3x fragility amplification for [易碎] items', () => {
    const manifest = generateEastTaiwanShiftManifest({ seed: 7070, stopCount: 6 });
    const tracker = createCargoFragilityTracker(manifest);

    const fragileIdx = tracker.parcelSpecs.findIndex((p) => p.fragile && !p.requiresColdChain);
    const sturdyIdx = tracker.parcelSpecs.findIndex((p) => !p.fragile && !p.requiresColdChain);
    assert.ok(fragileIdx >= 0 && sturdyIdx >= 0);

    stepCargoFragilityPhysics(tracker, {
      dtSec: 0.05,
      verticalPeakG: 2.25,
      lateralAccelG: 0.1,
      brakingJerkMps3: 2.0,
      reeferTempC: -18.0,
    });

    const fragileLoss = 100.0 - getParcelIntegrityPct(tracker, fragileIdx);
    const sturdyLoss = 100.0 - getParcelIntegrityPct(tracker, sturdyIdx);
    assert.ok(sturdyLoss > 1.0);
    assert.ok(Math.abs(fragileLoss / sturdyLoss - 3.0) < 0.05);
  });

  it('degrades parcel integrity under >0.48G harsh cornering and >18 m/s^3 panic braking jerk', () => {
    const manifest = generateEastTaiwanShiftManifest({ seed: 7171, stopCount: 5 });
    const tracker = createCargoFragilityTracker(manifest);

    for (let i = 0; i < 30; i += 1) {
      stepCargoFragilityPhysics(tracker, {
        dtSec: 0.1,
        verticalPeakG: 1.0,
        lateralAccelG: 0.78,
        brakingJerkMps3: 30.0,
        reeferTempC: -18.0,
      });
    }

    for (let p = 0; p < tracker.totalParcels; p += 1) {
      assert.ok(tracker.lateralDamagePct[p] > 0.0);
      assert.ok(tracker.jerkDamagePct[p] > 0.0);
      assert.ok(getParcelIntegrityPct(tracker, p) < 92.0);
    }
  });

  it('applies thermal excursion damage exclusively to cold-chain parcels when reefer rises above -16.0°C', () => {
    const manifest = generateEastTaiwanShiftManifest({ seed: 8080, stopCount: 6 });
    const tracker = createCargoFragilityTracker(manifest);

    for (let i = 0; i < 40; i += 1) {
      stepCargoFragilityPhysics(tracker, {
        dtSec: 0.25,
        verticalPeakG: 1.0,
        lateralAccelG: 0.0,
        brakingJerkMps3: 0.0,
        reeferTempC: -6.0, // +10°C above -16°C ceiling
      });
    }

    for (let p = 0; p < tracker.totalParcels; p += 1) {
      if (tracker.parcelSpecs[p].requiresColdChain) {
        assert.ok(tracker.thermalDamagePct[p] > 10.0);
        assert.ok(getParcelIntegrityPct(tracker, p) < 90.0);
      } else {
        assert.equal(tracker.thermalDamagePct[p], 0.0);
        assert.equal(getParcelIntegrityPct(tracker, p), 100.0);
      }
    }
  });

  it('freezes delivered parcel integrity against later road shocks once offloaded at its stop', () => {
    const manifest = generateEastTaiwanShiftManifest({ seed: 8181, stopCount: 5 });
    const tracker = createCargoFragilityTracker(manifest);
    markStopParcelsDeliveredInTracker(tracker, 1);

    stepCargoFragilityPhysics(tracker, {
      dtSec: 0.1,
      verticalPeakG: 3.1,
      lateralAccelG: 0.9,
      brakingJerkMps3: 35.0,
      reeferTempC: 0.0,
    });

    for (let i = 0; i < tracker.totalParcels; i += 1) {
      if (tracker.parcelSpecs[i].stopIndex === 1) {
        assert.equal(getParcelIntegrityPct(tracker, i), 100.0);
      } else {
        assert.ok(getParcelIntegrityPct(tracker, i) < 100.0);
      }
    }
  });

  it('settles a punctual damage-free shift with full bonuses, courtesy reward, and zero deductions', () => {
    const manifest = generateEastTaiwanShiftManifest({ seed: 9090, stopCount: 5 });
    const tracker = createCargoFragilityTracker(manifest);
    const completions: StopCompletionRecord[] = manifest.stops.map((stop) => ({
      stopIndex: stop.stopIndex,
      completed: true,
      arrivalSec: stop.deadlineSec - 45,
      codCollectedNt: stop.parcels.reduce((acc, p) => acc + p.codAmountNt, 0),
    }));

    const settlement = settleCourierShiftPayout({
      manifest,
      tracker,
      stopCompletions: completions,
      remittedCodNt: manifest.expectedTotalCodNt,
      currentReputationXp: 420,
    });

    assert.ok(settlement.baseTariffNt > 1500);
    assert.ok(settlement.onTimeBonusNt >= 820);
    assert.ok(settlement.intactColdChainBonusNt > 0);
    assert.equal(settlement.scooterCourtesyBonusNt, 600);
    assert.equal(settlement.cargoDamageDeductionNt, 0);
    assert.equal(settlement.safetyViolationPenaltyNt, 0);
    assert.equal(
      settlement.totalNetPayoutNt,
      settlement.baseTariffNt +
        settlement.onTimeBonusNt +
        settlement.intactColdChainBonusNt +
        settlement.scooterCourtesyBonusNt,
    );
  });

  it('deducts 待轉區 encroachment and <0.8m scooter near-miss violations from shift payout', () => {
    const manifest = generateEastTaiwanShiftManifest({ seed: 9191, stopCount: 5 });
    const cleanTracker = createCargoFragilityTracker(manifest);
    const riskyTracker = createCargoFragilityTracker(manifest);

    recordScooterSafetyViolation(riskyTracker, 'DAIZHUAN_ENCROACHMENT');
    recordScooterSafetyViolation(riskyTracker, 'SCOOTER_NEAR_MISS', 0.55);
    recordScooterSafetyViolation(riskyTracker, 'SCOOTER_NEAR_MISS', 0.42);
    // Clearance >= 0.8m is safe and must not increment near-miss count
    recordScooterSafetyViolation(riskyTracker, 'SCOOTER_NEAR_MISS', 1.25);
    assert.equal(riskyTracker.daizhuanEncroachmentCount, 1);
    assert.equal(riskyTracker.scooterNearMissCount, 2);

    const completions: StopCompletionRecord[] = manifest.stops.map((stop) => ({
      stopIndex: stop.stopIndex,
      completed: true,
      arrivalSec: stop.deadlineSec - 20,
      codCollectedNt: stop.parcels.reduce((acc, p) => acc + p.codAmountNt, 0),
    }));

    const cleanPay = settleCourierShiftPayout({
      manifest,
      tracker: cleanTracker,
      stopCompletions: completions,
      remittedCodNt: manifest.expectedTotalCodNt,
      currentReputationXp: 100,
    });
    const riskyPay = settleCourierShiftPayout({
      manifest,
      tracker: riskyTracker,
      stopCompletions: completions,
      remittedCodNt: manifest.expectedTotalCodNt,
      currentReputationXp: 100,
    });

    assert.equal(riskyPay.scooterCourtesyBonusNt, 0);
    assert.ok(riskyPay.safetyViolationPenaltyNt > 0);
    assert.ok(riskyPay.totalNetPayoutNt < cleanPay.totalNetPayoutNt - 650);
  });

  it('reconciles exact integer COD 代收貨款 and flags discrepancy when under-remitted', () => {
    const manifest = generateEastTaiwanShiftManifest({ seed: 9292, stopCount: 5 });
    const tracker = createCargoFragilityTracker(manifest);
    const completions: StopCompletionRecord[] = manifest.stops.map((stop) => ({
      stopIndex: stop.stopIndex,
      completed: true,
      arrivalSec: stop.deadlineSec - 10,
      codCollectedNt: stop.parcels.reduce((acc, p) => acc + p.codAmountNt, 0),
    }));

    const exact = settleCourierShiftPayout({
      manifest,
      tracker,
      stopCompletions: completions,
      remittedCodNt: manifest.expectedTotalCodNt,
      currentReputationXp: 0,
    });
    assert.equal(exact.codDiscrepancy, 0);
    assert.equal(exact.codZeroDiscrepancy, true);

    const short = settleCourierShiftPayout({
      manifest,
      tracker,
      stopCompletions: completions,
      remittedCodNt: manifest.expectedTotalCodNt - 400,
      currentReputationXp: 0,
    });
    assert.equal(short.codDiscrepancy, -400);
    assert.equal(short.codZeroDiscrepancy, false);
    assert.equal(short.totalNetPayoutNt, exact.totalNetPayoutNt - 400);
  });

  it('resolves all 4 East-Taiwan courier reputation tiers and detects tier promotion', () => {
    assert.equal(resolveReputationTier(0), '見習司機');
    assert.equal(resolveReputationTier(499), '見習司機');
    assert.equal(resolveReputationTier(500), '花東正職');
    assert.equal(resolveReputationTier(1500), '南迴王牌');
    assert.equal(resolveReputationTier(3200), '東台灣金牌宅配員');

    const manifest = generateEastTaiwanShiftManifest({ seed: 9393, stopCount: 5 });
    const tracker = createCargoFragilityTracker(manifest);
    const completions: StopCompletionRecord[] = manifest.stops.map((stop) => ({
      stopIndex: stop.stopIndex,
      completed: true,
      arrivalSec: stop.deadlineSec - 30,
      codCollectedNt: stop.parcels.reduce((acc, p) => acc + p.codAmountNt, 0),
    }));

    const promoted = settleCourierShiftPayout({
      manifest,
      tracker,
      stopCompletions: completions,
      remittedCodNt: manifest.expectedTotalCodNt,
      currentReputationXp: 350,
    });
    assert.equal(promoted.previousTier, '見習司機');
    assert.equal(promoted.newTier, '花東正職');
    assert.equal(promoted.promoted, true);
  });

  it('formats authentic diegetic 繁體中文 cab MFD settlement summary badges', () => {
    const manifest = generateEastTaiwanShiftManifest({ seed: 9494, stopCount: 5 });
    const tracker = createCargoFragilityTracker(manifest);
    const completions: StopCompletionRecord[] = manifest.stops.map((stop) => ({
      stopIndex: stop.stopIndex,
      completed: true,
      arrivalSec: stop.deadlineSec - 30,
      codCollectedNt: stop.parcels.reduce((acc, p) => acc + p.codAmountNt, 0),
    }));

    const settled = settleCourierShiftPayout({
      manifest,
      tracker,
      stopCompletions: completions,
      remittedCodNt: manifest.expectedTotalCodNt,
      currentReputationXp: 3300,
    });
    assert.ok(settled.diegeticSummaryZh.includes('準時送達'));
    assert.ok(settled.diegeticSummaryZh.includes('冷鏈完好'));
    assert.ok(settled.diegeticSummaryZh.includes('COD 結算零誤差'));
    assert.ok(settled.diegeticSummaryZh.includes('東台灣金牌宅配員'));
  });
});
