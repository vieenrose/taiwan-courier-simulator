import type { TyphoonWeatherSnapshot } from './typhoonWeatherTimeline.ts';

export const COURIER_VEHICLE_CLASSES = ['T0', 'T1', 'T2A', 'T2B'] as const;

export type CourierVehicleClass = (typeof COURIER_VEHICLE_CLASSES)[number];

export const HEAVY_COE_RIG_COUNT = 0 as const;

export interface VehicleAeroSpec {
  readonly vehicleClass: CourierVehicleClass;
  readonly labelZh: string;
  readonly sideAreaM2: number;
  readonly baseCgHeightM: number;
  readonly wheelbaseM: number;
  readonly lateralDragCoeff: number;
  readonly yawLeverOffsetM: number;
  readonly emptyMassKg: number;
  readonly maxPayloadKg: number;
}

export const VEHICLE_AERO_SPECS: Readonly<Record<CourierVehicleClass, VehicleAeroSpec>> = {
  T0: {
    vehicleClass: 'T0',
    labelZh: '125cc 宅配機車',
    sideAreaM2: 1.35,
    baseCgHeightM: 0.62,
    wheelbaseM: 1.32,
    lateralDragCoeff: 1.05,
    yawLeverOffsetM: 0.19,
    emptyMassKg: 135,
    maxPayloadKg: 45,
  },
  T1: {
    vehicleClass: 'T1',
    labelZh: '1.5噸 小型廂式貨車',
    sideAreaM2: 6.4,
    baseCgHeightM: 1.08,
    wheelbaseM: 2.65,
    lateralDragCoeff: 1.18,
    yawLeverOffsetM: 0.41,
    emptyMassKg: 1380,
    maxPayloadKg: 750,
  },
  T2A: {
    vehicleClass: 'T2A',
    labelZh: '3.5噸 標準宅配廂車',
    sideAreaM2: 13.2,
    baseCgHeightM: 1.46,
    wheelbaseM: 3.4,
    lateralDragCoeff: 1.26,
    yawLeverOffsetM: 0.58,
    emptyMassKg: 2650,
    maxPayloadKg: 1550,
  },
  T2B: {
    vehicleClass: 'T2B',
    labelZh: '5.0噸 高頂冷鏈宅配車',
    sideAreaM2: 18.6,
    baseCgHeightM: 1.78,
    wheelbaseM: 3.85,
    lateralDragCoeff: 1.34,
    yawLeverOffsetM: 0.72,
    emptyMassKg: 3350,
    maxPayloadKg: 2100,
  },
} as const;

export const COASTAL_BRIDGE_ZONES = [
  'none',
  'hualien_estuary_bridge',
  'fengbin_coastal_viaduct',
  'changbin_wave_causeway',
  'chenggong_coastal_bridge',
] as const;

export type CoastalBridgeZone = (typeof COASTAL_BRIDGE_ZONES)[number];

export const COASTAL_BRIDGE_EXPOSURE_MULTIPLIERS: Readonly<Record<CoastalBridgeZone, number>> = {
  none: 1.0,
  hualien_estuary_bridge: 1.28,
  fengbin_coastal_viaduct: 1.36,
  changbin_wave_causeway: 1.42,
  chenggong_coastal_bridge: 1.52,
} as const;

export const COASTAL_BRIDGE_LABELS_ZH: Readonly<Record<CoastalBridgeZone, string>> = {
  none: '一般平面路段',
  hualien_estuary_bridge: '花蓮溪口大橋',
  fengbin_coastal_viaduct: '豐濱海濱高架橋',
  changbin_wave_causeway: '長濱海堤棧橋',
  chenggong_coastal_bridge: '成功海濱景觀橋',
} as const;

export const PORTAL_SHEAR_ZONES = [
  'none',
  'yuchang_tunnel_east_portal',
  'yuchang_tunnel_west_portal',
] as const;

export type PortalShearZone = (typeof PORTAL_SHEAR_ZONES)[number];

export const PORTAL_SHEAR_LABELS_ZH: Readonly<Record<PortalShearZone, string>> = {
  none: '非隧道口路段',
  yuchang_tunnel_east_portal: '玉長隧道東口',
  yuchang_tunnel_west_portal: '玉長隧道西口',
} as const;

export interface CrosswindStepInput {
  readonly vehicleClass: CourierVehicleClass;
  readonly cargoFillRatio: number;
  readonly vehicleSpeedKmh: number;
  readonly vehicleHeadingDeg: number;
  readonly sustainedWindMs: number;
  readonly gustWindMs: number;
  readonly windDirectionDeg: number;
  readonly dtSec: number;
  readonly bridgeZone?: CoastalBridgeZone;
  readonly portalZone?: PortalShearZone;
  readonly distancePastPortalM?: number;
}

export interface CrosswindImpulseOutput {
  readonly vehicleClass: CourierVehicleClass;
  readonly totalMassKg: number;
  readonly effectiveCgHeightM: number;
  readonly crosswindComponentMs: number;
  readonly bridgeMultiplier: number;
  readonly portalExposureFactor: number;
  readonly portalShearSpikeActive: boolean;
  readonly lateralForceN: number;
  readonly yawTorqueNm: number;
  readonly rollMomentNm: number;
  readonly lateralImpulseNs: number;
  readonly yawImpulseNms: number;
  readonly lateralAccelMs2: number;
}

const AIR_DENSITY_KG_M3 = 1.19;

function normalizeZero(v: number): number {
  return v === 0 || Object.is(v, -0) ? 0 : v;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) {
    return min;
  }
  if (v < min) {
    return min;
  }
  if (v > max) {
    return max;
  }
  return normalizeZero(v);
}

export function computePortalShearProfile(
  portalZone: PortalShearZone,
  distancePastPortalM: number,
): {
  readonly forceExposureFactor: number;
  readonly yawAsymmetryBoost: number;
  readonly spikeActive: boolean;
} {
  if (portalZone === 'none') {
    return {
      forceExposureFactor: 1.0,
      yawAsymmetryBoost: 1.0,
      spikeActive: false,
    };
  }

  const d = Number.isFinite(distancePastPortalM) ? distancePastPortalM : 200;

  if (d < -15) {
    return {
      forceExposureFactor: 0,
      yawAsymmetryBoost: 1.0,
      spikeActive: false,
    };
  }

  if (d < 0) {
    const rampIn = clamp((d + 15) / 15, 0, 1);
    return {
      forceExposureFactor: normalizeZero(0.18 * rampIn),
      yawAsymmetryBoost: 1.0 + 0.15 * rampIn,
      spikeActive: false,
    };
  }

  const peakForceSpike = portalZone === 'yuchang_tunnel_east_portal' ? 1.88 : 1.38;
  const peakYawSpike = portalZone === 'yuchang_tunnel_east_portal' ? 2.25 : 1.52;

  if (d <= 65) {
    const u = d / 65;
    const bell = Math.sin(Math.min(1, u * 1.15) * Math.PI * 0.85);
    const forceFactor = 1.0 + (peakForceSpike - 1.0) * Math.max(0.25, bell);
    const yawBoost = 1.0 + (peakYawSpike - 1.0) * Math.max(0.3, bell);
    return {
      forceExposureFactor: normalizeZero(Number(forceFactor.toFixed(4))),
      yawAsymmetryBoost: normalizeZero(Number(yawBoost.toFixed(4))),
      spikeActive: true,
    };
  }

  if (d <= 140) {
    const decay01 = (d - 65) / 75;
    const tailForce = 1.0 + (peakForceSpike - 1.0) * 0.25 * (1 - decay01);
    const tailYaw = 1.0 + (peakYawSpike - 1.0) * 0.3 * (1 - decay01);
    return {
      forceExposureFactor: normalizeZero(Number(tailForce.toFixed(4))),
      yawAsymmetryBoost: normalizeZero(Number(tailYaw.toFixed(4))),
      spikeActive: decay01 < 0.35,
    };
  }

  return {
    forceExposureFactor: 1.0,
    yawAsymmetryBoost: 1.0,
    spikeActive: false,
  };
}

export function stepCrosswindImpulse(input: CrosswindStepInput): CrosswindImpulseOutput {
  const spec = VEHICLE_AERO_SPECS[input.vehicleClass];
  const fill01 = clamp(input.cargoFillRatio, 0, 1);
  const dtSec = clamp(input.dtSec, 0, 5);
  const sustainedMs = Math.max(0, Number.isFinite(input.sustainedWindMs) ? input.sustainedWindMs : 0);
  const gustMs = Math.max(0, Number.isFinite(input.gustWindMs) ? input.gustWindMs : 0);
  const effectiveWindSpeedMs = Math.max(sustainedMs, 0.35 * sustainedMs + 0.65 * gustMs);

  const totalMassKg = normalizeZero(Number((spec.emptyMassKg + spec.maxPayloadKg * fill01).toFixed(3)));
  const effectiveCgHeightM = normalizeZero(
    Number((spec.baseCgHeightM * (1 + 0.14 * fill01)).toFixed(4)),
  );

  const bridgeZone = input.bridgeZone ?? 'none';
  const portalZone = input.portalZone ?? 'none';
  const bridgeMultiplier = COASTAL_BRIDGE_EXPOSURE_MULTIPLIERS[bridgeZone];
  const portalProfile = computePortalShearProfile(portalZone, input.distancePastPortalM ?? 200);

  if (sustainedMs === 0 && gustMs === 0) {
    return {
      vehicleClass: input.vehicleClass,
      totalMassKg,
      effectiveCgHeightM,
      crosswindComponentMs: 0,
      bridgeMultiplier,
      portalExposureFactor: portalProfile.forceExposureFactor,
      portalShearSpikeActive: false,
      lateralForceN: 0,
      yawTorqueNm: 0,
      rollMomentNm: 0,
      lateralImpulseNs: 0,
      yawImpulseNms: 0,
      lateralAccelMs2: 0,
    };
  }

  const relAngleRad = ((input.windDirectionDeg - input.vehicleHeadingDeg) * Math.PI) / 180;
  const sinAngle = Math.sin(relAngleRad);
  const crosswindComponentMs = normalizeZero(effectiveWindSpeedMs * sinAngle);

  if (Math.abs(crosswindComponentMs) < 1e-9 || portalProfile.forceExposureFactor === 0) {
    return {
      vehicleClass: input.vehicleClass,
      totalMassKg,
      effectiveCgHeightM,
      crosswindComponentMs: 0,
      bridgeMultiplier,
      portalExposureFactor: portalProfile.forceExposureFactor,
      portalShearSpikeActive: false,
      lateralForceN: 0,
      yawTorqueNm: 0,
      rollMomentNm: 0,
      lateralImpulseNs: 0,
      yawImpulseNms: 0,
      lateralAccelMs2: 0,
    };
  }

  const vehicleSpeedMs = clamp(input.vehicleSpeedKmh, 0, 160) / 3.6;
  const forwardAeroCoupling = 1 + 0.012 * vehicleSpeedMs;
  const cargoBoxCoupling = 1 + 0.09 * fill01;
  const cgElevationFactor = 0.85 + 0.18 * effectiveCgHeightM;

  const sign = crosswindComponentMs >= 0 ? 1 : -1;
  const dynamicPressurePa = 0.5 * AIR_DENSITY_KG_M3 * crosswindComponentMs * crosswindComponentMs;

  const rawLateralForceMag =
    dynamicPressurePa *
    spec.sideAreaM2 *
    spec.lateralDragCoeff *
    cgElevationFactor *
    cargoBoxCoupling *
    forwardAeroCoupling *
    bridgeMultiplier *
    portalProfile.forceExposureFactor;

  const lateralForceN = normalizeZero(Number((sign * rawLateralForceMag).toFixed(4)));
  const effectiveYawArmM =
    spec.yawLeverOffsetM * (0.9 + 0.22 * effectiveCgHeightM) * portalProfile.yawAsymmetryBoost;
  const yawTorqueNm = normalizeZero(Number((lateralForceN * effectiveYawArmM).toFixed(4)));
  const rollMomentNm = normalizeZero(Number((lateralForceN * effectiveCgHeightM).toFixed(4)));
  const lateralImpulseNs = normalizeZero(Number((lateralForceN * dtSec).toFixed(4)));
  const yawImpulseNms = normalizeZero(Number((yawTorqueNm * dtSec).toFixed(4)));
  const lateralAccelMs2 = normalizeZero(Number((lateralForceN / Math.max(1, totalMassKg)).toFixed(5)));

  return {
    vehicleClass: input.vehicleClass,
    totalMassKg,
    effectiveCgHeightM,
    crosswindComponentMs: normalizeZero(Number(crosswindComponentMs.toFixed(4))),
    bridgeMultiplier,
    portalExposureFactor: portalProfile.forceExposureFactor,
    portalShearSpikeActive: portalProfile.spikeActive,
    lateralForceN,
    yawTorqueNm,
    rollMomentNm,
    lateralImpulseNs,
    yawImpulseNms,
    lateralAccelMs2,
  };
}

export function stepCrosswindFromWeather(
  weather: TyphoonWeatherSnapshot,
  params: {
    readonly vehicleClass: CourierVehicleClass;
    readonly cargoFillRatio: number;
    readonly vehicleSpeedKmh: number;
    readonly vehicleHeadingDeg: number;
    readonly dtSec: number;
    readonly bridgeZone?: CoastalBridgeZone;
    readonly portalZone?: PortalShearZone;
    readonly distancePastPortalM?: number;
  },
): CrosswindImpulseOutput {
  return stepCrosswindImpulse({
    vehicleClass: params.vehicleClass,
    cargoFillRatio: params.cargoFillRatio,
    vehicleSpeedKmh: params.vehicleSpeedKmh,
    vehicleHeadingDeg: params.vehicleHeadingDeg,
    sustainedWindMs: weather.sustainedWindMs,
    gustWindMs: weather.gustWindMs,
    windDirectionDeg: weather.windDirectionDeg,
    dtSec: params.dtSec,
    ...(params.bridgeZone !== undefined ? { bridgeZone: params.bridgeZone } : {}),
    ...(params.portalZone !== undefined ? { portalZone: params.portalZone } : {}),
    ...(params.distancePastPortalM !== undefined
      ? { distancePastPortalM: params.distancePastPortalM }
      : {}),
  });
}
