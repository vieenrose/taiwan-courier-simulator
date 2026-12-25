// POSL-NC v1.0 — Copyright (c) 2026 Luigi LIU
// M13.2 Off-thread Career Corridor Worker (`careerStream.worker.ts`)
// Fetches compact pre-baked binary corridor chunks, sorts radial +/- 5 km spawn-first
// via `corridorChunkCodec.ts`, verifies CRC32 + FNV-1a off-thread, constructs the
// spawn-immediate (`near_n2000`) & `far` terrain vertex buffers off-thread, and
// transfers all decoded buffers back to the main thread via zero-copy ArrayBuffers.

import {
  CORRIDOR_CHUNK_HEADER_BYTES,
  decodeCorridorChunk,
  reconstructGridFromDecodedTiles,
  sortTilesBySpawnPriority,
  type DecodedCorridorChunk,
  type TileSpatialBounds,
} from "../courier/m13/corridorChunkCodec";
import {
  M13_PACK_HEADER_BYTES,
  M13_PACK_MAGIC,
  M13_PACK_VERSION,
  type CareerWorkerErrorMessage,
  type CareerWorkerResultMessage,
  type CareerWorkerStartMessage,
  type PrebakedPackMetaJson,
  type PrebuiltTierMeshBuffers,
} from "./careerStreamTypes";

function align4(offset: number): number {
  return (offset + 3) & ~3;
}

function isGzipBytes(bytes: Uint8Array): boolean {
  return bytes.byteLength >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

interface RawTileSlice extends TileSpatialBounds {
  readonly rawBuffer: ArrayBuffer;
}

/** Build exact Babylon-ready tier mesh typed arrays off-thread inside the Web Worker. */
function buildTierMeshBuffersOffThread(opts: {
  readonly key: string;
  readonly isFar: boolean;
  readonly gridHeights: Float32Array;
  readonly gCols: number;
  readonly gRows: number;
  readonly xMin: number;
  readonly zMax: number;
  readonly cellMX: number;
  readonly cellMZ: number;
  readonly originCol: number;
  readonly originRow: number;
  readonly cols: number;
  readonly rows: number;
  readonly skirtDrop: number;
  readonly splatRgba: Uint8Array;
  readonly corridorBounds?: { xMin: number; xMax: number; zMin: number; zMax: number };
}): PrebuiltTierMeshBuffers {
  const {
    key, isFar, gridHeights, gCols, gRows, xMin, zMax, cellMX, cellMZ,
    originCol, originRow, cols, rows, skirtDrop, splatRgba, corridorBounds,
  } = opts;
  const originGameX = xMin + originCol * cellMX;
  const originGameZ = zMax - originRow * cellMZ;

  const baseVerts = cols * rows;
  const skirtVerts = skirtDrop > 0 ? 2 * cols + 2 * rows : 0;
  const totalVerts = baseVerts + skirtVerts;
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 4);

  let landVertexCount = 0;
  const invColsM1 = cols > 1 ? 1 / (cols - 1) : 0;
  const invRowsM1 = rows > 1 ? 1 / (rows - 1) : 0;
  const inv2CellX = 1 / (2 * cellMX);
  const inv2CellZ = 1 / (2 * cellMZ);
  const inv255 = 1 / 255;

  for (let r = 0; r < rows; r++) {
    const gr = originRow + r;
    const lz = -r * cellMZ;
    const grOff = gr * gCols;
    const rOff = r * cols;
    const vCoord = r * invRowsM1;
    for (let c = 0; c < cols; c++) {
      const gc = originCol + c;
      const i = rOff + c;
      const lx = c * cellMX;
      const h = gridHeights[grOff + gc]!;
      positions[i * 3] = lx;
      positions[i * 3 + 1] = h;
      positions[i * 3 + 2] = lz;
      uvs[i * 2] = c * invColsM1;
      uvs[i * 2 + 1] = vCoord;

      const hL = gc > 0 ? gridHeights[grOff + gc - 1]! : h;
      const hR = gc + 1 < gCols ? gridHeights[grOff + gc + 1]! : h;
      const hU = gr > 0 ? gridHeights[(gr - 1) * gCols + gc]! : h;
      const hD = gr + 1 < gRows ? gridHeights[(gr + 1) * gCols + gc]! : h;
      const gx = (hR - hL) * inv2CellX;
      const gz = (hU - hD) * inv2CellZ;
      const invLen = 1 / (Math.hypot(gx, 1, gz) || 1);
      normals[i * 3] = -gx * invLen;
      normals[i * 3 + 1] = invLen;
      normals[i * 3 + 2] = -gz * invLen;

      colors[i * 4] = splatRgba[i * 4]! * inv255;
      colors[i * 4 + 1] = splatRgba[i * 4 + 1]! * inv255;
      colors[i * 4 + 2] = splatRgba[i * 4 + 2]! * inv255;
      colors[i * 4 + 3] = splatRgba[i * 4 + 3]! * inv255;
      if (h > 0.2) landVertexCount++;
    }
  }

  const maxGridTris = (rows - 1) * (cols - 1) * 2;
  const maxSkirtTris = skirtDrop > 0 ? (2 * (cols - 1) + 2 * (rows - 1)) * 2 : 0;
  const idxBuf = new Uint32Array((maxGridTris + maxSkirtTris) * 3);
  let idxCursor = 0;
  let triangleCount = 0;

  for (let r = 0; r < rows - 1; r++) {
    const rowOff = r * cols;
    for (let c = 0; c < cols - 1; c++) {
      const a = rowOff + c;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;
      if (isFar && corridorBounds) {
        for (let t = 0; t < 2; t++) {
          const i0 = t === 0 ? a : b;
          const i1 = t === 0 ? b : e;
          const i2 = d;
          const wx = originGameX + (positions[i0 * 3]! + positions[i1 * 3]! + positions[i2 * 3]!) / 3;
          const wz = originGameZ + (positions[i0 * 3 + 2]! + positions[i1 * 3 + 2]! + positions[i2 * 3 + 2]!) / 3;
          if (wx >= corridorBounds.xMin && wx <= corridorBounds.xMax && wz >= corridorBounds.zMin && wz <= corridorBounds.zMax) {
            continue;
          }
          triangleCount++;
          idxBuf[idxCursor++] = i0;
          idxBuf[idxCursor++] = i1;
          idxBuf[idxCursor++] = i2;
        }
      } else {
        triangleCount += 2;
        idxBuf[idxCursor++] = a;
        idxBuf[idxCursor++] = b;
        idxBuf[idxCursor++] = d;
        idxBuf[idxCursor++] = b;
        idxBuf[idxCursor++] = e;
        idxBuf[idxCursor++] = d;
      }
    }
  }

  if (skirtDrop > 0) {
    let vCursor = baseVerts;
    const addSkirt = (edgeIndices: number[]) => {
      const base = vCursor;
      for (let k = 0; k < edgeIndices.length; k++) {
        const vi = edgeIndices[k]!;
        const dst = vCursor++;
        positions[dst * 3] = positions[vi * 3]!;
        positions[dst * 3 + 1] = positions[vi * 3 + 1]! - skirtDrop;
        positions[dst * 3 + 2] = positions[vi * 3 + 2]!;
        normals[dst * 3] = normals[vi * 3]!;
        normals[dst * 3 + 1] = normals[vi * 3 + 1]!;
        normals[dst * 3 + 2] = normals[vi * 3 + 2]!;
        uvs[dst * 2] = uvs[vi * 2]!;
        uvs[dst * 2 + 1] = uvs[vi * 2 + 1]!;
        colors[dst * 4] = colors[vi * 4]!;
        colors[dst * 4 + 1] = colors[vi * 4 + 1]!;
        colors[dst * 4 + 2] = colors[vi * 4 + 2]!;
        colors[dst * 4 + 3] = colors[vi * 4 + 3]!;
      }
      for (let k = 0; k < edgeIndices.length - 1; k++) {
        const t0i = edgeIndices[k]!, t1i = edgeIndices[k + 1]!;
        const b0 = base + k, b1 = base + k + 1;
        idxBuf[idxCursor++] = t0i;
        idxBuf[idxCursor++] = b0;
        idxBuf[idxCursor++] = b1;
        idxBuf[idxCursor++] = t0i;
        idxBuf[idxCursor++] = b1;
        idxBuf[idxCursor++] = t1i;
      }
    };
    const botEdge: number[] = [];
    const topEdge: number[] = [];
    const leftEdge: number[] = [];
    const rightEdge: number[] = [];
    for (let c = 0; c < cols; c++) botEdge.push((rows - 1) * cols + c);
    for (let c = cols - 1; c >= 0; c--) topEdge.push(c);
    for (let r = rows - 1; r >= 0; r--) leftEdge.push(r * cols);
    for (let r = 0; r < rows; r++) rightEdge.push(r * cols + (cols - 1));
    addSkirt(botEdge);
    addSkirt(topEdge);
    addSkirt(leftEdge);
    addSkirt(rightEdge);
  }

  const indices = idxCursor === idxBuf.length ? idxBuf : idxBuf.slice(0, idxCursor);
  return {
    key,
    originGameX,
    originGameZ,
    cols,
    rows,
    cellMX,
    cellMZ,
    skirtDrop,
    landVertexCount,
    triangleCount,
    positions,
    normals,
    uvs,
    colors,
    indices,
  };
}

async function handleStart(msg: CareerWorkerStartMessage): Promise<void> {
  const tStart = performance.now();
  const res = await fetch(msg.packUrl);
  if (!res.ok) {
    throw new Error(`Failed to fetch corridor chunk pack (${res.status}): ${msg.packUrl}`);
  }
  const fetched = new Uint8Array(await res.arrayBuffer());
  const tFetch = performance.now();

  let rawBytes: Uint8Array;
  if (isGzipBytes(fetched)) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("DecompressionStream('gzip') unavailable in worker");
    }
    const stream = new Blob([fetched]).stream().pipeThrough(new DecompressionStream("gzip"));
    rawBytes = new Uint8Array(await new Response(stream).arrayBuffer());
  } else {
    rawBytes = fetched;
  }
  const tDecompress = performance.now();

  const buf = new ArrayBuffer(rawBytes.byteLength);
  new Uint8Array(buf).set(rawBytes);
  if (buf.byteLength < M13_PACK_HEADER_BYTES) {
    throw new Error(`Truncated M13P pack: ${buf.byteLength} bytes`);
  }
  const view = new DataView(buf);
  const magic = view.getUint32(0, true);
  if (magic !== M13_PACK_MAGIC) {
    throw new Error(`Invalid M13P magic: 0x${magic.toString(16)}`);
  }
  const version = view.getUint32(4, true);
  if (version !== M13_PACK_VERSION) {
    throw new Error(`Unsupported M13P version: ${version}`);
  }

  const metaJsonLen = view.getUint32(8, true);
  const tileCount = view.getUint32(12, true);
  const corridorLockedLen = view.getUint32(16, true);
  const midHeightsByteLen = view.getUint32(20, true);
  const midLockedLen = view.getUint32(24, true);
  const farHeightsByteLen = view.getUint32(28, true);
  const farLockedLen = view.getUint32(32, true);
  const prismMeshCount = view.getUint32(36, true);
  const near0SplatLen = view.getUint32(40, true);
  const farSplatLen = view.getUint32(44, true);

  let off: number = M13_PACK_HEADER_BYTES;
  const metaJsonBytes = new Uint8Array(buf, off, metaJsonLen);
  const meta = JSON.parse(new TextDecoder().decode(metaJsonBytes)) as PrebakedPackMetaJson;
  off = align4(off + metaJsonLen);

  // 1. Index all encoded TCSM tile headers
  const rawTiles: RawTileSlice[] = [];
  for (let i = 0; i < tileCount; i++) {
    const tileLen = view.getUint32(off, true);
    off += 4;
    if (tileLen < CORRIDOR_CHUNK_HEADER_BYTES || off + tileLen > buf.byteLength) {
      throw new Error(`Corrupt tile #${i} length=${tileLen}`);
    }
    const tileBuf = buf.slice(off, off + tileLen);
    off = align4(off + tileLen);
    const tv = new DataView(tileBuf);
    rawTiles.push({
      tileX: tv.getInt16(8, true),
      tileZ: tv.getInt16(10, true),
      rows: tv.getUint16(12, true),
      cols: tv.getUint16(14, true),
      originX: tv.getFloat32(16, true),
      originZ: tv.getFloat32(20, true),
      cellSizeM: tv.getFloat32(24, true),
      rawBuffer: tileBuf,
    });
  }

  // 2. Sort radial +/- 5 km spawn-first using corridorChunkCodec.ts
  const prioritized = sortTilesBySpawnPriority(rawTiles, {
    spawnX: msg.spawnX,
    spawnZ: msg.spawnZ,
    immediateRadiusM: msg.immediateRadiusM ?? 5_000,
    ringWidthM: 5_000,
  });

  let immediate5kmTileCount = 0;
  let mid15kmTileCount = 0;
  let farTileCount = 0;
  const decodedTiles: DecodedCorridorChunk[] = new Array(prioritized.length);
  for (let i = 0; i < prioritized.length; i++) {
    const p = prioritized[i]!;
    if (p.priorityTier === "spawn_immediate_5km") immediate5kmTileCount++;
    else if (p.priorityTier === "mid_ring_15km") mid15kmTileCount++;
    else farTileCount++;
    decodedTiles[i] = decodeCorridorChunk(p.tile.rawBuffer);
  }

  // Reconstruct full 681x673 corridor grid off-thread
  const cg = meta.corridorGrid;
  const reconstructed = reconstructGridFromDecodedTiles(
    decodedTiles,
    cg.rows,
    cg.cols,
    cg.xMin,
    cg.zMin,
    cg.cellM,
  );

  const nCorr = cg.rows * cg.cols;
  const corridorHeights = new Float32Array(nCorr);
  const corridorRoadSkirt = new Uint8Array(nCorr);
  for (let r = 0; r < cg.rows; r++) {
    const srcRow = (cg.rows - 1 - r) * cg.cols;
    const dstRow = r * cg.cols;
    for (let c = 0; c < cg.cols; c++) {
      corridorHeights[dstRow + c] = reconstructed.heightsM[srcRow + c]!;
      const rm = reconstructed.roadMask[srcRow + c]!;
      corridorRoadSkirt[dstRow + c] = Math.round(Math.max(0, Math.min(1, rm)) * 255);
    }
  }

  // 3. Extract remaining binary buffers into standalone transferable ArrayBuffers
  const copyU8 = (len: number): Uint8Array => {
    const out = new Uint8Array(len);
    out.set(new Uint8Array(buf, off, len));
    off = align4(off + len);
    return out;
  };
  const viewU8 = (len: number): Uint8Array => {
    const out = new Uint8Array(buf, off, len);
    off = align4(off + len);
    return out;
  };
  const copyF32 = (byteLen: number): Float32Array => {
    const ab = buf.slice(off, off + byteLen);
    off = align4(off + byteLen);
    return new Float32Array(ab);
  };
  const copyU32 = (byteLen: number): Uint32Array => {
    const ab = buf.slice(off, off + byteLen);
    off = align4(off + byteLen);
    return new Uint32Array(ab);
  };

  const corridorLocked = copyU8(corridorLockedLen);
  const midHeights = copyF32(midHeightsByteLen);
  const midLocked = copyU8(midLockedLen);
  const farHeights = copyF32(farHeightsByteLen);
  const farLocked = copyU8(farLockedLen);
  const near0SplatRgba = viewU8(near0SplatLen);
  const farSplatRgba = viewU8(farSplatLen);

  const prismPositions: Float32Array[] = [];
  const prismNormals: Float32Array[] = [];
  const prismUvs: Float32Array[] = [];
  const prismIndices: Uint32Array[] = [];
  for (let i = 0; i < prismMeshCount; i++) {
    const hdr = meta.prismMeshHeaders[i]!;
    prismPositions.push(copyF32(hdr.posCount * 4));
    prismNormals.push(copyF32(hdr.normCount * 4));
    prismUvs.push(copyF32(hdr.uvCount * 4));
    prismIndices.push(copyU32(hdr.idxCount * 4));
  }

  // 4. Build spawn-active `near_n2000` (401x401 + skirt) and `far` (148x135 + skirt) mesh buffers off-thread!
  const fg = meta.farGrid;
  const prebuiltNear0Mesh = buildTierMeshBuffersOffThread({
    key: "near_n2000",
    isFar: false,
    gridHeights: corridorHeights,
    gCols: cg.cols,
    gRows: cg.rows,
    xMin: cg.xMin,
    zMax: cg.zMax,
    cellMX: cg.cellM,
    cellMZ: cg.cellM,
    originCol: 120,
    originRow: 36,
    cols: 401,
    rows: 401,
    skirtDrop: 12,
    splatRgba: near0SplatRgba,
  });

  const prebuiltFarMesh = buildTierMeshBuffersOffThread({
    key: "distantTerrain_0_0",
    isFar: true,
    gridHeights: farHeights,
    gCols: fg.cols,
    gRows: fg.rows,
    xMin: fg.xMin,
    zMax: fg.zMax,
    cellMX: fg.cellMX,
    cellMZ: fg.cellMZ,
    originCol: 0,
    originRow: 0,
    cols: fg.cols,
    rows: fg.rows,
    skirtDrop: 140,
    splatRgba: farSplatRgba,
    corridorBounds: { xMin: cg.xMin, xMax: cg.xMax, zMin: cg.zMin, zMax: cg.zMax },
  });

  const tDone = performance.now();
  const transferables: Transferable[] = [
    corridorHeights.buffer,
    corridorRoadSkirt.buffer,
    corridorLocked.buffer,
    midHeights.buffer,
    midLocked.buffer,
    farHeights.buffer,
    farLocked.buffer,
    prebuiltNear0Mesh.positions.buffer,
    prebuiltNear0Mesh.normals.buffer,
    prebuiltNear0Mesh.uvs.buffer,
    prebuiltNear0Mesh.colors.buffer,
    prebuiltNear0Mesh.indices.buffer,
    prebuiltFarMesh.positions.buffer,
    prebuiltFarMesh.normals.buffer,
    prebuiltFarMesh.uvs.buffer,
    prebuiltFarMesh.colors.buffer,
    prebuiltFarMesh.indices.buffer,
  ];
  for (let i = 0; i < prismMeshCount; i++) {
    transferables.push(
      prismPositions[i]!.buffer,
      prismNormals[i]!.buffer,
      prismUvs[i]!.buffer,
      prismIndices[i]!.buffer,
    );
  }

  const response: CareerWorkerResultMessage = {
    type: "ready",
    meta,
    corridorHeights,
    corridorRoadSkirt,
    corridorLocked,
    midHeights,
    midLocked,
    farHeights,
    farLocked,
    prismPositions,
    prismNormals,
    prismUvs,
    prismIndices,
    prebuiltNear0Mesh,
    prebuiltFarMesh,
    stats: {
      packBytes: fetched.byteLength,
      uncompressedBytes: rawBytes.byteLength,
      tileCount,
      immediate5kmTileCount,
      mid15kmTileCount,
      farTileCount,
      crc32VerifiedCount: decodedTiles.length,
      fetchMs: +(tFetch - tStart).toFixed(1),
      decompressMs: +(tDecompress - tFetch).toFixed(1),
      decodeMs: +(tDone - tDecompress).toFixed(1),
      totalWorkerMs: +(tDone - tStart).toFixed(1),
      spawnX: msg.spawnX,
      spawnZ: msg.spawnZ,
    },
  };

  (self as unknown as Worker).postMessage(response, transferables);
}

self.addEventListener("message", (ev: MessageEvent<CareerWorkerStartMessage>) => {
  const msg = ev.data;
  if (!msg || msg.type !== "start") return;
  handleStart(msg).catch((err) => {
    const errMsg: CareerWorkerErrorMessage = {
      type: "error",
      message: err instanceof Error ? err.message : String(err),
    };
    (self as unknown as Worker).postMessage(errMsg);
  });
});
