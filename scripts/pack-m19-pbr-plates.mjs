#!/usr/bin/env node
/**
 * Milestone 19 (v3.4-dev) — Nano Banana 3 2K PBR Plate Offline Packer.
 *
 * Packs the 4 verified 2048x2048 NB3 master PNGs into runtime PBR triplets:
 *   - 1024x1024 albedo (sRGB PNG)
 *   - 1024x1024 normal_gl (OPENGL_PLUS_Y, linear RGB PNG)
 *   - 512x512   ORM (R=AO, G=Roughness, B=Metallic, linear RGB PNG)
 *   - 3.0 MiB (3,145,808 B) BC7 mipmapped each (12 maps total, 12.0 MiB catalog)
 *
 * Emits `public/textures/m19/m19_pbr_packed_manifest.json`.
 */

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import sharp from 'sharp';

const PLATE_SPECS = [
  {
    plateId: 'pbr_tw_liushishi_daylily_basalt_2k',
    zone: 'DAYLILY_RIDGE_SWITCHBACK',
    zoneBit: 1 << 0,
    isAtlas: false,
    wrapMode: 'both',
    residencyPriority: 6,
    estimatedVramMb: 3.0,
    normalStrength: 3.0,
    aoMin: 0.48,
    aoMax: 0.98,
    roughMin: 0.38,
    roughMax: 0.94,
    metalMin: 0.0,
    metalMax: 0.05,
  },
  {
    plateId: 'pbr_tw_agri_coop_precool_concrete_2k',
    zone: 'AGRI_COOP_COLDCHAIN',
    zoneBit: 1 << 1,
    isAtlas: false,
    wrapMode: 'x',
    residencyPriority: 5,
    estimatedVramMb: 3.0,
    normalStrength: 2.7,
    aoMin: 0.54,
    aoMax: 0.99,
    roughMin: 0.30,
    roughMax: 0.92,
    metalMin: 0.0,
    metalMax: 0.78,
  },
  {
    plateId: 'pbr_tw_morning_market_wet_alley_2k',
    zone: 'MORNING_MARKET_ALLEY',
    zoneBit: 1 << 2,
    isAtlas: false,
    wrapMode: 'y',
    residencyPriority: 5,
    estimatedVramMb: 3.0,
    normalStrength: 2.9,
    aoMin: 0.50,
    aoMax: 0.98,
    roughMin: 0.22,
    roughMax: 0.90,
    metalMin: 0.0,
    metalMax: 0.82,
  },
  {
    plateId: 'pbr_tw_valley_market_school_atlas_2k',
    zone: 'SCHOOL_LANE_CUTOFF',
    zoneBit: 15,
    isAtlas: true,
    wrapMode: 'none',
    residencyPriority: 4,
    estimatedVramMb: 3.0,
    normalStrength: 2.0,
    aoMin: 0.60,
    aoMax: 0.99,
    roughMin: 0.32,
    roughMax: 0.92,
    metalMin: 0.0,
    metalMax: 0.84,
  },
];

function computeMipmappedVramBytes(sizePx, bc7Compressed) {
  let w = Math.max(1, sizePx | 0);
  let h = Math.max(1, sizePx | 0);
  let total = 0;
  while (true) {
    if (bc7Compressed) {
      const bx = Math.max(1, Math.ceil(w / 4));
      const by = Math.max(1, Math.ceil(h / 4));
      total += bx * by * 16;
    } else {
      total += w * h * 4;
    }
    if (w === 1 && h === 1) break;
    w = Math.max(1, w >> 1);
    h = Math.max(1, h >> 1);
  }
  return total;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function enforcePeriodicSeamless(rgbFloat, w, h, wrapMode, borderFrac = 0.05) {
  if (wrapMode === 'none') return rgbFloat;
  const out = new Float32Array(rgbFloat.length);
  const shiftY = wrapMode === 'both' || wrapMode === 'y' ? h >> 1 : 0;
  const shiftX = wrapMode === 'both' || wrapMode === 'x' ? w >> 1 : 0;

  const mkWeight = (len) => {
    const arr = new Float32Array(len).fill(1);
    const band = Math.max(8, Math.round(len * borderFrac));
    for (let i = 0; i < band; i++) {
      const t = i / Math.max(1, band - 1);
      const r = 0.5 - 0.5 * Math.cos(Math.PI * t);
      arr[i] = r;
      arr[len - 1 - i] = r;
    }
    return arr;
  };
  const wy = wrapMode === 'both' || wrapMode === 'y' ? mkWeight(h) : new Float32Array(h).fill(1);
  const wx = wrapMode === 'both' || wrapMode === 'x' ? mkWeight(w) : new Float32Array(w).fill(1);

  for (let y = 0; y < h; y++) {
    const sy = (y + shiftY) % h;
    const wyv = wy[y];
    for (let x = 0; x < w; x++) {
      const sx = (x + shiftX) % w;
      const k = wyv * wx[x];
      const idx = (y * w + x) * 3;
      const sidx = (sy * w + sx) * 3;
      out[idx] = clamp01(rgbFloat[idx] * k + rgbFloat[sidx] * (1 - k));
      out[idx + 1] = clamp01(rgbFloat[idx + 1] * k + rgbFloat[sidx + 1] * (1 - k));
      out[idx + 2] = clamp01(rgbFloat[idx + 2] * k + rgbFloat[sidx + 2] * (1 - k));
    }
  }
  return out;
}

function extractHeightAndOrm(rgb, w, h, spec) {
  const n = w * h;
  const luma = new Float32Array(n);
  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) {
    const r = rgb[i * 3];
    const g = rgb[i * 3 + 1];
    const b = rgb[i * 3 + 2];
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    luma[i] = l;
    hist[Math.min(255, Math.max(0, Math.round(l * 255)))] += 1;
  }

  let acc = 0;
  let lMin = 0;
  let lMax = 1;
  const p2 = n * 0.02;
  const p98 = n * 0.98;
  for (let b = 0; b < 256; b++) {
    acc += hist[b];
    if (acc >= p2 && lMin === 0) lMin = b / 255;
    if (acc >= p98) {
      lMax = b / 255;
      break;
    }
  }
  const invSpan = 1 / Math.max(lMax - lMin, 1e-4);

  const height = new Float32Array(n);
  const orm = new Float32Array(n * 3);

  for (let y = 0; y < h; y++) {
    const yn = y / h;
    for (let x = 0; x < w; x++) {
      const xn = x / w;
      const i = y * w + x;
      const r = rgb[i * 3];
      const g = rgb[i * 3 + 1];
      const b = rgb[i * 3 + 2];
      const nl = clamp01((luma[i] - lMin) * invSpan);
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = (maxC - minC) / Math.max(maxC, 1e-4);

      height[i] = nl;
      let ao = spec.aoMin + (spec.aoMax - spec.aoMin) * nl;
      let rough = 0.78;
      let metal = 0.0;

      if (spec.plateId === 'pbr_tw_liushishi_daylily_basalt_2k') {
        // Fractured dark volcanic basalt + lush green grass + golden-orange daylily petals + damp humus
        const isGreen = clamp01((g - Math.max(r, b) - 0.03) * 5.0);
        const isPetal = clamp01((r - b - 0.25) * 3.0) * clamp01((g - b - 0.08) * 4.0);
        const isBasalt = (1 - isGreen) * (1 - isPetal) * clamp01((0.28 - sat) * 4.5);
        const basaltRough = 0.42 + 0.34 * (1 - nl);
        const humusRough = 0.78 + 0.16 * (1 - nl);
        const grassRough = 0.54 + 0.24 * (1 - nl);
        const petalRough = 0.46 + 0.18 * (1 - nl);
        rough = humusRough * (1 - isBasalt) + basaltRough * isBasalt;
        rough = rough * (1 - isGreen) + grassRough * isGreen;
        rough = rough * (1 - isPetal) + petalRough * isPetal;
        ao = 0.50 + 0.46 * nl - 0.08 * (1 - nl) * isBasalt;
        metal = isBasalt * 0.04;
      } else if (spec.plateId === 'pbr_tw_agri_coop_precool_concrete_2k') {
        // Horizontal galvanized steel drain channel at y in [0.365..0.438]; yellow safety stripe at y in [0.492..0.535]
        const inDrain = yn >= 0.362 && yn <= 0.440;
        const grateBar = inDrain && nl > 0.24;
        const yellowPaint = clamp01(((r + g) * 0.5 - b - 0.14) / 0.22) * (yn >= 0.48 && yn <= 0.55 ? 1 : 0);
        const dampPatch = clamp01((0.46 - nl) / 0.28) * (inDrain ? 0 : 1);
        rough = (0.74 + 0.16 * nl) * (1 - dampPatch) + 0.38 * dampPatch;
        rough = rough * (1 - yellowPaint) + 0.52 * yellowPaint;
        if (grateBar) {
          rough = 0.32 + 0.16 * (1 - nl);
          metal = 0.76;
          ao = 0.66 + 0.32 * nl;
        } else if (inDrain) {
          rough = 0.78;
          metal = 0.15;
          ao = 0.54;
        } else {
          ao = 0.58 + 0.39 * nl;
        }
      } else if (spec.plateId === 'pbr_tw_morning_market_wet_alley_2k') {
        // Left terracotta sidewalk tiles x in [0..0.178]; vertical cast-iron grate x in [0.20..0.312];
        // white stall line x in [0.36..0.415]; damp dark asphalt x in [0.415..1.0]
        const inTile = xn <= 0.180;
        const inGrate = xn >= 0.200 && xn <= 0.314;
        const grateBar = inGrate && nl > 0.22;
        const dampAsphalt = !inTile && !inGrate ? clamp01((0.42 - nl) / 0.24) : 0;
        const whiteLine = xn >= 0.355 && xn <= 0.420 && nl > 0.64 && sat < 0.16;

        if (grateBar) {
          rough = 0.28 + 0.18 * (1 - nl);
          metal = 0.80;
          ao = 0.60 + 0.36 * nl;
        } else if (inGrate) {
          rough = 0.78;
          metal = 0.20;
          ao = 0.50;
        } else if (inTile) {
          const wetTile = clamp01((0.46 - nl) / 0.24);
          rough = 0.66 * (1 - wetTile) + 0.30 * wetTile;
          ao = 0.56 + 0.40 * nl;
        } else if (whiteLine) {
          rough = 0.64 + 0.16 * (1 - nl);
          ao = 0.70 + 0.26 * nl;
        } else {
          rough = (0.72 + 0.16 * (1 - nl)) * (1 - dampAsphalt) + (0.24 + 0.10 * nl) * dampAsphalt;
          ao = 0.54 + 0.42 * nl;
        }
      } else {
        // 2x2 Valley Market & School Atlas:
        // TL (x<0.5, y<0.5): fluorescent yellow metallic school sign (y<0.165), matte green crosswalk & chevrons
        // TR (x>=0.5, y<0.5): woven blue-white & red-white sun-tarp canvas + brass grommets
        // BL (x<0.5, y>=0.5): kraft produce cartons (y<0.75) + semi-gloss blue HDPE pallet (y>=0.75)
        // BR (x>=0.5, y>=0.5): brushed aluminum 東部 sign (x<0.67), yellow-black concrete culvert (0.67..0.83), galvanized siding (x>0.83)
        ao = 0.66 + 0.32 * nl;
        if (xn < 0.5 && yn < 0.5) {
          if (yn < 0.168) {
            // Retro-reflective fluorescent-yellow aluminum sign
            rough = 0.34 + 0.14 * (1 - nl);
            metal = 0.32;
          } else {
            // Anti-skid road crosswalk & chevron paint
            rough = 0.74 + 0.16 * (1 - nl);
            metal = 0.0;
          }
        } else if (xn >= 0.5 && yn < 0.5) {
          // Sun-tarp canvas + brass grommets
          const grommet = clamp01((r - 0.46) * 3.0) * clamp01((g - 0.40) * 3.0) * clamp01((0.32 - b) * 4.0);
          rough = (0.58 + 0.24 * (1 - nl)) * (1 - grommet) + 0.32 * grommet;
          metal = 0.80 * grommet;
        } else if (xn < 0.5 && yn >= 0.5) {
          if (yn < 0.752) {
            // Kraft corrugated produce carton
            rough = 0.80 + 0.12 * (1 - nl);
            metal = 0.0;
          } else {
            // Molded cobalt-blue HDPE pallet
            rough = 0.38 + 0.18 * (1 - nl);
            metal = 0.04;
          }
        } else {
          if (xn < 0.670) {
            // Brushed aluminum directional sign
            const greenInk = clamp01((g - r - 0.06) * 5.0);
            rough = (0.34 + 0.16 * (1 - nl)) * (1 - greenInk) + 0.52 * greenInk;
            metal = 0.74 * (1 - greenInk);
          } else if (xn < 0.835) {
            // Yellow-black concrete culvert hazard bar
            rough = 0.72 + 0.18 * (1 - nl);
            metal = 0.0;
          } else {
            // Galvanized corrugated farm-shed siding
            const rust = clamp01((r - b - 0.14) * 4.0) * clamp01((0.68 - nl) * 3.0);
            rough = (0.34 + 0.22 * (1 - nl)) * (1 - rust) + 0.86 * rust;
            metal = 0.82 * (1 - rust);
          }
        }
      }

      orm[i * 3] = clamp(ao, spec.aoMin, spec.aoMax);
      orm[i * 3 + 1] = clamp(rough, spec.roughMin, spec.roughMax);
      orm[i * 3 + 2] = clamp(metal, spec.metalMin, spec.metalMax);
    }
  }

  return { height, orm };
}

function sobelHeightToOpenGLNormal(height, w, h, strength, wrapMode) {
  const wrapX = wrapMode === 'both' || wrapMode === 'x';
  const wrapY = wrapMode === 'both' || wrapMode === 'y';
  const sample = (x, y) => {
    const sx = wrapX ? ((x % w) + w) % w : x < 0 ? 0 : x >= w ? w - 1 : x;
    const sy = wrapY ? ((y % h) + h) % h : y < 0 ? 0 : y >= h ? h - 1 : y;
    return height[sy * w + sx];
  };

  const out = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ul = sample(x - 1, y - 1);
      const u = sample(x, y - 1);
      const ur = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const dl = sample(x - 1, y + 1);
      const d = sample(x, y + 1);
      const dr = sample(x + 1, y + 1);

      const dhDx = ur + 2 * r + dr - (ul + 2 * l + dl);
      const dhDrow = dl + 2 * d + dr - (ul + 2 * u + ur);
      // OpenGL +Y normal: +Y points UP (row decreases), so ny = +strength * dhDrow
      const nx = -strength * dhDx;
      const ny = strength * dhDrow;
      const nz = 1.0;
      const invLen = 1 / Math.max(Math.hypot(nx, ny, nz), 1e-6);

      const idx = (y * w + x) * 3;
      out[idx] = nx * invLen * 0.5 + 0.5;
      out[idx + 1] = ny * invLen * 0.5 + 0.5;
      out[idx + 2] = nz * invLen * 0.5 + 0.5;
    }
  }
  return out;
}

function floatRgbToUint8(arr) {
  const buf = Buffer.allocUnsafe(arr.length);
  for (let i = 0; i < arr.length; i++) {
    buf[i] = Math.min(255, Math.max(0, Math.round(arr[i] * 255)));
  }
  return buf;
}

async function resizeAndSavePng(floatRgb, srcW, srcH, dstSize, outPath, renormalizeNormal = false, ormClampSpec = null) {
  const u8 = floatRgbToUint8(floatRgb);
  let pipeline = sharp(u8, { raw: { width: srcW, height: srcH, channels: 3 } });
  if (srcW !== dstSize || srcH !== dstSize) {
    pipeline = pipeline.resize(dstSize, dstSize, { kernel: 'lanczos3' });
  }
  const { data } = await pipeline.raw().toBuffer({ resolveWithObject: true });

  if (renormalizeNormal) {
    for (let i = 0; i < data.length; i += 3) {
      const nx = data[i] / 127.5 - 1;
      const ny = data[i + 1] / 127.5 - 1;
      const nz = data[i + 2] / 127.5 - 1;
      const inv = 1 / Math.max(Math.hypot(nx, ny, nz), 1e-6);
      data[i] = Math.min(255, Math.max(0, Math.round((nx * inv * 0.5 + 0.5) * 255)));
      data[i + 1] = Math.min(255, Math.max(0, Math.round((ny * inv * 0.5 + 0.5) * 255)));
      data[i + 2] = Math.min(255, Math.max(0, Math.round((nz * inv * 0.5 + 0.5) * 255)));
    }
  }

  let ormStats = null;
  if (ormClampSpec) {
    const aoLo = Math.round(ormClampSpec.aoMin * 255);
    const aoHi = Math.round(ormClampSpec.aoMax * 255);
    const rLo = Math.round(ormClampSpec.roughMin * 255);
    const rHi = Math.round(ormClampSpec.roughMax * 255);
    const mLo = Math.round(ormClampSpec.metalMin * 255);
    const mHi = Math.round(ormClampSpec.metalMax * 255);
    let aoMinM = 255, aoMaxM = 0, rMinM = 255, rMaxM = 0, mMinM = 255, mMaxM = 0;
    for (let i = 0; i < data.length; i += 3) {
      const a = Math.min(aoHi, Math.max(aoLo, data[i]));
      const r = Math.min(rHi, Math.max(rLo, data[i + 1]));
      const m = Math.min(mHi, Math.max(mLo, data[i + 2]));
      data[i] = a;
      data[i + 1] = r;
      data[i + 2] = m;
      if (a < aoMinM) aoMinM = a;
      if (a > aoMaxM) aoMaxM = a;
      if (r < rMinM) rMinM = r;
      if (r > rMaxM) rMaxM = r;
      if (m < mMinM) mMinM = m;
      if (m > mMaxM) mMaxM = m;
    }
    ormStats = {
      aoMeasuredMinMax: [Number((aoMinM / 255).toFixed(4)), Number((aoMaxM / 255).toFixed(4))],
      roughnessMeasuredMinMax: [Number((rMinM / 255).toFixed(4)), Number((rMaxM / 255).toFixed(4))],
      metallicMeasuredMinMax: [Number((mMinM / 255).toFixed(4)), Number((mMaxM / 255).toFixed(4))],
    };
  }

  const pngBuf = await sharp(data, { raw: { width: dstSize, height: dstSize, channels: 3 } })
    .png({ compressionLevel: 6 })
    .toBuffer();
  writeFileSync(outPath, pngBuf);
  const sha256 = createHash('sha256').update(pngBuf).digest('hex');
  return { bytes: pngBuf.length, sha256, ormStats };
}

function parseArgs(argv) {
  let inDir = '/tmp/m19_v340_inputs/nb3_plates';
  let outDir = 'public/textures/m19';
  let albedoNormalSize = 1024;
  let ormSize = 512;
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--in-dir' && argv[i + 1]) inDir = argv[++i];
    else if (argv[i] === '--out-dir' && argv[i + 1]) outDir = argv[++i];
    else if (argv[i] === '--albedo-normal-size' && argv[i + 1]) albedoNormalSize = Number(argv[++i]);
    else if (argv[i] === '--orm-size' && argv[i + 1]) ormSize = Number(argv[++i]);
  }
  return { inDir, outDir, albedoNormalSize, ormSize };
}

async function main() {
  const { inDir, outDir, albedoNormalSize, ormSize } = parseArgs(process.argv);
  mkdirSync(outDir, { recursive: true });

  const bc7An = computeMipmappedVramBytes(albedoNormalSize, true);
  const bc7Orm = computeMipmappedVramBytes(ormSize, true);
  const rgbaAn = computeMipmappedVramBytes(albedoNormalSize, false);
  const rgbaOrm = computeMipmappedVramBytes(ormSize, false);
  const plateBc7 = 2 * bc7An + bc7Orm;
  const plateRgba = 2 * rgbaAn + rgbaOrm;

  const plateReports = [];
  let totalDiskBytes = 0;
  let totalBc7Bytes = 0;
  let totalRgbaBytes = 0;
  let totalEstVramMb = 0;

  for (const spec of PLATE_SPECS) {
    const srcPath = path.join(inDir, `${spec.plateId}.png`);
    const srcRawFile = readFileSync(srcPath);
    const sourceSha256 = createHash('sha256').update(srcRawFile).digest('hex');

    const { data, info } = await sharp(srcRawFile)
      .resize(2048, 2048, { kernel: 'lanczos3' })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const w = info.width;
    const h = info.height;
    let masterRgb = new Float32Array(w * h * 3);
    for (let i = 0; i < data.length; i++) {
      masterRgb[i] = data[i] / 255;
    }

    if (spec.wrapMode !== 'none') {
      masterRgb = enforcePeriodicSeamless(masterRgb, w, h, spec.wrapMode);
    }

    const { height, orm } = extractHeightAndOrm(masterRgb, w, h, spec);
    const normalGl = sobelHeightToOpenGLNormal(height, w, h, spec.normalStrength, spec.wrapMode);

    const albFile = `${spec.plateId}_albedo.png`;
    const nrmFile = `${spec.plateId}_normal_gl.png`;
    const ormFile = `${spec.plateId}_orm.png`;

    const albRes = await resizeAndSavePng(masterRgb, w, h, albedoNormalSize, path.join(outDir, albFile), false, null);
    const nrmRes = await resizeAndSavePng(normalGl, w, h, albedoNormalSize, path.join(outDir, nrmFile), true, null);
    const ormRes = await resizeAndSavePng(orm, w, h, ormSize, path.join(outDir, ormFile), false, spec);

    const plateDisk = albRes.bytes + nrmRes.bytes + ormRes.bytes;
    totalDiskBytes += plateDisk;
    totalBc7Bytes += plateBc7;
    totalRgbaBytes += plateRgba;
    totalEstVramMb += spec.estimatedVramMb;

    plateReports.push({
      plateId: spec.plateId,
      zone: spec.zone,
      zoneBit: spec.zoneBit,
      isAtlas: spec.isAtlas,
      wrapMode: spec.wrapMode,
      residencyPriority: spec.residencyPriority,
      estimatedVramMb: spec.estimatedVramMb,
      source: `${spec.plateId}.png`,
      sourceSha256,
      seamlessTileable: spec.wrapMode !== 'none',
      watermarkHealedBottomRight: false,
      masterResolutionPx: 2048,
      runtimeAlbedoNormalPx: albedoNormalSize,
      runtimeOrmPx: ormSize,
      normalSpace: 'OPENGL_PLUS_Y',
      ormStats: ormRes.ormStats,
      files: {
        albedo: { filename: albFile, bytes: albRes.bytes, sha256: albRes.sha256 },
        normalGl: { filename: nrmFile, bytes: nrmRes.bytes, sha256: nrmRes.sha256 },
        orm: { filename: ormFile, bytes: ormRes.bytes, sha256: ormRes.sha256 },
      },
      diskTotalBytes: plateDisk,
      estGpuVramBc7MipmappedBytes: plateBc7,
      estGpuVramRgba8MipmappedBytes: plateRgba,
    });
    console.log(`  [PACKED] ${spec.plateId}: disk=${plateDisk} B, bc7=${plateBc7} B, orm=${JSON.stringify(ormRes.ormStats)}`);
  }

  const manifest = {
    schemaVersion: 'm19.pbr-packed-manifest.v1',
    masterResolutionPx: 2048,
    runtimeAlbedoNormalPx: albedoNormalSize,
    runtimeOrmPx: ormSize,
    normalSpace: 'OPENGL_PLUS_Y',
    plateCount: plateReports.length,
    totalTextureMaps: plateReports.length * 3,
    totalDiskBytes,
    totalEstGpuVramBc7MipmappedBytes: totalBc7Bytes,
    totalEstGpuVramBc7MipmappedMiB: Number((totalBc7Bytes / (1024 * 1024)).toFixed(3)),
    totalEstGpuVramRgba8MipmappedBytes: totalRgbaBytes,
    totalEstimatedVramMb: Number(totalEstVramMb.toFixed(2)),
    maxUnifiedResidentPlates: 4,
    maxM19ResidentPlates: 2,
    zoneResidencyModes: {
      DAYLILY_RIDGE_SWITCHBACK: [0, 3],
      AGRI_COOP_COLDCHAIN: [1, 3],
      MORNING_MARKET_ALLEY: [2, 3],
      SCHOOL_LANE_CUTOFF: [2, 3],
      COUNTY193_ORCHARD_LANE: [0, 3],
    },
    plates: plateReports,
  };

  const manifestPath = path.join(outDir, 'm19_pbr_packed_manifest.json');
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log(
    `[M19 PBR] Packed ${manifest.plateCount} plates (${manifest.totalTextureMaps} maps @ ${albedoNormalSize}/${albedoNormalSize}/${ormSize}, disk=${totalDiskBytes} B, estBc7Vram=${manifest.totalEstGpuVramBc7MipmappedMiB} MiB)`,
  );
}

main().catch((err) => {
  console.error('[pack-m19-pbr-plates] FATAL:', err);
  process.exit(1);
});
