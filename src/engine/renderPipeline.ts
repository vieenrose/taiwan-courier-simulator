import {
  Scene, Vector3, Color3, Color4, Camera, HemisphericLight, DirectionalLight,
  ShadowGenerator, CascadedShadowGenerator, DefaultRenderingPipeline,
  ImageProcessingConfiguration, SSAO2RenderingPipeline, AbstractMesh, Mesh,
} from "@babylonjs/core";
// Required side-effect import in Babylon ESM builds so shadow map render targets activate.
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import {
  IS_LOW, IS_HIGH, USE_SHADOWS, USE_SSAO, USE_ENV, type Quality, QUALITY,
} from "../quality";
import { SUN_TRAVEL, buildSky } from "../sky";
import type { AssetManager } from "./assetManager";

export interface StaticShadowEntry {
  mesh: AbstractMesh;
  cx: number;
  cz: number;
  radius: number;
}

/** Patterns that should NEVER cast shadows (ground, road, ocean, decals, foliage dust, wires, tiny fasteners). */
const NEVER_CAST_RE =
  /ground|roadMesh|roadShoulder|ocean|zone|beacon|cloudPuff|shore|pad$|riceStrip|riceWater|riceField|skyDome|sunDisc|contactShadow|archShadow|PanelDecal|powerWires|reflectorStud|grassTuft|brakeGlow|lug|bolt|fastener|delineator|harbourEdgeLine|wetSand|foam/i;

/**
 * Distance-culled shadow caster manager for CascadedShadowGenerator.
 *
 * Replaces the v6 `scene.meshes.forEach(m => shadowGen.addShadowCaster(m))`
 * anti-pattern (which registered 1,600+ casters including 96 lug nuts and far
 * buildings, exploding draws from 705 -> 2,366).
 *
 * Keeps hero rig structural casters permanently registered and dynamically adds
 * only nearby structural static meshes within `cullRadius` of the truck, throttled
 * to every ~150 ms or >=5 m movement and bounded by `maxActiveCasters`.
 */
export class ShadowCasterManager {
  private readonly shadowGen: CascadedShadowGenerator | null;
  private readonly heroCasters = new Set<AbstractMesh>();
  private readonly staticCandidates: StaticShadowEntry[] = [];
  private readonly activeStatics = new Set<AbstractMesh>();
  private readonly cullRadius: number;
  private readonly maxActiveCasters: number;

  private lastX = Number.NaN;
  private lastZ = Number.NaN;
  private lastUpdateMs = -1e9;
  private forceDirty = true;

  constructor(
    shadowGen: CascadedShadowGenerator | null,
    opts?: { cullRadius?: number; maxActiveCasters?: number },
  ) {
    this.shadowGen = shadowGen;
    this.cullRadius = opts?.cullRadius ?? (IS_HIGH ? 105 : 88);
    // Keep shadow passes lean: 2 cascades (Medium) or 3 cascades (High) multiply active casters.
    this.maxActiveCasters = opts?.maxActiveCasters ?? (IS_HIGH ? 40 : 44);
  }

  /** Register structural hero casters (tractor hull/cab, trailer hull, wheels — NEVER tiny trim/bolts). */
  registerHeroCasters(meshes: AbstractMesh[]): void {
    if (!this.shadowGen) return;
    for (const m of meshes) {
      if (!m || m.isDisposed() || NEVER_CAST_RE.test(m.name)) continue;
      if (this.heroCasters.has(m)) continue;
      this.heroCasters.add(m);
      this.shadowGen.addShadowCaster(m, false);
    }
  }

  /** Replace hero shadow casters cleanly when swapping trailer GLB variants. */
  replaceHeroCasters(meshes: AbstractMesh[]): void {
    if (!this.shadowGen) return;
    for (const old of this.heroCasters) {
      if (!old.isDisposed()) this.shadowGen.removeShadowCaster(old, false);
    }
    this.heroCasters.clear();
    this.registerHeroCasters(meshes);
  }

  /** Register static world meshes eligible for distance-culled shadow casting. */
  registerStaticCandidates(meshes: AbstractMesh[]): void {
    if (!this.shadowGen) return;
    const seen = new Set(this.staticCandidates.map((e) => e.mesh));
    for (const m of meshes) {
      if (!m || m.isDisposed() || !m.isVisible || !m.isEnabled()) continue;
      if (this.heroCasters.has(m) || seen.has(m)) continue;
      if (NEVER_CAST_RE.test(m.name)) continue;
      if (m instanceof Mesh && m.getTotalVertices() === 0) continue;

      m.computeWorldMatrix(true);
      const bi = m.getBoundingInfo();
      const ext = bi.boundingBox.extendSizeWorld;
      const maxDim = Math.max(ext.x, ext.y, ext.z) * 2;
      // Skip tiny decorative fragments (<0.6 m) and huge map-wide ribbons (>260 m)
      if (maxDim < 0.6 || (ext.x > 220 && ext.z > 220)) continue;

      const c = bi.boundingBox.centerWorld;
      const radius = Math.hypot(ext.x, ext.z);
      this.staticCandidates.push({ mesh: m, cx: c.x, cz: c.z, radius });
      seen.add(m);
    }
    this.forceDirty = true;
  }

  /** Replace static candidate pool (used by Phase 1 spatial chunk streamer when active chunks change). */
  replaceStaticCandidates(meshes: AbstractMesh[]): void {
    if (!this.shadowGen) return;
    this.staticCandidates.length = 0;
    this.registerStaticCandidates(meshes);
  }

  /** Force an immediate re-evaluation on next update (e.g. after teleporting or spawning GLB props). */
  markDirty(): void {
    this.forceDirty = true;
  }

  /**
   * Throttled distance-based caster update: runs at most once per 150 ms or 5 m movement.
   */
  update(truckX: number, truckZ: number, nowMs: number): void {
    if (!this.shadowGen) return;
    const moved = Number.isNaN(this.lastX)
      ? Infinity
      : Math.hypot(truckX - this.lastX, truckZ - this.lastZ);
    if (!this.forceDirty && moved < 5.0 && nowMs - this.lastUpdateMs < 150) {
      return;
    }

    this.lastX = truckX;
    this.lastZ = truckZ;
    this.lastUpdateMs = nowMs;
    this.forceDirty = false;

    const r = this.cullRadius;
    const budget = Math.max(0, this.maxActiveCasters - this.heroCasters.size);

    const nearby: { entry: StaticShadowEntry; dist: number }[] = [];
    for (const entry of this.staticCandidates) {
      if (entry.mesh.isDisposed() || !entry.mesh.isVisible || !entry.mesh.isEnabled()) continue;
      const edgeDist = Math.hypot(entry.cx - truckX, entry.cz - truckZ) - entry.radius;
      if (edgeDist <= r) {
        nearby.push({ entry, dist: edgeDist });
      }
    }
    if (nearby.length > budget) {
      nearby.sort((a, b) => a.dist - b.dist);
      nearby.length = budget;
    }

    const desired = new Set<AbstractMesh>(nearby.map((n) => n.entry.mesh));

    // Remove out-of-range casters
    for (const m of this.activeStatics) {
      if (!desired.has(m)) {
        this.shadowGen.removeShadowCaster(m, false);
        this.activeStatics.delete(m);
      }
    }
    // Add newly in-range casters
    for (const m of desired) {
      if (!this.activeStatics.has(m)) {
        this.shadowGen.addShadowCaster(m, false);
        this.activeStatics.add(m);
      }
    }
  }

  /** Exact live count of meshes currently in the shadow-map render list. */
  get activeCasterCount(): number {
    if (!this.shadowGen) return 0;
    return this.shadowGen.getShadowMap()?.renderList?.length ?? (this.heroCasters.size + this.activeStatics.size);
  }
}

export interface RenderPipelineBundle {
  quality: Quality;
  hemi: HemisphericLight;
  sun: DirectionalLight;
  csm: CascadedShadowGenerator | null;
  shadowManager: ShadowCasterManager;
  defaultPipeline: DefaultRenderingPipeline | null;
  ssaoPipeline: SSAO2RenderingPipeline | null;
  setSSAO: (enabled: boolean) => boolean;
  update: (truckX: number, truckZ: number, nowMs: number, truckY?: number, inTunnel?: boolean) => void;
}

/**
 * Phase-0 Rendering & Lighting Pipeline:
 *  - Bright HDR sky-lit IBL + ACES Filmic tone mapping (eliminates crushed pitch-black shadows/asphalt)
 *  - Natural coastal sky/ground hemispheric fill + warm East-Pacific directional sun
 *  - Stabilized CascadedShadowGenerator (2 cascades Medium, 3 cascades High) with ShadowCasterManager
 *  - Tuned SSAO2 on High preset
 */
export async function createRenderPipeline(
  scene: Scene,
  camera: Camera,
  assetManager: AssetManager,
): Promise<RenderPipelineBundle> {
  scene.clearColor = IS_LOW
    ? new Color4(0.55, 0.68, 0.80, 1)
    : new Color4(0.62, 0.74, 0.85, 1);
  scene.fogMode = Scene.FOGMODE_EXP2;
  scene.fogDensity = IS_LOW ? 0.00028 : 0.00022;
  scene.fogColor = new Color3(0.80, 0.84, 0.80);

  if (!IS_LOW) {
    buildSky(scene);
  }

  if (USE_ENV) {
    await assetManager.loadEnvironmentIbl({
      name: "taiwanCoastHdrIbl",
      intensity: 0.92,
      sunBoost: 1.0,
    });
  }

  // Balanced sky/ground hemispheric fill so shaded sides & asphalt remain readable under ACES
  const hemi = new HemisphericLight("hemi", new Vector3(0.14, 1, 0.08), scene);
  hemi.intensity = IS_LOW ? 0.88 : 0.56;
  hemi.diffuse = new Color3(0.76, 0.84, 0.94);
  hemi.groundColor = new Color3(0.56, 0.50, 0.42);

  // Golden-hour sun over the eastern Pacific (+X = East, -Z = South -> SUN_TRAVEL aims WNW)
  const sunDir = IS_LOW ? new Vector3(-0.85, -0.42, 0.25).normalize() : SUN_TRAVEL.clone();
  const sun = new DirectionalLight("sun", sunDir, scene);
  sun.diffuse = IS_LOW ? new Color3(1.0, 0.85, 0.62) : new Color3(1.0, 0.88, 0.68);
  sun.specular = IS_LOW ? new Color3(1.0, 0.90, 0.75) : new Color3(1.0, 0.90, 0.74);
  sun.intensity = IS_LOW ? 2.2 : 3.1;
  sun.position.set(190, 95, -55);

  if (!IS_LOW) {
    // Soft shadowless sky-bounce counter-fill keeps backlit cab faces & sign backs crisp
    const fillA = new DirectionalLight("fillA", new Vector3(0.38, -0.45, -0.80).normalize(), scene);
    fillA.intensity = 0.28;
    fillA.diffuse = new Color3(0.76, 0.82, 0.90);
    fillA.specular = new Color3(0.06, 0.07, 0.09);
  }

  // Cascaded Shadow Generator (2 cascades on Medium, 3 on High)
  let csm: CascadedShadowGenerator | null = null;
  if (USE_SHADOWS) {
    const mapSize = IS_HIGH ? 2048 : 1024;
    csm = new CascadedShadowGenerator(mapSize, sun);
    csm.numCascades = IS_HIGH ? 3 : 2;
    csm.stabilizeCascades = true;
    csm.lambda = 0.72;
    csm.cascadeBlendPercentage = 0.08;
    csm.shadowMaxZ = IS_HIGH ? 115 : 95;
    csm.autoCalcDepthBounds = false;
    csm.bias = 0.0008;
    csm.normalBias = 0.025;
    csm.usePercentageCloserFiltering = true;
    csm.filteringQuality = IS_HIGH ? ShadowGenerator.QUALITY_MEDIUM : ShadowGenerator.QUALITY_LOW;
    csm.darkness = 0.20; // keep cast shadows natural & readable, never pure #000000 crush
    csm.setTransparencyShadow(true);
  }

  const shadowManager = new ShadowCasterManager(csm, {
    cullRadius: IS_HIGH ? 105 : 88,
    maxActiveCasters: IS_HIGH ? 40 : 44,
  });

  // Post-processing: ACES Filmic tone mapping + FXAA (Medium & High); SSAO2 (High only)
  let defaultPipeline: DefaultRenderingPipeline | null = null;
  let ssaoPipeline: SSAO2RenderingPipeline | null = null;
  if (!IS_LOW) {
    defaultPipeline = new DefaultRenderingPipeline("defaultPipeline", true, scene, [camera]);
    defaultPipeline.fxaaEnabled = true;
    const ip = defaultPipeline.imageProcessing;
    ip.toneMappingEnabled = true;
    ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    ip.exposure = 1.06;
    ip.contrast = 1.08;
    ip.vignetteEnabled = true;
    ip.vignetteWeight = 0.28;
    ip.vignetteStretch = 0.85;

    if (USE_SSAO) {
      const ssao = new SSAO2RenderingPipeline("ssao2", scene, { ssaoRatio: 0.75, blurRatio: 1 }, [camera], false);
      ssaoPipeline = ssao;
      ssao.radius = 2.6;
      ssao.totalStrength = 1.35;
      ssao.samples = 16;
      ssao.maxZ = 160;
      ssao.minZAspect = 0.15;
      ssao.expensiveBlur = true;
      ssao.bilateralSamples = 12;
      ssao.bilateralSoften = 0.6;
      ssao.bilateralTolerance = 0.05;
    }
  }

  const setSSAO = (enabled: boolean): boolean => {
    if (!ssaoPipeline) return false;
    if (enabled) scene.postProcessRenderPipelineManager.attachCamerasToRenderPipeline("ssao2", camera);
    else scene.postProcessRenderPipelineManager.detachCamerasFromRenderPipeline("ssao2", camera);
    return true;
  };

  const update = (truckX: number, truckZ: number, nowMs: number, truckY = 0, inTunnel = false) => {
    sun.position.set(truckX + 210, truckY + (IS_LOW ? 95 : 86), truckZ - 62);
    // Subtle enclosed lighting transition inside 玉長隧道 (still bright & legible!)
    const targetHemi = inTunnel ? (IS_LOW ? 0.42 : 0.28) : (IS_LOW ? 0.88 : 0.56);
    const targetSun = inTunnel ? (IS_LOW ? 0.55 : 0.65) : (IS_LOW ? 2.2 : 3.1);
    hemi.intensity += (targetHemi - hemi.intensity) * 0.16;
    sun.intensity += (targetSun - sun.intensity) * 0.16;
    shadowManager.update(truckX, truckZ, nowMs);
  };

  return {
    quality: QUALITY,
    hemi,
    sun,
    csm,
    shadowManager,
    defaultPipeline,
    ssaoPipeline,
    setSSAO,
    update,
  };
}
