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
  Effect,
  ImageProcessingConfiguration,
  Material,
  MaterialDefines,
  MaterialPluginBase,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  RenderTargetTexture,
  Scene,
  ShaderMaterial,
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
  // M13.5 P0-E: Enable depthClamp so buildings/lockers/gantries behind or beside the 1P frustum
  // still project full crisp directional shadows onto the concrete pier & road ahead!
  csm.depthClamp = true;
  csm.bias = csmCfg.depthBias;
  csm.normalBias = Math.max(csmCfg.normalBias, 0.012);
  csm.usePercentageCloserFiltering = true;
  csm.filteringQuality =
    csmCfg.filteringQuality === "PCF_HIGH"
      ? ShadowGenerator.QUALITY_HIGH
      : csmCfg.filteringQuality === "PCF_MEDIUM"
        ? ShadowGenerator.QUALITY_MEDIUM
        : ShadowGenerator.QUALITY_LOW;
  csm.darkness = 0.04;
  csm.setTransparencyShadow(true);
  return preset;
}

/**
 * Elevate genuine light-emitting materials (brake/tail lamps, beacons, cluster glow,
 * tunnel lights, streetlamp lenses) into HDR (> 1.5) in AA mode so selective HDR bloom
 * (`threshold = 1.15, weight = 0.35`) halos only real light sources without washing matte paint
 * or clipping white acrylic convenience-store signbox typography (P0-D.2!).
 */
export function boostAaEmissivesForBloom(scene: Scene): number {
  const st = getOrCreateAaSceneState(scene);
  let count = 0;
  // Intentionally EXCLUDE signage_atlas so white signbox backing stays <= 0.88 * bloomThreshold (crisp text!)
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
  private readonly disableLattice: boolean;
  private readonly forceRockStrata: boolean;
  private uniformsCache: TriplanarCoastalUniformValues;

  constructor(
    scene: Scene,
    material: PBRMaterial | StandardMaterial,
    opts?: {
      readonly blendWeight?: number;
      readonly latticeBiasDistM?: number;
      readonly disableLattice?: boolean;
      readonly forceRockStrata?: boolean;
    },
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
    this.disableLattice = Boolean(opts?.disableLattice);
    this.forceRockStrata = Boolean(opts?.forceRockStrata);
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
      // Strict slope >= 38 deg (cos 38 = 0.788 -> tight 0.42..0.72) & lateralRoadDist <= 14 m
      uRoadCutMaxDistM: 14.0,
      uLatticeSlopeCosRange: [0.42, 0.72],
      // On pure rock cliffs (forceRockStrata), lower rock threshold so basalt strata project seamlessly across cliff faces!
      ...(this.forceRockStrata ? { uRockSlopeThresholdCos: 0.94, uRockSlopeFeather: 0.06 } : {}),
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
    const latticeExpr = this.disableLattice
      ? `float m13RoadCutDistM = uRoadCutMaxDistM + 10.0;`
      : `
      // P0-C.1: Gate 護坡格梁 strictly to slope >= 38 deg (m13Up <= 0.72, steep road-cut band) && near-road elevation (y=4.2..13.5m) && lateral dist <= 14m!
      // Eliminates low-angle striped bleed on flat aprons (S10 bottom-left) and distant hillsides!
      float m13CutElevBand = smoothstep(4.2, 6.2, vPositionW.y) * (1.0 - smoothstep(11.0, 14.2, vPositionW.y));
      float m13SteepCutMask = smoothstep(0.40, 0.46, m13Up) * (1.0 - smoothstep(0.66, 0.72, m13Up));
      float m13DistMask = 1.0 - smoothstep(42.0, 72.0, length(vPositionW - uCameraWorldPos));
      float m13CutActive = clamp(m13SteepCutMask * m13CutElevBand * m13DistMask, 0.0, 1.0);
      float m13RoadCutDistM = mix(uRoadCutMaxDistM + 6.0, uM13LatticeBiasDistM, m13CutActive);
      `;
    const evalSnippet = `
      vec3 m13N = normalize(normalW);
      float m13Up = clamp(m13N.y, 0.0, 1.0);
      float m13GullyNoise = clamp(0.5 + 0.5 * sin(vPositionW.x * 0.055 + cos(vPositionW.z * 0.048)), 0.0, 1.0);
      float m13GullyMoisture = clamp((1.0 - smoothstep(4.0, 95.0, vPositionW.y)) * 0.55 + m13GullyNoise * 0.45, 0.0, 1.0);
      ${latticeExpr}
      vec4 m13Coastal = evaluateTriplanarCoastalLayers(vPositionW, m13N, m13GullyMoisture, m13RoadCutDistM);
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
            // M17.5 S6 polish: subtle multi-octave hillside shrub/micro-variation breakup (0 extra mats, 0 VRAM).
            float m13MicroA = sin(vPositionW.x * 0.19 + vPositionW.z * 0.13) * cos(vPositionW.z * 0.23 - vPositionW.y * 0.17);
            float m13MicroB = sin(vPositionW.x * 0.61 - vPositionW.z * 0.47 + vPositionW.y * 0.31);
            float m13SlopeBreakup = smoothstep(0.18, 0.85, 1.0 - m13Up) * smoothstep(2.0, 14.0, vPositionW.y);
            vec3 m13ShrubVar = vec3(0.94, 1.03, 0.90) + vec3(0.08, 0.10, 0.05) * (0.6 * m13MicroA + 0.4 * m13MicroB);
            vec3 m13CoastalVaried = m13Coastal.rgb * mix(vec3(1.0), m13ShrubVar, m13SlopeBreakup * 0.65);
            surfaceAlbedo = mix(surfaceAlbedo, m13CoastalVaried * 0.72, uM13CoastalBlend);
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
  opts?: {
    readonly blendWeight?: number;
    readonly latticeBiasDistM?: number;
    readonly disableLattice?: boolean;
    readonly forceRockStrata?: boolean;
  },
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
// 3b. P0-D.3 — 0 MB Texture-VRAM Procedural Rayleigh/Mie Pacific Coastal Sky Dome
// ---------------------------------------------------------------------------
let m13SkyShaderRegistered = false;

export interface M13ProceduralSkyDomeHandle {
  readonly mesh: Mesh;
  readonly material: ShaderMaterial;
  update(params: {
    readonly sunDirToSky: Vector3;
    readonly dayFactor: number;
    readonly twilightFactor: number;
    readonly rainIntensity: number;
  }): void;
}

export function buildM13ProceduralCoastalSkyDome(scene: Scene): M13ProceduralSkyDomeHandle {
  if (!m13SkyShaderRegistered) {
    m13SkyShaderRegistered = true;
    Effect.ShadersStore["m13PacificSkyVertexShader"] = `
      precision highp float;
      attribute vec3 position;
      uniform mat4 worldViewProjection;
      varying vec3 vDir;
      void main(void) {
        vDir = normalize(position);
        gl_Position = worldViewProjection * vec4(position, 1.0);
      }
    `;
    Effect.ShadersStore["m13PacificSkyFragmentShader"] = `
      precision highp float;
      varying vec3 vDir;
      uniform vec3 uSunDir;
      uniform float uDayFactor;
      uniform float uTwilightFactor;
      uniform float uRainFactor;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.52;
        mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
        for (int i = 0; i < 4; i++) {
          v += a * vnoise(p);
          p = rot * p * 2.04 + vec2(7.3, 4.1);
          a *= 0.48;
        }
        return v;
      }

      void main(void) {
        vec3 d = normalize(vDir);
        vec3 s = normalize(uSunDir);
        float elev = max(d.y, 0.0);
        float sunDot = max(dot(d, s), 0.0);

        // Rayleigh atmospheric scattering gradient: deep Pacific subtropical azure zenith -> crisp sunlit coastal horizon
        vec3 dayZenith = vec3(0.08, 0.28, 0.62);
        vec3 dayMid    = vec3(0.26, 0.52, 0.80);
        vec3 dayHoriz  = vec3(0.68, 0.81, 0.90);
        vec3 skyDay = mix(dayHoriz, dayMid, smoothstep(0.0, 0.24, elev));
        skyDay = mix(skyDay, dayZenith, smoothstep(0.18, 0.85, elev));

        // Subtle golden-hour / morning warmth on solar azimuth side
        vec3 warmHoriz = vec3(0.95, 0.72, 0.48);
        float horizonSunGlow = pow(sunDot, 3.0) * exp(-elev * 5.2);
        skyDay = mix(skyDay, warmHoriz, clamp(horizonSunGlow * (0.28 + 0.50 * uTwilightFactor), 0.0, 0.78));

        // Mie forward scattering solar aureole + soft disc halo aligned to CSM sun vector!
        float mieWide = pow(sunDot, 8.0) * 0.26;
        float mieTight = pow(sunDot, 96.0) * 0.75;
        float sunCore = smoothstep(0.9985, 0.9996, sunDot) * 1.35;
        vec3 sunTint = mix(vec3(1.0, 0.95, 0.84), vec3(1.0, 0.72, 0.45), uTwilightFactor);
        skyDay += sunTint * (mieWide + mieTight + sunCore) * (1.0 - uRainFactor * 0.88);

        // Layered East-Taiwan Pacific cumulus towers & maritime horizon cloud bands (projected on curved sky dome)
        if (d.y > -0.02) {
          float projY = max(d.y, 0.045) + 0.12;
          vec2 cloudUv = d.xz / projY;
          float cBase = fbm(cloudUv * 0.82 + vec2(1.4, -2.1));
          float cTowardSun = fbm((cloudUv + s.xz * 0.065) * 0.82 + vec2(1.4, -2.1));
          float cFine = fbm(cloudUv * 2.15 + vec2(-3.2, 5.4));
          float cloudDensity = smoothstep(0.46 - uRainFactor * 0.14, 0.76 - uRainFactor * 0.10, cBase * 0.74 + cFine * 0.26);
          float cloudBand = smoothstep(0.015, 0.14, elev) * (1.0 - smoothstep(0.58, 0.95, elev));
          float mask = cloudDensity * cloudBand * mix(0.86, 0.94, uRainFactor);

          float litTop = clamp(0.52 + (cBase - cTowardSun) * 3.4 + sunDot * 0.35 + elev * 0.25, 0.0, 1.0);
          vec3 cloudShadow = mix(vec3(0.48, 0.58, 0.70), vec3(0.28, 0.33, 0.40), uRainFactor);
          vec3 cloudLit = mix(vec3(0.98, 0.98, 0.96), vec3(0.62, 0.67, 0.73), uRainFactor);
          cloudLit = mix(cloudLit, vec3(1.0, 0.86, 0.68), uTwilightFactor * 0.55);
          vec3 cloudCol = mix(cloudShadow, cloudLit, litTop) + sunTint * pow(sunDot, 12.0) * 0.24 * (1.0 - uRainFactor * 0.8);
          skyDay = mix(skyDay, cloudCol, mask);

          // Soft low maritime horizon mist bank blending cleanly into sea & distant mountains
          float mistBand = exp(-elev * 13.5);
          vec3 mistCol = mix(vec3(0.72, 0.82, 0.89), vec3(0.42, 0.49, 0.55), uRainFactor);
          skyDay = mix(skyDay, mistCol, mistBand * 0.58);
        }

        // Overcast rain/storm atmosphere blend (humid luminous East-Taiwan coastal drizzle, never pitch black!)
        vec3 rainSky = mix(vec3(0.52, 0.60, 0.68), vec3(0.36, 0.43, 0.52), smoothstep(0.0, 0.7, elev));
        vec3 col = mix(skyDay, rainSky, uRainFactor * 0.56);

        // Night darkening & below-horizon ocean reflection floor
        vec3 nightSky = mix(vec3(0.04, 0.07, 0.13), vec3(0.015, 0.03, 0.07), elev);
        col = mix(nightSky, col, clamp(uDayFactor, 0.0, 1.0));
        if (d.y < 0.0) {
          vec3 seaFloor = mix(col, vec3(0.18, 0.32, 0.42) * max(0.2, uDayFactor), smoothstep(0.0, -0.18, d.y));
          col = seaFloor;
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `;
  }

  const mat = new ShaderMaterial(
    "m13ProceduralPacificSkyMat",
    scene,
    { vertex: "m13PacificSky", fragment: "m13PacificSky" },
    {
      attributes: ["position"],
      uniforms: ["worldViewProjection", "uSunDir", "uDayFactor", "uTwilightFactor", "uRainFactor"],
      needAlphaBlending: false,
    },
  );
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;

  const mesh = MeshBuilder.CreateSphere("m13SkyDome", { diameter: 2400, segments: 24 }, scene);
  mesh.material = mat;
  mesh.isPickable = false;
  mesh.infiniteDistance = true;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.applyFog = false;
  mesh.receiveShadows = false;
  (mesh as unknown as { __skyDome: boolean }).__skyDome = true;

  const update = (params: {
    readonly sunDirToSky: Vector3;
    readonly dayFactor: number;
    readonly twilightFactor: number;
    readonly rainIntensity: number;
  }) => {
    mat.setVector3("uSunDir", params.sunDirToSky);
    mat.setFloat("uDayFactor", params.dayFactor);
    mat.setFloat("uTwilightFactor", params.twilightFactor);
    mat.setFloat("uRainFactor", params.rainIntensity);
  };
  update({
    sunDirToSky: new Vector3(0.72, 0.59, -0.365).normalize(),
    dayFactor: 1.0,
    twilightFactor: 0.05,
    rainIntensity: 0.0,
  });

  return { mesh, material: mat, update };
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
