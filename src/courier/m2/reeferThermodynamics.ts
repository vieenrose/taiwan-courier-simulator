/**
 * @file reeferThermodynamics.ts
 * @description Milestone 2 dual-zone cold-chain solver for Tier 2B Reefer:
 * ZoneFrozen (target -18.0°C, SLA [-22.0, -15.0]), ZoneChilled (target +3.5°C, SLA [0.0, +7.0]),
 * movable insulated bulkhead ratio [0.30..0.70], compressor cooling rate vs engine RPM/idle,
 * ambient & 台30 uphill climb thermal load, door + PVC strip-curtain incursion ΔT/dt,
 * cumulative degree-minute excursion (失溫累積度分) spoilage state machine, and pre-cool checks.
 */

import type { TempTier } from './fleetSpecs.ts';

export type ReeferZoneId = 'ZoneFrozen' | 'ZoneChilled';

export type ColdChainSpoilageStage =
  | 'NOMINAL'
  | 'WARNING_DRIFT'
  | 'MINOR_CLAIM'
  | 'SPOILED_REJECTED';

export interface ReeferZoneSpec {
  readonly id: ReeferZoneId;
  readonly labelZhTw: string;
  readonly targetTempC: number;
  readonly slaMinC: number;
  readonly slaMaxC: number;
  readonly ratedMaxCoolingKw: number;
}

export const REEFER_BULKHEAD_LIMITS = Object.freeze({
  minFrozenRatio: 0.3,
  maxFrozenRatio: 0.7,
  defaultFrozenRatio: 0.45,
  totalInternalVolumeM3: 16.0,
  pvcCurtainIncursionMultiplier: 0.38,
});

export const ZONE_FROZEN_SPEC: ReeferZoneSpec = Object.freeze({
  id: 'ZoneFrozen',
  labelZhTw: '前艙冷凍區 (-18°C)',
  targetTempC: -18.0,
  slaMinC: -22.0,
  slaMaxC: -15.0,
  ratedMaxCoolingKw: 3.9,
});

export const ZONE_CHILLED_SPEC: ReeferZoneSpec = Object.freeze({
  id: 'ZoneChilled',
  labelZhTw: '後艙冷藏區 (0–7°C)',
  targetTempC: 3.5,
  slaMinC: 0.0,
  slaMaxC: 7.0,
  ratedMaxCoolingKw: 2.7,
});

export const SPOILAGE_DEGREE_MINUTE_THRESHOLDS = Object.freeze({
  warningDriftMinDegMin: 0.05,
  minorClaimMinDegMin: 8.0,
  spoiledRejectedMinDegMin: 25.0,
});

const STAGE_SEVERITY: Readonly<Record<ColdChainSpoilageStage, number>> = Object.freeze({
  NOMINAL: 0,
  WARNING_DRIFT: 1,
  MINOR_CLAIM: 2,
  SPOILED_REJECTED: 3,
});

export interface ReeferZoneThermalState {
  readonly zoneId: ReeferZoneId;
  readonly tempC: number;
  readonly cargoMassKg: number;
  readonly inSlaBand: boolean;
  readonly instantDeltaCPerMin: number;
  readonly warmExcursionDegMin: number;
  readonly coldExcursionDegMin: number;
  readonly cumulativeExcursionDegMin: number;
  readonly spoilageStage: ColdChainSpoilageStage;
}

export interface DualZoneReeferState {
  readonly bulkheadFrozenRatio: number;
  readonly pvcStripCurtainIntact: boolean;
  readonly compressorEnabled: boolean;
  readonly frozen: ReeferZoneThermalState;
  readonly chilled: ReeferZoneThermalState;
  readonly elapsedSimSec: number;
}

export interface CreateReeferOptions {
  readonly bulkheadFrozenRatio?: number;
  readonly initialFrozenTempC?: number;
  readonly initialChilledTempC?: number;
  readonly frozenCargoMassKg?: number;
  readonly chilledCargoMassKg?: number;
  readonly pvcStripCurtainIntact?: boolean;
  readonly compressorEnabled?: boolean;
}

export function clampBulkheadRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) {
    return REEFER_BULKHEAD_LIMITS.defaultFrozenRatio;
  }
  return Number(
    Math.min(
      REEFER_BULKHEAD_LIMITS.maxFrozenRatio,
      Math.max(REEFER_BULKHEAD_LIMITS.minFrozenRatio, ratio),
    ).toFixed(4),
  );
}

function classifySpoilageStage(
  cumulativeDegMin: number,
  inSlaBand: boolean,
  previousStage: ColdChainSpoilageStage,
): ColdChainSpoilageStage {
  let candidate: ColdChainSpoilageStage = 'NOMINAL';
  if (cumulativeDegMin >= SPOILAGE_DEGREE_MINUTE_THRESHOLDS.spoiledRejectedMinDegMin) {
    candidate = 'SPOILED_REJECTED';
  } else if (cumulativeDegMin >= SPOILAGE_DEGREE_MINUTE_THRESHOLDS.minorClaimMinDegMin) {
    candidate = 'MINOR_CLAIM';
  } else if (
    !inSlaBand ||
    cumulativeDegMin >= SPOILAGE_DEGREE_MINUTE_THRESHOLDS.warningDriftMinDegMin
  ) {
    candidate = 'WARNING_DRIFT';
  }
  return STAGE_SEVERITY[candidate] >= STAGE_SEVERITY[previousStage] ? candidate : previousStage;
}

export function createInitialDualZoneReeferState(
  options: CreateReeferOptions = {},
): DualZoneReeferState {
  const ratio = clampBulkheadRatio(
    options.bulkheadFrozenRatio ?? REEFER_BULKHEAD_LIMITS.defaultFrozenRatio,
  );
  const fTemp = options.initialFrozenTempC ?? ZONE_FROZEN_SPEC.targetTempC;
  const cTemp = options.initialChilledTempC ?? ZONE_CHILLED_SPEC.targetTempC;
  const fInBand = fTemp >= ZONE_FROZEN_SPEC.slaMinC && fTemp <= ZONE_FROZEN_SPEC.slaMaxC;
  const cInBand = cTemp >= ZONE_CHILLED_SPEC.slaMinC && cTemp <= ZONE_CHILLED_SPEC.slaMaxC;

  return Object.freeze({
    bulkheadFrozenRatio: ratio,
    pvcStripCurtainIntact: options.pvcStripCurtainIntact ?? true,
    compressorEnabled: options.compressorEnabled ?? true,
    frozen: Object.freeze({
      zoneId: 'ZoneFrozen',
      tempC: Number(fTemp.toFixed(4)),
      cargoMassKg: Math.max(0, options.frozenCargoMassKg ?? 320),
      inSlaBand: fInBand,
      instantDeltaCPerMin: 0,
      warmExcursionDegMin: 0,
      coldExcursionDegMin: 0,
      cumulativeExcursionDegMin: 0,
      spoilageStage: fInBand ? 'NOMINAL' : 'WARNING_DRIFT',
    }),
    chilled: Object.freeze({
      zoneId: 'ZoneChilled',
      tempC: Number(cTemp.toFixed(4)),
      cargoMassKg: Math.max(0, options.chilledCargoMassKg ?? 420),
      inSlaBand: cInBand,
      instantDeltaCPerMin: 0,
      warmExcursionDegMin: 0,
      coldExcursionDegMin: 0,
      cumulativeExcursionDegMin: 0,
      spoilageStage: cInBand ? 'NOMINAL' : 'WARNING_DRIFT',
    }),
    elapsedSimSec: 0,
  });
}

export interface BulkheadAdjustResult {
  readonly ok: boolean;
  readonly clamped: boolean;
  readonly appliedRatio: number;
  readonly frozenVolumeM3: number;
  readonly chilledVolumeM3: number;
  readonly state: DualZoneReeferState;
}

export function setReeferBulkheadRatio(
  state: DualZoneReeferState,
  requestedRatio: number,
): BulkheadAdjustResult {
  const appliedRatio = clampBulkheadRatio(requestedRatio);
  const clamped = Math.abs(appliedRatio - requestedRatio) > 1e-6;
  const totalVol = REEFER_BULKHEAD_LIMITS.totalInternalVolumeM3;
  const frozenVolumeM3 = Number((totalVol * appliedRatio).toFixed(3));
  const chilledVolumeM3 = Number((totalVol * (1 - appliedRatio)).toFixed(3));

  return Object.freeze({
    ok: true,
    clamped,
    appliedRatio,
    frozenVolumeM3,
    chilledVolumeM3,
    state: Object.freeze({
      ...state,
      bulkheadFrozenRatio: appliedRatio,
    }),
  });
}

export interface ReeferStepInput {
  readonly ambientTempC: number;
  readonly engineRpm: number;
  readonly roadGradePct: number;
  readonly vehicleSpeedKmh: number;
  readonly rearDoorOpen: boolean;
  readonly sideDoorOpen: boolean;
  readonly bulkheadDoorOpen?: boolean;
  readonly solarLoad01?: number;
  readonly shorePowerConnected?: boolean;
}

export function computeCompressorCapacityFactor(
  engineRpm: number,
  roadGradePct: number,
  ambientTempC: number,
  shorePowerConnected: boolean = false,
): number {
  if (shorePowerConnected) {
    return 0.94;
  }
  if (engineRpm <= 100) {
    return 0;
  }
  const clampedRpm = Math.max(550, Math.min(3000, engineRpm));
  const rpmFactor = Math.min(1.0, 0.44 + ((clampedRpm - 550) / (1950 - 550)) * 0.56);
  const positiveClimb = Math.max(0, roadGradePct);
  const climbCondenserDerate = Math.max(0.76, 1.0 - positiveClimb * 0.018);
  const ambientCondenserDerate = Math.max(0.78, 1.0 - Math.max(0, ambientTempC - 26) * 0.012);
  return Number((rpmFactor * climbCondenserDerate * ambientCondenserDerate).toFixed(4));
}

function computeZoneCoolingKw(
  tempC: number,
  spec: ReeferZoneSpec,
  capacityFactor: number,
  compressorEnabled: boolean,
): number {
  if (!compressorEnabled || capacityFactor <= 0) {
    return 0;
  }
  const errorAboveTarget = tempC - spec.targetTempC;
  if (errorAboveTarget <= -0.35) {
    return 0;
  }
  const modulation = Math.min(1.0, Math.max(0.0, (errorAboveTarget + 0.35) / 1.8));
  return spec.ratedMaxCoolingKw * capacityFactor * modulation;
}

export function stepReeferThermodynamics(
  state: DualZoneReeferState,
  input: ReeferStepInput,
  dtSec: number,
): DualZoneReeferState {
  if (dtSec <= 0) {
    return state;
  }

  const subStepMaxSec = 1.0;
  const steps = Math.max(1, Math.ceil(dtSec / subStepMaxSec));
  const hSec = dtSec / steps;

  const totalVol = REEFER_BULKHEAD_LIMITS.totalInternalVolumeM3;
  const fVol = totalVol * state.bulkheadFrozenRatio;
  const cVol = totalVol * (1 - state.bulkheadFrozenRatio);

  const fThermalMassKjPerC = 26.0 * fVol + 0.15 * state.frozen.cargoMassKg;
  const cThermalMassKjPerC = 26.0 * cVol + 0.17 * state.chilled.cargoMassKg;

  const solarSkinRiseC = 8.5 * Math.min(1, Math.max(0, input.solarLoad01 ?? 0.5));
  const climbEngineHeatC = Math.max(0, input.roadGradePct) * 1.35;
  const effectiveSkinAmbientC = input.ambientTempC + solarSkinRiseC;

  const capFactor = computeCompressorCapacityFactor(
    input.engineRpm,
    input.roadGradePct,
    input.ambientTempC,
    input.shorePowerConnected ?? false,
  );

  const curtainMult = state.pvcStripCurtainIntact
    ? REEFER_BULKHEAD_LIMITS.pvcCurtainIncursionMultiplier
    : 1.0;

  let fTemp = state.frozen.tempC;
  let cTemp = state.chilled.tempC;
  let fWarmDegMin = state.frozen.warmExcursionDegMin;
  let fColdDegMin = state.frozen.coldExcursionDegMin;
  let cWarmDegMin = state.chilled.warmExcursionDegMin;
  let cColdDegMin = state.chilled.coldExcursionDegMin;

  let lastFDtPerMin = 0;
  let lastCDtPerMin = 0;

  for (let i = 0; i < steps; i += 1) {
    const fWallConductKw =
      0.0175 *
      (0.4 + state.bulkheadFrozenRatio) *
      (effectiveSkinAmbientC + climbEngineHeatC - fTemp);
    const cWallConductKw =
      0.0185 *
      (0.4 + (1 - state.bulkheadFrozenRatio)) *
      (effectiveSkinAmbientC + climbEngineHeatC * 0.75 - cTemp);

    const bulkheadExchangeKw = 0.0042 * (cTemp - fTemp) * (input.bulkheadDoorOpen ? 16.0 : 1.0);

    const rearDoorKw = input.rearDoorOpen
      ? Math.max(0, input.ambientTempC - cTemp) * 0.96 * curtainMult
      : 0;

    const sideDoorFrozenKw = input.sideDoorOpen
      ? Math.max(0, input.ambientTempC - fTemp) * 0.34 * curtainMult
      : 0;

    const rearSpillToFrozenKw =
      input.rearDoorOpen && (input.bulkheadDoorOpen ?? false)
        ? Math.max(0, input.ambientTempC - fTemp) * 0.25 * curtainMult
        : input.rearDoorOpen
          ? Math.max(0, cTemp - fTemp) * 0.03 * curtainMult
          : 0;

    const fCoolKw = computeZoneCoolingKw(
      fTemp,
      ZONE_FROZEN_SPEC,
      capFactor,
      state.compressorEnabled,
    );
    const cCoolKw = computeZoneCoolingKw(
      cTemp,
      ZONE_CHILLED_SPEC,
      capFactor,
      state.compressorEnabled,
    );

    const fNetKw =
      fWallConductKw + bulkheadExchangeKw + sideDoorFrozenKw + rearSpillToFrozenKw - fCoolKw;
    const cNetKw = cWallConductKw - bulkheadExchangeKw + rearDoorKw - cCoolKw;

    const dFT = (fNetKw * hSec) / fThermalMassKjPerC;
    const dCT = (cNetKw * hSec) / cThermalMassKjPerC;

    fTemp += dFT;
    cTemp += dCT;

    lastFDtPerMin = (dFT / hSec) * 60;
    lastCDtPerMin = (dCT / hSec) * 60;

    const dtMin = hSec / 60;
    if (fTemp > ZONE_FROZEN_SPEC.slaMaxC) {
      fWarmDegMin += (fTemp - ZONE_FROZEN_SPEC.slaMaxC) * dtMin;
    } else if (fTemp < ZONE_FROZEN_SPEC.slaMinC) {
      fColdDegMin += (ZONE_FROZEN_SPEC.slaMinC - fTemp) * dtMin;
    }

    if (cTemp > ZONE_CHILLED_SPEC.slaMaxC) {
      cWarmDegMin += (cTemp - ZONE_CHILLED_SPEC.slaMaxC) * dtMin;
    } else if (cTemp < ZONE_CHILLED_SPEC.slaMinC) {
      cColdDegMin += (ZONE_CHILLED_SPEC.slaMinC - cTemp) * dtMin;
    }
  }

  const fInBand = fTemp >= ZONE_FROZEN_SPEC.slaMinC && fTemp <= ZONE_FROZEN_SPEC.slaMaxC;
  const cInBand = cTemp >= ZONE_CHILLED_SPEC.slaMinC && cTemp <= ZONE_CHILLED_SPEC.slaMaxC;
  const fTotalDegMin = fWarmDegMin + fColdDegMin;
  const cTotalDegMin = cWarmDegMin + cColdDegMin;

  return Object.freeze({
    ...state,
    elapsedSimSec: Number((state.elapsedSimSec + dtSec).toFixed(3)),
    frozen: Object.freeze({
      zoneId: 'ZoneFrozen',
      tempC: Number(fTemp.toFixed(4)),
      cargoMassKg: state.frozen.cargoMassKg,
      inSlaBand: fInBand,
      instantDeltaCPerMin: Number(lastFDtPerMin.toFixed(4)),
      warmExcursionDegMin: Number(fWarmDegMin.toFixed(4)),
      coldExcursionDegMin: Number(fColdDegMin.toFixed(4)),
      cumulativeExcursionDegMin: Number(fTotalDegMin.toFixed(4)),
      spoilageStage: classifySpoilageStage(fTotalDegMin, fInBand, state.frozen.spoilageStage),
    }),
    chilled: Object.freeze({
      zoneId: 'ZoneChilled',
      tempC: Number(cTemp.toFixed(4)),
      cargoMassKg: state.chilled.cargoMassKg,
      inSlaBand: cInBand,
      instantDeltaCPerMin: Number(lastCDtPerMin.toFixed(4)),
      warmExcursionDegMin: Number(cWarmDegMin.toFixed(4)),
      coldExcursionDegMin: Number(cColdDegMin.toFixed(4)),
      cumulativeExcursionDegMin: Number(cTotalDegMin.toFixed(4)),
      spoilageStage: classifySpoilageStage(cTotalDegMin, cInBand, state.chilled.spoilageStage),
    }),
  });
}

export interface PreCoolInspectionVerdict {
  readonly accepted: boolean;
  readonly reasonCode:
    | 'ACCEPTED_PRECOOLED'
    | 'REJECTED_WARM_FROZEN_SHIPMENT'
    | 'REJECTED_WARM_CHILLED_SHIPMENT'
    | 'REJECTED_FREEZING_CHILLED_PRODUCE';
  readonly pdaPromptZhTw: string;
}

export function inspectInboundColdParcelPreCool(
  tempTier: TempTier,
  measuredCoreTempC: number,
): PreCoolInspectionVerdict {
  if (tempTier === 'frozen') {
    if (measuredCoreTempC > -12.0) {
      return Object.freeze({
        accepted: false,
        reasonCode: 'REJECTED_WARM_FROZEN_SHIPMENT',
        pdaPromptZhTw: `未預冷拒收：冷凍貨品核心溫度 ${measuredCoreTempC.toFixed(1)}°C 高於 -12.0°C 門檻`,
      });
    }
    return Object.freeze({
      accepted: true,
      reasonCode: 'ACCEPTED_PRECOOLED',
      pdaPromptZhTw: '預冷查驗合格：准予裝入前艙冷凍區 (-18°C)',
    });
  }

  if (tempTier === 'chilled') {
    if (measuredCoreTempC > 8.5) {
      return Object.freeze({
        accepted: false,
        reasonCode: 'REJECTED_WARM_CHILLED_SHIPMENT',
        pdaPromptZhTw: `未預冷拒收：冷藏生鮮溫度 ${measuredCoreTempC.toFixed(1)}°C 高於 +8.5°C 門檻`,
      });
    }
    if (measuredCoreTempC < -0.5) {
      return Object.freeze({
        accepted: false,
        reasonCode: 'REJECTED_FREEZING_CHILLED_PRODUCE',
        pdaPromptZhTw: `凍傷拒收：冷藏蔬果溫度 ${measuredCoreTempC.toFixed(1)}°C 已結冰受損`,
      });
    }
    return Object.freeze({
      accepted: true,
      reasonCode: 'ACCEPTED_PRECOOLED',
      pdaPromptZhTw: '預冷查驗合格：准予裝入後艙冷藏區 (0–7°C)',
    });
  }

  return Object.freeze({
    accepted: true,
    reasonCode: 'ACCEPTED_PRECOOLED',
    pdaPromptZhTw: '常溫貨件免預冷查驗',
  });
}
