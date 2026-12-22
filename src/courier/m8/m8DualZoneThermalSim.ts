import {
  CHILLED_TARGET_TEMP_C,
  COLD_CHAIN_SLA_BANDS,
  EXCURSION_STAGES,
  FROZEN_TARGET_TEMP_C,
} from './m8Types.ts';
import type {
  ColdZoneId,
  ColdZoneThermalNodeState,
  DualZoneThermalEnv,
  DualZoneThermalState,
  ExcursionStage,
  ReeferMode,
} from './m8Types.ts';

export const SEA_LEVEL_MEAN_TEMP_C = 23.5 as const;
export const SEA_LEVEL_DIURNAL_AMPLITUDE_C = 5.0 as const;
export const DIURNAL_PEAK_CLOCK_MIN = 840 as const;
export const ELEVATION_LAPSE_RATE_C_PER_M = 0.0065 as const;
export const TUNNEL_BORE_HEAT_DELTA_C = 6.8 as const;

const MINUTES_PER_DAY = 1440;
const MAX_ODE_SUBSTEP_SEC = 1.0;
const MIN_PHYS_TEMP_C = -40.0;
const MAX_PHYS_TEMP_C = 65.0;

const UA_WALL_FROZEN_W_PER_K = 15.5;
const UA_WALL_CHILLED_W_PER_K = 17.5;
const UA_BULKHEAD_W_PER_K = 6.4;

const UA_AIR_CORE_FROZEN_W_PER_K = 145.0;
const UA_AIR_CORE_CHILLED_W_PER_K = 155.0;

const C_AIR_FROZEN_J_PER_K = 2400.0;
const C_CORE_FROZEN_J_PER_K = 16000.0;
const C_AIR_CHILLED_J_PER_K = 2700.0;
const C_CORE_CHILLED_J_PER_K = 18000.0;

const EVAP_MAX_FROZEN_WATTS = 2650.0;
const EVAP_MAX_CHILLED_WATTS = 1480.0;

const AUTO_DEFROST_TRIGGER_PCT = 88.0;
const AUTO_DEFROST_CLEAR_PCT = 4.0;
const MAX_DEFROST_CYCLE_SEC = 210.0;
const DEFROST_MELT_PCT_PER_SEC = 0.52;
const DEFROST_HEAT_FROZEN_WATTS = 175.0;
const DEFROST_HEAT_CHILLED_WATTS = 80.0;

function clamp(val: number, minVal: number, maxVal: number): number {
  if (val < minVal) {
    return minVal;
  }
  if (val > maxVal) {
    return maxVal;
  }
  return val;
}

export function normalizeClockMinutes(clockMin: number): number {
  const mod = clockMin % MINUTES_PER_DAY;
  return mod < 0 ? mod + MINUTES_PER_DAY : mod;
}

export function rankExcursionStage(stage: ExcursionStage): number {
  return EXCURSION_STAGES.indexOf(stage);
}

export function worstExcursionStage(
  a: ExcursionStage,
  b: ExcursionStage,
): ExcursionStage {
  return rankExcursionStage(a) >= rankExcursionStage(b) ? a : b;
}

export function computeAmbientTempC(
  clockMin: number,
  elevationM: number,
  inTunnelBore: boolean,
): number {
  const wrappedMin = normalizeClockMinutes(clockMin);
  const phaseRad =
    (2.0 * Math.PI * (wrappedMin - DIURNAL_PEAK_CLOCK_MIN)) / MINUTES_PER_DAY;
  const seaLevelC =
    SEA_LEVEL_MEAN_TEMP_C + SEA_LEVEL_DIURNAL_AMPLITUDE_C * Math.cos(phaseRad);
  const clampedElevM = Math.max(0, elevationM);
  const elevationAdjustedC =
    seaLevelC - ELEVATION_LAPSE_RATE_C_PER_M * clampedElevM;
  const boreDeltaC = inTunnelBore ? TUNNEL_BORE_HEAT_DELTA_C : 0.0;
  return clamp(elevationAdjustedC + boreDeltaC, -15.0, 50.0);
}

export function isInSpoilTemperatureBand(
  zoneId: ColdZoneId,
  tempC: number,
): boolean {
  const band = COLD_CHAIN_SLA_BANDS[zoneId];
  if (tempC > band.spoilAboveC) {
    return true;
  }
  if (band.freezeDamageBelowC !== null && tempC < band.freezeDamageBelowC) {
    return true;
  }
  return false;
}

export function isOutsideNominalBand(
  zoneId: ColdZoneId,
  tempC: number,
): boolean {
  const band = COLD_CHAIN_SLA_BANDS[zoneId];
  if (tempC > band.warnAboveC) {
    return true;
  }
  if (band.warnBelowC !== null && tempC < band.warnBelowC) {
    return true;
  }
  return false;
}

export function classifyColdZoneStage(
  zoneId: ColdZoneId,
  coreTempC: number,
  sustainedSpoilSec: number,
  spoiledLatched: boolean = false,
): ExcursionStage {
  const band = COLD_CHAIN_SLA_BANDS[zoneId];
  const inSpoilBand = isInSpoilTemperatureBand(zoneId, coreTempC);
  if (
    spoiledLatched ||
    (inSpoilBand && sustainedSpoilSec >= band.spoilSustainedSec)
  ) {
    return 'spoiled';
  }
  if (
    inSpoilBand ||
    coreTempC > band.criticalAboveC ||
    (band.criticalBelowC !== null && coreTempC < band.criticalBelowC)
  ) {
    return 'critical';
  }
  if (
    coreTempC > band.warnAboveC ||
    (band.warnBelowC !== null && coreTempC < band.warnBelowC)
  ) {
    return 'warn';
  }
  return 'nominal';
}

export interface InitialDualZoneOptions {
  readonly frozenAirTempC?: number | undefined;
  readonly frozenCoreTempC?: number | undefined;
  readonly chilledAirTempC?: number | undefined;
  readonly chilledCoreTempC?: number | undefined;
  readonly reeferMode?: ReeferMode | undefined;
  readonly frostBuildUpPct?: number | undefined;
}

export function createInitialDualZoneThermalState(
  options?: InitialDualZoneOptions,
): DualZoneThermalState {
  const frozenAir = options?.frozenAirTempC ?? FROZEN_TARGET_TEMP_C;
  const frozenCore = options?.frozenCoreTempC ?? FROZEN_TARGET_TEMP_C;
  const chilledAir = options?.chilledAirTempC ?? CHILLED_TARGET_TEMP_C;
  const chilledCore = options?.chilledCoreTempC ?? CHILLED_TARGET_TEMP_C;
  const reeferMode = options?.reeferMode ?? 'eco_auto';
  const frostPct = clamp(options?.frostBuildUpPct ?? 0, 0, 100);

  const frozenNode: ColdZoneThermalNodeState = {
    zoneId: 'frozen_minus18',
    airTempC: clamp(frozenAir, MIN_PHYS_TEMP_C, MAX_PHYS_TEMP_C),
    coreTempC: clamp(frozenCore, MIN_PHYS_TEMP_C, MAX_PHYS_TEMP_C),
    stage: classifyColdZoneStage('frozen_minus18', frozenCore, 0, false),
    sustainedExcursionSec: 0,
    sustainedSpoilSec: 0,
    spoiledLatched: false,
  };

  const chilledNode: ColdZoneThermalNodeState = {
    zoneId: 'chilled_plus35',
    airTempC: clamp(chilledAir, MIN_PHYS_TEMP_C, MAX_PHYS_TEMP_C),
    coreTempC: clamp(chilledCore, MIN_PHYS_TEMP_C, MAX_PHYS_TEMP_C),
    stage: classifyColdZoneStage('chilled_plus35', chilledCore, 0, false),
    sustainedExcursionSec: 0,
    sustainedSpoilSec: 0,
    spoiledLatched: false,
  };

  return {
    frozen: frozenNode,
    chilled: chilledNode,
    reeferMode,
    autoDefrostActive: reeferMode === 'defrost',
    frostBuildUpPct: frostPct,
    defrostElapsedSec: 0,
    elapsedSimSec: 0,
    lastFrozenCoolingWatts: 0,
    lastChilledCoolingWatts: 0,
    lastBulkheadHeatFlowWatts:
      UA_BULKHEAD_W_PER_K * (chilledNode.airTempC - frozenNode.airTempC),
  };
}

function computeZoneEvaporatorWatts(
  mode: ReeferMode,
  defrostActive: boolean,
  shorePowerActive: boolean,
  airTempC: number,
  coreTempC: number,
  targetTempC: number,
  maxCapWatts: number,
  ambientC: number,
  frostPct: number,
  condenserAirflowFactor: number,
  protectFreezeFloor: boolean,
): number {
  if (defrostActive) {
    return 0;
  }
  if (mode === 'standby_off' && !shorePowerActive) {
    return 0;
  }

  const ambientCopFactor = clamp(
    1.0 - 0.011 * Math.max(0, ambientC - 24.0),
    0.64,
    1.06,
  );
  const frostPenaltyFactor = 1.0 - 0.28 * (clamp(frostPct, 0, 100) / 100.0);
  const airflowFactor = shorePowerActive
    ? 1.0
    : clamp(condenserAirflowFactor, 0.55, 1.05);
  const availableWatts =
    maxCapWatts * ambientCopFactor * frostPenaltyFactor * airflowFactor;

  const blendedTempC = 0.65 * airTempC + 0.35 * coreTempC;
  const errorC = blendedTempC - targetTempC;

  if (protectFreezeFloor && airTempC <= 1.2) {
    return 0;
  }

  const effectiveContinuous = mode === 'continuous_max' || shorePowerActive;
  if (effectiveContinuous) {
    if (protectFreezeFloor) {
      const demand = clamp((errorC + 0.45) / 1.4, 0, 1.0);
      return availableWatts * demand;
    }
    const subcoolDemand = clamp((errorC + 1.4) / 1.8, 0, 1.0);
    return availableWatts * subcoolDemand;
  }

  // eco_auto proportional regulation around targetTempC without deep over-subcooling
  if (errorC <= -0.25) {
    return 0;
  }
  const ecoDemand = clamp((errorC + 0.25) / 1.6, 0, 0.88);
  return availableWatts * ecoDemand;
}

export function stepDualZoneThermal(
  state: DualZoneThermalState,
  env: DualZoneThermalEnv,
  dtSec: number,
): DualZoneThermalState {
  if (!(dtSec > 0) || !Number.isFinite(dtSec)) {
    return {
      frozen: {
        zoneId: state.frozen.zoneId,
        airTempC: state.frozen.airTempC,
        coreTempC: state.frozen.coreTempC,
        stage: state.frozen.stage,
        sustainedExcursionSec: state.frozen.sustainedExcursionSec,
        sustainedSpoilSec: state.frozen.sustainedSpoilSec,
        spoiledLatched: state.frozen.spoiledLatched,
      },
      chilled: {
        zoneId: state.chilled.zoneId,
        airTempC: state.chilled.airTempC,
        coreTempC: state.chilled.coreTempC,
        stage: state.chilled.stage,
        sustainedExcursionSec: state.chilled.sustainedExcursionSec,
        sustainedSpoilSec: state.chilled.sustainedSpoilSec,
        spoiledLatched: state.chilled.spoiledLatched,
      },
      reeferMode: state.reeferMode,
      autoDefrostActive: state.autoDefrostActive,
      frostBuildUpPct: state.frostBuildUpPct,
      defrostElapsedSec: state.defrostElapsedSec,
      elapsedSimSec: state.elapsedSimSec,
      lastFrozenCoolingWatts: state.lastFrozenCoolingWatts,
      lastChilledCoolingWatts: state.lastChilledCoolingWatts,
      lastBulkheadHeatFlowWatts: state.lastBulkheadHeatFlowWatts,
    };
  }

  const ambientC = clamp(env.ambientTempC, -20.0, 55.0);
  const ingressFrozenW = Math.max(0, env.doorIngressFrozenWatts ?? 0);
  const ingressChilledW = Math.max(0, env.doorIngressChilledWatts ?? 0);
  const humidityPct = clamp(env.doorHumidityPct ?? 72.0, 10.0, 100.0);
  const airflowFactor = clamp(env.condenserAirflowFactor ?? 1.0, 0.55, 1.05);
  const shorePower = env.shorePowerActive === true;

  const steps = Math.max(1, Math.ceil(dtSec / MAX_ODE_SUBSTEP_SEC));
  const h = dtSec / steps;

  let frozenAirC = state.frozen.airTempC;
  let frozenCoreC = state.frozen.coreTempC;
  let frozenExcursionSec = state.frozen.sustainedExcursionSec;
  let frozenSpoilSec = state.frozen.sustainedSpoilSec;
  let frozenLatched = state.frozen.spoiledLatched;

  let chilledAirC = state.chilled.airTempC;
  let chilledCoreC = state.chilled.coreTempC;
  let chilledExcursionSec = state.chilled.sustainedExcursionSec;
  let chilledSpoilSec = state.chilled.sustainedSpoilSec;
  let chilledLatched = state.chilled.spoiledLatched;

  let frostPct = state.frostBuildUpPct;
  let autoDefrost = state.autoDefrostActive;
  let defrostSec = state.defrostElapsedSec;

  let lastQCoolFrozen = state.lastFrozenCoolingWatts;
  let lastQCoolChilled = state.lastChilledCoolingWatts;
  let lastQBulkhead = state.lastBulkheadHeatFlowWatts;

  for (let i = 0; i < steps; i += 1) {
    if (state.reeferMode === 'defrost') {
      autoDefrost = true;
    } else if (state.reeferMode === 'standby_off' && !shorePower) {
      autoDefrost = false;
      defrostSec = 0;
    } else if (!autoDefrost && frostPct >= AUTO_DEFROST_TRIGGER_PCT) {
      autoDefrost = true;
      defrostSec = 0;
    }

    const defrostRunning = state.reeferMode === 'defrost' || autoDefrost;

    const qCoolFrozen = computeZoneEvaporatorWatts(
      state.reeferMode,
      defrostRunning,
      shorePower,
      frozenAirC,
      frozenCoreC,
      FROZEN_TARGET_TEMP_C,
      EVAP_MAX_FROZEN_WATTS,
      ambientC,
      frostPct,
      airflowFactor,
      false,
    );

    const qCoolChilled = computeZoneEvaporatorWatts(
      state.reeferMode,
      defrostRunning,
      shorePower,
      chilledAirC,
      chilledCoreC,
      CHILLED_TARGET_TEMP_C,
      EVAP_MAX_CHILLED_WATTS,
      ambientC,
      frostPct,
      airflowFactor,
      true,
    );

    // Chilled freeze-guard cabin trim heater when cold bulkhead bleed pulls chilled air below +2.2°C
    const chilledTrimGuardWatts =
      (state.reeferMode !== 'standby_off' || shorePower) &&
      !defrostRunning &&
      chilledAirC < 2.2
        ? clamp((2.2 - chilledAirC) * 190.0, 0, 380.0)
        : 0;

    const qWallFrozen = UA_WALL_FROZEN_W_PER_K * (ambientC - frozenAirC);
    const qWallChilled = UA_WALL_CHILLED_W_PER_K * (ambientC - chilledAirC);
    const qBulkhead = UA_BULKHEAD_W_PER_K * (chilledAirC - frozenAirC);

    const qCoreToFrozenAir =
      UA_AIR_CORE_FROZEN_W_PER_K * (frozenCoreC - frozenAirC);
    const qCoreToChilledAir =
      UA_AIR_CORE_CHILLED_W_PER_K * (chilledCoreC - chilledAirC);

    const qDefrostFrozen =
      defrostRunning && frostPct > 0.2 ? DEFROST_HEAT_FROZEN_WATTS : 0;
    const qDefrostChilled =
      defrostRunning && frostPct > 0.2 ? DEFROST_HEAT_CHILLED_WATTS : 0;

    const netFrozenAirW =
      qWallFrozen +
      qBulkhead +
      ingressFrozenW +
      qCoreToFrozenAir +
      qDefrostFrozen -
      qCoolFrozen;
    const netFrozenCoreW = -qCoreToFrozenAir;

    const netChilledAirW =
      qWallChilled -
      qBulkhead +
      ingressChilledW +
      qCoreToChilledAir +
      qDefrostChilled +
      chilledTrimGuardWatts -
      qCoolChilled;
    const netChilledCoreW = -qCoreToChilledAir;

    frozenAirC = clamp(
      frozenAirC + (netFrozenAirW / C_AIR_FROZEN_J_PER_K) * h,
      MIN_PHYS_TEMP_C,
      MAX_PHYS_TEMP_C,
    );
    frozenCoreC = clamp(
      frozenCoreC + (netFrozenCoreW / C_CORE_FROZEN_J_PER_K) * h,
      MIN_PHYS_TEMP_C,
      MAX_PHYS_TEMP_C,
    );

    chilledAirC = clamp(
      chilledAirC + (netChilledAirW / C_AIR_CHILLED_J_PER_K) * h,
      MIN_PHYS_TEMP_C,
      MAX_PHYS_TEMP_C,
    );
    chilledCoreC = clamp(
      chilledCoreC + (netChilledCoreW / C_CORE_CHILLED_J_PER_K) * h,
      MIN_PHYS_TEMP_C,
      MAX_PHYS_TEMP_C,
    );

    if (defrostRunning) {
      defrostSec += h;
      frostPct = clamp(frostPct - DEFROST_MELT_PCT_PER_SEC * h, 0, 100);
      if (
        state.reeferMode !== 'defrost' &&
        (frostPct <= AUTO_DEFROST_CLEAR_PCT ||
          defrostSec >= MAX_DEFROST_CYCLE_SEC)
      ) {
        autoDefrost = false;
        defrostSec = 0;
      }
    } else if (qCoolFrozen + qCoolChilled > 50.0) {
      const doorMoistureBoost =
        ingressFrozenW + ingressChilledW > 40.0
          ? 1.0 + 2.4 * (humidityPct / 100.0)
          : 1.0;
      const coolingUtil =
        (qCoolFrozen + qCoolChilled) /
        (EVAP_MAX_FROZEN_WATTS + EVAP_MAX_CHILLED_WATTS);
      frostPct = clamp(
        frostPct + 0.018 * coolingUtil * doorMoistureBoost * h,
        0,
        100,
      );
    }

    if (isOutsideNominalBand('frozen_minus18', frozenCoreC)) {
      frozenExcursionSec += h;
    } else {
      frozenExcursionSec = 0;
    }

    if (isInSpoilTemperatureBand('frozen_minus18', frozenCoreC)) {
      frozenSpoilSec += h;
      if (
        frozenSpoilSec >= COLD_CHAIN_SLA_BANDS.frozen_minus18.spoilSustainedSec
      ) {
        frozenLatched = true;
      }
    } else {
      frozenSpoilSec = 0;
    }

    if (isOutsideNominalBand('chilled_plus35', chilledCoreC)) {
      chilledExcursionSec += h;
    } else {
      chilledExcursionSec = 0;
    }

    if (isInSpoilTemperatureBand('chilled_plus35', chilledCoreC)) {
      chilledSpoilSec += h;
      if (
        chilledSpoilSec >= COLD_CHAIN_SLA_BANDS.chilled_plus35.spoilSustainedSec
      ) {
        chilledLatched = true;
      }
    } else {
      chilledSpoilSec = 0;
    }

    lastQCoolFrozen = qCoolFrozen;
    lastQCoolChilled = qCoolChilled;
    lastQBulkhead = qBulkhead;
  }

  const frozenStage = classifyColdZoneStage(
    'frozen_minus18',
    frozenCoreC,
    frozenSpoilSec,
    frozenLatched,
  );
  const chilledStage = classifyColdZoneStage(
    'chilled_plus35',
    chilledCoreC,
    chilledSpoilSec,
    chilledLatched,
  );

  return {
    frozen: {
      zoneId: 'frozen_minus18',
      airTempC: frozenAirC,
      coreTempC: frozenCoreC,
      stage: frozenStage,
      sustainedExcursionSec: frozenExcursionSec,
      sustainedSpoilSec: frozenSpoilSec,
      spoiledLatched: frozenLatched,
    },
    chilled: {
      zoneId: 'chilled_plus35',
      airTempC: chilledAirC,
      coreTempC: chilledCoreC,
      stage: chilledStage,
      sustainedExcursionSec: chilledExcursionSec,
      sustainedSpoilSec: chilledSpoilSec,
      spoiledLatched: chilledLatched,
    },
    reeferMode: state.reeferMode,
    autoDefrostActive: autoDefrost,
    frostBuildUpPct: frostPct,
    defrostElapsedSec: defrostSec,
    elapsedSimSec: state.elapsedSimSec + dtSec,
    lastFrozenCoolingWatts: lastQCoolFrozen,
    lastChilledCoolingWatts: lastQCoolChilled,
    lastBulkheadHeatFlowWatts: lastQBulkhead,
  };
}
