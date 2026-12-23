/**
 * WP20.2 — Physical apron edge kit (`src/courier/v20ApronEdgeKit.ts`).
 *
 * 3-tier height + zOffset Z-fighting prevention (Carbon §3.4):
 *  - Terrain base Y = 0.000 m; aprons/piers physically raised with a beveled 0.15 m concrete
 *    perimeter curb ring (`pbrV2_concreteWall`, 35 mm chamfers) and a 2.5 m gravel transition
 *    skirt (`pbrV2_gravelShoulder`) whose outer edge is sampled onto the live terrain and sunk
 *    -0.050 m so no razor-sharp polygon edge ever slices a hillside.
 *  - Painted parking/bay lines at +0.008 m on a shared decal material (`zOffset = -2`,
 *    `zOffsetUnits = -2`), contact-AO quads at +0.014 m (`zOffset = -4`, see pbrLightingV2).
 */

import {
  Color3,
  Mesh,
  Scene,
  StandardMaterial,
  TransformNode,
  VertexData,
} from "@babylonjs/core";
import { applyWorldBoxUv, PbrMaterialLibraryV2 } from "../rendering/pbrMaterialLibraryV2";
import { registerShadowCasterV2 } from "../rendering/pbrLightingV2";

export interface ZoneFrame {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

/** Local zone (lx, lz) -> world (x, z) for Babylon `rotation.y = yaw`. */
export function zoneToWorld(f: ZoneFrame, lx: number, lz: number): { x: number; z: number } {
  const c = Math.cos(f.yaw);
  const s = Math.sin(f.yaw);
  return { x: f.x + lx * c + lz * s, z: f.z - lx * s + lz * c };
}

function pushQuad(
  pos: number[],
  idx: number[],
  a: readonly number[],
  b: readonly number[],
  c: readonly number[],
  d: readonly number[],
): void {
  const base = pos.length / 3;
  pos.push(...a, ...b, ...c, ...d);
  // Babylon default (left-handed, clockwise front faces): emit a,c,b / a,d,c
  idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
}

function finalizeMesh(name: string, scene: Scene, pos: number[], idx: number[]): Mesh {
  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = pos;
  vd.indices = idx;
  const normals: number[] = [];
  VertexData.ComputeNormals(pos, idx, normals);
  vd.normals = normals;
  vd.applyToMesh(mesh, false);
  return mesh;
}

/**
 * Beveled 0.15 m concrete curb ring around a local rectangle [x0,x1]×[z0,z1] at apron top `topY`.
 * Profile (outward): inner face, 35 mm chamfer, 0.30 m top, 35 mm chamfer, outer face.
 */
export function buildCurbRing(
  scene: Scene,
  name: string,
  parent: TransformNode,
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  topY: number,
  opts?: { height?: number; width?: number; sides?: { n?: boolean; s?: boolean; e?: boolean; w?: boolean } },
): Mesh {
  const h = opts?.height ?? 0.15;
  const w = opts?.width ?? 0.3;
  const ch = 0.035;
  const sides = opts?.sides ?? {};
  // Profile in (out, y) relative to rectangle edge; out>0 goes outward.
  const prof: [number, number][] = [
    [0, topY - 0.02],
    [0, topY + h - ch],
    [ch, topY + h],
    [w - ch, topY + h],
    [w, topY + h - ch],
    [w, topY - 0.06],
  ];
  const pos: number[] = [];
  const idx: number[] = [];
  // Each side: edge line from p0 to p1 with outward normal n; miter at corners by extending.
  const edges: { p0: [number, number]; p1: [number, number]; n: [number, number]; on: boolean }[] = [
    { p0: [x0, z0], p1: [x1, z0], n: [0, -1], on: sides.s !== false },
    { p0: [x1, z0], p1: [x1, z1], n: [1, 0], on: sides.e !== false },
    { p0: [x1, z1], p1: [x0, z1], n: [0, 1], on: sides.n !== false },
    { p0: [x0, z1], p1: [x0, z0], n: [-1, 0], on: sides.w !== false },
  ];
  for (const e of edges) {
    if (!e.on) continue;
    const dx = e.p1[0] - e.p0[0];
    const dz = e.p1[1] - e.p0[1];
    const L = Math.hypot(dx, dz);
    const tx = dx / L;
    const tz = dz / L;
    for (let k = 0; k < prof.length - 1; k++) {
      const [oa, ya] = prof[k]!;
      const [ob, yb] = prof[k + 1]!;
      // miter: extend along tangent by `out` so corners close (45° joints)
      const A0 = [e.p0[0] + e.n[0] * oa - tx * oa, ya, e.p0[1] + e.n[1] * oa - tz * oa];
      const A1 = [e.p1[0] + e.n[0] * oa + tx * oa, ya, e.p1[1] + e.n[1] * oa + tz * oa];
      const B0 = [e.p0[0] + e.n[0] * ob - tx * ob, yb, e.p0[1] + e.n[1] * ob - tz * ob];
      const B1 = [e.p1[0] + e.n[0] * ob + tx * ob, yb, e.p1[1] + e.n[1] * ob + tz * ob];
      // Desired outward normal of profile segment (solid lies to the right of travel):
      // n = out * (-dY) + up * dOut. pushQuad(a,b,c,d) faces (b-a)×(c-a).
      const dOut = ob - oa;
      const dY = yb - ya;
      const want = [e.n[0] * -dY, dOut, e.n[1] * -dY];
      const ex = [A1[0]! - A0[0]!, A1[1]! - A0[1]!, A1[2]! - A0[2]!];
      const ey = [B1[0]! - A0[0]!, B1[1]! - A0[1]!, B1[2]! - A0[2]!];
      const nx = ex[1]! * ey[2]! - ex[2]! * ey[1]!;
      const ny = ex[2]! * ey[0]! - ex[0]! * ey[2]!;
      const nz = ex[0]! * ey[1]! - ex[1]! * ey[0]!;
      if (nx * want[0]! + ny * want[1]! + nz * want[2]! >= 0) pushQuad(pos, idx, A0, A1, B1, B0);
      else pushQuad(pos, idx, A0, B0, B1, A1);
    }
  }
  const mesh = finalizeMesh(name, scene, pos, idx);
  applyWorldBoxUv(mesh, 3.0);
  mesh.material = PbrMaterialLibraryV2.forScene(scene).get("pbrV2_concreteWall");
  mesh.parent = parent;
  mesh.receiveShadows = true;
  mesh.isPickable = false;
  registerShadowCasterV2(scene, mesh);
  return mesh;
}

/**
 * 2.5 m gravel/grass transition skirt ring outside the curb: inner edge at apron top, outer edge
 * sampled on live terrain (−0.050 m) via `sampleGroundLocalY(lx, lz)`.
 */
export function buildTerrainSkirtRing(
  scene: Scene,
  name: string,
  parent: TransformNode,
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  innerY: number,
  sampleGroundLocalY: (lx: number, lz: number) => number,
  opts?: { width?: number; step?: number; minY?: number; maxY?: number },
): Mesh {
  const W = opts?.width ?? 2.5;
  const step = opts?.step ?? 2.0;
  const minY = opts?.minY ?? innerY - 6;
  const maxY = opts?.maxY ?? innerY + 3;
  const pos: number[] = [];
  const idx: number[] = [];
  const outer = (lx: number, lz: number) => Math.max(minY, Math.min(maxY, sampleGroundLocalY(lx, lz) - 0.05));
  const sideDefs: { p0: [number, number]; p1: [number, number]; n: [number, number] }[] = [
    { p0: [x0, z0], p1: [x1, z0], n: [0, -1] },
    { p0: [x1, z0], p1: [x1, z1], n: [1, 0] },
    { p0: [x1, z1], p1: [x0, z1], n: [0, 1] },
    { p0: [x0, z1], p1: [x0, z0], n: [-1, 0] },
  ];
  for (const sd of sideDefs) {
    const dx = sd.p1[0] - sd.p0[0];
    const dz = sd.p1[1] - sd.p0[1];
    const L = Math.hypot(dx, dz);
    const tx = dx / L;
    const tz = dz / L;
    const n = Math.max(1, Math.ceil(L / step));
    for (let i = 0; i < n; i++) {
      const t0 = (i / n) * L;
      const t1 = ((i + 1) / n) * L;
      // Outer points mitered at the corners
      const e0 = i === 0 ? -W : 0;
      const e1 = i === n - 1 ? W : 0;
      const ia = [sd.p0[0] + tx * t0, innerY, sd.p0[1] + tz * t0];
      const ib = [sd.p0[0] + tx * t1, innerY, sd.p0[1] + tz * t1];
      const oax = sd.p0[0] + tx * (t0 + e0) + sd.n[0] * W;
      const oaz = sd.p0[1] + tz * (t0 + e0) + sd.n[1] * W;
      const obx = sd.p0[0] + tx * (t1 + e1) + sd.n[0] * W;
      const obz = sd.p0[1] + tz * (t1 + e1) + sd.n[1] * W;
      const oa = [oax, outer(oax, oaz), oaz];
      const ob = [obx, outer(obx, obz), obz];
      // Upward-facing (CW seen from above in Babylon LH): inner -> outer winding check
      const ux = ib[0]! - ia[0]!, uz = ib[2]! - ia[2]!;
      const vx = oa[0]! - ia[0]!, vz = oa[2]! - ia[2]!;
      const cy = uz * vx - ux * vz; // y-component of (u × v)
      if (cy > 0) pushQuad(pos, idx, ia, ib, ob, oa);
      else pushQuad(pos, idx, ia, oa, ob, ib);
    }
  }
  const mesh = finalizeMesh(name, scene, pos, idx);
  // Planar world UVs (3 m tile) so the slope never stretches the gravel texture.
  const p = mesh.getVerticesData("position")!;
  const uv = new Float32Array((p.length / 3) * 2);
  for (let i = 0; i < p.length / 3; i++) {
    uv[i * 2] = p[i * 3]! / 3.0;
    uv[i * 2 + 1] = p[i * 3 + 2]! / 3.0;
  }
  mesh.setVerticesData("uv", uv);
  mesh.material = PbrMaterialLibraryV2.forScene(scene).get("pbrV2_gravelShoulder");
  mesh.parent = parent;
  mesh.receiveShadows = true;
  mesh.isPickable = false;
  return mesh;
}

let paintedLineMat: StandardMaterial | null = null;
/** Shared painted bay-line decal material (vertex colour, `zOffset = -2`, `zOffsetUnits = -2`). */
export function getPaintedLineMaterial(scene: Scene): StandardMaterial {
  if (paintedLineMat && paintedLineMat.getScene() === scene && !paintedLineMat.isFrozen && scene.materials.includes(paintedLineMat)) {
    return paintedLineMat;
  }
  const m = new StandardMaterial("m10_paintedLineDecalMat", scene);
  m.diffuseColor = Color3.White();
  m.specularColor = new Color3(0.08, 0.08, 0.08);
  m.emissiveColor = new Color3(0.06, 0.06, 0.06);
  m.zOffset = -2;
  m.zOffsetUnits = -2;
  m.maxSimultaneousLights = 4;
  paintedLineMat = m;
  return m;
}
