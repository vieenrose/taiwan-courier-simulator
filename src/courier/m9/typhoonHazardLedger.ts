export const CAREER_SCHEMA_V2 = 'tts.courier.career.v2' as const;
export const CAREER_SCHEMA_V3 = 'tts.courier.career.v3' as const;

export const HAZARD_LEDGER_LABELS_ZH = {
  baseFreight: '基本趟次運費',
  hazardAllowance: '颱風天災出勤津貼',
  motcDetourSubsidy: 'MOTC 改道里程補貼',
  cargoDamageDeduction: '強風／豪雨貨損扣款',
  slaPenaltyCharge: '逾時送達違約計列',
  forceMajeureSlaWaiver: '不可抗力 SLA 豁免',
} as const;

export const LEDGER_ACCOUNTS = [
  'acct_dispatch_revenue_pool',
  'acct_typhoon_hazard_fund',
  'acct_motc_detour_fund',
  'acct_cargo_damage_reserve',
  'acct_sla_penalty_clearing',
  'acct_force_majeure_waiver_fund',
  'acct_driver_settlement_payable',
] as const;

export type LedgerAccountId = (typeof LEDGER_ACCOUNTS)[number];

export interface DoubleEntryPosting {
  readonly entryIndex: number;
  readonly labelZh: string;
  readonly debitAccount: LedgerAccountId;
  readonly creditAccount: LedgerAccountId;
  readonly amountTwd: number;
}

export interface HazardLedgerLineItem {
  readonly code:
    | 'base_freight'
    | 'typhoon_hazard_allowance'
    | 'motc_detour_subsidy'
    | 'wind_rain_cargo_damage'
    | 'sla_overtime_charge'
    | 'force_majeure_sla_waiver';
  readonly labelZh: string;
  readonly signedDriverDeltaTwd: number;
}

export interface HazardSettlementInput {
  readonly shiftId: string;
  readonly baseFreightTwd: number;
  readonly typhoonHazardAllowanceTwd: number;
  readonly detourDistanceKm: number;
  readonly motcPerKmRateTwd?: number;
  readonly cargoValueTwd: number;
  readonly windRainDamageRatio01: number;
  readonly rawLateMinutes: number;
  readonly latePenaltyPerMinTwd?: number;
  readonly forceMajeureActive: boolean;
}

export interface HazardSettlementReceipt {
  readonly shiftId: string;
  readonly baseFreightTwd: number;
  readonly hazardAllowanceTwd: number;
  readonly motcDetourSubsidyTwd: number;
  readonly cargoDamageDeductionTwd: number;
  readonly rawSlaPenaltyTwd: number;
  readonly forceMajeureSlaWaiverTwd: number;
  readonly effectiveSlaPenaltyTwd: number;
  readonly netDriverPayoutTwd: number;
  readonly totalDebitsTwd: number;
  readonly totalCreditsTwd: number;
  readonly discrepancy: 0;
  readonly postings: readonly DoubleEntryPosting[];
  readonly lineItems: readonly HazardLedgerLineItem[];
}

export interface CareerColdChainStatsV2 {
  readonly completedNightShifts: number;
  readonly shorePowerPrecoolCount: number;
  readonly zeroExcursionStreak: number;
}

export interface CareerProfilePayloadV2 {
  readonly driverId: string;
  readonly balanceTwd: number;
  readonly completedShifts: number;
  readonly reputationScore: number;
  readonly unlockedVehicles: readonly string[];
  readonly coldChainStats?: CareerColdChainStatsV2;
  readonly customTags?: Readonly<Record<string, string | number | boolean>>;
}

export interface CareerSaveEnvelopeV2 {
  readonly schema: typeof CAREER_SCHEMA_V2;
  readonly checksumFnv1a: string;
  readonly payload: CareerProfilePayloadV2;
}

export interface TyphoonLedgerArchiveEntry {
  readonly shiftId: string;
  readonly netDriverPayoutTwd: number;
  readonly hazardAllowanceTwd: number;
  readonly motcDetourSubsidyTwd: number;
  readonly cargoDamageDeductionTwd: number;
  readonly forceMajeureSlaWaiverTwd: number;
}

export interface CareerProfilePayloadV3 {
  readonly driverId: string;
  readonly balanceTwd: number;
  readonly completedShifts: number;
  readonly reputationScore: number;
  readonly unlockedVehicles: readonly string[];
  readonly coldChainStats: CareerColdChainStatsV2;
  readonly customTags: Readonly<Record<string, string | number | boolean>>;
  readonly typhoonShiftsCompleted: number;
  readonly cumulativeHazardAllowanceTwd: number;
  readonly cumulativeMotcSubsidyTwd: number;
  readonly forceMajeureWaiverCount: number;
  readonly typhoonLedgerHistory: readonly TyphoonLedgerArchiveEntry[];
}

export interface CareerSaveEnvelopeV3 {
  readonly schema: typeof CAREER_SCHEMA_V3;
  readonly checksumFnv1a: string;
  readonly migratedFromSchema: typeof CAREER_SCHEMA_V2 | null;
  readonly payload: CareerProfilePayloadV3;
}

export type SaveLoadStatus = 'ok_v3' | 'migrated_from_v2' | 'recovered_corrupt';

export type CorruptReasonCode =
  | 'none'
  | 'invalid_json'
  | 'non_object_root'
  | 'unsupported_schema'
  | 'checksum_mismatch'
  | 'malformed_payload';

export interface DeserializeCareerResult {
  readonly status: SaveLoadStatus;
  readonly recovered: boolean;
  readonly reasonCode: CorruptReasonCode;
  readonly envelope: CareerSaveEnvelopeV3;
}

function toSafeNonNegInt(value: number, maxCap = 500_000_000): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  const rounded = Math.round(value);
  if (rounded <= 0) {
    return 0;
  }
  return rounded > maxCap ? maxCap : rounded;
}

function toSafeSignedInt(value: number, limit = 1_000_000_000): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  const rounded = Math.round(value);
  if (rounded === 0) {
    return 0;
  }
  if (rounded > limit) {
    return limit;
  }
  if (rounded < -limit) {
    return -limit;
  }
  return rounded;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return value >= 1 ? 1 : value;
}

export function computeFnv1a32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export function computeFnv1aHex(input: string): string {
  return computeFnv1a32(input).toString(16).padStart(8, '0');
}

export function canonicalJsonStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    const parts = value.map((item) => canonicalJsonStringify(item));
    return `[${parts.join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record)
    .filter((k) => record[k] !== undefined)
    .sort();
  const pairs = keys.map((k) => `${JSON.stringify(k)}:${canonicalJsonStringify(record[k])}`);
  return `{${pairs.join(',')}}`;
}

export function settleTyphoonHazardShift(input: HazardSettlementInput): HazardSettlementReceipt {
  const baseFreightTwd = toSafeNonNegInt(input.baseFreightTwd);
  const hazardAllowanceTwd = toSafeNonNegInt(input.typhoonHazardAllowanceTwd);
  const perKmRateTwd = toSafeNonNegInt(input.motcPerKmRateTwd ?? 28, 5000);
  const safeDetourKm = Number.isFinite(input.detourDistanceKm) && input.detourDistanceKm > 0
    ? Math.min(2000, input.detourDistanceKm)
    : 0;
  const motcDetourSubsidyTwd = toSafeNonNegInt(safeDetourKm * perKmRateTwd);

  const safeCargoVal = toSafeNonNegInt(input.cargoValueTwd);
  const damageRatio = clamp01(input.windRainDamageRatio01);
  const cargoDamageDeductionTwd = toSafeNonNegInt(safeCargoVal * damageRatio);

  const lateMins = toSafeNonNegInt(input.rawLateMinutes, 100_000);
  const penaltyRate = toSafeNonNegInt(input.latePenaltyPerMinTwd ?? 25, 10_000);
  const rawSlaPenaltyTwd = toSafeNonNegInt(lateMins * penaltyRate);
  const forceMajeureSlaWaiverTwd = input.forceMajeureActive ? rawSlaPenaltyTwd : 0;
  const effectiveSlaPenaltyTwd = rawSlaPenaltyTwd - forceMajeureSlaWaiverTwd;

  const postings: DoubleEntryPosting[] = [];
  const lineItems: HazardLedgerLineItem[] = [];
  let nextIdx = 0;

  const pushPosting = (
    labelZh: string,
    debitAccount: LedgerAccountId,
    creditAccount: LedgerAccountId,
    amountTwd: number,
  ): void => {
    const cleanAmt = toSafeNonNegInt(amountTwd);
    postings.push({
      entryIndex: nextIdx,
      labelZh,
      debitAccount,
      creditAccount,
      amountTwd: cleanAmt,
    });
    nextIdx += 1;
  };

  pushPosting(
    HAZARD_LEDGER_LABELS_ZH.baseFreight,
    'acct_dispatch_revenue_pool',
    'acct_driver_settlement_payable',
    baseFreightTwd,
  );
  lineItems.push({
    code: 'base_freight',
    labelZh: HAZARD_LEDGER_LABELS_ZH.baseFreight,
    signedDriverDeltaTwd: baseFreightTwd,
  });

  pushPosting(
    HAZARD_LEDGER_LABELS_ZH.hazardAllowance,
    'acct_typhoon_hazard_fund',
    'acct_driver_settlement_payable',
    hazardAllowanceTwd,
  );
  lineItems.push({
    code: 'typhoon_hazard_allowance',
    labelZh: HAZARD_LEDGER_LABELS_ZH.hazardAllowance,
    signedDriverDeltaTwd: hazardAllowanceTwd,
  });

  pushPosting(
    HAZARD_LEDGER_LABELS_ZH.motcDetourSubsidy,
    'acct_motc_detour_fund',
    'acct_driver_settlement_payable',
    motcDetourSubsidyTwd,
  );
  lineItems.push({
    code: 'motc_detour_subsidy',
    labelZh: HAZARD_LEDGER_LABELS_ZH.motcDetourSubsidy,
    signedDriverDeltaTwd: motcDetourSubsidyTwd,
  });

  pushPosting(
    HAZARD_LEDGER_LABELS_ZH.cargoDamageDeduction,
    'acct_driver_settlement_payable',
    'acct_cargo_damage_reserve',
    cargoDamageDeductionTwd,
  );
  lineItems.push({
    code: 'wind_rain_cargo_damage',
    labelZh: HAZARD_LEDGER_LABELS_ZH.cargoDamageDeduction,
    signedDriverDeltaTwd: cargoDamageDeductionTwd === 0 ? 0 : -cargoDamageDeductionTwd,
  });

  pushPosting(
    HAZARD_LEDGER_LABELS_ZH.slaPenaltyCharge,
    'acct_driver_settlement_payable',
    'acct_sla_penalty_clearing',
    rawSlaPenaltyTwd,
  );
  lineItems.push({
    code: 'sla_overtime_charge',
    labelZh: HAZARD_LEDGER_LABELS_ZH.slaPenaltyCharge,
    signedDriverDeltaTwd: rawSlaPenaltyTwd === 0 ? 0 : -rawSlaPenaltyTwd,
  });

  pushPosting(
    HAZARD_LEDGER_LABELS_ZH.forceMajeureSlaWaiver,
    'acct_force_majeure_waiver_fund',
    'acct_driver_settlement_payable',
    forceMajeureSlaWaiverTwd,
  );
  lineItems.push({
    code: 'force_majeure_sla_waiver',
    labelZh: HAZARD_LEDGER_LABELS_ZH.forceMajeureSlaWaiver,
    signedDriverDeltaTwd: forceMajeureSlaWaiverTwd,
  });

  let totalDebitsTwd = 0;
  let totalCreditsTwd = 0;
  let driverPayableFromJournal = 0;

  for (const p of postings) {
    totalDebitsTwd += p.amountTwd;
    totalCreditsTwd += p.amountTwd;
    if (p.creditAccount === 'acct_driver_settlement_payable') {
      driverPayableFromJournal += p.amountTwd;
    }
    if (p.debitAccount === 'acct_driver_settlement_payable') {
      driverPayableFromJournal -= p.amountTwd;
    }
  }

  let lineSumTwd = 0;
  for (const item of lineItems) {
    lineSumTwd += item.signedDriverDeltaTwd;
  }

  const netDriverPayoutTwd =
    baseFreightTwd +
    hazardAllowanceTwd +
    motcDetourSubsidyTwd -
    cargoDamageDeductionTwd -
    effectiveSlaPenaltyTwd;

  const bookDiff =
    Math.abs(totalDebitsTwd - totalCreditsTwd) +
    Math.abs(driverPayableFromJournal - netDriverPayoutTwd) +
    Math.abs(lineSumTwd - netDriverPayoutTwd);

  if (bookDiff !== 0) {
    throw new Error(`Double-entry ledger invariant violation: discrepancy=${bookDiff}`);
  }

  return {
    shiftId: input.shiftId,
    baseFreightTwd,
    hazardAllowanceTwd,
    motcDetourSubsidyTwd,
    cargoDamageDeductionTwd,
    rawSlaPenaltyTwd,
    forceMajeureSlaWaiverTwd,
    effectiveSlaPenaltyTwd,
    netDriverPayoutTwd: netDriverPayoutTwd === 0 ? 0 : netDriverPayoutTwd,
    totalDebitsTwd,
    totalCreditsTwd,
    discrepancy: 0,
    postings,
    lineItems,
  };
}

export function applySettlementToCareerV3(
  profile: CareerProfilePayloadV3,
  receipt: HazardSettlementReceipt,
): CareerProfilePayloadV3 {
  const nextBalance = toSafeSignedInt(profile.balanceTwd + receipt.netDriverPayoutTwd);
  const archiveItem: TyphoonLedgerArchiveEntry = {
    shiftId: receipt.shiftId,
    netDriverPayoutTwd: receipt.netDriverPayoutTwd,
    hazardAllowanceTwd: receipt.hazardAllowanceTwd,
    motcDetourSubsidyTwd: receipt.motcDetourSubsidyTwd,
    cargoDamageDeductionTwd: receipt.cargoDamageDeductionTwd,
    forceMajeureSlaWaiverTwd: receipt.forceMajeureSlaWaiverTwd,
  };

  return {
    ...profile,
    balanceTwd: nextBalance,
    completedShifts: toSafeNonNegInt(profile.completedShifts + 1),
    typhoonShiftsCompleted: toSafeNonNegInt(profile.typhoonShiftsCompleted + 1),
    cumulativeHazardAllowanceTwd: toSafeNonNegInt(
      profile.cumulativeHazardAllowanceTwd + receipt.hazardAllowanceTwd,
    ),
    cumulativeMotcSubsidyTwd: toSafeNonNegInt(
      profile.cumulativeMotcSubsidyTwd + receipt.motcDetourSubsidyTwd,
    ),
    forceMajeureWaiverCount: toSafeNonNegInt(
      profile.forceMajeureWaiverCount + (receipt.forceMajeureSlaWaiverTwd > 0 ? 1 : 0),
    ),
    typhoonLedgerHistory: [...profile.typhoonLedgerHistory, archiveItem],
  };
}

export function createDefaultCareerProfileV3(driverId = 'DRV-TW-DEFAULT'): CareerProfilePayloadV3 {
  return {
    driverId,
    balanceTwd: 0,
    completedShifts: 0,
    reputationScore: 100,
    unlockedVehicles: ['T0', 'T1'],
    coldChainStats: {
      completedNightShifts: 0,
      shorePowerPrecoolCount: 0,
      zeroExcursionStreak: 0,
    },
    customTags: {},
    typhoonShiftsCompleted: 0,
    cumulativeHazardAllowanceTwd: 0,
    cumulativeMotcSubsidyTwd: 0,
    forceMajeureWaiverCount: 0,
    typhoonLedgerHistory: [],
  };
}

function computeEnvelopeChecksum(schema: string, payload: unknown): string {
  const canonical = canonicalJsonStringify({ schema, payload });
  return computeFnv1aHex(canonical);
}

export function createCareerEnvelopeV2(payload: CareerProfilePayloadV2): CareerSaveEnvelopeV2 {
  const checksumFnv1a = computeEnvelopeChecksum(CAREER_SCHEMA_V2, payload);
  return {
    schema: CAREER_SCHEMA_V2,
    checksumFnv1a,
    payload,
  };
}

export function serializeCareerV2(payload: CareerProfilePayloadV2): string {
  return JSON.stringify(createCareerEnvelopeV2(payload));
}

export function createCareerEnvelopeV3(
  payload: CareerProfilePayloadV3,
  migratedFromSchema: typeof CAREER_SCHEMA_V2 | null = null,
): CareerSaveEnvelopeV3 {
  const checksumFnv1a = computeEnvelopeChecksum(CAREER_SCHEMA_V3, payload);
  return {
    schema: CAREER_SCHEMA_V3,
    checksumFnv1a,
    migratedFromSchema,
    payload,
  };
}

export function serializeCareerV3(
  payload: CareerProfilePayloadV3,
  migratedFromSchema: typeof CAREER_SCHEMA_V2 | null = null,
): string {
  return JSON.stringify(createCareerEnvelopeV3(payload, migratedFromSchema));
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function sanitizeCustomTags(
  raw: unknown,
): Readonly<Record<string, string | number | boolean>> {
  if (!isPlainRecord(raw)) {
    return {};
  }
  const clean: Record<string, string | number | boolean> = {};
  for (const key of Object.keys(raw)) {
    const v = raw[key];
    if (
      typeof v === 'string' ||
      (typeof v === 'number' && Number.isFinite(v)) ||
      typeof v === 'boolean'
    ) {
      clean[key] = v;
    }
  }
  return clean;
}

function sanitizeColdChainStats(raw: unknown): CareerColdChainStatsV2 {
  if (!isPlainRecord(raw)) {
    return {
      completedNightShifts: 0,
      shorePowerPrecoolCount: 0,
      zeroExcursionStreak: 0,
    };
  }
  return {
    completedNightShifts:
      typeof raw.completedNightShifts === 'number'
        ? toSafeNonNegInt(raw.completedNightShifts)
        : 0,
    shorePowerPrecoolCount:
      typeof raw.shorePowerPrecoolCount === 'number'
        ? toSafeNonNegInt(raw.shorePowerPrecoolCount)
        : 0,
    zeroExcursionStreak:
      typeof raw.zeroExcursionStreak === 'number'
        ? toSafeNonNegInt(raw.zeroExcursionStreak)
        : 0,
  };
}

export function migrateCareerV2ToV3(v2Envelope: CareerSaveEnvelopeV2): CareerSaveEnvelopeV3 {
  const p = v2Envelope.payload;
  const vehicles = Array.isArray(p.unlockedVehicles)
    ? p.unlockedVehicles.filter((x): x is string => typeof x === 'string')
    : ['T0', 'T1'];

  const migratedPayload: CareerProfilePayloadV3 = {
    driverId: typeof p.driverId === 'string' && p.driverId.length > 0 ? p.driverId : 'DRV-TW-DEFAULT',
    balanceTwd: toSafeSignedInt(p.balanceTwd),
    completedShifts: toSafeNonNegInt(p.completedShifts),
    reputationScore: toSafeNonNegInt(p.reputationScore, 1000),
    unlockedVehicles: vehicles.length > 0 ? vehicles : ['T0'],
    coldChainStats: sanitizeColdChainStats(p.coldChainStats),
    customTags: sanitizeCustomTags(p.customTags),
    typhoonShiftsCompleted: 0,
    cumulativeHazardAllowanceTwd: 0,
    cumulativeMotcSubsidyTwd: 0,
    forceMajeureWaiverCount: 0,
    typhoonLedgerHistory: [],
  };

  return createCareerEnvelopeV3(migratedPayload, CAREER_SCHEMA_V2);
}

function validatePayloadCoreFields(raw: unknown): raw is Record<string, unknown> {
  if (!isPlainRecord(raw)) {
    return false;
  }
  if (typeof raw.driverId !== 'string' || raw.driverId.trim().length === 0) {
    return false;
  }
  if (typeof raw.balanceTwd !== 'number' || !Number.isFinite(raw.balanceTwd)) {
    return false;
  }
  if (
    typeof raw.completedShifts !== 'number' ||
    !Number.isFinite(raw.completedShifts) ||
    raw.completedShifts < 0
  ) {
    return false;
  }
  if (
    typeof raw.reputationScore !== 'number' ||
    !Number.isFinite(raw.reputationScore) ||
    raw.reputationScore < 0
  ) {
    return false;
  }
  if (!Array.isArray(raw.unlockedVehicles)) {
    return false;
  }
  return true;
}

function sanitizeHistoryEntries(raw: unknown): readonly TyphoonLedgerArchiveEntry[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: TyphoonLedgerArchiveEntry[] = [];
  for (const item of raw) {
    if (!isPlainRecord(item) || typeof item.shiftId !== 'string') {
      continue;
    }
    result.push({
      shiftId: item.shiftId,
      netDriverPayoutTwd:
        typeof item.netDriverPayoutTwd === 'number'
          ? toSafeSignedInt(item.netDriverPayoutTwd)
          : 0,
      hazardAllowanceTwd:
        typeof item.hazardAllowanceTwd === 'number'
          ? toSafeNonNegInt(item.hazardAllowanceTwd)
          : 0,
      motcDetourSubsidyTwd:
        typeof item.motcDetourSubsidyTwd === 'number'
          ? toSafeNonNegInt(item.motcDetourSubsidyTwd)
          : 0,
      cargoDamageDeductionTwd:
        typeof item.cargoDamageDeductionTwd === 'number'
          ? toSafeNonNegInt(item.cargoDamageDeductionTwd)
          : 0,
      forceMajeureSlaWaiverTwd:
        typeof item.forceMajeureSlaWaiverTwd === 'number'
          ? toSafeNonNegInt(item.forceMajeureSlaWaiverTwd)
          : 0,
    });
  }
  return result;
}

export function deserializeCareerSave(rawInput: unknown): DeserializeCareerResult {
  const buildRecovery = (
    reasonCode: CorruptReasonCode,
    salvagedDriverId?: string,
  ): DeserializeCareerResult => {
    const safeId =
      typeof salvagedDriverId === 'string' && salvagedDriverId.trim().length > 0
        ? salvagedDriverId.trim()
        : 'DRV-RECOVERED';
    return {
      status: 'recovered_corrupt',
      recovered: true,
      reasonCode,
      envelope: createCareerEnvelopeV3(createDefaultCareerProfileV3(safeId), null),
    };
  };

  let parsed: unknown = rawInput;
  if (typeof rawInput === 'string') {
    try {
      parsed = JSON.parse(rawInput) as unknown;
    } catch {
      return buildRecovery('invalid_json');
    }
  }

  if (!isPlainRecord(parsed)) {
    return buildRecovery('non_object_root');
  }

  const schema = parsed.schema;
  const checksum = parsed.checksumFnv1a;
  const payload = parsed.payload;
  const maybeDriverId =
    isPlainRecord(payload) && typeof payload.driverId === 'string'
      ? payload.driverId
      : undefined;

  if (schema !== CAREER_SCHEMA_V2 && schema !== CAREER_SCHEMA_V3) {
    return buildRecovery('unsupported_schema', maybeDriverId);
  }

  if (!validatePayloadCoreFields(payload)) {
    return buildRecovery('malformed_payload', maybeDriverId);
  }

  if (typeof checksum !== 'string') {
    return buildRecovery('checksum_mismatch', maybeDriverId);
  }

  const expectedChecksum = computeEnvelopeChecksum(schema, payload);
  if (checksum.toLowerCase() !== expectedChecksum.toLowerCase()) {
    return buildRecovery('checksum_mismatch', maybeDriverId);
  }

  if (schema === CAREER_SCHEMA_V2) {
    const v2Env: CareerSaveEnvelopeV2 = {
      schema: CAREER_SCHEMA_V2,
      checksumFnv1a: expectedChecksum,
      payload: payload as unknown as CareerProfilePayloadV2,
    };
    return {
      status: 'migrated_from_v2',
      recovered: false,
      reasonCode: 'none',
      envelope: migrateCareerV2ToV3(v2Env),
    };
  }

  if (
    typeof payload.typhoonShiftsCompleted !== 'number' ||
    !Number.isFinite(payload.typhoonShiftsCompleted) ||
    payload.typhoonShiftsCompleted < 0 ||
    !Array.isArray(payload.typhoonLedgerHistory)
  ) {
    return buildRecovery('malformed_payload', maybeDriverId);
  }

  const rawVehicles = Array.isArray(payload.unlockedVehicles) ? payload.unlockedVehicles : [];
  const cleanVehicles = rawVehicles.filter(
    (v: unknown): v is string => typeof v === 'string',
  );

  const v3Payload: CareerProfilePayloadV3 = {
    driverId: payload.driverId as string,
    balanceTwd: toSafeSignedInt(payload.balanceTwd as number),
    completedShifts: toSafeNonNegInt(payload.completedShifts as number),
    reputationScore: toSafeNonNegInt(payload.reputationScore as number, 1000),
    unlockedVehicles: cleanVehicles.length > 0 ? cleanVehicles : ['T0'],
    coldChainStats: sanitizeColdChainStats(payload.coldChainStats),
    customTags: sanitizeCustomTags(payload.customTags),
    typhoonShiftsCompleted: toSafeNonNegInt(payload.typhoonShiftsCompleted),
    cumulativeHazardAllowanceTwd:
      typeof payload.cumulativeHazardAllowanceTwd === 'number'
        ? toSafeNonNegInt(payload.cumulativeHazardAllowanceTwd)
        : 0,
    cumulativeMotcSubsidyTwd:
      typeof payload.cumulativeMotcSubsidyTwd === 'number'
        ? toSafeNonNegInt(payload.cumulativeMotcSubsidyTwd)
        : 0,
    forceMajeureWaiverCount:
      typeof payload.forceMajeureWaiverCount === 'number'
        ? toSafeNonNegInt(payload.forceMajeureWaiverCount)
        : 0,
    typhoonLedgerHistory: sanitizeHistoryEntries(payload.typhoonLedgerHistory),
  };

  const migratedFrom =
    parsed.migratedFromSchema === CAREER_SCHEMA_V2 ? CAREER_SCHEMA_V2 : null;

  return {
    status: 'ok_v3',
    recovered: false,
    reasonCode: 'none',
    envelope: createCareerEnvelopeV3(v3Payload, migratedFrom),
  };
}
