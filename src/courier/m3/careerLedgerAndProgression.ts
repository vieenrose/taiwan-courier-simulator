import type { SafeParodyBrandId } from './eastTaiwanDepots.ts';
import type { ShiftWaveId } from './weatherAndSurgeDirector.ts';

export type DriverRank = 1 | 2 | 3 | 4 | 5;

export const DRIVER_RANK_XP_THRESHOLDS: Readonly<Record<DriverRank, number>> = {
  1: 0,
  2: 300,
  3: 900,
  4: 1900,
  5: 3400,
};

export const DRIVER_RANK_TITLES_ZHTW: Readonly<Record<DriverRank, string>> = {
  1: '見習區段外務士',
  2: '正職都會配送士',
  3: '花東縱谷幹線司機',
  4: '雙溫層冷鏈認證主任',
  5: '東岸聯合營業所督導',
};

export const DEFAULT_MAX_SHIFT_HOURS = 10 as const;
export const COLD_CHAIN_CERT_FEE_NTD = 3200 as const;
export const COLD_CHAIN_CERT_MIN_RANK: DriverRank = 2;

export interface CareerCalendarState {
  readonly dayIndex: number;
  readonly wave: ShiftWaveId;
  readonly hoursWorkedToday: number;
  readonly maxShiftHours: number;
  readonly stamina01: number;
}

export function createInitialCalendarState(
  maxShiftHours: number = DEFAULT_MAX_SHIFT_HOURS,
): CareerCalendarState {
  return {
    dayIndex: 1,
    wave: 'MORNING',
    hoursWorkedToday: 0,
    maxShiftHours,
    stamina01: 1.0,
  };
}

export function checkHoursOfServiceEligibility(
  calendar: CareerCalendarState,
  plannedShiftHours: number,
): {
  readonly allowed: boolean;
  readonly errorCode?: 'HOURS_OF_SERVICE_EXCEEDED' | 'DRIVER_STAMINA_EXHAUSTED';
} {
  if (calendar.stamina01 < 0.15) {
    return {
      allowed: false,
      errorCode: 'DRIVER_STAMINA_EXHAUSTED',
    };
  }
  if (calendar.hoursWorkedToday + plannedShiftHours > calendar.maxShiftHours) {
    return {
      allowed: false,
      errorCode: 'HOURS_OF_SERVICE_EXCEEDED',
    };
  }
  return { allowed: true };
}

export function advanceCareerCalendar(
  calendar: CareerCalendarState,
  workedHours: number,
  staminaDrain01?: number,
): CareerCalendarState {
  const safeHours = Math.max(0, Math.round(workedHours * 100) / 100);
  const drain = staminaDrain01 ?? safeHours * 0.085;

  if (calendar.wave === 'MORNING') {
    return {
      ...calendar,
      wave: 'AFTERNOON',
      hoursWorkedToday: Math.round((calendar.hoursWorkedToday + safeHours) * 100) / 100,
      stamina01: Math.max(0, Math.round((calendar.stamina01 - drain) * 1000) / 1000),
    };
  }

  if (calendar.wave === 'AFTERNOON') {
    return {
      ...calendar,
      wave: 'EVENING',
      hoursWorkedToday: Math.round((calendar.hoursWorkedToday + safeHours) * 100) / 100,
      stamina01: Math.max(0, Math.round((calendar.stamina01 - drain) * 1000) / 1000),
    };
  }

  return {
    ...calendar,
    dayIndex: calendar.dayIndex + 1,
    wave: 'MORNING',
    hoursWorkedToday: 0,
    stamina01: 1.0,
  };
}

export function restUntilNextMorning(calendar: CareerCalendarState): CareerCalendarState {
  return {
    ...calendar,
    dayIndex: calendar.dayIndex + 1,
    wave: 'MORNING',
    hoursWorkedToday: 0,
    stamina01: 1.0,
  };
}

export function resolveDriverRankFromXp(totalXp: number): DriverRank {
  const xp = Math.max(0, Math.trunc(totalXp));
  if (xp >= DRIVER_RANK_XP_THRESHOLDS[5]) {
    return 5;
  }
  if (xp >= DRIVER_RANK_XP_THRESHOLDS[4]) {
    return 4;
  }
  if (xp >= DRIVER_RANK_XP_THRESHOLDS[3]) {
    return 3;
  }
  if (xp >= DRIVER_RANK_XP_THRESHOLDS[2]) {
    return 2;
  }
  return 1;
}

export function formatNtdZhTw(amount: number): string {
  const rounded = Math.round(amount);
  const isNegative = rounded < 0;
  const absStr = String(Math.abs(rounded));

  const groups: string[] = [];
  for (let end = absStr.length; end > 0; end -= 3) {
    const start = Math.max(0, end - 3);
    groups.push(absStr.slice(start, end));
  }
  const formattedDigits = groups.reverse().join(',');
  return isNegative ? `-NT$ ${formattedDigits}` : `NT$ ${formattedDigits}`;
}

export interface ShiftLedgerSettlementInput {
  readonly shiftId: string;
  readonly dayIndex: number;
  readonly wave: ShiftWaveId;
  readonly carrierId: SafeParodyBrandId;
  readonly grossStopPayoutNtd: number;
  readonly slaBonusNtd: number;
  readonly surgeMultiplier: number;
  readonly leaseOrFinanceDeductionNtd: number;
  readonly fuelDeductionNtd: number;
  readonly maintenanceReserveNtd: number;
  readonly curbViolationDeductionNtd: number;
  readonly breachPenaltyDeductionNtd: number;
  readonly codPayoutBlocked: boolean;
  readonly xpEarned: number;
}

export interface ShiftLedgerEntry {
  readonly shiftId: string;
  readonly dayIndex: number;
  readonly wave: ShiftWaveId;
  readonly carrierId: SafeParodyBrandId;
  readonly grossAdjustedPayoutNtd: number;
  readonly leaseOrFinanceDeductionNtd: number;
  readonly fuelDeductionNtd: number;
  readonly maintenanceReserveNtd: number;
  readonly curbViolationDeductionNtd: number;
  readonly breachPenaltyDeductionNtd: number;
  readonly totalDeductionsNtd: number;
  readonly netCalculatedNtd: number;
  readonly disbursedToBankrollNtd: number;
  readonly withheldByCodNtd: number;
  readonly xpEarned: number;
  readonly formattedNetZhTw: string;
}

export interface ShiftSettlementOutcome {
  readonly bankrollNtd: number;
  readonly codHeldPayoutNtd: number;
  readonly totalXp: number;
  readonly driverRank: DriverRank;
  readonly rankedUp: boolean;
  readonly ledgerEntry: ShiftLedgerEntry;
}

export function settleCareerShiftLedger(params: {
  readonly currentBankrollNtd: number;
  readonly currentCodHeldPayoutNtd: number;
  readonly currentXp: number;
  readonly input: ShiftLedgerSettlementInput;
}): ShiftSettlementOutcome {
  const { input } = params;
  const grossAdjustedPayoutNtd =
    Math.round(input.grossStopPayoutNtd * input.surgeMultiplier) + input.slaBonusNtd;
  const totalDeductionsNtd =
    input.leaseOrFinanceDeductionNtd +
    input.fuelDeductionNtd +
    input.maintenanceReserveNtd +
    input.curbViolationDeductionNtd +
    input.breachPenaltyDeductionNtd;

  const netCalculatedNtd = grossAdjustedPayoutNtd - totalDeductionsNtd;

  let disbursedToBankrollNtd: number;
  let withheldByCodNtd: number;
  let nextCodHeldPayoutNtd: number;

  if (input.codPayoutBlocked) {
    if (netCalculatedNtd > 0) {
      disbursedToBankrollNtd = 0;
      withheldByCodNtd = netCalculatedNtd;
      nextCodHeldPayoutNtd = params.currentCodHeldPayoutNtd + netCalculatedNtd;
    } else {
      disbursedToBankrollNtd = netCalculatedNtd;
      withheldByCodNtd = 0;
      nextCodHeldPayoutNtd = params.currentCodHeldPayoutNtd;
    }
  } else {
    disbursedToBankrollNtd = netCalculatedNtd + params.currentCodHeldPayoutNtd;
    withheldByCodNtd = 0;
    nextCodHeldPayoutNtd = 0;
  }

  const prevRank = resolveDriverRankFromXp(params.currentXp);
  const nextXp = Math.max(0, params.currentXp + Math.max(0, Math.trunc(input.xpEarned)));
  const nextRank = resolveDriverRankFromXp(nextXp);

  const ledgerEntry: ShiftLedgerEntry = {
    shiftId: input.shiftId,
    dayIndex: input.dayIndex,
    wave: input.wave,
    carrierId: input.carrierId,
    grossAdjustedPayoutNtd,
    leaseOrFinanceDeductionNtd: input.leaseOrFinanceDeductionNtd,
    fuelDeductionNtd: input.fuelDeductionNtd,
    maintenanceReserveNtd: input.maintenanceReserveNtd,
    curbViolationDeductionNtd: input.curbViolationDeductionNtd,
    breachPenaltyDeductionNtd: input.breachPenaltyDeductionNtd,
    totalDeductionsNtd,
    netCalculatedNtd,
    disbursedToBankrollNtd,
    withheldByCodNtd,
    xpEarned: Math.max(0, Math.trunc(input.xpEarned)),
    formattedNetZhTw: formatNtdZhTw(netCalculatedNtd),
  };

  return {
    bankrollNtd: params.currentBankrollNtd + disbursedToBankrollNtd,
    codHeldPayoutNtd: nextCodHeldPayoutNtd,
    totalXp: nextXp,
    driverRank: nextRank,
    rankedUp: nextRank > prevRank,
    ledgerEntry,
  };
}

export function releaseWithheldPayoutOnCodClear(params: {
  readonly bankrollNtd: number;
  readonly codHeldPayoutNtd: number;
  readonly codStillBlocked: boolean;
}): {
  readonly bankrollNtd: number;
  readonly codHeldPayoutNtd: number;
  readonly releasedNtd: number;
} {
  if (params.codStillBlocked || params.codHeldPayoutNtd <= 0) {
    return {
      bankrollNtd: params.bankrollNtd,
      codHeldPayoutNtd: params.codHeldPayoutNtd,
      releasedNtd: 0,
    };
  }
  return {
    bankrollNtd: params.bankrollNtd + params.codHeldPayoutNtd,
    codHeldPayoutNtd: 0,
    releasedNtd: params.codHeldPayoutNtd,
  };
}

export function issueColdChainCertification(params: {
  readonly driverRank: DriverRank;
  readonly bankrollNtd: number;
  readonly alreadyCertified: boolean;
}): {
  readonly ok: boolean;
  readonly bankrollNtd: number;
  readonly coldChainCertified: boolean;
  readonly errorCode?:
    | 'ALREADY_COLD_CHAIN_CERTIFIED'
    | 'RANK_TOO_LOW_FOR_COLD_CHAIN_CERT'
    | 'INSUFFICIENT_FUNDS_FOR_COLD_CHAIN_CERT';
} {
  if (params.alreadyCertified) {
    return {
      ok: false,
      bankrollNtd: params.bankrollNtd,
      coldChainCertified: true,
      errorCode: 'ALREADY_COLD_CHAIN_CERTIFIED',
    };
  }
  if (params.driverRank < COLD_CHAIN_CERT_MIN_RANK) {
    return {
      ok: false,
      bankrollNtd: params.bankrollNtd,
      coldChainCertified: false,
      errorCode: 'RANK_TOO_LOW_FOR_COLD_CHAIN_CERT',
    };
  }
  if (params.bankrollNtd < COLD_CHAIN_CERT_FEE_NTD) {
    return {
      ok: false,
      bankrollNtd: params.bankrollNtd,
      coldChainCertified: false,
      errorCode: 'INSUFFICIENT_FUNDS_FOR_COLD_CHAIN_CERT',
    };
  }
  return {
    ok: true,
    bankrollNtd: params.bankrollNtd - COLD_CHAIN_CERT_FEE_NTD,
    coldChainCertified: true,
  };
}
