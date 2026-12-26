// POSL-NC v1.0 — Copyright (c) 2026 Luigi LIU
/**
 * M14.2 Babylon.js 7 AA 24h Dynamic Atmosphere, Wet-Puddle MaterialPlugin,
 * 256x128 RG8 Windshield Wiper Ping-Pong FBO, Pooled Analytic Night/Tunnel Lighting &
 * `草埔森永隧道` Interior Runtime (`src/rendering/m14AaAtmosphereRuntime.ts`).
 *
 * Key Guarantees:
 *  - Single-pass `M14WetPuddlePlugin` (`MaterialPluginBase`) attached directly to shared
 *    `pbrV2_asphaltApron` & `pbrV2_concretePier` singletons (ZERO cloned wet/dry materials!).
 *  - Pooled Analytic Night & Tunnel Lighting (`<= 6` active dynamic lights per frustum cluster,
 *    `0` extra shadow maps!), reusing the single 3-cascade 2048px directional CSM caster.
 *  - `0 MB` texture-VRAM 24h Rayleigh/Mie/Chappuis sky dome + ocean Fresnel/whitecap coupling.
 *  - `256x128 RG8` (`0.125 MB < 0.15 MB`) GPU ping-pong FBO on 1P windshield + synchronized 3D dual wipers.
 */

import {
  AbstractMesh,
  Color3,
  Color4,
  Constants,
  DynamicTexture,
  Effect,
  FreeCamera,
  Material,
  MaterialDefines,
  MaterialPluginBase,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  PointLight,
  RawCubeTexture,
  RenderTargetTexture,
  Scene,
  ShaderMaterial,
  SpotLight,
  StandardMaterial,
  Texture,
  TransformNode,
  UniformBuffer,
  Vector2,
  Vector3,
} from "@babylonjs/core";
import {
  buildM14BabylonSkyShaderStorePair,
  type M14SkyUniformPacket,
} from "../courier/m14/sky_atmosphere_glsl";
import {
  buildWetPuddleMaterialPluginBlocks,
  computeWetSurfaceUniforms,
  type WetSurfaceUniformPacket,
} from "../courier/m14/wet_puddle_asphalt_glsl";
import {
  DUAL_WIPER_GEOMETRY,
  WIPER_FBO_HEIGHT,
  WIPER_FBO_PING_PONG_VRAM_MB,
  WIPER_FBO_WIDTH,
  WINDSHIELD_PLANE_SIZE_M,
  type WiperModeM14,
} from "../courier/m14/wiper_rain_fbo_contract";
import {
  createWeatherRegimeDirectorState,
  cycleM14WeatherPreset,
  parseM14UrlOverrides,
  stepWeatherRegimeDirector,
  type M14FrameState,
  type M14WeatherRegimeId,
  type WeatherRegimeDirectorState,
} from "../courier/m14/weather_regime_director";
import type { DrivetrainGearCode } from "../courier/m14/webaudio_diesel_drivetrain_dsp";
import type { DispatchCalloutId, ReverseCameraPerspective } from "../courier/m14/dispatch_reverse_cues";
import { IS_AA_MODE } from "../quality";
import { HarborWaterV2 } from "./harborWaterV2";
import { PbrMaterialLibraryV2 } from "./pbrMaterialLibraryV2";
import { enableReceiveShadowsV2, placeContactAoQuadV2, registerShadowCasterV2 } from "./pbrLightingV2";
import { M14WebAudioEngine, installWindowM14AudioProbe } from "../audio/m14WebAudioEngine";

// ---------------------------------------------------------------------------
// 1. Single-Pass Wet-Puddle Asphalt / Quay MaterialPluginBase (0 Cloned Mats!)
// ---------------------------------------------------------------------------
export interface M14PuddleReflectorBeacon {
  readonly x: number;
  readonly z: number;
  readonly radiusM: number;
  readonly colorLinearRgb: readonly [number, number, number];
}

export class M14WetPuddlePlugin extends MaterialPluginBase {
  private readonly sceneRef: Scene;
  private readonly crownScale: number;

  constructor(
    scene: Scene,
    material: PBRMaterial,
    opts?: { readonly crownScale?: number },
  ) {
    super(
      material,
      "M14WetPuddlePlugin",
      225,
      { M14_WET_PUDDLE_ASPHALT: { type: "boolean", default: true } },
      true,
      true,
    );
    this.sceneRef = scene;
    this.crownScale = opts?.crownScale ?? 1.0;
    this.markAllDefinesAsDirty();
    material.markAsDirty(Material.AllDirtyFlag);
  }

  prepareDefines(defines: MaterialDefines): void {
    defines["M14_WET_PUDDLE_ASPHALT"] = true;
  }

  getClassName(): string {
    return "M14WetPuddlePlugin";
  }

  getUniforms() {
    return {
      ubo: [
        { name: "uWetnessLevel", size: 1, type: "float" },
        { name: "uRainIntensity", size: 1, type: "float" },
        { name: "uTimeSec", size: 1, type: "float" },
        { name: "uRoadHalfWidthM", size: 1, type: "float" },
        { name: "uRoadCenterXZ", size: 2, type: "vec2" },
        { name: "uRoadTangentXZ", size: 2, type: "vec2" },
        { name: "uPuddleScalePerM", size: 1, type: "float" },
        { name: "uCrownDrainageExp", size: 1, type: "float" },
        { name: "uPorousDarkenFloor", size: 1, type: "float" },
        { name: "uStandingRoughness", size: 1, type: "float" },
        { name: "uWaterF0", size: 1, type: "float" },
        { name: "uRippleNormalStrength", size: 1, type: "float" },
        { name: "uPuddleSkyReflectRgb", size: 3, type: "vec3" },
        { name: "uNeonBeacon0PosRad", size: 3, type: "vec3" },
        { name: "uNeonBeacon0Rgb", size: 3, type: "vec3" },
        { name: "uNeonBeacon1PosRad", size: 3, type: "vec3" },
        { name: "uNeonBeacon1Rgb", size: 3, type: "vec3" },
        { name: "uNeonBeacon2PosRad", size: 3, type: "vec3" },
        { name: "uNeonBeacon2Rgb", size: 3, type: "vec3" },
        { name: "uNeonBeacon3PosRad", size: 3, type: "vec3" },
        { name: "uNeonBeacon3Rgb", size: 3, type: "vec3" },
      ],
      fragment: `
        #ifdef M14_WET_PUDDLE_ASPHALT
          uniform float uWetnessLevel;
          uniform float uRainIntensity;
          uniform float uTimeSec;
          uniform float uRoadHalfWidthM;
          uniform vec2 uRoadCenterXZ;
          uniform vec2 uRoadTangentXZ;
          uniform float uPuddleScalePerM;
          uniform float uCrownDrainageExp;
          uniform float uPorousDarkenFloor;
          uniform float uStandingRoughness;
          uniform float uWaterF0;
          uniform float uRippleNormalStrength;
          uniform vec3 uPuddleSkyReflectRgb;
          uniform vec3 uNeonBeacon0PosRad;
          uniform vec3 uNeonBeacon0Rgb;
          uniform vec3 uNeonBeacon1PosRad;
          uniform vec3 uNeonBeacon1Rgb;
          uniform vec3 uNeonBeacon2PosRad;
          uniform vec3 uNeonBeacon2Rgb;
          uniform vec3 uNeonBeacon3PosRad;
          uniform vec3 uNeonBeacon3Rgb;
        #endif
      `,
    };
  }

  bindForSubMesh(uniformBuffer: UniformBuffer): void {
    const mgr = M14AaAtmosphereController.peekForScene(this.sceneRef);
    const u: WetSurfaceUniformPacket =
      mgr?.getFrameState().wetSurfaceUniforms ??
      computeWetSurfaceUniforms({ wetness01: 0.0, rainIntensity01: 0.0, timeSec: 0 });
    const beacons = mgr?.getActivePuddleBeacons() ?? [];

    uniformBuffer.updateFloat("uWetnessLevel", u.uWetnessLevel);
    uniformBuffer.updateFloat("uRainIntensity", u.uRainIntensity);
    uniformBuffer.updateFloat("uTimeSec", u.uTimeSec);
    uniformBuffer.updateFloat("uRoadHalfWidthM", u.uRoadHalfWidthM * this.crownScale);
    uniformBuffer.updateFloat2("uRoadCenterXZ", u.uRoadCenterXZ[0], u.uRoadCenterXZ[1]);
    uniformBuffer.updateFloat2("uRoadTangentXZ", u.uRoadTangentXZ[0], u.uRoadTangentXZ[1]);
    uniformBuffer.updateFloat("uPuddleScalePerM", u.uPuddleScalePerM);
    uniformBuffer.updateFloat("uCrownDrainageExp", u.uCrownDrainageExp);
    uniformBuffer.updateFloat("uPorousDarkenFloor", u.uPorousDarkenFloor);
    uniformBuffer.updateFloat("uStandingRoughness", u.uStandingRoughness);
    uniformBuffer.updateFloat("uWaterF0", u.uWaterF0);
    uniformBuffer.updateFloat("uRippleNormalStrength", u.uRippleNormalStrength);
    uniformBuffer.updateFloat3(
      "uPuddleSkyReflectRgb",
      u.uPuddleSkyReflectRgb[0],
      u.uPuddleSkyReflectRgb[1],
      u.uPuddleSkyReflectRgb[2],
    );

    const bindBeacon = (idx: number, b: M14PuddleReflectorBeacon | undefined) => {
      const posName = `uNeonBeacon${idx}PosRad`;
      const colName = `uNeonBeacon${idx}Rgb`;
      if (!b) {
        uniformBuffer.updateFloat3(posName, 0, 0, 0);
        uniformBuffer.updateFloat3(colName, 0, 0, 0);
      } else {
        uniformBuffer.updateFloat3(posName, b.x, b.z, b.radiusM);
        uniformBuffer.updateFloat3(colName, b.colorLinearRgb[0], b.colorLinearRgb[1], b.colorLinearRgb[2]);
      }
    };
    bindBeacon(0, beacons[0]);
    bindBeacon(1, beacons[1]);
    bindBeacon(2, beacons[2]);
    bindBeacon(3, beacons[3]);
  }

  getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType !== "fragment") return null;
    const blocks = buildWetPuddleMaterialPluginBlocks();
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
        #ifdef M14_WET_PUDDLE_ASPHALT
          ${blocks.CUSTOM_FRAGMENT_DEFINITIONS}
          vec3 evaluateM14PuddleBeaconGlint(vec3 worldPos, vec3 nW, vec3 viewDirW, vec3 posRad, vec3 colRgb) {
            if (posRad.z <= 0.05) return vec3(0.0);
            vec2 delta = posRad.xy - worldPos.xz;
            float dist = length(delta);
            float radial = exp(-dist / max(1.5, posRad.z));
            vec3 m14VirtSrc = vec3(posRad.x, worldPos.y + 3.4, posRad.y);
            vec3 L = normalize(m14VirtSrc - worldPos);
            vec3 H = normalize(L + viewDirW);
            float spec = pow(max(dot(nW, H), 0.0), 36.0) * 1.85 + pow(max(dot(nW, H), 0.0), 7.0) * 0.48;
            return colRgb * radial * spec;
          }
        #endif
      `,
      CUSTOM_FRAGMENT_UPDATE_ALBEDO: `
        #ifdef M14_WET_PUDDLE_ASPHALT
          ${blocks.CUSTOM_FRAGMENT_UPDATE_ALBEDO}
        #endif
      `,
      CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS: `
        #ifdef M14_WET_PUDDLE_ASPHALT
          ${blocks.CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS}
          // P0-4: Gate puddles strictly on uWetnessLevel (>0.32) so dry/Golden-Hour aprons (S1/S2/S3/S9) stay 100% puddle-free!
          float m14WetGateMR = smoothstep(0.32, 0.62, uWetnessLevel);
          vec4 m14CrownGate = evaluateM14WetPuddleState(vPositionW, 0.62);
          // M15 S4/S5/S10 Carbon: widen Worley puddle roughness feather ramp +25% (0.07 -> 0.088) under grazing night lamps
          float m14BasinSharp = smoothstep(0.131, 0.219, m14CrownGate.y) * m14WetGateMR;
          metallicRoughness.g = mix(max(0.58, metallicRoughness.g), 0.025, m14BasinSharp);
        #endif
      `,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
        #ifdef M14_WET_PUDDLE_ASPHALT
          ${blocks.CUSTOM_FRAGMENT_BEFORE_LIGHTS}
        #endif
      `,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
        #ifdef M14_WET_PUDDLE_ASPHALT
          float m14WetGate = smoothstep(0.32, 0.62, uWetnessLevel);
          vec4 m14FinalWet = evaluateM14WetPuddleState(vPositionW, 0.62);
          // M15 S4/S5/S10 Carbon: widened +25% Worley puddle edge feather ramp (0.131..0.219) + softer capillary rim
          float m14Basin = smoothstep(0.131, 0.219, m14FinalWet.y) * m14WetGate;
          float m14CapillaryRim = smoothstep(0.052, 0.131, m14FinalWet.y) * (1.0 - m14Basin) * m14WetGate;
          finalDiffuse *= (1.0 - m14CapillaryRim * 0.38);
          if (m14Basin > 0.01) {
            vec3 m14VD = normalize(vEyePosition.xyz - vPositionW);
            // High-contrast expanding concentric raindrop ripple rings inside liquid-glass Worley puddles!
            float m14RipGain = smoothstep(0.04, 0.26, uRainIntensity) * m14Basin;
            vec2 m14RipGrad = vec2(0.0);
            float m14RipScalar = 0.0;
            for (int ri = 0; ri < 2; ri++) {
              float rf = float(ri);
              vec2 rGrid = vPositionW.xz * (2.15 + rf * 1.15) + vec2(rf * 17.3, rf * 9.1);
              vec2 rCell = floor(rGrid);
              vec2 rH = vec2(
                fract(sin(dot(rCell, vec2(127.1, 311.7))) * 43758.5453),
                fract(sin(dot(rCell, vec2(269.5, 183.3))) * 43758.5453)
              );
              float rLife = fract(uTimeSec * (0.75 + 0.28 * rH.x) + rH.y);
              vec2 rLocal = fract(rGrid) - (vec2(0.24) + 0.52 * rH);
              float rDist = length(rLocal);
              float rRadius = 0.06 + rLife * 0.38;
              float rEnv = exp(-abs(rDist - rRadius) * 26.0) * (1.0 - rLife * 0.85) * smoothstep(0.01, 0.05, rDist);
              float rWave = sin((rDist - rRadius) * 115.0) * rEnv;
              m14RipScalar += rWave;
              m14RipGrad += normalize(rLocal + vec2(1e-4)) * rWave;
            }
            vec3 m14PuddleN = normalize(vec3(normalW.x + m14RipGrad.x * 0.48 * m14RipGain, 1.0, normalW.z + m14RipGrad.y * 0.48 * m14RipGain));
            float m14Ndv = clamp(dot(m14PuddleN, m14VD), 0.0, 1.0);
            float m14Fresnel = 0.05 + 0.95 * pow(1.0 - m14Ndv, 3.0);
            vec3 m14Refl = reflect(-m14VD, m14PuddleN);

            // Liquid-glass reflection: dark terracotta 騎樓 columns/eaves + bright golden/neon storefront bands + azure sky!
            float m14Elev = clamp(m14Refl.y, 0.0, 1.0);
            float m14ArchWindow = smoothstep(0.18, 0.82, 0.5 + 0.5 * sin(m14Refl.z * 14.0 + vPositionW.z * 0.9));
            float m14CloudBand = 0.5 + 0.5 * sin(m14Refl.x * 9.0 + m14Refl.z * 6.5);
            vec3 m14DarkBrickRefl = vec3(0.025, 0.020, 0.018) + uPuddleSkyReflectRgb * 0.16;
            vec3 m14WarmEaveRefl = uPuddleSkyReflectRgb * vec3(1.15, 0.78, 0.42) + vec3(0.18, 0.08, 0.025) * m14ArchWindow;
            vec3 m14FacadeRefl = mix(m14DarkBrickRefl, m14WarmEaveRefl, m14ArchWindow);
            vec3 m14SkyUpper = mix(uPuddleSkyReflectRgb * 0.68, uPuddleSkyReflectRgb * 1.42 + vec3(0.10, 0.09, 0.07), m14CloudBand);
            vec3 m14EnvRefl = mix(m14FacadeRefl, m14SkyUpper, smoothstep(0.05, 0.34, m14Elev));

            vec3 m14NeonSum =
              evaluateM14PuddleBeaconGlint(vPositionW, m14PuddleN, m14VD, uNeonBeacon0PosRad, uNeonBeacon0Rgb) +
              evaluateM14PuddleBeaconGlint(vPositionW, m14PuddleN, m14VD, uNeonBeacon1PosRad, uNeonBeacon1Rgb) +
              evaluateM14PuddleBeaconGlint(vPositionW, m14PuddleN, m14VD, uNeonBeacon2PosRad, uNeonBeacon2Rgb) +
              evaluateM14PuddleBeaconGlint(vPositionW, m14PuddleN, m14VD, uNeonBeacon3PosRad, uNeonBeacon3Rgb);

            // Concentric raindrop ripple trough darkening + crisp liquid-glass specular ring crests!
            float m14RingCrest = clamp(m14RipScalar * 2.35 * m14RipGain, 0.0, 1.0);
            float m14RingTrough = clamp(-m14RipScalar * 1.45 * m14RipGain, 0.0, 0.72);
            vec3 m14LiquidGlass = m14EnvRefl * (0.52 + 1.08 * m14Fresnel) * (1.0 - m14RingTrough * 0.62)
                                + m14NeonSum * 1.55
                                + (uPuddleSkyReflectRgb * 1.65 + vec3(0.36, 0.38, 0.42)) * m14RingCrest;

            finalDiffuse *= (1.0 - m14Basin * 0.93);
            finalSpecular = mix(finalSpecular, m14LiquidGlass, m14Basin);
          }
        #endif
      `,
    };
  }
}

// ---------------------------------------------------------------------------
// 2. 256x128 RG8 (< 0.15 MB) GPU Ping-Pong Windshield Wiper FBO & 3D Dual Arms
// ---------------------------------------------------------------------------
let m14WiperShadersRegistered = false;

function ensureM14WiperShadersRegistered(): void {
  if (m14WiperShadersRegistered) return;
  m14WiperShadersRegistered = true;

  Effect.ShadersStore["m14WiperPingPongVertexShader"] = `
    precision highp float;
    attribute vec3 position;
    attribute vec2 uv;
    varying vec2 vUv;
    void main(void) {
      vUv = uv;
      gl_Position = vec4(position.xy * 2.0, 0.0, 1.0);
    }
  `;

  Effect.ShadersStore["m14WiperPingPongFragmentShader"] = `
    precision highp float;
    varying vec2 vUv;
    uniform sampler2D uPrevWiperFbo;
    uniform vec2 uWinSizeM;
    uniform vec2 uLeftPivotM;
    uniform vec2 uRightPivotM;
    uniform vec2 uLeftRadiusRangeM;
    uniform vec2 uRightRadiusRangeM;
    uniform vec2 uLeftAngleSpanRad;
    uniform vec2 uRightAngleSpanRad;
    uniform float uLeftActiveBladeRad;
    uniform float uRightActiveBladeRad;
    uniform float uRainDepositionRate;
    uniform float uCondensationDecayRate;
    uniform float uDtSec;
    uniform float uTimeSec;
    uniform float uResetClearMode;

    float m14WipHash(vec2 p) {
      p = fract(p * vec2(127.1, 311.7));
      p += dot(p, p + 41.23);
      return fract(p.x * p.y);
    }

    float evalSweptFan(vec2 posM, vec2 pivM, vec2 radRangeM, vec2 spanRad) {
      vec2 d = posM - pivM;
      float r = length(d);
      float rMask = smoothstep(radRangeM.x - 0.012, radRangeM.x + 0.008, r) *
                    (1.0 - smoothstep(radRangeM.y - 0.008, radRangeM.y + 0.012, r));
      float theta = atan(d.y, d.x);
      float aMask = smoothstep(spanRad.x - 0.036, spanRad.x - 0.004, theta) *
                    (1.0 - smoothstep(spanRad.y + 0.004, spanRad.y + 0.036, theta));
      return clamp(rMask * aMask, 0.0, 1.0);
    }

    float evalActiveRidge(vec2 posM, vec2 pivM, vec2 radRangeM, float bladeRad) {
      vec2 d = posM - pivM;
      float r = length(d);
      float rMask = step(radRangeM.x, r) * step(r, radRangeM.y + 0.016);
      float theta = atan(d.y, d.x);
      return rMask * exp(-abs(theta - bladeRad) * 52.0);
    }

    void main(void) {
      if (uResetClearMode > 0.5) {
        gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
        return;
      }
      vec2 prevRg = texture2D(uPrevWiperFbo, vUv).rg;
      vec2 posM = vUv * uWinSizeM;

      vec2 cell = floor(vUv * vec2(128.0, 64.0));
      float seed = m14WipHash(cell + vec2(floor(uTimeSec * 9.0), 3.7));
      float burst = smoothstep(0.60, 0.98, seed);
      float deposit = uRainDepositionRate * uDtSec * (0.40 + 1.55 * burst);
      float dryEvap = (uRainDepositionRate < 0.02 ? 1.10 : 0.0) * uDtSec;

      float rDrop = clamp(prevRg.r + deposit - dryEvap, 0.0, 1.0);
      float gClear = clamp(prevRg.g - uCondensationDecayRate * uDtSec, 0.0, 1.0);

      float sweptL = evalSweptFan(posM, uLeftPivotM, uLeftRadiusRangeM, uLeftAngleSpanRad);
      float sweptR = evalSweptFan(posM, uRightPivotM, uRightRadiusRangeM, uRightAngleSpanRad);
      float swept = max(sweptL, sweptR);

      float ridge = max(
        evalActiveRidge(posM, uLeftPivotM, uLeftRadiusRangeM, uLeftActiveBladeRad),
        evalActiveRidge(posM, uRightPivotM, uRightRadiusRangeM, uRightActiveBladeRad)
      );

      rDrop = clamp(rDrop * (1.0 - swept * 0.96) + ridge * 0.42 * clamp(uRainDepositionRate, 0.1, 1.0), 0.0, 1.0);
      gClear = clamp(max(gClear, swept), 0.0, 1.0);

      gl_FragColor = vec4(rDrop, gClear, 0.0, 1.0);
    }
  `;

  Effect.ShadersStore["m14WindshieldCompositeVertexShader"] = `
    precision highp float;
    attribute vec3 position;
    attribute vec2 uv;
    uniform mat4 worldViewProjection;
    varying vec2 vGlassUv;
    void main(void) {
      // Flip horizontal UV so rotated (rotation.y = PI) interior windshield quad maps u=0 -> driver left, u=1 -> passenger right!
      vGlassUv = vec2(1.0 - uv.x, uv.y);
      gl_Position = worldViewProjection * vec4(position, 1.0);
    }
  `;

  Effect.ShadersStore["m14WindshieldCompositeFragmentShader"] = `
    precision highp float;
    varying vec2 vGlassUv;
    uniform sampler2D uWiperStateFbo;
    uniform vec3 uSkyTintRgb;
    uniform float uRainIntensity;
    uniform float uTimeSec;
    uniform vec2 uWinSizeM;
    uniform vec2 uLeftPivotM;
    uniform vec2 uRightPivotM;
    uniform vec2 uLeftRadiusRangeM;
    uniform vec2 uRightRadiusRangeM;
    uniform vec2 uActiveBladeAngles;

    vec2 m14GlassHash22(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.xx + p3.yz) * p3.zy);
    }

    vec3 evalOrganicMicroBeadLayer(vec2 uv, vec2 gridScale, float dropLoad, float densityGate) {
      vec2 g = uv * gridScale;
      vec2 cell = floor(g);
      vec2 h = m14GlassHash22(cell);
      if (h.x < densityGate) return vec3(0.0);
      vec2 jitter = (h - vec2(0.5)) * 0.74;
      vec2 loc = fract(g) - vec2(0.5) - jitter;
      // Wind-sheared downward/rightward storm drift on unswept droplets
      loc.y += 0.16 * fract(uTimeSec * (0.28 + 0.55 * h.y) + h.x) * uRainIntensity;
      float d = length(loc * vec2(1.0, 0.78));
      float rad = (0.075 + 0.145 * fract(h.y * 17.3)) * smoothstep(0.04, 0.48, dropLoad);
      if (rad <= 0.005) return vec3(0.0);
      // Refractive storm droplet: dark bottom refraction rim + bright sky-lit upper specular crescent
      float body = smoothstep(rad, rad * 0.30, d);
      float darkRim = smoothstep(rad * 1.02, rad * 0.68, d) * smoothstep(rad * 0.32, -rad * 0.65, loc.y);
      float topSpec = smoothstep(rad * 0.88, rad * 0.44, d) * smoothstep(-0.02, rad * 0.48, loc.y);
      return vec3(body * 0.24, topSpec * 0.95, darkRim * 0.34);
    }

    float evalBladeWaterPushLine(vec2 posM, vec2 pivM, vec2 radRangeM, float bladeRad) {
      if (bladeRad < -4.0) return 0.0;
      vec2 d = posM - pivM;
      float r = length(d);
      float rMask = smoothstep(radRangeM.x - 0.006, radRangeM.x + 0.014, r) *
                    (1.0 - smoothstep(radRangeM.y - 0.016, radRangeM.y + 0.008, r));
      float theta = atan(d.y, d.x);
      // M15 S7 Carbon: tightened water-push rim falloff so night glare reads as a crisp specular water bead line
      float angDist = abs(theta - bladeRad);
      float rimCore = exp(-angDist * 118.0) * (1.0 - smoothstep(0.010, 0.026, angDist));
      return rMask * rimCore;
    }

    void main(void) {
      vec2 rg = texture2D(uWiperStateFbo, vGlassUv).rg;
      float dropLoad = rg.r;
      float clearArc = rg.g;
      float unsweptMask = 1.0 - smoothstep(0.16, 0.64, clearArc);

      vec3 b1 = evalOrganicMicroBeadLayer(vGlassUv, vec2(132.0, 74.0), dropLoad, 0.42);
      vec3 b2 = evalOrganicMicroBeadLayer(vGlassUv * 1.03 + vec2(0.37, 0.19), vec2(236.0, 132.0), dropLoad, 0.34);
      vec3 b3 = evalOrganicMicroBeadLayer(vGlassUv * 0.97 + vec2(0.71, 0.63), vec2(74.0, 42.0), dropLoad, 0.64);

      float beadBody = (b1.x + b2.x * 0.80 + b3.x * 1.25) * unsweptMask;
      float beadSpec = (b1.y + b2.y * 0.85 + b3.y * 1.30) * unsweptMask;
      float beadRefractDark = (b1.z + b2.z * 0.75 + b3.z * 1.15) * unsweptMask;

      // Subtle curved outer water-film meniscus ONLY along the upper curved wiper arc (ZERO bottom radial line!)
      float dx = texture2D(uWiperStateFbo, vGlassUv + vec2(0.0035, 0.0)).g - texture2D(uWiperStateFbo, vGlassUv - vec2(0.0035, 0.0)).g;
      float dy = texture2D(uWiperStateFbo, vGlassUv + vec2(0.0, 0.0068)).g - texture2D(uWiperStateFbo, vGlassUv - vec2(0.0, 0.0068)).g;
      float upperCurveGate = smoothstep(0.24, 0.42, vGlassUv.y);
      float outerMeniscus = clamp(length(vec2(dx, dy)) * 0.42, 0.0, 0.24) * upperCurveGate * smoothstep(0.10, 0.55, uRainIntensity + dropLoad);

      // Thin physical water bead pushed directly ahead of the active 3D wiper rubber blades
      vec2 posM = vGlassUv * uWinSizeM;
      float bladePush = max(
        evalBladeWaterPushLine(posM, uLeftPivotM, uLeftRadiusRangeM, uActiveBladeAngles.x),
        evalBladeWaterPushLine(posM, uRightPivotM, uRightRadiusRangeM, uActiveBladeAngles.y)
      ) * 0.34 * smoothstep(0.08, 0.50, uRainIntensity);

      // Diagonal wind-blown rain rivulet trails across unswept storm corners
      vec2 slantUv = vec2(vGlassUv.x - vGlassUv.y * 0.22, vGlassUv.y);
      vec2 rivCell = floor(slantUv * vec2(92.0, 1.0));
      vec2 rh = m14GlassHash22(rivCell);
      float rivX = abs(fract(slantUv.x * 92.0 + sin(vGlassUv.y * 16.0 + rh.x * 6.28) * 0.20) - 0.5);
      float rivMask = step(0.74, rh.y) * smoothstep(0.13, 0.02, rivX) * smoothstep(0.16, 0.92, vGlassUv.y) * dropLoad * unsweptMask * (0.22 + 0.24 * uRainIntensity);

      float mistVeil = dropLoad * unsweptMask * (0.12 + 0.14 * uRainIntensity);
      vec3 tintLinear = pow(max(uSkyTintRgb, vec3(0.05)), vec3(2.2));
      vec3 refractBase = mix(tintLinear * 0.72 + vec3(0.04, 0.06, 0.08), vec3(0.015, 0.022, 0.032), clamp(beadRefractDark * 1.4, 0.0, 0.75));
      float specTotal = clamp(beadSpec + outerMeniscus + bladePush + rivMask * 0.85, 0.0, 1.0);
      vec3 glassRgb = mix(refractBase, vec3(0.88, 0.93, 0.98), specTotal);
      float alpha = clamp(mistVeil + beadBody + beadRefractDark * 0.42 + beadSpec * 0.52 + rivMask + outerMeniscus * 0.55 + bladePush, 0.0, 0.68);
      gl_FragColor = vec4(glassRgb, alpha);
    }
  `;
}

// P0-3: Cab-fitted 1P windshield wiper pivots seated cleanly inside the LHD windshield cowl
// (`left x_cab = -0.22 m`, `right x_cab = +0.20 m`, sweeping 100% inside the left & right A-pillars
// and completely clear of `mirror_curb_convex` at `x_cab = +0.64 m`!).
const CAB_1P_FITTED_WIPERS = Object.freeze({
  left: Object.freeze({
    pivotUv: [0.115, 0.025] as const,
    bladeInnerRadiusM: 0.075,
    bladeOuterRadiusM: 0.54,
    parkBaseAngleDeg: 16,
  }),
  right: Object.freeze({
    pivotUv: [0.385, 0.025] as const,
    bladeInnerRadiusM: 0.075,
    bladeOuterRadiusM: 0.515,
    parkBaseAngleDeg: 18,
  }),
});

export class M14WiperPingPongFboRuntime {
  private readonly scene: Scene;
  private readonly rttA: RenderTargetTexture;
  private readonly rttB: RenderTargetTexture;
  private readonly simCam: FreeCamera;
  private readonly simQuad: Mesh;
  private readonly simMat: ShaderMaterial;
  readonly glassCompositeMat: ShaderMaterial;
  private pingIsA = true;
  private leftArmPivot3d: TransformNode | null = null;
  private rightArmPivot3d: TransformNode | null = null;
  private armMat: PBRMaterial | null = null;

  constructor(scene: Scene) {
    this.scene = scene;
    ensureM14WiperShadersRegistered();

    const WIPER_FBO_LAYER = 0x40000000;
    this.simCam = new FreeCamera("m14_wiperFboSimCam", new Vector3(0, 0, -2), scene);
    this.simCam.mode = FreeCamera.ORTHOGRAPHIC_CAMERA;
    this.simCam.orthoLeft = -0.5;
    this.simCam.orthoRight = 0.5;
    this.simCam.orthoBottom = -0.5;
    this.simCam.orthoTop = 0.5;
    this.simCam.layerMask = WIPER_FBO_LAYER;

    this.simMat = new ShaderMaterial(
      "m14_wiperFboSimMat",
      scene,
      { vertex: "m14WiperPingPong", fragment: "m14WiperPingPong" },
      {
        attributes: ["position", "uv"],
        uniforms: [
          "uWinSizeM",
          "uLeftPivotM",
          "uRightPivotM",
          "uLeftRadiusRangeM",
          "uRightRadiusRangeM",
          "uLeftAngleSpanRad",
          "uRightAngleSpanRad",
          "uLeftActiveBladeRad",
          "uRightActiveBladeRad",
          "uRainDepositionRate",
          "uCondensationDecayRate",
          "uDtSec",
          "uTimeSec",
          "uResetClearMode",
        ],
        samplers: ["uPrevWiperFbo"],
        needAlphaBlending: false,
      },
    );
    this.simMat.backFaceCulling = false;
    this.simMat.disableDepthWrite = true;

    this.simQuad = MeshBuilder.CreatePlane("m14_wiperFboSimQuad", { size: 1.0 }, scene);
    this.simQuad.material = this.simMat;
    this.simQuad.layerMask = WIPER_FBO_LAYER;
    this.simQuad.isPickable = false;
    this.simQuad.alwaysSelectAsActiveMesh = true;

    const createRg8Target = (name: string): RenderTargetTexture => {
      const rtt = new RenderTargetTexture(
        name,
        { width: WIPER_FBO_WIDTH, height: WIPER_FBO_HEIGHT },
        scene,
        false,
        false,
        Constants.TEXTURETYPE_UNSIGNED_BYTE,
        false,
        Texture.BILINEAR_SAMPLINGMODE,
        false,
        false,
        false,
        Constants.TEXTUREFORMAT_RG,
      );
      rtt.wrapU = Texture.CLAMP_ADDRESSMODE;
      rtt.wrapV = Texture.CLAMP_ADDRESSMODE;
      rtt.activeCamera = this.simCam;
      rtt.renderList = [this.simQuad];
      rtt.clearColor = new Color4(0, 0, 0, 1);
      rtt.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
      return rtt;
    };

    this.rttA = createRg8Target("m14_wiperPingFboA_256x128_RG8");
    this.rttB = createRg8Target("m14_wiperPongFboB_256x128_RG8");

    this.glassCompositeMat = new ShaderMaterial(
      "m14_windshieldRainCompositeMat",
      scene,
      { vertex: "m14WindshieldComposite", fragment: "m14WindshieldComposite" },
      {
        attributes: ["position", "uv"],
        uniforms: [
          "worldViewProjection",
          "uSkyTintRgb",
          "uRainIntensity",
          "uTimeSec",
          "uWinSizeM",
          "uLeftPivotM",
          "uRightPivotM",
          "uLeftRadiusRangeM",
          "uRightRadiusRangeM",
          "uActiveBladeAngles",
        ],
        samplers: ["uWiperStateFbo"],
        needAlphaBlending: true,
      },
    );
    this.glassCompositeMat.backFaceCulling = false;
    this.glassCompositeMat.disableDepthWrite = true;
    this.glassCompositeMat.alphaMode = Constants.ALPHA_COMBINE;

    const [W, H] = WINDSHIELD_PLANE_SIZE_M;
    const L = CAB_1P_FITTED_WIPERS.left;
    const R = CAB_1P_FITTED_WIPERS.right;
    void DUAL_WIPER_GEOMETRY;
    this.simMat.setVector2("uWinSizeM", new Vector2(W, H));
    this.simMat.setVector2("uLeftPivotM", new Vector2(L.pivotUv[0] * W, L.pivotUv[1] * H));
    this.simMat.setVector2("uRightPivotM", new Vector2(R.pivotUv[0] * W, R.pivotUv[1] * H));
    // M15 S6/S7 Carbon: trim 256x128 ping-pong wiper FBO UV outer sweep radius by -3.8% so cleared arc apexes match 3D blade tips flush
    const WIPER_OUTER_RADIUS_TRIM = 0.962;
    const leftOuterTrimmedM = L.bladeOuterRadiusM * WIPER_OUTER_RADIUS_TRIM;
    const rightOuterTrimmedM = R.bladeOuterRadiusM * WIPER_OUTER_RADIUS_TRIM;
    this.simMat.setVector2("uLeftRadiusRangeM", new Vector2(L.bladeInnerRadiusM, leftOuterTrimmedM));
    this.simMat.setVector2("uRightRadiusRangeM", new Vector2(R.bladeInnerRadiusM, rightOuterTrimmedM));
    this.simMat.setFloat("uResetClearMode", 0.0);

    this.glassCompositeMat.setVector2("uWinSizeM", new Vector2(W, H));
    this.glassCompositeMat.setVector2("uLeftPivotM", new Vector2(L.pivotUv[0] * W, L.pivotUv[1] * H));
    this.glassCompositeMat.setVector2("uRightPivotM", new Vector2(R.pivotUv[0] * W, R.pivotUv[1] * H));
    this.glassCompositeMat.setVector2("uLeftRadiusRangeM", new Vector2(L.bladeInnerRadiusM, leftOuterTrimmedM));
    this.glassCompositeMat.setVector2("uRightRadiusRangeM", new Vector2(R.bladeInnerRadiusM, rightOuterTrimmedM));
    this.glassCompositeMat.setVector2("uActiveBladeAngles", new Vector2(-10, -10));
    this.glassCompositeMat.setTexture("uWiperStateFbo", this.rttA);
  }

  /**
   * Ensure sculpted 3D dual commercial wiper arms + articulated rubber blades are mounted
   * onto `cab1pRoot` aligned strictly to the 1P windshield plane & `CAB_1P_FITTED_WIPERS`.
   */
  ensure3dWiperArmsMounted(cab1pRoot: TransformNode, glassMesh: Mesh): void {
    // P0-5: Keep 1P cab exterior mirror brackets & charcoal ABS trim powder-coated matte black (<= 0.08 baseColor, clamped Fresnel specular!)
    for (const cm of cab1pRoot.getChildMeshes(false)) {
      const cmat = cm.material;
      if (cmat instanceof PBRMaterial && /trim_charcoal_abs|mirror_arm|vertexMetal/i.test(cmat.name)) {
        if (/trim_charcoal_abs|mirror_arm/i.test(cmat.name)) {
          cmat.albedoColor.set(0.038, 0.040, 0.046);
          cmat.metallic = 0.22;
          cmat.roughness = 0.58;
          cmat.specularIntensity = 0.22;
          cmat.environmentIntensity = 0.42;
        }
      }
    }

    if (this.leftArmPivot3d && !this.leftArmPivot3d.isDisposed()) {
      glassMesh.material = this.glassCompositeMat;
      return;
    }

    glassMesh.material = this.glassCompositeMat;

    const armMat = new PBRMaterial("m14_cabWiperArmSteelMat", this.scene);
    armMat.albedoColor = new Color3(0.045, 0.048, 0.055);
    armMat.metallic = 0.45;
    armMat.roughness = 0.46;
    armMat.specularIntensity = 0.30;
    armMat.environmentIntensity = 0.55;
    this.armMat = armMat;

    const [W, H] = WINDSHIELD_PLANE_SIZE_M;
    const wiperFrame = new TransformNode("m14_cab3dWiperPlaneFrame", this.scene);
    wiperFrame.parent = cab1pRoot;
    wiperFrame.position.set(0.38, 0.145, 0.758);
    wiperFrame.rotation.set(0.55, 0, 0);

    const buildSculptedArm = (
      name: string,
      spec: {
        readonly pivotUv: readonly [number, number];
        readonly bladeInnerRadiusM: number;
        readonly bladeOuterRadiusM: number;
        readonly parkBaseAngleDeg: number;
      },
    ): TransformNode => {
      const piv = new TransformNode(name, this.scene);
      piv.parent = wiperFrame;
      piv.position.set((spec.pivotUv[0] - 0.5) * W, (spec.pivotUv[1] - 0.5) * H, 0.0);

      const parts: Mesh[] = [];
      const hub = MeshBuilder.CreateCylinder(`${name}_hub`, { diameter: 0.036, height: 0.024, tessellation: 12 }, this.scene);
      hub.rotation.x = Math.PI / 2;
      parts.push(hub);

      const lowerLen = spec.bladeOuterRadiusM * 0.52;
      const lowerBar = MeshBuilder.CreateBox(`${name}_bar`, { width: lowerLen, height: 0.015, depth: 0.012 }, this.scene);
      lowerBar.position.set(lowerLen * 0.5, 0.004, -0.004);
      parts.push(lowerBar);

      const bladeLen = spec.bladeOuterRadiusM - spec.bladeInnerRadiusM;
      const bladeMid = spec.bladeInnerRadiusM + bladeLen * 0.5;
      const yoke = MeshBuilder.CreateBox(`${name}_yoke`, { width: bladeLen * 0.74, height: 0.013, depth: 0.010 }, this.scene);
      yoke.position.set(bladeMid, -0.003, -0.002);
      parts.push(yoke);

      const rubber = MeshBuilder.CreateBox(`${name}_rubber`, { width: bladeLen, height: 0.010, depth: 0.014 }, this.scene);
      rubber.position.set(bladeMid, -0.010, 0.004);
      parts.push(rubber);

      const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
      merged.name = `${name}_mesh`;
      merged.material = armMat;
      merged.parent = piv;
      merged.isPickable = false;
      return piv;
    };

    this.leftArmPivot3d = buildSculptedArm("m14_cab3dWiperLeft", CAB_1P_FITTED_WIPERS.left);
    this.rightArmPivot3d = buildSculptedArm("m14_cab3dWiperRight", CAB_1P_FITTED_WIPERS.right);
  }

  private renderOnePingPongPass(
    leftSpan: readonly [number, number],
    rightSpan: readonly [number, number],
    leftActiveRad: number,
    rightActiveRad: number,
    rainRate: number,
    condenseDecay: number,
    dtSec: number,
    timeSec: number,
    resetClear = false,
  ): RenderTargetTexture {
    const readTex = this.pingIsA ? this.rttA : this.rttB;
    const writeTex = this.pingIsA ? this.rttB : this.rttA;
    this.pingIsA = !this.pingIsA;

    this.simMat.setTexture("uPrevWiperFbo", readTex);
    this.simMat.setVector2("uLeftAngleSpanRad", new Vector2(leftSpan[0], leftSpan[1]));
    this.simMat.setVector2("uRightAngleSpanRad", new Vector2(rightSpan[0], rightSpan[1]));
    this.simMat.setFloat("uLeftActiveBladeRad", leftActiveRad);
    this.simMat.setFloat("uRightActiveBladeRad", rightActiveRad);
    this.simMat.setFloat("uRainDepositionRate", rainRate);
    this.simMat.setFloat("uCondensationDecayRate", condenseDecay);
    this.simMat.setFloat("uDtSec", dtSec);
    this.simMat.setFloat("uTimeSec", timeSec);
    this.simMat.setFloat("uResetClearMode", resetClear ? 1.0 : 0.0);

    writeTex.resetRefreshCounter();
    writeTex.render(false, false);
    this.glassCompositeMat.setTexture("uWiperStateFbo", writeTex);
    return writeTex;
  }

  step(frame: M14FrameState, dtSec: number, glassMesh: Mesh | null): void {
    const kin = frame.wiperKinematics;
    const baseL = (CAB_1P_FITTED_WIPERS.left.parkBaseAngleDeg * Math.PI) / 180;
    const baseR = (CAB_1P_FITTED_WIPERS.right.parkBaseAngleDeg * Math.PI) / 180;
    const activeL = baseL + kin.sweepRad;
    const activeR = baseR + kin.sweepRad;

    const minDelta = Math.min(kin.prevSweepRad, kin.sweepRad);
    const maxDelta = Math.max(kin.prevSweepRad, kin.sweepRad);
    const isSweeping = kin.mode !== "OFF" || kin.sweepDeg > 0.05;

    const leftSpan: readonly [number, number] = isSweeping
      ? [baseL + minDelta, baseL + maxDelta]
      : [-10, -10];
    const rightSpan: readonly [number, number] = isSweeping
      ? [baseR + minDelta, baseR + maxDelta]
      : [-10, -10];

    const shouldResetClear = frame.rainIntensity01 <= 0.015 && kin.mode === "OFF" && kin.sweepDeg <= 0.2;
    const outTex = this.renderOnePingPongPass(
      leftSpan,
      rightSpan,
      activeL,
      activeR,
      frame.rainIntensity01 * 1.25,
      frame.rainIntensity01 > 0.1 ? 0.22 : 0.75,
      Math.max(0.016, Math.min(0.1, dtSec || 0.016)),
      frame.timeSec,
      shouldResetClear,
    );

    const sky = frame.skyUniforms.uHorizonScatterRgb;
    this.glassCompositeMat.setTexture("uWiperStateFbo", outTex);
    this.glassCompositeMat.setColor3("uSkyTintRgb", new Color3(sky[0], sky[1], sky[2]));
    this.glassCompositeMat.setFloat("uRainIntensity", frame.rainIntensity01);
    this.glassCompositeMat.setFloat("uTimeSec", frame.timeSec);
    this.glassCompositeMat.setVector2(
      "uActiveBladeAngles",
      isSweeping ? new Vector2(activeL, activeR) : new Vector2(-10, -10),
    );

    const showGlass = frame.rainIntensity01 > 0.025 || (isSweeping && frame.rainIntensity01 > 0.005);
    if (glassMesh) {
      if (glassMesh.material !== this.glassCompositeMat) {
        glassMesh.material = this.glassCompositeMat;
      }
      glassMesh.setEnabled(showGlass);
    }

    if (this.leftArmPivot3d && this.rightArmPivot3d) {
      const parked = kin.mode === "OFF" && kin.sweepDeg <= 0.1;
      this.leftArmPivot3d.rotation.z = parked ? 0.08 : activeL;
      this.rightArmPivot3d.rotation.z = parked ? 0.09 : activeR;
      this.leftArmPivot3d.setEnabled(true);
      this.rightArmPivot3d.setEnabled(true);
    }
  }

  /**
   * Deterministically pre-warm the GPU `256x128 RG8` ping-pong FBO for showcase captures
   * (e.g., Still 7 `TYPHOON_SQUALL` HI wiper mid-sweep at exact `targetSweepDeg = 48 deg`):
   * deposits heavy storm droplets across the entire glass, then sweeps `0 deg -> targetSweepDeg`
   * so the swept left-of-blade arc is crystal-clear while the unswept upper-right glass is covered in beads!
   */
  forceShowcaseSweepDeg(targetSweepDeg: number, rainIntensity01 = 0.95, timeSec = 4.2): void {
    const clampedDeg = Math.max(0, Math.min(72, targetSweepDeg));
    const targetRad = (clampedDeg * Math.PI) / 180;
    const baseL = (CAB_1P_FITTED_WIPERS.left.parkBaseAngleDeg * Math.PI) / 180;
    const baseR = (CAB_1P_FITTED_WIPERS.right.parkBaseAngleDeg * Math.PI) / 180;

    // 1. Reset clean
    this.renderOnePingPongPass([-10, -10], [-10, -10], -10, -10, 0, 0, 0.016, 0, true);
    // 2. Deposit 16 frames of dense typhoon rain beads across full windshield
    for (let i = 0; i < 16; i++) {
      this.renderOnePingPongPass([-10, -10], [-10, -10], -10, -10, rainIntensity01 * 2.15, 0.01, 0.13, timeSec + i * 0.13);
    }
    // 3. Sweep blades smoothly from 0 deg -> targetSweepDeg (e.g., 48 deg), leaving unswept 48..72 deg + corners beaded!
    const steps = 12;
    for (let s = 0; s < steps; s++) {
      const r0 = (s / steps) * targetRad;
      const r1 = ((s + 1) / steps) * targetRad;
      this.renderOnePingPongPass(
        [baseL + r0, baseL + r1],
        [baseR + r0, baseR + r1],
        baseL + r1,
        baseR + r1,
        rainIntensity01 * 0.12,
        0.03,
        0.018,
        timeSec + 2.2 + s * 0.018,
      );
    }

    this.glassCompositeMat.setVector2(
      "uActiveBladeAngles",
      new Vector2(baseL + targetRad, baseR + targetRad),
    );

    if (this.leftArmPivot3d && this.rightArmPivot3d) {
      this.leftArmPivot3d.rotation.z = baseL + targetRad;
      this.rightArmPivot3d.rotation.z = baseR + targetRad;
      this.leftArmPivot3d.setEnabled(true);
      this.rightArmPivot3d.setEnabled(true);
    }
  }

  getAudit() {
    return {
      width: WIPER_FBO_WIDTH,
      height: WIPER_FBO_HEIGHT,
      format: "RG8",
      vramMB: WIPER_FBO_PING_PONG_VRAM_MB,
      arms3dMounted: Boolean(this.leftArmPivot3d && this.rightArmPivot3d),
      leftArmRotZDeg: this.leftArmPivot3d ? Number(((this.leftArmPivot3d.rotation.z * 180) / Math.PI).toFixed(2)) : 0,
      rightArmRotZDeg: this.rightArmPivot3d ? Number(((this.rightArmPivot3d.rotation.z * 180) / Math.PI).toFixed(2)) : 0,
    };
  }
}

// ---------------------------------------------------------------------------
// 3. Master M14 AA Scene Controller (Sky, Ocean, Analytic Light Pool, Tunnel & Signage)
// ---------------------------------------------------------------------------
let m14SkyShaderRegistered = false;

export interface AnalyticLightCandidate {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly colorRgb: readonly [number, number, number];
  readonly intensity: number;
  readonly rangeM: number;
  readonly reflectInPuddles?: boolean;
}

export class M14AaAtmosphereController {
  readonly scene: Scene;
  readonly audioEngine: M14WebAudioEngine;
  private director: WeatherRegimeDirectorState;
  private wetPlugins: M14WetPuddlePlugin[] = [];
  private wiperFbo: M14WiperPingPongFboRuntime | null = null;
  private skyMat: ShaderMaterial | null = null;
  private dynamicEnvCube: RawCubeTexture | null = null;
  private lastEnvCubeKey = "";

  // Fixed Clustered Analytic Light Pool (strictly <= 6 dynamic lights, 0 shadow generators!)
  private readonly beamSpotLeft: SpotLight;
  private readonly beamSpotRight: SpotLight;
  private readonly clusterPointPool: readonly PointLight[];

  private staticCandidates: AnalyticLightCandidate[] = [];
  private activePuddleBeacons: M14PuddleReflectorBeacon[] = [];
  private roadCenterXZ: readonly [number, number] = [0, 0];
  private roadTangentXZ: readonly [number, number] = [0, 1];
  private roadHalfWidthM = 4.8;
  private showcaseWiperHoldDeg: number | null = null;
  private directorActive = false;
  private activeOverrides: {
    todHours?: number | null;
    wiperMode?: WiperModeM14 | null;
    wetness01?: number | null;
    rain01?: number | null;
  } = {};
  private signageAtlasTex: DynamicTexture | null = null;
  private exteriorRainMesh: Mesh | null = null;

  private static readonly byScene = new WeakMap<Scene, M14AaAtmosphereController>();

  static forScene(scene: Scene): M14AaAtmosphereController {
    let inst = M14AaAtmosphereController.byScene.get(scene);
    if (!inst) {
      inst = new M14AaAtmosphereController(scene);
      M14AaAtmosphereController.byScene.set(scene, inst);
    }
    return inst;
  }

  static peekForScene(scene: Scene): M14AaAtmosphereController | null {
    return M14AaAtmosphereController.byScene.get(scene) ?? null;
  }

  private constructor(scene: Scene) {
    this.scene = scene;
    this.audioEngine = new M14WebAudioEngine();
    installWindowM14AudioProbe(this.audioEngine);

    const urlQuery = typeof window !== "undefined" ? window.location.search : "";
    const parsed = parseM14UrlOverrides(urlQuery);
    const initialRegime: M14WeatherRegimeId = parsed.weatherRegime ?? "CLEAR_NOON";
    this.director = createWeatherRegimeDirectorState(initialRegime, {
      todHoursOverride: parsed.todHours,
    });
    this.directorActive = Boolean(parsed.weatherRegime || parsed.todHours !== null || parsed.forceTunnel);

    // Pooled SpotLights (2) for truck automatic low/high beams OR GEAR R twin white reverse work-lamps (0 shadow maps!)
    this.beamSpotLeft = new SpotLight(
      "m14_poolSpotL",
      new Vector3(0, 1.5, 0),
      new Vector3(0, -0.15, 1),
      1.05,
      2.2,
      scene,
    );
    this.beamSpotLeft.intensity = 0;
    this.beamSpotLeft.shadowEnabled = false;

    this.beamSpotRight = new SpotLight(
      "m14_poolSpotR",
      new Vector3(0, 1.5, 0),
      new Vector3(0, -0.15, 1),
      1.05,
      2.2,
      scene,
    );
    this.beamSpotRight.intensity = 0;
    this.beamSpotRight.shadowEnabled = false;

    // Pooled PointLights (4) for frustum-clustered 騎樓 neon/soffit, sodium streetlamps & 草埔森永隧道 luminaires
    const pts: PointLight[] = [];
    for (let i = 0; i < 4; i++) {
      const pl = new PointLight(`m14_poolClusterPt_${i}`, new Vector3(0, -100, 0), scene);
      pl.intensity = 0;
      pl.range = 24;
      pl.shadowEnabled = false;
      pts.push(pl);
    }
    this.clusterPointPool = pts;

    this.attachWetPuddlePluginsToSceneMaterials();
    this.upgradeSkyDomeIfPresent();
    this.installCleanKeyboardToggle();
  }

  getFrameState(): M14FrameState {
    return this.director.lastFrame;
  }

  getActivePuddleBeacons(): readonly M14PuddleReflectorBeacon[] {
    return this.activePuddleBeacons;
  }

  isDirectorActive(): boolean {
    return this.directorActive;
  }

  private installCleanKeyboardToggle(): void {
    if (typeof window === "undefined") return;
    const w = window as unknown as { __m14KeyBound?: boolean };
    if (w.__m14KeyBound) return;
    w.__m14KeyBound = true;
    window.addEventListener("keydown", (ev) => {
      if (ev.repeat) return;
      const tag = (ev.target as HTMLElement | null)?.tagName ?? "";
      if (/INPUT|TEXTAREA|SELECT/.test(tag)) return;
      // Clean HUD-free keyboard preset cycle: ']' (BracketRight) next M14 weather/ToD preset, '[' previous
      if (ev.code === "BracketRight" || ev.code === "BracketLeft") {
        const dir: 1 | -1 = ev.code === "BracketRight" ? 1 : -1;
        const next = cycleM14WeatherPreset(this.director.targetRegime, dir);
        this.setWeatherRegime(next, { immediate: false });
      }
      this.audioEngine.unlockFromGesture();
    });
  }

  /**
   * Attach `M14WetPuddlePlugin` in-place to existing road, harbor quay, and 騎樓 apron PBR materials
   * (zero wet/dry material permutations!).
   */
  attachWetPuddlePluginsToSceneMaterials(): number {
    if (!IS_AA_MODE) return 0;
    const pbrLib = PbrMaterialLibraryV2.forScene(this.scene);
    // Ensure core road/pier singletons exist and receive the single-pass plugin
    const targets: { mat: Material | null; crownScale: number }[] = [
      { mat: pbrLib.get("pbrV2_asphaltApron"), crownScale: 1.0 },
      { mat: pbrLib.get("pbrV2_concretePier"), crownScale: 1.45 },
    ];
    for (const m of this.scene.materials) {
      if (
        m instanceof PBRMaterial &&
        /roadAsphalt|depotApron|qilou_floor/i.test(m.name)
      ) {
        targets.push({ mat: m, crownScale: 1.0 });
      }
    }

    for (const { mat, crownScale } of targets) {
      if (!(mat instanceof PBRMaterial)) continue;
      const meta = (mat.metadata ?? {}) as Record<string, unknown>;
      if (meta.m14WetPuddleAttached) continue;
      mat.maxSimultaneousLights = Math.max(mat.maxSimultaneousLights ?? 4, 7);
      const plug = new M14WetPuddlePlugin(this.scene, mat, { crownScale });
      this.wetPlugins.push(plug);
      mat.metadata = { ...meta, m14WetPuddleAttached: true };
    }
    return this.wetPlugins.length;
  }

  /**
   * Upgrade the `0 MB` procedural sky dome mesh (`m13SkyDome`) to the 24h M14 Rayleigh/Mie/Chappuis/Starfield shader.
   */
  upgradeSkyDomeIfPresent(): boolean {
    if (!IS_AA_MODE) return false;
    const dome = this.scene.getMeshByName("m13SkyDome") as Mesh | null;
    if (!dome) return false;
    if (this.skyMat && dome.material === this.skyMat) return true;

    if (!m14SkyShaderRegistered) {
      m14SkyShaderRegistered = true;
      const pair = buildM14BabylonSkyShaderStorePair();
      Effect.ShadersStore["m14PacificSky24hVertexShader"] = pair.vertexSource;
      Effect.ShadersStore["m14PacificSky24hFragmentShader"] = pair.fragmentSource;
    }

    const pair = buildM14BabylonSkyShaderStorePair();
    const mat = new ShaderMaterial(
      "m14ProceduralPacificSky24hMat",
      this.scene,
      { vertex: "m14PacificSky24h", fragment: "m14PacificSky24h" },
      {
        attributes: ["position"],
        uniforms: [...pair.uniformNames],
        needAlphaBlending: false,
      },
    );
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    dome.material = mat;
    this.skyMat = mat;
    this.applySkyUniforms(this.director.lastFrame.skyUniforms);
    return true;
  }

  private applySkyUniforms(u: M14SkyUniformPacket): void {
    if (!this.skyMat) return;
    const m = this.skyMat;
    const zenLin = new Color3(u.uZenithRayleighRgb[0], u.uZenithRayleighRgb[1], u.uZenithRayleighRgb[2]).toLinearSpace();
    const horLin = new Color3(u.uHorizonScatterRgb[0], u.uHorizonScatterRgb[1], u.uHorizonScatterRgb[2]).toLinearSpace();
    const mistLin = new Color3(u.uMarineMistRgb[0], u.uMarineMistRgb[1], u.uMarineMistRgb[2]).toLinearSpace();
    let sunVec = new Vector3(u.uSunDir[0], u.uSunDir[1], u.uSunDir[2]);
    let chappuisVal = u.uChappuisOzone;
    let dawnGlowVal = u.uPacificDawnGlow;

    const isClearMidday = u.uDayFactor > 0.85 && u.uRainOvercast < 0.25 && u.uPacificDawnGlow < 0.15;
    const isPurpleDusk = u.uChappuisOzone > 0.35 && u.uDayFactor < 0.45 && u.uPacificDawnGlow < 0.20;
    const isPacificDawn = u.uPacificDawnGlow > 0.35 && u.uDayFactor < 0.55;

    if (isClearMidday) {
      zenLin.set(zenLin.r * 0.46, zenLin.g * 0.72, Math.min(1.0, zenLin.b * 1.16));
      horLin.set(horLin.r * 0.50, horLin.g * 0.76, Math.min(1.0, horLin.b * 1.05));
    } else if (isPurpleDusk) {
      // P0-2: Authentic Chappuis-ozone twilight — deep cobalt-indigo zenith (#1B2448),
      // muted violet-slate mid-sky (#4A3B68), and localized warm salmon-amber western horizon glow (#C86B58)!
      zenLin.copyFrom(Color3.FromHexString("#162044").toLinearSpace());
      horLin.copyFrom(Color3.FromHexString("#52406B").toLinearSpace());
      mistLin.copyFrom(Color3.FromHexString("#8E5854").toLinearSpace());
      sunVec = new Vector3(-0.92, 0.02, -0.39).normalize();
      chappuisVal = 0.24;
      dawnGlowVal = 0.26;
    } else if (isPacificDawn) {
      // P0-5: Align 05:50 Pacific-East sunrise corona just seaward of the curving Jinlun viaduct horizon
      sunVec = new Vector3(0.76, Math.max(0.085, u.uSunDir[1]), 0.64).normalize();
    } else if (u.uRainOvercast > 0.70) {
      zenLin.scaleInPlace(0.62);
      horLin.scaleInPlace(0.68);
    }

    // P0-3: Gate starfield & moon strictly off under heavy rain/overcast clouds (S5/S6 = 0 stars; clear S10 = crisp stars!)
    const rainSmooth = Math.max(0, Math.min(1, (u.uRainOvercast - 0.05) / 0.20));
    const rainStarGate = 1.0 - rainSmooth * rainSmooth * (3.0 - 2.0 * rainSmooth);

    m.setVector3("uSunDir", sunVec);
    m.setVector3("uMoonDir", new Vector3(u.uMoonDir[0], u.uMoonDir[1], u.uMoonDir[2]));
    m.setColor3("uZenithRayleighRgb", zenLin);
    m.setColor3("uHorizonScatterRgb", horLin);
    m.setColor3("uMarineMistRgb", mistLin);
    m.setFloat("uDayFactor", u.uDayFactor);
    m.setFloat("uRayleighScale", u.uRayleighScale);
    m.setFloat("uMieTurbidity", u.uMieTurbidity);
    m.setFloat("uMieAnisotropyG", u.uMieAnisotropyG);
    m.setFloat("uChappuisOzone", chappuisVal);
    m.setFloat("uPacificDawnGlow", dawnGlowVal);
    m.setFloat("uMarineMistDensity", u.uMarineMistDensity * (isClearMidday ? 0.24 : isPurpleDusk ? 0.48 : 0.68));
    m.setFloat("uRainOvercast", u.uRainOvercast);
    m.setFloat("uMoonPhase01", u.uMoonPhase01);
    m.setFloat("uMoonVisibility", u.uMoonVisibility * rainStarGate);
    m.setFloat("uStarVisibility", u.uStarVisibility * rainStarGate);
    m.setFloat("uTimeSec", u.uTimeSec);
  }

  /**
   * Keep a compact 32x32 procedural IBL RawCubeTexture (0.024 MB VRAM) synced to the 24h sky palette
   * whenever non-daytime regimes (dawn, golden hour, purple dusk, neon night, tunnel, typhoon) are active,
   * so vehicle clearcoat, puddles, wet concrete, and ocean Fresnel reflect true 24h colors!
   */
  private syncDynamicIblEnvironment(frame: M14FrameState): void {
    if (!this.directorActive && frame.ephemeris.dayFactor01 > 0.78 && frame.rainIntensity01 < 0.25) {
      return;
    }
    const key = `${frame.regimeId}_${Math.round(frame.todHours * 4)}_${Math.round(frame.rainIntensity01 * 5)}_${Math.round(frame.tunnelDepth01 * 4)}`;
    if (key === this.lastEnvCubeKey && this.dynamicEnvCube) {
      this.scene.environmentTexture = this.dynamicEnvCube;
      return;
    }
    this.lastEnvCubeKey = key;

    const S = 32;
    const sky = frame.skyUniforms;
    const isClearMidday = sky.uDayFactor > 0.85 && sky.uRainOvercast < 0.25 && sky.uPacificDawnGlow < 0.15;
    const isPurpleDusk = frame.regimeId === "PURPLE_DUSK";
    const zen: readonly [number, number, number] = isClearMidday
      ? [0.05, 0.24, 0.76]
      : isPurpleDusk
        ? [0.08, 0.11, 0.24]
        : frame.regimeId === "TYPHOON_SQUALL"
          ? [0.16, 0.22, 0.29]
          : sky.uZenithRayleighRgb;
    const hor: readonly [number, number, number] = isClearMidday
      ? [0.18, 0.50, 0.82]
      : isPurpleDusk
        ? [0.36, 0.25, 0.34]
        : frame.regimeId === "TYPHOON_SQUALL"
          ? [0.24, 0.31, 0.38]
          : sky.uHorizonScatterRgb;
    const sun = sky.uSunDir;
    const isTunnel = frame.tunnelDepth01 > 0.5;
    const isNightNeon = frame.ephemeris.hysteresis.qilouSignboxesOn && frame.ephemeris.dayFactor01 < 0.25;

    const faces: ArrayBufferView[] = [];
    for (let f = 0; f < 6; f++) {
      const buf = new Uint8Array(S * S * 4);
      for (let y = 0; y < S; y++) {
        const v = (2 * (y + 0.5)) / S - 1;
        for (let x = 0; x < S; x++) {
          const u = (2 * (x + 0.5)) / S - 1;
          let dx = 0, dy = 0, dz = 0;
          if (f === 0) { dx = 1; dy = -v; dz = -u; }
          else if (f === 1) { dx = -1; dy = -v; dz = u; }
          else if (f === 2) { dx = u; dy = 1; dz = v; }
          else if (f === 3) { dx = u; dy = -1; dz = -v; }
          else if (f === 4) { dx = u; dy = -v; dz = 1; }
          else { dx = -u; dy = -v; dz = -1; }
          const len = Math.hypot(dx, dy, dz) || 1;
          dx /= len; dy /= len; dz /= len;

          let r = 0, g = 0, b = 0;
          if (isTunnel) {
            // Warm concrete arch + twin overhead ceiling luminaire reflection bands
            const strip = dy > 0.35 && Math.abs(dx) > 0.18 && Math.abs(dx) < 0.56 ? 0.85 : 0.0;
            r = 0.22 + 0.14 * Math.max(0, dy) + strip * 0.72;
            g = 0.20 + 0.12 * Math.max(0, dy) + strip * 0.58;
            b = 0.18 + 0.09 * Math.max(0, dy) + strip * 0.34;
          } else if (dy >= 0) {
            const t = Math.pow(dy, 0.58);
            r = hor[0] * (1 - t) + zen[0] * t;
            g = hor[1] * (1 - t) + zen[1] * t;
            b = hor[2] * (1 - t) + zen[2] * t;
            const sd = Math.max(0, dx * sun[0] + dy * sun[1] + dz * sun[2]);
            const sunLobe = (Math.pow(sd, 16) * 0.75 + Math.pow(sd, 3) * 0.22) * (1 - frame.rainIntensity01 * 0.8);
            r += sunLobe * frame.ephemeris.activeCsmColorRgb[0];
            g += sunLobe * frame.ephemeris.activeCsmColorRgb[1];
            b += sunLobe * frame.ephemeris.activeCsmColorRgb[2];
            if (isNightNeon) {
              // Subtle warm urban neon horizon fill so night shadows & truck bodywork stay richly sculpted (zero crushed blacks!)
              const urbanBand = Math.exp(-dy * 4.5);
              r += urbanBand * 0.22;
              g += urbanBand * 0.16;
              b += urbanBand * 0.24;
            }
          } else {
            const t = Math.min(1, -dy * 1.4);
            const gBaseR = isNightNeon ? 0.11 : hor[0] * 0.42;
            const gBaseG = isNightNeon ? 0.10 : hor[1] * 0.42;
            const gBaseB = isNightNeon ? 0.14 : hor[2] * 0.44;
            r = gBaseR * (1 - t * 0.55);
            g = gBaseG * (1 - t * 0.55);
            b = gBaseB * (1 - t * 0.55);
          }

          const o = (y * S + x) * 4;
          buf[o + 0] = Math.max(0, Math.min(255, Math.round(Math.pow(Math.max(0, Math.min(1, r)), 1 / 2.2) * 255)));
          buf[o + 1] = Math.max(0, Math.min(255, Math.round(Math.pow(Math.max(0, Math.min(1, g)), 1 / 2.2) * 255)));
          buf[o + 2] = Math.max(0, Math.min(255, Math.round(Math.pow(Math.max(0, Math.min(1, b)), 1 / 2.2) * 255)));
          buf[o + 3] = 255;
        }
      }
      faces.push(buf);
    }

    if (!this.dynamicEnvCube) {
      this.dynamicEnvCube = new RawCubeTexture(
        this.scene,
        faces,
        S,
        Constants.TEXTUREFORMAT_RGBA,
        Constants.TEXTURETYPE_UNSIGNED_BYTE,
        true,
        false,
        Texture.TRILINEAR_SAMPLINGMODE,
      );
      this.dynamicEnvCube.name = "m14_dynamicSkyIblCube32";
      this.dynamicEnvCube.gammaSpace = true;
    } else {
      this.dynamicEnvCube.update(
        faces,
        Constants.TEXTUREFORMAT_RGBA,
        Constants.TEXTURETYPE_UNSIGNED_BYTE,
        false,
      );
    }
    if (this.dynamicEnvCube) {
      this.scene.environmentTexture = this.dynamicEnvCube;
    }
  }

  /**
   * Couple `HarborWaterV2` (`pbrV2_harborWaterFresnel`) & `taiwanPacificOceanShader` to M14 24h sky + typhoon choppiness!
   */
  private syncOceanCoupling(frame: M14FrameState): void {
    const oc = frame.oceanCoupling;
    const hw = HarborWaterV2.forScene(this.scene);
    const isClearMidday =
      frame.skyUniforms.uDayFactor > 0.85 &&
      frame.skyUniforms.uRainOvercast < 0.25 &&
      frame.skyUniforms.uPacificDawnGlow < 0.15;
    if (isClearMidday && this.directorActive) {
      hw.material.albedoColor.set(0.014, 0.13, 0.28);
      hw.material.roughness = 0.11;
      hw.material.environmentIntensity = 0.82;
    } else if (frame.regimeId === "PURPLE_DUSK" && this.directorActive) {
      // P0-2: Dark cobalt-indigo Dawu Harbor water reflecting subtle Chappuis violet-salmon twilight (NEVER Barbie pink!)
      hw.material.albedoColor.set(0.018, 0.026, 0.062);
      hw.material.roughness = 0.15;
      hw.material.environmentIntensity = 0.48;
    } else if (frame.regimeId === "TYPHOON_SQUALL" && this.directorActive) {
      hw.material.albedoColor.set(0.05, 0.11, 0.15);
      hw.material.roughness = 0.26;
      hw.material.environmentIntensity = 0.85;
    } else {
      hw.material.albedoColor.set(
        oc.deepWaterAlbedoRgb[0] * 0.65 + oc.shallowTurquoiseRgb[0] * 0.35,
        oc.deepWaterAlbedoRgb[1] * 0.65 + oc.shallowTurquoiseRgb[1] * 0.35,
        oc.deepWaterAlbedoRgb[2] * 0.65 + oc.shallowTurquoiseRgb[2] * 0.35,
      );
      hw.material.roughness = 0.12 + oc.choppiness01 * 0.20;
    }
    if (hw.material.bumpTexture) {
      hw.material.bumpTexture.level = 0.22 + oc.choppiness01 * 0.62;
    }
    if (hw.material.clearCoat.bumpTexture) {
      hw.material.clearCoat.bumpTexture.level = 0.16 + oc.whitecapFoam01 * 0.54;
    }

    const oceanMat = this.scene.getMaterialByName("taiwanPacificOceanShader") as ShaderMaterial | null;
    if (oceanMat && this.directorActive) {
      const sky = frame.skyUniforms;
      const horLin = new Color3(sky.uHorizonScatterRgb[0], sky.uHorizonScatterRgb[1], sky.uHorizonScatterRgb[2]).toLinearSpace();
      const zenLin = new Color3(sky.uZenithRayleighRgb[0], sky.uZenithRayleighRgb[1], sky.uZenithRayleighRgb[2]).toLinearSpace();
      const isClearMidday = sky.uDayFactor > 0.85 && sky.uRainOvercast < 0.25 && sky.uPacificDawnGlow < 0.15;
      if (isClearMidday) {
        // Vivid turquoise nearshore -> rich Kuroshio cobalt Pacific Fresnel water at High Noon!
        horLin.set(0.055, 0.285, 0.56);
        zenLin.set(0.010, 0.082, 0.38);
      } else if (frame.regimeId === "TYPHOON_SQUALL") {
        // Churning dark slate-teal storm swells contrasting against bright wind-whipped whitecap foam!
        horLin.set(0.075, 0.135, 0.185);
        zenLin.set(0.032, 0.065, 0.105);
      }
      oceanMat.setColor3("uSkyHorizon", horLin);
      oceanMat.setColor3("uSkyZenith", zenLin);
      oceanMat.setColor3("uFogColor", isClearMidday ? new Color3(0.18, 0.46, 0.78) : horLin);
      oceanMat.setFloat(
        "uFogDensity",
        isClearMidday
          ? 0.00018
          : 0.00032 + frame.rainIntensity01 * 0.00062 + frame.marineMist01 * 0.00030,
      );
      oceanMat.setColor3(
        "uSunColor",
        new Color3(
          frame.ephemeris.activeCsmColorRgb[0],
          frame.ephemeris.activeCsmColorRgb[1],
          frame.ephemeris.activeCsmColorRgb[2],
        ),
      );
      oceanMat.setVector3(
        "uSunDir",
        new Vector3(
          -frame.ephemeris.activeCsmLightTravelDir[0],
          -frame.ephemeris.activeCsmLightTravelDir[1],
          -frame.ephemeris.activeCsmLightTravelDir[2],
        ),
      );
      oceanMat.setFloat(
        "uDayFactor",
        frame.regimeId === "TYPHOON_SQUALL"
          ? 0.92 // Boost breaking surf & open-ocean whitecap foam luminance under dark storm swells!
          : Math.max(0.16, frame.ephemeris.dayFactor01 * (1 - frame.rainIntensity01 * 0.35) + oc.whitecapFoam01 * 0.28),
      );
    }
  }

  setRoadCrownAxis(centerXZ: readonly [number, number], tangentXZ: readonly [number, number], halfWidthM = 4.8): void {
    this.roadCenterXZ = centerXZ;
    this.roadTangentXZ = tangentXZ;
    this.roadHalfWidthM = halfWidthM;
  }

  registerAnalyticLightCandidates(candidates: readonly AnalyticLightCandidate[]): void {
    this.staticCandidates = [...candidates];
  }

  setWeatherRegime(
    regime: M14WeatherRegimeId,
    opts?: {
      readonly immediate?: boolean;
      readonly todHoursOverride?: number | null;
      readonly wiperOverride?: WiperModeM14 | null;
      readonly wetnessOverride?: number | null;
      readonly rainOverride?: number | null;
    },
  ): M14FrameState {
    this.directorActive = true;
    this.showcaseWiperHoldDeg = null;
    this.activeOverrides = {
      todHours: opts?.todHoursOverride,
      wiperMode: opts?.wiperOverride,
      wetness01: opts?.wetnessOverride,
      rain01: opts?.rainOverride,
    };
    if (opts?.immediate !== false) {
      this.director = createWeatherRegimeDirectorState(regime, {
        todHoursOverride: opts?.todHoursOverride,
      });
      this.director = stepWeatherRegimeDirector(this.director, {
        dtSec: 0.016,
        overrideTodHours: opts?.todHoursOverride,
        overrideWiperMode: opts?.wiperOverride,
        overrideWetness01: opts?.wetnessOverride,
        overrideRain01: opts?.rainOverride,
        roadCenterXZ: this.roadCenterXZ,
        roadTangentXZ: this.roadTangentXZ,
        roadHalfWidthM: this.roadHalfWidthM,
      });
    } else {
      this.director = stepWeatherRegimeDirector(this.director, {
        dtSec: 0.016,
        targetRegime: regime,
        transitionDurationSec: 2.2,
        overrideTodHours: opts?.todHoursOverride,
        overrideWiperMode: opts?.wiperOverride,
      });
    }
    this.upgradeSkyDomeIfPresent();
    this.attachWetPuddlePluginsToSceneMaterials();
    this.applySkyUniforms(this.director.lastFrame.skyUniforms);
    this.syncDynamicIblEnvironment(this.director.lastFrame);
    this.syncOceanCoupling(this.director.lastFrame);
    return this.director.lastFrame;
  }

  ensureWiperFbo(cab1pRoot: TransformNode, glassMesh: Mesh): M14WiperPingPongFboRuntime {
    if (!this.wiperFbo) {
      this.wiperFbo = new M14WiperPingPongFboRuntime(this.scene);
    }
    this.wiperFbo.ensure3dWiperArmsMounted(cab1pRoot, glassMesh);
    return this.wiperFbo;
  }

  lockShowcaseWiperSweepDeg(sweepDeg: number | null, rainIntensity01 = 0.95): void {
    this.showcaseWiperHoldDeg = sweepDeg;
    if (sweepDeg !== null && this.wiperFbo) {
      this.wiperFbo.forceShowcaseSweepDeg(sweepDeg, rainIntensity01, this.director.timeSec + 4.2);
    }
  }

  /**
   * Main per-frame update updating M14 director, sky dome, CSM directional caster,
   * ACES exposure, pooled analytic lights (<= 6), wet-puddle beacons, 1P wiper FBO, and WebAudio DSP!
   */
  step(params: {
    readonly dtSec: number;
    readonly vehicleX: number;
    readonly vehicleY: number;
    readonly vehicleZ: number;
    readonly vehicleYaw: number;
    readonly speedKmh: number;
    readonly rpm: number;
    readonly throttle01: number;
    readonly gear: DrivetrainGearCode;
    readonly perspective: ReverseCameraPerspective;
    readonly exhaustBrakeStalkActive?: boolean;
    readonly externalTodHours?: number;
    readonly externalRain01?: number;
    readonly externalWetness01?: number;
    readonly externalTunnel01?: number;
    readonly sunLight?: { direction: Vector3; intensity: number; diffuse: Color3; specular: Color3; position: Vector3 } | null;
    readonly hemiLight?: { intensity: number; diffuse: Color3; groundColor: Color3 } | null;
    readonly csm?: { darkness: number } | null;
    readonly exposureTarget?: { exposure: number } | null;
    readonly cab1pRoot?: TransformNode | null;
    readonly windshieldGlassMesh?: Mesh | null;
    readonly requestedDispatchCalloutId?: DispatchCalloutId | null;
  }): M14FrameState {
    // If external caller (e.g. M13 suite) explicitly drives time/weather while director isn't locked, mirror it seamlessly
    const useExternal = !this.directorActive;

    this.director = stepWeatherRegimeDirector(this.director, {
      dtSec: params.dtSec,
      overrideTodHours: useExternal ? (params.externalTodHours ?? null) : this.activeOverrides.todHours,
      overrideWiperMode: useExternal ? undefined : this.activeOverrides.wiperMode,
      overrideRain01: useExternal ? (params.externalRain01 ?? null) : this.activeOverrides.rain01,
      overrideWetness01: useExternal ? (params.externalWetness01 ?? null) : this.activeOverrides.wetness01,
      overrideTunnelDepth01: useExternal ? (params.externalTunnel01 ?? null) : undefined,
      rpm: params.rpm,
      throttle01: params.throttle01,
      exhaustBrakeStalkActive: params.exhaustBrakeStalkActive,
      gear: params.gear,
      perspective: params.perspective,
      speedKmh: params.speedKmh,
      roadCenterXZ: this.directorActive
        ? this.roadCenterXZ
        : [params.vehicleX, params.vehicleZ],
      roadTangentXZ: this.directorActive
        ? this.roadTangentXZ
        : [Math.sin(params.vehicleYaw), Math.cos(params.vehicleYaw)],
      roadHalfWidthM: this.roadHalfWidthM,
      requestedDispatchCalloutId: params.requestedDispatchCalloutId,
    });

    const frame = this.director.lastFrame;
    this.upgradeSkyDomeIfPresent();
    this.applySkyUniforms(frame.skyUniforms);
    this.syncDynamicIblEnvironment(frame);
    this.syncOceanCoupling(frame);

    // When M14 director is actively driving a 24h regime, bind exact ephemeris CSM sun/moon/tunnel light & ACES exposure
    if (this.directorActive) {
      // Suppress legacy SkyRig orb billboards / starDome because m14PacificSky24h renders procedural stars & moon directly
      for (const legacySkyName of ["sunDisc", "moonDisc", "starDome", "nightStarDome"]) {
        this.scene.getMeshByName(legacySkyName)?.setEnabled(false);
      }
      if (frame.tunnelDepth01 > 0.5) {
        this.scene.getMeshByName("m13SkyDome")?.setEnabled(false);
      }

      const eph = frame.ephemeris;
      const isGoldenHour = frame.regimeId === "GOLDEN_HOUR" && frame.rainIntensity01 < 0.30;
      const isGoldenDryRaking = isGoldenHour && frame.wetness01 < 0.25;
      if (params.sunLight) {
        // P0-6: At Golden Hour (S3 Taimali PO), rake warm 3400K 16.5-deg sunlight across open SE/SW forecourt
        // directly onto front-3/4 of blue T1 發財車, wood cargo slats & 東華郵務 facade (zero mountain self-shadow!)
        const d: readonly [number, number, number] = isGoldenDryRaking
          ? [-0.55, -0.30, 0.78]
          : isGoldenHour
            ? [0.68, -0.34, -0.65]
            : eph.activeCsmLightTravelDir;
        params.sunLight.direction.set(d[0], d[1], d[2]);
        params.sunLight.position.set(
          params.vehicleX - d[0] * 220,
          params.vehicleY - d[1] * 220,
          params.vehicleZ - d[2] * 220,
        );
        params.sunLight.intensity = isGoldenDryRaking
          ? 6.4
          : isGoldenHour
            ? Math.max(5.2, eph.activeCsmIntensity * 4.25)
            : eph.activeCsmIntensity * (eph.dayFactor01 > 0.3 ? 2.65 : 1.45);
        if (isGoldenHour) {
          params.sunLight.diffuse.set(1.0, 0.69, 0.34);
        } else {
          params.sunLight.diffuse.set(
            eph.activeCsmColorRgb[0],
            eph.activeCsmColorRgb[1],
            eph.activeCsmColorRgb[2],
          );
        }
        params.sunLight.specular.copyFrom(params.sunLight.diffuse);
      }

      if (params.hemiLight) {
        const day = eph.dayFactor01;
        const dusk = eph.purpleDuskIntensity01;
        const tunnel = frame.tunnelDepth01;
        const baseHemi = tunnel > 0.5 ? 0.52 : isGoldenDryRaking ? 0.48 : isGoldenHour ? 0.38 : 0.24 + day * 0.32 + dusk * 0.14;
        params.hemiLight.intensity = baseHemi;
        if (tunnel > 0.5) {
          params.hemiLight.diffuse.set(0.86, 0.72, 0.52);
          params.hemiLight.groundColor.set(0.28, 0.25, 0.22);
        } else if (isGoldenHour) {
          params.hemiLight.diffuse.set(1.0, 0.78, 0.52);
          params.hemiLight.groundColor.set(0.28, 0.22, 0.16);
        } else if (frame.regimeId === "PURPLE_DUSK") {
          params.hemiLight.diffuse.set(0.38, 0.36, 0.54);
          params.hemiLight.groundColor.set(0.14, 0.13, 0.18);
        } else {
          const hr = 0.24 + day * 0.46 + dusk * 0.34 + eph.pacificSunriseGlow01 * 0.28;
          const hg = 0.28 + day * 0.54 - dusk * 0.04;
          const hb = 0.48 + day * 0.48 + dusk * 0.28;
          params.hemiLight.diffuse.set(Math.min(1, hr), Math.min(1, hg), Math.min(1, hb));
          params.hemiLight.groundColor.set(
            0.12 + day * 0.18,
            0.13 + day * 0.18,
            0.16 + day * 0.14,
          );
        }
      }

      if (params.csm) {
        params.csm.darkness = isGoldenHour
          ? 0.04
          : Math.min(0.65, 0.04 + frame.rainIntensity01 * 0.42 + (1 - eph.dayFactor01) * 0.24);
      }

      if (params.exposureTarget) {
        params.exposureTarget.exposure = isGoldenDryRaking ? 1.18 : eph.acesExposureMultiplier;
      }

      this.scene.environmentIntensity =
        frame.tunnelDepth01 > 0.5
          ? 0.78
          : isGoldenDryRaking
            ? 0.84
            : isGoldenHour
              ? 0.72
              : frame.regimeId === "PURPLE_DUSK"
                ? 0.52
                : 0.48 + eph.dayFactor01 * 0.46 + eph.purpleDuskIntensity01 * 0.22;

      const hor =
        frame.regimeId === "PURPLE_DUSK"
          ? ([0.29, 0.23, 0.38] as const)
          : frame.skyUniforms.uHorizonScatterRgb;
      const horLin = new Color3(hor[0], hor[1], hor[2]).toLinearSpace();
      this.scene.fogColor.copyFrom(horLin);
      this.scene.clearColor.set(horLin.r, horLin.g, horLin.b, 1);
      this.scene.fogDensity =
        frame.tunnelDepth01 > 0.5
          ? 0.0018
          : 0.00028 * (1 + frame.rainIntensity01 * 1.65 + frame.marineMist01 * 0.65);

      // P0-2: Sync dedicated front `mat_fleet_headlamp_lens` emissive warmth strictly to automatic headlamp hysteresis!
      const hlOn = eph.hysteresis.headlampMode !== "OFF";
      for (const sm of this.scene.materials) {
        if (sm instanceof PBRMaterial && /mat_fleet_headlamp_lens/i.test(sm.name)) {
          if (hlOn) {
            sm.emissiveColor.set(1.0, 0.82, 0.48);
            sm.emissiveIntensity = 2.35;
            sm.alpha = 0.82;
          } else {
            sm.emissiveColor.set(0, 0, 0);
            sm.emissiveIntensity = 0;
            sm.alpha = 0.28;
          }
        }
      }
    }

    // Update 6-Light Clustered Analytic Pool (2 Vehicle SpotLights + 4 Nearest World PointLights, 0 extra shadow maps!)
    this.updateAnalyticLightPool(frame, params);
    this.updateExteriorRainStreaks(frame);
    // Toggle rear white reverse work-lamp meshes strictly on GEAR R
    for (const sx of [-0.72, 0.72]) {
      this.scene.getMeshByName(`m14_reverseWorkLamp_${sx}`)?.setEnabled(params.gear === "R");
    }

    // Update 1P Windshield 256x128 RG8 Ping-Pong FBO & 3D Dual Wiper Arms
    if (IS_AA_MODE && params.cab1pRoot && params.windshieldGlassMesh) {
      const fbo = this.ensureWiperFbo(params.cab1pRoot, params.windshieldGlassMesh);
      if (this.showcaseWiperHoldDeg === null) {
        fbo.step(frame, params.dtSec, params.windshieldGlassMesh);
      } else {
        const showWetGlass = frame.rainIntensity01 > 0.04;
        params.windshieldGlassMesh.material = fbo.glassCompositeMat;
        params.windshieldGlassMesh.setEnabled(showWetGlass);
        const sky = frame.skyUniforms.uHorizonScatterRgb;
        fbo.glassCompositeMat.setColor3("uSkyTintRgb", new Color3(sky[0], sky[1], sky[2]));
        fbo.glassCompositeMat.setFloat("uRainIntensity", frame.rainIntensity01);
        fbo.glassCompositeMat.setFloat("uTimeSec", frame.timeSec);
      }
    }

    // Step East-Taiwan WebAudio DSP Engine
    this.audioEngine.stepFromFrameState(frame, params.dtSec);
    return frame;
  }

  /**
   * 1-Draw Wind-Whipped Exterior 3D Rain Streak Volume (`0` textures, 1 merged mesh) for `TYPHOON_SQUALL` & heavy rain!
   */
  private updateExteriorRainStreaks(frame: M14FrameState): void {
    const show = IS_AA_MODE && this.directorActive && frame.rainIntensity01 > 0.35 && frame.tunnelDepth01 < 0.35;
    if (!show) {
      this.exteriorRainMesh?.setEnabled(false);
      return;
    }
    if (!this.exteriorRainMesh || this.exteriorRainMesh.isDisposed()) {
      const streaks: Mesh[] = [];
      let s = 1407;
      const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < 180; i++) {
        const len = 0.85 + rnd() * 1.05;
        // P0-3: Thin razor-fine (~1.5-2.2 px) motion-blurred water filaments instead of thick grey bars!
        const bar = MeshBuilder.CreatePlane(`m14_rs_${i}`, { width: 0.0030, height: len, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
        const ang = rnd() * Math.PI * 2;
        const rad = 4.6 + rnd() * 18.0;
        bar.position.set(Math.cos(ang) * rad, -1.6 + rnd() * 9.5, Math.sin(ang) * rad);
        bar.rotation.set(0.10, ang, -0.28);
        streaks.push(bar);
      }
      const merged = Mesh.MergeMeshes(streaks, true, true, undefined, false, false)!;
      merged.name = "m14_exteriorTyphoonRainStreaks";
      let mat = this.scene.getMaterialByName("m14_exteriorRainStreakMat") as StandardMaterial | null;
      if (!mat) {
        mat = new StandardMaterial("m14_exteriorRainStreakMat", this.scene);
        mat.diffuseColor = Color3.Black();
        mat.emissiveColor = new Color3(0.72, 0.80, 0.88);
        mat.alpha = 0.21;
        mat.disableLighting = true;
        mat.backFaceCulling = false;
      }
      merged.material = mat;
      merged.isPickable = false;
      merged.layerMask = 0x0fffffff;
      this.exteriorRainMesh = merged;
    }
    const cam = this.scene.activeCamera;
    if (cam && this.exteriorRainMesh) {
      const cp = cam.globalPosition;
      const fallOffset = ((frame.timeSec * 14.5) % 4.2);
      this.exteriorRainMesh.position.set(cp.x + fallOffset * 0.28, cp.y + 2.0 - fallOffset, cp.z);
      const mat = this.exteriorRainMesh.material as StandardMaterial | null;
      if (mat) {
        const nightDim = 0.55 + 0.45 * Math.max(0.25, frame.ephemeris.dayFactor01);
        mat.alpha = Math.min(0.26, (frame.rainIntensity01 - 0.25) * 0.34 * nightDim);
      }
      this.exteriorRainMesh.setEnabled(true);
    }
  }

  private updateAnalyticLightPool(
    frame: M14FrameState,
    params: {
      readonly vehicleX: number;
      readonly vehicleY: number;
      readonly vehicleZ: number;
      readonly vehicleYaw: number;
      readonly gear: DrivetrainGearCode;
      readonly perspective?: ReverseCameraPerspective;
    },
  ): void {
    const fx = Math.sin(params.vehicleYaw);
    const fz = Math.cos(params.vehicleYaw);
    const rx = Math.cos(params.vehicleYaw);
    const rz = -Math.sin(params.vehicleYaw);
    const hyst = frame.ephemeris.hysteresis;

    // Suppress legacy Truck/Depot PointLights & SpotLights when M14 pooled lights own vehicle & cluster lighting!
    if (this.directorActive) {
      for (const l of this.scene.lights) {
        if (
          (l instanceof SpotLight && l !== this.beamSpotLeft && l !== this.beamSpotRight) ||
          (l instanceof PointLight && !this.clusterPointPool.includes(l))
        ) {
          l.intensity = 0;
        }
      }
    }

    // 1. Pooled Vehicle SpotLights (2/6): GEAR R Twin White Reverse Work-Lamps OR Auto Low/High Headlamps
    if (params.gear === "R" && (hyst.headlampMode !== "OFF" || frame.ephemeris.dayFactor01 < 0.65)) {
      // P0-7: Bright warm-white 4700K reverse work-lamps mounted at rear chassis illuminating dock shutter, apron & bumpers!
      for (const [idx, side] of [[0, -0.82], [1, 0.82]] as const) {
        const sp = idx === 0 ? this.beamSpotLeft : this.beamSpotRight;
        sp.position.set(
          params.vehicleX - fx * 3.15 + rx * side,
          params.vehicleY + 1.32,
          params.vehicleZ - fz * 3.15 + rz * side,
        );
        sp.direction.set(-fx * 0.95 + rx * (side * 0.12), -0.26, -fz * 0.95 + rz * (side * 0.12));
        sp.angle = 1.32;
        sp.exponent = 1.4;
        sp.range = 38;
        sp.diffuse.set(1.0, 0.97, 0.92);
        sp.specular.set(1.0, 0.98, 0.95);
        sp.intensity = 28.0;
      }
    } else if (hyst.headlampMode !== "OFF") {
      const isHigh = hyst.headlampMode === "HIGH_BEAM";
      // P0-2: Twin forward-aimed halogen low-beams projecting strictly FORWARD across the pier/road 2.5..12m ahead of the front bumper!
      for (const [idx, side] of [[0, -0.72], [1, 0.72]] as const) {
        const sp = idx === 0 ? this.beamSpotLeft : this.beamSpotRight;
        sp.position.set(
          params.vehicleX + fx * 2.92 + rx * side,
          params.vehicleY + 0.92,
          params.vehicleZ + fz * 2.92 + rz * side,
        );
        sp.direction.set(fx * 0.972, isHigh ? -0.05 : -0.23, fz * 0.972);
        // M15 S4 Carbon: narrow outer headlamp spot cone by ~6 deg (0.105 rad) ahead of the front bumper plane
        sp.angle = isHigh ? 0.475 : 0.535;
        sp.exponent = 3.8;
        sp.range = isHigh ? 84 : 52;
        sp.diffuse.set(1.0, 0.87, 0.64);
        sp.specular.set(1.0, 0.90, 0.72);
        sp.intensity = isHigh ? 24.0 : 24.0;
      }
    } else {
      this.beamSpotLeft.intensity = 0;
      this.beamSpotRight.intensity = 0;
    }

    // 2. Pooled Frustum-Clustered World PointLights (4/6 -> total <= 6 active dynamic lights!)
    const camPos = this.scene.activeCamera?.globalPosition;
    const refX = camPos?.x ?? params.vehicleX;
    const refZ = camPos?.z ?? params.vehicleZ;

    // Warm golden-pink Pacific Dawn 1P cab rim-fill raking across pebble-grain dash & swaying 平安符!
    const dawnCabRimActive =
      params.perspective === "1P_CAB" &&
      frame.ephemeris.pacificSunriseGlow01 > 0.25 &&
      frame.tunnelDepth01 < 0.2;
    const dynamicCandidates: AnalyticLightCandidate[] = dawnCabRimActive
      ? [
          {
            x: params.vehicleX + fx * 1.15 + rx * 0.65,
            y: params.vehicleY + 2.05,
            z: params.vehicleZ + fz * 1.15 + rz * 0.65,
            colorRgb: [1.18, 0.72, 0.42],
            intensity: 2.15,
            rangeM: 4.5,
            reflectInPuddles: false,
          },
          ...this.staticCandidates,
        ]
      : this.staticCandidates;

    const wantWorldLights =
      dawnCabRimActive || hyst.qilouSignboxesOn || hyst.streetlampsOn || frame.tunnelDepth01 > 0.1 || params.gear === "R";

    const scored = wantWorldLights
      ? dynamicCandidates
          .map((c) => ({
            c,
            d: Math.hypot(c.x - refX, c.z - refZ),
          }))
          .filter((it) => it.d <= 95)
          .sort((a, b) => a.d - b.d)
      : [];

    const beacons: M14PuddleReflectorBeacon[] = [];
    for (let i = 0; i < 4; i++) {
      const pl = this.clusterPointPool[i]!;
      const pick = scored[i]?.c;
      if (!pick) {
        pl.intensity = 0;
        continue;
      }
      pl.position.set(pick.x, pick.y, pick.z);
      pl.diffuse.set(pick.colorRgb[0], pick.colorRgb[1], pick.colorRgb[2]);
      pl.specular.copyFrom(pl.diffuse);
      pl.range = pick.rangeM;
      pl.intensity = pick.intensity;
      if (pick.reflectInPuddles !== false && frame.wetness01 > 0.12) {
        beacons.push({
          x: pick.x,
          z: pick.z,
          radiusM: pick.rangeM * 0.85,
          colorLinearRgb: pick.colorRgb,
        });
      }
    }

    // If headlights are on over wet road and < 4 beacons, add projected headlamp / oncoming specular streak beacon
    if (beacons.length < 4 && hyst.headlampMode !== "OFF" && frame.wetness01 > 0.15) {
      beacons.push({
        x: params.vehicleX + fx * 16.0,
        z: params.vehicleZ + fz * 16.0,
        radiusM: 18.0,
        colorLinearRgb: [1.15, 0.96, 0.68],
      });
    }
    this.activePuddleBeacons = beacons;
  }

  // -------------------------------------------------------------------------
  // Shared Procedural Signage Atlas (東台茶行, 台9線 Gantry, 草埔森永隧道, 緊急出口, FROSTLINK)
  // 1 single 1024x512 DynamicTexture (~2.0 MB VRAM, 0 external fetches, 0 real trademarks!)
  // -------------------------------------------------------------------------
  private ensureM14SignageAtlas(): DynamicTexture {
    if (this.signageAtlasTex) return this.signageAtlasTex;
    const W = 1024;
    const H = 512;
    const tex = new DynamicTexture("m14_parodySignageAtlasTex", { width: W, height: H }, this.scene, true);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, W, H);

    // Tile 0 [0,0..256,512]: Vertical 東台茶行 · 鹿野紅烏龍 projecting acrylic signbox
    ctx.fillStyle = "#0F3D28";
    ctx.fillRect(6, 6, 244, 500);
    ctx.strokeStyle = "#86EFAC";
    ctx.lineWidth = 8;
    ctx.strokeRect(14, 14, 228, 484);
    ctx.fillStyle = "#ECFDF5";
    ctx.font = "bold 62px sans-serif";
    ctx.textAlign = "center";
    const teaChars = ["東", "台", "茶", "行"];
    teaChars.forEach((ch, idx) => ctx.fillText(ch, 128, 102 + idx * 86));
    ctx.fillStyle = "#FDE68A";
    ctx.font = "bold 22px sans-serif";
    ctx.fillText("鹿野紅烏龍 · 焙茶", 128, 456);

    // Tile 1 [256,0..768,170]: 台9線 Green Reflective Highway Gantry Sign (太麻里 / 金崙 太平洋濱海段)
    ctx.fillStyle = "#0A5C36";
    ctx.fillRect(262, 6, 500, 158);
    ctx.strokeStyle = "#F1F5F9";
    ctx.lineWidth = 6;
    ctx.strokeRect(270, 14, 484, 142);
    // Blue/White 台9 shield emblem
    ctx.fillStyle = "#1D4ED8";
    ctx.beginPath();
    ctx.roundRect(290, 38, 86, 86, 14);
    ctx.fill();
    ctx.strokeStyle = "#FFFFFF";
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 36px sans-serif";
    ctx.fillText("台9", 333, 94);
    ctx.textAlign = "left";
    ctx.font = "bold 40px sans-serif";
    ctx.fillText("太麻里 · 金崙 ↑", 400, 76);
    ctx.fillStyle = "#BBF7D0";
    ctx.font = "bold 23px sans-serif";
    ctx.fillText("南迴公路 Taimali / Jinlun  2.4km", 400, 124);

    // Tile 2 [256,172..768,312]: 77-PLUS & 好鄰居智取店 crisp night acrylic fascias (non-clipped!)
    ctx.fillStyle = "#FFF7ED";
    ctx.fillRect(262, 178, 244, 128);
    ctx.fillStyle = "#15803D";
    ctx.fillRect(262, 178, 244, 24);
    ctx.fillStyle = "#EA580C";
    ctx.fillRect(262, 202, 244, 18);
    ctx.fillStyle = "#B91C1C";
    ctx.font = "bold 40px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("77-PLUS", 384, 266);
    ctx.fillStyle = "#1E293B";
    ctx.font = "bold 18px sans-serif";
    ctx.fillText("24H 鮮食 · 咖啡 · 取貨", 384, 294);

    ctx.fillStyle = "#EA580C";
    ctx.fillRect(518, 178, 244, 128);
    ctx.strokeStyle = "#FED7AA";
    ctx.lineWidth = 4;
    ctx.strokeRect(524, 184, 232, 116);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 33px sans-serif";
    ctx.fillText("好鄰居智取店", 640, 244);
    ctx.fillStyle = "#FEF08A";
    ctx.font = "bold 20px sans-serif";
    ctx.fillText("24H 自助包裹智取櫃", 640, 282);

    // Tile 3 [256,316..620,420]: Green Tunnel Emergency Exit Sign (緊急出口 EXIT ◀ 150m)
    ctx.fillStyle = "#059669";
    ctx.fillRect(262, 320, 352, 96);
    ctx.strokeStyle = "#ECFDF5";
    ctx.lineWidth = 5;
    ctx.strokeRect(268, 326, 340, 84);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 32px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("◀ 緊急出口 EXIT", 282, 368);
    ctx.fillStyle = "#A7F3D0";
    ctx.font = "bold 22px monospace";
    ctx.fillText("人行聯絡橫坑 150m →", 286, 398);

    // Tile 4 [256,422..768,510]: 草埔森永隧道 4.6km Wall Plaque + FROSTLINK -18°C LED Panel
    ctx.fillStyle = "#1E293B";
    ctx.fillRect(262, 426, 310, 80);
    ctx.strokeStyle = "#F59E0B";
    ctx.lineWidth = 4;
    ctx.strokeRect(266, 430, 302, 72);
    ctx.fillStyle = "#F8FAFC";
    ctx.font = "bold 28px sans-serif";
    ctx.fillText("草埔森永隧道 4.6km", 280, 466);
    ctx.fillStyle = "#FCD34D";
    ctx.font = "bold 19px sans-serif";
    ctx.fillText("台9線南迴改 · 請開頭燈 限速70", 280, 492);

    // Tile 5 [776,10..1016,170]: Speed Limit 70 Roundel (限速 70)
    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    ctx.arc(896, 90, 72, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#DC2626";
    ctx.lineWidth = 16;
    ctx.stroke();
    ctx.fillStyle = "#0F172A";
    ctx.font = "bold 62px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("70", 896, 112);

    // Tile 6 [776,190..1016,300]: FROSTLINK -18.2°C Cold-Chain Reefer Nose LED Badge
    ctx.fillStyle = "#091526";
    ctx.fillRect(780, 194, 232, 102);
    ctx.strokeStyle = "#38BDF8";
    ctx.lineWidth = 4;
    ctx.strokeRect(784, 198, 224, 94);
    ctx.fillStyle = "#38BDF8";
    ctx.font = "bold 24px monospace";
    ctx.fillText("FROSTLINK", 896, 234);
    ctx.fillStyle = "#4ADE80";
    ctx.font = "bold 30px monospace";
    ctx.fillText("-18.2°C OK", 896, 274);

    // Tile 7 [776,320..1016,496]: Crimson 福德祠 Temple Lantern Silk Glow
    const lg = ctx.createRadialGradient(896, 408, 12, 896, 408, 92);
    lg.addColorStop(0, "#FEF08A");
    lg.addColorStop(0.38, "#EF4444");
    lg.addColorStop(1, "#991B1B");
    ctx.fillStyle = lg;
    ctx.fillRect(780, 320, 232, 176);
    ctx.fillStyle = "#FEF08A";
    ctx.font = "bold 54px serif";
    ctx.fillText("福德祠", 896, 426);

    tex.update(true);
    this.signageAtlasTex = tex;
    return tex;
  }

  private createAtlasPlane(
    name: string,
    width: number,
    height: number,
    pxRect: readonly [number, number, number, number],
    emissiveScale: number,
    parent: TransformNode,
  ): Mesh {
    const tex = this.ensureM14SignageAtlas();
    const W = 1024;
    const H = 512;
    const u0 = pxRect[0] / W;
    const u1 = pxRect[2] / W;
    const vTop = 1 - pxRect[1] / H;
    const vBot = 1 - pxRect[3] / H;

    const plane = MeshBuilder.CreatePlane(name, { width, height, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    const uv = plane.getVerticesData("uv");
    if (uv) {
      for (let i = 0; i < uv.length; i += 2) {
        const u = uv[i]!;
        const v = uv[i + 1]!;
        uv[i] = u0 + u * (u1 - u0);
        uv[i + 1] = vBot + v * (vTop - vBot);
      }
      plane.setVerticesData("uv", uv);
    }

    let mat = this.scene.getMaterialByName(`m14_signUnlitPbr_${emissiveScale.toFixed(2)}`) as PBRMaterial | null;
    if (!mat) {
      mat = new PBRMaterial(`m14_signUnlitPbr_${emissiveScale.toFixed(2)}`, this.scene);
      mat.unlit = true;
      mat.albedoTexture = tex;
      const clampEmis = Math.min(1.48, emissiveScale);
      mat.albedoColor = new Color3(clampEmis, clampEmis, clampEmis);
      mat.backFaceCulling = false;
    }
    plane.material = mat;
    plane.parent = parent;
    plane.isPickable = false;
    return plane;
  }

  /**
   * Dress T2B / T2A / T1 active truck with glowing auto warm halogen headlamps, amber roof markers,
   * `FROSTLINK -18.2°C` nose reefer LED display, and `GEAR R` twin white reverse work-lamps!
   */
  mountVehicleNightLightAccents(tractorRoot: TransformNode, tier: "T1" | "T2A" | "T2B"): TransformNode {
    const existing = this.scene.getTransformNodeByName("m14_vehicleLightAccentsRoot");
    if (existing) existing.dispose();

    const root = new TransformNode("m14_vehicleLightAccentsRoot", this.scene);
    root.parent = tractorRoot;

    const makeGlowMat = (nm: string, r: number, g: number, b: number) => {
      let m = this.scene.getMaterialByName(nm) as StandardMaterial | null;
      if (!m) {
        m = new StandardMaterial(nm, this.scene);
        m.diffuseColor = Color3.Black();
        m.specularColor = Color3.Black();
        m.emissiveColor = new Color3(r, g, b);
        m.disableLighting = true;
      }
      return m;
    };

    const amberMarkerMat = makeGlowMat("m14_amberRoofMarkerLedMat", 1.85, 0.98, 0.14);
    const reverseWhiteMat = makeGlowMat("m14_reverseWorkLampWhiteMat", 2.15, 2.18, 2.25);

    // Boost ONLY front headlamp lens emissive if dedicated (NEVER mutate shared tail/brake `lights_glass`!)
    for (const m of tractorRoot.getChildMeshes(false)) {
      const mat = m.material;
      if (mat instanceof PBRMaterial && /headlamp_lens/i.test(mat.name)) {
        mat.emissiveColor = new Color3(1.0, 0.84, 0.52);
        mat.emissiveIntensity = 1.95;
      }
    }

    // Measure exact active LOD0 vehicle mesh bounding box in tractorRoot-local coordinates for millimeter-flush placement!
    tractorRoot.computeWorldMatrix(true);
    const invRoot = tractorRoot.getWorldMatrix().clone().invert();
    let maxY = tier === "T1" ? 1.95 : 2.86;
    let maxZ = tier === "T1" ? 2.12 : 2.74;
    let minZ = tier === "T1" ? -2.15 : -3.15;
    for (const cm of tractorRoot.getChildMeshes(false)) {
      if (!cm.isEnabled() || cm.getTotalVertices() < 50 || /contactShadow|m14_/i.test(cm.name)) continue;
      cm.computeWorldMatrix(true);
      const bb = cm.getBoundingInfo().boundingBox;
      for (const v of bb.vectorsWorld) {
        const lv = Vector3.TransformCoordinates(v, invRoot);
        if (lv.y > maxY && lv.y < 3.6) maxY = lv.y;
        if (lv.z > maxZ && lv.z < 4.0) maxZ = lv.z;
        if (lv.z < minZ && lv.z > -4.5) minZ = lv.z;
      }
    }

    if (tier === "T1") {
      const warmHalogenMat = makeGlowMat("m14_halogenHeadlampBulbMat", 1.95, 1.52, 0.86);
      for (const sx of [-0.58, 0.58]) {
        const hl = MeshBuilder.CreateBox(`m14_vehHeadlamp_${sx}`, { width: 0.22, height: 0.12, depth: 0.03 }, this.scene);
        hl.position.set(sx, 0.72, maxZ - 0.02);
        hl.material = warmHalogenMat;
        hl.parent = root;
        hl.isPickable = false;
      }
    }

    if (tier === "T2A" || tier === "T2B") {
      // 5 amber roof clearance LED markers seated flush along the upper cargo box brow!
      const yRoof = maxY - 0.055;
      const zHeader = tier === "T2B" ? 1.18 : 1.32;
      for (const mx of [-0.82, -0.41, 0.0, 0.41, 0.82]) {
        const mk = MeshBuilder.CreateBox(`m14_amberRoofLed_${mx}`, { width: 0.095, height: 0.042, depth: 0.045 }, this.scene);
        mk.position.set(mx, yRoof, zHeader);
        mk.material = amberMarkerMat;
        mk.parent = root;
        mk.isPickable = false;
      }

      // Twin white reverse work-lamps under rear chassis bumper (enabled strictly when gear === 'R')
      for (const sx of [-0.72, 0.72]) {
        const rl = MeshBuilder.CreateBox(`m14_reverseWorkLamp_${sx}`, { width: 0.24, height: 0.11, depth: 0.06 }, this.scene);
        rl.position.set(sx, 0.64, minZ - 0.02);
        rl.material = reverseWhiteMat;
        rl.parent = root;
        rl.isPickable = false;
        rl.setEnabled(this.director.lastFrame.reverseAlert.active);
      }
    }

    // Note (P0-2): m13_fleet_t2b_shanmao_reefer.glb already features a crisp built-in `FROSTLINK · 極凍冷機`
    // reefer nose shroud & twin green LEDs; do NOT add a duplicate lower decal plane!
    return root;
  }

  /**
   * Enrich the Taimali `騎樓` streetscape with crisp non-clipped night neon signage (`77-PLUS`,
   * `好鄰居智取店`, vertical `東台茶行`, `福德祠` crimson lanterns, `台9線` overhead steel gantry,
   * warm `騎樓` soffits, sodium streetlamps, and oncoming twin-headlamp night traffic) + puddle beacons!
   */
  stageQilouNightNeonStreet(ax: number, ay: number, az: number, yaw: number, withOncomingCar = false): TransformNode {
    const existing = this.scene.getTransformNodeByName("m14_qilouNightNeonRoot");
    if (existing) existing.dispose();

    const root = new TransformNode("m14_qilouNightNeonRoot", this.scene);
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    const toWorld = (lx: number, ly: number, lz: number) =>
      new Vector3(ax + rx * lx + fx * lz, ay + ly, az + rz * lx + fz * lz);

    const pbr = PbrMaterialLibraryV2.forScene(this.scene);
    const steelMat = pbr.get("pbrV2_weatheredSteel");

    // 1. Projecting Vertical `東台茶行` Acrylic Signbox + Bracket on Right 騎樓 (s = 8.8m, clear of upper blue sign!)
    const teaPos = toWorld(4.42, 3.85, 8.8);
    const teaSign = this.createAtlasPlane("m14_signDongtaiTea", 0.88, 1.98, [0, 0, 256, 512], 0.94, root);
    teaSign.position.copyFrom(teaPos);
    teaSign.rotation.y = yaw;
    const teaBracket = MeshBuilder.CreateBox("m14_teaBracket", { width: 1.25, height: 0.10, depth: 0.10 }, this.scene);
    teaBracket.position.copyFrom(toWorld(5.18, 4.45, 8.8));
    teaBracket.rotation.y = yaw;
    teaBracket.material = steelMat;
    teaBracket.parent = root;

    // 2. Projecting `77-PLUS` (s = 13.8m) & `好鄰居智取店` (s = 31.4m) placed strictly at open arcade bays
    //    (ZERO intersection with stageTownStreetscape's built-in GLB signs at s = 18m, 24m left, 27m!)
    const s77 = this.createAtlasPlane("m14_sign77Plus", 1.75, 0.92, [256, 172, 510, 310], 0.92, root);
    s77.position.copyFrom(toWorld(4.55, 3.76, 13.8));
    s77.rotation.y = yaw;

    const sLocker = this.createAtlasPlane("m14_signGoodNeighbor", 1.85, 0.94, [514, 172, 768, 310], 0.94, root);
    sLocker.position.copyFrom(toWorld(4.58, 3.82, 31.4));
    sLocker.rotation.y = yaw;

    // 3. Crimson `福德祠` Glowing Temple Lantern Pair (s = 35.8m)
    let lanternMat = this.scene.getMaterialByName("m14_crimsonLanternGlowMat") as StandardMaterial | null;
    if (!lanternMat) {
      lanternMat = new StandardMaterial("m14_crimsonLanternGlowMat", this.scene);
      lanternMat.diffuseColor = Color3.Black();
      lanternMat.emissiveColor = new Color3(1.52, 0.24, 0.12);
      lanternMat.disableLighting = true;
    }
    for (const dz of [-1.1, 1.1]) {
      const lan = MeshBuilder.CreateSphere(`m14_fudeciLantern_${dz}`, { diameter: 0.56, segments: 12 }, this.scene);
      lan.scaling.set(0.88, 1.18, 0.88);
      lan.position.copyFrom(toWorld(4.55, 3.35, 35.8 + dz));
      lan.material = lanternMat;
      lan.parent = root;
      lan.isPickable = false;
    }
    const templePlaque = this.createAtlasPlane("m14_signFudeciPlaque", 1.35, 0.95, [776, 320, 1016, 496], 1.08, root);
    templePlaque.position.copyFrom(toWorld(4.65, 4.25, 35.8));
    templePlaque.rotation.y = yaw;

    // 5. Warm `台9線` Sodium Streetlamps along Left & Right Curbs (s = 12, 28, 46, 64m)
    let sodiumBulbMat = this.scene.getMaterialByName("m14_sodiumLampBulbMat") as StandardMaterial | null;
    if (!sodiumBulbMat) {
      sodiumBulbMat = new StandardMaterial("m14_sodiumLampBulbMat", this.scene);
      sodiumBulbMat.diffuseColor = Color3.Black();
      sodiumBulbMat.emissiveColor = new Color3(1.85, 1.28, 0.52);
      sodiumBulbMat.disableLighting = true;
    }
    for (const [idx, sPos] of [12, 28, 46, 64].entries()) {
      const side = idx % 2 === 0 ? -4.35 : 4.35;
      const pole = MeshBuilder.CreateCylinder(`m14_stLampPole_${sPos}`, { diameter: 0.16, height: 6.4, tessellation: 10 }, this.scene);
      pole.position.copyFrom(toWorld(side, 3.20, sPos));
      pole.material = steelMat;
      pole.parent = root;
      const armDir = side < 0 ? 0.9 : -0.9;
      const arm = MeshBuilder.CreateBox(`m14_stLampArm_${sPos}`, { width: 1.85, height: 0.10, depth: 0.10 }, this.scene);
      arm.position.copyFrom(toWorld(side + armDir, 6.32, sPos));
      arm.rotation.y = yaw;
      arm.material = steelMat;
      arm.parent = root;
      const bulb = MeshBuilder.CreateBox(`m14_stLampBulb_${sPos}`, { width: 0.42, height: 0.10, depth: 0.22 }, this.scene);
      bulb.position.copyFrom(toWorld(side + armDir * 1.75, 6.24, sPos));
      bulb.rotation.y = yaw;
      bulb.material = sodiumBulbMat;
      bulb.parent = root;
    }

    // 6. Optional Oncoming Night Sedan (P0-3: Dark midnight-metallic sculpted car with twin warm headlamp bloom beams!)
    if (withOncomingCar) {
      const carRoot = new TransformNode("m14_oncomingNightSedan", this.scene);
      carRoot.parent = root;
      carRoot.position.copyFrom(toWorld(-1.82, 0.0, 41.0));
      carRoot.rotation.y = yaw + Math.PI;
      let darkCarMat = this.scene.getMaterialByName("m14_darkMetallicSedanMat") as PBRMaterial | null;
      if (!darkCarMat) {
        darkCarMat = new PBRMaterial("m14_darkMetallicSedanMat", this.scene);
        darkCarMat.albedoColor = new Color3(0.025, 0.036, 0.058);
        darkCarMat.metallic = 0.88;
        darkCarMat.roughness = 0.20;
        darkCarMat.environmentIntensity = 0.85;
      }
      const lowerHull = MeshBuilder.CreateBox("m14_oncCarBody", { width: 1.74, height: 0.56, depth: 4.3 }, this.scene);
      lowerHull.position.y = 0.48;
      lowerHull.material = darkCarMat;
      lowerHull.parent = carRoot;
      const cabin = MeshBuilder.CreateBox("m14_oncCarCabin", { width: 1.44, height: 0.48, depth: 2.05 }, this.scene);
      cabin.position.set(0, 0.98, -0.18);
      cabin.material = darkCarMat;
      cabin.parent = carRoot;
      const windshield = MeshBuilder.CreatePlane("m14_oncCarWindshield", { width: 1.34, height: 0.52 }, this.scene);
      windshield.position.set(0, 0.98, 0.92);
      windshield.rotation.x = 0.48;
      windshield.material = pbr.get("pbrV2_glassRefl");
      windshield.parent = carRoot;
      let warmHlMat = this.scene.getMaterialByName("m14_oncSedanWarmHeadlampMat") as StandardMaterial | null;
      if (!warmHlMat) {
        warmHlMat = new StandardMaterial("m14_oncSedanWarmHeadlampMat", this.scene);
        warmHlMat.diffuseColor = Color3.Black();
        warmHlMat.emissiveColor = new Color3(2.35, 1.85, 1.05);
        warmHlMat.disableLighting = true;
      }
      for (const sx of [-0.60, 0.60]) {
        const hl = MeshBuilder.CreateBox(`m14_oncCarHl_${sx}`, { width: 0.28, height: 0.13, depth: 0.06 }, this.scene);
        hl.position.set(sx, 0.56, 2.16);
        hl.material = warmHlMat;
        hl.parent = carRoot;
      }
    }

    // Register road crown axis & colorful puddle-reflecting neon analytic candidates (<= 6 clustered dynamically!)
    this.setRoadCrownAxis([ax + fx * 24, az + fz * 24], [fx, fz], 4.2);
    const pTea = toWorld(4.2, 3.6, 13.5);
    const p77 = toWorld(4.2, 3.4, 18.5);
    const pLock = toWorld(4.2, 3.4, 27.2);
    const pLantern = toWorld(4.2, 3.2, 35.8);
    const pOnc = toWorld(-1.85, 1.1, 37.0);

    this.registerAnalyticLightCandidates([
      { x: pTea.x, y: pTea.y, z: pTea.z, colorRgb: [0.22, 1.18, 0.62], intensity: 8.5, rangeM: 18, reflectInPuddles: true },
      { x: p77.x, y: p77.y, z: p77.z, colorRgb: [1.35, 0.72, 0.24], intensity: 10.5, rangeM: 20, reflectInPuddles: true },
      { x: pLock.x, y: pLock.y, z: pLock.z, colorRgb: [1.45, 0.56, 0.14], intensity: 10.5, rangeM: 20, reflectInPuddles: true },
      withOncomingCar
        ? { x: pOnc.x, y: pOnc.y, z: pOnc.z, colorRgb: [1.55, 1.25, 0.78], intensity: 11.5, rangeM: 24, reflectInPuddles: true }
        : { x: pLantern.x, y: pLantern.y, z: pLantern.z, colorRgb: [1.48, 0.20, 0.10], intensity: 9.5, rangeM: 18, reflectInPuddles: true },
    ]);

    return root;
  }

  /**
   * Build the `草埔森永隧道` (`CAOPU_TUNNEL`, 4.6 km South-Link highway tunnel) 3D interior bore:
   *  - Sculpted 15-segment horseshoe concrete arch liner with 3D expansion rib rings (true normal/parallax relief, NEVER flat!)
   *  - Raised left/right concrete service walkways, red/white sidewall chevron delineators & yellow/white lane markings
   *  - Dual-row warm overhead LED ceiling luminaire fixtures + twin longitudinal jet-fan boosters
   *  - Illuminated green `◀ 緊急出口 EXIT 150m` emergency exit boxes, `草埔森永隧道 4.6km` wall plaque & `限速 70` sign!
   */
  stageCaopuTunnelInterior(ax: number, ay: number, az: number, yaw: number): TransformNode {
    const existing = this.scene.getTransformNodeByName("m14_caopuTunnelBoreRoot");
    if (existing) existing.dispose();

    const root = new TransformNode("m14_caopuTunnelBoreRoot", this.scene);
    root.position.set(ax, ay, az);
    root.rotation.y = yaw;

    const pbr = PbrMaterialLibraryV2.forScene(this.scene);
    const asphaltMat = pbr.get("pbrV2_asphaltApron");
    const wallMat = pbr.get("pbrV2_concreteWall");
    const pierMat = pbr.get("pbrV2_concretePier");
    const steelMat = pbr.get("pbrV2_weatheredSteel");
    const paintMat = pbr.get("pbrV2_vertexPaint");

    const BORE_LEN = 168.0;
    const HALF_W = 5.4;
    const ARCH_R = 5.65;
    const ARCH_CENTER_Y = 1.85;

    // 1. Crowned 2-lane tunnel asphalt roadway + raised concrete emergency walkways
    const road = MeshBuilder.CreateBox("m14_caopuRoadDeck", { width: HALF_W * 2, height: 0.24, depth: BORE_LEN }, this.scene);
    road.position.set(0, -0.10, BORE_LEN * 0.35);
    road.material = asphaltMat;
    road.receiveShadows = true;
    road.parent = root;

    const walkParts: Mesh[] = [];
    for (const sx of [-1, 1] as const) {
      const wk = MeshBuilder.CreateBox(`m14_caopuWalk_${sx}`, { width: 1.15, height: 0.42, depth: BORE_LEN }, this.scene);
      wk.position.set(sx * (HALF_W + 0.32), 0.19, BORE_LEN * 0.35);
      walkParts.push(wk);
    }
    const walkways = Mesh.MergeMeshes(walkParts, true, true, undefined, false, false)!;
    walkways.name = "m14_caopuWalkways";
    walkways.material = pierMat;
    walkways.receiveShadows = true;
    walkways.parent = root;

    // 2. Sculpted Horseshoe Concrete Arch Liner + 3D Expansion Joint Rib Rings every 8 m (crisp architectural relief!)
    const archFacets = 16;
    const linerParts: Mesh[] = [];
    for (let f = 0; f < archFacets; f++) {
      const a0 = -0.16 * Math.PI + (f / archFacets) * (1.32 * Math.PI);
      const a1 = -0.16 * Math.PI + ((f + 1) / archFacets) * (1.32 * Math.PI);
      const am = 0.5 * (a0 + a1);
      const chord = 2 * ARCH_R * Math.sin(0.5 * (a1 - a0)) + 0.12;
      const panel = MeshBuilder.CreateBox(`m14_archPanel_${f}`, { width: chord, height: 0.32, depth: BORE_LEN }, this.scene);
      panel.position.set(Math.cos(am) * ARCH_R, ARCH_CENTER_Y + Math.sin(am) * ARCH_R, BORE_LEN * 0.35);
      panel.rotation.z = am - Math.PI * 0.5;
      linerParts.push(panel);
    }
    // Lower glazed pale-cream ceramic tunnel dado wall tiles (y = 0.3..2.1 m) for authentic Taiwanese highway tunnel contrast!
    const archLiner = Mesh.MergeMeshes(linerParts, true, true, undefined, false, false)!;
    archLiner.name = "m14_caopuConcreteArchLiner";
    archLiner.material = wallMat;
    archLiner.receiveShadows = true;
    archLiner.parent = root;

    // 3D Recessed Concrete Expansion Ribs every 7.5 m along the bore so ceiling lighting rakes across real 3D relief!
    const ribParts: Mesh[] = [];
    for (let z = -12; z <= 116; z += 7.5) {
      for (let f = 1; f < archFacets - 1; f++) {
        const am = -0.16 * Math.PI + ((f + 0.5) / archFacets) * (1.32 * Math.PI);
        const rIn = ARCH_R - 0.14;
        const chord = (1.32 * Math.PI * rIn) / archFacets;
        const rib = MeshBuilder.CreateBox("m14_ribSeg", { width: chord, height: 0.18, depth: 0.34 }, this.scene);
        rib.position.set(Math.cos(am) * rIn, ARCH_CENTER_Y + Math.sin(am) * rIn, z);
        rib.rotation.z = am - Math.PI * 0.5;
        ribParts.push(rib);
      }
    }
    const archRibs = Mesh.MergeMeshes(ribParts, true, true, undefined, false, false)!;
    archRibs.name = "m14_caopuArchReliefRibs";
    archRibs.material = pierMat;
    archRibs.parent = root;

    // Far dark-curved tunnel bend backdrop so bore vanishes naturally into distance without sky bleed
    const endBendWall = MeshBuilder.CreateBox("m14_caopuEndCap", { width: 16, height: 12, depth: 1.0 }, this.scene);
    endBendWall.position.set(1.8, 3.8, 122.0);
    endBendWall.material = wallMat;
    endBendWall.parent = root;

    // 3. Twin Longitudinal Ceiling Jet-Fan Booster Units + Cable Tray
    const steelParts: Mesh[] = [];
    for (const zFan of [24, 68]) {
      for (const sx of [-1.25, 1.25]) {
        const fan = MeshBuilder.CreateCylinder(`m14_jetFan_${zFan}_${sx}`, { diameter: 0.88, height: 3.1, tessellation: 14 }, this.scene);
        fan.rotation.x = Math.PI / 2;
        fan.position.set(sx, ARCH_CENTER_Y + ARCH_R - 0.88, zFan);
        steelParts.push(fan);
      }
    }
    for (const sx of [-2.45, 2.45]) {
      const tray = MeshBuilder.CreateBox(`m14_lumTray_${sx}`, { width: 0.28, height: 0.12, depth: BORE_LEN - 8 }, this.scene);
      tray.position.set(sx, ARCH_CENTER_Y + ARCH_R - 0.82, BORE_LEN * 0.35);
      steelParts.push(tray);
    }
    const jetFansMesh = Mesh.MergeMeshes(steelParts, true, true, undefined, false, false)!;
    jetFansMesh.name = "m14_caopuJetFansAndTrays";
    jetFansMesh.material = steelMat;
    jetFansMesh.parent = root;

    // 4. Dual-Row Warm Overhead Luminaire Rhythm (every 5.5 m along both ceiling haunches!)
    let lumMat = this.scene.getMaterialByName("m14_caopuLuminaireGlowMat") as StandardMaterial | null;
    if (!lumMat) {
      lumMat = new StandardMaterial("m14_caopuLuminaireGlowMat", this.scene);
      lumMat.diffuseColor = Color3.Black();
      lumMat.emissiveColor = new Color3(1.88, 1.54, 1.04);
      lumMat.disableLighting = true;
    }
    const lumParts: Mesh[] = [];
    for (let z = -10; z <= 112; z += 5.5) {
      for (const sx of [-2.45, 2.45]) {
        const fixture = MeshBuilder.CreateBox("m14_lumBar", { width: 0.22, height: 0.08, depth: 2.1 }, this.scene);
        fixture.position.set(sx, ARCH_CENTER_Y + ARCH_R - 0.90, z);
        lumParts.push(fixture);
      }
    }
    const lumMesh = Mesh.MergeMeshes(lumParts, true, true, undefined, false, false)!;
    lumMesh.name = "m14_caopuOverheadLuminaires";
    lumMesh.material = lumMat;
    lumMesh.parent = root;

    // 5. Road Lane Markings + Sidewall Lower Dado Ceramic Band + Red/White Delineator Studs
    const paintParts: Mesh[] = [];
    const paintBox = (w: number, h: number, d: number, px: number, py: number, pz: number, hex: string, rz = 0) => {
      const b = MeshBuilder.CreateBox("m14_tp", { width: w, height: h, depth: d }, this.scene);
      b.position.set(px, py, pz);
      b.rotation.z = rz;
      const c = Color3.FromHexString(hex).toLinearSpace();
      const pos = b.getVerticesData("position");
      if (pos) {
        const cols = new Float32Array((pos.length / 3) * 4);
        for (let k = 0; k < cols.length; k += 4) {
          cols[k] = c.r; cols[k + 1] = c.g; cols[k + 2] = c.b; cols[k + 3] = 1;
        }
        b.setVerticesData("color", cols);
      }
      paintParts.push(b);
    };
    // Double white/dashed lane divider & solid edge lines + warm cream tiled dado sidewall band + orange fire-hydrant doors
    for (let z = -12; z <= 112; z += 7.0) {
      paintBox(0.15, 0.016, 3.6, 0.0, 0.028, z, "#E2E8F0");
    }
    paintBox(0.16, 0.016, BORE_LEN - 6, -4.35, 0.028, BORE_LEN * 0.35, "#E2E8F0");
    paintBox(0.16, 0.016, BORE_LEN - 6, 4.35, 0.028, BORE_LEN * 0.35, "#F59E0B");
    for (const sx of [-1, 1] as const) {
      paintBox(0.10, 1.85, BORE_LEN - 6, sx * 5.22, 1.32, BORE_LEN * 0.35, "#CBD5E1", sx * -0.08);
      for (let z = -6; z <= 108; z += 9.0) {
        paintBox(0.14, 0.24, 0.12, sx * 5.14, 1.05, z, sx < 0 ? "#EF4444" : "#F59E0B");
      }
    }
    for (const zHyd of [18, 54, 90]) {
      paintBox(0.16, 1.25, 0.85, 5.14, 1.15, zHyd, "#DC2626");
    }
    const mergedPaint = Mesh.MergeMeshes(paintParts, true, true, undefined, false, false)!;
    mergedPaint.name = "m14_caopuMarkingsAndDado";
    mergedPaint.material = paintMat;
    mergedPaint.receiveShadows = true;
    mergedPaint.parent = root;

    // 6. Glowing Green `◀ 緊急出口 EXIT` Wall Lightboxes + `草埔森永隧道 4.6km` Plaque + `限速 70` Roundel!
    for (const zExit of [15.5, 48.0]) {
      const exitSignL = this.createAtlasPlane(`m14_caopuExitL_${zExit}`, 1.65, 0.48, [256, 316, 620, 420], 1.12, root);
      exitSignL.position.set(-5.02, 2.35, zExit);
      exitSignL.rotation.y = -Math.PI * 0.5 + 0.12;

      const exitSignR = this.createAtlasPlane(`m14_caopuExitR_${zExit}`, 1.65, 0.48, [256, 316, 620, 420], 1.12, root);
      exitSignR.position.set(5.02, 2.35, zExit + 12.0);
      exitSignR.rotation.y = Math.PI * 0.5 - 0.12;
    }

    const tunnelPlaque = this.createAtlasPlane("m14_caopuNamePlaque", 2.1, 0.58, [256, 422, 574, 510], 0.96, root);
    tunnelPlaque.position.set(4.96, 2.85, 13.5);
    tunnelPlaque.rotation.y = Math.PI * 0.5 - 0.14;

    const speed70 = this.createAtlasPlane("m14_caopuSpeed70Sign", 0.86, 0.86, [776, 10, 1016, 170], 0.94, root);
    speed70.position.set(-4.92, 2.85, 22.0);
    speed70.rotation.y = -Math.PI * 0.5 + 0.16;

    // Register 4 clustered overhead tunnel luminaire PointLights along the bore ahead of cab
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    this.setRoadCrownAxis([ax, az], [fx, fz], 5.2);
    this.registerAnalyticLightCandidates(
      [8, 22, 38, 56].map((s) => ({
        x: ax + fx * s,
        y: ay + 5.8,
        z: az + fz * s,
        colorRgb: [1.35, 1.10, 0.74] as const,
        intensity: 14.5,
        rangeM: 24,
        reflectInPuddles: false,
      })),
    );

    return root;
  }

  /**
   * Stage Still 8 low-angle 3P clearing-storm close-up roadway: crowned asphalt centerline + red-painted
   * `禁止臨時停車` curb gutter pooling mirror-smooth standing Worley puddles with raindrop ripple rings!
   */
  stageWetPuddleCrownCloseUp(ax: number, ay: number, az: number, yaw: number): TransformNode {
    const existing = this.scene.getTransformNodeByName("m14_crownPuddleDetailRoot");
    if (existing) existing.dispose();

    const root = new TransformNode("m14_crownPuddleDetailRoot", this.scene);
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);

    const pbr = PbrMaterialLibraryV2.forScene(this.scene);
    const paintMat = pbr.get("pbrV2_vertexPaint");
    const pierMat = pbr.get("pbrV2_concretePier");

    // Raised red-painted Taiwanese `禁止臨時停車` curb stone + recessed storm gutter beside outer tires (`lx = +3.95 m`)
    const curbParts: Mesh[] = [];
    for (let s = -12; s <= 28; s += 4.0) {
      const cb = MeshBuilder.CreateBox(`m14_redCurb_${s}`, { width: 0.34, height: 0.22, depth: 3.92 }, this.scene);
      cb.position.set(ax + rx * 4.22 + fx * s, ay + 0.11, az + rz * 4.22 + fz * s);
      cb.rotation.y = yaw;
      const c = Color3.FromHexString("#C82828").toLinearSpace();
      const pos = cb.getVerticesData("position");
      if (pos) {
        const cols = new Float32Array((pos.length / 3) * 4);
        for (let k = 0; k < cols.length; k += 4) {
          cols[k] = c.r; cols[k + 1] = c.g; cols[k + 2] = c.b; cols[k + 3] = 1;
        }
        cb.setVerticesData("color", cols);
      }
      curbParts.push(cb);
    }
    // Double yellow crown centerline at lx = 0.0 m so the drier crown vs mirror-puddled red-curb gutter reads unmistakably!
    for (const dx of [-0.12, 0.12]) {
      const cl = MeshBuilder.CreateBox(`m14_crownYellow_${dx}`, { width: 0.12, height: 0.014, depth: 42 }, this.scene);
      cl.position.set(ax + rx * dx + fx * 8, ay + 0.052, az + rz * dx + fz * 8);
      cl.rotation.y = yaw;
      const c = Color3.FromHexString("#D99B26").toLinearSpace();
      const pos = cl.getVerticesData("position");
      if (pos) {
        const cols = new Float32Array((pos.length / 3) * 4);
        for (let k = 0; k < cols.length; k += 4) {
          cols[k] = c.r; cols[k + 1] = c.g; cols[k + 2] = c.b; cols[k + 3] = 1;
        }
        cl.setVerticesData("color", cols);
      }
      curbParts.push(cl);
    }
    const mergedCurbs = Mesh.MergeMeshes(curbParts, true, true, undefined, false, false)!;
    mergedCurbs.name = "m14_crownRedCurbAndCenterline";
    mergedCurbs.material = paintMat;
    mergedCurbs.receiveShadows = true;
    mergedCurbs.parent = root;
    registerShadowCasterV2(this.scene, mergedCurbs);

    const sidewalk = MeshBuilder.CreateBox("m14_crownSidewalk", { width: 2.6, height: 0.24, depth: 44 }, this.scene);
    sidewalk.position.set(ax + rx * 5.65 + fx * 8, ay + 0.11, az + rz * 5.65 + fz * 8);
    sidewalk.rotation.y = yaw;
    sidewalk.material = pierMat;
    sidewalk.receiveShadows = true;
    sidewalk.parent = root;
    enableReceiveShadowsV2(sidewalk);
    placeContactAoQuadV2(this.scene, {
      name: "m14_crownGutterAO",
      width: 0.75,
      depth: 26,
      x: ax + rx * 4.02 + fx * 8,
      y: ay + 0.045,
      z: az + rz * 4.02 + fz * 8,
      rotY: yaw,
      parent: root,
      alpha: 0.55,
    });

    this.setRoadCrownAxis([ax, az], [fx, fz], 3.70);
    // P0-4: Register high-contrast clearing-storm sky, warm 騎樓 storefront neon, & crimson tail-lamp reflection beacons
    // pooling inside the liquid-glass Worley gutter puddles along the red curb!
    this.registerAnalyticLightCandidates([
      {
        x: ax + rx * 3.25 + fx * 1.6,
        y: ay + 2.4,
        z: az + rz * 3.25 + fz * 1.6,
        colorRgb: [1.55, 0.86, 0.32],
        intensity: 5.4,
        rangeM: 14,
        reflectInPuddles: true,
      },
      {
        x: ax + rx * 3.65 + fx * 5.2,
        y: ay + 2.6,
        z: az + rz * 3.65 + fz * 5.2,
        colorRgb: [0.68, 1.05, 1.58],
        intensity: 4.8,
        rangeM: 15,
        reflectInPuddles: true,
      },
      {
        x: ax + rx * 2.65 + fx * 4.2,
        y: ay + 1.2,
        z: az + rz * 2.65 + fz * 4.2,
        colorRgb: [1.65, 0.24, 0.16],
        intensity: 4.2,
        rangeM: 11,
        reflectInPuddles: true,
      },
    ]);
    return root;
  }

  /**
   * Stage Beat 5 Night Reverse Dock props (`Still 10`):
   *  - Illuminated `好鄰居智取店` glowing orange parcel-locker canopy & backlit signbox visible forward/left of dock
   *  - Floodlit rear concrete dock pad + yellow/black striped rubber dock bumpers & yellow reverse guide stripes
   *    injected cleanly into `m4_leftMirrorRtt`, `m4_rightMirrorRtt`, and `m4_curbMirrorRtt` (<= 22 draws each!)
   */
  stageNightReverseDockProps(bayX: number, bayY: number, bayZ: number, bayYawRad: number): TransformNode {
    const existing = this.scene.getTransformNodeByName("m14_nightReverseDockRoot");
    if (existing) existing.dispose();

    const root = new TransformNode("m14_nightReverseDockRoot", this.scene);
    const fx = Math.sin(bayYawRad);
    const fz = Math.cos(bayYawRad);
    const rx = Math.cos(bayYawRad);
    const rz = -Math.sin(bayYawRad);
    const toW = (lx: number, ly: number, lz: number) =>
      new Vector3(bayX + rx * lx + fx * lz, bayY + ly, bayZ + rz * lx + fz * lz);

    const pbr = PbrMaterialLibraryV2.forScene(this.scene);
    const pierMat = pbr.get("pbrV2_concretePier");
    const steelMat = pbr.get("pbrV2_weatheredSteel");
    const paintMat = pbr.get("pbrV2_vertexPaint");

    // 1. White-work-lamp illuminated rear dock platform + black/yellow dock bumpers & yellow reversing guide lines
    const dockParts: Mesh[] = [];
    const paintDockBox = (w: number, h: number, d: number, lx: number, ly: number, lz: number, hex: string) => {
      const b = MeshBuilder.CreateBox("m14_db", { width: w, height: h, depth: d }, this.scene);
      b.position.copyFrom(toW(lx, ly, lz));
      b.rotation.y = bayYawRad;
      const c = Color3.FromHexString(hex).toLinearSpace();
      const pos = b.getVerticesData("position");
      if (pos) {
        const cols = new Float32Array((pos.length / 3) * 4);
        for (let k = 0; k < cols.length; k += 4) {
          cols[k] = c.r; cols[k + 1] = c.g; cols[k + 2] = c.b; cols[k + 3] = 1;
        }
        b.setVerticesData("color", cols);
      }
      dockParts.push(b);
    };
    // Concrete dock sill + reverse-lamp-illuminated warehouse rolling dock shutter + yellow/black bumpers & yellow bay lines!
    paintDockBox(4.8, 1.08, 1.4, 0, 0.54, -2.25, "#E2E8F0");
    paintDockBox(4.8, 0.16, 0.20, 0, 1.10, -1.55, "#FACC15");
    // Illuminated corrugated silver-white warehouse dock door shutter & portal jambs catching the bright GEAR R work-lamps
    paintDockBox(3.4, 3.2, 0.18, 0, 2.68, -2.18, "#CBD5E1");
    paintDockBox(0.32, 3.4, 0.28, -1.85, 2.72, -2.12, "#F8FAFC");
    paintDockBox(0.32, 3.4, 0.28, 1.85, 2.72, -2.12, "#F8FAFC");
    paintDockBox(4.02, 0.28, 0.30, 0, 4.35, -2.12, "#F59E0B");
    for (const sx of [-1.25, 1.25]) {
      paintDockBox(0.38, 0.68, 0.28, sx, 0.72, -1.46, "#1E293B");
      paintDockBox(0.40, 0.18, 0.30, sx, 0.92, -1.45, "#FACC15");
      paintDockBox(0.40, 0.18, 0.30, sx, 0.54, -1.45, "#FACC15");
      // Long crisp yellow dock guide lines extending forward along L & R flanks for triple RTT mirrors!
      paintDockBox(0.20, 0.02, 12.0, sx * 1.38, 0.03, 4.4, "#FACC15");
    }
    const dockBumpersAndGuides = Mesh.MergeMeshes(dockParts, true, true, undefined, false, false)!;
    dockBumpersAndGuides.name = "m14_beat5_dock_bumper_guides";
    dockBumpersAndGuides.material = paintMat;
    dockBumpersAndGuides.receiveShadows = true;
    dockBumpersAndGuides.parent = root;

    // Bright warm-white work-lamp illuminated concrete dock apron pad behind truck so L/R/Curb RTT mirrors gleam (0 cloned materials!)
    const apronPad = MeshBuilder.CreateBox("m14_beat5_dock_apron_lit", { width: 11.5, height: 0.04, depth: 14.0 }, this.scene);
    apronPad.position.copyFrom(toW(0, 0.012, 2.5));
    apronPad.rotation.y = bayYawRad;
    apronPad.material = pierMat;
    apronPad.receiveShadows = true;
    apronPad.parent = root;

    // 2. Illuminated `好鄰居智取店` Orange Parcel-Locker Canopy & Bright Self-Lit Signbox (P0-7)!
    let orangeCanopyMat = this.scene.getMaterialByName("m14_goodNeighborOrangeCanopyMat") as StandardMaterial | null;
    if (!orangeCanopyMat) {
      orangeCanopyMat = new StandardMaterial("m14_goodNeighborOrangeCanopyMat", this.scene);
      orangeCanopyMat.diffuseColor = Color3.Black();
      orangeCanopyMat.emissiveColor = new Color3(1.04, 0.46, 0.11);
      orangeCanopyMat.disableLighting = true;
    }
    const canopyFascia = MeshBuilder.CreateBox("m14_beat5_orange_canopy", { width: 5.8, height: 0.38, depth: 2.1 }, this.scene);
    canopyFascia.position.copyFrom(toW(-9.2, 2.96, 15.6));
    canopyFascia.rotation.y = bayYawRad + 0.28;
    canopyFascia.material = orangeCanopyMat;
    canopyFascia.parent = root;

    const lockerSign = this.createAtlasPlane("m14_beat5_signGoodNeighbor", 3.3, 1.28, [514, 172, 768, 310], 1.42, root);
    lockerSign.position.copyFrom(toW(-9.65, 3.76, 15.65));
    lockerSign.rotation.y = bayYawRad + 0.28;

    // M15 S10 Carbon: Boost emissive fill on upper `好鄰居智取店` rooftop lettering (oversized backlit rooftop signbox + warm fill bar)
    let rooftopSignMat = this.scene.getMaterialByName("m14_gnRooftopFillMat") as PBRMaterial | null;
    if (!rooftopSignMat) {
      rooftopSignMat = new PBRMaterial("m14_gnRooftopFillMat", this.scene);
      rooftopSignMat.unlit = true;
      rooftopSignMat.albedoTexture = this.ensureM14SignageAtlas();
      rooftopSignMat.albedoColor = new Color3(1.86, 1.82, 1.72);
      rooftopSignMat.backFaceCulling = false;
    }
    const rooftopSign = MeshBuilder.CreatePlane("m14_beat5_rooftopSignGoodNeighbor", { width: 4.7, height: 1.58, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    {
      const uvR = rooftopSign.getVerticesData("uv");
      if (uvR) {
        const u0 = 514 / 1024, u1 = 768 / 1024;
        const vTop = 1 - 172 / 512, vBot = 1 - 310 / 512;
        for (let i = 0; i < uvR.length; i += 2) {
          uvR[i] = u0 + uvR[i]! * (u1 - u0);
          uvR[i + 1] = vBot + uvR[i + 1]! * (vTop - vBot);
        }
        rooftopSign.setVerticesData("uv", uvR);
      }
    }
    rooftopSign.material = rooftopSignMat;
    rooftopSign.position.copyFrom(toW(-9.7, 5.42, 15.15));
    rooftopSign.rotation.y = bayYawRad + 0.28;
    rooftopSign.parent = root;
    rooftopSign.isPickable = false;
    const rooftopFillBar = MeshBuilder.CreateBox("m14_beat5_rooftopFillBar", { width: 4.95, height: 0.18, depth: 0.14 }, this.scene);
    rooftopFillBar.position.copyFrom(toW(-9.7, 6.34, 15.06));
    rooftopFillBar.rotation.y = bayYawRad + 0.28;
    rooftopFillBar.material = orangeCanopyMat;
    rooftopFillBar.parent = root;
    rooftopFillBar.isPickable = false;

    // Ensure all 3 RTT mirrors include the floodlit dock apron, dock shutter & yellow/black dock bumpers (<= 22 draws!)
    for (const rttName of ["m4_leftMirrorRtt", "m4_rightMirrorRtt", "m4_curbMirrorRtt"]) {
      const rtt = this.scene.customRenderTargets.find((r) => r.name === rttName);
      if (rtt && rtt.renderList) {
        const list = rtt.renderList.filter((m) => !/^m14_beat5_/.test(m.name)).slice(0, 19);
        list.push(apronPad, dockBumpersAndGuides);
        rtt.renderList = list;
      }
    }

    return root;
  }

  /**
   * P0-1: Seamless Organic GLSL Curved Shoreline Surf-Foam & Turquoise-to-Cobalt Fresnel Pacific Water (`Stills 2 & 7`).
   * Zero rectangular slabs, feathered organic alpha over Jinlun's dark wet basalt-gravel shelf, and EV100-14.2 clamped foam!
   */
  stageJinlunPacificSurfAndWhitecaps(ax: number, ay: number, az: number, mode: "NOON_TURQUOISE" | "TYPHOON_WHITECAPS"): TransformNode {
    const existing = this.scene.getTransformNodeByName("m14_jinlunOceanAccentRoot");
    if (existing) existing.dispose();

    if (!Effect.ShadersStore["m14JinlunCoastalOceanVertexShader"]) {
      Effect.ShadersStore["m14JinlunCoastalOceanVertexShader"] = `
        precision highp float;
        attribute vec3 position;
        uniform mat4 world;
        uniform mat4 worldViewProjection;
        varying vec3 vWorldPos;
        void main(void) {
          vec4 wp = world * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = worldViewProjection * vec4(position, 1.0);
        }
      `;
      Effect.ShadersStore["m14JinlunCoastalOceanFragmentShader"] = `
        precision highp float;
        varying vec3 vWorldPos;
        uniform vec3 uCameraPos;
        uniform vec3 uAnchorPos;
        uniform float uStormMode;
        uniform float uTimeSec;

        float jlHash(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.23);
          return fract(p.x * p.y);
        }
        float jlNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(jlHash(i), jlHash(i + vec2(1.0, 0.0)), u.x),
            mix(jlHash(i + vec2(0.0, 1.0)), jlHash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        float jlFbm(vec2 p) {
          return jlNoise(p) * 0.52 + jlNoise(p * 2.13 + vec2(4.7, -2.3)) * 0.31 + jlNoise(p * 4.41 - vec2(1.9, 6.1)) * 0.17;
        }

        void main(void) {
          // Exact smooth Jinlun coastal viaduct curve shoreline contour (zero straight rectangular edges!)
          float u = clamp((vWorldPos.z - uAnchorPos.z) / 225.0, -0.85, 0.85);
          float curveX = uAnchorPos.x - sin(u * 3.14159 * 0.9) * 28.0 + u * u * 18.0;
          float warp = (jlFbm(vWorldPos.xz * 0.045) - 0.5) * 6.5;
          float shoreX = curveX + 9.5 + warp;
          float seaDist = vWorldPos.x - shoreX;
          if (seaDist < -2.5) discard;

          // Organic feathered shoreline alpha revealing dark wet basalt-gravel shelf & riprap boulders naturally
          float shoreAlpha = smoothstep(-2.2, 10.5, seaDist);

          // Multi-scale wave normal perturbation & Schlick Fresnel
          vec2 wp = vWorldPos.xz;
          float w1 = jlFbm(wp * 0.16 + vec2(-uTimeSec * 0.35, uTimeSec * 0.18));
          float w2 = jlFbm(wp * 0.48 + vec2(uTimeSec * 0.28, -uTimeSec * 0.22));
          vec3 N = normalize(vec3((w1 - 0.5) * 0.22, 1.0, (w2 - 0.5) * 0.22));
          vec3 V = normalize(uCameraPos - vWorldPos);
          float ndv = clamp(dot(N, V), 0.0, 1.0);
          float fresnel = 0.03 + 0.97 * pow(1.0 - ndv, 4.4);

          // M15 S2 Carbon: low-frequency Perlin warp on the shallow-turquoise -> deep-cobalt bathymetry transition contour
          float bathWarp = (jlFbm(vWorldPos.xz * 0.030 + vec2(3.7, -1.9)) - 0.5) * 9.4;
          // Subdued noon-calibrated (EV100 14.2 safe!) emerald-turquoise shoal -> deep Kuroshio cobalt Pacific water
          float shoalT = smoothstep(2.0, 46.0, seaDist + bathWarp);
          float deepT = smoothstep(32.0, 195.0, seaDist + bathWarp * 1.35);

          vec3 noonWetShelf = vec3(0.018, 0.055, 0.072);
          vec3 noonTurquoise = vec3(0.014, 0.145, 0.215);
          vec3 noonCobalt = vec3(0.008, 0.052, 0.185);
          vec3 noonSkyRefl = vec3(0.095, 0.245, 0.48);

          vec3 stormShallow = vec3(0.032, 0.068, 0.086);
          vec3 stormDeep = vec3(0.018, 0.042, 0.068);
          vec3 stormSkyRefl = vec3(0.11, 0.145, 0.185);

          vec3 baseNoon = mix(mix(noonWetShelf, noonTurquoise, shoalT), noonCobalt, deepT);
          baseNoon = mix(baseNoon, noonSkyRefl, clamp(fresnel * 0.52, 0.0, 0.58));

          vec3 baseStorm = mix(stormShallow, stormDeep, shoalT);
          baseStorm = mix(baseStorm, stormSkyRefl, clamp(fresnel * 0.48, 0.0, 0.52));

          vec3 waterCol = mix(baseNoon, baseStorm, uStormMode);

          // Feathered lacy organic FBM surf-foam rim along rocky shore (clamped <= 0.50 linear so ZERO bloom blowout!)
          float lace = jlFbm(wp * 0.28 + vec2(uTimeSec * 0.24, -uTimeSec * 0.14));
          float laceFine = jlNoise(wp * 0.85 - vec2(uTimeSec * 0.35, 0.0));
          float surfTrain1 = sin(seaDist * 0.62 - uTimeSec * 1.9 + lace * 4.2) * 0.5 + 0.5;
          float surfTrain2 = sin(seaDist * 1.15 - uTimeSec * 2.4 - lace * 3.1) * 0.5 + 0.5;
          float surfZone = (1.0 - smoothstep(1.0, 22.0, seaDist)) * smoothstep(-1.8, 2.2, seaDist);
          float foamLace = (smoothstep(0.62, 0.94, surfTrain1) * 0.65 + smoothstep(0.70, 0.96, surfTrain2) * 0.45)
                         * smoothstep(0.34, 0.76, lace * 0.65 + laceFine * 0.35) * surfZone;

          // Offshore wind-whipped typhoon whitecap crests (organic FBM streaks, zero blocky bars!)
          float capField = jlFbm(vec2(wp.x * 0.09 + wp.y * 0.03, wp.y * 0.16) + vec2(-uTimeSec * 0.45, uTimeSec * 0.22));
          float stormCaps = uStormMode * smoothstep(0.63, 0.86, capField) * smoothstep(0.45, 0.82, laceFine) * smoothstep(8.0, 35.0, seaDist) * 0.78;

          vec3 foamLinear = mix(vec3(0.42, 0.48, 0.52), vec3(0.48, 0.52, 0.56), uStormMode);
          waterCol = mix(waterCol, foamLinear, clamp(foamLace * 0.78 + stormCaps, 0.0, 0.82));

          // Horizon aerial blend
          float camDist = length(vWorldPos.xz - uCameraPos.xz);
          vec3 horCol = mix(vec3(0.11, 0.29, 0.56), vec3(0.13, 0.17, 0.22), uStormMode);
          waterCol = mix(horCol, waterCol, exp(-camDist * 0.00055));

          gl_FragColor = vec4(waterCol, shoreAlpha);
        }
      `;
    }

    const root = new TransformNode("m14_jinlunOceanAccentRoot", this.scene);
    let oceanSurfMat = this.scene.getMaterialByName("m14_jinlunCoastalOceanShaderMat") as ShaderMaterial | null;
    if (!oceanSurfMat) {
      oceanSurfMat = new ShaderMaterial(
        "m14_jinlunCoastalOceanShaderMat",
        this.scene,
        { vertex: "m14JinlunCoastalOcean", fragment: "m14JinlunCoastalOcean" },
        {
          attributes: ["position"],
          uniforms: ["world", "worldViewProjection", "uCameraPos", "uAnchorPos", "uStormMode", "uTimeSec"],
          needAlphaBlending: true,
        },
      );
      oceanSurfMat.backFaceCulling = false;
    }
    oceanSurfMat.setVector3("uAnchorPos", new Vector3(ax, ay, az));
    oceanSurfMat.setFloat("uStormMode", mode === "TYPHOON_WHITECAPS" ? 1.0 : 0.0);
    oceanSurfMat.onBindObservable.add(() => {
      const cp = this.scene.activeCamera?.globalPosition;
      if (cp) oceanSurfMat!.setVector3("uCameraPos", cp);
      oceanSurfMat!.setFloat("uTimeSec", this.director.lastFrame.timeSec);
    });

    const seaPlane = MeshBuilder.CreateGround("m14_jl_fresnelPacificPlane", { width: 1550, height: 1900, subdivisions: 4 }, this.scene);
    seaPlane.position.set(ax + 740, ay + 0.22, az + 50);
    seaPlane.material = oceanSurfMat;
    seaPlane.isPickable = false;
    seaPlane.parent = root;
    return root;
  }

  getAudit() {
    const f = this.director.lastFrame;
    return {
      directorActive: this.directorActive,
      regimeId: f.regimeId,
      todHours: f.todHours,
      solarElevationDeg: f.ephemeris.solarElevationDeg,
      solarAzimuthDeg: f.ephemeris.solarAzimuthDegFromNorthCw,
      ev100: f.ephemeris.ev100,
      acesExposure: f.ephemeris.acesExposureMultiplier,
      starVisibility: f.skyUniforms.uStarVisibility,
      chappuisOzone: f.skyUniforms.uChappuisOzone,
      hysteresis: f.ephemeris.hysteresis,
      wetPluginCount: this.wetPlugins.length,
      wetSurfaceUniforms: f.wetSurfaceUniforms,
      wiperFbo: this.wiperFbo?.getAudit() ?? null,
      analyticLightBudget: {
        ...f.analyticLightBudget,
        activeSpotLights: (this.beamSpotLeft.intensity > 0 ? 1 : 0) + (this.beamSpotRight.intensity > 0 ? 1 : 0),
        activePointLights: this.clusterPointPool.filter((p) => p.intensity > 0).length,
      },
      audio: this.audioEngine.getAudit(),
    };
  }
}
