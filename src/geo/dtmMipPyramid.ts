/**
 * Land-safe 7-level DTM mipmap pyramid and continuous footprint prefiltering
 * for the 16-bit MOI 20 m East Taiwan elevation raster.
 *
 * Coordinate registration (L0, 3000 x 6000 @ 20 m, 1:1 local metres, X east+, Z north+):
 * - Row 0 is north; pixel centres sit at:
 *   `X = -29990 + 20 * col`, `Z = 59990 - 20 * row`
 * - Local raster extent covers `X in [-30000, +30000]` m and `Z in [-60000, +60000]` m.
 * - General level L (`cellSizeM = 20 * 2^L`) maps continuous local coordinates via:
 *   `u = (xLocalM + 30000) / cellSizeM - 0.5`
 *   `v = (60000 - zLocalM) / cellSizeM - 0.5`
 *   clamped to `[0, level.width - 1]` and `[0, level.height - 1]` (edge clamping).
 *
 * Height & sea encoding:
 * - `u16 <= 800` denotes sea / no-data (`heightsM = -20`, `landFraction = 0`).
 * - `u16 > 800` denotes land (`heightsM = (u16 - 1000) / 10` metres, `landFraction = 255` at L0).
 *
 * Downsampling rule (level L >= 1 from child level C = L - 1):
 * - Parent `(px, py)` covers clipped 2x2 child window
 *   `r in [2*py, min(2*py + 1, C.height - 1)]`, `c in [2*px, min(2*px + 1, C.width - 1)]`
 *   with `validChildCount` in `{4, 2, 1}`.
 * - A child cell is treated as land iff `C.landFraction[idx] > 0`.
 * - If `landChildCount === 0`, parent stores `heightsM = -20` and `landFraction = 0`.
 * - Otherwise parent `heightsM` is the unweighted float64 arithmetic mean of the land
 *   children's `heightsM` (stored in Float32, completely excluding `-20` sea cells), and
 *   `landFraction = Math.round(255 * landChildCount / validChildCount)` (half toward +inf:
 *   for N=4 -> 1:64, 2:128, 3:191, 4:255; for N=2 -> 1:128, 2:255; for N=1 -> 1:255).
 */

export interface DtmMipLevel {
  level: number;            // 0..6
  width: number;
  height: number;
  cellSizeM: number;        // 20 * 2^level
  heightsM: Float32Array;   // length width*height, metres on land; sea cells -20
  landFraction: Uint8Array; // length width*height; 0..255 land coverage (0 = sea/no land)
}

export interface DtmMipPyramid {
  width: number;
  height: number;
  levels: DtmMipLevel[];    // exactly 7 levels: L0..L6
}

export interface DtmFootprintSample {
  heightM: number;
  landFraction: number;     // 0..1
}

const PYRAMID_LEVEL_COUNT = 7;
const BASE_CELL_SIZE_M = 20;
const SEA_U16_THRESHOLD = 800;
const SEA_HEIGHT_M = -20;
const LOCAL_MIN_X_M = -30000;
const LOCAL_MAX_Z_M = 60000;

/**
 * Precomputed 65,536-entry Float32 lookup table mapping raw `u16` values directly to L0
 * `Float32` heights in metres (`-20` for `u16 <= 800`, `(u16 - 1000) / 10` for `u16 > 800`).
 */
const U16_TO_HEIGHT_F32: Float32Array = (() => {
  const lut = new Float32Array(65536);
  for (let v = 0; v <= SEA_U16_THRESHOLD; v++) {
    lut[v] = SEA_HEIGHT_M;
  }
  for (let v = SEA_U16_THRESHOLD + 1; v <= 65535; v++) {
    lut[v] = (v - 1000) / 10;
  }
  return lut;
})();

/**
 * Monomorphic cache-fused kernel decoding L0 (`heightsM`, `landFraction`) and downsampling
 * L1 in a single row-pair sweep over `u16`. Kept separate from argument validation so V8
 * TurboFan compiles purely monomorphic typed-array accesses.
 */
function buildFusedL0AndL1(
  u16: Uint16Array,
  width: number,
  height: number,
  h0: Float32Array,
  lf0: Uint8Array,
  pw1: number,
  h1: Float32Array,
  lf1: Uint8Array
): void {
  const lut = U16_TO_HEIGHT_F32;
  const fullRows0 = height >> 1;
  const fullCols0 = width >> 1;

  for (let py = 0; py < fullRows0; py++) {
    let i0 = (py << 1) * width;
    let i1 = i0 + width;
    let pIdx = py * pw1;
    const i0End = i0 + (fullCols0 << 1);

    for (; i0 < i0End; i0 += 2, i1 += 2, pIdx++) {
      const u00 = u16[i0];
      const u10 = u16[i0 + 1];
      const u01 = u16[i1];
      const u11 = u16[i1 + 1];

      const v00 = lut[u00];
      const v10 = lut[u10];
      const v01 = lut[u01];
      const v11 = lut[u11];

      h0[i0] = v00;
      h0[i0 + 1] = v10;
      h0[i1] = v01;
      h0[i1 + 1] = v11;

      if (
        u00 > SEA_U16_THRESHOLD &&
        u10 > SEA_U16_THRESHOLD &&
        u01 > SEA_U16_THRESHOLD &&
        u11 > SEA_U16_THRESHOLD
      ) {
        lf0[i0] = 255;
        lf0[i0 + 1] = 255;
        lf0[i1] = 255;
        lf0[i1 + 1] = 255;
        h1[pIdx] = (v00 + v10 + v01 + v11) * 0.25;
        lf1[pIdx] = 255;
      } else if (
        u00 <= SEA_U16_THRESHOLD &&
        u10 <= SEA_U16_THRESHOLD &&
        u01 <= SEA_U16_THRESHOLD &&
        u11 <= SEA_U16_THRESHOLD
      ) {
        h1[pIdx] = SEA_HEIGHT_M;
      } else {
        let sum = 0;
        let cnt = 0;
        if (u00 > SEA_U16_THRESHOLD) {
          lf0[i0] = 255;
          sum += v00;
          cnt++;
        }
        if (u10 > SEA_U16_THRESHOLD) {
          lf0[i0 + 1] = 255;
          sum += v10;
          cnt++;
        }
        if (u01 > SEA_U16_THRESHOLD) {
          lf0[i1] = 255;
          sum += v01;
          cnt++;
        }
        if (u11 > SEA_U16_THRESHOLD) {
          lf0[i1 + 1] = 255;
          sum += v11;
          cnt++;
        }
        h1[pIdx] = sum / cnt;
        lf1[pIdx] = cnt === 3 ? 191 : cnt === 2 ? 128 : 64;
      }
    }

    if ((width & 1) !== 0) {
      const u00 = u16[i0];
      const u01 = u16[i1];
      const v00 = lut[u00];
      const v01 = lut[u01];
      h0[i0] = v00;
      h0[i1] = v01;

      let sum = 0;
      let cnt = 0;
      if (u00 > SEA_U16_THRESHOLD) {
        lf0[i0] = 255;
        sum += v00;
        cnt++;
      }
      if (u01 > SEA_U16_THRESHOLD) {
        lf0[i1] = 255;
        sum += v01;
        cnt++;
      }
      if (cnt === 0) {
        h1[pIdx] = SEA_HEIGHT_M;
      } else {
        h1[pIdx] = sum / cnt;
        lf1[pIdx] = cnt === 2 ? 255 : 128;
      }
    }
  }

  if ((height & 1) !== 0) {
    const py = fullRows0;
    let i0 = (py << 1) * width;
    let pIdx = py * pw1;
    const i0End = i0 + (fullCols0 << 1);

    for (; i0 < i0End; i0 += 2, pIdx++) {
      const u00 = u16[i0];
      const u10 = u16[i0 + 1];
      const v00 = lut[u00];
      const v10 = lut[u10];
      h0[i0] = v00;
      h0[i0 + 1] = v10;

      let sum = 0;
      let cnt = 0;
      if (u00 > SEA_U16_THRESHOLD) {
        lf0[i0] = 255;
        sum += v00;
        cnt++;
      }
      if (u10 > SEA_U16_THRESHOLD) {
        lf0[i0 + 1] = 255;
        sum += v10;
        cnt++;
      }
      if (cnt === 0) {
        h1[pIdx] = SEA_HEIGHT_M;
      } else {
        h1[pIdx] = sum / cnt;
        lf1[pIdx] = cnt === 2 ? 255 : 128;
      }
    }

    if ((width & 1) !== 0) {
      const u00 = u16[i0];
      const v00 = lut[u00];
      h0[i0] = v00;
      if (u00 > SEA_U16_THRESHOLD) {
        lf0[i0] = 255;
        h1[pIdx] = v00;
        lf1[pIdx] = 255;
      } else {
        h1[pIdx] = SEA_HEIGHT_M;
      }
    }
  }
}

/**
 * Downsamples child mip level `prev` by 2x into parent mip level `levelIndex` (2..6),
 * averaging only land children (`prev.landFraction > 0`) and computing rounded `0..255`
 * land coverage across valid clipped window children.
 */
function downsampleMipLevel(prev: DtmMipLevel, levelIndex: number): DtmMipLevel {
  const cw = prev.width;
  const ch = prev.height;
  const chArr = prev.heightsM;
  const clfArr = prev.landFraction;

  const pw = Math.max(1, Math.ceil(cw / 2));
  const ph = Math.max(1, Math.ceil(ch / 2));
  const plen = pw * ph;
  const phArr = new Float32Array(plen);
  const plfArr = new Uint8Array(plen);

  const fullRows = ch >> 1;
  const fullCols = cw >> 1;

  for (let py = 0; py < fullRows; py++) {
    let i0 = (py << 1) * cw;
    let i1 = i0 + cw;
    let pIdx = py * pw;
    const i0End = i0 + (fullCols << 1);

    for (; i0 < i0End; i0 += 2, i1 += 2, pIdx++) {
      const f00 = clfArr[i0];
      const f10 = clfArr[i0 + 1];
      const f01 = clfArr[i1];
      const f11 = clfArr[i1 + 1];

      if ((f00 | f10 | f01 | f11) === 0) {
        phArr[pIdx] = SEA_HEIGHT_M;
      } else if (f00 > 0 && f10 > 0 && f01 > 0 && f11 > 0) {
        phArr[pIdx] = (chArr[i0] + chArr[i0 + 1] + chArr[i1] + chArr[i1 + 1]) * 0.25;
        plfArr[pIdx] = 255;
      } else {
        let sum = 0;
        let cnt = 0;
        if (f00 > 0) {
          sum += chArr[i0];
          cnt++;
        }
        if (f10 > 0) {
          sum += chArr[i0 + 1];
          cnt++;
        }
        if (f01 > 0) {
          sum += chArr[i1];
          cnt++;
        }
        if (f11 > 0) {
          sum += chArr[i1 + 1];
          cnt++;
        }
        phArr[pIdx] = sum / cnt;
        plfArr[pIdx] = cnt === 3 ? 191 : cnt === 2 ? 128 : 64;
      }
    }

    if ((cw & 1) !== 0) {
      let sum = 0;
      let cnt = 0;
      if (clfArr[i0] > 0) {
        sum += chArr[i0];
        cnt++;
      }
      if (clfArr[i1] > 0) {
        sum += chArr[i1];
        cnt++;
      }
      if (cnt === 0) {
        phArr[pIdx] = SEA_HEIGHT_M;
      } else {
        phArr[pIdx] = sum / cnt;
        plfArr[pIdx] = cnt === 2 ? 255 : 128;
      }
    }
  }

  if ((ch & 1) !== 0) {
    const py = fullRows;
    let i0 = (py << 1) * cw;
    let pIdx = py * pw;
    const i0End = i0 + (fullCols << 1);

    for (; i0 < i0End; i0 += 2, pIdx++) {
      let sum = 0;
      let cnt = 0;
      if (clfArr[i0] > 0) {
        sum += chArr[i0];
        cnt++;
      }
      if (clfArr[i0 + 1] > 0) {
        sum += chArr[i0 + 1];
        cnt++;
      }
      if (cnt === 0) {
        phArr[pIdx] = SEA_HEIGHT_M;
      } else {
        phArr[pIdx] = sum / cnt;
        plfArr[pIdx] = cnt === 2 ? 255 : 128;
      }
    }

    if ((cw & 1) !== 0) {
      if (clfArr[i0] > 0) {
        phArr[pIdx] = chArr[i0];
        plfArr[pIdx] = 255;
      } else {
        phArr[pIdx] = SEA_HEIGHT_M;
      }
    }
  }

  return {
    level: levelIndex,
    width: pw,
    height: ph,
    cellSizeM: BASE_CELL_SIZE_M * (1 << levelIndex),
    heightsM: phArr,
    landFraction: plfArr,
  };
}

/**
 * Builds a deterministic 7-level (`L0..L6`) land-safe DTM mipmap pyramid from a
 * 16-bit elevation buffer without mutating `u16`.
 *
 * - Defaults: `width = 3000`, `height = 6000`.
 * - Level dimensions halve via `Math.max(1, Math.ceil(prev / 2))` with `cellSizeM = 20 * 2^level`.
 * - L0 decodes `heightsM = (u16 - 1000) / 10` on land (`u16 > 800`, `landFraction = 255`) and
 *   `-20` on sea (`u16 <= 800`, `landFraction = 0`).
 * - Parent levels `L1..L6` average only land child heights in float64 before storing Float32,
 *   and quantize `landFraction` via `Math.round(255 * landChildCount / validChildCount)`.
 *
 * @param u16 Raw 16-bit elevation grid (`length === width * height`), row 0 = north.
 * @param width Raster width in cells (default `3000`).
 * @param height Raster height in cells (default `6000`).
 * @returns 7-level `DtmMipPyramid`.
 * @throws {RangeError} If `u16` is not a `Uint16Array`, dimensions are not positive safe integers,
 *   or `u16.length !== width * height`.
 */
export function buildDtmMipPyramid(
  u16: Uint16Array,
  width: number = 3000,
  height: number = 6000
): DtmMipPyramid {
  if (!(u16 instanceof Uint16Array)) {
    throw new RangeError('buildDtmMipPyramid: u16 must be a Uint16Array');
  }
  if (!Number.isSafeInteger(width) || width <= 0) {
    throw new RangeError('buildDtmMipPyramid: width must be a positive safe integer');
  }
  if (!Number.isSafeInteger(height) || height <= 0) {
    throw new RangeError('buildDtmMipPyramid: height must be a positive safe integer');
  }
  const len0 = width * height;
  if (!Number.isSafeInteger(len0) || u16.length !== len0) {
    throw new RangeError('buildDtmMipPyramid: u16.length must equal width * height');
  }

  const h0 = new Float32Array(len0);
  const lf0 = new Uint8Array(len0);

  const pw1 = Math.max(1, Math.ceil(width / 2));
  const ph1 = Math.max(1, Math.ceil(height / 2));
  const h1 = new Float32Array(pw1 * ph1);
  const lf1 = new Uint8Array(pw1 * ph1);

  buildFusedL0AndL1(u16, width, height, h0, lf0, pw1, h1, lf1);

  const levels: DtmMipLevel[] = new Array<DtmMipLevel>(PYRAMID_LEVEL_COUNT);
  levels[0] = {
    level: 0,
    width,
    height,
    cellSizeM: BASE_CELL_SIZE_M,
    heightsM: h0,
    landFraction: lf0,
  };
  levels[1] = {
    level: 1,
    width: pw1,
    height: ph1,
    cellSizeM: BASE_CELL_SIZE_M * 2,
    heightsM: h1,
    landFraction: lf1,
  };

  for (let lvl = 2; lvl < PYRAMID_LEVEL_COUNT; lvl++) {
    levels[lvl] = downsampleMipLevel(levels[lvl - 1], lvl);
  }

  return {
    width,
    height,
    levels,
  };
}

/**
 * Validates pyramid structure and level invariants.
 */
function validatePyramid(pyramid: DtmMipPyramid): void {
  if (pyramid === null || typeof pyramid !== 'object') {
    throw new RangeError('sampleDtmFootprintMeters: pyramid must be a non-null object');
  }
  if (!Array.isArray(pyramid.levels) || pyramid.levels.length !== PYRAMID_LEVEL_COUNT) {
    throw new RangeError('sampleDtmFootprintMeters: pyramid.levels must have length 7');
  }
  for (let i = 0; i < PYRAMID_LEVEL_COUNT; i++) {
    const lvl = pyramid.levels[i];
    if (lvl === null || typeof lvl !== 'object') {
      throw new RangeError(`sampleDtmFootprintMeters: level ${i} must be an object`);
    }
    if (lvl.level !== i) {
      throw new RangeError(`sampleDtmFootprintMeters: expected level === ${i}`);
    }
    if (!Number.isSafeInteger(lvl.width) || lvl.width <= 0) {
      throw new RangeError(`sampleDtmFootprintMeters: level ${i} width must be a positive integer`);
    }
    if (!Number.isSafeInteger(lvl.height) || lvl.height <= 0) {
      throw new RangeError(`sampleDtmFootprintMeters: level ${i} height must be a positive integer`);
    }
    if (!Number.isFinite(lvl.cellSizeM) || lvl.cellSizeM <= 0) {
      throw new RangeError(`sampleDtmFootprintMeters: level ${i} cellSizeM must be finite and > 0`);
    }
    const expectedLen = lvl.width * lvl.height;
    if (!Number.isSafeInteger(expectedLen)) {
      throw new RangeError(`sampleDtmFootprintMeters: level ${i} dimensions overflow safe integer`);
    }
    if (!(lvl.heightsM instanceof Float32Array) || lvl.heightsM.length !== expectedLen) {
      throw new RangeError(`sampleDtmFootprintMeters: level ${i} heightsM must be Float32Array(width*height)`);
    }
    if (!(lvl.landFraction instanceof Uint8Array) || lvl.landFraction.length !== expectedLen) {
      throw new RangeError(`sampleDtmFootprintMeters: level ${i} landFraction must be Uint8Array(width*height)`);
    }
  }
}

/**
 * Land-safe bilinear sample on a single mip level with edge clamping to
 * `[0, level.width - 1] x [0, level.height - 1]`. Sea corners (`landFraction === 0`)
 * are excluded from height weighting so `-20` never bleeds into coastal land samples.
 */
function sampleSingleMipLevel(
  level: DtmMipLevel,
  xLocalM: number,
  zLocalM: number
): DtmFootprintSample {
  const w = level.width;
  const h = level.height;
  const cell = level.cellSizeM;

  let u = (xLocalM - LOCAL_MIN_X_M) / cell - 0.5;
  let v = (LOCAL_MAX_Z_M - zLocalM) / cell - 0.5;

  const maxU = w - 1;
  const maxV = h - 1;
  if (u < 0) {
    u = 0;
  } else if (u > maxU) {
    u = maxU;
  }
  if (v < 0) {
    v = 0;
  } else if (v > maxV) {
    v = maxV;
  }

  const c0 = Math.floor(u);
  const r0 = Math.floor(v);
  const c1 = Math.min(c0 + 1, maxU);
  const r1 = Math.min(r0 + 1, maxV);
  const fu = u - c0;
  const fv = v - r0;

  const w00 = (1 - fu) * (1 - fv);
  const w10 = fu * (1 - fv);
  const w01 = (1 - fu) * fv;
  const w11 = fu * fv;

  const heights = level.heightsM;
  const landFrac = level.landFraction;
  const row0 = r0 * w;
  const row1 = r1 * w;

  let wLand = 0;
  let hAcc = 0;

  if (w00 > 0) {
    const idx = row0 + c0;
    const cov = landFrac[idx] / 255;
    if (cov > 0) {
      const wc = w00 * cov;
      wLand += wc;
      hAcc += wc * heights[idx];
    }
  }
  if (w10 > 0) {
    const idx = row0 + c1;
    const cov = landFrac[idx] / 255;
    if (cov > 0) {
      const wc = w10 * cov;
      wLand += wc;
      hAcc += wc * heights[idx];
    }
  }
  if (w01 > 0) {
    const idx = row1 + c0;
    const cov = landFrac[idx] / 255;
    if (cov > 0) {
      const wc = w01 * cov;
      wLand += wc;
      hAcc += wc * heights[idx];
    }
  }
  if (w11 > 0) {
    const idx = row1 + c1;
    const cov = landFrac[idx] / 255;
    if (cov > 0) {
      const wc = w11 * cov;
      wLand += wc;
      hAcc += wc * heights[idx];
    }
  }

  if (wLand <= 0) {
    return { heightM: SEA_HEIGHT_M, landFraction: 0 };
  }

  return {
    heightM: hAcc / wLand,
    landFraction: wLand >= 1 ? 1 : wLand,
  };
}

/**
 * Samples prefiltered terrain elevation (metres) and fractional land coverage (`0..1`)
 * at local 1:1 coordinates `(xLocalM, zLocalM)` (metres, X east+, Z north+) using
 * continuous trilinear LOD selection matched to `footprintMeters`:
 *
 * - `lod = clamp(log2(max(20, footprintMeters) / 20), 0, 6)`
 * - Coordinates outside pixel-centre bounds clamp onto the nearest edge row/column.
 * - Per-level bilinear sampling weights each corner by `bilinearWeight * (landFraction / 255)`
 *   so sea cells (`landFraction === 0`) never bleed `-20` into land heights.
 * - Fractional LOD blends `lo = floor(lod)` and `hi = min(6, lo + 1)` with land-contribution
 *   weights `wA = (1 - t) * a.landFraction` and `wB = t * b.landFraction`, returning
 *   `{ heightM: -20, landFraction: 0 }` iff `wA + wB <= 0`.
 *
 * @param pyramid Valid 7-level `DtmMipPyramid`.
 * @param xLocalM Local easting in metres (`[-30000, +30000]` nominal).
 * @param zLocalM Local northing in metres (`[-60000, +60000]` nominal).
 * @param footprintMeters Target Nyquist filter footprint in metres (`> 0`).
 * @returns Land-safe `{ heightM, landFraction }` sample.
 * @throws {RangeError} If `pyramid` is malformed, either coordinate is non-finite, or `footprintMeters <= 0`.
 */
export function sampleDtmFootprintMeters(
  pyramid: DtmMipPyramid,
  xLocalM: number,
  zLocalM: number,
  footprintMeters: number
): DtmFootprintSample {
  validatePyramid(pyramid);
  if (!Number.isFinite(xLocalM) || !Number.isFinite(zLocalM)) {
    throw new RangeError('sampleDtmFootprintMeters: xLocalM and zLocalM must be finite numbers');
  }
  if (!Number.isFinite(footprintMeters) || footprintMeters <= 0) {
    throw new RangeError('sampleDtmFootprintMeters: footprintMeters must be finite and > 0');
  }

  const clampedFootprint = footprintMeters > BASE_CELL_SIZE_M ? footprintMeters : BASE_CELL_SIZE_M;
  const rawLod = Math.log2(clampedFootprint / BASE_CELL_SIZE_M);
  const lod = rawLod <= 0 ? 0 : rawLod >= 6 ? 6 : rawLod;
  const lo = Math.floor(lod);
  const hi = Math.min(6, lo + 1);
  const t = lod - lo;

  if (lo === hi || t <= 0) {
    return sampleSingleMipLevel(pyramid.levels[lo], xLocalM, zLocalM);
  }

  const a = sampleSingleMipLevel(pyramid.levels[lo], xLocalM, zLocalM);
  const b = sampleSingleMipLevel(pyramid.levels[hi], xLocalM, zLocalM);

  const wA = (1 - t) * a.landFraction;
  const wB = t * b.landFraction;
  const wSum = wA + wB;

  if (wSum <= 0) {
    return { heightM: SEA_HEIGHT_M, landFraction: 0 };
  }

  let hWeighted = 0;
  if (wA > 0) {
    hWeighted += wA * a.heightM;
  }
  if (wB > 0) {
    hWeighted += wB * b.heightM;
  }

  return {
    heightM: hWeighted / wSum,
    landFraction: Math.min(1, Math.max(0, wSum)),
  };
}
