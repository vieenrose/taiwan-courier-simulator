import {
  CHILLED_TARGET_TEMP_C,
  FROZEN_TARGET_TEMP_C,
  PRECOOL_SERVICE_PRICE_NTD,
} from './m8Types.ts';
import type {
  DualZoneThermalState,
  PrecoolServiceQuote,
  ReeferMode,
  ReeferParasiticLoadResult,
} from './m8Types.ts';
import { createInitialDualZoneThermalState } from './m8DualZoneThermalSim.ts';

export const MIN_RUNNING_REEFER_FUEL_LPH = 0.85 as const;
export const MAX_RUNNING_REEFER_FUEL_LPH = 2.40 as const;
export const MIN_RUNNING_PARASITIC_KW = 3.2 as const;
export const MAX_RUNNING_PARASITIC_KW = 6.8 as const;
export const DONGYOU_SHORE_POWER_KW = 7.5 as const;
export const DONGYOU_STATION_BRAND = '東油加油站' as const;

function clamp(val: number, minVal: number, maxVal: number): number {
  if (val < minVal) {
    return minVal;
  }
  if (val > maxVal) {
    return maxVal;
  }
  return val;
}

export function computeCondenserAirflowFactor(
  speedKmh: number,
  engineRpm: number,
): number {
  const clampedSpeed = Math.max(0, speedKmh);
  const clampedRpm = clamp(engineRpm, 650, 4200);
  if (clampedSpeed >= 48.0) {
    return 1.0;
  }
  // Low-speed hairpin crawl with high under-cab exhaust heat derates condenser airflow
  const ramRatio = clampedSpeed / 48.0;
  const highRpmHeatSoak = clamp((clampedRpm - 1800) / 2200, 0, 1.0) * 0.12;
  const factor = 0.68 + 0.32 * ramRatio - highRpmHeatSoak * (1.0 - ramRatio);
  return clamp(factor, 0.58, 1.0);
}

export function computeReeferParasiticLoad(
  mode: ReeferMode,
  ambientC: number,
  engineRpm: number,
  speedKmh: number,
  gradePct: number = 0,
): ReeferParasiticLoadResult {
  const airflowFactor = computeCondenserAirflowFactor(speedKmh, engineRpm);
  if (mode === 'standby_off') {
    return {
      mode,
      compressorRunning: false,
      extraFuelLph: 0,
      parasiticPowerKw: 0,
      condenserAirflowFactor: airflowFactor,
      effectiveCoolingEfficiency: 0,
      engineTorqueDragNm: 0,
      gradeClimbPenaltyKw: 0,
    };
  }

  const clampedAmbient = clamp(ambientC, -5.0, 45.0);
  const clampedRpm = clamp(engineRpm, 700, 4200);
  const positiveGrade = clamp(gradePct, 0, 16.0);

  const modeBaseKw =
    mode === 'continuous_max' ? 4.65 : mode === 'defrost' ? 3.85 : 3.35;
  const modeBaseFuelLph =
    mode === 'continuous_max' ? 1.58 : mode === 'defrost' ? 1.18 : 0.92;

  const ambientPressureRise = Math.max(0, clampedAmbient - 16.0);
  const headPressurePenalty = (1.0 - airflowFactor) * 1.65;
  const rpmBeltFrictionNorm = clamp((clampedRpm - 900) / 2600, 0, 1.0);
  const gradeThermalStrainKw = (positiveGrade / 8.0) * 0.58;

  const rawPowerKw =
    modeBaseKw +
    ambientPressureRise * 0.048 +
    headPressurePenalty * 0.72 +
    rpmBeltFrictionNorm * 0.52 +
    gradeThermalStrainKw;

  const parasiticPowerKw = clamp(
    rawPowerKw,
    MIN_RUNNING_PARASITIC_KW,
    MAX_RUNNING_PARASITIC_KW,
  );

  const rawFuelLph =
    modeBaseFuelLph +
    ambientPressureRise * 0.024 +
    headPressurePenalty * 0.34 +
    rpmBeltFrictionNorm * 0.24 +
    (positiveGrade / 8.0) * 0.16;

  const extraFuelLph = clamp(
    rawFuelLph,
    MIN_RUNNING_REEFER_FUEL_LPH,
    MAX_RUNNING_REEFER_FUEL_LPH,
  );

  // Power (kW) = Torque (Nm) * RPM / 9549.2965855
  const engineTorqueDragNm = (parasiticPowerKw * 9549.2965855) / clampedRpm;
  const gradeClimbPenaltyKw =
    positiveGrade > 0
      ? clamp(parasiticPowerKw * (0.12 + 0.035 * positiveGrade), 0, 3.2)
      : 0;

  const ambientDerate = clamp(
    1.0 - 0.01 * Math.max(0, clampedAmbient - 24.0),
    0.68,
    1.0,
  );
  const effectiveCoolingEfficiency =
    mode === 'defrost' ? 0 : clamp(airflowFactor * ambientDerate, 0.45, 1.0);

  return {
    mode,
    compressorRunning: true,
    extraFuelLph,
    parasiticPowerKw,
    condenserAirflowFactor: airflowFactor,
    effectiveCoolingEfficiency,
    engineTorqueDragNm,
    gradeClimbPenaltyKw,
  };
}

export function quoteDongyouPrecoolService(
  currentFrozenTempC: number,
  currentChilledTempC: number,
): PrecoolServiceQuote {
  const frozenDeltaC = Math.max(0, currentFrozenTempC - FROZEN_TARGET_TEMP_C);
  const chilledDeltaC = Math.max(
    0,
    currentChilledTempC - CHILLED_TARGET_TEMP_C,
  );
  const estimatedPullDownMin = clamp(
    Math.ceil(4.0 + frozenDeltaC * 0.55 + chilledDeltaC * 0.32),
    4,
    35,
  );

  return {
    stationBrand: DONGYOU_STATION_BRAND,
    priceNtd: PRECOOL_SERVICE_PRICE_NTD,
    shorePowerKw: DONGYOU_SHORE_POWER_KW,
    estimatedPullDownMin,
    targetFrozenTempC: FROZEN_TARGET_TEMP_C,
    targetChilledTempC: CHILLED_TARGET_TEMP_C,
    vehicleDieselBurnL: 0,
  };
}

export function applyDongyouShorePrecool(
  previousState: DualZoneThermalState,
): DualZoneThermalState {
  const quote = quoteDongyouPrecoolService(
    previousState.frozen.coreTempC,
    previousState.chilled.coreTempC,
  );
  const base = createInitialDualZoneThermalState({
    frozenAirTempC: FROZEN_TARGET_TEMP_C,
    frozenCoreTempC: FROZEN_TARGET_TEMP_C,
    chilledAirTempC: CHILLED_TARGET_TEMP_C,
    chilledCoreTempC: CHILLED_TARGET_TEMP_C,
    reeferMode:
      previousState.reeferMode === 'standby_off'
        ? 'eco_auto'
        : previousState.reeferMode,
    frostBuildUpPct: 0,
  });

  return {
    frozen: base.frozen,
    chilled: base.chilled,
    reeferMode: base.reeferMode,
    autoDefrostActive: false,
    frostBuildUpPct: 0,
    defrostElapsedSec: 0,
    elapsedSimSec:
      previousState.elapsedSimSec + quote.estimatedPullDownMin * 60,
    lastFrozenCoolingWatts: base.lastFrozenCoolingWatts,
    lastChilledCoolingWatts: base.lastChilledCoolingWatts,
    lastBulkheadHeatFlowWatts: base.lastBulkheadHeatFlowWatts,
  };
}
