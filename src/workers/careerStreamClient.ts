// POSL-NC v1.0 — Copyright (c) 2026 Luigi LIU
// Main-thread client for `careerStream.worker.ts` (zero-copy ArrayBuffer handoff).

import type {
  CareerStreamWorkerStats,
  CareerWorkerResponse,
  PrebakedCareerWorldBundle,
  PrebakedPrismMeshBuffer,
} from "./careerStreamTypes";

export const M13_CORRIDOR_PACK_REL_PATH = "data/m13_corridor_chunks.bin.gz";

let activeBundle: PrebakedCareerWorldBundle | null = null;
let activeStats: CareerStreamWorkerStats | null = null;

export function getLoadedCareerStreamBundle(): PrebakedCareerWorldBundle | null {
  return activeBundle;
}

export function getCareerStreamWorkerStats(): CareerStreamWorkerStats | null {
  return activeStats;
}

export function resolveWorkerPackUrl(relPath = M13_CORRIDOR_PACK_REL_PATH): string {
  const clean = relPath.replace(/^\/+/, "");
  if (typeof document !== "undefined" && document.baseURI) {
    return new URL(clean, document.baseURI).href;
  }
  if (typeof location !== "undefined" && location.href) {
    return new URL(clean, location.href).href;
  }
  return `./${clean}`;
}

/**
 * Launch the off-thread Career Corridor Worker immediately at boot.
 * Returns a Promise that resolves to the zero-copy hydrated terrain/map bundle,
 * or `null` if the worker/pack is unavailable (graceful fallback to legacy path).
 */
export function startCareerStreamWorker(opts?: {
  readonly spawnX?: number;
  readonly spawnZ?: number;
  readonly immediateRadiusM?: number;
  readonly packUrl?: string;
}): Promise<PrebakedCareerWorldBundle | null> {
  if (activeBundle) return Promise.resolve(activeBundle);
  if (typeof Worker === "undefined") return Promise.resolve(null);

  const packUrl = opts?.packUrl ?? resolveWorkerPackUrl();
  const spawnX = opts?.spawnX ?? 1210; // Hualien Port spawn vicinity
  const spawnZ = opts?.spawnZ ?? 4920;
  const immediateRadiusM = opts?.immediateRadiusM ?? 5_000;

  return new Promise<PrebakedCareerWorldBundle | null>((resolve) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL("./careerStream.worker.ts", import.meta.url), {
        type: "module",
      });
    } catch (err) {
      console.warn("[M13.2] Career stream worker unavailable, falling back:", err);
      resolve(null);
      return;
    }

    const cleanup = () => {
      try {
        worker.terminate();
      } catch {
        /* ignore */
      }
    };

    worker.onmessage = (ev: MessageEvent<CareerWorkerResponse>) => {
      const data = ev.data;
      cleanup();
      if (!data || data.type !== "ready") {
        console.warn("[M13.2] Career stream worker error:", data?.type === "error" ? data.message : "unknown");
        resolve(null);
        return;
      }

      const { meta } = data;
      const cg = meta.corridorGrid;
      const mg = meta.midGrid;
      const fg = meta.farGrid;

      const prismMeshes: PrebakedPrismMeshBuffer[] = meta.prismMeshHeaders.map((hdr, i) => ({
        material: hdr.material,
        chunkKey: hdr.chunkKey,
        vertexCount: hdr.vertexCount,
        triangleCount: hdr.triangleCount,
        positions: data.prismPositions[i]!,
        normals: data.prismNormals[i]!,
        uvs: data.prismUvs[i]!,
        indices: data.prismIndices[i]!,
      }));

      const bundle: PrebakedCareerWorldBundle = {
        corridorFinal: {
          cols: cg.cols,
          rows: cg.rows,
          cellMX: cg.cellM,
          cellMZ: cg.cellM,
          xMin: cg.xMin,
          xMax: cg.xMax,
          zMin: cg.zMin,
          zMax: cg.zMax,
          heights: data.corridorHeights,
          lockedMask: data.corridorLocked,
          maxSlopeTan: cg.maxSlopeTan,
          footprintMode: cg.footprintMode,
          buildMs: data.stats.decodeMs,
        },
        corridorGridInfo: {
          cols: cg.cols,
          rows: cg.rows,
          cellM: cg.cellM,
          xMin: cg.xMin,
          xMax: cg.xMax,
          zMin: cg.zMin,
          zMax: cg.zMax,
          buildMs: data.stats.decodeMs,
        },
        corridorRoadSkirt: data.corridorRoadSkirt,
        corridorStats: cg.stats,
        corridorTiming: cg.timing,
        midFinal: {
          cols: mg.cols,
          rows: mg.rows,
          cellMX: mg.cellMX,
          cellMZ: mg.cellMZ,
          xMin: mg.xMin,
          xMax: mg.xMax,
          zMin: mg.zMin,
          zMax: mg.zMax,
          heights: data.midHeights,
          lockedMask: data.midLocked,
          maxSlopeTan: mg.maxSlopeTan,
          footprintMode: mg.footprintMode,
          buildMs: 0,
        },
        farFinal: {
          cols: fg.cols,
          rows: fg.rows,
          cellMX: fg.cellMX,
          cellMZ: fg.cellMZ,
          xMin: fg.xMin,
          xMax: fg.xMax,
          zMin: fg.zMin,
          zMax: fg.zMax,
          heights: data.farHeights,
          lockedMask: data.farLocked,
          maxSlopeTan: fg.maxSlopeTan,
          footprintMode: fg.footprintMode,
          buildMs: 0,
        },
        paddyData: {
          ...meta.paddyData,
          subParcelFlooded: Uint8Array.from(meta.paddyData.subParcelFlooded),
        },
        coastXTable: meta.coastXTable,
        reseatPatch: meta.reseatPatch,
        prismMeshes,
        prebakedPrismAdjusted: true,
        prebuiltNear0Mesh: data.prebuiltNear0Mesh,
        prebuiltFarMesh: data.prebuiltFarMesh,
        prismTelemetry: meta.prismTelemetry,
        prismStampTelemetry: meta.prismStampTelemetry,
        dtmMeta: meta.dtmMeta,
        workerStats: data.stats,
      };

      activeBundle = bundle;
      activeStats = data.stats;
      resolve(bundle);
    };

    worker.onerror = (err) => {
      console.warn("[M13.2] Career stream worker crashed, falling back:", err.message);
      cleanup();
      resolve(null);
    };

    worker.postMessage({
      type: "start",
      packUrl,
      spawnX,
      spawnZ,
      immediateRadiusM,
    });
  });
}
