/**
 * Phase 16 WP16.1 3-tier DTM terrain mesh builder (near / mid / far).
 *
 * Uses the verified Gemini `buildTerrainTile` typed-array output (positions,
 * normals, UVs, indices, landMask) over the graded real-DTM corridor raster:
 *   - near: 3 prebuilt 401×401 stride-1 (20 m) 8 km windows sliding in Z
 *   - mid : 12 sectors 86×113 stride-2 (40 m) covering the corridor
 *   - far : 1 shell 86×85 stride-8 (160 m) covering the corridor
 * All tiers share the single existing `taiwanTerrainSplatMat` material and
 * carry vertex splat colours; no new materials/textures.
 */
import {
  Scene,
  Mesh,
  VertexData,
  VertexBuffer,
  Material,
} from "@babylonjs/core";
import { buildTerrainTile } from "../terrain/terrainBuffers";
import { type DtmRaster } from "../geo/dtmSampler";
import { type TerrainField, CORRIDOR_GRID, type CorridorGridInfo } from "./terrainField";

export type TerrainTierKind = "near" | "mid" | "far";

export interface DtmTerrainTierMesh {
  readonly kind: TerrainTierKind;
  readonly key: string;
  readonly mesh: Mesh;
  readonly originCol: number;
  readonly originRow: number;
  readonly cols: number;
  readonly rows: number;
  readonly stride: number;
  readonly vertexCount: number;
  readonly triangleCount: number;
  readonly droppedSeaTriangles: number;
  readonly centerZ: number;
  readonly buildMs: number;
  readonly landVertexCount: number;
}

export interface NearTierSpec {
  readonly key: string;
  readonly centerZ: number;
  readonly originCol: number;
  readonly originRow: number;
  readonly cols: number;
  readonly rows: number;
  readonly stride: number;
}

export const NEAR_TIER_SPECS: readonly NearTierSpec[] = Object.freeze([
  { key: "near_n2000", centerZ: 2000, originCol: 120, originRow: 36, cols: 401, rows: 401, stride: 1 },
  { key: "near_0", centerZ: 0, originCol: 120, originRow: 136, cols: 401, rows: 401, stride: 1 },
  { key: "near_s2000", centerZ: -2000, originCol: 120, originRow: 236, cols: 401, rows: 401, stride: 1 },
]);

function makeMidSpecs(): { key: string; originCol: number; originRow: number; cols: number; rows: number; stride: number; centerZ: number }[] {
  const out: { key: string; originCol: number; originRow: number; cols: number; rows: number; stride: number; centerZ: number }[] = [];
  let g = 0;
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 3; j++) {
      out.push({
        key: `ringTerrain_merged_${i}_${j}_${g}`,
        originCol: i * 170,
        originRow: j * 224,
        cols: 86,
        rows: 113,
        stride: 2,
        centerZ: CORRIDOR_GRID.zMax - (j * 224 + 112) * CORRIDOR_GRID.cellM,
      });
      g++;
    }
  }
  return out;
}

export const MID_TIER_SPECS = Object.freeze(makeMidSpecs());

export const FAR_TIER_SPEC = Object.freeze({
  key: "distantTerrain_0_0",
  originCol: 0,
  originRow: 0,
  cols: 86,
  rows: 85,
  stride: 8,
  centerZ: 0,
});

interface TileBuildResult {
  mesh: Mesh;
  vertexCount: number;
  triangleCount: number;
  droppedSeaTriangles: number;
  landVertexCount: number;
  buildMs: number;
}

/**
 * Build one Babylon mesh from Gemini buildTerrainTile buffers + skirts + vertex
 * splat colours. Winding is kept exactly as the validated package emits
 * ((a,b,d),(b,e,d) with +Y cross); the shared terrain material is double-sided
 * (`backFaceCulling=false`), so no winding reversal is required.
 */
function buildTierMesh(
  scene: Scene,
  field: TerrainField,
  material: Material,
  opts: {
    kind: TerrainTierKind;
    key: string;
    raster: DtmRaster;
    grid: CorridorGridInfo;
    originCol: number;
    originRow: number;
    cols: number;
    rows: number;
    stride: number;
    skirtDrop: number;
    receiveShadows: boolean;
    cutTunnelPortals: boolean;
  },
): TileBuildResult {
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  const tile = buildTerrainTile(opts.raster, {
    originCol: opts.originCol,
    originRow: opts.originRow,
    cols: opts.cols,
    rows: opts.rows,
    stride: opts.stride,
    coordinateSpace: "tile",
    dropAllSeaTriangles: false,
  });

  const { cols, rows } = opts;
  const originGameX = CORRIDOR_GRID.xMin + opts.originCol * CORRIDOR_GRID.cellM;
  const originGameZ = CORRIDOR_GRID.zMax - opts.originRow * CORRIDOR_GRID.cellM;
  const positions = tile.positions;
  const normals = tile.normals;
  const uvs = tile.uvs;
  const baseIndices = tile.indices;

  // Cut tunnel portal apertures out of near/mid terrain triangles (centroid test).
  let indices: number[];
  if (opts.cutTunnelPortals) {
    indices = [];
    for (let i = 0; i < baseIndices.length; i += 3) {
      const a = baseIndices[i], b = baseIndices[i + 1], c = baseIndices[i + 2];
      const cx = originGameX + (positions[a * 3] + positions[b * 3] + positions[c * 3]) / 3;
      const cz = originGameZ + (positions[a * 3 + 2] + positions[b * 3 + 2] + positions[c * 3 + 2]) / 3;
      let cut = false;
      for (const p of field.map.tunnelPortals) {
        const dx = cx - p.x, dz = cz - p.z;
        const along = dx * p.dirX + dz * p.dirZ;
        const perp = Math.abs(-dx * p.dirZ + dz * p.dirX);
        if (along >= -18 && along <= 28 && perp <= p.halfWidth + 14) { cut = true; break; }
      }
      if (!cut) indices.push(a, b, c);
    }
  } else {
    indices = Array.from(baseIndices);
  }

  // Vertex splat colours (matches legacy terrainSystem 4-channel layout).
  const colorArr = new Float32Array(tile.vertexCount * 4);
  const gridCols = opts.grid.cols;
  const rasterData = opts.raster.data;
  const skirtData = field.getCorridorRoadSkirtArray();
  let landCount = 0;
  for (let r = 0; r < rows; r++) {
    const gridRow = opts.originRow + r * opts.stride;
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const gridCol = opts.originCol + c * opts.stride;
      const lx = positions[i * 3];
      const ly = positions[i * 3 + 1];
      const lz = positions[i * 3 + 2];
      const wx = originGameX + lx;
      const wz = originGameZ + lz;
      const ny = Math.max(-1, Math.min(1, normals[i * 3 + 1]));
      const slopeDeg = (Math.acos(ny) * 180) / Math.PI;
      const roadSkirt = skirtData[gridRow * gridCols + gridCol] / 255;
      const w = field.getSplatWeights(wx, ly, wz, slopeDeg, roadSkirt);
      colorArr[i * 4] = w.grass;
      colorArr[i * 4 + 1] = w.rock;
      colorArr[i * 4 + 2] = w.paddy;
      colorArr[i * 4 + 3] = w.road;
      if (rasterData[gridRow * gridCols + gridCol] * 0.1 - 100 > 0.2) landCount++;
    }
  }

  // Border skirt to hide LOD T-junction seams (same winding style as legacy terrain).
  const posList: number[] = Array.from(positions);
  const normList: number[] = Array.from(normals);
  const uvList: number[] = Array.from(uvs);
  const colList: number[] = Array.from(colorArr);
  const addSkirt = (edgeIndices: number[]) => {
    const drop = opts.skirtDrop;
    if (drop <= 0) return;
    const base = posList.length / 3;
    for (let k = 0; k < edgeIndices.length; k++) {
      const vi = edgeIndices[k];
      posList.push(positions[vi * 3], positions[vi * 3 + 1] - drop, positions[vi * 3 + 2]);
      normList.push(normals[vi * 3], normals[vi * 3 + 1], normals[vi * 3 + 2]);
      uvList.push(uvs[vi * 2], uvs[vi * 2 + 1]);
      colList.push(colorArr[vi * 4], colorArr[vi * 4 + 1], colorArr[vi * 4 + 2], colorArr[vi * 4 + 3]);
    }
    for (let k = 0; k < edgeIndices.length - 1; k++) {
      const t0i = edgeIndices[k], t1i = edgeIndices[k + 1];
      const b0 = base + k, b1 = base + k + 1;
      indices.push(t0i, b0, b1, t0i, b1, t1i);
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

  const mesh = new Mesh(opts.key, scene);
  const vd = new VertexData();
  vd.positions = posList;
  vd.normals = normList;
  vd.uvs = uvList;
  vd.colors = colList;
  vd.indices = indices;
  vd.applyToMesh(mesh, false);
  mesh.material = material;
  mesh.useVertexColors = true;
  mesh.hasVertexAlpha = false;
  mesh.isPickable = false;
  mesh.receiveShadows = opts.receiveShadows;
  mesh.alwaysSelectAsActiveMesh = opts.kind !== "near";
  mesh.position.set(originGameX, 0, originGameZ);
  mesh.computeWorldMatrix(true);
  mesh.freezeWorldMatrix();
  mesh.removeVerticesData(VertexBuffer.TangentKind);
  mesh.metadata = {
    phase16TerrainTier: opts.kind,
    dtmSource: "MOI 20m DTM (sampleDtm land-safe)",
    stride: opts.stride,
    spacingM: opts.stride * CORRIDOR_GRID.cellM,
    originCol: opts.originCol,
    originRow: opts.originRow,
    cols,
    rows,
    droppedSeaTriangles: tile.metadata.droppedTriangles,
    winding: "package (a,b,d)/(b,e,d) cross +Y; double-sided material",
    skirtDropM: opts.skirtDrop,
  };
  const t1 = typeof performance !== "undefined" ? performance.now() : Date.now();
  return {
    mesh,
    vertexCount: tile.vertexCount,
    triangleCount: tile.triangleCount,
    droppedSeaTriangles: tile.metadata.droppedTriangles,
    landVertexCount: landCount,
    buildMs: +(t1 - t0).toFixed(1),
  };
}

export interface DtmTerrainTierSet {
  readonly near: DtmTerrainTierMesh[];
  readonly mid: DtmTerrainTierMesh[];
  readonly far: DtmTerrainTierMesh;
  getActiveNear(centerZ: number): DtmTerrainTierMesh;
  dispose(): void;
}

export function buildDtmTerrainTierSet(
  scene: Scene,
  field: TerrainField,
  material: Material,
): DtmTerrainTierSet {
  const { raster, info } = field.getCorridorRaster();
  const near: DtmTerrainTierMesh[] = [];
  for (const spec of NEAR_TIER_SPECS) {
    const r = buildTierMesh(scene, field, material, {
      kind: "near",
      key: spec.key,
      raster,
      grid: info,
      originCol: spec.originCol,
      originRow: spec.originRow,
      cols: spec.cols,
      rows: spec.rows,
      stride: spec.stride,
      skirtDrop: 12,
      receiveShadows: true,
      cutTunnelPortals: true,
    });
    near.push({
      kind: "near", key: spec.key, mesh: r.mesh,
      originCol: spec.originCol, originRow: spec.originRow,
      cols: spec.cols, rows: spec.rows, stride: spec.stride,
      vertexCount: r.vertexCount, triangleCount: r.triangleCount,
      droppedSeaTriangles: r.droppedSeaTriangles, centerZ: spec.centerZ,
      buildMs: r.buildMs, landVertexCount: r.landVertexCount,
    });
  }
  const mid: DtmTerrainTierMesh[] = [];
  for (const spec of MID_TIER_SPECS) {
    const r = buildTierMesh(scene, field, material, {
      kind: "mid",
      key: spec.key,
      raster,
      grid: info,
      originCol: spec.originCol,
      originRow: spec.originRow,
      cols: spec.cols,
      rows: spec.rows,
      stride: spec.stride,
      skirtDrop: 18,
      receiveShadows: false,
      cutTunnelPortals: true,
    });
    mid.push({
      kind: "mid", key: spec.key, mesh: r.mesh,
      originCol: spec.originCol, originRow: spec.originRow,
      cols: spec.cols, rows: spec.rows, stride: spec.stride,
      vertexCount: r.vertexCount, triangleCount: r.triangleCount,
      droppedSeaTriangles: r.droppedSeaTriangles, centerZ: spec.centerZ,
      buildMs: r.buildMs, landVertexCount: r.landVertexCount,
    });
  }
  const farSpec = FAR_TIER_SPEC;
  const fr = buildTierMesh(scene, field, material, {
    kind: "far",
    key: farSpec.key,
    raster,
    grid: info,
    originCol: farSpec.originCol,
    originRow: farSpec.originRow,
    cols: farSpec.cols,
    rows: farSpec.rows,
    stride: farSpec.stride,
    skirtDrop: 90,
    receiveShadows: false,
    cutTunnelPortals: false,
  });
  const far: DtmTerrainTierMesh = {
    kind: "far", key: farSpec.key, mesh: fr.mesh,
    originCol: farSpec.originCol, originRow: farSpec.originRow,
    cols: farSpec.cols, rows: farSpec.rows, stride: farSpec.stride,
    vertexCount: fr.vertexCount, triangleCount: fr.triangleCount,
    droppedSeaTriangles: fr.droppedSeaTriangles, centerZ: farSpec.centerZ,
    buildMs: fr.buildMs, landVertexCount: fr.landVertexCount,
  };
  return {
    near,
    mid,
    far,
    getActiveNear(centerZ: number): DtmTerrainTierMesh {
      let best = near[0];
      let bestD = Math.abs(centerZ - best.centerZ);
      for (let i = 1; i < near.length; i++) {
        const d = Math.abs(centerZ - near[i].centerZ);
        if (d < bestD) { bestD = d; best = near[i]; }
      }
      return best;
    },
    dispose(): void {
      for (const t of [...near, ...mid, far]) if (!t.mesh.isDisposed()) t.mesh.dispose(false, false);
    },
  };
}
