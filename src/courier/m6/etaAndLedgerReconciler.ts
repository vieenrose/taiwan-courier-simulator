import type {
  LedgerAuditReceipt,
  LedgerRow,
  UnifiedEtaSample,
} from './contracts.ts';

export const VEHICLE_MIN_EFFECTIVE_SPEED_KMH = 22 as const;
export const ON_FOOT_MIN_EFFECTIVE_SPEED_KMH = 4 as const;
export const ON_FOOT_MAX_EFFECTIVE_SPEED_KMH = 6 as const;
export const ROUTE_ETA_EMA_ALPHA = 0.25 as const;
export const COD_REMITTANCE_ROW_LABEL = '代收貨款 (COD) 繳回營業所' as const;

function clampNumber(value: number, minVal: number, maxVal: number): number {
  if (value < minVal) {
    return minVal;
  }
  if (value > maxVal) {
    return maxVal;
  }
  return value;
}

export function formatEtaMinutesSeconds(totalSeconds: number): string {
  const safeSec = Number.isFinite(totalSeconds)
    ? Math.max(0, Math.round(totalSeconds))
    : 0;
  const minutes = Math.floor(safeSec / 60);
  const seconds = safeSec % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function computeUnifiedRouteEta(
  distanceRemainingM: number,
  currentSpeedKmh: number,
  prevEmaCruiseKmh: number,
  segmentSpeedLimitKmh: number,
  isOnFoot: boolean,
): UnifiedEtaSample {
  const safeDistanceM = Number.isFinite(distanceRemainingM)
    ? Math.max(0, distanceRemainingM)
    : 0;
  const safeCurrentKmh = Number.isFinite(currentSpeedKmh)
    ? Math.max(0, currentSpeedKmh)
    : 0;
  const safeLimitKmh = Number.isFinite(segmentSpeedLimitKmh)
    ? Math.max(VEHICLE_MIN_EFFECTIVE_SPEED_KMH, segmentSpeedLimitKmh)
    : 50;

  const hasValidPrevEma = Number.isFinite(prevEmaCruiseKmh) && prevEmaCruiseKmh > 0;
  const emaCruiseKmh = hasValidPrevEma
    ? prevEmaCruiseKmh * (1 - ROUTE_ETA_EMA_ALPHA) + safeCurrentKmh * ROUTE_ETA_EMA_ALPHA
    : safeCurrentKmh;

  const effectiveSpeedKmh = isOnFoot
    ? clampNumber(emaCruiseKmh, ON_FOOT_MIN_EFFECTIVE_SPEED_KMH, ON_FOOT_MAX_EFFECTIVE_SPEED_KMH)
    : clampNumber(emaCruiseKmh, VEHICLE_MIN_EFFECTIVE_SPEED_KMH, safeLimitKmh);

  let etaSec = 0;
  if (safeDistanceM > 0) {
    const speedMps = effectiveSpeedKmh / 3.6;
    etaSec = Math.max(0, Math.round(safeDistanceM / speedMps));
  }

  const formatted = formatEtaMinutesSeconds(etaSec);

  return Object.freeze({
    distanceRemainingM: safeDistanceM,
    emaCruiseKmh,
    effectiveSpeedKmh,
    segmentSpeedLimitKmh: safeLimitKmh,
    isOnFoot,
    etaSec,
    hudEtaSec: etaSec,
    gpsEtaSec: etaSec,
    formattedMmSs: formatted,
    formattedEta: formatted,
  });
}

export interface SettlementLedgerInput {
  readonly baseFreightNtd: number;
  readonly surgeBonusNtd?: number;
  readonly fragileCargoBonusNtd?: number;
  readonly codCollectedNtd?: number;
  readonly codRemittanceNtd?: number;
  readonly leaseFixedFeeNtd?: number;
  readonly fuelWearReserveNtd?: number;
  readonly trafficFinesNtd?: number;
  readonly speedcamFinesNtd?: number;
  readonly roadworkFinesNtd?: number;
}

function sanitizeNonNegativeNtd(raw: number | undefined): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) {
    return 0;
  }
  return Math.round(raw);
}

export function buildReconciledSettlementLedger(
  input: SettlementLedgerInput,
): LedgerAuditReceipt {
  const baseFreightNtd = sanitizeNonNegativeNtd(input.baseFreightNtd);
  const surgeBonusNtd = sanitizeNonNegativeNtd(input.surgeBonusNtd);
  const fragileBonusNtd = sanitizeNonNegativeNtd(input.fragileCargoBonusNtd);
  const codCollectedNtd = sanitizeNonNegativeNtd(input.codCollectedNtd);
  const explicitCodRemittanceNtd =
    input.codRemittanceNtd !== undefined
      ? sanitizeNonNegativeNtd(input.codRemittanceNtd)
      : codCollectedNtd;
  const leaseFixedFeeNtd = sanitizeNonNegativeNtd(input.leaseFixedFeeNtd);
  const fuelWearReserveNtd = sanitizeNonNegativeNtd(input.fuelWearReserveNtd);
  const totalFinesNtd =
    sanitizeNonNegativeNtd(input.trafficFinesNtd) +
    sanitizeNonNegativeNtd(input.speedcamFinesNtd) +
    sanitizeNonNegativeNtd(input.roadworkFinesNtd);

  const freightSurgeGrossNtd = baseFreightNtd + surgeBonusNtd;

  const rows: LedgerRow[] = [
    Object.freeze({
      code: 'freight_surge_gross',
      kind: 'credit',
      label: '貨運基本運費與尖峰加成',
      amountNtd: freightSurgeGrossNtd,
    }),
    Object.freeze({
      code: 'fragile_cargo_bonus',
      kind: 'credit',
      label: '易碎農漁產溫控完好獎勵',
      amountNtd: fragileBonusNtd,
    }),
  ];

  if (codCollectedNtd > 0) {
    rows.push(
      Object.freeze({
        code: 'cod_cash_collected',
        kind: 'credit',
        label: '代收貨款 (COD) 現金收訖',
        amountNtd: codCollectedNtd,
      }),
    );
  }

  rows.push(
    Object.freeze({
      code: 'cod_remittance',
      kind: 'deduction',
      label: COD_REMITTANCE_ROW_LABEL,
      amountNtd: explicitCodRemittanceNtd,
    }),
    Object.freeze({
      code: 'lease_fixed_fee',
      kind: 'deduction',
      label: '營業所車輛租賃與固定管理費',
      amountNtd: leaseFixedFeeNtd,
    }),
    Object.freeze({
      code: 'fuel_wear_reserve',
      kind: 'deduction',
      label: '油資與胎紋煞車耗損提撥',
      amountNtd: fuelWearReserveNtd,
    }),
    Object.freeze({
      code: 'traffic_fines',
      kind: 'deduction',
      label: '交通違規／測速照相／施工號誌罰鍰',
      amountNtd: totalFinesNtd,
    }),
  );

  let displayedGrossNtd = 0;
  const displayedDeductionsNtd: number[] = [];
  let totalDeductionsNtd = 0;

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (row === undefined) {
      continue;
    }
    if (row.kind === 'credit') {
      displayedGrossNtd += row.amountNtd;
    } else {
      displayedDeductionsNtd.push(row.amountNtd);
      totalDeductionsNtd += row.amountNtd;
    }
  }

  const displayedNetNtd = displayedGrossNtd - totalDeductionsNtd;
  const unitemizedDeltaNtd = displayedGrossNtd - totalDeductionsNtd - displayedNetNtd;

  return Object.freeze({
    rows: Object.freeze(rows),
    displayedGrossNtd,
    displayedDeductionsNtd: Object.freeze(displayedDeductionsNtd),
    totalDeductionsNtd,
    displayedNetNtd,
    unitemizedDeltaNtd,
    isReconciled: unitemizedDeltaNtd === 0,
  });
}
