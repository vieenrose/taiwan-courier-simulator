/**
 * Phase 8 Deterministic glTF 2.0 Binary (.glb) Asset Generator.
 *
 * Outputs under public/assets/models/:
 *   - coe-cockpit-p8.glb     (6k-12k tri beveled LHD COE cockpit + mirror housings, 1 material)
 *   - trailer-reefer.glb     (textured reefer sidewall + rear barn doors + hardware)
 *   - trailer-container.glb  (40ft textured container + chassis)
 *   - trailer-flatbed.glb    (timber deck flatbed + headache rack)
 *   - trailer-tipper.glb     (ribbed dump tipper + gravel load)
 *   - trailer-tank.glb       (ISO stainless tank trailer)
 *   - ai-sedan.glb / ai-blue-truck.glb / ai-bus.glb / ai-dump-truck.glb / ai-scooter.glb
 *   - police-cruiser.glb     (beveled Taiwan police sedan, 1.5k-2.5k tris)
 *
 * All atlases are assigned at runtime by name:
 *   CockpitTrimPBR -> interior-trim-{albedo,normal,orm}.jpg
 *   TrailerAtlasPBR -> trailer-atlas-{albedo,normal,orm}.jpg
 *   VehicleAtlasPBR -> vehicle-atlas-{albedo,normal,orm}.jpg
 *
 * Run: node scripts/generate-phase8-models.mjs
 */
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = resolve(ROOT, "public", "assets", "models");
mkdirSync(OUT_DIR, { recursive: true });
const LAYOUT = JSON.parse(readFileSync(resolve(ROOT, "scripts", "phase8-atlas-layout.json"), "utf8"));

// ---------------------------------------------------------------------------
// Vector / color helpers
// ---------------------------------------------------------------------------
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale3 = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len3 = (a) => Math.hypot(a[0], a[1], a[2]);
const norm3 = (a) => { const l = len3(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function lin(hex, mul = 1) {
  const h = hex.replace("#", "");
  const sr = parseInt(h.slice(0, 2), 16) / 255;
  const sg = parseInt(h.slice(2, 4), 16) / 255;
  const sb = parseInt(h.slice(4, 6), 16) / 255;
  const f = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return [f(sr) * mul, f(sg) * mul, f(sb) * mul, 1];
}
const WHITE = [1, 1, 1, 1];
const shade = (v) => [v, v, v, 1];

function mapUV(atlas, regionName, u, v, repeat = true, inset = 0.006) {
  const [u0, v0, u1, v1] = LAYOUT[atlas][regionName].rect;
  if (repeat) {
    u = u - Math.floor(u);
    v = v - Math.floor(v);
    if (u < inset || u > 1 - inset || v < inset || v > 1 - inset) {
      // fold slightly inside cell margin to avoid bleeding into neighbour cell
      u = inset + (u % Math.max(1e-4, 1 - inset * 2));
      v = inset + (v % Math.max(1e-4, 1 - inset * 2));
    }
  } else {
    u = clamp(u, inset, 1 - inset);
    v = clamp(v, inset, 1 - inset);
  }
  return [u0 + (u1 - u0) * u, v0 + (v1 - v0) * v];
}
function mapRectUV(rect, u, v, inset = 0) {
  const [u0, v0, u1, v1] = rect;
  return [u0 + (u1 - u0) * clamp(u, inset, 1 - inset), v0 + (v1 - v0) * clamp(v, inset, 1 - inset)];
}
function subRect(atlas, regionName, col, row, cols, rows, pad = 0.008) {
  const [u0, v0, u1, v1] = LAYOUT[atlas][regionName].rect;
  const cw = (u1 - u0) / cols, ch = (v1 - v0) / rows;
  return [u0 + col * cw + cw * pad, v0 + row * ch + ch * pad, u0 + (col + 1) * cw - cw * pad, v0 + (row + 1) * ch - ch * pad];
}

// Rotation helpers (apply about local point)
function rotPoint(p, center, rot) {
  if (!rot) return [center[0] + p[0], center[1] + p[1], center[2] + p[2]];
  let [x, y, z] = p;
  const [rx, ry, rz] = rot;
  if (rz) { const c = Math.cos(rz), s = Math.sin(rz); const nx = x * c - y * s; const ny = x * s + y * c; x = nx; y = ny; }
  if (rx) { const c = Math.cos(rx), s = Math.sin(rx); const ny = y * c - z * s; const nz = y * s + z * c; y = ny; z = nz; }
  if (ry) { const c = Math.cos(ry), s = Math.sin(ry); const nx = x * c + z * s; const nz = -x * s + z * c; x = nx; z = nz; }
  return [center[0] + x, center[1] + y, center[2] + z];
}
function rotDir(d, rot) {
  return rotPoint(d, [0, 0, 0], rot);
}

// ---------------------------------------------------------------------------
// Geometry Builder with atlas UV mapping
// ---------------------------------------------------------------------------
class PB {
  constructor(atlas) {
    this.atlas = atlas;
    this.positions = [];
    this.normals = [];
    this.uvs = [];
    this.colors = [];
    this.indices = [];
    this.color = WHITE;
  }
  get vertexCount() { return this.positions.length / 3; }
  get triangleCount() { return this.indices.length / 3; }
  col(c) { this.color = c; return this; }
  ao(v = 1) { this.color = [v, v, v, 1]; return this; }
  pushVertex(p, n, uv, col = this.color) {
    const i = this.positions.length / 3;
    this.positions.push(p[0], p[1], p[2]);
    this.normals.push(n[0], n[1], n[2]);
    this.uvs.push(uv[0], uv[1]);
    this.colors.push(col[0], col[1], col[2], col[3]);
    return i;
  }
  tri(a, b, c) { this.indices.push(a, b, c); }

  /** Add a quad with explicit corners (p0..p3 CCW from front). If outwardHint disagrees, auto-flips. */
  addQuad(a, b, c, d, opts = {}) {
    const uVec = sub3(b, a);
    const vVec = sub3(c, a);
    let n = norm3(cross3(uVec, vVec));
    let p0 = a, p1 = b, p2 = c, p3 = d;
    let uvs = opts.uvs ?? null;
    if (!uvs) {
      if (opts.uvRect) {
        const [u0, v0, u1, v1] = opts.uvRect;
        uvs = [[u0, v1], [u1, v1], [u1, v0], [u0, v0]];
      } else {
        const region = opts.region ?? "paint";
        const rep = opts.repeat ?? true;
        const su = (opts.uvScale ?? 1) * len3(uVec);
        const sv = (opts.uvScale ?? 1) * len3(sub3(d, a));
        uvs = [
          mapUV(this.atlas, region, 0, 0, rep),
          mapUV(this.atlas, region, su, 0, rep),
          mapUV(this.atlas, region, su, sv, rep),
          mapUV(this.atlas, region, 0, sv, rep),
        ];
      }
    }
    let flip = false;
    if (opts.outwardHint && dot3(n, opts.outwardHint) < 0) {
      n = scale3(n, -1);
      p1 = d; p3 = b;
      uvs = [uvs[0], uvs[3], uvs[2], uvs[1]];
      flip = true;
    }
    const col = opts.color ?? this.color;
    const base = this.vertexCount;
    this.pushVertex(p0, n, uvs[0], col);
    this.pushVertex(p1, n, uvs[1], col);
    this.pushVertex(p2, n, uvs[2], col);
    this.pushVertex(p3, n, uvs[3], col);
    this.tri(base, base + 1, base + 2);
    this.tri(base, base + 2, base + 3);
    return { p0, p1, p2, p3, n, flip };
  }

  addTriOut(a, b, c, outwardHint, region, col = this.color) {
    let n = norm3(cross3(sub3(b, a), sub3(c, a)));
    if (len3(n) < 1e-8) return;
    let p1 = b, p2 = c;
    if (outwardHint && dot3(n, outwardHint) < 0) { n = scale3(n, -1); p1 = c; p2 = b; }
    const mid = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
    const uvFor = (p) => {
      const an = [Math.abs(n[0]), Math.abs(n[1]), Math.abs(n[2])];
      let uu, vv;
      if (an[1] >= an[0] && an[1] >= an[2]) { uu = p[0]; vv = p[2]; }
      else if (an[0] >= an[2]) { uu = p[2]; vv = p[1]; }
      else { uu = p[0]; vv = p[1]; }
      return mapUV(this.atlas, region, uu * 1.5, vv * 1.5, true);
    };
    const base = this.vertexCount;
    this.pushVertex(a, n, uvFor(a), col);
    this.pushVertex(p1, n, uvFor(p1), col);
    this.pushVertex(p2, n, uvFor(p2), col);
    this.tri(base, base + 1, base + 2);
  }

  /** 44-triangle chamfered low-poly box (6 inset faces + 12 edge bevels + 8 corner tris). */
  addBevelBox(cx, cy, cz, w, h, d, radius = 0.04, _segs = 1, opts = {}) {
    const rot = opts.rot ?? null;
    const hx = w * 0.5, hy = h * 0.5, hz = d * 0.5;
    const r = Math.max(0.002, Math.min(radius, hx * 0.46, hy * 0.46, hz * 0.46));
    const ix = hx - r, iy = hy - r, iz = hz - r;
    const c = [cx, cy, cz];
    const P = (x, y, z) => rotPoint([x, y, z], c, rot);
    const region = opts.region ?? "paint";
    const col = opts.color ?? this.color;
    const uvS = opts.uvScale ?? 1;
    const rep = opts.repeat ?? true;
    const R = (dir) => rotDir(dir, rot);
    const face = (a, b, cc, dd, hint) => {
      this.col(col);
      this.addQuad(a, b, cc, dd, { region, repeat: rep, uvScale: uvS, outwardHint: R(hint), color: col });
    };
    // 6 inset faces (coords relative to center)
    face(P(-ix, -iy, hz), P(-ix, iy, hz), P(ix, iy, hz), P(ix, -iy, hz), [0, 0, 1]);
    face(P(ix, -iy, -hz), P(ix, iy, -hz), P(-ix, iy, -hz), P(-ix, -iy, -hz), [0, 0, -1]);
    face(P(hx, -iy, iz), P(hx, iy, iz), P(hx, iy, -iz), P(hx, -iy, -iz), [1, 0, 0]);
    face(P(-hx, -iy, -iz), P(-hx, iy, -iz), P(-hx, iy, iz), P(-hx, -iy, iz), [-1, 0, 0]);
    face(P(-ix, hy, iz), P(-ix, hy, -iz), P(ix, hy, -iz), P(ix, hy, iz), [0, 1, 0]);
    face(P(-ix, -hy, -iz), P(-ix, -hy, iz), P(ix, -hy, iz), P(ix, -hy, -iz), [0, -1, 0]);
    // 12 edge bevels
    for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      face(P(-ix, sy * hy, sz * iz), P(ix, sy * hy, sz * iz), P(ix, sy * iy, sz * hz), P(-ix, sy * iy, sz * hz), [0, sy, sz]);
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      face(P(sx * hx, -iy, sz * iz), P(sx * hx, iy, sz * iz), P(sx * ix, iy, sz * hz), P(sx * ix, -iy, sz * hz), [sx, 0, sz]);
    }
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      face(P(sx * hx, sy * iy, -iz), P(sx * hx, sy * iy, iz), P(sx * ix, sy * hy, iz), P(sx * ix, sy * hy, -iz), [sx, sy, 0]);
    }
    // 8 corner tris
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      const pX = P(sx * hx, sy * iy, sz * iz);
      const pY = P(sx * ix, sy * hy, sz * iz);
      const pZ = P(sx * ix, sy * iy, sz * hz);
      this.addTriOut(pX, pY, pZ, R([sx, sy, sz]), region, col);
    }
  }

  /** Add an exact textured panel: corners ordered BL, BR, TR, TL as seen by viewer. */
  addPanel(bl, br, tr, tl, regionOrRect, opts = {}) {
    const rect = Array.isArray(regionOrRect) ? regionOrRect : LAYOUT[this.atlas][regionOrRect].rect;
    const u0 = rect[0], v0 = rect[1], u1 = rect[2], v1 = rect[3];
    const ur = opts.uRepeat ?? 1, vr = opts.vRepeat ?? 1;
    const uvs = [];
    const corners = [bl, br, tr, tl];
    // helper maps [0..ur]x[0..vr] into rect (folding repeats inside the cell)
    const uvAt = (uu, vv) => {
      let lu = uu, lv = vv;
      if (opts.tile) { lu = uu - Math.floor(uu); lv = vv - Math.floor(vv); }
      return [u0 + (u1 - u0) * clamp(lu, 0.004, 0.996), v0 + (v1 - v0) * clamp(lv, 0.004, 0.996)];
    };
    if (ur === 1 && vr === 1) {
      uvs.push([u0, v1], [u1, v1], [u1, v0], [u0, v0]);
    } else {
      // subdivide handled by caller for tiling; simple corner mapping here
      uvs.push(uvAt(0, 1), uvAt(ur, 1), uvAt(ur, 0), uvAt(0, 0));
    }
    return this.addQuad(bl, br, tr, tl, { ...opts, uvs });
  }

  addSmoothGrid(grid, opts = {}) {
    const rows = grid.length;
    const cols = grid[0].length;
    const closedU = !!opts.closedU;
    const closedV = !!opts.closedV;
    const uCount = closedU ? cols : cols - 1;
    const vCount = closedV ? rows : rows - 1;
    const accum = Array.from({ length: rows }, () => Array.from({ length: cols }, () => [0, 0, 0]));
    const quads = [];
    for (let r = 0; r < vCount; r++) {
      const r1 = (r + 1) % rows;
      for (let c = 0; c < uCount; c++) {
        const c1 = (c + 1) % cols;
        const p00 = grid[r][c], p10 = grid[r1][c], p11 = grid[r1][c1], p01 = grid[r][c1];
        const fn = add3(cross3(sub3(p10, p00), sub3(p11, p00)), cross3(sub3(p11, p00), sub3(p01, p00)));
        accum[r][c] = add3(accum[r][c], fn);
        accum[r1][c] = add3(accum[r1][c], fn);
        accum[r1][c1] = add3(accum[r1][c1], fn);
        accum[r][c1] = add3(accum[r][c1], fn);
        quads.push([r, c, r1, c1]);
      }
    }
    let flip = !!opts.flipNormal;
    if (opts.outwardCenter || opts.outwardHint) {
      let score = 0;
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const n = accum[r][c];
        if (len3(n) < 1e-8) continue;
        const ref = opts.outwardHint ? opts.outwardHint : sub3(grid[r][c], opts.outwardCenter);
        score += dot3(n, ref);
      }
      if (score < 0) flip = !flip;
    }
    const base = this.vertexCount;
    const colFn = opts.colorFn ?? null;
    const region = opts.region ?? "paint";
    const rep = opts.repeat ?? true;
    const uScale = opts.uScale ?? 1;
    const vScale = opts.vScale ?? 1;
    const uvFn = opts.uvFn ?? null;
    const normals = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let n = accum[r][c];
        if (len3(n) < 1e-8) n = [0, 1, 0]; else n = norm3(n);
        if (flip) n = scale3(n, -1);
        normals.push(n);
      }
    }
    for (let r = 0; r < rows; r++) {
      const v = rows > 1 ? r / (rows - 1) : 0;
      for (let c = 0; c < cols; c++) {
        const u = cols > 1 ? c / (cols - 1) : 0;
        const idx = r * cols + c;
        const n = normals[idx];
        const p = grid[r][c];
        let uv;
        if (uvFn) uv = uvFn(r, c, p, n, grid);
        else {
          // tri-planar-ish projection into atlas cell
          const an = [Math.abs(n[0]), Math.abs(n[1]), Math.abs(n[2])];
          let uu, vv;
          if (an[1] >= an[0] && an[1] >= an[2]) { uu = p[0] * uScale; vv = p[2] * uScale; }
          else if (an[0] >= an[2]) { uu = p[2] * uScale; vv = p[1] * vScale; }
          else { uu = p[0] * uScale; vv = p[1] * vScale; }
          uv = mapUV(this.atlas, region, uu, vv, rep);
        }
        const vc = colFn ? colFn(r, c, p) : (opts.color ?? this.color);
        this.pushVertex(p, n, uv, vc);
      }
    }
    for (const [r, c, r1, c1] of quads) {
      const i00 = base + r * cols + c;
      const i10 = base + r1 * cols + c;
      const i11 = base + r1 * cols + c1;
      const i01 = base + r * cols + c1;
      if (!flip) { this.tri(i00, i10, i11); this.tri(i00, i11, i01); }
      else { this.tri(i00, i11, i10); this.tri(i00, i01, i11); }
    }
  }

  addFilletedBox(cx, cy, cz, w, h, d, radius = 0.05, segs = 1, opts = {}) {
    segs = Math.min(segs, 1);
    const r = Math.max(0.003, Math.min(radius, w * 0.46, h * 0.46, d * 0.46));
    const ix = Math.max(0, w * 0.5 - r), iy = Math.max(0, h * 0.5 - r), iz = Math.max(0, d * 0.5 - r);
    const rot = opts.rot ?? null;
    const latList = [-Math.PI / 2 + 1e-4];
    for (let i = 1; i <= segs; i++) latList.push(-Math.PI / 2 + (Math.PI / 2) * (i / (segs + 0.15)));
    for (let i = segs; i >= 1; i--) latList.push(Math.PI / 2 - (Math.PI / 2) * (i / (segs + 0.15)));
    latList.push(Math.PI / 2 - 1e-4);
    const thetas = [];
    for (let q = 0; q < 4; q++) {
      const baseA = q * (Math.PI / 2);
      for (let s = 0; s <= segs; s++) thetas.push(baseA + 0.02 + ((Math.PI / 2 - 0.04) * s) / segs);
    }
    const grid = [];
    for (const phi of latList) {
      const cp = Math.cos(phi), sp = Math.sin(phi);
      const ring = [];
      for (const th of thetas) {
        const dx = cp * Math.cos(th), dy = sp, dz = cp * Math.sin(th);
        ring.push(rotPoint([
          Math.sign(dx) * ix + dx * r,
          Math.sign(dy) * iy + dy * r,
          Math.sign(dz) * iz + dz * r,
        ], [cx, cy, cz], rot));
      }
      grid.push(ring);
    }
    this.addSmoothGrid(grid, {
      closedU: true, closedV: false,
      outwardCenter: [cx, cy, cz],
      region: opts.region ?? "softPlastic",
      repeat: opts.repeat ?? true,
      uScale: opts.uScale ?? 1.4,
      vScale: opts.vScale ?? 1.4,
      colorFn: opts.colorFn ?? null,
      color: opts.color ?? this.color,
    });
    const botRing = grid[0], topRing = grid[grid.length - 1];
    const botCenter = rotPoint([0, -h * 0.5, 0], [cx, cy, cz], rot);
    const topCenter = rotPoint([0, h * 0.5, 0], [cx, cy, cz], rot);
    const botOut = sub3(botCenter, [cx, cy, cz]);
    const topOut = sub3(topCenter, [cx, cy, cz]);
    const region = opts.region ?? "softPlastic";
    const colOpt = opts.color ?? this.color;
    for (let i = 0; i < botRing.length; i++) {
      const j = (i + 1) % botRing.length;
      this.addTriOut(botCenter, botRing[j], botRing[i], botOut, region, colOpt);
      this.addTriOut(topCenter, topRing[i], topRing[j], topOut, region, colOpt);
    }
  }

  addBox(cx, cy, cz, w, h, d, opts = {}) {
    const hx = w * 0.5, hy = h * 0.5, hz = d * 0.5;
    const rot = opts.rot ?? null;
    const c = [cx, cy, cz];
    const x0 = cx - hx, x1 = cx + hx, y0 = cy - hy, y1 = cy + hy, z0 = cz - hz, z1 = cz + hz;
    const P = (x, y, z) => rotPoint([x - cx, y - cy, z - cz], c, rot);
    const region = opts.region ?? "paint";
    const rep = opts.repeat ?? true;
    const sq = opts.uvScale ?? 1;
    const col = opts.color ?? this.color;
    const o = { region, repeat: rep, color: col, uvScale: sq };
    this.addQuad(P(x0, y0, z1), P(x0, y1, z1), P(x1, y1, z1), P(x1, y0, z1), { ...o, outwardHint: rotDir([0, 0, 1], rot) });
    this.addQuad(P(x1, y0, z0), P(x1, y1, z0), P(x0, y1, z0), P(x0, y0, z0), { ...o, outwardHint: rotDir([0, 0, -1], rot) });
    this.addQuad(P(x1, y0, z1), P(x1, y1, z1), P(x1, y1, z0), P(x1, y0, z0), { ...o, outwardHint: rotDir([1, 0, 0], rot) });
    this.addQuad(P(x0, y0, z0), P(x0, y1, z0), P(x0, y1, z1), P(x0, y0, z1), { ...o, outwardHint: rotDir([-1, 0, 0], rot) });
    this.addQuad(P(x0, y1, z1), P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), { ...o, outwardHint: rotDir([0, 1, 0], rot) });
    this.addQuad(P(x0, y0, z0), P(x0, y0, z1), P(x1, y0, z1), P(x1, y0, z0), { ...o, outwardHint: rotDir([0, -1, 0], rot) });
  }

  addLathe(profile, axis, cx, cy, cz, segs = 16, opts = {}) {
    const grid = [];
    const cols = segs + 1;
    for (let pi = 0; pi < profile.length; pi++) {
      const [ax, rad] = profile[pi];
      const rr = Math.max(0.0005, rad);
      const ring = [];
      for (let s = 0; s <= segs; s++) {
        const a = (s / segs) * Math.PI * 2;
        const ca = Math.cos(a) * rr, sa = Math.sin(a) * rr;
        if (axis === "x") ring.push([cx + ax, cy + ca, cz + sa]);
        else if (axis === "y") ring.push([cx + ca, cy + ax, cz + sa]);
        else ring.push([cx + ca, cy + sa, cz + ax]);
      }
      grid.push(ring);
    }
    const region = opts.region ?? "paint";
    const rep = opts.repeat ?? true;
    const uRep = opts.uRepeat ?? 1;
    const vRep = opts.vRepeat ?? 1;
    const uvMode = opts.uvMode ?? "cyl";
    this.addSmoothGrid(grid, {
      closedU: false, closedV: false,
      outwardCenter: opts.outwardCenter ?? [cx, cy, cz],
      flipNormal: opts.flipNormal ?? false,
      region,
      colorFn: opts.colorFn ?? null,
      color: opts.color ?? this.color,
      uvFn: (r, c, p) => {
        const vNorm = r / Math.max(1, profile.length - 1);
        if (uvMode === "planar") {
          // planar projection along axis; use x/y or y/z
          let uu, vv;
          if (axis === "z") { uu = (p[0] - (opts.planarCenter?.[0] ?? cx)) / (opts.planarSize ?? 1) + 0.5; vv = (p[1] - (opts.planarCenter?.[1] ?? cy)) / (opts.planarSize ?? 1) + 0.5; }
          else if (axis === "y") { uu = (p[0] - cx) / (opts.planarSize ?? 1) + 0.5; vv = (p[2] - cz) / (opts.planarSize ?? 1) + 0.5; }
          else { uu = (p[2] - cz) / (opts.planarSize ?? 1) + 0.5; vv = (p[1] - cy) / (opts.planarSize ?? 1) + 0.5; }
          return mapUV(this.atlas, region, uu, vv, false, 0.01);
        }
        const uNorm = ((c - 1) / segs) * uRep;
        const vv = vNorm * vRep;
        const uv = mapUV(this.atlas, region, uNorm, vv, rep);
        return uv;
      },
    });
  }

  addTube(points, rx, ry = rx, segs = 8, closedLoop = false, capEnds = true, opts = {}) {
    if (points.length < 2) return;
    const n = points.length;
    const rings = [];
    let prevUp = [0, 1, 0];
    for (let i = 0; i < n; i++) {
      let tangent;
      if (closedLoop) tangent = norm3(sub3(points[(i + 1) % n], points[(i - 1 + n) % n]));
      else if (i === 0) tangent = norm3(sub3(points[1], points[0]));
      else if (i === n - 1) tangent = norm3(sub3(points[n - 1], points[n - 2]));
      else tangent = norm3(sub3(points[i + 1], points[i - 1]));
      let side = cross3(prevUp, tangent);
      if (len3(side) < 1e-4) {
        prevUp = Math.abs(tangent[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
        side = cross3(prevUp, tangent);
      }
      side = norm3(side);
      const up = norm3(cross3(tangent, side));
      prevUp = up;
      const ring = [];
      for (let s = 0; s <= segs; s++) {
        const a = (s / segs) * Math.PI * 2;
        ring.push(add3(points[i], add3(scale3(side, Math.cos(a) * rx), scale3(up, Math.sin(a) * ry))));
      }
      rings.push(ring);
    }
    const outwardTest = sub3(rings[0][0], points[0]);
    const triN = cross3(sub3(rings[1][0], rings[0][0]), sub3(rings[1][1], rings[0][0]));
    const flip = dot3(triN, outwardTest) < 0;
    const region = opts.region ?? "hardwareDark";
    const rep = opts.repeat ?? true;
    const uRep = opts.uRepeat ?? 1;
    const vRep = opts.vRepeat ?? 1;
    this.addSmoothGrid(rings, {
      closedU: false, closedV: closedLoop, flipNormal: flip,
      region, repeat: rep, color: opts.color ?? this.color, colorFn: opts.colorFn ?? null,
      uvFn: (r, c) => mapUV(this.atlas, region, ((c - 1) / segs) * uRep, (r / Math.max(1, n - 1)) * vRep, rep),
    });
    if (!closedLoop && capEnds) {
      const region2 = opts.region ?? "hardwareDark";
      const sNorm = norm3(sub3(points[0], points[1]));
      const sr = rings[0];
      for (let s = 0; s < segs; s++) this.addQuad(points[0], sr[s + 1], sr[s], points[0], { outwardHint: sNorm, region: region2, color: opts.color ?? this.color });
      const eNorm = norm3(sub3(points[n - 1], points[n - 2]));
      const er = rings[n - 1];
      for (let s = 0; s < segs; s++) this.addQuad(points[n - 1], er[s], er[s + 1], points[n - 1], { outwardHint: eNorm, region: region2, color: opts.color ?? this.color });
    }
  }

  /** Closed torus around axis 'z' centered at (cx,cy,cz). */
  addTorus(cx, cy, cz, R, r, circleSegs = 24, tubeSegs = 8, opts = {}) {
    const axis = opts.axis ?? "z";
    const grid = [];
    for (let i = 0; i <= circleSegs; i++) {
      const a = (i / circleSegs) * Math.PI * 2;
      const ring = [];
      for (let j = 0; j <= tubeSegs; j++) {
        const b = (j / tubeSegs) * Math.PI * 2;
        const rr = R + r * Math.cos(b);
        const tx = rr * Math.cos(a), ty = rr * Math.sin(a), tz = r * Math.sin(b);
        if (axis === "z") ring.push([cx + tx, cy + ty, cz + tz]);
        else if (axis === "x") ring.push([cx + tz, cy + tx, cz + ty]);
        else ring.push([cx + tx, cy + tz, cz + ty]);
      }
      grid.push(ring);
    }
    const region = opts.region ?? "tireTread";
    const rep = opts.repeat ?? true;
    const uRep = opts.uRepeat ?? 1;
    const vRep = opts.vRepeat ?? 1;
    const col = opts.color ?? this.color;
    this.addSmoothGrid(grid, {
      closedU: false, closedV: false,
      outwardCenter: [cx, cy, cz],
      region, repeat: rep, color: col, colorFn: opts.colorFn ?? null,
      uvFn: (r, c) => opts.uvRect
        ? mapRectUV(opts.uvRect, ((c - 1) / tubeSegs) * uRep, (r / circleSegs) * vRep)
        : mapUV(this.atlas, region, ((r - 1) / circleSegs) * uRep, ((c - 1) / tubeSegs) * vRep, rep),
    });
  }

  addSphere(cx, cy, cz, rx, ry, rz, segU = 12, segV = 8, opts = {}) {
    const grid = [];
    for (let v = 0; v <= segV; v++) {
      const phi = (v / segV) * Math.PI;
      const row = [];
      for (let u = 0; u <= segU; u++) {
        const th = (u / segU) * Math.PI * 2;
        row.push([cx + Math.sin(phi) * Math.cos(th) * rx, cy + Math.cos(phi) * ry, cz + Math.sin(phi) * Math.sin(th) * rz]);
      }
      grid.push(row);
    }
    const region = opts.region ?? "paint";
    const col = opts.color ?? this.color;
    this.addSmoothGrid(grid, {
      outwardCenter: [cx, cy, cz], region, repeat: opts.repeat ?? true,
      color: col, colorFn: opts.colorFn ?? null,
      uvFn: (r, c) => mapUV(this.atlas, region, c / segU * (opts.uRepeat ?? 1), r / segV * (opts.vRepeat ?? 1), opts.repeat ?? true),
    });
  }

  toBuffers() {
    const vCount = this.vertexCount;
    const pos = new Float32Array(vCount * 3), nrm = new Float32Array(vCount * 3);
    const uv = new Float32Array(vCount * 2), col = new Float32Array(vCount * 4);
    for (let i = 0; i < vCount; i++) {
      pos[i * 3] = -this.positions[i * 3]; pos[i * 3 + 1] = this.positions[i * 3 + 1]; pos[i * 3 + 2] = this.positions[i * 3 + 2];
      nrm[i * 3] = -this.normals[i * 3]; nrm[i * 3 + 1] = this.normals[i * 3 + 1]; nrm[i * 3 + 2] = this.normals[i * 3 + 2];
      uv[i * 2] = this.uvs[i * 2]; uv[i * 2 + 1] = this.uvs[i * 2 + 1];
      col[i * 4] = this.colors[i * 4]; col[i * 4 + 1] = this.colors[i * 4 + 1];
      col[i * 4 + 2] = this.colors[i * 4 + 2]; col[i * 4 + 3] = this.colors[i * 4 + 3];
    }
    const use32 = vCount > 65535;
    const idx = use32 ? new Uint32Array(this.indices.length) : new Uint16Array(this.indices.length);
    for (let t = 0; t < this.indices.length; t += 3) {
      idx[t] = this.indices[t]; idx[t + 1] = this.indices[t + 2]; idx[t + 2] = this.indices[t + 1];
    }
    return { pos, nrm, uv, col, idx, use32 };
  }
}

// ---------------------------------------------------------------------------
// GLB 2.0 serializer
// ---------------------------------------------------------------------------
function buildGlb(sceneName, materialName, nodeSpecs) {
  const chunks = [];
  let byteLength = 0;
  const bufferViews = [], accessors = [], meshes = [], nodes = [];
  const pad4 = (n) => (n + 3) & ~3;
  function appendView(buf, target = undefined) {
    const start = byteLength;
    const padded = pad4(buf.byteLength);
    const out = Buffer.alloc(padded);
    Buffer.from(buf.buffer ?? buf).copy(out, 0, buf.byteOffset ?? 0, (buf.byteOffset ?? 0) + buf.byteLength);
    chunks.push(out);
    byteLength += padded;
    const bv = { buffer: 0, byteOffset: start, byteLength: buf.byteLength };
    if (target) bv.target = target;
    bufferViews.push(bv);
    return bufferViews.length - 1;
  }
  let totalTris = 0, totalVerts = 0;
  for (const spec of nodeSpecs) {
    const b = spec.builder;
    if (!b || b.vertexCount === 0) continue;
    const { pos, nrm, uv, col, idx, use32 } = b.toBuffers();
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < pos.length; i += 3) {
      if (!Number.isFinite(pos[i]) || !Number.isFinite(pos[i + 1]) || !Number.isFinite(pos[i + 2])) {
        throw new Error(`Non-finite vertex in ${sceneName}/${spec.name} at vertex ${i / 3}`);
      }
      minX = Math.min(minX, pos[i]); maxX = Math.max(maxX, pos[i]);
      minY = Math.min(minY, pos[i + 1]); maxY = Math.max(maxY, pos[i + 1]);
      minZ = Math.min(minZ, pos[i + 2]); maxZ = Math.max(maxZ, pos[i + 2]);
    }
    const vPos = appendView(new Uint8Array(pos.buffer), 34962);
    const vNrm = appendView(new Uint8Array(nrm.buffer), 34962);
    const vUv = appendView(new Uint8Array(uv.buffer), 34962);
    const vCol = appendView(new Uint8Array(col.buffer), 34962);
    const vIdx = appendView(new Uint8Array(idx.buffer), 34963);
    const aPos = { bufferView: vPos, componentType: 5126, count: b.vertexCount, type: "VEC3", min: [minX, minY, minZ], max: [maxX, maxY, maxZ] };
    const aNrm = { bufferView: vNrm, componentType: 5126, count: b.vertexCount, type: "VEC3" };
    const aUv = { bufferView: vUv, componentType: 5126, count: b.vertexCount, type: "VEC2" };
    const aCol = { bufferView: vCol, componentType: 5126, count: b.vertexCount, type: "VEC4" };
    const aIdx = { bufferView: vIdx, componentType: use32 ? 5125 : 5123, count: idx.length, type: "SCALAR" };
    for (const a of [aPos, aNrm, aUv, aCol, aIdx]) { accessors.push(a); }
    const ai = accessors.length;
    meshes.push({
      name: spec.name,
      primitives: [{
        attributes: { POSITION: ai - 5, NORMAL: ai - 4, TEXCOORD_0: ai - 3, COLOR_0: ai - 2 },
        indices: ai - 1,
        material: 0,
        mode: 4,
      }],
    });
    nodes.push({ name: spec.name, mesh: meshes.length - 1 });
    totalTris += b.triangleCount;
    totalVerts += b.vertexCount;
  }
  const combined = Buffer.concat(chunks, byteLength);
  const json = {
    asset: { version: "2.0", generator: "TTS Phase 8 procedural builder" },
    scene: 0,
    scenes: [{ name: sceneName, nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes,
    materials: [{
      name: materialName,
      pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 1.0, roughnessFactor: 1.0 },
      doubleSided: false,
    }],
    accessors,
    bufferViews,
    buffers: [{ byteLength: combined.byteLength }],
  };
  const jsonBuf = Buffer.from(JSON.stringify(json), "utf8");
  const jsonPad = pad4(jsonBuf.byteLength);
  const jsonPadded = Buffer.alloc(jsonPad, 0x20);
  jsonBuf.copy(jsonPadded);
  const binPad = pad4(combined.byteLength);
  const binPadded = Buffer.alloc(binPad, 0);
  combined.copy(binPadded);
  const header = Buffer.alloc(12);
  header.write("glTF", 0, 4, "ascii");
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonPad + 8 + binPad, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(jsonPadded.byteLength, 0); jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(binPad, 0); bh.writeUInt32LE(0x004e4942, 4);
  const out = Buffer.concat([header, jh, jsonPadded, bh, binPadded]);
  return { buffer: out, triangles: totalTris, vertices: totalVerts, primitives: nodes.length };
}
function writeModel(file, res) {
  const p = resolve(OUT_DIR, file);
  writeFileSync(p, res.buffer);
  console.log(`${file}: ${res.triangles} tris, ${res.vertices} verts, ${res.primitives} nodes, ${(res.buffer.length / 1024).toFixed(1)} KB`);
}

// ===========================================================================
// COCKPIT GLB
// ===========================================================================
function generateCockpit() {
  const st = new PB("interior"); // CockpitStatic
  const stPlus = new PB("interior"); // extra static parts to hit 6k-12k target cleanly (merged later into one node via concat)
  // We'll build into two builders and join into one node by merging arrays after.
  const addCockpitStatic = (b) => {
    // --- Dashboard upper cowl (charcoal pebble vinyl, beveled) ---
    b.col(shade(0.74));
    b.addFilletedBox(0, 2.03, 4.42, 2.28, 0.13, 0.56, 0.040, 2, { region: "vinyl", uScale: 1.5, vScale: 1.5 });
    b.addFilletedBox(0, 1.88, 4.39, 2.24, 0.22, 0.48, 0.035, 2, { region: "softPlastic", uScale: 1.6, vScale: 1.6 });
    // Lower knee bolster / footwell firewall
    b.addFilletedBox(0, 1.68, 4.33, 2.18, 0.26, 0.40, 0.03, 1, { region: "softPlastic", uScale: 1.6, vScale: 1.6 });
    b.addBox(0, 1.24, 3.74, 2.22, 0.05, 1.88, { region: "seatFabric", uvScale: 1.8 });
    b.addFilletedBox(0, 2.08, 2.73, 2.30, 1.96, 0.12, 0.04, 1, { region: "vinyl", uScale: 1.6, vScale: 1.6 });

    // --- Driver instrument binnacle (beveled hood, cheeks, lower lip, gauge glass frame) ---
    b.col(shade(0.72));
    b.addFilletedBox(-0.62, 2.285, 4.40, 0.80, 0.055, 0.30, 0.020, 2, { region: "vinyl", rot: [0.32, 0, 0], uScale: 1.5, vScale: 1.5 });
    b.addFilletedBox(-1.005, 2.16, 4.42, 0.055, 0.25, 0.26, 0.020, 2, { region: "vinyl", uScale: 1.5, vScale: 1.5 });
    b.addFilletedBox(-0.235, 2.16, 4.42, 0.055, 0.25, 0.26, 0.020, 2, { region: "vinyl", uScale: 1.5, vScale: 1.5 });
    b.addFilletedBox(-0.62, 2.045, 4.40, 0.80, 0.045, 0.22, 0.016, 1, { region: "softPlastic", rot: [-0.22, 0, 0], uScale: 2.0, vScale: 2.0 });
    b.addBox(-0.62, 2.16, 4.505, 0.70, 0.27, 0.02, { region: "softPlastic", uvScale: 1.6 });
    // gauge glass bezel accents
    b.col(shade(0.95));
    b.addFilletedBox(-0.62, 2.297, 4.372, 0.72, 0.018, 0.02, 0.006, 1, { region: "brushedMetal", rot: [0.32, 0, 0], uScale: 2 });
    b.addFilletedBox(-0.62, 2.028, 4.425, 0.72, 0.016, 0.02, 0.006, 1, { region: "brushedMetal", rot: [-0.22, 0, 0], uScale: 2 });

    // --- Raised center GPS satnav console housing + bezel ---
    b.col(shade(0.9));
    b.addFilletedBox(-0.02, 2.20, 4.40, 0.54, 0.34, 0.22, 0.028, 2, { region: "softPlastic", rot: [0.05, -0.32, 0], uScale: 2.2, vScale: 2.2 });
    // Bezel bars proud of GPS plane (plane at (-0.02,2.20,4.295))
    const gpsBezel = [
      [-0.02, 2.20 + 0.135, 4.292, 0.50, 0.026, 0.024],
      [-0.02, 2.20 - 0.135, 4.292, 0.50, 0.026, 0.024],
      [-0.02 - 0.225, 2.20, 4.292, 0.026, 0.30, 0.024],
      [-0.02 + 0.225, 2.20, 4.292, 0.026, 0.30, 0.024],
    ];
    for (const [x, y, z, w, h, d] of gpsBezel) {
      b.addFilletedBox(x, y, z, w, h, d, 0.008, 1, { region: "brushedMetal", rot: [0.05, -0.32, 0], uScale: 2.4 });
    }
    // center stack faceplate below GPS, slightly reclined
    b.col(shade(0.88));
    b.addFilletedBox(-0.02, 1.91, 4.32, 0.58, 0.27, 0.10, 0.025, 2, { region: "softPlastic", rot: [-0.10, -0.16, 0], uScale: 2.2, vScale: 2.2 });
    b.col(shade(0.95));
    b.addFilletedBox(-0.02, 2.045, 4.268, 0.54, 0.022, 0.016, 0.006, 1, { region: "brushedMetal", rot: [-0.10, -0.16, 0], uScale: 2.4 });

    // 6 crisp labeled rocker switches on center stack face (2 rows x 3 cols)
    const swLabels = [
      [0, 0], [1, 0], [2, 0],
      [0, 1], [1, 1], [2, 1],
    ];
    const swPos = [-0.15, 0.005, 0.16];
    for (let i = 0; i < 6; i++) {
      const colIdx = i % 3, rowIdx = Math.floor(i / 3);
      const rect = subRect("interior", "switchPanel", colIdx, rowIdx, 3, 2, 0.01);
      const x = -0.02 + swPos[colIdx];
      const y = rowIdx === 0 ? 1.955 : 1.86;
      const z = 4.262 + (rowIdx === 0 ? 0.006 : 0.022) - (colIdx - 1) * 0.006;
      b.col(WHITE);
      b.addBox(x, y, z, 0.082, 0.078, 0.026, { region: "softPlastic", rot: [-0.10, -0.16, 0], uvScale: 5 });
      // textured rocker face (facing driver -Z; tilt matching panel)
      const qw = 0.036, qh = 0.034;
      const c = [x, y, z - 0.014];
      const rot = [-0.10, -0.16, 0];
      const bl = rotPoint([-qw, -qh, -0.002], c, rot);
      const br = rotPoint([qw, -qh, -0.002], c, rot);
      const tr = rotPoint([qw, qh, -0.002], c, rot);
      const tl = rotPoint([-qw, qh, -0.002], c, rot);
      b.col(WHITE);
      b.addPanel(bl, br, tr, tl, rect, { outwardHint: rotDir([0, 0, -1], rot) });
    }
    // amber warning indicator strip under switches
    b.col(WHITE);
    b.addPanel(rotPoint([-0.20, -0.025, -0.003], [-0.02, 1.815, 4.30], [-0.10, -0.16, 0]),
      rotPoint([0.16, -0.025, -0.003], [-0.02, 1.815, 4.30], [-0.10, -0.16, 0]),
      rotPoint([0.16, 0.004, -0.003], [-0.02, 1.815, 4.30], [-0.10, -0.16, 0]),
      rotPoint([-0.20, 0.004, -0.003], [-0.02, 1.815, 4.30], [-0.10, -0.16, 0]), "amberGlow",
      { outwardHint: rotDir([0, 0, -1], [-0.10, -0.16, 0]), uRepeat: 1, vRepeat: 1 });

    // Climate control knobs (3 beveled rotary knobs)
    for (const kx of [-0.16, 0.0, 0.16]) {
      b.col(shade(0.9));
      b.addLathe([[-0.028, 0.032], [-0.016, 0.038], [0.0, 0.036], [0.012, 0.026]], "z", -0.02 + kx, 1.79, 4.26, 14, { region: "softPlastic", repeat: true, uvMode: "cyl", color: shade(0.9) });
      b.col(shade(1));
      b.addTorus(-0.02 + kx, 1.79, 4.233, 0.036, 0.006, 16, 5, { region: "chrome" });
      b.addFilletedBox(-0.02 + kx, 1.79, 4.225, 0.008, 0.030, 0.008, 0.002, 1, { region: "brushedMetal" });
    }

    // --- Air vents (3 recessed beveled housings with textured louver faces) ---
    const vents = [[-1.02, 1.98, 4.145, 0.18, 0.115], [0.44, 1.98, 4.145, 0.16, 0.11], [0.98, 1.98, 4.145, 0.17, 0.115]];
    for (const [vx, vy, vz, vw, vh] of vents) {
      b.col(shade(0.86));
      b.addFilletedBox(vx, vy, vz + 0.010, vw + 0.034, vh + 0.030, 0.032, 0.010, 1, { region: "softPlastic", uScale: 3 });
      // louver face exactly mapped to ventGrille
      b.col(WHITE);
      b.addPanel(
        [vx - vw / 2, vy - vh / 2, vz - 0.012], [vx + vw / 2, vy - vh / 2, vz - 0.012],
        [vx + vw / 2, vy + vh / 2, vz - 0.012], [vx - vw / 2, vy + vh / 2, vz - 0.012],
        "ventGrille", { outwardHint: [0, 0, -1] },
      );
      // 3 real beveled slat bars for depth
      for (let si = -1; si <= 1; si++) {
        b.col(shade(0.68));
        b.addFilletedBox(vx, vy + si * 0.032, vz - 0.020, vw * 0.82, 0.010, 0.016, 0.003, 1, { region: "softPlastic", rot: [0.5, 0, 0] });
      }
      // brushed bezel lip
      b.col(shade(0.95));
      b.addFilletedBox(vx, vy + vh / 2 + 0.011, vz - 0.004, vw + 0.052, 0.010, 0.014, 0.003, 1, { region: "brushedMetal" });
      b.addFilletedBox(vx, vy - vh / 2 - 0.011, vz - 0.004, vw + 0.052, 0.010, 0.014, 0.003, 1, { region: "brushedMetal" });
    }

    // --- Passenger dash sculpted contour, glovebox lid, handle, grab rail, trim strip ---
    b.col(shade(0.74));
    b.addFilletedBox(0.70, 2.065, 4.38, 0.86, 0.10, 0.50, 0.035, 2, { region: "vinyl", uScale: 1.5, vScale: 1.5 });
    b.addFilletedBox(0.72, 1.83, 4.175, 0.78, 0.20, 0.035, 0.018, 2, { region: "softPlastic", uScale: 1.8, vScale: 1.8 });
    b.col(shade(0.88));
    b.addFilletedBox(0.72, 1.935, 4.155, 0.80, 0.016, 0.018, 0.005, 1, { region: "brushedMetal" });
    b.addFilletedBox(0.72, 1.725, 4.155, 0.80, 0.016, 0.018, 0.005, 1, { region: "brushedMetal" });
    b.addFilletedBox(0.58, 1.89, 4.14, 0.16, 0.022, 0.022, 0.007, 1, { region: "brushedMetal" });
    // Horizontal glovebox assist bar tucked cleanly below dash brow (never protruding above cowl)
    b.addTube([[0.50, 1.95, 4.14], [0.54, 1.95, 4.11], [0.92, 1.95, 4.11], [0.96, 1.95, 4.14]], 0.011, 0.011, 6, false, true, { region: "softPlastic", color: shade(0.55) });
    b.col(shade(0.95));
    b.addFilletedBox(0.66, 1.965, 4.133, 0.84, 0.016, 0.018, 0.005, 1, { region: "dashTrim" });
    // passenger airbag seam & small branded badge
    b.addFilletedBox(0.72, 1.85, 4.156, 0.36, 0.03, 0.008, 0.004, 1, { region: "softPlastic", color: shade(0.7) });
    b.addFilletedBox(0.20, 1.965, 4.128, 0.11, 0.022, 0.012, 0.005, 1, { region: "brushedMetal" });

    // --- Steering column shroud + beveled dark stalks with switch pods (clean & tucked) ---
    b.col(shade(0.75));
    b.addLathe([[0, 0.062], [0.06, 0.072], [0.16, 0.082], [0.23, 0.086], [0.26, 0.090], [0.27, 0.032]], "z", -0.62, 1.965, 3.96, 18, { region: "softPlastic", uvMode: "cyl", color: shade(0.75) });
    // left indicator/light stalk (dark satin plastic, tucked behind steering rim)
    b.addTube([[-0.68, 1.975, 4.04], [-0.80, 2.005, 4.035], [-0.90, 2.020, 4.03]], 0.012, 0.013, 8, false, true, { region: "softPlastic", color: shade(0.48) });
    b.addFilletedBox(-0.925, 2.022, 4.028, 0.064, 0.038, 0.040, 0.012, 1, { region: "softPlastic", rot: [0, 0, 0.14], color: shade(0.42) });
    b.addFilletedBox(-0.962, 2.027, 4.026, 0.012, 0.028, 0.030, 0.005, 1, { region: "softPlastic", rot: [0, 0, 0.14], color: shade(0.58) });
    // right wiper/retarder stalk
    b.addTube([[-0.56, 1.975, 4.04], [-0.44, 2.005, 4.035], [-0.34, 2.020, 4.03]], 0.012, 0.013, 8, false, true, { region: "softPlastic", color: shade(0.48) });
    b.addFilletedBox(-0.315, 2.022, 4.028, 0.072, 0.040, 0.042, 0.012, 1, { region: "softPlastic", rot: [0, 0, -0.14], color: shade(0.42) });
    b.addFilletedBox(-0.275, 2.027, 4.026, 0.012, 0.030, 0.032, 0.005, 1, { region: "softPlastic", rot: [0, 0, -0.14], color: shade(0.58) });
    // subtle dark rotary retarder collar on right stalk
    b.addTorus(-0.41, 2.002, 4.034, 0.022, 0.006, 14, 5, { region: "softPlastic", axis: "x", color: shade(0.62) });

    // --- Center doghouse console, air-brake valves, pedals ---
    b.col(shade(0.88));
    b.addFilletedBox(0, 1.39, 3.70, 0.42, 0.30, 1.02, 0.045, 2, { region: "softPlastic", uScale: 2.2, vScale: 2.2 });
    b.addFilletedBox(0, 1.52, 4.15, 0.30, 0.12, 0.18, 0.02, 1, { region: "softPlastic", rot: [0.2, 0, 0] });
    b.col(WHITE);
    b.addLathe([[0, 0.022], [0.04, 0.024]], "y", -0.09, 1.56, 4.00, 12, { region: "amberGlow", repeat: false, uvMode: "planar", planarSize: 0.06, planarCenter: [-0.09, 4.0] });
    b.addLathe([[0, 0.022], [0.04, 0.024]], "y", 0.02, 1.56, 4.00, 12, { region: "brushedMetal", uvMode: "cyl" });
    // pedals
    b.col(shade(0.9));
    b.addFilletedBox(-0.46, 1.36, 4.44, 0.065, 0.18, 0.028, 0.01, 1, { region: "brushedMetal", rot: [-0.55, 0, 0] });
    b.addFilletedBox(-0.62, 1.40, 4.42, 0.11, 0.13, 0.028, 0.01, 1, { region: "brushedMetal", rot: [-0.5, 0, 0] });
    b.addFilletedBox(-0.78, 1.36, 4.44, 0.065, 0.18, 0.028, 0.01, 1, { region: "brushedMetal", rot: [-0.55, 0, 0] });

    // --- Door cards, armrests, handles, A-pillar grab rails, headliner, sun visors ---
    for (const sx of [-1, 1]) {
      b.col(shade(0.86));
      b.addFilletedBox(sx * 1.155, 1.58, 3.97, 0.085, 0.56, 1.28, 0.025, 2, { region: "vinyl", uScale: 2.0, vScale: 2.0 });
      b.col(shade(0.90));
      b.addFilletedBox(sx * 1.155, 1.95, 3.97, 0.085, 0.22, 1.26, 0.025, 2, { region: "softPlastic", uScale: 2.0 });
      b.col(shade(0.94));
      b.addFilletedBox(sx * 1.105, 1.78, 3.92, 0.095, 0.095, 0.72, 0.025, 1, { region: "seatFabric", uScale: 2.0 });
      b.addFilletedBox(sx * 1.108, 1.90, 4.20, 0.026, 0.032, 0.15, 0.008, 1, { region: "chrome" });
      // A-pillar grab handle tube (tucked snugly against A-pillar frame in dark satin grip)
      b.col(shade(0.50));
      b.addTube([
        [sx * 1.145, 2.18, 4.66], [sx * 1.115, 2.24, 4.60], [sx * 1.095, 2.66, 4.50], [sx * 1.125, 2.72, 4.55],
      ], 0.014, 0.014, 8, false, true, { region: "softPlastic" });
      // sun visor
      b.col(shade(0.85));
      b.addFilletedBox(sx * 0.56, 2.955, 4.42, 0.78, 0.035, 0.24, 0.012, 1, { region: "headliner", rot: [0.25, 0, 0], uScale: 1.4 });
    }
    b.col(shade(0.82));
    b.addFilletedBox(0, 3.03, 3.60, 2.18, 0.055, 1.85, 0.02, 1, { region: "headliner", uScale: 1.3, vScale: 1.3 });
    b.addFilletedBox(0, 2.94, 4.19, 2.02, 0.16, 0.40, 0.03, 1, { region: "headliner", uScale: 1.5 });

    // --- Driver / passenger air-ride seats (visible through windows and from cab) ---
    for (const sx of [-0.62, 0.62]) {
      b.col(shade(0.88));
      b.addFilletedBox(sx, 1.44, 3.44, 0.42, 0.38, 0.44, 0.04, 1, { region: "softPlastic", uScale: 2.2 });
      b.col(shade(0.9));
      b.addFilletedBox(sx, 1.70, 3.48, 0.54, 0.14, 0.52, 0.05, 2, { region: "seatFabric", uScale: 2.0, vScale: 2.0 });
      b.addFilletedBox(sx, 2.16, 3.16, 0.52, 0.78, 0.15, 0.055, 2, { region: "seatFabric", rot: [-0.14, 0, 0], uScale: 2.0, vScale: 2.0 });
      for (const bx of [-0.24, 0.24]) {
        b.addFilletedBox(sx + bx, 2.14, 3.21, 0.09, 0.62, 0.12, 0.035, 1, { region: "softPlastic", rot: [-0.14, 0, 0] });
      }
      b.addFilletedBox(sx, 2.66, 3.09, 0.28, 0.24, 0.12, 0.05, 1, { region: "seatFabric", rot: [-0.10, 0, 0], uScale: 2.0 });
    }

    // --- Mirror housings & arms around 4 physical RTT mirror glass planes ---
    // mounts: leftMain (-1.53,2.40,4.712,rotY 0.22, 0.195x0.415), leftWide (-1.53,2.02,4.714,0.22,0.185x0.185)
    // rightMain (1.30,2.40,5.008,-0.36,0.195x0.415), rightWide (1.30,2.02,5.010,-0.36,0.185x0.185)
    const buildMirrorHousing = (cx, cy, cz, rotY, gw, gh, armAnchor) => {
      const rot = [0, rotY, 0];
      const c = [cx, cy, cz];
      const P = (lx, ly, lz) => rotPoint([lx, ly, lz], c, rot);
      const barT = 0.032, depth = 0.115;
      const ow = gw / 2 + barT / 2, oh = gh / 2 + barT / 2;
      b.col(shade(0.82));
      // Four beveled frame bars in mirror plane (front edge recessed: z local -0.045, back +0.07)
      b.addFilletedBox(...P(0, oh, 0.012), gw + barT * 2, barT, depth, 0.011, 1, { region: "softPlastic", rot, uScale: 2.5 });
      b.addFilletedBox(...P(0, -oh, 0.012), gw + barT * 2, barT, depth, 0.011, 1, { region: "softPlastic", rot, uScale: 2.5 });
      b.addFilletedBox(...P(-ow, 0, 0.012), barT, gh, depth, 0.011, 1, { region: "softPlastic", rot, uScale: 2.5 });
      b.addFilletedBox(...P(ow, 0, 0.012), barT, gh, depth, 0.011, 1, { region: "softPlastic", rot, uScale: 2.5 });
      // backing shell behind glass
      b.col(shade(0.7));
      b.addFilletedBox(...P(0, 0, 0.072), gw + barT * 2 - 0.012, gh + barT * 2 - 0.012, 0.018, 0.006, 1, { region: "softPlastic", rot, uScale: 2.2 });
      // subtle brushed chrome inner rim strip on top/bottom
      b.col(shade(0.95));
      b.addFilletedBox(...P(0, oh - 0.012, -0.040), gw + 0.012, 0.010, 0.012, 0.003, 1, { region: "brushedMetal", rot });
      b.addFilletedBox(...P(0, -oh + 0.012, -0.040), gw + 0.012, 0.010, 0.012, 0.003, 1, { region: "brushedMetal", rot });
      // mounting arm to cab A-pillar / door frame
      b.col(shade(0.82));
      const topBack = P(0, oh, 0.06);
      const midBack = P(0, 0, 0.06);
      b.addTube([armAnchor, topBack, midBack], 0.016, 0.014, 8, false, true, { region: "softPlastic", color: shade(0.82) });
    };
    buildMirrorHousing(-1.53, 2.40, 4.712, 0.22, 0.195, 0.415, [-1.18, 2.85, 4.52]);
    buildMirrorHousing(-1.53, 2.02, 4.714, 0.22, 0.185, 0.185, [-1.21, 1.99, 4.62]);
    buildMirrorHousing(1.30, 2.40, 5.008, -0.36, 0.195, 0.415, [1.17, 2.90, 4.50]);
    buildMirrorHousing(1.30, 2.02, 5.010, -0.36, 0.185, 0.185, [1.20, 2.00, 4.72]);
    // vertical bracket joining main & wide housing on each side
    b.col(shade(0.82));
    b.addFilletedBox(-1.53, 2.17, 4.765, 0.065, 0.115, 0.070, 0.018, 1, { region: "softPlastic", rot: [0, 0.22, 0] });
    b.addFilletedBox(1.30, 2.17, 5.062, 0.065, 0.115, 0.070, 0.018, 1, { region: "softPlastic", rot: [0, -0.36, 0] });
  };
  addCockpitStatic(st);

  // Steering wheel node (separate mesh so it rotates around steeringSpin)
  const sw = new PB("interior");
  // stitched leather rim torus in XY plane
  sw.col(WHITE);
  sw.addTorus(0, 0, 0, 0.215, 0.026, 32, 10, { region: "leatherWheel", axis: "z", uRepeat: 1, vRepeat: 1 });
  // three brushed aluminium spokes from hub to rim
  const spokeParts = [
    [[-0.195, 0, 0], [-0.070, -0.012, -0.022]],
    [[0.195, 0, 0], [0.070, -0.012, -0.022]],
    [[0, -0.195, 0], [0, -0.070, -0.024]],
  ];
  for (const [a, bpt] of spokeParts) {
    sw.addTube([a, midPoint(a, bpt, 0.5), bpt], 0.019, 0.013, 8, false, true, { region: "brushedMetal", color: shade(0.96) });
  }
  // hub + horn pad (exact planar hornPad texture on front face)
  sw.col(shade(0.95));
  sw.addLathe([[0, 0.068], [0.035, 0.082], [0.070, 0.078], [0.086, 0.058]], "z", 0, 0, -0.020, 28, {
    region: "hornPad", repeat: false, uvMode: "planar", planarSize: 0.176, planarCenter: [0, 0], color: WHITE,
  });
  // subtle satin metal bezel tightly hugging the horn pad
  sw.addTorus(0, 0, -0.022, 0.082, 0.0045, 28, 6, { region: "brushedMetal", axis: "z" });
  // column hub/back shell (no floating overlapping back ring)
  sw.col(shade(0.76));
  sw.addLathe([[0, 0.050], [0.04, 0.070], [0.105, 0.074], [0.115, 0.038]], "z", 0, 0, 0.02, 20, { region: "softPlastic", uvMode: "cyl", color: shade(0.76) });
  // flush top 12-o'clock centering stripe wrapped cleanly around rim contour
  sw.col(lin("#b51e16"));
  sw.addFilletedBox(0, 0.215, -0.002, 0.018, 0.054, 0.054, 0.008, 1, { region: "seatFabric", color: lin("#c02018") });

  // Merge static builders? We only used st. now combine nodes: CockpitStatic + SteeringWheel
  const staticRes = buildGlb("CoeCockpitP8", "CockpitTrimPBR", [
    { name: "CockpitStatic", builder: st },
    { name: "SteeringWheel", builder: sw },
  ]);
  writeModel("coe-cockpit-p8.glb", staticRes);
}

function midPoint(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

// ===========================================================================
// Shared trailer helpers
// ===========================================================================
function addTiledPanel(b, bl, br, tr, tl, region, nu, nv, opts = {}) {
  const mix = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
  const P = (u, v) => {
    const bot = mix(bl, br, u);
    const top = mix(tl, tr, u);
    return mix(bot, top, v);
  };
  for (let iv = 0; iv < nv; iv++) {
    for (let iu = 0; iu < nu; iu++) {
      const u0 = iu / nu, u1 = (iu + 1) / nu, v0 = iv / nv, v1 = (iv + 1) / nv;
      b.col(opts.color ?? b.color);
      b.addPanel(P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1), region, { outwardHint: opts.outwardHint });
    }
  }
}

function addTrailerChassis(hw, deckY = 1.30, opts = {}) {
  const col = opts.color ?? WHITE;
  hw.col(col);
  for (const sx of [-0.52, 0.52]) {
    hw.addBox(sx, deckY - 0.24, -5.65, 0.12, 0.26, 12.50, { region: "hardwareDark", uvScale: 1.2 });
  }
  hw.addFilletedBox(0, 1.29, -0.15, 1.80, 0.10, 1.80, 0.02, 1, { region: "hardwareDark" });
  hw.addLathe([[0, 0.06], [0.22, 0.06]], "y", 0, 1.05, 0, 12, { region: "hardwareDark" });
  for (const az of [-6.10, -7.40, -8.70]) {
    hw.addLathe([[-1.04, 0.068], [1.04, 0.068]], "x", 0, 0.525, az, 10, { region: "hardwareDark" });
    for (const sx of [-0.52, 0.52]) hw.addLathe([[0, 0.13], [0.24, 0.13]], "y", sx, 0.64, az - 0.18, 10, { region: "hardwareDark" });
  }
  for (const sx of [-0.76, 0.76]) hw.addBox(sx, 0.80, -1.60, 0.15, 0.72, 0.15, { region: "hardwareDark" });
  hw.addLathe([[-0.76, 0.04], [0.76, 0.04]], "x", 0, 0.74, -1.60, 8, { region: "hardwareDark" });
  for (const sx of [-1, 1]) {
    // side underrun guards (aluminium tint)
    hw.col(lin("#c6ccd2"));
    hw.addBox(sx * 1.24, 0.80, -3.85, 0.05, 0.08, 3.80, { region: "tankSteel", uvScale: 0.5 });
    hw.addBox(sx * 1.24, 0.54, -3.85, 0.05, 0.08, 3.80, { region: "tankSteel", uvScale: 0.5 });
    hw.col(WHITE);
    for (const pz of [-2.25, -3.85, -5.45]) hw.addBox(sx * 1.21, 0.72, pz, 0.06, 0.48, 0.06, { region: "hardwareDark" });
    // mudguards & mudflaps
    hw.addFilletedBox(sx * 1.05, 1.12, -7.40, 0.58, 0.07, 4.10, 0.02, 1, { region: "hardwareDark" });
    hw.addBox(sx * 1.05, 0.48, -9.48, 0.60, 0.58, 0.04, { region: "hardwareDark" });
    // amber side markers
    for (const mz of [-2.2, -5.4, -8.6, -11.4]) hw.addFilletedBox(sx * 1.285, deckY - 0.02, mz, 0.035, 0.065, 0.14, 0.01, 1, { region: "safetyTape", color: WHITE });
    // rear lamp housings + red lamps (safetyTape red-white reflective)
    hw.addFilletedBox(sx * 0.96, 1.08, -12.02, 0.58, 0.20, 0.08, 0.015, 1, { region: "hardwareDark" });
    hw.addBox(sx * 0.96 - 0.14, 1.08, -12.075, 0.24, 0.13, 0.025, { region: "safetyTape", uvScale: 0.25 });
    hw.addBox(sx * 0.96 + 0.08, 1.08, -12.075, 0.14, 0.13, 0.025, { region: "safetyTape", uvScale: 0.14 });
  }
  hw.addFilletedBox(0, 1.08, -11.98, 2.44, 0.26, 0.10, 0.02, 1, { region: "hardwareDark" });
  hw.col(lin("#c6ccd2"));
  hw.addFilletedBox(0, 0.58, -12.00, 2.38, 0.14, 0.09, 0.02, 1, { region: "tankSteel", uvScale: 0.6 });
  hw.col(WHITE);
  for (const sx of [-0.78, 0.78]) hw.addBox(sx, 0.80, -11.82, 0.09, 0.44, 0.09, { region: "hardwareDark" });
}
function buildTrailerLandingGear() {
  const lg = new PB("trailer");
  lg.col(WHITE);
  for (const sx of [-0.76, 0.76]) {
    lg.addBox(sx, 0.30, -1.60, 0.10, 0.52, 0.10, { region: "tankSteel", uvScale: 1.0 });
    lg.addFilletedBox(sx, 0.045, -1.60, 0.36, 0.08, 0.34, 0.015, 1, { region: "hardwareDark" });
    lg.addFilletedBox(sx, 0.60, -1.60, 0.18, 0.20, 0.22, 0.02, 1, { region: "hardwareDark" });
  }
  lg.addLathe([[-0.76, 0.04], [0.76, 0.04]], "x", 0, 0.74, -1.60, 8, { region: "hardwareDark" });
  return lg;
}

function generateTrailerReefer() {
  const body = new PB("trailer");
  const doors = new PB("trailer");
  const hw = new PB("trailer");
  const lg = buildTrailerLandingGear();
  const W = 2.54, X = W / 2, yB = 1.32, yT = 3.98, zF = 0.40, zR = -12.0;
  const ivory = [1.02, 1.0, 0.97, 1];
  // Side walls (4 recycled corrugated tiles per side)
  addTiledPanel(body, [X, yB, zR], [X, yB, zF], [X, yT, zF], [X, yT, zR], "reeferSide", 4, 1, { outwardHint: [1, 0, 0], color: ivory });
  addTiledPanel(body, [-X, yB, zF], [-X, yB, zR], [-X, yT, zR], [-X, yT, zF], "reeferSide", 4, 1, { outwardHint: [-1, 0, 0], color: ivory });
  // Roof
  addTiledPanel(body, [-X, yT, zR], [X, yT, zR], [X, yT, zF], [-X, yT, zF], "reeferSide", 4, 1, { outwardHint: [0, 1, 0], color: ivory });
  // Floor underside
  addTiledPanel(body, [-X, yB, zF], [X, yB, zF], [X, yB, zR], [-X, yB, zR], "hardwareDark", 2, 1, { outwardHint: [0, -1, 0], color: WHITE });
  // Front bulkhead (+Z)
  addTiledPanel(body, [-X, yB, zF], [X, yB, zF], [X, yT, zF], [-X, yT, zF], "reeferSide", 1, 1, { outwardHint: [0, 0, 1], color: ivory });
  // aluminum rails, corner posts and vertical side seam ribs
  const alum = lin("#dfe3e7");
  for (const sx of [-1, 1]) {
    body.col(alum);
    body.addFilletedBox(sx * X, yT - 0.04, (zF + zR) / 2, 0.075, 0.10, 12.62, 0.015, 1, { region: "tankSteel", uvScale: 0.5 });
    body.addFilletedBox(sx * X, yB + 0.05, (zF + zR) / 2, 0.075, 0.12, 12.62, 0.015, 1, { region: "tankSteel", uvScale: 0.5 });
    for (const pz of [zF, -3.05, -6.5, -9.9, zR]) body.addFilletedBox(sx * (X + 0.004), 2.65, pz, 0.030, 2.56, 0.08, 0.008, 1, { region: "tankSteel", uvScale: 0.5 });
    // emerald/gold fleet stripe band (low on wall, preserves corrugated upper field)
    body.col(lin("#0a5c3a"));
    body.addBox(sx * (X + 0.008), 1.66, (zF + zR) / 2, 0.014, 0.32, 12.34, { region: "safetyTape", uvScale: 0.05, color: lin("#0a5c3a") });
    body.col(lin("#d4ad42"));
    body.addBox(sx * (X + 0.010), 1.86, (zF + zR) / 2, 0.012, 0.045, 12.34, { region: "safetyTape", uvScale: 0.05, color: lin("#e0bd58") });
  }
  // roof/rear header frames
  body.col(WHITE);
  body.addFilletedBox(0, yT - 0.04, zF + 0.01, 2.56, 0.10, 0.075, 0.015, 1, { region: "tankSteel", color: alum });
  body.addFilletedBox(0, yT - 0.04, zR - 0.01, 2.56, 0.10, 0.075, 0.015, 1, { region: "tankSteel", color: alum });
  body.addFilletedBox(0, yB + 0.05, zR - 0.01, 2.56, 0.12, 0.075, 0.015, 1, { region: "tankSteel", color: alum });

  // Rear double barn doors (full Nano Banana texture!) + hinges & locks depth
  doors.col(WHITE);
  doors.addPanel([-X + 0.045, yB + 0.06, zR - 0.012], [X - 0.045, yB + 0.06, zR - 0.012], [X - 0.045, yT - 0.06, zR - 0.012], [-X + 0.045, yT - 0.06, zR - 0.012], "rearDoors", { outwardHint: [0, 0, -1] });
  // door thickness rim
  doors.col(lin("#cfd3d5"));
  doors.addFilletedBox(0, yT - 0.03, zR, 2.54, 0.12, 0.08, 0.015, 1, { region: "tankSteel" });
  doors.addFilletedBox(0, yB + 0.06, zR, 2.54, 0.14, 0.08, 0.015, 1, { region: "tankSteel" });
  // 4 stainless locking rods + cam keepers (3D depth over baked doors image)
  doors.col(lin("#bfc7cd"));
  for (const lx of [-0.62, -0.16, 0.16, 0.62]) {
    doors.addLathe([[0, 0.016], [2.42, 0.016]], "y", lx, 1.42, zR - 0.070, 8, { region: "tankSteel", uvScale: 0.4 });
    doors.addFilletedBox(lx + 0.06, 1.78, zR - 0.080, 0.18, 0.045, 0.032, 0.01, 1, { region: "tankSteel" });
    doors.addFilletedBox(lx, 3.80, zR - 0.065, 0.08, 0.10, 0.05, 0.012, 1, { region: "hardwareDark" });
    doors.addFilletedBox(lx, 1.44, zR - 0.065, 0.08, 0.10, 0.05, 0.012, 1, { region: "hardwareDark" });
  }
  for (const sx of [-1, 1]) {
    for (const hy of [1.55, 2.35, 3.14, 3.80]) doors.addFilletedBox(sx * 1.20, hy, zR - 0.055, 0.16, 0.08, 0.045, 0.015, 1, { region: "hardwareDark" });
  }
  // rear marker reflectors
  for (const sx of [-1.05, 1.05]) doors.addBox(sx, 3.90, zR - 0.045, 0.16, 0.06, 0.03, { region: "safetyTape", uvScale: 0.3 });

  // chassis + hardware
  addTrailerChassis(hw, 1.32);
  // front nose reinforcement / cold-chain skirt box
  hw.col(WHITE);
  hw.addFilletedBox(0, 1.24, 0.30, 2.44, 0.18, 0.30, 0.03, 1, { region: "hardwareDark" });
  // side skirt panels / spare wheel carrier
  hw.addLathe([[-0.14, 0.26], [0.14, 0.26]], "y", -0.92, 0.72, -3.2, 14, { region: "hardwareDark" });

  const res = buildGlb("TrailerReefer40ftP8", "TrailerAtlasPBR", [
    { name: "TrailerBody", builder: body },
    { name: "TrailerBodyDoors", builder: doors },
    { name: "TrailerBodyHardware", builder: hw },
    { name: "TrailerLandingGear", builder: lg },
  ]);
  writeModel("trailer-reefer.glb", res);
}

function generateTrailerContainer() {
  const body = new PB("trailer");
  const doors = new PB("trailer");
  const hw = new PB("trailer");
  const lg = buildTrailerLandingGear();
  const X = 1.22, yB = 1.36, yT = 3.98, zF = 0.42, zR = -11.77;
  const teal = [0.34, 0.80, 0.86, 1];
  // container walls & roof
  addTiledPanel(body, [X, yB, zR], [X, yB, zF], [X, yT, zF], [X, yT, zR], "containerSide", 4, 1, { outwardHint: [1, 0, 0], color: teal });
  addTiledPanel(body, [-X, yB, zF], [-X, yB, zR], [-X, yT, zR], [-X, yT, zF], "containerSide", 4, 1, { outwardHint: [-1, 0, 0], color: teal });
  addTiledPanel(body, [-X, yT, zR], [X, yT, zR], [X, yT, zF], [-X, yT, zF], "containerSide", 4, 1, { outwardHint: [0, 1, 0], color: teal });
  addTiledPanel(body, [-X, yB, zF], [X, yB, zF], [X, yB, zR], [-X, yB, zR], "hardwareDark", 2, 1, { outwardHint: [0, -1, 0] });
  addTiledPanel(body, [-X, yB, zF], [X, yB, zF], [X, yT, zF], [-X, yT, zF], "containerSide", 1, 1, { outwardHint: [0, 0, 1], color: teal });
  // frame corner castings & rails
  hw.col(lin("#48535c"));
  for (const sx of [-1.14, 1.14]) {
    hw.addBox(sx, yB + 0.07, (zF + zR) / 2, 0.17, 0.16, zF - zR, { region: "hardwareDark" });
    hw.addBox(sx, yT - 0.07, (zF + zR) / 2, 0.17, 0.16, zF - zR, { region: "hardwareDark" });
    for (const sz of [zF - 0.08, zR + 0.08]) {
      hw.addBox(sx, (yB + yT) / 2, sz, 0.20, yT - yB, 0.20, { region: "hardwareDark" });
      hw.col(lin("#9aa3aa"));
      hw.addFilletedBox(sx * 1.03, yB + 0.09, sz, 0.24, 0.20, 0.24, 0.02, 1, { region: "tankSteel" });
      hw.addFilletedBox(sx * 1.03, yT - 0.09, sz, 0.24, 0.20, 0.24, 0.02, 1, { region: "tankSteel" });
      hw.col(lin("#48535c"));
    }
  }
  for (const hy of [yB + 0.07, yT - 0.07]) {
    hw.addBox(0, hy, zF - 0.08, 2.48, 0.16, 0.18, { region: "hardwareDark" });
    hw.addBox(0, hy, zR + 0.08, 2.48, 0.16, 0.18, { region: "hardwareDark" });
  }
  // rear doors + locking bars
  doors.col(teal);
  doors.addPanel([-X, yB, zR - 0.006], [X, yB, zR - 0.006], [X, yT, zR - 0.006], [-X, yT, zR - 0.006], "containerSide", { outwardHint: [0, 0, -1], uRepeat: 1, vRepeat: 1 });
  // centre door split + rubber gasket
  doors.addBox(0, (yB + yT) / 2, zR - 0.025, 0.05, yT - yB - 0.1, 0.035, { region: "hardwareDark" });
  // 4 locking rods + handles
  doors.col(lin("#b9c1c8"));
  for (const lx of [-0.76, -0.32, 0.32, 0.76]) {
    doors.addLathe([[0, 0.020], [2.42, 0.020]], "y", lx, yB + 0.10, zR - 0.060, 8, { region: "tankSteel", uvScale: 0.4 });
    doors.addFilletedBox(lx + 0.08, 2.10, zR - 0.085, 0.20, 0.045, 0.035, 0.01, 1, { region: "tankSteel" });
    doors.addFilletedBox(lx, yT - 0.16, zR - 0.05, 0.09, 0.11, 0.06, 0.015, 1, { region: "hardwareDark" });
    doors.addFilletedBox(lx, yB + 0.16, zR - 0.05, 0.09, 0.11, 0.06, 0.015, 1, { region: "hardwareDark" });
  }
  // hinges on door sides
  for (const sx of [-1, 1]) for (const hy of [1.66, 2.30, 2.95, 3.62]) doors.addFilletedBox(sx * 1.16, hy, zR - 0.04, 0.14, 0.09, 0.06, 0.01, 1, { region: "hardwareDark" });

  addTrailerChassis(hw, 1.30);
  // gooseneck bolster twist-locks
  for (const bz of [0.36, -5.68, -11.72]) hw.addFilletedBox(0, 1.24, bz, 2.48, 0.18, 0.28, 0.02, 1, { region: "hardwareDark" });
  // container walls faint louver vents & placards
  doors.col(WHITE);
  doors.addBox(-0.86, 3.10, zR - 0.04, 0.34, 0.18, 0.02, { region: "safetyTape", uvScale: 0.3 });

  const res = buildGlb("TrailerContainer40ftP8", "TrailerAtlasPBR", [
    { name: "TrailerBody", builder: body },
    { name: "TrailerBodyDoors", builder: doors },
    { name: "TrailerBodyHardware", builder: hw },
    { name: "TrailerLandingGear", builder: lg },
  ]);
  writeModel("trailer-container.glb", res);
}

function generateTrailerFlatbed() {
  const body = new PB("trailer");
  const cargo = new PB("trailer");
  const hw = new PB("trailer");
  const lg = buildTrailerLandingGear();
  // steel deck frame
  body.col(WHITE);
  body.addFilletedBox(0, 1.32, -5.65, 2.52, 0.14, 12.64, 0.02, 1, { region: "hardwareDark" });
  for (const sx of [-1, 1]) {
    body.col(lin("#c2c8ce"));
    body.addBox(sx * 1.28, 1.33, -5.65, 0.05, 0.12, 12.60, { region: "tankSteel", uvScale: 0.5 });
    body.col(WHITE);
    for (let pz = 0.2; pz >= -11.4; pz -= 1.15) body.addBox(sx * 1.26, 1.33, pz, 0.08, 0.13, 0.09, { region: "hardwareDark" });
  }
  // timber plank deck (boards run longitudinally)
  body.col(WHITE);
  addTiledPanel(body, [-1.22, 1.405, -11.92], [-1.22, 1.405, 0.20], [1.22, 1.405, 0.20], [1.22, 1.405, -11.92], "flatbedDeck", 4, 1, { outwardHint: [0, 1, 0] });
  // Wait: BL->BR runs along +Z; TL/TR should run across X. Re-do deck with explicit grid:
  // (remove? keep above might be twisted; instead add proper tiled deck using addTiledPanel grid)
  // Headache rack at front
  body.col(lin("#bfc6cc"));
  body.addFilletedBox(0, 2.46, 0.62, 2.46, 2.08, 0.12, 0.03, 1, { region: "tankSteel" });
  body.col(WHITE);
  body.addBox(0, 2.98, 0.62, 1.42, 0.66, 0.14, { region: "hardwareDark" });
  body.col(lin("#c2c8ce"));
  for (let gx = -0.58; gx <= 0.58; gx += 0.19) body.addBox(gx, 2.98, 0.64, 0.03, 0.62, 0.16, { region: "tankSteel", uvScale: 0.6 });
  // side stake pockets + rub rails
  for (const sx of [-1, 1]) {
    body.col(lin("#b8bfc5"));
    body.addFilletedBox(sx * 1.27, 1.98, -5.65, 0.06, 0.12, 12.48, 0.015, 1, { region: "tankSteel", uvScale: 0.5 });
    body.col(WHITE);
    for (let pz = -0.4; pz >= -11.2; pz -= 1.45) body.addFilletedBox(sx * 1.25, 1.44, pz, 0.10, 0.16, 0.12, 0.02, 1, { region: "hardwareDark" });
  }
  // toolboxes & folded tarps in cargo node (identity baseline visual)
  cargo.col(WHITE);
  cargo.addFilletedBox(0.82, 1.58, -10.75, 0.62, 0.36, 1.05, 0.03, 1, { region: "hardwareDark" });
  cargo.addFilletedBox(-0.86, 1.52, -0.42, 0.54, 0.26, 1.30, 0.03, 1, { region: "flatbedDeck" });
  cargo.col(lin("#1f6a4e"));
  cargo.addFilletedBox(0.80, 1.52, -0.55, 0.56, 0.24, 1.15, 0.04, 1, { region: "safetyTape", color: lin("#1f6a4e") });

  addTrailerChassis(hw, 1.32);
  const res = buildGlb("TrailerFlatbed40ftP8", "TrailerAtlasPBR", [
    { name: "TrailerBody", builder: body },
    { name: "TrailerBodyCargo", builder: cargo },
    { name: "TrailerBodyHardware", builder: hw },
    { name: "TrailerLandingGear", builder: lg },
  ]);
  writeModel("trailer-flatbed.glb", res);
}

function generateTrailerTipper() {
  const body = new PB("trailer");
  const cargo = new PB("trailer");
  const hw = new PB("trailer");
  const lg = buildTrailerLandingGear();
  const steel = [0.72, 0.78, 0.82, 1];
  // Trapezoidal dump body walls mapped containerSide corrugated (tinted steel)
  const lx0 = 1.12, lx1 = 1.24, yB = 1.48, yT = 3.40, zF = 0.16, zR = -11.72;
  for (const sx of [-1, 1]) {
    bySidesTex(body, sx, lx0, lx1, yB, yT, zF, zR, steel);
    // inner shell dark
    body.col(WHITE);
    body.addPanel([sx * (lx0 - 0.03), yB + 0.05, sx > 0 ? zR : zF], [sx * (lx0 - 0.03), yB + 0.05, sx > 0 ? zF : zR], [sx * (lx0 - 0.03), yT - 0.04, sx > 0 ? zF : zR], [sx * (lx0 - 0.03), yT - 0.04, sx > 0 ? zR : zF], "hardwareDark", { outwardHint: [-sx, 0, 0] });
    // top rail + vertical ribs
    body.col(WHITE);
    body.addFilletedBox(sx * 1.20, yT + 0.02, (zF + zR) / 2, 0.17, 0.13, 11.98, 0.03, 1, { region: "hardwareDark" });
    for (let i = 0; i < 10; i++) body.addFilletedBox(sx * 1.24, 2.44, -0.25 - i * 1.24, 0.11, 1.86, 0.15, 0.02, 1, { region: "hardwareDark" });
  }
  // floor plate + front headboard + tailgate
  body.col(WHITE);
  body.addBox(0, yB - 0.02, (zF + zR) / 2, 2.24, 0.14, 11.88, { region: "hardwareDark" });
  body.addFilletedBox(0, 2.46, zF, 2.38, 1.98, 0.16, 0.04, 1, { region: "hardwareDark", rot: [0.10, 0, 0] });
  body.addFilletedBox(0, 2.46, zR, 2.40, 1.96, 0.14, 0.03, 1, { region: "hardwareDark" });
  for (const tx of [-0.72, 0, 0.72]) body.addBox(tx, 2.46, zR - 0.08, 0.14, 1.86, 0.08, { region: "hardwareDark" });
  // hydraulic ram housing front
  body.col(lin("#b9c1c8"));
  body.addLathe([[0, 0.135], [0.85, 0.135]], "y", 0, 1.32, 0.56, 14, { region: "hardwareDark" });
  body.addLathe([[0, 0.105], [0.68, 0.105]], "y", 0, 2.12, 0.56, 14, { region: "tankSteel" });
  body.addLathe([[0, 0.082], [0.60, 0.082]], "y", 0, 2.76, 0.56, 14, { region: "tankSteel" });
  // gravel mound in cargo node
  cargo.col(WHITE);
  const moundGrid = [];
  for (let r = 0; r < 12; r++) {
    const v = r / 11;
    const z = -0.15 - v * 11.28;
    const endTaper = Math.sin(v * Math.PI);
    const row = [];
    for (let c = 0; c < 9; c++) {
      const u = (c / 8) * 2 - 1;
      const arch = Math.max(0, 1 - u * u);
      const jitter = Math.sin(r * 2.7 + c * 4.1) * 0.05 + Math.cos(r * 5.3 - c * 2.9) * 0.035;
      row.push([u * 1.10, 3.08 + arch * Math.pow(endTaper, 0.55) * 0.68 + jitter * arch, z]);
    }
    moundGrid.push(row);
  }
  cargo.addSmoothGrid(moundGrid, {
    outwardHint: [0, 1, 0], region: "containerSide", repeat: true, uScale: 1.6, vScale: 1.6,
    color: [0.86, 0.84, 0.80, 1],
    colorFn: (r, c) => {
      const g = 0.82 + 0.20 * ((Math.sin(r * 3.1 + c * 5.7) + 1) * 0.5);
      return [0.86 * g, 0.84 * g, 0.80 * g, 1];
    },
  });
  // side stripe / reflective tape
  for (const sx of [-1, 1]) {
    body.addPanel([sx * 1.246, 1.70, sx > 0 ? zR : zF], [sx * 1.246, 1.70, sx > 0 ? zF : zR], [sx * 1.246, 1.86, sx > 0 ? zF : zR], [sx * 1.246, 1.86, sx > 0 ? zR : zF], "safetyTape", { outwardHint: [sx, 0, 0], uRepeat: 16, vRepeat: 0.4 });
  }
  addTrailerChassis(hw, 1.34);
  const res = buildGlb("TrailerTipper40ftP8", "TrailerAtlasPBR", [
    { name: "TrailerBody", builder: body },
    { name: "TrailerBodyCargo", builder: cargo },
    { name: "TrailerBodyHardware", builder: hw },
    { name: "TrailerLandingGear", builder: lg },
  ]);
  writeModel("trailer-tipper.glb", res);
}

function bySidesTex(b, sx, lx0, lx1, yB, yT, zF, zR, tint) {
  // slanted corrugated side wall: subdivide into 4 horizontal tiles
  const bl = [sx * lx0, yB, sx > 0 ? zR : zF];
  const br = [sx * lx0, yB, sx > 0 ? zF : zR];
  const tr = [sx * lx1, yT, sx > 0 ? zF : zR];
  const tl = [sx * lx1, yT, sx > 0 ? zR : zF];
  addTiledPanel(b, bl, br, tr, tl, "containerSide", 4, 1, { outwardHint: [sx, 0, 0], color: tint });
}

function generateTrailerTank() {
  const body = new PB("trailer");
  const doors = new PB("trailer");
  const hw = new PB("trailer");
  const lg = buildTrailerLandingGear();
  // Stainless ISO tank cylinder centered z=-5.35, radius 1.12, length ~10.8
  const cy = 2.62;
  body.col(WHITE);
  body.addLathe([
    [0.35, 0.30], [0.18, 0.82], [0.02, 1.00], [-0.28, 1.10],
    [-5.35, 1.12],
    [-10.42, 1.10], [-10.72, 1.00], [-10.88, 0.82], [-11.05, 0.30],
  ], "z", 0, cy, 0, 28, { region: "tankSteel", repeat: true, uRepeat: 2, vRepeat: 1, color: WHITE });
  // weld bands / reinforcement rings
  body.col(WHITE);
  for (const wz of [-0.15, -2.25, -4.45, -6.65, -8.85, -10.90]) {
    body.addTorus(0, cy, wz, 1.135, 0.035, 24, 6, { region: "tankSteel", axis: "z", uRepeat: 2, vRepeat: 0.2 });
  }
  // top walkway, manhole & valve cluster
  body.col(lin("#aeb7bf"));
  body.addBox(0, 3.80, -5.35, 0.62, 0.05, 6.8, { region: "hardwareDark" });
  body.addLathe([[0, 0.28], [0.20, 0.28], [0.22, 0.20]], "y", 0, 3.82, -2.25, 16, { region: "hardwareDark" });
  body.addLathe([[0, 0.10], [0.10, 0.10]], "y", 0, 4.06, -2.25, 12, { region: "tankSteel" });
  body.addFilletedBox(0.35, 3.90, -2.25, 0.28, 0.22, 0.34, 0.03, 1, { region: "hardwareDark" });
  body.addTube([[0.35, 3.85, -2.25], [0.62, 3.70, -2.6], [0.62, 3.2, -3.2]], 0.045, 0.045, 8, false, true, { region: "tankSteel" });
  // steel saddle cradles + frame rails
  hw.col(WHITE);
  for (const sz of [-1.4, -5.35, -9.3]) {
    hw.addFilletedBox(0, 1.42, sz, 2.34, 0.26, 0.34, 0.03, 1, { region: "hardwareDark" });
    for (const sx of [-0.86, 0.86]) hw.addFilletedBox(sx, 1.80, sz, 0.16, 0.62, 0.30, 0.03, 1, { region: "hardwareDark" });
  }
  // end frames / ladder
  doors.col(WHITE);
  doors.addFilletedBox(0, 2.66, 0.42, 2.34, 2.52, 0.10, 0.025, 1, { region: "hardwareDark" });
  doors.addFilletedBox(0, 2.66, -11.16, 2.34, 2.52, 0.10, 0.025, 1, { region: "hardwareDark" });
  // rear ladder
  doors.col(lin("#b7c0c8"));
  for (const sx of [-0.28, 0.28]) doors.addLathe([[0, 0.028], [2.30, 0.028]], "y", sx, 1.52, -11.26, 8, { region: "tankSteel", uvScale: 0.4 });
  for (let r = 0; r < 9; r++) doors.addLathe([[-0.28, 0.022], [0.28, 0.022]], "x", 0, 1.72 + r * 0.25, -11.26, 8, { region: "tankSteel", uvScale: 0.4 });
  // rear hazard diamond + reflective panel
  doors.col(WHITE);
  doors.addBox(0, 1.98, -11.22, 0.62, 0.62, 0.03, { region: "safetyTape", uvScale: 0.8, rot: [0, 0, Math.PI / 4] });
  // side pipe / toolbox
  hw.addFilletedBox(1.08, 1.22, -2.6, 0.38, 0.42, 1.5, 0.04, 1, { region: "hardwareDark" });
  hw.col(lin("#bfc7ce"));
  hw.addLathe([[-0.90, 0.10], [0.90, 0.10]], "z", 1.10, 1.10, -7.5, 12, { region: "tankSteel", uvScale: 0.5 });

  addTrailerChassis(hw, 1.34);
  const res = buildGlb("TrailerIsoTankP8", "TrailerAtlasPBR", [
    { name: "TrailerBody", builder: body },
    { name: "TrailerBodyDoors", builder: doors },
    { name: "TrailerBodyHardware", builder: hw },
    { name: "TrailerLandingGear", builder: lg },
  ]);
  writeModel("trailer-tank.glb", res);
}

// ===========================================================================
// VEHICLE GLBs (shared VehicleAtlasPBR, body/trim split for ThinInstance tinting)
// ===========================================================================
function addDisc(b, cx, cy, cz, r, axis, dir, segs, region, col = WHITE) {
  const rect = LAYOUT[b.atlas][region].rect;
  const n = axis === "x" ? [dir, 0, 0] : axis === "y" ? [0, dir, 0] : [0, 0, dir];
  const base = b.vertexCount;
  b.col(col);
  b.pushVertex([cx, cy, cz], n, mapRectUV(rect, 0.5, 0.5, 0.004), col);
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    let p, u, v;
    if (axis === "x") { p = [cx, cy + ca * r, cz + sa * r]; u = 0.5 + ca * 0.5; v = 0.5 + sa * 0.5; }
    else if (axis === "y") { p = [cx + ca * r, cy, cz + sa * r]; u = 0.5 + ca * 0.5; v = 0.5 + sa * 0.5; }
    else { p = [cx + ca * r, cy + sa * r, cz]; u = 0.5 + ca * 0.5; v = 0.5 + sa * 0.5; }
    b.pushVertex(p, n, mapRectUV(rect, u, v, 0.004), col);
  }
  // winding check
  const p0 = [b.positions[base * 3], b.positions[base * 3 + 1], b.positions[base * 3 + 2]];
  const p1 = [b.positions[(base + 1) * 3], b.positions[(base + 1) * 3 + 1], b.positions[(base + 1) * 3 + 2]];
  const p2 = [b.positions[(base + 2) * 3], b.positions[(base + 2) * 3 + 1], b.positions[(base + 2) * 3 + 2]];
  const fn = cross3(sub3(p1, p0), sub3(p2, p0));
  const flip = dot3(fn, n) < 0;
  for (let i = 0; i < segs; i++) {
    if (!flip) b.tri(base, base + 1 + i, base + 2 + i);
    else b.tri(base, base + 2 + i, base + 1 + i);
  }
}

function addWheel(trim, x, y, z, r, w, side) {
  trim.col(WHITE);
  trim.addLathe([
    [-w / 2, r * 0.64], [-w / 2 * 0.86, r * 0.98], [w / 2 * 0.86, r * 0.98], [w / 2, r * 0.64],
  ], "x", x, y, z, 10, { region: "tireTread", uRepeat: 2, vRepeat: 1, color: WHITE });
  addDisc(trim, x + side * (w / 2 + 0.006), y, z, r * 0.62, "x", side, 10, "chromeAlloy", WHITE);
  trim.col(lin("#282b2e"));
  trim.addBox(x + side * (w / 2 - 0.02), y + r * 0.16, z - r * 0.12, 0.04, r * 0.4, 0.10, { region: "darkPlastic" });
}

function addWheelArch(trim, xSide, yc, zc, r, thickness = 0.035) {
  const pts = [];
  for (let i = 0; i <= 5; i++) {
    const a = -0.22 + (Math.PI + 0.44) * (i / 5);
    pts.push([xSide, yc + Math.sin(a) * (r + 0.055), zc + Math.cos(a) * (r + 0.055)]);
  }
  trim.addTube(pts, thickness, thickness * 0.85, 4, false, false, { region: "darkPlastic", color: WHITE });
}

function addQuadPanel(b, p0, p1, p2, p3, region, opts = {}) {
  return b.addPanel(p0, p1, p2, p3, region, opts);
}

function buildSedanLike(opts = {}) {
  const police = !!opts.police;
  const b = new PB("vehicle");
  const t = new PB("vehicle");
  const L = 4.48, W = 1.84, WB = 2.78;
  // ---------------- Body (paint zones, vertex color white / blue livery) ----------------
  b.col(WHITE);
  // lower hull
  b.addBevelBox(0, 0.62, 0, W, 0.52, L, 0.10, 1, { region: "paint", uScale: 0.9, vScale: 0.9 });
  // shoulder / beltline
  b.addBevelBox(0, 0.87, -0.02, W - 0.08, 0.22, L - 0.36, 0.07, 1, { region: "paint", uScale: 1.0, vScale: 1.0 });
  // hood (sloped down to front)
  b.addBevelBox(0, 0.955, 1.48, W - 0.16, 0.10, 1.36, 0.045, 1, { region: "paint", rot: [0.075, 0, 0], uScale: 1.0 });
  // trunk lid
  b.addBevelBox(0, 0.965, -1.63, W - 0.16, 0.11, 1.00, 0.045, 1, { region: "paint", rot: [-0.055, 0, 0], uScale: 1.0 });
  // roof panel + pillars
  b.addBevelBox(0, 1.445, -0.18, 1.46, 0.085, 1.90, 0.05, 1, { region: "paint", uScale: 1.0 });
  for (const sx of [-1, 1]) {
    // A/B/C pillars (painted)
    b.addBevelBox(sx * 0.765, 1.21, 0.79, 0.075, 0.48, 0.10, 0.025, 1, { region: "paint", rot: [0.56, 0, 0] });
    b.addBevelBox(sx * 0.79, 1.21, -0.18, 0.075, 0.46, 0.11, 0.025, 1, { region: "paint" });
    b.addBevelBox(sx * 0.765, 1.21, -1.12, 0.08, 0.48, 0.12, 0.025, 1, { region: "paint", rot: [-0.52, 0, 0] });
    // painted fender flares / lip over wheel arches
    b.addTube(archPts(sx * (W / 2 - 0.01), 0.36, WB / 2, 0.385), 0.035, 0.030, 4, false, false, { region: "paint", color: WHITE });
    b.addTube(archPts(sx * (W / 2 - 0.01), 0.36, -WB / 2, 0.385), 0.035, 0.030, 4, false, false, { region: "paint", color: WHITE });
  }

  // Police livery: blue lower side stripe + roof highlight band + hood stripe (baked via vertex colors on body)
  if (police) {
    const blue = lin("#1957a8");
    for (const sx of [-1, 1]) {
      b.col(blue);
      b.addBox(sx * (W / 2 + 0.004), 0.72, -0.05, 0.014, 0.25, 2.55, { region: "paint", color: blue });
      b.col(lin("#b22020"));
      b.addBox(sx * (W / 2 + 0.006), 0.56, -0.05, 0.012, 0.08, 2.48, { region: "paint", color: lin("#b22020") });
    }
    b.col(lin("#1957a8"));
    b.addBox(0, 0.995, 1.52, 0.26, 0.018, 1.15, { region: "paint", rot: [0.075, 0, 0], color: lin("#1957a8") });
    b.col(lin("#1957a8"));
    b.addBox(0, 1.495, -0.18, 0.28, 0.018, 1.55, { region: "paint", color: lin("#1957a8") });
  }

  // ---------------- Trim (glass, wheels, bumpers, lights, grille, mirrors) ----------------
  t.col(WHITE);
  // greenhouse dark tinted core
  t.addBevelBox(0, 1.21, -0.18, 1.52, 0.42, 1.90, 0.11, 1, { region: "glass", uScale: 1.0, color: WHITE });
  // sloped front + rear glass panels proud of core
  addQuadPanel(t, [-0.74, 1.005, 0.95], [0.74, 1.005, 0.95], [0.68, 1.415, 0.70], [-0.68, 1.415, 0.70], "glass", { outwardHint: [0, 0.55, 1] });
  addQuadPanel(t, [0.74, 1.02, -1.72], [-0.74, 1.02, -1.72], [-0.68, 1.415, -1.02], [0.68, 1.415, -1.02], "glass", { outwardHint: [0, 0.55, -1] });
  // side windows front/rear (glass quads)
  for (const sx of [-1, 1]) {
    addQuadPanel(t, [sx * 0.80, 1.03, 0.68], [sx * 0.80, 1.03, -0.22], [sx * 0.75, 1.40, -0.12], [sx * 0.76, 1.40, 0.62], "glass", { outwardHint: [sx, 0, 0] });
    addQuadPanel(t, [sx * 0.80, 1.03, -0.30], [sx * 0.80, 1.03, -1.18], [sx * 0.75, 1.40, -1.04], [sx * 0.76, 1.40, -0.25], "glass", { outwardHint: [sx, 0, 0] });
  }
  // bumpers (dark plastic, flush with hull width) + body-colored bumper upper caps
  t.col(WHITE);
  t.addBevelBox(0, 0.49, 2.18, 1.80, 0.24, 0.22, 0.055, 1, { region: "darkPlastic" });
  t.addBevelBox(0, 0.49, -2.18, 1.80, 0.24, 0.22, 0.055, 1, { region: "darkPlastic" });
  b.col(WHITE);
  b.addBevelBox(0, 0.79, 2.13, 1.72, 0.18, 0.16, 0.045, 1, { region: "paint" });
  b.addBevelBox(0, 0.80, -2.13, 1.72, 0.17, 0.15, 0.04, 1, { region: "paint" });
  // recessed front grille + chrome bars + emblem
  t.col(WHITE);
  t.addBevelBox(0, 0.76, 2.255, 0.78, 0.20, 0.05, 0.02, 1, { region: "darkPlastic" });
  for (let i = 0; i < 3; i++) t.addBox(0, 0.69 + i * 0.065, 2.282, 0.72, 0.018, 0.012, { region: "chromeAlloy", color: WHITE });
  t.addBevelBox(0, 0.76, 2.288, 0.09, 0.09, 0.012, 0.02, 1, { region: "chromeAlloy", rot: [0, 0, Math.PI / 4] });
  // lower air intake
  t.addBox(0, 0.47, 2.295, 0.92, 0.09, 0.012, { region: "darkPlastic" });
  // recessed headlamps (dark bezel + lampWhite lens)
  for (const sx of [-1, 1]) {
    t.addBevelBox(sx * 0.64, 0.79, 2.225, 0.36, 0.15, 0.035, 0.02, 1, { region: "darkPlastic" });
    t.addPanel([sx * 0.64 - 0.15, 0.73, 2.248], [sx * 0.64 + 0.15, 0.73, 2.248], [sx * 0.64 + 0.15, 0.85, 2.248], [sx * 0.64 - 0.15, 0.85, 2.248], "lampWhite", { outwardHint: [0, 0, 1] });
    // amber turn corner
    t.addBox(sx * 0.83, 0.78, 2.245, 0.06, 0.11, 0.015, { region: "lampWhite", color: [1.0, 0.55, 0.12, 1] });
    // fog lamp
    t.addBevelBox(sx * 0.68, 0.49, 2.27, 0.15, 0.070, 0.028, 0.015, 1, { region: "lampWhite", color: WHITE });
  }
  // tail lamps (red lens + white reverse, inset neatly inside rear fascia)
  for (const sx of [-1, 1]) {
    t.addBevelBox(sx * 0.64, 0.81, -2.215, 0.36, 0.14, 0.035, 0.02, 1, { region: "darkPlastic" });
    t.addPanel([sx * 0.64 - 0.15, 0.75, -2.238], [sx * 0.64 + 0.15, 0.75, -2.238], [sx * 0.64 + 0.15, 0.87, -2.238], [sx * 0.64 - 0.15, 0.87, -2.238], "lampRed", { outwardHint: [0, 0, -1] });
  }
  // license plates
  t.addBox(0, 0.55, 2.305, 0.42, 0.16, 0.014, { region: "lampWhite", color: [0.85, 0.85, 0.82, 1] });
  t.addBox(0, 0.61, -2.305, 0.42, 0.16, 0.014, { region: "lampWhite", color: [0.85, 0.85, 0.82, 1] });
  // mirrors
  for (const sx of [-1, 1]) {
    t.addBevelBox(sx * 0.99, 1.06, 0.66, 0.18, 0.11, 0.24, 0.035, 1, { region: "paint", color: WHITE });
    t.addBevelBox(sx * 0.92, 1.055, 0.68, 0.06, 0.07, 0.10, 0.02, 1, { region: "darkPlastic" });
    // door handles
    t.addBox(sx * 0.925, 0.88, 0.05, 0.025, 0.03, 0.16, { region: "chromeAlloy" });
    t.addBox(sx * 0.925, 0.88, -0.86, 0.025, 0.03, 0.16, { region: "chromeAlloy" });
  }
  // wheels + arches (wheel well liner tucked cleanly inside body & wheel tracks!)
  for (const sx of [-1, 1]) {
    for (const wz of [WB / 2, -WB / 2]) {
      addWheelArch(t, sx * (W / 2 - 0.012), 0.34, wz, 0.335, 0.032);
      t.col(WHITE);
      addWheel(t, sx * 0.80, 0.33, wz, 0.335, 0.22, sx);
      // dark inner wheel well liner (inboard of tires & hull edge so never pokes outside!)
      t.addBevelBox(sx * 0.55, 0.44, wz, 0.22, 0.40, 0.70, 0.04, 1, { region: "darkPlastic" });
    }
  }
  if (police) {
    // roof lightbar mounting plinth (flush dark base; animated LED lenses added in POI layer)
    t.addBox(0, 1.495, -0.12, 1.08, 0.035, 0.30, { region: "darkPlastic" });
    // spotlight on A pillar & rear antenna
    t.addBox(-0.90, 1.20, 0.72, 0.09, 0.14, 0.16, { region: "darkPlastic" });
    t.addLathe([[0, 0.014], [0.48, 0.008]], "y", 0.55, 1.66, -0.95, 6, { region: "darkPlastic" });
    // push bar
    t.col(WHITE);
    for (const bx of [-0.36, 0.36]) t.addLathe([[0, 0.036], [0.62, 0.036]], "y", bx, 0.50, 2.32, 8, { region: "chromeAlloy" });
    t.addLathe([[-0.50, 0.032], [0.50, 0.032]], "x", 0, 0.82, 2.32, 8, { region: "chromeAlloy" });
  }
  return { b, t };
}

function archPts(x, yc, zc, r) {
  const pts = [];
  for (let i = 0; i <= 5; i++) {
    const a = -0.15 + (Math.PI + 0.30) * (i / 5);
    pts.push([x, yc + Math.sin(a) * r, zc + Math.cos(a) * r]);
  }
  return pts;
}

function generateAiSedan() {
  const { b, t } = buildSedanLike({ police: false });
  const res = buildGlb("AiSedan", "VehicleAtlasPBR", [
    { name: "VehicleBody", builder: b },
    { name: "VehicleTrim", builder: t },
  ]);
  writeModel("ai-sedan.glb", res);
}

function generatePoliceCruiser() {
  const { b, t } = buildSedanLike({ police: true });
  const res = buildGlb("PoliceCruiserP8", "VehicleAtlasPBR", [
    { name: "VehicleBody", builder: b },
    { name: "VehicleTrim", builder: t },
  ]);
  writeModel("police-cruiser.glb", res);
}

function generateAiBlueTruck() {
  const b = new PB("vehicle");
  const t = new PB("vehicle");
  const W = 1.76;
  // Cab (tinted by per-instance blue)
  b.col(WHITE);
  b.addBevelBox(0, 1.16, 1.58, W, 1.36, 1.55, 0.09, 1, { region: "paint", uScale: 1.1, vScale: 1.1 });
  b.addBevelBox(0, 1.82, 1.50, W - 0.10, 0.14, 1.40, 0.06, 1, { region: "paint" });
  // front fascia / hood
  b.addBevelBox(0, 0.78, 2.34, W - 0.06, 0.34, 0.34, 0.05, 1, { region: "paint" });
  // flatbed side boards & tailgate (body-tinted blue)
  b.addBox(-W / 2 + 0.03, 1.00, -0.78, 0.07, 0.42, 2.94, { region: "paint", uvScale: 0.8 });
  b.addBox(W / 2 - 0.03, 1.00, -0.78, 0.07, 0.42, 2.94, { region: "paint", uvScale: 0.8 });
  b.addBox(0, 1.00, -2.24, W, 0.42, 0.07, { region: "paint", uvScale: 0.8 });
  b.addBox(0, 1.00, 0.66, W, 0.40, 0.07, { region: "paint", uvScale: 0.8 });
  // roof visor
  b.addBevelBox(0, 1.90, 2.20, W - 0.22, 0.05, 0.16, 0.02, 1, { region: "paint", rot: [0.25, 0, 0] });

  // Trim
  t.col(WHITE);
  // sloped windshield + side windows
  t.addBevelBox(0, 1.48, 2.10, W - 0.18, 0.56, 0.55, 0.08, 1, { region: "glass", rot: [-0.24, 0, 0], uScale: 1.0 });
  addQuadPanel(t, [-0.76, 1.26, 2.35], [0.76, 1.26, 2.35], [0.70, 1.80, 2.17], [-0.70, 1.80, 2.17], "glass", { outwardHint: [0, 0.3, 1] });
  for (const sx of [-1, 1]) {
    addQuadPanel(t, [sx * 0.88, 1.25, 2.02], [sx * 0.88, 1.25, 1.28], [sx * 0.86, 1.72, 1.34], [sx * 0.86, 1.72, 1.92], "glass", { outwardHint: [sx, 0, 0] });
    // mirrors
    t.addBevelBox(sx * 0.96, 1.52, 2.10, 0.14, 0.20, 0.10, 0.03, 1, { region: "darkPlastic" });
    t.addTube([[sx * 0.87, 1.52, 2.10], [sx * 0.98, 1.52, 2.10]], 0.014, 0.014, 5, false, true, { region: "darkPlastic" });
    // door handle
    t.addBevelBox(sx * 0.89, 1.12, 1.45, 0.022, 0.03, 0.13, 0.008, 1, { region: "chromeAlloy" });
  }
  // bumpers & grille & lamps
  t.addBevelBox(0, 0.56, 2.37, W + 0.04, 0.18, 0.16, 0.04, 1, { region: "darkPlastic" });
  t.addBevelBox(0, 0.74, 2.52, 0.62, 0.12, 0.03, 0.02, 1, { region: "darkPlastic" });
  for (let i = 0; i < 2; i++) t.addBox(0, 0.71 + i * 0.055, 2.54, 0.56, 0.018, 0.012, { region: "chromeAlloy" });
  for (const sx of [-1, 1]) {
    t.addBevelBox(sx * 0.60, 0.76, 2.47, 0.30, 0.15, 0.035, 0.02, 1, { region: "darkPlastic" });
    t.addPanel([sx * 0.60 - 0.12, 0.70, 2.495], [sx * 0.60 + 0.12, 0.70, 2.495], [sx * 0.60 + 0.12, 0.82, 2.495], [sx * 0.60 - 0.12, 0.82, 2.495], "lampWhite", { outwardHint: [0, 0, 1] });
    t.addBox(sx * 0.78, 0.55, 2.46, 0.12, 0.07, 0.02, { region: "lampWhite", color: [1.0, 0.55, 0.12, 1] });
    t.addPanel([sx * 0.68 - 0.12, 0.84, -2.285], [sx * 0.68 + 0.12, 0.84, -2.285], [sx * 0.68 + 0.12, 0.96, -2.285], [sx * 0.68 - 0.12, 0.96, -2.285], "lampRed", { outwardHint: [0, 0, -1] });
  }
  // corrugated cargo bed floor + frame + cargo
  t.addBox(0, 0.78, -0.78, W - 0.08, 0.10, 2.98, { region: "corrugatedBed", uvScale: 1.1 });
  t.addBevelBox(0, 0.60, -0.78, 1.56, 0.20, 2.80, 0.03, 1, { region: "darkPlastic" });
  t.addBevelBox(-0.12, 1.23, -0.22, 1.26, 0.68, 1.18, 0.03, 1, { region: "paint", color: lin("#b58952") });
  t.addBevelBox(0.16, 1.15, -1.48, 1.12, 0.52, 1.02, 0.03, 1, { region: "corrugatedBed", color: lin("#2f7a66") });
  // tarp over cargo
  t.addBevelBox(0.02, 1.62, -0.85, 1.45, 0.08, 2.25, 0.025, 1, { region: "paint", color: lin("#1f6a8e") });
  // wheels & arches
  for (const sx of [-1, 1]) {
    addWheelArch(t, sx * (W / 2 - 0.01), 0.31, 1.52, 0.30, 0.028);
    addWheel(t, sx * 0.78, 0.31, 1.52, 0.31, 0.20, sx);
    addWheelArch(t, sx * (W / 2 - 0.01), 0.31, -1.20, 0.30, 0.028);
    addWheel(t, sx * 0.78, 0.31, -1.20, 0.31, 0.20, sx);
    t.addBevelBox(sx * 0.70, 0.42, 1.52, 0.28, 0.40, 0.72, 0.04, 1, { region: "darkPlastic" });
    t.addBevelBox(sx * 0.92, 0.55, 0.92, 0.16, 0.08, 0.48, 0.02, 1, { region: "darkPlastic" });
    t.addBevelBox(sx * 0.90, 0.78, 1.86, 0.05, 0.12, 0.46, 0.02, 1, { region: "darkPlastic" });
  }
  const res = buildGlb("AiBlueTruck", "VehicleAtlasPBR", [
    { name: "VehicleBody", builder: b },
    { name: "VehicleTrim", builder: t },
  ]);
  writeModel("ai-blue-truck.glb", res);
}

function generateAiBus() {
  const b = new PB("vehicle");
  const t = new PB("vehicle");
  const W = 2.48, L = 10.4;
  const liveryTeal = lin("#0c6357");
  const liveryGold = lin("#e2b34a");
  const liveryNavy = lin("#12324a");
  // ---------------- Body shell (atlas paint region, per-instance coach paint) ----------------
  b.col(WHITE);
  b.addBevelBox(0, 1.30, 0, W, 1.46, L, 0.12, 1, { region: "paint", uScale: 0.75, vScale: 0.75 });
  b.addBevelBox(0, 2.04, 0, W - 0.04, 0.22, L - 0.14, 0.07, 1, { region: "paint", uScale: 0.75 });
  b.addBevelBox(0, 2.94, 0, W - 0.18, 0.42, L - 0.16, 0.10, 1, { region: "paint", uScale: 0.75 });
  b.addBevelBox(0, 3.26, 0.04, W - 0.42, 0.22, L - 0.62, 0.08, 1, { region: "paint", uScale: 0.75 });
  b.addBevelBox(0, 3.48, 0.45, 1.70, 0.28, 2.85, 0.07, 1, { region: "darkPlastic" });
  for (const sx of [-1, 1]) {
    b.addBevelBox(sx * (W / 2 + 0.006), 1.02, 0, 0.022, 0.10, L - 0.9, 0.01, 1, { region: "chromeAlloy" });
    for (const wz of [3.35, -3.35]) {
      b.addTube(archPts(sx * (W / 2 - 0.005), 0.54, wz, 0.56), 0.048, 0.038, 5, false, false, { region: "paint", color: WHITE });
    }
  }

  // ---------------- Trim atlas: two-tone livery, panoramic glass, arches, emissive lamps ----------------
  t.col(WHITE);
  for (const sx of [-1, 1]) {
    t.addBevelBox(sx * (W / 2 + 0.015), 1.52, 0, 0.022, 0.34, L - 1.0, 0.012, 1, { region: "paint", color: liveryTeal, repeat: false });
    t.addBevelBox(sx * (W / 2 + 0.020), 1.75, 0, 0.018, 0.075, L - 1.05, 0.008, 1, { region: "paint", color: liveryGold, repeat: false });
    t.addBevelBox(sx * (W / 2 + 0.012), 0.80, 0, 0.020, 0.30, L - 1.4, 0.012, 1, { region: "darkPlastic", color: liveryNavy, repeat: false });
    // Dark tinted panoramic side glass band (proud of body skin, split by painted pillars)
    t.addBevelBox(sx * (W / 2 - 0.030), 2.38, 0, 0.036, 0.98, L - 1.15, 0.015, 1, { region: "glass" });
    for (let pz = -4.42; pz <= 4.24; pz += 1.08) {
      t.addBevelBox(sx * (W / 2 - 0.004), 2.38, pz, 0.052, 1.06, 0.115, 0.018, 1, { region: "paint", color: WHITE });
    }
    t.addBevelBox(sx * (W / 2 - 0.006), 1.87, 0, 0.050, 0.08, L - 1.05, 0.015, 1, { region: "darkPlastic" });
    t.addBevelBox(sx * (W / 2 - 0.006), 2.895, 0, 0.050, 0.08, L - 1.05, 0.015, 1, { region: "darkPlastic" });
    for (const dz of [-1.8, -0.65, 0.65, 1.8]) {
      t.addBevelBox(sx * (W / 2 + 0.010), 1.22, dz, 0.024, 0.58, 0.96, 0.015, 1, { region: "corrugatedBed", color: lin("#d2d7da") });
      t.addBox(sx * (W / 2 + 0.024), 1.22, dz + 0.44, 0.018, 0.62, 0.045, { region: "darkPlastic" });
    }
  }
  addQuadPanel(t, [-1.10, 1.82, 5.214], [1.10, 1.82, 5.214], [1.03, 2.86, 5.036], [-1.03, 2.86, 5.036], "glass", { outwardHint: [0, 0.2, 1] });
  addQuadPanel(t, [-1.04, 1.86, -5.214], [1.04, 1.86, -5.214], [0.98, 2.86, -5.036], [-0.98, 2.86, -5.036], "glass", { outwardHint: [0, 0.2, -1] });
  for (const sz of [1, -1]) {
    t.addBevelBox(0, 1.80, sz * 5.225, 2.28, 0.07, 0.04, 0.015, 1, { region: "darkPlastic" });
    t.addBevelBox(0, 2.88, sz * 5.035, 2.14, 0.08, 0.05, 0.015, 1, { region: "darkPlastic" });
  }
  t.addBevelBox(0, 3.04, 5.075, 1.82, 0.28, 0.055, 0.02, 1, { region: "darkPlastic" });
  t.addBox(0, 3.04, 5.108, 1.62, 0.17, 0.012, { region: "lampWhite", color: lin("#ffb43a") });
  t.addBevelBox(0, 0.72, 5.235, W + 0.06, 0.44, 0.20, 0.065, 1, { region: "darkPlastic" });
  t.addBevelBox(0, 0.72, -5.235, W + 0.06, 0.44, 0.20, 0.065, 1, { region: "darkPlastic" });
  t.addBevelBox(0, 1.16, 5.236, 1.46, 0.42, 0.045, 0.018, 1, { region: "corrugatedBed", color: lin("#b9c2c8") });
  for (const sx of [-1, 1]) {
    t.addBevelBox(sx * 0.88, 1.13, 5.225, 0.46, 0.26, 0.055, 0.018, 1, { region: "darkPlastic" });
    t.addBevelBox(sx * 0.78, 1.15, 5.250, 0.19, 0.17, 0.018, 0.008, 1, { region: "lampWhite" });
    t.addBevelBox(sx * 0.99, 1.15, 5.250, 0.19, 0.17, 0.018, 0.008, 1, { region: "lampWhite" });
    t.addBevelBox(sx * 0.90, 0.90, 5.262, 0.30, 0.07, 0.015, 0.006, 1, { region: "lampWhite", color: lin("#ffb43a") });
    t.addBevelBox(sx * 0.88, 1.14, -5.238, 0.46, 0.32, 0.055, 0.018, 1, { region: "darkPlastic" });
    t.addBevelBox(sx * 0.88, 1.14, -5.264, 0.36, 0.20, 0.020, 0.008, 1, { region: "lampRed" });
    t.addTube([[sx * 1.18, 2.74, 4.76], [sx * 1.43, 2.72, 4.88], [sx * 1.43, 2.76, 4.97]], 0.022, 0.022, 6, false, true, { region: "darkPlastic" });
    t.addBevelBox(sx * 1.43, 2.38, 4.99, 0.19, 0.48, 0.13, 0.045, 1, { region: "darkPlastic" });
    t.addTube([[sx * 1.22, 1.92, 4.68], [sx * 1.43, 1.94, 4.86], [sx * 1.43, 2.08, 4.96]], 0.022, 0.022, 6, false, true, { region: "darkPlastic" });
  }
  for (let az = -0.7; az <= 1.5; az += 0.28) {
    t.addBox(0, 3.635, 0.45 + az, 1.30, 0.035, 0.12, { region: "darkPlastic" });
  }
  for (const sx of [-1, 1]) {
    for (const wz of [3.35, -3.35]) {
      const rr = 0.49;
      addWheel(t, sx * 1.08, rr, wz, rr, 0.30, sx);
      addWheelArch(t, sx * (W / 2 + 0.012), rr, wz, 0.535, 0.055);
    }
  }
  const res = buildGlb("AiBus", "VehicleAtlasPBR", [
    { name: "VehicleBody", builder: b },
    { name: "VehicleTrim", builder: t },
  ]);
  writeModel("ai-bus.glb", res);
}

function generateAiDumpTruck() {
  const b = new PB("vehicle");
  const t = new PB("vehicle");
  const W = 2.36;
  // Cab (tinted per instance yellow/green)
  b.col(WHITE);
  b.addBevelBox(0, 1.62, 2.62, W, 2.14, 2.08, 0.10, 1, { region: "paint", uScale: 0.85, vScale: 0.85 });
  b.addBevelBox(0, 2.75, 2.50, W - 0.16, 0.18, 1.92, 0.07, 1, { region: "paint" });
  b.addBevelBox(0, 0.98, 3.48, W - 0.06, 0.52, 0.30, 0.06, 1, { region: "paint" });
  // roof sun visor
  b.addBevelBox(0, 2.82, 3.62, W - 0.22, 0.08, 0.30, 0.03, 1, { region: "paint", rot: [0.22, 0, 0] });
  // trim
  t.col(WHITE);
  // windshield + side windows
  addQuadPanel(t, [-1.02, 2.02, 3.66], [1.02, 2.02, 3.66], [0.96, 2.66, 3.58], [-0.96, 2.66, 3.58], "glass", { outwardHint: [0, 0.2, 1] });
  for (const sx of [-1, 1]) {
    addQuadPanel(t, [sx * 1.185, 2.06, 3.40], [sx * 1.185, 2.06, 2.74], [sx * 1.18, 2.62, 2.80], [sx * 1.18, 2.62, 3.34], "glass", { outwardHint: [sx, 0, 0] });
    // mirrors, grab handles, steps
    t.addTube([[sx * 1.22, 2.55, 3.56], [sx * 1.45, 2.52, 3.66], [sx * 1.45, 2.56, 3.73]], 0.020, 0.020, 6, false, true, { region: "darkPlastic" });
    t.addBevelBox(sx * 1.45, 2.28, 3.76, 0.17, 0.38, 0.11, 0.035, 1, { region: "darkPlastic" });
    t.addBox(sx * 1.20, 1.36, 3.10, 0.08, 0.34, 0.60, { region: "darkPlastic" });
    t.addBox(sx * 1.23, 1.28, 3.10, 0.05, 0.04, 0.54, { region: "chromeAlloy" });
  }
  // heavy front bumper / grille / recessed headlights
  t.addBevelBox(0, 0.86, 3.74, W + 0.06, 0.48, 0.28, 0.08, 1, { region: "darkPlastic" });
  t.addBevelBox(0, 1.40, 3.69, 1.30, 0.58, 0.05, 0.03, 1, { region: "darkPlastic" });
  for (let i = 0; i < 4; i++) t.addBox(0, 1.18 + i * 0.12, 3.72, 1.18, 0.035, 0.02, { region: "chromeAlloy" });
  for (const sx of [-1, 1]) {
    t.addBevelBox(sx * 0.92, 1.12, 3.72, 0.38, 0.24, 0.05, 0.025, 1, { region: "darkPlastic" });
    t.addPanel([sx * 0.92 - 0.15, 1.02, 3.75], [sx * 0.92 + 0.15, 1.02, 3.75], [sx * 0.92 + 0.15, 1.20, 3.75], [sx * 0.92 - 0.15, 1.20, 3.75], "lampWhite", { outwardHint: [0, 0, 1] });
    t.addBox(sx * 0.92, 0.84, 3.88, 0.20, 0.10, 0.03, { region: "lampWhite", color: [1.0, 0.6, 0.12, 1] });
  }
  // Dump bed (ribbed steel, trim) + subframe + gravel load
  t.addBox(0, 1.46, -1.15, 2.28, 0.16, 5.42, { region: "corrugatedBed", color: lin("#a4adb5") });
  for (const sx of [-1, 1]) {
    t.addPanel([sx * 1.18, 1.52, 1.50], [sx * 1.26, 3.36, 1.50], [sx * 1.26, 3.36, -3.74], [sx * 1.18, 1.52, -3.74], "corrugatedBed", { outwardHint: [sx, 0, 0], uRepeat: 1, vRepeat: 1, color: lin("#b6c0c7") });
    t.addBevelBox(sx * 1.23, 3.38, -1.12, 0.16, 0.13, 5.36, 0.03, 1, { region: "darkPlastic" });
    for (let i = 0; i < 5; i++) t.addBevelBox(sx * 1.25, 2.44, 0.86 - i * 1.08, 0.12, 1.86, 0.15, 0.02, 1, { region: "darkPlastic" });
  }
  t.addBevelBox(0, 2.46, 1.50, 2.44, 1.98, 0.16, 0.04, 1, { region: "darkPlastic", rot: [0.10, 0, 0] });
  t.addBevelBox(0, 2.46, -3.76, 2.46, 1.96, 0.14, 0.03, 1, { region: "darkPlastic" });
  // gravel heap (smooth grid)
  const mound = [];
  for (let r = 0; r < 9; r++) {
    const v = r / 8, z = 1.34 - v * 4.94;
    const taper = Math.sin(v * Math.PI);
    const row = [];
    for (let c = 0; c < 7; c++) {
      const u = (c / 6) * 2 - 1, arch = Math.max(0, 1 - u * u);
      row.push([u * 1.12, 3.14 + arch * Math.pow(taper, 0.55) * 0.56 + Math.sin(r * 3 + c * 4) * 0.03 * arch, z]);
    }
    mound.push(row);
  }
  t.addSmoothGrid(mound, { outwardHint: [0, 1, 0], region: "darkPlastic", uScale: 3.0, vScale: 3.0, color: lin("#8b8780") });
  // chassis rails + fuel tank + exhaust stack + mudguards
  t.addBevelBox(0, 1.16, -0.18, 1.86, 0.30, 7.32, 0.04, 1, { region: "darkPlastic" });
  t.addLathe([[0, 0.065], [1.05, 0.065]], "y", 1.02, 1.08, -0.12, 10, { region: "chromeAlloy" });
  t.addLathe([[0, 0.05], [0.06, 0.05]], "y", 1.02, 2.12, -0.12, 8, { region: "darkPlastic" });
  t.addBevelBox(0.98, 1.08, 1.15, 0.52, 0.48, 1.34, 0.08, 1, { region: "darkPlastic" });
  t.addBevelBox(0, 0.84, -3.92, W + 0.04, 0.30, 0.16, 0.04, 1, { region: "darkPlastic" });
  for (const sx of [-1, 1]) {
    for (const wz of [2.60, -1.38, -2.66]) {
      const rr = 0.47;
      addWheel(t, sx * 1.06, rr, wz, rr, 0.30, sx);
      addWheelArch(t, sx * (W / 2 - 0.02), 0.47, wz, 0.50, 0.045);
      t.addBox(sx * 0.96, 0.60, wz, 0.34, 0.56, 0.96, { region: "darkPlastic" });
    }
    t.addBox(sx * 0.98, 0.80, -2.02, 0.06, 0.08, 1.92, { region: "darkPlastic" });
    t.addPanel([sx * 0.92 - 0.13, 0.78, -3.995], [sx * 0.92 + 0.13, 0.78, -3.995], [sx * 0.92 + 0.13, 0.90, -3.995], [sx * 0.92 - 0.13, 0.90, -3.995], "lampRed", { outwardHint: [0, 0, -1] });
  }
  const res = buildGlb("AiDumpTruck", "VehicleAtlasPBR", [
    { name: "VehicleBody", builder: b },
    { name: "VehicleTrim", builder: t },
  ]);
  writeModel("ai-dump-truck.glb", res);
}

function generateAiScooter() {
  const b = new PB("vehicle");
  const t = new PB("vehicle");
  const r = new PB("vehicle");
  b.col(WHITE);
  b.addBevelBox(0, 0.70, 0.46, 0.46, 0.66, 0.26, 0.10, 1, { region: "paint", rot: [-0.18, 0, 0], uScale: 2.0 });
  b.addBevelBox(0, 0.36, 0.66, 0.20, 0.16, 0.42, 0.06, 1, { region: "paint", uScale: 2.0 });
  b.addBevelBox(0, 0.58, -0.38, 0.44, 0.42, 0.86, 0.11, 1, { region: "paint", uScale: 2.0 });
  b.addBevelBox(0, 0.80, -0.62, 0.36, 0.16, 0.56, 0.07, 1, { region: "paint", uScale: 2.0 });
  b.addBevelBox(0, 1.00, 0.44, 0.34, 0.16, 0.26, 0.07, 1, { region: "paint", uScale: 2.0 });

  // trim: wheels, seat, floorboard, bars, lamps, rear rack (NO rider!)
  t.col(WHITE);
  t.addBevelBox(0, 0.32, 0.05, 0.44, 0.09, 0.72, 0.04, 1, { region: "darkPlastic" });
  t.addBevelBox(0, 0.88, -0.36, 0.34, 0.12, 0.70, 0.055, 1, { region: "seatLeather" });
  t.addLathe([
    [-0.07, 0.135], [-0.07 * 0.9, 0.185], [-0.05, 0.215], [-0.02, 0.225],
    [0.02, 0.225], [0.05, 0.215], [0.07 * 0.9, 0.185], [0.07, 0.135],
  ], "x", 0, 0.225, 0.64, 16, { region: "tireTread", uRepeat: 2, vRepeat: 1, color: WHITE });
  addDisc(t, 0.075, 0.225, 0.64, 0.14, "x", 1, 12, "chromeAlloy");
  addDisc(t, -0.075, 0.225, 0.64, 0.14, "x", -1, 12, "chromeAlloy");
  t.addLathe([
    [-0.08, 0.135], [-0.08 * 0.9, 0.19], [-0.06, 0.22], [-0.02, 0.232],
    [0.02, 0.232], [0.06, 0.22], [0.08 * 0.9, 0.19], [0.08, 0.135],
  ], "x", 0, 0.232, -0.64, 16, { region: "tireTread", uRepeat: 2, vRepeat: 1, color: WHITE });
  addDisc(t, 0.085, 0.232, -0.64, 0.14, "x", 1, 12, "chromeAlloy");
  addDisc(t, -0.085, 0.232, -0.64, 0.14, "x", -1, 12, "chromeAlloy");
  for (const sx of [-1, 1]) {
    t.addLathe([[0, 0.024], [0.38, 0.020]], "y", sx * 0.075, 0.58, 0.64, 8, { region: "chromeAlloy" });
  }
  t.addBevelBox(0.16, 0.32, -0.36, 0.08, 0.09, 0.62, 0.025, 1, { region: "darkPlastic" });
  t.addLathe([[0, 0.052], [0.42, 0.064], [0.46, 0.052]], "z", 0.17, 0.38, -0.42, 12, { region: "chromeAlloy" });
  t.addTube([[-0.32, 1.02, 0.44], [0, 1.03, 0.46], [0.32, 1.02, 0.44]], 0.018, 0.018, 8, false, true, { region: "darkPlastic" });
  for (const sx of [-1, 1]) {
    t.addLathe([[0, 0.026], [0.13, 0.026]], "x", sx * 0.26, 1.02, 0.44, 8, { region: "darkPlastic" });
    t.addTube([[sx * 0.24, 1.03, 0.44], [sx * 0.28, 1.16, 0.46]], 0.008, 0.008, 5, false, true, { region: "darkPlastic" });
    t.addBevelBox(sx * 0.29, 1.19, 0.46, 0.12, 0.08, 0.035, 0.025, 1, { region: "darkPlastic" });
  }
  t.addLathe([[0, 0.01], [0.085, 0.075], [0.10, 0.055]], "z", 0, 0.86, 0.58, 14, { region: "lampWhite" });
  for (const sx of [-1, 1]) {
    t.addBox(sx * 0.24, 0.88, 0.50, 0.08, 0.09, 0.05, { region: "lampWhite", color: [1.0, 0.55, 0.10, 1] });
  }
  t.addPanel([-0.12, 0.74, -0.84], [0.12, 0.74, -0.84], [0.12, 0.88, -0.84], [-0.12, 0.88, -0.84], "lampRed", { outwardHint: [0, 0, -1] });
  t.addBevelBox(0, 0.98, -0.82, 0.36, 0.24, 0.32, 0.04, 1, { region: "scooterPlastic", color: lin("#30343a") });

  // Separate rider geometry (ThinInstance buffer attached ONLY to active moving traffic scooters).
  r.col(WHITE);
  const jacket = lin("#34465c");
  const pants = lin("#20242a");
  r.addBevelBox(0, 1.26, -0.14, 0.38, 0.58, 0.28, 0.11, 1, { region: "paint", rot: [-0.18, 0, 0], color: jacket });
  r.addSphere(0, 1.12, -0.24, 0.21, 0.15, 0.23, 12, 8, { region: "paint", color: pants });
  for (const sx of [-1, 1]) {
    r.addTube([[sx * 0.22, 1.46, -0.06], [sx * 0.31, 1.27, 0.18], [sx * 0.30, 1.07, 0.40]], 0.052, 0.046, 8, false, true, { region: "paint", color: jacket });
    r.addBevelBox(sx * 0.19, 0.86, -0.08, 0.14, 0.15, 0.40, 0.055, 1, { region: "paint", rot: [0.1, 0, 0], color: pants });
    r.addTube([[sx * 0.19, 0.83, 0.08], [sx * 0.20, 0.54, 0.26], [sx * 0.20, 0.36, 0.34]], 0.058, 0.050, 8, false, true, { region: "paint", color: pants });
    r.addBevelBox(sx * 0.20, 0.32, 0.38, 0.11, 0.08, 0.24, 0.03, 1, { region: "darkPlastic" });
  }
  r.addSphere(0, 1.68, -0.02, 0.155, 0.165, 0.165, 16, 10, { region: "paint", color: lin("#e6e9ec") });
  r.addBevelBox(0, 1.67, 0.115, 0.25, 0.09, 0.10, 0.04, 1, { region: "glass", rot: [0.15, 0, 0] });
  const res = buildGlb("AiScooter", "VehicleAtlasPBR", [
    { name: "VehicleBody", builder: b },
    { name: "VehicleTrim", builder: t },
    { name: "VehicleRider", builder: r },
  ]);
  writeModel("ai-scooter.glb", res);
}

// ===========================================================================
// MAIN
// ===========================================================================
generateCockpit();
generateTrailerReefer();
generateTrailerContainer();
generateTrailerFlatbed();
generateTrailerTipper();
generateTrailerTank();
generateAiSedan();
generatePoliceCruiser();
generateAiBlueTruck();
generateAiBus();
generateAiDumpTruck();
generateAiScooter();
console.log("Phase 8 GLB generation complete.");
