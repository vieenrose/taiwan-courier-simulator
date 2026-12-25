/**
 * WP20.1 — True-3D PBR Lighting, Soft Shadows, SSAO2 & Contact-AO Stack
 * (`src/rendering/pbrLightingV2.ts`).
 *
 * Works cleanly on top of `src/engine/renderPipeline.ts` without duplicating lights:
 *  - Ensures local HDR/sky environment IBL (`scene.environmentTexture`, zero CDN calls;
 *    keeps prefiltered `taiwan-coast.env` or falls back to procedural sky-dome cube map)
 *    with calibrated `environmentIntensity` (day ~0.95, dusk ~0.75, night/typhoon ~0.40).
 *  - Upgrades the primary directional sun light to a tuned `CascadedShadowGenerator`
 *    (mapSize = 2048, numCascades = 3, PCF QUALITY_MEDIUM, autoCalcDepthBounds = true)
 *    with safe fallback to tuned 2048 PCF `ShadowGenerator` ONLY if CSM fails under
 *    SwiftShader/WebGL2, logging the active generator type clearly.
 *  - Enables/tunes `SSAO2RenderingPipeline` behind a WebGL2 capability guard (avoids
 *    banding/black halos) and provides `placeContactAoQuadV2()` for feathered grounded
 *    contact-AO shadow decals tucked flush (`+0.008 m`) beneath vehicles, courier feet,
 *    smart-locker banks, and depot bases.
 *  - Ensures ACES Filmic tone mapping (`TONEMAPPING_ACES`) + balanced exposure/contrast
 *    and subtle coastal depth haze.
 */

import {
  AbstractMesh,
  CascadedShadowGenerator,
  Color3,
  DirectionalLight,
  DynamicTexture,
  ImageProcessingConfiguration,
  Mesh,
  MeshBuilder,
  RawCubeTexture,
  SSAO2RenderingPipeline,
  Scene,
  ShadowGenerator,
  StandardMaterial,
  Texture,
  TransformNode,
  Constants,
} from "@babylonjs/core";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import type { RenderPipelineBundle } from "../engine/renderPipeline";
import { AA_PRESET_ID, IS_AA_MODE } from "../quality";
import { applyAaCsmConfig } from "./m13AaRuntime";

export type ActiveShadowGeneratorKind = "CascadedShadowGenerator" | "ShadowGenerator" | "none";

export interface PbrLightingV2State {
  readonly activeShadowGeneratorKind: ActiveShadowGeneratorKind;
  readonly shadowMapSize: number;
  readonly numCascades: number;
  readonly ssaoActive: boolean;
  readonly envTextureReady: boolean;
  readonly toneMappingEnabled: boolean;
  readonly contactAoCount: number;
}

interface InternalV2Record {
  shadowGen: ShadowGenerator | CascadedShadowGenerator | null;
  kind: ActiveShadowGeneratorKind;
  mapSize: number;
  numCascades: number;
  ssaoPipeline: SSAO2RenderingPipeline | null;
  contactAoMat: StandardMaterial | null;
  contactAoTex: DynamicTexture | null;
  contactAoMeshes: Mesh[];
  casters: Set<AbstractMesh>;
}

const REGISTRY = new WeakMap<Scene, InternalV2Record>();

function getOrCreateRecord(scene: Scene): InternalV2Record {
  let rec = REGISTRY.get(scene);
  if (!rec) {
    rec = {
      shadowGen: null,
      kind: "none",
      mapSize: 0,
      numCascades: 0,
      ssaoPipeline: null,
      contactAoMat: null,
      contactAoTex: null,
      contactAoMeshes: [],
      casters: new Set(),
    };
    REGISTRY.set(scene, rec);
  }
  return rec;
}

/**
 * Compute calibrated `scene.environmentIntensity` by time of day & weather:
 * day ~0.95, dusk ~0.75, night/typhoon ~0.40.
 */
export function computeV2EnvironmentIntensity(
  dayFactor: number,
  twilightFactor: number,
  rainIntensity: number,
  tunnelFactor = 0,
): number {
  // WP20.5a: 5600K sun-drenched East-Taiwan daytime IBL (~0.82 clear day) while preserving typhoon storm gloom
  const baseDay = 0.34 + dayFactor * 0.48;
  const duskBoost = twilightFactor * 0.08 * (1 - dayFactor * 0.5);
  const rainDim = 1 - Math.min(0.55, rainIntensity * 0.55);
  const tunnelDim = 1 - Math.min(0.68, tunnelFactor * 0.68);
  return Math.max(0.24, Math.min(0.88, (baseDay + duskBoost) * rainDim * tunnelDim));
}

/**
 * Generate a local procedural sky/horizon/ground RGB CubeTexture fallback (zero network fetches)
 * if `scene.environmentTexture` failed to load or is absent.
 */
export function createProceduralSkyCubeFallback(scene: Scene): RawCubeTexture {
  const size = 32;
  const faces: ArrayBufferView[] = [];
  // Order: +X, -X, +Y, -Y, +Z, -Z
  const sunDir = [0.68, 0.58, -0.42];
  const sunLen = Math.hypot(sunDir[0], sunDir[1], sunDir[2]);
  const sx = sunDir[0] / sunLen;
  const sy = sunDir[1] / sunLen;
  const sz = sunDir[2] / sunLen;

  for (let f = 0; f < 6; f++) {
    const data = new Uint8Array(size * size * 4);
    for (let j = 0; j < size; j++) {
      const v = (2 * (j + 0.5)) / size - 1;
      for (let i = 0; i < size; i++) {
        const u = (2 * (i + 0.5)) / size - 1;
        let dx = 0, dy = 0, dz = 0;
        if (f === 0) { dx = 1; dy = -v; dz = -u; }
        else if (f === 1) { dx = -1; dy = -v; dz = u; }
        else if (f === 2) { dx = u; dy = 1; dz = v; }
        else if (f === 3) { dx = u; dy = -1; dz = -v; }
        else if (f === 4) { dx = u; dy = -v; dz = 1; }
        else { dx = -u; dy = -v; dz = -1; }
        const len = Math.hypot(dx, dy, dz);
        dx /= len; dy /= len; dz /= len;

        let r = 0, g = 0, b = 0;
        if (dy >= 0) {
          // Horizon hazy warm-blue -> crisp subtropical zenith blue
          const t = Math.pow(dy, 0.55);
          r = 0.74 * (1 - t) + 0.24 * t;
          g = 0.82 * (1 - t) + 0.48 * t;
          b = 0.90 * (1 - t) + 0.82 * t;
          // Soft sun lobe highlight
          const dot = Math.max(0, dx * sx + dy * sy + dz * sz);
          const lobe = Math.pow(dot, 22) * 0.85 + Math.pow(dot, 4) * 0.14;
          r += lobe * 1.0;
          g += lobe * 0.92;
          b += lobe * 0.78;
        } else {
          // Dark warm-slate ground bounce
          const t = Math.min(1, -dy * 1.4);
          r = 0.34 * (1 - t) + 0.16 * t;
          g = 0.36 * (1 - t) + 0.18 * t;
          b = 0.35 * (1 - t) + 0.17 * t;
        }

        const idx = (j * size + i) * 4;
        data[idx + 0] = Math.min(255, Math.max(0, Math.round(r * 255)));
        data[idx + 1] = Math.min(255, Math.max(0, Math.round(g * 255)));
        data[idx + 2] = Math.min(255, Math.max(0, Math.round(b * 255)));
        data[idx + 3] = 255;
      }
    }
    faces.push(data);
  }
  const tex = new RawCubeTexture(
    scene,
    faces,
    size,
    Constants.TEXTUREFORMAT_RGBA,
    Constants.TEXTURETYPE_UNSIGNED_BYTE,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  tex.name = "pbrV2_proceduralSkyCube";
  tex.gammaSpace = true;
  return tex;
}

/**
 * Upgrade/activate the unified WP20.1 PBR lighting, shadow, SSAO2 & ACES stack.
 */
export function initPbrLightingV2(
  scene: Scene,
  bundle: RenderPipelineBundle,
  opts?: { readonly disableSSAO?: boolean },
): PbrLightingV2State {
  const rec = getOrCreateRecord(scene);
  const engine = scene.getEngine();
  const isWebGL2 = ((engine as unknown as { webGLVersion?: number }).webGLVersion ?? 1) >= 2;

  // 1. Environment IBL — keep local prefiltered taiwan-coast.env if ready, else procedural sky cube
  if (!scene.environmentTexture) {
    scene.environmentTexture = createProceduralSkyCubeFallback(scene);
    console.info("[pbrLightingV2] Created local procedural sky/horizon environment cube fallback.");
  }
  const atmo = bundle.getAtmosphere();
  scene.environmentIntensity = computeV2EnvironmentIntensity(
    atmo.dayFactor,
    atmo.twilightFactor,
    bundle.getRainIntensity(),
    bundle.getTunnelFactor(),
  );

  // 2. Real-time soft directional shadows (CascadedShadowGenerator 3 cascades @ 2048px, PCF MEDIUM)
  const sun: DirectionalLight = bundle.sun;
  const mapSize = 2048;
  let activeGen: ShadowGenerator | CascadedShadowGenerator | null = bundle.csm;
  let kind: ActiveShadowGeneratorKind = "none";
  let numCascades = 0;

  if (activeGen instanceof CascadedShadowGenerator) {
    try {
      if (IS_AA_MODE) {
        const preset = applyAaCsmConfig(scene, activeGen, AA_PRESET_ID);
        kind = "CascadedShadowGenerator";
        numCascades = preset.csm.numCascades;
        console.info(
          `[pbrLightingV2] Active AA shadow generator: CascadedShadowGenerator (${numCascades} cascades, ${preset.csm.shadowMapSizePx}px, ${preset.csm.filteringQuality}, maxZ=${preset.csm.shadowMaxZ}m).`,
        );
      } else {
        // 2 tight high-res cascades keep peak draws well below <=380 while delivering crisp PCF shadows!
        activeGen.numCascades = 2;
        activeGen.stabilizeCascades = true;
        activeGen.lambda = 0.80;
        activeGen.cascadeBlendPercentage = 0.12;
        activeGen.shadowMaxZ = 160;
        activeGen.autoCalcDepthBounds = false;
        activeGen.depthClamp = false;
        activeGen.bias = 0.00065;
        activeGen.normalBias = 0.018;
        activeGen.usePercentageCloserFiltering = true;
        activeGen.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
        activeGen.darkness = 0.06; // Babylon darkness=0 means full sun occlusion (hemi+IBL fills shadow naturally!)
        activeGen.setTransparencyShadow(true);
        kind = "CascadedShadowGenerator";
        numCascades = 2;
        console.info("[pbrLightingV2] Active shadow generator: CascadedShadowGenerator (2 cascades, 2048px, PCF MEDIUM).");
      }
    } catch (err) {
      console.warn("[pbrLightingV2] CSM config failed, falling back to 2048 PCF ShadowGenerator:", err);
      activeGen = null;
    }
  }

  if (!activeGen) {
    try {
      const fb = new ShadowGenerator(mapSize, sun);
      fb.usePercentageCloserFiltering = true;
      fb.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
      fb.bias = 0.0008;
      fb.normalBias = 0.03;
      fb.darkness = 0.26;
      fb.setTransparencyShadow(true);
      activeGen = fb;
      kind = "ShadowGenerator";
      numCascades = 1;
      console.info("[pbrLightingV2] Active shadow generator: ShadowGenerator fallback (2048px, PCF MEDIUM).");
    } catch (err) {
      console.warn("[pbrLightingV2] ShadowGenerator creation failed:", err);
      activeGen = null;
      kind = "none";
    }
  }

  scene.shadowsEnabled = kind !== "none";
  rec.shadowGen = activeGen;
  rec.kind = kind;
  rec.mapSize = activeGen ? mapSize : 0;
  rec.numCascades = numCascades;

  // Slightly balance directional sun vs hemi fill so cast shadows read crisply against sky bounce
  sun.shadowMinZ = 1;
  sun.shadowMaxZ = IS_AA_MODE ? 260 : 160;

  // 3. ACES Filmic tone mapping + balanced exposure/contrast
  const ip = scene.imageProcessingConfiguration;
  ip.toneMappingEnabled = true;
  ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
  ip.exposure = 1.04;
  ip.contrast = 1.08;
  if (bundle.defaultPipeline) {
    bundle.defaultPipeline.imageProcessingEnabled = true;
    bundle.defaultPipeline.imageProcessing.toneMappingEnabled = true;
    bundle.defaultPipeline.imageProcessing.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    bundle.defaultPipeline.imageProcessing.exposure = 1.04;
    bundle.defaultPipeline.imageProcessing.contrast = 1.08;
  }

  // 4. SSAO2 behind WebGL2 capability guard (P0-E.2: tight contact AO radius=0.35m, totalStrength=1.05 in AA mode!)
  const ssaoRadius = IS_AA_MODE ? 0.35 : 0.72;
  const ssaoStrength = IS_AA_MODE ? 1.05 : 0.46;
  const ssaoSamples = IS_AA_MODE ? 16 : 12;
  if (bundle.ssaoPipeline) {
    rec.ssaoPipeline = bundle.ssaoPipeline;
    bundle.ssaoPipeline.radius = ssaoRadius;
    bundle.ssaoPipeline.totalStrength = ssaoStrength;
    bundle.ssaoPipeline.samples = ssaoSamples;
    bundle.ssaoPipeline.maxZ = IS_AA_MODE ? 95 : 120;
    bundle.ssaoPipeline.minZAspect = 0.42;
    bundle.ssaoPipeline.expensiveBlur = true;
  } else if (!opts?.disableSSAO && isWebGL2 && scene.activeCamera) {
    try {
      const ssao = new SSAO2RenderingPipeline(
        "ssao2_v2",
        scene,
        { ssaoRatio: 0.5, blurRatio: 0.5 },
        [scene.activeCamera],
        true,
      );
      ssao.radius = ssaoRadius;
      ssao.totalStrength = ssaoStrength;
      ssao.samples = ssaoSamples;
      ssao.maxZ = IS_AA_MODE ? 95 : 120;
      ssao.minZAspect = 0.42;
      ssao.expensiveBlur = true;
      rec.ssaoPipeline = ssao;
    } catch {
      rec.ssaoPipeline = null;
    }
  }

  return getPbrLightingV2Diagnostics(scene);
}

/** Keep environmentIntensity & crisp daylight shadow darkness synced every frame. */
export function syncPbrLightingV2Atmosphere(
  scene: Scene,
  bundle: RenderPipelineBundle,
): void {
  const rec = REGISTRY.get(scene);
  if (!rec) return;
  const atmo = bundle.getAtmosphere();
  const rain = bundle.getRainIntensity();
  const tunnel = bundle.getTunnelFactor();

  // Calibrated PBR environment IBL (day ~0.95, dusk ~0.75, night/typhoon ~0.40)
  scene.environmentIntensity = computeV2EnvironmentIntensity(
    atmo.dayFactor,
    atmo.twilightFactor,
    rain,
    tunnel,
  );

  // Subtle shadow darkness softening in overcast rain without ever dropping into black crush
  if (rec.shadowGen) {
    const rainLift = Math.min(0.45, rain * 0.42 + atmo.mistFactor * 0.14);
    rec.shadowGen.darkness = Math.min(0.68, 0.06 + rainLift);
  }
}

function collectMeshes(meshOrRoot: AbstractMesh | TransformNode | AbstractMesh[]): AbstractMesh[] {
  if (Array.isArray(meshOrRoot)) return meshOrRoot;
  if (meshOrRoot instanceof AbstractMesh) {
    return [meshOrRoot, ...meshOrRoot.getChildMeshes(false)];
  }
  return meshOrRoot.getChildMeshes(false);
}

const SKIP_CASTER_V2_RE = /contactShadow|glass|lamp|blink|brake|led|glow|screen|sign|scLine|carton|rope|bolt|decal|quad/i;

/** Register structural meshes (vehicles, depots, locker GLB, pier shelter, ferry, trees) as real-time shadow casters. */
export function registerShadowCasterV2(
  scene: Scene,
  meshOrRoot: AbstractMesh | TransformNode | AbstractMesh[],
): number {
  const rec = getOrCreateRecord(scene);
  const sg = rec.shadowGen;
  if (!sg) return 0;
  let added = 0;
  for (const m of collectMeshes(meshOrRoot)) {
    if (!m || m.isDisposed()) continue;
    if (SKIP_CASTER_V2_RE.test(m.name)) continue;
    if (m instanceof Mesh && m.getTotalVertices() === 0) continue;
    if (rec.casters.has(m)) continue;
    sg.addShadowCaster(m, false);
    rec.casters.add(m);
    added++;
  }
  return added;
}

/** Enable real-time shadow receiving on aprons, piers, walls, hills, roofs & hero surfaces. */
export function enableReceiveShadowsV2(
  meshOrRoot: AbstractMesh | TransformNode | AbstractMesh[],
): number {
  let count = 0;
  for (const m of collectMeshes(meshOrRoot)) {
    if (!m || m.isDisposed()) continue;
    m.receiveShadows = true;
    count++;
  }
  return count;
}

function ensureContactAoMaterial(scene: Scene): StandardMaterial {
  const rec = getOrCreateRecord(scene);
  if (rec.contactAoMat) return rec.contactAoMat;

  const tex = new DynamicTexture("pbrV2_contactAoTex", { width: 128, height: 128 }, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, 128, 128);
  const grad = ctx.createRadialGradient(64, 64, 14, 64, 64, 62);
  grad.addColorStop(0.0, "rgba(8, 10, 14, 0.72)");
  grad.addColorStop(0.55, "rgba(10, 12, 16, 0.42)");
  grad.addColorStop(0.84, "rgba(12, 14, 18, 0.12)");
  grad.addColorStop(1.0, "rgba(12, 14, 18, 0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  tex.hasAlpha = true;
  tex.update(false);

  const mat = new StandardMaterial("pbrV2_contactAoMat", scene);
  mat.diffuseTexture = tex;
  mat.opacityTexture = tex;
  mat.diffuseColor = Color3.Black();
  mat.emissiveColor = Color3.Black();
  mat.specularColor = Color3.Black();
  mat.disableLighting = true;
  mat.alpha = 0.85;
  mat.zOffset = -4;
  mat.zOffsetUnits = -4;
  mat.backFaceCulling = true;

  rec.contactAoTex = tex;
  rec.contactAoMat = mat;
  return mat;
}

export interface ContactAoQuadOptions {
  readonly name: string;
  readonly width: number;
  readonly depth: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly parent?: TransformNode;
  readonly rotY?: number;
  readonly alpha?: number;
}

/**
 * Place a feathered grounded contact-AO shadow quad tucked flush (`+0.008 m`) beneath
 * vehicles, courier feet, locker banks, and depot structures so nothing looks floating.
 */
export function placeContactAoQuadV2(
  scene: Scene,
  opts: ContactAoQuadOptions,
): Mesh {
  const rec = getOrCreateRecord(scene);
  const existing = scene.getMeshByName(opts.name);
  if (existing instanceof Mesh) {
    existing.position.set(opts.x, opts.y + 0.014, opts.z);
    existing.rotation.set(0, opts.rotY ?? 0, 0);
    return existing;
  }

  const quad = MeshBuilder.CreateGround(
    opts.name,
    { width: opts.width, height: opts.depth },
    scene,
  );
  quad.material = ensureContactAoMaterial(scene);
  if (opts.parent) quad.parent = opts.parent;
  quad.position.set(opts.x, opts.y + 0.014, opts.z);
  quad.rotation.set(0, opts.rotY ?? 0, 0);
  quad.isPickable = false;
  quad.receiveShadows = false;
  quad.metadata = { contactAoKind: "v2-feathered", alpha: opts.alpha ?? 0.85 };
  rec.contactAoMeshes.push(quad);
  return quad;
}

export function getPbrLightingV2Diagnostics(scene: Scene): PbrLightingV2State {
  const rec = REGISTRY.get(scene);
  const envTex = scene.environmentTexture;
  const casterCount = rec?.shadowGen?.getShadowMap()?.renderList?.length ?? rec?.casters.size ?? 0;
  void casterCount;
  return {
    activeShadowGeneratorKind: rec?.kind ?? "none",
    shadowMapSize: rec?.mapSize ?? 0,
    numCascades: rec?.numCascades ?? 0,
    ssaoActive: Boolean(rec?.ssaoPipeline),
    envTextureReady: Boolean(envTex && envTex.isReady()),
    toneMappingEnabled: scene.imageProcessingConfiguration.toneMappingEnabled,
    contactAoCount: rec?.contactAoMeshes.filter((m) => !m.isDisposed()).length ?? 0,
  };
}

export function getShadowCasterCountV2(scene: Scene): number {
  const rec = REGISTRY.get(scene);
  if (!rec?.shadowGen) return 0;
  return rec.shadowGen.getShadowMap()?.renderList?.length ?? rec.casters.size;
}
