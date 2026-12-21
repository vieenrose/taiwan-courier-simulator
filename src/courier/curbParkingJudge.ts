/**
 * Deterministic Taiwan Curbside Parking Judge (真實台灣路邊臨停與違規裁決器)
 *
 * Rules grounded in Taiwan Road Traffic Management and Penalty Act & Taipei PMA loading bays:
 * - loading_bay (貨車裝卸貨專用格): 20 min (1,200 s) legal window.
 * - cvs_lot (超商停車格): legal off-street customer/logistics parking.
 * - yellow_line (黃線臨停): legal <= 180 s ONLY when hazardFlashersOn === true;
 *   otherwise emits 請開啟雙黃燈 and escalates to NT$600 fine. Overtime (>180 s) also escalates to NT$600.
 * - red_line (紅線違停): 0 s legal grace, emits 紅線違停警告, deterministic seeded NT$900–1,200 fine risk.
 * - scooter_bay (機車格): legal ONLY when vehicleClass === 'scooter'.
 */

import {
  type Aabb2D,
  aabb2DOverlapRatio,
  createSeededRng,
} from './parcelSystem.ts';

export type CurbZoneType =
  | 'loading_bay'
  | 'cvs_lot'
  | 'yellow_line'
  | 'red_line'
  | 'scooter_bay';

export type CourierVehicleClass = 'scooter' | 'compact_van' | 'box_truck';

export interface CurbZoneVolume {
  readonly zoneId: string;
  readonly zoneType: CurbZoneType;
  readonly bounds: Aabb2D;
  readonly labelZh?: string;
}

export type HudAlertSeverity = 'info' | 'warning' | 'critical';

export interface CurbParkingHudAlert {
  readonly code:
    | 'LOADING_BAY_ACTIVE'
    | 'LOADING_BAY_OVERTIME'
    | 'CVS_LOT_SAFE'
    | 'YELLOW_LINE_COUNTDOWN'
    | 'ENABLE_HAZARD_FLASHERS'
    | 'YELLOW_LINE_OVERTIME'
    | 'RED_LINE_WARNING'
    | 'SCOOTER_BAY_LEGAL'
    | 'SCOOTER_BAY_VIOLATION';
  readonly severity: HudAlertSeverity;
  readonly textZh: string;
}

export interface ParkingTicketEvent {
  readonly ticketId: string;
  readonly zoneType: CurbZoneType;
  readonly fineNtd: number;
  readonly issuedAtDwellSec: number;
  readonly reasonZh: string;
}

export interface CurbParkingJudgeState {
  readonly seed: number;
  readonly activeZoneType: CurbZoneType | null;
  readonly activeZoneId: string | null;
  readonly dwellSec: number;
  readonly unflashedYellowDwellSec: number;
  readonly redLineHazardAccumulator: number;
  readonly nextRedLineTriggerThreshold: number;
  readonly ticketsIssuedInCurrentStop: number;
  readonly lastTicketAtDwellSec: number | null;
  readonly totalTickets: readonly ParkingTicketEvent[];
}

export interface CurbParkingStepInput {
  readonly dtSeconds: number;
  readonly zoneType: CurbZoneType | null;
  readonly zoneId?: string;
  readonly vehicleClass: CourierVehicleClass;
  readonly speedMps: number;
  readonly hazardFlashersOn: boolean;
  readonly clockMinutesFromMidnight?: number;
}

export interface CurbParkingStepResult {
  readonly state: CurbParkingJudgeState;
  readonly isParked: boolean;
  readonly isLegal: boolean;
  readonly remainingLegalSec: number | null;
  readonly hudAlerts: readonly CurbParkingHudAlert[];
  readonly newTickets: readonly ParkingTicketEvent[];
}

export const LOADING_BAY_LIMIT_SEC = 20 * 60; // 1,200 s (20 min)
export const YELLOW_LINE_LIMIT_SEC = 180; // 180 s (3:00)
export const YELLOW_NO_FLASHER_ESCALATION_SEC = 10; // 10 s without hazard lights -> NT$600 fine
export const SCOOTER_BAY_VIOLATION_ESCALATION_SEC = 10;
export const REPEAT_TICKET_COOLDOWN_SEC = 180;
export const PARKED_SPEED_THRESHOLD_MPS = 0.5;

export function formatMmSs(seconds: number): string {
  const clamped = Math.max(0, Math.ceil(seconds));
  const mm = Math.floor(clamped / 60)
    .toString()
    .padStart(2, '0');
  const ss = (clamped % 60).toString().padStart(2, '0');
  return `${mm}:${ss}`;
}

function computeSeededRedLineThreshold(seed: number, ticketOrdinal: number): number {
  const rng = createSeededRng((seed ^ Math.imul(ticketOrdinal + 1, 0x9e3779b1)) >>> 0);
  return Number((0.6 + rng() * 1.2).toFixed(4));
}

function computeSeededRedLineFineNtd(
  seed: number,
  ticketOrdinal: number,
  vehicleClass: CourierVehicleClass,
): number {
  if (vehicleClass === 'scooter') {
    return 900;
  }
  if (vehicleClass === 'box_truck') {
    return 1200;
  }
  const rng = createSeededRng((seed ^ Math.imul(ticketOrdinal + 7, 0x85ebca6b)) >>> 0);
  const brackets = [900, 1000, 1100, 1200] as const;
  return brackets[Math.floor(rng() * brackets.length)] ?? 1200;
}

export function createCurbParkingJudgeState(
  seed: number = 20261221,
): CurbParkingJudgeState {
  return {
    seed,
    activeZoneType: null,
    activeZoneId: null,
    dwellSec: 0,
    unflashedYellowDwellSec: 0,
    redLineHazardAccumulator: 0,
    nextRedLineTriggerThreshold: computeSeededRedLineThreshold(seed, 0),
    ticketsIssuedInCurrentStop: 0,
    lastTicketAtDwellSec: null,
    totalTickets: [],
  };
}

/**
 * Resolves the highest-overlap curb zone under a vehicle's XZ footprint (>= 25% overlap).
 */
export function resolveCurbZoneOverlap(
  vehicleFootprint: Aabb2D,
  zones: readonly CurbZoneVolume[],
  minOverlapRatio: number = 0.25,
): CurbZoneVolume | null {
  let best: CurbZoneVolume | null = null;
  let bestRatio = minOverlapRatio;
  for (const zone of zones) {
    const ratio = aabb2DOverlapRatio(vehicleFootprint, zone.bounds);
    if (ratio >= bestRatio) {
      bestRatio = ratio;
      best = zone;
    }
  }
  return best;
}

export function stepCurbParkingJudge(
  prev: CurbParkingJudgeState,
  input: CurbParkingStepInput,
): CurbParkingStepResult {
  const dt = Math.max(0, input.dtSeconds);
  const isStopped = input.speedMps <= PARKED_SPEED_THRESHOLD_MPS;
  const incomingZoneId = input.zoneId ?? input.zoneType;

  if (!isStopped || input.zoneType === null) {
    const nextOrdinal = prev.totalTickets.length;
    const resetState: CurbParkingJudgeState = {
      ...prev,
      activeZoneType: null,
      activeZoneId: null,
      dwellSec: 0,
      unflashedYellowDwellSec: 0,
      redLineHazardAccumulator: 0,
      nextRedLineTriggerThreshold: computeSeededRedLineThreshold(prev.seed, nextOrdinal),
      ticketsIssuedInCurrentStop: 0,
      lastTicketAtDwellSec: null,
    };
    return {
      state: resetState,
      isParked: false,
      isLegal: true,
      remainingLegalSec: null,
      hudAlerts: [],
      newTickets: [],
    };
  }

  const switchedZone =
    prev.activeZoneType !== input.zoneType || prev.activeZoneId !== incomingZoneId;

  const baseDwell = switchedZone ? 0 : prev.dwellSec;
  const baseUnflashed = switchedZone ? 0 : prev.unflashedYellowDwellSec;
  const baseRedHazard = switchedZone ? 0 : prev.redLineHazardAccumulator;
  const baseStopTickets = switchedZone ? 0 : prev.ticketsIssuedInCurrentStop;
  const baseLastTicketAt = switchedZone ? null : prev.lastTicketAtDwellSec;
  let threshold = switchedZone
    ? computeSeededRedLineThreshold(prev.seed, prev.totalTickets.length)
    : prev.nextRedLineTriggerThreshold;

  const dwellSec = Number((baseDwell + dt).toFixed(4));
  let unflashedYellowDwellSec = baseUnflashed;
  let redLineHazardAccumulator = baseRedHazard;
  let ticketsIssuedInCurrentStop = baseStopTickets;
  let lastTicketAtDwellSec = baseLastTicketAt;

  const hudAlerts: CurbParkingHudAlert[] = [];
  const newTickets: ParkingTicketEvent[] = [];

  const canIssueStopTicket = (): boolean =>
    lastTicketAtDwellSec === null ||
    dwellSec - lastTicketAtDwellSec >= REPEAT_TICKET_COOLDOWN_SEC;

  const issueTicket = (zoneType: CurbZoneType, fineNtd: number, reasonZh: string): void => {
    const ordinal = prev.totalTickets.length + newTickets.length + 1;
    const evt: ParkingTicketEvent = {
      ticketId: `TKT-${prev.seed}-${ordinal.toString().padStart(3, '0')}`,
      zoneType,
      fineNtd,
      issuedAtDwellSec: dwellSec,
      reasonZh,
    };
    newTickets.push(evt);
    ticketsIssuedInCurrentStop += 1;
    lastTicketAtDwellSec = dwellSec;
  };

  let isLegal = true;
  let remainingLegalSec: number | null = null;

  switch (input.zoneType) {
    case 'cvs_lot': {
      isLegal = true;
      remainingLegalSec = null;
      hudAlerts.push({
        code: 'CVS_LOT_SAFE',
        severity: 'info',
        textZh: '超商專用停車格（合法卸貨停放）',
      });
      break;
    }

    case 'loading_bay': {
      const rem = Math.max(0, Number((LOADING_BAY_LIMIT_SEC - dwellSec).toFixed(4)));
      remainingLegalSec = rem;
      if (dwellSec <= LOADING_BAY_LIMIT_SEC) {
        isLegal = true;
        hudAlerts.push({
          code: 'LOADING_BAY_ACTIVE',
          severity: 'info',
          textZh: `貨車裝卸貨格 剩餘 ${formatMmSs(rem)}`,
        });
      } else {
        isLegal = false;
        hudAlerts.push({
          code: 'LOADING_BAY_OVERTIME',
          severity: 'critical',
          textZh: '貨車裝卸貨格逾時違規（超過20分鐘上限）',
        });
        if (canIssueStopTicket()) {
          issueTicket('loading_bay', 600, '貨車裝卸貨專用格逾時停放罰單 (NT$600)');
        }
      }
      break;
    }

    case 'yellow_line': {
      const rem = Math.max(0, Number((YELLOW_LINE_LIMIT_SEC - dwellSec).toFixed(4)));
      remainingLegalSec = input.hazardFlashersOn ? rem : 0;

      if (!input.hazardFlashersOn) {
        isLegal = false;
        unflashedYellowDwellSec = Number((unflashedYellowDwellSec + dt).toFixed(4));
        hudAlerts.push({
          code: 'ENABLE_HAZARD_FLASHERS',
          severity: 'warning',
          textZh: '請開啟雙黃燈',
        });
        hudAlerts.push({
          code: 'YELLOW_LINE_COUNTDOWN',
          severity: 'warning',
          textZh: `黃線臨停剩餘 ${formatMmSs(rem)}`,
        });

        if (
          unflashedYellowDwellSec >= YELLOW_NO_FLASHER_ESCALATION_SEC &&
          canIssueStopTicket()
        ) {
          issueTicket(
            'yellow_line',
            600,
            '黃線臨停未開啟雙黃警示燈違規檢舉罰單 (NT$600)',
          );
        }
      } else {
        unflashedYellowDwellSec = 0;
        if (dwellSec <= YELLOW_LINE_LIMIT_SEC) {
          isLegal = true;
          hudAlerts.push({
            code: 'YELLOW_LINE_COUNTDOWN',
            severity: rem <= 30 ? 'warning' : 'info',
            textZh: `黃線臨停剩餘 ${formatMmSs(rem)}`,
          });
        } else {
          isLegal = false;
          hudAlerts.push({
            code: 'YELLOW_LINE_OVERTIME',
            severity: 'critical',
            textZh: '黃線臨停逾時違規 (黃線臨停剩餘 00:00)',
          });
          if (canIssueStopTicket()) {
            issueTicket('yellow_line', 600, '黃線臨停超過3分鐘檢舉罰單 (NT$600)');
          }
        }
      }
      break;
    }

    case 'red_line': {
      isLegal = false;
      remainingLegalSec = 0;
      hudAlerts.push({
        code: 'RED_LINE_WARNING',
        severity: 'critical',
        textZh: '紅線違停警告',
      });

      const clockMin = input.clockMinutesFromMidnight ?? 9 * 60;
      const isDaytimeEnforcement = clockMin >= 7 * 60 && clockMin < 20 * 60;
      const hazardRatePerSec = isDaytimeEnforcement ? 0.085 : 0.03;
      redLineHazardAccumulator = Number(
        (redLineHazardAccumulator + dt * hazardRatePerSec).toFixed(4),
      );

      if (redLineHazardAccumulator >= threshold && canIssueStopTicket()) {
        const ordinal = prev.totalTickets.length + newTickets.length;
        const fine = computeSeededRedLineFineNtd(
          prev.seed,
          ordinal,
          input.vehicleClass,
        );
        issueTicket('red_line', fine, `紅線禁止臨時停車違規罰單 (NT$${fine})`);
        redLineHazardAccumulator = 0;
        threshold = computeSeededRedLineThreshold(prev.seed, ordinal + 1);
      }
      break;
    }

    case 'scooter_bay': {
      if (input.vehicleClass === 'scooter') {
        isLegal = true;
        remainingLegalSec = null;
        hudAlerts.push({
          code: 'SCOOTER_BAY_LEGAL',
          severity: 'info',
          textZh: '機車停車格（合法停放）',
        });
      } else {
        isLegal = false;
        remainingLegalSec = 0;
        hudAlerts.push({
          code: 'SCOOTER_BAY_VIOLATION',
          severity: 'critical',
          textZh: '汽車違規佔用機車格警告',
        });
        if (
          dwellSec >= SCOOTER_BAY_VIOLATION_ESCALATION_SEC &&
          canIssueStopTicket()
        ) {
          issueTicket('scooter_bay', 600, '小型車違規佔用機車專用格罰單 (NT$600)');
        }
      }
      break;
    }
  }

  const nextState: CurbParkingJudgeState = {
    seed: prev.seed,
    activeZoneType: input.zoneType,
    activeZoneId: incomingZoneId,
    dwellSec,
    unflashedYellowDwellSec,
    redLineHazardAccumulator,
    nextRedLineTriggerThreshold: threshold,
    ticketsIssuedInCurrentStop,
    lastTicketAtDwellSec,
    totalTickets: [...prev.totalTickets, ...newTickets],
  };

  return {
    state: nextState,
    isParked: true,
    isLegal,
    remainingLegalSec,
    hudAlerts,
    newTickets,
  };
}
