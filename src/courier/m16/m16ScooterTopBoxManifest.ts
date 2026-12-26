/**
 * Milestone 16 (v3.1.0) — 125cc Scooter Rear Insulated Delivery Top-Box Manifest & Thermal State Machine.
 * Manages up to 6 B2C small/medium parcels, eutectic cold-pack thermal decay vs ambient temperature,
 * CLOSED -> UNLATCHED -> OPEN -> CLOSED_LOCKED dismount interlock, and parcel custody conservation.
 */

import {
  HEAVY_COE_RIG_COUNT,
  M16_SCOOTER_CONSTANTS,
  type M16ParodyBrand,
  clamp,
  clamp01,
} from './m16ScooterKinematics';

export const MAX_TOPBOX_PARCEL_SLOTS = 6 as const;
export const MAX_TOPBOX_VOLUME_LITERS = 72.0 as const;
export const MAX_SINGLE_TOPBOX_PARCEL_KG = 24.0 as const;

export type TopBoxLidState = 'CLOSED' | 'UNLATCHED' | 'OPEN' | 'CLOSED_LOCKED';

export type TopBoxParcelCustody =
  | 'IN_TOPBOX_SLOT'
  | 'CARRIED_BY_RIDER'
  | 'DELIVERED_TO_CONSIGNEE'
  | 'LOCKED_IN_SMART_CABINET';

export type TopBoxInterlockRejectReason =
  | 'NONE'
  | 'RIDER_STILL_MOUNTED'
  | 'SCOOTER_NOT_STATIONARY'
  | 'KICKSTAND_NOT_DEPLOYED'
  | 'INVALID_LID_STATE_TRANSITION'
  | 'LID_NOT_OPEN'
  | 'TOPBOX_SLOTS_FULL'
  | 'ARTICLE_88_MASS_EXCEEDED'
  | 'VOLUME_CAPACITY_EXCEEDED'
  | 'SINGLE_PARCEL_MASS_EXCEEDED'
  | 'DUPLICATE_PARCEL_ID'
  | 'PARCEL_NOT_FOUND'
  | 'RIDER_HANDS_ALREADY_OCCUPIED';

export interface TopBoxParcelSpec {
  readonly parcelId: string;
  readonly skuTitleZh: string;
  readonly brand: M16ParodyBrand;
  readonly massKg: number;
  readonly volumeLiters: number;
  readonly requiresChilled: boolean;
  readonly initialTempC: number;
  readonly targetMaxTempC: number;
  readonly codAmountNt: number;
}

export interface TopBoxDismountContext {
  readonly onFootDismounted: boolean;
  readonly scooterSpeedKmh: number;
  readonly kickstandDown: boolean;
}

export interface TopBoxTransitionResult {
  readonly ok: boolean;
  readonly reason: TopBoxInterlockRejectReason;
  readonly lidState: TopBoxLidState;
  readonly lidHingeAngleDeg: number;
}

export interface TopBoxCustodyAudit {
  readonly conserved: boolean;
  readonly heavyCoeRigCount: typeof HEAVY_COE_RIG_COUNT;
  readonly totalInductedCount: number;
  readonly inBoxCount: number;
  readonly carriedCount: number;
  readonly deliveredCount: number;
  readonly inBoxMassKg: number;
  readonly inBoxVolumeLiters: number;
  readonly withinArticle88MassCap: boolean;
}

export interface ScooterTopBoxState {
  readonly maxSlots: typeof MAX_TOPBOX_PARCEL_SLOTS;
  readonly slotOccupied: Uint8Array;
  readonly slotMassKg: Float32Array;
  readonly slotVolumeLiters: Float32Array;
  readonly slotTempC: Float32Array;
  readonly slotTargetMaxTempC: Float32Array;
  readonly slotRequiresChilled: Uint8Array;
  readonly slotParcelSpecs: (TopBoxParcelSpec | null)[];
  readonly custodyByParcelId: Map<string, TopBoxParcelCustody>;
  lidState: TopBoxLidState;
  lidHingeAngleDeg: number;
  latchEngaged: boolean;
  internalAirTempC: number;
  coldPackCharge01: number;
  insulatedLinerLevel: number;
  carriedParcelId: string | null;
  totalInductedCount: number;
  inBoxCount: number;
  deliveredCount: number;
  totalInBoxMassKg: number;
  totalInBoxVolumeLiters: number;
  thermalExcursionCount: number;
  collectedCodNt: number;
}

export const M16_TOPBOX_THERMAL_CONSTANTS = Object.freeze({
  LID_ANGLE_CLOSED_DEG: 0.0,
  LID_ANGLE_UNLATCHED_DEG: 4.5,
  LID_ANGLE_OPEN_DEG: 92.0,
  CLOSED_HEAT_LEAK_PER_SEC: 0.00055,
  UNLATCHED_HEAT_LEAK_PER_SEC: 0.0014,
  OPEN_HEAT_LEAK_PER_SEC: 0.0068,
  COLDPACK_COOLING_TARGET_C: 3.2,
  COLDPACK_COOLING_GAIN_PER_SEC: 0.0042,
  COLDPACK_DEPLETION_CLOSED_PER_SEC: 0.00014,
  COLDPACK_DEPLETION_OPEN_PER_SEC: 0.0012,
  PARCEL_TO_BOX_AIR_COUPLING_PER_SEC: 0.0036,
  MAX_DISMOUNT_SPEED_KMH: 0.5,
} as const);

export function createScooterTopBoxState(
  initialInternalTempC: number = 4.0,
  coldPackCharge01: number = 1.0,
  insulatedLinerLevel: number = 0,
): ScooterTopBoxState {
  return {
    maxSlots: MAX_TOPBOX_PARCEL_SLOTS,
    slotOccupied: new Uint8Array(MAX_TOPBOX_PARCEL_SLOTS),
    slotMassKg: new Float32Array(MAX_TOPBOX_PARCEL_SLOTS),
    slotVolumeLiters: new Float32Array(MAX_TOPBOX_PARCEL_SLOTS),
    slotTempC: new Float32Array(MAX_TOPBOX_PARCEL_SLOTS),
    slotTargetMaxTempC: new Float32Array(MAX_TOPBOX_PARCEL_SLOTS),
    slotRequiresChilled: new Uint8Array(MAX_TOPBOX_PARCEL_SLOTS),
    slotParcelSpecs: [null, null, null, null, null, null],
    custodyByParcelId: new Map<string, TopBoxParcelCustody>(),
    lidState: 'CLOSED',
    lidHingeAngleDeg: M16_TOPBOX_THERMAL_CONSTANTS.LID_ANGLE_CLOSED_DEG,
    latchEngaged: true,
    internalAirTempC: clamp(initialInternalTempC, -10.0, 45.0),
    coldPackCharge01: clamp01(coldPackCharge01),
    insulatedLinerLevel: Math.trunc(clamp(insulatedLinerLevel, 0, 3)),
    carriedParcelId: null,
    totalInductedCount: 0,
    inBoxCount: 0,
    deliveredCount: 0,
    totalInBoxMassKg: 0.0,
    totalInBoxVolumeLiters: 0.0,
    thermalExcursionCount: 0,
    collectedCodNt: 0,
  };
}

export function resetScooterTopBoxState(
  box: ScooterTopBoxState,
  initialInternalTempC: number = 4.0,
  coldPackCharge01: number = 1.0,
): void {
  box.slotOccupied.fill(0);
  box.slotMassKg.fill(0.0);
  box.slotVolumeLiters.fill(0.0);
  box.slotTempC.fill(0.0);
  box.slotTargetMaxTempC.fill(0.0);
  box.slotRequiresChilled.fill(0);
  for (let i = 0; i < MAX_TOPBOX_PARCEL_SLOTS; i += 1) {
    box.slotParcelSpecs[i] = null;
  }
  box.custodyByParcelId.clear();
  box.lidState = 'CLOSED';
  box.lidHingeAngleDeg = M16_TOPBOX_THERMAL_CONSTANTS.LID_ANGLE_CLOSED_DEG;
  box.latchEngaged = true;
  box.internalAirTempC = clamp(initialInternalTempC, -10.0, 45.0);
  box.coldPackCharge01 = clamp01(coldPackCharge01);
  box.carriedParcelId = null;
  box.totalInductedCount = 0;
  box.inBoxCount = 0;
  box.deliveredCount = 0;
  box.totalInBoxMassKg = 0.0;
  box.totalInBoxVolumeLiters = 0.0;
  box.thermalExcursionCount = 0;
  box.collectedCodNt = 0;
}

function checkDismountInterlock(ctx: TopBoxDismountContext): TopBoxInterlockRejectReason {
  if (!ctx.onFootDismounted) {
    return 'RIDER_STILL_MOUNTED';
  }
  if (!Number.isFinite(ctx.scooterSpeedKmh) || Math.abs(ctx.scooterSpeedKmh) > M16_TOPBOX_THERMAL_CONSTANTS.MAX_DISMOUNT_SPEED_KMH) {
    return 'SCOOTER_NOT_STATIONARY';
  }
  if (!ctx.kickstandDown) {
    return 'KICKSTAND_NOT_DEPLOYED';
  }
  return 'NONE';
}

export function canRideWithTopBoxState(box: ScooterTopBoxState): boolean {
  return box.lidState === 'CLOSED_LOCKED' && box.latchEngaged;
}

export function unlockTopBoxToClosed(
  box: ScooterTopBoxState,
  ctx: TopBoxDismountContext,
): TopBoxTransitionResult {
  const gate = checkDismountInterlock(ctx);
  if (gate !== 'NONE') {
    return { ok: false, reason: gate, lidState: box.lidState, lidHingeAngleDeg: box.lidHingeAngleDeg };
  }
  if (box.lidState !== 'CLOSED_LOCKED' && box.lidState !== 'CLOSED') {
    return {
      ok: false,
      reason: 'INVALID_LID_STATE_TRANSITION',
      lidState: box.lidState,
      lidHingeAngleDeg: box.lidHingeAngleDeg,
    };
  }
  box.lidState = 'CLOSED';
  box.lidHingeAngleDeg = M16_TOPBOX_THERMAL_CONSTANTS.LID_ANGLE_CLOSED_DEG;
  box.latchEngaged = true;
  return { ok: true, reason: 'NONE', lidState: box.lidState, lidHingeAngleDeg: box.lidHingeAngleDeg };
}

export function unlatchTopBox(
  box: ScooterTopBoxState,
  ctx: TopBoxDismountContext,
): TopBoxTransitionResult {
  const gate = checkDismountInterlock(ctx);
  if (gate !== 'NONE') {
    return { ok: false, reason: gate, lidState: box.lidState, lidHingeAngleDeg: box.lidHingeAngleDeg };
  }
  if (box.lidState !== 'CLOSED' && box.lidState !== 'CLOSED_LOCKED') {
    return {
      ok: false,
      reason: 'INVALID_LID_STATE_TRANSITION',
      lidState: box.lidState,
      lidHingeAngleDeg: box.lidHingeAngleDeg,
    };
  }
  box.lidState = 'UNLATCHED';
  box.lidHingeAngleDeg = M16_TOPBOX_THERMAL_CONSTANTS.LID_ANGLE_UNLATCHED_DEG;
  box.latchEngaged = false;
  return { ok: true, reason: 'NONE', lidState: box.lidState, lidHingeAngleDeg: box.lidHingeAngleDeg };
}

export function openTopBoxLid(
  box: ScooterTopBoxState,
  ctx: TopBoxDismountContext,
): TopBoxTransitionResult {
  const gate = checkDismountInterlock(ctx);
  if (gate !== 'NONE') {
    return { ok: false, reason: gate, lidState: box.lidState, lidHingeAngleDeg: box.lidHingeAngleDeg };
  }
  if (box.lidState !== 'UNLATCHED') {
    return {
      ok: false,
      reason: 'INVALID_LID_STATE_TRANSITION',
      lidState: box.lidState,
      lidHingeAngleDeg: box.lidHingeAngleDeg,
    };
  }
  box.lidState = 'OPEN';
  box.lidHingeAngleDeg = M16_TOPBOX_THERMAL_CONSTANTS.LID_ANGLE_OPEN_DEG;
  box.latchEngaged = false;
  return { ok: true, reason: 'NONE', lidState: box.lidState, lidHingeAngleDeg: box.lidHingeAngleDeg };
}

export function closeAndLockTopBoxLid(
  box: ScooterTopBoxState,
  ctx: TopBoxDismountContext,
): TopBoxTransitionResult {
  const gate = checkDismountInterlock(ctx);
  if (gate !== 'NONE') {
    return { ok: false, reason: gate, lidState: box.lidState, lidHingeAngleDeg: box.lidHingeAngleDeg };
  }
  if (box.lidState !== 'OPEN' && box.lidState !== 'UNLATCHED' && box.lidState !== 'CLOSED') {
    return {
      ok: false,
      reason: 'INVALID_LID_STATE_TRANSITION',
      lidState: box.lidState,
      lidHingeAngleDeg: box.lidHingeAngleDeg,
    };
  }
  box.lidState = 'CLOSED_LOCKED';
  box.lidHingeAngleDeg = M16_TOPBOX_THERMAL_CONSTANTS.LID_ANGLE_CLOSED_DEG;
  box.latchEngaged = true;
  return { ok: true, reason: 'NONE', lidState: box.lidState, lidHingeAngleDeg: box.lidHingeAngleDeg };
}

function recomputeTopBoxTotals(box: ScooterTopBoxState): void {
  let count = 0;
  let mass = 0.0;
  let vol = 0.0;
  for (let i = 0; i < MAX_TOPBOX_PARCEL_SLOTS; i += 1) {
    if ((box.slotOccupied[i] ?? 0) === 1) {
      count += 1;
      mass += box.slotMassKg[i] ?? 0.0;
      vol += box.slotVolumeLiters[i] ?? 0.0;
    }
  }
  box.inBoxCount = count;
  box.totalInBoxMassKg = Number(mass.toFixed(4));
  box.totalInBoxVolumeLiters = Number(vol.toFixed(4));
}

export interface TopBoxSlotActionResult {
  readonly ok: boolean;
  readonly reason: TopBoxInterlockRejectReason;
  readonly slotIndex: number;
}

export function loadParcelIntoTopBox(
  box: ScooterTopBoxState,
  parcel: TopBoxParcelSpec,
): TopBoxSlotActionResult {
  if (box.lidState !== 'OPEN') {
    return { ok: false, reason: 'LID_NOT_OPEN', slotIndex: -1 };
  }
  if (box.custodyByParcelId.has(parcel.parcelId)) {
    return { ok: false, reason: 'DUPLICATE_PARCEL_ID', slotIndex: -1 };
  }
  if (!Number.isFinite(parcel.massKg) || parcel.massKg <= 0.0 || parcel.massKg > MAX_SINGLE_TOPBOX_PARCEL_KG) {
    return { ok: false, reason: 'SINGLE_PARCEL_MASS_EXCEEDED', slotIndex: -1 };
  }
  if (box.totalInBoxMassKg + parcel.massKg > M16_SCOOTER_CONSTANTS.STATUTORY_MAX_CARGO_MASS_KG + 1e-6) {
    return { ok: false, reason: 'ARTICLE_88_MASS_EXCEEDED', slotIndex: -1 };
  }
  if (
    !Number.isFinite(parcel.volumeLiters) ||
    parcel.volumeLiters <= 0.0 ||
    box.totalInBoxVolumeLiters + parcel.volumeLiters > MAX_TOPBOX_VOLUME_LITERS + 1e-6
  ) {
    return { ok: false, reason: 'VOLUME_CAPACITY_EXCEEDED', slotIndex: -1 };
  }

  let freeSlot = -1;
  for (let i = 0; i < MAX_TOPBOX_PARCEL_SLOTS; i += 1) {
    if ((box.slotOccupied[i] ?? 0) === 0) {
      freeSlot = i;
      break;
    }
  }
  if (freeSlot < 0) {
    return { ok: false, reason: 'TOPBOX_SLOTS_FULL', slotIndex: -1 };
  }

  box.slotOccupied[freeSlot] = 1;
  box.slotMassKg[freeSlot] = parcel.massKg;
  box.slotVolumeLiters[freeSlot] = parcel.volumeLiters;
  box.slotTempC[freeSlot] = parcel.initialTempC;
  box.slotTargetMaxTempC[freeSlot] = parcel.targetMaxTempC;
  box.slotRequiresChilled[freeSlot] = parcel.requiresChilled ? 1 : 0;
  box.slotParcelSpecs[freeSlot] = parcel;
  box.custodyByParcelId.set(parcel.parcelId, 'IN_TOPBOX_SLOT');
  box.totalInductedCount += 1;
  recomputeTopBoxTotals(box);

  return { ok: true, reason: 'NONE', slotIndex: freeSlot };
}

export function takeParcelFromTopBox(
  box: ScooterTopBoxState,
  parcelId: string,
): TopBoxSlotActionResult {
  if (box.lidState !== 'OPEN') {
    return { ok: false, reason: 'LID_NOT_OPEN', slotIndex: -1 };
  }
  if (box.carriedParcelId !== null) {
    return { ok: false, reason: 'RIDER_HANDS_ALREADY_OCCUPIED', slotIndex: -1 };
  }

  let foundSlot = -1;
  for (let i = 0; i < MAX_TOPBOX_PARCEL_SLOTS; i += 1) {
    const spec = box.slotParcelSpecs[i];
    if ((box.slotOccupied[i] ?? 0) === 1 && spec !== null && spec.parcelId === parcelId) {
      foundSlot = i;
      break;
    }
  }
  if (foundSlot < 0) {
    return { ok: false, reason: 'PARCEL_NOT_FOUND', slotIndex: -1 };
  }

  box.slotOccupied[foundSlot] = 0;
  box.slotMassKg[foundSlot] = 0.0;
  box.slotVolumeLiters[foundSlot] = 0.0;
  box.slotRequiresChilled[foundSlot] = 0;
  box.slotParcelSpecs[foundSlot] = null;
  box.carriedParcelId = parcelId;
  box.custodyByParcelId.set(parcelId, 'CARRIED_BY_RIDER');
  recomputeTopBoxTotals(box);

  return { ok: true, reason: 'NONE', slotIndex: foundSlot };
}

export function completeCarriedTopBoxParcelHandoff(
  box: ScooterTopBoxState,
  parcelId: string,
  intoSmartCabinet: boolean = false,
  codCollectedNt: number = 0,
): boolean {
  if (box.carriedParcelId !== parcelId) {
    return false;
  }
  if (box.custodyByParcelId.get(parcelId) !== 'CARRIED_BY_RIDER') {
    return false;
  }
  box.carriedParcelId = null;
  box.custodyByParcelId.set(
    parcelId,
    intoSmartCabinet ? 'LOCKED_IN_SMART_CABINET' : 'DELIVERED_TO_CONSIGNEE',
  );
  box.deliveredCount += 1;
  if (Number.isFinite(codCollectedNt) && codCollectedNt > 0) {
    box.collectedCodNt += Math.trunc(codCollectedNt);
  }
  return true;
}

export function stepTopBoxThermalSimulation(
  box: ScooterTopBoxState,
  dtSec: number,
  ambientTempC: number,
): void {
  if (!Number.isFinite(dtSec) || dtSec <= 0.0) {
    return;
  }
  const safeAmbientC = clamp(
    Number.isFinite(ambientTempC) ? ambientTempC : 28.0,
    -15.0,
    48.0,
  );
  const linerReduction = 1.0 - 0.16 * clamp(box.insulatedLinerLevel, 0, 3);

  let leakRatePerSec = M16_TOPBOX_THERMAL_CONSTANTS.CLOSED_HEAT_LEAK_PER_SEC * linerReduction;
  let depletionRate = M16_TOPBOX_THERMAL_CONSTANTS.COLDPACK_DEPLETION_CLOSED_PER_SEC * linerReduction;

  if (box.lidState === 'OPEN') {
    leakRatePerSec = M16_TOPBOX_THERMAL_CONSTANTS.OPEN_HEAT_LEAK_PER_SEC;
    depletionRate = M16_TOPBOX_THERMAL_CONSTANTS.COLDPACK_DEPLETION_OPEN_PER_SEC;
  } else if (box.lidState === 'UNLATCHED') {
    leakRatePerSec = M16_TOPBOX_THERMAL_CONSTANTS.UNLATCHED_HEAT_LEAK_PER_SEC * linerReduction;
    depletionRate = M16_TOPBOX_THERMAL_CONSTANTS.COLDPACK_DEPLETION_CLOSED_PER_SEC * 1.65;
  }

  // Subdivide long dt steps for numerical accuracy
  const steps = Math.max(1, Math.ceil(dtSec / 2.0));
  const h = dtSec / steps;

  for (let s = 0; s < steps; s += 1) {
    const ambientDrive = (safeAmbientC - box.internalAirTempC) * leakRatePerSec;
    const coldPackSink =
      box.coldPackCharge01 > 0.0
        ? (M16_TOPBOX_THERMAL_CONSTANTS.COLDPACK_COOLING_TARGET_C - box.internalAirTempC) *
          M16_TOPBOX_THERMAL_CONSTANTS.COLDPACK_COOLING_GAIN_PER_SEC *
          box.coldPackCharge01 *
          (box.lidState === 'OPEN' ? 0.25 : 1.0)
        : 0.0;

    box.internalAirTempC = clamp(
      box.internalAirTempC + (ambientDrive + coldPackSink) * h,
      -15.0,
      48.0,
    );

    const tempStress = Math.max(0.25, (safeAmbientC - box.internalAirTempC) / 24.0);
    box.coldPackCharge01 = clamp01(box.coldPackCharge01 - depletionRate * tempStress * h);

    for (let i = 0; i < MAX_TOPBOX_PARCEL_SLOTS; i += 1) {
      if ((box.slotOccupied[i] ?? 0) === 1) {
        const curT = box.slotTempC[i] ?? box.internalAirTempC;
        const nextT =
          curT +
          (box.internalAirTempC - curT) *
            M16_TOPBOX_THERMAL_CONSTANTS.PARCEL_TO_BOX_AIR_COUPLING_PER_SEC *
            h;
        box.slotTempC[i] = nextT;
      }
    }
  }

  let excursions = 0;
  for (let i = 0; i < MAX_TOPBOX_PARCEL_SLOTS; i += 1) {
    if ((box.slotOccupied[i] ?? 0) === 1 && (box.slotRequiresChilled[i] ?? 0) === 1) {
      const curT = box.slotTempC[i] ?? 0.0;
      const limitT = box.slotTargetMaxTempC[i] ?? 8.0;
      if (curT > limitT) {
        excursions += 1;
      }
    }
  }
  box.thermalExcursionCount = excursions;
}

export function auditTopBoxCustodyConservation(box: ScooterTopBoxState): TopBoxCustodyAudit {
  let inBox = 0;
  let carried = 0;
  let delivered = 0;

  for (const state of box.custodyByParcelId.values()) {
    if (state === 'IN_TOPBOX_SLOT') {
      inBox += 1;
    } else if (state === 'CARRIED_BY_RIDER') {
      carried += 1;
    } else if (state === 'DELIVERED_TO_CONSIGNEE' || state === 'LOCKED_IN_SMART_CABINET') {
      delivered += 1;
    }
  }

  const slotCountMatchesMap = inBox === box.inBoxCount;
  const carriedMatchesField =
    (box.carriedParcelId === null && carried === 0) ||
    (box.carriedParcelId !== null && carried === 1);
  const totalMatches =
    box.totalInductedCount === box.custodyByParcelId.size &&
    inBox + carried + delivered === box.totalInductedCount &&
    delivered === box.deliveredCount;
  const withinMassCap =
    box.totalInBoxMassKg <= M16_SCOOTER_CONSTANTS.STATUTORY_MAX_CARGO_MASS_KG + 1e-6;

  return {
    conserved: slotCountMatchesMap && carriedMatchesField && totalMatches,
    heavyCoeRigCount: HEAVY_COE_RIG_COUNT,
    totalInductedCount: box.totalInductedCount,
    inBoxCount: inBox,
    carriedCount: carried,
    deliveredCount: delivered,
    inBoxMassKg: box.totalInBoxMassKg,
    inBoxVolumeLiters: box.totalInBoxVolumeLiters,
    withinArticle88MassCap: withinMassCap,
  };
}
