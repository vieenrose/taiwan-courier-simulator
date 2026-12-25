/**
 * Phase 16 WP16.1b 3-tier DTM terrain mesh builder (near / mid / far).
 *
 * Every tier vertex comes from a footprint-prefiltered pyramid sample
 * (`tierCellMeters * max(|JacobianX|, |JacobianZ|)`) projected through the
 * Gemini anamorphic relief curve, graded/benched and slope-relaxed by
 * TerrainField:
 *   - near: 3 prebuilt 401×401 (20 m) 8 km windows sliding in Z (corridor grid)
 *   - mid : 12 sectors 86×113 (40 m) covering the 13.6×13.44 km corridor
 *   - far : 1 shell 148×135 (~299 m) covering X[-22000,22000] Z[-14000,26000]
 * All tiers share the single existing `taiwanTerrainSplatMat` material and
 * carry vertex splat colours; no new materials/textures/draw calls.
 */
import {
  Scene,
  Mesh,
  VertexData,
  VertexBuffer,
  Material,
} from "@babylonjs/core";
import { type TerrainField, CORRIDOR_GRID, type TierHeightGrid } from "./terrainField";
import { getPortalCullOBBs, triangleIntersectsOBB, type PortalApertureOBB } from "./portalAperture";

export type TerrainTierKind = "near" | "mid" | "far";

/**
 * WP16.2 Carbon condition 4: an ocean/coastal terrain chunk may be culled ONLY
 * when the maximum vertex Y across ALL vertices — including its 1-ring shared
 * seam border — is <= -1.0 m. Never cull by centre/mean elevation.
 */
export function shouldCullOceanChunkByMaxVertex(
  vertexYs: readonly number[],
  seamBorderYs: readonly number[] = [],
): boolean {
  let maxY = -Infinity;
  for (let i = 0; i < vertexYs.length; i++) if (vertexYs[i] > maxY) maxY = vertexYs[i];
  for (let i = 0; i < seamBorderYs.length; i++) if (seamBorderYs[i] > maxY) maxY = seamBorderYs[i];
  return Number.isFinite(maxY) && maxY <= -1.0;
}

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
  readonly spacingM: number;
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
  cols: 148,
  rows: 135,
  stride: 1,
  xMin: -22000,
  xMax: 22000,
  zMin: -14000,
  zMax: 26000,
  cellMX: (22000 - -22000) / (148 - 1),
  cellMZ: (26000 - -14000) / (135 - 1),
  centerZ: 6000,
});

interface TileBuildResult {
  mesh: Mesh;
  vertexCount: number;
  triangleCount: number;
  droppedSeaTriangles: number;
  landVertexCount: number;
  buildMs: number;
  spacingM: number;
}

/**
 * Build one Babylon mesh from a TerrainField tier height grid. Winding is kept
 * exactly as the validated package emits ((a,b,d),(b,e,d) with +Y cross); the
 * shared terrain material is double-sided (`backFaceCulling=false`).
 */
function buildTierMeshFromGrid(
  scene: Scene,
  field: TerrainField,
  material: Material,
  grid: TierHeightGrid,
  opts: {
    kind: TerrainTierKind;
    key: string;
    originCol: number;
    originRow: number;
    cols: number;
    rows: number;
    skirtDrop: number;
    receiveShadows: boolean;
    cutTunnelPortals: boolean;
  },
): TileBuildResult {
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  const { cols, rows } = opts;
  const gCols = grid.cols, gRows = grid.rows;
  const cellMX = grid.cellMX, cellMZ = grid.cellMZ;
  const originGameX = grid.xMin + opts.originCol * cellMX;
  const originGameZ = grid.zMax - opts.originRow * cellMZ;
  const baseVerts = cols * rows;
  const skirtVerts = opts.skirtDrop > 0 ? 2 * cols + 2 * rows : 0;
  const totalVerts = baseVerts + skirtVerts;
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colorArr = new Float32Array(totalVerts * 4);

  const portalObbs: PortalApertureOBB[] = opts.cutTunnelPortals
    ? getPortalCullOBBs(field.map.tunnelPortals)
    : [];
  const corridorSkirt = field.getCorridorRoadSkirtArray();
  const { info: corridorInfo } = field.getCorridorRaster();
  const skirtAt = (wx: number, wz: number): number => {
    const fx = (wx - corridorInfo.xMin) / corridorInfo.cellM;
    const fr = (corridorInfo.zMax - wz) / corridorInfo.cellM;
    const c = Math.max(0, Math.min(corridorInfo.cols - 1, Math.round(fx)));
    const r = Math.max(0, Math.min(corridorInfo.rows - 1, Math.round(fr)));
    return corridorSkirt[r * corridorInfo.cols + c] / 255;
  };

  let landCount = 0;
  for (let r = 0; r < rows; r++) {
    const gr = opts.originRow + r;
    const lz = -r * cellMZ;
    for (let c = 0; c < cols; c++) {
      const gc = opts.originCol + c;
      const i = r * cols + c;
      const lx = c * cellMX;
      const h = grid.heights[gr * gCols + gc];
      const wx = originGameX + lx;
      const wz = originGameZ + lz;
      positions[i * 3] = lx;
      positions[i * 3 + 1] = h;
      positions[i * 3 + 2] = lz;
      uvs[i * 2] = cols > 1 ? c / (cols - 1) : 0;
      uvs[i * 2 + 1] = rows > 1 ? r / (rows - 1) : 0;

      const hL = gc > 0 ? grid.heights[gr * gCols + gc - 1] : h;
      const hR = gc + 1 < gCols ? grid.heights[gr * gCols + gc + 1] : h;
      const hU = gr > 0 ? grid.heights[(gr - 1) * gCols + gc] : h;
      const hD = gr + 1 < gRows ? grid.heights[(gr + 1) * gCols + gc] : h;
      const gx = (hR - hL) / (2 * cellMX);
      const gz = (hU - hD) / (2 * cellMZ);
      const invLen = 1 / (Math.hypot(gx, 1, gz) || 1);
      const nx = -gx * invLen;
      const ny = invLen;
      const nz = -gz * invLen;
      normals[i * 3] = nx;
      normals[i * 3 + 1] = ny;
      normals[i * 3 + 2] = nz;

      const slopeDeg = (Math.acos(Math.max(0, Math.min(1, ny))) * 180) / Math.PI;
      const skirtRaw = skirtAt(wx, wz);
      const slopeFade = 1 - Math.max(0, Math.min(1, (slopeDeg - 14) / 14));
      const w = field.getSplatWeights(wx, h, wz, slopeDeg, skirtRaw * slopeFade);
      colorArr[i * 4] = w.grass;
      colorArr[i * 4 + 1] = w.rock;
      colorArr[i * 4 + 2] = w.paddy;
      colorArr[i * 4 + 3] = w.road;
      if (h > 0.2) landCount++;
    }
  }

  // Cut tunnel portal apertures out of near/mid terrain triangles using pre-allocated Uint32Array.
  const maxGridTris = (rows - 1) * (cols - 1) * 2;
  const maxSkirtTris = opts.skirtDrop > 0 ? (2 * (cols - 1) + 2 * (rows - 1)) * 2 : 0;
  const idxBuf = new Uint32Array((maxGridTris + maxSkirtTris) * 3);
  let idxCursor = 0;
  const droppedSea = 0;
  let triangleCount = 0;
  const hasPortals = opts.cutTunnelPortals && portalObbs.length > 0;
  for (let r = 0; r < rows - 1; r++) {
    const rowOff = r * cols;
    for (let c = 0; c < cols - 1; c++) {
      const a = rowOff + c;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;
      const triPairs: readonly [number, number, number][] = [[a, b, d], [b, e, d]];
      for (let t = 0; t < 2; t++) {
        const tri = triPairs[t]!;
        if (opts.kind === "far") {
          const ax = positions[tri[0] * 3]!, az = positions[tri[0] * 3 + 2]!;
          const bx = positions[tri[1] * 3]!, bz = positions[tri[1] * 3 + 2]!;
          const cx = positions[tri[2] * 3]!, cz = positions[tri[2] * 3 + 2]!;
          const wx = originGameX + (ax + bx + cx) / 3;
          const wz = originGameZ + (az + bz + cz) / 3;
          if (wx >= CORRIDOR_GRID.xMin && wx <= CORRIDOR_GRID.xMax && wz >= CORRIDOR_GRID.zMin && wz <= CORRIDOR_GRID.zMax) {
            continue;
          }
        }
        triangleCount++;
        if (hasPortals) {
          let cut = false;
          for (let pi = 0; pi < portalObbs.length; pi++) {
            const obb = portalObbs[pi]!;
            if (triangleIntersectsOBB(
              originGameX + positions[tri[0] * 3]!, positions[tri[0] * 3 + 1]!, originGameZ + positions[tri[0] * 3 + 2]!,
              originGameX + positions[tri[1] * 3]!, positions[tri[1] * 3 + 1]!, originGameZ + positions[tri[1] * 3 + 2]!,
              originGameX + positions[tri[2] * 3]!, positions[tri[2] * 3 + 1]!, originGameZ + positions[tri[2] * 3 + 2]!,
              obb,
            )) { cut = true; break; }
          }
          if (cut) continue;
        }
        idxBuf[idxCursor++] = tri[0];
        idxBuf[idxCursor++] = tri[1];
        idxBuf[idxCursor++] = tri[2];
      }
    }
  }

  // Border skirt to hide LOD T-junction seams (written directly into pre-allocated typed arrays).
  let vCursor = baseVerts;
  const addSkirt = (edgeIndices: number[]) => {
    const drop = opts.skirtDrop;
    if (drop <= 0) return;
    const base = vCursor;
    for (let k = 0; k < edgeIndices.length; k++) {
      const vi = edgeIndices[k]!;
      const dst = vCursor++;
      positions[dst * 3] = positions[vi * 3]!;
      positions[dst * 3 + 1] = positions[vi * 3 + 1]! - drop;
      positions[dst * 3 + 2] = positions[vi * 3 + 2]!;
      normals[dst * 3] = normals[vi * 3]!;
      normals[dst * 3 + 1] = normals[vi * 3 + 1]!;
      normals[dst * 3 + 2] = normals[vi * 3 + 2]!;
      uvs[dst * 2] = uvs[vi * 2]!;
      uvs[dst * 2 + 1] = uvs[vi * 2 + 1]!;
      colorArr[dst * 4] = colorArr[vi * 4]!;
      colorArr[dst * 4 + 1] = colorArr[vi * 4 + 1]!;
      colorArr[dst * 4 + 2] = colorArr[vi * 4 + 2]!;
      colorArr[dst * 4 + 3] = colorArr[vi * 4 + 3]!;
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
  if (opts.skirtDrop > 0) {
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

  const mesh = new Mesh(opts.key, scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.uvs = uvs;
  vd.colors = colorArr;
  vd.indices = idxCursor === idxBuf.length ? idxBuf : idxBuf.subarray(0, idxCursor);
  vd.applyToMesh(mesh, false);
  mesh.material = material;
  mesh.useVertexColors = true;
  mesh.hasVertexAlpha = false;
  mesh.isPickable = true;
  mesh.receiveShadows = opts.receiveShadows;
  mesh.alwaysSelectAsActiveMesh = opts.kind !== "near";
  mesh.position.set(originGameX, 0, originGameZ);
  mesh.computeWorldMatrix(true);
  mesh.freezeWorldMatrix();
  mesh.removeVerticesData(VertexBuffer.TangentKind);
  mesh.metadata = {
    phase16TerrainTier: opts.kind,
    dtmSource: "MOI 20m DTM pyramid footprint + anamorphic projection",
    stride: opts.kind === "near" ? 1 : opts.kind === "mid" ? 2 : 1,
    spacingM: cellMX,
    originCol: opts.originCol,
    originRow: opts.originRow,
    cols,
    rows,
    droppedSeaTriangles: droppedSea,
    winding: "package (a,b,d)/(b,e,d) cross +Y; double-sided material",
    skirtDropM: opts.skirtDrop,
    footprintMode: grid.footprintMode,
  };
  const t1 = typeof performance !== "undefined" ? performance.now() : Date.now();
  return {
    mesh,
    vertexCount: cols * rows,
    triangleCount,
    droppedSeaTriangles: droppedSea,
    landVertexCount: landCount,
    buildMs: +(t1 - t0).toFixed(1),
    spacingM: cellMX,
  };
}

export interface DtmTerrainTierSet {
  readonly near: DtmTerrainTierMesh[];
  readonly mid: DtmTerrainTierMesh[];
  readonly far: DtmTerrainTierMesh;
  getActiveNear(centerZ: number): DtmTerrainTierMesh;
  ensureAllBuilt(): void;
  startBackgroundPump(): void;
  dispose(): void;
}

function applyPrebuiltTierMesh(
  scene: Scene,
  material: Material,
  pre: import("../workers/careerStreamTypes").PrebuiltTierMeshBuffers,
  opts: {
    kind: TerrainTierKind;
    originCol: number;
    originRow: number;
    receiveShadows: boolean;
    footprintMode: string;
  },
): TileBuildResult {
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  const mesh = new Mesh(pre.key, scene);
  const vd = new VertexData();
  vd.positions = pre.positions;
  vd.normals = pre.normals;
  vd.uvs = pre.uvs;
  vd.colors = pre.colors;
  vd.indices = pre.indices;
  vd.applyToMesh(mesh, false);
  mesh.material = material;
  mesh.useVertexColors = true;
  mesh.hasVertexAlpha = false;
  mesh.isPickable = true;
  mesh.receiveShadows = opts.receiveShadows;
  mesh.alwaysSelectAsActiveMesh = opts.kind !== "near";
  mesh.position.set(pre.originGameX, 0, pre.originGameZ);
  mesh.computeWorldMatrix(true);
  mesh.freezeWorldMatrix();
  mesh.removeVerticesData(VertexBuffer.TangentKind);
  mesh.metadata = {
    phase16TerrainTier: opts.kind,
    dtmSource: "MOI 20m DTM pyramid footprint + anamorphic projection (M13 worker)",
    stride: opts.kind === "near" ? 1 : opts.kind === "mid" ? 2 : 1,
    spacingM: pre.cellMX,
    originCol: opts.originCol,
    originRow: opts.originRow,
    cols: pre.cols,
    rows: pre.rows,
    droppedSeaTriangles: 0,
    winding: "package (a,b,d)/(b,e,d) cross +Y; double-sided material",
    skirtDropM: pre.skirtDrop,
    footprintMode: opts.footprintMode,
  };
  const t1 = typeof performance !== "undefined" ? performance.now() : Date.now();
  return {
    mesh,
    vertexCount: pre.cols * pre.rows,
    triangleCount: pre.triangleCount,
    droppedSeaTriangles: 0,
    landVertexCount: pre.landVertexCount,
    buildMs: +(t1 - t0).toFixed(1),
    spacingM: pre.cellMX,
  };
}

export function buildDtmTerrainTierSet(
  scene: Scene,
  field: TerrainField,
  material: Material,
  opts?: { readonly deferOuterTiers?: boolean },
): DtmTerrainTierSet {
  const corridorGrid = field.getCorridorTierGrid();
  const midGrid = field.getMidTierGrid();
  const farGrid = field.getFarTierGrid();
  const deferOuter = Boolean(opts?.deferOuterTiers);
  const near: DtmTerrainTierMesh[] = [];
  const mid: DtmTerrainTierMesh[] = [];

  const buildOneNear = (spec: NearTierSpec): DtmTerrainTierMesh => {
    const pre = field.getPrebuiltTierMesh(spec.key);
    const r = pre
      ? applyPrebuiltTierMesh(scene, material, pre, {
          kind: "near",
          originCol: spec.originCol,
          originRow: spec.originRow,
          receiveShadows: true,
          footprintMode: corridorGrid.footprintMode,
        })
      : buildTierMeshFromGrid(scene, field, material, corridorGrid, {
          kind: "near",
          key: spec.key,
          originCol: spec.originCol,
          originRow: spec.originRow,
          cols: spec.cols,
          rows: spec.rows,
          skirtDrop: 12,
          receiveShadows: true,
          cutTunnelPortals: true,
        });
    return {
      kind: "near", key: spec.key, mesh: r.mesh,
      originCol: spec.originCol, originRow: spec.originRow,
      cols: spec.cols, rows: spec.rows, stride: spec.stride,
      vertexCount: r.vertexCount, triangleCount: r.triangleCount,
      droppedSeaTriangles: r.droppedSeaTriangles, centerZ: spec.centerZ,
      buildMs: r.buildMs, landVertexCount: r.landVertexCount, spacingM: r.spacingM,
    };
  };

  const buildOneMid = (spec: (typeof MID_TIER_SPECS)[number]): DtmTerrainTierMesh => {
    const oCol = spec.originCol / 2;
    const oRow = spec.originRow / 2;
    const r = buildTierMeshFromGrid(scene, field, material, midGrid, {
      kind: "mid",
      key: spec.key,
      originCol: oCol,
      originRow: oRow,
      cols: spec.cols,
      rows: spec.rows,
      skirtDrop: 18,
      receiveShadows: false,
      cutTunnelPortals: true,
    });
    return {
      kind: "mid", key: spec.key, mesh: r.mesh,
      originCol: spec.originCol, originRow: spec.originRow,
      cols: spec.cols, rows: spec.rows, stride: spec.stride,
      vertexCount: r.vertexCount, triangleCount: r.triangleCount,
      droppedSeaTriangles: r.droppedSeaTriangles, centerZ: spec.centerZ,
      buildMs: r.buildMs, landVertexCount: r.landVertexCount, spacingM: r.spacingM,
    };
  };

  // Always build spawn-active near tier (`near_n2000` covering Hualien Port) + far shell immediately.
  near.push(buildOneNear(NEAR_TIER_SPECS[0]!));
  const preFar = field.getPrebuiltTierMesh(FAR_TIER_SPEC.key);
  const fr = preFar
    ? applyPrebuiltTierMesh(scene, material, preFar, {
        kind: "far",
        originCol: 0,
        originRow: 0,
        receiveShadows: false,
        footprintMode: farGrid.footprintMode,
      })
    : buildTierMeshFromGrid(scene, field, material, farGrid, {
        kind: "far",
        key: FAR_TIER_SPEC.key,
        originCol: 0,
        originRow: 0,
        cols: FAR_TIER_SPEC.cols,
        rows: FAR_TIER_SPEC.rows,
        skirtDrop: 140,
        receiveShadows: false,
        cutTunnelPortals: false,
      });
  const far: DtmTerrainTierMesh = {
    kind: "far", key: FAR_TIER_SPEC.key, mesh: fr.mesh,
    originCol: 0, originRow: 0,
    cols: FAR_TIER_SPEC.cols, rows: FAR_TIER_SPEC.rows, stride: 1,
    vertexCount: fr.vertexCount, triangleCount: fr.triangleCount,
    droppedSeaTriangles: fr.droppedSeaTriangles, centerZ: FAR_TIER_SPEC.centerZ,
    buildMs: fr.buildMs, landVertexCount: fr.landVertexCount, spacingM: fr.spacingM,
  };

  const pendingNear = NEAR_TIER_SPECS.slice(1);
  const pendingMid = [...MID_TIER_SPECS];
  let disposed = false;

  const ensureAllBuilt = (): void => {
    if (disposed) return;
    while (pendingNear.length > 0) {
      const spec = pendingNear.shift()!;
      const built = buildOneNear(spec);
      built.mesh.setEnabled(false);
      near.push(built);
    }
    while (pendingMid.length > 0) {
      const spec = pendingMid.shift()!;
      mid.push(buildOneMid(spec));
    }
  };

  let pumpStarted = false;
  const startBackgroundPump = (): void => {
    if (pumpStarted || disposed || !deferOuter || typeof window === "undefined") return;
    pumpStarted = true;
    const pump = () => {
      if (disposed) return;
      if (pendingNear.length > 0) {
        const spec = pendingNear.shift()!;
        const built = buildOneNear(spec);
        built.mesh.setEnabled(false);
        near.push(built);
      } else if (pendingMid.length > 0) {
        for (let k = 0; k < 2 && pendingMid.length > 0; k++) {
          mid.push(buildOneMid(pendingMid.shift()!));
        }
      }
      if (pendingNear.length > 0 || pendingMid.length > 0) {
        window.setTimeout(pump, 100);
      }
    };
    window.setTimeout(pump, 150);
  };

  if (!deferOuter) {
    ensureAllBuilt();
  }

  return {
    near,
    mid,
    far,
    getActiveNear(centerZ: number): DtmTerrainTierMesh {
      if (centerZ < 0 && pendingNear.length > 0) {
        ensureAllBuilt();
      }
      let best = near[0]!;
      let bestD = Math.abs(centerZ - best.centerZ);
      for (let i = 1; i < near.length; i++) {
        const d = Math.abs(centerZ - near[i]!.centerZ);
        if (d < bestD) { bestD = d; best = near[i]!; }
      }
      return best;
    },
    ensureAllBuilt,
    startBackgroundPump,
    dispose(): void {
      disposed = true;
      for (const t of [...near, ...mid, far]) if (!t.mesh.isDisposed()) t.mesh.dispose(false, false);
    },
  };
}
