import type {
  EastTaiwanHighwayName,
  RoadsideEventKind,
  RoadsideEventNode,
} from './contracts.ts';

export const ROADWORK_SIGNAL_CYCLE_SEC = 25 as const;
export const ROADWORK_GREEN_DURATION_SEC = 10 as const;
export const ROADWORK_AMBER_DURATION_SEC = 3 as const;
export const ROADWORK_RED_DURATION_SEC = 12 as const;
export const ROADWORK_RED_LIGHT_PENALTY_NTD = 1800 as const;
export const ROADWORK_BANNER_LABEL = '單線雙向施工號誌管制' as const;

export const SPEED_CAMERA_WARN_DISTANCE_M = 250 as const;
export const SPEED_CAMERA_GRACE_KMH = 5 as const;
export const SPEED_CAMERA_FINE_NTD = 1200 as const;
export const SPEED_CAMERA_WARN_BANNER = '前方 250 m 測速照相' as const;
export const SPEED_CAMERA_ZONE_LABEL = '固定測速照相執法區' as const;

export const B2C_EXCEPTION_CATEGORY_LABEL = 'B2C 台灣宅配簽收突發狀況' as const;
export const B2C_RESOLUTION_CONCIERGE_LABEL = '管理室/鄰居代收' as const;
export const B2C_RESOLUTION_MART_OVERFLOW_LABEL = '爆櫃轉鄰近 8-TWELVE 寄放' as const;

export const FRAGILE_BONUS_THRESHOLD_PCT = 90 as const;
export const FRAGILE_AGRICULTURAL_BONUS_NTD = 180 as const;

export type RoadworkSignalPhase = 'green' | 'amber' | 'red';

export interface RoadworkSignalSample {
  readonly phase: RoadworkSignalPhase;
  readonly cycleTimeSec: number;
  readonly remainingPhaseSec: number;
  readonly cyclePeriodSec: 25;
  readonly bannerLabel: typeof ROADWORK_BANNER_LABEL;
}

export interface RoadworkCrossingAudit {
  readonly crossedStopLine: boolean;
  readonly crossedOnRed: boolean;
  readonly redLightPenaltyNtd: number;
}

export interface SpeedCameraZoneInput {
  readonly prevDistanceToCameraM: number;
  readonly distanceToCameraM: number;
  readonly currentSpeedKmh: number;
  readonly postedLimitKmh: 50 | 60;
  readonly alreadyTriggered?: boolean;
}

export interface SpeedCameraZoneEvaluation {
  readonly warningBannerActive: boolean;
  readonly warningBannerText: string | null;
  readonly postedLimitKmh: 50 | 60;
  readonly graceKmh: 5;
  readonly enforcementThresholdKmh: number;
  readonly cameraPassedThisStep: boolean;
  readonly cameraFlash: boolean;
  readonly fineNtd: number;
  readonly violationRowLabel: string | null;
}

export type B2cResolutionOptionId = 'concierge_or_neighbor' | 'overflow_mart_8_12';

export interface B2cDeliveryExceptionInput {
  readonly exceptionKind: 'recipient_absent' | 'smartbox_full';
  readonly hasBuildingConcierge: boolean;
  readonly codRequiredNtd: number;
  readonly preferredResolution?: B2cResolutionOptionId;
}

export interface B2cDeliveryExceptionOutcome {
  readonly categoryLabel: typeof B2C_EXCEPTION_CATEGORY_LABEL;
  readonly selectedResolutionId: B2cResolutionOptionId;
  readonly selectedResolutionLabel: string;
  readonly availableResolutions: readonly B2cResolutionOptionId[];
  readonly handlingDelaySec: number;
  readonly reputationDelta: number;
  readonly overflowStoreBrandId: 'mart_8_12' | null;
}

export type FragileCargoSpecialty =
  | '池上米'
  | '成功鬼頭刀'
  | '一般常溫包裹'
  | '一般低溫包裹';

export type ColdChainTargetMode = 'ambient' | 'chilled_3p5c' | 'frozen_minus18c';

export interface CargoIntegrityInput {
  readonly cargoSpecialty: FragileCargoSpecialty;
  readonly peakGForce: number;
  readonly gForceSpikeCount: number;
  readonly hardBrakeCount: number;
  readonly coldChainMode: ColdChainTargetMode;
  readonly compartmentTempC: number;
  readonly tempExcursionSec: number;
  readonly hasEnhancedThermalCurtain?: boolean;
}

export interface CargoIntegrityAssessment {
  readonly cargoSpecialty: FragileCargoSpecialty;
  readonly cargoIntegrityPct: number;
  readonly isFragileAgriculturalSpecialty: boolean;
  readonly qualifiesFragileBonus: boolean;
  readonly fragileBonusNtd: number;
  readonly coldChainCompliant: boolean;
}

function createMulberry32(seed: number): () => number {
  let state = (Math.trunc(seed) ^ 0x9e3779b9) >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashHighwaySalt(highway: EastTaiwanHighwayName): number {
  let h = 2166136261;
  for (let i = 0; i < highway.length; i += 1) {
    h ^= highway.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function generateSeededRoadsideEvents(
  seed: number,
  highway: EastTaiwanHighwayName,
  routeLengthM: number,
): readonly RoadsideEventNode[] {
  const safeLengthM = Number.isFinite(routeLengthM) ? Math.max(900, routeLengthM) : 3000;
  const rng = createMulberry32((Math.trunc(seed) ^ hashHighwaySalt(highway)) >>> 0);
  const kinds: readonly RoadsideEventKind[] = [
    'roadwork_signal',
    'fixed_speed_camera',
    'b2c_delivery_exception',
  ];

  const usableSpanM = safeLengthM - 400;
  const slotSpanM = usableSpanM / kinds.length;
  const nodes: RoadsideEventNode[] = [];

  for (let i = 0; i < kinds.length; i += 1) {
    const kind = kinds[i];
    if (kind === undefined) {
      continue;
    }
    const slotStartM = 220 + i * slotSpanM;
    const jitterM = Math.round((0.18 + rng() * 0.64) * slotSpanM);
    const routeOffsetM = Math.min(safeLengthM - 120, Math.round(slotStartM + jitterM));
    const postedSpeedLimitKmh: 50 | 60 =
      highway === '台30線玉長公路'
        ? 50
        : rng() < 0.45
          ? 50
          : 60;
    const signalPhaseOffsetSec = Math.round(rng() * ROADWORK_SIGNAL_CYCLE_SEC * 10) / 10;
    const b2cExceptionKind: 'recipient_absent' | 'smartbox_full' | null =
      kind === 'b2c_delivery_exception'
        ? rng() < 0.5
          ? 'recipient_absent'
          : 'smartbox_full'
        : null;

    nodes.push(
      Object.freeze({
        id: `${highway}-${kind}-${i + 1}`,
        kind,
        highway,
        routeOffsetM,
        postedSpeedLimitKmh,
        signalPhaseOffsetSec,
        redLightPenaltyNtd: kind === 'roadwork_signal' ? ROADWORK_RED_LIGHT_PENALTY_NTD : 0,
        b2cExceptionKind,
      }),
    );
  }

  return Object.freeze(nodes);
}

export function sampleRoadworkSignalState(
  elapsedSec: number,
  phaseOffsetSec = 0,
): RoadworkSignalSample {
  const safeElapsed = Number.isFinite(elapsedSec) ? elapsedSec : 0;
  const safeOffset = Number.isFinite(phaseOffsetSec) ? phaseOffsetSec : 0;
  const cycleTimeSec =
    (((safeElapsed + safeOffset) % ROADWORK_SIGNAL_CYCLE_SEC) + ROADWORK_SIGNAL_CYCLE_SEC) %
    ROADWORK_SIGNAL_CYCLE_SEC;

  if (cycleTimeSec < ROADWORK_GREEN_DURATION_SEC) {
    return Object.freeze({
      phase: 'green',
      cycleTimeSec,
      remainingPhaseSec: ROADWORK_GREEN_DURATION_SEC - cycleTimeSec,
      cyclePeriodSec: ROADWORK_SIGNAL_CYCLE_SEC,
      bannerLabel: ROADWORK_BANNER_LABEL,
    });
  }

  const amberEndSec = ROADWORK_GREEN_DURATION_SEC + ROADWORK_AMBER_DURATION_SEC;
  if (cycleTimeSec < amberEndSec) {
    return Object.freeze({
      phase: 'amber',
      cycleTimeSec,
      remainingPhaseSec: amberEndSec - cycleTimeSec,
      cyclePeriodSec: ROADWORK_SIGNAL_CYCLE_SEC,
      bannerLabel: ROADWORK_BANNER_LABEL,
    });
  }

  return Object.freeze({
    phase: 'red',
    cycleTimeSec,
    remainingPhaseSec: ROADWORK_SIGNAL_CYCLE_SEC - cycleTimeSec,
    cyclePeriodSec: ROADWORK_SIGNAL_CYCLE_SEC,
    bannerLabel: ROADWORK_BANNER_LABEL,
  });
}

export function shouldTrafficYield(
  phase: RoadworkSignalPhase,
  distanceToStopLineM: number,
  approachSpeedKmh: number,
): boolean {
  if (phase === 'green') {
    return false;
  }
  if (!Number.isFinite(distanceToStopLineM) || distanceToStopLineM < 0 || distanceToStopLineM > 70) {
    return false;
  }
  const safeSpeedKmh = Number.isFinite(approachSpeedKmh) ? Math.max(0, approachSpeedKmh) : 0;
  if (phase === 'red') {
    return true;
  }
  if (distanceToStopLineM < 3 && safeSpeedKmh > 28) {
    return false;
  }
  return distanceToStopLineM <= 55;
}

export function redLightPenaltyNtd(crossedOnRed: boolean): number {
  return crossedOnRed ? ROADWORK_RED_LIGHT_PENALTY_NTD : 0;
}

export function evaluateRoadworkStopLineCrossing(
  phase: RoadworkSignalPhase,
  prevDistToStopLineM: number,
  currDistToStopLineM: number,
  speedKmh: number,
): RoadworkCrossingAudit {
  const crossedStopLine =
    Number.isFinite(prevDistToStopLineM) &&
    Number.isFinite(currDistToStopLineM) &&
    prevDistToStopLineM > 0 &&
    currDistToStopLineM <= 0 &&
    speedKmh > 1;
  const crossedOnRed = crossedStopLine && phase === 'red';
  return Object.freeze({
    crossedStopLine,
    crossedOnRed,
    redLightPenaltyNtd: redLightPenaltyNtd(crossedOnRed),
  });
}

export function evaluateSpeedCameraZone(
  input: SpeedCameraZoneInput,
): SpeedCameraZoneEvaluation {
  const safeDistM = Number.isFinite(input.distanceToCameraM) ? input.distanceToCameraM : 9999;
  const safePrevDistM = Number.isFinite(input.prevDistanceToCameraM)
    ? input.prevDistanceToCameraM
    : safeDistM;
  const safeSpeedKmh = Number.isFinite(input.currentSpeedKmh)
    ? Math.max(0, input.currentSpeedKmh)
    : 0;
  const postedLimitKmh: 50 | 60 = input.postedLimitKmh === 60 ? 60 : 50;
  const enforcementThresholdKmh = postedLimitKmh + SPEED_CAMERA_GRACE_KMH;

  const warningBannerActive = safeDistM > 0 && safeDistM <= SPEED_CAMERA_WARN_DISTANCE_M;
  const cameraPassedThisStep =
    input.alreadyTriggered !== true && safePrevDistM > 0 && safeDistM <= 0;
  const cameraFlash = cameraPassedThisStep && safeSpeedKmh > enforcementThresholdKmh;
  const fineNtd = cameraFlash ? SPEED_CAMERA_FINE_NTD : 0;

  return Object.freeze({
    warningBannerActive,
    warningBannerText: warningBannerActive ? SPEED_CAMERA_WARN_BANNER : null,
    postedLimitKmh,
    graceKmh: SPEED_CAMERA_GRACE_KMH,
    enforcementThresholdKmh,
    cameraPassedThisStep,
    cameraFlash,
    fineNtd,
    violationRowLabel: cameraFlash
      ? `${SPEED_CAMERA_ZONE_LABEL}超速罰鍰 (${postedLimitKmh} km/h 路段)`
      : null,
  });
}

export function resolveB2cDeliveryException(
  input: B2cDeliveryExceptionInput,
): B2cDeliveryExceptionOutcome {
  const canUseConcierge =
    input.exceptionKind === 'recipient_absent' &&
    input.hasBuildingConcierge &&
    input.codRequiredNtd <= 0;

  const availableResolutions: B2cResolutionOptionId[] = canUseConcierge
    ? ['concierge_or_neighbor', 'overflow_mart_8_12']
    : ['overflow_mart_8_12'];

  const selectedResolutionId: B2cResolutionOptionId =
    input.preferredResolution !== undefined &&
    availableResolutions.includes(input.preferredResolution)
      ? input.preferredResolution
      : canUseConcierge
        ? 'concierge_or_neighbor'
        : 'overflow_mart_8_12';

  if (selectedResolutionId === 'concierge_or_neighbor') {
    return Object.freeze({
      categoryLabel: B2C_EXCEPTION_CATEGORY_LABEL,
      selectedResolutionId,
      selectedResolutionLabel: B2C_RESOLUTION_CONCIERGE_LABEL,
      availableResolutions: Object.freeze(availableResolutions),
      handlingDelaySec: 18,
      reputationDelta: 2,
      overflowStoreBrandId: null,
    });
  }

  return Object.freeze({
    categoryLabel: B2C_EXCEPTION_CATEGORY_LABEL,
    selectedResolutionId: 'overflow_mart_8_12',
    selectedResolutionLabel: B2C_RESOLUTION_MART_OVERFLOW_LABEL,
    availableResolutions: Object.freeze(availableResolutions),
    handlingDelaySec: 42,
    reputationDelta: 1,
    overflowStoreBrandId: 'mart_8_12',
  });
}

export function evaluateCargoIntegrity(
  input: CargoIntegrityInput,
): CargoIntegrityAssessment {
  const safePeakG = Number.isFinite(input.peakGForce) ? Math.max(0, input.peakGForce) : 1;
  const safeSpikes = Number.isFinite(input.gForceSpikeCount)
    ? Math.max(0, Math.trunc(input.gForceSpikeCount))
    : 0;
  const safeHardBrakes = Number.isFinite(input.hardBrakeCount)
    ? Math.max(0, Math.trunc(input.hardBrakeCount))
    : 0;
  const safeExcursionSec = Number.isFinite(input.tempExcursionSec)
    ? Math.max(0, input.tempExcursionSec)
    : 0;
  const safeTempC = Number.isFinite(input.compartmentTempC) ? input.compartmentTempC : 20;

  const excessGPenalty = Math.max(0, safePeakG - 1.15) * 14 + safeSpikes * 3.5;
  const hardBrakePenalty = safeHardBrakes * 2.8;

  let tempDeviationC = 0;
  let coldChainCompliant = true;
  if (input.coldChainMode === 'frozen_minus18c') {
    if (safeTempC > -15) {
      tempDeviationC = safeTempC - -15;
      coldChainCompliant = false;
    }
  } else if (input.coldChainMode === 'chilled_3p5c') {
    if (safeTempC > 6.5) {
      tempDeviationC = safeTempC - 6.5;
      coldChainCompliant = false;
    } else if (safeTempC < 0) {
      tempDeviationC = Math.abs(safeTempC);
      coldChainCompliant = false;
    }
  }

  if (safeExcursionSec > 45 && input.coldChainMode !== 'ambient') {
    coldChainCompliant = false;
  }

  const curtainFactor = input.hasEnhancedThermalCurtain === true ? 0.65 : 1.0;
  const thermalPenalty =
    input.coldChainMode === 'ambient'
      ? 0
      : (tempDeviationC * 2.4 + (safeExcursionSec / 30) * 2.2) * curtainFactor;

  const rawIntegrity = 100 - excessGPenalty - hardBrakePenalty - thermalPenalty;
  const clampedIntegrity = Math.max(0, Math.min(100, Math.round(rawIntegrity * 100) / 100));

  const isFragileAgriculturalSpecialty =
    input.cargoSpecialty === '池上米' || input.cargoSpecialty === '成功鬼頭刀';
  const qualifiesFragileBonus =
    isFragileAgriculturalSpecialty && clampedIntegrity >= FRAGILE_BONUS_THRESHOLD_PCT;

  return Object.freeze({
    cargoSpecialty: input.cargoSpecialty,
    cargoIntegrityPct: clampedIntegrity,
    isFragileAgriculturalSpecialty,
    qualifiesFragileBonus,
    fragileBonusNtd: qualifiesFragileBonus ? FRAGILE_AGRICULTURAL_BONUS_NTD : 0,
    coldChainCompliant,
  });
}
