#!/usr/bin/env node
/**
 * WP20.3 — Deterministic High-Detail glTF 2.0 Compiler
 * (`scripts/build-v20-wp3-glbs.mjs` -> `public/assets/models-v2/*.glb`).
 *
 * Pure-Node (zero external deps) binary glTF 2.0 compiler building all 12 WP20.3 assets:
 *  Fleet (4 B2C light classes, heavyCoeRigCount === 0, safe-parody liveries only):
 *   1. fleet_t0_scooter.glb      (3,500–5,000 tris, articulated fork/wheels/lid/stand)
 *   2. fleet_t1_van.glb          (6,000–9,000 tris, articulated slide/tailgate doors)
 *   3. fleet_t2a_box35t.glb      (8,000–11,500 tris, 3.5t cab-forward + cam-lock rear doors)
 *   4. fleet_t2b_reefer35t.glb   (9,000–12,500 tris, FRP reefer + condenser + shore socket + PVC curtain)
 *  AI Traffic:
 *   5. traffic_sedan.glb         (1,800–2,800 tris, rounded passenger sedan)
 *   6. traffic_suv.glb           (1,800–2,800 tris, rounded compact SUV)
 *  Courier & Dolly:
 *   7. courier_avatar.glb        (5,500–8,000 tris, real glTF SKIN + 16 bones + 4 AnimationGroups!)
 *   8. courier_dolly.glb         (1,200–1,800 tris, tubular steel dolly + 4 casters + socketed parcel)
 *  1P LHD Cockpit:
 *   9. cockpit_lhd_v2.glb        (10,000–16,000 tris, swept beveled A-pillars, leather dash, 32-seg wheel, wipers, RTT mirrors)
 *  Subtropical Foliage (outward spherical-transferred vertex normals + dark interior AO):
 *  10. foliage_banyan.glb        (1,400–1,800 tris)
 *  11. foliage_coconut_palm.glb  (900–1,200 tris)
 *  12. foliage_bamboo_clump.glb  (1,100–1,500 tris)
 *
 * Usage: node scripts/build-v20-wp3-glbs.mjs [--only name1,name2]
 */

import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(new URL("..", import.meta.url).pathname);
const OUT_DIR = resolve(ROOT, "public/assets/models-v2");
mkdirSync(OUT_DIR, { recursive: true });

// ---------------------------------------------------------------------------
// Shared PBR Singleton Placeholder Table (matches src/rendering/pbrMaterialLibraryV2.ts)
// ---------------------------------------------------------------------------
const MATS = {
  pbrV2_vertexPaint:      { base: [1, 1, 1], metal: 0.0, rough: 0.52 },
  pbrV2_vertexMetal:      { base: [1, 1, 1], metal: 0.78, rough: 0.36 },
  pbrV2_vertexEmissive:   { base: [1, 1, 1], metal: 0.0, rough: 0.4, emissive: [1, 1, 1] },
  pbrV2_vehicleClearcoat: { base: [0.92, 0.94, 0.96], metal: 0.22, rough: 0.24 },
  pbrV2_fleetLiveryAtlas: { base: [1, 1, 1], metal: 0.16, rough: 0.24 },
  pbrV2_glassRefl:        { base: [0.18, 0.28, 0.38], metal: 0.08, rough: 0.07, alpha: 0.42 },
  pbrV2_corrugatedRoof:   { base: [0.76, 0.79, 0.82], metal: 0.65, rough: 0.40 },
  pbrV2_cockpitLeather:   { base: [1, 1, 1], metal: 0.04, rough: 0.62 },
  pbrV2_windshieldRain:   { base: [0.76, 0.86, 0.94], metal: 0.06, rough: 0.08, alpha: 0.08 },
  pbrV2_courierUniform:   { base: [1, 1, 1], metal: 0.02, rough: 0.78 },
  pbrV2_foliageBark:      { base: [1, 1, 1], metal: 0.0, rough: 0.88 },
  pbrV2_foliageAlpha:     { base: [1, 1, 1], metal: 0.0, rough: 0.78, alphaCut: true },
};

const VP = "pbrV2_vertexPaint";
const VM = "pbrV2_vertexMetal";
const VE = "pbrV2_vertexEmissive";
const VC = "pbrV2_vehicleClearcoat";
const FL = "pbrV2_fleetLiveryAtlas";
const GL = "pbrV2_glassRefl";
const CR = "pbrV2_corrugatedRoof";
const CL = "pbrV2_cockpitLeather";
const CU = "pbrV2_courierUniform";
const FB = "pbrV2_foliageBark";
const FA = "pbrV2_foliageAlpha";

// ---------------------------------------------------------------------------
// Math & Color Helpers
// ---------------------------------------------------------------------------
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const lerp = (a, b, t) => a + (b - a) * t;
const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const hex = (h, s = 1) => {
  const v = h.replace("#", "");
  return [0, 2, 4].map((i) => Math.pow(parseInt(v.slice(i, i + 2), 16) / 255, 2.2) * s);
};
const srgb = (h, s = 1) => hex(h, s);

function quatFromEulerXYZ(rx, ry, rz) {
  const cx = Math.cos(rx / 2), sx = Math.sin(rx / 2);
  const cy = Math.cos(ry / 2), sy = Math.sin(ry / 2);
  const cz = Math.cos(rz / 2), sz = Math.sin(rz / 2);
  return [
    sx * cy * cz + cx * sy * sz,
    cx * sy * cz - sx * cy * sz,
    cx * cy * sz + sx * sy * cz,
    cx * cy * cz - sx * sy * sz,
  ];
}
function quatFromAxisAngle(axis, ang) {
  const n = norm(axis);
  const s = Math.sin(ang / 2);
  return [n[0] * s, n[1] * s, n[2] * s, Math.cos(ang / 2)];
}
// Mirror quaternion for X-reflection (Babylon glTF RH->LH restoration): (-x, y, z) -> q' = (qx, -qy, -qz, qw)
const mirrorQuatX = (q) => [q[0], -q[1], -q[2], q[3]];

// ---------------------------------------------------------------------------
// Primitive Buffer & Node Graph Builder
// ---------------------------------------------------------------------------
class Prim {
  constructor(mat, tag = "") {
    this.mat = mat;
    this.tag = tag;
    this.pos = [];
    this.nrm = [];
    this.uv = [];
    this.col = [];
    this.idx = [];
    this.jnt = []; // optional 4x uint8 per vertex (for skinned meshes)
    this.wgt = []; // optional 4x float per vertex
  }
  get vcount() { return this.pos.length / 3; }
  addVert(p, n, uv, c, jnt = null, wgt = null) {
    const id = this.vcount;
    this.pos.push(p[0], p[1], p[2]);
    const nn = norm(n);
    this.nrm.push(nn[0], nn[1], nn[2]);
    this.uv.push(uv[0], uv[1]);
    this.col.push(c[0], c[1], c[2], 1);
    if (jnt && wgt) {
      this.jnt.push(jnt[0], jnt[1], jnt[2], jnt[3]);
      this.wgt.push(wgt[0], wgt[1], wgt[2], wgt[3]);
    }
    return id;
  }
  addTri(a, b, c) {
    // Enforce strict outward CW winding in Babylon-LH authored space so export X-mirror + swap
    // ALWAYS yields outward CCW glTF 2.0 faces (zero inside-out cabs, wheels, doors, or roofs!).
    const ax = this.pos[a * 3], ay = this.pos[a * 3 + 1], az = this.pos[a * 3 + 2];
    const ex = this.pos[b * 3] - ax, ey = this.pos[b * 3 + 1] - ay, ez = this.pos[b * 3 + 2] - az;
    const fx = this.pos[c * 3] - ax, fy = this.pos[c * 3 + 1] - ay, fz = this.pos[c * 3 + 2] - az;
    const cx = ey * fz - ez * fy, cy = ez * fx - ex * fz, cz = ex * fy - ey * fx;
    const nx = this.nrm[a * 3] + this.nrm[b * 3] + this.nrm[c * 3];
    const ny = this.nrm[a * 3 + 1] + this.nrm[b * 3 + 1] + this.nrm[c * 3 + 1];
    const nz = this.nrm[a * 3 + 2] + this.nrm[b * 3 + 2] + this.nrm[c * 3 + 2];
    if (cx * nx + cy * ny + cz * nz >= 0) this.idx.push(a, b, c);
    else this.idx.push(a, c, b);
  }
  addQuad(a, b, c, d) {
    this.addTri(a, b, c);
    this.addTri(a, c, d);
  }
}

class NodeBuilder {
  constructor(name, translation = [0, 0, 0], rotation = [0, 0, 0, 1]) {
    this.name = name;
    this.translation = translation;
    this.rotation = rotation;
    this.prims = new Map();
    this.children = [];
  }
  prim(mat, tag = "") {
    const k = `${mat}|${tag}`;
    if (!this.prims.has(k)) this.prims.set(k, new Prim(mat, tag));
    return this.prims.get(k);
  }
  child(name, translation = [0, 0, 0], rotation = [0, 0, 0, 1]) {
    const n = new NodeBuilder(name, translation, rotation);
    this.children.push(n);
    return n;
  }
}

// ---------------------------------------------------------------------------
// Smooth Geometry Primitives (authored in Babylon-local: +Y up, +Z forward)
// ---------------------------------------------------------------------------
function transformPt(p, rx = 0, ry = 0, rz = 0, t = [0, 0, 0]) {
  let [x, y, z] = p;
  if (rx) { const c = Math.cos(rx), s = Math.sin(rx); [y, z] = [y * c - z * s, y * s + z * c]; }
  if (ry) { const c = Math.cos(ry), s = Math.sin(ry); [x, z] = [x * c + z * s, -x * s + z * c]; }
  if (rz) { const c = Math.cos(rz), s = Math.sin(rz); [x, y] = [x * c - y * s, x * s + y * c]; }
  return [x + t[0], y + t[1], z + t[2]];
}
function transformDir(n, rx = 0, ry = 0, rz = 0) {
  return norm(transformPt(n, rx, ry, rz, [0, 0, 0]));
}

/** Smooth rounded box (cube-sphere subdivision with configurable radius & segments — ZERO sharp 90° cubes!). */
function addRoundedBox(node, mat, size, center, opts = {}) {
  const [sx, sy, sz] = size;
  const r = Math.min(opts.radius ?? 0.03, sx * 0.45, sy * 0.45, sz * 0.45);
  const seg = Math.max(1, opts.segs ?? 2);
  const col = opts.col ?? [1, 1, 1];
  const rx = opts.rx ?? 0, ry = opts.ry ?? 0, rz = opts.rz ?? 0;
  const tag = opts.tag ?? "";
  const p = node.prim(mat, tag);
  const jnt = opts.jnt ?? null;
  const wgt = opts.wgt ?? null;
  const hx = Math.max(0.001, sx * 0.5 - r);
  const hy = Math.max(0.001, sy * 0.5 - r);
  const hz = Math.max(0.001, sz * 0.5 - r);

  // Subdivided face grid projected onto inner box + spherical radius offset
  const N = seg * 2 + 1;
  const faces = [
    { u: [1, 0, 0], v: [0, 1, 0], w: [0, 0, 1] },
    { u: [-1, 0, 0], v: [0, 1, 0], w: [0, 0, -1] },
    { u: [0, 0, -1], v: [0, 1, 0], w: [1, 0, 0] },
    { u: [0, 0, 1], v: [0, 1, 0], w: [-1, 0, 0] },
    { u: [1, 0, 0], v: [0, 0, -1], w: [0, 1, 0] },
    { u: [1, 0, 0], v: [0, 0, 1], w: [0, -1, 0] },
  ];
  const sampleCoord = (i) => {
    if (i === 0) return -1;
    if (i === N) return 1;
    if (i <= seg) return -1 + (i / seg) * 0.35;
    if (i >= N - seg) return 1 - ((N - i) / seg) * 0.35;
    return 0;
  };
  const mpt = opts.mpt ?? 1.0;
  for (const f of faces) {
    const grid = [];
    for (let j = 0; j <= N; j++) {
      const row = [];
      const tv = sampleCoord(j);
      for (let i = 0; i <= N; i++) {
        const tu = sampleCoord(i);
        const dir = norm([
          f.u[0] * tu + f.v[0] * tv + f.w[0],
          f.u[1] * tu + f.v[1] * tv + f.w[1],
          f.u[2] * tu + f.v[2] * tv + f.w[2],
        ]);
        const cx = clamp(dir[0] * (hx + r), -hx, hx);
        const cy = clamp(dir[1] * (hy + r), -hy, hy);
        const cz = clamp(dir[2] * (hz + r), -hz, hz);
        // Project smoothly onto corner sphere around clamped inner box
        const corner = [cx, cy, cz];
        const raw = [
          f.u[0] * (tu * (hx + r)) + f.v[0] * (tv * (hy + r)) + f.w[0] * (f.w[0] ? (hx + r) : 0),
          f.u[1] * (tu * (hx + r)) + f.v[1] * (tv * (hy + r)) + f.w[1] * (f.w[1] ? (hy + r) : 0),
          f.u[2] * (tu * (hx + r)) + f.v[2] * (tv * (hy + r)) + f.w[2] * (f.w[2] ? (hz + r) : 0),
        ];
        // Map face param cleanly: corner zone bends smoothly around radius r
        const su = tu === -1 ? -1 : tu === 1 ? 1 : (Math.abs(tu) > 0.65 ? Math.sign(tu) * ((Math.abs(tu) - 0.65) / 0.35) : 0);
        const sv = tv === -1 ? -1 : tv === 1 ? 1 : (Math.abs(tv) > 0.65 ? Math.sign(tv) * ((Math.abs(tv) - 0.65) / 0.35) : 0);
        void raw;
        const inner = [
          Math.abs(f.w[0]) ? f.w[0] * hx : (Math.abs(f.u[0]) ? f.u[0] * (Math.abs(tu) <= 0.65 ? (tu / 0.65) * hx : Math.sign(tu) * hx) : (Math.abs(tu) <= 0.65 ? 0 : 0)),
          Math.abs(f.w[1]) ? f.w[1] * hy : (Math.abs(f.v[1]) ? f.v[1] * (Math.abs(tv) <= 0.65 ? (tv / 0.65) * hy : Math.sign(tv) * hy) : 0),
          Math.abs(f.w[2]) ? f.w[2] * hz : (Math.abs(f.u[2]) ? f.u[2] * (Math.abs(tu) <= 0.65 ? (tu / 0.65) * hz : Math.sign(tu) * hz) : (Math.abs(f.v[2]) ? f.v[2] * (Math.abs(tv) <= 0.65 ? (tv / 0.65) * hz : Math.sign(tv) * hz) : 0)),
        ];
        const bdir = norm([
          f.u[0] * su + f.v[0] * sv + f.w[0],
          f.u[1] * su + f.v[1] * sv + f.w[1],
          f.u[2] * su + f.v[2] * sv + f.w[2],
        ]);
        void corner;
        const lp = [inner[0] + bdir[0] * r, inner[1] + bdir[1] * r, inner[2] + bdir[2] * r];
        const wp = transformPt(lp, rx, ry, rz, center);
        const wn = transformDir(bdir, rx, ry, rz);
        const ao = opts.aoFn ? opts.aoFn(lp, bdir) : 1.0;
        const c = [col[0] * ao, col[1] * ao, col[2] * ao];
        const u = (tu * 0.5 + 0.5) * (Math.abs(f.u[0]) ? sx : Math.abs(f.u[1]) ? sy : sz) / mpt;
        const v = (tv * 0.5 + 0.5) * (Math.abs(f.v[0]) ? sx : Math.abs(f.v[1]) ? sy : sz) / mpt;
        row.push(p.addVert(wp, wn, [u, v], c, jnt, wgt));
      }
      grid.push(row);
    }
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        p.addQuad(grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]);
      }
    }
  }
}

/** Add a flat UV-mapped decal/livery/screen quad facing `normal`. */
function addQuadFace(node, mat, pts, nrm, uvs, col = [1, 1, 1], opts = {}) {
  const p = node.prim(mat, opts.tag ?? "");
  const ids = pts.map((pt, i) => p.addVert(pt, nrm, uvs[i], col, opts.jnt ?? null, opts.wgt ?? null));
  p.addQuad(ids[0], ids[1], ids[2], ids[3]);
}

/** Smooth cylinder / tapered capsule / tire / rim via lathe profile `[[radius, axisY], ...]`. */
function addLathe(node, mat, profile, segs, opts = {}) {
  const p = node.prim(mat, opts.tag ?? "");
  const col = opts.col ?? [1, 1, 1];
  const rx = opts.rx ?? 0, ry = opts.ry ?? 0, rz = opts.rz ?? 0;
  const center = opts.center ?? [0, 0, 0];
  const a0 = opts.a0 ?? 0, a1 = opts.a1 ?? Math.PI * 2;
  const closed = Math.abs(a1 - a0 - Math.PI * 2) < 1e-4;
  const jnt = opts.jnt ?? null, wgt = opts.wgt ?? null;
  const rings = [];
  for (let i = 0; i < profile.length; i++) {
    const [rad, y] = profile[i];
    const prev = profile[Math.max(0, i - 1)];
    const next = profile[Math.min(profile.length - 1, i + 1)];
    const dr = next[0] - prev[0];
    const dy = next[1] - prev[1];
    const row = [];
    for (let j = 0; j <= segs; j++) {
      const t = j / segs;
      const ang = lerp(a0, a1, t);
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const lp = [ca * rad, y, sa * rad];
      const ln = rad < 1e-4 ? [0, dy >= 0 ? (i === 0 ? -1 : 1) : -1, 0] : norm([ca * dy, -dr, sa * dy]);
      const wp = transformPt(lp, rx, ry, rz, center);
      const wn = transformDir(ln, rx, ry, rz);
      const ao = opts.aoFn ? opts.aoFn(lp, ln) : 1.0;
      const c = opts.colFn ? opts.colFn(lp, i, profile.length) : [col[0] * ao, col[1] * ao, col[2] * ao];
      row.push(p.addVert(wp, wn, [t, i / Math.max(1, profile.length - 1)], c, jnt, wgt));
    }
    rings.push(row);
  }
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < segs; j++) {
      p.addQuad(rings[i][j], rings[i + 1][j], rings[i + 1][j + 1], rings[i][j + 1]);
    }
  }
  void closed;
}

/** Add a smooth torus (tires, steering wheel rim, gaskets, handrails). */
function addTorus(node, mat, R, r, majSeg, minSeg, opts = {}) {
  const p = node.prim(mat, opts.tag ?? "");
  const col = opts.col ?? [1, 1, 1];
  const rx = opts.rx ?? 0, ry = opts.ry ?? 0, rz = opts.rz ?? 0;
  const center = opts.center ?? [0, 0, 0];
  const a0 = opts.a0 ?? 0, a1 = opts.a1 ?? Math.PI * 2;
  const jnt = opts.jnt ?? null, wgt = opts.wgt ?? null;
  const rings = [];
  for (let i = 0; i <= majSeg; i++) {
    const u = lerp(a0, a1, i / majSeg);
    const cu = Math.cos(u), su = Math.sin(u);
    const row = [];
    for (let j = 0; j <= minSeg; j++) {
      const v = (j / minSeg) * Math.PI * 2;
      const cv = Math.cos(v), sv = Math.sin(v);
      const lp = [(R + r * cv) * cu, r * sv, (R + r * cv) * su];
      const ln = [cv * cu, sv, cv * su];
      const wp = transformPt(lp, rx, ry, rz, center);
      const wn = transformDir(ln, rx, ry, rz);
      const ao = opts.aoFn ? opts.aoFn(lp, ln) : 1.0;
      row.push(p.addVert(wp, wn, [i / majSeg, j / minSeg], [col[0] * ao, col[1] * ao, col[2] * ao], jnt, wgt));
    }
    rings.push(row);
  }
  for (let i = 0; i < majSeg; i++) {
    for (let j = 0; j < minSeg; j++) {
      p.addQuad(rings[i][j], rings[i + 1][j], rings[i + 1][j + 1], rings[i][j + 1]);
    }
  }
}

/** Add a swept smooth tube along 3D control points. */
function addTube(node, mat, pts, radFn, segs = 10, opts = {}) {
  const p = node.prim(mat, opts.tag ?? "");
  const col = opts.col ?? [1, 1, 1];
  const jnt = opts.jnt ?? null, wgt = opts.wgt ?? null;
  const rings = [];
  for (let i = 0; i < pts.length; i++) {
    const cur = pts[i];
    const prv = pts[Math.max(0, i - 1)];
    const nxt = pts[Math.min(pts.length - 1, i + 1)];
    const tan = norm(sub(nxt, prv));
    const up = Math.abs(tan[1]) > 0.92 ? [0, 0, 1] : [0, 1, 0];
    const right = norm(cross(up, tan));
    const fwd = norm(cross(tan, right));
    const rad = typeof radFn === "function" ? radFn(i / Math.max(1, pts.length - 1)) : radFn;
    const row = [];
    for (let j = 0; j <= segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const d = add(mul(right, ca), mul(fwd, sa));
      const pt = add(cur, mul(d, rad));
      const ao = opts.aoFn ? opts.aoFn(pt, d) : 1.0;
      const c = opts.colFn ? opts.colFn(i / Math.max(1, pts.length - 1), d) : [col[0] * ao, col[1] * ao, col[2] * ao];
      row.push(p.addVert(pt, d, [j / segs, i / Math.max(1, pts.length - 1)], c, jnt, wgt));
    }
    rings.push(row);
  }
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < segs; j++) {
      p.addQuad(rings[i][j], rings[i + 1][j], rings[i + 1][j + 1], rings[i][j + 1]);
    }
  }
  if (opts.caps !== false && pts.length >= 2) {
    const c0 = p.addVert(pts[0], mul(norm(sub(pts[1], pts[0])), -1), [0.5, 0.5], col, jnt, wgt);
    for (let j = 0; j < segs; j++) p.addTri(c0, rings[0][j + 1], rings[0][j]);
    const last = rings.length - 1;
    const c1 = p.addVert(pts[pts.length - 1], norm(sub(pts[pts.length - 1], pts[pts.length - 2])), [0.5, 0.5], col, jnt, wgt);
    for (let j = 0; j < segs; j++) p.addTri(c1, rings[last][j], rings[last][j + 1]);
  }
}

/** Smooth lofted wheel with rounded rubber tire, recessed rim, spokes & lug nuts (axis along X). */
function addWheel(node, radius, width, segs = 24, dual = false) {
  const offsets = dual ? [-width * 0.58, width * 0.58] : [0];
  for (const xo of offsets) {
    const rimR = radius * 0.58;
    const tubeR = (radius - rimR) * 0.52;
    const tireMaj = rimR + tubeR * 0.92;
    addTorus(node, VP, tireMaj, tubeR, segs, 10, { center: [xo, 0, 0], rz: Math.PI / 2, col: srgb("#1D2024") });
    // Tire sidewall fill & rim barrel
    const prof = [
      [0.01, -width * 0.42],
      [rimR * 0.45, -width * 0.42],
      [rimR * 0.95, -width * 0.36],
      [rimR, width * 0.36],
      [rimR * 0.45, width * 0.42],
      [0.01, width * 0.42],
    ];
    addLathe(node, VM, prof, Math.max(14, Math.floor(segs * 0.7)), { center: [xo, 0, 0], rz: Math.PI / 2, col: srgb("#B5BCC4") });
    // Hub cap + 5 lug nuts on outer face
    const sgn = dual ? Math.sign(xo) || 1 : 1;
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      addRoundedBox(node, VM, [0.025, 0.026, 0.026], [xo + sgn * width * 0.43, Math.cos(a) * rimR * 0.42, Math.sin(a) * rimR * 0.42], { radius: 0.008, segs: 1, col: srgb("#D4D9DF") });
    }
  }
}

/** Add a smooth closed elliptical loft along Z (perfect for scooter fairings, curved van noses, reefer pods, bodies). */
function addLoftZ(node, mat, sections, radSegs = 20, opts = {}) {
  const p = node.prim(mat, opts.tag ?? "");
  const col = opts.col ?? [1, 1, 1];
  const jnt = opts.jnt ?? null, wgt = opts.wgt ?? null;
  const rings = [];
  for (let i = 0; i < sections.length; i++) {
    const s = sections[i]; // { z, cx?, cy, rx, ry, power? }
    const cx = s.cx ?? 0;
    const pow = s.power ?? 2.4; // superellipse exponent (>2 = soft rounded automotive squircle!)
    const row = [];
    for (let j = 0; j <= radSegs; j++) {
      const ang = (j / radSegs) * Math.PI * 2;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const sx = Math.sign(ca) * Math.pow(Math.abs(ca), 2 / pow) * s.rx;
      const sy = Math.sign(sa) * Math.pow(Math.abs(sa), 2 / pow) * s.ry;
      const wp = [cx + sx, s.cy + sy, s.z];
      const wn = norm([ca / Math.max(0.01, s.rx), sa / Math.max(0.01, s.ry), 0]);
      const ao = opts.aoFn ? opts.aoFn(wp, wn) : 1.0;
      const c = opts.colFn ? opts.colFn(wp, wn) : [col[0] * ao, col[1] * ao, col[2] * ao];
      row.push(p.addVert(wp, wn, [j / radSegs, i / Math.max(1, sections.length - 1)], c, jnt, wgt));
    }
    rings.push(row);
  }
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < radSegs; j++) {
      p.addQuad(rings[i][j], rings[i + 1][j], rings[i + 1][j + 1], rings[i][j + 1]);
    }
  }
  // Smooth end caps
  if (opts.caps !== false) {
    const s0 = sections[0];
    const c0 = p.addVert([s0.cx ?? 0, s0.cy, s0.z], [0, 0, -1], [0.5, 0.5], col, jnt, wgt);
    for (let j = 0; j < radSegs; j++) p.addTri(c0, rings[0][j + 1], rings[0][j]);
    const sl = sections[sections.length - 1];
    const cl = p.addVert([sl.cx ?? 0, sl.cy, sl.z], [0, 0, 1], [0.5, 0.5], col, jnt, wgt);
    const L = rings.length - 1;
    for (let j = 0; j < radSegs; j++) p.addTri(cl, rings[L][j], rings[L][j + 1]);
  }
}

/** Recompute smooth vertex normals weighted by face area for a primitive (keeps curved lofts silky). */
function recomputeSmoothNormals(prim) {
  const n = prim.vcount;
  const acc = new Float32Array(n * 3);
  const { pos, idx } = prim;
  for (let t = 0; t < idx.length; t += 3) {
    const i0 = idx[t] * 3, i1 = idx[t + 1] * 3, i2 = idx[t + 2] * 3;
    const ax = pos[i1] - pos[i0], ay = pos[i1 + 1] - pos[i0 + 1], az = pos[i1 + 2] - pos[i0 + 2];
    const bx = pos[i2] - pos[i0], by = pos[i2 + 1] - pos[i0 + 1], bz = pos[i2 + 2] - pos[i0 + 2];
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    for (const k of [i0, i1, i2]) { acc[k] += nx; acc[k + 1] += ny; acc[k + 2] += nz; }
  }
  for (let i = 0; i < n; i++) {
    const l = Math.hypot(acc[i * 3], acc[i * 3 + 1], acc[i * 3 + 2]);
    if (l > 1e-8) {
      prim.nrm[i * 3] = acc[i * 3] / l;
      prim.nrm[i * 3 + 1] = acc[i * 3 + 1] / l;
      prim.nrm[i * 3 + 2] = acc[i * 3 + 2] / l;
    }
  }
}

/** Compute VEC4 tangents from mirrored positions + UVs + normals. */
function computeTangents(pos, nrm, uv, idx) {
  const n = pos.length / 3;
  const tan = new Float32Array(n * 3);
  const bit = new Float32Array(n * 3);
  for (let t = 0; t < idx.length; t += 3) {
    const i0 = idx[t], i1 = idx[t + 1], i2 = idx[t + 2];
    const x1 = pos[i1 * 3] - pos[i0 * 3], y1 = pos[i1 * 3 + 1] - pos[i0 * 3 + 1], z1 = pos[i1 * 3 + 2] - pos[i0 * 3 + 2];
    const x2 = pos[i2 * 3] - pos[i0 * 3], y2 = pos[i2 * 3 + 1] - pos[i0 * 3 + 1], z2 = pos[i2 * 3 + 2] - pos[i0 * 3 + 2];
    const s1 = uv[i1 * 2] - uv[i0 * 2], t1 = uv[i1 * 2 + 1] - uv[i0 * 2 + 1];
    const s2 = uv[i2 * 2] - uv[i0 * 2], t2 = uv[i2 * 2 + 1] - uv[i0 * 2 + 1];
    const det = s1 * t2 - s2 * t1;
    if (Math.abs(det) < 1e-8) continue;
    const r = 1 / det;
    const tx = (t2 * x1 - t1 * x2) * r, ty = (t2 * y1 - t1 * y2) * r, tz = (t2 * z1 - t1 * z2) * r;
    const bx = (s1 * x2 - s2 * x1) * r, by = (s1 * y2 - s2 * y1) * r, bz = (s1 * z2 - s2 * z1) * r;
    for (const k of [i0, i1, i2]) {
      tan[k * 3] += tx; tan[k * 3 + 1] += ty; tan[k * 3 + 2] += tz;
      bit[k * 3] += bx; bit[k * 3 + 1] += by; bit[k * 3 + 2] += bz;
    }
  }
  const out = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const N = [nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]];
    let T = [tan[i * 3], tan[i * 3 + 1], tan[i * 3 + 2]];
    const d = dot(N, T);
    T = [T[0] - N[0] * d, T[1] - N[1] * d, T[2] - N[2] * d];
    let l = Math.hypot(T[0], T[1], T[2]);
    if (l < 1e-6) {
      const ref = Math.abs(N[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      T = norm(cross(ref, N));
    } else {
      T = mul(T, 1 / l);
    }
    const B = [bit[i * 3], bit[i * 3 + 1], bit[i * 3 + 2]];
    const w = dot(cross(N, T), B) < 0 ? -1 : 1;
    out[i * 4] = T[0]; out[i * 4 + 1] = T[1]; out[i * 4 + 2] = T[2]; out[i * 4 + 3] = w;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Binary glTF 2.0 Exporter (supports Node hierarchies, Skins & AnimationGroups!)
// ---------------------------------------------------------------------------
function exportGlb(fileName, rootNode, opts = {}) {
  const chunks = [];
  let offset = 0;
  const pad4 = () => {
    const rem = offset % 4;
    if (rem) {
      const p = Buffer.alloc(4 - rem);
      chunks.push(p);
      offset += p.length;
    }
  };
  const bufferViews = [];
  const accessors = [];
  const pushData = (typed, target) => {
    pad4();
    const buf = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
    const bv = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: buf.length, ...(target ? { target } : {}) });
    chunks.push(buf);
    offset += buf.length;
    return bv;
  };
  const pushAcc = (typed, componentType, type, count, target, minmax = false) => {
    const bv = pushData(typed, target);
    const acc = { bufferView: bv, componentType, count, type };
    if (minmax) {
      const dim = type === "VEC3" ? 3 : type === "VEC4" ? 4 : 1;
      const mn = new Array(dim).fill(Infinity);
      const mx = new Array(dim).fill(-Infinity);
      for (let i = 0; i < count; i++) {
        for (let k = 0; k < dim; k++) {
          const v = typed[i * dim + k];
          if (v < mn[k]) mn[k] = v;
          if (v > mx[k]) mx[k] = v;
        }
      }
      acc.min = mn;
      acc.max = mx;
    }
    const id = accessors.length;
    accessors.push(acc);
    return id;
  };

  const matMap = new Map();
  const materials = [];
  const ensureMat = (matName) => {
    if (matMap.has(matName)) return matMap.get(matName);
    const spec = MATS[matName];
    if (!spec) throw new Error(`Unknown material placeholder: ${matName}`);
    const def = {
      name: matName,
      pbrMetallicRoughness: {
        baseColorFactor: [...spec.base, spec.alpha ?? 1],
        metallicFactor: spec.metal,
        roughnessFactor: spec.rough,
      },
    };
    if (spec.emissive) def.emissiveFactor = spec.emissive;
    if (spec.alpha !== undefined) def.alphaMode = "BLEND";
    if (spec.alphaCut) { def.alphaMode = "MASK"; def.alphaCutoff = 0.42; def.doubleSided = true; }
    const id = materials.length;
    materials.push(def);
    matMap.set(matName, id);
    return id;
  };

  const nodes = [];
  const meshes = [];
  let totalTris = 0, totalVerts = 0;

  const skinSpec = opts.skin ?? null;
  let skinIndex = null;
  let jointNodeIndices = [];

  // Emit skeleton joint nodes first if skinned
  const buildJoints = (joints, parentBindPos) => {
    const ids = joints.map((j) => {
      const idx = nodes.length;
      const localT = sub(j.pos, parentBindPos[j.parent] ?? [0, 0, 0]);
      nodes.push({
        name: j.name,
        translation: [-localT[0], localT[1], localT[2]], // mirror X for glTF RH->LH
        rotation: [0, 0, 0, 1],
        children: [],
      });
      return idx;
    });
    joints.forEach((j, i) => {
      if (j.parent >= 0) nodes[ids[j.parent]].children.push(ids[i]);
    });
    return ids;
  };

  let skelRootNodeIdx = null;
  if (skinSpec) {
    const bindPos = skinSpec.joints.map((j) => j.pos);
    jointNodeIndices = buildJoints(skinSpec.joints, bindPos);
    skelRootNodeIdx = jointNodeIndices[0];
    // Inverse bind matrices (column-major 4x4 translation -mirroredBindPos)
    const ibm = new Float32Array(skinSpec.joints.length * 16);
    skinSpec.joints.forEach((j, i) => {
      const off = i * 16;
      ibm[off + 0] = 1; ibm[off + 5] = 1; ibm[off + 10] = 1; ibm[off + 15] = 1;
      ibm[off + 12] = j.pos[0]; // -(-x) = +x!
      ibm[off + 13] = -j.pos[1];
      ibm[off + 14] = -j.pos[2];
    });
    const ibmAcc = pushAcc(ibm, 5126, "MAT4", skinSpec.joints.length, undefined, false);
    skinIndex = 0;
    opts._skins = [{ inverseBindMatrices: ibmAcc, joints: jointNodeIndices, skeleton: skelRootNodeIdx }];
  }

  const visitNode = (nb, attachSkin = false) => {
    const nodeIdx = nodes.length;
    const nodeObj = {
      name: nb.name,
      translation: [-nb.translation[0], nb.translation[1], nb.translation[2]],
      rotation: mirrorQuatX(nb.rotation),
      children: [],
    };
    nodes.push(nodeObj);

    const primList = [...nb.prims.values()].filter((pr) => pr.idx.length > 0);
    if (primList.length > 0) {
      const gltfPrims = [];
      for (const pr of primList) {
        const n = pr.vcount;
        const posM = new Float32Array(n * 3);
        const nrmM = new Float32Array(n * 3);
        const uvF = new Float32Array(n * 2);
        const colF = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) {
          posM[i * 3] = -pr.pos[i * 3];
          posM[i * 3 + 1] = pr.pos[i * 3 + 1];
          posM[i * 3 + 2] = pr.pos[i * 3 + 2];
          nrmM[i * 3] = -pr.nrm[i * 3];
          nrmM[i * 3 + 1] = pr.nrm[i * 3 + 1];
          nrmM[i * 3 + 2] = pr.nrm[i * 3 + 2];
          uvF[i * 2] = pr.uv[i * 2];
          uvF[i * 2 + 1] = pr.uv[i * 2 + 1];
          colF[i * 4] = pr.col[i * 4];
          colF[i * 4 + 1] = pr.col[i * 4 + 1];
          colF[i * 4 + 2] = pr.col[i * 4 + 2];
          colF[i * 4 + 3] = pr.col[i * 4 + 3];
        }
        // Swap triangle winding (a, c, b) to compensate for X mirror
        const idxArr = new Uint32Array(pr.idx.length);
        for (let t = 0; t < pr.idx.length; t += 3) {
          idxArr[t] = pr.idx[t];
          idxArr[t + 1] = pr.idx[t + 2];
          idxArr[t + 2] = pr.idx[t + 1];
        }
        const tangF = computeTangents(posM, nrmM, uvF, idxArr);
        const attrs = {
          POSITION: pushAcc(posM, 5126, "VEC3", n, 34962, true),
          NORMAL: pushAcc(nrmM, 5126, "VEC3", n, 34962, false),
          TANGENT: pushAcc(tangF, 5126, "VEC4", n, 34962, false),
          TEXCOORD_0: pushAcc(uvF, 5126, "VEC2", n, 34962, false),
          COLOR_0: pushAcc(colF, 5126, "VEC4", n, 34962, false),
        };
        if (attachSkin && pr.jnt.length === n * 4) {
          const jArr = new Uint8Array(pr.jnt);
          const wArr = new Float32Array(pr.wgt);
          attrs.JOINTS_0 = pushAcc(jArr, 5121, "VEC4", n, 34962, false);
          attrs.WEIGHTS_0 = pushAcc(wArr, 5126, "VEC4", n, 34962, false);
        }
        const idxAcc = pushAcc(idxArr, 5125, "SCALAR", idxArr.length, 34963, false);
        totalTris += idxArr.length / 3;
        totalVerts += n;
        gltfPrims.push({ attributes: attrs, indices: idxAcc, material: ensureMat(pr.mat) });
      }
      if (gltfPrims.length === 1) {
        const meshIdx = meshes.length;
        meshes.push({ name: `${nb.name}_${primList[0].mat}${primList[0].tag ? "_" + primList[0].tag : ""}`, primitives: gltfPrims });
        nodeObj.mesh = meshIdx;
        if (attachSkin && skinIndex !== null) nodeObj.skin = skinIndex;
      } else {
        // One child node per primitive so every node name keeps its material & `_tint` tag cleanly
        primList.forEach((pr, pi) => {
          const meshIdx = meshes.length;
          const mname = `${nb.name}_${pr.mat}${pr.tag ? "_" + pr.tag : ""}`;
          meshes.push({ name: mname, primitives: [gltfPrims[pi]] });
          const cIdx = nodes.length;
          const cn = { name: mname, mesh: meshIdx };
          if (attachSkin && skinIndex !== null) cn.skin = skinIndex;
          nodes.push(cn);
          nodeObj.children.push(cIdx);
        });
      }
    }
    for (const ch of nb.children) nodeObj.children.push(visitNode(ch, false));
    if (nodeObj.children.length === 0) delete nodeObj.children;
    return nodeIdx;
  };

  const rootIdx = visitNode(rootNode, Boolean(skinSpec));
  const sceneNodes = skelRootNodeIdx !== null ? [rootIdx, skelRootNodeIdx] : [rootIdx];

  // Emit animations (keyframed joint rotations & root bob translations)
  const animations = [];
  if (skinSpec && opts.animations) {
    const jointNameToIdx = new Map(skinSpec.joints.map((j, i) => [j.name, jointNodeIndices[i]]));
    for (const anim of opts.animations) {
      const samplers = [];
      const channels = [];
      for (const ch of anim.channels) {
        const targetNode = jointNameToIdx.get(ch.joint);
        if (targetNode === undefined) continue;
        const tAcc = pushAcc(new Float32Array(ch.times), 5126, "SCALAR", ch.times.length, undefined, true);
        if (ch.path === "rotation") {
          const vals = new Float32Array(ch.values.length * 4);
          ch.values.forEach((q, k) => {
            const mq = mirrorQuatX(q);
            vals.set(mq, k * 4);
          });
          const vAcc = pushAcc(vals, 5126, "VEC4", ch.values.length, undefined, false);
          const sIdx = samplers.length;
          samplers.push({ input: tAcc, interpolation: "LINEAR", output: vAcc });
          channels.push({ sampler: sIdx, target: { node: targetNode, path: "rotation" } });
        } else {
          const vals = new Float32Array(ch.values.length * 3);
          ch.values.forEach((v, k) => vals.set([-v[0], v[1], v[2]], k * 3));
          const vAcc = pushAcc(vals, 5126, "VEC3", ch.values.length, undefined, false);
          const sIdx = samplers.length;
          samplers.push({ input: tAcc, interpolation: "LINEAR", output: vAcc });
          channels.push({ sampler: sIdx, target: { node: targetNode, path: "translation" } });
        }
      }
      animations.push({ name: anim.name, samplers, channels });
    }
  }

  pad4();
  const binChunk = Buffer.concat(chunks);
  const gltf = {
    asset: { version: "2.0", generator: "scripts/build-v20-wp3-glbs.mjs" },
    scene: 0,
    scenes: [{ nodes: sceneNodes }],
    nodes,
    meshes,
    materials,
    bufferViews,
    accessors,
    buffers: [{ byteLength: binChunk.length }],
    ...(opts._skins ? { skins: opts._skins } : {}),
    ...(animations.length ? { animations } : {}),
  };
  let jsonBuf = Buffer.from(JSON.stringify(gltf), "utf8");
  const jpad = (4 - (jsonBuf.length % 4)) % 4;
  if (jpad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jpad, 0x20)]);
  const totalLen = 12 + 8 + jsonBuf.length + 8 + binChunk.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLen, 8);
  const jHdr = Buffer.alloc(8);
  jHdr.writeUInt32LE(jsonBuf.length, 0);
  jHdr.writeUInt32LE(0x4e4f534a, 4);
  const bHdr = Buffer.alloc(8);
  bHdr.writeUInt32LE(binChunk.length, 0);
  bHdr.writeUInt32LE(0x004e4942, 4);
  const full = Buffer.concat([header, jHdr, jsonBuf, bHdr, binChunk]);
  const outPath = resolve(OUT_DIR, fileName);
  writeFileSync(outPath, full);
  return {
    file: `assets/models-v2/${fileName}`,
    bytes: statSync(outPath).size,
    tris: Math.round(totalTris),
    verts: totalVerts,
    materials: materials.map((m) => m.name),
    animations: animations.map((a) => a.name),
    childNodes: rootNode.children.map((c) => c.name),
  };
}

// ===========================================================================
// 1. fleet_t0_scooter.glb — 125cc Taiwan courier scooter (~3,900 tris)
// ===========================================================================
function buildScooter() {
  const root = new NodeBuilder("fleet_t0_scooter");
  const body = root.child("body_shell");
  // Lofted curved front apron & legshield
  addLoftZ(body, VC, [
    { z: 0.34, cy: 0.56, rx: 0.24, ry: 0.34, power: 2.8 },
    { z: 0.48, cy: 0.62, rx: 0.25, ry: 0.36, power: 2.6 },
    { z: 0.64, cy: 0.64, rx: 0.23, ry: 0.32, power: 2.2 },
    { z: 0.78, cy: 0.68, rx: 0.16, ry: 0.20, power: 2.0 },
  ], 18, { col: srgb("#0E7A5F") });
  // Curved side body & rear tail fairing
  addLoftZ(body, VC, [
    { z: -0.78, cy: 0.58, rx: 0.18, ry: 0.16, power: 2.2 },
    { z: -0.52, cy: 0.57, rx: 0.24, ry: 0.20, power: 2.5 },
    { z: -0.22, cy: 0.55, rx: 0.22, ry: 0.18, power: 2.5 },
    { z: -0.02, cy: 0.42, rx: 0.20, ry: 0.14, power: 2.6 },
  ], 18, { col: srgb("#0E7A5F") });
  // Recessed LED headlamp & amber turn lenses
  addRoundedBox(body, VE, [0.18, 0.10, 0.06], [0, 0.78, 0.73], { radius: 0.02, segs: 2, col: srgb("#FFF8DC") });
  for (const sx of [-0.15, 0.15]) {
    addRoundedBox(body, VE, [0.06, 0.04, 0.04], [sx, 0.72, 0.69], { radius: 0.012, segs: 1, col: srgb("#F59E0B") });
    addRoundedBox(body, VE, [0.05, 0.05, 0.04], [sx, 0.62, -0.76], { radius: 0.012, segs: 1, col: srgb("#EF4444") });
  }
  addRoundedBox(body, VE, [0.12, 0.06, 0.04], [0, 0.62, -0.78], { radius: 0.012, segs: 1, col: srgb("#DC2626") });
  // Ribbed flat rubber floorboard + cargo_floorboard_slot anchor
  addRoundedBox(body, VP, [0.39, 0.06, 0.46], [0, 0.25, 0.14], { radius: 0.02, segs: 2, col: srgb("#2A2E34") });
  for (let i = -2; i <= 2; i++) {
    addRoundedBox(body, VP, [0.33, 0.014, 0.022], [0, 0.285, 0.14 + i * 0.07], { radius: 0.005, segs: 1, col: srgb("#1B1E22") });
  }
  root.child("cargo_floorboard_slot", [0, 0.29, 0.14]);
  // Sculpted vinyl dual-step seat
  addLoftZ(body, VP, [
    { z: -0.66, cy: 0.75, rx: 0.15, ry: 0.075, power: 2.6 },
    { z: -0.44, cy: 0.73, rx: 0.18, ry: 0.08, power: 2.6 },
    { z: -0.18, cy: 0.68, rx: 0.16, ry: 0.075, power: 2.4 },
    { z: -0.02, cy: 0.65, rx: 0.12, ry: 0.06, power: 2.2 },
  ], 16, { col: srgb("#2B3038") });
  // CVT cover & muffler exhaust
  addRoundedBox(body, VM, [0.09, 0.14, 0.36], [-0.14, 0.24, -0.42], { radius: 0.04, segs: 2, col: srgb("#646B73") });
  addTube(body, VM, [[0.14, 0.20, -0.22], [0.18, 0.22, -0.48], [0.19, 0.30, -0.72]], (t) => 0.028 + t * 0.018, 10, { col: srgb("#474C52") });
  // Rear steel rack + beveled FRP delivery trunk
  addTube(body, VM, [[-0.14, 0.72, -0.64], [-0.18, 0.76, -0.96], [0.18, 0.76, -0.96], [0.14, 0.72, -0.64]], 0.014, 8, { col: srgb("#3A4048") });
  addRoundedBox(body, VC, [0.46, 0.34, 0.44], [0, 0.96, -0.84], { radius: 0.04, segs: 2, col: srgb("#0E7A5F") });
  addQuadFace(body, FL, [
    [-0.232, 0.84, -1.02], [-0.232, 0.84, -0.66], [-0.232, 1.04, -0.66], [-0.232, 1.04, -1.02],
  ], [-1, 0, 0], [[0.0, 0.24], [0.76, 0.24], [0.76, 0.02], [0.0, 0.02]]);
  addQuadFace(body, FL, [
    [0.232, 0.84, -0.66], [0.232, 0.84, -1.02], [0.232, 1.04, -1.02], [0.232, 1.04, -0.66],
  ], [1, 0, 0], [[0.0, 0.24], [0.76, 0.24], [0.76, 0.02], [0.0, 0.02]]);
  const lid = root.child("rear_box_lid", [0, 1.13, -0.62]);
  addRoundedBox(lid, VC, [0.48, 0.09, 0.46], [0, 0.03, -0.22], { radius: 0.035, segs: 2, col: srgb("#FACC15") });

  // Steering fork pivot + handlebars + gauge pod + dual round chrome stalk mirrors
  const steer = root.child("steer_fork_pivot", [0, 0.22, 0.62]);
  for (const sx of [-0.09, 0.09]) {
    addTube(steer, VM, [[sx, 0.0, 0.0], [sx, 0.56, -0.14]], 0.022, 10, { col: srgb("#9CA3AF") });
  }
  addRoundedBox(steer, VC, [0.34, 0.14, 0.18], [0, 0.80, -0.14], { radius: 0.04, segs: 2, col: srgb("#0E7A5F") });
  addRoundedBox(steer, VE, [0.16, 0.06, 0.03], [0, 0.83, -0.23], { radius: 0.01, segs: 1, col: srgb("#38BDF8") });
  addTube(steer, VP, [[-0.31, 0.78, -0.18], [-0.14, 0.80, -0.14], [0.14, 0.80, -0.14], [0.31, 0.78, -0.18]], 0.019, 10, { col: srgb("#23272E") });
  for (const sx of [-1, 1]) {
    addTube(steer, VM, [[sx * 0.22, 0.81, -0.16], [sx * 0.27, 0.99, -0.14], [sx * 0.31, 1.04, -0.14]], 0.008, 8, { col: srgb("#D1D5DB") });
    addLathe(steer, VM, [[0.0, -0.015], [0.055, -0.012], [0.058, 0.0], [0.052, 0.012], [0.0, 0.014]], 14, { center: [sx * 0.31, 1.05, -0.14], rx: Math.PI / 2, col: srgb("#E5E7EB") });
  }
  const wF = steer.child("wheel_front", [0, 0, 0]);
  addWheel(wF, 0.22, 0.10, 24, false);
  const wR = root.child("wheel_rear", [0, 0.22, -0.60]);
  addWheel(wR, 0.22, 0.11, 24, false);
  const stand = root.child("kickstand_pivot", [0, 0.19, -0.24]);
  addTube(stand, VM, [[-0.12, 0, 0], [-0.14, -0.19, -0.04], [0.14, -0.19, -0.04], [0.12, 0, 0]], 0.012, 8, { col: srgb("#2B3036") });
  return exportGlb("fleet_t0_scooter.glb", root);
}

// ===========================================================================
// 2. fleet_t1_van.glb — Rounded Taiwan B2C light delivery van (~7,200 tris)
// ===========================================================================
function buildT1Van() {
  const root = new NodeBuilder("fleet_t1_van");
  const body = root.child("van_body");
  // Smooth superellipse body shell from rear (-2.02) to sloped nose (+2.02)
  addLoftZ(body, VC, [
    { z: -2.02, cy: 1.12, rx: 0.80, ry: 0.74, power: 4.0 },
    { z: -1.86, cy: 1.13, rx: 0.87, ry: 0.77, power: 3.8 },
    { z: 0.78,  cy: 1.14, rx: 0.88, ry: 0.79, power: 3.8 },
    { z: 1.38,  cy: 1.04, rx: 0.85, ry: 0.68, power: 3.4 },
    { z: 1.72,  cy: 0.82, rx: 0.82, ry: 0.44, power: 3.0 },
    { z: 2.02,  cy: 0.74, rx: 0.76, ry: 0.34, power: 2.8 },
  ], 28, { col: srgb("#F4F6F5") });
  // Lower bumper & rub-strips
  addRoundedBox(body, VP, [1.78, 0.24, 0.26], [0, 0.42, 1.94], { radius: 0.06, segs: 2, col: srgb("#2C323B") });
  addRoundedBox(body, VP, [1.78, 0.22, 0.22], [0, 0.42, -1.94], { radius: 0.05, segs: 2, col: srgb("#2C323B") });
  for (const sx of [-1, 1]) {
    addRoundedBox(body, VP, [0.05, 0.09, 3.30], [sx * 0.875, 0.68, -0.10], { radius: 0.02, segs: 1, col: srgb("#2C323B") });
    // Beveled wheel arch flares (upright semicircle in YZ plane straddling each tire!)
    for (const wz of [-1.26, 1.28]) {
      addTorus(body, VP, 0.38, 0.042, 16, 8, { center: [sx * 0.84, 0.32, wz], rz: Math.PI / 2, a0: -Math.PI * 0.5, a1: Math.PI * 0.5, col: srgb("#2C323B") });
    }
    // Aero door mirror
    addTube(body, VP, [[sx * 0.84, 1.24, 1.12], [sx * 0.99, 1.28, 1.10]], 0.02, 8, { col: srgb("#232830") });
    addRoundedBox(body, VP, [0.09, 0.22, 0.14], [sx * 1.02, 1.32, 1.08], { radius: 0.025, segs: 2, col: srgb("#232830") });
    // Side window
    addRoundedBox(body, GL, [0.04, 0.44, 0.78], [sx * 0.86, 1.40, 0.88], { radius: 0.015, segs: 1 });
    // Side parody courier livery panel (山貓宅急送 emerald row 0, +0.015 m proud of superellipse)
    const nx = sx;
    addQuadFace(body, FL, [
      [sx * 0.900, 0.78, sx > 0 ? 0.25 : -1.78],
      [sx * 0.900, 0.78, sx > 0 ? -1.78 : 0.25],
      [sx * 0.900, 1.48, sx > 0 ? -1.78 : 0.25],
      [sx * 0.900, 1.48, sx > 0 ? 0.25 : -1.78],
    ], [nx, 0, 0], [[0.0, 0.24], [0.76, 0.24], [0.76, 0.02], [0.0, 0.02]]);
  }
  // Raked windshield, grille, headlamp buckets & commercial parody plates (seated proud of loft nose!)
  addRoundedBox(body, GL, [1.46, 0.56, 0.04], [0, 1.42, 1.50], { radius: 0.015, segs: 1, rx: -0.62 });
  addRoundedBox(body, VP, [1.06, 0.22, 0.12], [0, 0.66, 2.04], { radius: 0.02, segs: 1, col: srgb("#22272F") });
  for (const sx of [-0.56, 0.56]) {
    addRoundedBox(body, VE, [0.28, 0.14, 0.10], [sx, 0.78, 2.02], { radius: 0.03, segs: 2, col: srgb("#FFF8DC") });
    addRoundedBox(body, VE, [0.16, 0.42, 0.06], [sx * 1.20, 0.86, -2.02], { radius: 0.02, segs: 1, col: srgb("#DC2626") });
  }
  addQuadFace(body, FL, [[-0.22, 0.35, 2.09], [0.22, 0.35, 2.09], [0.22, 0.50, 2.09], [-0.22, 0.50, 2.09]], [0, 0, 1], [[0.78, 0.13], [0.98, 0.13], [0.98, 0.03], [0.78, 0.03]]);

  // Articulated right sliding door & rear tailgate
  const doorR = root.child("door_slide_r", [0.89, 1.10, 0.16]);
  addRoundedBox(doorR, VC, [0.05, 1.24, 0.86], [0, 0, -0.43], { radius: 0.018, segs: 2, col: srgb("#065F46") });
  const tail = root.child("door_tailgate", [0, 1.78, -2.02]);
  addRoundedBox(tail, VC, [1.46, 1.26, 0.055], [0, -0.63, 0], { radius: 0.025, segs: 2, col: srgb("#F4F6F5") });
  addQuadFace(tail, FL, [[0.58, -1.16, -0.032], [-0.58, -1.16, -0.032], [-0.58, -0.60, -0.032], [0.58, -0.60, -0.032]], [0, 0, -1], [[0.0, 0.24], [0.76, 0.24], [0.76, 0.02], [0.0, 0.02]]);
  // 28-segment rounded wheels
  for (const [nm, pos] of [["wheel_fl", [-0.79, 0.31, 1.28]], ["wheel_fr", [0.79, 0.31, 1.28]], ["wheel_rl", [-0.79, 0.31, -1.26]], ["wheel_rr", [0.79, 0.31, -1.26]]]) {
    addWheel(root.child(nm, pos), 0.31, 0.20, 28, false);
  }
  return exportGlb("fleet_t1_van.glb", root);
}

// ===========================================================================
// 3. fleet_t2a_box35t.glb — 3.5t light cab-forward dry box truck (~9,400 tris)
// ===========================================================================
function buildT2ABox() {
  const root = new NodeBuilder("fleet_t2a_box35t");
  const cab = root.child("cab_shell");
  // Curved beveled tilt cab
  addLoftZ(cab, VC, [
    { z: 0.90, cy: 1.56, rx: 0.98, ry: 0.92, power: 4.5 },
    { z: 1.50, cy: 1.56, rx: 0.99, ry: 0.93, power: 4.5 },
    { z: 2.38, cy: 1.48, rx: 0.96, ry: 0.86, power: 4.0 },
    { z: 2.74, cy: 1.26, rx: 0.92, ry: 0.68, power: 3.4 },
  ], 24, { col: srgb("#F1F5F9") });
  // EPDM windshield gasket + glass + corner wind deflectors
  addRoundedBox(cab, VP, [1.74, 0.78, 0.05], [0, 1.88, 2.58], { radius: 0.025, segs: 2, rx: -0.26, col: srgb("#1E2329") });
  addRoundedBox(cab, GL, [1.62, 0.68, 0.055], [0, 1.88, 2.59], { radius: 0.02, segs: 1, rx: -0.26 });
  for (const sx of [-1, 1]) {
    addRoundedBox(cab, GL, [0.04, 0.56, 0.88], [sx * 0.98, 1.82, 1.80], { radius: 0.015, segs: 1 });
    addRoundedBox(cab, VP, [0.06, 0.42, 0.08], [sx * 0.96, 1.46, 2.66], { radius: 0.02, segs: 1, col: srgb("#334155") });
    // 3-piece convex mirror arms
    addTube(cab, VM, [[sx * 0.97, 1.98, 2.28], [sx * 1.18, 2.02, 2.34], [sx * 1.18, 1.62, 2.34], [sx * 0.97, 1.62, 2.28]], 0.014, 8, { col: srgb("#262C34") });
    addRoundedBox(cab, VP, [0.08, 0.34, 0.16], [sx * 1.21, 1.86, 2.36], { radius: 0.02, segs: 2, col: srgb("#20252C") });
  }
  addRoundedBox(cab, VP, [1.96, 0.28, 0.26], [0, 0.56, 2.74], { radius: 0.05, segs: 2, col: srgb("#2B323C") });
  for (const sx of [-0.68, 0.68]) {
    addRoundedBox(cab, VE, [0.30, 0.16, 0.10], [sx, 0.96, 2.75], { radius: 0.025, segs: 2, col: srgb("#FFF8DC") });
    addRoundedBox(cab, VE, [0.18, 0.12, 0.06], [sx * 1.1, 0.72, -2.86], { radius: 0.02, segs: 1, col: srgb("#DC2626") });
  }
  addRoundedBox(cab, VP, [1.14, 0.24, 0.10], [0, 0.92, 2.75], { radius: 0.02, segs: 1, col: srgb("#22272F") });
  // Exposed ladder-frame chassis rails, fuel tank & side underrun bars
  for (const sx of [-0.46, 0.46]) {
    addRoundedBox(root, VM, [0.10, 0.22, 5.20], [sx, 0.64, -0.20], { radius: 0.015, segs: 1, col: srgb("#2B3038") });
  }
  addRoundedBox(root, VM, [0.46, 0.38, 0.86], [-0.72, 0.60, 0.06], { radius: 0.04, segs: 2, col: srgb("#4B5563") });
  for (const sx of [-0.98, 0.98]) {
    addTube(root, VM, [[sx, 0.62, 0.62], [sx, 0.62, -0.92]], 0.022, 8, { col: srgb("#CBD5E1") });
    addTube(root, VM, [[sx, 0.44, 0.62], [sx, 0.44, -0.92]], 0.022, 8, { col: srgb("#CBD5E1") });
  }
  // Corrugated aluminum cargo box + beveled corner extrusions + amber LEDs
  const box = root.child("cargo_box");
  addRoundedBox(box, CR, [2.10, 2.08, 3.68], [0, 1.88, -1.00], { radius: 0.04, segs: 2, col: srgb("#E2E8F0"), mpt: 1.6 });
  for (const sx of [-1.05, 1.05]) {
    addRoundedBox(box, VM, [0.06, 2.12, 0.06], [sx, 1.88, 0.84], { radius: 0.02, segs: 1, col: srgb("#CBD5E1") });
    addRoundedBox(box, VM, [0.06, 2.12, 0.06], [sx, 1.88, -2.84], { radius: 0.02, segs: 1, col: srgb("#CBD5E1") });
    addRoundedBox(box, VE, [0.04, 0.06, 0.14], [sx * 1.01, 2.86, 0.60], { radius: 0.01, segs: 1, col: srgb("#F59E0B") });
    addRoundedBox(box, VE, [0.04, 0.06, 0.14], [sx * 1.01, 2.86, -2.60], { radius: 0.01, segs: 1, col: srgb("#F59E0B") });
    // Parody carrier banner (東榮貨運 row 2, +0.016 m proud of corrugated wall)
    addQuadFace(box, FL, [
      [sx * 1.068, 1.24, sx > 0 ? 0.56 : -2.56],
      [sx * 1.068, 1.24, sx > 0 ? -2.56 : 0.56],
      [sx * 1.068, 2.28, sx > 0 ? -2.56 : 0.56],
      [sx * 1.068, 2.28, sx > 0 ? 0.56 : -2.56],
    ], [Math.sign(sx), 0, 0], [[0.0, 0.74], [0.76, 0.74], [0.76, 0.52], [0.0, 0.52]]);
  }
  // Twin articulated rear doors with vertical stainless cam-lock rods & rubber dock bumpers
  for (const [nm, sx] of [["door_rear_l", -1.00], ["door_rear_r", 1.00]]) {
    const d = root.child(nm, [sx, 1.88, -2.86]);
    const dx = -sx * 0.50;
    addRoundedBox(d, CR, [0.98, 2.02, 0.07], [dx, 0, 0], { radius: 0.02, segs: 2, col: srgb("#E2E8F0") });
    addTube(d, VM, [[dx - sx * 0.25, -0.88, -0.055], [dx - sx * 0.25, 0.88, -0.055]], 0.016, 8, { col: srgb("#D4DCE4") });
  }
  for (const sx of [-0.72, 0.72]) {
    addRoundedBox(root, VP, [0.16, 0.22, 0.14], [sx, 0.78, -2.88], { radius: 0.03, segs: 1, col: srgb("#1A1E24") });
  }
  // Front single wheels + rear dual wheels (28 segs!)
  addWheel(root.child("wheel_fl", [-0.88, 0.365, 1.82]), 0.365, 0.22, 28, false);
  addWheel(root.child("wheel_fr", [0.88, 0.365, 1.82]), 0.365, 0.22, 28, false);
  addWheel(root.child("wheel_rl", [-0.86, 0.365, -1.56]), 0.365, 0.21, 28, true);
  addWheel(root.child("wheel_rr", [0.86, 0.365, -1.56]), 0.365, 0.21, 28, true);
  return exportGlb("fleet_t2a_box35t.glb", root);
}

// ===========================================================================
// 4. fleet_t2b_reefer35t.glb — 3.5t dual-zone insulated reefer (~10,600 tris)
// ===========================================================================
function buildT2BReefer() {
  const root = new NodeBuilder("fleet_t2b_reefer35t");
  const cab = root.child("cab_shell");
  addLoftZ(cab, VC, [
    { z: 0.90, cy: 1.56, rx: 0.98, ry: 0.92, power: 4.5 },
    { z: 1.50, cy: 1.56, rx: 0.99, ry: 0.93, power: 4.5 },
    { z: 2.38, cy: 1.48, rx: 0.96, ry: 0.86, power: 4.0 },
    { z: 2.74, cy: 1.26, rx: 0.92, ry: 0.68, power: 3.4 },
  ], 24, { col: srgb("#F8FAFC") });
  addRoundedBox(cab, VP, [1.74, 0.78, 0.05], [0, 1.88, 2.58], { radius: 0.025, segs: 2, rx: -0.26, col: srgb("#1E2329") });
  addRoundedBox(cab, GL, [1.62, 0.68, 0.055], [0, 1.88, 2.59], { radius: 0.02, segs: 1, rx: -0.26 });
  for (const sx of [-1, 1]) {
    addRoundedBox(cab, GL, [0.04, 0.56, 0.88], [sx * 0.98, 1.82, 1.80], { radius: 0.015, segs: 1 });
    addTube(cab, VM, [[sx * 0.97, 1.98, 2.28], [sx * 1.18, 2.02, 2.34], [sx * 1.18, 1.62, 2.34], [sx * 0.97, 1.62, 2.28]], 0.014, 8, { col: srgb("#262C34") });
    addRoundedBox(cab, VP, [0.08, 0.34, 0.16], [sx * 1.21, 1.86, 2.36], { radius: 0.02, segs: 2, col: srgb("#20252C") });
  }
  addRoundedBox(cab, VP, [1.96, 0.28, 0.26], [0, 0.56, 2.74], { radius: 0.05, segs: 2, col: srgb("#2B323C") });
  for (const sx of [-0.68, 0.68]) {
    addRoundedBox(cab, VE, [0.30, 0.16, 0.10], [sx, 0.96, 2.75], { radius: 0.025, segs: 2, col: srgb("#FFF8DC") });
    addRoundedBox(cab, VE, [0.18, 0.12, 0.06], [sx * 1.1, 0.72, -2.86], { radius: 0.02, segs: 1, col: srgb("#DC2626") });
  }
  addRoundedBox(cab, VP, [1.14, 0.24, 0.10], [0, 0.92, 2.75], { radius: 0.02, segs: 1, col: srgb("#22272F") });
  // Smooth insulated FRP clearcoat sandwich-panel box + stainless corner caps
  const box = root.child("reefer_box");
  addRoundedBox(box, VC, [2.14, 2.12, 3.74], [0, 1.90, -1.00], { radius: 0.065, segs: 2, col: srgb("#F5F9FC") });
  for (const sx of [-1.06, 1.06]) {
    addRoundedBox(box, VM, [0.07, 2.14, 0.07], [sx, 1.90, 0.85], { radius: 0.025, segs: 2, col: srgb("#CBD5E1") });
    addRoundedBox(box, VM, [0.07, 2.14, 0.07], [sx, 1.90, -2.85], { radius: 0.025, segs: 2, col: srgb("#CBD5E1") });
    addQuadFace(box, FL, [
      [sx * 1.088, 1.26, sx > 0 ? 0.54 : -2.54],
      [sx * 1.088, 1.26, sx > 0 ? -2.54 : 0.54],
      [sx * 1.088, 2.30, sx > 0 ? -2.54 : 0.54],
      [sx * 1.088, 2.30, sx > 0 ? 0.54 : -2.54],
    ], [Math.sign(sx), 0, 0], [[0.0, 0.99], [0.76, 0.99], [0.76, 0.77], [0.0, 0.77]]);
  }
  // Rounded nose-mount refrigeration condenser pod + fan grille + dual-zone LED status bar
  const pod = root.child("reefer_condenser", [0, 2.66, 1.06]);
  addLoftZ(pod, VC, [
    { z: -0.22, cy: 0, rx: 0.58, ry: 0.30, power: 2.8 },
    { z: 0.14,  cy: 0, rx: 0.56, ry: 0.28, power: 2.6 },
    { z: 0.44,  cy: -0.02, rx: 0.46, ry: 0.22, power: 2.4 },
  ], 22, { col: srgb("#E2ECF3") });
  addLathe(pod, VM, [[0.01, -0.02], [0.20, -0.02], [0.22, 0.02], [0.01, 0.02]], 18, { center: [0, 0, 0.45], rx: Math.PI / 2, col: srgb("#1E293B") });
  addRoundedBox(pod, VE, [0.46, 0.06, 0.03], [0, 0.18, 0.44], { radius: 0.012, segs: 1, col: srgb("#38BDF8") });

  // Physical side 220V shore-power socket node (matches Fugang catenary cable hook!)
  const sock = root.child("shore_power_socket_node", [-1.08, 1.18, 0.55]);
  addRoundedBox(sock, VM, [0.08, 0.20, 0.16], [0, 0, 0], { radius: 0.02, segs: 2, col: srgb("#334155") });
  addRoundedBox(sock, VE, [0.03, 0.05, 0.05], [-0.04, 0.05, 0], { radius: 0.01, segs: 1, col: srgb("#22D3EE") });

  // Chassis rails + side underrun
  for (const sx of [-0.46, 0.46]) addRoundedBox(root, VM, [0.10, 0.22, 5.20], [sx, 0.64, -0.20], { radius: 0.015, segs: 1, col: srgb("#2B3038") });
  for (const sx of [-0.98, 0.98]) addTube(root, VM, [[sx, 0.56, 0.62], [sx, 0.56, -0.92]], 0.024, 8, { col: srgb("#CBD5E1") });

  // Thick insulated rear doors + translucent blue PVC strip curtain (`pvc_curtain_node`)
  for (const [nm, sx] of [["door_rear_l", -1.02], ["door_rear_r", 1.02]]) {
    const d = root.child(nm, [sx, 1.90, -2.87]);
    const dx = -sx * 0.51;
    addRoundedBox(d, VC, [1.00, 2.04, 0.11], [dx, 0, 0], { radius: 0.03, segs: 2, col: srgb("#F1F5F9") });
    addTube(d, VM, [[dx - sx * 0.26, -0.88, -0.075], [dx - sx * 0.26, 0.88, -0.075]], 0.018, 8, { col: srgb("#D4DCE4") });
  }
  const pvc = root.child("pvc_curtain_node", [0, 1.88, -2.76]);
  for (let i = 0; i < 8; i++) {
    const px = -0.84 + i * 0.24;
    addRoundedBox(pvc, GL, [0.22, 1.94, 0.014], [px, 0, 0], { radius: 0.004, segs: 1 });
  }
  addWheel(root.child("wheel_fl", [-0.88, 0.365, 1.82]), 0.365, 0.22, 28, false);
  addWheel(root.child("wheel_fr", [0.88, 0.365, 1.82]), 0.365, 0.22, 28, false);
  addWheel(root.child("wheel_rl", [-0.86, 0.365, -1.56]), 0.365, 0.21, 28, true);
  addWheel(root.child("wheel_rr", [0.86, 0.365, -1.56]), 0.365, 0.21, 28, true);
  return exportGlb("fleet_t2b_reefer35t.glb", root);
}

// ===========================================================================
// 5 & 6. traffic_sedan.glb & traffic_suv.glb (1,800–2,800 tris each)
// ===========================================================================
function buildTrafficCar(fileName, isSuv) {
  const root = new NodeBuilder(fileName.replace(".glb", ""));
  const h = isSuv ? 1.66 : 1.44;
  const rx = isSuv ? 0.90 : 0.86;
  const len = isSuv ? 2.24 : 2.18;
  addLoftZ(root, VP, [
    { z: -len, cy: 0.62, rx: rx * 0.86, ry: 0.28, power: 2.8 },
    { z: -len + 0.35, cy: 0.72, rx: rx, ry: 0.34, power: 3.2 },
    { z: 1.0, cy: 0.72, rx: rx, ry: 0.34, power: 3.2 },
    { z: len - 0.32, cy: 0.64, rx: rx * 0.92, ry: 0.28, power: 2.8 },
    { z: len, cy: 0.56, rx: rx * 0.78, ry: 0.22, power: 2.4 },
  ], 18, { col: [1, 1, 1], tag: "tint" });
  addLoftZ(root, GL, [
    { z: isSuv ? -1.62 : -1.24, cy: 1.16, rx: rx * 0.80, ry: h * 0.20, power: 3.2 },
    { z: -0.40, cy: h - 0.38, rx: rx * 0.84, ry: h * 0.23, power: 3.4 },
    { z: 0.55, cy: h - 0.38, rx: rx * 0.84, ry: h * 0.23, power: 3.4 },
    { z: 1.18, cy: 1.02, rx: rx * 0.78, ry: 0.20, power: 2.6 },
  ], 16);
  addRoundedBox(root, VE, [1.38, 0.12, 0.06], [0, 0.68, len - 0.02], { radius: 0.02, segs: 1, col: srgb("#FFF8DC") });
  addRoundedBox(root, VE, [1.38, 0.12, 0.06], [0, 0.72, -len + 0.02], { radius: 0.02, segs: 1, col: srgb("#DC2626") });
  for (const [sx, wz] of [[-rx + 0.06, 1.32], [rx - 0.06, 1.32], [-rx + 0.06, -1.30], [rx - 0.06, -1.30]]) {
    addWheel(root.child(`w_${sx > 0 ? "r" : "l"}_${wz > 0 ? "f" : "r"}`, [sx, isSuv ? 0.35 : 0.32, wz]), isSuv ? 0.35 : 0.32, 0.20, 12, false);
  }
  return exportGlb(fileName, root);
}

// ===========================================================================
// 7. courier_avatar.glb — Rigged Humanoid Courier (SKIN + 16 bones + 4 AnimationGroups!)
// ===========================================================================
function buildCourierAvatar() {
  const joints = [
    { name: "root",       parent: -1, pos: [0, 0.0, 0] },
    { name: "hips",       parent: 0,  pos: [0, 0.90, 0] },
    { name: "spine",      parent: 1,  pos: [0, 1.08, 0] },
    { name: "chest",      parent: 2,  pos: [0, 1.30, 0] },
    { name: "neck",       parent: 3,  pos: [0, 1.46, 0] },
    { name: "head",       parent: 4,  pos: [0, 1.56, 0] },
    { name: "shoulder_l", parent: 3,  pos: [-0.20, 1.38, 0] },
    { name: "elbow_l",    parent: 6,  pos: [-0.23, 1.12, 0.02] },
    { name: "hand_l",     parent: 7,  pos: [-0.22, 0.88, 0.04] },
    { name: "shoulder_r", parent: 3,  pos: [0.20, 1.38, 0] },
    { name: "elbow_r",    parent: 9,  pos: [0.23, 1.12, 0.02] },
    { name: "hand_r",     parent: 10, pos: [0.22, 0.88, 0.04] },
    { name: "hip_l",      parent: 1,  pos: [-0.10, 0.88, 0] },
    { name: "knee_l",     parent: 12, pos: [-0.10, 0.48, 0] },
    { name: "ankle_l",    parent: 13, pos: [-0.10, 0.10, 0] },
    { name: "hip_r",      parent: 1,  pos: [0.10, 0.88, 0] },
    { name: "knee_r",     parent: 15, pos: [0.10, 0.48, 0] },
    { name: "ankle_r",    parent: 16, pos: [0.10, 0.10, 0] },
  ];
  const jw = (idx) => ({ jnt: [idx, 0, 0, 0], wgt: [1, 0, 0, 0] });
  const root = new NodeBuilder("courier_avatar");
  const polo = srgb("#0F5C4D");
  const hivis = srgb("#E8C547");
  const pants = srgb("#2A3540");
  const boots = srgb("#1E2226");
  const skin = srgb("#DFAF84");
  const cap = srgb("#0F5C4D");

  // Pelvis & torso (continuous shoulder-neck-chest anatomy, ZERO air gaps!)
  addLoftZ(root, CU, [
    { z: -0.10, cy: 0.90, rx: 0.16, ry: 0.11, power: 2.5 },
    { z: 0.0,   cy: 0.90, rx: 0.17, ry: 0.12, power: 2.5 },
    { z: 0.10,  cy: 0.90, rx: 0.15, ry: 0.10, power: 2.4 },
  ], 18, { col: pants, ...jw(1) });
  // Waist, chest, polo collar & high-vis reflective stripes
  addLathe(root, CU, [
    [0.01, 0.88], [0.15, 0.92], [0.155, 1.06], [0.17, 1.18], [0.20, 1.32], [0.19, 1.42], [0.09, 1.46], [0.01, 1.46],
  ], 32, {
    colFn: (lp) => {
      if (Math.abs(lp[1] - 1.06) < 0.028 || Math.abs(lp[1] - 1.34) < 0.022) return hivis;
      return polo;
    },
    ...jw(2),
  });
  addLathe(root, CU, [[0.068, 1.42], [0.072, 1.50], [0.065, 1.54]], 20, { col: skin, ...jw(4) });
  // Rounded head + ears + billed Taiwan courier cap
  addLathe(root, CU, [
    [0.01, 1.48], [0.075, 1.50], [0.108, 1.56], [0.112, 1.63], [0.095, 1.69], [0.04, 1.72], [0.01, 1.725],
  ], 28, { col: skin, ...jw(5) });
  for (const sx of [-0.108, 0.108]) {
    addRoundedBox(root, CU, [0.028, 0.055, 0.036], [sx, 1.60, 0.0], { radius: 0.012, segs: 2, col: skin, ...jw(5) });
  }
  addLathe(root, CU, [[0.01, 1.65], [0.116, 1.65], [0.114, 1.70], [0.088, 1.745], [0.01, 1.755]], 28, { col: cap, ...jw(5) });
  addRoundedBox(root, CU, [0.17, 0.022, 0.11], [0, 1.65, 0.135], { radius: 0.008, segs: 3, rx: 0.12, col: hivis, ...jw(5) });

  // Continuous arms: upper sleeve (polo) -> forearm (skin) -> sculpted hand
  for (const [side, sJ, eJ, hJ] of [[-1, 6, 7, 8], [1, 9, 10, 11]]) {
    addTube(root, CU, [[side * 0.17, 1.38, 0], [side * 0.21, 1.28, 0.006], [side * 0.225, 1.20, 0.014], [side * 0.23, 1.14, 0.02]], (t) => 0.068 - t * 0.010, 22, { col: polo, ...jw(sJ) });
    addTube(root, CU, [[side * 0.23, 1.14, 0.02], [side * 0.228, 1.06, 0.028], [side * 0.224, 0.97, 0.035], [side * 0.22, 0.90, 0.04]], (t) => 0.048 - t * 0.008, 22, { col: skin, ...jw(eJ) });
    addRoundedBox(root, CU, [0.072, 0.10, 0.048], [side * 0.22, 0.85, 0.045], { radius: 0.022, segs: 3, col: skin, ...jw(hJ) });
  }
  // Contoured cargo trousers & sculpted work boots
  for (const [side, hiJ, knJ, akJ] of [[-1, 12, 13, 14], [1, 15, 16, 17]]) {
    addTube(root, CU, [[side * 0.10, 0.90, 0], [side * 0.10, 0.76, 0.008], [side * 0.10, 0.62, 0.01], [side * 0.10, 0.48, 0]], (t) => 0.088 - t * 0.014, 24, { col: pants, ...jw(hiJ) });
    addTube(root, CU, [[side * 0.10, 0.48, 0], [side * 0.10, 0.34, -0.004], [side * 0.10, 0.22, -0.004], [side * 0.10, 0.11, 0]], (t) => 0.072 - t * 0.014, 24, { col: pants, ...jw(knJ) });
    addRoundedBox(root, CU, [0.11, 0.11, 0.24], [side * 0.10, 0.055, 0.045], { radius: 0.032, segs: 3, col: boots, ...jw(akJ) });
  }

  // Smooth normals for organic silhouette
  for (const pr of root.prims.values()) recomputeSmoothNormals(pr);

  // 4 Named AnimationGroups (`Courier_Idle`, `Courier_Walk`, `Courier_PushDolly`, `Courier_CarryParcel`)
  const Q = quatFromAxisAngle;
  const animations = [
    {
      name: "Courier_Idle",
      channels: [
        { joint: "hips", path: "translation", times: [0, 0.9, 1.8], values: [[0, 0.90, 0], [0, 0.915, 0], [0, 0.90, 0]] },
        { joint: "chest", path: "rotation", times: [0, 0.9, 1.8], values: [Q([1, 0, 0], 0), Q([1, 0, 0], 0.03), Q([1, 0, 0], 0)] },
        { joint: "head", path: "rotation", times: [0, 0.9, 1.8], values: [Q([0, 1, 0], -0.06), Q([0, 1, 0], 0.06), Q([0, 1, 0], -0.06)] },
      ],
    },
    {
      name: "Courier_Walk",
      channels: [
        { joint: "hips", path: "translation", times: [0, 0.25, 0.5, 0.75, 1.0], values: [[0, 0.89, 0], [0, 0.92, 0], [0, 0.89, 0], [0, 0.92, 0], [0, 0.89, 0]] },
        { joint: "hip_l", path: "rotation", times: [0, 0.5, 1.0], values: [Q([1, 0, 0], 0.42), Q([1, 0, 0], -0.42), Q([1, 0, 0], 0.42)] },
        { joint: "hip_r", path: "rotation", times: [0, 0.5, 1.0], values: [Q([1, 0, 0], -0.42), Q([1, 0, 0], 0.42), Q([1, 0, 0], -0.42)] },
        { joint: "knee_l", path: "rotation", times: [0, 0.25, 0.5, 1.0], values: [Q([1, 0, 0], 0.10), Q([1, 0, 0], 0.55), Q([1, 0, 0], 0.12), Q([1, 0, 0], 0.10)] },
        { joint: "knee_r", path: "rotation", times: [0, 0.5, 0.75, 1.0], values: [Q([1, 0, 0], 0.12), Q([1, 0, 0], 0.10), Q([1, 0, 0], 0.55), Q([1, 0, 0], 0.12)] },
        { joint: "shoulder_l", path: "rotation", times: [0, 0.5, 1.0], values: [Q([1, 0, 0], -0.35), Q([1, 0, 0], 0.35), Q([1, 0, 0], -0.35)] },
        { joint: "shoulder_r", path: "rotation", times: [0, 0.5, 1.0], values: [Q([1, 0, 0], 0.35), Q([1, 0, 0], -0.35), Q([1, 0, 0], 0.35)] },
      ],
    },
    {
      name: "Courier_PushDolly",
      channels: [
        // Hands angled naturally forward gripping dolly handlebar at H = 0.96 m!
        { joint: "shoulder_l", path: "rotation", times: [0, 1.0], values: [Q([1, 0, 0], -0.52), Q([1, 0, 0], -0.52)] },
        { joint: "shoulder_r", path: "rotation", times: [0, 1.0], values: [Q([1, 0, 0], -0.52), Q([1, 0, 0], -0.52)] },
        { joint: "elbow_l", path: "rotation", times: [0, 1.0], values: [Q([1, 0, 0], -0.45), Q([1, 0, 0], -0.45)] },
        { joint: "elbow_r", path: "rotation", times: [0, 1.0], values: [Q([1, 0, 0], -0.45), Q([1, 0, 0], -0.45)] },
        { joint: "hip_l", path: "rotation", times: [0, 0.5, 1.0], values: [Q([1, 0, 0], 0.20), Q([1, 0, 0], -0.20), Q([1, 0, 0], 0.20)] },
        { joint: "hip_r", path: "rotation", times: [0, 0.5, 1.0], values: [Q([1, 0, 0], -0.20), Q([1, 0, 0], 0.20), Q([1, 0, 0], -0.20)] },
      ],
    },
    {
      name: "Courier_CarryParcel",
      channels: [
        // Forearms bent cradling parcel flush against chest (zero floating brown box!)
        { joint: "shoulder_l", path: "rotation", times: [0, 1.0], values: [Q([1, 0, 0], -0.58), Q([1, 0, 0], -0.58)] },
        { joint: "shoulder_r", path: "rotation", times: [0, 1.0], values: [Q([1, 0, 0], -0.58), Q([1, 0, 0], -0.58)] },
        { joint: "elbow_l", path: "rotation", times: [0, 1.0], values: [Q([1, 0, 0], -1.15), Q([1, 0, 0], -1.15)] },
        { joint: "elbow_r", path: "rotation", times: [0, 1.0], values: [Q([1, 0, 0], -1.15), Q([1, 0, 0], -1.15)] },
      ],
    },
  ];
  return exportGlb("courier_avatar.glb", root, { skin: { joints }, animations });
}

// ===========================================================================
// 8. courier_dolly.glb — Ø28 mm Tubular Steel Dolly + 4 Casters (~1,450 tris)
// ===========================================================================
function buildCourierDolly() {
  const root = new NodeBuilder("courier_dolly");
  const blue = srgb("#1D5CA8");
  const alu = srgb("#C2CBD4");
  const rubber = srgb("#1F2328");
  // Ribbed aluminum fold-down nose deck
  addRoundedBox(root, VM, [0.48, 0.045, 0.72], [0, 0.14, 0], { radius: 0.015, segs: 2, col: alu });
  for (let i = -2; i <= 2; i++) addRoundedBox(root, VP, [0.42, 0.012, 0.025], [0, 0.168, i * 0.12], { radius: 0.004, segs: 1, col: rubber });
  // Ø28 mm beveled tubular blue steel push-handle frame (H = 0.96 m!)
  addTube(root, VP, [[-0.21, 0.15, -0.34], [-0.21, 0.95, -0.34], [-0.18, 0.96, -0.34], [0.18, 0.96, -0.34], [0.21, 0.95, -0.34], [0.21, 0.15, -0.34]], 0.014, 12, { col: blue });
  addTube(root, VP, [[-0.21, 0.56, -0.34], [0.21, 0.56, -0.34]], 0.011, 10, { col: blue });
  // Rubber grip sleeve at H = 0.96 m
  addTube(root, VP, [[-0.17, 0.96, -0.34], [0.17, 0.96, -0.34]], 0.020, 12, { col: rubber });
  // 4 spinning Ø125 mm rubber caster wheels flush at y = 0.0
  for (const [sx, sz] of [[-0.19, -0.26], [0.19, -0.26], [-0.19, 0.26], [0.19, 0.26]]) {
    const wc = root.child(`caster_${sx > 0 ? "r" : "l"}_${sz > 0 ? "f" : "r"}`, [sx, 0.0625, sz]);
    addTorus(wc, VP, 0.044, 0.0185, 16, 8, { rz: Math.PI / 2, col: rubber });
    addRoundedBox(wc, VM, [0.028, 0.08, 0.04], [0, 0.045, 0], { radius: 0.008, segs: 1, col: alu });
  }
  // Socketed parcel boxes seated physically on plate
  const slot = root.child("dolly_plate_socket", [0, 0.17, 0.04]);
  addRoundedBox(slot, VP, [0.36, 0.26, 0.34], [0, 0.13, 0.04], { radius: 0.018, segs: 2, col: srgb("#C4945C") });
  addRoundedBox(slot, VP, [0.28, 0.18, 0.26], [0.02, 0.35, 0.02], { radius: 0.015, segs: 2, col: srgb("#D4A974") });
  return exportGlb("courier_dolly.glb", root);
}

// ===========================================================================
// 9. cockpit_lhd_v2.glb — Sculpted Beveled 1P LHD Cockpit (~12,500 tris)
// ===========================================================================
function buildCockpit1P() {
  const root = new NodeBuilder("cockpit_lhd_v2");
  const upperTrim = srgb("#3A404A");
  const lowerDash = srgb("#232932");
  const gasket = srgb("#1D2127");
  const satin = srgb("#9CA5B0");
  const chrome = srgb("#CBD5E1");
  const shell = root.child("cockpit_shell");

  // Contoured curved leatherette dashboard pad (NEVER crushed #000000!)
  addRoundedBox(shell, CL, [1.74, 0.34, 0.56], [0.34, -0.35, 0.79], { radius: 0.055, segs: 3, col: srgb("#323945") });
  addRoundedBox(shell, CL, [1.66, 0.12, 0.32], [0.34, -0.17, 0.68], { radius: 0.045, segs: 3, col: srgb("#2B323D") });
  // Deeply sculpted curved anti-glare instrument binnacle hood
  addLoftZ(shell, CL, [
    { z: 0.44, cy: -0.055, rx: 0.30, ry: 0.068, power: 2.8 },
    { z: 0.58, cy: -0.048, rx: 0.31, ry: 0.082, power: 3.0 },
    { z: 0.74, cy: -0.058, rx: 0.30, ry: 0.075, power: 2.8 },
  ], 22, { col: lowerDash });
  // Physical 3D satin/chrome twin gauge bezel rings sitting proud of live DynamicTexture cluster
  for (const gx of [-0.145, 0.145]) {
    addTorus(shell, VM, 0.064, 0.0085, 28, 10, { center: [gx, -0.120, 0.478], rx: Math.PI / 2, col: chrome });
  }
  addRoundedBox(shell, VM, [0.115, 0.008, 0.014], [0, -0.055, 0.478], { radius: 0.003, segs: 1, col: satin });
  // Twin recessed louvered HVAC vents with satin trim
  for (const vx of [-0.36, 0.68]) {
    addRoundedBox(shell, VP, [0.14, 0.085, 0.032], [vx, -0.175, 0.515], { radius: 0.016, segs: 2, col: gasket });
    addRoundedBox(shell, VM, [0.146, 0.090, 0.012], [vx, -0.175, 0.503], { radius: 0.012, segs: 1, col: satin });
    for (let k = -1; k <= 1; k++) {
      addRoundedBox(shell, VP, [0.12, 0.008, 0.016], [vx, -0.175 + k * 0.022, 0.508], { radius: 0.003, segs: 1, col: upperTrim });
    }
  }
  // Ruggedized 12 mm beveled GPS tablet cradle angled 14° toward driver on ball-joint arm
  addTube(shell, VM, [[0.45, -0.22, 0.58], [0.45, -0.16, 0.52]], 0.016, 10, { col: gasket });
  addRoundedBox(shell, VP, [0.305, 0.215, 0.026], [0.45, -0.152, 0.498], { radius: 0.012, segs: 2, ry: -0.24, rx: 0.05, col: lowerDash });
  // Cupholder recess
  addLathe(shell, VP, [[0.038, -0.20], [0.045, -0.14], [0.052, -0.14], [0.048, -0.15]], 16, { center: [0.68, -0.08, 0.58], col: gasket });

  // Swept 25 mm beveled A-pillars (#3a404a) + EPDM rubber gaskets + passenger grab handle
  for (const sx of [-0.36, 1.12]) {
    const sgn = sx < 0 ? -1 : 1;
    addRoundedBox(shell, VP, [0.068, 0.72, 0.068], [sx, 0.03, 0.72], { radius: 0.025, segs: 3, rx: -0.55, rz: sgn * 0.06, col: upperTrim });
    addRoundedBox(shell, VP, [0.024, 0.70, 0.028], [sx - sgn * 0.034, 0.03, 0.728], { radius: 0.009, segs: 2, rx: -0.55, rz: sgn * 0.06, col: gasket });
  }
  addTube(shell, VP, [[1.06, -0.02, 0.66], [1.02, 0.10, 0.60], [1.02, 0.24, 0.66]], 0.018, 12, { col: lowerDash });
  // Contoured overhead headliner + dual sun visors
  addRoundedBox(shell, VP, [1.54, 0.085, 0.19], [0.38, 0.375, 0.66], { radius: 0.028, segs: 2, col: srgb("#505763") });
  addRoundedBox(shell, VP, [1.48, 0.024, 0.028], [0.38, 0.326, 0.72], { radius: 0.009, segs: 1, col: gasket });
  for (const vx of [-0.04, 0.76]) {
    addRoundedBox(shell, VP, [0.42, 0.03, 0.14], [vx, 0.335, 0.60], { radius: 0.012, segs: 2, rx: 0.16, col: srgb("#606773") });
  }

  // Sculpted ABS left wing-mirror housing on twin tubular arms framing `mirror_rtt_l`
  addTube(shell, VP, [[-0.41, -0.02, 0.64], [-0.51, -0.01, 0.66]], 0.014, 10, { col: gasket });
  addTube(shell, VP, [[-0.41, -0.09, 0.64], [-0.51, -0.08, 0.66]], 0.014, 10, { col: gasket });
  addRoundedBox(shell, VP, [0.30, 0.19, 0.068], [-0.58, -0.04, 0.67], { radius: 0.028, segs: 3, ry: 0.26, col: srgb("#353C46") });
  root.child("mirror_rtt_l", [-0.57, -0.04, 0.63]);

  // Ergonomic 32-seg 3-spoke contoured steering wheel (lowered slightly so live gauges sit 100% clear above rim!)
  const sw = root.child("steering_wheel_pivot", [0.0, -0.295, 0.355], quatFromAxisAngle([1, 0, 0], 0.28));
  addTorus(sw, CL, 0.172, 0.021, 32, 14, { rx: Math.PI / 2, col: srgb("#2E343F") });
  // 10-and-2 sculpted thumb grips
  for (const ang of [2.45, 0.69]) {
    addRoundedBox(sw, CL, [0.046, 0.042, 0.048], [Math.cos(ang) * 0.172, Math.sin(ang) * 0.172, 0], { radius: 0.016, segs: 2, col: srgb("#3B424F") });
  }
  // 3 contoured spokes + central horn pad + satin emblem ring
  addRoundedBox(sw, VP, [0.15, 0.036, 0.032], [-0.085, -0.015, 0.005], { radius: 0.012, segs: 2, rz: -0.10, col: upperTrim });
  addRoundedBox(sw, VP, [0.15, 0.036, 0.032], [0.085, -0.015, 0.005], { radius: 0.012, segs: 2, rz: 0.10, col: upperTrim });
  addRoundedBox(sw, VP, [0.042, 0.14, 0.032], [0, -0.095, 0.005], { radius: 0.012, segs: 2, col: upperTrim });
  addLathe(sw, VP, [[0.01, -0.03], [0.068, -0.024], [0.072, 0.018], [0.01, 0.024]], 24, { rx: Math.PI / 2, col: lowerDash });
  addTorus(sw, VM, 0.038, 0.0045, 22, 8, { center: [0, 0, -0.026], rx: Math.PI / 2, col: srgb("#10B981") });
  // Tapered column shroud + turn/wiper stalks (attached statically on shell behind wheel)
  addLathe(shell, VP, [[0.068, 0.0], [0.078, 0.09], [0.088, 0.20]], 18, { center: [0.0, -0.27, 0.42], rx: Math.PI / 2 + 0.28, col: lowerDash });
  addTube(shell, VP, [[-0.07, -0.24, 0.43], [-0.19, -0.21, 0.42]], 0.011, 8, { col: gasket });
  addTube(shell, VP, [[0.07, -0.24, 0.43], [0.19, -0.21, 0.42]], 0.011, 8, { col: gasket });

  // Dual articulated 3D wiper arms + curved rubber blades
  for (const [nm, wx] of [["wiper_l_pivot", -0.26], ["wiper_r_pivot", 0.34]]) {
    const wp = root.child(nm, [wx, -0.18, 0.78]);
    addTube(wp, VP, [[0, 0, 0], [0.22, 0.08, -0.02], [0.40, 0.14, -0.03]], 0.0085, 8, { col: gasket });
    addRoundedBox(wp, VP, [0.46, 0.018, 0.016], [0.34, 0.14, -0.03], { radius: 0.005, segs: 1, rz: 0.24, col: srgb("#14171C") });
  }
  return exportGlb("cockpit_lhd_v2.glb", root);
}

// ===========================================================================
// 10, 11, 12. Multi-Layer Spherical-Normal Subtropical Foliage
// ===========================================================================
/** Transfer outward spherical normals + dark interior AO onto a foliage canopy primitive. */
function applySphericalNormals(prim, center, rMax, colLo, colHi) {
  for (let i = 0; i < prim.vcount; i++) {
    const px = prim.pos[i * 3] - center[0];
    const py = prim.pos[i * 3 + 1] - center[1];
    const pz = prim.pos[i * 3 + 2] - center[2];
    const d = Math.hypot(px, py, pz) || 1;
    // Outward spherical normal tilted slightly skyward for lush subtropical lighting!
    const n = norm([px / d, py / d + 0.38, pz / d]);
    prim.nrm[i * 3] = n[0]; prim.nrm[i * 3 + 1] = n[1]; prim.nrm[i * 3 + 2] = n[2];
    const t = clamp(d / rMax, 0.25, 1.0);
    const ao = 0.42 + t * 0.58;
    const c = lerp3(colLo, colHi, t);
    prim.col[i * 4] = c[0] * ao;
    prim.col[i * 4 + 1] = c[1] * ao;
    prim.col[i * 4 + 2] = c[2] * ao;
  }
}

function addCurvedLeafCard(node, center, width, height, rx, ry, rz, bend = 0.28) {
  const p = node.prim(FA);
  const segX = 2, segY = 2;
  const grid = [];
  for (let j = 0; j <= segY; j++) {
    const row = [];
    const tv = j / segY;
    for (let i = 0; i <= segX; i++) {
      const tu = i / segX;
      const lx = (tu - 0.5) * width;
      const ly = (tv - 0.5) * height;
      const lz = -bend * ((tu - 0.5) ** 2 + (tv - 0.5) ** 2) * width;
      const wp = transformPt([lx, ly, lz], rx, ry, rz, center);
      row.push(p.addVert(wp, [0, 1, 0], [tu, 1 - tv], [1, 1, 1]));
    }
    grid.push(row);
  }
  for (let j = 0; j < segY; j++) {
    for (let i = 0; i < segX; i++) {
      p.addQuad(grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]);
    }
  }
}

function buildFoliageBanyan() {
  const root = new NodeBuilder("foliage_banyan");
  const bark = srgb("#5D4E3C");
  // Flared buttress trunk + branching limbs + hanging aerial roots
  addTube(root, FB, [[0, 0, 0], [0.08, 0.9, -0.03], [0.06, 1.8, -0.04], [0.0, 3.0, 0.04], [-0.15, 4.4, 0.12]], (t) => lerp(0.58, 0.22, t), 14, { col: bark });
  for (let b = 0; b < 7; b++) {
    const a = (b / 7) * Math.PI * 2;
    addTube(root, FB, [[0, 2.7, 0], [Math.cos(a) * 1.1, 3.6, Math.sin(a) * 1.1], [Math.cos(a) * 2.1, 4.5, Math.sin(a) * 2.1], [Math.cos(a) * 2.6, 4.9, Math.sin(a) * 2.6]], (t) => lerp(0.22, 0.07, t), 10, { col: bark });
    addTube(root, FB, [[Math.cos(a) * 0.25, 1.2, Math.sin(a) * 0.25], [Math.cos(a) * 0.58, 0.5, Math.sin(a) * 0.58], [Math.cos(a) * 0.92, 0.0, Math.sin(a) * 0.92]], (t) => lerp(0.18, 0.09, t), 8, { col: bark });
    addTube(root, FB, [[Math.cos(a + 0.3) * 1.85, 4.3, Math.sin(a + 0.3) * 1.85], [Math.cos(a + 0.3) * 1.88, 2.2, Math.sin(a + 0.3) * 1.88], [Math.cos(a + 0.3) * 1.84, 0.15, Math.sin(a + 0.3) * 1.84]], 0.032, 7, { col: srgb("#6B5B46") });
  }
  // 18 layered curved dome leaf cards w/ outward spherical normals
  for (let i = 0; i < 18; i++) {
    const ring = i < 7 ? 1.05 : i < 14 ? 2.15 : 0.45;
    const h = i < 7 ? 5.6 + (i % 2) * 0.55 : i < 14 ? 4.8 + (i % 3) * 0.4 : 6.75;
    const a = i * 2.39996;
    addCurvedLeafCard(root, [Math.cos(a) * ring, h, Math.sin(a) * ring], 3.2, 2.8, -0.5 + (i % 3) * 0.3, a, 0.25, 0.42);
  }
  for (const [k, pr] of root.prims.entries()) {
    // Use bright neutral-warm AO multiplier (0.72..1.05) — NEVER multiply green albedo texture by dark linear green!
    if (k.startsWith(FA)) applySphericalNormals(pr, [0, 5.2, 0], 3.7, [0.72, 0.78, 0.70], [1.04, 1.08, 0.98]);
  }
  return exportGlb("foliage_banyan.glb", root);
}

function buildFoliagePalm() {
  const root = new NodeBuilder("foliage_coconut_palm");
  const pts = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    pts.push([Math.sin(t * 1.8) * 0.65, t * 7.8, t * 0.35]);
  }
  addTube(root, FB, pts, (t) => lerp(0.28, 0.13, t), 14, { col: srgb("#7B6852") });
  for (let r = 1; r <= 9; r++) {
    const p = pts[r];
    addTorus(root, FB, lerp(0.26, 0.14, r / 12), 0.024, 14, 6, { center: p, col: srgb("#63523F") });
  }
  const crown = pts[pts.length - 1];
  // Cluster of coconuts tucked beneath crown
  for (let c = 0; c < 4; c++) {
    const ca = (c / 4) * Math.PI * 2;
    addRoundedBox(root, FB, [0.22, 0.24, 0.22], [crown[0] + Math.cos(ca) * 0.18, crown[1] - 0.16, crown[2] + Math.sin(ca) * 0.18], { radius: 0.09, segs: 2, col: srgb("#6B4F28") });
  }
  // 13 arched 7-segment 3D frond ribbons radiating from crown
  const p = root.prim(FA);
  for (let f = 0; f < 13; f++) {
    const a = (f / 13) * Math.PI * 2 + (f % 2) * 0.16;
    const droop = f < 4 ? 0.22 : f < 9 ? 0.55 : 0.92;
    const ca = Math.cos(a), sa = Math.sin(a);
    const sx = -sa, sz = ca;
    const rows = [];
    for (let s = 0; s <= 7; s++) {
      const t = s / 7;
      const dist = t * 3.2;
      const y = crown[1] + Math.sin(t * Math.PI * 0.72) * (1.25 - droop * 0.85) - t * t * droop * 1.85;
      const w = Math.sin(t * Math.PI) * 0.62 + 0.08;
      const cx = crown[0] + ca * dist, cz = crown[2] + sa * dist;
      rows.push([
        p.addVert([cx - sx * w, y - 0.11, cz - sz * w], [0, 1, 0], [0, t], [1, 1, 1]),
        p.addVert([cx, y + 0.09, cz], [0, 1, 0], [0.5, t], [1, 1, 1]),
        p.addVert([cx + sx * w, y - 0.11, cz + sz * w], [0, 1, 0], [1, t], [1, 1, 1]),
      ]);
    }
    for (let s = 0; s < 7; s++) {
      p.addQuad(rows[s][0], rows[s][1], rows[s + 1][1], rows[s + 1][0]);
      p.addQuad(rows[s][1], rows[s][2], rows[s + 1][2], rows[s + 1][1]);
    }
  }
  applySphericalNormals(p, [crown[0], crown[1] - 0.3, crown[2]], 3.6, [0.75, 0.80, 0.72], [1.05, 1.08, 0.98]);
  return exportGlb("foliage_coconut_palm.glb", root);
}

function buildFoliageBamboo() {
  const root = new NodeBuilder("foliage_bamboo_clump");
  // 7 satin green culms with nodal rings + tiered feathery leaf clusters
  for (let c = 0; c < 7; c++) {
    const a = (c / 7) * Math.PI * 2;
    const rad = c === 0 ? 0.0 : 0.34 + (c % 2) * 0.14;
    const h = 6.2 + (c % 3) * 0.9;
    const lean = c === 0 ? 0.08 : 0.45 + (c % 2) * 0.18;
    const bx = Math.cos(a) * rad, bz = Math.sin(a) * rad;
    const pts = [];
    for (let s = 0; s <= 5; s++) {
      const t = s / 5;
      pts.push([bx + Math.cos(a) * t * t * lean, t * h, bz + Math.sin(a) * t * t * lean]);
    }
    addTube(root, FB, pts, (t) => lerp(0.068, 0.028, t), 8, { col: srgb("#5A823F") });
    for (let s = 1; s <= 4; s++) {
      const np = pts[s];
      addLathe(root, FB, [[0.055, -0.02], [0.068, 0], [0.055, 0.02]], 8, { center: np, col: srgb("#8AA868") });
    }
    for (let l = 0; l < 2; l++) {
      const lp = pts[3 + l];
      addCurvedLeafCard(root, [lp[0] + Math.cos(a) * 0.35, lp[1] + 0.3, lp[2] + Math.sin(a) * 0.35], 1.8, 1.5, -0.3, a + l * 1.6, 0.2, 0.32);
    }
  }
  for (const [k, pr] of root.prims.entries()) {
    if (k.startsWith(FA)) applySphericalNormals(pr, [0, 5.0, 0], 2.4, [0.78, 0.84, 0.72], [1.06, 1.10, 0.98]);
  }
  return exportGlb("foliage_bamboo_clump.glb", root);
}

// ===========================================================================
// Main Runner
// ===========================================================================
const BUILDERS = [
  ["fleet_t0_scooter", buildScooter],
  ["fleet_t1_van", buildT1Van],
  ["fleet_t2a_box35t", buildT2ABox],
  ["fleet_t2b_reefer35t", buildT2BReefer],
  ["traffic_sedan", () => buildTrafficCar("traffic_sedan.glb", false)],
  ["traffic_suv", () => buildTrafficCar("traffic_suv.glb", true)],
  ["courier_avatar", buildCourierAvatar],
  ["courier_dolly", buildCourierDolly],
  ["cockpit_lhd_v2", buildCockpit1P],
  ["foliage_banyan", buildFoliageBanyan],
  ["foliage_coconut_palm", buildFoliagePalm],
  ["foliage_bamboo_clump", buildFoliageBamboo],
];

const onlyArg = process.argv.find((a) => a.startsWith("--only="));
const only = onlyArg ? new Set(onlyArg.slice(7).split(",")) : null;
const manifest = [];
for (const [name, fn] of BUILDERS) {
  if (only && !only.has(name)) continue;
  const t0 = performance.now();
  const info = fn();
  const ms = Math.round(performance.now() - t0);
  manifest.push({ name, ...info });
  console.log(`[wp3-glb] ${name.padEnd(22)} ${String(info.tris).padStart(5)} tris  ${String(info.verts).padStart(6)} verts  ${(info.bytes / 1024).toFixed(1).padStart(6)} KB  anims=${info.animations.length}  (${ms} ms)`);
}
writeFileSync(resolve(OUT_DIR, "wp3_manifest.json"), JSON.stringify({ version: "2.0.0-dev", generator: "scripts/build-v20-wp3-glbs.mjs", assets: manifest }, null, 2));
