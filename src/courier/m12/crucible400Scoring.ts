// POSL-NC v1.0 — Copyright (c) 2026 Luigi LIU

export interface CruciblePose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yawRad: number;
}

export interface CrucibleAnchorPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly stationM: number;
}

export type DockLatchPhase =
  | 'approaching'
  | 'staging_reverse'
  | 'aligning_bay'
  | 'latched';

export interface CrucibleFrenetProjection {
  readonly stationM: number;
  readonly crossTrackErrorM: number;
  readonly referenceElevationY: number;
  readonly referenceYawRad: number;
  readonly beatIndex: number;
}

export interface CrucibleRunState {
  readonly elapsedSec: number;
  readonly currentStationM: number;
  readonly maxStationReachedM: number;
  readonly activeBeatIndex: number;
  readonly beatEnterTimeSec: readonly number[];
  readonly beatSplitDurationsSec: readonly (number | null)[];
  readonly triggeredExpansionJointsM: readonly number[];
  readonly dockLatchPhase: DockLatchPhase;
  readonly isDockLatched: boolean;
  readonly isRunComplete: boolean;
  readonly resetCount: number;
}

export interface CrucibleStepInput {
  readonly x: number;
  readonly y?: number;
  readonly z: number;
  readonly yawRad: number;
  readonly speedKmh: number;
  readonly isReverse?: boolean;
  readonly gear?: 'P' | 'R' | 'N' | 'D';
  readonly dtSec: number;
}

export interface CrucibleStepOutput {
  readonly state: CrucibleRunState;
  readonly projection: CrucibleFrenetProjection;
  readonly crossedExpansionJointsM: readonly number[];
  readonly justLatchedDock: boolean;
  readonly dockLateralErrorM: number;
  readonly dockLongitudinalErrorM: number;
  readonly dockYawErrorDeg: number;
}

export type CrucibleResetRequest =
  | 'beat_checkpoint'
  | 'full_start'
  | {
      readonly code: string;
      readonly shiftKey?: boolean;
    };

export interface CrucibleResetResolution {
  readonly mode: 'beat_checkpoint' | 'full_start';
  readonly targetBeatIndex: number;
  readonly stationM: number;
  readonly pose: CruciblePose;
  readonly nextState: CrucibleRunState;
}

export const CRUCIBLE_TOTAL_LENGTH_M = 400.0;

export const BEAT_RANGES_M: readonly (readonly [number, number])[] = Object.freeze([
  Object.freeze([0, 85] as const),
  Object.freeze([85, 170] as const),
  Object.freeze([170, 265] as const),
  Object.freeze([265, 345] as const),
  Object.freeze([345, 400] as const),
]);

export const EXPANSION_JOINT_STATIONS_M: readonly number[] = Object.freeze([120, 145]);

export const DOCK_BAY_POSE: CruciblePose = Object.freeze({
  x: 96.5,
  y: 2.1,
  z: 334.0,
  yawRad: 0,
});

export const LATCH_MAX_SPEED_KMH = 4.5;
export const LATCH_LAT_TOL_M = 0.28;
export const LATCH_YAW_TOL_DEG = 6.0;
export const LATCH_LON_TOL_M = 0.55;

export const CRUCIBLE_CENTERLINE_ANCHORS: readonly CrucibleAnchorPoint[] = Object.freeze([
  Object.freeze({ x: 0.0, y: 0.0, z: 0.0, stationM: 0.0 }),
  Object.freeze({ x: 0.0, y: 5.95, z: 84.8, stationM: 85.0 }),
  Object.freeze({ x: 0.0, y: 6.10, z: 169.8, stationM: 170.0 }),
  Object.freeze({ x: 58.4, y: 2.40, z: 224.6, stationM: 265.0 }),
  Object.freeze({ x: 88.0, y: 2.10, z: 302.0, stationM: 345.0 }),
  Object.freeze({ x: 96.5, y: 2.10, z: 334.0, stationM: 400.0 }),
]);

const RAD_TO_DEG = 180 / Math.PI;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  if (value < min) {
    return min;
  }
  if (value > max) {
    return max;
  }
  return value;
}

function sanitizeZero(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Object.is(value, -0) || Math.abs(value) < 1e-12 ? 0 : value;
}

function wrapAngleRad(angleRad: number): number {
  if (!Number.isFinite(angleRad)) {
    return 0;
  }
  let wrapped = (angleRad + Math.PI) % (2 * Math.PI);
  if (wrapped < 0) {
    wrapped += 2 * Math.PI;
  }
  return sanitizeZero(wrapped - Math.PI);
}

export function resolveBeatIndexForStation(stationM: number): number {
  const s = clamp(stationM, 0, CRUCIBLE_TOTAL_LENGTH_M);
  for (let i = 0; i < BEAT_RANGES_M.length; i += 1) {
    const range = BEAT_RANGES_M[i];
    if (range !== undefined) {
      const end = range[1];
      if (s < end || i === BEAT_RANGES_M.length - 1) {
        return i;
      }
    }
  }
  return 0;
}

export function projectToCrucibleFrenet(x: number, z: number): CrucibleFrenetProjection {
  const px = sanitizeZero(x);
  const pz = sanitizeZero(z);

  let bestAbsDistSq = Infinity;
  let bestStationM = 0;
  let bestSignedCrossTrackM = 0;
  let bestElevationY = 0;
  let bestYawRad = 0;

  const segCount = CRUCIBLE_CENTERLINE_ANCHORS.length - 1;
  for (let i = 0; i < segCount; i += 1) {
    const a0 = CRUCIBLE_CENTERLINE_ANCHORS[i];
    const a1 = CRUCIBLE_CENTERLINE_ANCHORS[i + 1];
    if (a0 === undefined || a1 === undefined) {
      continue;
    }

    const dx = a1.x - a0.x;
    const dz = a1.z - a0.z;
    const segLenSq = dx * dx + dz * dz;
    const segLen = Math.sqrt(segLenSq);
    if (segLen < 1e-9) {
      continue;
    }

    const relX = px - a0.x;
    const relZ = pz - a0.z;
    const tUnclamped = (relX * dx + relZ * dz) / segLenSq;
    const t = clamp(tUnclamped, 0, 1);

    const closestX = a0.x + t * dx;
    const closestZ = a0.z + t * dz;
    const errX = px - closestX;
    const errZ = pz - closestZ;
    const distSq = errX * errX + errZ * errZ;

    if (distSq < bestAbsDistSq) {
      bestAbsDistSq = distSq;
      bestStationM = a0.stationM + t * (a1.stationM - a0.stationM);
      bestElevationY = a0.y + t * (a1.y - a0.y);

      const tx = dx / segLen;
      const tz = dz / segLen;
      // Right-of-centerline positive in XZ (+X is right when traveling along +Z)
      const crossSign = errX * tz - errZ * tx;
      const dist = Math.sqrt(distSq);
      bestSignedCrossTrackM =
        dist < 1e-12 ? 0 : (crossSign >= 0 ? 1 : -1) * dist;
      bestYawRad = sanitizeZero(Math.atan2(dx, dz));
    }
  }

  const clampedStation = clamp(bestStationM, 0, CRUCIBLE_TOTAL_LENGTH_M);
  return Object.freeze({
    stationM: sanitizeZero(clampedStation),
    crossTrackErrorM: sanitizeZero(bestSignedCrossTrackM),
    referenceElevationY: sanitizeZero(bestElevationY),
    referenceYawRad: bestYawRad,
    beatIndex: resolveBeatIndexForStation(clampedStation),
  });
}

export function createInitialCrucibleRunState(): CrucibleRunState {
  return Object.freeze({
    elapsedSec: 0,
    currentStationM: 0,
    maxStationReachedM: 0,
    activeBeatIndex: 0,
    beatEnterTimeSec: Object.freeze([0, 0, 0, 0, 0]),
    beatSplitDurationsSec: Object.freeze([null, null, null, null, null]),
    triggeredExpansionJointsM: Object.freeze([]),
    dockLatchPhase: 'approaching',
    isDockLatched: false,
    isRunComplete: false,
    resetCount: 0,
  });
}

export function evaluateCrucible400Step(
  prevState: CrucibleRunState,
  input: CrucibleStepInput,
): CrucibleStepOutput {
  const safeDtSec = Math.max(0, Number.isFinite(input.dtSec) ? input.dtSec : 0);
  const nextElapsedSec = prevState.elapsedSec + safeDtSec;

  const projection = projectToCrucibleFrenet(input.x, input.z);
  const prevS = prevState.currentStationM;
  const currS = projection.stationM;
  const nextMaxStation = Math.max(prevState.maxStationReachedM, currS);

  // Beat split progression
  const enterTimes = [...prevState.beatEnterTimeSec];
  const splits = [...prevState.beatSplitDurationsSec];
  let activeBeatIndex = prevState.activeBeatIndex;

  if (projection.beatIndex > activeBeatIndex) {
    for (let b = activeBeatIndex; b < projection.beatIndex; b += 1) {
      if (splits[b] === null) {
        const startT = enterTimes[b] ?? 0;
        splits[b] = sanitizeZero(Math.max(0, nextElapsedSec - startT));
      }
      enterTimes[b + 1] = nextElapsedSec;
    }
    activeBeatIndex = projection.beatIndex;
  }

  // Expansion joint axle-crossing detection at s = 120 m and s = 145 m
  const crossedNow: number[] = [];
  const triggeredAll = [...prevState.triggeredExpansionJointsM];
  for (let i = 0; i < EXPANSION_JOINT_STATIONS_M.length; i += 1) {
    const jointS = EXPANSION_JOINT_STATIONS_M[i];
    if (jointS === undefined) {
      continue;
    }
    if (!triggeredAll.includes(jointS) && prevS < jointS && currS >= jointS) {
      crossedNow.push(jointS);
      triggeredAll.push(jointS);
    }
  }

  // Reverse dock latch state machine around DOCK_BAY_POSE (96.5, 2.1, 334.0, yaw=0)
  const inReverse = input.isReverse === true || input.gear === 'R';
  const dockLateralErrorM = sanitizeZero(input.x - DOCK_BAY_POSE.x);
  const dockLongitudinalErrorM = sanitizeZero(input.z - DOCK_BAY_POSE.z);
  const dockDist2d = Math.hypot(dockLateralErrorM, dockLongitudinalErrorM);
  const dockYawErrorDeg = sanitizeZero(
    Math.abs(wrapAngleRad(input.yawRad - DOCK_BAY_POSE.yawRad)) * RAD_TO_DEG,
  );
  const absSpeedKmh = Math.abs(Number.isFinite(input.speedKmh) ? input.speedKmh : 0);

  let dockLatchPhase: DockLatchPhase = prevState.dockLatchPhase;
  let isDockLatched = prevState.isDockLatched;
  let justLatchedDock = false;

  if (isDockLatched) {
    dockLatchPhase = 'latched';
  } else {
    const withinLatchEnvelope =
      inReverse &&
      absSpeedKmh <= LATCH_MAX_SPEED_KMH &&
      Math.abs(dockLateralErrorM) <= LATCH_LAT_TOL_M &&
      Math.abs(dockLongitudinalErrorM) <= LATCH_LON_TOL_M &&
      dockYawErrorDeg <= LATCH_YAW_TOL_DEG;

    if (withinLatchEnvelope) {
      dockLatchPhase = 'latched';
      isDockLatched = true;
      justLatchedDock = true;
      if (splits[4] === null) {
        const beat5Start = enterTimes[4] ?? 0;
        splits[4] = sanitizeZero(Math.max(0, nextElapsedSec - beat5Start));
      }
      activeBeatIndex = 4;
    } else if (inReverse && dockDist2d <= 8.5) {
      dockLatchPhase = 'aligning_bay';
    } else if (inReverse && (currS >= 335 || dockDist2d <= 28.0)) {
      dockLatchPhase = 'staging_reverse';
    } else {
      dockLatchPhase = 'approaching';
    }
  }

  const nextState: CrucibleRunState = Object.freeze({
    elapsedSec: nextElapsedSec,
    currentStationM: currS,
    maxStationReachedM: isDockLatched ? CRUCIBLE_TOTAL_LENGTH_M : nextMaxStation,
    activeBeatIndex,
    beatEnterTimeSec: Object.freeze(enterTimes),
    beatSplitDurationsSec: Object.freeze(splits),
    triggeredExpansionJointsM: Object.freeze(triggeredAll),
    dockLatchPhase,
    isDockLatched,
    isRunComplete: isDockLatched,
    resetCount: prevState.resetCount,
  });

  return Object.freeze({
    state: nextState,
    projection,
    crossedExpansionJointsM: Object.freeze(crossedNow),
    justLatchedDock,
    dockLateralErrorM,
    dockLongitudinalErrorM,
    dockYawErrorDeg,
  });
}

export function resolveCrucibleResetPose(
  state: CrucibleRunState,
  request: CrucibleResetRequest,
): CrucibleResetResolution {
  let isFullStart = false;
  if (typeof request === 'string') {
    isFullStart = request === 'full_start';
  } else {
    isFullStart = request.code === 'KeyR' && request.shiftKey === true;
  }

  if (isFullStart) {
    const startAnchor = CRUCIBLE_CENTERLINE_ANCHORS[0]!;
    const nextAnchor = CRUCIBLE_CENTERLINE_ANCHORS[1]!;
    const yawRad = sanitizeZero(
      Math.atan2(nextAnchor.x - startAnchor.x, nextAnchor.z - startAnchor.z),
    );
    const pose: CruciblePose = Object.freeze({
      x: startAnchor.x,
      y: startAnchor.y,
      z: startAnchor.z,
      yawRad,
    });
    const baseInitial = createInitialCrucibleRunState();
    const nextState: CrucibleRunState = Object.freeze({
      ...baseInitial,
      resetCount: state.resetCount + 1,
    });
    return Object.freeze({
      mode: 'full_start',
      targetBeatIndex: 0,
      stationM: 0,
      pose,
      nextState,
    });
  }

  const targetBeatIndex = clamp(Math.trunc(state.activeBeatIndex), 0, 4);
  const anchor = CRUCIBLE_CENTERLINE_ANCHORS[targetBeatIndex]!;
  const nextAnchor = CRUCIBLE_CENTERLINE_ANCHORS[Math.min(targetBeatIndex + 1, 5)]!;
  const yawRad =
    targetBeatIndex === 4
      ? DOCK_BAY_POSE.yawRad
      : sanitizeZero(Math.atan2(nextAnchor.x - anchor.x, nextAnchor.z - anchor.z));

  const pose: CruciblePose = Object.freeze({
    x: anchor.x,
    y: anchor.y,
    z: anchor.z,
    yawRad,
  });

  const preservedSplits = state.beatSplitDurationsSec.map((val, idx) =>
    idx < targetBeatIndex ? val : null,
  );
  const preservedEnters = state.beatEnterTimeSec.map((val, idx) =>
    idx < targetBeatIndex ? val : state.elapsedSec,
  );
  const preservedJoints = state.triggeredExpansionJointsM.filter(
    (jointS) => jointS < anchor.stationM,
  );

  const nextState: CrucibleRunState = Object.freeze({
    elapsedSec: state.elapsedSec,
    currentStationM: anchor.stationM,
    maxStationReachedM: Math.max(anchor.stationM, state.maxStationReachedM),
    activeBeatIndex: targetBeatIndex,
    beatEnterTimeSec: Object.freeze(preservedSplits.map((_, idx) => preservedEnters[idx] ?? 0)),
    beatSplitDurationsSec: Object.freeze(preservedSplits),
    triggeredExpansionJointsM: Object.freeze(preservedJoints),
    dockLatchPhase: 'approaching',
    isDockLatched: false,
    isRunComplete: false,
    resetCount: state.resetCount + 1,
  });

  return Object.freeze({
    mode: 'beat_checkpoint',
    targetBeatIndex,
    stationM: anchor.stationM,
    pose,
    nextState,
  });
}
