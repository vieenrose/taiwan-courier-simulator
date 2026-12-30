// FILE: src/courier/m19/m19DaylilyMountainSwitchback.ts

/**
 * Sixty-Stone Mountain (六十石山, Fuli Township 富里鄉) seasonal golden daylily (金針花季)
 * one-way uphill/downhill switchback control, 11% grade brake-fade thermal accumulator,
 * and fresh daylily bud wilt temperature model.
 *
 * Pure TypeScript (strict: true, ES2022), zero engine/DOM/Node imports, zero-GC hot path.
 */

export const M19_DAYLILY_ONEWAY_START_MIN = 480; // 08:00
export const M19_DAYLILY_ONEWAY_END_MIN = 1020; // 17:00
export const M19_DAYLILY_CHECKPOINT_COUNT = 8;
export const M19_DAYLILY_WRONGWAY_FINE_NTD = 1800;
export const M19_DAYLILY_WILT_TEMP_C = 12;

export const M19_DAYLILY_BRAKE_MIN_C = 25;
export const M19_DAYLILY_BRAKE_MAX_C = 420;
export const M19_DAYLILY_BRAKE_FADE_C = 260;
export const M19_DAYLILY_BRAKE_CRITICAL_C = 350;

export const M19_DAYLILY_CRATE_MIN_C = 2;
export const M19_DAYLILY_CRATE_MAX_C = 45;
export const M19_DAYLILY_DESIGN_GRADE_PCT = 11;

export const DaylilyVehicleClass = {
  T0_SCOOTER_125CC: 0,
  T1_FLATBED: 1,
  T2A_DRYBOX: 2,
  T2B_REEFER: 3,
  BUS_PROHIBITED: 4,
} as const;

export type DaylilyVehicleClass =
  (typeof DaylilyVehicleClass)[keyof typeof DaylilyVehicleClass];

export const DAYLILY_HEADING_UPHILL = 1 as const;
export const DAYLILY_HEADING_STATIONARY = 0 as const;
export const DAYLILY_HEADING_DOWNHILL = -1 as const;
export type DaylilyHeadingDir = -1 | 0 | 1;

export const DAYLILY_ROUTE_ZHUTIAN_UPHILL = 0 as const;
export const DAYLILY_ROUTE_A_MEI_DONGLI_DOWNHILL = 1 as const;
export const DAYLILY_ROUTE_ZHUTIAN_DESCENT = 2 as const;
export type DaylilyRouteSegment = 0 | 1 | 2;

export const DAYLILY_EVENT_NONE = 0;
export const DAYLILY_EVENT_WRONG_WAY = 1 << 0;
export const DAYLILY_EVENT_BRAKE_FADE = 1 << 1;
export const DAYLILY_EVENT_BRAKE_CRITICAL = 1 << 2;
export const DAYLILY_EVENT_BUD_WILT = 1 << 3;
export const DAYLILY_EVENT_PROHIBITED_VEHICLE = 1 << 4;
export const DAYLILY_EVENT_ONEWAY_ACTIVE = 1 << 5;

export interface DaylilySwitchbackState {
  readonly checkpointPassMask: Uint8Array;
  readonly brakeTempC: Float32Array;
  readonly crateTempC: Float32Array;
  minuteOfDay: number;
  currentCheckpoint: number;
  routeSegment: DaylilyRouteSegment;
  wrongWayViolations: number;
  wrongWayFineTotalNtd: number;
  brakeFadeFactor: number;
  wiltAccumSec: number;
  wiltTriggered: boolean;
  lastEventMask: number;
}

export interface DaylilyCheckpointAccessResult {
  readonly allowed: boolean;
  readonly fineNtd: number;
  readonly reasonCode:
    | 'OK'
    | 'OK_SCOOTER_ZHUTIAN_TWOWAY'
    | 'OK_OUTSIDE_ONEWAY_WINDOW'
    | 'REJECT_BUS_PROHIBITED'
    | 'VIOLATION_WRONG_WAY'
    | 'INVALID_CHECKPOINT';
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function normalizeMinuteOfDay(minuteOfDay: number): number {
  const m = minuteOfDay % 1440;
  return m < 0 ? m + 1440 : m;
}

function isWithinOneWayWindow(minuteOfDay: number): boolean {
  return (
    minuteOfDay >= M19_DAYLILY_ONEWAY_START_MIN &&
    minuteOfDay <= M19_DAYLILY_ONEWAY_END_MIN
  );
}

function isWrongWayDuringWindow(
  vehicleClass: DaylilyVehicleClass,
  headingDir: DaylilyHeadingDir,
  routeSegment: DaylilyRouteSegment,
): boolean {
  if (headingDir === DAYLILY_HEADING_STATIONARY) {
    return false;
  }

  // Zhutian (竹田) corridor: uphill-only for 4-wheelers during 08:00-17:00;
  // motorcycles (T0_SCOOTER_125CC) are legally permitted two-way on Zhutian descent.
  if (
    routeSegment === DAYLILY_ROUTE_ZHUTIAN_UPHILL ||
    routeSegment === DAYLILY_ROUTE_ZHUTIAN_DESCENT
  ) {
    if (headingDir === DAYLILY_HEADING_DOWNHILL) {
      return vehicleClass !== DaylilyVehicleClass.T0_SCOOTER_125CC;
    }
    return false;
  }

  // A-Mei / Dongli (阿眉溪 / 東里) descent corridor: downhill-only during 08:00-17:00.
  if (routeSegment === DAYLILY_ROUTE_A_MEI_DONGLI_DOWNHILL) {
    return headingDir === DAYLILY_HEADING_UPHILL;
  }

  return false;
}

function getVehicleBrakeMassFactor(vehicleClass: DaylilyVehicleClass): number {
  switch (vehicleClass) {
    case DaylilyVehicleClass.T0_SCOOTER_125CC:
      return 0.45;
    case DaylilyVehicleClass.T1_FLATBED:
      return 1.0;
    case DaylilyVehicleClass.T2A_DRYBOX:
      return 1.35;
    case DaylilyVehicleClass.T2B_REEFER:
      return 1.5;
    case DaylilyVehicleClass.BUS_PROHIBITED:
      return 2.2;
  }
}

export function createDaylilySwitchbackState(
  initialMinuteOfDay: number = M19_DAYLILY_ONEWAY_START_MIN,
  initialBrakeTempC: number = 45,
  initialCrateTempC: number = 4,
  routeSegment: DaylilyRouteSegment = DAYLILY_ROUTE_ZHUTIAN_UPHILL,
): DaylilySwitchbackState {
  const checkpointPassMask = new Uint8Array(M19_DAYLILY_CHECKPOINT_COUNT);
  const brakeTempC = new Float32Array(M19_DAYLILY_CHECKPOINT_COUNT);
  const crateTempC = new Float32Array(M19_DAYLILY_CHECKPOINT_COUNT);

  const clampedBrake = clamp(
    initialBrakeTempC,
    M19_DAYLILY_BRAKE_MIN_C,
    M19_DAYLILY_BRAKE_MAX_C,
  );
  const clampedCrate = clamp(
    initialCrateTempC,
    M19_DAYLILY_CRATE_MIN_C,
    M19_DAYLILY_CRATE_MAX_C,
  );

  brakeTempC.fill(clampedBrake);
  crateTempC.fill(clampedCrate);

  return {
    checkpointPassMask,
    brakeTempC,
    crateTempC,
    minuteOfDay: normalizeMinuteOfDay(initialMinuteOfDay),
    currentCheckpoint: 0,
    routeSegment,
    wrongWayViolations: 0,
    wrongWayFineTotalNtd: 0,
    brakeFadeFactor:
      clampedBrake <= M19_DAYLILY_BRAKE_FADE_C
        ? 0
        : (clampedBrake - M19_DAYLILY_BRAKE_FADE_C) /
          (M19_DAYLILY_BRAKE_MAX_C - M19_DAYLILY_BRAKE_FADE_C),
    wiltAccumSec: 0,
    wiltTriggered: clampedCrate > M19_DAYLILY_WILT_TEMP_C,
    lastEventMask: DAYLILY_EVENT_NONE,
  };
}

export function evaluateDaylilyCheckpointAccess(
  checkpointIndex: number,
  minuteOfDay: number,
  vehicleClass: DaylilyVehicleClass,
  headingDir: DaylilyHeadingDir,
  routeSegment: DaylilyRouteSegment = DAYLILY_ROUTE_ZHUTIAN_UPHILL,
): DaylilyCheckpointAccessResult {
  if (
    !Number.isInteger(checkpointIndex) ||
    checkpointIndex < 0 ||
    checkpointIndex >= M19_DAYLILY_CHECKPOINT_COUNT
  ) {
    return {
      allowed: false,
      fineNtd: 0,
      reasonCode: 'INVALID_CHECKPOINT',
    };
  }

  if (vehicleClass === DaylilyVehicleClass.BUS_PROHIBITED) {
    return {
      allowed: false,
      fineNtd: 0,
      reasonCode: 'REJECT_BUS_PROHIBITED',
    };
  }

  const normalizedMin = normalizeMinuteOfDay(minuteOfDay);
  if (!isWithinOneWayWindow(normalizedMin)) {
    return {
      allowed: true,
      fineNtd: 0,
      reasonCode: 'OK_OUTSIDE_ONEWAY_WINDOW',
    };
  }

  if (
    vehicleClass === DaylilyVehicleClass.T0_SCOOTER_125CC &&
    headingDir === DAYLILY_HEADING_DOWNHILL &&
    (routeSegment === DAYLILY_ROUTE_ZHUTIAN_DESCENT ||
      routeSegment === DAYLILY_ROUTE_ZHUTIAN_UPHILL)
  ) {
    return {
      allowed: true,
      fineNtd: 0,
      reasonCode: 'OK_SCOOTER_ZHUTIAN_TWOWAY',
    };
  }

  if (isWrongWayDuringWindow(vehicleClass, headingDir, routeSegment)) {
    return {
      allowed: false,
      fineNtd: M19_DAYLILY_WRONGWAY_FINE_NTD,
      reasonCode: 'VIOLATION_WRONG_WAY',
    };
  }

  return {
    allowed: true,
    fineNtd: 0,
    reasonCode: 'OK',
  };
}

/**
 * Advances switchback brake-fade, fresh daylily bud wilt, and one-way enforcement state.
 * Zero-allocation hot path; returns a bitmask of DAYLILY_EVENT_* flags.
 */
export function stepDaylilySwitchback(
  state: DaylilySwitchbackState,
  dtSec: number,
  speedKmh: number,
  gradePct: number,
  ambientC: number,
  vehicleClass: DaylilyVehicleClass,
  headingDir: DaylilyHeadingDir,
): number {
  if (dtSec <= 0) {
    return DAYLILY_EVENT_NONE;
  }

  let events = DAYLILY_EVENT_NONE;
  const cp = clamp(
    state.currentCheckpoint | 0,
    0,
    M19_DAYLILY_CHECKPOINT_COUNT - 1,
  );
  const clampedSpeed = speedKmh > 0 ? speedKmh : 0;
  const inOneWay = isWithinOneWayWindow(state.minuteOfDay);

  if (inOneWay) {
    events |= DAYLILY_EVENT_ONEWAY_ACTIVE;
  }

  if (vehicleClass === DaylilyVehicleClass.BUS_PROHIBITED) {
    events |= DAYLILY_EVENT_PROHIBITED_VEHICLE;
  }

  if (inOneWay && isWrongWayDuringWindow(vehicleClass, headingDir, state.routeSegment)) {
    events |= DAYLILY_EVENT_WRONG_WAY;
    state.wrongWayViolations += 1;
    state.wrongWayFineTotalNtd += M19_DAYLILY_WRONGWAY_FINE_NTD;
  }

  // Brake thermal accumulator on 11% nominal switchback descent grade.
  const currentBrake = state.brakeTempC[0];
  let downhillGrade = 0;
  if (headingDir === DAYLILY_HEADING_DOWNHILL) {
    downhillGrade = gradePct < 0 ? -gradePct : gradePct;
  } else if (gradePct < 0) {
    downhillGrade = -gradePct;
  }

  const massFactor = getVehicleBrakeMassFactor(vehicleClass);
  const heatRateCPerSec =
    downhillGrade > 0 && clampedSpeed > 0
      ? (downhillGrade / M19_DAYLILY_DESIGN_GRADE_PCT) *
        (clampedSpeed / 25) *
        massFactor *
        7.5
      : 0;
  const coolingCoeff = 0.015 + 0.0008 * clampedSpeed;
  const coolRateCPerSec = (currentBrake - ambientC) * coolingCoeff;

  const nextBrake = clamp(
    currentBrake + (heatRateCPerSec - coolRateCPerSec) * dtSec,
    M19_DAYLILY_BRAKE_MIN_C,
    M19_DAYLILY_BRAKE_MAX_C,
  );

  state.brakeTempC[0] = nextBrake;
  state.brakeTempC[cp] = nextBrake;

  if (nextBrake >= M19_DAYLILY_BRAKE_FADE_C) {
    events |= DAYLILY_EVENT_BRAKE_FADE;
    state.brakeFadeFactor =
      (nextBrake - M19_DAYLILY_BRAKE_FADE_C) /
      (M19_DAYLILY_BRAKE_MAX_C - M19_DAYLILY_BRAKE_FADE_C);
  } else {
    state.brakeFadeFactor = 0;
  }

  if (nextBrake >= M19_DAYLILY_BRAKE_CRITICAL_C) {
    events |= DAYLILY_EVENT_BRAKE_CRITICAL;
  }

  // Fresh daylily bud crate thermal drift.
  const currentCrate = state.crateTempC[0];
  let crateRateCPerSec = 0;
  if (vehicleClass === DaylilyVehicleClass.T2B_REEFER) {
    const reeferPull = (4 - currentCrate) * 0.06;
    const ambientLeak = (ambientC - currentCrate) * 0.004;
    crateRateCPerSec = reeferPull + ambientLeak;
  } else if (vehicleClass === DaylilyVehicleClass.T2A_DRYBOX) {
    crateRateCPerSec = (ambientC - currentCrate) * 0.012;
  } else {
    crateRateCPerSec = (ambientC - currentCrate) * 0.035;
  }

  const nextCrate = clamp(
    currentCrate + crateRateCPerSec * dtSec,
    M19_DAYLILY_CRATE_MIN_C,
    M19_DAYLILY_CRATE_MAX_C,
  );

  state.crateTempC[0] = nextCrate;
  state.crateTempC[cp] = nextCrate;

  if (nextCrate > M19_DAYLILY_WILT_TEMP_C) {
    state.wiltAccumSec += dtSec;
    state.wiltTriggered = true;
    events |= DAYLILY_EVENT_BUD_WILT;
  }

  if (
    clampedSpeed > 0 &&
    (events & (DAYLILY_EVENT_WRONG_WAY | DAYLILY_EVENT_PROHIBITED_VEHICLE)) === 0
  ) {
    state.checkpointPassMask[cp] = 1;
  }

  state.minuteOfDay = normalizeMinuteOfDay(state.minuteOfDay + dtSec / 60);
  state.lastEventMask = events;

  return events;
}
