// FILE: src/courier/m18/m18UnifiedPlateResidencyBudget.ts

/**
 * WP18.1 — Unified M16 + M17 + M18 Zone-Residency LRU/Priority Evictor
 * & Material/VRAM Budget Accountant.
 *
 * Enforces across all 15 PBR plates (5 M16 + 6 M17 + 4 M18):
 *   - <= 4 total resident PBR plates across all eras
 *   - <= 2 resident M18 plates
 *   - <= 185 target materials (<= 200 hard cap)
 *   - <= 350.0 MB target career VRAM (<= 365.0 MB hard cap)
 *
 * Pure TypeScript (strict: true, ES2022), zero external/DOM/Node imports,
 * fixed-capacity typed arrays for zero-GC reconcileZoneResidency hot paths.
 */

export const UNIFIED_MAX_RESIDENT_PLATES = 4;
export const M18_MAX_RESIDENT_PLATES = 2;

export const M18_CAREER_BASE_VRAM_MB = 341.2;
export const M18_CAREER_TARGET_VRAM_CAP_MB = 350.0;
export const M18_CAREER_HARD_VRAM_CAP_MB = 365.0;

export const M18_BASE_MAT_COUNT = 161;
export const M18_MAT_TARGET_CAP = 185;
export const M18_MAT_HARD_CAP = 200;

export const M16_PLATE_COUNT = 5;
export const M17_PLATE_COUNT = 6;
export const M18_PLATE_COUNT = 4;
export const TOTAL_PLATE_COUNT = M16_PLATE_COUNT + M17_PLATE_COUNT + M18_PLATE_COUNT; // 15

export const ALL_PLATES_MASK = (1 << TOTAL_PLATE_COUNT) - 1; // 0x7fff
export const M16_PLATES_MASK = (1 << M16_PLATE_COUNT) - 1; // bits 0..4
export const M17_PLATES_MASK = ((1 << M17_PLATE_COUNT) - 1) << M16_PLATE_COUNT; // bits 5..10
export const M18_PLATES_MASK =
  ((1 << M18_PLATE_COUNT) - 1) << (M16_PLATE_COUNT + M17_PLATE_COUNT); // bits 11..14

export const ERA_M16 = 16 as const;
export const ERA_M17 = 17 as const;
export const ERA_M18 = 18 as const;

export type PlateEra = typeof ERA_M16 | typeof ERA_M17 | typeof ERA_M18;

const VRAM_EPSILON_MB = 1e-4;

export interface ResidencyLedgerOptions {
  readonly baseVramMb?: number;
  readonly baseMaterials?: number;
  readonly plateVramMb?: ArrayLike<number>;
  readonly plateMaterials?: ArrayLike<number>;
  readonly platePriority?: ArrayLike<number>;
}

export interface ResidencyLedger {
  /** Single-element Uint32Array holding the 15-bit resident plate bitmask (bits 0..14). */
  readonly activeMask: Uint32Array;
  /** Per-plate VRAM footprint in MiB across all 15 plates (5 M16 + 6 M17 + 4 M18). */
  readonly plateVramMb: Float32Array;
  /** Last frame index on which each plate was active/touched (-1 if never used). */
  readonly lastUsedFrame: Int32Array;
  /** Era tag per plate (16, 17, or 18). */
  readonly plateEra: Uint8Array;
  /** Eviction protection priority per plate (higher = retained longer). */
  readonly platePriority: Uint8Array;
  /** PBR material count per plate. */
  readonly plateMaterials: Uint16Array;
  readonly baseVramMb: number;
  readonly baseMaterials: number;
  evictionCount: number;
  lastEvictedCount: number;
  lastFrameIdx: number;
}

export interface MaterialHeadroomAudit {
  readonly residentPlates: number;
  readonly m18ResidentPlates: number;
  readonly totalMaterials: number;
  readonly targetCap: number;
  readonly hardCap: number;
  readonly targetHeadroom: number;
  readonly hardHeadroom: number;
  readonly withinTarget: boolean;
  readonly withinHard: boolean;
  readonly vramMb: number;
  readonly vramTargetHeadroomMb: number;
  readonly vramHardHeadroomMb: number;
  readonly vramWithinTarget: boolean;
  readonly vramWithinHard: boolean;
}

function popcount15(mask: number): number {
  let m = mask & ALL_PLATES_MASK;
  let c = 0;
  while (m !== 0) {
    m &= m - 1;
    c += 1;
  }
  return c;
}

function computeVramFromMask(ledger: ResidencyLedger, mask: number): number {
  let sum = ledger.baseVramMb;
  const vram = ledger.plateVramMb;
  const m = mask & ALL_PLATES_MASK;
  for (let i = 0; i < TOTAL_PLATE_COUNT; i++) {
    if ((m & (1 << i)) !== 0) {
      sum += vram[i];
    }
  }
  return Math.round(sum * 1000) / 1000;
}

/**
 * Selects the single deterministic eviction victim from `residentMask`:
 *   1. Non-active zone plate before active zone plate
 *   2. Lowest priority
 *   3. Oldest `lastUsedFrame` (LRU)
 *   4. Lowest plate index (deterministic tie-breaker)
 */
function selectEvictionVictim(
  ledger: ResidencyLedger,
  residentMask: number,
  requestedMask: number,
  m18Only: boolean,
): number {
  const era = ledger.plateEra;
  const prio = ledger.platePriority;
  const lru = ledger.lastUsedFrame;

  let bestIdx = -1;
  let bestActive = 2;
  let bestPrio = 256;
  let bestFrame = 0x7fffffff;

  for (let i = 0; i < TOTAL_PLATE_COUNT; i++) {
    const bit = 1 << i;
    if ((residentMask & bit) === 0) {
      continue;
    }
    if (m18Only && era[i] !== ERA_M18) {
      continue;
    }

    const isActive = (requestedMask & bit) !== 0 ? 1 : 0;
    const p = prio[i];
    const f = lru[i];

    if (
      bestIdx === -1 ||
      isActive < bestActive ||
      (isActive === bestActive &&
        (p < bestPrio ||
          (p === bestPrio && (f < bestFrame || (f === bestFrame && i < bestIdx)))))
    ) {
      bestIdx = i;
      bestActive = isActive;
      bestPrio = p;
      bestFrame = f;
    }
  }

  return bestIdx;
}

/**
 * Selects the highest-priority un-admitted plate from `pendingMask` (lowest index on tie).
 */
function selectNextAdmissionCandidate(
  ledger: ResidencyLedger,
  pendingMask: number,
): number {
  const prio = ledger.platePriority;
  let bestIdx = -1;
  let bestPrio = -1;

  for (let i = 0; i < TOTAL_PLATE_COUNT; i++) {
    if ((pendingMask & (1 << i)) === 0) {
      continue;
    }
    const p = prio[i];
    if (bestIdx === -1 || p > bestPrio) {
      bestIdx = i;
      bestPrio = p;
    }
  }
  return bestIdx;
}

export function createResidencyLedger(
  options?: ResidencyLedgerOptions,
): ResidencyLedger {
  const activeMask = new Uint32Array(1);
  const plateVramMb = new Float32Array(TOTAL_PLATE_COUNT);
  const lastUsedFrame = new Int32Array(TOTAL_PLATE_COUNT);
  const plateEra = new Uint8Array(TOTAL_PLATE_COUNT);
  const platePriority = new Uint8Array(TOTAL_PLATE_COUNT);
  const plateMaterials = new Uint16Array(TOTAL_PLATE_COUNT);

  // Exact binary fractions in Float32 so 2 M18 + 2 M17 = 8.25 MiB -> 349.45 <= 350.0 MiB
  // and 161 + 4 * 6 = 185 <= 185 target materials.
  for (let i = 0; i < TOTAL_PLATE_COUNT; i++) {
    lastUsedFrame[i] = -1;
    if (i < M16_PLATE_COUNT) {
      plateEra[i] = ERA_M16;
      plateVramMb[i] = 1.75;
      plateMaterials[i] = 5;
      platePriority[i] = i < 2 ? 1 : i < 4 ? 2 : 3;
    } else if (i < M16_PLATE_COUNT + M17_PLATE_COUNT) {
      plateEra[i] = ERA_M17;
      plateVramMb[i] = 2.0;
      plateMaterials[i] = 6;
      const offset = i - M16_PLATE_COUNT;
      platePriority[i] = offset < 2 ? 2 : offset < 4 ? 3 : 4;
    } else {
      plateEra[i] = ERA_M18;
      plateVramMb[i] = 2.125;
      plateMaterials[i] = 6;
      const offset = i - (M16_PLATE_COUNT + M17_PLATE_COUNT);
      platePriority[i] = offset < 2 ? 4 : 5;
    }
  }

  if (options?.plateVramMb) {
    const len = Math.min(TOTAL_PLATE_COUNT, options.plateVramMb.length);
    for (let i = 0; i < len; i++) {
      const v = options.plateVramMb[i];
      if (Number.isFinite(v) && v >= 0) {
        plateVramMb[i] = v;
      }
    }
  }

  if (options?.plateMaterials) {
    const len = Math.min(TOTAL_PLATE_COUNT, options.plateMaterials.length);
    for (let i = 0; i < len; i++) {
      const m = options.plateMaterials[i];
      if (Number.isFinite(m) && m >= 0) {
        plateMaterials[i] = m | 0;
      }
    }
  }

  if (options?.platePriority) {
    const len = Math.min(TOTAL_PLATE_COUNT, options.platePriority.length);
    for (let i = 0; i < len; i++) {
      const p = options.platePriority[i];
      if (Number.isFinite(p) && p >= 0) {
        platePriority[i] = Math.min(255, p | 0);
      }
    }
  }

  const baseVramMb =
    options?.baseVramMb !== undefined && Number.isFinite(options.baseVramMb)
      ? Math.max(0, options.baseVramMb)
      : M18_CAREER_BASE_VRAM_MB;

  const baseMaterials =
    options?.baseMaterials !== undefined && Number.isFinite(options.baseMaterials)
      ? Math.max(0, options.baseMaterials | 0)
      : M18_BASE_MAT_COUNT;

  return {
    activeMask,
    plateVramMb,
    lastUsedFrame,
    plateEra,
    platePriority,
    plateMaterials,
    baseVramMb,
    baseMaterials,
    evictionCount: 0,
    lastEvictedCount: 0,
    lastFrameIdx: -1,
  };
}

/**
 * Reconciles active zone residency against unified M16+M17+M18 budgets (zero allocations).
 *
 * Enforces:
 *   - residentCount <= 4
 *   - m18ResidentCount <= 2
 *   - projectedCareerVramMb <= 350.0 MB
 *
 * Eviction order: non-active zone first -> lowest priority -> LRU -> lowest plate index.
 * Returns the resulting total resident plate count (0..4).
 */
export function reconcileZoneResidency(
  ledger: ResidencyLedger,
  activeZoneMask: number,
  frameIdx: number,
): number {
  const requestedMask = activeZoneMask & ALL_PLATES_MASK;
  let residentMask = ledger.activeMask[0] & ALL_PLATES_MASK;
  const safeFrame = frameIdx | 0;
  ledger.lastFrameIdx = safeFrame;

  const lru = ledger.lastUsedFrame;
  const era = ledger.plateEra;
  const prio = ledger.platePriority;
  const vram = ledger.plateVramMb;

  // 1. Touch LRU timestamp for already-resident plates that remain in the active zone.
  for (let i = 0; i < TOTAL_PLATE_COUNT; i++) {
    const bit = 1 << i;
    if ((residentMask & bit) !== 0 && (requestedMask & bit) !== 0) {
      lru[i] = safeFrame;
    }
  }

  let evictedThisStep = 0;

  // 2. Admit newly requested plates in descending priority order while honoring all caps.
  let pendingMask = requestedMask & ~residentMask;
  while (pendingMask !== 0) {
    const cand = selectNextAdmissionCandidate(ledger, pendingMask);
    if (cand === -1) {
      break;
    }
    const candBit = 1 << cand;
    pendingMask &= ~candBit;

    const candVram = vram[cand];
    // Reject plates that alone exceed the entire career VRAM target cap.
    if (ledger.baseVramMb + candVram > M18_CAREER_TARGET_VRAM_CAP_MB + VRAM_EPSILON_MB) {
      continue;
    }

    const candIsM18 = era[cand] === ERA_M18;
    const candPrio = prio[cand];
    let canAdmit = true;

    // 2a. Enforce M18 plate cap (<= 2).
    if (candIsM18) {
      while (popcount15(residentMask & M18_PLATES_MASK) >= M18_MAX_RESIDENT_PLATES) {
        const victim = selectEvictionVictim(ledger, residentMask, requestedMask, true);
        if (victim === -1) {
          canAdmit = false;
          break;
        }
        const victimActive = (requestedMask & (1 << victim)) !== 0;
        if (victimActive && prio[victim] >= candPrio) {
          canAdmit = false;
          break;
        }
        residentMask &= ~(1 << victim);
        evictedThisStep += 1;
      }
    }
    if (!canAdmit) {
      continue;
    }

    // 2b. Enforce total resident plate cap (<= 4).
    while (popcount15(residentMask) >= UNIFIED_MAX_RESIDENT_PLATES) {
      const victim = selectEvictionVictim(ledger, residentMask, requestedMask, false);
      if (victim === -1) {
        canAdmit = false;
        break;
      }
      const victimActive = (requestedMask & (1 << victim)) !== 0;
      if (victimActive && prio[victim] >= candPrio) {
        canAdmit = false;
        break;
      }
      residentMask &= ~(1 << victim);
      evictedThisStep += 1;
    }
    if (!canAdmit) {
      continue;
    }

    // 2c. Enforce target career VRAM cap (<= 350.0 MB).
    while (
      computeVramFromMask(ledger, residentMask) + candVram >
      M18_CAREER_TARGET_VRAM_CAP_MB + VRAM_EPSILON_MB
    ) {
      const victim = selectEvictionVictim(ledger, residentMask, requestedMask, false);
      if (victim === -1) {
        canAdmit = false;
        break;
      }
      const victimActive = (requestedMask & (1 << victim)) !== 0;
      if (victimActive && prio[victim] >= candPrio) {
        canAdmit = false;
        break;
      }
      residentMask &= ~(1 << victim);
      evictedThisStep += 1;
    }

    if (canAdmit) {
      residentMask |= candBit;
      lru[cand] = safeFrame;
    }
  }

  // 3. Post-enforcement safety pass (guards against externally mutated or over-cap state).
  while (popcount15(residentMask & M18_PLATES_MASK) > M18_MAX_RESIDENT_PLATES) {
    const victim = selectEvictionVictim(ledger, residentMask, requestedMask, true);
    if (victim === -1) {
      break;
    }
    residentMask &= ~(1 << victim);
    evictedThisStep += 1;
  }

  while (
    popcount15(residentMask) > UNIFIED_MAX_RESIDENT_PLATES ||
    computeVramFromMask(ledger, residentMask) >
      M18_CAREER_TARGET_VRAM_CAP_MB + VRAM_EPSILON_MB
  ) {
    const victim = selectEvictionVictim(ledger, residentMask, requestedMask, false);
    if (victim === -1) {
      break;
    }
    residentMask &= ~(1 << victim);
    evictedThisStep += 1;
  }

  ledger.activeMask[0] = residentMask >>> 0;
  ledger.lastEvictedCount = evictedThisStep;
  ledger.evictionCount += evictedThisStep;

  return popcount15(residentMask);
}

/**
 * Computes projected unified career VRAM in MiB (base + all currently resident plates).
 */
export function computeUnifiedVramMb(ledger: ResidencyLedger): number {
  return computeVramFromMask(ledger, ledger.activeMask[0]);
}

/**
 * Audits material and VRAM headroom against target (185 mats / 350 MB)
 * and hard (200 mats / 365 MB) M18 budgets.
 */
export function auditMaterialHeadroom(
  ledger: ResidencyLedger,
): MaterialHeadroomAudit {
  const mask = ledger.activeMask[0] & ALL_PLATES_MASK;
  const mats = ledger.plateMaterials;
  let totalMaterials = ledger.baseMaterials;

  for (let i = 0; i < TOTAL_PLATE_COUNT; i++) {
    if ((mask & (1 << i)) !== 0) {
      totalMaterials += mats[i];
    }
  }

  const residentPlates = popcount15(mask);
  const m18ResidentPlates = popcount15(mask & M18_PLATES_MASK);
  const vramMb = computeVramFromMask(ledger, mask);

  const targetHeadroom = M18_MAT_TARGET_CAP - totalMaterials;
  const hardHeadroom = M18_MAT_HARD_CAP - totalMaterials;
  const vramTargetHeadroomMb =
    Math.round((M18_CAREER_TARGET_VRAM_CAP_MB - vramMb) * 1000) / 1000;
  const vramHardHeadroomMb =
    Math.round((M18_CAREER_HARD_VRAM_CAP_MB - vramMb) * 1000) / 1000;

  return {
    residentPlates,
    m18ResidentPlates,
    totalMaterials,
    targetCap: M18_MAT_TARGET_CAP,
    hardCap: M18_MAT_HARD_CAP,
    targetHeadroom,
    hardHeadroom,
    withinTarget: totalMaterials <= M18_MAT_TARGET_CAP,
    withinHard: totalMaterials <= M18_MAT_HARD_CAP,
    vramMb,
    vramTargetHeadroomMb,
    vramHardHeadroomMb,
    vramWithinTarget: vramMb <= M18_CAREER_TARGET_VRAM_CAP_MB + VRAM_EPSILON_MB,
    vramWithinHard: vramMb <= M18_CAREER_HARD_VRAM_CAP_MB + VRAM_EPSILON_MB,
  };
}

export function countResidentPlates(ledger: ResidencyLedger): number {
  return popcount15(ledger.activeMask[0]);
}

export function countEraResidentPlates(
  ledger: ResidencyLedger,
  era: PlateEra,
): number {
  const mask = ledger.activeMask[0] & ALL_PLATES_MASK;
  if (era === ERA_M16) {
    return popcount15(mask & M16_PLATES_MASK);
  }
  if (era === ERA_M17) {
    return popcount15(mask & M17_PLATES_MASK);
  }
  return popcount15(mask & M18_PLATES_MASK);
}

export function isPlateResident(
  ledger: ResidencyLedger,
  plateIdx: number,
): boolean {
  if (!Number.isInteger(plateIdx) || plateIdx < 0 || plateIdx >= TOTAL_PLATE_COUNT) {
    return false;
  }
  return (ledger.activeMask[0] & (1 << plateIdx)) !== 0;
}
