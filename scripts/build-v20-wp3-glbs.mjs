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
  pbrV2_vehicleClearcoat: { base: [0.82, 0.84, 0.86], metal: 0.22, rough: 0.26 },
  pbrV2_fleetLiveryAtlas: { base: [1, 1, 1], metal: 0.16, rough: 0.24 },
  pbrV2_glassRefl:        { base: [0.18, 0.28, 0.38], metal: 0.08, rough: 0.07, alpha: 0.42 },
  pbrV2_corrugatedRoof:   { base: [0.76, 0.79, 0.82], metal: 0.65, rough: 0.40 },
  pbrV2_cockpitLeather:   { base: [1, 1, 1], metal: 0.04, rough: 0.62 },
  pbrV2_windshieldRain:   { base: [0.76, 0.86, 0.94], metal: 0.06, rough: 0.08, alpha: 0.08 },
  pbrV2_courierUniform:   { base: [1, 1, 1], metal: 0.0, rough: 0.84 },
  pbrV2_cardboardParcel:  { base: [1, 1, 1], metal: 0.0, rough: 0.88 },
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
const CB = "pbrV2_cardboardParcel";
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

/** Smooth lofted wheel with wide rubber tire tread, rounded sidewalls, deep-dish steel rim, hubcap & lug nuts (axis along X). */
function addWheel(node, radius, width, segs = 24, dual = false) {
  const offsets = dual ? [-width * 0.62, width * 0.62] : [0];
  for (const xo of offsets) {
    const rimR = radius * 0.54;
    const w = width * 1.12;
    const treadProf = [
      [rimR * 0.96, -w * 0.44],
      [radius * 0.93, -w * 0.49],
      [radius, -w * 0.36],
      [radius, 0],
      [radius, w * 0.36],
      [radius * 0.93, w * 0.49],
      [rimR * 0.96, w * 0.44],
    ];
    addLathe(node, VP, treadProf, segs, { center: [xo, 0, 0], rz: Math.PI / 2, col: srgb("#1B1E23") });
    // Deep-dish recessed steel rim barrel & hub face
    const rimProf = [
      [0.01, -w * 0.36],
      [rimR * 0.44, -w * 0.36],
      [rimR * 0.52, -w * 0.22],
      [rimR * 0.98, -w * 0.38],
      [rimR * 0.98, w * 0.38],
      [rimR * 0.52, w * 0.22],
      [rimR * 0.44, w * 0.36],
      [0.01, w * 0.36],
    ];
    addLathe(node, VM, rimProf, Math.max(16, Math.floor(segs * 0.75)), { center: [xo, 0, 0], rz: Math.PI / 2, col: srgb("#9AA3AE") });
    // Outer hub cap + 6 lug nuts + brake vent notches
    const sgn = dual ? Math.sign(xo) || 1 : 1;
    addLathe(node, VM, [[0.01, 0], [rimR * 0.26, 0], [rimR * 0.22, sgn * 0.035], [0.01, sgn * 0.038]], 12, { center: [xo + sgn * w * 0.30, 0, 0], rz: Math.PI / 2, col: srgb("#475569") });
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      addRoundedBox(node, VM, [0.028, 0.026, 0.026], [xo + sgn * w * 0.36, Math.cos(a) * rimR * 0.40, Math.sin(a) * rimR * 0.40], { radius: 0.008, segs: 1, col: srgb("#E2E8F0") });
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
  // Rear steel rack + beveled FRP delivery trunk (fixed left-to-right side UV!)
  addTube(body, VM, [[-0.14, 0.72, -0.64], [-0.18, 0.76, -0.96], [0.18, 0.76, -0.96], [0.14, 0.72, -0.64]], 0.014, 8, { col: srgb("#3A4048") });
  addRoundedBox(body, VC, [0.46, 0.34, 0.44], [0, 0.96, -0.84], { radius: 0.04, segs: 2, col: srgb("#0E7A5F") });
  addQuadFace(body, FL, [
    [-0.232, 0.84, -0.66], [-0.232, 0.84, -1.02], [-0.232, 1.04, -1.02], [-0.232, 1.04, -0.66],
  ], [-1, 0, 0], [[0.0, 0.24], [0.76, 0.24], [0.76, 0.02], [0.0, 0.02]]);
  addQuadFace(body, FL, [
    [0.232, 0.84, -1.02], [0.232, 0.84, -0.66], [0.232, 1.04, -0.66], [0.232, 1.04, -1.02],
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

// Atlas row UV helpers (`pbrV2_fleetLiveryAtlas`: 4 rows, invertY = false -> v=0 top)
function liveryRowUV(rowIdx) {
  const v0 = rowIdx * 0.25 + 0.012;
  const v1 = (rowIdx + 1) * 0.25 - 0.012;
  const u0 = 0.004, u1 = 0.746, uMid = (u0 + u1) * 0.5;
  const su0 = 0.012, su1 = 0.738, suMid = (su0 + su1) * 0.5;
  const sv0 = rowIdx * 0.25 + 0.156, sv1 = rowIdx * 0.25 + 0.244;
  return {
    full: [[u0, v1], [u1, v1], [u1, v0], [u0, v0]],
    // Split-door twin rear UV halves (left door = left half, right door = right half -> ONE un-squashed banner!)
    fullLeft: [[u0, v1], [uMid, v1], [uMid, v0], [u0, v0]],
    fullRight: [[uMid, v1], [u1, v1], [u1, v0], [uMid, v0]],
    plate: [[0.760, rowIdx * 0.25 + 0.125], [0.976, rowIdx * 0.25 + 0.125], [0.976, rowIdx * 0.25 + 0.032], [0.760, rowIdx * 0.25 + 0.032]],
    stripe: [[su0, sv1], [su1, sv1], [su1, sv0], [su0, sv0]],
    stripeLeft: [[su0, sv1], [suMid, sv1], [suMid, sv0], [su0, sv0]],
    stripeRight: [[suMid, sv1], [su1, sv1], [su1, sv0], [suMid, sv0]],
    brandTop: [[su0, rowIdx * 0.25 + 0.132], [su1, rowIdx * 0.25 + 0.132], [su1, rowIdx * 0.25 + 0.016], [su0, rowIdx * 0.25 + 0.016]],
  };
}

/** Add a crisp beveled Taiwan commercial cab-forward tilt cab (planar doors, slatted grille, proud headlamps, bumper, plate, wipers!). */
function addCommercialCab(cab, rowIdx, paintHex) {
  const uv = liveryRowUV(rowIdx);
  const paint = srgb(paintHex);
  const darkTrim = srgb("#1B212A");
  const charcoal = srgb("#262D38");
  const grilleDark = srgb("#12161C");
  // WP20.5b: Lofted cab-over shell with subtle inward tumblehome taper & curved A-pillar shoulders!
  // Beltline 1.94 m wide -> roof tapers gently inward to 1.76 m wide (authentic commercial cab!)
  const cabSections = [
    { z: 0.88, cy: 1.44, rx: 0.96, ry: 0.86, power: 5.5 },
    { z: 1.05, cy: 1.44, rx: 0.97, ry: 0.88, power: 5.0 },
    { z: 2.28, cy: 1.42, rx: 0.96, ry: 0.86, power: 4.5 },
    { z: 2.52, cy: 1.38, rx: 0.93, ry: 0.80, power: 4.0 },
    { z: 2.66, cy: 1.04, rx: 0.93, ry: 0.48, power: 4.2 },
    { z: 2.74, cy: 0.98, rx: 0.90, ry: 0.40, power: 4.0 },
  ];
  addLoftZ(cab, VC, cabSections, 28, {
    col: paint,
    aoFn: (wp) => (wp[1] > 1.55 ? 1.0 : 0.94 + 0.06 * clamp((wp[1] - 0.58) / 1.0, 0, 1)),
    colFn: (wp) => {
      // Subtle tumblehome top taper pull-in above beltline (y > 1.45)
      void wp;
      return paint;
    },
  });
  // Slight roof crown & subtle tumblehome upper bevel cap + visor rib + amber clearance markers
  addRoundedBox(cab, VC, [1.72, 0.14, 1.58], [0, 2.28, 1.70], { radius: 0.06, segs: 2, col: paint });
  addRoundedBox(cab, VP, [1.54, 0.05, 0.14], [0, 2.34, 2.39], { radius: 0.018, segs: 1, col: charcoal });
  for (const sx of [-0.62, 0.62]) {
    addRoundedBox(cab, VE, [0.14, 0.045, 0.055], [sx, 2.35, 2.44], { radius: 0.01, segs: 1, col: srgb("#F59E0B") });
  }
  // Raked curved dark-tinted dielectric windshield + EPDM rubber gasket + dual wipers (seated proud of sloped cab loft!)
  addRoundedBox(cab, VP, [1.66, 0.66, 0.08], [0, 1.85, 2.592], { radius: 0.03, segs: 2, rx: -0.21, col: darkTrim });
  addRoundedBox(cab, VM, [1.52, 0.54, 0.086], [0, 1.85, 2.608], { radius: 0.025, segs: 2, rx: -0.21, col: srgb("#121B26") });
  for (const wx of [-0.46, 0.16]) {
    addRoundedBox(cab, VP, [0.46, 0.022, 0.028], [wx + 0.18, 1.59, 2.685], { radius: 0.006, segs: 1, rz: 0.14, col: srgb("#12151A") });
  }
  // Forehead carrier stripe decal above grille (+0.02 m proud of cab loft front!)
  addQuadFace(cab, FL, [
    [0.74, 1.24, 2.755], [-0.74, 1.24, 2.755], [-0.74, 1.44, 2.755], [0.74, 1.44, 2.755],
  ], [0, 0, 1], uv.brandTop);
  // Recessed dark slatted radiator grille between clear-lens headlamps
  addRoundedBox(cab, VP, [1.04, 0.30, 0.075], [0, 0.96, 2.725], { radius: 0.025, segs: 1, col: grilleDark });
  for (let k = -1; k <= 1; k++) {
    addRoundedBox(cab, VM, [0.96, 0.024, 0.03], [0, 0.96 + k * 0.074, 2.762], { radius: 0.006, segs: 1, col: srgb("#8A94A0") });
  }
  // Recessed clear-lens multi-element headlamp housings inside dark smoked bezels + amber corners!
  for (const sx of [-1, 1]) {
    addRoundedBox(cab, VP, [0.36, 0.22, 0.080], [sx * 0.72, 0.96, 2.712], { radius: 0.028, segs: 2, col: grilleDark });
    // Twin round chrome reflector rings inside smoked bezel
    addTorus(cab, VM, 0.050, 0.008, 16, 6, { center: [sx * 0.62, 0.955, 2.742], rx: Math.PI / 2, col: srgb("#B8C2CC") });
    addTorus(cab, VM, 0.036, 0.007, 14, 6, { center: [sx * 0.74, 0.955, 2.742], rx: Math.PI / 2, col: srgb("#B8C2CC") });
    addRoundedBox(cab, VE, [0.09, 0.085, 0.022], [sx * 0.62, 0.955, 2.744], { radius: 0.02, segs: 1, col: srgb("#FFFDF0") });
    addRoundedBox(cab, VE, [0.065, 0.065, 0.022], [sx * 0.74, 0.955, 2.744], { radius: 0.016, segs: 1, col: srgb("#F0F6FC") });
    addRoundedBox(cab, VE, [0.16, 0.018, 0.020], [sx * 0.66, 1.035, 2.746], { radius: 0.006, segs: 1, col: srgb("#E2F2FF") });
    addRoundedBox(cab, VE, [0.075, 0.14, 0.026], [sx * 0.85, 0.955, 2.738], { radius: 0.014, segs: 1, col: srgb("#F59E0B") });
    addRoundedBox(cab, GL, [0.33, 0.19, 0.020], [sx * 0.72, 0.96, 2.758], { radius: 0.024, segs: 2 });
    // Flush side windows (tapered inward slightly matching tumblehome!), handles, step & rounded wheel arch flares!
    addRoundedBox(cab, VP, [0.048, 0.60, 0.94], [sx * 0.922, 1.82, 1.78], { radius: 0.018, segs: 2, rz: -sx * 0.08, col: darkTrim });
    addRoundedBox(cab, GL, [0.055, 0.52, 0.86], [sx * 0.928, 1.82, 1.78], { radius: 0.014, segs: 2, rz: -sx * 0.08 });
    addRoundedBox(cab, VP, [0.04, 0.055, 0.17], [sx * 0.974, 1.38, 1.24], { radius: 0.012, segs: 1, col: darkTrim });
    addRoundedBox(cab, VP, [0.026, 0.84, 0.018], [sx * 0.968, 1.06, 1.08], { radius: 0.005, segs: 1, col: darkTrim });
    addRoundedBox(cab, VP, [0.09, 0.11, 0.46], [sx * 0.935, 0.62, 1.78], { radius: 0.02, segs: 1, col: charcoal });
    addRoundedBox(cab, VP, [0.06, 0.40, 0.09], [sx * 0.94, 1.44, 2.62], { radius: 0.024, segs: 2, col: charcoal });
    // Rounded sculpted fender flare wheel arch over front tires
    addTorus(cab, VP, 0.44, 0.058, 22, 10, { center: [sx * 0.915, 0.37, 1.82], rz: Math.PI / 2, a0: -Math.PI * 0.52, a1: Math.PI * 0.52, col: darkTrim });
    // 3-piece convex commercial mirror arms & housing
    addTube(cab, VM, [[sx * 0.93, 1.96, 2.24], [sx * 1.19, 2.00, 2.34], [sx * 1.19, 1.58, 2.34], [sx * 0.95, 1.58, 2.26]], 0.015, 8, { col: darkTrim });
    addRoundedBox(cab, VP, [0.085, 0.36, 0.16], [sx * 1.21, 1.82, 2.36], { radius: 0.026, segs: 2, col: darkTrim });
    // Door stripe accent decal (left-to-right side UV!)
    addQuadFace(cab, FL, [
      [sx * 0.980, 1.08, sx > 0 ? 1.16 : 2.38],
      [sx * 0.980, 1.08, sx > 0 ? 2.38 : 1.16],
      [sx * 0.980, 1.28, sx > 0 ? 2.38 : 1.16],
      [sx * 0.980, 1.28, sx > 0 ? 1.16 : 2.38],
    ], [sx, 0, 0], uv.stripe);
  }
  // Contoured sculpted automotive front bumper: upper step ledge, lower air dam, center intake grille & recessed fog lamps!
  addRoundedBox(cab, VP, [1.98, 0.22, 0.28], [0, 0.62, 2.74], { radius: 0.055, segs: 3, col: charcoal });
  addRoundedBox(cab, VP, [1.92, 0.13, 0.24], [0, 0.45, 2.71], { radius: 0.04, segs: 2, col: srgb("#1D232B") });
  addRoundedBox(cab, VP, [0.84, 0.095, 0.05], [0, 0.46, 2.815], { radius: 0.016, segs: 1, col: srgb("#0F1318") });
  for (const sx of [-0.70, 0.70]) {
    addRoundedBox(cab, VP, [0.22, 0.12, 0.06], [sx, 0.56, 2.845], { radius: 0.024, segs: 1, col: srgb("#10141A") });
    addTorus(cab, VM, 0.042, 0.008, 16, 6, { center: [sx, 0.56, 2.872], rx: Math.PI / 2, col: srgb("#9CA6B2") });
    addRoundedBox(cab, VE, [0.066, 0.066, 0.02], [sx, 0.56, 2.874], { radius: 0.018, segs: 1, col: srgb("#FEF3C7") });
  }
  addQuadFace(cab, FL, [
    [0.24, 0.49, 2.89], [-0.24, 0.49, 2.89], [-0.24, 0.65, 2.89], [0.24, 0.65, 2.89],
  ], [0, 0, 1], uv.plate);
}

// ===========================================================================
// 2. fleet_t1_van.glb — WP20.5b Authentic Taiwan Cab-Over Light Cargo Van
//    (中華菱利 Veryca / Town Ace 廂車 proportions, 100% FLUSH crowned ribbed roof!)
// ===========================================================================
function buildT1Van() {
  const root = new NodeBuilder("fleet_t1_van");
  const body = root.child("van_body");
  const uv = liveryRowUV(0); // 山貓宅急送 / LYNXHOME EXPRESS · KLC-2074
  const white = srgb("#D8DDE0"); // <= 0.78 linear (no blown-out white wash under 5600K sun!)
  const ribWhite = srgb("#CBD2D6");
  const darkTrim = srgb("#1B212A");
  const charcoal = srgb("#262D38");
  const roofEdgeY = 1.90;

  // Single unified cab-over van hull extruded via clean rounded superellipse loft along Z!
  // Short raked cab-over nose (z=+1.94 -> +1.42), flat tall cargo box (z=+1.20 -> -1.94),
  // subtle tumblehome & rounded 0.06 m roof-rail chamfers. Bottom sits at y=0.40 (CLEAR of tire tops at 0.62 -> wait: wheel arches outside!).
  const hullSections = [
    { z: -1.98, cy: 1.18, rx: 0.84, ry: 0.71, power: 6.5 },
    { z: -1.88, cy: 1.19, rx: 0.87, ry: 0.73, power: 6.5 },
    { z: 0.82,  cy: 1.19, rx: 0.87, ry: 0.73, power: 6.5 },
    { z: 1.16,  cy: 1.19, rx: 0.86, ry: 0.72, power: 6.0 },
    { z: 1.48,  cy: 1.16, rx: 0.85, ry: 0.68, power: 5.2 },
    { z: 1.72,  cy: 1.00, rx: 0.85, ry: 0.50, power: 4.8 },
    { z: 1.92,  cy: 0.86, rx: 0.84, ry: 0.36, power: 4.6 },
    { z: 2.02,  cy: 0.80, rx: 0.80, ry: 0.30, power: 4.2 },
  ];
  addLoftZ(body, VC, hullSections, 32, {
    col: white,
    aoFn: (wp) => (wp[1] > 1.70 ? 1.0 : 0.90 + 0.10 * clamp((wp[1] - 0.46) / 1.24, 0, 1)),
  });
  // Explicit 100% FLUSH crowned longitudinal-ribbed white clearcoat roof rising ABOVE side walls (maxY = 1.96!)
  addRoundedBox(body, VC, [1.62, 0.08, 2.98], [0, 1.90, -0.44], { radius: 0.036, segs: 2, col: white });
  for (const rxOff of [-0.54, -0.18, 0.18, 0.54]) {
    addRoundedBox(body, VC, [0.11, 0.032, 2.66], [rxOff, 1.946, -0.50], { radius: 0.012, segs: 1, col: ribWhite });
  }
  // Low-profile dark roof drip channels tucked cleanly BELOW roof crown (y = 1.885 <= roofEdgeY!)
  for (const sx of [-0.82, 0.82]) {
    addRoundedBox(body, VP, [0.024, 0.024, 2.86], [sx, 1.88, -0.46], { radius: 0.008, segs: 1, col: charcoal });
  }

  // Sculpted dark charcoal front & rear bumpers + fog lamps + parody plates (`KLC-2074`)
  addRoundedBox(body, VP, [1.76, 0.28, 0.24], [0, 0.48, 1.98], { radius: 0.055, segs: 2, col: charcoal });
  addRoundedBox(body, VP, [1.76, 0.22, 0.22], [0, 0.48, -1.96], { radius: 0.045, segs: 2, col: charcoal });
  for (const sx of [-0.54, 0.54]) {
    addRoundedBox(body, VE, [0.13, 0.075, 0.03], [sx, 0.46, 2.095], { radius: 0.012, segs: 1, col: srgb("#FEF3C7") });
  }
  addQuadFace(body, FL, [[0.22, 0.40, 2.11], [-0.22, 0.40, 2.11], [-0.22, 0.54, 2.11], [0.22, 0.54, 2.11]], [0, 0, 1], uv.plate);

  // WP20.5d: Dark smoked automotive windshield (glossy dark-metal tint, ZERO pale sky wash) framed by a bold
  // black EPDM rubber perimeter gasket + A-pillar weatherstrips seated cleanly PROUD of the raked nose loft.
  addRoundedBox(body, VP, [1.54, 0.64, 0.08], [0, 1.49, 1.735], { radius: 0.030, segs: 2, rx: -0.60, col: srgb("#0C0F13") });
  addRoundedBox(body, VM, [1.38, 0.48, 0.088], [0, 1.49, 1.752], { radius: 0.022, segs: 2, rx: -0.60, col: srgb("#101823") });
  for (const sx of [-1, 1]) {
    addRoundedBox(body, VP, [0.05, 0.66, 0.06], [sx * 0.76, 1.49, 1.745], { radius: 0.018, segs: 2, rx: -0.60, rz: sx * -0.04, col: srgb("#0A0C10") });
  }
  for (const wx of [-0.36, 0.14]) {
    addRoundedBox(body, VP, [0.40, 0.022, 0.026], [wx + 0.12, 1.26, 1.915], { radius: 0.005, segs: 1, rz: 0.14, col: srgb("#12151A") });
  }
  // Deep recessed slatted radiator grille + multi-element crystal headlamp housings & amber corners (PROUD of nose loft!)
  addQuadFace(body, FL, [[0.62, 1.01, 2.052], [-0.62, 1.01, 2.052], [-0.62, 1.15, 2.052], [0.62, 1.15, 2.052]], [0, 0, 1], uv.brandTop);
  // WP20.5d: Crisp dark-charcoal horizontal slatted upper grille (5 deep slats in a black recess)
  addRoundedBox(body, VP, [0.92, 0.25, 0.085], [0, 0.78, 2.028], { radius: 0.024, segs: 1, col: srgb("#07090C") });
  for (let k = -2; k <= 2; k++) {
    addRoundedBox(body, VP, [0.86, 0.020, 0.040], [0, 0.78 + k * 0.044, 2.062], { radius: 0.005, segs: 1, col: srgb("#2A3038") });
  }
  addRoundedBox(body, VM, [0.94, 0.016, 0.030], [0, 0.912, 2.064], { radius: 0.006, segs: 1, col: srgb("#4A525C") });
  // Lower bumper air intake (dark recess + 2 slats between the fog lamps)
  addRoundedBox(body, VP, [0.74, 0.10, 0.030], [0, 0.465, 2.098], { radius: 0.020, segs: 1, col: srgb("#07090C") });
  for (const dy of [-0.022, 0.022]) {
    addRoundedBox(body, VP, [0.70, 0.012, 0.020], [0, 0.465 + dy, 2.112], { radius: 0.004, segs: 1, col: srgb("#30363F") });
  }
  for (const sx of [-1, 1]) {
    // Recessed dark anthracite headlamp bezel housing with crisp inner reflector bowls (NO milky outer cover glare!)
    addRoundedBox(body, VP, [0.35, 0.22, 0.090], [sx * 0.62, 0.80, 2.004], { radius: 0.026, segs: 2, col: srgb("#080A0D") });
    addRoundedBox(body, VP, [0.372, 0.242, 0.030], [sx * 0.62, 0.80, 2.030], { radius: 0.030, segs: 2, col: srgb("#1C2128") });
    addLathe(body, VM, [[0.056, 0.0], [0.050, 0.010], [0.034, 0.019], [0.002, 0.024]], 16, { center: [sx * 0.54, 0.795, 2.046], rx: Math.PI / 2, col: srgb("#7E8894") });
    addLathe(body, VM, [[0.040, 0.0], [0.036, 0.008], [0.024, 0.015], [0.002, 0.019]], 14, { center: [sx * 0.65, 0.795, 2.048], rx: Math.PI / 2, col: srgb("#7E8894") });
    addTorus(body, VP, 0.060, 0.007, 18, 6, { center: [sx * 0.54, 0.795, 2.052], rx: Math.PI / 2, col: srgb("#0A0C10") });
    addTorus(body, VP, 0.044, 0.006, 16, 6, { center: [sx * 0.65, 0.795, 2.052], rx: Math.PI / 2, col: srgb("#0A0C10") });
    addRoundedBox(body, VE, [0.040, 0.040, 0.020], [sx * 0.54, 0.795, 2.068], { radius: 0.012, segs: 1, col: srgb("#F6F1DC") });
    addRoundedBox(body, VE, [0.030, 0.030, 0.020], [sx * 0.65, 0.795, 2.064], { radius: 0.010, segs: 1, col: srgb("#E6EEF6") });
    addRoundedBox(body, VE, [0.13, 0.010, 0.016], [sx * 0.585, 0.885, 2.056], { radius: 0.003, segs: 1, col: srgb("#CFE6F8") });
    addRoundedBox(body, VE, [0.050, 0.11, 0.024], [sx * 0.745, 0.795, 2.056], { radius: 0.010, segs: 1, col: srgb("#E08A0A") });
    // Wrap-around rear vertical LED taillight clusters (proud clear of tailgate!)
    addRoundedBox(body, VP, [0.14, 0.50, 0.065], [sx * 0.78, 0.90, -2.015], { radius: 0.02, segs: 1, col: darkTrim });
    addRoundedBox(body, VE, [0.10, 0.22, 0.036], [sx * 0.78, 1.00, -2.055], { radius: 0.01, segs: 1, col: srgb("#DC2626") });
    addRoundedBox(body, VE, [0.10, 0.10, 0.036], [sx * 0.78, 0.80, -2.055], { radius: 0.01, segs: 1, col: srgb("#F59E0B") });
    addRoundedBox(body, VE, [0.10, 0.075, 0.036], [sx * 0.78, 0.69, -2.055], { radius: 0.01, segs: 1, col: srgb("#F1F5F9") });
    // Side rub-strips, flush dark-tinted cab windows, door handles, aero mirrors & fender flares
    addRoundedBox(body, VP, [0.04, 0.075, 3.04], [sx * 0.875, 0.64, -0.18], { radius: 0.014, segs: 1, col: charcoal });
    addRoundedBox(body, VP, [0.042, 0.50, 0.80], [sx * 0.868, 1.44, 0.98], { radius: 0.014, segs: 1, col: srgb("#0C0F13") });
    addRoundedBox(body, VM, [0.050, 0.42, 0.70], [sx * 0.874, 1.44, 0.98], { radius: 0.012, segs: 1, col: srgb("#121A25") });
    addRoundedBox(body, VP, [0.036, 0.048, 0.15], [sx * 0.892, 1.06, 0.74], { radius: 0.012, segs: 1, col: darkTrim });
    for (const wz of [-1.20, 1.24]) {
      addTorus(body, VP, 0.355, 0.048, 22, 8, { center: [sx * 0.855, 0.30, wz], rz: Math.PI / 2, a0: -Math.PI * 0.52, a1: Math.PI * 0.52, col: darkTrim });
    }
    addTube(body, VP, [[sx * 0.85, 1.24, 1.26], [sx * 1.04, 1.28, 1.28]], 0.018, 8, { col: darkTrim });
    addRoundedBox(body, VP, [0.08, 0.24, 0.14], [sx * 1.06, 1.32, 1.27], { radius: 0.024, segs: 2, col: darkTrim });
    // Proud crisp side livery panel (`山貓宅急送 / LYNXHOME EXPRESS`)
    addQuadFace(body, FL, [
      [sx * 0.888, 0.76, sx > 0 ? -1.80 : 0.42],
      [sx * 0.888, 0.76, sx > 0 ? 0.42 : -1.80],
      [sx * 0.888, 1.54, sx > 0 ? 0.42 : -1.80],
      [sx * 0.888, 1.54, sx > 0 ? -1.80 : 0.42],
    ], [sx, 0, 0], uv.full);
  }
  // Articulated right sliding door (cleanly seated flush along right flank!)
  const doorR = root.child("door_slide_r", [0.875, 1.16, 0.34]);
  addRoundedBox(doorR, VC, [0.028, 1.18, 0.86], [0, 0, -0.43], { radius: 0.012, segs: 1, col: srgb("#065F46") });
  addQuadFace(doorR, FL, [[0.022, -0.32, -0.84], [0.022, -0.32, -0.02], [0.022, 0.18, -0.02], [0.022, 0.18, -0.84]], [1, 0, 0], uv.stripe);

  // Flush glazed rear tailgate (dark glass frame, wiper, proud livery & `KLC-2074` license recess — zero z-fight!)
  const tail = root.child("door_tailgate", [0, 1.80, -1.995]);
  addRoundedBox(tail, VC, [1.46, 1.24, 0.045], [0, -0.62, 0], { radius: 0.02, segs: 2, col: white });
  addRoundedBox(tail, VP, [1.20, 0.42, 0.036], [0, -0.28, -0.032], { radius: 0.016, segs: 1, col: darkTrim });
  addRoundedBox(tail, GL, [1.10, 0.34, 0.042], [0, -0.28, -0.040], { radius: 0.014, segs: 1 });
  addRoundedBox(tail, VP, [0.34, 0.020, 0.022], [0.14, -0.44, -0.068], { radius: 0.005, segs: 1, rz: -0.10, col: srgb("#12151A") });
  addQuadFace(tail, FL, [[-0.64, -1.00, -0.058], [0.64, -1.00, -0.058], [0.64, -0.54, -0.058], [-0.64, -0.54, -0.058]], [0, 0, -1], uv.full);
  addQuadFace(tail, FL, [[-0.22, -1.19, -0.064], [0.22, -1.19, -0.064], [0.22, -1.05, -0.064], [-0.22, -1.05, -0.064]], [0, 0, -1], uv.plate);
  // WP20.5d: Crisp dark tailgate shut-line seams + chrome plate lamp bar + rear emblem plinth (sharp read in Still 5)
  for (const sx of [-1, 1]) {
    addRoundedBox(body, VP, [0.014, 1.26, 0.010], [sx * 0.738, 1.18, -2.024], { radius: 0.003, segs: 1, col: srgb("#14181E") });
  }
  addRoundedBox(body, VP, [1.49, 0.014, 0.010], [0, 1.806, -2.024], { radius: 0.003, segs: 1, col: srgb("#14181E") });
  addRoundedBox(body, VP, [1.49, 0.014, 0.010], [0, 0.553, -2.024], { radius: 0.003, segs: 1, col: srgb("#14181E") });
  addRoundedBox(tail, VM, [0.50, 0.026, 0.016], [0, -1.025, -0.066], { radius: 0.006, segs: 1, col: srgb("#9AA4AE") });
  addRoundedBox(tail, VP, [0.54, 0.20, 0.010], [0, -1.12, -0.056], { radius: 0.010, segs: 1, col: srgb("#1A1F26") });

  // 4 wide 28-segment tires strictly aligned outside chassis track & seated flush at y=0.0
  for (const [nm, pos] of [["wheel_fl", [-0.79, 0.30, 1.24]], ["wheel_fr", [0.79, 0.30, 1.24]], ["wheel_rl", [-0.79, 0.30, -1.20]], ["wheel_rr", [0.79, 0.30, -1.20]]]) {
    addWheel(root.child(nm, pos), 0.30, 0.22, 28, false);
  }
  // WP20.5b mathematical guard: ZERO side-wall/trim vertices may protrude above flush roofEdgeY!
  for (const [k, pr] of body.prims.entries()) {
    if (k.startsWith(VC)) continue;
    for (let i = 0; i < pr.vcount; i++) {
      const y = pr.pos[i * 3 + 1];
      if (y > roofEdgeY + 0.002) {
        throw new Error(`fleet_t1_van.glb side/trim vertex exceeds roofEdgeY (${y.toFixed(3)} > ${roofEdgeY}) in ${k}`);
      }
    }
  }
  return exportGlb("fleet_t1_van.glb", root);
}

// ===========================================================================
// 3. fleet_t2a_box35t.glb — Crisp 3.5t light cab-forward dry box truck (~10,800 tris)
// ===========================================================================
function buildT2ABox() {
  const root = new NodeBuilder("fleet_t2a_box35t");
  const cab = root.child("cab_shell");
  const uv = liveryRowUV(2); // 東榮貨運 / DONGRONG FREIGHT · HLN-8821
  addCommercialCab(cab, 2, "#D6DBDE");

  // Exposed ladder-frame chassis rails, fuel tank, battery box & side underrun bars
  for (const sx of [-0.46, 0.46]) addRoundedBox(root, VM, [0.10, 0.22, 5.20], [sx, 0.64, -0.20], { radius: 0.015, segs: 1, col: srgb("#2B3038") });
  addRoundedBox(root, VM, [0.46, 0.38, 0.86], [-0.72, 0.60, 0.06], { radius: 0.04, segs: 2, col: srgb("#4B5563") });
  for (const sx of [-0.98, 0.98]) {
    addTube(root, VM, [[sx, 0.62, 0.62], [sx, 0.62, -0.92]], 0.022, 8, { col: srgb("#CBD5E1") });
    addTube(root, VM, [[sx, 0.44, 0.62], [sx, 0.44, -0.92]], 0.022, 8, { col: srgb("#CBD5E1") });
  }
  // Corrugated aluminum cargo box + beveled corner extrusions + amber LEDs + crisp `東榮貨運` livery panels!
  const box = root.child("cargo_box");
  addRoundedBox(box, CR, [2.10, 2.08, 3.68], [0, 1.88, -1.00], { radius: 0.04, segs: 2, col: srgb("#E2E8F0"), mpt: 1.6 });
  for (const sx of [-1.05, 1.05]) {
    addRoundedBox(box, VM, [0.065, 2.12, 0.065], [sx, 1.88, 0.84], { radius: 0.02, segs: 1, col: srgb("#CBD5E1") });
    addRoundedBox(box, VM, [0.065, 2.12, 0.065], [sx, 1.88, -2.84], { radius: 0.02, segs: 1, col: srgb("#CBD5E1") });
    addRoundedBox(box, VE, [0.04, 0.06, 0.14], [sx * 1.01, 2.86, 0.60], { radius: 0.01, segs: 1, col: srgb("#F59E0B") });
    addRoundedBox(box, VE, [0.04, 0.06, 0.14], [sx * 1.01, 2.86, -2.60], { radius: 0.01, segs: 1, col: srgb("#F59E0B") });
    // Fixed: left-to-right side UV!
    const sgn = Math.sign(sx);
    addQuadFace(box, FL, [
      [sgn * 1.068, 1.24, sgn > 0 ? -2.60 : 0.60],
      [sgn * 1.068, 1.24, sgn > 0 ? 0.60 : -2.60],
      [sgn * 1.068, 2.28, sgn > 0 ? 0.60 : -2.60],
      [sgn * 1.068, 2.28, sgn > 0 ? -2.60 : 0.60],
    ], [sgn, 0, 0], uv.full);
  }
  // Twin articulated rear doors w/ vertical stainless cam-lock rods, hinges, livery & dock bumpers
  for (const [nm, sx] of [["door_rear_l", -1.00], ["door_rear_r", 1.00]]) {
    const d = root.child(nm, [sx, 1.88, -2.86]);
    const dx = -sx * 0.50;
    addRoundedBox(d, CR, [0.98, 2.02, 0.07], [dx, 0, 0], { radius: 0.02, segs: 2, col: srgb("#E2E8F0") });
    addTube(d, VM, [[dx - sx * 0.25, -0.88, -0.055], [dx - sx * 0.25, 0.88, -0.055]], 0.018, 8, { col: srgb("#D4DCE4") });
    for (const hy of [-0.62, 0.0, 0.62]) {
      addRoundedBox(d, VM, [0.10, 0.06, 0.04], [dx + sx * 0.44, hy, -0.048], { radius: 0.01, segs: 1, col: srgb("#94A3B8") });
    }
    // ONE unified un-squashed banner spanning both twin rear doors (left door = left half, right door = right half!)
    const doorUv = sx < 0 ? uv.fullLeft : uv.fullRight;
    addQuadFace(d, FL, [[dx - 0.49, -0.28, -0.050], [dx + 0.49, -0.28, -0.050], [dx + 0.49, 0.38, -0.050], [dx - 0.49, 0.38, -0.050]], [0, 0, -1], doorUv);
  }
  // Rear step bumper, rubber dock bumpers, bright red/amber LED taillights, mudflaps & `HLN-8821` plate
  addRoundedBox(root, VP, [2.04, 0.16, 0.18], [0, 0.60, -2.90], { radius: 0.025, segs: 1, col: srgb("#2A313C") });
  for (const sx of [-0.74, 0.74]) {
    addRoundedBox(root, VP, [0.16, 0.22, 0.14], [sx, 0.78, -2.88], { radius: 0.03, segs: 1, col: srgb("#1A1E24") });
    addRoundedBox(root, VP, [0.46, 0.18, 0.06], [sx, 0.62, -2.99], { radius: 0.015, segs: 1, col: srgb("#181C22") });
    addRoundedBox(root, VE, [0.22, 0.12, 0.03], [sx - Math.sign(sx) * 0.08, 0.62, -3.025], { radius: 0.01, segs: 1, col: srgb("#DC2626") });
    addRoundedBox(root, VE, [0.14, 0.12, 0.03], [sx + Math.sign(sx) * 0.12, 0.62, -3.025], { radius: 0.01, segs: 1, col: srgb("#F59E0B") });
    addRoundedBox(root, VP, [0.44, 0.46, 0.025], [sx * 1.12, 0.32, -2.04], { radius: 0.008, segs: 1, col: srgb("#14171C") });
  }
  addQuadFace(root, FL, [[-0.22, 0.54, -3.005], [0.22, 0.54, -3.005], [0.22, 0.68, -3.005], [-0.22, 0.68, -3.005]], [0, 0, -1], uv.plate);
  // Front single + rear dual deep wide wheels (28 segs!)
  addWheel(root.child("wheel_fl", [-0.88, 0.365, 1.82]), 0.365, 0.24, 28, false);
  addWheel(root.child("wheel_fr", [0.88, 0.365, 1.82]), 0.365, 0.24, 28, false);
  addWheel(root.child("wheel_rl", [-0.82, 0.365, -1.56]), 0.365, 0.21, 28, true);
  addWheel(root.child("wheel_rr", [0.82, 0.365, -1.56]), 0.365, 0.21, 28, true);
  return exportGlb("fleet_t2a_box35t.glb", root);
}

// ===========================================================================
// 4. fleet_t2b_reefer35t.glb — Crisp 3.5t dual-zone insulated reefer (~12,200 tris)
// ===========================================================================
function buildT2BReefer() {
  const root = new NodeBuilder("fleet_t2b_reefer35t");
  const cab = root.child("cab_shell");
  const uv = liveryRowUV(0); // 山貓宅急送 / LYNXHOME EXPRESS (emerald + amber + white!)
  const uvCool = liveryRowUV(3); // `-18.0°C / +3.5°C` header strip from row 3!
  addCommercialCab(cab, 0, "#D8DDE0");

  // Smooth insulated FRP clearcoat sandwich-panel box + stainless corner caps + crisp side livery!
  const box = root.child("reefer_box");
  addRoundedBox(box, VC, [2.14, 2.12, 3.74], [0, 1.90, -1.00], { radius: 0.065, segs: 2, col: srgb("#D7DDE0") });
  for (const sx of [-1.06, 1.06]) {
    const sgn = Math.sign(sx);
    addRoundedBox(box, VM, [0.07, 2.14, 0.07], [sx, 1.90, 0.85], { radius: 0.025, segs: 2, col: srgb("#CBD5E1") });
    addRoundedBox(box, VM, [0.07, 2.14, 0.07], [sx, 1.90, -2.85], { radius: 0.025, segs: 2, col: srgb("#CBD5E1") });
    addRoundedBox(box, VE, [0.04, 0.06, 0.14], [sgn * 1.07, 2.89, 0.56], { radius: 0.01, segs: 1, col: srgb("#F59E0B") });
    addRoundedBox(box, VE, [0.04, 0.06, 0.14], [sgn * 1.07, 2.89, -2.56], { radius: 0.01, segs: 1, col: srgb("#F59E0B") });
    // Fixed: left-to-right side UV!
    addQuadFace(box, FL, [
      [sgn * 1.088, 1.26, sgn > 0 ? -2.56 : 0.56],
      [sgn * 1.088, 1.26, sgn > 0 ? 0.56 : -2.56],
      [sgn * 1.088, 2.34, sgn > 0 ? 0.56 : -2.56],
      [sgn * 1.088, 2.34, sgn > 0 ? -2.56 : 0.56],
    ], [sgn, 0, 0], uv.full);
    // Thin `-18.0°C / +3.5°C` cold-chain accent stripe near top edge
    addQuadFace(box, FL, [
      [sgn * 1.088, 2.48, sgn > 0 ? -2.56 : 0.56],
      [sgn * 1.088, 2.48, sgn > 0 ? 0.56 : -2.56],
      [sgn * 1.088, 2.74, sgn > 0 ? 0.56 : -2.56],
      [sgn * 1.088, 2.74, sgn > 0 ? -2.56 : 0.56],
    ], [sgn, 0, 0], uvCool.stripe);
  }
  // Rounded nose-mount refrigeration condenser pod + perforated fan grille + dual-zone LED status bar
  const pod = root.child("reefer_condenser", [0, 2.66, 1.06]);
  addLoftZ(pod, VC, [
    { z: -0.22, cy: 0, rx: 0.58, ry: 0.30, power: 2.8 },
    { z: 0.14,  cy: 0, rx: 0.56, ry: 0.28, power: 2.6 },
    { z: 0.44,  cy: -0.02, rx: 0.46, ry: 0.22, power: 2.4 },
  ], 22, { col: srgb("#E2ECF3") });
  addLathe(pod, VM, [[0.01, -0.02], [0.20, -0.02], [0.22, 0.02], [0.01, 0.02]], 18, { center: [0, 0, 0.45], rx: Math.PI / 2, col: srgb("#1E293B") });
  addRoundedBox(pod, VE, [0.46, 0.06, 0.03], [0, 0.18, 0.44], { radius: 0.012, segs: 1, col: srgb("#38BDF8") });

  // Physical side 220V shore-power socket node (matches Fugang catenary cable hook at local (-1.06, 1.18, 0.55)!)
  const sock = root.child("shore_power_socket_node", [-1.08, 1.18, 0.55]);
  addRoundedBox(sock, VM, [0.09, 0.22, 0.18], [0, 0, 0], { radius: 0.02, segs: 2, col: srgb("#334155") });
  addLathe(sock, VP, [[0.01, -0.02], [0.045, -0.02], [0.045, 0.03], [0.01, 0.03]], 12, { center: [-0.04, -0.03, 0], rz: Math.PI / 2, col: srgb("#0F172A") });
  addRoundedBox(sock, VE, [0.03, 0.05, 0.08], [-0.045, 0.06, 0], { radius: 0.01, segs: 1, col: srgb("#22D3EE") });

  // Chassis rails + side underrun
  for (const sx of [-0.46, 0.46]) addRoundedBox(root, VM, [0.10, 0.22, 5.20], [sx, 0.64, -0.20], { radius: 0.015, segs: 1, col: srgb("#2B3038") });
  for (const sx of [-0.98, 0.98]) addTube(root, VM, [[sx, 0.56, 0.62], [sx, 0.56, -0.92]], 0.024, 8, { col: srgb("#CBD5E1") });

  // Thick insulated rear doors with proud `山貓宅急送` dual-door branding, stainless cam-lock rods, `-18.0°C / +3.5°C` header decal!
  for (const [nm, sx] of [["door_rear_l", -1.02], ["door_rear_r", 1.02]]) {
    const d = root.child(nm, [sx, 1.90, -2.87]);
    const dx = -sx * 0.51;
    addRoundedBox(d, VC, [1.00, 2.04, 0.11], [dx, 0, 0], { radius: 0.03, segs: 2, col: srgb("#D4DADE") });
    addTube(d, VM, [[dx - sx * 0.26, -0.88, -0.075], [dx - sx * 0.26, 0.88, -0.075]], 0.020, 10, { col: srgb("#CBD5E1") });
    // Door latch handle & stainless hinges
    addRoundedBox(d, VM, [0.055, 0.18, 0.04], [dx - sx * 0.20, -0.18, -0.085], { radius: 0.01, segs: 1, col: srgb("#64748B") });
    for (const hy of [-0.66, 0.0, 0.66]) {
      addRoundedBox(d, VM, [0.11, 0.065, 0.045], [dx + sx * 0.45, hy, -0.068], { radius: 0.01, segs: 1, col: srgb("#94A3B8") });
    }
    // ONE unified un-squashed rear-door banner & top cold-chain header strip across both twin doors!
    const doorUv = sx < 0 ? uv.fullLeft : uv.fullRight;
    const stripUv = sx < 0 ? uvCool.stripeLeft : uvCool.stripeRight;
    addQuadFace(d, FL, [[dx - 0.50, -0.20, -0.068], [dx + 0.50, -0.20, -0.068], [dx + 0.50, 0.48, -0.068], [dx - 0.50, 0.48, -0.068]], [0, 0, -1], doorUv);
    addQuadFace(d, FL, [[dx - 0.49, 0.62, -0.068], [dx + 0.49, 0.62, -0.068], [dx + 0.49, 0.90, -0.068], [dx - 0.49, 0.90, -0.068]], [0, 0, -1], stripUv);
  }
  // Rear center seal strip, rubber dock bumpers, step bumper, bright LED taillights, mudflaps & `KLC-2074` plate!
  addRoundedBox(root, VP, [0.03, 2.04, 0.05], [0, 1.90, -2.93], { radius: 0.008, segs: 1, col: srgb("#1E242D") });
  addRoundedBox(root, VP, [2.06, 0.16, 0.18], [0, 0.60, -2.92], { radius: 0.025, segs: 1, col: srgb("#2A313C") });
  for (const sx of [-0.76, 0.76]) {
    addRoundedBox(root, VP, [0.16, 0.22, 0.14], [sx, 0.78, -2.90], { radius: 0.03, segs: 1, col: srgb("#1A1E24") });
    addRoundedBox(root, VP, [0.46, 0.18, 0.06], [sx, 0.62, -3.01], { radius: 0.015, segs: 1, col: srgb("#181C22") });
    addRoundedBox(root, VE, [0.22, 0.12, 0.03], [sx - Math.sign(sx) * 0.08, 0.62, -3.045], { radius: 0.01, segs: 1, col: srgb("#DC2626") });
    addRoundedBox(root, VE, [0.14, 0.12, 0.03], [sx + Math.sign(sx) * 0.12, 0.62, -3.045], { radius: 0.01, segs: 1, col: srgb("#F59E0B") });
    addRoundedBox(root, VP, [0.44, 0.46, 0.025], [sx * 1.12, 0.32, -2.04], { radius: 0.008, segs: 1, col: srgb("#14171C") });
  }
  addQuadFace(root, FL, [[-0.22, 0.54, -3.025], [0.22, 0.54, -3.025], [0.22, 0.68, -3.025], [-0.22, 0.68, -3.025]], [0, 0, -1], uv.plate);

  const pvc = root.child("pvc_curtain_node", [0, 1.88, -2.76]);
  for (let i = 0; i < 8; i++) {
    const px = -0.84 + i * 0.24;
    addRoundedBox(pvc, GL, [0.22, 1.94, 0.014], [px, 0, 0], { radius: 0.004, segs: 1 });
  }
  addWheel(root.child("wheel_fl", [-0.88, 0.365, 1.82]), 0.365, 0.24, 28, false);
  addWheel(root.child("wheel_fr", [0.88, 0.365, 1.82]), 0.365, 0.24, 28, false);
  addWheel(root.child("wheel_rl", [-0.82, 0.365, -1.56]), 0.365, 0.21, 28, true);
  addWheel(root.child("wheel_rr", [0.82, 0.365, -1.56]), 0.365, 0.21, 28, true);
  return exportGlb("fleet_t2b_reefer35t.glb", root);
}

// ===========================================================================
// 5 & 6. traffic_sedan.glb & traffic_suv.glb — WP20.5b Tapered Fastback Sedan & Crossover SUV!
// ===========================================================================
function buildTrafficCar(fileName, isSuv) {
  const root = new NodeBuilder(fileName.replace(".glb", ""));
  const w = isSuv ? 0.90 : 0.87; // half-width
  const fz = isSuv ? 2.24 : 2.22;
  // Smoothly tapered automotive lower body loft (rounded nose, fenders & rear deck — NO wedding-cake box!)
  const bodySecs = isSuv ? [
    { z: -2.20, cy: 0.72, rx: w * 0.86, ry: 0.34, power: 4.0 },
    { z: -1.96, cy: 0.76, rx: w,        ry: 0.40, power: 4.5 },
    { z: 1.30,  cy: 0.74, rx: w,        ry: 0.38, power: 4.5 },
    { z: 1.98,  cy: 0.66, rx: w * 0.94, ry: 0.30, power: 3.8 },
    { z: 2.22,  cy: 0.56, rx: w * 0.80, ry: 0.21, power: 3.2 },
  ] : [
    { z: -2.22, cy: 0.62, rx: w * 0.82, ry: 0.24, power: 3.6 },
    { z: -1.86, cy: 0.68, rx: w,        ry: 0.32, power: 4.2 },
    { z: 1.24,  cy: 0.66, rx: w,        ry: 0.30, power: 4.2 },
    { z: 1.94,  cy: 0.58, rx: w * 0.94, ry: 0.24, power: 3.6 },
    { z: 2.20,  cy: 0.49, rx: w * 0.78, ry: 0.17, power: 3.0 },
  ];
  addLoftZ(root, VP, bodySecs, 28, { col: [1, 1, 1], tag: "tint" });

  // Tapered sloped-windshield fastback / crossover greenhouse (inward tumblehome!)
  const cabSecs = isSuv ? [
    { z: -1.98, cy: 1.02, rx: w * 0.80, ry: 0.16, power: 3.6 },
    { z: -1.62, cy: 1.28, rx: w * 0.79, ry: 0.34, power: 3.6 },
    { z: 0.46,  cy: 1.30, rx: w * 0.81, ry: 0.34, power: 3.6 },
    { z: 1.22,  cy: 0.96, rx: w * 0.89, ry: 0.14, power: 3.8 },
  ] : [
    { z: -1.72, cy: 0.86, rx: w * 0.78, ry: 0.12, power: 3.2 },
    { z: -0.96, cy: 1.14, rx: w * 0.76, ry: 0.28, power: 3.2 },
    { z: 0.36,  cy: 1.16, rx: w * 0.77, ry: 0.29, power: 3.2 },
    { z: 1.14,  cy: 0.84, rx: w * 0.87, ry: 0.11, power: 3.6 },
  ];
  addLoftZ(root, VP, cabSecs, 24, { col: [1, 1, 1], tag: "tint" });

  // Flush dark-tinted curved wrap glass (front windshield, side band & rear window)
  const glassSecs = isSuv ? [
    { z: -1.80, cy: 1.20, rx: w * 0.83, ry: 0.21, power: 4.0 },
    { z: 0.62,  cy: 1.22, rx: w * 0.84, ry: 0.22, power: 4.0 },
    { z: 1.06,  cy: 1.02, rx: w * 0.86, ry: 0.14, power: 4.0 },
  ] : [
    { z: -1.32, cy: 1.04, rx: w * 0.81, ry: 0.17, power: 3.8 },
    { z: 0.50,  cy: 1.08, rx: w * 0.82, ry: 0.19, power: 3.8 },
    { z: 0.96,  cy: 0.90, rx: w * 0.84, ry: 0.12, power: 3.8 },
  ];
  addLoftZ(root, GL, glassSecs, 20);

  // Dark lower sills, recessed dark grille, slim crystal headlamps & wrap-around red LED taillights
  addRoundedBox(root, VP, [w * 1.82, 0.18, 0.16], [0, 0.40, fz - 0.08], { radius: 0.04, segs: 1, col: srgb("#191F27") });
  addRoundedBox(root, VP, [w * 1.82, 0.18, 0.16], [0, 0.42, -fz + 0.08], { radius: 0.04, segs: 1, col: srgb("#191F27") });
  addRoundedBox(root, VP, [w * 0.98, 0.14, 0.05], [0, isSuv ? 0.58 : 0.50, fz - 0.04], { radius: 0.02, segs: 1, col: srgb("#12161C") });
  for (const sx of [-1, 1]) {
    addRoundedBox(root, VP, [0.28, 0.10, 0.07], [sx * (w * 0.66), isSuv ? 0.72 : 0.60, fz - 0.08], { radius: 0.02, segs: 1, col: srgb("#161B22") });
    addRoundedBox(root, VE, [0.22, 0.07, 0.04], [sx * (w * 0.66), isSuv ? 0.72 : 0.60, fz - 0.05], { radius: 0.014, segs: 1, col: srgb("#FFFDF0") });
    addRoundedBox(root, VE, [0.30, 0.09, 0.05], [sx * (w * 0.64), isSuv ? 0.80 : 0.68, -fz + 0.05], { radius: 0.016, segs: 1, col: srgb("#DC2626") });
  }
  for (const [sx, wz] of [[-w * 0.90, 1.32], [w * 0.90, 1.32], [-w * 0.90, -1.30], [w * 0.90, -1.30]]) {
    addWheel(root.child(`w_${sx > 0 ? "r" : "l"}_${wz > 0 ? "f" : "r"}`, [sx, isSuv ? 0.35 : 0.32, wz]), isSuv ? 0.35 : 0.32, 0.22, 20, false);
  }
  return exportGlb(fileName, root);
}


// ---------------------------------------------------------------------------
// WP20.5d: Sculpted parametric head / ellipsoid / smoothed-tube helpers (courier macro close-up)
// ---------------------------------------------------------------------------
const gauss2 = (a, b, sa, sb) => Math.exp(-(a * a) / (sa * sa) - (b * b) / (sb * sb));
/** Catmull-Rom resample a polyline into `n` smooth points (removes polyline facets on tubes). */
function smoothPath(pts, n) {
  const out = [];
  const seg = pts.length - 1;
  for (let i = 0; i < n; i++) {
    const u = (i / (n - 1)) * seg;
    const k = Math.min(seg - 1, Math.floor(u));
    const t = u - k;
    const p0 = pts[Math.max(0, k - 1)], p1 = pts[k], p2 = pts[k + 1], p3 = pts[Math.min(pts.length - 1, k + 2)];
    const t2 = t * t, t3 = t2 * t;
    out.push([0, 1, 2].map((c) => 0.5 * ((2 * p1[c]) + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3)));
  }
  return out;
}
/** Param UV-sphere with per-vertex radial displacement `shapeFn(dir) -> [x,y,z]` and color fn. */
function addParamSphere(node, mat, center, latSegs, lonSegs, shapeFn, colFn, opts = {}) {
  const p = node.prim(mat, opts.tag ?? "");
  const jnt = opts.jnt ?? null, wgt = opts.wgt ?? null;
  const rings = [];
  for (let i = 0; i <= latSegs; i++) {
    const th = (i / latSegs) * Math.PI;
    const row = [];
    for (let j = 0; j <= lonSegs; j++) {
      const ph = (j / lonSegs) * Math.PI * 2;
      const d = [Math.sin(th) * Math.sin(ph), Math.cos(th), Math.sin(th) * Math.cos(ph)];
      const lp = shapeFn(d, th, ph);
      const wp = [center[0] + lp[0], center[1] + lp[1], center[2] + lp[2]];
      row.push(p.addVert(wp, d, [j / lonSegs, i / latSegs], colFn(d, lp), jnt, wgt));
    }
    rings.push(row);
  }
  for (let i = 0; i < latSegs; i++) {
    for (let j = 0; j < lonSegs; j++) {
      p.addQuad(rings[i][j], rings[i + 1][j], rings[i + 1][j + 1], rings[i][j + 1]);
    }
  }
}

// ===========================================================================
// 7. courier_avatar.glb — WP20.5b Contoured Stylized-Realistic Courier (~4.2k tris)
//    on exact existing 18-joint glTF SKIN + 4 AnimationGroups!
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
  const poloDark = srgb("#0A4237");
  const hivis = srgb("#E8C547");
  const pants = srgb("#1E2836");
  const pocket = srgb("#18202B");
  const boots = srgb("#14181D");
  const sole = srgb("#2B3138");
  const skin = srgb("#DFA980");
  const browHair = srgb("#231D1A");
  const eyeCol = srgb("#1F1B18");
  const cap = srgb("#0F5C4D");

  // Contoured pelvis & dark web belt w/ brushed metal buckle
  addRoundedBox(root, CU, [0.32, 0.11, 0.20], [0, 0.90, 0], { radius: 0.048, segs: 2, col: pants, ...jw(1) });
  addLathe(root, CU, [[0.156, 0.93], [0.159, 0.962]], 28, { col: srgb("#121519"), ...jw(1) });
  addRoundedBox(root, VM, [0.052, 0.036, 0.02], [0, 0.946, 0.158], { radius: 0.006, segs: 1, col: srgb("#8A94A0"), ...jw(1) });

  // Contoured torso polo (#0F5C4D) w/ sharp horizontal #E8C547 reflective bands & placket
  addLathe(root, CU, [[0.01, 0.955], [0.152, 0.955], [0.156, 1.03]], 32, { col: polo, ...jw(2) });
  addLathe(root, CU, [[0.156, 1.03], [0.161, 1.078]], 32, { col: hivis, ...jw(2) });
  addLathe(root, CU, [[0.161, 1.078], [0.172, 1.18], [0.188, 1.29]], 32, { col: polo, ...jw(2) });
  addLathe(root, CU, [[0.188, 1.29], [0.193, 1.335]], 32, { col: hivis, ...jw(2) });
  addLathe(root, CU, [[0.193, 1.335], [0.186, 1.40], [0.125, 1.432], [0.088, 1.442], [0.01, 1.442]], 32, { col: polo, ...jw(3) });
  // Sculpted fold-down polo collar & front buttoned placket
  addTorus(root, CU, 0.086, 0.020, 24, 8, { center: [0, 1.448, -0.006], col: poloDark, ...jw(3) });
  addRoundedBox(root, CU, [0.032, 0.14, 0.016], [0, 1.375, 0.176], { radius: 0.005, segs: 1, col: poloDark, ...jw(3) });

  // WP20.5d: Smoothly subdivided sculpted head (22x40 param sphere): narrowed jaw & chin, flattened face plane,
  // fuller occiput, brow ridge, cheekbones, soft eye sockets, bridged nose & lips (zero faceted lathe head!).
  addLathe(root, CU, [[0.066, 1.43], [0.061, 1.47], [0.057, 1.51], [0.056, 1.545]], 28, { col: skin, ...jw(4) });
  const lipCol = srgb("#B9785E");
  addParamSphere(root, CU, [0, 1.606, 0.004], 22, 40, (d) => {
    const [dx, dy, dz] = d;
    let rx = 0.091, ry = 0.116, rz = 0.104;
    const low = clamp(-dy, 0, 1);
    rx *= 1 - 0.30 * Math.pow(low, 1.25);           // jaw taper toward chin
    rz *= 1 - 0.10 * Math.pow(low, 1.6) * (dz < 0 ? 1.6 : 0.4);
    if (dz < 0) rz *= 1.0 + 0.10 * clamp(dy + 0.3, 0, 1); // fuller occiput
    if (dz > 0.55) rz *= 1 - 0.05 * (dz - 0.55);     // flatter face plane
    let x = dx * rx, y = dy * ry, z = dz * rz;
    const front = clamp(dz, 0, 1);
    // nose (bridge -> tip), brow ridge, cheekbones, eye sockets, lips & chin
    z += 0.024 * gauss2(dx, dy + 0.10, 0.085, 0.16) * front * front;
    z += 0.010 * gauss2(dx, dy + 0.20, 0.06, 0.06) * front;
    z += 0.008 * gauss2(Math.abs(dx) - 0.30, dy - 0.20, 0.22, 0.06) * front;
    z += 0.006 * gauss2(Math.abs(dx) - 0.50, dy + 0.06, 0.16, 0.12) * front;
    z -= 0.008 * gauss2(Math.abs(dx) - 0.30, dy - 0.08, 0.12, 0.07) * front;
    z += 0.005 * gauss2(dx, dy + 0.40, 0.18, 0.05) * front;
    z += 0.007 * gauss2(dx, dy + 0.66, 0.20, 0.10) * front;
    return [x, y, z];
  }, (d) => {
    const [dx, dy, dz] = d;
    const front = clamp(dz, 0, 1);
    const socket = gauss2(Math.abs(dx) - 0.30, dy - 0.08, 0.12, 0.07) * front;
    const lips = gauss2(dx, dy + 0.40, 0.17, 0.045) * front;
    const blush = gauss2(Math.abs(dx) - 0.48, dy + 0.12, 0.16, 0.12) * front;
    let c = lerp3(skin, lipCol, lips * 0.75);
    c = lerp3(c, srgb("#D9946E"), blush * 0.35);
    const ao = 1 - socket * 0.22 - (dy < -0.85 ? 0.12 : 0);
    return [c[0] * ao, c[1] * ao, c[2] * ao];
  }, jw(5));
  for (const sx of [-1, 1]) {
    // Sculpted ears (flattened ellipsoid w/ inner concha shading)
    addParamSphere(root, CU, [sx * 0.090, 1.598, -0.008], 8, 14, (d) => [d[0] * 0.010, d[1] * 0.026, d[2] * 0.017], (d) => {
      const k = d[0] * sx < 0 ? 0.82 : 1.0;
      return [skin[0] * k, skin[1] * k, skin[2] * k];
    }, jw(5));
    // Natural almond eyes (small glossy dark irises inside sockets) + soft tapered brows
    addParamSphere(root, CU, [sx * 0.034, 1.618, 0.090], 6, 10, (d) => [d[0] * 0.010, d[1] * 0.006, d[2] * 0.005], () => eyeCol, jw(5));
    addTube(root, CU, smoothPath([[sx * 0.014, 1.636, 0.101], [sx * 0.034, 1.641, 0.100], [sx * 0.054, 1.636, 0.093]], 6), (t) => 0.0042 - t * 0.0016, 8, { col: browHair, ...jw(5) });
  }
  // Curved-brim courier cap with hair nape & crisp gold trim
  addLathe(root, CU, [[0.01, 1.652], [0.112, 1.652], [0.111, 1.698], [0.086, 1.744], [0.01, 1.756]], 32, { col: cap, ...jw(5) });
  addRoundedBox(root, CU, [0.14, 0.04, 0.06], [0, 1.632, -0.085], { radius: 0.016, segs: 2, col: browHair, ...jw(5) });
  // Curved cap visor brim (arched across forehead)
  addRoundedBox(root, CU, [0.165, 0.016, 0.11], [0, 1.652, 0.132], { radius: 0.006, segs: 3, rx: 0.15, col: hivis, ...jw(5) });

  // Contoured arms: overlapping cuffed polo short-sleeve -> smooth forearm joint blend -> articulated gripping hand!
  for (const [side, sJ, eJ, hJ] of [[-1, 6, 7, 8], [1, 9, 10, 11]]) {
    addTube(root, CU, [[side * 0.175, 1.38, 0], [side * 0.212, 1.29, 0.006], [side * 0.228, 1.21, 0.014], [side * 0.233, 1.135, 0.02]], (t) => 0.064 - t * 0.006, 24, { col: polo, ...jw(sJ) });
    addTorus(root, CU, 0.056, 0.011, 20, 8, { center: [side * 0.233, 1.142, 0.02], col: poloDark, ...jw(sJ) });
    // WP20.5d: Anatomical tapered forearm (muscle belly -> slim wrist) tucked inside the polo cuff w/ dual-bone weights
    addTube(root, CU, smoothPath([[side * 0.232, 1.18, 0.018], [side * 0.232, 1.12, 0.022], [side * 0.229, 1.04, 0.030], [side * 0.225, 0.96, 0.036], [side * 0.222, 0.905, 0.040]], 12), (t) => 0.029 + 0.019 * Math.pow(1 - t, 0.9) + 0.004 * Math.sin(Math.PI * clamp(t * 1.6, 0, 1)), 24, { col: skin, jnt: [eJ, sJ, 0, 0], wgt: [0.78, 0.22, 0, 0] });
    // Wrist-to-palm ellipsoid hand + tapered 3-joint curled fingers + opposable thumb gripping the dolly bar
    addParamSphere(root, CU, [side * 0.222, 0.866, 0.044], 10, 16, (d) => [d[0] * 0.026, d[1] * 0.036, d[2] * 0.019], (d) => {
      const k = d[2] < -0.3 ? 0.9 : 1.0;
      return [skin[0] * k, skin[1] * k, skin[2] * k];
    }, jw(hJ));
    addTube(root, CU, smoothPath([[side * 0.206, 0.872, 0.050], [side * 0.192, 0.856, 0.062], [side * 0.188, 0.842, 0.074]], 6), (t) => 0.0100 - t * 0.0028, 10, { col: skin, ...jw(hJ) });
    for (let f = -1.5; f <= 1.5; f += 1) {
      addTube(root, CU, smoothPath([
        [side * 0.222 + f * 0.0118, 0.836, 0.048],
        [side * 0.222 + f * 0.0118, 0.818, 0.062],
        [side * 0.222 + f * 0.0118, 0.818, 0.078],
        [side * 0.222 + f * 0.0118, 0.830, 0.086],
      ], 8), (t) => 0.0078 - t * 0.0022, 10, { col: skin, ...jw(hJ) });
    }
  }
  // WP20.5d: 20-segment contoured cargo trousers on smoothed 14-point paths with modeled knee folds,
  // cargo pockets, hem cuffs & sculpted lofted work boots (rounded toe cap, lug sole) flush at y = 0.0!
  for (const [side, hiJ, knJ, akJ] of [[-1, 12, 13, 14], [1, 15, 16, 17]]) {
    addTube(root, CU, smoothPath([[side * 0.116, 0.89, 0], [side * 0.121, 0.78, 0.008], [side * 0.124, 0.66, 0.014], [side * 0.124, 0.54, 0.010], [side * 0.124, 0.46, 0.004]], 14), (t) => 0.081 - t * 0.017 + 0.0045 * Math.exp(-Math.pow((t - 0.86) / 0.07, 2)), 20, { col: pants, ...jw(hiJ) });
    addRoundedBox(root, CU, [0.030, 0.135, 0.105], [side * 0.192, 0.66, 0.012], { radius: 0.014, segs: 2, col: pocket, ...jw(hiJ) });
    addRoundedBox(root, CU, [0.010, 0.026, 0.092], [side * 0.208, 0.735, 0.012], { radius: 0.004, segs: 1, col: pocket, ...jw(hiJ) });
    addTube(root, CU, smoothPath([[side * 0.124, 0.50, 0.006], [side * 0.124, 0.40, -0.002], [side * 0.124, 0.29, -0.006], [side * 0.124, 0.19, -0.004], [side * 0.124, 0.118, 0]], 14), (t) =>
      0.064 - t * 0.012 + 0.0055 * Math.exp(-Math.pow((t - 0.06) / 0.06, 2)) + 0.0035 * Math.exp(-Math.pow((t - 0.20) / 0.05, 2)) + 0.004 * Math.exp(-Math.pow((t - 0.94) / 0.05, 2)),
    20, { col: pants, jnt: [knJ, hiJ, 0, 0], wgt: [0.84, 0.16, 0, 0], colFn: (t, d) => {
      const crease = 1 - 0.18 * Math.exp(-Math.pow((t - 0.13) / 0.035, 2)) * clamp(d[2], 0, 1);
      return [pants[0] * crease, pants[1] * crease, pants[2] * crease];
    } });
    // Stitched hem cuff fold
    addTorus(root, CU, 0.056, 0.0085, 24, 8, { center: [side * 0.124, 0.124, 0], col: srgb("#192230"), ...jw(akJ) });
    // Sculpted lofted boot: padded ankle collar -> laced vamp -> rounded toe cap (lighter scuffed leather)
    addLathe(root, CU, [[0.050, 0.06], [0.054, 0.10], [0.052, 0.132]], 20, { center: [side * 0.124, 0, -0.004], col: boots, ...jw(akJ) });
    addLoftZ(root, CU, [
      { z: -0.078, cy: 0.056, rx: 0.040, ry: 0.044, power: 2.6 },
      { z: -0.064, cy: 0.058, rx: 0.051, ry: 0.054, power: 3.0 },
      { z: -0.010, cy: 0.062, rx: 0.054, ry: 0.058, power: 3.2 },
      { z: 0.050, cy: 0.052, rx: 0.055, ry: 0.048, power: 3.0 },
      { z: 0.105, cy: 0.043, rx: 0.053, ry: 0.039, power: 2.8 },
      { z: 0.145, cy: 0.039, rx: 0.046, ry: 0.034, power: 2.5 },
      { z: 0.168, cy: 0.036, rx: 0.032, ry: 0.027, power: 2.2 },
      { z: 0.178, cy: 0.034, rx: 0.012, ry: 0.012, power: 2.0 },
    ].map((sc) => ({ ...sc, cx: side * 0.124 })), 24, { col: boots, colFn: (wp) => {
      const toe = clamp((wp[2] - 0.10) / 0.06, 0, 1);
      return lerp3(boots, srgb("#2A2F36"), toe * 0.85);
    }, ...jw(akJ) });
    // Lace row on the vamp
    for (let k = 0; k < 4; k++) {
      addRoundedBox(root, CU, [0.046, 0.005, 0.008], [side * 0.124, 0.104 - k * 0.009, 0.012 + k * 0.022], { radius: 0.002, segs: 1, rx: -0.5, col: srgb("#3A3F46"), ...jw(akJ) });
    }
    // Lugged rubber outsole + heel block flush at y = 0
    addRoundedBox(root, CU, [0.114, 0.024, 0.262], [side * 0.124, 0.012, 0.050], { radius: 0.011, segs: 2, col: sole, ...jw(akJ) });
    for (let k = 0; k < 6; k++) {
      addRoundedBox(root, CU, [0.116, 0.006, 0.014], [side * 0.124, 0.003, -0.060 + k * 0.042], { radius: 0.002, segs: 1, col: srgb("#1C2026"), ...jw(akJ) });
    }
  }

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
  // Socketed corrugated kraft cardboard parcel boxes (`pbrV2_cardboardParcel` w/ tape & barcode labels!)
  const slot = root.child("dolly_plate_socket", [0, 0.17, 0.04]);
  const addCardboardBox = (w, h, d, cx, cy, cz) => {
    const hw = w * 0.5, hh = h * 0.5, hd = d * 0.5;
    const uv = [[0, 1], [1, 1], [1, 0], [0, 0]];
    addQuadFace(slot, CB, [[cx - hw, cy - hh, cz + hd], [cx + hw, cy - hh, cz + hd], [cx + hw, cy + hh, cz + hd], [cx - hw, cy + hh, cz + hd]], [0, 0, 1], uv);
    addQuadFace(slot, CB, [[cx + hw, cy - hh, cz - hd], [cx - hw, cy - hh, cz - hd], [cx - hw, cy + hh, cz - hd], [cx + hw, cy + hh, cz - hd]], [0, 0, -1], uv);
    addQuadFace(slot, CB, [[cx + hw, cy - hh, cz + hd], [cx + hw, cy - hh, cz - hd], [cx + hw, cy + hh, cz - hd], [cx + hw, cy + hh, cz + hd]], [1, 0, 0], uv);
    addQuadFace(slot, CB, [[cx - hw, cy - hh, cz - hd], [cx - hw, cy - hh, cz + hd], [cx - hw, cy + hh, cz + hd], [cx - hw, cy + hh, cz - hd]], [-1, 0, 0], uv);
    addQuadFace(slot, CB, [[cx - hw, cy + hh, cz + hd], [cx + hw, cy + hh, cz + hd], [cx + hw, cy + hh, cz - hd], [cx - hw, cy + hh, cz - hd]], [0, 1, 0], uv);
    addQuadFace(slot, CB, [[cx - hw, cy - hh, cz - hd], [cx + hw, cy - hh, cz - hd], [cx + hw, cy - hh, cz + hd], [cx - hw, cy - hh, cz + hd]], [0, -1, 0], uv);
  };
  addCardboardBox(0.36, 0.26, 0.34, 0, 0.13, 0.04);
  addCardboardBox(0.28, 0.18, 0.26, 0.02, 0.35, 0.02);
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
  // WP20.5c-1: Smoothly rounded arched binnacle cowl & integrated GPS tablet cradle (ZERO floating brow!)
  addLoftZ(shell, CL, [
    { z: 0.495, cy: -0.132, rx: 0.240, ry: 0.088, power: 3.2 },
    { z: 0.565, cy: -0.128, rx: 0.256, ry: 0.098, power: 3.0 },
    { z: 0.690, cy: -0.145, rx: 0.278, ry: 0.094, power: 2.6 },
  ], 28, {
    col: srgb("#282F3A"),
    caps: false,
  });
  // Soft rounded binnacle trim bezel strictly BEHIND m4_cluster (`z=0.486`, bezel `zMin=0.498` -> 12mm clear!)
  addRoundedBox(shell, VP, [0.432, 0.168, 0.032], [0.0, -0.100, 0.514], { radius: 0.024, segs: 3, rx: 0.08, col: srgb("#1D232C") });
  // Physical 3D brushed gunmetal-aluminum twin gauge bezel rings seated flush around dials (`z=0.478`)!
  const brushed = srgb("#8A94A0");
  for (const gx of [-0.104, 0.104]) {
    addTorus(shell, VM, 0.052, 0.0055, 32, 12, { center: [gx, -0.102, 0.478], rx: Math.PI / 2, col: brushed });
  }
  addRoundedBox(shell, VM, [0.13, 0.006, 0.012], [0, -0.030, 0.480], { radius: 0.003, segs: 1, col: brushed });
  // WP20.5d: Twin HVAC vents SUNK FLUSH inside chamfered dark-vinyl dash pods (ZERO sticking-up silver blocks!):
  // soft anthracite pod molded into the dash face, deep black recess, thin dark-gunmetal louver slats &
  // a hairline satin-chrome trim ring (4 slim rounded bars) — all strictly below the dash top line.
  const ventSatin = srgb("#5E6772");
  const ventSlat = srgb("#3C434C");
  for (const vx of [-0.36, 0.78]) {
    const vy = -0.192, vz = 0.507;
    // Chamfered dark-vinyl pod blended into dash face (molded leatherette, not metal)
    addRoundedBox(shell, CL, [0.168, 0.086, 0.030], [vx, vy, vz + 0.010], { radius: 0.022, segs: 3, col: srgb("#2A303A") });
    // Deep black recess cavity inset 6 mm behind pod face
    addRoundedBox(shell, VP, [0.128, 0.056, 0.012], [vx, vy, vz - 0.0045], { radius: 0.012, segs: 2, col: srgb("#0B0D11") });
    // Hairline satin-chrome trim ring (top/bottom/left/right slim bars)
    for (const dy of [-0.0305, 0.0305]) {
      addRoundedBox(shell, VM, [0.132, 0.0045, 0.006], [vx, vy + dy, vz - 0.0055], { radius: 0.002, segs: 1, col: ventSatin });
    }
    for (const dx of [-0.066, 0.066]) {
      addRoundedBox(shell, VM, [0.0045, 0.061, 0.006], [vx + dx, vy, vz - 0.0055], { radius: 0.002, segs: 1, col: ventSatin });
    }
    // Thin recessed dark-gunmetal louver slats (5) + center adjuster knob
    for (let k = -2; k <= 2; k++) {
      addRoundedBox(shell, VM, [0.118, 0.0035, 0.009], [vx, vy + k * 0.0105, vz - 0.007], { radius: 0.0012, segs: 1, rx: 0.32, col: ventSlat });
    }
    addRoundedBox(shell, VP, [0.012, 0.016, 0.010], [vx, vy, vz - 0.0115], { radius: 0.004, segs: 1, col: srgb("#4A525D") });
  }
  // WP20.5d: Sleek dash-integrated matte-anthracite GPS cradle (rounded chamfered corners, thin dark bezel, hood overhang)
  addTube(shell, VP, [[0.45, -0.22, 0.55], [0.45, -0.16, 0.50]], 0.015, 10, { col: gasket });
  addRoundedBox(shell, VP, [0.262, 0.188, 0.024], [0.45, -0.150, 0.488], { radius: 0.030, segs: 3, ry: -0.24, rx: 0.05, col: srgb("#1E232A") });
  addRoundedBox(shell, CL, [0.270, 0.194, 0.016], [0.45, -0.151, 0.500], { radius: 0.034, segs: 3, ry: -0.24, rx: 0.05, col: srgb("#262C35") });
  // Subtle anti-glare hood overhang curving over the top bezel edge
  addRoundedBox(shell, CL, [0.262, 0.014, 0.046], [0.452, -0.058, 0.482], { radius: 0.007, segs: 2, ry: -0.24, rx: 0.30, col: srgb("#242A33") });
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

  // WP20.5c-2: Steering wheel framing D3/50/FUEL/km/h/RPM AND top HEADLIGHT·ODO cleanly!
  const sw = root.child("steering_wheel_pivot", [0.0, -0.220, 0.358], quatFromAxisAngle([1, 0, 0], 0.25));
  {
    const wp = sw.prim(CL);
    const R = 0.200, uSegs = 40, vSegs = 14;
    const rings = [];
    for (let i = 0; i <= uSegs; i++) {
      const a = (i / uSegs) * Math.PI * 2;
      // Smooth cosine thumb swells blended organically around 10 o'clock (2.45) & 2 o'clock (0.69)
      const swL = Math.exp(-Math.pow((Math.atan2(Math.sin(a - 2.45), Math.cos(a - 2.45))) / 0.26, 2));
      const swR = Math.exp(-Math.pow((Math.atan2(Math.sin(a - 0.69), Math.cos(a - 0.69))) / 0.26, 2));
      const swell = Math.max(swL, swR);
      const rTube = 0.0175 + swell * 0.0055;
      const ca = Math.cos(a), sa = Math.sin(a);
      const row = [];
      for (let j = 0; j <= vSegs; j++) {
        const b = (j / vSegs) * Math.PI * 2;
        const cb = Math.cos(b), sb = Math.sin(b);
        const rx = R + cb * rTube - swell * 0.003 * Math.max(0, -cb);
        const pos = [ca * rx, sa * rx, sb * rTube];
        const nrm = norm([ca * cb, sa * cb, sb]);
        const c = lerp3(srgb("#2B313C"), srgb("#3A4250"), swell);
        row.push(wp.addVert(pos, nrm, [i / 8, j / 4], c));
      }
      rings.push(row);
    }
    for (let i = 0; i < uSegs; i++) {
      for (let j = 0; j < vSegs; j++) {
        wp.addQuad(rings[i][j], rings[i + 1][j], rings[i + 1][j + 1], rings[i][j + 1]);
      }
    }
  }
  // 3 contoured spokes + central horn pad + brushed gunmetal emblem ring (visible in lower third!)
  addRoundedBox(sw, VP, [0.165, 0.032, 0.028], [-0.105, -0.020, 0.005], { radius: 0.012, segs: 2, rz: -0.14, col: upperTrim });
  addRoundedBox(sw, VP, [0.165, 0.032, 0.028], [0.105, -0.020, 0.005], { radius: 0.012, segs: 2, rz: 0.14, col: upperTrim });
  addRoundedBox(sw, VP, [0.038, 0.165, 0.028], [0, -0.112, 0.005], { radius: 0.012, segs: 2, col: upperTrim });
  addLathe(sw, VP, [[0.01, -0.026], [0.062, -0.020], [0.066, 0.016], [0.01, 0.022]], 24, { rx: Math.PI / 2, col: lowerDash });
  addTorus(sw, VM, 0.036, 0.005, 28, 10, { center: [0, 0, -0.024], rx: Math.PI / 2, col: brushed });
  // Visible tapered column shroud + turn/wiper stalks right behind wheel hub!
  addLathe(shell, VP, [[0.058, 0.0], [0.068, 0.08], [0.078, 0.19]], 18, { center: [0.0, -0.210, 0.39], rx: Math.PI / 2 + 0.24, col: lowerDash });
  addTube(shell, VP, [[-0.062, -0.195, 0.395], [-0.185, -0.172, 0.388]], 0.010, 8, { col: gasket });
  addTube(shell, VP, [[0.062, -0.195, 0.395], [0.185, -0.172, 0.388]], 0.010, 8, { col: gasket });

  // Dual articulated 3D dark metallic wiper arms + curved rubber blades visibly raised onto the glass!
  for (const [nm, wx] of [["wiper_l_pivot", -0.22], ["wiper_r_pivot", 0.34]]) {
    const wp = root.child(nm, [wx, -0.04, 0.725]);
    addTube(wp, VM, [[0, 0, 0], [0.16, 0.11, -0.01], [0.32, 0.22, -0.02]], 0.0095, 8, { col: srgb("#3A414A") });
    addRoundedBox(wp, VP, [0.46, 0.022, 0.018], [0.28, 0.20, -0.022], { radius: 0.005, segs: 1, rz: 0.42, col: srgb("#12151A") });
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
  const bark = srgb("#534535");
  const barkHi = srgb("#665643");
  const rootCol = srgb("#5E503E");
  // WP20.5c-2: Organic gnarled/twisted fluted multi-segment buttress trunk (NO rigid straight V-fan sticks!)
  addTube(root, FB, [
    [0, -0.1, 0], [0.16, 0.55, -0.08], [-0.08, 1.35, 0.10], [0.10, 2.25, -0.06], [-0.04, 3.15, 0.08], [-0.18, 4.25, 0.14],
  ], (t) => lerp(0.56, 0.22, t) + Math.sin(t * Math.PI * 3.5) * 0.045, 16, { col: bark });
  // Fluted swirling buttress roots gripping soil organically
  for (let r = 0; r < 6; r++) {
    const a = (r / 6) * Math.PI * 2 + (r % 2) * 0.28;
    const sw = (r % 2 ? 1 : -1) * 0.26;
    addTube(root, FB, [
      [Math.cos(a) * 0.22, 1.45 + (r % 3) * 0.24, Math.sin(a) * 0.22],
      [Math.cos(a + sw) * 0.50, 0.78, Math.sin(a + sw) * 0.50],
      [Math.cos(a - sw * 0.4) * 0.88, 0.28, Math.sin(a - sw * 0.4) * 0.88],
      [Math.cos(a) * 1.18, -0.08, Math.sin(a) * 1.18],
    ], (t) => lerp(0.20, 0.075, t), 10, { col: barkHi });
  }
  // Asymmetric gnarled crooked spreading limbs + secondary forks + draped curved aerial roots
  const limbSeeds = [
    { a: 0.2, h: 2.8, reach: 2.5, rise: 1.9, twist: 0.32 },
    { a: 1.15, h: 3.1, reach: 2.1, rise: 2.2, twist: -0.28 },
    { a: 2.05, h: 2.6, reach: 2.65, rise: 1.7, twist: 0.24 },
    { a: 3.15, h: 3.0, reach: 2.3, rise: 2.1, twist: -0.35 },
    { a: 4.18, h: 2.75, reach: 2.55, rise: 1.85, twist: 0.30 },
    { a: 5.25, h: 3.25, reach: 1.95, rise: 2.35, twist: -0.22 },
  ];
  for (let b = 0; b < limbSeeds.length; b++) {
    const L = limbSeeds[b];
    const p0 = [Math.cos(L.a) * 0.14, L.h, Math.sin(L.a) * 0.14];
    const p1 = [Math.cos(L.a + L.twist) * L.reach * 0.38, L.h + L.rise * 0.32, Math.sin(L.a + L.twist) * L.reach * 0.38];
    const p2 = [Math.cos(L.a - L.twist * 0.45) * L.reach * 0.72, L.h + L.rise * 0.78, Math.sin(L.a - L.twist * 0.45) * L.reach * 0.72];
    const p3 = [Math.cos(L.a + L.twist * 0.2) * L.reach, L.h + L.rise, Math.sin(L.a + L.twist * 0.2) * L.reach];
    addTube(root, FB, [p0, p1, p2, p3], (t) => lerp(0.21, 0.065, t), 11, { col: b % 2 === 0 ? bark : barkHi });
    // Secondary twisted sub-fork
    const fa = L.a + (b % 2 === 0 ? 0.55 : -0.55);
    addTube(root, FB, [
      p1,
      [p1[0] + Math.cos(fa) * 0.55, p1[1] + 0.58, p1[2] + Math.sin(fa) * 0.55],
      [p1[0] + Math.cos(fa - 0.18) * 1.05, p1[1] + 1.15, p1[2] + Math.sin(fa - 0.18) * 1.05],
    ], (t) => lerp(0.11, 0.045, t), 8, { col: bark });
    // Gracefully drooping curved aerial roots swaying down organically
    if (b % 2 === 0 || b === 3) {
      addTube(root, FB, [
        [p2[0], p2[1] - 0.05, p2[2]],
        [p2[0] * 0.92 + Math.sin(b) * 0.14, p2[1] * 0.62, p2[2] * 0.92 - Math.cos(b) * 0.12],
        [p2[0] * 0.85 - Math.cos(b) * 0.08, p2[1] * 0.28, p2[2] * 0.85 + Math.sin(b) * 0.10],
        [p2[0] * 0.88, 0.02, p2[2] * 0.88],
      ], (t) => lerp(0.036, 0.022, t), 7, { col: rootCol });
    }
  }
  // WP20.5a: 4 nested volumetric hemispherical dome leaf-clusters (36 overlapping curved cards,
  // smooth outward-transferred hemispherical vertex normals -> warm sunlit top, cool shaded underside!)
  const domes = [
    { c: [0.0, 6.2, 0.0], r: 2.35, n: 12, sz: 1.95 },
    { c: [-1.45, 5.2, 0.65], r: 1.95, n: 9, sz: 1.80 },
    { c: [1.55, 5.1, -0.55], r: 1.95, n: 9, sz: 1.80 },
    { c: [0.15, 5.3, 1.45], r: 1.65, n: 6, sz: 1.70 },
  ];
  const golden = 2.3999632;
  for (const d of domes) {
    for (let i = 0; i < d.n; i++) {
      const t = (i + 0.5) / d.n;
      const elev = 0.08 + Math.acos(clamp(1 - t * 0.92, 0, 1)) * 0.85;
      const az = i * golden + d.c[0];
      const sr = Math.sin(elev) * d.r * 0.72;
      const cx = d.c[0] + Math.cos(az) * sr;
      const cy = d.c[1] + Math.cos(elev) * d.r * 0.56 - 0.15;
      const cz = d.c[2] + Math.sin(az) * sr;
      const pitch = -0.35 - elev * 0.35;
      const roll = ((i % 2) ? 1 : -1) * 0.24;
      addCurvedLeafCard(root, [cx, cy, cz], d.sz, d.sz * 0.92, pitch, az, roll, 0.48);
    }
  }
  for (const [k, pr] of root.prims.entries()) {
    if (k.startsWith(FA)) {
      for (let i = 0; i < pr.vcount; i++) {
        const px = pr.pos[i * 3];
        const py = pr.pos[i * 3 + 1] - 5.2;
        const pz = pr.pos[i * 3 + 2];
        const len = Math.hypot(px, py * 1.15, pz) || 1;
        const n = norm([px / len, clamp(py / len + 0.42, -0.3, 1.0), pz / len]);
        pr.nrm[i * 3] = n[0]; pr.nrm[i * 3 + 1] = n[1]; pr.nrm[i * 3 + 2] = n[2];
        const h01 = clamp((py + 1.6) / 3.6, 0, 1);
        const r01 = clamp(Math.hypot(px, pz) / 3.8, 0, 1);
        const ao = 0.58 + h01 * 0.34 + r01 * 0.16;
        const c = lerp3([0.66, 0.78, 0.74], [1.06, 1.10, 0.92], h01);
        pr.col[i * 4] = c[0] * ao;
        pr.col[i * 4 + 1] = c[1] * ao;
        pr.col[i * 4 + 2] = c[2] * ao;
      }
    }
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
