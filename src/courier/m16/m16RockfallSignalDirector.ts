/**
 * Milestone 16 (v3.1.0) — Deterministic 落石警戒單線雙向管制 Portable Countdown Signal Director.
 * Governs alternating single-lane traffic control along 台9線 392.5K / 421.5K over a 260 m choke:
 * NORTH_GREEN (45 s) -> ALL_RED_CLEARANCE (12 s) -> SOUTH_GREEN (45 s) -> ALL_RED_CLEARANCE (12 s),
 * AI stop-bar queue holding (0 head-on collisions), NT$1,800 red-light penalty, and barrier/cone layout.
 */

import { HEAVY_COE_RIG_COUNT, clamp } from './m16ScooterKinematics';

export const ROCKFALL_GREEN_DURATION_SEC = 45.0 as const;
export const ROCKFALL_ALL_RED_CLEARANCE_SEC = 12.0 as const;
export const ROCKFALL_CHOKE_LENGTH_M = 260.0 as const;
export const ROCKFALL_FULL_CYCLE_SEC = 114.0 as const;
export const ROCKFALL_RED_LIGHT_FINE_NT = 1800 as const;
export const ROCKFALL_RED_LIGHT_SAFETY_DEDUCTION = 25 as const;
export const MAX_ROCKFALL_AI_AGENTS = 32 as const;

export type RockfallSignalPhase = 'NORTH_GREEN' | 'ALL_RED_CLEARANCE' | 'SOUTH_GREEN';
export type RockfallTravelDirection = 'NORTHBOUND' | 'SOUTHBOUND';
export type PortableLedAspect = 'RED' | 'GREEN';

export type RockfallSiteId = 'TAI9_392K5_TAIMALI' | 'TAI9_421K5_SHANGWU';

export interface RockfallControlSiteSpec {
  readonly siteId: RockfallSiteId;
  readonly nameZh: string;
  readonly kmMarkerLabelZh: string;
  readonly southStopBarRouteM: number;
  readonly northStopBarRouteM: number;
  readonly chokeLengthM: number;
  readonly laneWidthChokeM: number;
}

export const M16_ROCKFALL_SITES: Readonly<Record<RockfallSiteId, RockfallControlSiteSpec>> =
  Object.freeze({
    TAI9_392K5_TAIMALI: Object.freeze({
      siteId: 'TAI9_392K5_TAIMALI',
      nameZh: '台9線 392.5K 太麻里香蘭段 邊坡落石警戒單線雙向管制區',
      kmMarkerLabelZh: '台9線 392K+500',
      southStopBarRouteM: 392500.0,
      northStopBarRouteM: 392760.0,
      chokeLengthM: ROCKFALL_CHOKE_LENGTH_M,
      laneWidthChokeM: 3.4,
    }),
    TAI9_421K5_SHANGWU: Object.freeze({
      siteId: 'TAI9_421K5_SHANGWU',
      nameZh: '台9線 421.5K 大武尚武段 落石防護單線雙向機動管制區',
      kmMarkerLabelZh: '台9線 421K+500',
      southStopBarRouteM: 421500.0,
      northStopBarRouteM: 421760.0,
      chokeLengthM: ROCKFALL_CHOKE_LENGTH_M,
      laneWidthChokeM: 3.4,
    }),
  });

export type RockfallPropArchetype =
  | 'SIGNAL_TRAILER'
  | 'JERSEY_BARRIER'
  | 'TRAFFIC_CONE'
  | 'TRIPOD_WARNING_BOARD';

export interface RockfallPropPlacement {
  readonly archetype: RockfallPropArchetype;
  readonly meshKey: string;
  readonly localSAlongChokeM: number;
  readonly lateralOffsetM: number;
  readonly yawRad: number;
}

export interface RockfallRedLightViolation {
  readonly violated: boolean;
  readonly fineAmountNt: number;
  readonly safetyScoreDeduction: number;
  readonly statuteCitationZh: string;
  readonly phaseAtViolation: RockfallSignalPhase;
}

export interface RockfallSignalDirectorState {
  readonly site: RockfallControlSiteSpec;
  readonly maxAgents: typeof MAX_ROCKFALL_AI_AGENTS;
  readonly agentActive: Uint8Array;
  readonly agentDirSign: Int8Array;
  readonly agentPosSM: Float32Array;
  readonly agentSpeedMps: Float32Array;
  readonly agentDesiredSpeedMps: Float32Array;
  readonly agentHalfLenM: Float32Array;
  /** 0=NORTH_GREEN, 1=ALL_RED_AFTER_NORTH, 2=SOUTH_GREEN, 3=ALL_RED_AFTER_SOUTH */
  stageIndex: number;
  phase: RockfallSignalPhase;
  stageElapsedSec: number;
  stageDurationSec: number;
  totalElapsedSec: number;
  northboundAspect: PortableLedAspect;
  southboundAspect: PortableLedAspect;
  northboundCountdownSec: number;
  southboundCountdownSec: number;
  allRedOccupancyHoldActive: boolean;
  northboundInChokeCount: number;
  southboundInChokeCount: number;
  northboundQueuedCount: number;
  southboundQueuedCount: number;
  completedPhaseTransitions: number;
  headOnChokeCollisions: number;
  playerInsideChokePrev: boolean;
  playerViolationCount: number;
  playerAccumulatedFinesNt: number;
  playerAccumulatedSafetyDeduction: number;
}

const LATE_ENTRY_GUARD_SEC = 2.0;
const AI_MIN_QUEUE_GAP_M = 3.2;
const AI_COMFORT_DECEL_MPS2 = 3.4;
const AI_ACCEL_MPS2 = 2.5;

function syncSignalAspectsAndCountdowns(state: RockfallSignalDirectorState): void {
  const remStage = Math.max(1, Math.ceil(state.stageDurationSec - state.stageElapsedSec));
  if (state.stageIndex === 0) {
    state.phase = 'NORTH_GREEN';
    state.northboundAspect = 'GREEN';
    state.southboundAspect = 'RED';
    state.northboundCountdownSec = clamp(remStage, 1, 99);
    state.southboundCountdownSec = clamp(remStage + ROCKFALL_ALL_RED_CLEARANCE_SEC, 1, 99);
  } else if (state.stageIndex === 1) {
    state.phase = 'ALL_RED_CLEARANCE';
    state.northboundAspect = 'RED';
    state.southboundAspect = 'RED';
    state.northboundCountdownSec = clamp(
      remStage + ROCKFALL_GREEN_DURATION_SEC + ROCKFALL_ALL_RED_CLEARANCE_SEC,
      1,
      99,
    );
    state.southboundCountdownSec = state.allRedOccupancyHoldActive ? 1 : clamp(remStage, 1, 99);
  } else if (state.stageIndex === 2) {
    state.phase = 'SOUTH_GREEN';
    state.northboundAspect = 'RED';
    state.southboundAspect = 'GREEN';
    state.southboundCountdownSec = clamp(remStage, 1, 99);
    state.northboundCountdownSec = clamp(remStage + ROCKFALL_ALL_RED_CLEARANCE_SEC, 1, 99);
  } else {
    state.phase = 'ALL_RED_CLEARANCE';
    state.northboundAspect = 'RED';
    state.southboundAspect = 'RED';
    state.northboundCountdownSec = state.allRedOccupancyHoldActive ? 1 : clamp(remStage, 1, 99);
    state.southboundCountdownSec = clamp(
      remStage + ROCKFALL_GREEN_DURATION_SEC + ROCKFALL_ALL_RED_CLEARANCE_SEC,
      1,
      99,
    );
  }
}

export function createRockfallSignalDirector(
  siteId: RockfallSiteId = 'TAI9_392K5_TAIMALI',
): RockfallSignalDirectorState {
  const site = M16_ROCKFALL_SITES[siteId];
  const state: RockfallSignalDirectorState = {
    site,
    maxAgents: MAX_ROCKFALL_AI_AGENTS,
    agentActive: new Uint8Array(MAX_ROCKFALL_AI_AGENTS),
    agentDirSign: new Int8Array(MAX_ROCKFALL_AI_AGENTS),
    agentPosSM: new Float32Array(MAX_ROCKFALL_AI_AGENTS),
    agentSpeedMps: new Float32Array(MAX_ROCKFALL_AI_AGENTS),
    agentDesiredSpeedMps: new Float32Array(MAX_ROCKFALL_AI_AGENTS),
    agentHalfLenM: new Float32Array(MAX_ROCKFALL_AI_AGENTS),
    stageIndex: 0,
    phase: 'NORTH_GREEN',
    stageElapsedSec: 0.0,
    stageDurationSec: ROCKFALL_GREEN_DURATION_SEC,
    totalElapsedSec: 0.0,
    northboundAspect: 'GREEN',
    southboundAspect: 'RED',
    northboundCountdownSec: ROCKFALL_GREEN_DURATION_SEC,
    southboundCountdownSec: ROCKFALL_GREEN_DURATION_SEC + ROCKFALL_ALL_RED_CLEARANCE_SEC,
    allRedOccupancyHoldActive: false,
    northboundInChokeCount: 0,
    southboundInChokeCount: 0,
    northboundQueuedCount: 0,
    southboundQueuedCount: 0,
    completedPhaseTransitions: 0,
    headOnChokeCollisions: 0,
    playerInsideChokePrev: false,
    playerViolationCount: 0,
    playerAccumulatedFinesNt: 0,
    playerAccumulatedSafetyDeduction: 0,
  };
  syncSignalAspectsAndCountdowns(state);
  return state;
}

export function resetRockfallSignalDirector(state: RockfallSignalDirectorState): void {
  state.agentActive.fill(0);
  state.agentDirSign.fill(0);
  state.agentPosSM.fill(0.0);
  state.agentSpeedMps.fill(0.0);
  state.agentDesiredSpeedMps.fill(0.0);
  state.agentHalfLenM.fill(0.0);
  state.stageIndex = 0;
  state.phase = 'NORTH_GREEN';
  state.stageElapsedSec = 0.0;
  state.stageDurationSec = ROCKFALL_GREEN_DURATION_SEC;
  state.totalElapsedSec = 0.0;
  state.allRedOccupancyHoldActive = false;
  state.northboundInChokeCount = 0;
  state.southboundInChokeCount = 0;
  state.northboundQueuedCount = 0;
  state.southboundQueuedCount = 0;
  state.completedPhaseTransitions = 0;
  state.headOnChokeCollisions = 0;
  state.playerInsideChokePrev = false;
  state.playerViolationCount = 0;
  state.playerAccumulatedFinesNt = 0;
  state.playerAccumulatedSafetyDeduction = 0;
  syncSignalAspectsAndCountdowns(state);
}

export interface SpawnRockfallAgentSpec {
  readonly direction: RockfallTravelDirection;
  /** Local position s in meters where [0, 260] is the single-lane choke. */
  readonly localPosSM: number;
  readonly initialSpeedMps: number;
  readonly desiredSpeedMps: number;
  readonly halfLengthM?: number | undefined;
}

export function spawnRockfallAiVehicle(
  state: RockfallSignalDirectorState,
  spec: SpawnRockfallAgentSpec,
): number {
  let slot = -1;
  for (let i = 0; i < MAX_ROCKFALL_AI_AGENTS; i += 1) {
    if ((state.agentActive[i] ?? 0) === 0) {
      slot = i;
      break;
    }
  }
  if (slot < 0) {
    return -1;
  }
  state.agentActive[slot] = 1;
  state.agentDirSign[slot] = spec.direction === 'NORTHBOUND' ? 1 : -1;
  state.agentPosSM[slot] = spec.localPosSM;
  state.agentSpeedMps[slot] = Math.max(0.0, spec.initialSpeedMps);
  state.agentDesiredSpeedMps[slot] = clamp(spec.desiredSpeedMps, 4.0, 24.0);
  state.agentHalfLenM[slot] = clamp(spec.halfLengthM ?? 2.4, 0.9, 4.5);
  return slot;
}

function recomputeChokeAndQueueCounts(state: RockfallSignalDirectorState): void {
  const chokeLen = state.site.chokeLengthM;
  let nbIn = 0;
  let sbIn = 0;
  let nbQueued = 0;
  let sbQueued = 0;

  for (let i = 0; i < MAX_ROCKFALL_AI_AGENTS; i += 1) {
    if ((state.agentActive[i] ?? 0) === 0) {
      continue;
    }
    const dir = state.agentDirSign[i] ?? 1;
    const s = state.agentPosSM[i] ?? 0.0;
    const v = state.agentSpeedMps[i] ?? 0.0;

    if (s > 0.0 && s < chokeLen) {
      if (dir > 0) {
        nbIn += 1;
      } else {
        sbIn += 1;
      }
    } else if (dir > 0 && s <= 0.0 && s >= -120.0 && v < 0.5) {
      nbQueued += 1;
    } else if (dir < 0 && s >= chokeLen && s <= chokeLen + 120.0 && v < 0.5) {
      sbQueued += 1;
    }
  }

  state.northboundInChokeCount = nbIn;
  state.southboundInChokeCount = sbIn;
  state.northboundQueuedCount = nbQueued;
  state.southboundQueuedCount = sbQueued;

  if (nbIn > 0 && sbIn > 0) {
    state.headOnChokeCollisions += 1;
  }
}

function stepAiQueueVehicles(state: RockfallSignalDirectorState, dt: number): void {
  const chokeLen = state.site.chokeLengthM;
  const remStageSec = Math.max(0.0, state.stageDurationSec - state.stageElapsedSec);

  for (let i = 0; i < MAX_ROCKFALL_AI_AGENTS; i += 1) {
    if ((state.agentActive[i] ?? 0) === 0) {
      continue;
    }
    const dir = state.agentDirSign[i] ?? 1;
    const posS = state.agentPosSM[i] ?? 0.0;
    const curV = state.agentSpeedMps[i] ?? 0.0;
    const desV = state.agentDesiredSpeedMps[i] ?? 13.5;
    const myHalf = state.agentHalfLenM[i] ?? 2.4;

    // Nearest same-direction leader gap
    let leaderGapM = 999.0;
    let nearestLeaderS = Number.NaN;
    let nearestLeaderHalf = 0.0;
    for (let j = 0; j < MAX_ROCKFALL_AI_AGENTS; j += 1) {
      if (i === j || (state.agentActive[j] ?? 0) === 0 || (state.agentDirSign[j] ?? 0) !== dir) {
        continue;
      }
      const otherS = state.agentPosSM[j] ?? 0.0;
      const otherHalf = state.agentHalfLenM[j] ?? 2.4;
      const forwardDelta = (otherS - posS) * dir;
      if (forwardDelta > 0.0) {
        const netGap = forwardDelta - myHalf - otherHalf;
        if (netGap < leaderGapM) {
          leaderGapM = netGap;
          nearestLeaderS = otherS;
          nearestLeaderHalf = otherHalf;
        }
      }
    }

    // Check stop-bar obligation before entering choke [0, chokeLen]
    let mustStopAtBar = false;
    let distToStopBarM = 999.0;

    if (dir > 0 && posS <= 0.0) {
      // Northbound approaching south stop bar at s = 0
      distToStopBarM = Math.max(0.0, -posS - myHalf - 0.6);
      const transitNeededSec = chokeLen / Math.max(8.0, desV);
      const safeGreenEntry =
        state.northboundAspect === 'GREEN' &&
        remStageSec >= LATE_ENTRY_GUARD_SEC &&
        remStageSec + ROCKFALL_ALL_RED_CLEARANCE_SEC >= transitNeededSec + 1.5 &&
        state.southboundInChokeCount === 0;
      mustStopAtBar = !safeGreenEntry;
    } else if (dir < 0 && posS >= chokeLen) {
      // Southbound approaching north stop bar at s = chokeLen
      distToStopBarM = Math.max(0.0, posS - chokeLen - myHalf - 0.6);
      const transitNeededSec = chokeLen / Math.max(8.0, desV);
      const safeGreenEntry =
        state.southboundAspect === 'GREEN' &&
        remStageSec >= LATE_ENTRY_GUARD_SEC &&
        remStageSec + ROCKFALL_ALL_RED_CLEARANCE_SEC >= transitNeededSec + 1.5 &&
        state.northboundInChokeCount === 0;
      mustStopAtBar = !safeGreenEntry;
    }

    const effectiveObstacleGapM = mustStopAtBar
      ? Math.min(leaderGapM - AI_MIN_QUEUE_GAP_M, distToStopBarM)
      : leaderGapM - AI_MIN_QUEUE_GAP_M;

    let accel = AI_ACCEL_MPS2 * (1.0 - Math.pow(curV / Math.max(1.0, desV), 4));
    if (effectiveObstacleGapM <= 0.15) {
      accel = -Math.max(AI_COMFORT_DECEL_MPS2 * 2.2, curV / Math.max(0.01, dt));
    } else if (effectiveObstacleGapM < 36.0) {
      const reqStopDecel = (curV * curV) / (2.0 * Math.max(0.2, effectiveObstacleGapM));
      if (reqStopDecel > 0.35 || effectiveObstacleGapM < 4.5) {
        accel = -Math.min(7.5, Math.max(AI_COMFORT_DECEL_MPS2, reqStopDecel * 1.18));
      }
    }

    let nextV = clamp(curV + accel * dt, 0.0, desV);
    if (mustStopAtBar && distToStopBarM <= 0.25) {
      nextV = 0.0;
    }
    if (leaderGapM <= AI_MIN_QUEUE_GAP_M + 0.1) {
      nextV = 0.0;
    }

    let nextS = posS + dir * nextV * dt;
    if (Number.isFinite(nearestLeaderS)) {
      const minCenterSpacing = myHalf + nearestLeaderHalf + AI_MIN_QUEUE_GAP_M;
      if (dir > 0 && nextS > nearestLeaderS - minCenterSpacing) {
        nextS = Math.min(posS, nearestLeaderS - minCenterSpacing);
        nextV = 0.0;
      } else if (dir < 0 && nextS < nearestLeaderS + minCenterSpacing) {
        nextS = Math.max(posS, nearestLeaderS + minCenterSpacing);
        nextV = 0.0;
      }
    }
    // Hard stop-bar clamp if holding for red
    if (mustStopAtBar) {
      if (dir > 0 && posS <= 0.0 && nextS + myHalf > -0.2) {
        nextS = Math.min(posS, -myHalf - 0.2);
        nextV = 0.0;
      } else if (dir < 0 && posS >= chokeLen && nextS - myHalf < chokeLen + 0.2) {
        nextS = Math.max(posS, chokeLen + myHalf + 0.2);
        nextV = 0.0;
      }
    }

    state.agentSpeedMps[i] = nextV;
    state.agentPosSM[i] = nextS;

    // Retire agents well past the downstream exit so slots stay reusable
    if ((dir > 0 && nextS > chokeLen + 180.0) || (dir < 0 && nextS < -180.0)) {
      state.agentActive[i] = 0;
    }
  }
}

export function stepRockfallSignalDirector(
  state: RockfallSignalDirectorState,
  dtSec: number,
): void {
  if (!Number.isFinite(dtSec) || dtSec <= 0.0) {
    return;
  }

  const maxStep = 0.1;
  const substeps = Math.max(1, Math.ceil(dtSec / maxStep));
  const dt = dtSec / substeps;

  for (let s = 0; s < substeps; s += 1) {
    stepAiQueueVehicles(state, dt);
    recomputeChokeAndQueueCounts(state);

    state.totalElapsedSec += dt;
    state.stageElapsedSec += dt;

    if (state.stageElapsedSec + 1e-9 >= state.stageDurationSec) {
      // Check choke clearance interlock before releasing opposing green
      if (state.stageIndex === 1 && state.northboundInChokeCount > 0) {
        state.allRedOccupancyHoldActive = true;
        state.stageElapsedSec = state.stageDurationSec;
      } else if (state.stageIndex === 3 && state.southboundInChokeCount > 0) {
        state.allRedOccupancyHoldActive = true;
        state.stageElapsedSec = state.stageDurationSec;
      } else {
        const overflow = Math.max(0.0, state.stageElapsedSec - state.stageDurationSec);
        state.allRedOccupancyHoldActive = false;
        state.stageIndex = (state.stageIndex + 1) % 4;
        state.stageDurationSec =
          state.stageIndex === 0 || state.stageIndex === 2
            ? ROCKFALL_GREEN_DURATION_SEC
            : ROCKFALL_ALL_RED_CLEARANCE_SEC;
        state.stageElapsedSec = Math.min(overflow, state.stageDurationSec * 0.5);
        state.completedPhaseTransitions += 1;
      }
    }

    syncSignalAspectsAndCountdowns(state);
  }
}

export function evaluatePlayerStopBarEntry(
  state: RockfallSignalDirectorState,
  playerDirection: RockfallTravelDirection,
  playerLocalPosSM: number,
): RockfallRedLightViolation {
  const chokeLen = state.site.chokeLengthM;
  const insideNow = playerLocalPosSM > 0.0 && playerLocalPosSM < chokeLen;
  const justEntered = insideNow && !state.playerInsideChokePrev;
  state.playerInsideChokePrev = insideNow;

  if (!justEntered) {
    return {
      violated: false,
      fineAmountNt: 0,
      safetyScoreDeduction: 0,
      statuteCitationZh: '道路交通管理處罰條例第53條',
      phaseAtViolation: state.phase,
    };
  }

  const aspect =
    playerDirection === 'NORTHBOUND' ? state.northboundAspect : state.southboundAspect;
  if (aspect === 'GREEN') {
    return {
      violated: false,
      fineAmountNt: 0,
      safetyScoreDeduction: 0,
      statuteCitationZh: '道路交通管理處罰條例第53條',
      phaseAtViolation: state.phase,
    };
  }

  state.playerViolationCount += 1;
  state.playerAccumulatedFinesNt += ROCKFALL_RED_LIGHT_FINE_NT;
  state.playerAccumulatedSafetyDeduction += ROCKFALL_RED_LIGHT_SAFETY_DEDUCTION;

  return {
    violated: true,
    fineAmountNt: ROCKFALL_RED_LIGHT_FINE_NT,
    safetyScoreDeduction: ROCKFALL_RED_LIGHT_SAFETY_DEDUCTION,
    statuteCitationZh: '道路交通管理處罰條例第53條',
    phaseAtViolation: state.phase,
  };
}

export function buildRockfallZoneGeometryLayout(
  siteId: RockfallSiteId = 'TAI9_392K5_TAIMALI',
): readonly RockfallPropPlacement[] {
  const site = M16_ROCKFALL_SITES[siteId];
  const chokeLen = site.chokeLengthM;
  const placements: RockfallPropPlacement[] = [];

  // Advance tripod warning boards (前方落石 · 單線雙向管制) at both approaches
  placements.push({
    archetype: 'TRIPOD_WARNING_BOARD',
    meshKey: 'tripod_warning_board',
    localSAlongChokeM: -58.0,
    lateralOffsetM: 3.4,
    yawRad: Math.PI,
  });
  placements.push({
    archetype: 'TRIPOD_WARNING_BOARD',
    meshKey: 'tripod_warning_board',
    localSAlongChokeM: chokeLen + 58.0,
    lateralOffsetM: -3.4,
    yawRad: 0.0,
  });

  // Portable solar-powered wheeled LED countdown trailers at South & North stop bars
  placements.push({
    archetype: 'SIGNAL_TRAILER',
    meshKey: 'signal_head_pivot',
    localSAlongChokeM: -3.5,
    lateralOffsetM: 3.1,
    yawRad: Math.PI,
  });
  placements.push({
    archetype: 'SIGNAL_TRAILER',
    meshKey: 'signal_head_pivot',
    localSAlongChokeM: chokeLen + 3.5,
    lateralOffsetM: -3.1,
    yawRad: 0.0,
  });

  // Diagonal traffic cone lane-narrowing tapers (8 cones South taper + 8 cones North taper)
  for (let c = 0; c < 8; c += 1) {
    const frac = c / 7.0;
    placements.push({
      archetype: 'TRAFFIC_CONE',
      meshKey: 'tw_cone_01',
      localSAlongChokeM: -28.0 + frac * 26.0,
      lateralOffsetM: 3.4 - frac * 1.65,
      yawRad: 0.0,
    });
    placements.push({
      archetype: 'TRAFFIC_CONE',
      meshKey: 'tw_cone_01',
      localSAlongChokeM: chokeLen + 28.0 - frac * 26.0,
      lateralOffsetM: 3.4 - frac * 1.65,
      yawRad: 0.0,
    });
  }

  // Modular concrete New Jersey barriers shielding the closed rockfall lane across 260 m
  const barrierSpacingM = 10.0;
  for (let s = 2.0; s <= chokeLen - 2.0; s += barrierSpacingM) {
    placements.push({
      archetype: 'JERSEY_BARRIER',
      meshKey: 'jersey_barrier_01',
      localSAlongChokeM: s,
      lateralOffsetM: 1.75,
      yawRad: 0.0,
    });
  }

  return Object.freeze(placements);
}

export function getRockfallFleetLawConstant(): typeof HEAVY_COE_RIG_COUNT {
  return HEAVY_COE_RIG_COUNT;
}
