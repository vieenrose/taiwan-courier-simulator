/**
 * Milestone 16 (v3.1.0) — Spatially Anchored 金崙大橋 Typhoon Crosswind & Wet-Rock Debris Engine.
 * Models deterministic multi-octave lateral Pacific squall gusts (0..28 m/s) across 金崙大橋
 * (台9線 397K+250 ~ 398K+600), vehicle-class side-area roll/drift coupling (T2A/T2B 9.4 m^2,
 * T1 4.8 m^2, 125cc 1.35 m^2), and coastal rockfall wet-debris friction drops (mu 0.85 -> 0.34).
 */

import {
  DEG_TO_RAD,
  GRAVITY_MPS2,
  HEAVY_COE_RIG_COUNT,
  RAD_TO_DEG,
  clamp,
  clamp01,
  lerp,
  smoothstep,
} from './m16ScooterKinematics';

export const JINLUN_VIADUCT_START_ROUTE_M = 397250.0 as const;
export const JINLUN_VIADUCT_END_ROUTE_M = 398600.0 as const;
export const JINLUN_VIADUCT_SPAN_M = 1350.0 as const;
export const CAOPU_TUNNEL_START_ROUTE_M = 426000.0 as const;
export const CAOPU_TUNNEL_END_ROUTE_M = 430600.0 as const;
export const MAX_TYPHOON_LATERAL_WIND_MPS = 28.0 as const;
export const AIR_DENSITY_SEA_LEVEL_KG_M3 = 1.204 as const;
export const BASELINE_WET_HIGHWAY_MU = 0.85 as const;
export const WET_ROCK_DEBRIS_PATCH_MU = 0.34 as const;

export type CrosswindVehicleClass =
  | 'SCOOTER_125CC'
  | 'TRUCK_T1_FLATBED'
  | 'TRUCK_T2A_DRYBOX'
  | 'TRUCK_T2B_REEFER';

export interface VehicleAerodynamicProfile {
  readonly vehicleClass: CrosswindVehicleClass;
  readonly sideAreaM2: number;
  readonly lateralDragCoeffCy: number;
  readonly nominalMassKg: number;
  readonly pressureCenterHeightM: number;
  readonly rollAxisHeightM: number;
  readonly rollStiffnessNmPerRad: number;
  readonly rollNaturalOmegaRadS: number;
  readonly rollDampingZeta: number;
}

export const M16_VEHICLE_AERO_PROFILES: Readonly<
  Record<CrosswindVehicleClass, VehicleAerodynamicProfile>
> = Object.freeze({
  SCOOTER_125CC: Object.freeze({
    vehicleClass: 'SCOOTER_125CC',
    sideAreaM2: 1.35,
    lateralDragCoeffCy: 1.12,
    nominalMassKg: 215.0,
    pressureCenterHeightM: 0.78,
    rollAxisHeightM: 0.0,
    rollStiffnessNmPerRad: 0.0,
    rollNaturalOmegaRadS: 9.4,
    rollDampingZeta: 0.76,
  }),
  TRUCK_T1_FLATBED: Object.freeze({
    vehicleClass: 'TRUCK_T1_FLATBED',
    sideAreaM2: 4.8,
    lateralDragCoeffCy: 1.05,
    nominalMassKg: 1850.0,
    pressureCenterHeightM: 1.18,
    rollAxisHeightM: 0.42,
    rollStiffnessNmPerRad: 92000.0,
    rollNaturalOmegaRadS: 11.2,
    rollDampingZeta: 0.62,
  }),
  TRUCK_T2A_DRYBOX: Object.freeze({
    vehicleClass: 'TRUCK_T2A_DRYBOX',
    sideAreaM2: 9.4,
    lateralDragCoeffCy: 1.24,
    nominalMassKg: 3150.0,
    pressureCenterHeightM: 1.82,
    rollAxisHeightM: 0.46,
    rollStiffnessNmPerRad: 118000.0,
    rollNaturalOmegaRadS: 9.8,
    rollDampingZeta: 0.58,
  }),
  TRUCK_T2B_REEFER: Object.freeze({
    vehicleClass: 'TRUCK_T2B_REEFER',
    sideAreaM2: 9.4,
    lateralDragCoeffCy: 1.28,
    nominalMassKg: 3380.0,
    pressureCenterHeightM: 1.88,
    rollAxisHeightM: 0.46,
    rollStiffnessNmPerRad: 116000.0,
    rollNaturalOmegaRadS: 9.5,
    rollDampingZeta: 0.57,
  }),
});

export interface WetRockDebrisPatchSpec {
  readonly patchId: string;
  readonly centerRouteM: number;
  readonly halfLengthM: number;
  readonly laneCenterOffsetM: number;
  readonly halfWidthM: number;
  readonly minMu: number;
}

export const M16_WET_DEBRIS_PATCHES: readonly WetRockDebrisPatchSpec[] = Object.freeze([
  Object.freeze({
    patchId: 'TAIMALI_392K6_ROCKFALL_APRON',
    centerRouteM: 392630.0,
    halfLengthM: 42.0,
    laneCenterOffsetM: 0.4,
    halfWidthM: 2.1,
    minMu: WET_ROCK_DEBRIS_PATCH_MU,
  }),
  Object.freeze({
    patchId: 'JINLUN_NORTH_ABUTMENT_SHALE_WASH',
    centerRouteM: 397295.0,
    halfLengthM: 24.0,
    laneCenterOffsetM: 0.8,
    halfWidthM: 1.8,
    minMu: WET_ROCK_DEBRIS_PATCH_MU,
  }),
  Object.freeze({
    patchId: 'JINLUN_SOUTH_HEADLAND_GRAVEL',
    centerRouteM: 398565.0,
    halfLengthM: 28.0,
    laneCenterOffsetM: 0.6,
    halfWidthM: 1.9,
    minMu: WET_ROCK_DEBRIS_PATCH_MU,
  }),
  Object.freeze({
    patchId: 'SHANGWU_421K6_SLOPE_SEEP',
    centerRouteM: 421620.0,
    halfLengthM: 38.0,
    laneCenterOffsetM: 0.5,
    halfWidthM: 2.0,
    minMu: WET_ROCK_DEBRIS_PATCH_MU,
  }),
]);

export function computeJinlunExposureFactor(routeMeterM: number): number {
  if (!Number.isFinite(routeMeterM)) {
    return 0.0;
  }
  // Enclosed tunnel portals suppress lateral crosswind completely
  if (
    routeMeterM >= CAOPU_TUNNEL_START_ROUTE_M &&
    routeMeterM <= CAOPU_TUNNEL_END_ROUTE_M
  ) {
    return 0.0;
  }
  if (
    routeMeterM >= JINLUN_VIADUCT_START_ROUTE_M - 60.0 &&
    routeMeterM <= JINLUN_VIADUCT_END_ROUTE_M + 60.0
  ) {
    const enterRamp = smoothstep(
      JINLUN_VIADUCT_START_ROUTE_M - 60.0,
      JINLUN_VIADUCT_START_ROUTE_M + 45.0,
      routeMeterM,
    );
    const exitRamp =
      1.0 -
      smoothstep(
        JINLUN_VIADUCT_END_ROUTE_M - 45.0,
        JINLUN_VIADUCT_END_ROUTE_M + 60.0,
        routeMeterM,
      );
    // Pier-span ocean canyon venturi modulation across the 1,350 m viaduct deck
    const relM = routeMeterM - JINLUN_VIADUCT_START_ROUTE_M;
    const canyonVenturi = 0.88 + 0.12 * Math.sin((relM / 135.0) * Math.PI * 2.0);
    return clamp01(enterRamp * exitRamp * canyonVenturi);
  }
  // Secondary lower coastal exposure along open South-Link sea cliffs
  if (routeMeterM >= 391500.0 && routeMeterM <= 423500.0) {
    return 0.32;
  }
  return 0.12;
}

export function sampleTyphoonCrosswindMps(
  routeMeterM: number,
  timeSec: number,
  typhoonIntensity01: number,
  seedPhaseOffsetRad: number = 0.0,
): number {
  const intensity = clamp01(typhoonIntensity01);
  if (intensity <= 0.0) {
    return 0.0;
  }
  const exposure = computeJinlunExposureFactor(routeMeterM);
  if (exposure <= 0.0) {
    return 0.0;
  }

  const t = Number.isFinite(timeSec) ? timeSec : 0.0;
  const spatialPhase = (routeMeterM * 0.0085) + seedPhaseOffsetRad;

  // 4-octave deterministic Pacific squall harmonic synthesis
  const oct1 = 0.5 + 0.5 * Math.sin(2.0 * Math.PI * 0.11 * t + spatialPhase * 0.5);
  const oct2 = 0.5 + 0.5 * Math.sin(2.0 * Math.PI * 0.29 * t - spatialPhase * 1.1 + 1.3);
  const oct3 = 0.5 + 0.5 * Math.sin(2.0 * Math.PI * 0.67 * t + spatialPhase * 1.9 + 2.7);
  const oct4 = 0.5 + 0.5 * Math.sin(2.0 * Math.PI * 1.43 * t + 0.6);

  const steadyBaseMps = 13.5 * intensity;
  const gustPulseMps =
    14.5 * intensity * (0.42 * oct1 + 0.28 * oct2 + 0.19 * oct3 + 0.11 * oct4);
  return clamp(
    (steadyBaseMps + gustPulseMps) * exposure,
    0.0,
    MAX_TYPHOON_LATERAL_WIND_MPS,
  );
}

export function sampleCoastalDebrisFrictionMu(
  routeMeterM: number,
  laneLateralOffsetM: number,
  rainWetness01: number,
): number {
  const wet = clamp01(rainWetness01);
  const baselineHighwayMu = lerp(0.92, BASELINE_WET_HIGHWAY_MU, wet);

  let lowestMu = baselineHighwayMu;
  for (let i = 0; i < M16_WET_DEBRIS_PATCHES.length; i += 1) {
    const patch = M16_WET_DEBRIS_PATCHES[i];
    if (patch === undefined) {
      continue;
    }
    const dRoute = Math.abs(routeMeterM - patch.centerRouteM);
    const dLat = Math.abs(laneLateralOffsetM - patch.laneCenterOffsetM);
    if (dRoute <= patch.halfLengthM + 6.0 && dLat <= patch.halfWidthM + 0.6) {
      const longWeight = 1.0 - smoothstep(patch.halfLengthM * 0.75, patch.halfLengthM + 6.0, dRoute);
      const latWeight = 1.0 - smoothstep(patch.halfWidthM * 0.7, patch.halfWidthM + 0.6, dLat);
      const patchBlend = longWeight * latWeight;
      const wetPatchTarget = lerp(0.52, patch.minMu, Math.max(0.4, wet));
      const candidateMu = lerp(baselineHighwayMu, wetPatchTarget, patchBlend);
      if (candidateMu < lowestMu) {
        lowestMu = candidateMu;
      }
    }
  }

  return clamp(lowestMu, WET_ROCK_DEBRIS_PATCH_MU, 0.92);
}

export interface JinlunCrosswindState {
  readonly vehicleClass: CrosswindVehicleClass;
  readonly seedPhaseOffsetRad: number;
  elapsedSec: number;
  routeMeterM: number;
  exposureFactor01: number;
  lateralWindMps: number;
  aerodynamicLateralForceN: number;
  aerodynamicRollMomentNm: number;
  bodyRollRad: number;
  bodyRollVelRadS: number;
  requiredScooterCounterLeanRad: number;
  lateralDriftVelocityMps: number;
  lateralLaneOffsetM: number;
  peakBodyRollDeg: number;
  peakLateralOffsetM: number;
  surfaceFrictionMu: number;
  onJinlunViaduct: boolean;
  nanCount: number;
}

export interface JinlunCrosswindStepInput {
  readonly dtSec: number;
  readonly routeMeterM: number;
  readonly forwardSpeedMps: number;
  readonly typhoonIntensity01: number;
  readonly rainWetness01: number;
  /** Optional rider/driver active steering/counter-lean compensation in [-1..1] (+1 opposes +wind). */
  readonly driverCounterSteer01?: number | undefined;
  /** Optional exact lateral wind override (0..28 m/s) for deterministic comparative wind-tunnel probes. */
  readonly overrideLateralWindMps?: number | undefined;
  readonly payloadExtraMassKg?: number | undefined;
}

export function createJinlunCrosswindState(
  vehicleClass: CrosswindVehicleClass,
  seed: number = 1603,
): JinlunCrosswindState {
  const phase = ((Math.trunc(seed) >>> 0) % 6283) * 0.001;
  return {
    vehicleClass,
    seedPhaseOffsetRad: phase,
    elapsedSec: 0.0,
    routeMeterM: JINLUN_VIADUCT_START_ROUTE_M,
    exposureFactor01: 0.0,
    lateralWindMps: 0.0,
    aerodynamicLateralForceN: 0.0,
    aerodynamicRollMomentNm: 0.0,
    bodyRollRad: 0.0,
    bodyRollVelRadS: 0.0,
    requiredScooterCounterLeanRad: 0.0,
    lateralDriftVelocityMps: 0.0,
    lateralLaneOffsetM: 0.0,
    peakBodyRollDeg: 0.0,
    peakLateralOffsetM: 0.0,
    surfaceFrictionMu: BASELINE_WET_HIGHWAY_MU,
    onJinlunViaduct: true,
    nanCount: 0,
  };
}

export function resetJinlunCrosswindState(state: JinlunCrosswindState): void {
  state.elapsedSec = 0.0;
  state.exposureFactor01 = 0.0;
  state.lateralWindMps = 0.0;
  state.aerodynamicLateralForceN = 0.0;
  state.aerodynamicRollMomentNm = 0.0;
  state.bodyRollRad = 0.0;
  state.bodyRollVelRadS = 0.0;
  state.requiredScooterCounterLeanRad = 0.0;
  state.lateralDriftVelocityMps = 0.0;
  state.lateralLaneOffsetM = 0.0;
  state.peakBodyRollDeg = 0.0;
  state.peakLateralOffsetM = 0.0;
  state.surfaceFrictionMu = BASELINE_WET_HIGHWAY_MU;
  state.nanCount = 0;
}

export function getCrosswindBodyRollDeg(state: JinlunCrosswindState): number {
  return state.bodyRollRad * RAD_TO_DEG;
}

export function getRequiredScooterCounterLeanDeg(state: JinlunCrosswindState): number {
  return state.requiredScooterCounterLeanRad * RAD_TO_DEG;
}

export function computeInstantaneousWindLoad(
  vehicleClass: CrosswindVehicleClass,
  lateralWindMps: number,
  extraMassKg: number = 0.0,
): {
  readonly lateralForceN: number;
  readonly rollMomentNm: number;
  readonly staticRollDeg: number;
  readonly uncompensatedLatAccelMps2: number;
  readonly idealScooterCounterLeanDeg: number;
} {
  const profile = M16_VEHICLE_AERO_PROFILES[vehicleClass];
  const vWind = clamp(lateralWindMps, -MAX_TYPHOON_LATERAL_WIND_MPS, MAX_TYPHOON_LATERAL_WIND_MPS);
  const dynPressurePa = 0.5 * AIR_DENSITY_SEA_LEVEL_KG_M3 * vWind * Math.abs(vWind);
  const forceN = dynPressurePa * profile.lateralDragCoeffCy * profile.sideAreaM2;
  const leverArmM = Math.max(0.0, profile.pressureCenterHeightM - profile.rollAxisHeightM);
  const momentNm = forceN * leverArmM;
  const totalMassKg = Math.max(120.0, profile.nominalMassKg + Math.max(0.0, extraMassKg));
  const latAccel = forceN / totalMassKg;

  const staticRollRad =
    profile.rollStiffnessNmPerRad > 0.0 ? momentNm / profile.rollStiffnessNmPerRad : 0.0;
  const idealCounterLeanRad =
    vehicleClass === 'SCOOTER_125CC'
      ? clamp(Math.atan(latAccel / GRAVITY_MPS2), -34.0 * DEG_TO_RAD, 34.0 * DEG_TO_RAD)
      : 0.0;

  return {
    lateralForceN: forceN,
    rollMomentNm: momentNm,
    staticRollDeg: staticRollRad * RAD_TO_DEG,
    uncompensatedLatAccelMps2: latAccel,
    idealScooterCounterLeanDeg: idealCounterLeanRad * RAD_TO_DEG,
  };
}

export function stepJinlunCrosswind(
  state: JinlunCrosswindState,
  input: JinlunCrosswindStepInput,
): void {
  if (!Number.isFinite(input.dtSec) || input.dtSec <= 0.0) {
    return;
  }

  const profile = M16_VEHICLE_AERO_PROFILES[state.vehicleClass];
  const totalDt = Math.min(input.dtSec, 0.1);
  const substeps = Math.max(1, Math.ceil(totalDt / 0.02));
  const dt = totalDt / substeps;

  const speedMps = clamp(input.forwardSpeedMps, 0.0, 35.0);
  const counterSteer01 = clamp(input.driverCounterSteer01 ?? 0.0, -1.0, 1.0);
  const extraMassKg = clamp(input.payloadExtraMassKg ?? 0.0, 0.0, 1600.0);
  const totalMassKg = profile.nominalMassKg + extraMassKg;

  let curRouteM = Number.isFinite(input.routeMeterM)
    ? input.routeMeterM
    : state.routeMeterM;

  for (let s = 0; s < substeps; s += 1) {
    state.elapsedSec += dt;
    curRouteM += speedMps * dt;
    state.routeMeterM = curRouteM;
    state.onJinlunViaduct =
      curRouteM >= JINLUN_VIADUCT_START_ROUTE_M && curRouteM <= JINLUN_VIADUCT_END_ROUTE_M;
    state.exposureFactor01 = computeJinlunExposureFactor(curRouteM);

    const windMps =
      input.overrideLateralWindMps !== undefined && Number.isFinite(input.overrideLateralWindMps)
        ? clamp(
            input.overrideLateralWindMps,
            -MAX_TYPHOON_LATERAL_WIND_MPS,
            MAX_TYPHOON_LATERAL_WIND_MPS,
          )
        : sampleTyphoonCrosswindMps(
            curRouteM,
            state.elapsedSec,
            input.typhoonIntensity01,
            state.seedPhaseOffsetRad,
          );
    state.lateralWindMps = windMps;

    const mu = sampleCoastalDebrisFrictionMu(
      curRouteM,
      state.lateralLaneOffsetM,
      input.rainWetness01,
    );
    state.surfaceFrictionMu = mu;

    const dynPressurePa = 0.5 * AIR_DENSITY_SEA_LEVEL_KG_M3 * windMps * Math.abs(windMps);
    const forceN = dynPressurePa * profile.lateralDragCoeffCy * profile.sideAreaM2;
    const leverArmM = Math.max(0.0, profile.pressureCenterHeightM - profile.rollAxisHeightM);
    const momentNm = forceN * leverArmM;

    state.aerodynamicLateralForceN = forceN;
    state.aerodynamicRollMomentNm = momentNm;

    const windLatAccelMps2 = forceN / totalMassKg;

    if (state.vehicleClass === 'SCOOTER_125CC') {
      // 125cc scooter leans INTO the wind via rider counter-steering
      const reqLeanRad = clamp(
        Math.atan(windLatAccelMps2 / GRAVITY_MPS2),
        -34.0 * DEG_TO_RAD,
        34.0 * DEG_TO_RAD,
      );
      state.requiredScooterCounterLeanRad = reqLeanRad;

      // Active rider counter-steer lean + lane-centering feedback when counterSteer01 > 0
      const activeGain = clamp01(Math.abs(counterSteer01));
      const signMatch = counterSteer01 >= 0.0 ? 1.0 : -1.0;
      const laneHoldTrimRad =
        activeGain *
        clamp(
          0.11 * state.lateralLaneOffsetM + 0.14 * state.lateralDriftVelocityMps,
          -10.0 * DEG_TO_RAD,
          10.0 * DEG_TO_RAD,
        );
      const targetLeanIntoWindRad = clamp(
        signMatch * activeGain * reqLeanRad + laneHoldTrimRad,
        -34.0 * DEG_TO_RAD,
        34.0 * DEG_TO_RAD,
      );

      const omega = profile.rollNaturalOmegaRadS;
      const zeta = profile.rollDampingZeta;
      const rollAcc =
        omega * omega * (targetLeanIntoWindRad - state.bodyRollRad) -
        2.0 * zeta * omega * state.bodyRollVelRadS;
      state.bodyRollVelRadS += rollAcc * dt;
      state.bodyRollRad = clamp(
        state.bodyRollRad + state.bodyRollVelRadS * dt,
        -34.0 * DEG_TO_RAD,
        34.0 * DEG_TO_RAD,
      );

      const maxTireGripAccel = mu * GRAVITY_MPS2;
      const restoringAccel = clamp(
        Math.tan(state.bodyRollRad) * GRAVITY_MPS2,
        -maxTireGripAccel,
        maxTireGripAccel,
      );
      const netDriftAccel = windLatAccelMps2 - restoringAccel - 1.35 * state.lateralDriftVelocityMps;
      state.lateralDriftVelocityMps += netDriftAccel * dt;
      state.lateralLaneOffsetM = clamp(
        state.lateralLaneOffsetM + state.lateralDriftVelocityMps * dt,
        -4.5,
        4.5,
      );
    } else {
      // 4-wheel trucks (T1 / T2A / T2B): roll away from wind on suspension roll stiffness
      state.requiredScooterCounterLeanRad = 0.0;
      const targetRollRad = clamp(
        momentNm / profile.rollStiffnessNmPerRad,
        -8.5 * DEG_TO_RAD,
        8.5 * DEG_TO_RAD,
      );
      const omega = profile.rollNaturalOmegaRadS;
      const zeta = profile.rollDampingZeta;
      const rollAcc =
        omega * omega * (targetRollRad - state.bodyRollRad) -
        2.0 * zeta * omega * state.bodyRollVelRadS;
      state.bodyRollVelRadS += rollAcc * dt;
      state.bodyRollRad = clamp(
        state.bodyRollRad + state.bodyRollVelRadS * dt,
        -8.5 * DEG_TO_RAD,
        8.5 * DEG_TO_RAD,
      );

      // Tire cornering stiffness resists lateral wind sway, attenuated when mu drops on wet debris
      const gripScale = clamp(mu / BASELINE_WET_HIGHWAY_MU, 0.38, 1.1);
      const steerCorrectionAccel =
        counterSteer01 *
        (1.65 * gripScale) +
        Math.abs(counterSteer01) *
          clamp(
            -1.4 * state.lateralLaneOffsetM - 1.8 * state.lateralDriftVelocityMps,
            -2.4,
            2.4,
          );
      const passiveTireResist = -2.85 * gripScale * state.lateralDriftVelocityMps;
      const netSwayAccel = windLatAccelMps2 * 0.42 + passiveTireResist + steerCorrectionAccel;
      state.lateralDriftVelocityMps += netSwayAccel * dt;
      state.lateralLaneOffsetM = clamp(
        state.lateralLaneOffsetM + state.lateralDriftVelocityMps * dt,
        -4.5,
        4.5,
      );
    }

    const absRollDeg = Math.abs(state.bodyRollRad * RAD_TO_DEG);
    if (absRollDeg > state.peakBodyRollDeg) {
      state.peakBodyRollDeg = absRollDeg;
    }
    const absOffsetM = Math.abs(state.lateralLaneOffsetM);
    if (absOffsetM > state.peakLateralOffsetM) {
      state.peakLateralOffsetM = absOffsetM;
    }
  }

  if (
    !Number.isFinite(state.bodyRollRad) ||
    !Number.isFinite(state.lateralLaneOffsetM) ||
    !Number.isFinite(state.aerodynamicRollMomentNm)
  ) {
    state.nanCount += 1;
    state.bodyRollRad = 0.0;
    state.lateralLaneOffsetM = 0.0;
  }
}

export function getCrosswindFleetLawConstant(): typeof HEAVY_COE_RIG_COUNT {
  return HEAVY_COE_RIG_COUNT;
}
