import type { SafeParodyBrandId } from './eastTaiwanDepots.ts';
import type { ShiftWaveId } from './weatherAndSurgeDirector.ts';

export type StopServiceType =
  | 'DOORSTEP_SIGN'
  | 'COD_CASH'
  | 'SMART_LOCKER'
  | 'CVS_DOCK_ROLLCAGE'
  | 'RETURN_PICKUP';

export type AbsentResolutionAction =
  | 'BUILDING_GUARD_DROP'
  | 'LOCKER_OR_CVS_REDIRECT'
  | 'SCHEDULE_REDELIVERY_WAVE'
  | 'RETURN_TO_DEPOT_HOLD';

export interface CodPouchState {
  readonly collectedCashNtd: number;
  readonly expectedRemittanceNtd: number;
  readonly unremittedShiftCount: number;
  readonly changeFloatNtd: number;
}

export function createInitialCodPouchState(changeFloatNtd = 1000): CodPouchState {
  return {
    collectedCashNtd: 0,
    expectedRemittanceNtd: 0,
    unremittedShiftCount: 0,
    changeFloatNtd: Math.max(0, Math.round(changeFloatNtd)),
  };
}

export function getCodPouchDiscrepancyNtd(pouch: CodPouchState): number {
  return pouch.collectedCashNtd - pouch.expectedRemittanceNtd;
}

export function isPayoutBlockedByCod(pouch: CodPouchState): boolean {
  const discrepancy = getCodPouchDiscrepancyNtd(pouch);
  return pouch.expectedRemittanceNtd > 0 || discrepancy !== 0;
}

export function recordCodCollection(
  pouch: CodPouchState,
  cashAmountNtd: number,
): {
  readonly ok: boolean;
  readonly pouch: CodPouchState;
  readonly errorCode?: 'INVALID_COD_COLLECTION_AMOUNT';
} {
  const rounded = Math.round(cashAmountNtd);
  if (rounded <= 0) {
    return {
      ok: false,
      pouch,
      errorCode: 'INVALID_COD_COLLECTION_AMOUNT',
    };
  }
  return {
    ok: true,
    pouch: {
      ...pouch,
      collectedCashNtd: pouch.collectedCashNtd + rounded,
      expectedRemittanceNtd: pouch.expectedRemittanceNtd + rounded,
    },
  };
}

export interface CodRemittanceReconciliation {
  readonly ok: boolean;
  readonly pouch: CodPouchState;
  readonly remittedAmountNtd: number;
  readonly discrepancyNtd: number;
  readonly payoutBlocked: boolean;
  readonly errorCode?: 'INVALID_COD_REMITTANCE_AMOUNT';
}

export function reconcileCodAtDepot(
  pouch: CodPouchState,
  remittedAmountNtd: number,
): CodRemittanceReconciliation {
  const remitted = Math.round(remittedAmountNtd);
  if (remitted < 0) {
    return {
      ok: false,
      pouch,
      remittedAmountNtd: 0,
      discrepancyNtd: pouch.expectedRemittanceNtd,
      payoutBlocked: isPayoutBlockedByCod(pouch),
      errorCode: 'INVALID_COD_REMITTANCE_AMOUNT',
    };
  }

  const nextExpected = pouch.expectedRemittanceNtd - remitted;
  const nextCollected = Math.max(0, pouch.collectedCashNtd - remitted);
  const nextPouch: CodPouchState = {
    ...pouch,
    collectedCashNtd: nextCollected,
    expectedRemittanceNtd: nextExpected,
    unremittedShiftCount:
      nextExpected === 0 && nextCollected === 0 ? 0 : pouch.unremittedShiftCount,
  };
  const discrepancyNtd = remitted - pouch.expectedRemittanceNtd;

  return {
    ok: true,
    pouch: nextPouch,
    remittedAmountNtd: remitted,
    discrepancyNtd,
    payoutBlocked: isPayoutBlockedByCod(nextPouch),
  };
}

export interface AbsentRecipientInput {
  readonly stopId: string;
  readonly carrierId: SafeParodyBrandId;
  readonly action: AbsentResolutionAction;
  readonly callAttempts: number;
  readonly isGuardedStop: boolean;
  readonly hasSmsConsentToken: boolean;
  readonly baseDeliveryFeeNtd: number;
  readonly currentWave?: ShiftWaveId;
}

export type ScheduledRedeliverySlot =
  | 'AFTERNOON'
  | 'EVENING'
  | 'NEXT_DAY_MORNING';

export interface RedeliveryWaveTicket {
  readonly ticketId: string;
  readonly stopId: string;
  readonly carrierId: SafeParodyBrandId;
  readonly scheduledSlot: ScheduledRedeliverySlot;
}

export type AbsentResolutionErrorCode =
  | 'GUARD_DROP_NOT_ALLOWED_UNGUARDED_STOP'
  | 'REDIRECT_REQUIRES_SMS_CONSENT_TOKEN';

export interface AbsentRecipientResolution {
  readonly ok: boolean;
  readonly errorCode?: AbsentResolutionErrorCode;
  readonly appliedAction?: AbsentResolutionAction;
  readonly unauthorizedSkipPenalty: boolean;
  readonly carrierRepPreserved: boolean;
  readonly reputationDelta: number;
  readonly slaCredit01: number;
  readonly earnedDeliveryFeeNtd: number;
  readonly parcelLeavesVehicle: boolean;
  readonly depotHoldLogged: boolean;
  readonly redeliveryTicket?: RedeliveryWaveTicket;
  readonly summaryZhTw: string;
}

function nextRedeliverySlot(wave: ShiftWaveId | undefined): ScheduledRedeliverySlot {
  if (wave === 'MORNING') {
    return 'AFTERNOON';
  }
  if (wave === 'AFTERNOON') {
    return 'EVENING';
  }
  return 'NEXT_DAY_MORNING';
}

export function resolveAbsentRecipient(
  input: AbsentRecipientInput,
): AbsentRecipientResolution {
  if (input.action === 'BUILDING_GUARD_DROP' && !input.isGuardedStop) {
    return {
      ok: false,
      errorCode: 'GUARD_DROP_NOT_ALLOWED_UNGUARDED_STOP',
      unauthorizedSkipPenalty: false,
      carrierRepPreserved: true,
      reputationDelta: 0,
      slaCredit01: 0,
      earnedDeliveryFeeNtd: 0,
      parcelLeavesVehicle: false,
      depotHoldLogged: false,
      summaryZhTw: '此配送點無大樓管理室警衛代收，無法執行管理室簽收',
    };
  }

  if (input.action === 'LOCKER_OR_CVS_REDIRECT' && !input.hasSmsConsentToken) {
    return {
      ok: false,
      errorCode: 'REDIRECT_REQUIRES_SMS_CONSENT_TOKEN',
      unauthorizedSkipPenalty: false,
      carrierRepPreserved: true,
      reputationDelta: 0,
      slaCredit01: 0,
      earnedDeliveryFeeNtd: 0,
      parcelLeavesVehicle: false,
      depotHoldLogged: false,
      summaryZhTw: '收件人未授權簡訊轉投驗證碼，不得擅自改投智取櫃或超商',
    };
  }

  const sufficientCalls = input.callAttempts >= 2;
  const unauthorizedSkipPenalty = !sufficientCalls;
  const reputationDelta = sufficientCalls ? 0 : -8;
  const slaCredit01 = sufficientCalls ? 1.0 : 0.0;
  const baseFee = Math.max(0, Math.round(input.baseDeliveryFeeNtd));

  switch (input.action) {
    case 'BUILDING_GUARD_DROP': {
      const earned = sufficientCalls ? baseFee : Math.round(baseFee * 0.5);
      return {
        ok: true,
        appliedAction: 'BUILDING_GUARD_DROP',
        unauthorizedSkipPenalty,
        carrierRepPreserved: sufficientCalls,
        reputationDelta,
        slaCredit01,
        earnedDeliveryFeeNtd: earned,
        parcelLeavesVehicle: true,
        depotHoldLogged: false,
        summaryZhTw: sufficientCalls
          ? '已撥打2次以上電話確認不在，完成華廈管理室代收並維持100%商譽'
          : '未滿2次電聯即交管理室代收，觸發未授權略過扣分',
      };
    }
    case 'LOCKER_OR_CVS_REDIRECT': {
      const earned = sufficientCalls ? baseFee : Math.round(baseFee * 0.5);
      return {
        ok: true,
        appliedAction: 'LOCKER_OR_CVS_REDIRECT',
        unauthorizedSkipPenalty,
        carrierRepPreserved: sufficientCalls,
        reputationDelta,
        slaCredit01,
        earnedDeliveryFeeNtd: earned,
        parcelLeavesVehicle: true,
        depotHoldLogged: false,
        summaryZhTw: sufficientCalls
          ? '已憑簡訊授權碼完成鄰近智取櫃或超商轉投，商譽完整保留'
          : '未達電聯次數即轉投智取櫃，計入SLA異常',
      };
    }
    case 'SCHEDULE_REDELIVERY_WAVE': {
      const ticket: RedeliveryWaveTicket = {
        ticketId: `REDEL-${input.stopId}-${nextRedeliverySlot(input.currentWave)}`,
        stopId: input.stopId,
        carrierId: input.carrierId,
        scheduledSlot: nextRedeliverySlot(input.currentWave),
      };
      return {
        ok: true,
        appliedAction: 'SCHEDULE_REDELIVERY_WAVE',
        unauthorizedSkipPenalty,
        carrierRepPreserved: sufficientCalls,
        reputationDelta,
        slaCredit01,
        earnedDeliveryFeeNtd: 0,
        parcelLeavesVehicle: false,
        depotHoldLogged: false,
        redeliveryTicket: ticket,
        summaryZhTw: sufficientCalls
          ? '已完成2次電聯並排入下一波段再配送單，無損車隊商譽'
          : '未滿2次電聯即排再配送，觸發異常略過紀錄',
      };
    }
    case 'RETURN_TO_DEPOT_HOLD': {
      return {
        ok: true,
        appliedAction: 'RETURN_TO_DEPOT_HOLD',
        unauthorizedSkipPenalty,
        carrierRepPreserved: sufficientCalls,
        reputationDelta,
        slaCredit01,
        earnedDeliveryFeeNtd: 0,
        parcelLeavesVehicle: false,
        depotHoldLogged: true,
        summaryZhTw: sufficientCalls
          ? '已滿2次電聯無人應答，帶回營業所留置保管（本單計費歸零但完整保護SLA與商譽）'
          : '未滿2次電聯即退回營業所留置，扣除SLA與商譽',
      };
    }
  }
}

export interface CargoHoldState {
  readonly maxPayloadKg: number;
  readonly maxCargoSlots: number;
  readonly currentWeightKg: number;
  readonly currentUsedSlots: number;
  readonly pickedUpReturnIds: readonly string[];
}

export function createCargoHoldState(params: {
  readonly maxPayloadKg: number;
  readonly maxCargoSlots: number;
  readonly initialWeightKg?: number;
  readonly initialUsedSlots?: number;
}): CargoHoldState {
  return {
    maxPayloadKg: params.maxPayloadKg,
    maxCargoSlots: params.maxCargoSlots,
    currentWeightKg: Math.max(0, Math.round((params.initialWeightKg ?? 0) * 100) / 100),
    currentUsedSlots: Math.max(0, Math.trunc(params.initialUsedSlots ?? 0)),
    pickedUpReturnIds: [],
  };
}

export function releaseDeliveredCargo(
  cargoState: CargoHoldState,
  weightKg: number,
  slotUnits: number,
): CargoHoldState {
  return {
    ...cargoState,
    currentWeightKg: Math.max(
      0,
      Math.round((cargoState.currentWeightKg - Math.max(0, weightKg)) * 100) / 100,
    ),
    currentUsedSlots: Math.max(
      0,
      cargoState.currentUsedSlots - Math.max(0, Math.trunc(slotUnits)),
    ),
  };
}

export interface ReversePickupTicket {
  readonly returnId: string;
  readonly stopId: string;
  readonly carrierId: SafeParodyBrandId;
  readonly itemLabelZhTw: string;
  readonly weightKg: number;
  readonly slotUnits: number;
  readonly expectedBarcode: string;
  readonly scannedBarcode: string;
  readonly pickupFeeNtd: number;
}

export type ReversePickupFailureReason =
  | 'CARGO_FULL'
  | 'BARCODE_MISMATCH'
  | 'DUPLICATE_RETURN_TICKET'
  | 'INVALID_RETURN_DIMENSIONS';

export interface ReversePickupResult {
  readonly ok: boolean;
  readonly reason?: ReversePickupFailureReason;
  readonly cargoState: CargoHoldState;
  readonly barcodeVerified: boolean;
  readonly remainingWeightKg: number;
  readonly remainingSlots: number;
}

export function attemptReversePickup(
  cargoState: CargoHoldState,
  ticket: ReversePickupTicket,
): ReversePickupResult {
  const remainingWeightBefore =
    Math.round((cargoState.maxPayloadKg - cargoState.currentWeightKg) * 100) / 100;
  const remainingSlotsBefore = cargoState.maxCargoSlots - cargoState.currentUsedSlots;

  if (ticket.weightKg <= 0 || ticket.slotUnits <= 0) {
    return {
      ok: false,
      reason: 'INVALID_RETURN_DIMENSIONS',
      cargoState,
      barcodeVerified: false,
      remainingWeightKg: Math.max(0, remainingWeightBefore),
      remainingSlots: Math.max(0, remainingSlotsBefore),
    };
  }

  if (cargoState.pickedUpReturnIds.includes(ticket.returnId)) {
    return {
      ok: false,
      reason: 'DUPLICATE_RETURN_TICKET',
      cargoState,
      barcodeVerified: false,
      remainingWeightKg: Math.max(0, remainingWeightBefore),
      remainingSlots: Math.max(0, remainingSlotsBefore),
    };
  }

  const nextWeight =
    Math.round((cargoState.currentWeightKg + ticket.weightKg) * 100) / 100;
  const nextSlots = cargoState.currentUsedSlots + Math.trunc(ticket.slotUnits);

  if (nextWeight > cargoState.maxPayloadKg || nextSlots > cargoState.maxCargoSlots) {
    return {
      ok: false,
      reason: 'CARGO_FULL',
      cargoState,
      barcodeVerified: false,
      remainingWeightKg: Math.max(0, remainingWeightBefore),
      remainingSlots: Math.max(0, remainingSlotsBefore),
    };
  }

  const expectedClean = ticket.expectedBarcode.trim();
  const scannedClean = ticket.scannedBarcode.trim();
  if (expectedClean.length === 0 || expectedClean !== scannedClean) {
    return {
      ok: false,
      reason: 'BARCODE_MISMATCH',
      cargoState,
      barcodeVerified: false,
      remainingWeightKg: Math.max(0, remainingWeightBefore),
      remainingSlots: Math.max(0, remainingSlotsBefore),
    };
  }

  const updatedCargo: CargoHoldState = {
    ...cargoState,
    currentWeightKg: nextWeight,
    currentUsedSlots: nextSlots,
    pickedUpReturnIds: [...cargoState.pickedUpReturnIds, ticket.returnId],
  };

  return {
    ok: true,
    cargoState: updatedCargo,
    barcodeVerified: true,
    remainingWeightKg: Math.max(
      0,
      Math.round((updatedCargo.maxPayloadKg - updatedCargo.currentWeightKg) * 100) / 100,
    ),
    remainingSlots: Math.max(0, updatedCargo.maxCargoSlots - updatedCargo.currentUsedSlots),
  };
}
