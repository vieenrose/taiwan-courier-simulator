/**
 * Jacobian-coupled anamorphic vertical relief projection and deterministic
 * locked-cell-preserving game-grid slope relaxation for compressed map space.
 */

export const ANAMORPHIC_H_KNEE_M = 750;
export const ANAMORPHIC_SIGMA_MIN = 2.2;
export const ANAMORPHIC_SIGMA_MAX = 3.4;

export interface AnamorphicElevationParams {
  rawFilteredHeightM: number;
  corridorBaseHeightM: number;
  jacobianX: number;
  jacobianZ: number;
  seaSignedDistM: number; // < 0 seaward
}

const SEA_MAX_DEPTH_M = 20;
const MAX_GAUSS_SEIDEL_SWEEPS = 64;
const MAX_LOCKED_CONE_PASSES = 4;

/**
 * Projects a prefiltered 1:1 elevation (metres) into compressed game-space elevation (metres):
 *
 * - Sea branch (`seaSignedDistM < 0`):
 *   `d = max(0, -seaSignedDistM)` metres offshore;
 *   returns `-min(20, 0.35 + 0.12 * d + 0.0004 * d^2)`, approaching `-0.35` m at the
 *   shoreline (`0-`) and saturating smoothly at `-20` m by `d ~= 117.63` m.
 * - Land corridor floor (`seaSignedDistM >= 0` and `rawFilteredHeightM <= corridorBaseHeightM`):
 *   returns `rawFilteredHeightM` unchanged (exact 1:1 grade/floor preservation).
 * - Land relief above corridor base (`rawFilteredHeightM > corridorBaseHeightM`):
 *   `dH = rawFilteredHeightM - corridorBaseHeightM`,
 *   `sigmaEff = clamp(0.75 * sqrt(|jacobianX| * |jacobianZ|), ANAMORPHIC_SIGMA_MIN, ANAMORPHIC_SIGMA_MAX)`,
 *   `x = dH / sigmaEff`,
 *   returns `corridorBaseHeightM + x / sqrt(1 + (x / ANAMORPHIC_H_KNEE_M)^2)`,
 *   which is C0/C1-aligned at `corridorBaseHeightM`, strictly increasing, and bounded above
 *   by horizontal asymptote `corridorBaseHeightM + ANAMORPHIC_H_KNEE_M` (`base + 750` m).
 *
 * @param params All five finite elevation, Jacobian, and signed coast distance parameters.
 * @returns Projected game-space height in metres.
 * @throws {RangeError} If `params` is not an object or a numeric field is non-finite.
 */
export function projectAnamorphicElevation(params: AnamorphicElevationParams): number {
  if (params === null || typeof params !== 'object') {
    throw new RangeError('projectAnamorphicElevation: params must be a non-null object');
  }
  const {
    rawFilteredHeightM,
    corridorBaseHeightM,
    jacobianX,
    jacobianZ,
    seaSignedDistM,
  } = params;

  if (
    !Number.isFinite(rawFilteredHeightM) ||
    !Number.isFinite(corridorBaseHeightM) ||
    !Number.isFinite(jacobianX) ||
    !Number.isFinite(jacobianZ) ||
    !Number.isFinite(seaSignedDistM)
  ) {
    throw new RangeError('projectAnamorphicElevation: all numeric fields must be finite');
  }

  if (seaSignedDistM < 0) {
    const d = Math.max(0, -seaSignedDistM);
    return -Math.min(SEA_MAX_DEPTH_M, 0.35 + 0.12 * d + 0.0004 * d * d);
  }

  if (rawFilteredHeightM <= corridorBaseHeightM) {
    return rawFilteredHeightM;
  }

  const dH = rawFilteredHeightM - corridorBaseHeightM;
  const jProd = Math.max(0, Math.abs(jacobianX)) * Math.max(0, Math.abs(jacobianZ));
  const sigmaRaw = 0.75 * Math.sqrt(jProd);
  const sigmaEff = Math.min(ANAMORPHIC_SIGMA_MAX, Math.max(ANAMORPHIC_SIGMA_MIN, sigmaRaw));
  const x = dH / sigmaEff;
  const ratio = x / ANAMORPHIC_H_KNEE_M;

  if (ratio > 1e100) {
    return corridorBaseHeightM + ANAMORPHIC_H_KNEE_M;
  }

  return corridorBaseHeightM + x / Math.sqrt(1 + ratio * ratio);
}

/**
 * Projects free cells into the feasible Lipschitz envelope `[lo, hi]` induced by locked cells
 * along 4-connected free paths before running local Gauss-Seidel relaxation.
 *
 * Every valid height field satisfying `|y_u - y_v| <= limit` on every non-(locked,locked) edge
 * must satisfy `lo[i] <= y[i] <= hi[i]` everywhere `lo[i] <= hi[i]`. Where two nearby locked
 * cells directly conflict (`lo[i] > hi[i]`), the cell is left to Gauss-Seidel relaxation.
 * Locked cells (`lockedMask[i] !== 0`) are never written.
 */
function clampFreeCellsToLockedEnvelope(
  grid: Float32Array,
  cols: number,
  rows: number,
  lockedMask: Uint8Array,
  limit: number
): void {
  const total = cols * rows;
  const lo = new Float32Array(total);
  const hi = new Float32Array(total);

  for (let i = 0; i < total; i++) {
    if (lockedMask[i] !== 0) {
      const y = grid[i];
      lo[i] = y;
      hi[i] = y;
    } else {
      lo[i] = -Infinity;
      hi[i] = Infinity;
    }
  }

  for (let pass = 0; pass < MAX_LOCKED_CONE_PASSES; pass++) {
    let changed = false;

    // Top-left -> bottom-right
    for (let r = 0; r < rows; r++) {
      const base = r * cols;
      for (let c = 0; c < cols; c++) {
        const idx = base + c;
        if (lockedMask[idx] !== 0) {
          continue;
        }
        let curLo = lo[idx];
        let curHi = hi[idx];
        if (c > 0) {
          const n = idx - 1;
          const candLo = lo[n] - limit;
          if (candLo > curLo) {
            curLo = candLo;
          }
          const candHi = hi[n] + limit;
          if (candHi < curHi) {
            curHi = candHi;
          }
        }
        if (r > 0) {
          const n = idx - cols;
          const candLo = lo[n] - limit;
          if (candLo > curLo) {
            curLo = candLo;
          }
          const candHi = hi[n] + limit;
          if (candHi < curHi) {
            curHi = candHi;
          }
        }
        const prevLo = lo[idx];
        const prevHi = hi[idx];
        lo[idx] = curLo;
        hi[idx] = curHi;
        if (lo[idx] !== prevLo || hi[idx] !== prevHi) {
          changed = true;
        }
      }
    }

    // Bottom-right -> top-left
    for (let r = rows - 1; r >= 0; r--) {
      const base = r * cols;
      for (let c = cols - 1; c >= 0; c--) {
        const idx = base + c;
        if (lockedMask[idx] !== 0) {
          continue;
        }
        let curLo = lo[idx];
        let curHi = hi[idx];
        if (c + 1 < cols) {
          const n = idx + 1;
          const candLo = lo[n] - limit;
          if (candLo > curLo) {
            curLo = candLo;
          }
          const candHi = hi[n] + limit;
          if (candHi < curHi) {
            curHi = candHi;
          }
        }
        if (r + 1 < rows) {
          const n = idx + cols;
          const candLo = lo[n] - limit;
          if (candLo > curLo) {
            curLo = candLo;
          }
          const candHi = hi[n] + limit;
          if (candHi < curHi) {
            curHi = candHi;
          }
        }
        const prevLo = lo[idx];
        const prevHi = hi[idx];
        lo[idx] = curLo;
        hi[idx] = curHi;
        if (lo[idx] !== prevLo || hi[idx] !== prevHi) {
          changed = true;
        }
      }
    }

    // Top-right -> bottom-left
    for (let r = 0; r < rows; r++) {
      const base = r * cols;
      for (let c = cols - 1; c >= 0; c--) {
        const idx = base + c;
        if (lockedMask[idx] !== 0) {
          continue;
        }
        let curLo = lo[idx];
        let curHi = hi[idx];
        if (c + 1 < cols) {
          const n = idx + 1;
          const candLo = lo[n] - limit;
          if (candLo > curLo) {
            curLo = candLo;
          }
          const candHi = hi[n] + limit;
          if (candHi < curHi) {
            curHi = candHi;
          }
        }
        if (r > 0) {
          const n = idx - cols;
          const candLo = lo[n] - limit;
          if (candLo > curLo) {
            curLo = candLo;
          }
          const candHi = hi[n] + limit;
          if (candHi < curHi) {
            curHi = candHi;
          }
        }
        const prevLo = lo[idx];
        const prevHi = hi[idx];
        lo[idx] = curLo;
        hi[idx] = curHi;
        if (lo[idx] !== prevLo || hi[idx] !== prevHi) {
          changed = true;
        }
      }
    }

    // Bottom-left -> top-right
    for (let r = rows - 1; r >= 0; r--) {
      const base = r * cols;
      for (let c = 0; c < cols; c++) {
        const idx = base + c;
        if (lockedMask[idx] !== 0) {
          continue;
        }
        let curLo = lo[idx];
        let curHi = hi[idx];
        if (c > 0) {
          const n = idx - 1;
          const candLo = lo[n] - limit;
          if (candLo > curLo) {
            curLo = candLo;
          }
          const candHi = hi[n] + limit;
          if (candHi < curHi) {
            curHi = candHi;
          }
        }
        if (r + 1 < rows) {
          const n = idx + cols;
          const candLo = lo[n] - limit;
          if (candLo > curLo) {
            curLo = candLo;
          }
          const candHi = hi[n] + limit;
          if (candHi < curHi) {
            curHi = candHi;
          }
        }
        const prevLo = lo[idx];
        const prevHi = hi[idx];
        lo[idx] = curLo;
        hi[idx] = curHi;
        if (lo[idx] !== prevLo || hi[idx] !== prevHi) {
          changed = true;
        }
      }
    }

    if (!changed) {
      break;
    }
  }

  for (let i = 0; i < total; i++) {
    if (lockedMask[i] !== 0) {
      continue;
    }
    const minY = lo[i];
    const maxY = hi[i];
    if (minY <= maxY) {
      const y = grid[i];
      if (y < minY) {
        grid[i] = minY;
      } else if (y > maxY) {
        grid[i] = maxY;
      }
    }
  }
}

/**
 * Monomorphic Gauss-Seidel relaxation kernel (up to 64 sweeps, horizontal then vertical pairs),
 * isolated from argument validation so V8 compiles monomorphic typed-array loops.
 */
function runGaussSeidelSlopeSweeps(
  grid: Float32Array,
  cols: number,
  rows: number,
  lockedMask: Uint8Array,
  limit: number
): void {
  for (let sweep = 0; sweep < MAX_GAUSS_SEIDEL_SWEEPS; sweep++) {
    let changed = false;

    // 1. Horizontal pairs: row = 0..rows-1, col = 0..cols-2
    for (let row = 0; row < rows; row++) {
      const rowBase = row * cols;
      for (let col = 0; col < cols - 1; col++) {
        const a = rowBase + col;
        const b = a + 1;
        const lockedA = lockedMask[a] !== 0;
        const lockedB = lockedMask[b] !== 0;

        if (lockedA && lockedB) {
          continue;
        }
        if (lockedA) {
          const yLocked = grid[a];
          const yFree = grid[b];
          if (yFree - yLocked > limit) {
            const prev = grid[b];
            grid[b] = yLocked + limit;
            if (grid[b] !== prev) {
              changed = true;
            }
          } else if (yLocked - yFree > limit) {
            const prev = grid[b];
            grid[b] = yLocked - limit;
            if (grid[b] !== prev) {
              changed = true;
            }
          }
        } else if (lockedB) {
          const yFree = grid[a];
          const yLocked = grid[b];
          if (yFree - yLocked > limit) {
            const prev = grid[a];
            grid[a] = yLocked + limit;
            if (grid[a] !== prev) {
              changed = true;
            }
          } else if (yLocked - yFree > limit) {
            const prev = grid[a];
            grid[a] = yLocked - limit;
            if (grid[a] !== prev) {
              changed = true;
            }
          }
        } else {
          const y1 = grid[a];
          const y2 = grid[b];
          const diff = y1 - y2;
          if (diff > limit) {
            const half = (diff - limit) * 0.5;
            const prev1 = grid[a];
            const prev2 = grid[b];
            grid[a] = y1 - half;
            grid[b] = y2 + half;
            if (grid[a] !== prev1 || grid[b] !== prev2) {
              changed = true;
            }
          } else if (-diff > limit) {
            const half = (-diff - limit) * 0.5;
            const prev1 = grid[a];
            const prev2 = grid[b];
            grid[a] = y1 + half;
            grid[b] = y2 - half;
            if (grid[a] !== prev1 || grid[b] !== prev2) {
              changed = true;
            }
          }
        }
      }
    }

    // 2. Vertical pairs: row = 0..rows-2, col = 0..cols-1
    for (let row = 0; row < rows - 1; row++) {
      const rowBase = row * cols;
      for (let col = 0; col < cols; col++) {
        const a = rowBase + col;
        const b = a + cols;
        const lockedA = lockedMask[a] !== 0;
        const lockedB = lockedMask[b] !== 0;

        if (lockedA && lockedB) {
          continue;
        }
        if (lockedA) {
          const yLocked = grid[a];
          const yFree = grid[b];
          if (yFree - yLocked > limit) {
            const prev = grid[b];
            grid[b] = yLocked + limit;
            if (grid[b] !== prev) {
              changed = true;
            }
          } else if (yLocked - yFree > limit) {
            const prev = grid[b];
            grid[b] = yLocked - limit;
            if (grid[b] !== prev) {
              changed = true;
            }
          }
        } else if (lockedB) {
          const yFree = grid[a];
          const yLocked = grid[b];
          if (yFree - yLocked > limit) {
            const prev = grid[a];
            grid[a] = yLocked + limit;
            if (grid[a] !== prev) {
              changed = true;
            }
          } else if (yLocked - yFree > limit) {
            const prev = grid[a];
            grid[a] = yLocked - limit;
            if (grid[a] !== prev) {
              changed = true;
            }
          }
        } else {
          const y1 = grid[a];
          const y2 = grid[b];
          const diff = y1 - y2;
          if (diff > limit) {
            const half = (diff - limit) * 0.5;
            const prev1 = grid[a];
            const prev2 = grid[b];
            grid[a] = y1 - half;
            grid[b] = y2 + half;
            if (grid[a] !== prev1 || grid[b] !== prev2) {
              changed = true;
            }
          } else if (-diff > limit) {
            const half = (-diff - limit) * 0.5;
            const prev1 = grid[a];
            const prev2 = grid[b];
            grid[a] = y1 + half;
            grid[b] = y2 - half;
            if (grid[a] !== prev1 || grid[b] !== prev2) {
              changed = true;
            }
          }
        }
      }
    }

    if (!changed) {
      break;
    }
  }
}

/**
 * Relaxes `grid` in place so orthogonal neighbor height differences satisfy
 * `|y1 - y2| / cellM <= maxSlopeTan` (`limit = cellM * maxSlopeTan`) wherever feasible:
 *
 * - Locked cells (`lockedMask[i] !== 0`) are never assigned and remain byte-identical;
 *   `lockedMask` is never mutated.
 * - When both locked and free cells exist, free cells are first clamped into the feasible
 *   Lipschitz cone induced by locked cells so locked walls propagate cleanly across wide grids.
 * - Deterministic Gauss-Seidel sweeps run up to a 64-sweep cap (`sweep = 0..63`), stopping
 *   early after a full sweep that modifies zero Float32 cells:
 *   1. Horizontal pairs: `row = 0..rows-1`, `col = 0..cols-2`, `(i, i + 1)`
 *   2. Vertical pairs: `row = 0..rows-2`, `col = 0..cols-1`, `(i, i + cols)`
 * - Pair rules:
 *   - Both locked: skipped (infeasible locked-locked step conflicts cannot be altered, and
 *     locked heights stay exact).
 *   - One locked, one free: free cell clamped into `[yLocked - limit, yLocked + limit]`.
 *   - Both free: excess `|y1 - y2| - limit` split symmetrically (`+-excess / 2`).
 *
 * @param grid Row-major `Float32Array` of length `cols * rows` (modified in place on free cells).
 * @param cols Positive safe integer column count.
 * @param rows Positive safe integer row count.
 * @param cellM Grid spacing in metres (`> 0`).
 * @param lockedMask `Uint8Array` of length `cols * rows` (`!== 0` marks locked cells; read-only).
 * @param maxSlopeTan Maximum allowed tangent `|dY| / cellM` (`> 0`).
 * @throws {RangeError} On invalid array type/length, grid dimension, non-finite cell, or parameter.
 */
export function enforceGameGridSlopeLimit(
  grid: Float32Array,
  cols: number,
  rows: number,
  cellM: number,
  lockedMask: Uint8Array,
  maxSlopeTan: number
): void {
  if (!(grid instanceof Float32Array)) {
    throw new RangeError('enforceGameGridSlopeLimit: grid must be a Float32Array');
  }
  if (!(lockedMask instanceof Uint8Array)) {
    throw new RangeError('enforceGameGridSlopeLimit: lockedMask must be a Uint8Array');
  }
  if (!Number.isSafeInteger(cols) || cols <= 0) {
    throw new RangeError('enforceGameGridSlopeLimit: cols must be a positive safe integer');
  }
  if (!Number.isSafeInteger(rows) || rows <= 0) {
    throw new RangeError('enforceGameGridSlopeLimit: rows must be a positive safe integer');
  }
  const total = cols * rows;
  if (!Number.isSafeInteger(total) || grid.length !== total || lockedMask.length !== total) {
    throw new RangeError('enforceGameGridSlopeLimit: grid and lockedMask lengths must equal cols * rows');
  }
  if (!Number.isFinite(cellM) || cellM <= 0) {
    throw new RangeError('enforceGameGridSlopeLimit: cellM must be finite and > 0');
  }
  if (!Number.isFinite(maxSlopeTan) || maxSlopeTan <= 0) {
    throw new RangeError('enforceGameGridSlopeLimit: maxSlopeTan must be finite and > 0');
  }

  let lockedCount = 0;
  for (let i = 0; i < total; i++) {
    if (!Number.isFinite(grid[i])) {
      throw new RangeError('enforceGameGridSlopeLimit: grid must contain only finite heights');
    }
    if (lockedMask[i] !== 0) {
      lockedCount++;
    }
  }

  if (total <= 1 || lockedCount === total) {
    return;
  }

  const limit = cellM * maxSlopeTan;

  if (lockedCount > 0) {
    clampFreeCellsToLockedEnvelope(grid, cols, rows, lockedMask, limit);
  }

  runGaussSeidelSlopeSweeps(grid, cols, rows, lockedMask, limit);
}
