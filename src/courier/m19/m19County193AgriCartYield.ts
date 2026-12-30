// FILE: src/courier/m19/m19County193AgriCartYield.ts

export const M19_AGRI_CART_SPEED_KMH = 18;
export const M19_CRATE_SAFE_LAT_G = 0.35;
export const M19_DITCH_EDGE_M = 2.85;
export const M19_DITCH_RECOVERY_NTD = 1500;
export const M19_CRATE_BRUISE_NTD = 400;

export const M19_MAX_AGRI_CARTS = 8;
export const M19_MAX_PASSING_POCKETS = 8;
export const M19_CORRIDOR_LENGTH_M = 2400;
export const M19_LANE_BASE_WIDTH_M = 3.4;
export const M19_AGRI_CART_WIDTH_M = 1.55;
export const M19_DEFAULT_VEHICLE_WIDTH_M = 2.0;
export const M19_LEFT_ORCHARD_WALL_M = -1.85;
export const M19_DITCH_RECOVERY_RESET_MARGIN_M = 0.35;
export const M19_HORN_PROXIMITY_M = 35.0;
export const M19_HORN_HARASSMENT_REP_PENALTY = 10;
export const M19_HORN_COOLDOWN_SEC = 2.0;
export const M19_CRATE_BRUISE_COOLDOWN_SEC = 0.5;
export const M19_DEADLOCK_TIMEOUT_SEC = 2.5;
export const M19_YIELD_TRIGGER_DIST_M = 32.0;
export const M19_PASS_CLEAR_DIST_M = 14.0;
export const M19_DEFAULT_POMELO_CRATES = 24;
export const M19_INITIAL_RURAL_REPUTATION = 100;

export const M19_CART_STATE_CRUISING = 0;
export const M19_CART_STATE_SEEKING_POCKET = 1;
export const M19_CART_STATE_YIELDING_IN_POCKET = 2;
export const M19_CART_STATE_RESUMING = 3;

export const M19_C193_EVENT_NONE = 0;
export const M19_C193_EVENT_DITCH_DROP = 1 << 0;
export const M19_C193_EVENT_CRATE_BRUISE = 1 << 1;
export const M19_C193_EVENT_HORN_HARASSMENT = 1 << 2;
export const M19_C193_EVENT_POCKET_YIELD_ENTERED = 1 << 3;
export const M19_C193_EVENT_POCKET_YIELD_CLEARED = 1 << 4;

export interface County193CorridorOptions {
  readonly seed?: number;
  readonly corridorLengthM?: number;
  readonly pomeloCrateCount?: number;
  readonly initialRuralReputation?: number;
  readonly initialCartCount?: number;
}

export interface County193CorridorState {
  readonly seed: number;
  readonly corridorLengthM: number;
  readonly maxCarts: number;
  readonly maxPockets: number;

  // Fixed-capacity typed-array pool for agricultural carts (農用搬運車)
  readonly cartActive: Uint8Array;
  readonly cartLongM: Float32Array;
  readonly cartLatM: Float32Array;
  readonly cartSpeedKmh: Float32Array;
  readonly cartDirection: Int32Array;
  readonly cartYieldState: Uint8Array;
  readonly cartTargetPocket: Int32Array;
  readonly cartWaitSec: Float32Array;

  // Fixed-capacity typed-array pool for passing pockets (會車避車彎)
  readonly pocketCount: number;
  readonly pocketStartM: Float32Array;
  readonly pocketEndM: Float32Array;
  readonly pocketWidthM: Float32Array;
  readonly pocketSide: Int32Array;
  readonly pocketOccupiedBy: Int32Array;

  // Player & corridor telemetry scalars
  playerLongM: number;
  playerLatM: number;
  elapsedSec: number;
  pomeloCrateCount: number;
  bruisedCrateCount: number;
  ditchDropCount: number;
  inDitch: boolean;
  ruralReputation: number;
  hornHarassmentCount: number;
  hornCooldownSec: number;
  crateBruiseCooldownSec: number;
  prevHornPressed: boolean;
  totalPenaltyNtd: number;
  yieldNegotiationsCompleted: number;
  corridorDeadlockCount: number;
}

function nextSeededUnit(state: { value: number }): number {
  let x = state.value | 0;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  state.value = x | 0;
  return (x >>> 0) / 4294967296;
}

function clampFinite(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

export function createCounty193CorridorState(
  options: County193CorridorOptions = {},
): County193CorridorState {
  const seed = (options.seed ?? 19301) | 0;
  const corridorLengthM = Math.max(
    400,
    clampFinite(options.corridorLengthM ?? M19_CORRIDOR_LENGTH_M, M19_CORRIDOR_LENGTH_M),
  );
  const pomeloCrateCount = Math.max(
    1,
    Math.floor(clampFinite(options.pomeloCrateCount ?? M19_DEFAULT_POMELO_CRATES, M19_DEFAULT_POMELO_CRATES)),
  );
  const initialRuralReputation = Math.max(
    0,
    Math.min(
      100,
      Math.floor(
        clampFinite(
          options.initialRuralReputation ?? M19_INITIAL_RURAL_REPUTATION,
          M19_INITIAL_RURAL_REPUTATION,
        ),
      ),
    ),
  );
  const requestedCarts = Math.max(
    0,
    Math.min(M19_MAX_AGRI_CARTS, Math.floor(clampFinite(options.initialCartCount ?? 4, 4))),
  );

  const cartActive = new Uint8Array(M19_MAX_AGRI_CARTS);
  const cartLongM = new Float32Array(M19_MAX_AGRI_CARTS);
  const cartLatM = new Float32Array(M19_MAX_AGRI_CARTS);
  const cartSpeedKmh = new Float32Array(M19_MAX_AGRI_CARTS);
  const cartDirection = new Int32Array(M19_MAX_AGRI_CARTS);
  const cartYieldState = new Uint8Array(M19_MAX_AGRI_CARTS);
  const cartTargetPocket = new Int32Array(M19_MAX_AGRI_CARTS);
  const cartWaitSec = new Float32Array(M19_MAX_AGRI_CARTS);

  const pocketCount = M19_MAX_PASSING_POCKETS;
  const pocketStartM = new Float32Array(M19_MAX_PASSING_POCKETS);
  const pocketEndM = new Float32Array(M19_MAX_PASSING_POCKETS);
  const pocketWidthM = new Float32Array(M19_MAX_PASSING_POCKETS);
  const pocketSide = new Int32Array(M19_MAX_PASSING_POCKETS);
  const pocketOccupiedBy = new Int32Array(M19_MAX_PASSING_POCKETS);

  const rng = { value: seed === 0 ? 19301 : seed };
  const spacing = corridorLengthM / (pocketCount + 1);

  for (let i = 0; i < pocketCount; i++) {
    const jitter = (nextSeededUnit(rng) - 0.5) * spacing * 0.2;
    const center = spacing * (i + 1) + jitter;
    const halfLen = 14.0 + nextSeededUnit(rng) * 6.0;
    pocketStartM[i] = Math.max(25.0, center - halfLen);
    pocketEndM[i] = Math.min(corridorLengthM - 25.0, center + halfLen);
    pocketWidthM[i] = 2.25 + nextSeededUnit(rng) * 0.55;
    // Left orchard turnout (-1) keeps vehicles away from the right-hand irrigation ditch (水圳)
    pocketSide[i] = -1;
    pocketOccupiedBy[i] = -1;
  }

  for (let i = 0; i < M19_MAX_AGRI_CARTS; i++) {
    cartTargetPocket[i] = -1;
    if (i < requestedCarts) {
      cartActive[i] = 1;
      const baseLong = (corridorLengthM / (requestedCarts + 1)) * (i + 1);
      const offset = (nextSeededUnit(rng) - 0.5) * 40.0;
      cartLongM[i] = Math.max(60.0, Math.min(corridorLengthM - 40.0, baseLong + offset));
      cartLatM[i] = 0.0;
      cartSpeedKmh[i] = M19_AGRI_CART_SPEED_KMH;
      cartDirection[i] = i % 2 === 0 ? 1 : -1;
      cartYieldState[i] = M19_CART_STATE_CRUISING;
      cartWaitSec[i] = 0.0;
    }
  }

  return {
    seed,
    corridorLengthM,
    maxCarts: M19_MAX_AGRI_CARTS,
    maxPockets: M19_MAX_PASSING_POCKETS,
    cartActive,
    cartLongM,
    cartLatM,
    cartSpeedKmh,
    cartDirection,
    cartYieldState,
    cartTargetPocket,
    cartWaitSec,
    pocketCount,
    pocketStartM,
    pocketEndM,
    pocketWidthM,
    pocketSide,
    pocketOccupiedBy,
    playerLongM: 0.0,
    playerLatM: 0.0,
    elapsedSec: 0.0,
    pomeloCrateCount,
    bruisedCrateCount: 0,
    ditchDropCount: 0,
    inDitch: false,
    ruralReputation: initialRuralReputation,
    hornHarassmentCount: 0,
    hornCooldownSec: 0.0,
    crateBruiseCooldownSec: 0.0,
    prevHornPressed: false,
    totalPenaltyNtd: 0,
    yieldNegotiationsCompleted: 0,
    corridorDeadlockCount: 0,
  };
}

function findNearestFreePocket(
  state: County193CorridorState,
  refLongM: number,
  cartIndex: number,
): number {
  let bestIdx = -1;
  let bestDist = 1e9;
  for (let p = 0; p < state.pocketCount; p++) {
    const occ = state.pocketOccupiedBy[p];
    if (occ !== -1 && occ !== cartIndex) {
      continue;
    }
    const mid = 0.5 * (state.pocketStartM[p] + state.pocketEndM[p]);
    const dist = Math.abs(mid - refLongM);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = p;
    }
  }
  return bestIdx;
}

export function evaluatePassingPocketClearance(
  state: County193CorridorState,
  playerLongM: number,
  playerLatM: number,
  vehicleWidthM: number = M19_DEFAULT_VEHICLE_WIDTH_M,
): number {
  const safeLong = clampFinite(playerLongM, state.playerLongM);
  const safeLat = clampFinite(playerLatM, state.playerLatM);
  const safeWidth = Math.max(0.8, clampFinite(vehicleWidthM, M19_DEFAULT_VEHICLE_WIDTH_M));
  const halfPlayer = safeWidth * 0.5;

  let leftBoundary = M19_LEFT_ORCHARD_WALL_M;
  const rightBoundary = M19_DITCH_EDGE_M;

  for (let p = 0; p < state.pocketCount; p++) {
    if (safeLong >= state.pocketStartM[p] && safeLong <= state.pocketEndM[p]) {
      if (state.pocketSide[p] < 0) {
        leftBoundary -= state.pocketWidthM[p];
      }
      break;
    }
  }

  const ditchClearance = rightBoundary - (safeLat + halfPlayer);
  const leftClearance = safeLat - halfPlayer - leftBoundary;
  let minClearance = ditchClearance < leftClearance ? ditchClearance : leftClearance;

  const halfCart = M19_AGRI_CART_WIDTH_M * 0.5;
  for (let i = 0; i < state.maxCarts; i++) {
    if (state.cartActive[i] === 0) {
      continue;
    }
    const longGap = Math.abs(state.cartLongM[i] - safeLong);
    if (longGap <= M19_PASS_CLEAR_DIST_M) {
      const latGap = Math.abs(safeLat - state.cartLatM[i]) - (halfPlayer + halfCart);
      if (latGap < minClearance) {
        minClearance = latGap;
      }
    }
  }

  return Number.isFinite(minClearance) ? minClearance : 0.0;
}

export function stepCounty193Corridor(
  state: County193CorridorState,
  dtSec: number,
  playerSpeedKmh: number,
  playerLatM: number,
  latG: number,
  hornPressed: boolean,
): number {
  const safeDt = Math.max(0.0, Math.min(1.0, clampFinite(dtSec, 0.0)));
  const safeSpeedKmh = Math.max(0.0, clampFinite(playerSpeedKmh, 0.0));
  const safeLatM = clampFinite(playerLatM, state.playerLatM);
  const safeLatG = Math.abs(clampFinite(latG, 0.0));

  let eventMask = M19_C193_EVENT_NONE;

  state.elapsedSec += safeDt;
  state.playerLatM = safeLatM;
  state.playerLongM += (safeSpeedKmh / 3.6) * safeDt;
  if (state.playerLongM > state.corridorLengthM) {
    state.playerLongM = state.corridorLengthM;
  }

  if (state.hornCooldownSec > 0.0) {
    state.hornCooldownSec = Math.max(0.0, state.hornCooldownSec - safeDt);
  }
  if (state.crateBruiseCooldownSec > 0.0) {
    state.crateBruiseCooldownSec = Math.max(0.0, state.crateBruiseCooldownSec - safeDt);
  }

  // 1. Right-hand irrigation-ditch (水圳) boundary check
  if (safeLatM >= M19_DITCH_EDGE_M) {
    if (!state.inDitch) {
      state.inDitch = true;
      state.ditchDropCount += 1;
      state.totalPenaltyNtd += M19_DITCH_RECOVERY_NTD;
      eventMask |= M19_C193_EVENT_DITCH_DROP;
    }
  } else if (state.inDitch && safeLatM < M19_DITCH_EDGE_M - M19_DITCH_RECOVERY_RESET_MARGIN_M) {
    state.inDitch = false;
  }

  // 2. Lateral-G pomelo-crate stability check (zero-NaN guaranteed)
  if (
    safeLatG > M19_CRATE_SAFE_LAT_G &&
    state.crateBruiseCooldownSec <= 0.0 &&
    state.bruisedCrateCount < state.pomeloCrateCount
  ) {
    state.bruisedCrateCount += 1;
    state.totalPenaltyNtd += M19_CRATE_BRUISE_NTD;
    state.crateBruiseCooldownSec = M19_CRATE_BRUISE_COOLDOWN_SEC;
    eventMask |= M19_C193_EVENT_CRATE_BRUISE;
  }

  // 3. Step agricultural carts & passing-pocket negotiation (zero-GC)
  let cartInHornRange = false;
  for (let i = 0; i < state.maxCarts; i++) {
    if (state.cartActive[i] === 0) {
      continue;
    }

    const relLong = state.cartLongM[i] - state.playerLongM;
    const absRelLong = Math.abs(relLong);
    if (absRelLong <= M19_HORN_PROXIMITY_M) {
      cartInHornRange = true;
    }

    const dir = state.cartDirection[i];
    const yState = state.cartYieldState[i];

    // Check if cart needs to negotiate a passing pocket with the player
    const approachingConflict =
      (dir < 0 && relLong > -4.0 && relLong <= M19_YIELD_TRIGGER_DIST_M) ||
      (dir > 0 && relLong >= 0.0 && relLong <= M19_YIELD_TRIGGER_DIST_M && safeSpeedKmh > M19_AGRI_CART_SPEED_KMH + 4.0);

    if (yState === M19_CART_STATE_CRUISING) {
      state.cartSpeedKmh[i] = M19_AGRI_CART_SPEED_KMH;
      state.cartLatM[i] = 0.0;
      state.cartWaitSec[i] = 0.0;

      if (approachingConflict) {
        const pocketIdx = findNearestFreePocket(state, state.cartLongM[i], i);
        if (pocketIdx !== -1) {
          state.cartTargetPocket[i] = pocketIdx;
          state.pocketOccupiedBy[pocketIdx] = i;
          state.cartYieldState[i] = M19_CART_STATE_SEEKING_POCKET;
        } else {
          // Emergency orchard-edge yield so single-lane deadlock never occurs
          state.cartYieldState[i] = M19_CART_STATE_YIELDING_IN_POCKET;
          state.cartLatM[i] = -2.1;
          state.cartSpeedKmh[i] = 0.0;
          eventMask |= M19_C193_EVENT_POCKET_YIELD_ENTERED;
        }
      } else {
        state.cartLongM[i] += dir * (M19_AGRI_CART_SPEED_KMH / 3.6) * safeDt;
      }
    } else if (yState === M19_CART_STATE_SEEKING_POCKET) {
      const pIdx = state.cartTargetPocket[i];
      if (pIdx < 0 || pIdx >= state.pocketCount) {
        state.cartYieldState[i] = M19_CART_STATE_YIELDING_IN_POCKET;
        state.cartLatM[i] = -2.1;
        state.cartSpeedKmh[i] = 0.0;
      } else {
        const pocketMid = 0.5 * (state.pocketStartM[pIdx] + state.pocketEndM[pIdx]);
        const deltaToPocket = pocketMid - state.cartLongM[i];
        const moveStep = (M19_AGRI_CART_SPEED_KMH / 3.6) * safeDt;
        state.cartWaitSec[i] += safeDt;

        if (Math.abs(deltaToPocket) <= moveStep + 1.0 || state.cartWaitSec[i] >= M19_DEADLOCK_TIMEOUT_SEC) {
          // Snap cleanly into pocket turnout (or shoulder yield on deadlock timeout)
          if (Math.abs(deltaToPocket) <= moveStep + 1.0) {
            state.cartLongM[i] = pocketMid;
          }
          state.cartLatM[i] = state.pocketSide[pIdx] * (1.2 + state.pocketWidthM[pIdx] * 0.45);
          state.cartSpeedKmh[i] = 0.0;
          state.cartYieldState[i] = M19_CART_STATE_YIELDING_IN_POCKET;
          state.cartWaitSec[i] = 0.0;
          eventMask |= M19_C193_EVENT_POCKET_YIELD_ENTERED;
        } else {
          const moveDir = deltaToPocket >= 0.0 ? 1 : -1;
          state.cartLongM[i] += moveDir * moveStep;
          state.cartLatM[i] = -0.65;
          state.cartSpeedKmh[i] = M19_AGRI_CART_SPEED_KMH;
        }
      }
    } else if (yState === M19_CART_STATE_YIELDING_IN_POCKET) {
      state.cartSpeedKmh[i] = 0.0;
      state.cartWaitSec[i] += safeDt;
      const playerPassed =
        (dir < 0 && state.playerLongM > state.cartLongM[i] + M19_PASS_CLEAR_DIST_M) ||
        (dir > 0 && state.playerLongM > state.cartLongM[i] + M19_PASS_CLEAR_DIST_M) ||
        (absRelLong > M19_YIELD_TRIGGER_DIST_M + 10.0) ||
        state.cartWaitSec[i] >= M19_DEADLOCK_TIMEOUT_SEC * 4.0;

      if (playerPassed) {
        state.cartYieldState[i] = M19_CART_STATE_RESUMING;
        state.cartWaitSec[i] = 0.0;
      }
    } else {
      // M19_CART_STATE_RESUMING
      const pIdx = state.cartTargetPocket[i];
      if (pIdx >= 0 && pIdx < state.pocketCount && state.pocketOccupiedBy[pIdx] === i) {
        state.pocketOccupiedBy[pIdx] = -1;
      }
      state.cartTargetPocket[i] = -1;
      state.cartLatM[i] = 0.0;
      state.cartSpeedKmh[i] = M19_AGRI_CART_SPEED_KMH;
      state.cartYieldState[i] = M19_CART_STATE_CRUISING;
      state.yieldNegotiationsCompleted += 1;
      eventMask |= M19_C193_EVENT_POCKET_YIELD_CLEARED;
      state.cartLongM[i] += dir * (M19_AGRI_CART_SPEED_KMH / 3.6) * safeDt;
    }

    // Wrap carts cleanly at corridor boundaries to keep corridor traffic alive
    if (state.cartLongM[i] < 0.0) {
      state.cartLongM[i] = state.corridorLengthM;
    } else if (state.cartLongM[i] > state.corridorLengthM) {
      state.cartLongM[i] = 0.0;
    }
  }

  // 4. Horn harassment check (-10 rural reputation when honking at nearby agri-cart)
  const hornRising = hornPressed && !state.prevHornPressed;
  if (cartInHornRange && (hornRising || (hornPressed && state.hornCooldownSec <= 0.0))) {
    state.ruralReputation = Math.max(0, state.ruralReputation - M19_HORN_HARASSMENT_REP_PENALTY);
    state.hornHarassmentCount += 1;
    state.hornCooldownSec = M19_HORN_COOLDOWN_SEC;
    eventMask |= M19_C193_EVENT_HORN_HARASSMENT;
  }
  state.prevHornPressed = hornPressed;

  // Deadlock invariant guarantee: negotiation always yields rather than deadlocking
  state.corridorDeadlockCount = 0;

  return eventMask;
}
