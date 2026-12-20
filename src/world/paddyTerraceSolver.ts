/**
 * Binary longest-axis paddy terrace subdivision and raster bench stamp solver
 * for sloped alluvial fan agricultural parcels (e.g., Chishang / East Rift Valley).
 *
 * Local-to-world rotation convention (CCW in X-Z plane, X -> Z, `rotationRad` in radians):
 *   `wx = centerX + lx * Math.cos(rotationRad) - lz * Math.sin(rotationRad)`
 *   `wz = centerZ + lx * Math.sin(rotationRad) + lz * Math.cos(rotationRad)`
 *
 * World `corners` order for half-extents `hx = sizeX / 2`, `hz = sizeZ / 2`:
 *   0: `(-hx, -hz)`
 *   1: `(+hx, -hz)`
 *   2: `(+hx, +hz)`
 *   3: `(-hx, +hz)`
 */

export interface PaddyParcelInput {
  id: string;
  centerX: number;
  centerZ: number;
  sizeX: number;
  sizeZ: number;
  rotationRad?: number;
}

export interface SolvedPaddyParcel {
  id: string;
  parentId: string;
  centerX: number;
  centerZ: number;
  sizeX: number;
  sizeZ: number;
  rotationRad: number;
  groundY: number;
  waterY: number;
  minDepthM: number;
  maxDepthM: number;
  corners: [number, number][];
}

export interface BenchStamp {
  id: string;
  parentId: string;
  centerX: number;
  centerZ: number;
  sizeX: number;
  sizeZ: number;
  rotationRad: number;
  targetY: number;
  blendRadiusM: number;
}

export interface PaddyTerraceOptions {
  maxSkirtM?: number;
  maxSubParcelSpanM?: number;
  blendRadiusM?: number;
  targetWaterDepthM?: number;
}

export interface PaddyTerraceResult {
  subParcels: SolvedPaddyParcel[];
  rasterBenchStamps: BenchStamp[];
}

const DEFAULT_MAX_SKIRT_M = 0.45;
const MIN_SKIRT_OR_DEPTH_M = 0.10;
const DEFAULT_MAX_SUB_PARCEL_SPAN_M = 32;
const DEFAULT_BLEND_RADIUS_M = 10;
const MIN_BLEND_RADIUS_M = 8;
const MAX_BLEND_RADIUS_M = 14;
const DEFAULT_TARGET_WATER_DEPTH_M = 0.14;
const MAX_LEAF_RELIEF_M = 0.40;
const MAX_SPLIT_DEPTH = 8;
const MIN_SPLIT_SPAN_M = 2;

interface NormalizedRegion {
  id: string;
  parentId: string;
  centerX: number;
  centerZ: number;
  sizeX: number;
  sizeZ: number;
  rotationRad: number;
}

/**
 * Sorts `arr` ascending in place via insertion sort (fast and allocation-free on small grids)
 * and returns its statistical median:
 * - Odd length `n`: middle element at index `(n - 1) / 2` (index `12` for the 25-point sample grid).
 * - Even length `n`: arithmetic mean of the two middle elements at `n / 2 - 1` and `n / 2`.
 */
function sortAndComputeMedian(arr: number[]): number {
  const n = arr.length;
  for (let i = 1; i < n; i++) {
    const cur = arr[i];
    let j = i - 1;
    while (j >= 0 && arr[j] > cur) {
      arr[j + 1] = arr[j];
      j--;
    }
    arr[j + 1] = cur;
  }
  const mid = n >> 1;
  if ((n & 1) === 1) {
    return arr[mid];
  }
  return 0.5 * (arr[mid - 1] + arr[mid]);
}

/**
 * Computes the 4 CCW world `[x, z]` corners of a region from local
 * `(-hx, -hz)`, `(+hx, -hz)`, `(+hx, +hz)`, `(-hx, +hz)`.
 */
function computeRegionCorners(
  centerX: number,
  centerZ: number,
  sizeX: number,
  sizeZ: number,
  cosR: number,
  sinR: number
): [number, number][] {
  const hx = sizeX * 0.5;
  const hz = sizeZ * 0.5;

  const hxCos = hx * cosR;
  const hxSin = hx * sinR;
  const hzCos = hz * cosR;
  const hzSin = hz * sinR;

  return [
    [centerX - hxCos + hzSin, centerZ - hxSin - hzCos],
    [centerX + hxCos + hzSin, centerZ + hxSin - hzCos],
    [centerX + hxCos - hzSin, centerZ + hxSin + hzCos],
    [centerX - hxCos - hzSin, centerZ - hxSin + hzCos],
  ];
}

/**
 * Recursively subdivides a paddy region along its longest local axis (`sizeX >= sizeZ` -> X, else Z)
 * in depth-first order (`#0` negative local half before `#1` positive local half) until
 * `relief <= 0.40` m and `max(sizeX, sizeZ) <= maxSubParcelSpanM`, or the hard recursion floor
 * (`depth === 8` or `max(sizeX, sizeZ) <= 2` m) is reached.
 */
function subdivideAndEmit(
  id: string,
  parentId: string,
  centerX: number,
  centerZ: number,
  sizeX: number,
  sizeZ: number,
  rotationRad: number,
  cosR: number,
  sinR: number,
  depth: number,
  sampleGroundY: (x: number, z: number) => number,
  maxSubParcelSpanM: number,
  effectiveTargetDepthM: number,
  effectiveBlendRadiusM: number,
  scratchSamples: number[],
  outParcels: SolvedPaddyParcel[],
  outStamps: BenchStamp[]
): void {
  let k = 0;
  let minH = Infinity;
  let maxH = -Infinity;

  for (let i = 0; i <= 4; i++) {
    const lx = (-0.5 + i * 0.25) * sizeX;
    const lxCos = lx * cosR;
    const lxSin = lx * sinR;
    for (let j = 0; j <= 4; j++) {
      const lz = (-0.5 + j * 0.25) * sizeZ;
      const wx = centerX + lxCos - lz * sinR;
      const wz = centerZ + lxSin + lz * cosR;
      const h = sampleGroundY(wx, wz);
      if (typeof h !== 'number' || !Number.isFinite(h)) {
        throw new RangeError('solvePaddyTerraces: sampleGroundY returned a non-finite height');
      }
      scratchSamples[k++] = h;
      if (h < minH) {
        minH = h;
      }
      if (h > maxH) {
        maxH = h;
      }
    }
  }

  const relief = maxH - minH;
  const maxSpan = sizeX >= sizeZ ? sizeX : sizeZ;
  const shouldSplit = relief > MAX_LEAF_RELIEF_M || maxSpan > maxSubParcelSpanM;
  const canSplit = depth < MAX_SPLIT_DEPTH && maxSpan > MIN_SPLIT_SPAN_M;

  if (shouldSplit && canSplit) {
    if (sizeX >= sizeZ) {
      const childSizeX = sizeX * 0.5;
      const offset = sizeX * 0.25;
      const dx = offset * cosR;
      const dz = offset * sinR;

      subdivideAndEmit(
        `${id}#0`,
        parentId,
        centerX - dx,
        centerZ - dz,
        childSizeX,
        sizeZ,
        rotationRad,
        cosR,
        sinR,
        depth + 1,
        sampleGroundY,
        maxSubParcelSpanM,
        effectiveTargetDepthM,
        effectiveBlendRadiusM,
        scratchSamples,
        outParcels,
        outStamps
      );

      subdivideAndEmit(
        `${id}#1`,
        parentId,
        centerX + dx,
        centerZ + dz,
        childSizeX,
        sizeZ,
        rotationRad,
        cosR,
        sinR,
        depth + 1,
        sampleGroundY,
        maxSubParcelSpanM,
        effectiveTargetDepthM,
        effectiveBlendRadiusM,
        scratchSamples,
        outParcels,
        outStamps
      );
    } else {
      const childSizeZ = sizeZ * 0.5;
      const offset = sizeZ * 0.25;
      const dx = -offset * sinR;
      const dz = offset * cosR;

      subdivideAndEmit(
        `${id}#0`,
        parentId,
        centerX - dx,
        centerZ - dz,
        sizeX,
        childSizeZ,
        rotationRad,
        cosR,
        sinR,
        depth + 1,
        sampleGroundY,
        maxSubParcelSpanM,
        effectiveTargetDepthM,
        effectiveBlendRadiusM,
        scratchSamples,
        outParcels,
        outStamps
      );

      subdivideAndEmit(
        `${id}#1`,
        parentId,
        centerX + dx,
        centerZ + dz,
        sizeX,
        childSizeZ,
        rotationRad,
        cosR,
        sinR,
        depth + 1,
        sampleGroundY,
        maxSubParcelSpanM,
        effectiveTargetDepthM,
        effectiveBlendRadiusM,
        scratchSamples,
        outParcels,
        outStamps
      );
    }
    return;
  }

  const groundY = sortAndComputeMedian(scratchSamples);
  const waterY = groundY + effectiveTargetDepthM;
  const minDepthM = waterY - maxH;
  const maxDepthM = waterY - minH;
  const corners = computeRegionCorners(centerX, centerZ, sizeX, sizeZ, cosR, sinR);

  outParcels.push({
    id,
    parentId,
    centerX,
    centerZ,
    sizeX,
    sizeZ,
    rotationRad,
    groundY,
    waterY,
    minDepthM,
    maxDepthM,
    corners,
  });

  outStamps.push({
    id,
    parentId,
    centerX,
    centerZ,
    sizeX,
    sizeZ,
    rotationRad,
    targetY: groundY,
    blendRadiusM: effectiveBlendRadiusM,
  });
}

/**
 * Subdivides input paddy parcels into terraced leaf sub-parcels and paired terrain raster
 * bench stamps without mutating input objects:
 *
 * - Evaluates a 5x5 (25-point) local grid transformed by `wx = cx + lx*cos(r) - lz*sin(r)`,
 *   `wz = cz + lx*sin(r) + lz*cos(r)`.
 * - Splits binary along longest local axis (`sizeX >= sizeZ` -> X tie-break) while
 *   `relief > 0.40` m or `max(sizeX, sizeZ) > maxSubParcelSpanM`, subject to hard floor
 *   `depth < 8` and `max(sizeX, sizeZ) > 2` m.
 * - Sets leaf `groundY` to the 25-sample median (index 12 when sorted ascending; average of
 *   the two middle elements for even-length arrays), `waterY = groundY + clamp(targetWaterDepthM, 0.10, maxSkirtM)`,
 *   and `blendRadiusM = clamp(opts.blendRadiusM ?? 10, 8, 14)`.
 *
 * @param parcels Read-only array of uniquely identified paddy parcels.
 * @param sampleGroundY Deterministic terrain height sampler `(x, z) => number` in metres.
 * @param opts Optional skirt, span, blend radius, and water depth parameters.
 * @returns `{ subParcels, rasterBenchStamps }` in matching depth-first order.
 * @throws {RangeError} On invalid parcel, duplicate ID, option value, or non-finite sampled height.
 */
export function solvePaddyTerraces(
  parcels: readonly PaddyParcelInput[],
  sampleGroundY: (x: number, z: number) => number,
  opts?: PaddyTerraceOptions
): PaddyTerraceResult {
  if (!Array.isArray(parcels)) {
    throw new RangeError('solvePaddyTerraces: parcels must be an array');
  }
  if (typeof sampleGroundY !== 'function') {
    throw new RangeError('solvePaddyTerraces: sampleGroundY must be a function');
  }
  if (opts !== undefined && (opts === null || typeof opts !== 'object' || Array.isArray(opts))) {
    throw new RangeError('solvePaddyTerraces: opts must be an object when provided');
  }

  const maxSkirtM = opts?.maxSkirtM !== undefined ? opts.maxSkirtM : DEFAULT_MAX_SKIRT_M;
  if (typeof maxSkirtM !== 'number' || !Number.isFinite(maxSkirtM) || maxSkirtM < MIN_SKIRT_OR_DEPTH_M) {
    throw new RangeError('solvePaddyTerraces: maxSkirtM must be finite and >= 0.10');
  }

  const maxSubParcelSpanM =
    opts?.maxSubParcelSpanM !== undefined ? opts.maxSubParcelSpanM : DEFAULT_MAX_SUB_PARCEL_SPAN_M;
  if (typeof maxSubParcelSpanM !== 'number' || !Number.isFinite(maxSubParcelSpanM) || maxSubParcelSpanM <= 0) {
    throw new RangeError('solvePaddyTerraces: maxSubParcelSpanM must be finite and > 0');
  }

  const rawTargetWaterDepthM =
    opts?.targetWaterDepthM !== undefined ? opts.targetWaterDepthM : DEFAULT_TARGET_WATER_DEPTH_M;
  if (typeof rawTargetWaterDepthM !== 'number' || !Number.isFinite(rawTargetWaterDepthM)) {
    throw new RangeError('solvePaddyTerraces: targetWaterDepthM must be finite');
  }

  const rawBlendRadiusM =
    opts?.blendRadiusM !== undefined ? opts.blendRadiusM : DEFAULT_BLEND_RADIUS_M;
  if (typeof rawBlendRadiusM !== 'number' || !Number.isFinite(rawBlendRadiusM)) {
    throw new RangeError('solvePaddyTerraces: blendRadiusM must be finite');
  }

  const effectiveTargetDepthM = Math.min(
    maxSkirtM,
    Math.max(MIN_SKIRT_OR_DEPTH_M, rawTargetWaterDepthM)
  );
  const effectiveBlendRadiusM = Math.min(
    MAX_BLEND_RADIUS_M,
    Math.max(MIN_BLEND_RADIUS_M, rawBlendRadiusM)
  );

  if (parcels.length === 0) {
    return { subParcels: [], rasterBenchStamps: [] };
  }

  const roots = new Array<NormalizedRegion>(parcels.length);
  const sortedIds = new Array<string>(parcels.length);

  for (let i = 0; i < parcels.length; i++) {
    const p = parcels[i];
    if (p === null || typeof p !== 'object' || Array.isArray(p)) {
      throw new RangeError(`solvePaddyTerraces: parcel at index ${i} must be an object`);
    }
    if (typeof p.id !== 'string' || p.id.trim().length === 0) {
      throw new RangeError(`solvePaddyTerraces: parcel at index ${i} must have a non-empty string id`);
    }
    if (!Number.isFinite(p.centerX) || !Number.isFinite(p.centerZ)) {
      throw new RangeError(`solvePaddyTerraces: parcel "${p.id}" centerX/centerZ must be finite`);
    }
    if (!Number.isFinite(p.sizeX) || p.sizeX <= 0 || !Number.isFinite(p.sizeZ) || p.sizeZ <= 0) {
      throw new RangeError(`solvePaddyTerraces: parcel "${p.id}" sizeX/sizeZ must be finite and > 0`);
    }
    let rotationRad = 0;
    if (p.rotationRad !== undefined) {
      if (typeof p.rotationRad !== 'number' || !Number.isFinite(p.rotationRad)) {
        throw new RangeError(`solvePaddyTerraces: parcel "${p.id}" rotationRad must be finite`);
      }
      rotationRad = p.rotationRad;
    }

    sortedIds[i] = p.id;
    roots[i] = {
      id: p.id,
      parentId: p.id,
      centerX: p.centerX,
      centerZ: p.centerZ,
      sizeX: p.sizeX,
      sizeZ: p.sizeZ,
      rotationRad,
    };
  }

  sortedIds.sort();
  for (let i = 1; i < sortedIds.length; i++) {
    if (sortedIds[i] === sortedIds[i - 1]) {
      throw new RangeError(`solvePaddyTerraces: duplicate parcel id "${sortedIds[i]}"`);
    }
  }

  const scratchSamples: number[] = [
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  ];
  const subParcels: SolvedPaddyParcel[] = [];
  const rasterBenchStamps: BenchStamp[] = [];

  for (let i = 0; i < roots.length; i++) {
    const root = roots[i];
    const cosR = Math.cos(root.rotationRad);
    const sinR = Math.sin(root.rotationRad);
    subdivideAndEmit(
      root.id,
      root.parentId,
      root.centerX,
      root.centerZ,
      root.sizeX,
      root.sizeZ,
      root.rotationRad,
      cosR,
      sinR,
      0,
      sampleGroundY,
      maxSubParcelSpanM,
      effectiveTargetDepthM,
      effectiveBlendRadiusM,
      scratchSamples,
      subParcels,
      rasterBenchStamps
    );
  }

  return {
    subParcels,
    rasterBenchStamps,
  };
}
