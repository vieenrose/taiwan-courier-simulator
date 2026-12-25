// FILE: src/courier/m13/corridorChunkCodec.ts
/**
 * Taiwan Courier Simulator (台灣宅配模擬器) — Milestone 13 (v2.3-dev)
 * Module 2: Deterministic Binary Corridor Chunk Codec & Radial Spawn Priority Queue
 * Zero-copy ArrayBuffer transfer contract for careerStream.worker.ts (< 3.2 s cold boot).
 * Pure TypeScript — Zero engine, DOM, or Node.js dependencies.
 */

export const CORRIDOR_CHUNK_MAGIC = 0x4d534354 as const; // 'TCSM' in little-endian uint32
export const CORRIDOR_CHUNK_SCHEMA_VERSION = 1 as const;
export const CORRIDOR_CHUNK_HEADER_BYTES = 40 as const;

export const CORRIDOR_CHUNK_FLAG_QUANTIZED_I16 = 0x0001 as const;
export const CORRIDOR_CHUNK_FLAG_HEIGHT_I16 = 0x0002 as const;

export const DEFAULT_CORRIDOR_GRID_ROWS = 681 as const;
export const DEFAULT_CORRIDOR_GRID_COLS = 673 as const;

const UNIT_TO_I16_SCALE = 30_000;
const SLOPE_RAD_TO_I16_SCALE = 20_000;
const HEIGHT_DM_SCALE = 20;

export type CorridorChunkErrorCode =
  | 'TRUNCATED_BUFFER'
  | 'INVALID_MAGIC'
  | 'UNSUPPORTED_VERSION'
  | 'UNSUPPORTED_FLAGS'
  | 'INVALID_DIMENSIONS'
  | 'PAYLOAD_LENGTH_MISMATCH'
  | 'CRC32_MISMATCH'
  | 'FNV1A_MISMATCH';

export class CorridorChunkCodecError extends Error {
  public readonly code: CorridorChunkErrorCode;

  public constructor(code: CorridorChunkErrorCode, message: string) {
    super(`[CorridorChunkCodec:${code}] ${message}`);
    this.name = 'CorridorChunkCodecError';
    this.code = code;
  }
}

export interface CorridorChunkInput {
  readonly tileX: number;
  readonly tileZ: number;
  readonly rows: number;
  readonly cols: number;
  readonly originX: number;
  readonly originZ: number;
  readonly cellSizeM: number;
  readonly flags?: number;
  readonly heightsM: Float32Array;
  readonly roadMask: Float32Array | Int16Array;
  readonly slopeRad: Float32Array | Int16Array;
  readonly moisture: Float32Array | Int16Array;
}

export interface DecodedCorridorChunk {
  readonly magic: number;
  readonly schemaVersion: number;
  readonly flags: number;
  readonly tileX: number;
  readonly tileZ: number;
  readonly rows: number;
  readonly cols: number;
  readonly originX: number;
  readonly originZ: number;
  readonly cellSizeM: number;
  readonly payloadByteLength: number;
  readonly crc32: number;
  readonly fnv1a: number;
  readonly heightsM: Float32Array;
  readonly roadMask: Float32Array;
  readonly slopeRad: Float32Array;
  readonly moisture: Float32Array;
  readonly roadMaskQuantized: Int16Array;
  readonly slopeQuantized: Int16Array;
  readonly moistureQuantized: Int16Array;
}

export interface FullCorridorGrid {
  readonly rows: number;
  readonly cols: number;
  readonly originX: number;
  readonly originZ: number;
  readonly cellSizeM: number;
  readonly heightsM: Float32Array;
  readonly roadMask: Float32Array;
  readonly slopeRad: Float32Array;
  readonly moisture: Float32Array;
}

export interface SliceGridOptions {
  readonly tileRows?: number;
  readonly tileCols?: number;
  readonly padEdgeTiles?: boolean;
  readonly flags?: number;
}

export interface SlicedCorridorTile extends CorridorChunkInput {
  readonly startRow: number;
  readonly startCol: number;
  readonly validRows: number;
  readonly validCols: number;
}

export type SpawnPriorityTier = 'spawn_immediate_5km' | 'mid_ring_15km' | 'far_corridor_stream';

export interface PrioritizedCorridorTile<T extends TileSpatialBounds> {
  readonly tile: T;
  readonly distanceToSpawnM: number;
  readonly centerDistanceToSpawnM: number;
  readonly withinImmediateSpawnRadius: boolean;
  readonly ringIndex: number;
  readonly priorityTier: SpawnPriorityTier;
}

export interface TileSpatialBounds {
  readonly tileX: number;
  readonly tileZ: number;
  readonly rows: number;
  readonly cols: number;
  readonly originX: number;
  readonly originZ: number;
  readonly cellSizeM: number;
}

export interface SpawnPriorityOptions {
  readonly spawnX: number;
  readonly spawnZ: number;
  readonly immediateRadiusM?: number;
  readonly ringWidthM?: number;
}

const CRC32_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32Parts(partA: Uint8Array, partB: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < partA.length; i++) {
    const byte = partA[i] ?? 0;
    const idx = (crc ^ byte) & 0xff;
    crc = (CRC32_TABLE[idx] ?? 0) ^ (crc >>> 8);
  }
  for (let i = 0; i < partB.length; i++) {
    const byte = partB[i] ?? 0;
    const idx = (crc ^ byte) & 0xff;
    crc = (CRC32_TABLE[idx] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function computeFnv1a32Parts(partA: Uint8Array, partB: Uint8Array): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < partA.length; i++) {
    hash ^= partA[i] ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  for (let i = 0; i < partB.length; i++) {
    hash ^= partB[i] ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function clampI16(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  const rounded = Math.round(value);
  if (rounded < -32767) {
    return -32767;
  }
  if (rounded > 32767) {
    return 32767;
  }
  return rounded;
}

function quantizeChannel(
  source: Float32Array | Int16Array,
  scale: number,
  count: number,
): Int16Array {
  if (source instanceof Int16Array) {
    const copy = new Int16Array(count);
    copy.set(source.subarray(0, count));
    return copy;
  }
  const out = new Int16Array(count);
  for (let i = 0; i < count; i++) {
    out[i] = clampI16((source[i] ?? 0) * scale);
  }
  return out;
}

export function encodeCorridorChunk(input: CorridorChunkInput): ArrayBuffer {
  const rows = input.rows;
  const cols = input.cols;
  if (
    !Number.isInteger(rows) ||
    !Number.isInteger(cols) ||
    rows <= 0 ||
    cols <= 0 ||
    rows > 65535 ||
    cols > 65535
  ) {
    throw new CorridorChunkCodecError(
      'INVALID_DIMENSIONS',
      `Invalid chunk dimensions rows=${rows}, cols=${cols}`,
    );
  }
  if (!Number.isFinite(input.cellSizeM) || input.cellSizeM <= 0) {
    throw new CorridorChunkCodecError(
      'INVALID_DIMENSIONS',
      `Invalid cellSizeM=${input.cellSizeM}`,
    );
  }

  const cellCount = rows * cols;
  if (
    input.heightsM.length !== cellCount ||
    input.roadMask.length !== cellCount ||
    input.slopeRad.length !== cellCount ||
    input.moisture.length !== cellCount
  ) {
    throw new CorridorChunkCodecError(
      'INVALID_DIMENSIONS',
      `Channel array lengths must all equal rows*cols (${cellCount})`,
    );
  }

  const flags = input.flags ?? CORRIDOR_CHUNK_FLAG_QUANTIZED_I16;
  const validFlagMask = CORRIDOR_CHUNK_FLAG_QUANTIZED_I16 | CORRIDOR_CHUNK_FLAG_HEIGHT_I16;
  if ((flags & ~validFlagMask) !== 0 || (flags & CORRIDOR_CHUNK_FLAG_QUANTIZED_I16) === 0) {
    throw new CorridorChunkCodecError(
      'UNSUPPORTED_FLAGS',
      `Unsupported chunk flags: 0x${flags.toString(16)}`,
    );
  }

  const quantizeHeightI16 = (flags & CORRIDOR_CHUNK_FLAG_HEIGHT_I16) !== 0;
  const heightBytes = quantizeHeightI16 ? cellCount * 2 : cellCount * 4;
  const secondaryBytes = cellCount * 2 * 3;
  const payloadByteLength = heightBytes + secondaryBytes;
  const totalBytes = CORRIDOR_CHUNK_HEADER_BYTES + payloadByteLength;

  const arrayBuf = new ArrayBuffer(totalBytes);
  const view = new DataView(arrayBuf);

  view.setUint32(0, CORRIDOR_CHUNK_MAGIC, true);
  view.setUint16(4, CORRIDOR_CHUNK_SCHEMA_VERSION, true);
  view.setUint16(6, flags, true);
  view.setInt16(8, input.tileX, true);
  view.setInt16(10, input.tileZ, true);
  view.setUint16(12, rows, true);
  view.setUint16(14, cols, true);
  view.setFloat32(16, input.originX, true);
  view.setFloat32(20, input.originZ, true);
  view.setFloat32(24, input.cellSizeM, true);
  view.setUint32(28, payloadByteLength, true);

  let writeOffset = CORRIDOR_CHUNK_HEADER_BYTES;

  if (quantizeHeightI16) {
    for (let i = 0; i < cellCount; i++) {
      const qH = clampI16((input.heightsM[i] ?? 0) * HEIGHT_DM_SCALE);
      view.setInt16(writeOffset, qH, true);
      writeOffset += 2;
    }
  } else {
    for (let i = 0; i < cellCount; i++) {
      view.setFloat32(writeOffset, input.heightsM[i] ?? 0, true);
      writeOffset += 4;
    }
  }

  const roadMaskQ = quantizeChannel(input.roadMask, UNIT_TO_I16_SCALE, cellCount);
  const slopeQ = quantizeChannel(input.slopeRad, SLOPE_RAD_TO_I16_SCALE, cellCount);
  const moistureQ = quantizeChannel(input.moisture, UNIT_TO_I16_SCALE, cellCount);

  for (let i = 0; i < cellCount; i++) {
    view.setInt16(writeOffset, roadMaskQ[i] ?? 0, true);
    writeOffset += 2;
  }
  for (let i = 0; i < cellCount; i++) {
    view.setInt16(writeOffset, slopeQ[i] ?? 0, true);
    writeOffset += 2;
  }
  for (let i = 0; i < cellCount; i++) {
    view.setInt16(writeOffset, moistureQ[i] ?? 0, true);
    writeOffset += 2;
  }

  const headerMetaBytes = new Uint8Array(arrayBuf, 0, 32);
  const payloadBytes = new Uint8Array(arrayBuf, CORRIDOR_CHUNK_HEADER_BYTES, payloadByteLength);
  const crc32 = computeCrc32Parts(headerMetaBytes, payloadBytes);
  const fnv1a = computeFnv1a32Parts(headerMetaBytes, payloadBytes);

  view.setUint32(32, crc32, true);
  view.setUint32(36, fnv1a, true);

  return arrayBuf;
}

export function decodeCorridorChunk(arrayBuf: ArrayBuffer): DecodedCorridorChunk {
  if (arrayBuf.byteLength < CORRIDOR_CHUNK_HEADER_BYTES) {
    throw new CorridorChunkCodecError(
      'TRUNCATED_BUFFER',
      `ArrayBuffer byteLength (${arrayBuf.byteLength}) < header minimum (${CORRIDOR_CHUNK_HEADER_BYTES})`,
    );
  }

  const view = new DataView(arrayBuf);
  const magic = view.getUint32(0, true);
  if (magic !== CORRIDOR_CHUNK_MAGIC) {
    throw new CorridorChunkCodecError(
      'INVALID_MAGIC',
      `Invalid magic 0x${magic.toString(16)}, expected 0x${CORRIDOR_CHUNK_MAGIC.toString(16)}`,
    );
  }

  const schemaVersion = view.getUint16(4, true);
  if (schemaVersion !== CORRIDOR_CHUNK_SCHEMA_VERSION) {
    throw new CorridorChunkCodecError(
      'UNSUPPORTED_VERSION',
      `Unsupported schema version ${schemaVersion}, expected ${CORRIDOR_CHUNK_SCHEMA_VERSION}`,
    );
  }

  const flags = view.getUint16(6, true);
  const validFlagMask = CORRIDOR_CHUNK_FLAG_QUANTIZED_I16 | CORRIDOR_CHUNK_FLAG_HEIGHT_I16;
  if ((flags & ~validFlagMask) !== 0 || (flags & CORRIDOR_CHUNK_FLAG_QUANTIZED_I16) === 0) {
    throw new CorridorChunkCodecError(
      'UNSUPPORTED_FLAGS',
      `Unsupported flags 0x${flags.toString(16)}`,
    );
  }

  const tileX = view.getInt16(8, true);
  const tileZ = view.getInt16(10, true);
  const rows = view.getUint16(12, true);
  const cols = view.getUint16(14, true);
  const originX = view.getFloat32(16, true);
  const originZ = view.getFloat32(20, true);
  const cellSizeM = view.getFloat32(24, true);
  const payloadByteLength = view.getUint32(28, true);
  const expectedCrc32 = view.getUint32(32, true);
  const expectedFnv1a = view.getUint32(36, true);

  if (rows === 0 || cols === 0 || !Number.isFinite(cellSizeM) || cellSizeM <= 0) {
    throw new CorridorChunkCodecError(
      'INVALID_DIMENSIONS',
      `Invalid decoded dimensions rows=${rows}, cols=${cols}, cellSizeM=${cellSizeM}`,
    );
  }

  const cellCount = rows * cols;
  const quantizeHeightI16 = (flags & CORRIDOR_CHUNK_FLAG_HEIGHT_I16) !== 0;
  const expectedPayloadBytes = (quantizeHeightI16 ? 2 : 4) * cellCount + 6 * cellCount;

  if (arrayBuf.byteLength < CORRIDOR_CHUNK_HEADER_BYTES + payloadByteLength) {
    throw new CorridorChunkCodecError(
      'TRUNCATED_BUFFER',
      `ArrayBuffer truncated: byteLength=${arrayBuf.byteLength}, required=${CORRIDOR_CHUNK_HEADER_BYTES + payloadByteLength}`,
    );
  }

  if (
    payloadByteLength !== expectedPayloadBytes ||
    arrayBuf.byteLength !== CORRIDOR_CHUNK_HEADER_BYTES + expectedPayloadBytes
  ) {
    throw new CorridorChunkCodecError(
      'PAYLOAD_LENGTH_MISMATCH',
      `Payload byte length mismatch: header=${payloadByteLength}, expected=${expectedPayloadBytes}, total=${arrayBuf.byteLength}`,
    );
  }

  const headerMetaBytes = new Uint8Array(arrayBuf, 0, 32);
  const payloadBytes = new Uint8Array(arrayBuf, CORRIDOR_CHUNK_HEADER_BYTES, payloadByteLength);

  const actualCrc32 = computeCrc32Parts(headerMetaBytes, payloadBytes);
  if (actualCrc32 !== expectedCrc32) {
    throw new CorridorChunkCodecError(
      'CRC32_MISMATCH',
      `CRC32 mismatch: expected 0x${expectedCrc32.toString(16)}, computed 0x${actualCrc32.toString(16)}`,
    );
  }

  const actualFnv1a = computeFnv1a32Parts(headerMetaBytes, payloadBytes);
  if (actualFnv1a !== expectedFnv1a) {
    throw new CorridorChunkCodecError(
      'FNV1A_MISMATCH',
      `FNV-1a mismatch: expected 0x${expectedFnv1a.toString(16)}, computed 0x${actualFnv1a.toString(16)}`,
    );
  }

  const heightsM = new Float32Array(cellCount);
  const roadMask = new Float32Array(cellCount);
  const slopeRad = new Float32Array(cellCount);
  const moisture = new Float32Array(cellCount);
  const roadMaskQuantized = new Int16Array(cellCount);
  const slopeQuantized = new Int16Array(cellCount);
  const moistureQuantized = new Int16Array(cellCount);

  let readOffset = CORRIDOR_CHUNK_HEADER_BYTES;

  if (quantizeHeightI16) {
    for (let i = 0; i < cellCount; i++) {
      heightsM[i] = view.getInt16(readOffset, true) / HEIGHT_DM_SCALE;
      readOffset += 2;
    }
  } else {
    for (let i = 0; i < cellCount; i++) {
      heightsM[i] = view.getFloat32(readOffset, true);
      readOffset += 4;
    }
  }

  for (let i = 0; i < cellCount; i++) {
    const q = view.getInt16(readOffset, true);
    roadMaskQuantized[i] = q;
    roadMask[i] = q / UNIT_TO_I16_SCALE;
    readOffset += 2;
  }

  for (let i = 0; i < cellCount; i++) {
    const q = view.getInt16(readOffset, true);
    slopeQuantized[i] = q;
    slopeRad[i] = q / SLOPE_RAD_TO_I16_SCALE;
    readOffset += 2;
  }

  for (let i = 0; i < cellCount; i++) {
    const q = view.getInt16(readOffset, true);
    moistureQuantized[i] = q;
    moisture[i] = q / UNIT_TO_I16_SCALE;
    readOffset += 2;
  }

  return {
    magic,
    schemaVersion,
    flags,
    tileX,
    tileZ,
    rows,
    cols,
    originX,
    originZ,
    cellSizeM,
    payloadByteLength,
    crc32: actualCrc32,
    fnv1a: actualFnv1a,
    heightsM,
    roadMask,
    slopeRad,
    moisture,
    roadMaskQuantized,
    slopeQuantized,
    moistureQuantized,
  };
}

export function sliceGridIntoTiles(
  grid: FullCorridorGrid,
  options?: SliceGridOptions,
): SlicedCorridorTile[] {
  const tileRowsTarget = options?.tileRows ?? 64;
  const tileColsTarget = options?.tileCols ?? 64;
  const padEdgeTiles = options?.padEdgeTiles ?? false;
  const flags = options?.flags ?? CORRIDOR_CHUNK_FLAG_QUANTIZED_I16;

  if (
    grid.rows <= 0 ||
    grid.cols <= 0 ||
    tileRowsTarget <= 0 ||
    tileColsTarget <= 0 ||
    grid.heightsM.length !== grid.rows * grid.cols ||
    grid.roadMask.length !== grid.rows * grid.cols ||
    grid.slopeRad.length !== grid.rows * grid.cols ||
    grid.moisture.length !== grid.rows * grid.cols
  ) {
    throw new CorridorChunkCodecError(
      'INVALID_DIMENSIONS',
      `Invalid source grid (${grid.rows}x${grid.cols}) or tile size (${tileRowsTarget}x${tileColsTarget})`,
    );
  }

  const numTilesZ = Math.ceil(grid.rows / tileRowsTarget);
  const numTilesX = Math.ceil(grid.cols / tileColsTarget);
  const tiles: SlicedCorridorTile[] = [];

  for (let tz = 0; tz < numTilesZ; tz++) {
    const startRow = tz * tileRowsTarget;
    const validRows = Math.min(tileRowsTarget, grid.rows - startRow);
    const outRows = padEdgeTiles ? tileRowsTarget : validRows;

    for (let tx = 0; tx < numTilesX; tx++) {
      const startCol = tx * tileColsTarget;
      const validCols = Math.min(tileColsTarget, grid.cols - startCol);
      const outCols = padEdgeTiles ? tileColsTarget : validCols;
      const count = outRows * outCols;

      const heightsM = new Float32Array(count);
      const roadMask = new Float32Array(count);
      const slopeRad = new Float32Array(count);
      const moisture = new Float32Array(count);

      for (let r = 0; r < outRows; r++) {
        const clampedSrcRow = Math.min(grid.rows - 1, startRow + r);
        const srcRowOffset = clampedSrcRow * grid.cols;
        const dstRowOffset = r * outCols;

        for (let c = 0; c < outCols; c++) {
          const clampedSrcCol = Math.min(grid.cols - 1, startCol + c);
          const srcIdx = srcRowOffset + clampedSrcCol;
          const dstIdx = dstRowOffset + c;

          heightsM[dstIdx] = grid.heightsM[srcIdx] ?? 0;
          roadMask[dstIdx] = grid.roadMask[srcIdx] ?? 0;
          slopeRad[dstIdx] = grid.slopeRad[srcIdx] ?? 0;
          moisture[dstIdx] = grid.moisture[srcIdx] ?? 0;
        }
      }

      tiles.push({
        tileX: tx,
        tileZ: tz,
        startRow,
        startCol,
        validRows,
        validCols,
        rows: outRows,
        cols: outCols,
        originX: grid.originX + startCol * grid.cellSizeM,
        originZ: grid.originZ + startRow * grid.cellSizeM,
        cellSizeM: grid.cellSizeM,
        flags,
        heightsM,
        roadMask,
        slopeRad,
        moisture,
      });
    }
  }

  return tiles;
}

export function reconstructGridFromDecodedTiles(
  tiles: readonly DecodedCorridorChunk[],
  totalRows: number,
  totalCols: number,
  gridOriginX: number,
  gridOriginZ: number,
  cellSizeM: number,
): FullCorridorGrid {
  const count = totalRows * totalCols;
  const heightsM = new Float32Array(count);
  const roadMask = new Float32Array(count);
  const slopeRad = new Float32Array(count);
  const moisture = new Float32Array(count);

  for (let t = 0; t < tiles.length; t++) {
    const tile = tiles[t];
    if (tile === undefined) {
      continue;
    }
    const startCol = Math.round((tile.originX - gridOriginX) / cellSizeM);
    const startRow = Math.round((tile.originZ - gridOriginZ) / cellSizeM);

    for (let r = 0; r < tile.rows; r++) {
      const dstRow = startRow + r;
      if (dstRow < 0 || dstRow >= totalRows) {
        continue;
      }
      for (let c = 0; c < tile.cols; c++) {
        const dstCol = startCol + c;
        if (dstCol < 0 || dstCol >= totalCols) {
          continue;
        }
        const srcIdx = r * tile.cols + c;
        const dstIdx = dstRow * totalCols + dstCol;
        heightsM[dstIdx] = tile.heightsM[srcIdx] ?? 0;
        roadMask[dstIdx] = tile.roadMask[srcIdx] ?? 0;
        slopeRad[dstIdx] = tile.slopeRad[srcIdx] ?? 0;
        moisture[dstIdx] = tile.moisture[srcIdx] ?? 0;
      }
    }
  }

  return {
    rows: totalRows,
    cols: totalCols,
    originX: gridOriginX,
    originZ: gridOriginZ,
    cellSizeM,
    heightsM,
    roadMask,
    slopeRad,
    moisture,
  };
}

export function sortTilesBySpawnPriority<T extends TileSpatialBounds>(
  tiles: readonly T[],
  options: SpawnPriorityOptions,
): PrioritizedCorridorTile<T>[] {
  const immediateRadiusM = options.immediateRadiusM ?? 5_000;
  const ringWidthM = options.ringWidthM ?? 5_000;
  const spawnX = options.spawnX;
  const spawnZ = options.spawnZ;

  const entries: PrioritizedCorridorTile<T>[] = tiles.map((tile) => {
    const minX = tile.originX;
    const maxX = tile.originX + tile.cols * tile.cellSizeM;
    const minZ = tile.originZ;
    const maxZ = tile.originZ + tile.rows * tile.cellSizeM;

    const clampedX = Math.max(minX, Math.min(maxX, spawnX));
    const clampedZ = Math.max(minZ, Math.min(maxZ, spawnZ));
    const dx = spawnX - clampedX;
    const dz = spawnZ - clampedZ;
    const distanceToSpawnM = Math.hypot(dx, dz);

    const centerX = 0.5 * (minX + maxX);
    const centerZ = 0.5 * (minZ + maxZ);
    const centerDistanceToSpawnM = Math.hypot(spawnX - centerX, spawnZ - centerZ);

    const withinImmediateSpawnRadius = distanceToSpawnM <= immediateRadiusM;
    const ringIndex = Math.floor(distanceToSpawnM / Math.max(1, ringWidthM));
    const priorityTier: SpawnPriorityTier = withinImmediateSpawnRadius
      ? 'spawn_immediate_5km'
      : distanceToSpawnM <= immediateRadiusM * 3
        ? 'mid_ring_15km'
        : 'far_corridor_stream';

    return {
      tile,
      distanceToSpawnM,
      centerDistanceToSpawnM,
      withinImmediateSpawnRadius,
      ringIndex,
      priorityTier,
    };
  });

  entries.sort((a, b) => {
    if (a.withinImmediateSpawnRadius !== b.withinImmediateSpawnRadius) {
      return a.withinImmediateSpawnRadius ? -1 : 1;
    }
    if (a.ringIndex !== b.ringIndex) {
      return a.ringIndex - b.ringIndex;
    }
    if (Math.abs(a.distanceToSpawnM - b.distanceToSpawnM) > 1e-5) {
      return a.distanceToSpawnM - b.distanceToSpawnM;
    }
    if (Math.abs(a.centerDistanceToSpawnM - b.centerDistanceToSpawnM) > 1e-5) {
      return a.centerDistanceToSpawnM - b.centerDistanceToSpawnM;
    }
    if (a.tile.tileZ !== b.tile.tileZ) {
      return a.tile.tileZ - b.tile.tileZ;
    }
    return a.tile.tileX - b.tile.tileX;
  });

  return entries;
}
