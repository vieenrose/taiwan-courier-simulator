// FILE: src/courier/m18/m18RailFerryShiftLedger.ts
// Milestone 18 (v3.3.0) WP18.1 — Multi-leg rail/ferry shift orchestrator & double-entry NTD economy ledger.
// Pure TypeScript (strict: true, ES2022), zero external/DOM/Node imports, zero-GC hot paths.

export const SHIFT_LEG_TYPE = {
  FERRY_PORT: 0,
  RAIL_LINK: 1,
  HILLTOWN_PRECISION: 2,
  LOCKER_RMA: 3,
  COASTAL_BUS_TURNOUT: 4,
} as const;

export type ShiftLegType = (typeof SHIFT_LEG_TYPE)[keyof typeof SHIFT_LEG_TYPE];

export const LEDGER_BUCKET = {
  INITIAL: 0,
  BASE_FARE: 1,
  SURCHARGES: 2,
  BONUSES: 3,
  FINES: 4,
  REPAIR: 5,
  FUEL: 6,
  BALANCE: 7,
} as const;

export type LedgerBucketIndex = (typeof LEDGER_BUCKET)[keyof typeof LEDGER_BUCKET];

export const CITATION_TYPE = {
  TRA_CROSSING_VIOLATION: 0,
  CURB_RED_LINE: 1,
  FERRY_CUTOFF_PENALTY: 2,
  BUS_TURNOUT_ENCROACHMENT: 3,
  LOCKER_RMA_MISHANDLE: 4,
} as const;

export type CitationType = (typeof CITATION_TYPE)[keyof typeof CITATION_TYPE];

export type ShiftGrade = 'S' | 'A' | 'B' | 'C';

export const DEFAULT_LEG_CAPACITY = 64;
export const DEFAULT_CITATION_CAPACITY = 32;

export interface M18ShiftLedger {
  /**
   * 8-slot integer-NTD accounting buckets:
   * [0: initial, 1: baseFare, 2: surcharges, 3: bonuses, 4: fines, 5: repair, 6: fuel, 7: balance]
   */
  readonly buckets: Int32Array;
  readonly legCapacity: number;
  readonly citationCapacity: number;
  readonly legTypes: Uint8Array;
  readonly legBaseFares: Int32Array;
  readonly legSurcharges: Int32Array;
  readonly legBonuses: Int32Array;
  readonly legFuelDebits: Int32Array;
  readonly legRepairDebits: Int32Array;
  readonly legNetNtd: Int32Array;
  readonly legOnTimeFlags: Uint8Array;
  readonly citationTypes: Uint8Array;
  readonly citationAmounts: Int32Array;
  readonly citationTimestampsMs: Int32Array;
  legCount: number;
  citationCount: number;
  onTimeLegs: number;
  lateLegs: number;
  ferryLegsCompleted: number;
  railLinkLegsCompleted: number;
  hilltownLegsCompleted: number;
  lockerRmaLegsCompleted: number;
  coastalTurnoutLegsCompleted: number;
  finalized: boolean;
  grade: ShiftGrade;
}

export interface M18ShiftSummary {
  readonly grade: ShiftGrade;
  readonly conserved: boolean;
  readonly initialNtd: number;
  readonly baseFareNtd: number;
  readonly surchargesNtd: number;
  readonly bonusesNtd: number;
  readonly finesNtd: number;
  readonly repairNtd: number;
  readonly fuelNtd: number;
  readonly balanceNtd: number;
  readonly netProfitNtd: number;
  readonly legCount: number;
  readonly onTimeLegs: number;
  readonly lateLegs: number;
  readonly onTimeBps: number;
  readonly citationCount: number;
}

const MAX_INT32 = 2147483647;
const MIN_INT32 = -2147483648;

function clampInt32(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  const truncated = Math.trunc(value);
  if (truncated > MAX_INT32) {
    return MAX_INT32;
  }
  if (truncated < MIN_INT32) {
    return MIN_INT32;
  }
  return truncated | 0;
}

function toNonNegativeInt32(value: number): number {
  const clamped = clampInt32(value);
  return clamped < 0 ? 0 : clamped;
}

function isValidLegType(legType: number): legType is ShiftLegType {
  return legType >= SHIFT_LEG_TYPE.FERRY_PORT && legType <= SHIFT_LEG_TYPE.COASTAL_BUS_TURNOUT;
}

function isValidCitationType(citationType: number): citationType is CitationType {
  return (
    citationType >= CITATION_TYPE.TRA_CROSSING_VIOLATION &&
    citationType <= CITATION_TYPE.LOCKER_RMA_MISHANDLE
  );
}

export function createM18ShiftLedger(
  initialBalanceNtd: number,
  legCapacity: number = DEFAULT_LEG_CAPACITY,
  citationCapacity: number = DEFAULT_CITATION_CAPACITY,
): M18ShiftLedger {
  const safeInitial = clampInt32(initialBalanceNtd);
  const safeLegCap = Math.max(1, toNonNegativeInt32(legCapacity));
  const safeCitCap = Math.max(1, toNonNegativeInt32(citationCapacity));

  const buckets = new Int32Array(8);
  buckets[LEDGER_BUCKET.INITIAL] = safeInitial;
  buckets[LEDGER_BUCKET.BALANCE] = safeInitial;

  return {
    buckets,
    legCapacity: safeLegCap,
    citationCapacity: safeCitCap,
    legTypes: new Uint8Array(safeLegCap),
    legBaseFares: new Int32Array(safeLegCap),
    legSurcharges: new Int32Array(safeLegCap),
    legBonuses: new Int32Array(safeLegCap),
    legFuelDebits: new Int32Array(safeLegCap),
    legRepairDebits: new Int32Array(safeLegCap),
    legNetNtd: new Int32Array(safeLegCap),
    legOnTimeFlags: new Uint8Array(safeLegCap),
    citationTypes: new Uint8Array(safeCitCap),
    citationAmounts: new Int32Array(safeCitCap),
    citationTimestampsMs: new Int32Array(safeCitCap),
    legCount: 0,
    citationCount: 0,
    onTimeLegs: 0,
    lateLegs: 0,
    ferryLegsCompleted: 0,
    railLinkLegsCompleted: 0,
    hilltownLegsCompleted: 0,
    lockerRmaLegsCompleted: 0,
    coastalTurnoutLegsCompleted: 0,
    finalized: false,
    grade: 'C',
  };
}

/**
 * Records a completed shift leg settlement in place with zero heap allocations.
 * Returns the assigned leg slot index (>= 0), or -1 if the ledger is finalized, full, or legType is invalid.
 */
export function recordLegSettlement(
  ledger: M18ShiftLedger,
  legType: ShiftLegType,
  baseFareNtd: number,
  surchargeNtd: number,
  bonusNtd: number,
  fuelDebitNtd: number,
  repairDebitNtd: number,
  onTime: boolean,
): number {
  if (ledger.finalized || ledger.legCount >= ledger.legCapacity || !isValidLegType(legType)) {
    return -1;
  }

  const base = toNonNegativeInt32(baseFareNtd);
  const surcharge = toNonNegativeInt32(surchargeNtd);
  const bonus = toNonNegativeInt32(bonusNtd);
  const fuel = toNonNegativeInt32(fuelDebitNtd);
  const repair = toNonNegativeInt32(repairDebitNtd);
  const netDelta = (base + surcharge + bonus - fuel - repair) | 0;

  const idx = ledger.legCount;
  ledger.legTypes[idx] = legType;
  ledger.legBaseFares[idx] = base;
  ledger.legSurcharges[idx] = surcharge;
  ledger.legBonuses[idx] = bonus;
  ledger.legFuelDebits[idx] = fuel;
  ledger.legRepairDebits[idx] = repair;
  ledger.legNetNtd[idx] = netDelta;
  ledger.legOnTimeFlags[idx] = onTime ? 1 : 0;
  ledger.legCount = idx + 1;

  if (onTime) {
    ledger.onTimeLegs += 1;
  } else {
    ledger.lateLegs += 1;
  }

  switch (legType) {
    case SHIFT_LEG_TYPE.FERRY_PORT:
      ledger.ferryLegsCompleted += 1;
      break;
    case SHIFT_LEG_TYPE.RAIL_LINK:
      ledger.railLinkLegsCompleted += 1;
      break;
    case SHIFT_LEG_TYPE.HILLTOWN_PRECISION:
      ledger.hilltownLegsCompleted += 1;
      break;
    case SHIFT_LEG_TYPE.LOCKER_RMA:
      ledger.lockerRmaLegsCompleted += 1;
      break;
    case SHIFT_LEG_TYPE.COASTAL_BUS_TURNOUT:
      ledger.coastalTurnoutLegsCompleted += 1;
      break;
  }

  const b = ledger.buckets;
  b[LEDGER_BUCKET.BASE_FARE] = ((b[LEDGER_BUCKET.BASE_FARE] ?? 0) + base) | 0;
  b[LEDGER_BUCKET.SURCHARGES] = ((b[LEDGER_BUCKET.SURCHARGES] ?? 0) + surcharge) | 0;
  b[LEDGER_BUCKET.BONUSES] = ((b[LEDGER_BUCKET.BONUSES] ?? 0) + bonus) | 0;
  b[LEDGER_BUCKET.FUEL] = ((b[LEDGER_BUCKET.FUEL] ?? 0) + fuel) | 0;
  b[LEDGER_BUCKET.REPAIR] = ((b[LEDGER_BUCKET.REPAIR] ?? 0) + repair) | 0;
  b[LEDGER_BUCKET.BALANCE] = ((b[LEDGER_BUCKET.BALANCE] ?? 0) + netDelta) | 0;

  return idx;
}

/**
 * Records a crossing, curb, cutoff, or RMA citation fine in place with zero heap allocations.
 * Returns the assigned citation slot index (>= 0), or -1 if finalized, full, or invalid.
 */
export function recordCitationDebit(
  ledger: M18ShiftLedger,
  citationType: CitationType,
  fineNtd: number,
  timestampMs: number,
): number {
  if (
    ledger.finalized ||
    ledger.citationCount >= ledger.citationCapacity ||
    !isValidCitationType(citationType)
  ) {
    return -1;
  }

  const fine = toNonNegativeInt32(fineNtd);
  const ts = toNonNegativeInt32(timestampMs);

  const idx = ledger.citationCount;
  ledger.citationTypes[idx] = citationType;
  ledger.citationAmounts[idx] = fine;
  ledger.citationTimestampsMs[idx] = ts;
  ledger.citationCount = idx + 1;

  const b = ledger.buckets;
  b[LEDGER_BUCKET.FINES] = ((b[LEDGER_BUCKET.FINES] ?? 0) + fine) | 0;
  b[LEDGER_BUCKET.BALANCE] = ((b[LEDGER_BUCKET.BALANCE] ?? 0) - fine) | 0;

  return idx;
}

/**
 * Verifies exact integer NTD conservation across both the 8-bucket summary and double-entry leg/citation pools.
 * Zero heap allocations.
 */
export function isM18LedgerConserved(ledger: M18ShiftLedger): boolean {
  const b = ledger.buckets;
  if (b.length !== 8) {
    return false;
  }

  const initial = b[LEDGER_BUCKET.INITIAL] ?? 0;
  const baseFare = b[LEDGER_BUCKET.BASE_FARE] ?? 0;
  const surcharges = b[LEDGER_BUCKET.SURCHARGES] ?? 0;
  const bonuses = b[LEDGER_BUCKET.BONUSES] ?? 0;
  const fines = b[LEDGER_BUCKET.FINES] ?? 0;
  const repair = b[LEDGER_BUCKET.REPAIR] ?? 0;
  const fuel = b[LEDGER_BUCKET.FUEL] ?? 0;
  const balance = b[LEDGER_BUCKET.BALANCE] ?? 0;

  if (
    baseFare < 0 ||
    surcharges < 0 ||
    bonuses < 0 ||
    fines < 0 ||
    repair < 0 ||
    fuel < 0
  ) {
    return false;
  }

  const expectedBalance = initial + baseFare + surcharges + bonuses - fines - repair - fuel;
  if (balance !== expectedBalance) {
    return false;
  }

  if (
    ledger.legCount < 0 ||
    ledger.legCount > ledger.legCapacity ||
    ledger.citationCount < 0 ||
    ledger.citationCount > ledger.citationCapacity ||
    ledger.onTimeLegs + ledger.lateLegs !== ledger.legCount
  ) {
    return false;
  }

  let sumBase = 0;
  let sumSurcharges = 0;
  let sumBonuses = 0;
  let sumFuel = 0;
  let sumRepair = 0;
  let sumOnTime = 0;

  for (let i = 0; i < ledger.legCount; i += 1) {
    const lb = ledger.legBaseFares[i] ?? 0;
    const ls = ledger.legSurcharges[i] ?? 0;
    const lbo = ledger.legBonuses[i] ?? 0;
    const lf = ledger.legFuelDebits[i] ?? 0;
    const lr = ledger.legRepairDebits[i] ?? 0;
    const ln = ledger.legNetNtd[i] ?? 0;

    if (ln !== lb + ls + lbo - lf - lr) {
      return false;
    }

    sumBase += lb;
    sumSurcharges += ls;
    sumBonuses += lbo;
    sumFuel += lf;
    sumRepair += lr;
    if ((ledger.legOnTimeFlags[i] ?? 0) === 1) {
      sumOnTime += 1;
    }
  }

  if (
    sumBase !== baseFare ||
    sumSurcharges !== surcharges ||
    sumBonuses !== bonuses ||
    sumFuel !== fuel ||
    sumRepair !== repair ||
    sumOnTime !== ledger.onTimeLegs
  ) {
    return false;
  }

  let sumFines = 0;
  for (let i = 0; i < ledger.citationCount; i += 1) {
    sumFines += ledger.citationAmounts[i] ?? 0;
  }

  return sumFines === fines;
}

function computeDeterministicGrade(
  legCount: number,
  onTimeBps: number,
  citationCount: number,
  repairNtd: number,
  netProfitNtd: number,
): ShiftGrade {
  if (
    legCount >= 4 &&
    citationCount === 0 &&
    onTimeBps >= 9500 &&
    netProfitNtd >= 2400 &&
    repairNtd === 0
  ) {
    return 'S';
  }
  if (legCount >= 3 && citationCount <= 1 && onTimeBps >= 8000 && netProfitNtd >= 1500) {
    return 'A';
  }
  if (legCount >= 2 && onTimeBps >= 6000 && netProfitNtd >= 600) {
    return 'B';
  }
  return 'C';
}

export function finalizeM18Shift(ledger: M18ShiftLedger): M18ShiftSummary {
  const b = ledger.buckets;
  const initialNtd = b[LEDGER_BUCKET.INITIAL] ?? 0;
  const baseFareNtd = b[LEDGER_BUCKET.BASE_FARE] ?? 0;
  const surchargesNtd = b[LEDGER_BUCKET.SURCHARGES] ?? 0;
  const bonusesNtd = b[LEDGER_BUCKET.BONUSES] ?? 0;
  const finesNtd = b[LEDGER_BUCKET.FINES] ?? 0;
  const repairNtd = b[LEDGER_BUCKET.REPAIR] ?? 0;
  const fuelNtd = b[LEDGER_BUCKET.FUEL] ?? 0;
  const balanceNtd = b[LEDGER_BUCKET.BALANCE] ?? 0;
  const netProfitNtd = balanceNtd - initialNtd;

  const onTimeBps =
    ledger.legCount > 0 ? Math.trunc((ledger.onTimeLegs * 10000) / ledger.legCount) : 0;

  const grade = computeDeterministicGrade(
    ledger.legCount,
    onTimeBps,
    ledger.citationCount,
    repairNtd,
    netProfitNtd,
  );

  ledger.grade = grade;
  ledger.finalized = true;

  return {
    grade,
    conserved: isM18LedgerConserved(ledger),
    initialNtd,
    baseFareNtd,
    surchargesNtd,
    bonusesNtd,
    finesNtd,
    repairNtd,
    fuelNtd,
    balanceNtd,
    netProfitNtd,
    legCount: ledger.legCount,
    onTimeLegs: ledger.onTimeLegs,
    lateLegs: ledger.lateLegs,
    onTimeBps,
    citationCount: ledger.citationCount,
  };
}
