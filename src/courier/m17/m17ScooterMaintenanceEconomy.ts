// FILE: src/courier/m17/m17ScooterMaintenanceEconomy.ts

export const T0_SCOOTER_MODEL_ID = "T0_SCOOTER_125CC" as const;

export const LEGAL_MIN_REAR_TREAD_MM = 0.8;
export const WARNING_REAR_TREAD_MM = 1.6;
export const NEW_REAR_TREAD_MM = 5.5;

export const NEW_BRAKE_PAD_MM = 4.5;
export const WARNING_BRAKE_PAD_MM = 1.5;
export const MIN_BRAKE_PAD_MM = 0.5;

export const NEW_CVT_BELT_HEALTH = 1.0;
export const WARNING_CVT_BELT_HEALTH = 0.25;

export const NEW_LINER_INTEGRITY = 1.0;
export const WARNING_LINER_INTEGRITY = 0.3;

export const T0_FUEL_TANK_LITERS = 6.0;
export const LOW_FUEL_LITERS = 1.1;
export const DEFAULT_FUEL_92_PRICE_NTD = 29.5;
export const BASE_FUEL_ECONOMY_KM_PER_L = 42.0;
export const MAX_SCOOTER_LOAD_KG = 65.0;
export const MAX_SCOOTER_SPEED_MPS = 26.0;

export const MAINTENANCE_ALERT_NONE = 0;
export const MAINTENANCE_ALERT_LOW_FUEL = 1 << 0;
export const MAINTENANCE_ALERT_OUT_OF_FUEL = 1 << 1;
export const MAINTENANCE_ALERT_TIRE_WARNING = 1 << 2;
export const MAINTENANCE_ALERT_TIRE_ILLEGAL = 1 << 3;
export const MAINTENANCE_ALERT_CVT_WORN = 1 << 4;
export const MAINTENANCE_ALERT_BRAKE_WORN = 1 << 5;
export const MAINTENANCE_ALERT_LINER_WORN = 1 << 6;

export const COMPONENT_CVT_BELT = 0;
export const COMPONENT_REAR_TIRE = 1;
export const COMPONENT_BRAKE_PADS = 2;
export const COMPONENT_THERMAL_LINER = 3;
export type MaintenanceComponentId = 0 | 1 | 2 | 3;

export const LINER_TIER_STANDARD = 0;
export const LINER_TIER_DUAL_ZONE_PRO = 1;
export type ThermalLinerTier = 0 | 1;

export const LEDGER_TX_INCOME = 1;
export const LEDGER_TX_FUEL_92 = 2;
export const LEDGER_TX_SERVICE_CVT = 3;
export const LEDGER_TX_SERVICE_TIRE = 4;
export const LEDGER_TX_SERVICE_BRAKE = 5;
export const LEDGER_TX_SERVICE_LINER = 6;
export const LEDGER_TX_UPGRADE_DUAL_ZONE = 7;
export const LEDGER_TX_SAFETY_FINE = 8;
export type LedgerTxCode = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export const METRIC_ODOMETER_KM = 0;
export const METRIC_CVT_HEALTH = 1;
export const METRIC_REAR_TREAD_MM = 2;
export const METRIC_BRAKE_PAD_MM = 3;
export const METRIC_FUEL_LITERS = 4;
export const METRIC_LINER_INTEGRITY = 5;
export const METRIC_WET_GRIP_FACTOR = 6;
export const METRIC_BRAKING_FACTOR = 7;
export const METRIC_CVT_EFFICIENCY = 8;
export const METRIC_THERMAL_RETENTION = 9;
export const METRIC_LAST_FUEL_BURN_L = 10;
export const METRIC_TOTAL_FUEL_BURNED_L = 11;
export const METRIC_COUNT = 12;

export const ACCOUNT_INITIAL_NTD = 0;
export const ACCOUNT_BALANCE_NTD = 1;
export const ACCOUNT_INCOME_NTD = 2;
export const ACCOUNT_MAINT_SPEND_NTD = 3;
export const ACCOUNT_FUEL_SPEND_NTD = 4;
export const ACCOUNT_UPGRADE_SPEND_NTD = 5;
export const ACCOUNT_FINE_SPEND_NTD = 6;
export const ACCOUNT_COUNT = 7;

export const SERVICE_COST_NTD: Readonly<Int32Array> = new Int32Array([
  1350,
  1480,
  680,
  920,
]);

export const DUAL_ZONE_LINER_UPGRADE_COST_NTD = 2850;
export const ILLEGAL_TREAD_FINE_NTD = 1200;

export const COMPONENT_LABELS_ZH_TW: readonly string[] = [
  "CVT 傳動皮帶",
  "後輪晴雨胎（法定胎紋下限 0.8 mm）",
  "前後煞車來令片",
  "雙溫層保溫後箱內襯",
];

export const ALERT_LABELS_ZH_TW: readonly string[] = [
  "92 無鉛汽油油量偏低，請儘速加油",
  "92 無鉛汽油已耗盡，車輛無法繼續行駛",
  "後輪胎紋低於 1.6 mm 警戒值，雨天抓地力下降",
  "後輪胎紋低於 0.8 mm 法定下限，禁止出車並有開罰風險",
  "CVT 傳動皮帶磨耗嚴重，加速打滑且油耗上升",
  "煞車來令片偏薄，濕滑路面制動距離拉長",
  "保溫後箱內襯氣密老化，冷鏈保溫效能衰退",
];

export const LEDGER_CAPACITY = 128;

export interface ScooterMaintenanceConfig {
  readonly initialBalanceNtd?: number;
  readonly fuelPrice92NtdPerLiter?: number;
  readonly initialFuelLiters?: number;
  readonly initialRearTreadMm?: number;
  readonly initialBrakePadMm?: number;
  readonly initialCvtHealth?: number;
  readonly initialLinerIntegrity?: number;
  readonly initialLinerTier?: ThermalLinerTier;
}

export interface ScooterMaintenanceState {
  readonly metrics: Float64Array;
  readonly accounts: Int32Array;
  readonly txCodes: Uint8Array;
  readonly txAmountsNtd: Int32Array;
  readonly txOdometerKm: Float64Array;
  readonly txBalanceAfterNtd: Int32Array;
  linerTier: ThermalLinerTier;
  fuelPrice92NtdPerLiter: number;
  alertMask: number;
  txWriteIndex: number;
  txTotalCount: number;
}

function clampFinite(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  if (value < min) {
    return min;
  }
  if (value > max) {
    return max;
  }
  return value;
}

function sanitizeNtd(value: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.trunc(value);
}

function computeDerivedFactorsInPlace(state: ScooterMaintenanceState, wet01: number): number {
  const m = state.metrics;
  const treadMm = m[METRIC_REAR_TREAD_MM];
  const brakeMm = m[METRIC_BRAKE_PAD_MM];
  const cvtHealth = m[METRIC_CVT_HEALTH];
  const fuelL = m[METRIC_FUEL_LITERS];
  const linerInt = m[METRIC_LINER_INTEGRITY];

  let treadRatio = 0;
  if (treadMm >= WARNING_REAR_TREAD_MM) {
    treadRatio =
      0.72 +
      0.28 *
        clampFinite(
          (treadMm - WARNING_REAR_TREAD_MM) / (NEW_REAR_TREAD_MM - WARNING_REAR_TREAD_MM),
          0,
          1,
          0
        );
  } else if (treadMm >= LEGAL_MIN_REAR_TREAD_MM) {
    treadRatio =
      0.42 +
      0.3 *
        ((treadMm - LEGAL_MIN_REAR_TREAD_MM) / (WARNING_REAR_TREAD_MM - LEGAL_MIN_REAR_TREAD_MM));
  } else {
    treadRatio = 0.18 + 0.24 * clampFinite(treadMm / LEGAL_MIN_REAR_TREAD_MM, 0, 1, 0);
  }
  const wetPenalty = 1.0 - wet01 * (1.0 - treadRatio);
  m[METRIC_WET_GRIP_FACTOR] = clampFinite(wetPenalty, 0.15, 1.0, 0.5);

  const brakeNorm = clampFinite(
    (brakeMm - MIN_BRAKE_PAD_MM) / (NEW_BRAKE_PAD_MM - MIN_BRAKE_PAD_MM),
    0,
    1,
    0
  );
  const braking = (0.35 + 0.65 * brakeNorm) * (1.0 - 0.18 * wet01);
  m[METRIC_BRAKING_FACTOR] = clampFinite(braking, 0.2, 1.0, 0.5);

  const cvtEff = 0.68 + 0.32 * clampFinite(cvtHealth, 0, 1, 0);
  m[METRIC_CVT_EFFICIENCY] = clampFinite(cvtEff, 0.68, 1.0, 0.85);

  const tierBase = state.linerTier === LINER_TIER_DUAL_ZONE_PRO ? 0.96 : 0.76;
  const tierFloor = state.linerTier === LINER_TIER_DUAL_ZONE_PRO ? 0.62 : 0.42;
  const retention = tierFloor + (tierBase - tierFloor) * clampFinite(linerInt, 0, 1, 0);
  m[METRIC_THERMAL_RETENTION] = clampFinite(retention, 0.4, 0.98, 0.6);

  let mask = MAINTENANCE_ALERT_NONE;
  if (fuelL <= 0.0001) {
    mask |= MAINTENANCE_ALERT_OUT_OF_FUEL | MAINTENANCE_ALERT_LOW_FUEL;
  } else if (fuelL <= LOW_FUEL_LITERS) {
    mask |= MAINTENANCE_ALERT_LOW_FUEL;
  }
  if (treadMm < LEGAL_MIN_REAR_TREAD_MM) {
    mask |= MAINTENANCE_ALERT_TIRE_ILLEGAL | MAINTENANCE_ALERT_TIRE_WARNING;
  } else if (treadMm < WARNING_REAR_TREAD_MM) {
    mask |= MAINTENANCE_ALERT_TIRE_WARNING;
  }
  if (cvtHealth < WARNING_CVT_BELT_HEALTH) {
    mask |= MAINTENANCE_ALERT_CVT_WORN;
  }
  if (brakeMm < WARNING_BRAKE_PAD_MM) {
    mask |= MAINTENANCE_ALERT_BRAKE_WORN;
  }
  if (linerInt < WARNING_LINER_INTEGRITY) {
    mask |= MAINTENANCE_ALERT_LINER_WORN;
  }

  state.alertMask = mask;
  return mask;
}

function recordLedgerTx(state: ScooterMaintenanceState, code: LedgerTxCode, amountNtd: number): void {
  const idx = state.txWriteIndex;
  state.txCodes[idx] = code;
  state.txAmountsNtd[idx] = amountNtd;
  state.txOdometerKm[idx] = state.metrics[METRIC_ODOMETER_KM];
  state.txBalanceAfterNtd[idx] = state.accounts[ACCOUNT_BALANCE_NTD];
  state.txWriteIndex = (idx + 1) % LEDGER_CAPACITY;
  state.txTotalCount += 1;
}

export function createScooterMaintenanceState(
  config?: ScooterMaintenanceConfig
): ScooterMaintenanceState {
  const metrics = new Float64Array(METRIC_COUNT);
  const accounts = new Int32Array(ACCOUNT_COUNT);

  const initialBalance = Math.max(0, sanitizeNtd(config?.initialBalanceNtd ?? 12000, 12000));
  accounts[ACCOUNT_INITIAL_NTD] = initialBalance;
  accounts[ACCOUNT_BALANCE_NTD] = initialBalance;
  accounts[ACCOUNT_INCOME_NTD] = 0;
  accounts[ACCOUNT_MAINT_SPEND_NTD] = 0;
  accounts[ACCOUNT_FUEL_SPEND_NTD] = 0;
  accounts[ACCOUNT_UPGRADE_SPEND_NTD] = 0;
  accounts[ACCOUNT_FINE_SPEND_NTD] = 0;

  metrics[METRIC_ODOMETER_KM] = 0;
  metrics[METRIC_CVT_HEALTH] = clampFinite(
    config?.initialCvtHealth ?? NEW_CVT_BELT_HEALTH,
    0,
    1,
    NEW_CVT_BELT_HEALTH
  );
  metrics[METRIC_REAR_TREAD_MM] = clampFinite(
    config?.initialRearTreadMm ?? NEW_REAR_TREAD_MM,
    0,
    NEW_REAR_TREAD_MM,
    NEW_REAR_TREAD_MM
  );
  metrics[METRIC_BRAKE_PAD_MM] = clampFinite(
    config?.initialBrakePadMm ?? NEW_BRAKE_PAD_MM,
    0,
    NEW_BRAKE_PAD_MM,
    NEW_BRAKE_PAD_MM
  );
  metrics[METRIC_FUEL_LITERS] = clampFinite(
    config?.initialFuelLiters ?? T0_FUEL_TANK_LITERS,
    0,
    T0_FUEL_TANK_LITERS,
    T0_FUEL_TANK_LITERS
  );
  metrics[METRIC_LINER_INTEGRITY] = clampFinite(
    config?.initialLinerIntegrity ?? NEW_LINER_INTEGRITY,
    0,
    1,
    NEW_LINER_INTEGRITY
  );
  metrics[METRIC_LAST_FUEL_BURN_L] = 0;
  metrics[METRIC_TOTAL_FUEL_BURNED_L] = 0;

  const state: ScooterMaintenanceState = {
    metrics,
    accounts,
    txCodes: new Uint8Array(LEDGER_CAPACITY),
    txAmountsNtd: new Int32Array(LEDGER_CAPACITY),
    txOdometerKm: new Float64Array(LEDGER_CAPACITY),
    txBalanceAfterNtd: new Int32Array(LEDGER_CAPACITY),
    linerTier:
      config?.initialLinerTier === LINER_TIER_DUAL_ZONE_PRO
        ? LINER_TIER_DUAL_ZONE_PRO
        : LINER_TIER_STANDARD,
    fuelPrice92NtdPerLiter: clampFinite(
      config?.fuelPrice92NtdPerLiter ?? DEFAULT_FUEL_92_PRICE_NTD,
      10,
      120,
      DEFAULT_FUEL_92_PRICE_NTD
    ),
    alertMask: MAINTENANCE_ALERT_NONE,
    txWriteIndex: 0,
    txTotalCount: 0,
  };

  computeDerivedFactorsInPlace(state, 0);
  return state;
}

export function stepMaintenance(
  state: ScooterMaintenanceState,
  dt: number,
  speedMps: number,
  loadKg: number,
  wet01: number
): number {
  const safeDt = clampFinite(dt, 0, 3600, 0);
  const safeSpeed = clampFinite(speedMps, 0, MAX_SCOOTER_SPEED_MPS, 0);
  const safeLoad = clampFinite(loadKg, 0, MAX_SCOOTER_LOAD_KG, 0);
  const safeWet = clampFinite(wet01, 0, 1, 0);

  const m = state.metrics;
  m[METRIC_LAST_FUEL_BURN_L] = 0;

  if (safeDt <= 0 || safeSpeed <= 0 || m[METRIC_FUEL_LITERS] <= 0) {
    return computeDerivedFactorsInPlace(state, safeWet);
  }

  const distanceKm = safeSpeed * safeDt * 0.001;
  const loadNorm = safeLoad / MAX_SCOOTER_LOAD_KG;
  const speedNorm = safeSpeed / MAX_SCOOTER_SPEED_MPS;

  const cvtPenalty = 1.0 + 0.22 * (1.0 - m[METRIC_CVT_HEALTH]);
  const loadFuelFactor = 1.0 + 0.34 * loadNorm;
  const speedFuelFactor = 0.88 + 0.38 * speedNorm * speedNorm;
  const wetFuelFactor = 1.0 + 0.08 * safeWet;
  const effectiveKmPerL =
    BASE_FUEL_ECONOMY_KM_PER_L / (cvtPenalty * loadFuelFactor * speedFuelFactor * wetFuelFactor);
  const requestedBurnL = distanceKm / effectiveKmPerL;

  const availableFuelL = m[METRIC_FUEL_LITERS];
  let actualFraction = 1.0;
  let actualBurnL = requestedBurnL;
  if (requestedBurnL > availableFuelL) {
    actualFraction = availableFuelL / requestedBurnL;
    actualBurnL = availableFuelL;
  }

  const actualDistanceKm = distanceKm * actualFraction;
  m[METRIC_ODOMETER_KM] += actualDistanceKm;
  m[METRIC_FUEL_LITERS] = Math.max(0, availableFuelL - actualBurnL);
  m[METRIC_LAST_FUEL_BURN_L] = actualBurnL;
  m[METRIC_TOTAL_FUEL_BURNED_L] += actualBurnL;

  const cvtWearPerKm = (1.0 / 15000.0) * (1.0 + 0.85 * loadNorm + 0.45 * speedNorm);
  m[METRIC_CVT_HEALTH] = Math.max(0, m[METRIC_CVT_HEALTH] - actualDistanceKm * cvtWearPerKm);

  const treadWearMmPerKm =
    (4.7 / 9500.0) * (1.0 + 0.65 * loadNorm + 0.25 * safeWet + 0.2 * speedNorm);
  m[METRIC_REAR_TREAD_MM] = Math.max(
    0,
    m[METRIC_REAR_TREAD_MM] - actualDistanceKm * treadWearMmPerKm
  );

  const brakeWearMmPerKm =
    (3.5 / 11000.0) * (1.0 + 0.7 * loadNorm + 0.5 * speedNorm + 0.4 * safeWet);
  m[METRIC_BRAKE_PAD_MM] = Math.max(
    0,
    m[METRIC_BRAKE_PAD_MM] - actualDistanceKm * brakeWearMmPerKm
  );

  const linerDurabilityKm = state.linerTier === LINER_TIER_DUAL_ZONE_PRO ? 22000.0 : 12000.0;
  const linerWearPerKm = (1.0 / linerDurabilityKm) * (1.0 + 0.45 * loadNorm + 0.35 * safeWet);
  m[METRIC_LINER_INTEGRITY] = Math.max(
    0,
    m[METRIC_LINER_INTEGRITY] - actualDistanceKm * linerWearPerKm
  );

  return computeDerivedFactorsInPlace(state, safeWet);
}

export function isBalanceConserved(state: ScooterMaintenanceState): boolean {
  const a = state.accounts;
  const expected =
    a[ACCOUNT_INITIAL_NTD] +
    a[ACCOUNT_INCOME_NTD] -
    (a[ACCOUNT_MAINT_SPEND_NTD] +
      a[ACCOUNT_FUEL_SPEND_NTD] +
      a[ACCOUNT_UPGRADE_SPEND_NTD] +
      a[ACCOUNT_FINE_SPEND_NTD]);
  return a[ACCOUNT_BALANCE_NTD] === expected;
}

export function isRearTireLegal(state: ScooterMaintenanceState): boolean {
  return state.metrics[METRIC_REAR_TREAD_MM] >= LEGAL_MIN_REAR_TREAD_MM;
}

export function creditDeliveryIncome(state: ScooterMaintenanceState, amountNtd: number): boolean {
  const safeAmount = sanitizeNtd(amountNtd, 0);
  if (safeAmount <= 0) {
    return false;
  }
  state.accounts[ACCOUNT_INCOME_NTD] += safeAmount;
  state.accounts[ACCOUNT_BALANCE_NTD] += safeAmount;
  recordLedgerTx(state, LEDGER_TX_INCOME, safeAmount);
  return true;
}

export function refuel92Unleaded(state: ScooterMaintenanceState, targetLiters?: number): number {
  const m = state.metrics;
  const missingL = Math.max(0, T0_FUEL_TANK_LITERS - m[METRIC_FUEL_LITERS]);
  if (missingL <= 0.0001) {
    return 0;
  }
  const desiredL =
    targetLiters === undefined ? missingL : clampFinite(targetLiters, 0, missingL, 0);
  if (desiredL <= 0.0001) {
    return 0;
  }

  const pricePerL = state.fuelPrice92NtdPerLiter;
  const balance = state.accounts[ACCOUNT_BALANCE_NTD];
  let costNtd = Math.round(desiredL * pricePerL);
  let pumpedL = desiredL;

  if (costNtd <= 0) {
    costNtd = 1;
  }
  if (costNtd > balance) {
    if (balance <= 0) {
      return 0;
    }
    costNtd = balance;
    pumpedL = Math.min(missingL, costNtd / pricePerL);
  }

  m[METRIC_FUEL_LITERS] = Math.min(T0_FUEL_TANK_LITERS, m[METRIC_FUEL_LITERS] + pumpedL);
  state.accounts[ACCOUNT_FUEL_SPEND_NTD] += costNtd;
  state.accounts[ACCOUNT_BALANCE_NTD] -= costNtd;
  recordLedgerTx(state, LEDGER_TX_FUEL_92, -costNtd);
  computeDerivedFactorsInPlace(state, 0);
  return costNtd;
}

export function serviceComponent(
  state: ScooterMaintenanceState,
  componentId: MaintenanceComponentId
): boolean {
  const costNtd = SERVICE_COST_NTD[componentId];
  if (costNtd === undefined || state.accounts[ACCOUNT_BALANCE_NTD] < costNtd) {
    return false;
  }

  let txCode: LedgerTxCode = LEDGER_TX_SERVICE_CVT;
  if (componentId === COMPONENT_CVT_BELT) {
    state.metrics[METRIC_CVT_HEALTH] = NEW_CVT_BELT_HEALTH;
    txCode = LEDGER_TX_SERVICE_CVT;
  } else if (componentId === COMPONENT_REAR_TIRE) {
    state.metrics[METRIC_REAR_TREAD_MM] = NEW_REAR_TREAD_MM;
    txCode = LEDGER_TX_SERVICE_TIRE;
  } else if (componentId === COMPONENT_BRAKE_PADS) {
    state.metrics[METRIC_BRAKE_PAD_MM] = NEW_BRAKE_PAD_MM;
    txCode = LEDGER_TX_SERVICE_BRAKE;
  } else if (componentId === COMPONENT_THERMAL_LINER) {
    state.metrics[METRIC_LINER_INTEGRITY] = NEW_LINER_INTEGRITY;
    txCode = LEDGER_TX_SERVICE_LINER;
  } else {
    return false;
  }

  state.accounts[ACCOUNT_MAINT_SPEND_NTD] += costNtd;
  state.accounts[ACCOUNT_BALANCE_NTD] -= costNtd;
  recordLedgerTx(state, txCode, -costNtd);
  computeDerivedFactorsInPlace(state, 0);
  return true;
}

export function upgradeDualZoneLiner(state: ScooterMaintenanceState): boolean {
  if (state.linerTier === LINER_TIER_DUAL_ZONE_PRO) {
    return false;
  }
  if (state.accounts[ACCOUNT_BALANCE_NTD] < DUAL_ZONE_LINER_UPGRADE_COST_NTD) {
    return false;
  }
  state.linerTier = LINER_TIER_DUAL_ZONE_PRO;
  state.metrics[METRIC_LINER_INTEGRITY] = NEW_LINER_INTEGRITY;
  state.accounts[ACCOUNT_UPGRADE_SPEND_NTD] += DUAL_ZONE_LINER_UPGRADE_COST_NTD;
  state.accounts[ACCOUNT_BALANCE_NTD] -= DUAL_ZONE_LINER_UPGRADE_COST_NTD;
  recordLedgerTx(state, LEDGER_TX_UPGRADE_DUAL_ZONE, -DUAL_ZONE_LINER_UPGRADE_COST_NTD);
  computeDerivedFactorsInPlace(state, 0);
  return true;
}

export function assessTireSafetyFine(state: ScooterMaintenanceState): number {
  if (isRearTireLegal(state)) {
    return 0;
  }
  const balance = state.accounts[ACCOUNT_BALANCE_NTD];
  const fineNtd = Math.min(Math.max(0, balance), ILLEGAL_TREAD_FINE_NTD);
  if (fineNtd <= 0) {
    return 0;
  }
  state.accounts[ACCOUNT_FINE_SPEND_NTD] += fineNtd;
  state.accounts[ACCOUNT_BALANCE_NTD] -= fineNtd;
  recordLedgerTx(state, LEDGER_TX_SAFETY_FINE, -fineNtd);
  return fineNtd;
}

export function getPrimaryAlertMessageZhTw(alertMask: number): string {
  if ((alertMask & MAINTENANCE_ALERT_OUT_OF_FUEL) !== 0) {
    return ALERT_LABELS_ZH_TW[1];
  }
  if ((alertMask & MAINTENANCE_ALERT_TIRE_ILLEGAL) !== 0) {
    return ALERT_LABELS_ZH_TW[3];
  }
  if ((alertMask & MAINTENANCE_ALERT_BRAKE_WORN) !== 0) {
    return ALERT_LABELS_ZH_TW[5];
  }
  if ((alertMask & MAINTENANCE_ALERT_CVT_WORN) !== 0) {
    return ALERT_LABELS_ZH_TW[4];
  }
  if ((alertMask & MAINTENANCE_ALERT_TIRE_WARNING) !== 0) {
    return ALERT_LABELS_ZH_TW[2];
  }
  if ((alertMask & MAINTENANCE_ALERT_LOW_FUEL) !== 0) {
    return ALERT_LABELS_ZH_TW[0];
  }
  if ((alertMask & MAINTENANCE_ALERT_LINER_WORN) !== 0) {
    return ALERT_LABELS_ZH_TW[6];
  }
  return "125cc 車況良好，可正常出車";
}

export class M17ScooterMaintenanceEconomy {
  public readonly state: ScooterMaintenanceState;

  public constructor(config?: ScooterMaintenanceConfig) {
    this.state = createScooterMaintenanceState(config);
  }

  public stepMaintenance(dt: number, speedMps: number, loadKg: number, wet01: number): number {
    return stepMaintenance(this.state, dt, speedMps, loadKg, wet01);
  }

  public creditDeliveryIncome(amountNtd: number): boolean {
    return creditDeliveryIncome(this.state, amountNtd);
  }

  public refuel92Unleaded(targetLiters?: number): number {
    return refuel92Unleaded(this.state, targetLiters);
  }

  public serviceComponent(componentId: MaintenanceComponentId): boolean {
    return serviceComponent(this.state, componentId);
  }

  public upgradeDualZoneLiner(): boolean {
    return upgradeDualZoneLiner(this.state);
  }

  public assessTireSafetyFine(): number {
    return assessTireSafetyFine(this.state);
  }

  public isBalanceConserved(): boolean {
    return isBalanceConserved(this.state);
  }

  public isRearTireLegal(): boolean {
    return isRearTireLegal(this.state);
  }

  public getBalanceNtd(): number {
    return this.state.accounts[ACCOUNT_BALANCE_NTD];
  }

  public getPrimaryAlertMessageZhTw(): string {
    return getPrimaryAlertMessageZhTw(this.state.alertMask);
  }
}
