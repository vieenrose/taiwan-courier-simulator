/**
 * Provenance — Phase 16 WP16.1 DTM sampler (Gate 1a 16-bit ingest contract).
 * Copied verbatim from Gemini Web Task Bridge package
 * answers/taiwan_phase16_dtm_ingest/src/dtmSampler.ts
 * (SHA-256 b516dcaa172ec72a07193cbf21ae58c95512a5d469b0c8cf25ae4fc18f03400d).
 * Repo adaptation: this provenance header only; zero logic/constant edits.
 * Browser-safe pure TypeScript (no Node/DOM/Babylon/Havok imports).
 * Never decode the 16-bit DTM PNG via canvas/createImageBitmap/Image/TexImage.
 */
/**
 * Taiwan Truck Simulator — Phase 16 WP16.1 repo-independent DTM sampler.
 *
 * Consumes a pre-decoded 16-bit elevation grid (`Uint16Array`) for the
 * MOI 20 m East Taiwan DTM (`3000 x 6000`, row 0 = north, EPSG:3826 local metres).
 *
 * Registration & coordinate conventions:
 * - Grid size: `3000` columns (west -> east) x `6000` rows (row 0 = north -> south),
 *   `20 m` pixel spacing (`18,000,000` pixels, `36,000,000` raw bytes).
 * - Pixel centres in local metric coordinates (1:1 metres):
 *     `X(col) = -29990 + 20 * col`   (`col` in `0 .. 2999`, `X` in `[-29990, +29990]`)
 *     `Z(row) =  59990 - 20 * row`   (`row` in `0 .. 5999`, `Z` in `[-59990, +59990]`, `+Z` = north)
 * - Continuous fractional indices:
 *     `u = (X + 29990) / 20`
 *     `v = (59990 - Z) / 20`
 *   Notice `Z` decreases as `row` increases because row 0 is the northern edge.
 * - Elevation decode formula:
 *     `h_m = 0.1 * u16 - 100.0` (computed as `(u16 - 1000) / 10` for exact IEEE-754 tenths).
 * - Clamping: coordinates outside the pixel-centre extent clamp `u` to `[0, width - 1]`
 *   and `v` to `[0, height - 1]`, collapsing interpolation onto the nearest edge row/column
 *   or corner and setting `clamped: true`.
 * - Land-safe sea handling (`mode: 'land'`, default):
 *   `u16 === 800` encodes sea / no-data (`-20.0 m`); `u16 > 800` encodes land.
 *   In `'land'` mode, corners with `u16 <= 800` receive zero weight and remaining land
 *   corner weights are renormalized so `-20.0 m` sea values NEVER bleed into coastal land
 *   samples. If all contributing corners are sea (`totalWeight <= 0`), a sea sample
 *   (`height: -20`, `u16: 800`, `isSea: true`, `isLand: false`) is returned.
 *
 * CRITICAL 16-BIT WARNING:
 * NEVER decode the source 16-bit PNG through `<canvas>`, `createImageBitmap`,
 * `HTMLImageElement`, `texImage2D(HTMLImageElement)`, or any 8-bit RGBA pipeline.
 * 8-bit truncation collapses the 3579.1 m vertical range into ~14.3 m terraced steps.
 * Always inject a genuine `Uint16Array` decoded via a 16-bit-preserving loader.
 */

export const DTM_WIDTH = 3000;
export const DTM_HEIGHT = 6000;
export const DTM_PIXEL_SIZE_M = 20;
export const DTM_PIXEL_COUNT = 18_000_000;
export const DTM_RAW_BYTES = 36_000_000;
export const DTM_U16_MIN = 800;
export const DTM_U16_MAX = 36591;
export const DTM_SEA_U16 = 800;
export const DTM_MIN_HEIGHT_M = -20;
export const DTM_MAX_HEIGHT_M = 3559.1;
export const DTM_X_COL0 = -29990;
export const DTM_Z_ROW0 = 59990;

export interface DtmRaster {
  readonly width: number;
  readonly height: number;
  readonly data: Uint16Array;
}

export interface DtmStats {
  width: number;
  height: number;
  pixelCount: number;
  u16Min: number;
  u16Max: number;
  seaPixels: number;
  landPixels: number;
}

export interface DtmSample {
  height: number;
  u16: number;
  isLand: boolean;
  isSea: boolean;
  clamped: boolean;
  col: number;
  row: number;
}

export interface DtmNormal {
  x: number;
  y: number;
  z: number;
}

export type DtmSampleMode = 'land' | 'raw';

export interface DtmSampleOptions {
  mode?: DtmSampleMode;
}

export interface DtmDecodeOptions {
  strict?: boolean;
}

/**
 * Decodes a 16-bit DTM value (may be fractional after bilinear interpolation)
 * into metres above sea level: `h_m = 0.1 * u16 - 100.0`.
 */
export function heightFromU16(u16: number): number {
  return (u16 - 1000) / 10 + 0;
}

/**
 * Encodes an elevation in metres into the nearest integer `u16` code:
 * `u16 = Math.round((heightM + 100) * 10)`.
 */
export function u16FromHeight(heightM: number): number {
  return Math.round((heightM + 100) * 10) + 0;
}

/**
 * Returns `true` when `u16` represents land (`u16 > 800`), `false` for sea/no-data (`u16 <= 800`).
 */
export function isLandU16(u16: number): boolean {
  return u16 > DTM_SEA_U16;
}

/**
 * Converts a (possibly fractional) column index to local metric `X` (metres, east positive).
 */
export function colToX(col: number): number {
  return DTM_X_COL0 + DTM_PIXEL_SIZE_M * col + 0;
}

/**
 * Converts a (possibly fractional) row index (row 0 = north) to local metric `Z` (metres, north positive).
 */
export function rowToZ(row: number): number {
  return DTM_Z_ROW0 - DTM_PIXEL_SIZE_M * row + 0;
}

/**
 * Converts local metric `X` (metres) to an unclamped fractional column index `u`.
 */
export function xToCol(x: number): number {
  return (x - DTM_X_COL0) / DTM_PIXEL_SIZE_M + 0;
}

/**
 * Converts local metric `Z` (metres, north positive) to an unclamped fractional row index `v` (row 0 = north).
 */
export function zToRow(z: number): number {
  return (DTM_Z_ROW0 - z) / DTM_PIXEL_SIZE_M + 0;
}

/**
 * Validates structural integrity of a `DtmRaster` and computes dataset statistics
 * without mutating `raster.data`.
 *
 * When `options.strict` is `true` (default), enforces the exact Gate 1a MOI 20 m DTM
 * contract (`3000 x 6000`, `18,000,000` samples, `u16Min === 800`, `u16Max === 36591`).
 * Pass `{ strict: false }` for synthetic unit-test grids.
 */
export function validateDtmRaster(
  raster: DtmRaster,
  options?: DtmDecodeOptions
): DtmStats {
  if (!raster || typeof raster !== 'object') {
    throw new Error('Invalid DtmRaster: raster must be a non-null object');
  }

  const { width, height, data } = raster;

  if (!Number.isInteger(width) || width <= 0) {
    throw new Error(
      `Invalid DtmRaster width: expected positive integer, got ${String(width)}`
    );
  }
  if (!Number.isInteger(height) || height <= 0) {
    throw new Error(
      `Invalid DtmRaster height: expected positive integer, got ${String(height)}`
    );
  }
  if (!(data instanceof Uint16Array)) {
    throw new Error(
      'Invalid DtmRaster data: expected data instanceof Uint16Array'
    );
  }

  const pixelCount = width * height;
  if (!Number.isSafeInteger(pixelCount) || data.length !== pixelCount) {
    throw new Error(
      `Invalid DtmRaster data.length: expected width * height (${pixelCount}), got ${data.length}`
    );
  }

  const strict = options?.strict ?? true;
  if (strict) {
    if (width !== DTM_WIDTH) {
      throw new Error(
        `Strict DtmRaster width mismatch: expected ${DTM_WIDTH}, got ${width}`
      );
    }
    if (height !== DTM_HEIGHT) {
      throw new Error(
        `Strict DtmRaster height mismatch: expected ${DTM_HEIGHT}, got ${height}`
      );
    }
    if (data.length !== DTM_PIXEL_COUNT) {
      throw new Error(
        `Strict DtmRaster data.length mismatch: expected ${DTM_PIXEL_COUNT}, got ${data.length}`
      );
    }
  }

  let u16Min = 0xffff;
  let u16Max = 0;
  let seaPixels = 0;
  let landPixels = 0;

  for (let i = 0; i < pixelCount; i++) {
    const v = data[i] ?? 0;
    if (v < u16Min) u16Min = v;
    if (v > u16Max) u16Max = v;
    if (v === DTM_SEA_U16) {
      seaPixels++;
    } else if (v > DTM_SEA_U16) {
      landPixels++;
    }
  }

  if (strict) {
    if (u16Min !== DTM_U16_MIN) {
      throw new Error(
        `Strict DtmRaster u16Min mismatch: expected ${DTM_U16_MIN}, got ${u16Min}`
      );
    }
    if (u16Max !== DTM_U16_MAX) {
      throw new Error(
        `Strict DtmRaster u16Max mismatch: expected ${DTM_U16_MAX}, got ${u16Max}`
      );
    }
  }

  return {
    width,
    height,
    pixelCount,
    u16Min,
    u16Max,
    seaPixels,
    landPixels,
  };
}

/**
 * Wraps an injected `Uint16Array` (never an 8-bit canvas/image buffer) into a validated `DtmRaster`.
 * Defaults to `3000 x 6000` with `strict: true`.
 */
export function decodeDtmU16(
  data: Uint16Array,
  width: number = DTM_WIDTH,
  height: number = DTM_HEIGHT,
  options?: DtmDecodeOptions
): DtmRaster {
  const raster: DtmRaster = { width, height, data };
  validateDtmRaster(raster, options);
  return raster;
}

/**
 * Bilinearly samples the DTM at local metric coordinates `(x, z)` (metres).
 *
 * - Coordinates outside `[colToX(0), colToX(width - 1)]` or `[rowToZ(height - 1), rowToZ(0)]`
 *   clamp to the nearest edge pixel centre and report `clamped: true`.
 * - Default `'land'` mode excludes sea/no-data corners (`u16 <= 800`) and renormalizes
 *   remaining land weights so `-20.0 m` sea pixels never blend into overland terrain.
 * - Optional `'raw'` mode blends all four corners unfiltered for debugging/sea inspection.
 */
export function sampleDtm(
  raster: DtmRaster,
  x: number,
  z: number,
  options?: DtmSampleOptions
): DtmSample {
  if (!raster || typeof raster !== 'object') {
    throw new Error('Invalid DtmRaster: raster must be a non-null object');
  }
  const { width, height, data } = raster;
  if (
    !Number.isInteger(width) ||
    width <= 0 ||
    !Number.isInteger(height) ||
    height <= 0 ||
    !(data instanceof Uint16Array) ||
    data.length !== width * height
  ) {
    throw new Error(
      'Invalid DtmRaster: expected positive integer width/height and Uint16Array of length width * height'
    );
  }
  if (Number.isNaN(x) || Number.isNaN(z)) {
    throw new RangeError('DTM sample coordinates x and z must not be NaN');
  }

  const mode: DtmSampleMode = options?.mode ?? 'land';
  if (mode !== 'land' && mode !== 'raw') {
    throw new RangeError(`Invalid DtmSampleMode: ${String(mode)}`);
  }

  const maxCol = width - 1;
  const maxRow = height - 1;

  const rawU = xToCol(x);
  const rawV = zToRow(z);
  const clamped = rawU < 0 || rawU > maxCol || rawV < 0 || rawV > maxRow;

  const u = (rawU < 0 ? 0 : rawU > maxCol ? maxCol : rawU) + 0;
  const v = (rawV < 0 ? 0 : rawV > maxRow ? maxRow : rawV) + 0;

  const c0 = Math.floor(u);
  const c1 = Math.min(c0 + 1, maxCol);
  const r0 = Math.floor(v);
  const r1 = Math.min(r0 + 1, maxRow);

  const wx = u - c0;
  const wy = v - r0;

  const w00 = (1 - wx) * (1 - wy);
  const w10 = wx * (1 - wy);
  const w01 = (1 - wx) * wy;
  const w11 = wx * wy;

  const row0Offset = r0 * width;
  const row1Offset = r1 * width;

  const u00 = data[row0Offset + c0] ?? 0;
  const u10 = data[row0Offset + c1] ?? 0;
  const u01 = data[row1Offset + c0] ?? 0;
  const u11 = data[row1Offset + c1] ?? 0;

  if (mode === 'raw') {
    const effU16 = w00 * u00 + w10 * u10 + w01 * u01 + w11 * u11;
    const heightM = heightFromU16(effU16);
    const isSea = effU16 <= DTM_SEA_U16;
    return {
      height: heightM,
      u16: effU16,
      isLand: !isSea,
      isSea,
      clamped,
      col: u,
      row: v,
    };
  }

  let weightedSum = 0;
  let totalWeight = 0;

  if (u00 > DTM_SEA_U16 && w00 > 0) {
    weightedSum += w00 * u00;
    totalWeight += w00;
  }
  if (u10 > DTM_SEA_U16 && w10 > 0) {
    weightedSum += w10 * u10;
    totalWeight += w10;
  }
  if (u01 > DTM_SEA_U16 && w01 > 0) {
    weightedSum += w01 * u01;
    totalWeight += w01;
  }
  if (u11 > DTM_SEA_U16 && w11 > 0) {
    weightedSum += w11 * u11;
    totalWeight += w11;
  }

  if (totalWeight <= 0) {
    return {
      height: DTM_MIN_HEIGHT_M,
      u16: DTM_SEA_U16,
      isLand: false,
      isSea: true,
      clamped,
      col: u,
      row: v,
    };
  }

  const effU16 = weightedSum / totalWeight;
  return {
    height: heightFromU16(effU16),
    u16: effU16,
    isLand: true,
    isSea: false,
    clamped,
    col: u,
    row: v,
  };
}

/**
 * Convenience wrapper returning only the sampled elevation in metres (`sampleDtm(...).height`).
 */
export function sampleDtmHeight(
  raster: DtmRaster,
  x: number,
  z: number,
  options?: DtmSampleOptions
): number {
  return sampleDtm(raster, x, z, options).height;
}

/**
 * Computes an upward unit surface normal `{ x, y, z }` (`y > 0`) at `(x, z)` via central
 * finite differences of spacing `stepMeters` (default `20 m`).
 *
 * - Throws `RangeError` if `stepMeters <= 0` or is non-finite.
 * - Returns `{ x: 0, y: 1, z: 0 }` when the centre land-mode sample has `isSea === true`.
 * - Edge neighbours clamp naturally via `sampleDtmHeight`.
 */
export function sampleDtmNormal(
  raster: DtmRaster,
  x: number,
  z: number,
  stepMeters: number = DTM_PIXEL_SIZE_M,
  options?: DtmSampleOptions
): DtmNormal {
  if (!(stepMeters > 0) || !Number.isFinite(stepMeters)) {
    throw new RangeError(
      `stepMeters must be a finite positive number, got ${String(stepMeters)}`
    );
  }

  const centreLand = sampleDtm(raster, x, z);
  if (centreLand.isSea) {
    return { x: 0, y: 1, z: 0 };
  }

  const hL = sampleDtmHeight(raster, x - stepMeters, z, options);
  const hR = sampleDtmHeight(raster, x + stepMeters, z, options);
  const hMinusZ = sampleDtmHeight(raster, x, z - stepMeters, options);
  const hPlusZ = sampleDtmHeight(raster, x, z + stepMeters, options);

  const twoStep = 2 * stepMeters;
  const dhdx = (hR - hL) / twoStep;
  const dhdz = (hPlusZ - hMinusZ) / twoStep;

  const nxRaw = -dhdx;
  const nyRaw = 1;
  const nzRaw = -dhdz;
  const len = Math.hypot(nxRaw, nyRaw, nzRaw);

  return {
    x: nxRaw / len + 0,
    y: nyRaw / len,
    z: nzRaw / len + 0,
  };
}
