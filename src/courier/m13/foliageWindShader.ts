// FILE: src/courier/m13/foliageWindShader.ts
/**
 * Taiwan Courier Simulator (台灣宅配模擬器) — Milestone 13 (v2.3-dev)
 * Module 7: Dual-Frequency Subtropical Foliage Vertex-Wind GLSL Shader & CPU Reference Mirror
 * Supports coastal 芒草 (silvergrass) plumes & 姑婆芋 (giant taro) fronds up to Typhoon 45 m/s.
 * Pure TypeScript — Zero engine, DOM, or Node.js dependencies.
 */

import { type Vec3Tuple } from './m13AssetContracts.js';
import {
  validateTriplanarGlslSource,
  type GlslSanityValidationResult,
} from './triplanarCoastalShader.js';

export const FOLIAGE_MAX_TYPHOON_WIND_MPS = 45.0 as const;
const TWO_PI = 6.283185307179586;

export interface FoliageWindInput {
  readonly timeSeconds: number;
  readonly windSpeedMps: number;
  readonly windDirectionXZ: readonly [number, number];
  readonly macroTrunkMaxBendM?: number;
  readonly microFlutterMaxAmpM?: number;
  readonly gustSpatialFreqPerM?: number;
  readonly macroTemporalFreqRadS?: number;
  readonly flutterTemporalFreqRadS?: number;
}

export interface FoliageWindUniforms {
  readonly uWindTimeS: number;
  readonly uWindSpeedMps: number;
  readonly uWindStrengthNorm: number;
  readonly uWindDirXZ: readonly [number, number];
  readonly uMacroTrunkMaxBendM: number;
  readonly uMicroFlutterMaxAmpM: number;
  readonly uGustSpatialFreqPerM: number;
  readonly uMacroTemporalFreqRadS: number;
  readonly uFlutterTemporalFreqRadS: number;
}

export const FOLIAGE_WIND_UNIFORM_NAMES = Object.freeze([
  'uWindTimeS',
  'uWindSpeedMps',
  'uWindStrengthNorm',
  'uWindDirXZ',
  'uMacroTrunkMaxBendM',
  'uMicroFlutterMaxAmpM',
  'uGustSpatialFreqPerM',
  'uMacroTemporalFreqRadS',
  'uFlutterTemporalFreqRadS',
] as const);

function sanitize(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  return value;
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function normalizeWindDirectionXZ(
  dir: readonly [number, number],
): readonly [number, number] {
  const dx = sanitize(dir[0], 1.0);
  const dz = sanitize(dir[1], 0.0);
  const len = Math.hypot(dx, dz);
  if (len < 1e-7) {
    return Object.freeze([1.0, 0.0]);
  }
  return Object.freeze([dx / len, dz / len]);
}

export function computeNormalizedWindStrength(windSpeedMps: number): number {
  const clampedMps = clamp(sanitize(windSpeedMps, 0), 0, FOLIAGE_MAX_TYPHOON_WIND_MPS);
  if (clampedMps <= 0) {
    return 0;
  }
  const linearRatio = clampedMps / FOLIAGE_MAX_TYPHOON_WIND_MPS;
  return clamp((1 - Math.exp(-2.8 * linearRatio)) / (1 - Math.exp(-2.8)), 0, 1);
}

export function buildFoliageWindUniforms(input: FoliageWindInput): FoliageWindUniforms {
  const clampedSpeed = clamp(sanitize(input.windSpeedMps, 0), 0, FOLIAGE_MAX_TYPHOON_WIND_MPS);
  const strengthNorm = computeNormalizedWindStrength(clampedSpeed);
  const dirXZ = normalizeWindDirectionXZ(input.windDirectionXZ);

  return Object.freeze({
    uWindTimeS: sanitize(input.timeSeconds, 0),
    uWindSpeedMps: clampedSpeed,
    uWindStrengthNorm: strengthNorm,
    uWindDirXZ: dirXZ,
    uMacroTrunkMaxBendM: clamp(sanitize(input.macroTrunkMaxBendM, 0.62), 0.02, 2.0),
    uMicroFlutterMaxAmpM: clamp(sanitize(input.microFlutterMaxAmpM, 0.18), 0.005, 0.75),
    uGustSpatialFreqPerM: clamp(sanitize(input.gustSpatialFreqPerM, 0.14), 0.01, 2.0),
    uMacroTemporalFreqRadS: clamp(sanitize(input.macroTemporalFreqRadS, 2.1), 0.2, 12.0),
    uFlutterTemporalFreqRadS: clamp(sanitize(input.flutterTemporalFreqRadS, 9.6), 1.0, 32.0),
  });
}

export interface VertexColorWindWeights {
  readonly rTipHeight: number;
  readonly gFrondEdgeFlex: number;
  readonly bPhaseOffset: number;
}

export function sampleWindDisplacementCpu(
  worldPos: Vec3Tuple,
  vertexColor: VertexColorWindWeights,
  uniforms: FoliageWindUniforms,
): Vec3Tuple {
  if (uniforms.uWindStrengthNorm <= 0 || uniforms.uWindSpeedMps <= 0) {
    return Object.freeze([0, 0, 0]);
  }

  const tipR = clamp(sanitize(vertexColor.rTipHeight, 0), 0, 1);
  const flexG = clamp(sanitize(vertexColor.gFrondEdgeFlex, 0), 0, 1);
  const phaseB = clamp(sanitize(vertexColor.bPhaseOffset, 0), 0, 1);

  if (tipR <= 0 && flexG <= 0) {
    return Object.freeze([0, 0, 0]);
  }

  const dirX = uniforms.uWindDirXZ[0];
  const dirZ = uniforms.uWindDirXZ[1];
  const crossX = -dirZ;
  const crossZ = dirX;

  const windSpeedScale = 0.55 + 0.85 * (uniforms.uWindSpeedMps / FOLIAGE_MAX_TYPHOON_WIND_MPS);
  const phaseRad = phaseB * TWO_PI;

  const worldDownwindCoord = worldPos[0] * dirX + worldPos[2] * dirZ;
  const gustArg =
    worldDownwindCoord * uniforms.uGustSpatialFreqPerM -
    uniforms.uWindTimeS * uniforms.uMacroTemporalFreqRadS * windSpeedScale +
    phaseRad;

  const steadyLean = 0.58 * uniforms.uWindStrengthNorm;
  const gustOsc =
    (0.32 * Math.sin(gustArg) + 0.1 * Math.cos(gustArg * 0.53 + phaseRad)) *
    uniforms.uWindStrengthNorm;
  const trunkWeight = tipR * tipR;
  const macroDownwindM = (steadyLean + gustOsc) * uniforms.uMacroTrunkMaxBendM * trunkWeight;
  const macroCrossSwayM =
    0.16 *
    Math.cos(gustArg * 0.77 + phaseRad * 1.3) *
    uniforms.uWindStrengthNorm *
    uniforms.uMacroTrunkMaxBendM *
    trunkWeight;

  const flutterFreq = uniforms.uFlutterTemporalFreqRadS * (0.75 + 0.75 * windSpeedScale);
  const flutterPhase =
    uniforms.uWindTimeS * flutterFreq +
    phaseRad * 2.0 +
    (worldPos[0] * 0.71 + worldPos[1] * 1.13 + worldPos[2] * 0.89);

  const flutterEnvelope =
    uniforms.uWindStrengthNorm * uniforms.uMicroFlutterMaxAmpM * flexG * (0.25 + 0.75 * tipR);
  const flutterDownwindM = Math.sin(flutterPhase) * flutterEnvelope * 0.75;
  const flutterCrossM = Math.cos(flutterPhase * 1.31 + phaseRad) * flutterEnvelope;
  const flutterVertM = Math.sin(flutterPhase * 1.73 - phaseRad) * flutterEnvelope * 0.35;

  const totalDx =
    dirX * (macroDownwindM + flutterDownwindM) + crossX * (macroCrossSwayM + flutterCrossM);
  const totalDz =
    dirZ * (macroDownwindM + flutterDownwindM) + crossZ * (macroCrossSwayM + flutterCrossM);

  const horizDispSq = totalDx * totalDx + totalDz * totalDz;
  const droopY = -0.32 * horizDispSq * tipR;
  const totalDy = droopY + flutterVertM;

  return Object.freeze([totalDx, totalDy, totalDz]);
}

export function buildFoliageWindUniformDeclarationsGlsl(): string {
  return `
uniform float uWindTimeS;
uniform float uWindSpeedMps;
uniform float uWindStrengthNorm;
uniform vec2 uWindDirXZ;
uniform float uMacroTrunkMaxBendM;
uniform float uMicroFlutterMaxAmpM;
uniform float uGustSpatialFreqPerM;
uniform float uMacroTemporalFreqRadS;
uniform float uFlutterTemporalFreqRadS;
`.trim();
}

export function buildFoliageWindFunctionGlsl(): string {
  return `
vec3 computeM13FoliageWindOffset(vec3 worldPos, vec3 vertexColorRgb) {
  if (uWindStrengthNorm <= 0.0 || uWindSpeedMps <= 0.0) {
    return vec3(0.0);
  }

  float tipR = clamp(vertexColorRgb.r, 0.0, 1.0);
  float flexG = clamp(vertexColorRgb.g, 0.0, 1.0);
  float phaseB = clamp(vertexColorRgb.b, 0.0, 1.0);

  vec2 dirXZ = normalize(uWindDirXZ + vec2(1e-7, 0.0));
  vec2 crossXZ = vec2(-dirXZ.y, dirXZ.x);

  float windSpeedScale = 0.55 + 0.85 * clamp(uWindSpeedMps / 45.0, 0.0, 1.0);
  float phaseRad = phaseB * 6.28318531;

  float worldDownwindCoord = dot(worldPos.xz, dirXZ);
  float gustArg = worldDownwindCoord * uGustSpatialFreqPerM
    - uWindTimeS * uMacroTemporalFreqRadS * windSpeedScale
    + phaseRad;

  float steadyLean = 0.58 * uWindStrengthNorm;
  float gustOsc = (0.32 * sin(gustArg) + 0.10 * cos(gustArg * 0.53 + phaseRad)) * uWindStrengthNorm;
  float trunkWeight = tipR * tipR;
  float macroDownwindM = (steadyLean + gustOsc) * uMacroTrunkMaxBendM * trunkWeight;
  float macroCrossSwayM = 0.16 * cos(gustArg * 0.77 + phaseRad * 1.3)
    * uWindStrengthNorm * uMacroTrunkMaxBendM * trunkWeight;

  float flutterFreq = uFlutterTemporalFreqRadS * (0.75 + 0.75 * windSpeedScale);
  float flutterPhase = uWindTimeS * flutterFreq
    + phaseRad * 2.0
    + dot(worldPos, vec3(0.71, 1.13, 0.89));

  float flutterEnvelope = uWindStrengthNorm * uMicroFlutterMaxAmpM * flexG * (0.25 + 0.75 * tipR);
  float flutterDownwindM = sin(flutterPhase) * flutterEnvelope * 0.75;
  float flutterCrossM = cos(flutterPhase * 1.31 + phaseRad) * flutterEnvelope;
  float flutterVertM = sin(flutterPhase * 1.73 - phaseRad) * flutterEnvelope * 0.35;

  vec2 totalXZ = dirXZ * (macroDownwindM + flutterDownwindM)
    + crossXZ * (macroCrossSwayM + flutterCrossM);
  float horizDispSq = dot(totalXZ, totalXZ);
  float totalDy = -0.32 * horizDispSq * tipR + flutterVertM;

  return vec3(totalXZ.x, totalDy, totalXZ.y);
}
`.trim();
}

export interface FoliagePbrVertexCustomHooks {
  readonly vertexDefinitions: string;
  readonly vertexUpdatePosition: string;
}

export function getFoliagePbrVertexHooks(): FoliagePbrVertexCustomHooks {
  const vertexDefinitions = `${buildFoliageWindUniformDeclarationsGlsl()}\n${buildFoliageWindFunctionGlsl()}`;
  const vertexUpdatePosition = `
vec3 m13OriginWorld = (finalWorld * vec4(positionUpdated, 1.0)).xyz;
vec3 m13WindWorldOffset = computeM13FoliageWindOffset(m13OriginWorld, color.rgb);
positionUpdated += (transpose(mat3(finalWorld)) * m13WindWorldOffset);
`.trim();

  return Object.freeze({
    vertexDefinitions,
    vertexUpdatePosition,
  });
}

export function buildFoliageWindVertexGlslEs300(): string {
  return `#version 300 es
precision highp float;

in vec3 aPosition;
in vec3 aNormal;
in vec4 aColor;
in vec2 aUv;

uniform mat4 uWorld;
uniform mat4 uViewProjection;
${buildFoliageWindUniformDeclarationsGlsl()}

out vec3 vNormalW;
out vec2 vUv;

${buildFoliageWindFunctionGlsl()}

void main(void) {
  vec4 baseWorld = uWorld * vec4(aPosition, 1.0);
  vec3 windOffsetW = computeM13FoliageWindOffset(baseWorld.xyz, aColor.rgb);
  vec4 displacedWorld = vec4(baseWorld.xyz + windOffsetW, 1.0);
  vNormalW = normalize(mat3(uWorld) * aNormal);
  vUv = aUv;
  gl_Position = uViewProjection * displacedWorld;
}
`;
}

export function validateFoliageWindGlsl(glslSource: string): GlslSanityValidationResult {
  return validateTriplanarGlslSource(glslSource, {
    requireEs300Header: true,
    requiredUniformNames: FOLIAGE_WIND_UNIFORM_NAMES,
  });
}
