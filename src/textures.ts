import {
  DynamicTexture, Scene, Texture, StandardMaterial, PBRMaterial, Color3,
  Mesh, VertexData, Vector3,
} from "@babylonjs/core";
import { USE_PBR, USE_DENSE_SCENERY } from "./quality";
import { MaterialRegistry } from "./engine/materialRegistry";
import { resolveAssetUrl } from "./engine/assetManager";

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

/**
 * Shared soft radial contact-AO blob material (Phase-5b): one unlit,
 * depth-write-off material reused for traffic, container and depot-prop
 * ground blobs so vehicles/props never float beyond the CSM range.
 * Named meshes `contactShadow_*` still honour the Shadows on/off toggle.
 */
export function getContactBlobMaterial(scene: Scene): StandardMaterial {
  return MaterialRegistry.forScene(scene).getOrCreate("contactBlobMat", () => {
    const tex = canvasTexture(scene, "contactBlobTex", 128, 128, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      const g = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.10, w * 0.5, h * 0.5, w * 0.48);
      g.addColorStop(0.0, "rgba(5,7,10,0.85)");
      g.addColorStop(0.55, "rgba(7,9,13,0.62)");
      g.addColorStop(0.82, "rgba(9,11,15,0.20)");
      g.addColorStop(1.0, "rgba(9,11,15,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    });
    tex.hasAlpha = true;
    const mat = new StandardMaterial("contactBlobMat", scene);
    mat.diffuseTexture = tex;
    mat.opacityTexture = tex;
    mat.useAlphaFromDiffuseTexture = true;
    mat.diffuseColor = new Color3(0, 0, 0);
    mat.emissiveColor = new Color3(0, 0, 0);
    mat.specularColor = new Color3(0, 0, 0);
    mat.disableLighting = true;
    mat.disableDepthWrite = true;
    mat.backFaceCulling = false;
    mat.alpha = 0.9;
    mat.fogEnabled = true;
    return mat;
  });
}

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
/** Manifest of committed files in public/textures/generated/ — prevents speculative 404s on static hosts. */
const GENERATED_TEXTURE_MANIFEST: Record<string, string> = {
  "asphalt-seamless": "asphalt-seamless.jpg",
  "coastal-terrain-seamless": "coastal-terrain-seamless.jpg",
  "concrete-seawall-seamless": "concrete-seawall-seamless.jpg",
  "container-blue": "container-blue.jpg",
  "container-corrugated": "container-corrugated.jpg",
  "container-green": "container-green.jpg",
  "container-ochre": "container-ochre.jpg",
  "container-rust": "container-rust.jpg",
  "grass-field": "grass-field.jpg",
  "gravel-dirt": "gravel-dirt.jpg",
  "key-art-taiwan-coast": "key-art-taiwan-coast.jpg",
  "rock-cliff": "rock-cliff.jpg",
  "warehouse-roller-door": "warehouse-roller-door.jpg",
};

const genProbeCache = new Map<string, Promise<string | null>>();

/** Returns a BASE_URL-safe image URL for a known generated texture, or null (zero speculative 404s). */
function probeGenerated(base: string): Promise<string | null> {
  const cached = genProbeCache.get(base);
  if (cached) return cached;
  const file = GENERATED_TEXTURE_MANIFEST[base];
  if (!file) {
    const miss = Promise.resolve(null);
    genProbeCache.set(base, miss);
    return miss;
  }
  const p = (async () => {
    const url = resolveAssetUrl(`textures/generated/${file}`);
    try {
      const res = await fetch(url, { method: "GET" });
      const ct = res.headers.get("content-type") ?? "";
      if (!res.ok || !ct.startsWith("image/")) return null;
      return url;
    } catch { return null; }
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
  tex.gammaSpace = true; // explicit sRGB color-space contract for albedo textures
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

/** PBR solid colour (metal, chrome, paint, glass), deduplicated via MaterialRegistry. */
export function pbrSolid(
  scene: Scene,
  name: string,
  color: string,
  opts: PbrSurfaceOpts & { emissive?: string; mutable?: boolean } = {},
): PBRMaterial {
  const reg = MaterialRegistry.forScene(scene);
  const key = opts.mutable
    ? `pbrSolid:mut:${name}`
    : `pbrSolid:${color.toLowerCase()}|m:${opts.metallic ?? 0}|r:${opts.roughness ?? 0.6}|a:${opts.alpha ?? 1}|e:${opts.emissive ?? ""}|cc:${opts.clearCoat ? 1 : 0}|env:${opts.envIntensity ?? 1}`;
  return reg.getOrCreate(key, () => {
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
  });
}

/** PBR glass: low roughness + environment reflection + tinted alpha, deduplicated via MaterialRegistry. */
export function pbrGlass(scene: Scene, name: string, color: string, alpha = 0.55): PBRMaterial {
  const reg = MaterialRegistry.forScene(scene);
  return reg.getOrCreate(`pbrGlass:${color.toLowerCase()}|a:${alpha}`, () => {
    const mat = pbrSolid(scene, name, color, {
      metallic: 0.05, roughness: 0.045, alpha, envIntensity: 1.35, mutable: true,
    });
    mat.indexOfRefraction = 1.5;
    mat.backFaceCulling = false;
    mat.needDepthPrePass = true;
    return mat;
  });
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
  return MaterialRegistry.forScene(scene).getOrCreate(`asphalt:${USE_PBR ? "pbr" : "std"}`, () => {
    const r = rng(7101);
    const albedo = canvasTexture(scene, "asphalt", 512, 512, (ctx, w, h) => {
      // Lifted sun-weathered coastal grey-charcoal asphalt (prevents pitch-black crush under ACES)
      ctx.fillStyle = "#5c626a";
      ctx.fillRect(0, 0, w, h);
      // large tonal patches / repairs
      for (let i = 0; i < 26; i++) {
        ctx.fillStyle = r() < 0.5 ? "rgba(25,28,32,0.09)" : "rgba(235,238,240,0.07)";
        ctx.fillRect(r() * w, r() * h, 40 + r() * 130, 26 + r() * 90);
      }
      // aggregate speckle (weathered stone chips)
      for (let i = 0; i < 9000; i++) {
        const g = 74 + Math.floor(r() * 58);
        ctx.fillStyle = `rgb(${g},${g + 3},${g + 6})`;
        ctx.fillRect(r() * w, r() * h, 2, 2);
      }
      // wheel polishing tracks (subtle darker twin bands under lanes)
      ctx.fillStyle = "rgba(18,20,24,0.09)";
      ctx.fillRect(w * 0.16, 0, w * 0.15, h);
      ctx.fillRect(w * 0.69, 0, w * 0.15, h);
      // hairline cracks
      ctx.strokeStyle = "rgba(30,32,36,0.45)";
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 7; i++) {
        ctx.beginPath();
        let x = r() * w, y = r() * h;
        ctx.moveTo(x, y);
        for (let k = 0; k < 6; k++) { x += (r() - 0.5) * 70; y += r() * 42; ctx.lineTo(x, y); }
        ctx.stroke();
      }
      // solid edge lines (solid white), worn
      ctx.fillStyle = "#eceae0";
      ctx.fillRect(10, 0, 9, h);
      ctx.fillRect(w - 19, 0, 9, h);
      ctx.fillStyle = "rgba(92,98,106,0.32)";
      for (let i = 0; i < 260; i++) ctx.fillRect(r() < 0.5 ? 10 + r() * 9 : w - 19 + r() * 9, r() * h, 3, 4);
      // asphalt patch repairs: weathered dark grey rectangles
      for (let i = 0; i < 4; i++) {
        const px = 40 + r() * (w - 160), py = r() * h, pw = 60 + r() * 110, ph = 40 + r() * 80;
        ctx.fillStyle = "rgba(42,46,50,0.22)";
        ctx.fillRect(px, py, pw, ph);
        ctx.strokeStyle = "rgba(28,30,34,0.42)"; ctx.lineWidth = 2.5;
        ctx.strokeRect(px, py, pw, ph);
      }
      // centre dashed line: ~2.9 m dash per 512px tile (tiles are 14 m in V)
      ctx.fillStyle = "#f2c94c";
      ctx.fillRect(w / 2 - 5, 24, 10, 106);
      // worn paint: asphalt-coloured speckle eaten through dash + edge lines
      for (let i = 0; i < 420; i++) {
        ctx.fillStyle = `rgba(92,98,106,${0.22 + r() * 0.35})`;
        const zone = r();
        const wx = zone < 0.45 ? w / 2 - 5 + r() * 10 : (zone < 0.72 ? 10 + r() * 9 : w - 19 + r() * 9);
        ctx.fillRect(wx, zone < 0.45 ? 24 + r() * 106 : r() * h, 2.5, 3);
      }
    });
    albedo.wrapU = Texture.WRAP_ADDRESSMODE;
    albedo.wrapV = Texture.WRAP_ADDRESSMODE;
    albedo.gammaSpace = true;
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
      roughness: 0.78, roughContrast: 0.35, normalStrength: 2.2, bumpLevel: 0.5,
      metallic: 0.02, envIntensity: 0.85,
    });
    mat.name = "asphaltMat";
    mat.backFaceCulling = false;
    void attachGeneratedPbrMaps(scene, mat, ["asphalt-height", "asphalt-seamless", "asphalt", "seamless-asphalt"], {
      roughness: 0.8, roughContrast: 0.45, normalStrength: 4.2, bumpLevel: 0.65, uScale: 4, vScale: 4,
    });
    return mat;
  });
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
    // v7 fine detail-noise layer: dense 1-2 px flecks (dark soil shadow,
    // blade tips, dry straw) so the grass ground keeps grain at chase
    // distance instead of reading as flat green between the tuft cards
    for (let i = 0; i < 15000; i++) {
      const shades = ["#4d6330", "#5c7439", "#718a44", "#85964e", "#a8a468", "#3f5527"];
      ctx.fillStyle = shades[Math.floor(r() * shades.length)];
      ctx.globalAlpha = 0.35 + r() * 0.45;
      ctx.fillRect(r() * w, r() * h, 1 + r() * 1.6, 1 + r() * 2.2);
    }
    ctx.globalAlpha = 1;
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
  const variant = name === "seawall" ? "seawall" : (name === "depotConcrete" || name === "tetrapodConcrete" ? "depot" : "std");
  return MaterialRegistry.forScene(scene).getOrCreate(`concrete:${variant}:${base.toLowerCase()}:${USE_PBR ? "pbr" : "std"}`, () => {
    const r = rng(6101 + variant.length * 131);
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
      // Phase-5b drip masks + foot moss: dark rain runs from panel joints and
      // a damp algae/splash gradient rising from the wall base (canvas bottom)
      for (let i = 0; i < 22; i++) {
        const x = r() * w;
        ctx.fillStyle = `rgba(34,38,34,${0.12 + r() * 0.18})`;
        ctx.fillRect(x, r() * h * 0.25, 2 + r() * 5, 90 + r() * 260);
      }
      const footMoss = ctx.createLinearGradient(0, h * 0.62, 0, h);
      footMoss.addColorStop(0, "rgba(32,52,26,0)");
      footMoss.addColorStop(1, "rgba(32,52,26,0.5)");
      ctx.fillStyle = footMoss;
      ctx.fillRect(0, h * 0.62, w, h * 0.38);
      for (let i = 0; i < 1400; i++) {
        const my = h - Math.pow(r(), 1.7) * h * 0.4;
        ctx.fillStyle = `rgba(${34 + r() * 24 | 0},${62 + r() * 32 | 0},${28 + r() * 18 | 0},${0.14 + r() * 0.28})`;
        ctx.fillRect(r() * w, my, 2 + r() * 4, 2 + r() * 4);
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
      const bump = noiseBump(scene, name + "Bump", 6102 + variant.length, 128, 16, 2600);
      bump.wrapU = Texture.WRAP_ADDRESSMODE; bump.wrapV = Texture.WRAP_ADDRESSMODE;
      bump.uScale = 3; bump.vScale = 3;
      mat.bumpTexture = bump;
      if (variant === "seawall") {
        attachGenerated(scene, ["concrete-seawall-seamless", "concrete-seawall", "concrete", "seawall"], "albedo", (tex) => {
          mat.diffuseTexture = tex;
          tex.uScale = 3; tex.vScale = 1;
        });
      }
      return mat;
    }
    const mat = pbrFromCanvas(scene, name, albedo, {
      roughness: 0.88, roughContrast: 0.22, normalStrength: 2.2, bumpLevel: 0.55, envIntensity: 0.65,
    });
    mat.name = name + "Mat";
    if (variant === "seawall") {
      void attachGeneratedPbrAlbedo(scene, mat, ["concrete-seawall-seamless", "concrete-seawall", "concrete", "seawall"], {
        roughness: 0.88, roughContrast: 0.25, normalStrength: 2.6, bumpLevel: 0.65, uScale: 3, vScale: 1,
      });
    } else if (variant === "depot") {
      void attachGeneratedPbrAlbedo(scene, mat, ["concrete-wall", "concrete"], {
        roughness: 0.9, roughContrast: 0.2, normalStrength: 2.0, uScale: 3, vScale: 3,
      });
    }
    return mat;
  });
}

export function rockMaterial(scene: Scene, name = "rock"): SurfaceMaterial {
  return MaterialRegistry.forScene(scene).getOrCreate(`rock:${USE_PBR ? "pbr" : "std"}`, () => {
    const r = rng(8101);
    const albedo = canvasTexture(scene, name, 512, 512, (ctx, w, h) => {
      ctx.fillStyle = "#5a6b4e"; // subtropical mossy grey-green Taiwan Coast Range rock
      ctx.fillRect(0, 0, w, h);
      // sedimentary strata bands
      for (let y = 0; y < h; y += 18 + r() * 30) {
        ctx.fillStyle = `rgba(${90 + r() * 38 | 0},${102 + r() * 34 | 0},${80 + r() * 24 | 0},0.24)`;
        ctx.fillRect(0, y, w, 10 + r() * 20);
      }
      for (let i = 0; i < 170; i++) { // fractured facets
        const g = 86 + r() * 76;
        ctx.fillStyle = `rgba(${g * 0.92 | 0},${g * 1.02 | 0},${g * 0.82 | 0},0.18)`;
        const x = r() * w, y = r() * h, s = 8 + r() * 36;
        ctx.beginPath();
        ctx.moveTo(x, y); ctx.lineTo(x + s, y + s * 0.3); ctx.lineTo(x + s * 0.4, y + s * 0.8); ctx.closePath();
        ctx.fill();
      }
      for (let i = 0; i < 2600; i++) {
        const g = 76 + r() * 86;
        ctx.fillStyle = `rgb(${g * 0.90 | 0},${g * 1.01 | 0},${g * 0.80 | 0})`;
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
    roughness: 0.9, roughContrast: 0.36, normalStrength: 6.5, bumpLevel: 1.1, uScale: 6, vScale: 4, envIntensity: 0.35,
  });
  return mat;
  });
}

export function corrugatedMaterial(scene: Scene, name: string, base: string, mark?: string, rustWeeps = 14): SurfaceMaterial {
  return MaterialRegistry.forScene(scene).getOrCreate(`corrugated:${base.toLowerCase()}|${mark ?? ""}|${USE_PBR ? "pbr" : "std"}`, () => {
    const r = rng(9101 + base.length * 77);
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
    for (let i = 0; i < rustWeeps; i++) { // rust weeps (per-unit variation)
      ctx.fillStyle = "rgba(120,64,32,0.20)";
      ctx.fillRect(r() * w, r() * h * 0.5, 2 + r() * 4, 30 + r() * 90);
    }
    // container/wall frame: darker top+bottom rails, corner castings and
    // edge posts so a box face reads as a framed panel, not flat siding
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    ctx.fillRect(0, 0, w, 14); ctx.fillRect(0, h - 14, w, 14);
    ctx.fillRect(0, 0, 10, h); ctx.fillRect(w - 10, 0, 10, h);
    ctx.fillStyle = "rgba(255,255,255,0.13)";
    ctx.fillRect(0, 14, w, 3); ctx.fillRect(10, 0, 3, h); ctx.fillRect(w - 13, 0, 3, h);
    ctx.fillStyle = "rgba(20,20,22,0.55)";
    for (const [cx, cy] of [[5, 7], [w - 5, 7], [5, h - 7], [w - 5, h - 7]] as [number, number][]) {
      ctx.fillRect(cx - 6, cy - 6, 12, 12);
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
  });
}

export function rollerDoorMaterial(scene: Scene, name = "rollerDoor"): SurfaceMaterial {
  return MaterialRegistry.forScene(scene).getOrCreate(`rollerDoor:${USE_PBR ? "pbr" : "std"}`, () => {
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
  });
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
  // PBR water: deep East-Taiwan Pacific turquoise-blue with subtle wave specular
  // (calibrated for HDR IBL so grazing angles stay vivid Pacific blue, not blown-out silver).
  const mat = pbrFromCanvas(scene, "ocean", tex, {
    metallic: 0.02, roughness: 0.34, roughContrast: 0.14, normalStrength: 2.6, bumpLevel: 0.55, envIntensity: 0.42,
  });
  mat.name = "oceanMat";
  mat.backFaceCulling = false;
  mat.indexOfRefraction = 1.33;
  return mat;
}

export interface BuildingMaterialOpts {
  /**
   * printed = windows/door painted into the texture (every non-road face,
   * and every face on Low). blank = aged wall only (pipes/stains/conduit),
   * used on the road-facing side at Medium/High where scenery.ts builds
   * real recessed window boxes proud of the wall — printing windows there
   * too ghosted behind the boxes (the v5 defect).
   */
  printed?: boolean;
}

export function buildingMaterial(scene: Scene, name: string, base: string, floors = 4, cols = 5, opts: BuildingMaterialOpts = {}): SurfaceMaterial {
  const printed = opts.printed ?? true;
  // Quantize into 3 shared Taiwan architectural facade palettes in MaterialRegistry
  const slot = Math.abs(base.charCodeAt(1) + floors) % 3;
  const key = `bld:${slot}:${printed ? "p" : "b"}:${USE_PBR ? "pbr" : "std"}`;
  return MaterialRegistry.forScene(scene).getOrCreate(key, () => {
    const r = rng(13101 + slot * 97 + (printed ? 733 : 191));
  const tex = canvasTexture(scene, name, 512, 512, (ctx, w, h) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = "rgba(0,0,0,0.04)";
      ctx.fillRect(r() * w, r() * h, 4, 4);
    }
    // ageing: repaired patches, rain streaks, grime at the foot of the wall
    for (let i = 0; i < 10; i++) {
      ctx.fillStyle = r() < 0.5 ? "rgba(0,0,0,0.05)" : "rgba(255,255,255,0.05)";
      ctx.fillRect(r() * w * 0.85, r() * h * 0.8, 30 + r() * 90, 24 + r() * 70);
    }
    for (let i = 0; i < 18; i++) {
      ctx.fillStyle = `rgba(58,56,50,${0.05 + r() * 0.1})`;
      const x = r() * w;
      ctx.fillRect(x, r() * h * 0.35, 2 + r() * 5, 60 + r() * 180);
    }
    const grime = ctx.createLinearGradient(0, h - 90, 0, h);
    grime.addColorStop(0, "rgba(52,48,40,0)");
    grime.addColorStop(1, "rgba(52,48,40,0.34)");
    ctx.fillStyle = grime;
    ctx.fillRect(0, h - 90, w, 90);
    // windows at double density so they stay small at building scale
    const mx = 26, my = 26;
    const cols2 = cols + 1, floors2 = floors + 1;
    const cw = (w - mx * 2) / cols2;
    const ch = (h - my * 2) / floors2;
    for (let f = 0; f <= floors2; f++) {
      ctx.fillStyle = "rgba(0,0,0,0.10)";
      ctx.fillRect(mx, my + f * ch - 1, w - mx * 2, 2);
    }
    // vertical rainwater pipes + a horizontal conduit run (both variants:
    // the blank road face still reads as a finished wall behind the
    // geometric window boxes, AC units and signs mounted on it)
    for (const pxFrac of [0.07, 0.93]) {
      const px = w * pxFrac;
      ctx.fillStyle = "rgba(66,68,64,0.85)";
      ctx.fillRect(px - 3, my, 6, h - my * 2);
      ctx.fillStyle = "rgba(255,255,255,0.28)";
      ctx.fillRect(px - 3, my, 2, h - my * 2);
    }
    ctx.fillStyle = "rgba(60,62,60,0.55)";
    ctx.fillRect(mx, h * 0.3, w - mx * 2, 4);
    if (!printed) return;
    const glassTones = ["#33424e", "#3d5566", "#2b3a47", "#46586a", "#526576", "#3a4c5a"];
    const doorCol = Math.floor(cols2 / 2);
    for (let f = 0; f < floors2; f++) {
      for (let c = 0; c < cols2; c++) {
        const x = mx + c * cw + cw * 0.18, y = my + f * ch + ch * 0.16;
        const ww = cw * 0.5, hh = ch * 0.55;
        const isDoor = f === floors2 - 1 && c === doorCol;
        if (isDoor) {
          // ground-floor personnel door: dark recess, panelled slab, step
          const dw = cw * 0.44, dh = ch * 0.86;
          const dx = mx + c * cw + (cw - dw) / 2, dy = my + f * ch + ch * 0.14;
          ctx.fillStyle = "rgba(28,30,30,0.75)";
          ctx.fillRect(dx - 4, dy - 2, dw + 8, dh + 6);
          ctx.fillStyle = "#3c4443";
          ctx.fillRect(dx, dy, dw, dh);
          ctx.strokeStyle = "rgba(0,0,0,0.4)"; ctx.lineWidth = 2;
          ctx.strokeRect(dx + 5, dy + 8, dw - 10, dh * 0.38);
          ctx.strokeRect(dx + 5, dy + dh * 0.55, dw - 10, dh * 0.34);
          ctx.fillStyle = "#b9bfc2";
          ctx.fillRect(dx + dw - 9, dy + dh * 0.52, 5, 3);
          ctx.fillStyle = "rgba(90,88,80,0.8)";
          ctx.fillRect(dx - 5, dy + dh + 3, dw + 10, 5);
          continue;
        }
        // recessed frame: dark reveal, then glass with per-pane sky
        // reflection (gradient + diagonal streak, clipped to the pane),
        // mullion cross, and a pale sill with a drop shadow
        ctx.fillStyle = "rgba(26,28,30,0.62)";
        ctx.fillRect(x - 3, y - 3, ww + 6, hh + 7);
        const lit = r() < 0.05;
        const tone = lit ? "#7a622f" : glassTones[Math.floor(r() * glassTones.length)];
        const gg = ctx.createLinearGradient(x, y, x, y + hh);
        gg.addColorStop(0, tone === "#7a622f" ? "#9a7c3e" : "#7e9cb2");
        gg.addColorStop(0.45, tone);
        gg.addColorStop(1, tone === "#7a622f" ? "#66501f" : "#1f2c38");
        ctx.save();
        ctx.beginPath(); ctx.rect(x, y, ww, hh); ctx.clip();
        ctx.fillStyle = gg;
        ctx.fillRect(x, y, ww, hh);
        ctx.globalAlpha = 0.16 + r() * 0.16;
        ctx.fillStyle = "#eef8ff";
        ctx.beginPath();
        ctx.moveTo(x + ww * (0.12 + r() * 0.3), y);
        ctx.lineTo(x + ww * (0.38 + r() * 0.3), y);
        ctx.lineTo(x + ww * 0.72, y + hh);
        ctx.lineTo(x + ww * 0.42, y + hh);
        ctx.closePath(); ctx.fill();
        ctx.globalAlpha = 1;
        ctx.fillStyle = "rgba(16,20,24,0.7)";
        ctx.fillRect(x + ww / 2 - 1, y, 2, hh);
        ctx.fillRect(x, y + hh * 0.48, ww, 2);
        if (r() < 0.35) { // half curtain on some panes
          ctx.fillStyle = "rgba(214,208,192,0.5)";
          ctx.fillRect(x, y, ww * (0.3 + r() * 0.25), hh);
        }
        ctx.restore();
        ctx.fillStyle = "rgba(255,255,255,0.34)";
        ctx.fillRect(x - 3, y + hh + 5, ww + 6, 3);
        ctx.fillStyle = "rgba(0,0,0,0.22)";
        ctx.fillRect(x - 3, y + hh + 8, ww + 6, 3);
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
  // NOTE (v7): no building-facade Carbon file has arrived in
  // public/textures/generated/ yet, and the per-face printed/blank variants
  // above are the design (a single delivered facade image cannot serve the
  // blank road face and the printed side faces at once), so there is
  // deliberately no generated-albedo probe here.
  return mat;
  });
}

/**
 * Flat roof surface (v7): light concrete / standing-seam metal with panel
 * joints, a darker perimeter edge-trim band painted at the texture border
 * (the box top face maps the whole tile), stains and sparse rust weeps at
 * seams. Used on warehouse roofs, town roof slabs and the trailer roof.
 * Rock texture never goes on a roof (cliffs/boulders only).
 */
export function roofMaterial(scene: Scene, name: string, base = "#8f8c84"): SurfaceMaterial {
  const r = rng(21101 + name.length * 57);
  const albedo = canvasTexture(scene, name, 512, 512, (ctx, w, h) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 7000; i++) { // gravel/concrete speckle
      ctx.fillStyle = r() < 0.5 ? "rgba(0,0,0,0.05)" : "rgba(255,255,255,0.045)";
      ctx.fillRect(r() * w, r() * h, 2, 2);
    }
    for (let i = 0; i < 20; i++) { // weather stains
      ctx.fillStyle = r() < 0.6 ? "rgba(62,60,54,0.10)" : "rgba(255,255,255,0.05)";
      ctx.beginPath();
      ctx.ellipse(r() * w, r() * h, 14 + r() * 50, 10 + r() * 30, r() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    // standing seams: raised ribs every 64 px (highlight + shadow pair)
    for (let x = 0; x <= w; x += 64) {
      ctx.fillStyle = "rgba(255,255,255,0.20)";
      ctx.fillRect(x, 0, 3, h);
      ctx.fillStyle = "rgba(30,30,30,0.30)";
      ctx.fillRect(x + 3, 0, 3, h);
    }
    // panel joints across the seams every 128 px
    for (let y = 0; y <= h; y += 128) {
      ctx.fillStyle = "rgba(28,28,28,0.38)";
      ctx.fillRect(0, y, w, 3);
      ctx.fillStyle = "rgba(255,255,255,0.12)";
      ctx.fillRect(0, y + 3, w, 2);
    }
    for (let i = 0; i < 12; i++) { // rust weeps at seam lines
      ctx.fillStyle = "rgba(122,68,34,0.22)";
      const x = Math.floor(r() * 8) * 64 + 3;
      ctx.fillRect(x, r() * h * 0.6, 3, 26 + r() * 70);
    }
    // perimeter edge trim (maps to the roof slab edge on every face)
    ctx.strokeStyle = "rgba(38,38,40,0.55)";
    ctx.lineWidth = 22;
    ctx.strokeRect(11, 11, w - 22, h - 22);
    ctx.strokeStyle = "rgba(255,255,255,0.16)";
    ctx.lineWidth = 3;
    ctx.strokeRect(24, 24, w - 48, h - 48);
  });
  albedo.wrapU = Texture.WRAP_ADDRESSMODE; albedo.wrapV = Texture.WRAP_ADDRESSMODE;
  if (!USE_PBR) {
    const mat = new StandardMaterial(name + "Mat", scene);
    mat.diffuseTexture = albedo;
    mat.specularColor = new Color3(0.10, 0.10, 0.10);
    const bump = noiseBump(scene, name + "Bump", 21102 + name.length, 128, 30, 3200);
    bump.wrapU = Texture.WRAP_ADDRESSMODE; bump.wrapV = Texture.WRAP_ADDRESSMODE;
    mat.bumpTexture = bump;
    return mat;
  }
  const mat = pbrFromCanvas(scene, name, albedo, {
    metallic: 0.22, roughness: 0.62, roughContrast: 0.28, normalStrength: 3.0, bumpLevel: 0.8, envIntensity: 0.8,
  });
  mat.name = name + "Mat";
  // A delivered metal-roof tile (when it arrives) is used as a fine detail
  // overlay only, so the painted seams/edge trim above always survive.
  void attachGeneratedPbrDetail(scene, mat, ["metal-roof", "metal-roof-seamless", "corrugated-metal"], {
    metallic: 0.3, roughness: 0.55, roughContrast: 0.3, normalStrength: 3.2, bumpLevel: 0.85,
    uScale: 3, vScale: 3, scale: 3, alpha: 0.4, blendMode: "soft-light",
  });
  return mat;
}

/**
 * Depot concrete apron (v7): one tile per pad top face — expansion-joint
 * grid, oil spots, tire arcs, cracks, worn painted bay markings flush with
 * the surface (corner ticks + a hatched no-park box; no floating decals).
 * The pad top UV maps the whole texture once (26 m x 48 m), so the joint
 * grid is drawn in canvas proportion to land at ~5 m physical spacing.
 */
export function depotApronMaterial(scene: Scene, name = "depotApronA"): SurfaceMaterial {
  const r = rng(22101 + name.length * 97);
  const albedo = canvasTexture(scene, name, 1024, 1024, (ctx, w, h) => {
    ctx.fillStyle = "#a2a29b";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 26000; i++) {
      ctx.fillStyle = r() < 0.5 ? "rgba(0,0,0,0.045)" : "rgba(255,255,255,0.04)";
      ctx.fillRect(r() * w, r() * h, 2, 2);
    }
    for (let i = 0; i < 46; i++) { // broad tonal patches / stains
      ctx.fillStyle = r() < 0.55 ? `rgba(70,68,60,${0.04 + r() * 0.08})` : `rgba(255,255,255,${0.03 + r() * 0.05})`;
      ctx.beginPath();
      ctx.ellipse(r() * w, r() * h, 26 + r() * 110, 18 + r() * 70, r() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    // Phase-5b edge moss creeping in from the apron borders
    for (let i = 0; i < 2600; i++) {
      const sideSel = r();
      const ex = sideSel < 0.3 ? r() * w * 0.06 : sideSel < 0.6 ? w - r() * w * 0.06 : r() * w;
      const ey = sideSel < 0.6 ? r() * h : (r() < 0.5 ? r() * h * 0.06 : h - r() * h * 0.06);
      ctx.fillStyle = `rgba(${40 + r() * 22 | 0},${64 + r() * 30 | 0},${30 + r() * 16 | 0},${0.10 + r() * 0.22})`;
      ctx.fillRect(ex, ey, 2 + r() * 4, 2 + r() * 4);
    }
    // Phase-5c stronger oil stains: dark glossy cores with feathered halos
    // clustered near bay centres (parked-truck drip zones), not uniform dust.
    for (let i = 0; i < 42; i++) {
      const x = r() * w, y = r() * h, rad = 10 + r() * 30;
      const g = ctx.createRadialGradient(x, y, 1, x, y, rad);
      g.addColorStop(0, "rgba(16,16,18,0.44)");
      g.addColorStop(0.45, "rgba(24,24,26,0.26)");
      g.addColorStop(1, "rgba(28,28,30,0)");
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(x, y, rad, rad * (0.45 + r() * 0.45), r() * 3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(12,12,14,0.5)";
      ctx.beginPath(); ctx.ellipse(x, y, rad * 0.3, rad * 0.18, r() * 3, 0, Math.PI * 2); ctx.fill();
    }
    // Phase-5c skid marks: paired tyre arcs (dual-wheel tracks ~26 px apart)
    // plus a few straight acceleration streaks out of the bays.
    ctx.lineCap = "round";
    for (let i = 0; i < 16; i++) {
      const cx = r() * w, cy = r() * h, rad = 90 + r() * 260, a0 = r() * Math.PI * 2;
      const a1 = a0 + 0.5 + r() * 0.9;
      for (const off of [0, 26]) {
        ctx.strokeStyle = `rgba(24,24,26,${0.16 + r() * 0.16})`;
        ctx.lineWidth = 8 + r() * 5;
        ctx.beginPath();
        ctx.arc(cx, cy, rad + off, a0, a1);
        ctx.stroke();
      }
    }
    for (let i = 0; i < 10; i++) { // straight worn polish streaks along bay exits
      const y = r() * h;
      ctx.strokeStyle = `rgba(28,28,30,${0.12 + r() * 0.14})`;
      ctx.lineWidth = 10 + r() * 8;
      ctx.beginPath();
      ctx.moveTo(r() * w * 0.3, y);
      ctx.lineTo(w * (0.55 + r() * 0.4), y + (r() - 0.5) * 40);
      ctx.stroke();
    }
    // hairline cracks (Phase-5c: bolder, branching)
    ctx.strokeStyle = "rgba(36,34,32,0.58)"; ctx.lineWidth = 2.6;
    for (let i = 0; i < 14; i++) {
      ctx.beginPath();
      let x = r() * w, y = r() * h;
      ctx.moveTo(x, y);
      for (let k = 0; k < 5; k++) { x += (r() - 0.5) * 90; y += (r() - 0.5) * 90; ctx.lineTo(x, y); }
      ctx.stroke();
    }
    // Phase-5c drain grates + channel drain: dark slatted grates along the
    // apron low edge and a grated channel crossing the yard.
    const drainY = h * 0.86;
    ctx.fillStyle = "rgba(30,30,30,0.85)";
    ctx.fillRect(w * 0.04, drainY, w * 0.92, 14);
    ctx.fillStyle = "rgba(150,150,144,0.85)";
    for (let x = w * 0.04; x < w * 0.96; x += 22) ctx.fillRect(x, drainY + 2, 7, 10);
    for (let i = 0; i < 6; i++) {
      const gx = w * (0.08 + i * 0.15), gy = h * (0.12 + (i % 3) * 0.22);
      ctx.fillStyle = "rgba(26,26,26,0.9)";
      ctx.fillRect(gx, gy, 52, 20);
      ctx.fillStyle = "rgba(158,158,150,0.9)";
      for (let sx = gx + 5; sx < gx + 48; sx += 9) ctx.fillRect(sx, gy + 3, 4, 14);
    }
    // expansion joints: 6 slabs across (X, 26 m -> ~4.3 m), 10 along (Z, 48 m -> ~4.8 m)
    ctx.strokeStyle = "rgba(36,36,34,0.55)"; ctx.lineWidth = 3;
    for (let i = 1; i < 6; i++) { ctx.beginPath(); ctx.moveTo((w / 6) * i, 0); ctx.lineTo((w / 6) * i, h); ctx.stroke(); }
    for (let i = 1; i < 10; i++) { ctx.beginPath(); ctx.moveTo(0, (h / 10) * i); ctx.lineTo(w, (h / 10) * i); ctx.stroke(); }
    ctx.strokeStyle = "rgba(255,255,255,0.10)"; ctx.lineWidth = 1;
    for (let i = 1; i < 6; i++) { ctx.beginPath(); ctx.moveTo((w / 6) * i + 3, 0); ctx.lineTo((w / 6) * i + 3, h); ctx.stroke(); }
    // painted bay markings along the warehouse edge (canvas left band):
    // worn yellow corner ticks per bay, flush paint (speckle-eroded)
    ctx.strokeStyle = "#c9a227"; ctx.lineWidth = 9; ctx.lineCap = "square";
    const bayX = w * 0.3;
    for (let b = 0; b < 6; b++) {
      const y0 = h * 0.08 + b * h * 0.145;
      ctx.beginPath();
      ctx.moveTo(w * 0.05, y0); ctx.lineTo(bayX, y0);
      ctx.moveTo(bayX, y0); ctx.lineTo(bayX, y0 + h * 0.09);
      ctx.moveTo(bayX, y0 + h * 0.145); ctx.lineTo(w * 0.05, y0 + h * 0.145);
      ctx.stroke();
    }
    // hatched no-park box near the weighbridge end (canvas bottom-right)
    ctx.save();
    ctx.beginPath(); ctx.rect(w * 0.62, h * 0.82, w * 0.3, h * 0.13); ctx.clip();
    ctx.strokeStyle = "rgba(201,162,39,0.85)"; ctx.lineWidth = 8;
    ctx.strokeRect(w * 0.62, h * 0.82, w * 0.3, h * 0.13);
    for (let i = -2; i < 12; i++) {
      ctx.beginPath();
      ctx.moveTo(w * 0.62 + i * 34, h * 0.97);
      ctx.lineTo(w * 0.62 + i * 34 + 44, h * 0.82);
      ctx.stroke();
    }
    ctx.restore();
    // worn paint: erase speckle over the whole tile (hits paint hardest
    // visually because the paint is saturated) + dark scuffs
    for (let i = 0; i < 2400; i++) {
      ctx.fillStyle = `rgba(162,162,155,${0.15 + r() * 0.3})`;
      ctx.fillRect(r() * w * 0.95, r() * h, 3, 3);
    }
  });
  albedo.wrapU = Texture.WRAP_ADDRESSMODE; albedo.wrapV = Texture.WRAP_ADDRESSMODE;
  if (!USE_PBR) {
    const mat = new StandardMaterial(name + "Mat", scene);
    mat.diffuseTexture = albedo;
    mat.specularColor = new Color3(0.06, 0.06, 0.06);
    const bump = noiseBump(scene, name + "Bump", 22102 + name.length, 128, 22, 4000);
    bump.wrapU = Texture.WRAP_ADDRESSMODE; bump.wrapV = Texture.WRAP_ADDRESSMODE;
    mat.bumpTexture = bump;
    return mat;
  }
  const mat = pbrFromCanvas(scene, name, albedo, {
    roughness: 0.9, roughContrast: 0.24, normalStrength: 2.4, bumpLevel: 0.65, envIntensity: 0.45,
  });
  mat.name = name + "Mat";
  void attachGeneratedPbrDetail(scene, mat, ["concrete-wall", "concrete-wall-seamless", "concrete"], {
    roughness: 0.92, roughContrast: 0.2, normalStrength: 2.2, bumpLevel: 0.6,
    uScale: 4, vScale: 4, scale: 4, alpha: 0.35, blendMode: "soft-light",
  });
  return mat;
}

/**
 * Weathered wood planks (v7): pallet deck boards, crates. Horizontal
 * planks with grain streaks, knots, gaps, nail heads and grey weathering,
 * so pallets/crates never read as flat painted boxes.
 */
export function woodMaterial(scene: Scene, name: string, base = "#9c7a52"): SurfaceMaterial {
  const r = rng(23101 + name.length * 41);
  const albedo = canvasTexture(scene, name, 512, 512, (ctx, w, h) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    const planks = 6;
    const ph = h / planks;
    for (let p = 0; p < planks; p++) {
      const y0 = p * ph;
      const tone = 0.82 + r() * 0.36;
      ctx.fillStyle = `rgba(${Math.floor(70 * tone)},${Math.floor(48 * tone)},${Math.floor(26 * tone)},0.28)`;
      ctx.fillRect(0, y0, w, ph);
      // grain streaks along the plank
      for (let i = 0; i < 34; i++) {
        ctx.strokeStyle = r() < 0.5 ? `rgba(74,52,30,${0.10 + r() * 0.22})` : `rgba(214,182,134,${0.08 + r() * 0.16})`;
        ctx.lineWidth = 1 + r() * 1.6;
        const gy = y0 + r() * ph;
        ctx.beginPath();
        ctx.moveTo(0, gy);
        for (let x = 0; x <= w; x += 42) ctx.lineTo(x, gy + Math.sin(x * 0.05 + p * 3 + i) * 2.2);
        ctx.stroke();
      }
      // a knot or two per plank
      for (let i = 0; i < 2; i++) {
        const kx = r() * w, ky = y0 + ph * (0.3 + r() * 0.4);
        ctx.strokeStyle = "rgba(66,44,24,0.55)"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(kx, ky, 4 + r() * 6, 3 + r() * 4, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = "rgba(58,38,20,0.7)";
        ctx.beginPath(); ctx.ellipse(kx, ky, 2.4, 1.8, 0, 0, Math.PI * 2); ctx.fill();
      }
      // grey weather patches
      if (r() < 0.7) {
        ctx.fillStyle = `rgba(138,134,122,${0.10 + r() * 0.16})`;
        ctx.beginPath();
        ctx.ellipse(r() * w, y0 + ph / 2, 30 + r() * 80, ph * 0.4, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // plank gap shadow + top highlight
      ctx.fillStyle = "rgba(24,16,8,0.65)";
      ctx.fillRect(0, y0 + ph - 3, w, 3);
      ctx.fillStyle = "rgba(255,240,210,0.14)";
      ctx.fillRect(0, y0, w, 2);
    }
    // board-end joints + nail heads at plank ends
    ctx.fillStyle = "rgba(24,16,8,0.5)";
    for (let p = 0; p < planks; p++) {
      const jx = r() * w;
      ctx.fillRect(jx, p * ph, 3, ph);
    }
    ctx.fillStyle = "rgba(38,34,30,0.85)";
    for (const nx of [14, w - 14]) {
      for (let p = 0; p < planks; p++) {
        ctx.beginPath(); ctx.arc(nx, p * ph + ph / 2, 3, 0, Math.PI * 2); ctx.fill();
      }
    }
  });
  albedo.wrapU = Texture.WRAP_ADDRESSMODE; albedo.wrapV = Texture.WRAP_ADDRESSMODE;
  if (!USE_PBR) {
    const mat = new StandardMaterial(name + "Mat", scene);
    mat.diffuseTexture = albedo;
    mat.specularColor = new Color3(0.03, 0.03, 0.03);
    const bump = noiseBump(scene, name + "Bump", 23102 + name.length, 128, 30, 3000);
    bump.wrapU = Texture.WRAP_ADDRESSMODE; bump.wrapV = Texture.WRAP_ADDRESSMODE;
    mat.bumpTexture = bump;
    return mat;
  }
  const mat = pbrFromCanvas(scene, name, albedo, {
    roughness: 0.85, roughContrast: 0.26, normalStrength: 2.8, bumpLevel: 0.75, envIntensity: 0.45,
  });
  mat.name = name + "Mat";
  return mat;
}

/**
 * Bent palm-frond geometry (v7): a 3-column strip whose centreline arcs
 * from vertical (base at origin, crown) to drooping (tip), bending toward
 * local +Z. Placed with rotation.set(lean, yaw, roll) it radiates from the
 * crown and arches/droops like a real frond — unlike a rigid plane or box
 * blade. UV v runs base(0)->tip(1) to match the frond canvas texture.
 */
export function bentFrondMesh(scene: Scene, name: string, width: number, length: number, bend = 1.5): Mesh {
  const rows = 7, cols = 3;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const R = length / Math.max(0.2, bend);
  for (let i = 0; i < rows; i++) {
    const t = i / (rows - 1);
    const phi = t * bend;
    const y = R * Math.sin(phi);
    const z = R * (1 - Math.cos(phi));
    const taper = 1 - 0.5 * t * t;
    for (let c = 0; c < cols; c++) {
      const u = c / (cols - 1);
      pos.push((u - 0.5) * width * taper, y, z);
      uv.push(u, t);
    }
  }
  for (let i = 0; i < rows - 1; i++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = i * cols + c, b = a + 1, cc = a + cols, d = cc + 1;
      idx.push(a, b, cc, b, d, cc);
    }
  }
  const nrm: number[] = [];
  VertexData.ComputeNormals(pos, idx, nrm);
  const m = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = pos; vd.normals = nrm; vd.uvs = uv; vd.indices = idx;
  vd.applyToMesh(m);
  return m;
}

export function signMaterial(scene: Scene, name: string, lines: string[], sub?: string): StandardMaterial {
  const key = `sign:${lines.join("|")}|${sub ?? ""}`;
  return MaterialRegistry.forScene(scene).getOrCreate(key, () => {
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
    mat.emissiveTexture = tex;
    mat.emissiveColor = new Color3(0.22, 0.22, 0.22);
    mat.specularColor = new Color3(0, 0, 0);
    // Single-sided front face so the galvanized metal backing box shows cleanly from behind
    mat.backFaceCulling = true;
    return mat;
  });
}

export function shopSignMaterial(scene: Scene, name: string, text: string, bg: string, fg = "#ffffff"): StandardMaterial {
  const key = `shopSign:${text}|${bg.toLowerCase()}|${fg.toLowerCase()}`;
  return MaterialRegistry.forScene(scene).getOrCreate(key, () => {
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
    mat.emissiveTexture = tex;
    mat.emissiveColor = new Color3(0.24, 0.24, 0.24);
    mat.specularColor = new Color3(0.05, 0.05, 0.05);
    mat.backFaceCulling = true;
    return mat;
  });
}

/** High-contrast Taiwanese truck licence plate (readable at chase distance). */
export function plateMaterial(scene: Scene, text = "AW·2688"): StandardMaterial {
  // Phase-5c: cached per plate text (front+rear plates share one material).
  return MaterialRegistry.forScene(scene).getOrCreate<StandardMaterial>(`plate:${text}`, () => {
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
  });
}

/** Grass tuft card: alpha-tested crossed planes, two colour variants. */
export function grassTuftMaterial(scene: Scene, dry = false): StandardMaterial {
  const r = rng(dry ? 20202 : 20201);
  const tex = canvasTexture(scene, dry ? "grassTuftDry" : "grassTuft", 128, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const shades = dry ? ["#c4b06a", "#d6c27a", "#a89350", "#e2d08c", "#bfae72"] : ["#5c8c3a", "#6f9c48", "#7fae52", "#4d7a30", "#93bb62", "#86a84e", "#678f3e"];
    for (let i = 0; i < 78; i++) {
      const x0 = 8 + r() * (w - 16);
      const lean = (r() - 0.5) * 22;
      const hgt = 26 + r() * 96;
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
      const leafSet = ["#4c7d2c", "#5a8c34", "#699b3d", "#78a848", "#86b454", "#3f6d27", "#93c05e"];
      // v7: 64 dense, wider leaflet pairs (v6's 46 thin ellipses read as a
      // few sticks at distance). Leaflets angle further outward toward the
      // tip and overlap the rachis, so even a single card reads as a frond.
      for (let i = 0; i < 64; i++) {
        const t = i / 63;
        const by = h * 0.985 - (h * 0.94) * t;
        const bend = Math.sin(t * Math.PI) * w * 0.02;
        const bx = w * 0.5 + bend;
        const len = (0.24 + 0.26 * Math.sin(Math.PI * (0.12 + 0.82 * t))) * w;
        for (const side of [-1, 1]) {
          for (let layer = 0; layer < 2; layer++) {
            const ang = side * (1.02 - 0.30 * t) + 0.16 + side * layer * 0.16;
            ctx.save(); ctx.translate(bx, by); ctx.rotate(ang);
            ctx.fillStyle = leafSet[(i + (side > 0 ? 2 : 0) + layer * 3) % leafSet.length];
            ctx.globalAlpha = 0.82 + r() * 0.18;
            const llen = len * (1 - layer * 0.22);
            ctx.beginPath();
            ctx.ellipse(llen * 0.52, 0, llen * 0.56, 3.4 + 3.4 * (1 - t) * (1 - layer * 0.3), 0, 0, Math.PI * 2);
            ctx.fill();
            // sun catch-light on the upper edge of the leaflet
            ctx.fillStyle = "rgba(196,215,126,0.30)";
            ctx.beginPath(); ctx.ellipse(llen * 0.6, -1.6, llen * 0.28, 1.1, 0, 0, Math.PI * 2); ctx.fill();
            ctx.restore();
          }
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
      ? ["#3d7030", "#4c8638", "#5c9642", "#6aa54b", "#7cb356", "#8fc063", "#356b2a", "#487d38"]
      : ["#57843a", "#679644", "#7aa84e", "#8aba58", "#9cc468", "#4c7530"];
    // A leaf MASS, not a miniature tree: the trunk/branches are geometry, so
    // the card only needs overlapping clusters and sky holes. This is what
    // stops several cards from reading as several little lollipops.
    const tips: [number, number][] = kind === "broadleaf"
      ? [[0.16, 0.30], [0.34, 0.18], [0.55, 0.16], [0.76, 0.22], [0.88, 0.38], [0.30, 0.44], [0.58, 0.42], [0.46, 0.62], [0.72, 0.60]]
      : [[0.18, 0.40], [0.38, 0.24], [0.60, 0.22], [0.82, 0.38], [0.50, 0.46], [0.30, 0.56]];
    for (const [cx, cy] of tips) {
      const rad = (kind === "broadleaf" ? 0.16 : 0.14) * (0.8 + r() * 0.5);
      const count = kind === "broadleaf" ? 165 : 175;
      for (let i = 0; i < count; i++) {
        const a = r() * Math.PI * 2;
        const rr = Math.sqrt(r()) * rad * w;
        const x = cx * w + Math.cos(a) * rr;
        const y = cy * h + Math.sin(a) * rr * 0.85;
        const size = (kind === "broadleaf" ? 10 : 7) + r() * (kind === "broadleaf" ? 15 : 10);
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
    // branch structure inside the card: limbs fan from the crown base into
    // the clusters (the long trunk/branch cylinders are geometry)
    ctx.strokeStyle = "#54402a"; ctx.lineCap = "round";
    for (const [tx, ty] of [[0.30, 0.46], [0.44, 0.34], [0.62, 0.30], [0.78, 0.44], [0.50, 0.66]] as [number, number][]) {
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(w * 0.5, h * 0.99);
      ctx.quadraticCurveTo(w * (0.5 + tx * 0.3), h * 0.82, w * tx, h * ty); ctx.stroke();
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(w * tx, h * ty);
      ctx.lineTo(w * (tx + (tx - 0.5) * 0.25), h * (ty - 0.09)); ctx.stroke();
    }
    // punch sky holes across the whole card so the alpha-test silhouette is
    // airy and overlapping cards read as one crown (v7: fewer/smaller than
    // v6, which shredded the crown into sparse speckle)
    ctx.globalCompositeOperation = "destination-out";
    for (let i = 0; i < 26; i++) {
      const a = r() * Math.PI * 2, rr = Math.sqrt(r()) * 0.40 * w;
      ctx.globalAlpha = 0.30 + r() * 0.45;
      ctx.beginPath();
      ctx.ellipse(w * 0.5 + Math.cos(a) * rr, h * 0.4 + Math.sin(a) * rr * 0.85, 2 + r() * 7, 1.5 + r() * 4.5, r() * 3, 0, Math.PI * 2);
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
  mat.emissiveColor = new Color3(0.075, 0.085, 0.045);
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
  const r = rng(30303 + name.length * 131);
  const tex = canvasTexture(scene, name, 256, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    // v7 foam LACE: irregular blotches concentrated at the band centre and
    // fading to transparent at both u edges (tile-safe across the wash),
    // elongated along canvas Y (the along-shore direction after the plane
    // rotation), wrapped in v by drawing every blotch at y, y-h and y+h.
    // Two planes with two independent textures/offsets animate as separate
    // wash bands in world.ts (v6 shared one texture across all bands).
    const blotch = (x: number, y: number, rx: number, ry: number, a: number, warm: boolean) => {
      for (const oy of [-h, 0, h]) {
        ctx.fillStyle = warm ? `rgba(255,255,255,${a})` : `rgba(214,232,238,${a})`;
        ctx.beginPath();
        ctx.ellipse(x, y + oy, rx, ry, (r() - 0.5) * 0.4, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    for (let i = 0; i < 850; i++) {
      const u = (r() + r() + r()) / 3; // centre-weighted across the band
      const edgeFade = Math.pow(Math.max(0, 1 - Math.abs(u - 0.5) * 2), 1.3);
      if (edgeFade <= 0.02) continue;
      const x = u * w;
      const y = r() * h;
      blotch(x, y, 2 + r() * 10, 3 + r() * 15, edgeFade * (0.18 + r() * 0.55), r() < 0.8);
    }
    // a few soft sinuous wash lines through the lace
    for (const [bx, bw, ba] of [[0.34, 5, 0.20], [0.52, 7, 0.28], [0.68, 5, 0.18]] as [number, number, number][]) {
      ctx.strokeStyle = `rgba(255,255,255,${ba})`;
      ctx.lineWidth = bw;
      ctx.lineCap = "round";
      for (const oy of [-h, 0, h]) {
        ctx.beginPath();
        for (let y = -10; y <= h + 10; y += 9) {
          const x = bx * w + Math.sin(y * 0.05 + bx * 20) * 7;
          if (y < 0) ctx.moveTo(x, y + oy); else ctx.lineTo(x, y + oy);
        }
        ctx.stroke();
      }
    }
  });
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 1;
  tex.vScale = 64;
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

export function solidMaterial(
  scene: Scene,
  name: string,
  color: string,
  opts?: { emissive?: string; alpha?: number; backFaceCulling?: boolean; specular?: [number, number, number]; mutable?: boolean },
): StandardMaterial {
  return MaterialRegistry.forScene(scene).getSolid(name, color, {
    emissive: opts?.emissive,
    alpha: opts?.alpha,
    backFaceCulling: opts?.backFaceCulling,
    specular: opts?.specular,
    mutableKey: opts?.mutable ? name : undefined,
  });
}

export { pbrFromCanvas };

/**
 * Rice-paddy surface: muddy water between planted rows, with a faint sky
 * reflection. Replaces the v5 flat green boxes that read as floating planes.
 */
export function paddyMaterial(scene: Scene, name: string, tint = "#6e9a3e"): SurfaceMaterial {
  const slot = Math.abs(tint.charCodeAt(2) + name.length) % 2;
  return MaterialRegistry.forScene(scene).getOrCreate(`paddy:${slot}`, () => {
    const r = rng(8811 + slot * 31);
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
  });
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
    g.addColorStop(0.32, "rgba(66,56,42,0.55)");
    g.addColorStop(0.62, "rgba(52,44,33,0.88)");
    g.addColorStop(0.85, "rgba(40,35,27,0.97)");
    g.addColorStop(1.0, "rgba(34,30,24,0.99)");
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
  mat.diffuseColor = new Color3(0.48, 0.42, 0.32);
  mat.specularColor = new Color3(0.38, 0.4, 0.38);
  mat.specularPower = 48;
  mat.emissiveColor = new Color3(0.02, 0.018, 0.012);
  mat.alpha = 0.95;
  mat.backFaceCulling = false;
  return mat;
}
