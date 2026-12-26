/**
 * Milestone 15 (v3.0 Living Taiwan World) — Physics-Coupled Cargo Fragility, Cold-Chain & Shift Payout.
 * - Integrates 6-DOF vertical jounce (>1.65 G), lateral cornering (>0.48 G), hard braking jerk,
 *   and reefer thermal drift (target <= -16.0°C) into per-parcel integrity (100%..0%).
 * - Settles integer NT$ shift tariff + 準時送達獎勵 + 無損冷鏈完好加成 + 禮讓機車安全駕駛獎金,
 *   exact COD 代收貨款 reconciliation (codDiscrepancy === 0), and East-Taiwan courier reputation tiers.
 */

import {
  type CourierParcelSpec,
  type CourierReputationTier,
  type CourierShiftManifest,
  M15_FRAGILITY_CONSTANTS,
  M15_REPUTATION_TIERS,
  clamp,
} from './m15LivingWorldContracts';

export interface CargoFragilityTracker {
  readonly totalParcels: number;
  readonly parcelSpecs: readonly CourierParcelSpec[];
  readonly integrityPct: Float32Array;
  readonly deliveredMask: Uint8Array;
  readonly verticalDamagePct: Float32Array;
  readonly lateralDamagePct: Float32Array;
  readonly jerkDamagePct: Float32Array;
  readonly thermalDamagePct: Float32Array;
  daizhuanEncroachmentCount: number;
  scooterNearMissCount: number;
  minObservedScooterClearanceM: number;
}

export interface CargoFragilityStepInput {
  readonly dtSec: number;
  readonly verticalPeakG: number;
  readonly lateralAccelG: number;
  readonly brakingJerkMps3: number;
  readonly reeferTempC: number;
}

export interface StopCompletionRecord {
  readonly stopIndex: number;
  readonly completed: boolean;
  readonly arrivalSec: number;
  readonly codCollectedNt: number;
}

export interface ShiftSettlementInput {
  readonly manifest: CourierShiftManifest;
  readonly tracker: CargoFragilityTracker;
  readonly stopCompletions: readonly StopCompletionRecord[];
  readonly remittedCodNt: number;
  readonly currentReputationXp: number;
}

export interface ShiftPayoutSettlement {
  readonly baseTariffNt: number;
  readonly onTimeBonusNt: number;
  readonly intactColdChainBonusNt: number;
  readonly scooterCourtesyBonusNt: number;
  readonly cargoDamageDeductionNt: number;
  readonly safetyViolationPenaltyNt: number;
  readonly totalNetPayoutNt: number;
  readonly expectedCodNt: number;
  readonly collectedCodNt: number;
  readonly remittedCodNt: number;
  readonly codDiscrepancy: number;
  readonly codZeroDiscrepancy: boolean;
  readonly meanIntegrityPct: number;
  readonly minIntegrityPct: number;
  readonly earnedXp: number;
  readonly previousXp: number;
  readonly newTotalXp: number;
  readonly previousTier: CourierReputationTier;
  readonly newTier: CourierReputationTier;
  readonly promoted: boolean;
  readonly diegeticSummaryZh: string;
}

export function createCargoFragilityTracker(
  manifest: CourierShiftManifest,
): CargoFragilityTracker {
  const flatParcels: CourierParcelSpec[] = [];
  for (const stop of manifest.stops) {
    for (const parcel of stop.parcels) {
      flatParcels.push(parcel);
    }
  }
  const n = flatParcels.length;
  const integrityPct = new Float32Array(n);
  integrityPct.fill(100.0);

  return {
    totalParcels: n,
    parcelSpecs: Object.freeze(flatParcels),
    integrityPct,
    deliveredMask: new Uint8Array(n),
    verticalDamagePct: new Float32Array(n),
    lateralDamagePct: new Float32Array(n),
    jerkDamagePct: new Float32Array(n),
    thermalDamagePct: new Float32Array(n),
    daizhuanEncroachmentCount: 0,
    scooterNearMissCount: 0,
    minObservedScooterClearanceM: Number.POSITIVE_INFINITY,
  };
}

export function markStopParcelsDeliveredInTracker(
  tracker: CargoFragilityTracker,
  stopIndex: number,
): void {
  for (let i = 0; i < tracker.totalParcels; i += 1) {
    if (tracker.parcelSpecs[i].stopIndex === stopIndex) {
      tracker.deliveredMask[i] = 1;
    }
  }
}

export function getParcelIntegrityPct(
  tracker: CargoFragilityTracker,
  parcelIndex: number,
): number {
  if (parcelIndex < 0 || parcelIndex >= tracker.totalParcels) {
    return 0.0;
  }
  return tracker.integrityPct[parcelIndex];
}

export function recordScooterSafetyViolation(
  tracker: CargoFragilityTracker,
  violation: 'DAIZHUAN_ENCROACHMENT' | 'SCOOTER_NEAR_MISS',
  clearanceM?: number,
): void {
  if (clearanceM !== undefined && Number.isFinite(clearanceM)) {
    if (clearanceM < tracker.minObservedScooterClearanceM) {
      tracker.minObservedScooterClearanceM = clearanceM;
    }
  }
  if (violation === 'DAIZHUAN_ENCROACHMENT') {
    tracker.daizhuanEncroachmentCount += 1;
    return;
  }
  if (
    clearanceM === undefined ||
    clearanceM < M15_FRAGILITY_CONSTANTS.SCOOTER_NEAR_MISS_THRESHOLD_M
  ) {
    tracker.scooterNearMissCount += 1;
  }
}

export function stepCargoFragilityPhysics(
  tracker: CargoFragilityTracker,
  input: CargoFragilityStepInput,
): void {
  const dt = Number.isFinite(input.dtSec) ? clamp(input.dtSec, 0.0, 0.5) : 0.0;
  if (dt <= 0.0) {
    return;
  }

  const c = M15_FRAGILITY_CONSTANTS;
  const excessVertG = Math.max(0.0, input.verticalPeakG - c.VERTICAL_JOUNCE_THRESHOLD_G);
  const excessLatG = Math.max(0.0, Math.abs(input.lateralAccelG) - c.LATERAL_CORNER_THRESHOLD_G);
  const excessJerk = Math.max(
    0.0,
    Math.abs(input.brakingJerkMps3) - c.BRAKING_JERK_THRESHOLD_MPS3,
  );

  for (let i = 0; i < tracker.totalParcels; i += 1) {
    // Already delivered parcels are no longer aboard the truck
    if (tracker.deliveredMask[i] === 1) {
      continue;
    }
    const spec = tracker.parcelSpecs[i];
    const fragilityMult = spec.fragile ? 3.0 : 1.0;

    // Vertical jounce shock (> 1.65 G) degrades per-impulse + duration
    const dVert = excessVertG * (4.8 + 18.0 * dt) * fragilityMult;
    // Sustained lateral cornering (> 0.48 G)
    const dLat = excessLatG * 22.0 * dt * (spec.fragile ? 2.5 : 1.0);
    // Hard braking jerk (> 18 m/s^3)
    const dJerk = excessJerk * 0.55 * dt * (spec.fragile ? 2.4 : 1.0);

    let dTherm = 0.0;
    if (spec.requiresColdChain && spec.targetMaxTempC !== null) {
      const tempExcessC = Math.max(0.0, input.reeferTempC - spec.targetMaxTempC);
      if (tempExcessC > 0.0) {
        dTherm = tempExcessC * 1.45 * dt;
      }
    }

    const totalLoss = dVert + dLat + dJerk + dTherm;
    if (totalLoss > 0.0) {
      tracker.verticalDamagePct[i] += dVert;
      tracker.lateralDamagePct[i] += dLat;
      tracker.jerkDamagePct[i] += dJerk;
      tracker.thermalDamagePct[i] += dTherm;
      tracker.integrityPct[i] = clamp(tracker.integrityPct[i] - totalLoss, 0.0, 100.0);
    }
  }
}

export function resolveReputationTier(xp: number): CourierReputationTier {
  const safeXp = Number.isFinite(xp) ? Math.max(0, Math.floor(xp)) : 0;
  const thresholds = M15_FRAGILITY_CONSTANTS.REPUTATION_XP_TIERS;
  if (safeXp >= thresholds[3]) {
    return M15_REPUTATION_TIERS[3];
  }
  if (safeXp >= thresholds[2]) {
    return M15_REPUTATION_TIERS[2];
  }
  if (safeXp >= thresholds[1]) {
    return M15_REPUTATION_TIERS[1];
  }
  return M15_REPUTATION_TIERS[0];
}

export function settleCourierShiftPayout(input: ShiftSettlementInput): ShiftPayoutSettlement {
  const { manifest, tracker, stopCompletions } = input;
  const completionByStop = new Map<number, StopCompletionRecord>();
  for (const rec of stopCompletions) {
    completionByStop.set(rec.stopIndex, rec);
  }

  let baseTariffNt = 0;
  let onTimeBonusNt = 0;
  let expectedCodNt = 0;
  let collectedCodNt = 0;
  let punctualStops = 0;
  let completedStops = 0;

  for (const stop of manifest.stops) {
    const rec = completionByStop.get(stop.stopIndex);
    let stopExpectedCod = 0;
    for (const p of stop.parcels) {
      stopExpectedCod += Math.trunc(p.codAmountNt);
    }

    if (rec !== undefined && rec.completed) {
      completedStops += 1;
      baseTariffNt += Math.trunc(stop.baseTariffNt);
      expectedCodNt += stopExpectedCod;
      collectedCodNt += Math.trunc(rec.codCollectedNt);

      if (rec.arrivalSec <= stop.deadlineSec) {
        punctualStops += 1;
        onTimeBonusNt += stop.archetype === 'DEPOT_LOADOUT' ? 100 : 180;
      } else if (rec.arrivalSec <= stop.deadlineSec + 90) {
        onTimeBonusNt += 60;
      }
    }
  }

  let integritySum = 0.0;
  let minIntegrity = 100.0;
  let intactColdChainBonusNt = 0;
  let cargoDamageDeductionNt = 0;

  for (let i = 0; i < tracker.totalParcels; i += 1) {
    const pct = tracker.integrityPct[i];
    const spec = tracker.parcelSpecs[i];
    integritySum += pct;
    if (pct < minIntegrity) {
      minIntegrity = pct;
    }

    const stopRec = completionByStop.get(spec.stopIndex);
    if (stopRec !== undefined && stopRec.completed) {
      if (spec.requiresColdChain) {
        if (pct >= 96.0) {
          intactColdChainBonusNt += 320;
        } else if (pct >= 88.0) {
          intactColdChainBonusNt += 140;
        }
      } else if (spec.fragile) {
        if (pct >= 96.0) {
          intactColdChainBonusNt += 180;
        } else if (pct >= 88.0) {
          intactColdChainBonusNt += 80;
        }
      }

      if (pct < 85.0) {
        cargoDamageDeductionNt += Math.round((85.0 - pct) * (spec.fragile ? 9.0 : 5.0));
      }
    }
  }

  const meanIntegrityPct =
    tracker.totalParcels > 0 ? integritySum / tracker.totalParcels : 100.0;

  // Scooter courtesy & 待轉區 safety pool
  const courtesyPoolNt = 600;
  const rawViolationCostNt =
    tracker.daizhuanEncroachmentCount * 350 + tracker.scooterNearMissCount * 220;
  const scooterCourtesyBonusNt = Math.max(0, courtesyPoolNt - rawViolationCostNt);
  const safetyViolationPenaltyNt = Math.max(0, rawViolationCostNt - courtesyPoolNt);

  const remittedCodNt = Math.trunc(input.remittedCodNt);
  const codDiscrepancy = remittedCodNt - expectedCodNt;
  const collectionShortfall = Math.max(0, expectedCodNt - collectedCodNt);
  const remittanceShortfall = Math.max(0, expectedCodNt - remittedCodNt);
  const codShortfallPenaltyNt = Math.max(collectionShortfall, remittanceShortfall);
  const codZeroDiscrepancy = codDiscrepancy === 0 && collectedCodNt === expectedCodNt;

  const totalNetPayoutNt = Math.max(
    0,
    baseTariffNt +
      onTimeBonusNt +
      intactColdChainBonusNt +
      scooterCourtesyBonusNt -
      cargoDamageDeductionNt -
      safetyViolationPenaltyNt -
      codShortfallPenaltyNt,
  );

  // Reputation XP progression
  const previousXp = Math.max(0, Math.floor(input.currentReputationXp));
  const rawXp =
    completedStops * 85 +
    punctualStops * 35 +
    (minIntegrity >= 92.0 ? 110 : minIntegrity >= 80.0 ? 45 : 0) +
    (scooterCourtesyBonusNt === courtesyPoolNt ? 90 : 0) +
    (codZeroDiscrepancy ? 60 : -120) -
    tracker.daizhuanEncroachmentCount * 95 -
    tracker.scooterNearMissCount * 55;
  const earnedXp = completedStops > 0 ? Math.max(20, rawXp) : 0;
  const newTotalXp = previousXp + earnedXp;

  const previousTier = resolveReputationTier(previousXp);
  const newTier = resolveReputationTier(newTotalXp);
  const promoted = newTier !== previousTier;

  const punctualBadge = punctualStops === manifest.totalStops ? '準時送達' : '部分逾時';
  const coldBadge = minIntegrity >= 92.0 ? '冷鏈完好' : '貨損扣減';
  const codBadge = codZeroDiscrepancy ? 'COD 結算零誤差' : `COD 差額 NT$${codDiscrepancy}`;
  const diegeticSummaryZh = `${punctualBadge} / ${coldBadge} / ${codBadge} · 實領 NT$${totalNetPayoutNt} (${newTier})`;

  return {
    baseTariffNt,
    onTimeBonusNt,
    intactColdChainBonusNt,
    scooterCourtesyBonusNt,
    cargoDamageDeductionNt,
    safetyViolationPenaltyNt,
    totalNetPayoutNt,
    expectedCodNt,
    collectedCodNt,
    remittedCodNt,
    codDiscrepancy,
    codZeroDiscrepancy,
    meanIntegrityPct,
    minIntegrityPct: minIntegrity,
    earnedXp,
    previousXp,
    newTotalXp,
    previousTier,
    newTier,
    promoted,
    diegeticSummaryZh,
  };
}
