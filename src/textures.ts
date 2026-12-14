import {
  DynamicTexture, Scene, Texture, StandardMaterial, PBRMaterial, Color3,
} from "@babylonjs/core";
import { USE_PBR, USE_DENSE_SCENERY } from "./quality";

/**
 * Procedural canvas texture sets (v2) upgraded by the v5 material pass.
 *
 * v5 adds a procedural PBR pipeline: every major surface's albedo is read
 * back from its canvas, a Sobel height field (luminance) is converted into a
 * tangent-space normal map, and a glTF-style ORM map is derived (R = AO,
 * G = roughness from luminance/contrast + hand-authored base, B = metallic,
 * unused unless a material opts in). This is generated synchronously at boot
 * and costs no network assets. On Low quality the old StandardMaterial sets
 * are returned unchanged (the headless verification path).
 *
 * Synthesized Carbon/Gemini assets under public/textures/generated/ are
 * integrated opportunistically: a fetch probe (content-type must be an image,
 * so the Vite SPA fallback HTML is rejected) swaps the procedural map only
 * when a real image is present. Images are downscaled to <=512 px, edge-blended
 * into a tile-safe tile, and same-image normal/roughness maps are derived.
 * The game never blocks on those assets.
 */

export type SurfaceMaterial = StandardMaterial | PBRMaterial;

function rng(seed: number) {
  let s = seed | 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) | 0;
    return ((s >>> 0) / 4294967296);
  };
}

function canvasTexture(
  scene: Scene,
  name: string,
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): DynamicTexture {
  const tex = new DynamicTexture(name, { width: w, height: h }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  draw(ctx, w, h);
  tex.update();
  tex.anisotropicFilteringLevel = USE_PBR ? 8 : 4;
  return tex;
}

function noiseBump(scene: Scene, name: string, seed: number, base = 128, amp = 70, blotch = 2600, size = 512) {
  const r = rng(seed);
  return canvasTexture(scene, name, size, size, (ctx, w, h) => {
    ctx.fillStyle = `rgb(${base},${base},${base})`;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < blotch; i++) {
      const g = Math.max(0, Math.min(255, base + (r() - 0.5) * 2 * amp));
      ctx.fillStyle = `rgba(${g | 0},${g | 0},${g | 0},0.4)`;
      const s = 1.5 + r() * 4;
      ctx.fillRect(r() * w, r() * h, s, s);
    }
  });
}

function roughTex(scene: Scene, name: string, seed: number, base = 205, amp = 60) {
  const r = rng(seed);
  return canvasTexture(scene, name, 256, 256, (ctx, w, h) => {
    ctx.fillStyle = `rgb(${base},${base},${base})`;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 1600; i++) {
      const g = Math.max(0, Math.min(255, base + (r() - 0.5) * 2 * amp));
      ctx.fillStyle = `rgba(${g | 0},${g | 0},${g | 0},0.5)`;
      ctx.fillRect(r() * w, r() * h, 3 + r() * 10, 3 + r() * 10);
    }
  });
}

// ---------------------------------------------------------------- generated assets
const genProbeCache = new Map<string, Promise<string | null>>();

/** Returns an image URL for the first existing extension, or null. Cached. */
function probeGenerated(base: string): Promise<string | null> {
  const cached = genProbeCache.get(base);
  if (cached) return cached;
  const p = (async () => {
    for (const ext of ["jpg", "png", "webp"]) {
      const url = `textures/generated/${base}.${ext}`;
      try {
        const res = await fetch(url, { method: "GET" });
        const ct = res.headers.get("content-type") ?? "";
        if (!res.ok || !ct.startsWith("image/")) continue;
        return url;
      } catch { /* keep probing / procedural fallback */ }
    }
    return null;
  })();
  genProbeCache.set(base, p);
  return p;
}

function probeFirst(bases: string[]): Promise<string | null> {
  return (async () => {
    for (const base of bases) {
      const url = await probeGenerated(base);
      if (url) return url;
    }
    return null;
  })();
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/** Cross-fade opposite edges so a non-seamless delivered tile does not show a hard repeat. */
function blendEdges(ctx: CanvasRenderingContext2D, w: number, h: number, band = 14) {
  const tmp = document.createElement("canvas");
  tmp.width = w; tmp.height = h;
  tmp.getContext("2d")!.drawImage(ctx.canvas, 0, 0);
  for (let i = 0; i < band; i++) {
    const a = 1 - i / band;
    // right strip blended onto the left edge and vice versa
    ctx.globalAlpha = a * 0.9;
    ctx.drawImage(tmp, w - band + i, 0, 1, h, i, 0, 1, h);
    ctx.drawImage(tmp, i, 0, 1, h, w - band + i, 0, 1, h);
    // bottom strip onto the top edge and vice versa
    ctx.drawImage(tmp, 0, h - band + i, w, 1, 0, i, w, 1);
    ctx.drawImage(tmp, 0, i, w, 1, 0, h - band + i, w, 1);
  }
  ctx.globalAlpha = 1;
}

function textureFromCanvas(scene: Scene, name: string, canvas: HTMLCanvasElement): DynamicTexture {
  const tex = new DynamicTexture(name, { width: canvas.width, height: canvas.height }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.drawImage(canvas, 0, 0);
  tex.update();
  tex.anisotropicFilteringLevel = 8;
  return tex;
}

export interface PbrSurfaceOpts {
  /** material.metallic constant (ORM blue is unused) */
  metallic?: number;
  /** base roughness before the luminance-derived variation */
  roughness?: number;
  /** how much luminance moves roughness (darker = rougher when positive) */
  roughContrast?: number;
  /** Sobel height exaggeration for the normal map */
  normalStrength?: number;
  bumpLevel?: number;
  envIntensity?: number;
  alpha?: number;
  clearCoat?: boolean;
  clearCoatRoughness?: number;
  aoStrength?: number;
  /** uv tile scale for derived maps (copied from albedo when omitted) */
  uScale?: number;
  vScale?: number;
}

interface DerivedMaps {
  normal: DynamicTexture;
  orm: DynamicTexture;
}

/**
 * Sobel height -> tangent-space normal + ORM roughness/AO from one albedo
 * ImageData. Deterministic, synchronous, canvas-backed (no assets).
 */
function deriveMaps(
  scene: Scene,
  name: string,
  img: ImageData,
  opts: PbrSurfaceOpts,
  uScale = 1,
  vScale = 1,
): DerivedMaps {
  const w = img.width, h = img.height;
  const src = img.data;
  const lum = new Float32Array(w * h);
  for (let i = 0, p = 0; i < lum.length; i++, p += 4) {
    lum[i] = (0.2126 * src[p] + 0.7152 * src[p + 1] + 0.0722 * src[p + 2]) / 255;
  }
  // 1-pixel box blur softens aggregate speckle into a readable relief
  const blur = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const ym = ((y - 1 + h) % h) * w, y0 = y * w, yp = ((y + 1) % h) * w;
    for (let x = 0; x < w; x++) {
      const xm = (x - 1 + w) % w, xp = (x + 1) % w;
      blur[y0 + x] = (
        lum[ym + xm] + lum[ym + x] + lum[ym + xp] +
        lum[y0 + xm] + lum[y0 + x] * 2 + lum[y0 + xp] +
        lum[yp + xm] + lum[yp + x] + lum[yp + xp]
      ) / 10;
    }
  }
  const nData = new Uint8ClampedArray(w * h * 4);
  const oData = new Uint8ClampedArray(w * h * 4);
  const strength = opts.normalStrength ?? 3;
  const roughBase = opts.roughness ?? 0.8;
  const roughContrast = opts.roughContrast ?? 0.3;
  const aoStrength = opts.aoStrength ?? 0.18;
  let n = 0;
  for (let y = 0; y < h; y++) {
    const ym = ((y - 1 + h) % h) * w, y0 = y * w, yp = ((y + 1) % h) * w;
    for (let x = 0; x < w; x++) {
      const xm = (x - 1 + w) % w, xp = (x + 1) % w;
      const dx = (blur[y0 + xp] - blur[y0 + xm]) * strength;
      const dy = (blur[yp + x] - blur[ym + x]) * strength;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      nData[n] = Math.round(((-dx * inv) * 0.5 + 0.5) * 255);
      nData[n + 1] = Math.round(((dy * inv) * 0.5 + 0.5) * 255);
      nData[n + 2] = Math.round(((inv) * 0.5 + 0.5) * 255);
      nData[n + 3] = 255;
      const l = blur[y0 + x];
      const rough = Math.max(0.04, Math.min(1, roughBase + (0.5 - l) * roughContrast * 2));
      const ao = Math.max(0.45, Math.min(1, 1 - (1 - l) * aoStrength));
      oData[n] = Math.round(ao * 255);
      oData[n + 1] = Math.round(rough * 255);
      oData[n + 2] = Math.round((opts.metallic ?? 0) * 255);
      oData[n + 3] = 255;
      n += 4;
    }
  }
  const normal = new DynamicTexture(name + "Normal", { width: w, height: h }, scene, true);
  (normal.getContext() as CanvasRenderingContext2D).putImageData(new ImageData(nData, w, h), 0, 0);
  normal.wrapU = Texture.WRAP_ADDRESSMODE; normal.wrapV = Texture.WRAP_ADDRESSMODE;
  normal.uScale = uScale; normal.vScale = vScale;
  normal.gammaSpace = false;
  normal.update();
  const orm = new DynamicTexture(name + "ORM", { width: w, height: h }, scene, true);
  (orm.getContext() as CanvasRenderingContext2D).putImageData(new ImageData(oData, w, h), 0, 0);
  orm.wrapU = Texture.WRAP_ADDRESSMODE; orm.wrapV = Texture.WRAP_ADDRESSMODE;
  orm.uScale = uScale; orm.vScale = vScale;
  orm.gammaSpace = false;
  orm.update();
  return { normal, orm };
}

function applyMaps(scene: Scene, mat: PBRMaterial, name: string, img: ImageData, opts: PbrSurfaceOpts) {
  const albedo = mat.albedoTexture as DynamicTexture | Texture | null;
  const uScale = opts.uScale ?? (albedo as Texture | null)?.uScale ?? 1;
  const vScale = opts.vScale ?? (albedo as Texture | null)?.vScale ?? 1;
  const maps = deriveMaps(scene, name, img, opts, uScale, vScale);
  mat.bumpTexture = maps.normal;
  mat.bumpTexture.level = opts.bumpLevel ?? 0.85;
  mat.metallicTexture = maps.orm;
  mat.useAmbientOcclusionFromMetallicTextureRed = true;
  mat.useRoughnessFromMetallicTextureGreen = true;
  mat.useRoughnessFromMetallicTextureAlpha = false;
  mat.useMetallnessFromMetallicTextureBlue = false;
  mat.metallic = opts.metallic ?? 0;
  mat.roughness = 1; // ORM green drives roughness
  mat.environmentIntensity = opts.envIntensity ?? 1;
}

/** Read the albedo canvas once and derive normal/roughness from it. */
function pbrFromCanvas(
  scene: Scene,
  name: string,
  tex: DynamicTexture,
  opts: PbrSurfaceOpts,
): PBRMaterial {
  const mat = new PBRMaterial(name + "Mat", scene);
  mat.albedoTexture = tex;
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const size = tex.getSize();
  const img = ctx.getImageData(0, 0, size.width, size.height);
  applyMaps(scene, mat, name, img, opts);
  if (opts.alpha !== undefined) {
    mat.alpha = opts.alpha;
    mat.transparencyMode = PBRMaterial.MATERIAL_ALPHABLEND;
    mat.backFaceCulling = false;
  }
  if (opts.clearCoat) {
    mat.clearCoat.isEnabled = true;
    mat.clearCoat.intensity = 1;
    mat.clearCoat.roughness = opts.clearCoatRoughness ?? 0.12;
    mat.clearCoat.indexOfRefraction = 1.5;
  }
  return mat;
}

/** PBR solid colour (metal, chrome, paint, glass). */
export function pbrSolid(
  scene: Scene,
  name: string,
  color: string,
  opts: PbrSurfaceOpts & { emissive?: string } = {},
): PBRMaterial {
  const mat = new PBRMaterial(name, scene);
  mat.albedoColor = Color3.FromHexString(color);
  mat.metallic = opts.metallic ?? 0;
  mat.roughness = opts.roughness ?? 0.6;
  mat.environmentIntensity = opts.envIntensity ?? 1;
  if (opts.alpha !== undefined) {
    mat.alpha = opts.alpha;
    mat.transparencyMode = PBRMaterial.MATERIAL_ALPHABLEND;
  }
  if (opts.clearCoat) {
    mat.clearCoat.isEnabled = true;
    mat.clearCoat.intensity = 1;
    mat.clearCoat.roughness = opts.clearCoatRoughness ?? 0.1;
  }
  if (opts.emissive) mat.emissiveColor = Color3.FromHexString(opts.emissive);
  return mat;
}

/** PBR glass: low roughness + environment reflection + tinted alpha. */
export function pbrGlass(scene: Scene, name: string, color: string, alpha = 0.55): PBRMaterial {
  const mat = pbrSolid(scene, name, color, {
    metallic: 0.05, roughness: 0.045, alpha, envIntensity: 1.35,
  });
  mat.indexOfRefraction = 1.5;
  mat.backFaceCulling = false;
  mat.needDepthPrePass = true;
  return mat;
}

/**
 * Replace a PBR material's albedo with a delivered generated image
 * (downscaled, edge-blended to be tile-safe) and re-derive normal/roughness
 * from that image. Falls back silently to the procedural maps.
 */
export async function attachGeneratedPbrAlbedo(
  scene: Scene,
  mat: PBRMaterial,
  bases: string[],
  opts: PbrSurfaceOpts & { maxSize?: number; blend?: boolean } = {},
): Promise<boolean> {
  const url = await probeFirst(bases);
  if (!url) return false;
  const img = await loadImage(url);
  if (!img) return false;
  const max = opts.maxSize ?? 512;
  const ratio = img.width / Math.max(1, img.height);
  const cw = ratio >= 1 ? max : Math.max(64, Math.round(max * ratio));
  const ch = ratio >= 1 ? Math.max(64, Math.round(max / ratio)) : max;
  const canvas = document.createElement("canvas");
  canvas.width = cw; canvas.height = ch;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return false;
  ctx.drawImage(img, 0, 0, cw, ch);
  if (opts.blend !== false) blendEdges(ctx, cw, ch, Math.max(8, Math.round(Math.min(cw, ch) * 0.025)));
  const tex = textureFromCanvas(scene, mat.name + "GenAlbedo", canvas);
  tex.wrapU = Texture.WRAP_ADDRESSMODE; tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = opts.uScale ?? 1; tex.vScale = opts.vScale ?? 1;
  mat.albedoTexture = tex;
  applyMaps(scene, mat, mat.name + "Gen", ctx.getImageData(0, 0, cw, ch), { ...opts, uScale: tex.uScale, vScale: tex.vScale });
  console.log(`[TTS] generated texture integrated: ${url} as PBR albedo+normal+roughness`);
  return true;
}

/**
 * Use a delivered height/albedo image only for its relief: derive a normal +
 * roughness map and keep the hand-painted albedo (used for the road so the
 * markings are never lost).
 */
export async function attachGeneratedPbrMaps(
  scene: Scene,
  mat: PBRMaterial,
  bases: string[],
  opts: PbrSurfaceOpts & { maxSize?: number; blend?: boolean } = {},
): Promise<boolean> {
  const url = await probeFirst(bases);
  if (!url) return false;
  const img = await loadImage(url);
  if (!img) return false;
  const max = opts.maxSize ?? 512;
  const ratio = img.width / Math.max(1, img.height);
  const cw = ratio >= 1 ? max : Math.max(64, Math.round(max * ratio));
  const ch = ratio >= 1 ? Math.max(64, Math.round(max / ratio)) : max;
  const canvas = document.createElement("canvas");
  canvas.width = cw; canvas.height = ch;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return false;
  ctx.drawImage(img, 0, 0, cw, ch);
  if (opts.blend !== false) blendEdges(ctx, cw, ch, Math.max(8, Math.round(Math.min(cw, ch) * 0.025)));
  applyMaps(scene, mat, mat.name + "GenMaps", ctx.getImageData(0, 0, cw, ch), opts);
  console.log(`[TTS] generated texture integrated: ${url} as PBR normal+roughness`);
  return true;
}

/**
 * Use a delivered image as a small-scale detail overlay on an existing PBR
 * albedo (soft-light/overlay), then re-derive normal/roughness from the
 * combined canvas. Keeps the base's broad colour variation while adding the
 * fine aggregate/grass detail that the procedural splat lacks.
 */
export async function attachGeneratedPbrDetail(
  scene: Scene,
  mat: PBRMaterial,
  bases: string[],
  opts: PbrSurfaceOpts & { maxSize?: number; scale?: number; alpha?: number; blendMode?: GlobalCompositeOperation } = {},
): Promise<boolean> {
  const url = await probeFirst(bases);
  if (!url) return false;
  const img = await loadImage(url);
  if (!img) return false;
  const baseTex = mat.albedoTexture as DynamicTexture | null;
  if (!baseTex || typeof baseTex.getContext !== "function") return false;
  const baseCanvas = (baseTex.getContext() as CanvasRenderingContext2D).canvas;
  const max = opts.maxSize ?? 512;
  // tile-safe detail source (edge blend before tiling)
  const detail = document.createElement("canvas");
  detail.width = max; detail.height = max;
  const dctx = detail.getContext("2d", { willReadFrequently: true });
  if (!dctx) return false;
  dctx.drawImage(img, 0, 0, max, max);
  blendEdges(dctx, max, max, Math.max(8, Math.round(max * 0.025)));
  // combined albedo = procedural base + repeated fine detail
  const canvas = document.createElement("canvas");
  canvas.width = max; canvas.height = max;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return false;
  ctx.drawImage(baseCanvas, 0, 0, max, max);
  const scale = Math.max(1, Math.round(opts.scale ?? 3));
  const alpha = opts.alpha ?? 0.5;
  ctx.save();
  ctx.globalCompositeOperation = opts.blendMode ?? "soft-light";
  // Two randomly offset passes at different tile sizes. A plain 3x3 grid of
  // the same 512 detail produced a visible checker of identical blotches in
  // v5; the offsets break that period without adding another texture.
  const passes: { div: number; a: number }[] = [
    { div: scale, a: 0.62 },
    { div: scale + 0.65, a: 0.38 },
  ];
  const rnd = rng(9911);
  for (const pass of passes) {
    const tile = Math.max(32, Math.ceil(max / pass.div));
    ctx.globalAlpha = alpha * pass.a;
    const cols = Math.ceil(max / tile) + 1;
    for (let y = -1; y < cols; y++) for (let x = -1; x < cols; x++) {
      const jx = x * tile + (rnd() - 0.5) * tile * 0.35;
      const jy = y * tile + (rnd() - 0.5) * tile * 0.35;
      const s = tile * 1.18;
      ctx.drawImage(detail, jx, jy, s, s);
    }
  }
  ctx.restore();
  const tex = textureFromCanvas(scene, mat.name + "GenDetail", canvas);
  tex.wrapU = Texture.WRAP_ADDRESSMODE; tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = opts.uScale ?? baseTex.uScale; tex.vScale = opts.vScale ?? baseTex.vScale;
  mat.albedoTexture = tex;
  applyMaps(scene, mat, mat.name + "GenDetailMaps", ctx.getImageData(0, 0, max, max), { ...opts, uScale: tex.uScale, vScale: tex.vScale });
  console.log(`[TTS] generated texture integrated: ${url} as PBR detail overlay x${scale}`);
  return true;
}

/**
 * If a synthesized image exists under textures/generated/<base>.{jpg,png,webp}
 * it is applied (as albedo or bump, per `mode`); otherwise the procedural
 * texture already assigned stays. Never throws, never blocks. Kept for Low
 * quality textures; PBR paths use the helpers above.
 */
export function attachGenerated(
  scene: Scene,
  bases: string[],
  mode: "albedo" | "bump",
  apply: (tex: Texture) => void,
  configure?: (tex: Texture) => void,
) {
  void (async () => {
    const url = await probeFirst(bases);
    if (!url) return;
    try {
      const tex = new Texture(url, scene, false, true, Texture.TRILINEAR_SAMPLINGMODE);
      tex.name = `gen_${bases[0]}_${mode}`;
      tex.wrapU = Texture.WRAP_ADDRESSMODE;
      tex.wrapV = Texture.WRAP_ADDRESSMODE;
      configure?.(tex);
      apply(tex);
      console.log(`[TTS] generated texture integrated: ${url} as ${mode}`);
    } catch { /* keep procedural fallback */ }
  })();
}

/** Attach a generated albedo to a StandardMaterial (Low path / legacy). */
function attachGeneratedStd(
  scene: Scene,
  mat: StandardMaterial,
  bases: string[],
  opts: { uScale?: number; vScale?: number } = {},
) {
  attachGenerated(scene, bases, "albedo", (tex) => {
    mat.diffuseTexture = tex;
    if (opts.uScale !== undefined) tex.uScale = opts.uScale;
    if (opts.vScale !== undefined) tex.vScale = opts.vScale;
  }, (tex) => {
    if (opts.uScale !== undefined) tex.uScale = opts.uScale;
    if (opts.vScale !== undefined) tex.vScale = opts.vScale;
  });
}

// ------------------------------------------------------------------- surfaces

export function asphaltMaterial(scene: Scene): SurfaceMaterial {
  const r = rng(7101);
  const albedo = canvasTexture(scene, "asphalt", 512, 512, (ctx, w, h) => {
    ctx.fillStyle = "#34383c";
    ctx.fillRect(0, 0, w, h);
    // large tonal patches / repairs
    for (let i = 0; i < 26; i++) {
      ctx.fillStyle = r() < 0.5 ? "rgba(0,0,0,0.10)" : "rgba(255,255,255,0.05)";
      ctx.fillRect(r() * w, r() * h, 40 + r() * 130, 26 + r() * 90);
    }
    // aggregate speckle
    for (let i = 0; i < 9000; i++) {
      const g = 44 + Math.floor(r() * 52);
      ctx.fillStyle = `rgb(${g},${g + 3},${g + 6})`;
      ctx.fillRect(r() * w, r() * h, 2, 2);
    }
    // wheel polishing tracks (darker twin bands under the markings)
    ctx.fillStyle = "rgba(0,0,0,0.13)";
    ctx.fillRect(w * 0.16, 0, w * 0.15, h);
    ctx.fillRect(w * 0.69, 0, w * 0.15, h);
    // hairline cracks
    ctx.strokeStyle = "rgba(12,12,14,0.55)";
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 7; i++) {
      ctx.beginPath();
      let x = r() * w, y = r() * h;
      ctx.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (r() - 0.5) * 70; y += r() * 42; ctx.lineTo(x, y); }
      ctx.stroke();
    }
    // solid edge lines (solid white), worn
    ctx.fillStyle = "#e6e4da";
    ctx.fillRect(10, 0, 9, h);
    ctx.fillRect(w - 19, 0, 9, h);
    ctx.fillStyle = "rgba(52,56,60,0.35)";
    for (let i = 0; i < 260; i++) ctx.fillRect(r() < 0.5 ? 10 + r() * 9 : w - 19 + r() * 9, r() * h, 3, 4);
    // centre dashed line: ~1.7 m dash per 512px tile (tiles are 14 m in V)
    ctx.fillStyle = "#eec33e";
    ctx.fillRect(w / 2 - 5, 20, 10, 62);
  });
  albedo.wrapU = Texture.WRAP_ADDRESSMODE;
  albedo.wrapV = Texture.WRAP_ADDRESSMODE;
  if (!USE_PBR) {
    const bump = noiseBump(scene, "asphaltBump", 7102, 128, 60, 5200);
    bump.wrapU = Texture.WRAP_ADDRESSMODE; bump.wrapV = Texture.WRAP_ADDRESSMODE;
    const rough = roughTex(scene, "asphaltRough", 7103, 208, 46);
    rough.wrapU = Texture.WRAP_ADDRESSMODE; rough.wrapV = Texture.WRAP_ADDRESSMODE;
    const mat = new StandardMaterial("asphaltMat", scene);
    mat.diffuseTexture = albedo;
    mat.specularColor = new Color3(0.08, 0.08, 0.08);
    mat.bumpTexture = bump;
    mat.backFaceCulling = false;
    attachGenerated(scene, ["asphalt-seamless", "asphalt", "seamless-asphalt"], "bump", (tex) => {
      mat.bumpTexture = tex;
      tex.uScale = 4; tex.vScale = 4;
    });
    return mat;
  }
  void roughTex;
  const mat = pbrFromCanvas(scene, "asphalt", albedo, {
    roughness: 0.78, roughContrast: 0.5, normalStrength: 2.6, bumpLevel: 0.55,
    metallic: 0.02, envIntensity: 0.55,
  });
  mat.name = "asphaltMat";
  mat.backFaceCulling = false;
  void attachGeneratedPbrMaps(scene, mat, ["asphalt-height", "asphalt-seamless", "asphalt", "seamless-asphalt"], {
    roughness: 0.8, roughContrast: 0.6, normalStrength: 5.0, bumpLevel: 0.7, uScale: 4, vScale: 4,
  });
  return mat;
}

export function grassMaterial(scene: Scene): SurfaceMaterial {
  const r = rng(4201);
  const albedo = canvasTexture(scene, "grass", 512, 512, (ctx, w, h) => {
    ctx.fillStyle = "#6d7f44";
    ctx.fillRect(0, 0, w, h);
    // readable zone variation: broad grass patches, dry patches, bare dirt.
    // v6: muted olive/coastal palette (v5's saturated lawn read as a shader)
    for (let i = 0; i < 70; i++) {
      const shades = ["#5e7339", "#6f8544", "#7d9249", "#8a9852", "#99a05d"];
      ctx.fillStyle = shades[Math.floor(r() * shades.length)];
      ctx.globalAlpha = 0.22 + r() * 0.3;
      ctx.beginPath();
      ctx.ellipse(r() * w, r() * h, 16 + r() * 60, 10 + r() * 38, r() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (let i = 0; i < 12; i++) { // dirt patches
      ctx.fillStyle = "rgba(133,112,76,0.38)";
      ctx.beginPath();
      ctx.ellipse(r() * w, r() * h, 8 + r() * 22, 6 + r() * 14, r() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 9000; i++) { // blade speckle
      const shades = ["#5e7539", "#6d8543", "#546b32", "#7b924a", "#8fa057"];
      ctx.fillStyle = shades[Math.floor(r() * shades.length)];
      ctx.fillRect(r() * w, r() * h, 2, 4);
    }
  });
  albedo.wrapU = Texture.WRAP_ADDRESSMODE;
  albedo.wrapV = Texture.WRAP_ADDRESSMODE;
  albedo.uScale = 26; albedo.vScale = 26;
  if (!USE_PBR) {
    const bump = noiseBump(scene, "grassBump", 4202, 126, 52, 4200);
    bump.wrapU = Texture.WRAP_ADDRESSMODE; bump.wrapV = Texture.WRAP_ADDRESSMODE;
    bump.uScale = 26; bump.vScale = 26;
    const mat = new StandardMaterial("grassMat", scene);
    mat.diffuseTexture = albedo;
    mat.bumpTexture = bump;
    mat.specularColor = new Color3(0.03, 0.03, 0.03);
    attachGeneratedStd(scene, mat, ["terrain", "grass", "coastal-terrain"], { uScale: 26, vScale: 26 });
    return mat;
  }
  const mat = pbrFromCanvas(scene, "grass", albedo, {
    roughness: 0.88, roughContrast: 0.25, normalStrength: 2.2, bumpLevel: 0.55, envIntensity: 0.5,
  });
  mat.name = "grassMat";
  // The delivered dry-grass field is blended at small scale over the
  // procedural green base (soft-light keeps the hue while adding blade detail).
  void attachGeneratedPbrDetail(scene, mat, ["grass-field", "grass-field-seamless"], {
    roughness: 0.88, roughContrast: 0.3, normalStrength: 2.4, bumpLevel: 0.6,
    uScale: 26, vScale: 26, scale: 4, alpha: 0.68, blendMode: "soft-light",
  });
  return mat;
}

export function sandMaterial(scene: Scene): SurfaceMaterial {
  const r = rng(5301);
  const albedo = canvasTexture(scene, "sand", 256, 256, (ctx, w, h) => {
    ctx.fillStyle = "#b79f72";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 4200; i++) {
      const shades = ["#a88d5f", "#cbb083", "#b09468", "#d6bd8f"];
      ctx.fillStyle = shades[Math.floor(r() * shades.length)];
      ctx.fillRect(r() * w, r() * h, 2, 2);
    }
    for (let i = 0; i < 40; i++) { // shell / pebble flecks
      ctx.fillStyle = "rgba(120,105,80,0.6)";
      ctx.fillRect(r() * w, r() * h, 3, 2);
    }
  });
  albedo.wrapU = Texture.WRAP_ADDRESSMODE; albedo.wrapV = Texture.WRAP_ADDRESSMODE;
  albedo.uScale = 18; albedo.vScale = 40;
  if (!USE_PBR) {
    const mat = new StandardMaterial("sandMat", scene);
    mat.diffuseTexture = albedo;
    mat.specularColor = new Color3(0.04, 0.04, 0.04);
    mat.bumpTexture = noiseBump(scene, "sandBump", 5302, 128, 34, 3000);
    (mat.bumpTexture as Texture).wrapU = Texture.WRAP_ADDRESSMODE;
    (mat.bumpTexture as Texture).wrapV = Texture.WRAP_ADDRESSMODE;
    (mat.bumpTexture as Texture).uScale = 18; (mat.bumpTexture as Texture).vScale = 40;
    return mat;
  }
  const mat = pbrFromCanvas(scene, "sand", albedo, {
    roughness: 0.94, roughContrast: 0.18, normalStrength: 2.0, bumpLevel: 0.6, envIntensity: 0.4,
  });
  mat.name = "sandMat";
  return mat;
}

export function concreteMaterial(scene: Scene, name: string, base = "#9a9a94"): SurfaceMaterial {
  const r = rng(6101 + name.length * 131);
  const albedo = canvasTexture(scene, name, 512, 512, (ctx, w, h) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 5200; i++) {
      ctx.fillStyle = r() < 0.5 ? "rgba(0,0,0,0.035)" : "rgba(255,255,255,0.03)";
      ctx.fillRect(r() * w, r() * h, 3, 3);
    }
    for (let i = 0; i < 16; i++) { // weather streaks
      ctx.fillStyle = "rgba(70,72,66,0.13)";
      const x = r() * w;
      ctx.fillRect(x, r() * h * 0.4, 3 + r() * 8, 60 + r() * 220);
    }
    // formwork panel seams + tie holes
    ctx.strokeStyle = "rgba(40,40,38,0.4)";
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, w - 2, h - 2);
    ctx.beginPath(); ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h); ctx.stroke();
    ctx.fillStyle = "rgba(40,40,38,0.45)";
    for (const [x, y] of [[w * 0.25, h * 0.25], [w * 0.75, h * 0.25], [w * 0.25, h * 0.75], [w * 0.75, h * 0.75]]) {
      ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
    }
  });
  albedo.wrapU = Texture.WRAP_ADDRESSMODE; albedo.wrapV = Texture.WRAP_ADDRESSMODE;
  albedo.uScale = 3; albedo.vScale = 3;
  if (!USE_PBR) {
    const mat = new StandardMaterial(name + "Mat", scene);
    mat.diffuseTexture = albedo;
    mat.specularColor = new Color3(0.05, 0.05, 0.05);
    const bump = noiseBump(scene, name + "Bump", 6102 + name.length, 128, 16, 2600);
    bump.wrapU = Texture.WRAP_ADDRESSMODE; bump.wrapV = Texture.WRAP_ADDRESSMODE;
    bump.uScale = 3; bump.vScale = 3;
    mat.bumpTexture = bump;
    if (name === "seawall") {
      attachGenerated(scene, ["concrete-seawall-seamless", "concrete-seawall", "concrete", "seawall"], "albedo", (tex) => {
        mat.diffuseTexture = tex;
        tex.uScale = 3; tex.vScale = 1;
      });
    }
    return mat;
  }
  const mat = pbrFromCanvas(scene, name, albedo, {
    roughness: 0.9, roughContrast: 0.22, normalStrength: 2.2, bumpLevel: 0.55, envIntensity: 0.45,
  });
  mat.name = name + "Mat";
  if (name === "seawall") {
    void attachGeneratedPbrAlbedo(scene, mat, ["concrete-seawall-seamless", "concrete-seawall", "concrete", "seawall"], {
      roughness: 0.9, roughContrast: 0.25, normalStrength: 2.6, bumpLevel: 0.65, uScale: 3, vScale: 1,
    });
  } else if (name === "depotConcrete" || name === "tetrapodConcrete") {
    void attachGeneratedPbrAlbedo(scene, mat, ["concrete-wall", "concrete"], {
      roughness: 0.92, roughContrast: 0.2, normalStrength: 2.0, uScale: 3, vScale: 3,
    });
  }
  return mat;
}

export function rockMaterial(scene: Scene, name = "rock"): SurfaceMaterial {
  const r = rng(8101);
  const albedo = canvasTexture(scene, name, 512, 512, (ctx, w, h) => {
    ctx.fillStyle = "#706d64";
    ctx.fillRect(0, 0, w, h);
    // sedimentary strata bands
    for (let y = 0; y < h; y += 18 + r() * 30) {
      ctx.fillStyle = `rgba(${100 + r() * 40 | 0},${96 + r() * 34 | 0},${84 + r() * 26 | 0},0.2)`;
      ctx.fillRect(0, y, w, 10 + r() * 20);
    }
    for (let i = 0; i < 170; i++) { // fractured facets
      const g = 92 + r() * 80;
      ctx.fillStyle = `rgba(${g | 0},${g * 0.97 | 0},${g * 0.88 | 0},0.16)`;
      const x = r() * w, y = r() * h, s = 8 + r() * 36;
      ctx.beginPath();
      ctx.moveTo(x, y); ctx.lineTo(x + s, y + s * 0.3); ctx.lineTo(x + s * 0.4, y + s * 0.8); ctx.closePath();
      ctx.fill();
    }
    for (let i = 0; i < 2600; i++) {
      const g = 84 + r() * 90;
      ctx.fillStyle = `rgb(${g | 0},${g * 0.96 | 0},${g * 0.86 | 0})`;
      ctx.fillRect(r() * w, r() * h, 3, 3);
    }
    // moss/vegetation in crevices (vertical streaks, not camo blobs)
    for (let i = 0; i < 64; i++) {
      ctx.fillStyle = `rgba(${54 + r() * 26 | 0},${84 + r() * 30 | 0},${40 + r() * 18 | 0},${0.18 + r() * 0.26})`;
      ctx.beginPath();
      ctx.ellipse(r() * w, r() * h, 4 + r() * 13, 12 + r() * 46, 0.1, 0, Math.PI * 2);
      ctx.fill();
    }
    // dark water-erosion streaks down the cliff face
    for (let i = 0; i < 38; i++) {
      ctx.fillStyle = `rgba(36,34,30,${0.08 + r() * 0.16})`;
      const sx = r() * w;
      ctx.fillRect(sx, r() * h * 0.5, 1.5 + r() * 4, 40 + r() * 180);
    }
  });
  albedo.wrapU = Texture.WRAP_ADDRESSMODE; albedo.wrapV = Texture.WRAP_ADDRESSMODE;
  albedo.uScale = 4; albedo.vScale = 3;
  if (!USE_PBR) {
    const mat = new StandardMaterial(name + "Mat", scene);
    mat.diffuseTexture = albedo;
    mat.specularColor = new Color3(0.04, 0.04, 0.04);
    const bump = noiseBump(scene, name + "Bump", 8102, 128, 70, 3600);
    bump.wrapU = Texture.WRAP_ADDRESSMODE; bump.wrapV = Texture.WRAP_ADDRESSMODE;
    bump.uScale = 4; bump.vScale = 3;
    mat.bumpTexture = bump;
    return mat;
  }
  const mat = pbrFromCanvas(scene, name, albedo, {
    roughness: 0.9, roughContrast: 0.34, normalStrength: 5.5, bumpLevel: 1.0, envIntensity: 0.22,
  });
  mat.name = name + "Mat";
  void attachGeneratedPbrAlbedo(scene, mat, ["rock-cliff", "rock-cliff-seamless", "rock-seamless", "rock"], {
    roughness: 0.9, roughContrast: 0.36, normalStrength: 6.5, bumpLevel: 1.1, uScale: 6, vScale: 4, envIntensity: 0.2,
  });
  return mat;
}

export function corrugatedMaterial(scene: Scene, name: string, base: string, mark?: string): SurfaceMaterial {
  const r = rng(9101 + name.length * 77);
  const albedo = canvasTexture(scene, name, 512, 256, (ctx, w, h) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    // vertical corrugation shading (period 32 px)
    for (let x = 0; x < w; x += 32) {
      const grad = ctx.createLinearGradient(x, 0, x + 32, 0);
      grad.addColorStop(0, "rgba(0,0,0,0.34)");
      grad.addColorStop(0.35, "rgba(255,255,255,0.16)");
      grad.addColorStop(0.65, "rgba(255,255,255,0.02)");
      grad.addColorStop(1, "rgba(0,0,0,0.30)");
      ctx.fillStyle = grad;
      ctx.fillRect(x, 0, 32, h);
    }
    for (let i = 0; i < 1300; i++) {
      ctx.fillStyle = r() < 0.6 ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.07)";
      ctx.fillRect(r() * w, r() * h, 3, 3);
    }
    for (let i = 0; i < 14; i++) { // rust weeps
      ctx.fillStyle = "rgba(120,64,32,0.20)";
      ctx.fillRect(r() * w, r() * h * 0.5, 2 + r() * 4, 30 + r() * 90);
    }
    if (mark) {
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      ctx.font = "bold 34px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(mark, w / 2, h * 0.46);
      ctx.font = "bold 19px sans-serif";
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.fillText("RONGLIAN FREIGHT · ISO 668", w / 2, h * 0.58);
    }
  });
  albedo.wrapU = Texture.WRAP_ADDRESSMODE; albedo.wrapV = Texture.WRAP_ADDRESSMODE;
  if (!USE_PBR) {
    // legacy PBR container/roller-door path kept for Low? Low used PBR for
    // containers before v5; keep the old material exactly so lowfx is unchanged.
    const mat = new PBRMaterial(name + "Mat", scene);
    mat.metallic = 0.35; mat.roughness = 0.62;
    mat.albedoTexture = albedo;
    const bump = canvasTexture(scene, name + "Bump", 512, 256, (ctx, w, h) => {
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, w, h);
      for (let x = 0; x < w; x += 32) {
        const grad = ctx.createLinearGradient(x, 0, x + 32, 0);
        grad.addColorStop(0, "#4a4a4a"); grad.addColorStop(0.4, "#b8b8b8"); grad.addColorStop(1, "#555555");
        ctx.fillStyle = grad;
        ctx.fillRect(x, 0, 32, h);
      }
    });
    bump.wrapU = Texture.WRAP_ADDRESSMODE; bump.wrapV = Texture.WRAP_ADDRESSMODE;
    mat.bumpTexture = bump;
    if (name.startsWith("container")) {
      const tint = ({ "#a84a32": "rust", "#2e6da4": "blue", "#3a7a4a": "green", "#b07a2e": "ochre" } as Record<string, string>)[base] ?? "corrugated";
      const bases = tint === "rust"
        ? ["container-rust", "rusty-steel", "container-corrugated", "container", "corrugated-container"]
        : [`container-${tint}`, "container-corrugated", "container", "corrugated-container"];
      attachGenerated(scene, bases, "albedo", (tex) => {
        mat.albedoTexture = tex;
      });
    }
    return mat;
  }
  const mat = pbrFromCanvas(scene, name, albedo, {
    metallic: 0.35, roughness: 0.55, roughContrast: 0.3, normalStrength: 3.4, bumpLevel: 0.9, envIntensity: 0.9,
  });
  mat.name = name + "Mat";
  if (name.startsWith("container")) {
    const tint = ({ "#a84a32": "rust", "#2e6da4": "blue", "#3a7a4a": "green", "#b07a2e": "ochre" } as Record<string, string>)[base] ?? "corrugated";
    const bases = tint === "rust"
      ? ["container-rust", "rusty-steel", "container-corrugated", "container", "corrugated-container"]
      : [`container-${tint}`, "container-corrugated", "container", "corrugated-container"];
    void attachGeneratedPbrAlbedo(scene, mat, bases, {
      metallic: 0.35, roughness: 0.55, roughContrast: 0.3, normalStrength: 3.6, bumpLevel: 0.95,
    });
  } else {
    void attachGeneratedPbrAlbedo(scene, mat, ["corrugated-metal", "corrugated", name], {
      metallic: 0.4, roughness: 0.5, roughContrast: 0.35, normalStrength: 3.2, bumpLevel: 0.9,
    });
  }
  return mat;
}

export function rollerDoorMaterial(scene: Scene, name = "rollerDoor"): SurfaceMaterial {
  const r = rng(10101);
  const albedo = canvasTexture(scene, name, 256, 256, (ctx, w, h) => {
    ctx.fillStyle = "#4c5257";
    ctx.fillRect(0, 0, w, h);
    const slat = 32;
    for (let y = 0; y < h; y += slat) {
      const grad = ctx.createLinearGradient(0, y, 0, y + slat);
      grad.addColorStop(0, "rgba(0,0,0,0.45)");
      grad.addColorStop(0.3, "rgba(255,255,255,0.20)");
      grad.addColorStop(0.8, "rgba(255,255,255,0.04)");
      grad.addColorStop(1, "rgba(0,0,0,0.4)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, y, w, slat);
    }
    // centre seam + lock bar + handle
    ctx.fillStyle = "rgba(0,0,0,0.5)";
    ctx.fillRect(w / 2 - 1, 0, 2, h);
    ctx.fillStyle = "rgba(20,22,24,0.85)";
    ctx.fillRect(w * 0.3, h * 0.8, w * 0.4, 7);
    ctx.fillStyle = "#c8b060";
    ctx.fillRect(w / 2 - 7, h * 0.78, 14, 10);
    for (let i = 0; i < 700; i++) {
      ctx.fillStyle = r() < 0.5 ? "rgba(0,0,0,0.10)" : "rgba(255,255,255,0.06)";
      ctx.fillRect(r() * w, r() * h, 2, 2);
    }
  });
  if (!USE_PBR) {
    const bump = canvasTexture(scene, name + "Bump", 256, 256, (ctx, w, h) => {
      ctx.fillStyle = "#7a7a7a";
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 32) {
        const grad = ctx.createLinearGradient(0, y, 0, y + 32);
        grad.addColorStop(0, "#3d3d3d"); grad.addColorStop(0.35, "#c2c2c2"); grad.addColorStop(1, "#4a4a4a");
        ctx.fillStyle = grad;
        ctx.fillRect(0, y, w, 32);
      }
    });
    const mat = new PBRMaterial(name + "Mat", scene);
    mat.albedoTexture = albedo;
    mat.bumpTexture = bump;
    mat.metallic = 0.45;
    mat.roughness = 0.55;
    attachGenerated(scene, ["warehouse-roller-door", "roller-door", "warehouse-door"], "albedo", (tex) => {
      mat.albedoTexture = tex;
    });
    return mat;
  }
  const mat = pbrFromCanvas(scene, name, albedo, {
    metallic: 0.45, roughness: 0.5, roughContrast: 0.3, normalStrength: 2.8, bumpLevel: 0.8, envIntensity: 1.0,
  });
  mat.name = name + "Mat";
  void attachGeneratedPbrAlbedo(scene, mat, ["warehouse-roller-door", "roller-door", "warehouse-door"], {
    metallic: 0.45, roughness: 0.5, roughContrast: 0.32, normalStrength: 2.8, bumpLevel: 0.8,
  });
  return mat;
}

export function gravelMaterial(scene: Scene): SurfaceMaterial {
  const r = rng(11101);
  const albedo = canvasTexture(scene, "gravel", 256, 256, (ctx, w, h) => {
    ctx.fillStyle = "#8a7f6e";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 5200; i++) {
      const shades = ["#7a6e5e", "#9a8d78", "#6e6355", "#a89a84", "#857664"];
      ctx.fillStyle = shades[Math.floor(r() * shades.length)];
      ctx.fillRect(r() * w, r() * h, 2 + r() * 3, 2 + r() * 3);
    }
  });
  albedo.wrapU = Texture.WRAP_ADDRESSMODE; albedo.wrapV = Texture.WRAP_ADDRESSMODE;
  albedo.uScale = 3; albedo.vScale = 3;
  if (!USE_PBR) {
    const mat = new StandardMaterial("gravelMat", scene);
    mat.diffuseTexture = albedo;
    mat.specularColor = new Color3(0.04, 0.04, 0.04);
    const bump = noiseBump(scene, "gravelBump", 11102, 128, 36, 2400, 256);
    bump.wrapU = Texture.WRAP_ADDRESSMODE; bump.wrapV = Texture.WRAP_ADDRESSMODE;
    bump.uScale = 3; bump.vScale = 3;
    mat.bumpTexture = bump;
    attachGenerated(scene, ["coastal-terrain-seamless", "coastal-terrain", "terrain"], "albedo", (tex) => {
      tex.uScale = 3; tex.vScale = 3;
      mat.diffuseTexture = tex;
    });
    return mat;
  }
  const mat = pbrFromCanvas(scene, "gravel", albedo, {
    roughness: 0.92, roughContrast: 0.28, normalStrength: 4.2, bumpLevel: 0.9, envIntensity: 0.45,
  });
  mat.name = "gravelMat";
  void attachGeneratedPbrDetail(scene, mat, ["gravel-dirt", "gravel-dirt-seamless"], {
    roughness: 0.92, roughContrast: 0.3, normalStrength: 4.4, bumpLevel: 0.95,
    uScale: 3, vScale: 3, scale: 3, alpha: 0.55, blendMode: "soft-light",
  });
  return mat;
}

export function oceanMaterial(scene: Scene): SurfaceMaterial {
  const r = rng(12101);
  const tex = canvasTexture(scene, "ocean", 512, 512, (ctx, w, h) => {
    // Near-uniform deep teal: a per-tile vertical gradient repeats as
    // visible dark bands across the 600 m ocean plane (v2-05 defect).
    ctx.fillStyle = "#16597a";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 60; i++) { // soft broad tonal patches, tile-safe contrast
      ctx.fillStyle = r() < 0.5 ? "rgba(255,255,255,0.035)" : "rgba(0,20,35,0.05)";
      ctx.beginPath();
      ctx.ellipse(r() * w, r() * h, 20 + r() * 70, 8 + r() * 26, r() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    // sun glitter flecks + wave streaks (kept subtle and isotropic)
    for (let i = 0; i < 1700; i++) {
      ctx.fillStyle = r() < 0.3 ? "rgba(190,228,245,0.32)" : "rgba(120,190,225,0.22)";
      ctx.fillRect(r() * w, r() * h, 2 + r() * 6, 1.5);
    }
    for (let i = 0; i < 60; i++) {
      ctx.strokeStyle = "rgba(170,220,240,0.18)";
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      const x = r() * w, y = r() * h;
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + 22, y - 4 + r() * 8, x + 44 + r() * 40, y);
      ctx.stroke();
    }
    for (let i = 0; i < 16; i++) { // whitecaps
      ctx.fillStyle = "rgba(240,250,252,0.4)";
      ctx.beginPath();
      ctx.ellipse(r() * w, r() * h, 4 + r() * 8, 1.4 + r() * 2, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  tex.wrapU = Texture.WRAP_ADDRESSMODE; tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 12; tex.vScale = 16;
  if (!USE_PBR) {
    const bump = noiseBump(scene, "oceanBump", 12102, 128, 38, 2200);
    bump.wrapU = Texture.WRAP_ADDRESSMODE; bump.wrapV = Texture.WRAP_ADDRESSMODE;
    bump.uScale = 12; bump.vScale = 16;
    const mat = new StandardMaterial("oceanMat", scene);
    mat.diffuseTexture = tex;
    mat.bumpTexture = bump;
    mat.specularColor = new Color3(0.45, 0.55, 0.6);
    mat.backFaceCulling = false;
    return mat;
  }
  // PBR water: low roughness + environment gives a real grazing-angle
  // fresnel sky reflection; the normal map supplies small wave relief.
  const mat = pbrFromCanvas(scene, "ocean", tex, {
    metallic: 0.04, roughness: 0.1, roughContrast: 0.12, normalStrength: 2.4, bumpLevel: 0.5, envIntensity: 1.5,
  });
  mat.name = "oceanMat";
  mat.backFaceCulling = false;
  mat.indexOfRefraction = 1.33;
  return mat;
}

export function buildingMaterial(scene: Scene, name: string, base: string, floors = 4, cols = 5): SurfaceMaterial {
  const r = rng(13101 + floors * 17 + cols * 31 + name.length * 101);
  const tex = canvasTexture(scene, name, 512, 512, (ctx, w, h) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = "rgba(0,0,0,0.04)";
      ctx.fillRect(r() * w, r() * h, 4, 4);
    }
    // windows at double density so they stay small at building scale
    const mx = 26, my = 26;
    const cols2 = cols + 1, floors2 = floors + 1;
    const cw = (w - mx * 2) / cols2;
    const ch = (h - my * 2) / floors2;
    for (let f = 0; f <= floors2; f++) {
      ctx.fillStyle = "rgba(0,0,0,0.10)";
      ctx.fillRect(mx, my + f * ch - 1, w - mx * 2, 2);
    }
    for (let f = 0; f < floors2; f++) {
      for (let c = 0; c < cols2; c++) {
        const lit = r() < 0.06;
        const x = mx + c * cw + cw * 0.18, y = my + f * ch + ch * 0.16;
        const ww = cw * 0.5, hh = ch * 0.55;
        // Medium/High: the road-facing facade carries real recessed window
        // boxes; printing window rectangles here would ghost through above
        // them (the v5 "flat printed facade" defect).
        if (USE_DENSE_SCENERY) continue;
        ctx.fillStyle = "rgba(60,66,70,0.30)";
        ctx.fillRect(x - 2, y - 2, ww + 4, hh + 4);
        ctx.fillStyle = lit ? "#e3c98f" : (r() < 0.5 ? "#71828e" : "#7d8f9c");
        ctx.fillRect(x, y, ww, hh);
        ctx.fillStyle = "rgba(255,255,255,0.25)";
        ctx.fillRect(x, y, ww, 2);
      }
    }
  });
  if (!USE_PBR) {
    const mat = new StandardMaterial(name + "Mat", scene);
    mat.diffuseTexture = tex;
    mat.specularColor = new Color3(0.08, 0.08, 0.08);
    return mat;
  }
  const mat = pbrFromCanvas(scene, name, tex, {
    roughness: 0.82, roughContrast: 0.28, normalStrength: 3.2, bumpLevel: 0.85, envIntensity: 0.7,
  });
  mat.name = name + "Mat";
  // Use the delivered facade on a subset so the procedural palette variety
  // survives (and a non-tiling delivery cannot hit every block).
  if (/(bldA|bldC|bldE)$/.test(name) || /(depotWallB|depotWallD)$/.test(name)) {
    void attachGeneratedPbrAlbedo(scene, mat, ["building-facade", "facade"], {
      roughness: 0.82, roughContrast: 0.3, normalStrength: 3.4, bumpLevel: 0.9,
    });
  }
  return mat;
}

export function signMaterial(scene: Scene, name: string, lines: string[], sub?: string): StandardMaterial {
  const tex = canvasTexture(scene, name, 512, 256, (ctx, w, h) => {
    ctx.fillStyle = "#0b6b3a";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const startY = sub ? h * 0.34 : h * 0.5;
    ctx.font = `bold ${lines.length > 1 ? 58 : 74}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
    lines.forEach((line, i) => {
      ctx.fillText(line, w / 2, startY + i * 68);
    });
    if (sub) {
      ctx.font = "bold 44px sans-serif";
      ctx.fillText(sub, w / 2, h * 0.74);
    }
  });
  const mat = new StandardMaterial(name + "Mat", scene);
  mat.diffuseTexture = tex;
  mat.emissiveColor = new Color3(0.38, 0.38, 0.38);
  mat.specularColor = new Color3(0, 0, 0);
  return mat;
}

export function shopSignMaterial(scene: Scene, name: string, text: string, bg: string, fg = "#ffffff"): StandardMaterial {
  const tex = canvasTexture(scene, name, 256, 128, (ctx, w, h) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(255,255,255,0.8)";
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, w - 12, h - 12);
    ctx.fillStyle = fg;
    ctx.font = 'bold 56px "Noto Sans TC","Microsoft JhengHei",sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, w / 2, h / 2 + 4);
  });
  const mat = new StandardMaterial(name + "Mat", scene);
  mat.diffuseTexture = tex;
  mat.emissiveColor = new Color3(0.35, 0.35, 0.35);
  mat.backFaceCulling = false;
  return mat;
}

/** High-contrast Taiwanese truck licence plate (readable at chase distance). */
export function plateMaterial(scene: Scene, text = "AW·2688"): StandardMaterial {
  const tex = canvasTexture(scene, "plate" + text, 512, 160, (ctx, w, h) => {
    ctx.fillStyle = "#e9ece6";
    ctx.fillRect(0, 0, w, h);
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "rgba(255,255,255,0.35)");
    grad.addColorStop(1, "rgba(80,88,80,0.18)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#1a2430";
    ctx.lineWidth = 9;
    ctx.strokeRect(5, 5, w - 10, h - 10);
    ctx.fillStyle = "#141b26";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = 'bold 96px "Arial Narrow",Arial,sans-serif';
    ctx.fillText(text, w / 2, h / 2 + 4);
    ctx.font = "bold 30px sans-serif";
    ctx.fillStyle = "#0b6b3a";
    ctx.fillText("TAIWAN", w / 2, 26);
  });
  tex.anisotropicFilteringLevel = 8;
  const mat = new StandardMaterial("plateMat", scene);
  mat.diffuseTexture = tex;
  mat.specularColor = new Color3(0.2, 0.2, 0.2);
  mat.emissiveColor = new Color3(0.12, 0.12, 0.12);
  return mat;
}

/** Grass tuft card: alpha-tested crossed planes, two colour variants. */
export function grassTuftMaterial(scene: Scene, dry = false): StandardMaterial {
  const r = rng(dry ? 20202 : 20201);
  const tex = canvasTexture(scene, dry ? "grassTuftDry" : "grassTuft", 128, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const shades = dry ? ["#c4b06a", "#d6c27a", "#a89350", "#e2d08c"] : ["#5c8c3a", "#6f9c48", "#7fae52", "#4d7a30", "#93bb62"];
    for (let i = 0; i < 46; i++) {
      const x0 = 8 + r() * (w - 16);
      const lean = (r() - 0.5) * 22;
      const hgt = 28 + r() * 88;
      ctx.strokeStyle = shades[Math.floor(r() * shades.length)];
      ctx.lineWidth = 1.6 + r() * 2.4;
      ctx.beginPath();
      ctx.moveTo(x0, h - 2);
      ctx.quadraticCurveTo(x0 + lean * 0.4, h - hgt * 0.55, x0 + lean, h - hgt);
      ctx.stroke();
    }
  });
  tex.hasAlpha = true;
  const mat = new StandardMaterial("grassTuftMat" + (dry ? "Dry" : ""), scene);
  mat.diffuseTexture = tex;
  mat.useAlphaFromDiffuseTexture = true;
  mat.transparencyMode = StandardMaterial.MATERIAL_ALPHATEST;
  mat.alphaCutOff = 0.35;
  mat.backFaceCulling = false;
  mat.specularColor = new Color3(0.02, 0.02, 0.02);
  mat.emissiveColor = new Color3(0.24, 0.26, 0.15);
  return mat;
}

/**
 * Alpha-tested foliage card textures (procedural canvas, no assets):
 * broadleaf/acacia leaf clusters and a palm frond. Used on crossed cards so
 * canopies read as leaves instead of opaque spheres.
 */
export function foliageCardMaterial(scene: Scene, kind: "broadleaf" | "acacia" | "palm"): StandardMaterial {
  const isPalm = kind === "palm";
  const W = isPalm ? 256 : 512, H = isPalm ? 512 : 512;
  const r = rng(kind === "broadleaf" ? 64001 : kind === "acacia" ? 64002 : 64003);
  const tex = canvasTexture(scene, "foliage_" + kind, W, H, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    if (isPalm) {
      // One arching frond: a curved rachis with paired leaflets. The card
      // base sits at the crown and is rotated outward/down so the crown is
      // a radiating set of real fronds, not vertical blades.
      ctx.strokeStyle = "#6b6a35";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(w * 0.5, h * 0.99);
      ctx.quadraticCurveTo(w * 0.52, h * 0.55, w * 0.5, h * 0.035);
      ctx.stroke();
      const leafSet = ["#4c7d2c", "#5a8c34", "#699b3d", "#78a848", "#86b454", "#3f6d27"];
      for (let i = 0; i < 46; i++) {
        const t = i / 45;
        const by = h * 0.985 - (h * 0.94) * t;
        const bend = Math.sin(t * Math.PI) * w * 0.02;
        const bx = w * 0.5 + bend;
        const len = (0.20 + 0.23 * Math.sin(Math.PI * t)) * w;
        for (const side of [-1, 1]) {
          const ang = side * (0.95 - 0.38 * t) + 0.16;
          ctx.save(); ctx.translate(bx, by); ctx.rotate(ang);
          ctx.fillStyle = leafSet[(i + (side > 0 ? 2 : 0)) % leafSet.length];
          ctx.globalAlpha = 0.86 + r() * 0.14;
          ctx.beginPath();
          ctx.ellipse(len * 0.52, 0, len * 0.55, 2.0 + 2.8 * (1 - t), 0, 0, Math.PI * 2);
          ctx.fill();
          // sun catch-light on the upper edge of the leaflet
          ctx.fillStyle = "rgba(196,215,126,0.32)";
          ctx.beginPath(); ctx.ellipse(len * 0.6, -1.3, len * 0.28, 0.9, 0, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
      }
      // a couple of dead/brown lower leaflets for age
      for (const side of [-1, 1]) {
        ctx.save(); ctx.translate(w * 0.5, h * 0.98); ctx.rotate(side * 1.15);
        ctx.fillStyle = "#8a7340"; ctx.globalAlpha = 0.7;
        ctx.beginPath(); ctx.ellipse(w * 0.09, 0, w * 0.10, 2.6, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      ctx.globalAlpha = 1;
      return;
    }
    const leafSet = kind === "broadleaf"
      ? ["#2f5f25", "#3d7530", "#4c8638", "#5c9642", "#6aa54b", "#7cb356", "#356b2a"]
      : ["#4c7a30", "#5a8a38", "#6b9a44", "#7daa4e", "#8fb85a", "#3f6927"];
    // A leaf MASS, not a miniature tree: the trunk/branches are geometry, so
    // the card only needs overlapping clusters and sky holes. This is what
    // stops several cards from reading as several little lollipops.
    const tips: [number, number][] = kind === "broadleaf"
      ? [[0.20, 0.34], [0.42, 0.20], [0.64, 0.20], [0.82, 0.36], [0.36, 0.50], [0.68, 0.52], [0.50, 0.64]]
      : [[0.20, 0.42], [0.40, 0.26], [0.62, 0.24], [0.82, 0.40], [0.52, 0.50]];
    for (const [cx, cy] of tips) {
      const rad = (kind === "broadleaf" ? 0.17 : 0.14) * (0.8 + r() * 0.5);
      const count = kind === "broadleaf" ? 130 : 150;
      for (let i = 0; i < count; i++) {
        const a = r() * Math.PI * 2;
        const rr = Math.sqrt(r()) * rad * w;
        const x = cx * w + Math.cos(a) * rr;
        const y = cy * h + Math.sin(a) * rr * 0.85;
        const size = (kind === "broadleaf" ? 9 : 6) + r() * (kind === "broadleaf" ? 13 : 9);
        ctx.save(); ctx.translate(x, y); ctx.rotate(a + 0.6);
        ctx.fillStyle = leafSet[Math.floor(r() * leafSet.length)];
        ctx.globalAlpha = 0.8 + r() * 0.2;
        ctx.beginPath(); ctx.ellipse(0, 0, size * 0.56, size * 0.27, 0, 0, Math.PI * 2); ctx.fill();
        // small warm highlight along the top of the leaf
        if (r() < 0.5) {
          ctx.fillStyle = "rgba(196,212,126,0.34)";
          ctx.beginPath(); ctx.ellipse(0, -size * 0.10, size * 0.30, size * 0.075, 0, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
      }
    }
    // a couple of short twigs at the crown base (the long limbs are geometry)
    ctx.strokeStyle = "#5a4028"; ctx.lineCap = "round";
    for (const [tx, ty] of [[0.42, 0.72], [0.58, 0.7], [0.5, 0.82]] as [number, number][]) {
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(w * 0.5, h * 0.98);
      ctx.quadraticCurveTo(w * 0.5, h * 0.86, w * tx, h * ty); ctx.stroke();
    }
    // punch sky holes across the whole card so the alpha-test silhouette is
    // airy and overlapping cards read as one crown
    ctx.globalCompositeOperation = "destination-out";
    for (let i = 0; i < 46; i++) {
      const a = r() * Math.PI * 2, rr = Math.sqrt(r()) * 0.42 * w;
      ctx.globalAlpha = 0.45 + r() * 0.55;
      ctx.beginPath();
      ctx.ellipse(w * 0.5 + Math.cos(a) * rr, h * 0.4 + Math.sin(a) * rr * 0.85, 2 + r() * 10, 1.5 + r() * 6, r() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
  });
  tex.hasAlpha = true;
  const mat = new StandardMaterial("foliage_" + kind + "Mat", scene);
  mat.diffuseTexture = tex;
  mat.useAlphaFromDiffuseTexture = true;
  mat.transparencyMode = StandardMaterial.MATERIAL_ALPHATEST;
  mat.alphaCutOff = 0.30;
  mat.backFaceCulling = false;
  mat.twoSidedLighting = true;
  mat.specularColor = new Color3(0.05, 0.06, 0.04);
  // a little emissive stands in for leaf translucency (golden-hour rim)
  mat.emissiveColor = new Color3(0.055, 0.065, 0.03);
  return mat;
}

/** Reflective office-window glass card: dark blue gradient + sky streak. */
export function windowGlassMaterial(scene: Scene, name = "facadeGlassMat"): StandardMaterial {
  const tex = canvasTexture(scene, name, 128, 128, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#6f93a8");
    g.addColorStop(0.35, "#3f5f74");
    g.addColorStop(1, "#1b2b36");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = "#eef8ff";
    ctx.beginPath();
    ctx.moveTo(10, 0); ctx.lineTo(42, 0); ctx.lineTo(88, h); ctx.lineTo(56, h); ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 0.1;
    ctx.beginPath();
    ctx.moveTo(70, 0); ctx.lineTo(84, 0); ctx.lineTo(120, h); ctx.lineTo(104, h); ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.fillStyle = "rgba(10,20,28,0.6)";
    ctx.fillRect(0, h / 2 - 2, w, 4);
    ctx.fillRect(w / 2 - 2, 0, 4, h);
  });
  const mat = new StandardMaterial(name, scene);
  mat.diffuseTexture = tex;
  mat.specularColor = new Color3(0.55, 0.65, 0.75);
  mat.emissiveColor = new Color3(0.025, 0.04, 0.05);
  return mat;
}

/** Soft foam / wash ribbon for the shoreline. */
export function foamMaterial(scene: Scene, name = "shoreFoam", tint = "#eef6f4"): StandardMaterial {
  const r = rng(30303);
  const tex = canvasTexture(scene, name, 256, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    // Wavy vertical bands: the box strip is long in Z and narrow in X, so
    // vertical canvas bands map to continuous foam lines parallel to the
    // shoreline (the old horizontal bands were stretched into invisibility).
    const bands = [42, 128, 214];
    for (let bi = 0; bi < bands.length; bi++) {
      const baseX = bands[bi];
      const width = 7 + r() * 13;
      ctx.strokeStyle = `rgba(255,255,255,${0.55 + r() * 0.4})`;
      ctx.lineWidth = width;
      ctx.lineCap = "round";
      ctx.beginPath();
      for (let y = -12; y <= h + 12; y += 10) {
        const x = baseX + Math.sin(y * 0.055 + bi * 1.7) * (5 + r() * 4) + (r() - 0.5) * 2.5;
        if (y < 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      // broken edge foam
      for (let k = 0; k < 34; k++) {
        const y = r() * h;
        const x = baseX + (r() - 0.5) * (width + 22) + Math.sin(y * 0.055 + bi * 1.7) * 5;
        ctx.fillStyle = `rgba(255,255,255,${0.2 + r() * 0.55})`;
        ctx.beginPath();
        ctx.ellipse(x, y, 2 + r() * 7, 1 + r() * 3, r() * 0.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // fine spray speckle between the wash lines
    for (let i = 0; i < 420; i++) {
      ctx.fillStyle = `rgba(255,255,255,${0.12 + r() * 0.4})`;
      ctx.fillRect(r() * w, r() * h, 1 + r() * 5, 1 + r() * 1.6);
    }
  });
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 0.8;
  tex.vScale = 90;
  tex.hasAlpha = true;
  const mat = new StandardMaterial(name + "Mat", scene);
  mat.diffuseTexture = tex;
  mat.opacityTexture = tex;
  mat.diffuseColor = Color3.FromHexString(tint);
  mat.emissiveColor = new Color3(0.55, 0.6, 0.58);
  mat.specularColor = new Color3(0.1, 0.1, 0.1);
  mat.useAlphaFromDiffuseTexture = true;
  mat.alpha = 0.82;
  mat.backFaceCulling = false;
  mat.disableLighting = false;
  return mat;
}

/** Generic PBR metal (guardrails, chrome trim, machinery). Low falls back to Standard. */
export function metalMaterial(
  scene: Scene, name: string, color: string,
  opts: { metallic?: number; roughness?: number; emissive?: string; specular?: number } = {},
): SurfaceMaterial {
  if (!USE_PBR) {
    const mat = solidMaterial(scene, name, color, opts.emissive ? { emissive: opts.emissive } : undefined);
    mat.specularColor = new Color3(opts.specular ?? 0.55, opts.specular ?? 0.55, opts.specular ?? 0.58);
    return mat;
  }
  return pbrSolid(scene, name, color, {
    metallic: opts.metallic ?? 0.85, roughness: opts.roughness ?? 0.32,
    emissive: opts.emissive, envIntensity: 1.25,
  });
}

export function trailerSideMaterial(scene: Scene): SurfaceMaterial {
  const r = rng(14101);
  const tex = canvasTexture(scene, "trailerSide", 1024, 256, (ctx, w, h) => {
    ctx.fillStyle = "#f6f6f2";
    ctx.fillRect(0, 0, w, h);
    // vertical panel seams: subtle (strong rib shading read as curtains)
    for (let x = 0; x < w; x += 128) {
      const grad = ctx.createLinearGradient(x, 0, x + 128, 0);
      grad.addColorStop(0, "rgba(0,0,0,0.02)");
      grad.addColorStop(0.3, "rgba(255,255,255,0.015)");
      grad.addColorStop(1, "rgba(0,0,0,0.018)");
      ctx.fillStyle = grad;
      ctx.fillRect(x, 0, 128, h);
    }
    // horizontal rubbing rails
    ctx.fillStyle = "rgba(0,0,0,0.18)";
    ctx.fillRect(0, 58, w, 5);
    ctx.fillRect(0, h - 66, w, 5);
    ctx.fillStyle = "rgba(255,255,255,0.35)";
    ctx.fillRect(0, 63, w, 2);
    ctx.fillRect(0, h - 61, w, 2);
    // thin green stripe low + hairline top edge (v4: green stays minor)
    ctx.fillStyle = "#0b6b3a";
    ctx.fillRect(0, h - 30, w, 30);
    ctx.fillRect(0, 0, w, 10);
    // reflective conspicuity tape segments along the bottom edge
    for (let x = 8; x < w; x += 72) {
      ctx.fillStyle = (x / 72) % 2 < 1 ? "#e8e8e2" : "#c0392b";
      ctx.fillRect(x, h - 22, 34, 6);
    }
    // v5: stronger road-grime gradient low on the panel + wheel spray arcs
    const grime = ctx.createLinearGradient(0, h - 96, 0, h);
    grime.addColorStop(0, "rgba(84,74,56,0)");
    grime.addColorStop(0.55, "rgba(84,74,56,0.16)");
    grime.addColorStop(1, "rgba(58,50,38,0.34)");
    ctx.fillStyle = grime;
    ctx.fillRect(0, h - 96, w, 96);
    for (let i = 0; i < 1200; i++) { // road grime low down
      ctx.fillStyle = `rgba(74,64,48,${0.05 + r() * 0.1})`;
      ctx.fillRect(r() * w, h - 80 + r() * 78, 2 + r() * 4, 2);
    }
    ctx.fillStyle = "#0b6b3a";
    ctx.font = 'bold 62px "Noto Sans TC","Microsoft JhengHei",sans-serif';
    ctx.textAlign = "center";
    ctx.fillText("榮聯貨運", w / 2, 112);
    ctx.font = "bold 29px sans-serif";
    ctx.fillStyle = "#555555";
    ctx.fillText("RONGLIAN FREIGHT  ·  東海岸冷鏈運輸", w / 2, 158);
  });
  if (!USE_PBR) {
    const bump = canvasTexture(scene, "trailerSideBump", 1024, 256, (ctx, w, h) => {
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#a8a8a8";
      ctx.fillRect(0, 58, w, 5);
      ctx.fillRect(0, h - 66, w, 5);
    });
    const mat = new StandardMaterial("trailerSideMat", scene);
    mat.diffuseTexture = tex;
    mat.bumpTexture = bump;
    mat.specularColor = new Color3(0.15, 0.15, 0.15);
    return mat;
  }
  const mat = pbrFromCanvas(scene, "trailerSide", tex, {
    metallic: 0.08, roughness: 0.46, roughContrast: 0.22, normalStrength: 1.6, bumpLevel: 0.55,
    envIntensity: 0.85, clearCoat: true, clearCoatRoughness: 0.28,
  });
  mat.name = "trailerSideMat";
  return mat;
}

export function solidMaterial(scene: Scene, name: string, color: string, opts?: { emissive?: string; alpha?: number }): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  const c = Color3.FromHexString(color);
  mat.diffuseColor = c;
  if (opts?.emissive) mat.emissiveColor = Color3.FromHexString(opts.emissive);
  if (opts?.alpha !== undefined) {
    mat.alpha = opts.alpha;
    mat.transparencyMode = StandardMaterial.MATERIAL_ALPHABLEND;
  }
  mat.specularColor = new Color3(0.1, 0.1, 0.1);
  return mat;
}

export { pbrFromCanvas };

/**
 * Rice-paddy surface: muddy water between planted rows, with a faint sky
 * reflection. Replaces the v5 flat green boxes that read as floating planes.
 */
export function paddyMaterial(scene: Scene, name: string, tint = "#6e9a3e"): SurfaceMaterial {
  const r = rng(8811);
  const tex = canvasTexture(scene, name, 256, 256, (ctx, w, h) => {
    ctx.fillStyle = "#4f5b35"; ctx.fillRect(0, 0, w, h);
    // flooded mud with a green algae cast
    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = i % 3 ? "rgba(92,108,66,0.35)" : "rgba(150,160,124,0.22)";
      ctx.beginPath(); ctx.ellipse(r() * w, r() * h, 6 + r() * 26, 4 + r() * 16, r() * 3, 0, Math.PI * 2); ctx.fill();
    }
    // planted rows (horizontal bands read as rows when tiled along the field)
    for (let row = 0; row < 10; row++) {
      const y = (row + 0.5) * (h / 10);
      ctx.strokeStyle = row % 2 ? "#7da348" : "#6a9440";
      ctx.lineWidth = 3 + r() * 2;
      ctx.beginPath();
      for (let x = -8; x <= w + 8; x += 8) ctx.lineTo(x, y + Math.sin(x * 0.11 + row) * 1.5);
      ctx.stroke();
      // individual seedlings
      for (let x = 3; x < w; x += 7 + r() * 3) {
        ctx.fillStyle = r() < 0.5 ? "#8bb451" : "#76a044";
        ctx.fillRect(x, y - 2 + r() * 4, 2, 3);
      }
    }
    // water glints
    for (let i = 0; i < 34; i++) {
      ctx.strokeStyle = `rgba(198,218,205,${0.08 + r() * 0.14})`;
      ctx.lineWidth = 1 + r() * 2;
      ctx.beginPath(); ctx.moveTo(r() * w, r() * h); ctx.lineTo(r() * w, r() * h + 2); ctx.stroke();
    }
  });
  tex.wrapU = Texture.WRAP_ADDRESSMODE; tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 3; tex.vScale = 3;
  const mat = new StandardMaterial(name + "Mat", scene);
  mat.diffuseTexture = tex;
  mat.diffuseColor = Color3.FromHexString(tint);
  mat.specularColor = new Color3(0.16, 0.19, 0.14);
  mat.emissiveColor = new Color3(0.02, 0.025, 0.012);
  return mat;
}

/**
 * Wet-sand band for the shoreline: dark, sheened sand that fades into the
 * dry beach on the landward side. The alpha gradient (not a hard edge) is
 * what makes the waterline read as a wash rather than a painted stripe.
 */
export function wetSandMaterial(scene: Scene, name = "wetSand"): StandardMaterial {
  const r = rng(7331);
  const tex = canvasTexture(scene, name, 256, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0.0, "rgba(72,62,46,0)");
    g.addColorStop(0.45, "rgba(62,53,40,0.55)");
    g.addColorStop(0.75, "rgba(48,41,31,0.92)");
    g.addColorStop(1.0, "rgba(40,35,27,0.98)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    // damp mottling + glints along the wash
    for (let i = 0; i < 240; i++) {
      ctx.fillStyle = i % 3 ? "rgba(28,24,18,0.16)" : "rgba(180,174,152,0.12)";
      ctx.beginPath(); ctx.ellipse(r() * w, r() * h, 2 + r() * 12, 1 + r() * 3, r() * 3, 0, Math.PI * 2); ctx.fill();
    }
    for (let i = 0; i < 60; i++) {
      ctx.strokeStyle = `rgba(214,214,198,${0.05 + r() * 0.13})`;
      ctx.lineWidth = 1;
      const y = r() * h;
      ctx.beginPath(); ctx.moveTo(w * 0.55 + r() * w * 0.4, y); ctx.lineTo(w * 0.6 + r() * w * 0.4, y + 0.5); ctx.stroke();
    }
  });
  tex.hasAlpha = true;
  tex.wrapU = Texture.WRAP_ADDRESSMODE; tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 1; tex.vScale = 60;
  const mat = new StandardMaterial(name + "Mat", scene);
  mat.diffuseTexture = tex;
  mat.opacityTexture = tex;
  mat.useAlphaFromDiffuseTexture = true;
  mat.diffuseColor = new Color3(0.55, 0.48, 0.37);
  mat.specularColor = new Color3(0.38, 0.4, 0.38);
  mat.specularPower = 48;
  mat.emissiveColor = new Color3(0.02, 0.018, 0.012);
  mat.alpha = 0.95;
  mat.backFaceCulling = false;
  return mat;
}
