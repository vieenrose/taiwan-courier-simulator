// FILE: src/courier/m17/m17RivalCourierScooterAi.ts

export const MAX_RIVALS = 8;

export const RIVAL_BRAND_PACIFIC = 0 as const;
export const RIVAL_BRAND_HUADONG = 1 as const;
export type RivalBrandCode = typeof RIVAL_BRAND_PACIFIC | typeof RIVAL_BRAND_HUADONG;

export const RIVAL_BRAND_NAMES_ZH: readonly [string, string] = [
  "太平洋快送",
  "花東急便",
];

export const RIVAL_MODE_CRUISE = 0 as const;
export const RIVAL_MODE_CURB_APPROACH = 1 as const;
export const RIVAL_MODE_CURB_DISMOUNT = 2 as const;
export const RIVAL_MODE_TWO_STAGE_APPROACH = 3 as const;
export const RIVAL_MODE_TWO_STAGE_WAIT = 4 as const;
export const RIVAL_MODE_TWO_STAGE_RELEASE = 5 as const;
export const RIVAL_MODE_YIELD_PLAYER_BAY = 6 as const;
export type RivalModeCode =
  | typeof RIVAL_MODE_CRUISE
  | typeof RIVAL_MODE_CURB_APPROACH
  | typeof RIVAL_MODE_CURB_DISMOUNT
  | typeof RIVAL_MODE_TWO_STAGE_APPROACH
  | typeof RIVAL_MODE_TWO_STAGE_WAIT
  | typeof RIVAL_MODE_TWO_STAGE_RELEASE
  | typeof RIVAL_MODE_YIELD_PLAYER_BAY;

export const RIVAL_MODE_LABELS_ZH: readonly [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
] = [
  "巡航配送中",
  "靠邊停靠騎樓路緣",
  "立中柱下車投遞",
  "進入兩段式左轉待轉區",
  "待轉區停等綠燈",
  "待轉區直行放行",
  "禮讓玩家裝卸車格",
];

export const MAX_CRUISE_SPEED_MPS = 12.5;
export const CURB_APPROACH_SPEED_MPS = 4.0;
export const MAX_ACCEL_MPS2 = 2.8;
export const MAX_DECEL_MPS2 = 5.2;
export const CURB_LEGAL_LATERAL_OFFSET_M = 1.65;
export const CURB_MAX_LEGAL_OFFSET_M = 1.85;
export const MIN_HEADWAY_SEC = 1.6;
export const MIN_STANDSTILL_GAP_M = 2.8;
export const SCOOTER_LENGTH_M = 1.9;
export const PLAYER_BAY_SAFETY_MARGIN_M = 1.2;
export const TWO_STAGE_SIGNAL_PERIOD_SEC = 20.0;
export const TWO_STAGE_MIN_WAIT_SEC = 0.5;
export const CENTER_STAND_DWELL_SEC = 6.0;
export const DEFAULT_RIVAL_SEED = 0x17082026;
export const MAX_RIVAL_DT_SEC = 1.0;

export interface RivalSpawnSpec {
  readonly brand: RivalBrandCode;
  readonly laneId: number;
  readonly x: number;
  readonly z: number;
  readonly headingRad: number;
  readonly desiredSpeedMps: number;
}

export interface RivalPlayerState {
  x: number;
  z: number;
  headingRad: number;
  speedMps: number;
  bayActive: boolean;
  bayX: number;
  bayZ: number;
  bayRadiusM: number;
}

export interface RivalStepSummary {
  tick: number;
  simTimeSec: number;
  activeCount: number;
  curbDismountCount: number;
  twoStageWaitCount: number;
  yieldingCount: number;
  totalCurbStopsCompleted: number;
  totalTwoStageTurnsCompleted: number;
  minInterRivalGapM: number;
  minPlayerBayClearanceM: number;
  playerBayCollisionCount: number;
  arcadeIntrusionCount: number;
  signalPhaseEwGreen: boolean;
}

function clampFinite(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  if (value < min) {
    return min;
  }
  if (value > max) {
    return max;
  }
  return value;
}

function normalizeAngle(rad: number): number {
  if (!Number.isFinite(rad)) {
    return 0;
  }
  let a = rad % (Math.PI * 2);
  if (a > Math.PI) {
    a -= Math.PI * 2;
  } else if (a < -Math.PI) {
    a += Math.PI * 2;
  }
  return a;
}

function nextXorshift32(state: number): number {
  let x = state >>> 0;
  if (x === 0) {
    x = 0x6d2b79f5;
  }
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  return x >>> 0;
}

export class RivalCourierScooterAi {
  public readonly active = new Uint8Array(MAX_RIVALS);
  public readonly brand = new Uint8Array(MAX_RIVALS);
  public readonly mode = new Uint8Array(MAX_RIVALS);
  public readonly laneId = new Uint8Array(MAX_RIVALS);
  public readonly posX = new Float64Array(MAX_RIVALS);
  public readonly posZ = new Float64Array(MAX_RIVALS);
  public readonly headingRad = new Float64Array(MAX_RIVALS);
  public readonly targetHeadingRad = new Float64Array(MAX_RIVALS);
  public readonly speedMps = new Float32Array(MAX_RIVALS);
  public readonly desiredSpeedMps = new Float32Array(MAX_RIVALS);
  public readonly lateralOffsetM = new Float32Array(MAX_RIVALS);
  public readonly centerStandDown = new Uint8Array(MAX_RIVALS);
  public readonly riderDismounted = new Uint8Array(MAX_RIVALS);
  public readonly dwellRemainingSec = new Float32Array(MAX_RIVALS);
  public readonly curbStopTargetX = new Float64Array(MAX_RIVALS);
  public readonly curbStopTargetZ = new Float64Array(MAX_RIVALS);
  public readonly hasCurbStopTarget = new Uint8Array(MAX_RIVALS);
  public readonly curbStopsCompleted = new Uint32Array(MAX_RIVALS);
  public readonly twoStageBoxX = new Float64Array(MAX_RIVALS);
  public readonly twoStageBoxZ = new Float64Array(MAX_RIVALS);
  public readonly hasTwoStageTarget = new Uint8Array(MAX_RIVALS);
  public readonly twoStageWaitElapsedSec = new Float32Array(MAX_RIVALS);
  public readonly twoStageTurnsCompleted = new Uint32Array(MAX_RIVALS);
  public readonly yieldCount = new Uint32Array(MAX_RIVALS);

  private seed: number;
  private rngState: number;
  private simTimeSec: number;
  private lastTick: number;
  private playerBayCollisionCount: number;
  private arcadeIntrusionCount: number;

  private readonly summary: RivalStepSummary;

  public constructor(seed: number = DEFAULT_RIVAL_SEED) {
    this.seed = Number.isFinite(seed) ? seed >>> 0 : DEFAULT_RIVAL_SEED;
    this.rngState = this.seed;
    this.simTimeSec = 0;
    this.lastTick = 0;
    this.playerBayCollisionCount = 0;
    this.arcadeIntrusionCount = 0;

    this.summary = {
      tick: 0,
      simTimeSec: 0,
      activeCount: 0,
      curbDismountCount: 0,
      twoStageWaitCount: 0,
      yieldingCount: 0,
      totalCurbStopsCompleted: 0,
      totalTwoStageTurnsCompleted: 0,
      minInterRivalGapM: Number.POSITIVE_INFINITY,
      minPlayerBayClearanceM: Number.POSITIVE_INFINITY,
      playerBayCollisionCount: 0,
      arcadeIntrusionCount: 0,
      signalPhaseEwGreen: false,
    };

    this.reset(this.seed);
  }

  public reset(seed: number = this.seed): void {
    this.seed = Number.isFinite(seed) ? seed >>> 0 : DEFAULT_RIVAL_SEED;
    this.rngState = nextXorshift32(this.seed);
    this.simTimeSec = 0;
    this.lastTick = 0;
    this.playerBayCollisionCount = 0;
    this.arcadeIntrusionCount = 0;

    this.active.fill(0);
    this.brand.fill(0);
    this.mode.fill(RIVAL_MODE_CRUISE);
    this.laneId.fill(0);
    this.posX.fill(0);
    this.posZ.fill(0);
    this.headingRad.fill(0);
    this.targetHeadingRad.fill(0);
    this.speedMps.fill(0);
    this.desiredSpeedMps.fill(0);
    this.lateralOffsetM.fill(0);
    this.centerStandDown.fill(0);
    this.riderDismounted.fill(0);
    this.dwellRemainingSec.fill(0);
    this.curbStopTargetX.fill(0);
    this.curbStopTargetZ.fill(0);
    this.hasCurbStopTarget.fill(0);
    this.curbStopsCompleted.fill(0);
    this.twoStageBoxX.fill(0);
    this.twoStageBoxZ.fill(0);
    this.hasTwoStageTarget.fill(0);
    this.twoStageWaitElapsedSec.fill(0);
    this.twoStageTurnsCompleted.fill(0);
    this.yieldCount.fill(0);

    this.summary.tick = 0;
    this.summary.simTimeSec = 0;
    this.summary.activeCount = 0;
    this.summary.curbDismountCount = 0;
    this.summary.twoStageWaitCount = 0;
    this.summary.yieldingCount = 0;
    this.summary.totalCurbStopsCompleted = 0;
    this.summary.totalTwoStageTurnsCompleted = 0;
    this.summary.minInterRivalGapM = Number.POSITIVE_INFINITY;
    this.summary.minPlayerBayClearanceM = Number.POSITIVE_INFINITY;
    this.summary.playerBayCollisionCount = 0;
    this.summary.arcadeIntrusionCount = 0;
    this.summary.signalPhaseEwGreen = false;
  }

  public spawnRival(spec: RivalSpawnSpec): number {
    let slot = -1;
    for (let i = 0; i < MAX_RIVALS; i++) {
      if (this.active[i] === 0) {
        slot = i;
        break;
      }
    }
    if (slot === -1) {
      return -1;
    }

    this.rngState = nextXorshift32(this.rngState);
    const jitter = ((this.rngState & 0xff) / 255.0 - 0.5) * 0.2;
    const baseSpeed = clampFinite(spec.desiredSpeedMps, 2.0, MAX_CRUISE_SPEED_MPS, 9.0);
    const heading = normalizeAngle(spec.headingRad);

    this.active[slot] = 1;
    this.brand[slot] = spec.brand === RIVAL_BRAND_HUADONG ? RIVAL_BRAND_HUADONG : RIVAL_BRAND_PACIFIC;
    this.mode[slot] = RIVAL_MODE_CRUISE;
    this.laneId[slot] = clampFinite(spec.laneId, 0, 255, 0) | 0;
    this.posX[slot] = clampFinite(spec.x, -100000, 100000, 0);
    this.posZ[slot] = clampFinite(spec.z, -100000, 100000, 0);
    this.headingRad[slot] = heading;
    this.targetHeadingRad[slot] = heading;
    this.speedMps[slot] = 0;
    this.desiredSpeedMps[slot] = clampFinite(baseSpeed + jitter, 2.0, MAX_CRUISE_SPEED_MPS, 9.0);
    this.lateralOffsetM[slot] = 0;
    this.centerStandDown[slot] = 0;
    this.riderDismounted[slot] = 0;
    this.dwellRemainingSec[slot] = 0;
    this.hasCurbStopTarget[slot] = 0;
    this.hasTwoStageTarget[slot] = 0;
    this.twoStageWaitElapsedSec[slot] = 0;
    return slot;
  }

  public assignCurbStop(slot: number, targetX: number, targetZ: number): boolean {
    if (slot < 0 || slot >= MAX_RIVALS || this.active[slot] === 0) {
      return false;
    }
    this.curbStopTargetX[slot] = clampFinite(targetX, -100000, 100000, this.posX[slot]);
    this.curbStopTargetZ[slot] = clampFinite(targetZ, -100000, 100000, this.posZ[slot]);
    this.hasCurbStopTarget[slot] = 1;
    this.hasTwoStageTarget[slot] = 0;
    this.mode[slot] = RIVAL_MODE_CURB_APPROACH;
    return true;
  }

  public assignTwoStageLeftTurn(slot: number, boxX: number, boxZ: number): boolean {
    if (slot < 0 || slot >= MAX_RIVALS || this.active[slot] === 0) {
      return false;
    }
    this.twoStageBoxX[slot] = clampFinite(boxX, -100000, 100000, this.posX[slot]);
    this.twoStageBoxZ[slot] = clampFinite(boxZ, -100000, 100000, this.posZ[slot]);
    this.hasTwoStageTarget[slot] = 1;
    this.hasCurbStopTarget[slot] = 0;
    this.twoStageWaitElapsedSec[slot] = 0;
    this.mode[slot] = RIVAL_MODE_TWO_STAGE_APPROACH;
    return true;
  }

  public getBrandNameZh(slot: number): string {
    if (slot < 0 || slot >= MAX_RIVALS) {
      return RIVAL_BRAND_NAMES_ZH[0];
    }
    return RIVAL_BRAND_NAMES_ZH[this.brand[slot] === RIVAL_BRAND_HUADONG ? 1 : 0];
  }

  public getModeLabelZh(slot: number): string {
    if (slot < 0 || slot >= MAX_RIVALS) {
      return RIVAL_MODE_LABELS_ZH[0];
    }
    const m = this.mode[slot];
    return m < RIVAL_MODE_LABELS_ZH.length ? RIVAL_MODE_LABELS_ZH[m] : RIVAL_MODE_LABELS_ZH[0];
  }

  public stepRivals(dt: number, tick: number, playerState: RivalPlayerState): RivalStepSummary {
    const safeDt = clampFinite(dt, 0, MAX_RIVAL_DT_SEC, 0);
    const safeTick = Number.isFinite(tick) && tick >= 0 ? Math.floor(tick) : this.lastTick + 1;
    this.lastTick = safeTick;
    this.simTimeSec += safeDt;

    const bayActive = playerState.bayActive === true;
    const bayX = clampFinite(playerState.bayX, -100000, 100000, 0);
    const bayZ = clampFinite(playerState.bayZ, -100000, 100000, 0);
    const bayRadius = clampFinite(playerState.bayRadiusM, 0.5, 25.0, 2.5);
    const bayExclusionRadius = bayRadius + PLAYER_BAY_SAFETY_MARGIN_M;

    const cyclePos = this.simTimeSec % TWO_STAGE_SIGNAL_PERIOD_SEC;
    const signalPhaseEwGreen = cyclePos >= TWO_STAGE_SIGNAL_PERIOD_SEC * 0.5;

    let activeCount = 0;
    let curbDismountCount = 0;
    let twoStageWaitCount = 0;
    let yieldingCount = 0;
    let totalCurbStops = 0;
    let totalTwoStageTurns = 0;
    let minInterRivalGap = Number.POSITIVE_INFINITY;
    let minBayClearance = Number.POSITIVE_INFINITY;

    for (let i = 0; i < MAX_RIVALS; i++) {
      if (this.active[i] === 0) {
        continue;
      }
      activeCount += 1;

      const curMode = this.mode[i];
      let targetSpeed = this.desiredSpeedMps[i];

      if (curMode === RIVAL_MODE_CURB_DISMOUNT) {
        this.speedMps[i] = 0;
        this.centerStandDown[i] = 1;
        this.riderDismounted[i] = 1;
        this.dwellRemainingSec[i] -= safeDt;
        if (this.dwellRemainingSec[i] <= 0) {
          this.dwellRemainingSec[i] = 0;
          this.riderDismounted[i] = 0;
          this.centerStandDown[i] = 0;
          this.hasCurbStopTarget[i] = 0;
          this.curbStopsCompleted[i] += 1;
          this.mode[i] = RIVAL_MODE_CRUISE;
        } else {
          curbDismountCount += 1;
          totalCurbStops += this.curbStopsCompleted[i];
          totalTwoStageTurns += this.twoStageTurnsCompleted[i];
          if (bayActive) {
            const bdx = this.posX[i] - bayX;
            const bdz = this.posZ[i] - bayZ;
            const bClear = Math.hypot(bdx, bdz) - bayRadius;
            if (bClear < minBayClearance) {
              minBayClearance = bClear;
            }
          }
          continue;
        }
      }

      if (this.mode[i] === RIVAL_MODE_TWO_STAGE_WAIT) {
        this.speedMps[i] = 0;
        this.headingRad[i] = this.targetHeadingRad[i];
        this.twoStageWaitElapsedSec[i] += safeDt;

        const isEwTarget =
          Math.abs(Math.cos(this.targetHeadingRad[i])) >=
          Math.abs(Math.sin(this.targetHeadingRad[i]));
        const canRelease =
          this.twoStageWaitElapsedSec[i] >= TWO_STAGE_MIN_WAIT_SEC &&
          signalPhaseEwGreen === isEwTarget;

        if (canRelease) {
          this.hasTwoStageTarget[i] = 0;
          this.twoStageTurnsCompleted[i] += 1;
          this.mode[i] = RIVAL_MODE_TWO_STAGE_RELEASE;
        } else {
          twoStageWaitCount += 1;
          totalCurbStops += this.curbStopsCompleted[i];
          totalTwoStageTurns += this.twoStageTurnsCompleted[i];
          if (bayActive) {
            const bdx = this.posX[i] - bayX;
            const bdz = this.posZ[i] - bayZ;
            const bClear = Math.hypot(bdx, bdz) - bayRadius;
            if (bClear < minBayClearance) {
              minBayClearance = bClear;
            }
          }
          continue;
        }
      }

      if (this.mode[i] === RIVAL_MODE_YIELD_PLAYER_BAY) {
        if (!bayActive) {
          this.mode[i] =
            this.hasCurbStopTarget[i] === 1
              ? RIVAL_MODE_CURB_APPROACH
              : this.hasTwoStageTarget[i] === 1
                ? RIVAL_MODE_TWO_STAGE_APPROACH
                : RIVAL_MODE_CRUISE;
        }
      }

      if (this.mode[i] === RIVAL_MODE_CURB_APPROACH && this.hasCurbStopTarget[i] === 1) {
        const tdx = this.curbStopTargetX[i] - this.posX[i];
        const tdz = this.curbStopTargetZ[i] - this.posZ[i];
        const distToCurb = Math.hypot(tdx, tdz);

        const targetInPlayerBay =
          bayActive &&
          Math.hypot(this.curbStopTargetX[i] - bayX, this.curbStopTargetZ[i] - bayZ) <
            bayExclusionRadius;

        if (targetInPlayerBay && distToCurb < bayExclusionRadius + 4.0) {
          targetSpeed = 0;
          this.mode[i] = RIVAL_MODE_YIELD_PLAYER_BAY;
          this.yieldCount[i] += 1;
        } else if (distToCurb <= 0.55) {
          this.posX[i] = this.curbStopTargetX[i];
          this.posZ[i] = this.curbStopTargetZ[i];
          this.speedMps[i] = 0;
          this.lateralOffsetM[i] = CURB_LEGAL_LATERAL_OFFSET_M;
          this.centerStandDown[i] = 1;
          this.riderDismounted[i] = 1;
          this.dwellRemainingSec[i] = CENTER_STAND_DWELL_SEC;
          this.mode[i] = RIVAL_MODE_CURB_DISMOUNT;
          curbDismountCount += 1;
          totalCurbStops += this.curbStopsCompleted[i];
          totalTwoStageTurns += this.twoStageTurnsCompleted[i];
          continue;
        } else {
          const brakingSpeed = Math.sqrt(2.0 * MAX_DECEL_MPS2 * distToCurb);
          const cap = brakingSpeed < CURB_APPROACH_SPEED_MPS ? brakingSpeed : CURB_APPROACH_SPEED_MPS;
          if (cap < targetSpeed) {
            targetSpeed = cap;
          }
          const nextLat = this.lateralOffsetM[i] + safeDt * 1.2;
          this.lateralOffsetM[i] =
            nextLat > CURB_LEGAL_LATERAL_OFFSET_M ? CURB_LEGAL_LATERAL_OFFSET_M : nextLat;
        }
      } else if (this.lateralOffsetM[i] > 0) {
        const nextLat = this.lateralOffsetM[i] - safeDt * 1.4;
        this.lateralOffsetM[i] = nextLat > 0 ? nextLat : 0;
      }

      if (this.lateralOffsetM[i] > CURB_MAX_LEGAL_OFFSET_M) {
        this.lateralOffsetM[i] = CURB_MAX_LEGAL_OFFSET_M;
        this.arcadeIntrusionCount += 1;
      }

      if (this.mode[i] === RIVAL_MODE_TWO_STAGE_APPROACH && this.hasTwoStageTarget[i] === 1) {
        const bdx = this.twoStageBoxX[i] - this.posX[i];
        const bdz = this.twoStageBoxZ[i] - this.posZ[i];
        const distToBox = Math.hypot(bdx, bdz);
        if (distToBox <= 0.65) {
          this.posX[i] = this.twoStageBoxX[i];
          this.posZ[i] = this.twoStageBoxZ[i];
          this.speedMps[i] = 0;
          this.targetHeadingRad[i] = normalizeAngle(this.headingRad[i] + Math.PI * 0.5);
          this.headingRad[i] = this.targetHeadingRad[i];
          this.twoStageWaitElapsedSec[i] = 0;
          this.mode[i] = RIVAL_MODE_TWO_STAGE_WAIT;
          twoStageWaitCount += 1;
          totalCurbStops += this.curbStopsCompleted[i];
          totalTwoStageTurns += this.twoStageTurnsCompleted[i];
          continue;
        }
        const boxApproachCap = Math.sqrt(2.0 * MAX_DECEL_MPS2 * distToBox);
        if (boxApproachCap < targetSpeed) {
          targetSpeed = boxApproachCap;
        }
      }

      const fwdX = Math.cos(this.headingRad[i]);
      const fwdZ = Math.sin(this.headingRad[i]);

      let hardStopForLead = false;
      for (let j = 0; j < MAX_RIVALS; j++) {
        if (i === j || this.active[j] === 0) {
          continue;
        }
        const headingAlign = Math.cos(this.headingRad[i] - this.headingRad[j]);
        if (headingAlign < 0.85) {
          continue;
        }
        const rdx = this.posX[j] - this.posX[i];
        const rdz = this.posZ[j] - this.posZ[i];
        const longDist = rdx * fwdX + rdz * fwdZ;
        const latDist = Math.abs(-rdx * fwdZ + rdz * fwdX);
        if (longDist > 0 && (this.laneId[i] === this.laneId[j] || latDist < 1.8)) {
          const netGap = longDist - SCOOTER_LENGTH_M;
          if (netGap < minInterRivalGap) {
            minInterRivalGap = netGap;
          }
          const requiredGap = MIN_STANDSTILL_GAP_M + this.speedMps[i] * MIN_HEADWAY_SEC;
          if (netGap <= MIN_STANDSTILL_GAP_M) {
            targetSpeed = 0;
            hardStopForLead = true;
          } else if (netGap < requiredGap) {
            const safeRatio = (netGap - MIN_STANDSTILL_GAP_M) / (requiredGap - MIN_STANDSTILL_GAP_M);
            const leadSpeed = this.speedMps[j];
            const headwayCap = leadSpeed + (targetSpeed - leadSpeed) * safeRatio;
            const clampedCap = headwayCap > 0 ? headwayCap : 0;
            if (clampedCap < targetSpeed) {
              targetSpeed = clampedCap;
            }
          }
        }
      }

      let yieldingNow = false;
      if (bayActive) {
        const toBayX = bayX - this.posX[i];
        const toBayZ = bayZ - this.posZ[i];
        const distToBay = Math.hypot(toBayX, toBayZ);
        const projAlongFwd = toBayX * fwdX + toBayZ * fwdZ;
        const lateralToBay = Math.abs(-toBayX * fwdZ + toBayZ * fwdX);
        const stoppingDist =
          (this.speedMps[i] * this.speedMps[i]) / (2.0 * MAX_DECEL_MPS2) + 1.5;

        if (
          distToBay <= bayExclusionRadius ||
          (projAlongFwd > 0 &&
            lateralToBay < bayExclusionRadius &&
            projAlongFwd - bayExclusionRadius <= stoppingDist)
        ) {
          targetSpeed = 0;
          yieldingNow = true;
          if (this.mode[i] !== RIVAL_MODE_YIELD_PLAYER_BAY) {
            this.mode[i] = RIVAL_MODE_YIELD_PLAYER_BAY;
            this.yieldCount[i] += 1;
          }
        }
      }

      let nextSpeed = this.speedMps[i];
      if (hardStopForLead || (yieldingNow && targetSpeed === 0)) {
        nextSpeed = nextSpeed - MAX_DECEL_MPS2 * safeDt;
        if (nextSpeed < 0) {
          nextSpeed = 0;
        }
      } else if (nextSpeed < targetSpeed) {
        nextSpeed = nextSpeed + MAX_ACCEL_MPS2 * safeDt;
        if (nextSpeed > targetSpeed) {
          nextSpeed = targetSpeed;
        }
      } else if (nextSpeed > targetSpeed) {
        nextSpeed = nextSpeed - MAX_DECEL_MPS2 * safeDt;
        if (nextSpeed < targetSpeed) {
          nextSpeed = targetSpeed;
        }
      }

      let nextX = this.posX[i] + fwdX * nextSpeed * safeDt;
      let nextZ = this.posZ[i] + fwdZ * nextSpeed * safeDt;

      if (bayActive) {
        const ndx = nextX - bayX;
        const ndz = nextZ - bayZ;
        const nextDistToBay = Math.hypot(ndx, ndz);
        const hardMinRadius = bayRadius + 0.25;
        if (nextDistToBay < hardMinRadius) {
          nextX = this.posX[i];
          nextZ = this.posZ[i];
          nextSpeed = 0;
          yieldingNow = true;
          this.mode[i] = RIVAL_MODE_YIELD_PLAYER_BAY;
        }
      }

      this.speedMps[i] = nextSpeed;
      this.posX[i] = nextX;
      this.posZ[i] = nextZ;

      if (this.mode[i] === RIVAL_MODE_TWO_STAGE_RELEASE && nextSpeed >= 4.0) {
        this.mode[i] = RIVAL_MODE_CRUISE;
      }

      if (yieldingNow || this.mode[i] === RIVAL_MODE_YIELD_PLAYER_BAY) {
        yieldingCount += 1;
      }

      if (bayActive) {
        const finalDistToBay = Math.hypot(this.posX[i] - bayX, this.posZ[i] - bayZ);
        const clearance = finalDistToBay - bayRadius;
        if (clearance < minBayClearance) {
          minBayClearance = clearance;
        }
        if (clearance < 0) {
          this.playerBayCollisionCount += 1;
        }
      }

      totalCurbStops += this.curbStopsCompleted[i];
      totalTwoStageTurns += this.twoStageTurnsCompleted[i];
    }

    this.summary.tick = safeTick;
    this.summary.simTimeSec = this.simTimeSec;
    this.summary.activeCount = activeCount;
    this.summary.curbDismountCount = curbDismountCount;
    this.summary.twoStageWaitCount = twoStageWaitCount;
    this.summary.yieldingCount = yieldingCount;
    this.summary.totalCurbStopsCompleted = totalCurbStops;
    this.summary.totalTwoStageTurnsCompleted = totalTwoStageTurns;
    this.summary.minInterRivalGapM = minInterRivalGap;
    this.summary.minPlayerBayClearanceM = minBayClearance;
    this.summary.playerBayCollisionCount = this.playerBayCollisionCount;
    this.summary.arcadeIntrusionCount = this.arcadeIntrusionCount;
    this.summary.signalPhaseEwGreen = signalPhaseEwGreen;
    return this.summary;
  }
}

export function createRivalCourierScooterAi(
  seed: number = DEFAULT_RIVAL_SEED
): RivalCourierScooterAi {
  return new RivalCourierScooterAi(seed);
}
