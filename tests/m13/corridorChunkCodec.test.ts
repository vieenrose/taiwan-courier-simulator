// FILE: tests/m13/corridorChunkCodec.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  CORRIDOR_CHUNK_FLAG_HEIGHT_I16,
  CORRIDOR_CHUNK_FLAG_QUANTIZED_I16,
  CORRIDOR_CHUNK_HEADER_BYTES,
  CORRIDOR_CHUNK_MAGIC,
  CORRIDOR_CHUNK_SCHEMA_VERSION,
  CorridorChunkCodecError,
  decodeCorridorChunk,
  DEFAULT_CORRIDOR_GRID_COLS,
  DEFAULT_CORRIDOR_GRID_ROWS,
  encodeCorridorChunk,
  reconstructGridFromDecodedTiles,
  sliceGridIntoTiles,
  sortTilesBySpawnPriority,
  type CorridorChunkInput,
  type FullCorridorGrid,
} from '../../src/courier/m13/corridorChunkCodec.js';

function makeSampleChunk(rows = 8, cols = 10): CorridorChunkInput {
  const count = rows * cols;
  const heightsM = new Float32Array(count);
  const roadMask = new Float32Array(count);
  const slopeRad = new Float32Array(count);
  const moisture = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    heightsM[i] = Math.fround(12.375 + i * 1.125 - (i % 5) * 0.5);
    roadMask[i] = (i % 4) / 3;
    slopeRad[i] = ((i % 9) - 4) * 0.18;
    moisture[i] = ((i * 7) % 11) / 10;
  }

  return {
    tileX: -3,
    tileZ: 7,
    rows,
    cols,
    originX: -1240.5,
    originZ: 8420.25,
    cellSizeM: 20.0,
    heightsM,
    roadMask,
    slopeRad,
    moisture,
  };
}

describe('corridorChunkCodec', () => {
  it('writes exact TCSM (0x4D534354) 40-byte little-endian binary header layout', () => {
    const sample = makeSampleChunk(4, 5);
    const buf = encodeCorridorChunk(sample);
    const view = new DataView(buf);

    assert.equal(view.getUint32(0, true), CORRIDOR_CHUNK_MAGIC);
    assert.equal(view.getUint8(0), 0x54); // 'T'
    assert.equal(view.getUint8(1), 0x43); // 'C'
    assert.equal(view.getUint8(2), 0x53); // 'S'
    assert.equal(view.getUint8(3), 0x4d); // 'M'
    assert.equal(view.getUint16(4, true), CORRIDOR_CHUNK_SCHEMA_VERSION);
    assert.equal(view.getUint16(6, true), CORRIDOR_CHUNK_FLAG_QUANTIZED_I16);
    assert.equal(view.getInt16(8, true), -3);
    assert.equal(view.getInt16(10, true), 7);
    assert.equal(view.getUint16(12, true), 4);
    assert.equal(view.getUint16(14, true), 5);
    assert.equal(view.getFloat32(16, true), Math.fround(-1240.5));
    assert.equal(view.getFloat32(20, true), Math.fround(8420.25));
    assert.equal(view.getFloat32(24, true), 20.0);
    assert.equal(view.getUint32(28, true), 4 * 5 * (4 + 6));
    assert.equal(buf.byteLength, CORRIDOR_CHUNK_HEADER_BYTES + 200);
  });

  it('guarantees IEEE-754 bit-exact Float32 height round-trip and byte-exact re-encode', () => {
    const sample = makeSampleChunk(12, 14);
    const encoded1 = encodeCorridorChunk(sample);
    const decoded = decodeCorridorChunk(encoded1);

    const origBits = new Uint32Array(sample.heightsM.buffer);
    const decBits = new Uint32Array(decoded.heightsM.buffer);
    assert.deepEqual(decBits, origBits);

    const encoded2 = encodeCorridorChunk({
      tileX: decoded.tileX,
      tileZ: decoded.tileZ,
      rows: decoded.rows,
      cols: decoded.cols,
      originX: decoded.originX,
      originZ: decoded.originZ,
      cellSizeM: decoded.cellSizeM,
      flags: decoded.flags,
      heightsM: decoded.heightsM,
      roadMask: decoded.roadMaskQuantized,
      slopeRad: decoded.slopeQuantized,
      moisture: decoded.moistureQuantized,
    });
    assert.deepEqual(new Uint8Array(encoded2), new Uint8Array(encoded1));
  });

  it('preserves quantized Int16 roadMask, slopeRad, and moisture within <= 1e-4 precision', () => {
    const sample = makeSampleChunk(10, 10);
    const decoded = decodeCorridorChunk(encodeCorridorChunk(sample));

    for (let i = 0; i < 100; i++) {
      assert.ok(Math.abs((decoded.roadMask[i] ?? 0) - (sample.roadMask[i] ?? 0)) <= 5e-5);
      assert.ok(Math.abs((decoded.slopeRad[i] ?? 0) - (sample.slopeRad[i] ?? 0)) <= 6e-5);
      assert.ok(Math.abs((decoded.moisture[i] ?? 0) - (sample.moisture[i] ?? 0)) <= 5e-5);
    }
  });

  it('supports optional compact Int16 height quantization flag', () => {
    const sample = Object.assign({}, makeSampleChunk(6, 6), {
      flags: CORRIDOR_CHUNK_FLAG_QUANTIZED_I16 | CORRIDOR_CHUNK_FLAG_HEIGHT_I16,
    });
    const buf = encodeCorridorChunk(sample);
    assert.equal(buf.byteLength, CORRIDOR_CHUNK_HEADER_BYTES + 36 * 8);
    const decoded = decodeCorridorChunk(buf);
    for (let i = 0; i < 36; i++) {
      assert.ok(Math.abs((decoded.heightsM[i] ?? 0) - (sample.heightsM[i] ?? 0)) <= 0.051);
    }
  });

  it('detects single-bit corruption in payload via CRC32 checksum error', () => {
    const buf = encodeCorridorChunk(makeSampleChunk(6, 6));
    const bytes = new Uint8Array(buf);
    bytes[CORRIDOR_CHUNK_HEADER_BYTES + 17] =
      (bytes[CORRIDOR_CHUNK_HEADER_BYTES + 17] ?? 0) ^ 0x04;

    assert.throws(
      () => decodeCorridorChunk(buf),
      (err: unknown) =>
        err instanceof CorridorChunkCodecError && err.code === 'CRC32_MISMATCH',
    );
  });

  it('detects single-bit corruption in header coordinates via CRC32 checksum error', () => {
    const buf = encodeCorridorChunk(makeSampleChunk(6, 6));
    const bytes = new Uint8Array(buf);
    bytes[18] = (bytes[18] ?? 0) ^ 0x01;

    assert.throws(
      () => decodeCorridorChunk(buf),
      (err: unknown) =>
        err instanceof CorridorChunkCodecError && err.code === 'CRC32_MISMATCH',
    );
  });

  it('detects single-bit corruption in FNV-1a integrity field', () => {
    const buf = encodeCorridorChunk(makeSampleChunk(6, 6));
    const bytes = new Uint8Array(buf);
    bytes[37] = (bytes[37] ?? 0) ^ 0x80;

    assert.throws(
      () => decodeCorridorChunk(buf),
      (err: unknown) =>
        err instanceof CorridorChunkCodecError && err.code === 'FNV1A_MISMATCH',
    );
  });

  it('rejects truncated buffers (< 40B header or truncated payload)', () => {
    const buf = encodeCorridorChunk(makeSampleChunk(8, 8));
    assert.throws(
      () => decodeCorridorChunk(buf.slice(0, 24)),
      (err: unknown) =>
        err instanceof CorridorChunkCodecError && err.code === 'TRUNCATED_BUFFER',
    );
    assert.throws(
      () => decodeCorridorChunk(buf.slice(0, buf.byteLength - 3)),
      (err: unknown) =>
        err instanceof CorridorChunkCodecError && err.code === 'TRUNCATED_BUFFER',
    );
  });

  it('rejects mismatched payload byte lengths or trailing garbage bytes', () => {
    const buf = encodeCorridorChunk(makeSampleChunk(4, 4));
    const extended = new ArrayBuffer(buf.byteLength + 16);
    new Uint8Array(extended).set(new Uint8Array(buf), 0);

    assert.throws(
      () => decodeCorridorChunk(extended),
      (err: unknown) =>
        err instanceof CorridorChunkCodecError && err.code === 'PAYLOAD_LENGTH_MISMATCH',
    );
  });

  it('rejects invalid magic bytes and unsupported schema versions', () => {
    const badMagic = encodeCorridorChunk(makeSampleChunk(4, 4));
    new DataView(badMagic).setUint32(0, 0x12345678, true);
    assert.throws(
      () => decodeCorridorChunk(badMagic),
      (err: unknown) =>
        err instanceof CorridorChunkCodecError && err.code === 'INVALID_MAGIC',
    );

    const badVer = encodeCorridorChunk(makeSampleChunk(4, 4));
    new DataView(badVer).setUint16(4, 99, true);
    assert.throws(
      () => decodeCorridorChunk(badVer),
      (err: unknown) =>
        err instanceof CorridorChunkCodecError && err.code === 'UNSUPPORTED_VERSION',
    );
  });

  it('rejects zero/negative dimensions or mismatched channel lengths on encode', () => {
    const sample = makeSampleChunk(4, 4);
    assert.throws(
      () => encodeCorridorChunk(Object.assign({}, sample, { rows: 0 })),
      (err: unknown) =>
        err instanceof CorridorChunkCodecError && err.code === 'INVALID_DIMENSIONS',
    );
    assert.throws(
      () => encodeCorridorChunk(Object.assign({}, sample, { heightsM: new Float32Array(7) })),
      (err: unknown) =>
        err instanceof CorridorChunkCodecError && err.code === 'INVALID_DIMENSIONS',
    );
  });

  it('partitions 681x673 corridorGrid cleanly into 121 tiles with exact clamped edge counts', () => {
    const rows = DEFAULT_CORRIDOR_GRID_ROWS;
    const cols = DEFAULT_CORRIDOR_GRID_COLS;
    const total = rows * cols;
    const grid: FullCorridorGrid = {
      rows,
      cols,
      originX: -6730,
      originZ: -6810,
      cellSizeM: 20,
      heightsM: new Float32Array(total),
      roadMask: new Float32Array(total),
      slopeRad: new Float32Array(total),
      moisture: new Float32Array(total),
    };

    const tiles = sliceGridIntoTiles(grid, { tileRows: 64, tileCols: 64 });
    assert.equal(tiles.length, 11 * 11);

    const sumCells = tiles.reduce((acc, t) => acc + t.rows * t.cols, 0);
    assert.equal(sumCells, 681 * 673);

    const cornerTile = tiles[tiles.length - 1];
    assert.ok(cornerTile !== undefined);
    assert.equal(cornerTile.rows, 41);
    assert.equal(cornerTile.cols, 33);
  });

  it('round-trips full 681x673 corridorGrid through slice -> encode -> decode -> reconstruct bit-exactly', () => {
    const rows = DEFAULT_CORRIDOR_GRID_ROWS;
    const cols = DEFAULT_CORRIDOR_GRID_COLS;
    const total = rows * cols;
    const heightsM = new Float32Array(total);
    const roadMask = new Float32Array(total);
    const slopeRad = new Float32Array(total);
    const moisture = new Float32Array(total);

    for (let i = 0; i < total; i++) {
      heightsM[i] = Math.fround(Math.sin(i * 0.013) * 320 + 45.25);
      roadMask[i] = i % 7 === 0 ? 1 : 0;
      slopeRad[i] = ((i % 15) - 7) * 0.08;
      moisture[i] = 0.5;
    }

    const sourceGrid: FullCorridorGrid = {
      rows,
      cols,
      originX: 0,
      originZ: 0,
      cellSizeM: 20,
      heightsM,
      roadMask,
      slopeRad,
      moisture,
    };

    const sliced = sliceGridIntoTiles(sourceGrid, { tileRows: 64, tileCols: 64 });
    const decodedTiles = sliced.map((tile) => decodeCorridorChunk(encodeCorridorChunk(tile)));
    const rebuilt = reconstructGridFromDecodedTiles(decodedTiles, rows, cols, 0, 0, 20);

    assert.deepEqual(
      new Uint32Array(rebuilt.heightsM.buffer),
      new Uint32Array(sourceGrid.heightsM.buffer),
    );
  });

  it('supports padEdgeTiles clamping without out-of-bounds reads and reconstructs 681x673 cleanly', () => {
    const rows = DEFAULT_CORRIDOR_GRID_ROWS;
    const cols = DEFAULT_CORRIDOR_GRID_COLS;
    const total = rows * cols;
    const heightsM = new Float32Array(total);
    for (let i = 0; i < total; i++) {
      heightsM[i] = Math.fround((i % 997) * 0.25);
    }

    const grid: FullCorridorGrid = {
      rows,
      cols,
      originX: -1000,
      originZ: 2000,
      cellSizeM: 20,
      heightsM,
      roadMask: new Float32Array(total),
      slopeRad: new Float32Array(total),
      moisture: new Float32Array(total),
    };

    const paddedTiles = sliceGridIntoTiles(grid, {
      tileRows: 128,
      tileCols: 128,
      padEdgeTiles: true,
    });
    for (const t of paddedTiles) {
      assert.equal(t.rows, 128);
      assert.equal(t.cols, 128);
    }
    const decoded = paddedTiles.map((t) => decodeCorridorChunk(encodeCorridorChunk(t)));
    const rebuilt = reconstructGridFromDecodedTiles(decoded, rows, cols, -1000, 2000, 20);
    assert.deepEqual(rebuilt.heightsM, heightsM);
  });

  it('orders radial +/- 5 km spawn window tiles ahead of outer rings with monotonic ring & distance metadata', () => {
    const tiles = [];
    for (let tz = 0; tz < 12; tz++) {
      for (let tx = 0; tx < 12; tx++) {
        tiles.push({
          tileX: tx,
          tileZ: tz,
          rows: 64,
          cols: 64,
          originX: tx * 1280,
          originZ: tz * 1280,
          cellSizeM: 20,
        });
      }
    }

    const prioritized = sortTilesBySpawnPriority(tiles, {
      spawnX: 6400,
      spawnZ: 6400,
      immediateRadiusM: 5000,
      ringWidthM: 5000,
    });

    assert.equal(prioritized.length, 144);
    assert.equal(prioritized[0]?.distanceToSpawnM, 0);
    assert.equal(prioritized[0]?.withinImmediateSpawnRadius, true);
    assert.equal(prioritized[0]?.priorityTier, 'spawn_immediate_5km');

    let seenOutside5km = false;
    for (let i = 0; i < prioritized.length; i++) {
      const cur = prioritized[i];
      assert.ok(cur !== undefined);
      if (!cur.withinImmediateSpawnRadius) {
        seenOutside5km = true;
        assert.ok(cur.distanceToSpawnM > 5000);
      } else {
        assert.equal(seenOutside5km, false, 'Immediate 5km tile appeared after outer-ring tile');
      }
      if (i > 0) {
        const prev = prioritized[i - 1];
        assert.ok(prev !== undefined);
        assert.ok(cur.ringIndex >= prev.ringIndex);
        if (cur.ringIndex === prev.ringIndex) {
          assert.ok(cur.distanceToSpawnM + 1e-5 >= prev.distanceToSpawnM);
        }
      }
    }
  });
});
