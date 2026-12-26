/**
 * Milestone 15 (v3.0 Living Taiwan World) — Closed-Loop Vehicle-to-Doorstep Delivery Director.
 * Governs:
 * DRIVING_EN_ROUTE -> BAY_PARK_ALIGN -> SAFETY_INTERLOCK_GATE -> CAB_DISMOUNT
 * -> ON_FOOT_CARRY -> STOP_INTERACTION -> CAB_REMOUNT -> SHIFT_SETTLEMENT
 * Enforces dismount safety interlocks, 18.0 m truck tether clamp, smart-locker compartment
 * pop/close transitions (A01..D12), COD receipt stamp, and strict parcel custody conservation.
 */

import {
  type CourierManifestStop,
  type CourierShiftManifest,
  MAX_ON_FOOT_TETHER_RADIUS_M,
  type OnFootDirectorPhase,
  type TruckGearState,
  isValidLockerSlotId,
} from './m15LivingWorldContracts';
import { type StopCompletionRecord } from './m15CargoFragilityAndPayout';

export type ParcelCustodyState =
  | 'UNLOADED_AT_DEPOT'
  | 'IN_TRUCK_CARGO'
  | 'CARRIED_BY_DRIVER'
  | 'LOCKED_IN_CABINET'
  | 'DELIVERED_TO_CONSIGNEE';

export type LockerDoorState = 'CLOSED' | 'POPPED_OPEN' | 'CLOSED_LOCKED';

export type DismountBlockReason =
  | 'SPEED_ABOVE_THRESHOLD'
  | 'PARKING_BRAKE_OFF'
  | 'GEAR_NOT_NEUTRAL_OR_PARK'
  | 'CURBSIDE_HAZARDS_REQUIRED'
  | 'OUTSIDE_BAY_RADIUS';

export interface TruckInterlockSnapshot {
  readonly x: number;
  readonly z: number;
  readonly speedKmh: number;
  readonly parkingBrake: boolean;
  readonly gear: TruckGearState;
  readonly hazardLightsOn: boolean;
}

export interface DismountSafetyEvaluation {
  readonly allowed: boolean;
  readonly blockingReasons: readonly DismountBlockReason[];
}

export interface TetherMoveResult {
  readonly x: number;
  readonly z: number;
  readonly distFromTruckM: number;
  readonly clampedByTether: boolean;
}

export interface OnFootDeliveryDirector {
  readonly manifest: CourierShiftManifest;
  readonly tetherRadiusM: number;
  readonly bayCaptureRadiusM: number;
  readonly cabRemountRadiusM: number;
  readonly parcelCustodyById: Map<string, ParcelCustodyState>;
  readonly scannedBarcodes: Set<string>;
  readonly lockerDoorsBySlot: Map<string, LockerDoorState>;
  readonly stopCompletions: StopCompletionRecord[];
  phase: OnFootDirectorPhase;
  currentStopIndex: number;
  parkedTruckX: number;
  parkedTruckZ: number;
  driverFootX: number;
  driverFootZ: number;
  currentStopReceiptStamped: boolean;
  currentStopCodCollectedNt: number;
  totalCollectedCodPouchNt: number;
}

const MAX_DISMOUNT_SPEED_KMH = 0.5;
const DEFAULT_BAY_CAPTURE_RADIUS_M = 7.5;
const DEFAULT_CAB_REMOUNT_RADIUS_M = 3.5;

export function createOnFootDeliveryDirector(
  manifest: CourierShiftManifest,
): OnFootDeliveryDirector {
  const parcelCustodyById = new Map<string, ParcelCustodyState>();
  const lockerDoorsBySlot = new Map<string, LockerDoorState>();

  for (const stop of manifest.stops) {
    const initialCustody: ParcelCustodyState =
      stop.archetype === 'DEPOT_LOADOUT' ? 'UNLOADED_AT_DEPOT' : 'IN_TRUCK_CARGO';
    for (const parcel of stop.parcels) {
      parcelCustodyById.set(parcel.parcelId, initialCustody);
      if (parcel.lockerSlotId !== null) {
        lockerDoorsBySlot.set(parcel.lockerSlotId, 'CLOSED');
      }
    }
  }

  const firstBayX = manifest.stops[0]?.bayWorldX ?? 0.0;
  const firstBayZ = manifest.stops[0]?.bayWorldZ ?? 0.0;

  return {
    manifest,
    tetherRadiusM: MAX_ON_FOOT_TETHER_RADIUS_M,
    bayCaptureRadiusM: DEFAULT_BAY_CAPTURE_RADIUS_M,
    cabRemountRadiusM: DEFAULT_CAB_REMOUNT_RADIUS_M,
    parcelCustodyById,
    scannedBarcodes: new Set<string>(),
    lockerDoorsBySlot,
    stopCompletions: [],
    phase: 'DRIVING_EN_ROUTE',
    currentStopIndex: 0,
    parkedTruckX: firstBayX,
    parkedTruckZ: firstBayZ,
    driverFootX: firstBayX,
    driverFootZ: firstBayZ,
    currentStopReceiptStamped: false,
    currentStopCodCollectedNt: 0,
    totalCollectedCodPouchNt: 0,
  };
}

export function getCurrentManifestStop(
  director: OnFootDeliveryDirector,
): CourierManifestStop | null {
  if (
    director.currentStopIndex < 0 ||
    director.currentStopIndex >= director.manifest.stops.length
  ) {
    return null;
  }
  return director.manifest.stops[director.currentStopIndex];
}

export function evaluateDismountSafetyInterlock(
  truck: TruckInterlockSnapshot,
  curbsideHazardRequired: boolean,
  inDeliveryBay: boolean = true,
): DismountSafetyEvaluation {
  const reasons: DismountBlockReason[] = [];
  if (!inDeliveryBay) {
    reasons.push('OUTSIDE_BAY_RADIUS');
  }
  if (!Number.isFinite(truck.speedKmh) || Math.abs(truck.speedKmh) > MAX_DISMOUNT_SPEED_KMH) {
    reasons.push('SPEED_ABOVE_THRESHOLD');
  }
  if (!truck.parkingBrake) {
    reasons.push('PARKING_BRAKE_OFF');
  }
  if (truck.gear !== 'P' && truck.gear !== 'N') {
    reasons.push('GEAR_NOT_NEUTRAL_OR_PARK');
  }
  if (curbsideHazardRequired && !truck.hazardLightsOn) {
    reasons.push('CURBSIDE_HAZARDS_REQUIRED');
  }
  return {
    allowed: reasons.length === 0,
    blockingReasons: Object.freeze(reasons),
  };
}

export function updateDrivingApproachToBay(
  director: OnFootDeliveryDirector,
  truckX: number,
  truckZ: number,
): OnFootDirectorPhase {
  if (director.phase === 'SHIFT_SETTLEMENT') {
    return director.phase;
  }
  const stop = getCurrentManifestStop(director);
  if (stop === null) {
    return director.phase;
  }
  const distM = Math.hypot(truckX - stop.bayWorldX, truckZ - stop.bayWorldZ);
  if (
    (director.phase === 'DRIVING_EN_ROUTE' ||
      director.phase === 'BAY_PARK_ALIGN' ||
      director.phase === 'SAFETY_INTERLOCK_GATE') &&
    distM <= director.bayCaptureRadiusM
  ) {
    director.phase = 'BAY_PARK_ALIGN';
  } else if (director.phase === 'BAY_PARK_ALIGN' && distM > director.bayCaptureRadiusM) {
    director.phase = 'DRIVING_EN_ROUTE';
  }
  return director.phase;
}

export function attemptCabDismount(
  director: OnFootDeliveryDirector,
  truck: TruckInterlockSnapshot,
): DismountSafetyEvaluation {
  const stop = getCurrentManifestStop(director);
  if (stop === null || director.phase === 'SHIFT_SETTLEMENT') {
    return {
      allowed: false,
      blockingReasons: Object.freeze(['OUTSIDE_BAY_RADIUS']),
    };
  }

  const distToBay = Math.hypot(truck.x - stop.bayWorldX, truck.z - stop.bayWorldZ);
  const inBay = distToBay <= director.bayCaptureRadiusM;
  if (inBay && (director.phase === 'DRIVING_EN_ROUTE' || director.phase === 'BAY_PARK_ALIGN')) {
    director.phase = 'SAFETY_INTERLOCK_GATE';
  }

  const check = evaluateDismountSafetyInterlock(
    truck,
    stop.curbsideQilouHazardRequired,
    inBay,
  );
  if (!check.allowed) {
    return check;
  }

  director.parkedTruckX = truck.x;
  director.parkedTruckZ = truck.z;
  director.driverFootX = truck.x + 1.15;
  director.driverFootZ = truck.z - 0.85;
  director.currentStopReceiptStamped = false;
  director.currentStopCodCollectedNt = 0;
  director.phase = 'CAB_DISMOUNT';
  return check;
}

export function beginOnFootCarry(director: OnFootDeliveryDirector): number {
  const stop = getCurrentManifestStop(director);
  if (stop === null) {
    return 0;
  }
  if (director.phase !== 'CAB_DISMOUNT' && director.phase !== 'ON_FOOT_CARRY') {
    return 0;
  }

  let pickedCount = 0;
  for (const parcel of stop.parcels) {
    const state = director.parcelCustodyById.get(parcel.parcelId);
    if (stop.archetype === 'DEPOT_LOADOUT') {
      if (state === 'UNLOADED_AT_DEPOT') {
        director.parcelCustodyById.set(parcel.parcelId, 'CARRIED_BY_DRIVER');
        pickedCount += 1;
      }
    } else if (state === 'IN_TRUCK_CARGO') {
      director.parcelCustodyById.set(parcel.parcelId, 'CARRIED_BY_DRIVER');
      pickedCount += 1;
    } else if (state === 'CARRIED_BY_DRIVER') {
      pickedCount += 1;
    }
  }

  director.phase = 'ON_FOOT_CARRY';
  return pickedCount;
}

export function moveOnFootClamped(
  director: OnFootDeliveryDirector,
  targetX: number,
  targetZ: number,
): TetherMoveResult {
  if (
    director.phase !== 'CAB_DISMOUNT' &&
    director.phase !== 'ON_FOOT_CARRY' &&
    director.phase !== 'STOP_INTERACTION'
  ) {
    return {
      x: director.driverFootX,
      z: director.driverFootZ,
      distFromTruckM: 0.0,
      clampedByTether: false,
    };
  }

  const dx = targetX - director.parkedTruckX;
  const dz = targetZ - director.parkedTruckZ;
  const dist = Math.hypot(dx, dz);
  const maxR = director.tetherRadiusM;

  if (dist > maxR && dist > 1e-6) {
    const scale = maxR / dist;
    director.driverFootX = director.parkedTruckX + dx * scale;
    director.driverFootZ = director.parkedTruckZ + dz * scale;
    return {
      x: director.driverFootX,
      z: director.driverFootZ,
      distFromTruckM: maxR,
      clampedByTether: true,
    };
  }

  director.driverFootX = targetX;
  director.driverFootZ = targetZ;
  return {
    x: targetX,
    z: targetZ,
    distFromTruckM: dist,
    clampedByTether: false,
  };
}

export function enterStopInteractionZone(director: OnFootDeliveryDirector): boolean {
  if (director.phase !== 'ON_FOOT_CARRY' && director.phase !== 'CAB_DISMOUNT') {
    return false;
  }
  if (director.phase === 'CAB_DISMOUNT') {
    beginOnFootCarry(director);
  }
  director.phase = 'STOP_INTERACTION';
  return true;
}

export function scanStopParcelBarcode(
  director: OnFootDeliveryDirector,
  barcode: string,
): boolean {
  if (director.phase !== 'STOP_INTERACTION') {
    return false;
  }
  const stop = getCurrentManifestStop(director);
  if (stop === null) {
    return false;
  }
  for (const parcel of stop.parcels) {
    if (parcel.barcode === barcode) {
      director.scannedBarcodes.add(barcode);
      return true;
    }
  }
  return false;
}

export function popSmartLockerDoor(
  director: OnFootDeliveryDirector,
  slotId: string,
): boolean {
  if (director.phase !== 'STOP_INTERACTION' || !isValidLockerSlotId(slotId)) {
    return false;
  }
  const stop = getCurrentManifestStop(director);
  if (stop === null || stop.archetype !== 'SMART_LOCKER_BARCODE') {
    return false;
  }
  const matchingParcel = stop.parcels.find((p) => p.lockerSlotId === slotId);
  if (matchingParcel === undefined || !director.scannedBarcodes.has(matchingParcel.barcode)) {
    return false;
  }
  const curState = director.lockerDoorsBySlot.get(slotId) ?? 'CLOSED';
  if (curState !== 'CLOSED') {
    return false;
  }
  director.lockerDoorsBySlot.set(slotId, 'POPPED_OPEN');
  return true;
}

export function insertParcelAndCloseSmartLockerDoor(
  director: OnFootDeliveryDirector,
  slotId: string,
): boolean {
  if (director.phase !== 'STOP_INTERACTION' || !isValidLockerSlotId(slotId)) {
    return false;
  }
  const stop = getCurrentManifestStop(director);
  if (stop === null || stop.archetype !== 'SMART_LOCKER_BARCODE') {
    return false;
  }
  if (director.lockerDoorsBySlot.get(slotId) !== 'POPPED_OPEN') {
    return false;
  }
  const matchingParcel = stop.parcels.find((p) => p.lockerSlotId === slotId);
  if (
    matchingParcel === undefined ||
    director.parcelCustodyById.get(matchingParcel.parcelId) !== 'CARRIED_BY_DRIVER'
  ) {
    return false;
  }

  director.parcelCustodyById.set(matchingParcel.parcelId, 'LOCKED_IN_CABINET');
  director.lockerDoorsBySlot.set(slotId, 'CLOSED_LOCKED');
  return true;
}

export function finalizeStopInteractionAndStamp(
  director: OnFootDeliveryDirector,
  arrivalSec: number,
  codCollectedNt: number = 0,
): boolean {
  if (director.phase !== 'STOP_INTERACTION') {
    return false;
  }
  const stop = getCurrentManifestStop(director);
  if (stop === null) {
    return false;
  }

  // Every parcel at this stop must have its barcode scanned first
  for (const parcel of stop.parcels) {
    if (!director.scannedBarcodes.has(parcel.barcode)) {
      return false;
    }
  }

  if (stop.archetype === 'SMART_LOCKER_BARCODE') {
    for (const parcel of stop.parcels) {
      if (
        parcel.lockerSlotId === null ||
        director.lockerDoorsBySlot.get(parcel.lockerSlotId) !== 'CLOSED_LOCKED' ||
        director.parcelCustodyById.get(parcel.parcelId) !== 'LOCKED_IN_CABINET'
      ) {
        return false;
      }
    }
  } else if (stop.archetype === 'DEPOT_LOADOUT') {
    for (const parcel of stop.parcels) {
      if (director.parcelCustodyById.get(parcel.parcelId) !== 'CARRIED_BY_DRIVER') {
        return false;
      }
      director.parcelCustodyById.set(parcel.parcelId, 'IN_TRUCK_CARGO');
    }
  } else {
    let requiredCodNt = 0;
    for (const parcel of stop.parcels) {
      requiredCodNt += parcel.codAmountNt;
      if (director.parcelCustodyById.get(parcel.parcelId) !== 'CARRIED_BY_DRIVER') {
        return false;
      }
    }
    if (stop.archetype === 'HARBOR_FROSTLINK_COD') {
      if (!Number.isInteger(codCollectedNt) || codCollectedNt !== requiredCodNt) {
        return false;
      }
    }
    for (const parcel of stop.parcels) {
      director.parcelCustodyById.set(parcel.parcelId, 'DELIVERED_TO_CONSIGNEE');
    }
    director.currentStopCodCollectedNt = Math.trunc(codCollectedNt);
    director.totalCollectedCodPouchNt += director.currentStopCodCollectedNt;
  }

  director.currentStopReceiptStamped = true;
  director.stopCompletions.push({
    stopIndex: stop.stopIndex,
    completed: true,
    arrivalSec,
    codCollectedNt: director.currentStopCodCollectedNt,
  });
  return true;
}

export function remountCabFromOnFoot(director: OnFootDeliveryDirector): boolean {
  if (director.phase !== 'STOP_INTERACTION' || !director.currentStopReceiptStamped) {
    return false;
  }
  const distToCab = Math.hypot(
    director.driverFootX - director.parkedTruckX,
    director.driverFootZ - director.parkedTruckZ,
  );
  if (distToCab > director.cabRemountRadiusM) {
    return false;
  }

  // Ensure zero popped-open locker doors and zero dangling carried parcels
  for (const doorState of director.lockerDoorsBySlot.values()) {
    if (doorState === 'POPPED_OPEN') {
      return false;
    }
  }
  for (const custody of director.parcelCustodyById.values()) {
    if (custody === 'CARRIED_BY_DRIVER') {
      return false;
    }
  }

  director.phase = 'CAB_REMOUNT';
  return true;
}

export function advanceDirectorAfterRemount(
  director: OnFootDeliveryDirector,
): OnFootDirectorPhase {
  if (director.phase !== 'CAB_REMOUNT') {
    return director.phase;
  }
  if (director.currentStopIndex + 1 < director.manifest.stops.length) {
    director.currentStopIndex += 1;
    director.currentStopReceiptStamped = false;
    director.currentStopCodCollectedNt = 0;
    director.phase = 'DRIVING_EN_ROUTE';
  } else {
    director.phase = 'SHIFT_SETTLEMENT';
  }
  return director.phase;
}

export interface ParcelCustodySnapshot {
  readonly unloadedAtDepot: number;
  readonly inTruckCargo: number;
  readonly carriedByDriver: number;
  readonly lockedInCabinet: number;
  readonly deliveredToConsignee: number;
  readonly totalAccounted: number;
  readonly conserved: boolean;
}

export function auditParcelCustodyConservation(
  director: OnFootDeliveryDirector,
): ParcelCustodySnapshot {
  let unloadedAtDepot = 0;
  let inTruckCargo = 0;
  let carriedByDriver = 0;
  let lockedInCabinet = 0;
  let deliveredToConsignee = 0;

  for (const state of director.parcelCustodyById.values()) {
    switch (state) {
      case 'UNLOADED_AT_DEPOT':
        unloadedAtDepot += 1;
        break;
      case 'IN_TRUCK_CARGO':
        inTruckCargo += 1;
        break;
      case 'CARRIED_BY_DRIVER':
        carriedByDriver += 1;
        break;
      case 'LOCKED_IN_CABINET':
        lockedInCabinet += 1;
        break;
      case 'DELIVERED_TO_CONSIGNEE':
        deliveredToConsignee += 1;
        break;
    }
  }

  const totalAccounted =
    unloadedAtDepot +
    inTruckCargo +
    carriedByDriver +
    lockedInCabinet +
    deliveredToConsignee;

  return {
    unloadedAtDepot,
    inTruckCargo,
    carriedByDriver,
    lockedInCabinet,
    deliveredToConsignee,
    totalAccounted,
    conserved: totalAccounted === director.manifest.totalParcels,
  };
}
