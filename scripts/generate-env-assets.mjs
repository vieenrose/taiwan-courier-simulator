/**
 * Reproducible Generator for Phase-5 Prefiltered HDR Environment (.env) & Subtropical 3D LUT (.3dl).
 *
 * Outputs under public/env/:
 *   1. public/env/taiwan-coast.env       — Babylon.js v2 RGBD-encoded prefiltered PMREM cube IBL (128px, 8 mips + SH irradiance)
 *   2. public/env/taiwan-subtropical.3dl — 17x17x17 3D color-grading LUT tuned to humid subtropical East Taiwan greens & asphalt
 *
 * Usage: node scripts/generate-env-assets.mjs
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = resolve(ROOT, "public/env");
mkdirSync(OUT_DIR, { recursive: true });

// ---------------------------------------------------------------------------
// Minimal Pure-Node RGBA PNG Encoder (for Babylon v2 .env RGBD cube faces)
// ---------------------------------------------------------------------------
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = data.length;
  const out = Buffer.alloc(12 + len);
  out.writeUInt32BE(len, 0);
  out.write(type, 4, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + len)), 8 + len);
  return out;
}
function encodePngRGBA(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (stride + 1);
    raw[rowOff] = 0; // filter None
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, rowOff + 1);
  }
  const idat = deflateSync(raw, { level: 6 });
  return Buffer.concat([sig, pngChunk("IHDR", ihdr), pngChunk("IDAT", idat), pngChunk("IEND", Buffer.alloc(0))]);
}

// ---------------------------------------------------------------------------
// East Taiwan Coastal Subtropical HDR Sky Radiance Evaluator (linear HDR RGB)
// ---------------------------------------------------------------------------
// Matches our daytime ~10:15 AM East Taiwan sun (~36 deg elevation over ESE Pacific)
const SUN_DIR = (() => {
  const x = 0.72, y = 0.59, z = -0.365;
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
})();

function hash2(ix, iz) {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
function vnoise2(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm2(x, y) {
  return vnoise2(x, y) * 0.54 + vnoise2(x * 2.1 + 7.3, y * 2.1 - 4.1) * 0.30 + vnoise2(x * 4.3 - 3.7, y * 4.3 + 9.2) * 0.16;
}

/**
 * Evaluate linear HDR radiance (r, g, b) along normalized world direction (dx, dy, dz).
 * Roughness blur (0 = crisp mirror sky, 1 = broad diffuse hemisphere) smooths clouds & sun lobe
 * to produce genuine GGX prefiltered mip levels for PBR metallic/clearcoat reflections!
 */
function evalTaiwanHdrSky(dx, dy, dz, roughness) {
  const sd = Math.max(0, dx * SUN_DIR[0] + dy * SUN_DIR[1] + dz * SUN_DIR[2]);
  const r2 = roughness * roughness;

  // Base humid subtropical Pacific sky gradient (clean misty blue-grey horizon, deep azure zenith)
  let r, g, b;
  if (dy >= -0.05) {
    const elev = Math.max(0, (dy + 0.05) / 1.05);
    const t = Math.pow(elev, 0.56);
    // Clean humid coastal blue-grey horizon -> rich tropical Pacific blue zenith (linear radiance)
    r = 0.78 + (0.14 - 0.78) * t;
    g = 0.90 + (0.36 - 0.90) * t;
    b = 1.04 + (0.96 - 1.04) * t;

    // Coastal cumulus & mountain ridge cloud banks (attenuated by mip roughness)
    const cloudFade = Math.max(0, 1 - roughness * 1.15);
    if (cloudFade > 0.01 && dy > 0.01) {
      const proj = 1.0 / (dy + 0.24);
      const cx = dx * proj * 0.85;
      const cz = dz * proj * 0.85;
      const n = fbm2(cx + 1.8, cz - 0.7);
      const band = Math.max(0, 1 - Math.abs(dy - 0.26) * 2.6);
      const cov = Math.max(0, Math.min(1, (n - 0.44) * 3.1)) * (0.35 + 0.65 * band) * cloudFade;
      // Sunlit cloud tops vs cool humid cloud undersides
      const sunLit = 0.55 + 0.45 * Math.pow(sd, 1.5);
      const cr = 0.95 + 0.75 * sunLit;
      const cg = 0.98 + 0.68 * sunLit;
      const cb = 1.05 + 0.52 * sunLit;
      r = r * (1 - cov) + cr * cov;
      g = g * (1 - cov) + cg * cov;
      b = b * (1 - cov) + cb * cov;
    }

    // Horizon humid mist band (soft blue-grey, NEVER muddy brown)
    const hz = Math.exp(-Math.abs(dy) * (9.0 - roughness * 5.0));
    r = r * (1 - hz * 0.35) + 0.74 * hz * 0.35;
    g = g * (1 - hz * 0.35) + 0.84 * hz * 0.35;
    b = b * (1 - hz * 0.35) + 0.92 * hz * 0.35;
  } else {
    // Ground bounce: east (+X) Pacific ocean sheen, west (-X) lush coastal forest & dark asphalt
    const t = Math.pow(Math.min(1, -dy), 0.55);
    const seaBlend = Math.max(0, Math.min(1, dx * 0.65 + 0.35));
    const landR = 0.22 + (0.09 - 0.22) * t;
    const landG = 0.26 + (0.12 - 0.26) * t;
    const landB = 0.21 + (0.09 - 0.21) * t;
    const seaR = 0.14 + (0.05 - 0.14) * t;
    const seaG = 0.32 + (0.15 - 0.32) * t;
    const seaB = 0.44 + (0.24 - 0.44) * t;
    r = landR * (1 - seaBlend) + seaR * seaBlend;
    g = landG * (1 - seaBlend) + seaG * seaBlend;
    b = landB * (1 - seaBlend) + seaB * seaBlend;
  }

  // Smoothly blend across the horizon for higher roughness mips
  if (roughness > 0.15) {
    const smoothMix = Math.min(0.65, roughness * 0.68);
    const hemiMix = dy * 0.5 + 0.5;
    const avgR = 0.18 + hemiMix * 0.44;
    const avgG = 0.24 + hemiMix * 0.50;
    const avgB = 0.28 + hemiMix * 0.60;
    r = r * (1 - smoothMix) + avgR * smoothMix;
    g = g * (1 - smoothMix) + avgG * smoothMix;
    b = b * (1 - smoothMix) + avgB * smoothMix;
  }

  // Physically energy-conserving GGX sun specular lobe (tight & blazing at mip 0, broad & gentle at rough mips)
  const expCore = Math.max(2.0, 260.0 / (1.0 + r2 * 220.0));
  const ampCore = 12.0 / (1.0 + r2 * 48.0);
  const expGlow = Math.max(1.5, 14.0 / (1.0 + r2 * 10.0));
  const ampGlow = 0.72 / (1.0 + r2 * 3.5);
  const sunRad = Math.pow(sd, expCore) * ampCore + Math.pow(sd, expGlow) * ampGlow;
  r += sunRad * 1.08;
  g += sunRad * 0.96;
  b += sunRad * 0.78;

  return [r, g, b];
}

// Babylon cube face direction mapping (+X, -X, +Y, -Y, +Z, -Z; row 0 = top)
function cubeDir(face, u, v) {
  let x, y, z;
  switch (face) {
    case 0: x = 1; y = -v; z = -u; break;
    case 1: x = -1; y = -v; z = u; break;
    case 2: x = u; y = 1; z = v; break;
    case 3: x = u; y = -1; z = -v; break;
    case 4: x = u; y = -v; z = 1; break;
    default: x = -u; y = -v; z = -1; break;
  }
  const inv = 1 / Math.hypot(x, y, z);
  return [x * inv, y * inv, z * inv];
}

// Exact Babylon.js RGBD encode (matches shaders/helperFunctions.fx toRGBD / fromRGBD)
function toRGBD(r, g, b) {
  const maxRGB = Math.max(1e-5, r, g, b);
  let D = Math.max(255.0 / maxRGB, 1.0);
  D = Math.max(1 / 255, Math.min(1.0, Math.floor(D) / 255.0));
  const enc = (c) => Math.round(Math.pow(Math.max(0, Math.min(1, c * D)), 1 / 2.2) * 255);
  return [enc(r), enc(g), enc(b), Math.round(D * 255)];
}

/**
 * Compute Babylon SphericalPolynomial irradiance directly by solid-angle integration over cube faces.
 * Matches Babylon's `SphericalHarmonics.FromCubeMap` -> `SphericalPolynomial.FromHarmonics`.
 */
function computeSphericalPolynomial() {
  const S = 32;
  const L00 = [0, 0, 0];
  const L1_1 = [0, 0, 0], L10 = [0, 0, 0], L11 = [0, 0, 0];
  const L2_2 = [0, 0, 0], L2_1 = [0, 0, 0], L20 = [0, 0, 0], L21 = [0, 0, 0], L22 = [0, 0, 0];
  let totalWeight = 0;

  for (let f = 0; f < 6; f++) {
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const u = ((x + 0.5) / S) * 2 - 1;
        const v = ((y + 0.5) / S) * 2 - 1;
        const [dx, dy, dz] = cubeDir(f, u, v);
        // Cube texel solid angle weight
        const w = 1.0 / Math.pow(1 + u * u + v * v, 1.5);
        totalWeight += w;

        // Diffuse irradiance uses moderately smooth radiance (clamping extreme sun spike slightly for soft IBL)
        let [r, g, b] = evalTaiwanHdrSky(dx, dy, dz, 0.22);
        r = Math.min(r, 2.2);
        g = Math.min(g, 2.0);
        b = Math.min(b, 1.8);

        const add = (dst, k) => { dst[0] += r * k; dst[1] += g * k; dst[2] += b * k; };
        add(L00, w * 0.282095);
        add(L1_1, w * 0.488603 * dy);
        add(L10, w * 0.488603 * dz);
        add(L11, w * 0.488603 * dx);
        add(L2_2, w * 1.092548 * dx * dy);
        add(L2_1, w * 1.092548 * dy * dz);
        add(L20, w * 0.315392 * (3 * dz * dz - 1));
        add(L21, w * 1.092548 * dx * dz);
        add(L22, w * 0.546274 * (dx * dx - dy * dy));
      }
    }
  }

  const norm = (4 * Math.PI) / totalWeight;
  const scale = (v, s) => [v[0] * s, v[1] * s, v[2] * s];
  const l00 = scale(L00, norm);
  const l1_1 = scale(L1_1, norm);
  const l10 = scale(L10, norm);
  const l11 = scale(L11, norm);
  const l2_2 = scale(L2_2, norm);
  const l2_1 = scale(L2_1, norm);
  const l20 = scale(L20, norm);
  const l21 = scale(L21, norm);
  const l22 = scale(L22, norm);

  // Convert SH to Babylon SphericalPolynomial (per Babylon's sphericalPolynomial.ts)
  // Note: SH -> irradiance convolution factors (A0 = pi, A1 = 2pi/3, A2 = pi/4) normalized by 1/pi
  const xx = scale(l22, 0.546274 * 0.25);
  const yy = scale(l22, -0.546274 * 0.25);
  const zz = scale(l20, 0.946175 * 0.25);
  const x = scale(l11, 0.488603 * (2 / 3));
  const y = scale(l1_1, 0.488603 * (2 / 3));
  const z = scale(l10, 0.488603 * (2 / 3));
  const xy = scale(l2_2, 1.092548 * 0.25);
  const yz = scale(l2_1, 1.092548 * 0.25);
  const zx = scale(l21, 1.092548 * 0.25);

  // Constant term folded evenly into xx, yy, zz (since x^2+y^2+z^2 = 1)
  for (let c = 0; c < 3; c++) {
    const c0 = l00[c] * 0.282095 - l20[c] * 0.315392 * 0.25;
    xx[c] += c0;
    yy[c] += c0;
    zz[c] += c0;
  }

  return { x, y, z, xx, yy, zz, yz, zx, xy };
}

function buildEnvFile() {
  const WIDTH = 128;
  const mipCount = Math.log2(WIDTH); // 7 -> 8 levels (128..1)
  const pngBuffers = [];
  const mipMeta = [];
  let offset = 0;

  for (let mip = 0; mip <= mipCount; mip++) {
    const size = Math.max(1, WIDTH >> mip);
    // Babylon lodGenerationScale = 0.8 maps roughness -> mip level
    const roughness = Math.min(1, mip / (mipCount * 0.85));

    for (let face = 0; face < 6; face++) {
      const rgba = new Uint8Array(size * size * 4);
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          // 2x2 supersampling on higher mips for crisp anti-aliased sun/horizon reflections
          let rr = 0, gg = 0, bb = 0;
          const taps = size >= 16 ? 2 : 1;
          for (let sy = 0; sy < taps; sy++) {
            for (let sx = 0; sx < taps; sx++) {
              const u = ((x + (sx + 0.5) / taps) / size) * 2 - 1;
              const v = ((y + (sy + 0.5) / taps) / size) * 2 - 1;
              const [dx, dy, dz] = cubeDir(face, u, v);
              const [tr, tg, tb] = evalTaiwanHdrSky(dx, dy, dz, roughness);
              rr += tr; gg += tg; bb += tb;
            }
          }
          const inv = 1 / (taps * taps);
          const [er, eg, eb, ed] = toRGBD(rr * inv, gg * inv, bb * inv);
          const o = (y * size + x) * 4;
          rgba[o] = er;
          rgba[o + 1] = eg;
          rgba[o + 2] = eb;
          rgba[o + 3] = ed;
        }
      }
      const png = encodePngRGBA(size, size, rgba);
      pngBuffers.push(png);
      mipMeta.push({ length: png.length, position: offset });
      offset += png.length;
    }
  }

  const info = {
    version: 2,
    width: WIDTH,
    imageType: "image/png",
    irradiance: computeSphericalPolynomial(),
    specular: {
      mipmaps: mipMeta,
      lodGenerationScale: 0.8,
    },
  };

  const magic = Buffer.from([0x86, 0x16, 0x87, 0x96, 0xf6, 0xd6, 0x96, 0x36]);
  const jsonBuf = Buffer.from(JSON.stringify(info) + "\0", "utf8");
  const envBuf = Buffer.concat([magic, jsonBuf, ...pngBuffers]);

  const outPath = resolve(OUT_DIR, "taiwan-coast.env");
  writeFileSync(outPath, envBuf);
  console.log(`Wrote ${outPath} (${(envBuf.length / 1024).toFixed(1)} KB, ${WIDTH}px, ${mipMeta.length} RGBD faces)`);
}

// ---------------------------------------------------------------------------
// Subtropical East Taiwan 17x17x17 3D Color Grading LUT (.3dl)
// ---------------------------------------------------------------------------
function buildSubtropicalLut() {
  const N = 17;
  const MAX_VAL = 4095;
  const lines = [
    "# East Taiwan Humid Subtropical Filmic LUT (17x17x17) for Babylon ColorGradingTexture",
    Array.from({ length: N }, (_, i) => Math.round((i / (N - 1)) * 1023)).join(" "),
  ];

  const clamp01 = (v) => Math.max(0, Math.min(1, v));

  // Matches Babylon colorGradingTexture.js loop: outer R (pixelIndexW), mid G (pixelIndexSlice), inner B (pixelIndexH)
  for (let ri = 0; ri < N; ri++) {
    const r0 = ri / (N - 1);
    for (let gi = 0; gi < N; gi++) {
      const g0 = gi / (N - 1);
      for (let bi = 0; bi < N; bi++) {
        const b0 = bi / (N - 1);

        let r = r0, g = g0, b = b0;
        const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;

        // 1. Gently tame overly electric/cartoon greens into humid subtropical emerald-olive
        const greenExcess = Math.max(0, g - Math.max(r, b));
        if (greenExcess > 0.01) {
          const damp = Math.min(0.24, greenExcess * 0.42);
          g = g * (1 - damp * 0.55) + luma * (damp * 0.55);
          r = r + greenExcess * 0.07; // slight warm olive leaf undertone
          b = b + greenExcess * 0.05; // slight humid atmospheric cyan shift
        }

        // 2. Subtle filmic split-toning: cool atmospheric shadows, natural crisp sunlit highlights
        const shadowW = Math.pow(1 - luma, 2.2);
        const hiW = Math.pow(luma, 2.0);
        r = r - shadowW * 0.014 + hiW * 0.014;
        g = g - shadowW * 0.004 + hiW * 0.007;
        b = b + shadowW * 0.022 - hiW * 0.010;

        // 3. Gentle photographic micro-contrast S-curve (preserves shadow legibility & highlight roll-off)
        const scurve = (x) => {
          const c = clamp01(x);
          const s = c * c * (3 - 2 * c);
          return c * 0.86 + s * 0.14;
        };
        r = scurve(r);
        g = scurve(g);
        b = scurve(b);

        // 4. Subtle global humid desaturation (6% toward natural filmic palette)
        const l2 = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        r = l2 + (r - l2) * 0.94;
        g = l2 + (g - l2) * 0.94;
        b = l2 + (b - l2) * 0.94;

        lines.push(
          `${Math.round(clamp01(r) * MAX_VAL)} ${Math.round(clamp01(g) * MAX_VAL)} ${Math.round(clamp01(b) * MAX_VAL)}`,
        );
      }
    }
  }

  const outPath = resolve(OUT_DIR, "taiwan-subtropical.3dl");
  writeFileSync(outPath, lines.join("\n") + "\n", "utf8");
  console.log(`Wrote ${outPath} (${N}x${N}x${N} 3D LUT)`);
}

buildEnvFile();
buildSubtropicalLut();
