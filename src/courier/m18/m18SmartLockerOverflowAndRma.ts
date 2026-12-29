// FILE: src/courier/m18/m18SmartLockerOverflowAndRma.ts

export const CURB_LIMIT_SEC = 120;
export const CURB_FINE_NTD = 900;
export const RMA_MIX_PENALTY_NTD = 500;
export const MAX_LOCKER_STOPS = 12;
export const MAX_VEHICLE_BAYS = 16;

export type LockerBrand = 'HAOLINJU_SMART_LOCKER' | 'SEVEN_SEVEN_PLUS';
export type VehicleBayType = 'OUTBOUND_BAY' | 'RMA_BAY';

export const enum LockerBrandCode {
  HaolinjuSmartLocker = 0,
  SevenSevenPlus = 1,
}

export const enum BaySlotState {
  Empty = 0,
  SegregatedCargo = 1,
  RmaContaminated = 2,
}

export interface LockerStopConfig {
  readonly brand?: LockerBrand;
  readonly capacity: number;
  readonly occupied: number;
  readonly outboundParcels: number;
  readonly rmaTotes?: number;
}

export interface LockerDropResult {
  readonly delivered: number;
  readonly overflow: number;
  readonly remainingAtStop: number;
  readonly stopFull: boolean;
}

export interface OverflowRerouteResult {
  readonly rerouted: number;
  readonly remainingAtSource: number;
  readonly targetFreeSlots: number;
}

export interface RmaCollectResult {
  readonly collected: boolean;
  readonly contaminated: boolean;
  readonly penaltyNtd: number;
  readonly remainingRmaAtStop: number;
}

export interface LockerOverflowPool {
  readonly maxStops: number;
  readonly stopCount: number;
  readonly stopBrand: Uint8Array;
  readonly capacity: Uint16Array;
  readonly occupied: Uint16Array;
  readonly outboundRemaining: Uint16Array;
  readonly outboundDelivered: Uint16Array;
  readonly outboundRerouted: Uint16Array;
  readonly rmaPending: Uint16Array;
  readonly rmaCollected: Uint16Array;
  readonly outboundBaySlots: Uint8Array;
  readonly rmaBaySlots: Uint8Array;
  readonly curbDwellSec: Float32Array;
  readonly curbFined: Uint8Array;
  activeStopIndex: number;
  readonly totalOutbound: number;
  totalDelivered: number;
  totalRerouted: number;
  totalRemaining: number;
  totalCurbFinesNtd: number;
  totalRmaPenaltyNtd: number;
}

function clampUint16(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  const floored = Math.floor(value);
  return floored > 65535 ? 65535 : floored;
}

function isValidStopIndex(pool: LockerOverflowPool, index: number): boolean {
  return Number.isInteger(index) && index >= 0 && index < pool.stopCount;
}

export function createLockerOverflowPool(
  stops: readonly LockerStopConfig[],
): LockerOverflowPool {
  const stopCount = Math.min(stops.length, MAX_LOCKER_STOPS);

  const stopBrand = new Uint8Array(MAX_LOCKER_STOPS);
  const capacity = new Uint16Array(MAX_LOCKER_STOPS);
  const occupied = new Uint16Array(MAX_LOCKER_STOPS);
  const outboundRemaining = new Uint16Array(MAX_LOCKER_STOPS);
  const outboundDelivered = new Uint16Array(MAX_LOCKER_STOPS);
  const outboundRerouted = new Uint16Array(MAX_LOCKER_STOPS);
  const rmaPending = new Uint16Array(MAX_LOCKER_STOPS);
  const rmaCollected = new Uint16Array(MAX_LOCKER_STOPS);
  const outboundBaySlots = new Uint8Array(MAX_VEHICLE_BAYS);
  const rmaBaySlots = new Uint8Array(MAX_VEHICLE_BAYS);
  const curbDwellSec = new Float32Array(MAX_LOCKER_STOPS);
  const curbFined = new Uint8Array(MAX_LOCKER_STOPS);

  let totalOutbound = 0;

  for (let i = 0; i < stopCount; i += 1) {
    const cfg = stops[i];
    const cap = clampUint16(cfg.capacity);
    const occ = Math.min(clampUint16(cfg.occupied), cap);
    const out = clampUint16(cfg.outboundParcels);
    const rma = clampUint16(cfg.rmaTotes ?? 0);

    stopBrand[i] =
      cfg.brand === 'SEVEN_SEVEN_PLUS'
        ? LockerBrandCode.SevenSevenPlus
        : LockerBrandCode.HaolinjuSmartLocker;
    capacity[i] = cap;
    occupied[i] = occ;
    outboundRemaining[i] = out;
    rmaPending[i] = rma;
    totalOutbound += out;
  }

  return {
    maxStops: MAX_LOCKER_STOPS,
    stopCount,
    stopBrand,
    capacity,
    occupied,
    outboundRemaining,
    outboundDelivered,
    outboundRerouted,
    rmaPending,
    rmaCollected,
    outboundBaySlots,
    rmaBaySlots,
    curbDwellSec,
    curbFined,
    activeStopIndex: stopCount > 0 ? 0 : -1,
    totalOutbound,
    totalDelivered: 0,
    totalRerouted: 0,
    totalRemaining: totalOutbound,
    totalCurbFinesNtd: 0,
    totalRmaPenaltyNtd: 0,
  };
}

export function attemptLockerDrop(
  pool: LockerOverflowPool,
  stopIndex: number,
  parcelCount: number,
): LockerDropResult {
  if (!isValidStopIndex(pool, stopIndex)) {
    return {
      delivered: 0,
      overflow: 0,
      remainingAtStop: 0,
      stopFull: true,
    };
  }

  pool.activeStopIndex = stopIndex;

  const remaining = pool.outboundRemaining[stopIndex];
  const requested = Math.min(clampUint16(parcelCount), remaining);
  const freeSlots = pool.capacity[stopIndex] - pool.occupied[stopIndex];
  const delivered = requested < freeSlots ? requested : freeSlots;
  const overflow = requested - delivered;

  pool.occupied[stopIndex] += delivered;
  pool.outboundRemaining[stopIndex] = remaining - delivered;
  pool.outboundDelivered[stopIndex] += delivered;
  pool.totalDelivered += delivered;
  pool.totalRemaining -= delivered;

  return {
    delivered,
    overflow,
    remainingAtStop: pool.outboundRemaining[stopIndex],
    stopFull: pool.occupied[stopIndex] >= pool.capacity[stopIndex],
  };
}

export function rerouteOverflowStop(
  pool: LockerOverflowPool,
  fromStopIndex: number,
  toStopIndex: number,
  parcelCount?: number,
): OverflowRerouteResult {
  if (
    !isValidStopIndex(pool, fromStopIndex) ||
    !isValidStopIndex(pool, toStopIndex) ||
    fromStopIndex === toStopIndex
  ) {
    const safeRem = isValidStopIndex(pool, fromStopIndex)
      ? pool.outboundRemaining[fromStopIndex]
      : 0;
    const safeFree = isValidStopIndex(pool, toStopIndex)
      ? pool.capacity[toStopIndex] - pool.occupied[toStopIndex]
      : 0;
    return {
      rerouted: 0,
      remainingAtSource: safeRem,
      targetFreeSlots: safeFree,
    };
  }

  const remaining = pool.outboundRemaining[fromStopIndex];
  const requested =
    parcelCount === undefined
      ? remaining
      : Math.min(clampUint16(parcelCount), remaining);
  const targetFree = pool.capacity[toStopIndex] - pool.occupied[toStopIndex];
  const rerouted = requested < targetFree ? requested : targetFree;

  pool.occupied[toStopIndex] += rerouted;
  pool.outboundRemaining[fromStopIndex] = remaining - rerouted;
  pool.outboundRerouted[fromStopIndex] += rerouted;
  pool.totalRerouted += rerouted;
  pool.totalRemaining -= rerouted;

  return {
    rerouted,
    remainingAtSource: pool.outboundRemaining[fromStopIndex],
    targetFreeSlots: pool.capacity[toStopIndex] - pool.occupied[toStopIndex],
  };
}

export function collectRmaTote(
  pool: LockerOverflowPool,
  stopIndex: number,
  bayType: VehicleBayType,
  slotIndex: number,
): RmaCollectResult {
  if (
    !isValidStopIndex(pool, stopIndex) ||
    !Number.isInteger(slotIndex) ||
    slotIndex < 0 ||
    slotIndex >= MAX_VEHICLE_BAYS
  ) {
    return {
      collected: false,
      contaminated: false,
      penaltyNtd: 0,
      remainingRmaAtStop: isValidStopIndex(pool, stopIndex)
        ? pool.rmaPending[stopIndex]
        : 0,
    };
  }

  pool.activeStopIndex = stopIndex;

  const pending = pool.rmaPending[stopIndex];
  if (pending === 0) {
    return {
      collected: false,
      contaminated: false,
      penaltyNtd: 0,
      remainingRmaAtStop: 0,
    };
  }

  if (bayType === 'RMA_BAY') {
    if (pool.rmaBaySlots[slotIndex] !== BaySlotState.Empty) {
      return {
        collected: false,
        contaminated: false,
        penaltyNtd: 0,
        remainingRmaAtStop: pending,
      };
    }
    pool.rmaBaySlots[slotIndex] = BaySlotState.SegregatedCargo;
    pool.rmaPending[stopIndex] = pending - 1;
    pool.rmaCollected[stopIndex] += 1;
    return {
      collected: true,
      contaminated: false,
      penaltyNtd: 0,
      remainingRmaAtStop: pool.rmaPending[stopIndex],
    };
  }

  if (pool.outboundBaySlots[slotIndex] === BaySlotState.RmaContaminated) {
    return {
      collected: false,
      contaminated: true,
      penaltyNtd: 0,
      remainingRmaAtStop: pending,
    };
  }

  pool.outboundBaySlots[slotIndex] = BaySlotState.RmaContaminated;
  pool.rmaPending[stopIndex] = pending - 1;
  pool.rmaCollected[stopIndex] += 1;
  pool.totalRmaPenaltyNtd += RMA_MIX_PENALTY_NTD;

  return {
    collected: true,
    contaminated: true,
    penaltyNtd: RMA_MIX_PENALTY_NTD,
    remainingRmaAtStop: pool.rmaPending[stopIndex],
  };
}

export function stepCurbEnforcement(
  pool: LockerOverflowPool,
  dtSec: number,
  parkedOnRedCurb: boolean,
): number {
  if (!Number.isFinite(dtSec) || dtSec <= 0 || !parkedOnRedCurb) {
    return 0;
  }

  const idx = pool.activeStopIndex;
  if (idx < 0 || idx >= pool.stopCount) {
    return 0;
  }

  const nextDwell = pool.curbDwellSec[idx] + dtSec;
  pool.curbDwellSec[idx] = nextDwell;

  if (nextDwell > CURB_LIMIT_SEC && pool.curbFined[idx] === 0) {
    pool.curbFined[idx] = 1;
    pool.totalCurbFinesNtd += CURB_FINE_NTD;
    return CURB_FINE_NTD;
  }

  return 0;
}
