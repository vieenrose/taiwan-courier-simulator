// FILE: src/courier/m19/m19ValleyHarvestShiftLedger.ts

export const M19_LEDGER_DEFAULT_CAPACITY = 256;
export const M19_PILLAR_COUNT = 5;
export const M19_BPS_SCALE = 10000;

export const M19RevenueKind = {
  BASE_FARE: 0,
  SURGE_BONUS: 1,
  COLD_CHAIN_BONUS: 2,
  MORNING_MARKET_TIP: 3,
  COD_COLLECTION: 4,
} as const;
export type M19RevenueKind = (typeof M19RevenueKind)[keyof typeof M19RevenueKind];

export const M19PenaltyKind = {
  SCHOOL_LANE_FINE: 0,
  SWITCHBACK_FINE: 1,
  COLD_CHAIN_SPOILAGE: 2,
  CARGO_DAMAGE: 3,
  COD_SHORTAGE: 4,
} as const;
export type M19PenaltyKind = (typeof M19PenaltyKind)[keyof typeof M19PenaltyKind];

export type M19ShiftRank = 'S' | 'A' | 'B' | 'C';

export const M19_ACC_GROSS_FARE = 0;
export const M19_ACC_SURGE_BONUS = 1;
export const M19_ACC_TIP = 2;
export const M19_ACC_FINE = 3;
export const M19_ACC_DAMAGE = 4;
export const M19_ACC_NET = 5;
export const M19_ACC_COD_COLLECTED = 6;
export const M19_ACC_COD_REMITTED = 7;
export const M19_ACC_COD_SHORTAGE = 8;
export const M19_ACC_COLD_CHAIN_BONUS = 9;
export const M19_ACC_SCHOOL_LANE_FINE = 10;
export const M19_ACC_SWITCHBACK_FINE = 11;
export const M19_ACC_COUNT = 12;

const EVENT_TYPE_REVENUE = 1;
const EVENT_TYPE_PENALTY = 2;

export interface M19ShiftLedgerState {
  readonly capacity: number;
  readonly accumulators: Int32Array;
  readonly pillarNetNtd: Int32Array;
  readonly pillarEventCounts: Int32Array;
  readonly eventTypePool: Uint8Array;
  readonly eventKindPool: Uint8Array;
  readonly eventPillarPool: Uint8Array;
  readonly eventAmountPool: Int32Array;
  readonly eventMultiplierBpsPool: Uint16Array;
  grossFareNtd: number;
  surgeBonusNtd: number;
  tipNtd: number;
  fineNtd: number;
  damageNtd: number;
  netNtd: number;
  codCollectedNtd: number;
  codRemittedNtd: number;
  codShortageNtd: number;
  coldChainBonusNtd: number;
  schoolLaneFineNtd: number;
  switchbackFineNtd: number;
  revenueCount: number;
  penaltyCount: number;
  eventCount: number;
  droppedEvents: number;
  settled: number;
  startingWalletNtd: number;
  endingWalletNtd: number;
  rank: M19ShiftRank;
}

export interface M19ShiftSettlement {
  readonly grossFareNtd: number;
  readonly surgeBonusNtd: number;
  readonly tipNtd: number;
  readonly fineNtd: number;
  readonly damageNtd: number;
  readonly netNtd: number;
  readonly codCollectedNtd: number;
  readonly codRemittedNtd: number;
  readonly codShortageNtd: number;
  readonly startingWalletNtd: number;
  readonly endingWalletNtd: number;
  readonly rank: M19ShiftRank;
  readonly conserved: boolean;
}

function clampPillarIndex(pillarIndex: number): number {
  if (!Number.isFinite(pillarIndex)) {
    return 0;
  }
  const idx = Math.trunc(pillarIndex);
  if (idx < 0) {
    return 0;
  }
  if (idx >= M19_PILLAR_COUNT) {
    return M19_PILLAR_COUNT - 1;
  }
  return idx;
}

function applyIntegerBps(amountNtd: number, multiplierBps: number): number {
  const scaled = Math.trunc((amountNtd * multiplierBps) / M19_BPS_SCALE);
  return scaled | 0;
}

function isSafeInt32(value: number): boolean {
  return Number.isInteger(value) && (value | 0) === value;
}

function recomputeNetInPlace(state: M19ShiftLedgerState): void {
  const net =
    (state.grossFareNtd +
      state.surgeBonusNtd +
      state.tipNtd -
      state.fineNtd -
      state.damageNtd) |
    0;
  state.netNtd = net;
  state.accumulators[M19_ACC_NET] = net;
}

export function computeM19ShiftRank(state: M19ShiftLedgerState): M19ShiftRank {
  if (
    state.netNtd >= 3500 &&
    state.fineNtd === 0 &&
    state.damageNtd === 0 &&
    state.revenueCount >= 5
  ) {
    return 'S';
  }
  if (state.netNtd >= 2200 && state.fineNtd <= 600 && state.damageNtd <= 300) {
    return 'A';
  }
  if (state.netNtd >= 1000) {
    return 'B';
  }
  return 'C';
}

export function createM19ShiftLedger(
  startingWalletNtd = 0,
  capacity = M19_LEDGER_DEFAULT_CAPACITY,
): M19ShiftLedgerState {
  const safeCap =
    Number.isFinite(capacity) && capacity >= 1 ? Math.trunc(capacity) : M19_LEDGER_DEFAULT_CAPACITY;
  const safeWallet = Number.isFinite(startingWalletNtd) ? Math.trunc(startingWalletNtd) | 0 : 0;

  return {
    capacity: safeCap,
    accumulators: new Int32Array(M19_ACC_COUNT),
    pillarNetNtd: new Int32Array(M19_PILLAR_COUNT),
    pillarEventCounts: new Int32Array(M19_PILLAR_COUNT),
    eventTypePool: new Uint8Array(safeCap),
    eventKindPool: new Uint8Array(safeCap),
    eventPillarPool: new Uint8Array(safeCap),
    eventAmountPool: new Int32Array(safeCap),
    eventMultiplierBpsPool: new Uint16Array(safeCap),
    grossFareNtd: 0,
    surgeBonusNtd: 0,
    tipNtd: 0,
    fineNtd: 0,
    damageNtd: 0,
    netNtd: 0,
    codCollectedNtd: 0,
    codRemittedNtd: 0,
    codShortageNtd: 0,
    coldChainBonusNtd: 0,
    schoolLaneFineNtd: 0,
    switchbackFineNtd: 0,
    revenueCount: 0,
    penaltyCount: 0,
    eventCount: 0,
    droppedEvents: 0,
    settled: 0,
    startingWalletNtd: safeWallet,
    endingWalletNtd: safeWallet,
    rank: 'C',
  };
}

export function resetM19ShiftLedger(
  state: M19ShiftLedgerState,
  startingWalletNtd = 0,
): void {
  const safeWallet = Number.isFinite(startingWalletNtd) ? Math.trunc(startingWalletNtd) | 0 : 0;
  state.accumulators.fill(0);
  state.pillarNetNtd.fill(0);
  state.pillarEventCounts.fill(0);
  state.eventTypePool.fill(0);
  state.eventKindPool.fill(0);
  state.eventPillarPool.fill(0);
  state.eventAmountPool.fill(0);
  state.eventMultiplierBpsPool.fill(0);

  state.grossFareNtd = 0;
  state.surgeBonusNtd = 0;
  state.tipNtd = 0;
  state.fineNtd = 0;
  state.damageNtd = 0;
  state.netNtd = 0;
  state.codCollectedNtd = 0;
  state.codRemittedNtd = 0;
  state.codShortageNtd = 0;
  state.coldChainBonusNtd = 0;
  state.schoolLaneFineNtd = 0;
  state.switchbackFineNtd = 0;
  state.revenueCount = 0;
  state.penaltyCount = 0;
  state.eventCount = 0;
  state.droppedEvents = 0;
  state.settled = 0;
  state.startingWalletNtd = safeWallet;
  state.endingWalletNtd = safeWallet;
  state.rank = 'C';
}

export function recordM19RevenueEvent(
  state: M19ShiftLedgerState,
  kind: M19RevenueKind,
  pillarIndex: number,
  amountNtd: number,
  multiplierBps = M19_BPS_SCALE,
): number {
  if (state.settled !== 0 || !Number.isFinite(amountNtd)) {
    return 0;
  }

  const baseNtd = Math.trunc(amountNtd) | 0;
  if (baseNtd <= 0) {
    return 0;
  }

  let safeBps = M19_BPS_SCALE;
  if (Number.isFinite(multiplierBps)) {
    const truncatedBps = Math.trunc(multiplierBps);
    safeBps = truncatedBps < 0 ? 0 : truncatedBps > 65535 ? 65535 : truncatedBps;
  }

  const effectiveNtd = applyIntegerBps(baseNtd, safeBps);
  if (effectiveNtd <= 0) {
    return 0;
  }

  const pillar = clampPillarIndex(pillarIndex);

  if (kind === M19RevenueKind.BASE_FARE) {
    state.grossFareNtd = (state.grossFareNtd + effectiveNtd) | 0;
    state.accumulators[M19_ACC_GROSS_FARE] = state.grossFareNtd;
    state.pillarNetNtd[pillar] = (state.pillarNetNtd[pillar] + effectiveNtd) | 0;
  } else if (kind === M19RevenueKind.SURGE_BONUS) {
    state.surgeBonusNtd = (state.surgeBonusNtd + effectiveNtd) | 0;
    state.accumulators[M19_ACC_SURGE_BONUS] = state.surgeBonusNtd;
    state.pillarNetNtd[pillar] = (state.pillarNetNtd[pillar] + effectiveNtd) | 0;
  } else if (kind === M19RevenueKind.COLD_CHAIN_BONUS) {
    state.surgeBonusNtd = (state.surgeBonusNtd + effectiveNtd) | 0;
    state.accumulators[M19_ACC_SURGE_BONUS] = state.surgeBonusNtd;
    state.coldChainBonusNtd = (state.coldChainBonusNtd + effectiveNtd) | 0;
    state.accumulators[M19_ACC_COLD_CHAIN_BONUS] = state.coldChainBonusNtd;
    state.pillarNetNtd[pillar] = (state.pillarNetNtd[pillar] + effectiveNtd) | 0;
  } else if (kind === M19RevenueKind.MORNING_MARKET_TIP) {
    state.tipNtd = (state.tipNtd + effectiveNtd) | 0;
    state.accumulators[M19_ACC_TIP] = state.tipNtd;
    state.pillarNetNtd[pillar] = (state.pillarNetNtd[pillar] + effectiveNtd) | 0;
  } else if (kind === M19RevenueKind.COD_COLLECTION) {
    state.codCollectedNtd = (state.codCollectedNtd + effectiveNtd) | 0;
    state.accumulators[M19_ACC_COD_COLLECTED] = state.codCollectedNtd;
  } else {
    return 0;
  }

  state.revenueCount = (state.revenueCount + 1) | 0;
  state.pillarEventCounts[pillar] = (state.pillarEventCounts[pillar] + 1) | 0;

  if (state.eventCount < state.capacity) {
    const slot = state.eventCount;
    state.eventTypePool[slot] = EVENT_TYPE_REVENUE;
    state.eventKindPool[slot] = kind;
    state.eventPillarPool[slot] = pillar;
    state.eventAmountPool[slot] = effectiveNtd;
    state.eventMultiplierBpsPool[slot] = safeBps;
    state.eventCount = (slot + 1) | 0;
  } else {
    state.droppedEvents = (state.droppedEvents + 1) | 0;
  }

  recomputeNetInPlace(state);
  return effectiveNtd;
}

export function recordM19PenaltyEvent(
  state: M19ShiftLedgerState,
  kind: M19PenaltyKind,
  pillarIndex: number,
  amountNtd: number,
): number {
  if (state.settled !== 0 || !Number.isFinite(amountNtd)) {
    return 0;
  }

  const safeAmount = Math.trunc(amountNtd) | 0;
  if (safeAmount <= 0) {
    return 0;
  }

  const pillar = clampPillarIndex(pillarIndex);

  if (kind === M19PenaltyKind.SCHOOL_LANE_FINE) {
    state.fineNtd = (state.fineNtd + safeAmount) | 0;
    state.accumulators[M19_ACC_FINE] = state.fineNtd;
    state.schoolLaneFineNtd = (state.schoolLaneFineNtd + safeAmount) | 0;
    state.accumulators[M19_ACC_SCHOOL_LANE_FINE] = state.schoolLaneFineNtd;
  } else if (kind === M19PenaltyKind.SWITCHBACK_FINE) {
    state.fineNtd = (state.fineNtd + safeAmount) | 0;
    state.accumulators[M19_ACC_FINE] = state.fineNtd;
    state.switchbackFineNtd = (state.switchbackFineNtd + safeAmount) | 0;
    state.accumulators[M19_ACC_SWITCHBACK_FINE] = state.switchbackFineNtd;
  } else if (
    kind === M19PenaltyKind.COLD_CHAIN_SPOILAGE ||
    kind === M19PenaltyKind.CARGO_DAMAGE
  ) {
    state.damageNtd = (state.damageNtd + safeAmount) | 0;
    state.accumulators[M19_ACC_DAMAGE] = state.damageNtd;
  } else if (kind === M19PenaltyKind.COD_SHORTAGE) {
    state.damageNtd = (state.damageNtd + safeAmount) | 0;
    state.accumulators[M19_ACC_DAMAGE] = state.damageNtd;
    state.codShortageNtd = (state.codShortageNtd + safeAmount) | 0;
    state.accumulators[M19_ACC_COD_SHORTAGE] = state.codShortageNtd;
  } else {
    return 0;
  }

  state.penaltyCount = (state.penaltyCount + 1) | 0;
  state.pillarNetNtd[pillar] = (state.pillarNetNtd[pillar] - safeAmount) | 0;
  state.pillarEventCounts[pillar] = (state.pillarEventCounts[pillar] + 1) | 0;

  if (state.eventCount < state.capacity) {
    const slot = state.eventCount;
    state.eventTypePool[slot] = EVENT_TYPE_PENALTY;
    state.eventKindPool[slot] = kind;
    state.eventPillarPool[slot] = pillar;
    state.eventAmountPool[slot] = safeAmount;
    state.eventMultiplierBpsPool[slot] = M19_BPS_SCALE;
    state.eventCount = (slot + 1) | 0;
  } else {
    state.droppedEvents = (state.droppedEvents + 1) | 0;
  }

  recomputeNetInPlace(state);
  return safeAmount;
}

export function verifyM19LedgerConservation(state: M19ShiftLedgerState): boolean {
  if (
    !isSafeInt32(state.grossFareNtd) ||
    !isSafeInt32(state.surgeBonusNtd) ||
    !isSafeInt32(state.tipNtd) ||
    !isSafeInt32(state.fineNtd) ||
    !isSafeInt32(state.damageNtd) ||
    !isSafeInt32(state.netNtd) ||
    !isSafeInt32(state.codCollectedNtd) ||
    !isSafeInt32(state.codRemittedNtd) ||
    !isSafeInt32(state.codShortageNtd) ||
    !isSafeInt32(state.coldChainBonusNtd) ||
    !isSafeInt32(state.schoolLaneFineNtd) ||
    !isSafeInt32(state.switchbackFineNtd)
  ) {
    return false;
  }

  if (
    state.grossFareNtd < 0 ||
    state.surgeBonusNtd < 0 ||
    state.tipNtd < 0 ||
    state.fineNtd < 0 ||
    state.damageNtd < 0 ||
    state.codCollectedNtd < 0 ||
    state.codRemittedNtd < 0 ||
    state.codShortageNtd < 0 ||
    state.coldChainBonusNtd < 0 ||
    state.schoolLaneFineNtd < 0 ||
    state.switchbackFineNtd < 0
  ) {
    return false;
  }

  if (
    state.accumulators[M19_ACC_GROSS_FARE] !== state.grossFareNtd ||
    state.accumulators[M19_ACC_SURGE_BONUS] !== state.surgeBonusNtd ||
    state.accumulators[M19_ACC_TIP] !== state.tipNtd ||
    state.accumulators[M19_ACC_FINE] !== state.fineNtd ||
    state.accumulators[M19_ACC_DAMAGE] !== state.damageNtd ||
    state.accumulators[M19_ACC_NET] !== state.netNtd ||
    state.accumulators[M19_ACC_COD_COLLECTED] !== state.codCollectedNtd ||
    state.accumulators[M19_ACC_COD_REMITTED] !== state.codRemittedNtd ||
    state.accumulators[M19_ACC_COD_SHORTAGE] !== state.codShortageNtd ||
    state.accumulators[M19_ACC_COLD_CHAIN_BONUS] !== state.coldChainBonusNtd ||
    state.accumulators[M19_ACC_SCHOOL_LANE_FINE] !== state.schoolLaneFineNtd ||
    state.accumulators[M19_ACC_SWITCHBACK_FINE] !== state.switchbackFineNtd
  ) {
    return false;
  }

  const expectedNet =
    (state.grossFareNtd +
      state.surgeBonusNtd +
      state.tipNtd -
      state.fineNtd -
      state.damageNtd) |
    0;
  if (state.netNtd !== expectedNet) {
    return false;
  }

  if (state.coldChainBonusNtd > state.surgeBonusNtd) {
    return false;
  }
  if ((state.schoolLaneFineNtd + state.switchbackFineNtd) !== state.fineNtd) {
    return false;
  }
  if (state.codShortageNtd > state.damageNtd) {
    return false;
  }
  if (state.settled !== 0 && state.codRemittedNtd !== state.codCollectedNtd) {
    return false;
  }
  if (
    state.settled !== 0 &&
    state.endingWalletNtd !== ((state.startingWalletNtd + state.netNtd) | 0)
  ) {
    return false;
  }

  let pillarSum = 0;
  for (let i = 0; i < M19_PILLAR_COUNT; i++) {
    pillarSum = (pillarSum + state.pillarNetNtd[i]) | 0;
  }
  if (pillarSum !== state.netNtd) {
    return false;
  }

  if (state.droppedEvents === 0) {
    let replayGross = 0;
    let replaySurge = 0;
    let replayTip = 0;
    let replayFine = 0;
    let replayDamage = 0;
    let replayCod = 0;

    for (let i = 0; i < state.eventCount; i++) {
      const evType = state.eventTypePool[i];
      const evKind = state.eventKindPool[i];
      const evAmount = state.eventAmountPool[i];

      if (evType === EVENT_TYPE_REVENUE) {
        if (evKind === M19RevenueKind.BASE_FARE) {
          replayGross = (replayGross + evAmount) | 0;
        } else if (
          evKind === M19RevenueKind.SURGE_BONUS ||
          evKind === M19RevenueKind.COLD_CHAIN_BONUS
        ) {
          replaySurge = (replaySurge + evAmount) | 0;
        } else if (evKind === M19RevenueKind.MORNING_MARKET_TIP) {
          replayTip = (replayTip + evAmount) | 0;
        } else if (evKind === M19RevenueKind.COD_COLLECTION) {
          replayCod = (replayCod + evAmount) | 0;
        } else {
          return false;
        }
      } else if (evType === EVENT_TYPE_PENALTY) {
        if (
          evKind === M19PenaltyKind.SCHOOL_LANE_FINE ||
          evKind === M19PenaltyKind.SWITCHBACK_FINE
        ) {
          replayFine = (replayFine + evAmount) | 0;
        } else if (
          evKind === M19PenaltyKind.COLD_CHAIN_SPOILAGE ||
          evKind === M19PenaltyKind.CARGO_DAMAGE ||
          evKind === M19PenaltyKind.COD_SHORTAGE
        ) {
          replayDamage = (replayDamage + evAmount) | 0;
        } else {
          return false;
        }
      } else {
        return false;
      }
    }

    if (
      replayGross !== state.grossFareNtd ||
      replaySurge !== state.surgeBonusNtd ||
      replayTip !== state.tipNtd ||
      replayFine !== state.fineNtd ||
      replayDamage !== state.damageNtd ||
      replayCod !== state.codCollectedNtd
    ) {
      return false;
    }
  }

  return true;
}

export function settleM19Shift(
  state: M19ShiftLedgerState,
  careerWalletNtd?: number,
): M19ShiftSettlement {
  if (state.settled === 0) {
    if (careerWalletNtd !== undefined && Number.isFinite(careerWalletNtd)) {
      state.startingWalletNtd = Math.trunc(careerWalletNtd) | 0;
    }
    recomputeNetInPlace(state);
    state.codRemittedNtd = state.codCollectedNtd;
    state.accumulators[M19_ACC_COD_REMITTED] = state.codRemittedNtd;
    state.endingWalletNtd = (state.startingWalletNtd + state.netNtd) | 0;
    state.rank = computeM19ShiftRank(state);
    state.settled = 1;
  }

  return {
    grossFareNtd: state.grossFareNtd,
    surgeBonusNtd: state.surgeBonusNtd,
    tipNtd: state.tipNtd,
    fineNtd: state.fineNtd,
    damageNtd: state.damageNtd,
    netNtd: state.netNtd,
    codCollectedNtd: state.codCollectedNtd,
    codRemittedNtd: state.codRemittedNtd,
    codShortageNtd: state.codShortageNtd,
    startingWalletNtd: state.startingWalletNtd,
    endingWalletNtd: state.endingWalletNtd,
    rank: state.rank,
    conserved: verifyM19LedgerConservation(state),
  };
}
