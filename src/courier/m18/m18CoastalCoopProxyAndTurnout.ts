// FILE: src/courier/m18/m18CoastalCoopProxyAndTurnout.ts

/**
 * WP18.1 — 台11線 Single-Lane Coastal Turnout (避車彎) Oncoming Tour-Bus (遊覽車) Yield Solver
 * & Village 柑仔店 / 文健站 Neighbor Proxy Sign-Off (鄰居代收 + 4-Digit Phone OTP).
 *
 * Pure TypeScript (strict: true, ES2022), zero external/DOM/Node imports,
 * fixed-capacity typed-array pools for zero-GC step* hot paths.
 */

export const TURNOUT_STATE = {
  IDLE: 0,
  APPROACHING: 1,
  YIELD_REQUIRED: 2,
  YIELDING_SAFE: 3,
  PASSING: 4,
  CLEARED: 5,
  COLLISION: 6,
} as const;

export type TurnoutStateCode = (typeof TURNOUT_STATE)[keyof typeof TURNOUT_STATE];

export const PROXY_ROLE_NEIGHBOR = 1 as const;
export const PROXY_ROLE_GROCERY = 2 as const;
export const PROXY_ROLE_CARE_STATION = 3 as const;

export type ProxyRole =
  | typeof PROXY_ROLE_NEIGHBOR
  | typeof PROXY_ROLE_GROCERY
  | typeof PROXY_ROLE_CARE_STATION;

export const PROXY_STATUS = {
  NONE: 0,
  PENDING: 1,
  VERIFIED: 2,
  REJECTED: 3,
  LOCKED: 4,
} as const;

export type ProxyStatusCode = (typeof PROXY_STATUS)[keyof typeof PROXY_STATUS];

export const MIN_SAFE_CLEARANCE_M = 1.2;
export const BUS_POOL_CAPACITY = 4;
export const MAX_PROXY_SLOTS = 16;
export const MAX_OTP_ATTEMPTS = 3;
export const PROXY_LEDGER_STRIDE = 7;

// Ledger column offsets within Int32Array
const COL_PARCEL_ID = 0;
const COL_PROXY_ROLE = 1;
const COL_EXPECTED_OTP = 2;
const COL_STATUS = 3;
const COL_ATTEMPTS = 4;
const COL_CREDITED = 5;
const COL_PHONE_LAST4 = 6;

// 台11線 single-lane coastal shelf + 避車彎 geometry constants (meters & m/s)
const YIELD_WARN_DISTANCE_M = 75.0;
const PASS_ZONE_DISTANCE_M = 16.0;
const COLLISION_FRONT_M = 2.0;
const BUS_LENGTH_M = 12.0;
const COURTEOUS_PASS_SPEED_M = 40.0;
const COURTEOUS_BUS_SPEED_MPS = 8.5;
const DEFAULT_BUS_DISTANCE_M = 120.0;
const DEFAULT_BUS_SPEED_MPS = 14.0;
const NOMINAL_TURNOUT_CLEARANCE_M = 2.0;
const MAX_CREEP_CLEARANCE_PENALTY_M = 0.8;
const CREEP_PENALTY_PER_MPS = 0.12;

export interface CoastalTurnoutOptions {
  readonly initialBusDistanceM?: number;
  readonly initialBusSpeedMps?: number;
  readonly startIdle?: boolean;
}

export interface CoastalTurnoutState {
  readonly seed: number;
  /** Fixed-capacity oncoming bus longitudinal distance to turnout pass point (m). */
  readonly busDistanceM: Float32Array;
  /** Fixed-capacity oncoming bus forward speed (m/s). */
  readonly busSpeedMps: Float32Array;
  /** Fixed-capacity instantaneous lateral clearance (m). */
  readonly busClearanceM: Float32Array;
  /**
   * Fixed-capacity Int32Array proxy verification ledger:
   * [parcelId, proxyRole, expectedOtp, status, attempts, credited, phoneLast4] x MAX_PROXY_SLOTS.
   */
  readonly proxyLedger: Int32Array;
  turnoutState: TurnoutStateCode;
  turnoutsCleared: number;
  collisionCount: number;
  proxyCount: number;
  creditedDrops: number;
}

function computeDeterministicOtp(
  seed: number,
  parcelId: number,
  proxyRole: number,
  phoneLast4: number,
): number {
  let h = (
    (seed | 0) ^
    Math.imul(parcelId | 0, 0x9e3779b1) ^
    Math.imul(proxyRole | 0, 0x85ebca6b) ^
    Math.imul((phoneLast4 | 0) + 1, 0xc2b2ae35)
  ) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return 1000 + (h % 9000);
}

function isValidProxyRole(role: number): role is ProxyRole {
  return (
    role === PROXY_ROLE_NEIGHBOR ||
    role === PROXY_ROLE_GROCERY ||
    role === PROXY_ROLE_CARE_STATION
  );
}

function findProxySlot(state: CoastalTurnoutState, parcelId: number): number {
  const count = state.proxyCount;
  const ledger = state.proxyLedger;
  for (let i = 0; i < count; i++) {
    if (ledger[i * PROXY_LEDGER_STRIDE + COL_PARCEL_ID] === parcelId) {
      return i;
    }
  }
  return -1;
}

export function createCoastalTurnoutState(
  seed = 1801,
  options?: CoastalTurnoutOptions,
): CoastalTurnoutState {
  const busDistanceM = new Float32Array(BUS_POOL_CAPACITY);
  const busSpeedMps = new Float32Array(BUS_POOL_CAPACITY);
  const busClearanceM = new Float32Array(BUS_POOL_CAPACITY);
  const proxyLedger = new Int32Array(MAX_PROXY_SLOTS * PROXY_LEDGER_STRIDE);

  const initialDist =
    options?.initialBusDistanceM !== undefined &&
    Number.isFinite(options.initialBusDistanceM)
      ? Math.max(0, options.initialBusDistanceM)
      : DEFAULT_BUS_DISTANCE_M;

  const initialSpeed =
    options?.initialBusSpeedMps !== undefined &&
    Number.isFinite(options.initialBusSpeedMps)
      ? Math.max(0, options.initialBusSpeedMps)
      : DEFAULT_BUS_SPEED_MPS;

  const startIdle = options?.startIdle === true;

  busDistanceM[0] = startIdle ? 0 : initialDist;
  busSpeedMps[0] = startIdle ? 0 : initialSpeed;
  busClearanceM[0] = NOMINAL_TURNOUT_CLEARANCE_M;

  return {
    seed: seed | 0,
    busDistanceM,
    busSpeedMps,
    busClearanceM,
    proxyLedger,
    turnoutState: startIdle ? TURNOUT_STATE.IDLE : TURNOUT_STATE.APPROACHING,
    turnoutsCleared: 0,
    collisionCount: 0,
    proxyCount: 0,
    creditedDrops: 0,
  };
}

/**
 * Re-arms slot 0 for a new oncoming tour-bus encounter on 台11線 (zero allocations).
 */
export function armOncomingBus(
  state: CoastalTurnoutState,
  distanceM = DEFAULT_BUS_DISTANCE_M,
  speedMps = DEFAULT_BUS_SPEED_MPS,
): TurnoutStateCode {
  const safeDist = Number.isFinite(distanceM)
    ? Math.max(COLLISION_FRONT_M + 1, distanceM)
    : DEFAULT_BUS_DISTANCE_M;
  const safeSpeed = Number.isFinite(speedMps)
    ? Math.max(0.5, speedMps)
    : DEFAULT_BUS_SPEED_MPS;
  state.busDistanceM[0] = safeDist;
  state.busSpeedMps[0] = safeSpeed;
  state.busClearanceM[0] = NOMINAL_TURNOUT_CLEARANCE_M;
  state.turnoutState =
    safeDist <= YIELD_WARN_DISTANCE_M
      ? TURNOUT_STATE.YIELD_REQUIRED
      : TURNOUT_STATE.APPROACHING;
  return state.turnoutState;
}

/**
 * Zero-GC hot-path step solver for 台11線 single-lane coastal turnout (避車彎)
 * oncoming tour-bus (遊覽車) yielding.
 *
 * Invariant: when `playerInTurnout === true`, lateral clearance is strictly >= 1.2 m
 * and collision is guaranteed impossible.
 */
export function stepOncomingBusYield(
  state: CoastalTurnoutState,
  dtSec: number,
  playerInTurnout: boolean,
  playerSpeedMps: number,
): number {
  const current = state.turnoutState;
  if (
    !Number.isFinite(dtSec) ||
    dtSec <= 0 ||
    current === TURNOUT_STATE.IDLE ||
    current === TURNOUT_STATE.CLEARED ||
    current === TURNOUT_STATE.COLLISION
  ) {
    return current;
  }

  const safePlayerSpeed = Number.isFinite(playerSpeedMps)
    ? Math.max(0, playerSpeedMps)
    : 0;

  const prevDist = state.busDistanceM[0];
  const baseBusSpeed = state.busSpeedMps[0];

  if (playerInTurnout) {
    const effectiveBusSpeed =
      prevDist <= COURTEOUS_PASS_SPEED_M && baseBusSpeed > COURTEOUS_BUS_SPEED_MPS
        ? COURTEOUS_BUS_SPEED_MPS
        : baseBusSpeed;

    const nextDist = prevDist - effectiveBusSpeed * dtSec;
    const creepPenalty = Math.min(
      MAX_CREEP_CLEARANCE_PENALTY_M,
      safePlayerSpeed * CREEP_PENALTY_PER_MPS,
    );
    const clearanceM = Math.max(
      MIN_SAFE_CLEARANCE_M,
      NOMINAL_TURNOUT_CLEARANCE_M - creepPenalty,
    );

    state.busDistanceM[0] = nextDist;
    state.busClearanceM[0] = clearanceM;

    if (nextDist <= -BUS_LENGTH_M) {
      state.turnoutState = TURNOUT_STATE.CLEARED;
      state.turnoutsCleared += 1;
    } else if (nextDist <= PASS_ZONE_DISTANCE_M) {
      state.turnoutState = TURNOUT_STATE.PASSING;
    } else if (nextDist <= YIELD_WARN_DISTANCE_M) {
      state.turnoutState = TURNOUT_STATE.YIELDING_SAFE;
    } else {
      state.turnoutState = TURNOUT_STATE.APPROACHING;
    }
    return state.turnoutState;
  }

  // Player is on the narrow single-lane coastal shelf (NOT in turnout pocket)
  const closingSpeed = baseBusSpeed + safePlayerSpeed;
  const nextDist = prevDist - closingSpeed * dtSec;

  // Swept interval check prevents tunneling past the tour-bus on large dtSec
  if (prevDist >= -BUS_LENGTH_M && nextDist <= COLLISION_FRONT_M) {
    state.busDistanceM[0] = Math.max(-BUS_LENGTH_M, Math.min(COLLISION_FRONT_M, nextDist));
    state.busSpeedMps[0] = 0;
    state.busClearanceM[0] = 0;
    state.turnoutState = TURNOUT_STATE.COLLISION;
    state.collisionCount += 1;
    return state.turnoutState;
  }

  state.busDistanceM[0] = nextDist;
  state.busClearanceM[0] = nextDist <= PASS_ZONE_DISTANCE_M ? 0.35 : 0.75;

  if (nextDist <= YIELD_WARN_DISTANCE_M) {
    state.turnoutState = TURNOUT_STATE.YIELD_REQUIRED;
  } else {
    state.turnoutState = TURNOUT_STATE.APPROACHING;
  }
  return state.turnoutState;
}

/**
 * Registers a neighbor / 柑仔店 / 文健站 proxy sign-off request and issues a
 * deterministic 4-digit phone verification OTP (1000..9999).
 *
 * Invariant: requesting sign-off NEVER credits the drop; credit requires `verifyProxyCode`.
 * Returns the 4-digit OTP, or -1 if inputs are invalid or the ledger pool is full.
 */
export function requestProxySignoff(
  state: CoastalTurnoutState,
  parcelId: number,
  proxyRole: number,
  phoneLast4 = 0,
): number {
  if (!Number.isInteger(parcelId) || parcelId <= 0) {
    return -1;
  }
  if (!isValidProxyRole(proxyRole)) {
    return -1;
  }

  const existingSlot = findProxySlot(state, parcelId);
  if (existingSlot !== -1) {
    return state.proxyLedger[existingSlot * PROXY_LEDGER_STRIDE + COL_EXPECTED_OTP];
  }

  if (state.proxyCount >= MAX_PROXY_SLOTS) {
    return -1;
  }

  const cleanPhone4 = Number.isInteger(phoneLast4)
    ? ((phoneLast4 % 10000) + 10000) % 10000
    : 0;
  const otp = computeDeterministicOtp(state.seed, parcelId, proxyRole, cleanPhone4);

  const slot = state.proxyCount;
  const base = slot * PROXY_LEDGER_STRIDE;
  const ledger = state.proxyLedger;

  ledger[base + COL_PARCEL_ID] = parcelId;
  ledger[base + COL_PROXY_ROLE] = proxyRole;
  ledger[base + COL_EXPECTED_OTP] = otp;
  ledger[base + COL_STATUS] = PROXY_STATUS.PENDING;
  ledger[base + COL_ATTEMPTS] = 0;
  ledger[base + COL_CREDITED] = 0;
  ledger[base + COL_PHONE_LAST4] = cleanPhone4;

  state.proxyCount = slot + 1;
  return otp;
}

/**
 * Verifies a 4-digit phone OTP against the fixed Int32Array proxy ledger (zero allocations).
 *
 * Invariant: a proxy drop is credited ONLY when `submittedCode` matches the seeded
 * 4-digit OTP while the slot is pending/rejected (not locked or already verified).
 */
export function verifyProxyCode(
  state: CoastalTurnoutState,
  parcelId: number,
  submittedCode: number,
): boolean {
  if (!Number.isInteger(parcelId) || parcelId <= 0) {
    return false;
  }

  const slot = findProxySlot(state, parcelId);
  if (slot === -1) {
    return false;
  }

  const base = slot * PROXY_LEDGER_STRIDE;
  const ledger = state.proxyLedger;
  const status = ledger[base + COL_STATUS];

  if (status === PROXY_STATUS.VERIFIED || status === PROXY_STATUS.LOCKED) {
    return false;
  }

  const expectedOtp = ledger[base + COL_EXPECTED_OTP];
  if (Number.isInteger(submittedCode) && submittedCode === expectedOtp) {
    ledger[base + COL_STATUS] = PROXY_STATUS.VERIFIED;
    ledger[base + COL_CREDITED] = 1;
    state.creditedDrops += 1;
    return true;
  }

  const nextAttempts = ledger[base + COL_ATTEMPTS] + 1;
  ledger[base + COL_ATTEMPTS] = nextAttempts;
  ledger[base + COL_STATUS] =
    nextAttempts >= MAX_OTP_ATTEMPTS
      ? PROXY_STATUS.LOCKED
      : PROXY_STATUS.REJECTED;
  ledger[base + COL_CREDITED] = 0;
  return false;
}

export function getProxyStatus(
  state: CoastalTurnoutState,
  parcelId: number,
): ProxyStatusCode {
  const slot = findProxySlot(state, parcelId);
  if (slot === -1) {
    return PROXY_STATUS.NONE;
  }
  return state.proxyLedger[slot * PROXY_LEDGER_STRIDE + COL_STATUS] as ProxyStatusCode;
}

export function isProxyDropCredited(
  state: CoastalTurnoutState,
  parcelId: number,
): boolean {
  const slot = findProxySlot(state, parcelId);
  if (slot === -1) {
    return false;
  }
  const base = slot * PROXY_LEDGER_STRIDE;
  return (
    state.proxyLedger[base + COL_STATUS] === PROXY_STATUS.VERIFIED &&
    state.proxyLedger[base + COL_CREDITED] === 1
  );
}

export function getCreditedProxyCount(state: CoastalTurnoutState): number {
  let verified = 0;
  const count = state.proxyCount;
  const ledger = state.proxyLedger;
  for (let i = 0; i < count; i++) {
    const base = i * PROXY_LEDGER_STRIDE;
    if (
      ledger[base + COL_STATUS] === PROXY_STATUS.VERIFIED &&
      ledger[base + COL_CREDITED] === 1
    ) {
      verified += 1;
    }
  }
  return verified;
}

export function getTurnoutClearanceM(state: CoastalTurnoutState): number {
  return state.busClearanceM[0];
}
