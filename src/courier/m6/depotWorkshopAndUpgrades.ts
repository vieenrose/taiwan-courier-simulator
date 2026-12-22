import {
  SAFE_SERVICE_STATION_BRAND_ID,
  SAFE_SERVICE_STATION_DISPLAY_NAME,
} from './contracts.ts';
import type {
  CareerSavePayloadV2,
  CourierUpgradeId,
  FleetVehicleTier,
  FleetWearAndUpgradeState,
} from './contracts.ts';

export const BASE_BARCODE_SCAN_DURATION_SEC = 0.30 as const;
export const UPGRADED_BARCODE_SCAN_DURATION_SEC = 0.12 as const;

export interface CourierUpgradeCatalogEntry {
  readonly id: CourierUpgradeId;
  readonly nameZhTw: string;
  readonly priceNtd: number;
  readonly summaryZhTw: string;
}

export const COURIER_UPGRADE_CATALOG: Readonly<
  Record<CourierUpgradeId, CourierUpgradeCatalogEntry>
> = Object.freeze({
  wide_hydro_mirror: Object.freeze({
    id: 'wide_hydro_mirror',
    nameZhTw: '防潑水廣角輔助鏡',
    priceNtd: 1600,
    summaryZhTw: '擴大第一人稱輔助後視鏡視野並降低海岸雨霧水珠遮蔽',
  }),
  bt_ring_scanner: Object.freeze({
    id: 'bt_ring_scanner',
    nameZhTw: '藍牙指環快掃器',
    priceNtd: 2200,
    summaryZhTw: '包裹條碼掃描時間由 0.30s 縮短至 0.12s',
  }),
  dual_temp_curtain_trolley: Object.freeze({
    id: 'dual_temp_curtain_trolley',
    nameZhTw: '雙溫強化保冷簾／省力爬梯手推車',
    priceNtd: 3400,
    summaryZhTw: '降低開門溫控流失 35% 並提升步行搬運效率',
  }),
});

const FUEL_BURN_PER_KM_BY_TIER: Readonly<Record<FleetVehicleTier, number>> = Object.freeze({
  TIER_0_SCOOTER_125: 0.0065,
  TIER_1_COMPACT_VAN: 0.0095,
  TIER_2A_BOX_3T5: 0.014,
  TIER_2B_REEFER_DUAL: 0.0165,
});

const TIRE_WEAR_PER_KM_BY_TIER: Readonly<Record<FleetVehicleTier, number>> = Object.freeze({
  TIER_0_SCOOTER_125: 0.0014,
  TIER_1_COMPACT_VAN: 0.0018,
  TIER_2A_BOX_3T5: 0.0024,
  TIER_2B_REEFER_DUAL: 0.0026,
});

const BRAKE_WEAR_PER_KM_BY_TIER: Readonly<Record<FleetVehicleTier, number>> = Object.freeze({
  TIER_0_SCOOTER_125: 0.0012,
  TIER_1_COMPACT_VAN: 0.0016,
  TIER_2A_BOX_3T5: 0.0023,
  TIER_2B_REEFER_DUAL: 0.0025,
});

export const FULL_TANK_REFUEL_PRICE_NTD: Readonly<Record<FleetVehicleTier, number>> = Object.freeze({
  TIER_0_SCOOTER_125: 160,
  TIER_1_COMPACT_VAN: 960,
  TIER_2A_BOX_3T5: 1800,
  TIER_2B_REEFER_DUAL: 2100,
});

export const FULL_TIRE_SERVICE_PRICE_NTD: Readonly<Record<FleetVehicleTier, number>> = Object.freeze({
  TIER_0_SCOOTER_125: 900,
  TIER_1_COMPACT_VAN: 2400,
  TIER_2A_BOX_3T5: 4200,
  TIER_2B_REEFER_DUAL: 4600,
});

export const FULL_BRAKE_SERVICE_PRICE_NTD: Readonly<Record<FleetVehicleTier, number>> = Object.freeze({
  TIER_0_SCOOTER_125: 600,
  TIER_1_COMPACT_VAN: 1800,
  TIER_2A_BOX_3T5: 3200,
  TIER_2B_REEFER_DUAL: 3500,
});

export interface FleetWearAdvanceInput {
  readonly tier: FleetVehicleTier;
  readonly distanceKm: number;
  readonly hardBrakeCount?: number;
  readonly isWetRoad?: boolean;
  readonly mountainGrade01?: number;
}

export interface PitStopServiceRequest {
  readonly tier: FleetVehicleTier;
  readonly refuelToFull?: boolean;
  readonly replaceTires?: boolean;
  readonly replaceBrakePads?: boolean;
}

export interface PitStopServiceOutcome {
  readonly ok: boolean;
  readonly reason: 'ok' | 'insufficient_funds';
  readonly stationBrandId: typeof SAFE_SERVICE_STATION_BRAND_ID;
  readonly stationName: typeof SAFE_SERVICE_STATION_DISPLAY_NAME;
  readonly refuelCostNtd: number;
  readonly tireCostNtd: number;
  readonly brakeCostNtd: number;
  readonly totalCostNtd: number;
  readonly state: FleetWearAndUpgradeState;
}

export interface UpgradePurchaseOutcome {
  readonly ok: boolean;
  readonly alreadyOwned: boolean;
  readonly reason: 'purchased' | 'already_owned' | 'insufficient_funds';
  readonly chargedNtd: number;
  readonly state: FleetWearAndUpgradeState;
}

export interface ResolvedCourierUpgradeEffects {
  readonly barcodeScanDurationSec: number;
  readonly auxMirrorFovDeg: number;
  readonly wetMirrorClarity01: number;
  readonly thermalDriftMultiplier: number;
  readonly onFootTrolleySpeedMultiplier: number;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  if (value >= 1) {
    return 1;
  }
  return value;
}

function cloneTierMapWithUpdate(
  source: Readonly<Record<FleetVehicleTier, number>>,
  tier: FleetVehicleTier,
  nextVal01: number,
): Readonly<Record<FleetVehicleTier, number>> {
  const copy: Record<FleetVehicleTier, number> = {
    TIER_0_SCOOTER_125: source.TIER_0_SCOOTER_125,
    TIER_1_COMPACT_VAN: source.TIER_1_COMPACT_VAN,
    TIER_2A_BOX_3T5: source.TIER_2A_BOX_3T5,
    TIER_2B_REEFER_DUAL: source.TIER_2B_REEFER_DUAL,
  };
  copy[tier] = clamp01(nextVal01);
  return Object.freeze(copy);
}

export function advanceFleetWear(
  state: FleetWearAndUpgradeState,
  step: FleetWearAdvanceInput,
): FleetWearAndUpgradeState {
  const safeDistanceKm = Number.isFinite(step.distanceKm) ? Math.max(0, step.distanceKm) : 0;
  const safeHardBrakes =
    typeof step.hardBrakeCount === 'number' && Number.isFinite(step.hardBrakeCount)
      ? Math.max(0, Math.trunc(step.hardBrakeCount))
      : 0;
  const grade01 =
    typeof step.mountainGrade01 === 'number' ? clamp01(step.mountainGrade01) : 0;
  const wetFactor = step.isWetRoad === true ? 1.12 : 1.0;

  const fuelDelta =
    safeDistanceKm * FUEL_BURN_PER_KM_BY_TIER[step.tier] * (1 + grade01 * 0.35);
  const tireDelta =
    (safeDistanceKm * TIRE_WEAR_PER_KM_BY_TIER[step.tier] + safeHardBrakes * 0.0045) *
    wetFactor;
  const brakeDelta =
    safeDistanceKm * BRAKE_WEAR_PER_KM_BY_TIER[step.tier] * (1 + grade01 * 0.55) +
    safeHardBrakes * 0.0065;

  const nextFuel01 = clamp01(state.fuelByTier01[step.tier] - fuelDelta);
  const nextTire01 = clamp01(state.tireTreadByTier01[step.tier] - tireDelta);
  const nextBrake01 = clamp01(state.brakePadByTier01[step.tier] - brakeDelta);

  return Object.freeze({
    walletNtd: state.walletNtd,
    fuelByTier01: cloneTierMapWithUpdate(state.fuelByTier01, step.tier, nextFuel01),
    tireTreadByTier01: cloneTierMapWithUpdate(state.tireTreadByTier01, step.tier, nextTire01),
    brakePadByTier01: cloneTierMapWithUpdate(state.brakePadByTier01, step.tier, nextBrake01),
    ownedUpgradeIds: Object.freeze(Array.from(state.ownedUpgradeIds)),
  });
}

export function computeWetBrakingDistanceMultiplier(
  tireTread01: number,
  brakePad01: number,
  isWetRoad: boolean,
): number {
  const tread = clamp01(tireTread01);
  const brake = clamp01(brakePad01);
  const treadDeficit = 1 - tread;
  const brakeDeficit = 1 - brake;

  if (!isWetRoad) {
    const dryMultiplier = 1 + treadDeficit * 0.14 + brakeDeficit * 0.24;
    return Math.round(dryMultiplier * 10000) / 10000;
  }

  const hydroplanePenalty = tread < 0.5 ? Math.pow((0.5 - tread) * 2, 1.4) * 0.48 : 0;
  const wetMultiplier =
    1.22 + treadDeficit * 0.36 + brakeDeficit * 0.32 + hydroplanePenalty;
  return Math.round(wetMultiplier * 10000) / 10000;
}

export function serviceVehicleAtPitStop(
  state: FleetWearAndUpgradeState,
  request: PitStopServiceRequest,
): PitStopServiceOutcome {
  const currFuel = clamp01(state.fuelByTier01[request.tier]);
  const currTire = clamp01(state.tireTreadByTier01[request.tier]);
  const currBrake = clamp01(state.brakePadByTier01[request.tier]);

  const refuelCostNtd =
    request.refuelToFull === true && currFuel < 1
      ? Math.round((1 - currFuel) * FULL_TANK_REFUEL_PRICE_NTD[request.tier])
      : 0;
  const tireCostNtd =
    request.replaceTires === true && currTire < 1
      ? Math.round((1 - currTire) * FULL_TIRE_SERVICE_PRICE_NTD[request.tier])
      : 0;
  const brakeCostNtd =
    request.replaceBrakePads === true && currBrake < 1
      ? Math.round((1 - currBrake) * FULL_BRAKE_SERVICE_PRICE_NTD[request.tier])
      : 0;

  const totalCostNtd = refuelCostNtd + tireCostNtd + brakeCostNtd;

  if (totalCostNtd > state.walletNtd) {
    return Object.freeze({
      ok: false,
      reason: 'insufficient_funds',
      stationBrandId: SAFE_SERVICE_STATION_BRAND_ID,
      stationName: SAFE_SERVICE_STATION_DISPLAY_NAME,
      refuelCostNtd,
      tireCostNtd,
      brakeCostNtd,
      totalCostNtd,
      state,
    });
  }

  const nextState: FleetWearAndUpgradeState = Object.freeze({
    walletNtd: state.walletNtd - totalCostNtd,
    fuelByTier01:
      request.refuelToFull === true
        ? cloneTierMapWithUpdate(state.fuelByTier01, request.tier, 1.0)
        : state.fuelByTier01,
    tireTreadByTier01:
      request.replaceTires === true
        ? cloneTierMapWithUpdate(state.tireTreadByTier01, request.tier, 1.0)
        : state.tireTreadByTier01,
    brakePadByTier01:
      request.replaceBrakePads === true
        ? cloneTierMapWithUpdate(state.brakePadByTier01, request.tier, 1.0)
        : state.brakePadByTier01,
    ownedUpgradeIds: Object.freeze(Array.from(state.ownedUpgradeIds)),
  });

  return Object.freeze({
    ok: true,
    reason: 'ok',
    stationBrandId: SAFE_SERVICE_STATION_BRAND_ID,
    stationName: SAFE_SERVICE_STATION_DISPLAY_NAME,
    refuelCostNtd,
    tireCostNtd,
    brakeCostNtd,
    totalCostNtd,
    state: nextState,
  });
}

export function purchaseCourierUpgrade(
  state: FleetWearAndUpgradeState,
  upgradeId: CourierUpgradeId,
): UpgradePurchaseOutcome {
  if (state.ownedUpgradeIds.includes(upgradeId)) {
    return Object.freeze({
      ok: true,
      alreadyOwned: true,
      reason: 'already_owned',
      chargedNtd: 0,
      state,
    });
  }

  const spec = COURIER_UPGRADE_CATALOG[upgradeId];
  if (state.walletNtd < spec.priceNtd) {
    return Object.freeze({
      ok: false,
      alreadyOwned: false,
      reason: 'insufficient_funds',
      chargedNtd: 0,
      state,
    });
  }

  const nextOwned = Array.from(state.ownedUpgradeIds);
  nextOwned.push(upgradeId);

  const nextState: FleetWearAndUpgradeState = Object.freeze({
    walletNtd: state.walletNtd - spec.priceNtd,
    fuelByTier01: state.fuelByTier01,
    tireTreadByTier01: state.tireTreadByTier01,
    brakePadByTier01: state.brakePadByTier01,
    ownedUpgradeIds: Object.freeze(nextOwned),
  });

  return Object.freeze({
    ok: true,
    alreadyOwned: false,
    reason: 'purchased',
    chargedNtd: spec.priceNtd,
    state: nextState,
  });
}

export function resolveCourierUpgradeEffects(
  ownedUpgradeIds: readonly CourierUpgradeId[],
): ResolvedCourierUpgradeEffects {
  const hasMirror = ownedUpgradeIds.includes('wide_hydro_mirror');
  const hasScanner = ownedUpgradeIds.includes('bt_ring_scanner');
  const hasCurtainTrolley = ownedUpgradeIds.includes('dual_temp_curtain_trolley');

  return Object.freeze({
    barcodeScanDurationSec: hasScanner
      ? UPGRADED_BARCODE_SCAN_DURATION_SEC
      : BASE_BARCODE_SCAN_DURATION_SEC,
    auxMirrorFovDeg: hasMirror ? 64 : 42,
    wetMirrorClarity01: hasMirror ? 0.95 : 0.55,
    thermalDriftMultiplier: hasCurtainTrolley ? 0.65 : 1.0,
    onFootTrolleySpeedMultiplier: hasCurtainTrolley ? 1.22 : 1.0,
  });
}

export function applyWorkshopStateToCareerV2(
  career: CareerSavePayloadV2,
  workshop: FleetWearAndUpgradeState,
): CareerSavePayloadV2 {
  return Object.freeze({
    odometerKm: career.odometerKm,
    walletNtd: workshop.walletNtd,
    activeDepotId: career.activeDepotId,
    activeVehicleTier: career.activeVehicleTier,
    unlockedVehicleTiers: career.unlockedVehicleTiers,
    vehicleConditionByTier: career.vehicleConditionByTier,
    hubReputation: career.hubReputation,
    completedRouteBadges: career.completedRouteBadges,
    completedShiftCount: career.completedShiftCount,
    onboardingCompleted: career.onboardingCompleted,
    fuelByTier01: workshop.fuelByTier01,
    tireTreadByTier01: workshop.tireTreadByTier01,
    brakePadByTier01: workshop.brakePadByTier01,
    ownedUpgradeIds: Object.freeze(Array.from(workshop.ownedUpgradeIds)),
    discoveredLandmarkIds: career.discoveredLandmarkIds,
    controlsSettings: career.controlsSettings,
  });
}
