// POSL-NC v1.0 — Copyright (c) 2026 Luigi LIU
// M13.2 Babylon.js 7 AA Rendering Stack Runtime Glue (`src/rendering/m13AaRuntime.ts`)
// Connects pure-TS `src/courier/m13/*` modules to Babylon.js 7:
//  - HDR DefaultRenderingPipeline (MSAA 4 / FXAA + sharpen 0.22 + ACES + selective HDR bloom)
//  - 3-cascade 2048px PCF CSM (0..18 / 18..75 / 75..260 m)
//  - Pacific aerial-perspective height fog
//  - 4-layer world-space triplanar coastal basalt + 護坡格梁 lattice shader plugin
//  - Dual-frequency subtropical foliage vertex-wind shader plugin
//  - Hero 1P cab secondary-motion kinematics (平安符 charm pendulum, stalks, dual mirror aims)
//  - Alternating-frame Dual L+R RTT mirror scheduler (<= 24 draws each, darkPct === 0)

import {
  CascadedShadowGenerator,
  Color3,
  DefaultRenderingPipeline,
  ImageProcessingConfiguration,
  Material,
  MaterialDefines,
  MaterialPluginBase,
  PBRMaterial,
  RenderTargetTexture,
  Scene,
  ShadowGenerator,
  StandardMaterial,
  TransformNode,
  UniformBuffer,
  Vector3,
} from "@babylonjs/core";
import {
  buildPacificAerialFogUniforms,
  getAaRenderPipelinePreset,
  selectActiveMirrorTargets,
  type AaRenderPipelinePreset,
  type AaRenderPresetId,
  type MirrorScheduleDecision,
  type MirrorTurnSignalState,
  type PacificAerialFogUniforms,
  type VehicleGearState,
} from "../courier/m13/aaRenderPipelineConfig";
import {
  buildTriplanarCoastalUniforms,
  buildTriplanarHelperFunctionsGlsl,
  type TriplanarCoastalUniformValues,
} from "../courier/m13/triplanarCoastalShader";
import {
  buildFoliageWindFunctionGlsl,
  buildFoliageWindUniforms,
  type FoliageWindUniforms,
} from "../courier/m13/foliageWindShader";
import {
  computeCabMirrorCameraFrustums,
  createInitialCharmPendulumState,
  solveCabControlsPose,
  stepCharmPendulum,
  type CabControlsPose,
  type CabMirrorAdjustments,
  type CharmPendulumState,
  type ExhaustBrakeDetent,
  type MirrorCameraFrustum,
  type TurnStalkDetent,
  type WiperStalkDetent,
} from "../courier/m13/cabInteriorDynamics";
import type { CabMirrorTargetId } from "../courier/m13/aaRenderPipelineConfig";
import { AA_PRESET_ID, IS_AA_MODE } from "../quality";

// ---------------------------------------------------------------------------
// 1. Live AA Scene State Registry (fog, wind, preset, cab dynamics, mirrors)
// ---------------------------------------------------------------------------
export interface AaSceneRuntimeState {
  readonly enabled: boolean;
  readonly preset: AaRenderPipelinePreset;
  fogUniforms: PacificAerialFogUniforms;
  windSpeedMps: number;
  windDirXZ: readonly [number, number];
  windUniforms: FoliageWindUniforms;
  triplanarPlugins: M13TriplanarCoastalPlugin[];
  foliageWindPlugins: M13FoliageWindPlugin[];
  lastMirrorSchedule: MirrorScheduleDecision | null;
  emissiveBoostCount: number;
}

const AA_SCENE_STATE = new WeakMap<Scene, AaSceneRuntimeState>();

export function getOrCreateAaSceneState(
  scene: Scene,
  presetId: AaRenderPresetId = AA_PRESET_ID,
): AaSceneRuntimeState {
  let st = AA_SCENE_STATE.get(scene);
  if (!st) {
    const preset = getAaRenderPipelinePreset(presetId);
    const fogUniforms = buildPacificAerialFogUniforms({
      solarAzimuthDeg: 112,
      solarElevationDeg: 38,
      marineHumidity: 0.48,
      seaLevelM: 0,
    });
    const windSpeedMps = 7.5;
    const windDirXZ: readonly [number, number] = [0.78, -0.62];
    const windUniforms = buildFoliageWindUniforms({
      timeSeconds: 0,
      windSpeedMps,
      windDirectionXZ: windDirXZ,
    });
    st = {
      enabled: IS_AA_MODE,
      preset,
      fogUniforms,
      windSpeedMps,
      windDirXZ,
      windUniforms,
      triplanarPlugins: [],
      foliageWindPlugins: [],
      lastMirrorSchedule: null,
      emissiveBoostCount: 0,
    };
    AA_SCENE_STATE.set(scene, st);
  }
  return st;
}

export function updateAaSceneEnvironment(
  scene: Scene,
  params: {
    readonly timeOfDayHours: number;
    readonly rainIntensity: number;
    readonly mistIntensity: number;
    readonly windSpeedMps?: number;
    readonly windDirXZ?: readonly [number, number];
  },
): AaSceneRuntimeState {
  const st = getOrCreateAaSceneState(scene);
  const t = params.timeOfDayHours;
  // Approximate solar azimuth/elevation for East Taiwan Pacific coast (23.5 deg N)
  const dayAngle = ((t - 6.0) / 12.0) * Math.PI;
  const solarElevationDeg = Math.max(-20, Math.min(78, Math.sin(dayAngle) * 68));
  const solarAzimuthDeg = 72 + ((t - 6.0) / 12.0) * 195;
  const marineHumidity = Math.max(
    0.22,
    Math.min(0.95, 0.36 + params.rainIntensity * 0.44 + params.mistIntensity * 0.32),
  );
  st.fogUniforms = buildPacificAerialFogUniforms({
    solarAzimuthDeg,
    solarElevationDeg,
    marineHumidity,
    seaLevelM: 0,
  });

  const windSpeedMps =
    params.windSpeedMps ??
    (params.rainIntensity > 0.55
      ? 18.0 + params.rainIntensity * 18.0
      : 5.5 + params.rainIntensity * 12.0 + params.mistIntensity * 4.0);
  const windDirXZ = params.windDirXZ ?? st.windDirXZ;
  st.windSpeedMps = windSpeedMps;
  st.windDirXZ = windDirXZ;
  st.windUniforms = buildFoliageWindUniforms({
    timeSeconds: performance.now() / 1000,
    windSpeedMps,
    windDirectionXZ: windDirXZ,
  });
  return st;
}

// ---------------------------------------------------------------------------
// 2. HDR DefaultRenderingPipeline & 3-Cascade 2048px PCF CSM Configurators
// ---------------------------------------------------------------------------
export function applyAaDefaultPipelineConfig(
  scene: Scene,
  pipeline: DefaultRenderingPipeline,
  presetId: AaRenderPresetId = AA_PRESET_ID,
): AaRenderPipelinePreset {
  const st = getOrCreateAaSceneState(scene, presetId);
  const preset = st.preset;
  const cfg = preset.pipeline;

  // Cap MSAA samples to WebGL2 hardware maximum (graceful under ANGLE/Mesa)
  const caps = scene.getEngine().getCaps();
  const maxSamples = Math.max(1, caps.maxMSAASamples || 1);
  pipeline.samples = Math.min(cfg.samples, maxSamples);
  pipeline.fxaaEnabled = cfg.fxaaEnabled;

  // Sharpen pass (edgeAmount = 0.22, colorAmount = 1.0)
  pipeline.sharpenEnabled = cfg.sharpenEnabled;
  pipeline.sharpen.edgeAmount = cfg.sharpenEdgeAmount;
  pipeline.sharpen.colorAmount = cfg.sharpenColorAmount;

  // Selective HDR Bloom (threshold = 1.15, weight = 0.35 on emissives > 1.5)
  pipeline.bloomEnabled = cfg.bloom.enabled;
  pipeline.bloomThreshold = cfg.bloom.threshold;
  pipeline.bloomWeight = cfg.bloom.weight;
  pipeline.bloomKernel = cfg.bloom.kernel;
  pipeline.bloomScale = cfg.bloom.scale;

  // ACES tone mapping + East-Taiwan coastal color grading
  const ip = pipeline.imageProcessing;
  ip.toneMappingEnabled = cfg.colorGrading.toneMappingEnabled;
  ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
  ip.exposure = cfg.colorGrading.exposure;
  ip.contrast = cfg.colorGrading.contrast;
  if (ip.colorGradingTexture) {
    ip.colorGradingTexture.level = cfg.colorGrading.eastTaiwanCoastalLutWeight;
    ip.colorGradingEnabled = cfg.colorGrading.eastTaiwanCoastalLutEnabled;
  }

  return preset;
}

export function applyAaCsmConfig(
  scene: Scene,
  csm: CascadedShadowGenerator,
  presetId: AaRenderPresetId = AA_PRESET_ID,
): AaRenderPipelinePreset {
  const st = getOrCreateAaSceneState(scene, presetId);
  const preset = st.preset;
  const csmCfg = preset.csm;

  // 3-cascade 2048px PCF CSM (0..18 / 18..75 / 75..260 m)
  csm.numCascades = csmCfg.numCascades;
  csm.stabilizeCascades = csmCfg.stabilizeCascades;
  csm.lambda = csmCfg.lambda;
  csm.cascadeBlendPercentage = 0.12;
  csm.shadowMaxZ = csmCfg.shadowMaxZ;
  csm.autoCalcDepthBounds = false;
  csm.depthClamp = false;
  csm.bias = csmCfg.depthBias;
  csm.normalBias = csmCfg.normalBias;
  csm.usePercentageCloserFiltering = true;
  csm.filteringQuality =
    csmCfg.filteringQuality === "PCF_HIGH"
      ? ShadowGenerator.QUALITY_HIGH
      : csmCfg.filteringQuality === "PCF_MEDIUM"
        ? ShadowGenerator.QUALITY_MEDIUM
        : ShadowGenerator.QUALITY_LOW;
  csm.darkness = 0.05;
  csm.setTransparencyShadow(true);
  return preset;
}

/**
 * Elevate genuine light-emitting materials (brake/tail lamps, beacons, cluster glow,
 * tunnel lights, streetlamp lenses) into HDR (> 1.5) in AA mode so selective HDR bloom
 * (`threshold = 1.15, weight = 0.35`) halos only real light sources without washing matte paint.
 */
export function boostAaEmissivesForBloom(scene: Scene): number {
  const st = getOrCreateAaSceneState(scene);
  let count = 0;
  const emissiveRe = /brake|tail|headlight|beacon|lamp|signal|glow|emissive|mfd|cluster|led|strip|lantern|neon|indicator/i;
  for (const mat of scene.materials) {
    if (!mat || !emissiveRe.test(mat.name)) continue;
    const meta = (mat.metadata ?? {}) as Record<string, unknown>;
    if (meta.m13HdrBloomBoosted) {
      count++;
      continue;
    }
    if (mat instanceof PBRMaterial) {
      const ec = mat.emissiveColor;
      const maxC = Math.max(ec.r, ec.g, ec.b);
      if (maxC > 0.15) {
        mat.emissiveIntensity = Math.max(mat.emissiveIntensity ?? 1.0, 1.85);
        mat.metadata = { ...meta, m13HdrBloomBoosted: true };
        count++;
      }
    } else if (mat instanceof StandardMaterial) {
      const ec = mat.emissiveColor;
      const maxC = Math.max(ec.r, ec.g, ec.b);
      if (maxC > 0.25 && maxC < 1.55) {
        const scale = 1.75 / maxC;
        mat.emissiveColor = new Color3(ec.r * scale, ec.g * scale, ec.b * scale);
        mat.metadata = { ...meta, m13HdrBloomBoosted: true };
        count++;
      }
    }
  }
  st.emissiveBoostCount = count;
  return count;
}

// ---------------------------------------------------------------------------
// 3. 4-Layer World-Space Triplanar Coastal & 護坡格梁 Lattice MaterialPlugin
// ---------------------------------------------------------------------------
export class M13TriplanarCoastalPlugin extends MaterialPluginBase {
  private readonly sceneRef: Scene;
  private readonly blendWeight: number;
  private readonly latticeBiasDistM: number;
  private uniformsCache: TriplanarCoastalUniformValues;

  constructor(
    scene: Scene,
    material: PBRMaterial | StandardMaterial,
    opts?: { readonly blendWeight?: number; readonly latticeBiasDistM?: number },
  ) {
    super(
      material,
      "M13TriplanarCoastalPlugin",
      215,
      { M13_TRIPLANAR_COASTAL: { type: "boolean", default: true } },
      true,
      true,
    );
    this.sceneRef = scene;
    this.blendWeight = opts?.blendWeight ?? 0.68;
    this.latticeBiasDistM = opts?.latticeBiasDistM ?? 6.0;
    this.uniformsCache = buildTriplanarCoastalUniforms();
    this.markAllDefinesAsDirty();
    material.markAsDirty(Material.AllDirtyFlag);
    getOrCreateAaSceneState(scene).triplanarPlugins.push(this);
  }

  prepareDefines(defines: MaterialDefines): void {
    defines["M13_TRIPLANAR_COASTAL"] = true;
  }

  getClassName(): string {
    return "M13TriplanarCoastalPlugin";
  }

  getUniforms() {
    return {
      ubo: [
        { name: "uGrassAlbedo", size: 3, type: "vec3" },
        { name: "uMossSoilAlbedo", size: 3, type: "vec3" },
        { name: "uBasaltRockAlbedo", size: 3, type: "vec3" },
        { name: "uLatticeConcreteAlbedo", size: 3, type: "vec3" },
        { name: "uTriplanarTileScalePerM", size: 1, type: "float" },
        { name: "uTriplanarSharpness", size: 1, type: "float" },
        { name: "uRockSlopeThresholdCos", size: 1, type: "float" },
        { name: "uRockSlopeFeather", size: 1, type: "float" },
        { name: "uLatticeCellSizeM", size: 1, type: "float" },
        { name: "uLatticeRibHalfWidthM", size: 1, type: "float" },
        { name: "uRoadCutMaxDistM", size: 1, type: "float" },
        { name: "uLatticeSlopeCosRange", size: 2, type: "vec2" },
        { name: "uCameraWorldPos", size: 3, type: "vec3" },
        { name: "uFogInscatterColor", size: 3, type: "vec3" },
        { name: "uFogBaseDensity", size: 1, type: "float" },
        { name: "uFogHeightFalloffPerM", size: 1, type: "float" },
        { name: "uFogSeaLevelM", size: 1, type: "float" },
        { name: "uFogAerialStartM", size: 1, type: "float" },
        { name: "uFogMaxOpacity", size: 1, type: "float" },
        { name: "uM13CoastalBlend", size: 1, type: "float" },
        { name: "uM13LatticeBiasDistM", size: 1, type: "float" },
      ],
      fragment: `
        #ifdef M13_TRIPLANAR_COASTAL
          uniform vec3 uGrassAlbedo;
          uniform vec3 uMossSoilAlbedo;
          uniform vec3 uBasaltRockAlbedo;
          uniform vec3 uLatticeConcreteAlbedo;
          uniform float uTriplanarTileScalePerM;
          uniform float uTriplanarSharpness;
          uniform float uRockSlopeThresholdCos;
          uniform float uRockSlopeFeather;
          uniform float uLatticeCellSizeM;
          uniform float uLatticeRibHalfWidthM;
          uniform float uRoadCutMaxDistM;
          uniform vec2 uLatticeSlopeCosRange;
          uniform vec3 uCameraWorldPos;
          uniform vec3 uFogInscatterColor;
          uniform float uFogBaseDensity;
          uniform float uFogHeightFalloffPerM;
          uniform float uFogSeaLevelM;
          uniform float uFogAerialStartM;
          uniform float uFogMaxOpacity;
          uniform float uM13CoastalBlend;
          uniform float uM13LatticeBiasDistM;
        #endif
      `,
    };
  }

  bindForSubMesh(uniformBuffer: UniformBuffer): void {
    const st = getOrCreateAaSceneState(this.sceneRef);
    const camPos = this.sceneRef.activeCamera?.globalPosition ?? Vector3.Zero();
    const fog = st.fogUniforms;
    const u = buildTriplanarCoastalUniforms({
      uCameraWorldPos: [camPos.x, camPos.y, camPos.z],
      uFogInscatterColor: fog.uFogInscatterColor,
      uFogBaseDensity: fog.uFogBaseDensity,
      uFogHeightFalloffPerM: fog.uFogHeightFalloffPerM,
      uFogSeaLevelM: fog.uFogSeaLevelM,
      uFogAerialStartM: fog.uFogAerialStartM,
      uFogMaxOpacity: fog.uFogMaxOpacity,
    });
    this.uniformsCache = u;

    uniformBuffer.updateFloat3("uGrassAlbedo", u.uGrassAlbedo[0], u.uGrassAlbedo[1], u.uGrassAlbedo[2]);
    uniformBuffer.updateFloat3("uMossSoilAlbedo", u.uMossSoilAlbedo[0], u.uMossSoilAlbedo[1], u.uMossSoilAlbedo[2]);
    uniformBuffer.updateFloat3("uBasaltRockAlbedo", u.uBasaltRockAlbedo[0], u.uBasaltRockAlbedo[1], u.uBasaltRockAlbedo[2]);
    uniformBuffer.updateFloat3("uLatticeConcreteAlbedo", u.uLatticeConcreteAlbedo[0], u.uLatticeConcreteAlbedo[1], u.uLatticeConcreteAlbedo[2]);
    uniformBuffer.updateFloat("uTriplanarTileScalePerM", u.uTriplanarTileScalePerM);
    uniformBuffer.updateFloat("uTriplanarSharpness", u.uTriplanarSharpness);
    uniformBuffer.updateFloat("uRockSlopeThresholdCos", u.uRockSlopeThresholdCos);
    uniformBuffer.updateFloat("uRockSlopeFeather", u.uRockSlopeFeather);
    uniformBuffer.updateFloat("uLatticeCellSizeM", u.uLatticeCellSizeM);
    uniformBuffer.updateFloat("uLatticeRibHalfWidthM", u.uLatticeRibHalfWidthM);
    uniformBuffer.updateFloat("uRoadCutMaxDistM", u.uRoadCutMaxDistM);
    uniformBuffer.updateFloat2("uLatticeSlopeCosRange", u.uLatticeSlopeCosRange[0], u.uLatticeSlopeCosRange[1]);
    uniformBuffer.updateFloat3("uCameraWorldPos", u.uCameraWorldPos[0], u.uCameraWorldPos[1], u.uCameraWorldPos[2]);
    uniformBuffer.updateFloat3("uFogInscatterColor", u.uFogInscatterColor[0], u.uFogInscatterColor[1], u.uFogInscatterColor[2]);
    uniformBuffer.updateFloat("uFogBaseDensity", u.uFogBaseDensity);
    uniformBuffer.updateFloat("uFogHeightFalloffPerM", u.uFogHeightFalloffPerM);
    uniformBuffer.updateFloat("uFogSeaLevelM", u.uFogSeaLevelM);
    uniformBuffer.updateFloat("uFogAerialStartM", u.uFogAerialStartM);
    uniformBuffer.updateFloat("uFogMaxOpacity", u.uFogMaxOpacity);
    uniformBuffer.updateFloat("uM13CoastalBlend", this.blendWeight);
    uniformBuffer.updateFloat("uM13LatticeBiasDistM", this.latticeBiasDistM);
  }

  getLatestUniforms(): TriplanarCoastalUniformValues {
    return this.uniformsCache;
  }

  getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType !== "fragment") return null;
    const isPbr = this._material instanceof PBRMaterial;
    const helpers = buildTriplanarHelperFunctionsGlsl();
    const evalSnippet = `
      vec3 m13N = normalize(normalW);
      float m13Up = clamp(m13N.y, 0.0, 1.0);
      float m13GullyNoise = clamp(0.5 + 0.5 * sin(vPositionW.x * 0.055 + cos(vPositionW.z * 0.048)), 0.0, 1.0);
      float m13GullyMoisture = clamp((1.0 - smoothstep(4.0, 95.0, vPositionW.y)) * 0.55 + m13GullyNoise * 0.45, 0.0, 1.0);
      // Road-cut coastal slope band: highway embankment cuts show East-Taiwan 護坡格梁 concrete lattice & basalt strata
      float m13CutBand = smoothstep(0.5, 5.0, vPositionW.y) * (1.0 - smoothstep(20.0, 34.0, vPositionW.y));
      float m13SlopeFactor = smoothstep(0.98, 0.80, m13Up);
      float m13CutActive = clamp(m13SlopeFactor * m13CutBand, 0.0, 1.0);
      float m13RoadCutDistM = mix(18.0, uM13LatticeBiasDistM, m13CutActive);
      #if defined(VERTEXCOLOR) && defined(VERTEXALPHA)
        m13RoadCutDistM = mix(m13RoadCutDistM, 3.0, clamp(vColor.a * 1.4, 0.0, 1.0));
      #endif
      // Map sloped coastal embankments cleanly into triplanar basalt (>42 deg) & 護坡格梁 lattice domain while keeping hilltops lush grass
      float m13SteepBoost = mix(1.0, 2.9, m13CutActive);
      vec3 m13EvalN = normalize(vec3(m13N.x * m13SteepBoost, max(0.30, m13N.y * mix(1.0, 0.60, m13CutActive)), m13N.z * m13SteepBoost));
      vec4 m13Coastal = evaluateTriplanarCoastalLayers(vPositionW, m13EvalN, m13GullyMoisture, m13RoadCutDistM);
    `;

    if (isPbr) {
      return {
        CUSTOM_FRAGMENT_DEFINITIONS: `
          #ifdef M13_TRIPLANAR_COASTAL
            ${helpers}
          #endif
        `,
        CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
          #ifdef M13_TRIPLANAR_COASTAL
            ${evalSnippet}
            surfaceAlbedo = mix(surfaceAlbedo, m13Coastal.rgb * 0.72, uM13CoastalBlend);
          #endif
        `,
        CUSTOM_FRAGMENT_BEFORE_FOG: `
          #ifdef M13_TRIPLANAR_COASTAL
            vec3 m13LinearFogged = applyPacificAerialHeightFog(finalColor.rgb, vPositionW);
            finalColor.rgb = mix(finalColor.rgb, m13LinearFogged, 0.45);
          #endif
        `,
      };
    }

    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
        #ifdef M13_TRIPLANAR_COASTAL
          ${helpers}
        #endif
      `,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
        #ifdef M13_TRIPLANAR_COASTAL
          ${evalSnippet}
          baseColor.rgb = mix(baseColor.rgb, m13Coastal.rgb, uM13CoastalBlend);
        #endif
      `,
      CUSTOM_FRAGMENT_BEFORE_FOG: `
        #ifdef M13_TRIPLANAR_COASTAL
          color.rgb = mix(color.rgb, applyPacificAerialHeightFog(color.rgb, vPositionW), 0.55);
        #endif
      `,
    };
  }
}

export function attachM13TriplanarCoastalToMaterial(
  scene: Scene,
  material: Material | null | undefined,
  opts?: { readonly blendWeight?: number; readonly latticeBiasDistM?: number },
): M13TriplanarCoastalPlugin | null {
  if (!IS_AA_MODE || !material) return null;
  if (!(material instanceof PBRMaterial) && !(material instanceof StandardMaterial)) return null;
  const meta = (material.metadata ?? {}) as Record<string, unknown>;
  if (meta.m13TriplanarAttached) return null;
  const plugin = new M13TriplanarCoastalPlugin(scene, material, opts);
  material.metadata = { ...meta, m13TriplanarAttached: true };
  return plugin;
}

// ---------------------------------------------------------------------------
// 4. Dual-Frequency Subtropical Foliage Vertex-Wind MaterialPlugin
// ---------------------------------------------------------------------------
export class M13FoliageWindPlugin extends MaterialPluginBase {
  private readonly sceneRef: Scene;
  private readonly windScale: number;
  private readonly useVertexColorWind: boolean;

  constructor(
    scene: Scene,
    material: PBRMaterial | StandardMaterial,
    opts?: { readonly windScale?: number; readonly useVertexColorWind?: boolean },
  ) {
    super(
      material,
      "M13FoliageWindPlugin",
      210,
      { M13_FOLIAGE_WIND: { type: "boolean", default: true } },
      true,
      true,
    );
    this.sceneRef = scene;
    this.windScale = opts?.windScale ?? 1.0;
    this.useVertexColorWind = Boolean(opts?.useVertexColorWind);
    this.markAllDefinesAsDirty();
    material.markAsDirty(Material.AllDirtyFlag);
    getOrCreateAaSceneState(scene).foliageWindPlugins.push(this);
  }

  prepareDefines(defines: MaterialDefines): void {
    defines["M13_FOLIAGE_WIND"] = true;
  }

  getClassName(): string {
    return "M13FoliageWindPlugin";
  }

  getUniforms() {
    return {
      ubo: [
        { name: "uWindTimeS", size: 1, type: "float" },
        { name: "uWindSpeedMps", size: 1, type: "float" },
        { name: "uWindStrengthNorm", size: 1, type: "float" },
        { name: "uWindDirXZ", size: 2, type: "vec2" },
        { name: "uMacroTrunkMaxBendM", size: 1, type: "float" },
        { name: "uMicroFlutterMaxAmpM", size: 1, type: "float" },
        { name: "uGustSpatialFreqPerM", size: 1, type: "float" },
        { name: "uMacroTemporalFreqRadS", size: 1, type: "float" },
        { name: "uFlutterTemporalFreqRadS", size: 1, type: "float" },
      ],
      vertex: `
        #ifdef M13_FOLIAGE_WIND
          uniform float uWindTimeS;
          uniform float uWindSpeedMps;
          uniform float uWindStrengthNorm;
          uniform vec2 uWindDirXZ;
          uniform float uMacroTrunkMaxBendM;
          uniform float uMicroFlutterMaxAmpM;
          uniform float uGustSpatialFreqPerM;
          uniform float uMacroTemporalFreqRadS;
          uniform float uFlutterTemporalFreqRadS;
        #endif
      `,
    };
  }

  bindForSubMesh(uniformBuffer: UniformBuffer): void {
    const st = getOrCreateAaSceneState(this.sceneRef);
    const u = buildFoliageWindUniforms({
      timeSeconds: performance.now() / 1000,
      windSpeedMps: st.windSpeedMps * this.windScale,
      windDirectionXZ: st.windDirXZ,
    });
    st.windUniforms = u;
    uniformBuffer.updateFloat("uWindTimeS", u.uWindTimeS);
    uniformBuffer.updateFloat("uWindSpeedMps", u.uWindSpeedMps);
    uniformBuffer.updateFloat("uWindStrengthNorm", u.uWindStrengthNorm);
    uniformBuffer.updateFloat2("uWindDirXZ", u.uWindDirXZ[0], u.uWindDirXZ[1]);
    uniformBuffer.updateFloat("uMacroTrunkMaxBendM", u.uMacroTrunkMaxBendM);
    uniformBuffer.updateFloat("uMicroFlutterMaxAmpM", u.uMicroFlutterMaxAmpM);
    uniformBuffer.updateFloat("uGustSpatialFreqPerM", u.uGustSpatialFreqPerM);
    uniformBuffer.updateFloat("uMacroTemporalFreqRadS", u.uMacroTemporalFreqRadS);
    uniformBuffer.updateFloat("uFlutterTemporalFreqRadS", u.uFlutterTemporalFreqRadS);
  }

  getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType !== "vertex") return null;
    const windFn = buildFoliageWindFunctionGlsl();
    if (this.useVertexColorWind) {
      return {
        CUSTOM_VERTEX_DEFINITIONS: `
          #ifdef M13_FOLIAGE_WIND
            ${windFn}
          #endif
        `,
        CUSTOM_VERTEX_UPDATE_WORLDPOS: `
          #ifdef M13_FOLIAGE_WIND
            #ifdef VERTEXCOLOR
              vec3 m13WindWeights = color.rgb;
            #else
              vec3 m13WindWeights = vec3(clamp((positionUpdated.y - 0.1) * 0.65, 0.0, 1.0), 0.6, 0.25);
            #endif
            worldPos.xyz += computeM13FoliageWindOffset(worldPos.xyz, m13WindWeights);
          #endif
        `,
        CUSTOM_VERTEX_MAIN_END: `
          #if defined(M13_FOLIAGE_WIND) && defined(VERTEXCOLOR)
            vColor = vec4(1.0);
          #endif
        `,
      };
    }
    return {
      CUSTOM_VERTEX_DEFINITIONS: `
        #ifdef M13_FOLIAGE_WIND
          ${windFn}
        #endif
      `,
      CUSTOM_VERTEX_UPDATE_WORLDPOS: `
        #ifdef M13_FOLIAGE_WIND
          float m13TipR = clamp((positionUpdated.y - 0.15) * 0.22, 0.0, 1.0);
          float m13FlexG = clamp(0.32 + length(positionUpdated.xz) * 0.28, 0.0, 1.0);
          float m13PhaseB = fract(sin(dot(worldPos.xz, vec2(12.9898, 78.233))) * 43758.5453);
          worldPos.xyz += computeM13FoliageWindOffset(worldPos.xyz, vec3(m13TipR, m13FlexG, m13PhaseB));
        #endif
      `,
    };
  }
}

export function attachM13FoliageWindToMaterial(
  scene: Scene,
  material: Material | null | undefined,
  opts?: { readonly windScale?: number; readonly useVertexColorWind?: boolean },
): M13FoliageWindPlugin | null {
  if (!IS_AA_MODE || !material) return null;
  if (!(material instanceof PBRMaterial) && !(material instanceof StandardMaterial)) return null;
  const meta = (material.metadata ?? {}) as Record<string, unknown>;
  if (meta.m13FoliageWindAttached) return null;
  const plugin = new M13FoliageWindPlugin(scene, material, opts);
  material.metadata = { ...meta, m13FoliageWindAttached: true };
  return plugin;
}

// ---------------------------------------------------------------------------
// 5. Hero 1P Cab Secondary-Motion Dynamics & Dual-Mirror RTT Scheduler
// ---------------------------------------------------------------------------
export interface M13CabDynamicsTelemetrySnapshot {
  readonly charm: {
    readonly pitchRad: number;
    readonly rollRad: number;
    readonly pitchDeg: number;
    readonly rollDeg: number;
    readonly mechanicalEnergyJ: number;
    readonly substepsExecuted: number;
  };
  readonly stalks: {
    readonly sw_stalk_turn_deg: number;
    readonly sw_stalk_wiper_deg: number;
    readonly sw_stalk_exhaust_deg: number;
    readonly steeringWheelDeg: number;
    readonly pedalAccelDeg: number;
    readonly pedalBrakeDeg: number;
  };
  readonly mirrors: Readonly<Record<CabMirrorTargetId, {
    readonly aimDirectionLocal: readonly [number, number, number];
    readonly verticalFovDeg: number;
    readonly farClipM: number;
  }>>;
  readonly mirrorSchedule: MirrorScheduleDecision;
}

export interface M13CabDynamicsStepInput {
  readonly dtSeconds: number;
  readonly longitudinalG: number;
  readonly lateralG: number;
  readonly verticalBumpImpulseMps?: number;
  readonly speedKmh: number;
  readonly turnSignal: MirrorTurnSignalState;
  readonly wiperMode: WiperStalkDetent;
  readonly exhaustBrake: ExhaustBrakeDetent;
  readonly gear: VehicleGearState;
  readonly steeringWheelDeg: number;
  readonly throttle01: number;
  readonly brake01: number;
  readonly mirrorAdjustments?: CabMirrorAdjustments;
}

export class M13CabInteriorRuntime {
  private charmState: CharmPendulumState = createInitialCharmPendulumState();
  private controlsPose: CabControlsPose;
  private mirrorFrustums: Readonly<Record<CabMirrorTargetId, MirrorCameraFrustum>>;
  private mirrorSchedule: MirrorScheduleDecision;
  private frameIndex = 0;

  private charmPivotNode: TransformNode | null = null;
  private turnStalkNode: TransformNode | null = null;
  private wiperStalkNode: TransformNode | null = null;
  private exhaustStalkNode: TransformNode | null = null;
  private steeringWheelNode: TransformNode | null = null;
  private pedalAccelNode: TransformNode | null = null;
  private pedalBrakeNode: TransformNode | null = null;
  private pedalClutchNode: TransformNode | null = null;

  constructor() {
    this.controlsPose = solveCabControlsPose({
      turnStalk: "neutral",
      wiperStalk: "off",
      exhaustBrakeStalk: "off",
      ignitionKey: "on",
      hazardActive: false,
      acFanStep: 2,
      acTempNormalized: 0.25,
    });
    this.mirrorFrustums = computeCabMirrorCameraFrustums();
    this.mirrorSchedule = selectActiveMirrorTargets(0, 0, "off", "D");
  }

  bindPivotNodes(nodes: {
    readonly charmPivot?: TransformNode | null;
    readonly turnStalk?: TransformNode | null;
    readonly wiperStalk?: TransformNode | null;
    readonly exhaustStalk?: TransformNode | null;
    readonly steeringWheelHub?: TransformNode | null;
    readonly pedalAccel?: TransformNode | null;
    readonly pedalBrake?: TransformNode | null;
    readonly pedalClutch?: TransformNode | null;
  }): void {
    if (nodes.charmPivot !== undefined) this.charmPivotNode = nodes.charmPivot;
    if (nodes.turnStalk !== undefined) this.turnStalkNode = nodes.turnStalk;
    if (nodes.wiperStalk !== undefined) this.wiperStalkNode = nodes.wiperStalk;
    if (nodes.exhaustStalk !== undefined) this.exhaustStalkNode = nodes.exhaustStalk;
    if (nodes.steeringWheelHub !== undefined) this.steeringWheelNode = nodes.steeringWheelHub;
    if (nodes.pedalAccel !== undefined) this.pedalAccelNode = nodes.pedalAccel;
    if (nodes.pedalBrake !== undefined) this.pedalBrakeNode = nodes.pedalBrake;
    if (nodes.pedalClutch !== undefined) this.pedalClutchNode = nodes.pedalClutch;
  }

  step(
    input: M13CabDynamicsStepInput,
    rtts?: {
      readonly left?: RenderTargetTexture | null;
      readonly right?: RenderTargetTexture | null;
      readonly curb?: RenderTargetTexture | null;
    },
  ): M13CabDynamicsTelemetrySnapshot {
    this.frameIndex++;
    this.charmState = stepCharmPendulum(this.charmState, {
      dtSeconds: input.dtSeconds,
      longitudinalG: input.longitudinalG,
      lateralG: input.lateralG,
      verticalBumpImpulseMps: input.verticalBumpImpulseMps ?? 0,
    });

    const turnStalk: TurnStalkDetent =
      input.turnSignal === "left"
        ? "left_full"
        : input.turnSignal === "right"
          ? "right_full"
          : "neutral";

    this.controlsPose = solveCabControlsPose({
      turnStalk,
      wiperStalk: input.wiperMode,
      exhaustBrakeStalk: input.exhaustBrake,
      ignitionKey: "on",
      hazardActive: input.turnSignal === "hazard",
      acFanStep: 2,
      acTempNormalized: 0.28,
      steeringWheelDeg: input.steeringWheelDeg,
      throttleNormalized: input.throttle01,
      brakeNormalized: input.brake01,
      clutchNormalized: 0,
    });

    this.mirrorFrustums = computeCabMirrorCameraFrustums(undefined, input.mirrorAdjustments);
    this.mirrorSchedule = selectActiveMirrorTargets(
      this.frameIndex,
      input.speedKmh,
      input.turnSignal,
      input.gear,
    );

    // Apply live kinematics to any bound Hero 1P Cab pivot nodes
    if (this.charmPivotNode && !this.charmPivotNode.isDisposed()) {
      this.charmPivotNode.rotationQuaternion = null;
      this.charmPivotNode.rotation.x = this.charmState.pitchRad;
      this.charmPivotNode.rotation.z = this.charmState.rollRad;
    }
    if (this.turnStalkNode && !this.turnStalkNode.isDisposed()) {
      this.turnStalkNode.rotationQuaternion = null;
      this.turnStalkNode.rotation.z = this.controlsPose.sw_stalk_turn.primaryAngleRad;
    }
    if (this.wiperStalkNode && !this.wiperStalkNode.isDisposed()) {
      this.wiperStalkNode.rotationQuaternion = null;
      this.wiperStalkNode.rotation.z = this.controlsPose.sw_stalk_wiper.primaryAngleRad;
    }
    if (this.exhaustStalkNode && !this.exhaustStalkNode.isDisposed()) {
      this.exhaustStalkNode.rotationQuaternion = null;
      this.exhaustStalkNode.rotation.x = this.controlsPose.sw_stalk_exhaust.primaryAngleRad;
    }
    if (this.steeringWheelNode && !this.steeringWheelNode.isDisposed()) {
      this.steeringWheelNode.rotationQuaternion = null;
      this.steeringWheelNode.rotation.set(0.28, 0, (this.controlsPose.steeringWheelDeg * Math.PI) / 180);
    }
    if (this.pedalAccelNode && !this.pedalAccelNode.isDisposed()) {
      this.pedalAccelNode.rotationQuaternion = null;
      this.pedalAccelNode.rotation.x = (this.controlsPose.pedalAccelDeg * Math.PI) / 180;
    }
    if (this.pedalBrakeNode && !this.pedalBrakeNode.isDisposed()) {
      this.pedalBrakeNode.rotationQuaternion = null;
      this.pedalBrakeNode.rotation.x = (this.controlsPose.pedalBrakeDeg * Math.PI) / 180;
    }
    if (this.pedalClutchNode && !this.pedalClutchNode.isDisposed()) {
      this.pedalClutchNode.rotationQuaternion = null;
      this.pedalClutchNode.rotation.x = (this.controlsPose.pedalClutchDeg * Math.PI) / 180;
    }

    // Alternating-frame Dual L+R RTT mirror scheduler (only refresh targets active on this frame parity)
    if (rtts) {
      const activeSet = new Set<CabMirrorTargetId>(this.mirrorSchedule.activeTargets);
      if (rtts.left) {
        rtts.left.refreshRate = activeSet.has("mirror_L")
          ? RenderTargetTexture.REFRESHRATE_RENDER_ONCE
          : RenderTargetTexture.REFRESHRATE_RENDER_ONEVERYTWOFRAMES;
        if (activeSet.has("mirror_L")) rtts.left.resetRefreshCounter();
      }
      if (rtts.right) {
        rtts.right.refreshRate = activeSet.has("mirror_R")
          ? RenderTargetTexture.REFRESHRATE_RENDER_ONCE
          : RenderTargetTexture.REFRESHRATE_RENDER_ONEVERYTWOFRAMES;
        if (activeSet.has("mirror_R")) rtts.right.resetRefreshCounter();
      }
      if (rtts.curb) {
        rtts.curb.refreshRate = activeSet.has("mirror_curb_convex")
          ? RenderTargetTexture.REFRESHRATE_RENDER_ONCE
          : RenderTargetTexture.REFRESHRATE_RENDER_ONEVERYTWOFRAMES;
        if (activeSet.has("mirror_curb_convex")) rtts.curb.resetRefreshCounter();
      }
    }

    return this.getTelemetry();
  }

  getMirrorFrustums(): Readonly<Record<CabMirrorTargetId, MirrorCameraFrustum>> {
    return this.mirrorFrustums;
  }

  getTelemetry(): M13CabDynamicsTelemetrySnapshot {
    const r2d = 180 / Math.PI;
    return {
      charm: {
        pitchRad: Number(this.charmState.pitchRad.toFixed(5)),
        rollRad: Number(this.charmState.rollRad.toFixed(5)),
        pitchDeg: Number((this.charmState.pitchRad * r2d).toFixed(2)),
        rollDeg: Number((this.charmState.rollRad * r2d).toFixed(2)),
        mechanicalEnergyJ: Number(this.charmState.mechanicalEnergyJ.toFixed(6)),
        substepsExecuted: this.charmState.substepsExecuted,
      },
      stalks: {
        sw_stalk_turn_deg: this.controlsPose.sw_stalk_turn.primaryAngleDeg,
        sw_stalk_wiper_deg: this.controlsPose.sw_stalk_wiper.primaryAngleDeg,
        sw_stalk_exhaust_deg: this.controlsPose.sw_stalk_exhaust.primaryAngleDeg,
        steeringWheelDeg: Number(this.controlsPose.steeringWheelDeg.toFixed(1)),
        pedalAccelDeg: Number(this.controlsPose.pedalAccelDeg.toFixed(1)),
        pedalBrakeDeg: Number(this.controlsPose.pedalBrakeDeg.toFixed(1)),
      },
      mirrors: {
        mirror_L: {
          aimDirectionLocal: this.mirrorFrustums.mirror_L.aimDirectionLocal,
          verticalFovDeg: this.mirrorFrustums.mirror_L.verticalFovDeg,
          farClipM: this.mirrorFrustums.mirror_L.farClipM,
        },
        mirror_R: {
          aimDirectionLocal: this.mirrorFrustums.mirror_R.aimDirectionLocal,
          verticalFovDeg: this.mirrorFrustums.mirror_R.verticalFovDeg,
          farClipM: this.mirrorFrustums.mirror_R.farClipM,
        },
        mirror_curb_convex: {
          aimDirectionLocal: this.mirrorFrustums.mirror_curb_convex.aimDirectionLocal,
          verticalFovDeg: this.mirrorFrustums.mirror_curb_convex.verticalFovDeg,
          farClipM: this.mirrorFrustums.mirror_curb_convex.farClipM,
        },
      },
      mirrorSchedule: this.mirrorSchedule,
    };
  }
}
