// FILE: src/courier/m18/m18TraLevelCrossingController.ts

export const CROSSING_PHASE = {
  OPEN: 0,
  PRE_ALARM: 1,
  GATE_CLOSING: 2,
  CLOSED: 3,
  REOPENING: 4,
} as const;

export type CrossingPhase =
  (typeof CROSSING_PHASE)[keyof typeof CROSSING_PHASE];

export const YELLOW_BOX_FINE_NTD = 3600;
export const GATE_IMPACT_REPAIR_NTD = 8000;

export const TRA_TRAIN_SLOT_COUNT = 4;
export const TRA_TRAIN_INACTIVE_ETA = -999;

export const TRA_PRE_ALARM_MIN_SEC = 10.0;
export const TRA_GATE_CLOSING_SEC = 4.0;
export const TRA_GATE_REOPENING_SEC = 3.5;
export const TRA_TRAIN_CLEARANCE_SEC = 6.0;
export const TRA_PRE_ALARM_TRIGGER_SEC = 22.0;
export const TRA_ATP_HOLD_ETA_SEC = 0.25;

export const CROSSING_EVENT_NONE = 0;
export const CROSSING_EVENT_PHASE_CHANGED = 1 << 0;
export const CROSSING_EVENT_YELLOW_BOX_FINE = 1 << 1;
export const CROSSING_EVENT_GATE_IMPACT = 1 << 2;
export const CROSSING_EVENT_TRAIN_PASSING = 1 << 3;
export const CROSSING_EVENT_ATP_HOLD = 1 << 4;
export const CROSSING_EVENT_BAGGAGE_WINDOW_OPEN = 1 << 5;
export const CROSSING_EVENT_BAGGAGE_WINDOW_CLOSED = 1 << 6;

const MAX_SUBSTEP_SEC = 0.25;
const TIMER_EPSILON = 1e-9;

export interface TraCrossingState {
  phase: CrossingPhase;
  phaseTimerSec: number;
  preAlarmDurationSec: number;
  gateClosingDurationSec: number;
  gateReopeningDurationSec: number;
  preAlarmTriggerSec: number;
  trainClearanceSec: number;
  gatePosition01: number;
  flasherActive: number;
  flasherSide: number;
  flasherTimerSec: number;
  cycleId: number;
  yellowBoxFinedThisCycle: number;
  yellowBoxViolationCount: number;
  yellowBoxFineTotalNtd: number;
  gateImpactThisCycle: number;
  gateImpactCount: number;
  gateImpactTotalNtd: number;
  elapsedSec: number;
  baggageWindowOpenSec: number;
  baggageWindowCloseSec: number;
  baggageWindowOpen: number;
  baggageHandoffCompleted: number;
  trainPassingNow: number;
  trainIntersectedOpenGateCount: number;
  earlyGateLowerCount: number;
  lastEventMask: number;
  readonly trainEtaSec: Float32Array;
}

export interface CrossingComplianceReport {
  readonly phase: CrossingPhase;
  readonly cycleId: number;
  readonly compliant: boolean;
  readonly yellowBoxViolationCount: number;
  readonly yellowBoxFineTotalNtd: number;
  readonly gateImpactCount: number;
  readonly gateImpactTotalNtd: number;
  readonly totalPenaltyNtd: number;
  readonly baggageWindowOpen: boolean;
  readonly baggageHandoffCompleted: boolean;
  readonly baggageWindowRemainingSec: number;
  readonly preAlarmInvariantOk: boolean;
  readonly trainOpenGateInvariantOk: boolean;
}

export function createTraCrossingState(
  baggageWindowOpenSec = 30,
  baggageWindowCloseSec = 180,
): TraCrossingState {
  const openSec =
    Number.isFinite(baggageWindowOpenSec) && baggageWindowOpenSec >= 0
      ? baggageWindowOpenSec
      : 30;
  const closeSec =
    Number.isFinite(baggageWindowCloseSec) && baggageWindowCloseSec >= openSec
      ? baggageWindowCloseSec
      : openSec + 150;

  const trainEtaSec = new Float32Array(TRA_TRAIN_SLOT_COUNT);
  for (let i = 0; i < TRA_TRAIN_SLOT_COUNT; i += 1) {
    trainEtaSec[i] = TRA_TRAIN_INACTIVE_ETA;
  }

  return {
    phase: CROSSING_PHASE.OPEN,
    phaseTimerSec: 0,
    preAlarmDurationSec: TRA_PRE_ALARM_MIN_SEC,
    gateClosingDurationSec: TRA_GATE_CLOSING_SEC,
    gateReopeningDurationSec: TRA_GATE_REOPENING_SEC,
    preAlarmTriggerSec: TRA_PRE_ALARM_TRIGGER_SEC,
    trainClearanceSec: TRA_TRAIN_CLEARANCE_SEC,
    gatePosition01: 0,
    flasherActive: 0,
    flasherSide: 0,
    flasherTimerSec: 0,
    cycleId: 0,
    yellowBoxFinedThisCycle: 0,
    yellowBoxViolationCount: 0,
    yellowBoxFineTotalNtd: 0,
    gateImpactThisCycle: 0,
    gateImpactCount: 0,
    gateImpactTotalNtd: 0,
    elapsedSec: 0,
    baggageWindowOpenSec: openSec,
    baggageWindowCloseSec: closeSec,
    baggageWindowOpen: openSec === 0 ? 1 : 0,
    baggageHandoffCompleted: 0,
    trainPassingNow: 0,
    trainIntersectedOpenGateCount: 0,
    earlyGateLowerCount: 0,
    lastEventMask: CROSSING_EVENT_NONE,
    trainEtaSec,
  };
}

export function scheduleTraTrain(
  state: TraCrossingState,
  slotIndex: number,
  etaSec: number,
): boolean {
  if (
    !Number.isInteger(slotIndex) ||
    slotIndex < 0 ||
    slotIndex >= TRA_TRAIN_SLOT_COUNT
  ) {
    return false;
  }

  if (!Number.isFinite(etaSec) || etaSec <= 0) {
    return false;
  }

  state.trainEtaSec[slotIndex] = etaSec;
  return true;
}

export function attemptBaggageHandoff(
  state: TraCrossingState,
  atStation: boolean,
): boolean {
  if (
    !atStation ||
    state.baggageWindowOpen !== 1 ||
    state.baggageHandoffCompleted !== 0
  ) {
    return false;
  }

  state.baggageHandoffCompleted = 1;
  return true;
}

export function stepTraCrossing(
  state: TraCrossingState,
  dtSec: number,
  playerDistM: number,
  playerSpeedMps: number,
  inYellowBox: boolean,
): number {
  if (!Number.isFinite(dtSec) || dtSec <= 0) {
    state.lastEventMask = CROSSING_EVENT_NONE;
    return CROSSING_EVENT_NONE;
  }

  const absDist = Number.isFinite(playerDistM)
    ? playerDistM < 0
      ? -playerDistM
      : playerDistM
    : 999;
  const absSpeed = Number.isFinite(playerSpeedMps)
    ? playerSpeedMps < 0
      ? -playerSpeedMps
      : playerSpeedMps
    : 0;

  const minPreAlarm =
    state.preAlarmDurationSec >= TRA_PRE_ALARM_MIN_SEC
      ? state.preAlarmDurationSec
      : TRA_PRE_ALARM_MIN_SEC;

  let remaining = dtSec;
  let eventMask = CROSSING_EVENT_NONE;

  while (remaining > TIMER_EPSILON) {
    const subDt = remaining > MAX_SUBSTEP_SEC ? MAX_SUBSTEP_SEC : remaining;
    remaining -= subDt;

    state.elapsedSec += subDt;

    const shouldBaggageBeOpen =
      state.elapsedSec + TIMER_EPSILON >= state.baggageWindowOpenSec &&
      state.elapsedSec <= state.baggageWindowCloseSec + TIMER_EPSILON
        ? 1
        : 0;

    if (shouldBaggageBeOpen !== state.baggageWindowOpen) {
      state.baggageWindowOpen = shouldBaggageBeOpen;
      eventMask |=
        shouldBaggageBeOpen === 1
          ? CROSSING_EVENT_BAGGAGE_WINDOW_OPEN
          : CROSSING_EVENT_BAGGAGE_WINDOW_CLOSED;
    }

    let hasApproachingTrain = false;
    let hasPassingTrain = false;

    for (let i = 0; i < TRA_TRAIN_SLOT_COUNT; i += 1) {
      const eta = state.trainEtaSec[i] ?? TRA_TRAIN_INACTIVE_ETA;
      if (eta <= -state.trainClearanceSec) {
        state.trainEtaSec[i] = TRA_TRAIN_INACTIVE_ETA;
        continue;
      }

      let nextEta = eta - subDt;

      // TRA ATP safety interlock: train cannot enter crossing until gate is fully CLOSED.
      if (
        state.phase !== CROSSING_PHASE.CLOSED &&
        eta > 0 &&
        nextEta <= TRA_ATP_HOLD_ETA_SEC
      ) {
        nextEta = TRA_ATP_HOLD_ETA_SEC;
        eventMask |= CROSSING_EVENT_ATP_HOLD;
      }

      if (nextEta <= -state.trainClearanceSec) {
        state.trainEtaSec[i] = TRA_TRAIN_INACTIVE_ETA;
        continue;
      }

      state.trainEtaSec[i] = nextEta;

      if (nextEta <= 0) {
        hasPassingTrain = true;
        eventMask |= CROSSING_EVENT_TRAIN_PASSING;
        if (state.phase === CROSSING_PHASE.OPEN) {
          state.trainIntersectedOpenGateCount += 1;
        }
      } else if (nextEta <= state.preAlarmTriggerSec) {
        hasApproachingTrain = true;
      }
    }

    state.trainPassingNow = hasPassingTrain ? 1 : 0;

    const prevPhase = state.phase;

    if (state.phase === CROSSING_PHASE.OPEN) {
      state.gatePosition01 = 0;
      state.flasherActive = 0;
      state.flasherTimerSec = 0;
      state.flasherSide = 0;

      if (hasApproachingTrain || hasPassingTrain) {
        state.phase = CROSSING_PHASE.PRE_ALARM;
        state.phaseTimerSec = 0;
        state.cycleId += 1;
        state.yellowBoxFinedThisCycle = 0;
        state.gateImpactThisCycle = 0;
        state.flasherActive = 1;
      }
    } else if (state.phase === CROSSING_PHASE.PRE_ALARM) {
      state.gatePosition01 = 0;
      state.phaseTimerSec += subDt;
      state.flasherActive = 1;
      state.flasherTimerSec += subDt;
      state.flasherSide = Math.floor(state.flasherTimerSec * 2) & 1;

      if (state.phaseTimerSec + TIMER_EPSILON >= minPreAlarm) {
        state.phase = CROSSING_PHASE.GATE_CLOSING;
        state.phaseTimerSec = 0;
      }
    } else if (state.phase === CROSSING_PHASE.GATE_CLOSING) {
      state.phaseTimerSec += subDt;
      const closeRatio = state.phaseTimerSec / state.gateClosingDurationSec;
      state.gatePosition01 = closeRatio >= 1 ? 1 : closeRatio;
      state.flasherActive = 1;
      state.flasherTimerSec += subDt;
      state.flasherSide = Math.floor(state.flasherTimerSec * 2) & 1;

      if (
        state.phaseTimerSec + TIMER_EPSILON >=
        state.gateClosingDurationSec
      ) {
        state.gatePosition01 = 1;
        state.phase = CROSSING_PHASE.CLOSED;
        state.phaseTimerSec = 0;
      }
    } else if (state.phase === CROSSING_PHASE.CLOSED) {
      state.gatePosition01 = 1;
      state.phaseTimerSec += subDt;
      state.flasherActive = 1;
      state.flasherTimerSec += subDt;
      state.flasherSide = Math.floor(state.flasherTimerSec * 2) & 1;

      if (!hasPassingTrain && !hasApproachingTrain) {
        state.phase = CROSSING_PHASE.REOPENING;
        state.phaseTimerSec = 0;
      }
    } else if (state.phase === CROSSING_PHASE.REOPENING) {
      state.phaseTimerSec += subDt;
      const openRatio = state.phaseTimerSec / state.gateReopeningDurationSec;
      state.gatePosition01 = openRatio >= 1 ? 0 : 1 - openRatio;
      state.flasherActive = 1;
      state.flasherTimerSec += subDt;
      state.flasherSide = Math.floor(state.flasherTimerSec * 2) & 1;

      if (hasApproachingTrain || hasPassingTrain) {
        state.phase = CROSSING_PHASE.PRE_ALARM;
        state.phaseTimerSec = 0;
        state.gatePosition01 = 0;
        state.cycleId += 1;
        state.yellowBoxFinedThisCycle = 0;
        state.gateImpactThisCycle = 0;
      } else if (
        state.phaseTimerSec + TIMER_EPSILON >=
        state.gateReopeningDurationSec
      ) {
        state.gatePosition01 = 0;
        state.phase = CROSSING_PHASE.OPEN;
        state.phaseTimerSec = 0;
        state.flasherActive = 0;
        state.flasherTimerSec = 0;
        state.flasherSide = 0;
      }
    }

    if (
      state.phase === CROSSING_PHASE.PRE_ALARM &&
      state.gatePosition01 > 0
    ) {
      state.earlyGateLowerCount += 1;
    }

    if (state.phase !== prevPhase) {
      eventMask |= CROSSING_EVENT_PHASE_CHANGED;
    }

    if (
      inYellowBox &&
      state.phase >= CROSSING_PHASE.GATE_CLOSING &&
      state.yellowBoxFinedThisCycle === 0
    ) {
      state.yellowBoxFinedThisCycle = 1;
      state.yellowBoxViolationCount += 1;
      state.yellowBoxFineTotalNtd += YELLOW_BOX_FINE_NTD;
      eventMask |= CROSSING_EVENT_YELLOW_BOX_FINE;
    }

    if (
      (state.phase === CROSSING_PHASE.GATE_CLOSING ||
        state.phase === CROSSING_PHASE.CLOSED) &&
      state.gatePosition01 >= 0.5 &&
      absDist <= 1.5 &&
      absSpeed > 0.5 &&
      state.gateImpactThisCycle === 0
    ) {
      state.gateImpactThisCycle = 1;
      state.gateImpactCount += 1;
      state.gateImpactTotalNtd += GATE_IMPACT_REPAIR_NTD;
      eventMask |= CROSSING_EVENT_GATE_IMPACT;
    }
  }

  state.lastEventMask = eventMask;
  return eventMask;
}

export function evaluateCrossingCompliance(
  state: TraCrossingState,
): CrossingComplianceReport {
  const totalPenaltyNtd =
    state.yellowBoxFineTotalNtd + state.gateImpactTotalNtd;
  const baggageWindowOpen = state.baggageWindowOpen === 1;
  const baggageWindowRemainingSec = baggageWindowOpen
    ? Math.max(0, state.baggageWindowCloseSec - state.elapsedSec)
    : 0;

  return {
    phase: state.phase,
    cycleId: state.cycleId,
    compliant:
      state.yellowBoxViolationCount === 0 && state.gateImpactCount === 0,
    yellowBoxViolationCount: state.yellowBoxViolationCount,
    yellowBoxFineTotalNtd: state.yellowBoxFineTotalNtd,
    gateImpactCount: state.gateImpactCount,
    gateImpactTotalNtd: state.gateImpactTotalNtd,
    totalPenaltyNtd,
    baggageWindowOpen,
    baggageHandoffCompleted: state.baggageHandoffCompleted === 1,
    baggageWindowRemainingSec,
    preAlarmInvariantOk: state.earlyGateLowerCount === 0,
    trainOpenGateInvariantOk: state.trainIntersectedOpenGateCount === 0,
  };
}
