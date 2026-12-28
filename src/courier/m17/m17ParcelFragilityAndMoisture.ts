// FILE: src/courier/m17/m17ParcelFragilityAndMoisture.ts

export const MAX_PARCEL_SLOTS = 64;
export const STACK_CRUSH_LIMIT_KGF = 638;
export const TAIMALI_FRUIT_SAFE_LOAD_KGF = 18;
export const CHISHANG_RICE_MASS_KG = 25;
export const TAIMALI_CUSTARD_APPLE_MASS_KG = 6;
export const COD_FEE_TWD = 40;
export const CONSOLIDATION_DISCOUNT_PER_EXTRA_TWD = 15;
export const DAMAGE_INTEGRITY_THRESHOLD = 0.7;
export const MAX_CONSOLIDATION_GROUPS = 64;

export const PARCEL_TYPE_TAIMALI_CUSTARD_APPLE = 0 as const;
export const PARCEL_TYPE_CHISHANG_RICE_25KG = 1 as const;
export const PARCEL_TYPE_GENERAL_DRY = 2 as const;
export const PARCEL_TYPE_COLD_PRODUCE = 3 as const;

export type ParcelTypeId = 0 | 1 | 2 | 3;
export type ParodyBrandId = 0 | 1 | 2 | 3 | 4 | 5;

export const PARODY_CARRIER_BRANDS = [
  "東榮速配",
  "東榮貨運",
  "山貓宅急送",
  "太平洋快送",
  "花東急便",
  "好鄰居智取店",
] as const;

export const PARCEL_TYPE_LABELS_ZH = [
  "太麻里大目釋迦",
  "池上米 25 公斤裝",
  "一般常溫包裹",
  "花東冷藏農產",
] as const;

export interface ParcelRegistrationSpec {
  parcelType: ParcelTypeId;
  brandId: ParodyBrandId;
  massKg?: number;
  hasFivePlyFoilKraft?: boolean;
  hasEpeNetSleeve?: boolean;
  codAmountTwd?: number;
  isCod?: boolean;
  baseFreightTwd?: number;
  consolidationGroupId?: number;
}

export interface ParcelStepSummary {
  activeCount: number;
  damagedCount: number;
  crushTriggeredCount: number;
  riceAtopFruitCount: number;
  stackLimitExceededCount: number;
  maxStackLoadKgf: number;
  minIntegrity01: number;
  avgIntegrity01: number;
  maxLinerMoisture01: number;
  maxCondensationMl: number;
  compositeG: number;
  humidity01: number;
  stepCount: number;
}

export interface CodLedgerSnapshot {
  totalParcels: number;
  codParcelCount: number;
  codPrincipalTwd: number;
  codFeeTotalTwd: number;
  baseFreightTotalTwd: number;
  consolidationGroupCount: number;
  consolidationDiscountTwd: number;
  damagedParcelCount: number;
  damageDeductionTwd: number;
  grandTotalReceivableTwd: number;
  netCarrierRevenueTwd: number;
}

export interface ParcelFragilityPool {
  readonly capacity: number;
  activeCount: number;
  stepCount: number;
  readonly active: Uint8Array;
  readonly parcelType: Uint8Array;
  readonly brandId: Uint8Array;
  readonly massKg: Float32Array;
  readonly hasFivePlyFoilKraft: Uint8Array;
  readonly hasEpeNetSleeve: Uint8Array;
  readonly integrity01: Float32Array;
  readonly bruiseDamage01: Float32Array;
  readonly moistureDamage01: Float32Array;
  readonly crushDamage01: Float32Array;
  readonly linerMoisture01: Float32Array;
  readonly condensationMl: Float32Array;
  readonly peakG: Float32Array;
  readonly stackLoadKgf: Float32Array;
  readonly riceAtopFruitFlag: Uint8Array;
  readonly damagedFlag: Uint8Array;
  readonly isCod: Uint8Array;
  readonly codAmountTwd: Int32Array;
  readonly baseFreightTwd: Int32Array;
  readonly consolidationGroupId: Int32Array;
  readonly visitedScratch: Uint8Array;
  readonly groupIdScratch: Int32Array;
  readonly groupCountScratch: Int32Array;
  readonly stepSummary: ParcelStepSummary;
  readonly ledgerSnapshot: CodLedgerSnapshot;
}

const DEFAULT_MASS_BY_TYPE = new Float32Array([
  TAIMALI_CUSTARD_APPLE_MASS_KG,
  CHISHANG_RICE_MASS_KG,
  4.0,
  8.0,
]);

const BRUISE_THRESHOLD_G_BY_TYPE = new Float32Array([
  1.35,
  4.5,
  3.1,
  1.8,
]);

const BRUISE_SENSITIVITY_BY_TYPE = new Float32Array([
  0.16,
  0.015,
  0.04,
  0.11,
]);

const MOISTURE_SENSITIVITY_BY_TYPE = new Float32Array([
  0.12,
  0.035,
  0.05,
  0.09,
]);

const SAFE_STACK_KGF_BY_TYPE = new Float32Array([
  TAIMALI_FRUIT_SAFE_LOAD_KGF,
  STACK_CRUSH_LIMIT_KGF,
  180,
  45,
]);

const DAMAGE_DEDUCTION_BY_TYPE_TWD = new Int32Array([
  350,
  200,
  120,
  280,
]);

function sanitizeFinite(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function clampNonNegative(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return value;
}

function sanitizeIntNonNegative(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value);
}

export function createParcelFragilityPool(capacity: number = MAX_PARCEL_SLOTS): ParcelFragilityPool {
  const cap =
    Number.isFinite(capacity) && capacity >= 1
      ? Math.min(MAX_PARCEL_SLOTS, Math.floor(capacity))
      : MAX_PARCEL_SLOTS;

  return {
    capacity: cap,
    activeCount: 0,
    stepCount: 0,
    active: new Uint8Array(cap),
    parcelType: new Uint8Array(cap),
    brandId: new Uint8Array(cap),
    massKg: new Float32Array(cap),
    hasFivePlyFoilKraft: new Uint8Array(cap),
    hasEpeNetSleeve: new Uint8Array(cap),
    integrity01: new Float32Array(cap),
    bruiseDamage01: new Float32Array(cap),
    moistureDamage01: new Float32Array(cap),
    crushDamage01: new Float32Array(cap),
    linerMoisture01: new Float32Array(cap),
    condensationMl: new Float32Array(cap),
    peakG: new Float32Array(cap),
    stackLoadKgf: new Float32Array(cap),
    riceAtopFruitFlag: new Uint8Array(cap),
    damagedFlag: new Uint8Array(cap),
    isCod: new Uint8Array(cap),
    codAmountTwd: new Int32Array(cap),
    baseFreightTwd: new Int32Array(cap),
    consolidationGroupId: new Int32Array(cap),
    visitedScratch: new Uint8Array(cap),
    groupIdScratch: new Int32Array(MAX_CONSOLIDATION_GROUPS),
    groupCountScratch: new Int32Array(MAX_CONSOLIDATION_GROUPS),
    stepSummary: {
      activeCount: 0,
      damagedCount: 0,
      crushTriggeredCount: 0,
      riceAtopFruitCount: 0,
      stackLimitExceededCount: 0,
      maxStackLoadKgf: 0,
      minIntegrity01: 1,
      avgIntegrity01: 1,
      maxLinerMoisture01: 0,
      maxCondensationMl: 0,
      compositeG: 0,
      humidity01: 0,
      stepCount: 0,
    },
    ledgerSnapshot: {
      totalParcels: 0,
      codParcelCount: 0,
      codPrincipalTwd: 0,
      codFeeTotalTwd: 0,
      baseFreightTotalTwd: 0,
      consolidationGroupCount: 0,
      consolidationDiscountTwd: 0,
      damagedParcelCount: 0,
      damageDeductionTwd: 0,
      grandTotalReceivableTwd: 0,
      netCarrierRevenueTwd: 0,
    },
  };
}

const DEFAULT_POOL: ParcelFragilityPool = createParcelFragilityPool(MAX_PARCEL_SLOTS);

export function getDefaultParcelFragilityPool(): ParcelFragilityPool {
  return DEFAULT_POOL;
}

export function resetParcelFragilityPool(pool: ParcelFragilityPool = DEFAULT_POOL): void {
  pool.activeCount = 0;
  pool.stepCount = 0;
  pool.active.fill(0);
  pool.parcelType.fill(0);
  pool.brandId.fill(0);
  pool.massKg.fill(0);
  pool.hasFivePlyFoilKraft.fill(0);
  pool.hasEpeNetSleeve.fill(0);
  pool.integrity01.fill(1);
  pool.bruiseDamage01.fill(0);
  pool.moistureDamage01.fill(0);
  pool.crushDamage01.fill(0);
  pool.linerMoisture01.fill(0);
  pool.condensationMl.fill(0);
  pool.peakG.fill(0);
  pool.stackLoadKgf.fill(0);
  pool.riceAtopFruitFlag.fill(0);
  pool.damagedFlag.fill(0);
  pool.isCod.fill(0);
  pool.codAmountTwd.fill(0);
  pool.baseFreightTwd.fill(0);
  pool.consolidationGroupId.fill(0);
  pool.visitedScratch.fill(0);
  pool.groupIdScratch.fill(0);
  pool.groupCountScratch.fill(0);

  const s = pool.stepSummary;
  s.activeCount = 0;
  s.damagedCount = 0;
  s.crushTriggeredCount = 0;
  s.riceAtopFruitCount = 0;
  s.stackLimitExceededCount = 0;
  s.maxStackLoadKgf = 0;
  s.minIntegrity01 = 1;
  s.avgIntegrity01 = 1;
  s.maxLinerMoisture01 = 0;
  s.maxCondensationMl = 0;
  s.compositeG = 0;
  s.humidity01 = 0;
  s.stepCount = 0;

  const l = pool.ledgerSnapshot;
  l.totalParcels = 0;
  l.codParcelCount = 0;
  l.codPrincipalTwd = 0;
  l.codFeeTotalTwd = 0;
  l.baseFreightTotalTwd = 0;
  l.consolidationGroupCount = 0;
  l.consolidationDiscountTwd = 0;
  l.damagedParcelCount = 0;
  l.damageDeductionTwd = 0;
  l.grandTotalReceivableTwd = 0;
  l.netCarrierRevenueTwd = 0;
}

export function registerParcelSlot(
  spec: ParcelRegistrationSpec,
  pool: ParcelFragilityPool = DEFAULT_POOL
): number {
  let slot = -1;
  for (let i = 0; i < pool.capacity; i++) {
    if (pool.active[i] === 0) {
      slot = i;
      break;
    }
  }
  if (slot < 0) return -1;

  const pType: ParcelTypeId =
    spec.parcelType === 0 ||
    spec.parcelType === 1 ||
    spec.parcelType === 2 ||
    spec.parcelType === 3
      ? spec.parcelType
      : PARCEL_TYPE_GENERAL_DRY;

  const bId: ParodyBrandId =
    spec.brandId >= 0 && spec.brandId < PARODY_CARRIER_BRANDS.length
      ? (Math.floor(spec.brandId) as ParodyBrandId)
      : 0;

  const defaultMass = DEFAULT_MASS_BY_TYPE[pType];
  const mass =
    spec.massKg !== undefined && Number.isFinite(spec.massKg) && spec.massKg > 0
      ? spec.massKg
      : defaultMass;

  const isFruit = pType === PARCEL_TYPE_TAIMALI_CUSTARD_APPLE;
  const foilKraft =
    spec.hasFivePlyFoilKraft !== undefined ? (spec.hasFivePlyFoilKraft ? 1 : 0) : isFruit ? 1 : 0;
  const epeSleeve =
    spec.hasEpeNetSleeve !== undefined ? (spec.hasEpeNetSleeve ? 1 : 0) : isFruit ? 1 : 0;

  const codAmt = sanitizeIntNonNegative(spec.codAmountTwd ?? 0);
  const codFlag = spec.isCod !== undefined ? (spec.isCod ? 1 : 0) : codAmt > 0 ? 1 : 0;
  const freight = sanitizeIntNonNegative(spec.baseFreightTwd ?? 120);
  const groupId = sanitizeIntNonNegative(spec.consolidationGroupId ?? 0);

  pool.active[slot] = 1;
  pool.parcelType[slot] = pType;
  pool.brandId[slot] = bId;
  pool.massKg[slot] = mass;
  pool.hasFivePlyFoilKraft[slot] = foilKraft;
  pool.hasEpeNetSleeve[slot] = epeSleeve;
  pool.integrity01[slot] = 1;
  pool.bruiseDamage01[slot] = 0;
  pool.moistureDamage01[slot] = 0;
  pool.crushDamage01[slot] = 0;
  pool.linerMoisture01[slot] = 0;
  pool.condensationMl[slot] = 0;
  pool.peakG[slot] = 0;
  pool.stackLoadKgf[slot] = 0;
  pool.riceAtopFruitFlag[slot] = 0;
  pool.damagedFlag[slot] = 0;
  pool.isCod[slot] = codFlag;
  pool.codAmountTwd[slot] = codFlag === 1 ? codAmt : 0;
  pool.baseFreightTwd[slot] = freight;
  pool.consolidationGroupId[slot] = groupId;
  pool.activeCount += 1;

  return slot;
}

export function removeParcelSlot(
  slotIndex: number,
  pool: ParcelFragilityPool = DEFAULT_POOL
): boolean {
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= pool.capacity) {
    return false;
  }
  if (pool.active[slotIndex] === 0) {
    return false;
  }
  pool.active[slotIndex] = 0;
  pool.stackLoadKgf[slotIndex] = 0;
  pool.riceAtopFruitFlag[slotIndex] = 0;
  pool.activeCount = pool.activeCount > 0 ? pool.activeCount - 1 : 0;
  return true;
}

export function stepParcelFragility(
  dt: number,
  gLoads: ArrayLike<number>,
  humidity01: number,
  stackOrder: ArrayLike<number>,
  pool: ParcelFragilityPool = DEFAULT_POOL
): ParcelStepSummary {
  const safeDt = clampNonNegative(sanitizeFinite(dt, 0));
  const clampedDt = safeDt > 60 ? 60 : safeDt;

  const gx = gLoads && gLoads.length > 0 ? sanitizeFinite(gLoads[0], 0) : 0;
  const gy = gLoads && gLoads.length > 1 ? sanitizeFinite(gLoads[1], 0) : 0;
  const gz = gLoads && gLoads.length > 2 ? sanitizeFinite(gLoads[2], 0) : 0;
  const safeHumidity = clamp01(humidity01);

  const weightedGx = gx * 1.0;
  const weightedGy = gy * 1.05;
  const weightedGz = gz * 1.25;
  const compositeG = Math.sqrt(
    weightedGx * weightedGx + weightedGy * weightedGy + weightedGz * weightedGz
  );
  const verticalLoadFactor = Math.max(0.2, 1.0 + Math.max(0, gz));

  pool.visitedScratch.fill(0);
  for (let i = 0; i < pool.capacity; i++) {
    pool.stackLoadKgf[i] = 0;
    pool.riceAtopFruitFlag[i] = 0;
  }

  let aboveMassKg = 0;
  let heavyRiceAbove = 0;
  const orderLen = stackOrder && Number.isFinite(stackOrder.length) ? stackOrder.length : 0;

  for (let idx = orderLen - 1; idx >= 0; idx--) {
    const rawSlot = stackOrder[idx];
    if (!Number.isInteger(rawSlot) || rawSlot < 0 || rawSlot >= pool.capacity) {
      continue;
    }
    if (pool.active[rawSlot] === 0 || pool.visitedScratch[rawSlot] === 1) {
      continue;
    }
    pool.visitedScratch[rawSlot] = 1;

    const loadKgf = aboveMassKg * verticalLoadFactor;
    pool.stackLoadKgf[rawSlot] = loadKgf;

    if (
      heavyRiceAbove === 1 &&
      pool.parcelType[rawSlot] === PARCEL_TYPE_TAIMALI_CUSTARD_APPLE
    ) {
      pool.riceAtopFruitFlag[rawSlot] = 1;
    }

    const slotMass = clampNonNegative(pool.massKg[rawSlot]);
    aboveMassKg += slotMass;
    if (
      pool.parcelType[rawSlot] === PARCEL_TYPE_CHISHANG_RICE_25KG ||
      slotMass >= CHISHANG_RICE_MASS_KG
    ) {
      heavyRiceAbove = 1;
    }
  }

  let activeCount = 0;
  let damagedCount = 0;
  let crushTriggeredCount = 0;
  let riceAtopFruitCount = 0;
  let stackLimitExceededCount = 0;
  let maxStackLoadKgf = 0;
  let minIntegrity01 = 1;
  let integritySum = 0;
  let maxLinerMoisture01 = 0;
  let maxCondensationMl = 0;

  for (let i = 0; i < pool.capacity; i++) {
    if (pool.active[i] === 0) continue;
    activeCount += 1;

    const pType = pool.parcelType[i];
    const hasFoilKraft = pool.hasFivePlyFoilKraft[i] === 1;
    const hasEpeSleeve = pool.hasEpeNetSleeve[i] === 1;

    if (compositeG > pool.peakG[i]) {
      pool.peakG[i] = compositeG;
    }

    const epeAttenuation = hasEpeSleeve ? 0.58 : 1.0;
    const effectiveG = compositeG * epeAttenuation;
    const gThreshold = BRUISE_THRESHOLD_G_BY_TYPE[pType];
    if (effectiveG > gThreshold && clampedDt > 0) {
      const excessG = effectiveG - gThreshold;
      const bruiseDelta = excessG * excessG * BRUISE_SENSITIVITY_BY_TYPE[pType] * clampedDt;
      pool.bruiseDamage01[i] = clamp01(pool.bruiseDamage01[i] + bruiseDelta);
    }

    const barrierFactor = hasFoilKraft ? 0.22 : 1.0;
    let linerMoisture = pool.linerMoisture01[i];
    let condensation = pool.condensationMl[i];

    if (clampedDt > 0) {
      if (safeHumidity > 0.65) {
        const humidExcess = (safeHumidity - 0.65) / 0.35;
        linerMoisture = clamp01(linerMoisture + humidExcess * 0.08 * barrierFactor * clampedDt);
        const dewRateMlPerSec = humidExcess * (hasFoilKraft ? 0.35 : 1.45);
        condensation = clampNonNegative(condensation + dewRateMlPerSec * clampedDt);
      } else if (safeHumidity < 0.55) {
        const dryDrive = (0.55 - safeHumidity) / 0.55;
        linerMoisture = clamp01(linerMoisture - dryDrive * 0.025 * clampedDt);
        condensation = clampNonNegative(condensation - dryDrive * 0.15 * clampedDt);
      }

      if (condensation > 8.0 || linerMoisture > 0.55) {
        const condFactor = condensation > 8.0 ? (condensation - 8.0) / 24.0 : 0;
        const soakFactor = linerMoisture > 0.55 ? (linerMoisture - 0.55) / 0.45 : 0;
        const moistureDelta =
          (condFactor * 0.65 + soakFactor * 0.35) *
          MOISTURE_SENSITIVITY_BY_TYPE[pType] *
          clampedDt;
        pool.moistureDamage01[i] = clamp01(pool.moistureDamage01[i] + moistureDelta);
      }
    }

    pool.linerMoisture01[i] = linerMoisture;
    pool.condensationMl[i] = condensation;

    const loadKgf = pool.stackLoadKgf[i];
    if (loadKgf > maxStackLoadKgf) {
      maxStackLoadKgf = loadKgf;
    }

    const moistureSoftening = 1.0 - 0.45 * linerMoisture;
    const effectiveStackLimitKgf = STACK_CRUSH_LIMIT_KGF * moistureSoftening;
    const effectiveSafeTypeKgf = SAFE_STACK_KGF_BY_TYPE[pType] * moistureSoftening;
    const riceAtop = pool.riceAtopFruitFlag[i] === 1;

    let slotCrushed = false;
    if (loadKgf > effectiveStackLimitKgf) {
      stackLimitExceededCount += 1;
      slotCrushed = true;
      if (clampedDt > 0) {
        const overloadRatio = (loadKgf - effectiveStackLimitKgf) / STACK_CRUSH_LIMIT_KGF;
        const crushDelta = (0.28 + overloadRatio * 0.9) * clampedDt;
        pool.crushDamage01[i] = clamp01(pool.crushDamage01[i] + crushDelta);
      }
    }

    if (riceAtop) {
      riceAtopFruitCount += 1;
      slotCrushed = true;
      if (clampedDt > 0) {
        const ratio = Math.max(1.0, loadKgf / Math.max(1.0, effectiveSafeTypeKgf));
        const crushDelta = 0.22 * ratio * clampedDt;
        pool.crushDamage01[i] = clamp01(pool.crushDamage01[i] + crushDelta);
      }
    } else if (loadKgf > effectiveSafeTypeKgf && loadKgf <= effectiveStackLimitKgf) {
      slotCrushed = true;
      if (clampedDt > 0) {
        const excessRatio = (loadKgf - effectiveSafeTypeKgf) / Math.max(1.0, effectiveSafeTypeKgf);
        const crushDelta = 0.08 * excessRatio * clampedDt;
        pool.crushDamage01[i] = clamp01(pool.crushDamage01[i] + crushDelta);
      }
    }

    if (slotCrushed) {
      crushTriggeredCount += 1;
    }

    const totalDamage =
      pool.bruiseDamage01[i] + pool.moistureDamage01[i] + pool.crushDamage01[i];
    const integrity = clamp01(1.0 - totalDamage);
    pool.integrity01[i] = integrity;

    if (integrity < DAMAGE_INTEGRITY_THRESHOLD) {
      pool.damagedFlag[i] = 1;
      damagedCount += 1;
    } else {
      pool.damagedFlag[i] = 0;
    }

    if (integrity < minIntegrity01) {
      minIntegrity01 = integrity;
    }
    integritySum += integrity;
    if (linerMoisture > maxLinerMoisture01) {
      maxLinerMoisture01 = linerMoisture;
    }
    if (condensation > maxCondensationMl) {
      maxCondensationMl = condensation;
    }
  }

  pool.activeCount = activeCount;
  pool.stepCount += 1;

  const summary = pool.stepSummary;
  summary.activeCount = activeCount;
  summary.damagedCount = damagedCount;
  summary.crushTriggeredCount = crushTriggeredCount;
  summary.riceAtopFruitCount = riceAtopFruitCount;
  summary.stackLimitExceededCount = stackLimitExceededCount;
  summary.maxStackLoadKgf = maxStackLoadKgf;
  summary.minIntegrity01 = activeCount > 0 ? minIntegrity01 : 1;
  summary.avgIntegrity01 = activeCount > 0 ? integritySum / activeCount : 1;
  summary.maxLinerMoisture01 = maxLinerMoisture01;
  summary.maxCondensationMl = maxCondensationMl;
  summary.compositeG = compositeG;
  summary.humidity01 = safeHumidity;
  summary.stepCount = pool.stepCount;

  return summary;
}

export function computeCodAndConsolidationLedger(
  pool: ParcelFragilityPool = DEFAULT_POOL,
  out: CodLedgerSnapshot = pool.ledgerSnapshot
): CodLedgerSnapshot {
  let totalParcels = 0;
  let codParcelCount = 0;
  let codPrincipalTwd = 0;
  let baseFreightTotalTwd = 0;
  let damagedParcelCount = 0;
  let damageDeductionTwd = 0;
  let uniqueGroups = 0;

  for (let i = 0; i < pool.capacity; i++) {
    if (pool.active[i] === 0) continue;
    totalParcels += 1;

    baseFreightTotalTwd += pool.baseFreightTwd[i];

    if (pool.isCod[i] === 1) {
      codParcelCount += 1;
      codPrincipalTwd += pool.codAmountTwd[i];
    }

    if (pool.damagedFlag[i] === 1) {
      damagedParcelCount += 1;
      damageDeductionTwd += DAMAGE_DEDUCTION_BY_TYPE_TWD[pool.parcelType[i]];
    }

    const gid = pool.consolidationGroupId[i];
    if (gid > 0) {
      let foundIdx = -1;
      for (let g = 0; g < uniqueGroups; g++) {
        if (pool.groupIdScratch[g] === gid) {
          foundIdx = g;
          break;
        }
      }
      if (foundIdx >= 0) {
        pool.groupCountScratch[foundIdx] += 1;
      } else if (uniqueGroups < MAX_CONSOLIDATION_GROUPS) {
        pool.groupIdScratch[uniqueGroups] = gid;
        pool.groupCountScratch[uniqueGroups] = 1;
        uniqueGroups += 1;
      }
    }
  }

  let consolidationGroupCount = 0;
  let consolidationDiscountTwd = 0;
  for (let g = 0; g < uniqueGroups; g++) {
    const count = pool.groupCountScratch[g];
    if (count > 1) {
      consolidationGroupCount += 1;
      consolidationDiscountTwd += (count - 1) * CONSOLIDATION_DISCOUNT_PER_EXTRA_TWD;
    }
  }

  if (consolidationDiscountTwd > baseFreightTotalTwd) {
    consolidationDiscountTwd = baseFreightTotalTwd;
  }

  const codFeeTotalTwd = codParcelCount * COD_FEE_TWD;
  const netCarrierRevenueTwd =
    codFeeTotalTwd + baseFreightTotalTwd - consolidationDiscountTwd - damageDeductionTwd;
  const grandTotalReceivableTwd = codPrincipalTwd + netCarrierRevenueTwd;

  out.totalParcels = totalParcels;
  out.codParcelCount = codParcelCount;
  out.codPrincipalTwd = codPrincipalTwd;
  out.codFeeTotalTwd = codFeeTotalTwd;
  out.baseFreightTotalTwd = baseFreightTotalTwd;
  out.consolidationGroupCount = consolidationGroupCount;
  out.consolidationDiscountTwd = consolidationDiscountTwd;
  out.damagedParcelCount = damagedParcelCount;
  out.damageDeductionTwd = damageDeductionTwd;
  out.grandTotalReceivableTwd = grandTotalReceivableTwd;
  out.netCarrierRevenueTwd = netCarrierRevenueTwd;

  return out;
}

export function getCarrierBrandNameZhTw(brandId: ParodyBrandId): string {
  const idx =
    Number.isInteger(brandId) && brandId >= 0 && brandId < PARODY_CARRIER_BRANDS.length
      ? brandId
      : 0;
  return PARODY_CARRIER_BRANDS[idx];
}

export function formatParcelStatusZhTw(
  slotIndex: number,
  pool: ParcelFragilityPool = DEFAULT_POOL
): string {
  if (
    !Number.isInteger(slotIndex) ||
    slotIndex < 0 ||
    slotIndex >= pool.capacity ||
    pool.active[slotIndex] === 0
  ) {
    return "無效貨件槽位";
  }

  const brand = PARODY_CARRIER_BRANDS[pool.brandId[slotIndex]];
  const label = PARCEL_TYPE_LABELS_ZH[pool.parcelType[slotIndex]];
  const pct = Math.round(pool.integrity01[slotIndex] * 100);

  if (pool.riceAtopFruitFlag[slotIndex] === 1) {
    return `${brand}｜${label}（完好度 ${pct}%）：警告！池上米重壓釋迦箱，已觸發壓損`;
  }
  if (pool.stackLoadKgf[slotIndex] > STACK_CRUSH_LIMIT_KGF) {
    return `${brand}｜${label}（完好度 ${pct}%）：警告！堆疊荷重超過 638 公斤力上限`;
  }
  if (pool.damagedFlag[slotIndex] === 1) {
    return `${brand}｜${label}（完好度 ${pct}%）：貨件受損，建議通報理賠`;
  }
  return `${brand}｜${label}（完好度 ${pct}%）：狀態良好`;
}
