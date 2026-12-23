#!/usr/bin/env node
/**
 * WP20.1 — Parametric Beveled glTF 2.0 Binary Builder for `jupi_locker_bank.glb`
 * (`scripts/build-v20-locker-glb-fallback.mjs` -> `public/assets/models-v2/jupi_locker_bank.glb`).
 *
 * Matches the exact dimensions, PBR materials, beveled chamfers (12-24 mm), open hinged
 * cubby door + parcel, kiosk hood/QR shelf/card reader/receipt slot, sinusoidal corrugated
 * cantilevered rain canopy + gutter + downspout + gussets, and 5 bolted yellow/black
 * safety bollards defined in `scripts/blender/build_v20_smoke_props.py`.
 *
 * Built in pure Node (zero external deps) for environments where the 334 MB Blender 4.2 LTS
 * tarball download is throttled; `build_v20_smoke_props.py` remains the canonical Blender
 * source to re-bake identically once Blender 4.2 LTS is installed locally.
 *
 * Coordinate convention: glTF Y-up, front facing +Z, base resting exactly at Y = 0.
 *
 * Usage: node scripts/build-v20-locker-glb-fallback.mjs
 */

import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(new URL("..", import.meta.url).pathname);
const OUT_DIR = resolve(ROOT, "public/assets/models-v2");
const OUT_GLB = resolve(OUT_DIR, "jupi_locker_bank.glb");
mkdirSync(OUT_DIR, { recursive: true });

// ---------------------------------------------------------------------------
// Material definitions (exact Principled BSDF parity with build_v20_smoke_props.py)
// ---------------------------------------------------------------------------
const MATERIALS = [
  { name: "Jupi_CreamMetal",      base: [0.91, 0.87, 0.80, 1.0], metallic: 0.18, roughness: 0.38 },
  { name: "Jupi_SafetyOrange",    base: [0.90, 0.34, 0.06, 1.0], metallic: 0.22, roughness: 0.32 },
  { name: "Jupi_CharcoalSteel",   base: [0.11, 0.13, 0.16, 1.0], metallic: 0.68, roughness: 0.42 },
  { name: "Jupi_ShadowGap",       base: [0.04, 0.045, 0.055, 1.0], metallic: 0.25, roughness: 0.72 },
  { name: "Jupi_GalvCorrugated",  base: [0.58, 0.61, 0.64, 1.0], metallic: 0.78, roughness: 0.36 },
  { name: "Jupi_KioskScreen",     base: [0.08, 0.45, 0.72, 1.0], metallic: 0.10, roughness: 0.10, emissive: [0.22, 0.78, 1.0] },
  { name: "Jupi_LedReady",        base: [0.18, 0.85, 0.48, 1.0], metallic: 0.05, roughness: 0.18, emissive: [0.18, 0.92, 0.50] },
  { name: "Jupi_LedOpen",         base: [0.98, 0.68, 0.12, 1.0], metallic: 0.05, roughness: 0.18, emissive: [1.0, 0.68, 0.14] },
  { name: "Jupi_BollardYellow",   base: [0.95, 0.74, 0.08, 1.0], metallic: 0.18, roughness: 0.36 },
  { name: "Jupi_GalvSteel",       base: [0.48, 0.51, 0.54, 1.0], metallic: 0.82, roughness: 0.34 },
  { name: "Jupi_ParcelCarton",    base: [0.64, 0.44, 0.24, 1.0], metallic: 0.00, roughness: 0.82 },
];
const MAT_IDX = Object.fromEntries(MATERIALS.map((m, i) => [m.name, i]));

class MatBucket {
  constructor() {
    this.pos = [];
    this.norm = [];
    this.uv = [];
    this.idx = [];
  }
  pushVert(px, py, pz, nx, ny, nz, u, v) {
    const i = this.pos.length / 3;
    this.pos.push(px, py, pz);
    this.norm.push(nx, ny, nz);
    this.uv.push(u, v);
    return i;
  }
  pushTri(a, b, c) {
    this.idx.push(a, b, c);
  }
  pushQuad(a, b, c, d) {
    this.idx.push(a, b, c, a, c, d);
  }
}

const buckets = MATERIALS.map(() => new MatBucket());

function rotVec(x, y, z, rx, ry, rz) {
  let tx = x, ty = y, tz = z;
  if (rx) {
    const c = Math.cos(rx), s = Math.sin(rx);
    const ny = ty * c - tz * s, nz = ty * s + tz * c;
    ty = ny; tz = nz;
  }
  if (ry) {
    const c = Math.cos(ry), s = Math.sin(ry);
    const nx = tx * c + tz * s, nz = -tx * s + tz * c;
    tx = nx; tz = nz;
  }
  if (rz) {
    const c = Math.cos(rz), s = Math.sin(rz);
    const nx = tx * c - ty * s, ny = tx * s + ty * c;
    tx = nx; ty = ny;
  }
  return [tx, ty, tz];
}

function norm3(x, y, z) {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

/**
 * Add a chamfered/beveled box (26 faces: 6 main faces + 12 beveled edge strips + 8 corner bevel triangles!)
 * so directional sunlight and HDR IBL catch crisp specular rim highlights along every edge.
 */
function addBeveledBox(matName, sx, sy, sz, cx, cy, cz, bevel = 0.018, rx = 0, ry = 0, rz = 0) {
  const b = buckets[MAT_IDX[matName]];
  const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
  const bv = Math.min(bevel, sx * 0.28, sy * 0.28, sz * 0.28);
  const ix = hx - bv, iy = hy - bv, iz = hz - bv;

  const xf = (x, y, z) => {
    const [rxv, ryv, rzv] = rotVec(x, y, z, rx, ry, rz);
    return [cx + rxv, cy + ryv, cz + rzv];
  };
  const nf = (nx, ny, nz) => norm3(...rotVec(nx, ny, nz, rx, ry, rz));

  // Helper: push quad with outward normal n
  const qFace = (pts, n) => {
    const [nx, ny, nz] = nf(n[0], n[1], n[2]);
    // Compute UVs from dominant axis
    const ax = Math.abs(n[0]), ay = Math.abs(n[1]), az = Math.abs(n[2]);
    const vi = pts.map(([px, py, pz]) => {
      const u = ax >= ay && ax >= az ? pz : px;
      const v = ay >= ax && ay >= az ? pz : py;
      const [wx, wy, wz] = xf(px, py, pz);
      return b.pushVert(wx, wy, wz, nx, ny, nz, u * 0.5, v * 0.5);
    });
    b.pushQuad(vi[0], vi[1], vi[2], vi[3]);
  };
  const tFace = (pts, n) => {
    const [nx, ny, nz] = nf(n[0], n[1], n[2]);
    const vi = pts.map(([px, py, pz]) => {
      const [wx, wy, wz] = xf(px, py, pz);
      return b.pushVert(wx, wy, wz, nx, ny, nz, px * 0.5, py * 0.5);
    });
    b.pushTri(vi[0], vi[1], vi[2]);
  };

  // 6 flat inset faces (CCW winding looking from outside in right-handed Y-up)
  qFace([[-ix, -iy,  hz], [ ix, -iy,  hz], [ ix,  iy,  hz], [-ix,  iy,  hz]], [ 0,  0,  1]); // +Z front
  qFace([[ ix, -iy, -hz], [-ix, -iy, -hz], [-ix,  iy, -hz], [ ix,  iy, -hz]], [ 0,  0, -1]); // -Z back
  qFace([[ ix, -iy,  hz], [ ix, -iy, -hz], [ ix,  iy, -hz], [ ix,  iy,  hz]], [ 1,  0,  0]); // +X right
  qFace([[-ix, -iy, -hz], [-ix, -iy,  hz], [-ix,  iy,  hz], [-ix,  iy, -hz]], [-1,  0,  0]); // -X left
  qFace([[-ix,  hy,  iz], [ ix,  hy,  iz], [ ix,  hy, -iz], [-ix,  hy, -iz]], [ 0,  1,  0]); // +Y top
  qFace([[-ix, -hy, -iz], [ ix, -hy, -iz], [ ix, -hy,  iz], [-ix, -hy,  iz]], [ 0, -1,  0]); // -Y bottom

  if (bv <= 0.0005) return;

  // 12 beveled 45-degree edge chamfers
  const s2 = Math.SQRT1_2;
  // Top edges (+Y)
  qFace([[-ix,  hy,  iz], [-ix,  iy,  hz], [ ix,  iy,  hz], [ ix,  hy,  iz]], [ 0,  s2,  s2]);
  qFace([[ ix,  hy, -iz], [ ix,  iy, -hz], [-ix,  iy, -hz], [-ix,  hy, -iz]], [ 0,  s2, -s2]);
  qFace([[ hx,  iy,  iz], [ ix,  hy,  iz], [ ix,  hy, -iz], [ hx,  iy, -iz]], [ s2,  s2,  0]);
  qFace([[-hx,  iy, -iz], [-ix,  hy, -iz], [-ix,  hy,  iz], [-hx,  iy,  iz]], [-s2,  s2,  0]);
  // Bottom edges (-Y)
  qFace([[ ix, -hy,  iz], [ ix, -iy,  hz], [-ix, -iy,  hz], [-ix, -hy,  iz]], [ 0, -s2,  s2]);
  qFace([[-ix, -hy, -iz], [-ix, -iy, -hz], [ ix, -iy, -hz], [ ix, -hy, -iz]], [ 0, -s2, -s2]);
  qFace([[ hx, -iy, -iz], [ ix, -hy, -iz], [ ix, -hy,  iz], [ hx, -iy,  iz]], [ s2, -s2,  0]);
  qFace([[-hx, -iy,  iz], [-ix, -hy,  iz], [-ix, -hy, -iz], [-hx, -iy, -iz]], [-s2, -s2,  0]);
  // Vertical edges
  qFace([[ hx, -iy,  iz], [ ix, -iy,  hz], [ ix,  iy,  hz], [ hx,  iy,  iz]], [ s2,  0,  s2]);
  qFace([[-ix, -iy,  hz], [-hx, -iy,  iz], [-hx,  iy,  iz], [-ix,  iy,  hz]], [-s2,  0,  s2]);
  qFace([[ ix, -iy, -hz], [ hx, -iy, -iz], [ hx,  iy, -iz], [ ix,  iy, -hz]], [ s2,  0, -s2]);
  qFace([[-hx, -iy, -iz], [-ix, -iy, -hz], [-ix,  iy, -hz], [-hx,  iy, -iz]], [-s2,  0, -s2]);

  // 8 corner bevel triangles
  const s3 = 1 / Math.sqrt(3);
  for (const sxn of [-1, 1]) {
    for (const syn of [-1, 1]) {
      for (const szn of [-1, 1]) {
        const pX = [sxn * hx, syn * iy, szn * iz];
        const pY = [sxn * ix, syn * hy, szn * iz];
        const pZ = [sxn * ix, syn * iy, szn * hz];
        // Orient CCW relative to outward corner normal
        const prod = sxn * syn * szn;
        tFace(prod > 0 ? [pX, pY, pZ] : [pX, pZ, pY], [sxn * s3, syn * s3, szn * s3]);
      }
    }
  }
}

/** Add a smooth beveled cylinder along Y axis (for bollards, canopy columns, downspout, bolts). */
function addCylinderY(matName, radius, height, cx, cy, cz, segs = 14, capBevel = 0.01) {
  const b = buckets[MAT_IDX[matName]];
  const hy = height * 0.5;
  const bv = Math.min(capBevel, radius * 0.35, height * 0.25);
  const rInner = Math.max(0.002, radius - bv);

  const ring = (r, y, ny, nr) => {
    const out = [];
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      out.push(b.pushVert(cx + ca * r, cy + y, cz + sa * r, ca * nr, ny, sa * nr, i / segs, (y + hy) / height));
    }
    return out;
  };
  const connect = (r0, r1) => {
    for (let i = 0; i < segs; i++) {
      b.pushQuad(r0[i], r0[i + 1], r1[i + 1], r1[i]);
    }
  };

  const botEdge = ring(rInner, -hy, -1, 0);
  const botMid = ring(radius, -hy + bv, -0.707, 0.707);
  const sideBot = ring(radius, -hy + bv, 0, 1);
  const sideTop = ring(radius, hy - bv, 0, 1);
  const topMid = ring(radius, hy - bv, 0.707, 0.707);
  const topEdge = ring(rInner, hy, 1, 0);

  connect(botMid, botEdge);
  connect(sideTop, sideBot);
  connect(topEdge, topMid);

  // Caps
  const topCenter = b.pushVert(cx, cy + hy, cz, 0, 1, 0, 0.5, 0.5);
  const botCenter = b.pushVert(cx, cy - hy, cz, 0, -1, 0, 0.5, 0.5);
  for (let i = 0; i < segs; i++) {
    b.pushTri(topCenter, topEdge[i + 1], topEdge[i]);
    b.pushTri(botCenter, botEdge[i], botEdge[i + 1]);
  }
}

/** Add a real 3D sinusoidal corrugated canopy roof slab facing upward/forward (+Z). */
function addCorrugatedCanopy(width, depth, yRear, yFront, zCenter, matName) {
  const b = buckets[MAT_IDX[matName]];
  const nRibs = 36;
  const cols = nRibs * 2 + 1;
  const thick = 0.055;

  const rowPts = (tz, yOff) => {
    const z = zCenter + (tz - 0.5) * depth; // tz=0 rear (-Z), tz=1 front (+Z)
    const yb = yRear + (yFront - yRear) * tz + yOff;
    const arr = [];
    for (let i = 0; i < cols; i++) {
      const tx = i / (cols - 1);
      const x = (tx - 0.5) * width;
      const rib = 0.032 * Math.sin(tx * nRibs * Math.PI * 2);
      const drdx = 0.032 * Math.cos(tx * nRibs * Math.PI * 2) * (nRibs * Math.PI * 2 / width);
      const [nx, ny, nz] = norm3(-drdx, 1, (yRear - yFront) / depth);
      arr.push({ x, y: yb + rib, z, nx, ny, nz, u: tx * 4, v: tz * 1.5 });
    }
    return arr;
  };

  const t0 = rowPts(0, 0), t1 = rowPts(1, 0);
  const b0 = rowPts(0, -thick), b1 = rowPts(1, -thick);

  // Top sheet
  for (let i = 0; i < cols - 1; i++) {
    const v0 = b.pushVert(t0[i].x, t0[i].y, t0[i].z, t0[i].nx, t0[i].ny, t0[i].nz, t0[i].u, t0[i].v);
    const v1 = b.pushVert(t1[i].x, t1[i].y, t1[i].z, t1[i].nx, t1[i].ny, t1[i].nz, t1[i].u, t1[i].v);
    const v2 = b.pushVert(t1[i+1].x, t1[i+1].y, t1[i+1].z, t1[i+1].nx, t1[i+1].ny, t1[i+1].nz, t1[i+1].u, t1[i+1].v);
    const v3 = b.pushVert(t0[i+1].x, t0[i+1].y, t0[i+1].z, t0[i+1].nx, t0[i+1].ny, t0[i+1].nz, t0[i+1].u, t0[i+1].v);
    b.pushQuad(v0, v1, v2, v3);
  }
  // Underside sheet (visible from courier & street level!)
  for (let i = 0; i < cols - 1; i++) {
    const v0 = b.pushVert(b0[i].x, b0[i].y, b0[i].z, -b0[i].nx, -b0[i].ny, -b0[i].nz, b0[i].u, b0[i].v);
    const v1 = b.pushVert(b0[i+1].x, b0[i+1].y, b0[i+1].z, -b0[i+1].nx, -b0[i+1].ny, -b0[i+1].nz, b0[i+1].u, b0[i+1].v);
    const v2 = b.pushVert(b1[i+1].x, b1[i+1].y, b1[i+1].z, -b1[i+1].nx, -b1[i+1].ny, -b1[i+1].nz, b1[i+1].u, b1[i+1].v);
    const v3 = b.pushVert(b1[i].x, b1[i].y, b1[i].z, -b1[i].nx, -b1[i].ny, -b1[i].nz, b1[i].u, b1[i].v);
    b.pushQuad(v0, v1, v2, v3);
  }
}

// ---------------------------------------------------------------------------
// Assemble Jupi Smart Locker Bank (glTF Y-up, front facing +Z, base at Y=0)
// ---------------------------------------------------------------------------
function buildGeometry() {
  // 1. Plinth / base kickplate (7.20 m × 0.18 m × 1.16 m)
  addBeveledBox("Jupi_CharcoalSteel", 7.20, 0.18, 1.16, 0, 0.09, 0, 0.022);

  // 2. Main cabinet carcass (front plane at Z = +0.40, back at Z = -0.52)
  const cabZCenter = -0.06;
  const cabDepth = 0.92;
  const cabFrontZ = cabZCenter + cabDepth * 0.5; // +0.40
  addBeveledBox("Jupi_CreamMetal", 6.94, 2.38, cabDepth, 0, 0.18 + 1.19, cabZCenter, 0.024);

  // Recessed shadow-gap backing plate on front face (+Z)
  addBeveledBox("Jupi_ShadowGap", 6.64, 2.12, 0.08, 0, 0.18 + 1.18, cabFrontZ + 0.01, 0.008);

  // Orange side pilasters & top cap bezel
  for (const sx of [-3.41, 3.41]) {
    addBeveledBox("Jupi_SafetyOrange", 0.18, 2.42, 1.00, sx, 0.18 + 1.21, cabZCenter + 0.04, 0.022);
  }
  addBeveledBox("Jupi_SafetyOrange", 7.14, 0.18, 1.06, 0, 0.18 + 2.44, cabZCenter + 0.05, 0.022);

  // Vertical bay mullions
  for (const mx of [-1.38, 1.38, -0.32, 0.72]) {
    addBeveledBox("Jupi_SafetyOrange", 0.075, 2.16, 0.12, mx, 0.18 + 1.18, cabFrontZ + 0.05, 0.014);
  }

  // 3. Individually recessed beveled parcel cubby doors (Small / Medium / Large heights)
  const columns = [
    [-2.96, 0.70, [0.68, 0.48, 0.44, 0.36]],
    [-2.22, 0.70, [0.68, 0.48, 0.44, 0.36]],
    [-1.62, 0.42, [0.46, 0.34, 0.34, 0.34, 0.44]],
    [-0.85, 0.94, [0.76, 0.56, 0.62]],
    [ 1.05, 0.56, [0.56, 0.40, 0.40, 0.56]],
    [ 1.90, 0.86, [0.74, 0.54, 0.66]],
    [ 2.86, 0.86, [0.68, 0.48, 0.44, 0.36]],
  ];
  let doorIdx = 0;
  for (const [cx, cw, heights] of columns) {
    let yCursor = 0.28;
    for (let r = 0; r < heights.length; r++) {
      doorIdx++;
      const ch = heights[r];
      const dh = ch - 0.032;
      const dw = cw - 0.032;
      const isOpen = cx < -2.9 && r === 1;
      const doorMat = (doorIdx + r) % 5 === 0 || isOpen ? "Jupi_SafetyOrange" : "Jupi_CreamMetal";

      if (isOpen) {
        // Parcel carton sitting inside open cubby
        addBeveledBox("Jupi_ParcelCarton", dw * 0.68, dh * 0.66, 0.34, cx, yCursor + dh * 0.38, cabFrontZ + 0.04, 0.012);
        // Hinged open door swung outward ~52 deg toward +Z
        const ang = 0.90;
        const hx = cx + dw * 0.48;
        const hz = cabFrontZ + 0.07;
        addBeveledBox(
          doorMat,
          dw, dh, 0.042,
          hx - Math.cos(ang) * dw * 0.5,
          yCursor + dh * 0.5,
          hz + Math.sin(ang) * dw * 0.5,
          0.010,
          0, ang, 0,
        );
        addBeveledBox("Jupi_LedOpen", 0.09, 0.018, 0.02, cx + dw * 0.28, yCursor + dh - 0.045, cabFrontZ + 0.095, 0.004);
      } else {
        addBeveledBox(doorMat, dw, dh, 0.042, cx, yCursor + dh * 0.5, cabFrontZ + 0.07, 0.010);
        addBeveledBox("Jupi_CharcoalSteel", 0.024, Math.min(0.14, dh * 0.38), 0.028, cx - dw * 0.36, yCursor + dh * 0.5, cabFrontZ + 0.10, 0.005);
        if (doorIdx % 2 === 0) {
          addBeveledBox("Jupi_LedReady", 0.085, 0.018, 0.018, cx + dw * 0.28, yCursor + dh - 0.045, cabFrontZ + 0.095, 0.004);
        }
      }
      yCursor += ch;
    }
  }

  // 4. Recessed touchscreen payment kiosk pedestal (X = +0.20)
  const kx = 0.20;
  addBeveledBox("Jupi_CharcoalSteel", 0.86, 2.02, 0.16, kx, 0.28 + 1.01, cabFrontZ + 0.09, 0.020);
  addBeveledBox("Jupi_SafetyOrange", 0.76, 0.06, 0.34, kx, 1.88, cabFrontZ + 0.24, 0.014, 0.14, 0, 0);
  for (const hs of [-0.36, 0.36]) {
    addBeveledBox("Jupi_CharcoalSteel", 0.045, 0.56, 0.26, kx + hs, 1.59, cabFrontZ + 0.22, 0.010);
  }
  addBeveledBox("Jupi_KioskScreen", 0.58, 0.44, 0.032, kx, 1.58, cabFrontZ + 0.175, 0.006);
  addBeveledBox("Jupi_GalvSteel", 0.64, 0.065, 0.24, kx, 1.18, cabFrontZ + 0.24, 0.014);
  addBeveledBox("Jupi_ShadowGap", 0.18, 0.035, 0.04, kx + 0.16, 0.96, cabFrontZ + 0.175, 0.006);
  addBeveledBox("Jupi_SafetyOrange", 0.16, 0.22, 0.045, kx - 0.18, 0.96, cabFrontZ + 0.18, 0.010);

  // 5. Angled cantilevered corrugated rain canopy + fascia + gutter + downspout + columns
  const canopyDepth = 2.85, canopyZ = 0.78, yRear = 3.26, yFront = 2.88, width = 7.80;
  addCorrugatedCanopy(width, canopyDepth, yRear, yFront, canopyZ, "Jupi_GalvCorrugated");
  addBeveledBox("Jupi_SafetyOrange", width + 0.14, 0.34, 0.12, 0, yFront - 0.08, canopyZ + canopyDepth * 0.5 + 0.03, 0.020);
  addBeveledBox("Jupi_SafetyOrange", width + 0.14, 0.30, 0.12, 0, yRear - 0.08, canopyZ - canopyDepth * 0.5 - 0.03, 0.020);
  const tilt = Math.atan2(yRear - yFront, canopyDepth);
  for (const s of [-1, 1]) {
    addBeveledBox("Jupi_SafetyOrange", 0.11, 0.30, canopyDepth + 0.12, s * (width * 0.5 + 0.03), (yRear + yFront) * 0.5 - 0.08, canopyZ, 0.018, tilt, 0, 0);
  }
  addBeveledBox("Jupi_CharcoalSteel", width + 0.18, 0.10, 0.13, 0, yFront - 0.22, canopyZ + canopyDepth * 0.5 + 0.12, 0.016);
  addCylinderY("Jupi_CharcoalSteel", 0.048, yFront - 0.24, width * 0.485, (yFront - 0.24) * 0.5, canopyZ + canopyDepth * 0.5 - 0.04, 12, 0.008);

  for (const cx of [-3.68, -1.25, 1.25, 3.68]) {
    if (Math.abs(cx) > 3.0) {
      addCylinderY("Jupi_CharcoalSteel", 0.068, 2.84, cx, 1.42, 1.92, 14, 0.010);
      addBeveledBox("Jupi_GalvSteel", 0.24, 0.04, 0.24, cx, 0.02, 1.92, 0.008);
      addBeveledBox("Jupi_CharcoalSteel", 0.08, 0.08, 1.15, cx, 2.66, 1.32, 0.012, -0.36, 0, 0);
    } else {
      addBeveledBox("Jupi_CharcoalSteel", 0.09, 0.11, 1.75, cx, 2.94, 0.78, 0.014, 0.13, 0, 0);
    }
  }

  // 6. Five beveled yellow/black painted steel safety bollards with bolted flange plates
  for (const bx of [-3.25, -1.80, -0.15, 1.80, 3.25]) {
    const bz = 2.35;
    addBeveledBox("Jupi_GalvSteel", 0.28, 0.028, 0.28, bx, 0.014, bz, 0.006);
    for (const dx of [-0.095, 0.095]) {
      for (const dz of [-0.095, 0.095]) {
        addCylinderY("Jupi_GalvSteel", 0.013, 0.026, bx + dx, 0.036, bz + dz, 6, 0.003);
      }
    }
    addCylinderY("Jupi_BollardYellow", 0.072, 0.42, bx, 0.028 + 0.21, bz, 14, 0.006);
    addCylinderY("Jupi_CharcoalSteel", 0.074, 0.18, bx, 0.028 + 0.42 + 0.09, bz, 14, 0.006);
    addCylinderY("Jupi_BollardYellow", 0.072, 0.30, bx, 0.028 + 0.60 + 0.15, bz, 14, 0.024);
  }
}

// ---------------------------------------------------------------------------
// Pack into spec-compliant glTF 2.0 binary (.glb)
// ---------------------------------------------------------------------------
function exportGlb() {
  buildGeometry();

  const binChunks = [];
  let byteOffset = 0;
  const bufferViews = [];
  const accessors = [];
  const primitives = [];

  const pushChunk = (typedArr, target) => {
    const raw = Buffer.from(typedArr.buffer, typedArr.byteOffset, typedArr.byteLength);
    const pad = (4 - (raw.length % 4)) % 4;
    const bvIdx = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset, byteLength: raw.length, target });
    binChunks.push(raw);
    if (pad) binChunks.push(Buffer.alloc(pad));
    byteOffset += raw.length + pad;
    return bvIdx;
  };

  let totalVerts = 0;
  let totalTris = 0;

  buckets.forEach((b, matIdx) => {
    if (b.idx.length === 0) return;
    const vCount = b.pos.length / 3;
    totalVerts += vCount;
    totalTris += b.idx.length / 3;

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < b.pos.length; i += 3) {
      if (b.pos[i] < minX) minX = b.pos[i];
      if (b.pos[i] > maxX) maxX = b.pos[i];
      if (b.pos[i+1] < minY) minY = b.pos[i+1];
      if (b.pos[i+1] > maxY) maxY = b.pos[i+1];
      if (b.pos[i+2] < minZ) minZ = b.pos[i+2];
      if (b.pos[i+2] > maxZ) maxZ = b.pos[i+2];
    }

    const posArr = new Float32Array(b.pos);
    const normArr = new Float32Array(b.norm);
    const uvArr = new Float32Array(b.uv);
    const useU32 = vCount > 65535;
    const idxArr = useU32 ? new Uint32Array(b.idx) : new Uint16Array(b.idx);

    const bvPos = pushChunk(posArr, 34962);
    const bvNorm = pushChunk(normArr, 34962);
    const bvUv = pushChunk(uvArr, 34962);
    const bvIdx = pushChunk(idxArr, 34963);

    const accPos = accessors.push({
      bufferView: bvPos, componentType: 5126, count: vCount, type: "VEC3",
      min: [minX, minY, minZ], max: [maxX, maxY, maxZ],
    }) - 1;
    const accNorm = accessors.push({
      bufferView: bvNorm, componentType: 5126, count: vCount, type: "VEC3",
    }) - 1;
    const accUv = accessors.push({
      bufferView: bvUv, componentType: 5126, count: vCount, type: "VEC2",
    }) - 1;
    const accIdx = accessors.push({
      bufferView: bvIdx, componentType: useU32 ? 5125 : 5123, count: idxArr.length, type: "SCALAR",
    }) - 1;

    primitives.push({
      attributes: { POSITION: accPos, NORMAL: accNorm, TEXCOORD_0: accUv },
      indices: accIdx,
      material: matIdx,
    });
  });

  const gltfMats = MATERIALS.map((m) => {
    const out = {
      name: m.name,
      pbrMetallicRoughness: {
        baseColorFactor: m.base,
        metallicFactor: m.metallic,
        roughnessFactor: m.roughness,
      },
      doubleSided: m.name === "Jupi_GalvCorrugated",
    };
    if (m.emissive) out.emissiveFactor = m.emissive;
    return out;
  });

  const gltf = {
    asset: { version: "2.0", generator: "tts-v20-parametric-locker-builder" },
    scene: 0,
    scenes: [{ name: "JupiLockerScene", nodes: [0] }],
    nodes: [{ name: "JupiLockerBank", mesh: 0 }],
    meshes: [{ name: "JupiLockerBankMesh", primitives }],
    materials: gltfMats,
    bufferViews,
    accessors,
    buffers: [{ byteLength: byteOffset }],
  };

  let jsonBuf = Buffer.from(JSON.stringify(gltf), "utf8");
  const jPad = (4 - (jsonBuf.length % 4)) % 4;
  if (jPad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jPad, 0x20)]);
  const binBuf = Buffer.concat(binChunks);

  const totalLen = 12 + 8 + jsonBuf.length + 8 + binBuf.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // "glTF"
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLen, 8);

  const jsonHdr = Buffer.alloc(8);
  jsonHdr.writeUInt32LE(jsonBuf.length, 0);
  jsonHdr.writeUInt32LE(0x4e4f534a, 4); // "JSON"

  const binHdr = Buffer.alloc(8);
  binHdr.writeUInt32LE(binBuf.length, 0);
  binHdr.writeUInt32LE(0x004e4942, 4); // "BIN\0"

  const outBuf = Buffer.concat([header, jsonHdr, jsonBuf, binHdr, binBuf]);
  writeFileSync(OUT_GLB, outBuf);
  const kb = statSync(OUT_GLB).size / 1024;
  console.log(`[glb-v2] Exported ${OUT_GLB}`);
  console.log(`[glb-v2] ${primitives.length} material primitives, ${totalVerts} verts, ${totalTris} tris, ${kb.toFixed(1)} KB (limit <= 1536 KB)`);
  if (kb > 1536) throw new Error(`jupi_locker_bank.glb exceeds 1.5 MB: ${kb.toFixed(1)} KB`);
}

exportGlb();
