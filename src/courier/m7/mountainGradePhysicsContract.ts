/**
 * Taiwan Courier Simulator (台灣宅配模擬器) — v1.1-dev Milestone 7
 * Deterministic 4-Tier Mountain Grade Fuel, Brake Thermal, Engine-Brake, Reefer & Wear Physics.
 */

import {
  BRAKE_THERMAL_FADE_TEMP_C,
  BRAKE_THERMAL_MAX_CAP_TEMP_C,
  BRAKE_THERMAL_WARNING_TEMP_C,
  MOUNTAIN_AMBIENT_TEMP_C,
  STEEP_GRADE_WEAR_THRESHOLD_PCT,
  type BrakeThermalAlertLevel,
  type EngineBrakeGearState,
  type FleetVehicleTier,
  type MountainGradeStepInput,
  type MountainGradeStepResult,
} from './contracts.ts';

export interface VehicleTierMountainSpec {
  readonly vehicleTier: FleetVehicleTier;
  readonly curbMassKg: number;
  readonly maxPayloadKg: number;
  readonly flatCruiseLitersPer100Km: number;
  readonly uphillGradeFuelFactor: number;
  readonly brakeThermalCapacityKjPerC: number;
  readonly convectiveCoolingRatePerSec: number;
  readonly supportsDualZoneReefer: boolean;
  readonly nominalReeferPowerKw: number;
}

const TIER_MOUNTAIN_SPECS: Readonly<Record<FleetVehicleTier, VehicleTierMountainSpec>> =
  Object.freeze({
    TIER_0_SCOOTER_125: Object.freeze({
      vehicleTier: 'TIER_0_SCOOTER_125',
      curbMassKg: 122,
      maxPayloadKg: 65,
      flatCruiseLitersPer100Km: 2.35,
      uphillGradeFuelFactor: 0.16,
      brakeThermalCapacityKjPerC: 0.85,
      convectiveCoolingRatePerSec: 0.022,
      supportsDualZoneReefer: false,
      nominalReeferPowerKw: 0,
    }),
    TIER_1_COMPACT_VAN: Object.freeze({
      vehicleTier: 'TIER_1_COMPACT_VAN',
      curbMassKg: 1260,
      maxPayloadKg: 750,
      flatCruiseLitersPer100Km: 8.5,
      uphillGradeFuelFactor: 0.21,
      brakeThermalCapacityKjPerC: 5.8,
      convectiveCoolingRatePerSec: 0.018,
      supportsDualZoneReefer: false,
      nominalReeferPowerKw: 0,
    }),
    TIER_2A_BOX_3T5: Object.freeze({
      vehicleTier: 'TIER_2A_BOX_3T5',
      curbMassKg: 2180,
      maxPayloadKg: 1310,
      flatCruiseLitersPer100Km: 13.8,
      uphillGradeFuelFactor: 0.25,
      brakeThermalCapacityKjPerC: 9.2,
      convectiveCoolingRatePerSec: 0.015,
      supportsDualZoneReefer: false,
      nominalReeferPowerKw: 0,
    }),
    TIER_2B_REEFER_DUAL: Object.freeze({
      vehicleTier: 'TIER_2B_REEFER_DUAL',
      curbMassKg: 2340,
      maxPayloadKg: 1150,
      flatCruiseLitersPer100Km: 14.6,
      uphillGradeFuelFactor: 0.26,
      brakeThermalCapacityKjPerC: 9.5,
      convectiveCoolingRatePerSec: 0.015,
      supportsDualZoneReefer: true,
      nominalReeferPowerKw: 3.2,
    }),
  });

const ENGINE_BRAKE_RETARD_BY_GEAR: Readonly<Record<EngineBrakeGearState, number>> = Object.freeze({
  D: 0.12,
  D2: 0.52,
  D1: 0.78,
  L: 0.88,
});

const LOW_GEAR_AIRFLOW_COOLING_BOOST: Readonly<Record<EngineBrakeGearState, number>> =
  Object.freeze({
    D: 1.0,
    D2: 1.35,
    D1: 1.65,
    L: 1.85,
  });

export function getVehicleTierMountainSpec(tier: FleetVehicleTier): VehicleTierMountainSpec {
  return TIER_MOUNTAIN_SPECS[tier];
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) {
    return min;
  }
  if (value > max) {
    return max;
  }
  return value;
}

export function classifyBrakeThermalAlert(tempC: number): BrakeThermalAlertLevel {
  if (tempC >= BRAKE_THERMAL_FADE_TEMP_C) {
    return 'FADE';
  }
  if (tempC >= BRAKE_THERMAL_WARNING_TEMP_C) {
    return 'WARNING';
  }
  return 'NOMINAL';
}

export function stepMountainGradeThermalAndFuel(
  input: MountainGradeStepInput,
): MountainGradeStepResult {
  const spec = TIER_MOUNTAIN_SPECS[input.vehicleTier];
  const dt = Math.max(0, input.dtSeconds);
  const speedKmh = Math.max(0, input.speedKmh);
  const speedMps = speedKmh / 3.6;
  const distanceStepM = speedMps * dt;
  const distanceKm = distanceStepM / 1000;

  const ambientC = input.ambientTempC ?? MOUNTAIN_AMBIENT_TEMP_C;
  const prevTempC = Math.max(ambientC, input.currentBrakeTempC);
  const loadRatio = clamp(input.cargoLoadRatio01 ?? 0.65, 0, 1);
  const totalMassKg = spec.curbMassKg + spec.maxPayloadKg * loadRatio;
  const pedal01 = clamp(input.serviceBrakePedal01, 0, 1);

  const signedGrade = input.signedGradePct;
  const absGrade = Math.abs(signedGrade);

  // 1. Uphill & cruise traction fuel calculation
  let gradeFuelMultiplier = 1.0;
  if (signedGrade > 0) {
    const steepSurplus = Math.max(0, signedGrade - 5.0);
    const loadScale = 0.85 + 0.3 * loadRatio;
    gradeFuelMultiplier =
      1.0 +
      signedGrade * spec.uphillGradeFuelFactor * loadScale +
      steepSurplus * steepSurplus * 0.045;
  } else if (signedGrade < 0) {
    const downhillReduction = Math.min(0.76, Math.abs(signedGrade) * 0.11);
    gradeFuelMultiplier = Math.max(0.24, 1.0 - downhillReduction);
  }

  const gearRpmFuelFactor =
    signedGrade >= 0 && input.gearState !== 'D'
      ? input.gearState === 'D2'
        ? 1.06
        : 1.14
      : 1.0;

  const baseTractionLiters =
    (spec.flatCruiseLitersPer100Km / 100) * distanceKm * gradeFuelMultiplier * gearRpmFuelFactor;
  const idleLiters = speedKmh < 3 ? spec.flatCruiseLitersPer100Km * 0.08 * (dt / 3600) : 0;
  const tractionFuelLiters = baseTractionLiters + idleLiters;

  // 2. Dual-zone reefer power draw (T2B cold-chain compressor)
  const reeferEnabled = spec.supportsDualZoneReefer && (input.reeferActive ?? true);
  const ambientHeatLoadFactor = 1.0 + Math.max(0, ambientC - 25) * 0.018;
  const climbCondenserLoad = signedGrade > 4 ? 1.08 : 1.0;
  const reeferPowerDrawKw = reeferEnabled
    ? Math.round(spec.nominalReeferPowerKw * ambientHeatLoadFactor * climbCondenserLoad * 1000) /
      1000
    : 0;
  const reeferExtraFuelLiters = reeferEnabled ? reeferPowerDrawKw * (dt / 3600) * 0.34 : 0;

  const fuelConsumedLiters = tractionFuelLiters + reeferExtraFuelLiters;

  // 3. Downhill service-brake rotor heating vs low-gear engine-brake cooling
  const engineBrakeRetardRatio01 = ENGINE_BRAKE_RETARD_BY_GEAR[input.gearState];
  const gravityForceN = totalMassKg * 9.80665 * (absGrade / 100);

  let serviceBrakeHeatKj = 0;
  if (signedGrade < 0 && distanceStepM > 0) {
    const descentPotentialKj = (gravityForceN * distanceStepM) / 1000;
    const naturalDragFraction = clamp(0.08 + (speedKmh / 120) * 0.12, 0.08, 0.24);
    const netRetardDemandKj = descentPotentialKj * (1 - naturalDragFraction);
    const unabsorbedByEngineKj = netRetardDemandKj * (1 - engineBrakeRetardRatio01);
    serviceBrakeHeatKj = unabsorbedByEngineKj * pedal01;
  } else if (pedal01 > 0 && distanceStepM > 0) {
    const flatDecelPowerKw = (totalMassKg / 1000) * speedMps * pedal01 * 1.35;
    serviceBrakeHeatKj = flatDecelPowerKw * dt;
  }

  const heatingDeltaC = serviceBrakeHeatKj / spec.brakeThermalCapacityKjPerC;

  const airflowFactor = 0.45 + Math.min(1.6, speedKmh / 45);
  const gearCoolingBoost = LOW_GEAR_AIRFLOW_COOLING_BOOST[input.gearState];
  const pedalDragPenalty = 1.0 - 0.62 * pedal01;
  const effectiveCoolingCoeff =
    spec.convectiveCoolingRatePerSec *
    airflowFactor *
    gearCoolingBoost *
    Math.max(0.22, pedalDragPenalty);

  const excessTempC = Math.max(0, prevTempC - ambientC);
  const coolingDropC = excessTempC * (1 - Math.exp(-effectiveCoolingCoeff * dt));

  const unclampedNextTempC = prevTempC + heatingDeltaC - coolingDropC;
  const nextBrakeTempC =
    Math.round(clamp(unclampedNextTempC, ambientC, BRAKE_THERMAL_MAX_CAP_TEMP_C) * 100) / 100;
  const brakeTempDeltaC = Math.round((nextBrakeTempC - prevTempC) * 100) / 100;

  const thermalAlertLevel = classifyBrakeThermalAlert(nextBrakeTempC);
  const isThermalWarning = nextBrakeTempC >= BRAKE_THERMAL_WARNING_TEMP_C;
  const isBrakeFade = nextBrakeTempC >= BRAKE_THERMAL_FADE_TEMP_C;

  let brakeFadeEfficiency01 = 1.0;
  if (isBrakeFade) {
    const fadeProgress = clamp(
      (nextBrakeTempC - BRAKE_THERMAL_FADE_TEMP_C) /
        (BRAKE_THERMAL_MAX_CAP_TEMP_C - BRAKE_THERMAL_FADE_TEMP_C),
      0,
      1,
    );
    brakeFadeEfficiency01 = Math.round((0.72 - 0.32 * fadeProgress) * 1000) / 1000;
  } else if (isThermalWarning) {
    const warnProgress =
      (nextBrakeTempC - BRAKE_THERMAL_WARNING_TEMP_C) /
      (BRAKE_THERMAL_FADE_TEMP_C - BRAKE_THERMAL_WARNING_TEMP_C);
    brakeFadeEfficiency01 = Math.round((1.0 - 0.12 * warnProgress) * 1000) / 1000;
  }

  // 4. Accelerated wear on steep 6–9% mountain grades
  const isSteepGradeAcceleratedWear = absGrade >= STEEP_GRADE_WEAR_THRESHOLD_PCT;
  const steepWearMultiplier = isSteepGradeAcceleratedWear
    ? 1.85 + (absGrade - STEEP_GRADE_WEAR_THRESHOLD_PCT) * 0.42
    : 1.0 + absGrade * 0.08;

  const thermalPadWearMultiplier = isBrakeFade ? 2.6 : isThermalWarning ? 1.65 : 1.0;
  const brakingEffortFactor =
    signedGrade < 0
      ? 0.25 + pedal01 * (1.35 - 0.65 * engineBrakeRetardRatio01)
      : 0.12 + pedal01 * 0.5;

  const brakeWearDeltaPct =
    Math.round(
      distanceKm *
        0.042 *
        steepWearMultiplier *
        thermalPadWearMultiplier *
        brakingEffortFactor *
        100000,
    ) / 100000;

  const drivetrainClimbFactor =
    signedGrade > 0 ? 1.0 + signedGrade * 0.16 : 1.0 + engineBrakeRetardRatio01 * 0.22;
  const drivetrainWearDeltaPct =
    Math.round(distanceKm * 0.028 * steepWearMultiplier * drivetrainClimbFactor * 100000) / 100000;

  return Object.freeze({
    vehicleTier: input.vehicleTier,
    signedGradePct: signedGrade,
    absGradePct: absGrade,
    distanceStepM: Math.round(distanceStepM * 1000) / 1000,
    fuelConsumedLiters: Math.round(fuelConsumedLiters * 100000) / 100000,
    tractionFuelLiters: Math.round(tractionFuelLiters * 100000) / 100000,
    reeferExtraFuelLiters: Math.round(reeferExtraFuelLiters * 100000) / 100000,
    reeferPowerDrawKw,
    previousBrakeTempC: prevTempC,
    nextBrakeTempC,
    brakeTempDeltaC,
    engineBrakeRetardRatio01,
    thermalAlertLevel,
    isThermalWarning,
    isBrakeFade,
    brakeFadeEfficiency01,
    isSteepGradeAcceleratedWear,
    brakeWearDeltaPct,
    drivetrainWearDeltaPct,
  });
}
