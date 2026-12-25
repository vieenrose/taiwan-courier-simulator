// POSL-NC v1.0 — Copyright (c) 2026 Luigi LIU
// M13.2 Off-thread Career Corridor Streaming types & binary archive schema.

import type { CorridorGridInfo, PaddyTerraceData, TierHeightGrid } from "../world/terrainField";
import type { Phase16PrismPackage } from "../world/phase16RoadPrisms";
import type { Vec3 } from "../engine/coords";

export const M13_PACK_MAGIC = 0x5033314d as const; // 'M13P' little-endian
export const M13_PACK_VERSION = 2 as const;
export const M13_PACK_HEADER_BYTES = 48 as const;

export interface PrebuiltTierMeshBuffers {
  readonly key: string;
  readonly originGameX: number;
  readonly originGameZ: number;
  readonly cols: number;
  readonly rows: number;
  readonly cellMX: number;
  readonly cellMZ: number;
  readonly skirtDrop: number;
  readonly landVertexCount: number;
  readonly triangleCount: number;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly colors: Float32Array;
  readonly indices: Uint32Array;
}

export interface PrebakedCoastTable {
  readonly zMin: number;
  readonly zMax: number;
  readonly step: number;
  readonly values: readonly number[];
}

export interface PrebakedReseatEdgeOverride {
  readonly waypoints: readonly Vec3[];
  readonly verticalProfile: readonly { readonly s: number; readonly y: number }[];
}

export interface PrebakedReseatPatch {
  readonly nodePositions: Readonly<Record<string, Vec3>>;
  readonly edgeOverrides: Readonly<Record<string, PrebakedReseatEdgeOverride>>;
  readonly telemetry: Readonly<Record<string, unknown>>;
}

export interface PrebakedPrismMeshHeader {
  readonly material: "civilConcrete" | "shotcreteDrain";
  readonly chunkKey: string;
  readonly vertexCount: number;
  readonly triangleCount: number;
  readonly posCount: number;
  readonly normCount: number;
  readonly uvCount: number;
  readonly idxCount: number;
}

export interface PrebakedPrismMeshBuffer {
  readonly material: "civilConcrete" | "shotcreteDrain";
  readonly chunkKey: string;
  readonly vertexCount: number;
  readonly triangleCount: number;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint32Array;
}

export interface PrebakedPackMetaJson {
  readonly schemaVersion: number;
  readonly bakedAtIso: string;
  readonly corridorGrid: {
    readonly cols: number;
    readonly rows: number;
    readonly cellM: number;
    readonly xMin: number;
    readonly xMax: number;
    readonly zMin: number;
    readonly zMax: number;
    readonly maxSlopeTan: number;
    readonly footprintMode: string;
    readonly stats: Record<string, unknown>;
    readonly timing: Record<string, number>;
  };
  readonly midGrid: {
    readonly cols: number;
    readonly rows: number;
    readonly cellMX: number;
    readonly cellMZ: number;
    readonly xMin: number;
    readonly xMax: number;
    readonly zMin: number;
    readonly zMax: number;
    readonly maxSlopeTan: number;
    readonly footprintMode: string;
  };
  readonly farGrid: {
    readonly cols: number;
    readonly rows: number;
    readonly cellMX: number;
    readonly cellMZ: number;
    readonly xMin: number;
    readonly xMax: number;
    readonly zMin: number;
    readonly zMax: number;
    readonly maxSlopeTan: number;
    readonly footprintMode: string;
  };
  readonly coastXTable: PrebakedCoastTable;
  readonly reseatPatch: PrebakedReseatPatch;
  readonly paddyData: Omit<PaddyTerraceData, "subParcelFlooded"> & {
    readonly subParcelFlooded: readonly number[];
  };
  readonly prismTelemetry: Phase16PrismPackage["telemetry"];
  readonly prismStampTelemetry: Record<string, unknown> | null;
  readonly prismMeshHeaders: readonly PrebakedPrismMeshHeader[];
  readonly dtmMeta: {
    readonly source: string;
    readonly rawBytes: number;
    readonly gzBytes: number;
    readonly rawSha256: string;
    readonly gzSha256: string;
    readonly width: number;
    readonly height: number;
    readonly u16Min: number;
    readonly u16Max: number;
    readonly seaPixels: number;
    readonly landPixels: number;
  };
}

export interface CareerStreamWorkerStats {
  readonly packBytes: number;
  readonly uncompressedBytes: number;
  readonly tileCount: number;
  readonly immediate5kmTileCount: number;
  readonly mid15kmTileCount: number;
  readonly farTileCount: number;
  readonly crc32VerifiedCount: number;
  readonly fetchMs: number;
  readonly decompressMs: number;
  readonly decodeMs: number;
  readonly totalWorkerMs: number;
  readonly spawnX: number;
  readonly spawnZ: number;
}

export interface PrebakedCareerWorldBundle {
  readonly corridorFinal: TierHeightGrid;
  readonly corridorGridInfo: CorridorGridInfo;
  readonly corridorRoadSkirt: Uint8Array;
  readonly corridorStats: Record<string, unknown>;
  readonly corridorTiming: Record<string, number>;
  readonly midFinal: TierHeightGrid;
  readonly farFinal: TierHeightGrid;
  readonly paddyData: PaddyTerraceData;
  readonly coastXTable: PrebakedCoastTable;
  readonly reseatPatch: PrebakedReseatPatch;
  readonly prismMeshes: readonly PrebakedPrismMeshBuffer[];
  readonly prebakedPrismAdjusted?: boolean;
  readonly prebuiltNear0Mesh?: PrebuiltTierMeshBuffers | null;
  readonly prebuiltFarMesh?: PrebuiltTierMeshBuffers | null;
  readonly prismTelemetry: Phase16PrismPackage["telemetry"];
  readonly prismStampTelemetry: Record<string, unknown> | null;
  readonly dtmMeta: PrebakedPackMetaJson["dtmMeta"];
  readonly workerStats: CareerStreamWorkerStats;
}

export interface CareerWorkerStartMessage {
  readonly type: "start";
  readonly packUrl: string;
  readonly spawnX: number;
  readonly spawnZ: number;
  readonly immediateRadiusM?: number;
}

export interface CareerWorkerResultMessage {
  readonly type: "ready";
  readonly meta: PrebakedPackMetaJson;
  readonly corridorHeights: Float32Array;
  readonly corridorRoadSkirt: Uint8Array;
  readonly corridorLocked: Uint8Array;
  readonly midHeights: Float32Array;
  readonly midLocked: Uint8Array;
  readonly farHeights: Float32Array;
  readonly farLocked: Uint8Array;
  readonly prismPositions: Float32Array[];
  readonly prismNormals: Float32Array[];
  readonly prismUvs: Float32Array[];
  readonly prismIndices: Uint32Array[];
  readonly prebuiltNear0Mesh: PrebuiltTierMeshBuffers;
  readonly prebuiltFarMesh: PrebuiltTierMeshBuffers;
  readonly stats: CareerStreamWorkerStats;
}

export interface CareerWorkerErrorMessage {
  readonly type: "error";
  readonly message: string;
}

export type CareerWorkerResponse = CareerWorkerResultMessage | CareerWorkerErrorMessage;
