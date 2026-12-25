// FILE: src/courier/m13/aaRenderPipelineConfig.ts
/**
 * Taiwan Courier Simulator (台灣宅配模擬器) — Milestone 13 (v2.3-dev)
 * Module 4: Babylon.js 7 AA Render Pipeline Config, CSM Splits, RTT Mirror Scheduler & Pacific Height Fog
 * Pure TypeScript — Zero engine (@babylonjs/*), DOM, or Node.js dependencies.
 */

export type AaRenderPresetId =
  | 'desktop_aa_1440p'
  | 'handheld_low_1080p'
  | 'headless_angle_ci';

export type CabMirrorTargetId = 'mirror_L' | 'mirror_R' | 'mirror_curb_convex';

export type MirrorTurnSignalState = 'off' | 'left' | 'right' | 'hazard';

export type VehicleGearState = 'R' | 'N' | 'D' | '1' | '2' | '3' | '4' | '5';

export interface HdrBloomConfig {
  readonly enabled: boolean;
  readonly threshold: number;
  readonly weight: number;
  readonly kernel: number;
  readonly scale: number;
}

export interface AcesLutColorGradingConfig {
  readonly toneMappingEnabled: boolean;
  readonly operator: 'ACES';
  readonly exposure: number;
  readonly contrast: number;
  readonly eastTaiwanCoastalLutEnabled: boolean;
  readonly eastTaiwanCoastalLutWeight: number;
}

export interface HdrDefaultPipelineConfig {
  readonly hdr: true;
  readonly samples: 4 | 2 | 1;
  readonly fxaaEnabled: boolean;
  readonly sharpenEnabled: boolean;
  readonly sharpenEdgeAmount: number;
  readonly sharpenColorAmount: number;
  readonly bloom: HdrBloomConfig;
  readonly colorGrading: AcesLutColorGradingConfig;
}

export interface CsmCascadeSplit {
  readonly cascadeIndex: 0 | 1 | 2;
  readonly minDistanceM: number;
  readonly maxDistanceM: number;
  readonly texelWorldSizeApproxM: number;
}

export interface CsmShadowConfig {
  readonly enabled: boolean;
  readonly numCascades: 3;
  readonly shadowMapSizePx: 2048 | 1024;
  readonly filteringQuality: 'PCF_HIGH' | 'PCF_MEDIUM' | 'PCF_LOW';
  readonly splits: readonly [CsmCascadeSplit, CsmCascadeSplit, CsmCascadeSplit];
  readonly lambda: number;
  readonly depthBias: number;
  readonly normalBias: number;
  readonly stabilizeCascades: boolean;
  readonly shadowMaxZ: 260;
}

export interface RttMirrorBudgetConfig {
  readonly enabled: boolean;
  readonly widthPx: 512;
  readonly heightPx: 384;
  readonly maxDrawsPerMirror: 24;
  readonly targets: readonly CabMirrorTargetId[];
  readonly lodBiasOffset: number;
}

export interface AaRenderPipelinePreset {
  readonly presetId: AaRenderPresetId;
  readonly targetResolution: readonly [number, number];
  readonly maxActiveDrawsBudget: number;
  readonly maxActiveMaterialsBudget: number;
  readonly pipeline: HdrDefaultPipelineConfig;
  readonly csm: CsmShadowConfig;
  readonly mirrors: RttMirrorBudgetConfig;
}

function buildCanonicalCsmSplits(mapSizePx: 2048 | 1024): readonly [
  CsmCascadeSplit,
  CsmCascadeSplit,
  CsmCascadeSplit,
] {
  return Object.freeze([
    Object.freeze({
      cascadeIndex: 0,
      minDistanceM: 0,
      maxDistanceM: 18,
      texelWorldSizeApproxM: (18 * 2) / mapSizePx,
    }),
    Object.freeze({
      cascadeIndex: 1,
      minDistanceM: 18,
      maxDistanceM: 75,
      texelWorldSizeApproxM: ((75 - 18) * 2) / mapSizePx,
    }),
    Object.freeze({
      cascadeIndex: 2,
      minDistanceM: 75,
      maxDistanceM: 260,
      texelWorldSizeApproxM: ((260 - 75) * 2) / mapSizePx,
    }),
  ]);
}

const ALL_MIRROR_TARGETS: readonly CabMirrorTargetId[] = Object.freeze([
  'mirror_L',
  'mirror_R',
  'mirror_curb_convex',
]);

export const AA_RENDER_PIPELINE_PRESETS: Readonly<
  Record<AaRenderPresetId, AaRenderPipelinePreset>
> = Object.freeze({
  desktop_aa_1440p: Object.freeze({
    presetId: 'desktop_aa_1440p',
    targetResolution: Object.freeze([2560, 1440] as const),
    maxActiveDrawsBudget: 1_400,
    maxActiveMaterialsBudget: 240,
    pipeline: Object.freeze({
      hdr: true,
      samples: 4,
      fxaaEnabled: true,
      sharpenEnabled: true,
      sharpenEdgeAmount: 0.22,
      sharpenColorAmount: 1.0,
      bloom: Object.freeze({
        enabled: true,
        threshold: 1.15,
        weight: 0.35,
        kernel: 64,
        scale: 0.5,
      }),
      colorGrading: Object.freeze({
        toneMappingEnabled: true,
        operator: 'ACES',
        exposure: 1.04,
        contrast: 1.08,
        eastTaiwanCoastalLutEnabled: true,
        eastTaiwanCoastalLutWeight: 0.38,
      }),
    }),
    csm: Object.freeze({
      enabled: true,
      numCascades: 3,
      shadowMapSizePx: 2048,
      filteringQuality: 'PCF_HIGH',
      splits: buildCanonicalCsmSplits(2048),
      lambda: 0.72,
      depthBias: 0.00042,
      normalBias: 0.0016,
      stabilizeCascades: true,
      shadowMaxZ: 260,
    }),
    mirrors: Object.freeze({
      enabled: true,
      widthPx: 512,
      heightPx: 384,
      maxDrawsPerMirror: 24,
      targets: ALL_MIRROR_TARGETS,
      lodBiasOffset: 1,
    }),
  }),
  handheld_low_1080p: Object.freeze({
    presetId: 'handheld_low_1080p',
    targetResolution: Object.freeze([1920, 1080] as const),
    maxActiveDrawsBudget: 750,
    maxActiveMaterialsBudget: 240,
    pipeline: Object.freeze({
      hdr: true,
      samples: 2,
      fxaaEnabled: true,
      sharpenEnabled: true,
      sharpenEdgeAmount: 0.22,
      sharpenColorAmount: 1.0,
      bloom: Object.freeze({
        enabled: true,
        threshold: 1.15,
        weight: 0.35,
        kernel: 64,
        scale: 0.35,
      }),
      colorGrading: Object.freeze({
        toneMappingEnabled: true,
        operator: 'ACES',
        exposure: 1.04,
        contrast: 1.06,
        eastTaiwanCoastalLutEnabled: true,
        eastTaiwanCoastalLutWeight: 0.32,
      }),
    }),
    csm: Object.freeze({
      enabled: true,
      numCascades: 3,
      shadowMapSizePx: 1024,
      filteringQuality: 'PCF_MEDIUM',
      splits: buildCanonicalCsmSplits(1024),
      lambda: 0.68,
      depthBias: 0.00058,
      normalBias: 0.0022,
      stabilizeCascades: true,
      shadowMaxZ: 260,
    }),
    mirrors: Object.freeze({
      enabled: true,
      widthPx: 512,
      heightPx: 384,
      maxDrawsPerMirror: 24,
      targets: ALL_MIRROR_TARGETS,
      lodBiasOffset: 2,
    }),
  }),
  headless_angle_ci: Object.freeze({
    presetId: 'headless_angle_ci',
    targetResolution: Object.freeze([1280, 720] as const),
    maxActiveDrawsBudget: 1_400,
    maxActiveMaterialsBudget: 240,
    pipeline: Object.freeze({
      hdr: true,
      samples: 1,
      fxaaEnabled: false,
      sharpenEnabled: true,
      sharpenEdgeAmount: 0.22,
      sharpenColorAmount: 1.0,
      bloom: Object.freeze({
        enabled: true,
        threshold: 1.15,
        weight: 0.35,
        kernel: 64,
        scale: 0.5,
      }),
      colorGrading: Object.freeze({
        toneMappingEnabled: true,
        operator: 'ACES',
        exposure: 1.0,
        contrast: 1.05,
        eastTaiwanCoastalLutEnabled: true,
        eastTaiwanCoastalLutWeight: 0.28,
      }),
    }),
    csm: Object.freeze({
      enabled: true,
      numCascades: 3,
      shadowMapSizePx: 2048,
      filteringQuality: 'PCF_LOW',
      splits: buildCanonicalCsmSplits(2048),
      lambda: 0.72,
      depthBias: 0.00045,
      normalBias: 0.0018,
      stabilizeCascades: true,
      shadowMaxZ: 260,
    }),
    mirrors: Object.freeze({
      enabled: true,
      widthPx: 512,
      heightPx: 384,
      maxDrawsPerMirror: 24,
      targets: ALL_MIRROR_TARGETS,
      lodBiasOffset: 1,
    }),
  }),
});

export function getAaRenderPipelinePreset(presetId: AaRenderPresetId): AaRenderPipelinePreset {
  return AA_RENDER_PIPELINE_PRESETS[presetId];
}

export type MirrorScheduleReason =
  | 'reverse_curb_override'
  | 'turn_signal_left_override'
  | 'turn_signal_right_curb_override'
  | 'hazard_curbside_cycle'
  | 'low_speed_curb_interleave'
  | 'cruise_alternating_parity';

export interface MirrorScheduleDecision {
  readonly frameIndex: number;
  readonly frameParity: 0 | 1;
  readonly activeTargets: readonly CabMirrorTargetId[];
  readonly maxDrawsPerTarget: 24;
  readonly totalMirrorDrawsCap: number;
  readonly reason: MirrorScheduleReason;
}

export function selectActiveMirrorTargets(
  frameIndex: number,
  speedKmh: number,
  turnSignal: MirrorTurnSignalState,
  gear: VehicleGearState,
): MirrorScheduleDecision {
  const safeFrame = Number.isFinite(frameIndex) ? Math.max(0, Math.trunc(frameIndex)) : 0;
  const safeSpeed = Number.isFinite(speedKmh) ? Math.max(0, speedKmh) : 0;
  const frameParity: 0 | 1 = safeFrame % 2 === 0 ? 0 : 1;

  let activeTargets: readonly CabMirrorTargetId[];
  let reason: MirrorScheduleReason;

  if (gear === 'R') {
    activeTargets =
      frameParity === 0
        ? Object.freeze(['mirror_L', 'mirror_curb_convex'])
        : Object.freeze(['mirror_R', 'mirror_curb_convex']);
    reason = 'reverse_curb_override';
  } else if (turnSignal === 'right') {
    activeTargets =
      frameParity === 0
        ? Object.freeze(['mirror_R', 'mirror_curb_convex'])
        : Object.freeze(['mirror_R', 'mirror_L']);
    reason = 'turn_signal_right_curb_override';
  } else if (turnSignal === 'left') {
    activeTargets =
      frameParity === 0
        ? Object.freeze(['mirror_L'])
        : Object.freeze(['mirror_L', 'mirror_R']);
    reason = 'turn_signal_left_override';
  } else if (turnSignal === 'hazard') {
    activeTargets =
      frameParity === 0
        ? Object.freeze(['mirror_L'])
        : Object.freeze(['mirror_R', 'mirror_curb_convex']);
    reason = 'hazard_curbside_cycle';
  } else if (safeSpeed <= 35 && safeFrame % 4 === 3) {
    activeTargets = Object.freeze(['mirror_curb_convex']);
    reason = 'low_speed_curb_interleave';
  } else {
    activeTargets =
      frameParity === 0 ? Object.freeze(['mirror_L']) : Object.freeze(['mirror_R']);
    reason = 'cruise_alternating_parity';
  }

  return Object.freeze({
    frameIndex: safeFrame,
    frameParity,
    activeTargets,
    maxDrawsPerTarget: 24,
    totalMirrorDrawsCap: activeTargets.length * 24,
    reason,
  });
}

export interface PacificAerialFogInput {
  readonly solarAzimuthDeg: number;
  readonly solarElevationDeg: number;
  readonly marineHumidity: number;
  readonly seaLevelM?: number;
}

export interface PacificAerialFogUniforms {
  readonly uFogInscatterColor: readonly [number, number, number];
  readonly uFogExtinctionColor: readonly [number, number, number];
  readonly uFogBaseDensity: number;
  readonly uFogHeightFalloffPerM: number;
  readonly uFogSeaLevelM: number;
  readonly uFogAerialStartM: number;
  readonly uFogMaxOpacity: number;
  readonly uFogSunAzimuthRad: number;
  readonly uFogSunGlareWeight: number;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) {
    return 0;
  }
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function wrapDegrees360(deg: number): number {
  if (!Number.isFinite(deg)) {
    return 90;
  }
  const m = deg % 360;
  return m < 0 ? m + 360 : m;
}

export function buildPacificAerialFogUniforms(
  input: PacificAerialFogInput,
): PacificAerialFogUniforms {
  const azimuthDeg = wrapDegrees360(input.solarAzimuthDeg);
  const elevationDeg = Number.isFinite(input.solarElevationDeg)
    ? Math.max(-30, Math.min(90, input.solarElevationDeg))
    : 35;
  const humidity = clamp01(input.marineHumidity);
  const seaLevelM = Number.isFinite(input.seaLevelM) ? (input.seaLevelM as number) : 0.0;

  const azimuthRad = (azimuthDeg * Math.PI) / 180;
  const eastAlignment = clamp01(0.5 + 0.5 * Math.sin(azimuthRad));

  const daylightT = clamp01((elevationDeg + 6) / 52);
  const goldenHourT =
    clamp01(1 - Math.abs(elevationDeg - 9) / 18) * (0.45 + 0.55 * eastAlignment);

  const nightRgb: readonly [number, number, number] = [0.09, 0.13, 0.21];
  const middayClearRgb: readonly [number, number, number] = [0.56, 0.72, 0.86];
  const middayHumidRgb: readonly [number, number, number] = [0.71, 0.79, 0.85];
  const sunriseEastRgb: readonly [number, number, number] = [0.94, 0.73, 0.54];

  const dayR = lerp(middayClearRgb[0], middayHumidRgb[0], humidity);
  const dayG = lerp(middayClearRgb[1], middayHumidRgb[1], humidity);
  const dayB = lerp(middayClearRgb[2], middayHumidRgb[2], humidity);

  const baseR = lerp(nightRgb[0], dayR, daylightT);
  const baseG = lerp(nightRgb[1], dayG, daylightT);
  const baseB = lerp(nightRgb[2], dayB, daylightT);

  const inR = clamp01(lerp(baseR, sunriseEastRgb[0], goldenHourT * 0.65));
  const inG = clamp01(lerp(baseG, sunriseEastRgb[1], goldenHourT * 0.65));
  const inB = clamp01(lerp(baseB, sunriseEastRgb[2], goldenHourT * 0.65));

  const extR = clamp01(inR * 0.78);
  const extG = clamp01(inG * 0.84);
  const extB = clamp01(inB * 0.92);

  const uFogBaseDensity = lerp(0.00055, 0.0024, humidity);
  const uFogHeightFalloffPerM = lerp(0.014, 0.0065, humidity);
  const uFogAerialStartM = lerp(55.0, 22.0, humidity);
  const uFogMaxOpacity = lerp(0.76, 0.93, humidity);
  const uFogSunGlareWeight = clamp01(
    (0.18 + 0.52 * goldenHourT + 0.2 * humidity) * (0.4 + 0.6 * eastAlignment),
  );

  return Object.freeze({
    uFogInscatterColor: Object.freeze([inR, inG, inB] as const),
    uFogExtinctionColor: Object.freeze([extR, extG, extB] as const),
    uFogBaseDensity,
    uFogHeightFalloffPerM,
    uFogSeaLevelM: seaLevelM,
    uFogAerialStartM,
    uFogMaxOpacity,
    uFogSunAzimuthRad: azimuthRad,
    uFogSunGlareWeight,
  });
}
