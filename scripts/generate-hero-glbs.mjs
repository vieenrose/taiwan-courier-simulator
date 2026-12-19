/**
 * Reproducible Smooth Automotive glTF 2.0 Binary (.glb) Hero Asset Generator (Phase 3).
 *
 * Uses a clean 7-material PBR Clearcoat + per-vertex linear COLOR_0 architecture so the
 * entire coupled 18-wheel tractor + trailer rig renders in <= 20 draw calls with < 8 shared
 * PBR materials while preserving rich automotive clearcoat, brushed aluminium, mirror chrome,
 * matte charcoal interior, real transparent curved glass, and glowing LED lamps!
 *
 * Outputs under public/models/:
 *   1. coe-tractor.glb       — Fictional Japanese wide-cab COE 6x4 tractor (6.85m x 2.49m x 3.30m)
 *   2. coe-cab-interior.glb  — Full 3D LHD cabin interior (dash, hood, GPS bezel, seats, 900-deg wheel, 平安符)
 *   3. trailer-reefer.glb    — 40 ft refrigerated cold-chain box + nose Thermo unit
 *   4. trailer-container.glb — 40 ft gooseneck skeletal chassis + corrugated maritime container
 *   5. trailer-flatbed.glb   — Timber-deck flatbed + headache rack + orange-strapped cargo
 *   6. trailer-tipper.glb    — Ribbed trapezoid aggregate tipper + front hydraulic ram + gravel mound
 *
 * Usage: node scripts/generate-hero-glbs.mjs
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = resolve(ROOT, "public/models");
mkdirSync(OUT_DIR, { recursive: true });

// ---------------------------------------------------------------------------
// Vector & Color Helpers
// ---------------------------------------------------------------------------
function sub3(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function add3(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function scale3(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
function dot3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function len3(a) { return Math.hypot(a[0], a[1], a[2]); }
function norm3(a) { const l = len3(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
function cross3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
/** Convert sRGB [0..1] + alpha to glTF linear COLOR_0 VEC4. */
function srgb(r, g, b, a = 1.0) {
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return [lin(r), lin(g), lin(b), a];
}

// Curated sRGB Automotive Swatch Palette (encoded as linear VEC4 for glTF COLOR_0)
const C = {
  WHITE:        srgb(0.94, 0.95, 0.94, 1.0),
  IVORY:        srgb(0.92, 0.91, 0.87, 1.0),
  EMERALD:      srgb(0.04, 0.37, 0.21, 1.0),
  GOLD:         srgb(0.90, 0.70, 0.18, 1.0),
  RED_ACCENT:   srgb(0.80, 0.12, 0.10, 1.0),
  CONTAINER:    srgb(0.05, 0.38, 0.30, 1.0),
  CONTAINER_DK: srgb(0.03, 0.26, 0.20, 1.0),
  GRIME_DARK:   srgb(0.20, 0.19, 0.17, 1.0),
  STRAP_ORANGE: srgb(0.96, 0.40, 0.04, 1.0),
  CHROME:       srgb(0.92, 0.94, 0.97, 1.0),
  ALUMINIUM:    srgb(0.76, 0.79, 0.82, 1.0),
  TIPPER_STEEL: srgb(0.56, 0.60, 0.65, 1.0),
  CHASSIS_DARK: srgb(0.18, 0.195, 0.22, 1.0),
  TRIM_DARK:    srgb(0.11, 0.12, 0.135, 1.0),
  FRIT_BLACK:   srgb(0.04, 0.045, 0.05, 1.0),
  RUBBER:       srgb(0.15, 0.155, 0.165, 1.0),
  DASH:         srgb(0.18, 0.195, 0.22, 1.0),
  DASH_MID:     srgb(0.25, 0.27, 0.30, 1.0),
  CLOTH:        srgb(0.32, 0.35, 0.39, 1.0),
  HEADLINER:    srgb(0.68, 0.67, 0.63, 1.0),
  WOOD:         srgb(0.54, 0.38, 0.22, 1.0),
  WOOD_DK:      srgb(0.36, 0.25, 0.15, 1.0),
  LUMBER:       srgb(0.70, 0.53, 0.32, 1.0),
  TARP_GREEN:   srgb(0.08, 0.34, 0.22, 1.0),
  GRAVEL:       srgb(0.56, 0.54, 0.50, 1.0),
  GLASS_CLEAR:  srgb(0.46, 0.64, 0.76, 0.26),
  GLASS_TINT:   srgb(0.09, 0.16, 0.22, 0.74),
  LAMP_WHITE:   srgb(0.99, 0.98, 0.92, 1.0),
  LAMP_AMBER:   srgb(0.98, 0.58, 0.08, 1.0),
  LAMP_RED:     srgb(0.92, 0.14, 0.09, 1.0),
};
function aoCol(rgba, ao) {
  return [rgba[0] * ao, rgba[1] * ao, rgba[2] * ao, rgba[3]];
}

// ---------------------------------------------------------------------------
// Smooth Automotive PrimBuilder with per-vertex linear COLOR_0
// ---------------------------------------------------------------------------
class PrimBuilder {
  constructor() {
    this.positions = [];
    this.normals = [];
    this.uvs = [];
    this.colors = [];
    this.indices = [];
    this.color = [1, 1, 1, 1];
  }

  get vertexCount() { return this.positions.length / 3; }
  get triangleCount() { return this.indices.length / 3; }

  /** Set active linear COLOR_0 for subsequent geometry calls (returns `this` for chaining). */
  col(rgba) {
    this.color = rgba;
    return this;
  }

  pushVertex(p, n, uv, col = this.color) {
    const idx = this.positions.length / 3;
    this.positions.push(p[0], p[1], p[2]);
    this.normals.push(n[0], n[1], n[2]);
    this.uvs.push(uv[0], uv[1]);
    this.colors.push(col[0], col[1], col[2], col[3]);
    return idx;
  }

  pushTriLH(i0, i1, i2) {
    this.indices.push(i0, i1, i2);
  }

  addQuad(a, b, c, d, opts = {}) {
    const uvScale = opts.uvScale ?? 1;
    const explicitUVs = opts.uvs ?? null;
    const uVec = sub3(b, a);
    const vVec = sub3(c, a);
    let n = norm3(cross3(uVec, vVec));
    let p0 = a, p1 = b, p2 = c, p3 = d;
    let uvs = explicitUVs ?? [
      [0, 0],
      [len3(uVec) * uvScale, 0],
      [len3(uVec) * uvScale, len3(sub3(d, a)) * uvScale],
      [0, len3(sub3(d, a)) * uvScale],
    ];
    if (opts.outwardHint && dot3(n, opts.outwardHint) < 0) {
      n = scale3(n, -1);
      p1 = d;
      p3 = b;
      uvs = [uvs[0], uvs[3], uvs[2], uvs[1]];
    }
    const base = this.vertexCount;
    const col = opts.color ?? this.color;
    this.pushVertex(p0, n, uvs[0], col);
    this.pushVertex(p1, n, uvs[1], col);
    this.pushVertex(p2, n, uvs[2], col);
    this.pushVertex(p3, n, uvs[3], col);
    this.pushTriLH(base, base + 1, base + 2);
    this.pushTriLH(base, base + 2, base + 3);
  }

  addBox(cx, cy, cz, w, h, d, uvScale = 0.5) {
    const hx = w * 0.5, hy = h * 0.5, hz = d * 0.5;
    const x0 = cx - hx, x1 = cx + hx;
    const y0 = cy - hy, y1 = cy + hy;
    const z0 = cz - hz, z1 = cz + hz;
    this.addQuad([x0, y0, z1], [x0, y1, z1], [x1, y1, z1], [x1, y0, z1], { uvScale, outwardHint: [0, 0, 1] });
    this.addQuad([x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z0], { uvScale, outwardHint: [0, 0, -1] });
    this.addQuad([x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [x1, y0, z0], { uvScale, outwardHint: [1, 0, 0] });
    this.addQuad([x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1], { uvScale, outwardHint: [-1, 0, 0] });
    this.addQuad([x0, y1, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], { uvScale, outwardHint: [0, 1, 0] });
    this.addQuad([x0, y0, z0], [x0, y0, z1], [x1, y0, z1], [x1, y0, z0], { uvScale, outwardHint: [0, -1, 0] });
  }

  addSmoothGrid(grid, opts = {}) {
    const rows = grid.length;
    const cols = grid[0].length;
    const closedU = !!opts.closedU;
    const closedV = !!opts.closedV;
    const uCount = closedU ? cols : cols - 1;
    const vCount = closedV ? rows : rows - 1;

    const accum = Array.from({ length: rows }, () =>
      Array.from({ length: cols }, () => [0, 0, 0]),
    );
    const quads = [];
    for (let r = 0; r < vCount; r++) {
      const r1 = (r + 1) % rows;
      for (let c = 0; c < uCount; c++) {
        const c1 = (c + 1) % cols;
        const p00 = grid[r][c];
        const p10 = grid[r1][c];
        const p11 = grid[r1][c1];
        const p01 = grid[r][c1];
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
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const n = accum[r][c];
          if (len3(n) < 1e-8) continue;
          const ref = opts.outwardHint ? opts.outwardHint : sub3(grid[r][c], opts.outwardCenter);
          score += dot3(n, ref);
        }
      }
      if (score < 0) flip = !flip;
    }

    const base = this.vertexCount;
    const colFn = opts.colorFn ?? null;
    for (let r = 0; r < rows; r++) {
      const v = rows > 1 ? r / (rows - 1) : 0;
      for (let c = 0; c < cols; c++) {
        const u = cols > 1 ? c / (cols - 1) : 0;
        let n = norm3(accum[r][c]);
        if (flip) n = scale3(n, -1);
        const vc = colFn ? colFn(r, c, grid[r][c]) : (opts.color ?? this.color);
        this.pushVertex(grid[r][c], n, [u * (opts.uScale ?? 1), v * (opts.vScale ?? 1)], vc);
      }
    }

    for (const [r, c, r1, c1] of quads) {
      const i00 = base + r * cols + c;
      const i10 = base + r1 * cols + c;
      const i11 = base + r1 * cols + c1;
      const i01 = base + r * cols + c1;
      if (!flip) {
        this.pushTriLH(i00, i10, i11);
        this.pushTriLH(i00, i11, i01);
      } else {
        this.pushTriLH(i00, i11, i10);
        this.pushTriLH(i00, i01, i11);
      }
    }
  }

  addFilletedBox(cx, cy, cz, w, h, d, radius = 0.06, segs = 3, rot = null) {
    const r = Math.max(0.004, Math.min(radius, w * 0.46, h * 0.46, d * 0.46));
    const ix = Math.max(0, w * 0.5 - r);
    const iy = Math.max(0, h * 0.5 - r);
    const iz = Math.max(0, d * 0.5 - r);

    const cosX = rot ? Math.cos(rot[0] || 0) : 1;
    const sinX = rot ? Math.sin(rot[0] || 0) : 0;
    const cosY = rot ? Math.cos(rot[1] || 0) : 1;
    const sinY = rot ? Math.sin(rot[1] || 0) : 0;
    const cosZ = rot ? Math.cos(rot[2] || 0) : 1;
    const sinZ = rot ? Math.sin(rot[2] || 0) : 0;

    const transformPt = (lx, ly, lz) => {
      if (!rot) return [cx + lx, cy + ly, cz + lz];
      const x1 = lx * cosZ - ly * sinZ;
      const y1 = lx * sinZ + ly * cosZ;
      const z1 = lz;
      const x2 = x1;
      const y2 = y1 * cosX - z1 * sinX;
      const z2 = y1 * sinX + z1 * cosX;
      const x3 = x2 * cosY + z2 * sinY;
      const y3 = y2;
      const z3 = -x2 * sinY + z2 * cosY;
      return [cx + x3, cy + y3, cz + z3];
    };

    const latList = [-Math.PI / 2 + 1e-4];
    for (let i = 1; i <= segs; i++) latList.push(-Math.PI / 2 + (Math.PI / 2) * (i / (segs + 0.15)));
    for (let i = segs; i >= 1; i--) latList.push(Math.PI / 2 - (Math.PI / 2) * (i / (segs + 0.15)));
    latList.push(Math.PI / 2 - 1e-4);

    const thetas = [];
    for (let q = 0; q < 4; q++) {
      const baseA = q * (Math.PI / 2);
      for (let s = 0; s <= segs; s++) {
        thetas.push(baseA + 0.02 + ((Math.PI / 2 - 0.04) * s) / segs);
      }
    }

    const grid = [];
    for (const phi of latList) {
      const cp = Math.cos(phi);
      const sp = Math.sin(phi);
      const ring = [];
      for (const th of thetas) {
        const dx = cp * Math.cos(th);
        const dy = sp;
        const dz = cp * Math.sin(th);
        ring.push(transformPt(
          Math.sign(dx) * ix + dx * r,
          Math.sign(dy) * iy + dy * r,
          Math.sign(dz) * iz + dz * r,
        ));
      }
      grid.push(ring);
    }

    this.addSmoothGrid(grid, { closedU: true, closedV: false, outwardCenter: [cx, cy, cz] });

    // Close flat bottom (-Y) and flat top (+Y) faces completely with center-fan caps!
    const botRing = grid[0];
    const topRing = grid[grid.length - 1];
    const botCenter = transformPt(0, -h * 0.5, 0);
    const topCenter = transformPt(0, h * 0.5, 0);
    const botOut = sub3(botCenter, [cx, cy, cz]);
    const topOut = sub3(topCenter, [cx, cy, cz]);
    for (let i = 0; i < botRing.length; i++) {
      const j = (i + 1) % botRing.length;
      this.addQuad(botCenter, botRing[j], botRing[i], botCenter, { outwardHint: botOut });
      this.addQuad(topCenter, topRing[i], topRing[j], topCenter, { outwardHint: topOut });
    }
  }

  addLathe(profile, axis, cx, cy, cz, segs = 24, opts = {}) {
    const grid = [];
    for (const [ax, rad] of profile) {
      const rr = Math.max(0.0005, rad);
      const ring = [];
      for (let s = 0; s < segs; s++) {
        const a = (s / segs) * Math.PI * 2;
        const ca = Math.cos(a) * rr;
        const sa = Math.sin(a) * rr;
        if (axis === "x") ring.push([cx + ax, cy + ca, cz + sa]);
        else if (axis === "y") ring.push([cx + ca, cy + ax, cz + sa]);
        else ring.push([cx + ca, cy + sa, cz + ax]);
      }
      grid.push(ring);
    }
    this.addSmoothGrid(grid, {
      closedU: true,
      closedV: !!opts.closedV,
      outwardCenter: opts.outwardCenter ?? [cx, cy, cz],
      flipNormal: !!opts.flipNormal,
      uScale: opts.uScale ?? 1,
      vScale: opts.vScale ?? 1,
    });
  }

  addTube(points, rx, ry = rx, segs = 10, closedLoop = false, capEnds = true) {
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
      for (let s = 0; s < segs; s++) {
        const a = (s / segs) * Math.PI * 2;
        ring.push(add3(points[i], add3(scale3(side, Math.cos(a) * rx), scale3(up, Math.sin(a) * ry))));
      }
      rings.push(ring);
    }

    const outwardTest = sub3(rings[0][0], points[0]);
    const triN = cross3(sub3(rings[1][0], rings[0][0]), sub3(rings[1][1], rings[0][0]));
    const flip = dot3(triN, outwardTest) < 0;
    this.addSmoothGrid(rings, { closedU: true, closedV: closedLoop, flipNormal: flip });

    if (!closedLoop && capEnds) {
      const sNorm = norm3(sub3(points[0], points[1]));
      const sr = rings[0];
      for (let s = 0; s < segs; s++) {
        this.addQuad(points[0], sr[(s + 1) % segs], sr[s], points[0], { outwardHint: sNorm });
      }
      const eNorm = norm3(sub3(points[n - 1], points[n - 2]));
      const er = rings[n - 1];
      for (let s = 0; s < segs; s++) {
        this.addQuad(points[n - 1], er[s], er[(s + 1) % segs], points[n - 1], { outwardHint: eNorm });
      }
    }
  }

  addExtrudedZY(profileZY, x0, x1, uvScale = 0.5) {
    const n = profileZY.length;
    if (n < 3) return;
    let cz = 0, cy = 0;
    for (const [z, y] of profileZY) { cz += z; cy += y; }
    cz /= n; cy /= n;

    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const [zi, yi] = profileZY[i];
      const [zj, yj] = profileZY[j];
      const dz = zj - zi, dy = yj - yi;
      let hz = dy, hy = -dz;
      if (((zi + zj) * 0.5 - cz) * hz + ((yi + yj) * 0.5 - cy) * hy < 0) { hz = -hz; hy = -hy; }
      this.addQuad([x0, yi, zi], [x1, yi, zi], [x1, yj, zj], [x0, yj, zj], { uvScale, outwardHint: [0, hy, hz] });
    }
    const cL = [x0, cy, cz], cR = [x1, cy, cz];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const [zi, yi] = profileZY[i];
      const [zj, yj] = profileZY[j];
      this.addQuad(cL, [x0, yi, zi], [x0, yj, zj], cL, { uvScale, outwardHint: [-1, 0, 0] });
      this.addQuad(cR, [x1, yj, zj], [x1, yi, zi], cR, { uvScale, outwardHint: [1, 0, 0] });
    }
  }

  toGltfBuffers() {
    const vCount = this.vertexCount;
    const pos = new Float32Array(vCount * 3);
    const nrm = new Float32Array(vCount * 3);
    const uv = new Float32Array(vCount * 2);
    const col = new Float32Array(vCount * 4);

    for (let i = 0; i < vCount; i++) {
      pos[i * 3 + 0] = -this.positions[i * 3 + 0];
      pos[i * 3 + 1] = this.positions[i * 3 + 1];
      pos[i * 3 + 2] = this.positions[i * 3 + 2];

      nrm[i * 3 + 0] = -this.normals[i * 3 + 0];
      nrm[i * 3 + 1] = this.normals[i * 3 + 1];
      nrm[i * 3 + 2] = this.normals[i * 3 + 2];

      uv[i * 2 + 0] = this.uvs[i * 2 + 0];
      uv[i * 2 + 1] = this.uvs[i * 2 + 1];

      col[i * 4 + 0] = this.colors[i * 4 + 0];
      col[i * 4 + 1] = this.colors[i * 4 + 1];
      col[i * 4 + 2] = this.colors[i * 4 + 2];
      col[i * 4 + 3] = this.colors[i * 4 + 3];
    }

    const use32 = vCount > 65535;
    const idx = use32 ? new Uint32Array(this.indices.length) : new Uint16Array(this.indices.length);
    for (let t = 0; t < this.indices.length; t += 3) {
      idx[t + 0] = this.indices[t + 0];
      idx[t + 1] = this.indices[t + 2];
      idx[t + 2] = this.indices[t + 1];
    }
    return { pos, nrm, uv, col, idx, use32 };
  }
}

// ---------------------------------------------------------------------------
// Multi-node GLB 2.0 Serializer (with COLOR_0 + KHR_materials_clearcoat)
// ---------------------------------------------------------------------------
function buildMultiNodeGlb(sceneName, materials, nodeSpecs) {
  const bufferChunks = [];
  const bufferViews = [];
  const accessors = [];
  const meshes = [];
  const nodes = [];
  let byteOffset = 0;
  let totalTris = 0;

  const pushView = (typedArray, target) => {
    const raw = Buffer.from(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
    const pad = (4 - (raw.length % 4)) % 4;
    const padded = pad ? Buffer.concat([raw, Buffer.alloc(pad)]) : raw;
    const viewIndex = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset, byteLength: raw.length, ...(target ? { target } : {}) });
    bufferChunks.push(padded);
    byteOffset += padded.length;
    return viewIndex;
  };

  for (const spec of nodeSpecs) {
    const primitives = [];
    for (const entry of spec.primitives) {
      const b = entry.builder;
      if (b.vertexCount === 0 || b.indices.length === 0) continue;
      totalTris += b.triangleCount;
      const { pos, nrm, uv, col, idx, use32 } = b.toGltfBuffers();

      let minX = Infinity, minY = Infinity, minZ = Infinity;
      let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
      for (let i = 0; i < pos.length; i += 3) {
        if (pos[i] < minX) minX = pos[i];
        if (pos[i] > maxX) maxX = pos[i];
        if (pos[i + 1] < minY) minY = pos[i + 1];
        if (pos[i + 1] > maxY) maxY = pos[i + 1];
        if (pos[i + 2] < minZ) minZ = pos[i + 2];
        if (pos[i + 2] > maxZ) maxZ = pos[i + 2];
      }

      const posView = pushView(pos, 34962);
      const nrmView = pushView(nrm, 34962);
      const uvView = pushView(uv, 34962);
      const colView = pushView(col, 34962);
      const idxView = pushView(idx, 34963);

      const posAcc = accessors.length;
      accessors.push({ bufferView: posView, componentType: 5126, count: pos.length / 3, type: "VEC3", min: [minX, minY, minZ], max: [maxX, maxY, maxZ] });
      const nrmAcc = accessors.length;
      accessors.push({ bufferView: nrmView, componentType: 5126, count: nrm.length / 3, type: "VEC3" });
      const uvAcc = accessors.length;
      accessors.push({ bufferView: uvView, componentType: 5126, count: uv.length / 2, type: "VEC2" });
      const colAcc = accessors.length;
      accessors.push({ bufferView: colView, componentType: 5126, count: col.length / 4, type: "VEC4" });
      const idxAcc = accessors.length;
      accessors.push({ bufferView: idxView, componentType: use32 ? 5125 : 5123, count: idx.length, type: "SCALAR" });

      primitives.push({
        attributes: { POSITION: posAcc, NORMAL: nrmAcc, TEXCOORD_0: uvAcc, COLOR_0: colAcc },
        indices: idxAcc,
        material: entry.materialIndex,
      });
    }

    if (primitives.length === 0) continue;
    const meshIndex = meshes.length;
    meshes.push({ name: spec.name, primitives });
    const nodeObj = { name: spec.name, mesh: meshIndex };
    if (spec.translation) nodeObj.translation = [-spec.translation[0], spec.translation[1], spec.translation[2]];
    if (spec.extras) nodeObj.extras = spec.extras;
    nodes.push(nodeObj);
  }

  const hasClearcoat = materials.some((m) => m.extensions?.KHR_materials_clearcoat);
  const gltf = {
    asset: { version: "2.0", generator: "taiwan-truck-simulator-phase3-hero-glb" },
    ...(hasClearcoat ? { extensionsUsed: ["KHR_materials_clearcoat"] } : {}),
    scene: 0,
    scenes: [{ name: sceneName, nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: byteOffset }],
  };

  const jsonRaw = Buffer.from(JSON.stringify(gltf), "utf8");
  const jsonPad = (4 - (jsonRaw.length % 4)) % 4;
  const jsonBuf = jsonPad ? Buffer.concat([jsonRaw, Buffer.from(" ".repeat(jsonPad), "utf8")]) : jsonRaw;
  const binBuf = Buffer.concat(bufferChunks);

  const totalLength = 12 + 8 + jsonBuf.length + 8 + binBuf.length;
  const header = Buffer.alloc(12);
  header.write("glTF", 0, 4, "ascii");
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLength, 8);

  const jsonChunkHdr = Buffer.alloc(8);
  jsonChunkHdr.writeUInt32LE(jsonBuf.length, 0);
  jsonChunkHdr.writeUInt32LE(0x4e4f534a, 4);

  const binChunkHdr = Buffer.alloc(8);
  binChunkHdr.writeUInt32LE(binBuf.length, 0);
  binChunkHdr.writeUInt32LE(0x004e4942, 4);

  return {
    buffer: Buffer.concat([header, jsonChunkHdr, jsonBuf, binChunkHdr, binBuf]),
    triangles: totalTris,
    primitives: meshes.reduce((a, m) => a + m.primitives.length, 0),
  };
}

// ---------------------------------------------------------------------------
// 7-Material Shared PBR Clearcoat Palette (reused across ALL 6 hero GLBs!)
// ---------------------------------------------------------------------------
function makePalette(names) {
  const catalog = {
    TruckClearcoatPaint: {
      name: "TruckClearcoatPaint",
      pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0.12, roughnessFactor: 0.24 },
      extensions: { KHR_materials_clearcoat: { clearcoatFactor: 0.90, clearcoatRoughnessFactor: 0.08 } },
    },
    TruckMetallic: {
      name: "TruckMetallic",
      pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0.88, roughnessFactor: 0.22 },
    },
    TruckMatte: {
      name: "TruckMatte",
      pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0.04, roughnessFactor: 0.84 },
    },
    TruckGlassClear: {
      name: "TruckGlassClear",
      pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0.05, roughnessFactor: 0.05 },
      alphaMode: "BLEND",
      doubleSided: true,
      extensions: { KHR_materials_clearcoat: { clearcoatFactor: 1.0, clearcoatRoughnessFactor: 0.04 } },
    },
    TruckLampWhite: {
      name: "TruckLampWhite",
      pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0.1, roughnessFactor: 0.12 },
      emissiveFactor: [0.62, 0.58, 0.46],
    },
    TruckLampAmber: {
      name: "TruckLampAmber",
      pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0.1, roughnessFactor: 0.18 },
      emissiveFactor: [0.42, 0.20, 0.02],
    },
    TruckLampRed: {
      name: "TruckLampRed",
      pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0.1, roughnessFactor: 0.18 },
      emissiveFactor: [0.38, 0.04, 0.02],
    },
    // Phase-5c flatbed cargo materials (vertex-colour tinted, grain/wrinkle maps added at runtime)
    CargoWood: {
      name: "CargoWood",
      pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0.0, roughnessFactor: 0.88 },
    },
    TarpCanvas: {
      name: "TarpCanvas",
      pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0.0, roughnessFactor: 0.95 },
    },
  };
  return {
    materials: names.map((n) => catalog[n]),
    idx: Object.fromEntries(names.map((n, i) => [n, i])),
  };
}

function makeBucketMap(matIdx) {
  const map = new Map();
  return {
    get(matName) {
      let b = map.get(matName);
      if (!b) { b = new PrimBuilder(); map.set(matName, b); }
      return b;
    },
    toPrimitives() {
      const out = [];
      for (const [name, builder] of map.entries()) {
        if (builder.vertexCount > 0) out.push({ builder, materialIndex: matIdx[name] });
      }
      return out;
    },
  };
}

function roundedRectRing(y, hw, zF, zB, rF, rB, noseBulge = 0.055, cornerSegs = 5) {
  const pts = [];
  const frontSegs = 6;
  for (let i = 0; i <= frontSegs; i++) {
    const t = i / frontSegs;
    const x = -(hw - rF) + 2 * (hw - rF) * t;
    const u = t * 2 - 1;
    pts.push([x, y, zF + noseBulge * (1 - u * u)]);
  }
  for (let k = 1; k <= cornerSegs; k++) {
    const a = (Math.PI / 2) * (1 - k / cornerSegs);
    pts.push([hw - rF + rF * Math.cos(a), y, zF - rF + rF * Math.sin(a)]);
  }
  pts.push([hw, y, (zF + zB) * 0.5]);
  for (let k = 0; k <= cornerSegs; k++) {
    const a = -(Math.PI / 2) * (k / cornerSegs);
    pts.push([hw - rB + rB * Math.cos(a), y, zB + rB + rB * Math.sin(a)]);
  }
  pts.push([0, y, zB]);
  for (let k = 0; k <= cornerSegs; k++) {
    const a = -Math.PI / 2 - (Math.PI / 2) * (k / cornerSegs);
    pts.push([-(hw - rB) + rB * Math.cos(a), y, zB + rB + rB * Math.sin(a)]);
  }
  pts.push([-hw, y, (zF + zB) * 0.5]);
  for (let k = 0; k < cornerSegs; k++) {
    const a = Math.PI - (Math.PI / 2) * (k / cornerSegs);
    pts.push([-(hw - rF) + rF * Math.cos(a), y, zF - rF + rF * Math.sin(a)]);
  }
  return pts;
}

// ===========================================================================
// ASSET 1: public/models/coe-tractor.glb (12 primitives across all nodes!)
// ===========================================================================
function generateCoeTractor() {
  const { materials, idx } = makePalette([
    "TruckClearcoatPaint",
    "TruckMetallic",
    "TruckMatte",
    "TruckGlassClear",
    "TruckLampWhite",
    "TruckLampAmber",
    "TruckLampRed",
  ]);

  // ---------------- NODE 1: TractorCab (6 primitives total!) ----------------
  const cab = makeBucketMap(idx);
  const paint = cab.get("TruckClearcoatPaint");
  const metal = cab.get("TruckMetallic");
  const matte = cab.get("TruckMatte");
  const glass = cab.get("TruckGlassClear");
  const lampW = cab.get("TruckLampWhite");
  const lampA = cab.get("TruckLampAmber");

  // 1a. Lower smooth filleted cab tub (emerald fleet belt -> gold pinstripe -> pearl white cowl)
  paint.col(C.EMERALD).addSmoothGrid([
    roundedRectRing(1.04, 1.215, 4.82, 2.66, 0.24, 0.14, 0.055),
    roundedRectRing(1.22, 1.245, 4.86, 2.66, 0.25, 0.14, 0.065),
    roundedRectRing(1.52, 1.245, 4.86, 2.66, 0.25, 0.14, 0.065),
  ], { closedU: true, outwardCenter: [0, 1.30, 3.75] });

  paint.col(C.GOLD).addSmoothGrid([
    roundedRectRing(1.52, 1.249, 4.864, 2.658, 0.25, 0.14, 0.065),
    roundedRectRing(1.565, 1.249, 4.864, 2.658, 0.25, 0.14, 0.065),
  ], { closedU: true, outwardCenter: [0, 1.54, 3.75] });

  paint.col(C.WHITE).addSmoothGrid([
    roundedRectRing(1.565, 1.245, 4.86, 2.66, 0.25, 0.14, 0.065),
    roundedRectRing(1.86, 1.242, 4.84, 2.66, 0.25, 0.14, 0.060),
    roundedRectRing(2.04, 1.230, 4.81, 2.66, 0.24, 0.14, 0.055),
    roundedRectRing(2.08, 1.180, 4.74, 2.70, 0.20, 0.14, 0.045),
  ], { closedU: true, outwardCenter: [0, 1.82, 3.75] });

  matte.col(aoCol(C.TRIM_DARK, 0.6)).addFilletedBox(0, 1.05, 3.74, 2.26, 0.06, 2.04, 0.02, 2);

  // 1b. Hollow Open-Window Upper Cab (slender curved A-pillars, B-pillars, sleeper walls)
  for (const sx of [-1, 1]) {
    paint.col(C.WHITE).addTube([
      [sx * 1.205, 2.03, 4.76],
      [sx * 1.195, 2.34, 4.71],
      [sx * 1.178, 2.68, 4.63],
      [sx * 1.150, 3.04, 4.53],
    ], 0.058, 0.072, 10, false, true);

    matte.col(C.RUBBER).addTube([
      [sx * 1.155, 2.05, 4.79],
      [sx * 1.145, 2.35, 4.74],
      [sx * 1.130, 2.68, 4.66],
      [sx * 1.105, 3.01, 4.56],
    ], 0.018, 0.024, 6, false, false);

    paint.col(C.WHITE).addTube([
      [sx * 1.215, 2.03, 3.44],
      [sx * 1.205, 2.54, 3.43],
      [sx * 1.175, 3.05, 3.42],
    ], 0.062, 0.09, 10, false, true);

    paint.col(C.WHITE).addFilletedBox(sx * 1.17, 2.55, 3.04, 0.14, 1.04, 0.78, 0.04, 2);
    glass.col(C.GLASS_TINT).addFilletedBox(sx * 1.236, 2.56, 3.05, 0.025, 0.56, 0.44, 0.015, 2);

    matte.col(C.RUBBER).addBox(sx * 1.225, 2.05, 4.08, 0.04, 0.035, 1.26);
    matte.col(C.RUBBER).addBox(sx * 1.175, 3.01, 3.98, 0.04, 0.035, 1.12);

    metal.col(C.ALUMINIUM).addTube(
      [[sx * 1.26, 1.56, 3.42], [sx * 1.28, 1.62, 3.42], [sx * 1.28, 2.12, 3.42], [sx * 1.26, 2.18, 3.42]],
      0.016, 0.016, 8, false, true,
    );
    metal.col(C.CHROME).addFilletedBox(sx * 1.255, 1.66, 3.60, 0.035, 0.18, 0.06, 0.012, 2);

    // Wheel-arch flare + recessed 2-step cab boarding pocket cleanly BEHIND front steer axle (z = 3.16)!
    const archPts = [];
    for (let k = 0; k <= 12; k++) {
      const a = Math.PI * 0.08 + (Math.PI * 0.84) * (k / 12);
      archPts.push([sx * 1.24, 0.525 + Math.sin(a) * 0.62, 3.90 + Math.cos(a) * 0.64]);
    }
    matte.col(aoCol(C.TRIM_DARK, 0.55)).addTube(archPts, 0.055, 0.045, 8, false, true);
    // Chamfered wheel-arch outer lip + deep recessed wheel-well AO pocket
    paint.col(aoCol(C.WHITE, 0.88)).addTube(archPts.map(([px, py, pz]) => [px + sx * 0.035, py + 0.015, pz]), 0.030, 0.026, 8, false, true);
    matte.col(aoCol(C.TRIM_DARK, 0.4)).addFilletedBox(sx * 1.165, 0.76, 3.16, 0.24, 0.58, 0.50, 0.045, 2);
    matte.col(aoCol(C.TRIM_DARK, 0.62)).addFilletedBox(sx * 1.12, 0.78, 3.16, 0.22, 0.54, 0.46, 0.03, 2);
    for (const sy of [0.58, 0.82]) {
      metal.col(C.ALUMINIUM).addBox(sx * 1.17, sy, 3.16, 0.14, 0.032, 0.42);
    }
  }

  // Rear sleeper wall + stamped ribs
  paint.col(C.WHITE).addFilletedBox(0, 2.08, 2.71, 2.34, 2.02, 0.14, 0.05, 2);
  for (const ry of [1.75, 2.15, 2.55]) matte.col(C.TRIM_DARK).addBox(0, ry, 2.635, 1.56, 0.08, 0.03);

  // 1c. Smooth Crowned Roof Shell + Tinted Visor + 5 Roof Markers + Twin Chrome Air Horns
  paint.col(C.WHITE).addSmoothGrid([
    roundedRectRing(3.03, 1.175, 4.55, 2.66, 0.22, 0.14, 0.050),
    roundedRectRing(3.15, 1.145, 4.46, 2.67, 0.22, 0.14, 0.045),
    roundedRectRing(3.26, 1.040, 4.26, 2.70, 0.20, 0.14, 0.035),
    roundedRectRing(3.31, 0.720, 3.95, 2.78, 0.16, 0.12, 0.020),
    roundedRectRing(3.325, 0.12, 3.60, 3.30, 0.04, 0.04, 0.0),
  ], { closedU: true, outwardCenter: [0, 2.95, 3.60] });

  const visorGrid = [];
  for (let r = 0; r <= 3; r++) {
    const t = r / 3;
    const row = [];
    for (let c = 0; c <= 10; c++) {
      const u = (c / 10) * 2 - 1;
      row.push([u * 1.13, 3.12 - t * 0.16 - u * u * 0.02, 4.54 + t * 0.24 + (1 - u * u) * 0.05]);
    }
    visorGrid.push(row);
  }
  glass.col(C.GLASS_TINT).addSmoothGrid(visorGrid, { outwardHint: [0, 0.3, 1] });
  for (const mx of [-0.94, -0.32, 0, 0.32, 0.94]) {
    lampA.col(C.LAMP_AMBER).addFilletedBox(mx, 3.17, 4.50 + (1 - mx * mx) * 0.04, 0.10, 0.045, 0.05, 0.012, 2);
  }
  for (const sx of [-1, 1]) {
    metal.col(C.CHROME).addLathe([[0, 0.018], [0.22, 0.024], [0.42, 0.050], [0.50, 0.068], [0.50, 0.052]], "z", sx * 0.80, 3.36, 3.88, 12);
    matte.col(C.TRIM_DARK).addFilletedBox(sx * 0.80, 3.30, 4.08, 0.05, 0.08, 0.08, 0.016, 2);
  }

  // 1d. Sculpted Aerodynamic Roof Wind Deflector + Side Cab Extenders
  const defGrid = [];
  for (const [zP, yP, hw] of [[3.68, 3.28, 0.98], [3.38, 3.48, 1.06], [3.04, 3.68, 1.12], [2.68, 3.84, 1.16], [2.34, 3.92, 1.18], [2.08, 3.92, 1.18]]) {
    const row = [];
    for (let c = 0; c <= 10; c++) {
      const u = (c / 10) * 2 - 1;
      row.push([u * hw, Math.max(3.26, yP + (1 - u * u) * 0.07 - Math.pow(Math.abs(u), 3) * 0.24), zP + (1 - u * u) * 0.08]);
    }
    defGrid.push(row);
  }
  paint.col(C.WHITE).addSmoothGrid(defGrid, { outwardHint: [0, 1, 0.4] });
  // Chamfered leading-edge deflector lip
  paint.col(aoCol(C.WHITE, 0.94)).addTube(
    [[-0.98, 3.28, 3.70], [-0.50, 3.33, 3.72], [0, 3.34, 3.73], [0.50, 3.33, 3.72], [0.98, 3.28, 3.70]],
    0.032, 0.028, 10, false, true,
  );
  for (const sx of [-1, 1]) {
    paint.col(C.WHITE).addExtrudedZY(
      [[3.58, 3.26], [3.10, 3.55], [2.42, 3.84], [2.10, 3.86], [2.10, 3.20], [2.66, 3.20]],
      sx > 0 ? 1.10 : -1.16, sx > 0 ? 1.16 : -1.10,
    );
    paint.col(C.WHITE).addFilletedBox(sx * 1.21, 2.38, 2.36, 0.06, 1.62, 0.56, 0.02, 2);
    paint.col(C.EMERALD).addFilletedBox(sx * 1.21, 1.32, 2.36, 0.06, 0.52, 0.56, 0.02, 2);
  }

  // 1e. REAL TRANSPARENT CURVED PANORAMIC WINDSHIELD (Hino 700 / Fuso Super Great) + BLACK CERAMIC FRIT BORDER!
  const wsGrid = [];
  for (let r = 0; r <= 6; r++) {
    const v = r / 6;
    const y = 2.04 + v * 0.99;
    const zBase = 4.825 - v * 0.275;
    const halfW = 1.15 - v * 0.048;
    const row = [];
    for (let c = 0; c <= 14; c++) {
      const u = (c / 14) * 2 - 1;
      row.push([u * halfW, y, zBase + (1 - u * u) * (0.092 - v * 0.020)]);
    }
    wsGrid.push(row);
  }
  glass.col(C.GLASS_CLEAR).addSmoothGrid(wsGrid, { outwardHint: [0, 0.25, 1] });
  matte.col(C.FRIT_BLACK).addTube(wsGrid[0], 0.042, 0.022, 6, false, false);
  matte.col(C.FRIT_BLACK).addTube(wsGrid[wsGrid.length - 1], 0.046, 0.022, 6, false, false);
  matte.col(C.FRIT_BLACK).addTube(wsGrid.map((row) => row[0]), 0.040, 0.020, 6, false, false);
  matte.col(C.FRIT_BLACK).addTube(wsGrid.map((row) => row[row.length - 1]), 0.040, 0.020, 6, false, false);
  matte.col(C.TRIM_DARK).addFilletedBox(0, 1.99, 4.865, 2.04, 0.12, 0.075, 0.02, 2);
  for (const gx of [-0.54, 0.54]) matte.col(C.FRIT_BLACK).addBox(gx, 1.99, 4.906, 0.62, 0.065, 0.014);

  for (const sx of [-1, 1]) {
    const doorGlass = [];
    for (let r = 0; r <= 3; r++) {
      const v = r / 3;
      const row = [];
      for (let c = 0; c <= 4; c++) {
        const u = c / 4;
        const zFront = 4.70 - v * 0.19;
        const z = 3.50 + u * (zFront - 3.50);
        const yBot = 2.06 - Math.max(0, u - 0.55) * 0.18;
        row.push([sx * (1.215 - v * 0.04 + Math.sin(v * Math.PI) * 0.012), yBot + v * (3.00 - yBot), z]);
      }
      doorGlass.push(row);
    }
    glass.col(C.GLASS_CLEAR).addSmoothGrid(doorGlass, { outwardHint: [sx, 0, 0] });
  }

  // 1f. Hino 700 / Fuso Super Great V-Stepped Chrome Grille, Corner Aero Deflectors & Deep Recessed Bumper Headlamps!
  matte.col(C.FRIT_BLACK).addFilletedBox(0, 1.54, 4.905, 1.76, 0.78, 0.09, 0.03, 2);
  metal.col(C.CHROME).addTube(
    [[-0.90, 1.92, 4.93], [0, 1.94, 4.978], [0.90, 1.92, 4.93], [0.76, 1.16, 4.93], [0, 1.14, 4.972], [-0.76, 1.16, 4.93]],
    0.028, 0.026, 8, true, false,
  );
  for (let gi = 0; gi < 3; gi++) {
    const gy = 1.29 + gi * 0.235;
    const hw = 0.72 + gi * 0.055;
    const pts = [];
    for (let c = 0; c <= 10; c++) {
      const u = (c / 10) * 2 - 1;
      pts.push([u * hw, gy, 4.958 + (1 - u * u) * 0.036]);
    }
    metal.col(C.CHROME).addTube(pts, 0.022, 0.038, 8, false, true);
    matte.col(aoCol(C.TRIM_DARK, 0.45 + gi * 0.10)).addFilletedBox(0, gy - 0.06, 4.948, hw * 1.85, 0.035, 0.028, 0.012, 2);
  }
  for (const sx of [-1, 1]) {
    paint.col(C.WHITE).addFilletedBox(sx * 1.15, 1.66, 4.78, 0.16, 0.56, 0.24, 0.04, 2, [0, sx * -0.35, 0]);
    matte.col(C.FRIT_BLACK).addBox(sx * 1.13, 1.66, 4.86, 0.055, 0.44, 0.09);
  }
  metal.col(C.CHROME).addFilletedBox(0, 1.96, 4.968, 0.46, 0.088, 0.04, 0.018, 2);
  paint.col(C.GOLD).addFilletedBox(0, 1.96, 4.988, 0.22, 0.046, 0.02, 0.01, 2);

  paint.col(C.WHITE).addFilletedBox(0, 0.79, 4.87, 2.48, 0.46, 0.34, 0.095, 3);
  // Lower bumper air-intake panel cleanly proud of bumper face (no z-fighting!)
  matte.col(C.TRIM_DARK).addFilletedBox(0, 0.80, 5.026, 1.08, 0.24, 0.05, 0.018, 2);
  metal.col(C.ALUMINIUM).addBox(0, 0.69, 5.042, 0.84, 0.025, 0.07);
  matte.col(C.TRIM_DARK).addFilletedBox(0, 0.49, 4.88, 2.28, 0.16, 0.15, 0.04, 2);
  metal.col(C.ALUMINIUM).addFilletedBox(0, 0.37, 4.91, 2.18, 0.08, 0.08, 0.02, 2);

  for (const sx of [-1, 1]) {
    matte.col(aoCol(C.FRIT_BLACK, 0.55)).addFilletedBox(sx * 0.94, 1.03, 4.90, 0.48, 0.04, 0.18, 0.012, 2);
    // Deep recessed headlamp bucket with black AO cavity, chrome bezel ring + corner DRL
    matte.col(aoCol(C.FRIT_BLACK, 0.4)).addFilletedBox(sx * 0.94, 0.81, 4.975, 0.52, 0.34, 0.12, 0.04, 2);
    matte.col(C.FRIT_BLACK).addFilletedBox(sx * 0.94, 0.81, 5.002, 0.48, 0.30, 0.09, 0.035, 2);
    metal.col(C.CHROME).addFilletedBox(sx * 0.94, 0.81, 5.012, 0.46, 0.28, 0.045, 0.03, 2);
    // Circular chrome bezel rings around twin projector lamps
    for (const [lx, lr] of [[sx * 0.85, 0.088], [sx * 1.02, 0.072]]) {
      const ring = [];
      for (let k = 0; k < 14; k++) {
        const a = (k / 14) * Math.PI * 2;
        ring.push([lx + Math.cos(a) * lr, 0.85 + Math.sin(a) * lr, 5.056]);
      }
      metal.col(C.CHROME).addTube(ring, 0.013, 0.013, 6, true, false);
      lampW.col(C.LAMP_WHITE).addLathe([[0, 0.01], [0.03, lr * 0.80], [0.050, lr * 0.66]], "z", lx, 0.85, 5.005, 16);
    }
    lampW.col(C.LAMP_WHITE).addFilletedBox(sx * 0.94, 0.935, 5.038, 0.40, 0.026, 0.020, 0.008, 2);
    lampA.col(C.LAMP_AMBER).addFilletedBox(sx * 0.94, 0.715, 5.028, 0.40, 0.066, 0.03, 0.014, 2);
    glass.col(aoCol(C.GLASS_CLEAR, 0.75)).addFilletedBox(sx * 0.94, 0.81, 5.048, 0.46, 0.28, 0.018, 0.028, 2);
    matte.col(C.FRIT_BLACK).addFilletedBox(sx * 0.84, 0.49, 4.93, 0.18, 0.12, 0.05, 0.015, 2);
    lampW.col(C.LAMP_WHITE).addLathe([[0, 0.01], [0.022, 0.046], [0.032, 0.038]], "z", sx * 0.84, 0.49, 4.94, 12);
    lampA.col(C.LAMP_AMBER).addFilletedBox(sx * 1.255, 1.46, 4.52, 0.035, 0.07, 0.14, 0.012, 2);
  }

  // 1g. External Side Mirror Housings, Japanese COE Loop Arms + Mandatory Taiwanese Blind-Spot Mirrors (照地鏡)!
  matte.col(C.TRIM_DARK).addTube([[-1.20, 2.88, 4.54], [-1.53, 2.86, 4.70], [-1.53, 2.60, 4.72]], 0.018, 0.018, 8, false, true);
  matte.col(C.TRIM_DARK).addTube([[-1.22, 1.96, 4.66], [-1.53, 1.90, 4.72], [-1.53, 2.02, 4.72]], 0.018, 0.018, 8, false, true);
  matte.col(C.TRIM_DARK).addTube([[-1.53, 1.94, 4.73], [-1.53, 2.76, 4.73]], 0.016, 0.016, 8, false, true);
  matte.col(C.TRIM_DARK).addFilletedBox(-1.53, 2.40, 4.755, 0.23, 0.46, 0.075, 0.028, 2, [0, 0.22, 0]);
  matte.col(C.TRIM_DARK).addFilletedBox(-1.53, 2.02, 4.755, 0.22, 0.22, 0.070, 0.026, 2, [0, 0.22, 0]);

  matte.col(C.TRIM_DARK).addTube([[1.18, 2.94, 4.50], [1.28, 2.92, 4.92], [1.30, 2.66, 5.02]], 0.018, 0.018, 8, false, true);
  matte.col(C.TRIM_DARK).addTube([[1.22, 2.00, 4.72], [1.30, 1.94, 5.00], [1.30, 2.02, 5.02]], 0.018, 0.018, 8, false, true);
  matte.col(C.TRIM_DARK).addTube([[1.30, 1.96, 5.03], [1.30, 2.76, 5.03]], 0.016, 0.016, 8, false, true);
  matte.col(C.TRIM_DARK).addFilletedBox(1.30, 2.40, 5.055, 0.23, 0.46, 0.075, 0.028, 2, [0, -0.36, 0]);
  matte.col(C.TRIM_DARK).addFilletedBox(1.30, 2.02, 5.055, 0.22, 0.22, 0.070, 0.026, 2, [0, -0.36, 0]);

  // Mandatory Taiwanese/Japanese FRONT convex blind-spot mirror (車前照地鏡) on curved gooseneck arm over windshield!
  metal.col(C.CHROME).addTube(
    [[0.78, 3.04, 4.56], [0.84, 3.12, 4.86], [0.64, 3.08, 5.14], [0.56, 2.98, 5.18]],
    0.015, 0.014, 8, false, true,
  );
  matte.col(C.TRIM_DARK).addLathe([[0, 0.01], [0.04, 0.115], [0.06, 0.125], [0.07, 0.115]], "y", 0.56, 2.92, 5.18, 16);
  metal.col(C.CHROME).addLathe([[0, 0.005], [0.015, 0.105]], "y", 0.56, 2.91, 5.18, 16);

  // Mandatory Taiwanese/Japanese PASSENGER-SIDE kerb under-mirror (車側照地鏡) angled down over right front wheel!
  metal.col(C.CHROME).addTube(
    [[1.18, 2.98, 4.24], [1.44, 2.98, 4.26], [1.48, 2.86, 4.28]],
    0.014, 0.013, 8, false, true,
  );
  matte.col(C.TRIM_DARK).addFilletedBox(1.48, 2.82, 4.28, 0.22, 0.08, 0.26, 0.03, 2, [0.32, 0, -0.45]);
  metal.col(C.CHROME).addFilletedBox(1.47, 2.78, 4.28, 0.18, 0.02, 0.22, 0.008, 2);

  // ---------------- NODE 2: TractorChassis (3 primitives total!) ----------------
  const ch = makeBucketMap(idx);
  const chMetal = ch.get("TruckMetallic");
  const chMatte = ch.get("TruckMatte");
  const chLampR = ch.get("TruckLampRed");

  // 6x4 C-channel ladder frame rails, crossmembers, differentials & fifth wheel
  for (const sx of [-0.43, 0.43]) {
    chMetal.col(C.CHASSIS_DARK).addBox(sx, 0.88, 1.44, 0.11, 0.28, 6.56);
    chMetal.col(C.CHASSIS_DARK).addBox(sx, 1.02, 1.44, 0.15, 0.04, 6.56);
    chMetal.col(C.CHASSIS_DARK).addBox(sx, 0.74, 1.44, 0.15, 0.04, 6.56);
  }
  for (const cz of [-1.76, -0.62, 0.50, 1.65, 2.75, 3.90]) chMetal.col(C.CHASSIS_DARK).addBox(0, 0.88, cz, 0.84, 0.20, 0.16);
  for (const az of [0.75, -0.62]) {
    chMetal.col(C.CHASSIS_DARK).addLathe([[-0.92, 0.08], [0.92, 0.08]], "x", 0, 0.525, az, 10);
    chMetal.col(C.CHASSIS_DARK).addFilletedBox(0, 0.53, az, 0.42, 0.34, 0.36, 0.08, 2);
  }
  chMetal.col(C.ALUMINIUM).addFilletedBox(0, 1.12, 1.96, 1.72, 0.06, 1.18, 0.015, 2);

  // Fifth-wheel saddle at exact z = +0.50, top y = 1.28
  chMetal.col(C.CHASSIS_DARK).addLathe([[0, 0.46], [0.06, 0.46], [0.10, 0.42], [0.12, 0.20]], "y", 0, 1.16, 0.50, 20);
  chMetal.col(C.CHASSIS_DARK).addFilletedBox(0, 1.11, 0.34, 0.78, 0.18, 0.62, 0.04, 2);
  // Chamfered brushed-steel fifth-wheel coupler plate, twin locking jaws, grease ring & release handle
  chMetal.col(C.ALUMINIUM).addFilletedBox(0, 1.245, 0.50, 0.96, 0.075, 0.90, 0.030, 2);
  chMetal.col(aoCol(C.CHASSIS_DARK, 0.6)).addLathe([[0, 0.14], [0.02, 0.16], [0.045, 0.14]], "y", 0, 1.285, 0.50, 18);
  chMetal.col(C.CHROME).addFilletedBox(-0.18, 1.315, 0.50, 0.30, 0.045, 0.26, 0.014, 2);
  chMetal.col(C.CHROME).addFilletedBox(0.18, 1.315, 0.50, 0.30, 0.045, 0.26, 0.014, 2);
  chMetal.col(C.CHROME).addTube([[0.42, 1.15, 0.48], [0.88, 1.15, 0.40], [0.96, 1.15, 0.32]], 0.018, 0.018, 8, false, true);
  chMetal.col(C.ALUMINIUM).addTube([[0.46, 1.27, 0.82], [0.76, 1.27, 0.96], [0.82, 1.24, 1.06]], 0.016, 0.016, 8, false, true);

  // 400 L Strapped Brushed Aluminium Fuel Tank (+X) + Battery Box
  chMetal.col(C.ALUMINIUM).addLathe(
    [[-0.72, 0.02], [-0.70, 0.18], [-0.64, 0.27], [-0.56, 0.295], [0.56, 0.295], [0.64, 0.27], [0.70, 0.18], [0.72, 0.02]],
    "z", 0.94, 0.82, 1.98, 20,
  );
  for (const sz of [1.56, 2.40]) chMetal.col(C.CHASSIS_DARK).addLathe([[-0.035, 0.305], [0.035, 0.305]], "z", 0.94, 0.82, sz, 20);
  chMetal.col(C.CHROME).addLathe([[0, 0.048], [0.07, 0.048], [0.09, 0.056]], "y", 0.94, 1.11, 1.50, 12);
  chMetal.col(C.ALUMINIUM).addBox(0.96, 1.13, 1.98, 0.40, 0.03, 0.72);
  chMatte.col(C.TRIM_DARK).addFilletedBox(0.98, 0.74, 2.94, 0.46, 0.48, 0.58, 0.04, 2);

  // Low Horizontal DPF / Muffler Drum (-X) + Twin Air Tanks
  chMetal.col(C.ALUMINIUM).addLathe([[-0.66, 0.02], [-0.62, 0.20], [0.62, 0.20], [0.66, 0.02]], "z", -0.94, 0.66, 2.18, 16);
  chMatte.col(C.TRIM_DARK).addFilletedBox(-0.96, 0.70, 3.00, 0.44, 0.42, 0.38, 0.04, 2);
  chMetal.col(C.CHROME).addTube([[-0.94, 0.62, 1.52], [-0.96, 0.44, 1.38], [-0.96, 0.30, 1.28]], 0.052, 0.052, 10, false, true);
  chMetal.col(C.CHASSIS_DARK).addLathe([[-0.56, 0.14], [0.56, 0.14]], "x", 0, 0.68, 1.55, 12);
  chMetal.col(C.CHASSIS_DARK).addLathe([[-0.50, 0.13], [0.50, 0.13]], "x", 0, 0.68, 0.08, 12);

  // Bogie curved mudguards, mudflaps, side guards, rear lamp bar & underrun
  for (const sx of [-1, 1]) {
    chMetal.col(C.ALUMINIUM).addBox(sx * 1.24, 0.62, 2.02, 0.04, 0.07, 1.48);
    chMetal.col(C.ALUMINIUM).addBox(sx * 1.24, 0.44, 2.02, 0.04, 0.07, 1.48);
    const mgGrid = [];
    for (const [mz, my] of [[1.36, 0.82], [1.22, 1.06], [0.96, 1.15], [0.50, 1.15], [0.06, 1.12], [-0.36, 1.15], [-0.84, 1.15], [-1.14, 1.04], [-1.26, 0.78]]) {
      mgGrid.push([[sx * 0.68, my, mz], [sx * 0.96, my + 0.02, mz], [sx * 1.24, my, mz]]);
    }
    chMatte.col(C.RUBBER).addSmoothGrid(mgGrid, { outwardHint: [0, 1, 0] });
    chMatte.col(C.RUBBER).addBox(sx * 0.96, 0.44, -1.28, 0.56, 0.62, 0.04);
    // Recessed dark tail-lamp bezel housing with chrome surround & glowing red/amber lenses
    chMatte.col(aoCol(C.TRIM_DARK, 0.5)).addFilletedBox(sx * 0.88, 0.86, -1.845, 0.58, 0.26, 0.10, 0.035, 2);
    chMatte.col(C.TRIM_DARK).addFilletedBox(sx * 0.88, 0.86, -1.88, 0.52, 0.20, 0.07, 0.02, 2);
    chMetal.col(C.CHROME).addFilletedBox(sx * 0.88, 0.86, -1.905, 0.54, 0.22, 0.045, 0.018, 2);
    chLampR.col(C.LAMP_RED).addFilletedBox(sx * 0.88 - 0.11, 0.86, -1.928, 0.24, 0.13, 0.028, 0.012, 2);
    chLampR.col(C.LAMP_AMBER).addFilletedBox(sx * 0.88 + 0.11, 0.86, -1.928, 0.14, 0.13, 0.028, 0.012, 2);
  }
  chMetal.col(C.CHASSIS_DARK).addFilletedBox(0, 0.86, -1.82, 2.28, 0.28, 0.08, 0.02, 2);
  chMetal.col(C.ALUMINIUM).addFilletedBox(0, 0.48, -1.85, 2.22, 0.12, 0.08, 0.02, 2);

  // ---------------- NODES 3 & 4: Rigged Windshield Wipers (parked cleanly horizontal at rest!) ----------------
  const buildWiper = () => {
    const b = new PrimBuilder();
    // Phase-5b 3-arm wiper: hub + three fan struts carrying the blade at
    // quarter/half/three-quarter points (no blade droop mid-sweep), parked
    // neatly horizontal along the lower windshield cowl; sweeps UP (+Z rot)!
    b.col(C.TRIM_DARK).addTube([[0, 0, 0], [0.10, 0.045, -0.014]], 0.013, 0.010, 6, false, true);
    for (const bx of [0.24, 0.44, 0.64]) {
      b.col(C.TRIM_DARK).addTube([[0.10, 0.045, -0.016], [bx, 0.068, -0.021]], 0.0075, 0.006, 6, false, true);
    }
    b.col(C.RUBBER).addTube([[0.16, 0.070, -0.022], [0.44, 0.074, -0.023], [0.72, 0.068, -0.020]], 0.010, 0.015, 6, false, true);
    return [{ builder: b, materialIndex: idx.TruckMatte }];
  };

  // ---------------- NODES 5 & 6: Universal 22.5" Deep-Dished Wheel Prototypes (Clean Highway Profile + Subtle Shoulder Sipes!) ----------------
  const wheelTire = new PrimBuilder();
  wheelTire.col(C.RUBBER).addLathe([
    [-0.144, 0.290], [-0.152, 0.355], [-0.150, 0.435], [-0.130, 0.495],
    [-0.106, 0.522], [-0.078, 0.525], [-0.068, 0.514], [-0.056, 0.525],
    [-0.012, 0.525], [ 0.000, 0.514], [ 0.012, 0.525],
    [ 0.056, 0.525], [ 0.068, 0.514], [ 0.078, 0.525], [ 0.106, 0.522],
    [ 0.130, 0.495], [ 0.150, 0.435], [ 0.152, 0.355], [ 0.144, 0.290],
  ], "x", 0, 0, 0, 36);
  // Subtle flush shoulder rib accents seated INSIDE the 0.525 highway tyre contour (never cogwheel spikes!)
  for (let ti = 0; ti < 24; ti++) {
    const a = (ti / 24) * Math.PI * 2;
    const cy = Math.cos(a) * 0.488;
    const cz = Math.sin(a) * 0.488;
    for (const sx of [-0.126, 0.126]) {
      wheelTire.col(aoCol(C.RUBBER, 0.78)).addBox(sx, cy, cz, 0.018, 0.022, 0.028);
    }
  }

  const wheelRim = new PrimBuilder();
  wheelRim.col(C.CHROME).addLathe([
    [-0.135, 0.294], [-0.135, 0.262], [-0.03, 0.248], [0.08, 0.260],
    [0.140, 0.296], [0.150, 0.280], [0.130, 0.252], [0.042, 0.208],
    [0.052, 0.130], [0.122, 0.116], [0.138, 0.090], [0.140, 0.005],
  ], "x", 0, 0, 0, 24);
  // Deep-dished chrome hub ring, center cap & 10 cylindrical lug nuts
  wheelRim.col(C.ALUMINIUM).addLathe([
    [0.108, 0.095], [0.132, 0.106], [0.154, 0.100], [0.158, 0.082], [0.140, 0.068], [0.118, 0.058],
  ], "x", 0, 0, 0, 24);
  wheelRim.col(C.CHROME).addLathe([
    [0.138, 0.052], [0.158, 0.050], [0.168, 0.034], [0.170, 0.010], [0.142, 0.010],
  ], "x", 0, 0, 0, 20);
  for (let li = 0; li < 10; li++) {
    const a = (li / 10) * Math.PI * 2;
    const ly = Math.cos(a) * 0.168;
    const lz = Math.sin(a) * 0.168;
    wheelRim.col(C.CHROME).addLathe([[0.088, 0.016], [0.112, 0.016], [0.126, 0.014], [0.132, 0.010]], "x", 0, ly, lz, 8);
    wheelRim.col(C.ALUMINIUM).addLathe([[0.132, 0.010], [0.142, 0.010]], "x", 0, ly, lz, 8);
  }

  const res = buildMultiNodeGlb("CoeTractor6x4", materials, [
    { name: "TractorCab", primitives: cab.toPrimitives(), extras: {
      phase12Craft: { chamfered: true, weightedNormals: true, vertexAO: true, headlampBezels: 2, roofDeflectorChamfer: true, wheelArchFlare: true },
    } },
    { name: "TractorChassis", primitives: ch.toPrimitives(), extras: {
      phase12Craft: { chamfered: true, weightedNormals: true, vertexAO: true, fifthWheelPlate: true, taillampBezels: 2 },
    } },
    { name: "WiperLeft", primitives: buildWiper() },
    { name: "WiperRight", primitives: buildWiper() },
    { name: "WiperCenter", primitives: buildWiper() },
    { name: "WheelTire", primitives: [{ builder: wheelTire, materialIndex: idx.TruckMatte }] },
    { name: "WheelRim", primitives: [{ builder: wheelRim, materialIndex: idx.TruckMetallic }], extras: {
      phase12Craft: { hubRing: true, lugNutCount: 10, chamfered: true },
    } },
  ]);

  const outPath = resolve(OUT_DIR, "coe-tractor.glb");
  writeFileSync(outPath, res.buffer);
  console.log(`Generated ${outPath} (${(res.buffer.length / 1024).toFixed(1)} KB, ${res.triangles} tris, ${res.primitives} prims)`);
}

// ===========================================================================
// ASSET 2: public/models/coe-cab-interior.glb (4 primitives total!)
// ===========================================================================
function generateCabInterior() {
  const { materials, idx } = makePalette([
    "TruckMatte",
    "TruckMetallic",
    "TruckClearcoatPaint",
  ]);

  // ---------------- NODE 1: CabInteriorStatic (2 primitives: Matte + Metallic!) ----------------
  const st = makeBucketMap(idx);
  const matte = st.get("TruckMatte");
  const metal = st.get("TruckMetallic");

  // Wrap-around bevelled multi-tier Japanese COE dashboard with baked interior Ambient Occlusion!
  matte.col(aoCol(C.DASH_MID, 0.96)).addFilletedBox(0, 1.99, 4.45, 2.24, 0.13, 0.64, 0.055, 3);
  matte.col(aoCol(C.DASH, 0.72)).addFilletedBox(0, 1.83, 4.41, 2.22, 0.24, 0.50, 0.045, 3);
  matte.col(aoCol(C.DASH, 0.40)).addFilletedBox(0, 1.59, 4.38, 2.20, 0.28, 0.44, 0.04, 2);
  metal.col(aoCol(C.ALUMINIUM, 0.85)).addFilletedBox(0.55, 1.94, 4.14, 0.92, 0.024, 0.028, 0.01, 2);

  // Sculpted rounded Instrument Cluster Binnacle hood (deep AO inside gauge recess!)
  matte.col(aoCol(C.DASH_MID, 0.94)).addFilletedBox(-0.62, 2.21, 4.44, 0.66, 0.046, 0.28, 0.022, 3);
  matte.col(aoCol(C.DASH, 0.72)).addFilletedBox(-0.93, 2.09, 4.44, 0.050, 0.24, 0.28, 0.022, 3);
  matte.col(aoCol(C.DASH, 0.72)).addFilletedBox(-0.31, 2.09, 4.44, 0.050, 0.24, 0.28, 0.022, 3);
  matte.col(aoCol(C.TRIM_DARK, 0.34)).addBox(-0.62, 2.07, 4.50, 0.60, 0.24, 0.04);

  // Elevated Angled Center Satnav Console framing the Live Embedded In-Dash GPS (kept flush at exact (0.00, 2.21, 4.32)!)
  matte.col(aoCol(C.DASH_MID, 0.76)).addFilletedBox(0.02, 2.04, 4.44, 0.52, 0.44, 0.24, 0.035, 3, [0, -0.32, 0]);
  metal.col(aoCol(C.ALUMINIUM, 0.84)).addFilletedBox(0.00, 2.21, 4.32, 0.45, 0.27, 0.025, 0.014, 2, [0, -0.32, 0]);
  for (const vx of [-0.08, 0.04, 0.16]) metal.col(aoCol(C.CHROME, 0.80)).addLathe([[0, 0.022], [0.025, 0.020]], "z", vx, 1.90, 4.28, 12);
  matte.col(C.RED_ACCENT).addFilletedBox(0.24, 1.92, 4.29, 0.042, 0.036, 0.024, 0.008, 1);

  // Passenger dash glovebox + louvered AC air-vent trim rings + dark recessed vent cores
  matte.col(aoCol(C.DASH, 0.62)).addFilletedBox(0.70, 1.84, 4.34, 0.68, 0.26, 0.22, 0.035, 2);
  metal.col(C.CHROME).addBox(0.58, 1.90, 4.22, 0.14, 0.024, 0.02);
  for (const vx of [-1.04, -0.22, 0.96]) {
    metal.col(aoCol(C.ALUMINIUM, 0.78)).addFilletedBox(vx, 1.95, 4.22, 0.13, 0.11, 0.04, 0.015, 2);
    matte.col(aoCol(C.FRIT_BLACK, 0.40)).addBox(vx, 1.95, 4.205, 0.10, 0.08, 0.022);
  }

  // Center doghouse console & pneumatic parking/trailer air-brake valves (deep floor AO!)
  matte.col(aoCol(C.DASH, 0.42)).addFilletedBox(0, 1.44, 3.68, 0.48, 0.34, 1.08, 0.05, 2);
  matte.col(C.RED_ACCENT).addLathe([[0, 0.026], [0.04, 0.024]], "y", -0.14, 1.62, 3.96, 10);
  metal.col(C.GOLD).addLathe([[0, 0.026], [0.04, 0.024]], "y", -0.04, 1.62, 3.96, 10);

  // Deeply shadowed Footwell (AO 0.26!) + pedals + sculpted steering column + chunky dual stalks!
  matte.col(aoCol(C.TRIM_DARK, 0.26)).addBox(0, 1.24, 3.74, 2.22, 0.05, 1.88);
  metal.col(aoCol(C.ALUMINIUM, 0.44)).addFilletedBox(-0.46, 1.38, 4.44, 0.065, 0.18, 0.03, 0.01, 1, [-0.55, 0, 0]);
  metal.col(aoCol(C.ALUMINIUM, 0.44)).addFilletedBox(-0.62, 1.42, 4.42, 0.11, 0.13, 0.03, 0.01, 1, [-0.50, 0, 0]);
  matte.col(aoCol(C.TRIM_DARK, 0.56)).addLathe([[0, 0.058], [0.46, 0.072]], "z", -0.62, 1.90, 4.02, 14);
  // Left indicator/headlight stalk + Right wiper/exhaust-brake retarder stalk with chrome collar tips!
  matte.col(C.TRIM_DARK).addTube([[-0.65, 1.94, 4.06], [-0.84, 2.00, 4.04], [-0.89, 2.01, 4.03]], 0.013, 0.016, 8, false, true);
  metal.col(C.CHROME).addLathe([[0, 0.017], [0.018, 0.017]], "x", -0.84, 2.00, 4.04, 10);
  matte.col(C.TRIM_DARK).addTube([[-0.59, 1.94, 4.06], [-0.40, 2.00, 4.04], [-0.35, 2.01, 4.03]], 0.013, 0.016, 8, false, true);
  metal.col(C.CHROME).addLathe([[0, 0.017], [0.018, 0.017]], "x", -0.40, 2.00, 4.04, 10);

  // Interior A-pillar grab handles, vertical-AO door panels, armrests, sun visors, headliner
  for (const sx of [-1, 1]) {
    metal.col(aoCol(C.ALUMINIUM, 0.82)).addTube(
      [[sx * 1.12, 2.20, 4.62], [sx * 1.07, 2.24, 4.58], [sx * 1.06, 2.66, 4.49], [sx * 1.11, 2.70, 4.53]],
      0.016, 0.016, 8, false, true,
    );
    matte.col(aoCol(C.DASH, 0.42)).addFilletedBox(sx * 1.15, 1.56, 3.96, 0.08, 0.56, 1.24, 0.025, 2);
    matte.col(aoCol(C.DASH_MID, 0.78)).addFilletedBox(sx * 1.15, 1.94, 3.96, 0.08, 0.24, 1.24, 0.025, 2);
    matte.col(aoCol(C.CLOTH, 0.72)).addFilletedBox(sx * 1.10, 1.78, 3.92, 0.09, 0.10, 0.72, 0.025, 2);
    metal.col(C.CHROME).addBox(sx * 1.11, 1.92, 4.24, 0.025, 0.035, 0.14);
    matte.col(aoCol(C.HEADLINER, 0.76)).addFilletedBox(sx * 0.56, 2.94, 4.44, 0.76, 0.14, 0.03, 0.015, 2, [0.35, 0, 0]);
  }
  matte.col(aoCol(C.HEADLINER, 0.72)).addFilletedBox(0, 3.06, 3.64, 2.18, 0.06, 1.84, 0.03, 2);
  matte.col(aoCol(C.DASH_MID, 0.52)).addFilletedBox(0, 2.96, 4.18, 2.02, 0.18, 0.44, 0.03, 2);
  matte.col(aoCol(C.CLOTH, 0.56)).addFilletedBox(0, 2.14, 2.80, 2.22, 1.76, 0.08, 0.03, 2);

  // Sculpted Air-Ride LHD Driver & Passenger Seats (shaded lower pedestal AO!)
  for (const sx of [-0.62, 0.62]) {
    matte.col(aoCol(C.TRIM_DARK, 0.34)).addFilletedBox(sx, 1.44, 3.44, 0.42, 0.38, 0.44, 0.04, 2);
    matte.col(aoCol(C.CLOTH, 0.66)).addFilletedBox(sx, 1.70, 3.48, 0.54, 0.14, 0.52, 0.05, 2);
    matte.col(aoCol(C.CLOTH, 0.80)).addFilletedBox(sx, 2.16, 3.16, 0.52, 0.78, 0.15, 0.055, 2, [-0.14, 0, 0]);
    for (const bx of [-0.24, 0.24]) matte.col(aoCol(C.DASH, 0.72)).addFilletedBox(sx + bx, 2.14, 3.21, 0.09, 0.62, 0.12, 0.035, 2, [-0.14, 0, 0]);
    matte.col(aoCol(C.CLOTH, 0.86)).addFilletedBox(sx, 2.66, 3.09, 0.28, 0.24, 0.12, 0.05, 2, [-0.10, 0, 0]);
  }

  // ---------------- NODE 2: SteeringWheel (1 primitive!) ----------------
  const sw = new PrimBuilder();
  const rimPts = [];
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    rimPts.push([Math.cos(a) * 0.215, Math.sin(a) * 0.215, 0]);
  }
  sw.col(C.TRIM_DARK).addTube(rimPts, 0.022, 0.020, 10, true, false);
  sw.col(C.DASH).addFilletedBox(0, -0.01, -0.02, 0.16, 0.13, 0.055, 0.028, 2);
  sw.col(C.CHROME).addFilletedBox(0, -0.005, -0.05, 0.068, 0.024, 0.01, 0.005, 1);
  sw.col(C.ALUMINIUM).addTube([[-0.20, -0.02, 0], [-0.07, -0.02, -0.02]], 0.018, 0.014, 8, false, true);
  sw.col(C.ALUMINIUM).addTube([[0.20, -0.02, 0], [0.07, -0.02, -0.02]], 0.018, 0.014, 8, false, true);
  sw.col(C.ALUMINIUM).addTube([[-0.08, -0.20, 0], [-0.04, -0.06, -0.02]], 0.016, 0.013, 8, false, true);
  sw.col(C.ALUMINIUM).addTube([[0.08, -0.20, 0], [0.04, -0.06, -0.02]], 0.016, 0.013, 8, false, true);
  sw.col(C.RED_ACCENT).addFilletedBox(0, 0.215, 0, 0.026, 0.046, 0.044, 0.008, 1);

  // ---------------- NODE 3: CharmAmulet (1 primitive! Taiwan Mazu 平安符) ----------------
  const chm = new PrimBuilder();
  chm.col(C.GOLD).addTube([[0, 0, 0], [0, -0.105, 0]], 0.0038, 0.0038, 6, false, true);
  chm.col(C.RED_ACCENT).addFilletedBox(0, -0.148, 0, 0.058, 0.076, 0.018, 0.008, 2);
  chm.col(C.GOLD).addFilletedBox(0, -0.148, 0, 0.036, 0.046, 0.022, 0.004, 1);
  chm.col(C.GOLD).addLathe([[0, 0.009], [-0.012, 0.010]], "y", 0, -0.188, 0, 8);
  chm.col(C.RED_ACCENT).addLathe([[0, 0.006], [-0.044, 0.012], [-0.050, 0.003]], "y", 0, -0.198, 0, 8);

  const res = buildMultiNodeGlb("CoeCabInteriorLHD", materials, [
    { name: "CabInteriorStatic", primitives: st.toPrimitives() },
    { name: "SteeringWheel", primitives: [{ builder: sw, materialIndex: idx.TruckMatte }] },
    { name: "CharmAmulet", primitives: [{ builder: chm, materialIndex: idx.TruckClearcoatPaint }] },
  ]);

  const outPath = resolve(OUT_DIR, "coe-cab-interior.glb");
  writeFileSync(outPath, res.buffer);
  console.log(`Generated ${outPath} (${(res.buffer.length / 1024).toFixed(1)} KB, ${res.triangles} tris, ${res.primitives} prims)`);
}

// ===========================================================================
// SHARED TRAILER UNDERCARRIAGE & LANDING GEAR (3 core PBR buckets + 1 lamp)
// ===========================================================================
function addCommonTrailerChassis(bMap, opts = {}) {
  const metal = bMap.get("TruckMetallic");
  const matte = bMap.get("TruckMatte");
  const lampR = bMap.get("TruckLampRed");
  const lampA = bMap.get("TruckLampAmber");

  const deckY = opts.deckY ?? 1.26;
  for (const sx of [-0.52, 0.52]) metal.col(C.CHASSIS_DARK).addBox(sx, deckY - 0.24, -5.65, 0.12, 0.26, 12.50);
  metal.col(C.CHASSIS_DARK).addFilletedBox(0, 1.29, -0.15, 1.80, 0.10, 1.80, 0.02, 2);
  metal.col(C.CHASSIS_DARK).addLathe([[0, 0.06], [0.22, 0.06]], "y", 0, 1.05, 0, 12);

  for (const az of [-6.10, -7.40, -8.70]) {
    metal.col(C.CHASSIS_DARK).addLathe([[-1.04, 0.068], [1.04, 0.068]], "x", 0, 0.525, az, 10);
    for (const sx of [-0.52, 0.52]) matte.col(C.RUBBER).addLathe([[0, 0.13], [0.24, 0.13]], "y", sx, 0.64, az - 0.18, 10);
  }
  for (const sx of [-0.76, 0.76]) metal.col(C.CHASSIS_DARK).addBox(sx, 0.78, -1.60, 0.15, 0.72, 0.15);
  metal.col(C.ALUMINIUM).addLathe([[-0.76, 0.04], [0.76, 0.04]], "x", 0, 0.74, -1.60, 8);
  matte.col(C.RUBBER).addLathe([[-0.13, 0.30], [-0.13, 0.48], [0.13, 0.48], [0.13, 0.30]], "y", 0, 0.56, -4.35, 16);

  for (const sx of [-1, 1]) {
    metal.col(C.ALUMINIUM).addBox(sx * 1.24, 0.80, -3.85, 0.05, 0.08, 3.80);
    metal.col(C.ALUMINIUM).addBox(sx * 1.24, 0.54, -3.85, 0.05, 0.08, 3.80);
    for (const pz of [-2.25, -3.85, -5.45]) metal.col(C.CHASSIS_DARK).addBox(sx * 1.21, 0.72, pz, 0.06, 0.48, 0.06);
    matte.col(C.RUBBER).addFilletedBox(sx * 1.05, 1.12, -7.40, 0.58, 0.07, 4.10, 0.02, 2);
    matte.col(C.RUBBER).addBox(sx * 1.05, 0.48, -9.48, 0.60, 0.58, 0.04);
    for (const mz of [-2.2, -5.4, -8.6, -11.4]) lampA.col(C.LAMP_AMBER).addFilletedBox(sx * 1.28, deckY - 0.02, mz, 0.035, 0.065, 0.14, 0.01, 1);
    matte.col(C.TRIM_DARK).addFilletedBox(sx * 0.96, 1.08, -12.02, 0.58, 0.20, 0.08, 0.015, 2);
    lampR.col(C.LAMP_RED).addBox(sx * 0.96 - 0.14, 1.08, -12.065, 0.24, 0.13, 0.025);
    lampA.col(C.LAMP_AMBER).addBox(sx * 0.96 + 0.08, 1.08, -12.065, 0.14, 0.13, 0.025);
  }
  metal.col(C.CHASSIS_DARK).addFilletedBox(0, 1.08, -11.98, 2.44, 0.26, 0.10, 0.02, 2);
  metal.col(C.ALUMINIUM).addFilletedBox(0, 0.58, -12.00, 2.38, 0.14, 0.09, 0.02, 2);
  for (const sx of [-0.78, 0.78]) metal.col(C.CHASSIS_DARK).addBox(sx, 0.80, -11.82, 0.09, 0.44, 0.09);
}

function buildLandingGearNode(idx) {
  const b = new PrimBuilder();
  for (const sx of [-0.76, 0.76]) {
    b.col(C.ALUMINIUM).addBox(sx, 0.30, -1.60, 0.10, 0.52, 0.10);
    b.col(C.CHASSIS_DARK).addFilletedBox(sx, 0.045, -1.60, 0.36, 0.08, 0.34, 0.015, 1);
  }
  return [{ builder: b, materialIndex: idx.TruckMetallic }];
}

// ===========================================================================
// ASSET 3: public/models/trailer-reefer.glb (6 primitives total!)
// ===========================================================================
function generateTrailerReefer() {
  const { materials, idx } = makePalette([
    "TruckClearcoatPaint", "TruckMetallic", "TruckMatte", "TruckLampRed", "TruckLampAmber",
  ]);
  const b = makeBucketMap(idx);
  addCommonTrailerChassis(b, { deckY: 1.32 });

  const paint = b.get("TruckClearcoatPaint");
  const metal = b.get("TruckMetallic");
  const matte = b.get("TruckMatte");

  paint.col(C.WHITE).addFilletedBox(0, 2.65, -5.66, 2.54, 2.66, 12.66, 0.06, 2);
  for (const sx of [-1, 1]) {
    paint.col(C.EMERALD).addBox(sx * 1.276, 1.66, -5.66, 0.02, 0.44, 12.38);
    paint.col(C.GOLD).addBox(sx * 1.278, 1.90, -5.66, 0.02, 0.05, 12.38);
    metal.col(C.ALUMINIUM).addFilletedBox(sx * 1.275, 3.92, -5.66, 0.06, 0.12, 12.60, 0.015, 1);
    metal.col(C.ALUMINIUM).addFilletedBox(sx * 1.275, 1.36, -5.66, 0.06, 0.14, 12.60, 0.015, 1);
    for (let pz = -0.2; pz >= -11.2; pz -= 1.38) metal.col(C.ALUMINIUM).addBox(sx * 1.274, 2.65, pz, 0.015, 2.48, 0.04);
  }
  // Nose-mounted sculpted Thermo-King-style reefer refrigeration unit
  paint.col(C.WHITE).addFilletedBox(0, 3.24, 0.88, 1.68, 1.26, 0.44, 0.09, 2);
  paint.col(C.EMERALD).addFilletedBox(0, 3.68, 1.07, 1.48, 0.24, 0.08, 0.03, 2);
  matte.col(C.TRIM_DARK).addFilletedBox(0, 3.16, 1.09, 1.36, 0.68, 0.05, 0.02, 2);
  for (let ly = 2.90; ly <= 3.42; ly += 0.10) metal.col(C.ALUMINIUM).addBox(0, ly, 1.12, 1.26, 0.035, 0.02);

  // Rear double doors + stainless lock rods + upper red markers
  matte.col(C.TRIM_DARK).addBox(0, 2.64, -12.00, 0.04, 2.52, 0.03);
  for (const lx of [-0.66, -0.24, 0.24, 0.66]) {
    metal.col(C.CHROME).addLathe([[0, 0.018], [2.42, 0.018]], "y", lx, 1.42, -12.03, 8);
    metal.col(C.CHROME).addBox(lx + 0.06, 2.12, -12.05, 0.16, 0.04, 0.03);
    metal.col(C.ALUMINIUM).addBox(lx, 3.82, -12.02, 0.08, 0.10, 0.05);
    metal.col(C.ALUMINIUM).addBox(lx, 1.44, -12.02, 0.08, 0.10, 0.05);
  }
  for (const sx of [-1.14, 1.14]) b.get("TruckLampRed").col(C.LAMP_RED).addBox(sx, 3.90, -12.01, 0.14, 0.06, 0.03);

  const res = buildMultiNodeGlb("TrailerReefer40ft", materials, [
    { name: "TrailerBody", primitives: b.toPrimitives() },
    { name: "TrailerLandingGear", primitives: buildLandingGearNode(idx) },
  ]);
  const outPath = resolve(OUT_DIR, "trailer-reefer.glb");
  writeFileSync(outPath, res.buffer);
  console.log(`Generated ${outPath} (${(res.buffer.length / 1024).toFixed(1)} KB, ${res.triangles} tris, ${res.primitives} prims)`);
}

// ===========================================================================
// ASSET 4: public/models/trailer-container.glb (6 primitives total!)
// ===========================================================================
function generateTrailerContainer() {
  const { materials, idx } = makePalette([
    "TruckClearcoatPaint", "TruckMetallic", "TruckMatte", "TruckLampRed", "TruckLampAmber",
  ]);
  const b = makeBucketMap(idx);
  addCommonTrailerChassis(b, { deckY: 1.30 });

  const paint = b.get("TruckClearcoatPaint");
  const metal = b.get("TruckMetallic");

  // Gooseneck twist-lock outrigger bolsters
  for (const bz of [0.36, -5.68, -11.72]) metal.col(C.CHASSIS_DARK).addFilletedBox(0, 1.24, bz, 2.48, 0.18, 0.28, 0.02, 1);

  const zFront = 0.42, zRear = -11.77, yBot = 1.36, yTop = 4.00;
  const zMid = (zFront + zRear) * 0.5, yMid = (yBot + yTop) * 0.5;
  paint.col(C.CONTAINER_DK).addBox(0, yMid, zMid, 2.30, yTop - yBot - 0.10, zFront - zRear - 0.10);
  for (let i = 0; i < 44; i++) {
    const rz = zRear + 0.30 + i * ((zFront - zRear - 0.60) / 43);
    for (const sx of [-1, 1]) {
      paint.col(C.CONTAINER).addBox(sx * 1.195, yMid + 0.08, rz, 0.075, 2.18, 0.13);
      paint.col(C.GRIME_DARK).addBox(sx * 1.196, yBot + 0.22, rz, 0.076, 0.22, 0.13);
    }
  }
  for (let i = 0; i < 28; i++) {
    const rz = zRear + 0.38 + i * ((zFront - zRear - 0.76) / 27);
    paint.col(C.CONTAINER).addBox(0, yTop - 0.015, rz, 2.22, 0.045, 0.18);
  }
  for (const sx of [-1.14, 1.14]) {
    metal.col(C.CHASSIS_DARK).addBox(sx, yBot + 0.07, zMid, 0.17, 0.16, zFront - zRear);
    metal.col(C.CHASSIS_DARK).addBox(sx, yTop - 0.07, zMid, 0.17, 0.16, zFront - zRear);
    for (const sz of [zFront - 0.08, zRear + 0.08]) {
      metal.col(C.CHASSIS_DARK).addBox(sx, yMid, sz, 0.20, yTop - yBot, 0.20);
      metal.col(C.ALUMINIUM).addFilletedBox(sx * 1.03, yBot + 0.09, sz, 0.24, 0.20, 0.24, 0.02, 1);
      metal.col(C.ALUMINIUM).addFilletedBox(sx * 1.03, yTop - 0.09, sz, 0.24, 0.20, 0.24, 0.02, 1);
      b.get("TruckMatte").col(C.FRIT_BLACK).addBox(sx * 1.14, yBot + 0.09, sz, 0.04, 0.08, 0.11);
      b.get("TruckMatte").col(C.FRIT_BLACK).addBox(sx * 1.14, yTop - 0.09, sz, 0.04, 0.08, 0.11);
    }
  }
  b.get("TruckMatte").col(C.FRIT_BLACK).addBox(0, yMid, zRear - 0.02, 0.04, 2.42, 0.03);
  for (const lx of [-0.66, -0.24, 0.24, 0.66]) {
    metal.col(C.CHROME).addLathe([[0, 0.020], [2.42, 0.020]], "y", lx, yBot + 0.12, zRear - 0.055, 8);
    metal.col(C.CHROME).addBox(lx + 0.06, 2.15, zRear - 0.075, 0.18, 0.045, 0.035);
    metal.col(C.CHASSIS_DARK).addBox(lx, yTop - 0.16, zRear - 0.04, 0.09, 0.11, 0.06);
    metal.col(C.CHASSIS_DARK).addBox(lx, yBot + 0.16, zRear - 0.04, 0.09, 0.11, 0.06);
  }
  for (const sx of [-1.12, 1.12]) {
    for (const hy of [1.65, 2.28, 2.95, 3.62]) {
      metal.col(C.CHASSIS_DARK).addFilletedBox(sx, hy, zRear - 0.03, 0.14, 0.09, 0.07, 0.01, 1);
    }
  }

  const res = buildMultiNodeGlb("TrailerContainer40ft", materials, [
    { name: "TrailerBody", primitives: b.toPrimitives() },
    { name: "TrailerLandingGear", primitives: buildLandingGearNode(idx) },
  ]);
  const outPath = resolve(OUT_DIR, "trailer-container.glb");
  writeFileSync(outPath, res.buffer);
  console.log(`Generated ${outPath} (${(res.buffer.length / 1024).toFixed(1)} KB, ${res.triangles} tris, ${res.primitives} prims)`);
}

// ===========================================================================
// ASSET 5: public/models/trailer-flatbed.glb (6 primitives total!)
// ===========================================================================
function generateTrailerFlatbed() {
  const { materials, idx } = makePalette([
    "TruckClearcoatPaint", "TruckMetallic", "TruckMatte", "TruckLampRed", "TruckLampAmber", "CargoWood", "TarpCanvas",
  ]);
  const b = makeBucketMap(idx);
  addCommonTrailerChassis(b, { deckY: 1.32 });

  const paint = b.get("TruckClearcoatPaint");
  const metal = b.get("TruckMetallic");
  const matte = b.get("TruckMatte");
  const wood = b.get("CargoWood");
  const tarp = b.get("TarpCanvas");

  metal.col(C.CHASSIS_DARK).addFilletedBox(0, 1.32, -5.65, 2.52, 0.14, 12.64, 0.02, 1);
  for (const sx of [-1, 1]) {
    metal.col(C.ALUMINIUM).addBox(sx * 1.28, 1.33, -5.65, 0.05, 0.12, 12.60);
    for (let pz = 0.2; pz >= -11.4; pz -= 1.15) metal.col(C.CHASSIS_DARK).addBox(sx * 1.26, 1.33, pz, 0.08, 0.13, 0.09);
  }
  // Weathered multi-plank hardwood timber deck (10 individual weathered boards + dark seam grooves!)
  matte.col(C.TRIM_DARK).addBox(0, 1.385, -5.65, 2.40, 0.04, 12.48);
  for (let pi = 0; pi < 10; pi++) {
    const px = -1.08 + pi * 0.24;
    const tone = 0.78 + ((pi * 37) % 11) * 0.035;
    wood.col(aoCol(pi % 2 === 0 ? C.WOOD : C.WOOD_DK, tone)).addBox(px, 1.41, -5.65, 0.224, 0.032, 12.44);
  }
  metal.col(C.ALUMINIUM).addFilletedBox(0, 2.46, 0.62, 2.46, 2.08, 0.12, 0.03, 2);
  metal.col(C.CHASSIS_DARK).addBox(0, 2.98, 0.62, 1.42, 0.66, 0.14);
  for (let gx = -0.58; gx <= 0.58; gx += 0.19) metal.col(C.ALUMINIUM).addBox(gx, 2.98, 0.62, 0.03, 0.62, 0.16);

  // Wooden pallets + dunnage timbers + realistic layered lumber stacks + steel I-beams!
  for (const lz of [-0.6, -1.7, -2.8, -3.9, -5.0, -6.4, -7.8, -9.2, -10.4]) {
    wood.col(C.WOOD_DK).addBox(0, 1.47, lz, 2.18, 0.09, 0.13);
    for (const px of [-0.92, 0, 0.92]) matte.col(C.TRIM_DARK).addBox(px, 1.44, lz, 0.14, 0.06, 0.15);
  }
  for (const tierY of [1.72, 2.04, 2.34]) {
    wood.col(aoCol(C.LUMBER, 0.88 + (tierY - 1.72) * 0.18)).addFilletedBox(-0.56, tierY, -2.50, 0.98, 0.28, 4.45, 0.02, 2);
    wood.col(aoCol(C.LUMBER, 0.84 + (tierY - 1.72) * 0.20)).addFilletedBox(0.56, tierY, -2.50, 0.98, 0.28, 4.45, 0.02, 2);
  }
  wood.col(C.WOOD).addFilletedBox(0, 2.74, -2.50, 1.62, 0.52, 4.30, 0.03, 2);
  for (const bx of [-0.86, -0.56, -0.26]) {
    metal.col(C.ALUMINIUM).addBox(bx, 1.72, -8.30, 0.22, 0.42, 5.50);
    metal.col(C.CHASSIS_DARK).addBox(bx, 1.72, -8.30, 0.06, 0.34, 5.52);
  }

  // Draped folded green canvas tarp over heavy machinery (sculpted smooth multi-crease vertex grid!)
  {
    const tarpGrid = [];
    const tRows = 12, tCols = 11;
    for (let r = 0; r < tRows; r++) {
      const v = r / (tRows - 1);
      const z = -6.05 - v * 3.55;
      const row = [];
      for (let c = 0; c < tCols; c++) {
        const u = c / (tCols - 1);
        const fold = Math.sin(v * Math.PI * 5.0 + u * 3.2) * 0.032 + Math.cos(v * Math.PI * 9.0 - u * 4.0) * 0.018;
        let lx, ly;
        if (u < 0.24) {
          const t = u / 0.24;
          lx = -0.14 + fold * 0.7;
          ly = 1.50 + t * 1.24;
        } else if (u <= 0.76) {
          const t = (u - 0.24) / 0.52;
          lx = -0.14 + t * 1.20;
          ly = 2.74 + Math.sin(t * Math.PI) * 0.07 + fold * 0.8;
        } else {
          const t = (u - 0.76) / 0.24;
          lx = 1.06 + fold * 0.7;
          ly = 2.74 - t * 1.24;
        }
        row.push([lx, ly, z]);
      }
      tarpGrid.push(row);
    }
    tarp.col(C.TARP_GREEN).addSmoothGrid(tarpGrid, {
      outwardHint: [0.2, 1, 0],
      colorFn: (r, c) => {
        const shade = 0.76 + 0.30 * Math.sin(r * 1.7 + c * 0.9) * 0.5 + 0.14;
        return aoCol(C.TARP_GREEN, Math.max(0.55, Math.min(1.12, shade)));
      },
    });
    tarp.col(aoCol(C.TARP_GREEN, 0.82)).addFilletedBox(0.46, 2.12, -7.82, 1.14, 1.20, 3.48, 0.06, 2);
  }
  metal.col(C.ALUMINIUM).addFilletedBox(0.46, 1.92, -10.55, 1.06, 0.84, 1.35, 0.04, 2);

  // 7 High-Vis Safety-Orange Ratchet Straps + Corner Edge Protectors + Side-Rail Steel Ratchet Winches!
  const addWinchAndProtectors = (sz, leftX, rightX, topY) => {
    for (const sx of [-1.24, 1.24]) {
      metal.col(C.CHASSIS_DARK).addFilletedBox(sx, 1.23, sz, 0.12, 0.12, 0.14, 0.015, 1);
      metal.col(C.CHROME).addLathe([[-0.06, 0.032], [0.06, 0.032]], "z", sx, 1.23, sz, 8);
    }
    for (const px of [leftX, rightX]) {
      matte.col(C.FRIT_BLACK).addFilletedBox(px, topY + 0.01, sz, 0.14, 0.11, 0.16, 0.02, 1);
    }
  };
  for (const sz of [-0.95, -2.50, -4.05]) {
    paint.col(C.STRAP_ORANGE).addTube(
      [[-1.25, 1.24, sz], [-1.08, 2.48, sz], [-0.82, 3.04, sz], [0.82, 3.04, sz], [1.08, 2.48, sz], [1.25, 1.24, sz]],
      0.024, 0.013, 6, false, true,
    );
    addWinchAndProtectors(sz, -0.82, 0.82, 3.01);
  }
  for (const sz of [-6.10, -7.45, -8.85, -10.50]) {
    const topY = sz < -9.7 ? 2.38 : 2.78;
    paint.col(C.STRAP_ORANGE).addTube(
      [[-1.25, 1.24, sz], [-1.02, 1.98, sz], [-0.12, topY, sz], [1.06, topY, sz], [1.25, 1.24, sz]],
      0.024, 0.013, 6, false, true,
    );
    addWinchAndProtectors(sz, -0.12, 1.06, topY - 0.02);
  }

  const res = buildMultiNodeGlb("TrailerFlatbed40ft", materials, [
    { name: "TrailerBody", primitives: b.toPrimitives() },
    { name: "TrailerLandingGear", primitives: buildLandingGearNode(idx) },
  ]);
  const outPath = resolve(OUT_DIR, "trailer-flatbed.glb");
  writeFileSync(outPath, res.buffer);
  console.log(`Generated ${outPath} (${(res.buffer.length / 1024).toFixed(1)} KB, ${res.triangles} tris, ${res.primitives} prims)`);
}

// ===========================================================================
// ASSET 6: public/models/trailer-tipper.glb (6 primitives total!)
// ===========================================================================
function generateTrailerTipper() {
  const { materials, idx } = makePalette([
    "TruckClearcoatPaint", "TruckMetallic", "TruckMatte", "TruckLampRed", "TruckLampAmber",
  ]);
  const b = makeBucketMap(idx);
  addCommonTrailerChassis(b, { deckY: 1.34 });

  const paint = b.get("TruckClearcoatPaint");
  const metal = b.get("TruckMetallic");
  const matte = b.get("TruckMatte");

  // Heavy ribbed trapezoidal open dump body
  metal.col(C.TIPPER_STEEL).addBox(0, 1.46, -5.78, 2.22, 0.14, 11.88);
  for (const sx of [-1, 1]) {
    metal.col(C.TIPPER_STEEL).addQuad(
      [sx * 1.12, 1.48, 0.16], [sx * 1.24, 3.40, 0.16], [sx * 1.24, 3.40, -11.72], [sx * 1.12, 1.48, -11.72],
      { outwardHint: [sx, 0, 0] },
    );
    metal.col(C.TIPPER_STEEL).addQuad(
      [sx * 1.04, 1.52, -11.66], [sx * 1.14, 3.38, -11.66], [sx * 1.14, 3.38, 0.10], [sx * 1.04, 1.52, 0.10],
      { outwardHint: [-sx, 0, 0] },
    );
    metal.col(C.TIPPER_STEEL).addFilletedBox(sx * 1.20, 3.42, -5.78, 0.16, 0.12, 11.96, 0.03, 2);
    for (let i = 0; i < 10; i++) {
      metal.col(C.TIPPER_STEEL).addFilletedBox(sx * 1.22, 2.44, -0.25 - i * 1.24, 0.12, 1.88, 0.16, 0.02, 1);
    }
    paint.col(C.EMERALD).addBox(sx * 1.255, 2.02, -5.78, 0.02, 0.28, 11.40);
  }
  metal.col(C.TIPPER_STEEL).addFilletedBox(0, 2.46, 0.14, 2.38, 1.98, 0.16, 0.04, 2, [0.10, 0, 0]);
  metal.col(C.TIPPER_STEEL).addFilletedBox(0, 2.46, -11.70, 2.40, 1.96, 0.14, 0.03, 2);
  for (const tx of [-0.72, 0, 0.72]) metal.col(C.TIPPER_STEEL).addBox(tx, 2.46, -11.78, 0.14, 1.86, 0.08);
  for (const sx of [-1.06, 1.06]) metal.col(C.CHASSIS_DARK).addFilletedBox(sx, 1.66, -11.80, 0.16, 0.28, 0.10, 0.02, 1);

  // Multi-stage Chrome Front Hydraulic Telescoping Lift Ram
  metal.col(C.CHASSIS_DARK).addLathe([[0, 0.135], [0.85, 0.135]], "y", 0, 1.32, 0.56, 16);
  metal.col(C.CHROME).addLathe([[0, 0.108], [0.65, 0.108]], "y", 0, 2.15, 0.56, 16);
  metal.col(C.CHROME).addLathe([[0, 0.084], [0.62, 0.084]], "y", 0, 2.78, 0.56, 16);
  metal.col(C.CHASSIS_DARK).addFilletedBox(0, 3.44, 0.42, 0.52, 0.14, 0.42, 0.03, 2);

  // Sculpted Crushed Gravel / River-Aggregate Heap Mound inside the open dump body
  const moundGrid = [];
  const rows = 14, cols = 9;
  for (let r = 0; r < rows; r++) {
    const v = r / (rows - 1);
    const z = -0.15 - v * 11.30;
    const endTaper = Math.sin(v * Math.PI);
    const twinHeap = 0.82 + 0.22 * Math.sin(v * Math.PI * 3.0);
    const row = [];
    for (let c = 0; c < cols; c++) {
      const u = (c / (cols - 1)) * 2 - 1;
      const crossArch = Math.max(0, 1 - u * u);
      const jitter = Math.sin(r * 2.7 + c * 4.1) * 0.045 + Math.cos(r * 5.3 - c * 2.9) * 0.03;
      row.push([u * 1.12, 3.12 + crossArch * Math.pow(endTaper, 0.55) * 0.62 * twinHeap + jitter * crossArch, z]);
    }
    moundGrid.push(row);
  }
  matte.col(C.GRAVEL).addSmoothGrid(moundGrid, {
    outwardHint: [0, 1, 0],
    uScale: 4,
    vScale: 10,
    colorFn: (r, c) => {
      const shade = 0.88 + 0.24 * ((Math.sin(r * 3.1 + c * 5.7) + 1) * 0.5);
      return [C.GRAVEL[0] * shade, C.GRAVEL[1] * shade, C.GRAVEL[2] * shade, 1.0];
    },
  });

  const res = buildMultiNodeGlb("TrailerTipper40ft", materials, [
    { name: "TrailerBody", primitives: b.toPrimitives() },
    { name: "TrailerLandingGear", primitives: buildLandingGearNode(idx) },
  ]);
  const outPath = resolve(OUT_DIR, "trailer-tipper.glb");
  writeFileSync(outPath, res.buffer);
  console.log(`Generated ${outPath} (${(res.buffer.length / 1024).toFixed(1)} KB, ${res.triangles} tris, ${res.primitives} prims)`);
}

generateCoeTractor();
generateCabInterior();
generateTrailerReefer();
generateTrailerContainer();
generateTrailerFlatbed();
generateTrailerTipper();
