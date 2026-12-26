/**
 * Milestone 16 (v3.1.0) — Persistent Career Garage & Fleet Progression State Machine.
 * Pure TypeScript state, ledger, modifier computation, and strict JSON schema serialization
 * (zero browser storage or runtime I/O calls).
 */

import {
  HEAVY_COE_RIG_COUNT,
  type M16ParodyBrand,
  clamp,
} from './m16ScooterKinematics';
import { type CrosswindVehicleClass } from './m16JinlunCrosswindEngine';

export const M16_GARAGE_SCHEMA_VERSION = 'm16.career-garage.v1' as const;

export type GarageVehicleTierId =
  | 'T0_SCOOTER_125CC'
  | 'T1_FLATBED'
  | 'T2A_DRYBOX'
  | 'T2B_REEFER';

export type GarageUpgradeTrackId =
  | 'WET_GRIP_TIRES'
  | 'TYPHOON_RAIN_GEAR'
  | 'INSULATED_TOPBOX_LINER';

export interface GarageVehicleCatalogEntry {
  readonly tierId: GarageVehicleTierId;
  readonly crosswindClass: CrosswindVehicleClass;
  readonly displayNameZh: string;
  readonly operatorBrand: M16ParodyBrand;
  readonly unlockCostNt: number;
  readonly maxPayloadKg: number;
  readonly allowsCaopuTunnel: boolean;
  readonly allowsNarrowQilouAlley: boolean;
  readonly supportsDeepFreezeMinus18C: boolean;
}

export const M16_GARAGE_VEHICLE_CATALOG: Readonly<
  Record<GarageVehicleTierId, GarageVehicleCatalogEntry>
> = Object.freeze({
  T0_SCOOTER_125CC: Object.freeze({
    tierId: 'T0_SCOOTER_125CC',
    crosswindClass: 'SCOOTER_125CC',
    displayNameZh: '東榮速配 125cc 巷弄機車宅配特仕',
    operatorBrand: '東榮速配',
    unlockCostNt: 0,
    maxPayloadKg: 80.0,
    allowsCaopuTunnel: false,
    allowsNarrowQilouAlley: true,
    supportsDeepFreezeMinus18C: false,
  }),
  T1_FLATBED: Object.freeze({
    tierId: 'T1_FLATBED',
    crosswindClass: 'TRUCK_T1_FLATBED',
    displayNameZh: '東華郵務 1.5T 帆布木欄發財車',
    operatorBrand: '東華郵務',
    unlockCostNt: 18000,
    maxPayloadKg: 850.0,
    allowsCaopuTunnel: true,
    allowsNarrowQilouAlley: false,
    supportsDeepFreezeMinus18C: false,
  }),
  T2A_DRYBOX: Object.freeze({
    tierId: 'T2A_DRYBOX',
    crosswindClass: 'TRUCK_T2A_DRYBOX',
    displayNameZh: '東榮貨運 常溫 3.5T 鋁廂宅配車',
    operatorBrand: '東榮貨運',
    unlockCostNt: 45000,
    maxPayloadKg: 1450.0,
    allowsCaopuTunnel: true,
    allowsNarrowQilouAlley: false,
    supportsDeepFreezeMinus18C: false,
  }),
  T2B_REEFER: Object.freeze({
    tierId: 'T2B_REEFER',
    crosswindClass: 'TRUCK_T2B_REEFER',
    displayNameZh: '山貓宅急送 極凍冷鏈 3.5T 雙溫層冷凍車',
    operatorBrand: '山貓宅急送',
    unlockCostNt: 78000,
    maxPayloadKg: 1380.0,
    allowsCaopuTunnel: true,
    allowsNarrowQilouAlley: false,
    supportsDeepFreezeMinus18C: true,
  }),
});

export const GARAGE_VEHICLE_TIER_ORDER: readonly GarageVehicleTierId[] = Object.freeze([
  'T0_SCOOTER_125CC',
  'T1_FLATBED',
  'T2A_DRYBOX',
  'T2B_REEFER',
] as const);

export const GARAGE_UPGRADE_TRACK_ORDER: readonly GarageUpgradeTrackId[] = Object.freeze([
  'WET_GRIP_TIRES',
  'TYPHOON_RAIN_GEAR',
  'INSULATED_TOPBOX_LINER',
] as const);

export const MAX_GARAGE_UPGRADE_LEVEL = 3 as const;

export interface GarageUpgradeCatalogEntry {
  readonly trackId: GarageUpgradeTrackId;
  readonly titleZh: string;
  readonly levelCostsNt: readonly [number, number, number, number];
}

export const M16_GARAGE_UPGRADE_CATALOG: Readonly<
  Record<GarageUpgradeTrackId, GarageUpgradeCatalogEntry>
> = Object.freeze({
  WET_GRIP_TIRES: Object.freeze({
    trackId: 'WET_GRIP_TIRES',
    titleZh: '南迴排水強化矽膠晴雨胎組',
    levelCostsNt: Object.freeze([0, 3200, 6800, 11500] as const),
  }),
  TYPHOON_RAIN_GEAR: Object.freeze({
    trackId: 'TYPHOON_RAIN_GEAR',
    titleZh: '防霧撥水鏡片與抗颱兩件式雨衣',
    levelCostsNt: Object.freeze([0, 2400, 5200, 8800] as const),
  }),
  INSULATED_TOPBOX_LINER: Object.freeze({
    trackId: 'INSULATED_TOPBOX_LINER',
    titleZh: '宅配後箱真空斷熱保冷內膽',
    levelCostsNt: Object.freeze([0, 2800, 6000, 9600] as const),
  }),
});

export type GarageActionErrorCode =
  | 'NONE'
  | 'INVALID_AMOUNT_NT'
  | 'DUPLICATE_SHIFT_ID'
  | 'INSUFFICIENT_FUNDS_NT'
  | 'ALREADY_UNLOCKED'
  | 'VEHICLE_LOCKED'
  | 'MAX_UPGRADE_LEVEL_REACHED';

export interface GarageTransactionResult {
  readonly ok: boolean;
  readonly error: GarageActionErrorCode;
  readonly balanceNt: number;
}

export interface ActiveGarageModifiers {
  readonly activeVehicleTier: GarageVehicleTierId;
  readonly crosswindClass: CrosswindVehicleClass;
  readonly wetTireGripBonusMu: number;
  readonly visorAntiFogBonus01: number;
  readonly insulatedLinerLevel: number;
  readonly topBoxHeatLeakMultiplier: number;
  readonly allowsCaopuTunnel: boolean;
  readonly allowsNarrowQilouAlley: boolean;
  readonly maxPayloadKg: number;
}

export interface CareerGarageState {
  readonly schemaVersion: typeof M16_GARAGE_SCHEMA_VERSION;
  readonly initialBalanceNt: number;
  totalCreditsNt: number;
  totalDebitsNt: number;
  finesDebitedNt: number;
  balanceNt: number;
  careerXp: number;
  activeVehicleTier: GarageVehicleTierId;
  readonly unlockedTiers: Set<GarageVehicleTierId>;
  readonly upgradeLevels: Record<GarageUpgradeTrackId, number>;
  readonly creditedShiftIds: Set<string>;
}

export function createCareerGarageState(initialBalanceNt: number = 0): CareerGarageState {
  const safeInit =
    Number.isFinite(initialBalanceNt) && initialBalanceNt >= 0
      ? Math.trunc(initialBalanceNt)
      : 0;
  return {
    schemaVersion: M16_GARAGE_SCHEMA_VERSION,
    initialBalanceNt: safeInit,
    totalCreditsNt: 0,
    totalDebitsNt: 0,
    finesDebitedNt: 0,
    balanceNt: safeInit,
    careerXp: 0,
    activeVehicleTier: 'T0_SCOOTER_125CC',
    unlockedTiers: new Set<GarageVehicleTierId>(['T0_SCOOTER_125CC']),
    upgradeLevels: {
      WET_GRIP_TIRES: 0,
      TYPHOON_RAIN_GEAR: 0,
      INSULATED_TOPBOX_LINER: 0,
    },
    creditedShiftIds: new Set<string>(),
  };
}

export function creditVerifiedShiftPayout(
  state: CareerGarageState,
  shiftId: string,
  payoutNt: number,
  xpEarned: number = 0,
): GarageTransactionResult {
  const trimmedId = shiftId.trim();
  if (
    trimmedId.length === 0 ||
    !Number.isFinite(payoutNt) ||
    Math.trunc(payoutNt) <= 0 ||
    Math.trunc(payoutNt) !== payoutNt
  ) {
    return { ok: false, error: 'INVALID_AMOUNT_NT', balanceNt: state.balanceNt };
  }
  if (state.creditedShiftIds.has(trimmedId)) {
    return { ok: false, error: 'DUPLICATE_SHIFT_ID', balanceNt: state.balanceNt };
  }
  state.creditedShiftIds.add(trimmedId);
  state.totalCreditsNt += payoutNt;
  state.balanceNt += payoutNt;
  if (Number.isFinite(xpEarned) && xpEarned > 0) {
    state.careerXp += Math.trunc(xpEarned);
  }
  return { ok: true, error: 'NONE', balanceNt: state.balanceNt };
}

export function debitTrafficFine(
  state: CareerGarageState,
  fineNt: number,
): GarageTransactionResult {
  if (!Number.isFinite(fineNt) || Math.trunc(fineNt) <= 0 || Math.trunc(fineNt) !== fineNt) {
    return { ok: false, error: 'INVALID_AMOUNT_NT', balanceNt: state.balanceNt };
  }
  const appliedDebit = Math.min(state.balanceNt, fineNt);
  state.totalDebitsNt += appliedDebit;
  state.finesDebitedNt += appliedDebit;
  state.balanceNt -= appliedDebit;
  return { ok: true, error: 'NONE', balanceNt: state.balanceNt };
}

export function unlockGarageVehicle(
  state: CareerGarageState,
  tierId: GarageVehicleTierId,
): GarageTransactionResult {
  if (state.unlockedTiers.has(tierId)) {
    return { ok: false, error: 'ALREADY_UNLOCKED', balanceNt: state.balanceNt };
  }
  const spec = M16_GARAGE_VEHICLE_CATALOG[tierId];
  if (state.balanceNt < spec.unlockCostNt) {
    return { ok: false, error: 'INSUFFICIENT_FUNDS_NT', balanceNt: state.balanceNt };
  }
  state.unlockedTiers.add(tierId);
  state.totalDebitsNt += spec.unlockCostNt;
  state.balanceNt -= spec.unlockCostNt;
  return { ok: true, error: 'NONE', balanceNt: state.balanceNt };
}

export function selectActiveGarageVehicle(
  state: CareerGarageState,
  tierId: GarageVehicleTierId,
): GarageTransactionResult {
  if (!state.unlockedTiers.has(tierId)) {
    return { ok: false, error: 'VEHICLE_LOCKED', balanceNt: state.balanceNt };
  }
  state.activeVehicleTier = tierId;
  return { ok: true, error: 'NONE', balanceNt: state.balanceNt };
}

export function purchaseGarageUpgrade(
  state: CareerGarageState,
  trackId: GarageUpgradeTrackId,
): GarageTransactionResult {
  const curLevel = state.upgradeLevels[trackId];
  if (curLevel >= MAX_GARAGE_UPGRADE_LEVEL) {
    return { ok: false, error: 'MAX_UPGRADE_LEVEL_REACHED', balanceNt: state.balanceNt };
  }
  const nextLevel = curLevel + 1;
  const catalog = M16_GARAGE_UPGRADE_CATALOG[trackId];
  const costNt = catalog.levelCostsNt[nextLevel] ?? 0;
  if (state.balanceNt < costNt) {
    return { ok: false, error: 'INSUFFICIENT_FUNDS_NT', balanceNt: state.balanceNt };
  }
  state.upgradeLevels[trackId] = nextLevel;
  state.totalDebitsNt += costNt;
  state.balanceNt -= costNt;
  return { ok: true, error: 'NONE', balanceNt: state.balanceNt };
}

export function computeActiveGarageModifiers(
  state: CareerGarageState,
): ActiveGarageModifiers {
  const veh = M16_GARAGE_VEHICLE_CATALOG[state.activeVehicleTier];
  const tireLvl = clamp(state.upgradeLevels.WET_GRIP_TIRES, 0, MAX_GARAGE_UPGRADE_LEVEL);
  const rainLvl = clamp(state.upgradeLevels.TYPHOON_RAIN_GEAR, 0, MAX_GARAGE_UPGRADE_LEVEL);
  const linerLvl = clamp(state.upgradeLevels.INSULATED_TOPBOX_LINER, 0, MAX_GARAGE_UPGRADE_LEVEL);

  return {
    activeVehicleTier: state.activeVehicleTier,
    crosswindClass: veh.crosswindClass,
    wetTireGripBonusMu: Number((tireLvl * 0.03).toFixed(4)),
    visorAntiFogBonus01: Number((rainLvl * 0.25).toFixed(4)),
    insulatedLinerLevel: linerLvl,
    topBoxHeatLeakMultiplier: Number((1.0 - linerLvl * 0.16).toFixed(4)),
    allowsCaopuTunnel: veh.allowsCaopuTunnel,
    allowsNarrowQilouAlley: veh.allowsNarrowQilouAlley,
    maxPayloadKg: veh.maxPayloadKg,
  };
}

export interface GarageLedgerAudit {
  readonly conserved: boolean;
  readonly heavyCoeRigCount: typeof HEAVY_COE_RIG_COUNT;
  readonly startPlusCreditsMinusDebitsNt: number;
  readonly balanceNt: number;
  readonly accountedPurchaseAndFineDebitsNt: number;
  readonly totalDebitsNt: number;
}

export function computeAccountedGarageDebitsNt(state: CareerGarageState): number {
  let vehicleCostSum = 0;
  for (const tier of state.unlockedTiers) {
    vehicleCostSum += M16_GARAGE_VEHICLE_CATALOG[tier].unlockCostNt;
  }

  let upgradeCostSum = 0;
  for (const track of GARAGE_UPGRADE_TRACK_ORDER) {
    const level = state.upgradeLevels[track];
    const costs = M16_GARAGE_UPGRADE_CATALOG[track].levelCostsNt;
    for (let lv = 1; lv <= level; lv += 1) {
      upgradeCostSum += costs[lv] ?? 0;
    }
  }

  return vehicleCostSum + upgradeCostSum + state.finesDebitedNt;
}

export function auditGarageLedgerConservation(
  state: CareerGarageState,
): GarageLedgerAudit {
  const expectedBalance = state.initialBalanceNt + state.totalCreditsNt - state.totalDebitsNt;
  const accountedDebits = computeAccountedGarageDebitsNt(state);
  const conserved =
    expectedBalance === state.balanceNt &&
    accountedDebits === state.totalDebitsNt &&
    state.balanceNt >= 0 &&
    state.unlockedTiers.has('T0_SCOOTER_125CC') &&
    state.unlockedTiers.has(state.activeVehicleTier);

  return {
    conserved,
    heavyCoeRigCount: HEAVY_COE_RIG_COUNT,
    startPlusCreditsMinusDebitsNt: expectedBalance,
    balanceNt: state.balanceNt,
    accountedPurchaseAndFineDebitsNt: accountedDebits,
    totalDebitsNt: state.totalDebitsNt,
  };
}

export interface SerializedCareerGaragePayload {
  readonly schemaVersion: string;
  readonly initialBalanceNt: number;
  readonly totalCreditsNt: number;
  readonly totalDebitsNt: number;
  readonly finesDebitedNt: number;
  readonly balanceNt: number;
  readonly careerXp: number;
  readonly activeVehicleTier: GarageVehicleTierId;
  readonly unlockedTiers: readonly GarageVehicleTierId[];
  readonly upgradeLevels: Readonly<Record<GarageUpgradeTrackId, number>>;
  readonly creditedShiftIds: readonly string[];
}

export function serializeGarageState(state: CareerGarageState): string {
  const orderedUnlocked: GarageVehicleTierId[] = [];
  for (const tier of GARAGE_VEHICLE_TIER_ORDER) {
    if (state.unlockedTiers.has(tier)) {
      orderedUnlocked.push(tier);
    }
  }
  const orderedShiftIds = Array.from(state.creditedShiftIds).sort();
  const payload: SerializedCareerGaragePayload = {
    schemaVersion: M16_GARAGE_SCHEMA_VERSION,
    initialBalanceNt: state.initialBalanceNt,
    totalCreditsNt: state.totalCreditsNt,
    totalDebitsNt: state.totalDebitsNt,
    finesDebitedNt: state.finesDebitedNt,
    balanceNt: state.balanceNt,
    careerXp: state.careerXp,
    activeVehicleTier: state.activeVehicleTier,
    unlockedTiers: orderedUnlocked,
    upgradeLevels: {
      WET_GRIP_TIRES: state.upgradeLevels.WET_GRIP_TIRES,
      TYPHOON_RAIN_GEAR: state.upgradeLevels.TYPHOON_RAIN_GEAR,
      INSULATED_TOPBOX_LINER: state.upgradeLevels.INSULATED_TOPBOX_LINER,
    },
    creditedShiftIds: orderedShiftIds,
  };
  return JSON.stringify(payload);
}

export type GarageDeserializeError =
  | 'NONE'
  | 'MALFORMED_JSON'
  | 'UNSUPPORTED_SCHEMA_VERSION'
  | 'INVALID_NUMERIC_FIELD'
  | 'INVALID_VEHICLE_TIER'
  | 'STARTER_SCOOTER_MISSING'
  | 'ACTIVE_VEHICLE_NOT_UNLOCKED'
  | 'INVALID_UPGRADE_LEVEL'
  | 'INVALID_SHIFT_IDS'
  | 'LEDGER_CONSERVATION_MISMATCH';

export interface GarageDeserializeResult {
  readonly ok: boolean;
  readonly error: GarageDeserializeError;
  readonly state: CareerGarageState | null;
}

function isNonNegSafeInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && Number.isSafeInteger(v) && v >= 0;
}

function isValidVehicleTier(v: unknown): v is GarageVehicleTierId {
  return (
    v === 'T0_SCOOTER_125CC' ||
    v === 'T1_FLATBED' ||
    v === 'T2A_DRYBOX' ||
    v === 'T2B_REEFER'
  );
}

export function deserializeGarageState(rawJson: string): GarageDeserializeResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'MALFORMED_JSON', state: null };
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, error: 'MALFORMED_JSON', state: null };
  }

  const rec = parsed as Record<string, unknown>;
  if (rec['schemaVersion'] !== M16_GARAGE_SCHEMA_VERSION) {
    return { ok: false, error: 'UNSUPPORTED_SCHEMA_VERSION', state: null };
  }

  const initialBalanceNt = rec['initialBalanceNt'];
  const totalCreditsNt = rec['totalCreditsNt'];
  const totalDebitsNt = rec['totalDebitsNt'];
  const finesDebitedNt = rec['finesDebitedNt'];
  const balanceNt = rec['balanceNt'];
  const careerXp = rec['careerXp'];

  if (
    !isNonNegSafeInt(initialBalanceNt) ||
    !isNonNegSafeInt(totalCreditsNt) ||
    !isNonNegSafeInt(totalDebitsNt) ||
    !isNonNegSafeInt(finesDebitedNt) ||
    !isNonNegSafeInt(balanceNt) ||
    !isNonNegSafeInt(careerXp)
  ) {
    return { ok: false, error: 'INVALID_NUMERIC_FIELD', state: null };
  }

  const activeTier = rec['activeVehicleTier'];
  if (!isValidVehicleTier(activeTier)) {
    return { ok: false, error: 'INVALID_VEHICLE_TIER', state: null };
  }

  const rawUnlocked = rec['unlockedTiers'];
  if (!Array.isArray(rawUnlocked)) {
    return { ok: false, error: 'INVALID_VEHICLE_TIER', state: null };
  }
  const unlockedSet = new Set<GarageVehicleTierId>();
  for (const item of rawUnlocked) {
    if (!isValidVehicleTier(item)) {
      return { ok: false, error: 'INVALID_VEHICLE_TIER', state: null };
    }
    unlockedSet.add(item);
  }
  if (!unlockedSet.has('T0_SCOOTER_125CC')) {
    return { ok: false, error: 'STARTER_SCOOTER_MISSING', state: null };
  }
  if (!unlockedSet.has(activeTier)) {
    return { ok: false, error: 'ACTIVE_VEHICLE_NOT_UNLOCKED', state: null };
  }

  const rawUpgrades = rec['upgradeLevels'];
  if (typeof rawUpgrades !== 'object' || rawUpgrades === null || Array.isArray(rawUpgrades)) {
    return { ok: false, error: 'INVALID_UPGRADE_LEVEL', state: null };
  }
  const upgObj = rawUpgrades as Record<string, unknown>;
  const tireLvl = upgObj['WET_GRIP_TIRES'];
  const rainLvl = upgObj['TYPHOON_RAIN_GEAR'];
  const linerLvl = upgObj['INSULATED_TOPBOX_LINER'];
  if (
    !isNonNegSafeInt(tireLvl) ||
    tireLvl > MAX_GARAGE_UPGRADE_LEVEL ||
    !isNonNegSafeInt(rainLvl) ||
    rainLvl > MAX_GARAGE_UPGRADE_LEVEL ||
    !isNonNegSafeInt(linerLvl) ||
    linerLvl > MAX_GARAGE_UPGRADE_LEVEL
  ) {
    return { ok: false, error: 'INVALID_UPGRADE_LEVEL', state: null };
  }

  const rawShifts = rec['creditedShiftIds'];
  if (!Array.isArray(rawShifts)) {
    return { ok: false, error: 'INVALID_SHIFT_IDS', state: null };
  }
  const shiftSet = new Set<string>();
  for (const sid of rawShifts) {
    if (typeof sid !== 'string' || sid.trim().length === 0) {
      return { ok: false, error: 'INVALID_SHIFT_IDS', state: null };
    }
    shiftSet.add(sid.trim());
  }

  const restored: CareerGarageState = {
    schemaVersion: M16_GARAGE_SCHEMA_VERSION,
    initialBalanceNt,
    totalCreditsNt,
    totalDebitsNt,
    finesDebitedNt,
    balanceNt,
    careerXp,
    activeVehicleTier: activeTier,
    unlockedTiers: unlockedSet,
    upgradeLevels: {
      WET_GRIP_TIRES: tireLvl,
      TYPHOON_RAIN_GEAR: rainLvl,
      INSULATED_TOPBOX_LINER: linerLvl,
    },
    creditedShiftIds: shiftSet,
  };

  const audit = auditGarageLedgerConservation(restored);
  if (!audit.conserved) {
    return { ok: false, error: 'LEDGER_CONSERVATION_MISMATCH', state: null };
  }

  return { ok: true, error: 'NONE', state: restored };
}
