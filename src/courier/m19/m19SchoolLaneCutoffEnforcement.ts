// FILE: src/courier/m19/m19SchoolLaneCutoffEnforcement.ts
export const M19_SCHOOL_AM_START_MIN = 440;
export const M19_SCHOOL_AM_END_MIN = 480;
export const M19_SCHOOL_PM_START_MIN = 940;
export const M19_SCHOOL_PM_END_MIN = 980;
export const M19_SCHOOL_SPEED_LIMIT_KMH = 30;
export const M19_SCHOOL_BAN_FINE_NTD = 2400;
export const M19_SCHOOL_SPEED_FINE_NTD = 1600;
export const M19_SCHOOL_SAFE_BONUS_NTD = 500;

export const M19_SCHOOL_PARCEL_POOL_CAP = 8;
export const M19_SCHOOL_CAMERA_LOG_CAP = 16;
export const M19_PARCEL_STATUS_PENDING = 0;
export const M19_PARCEL_STATUS_DELIVERED = 1;
export const M19_PARCEL_STATUS_INACTIVE = 255;

const BAN_CITATION_COOLDOWN_SEC = 5.0;
const SPEED_CAMERA_COOLDOWN_SEC = 3.0;
const GREEN_ZEBRA_YIELD_SPEED_KMH = 15;

export interface SchoolLaneState {
  seed: number;
  activeParcelCount: number;
  deliveredParcelCount: number;
  parcelStatus: Uint8Array;
  parcelWeightKg: Float32Array;
  cameraLogClockMin: Int32Array;
  cameraLogFineNtd: Int32Array;
  cameraLogWriteIdx: number;
  banActive: number;
  inBufferZone: number;
  onFootHandtruckActive: number;
  greenZebraYieldActive: number;
  greenZebraYieldCount: number;
  schoolBanViolationCount: number;
  schoolBanFalsePositiveCount: number;
  speedCameraViolationCount: number;
  safeBonusEarnedNtd: number;
  totalPenaltyNtd: number;
  banCooldownSec: number;
  speedCameraCooldownSec: number;
  cleanComplianceSec: number;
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

export function createSchoolLaneState(
  seed = 1902,
  parcelCount = 4,
): SchoolLaneState {
  const clampedCount = clamp(Math.floor(parcelCount), 1, M19_SCHOOL_PARCEL_POOL_CAP);
  const normalizedSeed = (seed | 0) === 0 ? 1902 : seed | 0;
  const rng = new Int32Array(1);
  rng[0] = normalizedSeed;

  const parcelStatus = new Uint8Array(M19_SCHOOL_PARCEL_POOL_CAP);
  const parcelWeightKg = new Float32Array(M19_SCHOOL_PARCEL_POOL_CAP);
  const cameraLogClockMin = new Int32Array(M19_SCHOOL_CAMERA_LOG_CAP);
  const cameraLogFineNtd = new Int32Array(M19_SCHOOL_CAMERA_LOG_CAP);

  for (let i = 0; i < M19_SCHOOL_PARCEL_POOL_CAP; i += 1) {
    if (i < clampedCount) {
      parcelStatus[i] = M19_PARCEL_STATUS_PENDING;
      parcelWeightKg[i] = 1.5 + nextSeededUnit(rng) * 10.5;
    } else {
      parcelStatus[i] = M19_PARCEL_STATUS_INACTIVE;
      parcelWeightKg[i] = 0;
    }
  }

  return {
    seed: normalizedSeed,
    activeParcelCount: clampedCount,
    deliveredParcelCount: 0,
    parcelStatus,
    parcelWeightKg,
    cameraLogClockMin,
    cameraLogFineNtd,
    cameraLogWriteIdx: 0,
    banActive: 0,
    inBufferZone: 1,
    onFootHandtruckActive: 0,
    greenZebraYieldActive: 0,
    greenZebraYieldCount: 0,
    schoolBanViolationCount: 0,
    schoolBanFalsePositiveCount: 0,
    speedCameraViolationCount: 0,
    safeBonusEarnedNtd: 0,
    totalPenaltyNtd: 0,
    banCooldownSec: 0,
    speedCameraCooldownSec: 0,
    cleanComplianceSec: 0,
    elapsedSec: 0,
  };
}

export function isSchoolLaneBanActive(clockMin: number): boolean {
  if (!Number.isFinite(clockMin)) {
    return false;
  }
  const inAmWindow =
    clockMin >= M19_SCHOOL_AM_START_MIN && clockMin < M19_SCHOOL_AM_END_MIN;
  const inPmWindow =
    clockMin >= M19_SCHOOL_PM_START_MIN && clockMin < M19_SCHOOL_PM_END_MIN;
  return inAmWindow || inPmWindow;
}

function recordCameraEvent(
  state: SchoolLaneState,
  clockMin: number,
  fineNtd: number,
): void {
  const slot = state.cameraLogWriteIdx % M19_SCHOOL_CAMERA_LOG_CAP;
  state.cameraLogClockMin[slot] = Math.floor(clockMin);
  state.cameraLogFineNtd[slot] = fineNtd;
  state.cameraLogWriteIdx += 1;
}

export function stepSchoolLaneEnforcement(
  state: SchoolLaneState,
  dtSec: number,
  clockMin: number,
  vehicleSpeedKmh: number,
  inBanZone: boolean,
  onFootHandtruck: boolean,
): number {
  if (dtSec <= 0 || !Number.isFinite(dtSec)) {
    return 0;
  }

  const safeSpeedKmh = Number.isFinite(vehicleSpeedKmh)
    ? Math.max(0, vehicleSpeedKmh)
    : 0;

  state.elapsedSec += dtSec;

  if (state.banCooldownSec > 0) {
    state.banCooldownSec = Math.max(0, state.banCooldownSec - dtSec);
  }
  if (state.speedCameraCooldownSec > 0) {
    state.speedCameraCooldownSec = Math.max(
      0,
      state.speedCameraCooldownSec - dtSec,
    );
  }

  const banNow = isSchoolLaneBanActive(clockMin);
  state.banActive = banNow ? 1 : 0;
  state.inBufferZone = inBanZone ? 0 : 1;
  state.onFootHandtruckActive = onFootHandtruck ? 1 : 0;

  // Green zebra (綠斑馬) pedestrian yield tracking inside the school lane.
  const yieldingNow =
    inBanZone && (onFootHandtruck || safeSpeedKmh <= GREEN_ZEBRA_YIELD_SPEED_KMH);
  if (yieldingNow && state.greenZebraYieldActive === 0) {
    state.greenZebraYieldCount += 1;
  }
  state.greenZebraYieldActive = yieldingNow ? 1 : 0;

  let penaltyNtd = 0;

  // Timed motor ban enforcement (on-foot 推車 hand-truck mode is strictly exempt).
  if (inBanZone && banNow && !onFootHandtruck) {
    if (state.banCooldownSec <= 0) {
      penaltyNtd += M19_SCHOOL_BAN_FINE_NTD;
      state.schoolBanViolationCount += 1;
      state.banCooldownSec = BAN_CITATION_COOLDOWN_SEC;
      recordCameraEvent(state, clockMin, M19_SCHOOL_BAN_FINE_NTD);
    }
  }

  // 30 km/h speed-calming camera applies to motor vehicles inside the school lane.
  if (
    inBanZone &&
    !onFootHandtruck &&
    safeSpeedKmh > M19_SCHOOL_SPEED_LIMIT_KMH
  ) {
    if (state.speedCameraCooldownSec <= 0) {
      penaltyNtd += M19_SCHOOL_SPEED_FINE_NTD;
      state.speedCameraViolationCount += 1;
      state.speedCameraCooldownSec = SPEED_CAMERA_COOLDOWN_SEC;
      recordCameraEvent(state, clockMin, M19_SCHOOL_SPEED_FINE_NTD);
    }
  }

  if (inBanZone && penaltyNtd === 0) {
    state.cleanComplianceSec += dtSec;
  }

  state.totalPenaltyNtd += penaltyNtd;
  return penaltyNtd;
}

export function completeGuardHouseHandtruckDrop(
  state: SchoolLaneState,
  parcelIndex: number,
  onFootHandtruck: boolean,
  clockMin: number,
): number {
  if (
    !Number.isInteger(parcelIndex) ||
    parcelIndex < 0 ||
    parcelIndex >= state.activeParcelCount
  ) {
    return 0;
  }
  if (state.parcelStatus[parcelIndex] !== M19_PARCEL_STATUS_PENDING) {
    return 0;
  }

  const banNow = isSchoolLaneBanActive(clockMin);
  if (banNow && !onFootHandtruck) {
    // Guard house (校門守衛室) refuses motorized drop during active 通學巷 ban.
    return 0;
  }

  state.parcelStatus[parcelIndex] = M19_PARCEL_STATUS_DELIVERED;
  state.deliveredParcelCount += 1;

  const isCleanRecord =
    state.schoolBanViolationCount === 0 && state.speedCameraViolationCount === 0;
  if (isCleanRecord && onFootHandtruck) {
    state.safeBonusEarnedNtd += M19_SCHOOL_SAFE_BONUS_NTD;
    return M19_SCHOOL_SAFE_BONUS_NTD;
  }

  return 0;
}
