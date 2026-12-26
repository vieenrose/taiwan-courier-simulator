import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { MAX_ON_FOOT_TETHER_RADIUS_M } from '../../src/courier/m15/m15LivingWorldContracts';
import { generateEastTaiwanShiftManifest } from '../../src/courier/m15/m15CourierManifestGenerator';
import {
  createCargoFragilityTracker,
  settleCourierShiftPayout,
} from '../../src/courier/m15/m15CargoFragilityAndPayout';
import {
  type TruckInterlockSnapshot,
  advanceDirectorAfterRemount,
  attemptCabDismount,
  auditParcelCustodyConservation,
  beginOnFootCarry,
  createOnFootDeliveryDirector,
  enterStopInteractionZone,
  evaluateDismountSafetyInterlock,
  finalizeStopInteractionAndStamp,
  getCurrentManifestStop,
  insertParcelAndCloseSmartLockerDoor,
  moveOnFootClamped,
  popSmartLockerDoor,
  remountCabFromOnFoot,
  scanStopParcelBarcode,
  updateDrivingApproachToBay,
} from '../../src/courier/m15/m15OnFootDeliveryDirector';

function makeSafeParkedTruck(x: number, z: number, hazards: boolean = true): TruckInterlockSnapshot {
  return {
    x,
    z,
    speedKmh: 0.0,
    parkingBrake: true,
    gear: 'P',
    hazardLightsOn: hazards,
  };
}

describe('M15 OnFootDeliveryDirector — Closed-Loop Vehicle-to-Doorstep State Machine', () => {
  it('initializes in DRIVING_EN_ROUTE at stop 0 with 100% conserved parcel custody', () => {
    const manifest = generateEastTaiwanShiftManifest({ seed: 1201, stopCount: 5 });
    const director = createOnFootDeliveryDirector(manifest);
    assert.equal(director.phase, 'DRIVING_EN_ROUTE');
    assert.equal(director.currentStopIndex, 0);
    assert.equal(director.tetherRadiusM, MAX_ON_FOOT_TETHER_RADIUS_M);

    const custody = auditParcelCustodyConservation(director);
    assert.equal(custody.conserved, true);
    assert.equal(custody.totalAccounted, manifest.totalParcels);
    assert.equal(custody.unloadedAtDepot, manifest.stops[0].parcels.length);
  });

  it('transitions DRIVING_EN_ROUTE <-> BAY_PARK_ALIGN based on bay capture radius', () => {
    const manifest = generateEastTaiwanShiftManifest({ seed: 1202, stopCount: 5 });
    const director = createOnFootDeliveryDirector(manifest);
    const stop0 = getCurrentManifestStop(director)!;

    assert.equal(
      updateDrivingApproachToBay(director, stop0.bayWorldX + 25.0, stop0.bayWorldZ),
      'DRIVING_EN_ROUTE',
    );
    assert.equal(
      updateDrivingApproachToBay(director, stop0.bayWorldX + 3.0, stop0.bayWorldZ - 2.0),
      'BAY_PARK_ALIGN',
    );
    assert.equal(
      updateDrivingApproachToBay(director, stop0.bayWorldX + 18.0, stop0.bayWorldZ),
      'DRIVING_EN_ROUTE',
    );
  });

  it('rejects cab dismount when truck speed exceeds 0.5 km/h', () => {
    const evalRes = evaluateDismountSafetyInterlock(
      { x: 0, z: 0, speedKmh: 1.4, parkingBrake: true, gear: 'N', hazardLightsOn: true },
      false,
    );
    assert.equal(evalRes.allowed, false);
    assert.equal(evalRes.blockingReasons.includes('SPEED_ABOVE_THRESHOLD'), true);
  });

  it('rejects cab dismount in SIM-04 when parkingBrake is false', () => {
    const manifest = generateEastTaiwanShiftManifest({ seed: 1204, stopCount: 5 });
    const director = createOnFootDeliveryDirector(manifest);
    const stop0 = getCurrentManifestStop(director)!;

    const res = attemptCabDismount(director, {
      x: stop0.bayWorldX,
      z: stop0.bayWorldZ,
      speedKmh: 0.0,
      parkingBrake: false,
      gear: 'P',
      hazardLightsOn: true,
    });
    assert.equal(res.allowed, false);
    assert.equal(res.blockingReasons.includes('PARKING_BRAKE_OFF'), true);
    assert.equal(director.phase, 'SAFETY_INTERLOCK_GATE');
  });

  it('rejects cab dismount in drive or reverse gear and permits P or N', () => {
    for (const unsafeGear of ['D', 'R'] as const) {
      const bad = evaluateDismountSafetyInterlock(
        { x: 0, z: 0, speedKmh: 0.0, parkingBrake: true, gear: unsafeGear, hazardLightsOn: true },
        false,
      );
      assert.equal(bad.allowed, false);
      assert.equal(bad.blockingReasons.includes('GEAR_NOT_NEUTRAL_OR_PARK'), true);
    }

    for (const safeGear of ['P', 'N'] as const) {
      const ok = evaluateDismountSafetyInterlock(
        { x: 0, z: 0, speedKmh: 0.2, parkingBrake: true, gear: safeGear, hazardLightsOn: false },
        false,
      );
      assert.equal(ok.allowed, true);
    }
  });

  it('enforces hazardLightsOn === true on curbside qilou stops while allowing off at depot aprons', () => {
    const curbsideNoHazards = evaluateDismountSafetyInterlock(
      { x: 0, z: 0, speedKmh: 0.0, parkingBrake: true, gear: 'P', hazardLightsOn: false },
      true,
    );
    assert.equal(curbsideNoHazards.allowed, false);
    assert.equal(curbsideNoHazards.blockingReasons.includes('CURBSIDE_HAZARDS_REQUIRED'), true);

    const apronNoHazards = evaluateDismountSafetyInterlock(
      { x: 0, z: 0, speedKmh: 0.0, parkingBrake: true, gear: 'P', hazardLightsOn: false },
      false,
    );
    assert.equal(apronNoHazards.allowed, true);
  });

  it('rejects cab dismount when parked outside delivery bay capture radius', () => {
    const manifest = generateEastTaiwanShiftManifest({ seed: 1207, stopCount: 5 });
    const director = createOnFootDeliveryDirector(manifest);
    const stop0 = getCurrentManifestStop(director)!;

    const res = attemptCabDismount(
      director,
      makeSafeParkedTruck(stop0.bayWorldX + 30.0, stop0.bayWorldZ),
    );
    assert.equal(res.allowed, false);
    assert.equal(res.blockingReasons.includes('OUTSIDE_BAY_RADIUS'), true);
  });

  it('transitions through CAB_DISMOUNT -> ON_FOOT_CARRY while conserving parcel custody', () => {
    const manifest = generateEastTaiwanShiftManifest({ seed: 1208, stopCount: 5 });
    const director = createOnFootDeliveryDirector(manifest);
    const stop0 = getCurrentManifestStop(director)!;

    const dismount = attemptCabDismount(
      director,
      makeSafeParkedTruck(stop0.bayWorldX + 1.0, stop0.bayWorldZ),
    );
    assert.equal(dismount.allowed, true);
    assert.equal(director.phase, 'CAB_DISMOUNT');

    const carried = beginOnFootCarry(director);
    assert.equal(carried, stop0.parcels.length);
    assert.equal(director.phase, 'ON_FOOT_CARRY');

    const snap = auditParcelCustodyConservation(director);
    assert.equal(snap.conserved, true);
    assert.equal(snap.carriedByDriver, stop0.parcels.length);
  });

  it('clamps 1P on-foot excursion strictly to the 18.0m tether around the parked courier truck', () => {
    const manifest = generateEastTaiwanShiftManifest({ seed: 1209, stopCount: 5 });
    const director = createOnFootDeliveryDirector(manifest);
    const stop0 = getCurrentManifestStop(director)!;

    attemptCabDismount(director, makeSafeParkedTruck(stop0.bayWorldX, stop0.bayWorldZ));
    beginOnFootCarry(director);

    const nearMove = moveOnFootClamped(director, stop0.bayWorldX + 8.0, stop0.bayWorldZ + 6.0);
    assert.equal(nearMove.clampedByTether, false);
    assert.ok(Math.abs(nearMove.distFromTruckM - 10.0) < 1e-6);

    const farMove = moveOnFootClamped(director, stop0.bayWorldX + 30.0, stop0.bayWorldZ + 40.0);
    assert.equal(farMove.clampedByTether, true);
    assert.ok(Math.abs(farMove.distFromTruckM - 18.0) < 1e-6);
  });

  it('Rejects unknown barcodes and blocks stop completion until every stop parcel barcode is scanned', () => {
    const manifest = generateEastTaiwanShiftManifest({ seed: 1210, stopCount: 5 });
    const director = createOnFootDeliveryDirector(manifest);
    const stop0 = getCurrentManifestStop(director)!;

    attemptCabDismount(director, makeSafeParkedTruck(stop0.bayWorldX, stop0.bayWorldZ));
    beginOnFootCarry(director);
    enterStopInteractionZone(director);

    assert.equal(scanStopParcelBarcode(director, 'INVALID-BARCODE-999'), false);
    assert.equal(finalizeStopInteractionAndStamp(director, 120), false);

    for (const p of stop0.parcels) {
      assert.equal(scanStopParcelBarcode(director, p.barcode), true);
    }
    assert.equal(finalizeStopInteractionAndStamp(director, 120), true);
  });

  it('enforces smart-locker barcode scan -> door pop -> parcel insert & close before cab remount', () => {
    const manifest = generateEastTaiwanShiftManifest({
      seed: 1211,
      stopCount: 5,
      includeAllArchetypes: true,
    });
    const director = createOnFootDeliveryDirector(manifest);

    // Jump through preceding stops cleanly until SMART_LOCKER_BARCODE stop
    while (getCurrentManifestStop(director)!.archetype !== 'SMART_LOCKER_BARCODE') {
      const stop = getCurrentManifestStop(director)!;
      attemptCabDismount(director, makeSafeParkedTruck(stop.bayWorldX, stop.bayWorldZ));
      beginOnFootCarry(director);
      enterStopInteractionZone(director);
      for (const p of stop.parcels) {
        scanStopParcelBarcode(director, p.barcode);
      }
      const cod = stop.parcels.reduce((sum, p) => sum + p.codAmountNt, 0);
      finalizeStopInteractionAndStamp(director, stop.deadlineSec - 30, cod);
      moveOnFootClamped(director, stop.bayWorldX + 1.0, stop.bayWorldZ);
      remountCabFromOnFoot(director);
      advanceDirectorAfterRemount(director);
    }

    const lockerStop = getCurrentManifestStop(director)!;
    attemptCabDismount(director, makeSafeParkedTruck(lockerStop.bayWorldX, lockerStop.bayWorldZ));
    beginOnFootCarry(director);
    enterStopInteractionZone(director);

    const firstParcel = lockerStop.parcels[0];
    const slotId = firstParcel.lockerSlotId!;

    // Cannot pop door before barcode scan
    assert.equal(popSmartLockerDoor(director, slotId), false);

    for (const p of lockerStop.parcels) {
      assert.equal(scanStopParcelBarcode(director, p.barcode), true);
    }
    assert.equal(popSmartLockerDoor(director, slotId), true);
    assert.equal(director.lockerDoorsBySlot.get(slotId), 'POPPED_OPEN');

    // Cannot finalize while compartment door is still POPPED_OPEN
    assert.equal(finalizeStopInteractionAndStamp(director, lockerStop.deadlineSec - 20), false);

    for (const p of lockerStop.parcels) {
      const s = p.lockerSlotId!;
      if (director.lockerDoorsBySlot.get(s) === 'CLOSED') {
        assert.equal(popSmartLockerDoor(director, s), true);
      }
      assert.equal(insertParcelAndCloseSmartLockerDoor(director, s), true);
      assert.equal(director.lockerDoorsBySlot.get(s), 'CLOSED_LOCKED');
    }

    assert.equal(finalizeStopInteractionAndStamp(director, lockerStop.deadlineSec - 20), true);
  });

  it('requires exact integer COD collection on HARBOR_FROSTLINK_COD before stamping receipt', () => {
    const manifest = generateEastTaiwanShiftManifest({
      seed: 1212,
      stopCount: 5,
      includeAllArchetypes: true,
    });
    const director = createOnFootDeliveryDirector(manifest);

    while (getCurrentManifestStop(director)!.archetype !== 'HARBOR_FROSTLINK_COD') {
      const stop = getCurrentManifestStop(director)!;
      attemptCabDismount(director, makeSafeParkedTruck(stop.bayWorldX, stop.bayWorldZ));
      beginOnFootCarry(director);
      enterStopInteractionZone(director);
      for (const p of stop.parcels) {
        scanStopParcelBarcode(director, p.barcode);
        if (p.lockerSlotId !== null) {
          popSmartLockerDoor(director, p.lockerSlotId);
          insertParcelAndCloseSmartLockerDoor(director, p.lockerSlotId);
        }
      }
      finalizeStopInteractionAndStamp(director, stop.deadlineSec - 30, 0);
      moveOnFootClamped(director, stop.bayWorldX + 1.0, stop.bayWorldZ);
      remountCabFromOnFoot(director);
      advanceDirectorAfterRemount(director);
    }

    const codStop = getCurrentManifestStop(director)!;
    const expectedStopCod = codStop.parcels.reduce((sum, p) => sum + p.codAmountNt, 0);
    attemptCabDismount(director, makeSafeParkedTruck(codStop.bayWorldX, codStop.bayWorldZ));
    beginOnFootCarry(director);
    enterStopInteractionZone(director);
    for (const p of codStop.parcels) {
      scanStopParcelBarcode(director, p.barcode);
    }

    // Wrong COD amount rejected
    assert.equal(
      finalizeStopInteractionAndStamp(director, codStop.deadlineSec - 15, expectedStopCod - 100),
      false,
    );
    // Exact integer COD accepted and added to driver pouch
    assert.equal(
      finalizeStopInteractionAndStamp(director, codStop.deadlineSec - 15, expectedStopCod),
      true,
    );
    assert.equal(director.totalCollectedCodPouchNt, expectedStopCod);
  });

  it('prevents cab remount while driver stands > 3.5m away from parked cab door', () => {
    const manifest = generateEastTaiwanShiftManifest({ seed: 1213, stopCount: 5 });
    const director = createOnFootDeliveryDirector(manifest);
    const stop0 = getCurrentManifestStop(director)!;

    attemptCabDismount(director, makeSafeParkedTruck(stop0.bayWorldX, stop0.bayWorldZ));
    beginOnFootCarry(director);
    moveOnFootClamped(director, stop0.bayWorldX + 11.0, stop0.bayWorldZ);
    enterStopInteractionZone(director);
    for (const p of stop0.parcels) {
      scanStopParcelBarcode(director, p.barcode);
    }
    finalizeStopInteractionAndStamp(director, 150);

    // Still 11m away from cab -> cannot remount yet
    assert.equal(remountCabFromOnFoot(director), false);

    // Walk back next to cab door (1.2m) -> remount succeeds
    moveOnFootClamped(director, stop0.bayWorldX + 1.2, stop0.bayWorldZ);
    assert.equal(remountCabFromOnFoot(director), true);
    assert.equal(director.phase, 'CAB_REMOUNT');
  });

  it('traverses a complete 5-stop East-Taiwan shift end-to-end into SHIFT_SETTLEMENT', () => {
    const manifest = generateEastTaiwanShiftManifest({
      seed: 1214,
      stopCount: 5,
      includeAllArchetypes: true,
    });
    const director = createOnFootDeliveryDirector(manifest);

    for (let s = 0; s < manifest.totalStops; s += 1) {
      const stop = getCurrentManifestStop(director)!;
      assert.equal(stop.stopIndex, s);

      updateDrivingApproachToBay(director, stop.bayWorldX + 1.5, stop.bayWorldZ);
      assert.equal(director.phase, 'BAY_PARK_ALIGN');

      const dismount = attemptCabDismount(
        director,
        makeSafeParkedTruck(stop.bayWorldX, stop.bayWorldZ, true),
      );
      assert.equal(dismount.allowed, true);

      beginOnFootCarry(director);
      assert.equal(auditParcelCustodyConservation(director).conserved, true);

      moveOnFootClamped(director, stop.bayWorldX + 6.0, stop.bayWorldZ + 2.0);
      enterStopInteractionZone(director);

      let stopCod = 0;
      for (const parcel of stop.parcels) {
        stopCod += parcel.codAmountNt;
        assert.equal(scanStopParcelBarcode(director, parcel.barcode), true);
        if (parcel.lockerSlotId !== null) {
          assert.equal(popSmartLockerDoor(director, parcel.lockerSlotId), true);
          assert.equal(insertParcelAndCloseSmartLockerDoor(director, parcel.lockerSlotId), true);
        }
      }

      assert.equal(
        finalizeStopInteractionAndStamp(director, stop.deadlineSec - 40, stopCod),
        true,
      );
      assert.equal(auditParcelCustodyConservation(director).conserved, true);

      moveOnFootClamped(director, stop.bayWorldX + 1.0, stop.bayWorldZ);
      assert.equal(remountCabFromOnFoot(director), true);
      advanceDirectorAfterRemount(director);
    }

    assert.equal(director.phase, 'SHIFT_SETTLEMENT');
    assert.equal(director.stopCompletions.length, 5);
    const finalCustody = auditParcelCustodyConservation(director);
    assert.equal(finalCustody.conserved, true);
    assert.equal(finalCustody.carriedByDriver, 0);
    assert.equal(finalCustody.unloadedAtDepot, 0);
  });

  it('couples closed-loop director completions directly into zero-discrepancy shift settlement', () => {
    const manifest = generateEastTaiwanShiftManifest({
      seed: 1215,
      stopCount: 5,
      includeAllArchetypes: true,
    });
    const director = createOnFootDeliveryDirector(manifest);
    const tracker = createCargoFragilityTracker(manifest);

    for (let s = 0; s < manifest.totalStops; s += 1) {
      const stop = getCurrentManifestStop(director)!;
      attemptCabDismount(director, makeSafeParkedTruck(stop.bayWorldX, stop.bayWorldZ, true));
      beginOnFootCarry(director);
      enterStopInteractionZone(director);
      let cod = 0;
      for (const p of stop.parcels) {
        cod += p.codAmountNt;
        scanStopParcelBarcode(director, p.barcode);
        if (p.lockerSlotId !== null) {
          popSmartLockerDoor(director, p.lockerSlotId);
          insertParcelAndCloseSmartLockerDoor(director, p.lockerSlotId);
        }
      }
      finalizeStopInteractionAndStamp(director, stop.deadlineSec - 25, cod);
      moveOnFootClamped(director, stop.bayWorldX + 0.8, stop.bayWorldZ);
      remountCabFromOnFoot(director);
      advanceDirectorAfterRemount(director);
    }

    const payout = settleCourierShiftPayout({
      manifest,
      tracker,
      stopCompletions: director.stopCompletions,
      remittedCodNt: director.totalCollectedCodPouchNt,
      currentReputationXp: 1450,
    });

    assert.equal(payout.codDiscrepancy, 0);
    assert.equal(payout.codZeroDiscrepancy, true);
    assert.equal(payout.previousTier, '花東正職');
    assert.equal(payout.newTier, '南迴王牌');
    assert.equal(payout.promoted, true);
  });
});
