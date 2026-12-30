// FILE: src/courier/m19/m19AgriCoopColdChainSurge.ts

/**
 * Multi-zone Rift Valley Farmers' Association (縱谷農聯集配) pre-cooling dock:
 * - 4°C fresh daylily (wilt > 10°C)
 * - 12°C ventilated pomelo / pineapple (chill injury < 5°C)
 * - ambient vacuum-sealed tea tins (immune <= 35°C)
 *
 * Fixed 16-slot typed-array pallet pool with 產銷履歷 batch IDs, zero-GC hot path,
 * and rear-axle balance ratio calculation.
 */

export const AGRI_THERMAL_CLASS_DAYLILY_4C = 0 as const;
export const AGRI_THERMAL_CLASS_POMELO_12C = 1 as const;
export const AGRI_THERMAL_CLASS_TEA_AMBIENT = 2 as const;

export type AgriThermalClass =
  | typeof AGRI_THERMAL_CLASS_DAYLILY_4C
  | typeof AGRI_THERMAL_CLASS_POMELO_12C
  | typeof AGRI_THERMAL_CLASS_TEA_AMBIENT;

export const M19_PALLET_POOL_CAP = 16;
export const M19_RESTACK_FEE_NTD = 900;

export const M19_DAYLILY_WILT_MAX_C = 10;
export const M19_POMELO_CHILL_MIN_C = 5;
export const M19_TEA_IMMUNE_MAX_C = 35;
export const M19_DOCK_AMBIENT_C = 30;
export const M19_AXLE_MIN_SAFE_RATIO = 0.35;
export const M19_AXLE_MAX_SAFE_RATIO = 0.65;

export interface AgriCoopDockPool {
  readonly capacity: number;
  readonly slotClass: Uint8Array;
  readonly slotTempC: Float32Array;
  readonly slotWeightKg: Float32Array;
  readonly slotScanned: Uint8Array;
  readonly slotActive: Uint8Array;
  readonly slotBatchId: Int32Array;
  readonly slotSpoiled: Uint8Array;
  readonly slotBayPosition: Float32Array;
  activeCount: number;
  leakedPoolSlots: number;
  spoiledCount: number;
  restackFeeTotalNtd: number;
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function getDefaultInitialTempC(thermalClass: AgriThermalClass): number {
  switch (thermalClass) {
    case AGRI_THERMAL_CLASS_DAYLILY_4C:
      return 4;
    case AGRI_THERMAL_CLASS_POMELO_12C:
      return 12;
    case AGRI_THERMAL_CLASS_TEA_AMBIENT:
      return 24;
  }
}

function getThermalRatePerSec(thermalClass: number, doorOpen: boolean): number {
  if (doorOpen) {
    switch (thermalClass) {
      case AGRI_THERMAL_CLASS_DAYLILY_4C:
        return 0.055;
      case AGRI_THERMAL_CLASS_POMELO_12C:
        return 0.04;
      default:
        return 0.025;
    }
  }
  switch (thermalClass) {
    case AGRI_THERMAL_CLASS_DAYLILY_4C:
      return 0.045;
    case AGRI_THERMAL_CLASS_POMELO_12C:
      return 0.035;
    default:
      return 0.02;
  }
}

function syncLeakedSlots(pool: AgriCoopDockPool): void {
  let actualActive = 0;
  for (let i = 0; i < pool.capacity; i++) {
    if (pool.slotActive[i] === 1) {
      actualActive += 1;
    }
  }
  pool.leakedPoolSlots =
    actualActive >= pool.activeCount
      ? actualActive - pool.activeCount
      : pool.activeCount - actualActive;
}

export function createAgriCoopDockPool(): AgriCoopDockPool {
  return {
    capacity: M19_PALLET_POOL_CAP,
    slotClass: new Uint8Array(M19_PALLET_POOL_CAP),
    slotTempC: new Float32Array(M19_PALLET_POOL_CAP),
    slotWeightKg: new Float32Array(M19_PALLET_POOL_CAP),
    slotScanned: new Uint8Array(M19_PALLET_POOL_CAP),
    slotActive: new Uint8Array(M19_PALLET_POOL_CAP),
    slotBatchId: new Int32Array(M19_PALLET_POOL_CAP),
    slotSpoiled: new Uint8Array(M19_PALLET_POOL_CAP),
    slotBayPosition: new Float32Array(M19_PALLET_POOL_CAP),
    activeCount: 0,
    leakedPoolSlots: 0,
    spoiledCount: 0,
    restackFeeTotalNtd: 0,
  };
}

/**
 * Enqueues a pallet into the first free slot of the fixed 16-slot pool.
 * Returns the allocated slot index [0..15], or -1 if the pool is full or invalid.
 */
export function enqueueAgriPallet(
  pool: AgriCoopDockPool,
  thermalClass: AgriThermalClass,
  weightKg: number,
  batchId: number,
  initialTempC?: number,
  bayPosition?: number,
): number {
  if (weightKg <= 0 || batchId <= 0 || pool.activeCount >= pool.capacity) {
    return -1;
  }

  for (let i = 0; i < pool.capacity; i++) {
    if (pool.slotActive[i] === 0) {
      const startTemp =
        initialTempC !== undefined
          ? initialTempC
          : getDefaultInitialTempC(thermalClass);
      const pos =
        bayPosition !== undefined
          ? clamp(bayPosition, 0, 1)
          : pool.capacity > 1
            ? i / (pool.capacity - 1)
            : 0.5;

      pool.slotClass[i] = thermalClass;
      pool.slotTempC[i] = startTemp;
      pool.slotWeightKg[i] = weightKg;
      pool.slotScanned[i] = 0;
      pool.slotActive[i] = 1;
      pool.slotBatchId[i] = batchId | 0;
      pool.slotSpoiled[i] = 0;
      pool.slotBayPosition[i] = pos;
      pool.activeCount += 1;

      syncLeakedSlots(pool);
      return i;
    }
  }

  return -1;
}

/**
 * Releases an active pallet slot back to the fixed pool.
 * Returns true if released, false if out of bounds or already inactive.
 */
export function releaseAgriPallet(
  pool: AgriCoopDockPool,
  slotIndex: number,
): boolean {
  if (
    !Number.isInteger(slotIndex) ||
    slotIndex < 0 ||
    slotIndex >= pool.capacity ||
    pool.slotActive[slotIndex] === 0
  ) {
    return false;
  }

  if (pool.slotSpoiled[slotIndex] === 1 && pool.spoiledCount > 0) {
    pool.spoiledCount -= 1;
  }

  pool.slotClass[slotIndex] = 0;
  pool.slotTempC[slotIndex] = 0;
  pool.slotWeightKg[slotIndex] = 0;
  pool.slotScanned[slotIndex] = 0;
  pool.slotActive[slotIndex] = 0;
  pool.slotBatchId[slotIndex] = 0;
  pool.slotSpoiled[slotIndex] = 0;
  pool.slotBayPosition[slotIndex] = 0;
  pool.activeCount -= 1;

  syncLeakedSlots(pool);
  return true;
}

/**
 * Verifies and marks a pallet's 產銷履歷 batch ID as scanned.
 */
export function scanAgriPalletBatch(
  pool: AgriCoopDockPool,
  slotIndex: number,
  expectedBatchId?: number,
): boolean {
  if (
    !Number.isInteger(slotIndex) ||
    slotIndex < 0 ||
    slotIndex >= pool.capacity ||
    pool.slotActive[slotIndex] === 0
  ) {
    return false;
  }

  const storedBatchId = pool.slotBatchId[slotIndex];
  if (storedBatchId <= 0) {
    return false;
  }

  if (expectedBatchId !== undefined && storedBatchId !== (expectedBatchId | 0)) {
    return false;
  }

  pool.slotScanned[slotIndex] = 1;
  return true;
}

/**
 * Advances thermal drift and spoilage across all active pallets in the fixed pool.
 * Zero-allocation hot path; returns total spoiled active pallet count.
 */
export function stepAgriColdChainPool(
  pool: AgriCoopDockPool,
  dtSec: number,
  reeferSetpointC: number,
  doorOpenFlag: boolean | number,
): number {
  const doorOpen = doorOpenFlag === true || doorOpenFlag === 1;
  const targetTempC = doorOpen
    ? reeferSetpointC > M19_DOCK_AMBIENT_C
      ? reeferSetpointC
      : M19_DOCK_AMBIENT_C
    : reeferSetpointC;

  let spoiledTotal = 0;
  const cap = pool.capacity;

  for (let i = 0; i < cap; i++) {
    if (pool.slotActive[i] === 0) {
      continue;
    }

    const thermalClass = pool.slotClass[i];
    let tempC = pool.slotTempC[i];

    if (dtSec > 0) {
      const rate = getThermalRatePerSec(thermalClass, doorOpen);
      const rawAlpha = rate * dtSec;
      const alpha = rawAlpha > 1 ? 1 : rawAlpha;
      tempC = tempC + (targetTempC - tempC) * alpha;
      pool.slotTempC[i] = tempC;
    }

    if (pool.slotSpoiled[i] === 0) {
      if (
        thermalClass === AGRI_THERMAL_CLASS_DAYLILY_4C &&
        tempC > M19_DAYLILY_WILT_MAX_C
      ) {
        pool.slotSpoiled[i] = 1;
      } else if (
        thermalClass === AGRI_THERMAL_CLASS_POMELO_12C &&
        tempC < M19_POMELO_CHILL_MIN_C
      ) {
        pool.slotSpoiled[i] = 1;
      } else if (
        thermalClass === AGRI_THERMAL_CLASS_TEA_AMBIENT &&
        tempC > M19_TEA_IMMUNE_MAX_C
      ) {
        pool.slotSpoiled[i] = 1;
      }
    }

    if (pool.slotSpoiled[i] === 1) {
      spoiledTotal += 1;
    }
  }

  pool.spoiledCount = spoiledTotal;
  return spoiledTotal;
}

/**
 * Computes rear-axle load ratio in [0, 1] across active pallets.
 * Returns 0.5 when no pallets are loaded.
 */
export function computeAxleBalanceRatio(pool: AgriCoopDockPool): number {
  let totalWeight = 0;
  let rearMoment = 0;

  for (let i = 0; i < pool.capacity; i++) {
    if (pool.slotActive[i] === 0) {
      continue;
    }
    const w = pool.slotWeightKg[i];
    totalWeight += w;
    rearMoment += w * pool.slotBayPosition[i];
  }

  if (totalWeight <= 0) {
    return 0.5;
  }

  return clamp(rearMoment / totalWeight, 0, 1);
}

/**
 * Evaluates whether the current axle ratio incurs the M19 restacking fee (NT$900).
 */
export function evaluateRestackFeeNtd(axleBalanceRatio: number): number {
  if (
    axleBalanceRatio < M19_AXLE_MIN_SAFE_RATIO ||
    axleBalanceRatio > M19_AXLE_MAX_SAFE_RATIO
  ) {
    return M19_RESTACK_FEE_NTD;
  }
  return 0;
}
