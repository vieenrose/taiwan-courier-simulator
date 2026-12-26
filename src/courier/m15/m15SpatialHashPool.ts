/**
 * Milestone 15 (v3.0 Living Taiwan World) — Zero-GC Fixed-Capacity 2D Intrusive-List Spatial Hash.
 * Pure TypeScript over pre-allocated TypedArrays; zero per-tick object or array allocations.
 */

import {
  MAX_SPATIAL_AGENTS,
  SPATIAL_HASH_BUCKETS,
  SPATIAL_HASH_CELL_SIZE_M,
} from './m15LivingWorldContracts';

export interface SpatialHashPool {
  readonly cellSizeM: number;
  readonly invCellSizeM: number;
  readonly buckets: number;
  readonly bucketMask: number;
  readonly toroidalSide: number;
  readonly toroidalMask: number;
  readonly maxAgents: number;
  readonly bucketHeads: Int32Array;
  readonly nextLinks: Int32Array;
  readonly bucketSlots: Int32Array;
  readonly activeMask: Uint8Array;
  readonly posX: Float32Array;
  readonly posZ: Float32Array;
  readonly cosH: Float32Array;
  readonly sinH: Float32Array;
  readonly halfLen: Float32Array;
  readonly halfWid: Float32Array;
  readonly velX: Float32Array;
  readonly velZ: Float32Array;
  readonly boundRadius: Float32Array;
  readonly visitedStamp: Uint32Array;
  activeCount: number;
  maxAgentRadiusM: number;
  queryGeneration: number;
}

export function createSpatialHashPool(
  cellSizeM: number = SPATIAL_HASH_CELL_SIZE_M,
  buckets: number = SPATIAL_HASH_BUCKETS,
  maxAgents: number = MAX_SPATIAL_AGENTS,
): SpatialHashPool {
  if (!(cellSizeM > 0.0) || !Number.isFinite(cellSizeM)) {
    throw new RangeError('cellSizeM must be a positive finite number');
  }
  const normalizedBuckets = Math.trunc(buckets);
  if (normalizedBuckets < 16 || (normalizedBuckets & (normalizedBuckets - 1)) !== 0) {
    throw new RangeError('buckets must be a power of two >= 16');
  }
  const normalizedMaxAgents = Math.trunc(maxAgents);
  if (normalizedMaxAgents < 1 || normalizedMaxAgents > 65535) {
    throw new RangeError('maxAgents must be within [1, 65535]');
  }

  const sqrtSide = Math.round(Math.sqrt(normalizedBuckets));
  const isSquareToroid =
    sqrtSide * sqrtSide === normalizedBuckets && (sqrtSide & (sqrtSide - 1)) === 0;

  const bucketHeads = new Int32Array(normalizedBuckets);
  bucketHeads.fill(-1);
  const nextLinks = new Int32Array(normalizedMaxAgents);
  nextLinks.fill(-1);
  const bucketSlots = new Int32Array(normalizedMaxAgents);
  bucketSlots.fill(-1);

  return {
    cellSizeM,
    invCellSizeM: 1.0 / cellSizeM,
    buckets: normalizedBuckets,
    bucketMask: normalizedBuckets - 1,
    toroidalSide: isSquareToroid ? sqrtSide : 0,
    toroidalMask: isSquareToroid ? sqrtSide - 1 : 0,
    maxAgents: normalizedMaxAgents,
    bucketHeads,
    nextLinks,
    bucketSlots,
    activeMask: new Uint8Array(normalizedMaxAgents),
    posX: new Float32Array(normalizedMaxAgents),
    posZ: new Float32Array(normalizedMaxAgents),
    cosH: new Float32Array(normalizedMaxAgents),
    sinH: new Float32Array(normalizedMaxAgents),
    halfLen: new Float32Array(normalizedMaxAgents),
    halfWid: new Float32Array(normalizedMaxAgents),
    velX: new Float32Array(normalizedMaxAgents),
    velZ: new Float32Array(normalizedMaxAgents),
    boundRadius: new Float32Array(normalizedMaxAgents),
    visitedStamp: new Uint32Array(normalizedMaxAgents),
    activeCount: 0,
    maxAgentRadiusM: 0.0,
    queryGeneration: 0,
  };
}

export function resetSpatialHash(pool: SpatialHashPool): void {
  pool.bucketHeads.fill(-1);
  pool.nextLinks.fill(-1);
  pool.bucketSlots.fill(-1);
  pool.activeMask.fill(0);
  pool.activeCount = 0;
  pool.maxAgentRadiusM = 0.0;
}

export function hashGridCell2d(pool: SpatialHashPool, cx: number, cz: number): number {
  const ix = cx | 0;
  const iz = cz | 0;
  if (pool.toroidalSide > 0) {
    const mask = pool.toroidalMask;
    return (ix & mask) + (iz & mask) * pool.toroidalSide;
  }
  const h = Math.imul(ix, 73856093) ^ Math.imul(iz, 19349663);
  return h & pool.bucketMask;
}

function unlinkSlotFromBucket(pool: SpatialHashPool, slot: number): void {
  const prevBucket = pool.bucketSlots[slot];
  if (prevBucket < 0) {
    return;
  }
  let head = pool.bucketHeads[prevBucket];
  let prev = -1;
  while (head !== -1) {
    if (head === slot) {
      if (prev === -1) {
        pool.bucketHeads[prevBucket] = pool.nextLinks[slot];
      } else {
        pool.nextLinks[prev] = pool.nextLinks[slot];
      }
      pool.nextLinks[slot] = -1;
      pool.bucketSlots[slot] = -1;
      return;
    }
    prev = head;
    head = pool.nextLinks[head];
  }
}

function advanceQueryStamp(pool: SpatialHashPool): number {
  let stamp = (pool.queryGeneration + 1) >>> 0;
  if (stamp === 0) {
    pool.visitedStamp.fill(0);
    stamp = 1;
  }
  pool.queryGeneration = stamp;
  return stamp;
}

export function insertAgentObb(
  pool: SpatialHashPool,
  slot: number,
  x: number,
  z: number,
  cosH: number,
  sinH: number,
  halfLen: number,
  halfWid: number,
  vx: number,
  vz: number,
): boolean {
  const idx = Math.trunc(slot);
  if (idx < 0 || idx >= pool.maxAgents) {
    return false;
  }
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(z) ||
    !Number.isFinite(cosH) ||
    !Number.isFinite(sinH) ||
    !Number.isFinite(halfLen) ||
    !Number.isFinite(halfWid) ||
    !Number.isFinite(vx) ||
    !Number.isFinite(vz)
  ) {
    return false;
  }

  if (pool.activeMask[idx] === 1) {
    unlinkSlotFromBucket(pool, idx);
  } else {
    pool.activeMask[idx] = 1;
    pool.activeCount += 1;
  }

  const norm = Math.hypot(cosH, sinH);
  const nCos = norm > 1e-6 ? cosH / norm : 1.0;
  const nSin = norm > 1e-6 ? sinH / norm : 0.0;
  const safeHalfLen = Math.max(0.0, halfLen);
  const safeHalfWid = Math.max(0.0, halfWid);
  const radius = Math.hypot(safeHalfLen, safeHalfWid);

  pool.posX[idx] = x;
  pool.posZ[idx] = z;
  pool.cosH[idx] = nCos;
  pool.sinH[idx] = nSin;
  pool.halfLen[idx] = safeHalfLen;
  pool.halfWid[idx] = safeHalfWid;
  pool.velX[idx] = vx;
  pool.velZ[idx] = vz;
  pool.boundRadius[idx] = radius;

  if (radius > pool.maxAgentRadiusM) {
    pool.maxAgentRadiusM = radius;
  }

  const cx = Math.floor(x * pool.invCellSizeM);
  const cz = Math.floor(z * pool.invCellSizeM);
  const bucket = hashGridCell2d(pool, cx, cz);

  pool.nextLinks[idx] = pool.bucketHeads[bucket];
  pool.bucketHeads[bucket] = idx;
  pool.bucketSlots[idx] = bucket;
  return true;
}

export function queryNeighborsInto(
  pool: SpatialHashPool,
  x: number,
  z: number,
  radiusM: number,
  outSlotsUint16: Uint16Array,
): number {
  const cap = outSlotsUint16.length;
  if (cap === 0 || pool.activeCount === 0 || !Number.isFinite(x) || !Number.isFinite(z)) {
    return 0;
  }
  const safeRadius = Math.max(0.0, Number.isFinite(radiusM) ? radiusM : 0.0);
  const radiusSq = safeRadius * safeRadius;
  const reach = safeRadius + pool.maxAgentRadiusM;

  const minCx = Math.floor((x - reach) * pool.invCellSizeM);
  const maxCx = Math.floor((x + reach) * pool.invCellSizeM);
  const minCz = Math.floor((z - reach) * pool.invCellSizeM);
  const maxCz = Math.floor((z + reach) * pool.invCellSizeM);

  const stamp = advanceQueryStamp(pool);
  let count = 0;

  const maxSpan = pool.toroidalSide > 0 ? pool.toroidalSide : pool.buckets;
  const endCx = Math.min(maxCx, minCx + maxSpan - 1);
  const endCz = Math.min(maxCz, minCz + maxSpan - 1);

  for (let cz = minCz; cz <= endCz; cz += 1) {
    for (let cx = minCx; cx <= endCx; cx += 1) {
      const bucket = hashGridCell2d(pool, cx, cz);
      let slot = pool.bucketHeads[bucket];
      while (slot !== -1) {
        if (pool.visitedStamp[slot] !== stamp) {
          pool.visitedStamp[slot] = stamp;
          const dx = x - pool.posX[slot];
          const dz = z - pool.posZ[slot];
          const c = pool.cosH[slot];
          const s = pool.sinH[slot];
          const localFwd = dx * c + dz * s;
          const localLat = -dx * s + dz * c;
          const exFwd = Math.max(0.0, Math.abs(localFwd) - pool.halfLen[slot]);
          const exLat = Math.max(0.0, Math.abs(localLat) - pool.halfWid[slot]);
          if (exFwd * exFwd + exLat * exLat <= radiusSq) {
            outSlotsUint16[count] = slot;
            count += 1;
            if (count >= cap) {
              return count;
            }
          }
        }
        slot = pool.nextLinks[slot];
      }
    }
  }

  return count;
}

export function computeObbOverlap(
  ax: number,
  az: number,
  aCosH: number,
  aSinH: number,
  aHalfLen: number,
  aHalfWid: number,
  bx: number,
  bz: number,
  bCosH: number,
  bSinH: number,
  bHalfLen: number,
  bHalfWid: number,
): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  const eps = 1e-6;

  // Axis 1: A forward (aCosH, aSinH)
  const ux1 = aCosH;
  const uz1 = aSinH;
  const dist1 = Math.abs(dx * ux1 + dz * uz1);
  const extB1 =
    bHalfLen * Math.abs(bCosH * ux1 + bSinH * uz1) +
    bHalfWid * Math.abs(-bSinH * ux1 + bCosH * uz1);
  if (dist1 >= aHalfLen + extB1 - eps) {
    return false;
  }

  // Axis 2: A lateral (-aSinH, aCosH)
  const ux2 = -aSinH;
  const uz2 = aCosH;
  const dist2 = Math.abs(dx * ux2 + dz * uz2);
  const extB2 =
    bHalfLen * Math.abs(bCosH * ux2 + bSinH * uz2) +
    bHalfWid * Math.abs(-bSinH * ux2 + bCosH * uz2);
  if (dist2 >= aHalfWid + extB2 - eps) {
    return false;
  }

  // Axis 3: B forward (bCosH, bSinH)
  const ux3 = bCosH;
  const uz3 = bSinH;
  const dist3 = Math.abs(dx * ux3 + dz * uz3);
  const extA3 =
    aHalfLen * Math.abs(aCosH * ux3 + aSinH * uz3) +
    aHalfWid * Math.abs(-aSinH * ux3 + aCosH * uz3);
  if (dist3 >= extA3 + bHalfLen - eps) {
    return false;
  }

  // Axis 4: B lateral (-bSinH, bCosH)
  const ux4 = -bSinH;
  const uz4 = bCosH;
  const dist4 = Math.abs(dx * ux4 + dz * uz4);
  const extA4 =
    aHalfLen * Math.abs(aCosH * ux4 + aSinH * uz4) +
    aHalfWid * Math.abs(-aSinH * ux4 + aCosH * uz4);
  if (dist4 >= extA4 + bHalfWid - eps) {
    return false;
  }

  return true;
}

export function computeSlotObbOverlap(
  pool: SpatialHashPool,
  slotA: number,
  slotB: number,
): boolean {
  if (
    slotA < 0 ||
    slotA >= pool.maxAgents ||
    slotB < 0 ||
    slotB >= pool.maxAgents ||
    slotA === slotB
  ) {
    return false;
  }
  if (pool.activeMask[slotA] === 0 || pool.activeMask[slotB] === 0) {
    return false;
  }
  return computeObbOverlap(
    pool.posX[slotA],
    pool.posZ[slotA],
    pool.cosH[slotA],
    pool.sinH[slotA],
    pool.halfLen[slotA],
    pool.halfWid[slotA],
    pool.posX[slotB],
    pool.posZ[slotB],
    pool.cosH[slotB],
    pool.sinH[slotB],
    pool.halfLen[slotB],
    pool.halfWid[slotB],
  );
}

/**
 * Computes minimum Time-To-Collision (seconds) along a forward swept corridor
 * relative to `observerSlot`, shifted laterally by `laneLateralOffsetM`
 * (`+` = left/opposing passing lane, `-` = right shoulder/curb).
 * Returns `Number.POSITIVE_INFINITY` if no collision occurs within lookahead corridor.
 */
export function computeCorridorMinTtcSec(
  pool: SpatialHashPool,
  observerSlot: number,
  lookaheadM: number,
  laneLateralOffsetM: number,
  corridorHalfWidthM?: number,
  corridorDirCos?: number,
  corridorDirSin?: number,
): number {
  const obs = Math.trunc(observerSlot);
  if (obs < 0 || obs >= pool.maxAgents || pool.activeMask[obs] === 0) {
    return Number.POSITIVE_INFINITY;
  }
  const safeLookahead = Math.max(0.0, Number.isFinite(lookaheadM) ? lookaheadM : 0.0);
  if (safeLookahead <= 0.0) {
    return Number.POSITIVE_INFINITY;
  }

  const ox = pool.posX[obs];
  const oz = pool.posZ[obs];
  const useExplicitDir =
    corridorDirCos !== undefined &&
    corridorDirSin !== undefined &&
    Number.isFinite(corridorDirCos) &&
    Number.isFinite(corridorDirSin);
  const oCos = useExplicitDir ? corridorDirCos : pool.cosH[obs];
  const oSin = useExplicitDir ? corridorDirSin : pool.sinH[obs];
  const oHalfLen = pool.halfLen[obs];
  const oHalfWid =
    corridorHalfWidthM !== undefined && Number.isFinite(corridorHalfWidthM)
      ? Math.max(0.1, corridorHalfWidthM)
      : Math.max(0.25, pool.halfWid[obs]);
  const rawOvx = pool.velX[obs];
  const rawOvz = pool.velZ[obs];
  // Project observer velocity onto corridor axis when explicit lane direction is supplied
  const oFwdSpeed = rawOvx * oCos + rawOvz * oSin;
  const ovx = useExplicitDir ? oCos * oFwdSpeed : rawOvx;
  const ovz = useExplicitDir ? oSin * oFwdSpeed : rawOvz;

  // Build world-space AABB covering the swept corridor + agent radii for spatial hash lookup
  const startCenterX = ox - oSin * laneLateralOffsetM;
  const startCenterZ = oz + oCos * laneLateralOffsetM;
  const endCenterX = startCenterX + oCos * safeLookahead;
  const endCenterZ = startCenterZ + oSin * safeLookahead;
  const pad = oHalfLen + oHalfWid + pool.maxAgentRadiusM + 4.0;

  const minWx = Math.min(startCenterX, endCenterX) - pad;
  const maxWx = Math.max(startCenterX, endCenterX) + pad;
  const minWz = Math.min(startCenterZ, endCenterZ) - pad;
  const maxWz = Math.max(startCenterZ, endCenterZ) + pad;

  const minCx = Math.floor(minWx * pool.invCellSizeM);
  const maxCx = Math.floor(maxWx * pool.invCellSizeM);
  const minCz = Math.floor(minWz * pool.invCellSizeM);
  const maxCz = Math.floor(maxWz * pool.invCellSizeM);

  const stamp = advanceQueryStamp(pool);
  pool.visitedStamp[obs] = stamp;

  const maxSpan = pool.toroidalSide > 0 ? pool.toroidalSide : pool.buckets;
  const endCx = Math.min(maxCx, minCx + maxSpan - 1);
  const endCz = Math.min(maxCz, minCz + maxSpan - 1);

  let minTtc = Number.POSITIVE_INFINITY;
  const maxHorizonSec = 60.0;

  for (let cz = minCz; cz <= endCz; cz += 1) {
    for (let cx = minCx; cx <= endCx; cx += 1) {
      const bucket = hashGridCell2d(pool, cx, cz);
      let j = pool.bucketHeads[bucket];
      while (j !== -1) {
        if (pool.visitedStamp[j] !== stamp) {
          pool.visitedStamp[j] = stamp;

          const dx = pool.posX[j] - ox;
          const dz = pool.posZ[j] - oz;
          const relFwd0 = dx * oCos + dz * oSin;
          const relLat0 = -dx * oSin + dz * oCos - laneLateralOffsetM;

          const jCos = pool.cosH[j];
          const jSin = pool.sinH[j];
          const jCosRel = jCos * oCos + jSin * oSin;
          const jSinRel = jSin * oCos - jCos * oSin;
          const projFwd =
            pool.halfLen[j] * Math.abs(jCosRel) + pool.halfWid[j] * Math.abs(jSinRel) + oHalfLen;
          const projLat =
            pool.halfLen[j] * Math.abs(jSinRel) + pool.halfWid[j] * Math.abs(jCosRel) + oHalfWid;

          if (relFwd0 >= -projFwd && relFwd0 <= safeLookahead + projFwd) {
            const dvx = pool.velX[j] - ovx;
            const dvz = pool.velZ[j] - ovz;
            const relVfwd = dvx * oCos + dvz * oSin;
            const relVlat = -dvx * oSin + dvz * oCos;

            // Forward slab [-projFwd, +projFwd]
            let valid = true;
            let tEnterFwd = 0.0;
            let tExitFwd = Number.POSITIVE_INFINITY;

            if (Math.abs(relFwd0) <= projFwd) {
              tEnterFwd = 0.0;
              if (Math.abs(relVfwd) > 1e-5) {
                tExitFwd =
                  relVfwd > 0.0 ? (projFwd - relFwd0) / relVfwd : (-projFwd - relFwd0) / relVfwd;
              }
            } else if (relFwd0 > projFwd) {
              if (relVfwd >= -1e-5) {
                valid = false;
              } else {
                tEnterFwd = (projFwd - relFwd0) / relVfwd;
                tExitFwd = (-projFwd - relFwd0) / relVfwd;
              }
            } else {
              valid = false;
            }

            // Lateral slab [-projLat, +projLat]
            let tEnterLat = 0.0;
            let tExitLat = Number.POSITIVE_INFINITY;
            if (valid) {
              if (Math.abs(relLat0) <= projLat) {
                tEnterLat = 0.0;
                if (Math.abs(relVlat) > 1e-5) {
                  tExitLat =
                    relVlat > 0.0 ? (projLat - relLat0) / relVlat : (-projLat - relLat0) / relVlat;
                }
              } else if (Math.abs(relVlat) <= 1e-5) {
                valid = false;
              } else {
                const t1 = (projLat - relLat0) / relVlat;
                const t2 = (-projLat - relLat0) / relVlat;
                tEnterLat = Math.min(t1, t2);
                tExitLat = Math.max(t1, t2);
                if (tExitLat < 0.0) {
                  valid = false;
                }
              }
            }

            if (valid) {
              const tEnter = Math.max(0.0, tEnterFwd, tEnterLat);
              const tExit = Math.min(tExitFwd, tExitLat);
              if (tEnter <= tExit && tEnter <= maxHorizonSec && tEnter < minTtc) {
                minTtc = tEnter;
              }
            }
          }
        }
        j = pool.nextLinks[j];
      }
    }
  }

  return minTtc;
}
