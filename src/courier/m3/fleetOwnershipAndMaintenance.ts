import type { EastTaiwanDepotId, FleetVehicleTier } from './eastTaiwanDepots.ts';

export type VehicleOwnershipMode = 'DAILY_LEASE' | 'OWNED_FINANCED' | 'OWNED_PAID';

export type VehicleUpgradeId =
  | 'SCOOTER_THERMAL_LINER'
  | 'FOLDING_ALUMINUM_DOLLY'
  | 'HEAVY_DUTY_PVC_CURTAIN'
  | 'TYPHOON_WET_COMPOUND_TIRES'
  | 'FAST_SCAN_RING_PDA';

export const ALL_VEHICLE_UPGRADE_IDS: readonly VehicleUpgradeId[] = [
  'SCOOTER_THERMAL_LINER',
  'FOLDING_ALUMINUM_DOLLY',
  'HEAVY_DUTY_PVC_CURTAIN',
  'TYPHOON_WET_COMPOUND_TIRES',
  'FAST_SCAN_RING_PDA',
] as const;

export const CAREER_SANDBOX_FREE_SWITCH_DEFAULT = false as const;

export interface FleetTierCareerSpec {
  readonly tier: FleetVehicleTier;
  readonly displayNameZhTw: string;
  readonly displayNameEn: string;
  readonly maxPayloadKg: number;
  readonly maxCargoSlots: number;
  readonly minDriverRank: number;
  readonly unlockDepositNtd: number;
  readonly fullPurchasePriceNtd: number;
  readonly dailyLeaseFeeNtd: number;
  readonly financedShiftInstallmentNtd: number;
  readonly fuelCostPerKmNtd: number;
  readonly requiresLynxHomeReputation: number;
  readonly requiresColdChainCert: boolean;
  readonly hasHydraulicTailLift: boolean;
  readonly hasDualZoneReefer: boolean;
}

export const CAREER_FLEET_CATALOG: Readonly<Record<FleetVehicleTier, FleetTierCareerSpec>> = {
  TIER_0_SCOOTER_125: {
    tier: 'TIER_0_SCOOTER_125',
    displayNameZhTw: '125cc 商用雙柱宅配速克達',
    displayNameEn: '125cc Commercial Courier Scooter',
    maxPayloadKg: 28,
    maxCargoSlots: 6,
    minDriverRank: 1,
    unlockDepositNtd: 0,
    fullPurchasePriceNtd: 68000,
    dailyLeaseFeeNtd: 260,
    financedShiftInstallmentNtd: 480,
    fuelCostPerKmNtd: 0.9,
    requiresLynxHomeReputation: 0,
    requiresColdChainCert: false,
    hasHydraulicTailLift: false,
    hasDualZoneReefer: false,
  },
  TIER_1_COMPACT_VAN: {
    tier: 'TIER_1_COMPACT_VAN',
    displayNameZhTw: '輕型雙滑門都會廂型貨車',
    displayNameEn: 'Compact Sliding-Door Urban Delivery Van',
    maxPayloadKg: 450,
    maxCargoSlots: 28,
    minDriverRank: 2,
    unlockDepositNtd: 18000,
    fullPurchasePriceNtd: 480000,
    dailyLeaseFeeNtd: 950,
    financedShiftInstallmentNtd: 1350,
    fuelCostPerKmNtd: 2.6,
    requiresLynxHomeReputation: 0,
    requiresColdChainCert: false,
    hasHydraulicTailLift: false,
    hasDualZoneReefer: false,
  },
  TIER_2A_BOX_3T5: {
    tier: 'TIER_2A_BOX_3T5',
    displayNameZhTw: '3.5噸白鐵乾貨升降尾門廂車',
    displayNameEn: '3.5t Dry FRP Box Truck with Tail-Lift',
    maxPayloadKg: 1600,
    maxCargoSlots: 90,
    minDriverRank: 3,
    unlockDepositNtd: 45000,
    fullPurchasePriceNtd: 1180000,
    dailyLeaseFeeNtd: 2100,
    financedShiftInstallmentNtd: 2850,
    fuelCostPerKmNtd: 4.8,
    requiresLynxHomeReputation: 0,
    requiresColdChainCert: false,
    hasHydraulicTailLift: true,
    hasDualZoneReefer: false,
  },
  TIER_2B_REEFER_DUAL: {
    tier: 'TIER_2B_REEFER_DUAL',
    displayNameZhTw: '3.5噸雙溫層(-18°C/+3.5°C)冷凍升降廂車',
    displayNameEn: '3.5t Dual-Zone Cold-Chain Reefer Box Truck',
    maxPayloadKg: 1350,
    maxCargoSlots: 72,
    minDriverRank: 1,
    unlockDepositNtd: 68000,
    fullPurchasePriceNtd: 1560000,
    dailyLeaseFeeNtd: 2850,
    financedShiftInstallmentNtd: 3750,
    fuelCostPerKmNtd: 5.9,
    requiresLynxHomeReputation: 75,
    requiresColdChainCert: true,
    hasHydraulicTailLift: true,
    hasDualZoneReefer: true,
  },
};

export interface UpgradeMechanicalModifiers {
  readonly wetGripBonus01: number;
  readonly tireWearReduction01: number;
  readonly reeferDriftReduction01: number;
  readonly handoffSpeedMultiplier: number;
  readonly heavyParcelStaminaSave01: number;
  readonly bonusPayloadKg: number;
}

export interface VehicleUpgradeSpec {
  readonly upgradeId: VehicleUpgradeId;
  readonly nameZhTw: string;
  readonly nameEn: string;
  readonly priceNtd: number;
  readonly compatibleTiers: readonly FleetVehicleTier[];
  readonly modifiers: UpgradeMechanicalModifiers;
}

export const VEHICLE_UPGRADE_CATALOG: Readonly<
  Record<VehicleUpgradeId, VehicleUpgradeSpec>
> = {
  SCOOTER_THERMAL_LINER: {
    upgradeId: 'SCOOTER_THERMAL_LINER',
    nameZhTw: '速克達後箱厚鋁箔保冷內襯',
    nameEn: 'Scooter Rear-Box Thermal Liner',
    priceNtd: 2400,
    compatibleTiers: ['TIER_0_SCOOTER_125'],
    modifiers: {
      wetGripBonus01: 0,
      tireWearReduction01: 0,
      reeferDriftReduction01: 0.35,
      handoffSpeedMultiplier: 1.0,
      heavyParcelStaminaSave01: 0,
      bonusPayloadKg: 2,
    },
  },
  FOLDING_ALUMINUM_DOLLY: {
    upgradeId: 'FOLDING_ALUMINUM_DOLLY',
    nameZhTw: '輕量化鋁合金折疊板車',
    nameEn: 'Folding Aluminum Parcel Dolly',
    priceNtd: 3800,
    compatibleTiers: ['TIER_1_COMPACT_VAN', 'TIER_2A_BOX_3T5', 'TIER_2B_REEFER_DUAL'],
    modifiers: {
      wetGripBonus01: 0,
      tireWearReduction01: 0,
      reeferDriftReduction01: 0,
      handoffSpeedMultiplier: 1.12,
      heavyParcelStaminaSave01: 0.4,
      bonusPayloadKg: 0,
    },
  },
  HEAVY_DUTY_PVC_CURTAIN: {
    upgradeId: 'HEAVY_DUTY_PVC_CURTAIN',
    nameZhTw: '加厚低溫防霧PVC條狀門簾',
    nameEn: 'Heavy-Duty Cold-Lock PVC Strip Curtain',
    priceNtd: 6500,
    compatibleTiers: ['TIER_2B_REEFER_DUAL'],
    modifiers: {
      wetGripBonus01: 0,
      tireWearReduction01: 0,
      reeferDriftReduction01: 0.5,
      handoffSpeedMultiplier: 1.0,
      heavyParcelStaminaSave01: 0,
      bonusPayloadKg: 0,
    },
  },
  TYPHOON_WET_COMPOUND_TIRES: {
    upgradeId: 'TYPHOON_WET_COMPOUND_TIRES',
    nameZhTw: '東岸季風高排水防滑配胎',
    nameEn: 'Monsoon High-Drainage Wet Compound Tires',
    priceNtd: 9200,
    compatibleTiers: [
      'TIER_0_SCOOTER_125',
      'TIER_1_COMPACT_VAN',
      'TIER_2A_BOX_3T5',
      'TIER_2B_REEFER_DUAL',
    ],
    modifiers: {
      wetGripBonus01: 0.3,
      tireWearReduction01: 0.25,
      reeferDriftReduction01: 0,
      handoffSpeedMultiplier: 1.0,
      heavyParcelStaminaSave01: 0,
      bonusPayloadKg: 0,
    },
  },
  FAST_SCAN_RING_PDA: {
    upgradeId: 'FAST_SCAN_RING_PDA',
    nameZhTw: '藍牙指環式高速條碼刷讀器',
    nameEn: 'Fast-Scan Finger Ring Barcode PDA',
    priceNtd: 5400,
    compatibleTiers: [
      'TIER_0_SCOOTER_125',
      'TIER_1_COMPACT_VAN',
      'TIER_2A_BOX_3T5',
      'TIER_2B_REEFER_DUAL',
    ],
    modifiers: {
      wetGripBonus01: 0,
      tireWearReduction01: 0,
      reeferDriftReduction01: 0,
      handoffSpeedMultiplier: 1.2,
      heavyParcelStaminaSave01: 0.05,
      bonusPayloadKg: 0,
    },
  },
};

export interface OwnedVehicleRecord {
  readonly vehicleUid: string;
  readonly tier: FleetVehicleTier;
  readonly ownershipMode: VehicleOwnershipMode;
  readonly plateNumber: string;
  readonly assignedDepotId: EastTaiwanDepotId;
  readonly odometerKm: number;
  readonly tireHealth01: number;
  readonly brakeHealth01: number;
  readonly tailLiftSealHealth01: number;
  readonly reeferChargeHealth01: number;
  readonly installedUpgrades: readonly VehicleUpgradeId[];
}

export interface VehicleUnlockContext {
  readonly driverRank: number;
  readonly bankrollNtd: number;
  readonly lynxHomeReputation: number;
  readonly coldChainCertified: boolean;
  readonly sandboxFreeSwitch?: boolean;
}

export interface VehicleUnlockDecision {
  readonly allowed: boolean;
  readonly requiredDepositNtd: number;
  readonly blockReasons: readonly string[];
}

export function createDevHarnessFreeSwitchContext(
  overrides?: Partial<VehicleUnlockContext>,
): VehicleUnlockContext {
  return {
    driverRank: overrides?.driverRank ?? 1,
    bankrollNtd: overrides?.bankrollNtd ?? 0,
    lynxHomeReputation: overrides?.lynxHomeReputation ?? 0,
    coldChainCertified: overrides?.coldChainCertified ?? false,
    sandboxFreeSwitch: true,
  };
}

export function canUnlockVehicleTier(
  tier: FleetVehicleTier,
  context: VehicleUnlockContext,
): VehicleUnlockDecision {
  const spec = CAREER_FLEET_CATALOG[tier];
  const freeSwitch = context.sandboxFreeSwitch ?? CAREER_SANDBOX_FREE_SWITCH_DEFAULT;
  if (freeSwitch) {
    return {
      allowed: true,
      requiredDepositNtd: 0,
      blockReasons: [],
    };
  }

  const reasons: string[] = [];
  if (context.driverRank < spec.minDriverRank) {
    reasons.push('DRIVER_RANK_TOO_LOW');
  }
  if (context.lynxHomeReputation < spec.requiresLynxHomeReputation) {
    reasons.push('LYNX_HOME_REPUTATION_BELOW_75');
  }
  if (spec.requiresColdChainCert && !context.coldChainCertified) {
    reasons.push('COLD_CHAIN_CERTIFICATION_REQUIRED');
  }
  if (context.bankrollNtd < spec.unlockDepositNtd) {
    reasons.push('INSUFFICIENT_DEPOSIT_NTD');
  }

  return {
    allowed: reasons.length === 0,
    requiredDepositNtd: spec.unlockDepositNtd,
    blockReasons: reasons,
  };
}

export function createStarterScooterRecord(
  startingDepotId: 'HUALIEN_MEILUN' | 'YULI_ZHONGSHAN' = 'HUALIEN_MEILUN',
): OwnedVehicleRecord {
  return {
    vehicleUid: `VEH-T0-${startingDepotId}-01`,
    tier: 'TIER_0_SCOOTER_125',
    ownershipMode: 'DAILY_LEASE',
    plateNumber: startingDepotId === 'HUALIEN_MEILUN' ? 'NML-1258' : 'NYL-1289',
    assignedDepotId: startingDepotId,
    odometerKm: 4120,
    tireHealth01: 1.0,
    brakeHealth01: 1.0,
    tailLiftSealHealth01: 1.0,
    reeferChargeHealth01: 1.0,
    installedUpgrades: [],
  };
}

export function createOwnedVehicleRecord(params: {
  readonly vehicleUid: string;
  readonly tier: FleetVehicleTier;
  readonly ownershipMode: VehicleOwnershipMode;
  readonly plateNumber: string;
  readonly assignedDepotId: EastTaiwanDepotId;
}): OwnedVehicleRecord {
  return {
    vehicleUid: params.vehicleUid,
    tier: params.tier,
    ownershipMode: params.ownershipMode,
    plateNumber: params.plateNumber,
    assignedDepotId: params.assignedDepotId,
    odometerKm: 0,
    tireHealth01: 1.0,
    brakeHealth01: 1.0,
    tailLiftSealHealth01: 1.0,
    reeferChargeHealth01: 1.0,
    installedUpgrades: [],
  };
}

export function computeCombinedUpgradeModifiers(
  vehicle: OwnedVehicleRecord,
): UpgradeMechanicalModifiers {
  let wetGripBonus01 = 0;
  let tireWearReduction01 = 0;
  let reeferDriftReduction01 = 0;
  let handoffSpeedMultiplier = 1.0;
  let heavyParcelStaminaSave01 = 0;
  let bonusPayloadKg = 0;

  for (const upgId of vehicle.installedUpgrades) {
    const mod = VEHICLE_UPGRADE_CATALOG[upgId].modifiers;
    wetGripBonus01 = Math.min(0.6, wetGripBonus01 + mod.wetGripBonus01);
    tireWearReduction01 = Math.min(0.5, tireWearReduction01 + mod.tireWearReduction01);
    reeferDriftReduction01 = Math.min(
      0.75,
      reeferDriftReduction01 + mod.reeferDriftReduction01,
    );
    handoffSpeedMultiplier =
      Math.round(handoffSpeedMultiplier * mod.handoffSpeedMultiplier * 1000) / 1000;
    heavyParcelStaminaSave01 = Math.min(
      0.6,
      heavyParcelStaminaSave01 + mod.heavyParcelStaminaSave01,
    );
    bonusPayloadKg += mod.bonusPayloadKg;
  }

  return {
    wetGripBonus01,
    tireWearReduction01,
    reeferDriftReduction01,
    handoffSpeedMultiplier,
    heavyParcelStaminaSave01,
    bonusPayloadKg,
  };
}

export function getEffectiveVehicleCapacity(vehicle: OwnedVehicleRecord): {
  readonly maxPayloadKg: number;
  readonly maxCargoSlots: number;
} {
  const base = CAREER_FLEET_CATALOG[vehicle.tier];
  const mods = computeCombinedUpgradeModifiers(vehicle);
  return {
    maxPayloadKg: base.maxPayloadKg + mods.bonusPayloadKg,
    maxCargoSlots: base.maxCargoSlots,
  };
}

export interface VehicleWearTickInput {
  readonly distanceKm: number;
  readonly wetRatio01?: number;
  readonly crosswindMultiplier?: number;
  readonly tailLiftCycles?: number;
  readonly reeferActiveHours?: number;
  readonly curbStrikes?: number;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, Math.round(value * 10000) / 10000));
}

export function tickVehicleWear(
  vehicle: OwnedVehicleRecord,
  input: VehicleWearTickInput,
): OwnedVehicleRecord {
  const dist = Math.max(0, input.distanceKm);
  const wet = Math.min(1, Math.max(0, input.wetRatio01 ?? 0));
  const wind = Math.max(1, input.crosswindMultiplier ?? 1);
  const liftCycles = Math.max(0, input.tailLiftCycles ?? 0);
  const reeferHours = Math.max(0, input.reeferActiveHours ?? 0);
  const curbStrikes = Math.max(0, input.curbStrikes ?? 0);

  const spec = CAREER_FLEET_CATALOG[vehicle.tier];
  const mods = computeCombinedUpgradeModifiers(vehicle);

  const rawTireWear =
    dist * 0.0014 * (1 + wet * 0.35) * (1 + (wind - 1) * 0.25) + curbStrikes * 0.045;
  const effectiveTireWear = rawTireWear * (1 - mods.tireWearReduction01);
  const brakeWear = dist * 0.0011 * (1 + wet * 0.4) + curbStrikes * 0.015;

  const liftWear = spec.hasHydraulicTailLift
    ? liftCycles * 0.008 + dist * 0.0004
    : liftCycles * 0.008;

  const rawReeferWear = spec.hasDualZoneReefer
    ? reeferHours * 0.032 + dist * 0.0006
    : reeferHours * 0.032;
  const effectiveReeferWear = rawReeferWear * (1 - mods.reeferDriftReduction01 * 0.5);

  return {
    ...vehicle,
    odometerKm: Math.round((vehicle.odometerKm + dist) * 10) / 10,
    tireHealth01: clamp01(vehicle.tireHealth01 - effectiveTireWear),
    brakeHealth01: clamp01(vehicle.brakeHealth01 - brakeWear),
    tailLiftSealHealth01: clamp01(vehicle.tailLiftSealHealth01 - liftWear),
    reeferChargeHealth01: clamp01(vehicle.reeferChargeHealth01 - effectiveReeferWear),
  };
}

export type PreTripWarningCode =
  | 'WET_SLIP_TIRE_WARNING'
  | 'BRAKE_FADE_WARNING'
  | 'TAIL_LIFT_JAM_RISK'
  | 'REEFER_COOLING_DRIFT_WARNING';

export interface PreTripCheckResult {
  readonly roadworthy: boolean;
  readonly wetSlipWarning: boolean;
  readonly brakeWarning: boolean;
  readonly tailLiftJamRisk: boolean;
  readonly coolingDriftWarning: boolean;
  readonly warnings: readonly PreTripWarningCode[];
  readonly summaryZhTw: string;
}

export function evaluatePreTripCheck(vehicle: OwnedVehicleRecord): PreTripCheckResult {
  const warnings: PreTripWarningCode[] = [];
  const wetSlipWarning = vehicle.tireHealth01 < 0.25;
  const brakeWarning = vehicle.brakeHealth01 < 0.25;
  const tailLiftJamRisk = vehicle.tailLiftSealHealth01 < 0.3;
  const coolingDriftWarning = vehicle.reeferChargeHealth01 < 0.4;

  if (wetSlipWarning) {
    warnings.push('WET_SLIP_TIRE_WARNING');
  }
  if (brakeWarning) {
    warnings.push('BRAKE_FADE_WARNING');
  }
  if (tailLiftJamRisk) {
    warnings.push('TAIL_LIFT_JAM_RISK');
  }
  if (coolingDriftWarning) {
    warnings.push('REEFER_COOLING_DRIFT_WARNING');
  }

  const roadworthy = vehicle.tireHealth01 >= 0.08 && vehicle.brakeHealth01 >= 0.08;
  const summaryZhTw =
    warnings.length === 0
      ? '出車前巡檢正常，胎紋、煞車、尾門油封與冷機狀態皆達標'
      : `出車前巡檢警示（${warnings.length}項）：請留意濕滑抓地、尾門油封或冷機溫飄風險`;

  return {
    roadworthy,
    wetSlipWarning,
    brakeWarning,
    tailLiftJamRisk,
    coolingDriftWarning,
    warnings,
    summaryZhTw,
  };
}

export interface MaintenanceRepairQuote {
  readonly tireRepairNtd: number;
  readonly brakeRepairNtd: number;
  readonly tailLiftSealRepairNtd: number;
  readonly reeferServiceNtd: number;
  readonly totalRepairNtd: number;
}

export function quoteMaintenanceRepair(
  vehicle: OwnedVehicleRecord,
): MaintenanceRepairQuote {
  const tierFactor =
    vehicle.tier === 'TIER_0_SCOOTER_125'
      ? 1.0
      : vehicle.tier === 'TIER_1_COMPACT_VAN'
        ? 2.4
        : vehicle.tier === 'TIER_2A_BOX_3T5'
          ? 4.2
          : 5.0;

  const tireRepairNtd = Math.round((1 - vehicle.tireHealth01) * 1800 * tierFactor);
  const brakeRepairNtd = Math.round((1 - vehicle.brakeHealth01) * 1400 * tierFactor);
  const tailLiftSealRepairNtd = Math.round(
    (1 - vehicle.tailLiftSealHealth01) * 2200 * tierFactor,
  );
  const reeferServiceNtd = Math.round(
    (1 - vehicle.reeferChargeHealth01) * 2800 * tierFactor,
  );

  return {
    tireRepairNtd,
    brakeRepairNtd,
    tailLiftSealRepairNtd,
    reeferServiceNtd,
    totalRepairNtd:
      tireRepairNtd + brakeRepairNtd + tailLiftSealRepairNtd + reeferServiceNtd,
  };
}

export interface VehicleServiceTransactionResult {
  readonly ok: boolean;
  readonly vehicle: OwnedVehicleRecord;
  readonly remainingBankrollNtd: number;
  readonly paidNtd: number;
  readonly errorCode?: string;
}

export function applyRepair(
  vehicle: OwnedVehicleRecord,
  bankrollNtd: number,
): VehicleServiceTransactionResult {
  const quote = quoteMaintenanceRepair(vehicle);
  if (quote.totalRepairNtd === 0) {
    return {
      ok: true,
      vehicle,
      remainingBankrollNtd: bankrollNtd,
      paidNtd: 0,
    };
  }
  if (bankrollNtd < quote.totalRepairNtd) {
    return {
      ok: false,
      vehicle,
      remainingBankrollNtd: bankrollNtd,
      paidNtd: 0,
      errorCode: 'INSUFFICIENT_FUNDS_FOR_REPAIR',
    };
  }

  return {
    ok: true,
    vehicle: {
      ...vehicle,
      tireHealth01: 1.0,
      brakeHealth01: 1.0,
      tailLiftSealHealth01: 1.0,
      reeferChargeHealth01: 1.0,
    },
    remainingBankrollNtd: bankrollNtd - quote.totalRepairNtd,
    paidNtd: quote.totalRepairNtd,
  };
}

export function installUpgrade(
  vehicle: OwnedVehicleRecord,
  upgradeId: VehicleUpgradeId,
  bankrollNtd: number,
): VehicleServiceTransactionResult {
  const spec = VEHICLE_UPGRADE_CATALOG[upgradeId];
  if (!spec.compatibleTiers.includes(vehicle.tier)) {
    return {
      ok: false,
      vehicle,
      remainingBankrollNtd: bankrollNtd,
      paidNtd: 0,
      errorCode: 'UPGRADE_INCOMPATIBLE_WITH_TIER',
    };
  }
  if (vehicle.installedUpgrades.includes(upgradeId)) {
    return {
      ok: false,
      vehicle,
      remainingBankrollNtd: bankrollNtd,
      paidNtd: 0,
      errorCode: 'UPGRADE_ALREADY_INSTALLED',
    };
  }
  if (bankrollNtd < spec.priceNtd) {
    return {
      ok: false,
      vehicle,
      remainingBankrollNtd: bankrollNtd,
      paidNtd: 0,
      errorCode: 'INSUFFICIENT_FUNDS_FOR_UPGRADE',
    };
  }

  return {
    ok: true,
    vehicle: {
      ...vehicle,
      installedUpgrades: [...vehicle.installedUpgrades, upgradeId],
    },
    remainingBankrollNtd: bankrollNtd - spec.priceNtd,
    paidNtd: spec.priceNtd,
  };
}
