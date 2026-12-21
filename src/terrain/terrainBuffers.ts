/**
 * Provenance — Phase 16 WP16.1 terrain tile buffer generator.
 * Copied verbatim from Gemini Web Task Bridge package
 * answers/taiwan_phase16_terrain_buffers/src/terrainBuffers.ts
 * (SHA-256 d30bb4e7ce0eda0e89b5a0d71546d2a550448b5b6d15c3333661c1fd7d79ef74).
 * Repo adaptation is LIMITED to the import path below (../lib/dtmSampler.ts ->
 * ../geo/dtmSampler; extensionless for the repo tsconfig) and this provenance
 * header. All algorithms, constants and exported semantics are unchanged.
 * Provenance source validated PASS with 0 code repairs by the bridge.
 */
/**
 * Taiwan Courier Simulator — Phase 16 WP16.1 terrain tile buffer builder.
 *
 * Generates deterministic, typed-array vertex and index buffers (`Float32Array`,
 * `Uint32Array`, `Uint8Array`) from a validated 16-bit MOI 20 m DTM raster (`DtmRaster`)
 * without browser, DOM, Node, Babylon.js, Havok, or image-decoder dependencies.
 *
 * Units & registration formulas:
 * - Horizontal & vertical units are 1:1 metres (`DTM_PIXEL_SIZE_M = 20` m base pixel spacing).
 * - Row-major vertex ordering: vertex `(row, col)` has linear index `i = row * cols + col`
 *   with `row` in `0 .. rows - 1` (north -> south) and `col` in `0 .. cols - 1` (west -> east).
 * - Grid pixel coordinates for vertex `(row, col)`:
 *     `gridCol = originCol + col * stride`
 *     `gridRow = originRow + row * stride`
 * - World/local EPSG:3826 metric coordinates (+X east, +Y up, +Z north):
 *     `X = colToX(originCol + col * stride) = -29990 + 20 * (originCol + col * stride)`
 *     `Z = rowToZ(originRow + row * stride) =  59990 - 20 * (originRow + row * stride)`
 *   Note that `Z` decreases as `row` increases because row 0 is the northern edge.
 *
 * Land-safe sea handling:
 * - Each vertex is sampled once via `sampleDtm(raster, X, Z, { mode: 'land' })`.
 * - `landMask[i]` is `1` for land (`u16 > 800`) and `0` for sea / no-data (`u16 <= 800`).
 * - Elevation `Y` uses the land-safe elevation `sample.height` when `sample.isLand` is true
 *   (preventing -20 m sea values from bleeding into coastal land vertices) and `seaFloorY`
 *   (default `-20` m) when `sample.isSea` is true.
 *
 * Coordinate spaces & bounds:
 * - `'world'`: `positions` stores `(X, Y, Z)` in world/local metres.
 * - `'tile'` (default): `positions` subtracts the NW tile origin `(originX, originZ)` in X/Z,
 *   storing `(X - originX, Y, Z - originZ)` while keeping `Y` in absolute metres above sea level.
 * - `bounds` ALWAYS reports world/local metres regardless of `coordinateSpace`, with
 *   `minY` / `maxY` tracking the actual minimum and maximum vertex `Y` across all tile vertices
 *   (including sea vertices at `seaFloorY`).
 *
 * Normals, UVs, winding & sea-triangle culling:
 * - Normals are sampled via `sampleDtmNormal(raster, X, Z, DTM_PIXEL_SIZE_M)` using the global
 *   20 m DTM spacing (never `spacingM`), ensuring identical seam normals across adjacent tiles
 *   and across LOD stride boundaries. Sea centres yield `(0, 1, 0)`.
 * - UVs span `[0, 1]` along each tile axis: `u = col / (cols - 1)`, `v = row / (rows - 1)`.
 * - Indices use `Uint32Array` (`indexType: 'uint32'`). Each cell `(r, c)` with
 *   `a = r * cols + c`, `b = a + 1`, `d = a + cols`, `e = d + 1` emits `(a, b, d)` followed
 *   by `(b, e, d)` in row-major cell order. With `+X` east and `+Z` north, the standard 3D
 *   cross product `cross(v1 - v0, v2 - v0)` has `+Y` upward (`+spacingM^2`). Note: in a
 *   left-handed engine such as Babylon.js (`+X` right, `+Y` up, `+Z` forward/north), `(a, b, d)`
 *   and `(b, e, d)` appear clockwise when viewed from `+Y` looking down `-Y`; depending on the
 *   mesh/material `sideOrientation` convention, the engine bridge may reverse triangle winding
 *   or select clockwise front faces when binding `VertexData`.
 * - When `dropAllSeaTriangles` is `true`, a triangle is omitted from `indices` if and only if
 *   all three of its vertices have `landMask === 0` (mixed land/sea coastal triangles are kept,
 *   and vertex arrays are never compacted).
 */

import {
  type DtmRaster,
  validateDtmRaster,
  sampleDtm,
  sampleDtmNormal,
  colToX,
  rowToZ,
  DTM_PIXEL_SIZE_M,
} from '../geo/dtmSampler';

/**
 * Specification for building a single terrain tile mesh buffer set from a `DtmRaster`.
 */
export interface TerrainTileSpec {
  /** Integer grid column of vertex `(row=0, col=0)` in `[0, width - 1]`. */
  originCol: number;
  /** Integer grid row of vertex `(row=0, col=0)` in `[0, height - 1]` (row 0 = north, rows increase south). */
  originRow: number;
  /** Number of vertex columns (`>= 2`), spaced `stride` pixels eastwards. */
  cols: number;
  /** Number of vertex rows (`>= 2`), spaced `stride` pixels southwards. */
  rows: number;
  /** Integer pixel step (`>= 1`; `1` = 20 m, `2` = 40 m, `8` = 160 m). */
  stride: number;
  /** Vertex X/Z position coordinate space: `'tile'` (default, relative to `originX`/`originZ`) or `'world'`. */
  coordinateSpace?: 'tile' | 'world';
  /** When `true`, omits triangles whose three vertices all have `landMask === 0` (default `false`). */
  dropAllSeaTriangles?: boolean;
  /** Elevation in metres assigned to sampled sea/no-data vertices (default `-20`). */
  seaFloorY?: number;
}

/**
 * Resolved build parameters and triangle culling statistics for a generated terrain tile.
 */
export interface TerrainTileMetadata {
  originCol: number;
  originRow: number;
  cols: number;
  rows: number;
  stride: number;
  spacingM: number;
  coordinateSpace: 'tile' | 'world';
  dropAllSeaTriangles: boolean;
  seaFloorY: number;
  droppedTriangles: number;
}

/**
 * Packed typed-array geometry buffers, land mask, world-space bounds, and metadata for a terrain tile.
 */
export interface TerrainTileBuffers {
  cols: number;
  rows: number;
  stride: number;
  spacingM: number;
  vertexCount: number;
  triangleCount: number;
  indexType: 'uint32';
  /** Interleaved `(x, y, z)` vertex coordinates (`length === vertexCount * 3`), row-major `row * cols + col`. */
  positions: Float32Array;
  /** Interleaved `(x, y, z)` unit upward surface normals (`length === vertexCount * 3`). */
  normals: Float32Array;
  /** Interleaved `(u, v)` texture coordinates (`length === vertexCount * 2`), `u = col / (cols - 1)`, `v = row / (rows - 1)`. */
  uvs: Float32Array;
  /** Triangle vertex indices (`length === triangleCount * 3`), 3 indices per triangle. */
  indices: Uint32Array;
  /** Per-vertex land indicator (`length === vertexCount`): `1` = land (`u16 > 800`), `0` = sea/no-data. */
  landMask: Uint8Array;
  /** World-space bounding box and origin/center descriptors in local EPSG:3826 metres regardless of `coordinateSpace`. */
  bounds: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    minY: number;
    maxY: number;
    originX: number;
    originZ: number;
    centerX: number;
    centerZ: number;
    halfExtentX: number;
    halfExtentZ: number;
  };
  metadata: TerrainTileMetadata;
}

const DEFAULT_COORDINATE_SPACE: 'tile' | 'world' = 'tile';
const DEFAULT_DROP_ALL_SEA_TRIANGLES = false;
const DEFAULT_SEA_FLOOR_Y = -20;
const UINT32_MAX = 0xffffffff;
const LAND_MODE_OPTIONS: { readonly mode: 'land' } = { mode: 'land' };

/**
 * Maps a terrain LOD tier identifier (`'near'`, `'mid'`, `'far'`) to its integer DTM pixel stride
 * (`1` = 20 m, `2` = 40 m, `8` = 160 m).
 *
 * Throws `RangeError` if `tier` is not one of `'near' | 'mid' | 'far'`.
 */
export function terrainStrideForTier(tier: 'near' | 'mid' | 'far'): 1 | 2 | 8 {
  if (tier === 'near') {
    return 1;
  }
  if (tier === 'mid') {
    return 2;
  }
  if (tier === 'far') {
    return 8;
  }
  throw new RangeError(
    `Invalid terrain tier: expected 'near', 'mid', or 'far', got ${String(tier)}`
  );
}

/**
 * Builds deterministic typed-array terrain geometry buffers (`positions`, `normals`, `uvs`,
 * `indices`, `landMask`), world-metre `bounds`, and `metadata` for the sub-grid defined by `spec`.
 *
 * Validates `raster` structurally via `validateDtmRaster(raster, { strict: false })` and validates
 * all `spec` fields and raster extent bounds before allocating buffers. Does not mutate `raster.data`.
 */
export function buildTerrainTile(
  raster: DtmRaster,
  spec: TerrainTileSpec
): TerrainTileBuffers {
  validateDtmRaster(raster, { strict: false });

  if (!spec || typeof spec !== 'object') {
    throw new Error('Invalid TerrainTileSpec: spec must be a non-null object');
  }

  const { width, height } = raster;
  const { originCol, originRow, cols, rows, stride } = spec;

  if (!Number.isInteger(originCol) || originCol < 0 || originCol > width - 1) {
    throw new RangeError(
      `Invalid TerrainTileSpec originCol: expected integer in [0, ${width - 1}], got ${String(originCol)}`
    );
  }
  if (!Number.isInteger(originRow) || originRow < 0 || originRow > height - 1) {
    throw new RangeError(
      `Invalid TerrainTileSpec originRow: expected integer in [0, ${height - 1}], got ${String(originRow)}`
    );
  }
  if (!Number.isInteger(cols) || cols < 2) {
    throw new RangeError(
      `Invalid TerrainTileSpec cols: expected integer >= 2, got ${String(cols)}`
    );
  }
  if (!Number.isInteger(rows) || rows < 2) {
    throw new RangeError(
      `Invalid TerrainTileSpec rows: expected integer >= 2, got ${String(rows)}`
    );
  }
  if (!Number.isInteger(stride) || stride < 1) {
    throw new RangeError(
      `Invalid TerrainTileSpec stride: expected integer >= 1, got ${String(stride)}`
    );
  }

  const endCol = originCol + (cols - 1) * stride;
  if (endCol > width - 1) {
    throw new RangeError(
      `Invalid TerrainTileSpec extent (originCol/cols/stride): final column ${endCol} exceeds raster width - 1 (${width - 1})`
    );
  }

  const endRow = originRow + (rows - 1) * stride;
  if (endRow > height - 1) {
    throw new RangeError(
      `Invalid TerrainTileSpec extent (originRow/rows/stride): final row ${endRow} exceeds raster height - 1 (${height - 1})`
    );
  }

  const coordinateSpace =
    spec.coordinateSpace === undefined ? DEFAULT_COORDINATE_SPACE : spec.coordinateSpace;
  if (coordinateSpace !== 'tile' && coordinateSpace !== 'world') {
    throw new RangeError(
      `Invalid TerrainTileSpec coordinateSpace: expected 'tile' or 'world', got ${String(coordinateSpace)}`
    );
  }

  const dropAllSeaTriangles =
    spec.dropAllSeaTriangles === undefined
      ? DEFAULT_DROP_ALL_SEA_TRIANGLES
      : spec.dropAllSeaTriangles;
  if (typeof dropAllSeaTriangles !== 'boolean') {
    throw new RangeError(
      `Invalid TerrainTileSpec dropAllSeaTriangles: expected boolean, got ${String(dropAllSeaTriangles)}`
    );
  }

  const seaFloorY =
    spec.seaFloorY === undefined ? DEFAULT_SEA_FLOOR_Y : spec.seaFloorY;
  if (typeof seaFloorY !== 'number' || !Number.isFinite(seaFloorY)) {
    throw new RangeError(
      `Invalid TerrainTileSpec seaFloorY: expected finite number, got ${String(seaFloorY)}`
    );
  }

  const vertexCount = cols * rows;
  if (!Number.isSafeInteger(vertexCount) || vertexCount > UINT32_MAX) {
    throw new RangeError(
      `Invalid TerrainTileSpec cols/rows: vertexCount (${vertexCount}) exceeds Uint32 range`
    );
  }

  const spacingM = stride * DTM_PIXEL_SIZE_M;
  const originX = colToX(originCol);
  const originZ = rowToZ(originRow);
  const isTileSpace = coordinateSpace === 'tile';

  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const landMask = new Uint8Array(vertexCount);

  const colDenom = cols - 1;
  const rowDenom = rows - 1;

  let minY = Infinity;
  let maxY = -Infinity;
  let vertexIndex = 0;

  for (let row = 0; row < rows; row++) {
    const gridRow = originRow + row * stride;
    const worldZ = rowToZ(gridRow);
    const posZ = (isTileSpace ? worldZ - originZ : worldZ) + 0;
    const v = row / rowDenom;

    for (let col = 0; col < cols; col++) {
      const gridCol = originCol + col * stride;
      const worldX = colToX(gridCol);
      const posX = (isTileSpace ? worldX - originX : worldX) + 0;

      const sample = sampleDtm(raster, worldX, worldZ, LAND_MODE_OPTIONS);
      const isLand = sample.isLand;
      const y = (isLand ? sample.height : seaFloorY) + 0;

      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      const normal = sampleDtmNormal(raster, worldX, worldZ, DTM_PIXEL_SIZE_M);

      const posOffset = vertexIndex * 3;
      positions[posOffset] = posX;
      positions[posOffset + 1] = y;
      positions[posOffset + 2] = posZ;

      normals[posOffset] = normal.x;
      normals[posOffset + 1] = normal.y;
      normals[posOffset + 2] = normal.z;

      const uvOffset = vertexIndex * 2;
      uvs[uvOffset] = col / colDenom;
      uvs[uvOffset + 1] = v;

      landMask[vertexIndex] = isLand ? 1 : 0;
      vertexIndex++;
    }
  }

  const cellCols = cols - 1;
  const cellRows = rows - 1;
  const maxTriangles = cellCols * cellRows * 2;

  let droppedTriangles = 0;
  let triangleCount = maxTriangles;
  let indices: Uint32Array;

  if (!dropAllSeaTriangles) {
    indices = new Uint32Array(maxTriangles * 3);
    let idxOffset = 0;
    for (let r = 0; r < cellRows; r++) {
      const rowBase = r * cols;
      for (let c = 0; c < cellCols; c++) {
        const a = rowBase + c;
        const b = a + 1;
        const d = a + cols;
        const e = d + 1;

        indices[idxOffset] = a;
        indices[idxOffset + 1] = b;
        indices[idxOffset + 2] = d;
        indices[idxOffset + 3] = b;
        indices[idxOffset + 4] = e;
        indices[idxOffset + 5] = d;
        idxOffset += 6;
      }
    }
  } else {
    for (let r = 0; r < cellRows; r++) {
      const rowBase = r * cols;
      for (let c = 0; c < cellCols; c++) {
        const a = rowBase + c;
        const b = a + 1;
        const d = a + cols;
        const e = d + 1;

        if (landMask[a] === 0 && landMask[b] === 0 && landMask[d] === 0) {
          droppedTriangles++;
        }
        if (landMask[b] === 0 && landMask[e] === 0 && landMask[d] === 0) {
          droppedTriangles++;
        }
      }
    }

    triangleCount = maxTriangles - droppedTriangles;
    indices = new Uint32Array(triangleCount * 3);
    let idxOffset = 0;

    for (let r = 0; r < cellRows; r++) {
      const rowBase = r * cols;
      for (let c = 0; c < cellCols; c++) {
        const a = rowBase + c;
        const b = a + 1;
        const d = a + cols;
        const e = d + 1;

        if (!(landMask[a] === 0 && landMask[b] === 0 && landMask[d] === 0)) {
          indices[idxOffset] = a;
          indices[idxOffset + 1] = b;
          indices[idxOffset + 2] = d;
          idxOffset += 3;
        }
        if (!(landMask[b] === 0 && landMask[e] === 0 && landMask[d] === 0)) {
          indices[idxOffset] = b;
          indices[idxOffset + 1] = e;
          indices[idxOffset + 2] = d;
          idxOffset += 3;
        }
      }
    }
  }

  const minX = originX;
  const maxX = colToX(endCol);
  const maxZ = originZ;
  const minZ = rowToZ(endRow);
  const centerX = (minX + maxX) / 2 + 0;
  const centerZ = (minZ + maxZ) / 2 + 0;
  const halfExtentX = (maxX - minX) / 2 + 0;
  const halfExtentZ = (maxZ - minZ) / 2 + 0;

  return {
    cols,
    rows,
    stride,
    spacingM,
    vertexCount,
    triangleCount,
    indexType: 'uint32',
    positions,
    normals,
    uvs,
    indices,
    landMask,
    bounds: {
      minX,
      maxX,
      minZ,
      maxZ,
      minY,
      maxY,
      originX,
      originZ,
      centerX,
      centerZ,
      halfExtentX,
      halfExtentZ,
    },
    metadata: {
      originCol,
      originRow,
      cols,
      rows,
      stride,
      spacingM,
      coordinateSpace,
      dropAllSeaTriangles,
      seaFloorY: seaFloorY + 0,
      droppedTriangles,
    },
  };
}
