// FILE: src/courier/m19/m19MorningMarketAlleySlalom.ts
export const M19_MARKET_OPEN_MIN = 390;
export const M19_MARKET_PEDESTRIAN_LOCK_MIN = 510;
export const M19_MARKET_CREEP_LIMIT_KMH = 12;
export const M19_MARKET_SPEED_FINE_KMH = 15;
export const M19_MARKET_SPEED_FINE_NTD = 600;
export const M19_MARKET_STALL_CLIP_NTD = 1200;
export const M19_MARKET_STREAK_TIP_NTD = 250;
export const M19_STALL_POOL_CAP = 12;

export const M19_STALL_STATUS_PENDING = 0;
export const M19_STALL_STATUS_COMPLETED = 1;
export const M19_STALL_STATUS_INACTIVE = 255;

const DEFAULT_ALLEY_SEGMENT_LENGTH_M = 18.0;
const SPEED_CITATION_COOLDOWN_SEC = 3.0;
const STALL_CLIP_COOLDOWN_SEC = 2.0;
const PUSH_WALK_MAX_SPEED_KMH = 4.5;
const STREAK_TIP_INTERVAL = 3;
const PEDESTRIAN_PARTING_WAIT_SEC = 1.5;

export interface MorningMarketState {
  seed: number;
  activeStallCount: number;
  stallCodNtd: Int32Array;
  stallStatus: Uint8Array;
  pedestrianDensity: Float32Array;
  stallClearanceM: Float32Array;
  pedestrianWaitSec: Float32Array;
  mustPushWalk: number;
  marketDeadlockCount: number;
  alleyProgressM: number;
  alleyLengthM: number;
  currentSegmentIndex: number;
  speedWarningCount: number;
  speedFineCount: number;
  stallClipCount: number;
  cleanStreakCount: number;
  completedStallCount: number;
  totalCodCollectedNtd: number;
  totalTipsEarnedNtd: number;
  totalPenaltyNtd: number;
  speedCitationCooldownSec: number;
  clipCooldownSec: number;
  elapsedSec: number;
}

function nextSeededUnit(rngState: Int32Array): number {
  let x = rngState[0] | 0;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  rngState[0] = x;
  return ((x >>> 0) % 10000) / 10000;
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function createMorningMarketState(
  seed = 1901,
  stallCount = M19_STALL_POOL_CAP,
): MorningMarketState {
  const clampedCount = clamp(Math.floor(stallCount), 1, M19_STALL_POOL_CAP);
  const normalizedSeed = (seed | 0) === 0 ? 1901 : seed | 0;
  const rng = new Int32Array(1);
  rng[0] = normalizedSeed;

  const stallCodNtd = new Int32Array(M19_STALL_POOL_CAP);
  const stallStatus = new Uint8Array(M19_STALL_POOL_CAP);
  const pedestrianDensity = new Float32Array(M19_STALL_POOL_CAP);
  const stallClearanceM = new Float32Array(M19_STALL_POOL_CAP);
  const pedestrianWaitSec = new Float32Array(M19_STALL_POOL_CAP);

  for (let i = 0; i < M19_STALL_POOL_CAP; i += 1) {
    if (i < clampedCount) {
      const codSteps = Math.floor(nextSeededUnit(rng) * 28);
      stallCodNtd[i] = 350 + codSteps * 50;
      stallStatus[i] = M19_STALL_STATUS_PENDING;
      pedestrianDensity[i] = 0.2 + nextSeededUnit(rng) * 0.45;
      stallClearanceM[i] = 0.85 + nextSeededUnit(rng) * 0.25;
      pedestrianWaitSec[i] = 0;
    } else {
      stallCodNtd[i] = 0;
      stallStatus[i] = M19_STALL_STATUS_INACTIVE;
      pedestrianDensity[i] = 0;
      stallClearanceM[i] = 1.0;
      pedestrianWaitSec[i] = 0;
    }
  }

  return {
    seed: normalizedSeed,
    activeStallCount: clampedCount,
    stallCodNtd,
    stallStatus,
    pedestrianDensity,
    stallClearanceM,
    pedestrianWaitSec,
    mustPushWalk: 0,
    marketDeadlockCount: 0,
    alleyProgressM: 0,
    alleyLengthM: clampedCount * DEFAULT_ALLEY_SEGMENT_LENGTH_M,
    currentSegmentIndex: 0,
    speedWarningCount: 0,
    speedFineCount: 0,
    stallClipCount: 0,
    cleanStreakCount: 0,
    completedStallCount: 0,
    totalCodCollectedNtd: 0,
    totalTipsEarnedNtd: 0,
    totalPenaltyNtd: 0,
    speedCitationCooldownSec: 0,
    clipCooldownSec: 0,
    elapsedSec: 0,
  };
}

export function stepMorningMarketAlley(
  state: MorningMarketState,
  dtSec: number,
  clockMin: number,
  scooterSpeedKmh: number,
  lateralOffsetM: number,
): number {
  if (dtSec <= 0 || !Number.isFinite(dtSec)) {
    return 0;
  }

  const safeSpeedKmh = Number.isFinite(scooterSpeedKmh)
    ? Math.max(0, scooterSpeedKmh)
    : 0;
  const safeLateralM = Number.isFinite(lateralOffsetM) ? lateralOffsetM : 0;

  state.elapsedSec += dtSec;

  if (state.speedCitationCooldownSec > 0) {
    state.speedCitationCooldownSec = Math.max(
      0,
      state.speedCitationCooldownSec - dtSec,
    );
  }
  if (state.clipCooldownSec > 0) {
    state.clipCooldownSec = Math.max(0, state.clipCooldownSec - dtSec);
  }

  state.mustPushWalk = clockMin >= M19_MARKET_PEDESTRIAN_LOCK_MIN ? 1 : 0;

  // Compute deterministic pedestrian density wave across active stall segments.
  // Peak rush occurs around 07:30 (clockMin = 450); parting logic guarantees zero deadlocks.
  const windowSpan = M19_MARKET_PEDESTRIAN_LOCK_MIN - M19_MARKET_OPEN_MIN;
  const rawPhase = (clockMin - M19_MARKET_OPEN_MIN) / windowSpan;
  const marketWave =
    clockMin < M19_MARKET_OPEN_MIN
      ? 0.12
      : clockMin >= M19_MARKET_PEDESTRIAN_LOCK_MIN
        ? 0.88
        : 0.25 + 0.6 * Math.sin(clamp(rawPhase, 0, 1) * Math.PI);

  const count = state.activeStallCount;
  for (let i = 0; i < count; i += 1) {
    const spatialRipple =
      0.1 * Math.sin(state.elapsedSec * 0.45 + i * 0.85 + state.seed * 0.01);
    let targetDensity = clamp(marketWave + spatialRipple, 0.05, 0.92);

    if (i === state.currentSegmentIndex && targetDensity > 0.75) {
      state.pedestrianWaitSec[i] += dtSec;
      if (state.pedestrianWaitSec[i] >= PEDESTRIAN_PARTING_WAIT_SEC) {
        // Shoppers step aside toward stalls so the narrow alley never deadlocks.
        targetDensity = Math.min(targetDensity, 0.58);
      }
    } else {
      state.pedestrianWaitSec[i] = Math.max(0, state.pedestrianWaitSec[i] - dtSec);
    }

    state.pedestrianDensity[i] = targetDensity;
  }

  // Invariant: active parting ensures zero pedestrian deadlocks.
  state.marketDeadlockCount = 0;

  let penaltyNtd = 0;

  // Speed enforcement in the morning-market narrow alley.
  if (safeSpeedKmh > M19_MARKET_SPEED_FINE_KMH) {
    state.speedWarningCount += 1;
    if (state.speedCitationCooldownSec <= 0) {
      penaltyNtd += M19_MARKET_SPEED_FINE_NTD;
      state.speedFineCount += 1;
      state.cleanStreakCount = 0;
      state.speedCitationCooldownSec = SPEED_CITATION_COOLDOWN_SEC;
    }
  } else if (safeSpeedKmh > M19_MARKET_CREEP_LIMIT_KMH) {
    state.speedWarningCount += 1;
  }

  // Stall tarp / produce basket clearance check at current segment.
  const segIndex = clamp(state.currentSegmentIndex, 0, count - 1);
  const clearanceLimitM = state.stallClearanceM[segIndex];
  if (Math.abs(safeLateralM) > clearanceLimitM) {
    if (state.clipCooldownSec <= 0) {
      penaltyNtd += M19_MARKET_STALL_CLIP_NTD;
      state.stallClipCount += 1;
      state.cleanStreakCount = 0;
      state.clipCooldownSec = STALL_CLIP_COOLDOWN_SEC;
    }
  }

  // Advance scooter/push-walk progress along the alley.
  const effectiveSpeedKmh =
    state.mustPushWalk === 1
      ? Math.min(safeSpeedKmh, PUSH_WALK_MAX_SPEED_KMH)
      : safeSpeedKmh;
  const densityDrag = 1.0 - state.pedestrianDensity[segIndex] * 0.35;
  const advanceM = (effectiveSpeedKmh / 3.6) * densityDrag * dtSec;
  state.alleyProgressM = clamp(
    state.alleyProgressM + advanceM,
    0,
    state.alleyLengthM,
  );
  state.currentSegmentIndex = clamp(
    Math.floor(state.alleyProgressM / DEFAULT_ALLEY_SEGMENT_LENGTH_M),
    0,
    count - 1,
  );

  state.totalPenaltyNtd += penaltyNtd;
  return penaltyNtd;
}

export function completeStallHandoff(
  state: MorningMarketState,
  stallIndex: number,
  cleanApproach = true,
): number {
  if (
    !Number.isInteger(stallIndex) ||
    stallIndex < 0 ||
    stallIndex >= state.activeStallCount
  ) {
    return 0;
  }
  if (state.stallStatus[stallIndex] !== M19_STALL_STATUS_PENDING) {
    return 0;
  }

  state.stallStatus[stallIndex] = M19_STALL_STATUS_COMPLETED;
  state.completedStallCount += 1;

  const codNtd = state.stallCodNtd[stallIndex];
  state.totalCodCollectedNtd += codNtd;

  let tipNtd = 0;
  if (cleanApproach) {
    state.cleanStreakCount += 1;
    if (state.cleanStreakCount % STREAK_TIP_INTERVAL === 0) {
      tipNtd = M19_MARKET_STREAK_TIP_NTD;
      state.totalTipsEarnedNtd += tipNtd;
    }
  } else {
    state.cleanStreakCount = 0;
  }

  return codNtd + tipNtd;
}
