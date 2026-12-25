// POSL-NC v1.0 — Copyright (c) 2026 Luigi LIU
// M13.2 Deterministic Pre-Baker (v2): packs the MOI 20m DTM-derived 681x673 corridorGrid,
// mid/far tier grids, pre-computed spawn-tier (`near_n2000`) & `far` splat RGBA arrays,
// Chishang paddy terrace solution, pre-adjusted merged WP16.2 road prisms, OSM coastline
// lookup table, and reseated road graph into `public/data/m13_corridor_chunks.bin.gz`
// using `src/courier/m13/corridorChunkCodec.ts` (TCSM tiles with CRC32 + FNV-1a).
//
// Usage: npx tsx scripts/bake-m13-corridor-chunks.mjs

import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { gzipSync } from "node:zlib";

import { getEastTaiwanMap } from "../src/world/eastTaiwanMap.ts";
import { TerrainField } from "../src/world/terrainField.ts";
import { NEAR_TIER_SPECS, FAR_TIER_SPEC } from "../src/world/dtmTerrainTiers.ts";
import { getDtmAssetTelemetry } from "../src/geo/dtmAsset.ts";
import {
  CORRIDOR_CHUNK_FLAG_QUANTIZED_I16,
  encodeCorridorChunk,
  sliceGridIntoTiles,
} from "../src/courier/m13/corridorChunkCodec.ts";
import {
  M13_PACK_HEADER_BYTES,
  M13_PACK_MAGIC,
  M13_PACK_VERSION,
} from "../src/workers/careerStreamTypes.ts";

function align4(n) {
  return (n + 3) & ~3;
}

function bakeSplatRgbaForTier(field, grid, originCol, originRow, cols, rows, corridorSkirt, corrInfo) {
  const rgba = new Uint8Array(cols * rows * 4);
  const gCols = grid.cols;
  const gRows = grid.rows;
  const cellMX = grid.cellMX;
  const cellMZ = grid.cellMZ;
  const originGameX = grid.xMin + originCol * cellMX;
  const originGameZ = grid.zMax - originRow * cellMZ;

  const skirtAt = (wx, wz) => {
    const fx = (wx - corrInfo.xMin) / corrInfo.cellM;
    const fr = (corrInfo.zMax - wz) / corrInfo.cellM;
    const c = Math.max(0, Math.min(corrInfo.cols - 1, Math.round(fx)));
    const r = Math.max(0, Math.min(corrInfo.rows - 1, Math.round(fr)));
    return corridorSkirt[r * corrInfo.cols + c] / 255;
  };

  for (let r = 0; r < rows; r++) {
    const gr = originRow + r;
    const lz = -r * cellMZ;
    for (let c = 0; c < cols; c++) {
      const gc = originCol + c;
      const i = r * cols + c;
      const h = grid.heights[gr * gCols + gc];
      const wx = originGameX + c * cellMX;
      const wz = originGameZ + lz;
      const hL = gc > 0 ? grid.heights[gr * gCols + gc - 1] : h;
      const hR = gc + 1 < gCols ? grid.heights[gr * gCols + gc + 1] : h;
      const hU = gr > 0 ? grid.heights[(gr - 1) * gCols + gc] : h;
      const hD = gr + 1 < gRows ? grid.heights[(gr + 1) * gCols + gc] : h;
      const gx = (hR - hL) / (2 * cellMX);
      const gz = (hU - hD) / (2 * cellMZ);
      const ny = 1 / (Math.hypot(gx, 1, gz) || 1);
      const slopeDeg = (Math.acos(Math.max(0, Math.min(1, ny))) * 180) / Math.PI;
      const skirtRaw = skirtAt(wx, wz);
      const slopeFade = 1 - Math.max(0, Math.min(1, (slopeDeg - 14) / 14));
      const w = field.getSplatWeights(wx, h, wz, slopeDeg, skirtRaw * slopeFade);
      rgba[i * 4 + 0] = Math.round(Math.max(0, Math.min(1, w.grass)) * 255);
      rgba[i * 4 + 1] = Math.round(Math.max(0, Math.min(1, w.rock)) * 255);
      rgba[i * 4 + 2] = Math.round(Math.max(0, Math.min(1, w.paddy)) * 255);
      rgba[i * 4 + 3] = Math.round(Math.max(0, Math.min(1, w.road)) * 255);
    }
  }
  return rgba;
}

function main() {
  const t0 = performance.now();
  console.log("[M13.2 Baker v2] Loading East Taiwan map + MOI 20m DTM...");
  const map = getEastTaiwanMap();
  const field = new TerrainField(map);

  console.log("[M13.2 Baker v2] Computing 681x673 corridorFinal, midFinal, farFinal, paddy & prisms...");
  const corr = field.getCorridorTierGrid();
  const skirt = field.getCorridorRoadSkirtArray();
  const { info: corrInfo } = field.getCorridorRaster();
  const mid = field.getMidTierGrid();
  const far = field.getFarTierGrid();
  const paddy = field.getPaddyTerraceData();
  const prismPkg = field.getPhase16PrismPackage();
  const dtmAsset = getDtmAssetTelemetry();

  // Pre-bake exact splat RGBA for spawn near tier (`near_n2000`) & `far` shell so worker builds vertex buffers off-thread!
  const near0Spec = NEAR_TIER_SPECS[0];
  const near0SplatRgba = bakeSplatRgbaForTier(
    field, corr, near0Spec.originCol, near0Spec.originRow, near0Spec.cols, near0Spec.rows, skirt, corrInfo,
  );
  const farSplatRgba = bakeSplatRgbaForTier(
    field, far, 0, 0, FAR_TIER_SPEC.cols, FAR_TIER_SPEC.rows, skirt, corrInfo,
  );

  // Build FullCorridorGrid in zMin..zMax ascending row order for corridorChunkCodec.ts
  const { cols, rows, cellMX: cellM, xMin, xMax, zMin, zMax } = corr;
  const nCorr = rows * cols;
  const heightsAsc = new Float32Array(nCorr);
  const roadMaskAsc = new Float32Array(nCorr);
  const slopeRadAsc = new Float32Array(nCorr);
  const moistureAsc = new Float32Array(nCorr);

  for (let r = 0; r < rows; r++) {
    const srcRow = rows - 1 - r;
    const srcOff = srcRow * cols;
    const dstOff = r * cols;
    for (let c = 0; c < cols; c++) {
      const h = corr.heights[srcOff + c];
      heightsAsc[dstOff + c] = h;
      roadMaskAsc[dstOff + c] = skirt[srcOff + c] / 255;

      const hL = c > 0 ? corr.heights[srcOff + c - 1] : h;
      const hR = c + 1 < cols ? corr.heights[srcOff + c + 1] : h;
      const hU = srcRow > 0 ? corr.heights[(srcRow - 1) * cols + c] : h;
      const hD = srcRow + 1 < rows ? corr.heights[(srcRow + 1) * cols + c] : h;
      const gx = (hR - hL) / (2 * cellM);
      const gz = (hU - hD) / (2 * cellM);
      const ny = 1 / Math.hypot(gx, 1, gz);
      slopeRadAsc[dstOff + c] = Math.acos(Math.max(0, Math.min(1, ny)));
      const moist = Math.max(0, Math.min(1, (1 - Math.min(1, Math.max(0, h) / 420)) * 0.55 + (1 - ny) * 0.45));
      moistureAsc[dstOff + c] = moist;
    }
  }

  // Slice & encode into self-verifying TCSM binary tiles (128x128 => 36 tiles)
  const tiles = sliceGridIntoTiles(
    {
      rows,
      cols,
      originX: xMin,
      originZ: zMin,
      cellSizeM: cellM,
      heightsM: heightsAsc,
      roadMask: roadMaskAsc,
      slopeRad: slopeRadAsc,
      moisture: moistureAsc,
    },
    {
      tileRows: 128,
      tileCols: 128,
      padEdgeTiles: false,
      flags: CORRIDOR_CHUNK_FLAG_QUANTIZED_I16,
    },
  );
  const encodedTiles = tiles.map((t) => new Uint8Array(encodeCorridorChunk(t)));

  // Pre-bake exact OSM coastline lookup table (-14000..+26000, step 50 m => 801 samples)
  const coastZMin = -14000;
  const coastZMax = 26000;
  const coastStep = 50;
  const coastValues = [];
  for (let z = coastZMin; z <= coastZMax; z += coastStep) {
    coastValues.push(Number(map.coastXAtZ(z).toFixed(3)));
  }

  // Pre-bake exact WP16.2 reseated road node positions & edge vertical profiles
  const nodePositions = {};
  for (const n of map.graph.nodes) {
    nodePositions[n.id] = {
      x: Number(n.position.x.toFixed(4)),
      y: Number(n.position.y.toFixed(4)),
      z: Number(n.position.z.toFixed(4)),
    };
  }
  const edgeOverrides = {};
  for (const e of map.graph.edges) {
    edgeOverrides[e.id] = {
      waypoints: e.waypoints.map((w) => ({
        x: Number(w.x.toFixed(4)),
        y: Number(w.y.toFixed(4)),
        z: Number(w.z.toFixed(4)),
      })),
      verticalProfile: e.samples.map((s) => ({
        s: Number(s.s.toFixed(4)),
        y: Number(s.y.toFixed(4)),
      })),
    };
  }

  // Pre-merge by material & apply exact M3.0/M5.0/M8.0/M10.0 prism vertex tweaks ONCE at bake time!
  const byMat = new Map();
  for (const b of prismPkg.built.merged.meshes) {
    if (b.vertexCount === 0 || b.triangleCount === 0) continue;
    const arr = byMat.get(b.material);
    if (arr) arr.push(b); else byMat.set(b.material, [b]);
  }
  const prismBuffers = [];
  const ta30Edge = map.graph.getEdge("e_ta30_west_climb");
  const fbEdge = map.graph.getEdge("e_ta11_fengbin_shitiping");
  const ta11aEdge = map.graph.getEdge("e_ta11a_east_descent");

  for (const [material, bufs] of byMat) {
    let totalV = 0, totalI = 0, totalTris = 0;
    for (const b of bufs) { totalV += b.vertexCount; totalI += b.indices.length; totalTris += b.triangleCount; }
    const positions = new Float32Array(totalV * 3);
    const normals = new Float32Array(totalV * 3);
    const uvs = new Float32Array(totalV * 2);
    const indices = new Uint32Array(totalI);
    let vo = 0, io = 0;
    for (const b of bufs) {
      positions.set(b.positions, vo * 3);
      normals.set(b.normals, vo * 3);
      uvs.set(b.uvs, vo * 2);
      for (let k = 0; k < b.indices.length; k++) indices[io + k] = b.indices[k] + vo;
      vo += b.vertexCount;
      io += b.indices.length;
    }

    if (material === "civilConcrete" || material === "shotcreteDrain") {
      if (ta30Edge) {
        const halfClearW = ta30Edge.asphaltHalfWidth + ta30Edge.shoulderWidth + 0.55;
        for (let v = 0; v < totalV; v++) {
          const vx = positions[v * 3], vy = positions[v * 3 + 1], vz = positions[v * 3 + 2];
          for (let si = 0; si < ta30Edge.samples.length; si++) {
            const smp = ta30Edge.samples[si];
            const dx = vx - smp.x, dz = vz - smp.z;
            if (dx * dx + dz * dz < 484) {
              const lat = Math.abs(dx * smp.rx + dz * smp.rz);
              if (lat < halfClearW && vy > smp.y - 0.14 && vy < smp.y + 1.65) {
                positions[v * 3 + 1] = smp.y - 0.28;
                break;
              }
            }
          }
        }
      }
      if (fbEdge) {
        const fbMinLat = fbEdge.asphaltHalfWidth - 0.15;
        for (let v = 0; v < totalV; v++) {
          const vx = positions[v * 3], vy = positions[v * 3 + 1], vz = positions[v * 3 + 2];
          let bestS = null, bestD2 = 784;
          for (let si = 0; si < fbEdge.samples.length; si++) {
            const smp = fbEdge.samples[si];
            if (smp.s > 240) continue;
            const dx = vx - smp.x, dz = vz - smp.z;
            const d2 = dx * dx + dz * dz;
            if (d2 < bestD2) { bestD2 = d2; bestS = smp; }
          }
          if (!bestS) continue;
          const lat = (vx - bestS.x) * bestS.rx + (vz - bestS.z) * bestS.rz;
          if (Math.abs(lat) >= fbMinLat && vy > bestS.y + 0.25) {
            positions[v * 3 + 1] = bestS.y + 0.25;
            const sign = lat >= 0 ? 1 : -1;
            normals[v * 3 + 0] = bestS.rx * sign * 0.12;
            normals[v * 3 + 1] = 0.99;
            normals[v * 3 + 2] = bestS.rz * sign * 0.12;
          }
        }
      }
      if (ta11aEdge) {
        const clearLat = ta11aEdge.asphaltHalfWidth + ta11aEdge.shoulderWidth + 2.2;
        const tuckOuterLat = clearLat + 2.6;
        for (let v = 0; v < totalV; v++) {
          const vx = positions[v * 3], vy = positions[v * 3 + 1], vz = positions[v * 3 + 2];
          let bestS = null, bestD2 = 400;
          for (let si = 0; si < ta11aEdge.samples.length; si++) {
            const smp = ta11aEdge.samples[si];
            const dx = vx - smp.x, dz = vz - smp.z;
            const d2 = dx * dx + dz * dz;
            if (d2 < bestD2) { bestD2 = d2; bestS = smp; }
          }
          if (!bestS) continue;
          const lat = (vx - bestS.x) * bestS.rx + (vz - bestS.z) * bestS.rz;
          if (Math.abs(lat) < clearLat && vy > bestS.y - 0.85) {
            positions[v * 3 + 1] = bestS.y - 0.95;
          } else if (lat >= clearLat && lat <= tuckOuterLat && vy > bestS.y - 0.65 && vy < bestS.y + 0.45) {
            positions[v * 3 + 0] = vx - bestS.rx * Math.min(2.2, lat - (ta11aEdge.asphaltHalfWidth + ta11aEdge.shoulderWidth));
            positions[v * 3 + 2] = vz - bestS.rz * Math.min(2.2, lat - (ta11aEdge.asphaltHalfWidth + ta11aEdge.shoulderWidth));
            positions[v * 3 + 1] = bestS.y - 0.95;
          }
        }
      }
    }

    prismBuffers.push({
      material,
      chunkKey: `merged_${material}`,
      vertexCount: totalV,
      triangleCount: totalTris,
      positions,
      normals,
      uvs,
      indices,
    });
  }

  const prismMeshHeaders = prismBuffers.map((b) => ({
    material: b.material,
    chunkKey: b.chunkKey,
    vertexCount: b.vertexCount,
    triangleCount: b.triangleCount,
    posCount: b.positions.length,
    normCount: b.normals.length,
    uvCount: b.uvs.length,
    idxCount: b.indices.length,
  }));

  const metaObj = {
    schemaVersion: M13_PACK_VERSION,
    bakedAtIso: "2026-12-25T00:00:00.000Z",
    corridorGrid: {
      cols,
      rows,
      cellM,
      xMin,
      xMax,
      zMin,
      zMax,
      maxSlopeTan: corr.maxSlopeTan,
      footprintMode: corr.footprintMode,
      stats: field.corridorStats ?? {},
      timing: field.corridorTiming ?? {},
    },
    midGrid: {
      cols: mid.cols,
      rows: mid.rows,
      cellMX: mid.cellMX,
      cellMZ: mid.cellMZ,
      xMin: mid.xMin,
      xMax: mid.xMax,
      zMin: mid.zMin,
      zMax: mid.zMax,
      maxSlopeTan: mid.maxSlopeTan,
      footprintMode: mid.footprintMode,
    },
    farGrid: {
      cols: far.cols,
      rows: far.rows,
      cellMX: far.cellMX,
      cellMZ: far.cellMZ,
      xMin: far.xMin,
      xMax: far.xMax,
      zMin: far.zMin,
      zMax: far.zMax,
      maxSlopeTan: far.maxSlopeTan,
      footprintMode: far.footprintMode,
    },
    coastXTable: {
      zMin: coastZMin,
      zMax: coastZMax,
      step: coastStep,
      values: coastValues,
    },
    reseatPatch: {
      nodePositions,
      edgeOverrides,
      telemetry: map.reseatTelemetry ?? { applied: true },
    },
    paddyData: {
      layout: paddy.layout,
      solution: paddy.solution,
      parentCount: paddy.parentCount,
      subParcelCount: paddy.subParcelCount,
      benchStampCount: paddy.benchStampCount,
      solveMs: paddy.solveMs,
      subParcelFlooded: Array.from(paddy.subParcelFlooded),
      floodedSubParcelCount: paddy.floodedSubParcelCount,
      parentFloodedCount: paddy.parentFloodedCount,
      rasterCheck: paddy.rasterCheck,
    },
    prismTelemetry: prismPkg.telemetry,
    prismStampTelemetry: field.getPrismStampTelemetry(),
    prismMeshHeaders,
    dtmMeta: {
      source: dtmAsset?.source ?? "MOI 20m DTM (16-bit)",
      rawBytes: dtmAsset?.rawBytes ?? 36000000,
      gzBytes: dtmAsset?.gzBytes ?? 0,
      rawSha256: dtmAsset?.rawSha256 ?? "",
      gzSha256: dtmAsset?.gzSha256 ?? "",
      width: dtmAsset?.width ?? 3000,
      height: dtmAsset?.height ?? 6000,
      u16Min: dtmAsset?.u16Min ?? 800,
      u16Max: dtmAsset?.u16Max ?? 36591,
      seaPixels: dtmAsset?.seaPixels ?? 0,
      landPixels: dtmAsset?.landPixels ?? 0,
    },
  };

  const metaJsonBytes = Buffer.from(JSON.stringify(metaObj), "utf8");

  let totalBytes = M13_PACK_HEADER_BYTES;
  totalBytes = align4(totalBytes + metaJsonBytes.byteLength);
  for (const tb of encodedTiles) {
    totalBytes = align4(totalBytes + 4 + tb.byteLength);
  }
  totalBytes = align4(totalBytes + corr.lockedMask.byteLength);
  totalBytes = align4(totalBytes + mid.heights.byteLength);
  totalBytes = align4(totalBytes + mid.lockedMask.byteLength);
  totalBytes = align4(totalBytes + far.heights.byteLength);
  totalBytes = align4(totalBytes + far.lockedMask.byteLength);
  totalBytes = align4(totalBytes + near0SplatRgba.byteLength);
  totalBytes = align4(totalBytes + farSplatRgba.byteLength);
  for (const b of prismBuffers) {
    totalBytes = align4(totalBytes + b.positions.byteLength);
    totalBytes = align4(totalBytes + b.normals.byteLength);
    totalBytes = align4(totalBytes + b.uvs.byteLength);
    totalBytes = align4(totalBytes + b.indices.byteLength);
  }

  const outBuf = new ArrayBuffer(totalBytes);
  const outU8 = new Uint8Array(outBuf);
  const view = new DataView(outBuf);
  view.setUint32(0, M13_PACK_MAGIC, true);
  view.setUint32(4, M13_PACK_VERSION, true);
  view.setUint32(8, metaJsonBytes.byteLength, true);
  view.setUint32(12, encodedTiles.length, true);
  view.setUint32(16, corr.lockedMask.byteLength, true);
  view.setUint32(20, mid.heights.byteLength, true);
  view.setUint32(24, mid.lockedMask.byteLength, true);
  view.setUint32(28, far.heights.byteLength, true);
  view.setUint32(32, far.lockedMask.byteLength, true);
  view.setUint32(36, prismBuffers.length, true);
  view.setUint32(40, near0SplatRgba.byteLength, true);
  view.setUint32(44, farSplatRgba.byteLength, true);

  let off = M13_PACK_HEADER_BYTES;
  const writeRaw = (bytes) => {
    outU8.set(bytes, off);
    off = align4(off + bytes.byteLength);
  };
  const writeTyped = (arr) => {
    writeRaw(new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength));
  };

  writeRaw(metaJsonBytes);
  for (const tb of encodedTiles) {
    view.setUint32(off, tb.byteLength, true);
    off += 4;
    writeRaw(tb);
  }
  writeTyped(corr.lockedMask);
  writeTyped(mid.heights);
  writeTyped(mid.lockedMask);
  writeTyped(far.heights);
  writeTyped(far.lockedMask);
  writeTyped(near0SplatRgba);
  writeTyped(farSplatRgba);
  for (const b of prismBuffers) {
    writeTyped(b.positions);
    writeTyped(b.normals);
    writeTyped(b.uvs);
    writeTyped(b.indices);
  }

  if (off !== totalBytes) {
    throw new Error(`Offset mismatch: off=${off} totalBytes=${totalBytes}`);
  }

  const gzBytes = gzipSync(Buffer.from(outU8), { level: 9 });
  const outPath = path.resolve("public", "data", "m13_corridor_chunks.bin.gz");
  mkdirSync(path.dirname(outPath), { recursive: true });
  writeFileSync(outPath, gzBytes);

  const rawSha = createHash("sha256").update(outU8).digest("hex");
  const gzSha = createHash("sha256").update(gzBytes).digest("hex");
  const elapsedMs = +(performance.now() - t0).toFixed(1);
  console.log("[M13.2 Baker v2] DONE:", {
    outPath,
    tileCount: encodedTiles.length,
    prismMeshes: prismBuffers.length,
    uncompressedMB: +(totalBytes / (1024 * 1024)).toFixed(2),
    gzippedMB: +(gzBytes.byteLength / (1024 * 1024)).toFixed(2),
    rawSha256: rawSha.slice(0, 16) + "...",
    gzSha256: gzSha.slice(0, 16) + "...",
    elapsedMs,
  });
}

main();
