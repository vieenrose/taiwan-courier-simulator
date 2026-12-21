/**
 * @file tailLiftAndRollCage.ts
 * @description Milestone 2 4-state hydraulic tail-lift state machine
 * (STOWED -> UNFOLDED_LEVEL -> LOWERED_GROUND -> RAISED_BED, transition durations,
 * 2.2 m rear clearance & commercial apron checks) + Roll Cage (物流籠車) contract
 * (capacityKg: 250, maxParcels: 16, wheelBrakeLatched, abs(gradePct) > 1.5% roll-away
 * hazard, and batch barcode manifest dock transfer).
 */

import type { CurbZoneType, SafeParodyBrandId, SizeTier, TempTier } from './fleetSpecs.ts';

export type TailLiftState =
  | 'STOWED'
  | 'UNFOLDED_LEVEL'
  | 'LOWERED_GROUND'
  | 'RAISED_BED';

export const TAIL_LIFT_MIN_REAR_CLEARANCE_M = 2.2;

export const TAIL_LIFT_APRON_ZONES: readonly CurbZoneType[] = Object.freeze([
  'loading_bay',
  'cvs_apron',
  'depot_dock',
]);

export const TAIL_LIFT_TRANSITION_DURATIONS_SEC: Readonly<Record<string, number>> =
  Object.freeze({
    'STOWED->UNFOLDED_LEVEL': 2.5,
    'UNFOLDED_LEVEL->LOWERED_GROUND': 4.0,
    'LOWERED_GROUND->RAISED_BED': 4.2,
    'RAISED_BED->LOWERED_GROUND': 4.0,
    'RAISED_BED->UNFOLDED_LEVEL': 1.2,
    'UNFOLDED_LEVEL->STOWED': 2.5,
  });

export interface ActiveTailLiftTransition {
  readonly fromState: TailLiftState;
  readonly toState: TailLiftState;
  readonly elapsedSec: number;
  readonly durationSec: number;
  readonly progress01: number;
}

export interface HydraulicTailLiftStatus {
  readonly state: TailLiftState;
  readonly transition: ActiveTailLiftTransition | null;
  readonly cageOnPlatformId: string | null;
}

export function createInitialTailLiftStatus(): HydraulicTailLiftStatus {
  return Object.freeze({
    state: 'STOWED',
    transition: null,
    cageOnPlatformId: null,
  });
}

export interface TailLiftSafetyContext {
  readonly rearClearanceM: number;
  readonly vehicleSpeedKmh: number;
  readonly parkingBrakeOn: boolean;
  readonly curbZone: CurbZoneType;
}

export type TailLiftCommandError =
  | 'NONE'
  | 'TRANSITION_ALREADY_IN_PROGRESS'
  | 'INVALID_STATE_TRANSITION'
  | 'VEHICLE_NOT_STATIONARY_OR_BRAKE_OFF'
  | 'COMMERCIAL_APRON_REQUIRED'
  | 'REAR_CLEARANCE_BELOW_2M2'
  | 'CANNOT_STOW_WITH_CAGE_ON_PLATFORM';

export interface TailLiftCommandResult {
  readonly ok: boolean;
  readonly errorCode: TailLiftCommandError;
  readonly hudMessageZhTw: string;
  readonly status: HydraulicTailLiftStatus;
}

export function commandTailLiftTransition(
  current: HydraulicTailLiftStatus,
  targetState: TailLiftState,
  safety: TailLiftSafetyContext,
): TailLiftCommandResult {
  if (current.transition !== null) {
    return Object.freeze({
      ok: false,
      errorCode: 'TRANSITION_ALREADY_IN_PROGRESS',
      hudMessageZhTw: '升降尾門動作中，請待行程完成',
      status: current,
    });
  }

  if (Math.abs(safety.vehicleSpeedKmh) > 0.1 || !safety.parkingBrakeOn) {
    return Object.freeze({
      ok: false,
      errorCode: 'VEHICLE_NOT_STATIONARY_OR_BRAKE_OFF',
      hudMessageZhTw: '請先拉起手煞車並完全停穩車輛再操作尾門',
      status: current,
    });
  }

  const key = `${current.state}->${targetState}`;
  const durationSec = TAIL_LIFT_TRANSITION_DURATIONS_SEC[key];
  if (durationSec === undefined) {
    return Object.freeze({
      ok: false,
      errorCode: 'INVALID_STATE_TRANSITION',
      hudMessageZhTw: `無效的尾門狀態切換 (${current.state} -> ${targetState})`,
      status: current,
    });
  }

  if (current.state === 'STOWED' && targetState === 'UNFOLDED_LEVEL') {
    if (!TAIL_LIFT_APRON_ZONES.includes(safety.curbZone)) {
      return Object.freeze({
        ok: false,
        errorCode: 'COMMERCIAL_APRON_REQUIRED',
        hudMessageZhTw: '非商用裝卸貨區禁止展開升降尾門',
        status: current,
      });
    }
    if (safety.rearClearanceM < TAIL_LIFT_MIN_REAR_CLEARANCE_M) {
      return Object.freeze({
        ok: false,
        errorCode: 'REAR_CLEARANCE_BELOW_2M2',
        hudMessageZhTw: `車尾淨空 ${safety.rearClearanceM.toFixed(2)}m 不足 2.20m，禁止展開尾門`,
        status: current,
      });
    }
  }

  if (targetState === 'STOWED' && current.cageOnPlatformId !== null) {
    return Object.freeze({
      ok: false,
      errorCode: 'CANNOT_STOW_WITH_CAGE_ON_PLATFORM',
      hudMessageZhTw: '尾門平台上仍有物流籠車，禁止收折尾門',
      status: current,
    });
  }

  return Object.freeze({
    ok: true,
    errorCode: 'NONE',
    hudMessageZhTw: `尾門液壓行程啟動：${current.state} -> ${targetState}`,
    status: Object.freeze({
      ...current,
      transition: Object.freeze({
        fromState: current.state,
        toState: targetState,
        elapsedSec: 0,
        durationSec,
        progress01: 0,
      }),
    }),
  });
}

export function stepTailLift(
  current: HydraulicTailLiftStatus,
  dtSec: number,
): HydraulicTailLiftStatus {
  if (current.transition === null || dtSec <= 0) {
    return current;
  }

  const nextElapsed = current.transition.elapsedSec + dtSec;
  if (nextElapsed >= current.transition.durationSec - 1e-9) {
    return Object.freeze({
      ...current,
      state: current.transition.toState,
      transition: null,
    });
  }

  return Object.freeze({
    ...current,
    transition: Object.freeze({
      ...current.transition,
      elapsedSec: Number(nextElapsed.toFixed(4)),
      progress01: Number((nextElapsed / current.transition.durationSec).toFixed(4)),
    }),
  });
}

export function setTailLiftPlatformCage(
  current: HydraulicTailLiftStatus,
  cageId: string | null,
): HydraulicTailLiftStatus {
  return Object.freeze({
    ...current,
    cageOnPlatformId: cageId,
  });
}

export function canDriveWithTailLift(status: HydraulicTailLiftStatus): boolean {
  return status.state === 'STOWED' && status.transition === null;
}

export const ROLL_CAGE_CONSTANTS = Object.freeze({
  capacityKg: 250 as const,
  maxParcels: 16 as const,
  tareMassKg: 45,
  gradeHazardThresholdPct: 1.5,
});

export type RollCageLocation =
  | 'truck_bed'
  | 'tail_lift_platform'
  | 'ground_apron'
  | 'dock_transferred';

export interface RollCageParcelItem {
  readonly trackingId: string;
  readonly weightKg: number;
  readonly sizeTier: SizeTier;
  readonly tempTier: TempTier;
  readonly isFragile: boolean;
  readonly integrityPct: number;
}

export interface RollCageContainer {
  readonly cageId: string;
  readonly manifestBarcode: string;
  readonly targetStopId: string;
  readonly brandId: SafeParodyBrandId;
  readonly tempTier: TempTier;
  readonly capacityKg: 250;
  readonly maxParcels: 16;
  readonly wheelBrakeLatched: boolean;
  readonly location: RollCageLocation;
  readonly parcels: readonly RollCageParcelItem[];
  readonly currentMassKg: number;
}

export interface CreateRollCageParams {
  readonly cageId: string;
  readonly manifestBarcode: string;
  readonly targetStopId: string;
  readonly brandId: SafeParodyBrandId;
  readonly tempTier?: TempTier;
  readonly wheelBrakeLatched?: boolean;
  readonly location?: RollCageLocation;
}

export function createRollCage(params: CreateRollCageParams): RollCageContainer {
  return Object.freeze({
    cageId: params.cageId,
    manifestBarcode: params.manifestBarcode,
    targetStopId: params.targetStopId,
    brandId: params.brandId,
    tempTier: params.tempTier ?? 'ambient',
    capacityKg: 250,
    maxParcels: 16,
    wheelBrakeLatched: params.wheelBrakeLatched ?? true,
    location: params.location ?? 'truck_bed',
    parcels: Object.freeze([]),
    currentMassKg: 0,
  });
}

export interface RollCageAddResult {
  readonly ok: boolean;
  readonly errorCode:
    | 'NONE'
    | 'DUPLICATE_PARCEL'
    | 'MAX_16_PARCELS_EXCEEDED'
    | 'MAX_250KG_CAPACITY_EXCEEDED'
    | 'TEMP_TIER_MISMATCH';
  readonly cage: RollCageContainer;
}

export function addParcelToRollCage(
  cage: RollCageContainer,
  parcel: RollCageParcelItem,
): RollCageAddResult {
  if (cage.parcels.some((p) => p.trackingId === parcel.trackingId)) {
    return Object.freeze({ ok: false, errorCode: 'DUPLICATE_PARCEL', cage });
  }
  if (cage.parcels.length >= cage.maxParcels) {
    return Object.freeze({ ok: false, errorCode: 'MAX_16_PARCELS_EXCEEDED', cage });
  }
  if (parcel.tempTier !== cage.tempTier) {
    return Object.freeze({ ok: false, errorCode: 'TEMP_TIER_MISMATCH', cage });
  }
  const nextMass = Number((cage.currentMassKg + parcel.weightKg).toFixed(3));
  if (nextMass > cage.capacityKg) {
    return Object.freeze({ ok: false, errorCode: 'MAX_250KG_CAPACITY_EXCEEDED', cage });
  }

  return Object.freeze({
    ok: true,
    errorCode: 'NONE',
    cage: Object.freeze({
      ...cage,
      parcels: Object.freeze([...cage.parcels, Object.freeze({ ...parcel })]),
      currentMassKg: nextMass,
    }),
  });
}

export function setRollCageWheelBrake(
  cage: RollCageContainer,
  wheelBrakeLatched: boolean,
): RollCageContainer {
  return Object.freeze({
    ...cage,
    wheelBrakeLatched,
  });
}

export function moveRollCageLocation(
  cage: RollCageContainer,
  nextLocation: RollCageLocation,
): RollCageContainer {
  return Object.freeze({
    ...cage,
    location: nextLocation,
  });
}

export interface RollCageGradeHazardEvaluation {
  readonly rollAwayHazard: boolean;
  readonly runawayAccelMps2: number;
  readonly runawaySpeedAfterStepMps: number;
  readonly integrityLossPct: number;
  readonly hudWarningZhTw: string;
  readonly updatedCage: RollCageContainer;
}

export function evaluateRollCageGradeSafety(
  cage: RollCageContainer,
  roadGradePct: number,
  exposureSec: number = 2.0,
): RollCageGradeHazardEvaluation {
  const absGrade = Math.abs(roadGradePct);
  if (
    cage.wheelBrakeLatched ||
    cage.location === 'dock_transferred' ||
    absGrade <= ROLL_CAGE_CONSTANTS.gradeHazardThresholdPct
  ) {
    return Object.freeze({
      rollAwayHazard: false,
      runawayAccelMps2: 0,
      runawaySpeedAfterStepMps: 0,
      integrityLossPct: 0,
      hudWarningZhTw: cage.wheelBrakeLatched
        ? '籠車底輪煞車已鎖定'
        : '平緩地面（坡度 <= 1.5%）',
      updatedCage: cage,
    });
  }

  const g = 9.80665;
  const rollingResistanceGradeEq = 0.008;
  const netSlope = Math.max(0.004, absGrade / 100 - rollingResistanceGradeEq);
  const runawayAccelMps2 = Number((g * netSlope).toFixed(4));
  const dt = Math.max(0, exposureSec);
  const runawaySpeedAfterStepMps = Number((runawayAccelMps2 * dt).toFixed(3));
  const totalGrossMass = ROLL_CAGE_CONSTANTS.tareMassKg + cage.currentMassKg;
  const kineticEnergyJ = 0.5 * totalGrossMass * runawaySpeedAfterStepMps * runawaySpeedAfterStepMps;
  const baseDamage = Math.min(45, Number((6 + kineticEnergyJ * 0.045).toFixed(2)));

  const damagedParcels = Object.freeze(
    cage.parcels.map((p) => {
      const mult = p.isFragile ? 1.65 : 1.0;
      const loss = Math.min(p.integrityPct, Number((baseDamage * mult).toFixed(2)));
      return Object.freeze({
        ...p,
        integrityPct: Number(Math.max(0, p.integrityPct - loss).toFixed(2)),
      });
    }),
  );

  return Object.freeze({
    rollAwayHazard: true,
    runawayAccelMps2,
    runawaySpeedAfterStepMps,
    integrityLossPct: baseDamage,
    hudWarningZhTw: `危險！坡度 ${roadGradePct.toFixed(1)}% 超過 1.5% 且未踩下籠車輪煞，發生滑動溜車！`,
    updatedCage: Object.freeze({
      ...cage,
      parcels: damagedParcels,
    }),
  });
}

export interface BatchDockTransferInput {
  readonly cage: RollCageContainer;
  readonly scannedBarcode: string;
  readonly dockStopId: string;
  readonly turnaroundSec: number;
  readonly outboundReturnParcelIds?: readonly string[];
}

export interface BatchDockTransferResult {
  readonly ok: boolean;
  readonly errorCode:
    | 'NONE'
    | 'CAGE_NOT_ON_GROUND_APRON'
    | 'WHEEL_BRAKE_NOT_LATCHED'
    | 'BARCODE_MISMATCH'
    | 'STOP_ID_MISMATCH';
  readonly transferredParcelCount: number;
  readonly transferredTrackingIds: readonly string[];
  readonly outboundReturnCount: number;
  readonly turnaroundSec: number;
  readonly qualifiesFastTurnaroundBonus: boolean;
  readonly receiptMessageZhTw: string;
  readonly updatedCage: RollCageContainer;
}

export function executeRollCageBatchDockTransfer(
  input: BatchDockTransferInput,
): BatchDockTransferResult {
  if (input.cage.location !== 'ground_apron') {
    return Object.freeze({
      ok: false,
      errorCode: 'CAGE_NOT_ON_GROUND_APRON',
      transferredParcelCount: 0,
      transferredTrackingIds: Object.freeze([]),
      outboundReturnCount: 0,
      turnaroundSec: input.turnaroundSec,
      qualifiesFastTurnaroundBonus: false,
      receiptMessageZhTw: '籠車尚未由升降尾門降至月台地面，無法過刷交接',
      updatedCage: input.cage,
    });
  }

  if (!input.cage.wheelBrakeLatched) {
    return Object.freeze({
      ok: false,
      errorCode: 'WHEEL_BRAKE_NOT_LATCHED',
      transferredParcelCount: 0,
      transferredTrackingIds: Object.freeze([]),
      outboundReturnCount: 0,
      turnaroundSec: input.turnaroundSec,
      qualifiesFastTurnaroundBonus: false,
      receiptMessageZhTw: '請先鎖定籠車腳踏輪煞再執行月台總單過刷',
      updatedCage: input.cage,
    });
  }

  if (input.scannedBarcode !== input.cage.manifestBarcode) {
    return Object.freeze({
      ok: false,
      errorCode: 'BARCODE_MISMATCH',
      transferredParcelCount: 0,
      transferredTrackingIds: Object.freeze([]),
      outboundReturnCount: 0,
      turnaroundSec: input.turnaroundSec,
      qualifiesFastTurnaroundBonus: false,
      receiptMessageZhTw: '籠車總單條碼不符，請確認籠車編號',
      updatedCage: input.cage,
    });
  }

  if (input.dockStopId !== input.cage.targetStopId) {
    return Object.freeze({
      ok: false,
      errorCode: 'STOP_ID_MISMATCH',
      transferredParcelCount: 0,
      transferredTrackingIds: Object.freeze([]),
      outboundReturnCount: 0,
      turnaroundSec: input.turnaroundSec,
      qualifiesFastTurnaroundBonus: false,
      receiptMessageZhTw: '投遞站點錯誤：此籠車非本站點配送清單',
      updatedCage: input.cage,
    });
  }

  const ids = Object.freeze(input.cage.parcels.map((p) => p.trackingId));
  const returnCount = input.outboundReturnParcelIds?.length ?? 0;
  const fastBonus = input.turnaroundSec <= 90;

  return Object.freeze({
    ok: true,
    errorCode: 'NONE',
    transferredParcelCount: ids.length,
    transferredTrackingIds: ids,
    outboundReturnCount: returnCount,
    turnaroundSec: input.turnaroundSec,
    qualifiesFastTurnaroundBonus: fastBonus,
    receiptMessageZhTw: `籠車批次交接完成：進貨 ${ids.length} 件 / 逆物流收回 ${returnCount} 件`,
    updatedCage: Object.freeze({
      ...input.cage,
      location: 'dock_transferred',
    }),
  });
}
