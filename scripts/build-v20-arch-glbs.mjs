#!/usr/bin/env node
/**
 * WP20.2 — Deterministic Parametric Beveled glTF 2.0 Architecture Compiler
 * (`scripts/build-v20-arch-glbs.mjs` -> `public/assets/models-v2/*.glb`).
 *
 * Pure-Node (zero external deps) binary glTF 2.0 geometry compiler, following the WP20.1
 * `jupi_locker_bank` pure-Node pattern (outbound bandwidth blocks the Blender 4.2 tarball).
 *
 * Kernel features:
 *  - Genuine chamfered / rounded bevels (cube-sphere 2-segment rounded boxes: 35 mm primary
 *    concrete/hull chines, 20 mm secondary steel/trim/mullions/bollards; minimal 1-segment chamfers
 *    for small hardware) plus extrusions, lathes, swept tubes, tori, lofts and height fields.
 *  - FACE_AREA weighted smooth normals with a per-part auto-smooth angle (large walls stay crisp,
 *    bevels catch continuous IBL highlights).
 *  - Explicit `TANGENT` (VEC4, handedness w) derived from the UV layout so Scharr/Sobel normal maps
 *    of `pbrMaterialLibraryV2.ts` (OpenGL +Y, `invertY = false`) align without lighting inversion.
 *  - World-scale `TEXCOORD_0` (256–512 px/m on 1K sets, glTF top-left UV origin).
 *  - Baked structural self-AO (ray-cast hemisphere visibility on a uniform grid + ground plane +
 *    soffit term) multiplied with linear tint into `COLOR_0`.
 *  - Placeholder materials named after the shared `pbrV2_*` singleton pool (rebound at runtime by
 *    `src/assets/glbAssetLibrary.ts`; zero embedded unique materials).
 *
 * Authoring convention: geometry is authored directly in Babylon-local coordinates (Y-up, front
 * facing +Z). At export X is mirrored (and winding swapped) so that Babylon's glTF right->left
 * handed `__root__` conversion restores the authored numeric coordinates exactly.
 *
 * Usage: node scripts/build-v20-arch-glbs.mjs [--only name1,name2]
 */

import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(new URL("..", import.meta.url).pathname);
const OUT_DIR = resolve(ROOT, "public/assets/models-v2");
mkdirSync(OUT_DIR, { recursive: true });

// ---------------------------------------------------------------------------
// Shared PBR singleton placeholder table (must match src/rendering/pbrMaterialLibraryV2.ts)
// mpt = metres per texture tile (1024 px) => 256–512 px/m.
// ---------------------------------------------------------------------------
export const SHARED_MATS = {
  pbrV2_concreteWall: { mpt: 3.0, base: [0.62, 0.62, 0.6], metal: 0, rough: 0.85 },
  pbrV2_corrugatedRoof: { mpt: 2.0, base: [0.55, 0.58, 0.6], metal: 0.6, rough: 0.45 },
  pbrV2_buildingFacade: { mpt: 3.2, base: [0.7, 0.66, 0.58], metal: 0, rough: 0.8 },
  pbrV2_weatheredSteel: { mpt: 2.0, base: [0.35, 0.37, 0.35], metal: 0.5, rough: 0.6 },
  pbrV2_concretePier: { mpt: 4.8, base: [0.55, 0.55, 0.53], metal: 0, rough: 0.85 },
  pbrV2_asphaltApron: { mpt: 4.0, base: [0.18, 0.18, 0.19], metal: 0, rough: 0.9 },
  pbrV2_grassSlope: { mpt: 4.0, base: [0.2, 0.36, 0.12], metal: 0, rough: 0.9 },
  pbrV2_rockCliff: { mpt: 4.5, base: [0.4, 0.38, 0.34], metal: 0, rough: 0.9 },
  pbrV2_gravelShoulder: { mpt: 3.0, base: [0.42, 0.38, 0.33], metal: 0, rough: 0.9 },
  pbrV2_glassRefl: { mpt: 1.0, base: [0.1, 0.16, 0.24], metal: 0.08, rough: 0.07, alpha: 0.48 },
  pbrV2_vertexPaint: { mpt: 1.0, base: [1, 1, 1], metal: 0, rough: 0.55 },
  pbrV2_vertexMetal: { mpt: 1.0, base: [1, 1, 1], metal: 0.8, rough: 0.35 },
  pbrV2_vertexEmissive: { mpt: 1.0, base: [1, 1, 1], metal: 0, rough: 0.4, emissive: [1, 1, 1] },
};
const ALLOWED = new Set(Object.keys(SHARED_MATS));

// ---------------------------------------------------------------------------
// Math helpers
// ---------------------------------------------------------------------------
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const lerp = (a, b, t) => a + (b - a) * t;
const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** sRGB hex -> linear RGB (glTF COLOR_0 & Babylon PBR albedo multiply are linear). */
export function hex(h, mulv = 1) {
  const s = h.replace("#", "");
  const c = [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16) / 255);
  return c.map((v) => Math.pow(v, 2.2) * mulv);
}
const WHITE = [1, 1, 1];

// Affine 3x4 matrices (row-major [r00 r01 r02 tx, r10 r11 r12 ty, r20 r21 r22 tz])
const I = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
function mmul(A, B) {
  const o = new Array(12);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) {
      let v = A[r * 4 + 0] * B[0 + c] + A[r * 4 + 1] * B[4 + c] + A[r * 4 + 2] * B[8 + c];
      if (c === 3) v += A[r * 4 + 3];
      o[r * 4 + c] = v;
    }
  }
  return o;
}
const T = (x, y, z) => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z];
const S = (x, y, z) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0];
const Ry = (a) => {
  const c = Math.cos(a), s = Math.sin(a);
  return [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0];
};
const Rx = (a) => {
  const c = Math.cos(a), s = Math.sin(a);
  return [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0];
};
const Rz = (a) => {
  const c = Math.cos(a), s = Math.sin(a);
  return [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0];
};
const ap = (M, p) => [
  M[0] * p[0] + M[1] * p[1] + M[2] * p[2] + M[3],
  M[4] * p[0] + M[5] * p[1] + M[6] * p[2] + M[7],
  M[8] * p[0] + M[9] * p[1] + M[10] * p[2] + M[11],
];
const det3 = (M) =>
  M[0] * (M[5] * M[10] - M[6] * M[9]) - M[1] * (M[4] * M[10] - M[6] * M[8]) + M[2] * (M[4] * M[9] - M[5] * M[8]);

/** Deterministic PRNG + value noise (seeded, no Math.random). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash2(ix, iz, seed) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function valueNoise(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return lerp(lerp(a, b, sx), lerp(c, d, sx), sz) * 2 - 1;
}
export function fbm(x, z, seed, oct = 4) {
  let amp = 1, f = 1, sum = 0, tot = 0;
  for (let o = 0; o < oct; o++) {
    sum += valueNoise(x * f, z * f, seed + o * 17) * amp;
    tot += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return sum / tot;
}
/** Cellular (Voronoi F2-F1) ridge field for rocky bluff striations. */
export function voronoiRidge(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z);
  let f1 = 9, f2 = 9;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const cx = ix + dx + hash2(ix + dx, iz + dz, seed);
      const cz = iz + dz + hash2(ix + dx, iz + dz, seed + 7);
      const d = Math.hypot(x - cx, z - cz);
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
    }
  }
  return f2 - f1;
}

// ---------------------------------------------------------------------------
// Assembly kernel
// ---------------------------------------------------------------------------
export class Asm {
  constructor(name, opts = {}) {
    this.name = name;
    this.tris = []; // {key, p:[3], c:[3], g, uv|null, noAo, uvMode, mpt}
    this.groupCos = [Math.cos((50 * Math.PI) / 180)];
    this.stack = [I()];
    this.col = WHITE;
    this.ao = {
      rays: 40,
      dist: 2.4,
      strength: 1.25,
      min: 0.35,
      groundY: 0,
      ground: true,
      soffit: 0.7,
      ...(opts.ao ?? {}),
    };
    this.meta = opts.meta ?? {};
  }
  get M() {
    return this.stack[this.stack.length - 1];
  }
  push(m) {
    this.stack.push(mmul(this.M, m));
    return this;
  }
  pop() {
    this.stack.pop();
    return this;
  }
  /** Run fn with an additional local transform. */
  at(m, fn) {
    this.push(m);
    try {
      fn();
    } finally {
      this.pop();
    }
  }
  group(smoothDeg = 50) {
    this.groupCos.push(Math.cos((smoothDeg * Math.PI) / 180));
    return this.groupCos.length - 1;
  }
  /** Emit a triangle with local points (right-hand outward normal). */
  tri(key, a, b, c, col, g, opts = {}) {
    const M = this.M;
    let pa = ap(M, a), pb = ap(M, b), pc = ap(M, c);
    let ca = colAt(col, a, pa), cb = colAt(col, b, pb), cc = colAt(col, c, pc);
    let uv = opts.uv ?? null;
    if (det3(M) < 0) {
      [pb, pc] = [pc, pb];
      [cb, cc] = [cc, cb];
      if (uv) uv = [uv[0], uv[1], uv[4], uv[5], uv[2], uv[3]];
    }
    this.tris.push({
      key,
      p: [pa, pb, pc],
      c: [ca, cb, cc],
      g,
      uv,
      noAo: !!opts.noAo,
      uvMode: opts.uvMode ?? "box",
      mpt: opts.mpt ?? null,
    });
  }
  quad(key, a, b, c, d, col, g, opts = {}) {
    const uv = opts.uv;
    this.tri(key, a, b, c, col, g, { ...opts, uv: uv ? [uv[0], uv[1], uv[2], uv[3], uv[4], uv[5]] : null });
    this.tri(key, a, c, d, col, g, { ...opts, uv: uv ? [uv[0], uv[1], uv[4], uv[5], uv[6], uv[7]] : null });
  }
}

function colAt(col, local, world) {
  if (typeof col === "function") return col(local, world);
  return col ?? WHITE;
}

// ---------------------------------------------------------------------------
// Primitive library (all local coordinates, transformed by asm.M)
// ---------------------------------------------------------------------------

/**
 * Box centered at origin. bevel>0 & segs=2 => cube-sphere rounded bevel (2 segments per edge);
 * segs=1 => minimal 45° chamfer (26 faces); bevel=0 => plain box.
 */
export function box(asm, key, sx, sy, sz, o = {}) {
  const col = o.col ?? asm.col;
  const bevel = o.bevel ?? 0;
  const segs = o.segs ?? 2;
  const g = o.g ?? asm.group(o.smooth ?? 50);
  const hx = sx / 2, hy = sy / 2, hz = sz / 2;
  const skip = o.skip ?? {};
  const topts = { noAo: o.noAo, uvMode: o.uvMode, mpt: o.mpt };
  if (bevel <= 0.0005) {
    const F = [
      ["px", [hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz]],
      ["nx", [-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz]],
      ["py", [-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz]],
      ["ny", [-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz]],
      ["pz", [-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]],
      ["nz", [hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]],
    ];
    const gs = asm.group(30);
    for (const [id, a, b, c, d] of F) {
      if (skip[id]) continue;
      asm.quad(key, a, b, c, d, col, gs, topts);
    }
    return;
  }
  const r = Math.min(bevel, sx * 0.45, sy * 0.45, sz * 0.45);
  const ix = hx - r, iy = hy - r, iz = hz - r;
  if (segs === 1) {
    chamferBox(asm, key, hx, hy, hz, r, col, g, skip, topts);
    return;
  }
  // 2-segment cube-sphere rounded box
  const inner = [ix, iy, iz];
  const T45 = 1; // tan(45°)
  const samples = [
    [-1, -T45],
    [-1, 0],
    [1, 0],
    [1, T45],
  ];
  const faces = [
    { id: "px", n: 0, s: 1, u: 2, us: -1, v: 1, vs: 1 },
    { id: "nx", n: 0, s: -1, u: 2, us: 1, v: 1, vs: 1 },
    { id: "py", n: 1, s: 1, u: 0, us: 1, v: 2, vs: -1 },
    { id: "ny", n: 1, s: -1, u: 0, us: 1, v: 2, vs: 1 },
    { id: "pz", n: 2, s: 1, u: 0, us: 1, v: 1, vs: 1 },
    { id: "nz", n: 2, s: -1, u: 0, us: -1, v: 1, vs: 1 },
  ];
  for (const f of faces) {
    if (skip[f.id]) continue;
    const grid = [];
    for (let j = 0; j < 4; j++) {
      const row = [];
      for (let i = 0; i < 4; i++) {
        const [cu, tu] = samples[i];
        const [cv, tv] = samples[j];
        const d = [0, 0, 0];
        d[f.u] = tu * f.us;
        d[f.v] = tv * f.vs;
        d[f.n] = f.s;
        const dn = norm(d);
        const p = [0, 0, 0];
        p[f.u] = cu * f.us * inner[f.u];
        p[f.v] = cv * f.vs * inner[f.v];
        p[f.n] = f.s * inner[f.n];
        row.push(add(p, mul(dn, r)));
      }
      grid.push(row);
    }
    for (let j = 0; j < 3; j++) {
      for (let i = 0; i < 3; i++) {
        const a = grid[j][i], b = grid[j][i + 1], c = grid[j + 1][i + 1], d = grid[j + 1][i];
        // Ensure outward winding
        const nrm = cross(sub(b, a), sub(c, a));
        const out = [0, 0, 0];
        out[f.n] = f.s;
        if (dot(nrm, out) >= 0) asm.quad(key, a, b, c, d, col, g, topts);
        else asm.quad(key, a, d, c, b, col, g, topts);
      }
    }
  }
}

function chamferBox(asm, key, hx, hy, hz, bv, col, g, skip, topts) {
  const ix = hx - bv, iy = hy - bv, iz = hz - bv;
  const Q = (pts) => {
    const [a, b, c, d] = pts;
    asm.quad(key, a, b, c, d, col, g, topts);
  };
  if (!skip.pz) Q([[-ix, -iy, hz], [ix, -iy, hz], [ix, iy, hz], [-ix, iy, hz]]);
  if (!skip.nz) Q([[ix, -iy, -hz], [-ix, -iy, -hz], [-ix, iy, -hz], [ix, iy, -hz]]);
  if (!skip.px) Q([[hx, -iy, iz], [hx, -iy, -iz], [hx, iy, -iz], [hx, iy, iz]]);
  if (!skip.nx) Q([[-hx, -iy, -iz], [-hx, -iy, iz], [-hx, iy, iz], [-hx, iy, -iz]]);
  if (!skip.py) Q([[-ix, hy, iz], [ix, hy, iz], [ix, hy, -iz], [-ix, hy, -iz]]);
  if (!skip.ny) Q([[-ix, -hy, -iz], [ix, -hy, -iz], [ix, -hy, iz], [-ix, -hy, iz]]);
  Q([[-ix, iy, hz], [ix, iy, hz], [ix, hy, iz], [-ix, hy, iz]]);
  Q([[ix, iy, -hz], [-ix, iy, -hz], [-ix, hy, -iz], [ix, hy, -iz]]);
  Q([[hx, iy, iz], [hx, iy, -iz], [ix, hy, -iz], [ix, hy, iz]]);
  Q([[-hx, iy, -iz], [-hx, iy, iz], [-ix, hy, iz], [-ix, hy, -iz]]);
  if (!skip.ny) {
    Q([[ix, -iy, hz], [-ix, -iy, hz], [-ix, -hy, iz], [ix, -hy, iz]]);
    Q([[-ix, -iy, -hz], [ix, -iy, -hz], [ix, -hy, -iz], [-ix, -hy, -iz]]);
    Q([[hx, -iy, -iz], [hx, -iy, iz], [ix, -hy, iz], [ix, -hy, -iz]]);
    Q([[-hx, -iy, iz], [-hx, -iy, -iz], [-ix, -hy, -iz], [-ix, -hy, iz]]);
  }
  Q([[hx, -iy, iz], [hx, iy, iz], [ix, iy, hz], [ix, -iy, hz]]);
  Q([[-ix, -iy, hz], [-ix, iy, hz], [-hx, iy, iz], [-hx, -iy, iz]]);
  Q([[ix, -iy, -hz], [ix, iy, -hz], [hx, iy, -iz], [hx, -iy, -iz]]);
  Q([[-hx, -iy, -iz], [-hx, iy, -iz], [-ix, iy, -hz], [-ix, -iy, -hz]]);
  for (const sxn of [-1, 1]) {
    for (const syn of [-1, 1]) {
      if (syn < 0 && skip.ny) continue;
      for (const szn of [-1, 1]) {
        const pX = [sxn * hx, syn * iy, szn * iz];
        const pY = [sxn * ix, syn * hy, szn * iz];
        const pZ = [sxn * ix, syn * iy, szn * hz];
        const nrm = cross(sub(pY, pX), sub(pZ, pX));
        if (dot(nrm, [sxn, syn, szn]) >= 0) asm.tri(key, pX, pY, pZ, col, g, topts);
        else asm.tri(key, pX, pZ, pY, col, g, topts);
      }
    }
  }
}

/** Box spanning [x0,x1]×[y0,y1]×[z0,z1] (convenience wrapper). */
export function boxAt(asm, key, x0, y0, z0, x1, y1, z1, o = {}) {
  asm.at(T((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), () =>
    box(asm, key, Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), o),
  );
}

/** Rectangular beam between two points (w across, h "up"-ish). */
export function beam(asm, key, p0, p1, w, h, o = {}) {
  const d = sub(p1, p0);
  const L = len(d);
  if (L < 1e-5) return;
  const fwd = norm(d);
  let upRef = o.up ?? [0, 1, 0];
  if (Math.abs(dot(fwd, upRef)) > 0.97) upRef = [1, 0, 0];
  const side = norm(cross(upRef, fwd));
  const up = cross(fwd, side);
  // basis columns: x=side, y=up, z=fwd
  const c = mul(add(p0, p1), 0.5);
  const M = [side[0], up[0], fwd[0], c[0], side[1], up[1], fwd[1], c[1], side[2], up[2], fwd[2], c[2]];
  asm.at(M, () => box(asm, key, w, h, L, { segs: 1, ...o }));
}

/**
 * Extrude a 2D profile (array of [x,y], CCW for closed solids) along +Z from z0 to z1.
 * Optional caps for closed profiles (fan triangulation, convex/star-shaped profiles only).
 */
export function extrude(asm, key, prof, z0, z1, o = {}) {
  const col = o.col ?? asm.col;
  const g = o.g ?? asm.group(o.smooth ?? 40);
  const closed = o.closed ?? true;
  const n = prof.length;
  const topts = { noAo: o.noAo, uvMode: o.uvMode, mpt: o.mpt };
  const segCount = closed ? n : n - 1;
  for (let i = 0; i < segCount; i++) {
    const a = prof[i], b = prof[(i + 1) % n];
    const A0 = [a[0], a[1], z0], B0 = [b[0], b[1], z0], B1 = [b[0], b[1], z1], A1 = [a[0], a[1], z1];
    // CCW profile => outward normal = (dy, -dx)
    asm.quad(key, A0, B0, B1, A1, col, g, topts);
    if (o.doubleSided) asm.quad(key, A0, A1, B1, B0, col, g, topts);
  }
  if (closed && o.caps !== false) {
    const gc = asm.group(20);
    const tris = o.capTris ?? fanTris(n);
    for (const [i, j, k] of tris) {
      asm.tri(key, [prof[i][0], prof[i][1], z1], [prof[j][0], prof[j][1], z1], [prof[k][0], prof[k][1], z1], col, gc, topts);
      asm.tri(key, [prof[i][0], prof[i][1], z0], [prof[k][0], prof[k][1], z0], [prof[j][0], prof[j][1], z0], col, gc, topts);
    }
  }
}
const fanTris = (n) => {
  const t = [];
  for (let i = 1; i < n - 1; i++) t.push([0, i, i + 1]);
  return t;
};

/** Ear-clipping triangulation for simple CCW polygons ([x,y] list). */
export function earClip(poly) {
  const idx = poly.map((_, i) => i);
  const out = [];
  const area = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
  const inside = (p, a, b, c) => area(a, b, p) >= 0 && area(b, c, p) >= 0 && area(c, a, p) >= 0;
  let guard = 0;
  while (idx.length > 3 && guard++ < 5000) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const i0 = idx[(i + idx.length - 1) % idx.length], i1 = idx[i], i2 = idx[(i + 1) % idx.length];
      const a = poly[i0], b = poly[i1], c = poly[i2];
      if (area(a, b, c) <= 1e-12) continue;
      let ok = true;
      for (const j of idx) {
        if (j === i0 || j === i1 || j === i2) continue;
        if (inside(poly[j], a, b, c)) { ok = false; break; }
      }
      if (!ok) continue;
      out.push([i0, i1, i2]);
      idx.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) break;
  }
  if (idx.length === 3) out.push([idx[0], idx[1], idx[2]]);
  return out;
}

/** Lathe a [r, y] profile (bottom->top) around Y. */
export function lathe(asm, key, prof, segs, o = {}) {
  const col = o.col ?? asm.col;
  const g = o.g ?? asm.group(o.smooth ?? 50);
  const topts = { noAo: o.noAo, uvMode: o.uvMode ?? "cyl", mpt: o.mpt };
  const a0 = o.a0 ?? 0, a1 = o.a1 ?? Math.PI * 2;
  const full = Math.abs(a1 - a0 - Math.PI * 2) < 1e-6;
  const ring = (r, y) => {
    const pts = [];
    for (let i = 0; i <= segs; i++) {
      const a = a0 + ((a1 - a0) * i) / segs;
      pts.push([Math.cos(a) * r, y, Math.sin(a) * r]);
    }
    return pts;
  };
  const rings = prof.map(([r, y]) => ring(r, y));
  for (let k = 0; k < rings.length - 1; k++) {
    const A = rings[k], B = rings[k + 1];
    for (let i = 0; i < segs; i++) {
      // outward: rotate CCW looking down -Y => order (A[i], B[i], B[i+1], A[i+1]) gives outward for increasing angle in X->Z
      asm.quad(key, A[i], B[i], B[i + 1], A[i + 1], col, g, topts);
    }
  }
  if (o.capTop) {
    const [r, y] = prof[prof.length - 1];
    if (r > 1e-5) {
      const R = rings[rings.length - 1];
      const gc = asm.group(20);
      for (let i = 0; i < segs; i++) asm.tri(key, [0, y, 0], R[i + 1], R[i], col, gc, topts);
    }
  }
  if (o.capBottom) {
    const [r, y] = prof[0];
    if (r > 1e-5) {
      const R = rings[0];
      const gc = asm.group(20);
      for (let i = 0; i < segs; i++) asm.tri(key, [0, y, 0], R[i], R[i + 1], col, gc, topts);
    }
  }
  void full;
}

/** Cylinder along Y from y0..y1 with optional bevelled caps. */
export function cylinder(asm, key, r, y0, y1, segs, o = {}) {
  const bv = Math.min(o.bevel ?? 0, r * 0.4, (y1 - y0) * 0.3);
  const prof = [];
  if (o.capBottom !== false && bv > 0) prof.push([r - bv, y0], [r, y0 + bv]);
  else prof.push([r, y0]);
  if (bv > 0) prof.push([r, y1 - bv], [r - bv, y1]);
  else prof.push([r, y1]);
  lathe(asm, key, prof, segs, { capTop: o.capTop !== false, capBottom: o.capBottom !== false, ...o });
}

/** Hemispherical / dome cap profile helper. */
export function domeProfile(r, y0, h, rings = 3) {
  const out = [];
  for (let i = 0; i <= rings; i++) {
    const a = (i / rings) * (Math.PI / 2);
    out.push([Math.cos(a) * r, y0 + Math.sin(a) * h]);
  }
  out[out.length - 1][0] = 0.0;
  return out;
}

/** Sweep a circle of radius r along a 3D polyline (parallel transport frames). */
export function tube(asm, key, path, r, segs, o = {}) {
  const col = o.col ?? asm.col;
  const g = o.g ?? asm.group(o.smooth ?? 60);
  const topts = { noAo: o.noAo, uvMode: o.uvMode ?? "cyl", mpt: o.mpt };
  const n = path.length;
  const tangents = path.map((p, i) => {
    const a = path[Math.max(0, i - 1)], b = path[Math.min(n - 1, i + 1)];
    return norm(sub(b, a));
  });
  let ref = Math.abs(tangents[0][1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let nrm = norm(cross(cross(tangents[0], ref), tangents[0]));
  const rings = [];
  for (let i = 0; i < n; i++) {
    const t = tangents[i];
    if (i > 0) {
      // parallel transport
      const b = cross(tangents[i - 1], t);
      const bl = len(b);
      if (bl > 1e-6) {
        const axis = mul(b, 1 / bl);
        const ang = Math.acos(clamp(dot(tangents[i - 1], t), -1, 1));
        nrm = rotAxis(nrm, axis, ang);
      }
    }
    const bin = cross(t, nrm);
    const ring = [];
    for (let k = 0; k <= segs; k++) {
      const a = (k / segs) * Math.PI * 2;
      const off = add(mul(nrm, Math.cos(a) * r), mul(bin, Math.sin(a) * r));
      ring.push(add(path[i], off));
    }
    rings.push(ring);
  }
  for (let i = 0; i < n - 1; i++) {
    for (let k = 0; k < segs; k++) {
      const a = rings[i][k], b = rings[i][k + 1], c = rings[i + 1][k + 1], d = rings[i + 1][k];
      const nr = cross(sub(b, a), sub(d, a));
      const outward = sub(a, path[i]);
      if (dot(nr, outward) >= 0) asm.quad(key, a, b, c, d, col, g, topts);
      else asm.quad(key, a, d, c, b, col, g, topts);
    }
  }
  if (o.caps) {
    const gc = asm.group(20);
    for (const [ri, pi, sgn] of [[0, 0, -1], [n - 1, n - 1, 1]]) {
      const R = rings[ri];
      for (let k = 0; k < segs; k++) {
        const a = path[pi], b = R[k], c = R[k + 1];
        const nr = cross(sub(b, a), sub(c, a));
        if (dot(nr, mul(tangents[pi], sgn)) >= 0) asm.tri(key, a, b, c, col, gc, topts);
        else asm.tri(key, a, c, b, col, gc, topts);
      }
    }
  }
}
function rotAxis(v, k, a) {
  const c = Math.cos(a), s = Math.sin(a);
  return add(add(mul(v, c), mul(cross(k, v), s)), mul(k, dot(k, v) * (1 - c)));
}

/** Torus around local Y axis. */
export function torus(asm, key, R, r, su, sv, o = {}) {
  const col = o.col ?? asm.col;
  const g = o.g ?? asm.group(70);
  const P = (i, j) => {
    const u = (i / su) * Math.PI * 2, v = (j / sv) * Math.PI * 2;
    const cr = R + r * Math.cos(v);
    return [Math.cos(u) * cr, r * Math.sin(v), Math.sin(u) * cr];
  };
  for (let i = 0; i < su; i++) {
    for (let j = 0; j < sv; j++) {
      const a = P(i, j), b = P(i + 1, j), c = P(i + 1, j + 1), d = P(i, j + 1);
      const u = (i / su) * Math.PI * 2;
      const center = [Math.cos(u) * R, 0, Math.sin(u) * R];
      const nr = cross(sub(b, a), sub(d, a));
      if (dot(nr, sub(a, center)) >= 0) asm.quad(key, a, b, c, d, col, g, { uvMode: "cyl" });
      else asm.quad(key, a, d, c, b, col, g, { uvMode: "cyl" });
    }
  }
}

/** Loft between consecutive cross-sections (arrays of equal length 3D points). */
export function loft(asm, key, sections, o = {}) {
  const col = o.col ?? asm.col;
  const g = o.g ?? asm.group(o.smooth ?? 60);
  const flip = !!o.flip;
  for (let s = 0; s < sections.length - 1; s++) {
    const A = sections[s], B = sections[s + 1];
    for (let i = 0; i < A.length - 1; i++) {
      const a = A[i], b = A[i + 1], c = B[i + 1], d = B[i];
      if (flip) asm.quad(key, a, d, c, b, col, g, o);
      else asm.quad(key, a, b, c, d, col, g, o);
    }
  }
}

/** Height-field grid. keyFn(centroid, normal) chooses the bucket per triangle. */
export function heightGrid(asm, x0, z0, x1, z1, nx, nz, hFn, keyFn, colFn, o = {}) {
  const g = o.g ?? asm.group(o.smooth ?? 75);
  const P = [];
  for (let j = 0; j <= nz; j++) {
    const row = [];
    for (let i = 0; i <= nx; i++) {
      const x = lerp(x0, x1, i / nx), z = lerp(z0, z1, j / nz);
      row.push([x, hFn(x, z), z]);
    }
    P.push(row);
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = P[j][i], b = P[j][i + 1], c = P[j + 1][i + 1], d = P[j + 1][i];
      const diag = (i + j) % 2 === 0;
      const tris = diag ? [[a, d, c], [a, c, b]] : [[a, d, b], [b, d, c]];
      for (const [p, q, r] of tris) {
        const n = norm(cross(sub(q, p), sub(r, p)));
        const cen = mul(add(add(p, q), r), 1 / 3);
        const key = keyFn(cen, n);
        if (!key) continue;
        asm.tri(key, p, q, r, colFn, g, { uvMode: o.uvMode?.(key) ?? "planarY", noAo: o.noAo });
      }
    }
  }
  return P;
}

/** Rounded-rectangle 2D path (CCW), corner radius rr, ncs segments per corner. */
export function roundRectPath(w, h, rr, ncs = 4) {
  const pts = [];
  const hw = w / 2, hh = h / 2;
  const corners = [
    [hw - rr, -hh + rr, -Math.PI / 2],
    [hw - rr, hh - rr, 0],
    [-hw + rr, hh - rr, Math.PI / 2],
    [-hw + rr, -hh + rr, Math.PI],
  ];
  for (const [cx, cy, a0] of corners) {
    for (let i = 0; i <= ncs; i++) {
      const a = a0 + (i / ncs) * (Math.PI / 2);
      pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
    }
  }
  return pts;
}

/**
 * Tile-mosaic facade wall rectangle on the plane facing +Z (local), sliced into 0.5 m vertical
 * strips that sample only the pure-tile column of `building-facade_albedo.webp`
 * (u ∈ [0.4375, 0.59375], 10 grout-aligned tiles) so painted texture windows never collide
 * with real geometric openings. V wraps freely (3.2 m per tile).
 */
export function facadeRect(asm, key, x0, x1, y0, y1, col, g) {
  const U0 = 448 / 1024, U1 = 608 / 1024, SW = 0.5, VH = 3.2;
  const gg = g ?? asm.group(20);
  let xs = x0;
  while (xs < x1 - 1e-6) {
    const k = Math.floor(xs / SW + 1e-6);
    const xe = Math.min(x1, (k + 1) * SW);
    const ua = U0 + ((xs - k * SW) / SW) * (U1 - U0);
    const ub = U0 + ((xe - k * SW) / SW) * (U1 - U0);
    const va = -y0 / VH, vb = -y1 / VH;
    asm.quad(key, [xs, y0, 0], [xe, y0, 0], [xe, y1, 0], [xs, y1, 0], col, gg, {
      uv: [ua, va, ub, va, ub, vb, ua, vb],
    });
    xs = xe;
  }
}

/** Flat rectangle facing +Z local. */
export function rectZ(asm, key, x0, x1, y0, y1, col, g, opts = {}) {
  asm.quad(key, [x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0], col, g ?? asm.group(20), opts);
}

/** Quad with automatic winding so its normal faces `facing`. */
export function qf(asm, key, a, b, c, d, facing, col, g, opts = {}) {
  const n = cross(sub(b, a), sub(c, a));
  if (dot(n, facing) >= 0) asm.quad(key, a, b, c, d, col, g, opts);
  else asm.quad(key, a, d, c, b, col, g, opts);
}

/** Permutation frame: local X->world Y, local Y->world Z, local Z->world X (det +1). */
export const PERM_YZX = [0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0];

// ---------------------------------------------------------------------------
// AO baking (uniform grid ray casting)
// ---------------------------------------------------------------------------
function buildGrid(triPos) {
  const n = triPos.length / 9;
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < triPos.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      mn[k] = Math.min(mn[k], triPos[i + k]);
      mx[k] = Math.max(mx[k], triPos[i + k]);
    }
  }
  mn = mn.map((v) => v - 0.01);
  mx = mx.map((v) => v + 0.01);
  const ext = sub(mx, mn);
  const maxExt = Math.max(...ext);
  const G = clamp(Math.round(Math.cbrt(n) * 2.2), 8, 72);
  const cs = maxExt / G;
  const dims = ext.map((e) => Math.max(1, Math.ceil(e / cs)));
  const cells = new Array(dims[0] * dims[1] * dims[2]);
  for (let t = 0; t < n; t++) {
    const o = t * 9;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let v = 0; v < 3; v++) {
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], triPos[o + v * 3 + k]);
        hi[k] = Math.max(hi[k], triPos[o + v * 3 + k]);
      }
    }
    const a = lo.map((v, k) => clamp(Math.floor((v - mn[k]) / cs), 0, dims[k] - 1));
    const b = hi.map((v, k) => clamp(Math.floor((v - mn[k]) / cs), 0, dims[k] - 1));
    for (let z = a[2]; z <= b[2]; z++) {
      for (let y = a[1]; y <= b[1]; y++) {
        for (let x = a[0]; x <= b[0]; x++) {
          const ci = (z * dims[1] + y) * dims[0] + x;
          (cells[ci] ??= []).push(t);
        }
      }
    }
  }
  return { mn, cs, dims, cells, tp: triPos };
}

function rayTri(tp, t, o, d) {
  const i = t * 9;
  const e1x = tp[i + 3] - tp[i], e1y = tp[i + 4] - tp[i + 1], e1z = tp[i + 5] - tp[i + 2];
  const e2x = tp[i + 6] - tp[i], e2y = tp[i + 7] - tp[i + 1], e2z = tp[i + 8] - tp[i + 2];
  const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-12) return Infinity;
  const inv = 1 / det;
  const sx = o[0] - tp[i], sy = o[1] - tp[i + 1], sz = o[2] - tp[i + 2];
  const u = (sx * px + sy * py + sz * pz) * inv;
  if (u < 0 || u > 1) return Infinity;
  const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
  const v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv;
  if (v < 0 || u + v > 1) return Infinity;
  const tt = (e2x * qx + e2y * qy + e2z * qz) * inv;
  return tt > 1e-4 ? tt : Infinity;
}

function castRay(grid, o, d, tmax) {
  const { mn, cs, dims, cells, tp } = grid;
  // Clip ray start into grid bounds
  let t0 = 0;
  const p = [0, 0, 0];
  const bmax = dims.map((n, k) => mn[k] + n * cs);
  let tEnter = 0, tExit = tmax;
  for (let k = 0; k < 3; k++) {
    if (Math.abs(d[k]) < 1e-12) {
      if (o[k] < mn[k] || o[k] > bmax[k]) return Infinity;
    } else {
      let ta = (mn[k] - o[k]) / d[k], tb = (bmax[k] - o[k]) / d[k];
      if (ta > tb) [ta, tb] = [tb, ta];
      tEnter = Math.max(tEnter, ta);
      tExit = Math.min(tExit, tb);
    }
  }
  if (tEnter > tExit) return Infinity;
  t0 = tEnter;
  for (let k = 0; k < 3; k++) p[k] = o[k] + d[k] * (t0 + 1e-6);
  const cell = p.map((v, k) => clamp(Math.floor((v - mn[k]) / cs), 0, dims[k] - 1));
  const step = d.map((v) => (v > 0 ? 1 : v < 0 ? -1 : 0));
  const tDelta = d.map((v) => (v !== 0 ? Math.abs(cs / v) : Infinity));
  const tMaxA = d.map((v, k) => {
    if (v === 0) return Infinity;
    const boundary = mn[k] + (cell[k] + (v > 0 ? 1 : 0)) * cs;
    return (boundary - o[k]) / v;
  });
  let best = Infinity;
  for (let guard = 0; guard < 400; guard++) {
    const ci = (cell[2] * dims[1] + cell[1]) * dims[0] + cell[0];
    const list = cells[ci];
    if (list) {
      for (const t of list) {
        const h = rayTri(tp, t, o, d);
        if (h < best) best = h;
      }
    }
    const nextT = Math.min(tMaxA[0], tMaxA[1], tMaxA[2]);
    if (best <= nextT || nextT > tExit) break;
    const ax = tMaxA[0] === nextT ? 0 : tMaxA[1] === nextT ? 1 : 2;
    cell[ax] += step[ax];
    if (cell[ax] < 0 || cell[ax] >= dims[ax]) break;
    tMaxA[ax] += tDelta[ax];
  }
  return best <= tmax ? best : Infinity;
}

function makeRayPattern(K) {
  const dirs = [];
  for (let i = 0; i < K; i++) {
    const r = Math.sqrt((i + 0.5) / K);
    const phi = i * 2.399963229728653;
    dirs.push([r * Math.cos(phi), r * Math.sin(phi), Math.sqrt(Math.max(0, 1 - r * r))]);
  }
  return dirs;
}

function basisFrisvad(n) {
  if (n[2] < -0.9999999) return [[0, -1, 0], [-1, 0, 0]];
  const a = 1 / (1 + n[2]);
  const b = -n[0] * n[1] * a;
  return [[1 - n[0] * n[0] * a, b, -n[0]], [b, 1 - n[1] * n[1] * a, -n[1]]];
}

// ---------------------------------------------------------------------------
// Export pipeline
// ---------------------------------------------------------------------------
const q = (v) => Math.round(v * 2000); // 0.5 mm weld quantum

export function exportAsset(asm) {
  const t0 = Date.now();
  // 1. Mirror X (authoring in Babylon-local coords) + swap winding for glTF CCW
  const tris = asm.tris
    .map((t) => {
      const p = t.p.map((v) => [-v[0], v[1], v[2]]);
      const auth = t.p;
      return {
        ...t,
        p: [p[0], p[2], p[1]],
        auth: [auth[0], auth[2], auth[1]],
        c: [t.c[0], t.c[2], t.c[1]],
        uv: t.uv ? [t.uv[0], t.uv[1], t.uv[4], t.uv[5], t.uv[2], t.uv[3]] : null,
      };
    })
    .filter((t) => {
      const n = cross(sub(t.p[1], t.p[0]), sub(t.p[2], t.p[0]));
      t.area2 = len(n);
      t.n = t.area2 > 1e-12 ? mul(n, 1 / t.area2) : [0, 1, 0];
      return t.area2 > 1e-10;
    });

  // 2. Area-weighted, angle-thresholded smooth normals (per smoothing group, welded by position)
  const cornerMap = new Map();
  tris.forEach((t, ti) => {
    for (let k = 0; k < 3; k++) {
      const p = t.p[k];
      const key = `${t.g}|${q(p[0])},${q(p[1])},${q(p[2])}`;
      let arr = cornerMap.get(key);
      if (!arr) cornerMap.set(key, (arr = []));
      arr.push(ti);
    }
  });
  for (const t of tris) {
    t.vn = [];
    const cosT = asm.groupCos[t.g] ?? 0.64;
    for (let k = 0; k < 3; k++) {
      const p = t.p[k];
      const key = `${t.g}|${q(p[0])},${q(p[1])},${q(p[2])}`;
      let acc = [0, 0, 0];
      const seen = new Set();
      for (const oi of cornerMap.get(key)) {
        if (seen.has(oi)) continue;
        seen.add(oi);
        const o = tris[oi];
        if (dot(o.n, t.n) >= cosT) acc = add(acc, mul(o.n, o.area2));
      }
      t.vn.push(len(acc) > 1e-12 ? norm(acc) : t.n);
    }
  }

  // 3. AO bake
  const triPos = new Float64Array(tris.length * 9);
  tris.forEach((t, i) => {
    for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) triPos[i * 9 + k * 3 + c] = t.p[k][c];
  });
  const grid = buildGrid(triPos);
  const A = asm.ao;
  const pattern = makeRayPattern(A.rays);
  const aoCache = new Map();
  const aoAt = (p, n) => {
    const key = `${q(p[0])},${q(p[1])},${q(p[2])}|${Math.round(n[0] * 50)},${Math.round(n[1] * 50)},${Math.round(n[2] * 50)}`;
    const hit = aoCache.get(key);
    if (hit !== undefined) return hit;
    const [b1, b2] = basisFrisvad(n);
    const rot = hash2(q(p[0]), q(p[2]) + q(p[1]) * 7, 99) * Math.PI * 2;
    const cr = Math.cos(rot), sr = Math.sin(rot);
    const o = add(p, mul(n, 0.006));
    let occ = 0;
    for (const [lx0, ly0, lz] of pattern) {
      const lx = lx0 * cr - ly0 * sr, ly = lx0 * sr + ly0 * cr;
      const d = norm(add(add(mul(b1, lx), mul(b2, ly)), mul(n, lz)));
      let th = castRay(grid, o, d, A.dist);
      if (A.ground && d[1] < -1e-4) {
        const tg = (o[1] - A.groundY) / -d[1];
        if (tg > 0 && tg < th) th = tg;
      }
      if (th <= A.dist) occ += 1 - th / A.dist;
    }
    occ /= pattern.length;
    let ao = 1 - A.strength * occ;
    if (n[1] < -0.55) ao *= A.soffit;
    ao = clamp(ao, A.min, 1);
    aoCache.set(key, ao);
    return ao;
  };

  // 4. Per-bucket vertex build + dedupe
  const buckets = new Map();
  for (const t of tris) {
    let b = buckets.get(t.key);
    if (!b) {
      b = { key: t.key, verts: [], vmap: new Map(), idx: [], tan: [], bit: [] };
      buckets.set(t.key, b);
    }
    const mat = t.key.split("#")[0];
    const spec = SHARED_MATS[mat];
    if (!spec) throw new Error(`[${asm.name}] material ${mat} not in shared singleton pool`);
    const mpt = t.mpt ?? spec.mpt;
    const vids = [];
    const uvs = [];
    for (let k = 0; k < 3; k++) {
      const p = t.p[k];
      const a = t.auth[k];
      const n = t.vn[k];
      let u, v;
      if (t.uv) {
        u = t.uv[k * 2];
        v = t.uv[k * 2 + 1];
      } else if (t.uvMode === "planarY") {
        u = a[0] / mpt;
        v = a[2] / mpt;
      } else if (t.uvMode === "cyl") {
        // Tubes/lathes: project by face normal but keep continuous along length
        const fn = t.n;
        const ax = Math.abs(fn[0]), ay = Math.abs(fn[1]), az = Math.abs(fn[2]);
        if (ay >= ax && ay >= az) { u = a[0] / mpt; v = a[2] / mpt; }
        else if (ax >= az) { u = a[2] / mpt; v = -a[1] / mpt; }
        else { u = a[0] / mpt; v = -a[1] / mpt; }
      } else {
        const fn = t.n;
        const ax = Math.abs(fn[0]), ay = Math.abs(fn[1]), az = Math.abs(fn[2]);
        if (ay >= ax && ay >= az) { u = a[0] / mpt; v = a[2] / mpt; }
        else if (ax >= az) { u = a[2] / mpt; v = -a[1] / mpt; }
        else { u = a[0] / mpt; v = -a[1] / mpt; }
      }
      const ao = t.noAo ? 1 : aoAt(p, n);
      const c = t.c[k].map((x) => clamp(x * ao, 0, 1));
      const vk = `${q(p[0])},${q(p[1])},${q(p[2])}|${Math.round(n[0] * 1000)},${Math.round(n[1] * 1000)},${Math.round(n[2] * 1000)}|${Math.round(u * 4096)},${Math.round(v * 4096)}|${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)}`;
      let vi = b.vmap.get(vk);
      if (vi === undefined) {
        vi = b.verts.length;
        b.verts.push({ p, n, u, v, c });
        b.vmap.set(vk, vi);
        b.tan.push([0, 0, 0]);
        b.bit.push([0, 0, 0]);
      }
      vids.push(vi);
      uvs.push([u, v]);
    }
    b.idx.push(vids[0], vids[1], vids[2]);
    // Tangent accumulation (dP/du, dP/dv)
    const e1 = sub(t.p[1], t.p[0]), e2 = sub(t.p[2], t.p[0]);
    const du1 = uvs[1][0] - uvs[0][0], dv1 = uvs[1][1] - uvs[0][1];
    const du2 = uvs[2][0] - uvs[0][0], dv2 = uvs[2][1] - uvs[0][1];
    const den = du1 * dv2 - du2 * dv1;
    if (Math.abs(den) > 1e-14) {
      const r = 1 / den;
      const sdir = mul(sub(mul(e1, dv2), mul(e2, dv1)), r);
      const tdir = mul(sub(mul(e2, du1), mul(e1, du2)), r);
      for (const vi of vids) {
        b.tan[vi] = add(b.tan[vi], sdir);
        b.bit[vi] = add(b.bit[vi], tdir);
      }
    }
  }

  // 5. glTF binary packing
  const binChunks = [];
  let byteOffset = 0;
  const bufferViews = [];
  const accessors = [];
  const pushChunk = (typed, target) => {
    const raw = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
    const pad = (4 - (raw.length % 4)) % 4;
    const bv = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset, byteLength: raw.length, target });
    binChunks.push(raw);
    if (pad) binChunks.push(Buffer.alloc(pad));
    byteOffset += raw.length + pad;
    return bv;
  };
  const matNames = [];
  const matIndex = new Map();
  const nodes = [{ name: asm.name, children: [] }];
  const meshes = [];
  let totalVerts = 0, totalTris = 0;
  const prims = [];
  const sortedKeys = [...buckets.keys()].sort();
  for (const key of sortedKeys) {
    const b = buckets.get(key);
    const vc = b.verts.length;
    if (vc === 0) continue;
    const mat = key.split("#")[0];
    const tag = key.includes("#") ? key.split("#")[1] : "";
    if (!ALLOWED.has(mat)) throw new Error(`Disallowed material ${mat}`);
    if (!matIndex.has(mat)) {
      matIndex.set(mat, matNames.length);
      matNames.push(mat);
    }
    const pos = new Float32Array(vc * 3), nor = new Float32Array(vc * 3), tan = new Float32Array(vc * 4);
    const uv = new Float32Array(vc * 2), col = new Float32Array(vc * 3);
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    b.verts.forEach((v, i) => {
      for (let k = 0; k < 3; k++) {
        pos[i * 3 + k] = v.p[k];
        nor[i * 3 + k] = v.n[k];
        col[i * 3 + k] = v.c[k];
        mn[k] = Math.min(mn[k], v.p[k]);
        mx[k] = Math.max(mx[k], v.p[k]);
      }
      uv[i * 2] = v.u;
      uv[i * 2 + 1] = v.v;
      // Gram-Schmidt tangent; w so that cross(N,T)*w == image-up == -dP/dv (invertY=false UVs)
      const n = v.n;
      let tt = b.tan[i];
      tt = sub(tt, mul(n, dot(n, tt)));
      if (len(tt) < 1e-9) {
        const ref = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
        tt = cross(ref, n);
      }
      tt = norm(tt);
      const w = dot(cross(n, tt), mul(b.bit[i], -1)) < 0 ? -1 : 1;
      tan[i * 4] = tt[0];
      tan[i * 4 + 1] = tt[1];
      tan[i * 4 + 2] = tt[2];
      tan[i * 4 + 3] = w;
    });
    const useU32 = vc > 65535;
    const idx = useU32 ? new Uint32Array(b.idx) : new Uint16Array(b.idx);
    const aPos = accessors.push({ bufferView: pushChunk(pos, 34962), componentType: 5126, count: vc, type: "VEC3", min: mn, max: mx }) - 1;
    const aNor = accessors.push({ bufferView: pushChunk(nor, 34962), componentType: 5126, count: vc, type: "VEC3" }) - 1;
    const aTan = accessors.push({ bufferView: pushChunk(tan, 34962), componentType: 5126, count: vc, type: "VEC4" }) - 1;
    const aUv = accessors.push({ bufferView: pushChunk(uv, 34962), componentType: 5126, count: vc, type: "VEC2" }) - 1;
    const aCol = accessors.push({ bufferView: pushChunk(col, 34962), componentType: 5126, count: vc, type: "VEC3" }) - 1;
    const aIdx = accessors.push({ bufferView: pushChunk(idx, 34963), componentType: useU32 ? 5125 : 5123, count: idx.length, type: "SCALAR" }) - 1;
    const meshIdx = meshes.push({
      name: `${asm.name}_${mat}${tag ? "_" + tag : ""}_mesh`,
      primitives: [{
        attributes: { POSITION: aPos, NORMAL: aNor, TANGENT: aTan, TEXCOORD_0: aUv, COLOR_0: aCol },
        indices: aIdx,
        material: matIndex.get(mat),
      }],
    }) - 1;
    const nodeIdx = nodes.push({ name: `${asm.name}_${mat}${tag ? "_" + tag : ""}`, mesh: meshIdx }) - 1;
    nodes[0].children.push(nodeIdx);
    totalVerts += vc;
    totalTris += b.idx.length / 3;
    prims.push({ material: mat, tag, verts: vc, tris: b.idx.length / 3 });
  }
  const materials = matNames.map((m) => {
    const s = SHARED_MATS[m];
    const out = {
      name: m,
      pbrMetallicRoughness: { baseColorFactor: [...s.base, s.alpha ?? 1], metallicFactor: s.metal, roughnessFactor: s.rough },
      extras: { tts_sharedSingleton: m },
    };
    if (s.alpha !== undefined) out.alphaMode = "BLEND";
    if (s.emissive) out.emissiveFactor = s.emissive;
    return out;
  });
  const gltf = {
    asset: { version: "2.0", generator: "tts-v20-wp2-arch-compiler (pure-node, deterministic)" },
    scene: 0,
    scenes: [{ name: `${asm.name}_scene`, nodes: [0] }],
    nodes,
    meshes,
    materials,
    bufferViews,
    accessors,
    buffers: [{ byteLength: byteOffset }],
    extras: { tts: { tris: totalTris, verts: totalVerts, sharedMaterials: matNames, ...asm.meta } },
  };
  let jsonBuf = Buffer.from(JSON.stringify(gltf), "utf8");
  const jPad = (4 - (jsonBuf.length % 4)) % 4;
  if (jPad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jPad, 0x20)]);
  const binBuf = Buffer.concat(binChunks);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonBuf.length + 8 + binBuf.length, 8);
  const jh = Buffer.alloc(8);
  jh.writeUInt32LE(jsonBuf.length, 0);
  jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8);
  bh.writeUInt32LE(binBuf.length, 0);
  bh.writeUInt32LE(0x004e4942, 4);
  const file = resolve(OUT_DIR, `${asm.name}.glb`);
  writeFileSync(file, Buffer.concat([header, jh, jsonBuf, bh, binBuf]));
  const bytes = statSync(file).size;
  return { name: asm.name, file, bytes, tris: totalTris, verts: totalVerts, materials: matNames, prims, ms: Date.now() - t0 };
}

// ===========================================================================
// Shared profiles & palette
// ===========================================================================
const CW = "pbrV2_concreteWall";
const CP = "pbrV2_concretePier";
const CR = "pbrV2_corrugatedRoof";
const BF = "pbrV2_buildingFacade";
const WS = "pbrV2_weatheredSteel";
const GS = "pbrV2_grassSlope";
const RK = "pbrV2_rockCliff";
const GV = "pbrV2_gravelShoulder";
const GL = "pbrV2_glassRefl";
const VP = "pbrV2_vertexPaint";
const VM = "pbrV2_vertexMetal";
const VE = "pbrV2_vertexEmissive";

const PAL = {
  concLight: hex("#E9EBEC"),
  concMid: hex("#D3D5D6"),
  concWarm: hex("#DCD4C6"),
  plinth: hex("#B9BBBB"),
  steelDark: hex("#3B424A"),
  steelMid: hex("#6B737B"),
  galv: hex("#A8AFB5"),
  stainless: hex("#D6DBDF"),
  pvc: hex("#A1AAB0"),
  yellow: hex("#F2C21B"),
  black: hex("#17191C"),
  rubber: hex("#1C1D1F"),
  white: hex("#F2F4F5"),
  acBody: hex("#ECEBE4"),
  timber: hex("#8A5E39"),
  timberDark: hex("#5E3E24"),
  stucco: hex("#EADCC0"),
  terracotta: hex("#C0603F"),
  rice: hex("#B07A18"),
  riceLight: hex("#E5B33E"),
  tarp: hex("#2F7040"),
  hullOrange: hex("#C8461A"),
  hullWhite: hex("#F4F6F7"),
  bootBlack: hex("#202326"),
  deck: hex("#6D7A6A"),
  lampWarm: hex("#FFD58A"),
  ledGreen: hex("#3CF08A"),
  ledAmber: hex("#FFB21E"),
  ledRed: hex("#FF3B30"),
};

const IPROF = (w, h, tf, tw) => [
  [-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, -h / 2 + tf], [tw / 2, -h / 2 + tf],
  [tw / 2, h / 2 - tf], [w / 2, h / 2 - tf], [w / 2, h / 2], [-w / 2, h / 2],
  [-w / 2, h / 2 - tf], [-tw / 2, h / 2 - tf], [-tw / 2, -h / 2 + tf], [-w / 2, -h / 2 + tf],
];
const CPROF = (w, h, t) => [
  [0, 0], [w, 0], [w, t], [t, t], [t, h - t], [w, h - t], [w, h], [0, h],
];
const UPROF = (w, h, t) => [
  [-w / 2, 0], [w / 2, 0], [w / 2, h], [w / 2 - t, h], [w / 2 - t, t], [-w / 2 + t, t], [-w / 2 + t, h], [-w / 2, h],
];

function iBeamZ(asm, key, x, y, z0, z1, w, h, o = {}) {
  const prof = IPROF(w, h, o.tf ?? 0.012, o.tw ?? 0.008);
  asm.at(T(x, y, 0), () => extrude(asm, key, prof, z0, z1, { capTris: earClip(prof), col: o.col, smooth: 25 }));
}

/** Pipe bollard with base plate, 4 bolts, yellow/black bands & rounded dome cap. */
function pipeBollard(asm, x, z, o = {}) {
  const r = o.r ?? 0.07;
  const h = o.h ?? 1.0;
  asm.at(T(x, 0, z), () => {
    boxAt(asm, VM, -0.13, 0, -0.13, 0.13, 0.02, 0.13, { bevel: 0.006, segs: 1, col: PAL.galv, skip: { ny: true } });
    for (const dx of [-0.09, 0.09]) {
      for (const dz of [-0.09, 0.09]) {
        asm.at(T(dx, 0, dz), () => cylinder(asm, VM, 0.014, 0.02, 0.045, 6, { col: PAL.steelMid, capBottom: false }));
      }
    }
    const g = asm.group(60);
    const bands = [[0.02, h * 0.56, PAL.yellow], [h * 0.56, h * 0.76, PAL.black], [h * 0.76, h, PAL.yellow]];
    for (const [y0, y1, c] of bands) {
      lathe(asm, VP, [[r, y0], [r, y1]], 12, { col: c, g });
    }
    lathe(asm, VP, domeProfile(r, h, r * 0.75, 2), 12, { col: PAL.yellow, g });
  });
}

// ===========================================================================
// 1. carrier_depot_bay.glb
// ===========================================================================
function buildCarrierDepot() {
  const a = new Asm("carrier_depot_bay", {
    ao: { dist: 2.4, strength: 1.35, soffit: 0.66 },
    meta: { signCenterLocal: [0, 6.86, 2.86], signSize: [7.6, 2.11], frontFacing: "+Z" },
  });
  const TINT = `${VP}#tint`;
  const cs = { bevel: 0.035 };
  // Plinth & hall body
  boxAt(a, CW, -4.12, 0, -9.15, 4.12, 0.35, 0.12, { ...cs, segs: 1, col: PAL.plinth, skip: { ny: true } });
  boxAt(a, CW, -3.85, 0.35, -8.85, 3.85, 5.0, -0.3, { ...cs, segs: 1, col: PAL.concLight, skip: { ny: true } });
  // Front frame: piers + lintel (shutter recess 0.22 m)
  boxAt(a, CW, -4.0, 0.35, -0.34, -2.44, 5.0, 0.0, { ...cs, segs: 2, col: PAL.concLight, skip: { ny: true } });
  boxAt(a, CW, 2.44, 0.35, -0.34, 4.0, 5.0, 0.0, { ...cs, segs: 2, col: PAL.concLight, skip: { ny: true } });
  boxAt(a, CW, -2.44, 3.68, -0.34, 2.44, 5.0, 0.0, { ...cs, segs: 1, col: PAL.concLight });
  // 0.45 m RC corner columns (35 mm chamfer, 2 segments)
  for (const sx of [-1, 1]) {
    boxAt(a, CW, sx * 3.85 - 0.225, 0.35, -0.3, sx * 3.85 + 0.225, 5.2, 0.15, { ...cs, segs: 2, col: PAL.concMid, skip: { ny: true } });
    boxAt(a, CW, sx * 3.85 - 0.225, 0.35, -9.0, sx * 3.85 + 0.225, 5.2, -8.55, { ...cs, segs: 1, col: PAL.concMid, skip: { ny: true } });
  }
  // Parapet cap + carrier trim stripe above canopy
  boxAt(a, CW, -4.16, 5.0, -9.12, 4.16, 5.3, 0.2, { ...cs, segs: 1, col: PAL.concMid });
  boxAt(a, TINT, -4.03, 4.8, 0.0, 4.03, 4.98, 0.05, { bevel: 0.012, segs: 1, col: PAL.white });

  // Recessed corrugated roller shutter: horizontal V-grooves (pitch 0.10 m)
  {
    const prof = [];
    const y0 = 0.35, y1 = 3.62;
    const n = Math.round((y1 - y0) / 0.05);
    for (let i = 0; i <= n; i++) {
      const y = y0 + ((y1 - y0) * i) / n;
      prof.push([i % 2 === 0 ? 0 : -0.022, y]);
    }
    // Open zig-zag profile [y, z] (descending y => +Z facing) extruded along X
    const pts = prof.map(([zz, y]) => [y, zz]).reverse();
    a.at(mmul(T(0, 0, -0.22), PERM_YZX), () => {
      extrude(a, VM, pts, -2.42, 2.42, { closed: false, col: PAL.galv, smooth: 48 });
    });
    // Bottom bar + rubber seal
    boxAt(a, VM, -2.42, 0.35, -0.27, 2.42, 0.45, -0.17, { bevel: 0.01, segs: 1, col: PAL.steelMid });
    // U-channel guide tracks
    for (const sx of [-1, 1]) {
      const prof2 = UPROF(0.1, 0.08, 0.012);
      a.at(mmul(T(sx * 2.43, 0.35, -0.22), mmul(Rx(-Math.PI / 2), Rz(sx > 0 ? Math.PI / 2 : -Math.PI / 2))), () =>
        extrude(a, VM, prof2, 0, 3.3, { capTris: earClip(prof2), col: PAL.steelDark, smooth: 25 }),
      );
    }
    // Shutter coil header box
    boxAt(a, VM, -2.55, 3.6, -0.3, 2.55, 3.98, 0.1, { bevel: 0.02, segs: 1, col: PAL.galv });
  }
  // Rubber dock bumpers
  for (const sx of [-1, 1]) {
    boxAt(a, VP, sx * 2.62 - 0.13, 0.38, 0.0, sx * 2.62 + 0.13, 0.86, 0.14, { bevel: 0.02, segs: 1, col: PAL.rubber });
  }

  // Open steel-truss cantilevered canopy: I-beam rafters, C-purlins, trapezoidal sheets
  const tilt = Math.atan2(0.14, 3.05);
  a.at(mmul(T(0, 4.35, 0.0), Rx(tilt)), () => {
    for (const x of [-3.95, -1.98, 0, 1.98, 3.95]) iBeamZ(a, VM, x, 0.1, -0.34, 3.0, 0.1, 0.2, { col: PAL.steelDark });
    const cprof = CPROF(0.05, 0.12, 0.007);
    for (const z of [0.25, 1.15, 2.05, 2.85]) {
      a.at(mmul(T(0, 0.2, z), Ry(Math.PI / 2)), () => extrude(a, VM, cprof, -4.12, 4.12, { capTris: earClip(cprof), col: PAL.steelMid, smooth: 25 }));
    }
    // Trapezoidal corrugated roof sheet (pitch 0.25 m), double sided
    const prof = [];
    const x0 = -4.2, x1 = 4.2;
    const P = 0.25;
    for (let x = x0; x < x1 - 1e-6; x += P) {
      prof.push([x, 0], [x + 0.07, 0.035], [x + 0.125, 0.035], [x + 0.195, 0]);
    }
    prof.push([x1, 0]);
    a.at(mmul(T(0, 0.32, 0), Ry(0)), () => {
      // profile (x,y) extruded along z
      extrude(a, CR, prof, -0.3, 3.08, { closed: false, doubleSided: true, mpt: 2.5, smooth: 40, col: hex("#DADDE0") });
    });
    // Front box gutter + carrier fascia board
    boxAt(a, VM, -4.24, 0.06, 2.92, 4.24, 0.1, 3.1, { col: PAL.galv });
    boxAt(a, VM, -4.24, 0.06, 2.92, 4.24, 0.3, 2.95, { col: PAL.galv });
    boxAt(a, TINT, -4.28, 0.02, 3.08, 4.28, 0.5, 3.15, { bevel: 0.012, segs: 1, col: PAL.white });
  });
  // Ø100 mm PVC downspouts with wall straps
  for (const sx of [-1, 1]) {
    const x = sx * 4.14;
    const path = [[x, 4.43, 3.0], [x, 4.28, 3.0], [x, 4.12, 0.5], [x, 3.95, 0.32], [x, 0.6, 0.32], [x, 0.44, 0.45], [x, 0.36, 0.6]];
    tube(a, VP, path, 0.05, 10, { col: PAL.pvc, caps: true });
    for (const y of [1.3, 2.5, 3.5]) {
      boxAt(a, VM, x - 0.065, y - 0.02, 0.15, x + 0.065, y + 0.02, 0.385, { col: PAL.steelMid });
    }
  }
  // Two wall-mounted split-AC condensers on L-brackets with louvered fan grilles
  for (const [sx, y] of [[-1, 2.5], [1, 2.95]]) {
    const x = sx * 3.12;
    boxAt(a, VP, x - 0.42, y, 0.04, x + 0.42, y + 0.58, 0.34, { bevel: 0.02, segs: 1, col: PAL.acBody });
    a.at(mmul(T(x - 0.1, y + 0.29, 0.34), Rx(Math.PI / 2)), () => {
      lathe(a, VM, [[0.2, 0], [0.2, 0.012], [0.0, 0.012]], 16, { col: PAL.steelDark });
    });
    for (let k = 0; k < 5; k++) {
      const ly = y + 0.13 + k * 0.08;
      a.at(mmul(T(x - 0.1, ly, 0.365), Rx(-0.5)), () => box(a, VP, 0.36, 0.012, 0.03, { col: hex("#C9C9C2") }));
    }
    boxAt(a, VP, x + 0.2, y + 0.08, 0.34, x + 0.36, y + 0.5, 0.355, { col: hex("#D5D4CC") });
    for (const dx of [-0.3, 0.3]) {
      beam(a, VM, [x + dx, y - 0.025, 0.0], [x + dx, y - 0.025, 0.4], 0.035, 0.035, { col: PAL.steelMid });
      beam(a, VM, [x + dx, y - 0.4, 0.0], [x + dx, y - 0.04, 0.37], 0.03, 0.03, { col: PAL.steelMid });
    }
  }
  // Four bolted yellow/black pipe bollards (Ø140 mm, rounded caps)
  for (const x of [-3.32, -2.72, 2.72, 3.32]) pipeBollard(a, x, 0.78);

  // Angled steel truss frame behind the carrier signboard
  const zf = 2.7;
  const yb = 4.62, yt = 7.86;
  for (const x of [-3.45, -1.15, 1.15, 3.45]) {
    beam(a, VM, [x, yb, zf], [x, yt, zf], 0.07, 0.07, { col: PAL.steelDark });
    beam(a, VM, [x, yt - 0.05, zf - 0.04], [x, yb + 0.05, 0.75], 0.055, 0.055, { col: PAL.steelDark });
  }
  for (const y of [5.9, 7.8]) beam(a, VM, [-3.6, y, zf], [3.6, y, zf], 0.07, 0.07, { col: PAL.steelDark });
  const xs = [-3.45, -1.15, 1.15, 3.45];
  for (let i = 0; i < xs.length - 1; i++) {
    beam(a, VM, [xs[i], yb + 0.1, zf], [xs[i + 1], 5.85, zf], 0.045, 0.045, { col: PAL.steelMid });
    beam(a, VM, [xs[i + 1], yb + 0.1, zf], [xs[i], 5.85, zf], 0.045, 0.045, { col: PAL.steelMid });
  }
  return a;
}

// ===========================================================================
// 2. taiwan_shophouse_qilou.glb  (3-story 透天厝 with 騎樓 arcade)
// ===========================================================================
function buildQilou() {
  const a = new Asm("taiwan_shophouse_qilou", {
    ao: { dist: 2.6, strength: 1.3, soffit: 0.6 },
    meta: { bayWidth: 4.6, depth: 12, height: 11.05, frontFacing: "+Z" },
  });
  const FAC = `${BF}#tint`;
  const SIGN = `${VP}#tint2`;
  const hw = 2.3;
  const cream = hex("#ECE4D4");
  const ledge = hex("#D9D2C4");
  // Arcade floor slab with 0.15 m sidewalk step curb
  boxAt(a, CP, -hw, 0, -3.05, hw, 0.15, 0.28, { bevel: 0.02, segs: 1, col: hex("#C9C2B6"), skip: { ny: true } });
  // Beveled square arcade pillars (party-wall halves) + tile skirting
  for (const sx of [-1, 1]) {
    const x0 = sx < 0 ? -hw : hw - 0.25, x1 = sx < 0 ? -hw + 0.25 : hw;
    boxAt(a, CW, x0, 0.15, -0.5, x1, 3.62, 0.0, { bevel: 0.035, segs: 2, col: cream, skip: { ny: true } });
    boxAt(a, CW, x0 - 0.01, 0.15, -0.51, x1 + 0.01, 0.5, 0.01, { bevel: 0.015, segs: 1, col: hex("#7F776C"), skip: { ny: true } });
  }
  // Coffered arcade soffit + beams
  a.at(T(0, 3.6, 0), () => a.quad(CW, [-hw, 0, -3.0], [hw, 0, -3.0], [hw, 0, 0], [-hw, 0, 0], cream, a.group(10)));
  boxAt(a, CW, -hw, 3.12, -0.52, hw, 3.6, 0.02, { bevel: 0.035, segs: 1, col: cream });
  for (const z of [-1.55, -3.0]) boxAt(a, CW, -hw, 3.3, z - 0.14, hw, 3.6, z + 0.14, { bevel: 0.02, segs: 1, col: cream });
  for (const sx of [-1, 1]) boxAt(a, CW, sx * 2.12 - 0.12, 3.32, -3.0, sx * 2.12 + 0.12, 3.6, -0.5, { bevel: 0.02, segs: 1, col: cream });
  for (const x of [-1.0, 1.0]) boxAt(a, VE, x - 0.28, 3.55, -2.35, x + 0.28, 3.6, -2.15, { col: PAL.lampWarm, noAo: true });

  // Storefront wall at z = -3.0 with recessed glass + half-down roller shutter
  a.at(T(0, 0, -3.0), () => {
    const g = a.group(10);
    rectZ(a, CW, -hw, -1.8, 0.15, 3.6, cream, g);
    rectZ(a, CW, 1.8, hw, 0.15, 3.6, cream, g);
    rectZ(a, CW, -1.8, 1.8, 2.9, 3.6, cream, g);
  });
  // Reveals
  {
    const g = a.group(10);
    qf(a, CW, [-1.8, 0.15, -3.0], [-1.8, 2.9, -3.0], [-1.8, 2.9, -3.3], [-1.8, 0.15, -3.3], [1, 0, 0], cream, g);
    qf(a, CW, [1.8, 0.15, -3.3], [1.8, 2.9, -3.3], [1.8, 2.9, -3.0], [1.8, 0.15, -3.0], [-1, 0, 0], cream, g);
    qf(a, CW, [-1.8, 2.9, -3.0], [1.8, 2.9, -3.0], [1.8, 2.9, -3.3], [-1.8, 2.9, -3.3], [0, -1, 0], cream, g);
  }
  boxAt(a, SIGN, -1.95, 2.96, -3.0, 1.95, 3.48, -2.92, { bevel: 0.012, segs: 1, col: PAL.white });
  a.at(T(0, 0, -3.26), () => rectZ(a, GL, -1.8, 1.8, 0.15, 2.9, WHITE, a.group(5), { noAo: true }));
  for (const x of [-1.76, -0.62, 0.62, 1.76]) boxAt(a, VM, x - 0.035, 0.15, -3.29, x + 0.035, 2.9, -3.21, { col: PAL.galv });
  boxAt(a, VM, -1.8, 2.26, -3.29, 1.8, 2.32, -3.21, { col: PAL.galv });
  boxAt(a, VM, -1.8, 0.15, -3.29, 1.8, 0.24, -3.21, { col: PAL.galv });
  {
    const prof = [];
    const n = 12;
    for (let i = 0; i <= n; i++) prof.push([2.88 - (i * 0.62) / n, i % 2 === 0 ? 0 : 0.018]);
    a.at(mmul(T(0, 0, -3.12), PERM_YZX), () =>
      extrude(a, VM, prof, -1.78, 1.78, { closed: false, col: PAL.galv, smooth: 48 }),
    );
  }
  a.at(T(0, 0, -5.2), () => rectZ(a, VP, -2.2, 2.2, 0.15, 3.5, hex("#3B342D"), a.group(10)));
  boxAt(a, VP, -1.6, 0.15, -5.15, -0.4, 1.6, -4.7, { col: hex("#6E5A44") });
  boxAt(a, VP, 0.5, 0.15, -5.15, 1.7, 1.2, -4.75, { col: hex("#8A6A4A") });

  // Building body (party-wall gable ends show at row ends)
  boxAt(a, CW, -hw, 3.6, -12.0, hw, 10.0, -0.06, { col: hex("#CFC9BE"), skip: { pz: true } });
  boxAt(a, CW, -hw, 0.15, -12.0, hw, 3.6, -3.3, { col: hex("#CFC9BE"), skip: { pz: true, ny: true } });

  // Upper floors: tile cladding, ledges, windows, 鐵窗 stainless cages with polycarbonate hoods
  for (const y0 of [3.6, 6.8]) {
    boxAt(a, CW, -hw, y0 - 0.1, -0.06, hw, y0 + 0.18, 0.12, { bevel: 0.02, segs: 1, col: ledge });
    a.at(T(0, 0, 0), () => {
      const g = a.group(10);
      facadeRect(a, FAC, -hw, -1.3, y0 + 0.18, y0 + 3.1, WHITE, g);
      facadeRect(a, FAC, 1.3, hw, y0 + 0.18, y0 + 3.1, WHITE, g);
      facadeRect(a, FAC, -1.3, 1.3, y0 + 0.18, y0 + 0.95, WHITE, g);
      facadeRect(a, FAC, -1.3, 1.3, y0 + 2.55, y0 + 3.1, WHITE, g);
    });
    const ys = y0 + 0.95, yh = y0 + 2.55;
    const g = a.group(10);
    qf(a, CW, [-1.3, ys, 0], [-1.3, yh, 0], [-1.3, yh, -0.2], [-1.3, ys, -0.2], [1, 0, 0], cream, g);
    qf(a, CW, [1.3, ys, -0.2], [1.3, yh, -0.2], [1.3, yh, 0], [1.3, ys, 0], [-1, 0, 0], cream, g);
    qf(a, CW, [-1.3, yh, 0], [1.3, yh, 0], [1.3, yh, -0.2], [-1.3, yh, -0.2], [0, -1, 0], cream, g);
    qf(a, CW, [-1.3, ys, -0.2], [1.3, ys, -0.2], [1.3, ys, 0], [-1.3, ys, 0], [0, 1, 0], cream, g);
    boxAt(a, CW, -1.42, ys - 0.08, -0.04, 1.42, ys, 0.1, { bevel: 0.015, segs: 1, col: ledge });
    a.at(T(0, 0, -0.16), () => rectZ(a, GL, -1.26, 1.26, ys + 0.02, yh - 0.02, WHITE, a.group(5), { noAo: true }));
    a.at(T(0, 0, -0.9), () => rectZ(a, VP, -1.3, 1.3, ys, yh, hex("#2C2E31"), a.group(5)));
    for (const x of [-1.27, 0, 1.27]) boxAt(a, VM, x - 0.03, ys, -0.19, x + 0.03, yh, -0.13, { col: PAL.galv });
    boxAt(a, VM, -1.3, yh - 0.05, -0.19, 1.3, yh, -0.13, { col: PAL.galv });
    boxAt(a, VM, -1.3, ys, -0.19, 1.3, ys + 0.05, -0.13, { col: PAL.galv });
    // 鐵窗 cage (0.45 m projection)
    const cy0 = ys - 0.12, cy1 = yh + 0.18, cz = 0.45, cx = 1.44;
    const st = PAL.stainless;
    for (const y of [cy0, cy1, (cy0 + cy1) / 2]) {
      boxAt(a, VM, -cx, y - 0.018, cz - 0.018, cx, y + 0.018, cz + 0.018, { col: st });
    }
    for (const y of [cy0, cy1]) {
      for (const sx of [-1, 1]) boxAt(a, VM, sx * cx - 0.018, y - 0.018, 0.0, sx * cx + 0.018, y + 0.018, cz, { col: st });
    }
    const nb = 22;
    for (let i = 0; i <= nb; i++) {
      const x = -cx + (2 * cx * i) / nb;
      boxAt(a, VM, x - 0.009, cy0, cz - 0.009, x + 0.009, cy1, cz + 0.009, { col: st, skip: { py: true, ny: true } });
    }
    for (const sx of [-1, 1]) {
      for (const z of [0.15, 0.3]) boxAt(a, VM, sx * cx - 0.009, cy0, z - 0.009, sx * cx + 0.009, cy1, z + 0.009, { col: st, skip: { py: true, ny: true } });
    }
    // Sloped corrugated polycarbonate hood
    const hood = [];
    for (let x = -1.55; x < 1.55 - 1e-6; x += 0.2) hood.push([x, 0], [x + 0.05, 0.02], [x + 0.1, 0.02], [x + 0.15, 0]);
    hood.push([1.55, 0]);
    const htilt = Math.atan2(0.24, 0.6);
    a.at(mmul(T(0, cy1 + 0.36, 0.0), Rx(htilt)), () =>
      extrude(a, VP, hood, 0.0, 0.62, { closed: false, doubleSided: true, col: hex("#C9DECF"), smooth: 45 }),
    );
    for (const sx of [-1, 1]) beam(a, VM, [sx * 1.44, cy1, 0.45], [sx * 1.44, cy1 + 0.38, 0.0], 0.025, 0.025, { col: st });
  }
  // Roof parapet, cap, side parapets, stair tower
  boxAt(a, CW, -hw, 10.0, -0.22, hw, 10.95, 0.08, { bevel: 0.02, segs: 1, col: hex("#E4DDD0") });
  boxAt(a, CW, -hw - 0.04, 10.95, -0.3, hw + 0.04, 11.06, 0.14, { bevel: 0.02, segs: 1, col: ledge });
  for (const sx of [-1, 1]) boxAt(a, CW, sx * hw - (sx > 0 ? 0.12 : 0), 10.0, -12.0, sx * hw + (sx < 0 ? 0.12 : 0), 10.6, -0.22, { col: hex("#D8D2C6"), skip: { ny: true } });
  boxAt(a, CW, -2.1, 10.0, -9.6, -0.3, 12.5, -6.6, { bevel: 0.035, segs: 1, col: hex("#DAD4C8"), skip: { ny: true } });
  boxAt(a, VM, -1.6, 10.0, -6.62, -0.8, 12.05, -6.56, { col: hex("#7A6E5E") });
  boxAt(a, CW, -2.25, 12.5, -9.75, -0.15, 12.62, -6.45, { bevel: 0.02, segs: 1, col: ledge });
  // Cylindrical stainless water tower (水塔) on galvanised stand
  a.at(T(0.95, 10.0, -4.6), () => {
    for (const dx of [-0.42, 0.42]) {
      for (const dz of [-0.42, 0.42]) beam(a, VM, [dx, 0, dz], [dx * 0.9, 0.92, dz * 0.9], 0.05, 0.05, { col: PAL.galv });
    }
    boxAt(a, VM, -0.5, 0.9, -0.5, 0.5, 0.96, 0.5, { bevel: 0.01, segs: 1, col: PAL.galv });
    const g = a.group(55);
    lathe(a, VM, [[0.5, 0.96], [0.56, 1.02], [0.56, 2.12]], 16, { col: PAL.stainless, g });
    lathe(a, VM, domeProfile(0.56, 2.12, 0.2, 3), 16, { col: PAL.stainless, g });
    for (const y of [1.35, 1.75]) lathe(a, VM, [[0.575, y], [0.575, y + 0.05]], 16, { col: hex("#B9BFC4") });
    tube(a, VM, [[0.3, 1.1, 0.4], [0.3, 0.5, 0.75], [0.3, 0.02, 0.75]], 0.03, 6, { col: PAL.galv });
  });
  // Projecting vertical shop signboard (tint per instance) + brackets
  boxAt(a, SIGN, 1.92, 4.1, 0.14, 2.06, 7.3, 1.0, { bevel: 0.02, segs: 1, col: PAL.white });
  for (const y of [4.4, 7.0]) beam(a, VM, [1.99, y, 0.0], [1.99, y, 0.2], 0.04, 0.04, { col: PAL.steelMid });
  // AC condenser on 3F
  boxAt(a, VP, -2.18, 7.05, 0.04, -1.56, 7.5, 0.34, { bevel: 0.018, segs: 1, col: PAL.acBody });
  a.at(mmul(T(-1.92, 7.27, 0.34), Rx(Math.PI / 2)), () => lathe(a, VM, [[0.15, 0], [0.15, 0.01], [0, 0.01]], 14, { col: PAL.steelDark }));
  return a;
}

const smooth01 = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Permutation frame: local X->world Z, local Y->world Y, local Z->world X (det -1, handled). */
const PERM_ZYX = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0];

// ===========================================================================
// 3. fugang_island_ferry.glb  (lofted tapered hull, raked 32° stem, rounded transom)
// ===========================================================================
function buildFerry() {
  const a = new Asm("fugang_island_ferry", {
    ao: { dist: 2.0, strength: 1.15, ground: false, soffit: 0.72 },
    meta: { lengthM: 24.4, beamM: 6.6, waterlineY: 0, pierSide: "+X", bow: "+Z" },
  });
  const Z0 = -11.6, Z1 = 11.2, B2 = 3.3, KEEL = -1.25;
  const rake = Math.tan((32 * Math.PI) / 180);
  const deckY = (s) => 1.5 + 0.16 * s;
  const bulH = (s) => 0.14 + 0.95 * smooth01(0.62, 1.0, s);
  const hbAt = (s) => {
    if (s < 0.5) return B2 * (0.9 + 0.1 * smooth01(0, 0.22, s));
    const t = (s - 0.5) / 0.5;
    return B2 * Math.pow(Math.max(0, 1 - t * t), 0.6);
  };
  const keelY = (s) => KEEL + 0.85 * smooth01(0.72, 1.0, s);
  const NS = 18;
  const sections = [];
  for (let i = 0; i <= NS; i++) {
    const s = i / NS;
    const hb = Math.max(hbAt(s), 0.012);
    const zc = lerp(Z0, Z1, s);
    const ky = keelY(s);
    const sheer = deckY(s) + bulH(s);
    const flare = 1 + 0.14 * smooth01(0.6, 1.0, s);
    const bowW = smooth01(0.7, 1.0, s);
    // half profile: keel, bottom, chine, waterline, boot-top, sheer
    const prof = [
      [0, ky],
      [hb * 0.45, ky + 0.16],
      [hb * 0.9, Math.min(-0.42, ky + 0.5)],
      [hb * 0.975, 0.0],
      [hb * 0.99, 0.25],
      [hb * flare, sheer],
    ];
    const pts = prof.map(([x, y]) => {
      let z = zc + (y - ky) * rake * bowW;
      if (s < 0.08) z -= (1 - (x / B2) ** 2) * 0.45 * (1 - s / 0.08); // rounded transom
      return [x, y, z];
    });
    sections.push({ s, pts, hb, zc, sheer, deck: deckY(s) });
  }
  // WP20.5c-1: Weathered marine painted-steel off-white (<=0.78), dark-red anti-fouling lower hull + charcoal boot-top stripe
  const hullRed = hex("#8A2B24");
  const hullWhiteW = hex("#C8D0D3");
  const hullDarkW = hex("#B0B9BD");
  const bootCharcoal = hex("#22282E");
  const bandCol = [hullRed, hullRed, hullRed, bootCharcoal, hullWhiteW];
  const gHull = a.group(38);
  for (const sx of [1, -1]) {
    for (let i = 0; i < NS; i++) {
      const A = sections[i].pts, Bp = sections[i + 1].pts;
      // Subtle alternating steel-plate seam weathering along hull flank
      const plateCol = i % 3 === 0 ? hullDarkW : hullWhiteW;
      for (let k = 0; k < 5; k++) {
        const p = (v) => [v[0] * sx, v[1], v[2]];
        const a0 = p(A[k]), a1 = p(A[k + 1]), b1 = p(Bp[k + 1]), b0 = p(Bp[k]);
        const mid = mul(add(add(a0, a1), add(b0, b1)), 0.25);
        const col = k === 4 ? plateCol : bandCol[k];
        qf(a, VP, a0, b0, b1, a1, [sx, mid[1] < -0.6 ? -0.8 : 0, 0], col, gHull);
      }
    }
  }
  // Transom (stern cap — clean horizontal band quads matching side hull, ZERO diagonal earClip slashes!)
  {
    const st = sections[0].pts;
    const g = a.group(30);
    for (let k = 0; k < 5; k++) {
      const pL0 = [-st[k][0], st[k][1], st[k][2]];
      const pR0 = [st[k][0], st[k][1], st[k][2]];
      const pR1 = [st[k + 1][0], st[k + 1][1], st[k + 1][2]];
      const pL1 = [-st[k + 1][0], st[k + 1][1], st[k + 1][2]];
      qf(a, VP, pL0, pR0, pR1, pL1, [0, 0, -1], bandCol[k], g);
    }
  }
  // Subtle stern waterline anti-fouling stripe & vertical rubbing plates (kills flat triangular red look!)
  for (let i = -2; i <= 2; i++) {
    boxAt(a, VM, i * 1.15 - 0.04, 0.28, Z0 - 0.44, i * 1.15 + 0.04, 1.54, Z0 - 0.34, { bevel: 0.015, segs: 1, col: hex("#6A747C") });
  }
  // WP20.5d: welded transom plate seams (curved bead following the rounded transom) + scupper rust streaks
  {
    const st = sections[0];
    const zT = (x) => st.zc - (1 - (x / B2) ** 2) * 0.45 - 0.012;
    for (const y of [0.62, 1.10]) {
      const hw = st.hb * 0.97;
      const path = [];
      for (let i = 0; i <= 16; i++) {
        const x = -hw + (2 * hw * i) / 16;
        path.push([x, y, zT(x)]);
      }
      tube(a, VP, path, 0.012, 6, { col: hex("#9DA6AC"), caps: true });
    }
    for (const x of [-2.6, -1.72, -0.58, 0.58, 1.72, 2.6]) {
      const z = zT(x) - 0.004;
      a.at(T(x, 0, z), () => a.at(Ry(Math.PI), () => {
        a.quad(VP, [-0.03, 0.42, 0], [0.03, 0.42, 0], [0.04, 1.42, 0], [-0.04, 1.42, 0], (l) => {
          const t = clamp((l[1] - 0.42) / 1.0, 0, 1);
          return lerp3([0.42, 0.30, 0.22], [0.78, 0.82, 0.83], t);
        }, a.group(5));
      }));
    }
  }
  // WP20.5d: frothy white waterline contact-foam collar hugging the exact hull waterline (incl. stern transom)
  {
    const wl = [];
    for (let i = 0; i <= NS; i++) wl.push([sections[i].pts[3][0], sections[i].pts[3][2]]);
    const ring = [];
    for (let i = 0; i <= NS; i++) ring.push([wl[i][0], wl[i][1]]);
    for (let i = NS; i >= 0; i--) ring.push([-wl[i][0], wl[i][1]]);
    {
      const hw0 = wl[0][0];
      for (let k = 1; k < 10; k++) {
        const x = -hw0 + (2 * hw0 * k) / 10;
        ring.push([x, sections[0].zc - (1 - (x / B2) ** 2) * 0.45]);
      }
      ring.push([wl[0][0], wl[0][1]]);
    }
    const n = ring.length;
    const gF = a.group(10);
    const fh = (u) => 0.5 + 0.5 * Math.sin(u * 2.7 + Math.sin(u * 0.9) * 2.1);
    for (let i = 0; i < n - 1; i++) {
      const p0 = ring[i], p1 = ring[i + 1];
      const tx = p1[0] - p0[0], tz = p1[1] - p0[1];
      const tl = Math.hypot(tx, tz) || 1;
      // outward normal (ring runs stern->bow on +X then bow->stern on -X: CCW from above)
      const nx = tz / tl, nz = -tx / tl;
      const w0 = 0.16 + 0.22 * fh(i), w1 = 0.16 + 0.22 * fh(i + 1);
      const in0 = [p0[0] - nx * 0.04, 0.03, p0[1] - nz * 0.04], in1 = [p1[0] - nx * 0.04, 0.03, p1[1] - nz * 0.04];
      const out0 = [p0[0] + nx * w0, 0.012, p0[1] + nz * w0], out1 = [p1[0] + nx * w1, 0.012, p1[1] + nz * w1];
      qf(a, VP, in0, in1, out1, out0, [0, 1, 0], (l) => {
        const d = Math.hypot(l[0], l[2]);
        return [0.80, 0.87, 0.89];
      }, gF, { noAo: true });
    }
    // scattered broken froth flecks drifting outward from the hull
    let seed = 1234567;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
    for (let k = 0; k < 70; k++) {
      const i = Math.floor(rnd() * (n - 1));
      const p0 = ring[i], p1 = ring[i + 1];
      const tx = p1[0] - p0[0], tz = p1[1] - p0[1];
      const tl = Math.hypot(tx, tz) || 1;
      const nx = tz / tl, nz = -tx / tl;
      const f = rnd();
      const d = 0.22 + Math.pow(rnd(), 2.2) * 0.55;
      const cx = p0[0] + tx * f + nx * d, cz = p0[1] + tz * f + nz * d;
      const r = 0.035 + rnd() * 0.06;
      const ang = Math.atan2(tz, tx) + (rnd() - 0.5) * 0.5;
      const c = 0.70 + rnd() * 0.12;
      const P = (aa, rr) => [cx + Math.cos(ang + aa) * rr * 1.6, 0.010, cz + Math.sin(ang + aa) * rr];
      qf(a, VP, P(0, r * 1.8), P(Math.PI * 0.5, r * 0.6), P(Math.PI, r * 1.8), P(Math.PI * 1.5, r * 0.5), [0, 1, 0], [c * 0.93, c * 0.99, c * 1.0], gF, { noAo: true });
    }
  }
  // Bright orange SOLAS lifebuoy rings hung along upper & aft deck railings!
  for (const [lx, ly, lz, ry] of [
    [-2.66, 3.88 + 0.72, -3.5, Math.PI / 2],
    [2.66, 3.88 + 0.72, -3.5, Math.PI / 2],
    [-1.4, 3.88 + 0.72, -7.82, 0],
    [1.4, 3.88 + 0.72, -7.82, 0],
  ]) {
    a.at(mmul(T(lx, ly, lz), mmul(Ry(ry), Rx(Math.PI / 2))), () => torus(a, VP, 0.30, 0.075, 16, 8, { col: hex("#E85D22") }));
  }
  // Deck (inside bulwark) + bulwark inner faces + cap rail
  const gDeck = a.group(20);
  const gBul = a.group(30);
  for (let i = 0; i < NS; i++) {
    const A = sections[i], Bs = sections[i + 1];
    const inA = Math.max(0.01, A.hb - 0.09), inB = Math.max(0.01, Bs.hb - 0.09);
    const zA = A.pts[5][2], zB = Bs.pts[5][2];
    qf(a, VP, [-inA, A.deck, zA], [inA, A.deck, zA], [inB, Bs.deck, zB], [-inB, Bs.deck, zB], [0, 1, 0], PAL.deck, gDeck);
    for (const sx of [1, -1]) {
      const oA = A.pts[5], oB = Bs.pts[5];
      const topA = [oA[0] * sx * 0.985, A.sheer, zA], topB = [oB[0] * sx * 0.985, Bs.sheer, zB];
      qf(a, VP, [inA * sx, A.deck, zA], [inB * sx, Bs.deck, zB], topB, topA, [-sx, 0, 0], PAL.hullWhite, gBul);
      qf(a, VP, topA, topB, [oB[0] * sx, Bs.sheer, zB], [oA[0] * sx, A.sheer, zA], [0, 1, 0], hex("#DDE3E6"), gBul);
    }
  }
  // Rubbing strakes
  for (const sx of [1, -1]) {
    const path = sections.slice(0, NS).map((sc) => {
      const y = sc.deck - 0.12;
      const t = clamp((y - 0.25) / (sc.sheer - 0.25), 0, 1);
      const x = lerp(sc.hb * 0.99, sc.pts[5][0], t) + 0.05;
      return [x * sx, y, sc.zc + (y - keelY(sc.s)) * rake * smooth01(0.7, 1, sc.s)];
    });
    tube(a, VP, path, 0.075, 6, { col: hex("#1F3F66"), caps: true });
  }
  const zAt = (s) => lerp(Z0, Z1, s);
  const sAt = (z) => (z - Z0) / (Z1 - Z0);

  // Main passenger cabin + weathered marine painted-steel panel seam/salt-streak tonal variation + 10 recessed rounded windows
  const cabY0 = 1.57, cabY1 = 3.88, cabZ0 = -7.9, cabZ1 = 4.7, cabHW = 2.7;
  // WP20.5d: cabin shell re-skinned with shared textured `pbrV2_concreteWall` tinted marine off-white
  // (salt-drip streaks + pitting read as weathered painted steel, +0m) with a rounded 0.22 m bevel.
  const marineWhite = (l, w) => {
    const streak = 0.5 + 0.5 * Math.sin(w[0] * 7.3 + Math.sin(w[2] * 3.1) * 1.4);
    const low = clamp((2.4 - w[1]) / 1.0, 0, 1);
    const k = 0.93 + 0.07 * streak - 0.06 * low;
    return [0.93 * k, 0.95 * k, 0.96 * k];
  };
  boxAt(a, VP, -cabHW, cabY0 - 0.1, cabZ0, cabHW, cabY1, cabZ1, { bevel: 0.22, segs: 2, col: marineWhite, skip: { ny: true } });
  // WP20.5d: finely tessellated weathered painted-steel skin panels (2 mm proud) on the camera-facing aft bulkhead
  // and side walls: welded plate seams, salt-drip streaks, deck-splash grime & rust bleed baked per vertex.
  const hsh = (i) => { const v = Math.sin(i * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
  const skinCol = (u, y, seed, fixtures) => {
    // vertical salt streaks: thin random columns fading downward
    const col = Math.floor(u / 0.09);
    const st = hsh(col + seed) > 0.72 ? (0.05 + 0.07 * hsh(col * 3 + seed)) : 0;
    const streak = st * clamp((cabY1 - y) / 1.4, 0, 1);
    const splash = 0.10 * clamp((cabY0 + 0.45 - y) / 0.45, 0, 1);
    let rust = 0;
    for (const [fu, fy] of fixtures) {
      const du = Math.abs(u - fu);
      if (du < 0.06 && y < fy && y > fy - 0.8) rust = Math.max(rust, (1 - du / 0.06) * (1 - (fy - y) / 0.8) * 0.35);
    }
    const plate = 0.025 * (hsh(Math.floor(u / 1.3) * 7 + Math.floor(y / 1.05) * 13 + seed) - 0.5);
    const k = 0.94 - streak - splash + plate;
    return [0.92 * k - rust * 0.25, 0.95 * k - rust * 0.42, 0.96 * k - rust * 0.55];
  };
  const skin = (x0, x1, y0, y1, place, seed, fixtures) => {
    const nu = Math.max(2, Math.ceil((x1 - x0) / 0.09)), nv = Math.max(2, Math.ceil((y1 - y0) / 0.12));
    const g = a.group(5);
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nv; j++) {
        const u0 = x0 + ((x1 - x0) * i) / nu, u1 = x0 + ((x1 - x0) * (i + 1)) / nu;
        const v0 = y0 + ((y1 - y0) * j) / nv, v1 = y0 + ((y1 - y0) * (j + 1)) / nv;
        const P = (u, v) => place(u, v);
        qf(a, VP, P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1), place.facing, (l, w) => skinCol(place.uOf(w), w[1], seed, fixtures), g);
      }
    }
  };
  {
    // aft bulkhead (faces -Z): u = x
    const aft = (u, v) => [u, v, cabZ0 - 0.004];
    aft.facing = [0, 0, -1];
    aft.uOf = (w) => w[0];
    const fx = [[-1.55, 2.58], [1.55, 2.58], [-0.62, 3.5], [0.62, 3.5]];
    skin(-2.46, -0.64, cabY0 + 0.02, cabY1 - 0.24, aft, 11, fx);
    skin(0.64, 2.46, cabY0 + 0.02, cabY1 - 0.24, aft, 29, fx);
    skin(-0.64, 0.64, 3.54, cabY1 - 0.24, aft, 47, fx);
    // side walls below & above the window band (face +/-X): u = z
    for (const sx of [1, -1]) {
      const side = (u, v) => [sx * (cabHW + 0.004), v, u];
      side.facing = [sx, 0, 0];
      side.uOf = (w) => w[2];
      const wfx = [-6.45, -3.9, -1.35, 1.2, 3.75].flatMap((wz) => [[wz - 0.6, 2.36], [wz + 0.6, 2.36]]);
      skin(cabZ0 + 0.26, cabZ1 - 0.26, cabY0 + 0.02, 2.34, side, sx > 0 ? 61 : 83, wfx);
      skin(cabZ0 + 0.26, cabZ1 - 0.26, 3.38, cabY1 - 0.24, side, sx > 0 ? 97 : 113, []);
    }
  }
  boxAt(a, VP, -cabHW - 0.12, cabY1 - 0.02, cabZ0 - 0.15, cabHW + 0.12, cabY1 + 0.12, cabZ1 + 0.12, { bevel: 0.035, segs: 1, col: hex("#CFD6DA") });
  // Subtle vertical weathered marine steel panel-seam strips & aft bulkhead drip darkening
  for (let pz = -7.0; pz <= 4.0; pz += 2.2) {
    for (const sx of [-1, 1]) {
      boxAt(a, VP, sx * cabHW - 0.015, cabY0 + 0.04, pz - 0.02, sx * cabHW + 0.015, cabY1 - 0.04, pz + 0.02, { bevel: 0.005, segs: 1, col: hex("#B2BCC2") });
    }
  }
  const winW = 1.5, winH = 0.72, winYc = 2.86, rr = 0.17;
  const winZs = [-6.45, -3.9, -1.35, 1.2, 3.75];
  const bandY0 = 2.36, bandY1 = 3.36, bandZ0 = -7.55, bandZ1 = 4.45, bandOut = 2.82, reveal = 0.08;
  const path = roundRectPath(winW, winH, rr, 4);
  for (const sx of [1, -1]) {
    const W = (zz, yy, d = 0) => [sx * (bandOut - d), yy, zz];
    const F = [sx, 0, 0];
    const g = a.group(15);
    const band = hex("#D4DBDF");
    // strips
    qf(a, VP, W(bandZ0, bandY0), W(bandZ1, bandY0), W(bandZ1, winYc - winH / 2), W(bandZ0, winYc - winH / 2), F, band, g);
    qf(a, VP, W(bandZ0, winYc + winH / 2), W(bandZ1, winYc + winH / 2), W(bandZ1, bandY1), W(bandZ0, bandY1), F, band, g);
    let zc = bandZ0;
    for (const wz of winZs) {
      qf(a, VP, W(zc, winYc - winH / 2), W(wz - winW / 2, winYc - winH / 2), W(wz - winW / 2, winYc + winH / 2), W(zc, winYc + winH / 2), F, band, g);
      zc = wz + winW / 2;
    }
    qf(a, VP, W(zc, winYc - winH / 2), W(bandZ1, winYc - winH / 2), W(bandZ1, winYc + winH / 2), W(zc, winYc + winH / 2), F, band, g);
    // band edges (thickness to cabin)
    const ge = a.group(30);
    qf(a, VP, W(bandZ0, bandY1, 0), W(bandZ1, bandY1, 0), W(bandZ1, bandY1, 0.12), W(bandZ0, bandY1, 0.12), [0, 1, 0], band, ge);
    qf(a, VP, W(bandZ0, bandY0, 0), W(bandZ1, bandY0, 0), W(bandZ1, bandY0, 0.12), W(bandZ0, bandY0, 0.12), [0, -1, 0], band, ge);
    qf(a, VP, W(bandZ0, bandY0, 0), W(bandZ0, bandY1, 0), W(bandZ0, bandY1, 0.12), W(bandZ0, bandY0, 0.12), [0, 0, -1], band, ge);
    qf(a, VP, W(bandZ1, bandY0, 0), W(bandZ1, bandY1, 0), W(bandZ1, bandY1, 0.12), W(bandZ1, bandY0, 0.12), [0, 0, 1], band, ge);
    for (const wz of winZs) {
      const P = (pt, d = 0) => W(wz + pt[0], winYc + pt[1], d);
      // corner fans
      const gc = a.group(15);
      const ncs = 5;
      const cornersUV = [[winW / 2, -winH / 2], [winW / 2, winH / 2], [-winW / 2, winH / 2], [-winW / 2, -winH / 2]];
      for (let c = 0; c < 4; c++) {
        const cp = P(cornersUV[c]);
        for (let i = 0; i < ncs - 1; i++) {
          const p0 = P(path[c * ncs + i]), p1 = P(path[c * ncs + i + 1]);
          const n = cross(sub(p0, cp), sub(p1, cp));
          if (dot(n, F) >= 0) a.tri(VP, cp, p0, p1, band, gc);
          else a.tri(VP, cp, p1, p0, band, gc);
        }
      }
      // recessed reveal ring (0.08 m)
      const gr = a.group(60);
      const center = W(wz, winYc);
      for (let i = 0; i < path.length; i++) {
        const p0 = path[i], p1 = path[(i + 1) % path.length];
        const A0 = P(p0), A1 = P(p1), B1 = P(p1, reveal), B0 = P(p0, reveal);
        const mid = mul(add(A0, A1), 0.5);
        qf(a, VM, A0, A1, B1, B0, sub(center, mid), hex("#4B535B"), gr);
      }
      // dark reflective glass
      const cg = P([0, 0], reveal);
      const gg = a.group(5);
      for (let i = 0; i < path.length; i++) {
        const p0 = P(path[i], reveal), p1 = P(path[(i + 1) % path.length], reveal);
        const n = cross(sub(p0, cg), sub(p1, cg));
        if (dot(n, F) >= 0) a.tri(GL, cg, p0, p1, WHITE, gg, { noAo: true });
        else a.tri(GL, cg, p1, p0, WHITE, gg, { noAo: true });
      }
    }
  }
  // Cabin front windows (forward-facing) + aft door
  for (const x of [-1.4, 0, 1.4]) {
    a.at(T(x, 2.86, cabZ1 + 0.005), () => rectZ(a, GL, -0.5, 0.5, -0.32, 0.32, WHITE, a.group(5), { noAo: true }));
    boxAt(a, VM, x - 0.54, 2.5, cabZ1 - 0.02, x + 0.54, 2.54, cabZ1 + 0.03, { col: hex("#4B535B") });
  }
  {
    // WP20.5d: recessed watertight aft door: dark AO frame + coaming, proud dogged leaf w/ edge AO & 6 dog levers
    const zf = cabZ0 - 0.012;
    boxAt(a, VP, -0.62, cabY0 + 0.02, zf - 0.03, 0.62, 3.52, zf + 0.02, { bevel: 0.03, segs: 1, col: hex("#20262C") });
    boxAt(a, VP, -0.52, cabY0 + 0.12, zf - 0.05, 0.52, 3.42, zf - 0.01, { bevel: 0.035, segs: 2, col: (l, w) => {
      const e = Math.min(0.52 - Math.abs(w[0]), w[1] - (cabY0 + 0.12), 3.42 - w[1]);
      const k = 0.62 + 0.38 * clamp(e / 0.12, 0, 1);
      return [0.66 * k, 0.71 * k, 0.74 * k];
    } });
    for (const [dx, dy] of [[-0.44, 0.5], [-0.44, 1.2], [-0.44, 1.75], [0.44, 0.5], [0.44, 1.2], [0.44, 1.75]]) {
      boxAt(a, VM, dx - 0.025, cabY0 + dy - 0.06, zf - 0.09, dx + 0.025, cabY0 + dy + 0.06, zf - 0.05, { bevel: 0.01, segs: 1, col: hex("#5A636C") });
    }
    boxAt(a, VM, 0.24, cabY0 + 0.98, zf - 0.10, 0.36, cabY0 + 1.04, zf - 0.05, { bevel: 0.012, segs: 1, col: hex("#AEB6BE") });
    // Raised sill coaming
    boxAt(a, VM, -0.64, cabY0 - 0.08, zf - 0.08, 0.64, cabY0 + 0.06, zf + 0.02, { bevel: 0.02, segs: 1, col: hex("#3A4149") });
    // Two aft portholes w/ chunky dark-gunmetal rims, recessed AO reveal & glass
    for (const px of [-1.55, 1.55]) {
      a.at(mmul(T(px, 2.86, cabZ0 - 0.02), Rx(Math.PI / 2)), () => torus(a, VM, 0.29, 0.05, 20, 8, { col: hex("#4B535B") }));
      a.at(T(px, 2.86, cabZ0 - 0.006), () => a.at(Ry(Math.PI), () => {
        const g5 = a.group(5);
        for (let i = 0; i < 20; i++) {
          const a0 = (i / 20) * Math.PI * 2, a1 = ((i + 1) / 20) * Math.PI * 2;
          a.tri(GL, [0, 0, 0], [Math.cos(a0) * 0.26, Math.sin(a0) * 0.26, 0], [Math.cos(a1) * 0.26, Math.sin(a1) * 0.26, 0], WHITE, g5, { noAo: true });
        }
      }));
      // Salt / rust drip streak trailing below each porthole
      a.at(T(px + 0.05, 0, cabZ0 - 0.008), () => a.at(Ry(Math.PI), () => {
        const gs = a.group(5);
        a.quad(VP, [-0.035, 1.80, 0], [0.035, 1.80, 0], [0.025, 2.55, 0], [-0.025, 2.55, 0], (l) => {
          const t = clamp((l[1] - 1.8) / 0.75, 0, 1);
          return lerp3([0.80, 0.83, 0.84], [0.48, 0.36, 0.27], t * t);
        }, gs);
      }));
    }
    // Vertical flat-bar stiffeners + horizontal welded plate seam beads across the aft bulkhead
    for (const sx of [-2.25, -0.95, 0.95, 2.25]) {
      boxAt(a, VP, sx - 0.035, cabY0 + 0.02, cabZ0 - 0.05, sx + 0.035, cabY1 - 0.06, cabZ0 + 0.01, { bevel: 0.012, segs: 1, col: hex("#C9D1D5") });
    }
    for (const sy of [2.12, 3.42]) {
      for (const [xa, xb] of [[-2.52, -0.64], [0.64, 2.52]]) {
        tube(a, VP, [[xa, sy, cabZ0 - 0.012], [xb, sy, cabZ0 - 0.012]], 0.011, 6, { col: hex("#A8B1B7"), caps: true });
      }
    }
    // Weld seam beads + salt streaks on the side cabin walls between windows
    for (const sx of [1, -1]) {
      tube(a, VP, [[sx * (cabHW + 0.012), 2.02, cabZ0 + 0.3], [sx * (cabHW + 0.012), 2.02, cabZ1 - 0.3]], 0.010, 6, { col: hex("#A8B1B7"), caps: true });
    }
  }

  // Angled raked wheelhouse bridge + sun visor + glazing
  {
    const prof = [[1.25, cabY1 + 0.1], [4.55, cabY1 + 0.1], [5.05, 5.6], [1.25, 5.78]];
    a.at(PERM_ZYX, () => extrude(a, VP, prof, -2.0, 2.0, { col: marineWhite, smooth: 25 }));
    // WP20.5d: wheelhouse aft wall detail — 2 rear windows in dark-gunmetal frames, watertight door, seam welds
    for (const wx of [-1.2, 1.2]) {
      a.at(T(wx, 4.95, 1.25 - 0.012), () => a.at(Ry(Math.PI), () => rectZ(a, GL, -0.42, 0.42, -0.26, 0.26, WHITE, a.group(5), { noAo: true })));
      boxAt(a, VM, wx - 0.47, 4.66, 1.21, wx + 0.47, 4.70, 1.25, { bevel: 0.01, segs: 1, col: hex("#4B535B") });
      boxAt(a, VM, wx - 0.47, 5.20, 1.21, wx + 0.47, 5.24, 1.25, { bevel: 0.01, segs: 1, col: hex("#4B535B") });
    }
    boxAt(a, VP, -0.36, cabY1 + 0.14, 1.21, 0.36, cabY1 + 1.52, 1.25, { bevel: 0.03, segs: 1, col: (l, w) => (Math.abs(w[0]) > 0.31 || w[1] > cabY1 + 1.47 ? [0.30, 0.33, 0.36] : [0.62, 0.67, 0.70]) });
    boxAt(a, VM, 0.20, cabY1 + 0.78, 1.18, 0.30, cabY1 + 0.82, 1.21, { bevel: 0.008, segs: 1, col: hex("#9AA3AC") });
    // Curved bridge brow / visor overhang wrapping the top of the wheelhouse front
    for (let k = 0; k < 6; k++) {
      const t0 = k / 6, t1 = (k + 1) / 6;
      const ang0 = -Math.PI / 2 + t0 * Math.PI, ang1 = -Math.PI / 2 + t1 * Math.PI;
      const P = (an, d) => [Math.sin(an) * 2.22, 5.70 - d * 0.10, 4.95 + Math.cos(an) * 0.55 * (1 - d * 0.2)];
      qf(a, VP, P(ang0, 0), P(ang1, 0), P(ang1, 1), P(ang0, 1), [0, -0.2, 1], hex("#D8DFE3"), a.group(40));
    }
    const fz = (y) => 4.55 + ((y - (cabY1 + 0.1)) / (5.6 - (cabY1 + 0.1))) * 0.5;
    const ya = 4.55, yb = 5.42;
    const fn = norm([0, -0.5, 5.6 - (cabY1 + 0.1)]);
    const off = (p) => add(p, mul([0, fn[1] * -1 * 0, 1], 0.012));
    qf(a, GL, off([-1.85, ya, fz(ya)]), off([1.85, ya, fz(ya)]), off([1.85, yb, fz(yb)]), off([-1.85, yb, fz(yb)]), [0, -0.3, 1], WHITE, a.group(5), { noAo: true });
    for (const x of [-1.85, -0.62, 0.62, 1.85]) beam(a, VM, [x, ya - 0.04, fz(ya - 0.04) + 0.02], [x, yb + 0.04, fz(yb + 0.04) + 0.02], 0.05, 0.05, { col: hex("#3D4650") });
    for (const sx of [1, -1]) {
      a.at(mmul(T(sx * 2.012, 0, 0), Ry((sx * Math.PI) / 2)), () => rectZ(a, GL, -4.3, -1.6, ya, yb, WHITE, a.group(5), { noAo: true }));
    }
    a.at(mmul(T(0, 5.64, 5.0), Rx(-0.12)), () => box(a, VP, 4.4, 0.06, 0.8, { bevel: 0.02, segs: 1, col: hex("#E3E8EB") }));
    boxAt(a, VP, -2.12, 5.76, 1.1, 2.12, 5.86, 5.0, { bevel: 0.03, segs: 1, col: hex("#E9EDEF") });
  }
  // Radar T-mast + nav lights
  a.at(T(0, 5.86, 2.6), () => {
    cylinder(a, VM, 0.06, 0, 1.95, 10, { col: PAL.white });
    beam(a, VM, [-0.95, 1.45, 0], [0.95, 1.45, 0], 0.06, 0.06, { col: PAL.white });
    boxAt(a, VM, -0.75, 2.0, -0.07, 0.75, 2.08, 0.07, { bevel: 0.01, segs: 1, col: hex("#2C3136") });
    cylinder(a, VM, 0.09, 1.95, 2.0, 10, { col: hex("#2C3136") });
    boxAt(a, VE, -1.0, 1.5, -0.05, -0.9, 1.6, 0.05, { col: PAL.ledRed, noAo: true });
    boxAt(a, VE, 0.9, 1.5, -0.05, 1.0, 1.6, 0.05, { col: PAL.ledGreen, noAo: true });
    boxAt(a, VE, -0.04, 2.1, -0.04, 0.04, 2.2, 0.04, { col: WHITE, noAo: true });
  });
  // Twin aft exhaust stacks
  for (const sx of [1, -1]) {
    a.at(T(sx * 1.25, cabY1 + 0.12, -6.6), () => {
      lathe(a, VP, [[0.3, 0], [0.27, 1.4]], 14, { col: PAL.hullWhite });
      lathe(a, VM, [[0.272, 1.4], [0.272, 1.62], [0.2, 1.62]], 14, { col: hex("#1E2124") });
    });
  }
  // 4 cylindrical SOLAS liferaft canisters in cradles
  for (const sx of [1, -1]) {
    for (const z of [-4.7, -2.9]) {
      a.at(mmul(T(sx * 2.2, cabY1 + 0.5, z), Rx(Math.PI / 2)), () => {
        lathe(a, VP, [[0.0, -0.55], [0.2, -0.53], [0.3, -0.42], [0.3, 0.42], [0.2, 0.53], [0.0, 0.55]], 10, { col: PAL.white, smooth: 60 });
        for (const y of [-0.22, 0.22]) lathe(a, VM, [[0.305, y - 0.025], [0.305, y + 0.025]], 10, { col: hex("#C23B22") });
      });
      for (const dz of [-0.3, 0.3]) {
        beam(a, VM, [sx * 2.2 - 0.28, cabY1 + 0.12, z + dz], [sx * 2.2, cabY1 + 0.22, z + dz], 0.05, 0.05, { col: PAL.galv });
        beam(a, VM, [sx * 2.2 + 0.28, cabY1 + 0.12, z + dz], [sx * 2.2, cabY1 + 0.22, z + dz], 0.05, 0.05, { col: PAL.galv });
      }
    }
  }
  // Ø40 mm 2-rail tubular deck handrails + stanchions (side decks & upper deck)
  for (const sx of [1, -1]) {
    for (const hh of [0.5, 1.0]) {
      const pts = [];
      for (let s = 0.03; s <= 0.66; s += 0.05) {
        const z = zAt(s);
        pts.push([sx * (hbAt(s) - 0.14), deckY(s) + hh, z]);
      }
      tube(a, VM, pts, 0.02, 6, { col: PAL.stainless });
    }
    for (let s = 0.03; s <= 0.66; s += 0.07) {
      const x = sx * (hbAt(s) - 0.14);
      cylinderAt(a, VM, x, deckY(s), zAt(s), 0.018, 1.0, 6, PAL.stainless);
    }
  }
  for (const hh of [0.5, 1.0]) {
    const y = cabY1 + 0.12 + hh;
    tube(a, VM, [[2.6, y, 1.0], [2.6, y, -7.75], [-2.6, y, -7.75], [-2.6, y, 1.0]], 0.02, 6, { col: PAL.stainless });
  }
  for (const [x, z] of [[2.6, 1.0], [2.6, -2.0], [2.6, -5.0], [2.6, -7.75], [-2.6, -7.75], [-2.6, -5.0], [-2.6, -2.0], [-2.6, 1.0], [0, -7.75]]) {
    cylinderAt(a, VM, x, cabY1 + 0.12, z, 0.018, 1.0, 6, PAL.stainless);
  }
  // 6 black torus tyre fenders hung on the pier-facing (+X) hull
  for (const z of [-8.2, -5.2, -2.2, 0.8, 3.8, 6.6]) {
    const s = sAt(z);
    const hb = hbAt(s);
    const y = 0.72;
    a.at(mmul(T(hb + 0.16, y, z), Rz(Math.PI / 2)), () => torus(a, VP, 0.33, 0.14, 12, 6, { col: hex("#141517") }));
    tube(a, VP, [[hb - 0.02, deckY(s) + 0.05, z], [hb + 0.1, deckY(s) - 0.05, z], [hb + 0.16, y + 0.47, z]], 0.015, 4, { col: hex("#C9B98E") });
  }
  // Mooring bitts fore & aft
  for (const z of [-10.3, 8.6]) {
    for (const sx of [1, -1]) cylinderAt(a, VM, sx * 1.6, deckY(sAt(z)), z, 0.11, 0.4, 10, hex("#2A2E33"));
  }
  return a;
}

function cylinderAt(asm, key, x, y, z, r, h, segs, col) {
  asm.at(T(x, y, z), () => cylinder(asm, key, r, 0, h, segs, { col, capBottom: false }));
}

// ===========================================================================
// 4. fugang_coldchain_pier.glb  (authored in Fugang zone-local coordinates)
// ===========================================================================
function buildColdchainPier() {
  const a = new Asm("fugang_coldchain_pier", {
    ao: { dist: 2.4, strength: 1.3, groundY: 0.16, soffit: 0.68 },
    meta: { zoneLocal: true, pierTopY: 0.16, cabinetSocketLocal: [-8.1, 1.02, -2.2] },
  });
  const Y0 = 0.16;
  // ---- Corrugated-steel cold-storage warehouse ----
  const X0 = 1.2, X1 = 10.4, Zf = -1.0, Zb = 11.0, Ye = 5.2, Yr = 6.7, Yp = 0.55, XC = (X0 + X1) / 2;
  const clad = hex("#DCE4EA");
  boxAt(a, CW, X0 - 0.12, Y0, Zf - 0.12, X1 + 0.12, Yp, Zb + 0.12, { bevel: 0.035, segs: 1, col: hex("#BFC1C0"), skip: { ny: true } });
  const gw = a.group(10);
  qf(a, CR, [X0, Yp, Zf], [X0, Yp, Zb], [X0, Ye, Zb], [X0, Ye, Zf], [-1, 0, 0], clad, gw);
  qf(a, CR, [X1, Yp, Zf], [X1, Yp, Zb], [X1, Ye, Zb], [X1, Ye, Zf], [1, 0, 0], clad, gw);
  qf(a, CR, [X0, Yp, Zb], [X1, Yp, Zb], [X1, Ye, Zb], [X0, Ye, Zb], [0, 0, 1], clad, gw);
  a.tri(CR, [X0, Ye, Zb], [X1, Ye, Zb], [XC, Yr, Zb], clad, gw);
  const DX0 = 4.3, DX1 = 7.3, DY1 = 3.75;
  qf(a, CR, [X0, Yp, Zf], [DX0, Yp, Zf], [DX0, Ye, Zf], [X0, Ye, Zf], [0, 0, -1], clad, gw);
  qf(a, CR, [DX1, Yp, Zf], [X1, Yp, Zf], [X1, Ye, Zf], [DX1, Ye, Zf], [0, 0, -1], clad, gw);
  qf(a, CR, [DX0, DY1, Zf], [DX1, DY1, Zf], [DX1, Ye, Zf], [DX0, Ye, Zf], [0, 0, -1], clad, gw);
  {
    const p0 = [X0, Ye, Zf], p1 = [X1, Ye, Zf], p2 = [XC, Yr, Zf];
    const n = cross(sub(p1, p0), sub(p2, p0));
    if (dot(n, [0, 0, -1]) >= 0) a.tri(CR, p0, p1, p2, clad, gw);
    else a.tri(CR, p0, p2, p1, clad, gw);
  }
  // Roof (two slopes, top + underside) with ribs running down-slope
  const ov = 0.35, ovg = 0.3;
  const slope = (Yr - Ye) / (XC - X0);
  const xe0 = X0 - ov, xe1 = X1 + ov, ye = Ye - ov * slope;
  const rz0 = Zf - ovg, rz1 = Zb + ovg;
  const roofCol = hex("#C9D3DA");
  for (const [xa, ya] of [[xe0, ye], [xe1, ye]]) {
    const sl = Math.hypot(XC - xa, Yr - ya);
    const uv = [rz0 / 2, 0, rz1 / 2, 0, rz1 / 2, sl / 2, rz0 / 2, sl / 2];
    const p = [[xa, ya + 0.08, rz0], [xa, ya + 0.08, rz1], [XC, Yr + 0.08, rz1], [XC, Yr + 0.08, rz0]];
    const up = [Math.sign(xa - XC) * 0.4, 1, 0];
    const n = cross(sub(p[1], p[0]), sub(p[2], p[0]));
    if (dot(n, up) >= 0) a.quad(CR, p[0], p[1], p[2], p[3], roofCol, a.group(10), { uv });
    else a.quad(CR, p[0], p[3], p[2], p[1], roofCol, a.group(10), { uv: [uv[0], uv[1], uv[6], uv[7], uv[4], uv[5], uv[2], uv[3]] });
    qf(a, CR, [xa, ya, rz0], [xa, ya, rz1], [XC, Yr, rz1], [XC, Yr, rz0], mul(up, -1), hex("#9FA8AE"), a.group(10));
    qf(a, VP, [xa, ya, rz0], [xa, ya, rz1], [xa, ya + 0.08, rz1], [xa, ya + 0.08, rz0], [Math.sign(xa - XC), 0, 0], PAL.white, a.group(10));
  }
  beam(a, VM, [XC, Yr + 0.1, rz0 - 0.02], [XC, Yr + 0.1, rz1 + 0.02], 0.34, 0.08, { col: PAL.galv });
  for (const z of [rz0, rz1]) {
    beam(a, VP, [xe0, ye + 0.02, z], [XC, Yr + 0.06, z], 0.06, 0.24, { col: PAL.white, up: [0, 0, 1] });
    beam(a, VP, [xe1, ye + 0.02, z], [XC, Yr + 0.06, z], 0.06, 0.24, { col: PAL.white, up: [0, 0, 1] });
  }
  for (const x of [xe0, xe1]) beam(a, VM, [x, ye - 0.02, rz0], [x, ye - 0.02, rz1], 0.14, 0.12, { col: PAL.galv });
  // Steel portal pilasters (I-sections)
  const pil = hex("#3F6E8F");
  const iprof = IPROF(0.22, 0.26, 0.014, 0.01);
  const pilAt = (x, z, rotY) =>
    a.at(mmul(T(x, Yp, z), mmul(Ry(rotY), Rx(-Math.PI / 2))), () => extrude(a, VM, iprof, 0, Ye + 0.05 - Yp, { capTris: earClip(iprof), col: pil, smooth: 25 }));
  for (const z of [Zf, 3.0, 7.0, Zb]) {
    pilAt(X0 - 0.13, z, 0);
    pilAt(X1 + 0.13, z, 0);
  }
  for (const x of [DX0 - 0.16, DX1 + 0.16]) pilAt(x, Zf - 0.12, Math.PI / 2);
  // Insulated loading-bay dock seal + translucent blue PVC strip curtain
  boxAt(a, VP, DX0 - 0.3, Yp, Zf - 0.26, DX0, DY1 + 0.25, Zf - 0.02, { bevel: 0.03, segs: 1, col: PAL.rubber });
  boxAt(a, VP, DX1, Yp, Zf - 0.26, DX1 + 0.3, DY1 + 0.25, Zf - 0.02, { bevel: 0.03, segs: 1, col: PAL.rubber });
  boxAt(a, VP, DX0 - 0.3, DY1, Zf - 0.26, DX1 + 0.3, DY1 + 0.32, Zf - 0.02, { bevel: 0.03, segs: 1, col: PAL.rubber });
  a.at(T(0, 0, 0.6), () => rectZ(a, VP, DX0, DX1, Yp, DY1, hex("#1E2A33"), a.group(5)));
  qf(a, VP, [DX0, Yp, Zf], [DX1, Yp, Zf], [DX1, Yp, 0.6], [DX0, Yp, 0.6], [0, 1, 0], hex("#5A5F63"), a.group(5));
  const nStrips = 12;
  for (let i = 0; i < nStrips; i++) {
    const x0 = DX0 + ((DX1 - DX0) * i) / nStrips + 0.01, x1 = x0 + (DX1 - DX0) / nStrips + 0.02;
    const sway = (i % 3 === 1 ? 0.05 : 0) + (i === 5 ? 0.12 : 0);
    const zt = Zf + 0.06, zb2 = Zf + 0.06 - sway;
    const g = a.group(5);
    const c = [0.62, 0.82, 1.0];
    a.quad(GL, [x0, Yp + 0.03, zb2], [x1, Yp + 0.03, zb2], [x1, DY1, zt], [x0, DY1, zt], c, g, { noAo: true });
    a.quad(GL, [x1, Yp + 0.03, zb2], [x0, Yp + 0.03, zb2], [x0, DY1, zt], [x1, DY1, zt], c, g, { noAo: true });
  }
  beam(a, VM, [DX0 - 0.1, DY1 + 0.02, Zf + 0.06], [DX1 + 0.1, DY1 + 0.02, Zf + 0.06], 0.08, 0.06, { col: PAL.galv });
  // Dock canopy + bumpers + lamp
  a.at(mmul(T(XC, 4.3, Zf - 0.62), Rx(0.08)), () => box(a, VM, 4.2, 0.08, 1.25, { bevel: 0.015, segs: 1, col: PAL.galv }));
  for (const x of [DX0 + 0.2, DX1 - 0.2]) beam(a, VM, [x, 3.9, Zf - 0.02], [x, 4.26, Zf - 1.1], 0.05, 0.05, { col: PAL.steelMid });
  for (const x of [DX0 + 0.35, DX1 - 0.35]) boxAt(a, VP, x - 0.14, Yp, Zf - 0.18, x + 0.14, Yp + 0.42, Zf - 0.02, { bevel: 0.02, segs: 1, col: PAL.rubber });
  boxAt(a, VE, XC - 0.25, 4.55, Zf - 0.12, XC + 0.25, 4.65, Zf - 0.04, { col: PAL.lampWarm, noAo: true });
  // Personnel door + refrigeration condensers on the east wall
  boxAt(a, VM, 2.1, Yp, Zf - 0.05, 3.05, 2.65, Zf - 0.005, { bevel: 0.015, segs: 1, col: hex("#8B98A2") });
  for (const z of [1.2, 3.3]) {
    boxAt(a, VP, X1 + 0.05, 0.7, z, X1 + 0.75, 1.75, z + 1.6, { bevel: 0.02, segs: 1, col: PAL.acBody });
    for (const dz of [0.42, 1.18]) {
      a.at(T(X1 + 0.4, 1.75, z + dz), () => lathe(a, VM, [[0.28, 0], [0.28, 0.02], [0, 0.02]], 14, { col: PAL.steelDark }));
    }
    tube(a, VM, [[X1 + 0.1, 1.5, z + 0.8], [X1 + 0.02, 1.9, z + 0.8], [X1 + 0.02, 4.6, z + 0.8]], 0.035, 6, { col: PAL.galv });
  }
  // ---- Pier sign support posts (procedural sign board is mounted on these) ----
  for (const x of [-6.0, 0.9]) {
    a.at(mmul(T(x, Y0, -1.45), Rx(-Math.PI / 2)), () => extrude(a, VM, iprof, 0, 7.98 - Y0, { capTris: earClip(iprof), col: PAL.steelDark, smooth: 25 }));
    boxAt(a, CW, x - 0.3, Y0, -1.75, x + 0.3, Y0 + 0.2, -1.15, { bevel: 0.02, segs: 1, col: PAL.plinth });
  }
  beam(a, VM, [-6.0, 5.7, -1.4], [0.9, 5.7, -1.4], 0.12, 0.12, { col: PAL.steelDark });
  // ---- Raised safety-yellow chamfered bullnose pier edge curb (0.22 × 0.28 m) ----
  {
    const prof = [[-13.0, Y0], [-12.78, Y0], [-12.78, Y0 + 0.28]];
    const rrr = 0.09, cx = -13.0 + rrr, cy = Y0 + 0.28 - rrr;
    for (let i = 0; i <= 5; i++) {
      const ang = Math.PI / 2 + (i / 5) * (Math.PI / 2);
      prof.push([cx + Math.cos(ang) * rrr, cy + Math.sin(ang) * rrr]);
    }
    const tris = earClip(prof);
    a.at(T(0, 0, 0), () => extrude(a, VP, prof, -17.0, 17.0, { capTris: tris, col: PAL.yellow, smooth: 50 }));
  }
  // ---- 6 cast-iron T-head mooring bollards on bolted baseplates ----
  for (const z of [-14.5, -9.0, -3.5, 2.0, 7.5, 13.0]) {
    a.at(T(-12.25, Y0, z), () => {
      boxAt(a, WS, -0.28, 0, -0.28, 0.28, 0.05, 0.28, { bevel: 0.012, segs: 1, col: hex("#6A6E70"), skip: { ny: true } });
      for (const dx of [-0.2, 0.2]) for (const dz of [-0.2, 0.2]) a.at(T(dx, 0.05, dz), () => cylinder(a, VM, 0.022, 0, 0.035, 6, { col: PAL.steelDark, capBottom: false }));
      lathe(a, WS, [[0.17, 0.05], [0.13, 0.32], [0.15, 0.48], [0.0, 0.52]], 8, { col: hex("#5C6062"), smooth: 60 });
      a.at(mmul(T(0, 0.42, 0), Rx(Math.PI / 2)), () =>
        lathe(a, WS, [[0.0, -0.32], [0.085, -0.29], [0.07, -0.22], [0.07, 0.22], [0.085, 0.29], [0.0, 0.32]], 8, { col: hex("#5C6062"), smooth: 60 }),
      );
    });
  }
  // ---- Beveled stainless NEMA-4X 220V shore-power cabinet ----
  boxAt(a, CW, -9.15, Y0, -2.6, -8.05, Y0 + 0.16, -1.8, { bevel: 0.02, segs: 1, col: PAL.plinth });
  boxAt(a, VM, -9.02, Y0 + 0.16, -2.45, -8.18, 1.92, -1.95, { bevel: 0.02, segs: 2, col: PAL.stainless });
  boxAt(a, VM, -8.605, 0.42, -2.462, -8.595, 1.82, -2.448, { col: hex("#5F666C") });
  for (const y of [0.6, 1.6]) boxAt(a, VM, -9.04, y - 0.06, -2.47, -9.0, y + 0.06, -2.43, { col: hex("#8A9197") });
  a.at(mmul(T(-8.4, 1.28, -2.45), Rx(-Math.PI / 2)), () => lathe(a, VP, [[0.065, 0], [0.065, 0.03], [0, 0.03]], 12, { col: hex("#C8102E") }));
  beam(a, VP, [-8.4, 1.28, -2.5], [-8.4, 1.42, -2.5], 0.035, 0.03, { col: PAL.yellow, up: [0, 0, 1] });
  boxAt(a, VM, -9.08, 1.92, -2.56, -8.12, 1.97, -1.88, { bevel: 0.01, segs: 1, col: PAL.stainless });
  a.at(T(-8.82, 1.97, -2.2), () => lathe(a, VE, [[0.05, 0], [0.05, 0.09], ...domeProfile(0.05, 0.09, 0.05, 2).slice(1)], 10, { col: PAL.ledGreen, noAo: true }));
  a.at(T(-8.42, 1.97, -2.2), () => lathe(a, VE, [[0.05, 0], [0.05, 0.09], ...domeProfile(0.05, 0.09, 0.05, 2).slice(1)], 10, { col: PAL.ledAmber, noAo: true }));
  boxAt(a, VP, -8.18, 0.88, -2.32, -8.08, 1.16, -2.08, { bevel: 0.01, segs: 1, col: hex("#25292D") });
  // ---- Aluminium gangway to the ferry deck ----
  {
    const p0 = [-12.72, 0.45, -3.5], p1 = [-15.0, 0.95, -3.5];
    beam(a, VM, p0, p1, 1.1, 0.06, { col: PAL.galv, up: [0, 1, 0] });
    for (const dz of [-0.52, 0.52]) {
      tube(a, VM, [[p0[0], p0[1] + 0.95, p0[2] + dz], [p1[0], p1[1] + 0.95, p1[2] + dz]], 0.022, 6, { col: PAL.galv });
      for (let t = 0; t <= 1.0001; t += 0.5) {
        const pp = lerp3(p0, p1, t);
        beam(a, VM, [pp[0], pp[1], pp[2] + dz], [pp[0], pp[1] + 0.95, pp[2] + dz], 0.035, 0.035, { col: PAL.galv });
      }
    }
  }
  // ---- Styrofoam ice boxes, blue crates & pallet near the dock ----
  boxAt(a, VP, -1.6, Y0, 0.2, -0.4, Y0 + 0.14, 1.4, { col: hex("#9C7350") });
  let k = 0;
  for (const [x, z] of [[-1.3, 0.5], [-0.7, 0.5], [-1.3, 1.1], [-0.7, 1.1]]) {
    for (let lv = 0; lv < (k % 2 === 0 ? 2 : 1); lv++) {
      boxAt(a, VP, x - 0.28, Y0 + 0.14 + lv * 0.36, z - 0.26, x + 0.28, Y0 + 0.14 + lv * 0.36 + 0.35, z + 0.26, { bevel: 0.02, segs: 1, col: hex("#F4F6F6") });
    }
    k++;
  }
  for (const [x, z] of [[0.3, 0.4], [0.3, 1.0]]) boxAt(a, VP, x - 0.3, Y0, z - 0.25, x + 0.3, Y0 + 0.32, z + 0.25, { bevel: 0.02, segs: 1, col: hex("#1F6FB5") });
  // ---- Darkened wet-concrete waterline band on the seawall faces ----
  {
    const g = a.group(5);
    qf(a, VP, [-13.31, -1.1, -17.3], [-13.31, -1.1, 17.3], [-13.31, -0.42, 17.3], [-13.31, -0.42, -17.3], [-1, 0, 0], hex("#2D3437"), g, { noAo: true });
    qf(a, VP, [-13.32, -1.1, -17.3], [-13.32, -1.1, 17.3], [-13.32, -0.82, 17.3], [-13.32, -0.82, -17.3], [-1, 0, 0], hex("#2A3A2C"), g, { noAo: true });
    qf(a, VP, [-13.3, -1.1, -17.31], [13.3, -1.1, -17.31], [13.3, -0.42, -17.31], [-13.3, -0.42, -17.31], [0, 0, -1], hex("#2D3437"), g, { noAo: true });
  }
  return a;
}

// ===========================================================================
// 5. taitung_carp_hill_rail.glb (organic Carp Hill ridge + TRA Rail Village canopy)
//    Authored in Taitung zone-local coordinates relative to apron top (glb placed at y=0.12).
// ===========================================================================
function carpHeight(x, z) {
  const u = (x - 21) / 16, w = (z - 30.5) / 10.5;
  const head = 12.5 * Math.exp(-(((u - 0.42) / 0.3) ** 2) - ((w + 0.02) / 0.52) ** 2);
  const back = 9.2 * Math.exp(-(((u + 0.33) / 0.36) ** 2) - ((w - 0.06) / 0.58) ** 2);
  const tail = 3.2 * Math.exp(-(((u + 0.86) / 0.2) ** 2) - ((w + 0.1) / 0.4) ** 2);
  const body = 4.2 * Math.exp(-((w / 0.5) ** 2)) * Math.max(0, 1 - u * u);
  const k = 2.2;
  let h = Math.log(Math.exp(head / k) + Math.exp(back / k) + Math.exp(tail / k) + Math.exp(body / k)) * k - k * Math.log(4) * 0.35;
  const env = Math.max(0, Math.min(1, (1 - Math.abs(u)) * 4)) * Math.max(0, Math.min(1, (1 - Math.abs(w)) * 4));
  h += fbm(x * 0.11, z * 0.11, 911, 4) * 1.5 * env;
  h += voronoiRidge(x * 0.3, z * 0.3, 313) * 0.9 * smooth01(4, 9, h);
  // 6 m blended skirt descending below apron level toward footprint rim
  const de = Math.min(x - 3.0, 39.0 - x, z - 18.5, 42.5 - z);
  const sk = smooth01(0, 6.0, de);
  return lerp(-6.0, Math.max(h, 0.25), sk);
}

function buildCarpHillRail() {
  const a = new Asm("taitung_carp_hill_rail", {
    ao: { dist: 2.4, strength: 1.25, groundY: -0.01, soffit: 0.66 },
    meta: { zoneLocal: true, apronTopY: 0.12 },
  });
  // ---- Organic multi-octave double-hump crouching-carp ridge ----
  heightGrid(
    a, 3.0, 18.5, 39.0, 42.5, 50, 34, carpHeight,
    (c, n) => (n[1] < 0.8 && c[1] > 1.2 ? RK : GS),
    (p) => {
      const v = fbm(p[0] * 0.2, p[2] * 0.2, 77, 3);
      if (p[1] < 0.6) return hex("#7FA35A", 0.9);
      return lerp3(hex("#8DBA5E"), hex("#5E8F3E"), 0.5 + 0.5 * v);
    },
    { smooth: 80, uvMode: (k) => (k === RK ? "box" : "planarY") },
  );
  // Summit pavilion (鯉魚山 viewing pavilion)
  {
    const px = 27.8, pz = 30.4;
    let py = -Infinity;
    for (const dx of [-1.2, 1.2]) for (const dz of [-1.2, 1.2]) py = Math.max(py, carpHeight(px + dx, pz + dz));
    a.at(T(px, py, pz), () => {
      boxAt(a, CW, -1.6, -1.2, -1.6, 1.6, 0.25, 1.6, { bevel: 0.035, segs: 1, col: hex("#CFC8BA"), skip: { ny: true } });
      for (const dx of [-1.15, 1.15]) for (const dz of [-1.15, 1.15]) boxAt(a, VP, dx - 0.11, 0.25, dz - 0.11, dx + 0.11, 2.55, dz + 0.11, { bevel: 0.02, segs: 1, col: hex("#A3271E") });
      boxAt(a, VP, -1.5, 2.5, -1.5, 1.5, 2.72, 1.5, { bevel: 0.02, segs: 1, col: hex("#E8E1D2") });
      const apex = [0, 3.85, 0];
      const g = a.group(20);
      const corners = [[-1.95, 2.7, -1.95], [1.95, 2.7, -1.95], [1.95, 2.7, 1.95], [-1.95, 2.7, 1.95]];
      for (let i = 0; i < 4; i++) {
        const p0 = corners[i], p1 = corners[(i + 1) % 4];
        const out = mul(add(p0, p1), 0.5);
        const n = cross(sub(p1, p0), sub(apex, p0));
        const up = [out[0], 1, out[2]];
        if (dot(n, up) >= 0) a.tri(VP, p0, p1, apex, hex("#7E2A22"), g);
        else a.tri(VP, p0, apex, p1, hex("#7E2A22"), g);
        const nn = cross(sub(p1, p0), sub(mul(add(p0, p1), 0.5), p0));
        void nn;
        const q0 = [p0[0], p0[1] - 0.01, p0[2]], q1 = [p1[0], p1[1] - 0.01, p1[2]], qa = [0, apex[1] - 0.25, 0];
        const n2 = cross(sub(q1, q0), sub(qa, q0));
        if (dot(n2, [0, -1, 0]) >= 0) a.tri(VP, q0, q1, qa, hex("#5A2018"), g);
        else a.tri(VP, q0, qa, q1, hex("#5A2018"), g);
      }
      cylinder(a, VM, 0.06, 3.8, 4.3, 8, { col: hex("#C9A227") });
    });
  }
  // ---- TRA historic 0.76 m concrete platform + tactile edge strip ----
  const PX0 = 3.5, PX1 = 19.5, PZ0 = -12.1, PZ1 = -6.9, PH = 0.76;
  boxAt(a, CW, PX0, 0, PZ0, PX1, PH - 0.04, PZ1, { bevel: 0.035, segs: 2, col: hex("#C2BCAF"), skip: { ny: true } });
  boxAt(a, CP, PX0 - 0.05, PH - 0.06, PZ0 - 0.06, PX1 + 0.05, PH + 0.02, PZ1 + 0.05, { bevel: 0.02, segs: 1, col: hex("#D3CEC3") });
  boxAt(a, VP, PX0 + 0.1, PH + 0.02, PZ0 + 0.12, PX1 - 0.1, PH + 0.03, PZ0 + 0.5, { col: PAL.yellow });
  for (let x = PX0 + 0.25; x < PX1 - 0.2; x += 0.5) boxAt(a, VP, x - 0.16, PH + 0.03, PZ0 + 0.2, x + 0.16, PH + 0.036, PZ0 + 0.42, { col: hex("#E3B310"), skip: { ny: true } });
  boxAt(a, VP, PX0 + 0.1, PH + 0.02, PZ0 + 0.55, PX1 - 0.1, PH + 0.025, PZ0 + 0.62, { col: PAL.white });
  // Platform steps at the west end
  for (let i = 0; i < 4; i++) boxAt(a, CW, PX0 - 0.35 * (i + 1), 0, PZ0 + 0.6, PX0 - 0.35 * i, PH - 0.19 * (i + 1), PZ1 - 0.6, { bevel: 0.02, segs: 1, col: hex("#BDB7AA"), skip: { ny: true } });
  // ---- Historic track: ballast, sleepers, rails ----
  boxAt(a, GV, 2.0, -0.02, -14.9, 21.0, 0.2, -12.25, { bevel: 0.05, segs: 1, col: hex("#9B9286"), skip: { ny: true } });
  for (let x = 2.4; x < 20.8; x += 0.72) boxAt(a, VP, x - 0.12, 0.2, -14.75, x + 0.12, 0.34, -12.4, { col: hex("#6E5844"), skip: { ny: true } });
  const rprof = [[-0.07, 0], [0.07, 0], [0.07, 0.012], [0.009, 0.03], [0.009, 0.11], [0.034, 0.12], [0.034, 0.15], [-0.034, 0.15], [-0.034, 0.12], [-0.009, 0.11], [-0.009, 0.03], [-0.07, 0.012]];
  for (const zr of [-14.11, -13.04]) {
    a.at(mmul(T(2.2, 0.34, zr), Ry(Math.PI / 2)), () => extrude(a, VM, rprof, 0, 18.6, { capTris: earClip(rprof), col: hex("#77726B"), smooth: 30 }));
  }
  // ---- Y-shaped riveted steel trusses + timber purlins/rafters + pitched corrugated roof ----
  const ZC = -9.5, YC = PH, colTop = YC + 2.9, eaveY = YC + 3.42, ridgeY = YC + 4.12, half = 3.05;
  const steelGreen = hex("#2E4B3C");
  const iprof = IPROF(0.16, 0.2, 0.012, 0.009);
  const frames = [4.4, 8.15, 11.9, 15.65, 19.1];
  for (const x of frames) {
    a.at(mmul(T(x, YC, ZC), Rx(-Math.PI / 2)), () => extrude(a, VM, iprof, 0, colTop - YC, { capTris: earClip(iprof), col: steelGreen, smooth: 25 }));
    boxAt(a, VM, x - 0.22, YC, ZC - 0.22, x + 0.22, YC + 0.04, ZC + 0.22, { bevel: 0.01, segs: 1, col: steelGreen });
    for (const sz of [-1, 1]) {
      beam(a, VM, [x, colTop - 0.05, ZC], [x, eaveY + 0.02, ZC + sz * (half - 0.2)], 0.12, 0.16, { col: steelGreen, up: [1, 0, 0] });
      beam(a, VM, [x, colTop - 0.6, ZC], [x, colTop + 0.25, ZC + sz * 0.95], 0.08, 0.1, { col: steelGreen, up: [1, 0, 0] });
      for (let r = 0; r < 4; r++) {
        const t = 0.15 + r * 0.22;
        const pp = lerp3([x, colTop, ZC], [x, eaveY, ZC + sz * (half - 0.2)], t);
        boxAt(a, VM, x - 0.075, pp[1] - 0.025, pp[2] - 0.025, x + 0.075, pp[1] + 0.025, pp[2] + 0.025, { col: hex("#26402F") });
      }
    }
    beam(a, VM, [x, colTop, ZC], [x, ridgeY - 0.12, ZC], 0.1, 0.1, { col: steelGreen });
    boxAt(a, VM, x - 0.1, colTop - 0.18, ZC - 0.18, x + 0.1, colTop + 0.18, ZC + 0.18, { bevel: 0.01, segs: 1, col: hex("#26402F") });
  }
  const timber = hex("#7B5635");
  const slopeY = (dz) => ridgeY - (Math.abs(dz) / (half + 0.25)) * (ridgeY - eaveY);
  for (const sz of [-1, 1]) {
    for (const dz of [0.25, 1.05, 1.85, 2.65]) {
      beam(a, VP, [3.0, slopeY(dz) - 0.14, ZC + sz * dz], [20.0, slopeY(dz) - 0.14, ZC + sz * dz], 0.1, 0.14, { col: timber, up: [0, 1, 0] });
    }
    for (let x = 3.2; x <= 19.8; x += 0.92) {
      beam(a, VP, [x, ridgeY - 0.05, ZC], [x, slopeY(half + 0.2) - 0.05, ZC + sz * (half + 0.2)], 0.07, 0.11, { col: hex("#6A4A2E"), up: [0, 1, 0] });
    }
    const zE = ZC + sz * (half + 0.25), yE = eaveY;
    const sl = Math.hypot(half + 0.25, ridgeY - eaveY);
    const uv = [3.0 / 2, 0, 20.0 / 2, 0, 20.0 / 2, sl / 2, 3.0 / 2, sl / 2];
    const p = [[3.0, yE + 0.02, zE], [20.0, yE + 0.02, zE], [20.0, ridgeY + 0.02, ZC], [3.0, ridgeY + 0.02, ZC]];
    const n = cross(sub(p[1], p[0]), sub(p[2], p[0]));
    if (dot(n, [0, 1, sz]) >= 0) a.quad(CR, p[0], p[1], p[2], p[3], hex("#AEB8BE"), a.group(10), { uv });
    else a.quad(CR, p[0], p[3], p[2], p[1], hex("#AEB8BE"), a.group(10), { uv: [uv[0], uv[1], uv[6], uv[7], uv[4], uv[5], uv[2], uv[3]] });
    qf(a, CR, [3.0, yE - 0.03, zE], [20.0, yE - 0.03, zE], [20.0, ridgeY - 0.03, ZC], [3.0, ridgeY - 0.03, ZC], [0, -1, -sz], hex("#8F989E"), a.group(10));
    beam(a, VP, [2.95, yE - 0.05, zE], [20.05, yE - 0.05, zE], 0.05, 0.22, { col: hex("#5B3F26"), up: [0, 1, 0] });
  }
  beam(a, VM, [2.95, ridgeY + 0.08, ZC], [20.05, ridgeY + 0.08, ZC], 0.32, 0.08, { col: PAL.galv });
  for (const x of [3.0, 20.0]) {
    for (const sz of [-1, 1]) beam(a, VP, [x, eaveY, ZC + sz * (half + 0.25)], [x, ridgeY + 0.05, ZC], 0.05, 0.24, { col: hex("#5B3F26"), up: [1, 0, 0] });
  }
  // Rooftop station-name board posts (procedural sign mounts here)
  for (const x of [8.7, 14.3]) beam(a, VM, [x, ridgeY + 0.05, ZC - 0.05], [x, ridgeY + 0.55, ZC - 0.05], 0.08, 0.08, { col: steelGreen });
  // Warm hanging station lamps
  for (const x of [6.3, 10.0, 13.8, 17.4]) {
    tube(a, VM, [[x, ridgeY - 0.12, ZC], [x, YC + 2.55, ZC]], 0.012, 4, { col: PAL.steelDark });
    a.at(T(x, YC + 2.28, ZC), () => {
      lathe(a, VP, [[0.26, 0], [0.24, 0.05], [0.12, 0.2], [0.03, 0.27], [0.0, 0.28]], 12, { col: hex("#2F5A44") });
      lathe(a, VE, [[0.0, -0.02], [0.09, 0.03], [0.1, 0.1], [0.0, 0.14]], 10, { col: PAL.lampWarm, noAo: true });
    });
  }
  // Platform benches
  for (const x of [7.0, 15.0]) {
    boxAt(a, VP, x - 0.9, PH + 0.42, ZC + 0.9, x + 0.9, PH + 0.47, ZC + 1.3, { bevel: 0.01, segs: 1, col: timber });
    for (const dx of [-0.75, 0.75]) boxAt(a, VM, x + dx - 0.03, PH + 0.02, ZC + 0.95, x + dx + 0.03, PH + 0.42, ZC + 1.25, { col: steelGreen });
  }
  return a;
}

// ===========================================================================
// 6. guanshan_granary_compound.glb (granary + 曬穀場 drying pad + rice mounds)
//    Authored relative to Guanshan zone point (-8.6, 0.12, 0).
// ===========================================================================
function clapboardWall(a, key, origin, along, out, y0, y1, l0, l1, col) {
  const up = [0, 1, 0];
  const P = (y, d, l) => add(add(add(origin, mul(up, y)), mul(out, d)), mul(along, l));
  const g = a.group(35);
  const bh = 0.2;
  for (let y = y0; y < y1 - 1e-6; y += bh) {
    const yt = Math.min(y1, y + bh);
    qf(a, key, P(y, 0.026, l0), P(y, 0.026, l1), P(yt, 0.0, l1), P(yt, 0.0, l0), out, col, g);
    qf(a, key, P(y, 0.0, l0), P(y, 0.0, l1), P(y, 0.026, l1), P(y, 0.026, l0), [0, -1, 0], col, g);
  }
}

function buildGranary() {
  const a = new Asm("guanshan_granary_compound", {
    ao: { dist: 2.3, strength: 1.3, soffit: 0.62 },
    meta: { zoneAnchorLocal: [-8.6, 0.12, 0] },
  });
  const HW = 3.7, ZF = -0.9, ZB = 9.3, YP = 0.4, YB = 2.4, YE = 4.6, YR = 6.6;
  boxAt(a, CW, -HW - 0.3, 0, ZF - 0.35, HW + 0.3, YP, ZB + 0.35, { bevel: 0.035, segs: 1, col: hex("#B3AA99"), skip: { ny: true } });
  const timber = PAL.timber;
  // Lap-board timber lower walls
  clapboardWall(a, VP, [HW, 0, 0], [0, 0, 1], [1, 0, 0], YP, YB, ZF, ZB, timber);
  clapboardWall(a, VP, [-HW, 0, 0], [0, 0, 1], [-1, 0, 0], YP, YB, ZF, ZB, timber);
  clapboardWall(a, VP, [0, 0, ZB], [1, 0, 0], [0, 0, 1], YP, YB, -HW, HW, timber);
  clapboardWall(a, VP, [0, 0, ZF], [1, 0, 0], [0, 0, -1], YP, YB, -HW, -1.5, timber);
  clapboardWall(a, VP, [0, 0, ZF], [1, 0, 0], [0, 0, -1], YP, YB, 1.5, HW, timber);
  // Stucco upper walls + gables
  const st = PAL.stucco;
  const g = a.group(10);
  qf(a, CW, [HW, YB, ZF], [HW, YB, ZB], [HW, YE, ZB], [HW, YE, ZF], [1, 0, 0], st, g);
  qf(a, CW, [-HW, YB, ZF], [-HW, YB, ZB], [-HW, YE, ZB], [-HW, YE, ZF], [-1, 0, 0], st, g);
  for (const [z, f] of [[ZB, 1], [ZF, -1]]) {
    if (f > 0) qf(a, CW, [-HW, YB, z], [HW, YB, z], [HW, YE, z], [-HW, YE, z], [0, 0, f], st, g);
    else {
      qf(a, CW, [-HW, YB, z], [-1.5, YB, z], [-1.5, YE, z], [-HW, YE, z], [0, 0, f], st, g);
      qf(a, CW, [1.5, YB, z], [HW, YB, z], [HW, YE, z], [1.5, YE, z], [0, 0, f], st, g);
      qf(a, CW, [-1.5, 3.62, z], [1.5, 3.62, z], [1.5, YE, z], [-1.5, YE, z], [0, 0, f], st, g);
    }
    const p0 = [-HW, YE, z], p1 = [HW, YE, z], p2 = [0, YR, z];
    const n = cross(sub(p1, p0), sub(p2, p0));
    if (dot(n, [0, 0, f]) >= 0) a.tri(CW, p0, p1, p2, st, g);
    else a.tri(CW, p0, p2, p1, st, g);
  }
  // Door reveals + dark interior
  qf(a, CW, [-1.5, YP, ZF], [-1.5, 3.62, ZF], [-1.5, 3.62, ZF + 0.25], [-1.5, YP, ZF + 0.25], [1, 0, 0], st, g);
  qf(a, CW, [1.5, YP, ZF], [1.5, 3.62, ZF], [1.5, 3.62, ZF + 0.25], [1.5, YP, ZF + 0.25], [-1, 0, 0], st, g);
  qf(a, CW, [-1.5, 3.62, ZF], [1.5, 3.62, ZF], [1.5, 3.62, ZF + 0.25], [-1.5, 3.62, ZF + 0.25], [0, -1, 0], st, g);
  a.at(T(0, 0, ZF + 1.4), () => rectZ(a, VP, -1.6, 1.6, YP, 3.7, hex("#2A231C"), a.group(5)));
  qf(a, VP, [-1.5, YP + 0.005, ZF], [1.5, YP + 0.005, ZF], [1.5, YP + 0.005, ZF + 1.4], [-1.5, YP + 0.005, ZF + 1.4], [0, 1, 0], hex("#4A4036"), a.group(5));
  // Corner pilasters + belt course
  for (const sx of [-1, 1]) for (const z of [ZF, ZB]) boxAt(a, CW, sx * HW - 0.18, YP, z - 0.18, sx * HW + 0.18, YE + 0.06, z + 0.18, { bevel: 0.035, segs: 2, col: hex("#D9C9A8"), skip: { ny: true } });
  for (const sx of [-1, 1]) beam(a, VP, [sx * (HW + 0.03), YB, ZF], [sx * (HW + 0.03), YB, ZB], 0.08, 0.1, { col: PAL.timberDark });
  beam(a, VP, [-HW, YB, ZB + 0.03], [HW, YB, ZB + 0.03], 0.08, 0.1, { col: PAL.timberDark, up: [0, 1, 0] });
  for (const [x0, x1] of [[-HW, -1.5], [1.5, HW]]) beam(a, VP, [x0, YB, ZF - 0.03], [x1, YB, ZF - 0.03], 0.08, 0.1, { col: PAL.timberDark });
  // High ventilation louver grilles
  const louver = (center, out, along) => {
    const P = (u, v, d) => add(add(add(center, mul(along, u)), mul([0, 1, 0], v)), mul(out, d));
    const gg = a.group(30);
    qf(a, VP, P(-0.42, -0.24, 0.005), P(0.42, -0.24, 0.005), P(0.42, 0.24, 0.005), P(-0.42, 0.24, 0.005), out, hex("#1C1814"), gg);
    for (const [u0, v0, u1, v1] of [[-0.48, -0.3, 0.48, -0.24], [-0.48, 0.24, 0.48, 0.3], [-0.48, -0.3, -0.42, 0.3], [0.42, -0.3, 0.48, 0.3]]) {
      const c0 = P(u0, v0, 0), c1 = P(u1, v1, 0.06);
      boxAt(a, VP, Math.min(c0[0], c1[0]), Math.min(c0[1], c1[1]), Math.min(c0[2], c1[2]), Math.max(c0[0], c1[0]), Math.max(c0[1], c1[1]), Math.max(c0[2], c1[2]), { col: PAL.timberDark });
    }
    for (const v of [-0.14, 0.0, 0.14]) beam(a, VP, P(-0.42, v + 0.03, 0.01), P(0.42, v - 0.0, 0.07), 0.025, 0.1, { col: timber, up: add([0, 1, 0], mul(out, 0.6)) });
  };
  for (const z of [1.6, 6.0]) {
    louver([HW, 3.95, z], [1, 0, 0], [0, 0, 1]);
    louver([-HW, 3.95, z], [-1, 0, 0], [0, 0, 1]);
  }
  louver([0, 5.2, ZF], [0, 0, -1], [1, 0, 0]);
  louver([0, 5.2, ZB], [0, 0, 1], [1, 0, 0]);
  // Overhanging 0.85 m pitched gable roof (terracotta-painted corrugated) + rafter tails
  const OV = 0.85;
  const sl = (YR - YE) / HW;
  const xE = HW + OV, yEv = YE - OV * sl;
  const rz0 = ZF - OV, rz1 = ZB + OV;
  for (const sx of [-1, 1]) {
    const L = Math.hypot(xE, YR - yEv);
    const uv = [rz0 / 2, 0, rz1 / 2, 0, rz1 / 2, L / 2, rz0 / 2, L / 2];
    const p = [[sx * xE, yEv + 0.1, rz0], [sx * xE, yEv + 0.1, rz1], [0, YR + 0.1, rz1], [0, YR + 0.1, rz0]];
    const n = cross(sub(p[1], p[0]), sub(p[2], p[0]));
    if (dot(n, [sx * 0.5, 1, 0]) >= 0) a.quad(CR, p[0], p[1], p[2], p[3], PAL.terracotta, a.group(10), { uv });
    else a.quad(CR, p[0], p[3], p[2], p[1], PAL.terracotta, a.group(10), { uv: [uv[0], uv[1], uv[6], uv[7], uv[4], uv[5], uv[2], uv[3]] });
    qf(a, VP, [sx * xE, yEv, rz0], [sx * xE, yEv, rz1], [0, YR, rz1], [0, YR, rz0], [-sx * 0.5, -1, 0], hex("#6E4B2E"), a.group(10));
    qf(a, VP, [sx * xE, yEv, rz0], [sx * xE, yEv, rz1], [sx * xE, yEv + 0.1, rz1], [sx * xE, yEv + 0.1, rz0], [sx, 0, 0], PAL.timberDark, a.group(10));
    for (const z of [rz0, rz1]) {
      qf(a, VP, [sx * xE, yEv, z], [0, YR, z], [0, YR + 0.1, z], [sx * xE, yEv + 0.1, z], [0, 0, z < 0 ? -1 : 1], PAL.timberDark, a.group(10));
      beam(a, VP, [sx * (xE + 0.02), yEv - 0.02, z + (z < 0 ? -0.03 : 0.03)], [0, YR + 0.03, z + (z < 0 ? -0.03 : 0.03)], 0.05, 0.22, { col: hex("#6A4528"), up: [0, 0, 1] });
    }
    for (let z = rz0 + 0.25; z < rz1 - 0.1; z += 0.6) {
      const yIn = YE - 0.1, yOut = yEv - 0.09;
      beam(a, VP, [sx * (HW - 0.05), yIn, z], [sx * (xE - 0.04), yOut, z], 0.07, 0.13, { col: hex("#6E4A2B"), up: [0, 1, 0] });
    }
    beam(a, VP, [sx * (xE + 0.03), yEv + 0.02, rz0], [sx * (xE + 0.03), yEv + 0.02, rz1], 0.05, 0.2, { col: PAL.timberDark });
    const gp = UPROF(0.14, 0.11, 0.01);
    a.at(mmul(T(sx * (xE + 0.12), yEv - 0.08, 0), Ry(0)), () => extrude(a, VM, gp, rz0, rz1, { capTris: earClip(gp), col: PAL.galv, smooth: 25 }));
    tube(a, VM, [[sx * (xE + 0.12), yEv - 0.06, ZF - 0.55], [sx * (xE + 0.12), yEv - 0.3, ZF - 0.55], [sx * (HW + 0.12), YE - 0.6, ZF - 0.3], [sx * (HW + 0.12), YP + 0.1, ZF - 0.3], [sx * (HW + 0.3), 0.08, ZF - 0.45]], 0.045, 8, { col: PAL.galv });
  }
  a.at(T(0, YR + 0.12, 0), () => a.at(Rx(Math.PI / 2), () => lathe(a, VM, [[0.0, rz0 - 0.02], [0.12, rz0], [0.12, rz1], [0.0, rz1 + 0.02]], 8, { col: PAL.galv, a0: Math.PI, a1: Math.PI * 2 })));
  // Heavy sliding timber double barn doors on an upper iron track
  beam(a, VM, [-3.3, 3.82, ZF - 0.16], [1.75, 3.82, ZF - 0.16], 0.1, 0.12, { col: hex("#2B2F33") });
  boxAt(a, VM, -3.35, 3.88, ZF - 0.26, 1.8, 3.98, ZF - 0.05, { bevel: 0.01, segs: 1, col: hex("#34393E") });
  const door = (x0) => {
    const w = 1.56;
    for (let i = 0; i < 6; i++) {
      const px0 = x0 + (w * i) / 6, px1 = px0 + w / 6 - 0.008;
      const tone = lerp3(hex("#7A5232"), hex("#8F633D"), (i * 37) % 6 / 6);
      boxAt(a, VP, px0, YP + 0.04, ZF - 0.14, px1, 3.68, ZF - 0.08, { col: tone, skip: { ny: true } });
    }
    for (const y of [0.75, 3.3]) boxAt(a, VP, x0, y - 0.09, ZF - 0.19, x0 + w, y + 0.09, ZF - 0.14, { col: PAL.timberDark });
    beam(a, VP, [x0 + 0.08, 0.84, ZF - 0.165], [x0 + w - 0.08, 3.2, ZF - 0.165], 0.16, 0.05, { col: PAL.timberDark, up: [0, 0, 1] });
    for (const dx of [0.25, w - 0.25]) {
      boxAt(a, VM, x0 + dx - 0.05, 3.66, ZF - 0.2, x0 + dx + 0.05, 3.86, ZF - 0.1, { col: hex("#2B2F33") });
      a.at(mmul(T(x0 + dx, 3.82, ZF - 0.2), Rx(Math.PI / 2)), () => lathe(a, VM, [[0.05, 0], [0.05, 0.03], [0, 0.03]], 8, { col: hex("#2B2F33") }));
    }
    boxAt(a, VM, x0 + w - 0.2, 1.7, ZF - 0.22, x0 + w - 0.15, 2.3, ZF - 0.17, { col: hex("#2B2F33") });
  };
  door(-3.08);
  door(0.02);
  // WP20.5a: Flat weathered concrete 曬穀場 drying courtyard (+0.015 m) with matte raked golden
  // paddy-grain bed (pbrV2_gravelShoulder micro-grain normal, ZERO glossy plastic wave pillow!)
  // framed cleanly by beveled weathered timber border planks.
  boxAt(a, CP, -4.6, -0.065, -11.2, 4.6, 0.015, -2.6, { bevel: 0.02, segs: 1, col: hex("#CFC9BC"), skip: { ny: true }, mpt: 4.0 });
  const TX = 3.9, TZ0 = -10.5, TZ1 = -3.3, TY = 0.02;
  // Beveled weathered timber retaining border planks around all 4 edges (replaces green tube tarp!)
  const pw = 0.16, ph = 0.095, tc = hex("#76583A");
  boxAt(a, VP, -TX - pw, TY, TZ0 - pw, TX + pw, TY + ph, TZ0, { bevel: 0.014, segs: 1, col: tc });
  boxAt(a, VP, -TX - pw, TY, TZ1, TX + pw, TY + ph, TZ1 + pw, { bevel: 0.014, segs: 1, col: tc });
  boxAt(a, VP, -TX - pw, TY, TZ0, -TX, TY + ph, TZ1, { bevel: 0.014, segs: 1, col: tc });
  boxAt(a, VP, TX, TY, TZ0, TX + pw, TY + ph, TZ1, { bevel: 0.014, segs: 1, col: tc });
  // Low-profile flat raked golden-ochre paddy grain surface (matte roughness >= 0.85 via GV!)
  heightGrid(
    a, -TX + 0.02, TZ0 + 0.02, TX - 0.02, TZ1 - 0.02, 26, 22,
    (x, z) => {
      const rake = 0.010 * Math.sin((z * Math.PI * 2) / 0.24) + 0.004 * fbm(x * 2.1, z * 2.1, 71, 2);
      const edgeFade = smooth01(0, 0.35, Math.min(TX - Math.abs(x), z - TZ0, TZ1 - z));
      return TY + 0.022 + edgeFade * (0.016 + rake);
    },
    () => GV,
    (p) => {
      const t = 0.5 + 0.5 * Math.sin((p[2] * Math.PI * 2) / 0.24);
      const grain = fbm(p[0] * 3.5, p[2] * 3.5, 93, 2) * 0.14;
      return lerp3(hex("#B88830"), hex("#DFB44F"), clamp(t * 0.72 + grain, 0, 1));
    },
    { smooth: 55, mpt: 1.4 },
  );
  // Wooden rake & burlap rice sacks
  beam(a, VP, [3.6, 0.06, -2.9], [2.0, 1.25, -2.75], 0.035, 0.035, { col: hex("#B8925E") });
  beam(a, VP, [3.55, 0.05, -3.25], [3.7, 0.05, -2.55], 0.06, 0.05, { col: hex("#9C7647") });
  for (const [x, z, r] of [[-4.1, -1.9, 0.2], [-3.4, -1.85, -0.15], [-3.8, -1.95, 0.0]]) {
    a.at(mmul(T(x, r === 0 ? 0.62 : 0.24, z), Ry(r)), () => box(a, VP, 0.62, 0.42, 0.42, { bevel: 0.09, segs: 2, col: hex("#D6C7A1") }));
  }
  return a;
}

// ===========================================================================
// 7. jupi_locker_bank.glb (WP20.1 locker re-exported onto shared singleton names)
//    Geometry ported 1:1 from build-v20-locker-glb-fallback.mjs (authored in glTF coords,
//    so it is wrapped in an X-mirror to keep the exact WP20.1 on-screen layout).
// ===========================================================================
function buildJupiLocker() {
  const a = new Asm("jupi_locker_bank", {
    ao: { dist: 1.6, strength: 1.2, soffit: 0.7 },
    meta: { portedFrom: "build-v20-locker-glb-fallback.mjs", frontFacing: "+Z" },
  });
  const M = {
    Jupi_CreamMetal: [VP, hex("#E8DFD0")],
    Jupi_SafetyOrange: [VP, hex("#E5560E")],
    Jupi_CharcoalSteel: [VM, hex("#2A3038")],
    Jupi_ShadowGap: [VP, hex("#0B0C0F")],
    Jupi_GalvCorrugated: [CR, hex("#D8DCE0")],
    Jupi_KioskScreen: [VE, hex("#3FA9E8")],
    Jupi_LedReady: [VE, PAL.ledGreen],
    Jupi_LedOpen: [VE, PAL.ledAmber],
    Jupi_BollardYellow: [VP, PAL.yellow],
    Jupi_GalvSteel: [VM, PAL.galv],
    Jupi_ParcelCarton: [VP, hex("#A87444")],
  };
  const bb = (m, sx, sy, sz, cx, cy, cz, bevel = 0.018, rx = 0, ry = 0, rz = 0) => {
    const [key, col] = M[m];
    const em = key === VE;
    a.at(mmul(T(cx, cy, cz), mmul(Rz(rz), mmul(Ry(ry), Rx(rx)))), () =>
      box(a, key, sx, sy, sz, { bevel: Math.min(bevel, 0.024), segs: 1, col, noAo: em }),
    );
  };
  const cyl = (m, r, h, cx, cy, cz, segs = 14, capBevel = 0.01) => {
    const [key, col] = M[m];
    a.at(T(cx, cy, cz), () => cylinder(a, key, r, -h / 2, h / 2, segs, { bevel: capBevel, col }));
  };
  a.push(S(-1, 1, 1));
  bb("Jupi_CharcoalSteel", 7.2, 0.18, 1.16, 0, 0.09, 0, 0.022);
  const cabZCenter = -0.06, cabDepth = 0.92, cabFrontZ = cabZCenter + cabDepth * 0.5;
  bb("Jupi_CreamMetal", 6.94, 2.38, cabDepth, 0, 0.18 + 1.19, cabZCenter, 0.024);
  bb("Jupi_ShadowGap", 6.64, 2.12, 0.08, 0, 0.18 + 1.18, cabFrontZ + 0.01, 0.008);
  for (const sx of [-3.41, 3.41]) bb("Jupi_SafetyOrange", 0.18, 2.42, 1.0, sx, 0.18 + 1.21, cabZCenter + 0.04, 0.022);
  bb("Jupi_SafetyOrange", 7.14, 0.18, 1.06, 0, 0.18 + 2.44, cabZCenter + 0.05, 0.022);
  for (const mx of [-1.38, 1.38, -0.32, 0.72]) bb("Jupi_SafetyOrange", 0.075, 2.16, 0.12, mx, 0.18 + 1.18, cabFrontZ + 0.05, 0.014);
  const columns = [
    [-2.96, 0.7, [0.68, 0.48, 0.44, 0.36]],
    [-2.22, 0.7, [0.68, 0.48, 0.44, 0.36]],
    [-1.62, 0.42, [0.46, 0.34, 0.34, 0.34, 0.44]],
    [-0.85, 0.94, [0.76, 0.56, 0.62]],
    [1.05, 0.56, [0.56, 0.4, 0.4, 0.56]],
    [1.9, 0.86, [0.74, 0.54, 0.66]],
    [2.86, 0.86, [0.68, 0.48, 0.44, 0.36]],
  ];
  let doorIdx = 0;
  for (const [cx, cw, heights] of columns) {
    let yCursor = 0.28;
    for (let r = 0; r < heights.length; r++) {
      doorIdx++;
      const ch = heights[r];
      const dh = ch - 0.032, dw = cw - 0.032;
      const isOpen = cx < -2.9 && r === 1;
      const doorMat = (doorIdx + r) % 5 === 0 || isOpen ? "Jupi_SafetyOrange" : "Jupi_CreamMetal";
      if (isOpen) {
        bb("Jupi_ParcelCarton", dw * 0.68, dh * 0.66, 0.34, cx, yCursor + dh * 0.38, cabFrontZ + 0.04, 0.012);
        const ang = 0.9, hx = cx + dw * 0.48, hz = cabFrontZ + 0.07;
        bb(doorMat, dw, dh, 0.042, hx - Math.cos(ang) * dw * 0.5, yCursor + dh * 0.5, hz + Math.sin(ang) * dw * 0.5, 0.01, 0, ang, 0);
        bb("Jupi_LedOpen", 0.09, 0.018, 0.02, cx + dw * 0.28, yCursor + dh - 0.045, cabFrontZ + 0.095, 0.004);
      } else {
        // WP20.5d: panel-by-panel powder-coat micro-variation: per-door tone jitter, darkened bevel crevices
        // and a 2 mm proud pressed inner panel with a soft lighter sheen (reads as stamped steel, +0m)
        {
          const [dKey, dCol] = M[doorMat];
          const jit = 0.955 + ((doorIdx * 37) % 9) * 0.011;
          const yC = yCursor + dh * 0.5, zC = cabFrontZ + 0.07;
          const doorCol = (l) => {
            const e = Math.min(dw * 0.5 - Math.abs(l[0]), dh * 0.5 - Math.abs(l[1]));
            const crev = 0.80 + 0.20 * clamp(e / 0.012, 0, 1);
            const grad = 1.0 - 0.035 * (l[1] / Math.max(0.1, dh));
            const k = jit * crev * grad;
            return [dCol[0] * k, dCol[1] * k, dCol[2] * k];
          };
          a.at(T(cx, yC, zC), () => box(a, dKey, dw, dh, 0.042, { bevel: 0.01, segs: 1, col: doorCol }));
          const pw = dw - 0.07, ph = dh - 0.07;
          const panelCol = (l) => {
            const e = Math.min(pw * 0.5 - Math.abs(l[0]), ph * 0.5 - Math.abs(l[1]));
            const k = jit * (1.025 + 0.02 * (l[1] / Math.max(0.1, ph))) * (0.9 + 0.1 * clamp(e / 0.01, 0, 1));
            return [Math.min(1, dCol[0] * k), Math.min(1, dCol[1] * k), Math.min(1, dCol[2] * k)];
          };
          a.at(T(cx, yC, zC + 0.022), () => box(a, dKey, pw, ph, 0.004, { bevel: 0.0018, segs: 1, col: panelCol }));
        }
        bb("Jupi_CharcoalSteel", 0.024, Math.min(0.14, dh * 0.38), 0.028, cx - dw * 0.36, yCursor + dh * 0.5, cabFrontZ + 0.1, 0.005);
        if (doorIdx % 2 === 0) bb("Jupi_LedReady", 0.085, 0.018, 0.018, cx + dw * 0.28, yCursor + dh - 0.045, cabFrontZ + 0.095, 0.004);
      }
      yCursor += ch;
    }
  }
  const kx = 0.2;
  bb("Jupi_CharcoalSteel", 0.86, 2.02, 0.16, kx, 0.28 + 1.01, cabFrontZ + 0.09, 0.02);
  bb("Jupi_SafetyOrange", 0.76, 0.06, 0.34, kx, 1.88, cabFrontZ + 0.24, 0.014, 0.14, 0, 0);
  for (const hs of [-0.36, 0.36]) bb("Jupi_CharcoalSteel", 0.045, 0.56, 0.26, kx + hs, 1.59, cabFrontZ + 0.22, 0.01);
  bb("Jupi_KioskScreen", 0.58, 0.44, 0.032, kx, 1.58, cabFrontZ + 0.175, 0.006);
  bb("Jupi_GalvSteel", 0.64, 0.065, 0.24, kx, 1.18, cabFrontZ + 0.24, 0.014);
  bb("Jupi_ShadowGap", 0.18, 0.035, 0.04, kx + 0.16, 0.96, cabFrontZ + 0.175, 0.006);
  bb("Jupi_SafetyOrange", 0.16, 0.22, 0.045, kx - 0.18, 0.96, cabFrontZ + 0.18, 0.01);
  // Corrugated cantilevered canopy (sinusoidal, double-sided)
  const canopyDepth = 2.85, canopyZ = 0.78, yRear = 3.26, yFront = 2.88, width = 7.8;
  const tilt = Math.atan2(yRear - yFront, canopyDepth);
  {
    const prof = [];
    const nR = 36, cols = nR * 4;
    for (let i = 0; i <= cols; i++) {
      const tx = i / cols;
      prof.push([(tx - 0.5) * width, 0.032 * Math.sin(tx * nR * Math.PI * 2)]);
    }
    a.at(mmul(T(0, (yRear + yFront) / 2, canopyZ), Rx(tilt)), () =>
      extrude(a, CR, prof, -canopyDepth / 2, canopyDepth / 2, { closed: false, doubleSided: true, col: M.Jupi_GalvCorrugated[1], smooth: 50, mpt: width / nR * 10 }),
    );
  }
  bb("Jupi_SafetyOrange", width + 0.14, 0.34, 0.12, 0, yFront - 0.08, canopyZ + canopyDepth * 0.5 + 0.03, 0.02);
  bb("Jupi_SafetyOrange", width + 0.14, 0.3, 0.12, 0, yRear - 0.08, canopyZ - canopyDepth * 0.5 - 0.03, 0.02);
  for (const s of [-1, 1]) bb("Jupi_SafetyOrange", 0.11, 0.3, canopyDepth + 0.12, s * (width * 0.5 + 0.03), (yRear + yFront) * 0.5 - 0.08, canopyZ, 0.018, tilt, 0, 0);
  bb("Jupi_CharcoalSteel", width + 0.18, 0.1, 0.13, 0, yFront - 0.22, canopyZ + canopyDepth * 0.5 + 0.12, 0.016);
  cyl("Jupi_CharcoalSteel", 0.048, yFront - 0.24, width * 0.485, (yFront - 0.24) * 0.5, canopyZ + canopyDepth * 0.5 - 0.04, 12, 0.008);
  for (const cx of [-3.68, -1.25, 1.25, 3.68]) {
    if (Math.abs(cx) > 3.0) {
      cyl("Jupi_CharcoalSteel", 0.068, 2.84, cx, 1.42, 1.92, 14, 0.01);
      bb("Jupi_GalvSteel", 0.24, 0.04, 0.24, cx, 0.02, 1.92, 0.008);
      bb("Jupi_CharcoalSteel", 0.08, 0.08, 1.15, cx, 2.66, 1.32, 0.012, -0.36, 0, 0);
    } else {
      bb("Jupi_CharcoalSteel", 0.09, 0.11, 1.75, cx, 2.94, 0.78, 0.014, 0.13, 0, 0);
    }
  }
  for (const bx of [-3.25, -1.8, -0.15, 1.8, 3.25]) {
    const bz = 2.35;
    bb("Jupi_GalvSteel", 0.28, 0.028, 0.28, bx, 0.014, bz, 0.006);
    for (const dx of [-0.095, 0.095]) for (const dz of [-0.095, 0.095]) cyl("Jupi_GalvSteel", 0.013, 0.026, bx + dx, 0.036, bz + dz, 6, 0.003);
    cyl("Jupi_BollardYellow", 0.072, 0.42, bx, 0.028 + 0.21, bz, 14, 0.006);
    cyl("Jupi_CharcoalSteel", 0.074, 0.18, bx, 0.028 + 0.42 + 0.09, bz, 14, 0.006);
    cyl("Jupi_BollardYellow", 0.072, 0.3, bx, 0.028 + 0.6 + 0.15, bz, 14, 0.024);
  }
  a.pop();
  return a;
}

// ===========================================================================
// 8. taroko_cliff_face.glb — WP20.5a sculpted East-Taiwan marble-granite gorge cliff
//    (shared `pbrV2_rockCliff` strata + `pbrV2_grassSlope` mossy crown cap, <= 450 KB)
// ===========================================================================
function buildTarokoCliff() {
  const a = new Asm("taroko_cliff_face", {
    ao: { dist: 1.4, strength: 0.35, soffit: 0.72 },
    meta: { frontFacing: "+X", usage: "Taroko / Ta30 sharp fractured pale calcitic marble cliff" },
  });
  // WP20.5d: Terraced karst marble massif (32 m long, 22x72 grid): capped & rounded crown plateau sloping away
  // behind the crest (ZERO open back edge / shark-fin spikes), gentle 6 m end tapers burying into the ground,
  // low-frequency undulating crest line only, stepped rounded cleavage ledges & crags confined to the face.
  const ZH = 16.0, TAPER = 6.0;
  const crestH = (z) => 10.6 + 1.25 * Math.sin(z * 0.19 + 0.7) + 0.7 * Math.sin(z * 0.43 + 2.1) + 0.9 * fbm(z * 0.12, 3.3, 29, 2);
  const cliffH = (x, z) => {
    const H = crestH(z);
    let h;
    if (x < -4.0) {
      // rounded crown rolling down behind the crest
      const t = clamp((-4.0 - x) / 2.6, 0, 1);
      h = H * (1 - 0.06 * t) - 7.5 * Math.pow(t, 2.2) - 0.25 * Math.sin(t * Math.PI);
    } else {
      const u = clamp((x + 4.0) / 7.5, 0, 1); // 0 = crest lip, 1 = road toe
      const lip = 1 - 0.07 * Math.pow(clamp(u / 0.16, 0, 1), 2); // rounded capped crest lip
      const face = Math.pow(clamp((u - 0.12) / 0.88, 0, 1), 0.78);
      // soft terraced ledges (smoothstep within each step -> rounded, never knife-edged)
      const sv = face * 4.2 + fbm(x * 0.2, z * 0.16, 17, 2) * 0.5;
      const fi = Math.floor(sv), ff = sv - fi;
      const terr = (fi + smooth01(0.35, 0.95, ff)) / 4.2;
      const faceAmt = smooth01(0.16, 0.36, u);
      const crag = (fbm(x * 0.5, z * 0.36, 31, 3) - 0.2) * 0.85 * faceAmt;
      h = H * lip * (1 - lerp(face, terr, 0.55) * 0.97) + crag + 0.25 * Math.sin(z * 0.9 + u * 3.0) * faceAmt;
    }
    const endT = smooth01(0, TAPER, ZH - Math.abs(z));
    return lerp(-1.4, h, endT);
  };
  heightGrid(
    a, -6.6, -ZH, 3.5, ZH, 26, 72,
    cliffH,
    (p, n) => (n[1] > 0.62 && (p[0] < -3.2 || p[1] < 0.6) ? GS : CW),
    (p, n) => {
      if (n && n[1] > 0.62 && p[0] < -3.2) {
        return lerp3(hex("#5E7D44"), hex("#86A35A"), fbm(p[0] * 0.5, p[2] * 0.4, 81, 2) * 0.5 + 0.5);
      }
      // Pale calcitic Taroko marble grey-white w/ soft diagonal cleavage veins & ledge AO
      const band = 0.5 + 0.5 * Math.sin(p[1] * 1.45 - p[2] * 0.38 + fbm(p[0] * 0.4, p[2] * 0.3, 43, 2) * 2.2);
      const crevice = smooth01(0.08, 0.35, Math.abs(Math.sin(p[1] * 0.92 + p[2] * 0.25)));
      const col = lerp3(hex("#C4CAC4"), hex("#E8ECE8"), band * 0.72);
      const ao = 0.80 + 0.20 * crevice;
      return [col[0] * ao, col[1] * ao, col[2] * ao];
    },
    { smooth: 38, mpt: 3.4 },
  );
  // Vegetated roadside concrete drainage ditch curb strip at base toe
  boxAt(a, CP, 3.05, -0.5, -14.5, 3.85, 0.25, 14.5, { bevel: 0.04, segs: 1, col: hex("#9EA4A8"), mpt: 3.0 });
  return a;
}

// ===========================================================================
// Main
// ===========================================================================
const BUILDERS = {
  carrier_depot_bay: buildCarrierDepot,
  taiwan_shophouse_qilou: buildQilou,
  fugang_island_ferry: buildFerry,
  fugang_coldchain_pier: buildColdchainPier,
  taitung_carp_hill_rail: buildCarpHillRail,
  guanshan_granary_compound: buildGranary,
  jupi_locker_bank: buildJupiLocker,
  taroko_cliff_face: buildTarokoCliff,
};

const onlyArg = process.argv.indexOf("--only");
const only = onlyArg >= 0 ? new Set(process.argv[onlyArg + 1].split(",")) : null;
const report = [];
for (const [name, fn] of Object.entries(BUILDERS)) {
  if (only && !only.has(name)) continue;
  const r = exportAsset(fn());
  report.push(r);
  console.log(
    `[arch-glb] ${name.padEnd(28)} ${String(r.tris).padStart(6)} tris ${String(r.verts).padStart(6)} verts ${(r.bytes / 1024).toFixed(1).padStart(8)} KB  mats=[${r.materials.join(",")}] (${r.ms} ms)`,
  );
}
if (!only) {
  const manifest = {
    version: "2.0.0-dev",
    generator: "scripts/build-v20-arch-glbs.mjs",
    sharedMaterialPool: Object.keys(SHARED_MATS),
    assets: report.map((r) => ({
      name: r.name,
      file: `assets/models-v2/${r.name}.glb`,
      bytes: r.bytes,
      tris: r.tris,
      verts: r.verts,
      materials: r.materials,
      primitives: r.prims,
      attributes: ["POSITION", "NORMAL", "TANGENT", "TEXCOORD_0", "COLOR_0"],
    })),
  };
  writeFileSync(resolve(OUT_DIR, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  const total = report.reduce((s, r) => s + r.bytes, 0);
  console.log(`[arch-glb] ${report.length} assets, ${(total / 1048576).toFixed(2)} MB total -> ${OUT_DIR}`);
}
