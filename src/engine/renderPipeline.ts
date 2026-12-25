import {
  Scene, Vector3, Color3, Color4, Camera, HemisphericLight, DirectionalLight,
  ShadowGenerator, CascadedShadowGenerator, DefaultRenderingPipeline,
  ImageProcessingConfiguration, SSAO2RenderingPipeline, AbstractMesh, Mesh,
  ColorGradingTexture,
} from "@babylonjs/core";
// Required side-effect import in Babylon ESM builds so shadow map render targets activate.
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import {
  IS_LOW, IS_HIGH, USE_SHADOWS, USE_SSAO, USE_ENV, IS_AA_MODE, AA_PRESET_ID, type Quality, QUALITY,
} from "../quality";
import {
  applyAaCsmConfig,
  applyAaDefaultPipelineConfig,
  updateAaSceneEnvironment,
} from "../rendering/m13AaRuntime";
import {
  SUN_TRAVEL, buildSkyRig, computeSkyAtmosphere, type SkyRig, type SkyAtmosphereState,
} from "../sky";
import { resolveAssetUrl, type AssetManager } from "./assetManager";
import { P13_SHADOW_SPEC } from "../world/phase13Specs";
import { P14_SHADOW_SPEC } from "../world/phase14Specs";
import {
  createWeatherControllerState,
  getWeatherVisualState,
  setWeatherState as setWeatherStatePure,
  setRainIntensityImmediate,
  stepWeather,
  type WeatherStateId,
  type WeatherVisualState,
} from "./weatherStates";

export interface StaticShadowEntry {
  mesh: AbstractMesh;
  cx: number;
  cz: number;
  radius: number;
}

/** Patterns that should NEVER cast shadows (ground, road asphalt, flat aprons, ocean, decals, wires, tiny fasteners). */
const NEVER_CAST_RE =
  /ground|terrainChunk|distantTerrain|roadMesh|roadShoulder|roadAsphalt|jctApron|jctStopBar|jctGore|depotPad|depotApron|baySide|bayEnd|bayDash|ocean|xiuguluanRiver|zone|beacon|cloudPuff|shore|pad$|riceStrip|riceWater|riceField|skyDome|sunDisc|moonDisc|nightStar|contactShadow|archShadow|PanelDecal|powerWires|reflectorStud|grassTuft|brakeGlow|lug|bolt|fastener|delineator|harbourEdgeLine|wetSand|foam|rainStreak|windshieldRain/i;

const NEVER_CAST_MAT_RE =
  /roadAsphalt|roadShoulder|depotApron|taiwanTerrainSplat|roadMarkWhite|roadMarkYellow|ets2BayBracket|pacificOcean/i;

export interface ShadowDiagnostics {
  readonly shadowsEnabled: boolean;
  readonly csmActive: boolean;
  readonly numCascades: number;
  readonly mapSize: number;
  readonly darkness: number;
  readonly shadowMaxZ: number;
  readonly casterCount: number;
  readonly heroCasterCount: number;
  readonly thinCasterCount: number;
  readonly staticCasterCount: number;
  readonly receiverCount: number;
  /** Phase 13 WP13.2 cascaded shadow & contact AO tuning diagnostics. */
  readonly cascadeCount: number;
  readonly cascadeLambda: number;
  readonly cascadeBlend: number;
  readonly cascadeSplitNearM: number;
  readonly cascade0Bias: number;
  readonly cascade0NormalBias: number;
  readonly cascade1Bias: number;
  readonly cascade1NormalBias: number;
  readonly contactAoTireLift: number;
  readonly contactAoDecalCount: number;
  readonly contactAoAlpha: number;
  readonly contactAoFadeUnderShadow: boolean;
  readonly contactAoOrientedSoftBox: boolean;
}

/**
 * Distance-culled shadow caster manager for CascadedShadowGenerator.
 *
 * Keeps:
 *  1. Hero rig structural casters (tractor cab/chassis, active trailer, tyres) permanently registered
 *  2. Global thin-instanced structural casters (near-field LOD0 trees, utility poles, depot freight containers,
 *     AI traffic vehicles) permanently registered — NEVER dropped for spanning > 220m!
 *  3. Nearby static chunk structural meshes (warehouses, roofs, canopies, bridges, tunnel portals,
 *     guardrails, town buildings, retaining walls) distance-culled within `cullRadius`!
 *
 * Strictly skips flat road asphalt, shoulders, and depot concrete aprons so there is ZERO
 * self-shadow acne and zero wasted shadow slots.
 */
export class ShadowCasterManager {
  private readonly shadowGen: CascadedShadowGenerator | null;
  private readonly heroCasters = new Set<AbstractMesh>();
  private readonly globalThinCasters = new Set<AbstractMesh>();
  private readonly staticCandidates: StaticShadowEntry[] = [];
  private readonly activeStatics = new Set<AbstractMesh>();
  private cullRadius: number;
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
    this.cullRadius = opts?.cullRadius ?? (IS_HIGH ? 175 : 132);
    this.maxActiveCasters = opts?.maxActiveCasters ?? (IS_HIGH ? 56 : 46);
  }

  private isExcluded(m: AbstractMesh): boolean {
    if (!m || m.isDisposed()) return true;
    if (NEVER_CAST_RE.test(m.name)) return true;
    const matName = m.material?.name ?? "";
    if (matName && NEVER_CAST_MAT_RE.test(matName)) return true;
    if (m instanceof Mesh && m.getTotalVertices() === 0) return true;
    return false;
  }

  /** Register structural hero casters (tractor hull/cab, trailer hull, wheels — NEVER tiny trim/bolts). */
  registerHeroCasters(meshes: AbstractMesh[]): void {
    if (!this.shadowGen) return;
    for (const m of meshes) {
      if (this.isExcluded(m) || this.heroCasters.has(m)) continue;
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

  /**
   * Register permanent thin-instanced structural casters (LOD0 foliage trees, utility poles,
   * stacked freight containers, AI traffic vehicles) that span multiple chunks as 1 draw call.
   */
  registerGlobalThinCasters(meshes: AbstractMesh[]): void {
    if (!this.shadowGen) return;
    for (const m of meshes) {
      if (this.isExcluded(m)) continue;
      if (this.heroCasters.has(m) || this.globalThinCasters.has(m)) continue;
      this.globalThinCasters.add(m);
      this.shadowGen.addShadowCaster(m, false);
    }
  }

  /** Register static world meshes eligible for distance-culled shadow casting. */
  registerStaticCandidates(meshes: AbstractMesh[]): void {
    if (!this.shadowGen) return;
    const seen = new Set(this.staticCandidates.map((e) => e.mesh));
    for (const m of meshes) {
      if (this.isExcluded(m) || !m.isVisible) continue;
      if (this.heroCasters.has(m) || this.globalThinCasters.has(m) || seen.has(m)) continue;

      // Thin-instanced structural meshes (containers, trees, poles, tetrapods) belong in globalThinCasters!
      const thinCount = (m as unknown as { thinInstanceCount?: number }).thinInstanceCount ?? 0;
      if (thinCount > 0 || /glbFreightContainer|foliageLod0|globalUtilityPoles|tetrapod/i.test(m.name)) {
        this.registerGlobalThinCasters([m]);
        seen.add(m);
        continue;
      }

      if (!m.isEnabled()) continue;
      m.computeWorldMatrix(true);
      const bi = m.getBoundingInfo();
      const ext = bi.boundingBox.extendSizeWorld;
      const maxDim = Math.max(ext.x, ext.y, ext.z) * 2;
      // Skip tiny decorative fragments (<0.55 m) and flat map-wide ribbons (>300 m in both X and Z)
      if (maxDim < 0.55 || (ext.x > 260 && ext.z > 260)) continue;

      const c = bi.boundingBox.centerWorld;
      const radius = Math.hypot(ext.x, ext.z);
      this.staticCandidates.push({ mesh: m, cx: c.x, cz: c.z, radius });
      seen.add(m);
    }
    this.forceDirty = true;
  }

  /** Replace static candidate pool (used by spatial chunk streamer when active chunks change). */
  replaceStaticCandidates(meshes: AbstractMesh[]): void {
    if (!this.shadowGen) return;
    this.staticCandidates.length = 0;
    this.registerStaticCandidates(meshes);
  }

  /** Phase-8: live shadow-distance tuning updates static caster culling radius. */
  setCullRadius(radius: number): void {
    const r = Math.max(60, Math.min(500, radius));
    if (Math.abs(r - this.cullRadius) < 0.5) return;
    this.cullRadius = r;
    this.forceDirty = true;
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

    // Clean disposed entries from globalThinCasters
    for (const m of this.globalThinCasters) {
      if (m.isDisposed()) this.globalThinCasters.delete(m);
    }

    const r = this.cullRadius;
    const fixedCount = this.heroCasters.size + this.globalThinCasters.size;
    // Phase 14 gate: fixed hero/tree/pole casters + the nearest static structures.
    const budget = Math.max(2, this.maxActiveCasters - fixedCount);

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
        if (!m.isDisposed()) this.shadowGen.removeShadowCaster(m, false);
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
    return this.shadowGen.getShadowMap()?.renderList?.length ??
      (this.heroCasters.size + this.globalThinCasters.size + this.activeStatics.size);
  }

  getCounts(): { hero: number; thin: number; statics: number } {
    return {
      hero: this.heroCasters.size,
      thin: this.globalThinCasters.size,
      statics: this.activeStatics.size,
    };
  }
}

export interface RenderPipelineBundle {
  quality: Quality;
  hemi: HemisphericLight;
  sun: DirectionalLight;
  csm: CascadedShadowGenerator | null;
  shadowManager: ShadowCasterManager;
  skyRig: SkyRig | null;
  /** PG-01: build the procedural sky rig after the first interactive frame timestamp. */
  buildDeferredSky: () => SkyRig | null;
  defaultPipeline: DefaultRenderingPipeline | null;
  ssaoPipeline: SSAO2RenderingPipeline | null;
  lutTexture: ColorGradingTexture | null;
  /** Current simulated time of day in hours [0, 24). Default 10.25 (East Taiwan morning). */
  getTimeOfDay: () => number;
  setTimeOfDay: (hours: number) => void;
  getTimeScale: () => number;
  setTimeScale: (scale: number) => void;
  getRainIntensity: () => number;
  setRainIntensity: (intensity: number) => void;
  /** Phase 10: East Taiwan weather state machine + wet-surface drying + mist. */
  getWeatherState: () => WeatherVisualState;
  setWeatherState: (id: WeatherStateId, instant?: boolean) => WeatherVisualState;
  setWeatherAutoCycle: (enabled: boolean) => boolean;
  getWetness: () => number;
  setWetness: (wetness: number) => number;
  advanceWeather: (dtSec: number) => WeatherVisualState;
  /** Smooth 0..1 tunnel-bore occlusion factor (ramps along the bore, not binary). */
  getTunnelFactor: () => number;
  getAtmosphere: () => SkyAtmosphereState;
  setSSAO: (enabled: boolean) => boolean;
  setShadowsEnabled: (enabled: boolean) => boolean;
  /** Phase-8: live CSM shadow distance in metres (100..450, no reload). */
  setShadowDistance: (metres: number) => number;
  getShadowDistance: () => number;
  getShadowDiagnostics: () => ShadowDiagnostics;
  update: (
    truckX: number,
    truckZ: number,
    nowMs: number,
    truckY?: number,
    inTunnel?: boolean,
    dtSec?: number,
    /**
     * Smooth 0..1 tunnel-bore factor computed by the caller from distance
     * along the bore (ramps 0->1 over ~45 m inside each portal, eases back
     * out on exit). When omitted, falls back to the binary `inTunnel` flag.
     */
    tunnelFactor?: number,
  ) => void;
}

/**
 * Phase-5 Unified Photographic Rendering, Lighting, Shadow, 24h Day/Night & Rain Pipeline:
 *  - Real baked prefiltered `.env` HDR IBL (`public/env/taiwan-coast.env`)
 *  - Crisp CascadedShadowGenerator (`darkness = 0`, 2 tight cascades High (2048px) / 2 cascades Medium (1024px), PCF)
 *    casting clearly visible angled shadows from tractor, trailer, trees, poles, buildings, containers & bridges
 *  - ACES Filmic tone mapping + subtle Bloom (threshold 0.85) + 3D subtropical Color Grading LUT (.3dl)
 *  - Half-res SSAO2 (High) for crisp wheel, chassis, building & cockpit contact occlusion
 *  - Photographic Pacific cloud skybox + horizon-matched humid blue-grey aerial perspective fog
 *  - Continuous 24h day/night solar arc + rain overcast mood + dark-bore tunnel exposure contrast
 */
export async function createRenderPipeline(
  scene: Scene,
  camera: Camera,
  assetManager: AssetManager,
  opts?: { readonly fastSky?: boolean; readonly skipSSAO?: boolean; readonly deferSky?: boolean },
): Promise<RenderPipelineBundle> {
  // Initial humid subtropical Pacific morning atmosphere (10:15 AM)
  let timeOfDayHours = 10.25;
  // Phase 7: compressed dynamic game clock — 1 real second = 1 game minute (24h in 24 min).
  let timeScale = 1;
  const weather = createWeatherControllerState("clear", true);
  let curAtmo = computeSkyAtmosphere(timeOfDayHours, weather.rain, weather.mist);

  scene.clearColor = new Color4(
    curAtmo.horizonColor.r,
    curAtmo.horizonColor.g,
    curAtmo.horizonColor.b,
    1,
  );
  scene.fogMode = Scene.FOGMODE_EXP2;
  // Phase-5b atmospheric distance haze: exp2 density tuned so the Coastal Range
  // goes hazy blue-grey beyond ~800 m and the Pacific dissolves into the horizon
  // by ~2.5 km, while the sub-300 m driving view stays crisp in humid air.
  scene.fogDensity = IS_LOW ? 0.00062 : 0.00050;
  scene.fogColor = curAtmo.fogColor.clone();
  let skyRig: SkyRig | null = null;
  if (!IS_LOW && !opts?.deferSky) {
    skyRig = buildSkyRig(scene, opts?.fastSky ? { fast: true } : undefined);
  }

  // Load committed prefiltered HDR .env IBL (calibrated intensity 0.54 so PBR clearcoat/glass gleam
  // without washing out directional sun shadows on matte asphalt and concrete!)
  if (USE_ENV) {
    await assetManager.loadEnvironmentIbl({
      name: "taiwanCoastPrefilteredEnv",
      envUrl: "env/taiwan-coast.env",
      intensity: 0.54,
      sunBoost: 1.0,
    });
  }

  // Cool sky-filled hemispheric ambient (keeps back-lit cliffs & tunnel portals naturally legible without washing shadows!)
  const hemi = new HemisphericLight("hemi", new Vector3(0.10, 1, 0.06), scene);
  hemi.intensity = IS_LOW ? 0.72 : 0.48;
  hemi.diffuse = new Color3(0.62, 0.78, 0.96);
  hemi.groundColor = new Color3(0.28, 0.30, 0.27);

  // Primary directional sunlight (~36 deg elevation over ESE Pacific at 10:15 AM)
  const sun = new DirectionalLight("sun", curAtmo.sunTravel.clone(), scene);
  sun.diffuse = new Color3(1.0, 0.93, 0.82);
  sun.specular = new Color3(1.0, 0.94, 0.84);
  sun.intensity = IS_LOW ? 2.4 : 4.6;
  sun.position.set(160, 140, -80);

  // NOTE: Intentionally NO shadowless `fillA` directional light — in Phase 0–4 `fillA` fired from
  // the opposite direction and erased cast sun shadows on asphalt and depot aprons!

  // Stabilized Cascaded Shadow Generator (2 cascades High 2048px, 2 cascades Medium 1024px — crisp & within budget!)
  let csm: CascadedShadowGenerator | null = null;
  let shadowDistanceM = IS_HIGH ? 280 : 225;
  const mapSize = IS_HIGH ? 2048 : 1024;
  if (USE_SHADOWS) {
    csm = new CascadedShadowGenerator(mapSize, sun);
    // Phase 9: 2 tight 2048px cascades on High keep shadows crisp while cutting 1 full shadow pass (budget target <300 draws)
    csm.numCascades = 2;
    csm.stabilizeCascades = true;
    // Phase-5b longer logarithmic cascade split (~280 m High / ~225 m Medium)
    // with a softer blend band so shadows fade out instead of popping at the edge.
    // Phase 13 WP13.2: tighter near cascade split (lambda 0.72) + soft blend band so
    // wheel/axle/chassis shadows stay crisp near the rig while the far cascade fades.
    // Phase 14 gate: tighter near-cascade split + bias so cascade-0 chassis shadows stop
    // stair-stepping / detaching, and raise darkness from 0.02 so concrete shadows stay legible.
    csm.lambda = P14_SHADOW_SPEC.cascadeLambda;
    csm.cascadeBlendPercentage = P14_SHADOW_SPEC.cascadeBlend;
    csm.shadowMaxZ = shadowDistanceM;
    csm.autoCalcDepthBounds = false;
    csm.depthClamp = false;
    csm.bias = P14_SHADOW_SPEC.cascade0Bias;
    csm.normalBias = P14_SHADOW_SPEC.cascade0NormalBias;
    csm.usePercentageCloserFiltering = true;
    csm.filteringQuality = 2;
    csm.darkness = P14_SHADOW_SPEC.darkness;
    csm.setTransparencyShadow(true);
    if (IS_AA_MODE) {
      applyAaCsmConfig(scene, csm, AA_PRESET_ID);
      shadowDistanceM = csm.shadowMaxZ;
    }
  }

  // Phase 14 gate: trim CSM to 19 active casters (hero 7 + global thin 9 + 3 nearest statics)
  // so the 2-cascade pass reclaims ~10 shadow draws without losing hero/tree/pole shadows.
  const shadowManager = new ShadowCasterManager(csm, {
    cullRadius: IS_HIGH ? 185 : 145,
    maxActiveCasters: IS_HIGH ? 40 : 28,
  });

  // Post-processing: ACES Filmic + subtle Bloom + 3D Subtropical Color Grading LUT + FXAA (Medium/High); SSAO2 (High)
  let defaultPipeline: DefaultRenderingPipeline | null = null;
  let ssaoPipeline: SSAO2RenderingPipeline | null = null;
  let lutTexture: ColorGradingTexture | null = null;

  if (!IS_LOW) {
    defaultPipeline = new DefaultRenderingPipeline("defaultPipeline", true, scene, [camera]);
    defaultPipeline.fxaaEnabled = true;

    // Restrained photographic bloom on sun glints, tunnel ceiling strips & lamps (never blinding white blobs!)
    defaultPipeline.bloomEnabled = true;
    defaultPipeline.bloomThreshold = 0.94;
    defaultPipeline.bloomWeight = 0.10;
    defaultPipeline.bloomKernel = 32;
    defaultPipeline.bloomScale = 0.5;

    const ip = defaultPipeline.imageProcessing;
    ip.toneMappingEnabled = true;
    ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    ip.exposure = 1.0; // Phase-5c: white roof/paint highlight roll-off under ACES
    ip.contrast = 1.07;
    ip.vignetteEnabled = true;
    ip.vignetteWeight = 0.22;
    ip.vignetteStretch = 0.85;

    // Committed 17x17x17 3D LUT tuned to humid subtropical greens & cool shadows
    try {
      lutTexture = new ColorGradingTexture(resolveAssetUrl("env/taiwan-subtropical.3dl"), scene);
      ip.colorGradingTexture = lutTexture;
      ip.colorGradingEnabled = true;
    } catch {
      lutTexture = null;
    }

    if (IS_AA_MODE) {
      applyAaDefaultPipelineConfig(scene, defaultPipeline, AA_PRESET_ID);
    }

    if (USE_SSAO && !opts?.skipSSAO) {
      const ssao = new SSAO2RenderingPipeline(
        "ssao2",
        scene,
        { ssaoRatio: 0.5, blurRatio: 0.5 },
        [camera],
        IS_AA_MODE ? true : false,
      );
      ssaoPipeline = ssao;
      // M2.0 detox: tighter radius, lower strength, higher samples & bilateral blur
      // so flat white walls, porches & smart-locker interiors stay crisp (no cloudy blotches).
      ssao.radius = 0.85;
      ssao.totalStrength = 0.58;
      ssao.samples = 12;
      ssao.maxZ = 140;
      ssao.minZAspect = 0.45;
      ssao.expensiveBlur = true;
    }
  }
  let tunnelBlend = 0;
  let contactAoAlpha = 0.78;

  const applyAtmosphere = (immediate = false) => {
    curAtmo = computeSkyAtmosphere(timeOfDayHours, weather.rain, weather.mist);
    const day = curAtmo.dayFactor;
    const twi = curAtmo.twilightFactor;
    const rain = weather.rain;
    const mist = weather.mist;

    // Directional sun (day) or faint cool moonlight (night), dimmed softly during rain/mist & inside dark tunnel
    sun.direction.copyFrom(curAtmo.sunTravel);

    const clearSunInt = IS_LOW
      ? 0.25 + day * 3.15
      : 0.20 + day * 6.95; // WP20.5a: ~1.38× 5600K East-Coast daylight lift (rain dims strictly for typhoon Still 4!)
    const rainSunMul = Math.max(0.12, 1 - rain * 0.84 - mist * 0.22);
    const tunnelSunMul = 1 - tunnelBlend * 0.93; // stark dark-bore contrast inside 玉長隧道!
    const targetSunInt = clearSunInt * rainSunMul * tunnelSunMul;

    const clearHemiInt = IS_LOW
      ? 0.14 + day * 0.72
      : 0.03 + day * 0.31;
    const tunnelHemiMul = 1 - tunnelBlend * 0.60;
    const targetHemiInt = clearHemiInt * Math.max(0.35, 1 + rain * 0.35 - mist * 0.08) * tunnelHemiMul;

    if (csm) {
      const rainShadowLift = Math.min(0.55, rain * 0.50 + mist * 0.16);
      csm.darkness = Math.min(0.75, P14_SHADOW_SPEC.darkness + rainShadowLift);
    }

    const targetEnvInt = (0.018 + day * 0.27) * Math.max(0.3, 1 - rain * 0.28 - mist * 0.14) * (1 - tunnelBlend * 0.66);

    if (immediate) {
      sun.intensity = targetSunInt;
      hemi.intensity = targetHemiInt;
      if (USE_ENV) scene.environmentIntensity = targetEnvInt;
    } else {
      sun.intensity += (targetSunInt - sun.intensity) * 0.18;
      hemi.intensity += (targetHemiInt - hemi.intensity) * 0.18;
      if (USE_ENV) scene.environmentIntensity += (targetEnvInt - scene.environmentIntensity) * 0.18;
    }

    // WP20.5a: Warm 5600K daytime key sun balanced against crisp cool coastal sky fill
    const daySunCol = new Color3(1.0, 0.96, 0.89);
    const duskSunCol = new Color3(1.0, 0.58, 0.30);
    const nightMoonCol = new Color3(0.45, 0.58, 0.84);
    const sCol = Color3.Lerp(nightMoonCol, daySunCol, day);
    Color3.LerpToRef(sCol, duskSunCol, twi * 0.72, sCol);
    Color3.LerpToRef(sCol, new Color3(0.70, 0.78, 0.84), Math.min(0.74, rain * 0.62 + mist * 0.26), sCol);
    sun.diffuse.copyFrom(sCol);
    sun.specular.copyFrom(sCol);

    // Hemispheric sky-fill & warm bounced ground color (prevents pitch-black back-lit cliffs & portals!)
    const dayHemiCol = new Color3(0.66, 0.82, 1.0);
    const nightHemiCol = new Color3(0.18, 0.28, 0.50);
    const hCol = Color3.Lerp(nightHemiCol, dayHemiCol, day);
    Color3.LerpToRef(hCol, new Color3(0.54, 0.59, 0.64), Math.min(0.66, rain * 0.55 + mist * 0.26), hCol);
    Color3.LerpToRef(hCol, new Color3(0.62, 0.52, 0.36), tunnelBlend * 0.75, hCol);
    hemi.diffuse.copyFrom(hCol);

    // Time-of-day sky-bounce ambient for opt-in StandardMaterials (terrain, shotcrete, concrete):
    // keeps shaded/back-lit cliff faces & retaining walls readable by day, fades out at night & in tunnels.
    const amb = (0.014 + day * 0.18) * Math.max(0.45, 1 + rain * 0.18 - mist * 0.08) * (1 - tunnelBlend * 0.82);
    scene.ambientColor.set(amb * 0.92, amb * 0.98, amb * 1.06);

    const gMul = (0.14 + day * 0.86) * (1 - tunnelBlend * 0.6);
    hemi.groundColor.set(0.28 * gMul, 0.30 * gMul, 0.27 * gMul);

    // Fog color matches lower humid coastal sky horizon (rain + sea/mountain mist thickening)
    if (IS_AA_MODE) {
      const aaState = updateAaSceneEnvironment(scene, {
        timeOfDayHours,
        rainIntensity: rain,
        mistIntensity: mist,
      });
      const fg = aaState.fogUniforms.uFogInscatterColor;
      scene.fogColor.set(fg[0], fg[1], fg[2]);
      scene.fogDensity = aaState.fogUniforms.uFogBaseDensity * 0.48 * (1 + rain * 1.4 + mist * 0.9) * (1 - tunnelBlend * 0.45);
      scene.clearColor.set(curAtmo.horizonColor.r, curAtmo.horizonColor.g, curAtmo.horizonColor.b, 1);
    } else {
      scene.fogColor.copyFrom(curAtmo.fogColor);
      const baseFog = IS_LOW ? 0.00056 : 0.00044;
      scene.fogDensity = baseFog * (1 + rain * 2.8 + mist * 1.75) * (1 - tunnelBlend * 0.45);
      scene.clearColor.set(curAtmo.horizonColor.r, curAtmo.horizonColor.g, curAtmo.horizonColor.b, 1);
    }

    // Slight camera exposure lift in bright 5600K clear day; darker moody tone strictly during rain/typhoon!
    if (defaultPipeline) {
      const targetExp = IS_AA_MODE
        ? 1.04 + (1 - day) * 0.14 + tunnelBlend * 0.12 - rain * 0.12 - mist * 0.02
        : 1.13 + (1 - day) * 0.16 + tunnelBlend * 0.14 - rain * 0.18 - mist * 0.03;
      defaultPipeline.imageProcessing.exposure = immediate
        ? targetExp
        : defaultPipeline.imageProcessing.exposure + (targetExp - defaultPipeline.imageProcessing.exposure) * 0.15;
    }

    // Phase 13 WP13.2: oriented soft-box contact AO decals fade under direct sun shadows
    // (CSM does the grounding in bright clear daylight) and strengthen at night / overcast.
    {
      const directSun = Math.max(0, day * (1 - rain * 0.55) * (1 - mist * 0.35) * (1 - tunnelBlend * 0.65));
      const targetAlpha = 0.56 + (1 - directSun) * 0.36;
      contactAoAlpha = immediate ? targetAlpha : contactAoAlpha + (targetAlpha - contactAoAlpha) * 0.15;
      const aoMat = scene.getMaterialByName("contactBlobMat") as { alpha?: number } | null;
      if (aoMat && typeof aoMat.alpha === "number") aoMat.alpha = contactAoAlpha;
    }
    // Phase 13 WP13.1: expose daylight factor to terrain cliff daylight-fill shader.
    (scene as unknown as { __ttsDayFill?: number }).__ttsDayFill = day * (1 - tunnelBlend * 0.12);
    if (skyRig) {
      skyRig.update(timeOfDayHours, rain, curAtmo);
    }
  };

  applyAtmosphere(true);

  const setSSAO = (enabled: boolean): boolean => {
    if (!ssaoPipeline) return false;
    if (enabled) scene.postProcessRenderPipelineManager.attachCamerasToRenderPipeline("ssao2", camera);
    else scene.postProcessRenderPipelineManager.detachCamerasFromRenderPipeline("ssao2", camera);
    return true;
  };

  const setShadowDistance = (metres: number): number => {
    if (!Number.isFinite(metres)) return shadowDistanceM;
    shadowDistanceM = Math.max(100, Math.min(450, metres));
    if (csm) csm.shadowMaxZ = shadowDistanceM;
    shadowManager.setCullRadius(shadowDistanceM * 0.84);
    return shadowDistanceM;
  };

  const setShadowsEnabled = (enabled: boolean): boolean => {
    const on = !!enabled;
    scene.shadowsEnabled = on;
    for (const m of scene.meshes) {
      if (!m.isDisposed() && m.name.startsWith("contactShadow_")) {
        m.setEnabled(on);
      }
    }
    return scene.shadowsEnabled;
  };

  const getShadowDiagnostics = (): ShadowDiagnostics => {
    const counts = shadowManager.getCounts();
    let receiverCount = 0;
    let contactAoDecalCount = 0;
    for (const m of scene.meshes) {
      if (!m.isDisposed() && m.isEnabled() && m.isVisible && m.receiveShadows) receiverCount++;
      if (!m.isDisposed() && /contactShadow_/.test(m.name) && m.metadata?.contactAoKind) contactAoDecalCount++;
    }
    return {
      shadowsEnabled: scene.shadowsEnabled,
      csmActive: Boolean(csm && scene.shadowsEnabled),
      numCascades: csm?.numCascades ?? 0,
      mapSize: csm ? mapSize : 0,
      darkness: csm?.darkness ?? 1,
      shadowMaxZ: csm?.shadowMaxZ ?? 0,
      casterCount: shadowManager.activeCasterCount,
      heroCasterCount: counts.hero,
      thinCasterCount: counts.thin,
      staticCasterCount: counts.statics,
      receiverCount,
      cascadeCount: csm?.numCascades ?? 0,
      cascadeLambda: csm?.lambda ?? P14_SHADOW_SPEC.cascadeLambda,
      cascadeBlend: csm?.cascadeBlendPercentage ?? P14_SHADOW_SPEC.cascadeBlend,
      cascade0Bias: P14_SHADOW_SPEC.cascade0Bias,
      cascade0NormalBias: P14_SHADOW_SPEC.cascade0NormalBias,
      cascade1Bias: P14_SHADOW_SPEC.cascade1Bias,
      cascade1NormalBias: P14_SHADOW_SPEC.cascade1NormalBias,
      contactAoTireLift: P14_SHADOW_SPEC.contactAoTireLift,
      cascadeSplitNearM: +(shadowDistanceM * (IS_HIGH ? 0.30 : 0.34)).toFixed(1),
      contactAoDecalCount,
      contactAoAlpha: +contactAoAlpha.toFixed(3),
      contactAoFadeUnderShadow: true,
      contactAoOrientedSoftBox: true,
    };
  };

  const update = (
    truckX: number,
    truckZ: number,
    nowMs: number,
    truckY = 0,
    inTunnel = false,
    dtSec = 0,
    tunnelFactor?: number,
  ) => {
    if (timeScale > 0 && dtSec > 0) {
      // timeScale = simulated minutes per real second (e.g. 6 => 24h in 4 min; 0.5 => 24h in 48 min)
      timeOfDayHours = (timeOfDayHours + (dtSec * timeScale) / 60) % 24;
    }
    const targetTunnel = tunnelFactor !== undefined
      ? Math.max(0, Math.min(1, tunnelFactor))
      : (inTunnel ? 1 : 0);
    // Frame-rate independent smoothing (~0.35 s time constant) so entering the
    // bore feels like eyes adapting instead of a hard exposure cut.
    const k = dtSec > 0 ? 1 - Math.exp(-dtSec * 3.2) : 0.22;
    tunnelBlend += (targetTunnel - tunnelBlend) * k;

    if (dtSec > 0) {
      // Phase 10: smooth weather transitions + gradual post-rain drying curve.
      stepWeather(weather, dtSec, { autoCycleEnabled: weather.autoCycle, allowAutoCycle: true });
    }
    applyAtmosphere(false);

    // Anchor directional light position cleanly opposite sunTravel relative to truck
    const d = curAtmo.sunTravel;
    sun.position.set(truckX - d.x * 220, truckY - d.y * 220, truckZ - d.z * 220);

    shadowManager.update(truckX, truckZ, nowMs);
  };

  let bundle!: RenderPipelineBundle;
  bundle = {
    quality: QUALITY,
    hemi,
    sun,
    csm,
    shadowManager,
    skyRig,
    buildDeferredSky: () => {
      if (!skyRig && !IS_LOW) {
        skyRig = buildSkyRig(scene, opts?.fastSky ? { fast: true } : undefined);
        bundle.skyRig = skyRig;
        applyAtmosphere(true);
      }
      return skyRig;
    },
    defaultPipeline,
    ssaoPipeline,
    lutTexture,
    getTimeOfDay: () => timeOfDayHours,
    setTimeOfDay: (hours: number) => {
      if (Number.isFinite(hours)) {
        timeOfDayHours = ((hours % 24) + 24) % 24;
        applyAtmosphere(true);
      }
    },
    getTimeScale: () => timeScale,
    setTimeScale: (scale: number) => {
      if (Number.isFinite(scale)) timeScale = Math.max(0, Math.min(240, scale));
    },
    getRainIntensity: () => weather.rain,
    setRainIntensity: (intensity: number) => {
      if (Number.isFinite(intensity)) {
        setRainIntensityImmediate(weather, intensity);
        applyAtmosphere(true);
      }
    },
    getWeatherState: () => getWeatherVisualState(weather),
    setWeatherState: (id: WeatherStateId, instant = false) => {
      setWeatherStatePure(weather, id, instant);
      applyAtmosphere(instant);
      return getWeatherVisualState(weather);
    },
    setWeatherAutoCycle: (enabled: boolean) => {
      weather.autoCycle = Boolean(enabled);
      if (!weather.autoCycle) weather.stateElapsedSec = 0;
      return weather.autoCycle;
    },
    getWetness: () => weather.wetness,
    setWetness: (wetness: number) => {
      if (Number.isFinite(wetness)) {
        weather.wetness = Math.max(0, Math.min(1, wetness));
        weather.wetnessTarget = weather.wetness;
      }
      return weather.wetness;
    },
    advanceWeather: (dtSec: number) => {
      const sec = Math.max(0, Math.min(600, Number.isFinite(dtSec) ? dtSec : 0));
      const steps = Math.max(1, Math.ceil(sec / 0.2));
      for (let i = 0; i < steps; i++) {
        stepWeather(weather, sec / steps, { autoCycleEnabled: weather.autoCycle, allowAutoCycle: true });
      }
      applyAtmosphere(true);
      return getWeatherVisualState(weather);
    },
    getAtmosphere: () => curAtmo,
    getTunnelFactor: () => tunnelBlend,
    setSSAO,
    setShadowsEnabled,
    setShadowDistance,
    getShadowDistance: () => shadowDistanceM,
    getShadowDiagnostics,
    update,
  };
  return bundle;
}
