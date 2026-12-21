/**
 * @file fleetSettlementScoring.ts
 * @description Milestone 2 shift settlement scorer composing M1 base parcel/COD/parking
 * rules with M2 cold-chain excursion claims (失溫理賠), roll-cage dock turnaround bonuses,
 * 雙11 locker-overflow fallback SLA rules, and 馬太鞍 bridge-washout detour grace adjustments.
 */

import type { TempTier } from './fleetSpecs.ts';
import type { ColdChainSpoilageStage, DualZoneReeferState } from './reeferThermodynamics.ts';
import type { LockerOverflowResolutionKind } from './eastTaiwanMissionsM2.ts';

export const M2_SETTLEMENT_RATES = Object.freeze({
  standardHomePieceNtd: 35,
  coldChainPieceNtd: 65,
  bulkLockerOrCvsPieceNtd: 18,
  reverseReturnPickupNtd: 40,
  partnerCvsRerouteAllowanceNtd: 5,
  verifiedOverflowReturnScanCreditNtd: 10,
  unverifiedOverflowAbandonPenaltyNtd: 150,
  slaFullComplianceMultiplierBonus: 0.2,
  rollCageFastTurnaroundBonusNtd: 120,
  rollCageStandardTurnaroundBonusNtd: 60,
  rollCageRunawaySafetyPenaltyNtd: 500,
  bridgeWashoutDetourStipendNtd: 150,
  wetParcelClaimThresholdPct: 35,
  wetParcelClaimNtd: 350,
  fragileCrushThresholdPct: 70,
  fragileCrushClaimNtd: 450,
  minorColdExcursionBaseClaimNtd: 350,
  minorColdExcursionPerPieceNtd: 80,
  spoiledColdRejectedBaseClaimNtd: 1200,
  spoiledColdRejectedPerPieceNtd: 120,
  maxColdChainClaimCapNtd: 2000,
});

export type DeliveryChannelCategory =
  | 'standard_home'
  | 'cold_chain'
  | 'bulk_locker_or_cvs'
  | 'reverse_return';

export interface ParcelDeliveryOutcomeM2 {
  readonly trackingId: string;
  readonly townZhTw: string;
  readonly category: DeliveryChannelCategory;
  readonly tempTier: TempTier;
  readonly delivered: boolean;
  readonly arrivalSec: number;
  readonly baseSlaDeadlineSec: number;
  readonly moisturePct: number;
  readonly integrityPct: number;
  readonly lockerResolution?: LockerOverflowResolutionKind;
  readonly affectedByBridgeDetour?: boolean;
}

export interface RollCageDockSummary {
  readonly cageId: string;
  readonly parcelCount: number;
  readonly turnaroundSec: number;
  readonly completedCleanly: boolean;
}

export interface FleetShiftSettlementInput {
  readonly missionTitleZhTw: string;
  readonly parcelOutcomes: readonly ParcelDeliveryOutcomeM2[];
  readonly parkingFinesNtd: readonly number[];
  readonly tunnelFinesNtd?: readonly number[];
  readonly codExpectedTotalNtd: number;
  readonly codActualCountedNtd: number;
  readonly reeferFinalState?: DualZoneReeferState;
  readonly rollCageDockTransfers?: readonly RollCageDockSummary[];
  readonly rollCageRunawayIncidents?: number;
  readonly bridgeWashoutDetourActive?: boolean;
  readonly bridgeWashoutGraceSec?: number;
}

export interface FleetShiftSettlementReport {
  readonly basePiecePayNtd: number;
  readonly lockerOverflowHandlingCreditNtd: number;
  readonly slaApplicableCount: number;
  readonly slaOnTimeCount: number;
  readonly effectiveSlaComplianceRate: number;
  readonly slaComplianceBonusNtd: number;
  readonly rollCageTurnaroundBonusNtd: number;
  readonly bridgeDetourStipendNtd: number;
  readonly grossEarningsNtd: number;
  readonly trafficAndParkingDeductionNtd: number;
  readonly wetAndFragileClaimDeductionNtd: number;
  readonly coldChainExcursionClaimNtd: number;
  readonly worstColdChainStage: ColdChainSpoilageStage;
  readonly lockerAbandonPenaltyNtd: number;
  readonly rollCageRunawayPenaltyNtd: number;
  readonly codDrawerMismatchDeductionNtd: number;
  readonly totalDeductionsNtd: number;
  readonly netPayoutNtd: number;
  readonly corridorStarRating: number;
  readonly townReputationDelta: Readonly<Record<string, number>>;
  readonly settlementLinesZhTw: readonly string[];
}

const STAGE_ORDER: Readonly<Record<ColdChainSpoilageStage, number>> = Object.freeze({
  NOMINAL: 0,
  WARNING_DRIFT: 1,
  MINOR_CLAIM: 2,
  SPOILED_REJECTED: 3,
});

function maxSpoilageStage(
  a: ColdChainSpoilageStage,
  b: ColdChainSpoilageStage,
): ColdChainSpoilageStage {
  return STAGE_ORDER[a] >= STAGE_ORDER[b] ? a : b;
}

function evaluateZoneColdClaim(
  stage: ColdChainSpoilageStage,
  affectedPieceCount: number,
): number {
  if (stage === 'NOMINAL' || stage === 'WARNING_DRIFT' || affectedPieceCount <= 0) {
    return 0;
  }
  if (stage === 'MINOR_CLAIM') {
    return Math.min(
      1200,
      M2_SETTLEMENT_RATES.minorColdExcursionBaseClaimNtd +
        affectedPieceCount * M2_SETTLEMENT_RATES.minorColdExcursionPerPieceNtd,
    );
  }
  return Math.min(
    M2_SETTLEMENT_RATES.maxColdChainClaimCapNtd,
    M2_SETTLEMENT_RATES.spoiledColdRejectedBaseClaimNtd +
      affectedPieceCount * M2_SETTLEMENT_RATES.spoiledColdRejectedPerPieceNtd,
  );
}

export function calculateFleetShiftSettlement(
  input: FleetShiftSettlementInput,
): FleetShiftSettlementReport {
  const frozenStage: ColdChainSpoilageStage =
    input.reeferFinalState?.frozen.spoilageStage ?? 'NOMINAL';
  const chilledStage: ColdChainSpoilageStage =
    input.reeferFinalState?.chilled.spoilageStage ?? 'NOMINAL';
  const worstColdChainStage = maxSpoilageStage(frozenStage, chilledStage);

  const detourActive = input.bridgeWashoutDetourActive ?? false;
  const detourGrace = detourActive ? (input.bridgeWashoutGraceSec ?? 420) : 0;

  let basePiecePayNtd = 0;
  let lockerOverflowHandlingCreditNtd = 0;
  let lockerAbandonPenaltyNtd = 0;
  let wetAndFragileClaimDeductionNtd = 0;
  let slaApplicableCount = 0;
  let slaOnTimeCount = 0;
  let frozenPieceCount = 0;
  let chilledPieceCount = 0;
  let reroutedStopsCompleted = 0;

  const townScores = new Map<string, number>();
  function bumpTown(town: string, delta: number): void {
    townScores.set(town, Number(((townScores.get(town) ?? 0) + delta).toFixed(3)));
  }

  for (const p of input.parcelOutcomes) {
    if (p.tempTier === 'frozen') {
      frozenPieceCount += 1;
    } else if (p.tempTier === 'chilled') {
      chilledPieceCount += 1;
    }

    if (p.lockerResolution === 'VERIFIED_OVERFLOW_RETURN_DEPOT') {
      lockerOverflowHandlingCreditNtd +=
        M2_SETTLEMENT_RATES.verifiedOverflowReturnScanCreditNtd;
      bumpTown(p.townZhTw, 0.02);
      continue;
    }

    if (p.lockerResolution === 'UNVERIFIED_OVERFLOW_ABANDONED') {
      lockerAbandonPenaltyNtd += M2_SETTLEMENT_RATES.unverifiedOverflowAbandonPenaltyNtd;
      slaApplicableCount += 1;
      bumpTown(p.townZhTw, -0.25);
      continue;
    }

    slaApplicableCount += 1;
    const partnerGrace =
      p.lockerResolution === 'REROUTED_PARTNER_8TWELVE' ? 180 : 0;
    const washoutGrace = p.affectedByBridgeDetour ? detourGrace : 0;
    const effectiveDeadlineSec = p.baseSlaDeadlineSec + partnerGrace + washoutGrace;

    const isZoneSpoiledRejected =
      (p.tempTier === 'frozen' && frozenStage === 'SPOILED_REJECTED') ||
      (p.tempTier === 'chilled' && chilledStage === 'SPOILED_REJECTED');

    if (p.delivered && !isZoneSpoiledRejected) {
      const pieceRate =
        p.category === 'cold_chain' || p.tempTier !== 'ambient'
          ? M2_SETTLEMENT_RATES.coldChainPieceNtd
          : p.category === 'reverse_return'
            ? M2_SETTLEMENT_RATES.reverseReturnPickupNtd
            : p.category === 'bulk_locker_or_cvs'
              ? M2_SETTLEMENT_RATES.bulkLockerOrCvsPieceNtd
              : M2_SETTLEMENT_RATES.standardHomePieceNtd;

      basePiecePayNtd += pieceRate;

      if (p.lockerResolution === 'REROUTED_PARTNER_8TWELVE') {
        lockerOverflowHandlingCreditNtd +=
          M2_SETTLEMENT_RATES.partnerCvsRerouteAllowanceNtd;
      }

      if (p.affectedByBridgeDetour) {
        reroutedStopsCompleted += 1;
      }

      if (p.arrivalSec <= effectiveDeadlineSec) {
        slaOnTimeCount += 1;
        bumpTown(p.townZhTw, 0.06);
      } else {
        bumpTown(p.townZhTw, -0.08);
      }
    } else {
      bumpTown(p.townZhTw, -0.2);
    }

    if (p.moisturePct >= M2_SETTLEMENT_RATES.wetParcelClaimThresholdPct) {
      wetAndFragileClaimDeductionNtd += M2_SETTLEMENT_RATES.wetParcelClaimNtd;
      bumpTown(p.townZhTw, -0.15);
    }
    if (p.integrityPct < M2_SETTLEMENT_RATES.fragileCrushThresholdPct) {
      wetAndFragileClaimDeductionNtd += M2_SETTLEMENT_RATES.fragileCrushClaimNtd;
      bumpTown(p.townZhTw, -0.18);
    }
  }

  const effectiveSlaComplianceRate =
    slaApplicableCount === 0
      ? 1.0
      : Number((slaOnTimeCount / slaApplicableCount).toFixed(4));

  const slaComplianceBonusNtd =
    slaApplicableCount > 0 && effectiveSlaComplianceRate === 1.0
      ? Math.round(basePiecePayNtd * M2_SETTLEMENT_RATES.slaFullComplianceMultiplierBonus)
      : 0;

  const runawayCount = Math.max(0, input.rollCageRunawayIncidents ?? 0);
  let rollCageTurnaroundBonusNtd = 0;
  if (runawayCount === 0 && input.rollCageDockTransfers !== undefined) {
    for (const dock of input.rollCageDockTransfers) {
      if (!dock.completedCleanly || dock.parcelCount <= 0) {
        continue;
      }
      if (dock.turnaroundSec <= 90) {
        rollCageTurnaroundBonusNtd += M2_SETTLEMENT_RATES.rollCageFastTurnaroundBonusNtd;
      } else if (dock.turnaroundSec <= 150) {
        rollCageTurnaroundBonusNtd +=
          M2_SETTLEMENT_RATES.rollCageStandardTurnaroundBonusNtd;
      }
    }
  }

  const rollCageRunawayPenaltyNtd =
    runawayCount * M2_SETTLEMENT_RATES.rollCageRunawaySafetyPenaltyNtd;

  const bridgeDetourStipendNtd =
    detourActive && reroutedStopsCompleted > 0
      ? M2_SETTLEMENT_RATES.bridgeWashoutDetourStipendNtd
      : 0;

  const grossEarningsNtd =
    basePiecePayNtd +
    lockerOverflowHandlingCreditNtd +
    slaComplianceBonusNtd +
    rollCageTurnaroundBonusNtd +
    bridgeDetourStipendNtd;

  const parkingTotal = input.parkingFinesNtd.reduce((a, b) => a + Math.max(0, b), 0);
  const tunnelTotal = (input.tunnelFinesNtd ?? []).reduce((a, b) => a + Math.max(0, b), 0);
  const trafficAndParkingDeductionNtd = parkingTotal + tunnelTotal;

  const frozenClaim = evaluateZoneColdClaim(frozenStage, frozenPieceCount);
  const chilledClaim = evaluateZoneColdClaim(chilledStage, chilledPieceCount);
  const coldChainExcursionClaimNtd = Math.min(
    M2_SETTLEMENT_RATES.maxColdChainClaimCapNtd,
    frozenClaim + chilledClaim,
  );

  const codDrawerMismatchDeductionNtd = Math.max(
    0,
    Math.round(Math.abs(input.codExpectedTotalNtd - input.codActualCountedNtd)),
  );

  const totalDeductionsNtd =
    trafficAndParkingDeductionNtd +
    wetAndFragileClaimDeductionNtd +
    coldChainExcursionClaimNtd +
    lockerAbandonPenaltyNtd +
    rollCageRunawayPenaltyNtd +
    codDrawerMismatchDeductionNtd;

  const netPayoutNtd = grossEarningsNtd - totalDeductionsNtd;

  let star = 4.6;
  if (effectiveSlaComplianceRate === 1.0) {
    star += 0.3;
  } else {
    star -= (1 - effectiveSlaComplianceRate) * 1.4;
  }
  if (input.reeferFinalState !== undefined && worstColdChainStage === 'NOMINAL') {
    star += 0.1;
  } else if (worstColdChainStage === 'MINOR_CLAIM') {
    star -= 0.35;
  } else if (worstColdChainStage === 'SPOILED_REJECTED') {
    star -= 0.85;
  }
  if (trafficAndParkingDeductionNtd > 0) {
    star -= 0.25;
  }
  if (wetAndFragileClaimDeductionNtd > 0) {
    star -= 0.3;
  }
  if (runawayCount > 0) {
    star -= 0.5;
  }
  if (codDrawerMismatchDeductionNtd > 0) {
    star -= 0.2;
  }
  const corridorStarRating = Number(Math.min(5.0, Math.max(1.0, star)).toFixed(2));

  const townRecord: Record<string, number> = {};
  for (const [town, delta] of townScores.entries()) {
    townRecord[town] = delta;
  }

  const settlementLinesZhTw = Object.freeze([
    `【班次結算單】${input.missionTitleZhTw}`,
    `計件基本獎金：NT$ ${basePiecePayNtd}（準點率 ${(effectiveSlaComplianceRate * 100).toFixed(1)}% 加成：+NT$ ${slaComplianceBonusNtd}）`,
    `籠車碼頭快速周轉／爆櫃轉寄與防災津貼：+NT$ ${
      rollCageTurnaroundBonusNtd + lockerOverflowHandlingCreditNtd + bridgeDetourStipendNtd
    }`,
    `交通違停與隧道罰單：-NT$ ${trafficAndParkingDeductionNtd}｜濕損與震動破損理賠：-NT$ ${wetAndFragileClaimDeductionNtd}`,
    `冷鏈失溫理賠 (${worstColdChainStage})：-NT$ ${coldChainExcursionClaimNtd}｜COD 帳款差額：-NT$ ${codDrawerMismatchDeductionNtd}`,
    `實領淨額：NT$ ${netPayoutNtd}｜花東走廊好評度：${corridorStarRating.toFixed(2)} / 5.0`,
  ]);

  return Object.freeze({
    basePiecePayNtd,
    lockerOverflowHandlingCreditNtd,
    slaApplicableCount,
    slaOnTimeCount,
    effectiveSlaComplianceRate,
    slaComplianceBonusNtd,
    rollCageTurnaroundBonusNtd,
    bridgeDetourStipendNtd,
    grossEarningsNtd,
    trafficAndParkingDeductionNtd,
    wetAndFragileClaimDeductionNtd,
    coldChainExcursionClaimNtd,
    worstColdChainStage,
    lockerAbandonPenaltyNtd,
    rollCageRunawayPenaltyNtd,
    codDrawerMismatchDeductionNtd,
    totalDeductionsNtd,
    netPayoutNtd,
    corridorStarRating,
    townReputationDelta: Object.freeze(townRecord),
    settlementLinesZhTw,
  });
}
