/**
 * Taiwan Courier Simulator (台灣宅配模擬器) — v1.1-dev Milestone 7
 * MOTC `玉長隧道` (2,660 m) Headlight, Speed, Lane-Change, Spacing & Eye-Adaptation Enforcer.
 */

import {
  YUCHANG_HEADLIGHT_VIOLATION_NTD,
  YUCHANG_LANE_CHANGE_VIOLATION_NTD,
  YUCHANG_PRE_PORTAL_LIGHT_PROMPT_M,
  YUCHANG_SAFE_FOLLOWING_DISTANCE_M,
  YUCHANG_SPEED_VIOLATION_NTD,
  YUCHANG_TUNNEL_BORE_LENGTH_M,
  YUCHANG_TUNNEL_ENFORCEMENT_KMH,
  YUCHANG_TUNNEL_SPEED_GRACE_KMH,
  YUCHANG_TUNNEL_SPEED_LIMIT_KMH,
  type TunnelComplianceBadgeState,
  type TunnelComplianceRule,
  type TunnelComplianceState,
  type TunnelComplianceStepInput,
  type TunnelViolationEvent,
} from './contracts.ts';

const YUCHANG_COMPLIANCE_RULE: TunnelComplianceRule = Object.freeze({
  corridorId: 'TA30_YUCHANG_CROSSING',
  tunnelNameZh: '玉長隧道',
  boreLengthM: YUCHANG_TUNNEL_BORE_LENGTH_M,
  speedLimitKmh: YUCHANG_TUNNEL_SPEED_LIMIT_KMH,
  speedGraceKmh: YUCHANG_TUNNEL_SPEED_GRACE_KMH,
  enforcementThresholdKmh: YUCHANG_TUNNEL_ENFORCEMENT_KMH,
  prePortalLightPromptM: YUCHANG_PRE_PORTAL_LIGHT_PROMPT_M,
  headlightViolationNtd: YUCHANG_HEADLIGHT_VIOLATION_NTD,
  speedViolationNtd: YUCHANG_SPEED_VIOLATION_NTD,
  laneChangeViolationNtd: YUCHANG_LANE_CHANGE_VIOLATION_NTD,
  safeFollowingDistanceM: YUCHANG_SAFE_FOLLOWING_DISTANCE_M,
  mandatoryHeadlightSignZh: '請開頭燈',
  noLaneChangeSignZh: '禁變換車道',
});

export function getYuchangTunnelComplianceRule(): TunnelComplianceRule {
  return YUCHANG_COMPLIANCE_RULE;
}

function clamp01(value: number): number {
  if (value <= 0) {
    return 0;
  }
  if (value >= 1) {
    return 1;
  }
  return value;
}

function smoothStep01(edge0: number, edge1: number, x: number): number {
  if (edge1 === edge0) {
    return x < edge0 ? 0 : 1;
  }
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Computes continuous, smooth portal eye-adaptation luminance factor in `[0, 1]`.
 * Transitions smoothly from exterior daylight (1.0) through pre-portal canopy shadow (0.76),
 * entry bore adaptation (down to 0.36 interior bore steady-state), and exit glare adaptation back to 1.0.
 */
export function computePortalEyeAdaptationLuminance(
  signedDistanceFromEntryPortalM: number,
  boreLengthM: number = YUCHANG_TUNNEL_BORE_LENGTH_M,
  exteriorDaylightFactor: number = 1.0,
): number {
  const ext = clamp01(exteriorDaylightFactor);
  const interiorTarget = 0.36;
  const portalThresholdLuminance = Math.max(interiorTarget, ext * 0.76);
  const exitThresholdLuminance = Math.max(interiorTarget, ext * 0.88);
  const d = signedDistanceFromEntryPortalM;

  if (d <= -YUCHANG_PRE_PORTAL_LIGHT_PROMPT_M) {
    return Math.round(ext * 10000) / 10000;
  }
  if (d < 0) {
    const t = smoothStep01(-YUCHANG_PRE_PORTAL_LIGHT_PROMPT_M, 0, d);
    const val = ext + (portalThresholdLuminance - ext) * t;
    return Math.round(clamp01(val) * 10000) / 10000;
  }

  const entryAdaptSpanM = 220;
  const exitAdaptStartM = Math.max(entryAdaptSpanM, boreLengthM - 220);

  if (d <= entryAdaptSpanM) {
    const t = smoothStep01(0, entryAdaptSpanM, d);
    const val = portalThresholdLuminance + (interiorTarget - portalThresholdLuminance) * t;
    return Math.round(clamp01(val) * 10000) / 10000;
  }
  if (d < exitAdaptStartM) {
    return interiorTarget;
  }
  if (d <= boreLengthM) {
    const t = smoothStep01(exitAdaptStartM, boreLengthM, d);
    const val = interiorTarget + (exitThresholdLuminance - interiorTarget) * t;
    return Math.round(clamp01(val) * 10000) / 10000;
  }

  const postExitRecoveryEndM = boreLengthM + YUCHANG_PRE_PORTAL_LIGHT_PROMPT_M;
  if (d < postExitRecoveryEndM) {
    const t = smoothStep01(boreLengthM, postExitRecoveryEndM, d);
    const val = exitThresholdLuminance + (ext - exitThresholdLuminance) * t;
    return Math.round(clamp01(val) * 10000) / 10000;
  }

  return Math.round(ext * 10000) / 10000;
}

export function createInitialTunnelComplianceState(): TunnelComplianceState {
  return Object.freeze({
    signedDistanceFromEntryPortalM: -500,
    inPrePortalZone: false,
    inTunnelBore: false,
    distanceInsideBoreM: 0,
    headlightsOn: true,
    prePortalLightPromptActive: false,
    speedKmh: 0,
    isSpeedGraceWarning: false,
    isOverspeedEnforced: false,
    followingDistanceM: null,
    isFollowingDistanceSafe: true,
    eyeAdaptationLuminance: 1.0,
    badgeState: '合規 ✓',
    stepViolations: Object.freeze([]),
    totalViolationsCount: 0,
    totalPenaltyNtd: 0,
    headlightFineLatchedInBore: false,
    speedFineLatchedInBore: false,
  });
}

export function resolveTunnelComplianceBadge(params: {
  readonly inPrePortalZone: boolean;
  readonly inTunnelBore: boolean;
  readonly headlightsOn: boolean;
  readonly speedKmh: number;
  readonly laneChangeExecuted: boolean;
}): TunnelComplianceBadgeState {
  if (params.inTunnelBore && params.laneChangeExecuted) {
    return '禁止變換車道';
  }
  if ((params.inPrePortalZone || params.inTunnelBore) && !params.headlightsOn) {
    return '請立即開頭燈';
  }
  if (params.inTunnelBore && params.speedKmh > YUCHANG_TUNNEL_SPEED_LIMIT_KMH) {
    return '隧道超速警戒';
  }
  return '合規 ✓';
}

export function stepTunnelCompliance(
  prevState: TunnelComplianceState,
  input: TunnelComplianceStepInput,
): TunnelComplianceState {
  const d = input.signedDistanceFromEntryPortalM;
  const inPrePortalZone = d >= -YUCHANG_PRE_PORTAL_LIGHT_PROMPT_M && d < 0;
  const inTunnelBore = d >= 0 && d <= YUCHANG_TUNNEL_BORE_LENGTH_M;
  const distanceInsideBoreM = inTunnelBore ? Math.round(d * 100) / 100 : 0;

  const prePortalLightPromptActive = inPrePortalZone && !input.headlightsOn;
  const isSpeedGraceWarning =
    inTunnelBore &&
    input.speedKmh > YUCHANG_TUNNEL_SPEED_LIMIT_KMH &&
    input.speedKmh <= YUCHANG_TUNNEL_ENFORCEMENT_KMH;
  const isOverspeedEnforced = inTunnelBore && input.speedKmh > YUCHANG_TUNNEL_ENFORCEMENT_KMH;

  const isFollowingDistanceSafe =
    !inTunnelBore ||
    input.followingDistanceM === null ||
    input.followingDistanceM >= YUCHANG_SAFE_FOLLOWING_DISTANCE_M;

  let headlightFineLatched = inTunnelBore ? prevState.headlightFineLatchedInBore : false;
  let speedFineLatched = inTunnelBore ? prevState.speedFineLatchedInBore : false;

  if (inTunnelBore && input.speedKmh <= YUCHANG_TUNNEL_SPEED_LIMIT_KMH) {
    speedFineLatched = false;
  }
  if (inTunnelBore && input.headlightsOn) {
    headlightFineLatched = false;
  }

  const stepViolations: TunnelViolationEvent[] = [];

  if (inTunnelBore && !input.headlightsOn && !headlightFineLatched) {
    headlightFineLatched = true;
    stepViolations.push(
      Object.freeze({
        kind: 'HEADLIGHT_OFF_IN_BORE',
        fineNtd: YUCHANG_HEADLIGHT_VIOLATION_NTD,
        timestampMs: input.timestampMs,
        distanceInsideBoreM,
        measuredSpeedKmh: input.speedKmh,
        messageZh: `玉長隧道內未依規定開啟頭燈（請開頭燈），處罰鍰 NT$ ${YUCHANG_HEADLIGHT_VIOLATION_NTD}`,
      }),
    );
  }

  if (isOverspeedEnforced && !speedFineLatched) {
    speedFineLatched = true;
    stepViolations.push(
      Object.freeze({
        kind: 'TUNNEL_OVERSPEED',
        fineNtd: YUCHANG_SPEED_VIOLATION_NTD,
        timestampMs: input.timestampMs,
        distanceInsideBoreM,
        measuredSpeedKmh: input.speedKmh,
        messageZh: `玉長隧道超速違規（限速 ${YUCHANG_TUNNEL_SPEED_LIMIT_KMH} km/h，實測 ${Math.round(input.speedKmh * 10) / 10} km/h），處罰鍰 NT$ ${YUCHANG_SPEED_VIOLATION_NTD}`,
      }),
    );
  }

  if (inTunnelBore && input.laneChangeExecuted) {
    stepViolations.push(
      Object.freeze({
        kind: 'ILLEGAL_LANE_CHANGE',
        fineNtd: YUCHANG_LANE_CHANGE_VIOLATION_NTD,
        timestampMs: input.timestampMs,
        distanceInsideBoreM,
        measuredSpeedKmh: input.speedKmh,
        messageZh: `玉長隧道雙白實線禁變換車道違規，處罰鍰 NT$ ${YUCHANG_LANE_CHANGE_VIOLATION_NTD}`,
      }),
    );
  }

  let stepFineSum = 0;
  for (const v of stepViolations) {
    stepFineSum += v.fineNtd;
  }

  const badgeState = resolveTunnelComplianceBadge({
    inPrePortalZone,
    inTunnelBore,
    headlightsOn: input.headlightsOn,
    speedKmh: input.speedKmh,
    laneChangeExecuted: input.laneChangeExecuted,
  });

  const daylight = input.exteriorDaylightFactor ?? 1.0;
  const eyeAdaptationLuminance = computePortalEyeAdaptationLuminance(
    d,
    YUCHANG_TUNNEL_BORE_LENGTH_M,
    daylight,
  );

  return Object.freeze({
    signedDistanceFromEntryPortalM: d,
    inPrePortalZone,
    inTunnelBore,
    distanceInsideBoreM,
    headlightsOn: input.headlightsOn,
    prePortalLightPromptActive,
    speedKmh: input.speedKmh,
    isSpeedGraceWarning,
    isOverspeedEnforced,
    followingDistanceM: input.followingDistanceM,
    isFollowingDistanceSafe,
    eyeAdaptationLuminance,
    badgeState,
    stepViolations: Object.freeze(stepViolations),
    totalViolationsCount: prevState.totalViolationsCount + stepViolations.length,
    totalPenaltyNtd: prevState.totalPenaltyNtd + stepFineSum,
    headlightFineLatchedInBore: headlightFineLatched,
    speedFineLatchedInBore: speedFineLatched,
  });
}
