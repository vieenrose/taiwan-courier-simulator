#!/usr/bin/env node
/**
 * WP20.1 — 2K PBR Plate Pipeline (`scripts/build-pbr-v2-textures.mjs`).
 *
 * Reads the 9 seam-checked 2K plates from:
 *   /home/luigi/.orca/bots/gemini-web-task-bridge/answers/taiwan-truck-graphics-v3/
 *
 * Produces optimized 1024×1024 WebP texture sets in `public/assets/pbr-v2/`:
 *   - `*_albedo.webp` (sRGB, WebP quality ~82; RGBA cutout for tree-foliage)
 *   - `*_normal.webp` (linear tangent-space Scharr normal map from wrapped height/luminance)
 *   - `*_orm.webp`    (linear packed ORM: R=micro-AO, G=Roughness, B=Metallic)
 *   - `manifest.json` (metadata, calibration parameters, file sizes)
 *
 * Also synthesizes:
 *   - `asphalt_*` from `asphalt-height.png` (authentic dark-charcoal Taiwanese aggregate
 *     `#3a3d42`–`#52565d`, subtle tire-track polish/roughness, zero slate blue!)
 *   - `concrete-apron_*` from `concrete-wall-seamless.png` (world-scaled expansion joints,
 *     recessed dark seams, edge wear & subtle per-panel tone variation for depot/pier slabs!)
 *
 * Usage: node scripts/build-pbr-v2-textures.mjs
 */

import sharp from "sharp";
import { mkdirSync, statSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(new URL("..", import.meta.url).pathname);
const SRC_DIR = "/home/luigi/.orca/bots/gemini-web-task-bridge/answers/taiwan-truck-graphics-v3";
const OUT_DIR = resolve(ROOT, "public/assets/pbr-v2");
const SIZE = 1024;
const WEBP_QUALITY = 82;
const NORMAL_QUALITY = 86;
const ORM_QUALITY = 84;

mkdirSync(OUT_DIR, { recursive: true });

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
function clamp255(v) {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/** Deterministic fast 2D hash for subtle micro-grain / per-panel tone variation. */
function hash2(x, y) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Periodic seamless value noise over [0, size) using period `p`. */
function tileableNoise(size, period, seed = 0) {
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const gy = (y / size) * period;
    const iy = Math.floor(gy);
    const fy = gy - iy;
    const sy = fy * fy * (3 - 2 * fy);
    const y0 = (iy % period + period) % period;
    const y1 = (y0 + 1) % period;
    for (let x = 0; x < size; x++) {
      const gx = (x / size) * period;
      const ix = Math.floor(gx);
      const fx = gx - ix;
      const sx = fx * fx * (3 - 2 * fx);
      const x0 = (ix % period + period) % period;
      const x1 = (x0 + 1) % period;
      const a = hash2(x0 + seed * 31, y0 + seed * 17);
      const b = hash2(x1 + seed * 31, y0 + seed * 17);
      const c = hash2(x0 + seed * 31, y1 + seed * 17);
      const d = hash2(x1 + seed * 31, y1 + seed * 17);
      out[y * size + x] = a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
    }
  }
  return out;
}

/** Wrapped luminance [0..1] array from RGBA raw buffer. */
function extractLuminance(rgba, size) {
  const lum = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    const o = i * 4;
    lum[i] = (0.2126 * rgba[o] + 0.7152 * rgba[o + 1] + 0.0722 * rgba[o + 2]) / 255;
  }
  return lum;
}

/** Separable wrapped box-blur pass (smooths high-frequency sparkle before normal derivation). */
function blurWrapped(src, size, radius) {
  if (radius <= 0) return src.slice();
  const tmp = new Float32Array(size * size);
  const dst = new Float32Array(size * size);
  const k = radius * 2 + 1;
  for (let y = 0; y < size; y++) {
    const row = y * size;
    for (let x = 0; x < size; x++) {
      let s = 0;
      for (let d = -radius; d <= radius; d++) {
        s += src[row + ((x + d + size) % size)];
      }
      tmp[row + x] = s / k;
    }
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let s = 0;
      for (let d = -radius; d <= radius; d++) {
        s += tmp[((y + d + size) % size) * size + x];
      }
      dst[y * size + x] = s / k;
    }
  }
  return dst;
}

/**
 * Compute seamless tangent-space normal map (OpenGL +Y convention for Babylon)
 * using wrapped 3×3 Scharr kernel on normalized height field.
 */
function buildNormalFromHeight(height, size, strength) {
  const out = Buffer.alloc(size * size * 3);
  const hAt = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = hAt(x - 1, y - 1), tc = hAt(x, y - 1), tr = hAt(x + 1, y - 1);
      const ml = hAt(x - 1, y),                         mr = hAt(x + 1, y);
      const bl = hAt(x - 1, y + 1), bc = hAt(x, y + 1), br = hAt(x + 1, y + 1);

      // Scharr 3×3 gradient normalized by 32
      const dx = ((3 * tr + 10 * mr + 3 * br) - (3 * tl + 10 * ml + 3 * bl)) / 32;
      const dy = ((3 * bl + 10 * bc + 3 * br) - (3 * tl + 10 * tc + 3 * tr)) / 32;

      // OpenGL tangent-space (+X right, +Y up, +Z out)
      let nx = -dx * strength;
      let ny = dy * strength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const o = (y * size + x) * 3;
      out[o + 0] = clamp255((nx * 0.5 + 0.5) * 255);
      out[o + 1] = clamp255((ny * 0.5 + 0.5) * 255);
      out[o + 2] = clamp255((nz * 0.5 + 0.5) * 255);
    }
  }
  return out;
}

/**
 * Make a non-seamless crop tileable by cosine-windowed mirrored cross-blend along margins.
 * Used carefully for 16:9 plates (`building-facade`, `tree-foliage`) after square center-crop.
 */
function makeSeamlessRGBA(rgba, size, borderFrac = 0.08) {
  const out = Buffer.from(rgba);
  const b = Math.max(8, Math.floor(size * borderFrac));
  // Horizontal wrap blend
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < b; x++) {
      const t = 0.5 - 0.5 * Math.cos((Math.PI * x) / b);
      const iL = (y * size + x) * 4;
      const iR = (y * size + (size - 1 - x)) * 4;
      for (let c = 0; c < 3; c++) {
        const avg = (rgba[iL + c] + rgba[iR + c]) * 0.5;
        out[iL + c] = clamp255(avg * (1 - t) + rgba[iL + c] * t);
        out[iR + c] = clamp255(avg * (1 - t) + rgba[iR + c] * t);
      }
    }
  }
  const tmp = Buffer.from(out);
  // Vertical wrap blend
  for (let y = 0; y < b; y++) {
    const t = 0.5 - 0.5 * Math.cos((Math.PI * y) / b);
    for (let x = 0; x < size; x++) {
      const iT = (y * size + x) * 4;
      const iB = ((size - 1 - y) * size + x) * 4;
      for (let c = 0; c < 3; c++) {
        const avg = (tmp[iT + c] + tmp[iB + c]) * 0.5;
        out[iT + c] = clamp255(avg * (1 - t) + tmp[iT + c] * t);
        out[iB + c] = clamp255(avg * (1 - t) + tmp[iB + c] * t);
      }
    }
  }
  return out;
}

/** Normalize heightmap linearly to [0, 1] using soft percentile clip to prevent outliers flattening relief. */
function normalizeHeight(src) {
  const sample = [];
  const step = Math.max(1, Math.floor(src.length / 16384));
  for (let i = 0; i < src.length; i += step) sample.push(src[i]);
  sample.sort((a, b) => a - b);
  const lo = sample[Math.floor(sample.length * 0.02)];
  const hi = sample[Math.floor(sample.length * 0.98)];
  const span = Math.max(0.05, hi - lo);
  const dst = new Float32Array(src.length);
  for (let i = 0; i < src.length; i++) dst[i] = clamp01((src[i] - lo) / span);
  return dst;
}

/** Save raw RGB/RGBA buffers as WebP maps via sharp. */
async function writeMapSet(id, albedoBuf, albedoChannels, normalBuf, ormBuf, meta = {}) {
  const albedoPath = join(OUT_DIR, `${id}_albedo.webp`);
  const normalPath = join(OUT_DIR, `${id}_normal.webp`);
  const ormPath = join(OUT_DIR, `${id}_orm.webp`);

  await sharp(albedoBuf, { raw: { width: SIZE, height: SIZE, channels: albedoChannels } })
    .webp({ quality: WEBP_QUALITY, alphaQuality: 90, effort: 5 })
    .toFile(albedoPath);

  await sharp(normalBuf, { raw: { width: SIZE, height: SIZE, channels: 3 } })
    .webp({ quality: NORMAL_QUALITY, effort: 5 })
    .toFile(normalPath);

  await sharp(ormBuf, { raw: { width: SIZE, height: SIZE, channels: 3 } })
    .webp({ quality: ORM_QUALITY, effort: 5 })
    .toFile(ormPath);

  const sizes = {
    albedoBytes: statSync(albedoPath).size,
    normalBytes: statSync(normalPath).size,
    ormBytes: statSync(ormPath).size,
  };
  sizes.totalBytes = sizes.albedoBytes + sizes.normalBytes + sizes.ormBytes;
  console.log(
    `  ✓ ${id.padEnd(18)} albedo=${(sizes.albedoBytes / 1024).toFixed(0)}K  normal=${(sizes.normalBytes / 1024).toFixed(0)}K  orm=${(sizes.ormBytes / 1024).toFixed(0)}K  (sum=${(sizes.totalBytes / 1024).toFixed(0)}K)`,
  );
  return {
    id,
    size: SIZE,
    albedo: `assets/pbr-v2/${id}_albedo.webp`,
    normal: `assets/pbr-v2/${id}_normal.webp`,
    orm: `assets/pbr-v2/${id}_orm.webp`,
    alphaCutout: albedoChannels === 4,
    ...meta,
    ...sizes,
  };
}

/** Load source PNG, center-crop to square if rectangular, resize to 1024×1024 RGBA raw. */
async function loadSquareRGBA(filename) {
  const full = join(SRC_DIR, filename);
  if (!existsSync(full)) throw new Error(`Missing source plate: ${full}`);
  const img = sharp(full);
  const info = await img.metadata();
  const w = info.width ?? SIZE;
  const h = info.height ?? SIZE;
  const side = Math.min(w, h);
  const left = Math.floor((w - side) / 2);
  const top = Math.floor((h - side) / 2);
  const { data } = await img
    .extract({ left, top, width: side, height: side })
    .resize(SIZE, SIZE, { kernel: "lanczos3" })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return data;
}

async function run() {
  console.log(`[pbr-v2] Building 1024×1024 WebP PBR texture sets -> ${OUT_DIR}`);
  const sets = [];

  // 1. ASPHALT — authentic fine-grain dark-charcoal Taiwanese asphalt (#3a3d42–#50545a, zero cobblestone/slate blue!)
  {
    const raw = await loadSquareRGBA("asphalt-height.png");
    const hRaw = extractLuminance(raw, SIZE);
    // Tile asphalt-height 4×4 in frequency + blend crisp fine micro-grit so grain reads as
    // realistic highway/depot aggregate instead of oversized cobblestone pebbles!
    const hTile = new Float32Array(SIZE * SIZE);
    for (let y = 0; y < SIZE; y++) {
      const sy = (y * 4) % SIZE;
      for (let x = 0; x < SIZE; x++) {
        const sx = (x * 4) % SIZE;
        hTile[y * SIZE + x] = hRaw[sy * SIZE + sx];
      }
    }
    const hNorm = normalizeHeight(hTile);
    const hFine = tileableNoise(SIZE, 96, 37);
    const hGrit = tileableNoise(SIZE, 224, 59);
    const patchNoise = tileableNoise(SIZE, 4, 11);
    const macroNoise = tileableNoise(SIZE, 8, 23);

    const hBlended = new Float32Array(SIZE * SIZE);
    const albedo = Buffer.alloc(SIZE * SIZE * 3);
    const orm = Buffer.alloc(SIZE * SIZE * 3);
    for (let y = 0; y < SIZE; y++) {
      // Very subtle tire-track sheen variation
      const uTrack = Math.sin((y / SIZE) * Math.PI * 2 * 2) * 0.5 + 0.5;
      for (let x = 0; x < SIZE; x++) {
        const i = y * SIZE + x;
        const h = hNorm[i] * 0.28 + hFine[i] * 0.42 + hGrit[i] * 0.30;
        hBlended[i] = h;
        const patch = patchNoise[i];
        const mac = macroNoise[i];
        const tireWear = 0.06 * Math.pow(uTrack, 2.4) * (0.55 + 0.45 * patch);
        // Smooth weathered charcoal (#3a3d42 .. #54585f) with fine aggregate speckle
        const lum = 0.235 + (h - 0.5) * 0.075 + (patch - 0.5) * 0.048 + (mac - 0.5) * 0.032 - tireWear * 0.035;
        const r = lum * 1.00;
        const g = lum * 1.00;
        const b = lum * 1.01;
        const o3 = i * 3;
        albedo[o3 + 0] = clamp255(r * 255);
        albedo[o3 + 1] = clamp255(g * 255);
        albedo[o3 + 2] = clamp255(b * 255);

        const ao = clamp01(0.86 + h * 0.14);
        const rough = clamp01(0.84 - (h - 0.5) * 0.12 - tireWear * 0.18 + (patch - 0.5) * 0.06);
        orm[o3 + 0] = clamp255(ao * 255);
        orm[o3 + 1] = clamp255(rough * 255);
        orm[o3 + 2] = 0; // non-metallic asphalt
      }
    }
    const normal = buildNormalFromHeight(blurWrapped(hBlended, SIZE, 1), SIZE, 2.1);
    sets.push(await writeMapSet("asphalt", albedo, 3, normal, orm, {
      source: "asphalt-height.png (4× tiled fine-grain + micro-grit)",
      roughnessRange: [0.68, 0.92],
      metallicRange: [0.0, 0.0],
      normalStrength: 2.1,
    }));
  }

  // 2. CONCRETE WALL (seamless base) + 3. CONCRETE APRON (with expansion-joint slab grid!)
  {
    const raw = await loadSquareRGBA("concrete-wall-seamless.png");
    const lum = extractLuminance(raw, SIZE);
    const hNorm = normalizeHeight(blurWrapped(lum, SIZE, 1));
    const macro = tileableNoise(SIZE, 5, 7);

    // 2a. concrete-wall
    const wAlbedo = Buffer.alloc(SIZE * SIZE * 3);
    const wOrm = Buffer.alloc(SIZE * SIZE * 3);
    for (let i = 0; i < SIZE * SIZE; i++) {
      const o4 = i * 4;
      const o3 = i * 3;
      const m = 0.92 + macro[i] * 0.14;
      // Slightly cooler weathered coastal concrete
      wAlbedo[o3 + 0] = clamp255(raw[o4 + 0] * m * 0.96);
      wAlbedo[o3 + 1] = clamp255(raw[o4 + 1] * m * 0.96);
      wAlbedo[o3 + 2] = clamp255(raw[o4 + 2] * m * 0.95);
      const ao = clamp01(0.78 + hNorm[i] * 0.22);
      const rough = clamp01(0.82 - (hNorm[i] - 0.5) * 0.14 + (macro[i] - 0.5) * 0.08);
      wOrm[o3 + 0] = clamp255(ao * 255);
      wOrm[o3 + 1] = clamp255(rough * 255);
      wOrm[o3 + 2] = 0;
    }
    const wNormal = buildNormalFromHeight(hNorm, SIZE, 3.6);
    sets.push(await writeMapSet("concrete-wall", wAlbedo, 3, wNormal, wOrm, {
      source: "concrete-wall-seamless.png",
      roughnessRange: [0.71, 0.93],
      metallicRange: [0.0, 0.0],
      normalStrength: 3.6,
    }));

    // 2b. concrete-apron — 2×2 expansion-joint concrete slabs per tile with edge chamfer wear
    const aAlbedo = Buffer.alloc(SIZE * SIZE * 3);
    const aHeight = new Float32Array(SIZE * SIZE);
    const aOrm = Buffer.alloc(SIZE * SIZE * 3);
    const slabs = 2;
    const slabPx = SIZE / slabs;
    for (let y = 0; y < SIZE; y++) {
      const sy = Math.floor(y / slabPx);
      const ly = y % slabPx;
      const distY = Math.min(ly, slabPx - 1 - ly);
      for (let x = 0; x < SIZE; x++) {
        const sx = Math.floor(x / slabPx);
        const lx = x % slabPx;
        const distX = Math.min(lx, slabPx - 1 - lx);
        const edgeDist = Math.min(distX, distY);
        const i = y * SIZE + x;
        const o4 = i * 4;
        const o3 = i * 3;

        const panelTone = 0.91 + hash2(sx * 13 + 3, sy * 29 + 5) * 0.11;
        // Recessed expansion joint: 3px dark groove + 7px chamfer/wear halo
        let jointDark = 1.0;
        let grooveDepth = 0.0;
        let edgeAO = 1.0;
        if (edgeDist < 2.2) {
          jointDark = 0.34;
          grooveDepth = -0.82;
          edgeAO = 0.38;
        } else if (edgeDist < 5.0) {
          const t = (edgeDist - 2.2) / 2.8;
          jointDark = 0.56 + 0.44 * t;
          grooveDepth = -0.35 * (1 - t);
          edgeAO = 0.62 + 0.38 * t;
        } else if (edgeDist < 14.0) {
          // Subtle chipped bright concrete edge highlight + moisture stain
          const t = (edgeDist - 5.0) / 9.0;
          jointDark = 0.95 + 0.05 * t + (1 - t) * 0.04 * (macro[i] - 0.3);
          edgeAO = 0.90 + 0.10 * t;
        }
        const m = panelTone * (0.86 + macro[i] * 0.18) * jointDark;
        aAlbedo[o3 + 0] = clamp255(raw[o4 + 0] * m * 0.86);
        aAlbedo[o3 + 1] = clamp255(raw[o4 + 1] * m * 0.86);
        aAlbedo[o3 + 2] = clamp255(raw[o4 + 2] * m * 0.84);

        aHeight[i] = clamp01(hNorm[i] * 0.55 + 0.45 + grooveDepth * 0.48);
        const ao = clamp01((0.80 + hNorm[i] * 0.20) * edgeAO);
        const rough = clamp01(0.76 + (edgeDist < 6 ? 0.16 : 0) + (macro[i] - 0.5) * 0.12 - (hNorm[i] - 0.5) * 0.10);
        aOrm[o3 + 0] = clamp255(ao * 255);
        aOrm[o3 + 1] = clamp255(rough * 255);
        aOrm[o3 + 2] = 0;
      }
    }
    const aNormal = buildNormalFromHeight(aHeight, SIZE, 5.8);
    sets.push(await writeMapSet("concrete-apron", aAlbedo, 3, aNormal, aOrm, {
      source: "concrete-wall-seamless.png (synthesized 2×2 expansion joints)",
      roughnessRange: [0.68, 0.94],
      metallicRange: [0.0, 0.0],
      normalStrength: 5.8,
    }));
  }

  // 4. BUILDING FACADE (square crop from 2720×1530, seamless edge blend)
  {
    const raw0 = await loadSquareRGBA("building-facade.png");
    const raw = makeSeamlessRGBA(raw0, SIZE, 0.06);
    const lum = extractLuminance(raw, SIZE);
    const hNorm = normalizeHeight(blurWrapped(lum, SIZE, 1));
    const albedo = Buffer.alloc(SIZE * SIZE * 3);
    const orm = Buffer.alloc(SIZE * SIZE * 3);
    for (let i = 0; i < SIZE * SIZE; i++) {
      const o4 = i * 4;
      const o3 = i * 3;
      const r = raw[o4 + 0];
      const g = raw[o4 + 1];
      const b = raw[o4 + 2];
      albedo[o3 + 0] = clamp255(r * 0.96);
      albedo[o3 + 1] = clamp255(g * 0.96);
      albedo[o3 + 2] = clamp255(b * 0.95);
      // Darker pixels tend to be recessed window glass -> slightly lower roughness!
      const isGlass = lum[i] < 0.28;
      const ao = clamp01(0.70 + hNorm[i] * 0.30);
      const rough = isGlass ? 0.18 : clamp01(0.84 - hNorm[i] * 0.14);
      const metal = isGlass ? 0.12 : 0.0;
      orm[o3 + 0] = clamp255(ao * 255);
      orm[o3 + 1] = clamp255(rough * 255);
      orm[o3 + 2] = clamp255(metal * 255);
    }
    const normal = buildNormalFromHeight(hNorm, SIZE, 4.4);
    sets.push(await writeMapSet("building-facade", albedo, 3, normal, orm, {
      source: "building-facade.png",
      roughnessRange: [0.18, 0.84],
      metallicRange: [0.0, 0.12],
      normalStrength: 4.4,
    }));
  }

  // 5. CORRUGATED METAL (galvanized roof ribs, authentic metallic sheen)
  {
    const raw = await loadSquareRGBA("corrugated-metal-seamless.png");
    const lum = extractLuminance(raw, SIZE);
    const hNorm = normalizeHeight(blurWrapped(lum, SIZE, 1));
    const macro = tileableNoise(SIZE, 6, 41);
    const albedo = Buffer.alloc(SIZE * SIZE * 3);
    const orm = Buffer.alloc(SIZE * SIZE * 3);
    for (let i = 0; i < SIZE * SIZE; i++) {
      const o4 = i * 4;
      const o3 = i * 3;
      albedo[o3 + 0] = clamp255(raw[o4 + 0] * 0.92);
      albedo[o3 + 1] = clamp255(raw[o4 + 1] * 0.93);
      albedo[o3 + 2] = clamp255(raw[o4 + 2] * 0.94);
      const ao = clamp01(0.68 + hNorm[i] * 0.32);
      const rough = clamp01(0.38 + (1 - hNorm[i]) * 0.18 + (macro[i] - 0.5) * 0.12);
      const metal = clamp01(0.72 + (macro[i] - 0.5) * 0.18);
      orm[o3 + 0] = clamp255(ao * 255);
      orm[o3 + 1] = clamp255(rough * 255);
      orm[o3 + 2] = clamp255(metal * 255);
    }
    const normal = buildNormalFromHeight(hNorm, SIZE, 6.2);
    sets.push(await writeMapSet("corrugated-metal", albedo, 3, normal, orm, {
      source: "corrugated-metal-seamless.png",
      roughnessRange: [0.32, 0.62],
      metallicRange: [0.63, 0.81],
      normalStrength: 6.2,
    }));
  }

  // 6. GRASS FIELD (shifted gently toward lush humid subtropical East-Taiwan green!)
  {
    const raw = await loadSquareRGBA("grass-field-seamless.png");
    const lum = extractLuminance(raw, SIZE);
    const hNorm = normalizeHeight(blurWrapped(lum, SIZE, 1));
    const macro = tileableNoise(SIZE, 5, 53);
    const albedo = Buffer.alloc(SIZE * SIZE * 3);
    const orm = Buffer.alloc(SIZE * SIZE * 3);
    for (let i = 0; i < SIZE * SIZE; i++) {
      const o4 = i * 4;
      const o3 = i * 3;
      const r = raw[o4 + 0] / 255;
      const g = raw[o4 + 1] / 255;
      const b = raw[o4 + 2] / 255;
      // Blend earthy dry tint toward vibrant coastal emerald/olive without losing natural blade contrast
      const l = 0.25 * r + 0.60 * g + 0.15 * b;
      const nr = l * 0.52 + r * 0.22;
      const ng = l * 0.96 + g * 0.16;
      const nb = l * 0.34 + b * 0.12;
      const m = 0.82 + macro[i] * 0.22;
      albedo[o3 + 0] = clamp255(nr * m * 255);
      albedo[o3 + 1] = clamp255(ng * m * 255);
      albedo[o3 + 2] = clamp255(nb * m * 255);

      const ao = clamp01(0.62 + hNorm[i] * 0.38);
      const rough = clamp01(0.86 + (1 - hNorm[i]) * 0.08);
      orm[o3 + 0] = clamp255(ao * 255);
      orm[o3 + 1] = clamp255(rough * 255);
      orm[o3 + 2] = 0;
    }
    const normal = buildNormalFromHeight(hNorm, SIZE, 4.0);
    sets.push(await writeMapSet("grass-field", albedo, 3, normal, orm, {
      source: "grass-field-seamless.png",
      roughnessRange: [0.86, 0.94],
      metallicRange: [0.0, 0.0],
      normalStrength: 4.0,
    }));
  }

  // 7. GRAVEL & DIRT SHOULDER
  {
    const raw = await loadSquareRGBA("gravel-dirt-seamless.png");
    const lum = extractLuminance(raw, SIZE);
    const hNorm = normalizeHeight(blurWrapped(lum, SIZE, 1));
    const albedo = Buffer.alloc(SIZE * SIZE * 3);
    const orm = Buffer.alloc(SIZE * SIZE * 3);
    for (let i = 0; i < SIZE * SIZE; i++) {
      const o4 = i * 4;
      const o3 = i * 3;
      albedo[o3 + 0] = clamp255(raw[o4 + 0] * 0.92);
      albedo[o3 + 1] = clamp255(raw[o4 + 1] * 0.91);
      albedo[o3 + 2] = clamp255(raw[o4 + 2] * 0.90);
      const ao = clamp01(0.66 + hNorm[i] * 0.34);
      const rough = clamp01(0.88 - (hNorm[i] - 0.5) * 0.12);
      orm[o3 + 0] = clamp255(ao * 255);
      orm[o3 + 1] = clamp255(rough * 255);
      orm[o3 + 2] = 0;
    }
    const normal = buildNormalFromHeight(hNorm, SIZE, 5.0);
    sets.push(await writeMapSet("gravel-dirt", albedo, 3, normal, orm, {
      source: "gravel-dirt-seamless.png",
      roughnessRange: [0.82, 0.94],
      metallicRange: [0.0, 0.0],
      normalStrength: 5.0,
    }));
  }

  // 8. ROCK CLIFF
  {
    const raw = await loadSquareRGBA("rock-cliff-seamless.png");
    const lum = extractLuminance(raw, SIZE);
    const hNorm = normalizeHeight(blurWrapped(lum, SIZE, 1));
    const albedo = Buffer.alloc(SIZE * SIZE * 3);
    const orm = Buffer.alloc(SIZE * SIZE * 3);
    for (let i = 0; i < SIZE * SIZE; i++) {
      const o4 = i * 4;
      const o3 = i * 3;
      albedo[o3 + 0] = clamp255(raw[o4 + 0] * 0.94);
      albedo[o3 + 1] = clamp255(raw[o4 + 1] * 0.94);
      albedo[o3 + 2] = clamp255(raw[o4 + 2] * 0.94);
      const ao = clamp01(0.60 + hNorm[i] * 0.40);
      const rough = clamp01(0.85 - (hNorm[i] - 0.5) * 0.16);
      orm[o3 + 0] = clamp255(ao * 255);
      orm[o3 + 1] = clamp255(rough * 255);
      orm[o3 + 2] = 0;
    }
    const normal = buildNormalFromHeight(hNorm, SIZE, 5.6);
    sets.push(await writeMapSet("rock-cliff", albedo, 3, normal, orm, {
      source: "rock-cliff-seamless.png",
      roughnessRange: [0.77, 0.93],
      metallicRange: [0.0, 0.0],
      normalStrength: 5.6,
    }));
  }

  // 9. RUSTY / WEATHERED STEEL
  {
    const raw = await loadSquareRGBA("rusty-steel-seamless.png");
    const lum = extractLuminance(raw, SIZE);
    const hNorm = normalizeHeight(blurWrapped(lum, SIZE, 1));
    const albedo = Buffer.alloc(SIZE * SIZE * 3);
    const orm = Buffer.alloc(SIZE * SIZE * 3);
    for (let i = 0; i < SIZE * SIZE; i++) {
      const o4 = i * 4;
      const o3 = i * 3;
      const r = raw[o4 + 0];
      const g = raw[o4 + 1];
      const b = raw[o4 + 2];
      albedo[o3 + 0] = r;
      albedo[o3 + 1] = g;
      albedo[o3 + 2] = b;
      // Rustier pixels (high R vs B) are rougher & dielectric; cooler steel pixels are shinier & metallic
      const rustMask = clamp01((r - b) / 48);
      const ao = clamp01(0.72 + hNorm[i] * 0.28);
      const rough = clamp01(0.42 + rustMask * 0.44 + (1 - hNorm[i]) * 0.10);
      const metal = clamp01(0.84 * (1 - rustMask * 0.85));
      orm[o3 + 0] = clamp255(ao * 255);
      orm[o3 + 1] = clamp255(rough * 255);
      orm[o3 + 2] = clamp255(metal * 255);
    }
    const normal = buildNormalFromHeight(hNorm, SIZE, 4.8);
    sets.push(await writeMapSet("rusty-steel", albedo, 3, normal, orm, {
      source: "rusty-steel-seamless.png",
      roughnessRange: [0.42, 0.92],
      metallicRange: [0.12, 0.84],
      normalStrength: 4.8,
    }));
  }

  // 10. TREE FOLIAGE (RGBA cutout WebP combining tree-foliage.png + tree-foliage-alpha.png)
  {
    const rgbRaw = await loadSquareRGBA("tree-foliage.png");
    const alphaRaw = await loadSquareRGBA("tree-foliage-alpha.png");
    const lum = extractLuminance(rgbRaw, SIZE);
    const hNorm = normalizeHeight(blurWrapped(lum, SIZE, 1));
    const albedo = Buffer.alloc(SIZE * SIZE * 4);
    const orm = Buffer.alloc(SIZE * SIZE * 3);
    for (let i = 0; i < SIZE * SIZE; i++) {
      const o4 = i * 4;
      const o3 = i * 3;
      const px = i % SIZE;
      const py = (i - px) / SIZE;
      albedo[o4 + 0] = clamp255(rgbRaw[o4 + 0] * 0.98);
      albedo[o4 + 1] = clamp255(Math.min(255, rgbRaw[o4 + 1] * 1.12));
      albedo[o4 + 2] = clamp255(rgbRaw[o4 + 2] * 0.94);
      // WP20.4: Apply organic scalloped botanical spray edge mask so ALL 4 card borders fade cleanly
      // to alpha = 0 (eliminates dark square box silhouettes on banyan/bamboo leaf cards!).
      const nx = (px / (SIZE - 1)) * 2 - 1;
      const ny = (py / (SIZE - 1)) * 2 - 1;
      const ang = Math.atan2(ny, nx);
      const lobe = 0.80 + 0.11 * Math.sin(ang * 7 + 0.4) + 0.06 * Math.cos(ang * 13 - 0.8) + 0.04 * Math.sin(ang * 19 + 1.1);
      const rDist = Math.hypot(nx * 1.02, ny * 1.02);
      const radialMask = clamp01((lobe - rDist) / 0.16);
      // Gently break up dark solid interior holes using luminance softness near outer ring
      const lumEdge = rDist > lobe - 0.24 ? clamp01((lum[i] - 0.08) * 3.8) : 1.0;
      const aMask = clamp255(alphaRaw[o4 + 3] * radialMask * (rDist > lobe - 0.22 ? lumEdge : 1.0));
      albedo[o4 + 3] = aMask;
      const ao = clamp01(0.62 + hNorm[i] * 0.38);
      const rough = clamp01(0.60 + (1 - hNorm[i]) * 0.18);
      orm[o3 + 0] = clamp255(ao * 255);
      orm[o3 + 1] = clamp255(rough * 255);
      orm[o3 + 2] = 0;
    }
    const normal = buildNormalFromHeight(hNorm, SIZE, 3.2);
    sets.push(await writeMapSet("tree-foliage", albedo, 4, normal, orm, {
      source: "tree-foliage.png + tree-foliage-alpha.png",
      roughnessRange: [0.62, 0.80],
      metallicRange: [0.0, 0.0],
      normalStrength: 3.2,
    }));
  }

  const totalBytes = sets.reduce((sum, s) => sum + s.totalBytes, 0);
  const manifest = {
    version: "2.0.0-dev",
    generatedAt: new Date().toISOString(),
    resolution: SIZE,
    format: "webp",
    totalBytes,
    totalMB: Number((totalBytes / (1024 * 1024)).toFixed(2)),
    sets,
  };
  writeFileSync(join(OUT_DIR, "manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(`[pbr-v2] Done! ${sets.length} sets, total = ${manifest.totalMB} MB (limit <= 12.0 MB)`);
  if (totalBytes > 12 * 1024 * 1024) {
    throw new Error(`pbr-v2 exceeds 12 MB budget: ${manifest.totalMB} MB`);
  }
}

run().catch((err) => {
  console.error("[pbr-v2] FAILED:", err);
  process.exit(1);
});
