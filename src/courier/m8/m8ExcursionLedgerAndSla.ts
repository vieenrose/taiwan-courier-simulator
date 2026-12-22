import {
  CAREER_SCHEMA_VERSION_V2,
  CAREER_STORAGE_KEY_V2,
  CHILLED_WARN_ABOVE_C,
  CHILLED_WARN_BELOW_C,
  FROZEN_WARN_ABOVE_C,
  PRECOOL_SERVICE_PRICE_NTD,
} from './m8Types.ts';
import type {
  ColdChainSettlementLedger,
  ColdChainSlaEvalInput,
  ColdChainSlaOutcome,
  CourierCareerV1LegacyRecord,
  CourierCareerV2Record,
  ExcursionStage,
  LedgerLineLabelZhTw,
  SerializedCareerV2Envelope,
  SettlementLedgerPosting,
  StopExcursionIntegral,
} from './m8Types.ts';
import { worstExcursionStage } from './m8DualZoneThermalSim.ts';

export const STAR_CAP_ON_EXCURSION_WARN = 4.40 as const;
export const STAR_CAP_ON_SPOILED_CLAIM = 4.10 as const;
export const CLEAN_COLD_CHAIN_STAR_BONUS = 0.22 as const;
export const DEFAULT_DIESEL_PRICE_NTD_PER_L = 29.5 as const;

const ON_TIME_COLD_BONUS_RATE = 0.18;
const EXCURSION_PENALTY_NTD_PER_DEG_MIN = 28.0;
const SPOILED_CLAIM_NTD_PER_STOP = 650;

function clamp(val: number, minVal: number, maxVal: number): number {
  if (val < minVal) {
    return minVal;
  }
  if (val > maxVal) {
    return maxVal;
  }
  return val;
}

function roundToTwoDecimals(val: number): number {
  return Math.round(val * 100) / 100;
}

export function createStopExcursionIntegral(
  stopId: string,
  initialFrozenTempC: number = -18.0,
  initialChilledTempC: number = 3.5,
): StopExcursionIntegral {
  return {
    stopId,
    frozenDegMin: 0,
    chilledDegMin: 0,
    peakFrozenTempC: initialFrozenTempC,
    peakChilledTempC: initialChilledTempC,
    minChilledTempC: initialChilledTempC,
    worstFrozenStage: 'nominal',
    worstChilledStage: 'nominal',
    sampleDurationSec: 0,
  };
}

export function accumulateStopExcursionSample(
  prev: StopExcursionIntegral,
  frozenTempC: number,
  chilledTempC: number,
  frozenStage: ExcursionStage,
  chilledStage: ExcursionStage,
  dtSec: number,
): StopExcursionIntegral {
  const safeDt = dtSec > 0 && Number.isFinite(dtSec) ? dtSec : 0;
  const dtMin = safeDt / 60.0;

  const frozenExcessDeg = Math.max(0, frozenTempC - FROZEN_WARN_ABOVE_C);
  const chilledWarmExcessDeg = Math.max(0, chilledTempC - CHILLED_WARN_ABOVE_C);
  const chilledColdExcessDeg = Math.max(0, CHILLED_WARN_BELOW_C - chilledTempC);

  return {
    stopId: prev.stopId,
    frozenDegMin: prev.frozenDegMin + frozenExcessDeg * dtMin,
    chilledDegMin:
      prev.chilledDegMin + (chilledWarmExcessDeg + chilledColdExcessDeg) * dtMin,
    peakFrozenTempC:
      prev.sampleDurationSec === 0
        ? frozenTempC
        : Math.max(prev.peakFrozenTempC, frozenTempC),
    peakChilledTempC:
      prev.sampleDurationSec === 0
        ? chilledTempC
        : Math.max(prev.peakChilledTempC, chilledTempC),
    minChilledTempC:
      prev.sampleDurationSec === 0
        ? chilledTempC
        : Math.min(prev.minChilledTempC, chilledTempC),
    worstFrozenStage: worstExcursionStage(prev.worstFrozenStage, frozenStage),
    worstChilledStage: worstExcursionStage(
      prev.worstChilledStage,
      chilledStage,
    ),
    sampleDurationSec: prev.sampleDurationSec + safeDt,
  };
}

export function computeColdChainSlaOutcome(
  input: ColdChainSlaEvalInput,
): ColdChainSlaOutcome {
  let overallStage: ExcursionStage = 'nominal';
  let totalFrozenDegMin = 0;
  let totalChilledDegMin = 0;
  let warningStopCount = 0;
  let spoiledStopCount = 0;

  for (const stop of input.stops) {
    totalFrozenDegMin += Math.max(0, stop.frozenDegMin);
    totalChilledDegMin += Math.max(0, stop.chilledDegMin);
    const stopWorst = worstExcursionStage(
      stop.worstFrozenStage,
      stop.worstChilledStage,
    );
    overallStage = worstExcursionStage(overallStage, stopWorst);
    if (stopWorst === 'spoiled') {
      spoiledStopCount += 1;
    } else if (
      stopWorst === 'warn' ||
      stopWorst === 'critical' ||
      stop.frozenDegMin > 0 ||
      stop.chilledDegMin > 0
    ) {
      warningStopCount += 1;
      if (overallStage === 'nominal') {
        overallStage = 'warn';
      }
    }
  }

  const hadSpoilage = overallStage === 'spoiled' || spoiledStopCount > 0;
  const hadWarning =
    hadSpoilage ||
    overallStage === 'warn' ||
    overallStage === 'critical' ||
    warningStopCount > 0;
  const cleanColdChain = !hadWarning && !hadSpoilage;

  const baseStar = clamp(input.baseDriverStarScore ?? 4.68, 1.0, 5.0);
  const onTimeStarDelta = input.deliveredOnTime ? 0.14 : -0.18;
  const cleanStarDelta = cleanColdChain ? CLEAN_COLD_CHAIN_STAR_BONUS : 0;
  const uncappedStarRating = roundToTwoDecimals(
    clamp(baseStar + onTimeStarDelta + cleanStarDelta, 1.0, 5.0),
  );

  const starRatingCap = hadSpoilage
    ? STAR_CAP_ON_SPOILED_CLAIM
    : hadWarning
      ? STAR_CAP_ON_EXCURSION_WARN
      : 5.0;

  const finalStarRating = roundToTwoDecimals(
    Math.min(uncappedStarRating, starRatingCap),
  );

  const baseFreightNtd = Math.max(0, Math.round(input.baseFreightNtd));
  const onTimeBonusNtd =
    input.deliveredOnTime && !hadSpoilage
      ? Math.round(
          baseFreightNtd *
            (cleanColdChain
              ? ON_TIME_COLD_BONUS_RATE
              : ON_TIME_COLD_BONUS_RATE * 0.45),
        )
      : 0;

  const dieselPrice =
    input.dieselPriceNtdPerLiter ?? DEFAULT_DIESEL_PRICE_NTD_PER_L;
  const compressorFuelReserveNtd = Math.max(
    0,
    Math.round(Math.max(0, input.compressorFuelLiters) * Math.max(0, dieselPrice)),
  );
  const precoolServiceFeeNtd = input.usedDongyouPrecool
    ? PRECOOL_SERVICE_PRICE_NTD
    : 0;

  const totalDegMin = totalFrozenDegMin + totalChilledDegMin;
  const rawExcursionPenalty = hadWarning
    ? Math.max(
        hadSpoilage || totalDegMin > 0 ? 60 : 50,
        Math.round(totalDegMin * EXCURSION_PENALTY_NTD_PER_DEG_MIN),
      )
    : 0;
  const excursionDiscountPenaltyNtd = cleanColdChain ? 0 : rawExcursionPenalty;

  const spoilageClaimPenaltyNtd = hadSpoilage
    ? Math.max(1, spoiledStopCount) * SPOILED_CLAIM_NTD_PER_STOP
    : 0;

  return {
    overallStage,
    totalFrozenDegMin,
    totalChilledDegMin,
    cleanColdChain,
    hadWarning,
    hadSpoilage,
    warningStopCount,
    spoiledStopCount,
    starRatingCap,
    uncappedStarRating,
    finalStarRating,
    baseFreightNtd,
    onTimeBonusNtd,
    compressorFuelReserveNtd,
    precoolServiceFeeNtd,
    excursionDiscountPenaltyNtd,
    spoilageClaimPenaltyNtd,
  };
}

export function computeColdChainSettlementLedger(
  outcome: ColdChainSlaOutcome,
): ColdChainSettlementLedger {
  const baseFreight = Math.max(0, Math.round(outcome.baseFreightNtd));
  const onTimeBonus = Math.max(0, Math.round(outcome.onTimeBonusNtd));
  const compressorFuel = Math.max(
    0,
    Math.round(outcome.compressorFuelReserveNtd),
  );
  const precoolFee = Math.max(0, Math.round(outcome.precoolServiceFeeNtd));
  const excursionPenalty = Math.max(
    0,
    Math.round(outcome.excursionDiscountPenaltyNtd),
  );
  const spoilageClaim = Math.max(
    0,
    Math.round(outcome.spoilageClaimPenaltyNtd),
  );

  const grossInflowNtd = baseFreight + onTimeBonus;
  const grossDeductionsNtd =
    compressorFuel + precoolFee + excursionPenalty + spoilageClaim;
  const netDriverSettlementNtd = grossInflowNtd - grossDeductionsNtd;

  const driverPayoutNtd = Math.max(0, netDriverSettlementNtd);
  const driverDeficitTopUpNtd =
    netDriverSettlementNtd < 0 ? -netDriverSettlementNtd : 0;

  const postings: SettlementLedgerPosting[] = [
    {
      entryId: 'cr_base_freight',
      labelZhTw: '基本夜間趟次運費',
      side: 'credit',
      accountCode: '4100-FREIGHT-NIGHT',
      amountNtd: baseFreight,
    },
    {
      entryId: 'cr_coldchain_ontime_bonus',
      labelZhTw: '夜間冷鏈準點加成',
      side: 'credit',
      accountCode: '4120-COLDCHAIN-SLA-BONUS',
      amountNtd: onTimeBonus,
    },
    {
      entryId: 'dr_compressor_fuel_reserve',
      labelZhTw: '冷鏈壓縮機油資提列',
      side: 'debit',
      accountCode: '5210-REEFER-DIESEL',
      amountNtd: compressorFuel,
    },
    {
      entryId: 'dr_dongyou_precool_fee',
      labelZhTw: '東油加油站預冷插電費',
      side: 'debit',
      accountCode: '5220-SHORE-PRECOOL',
      amountNtd: precoolFee,
    },
    {
      entryId: 'dr_excursion_discount_penalty',
      labelZhTw: '失溫折價扣款',
      side: 'debit',
      accountCode: '5310-EXCURSION-DEDUCTION',
      amountNtd: excursionPenalty,
    },
    {
      entryId: 'dr_spoilage_claim_liability',
      labelZhTw: '貨損退貨理賠',
      side: 'debit',
      accountCode: '5320-SPOILAGE-CLAIM',
      amountNtd: spoilageClaim,
    },
    {
      entryId: 'dr_driver_net_payout',
      labelZhTw: '駕駛淨結算入帳',
      side: 'debit',
      accountCode: '2110-DRIVER-SETTLEMENT',
      amountNtd: driverPayoutNtd,
    },
  ];

  if (driverDeficitTopUpNtd > 0) {
    postings.push({
      entryId: 'cr_driver_claim_deficit_topup',
      labelZhTw: '貨損超額駕駛補繳',
      side: 'credit',
      accountCode: '1290-DRIVER-CLAIM-RECEIVABLE',
      amountNtd: driverDeficitTopUpNtd,
    });
  }

  let totalDebitsNtd = 0;
  let totalCreditsNtd = 0;
  for (const p of postings) {
    if (p.side === 'debit') {
      totalDebitsNtd += p.amountNtd;
    } else {
      totalCreditsNtd += p.amountNtd;
    }
  }

  if (totalDebitsNtd !== totalCreditsNtd) {
    throw new Error(
      `Double-entry invariant violated: debits=${String(totalDebitsNtd)} credits=${String(totalCreditsNtd)}`,
    );
  }

  const lineAmountsByLabel: Record<LedgerLineLabelZhTw, number> = {
    基本夜間趟次運費: baseFreight,
    夜間冷鏈準點加成: onTimeBonus,
    冷鏈壓縮機油資提列: compressorFuel,
    東油加油站預冷插電費: precoolFee,
    失溫折價扣款: excursionPenalty,
    貨損退貨理賠: spoilageClaim,
    駕駛淨結算入帳: driverPayoutNtd,
    貨損超額駕駛補繳: driverDeficitTopUpNtd,
  };

  return {
    postings,
    lineAmountsByLabel,
    totalDebitsNtd,
    totalCreditsNtd,
    discrepancy: 0,
    netDriverSettlementNtd,
  };
}

export function computeFnv1a32Hex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function canonicalizeValue(val: unknown): string {
  if (val === null || typeof val !== 'object') {
    return JSON.stringify(val);
  }
  if (Array.isArray(val)) {
    const items = val.map((item) => canonicalizeValue(item));
    return `[${items.join(',')}]`;
  }
  const obj = val as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  const pairs: string[] = [];
  for (const key of keys) {
    const entryVal = obj[key];
    if (entryVal !== undefined) {
      pairs.push(`${JSON.stringify(key)}:${canonicalizeValue(entryVal)}`);
    }
  }
  return `{${pairs.join(',')}}`;
}

export function migrateCareerV1ToV2(
  v1: CourierCareerV1LegacyRecord,
): CourierCareerV2Record {
  const tiers =
    v1.unlockedVehicleTiers !== undefined
      ? Array.from(v1.unlockedVehicleTiers)
      : ['T1_KEI_VAN'];
  const metadataCopy: Record<string, string | number | boolean> = {};
  if (v1.legacyMetadata !== undefined) {
    for (const key of Object.keys(v1.legacyMetadata)) {
      const val = v1.legacyMetadata[key];
      if (val !== undefined) {
        metadataCopy[key] = val;
      }
    }
  }

  return {
    storageKey: CAREER_STORAGE_KEY_V2,
    schemaVersion: CAREER_SCHEMA_VERSION_V2,
    driverId: v1.driverId,
    balanceNtd: Math.round(v1.balanceNtd),
    completedShifts: Math.max(0, Math.round(v1.completedShifts)),
    cleanReeferShiftsCompleted: 0,
    averageRating: roundToTwoDecimals(clamp(v1.averageRating, 1.0, 5.0)),
    unlockedVehicleTiers: tiers,
    mountainCrossingsCompleted: Math.max(
      0,
      Math.round(v1.mountainCrossingsCompleted ?? 0),
    ),
    legacyMetadata: metadataCopy,
    reeferShiftsCompleted: 0,
    cleanColdChainRate: 1.0,
    excursionPenaltiesNtd: 0,
    coldChainBonusesNtd: 0,
    totalCompressorFuelNtd: 0,
  };
}

export function applyColdChainShiftToCareerV2(
  career: CourierCareerV2Record,
  outcome: ColdChainSlaOutcome,
  ledger: ColdChainSettlementLedger,
): CourierCareerV2Record {
  const prevTotalShifts = career.completedShifts;
  const nextTotalShifts = prevTotalShifts + 1;
  const nextReeferShifts = career.reeferShiftsCompleted + 1;
  const nextCleanReeferShifts =
    career.cleanReeferShiftsCompleted + (outcome.cleanColdChain ? 1 : 0);

  const weightedRating =
    prevTotalShifts === 0
      ? outcome.finalStarRating
      : (career.averageRating * prevTotalShifts + outcome.finalStarRating) /
        nextTotalShifts;

  return {
    storageKey: CAREER_STORAGE_KEY_V2,
    schemaVersion: CAREER_SCHEMA_VERSION_V2,
    driverId: career.driverId,
    balanceNtd: career.balanceNtd + ledger.netDriverSettlementNtd,
    completedShifts: nextTotalShifts,
    cleanReeferShiftsCompleted: nextCleanReeferShifts,
    averageRating: roundToTwoDecimals(clamp(weightedRating, 1.0, 5.0)),
    unlockedVehicleTiers: Array.from(career.unlockedVehicleTiers),
    mountainCrossingsCompleted: career.mountainCrossingsCompleted,
    legacyMetadata: career.legacyMetadata,
    reeferShiftsCompleted: nextReeferShifts,
    cleanColdChainRate: roundToTwoDecimals(
      nextCleanReeferShifts / nextReeferShifts,
    ),
    excursionPenaltiesNtd:
      career.excursionPenaltiesNtd +
      outcome.excursionDiscountPenaltyNtd +
      outcome.spoilageClaimPenaltyNtd,
    coldChainBonusesNtd: career.coldChainBonusesNtd + outcome.onTimeBonusNtd,
    totalCompressorFuelNtd:
      career.totalCompressorFuelNtd + outcome.compressorFuelReserveNtd,
  };
}

export function computeCareerV2ChecksumHex(
  record: CourierCareerV2Record,
): string {
  return computeFnv1a32Hex(canonicalizeValue(record));
}

export function serializeCareerV2(record: CourierCareerV2Record): string {
  const checksumHex = computeCareerV2ChecksumHex(record);
  const envelope: SerializedCareerV2Envelope = {
    storageKey: CAREER_STORAGE_KEY_V2,
    schemaVersion: CAREER_SCHEMA_VERSION_V2,
    checksumHex,
    record,
  };
  return canonicalizeValue(envelope);
}

export function deserializeCareerV2(serializedJson: string): CourierCareerV2Record {
  const parsed = JSON.parse(serializedJson) as Partial<SerializedCareerV2Envelope>;
  if (
    parsed.storageKey !== CAREER_STORAGE_KEY_V2 ||
    parsed.schemaVersion !== CAREER_SCHEMA_VERSION_V2 ||
    typeof parsed.checksumHex !== 'string' ||
    parsed.record === undefined
  ) {
    throw new Error('Invalid tts.courier.career.v2 envelope structure');
  }
  const expectedChecksum = computeCareerV2ChecksumHex(parsed.record);
  if (expectedChecksum !== parsed.checksumHex) {
    throw new Error(
      `Career v2 FNV-1a checksum mismatch: expected ${expectedChecksum}, got ${parsed.checksumHex}`,
    );
  }
  return parsed.record;
}
