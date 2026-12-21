/**
 * Phase 16 WP16.2 follow-up: authentic 玉長隧道 cut-and-cover portal hood,
 * flared concrete wingwalls, rounded grass/forest overburden berm, 60 m dark
 * interior barrel (named tunnelBarrel_*), and canopy backdrop.
 */
import { Scene, Mesh, VertexData, Material, StandardMaterial, Color3 } from "@babylonjs/core";
import { getWorldSolidVertexMat } from "../engine/meshOptimizer";
import { MaterialRegistry } from "../engine/materialRegistry";

export interface CutAndCoverPortalFrame {
  label: string;
  x: number; y: number; z: number;
  outYaw: number;
  outFwdX: number; outFwdZ: number;
  rx: number; rz: number;
  innerHW: number;
  springY: number;
}

interface Acc {
  pos: number[]; norm: number[]; uv: number[]; col: number[]; idx: number[];
}

const mkAcc = (): Acc => ({ pos: [], norm: [], uv: [], col: [], idx: [] });

function addQuad(a: Acc, p0: number[], p1: number[], p2: number[], p3: number[], rgb: [number, number, number], uvs: number[], doubleSided = false): void {
  const base = a.pos.length / 3;
  const pts = [p0, p1, p2, p3];
  const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
  const e2 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
  let nx = e1[1] * e2[2] - e1[2] * e2[1];
  let ny = e1[2] * e2[0] - e1[0] * e2[2];
  let nz = e1[0] * e2[1] - e1[1] * e2[0];
  const nl = Math.hypot(nx, ny, nz) || 1;
  nx /= nl; ny /= nl; nz /= nl;
  for (let i = 0; i < 4; i++) {
    a.pos.push(pts[i][0], pts[i][1], pts[i][2]);
    a.norm.push(nx, ny, nz);
    a.uv.push(uvs[i * 2], uvs[i * 2 + 1]);
    a.col.push(rgb[0], rgb[1], rgb[2], 1);
  }
  a.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  if (doubleSided) {
    const b2 = a.pos.length / 3;
    for (let i = 0; i < 4; i++) {
      a.pos.push(pts[i][0], pts[i][1], pts[i][2]);
      a.norm.push(-nx, -ny, -nz);
      a.uv.push(uvs[i * 2], uvs[i * 2 + 1]);
      a.col.push(rgb[0], rgb[1], rgb[2], 1);
    }
    a.idx.push(b2, b2 + 2, b2 + 1, b2, b2 + 3, b2 + 2);
  }
}

function addTri(a: Acc, p0: number[], p1: number[], p2: number[], rgb: [number, number, number]): void {
  const base = a.pos.length / 3;
  const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
  const e2 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
  let nx = e1[1] * e2[2] - e1[2] * e2[1];
  let ny = e1[2] * e2[0] - e1[0] * e2[2];
  let nz = e1[0] * e2[1] - e1[1] * e2[0];
  const nl = Math.hypot(nx, ny, nz) || 1;
  nx /= nl; ny /= nl; nz /= nl;
  for (const p of [p0, p1, p2]) {
    a.pos.push(p[0], p[1], p[2]);
    a.norm.push(nx, ny, nz);
    a.col.push(rgb[0], rgb[1], rgb[2], 1);
  }
  a.idx.push(base, base + 1, base + 2);
}

function finishMesh(scene: Scene, name: string, acc: Acc, mat: Material, hasColor: boolean, hasUv: boolean): Mesh {
  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = acc.pos;
  vd.normals = acc.norm;
  if (hasUv) vd.uvs = acc.uv;
  if (hasColor) vd.colors = acc.col;
  vd.indices = acc.idx;
  vd.applyToMesh(mesh, false);
  mesh.material = mat;
  if (hasColor) mesh.useVertexColors = true;
  mesh.receiveShadows = true;
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.computeWorldMatrix(true);
  mesh.freezeWorldMatrix();
  return mesh;
}

function mulberry(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildCutAndCoverPortal(
  scene: Scene,
  frame: CutAndCoverPortalFrame,
  concMat: StandardMaterial,
  vaultMat: StandardMaterial,
): { meshes: Mesh[]; shadowCasters: Mesh[] } {
  const meshes: Mesh[] = [];
  const shadowCasters: Mesh[] = [];
  const { x, y, z, outFwdX, outFwdZ, rx, rz } = frame;
  const VX = -outFwdX, VZ = -outFwdZ; // into tunnel (positive v)
  const UX = rx, UZ = rz; // lateral
  const W = (u: number, yy: number, v: number): number[] => [
    x + UX * u + VX * v,
    y + yy,
    z + UZ * u + VZ * v,
  ];

  // 1) Projecting weathered concrete horseshoe arch hood + flared wingwalls
  {
    const c = mkAcc();
    const halfIn = 5.4, springIn = 2.4, ryIn = 4.1;
    const halfOut = 7.25, springOut = 2.4, ryOut = 5.35;
    const frontV = -2.6, backV = 3.4;
    const segs = 20;
    const inner: [number, number][] = [];
    const outer: [number, number][] = [];
    // left vertical leg up
    inner.push([-halfIn, 0], [-halfIn, springIn]);
    outer.push([-halfOut, 0], [-halfOut, springOut]);
    for (let k = 0; k <= segs; k++) {
      const th = Math.PI - (k / segs) * Math.PI;
      inner.push([Math.cos(th) * halfIn, springIn + Math.sin(th) * ryIn]);
      outer.push([Math.cos(th) * halfOut, springOut + Math.sin(th) * ryOut]);
    }
    inner.push([halfIn, springIn], [halfIn, 0]);
    outer.push([halfOut, springOut], [halfOut, 0]);
    const concreteRgb: [number, number, number] = [0.74, 0.73, 0.68];
    // Front face ring (projecting reveal)
    for (let i = 0; i < inner.length - 1; i++) {
      const uv = [i / inner.length, 0, i / inner.length, 1, (i + 1) / inner.length, 1, (i + 1) / inner.length, 0];
      // ensure front face orientation faces toward approach (-v)
      addQuad(c, W(inner[i][0], inner[i][1], frontV), W(outer[i][0], outer[i][1], frontV), W(outer[i + 1][0], outer[i + 1][1], frontV), W(inner[i + 1][0], inner[i + 1][1], frontV), concreteRgb, uv, true);
    }
    // Inner barrel reveal/soffit from front reveal back to portal plane
    for (let i = 0; i < inner.length - 1; i++) {
      const uv = [0, i / inner.length, 1, i / inner.length, 1, (i + 1) / inner.length, 0, (i + 1) / inner.length];
      addQuad(c, W(inner[i][0], inner[i][1], frontV), W(inner[i][0], inner[i][1], backV), W(inner[i + 1][0], inner[i + 1][1], backV), W(inner[i + 1][0], inner[i + 1][1], frontV), [0.58, 0.58, 0.54], uv, true);
    }
    // Outer rim thickness tying into grass berm
    for (let i = 0; i < outer.length - 1; i++) {
      const uv = [0, i / outer.length, 1, i / outer.length, 1, (i + 1) / outer.length, 0, (i + 1) / outer.length];
      addQuad(c, W(outer[i][0], outer[i][1], frontV), W(outer[i][0], outer[i][1], backV), W(outer[i + 1][0], outer[i + 1][1], backV), W(outer[i + 1][0], outer[i + 1][1], frontV), [0.64, 0.64, 0.60], uv, true);
    }
    // Flared wingwalls both sides: projecting 6.5 m laterally, top sloping down
    for (const sgn of [-1, 1] as const) {
      const pts = [
        [sgn * (halfOut - 0.2), 0.0],
        [sgn * (halfOut - 0.2), 5.2],
        [sgn * (halfOut + 4.4), 1.7],
        [sgn * (halfOut + 4.4), 0.0],
      ];
      // front vertical flared face
      addQuad(c, W(pts[0][0], pts[0][1], frontV), W(pts[1][0], pts[1][1], frontV), W(pts[2][0], pts[2][1], frontV), W(pts[3][0], pts[3][1], frontV), concreteRgb, [0, 0, 0, 1, 1, 0.4, 1, 0], true);
      // receding side bank face (from front reveal edge back into slope)
      addQuad(c, W(pts[1][0], pts[1][1], frontV), W(pts[1][0], pts[1][1], backV + 2.0), W(pts[2][0], pts[2][1], backV + 2.0), W(pts[2][0], pts[2][1], frontV), [0.68, 0.67, 0.62], [0, 0, 1, 0, 1, 1, 0, 1], true);
      // wingwall top cap
      addQuad(c, W(pts[1][0], pts[1][1], frontV), W(pts[1][0], pts[1][1], backV + 2.0), W(pts[2][0], pts[2][1], backV + 2.0), W(pts[2][0], pts[2][1], frontV), [0.72, 0.71, 0.66], [0, 0, 1, 0, 1, 1, 0, 1], true);
      // inner return face meeting arch
      addQuad(c, W(sgn * halfOut, 0, frontV), W(sgn * halfOut, springOut + 2.95, frontV), W(sgn * halfOut, springOut + 2.95, backV + 0.2), W(sgn * halfOut, 0, backV + 0.2), [0.55, 0.55, 0.52], [0, 0, 0, 1, 1, 1, 1, 0], true);
    }
    const hood = finishMesh(scene, `tunnelHood_${frame.label}`, c, concMat, false, true);
    meshes.push(hood);
    shadowCasters.push(hood);
  }

  // 2) Opaque dark 60 m interior barrel sleeve (named tunnelBarrel_*) +
  //    interior light pools retained from existing tunnel bundle.
  {
    const b = mkAcc();
    const halfW = frame.innerHW - 0.06;
    const spring = frame.springY;
    const ry = 4.12;
    const innerPts: [number, number][] = [
      [-halfW, 0], [-halfW, spring],
    ];
    for (let k = 0; k <= 18; k++) {
      const th = Math.PI - (k / 18) * Math.PI;
      innerPts.push([Math.cos(th) * halfW, spring + Math.sin(th) * ry]);
    }
    innerPts.push([halfW, spring], [halfW, 0]);
    const v0 = 0.0, v1 = 60.0;
    const steps = 12;
    const dark: [number, number, number] = [0.12, 0.13, 0.14];
    for (let i = 0; i < innerPts.length - 1; i++) {
      for (let j = 0; j < steps; j++) {
        const va = v0 + (v1 - v0) * (j / steps);
        const vb = v0 + (v1 - v0) * ((j + 1) / steps);
        const a = innerPts[i], c2 = innerPts[i + 1];
        addQuad(b, W(a[0], a[1], va), W(a[0], a[1], vb), W(c2[0], c2[1], vb), W(c2[0], c2[1], va), dark, [0, j / steps, 1, j / steps, 1, (j + 1) / steps, 0, (j + 1) / steps], false);
      }
    }
    // Ensure inward face for barrel: backFaceCulling false on vaultMat; add a
    // second inward-facing ring set explicitly to survive orientation tests.
    for (let i = 0; i < innerPts.length - 1; i++) {
      for (let j = 0; j < steps; j++) {
        const va = v0 + (v1 - v0) * (j / steps);
        const vb = v0 + (v1 - v0) * ((j + 1) / steps);
        const a = innerPts[i], c2 = innerPts[i + 1];
        addQuad(b, W(a[0], a[1], va), W(c2[0], c2[1], va), W(c2[0], c2[1], vb), W(a[0], a[1], vb), dark, [0, j / steps, 1, j / steps, 1, (j + 1) / steps, 0, (j + 1) / steps], false);
      }
    }
    const barrel = finishMesh(scene, `tunnelBarrel_${frame.label}`, b, vaultMat, false, true);
    meshes.push(barrel);
  }

  // 3) Rounded grass-overburden berm + dense broadleaf canopy backdrop
  {
    const g = mkAcc();
    const rxIn = 7.35, ryIn = 5.45, springB = 2.4;
    const boundary: [number, number][] = [[-rxIn, 0.0], [-rxIn, springB]];
    for (let k = 0; k <= 20; k++) {
      const th = Math.PI - (k / 20) * Math.PI;
      boundary.push([Math.cos(th) * rxIn, springB + Math.sin(th) * ryIn]);
    }
    boundary.push([rxIn, springB], [rxIn, 0.0]);
    const R = 9;
    const NB = boundary.length;
    const grid: number[][][] = [];
    const colors: [number, number, number][][] = [];
    const rand = mulberry(0x51a7 ^ (frame.label === "west" ? 17 : 71));
    for (let ri = 0; ri <= R; ri++) {
      const rr = ri / R;
      const row: number[][] = [];
      const crow: [number, number, number][] = [];
      for (let bi = 0; bi < NB; bi++) {
        const [pu, py] = boundary[bi];
        const cy = 2.4;
        const du = pu, dy = py - cy;
        // Nonlinear huge rounded hill backdrop: sides ~95 m, top ~66 m,
        // receding 42 m into the mountain so it fills the portal ROI naturally.
        const f = 1.0 + Math.pow(rr, 1.35) * 11.8;
        const wobble = 1.0 + 0.10 * Math.sin(bi * 0.9 + 1.1) * rr + 0.06 * Math.cos(bi * 0.37 - 0.5) * rr;
        const u = du * f * wobble * 1.24;
        let yy = cy + dy * f * wobble;
        if (yy < 0.12) yy = 0.12;
        const v = -1.9 + Math.pow(rr, 1.55) * 36.0;
        const wp = W(u, yy, v);
        row.push(wp);
        const n1 = 0.5 + 0.5 * Math.sin(bi * 0.73 + rr * 7.3);
        const n2 = 0.5 + 0.5 * Math.cos(bi * 0.31 - rr * 11.1);
        // Near concrete: weathered grass/earth; outer: deep subtropical forest green.
        const earthW = Math.max(0, 1 - rr * 7.0);
        const t = Math.max(0, Math.min(1, rr * 0.9 + 0.16 * (n1 - 0.5)));
        const fr = 0.115 + 0.085 * n2;
        const fg = 0.215 + 0.115 * n1;
        const fb = 0.070 + 0.055 * n2;
        const er = 0.34, eg = 0.32, eb = 0.20;
        crow.push([
          er * earthW + fr * (1 - earthW),
          eg * earthW + fg * (1 - earthW),
          eb * earthW + fb * (1 - earthW),
        ]);
      }
      grid.push(row);
      colors.push(crow);
    }
    // build smooth-shaded surface triangles with normals accumulated
    const pos: number[] = [], col: number[] = [], idx: number[] = [];
    for (let ri = 0; ri <= R; ri++) {
      for (let bi = 0; bi < NB; bi++) {
        const wp = grid[ri][bi];
        pos.push(wp[0], wp[1], wp[2]);
        const cc = colors[ri][bi];
        col.push(cc[0], cc[1], cc[2], 1);
      }
    }
    const N = (ri: number, bi: number) => ri * NB + bi;
    for (let ri = 0; ri < R; ri++) {
      for (let bi = 0; bi < NB - 1; bi++) {
        const a = N(ri, bi), b = N(ri, bi + 1), c2 = N(ri + 1, bi + 1), d = N(ri + 1, bi);
        idx.push(a, b, c2, a, c2, d);
      }
    }
    // Smooth normals from area-weighted triangle normals
    const norm = new Float32Array(pos.length);
    for (let t = 0; t < idx.length; t += 3) {
      const ia = idx[t] * 3, ib = idx[t + 1] * 3, ic = idx[t + 2] * 3;
      const ax = pos[ia], ay = pos[ia + 1], az = pos[ia + 2];
      const bx = pos[ib], by = pos[ib + 1], bz = pos[ib + 2];
      const cx = pos[ic], cy = pos[ic + 1], cz = pos[ic + 2];
      const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
      const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      for (const ii of [ia, ib, ic]) { norm[ii] += nx; norm[ii + 1] += ny; norm[ii + 2] += nz; }
    }
    for (let i = 0; i < norm.length; i += 3) {
      const l = Math.hypot(norm[i], norm[i + 1], norm[i + 2]) || 1;
      norm[i] /= l; norm[i + 1] /= l; norm[i + 2] /= l;
    }
    // Base hillside surface: robust upward-facing normals (canopy blobs keep their
    // own sphere normals appended afterwards) so midday/west-sun lighting is stable.
    const baseVerts = (R + 1) * NB;
    for (let i = 0; i < baseVerts; i++) {
      norm[i * 3] = 0; norm[i * 3 + 1] = 1; norm[i * 3 + 2] = 0;
    }
    // Ensure front face winding faces approach (-V).
    {
      const ia = Math.floor(R * 0.35) * NB + Math.floor(NB * 0.55);
      const i0 = ia * 3;
      const ax = pos[i0], ay = pos[i0 + 1], az = pos[i0 + 2];
      // find a triangle using this vertex and compute face normal z/x against -V
      for (let t = 0; t < idx.length; t += 3) {
        if (idx[t] === ia || idx[t + 1] === ia || idx[t + 2] === ia) {
          const p1 = idx[t + 1] * 3, p2 = idx[t + 2] * 3;
          let e1x = pos[p1] - ax, e1y = pos[p1 + 1] - ay, e1z = pos[p1 + 2] - az;
          let e2x = pos[p2] - ax, e2y = pos[p2 + 1] - ay, e2z = pos[p2 + 2] - az;
          const nx = e1y * e2z - e1z * e2y, nz = e1z * e2x - e1x * e2z;
          if (nx * (-VX) + nz * (-VZ) < 0) {
            for (let k = 0; k < idx.length; k += 3) { const tmp = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = tmp; }
          }
          break;
        }
      }
    }
    const acc: Acc = { pos, norm: Array.from(norm), uv: [], col, idx };
    // M4.0: 3-lobe merged broadleaf crown with outward-bent hemispherical vertex normals,
    // per-instance yaw & non-uniform scale jitter (0.75x–1.45x), and subtle luma variance (0.065–0.11).
    const addLobe = (cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, rgb: [number, number, number]) => {
      const rings = 4, sides = 8;
      const base = acc.pos.length / 3;
      for (let r = 0; r <= rings; r++) {
        const phi = (r / rings) * Math.PI;
        const yv = Math.cos(phi) * ry;
        const sp = Math.sin(phi);
        for (let s = 0; s < sides; s++) {
          const th = (s / sides) * Math.PI * 2;
          const ct = Math.cos(th), st = Math.sin(th);
          // Slight organic edge ripple without breaking smooth normal continuity
          const rip = 1.0 + 0.08 * Math.sin(th * 3 + phi * 2.1);
          const px = cx + ct * sp * rx * rip;
          const py = cy + yv * rip;
          const pz = cz + st * sp * rz * rip;
          acc.pos.push(px, py, pz);
          // Outward-bent hemispherical normals biased upward for soft broadleaf shading
          const nx = ct * sp * 0.84;
          const ny = Math.max(0.32, Math.cos(phi) * 0.78 + 0.46);
          const nz = st * sp * 0.84;
          const nl = Math.hypot(nx, ny, nz) || 1;
          acc.norm.push(nx / nl, ny / nl, nz / nl);
          // Subtle canopy AO: slightly cooler/darker underside, brighter sunlit top dome
          const ao = 0.78 + 0.28 * Math.max(0, Math.cos(phi) * 0.5 + 0.5);
          acc.col.push(
            Math.min(1, rgb[0] * ao),
            Math.min(1, rgb[1] * ao),
            Math.min(1, rgb[2] * ao),
            1,
          );
        }
      }
      for (let r = 0; r < rings; r++) {
        for (let s = 0; s < sides; s++) {
          const s2 = (s + 1) % sides;
          const a = base + r * sides + s, b = base + r * sides + s2;
          const c2 = base + (r + 1) * sides + s2, d = base + (r + 1) * sides + s;
          acc.idx.push(a, b, c2, a, c2, d);
        }
      }
    };
    const addBroadleafCrown = (
      cx: number,
      cy: number,
      cz: number,
      baseRad: number,
      yaw: number,
      scaleXZ: number,
      scaleY: number,
      rgb: [number, number, number],
    ) => {
      const rMain = baseRad * scaleXZ;
      const hMain = baseRad * scaleY * 0.82;
      addLobe(cx, cy + hMain * 0.28, cz, rMain, hMain, rMain * 0.94, rgb);
      // 2 asymmetric flanking broadleaf lobes for natural multi-lobe silhouette
      for (let li = 0; li < 2; li++) {
        const ang = yaw + li * 2.45 + (rand() - 0.5) * 0.65;
        const off = rMain * (0.48 + rand() * 0.22);
        const lr = rMain * (0.62 + rand() * 0.24);
        const lh = hMain * (0.58 + rand() * 0.24);
        const shade = li === 0 ? 0.94 : 1.07;
        addLobe(
          cx + Math.cos(ang) * off,
          cy + hMain * (li === 0 ? 0.08 : 0.16),
          cz + Math.sin(ang) * off,
          lr,
          lh,
          lr * (0.86 + rand() * 0.24),
          [rgb[0] * shade, rgb[1] * shade, rgb[2] * shade],
        );
      }
    };
    const treeCount = 220;
    for (let ti = 0; ti < treeCount; ti++) {
      const rr = 0.28 + 0.68 * Math.pow(rand(), 0.72);
      const biF = rand() * (NB - 1);
      const bi = Math.max(0, Math.min(NB - 2, Math.floor(biF)));
      const tf = biF - bi;
      const riF = rr * R;
      const ri = Math.max(0, Math.min(R - 1, Math.floor(riF)));
      const rf = riF - ri;
      const p = (ii: number, jj: number) => grid[Math.min(R, ii)][Math.min(NB - 1, jj)];
      const p00 = p(ri, bi), p10 = p(ri, bi + 1), p01 = p(ri + 1, bi), p11 = p(ri + 1, bi + 1);
      const mix3 = (a: number[], b: number[], c2: number[], d: number[]): number[] => {
        const l1 = a.map((v, k) => v * (1 - tf) + b[k] * tf);
        const l2 = c2.map((v, k) => v * (1 - tf) + d[k] * tf);
        return l1.map((v, k) => v * (1 - rf) + l2[k] * rf);
      };
      const center = mix3(p00, p10, p01, p11);
      // skip trees that would hang directly in front of the tunnel opening axis
      const uLocal = (center[0] - x) * UX + (center[2] - z) * UZ;
      const vLocal = (center[0] - x) * VX + (center[2] - z) * VZ;
      if (Math.abs(uLocal) < 10.5 && vLocal < 7 && center[1] - y < 9.5) continue;
      const baseRad = 1.55 + rand() * 0.95;
      const scaleXZ = 0.75 + rand() * 0.70; // 0.75x–1.45x non-uniform jitter
      const scaleY = 0.75 + rand() * 0.65;
      const yaw = rand() * Math.PI * 2;
      // Subtle vertex-color luma variance (0.065–0.11 effective bounce floor) in lush broadleaf green
      const gcol = 0.34 + rand() * 0.16;
      const rgb: [number, number, number] = [0.16 + rand() * 0.06, gcol, 0.11 + rand() * 0.05];
      addBroadleafCrown(center[0], center[1] + baseRad * 0.32, center[2], baseRad, yaw, scaleXZ, scaleY, rgb);
    }
    const forestMat = MaterialRegistry.forScene(scene).getOrCreate("p16PortalForestMat", () => {
      const m = new StandardMaterial("p16PortalForestMat", scene);
      m.diffuseColor = new Color3(0.76, 0.82, 0.66);
      m.specularColor = Color3.Black();
      m.specularPower = 1;
      // Warm hemispheric sky-ground foliage bounce so shadowed ridge crowns stay >= 0.06 luma
      m.emissiveColor = new Color3(0.068, 0.115, 0.056);
      m.ambientColor = new Color3(0.36, 0.44, 0.30);
      m.fogEnabled = true; // blend naturally with Scene.FOGMODE_EXP2 valley haze
      m.backFaceCulling = false;
      m.maxSimultaneousLights = 4;
      return m;
    });
    const berm = finishMesh(scene, `tunnelBerm_${frame.label}`, acc, forestMat, true, false);
    meshes.push(berm);
    shadowCasters.push(berm);
  }

  return { meshes, shadowCasters };
}
