/**
 * @file scooterDynamicsContract.ts
 * @description Milestone 2 Tier 0 125cc commercial scooter (國民商用機車) cargo contract
 * (rear insulated trunk 6 slots <=30 kg + front footboard 腳踏板載貨 1 medium box <=15 kg,
 * combined <=45 kg), lean-angle stability under 台11 crosswinds / wet asphalt / rain poncho
 * aerodynamic drag, and quick 0.4 s curb-hop dismount timing.
 */

import {
  FLEET_VEHICLE_SPECS,
  SIZE_TIER_RANK,
  type FleetVehicleTier,
  type SizeTier,
  type SurfaceCondition,
  type TempTier,
} from './fleetSpecs.ts';

export type ScooterCargoZone = 'REAR_INSULATED_TRUNK' | 'FRONT_FOOTBOARD';

export const SCOOTER_CARGO_LIMITS = Object.freeze({
  rearTrunkMaxSlots: 6,
  rearTrunkMaxMassKg: 30.0,
  frontFootboardMaxSlots: 1,
  frontFootboardMaxMassKg: 15.0,
  combinedMaxMassKg: 45.0,
  maxAllowedSizeTier: 'S90' as SizeTier,
});

export const SCOOTER_DISMOUNT_TIMING = Object.freeze({
  scooterCurbHopDismountSec: 0.4,
  scooterRemountSec: 0.45,
  compactVanDoorCycleSec: 1.1,
  boxTruckCabClimbSec: 1.35,
  reeferCabClimbSec: 1.4,
});

export interface ScooterStowedParcel {
  readonly trackingId: string;
  readonly weightKg: number;
  readonly sizeTier: SizeTier;
  readonly tempTier: TempTier;
  readonly moisturePct: number;
  readonly zone: ScooterCargoZone;
}

export interface ScooterCargoState {
  readonly rearTrunkParcels: readonly ScooterStowedParcel[];
  readonly frontFootboardParcel: ScooterStowedParcel | null;
  readonly rearTrunkLatched: boolean;
  readonly footboardRainCoverOn: boolean;
  readonly rearTrunkMassKg: number;
  readonly frontFootboardMassKg: number;
  readonly totalMassKg: number;
  readonly cgHeightM: number;
}

export function createInitialScooterCargoState(
  footboardRainCoverOn: boolean = false,
): ScooterCargoState {
  return Object.freeze({
    rearTrunkParcels: Object.freeze([]),
    frontFootboardParcel: null,
    rearTrunkLatched: true,
    footboardRainCoverOn,
    rearTrunkMassKg: 0,
    frontFootboardMassKg: 0,
    totalMassKg: 0,
    cgHeightM: 0.54,
  });
}

function computeScooterCgHeightM(rearMassKg: number, footboardMassKg: number): number {
  const baseBikeRiderMass = 193;
  const baseCgY = 0.54;
  const rearTrunkCgY = 0.92;
  const footboardCgY = 0.34;
  const totalMass = baseBikeRiderMass + rearMassKg + footboardMassKg;
  const weightedY =
    baseBikeRiderMass * baseCgY + rearMassKg * rearTrunkCgY + footboardMassKg * footboardCgY;
  return Number((weightedY / totalMass).toFixed(4));
}

export interface ScooterParcelLoadInput {
  readonly trackingId: string;
  readonly weightKg: number;
  readonly sizeTier: SizeTier;
  readonly tempTier: TempTier;
  readonly moisturePct?: number;
}

export interface ScooterLoadResult {
  readonly ok: boolean;
  readonly assignedZone: ScooterCargoZone | null;
  readonly rejectionCode:
    | 'NONE'
    | 'DUPLICATE_TRACKING_ID'
    | 'INVALID_PARCEL_MASS'
    | 'SIZE_EXCEEDS_SCOOTER_S90'
    | 'FROZEN_REQUIRES_ACTIVE_REEFER_OR_EUTECTIC'
    | 'COMBINED_45KG_LIMIT_EXCEEDED'
    | 'REAR_TRUNK_FULL_OR_OVER_30KG'
    | 'FRONT_FOOTBOARD_OCCUPIED_OR_OVER_15KG'
    | 'NO_ZONE_CAPACITY_AVAILABLE';
  readonly state: ScooterCargoState;
}

export function loadParcelOntoScooter(
  state: ScooterCargoState,
  parcel: ScooterParcelLoadInput,
  preferredZone?: ScooterCargoZone,
): ScooterLoadResult {
  if (parcel.weightKg <= 0) {
    return Object.freeze({
      ok: false,
      assignedZone: null,
      rejectionCode: 'INVALID_PARCEL_MASS',
      state,
    });
  }

  const alreadyLoaded =
    state.rearTrunkParcels.some((p) => p.trackingId === parcel.trackingId) ||
    state.frontFootboardParcel?.trackingId === parcel.trackingId;
  if (alreadyLoaded) {
    return Object.freeze({
      ok: false,
      assignedZone: null,
      rejectionCode: 'DUPLICATE_TRACKING_ID',
      state,
    });
  }

  if (SIZE_TIER_RANK[parcel.sizeTier] > SIZE_TIER_RANK[SCOOTER_CARGO_LIMITS.maxAllowedSizeTier]) {
    return Object.freeze({
      ok: false,
      assignedZone: null,
      rejectionCode: 'SIZE_EXCEEDS_SCOOTER_S90',
      state,
    });
  }

  if (parcel.tempTier === 'frozen') {
    return Object.freeze({
      ok: false,
      assignedZone: null,
      rejectionCode: 'FROZEN_REQUIRES_ACTIVE_REEFER_OR_EUTECTIC',
      state,
    });
  }

  const projectedCombined = Number((state.totalMassKg + parcel.weightKg).toFixed(3));
  if (projectedCombined > SCOOTER_CARGO_LIMITS.combinedMaxMassKg) {
    return Object.freeze({
      ok: false,
      assignedZone: null,
      rejectionCode: 'COMBINED_45KG_LIMIT_EXCEEDED',
      state,
    });
  }

  const canFitRear =
    state.rearTrunkParcels.length < SCOOTER_CARGO_LIMITS.rearTrunkMaxSlots &&
    state.rearTrunkMassKg + parcel.weightKg <= SCOOTER_CARGO_LIMITS.rearTrunkMaxMassKg;

  const canFitFootboard =
    state.frontFootboardParcel === null &&
    parcel.weightKg <= SCOOTER_CARGO_LIMITS.frontFootboardMaxMassKg &&
    parcel.tempTier === 'ambient';

  let targetZone: ScooterCargoZone | null = null;
  if (preferredZone === 'REAR_INSULATED_TRUNK') {
    if (!canFitRear) {
      return Object.freeze({
        ok: false,
        assignedZone: null,
        rejectionCode: 'REAR_TRUNK_FULL_OR_OVER_30KG',
        state,
      });
    }
    targetZone = 'REAR_INSULATED_TRUNK';
  } else if (preferredZone === 'FRONT_FOOTBOARD') {
    if (!canFitFootboard) {
      return Object.freeze({
        ok: false,
        assignedZone: null,
        rejectionCode: 'FRONT_FOOTBOARD_OCCUPIED_OR_OVER_15KG',
        state,
      });
    }
    targetZone = 'FRONT_FOOTBOARD';
  } else {
    if (parcel.sizeTier === 'S90' && parcel.tempTier === 'ambient' && canFitFootboard) {
      targetZone = 'FRONT_FOOTBOARD';
    } else if (canFitRear) {
      targetZone = 'REAR_INSULATED_TRUNK';
    } else if (canFitFootboard) {
      targetZone = 'FRONT_FOOTBOARD';
    }
  }

  if (targetZone === null) {
    return Object.freeze({
      ok: false,
      assignedZone: null,
      rejectionCode: 'NO_ZONE_CAPACITY_AVAILABLE',
      state,
    });
  }

  const stowed: ScooterStowedParcel = Object.freeze({
    trackingId: parcel.trackingId,
    weightKg: Number(parcel.weightKg.toFixed(3)),
    sizeTier: parcel.sizeTier,
    tempTier: parcel.tempTier,
    moisturePct: parcel.moisturePct ?? 0,
    zone: targetZone,
  });

  if (targetZone === 'REAR_INSULATED_TRUNK') {
    const nextRear = Object.freeze([...state.rearTrunkParcels, stowed]);
    const nextRearMass = Number((state.rearTrunkMassKg + stowed.weightKg).toFixed(3));
    const nextTotal = Number((nextRearMass + state.frontFootboardMassKg).toFixed(3));
    return Object.freeze({
      ok: true,
      assignedZone: targetZone,
      rejectionCode: 'NONE',
      state: Object.freeze({
        ...state,
        rearTrunkParcels: nextRear,
        rearTrunkMassKg: nextRearMass,
        totalMassKg: nextTotal,
        cgHeightM: computeScooterCgHeightM(nextRearMass, state.frontFootboardMassKg),
      }),
    });
  }

  const nextFrontMass = stowed.weightKg;
  const nextTotal = Number((state.rearTrunkMassKg + nextFrontMass).toFixed(3));
  return Object.freeze({
    ok: true,
    assignedZone: targetZone,
    rejectionCode: 'NONE',
    state: Object.freeze({
      ...state,
      frontFootboardParcel: stowed,
      frontFootboardMassKg: nextFrontMass,
      totalMassKg: nextTotal,
      cgHeightM: computeScooterCgHeightM(state.rearTrunkMassKg, nextFrontMass),
    }),
  });
}

export function unloadParcelFromScooter(
  state: ScooterCargoState,
  trackingId: string,
): { readonly removed: ScooterStowedParcel | null; readonly state: ScooterCargoState } {
  if (state.frontFootboardParcel?.trackingId === trackingId) {
    const removed = state.frontFootboardParcel;
    const nextTotal = state.rearTrunkMassKg;
    return Object.freeze({
      removed,
      state: Object.freeze({
        ...state,
        frontFootboardParcel: null,
        frontFootboardMassKg: 0,
        totalMassKg: nextTotal,
        cgHeightM: computeScooterCgHeightM(state.rearTrunkMassKg, 0),
      }),
    });
  }

  const idx = state.rearTrunkParcels.findIndex((p) => p.trackingId === trackingId);
  if (idx === -1) {
    return Object.freeze({ removed: null, state });
  }
  const removed = state.rearTrunkParcels[idx] ?? null;
  const nextRear = Object.freeze(state.rearTrunkParcels.filter((_, i) => i !== idx));
  const nextRearMass = Number(
    nextRear.reduce((acc, item) => acc + item.weightKg, 0).toFixed(3),
  );
  const nextTotal = Number((nextRearMass + state.frontFootboardMassKg).toFixed(3));
  return Object.freeze({
    removed,
    state: Object.freeze({
      ...state,
      rearTrunkParcels: nextRear,
      rearTrunkMassKg: nextRearMass,
      totalMassKg: nextTotal,
      cgHeightM: computeScooterCgHeightM(nextRearMass, state.frontFootboardMassKg),
    }),
  });
}

export interface ScooterStabilityInput {
  readonly speedKmh: number;
  readonly commandedLeanAngleDeg: number;
  readonly crosswindSustainedMps: number;
  readonly crosswindGustMps: number;
  readonly surface: SurfaceCondition;
  readonly wearingRainPoncho: boolean;
  readonly cargoState: ScooterCargoState;
}

export type ScooterStabilityStatus =
  | 'STABLE'
  | 'CAUTION_CROSSWIND'
  | 'CRITICAL_LOWSIDE_RISK';

export interface ScooterStabilityAssessment {
  readonly status: ScooterStabilityStatus;
  readonly maxSafeLeanAngleDeg: number;
  readonly windEquivalentLeanDeg: number;
  readonly lateralFrictionUtilization: number;
  readonly safeMaxSpeedKmh: number;
  readonly ponchoExtraDragN: number;
  readonly lateralGustForceN: number;
  readonly hudAdvisoryZhTw: string;
}

export function evaluateScooterStability(
  input: ScooterStabilityInput,
): ScooterStabilityAssessment {
  const spec = FLEET_VEHICLE_SPECS.TIER_0_SCOOTER_125;
  const g = 9.80665;
  const airDensity = 1.21;
  const totalSystemMassKg = spec.curbMassKg + 75 + input.cargoState.totalMassKg;

  const surfaceMult =
    input.surface === 'dry'
      ? 1.0
      : input.surface === 'wet'
        ? spec.wetDynamics.wetTractionMultiplier
        : spec.wetDynamics.seaSprayTractionMultiplier;
  const muLat = spec.wetDynamics.dryFrictionMu * surfaceMult;

  const baseLateralSailAreaM2 = 0.62 + (input.cargoState.rearTrunkParcels.length > 0 ? 0.08 : 0);
  const ponchoSailMultiplier = input.wearingRainPoncho ? 1.38 : 1.0;
  const lateralAreaM2 = baseLateralSailAreaM2 * ponchoSailMultiplier;
  const lateralCd = input.wearingRainPoncho ? 1.24 : 1.05;

  const peakCrosswindMps = Math.max(
    0,
    input.crosswindSustainedMps + 0.85 * Math.max(0, input.crosswindGustMps),
  );
  const lateralGustForceN =
    0.5 * airDensity * lateralCd * lateralAreaM2 * peakCrosswindMps * peakCrosswindMps;

  const speedMps = Math.max(0, input.speedKmh) / 3.6;
  const ponchoExtraCdA = input.wearingRainPoncho ? 0.19 : 0;
  const ponchoExtraDragN = 0.5 * airDensity * ponchoExtraCdA * speedMps * speedMps;

  const cgLeverFactor = input.cargoState.cgHeightM / 0.54;
  const windLatRatio = (lateralGustForceN / (totalSystemMassKg * g)) * cgLeverFactor;
  const windEquivalentLeanDeg = (Math.atan(windLatRatio) * 180) / Math.PI;

  const mechanicalPegLimitDeg = 34.0;
  const tireFrictionLimitDeg = (Math.atan(muLat * 0.88) * 180) / Math.PI;
  const rawLimitDeg = Math.min(mechanicalPegLimitDeg, tireFrictionLimitDeg);
  const maxSafeLeanAngleDeg = Number(
    Math.max(6.0, rawLimitDeg - windEquivalentLeanDeg * 1.25).toFixed(2),
  );

  const absLean = Math.abs(input.commandedLeanAngleDeg);
  const totalDemandTan = Math.tan((absLean * Math.PI) / 180) * cgLeverFactor + windLatRatio;
  const lateralFrictionUtilization = Number((totalDemandTan / Math.max(0.15, muLat)).toFixed(4));

  const windSpeedPenalty = peakCrosswindMps * (input.wearingRainPoncho ? 1.85 : 1.25);
  const surfaceSpeedCap =
    input.surface === 'dry'
      ? spec.maxCruiseSpeedKmh
      : input.surface === 'wet'
        ? 62
        : 54;
  const cgSpeedPenalty = Math.max(0, (cgLeverFactor - 1.0) * 35);
  const safeMaxSpeedKmh = Number(
    Math.max(
      22,
      Math.min(spec.maxCruiseSpeedKmh, surfaceSpeedCap - windSpeedPenalty - cgSpeedPenalty),
    ).toFixed(1),
  );

  let status: ScooterStabilityStatus = 'STABLE';
  let hudAdvisoryZhTw = '車身動態穩定';

  if (
    absLean > maxSafeLeanAngleDeg ||
    lateralFrictionUtilization >= 0.92 ||
    (peakCrosswindMps >= 10 && input.speedKmh > safeMaxSpeedKmh + 8)
  ) {
    status = 'CRITICAL_LOWSIDE_RISK';
    hudAdvisoryZhTw = input.wearingRainPoncho
      ? '危險！台11強側風＋雨衣風阻過大，傾角接近打滑極限，請立即減速回正'
      : '危險！濕滑路面側風傾角過大，有低側滑倒風險';
  } else if (
    absLean > maxSafeLeanAngleDeg * 0.75 ||
    lateralFrictionUtilization >= 0.68 ||
    input.speedKmh > safeMaxSpeedKmh
  ) {
    status = 'CAUTION_CROSSWIND';
    hudAdvisoryZhTw = input.wearingRainPoncho
      ? `台11側風＋雨衣風阻警告：建議時速降至 ${safeMaxSpeedKmh} km/h 以下`
      : `海風濕滑路段注意：建議時速 ${safeMaxSpeedKmh} km/h 以下`;
  }

  return Object.freeze({
    status,
    maxSafeLeanAngleDeg,
    windEquivalentLeanDeg: Number(windEquivalentLeanDeg.toFixed(2)),
    lateralFrictionUtilization,
    safeMaxSpeedKmh,
    ponchoExtraDragN: Number(ponchoExtraDragN.toFixed(2)),
    lateralGustForceN: Number(lateralGustForceN.toFixed(2)),
    hudAdvisoryZhTw,
  });
}

export function tickScooterCargoMoisture(
  state: ScooterCargoState,
  rainIntensity01: number,
  dtSec: number,
): ScooterCargoState {
  if (rainIntensity01 <= 0 || dtSec <= 0) {
    return state;
  }
  const clampedRain = Math.min(1, Math.max(0, rainIntensity01));
  const rearLeakRatePctPerSec = state.rearTrunkLatched ? 0 : 8.0 * clampedRain;
  const footboardRatePctPerSec = state.footboardRainCoverOn ? 0 : 8.0 * clampedRain;

  const nextRear =
    rearLeakRatePctPerSec === 0
      ? state.rearTrunkParcels
      : Object.freeze(
          state.rearTrunkParcels.map((p) =>
            Object.freeze({
              ...p,
              moisturePct: Number(
                Math.min(100, p.moisturePct + rearLeakRatePctPerSec * dtSec).toFixed(2),
              ),
            }),
          ),
        );

  const nextFootboard =
    state.frontFootboardParcel === null || footboardRatePctPerSec === 0
      ? state.frontFootboardParcel
      : Object.freeze({
          ...state.frontFootboardParcel,
          moisturePct: Number(
            Math.min(
              100,
              state.frontFootboardParcel.moisturePct + footboardRatePctPerSec * dtSec,
            ).toFixed(2),
          ),
        });

  return Object.freeze({
    ...state,
    rearTrunkParcels: nextRear,
    frontFootboardParcel: nextFootboard,
  });
}

export function computeDismountTimeSavingsSec(
  stopCount: number,
  comparisonTier: Exclude<FleetVehicleTier, 'TIER_0_SCOOTER_125'> = 'TIER_1_COMPACT_VAN',
): {
  readonly scooterDismountSec: number;
  readonly comparisonDismountSec: number;
  readonly perStopDismountSavedSec: number;
  readonly totalDismountSavedSec: number;
} {
  const scooterDismountSec = SCOOTER_DISMOUNT_TIMING.scooterCurbHopDismountSec;
  const comparisonDismountSec = FLEET_VEHICLE_SPECS[comparisonTier].dismountCycleSec;
  const perStopDismountSavedSec = Number((comparisonDismountSec - scooterDismountSec).toFixed(2));
  const totalDismountSavedSec = Number(
    (Math.max(0, stopCount) * perStopDismountSavedSec).toFixed(2),
  );
  return Object.freeze({
    scooterDismountSec,
    comparisonDismountSec,
    perStopDismountSavedSec,
    totalDismountSavedSec,
  });
}
