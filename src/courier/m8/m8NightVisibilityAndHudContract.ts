import type {
  DrivetrainGear,
  HeadlightBeamMode,
  M8ReeferHudInput,
  M8RouteNavHudInput,
  M8TunnelHudInput,
  M8UnifiedHudSnapshot,
  M8VehicleHudInput,
} from './m8Types.ts';
import {
  normalizeClockMinutes,
  worstExcursionStage,
} from './m8DualZoneThermalSim.ts';

export const NIGHT_HIGHWAY_EYE_ADAPTATION = 0.42 as const;
export const SODIUM_TUNNEL_EYE_ADAPTATION = 0.86 as const;
export const TUNNEL_ADAPTATION_RAMP_M = 160.0 as const;
export const TUNNEL_EXIT_RECOVERY_M = 180.0 as const;
export const ONCOMING_GLARE_COURTESY_DIST_M = 180.0 as const;

function clamp(val: number, minVal: number, maxVal: number): number {
  if (val < minVal) {
    return minVal;
  }
  if (val > maxVal) {
    return maxVal;
  }
  return val;
}

export interface NocturnalLuminanceSchedule {
  readonly skyLuminanceNorm: number;
  readonly fogLuminanceNorm: number;
  readonly phaseLabel: 'dusk_golden' | 'nautical_twilight' | 'deep_night';
}

export function computeNocturnalLuminanceSchedule(
  clockMin: number,
): NocturnalLuminanceSchedule {
  const c = normalizeClockMinutes(clockMin);

  // Convert 17:30..02:30 (1050..1440 + 0..150) into night elapsed minutes 0..540
  if (c >= 1050 || c <= 150) {
    const nightElapsedMin = c >= 1050 ? c - 1050 : c + 390;
    if (nightElapsedMin <= 60) {
      // 17:30 -> 18:30 dusk decay 0.44 -> 0.16
      const t = nightElapsedMin / 60.0;
      const sky = 0.44 - 0.28 * t;
      return {
        skyLuminanceNorm: sky,
        fogLuminanceNorm: 0.34 - 0.18 * t,
        phaseLabel: 'dusk_golden',
      };
    }
    if (nightElapsedMin <= 135) {
      // 18:30 -> 19:45 nautical twilight 0.16 -> 0.05
      const t = (nightElapsedMin - 60.0) / 75.0;
      const sky = 0.16 - 0.11 * t;
      return {
        skyLuminanceNorm: sky,
        fogLuminanceNorm: 0.16 - 0.09 * t,
        phaseLabel: 'nautical_twilight',
      };
    }
    // 19:45 -> 02:30 deep Pacific / Rift Valley night
    const midnightTrough = Math.min(1.0, (nightElapsedMin - 135.0) / 240.0);
    const sky = 0.05 - 0.01 * midnightTrough;
    return {
      skyLuminanceNorm: sky,
      fogLuminanceNorm: 0.07 - 0.012 * midnightTrough,
      phaseLabel: 'deep_night',
    };
  }

  // Daytime fallback outside 17:30-02:30
  return {
    skyLuminanceNorm: 0.85,
    fogLuminanceNorm: 0.62,
    phaseLabel: 'dusk_golden',
  };
}

export function computeNightTunnelEyeAdaptation(
  tunnel: Pick<
    M8TunnelHudInput,
    'inTunnelBore' | 'boreLengthM' | 'distanceIntoBoreM' | 'distanceSinceExitM'
  >,
): number {
  if (tunnel.inTunnelBore) {
    const clampedInto = clamp(
      tunnel.distanceIntoBoreM,
      0,
      Math.max(1, tunnel.boreLengthM),
    );
    const ramp = clamp(clampedInto / TUNNEL_ADAPTATION_RAMP_M, 0, 1.0);
    // Smoothstep ramp from 0.42 dark highway into 0.86 sodium-lit bore
    const smooth = ramp * ramp * (3.0 - 2.0 * ramp);
    return (
      NIGHT_HIGHWAY_EYE_ADAPTATION +
      (SODIUM_TUNNEL_EYE_ADAPTATION - NIGHT_HIGHWAY_EYE_ADAPTATION) * smooth
    );
  }

  if (tunnel.distanceSinceExitM !== null && tunnel.distanceSinceExitM >= 0) {
    const recovery = clamp(
      tunnel.distanceSinceExitM / TUNNEL_EXIT_RECOVERY_M,
      0,
      1.0,
    );
    const smooth = recovery * recovery * (3.0 - 2.0 * recovery);
    return (
      SODIUM_TUNNEL_EYE_ADAPTATION -
      (SODIUM_TUNNEL_EYE_ADAPTATION - NIGHT_HIGHWAY_EYE_ADAPTATION) * smooth
    );
  }

  return NIGHT_HIGHWAY_EYE_ADAPTATION;
}

export interface HeadlightComplianceEval {
  readonly activeBeam: HeadlightBeamMode;
  readonly advisoryBeam: HeadlightBeamMode;
  readonly beamCompliant: boolean;
  readonly glareCourtesyViolation: boolean;
}

export function evaluateHeadlightBeamCompliance(
  requestedBeam: HeadlightBeamMode,
  inTunnelBore: boolean,
  oncomingTrafficDistM: number | null,
  streetLitUrbanZone: boolean,
): HeadlightComplianceEval {
  const oncomingWithinGlareZone =
    oncomingTrafficDistM !== null &&
    oncomingTrafficDistM >= 0 &&
    oncomingTrafficDistM <= ONCOMING_GLARE_COURTESY_DIST_M;

  const mustDipLowBeam =
    inTunnelBore || streetLitUrbanZone || oncomingWithinGlareZone;
  const advisoryBeam: HeadlightBeamMode = mustDipLowBeam
    ? 'low_beam'
    : 'high_beam';

  const glareCourtesyViolation =
    requestedBeam === 'high_beam' && mustDipLowBeam;
  const beamCompliant = !glareCourtesyViolation;

  return {
    activeBeam: requestedBeam,
    advisoryBeam,
    beamCompliant,
    glareCourtesyViolation,
  };
}

export function formatDualZoneHudTempText(
  frozenTempC: number,
  chilledTempC: number,
): string {
  const fRounded = Math.round(frozenTempC * 10) / 10;
  const cRounded = Math.round(chilledTempC * 10) / 10;
  const fSign = fRounded > 0 ? '+' : '';
  const cSign = cRounded >= 0 ? '+' : '';
  const normalizedFrozen = Object.is(fRounded, -0) ? 0 : fRounded;
  const normalizedChilled = Object.is(cRounded, -0) ? 0 : cRounded;
  return `冷凍 ${fSign}${normalizedFrozen.toFixed(1)}°C / 冷藏 ${cSign}${normalizedChilled.toFixed(1)}°C`;
}

export function formatInsideBoreRemainingText(tunnel: M8TunnelHudInput): string {
  const totalLen = Math.max(0, tunnel.boreLengthM);
  const intoM = clamp(tunnel.distanceIntoBoreM, 0, totalLen);
  const remainingM = Math.max(0, Math.round(totalLen - intoM));
  const portalSuffix = tunnel.heading === 'westbound' ? '西口' : '東口';
  return `出${tunnel.tunnelNameZhTw}${portalSuffix} · 剩餘 ${String(remainingM)} m`;
}

function resolveCanonicalPitStopGear(
  gear: DrivetrainGear,
  inPitStop: boolean,
): DrivetrainGear {
  if (!inPitStop) {
    return gear;
  }
  return gear === 'N' ? 'N' : 'P';
}

export function buildM8UnifiedHudSnapshot(
  vehicle: M8VehicleHudInput,
  reefer: M8ReeferHudInput,
  tunnel: M8TunnelHudInput,
  nav: M8RouteNavHudInput,
): M8UnifiedHudSnapshot {
  const canonicalGear = resolveCanonicalPitStopGear(
    vehicle.gear,
    vehicle.inPitStop,
  );
  const canonicalFuelPct = Math.round(clamp(vehicle.fuelPct, 0, 100) * 10) / 10;
  const canonicalFuelText = `${canonicalFuelPct.toFixed(1)}%`;

  const rawGradePct = vehicle.inPitStop
    ? 0.0
    : Math.round(clamp(vehicle.gradePct, -25.0, 25.0) * 10) / 10;
  const canonicalGradePct = Object.is(rawGradePct, -0) ? 0.0 : rawGradePct;
  const gradeSign = canonicalGradePct > 0 ? '+' : '';
  const canonicalGradeText = `${gradeSign}${canonicalGradePct.toFixed(1)}%`;

  const canonicalSpeedKmh = vehicle.inPitStop
    ? 0
    : Math.max(0, Math.round(vehicle.speedKmh));
  const speedKmhText = `${String(canonicalSpeedKmh)} km/h`;

  const canonicalDualZoneText = formatDualZoneHudTempText(
    reefer.frozenCoreTempC,
    reefer.chilledCoreTempC,
  );

  const lum = computeNocturnalLuminanceSchedule(vehicle.clockMin);
  const eyeAdaptationExposure = computeNightTunnelEyeAdaptation(tunnel);
  const beamEval = evaluateHeadlightBeamCompliance(
    vehicle.requestedBeam,
    tunnel.inTunnelBore,
    vehicle.oncomingTrafficDistM,
    vehicle.streetLitUrbanZone,
  );

  const navBannerText = tunnel.inTunnelBore
    ? formatInsideBoreRemainingText(tunnel)
    : `前往 ${nav.nextStopNameZhTw} · 剩餘 ${String(Math.max(0, Math.round(nav.remainingRouteMeters)))} m`;

  const worstStage = worstExcursionStage(
    reefer.frozenStage,
    reefer.chilledStage,
  );
  const compressorFuelText = `+${Math.max(0, reefer.extraFuelLph).toFixed(2)} L/h`;

  return {
    canonicalGear,
    canonicalFuelPct,
    canonicalFuelText,
    canonicalGradePct,
    canonicalGradeText,
    canonicalDualZoneText,
    skyLuminanceNorm: lum.skyLuminanceNorm,
    fogLuminanceNorm: lum.fogLuminanceNorm,
    eyeAdaptationExposure,
    activeBeam: beamEval.activeBeam,
    advisoryBeam: beamEval.advisoryBeam,
    beamCompliant: beamEval.beamCompliant,
    glareCourtesyViolation: beamEval.glareCourtesyViolation,
    courierDrivingPill: {
      domId: '#courierDrivingPill',
      gear: canonicalGear,
      speedKmhText,
      fuelPct: canonicalFuelPct,
      fuelText: canonicalFuelText,
      beamMode: beamEval.activeBeam,
    },
    courierMountainTelemetry: {
      domId: '#courierMountainTelemetry',
      gear: canonicalGear,
      fuelPct: canonicalFuelPct,
      fuelText: canonicalFuelText,
      gradePct: canonicalGradePct,
      gradeText: canonicalGradeText,
      navStatusText: navBannerText,
    },
    courierColdChainPill: {
      domId: '#courierColdChainPill',
      dualZoneTempText: canonicalDualZoneText,
      reeferMode: reefer.mode,
      worstStage,
      doorAlarmActive: reefer.doorAlarmActive,
      compressorFuelText,
    },
    cockpitMfd: {
      gear: canonicalGear,
      fuelPct: canonicalFuelPct,
      fuelText: canonicalFuelText,
      gradePct: canonicalGradePct,
      gradeText: canonicalGradeText,
      dualZoneTempText: canonicalDualZoneText,
      navBannerText,
    },
  };
}
