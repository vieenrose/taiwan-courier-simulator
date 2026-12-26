/**
 * Milestone 15 (v3.0 Living Taiwan World) — 125cc Taiwanese Scooter & Tai-9 Traffic AI.
 * Fixed SoA pool implementing:
 * - Two-stage left-turn box (機車待轉區) 4-slot queue & orthogonal CROSS_GREEN release
 * - Low-speed right-curb filtering & mandatory courier truck hazard/signal/reverse/bay yield
 * - Tai-9 Intelligent Driver Model (IDM) platooning & deterministic coastal passing gate
 * - Zero-GC GPU thin-instance matrix (Float32Array(N*16)) & signal RGBA (Float32Array(N*4)) writer
 */

import {
  AGENT_KIND_COURIER_T1_FLATBED,
  AGENT_KIND_COURIER_T2A_DRYBOX,
  AGENT_KIND_COURIER_T2B_REEFER,
  AGENT_KIND_SCOOTER_125CC,
  AGENT_KIND_SEDAN,
  HEAVY_COE_RIG_COUNT,
  type IntersectionSignalPhase,
  KMH_TO_MPS,
  M15_TRAFFIC_CONSTANTS,
  MAX_SCOOTERS,
  MAX_SPATIAL_AGENTS,
  MAX_TRAFFIC_AGENTS,
  MAX_TRAFFIC_CARS,
  PLAYER_TRUCK_SPATIAL_SLOT,
  SCOOTER_STATE_COASTAL_OVERTAKE,
  SCOOTER_STATE_CRUISE_SHOULDER,
  SCOOTER_STATE_CURB_FILTERING,
  SCOOTER_STATE_DAIZHUAN_APPROACH,
  SCOOTER_STATE_DAIZHUAN_BOX_WAIT,
  SCOOTER_STATE_DAIZHUAN_GREEN_RELEASE,
  SCOOTER_STATE_HAZARD_YIELD_TRUCK,
  SCOOTER_STATE_IDM_PLATOON,
  type ScooterTrafficStateCode,
  type ScooterTrafficStateLabel,
  TURN_INTENT_LEFT_DAIZHUAN,
  TURN_INTENT_STRAIGHT,
  type TrafficAgentKind,
  type TrafficTurnIntent,
  type TruckGearState,
  type TurnSignalState,
  type Xorshift32Rng,
  ZONE_COASTAL_PASSING,
  ZONE_DAIZHUAN_INTERSECTION,
  ZONE_DOUBLE_YELLOW_CREST,
  ZONE_NO_OVERTAKE_TUNNEL,
  clamp,
  clamp01,
  createRngState,
  moveTowards,
  shortestAngleDeltaRad,
  wrapAngleRad,
} from './m15LivingWorldContracts';
import {
  type SpatialHashPool,
  computeCorridorMinTtcSec,
  insertAgentObb,
  queryNeighborsInto,
  resetSpatialHash,
} from './m15SpatialHashPool';

export interface DaizhuanBoxSpec {
  readonly active: boolean;
  readonly centerX: number;
  readonly centerZ: number;
  readonly approachHeadingRad: number;
  readonly widthM?: number;
  readonly depthM?: number;
  readonly signalPhase: IntersectionSignalPhase;
}

export interface PlayerTruckTrafficState {
  readonly active: boolean;
  readonly x: number;
  readonly z: number;
  readonly headingRad: number;
  readonly speedMps: number;
  readonly halfLenM?: number;
  readonly halfWidM?: number;
  readonly turnSignal: TurnSignalState;
  readonly hazardLightsOn: boolean;
  readonly gear: TruckGearState;
  readonly distToDeliveryBayM: number;
}

export interface TrafficStepContext {
  readonly dtSec: number;
  readonly roadZoneMask: number;
  readonly corridorHeadingRad: number;
  readonly mainLaneTrafficSpeedKmh: number;
  readonly clearCurbWidthM: number;
  readonly sightDistanceM: number;
  readonly daizhuanBox: DaizhuanBoxSpec | null;
  readonly playerTruck: PlayerTruckTrafficState | null;
}

export interface SpawnTrafficAgentInit {
  readonly kind: TrafficAgentKind;
  readonly x: number;
  readonly y?: number;
  readonly z: number;
  readonly headingRad: number;
  readonly speedMps: number;
  readonly desiredSpeedMps: number;
  readonly laneLateralOffsetM?: number;
  readonly turnIntent?: TrafficTurnIntent;
  readonly tintRgb?: readonly [number, number, number];
}

export interface DaizhuanSlotPose {
  x: number;
  z: number;
  releaseHeadingRad: number;
}

export interface UnpackedInstanceSignal {
  readonly brakeIntensity: number;
  readonly leftBlinkerHot: boolean;
  readonly rightBlinkerHot: boolean;
}

export interface TaiwanTrafficPool {
  readonly maxScooters: number;
  readonly maxCars: number;
  readonly maxAgents: number;
  readonly heavyCoeRigCount: typeof HEAVY_COE_RIG_COUNT;
  readonly active: Uint8Array;
  readonly kind: Uint8Array;
  readonly state: Uint8Array;
  readonly turnIntent: Uint8Array;
  readonly assignedBoxSlot: Int8Array;
  readonly blinkerDir: Int8Array;
  readonly posX: Float32Array;
  readonly posY: Float32Array;
  readonly posZ: Float32Array;
  readonly headingRad: Float32Array;
  readonly speedMps: Float32Array;
  readonly desiredSpeedMps: Float32Array;
  readonly accelMps2: Float32Array;
  readonly halfLenM: Float32Array;
  readonly halfWidM: Float32Array;
  readonly laneLateralOffsetM: Float32Array;
  readonly baseLaneOffsetM: Float32Array;
  readonly tintR: Float32Array;
  readonly tintG: Float32Array;
  readonly tintB: Float32Array;
  readonly brakeLight: Float32Array;
  readonly blinkerTimerSec: Float32Array;
  readonly boxWaitElapsedSec: Float32Array;
  readonly boxSlotOccupancy: Int32Array;
  readonly queryScratchSlots: Uint16Array;
  readonly leadScratch: Float64Array;
  readonly slotPoseScratch: DaizhuanSlotPose;
  readonly rng: Xorshift32Rng;
  activeScooterCount: number;
  activeCarCount: number;
  diagonalLeftCutViolations: number;
}

// 4 staggered non-overlapping sub-slots inside 4.2m x 2.6m painted box:
// u along approachHeading [-1.44, -0.48, +0.48, +1.44] (spacing 0.96m > 2*0.36m scooter width)
// v along crossReleaseHeading [+0.16, -0.16, +0.16, -0.16] (|v| + 0.92m <= 1.08m <= 1.30m half-depth)
const DAIZHUAN_SLOT_U = new Float32Array([-1.44, -0.48, 0.48, 1.44]);
const DAIZHUAN_SLOT_V = new Float32Array([0.16, -0.16, 0.16, -0.16]);

export function createTaiwanTrafficPool(seed: number = 1503001): TaiwanTrafficPool {
  const n = MAX_TRAFFIC_AGENTS;
  const assignedBoxSlot = new Int8Array(n);
  assignedBoxSlot.fill(-1);
  const boxSlotOccupancy = new Int32Array(M15_TRAFFIC_CONSTANTS.DAIZHUAN_SLOT_COUNT);
  boxSlotOccupancy.fill(-1);

  return {
    maxScooters: MAX_SCOOTERS,
    maxCars: MAX_TRAFFIC_CARS,
    maxAgents: n,
    heavyCoeRigCount: HEAVY_COE_RIG_COUNT,
    active: new Uint8Array(n),
    kind: new Uint8Array(n),
    state: new Uint8Array(n),
    turnIntent: new Uint8Array(n),
    assignedBoxSlot,
    blinkerDir: new Int8Array(n),
    posX: new Float32Array(n),
    posY: new Float32Array(n),
    posZ: new Float32Array(n),
    headingRad: new Float32Array(n),
    speedMps: new Float32Array(n),
    desiredSpeedMps: new Float32Array(n),
    accelMps2: new Float32Array(n),
    halfLenM: new Float32Array(n),
    halfWidM: new Float32Array(n),
    laneLateralOffsetM: new Float32Array(n),
    baseLaneOffsetM: new Float32Array(n),
    tintR: new Float32Array(n),
    tintG: new Float32Array(n),
    tintB: new Float32Array(n),
    brakeLight: new Float32Array(n),
    blinkerTimerSec: new Float32Array(n),
    boxWaitElapsedSec: new Float32Array(n),
    boxSlotOccupancy,
    queryScratchSlots: new Uint16Array(MAX_SPATIAL_AGENTS),
    leadScratch: new Float64Array(2),
    slotPoseScratch: { x: 0.0, z: 0.0, releaseHeadingRad: 0.0 },
    rng: createRngState(seed),
    activeScooterCount: 0,
    activeCarCount: 0,
    diagonalLeftCutViolations: 0,
  };
}

export function resetTaiwanTrafficPool(pool: TaiwanTrafficPool, seed?: number): void {
  pool.active.fill(0);
  pool.kind.fill(0);
  pool.state.fill(SCOOTER_STATE_CRUISE_SHOULDER);
  pool.turnIntent.fill(TURN_INTENT_STRAIGHT);
  pool.assignedBoxSlot.fill(-1);
  pool.blinkerDir.fill(0);
  pool.accelMps2.fill(0.0);
  pool.brakeLight.fill(0.0);
  pool.blinkerTimerSec.fill(0.0);
  pool.boxWaitElapsedSec.fill(0.0);
  pool.boxSlotOccupancy.fill(-1);
  pool.activeScooterCount = 0;
  pool.activeCarCount = 0;
  pool.diagonalLeftCutViolations = 0;
  if (seed !== undefined) {
    const fresh = createRngState(seed);
    pool.rng.state[0] = fresh.state[0];
  }
}

function getDimensionsForKind(kind: TrafficAgentKind): readonly [number, number] {
  switch (kind) {
    case AGENT_KIND_SCOOTER_125CC:
      return [0.92, 0.36] as const;
    case AGENT_KIND_SEDAN:
      return [2.25, 0.9] as const;
    case AGENT_KIND_COURIER_T1_FLATBED:
      return [2.35, 0.88] as const;
    case AGENT_KIND_COURIER_T2A_DRYBOX:
    case AGENT_KIND_COURIER_T2B_REEFER:
      return [3.05, 1.08] as const;
  }
}

function getDefaultTintForKind(kind: TrafficAgentKind): readonly [number, number, number] {
  switch (kind) {
    case AGENT_KIND_SCOOTER_125CC:
      return [0.86, 0.88, 0.92] as const;
    case AGENT_KIND_SEDAN:
      return [0.74, 0.77, 0.81] as const;
    case AGENT_KIND_COURIER_T1_FLATBED:
      return [0.16, 0.38, 0.72] as const;
    case AGENT_KIND_COURIER_T2A_DRYBOX:
      return [0.92, 0.56, 0.14] as const;
    case AGENT_KIND_COURIER_T2B_REEFER:
      return [0.14, 0.62, 0.58] as const;
  }
}

export function spawnTrafficAgent(pool: TaiwanTrafficPool, init: SpawnTrafficAgentInit): number {
  const isScooter = init.kind === AGENT_KIND_SCOOTER_125CC;
  if (isScooter && pool.activeScooterCount >= pool.maxScooters) {
    return -1;
  }
  if (!isScooter && pool.activeCarCount >= pool.maxCars) {
    return -1;
  }

  const startIdx = isScooter ? 0 : pool.maxScooters;
  const endIdx = isScooter ? pool.maxScooters : pool.maxAgents;
  let slot = -1;
  for (let i = startIdx; i < endIdx; i += 1) {
    if (pool.active[i] === 0) {
      slot = i;
      break;
    }
  }
  if (slot < 0) {
    return -1;
  }

  const dims = getDimensionsForKind(init.kind);
  const tint = init.tintRgb ?? getDefaultTintForKind(init.kind);
  const initState = isScooter ? SCOOTER_STATE_CRUISE_SHOULDER : SCOOTER_STATE_IDM_PLATOON;
  const latOffset = init.laneLateralOffsetM ?? (isScooter ? -2.4 : -1.5);

  pool.active[slot] = 1;
  pool.kind[slot] = init.kind;
  pool.state[slot] = initState;
  pool.turnIntent[slot] = init.turnIntent ?? TURN_INTENT_STRAIGHT;
  pool.assignedBoxSlot[slot] = -1;
  pool.blinkerDir[slot] = 0;
  pool.posX[slot] = init.x;
  pool.posY[slot] = init.y ?? 0.0;
  pool.posZ[slot] = init.z;
  pool.headingRad[slot] = wrapAngleRad(init.headingRad);
  pool.speedMps[slot] = Math.max(0.0, init.speedMps);
  pool.desiredSpeedMps[slot] = Math.max(0.5, init.desiredSpeedMps);
  pool.accelMps2[slot] = 0.0;
  pool.halfLenM[slot] = dims[0];
  pool.halfWidM[slot] = dims[1];
  pool.laneLateralOffsetM[slot] = latOffset;
  pool.baseLaneOffsetM[slot] = latOffset;
  pool.tintR[slot] = clamp01(tint[0]);
  pool.tintG[slot] = clamp01(tint[1]);
  pool.tintB[slot] = clamp01(tint[2]);
  pool.brakeLight[slot] = 0.0;
  pool.blinkerTimerSec[slot] = (slot * 0.11) % M15_TRAFFIC_CONSTANTS.BLINKER_PERIOD_SEC;
  pool.boxWaitElapsedSec[slot] = 0.0;

  if (isScooter) {
    pool.activeScooterCount += 1;
  } else {
    pool.activeCarCount += 1;
  }
  return slot;
}

export function getScooterStateLabel(stateCode: number): ScooterTrafficStateLabel {
  switch (stateCode as ScooterTrafficStateCode) {
    case SCOOTER_STATE_CRUISE_SHOULDER:
      return 'CRUISE_SHOULDER';
    case SCOOTER_STATE_DAIZHUAN_APPROACH:
      return 'DAIZHUAN_APPROACH';
    case SCOOTER_STATE_DAIZHUAN_BOX_WAIT:
      return 'DAIZHUAN_BOX_WAIT';
    case SCOOTER_STATE_DAIZHUAN_GREEN_RELEASE:
      return 'DAIZHUAN_GREEN_RELEASE';
    case SCOOTER_STATE_CURB_FILTERING:
      return 'CURB_FILTERING';
    case SCOOTER_STATE_HAZARD_YIELD_TRUCK:
      return 'HAZARD_YIELD_TRUCK';
    case SCOOTER_STATE_IDM_PLATOON:
      return 'IDM_PLATOON';
    case SCOOTER_STATE_COASTAL_OVERTAKE:
      return 'COASTAL_OVERTAKE';
    default:
      return 'CRUISE_SHOULDER';
  }
}

export function computeDaizhuanSlotWorldPose(
  box: DaizhuanBoxSpec,
  slotIndex: number,
  outPose: DaizhuanSlotPose,
): DaizhuanSlotPose {
  const clampedSlot = clamp(Math.trunc(slotIndex), 0, M15_TRAFFIC_CONSTANTS.DAIZHUAN_SLOT_COUNT - 1);
  const c0 = Math.cos(box.approachHeadingRad);
  const s0 = Math.sin(box.approachHeadingRad);
  const u = DAIZHUAN_SLOT_U[clampedSlot];
  const v = DAIZHUAN_SLOT_V[clampedSlot];

  // Forward along approach is (c0, s0); +90 deg cross-street release direction is (-s0, c0)
  outPose.x = box.centerX + c0 * u - s0 * v;
  outPose.z = box.centerZ + s0 * u + c0 * v;
  outPose.releaseHeadingRad = wrapAngleRad(box.approachHeadingRad + Math.PI * 0.5);
  return outPose;
}

export function isObbContainedInDaizhuanBox(
  box: DaizhuanBoxSpec,
  x: number,
  z: number,
  headingRad: number,
  halfLenM: number,
  halfWidM: number,
): boolean {
  const halfBoxW = 0.5 * (box.widthM ?? M15_TRAFFIC_CONSTANTS.DAIZHUAN_BOX_WIDTH_M);
  const halfBoxD = 0.5 * (box.depthM ?? M15_TRAFFIC_CONSTANTS.DAIZHUAN_BOX_DEPTH_M);
  const c0 = Math.cos(box.approachHeadingRad);
  const s0 = Math.sin(box.approachHeadingRad);
  const dx = x - box.centerX;
  const dz = z - box.centerZ;
  const localU = dx * c0 + dz * s0;
  const localV = -dx * s0 + dz * c0;

  const ch = Math.cos(headingRad);
  const sh = Math.sin(headingRad);
  const relCos = ch * c0 + sh * s0;
  const relSin = sh * c0 - ch * s0;

  const extU = halfLenM * Math.abs(relCos) + halfWidM * Math.abs(relSin);
  const extV = halfLenM * Math.abs(relSin) + halfWidM * Math.abs(relCos);
  const eps = 1e-4;
  return Math.abs(localU) + extU <= halfBoxW + eps && Math.abs(localV) + extV <= halfBoxD + eps;
}

export function computeIdmAccelerationMps2(
  speedMps: number,
  desiredSpeedMps: number,
  netGapM: number,
  approachRateMps: number,
  isScooter: boolean,
): number {
  const v = Math.max(0.0, speedMps);
  const v0 = Math.max(0.5, desiredSpeedMps);
  const a = isScooter
    ? M15_TRAFFIC_CONSTANTS.IDM_MAX_ACCEL_SCOOTER_MPS2
    : M15_TRAFFIC_CONSTANTS.IDM_MAX_ACCEL_CAR_MPS2;
  const b = M15_TRAFFIC_CONSTANTS.IDM_COMFORT_DECEL_MPS2;
  const s0 = isScooter
    ? M15_TRAFFIC_CONSTANTS.IDM_MIN_GAP_SCOOTER_M
    : M15_TRAFFIC_CONSTANTS.IDM_MIN_GAP_CAR_M;
  const T = M15_TRAFFIC_CONSTANTS.IDM_HEADWAY_SEC;

  const freeTerm = 1.0 - Math.pow(v / v0, 4);
  if (!Number.isFinite(netGapM) || netGapM > 220.0) {
    return clamp(a * freeTerm, -6.0, a);
  }

  const sStar = s0 + Math.max(0.0, v * T + (v * approachRateMps) / (2.0 * Math.sqrt(a * b)));
  const safeGap = Math.max(0.12, netGapM);
  const interaction = Math.pow(sStar / safeGap, 2);
  return clamp(a * (freeTerm - interaction), -6.0, a);
}

export function canExecuteCoastalOvertake(
  roadZoneMask: number,
  sightDistanceM: number,
  opposingLaneTtcSec: number,
): boolean {
  if ((roadZoneMask & ZONE_COASTAL_PASSING) === 0) {
    return false;
  }
  if ((roadZoneMask & ZONE_NO_OVERTAKE_TUNNEL) !== 0) {
    return false;
  }
  if ((roadZoneMask & ZONE_DOUBLE_YELLOW_CREST) !== 0) {
    return false;
  }
  if (sightDistanceM < M15_TRAFFIC_CONSTANTS.OVERTAKE_MIN_SIGHT_DIST_M) {
    return false;
  }
  if (opposingLaneTtcSec < M15_TRAFFIC_CONSTANTS.OVERTAKE_MIN_OPPOSING_TTC_SEC) {
    return false;
  }
  return true;
}

export function isPlayerTruckTriggeringScooterYield(truck: PlayerTruckTrafficState): boolean {
  if (!truck.active) {
    return false;
  }
  if (truck.turnSignal === 'RIGHT') {
    return true;
  }
  if (truck.hazardLightsOn) {
    return true;
  }
  if (truck.gear === 'R') {
    return true;
  }
  if (truck.distToDeliveryBayM <= M15_TRAFFIC_CONSTANTS.TRUCK_BAY_YIELD_RADIUS_M) {
    return true;
  }
  return false;
}

function claimFreeDaizhuanSlot(pool: TaiwanTrafficPool, agentIdx: number): number {
  const existing = pool.assignedBoxSlot[agentIdx];
  if (existing >= 0 && pool.boxSlotOccupancy[existing] === agentIdx) {
    return existing;
  }
  // Fill forward sub-slots first (3 -> 0) so trailing approaching scooters stack behind cleanly
  for (let s = M15_TRAFFIC_CONSTANTS.DAIZHUAN_SLOT_COUNT - 1; s >= 0; s -= 1) {
    if (pool.boxSlotOccupancy[s] === -1) {
      pool.boxSlotOccupancy[s] = agentIdx;
      pool.assignedBoxSlot[agentIdx] = s;
      return s;
    }
  }
  return -1;
}

function releaseDaizhuanSlot(pool: TaiwanTrafficPool, agentIdx: number): void {
  const slot = pool.assignedBoxSlot[agentIdx];
  if (slot >= 0 && pool.boxSlotOccupancy[slot] === agentIdx) {
    pool.boxSlotOccupancy[slot] = -1;
  }
  pool.assignedBoxSlot[agentIdx] = -1;
}

function findLeadVehicleInCorridorInto(
  pool: TaiwanTrafficPool,
  spatialHash: SpatialHashPool,
  observerIdx: number,
  corridorCos: number,
  corridorSin: number,
  lateralHalfBandM: number,
): void {
  const ox = pool.posX[observerIdx];
  const oz = pool.posZ[observerIdx];
  const oHalfLen = pool.halfLenM[observerIdx];
  const oVfwd =
    Math.cos(pool.headingRad[observerIdx]) * pool.speedMps[observerIdx] * corridorCos +
    Math.sin(pool.headingRad[observerIdx]) * pool.speedMps[observerIdx] * corridorSin;

  const count = queryNeighborsInto(
    spatialHash,
    ox + corridorCos * 26.0,
    oz + corridorSin * 26.0,
    36.0,
    pool.queryScratchSlots,
  );

  let bestGap = Number.POSITIVE_INFINITY;
  let bestApproachRate = 0.0;

  for (let k = 0; k < count; k += 1) {
    const otherSlot = pool.queryScratchSlots[k];
    if (otherSlot === observerIdx) {
      continue;
    }
    const dx = spatialHash.posX[otherSlot] - ox;
    const dz = spatialHash.posZ[otherSlot] - oz;
    const fwdDist = dx * corridorCos + dz * corridorSin;
    if (fwdDist <= 0.05) {
      continue;
    }
    const latDist = Math.abs(-dx * corridorSin + dz * corridorCos);
    const combinedHalfW = lateralHalfBandM + spatialHash.halfWid[otherSlot];
    if (latDist > combinedHalfW) {
      continue;
    }
    const otherVfwd =
      spatialHash.velX[otherSlot] * corridorCos + spatialHash.velZ[otherSlot] * corridorSin;
    if (otherVfwd < -1.5) {
      continue;
    }
    const netGap = fwdDist - oHalfLen - spatialHash.halfLen[otherSlot];
    if (netGap < bestGap) {
      bestGap = netGap;
      bestApproachRate = oVfwd - otherVfwd;
    }
  }

  pool.leadScratch[0] = bestGap;
  pool.leadScratch[1] = bestApproachRate;
}

function isBaseLaneOccupiedBesideOvertaker(
  pool: TaiwanTrafficPool,
  spatialHash: SpatialHashPool,
  observerIdx: number,
  corridorCos: number,
  corridorSin: number,
  latShiftToBaseM: number,
): boolean {
  const ox = pool.posX[observerIdx];
  const oz = pool.posZ[observerIdx];
  const baseCheckX = ox - corridorSin * latShiftToBaseM;
  const baseCheckZ = oz + corridorCos * latShiftToBaseM;
  const count = queryNeighborsInto(
    spatialHash,
    baseCheckX + corridorCos * 4.0,
    baseCheckZ + corridorSin * 4.0,
    22.0,
    pool.queryScratchSlots,
  );
  const oHalfLen = pool.halfLenM[observerIdx];
  const oHalfWid = pool.halfWidM[observerIdx];
  for (let k = 0; k < count; k += 1) {
    const otherSlot = pool.queryScratchSlots[k];
    if (otherSlot === observerIdx) {
      continue;
    }
    const dx = spatialHash.posX[otherSlot] - baseCheckX;
    const dz = spatialHash.posZ[otherSlot] - baseCheckZ;
    const fwdRel = dx * corridorCos + dz * corridorSin;
    const latRel = Math.abs(-dx * corridorSin + dz * corridorCos);
    if (
      latRel <= oHalfWid + spatialHash.halfWid[otherSlot] + 0.45 &&
      fwdRel >= -(oHalfLen + spatialHash.halfLen[otherSlot] + 4.5) &&
      fwdRel <= oHalfLen + spatialHash.halfLen[otherSlot] + 14.0
    ) {
      return true;
    }
  }
  return false;
}

export function stepTaiwanTrafficPool(
  pool: TaiwanTrafficPool,
  spatialHash: SpatialHashPool,
  ctx: TrafficStepContext,
): void {
  const dt = clamp(ctx.dtSec, 0.0, 0.1);
  if (dt <= 0.0) {
    return;
  }

  // 1. Rebuild zero-GC spatial hash for current tick
  resetSpatialHash(spatialHash);
  for (let i = 0; i < pool.maxAgents; i += 1) {
    if (pool.active[i] === 0) {
      continue;
    }
    const h = pool.headingRad[i];
    const ch = Math.cos(h);
    const sh = Math.sin(h);
    const v = pool.speedMps[i];
    insertAgentObb(
      spatialHash,
      i,
      pool.posX[i],
      pool.posZ[i],
      ch,
      sh,
      pool.halfLenM[i],
      pool.halfWidM[i],
      ch * v,
      sh * v,
    );
  }

  const truck = ctx.playerTruck;
  const truckHalfLen = truck?.halfLenM ?? 3.05;
  const truckHalfWid = truck?.halfWidM ?? 1.08;
  if (truck !== null && truck.active) {
    const tc = Math.cos(truck.headingRad);
    const ts = Math.sin(truck.headingRad);
    insertAgentObb(
      spatialHash,
      PLAYER_TRUCK_SPATIAL_SLOT,
      truck.x,
      truck.z,
      tc,
      ts,
      truckHalfLen,
      truckHalfWid,
      tc * truck.speedMps,
      ts * truck.speedMps,
    );
  }

  const cRoad = Math.cos(ctx.corridorHeadingRad);
  const sRoad = Math.sin(ctx.corridorHeadingRad);
  const truckYieldTriggered = truck !== null && isPlayerTruckTriggeringScooterYield(truck);
  const box = ctx.daizhuanBox;
  const daizhuanZoneActive =
    box !== null && box.active && (ctx.roadZoneMask & ZONE_DAIZHUAN_INTERSECTION) !== 0;

  // 2. Step each active agent in fixed SoA order
  for (let i = 0; i < pool.maxAgents; i += 1) {
    if (pool.active[i] === 0) {
      continue;
    }

    const isScooter = pool.kind[i] === AGENT_KIND_SCOOTER_125CC;
    const prevState = pool.state[i] as ScooterTrafficStateCode;
    let x = pool.posX[i];
    let z = pool.posZ[i];
    let heading = pool.headingRad[i];
    let speed = pool.speedMps[i];
    const desiredSpeed = pool.desiredSpeedMps[i];
    let accel = 0.0;
    let nextState: ScooterTrafficStateCode = prevState;
    let blinkerDir = 0;

    pool.blinkerTimerSec[i] =
      (pool.blinkerTimerSec[i] + dt) % M15_TRAFFIC_CONSTANTS.BLINKER_PERIOD_SEC;

    // A. Locked Daizhuan Box Wait / Orthogonal Cross-Green Release
    if (
      isScooter &&
      (prevState === SCOOTER_STATE_DAIZHUAN_BOX_WAIT ||
        prevState === SCOOTER_STATE_DAIZHUAN_GREEN_RELEASE) &&
      box !== null
    ) {
      const releaseHeading = wrapAngleRad(box.approachHeadingRad + Math.PI * 0.5);
      if (prevState === SCOOTER_STATE_DAIZHUAN_BOX_WAIT) {
        heading = releaseHeading;
        if (box.signalPhase === 'CROSS_GREEN') {
          releaseDaizhuanSlot(pool, i);
          nextState = SCOOTER_STATE_DAIZHUAN_GREEN_RELEASE;
          accel = M15_TRAFFIC_CONSTANTS.DAIZHUAN_RELEASE_ACCEL_MPS2;
          speed = Math.min(desiredSpeed, speed + accel * dt);
          x += Math.cos(heading) * speed * dt;
          z += Math.sin(heading) * speed * dt;
          blinkerDir = 0;
        } else {
          speed = 0.0;
          accel = 0.0;
          pool.boxWaitElapsedSec[i] += dt;
          blinkerDir = 1;
        }
      } else {
        // SCOOTER_STATE_DAIZHUAN_GREEN_RELEASE: orthogonal acceleration along cross street
        heading = releaseHeading;
        accel =
          speed < desiredSpeed ? M15_TRAFFIC_CONSTANTS.DAIZHUAN_RELEASE_ACCEL_MPS2 : 0.0;
        speed = clamp(speed + accel * dt, 0.0, desiredSpeed);
        x += Math.cos(heading) * speed * dt;
        z += Math.sin(heading) * speed * dt;
        blinkerDir = 0;
      }

      pool.posX[i] = x;
      pool.posZ[i] = z;
      pool.headingRad[i] = heading;
      pool.speedMps[i] = speed;
      pool.accelMps2[i] = accel;
      pool.state[i] = nextState;
      pool.blinkerDir[i] = blinkerDir;
      pool.brakeLight[i] = speed <= 0.05 || accel < -0.35 ? 1.0 : 0.0;
      continue;
    }

    // B. Check Mandatory Courier Truck Yield for trailing/curbside scooters
    let mustYieldToTruck = false;
    let stopGapToTruckM = Number.POSITIVE_INFINITY;
    if (isScooter && truck !== null && truck.active && truckYieldTriggered) {
      const tc = Math.cos(truck.headingRad);
      const ts = Math.sin(truck.headingRad);
      const dxT = x - truck.x;
      const dzT = z - truck.z;
      const relLong = dxT * tc + dzT * ts; // negative when behind truck center
      const relLat = -dxT * ts + dzT * tc; // negative on right curb side of truck
      if (relLong <= truckHalfLen + 1.5 && relLong >= -26.0 && relLat <= 2.4 && relLat >= -6.0) {
        mustYieldToTruck = true;
        // Desired arrest line keeps >= 1.5m OBB clearance behind truck rear bumper
        const targetRearLine =
          -truckHalfLen - pool.halfLenM[i] - (M15_TRAFFIC_CONSTANTS.TRUCK_MIN_YIELD_CLEARANCE_M + 0.6);
        stopGapToTruckM = Math.max(0.0, targetRearLine - relLong);
      }
    }

    if (mustYieldToTruck && truck !== null) {
      releaseDaizhuanSlot(pool, i);
      nextState = SCOOTER_STATE_HAZARD_YIELD_TRUCK;
      const safeTargetSpeed =
        stopGapToTruckM <= 0.15
          ? 0.0
          : Math.min(desiredSpeed, Math.sqrt(2.0 * 3.2 * stopGapToTruckM));
      if (speed > safeTargetSpeed) {
        const reqDecel =
          stopGapToTruckM > 0.08
            ? Math.max(3.2, (speed * speed) / (2.0 * stopGapToTruckM))
            : 6.0;
        accel = -Math.min(6.0, reqDecel);
        speed = Math.max(0.0, speed + accel * dt);
      } else {
        accel = 0.0;
        speed = Math.min(speed, safeTargetSpeed);
      }
      const turnDelta = shortestAngleDeltaRad(heading, truck.headingRad);
      heading = wrapAngleRad(heading + clamp(turnDelta, -3.5 * dt, 3.5 * dt));
      const stepDist = Math.min(speed * dt, stopGapToTruckM);
      x += Math.cos(heading) * stepDist;
      z += Math.sin(heading) * stepDist;
      if (stopGapToTruckM <= 0.05) {
        speed = 0.0;
      }

      pool.posX[i] = x;
      pool.posZ[i] = z;
      pool.headingRad[i] = heading;
      pool.speedMps[i] = speed;
      pool.accelMps2[i] = accel;
      pool.state[i] = nextState;
      pool.blinkerDir[i] = 0;
      pool.brakeLight[i] = 1.0;
      continue;
    }

    // C. Two-Stage Left-Turn Box (機車待轉區) Approach into 4 staggered sub-slots
    if (
      isScooter &&
      pool.turnIntent[i] === TURN_INTENT_LEFT_DAIZHUAN &&
      daizhuanZoneActive &&
      box !== null
    ) {
      const boxC = Math.cos(box.approachHeadingRad);
      const boxS = Math.sin(box.approachHeadingRad);
      const dxBox = box.centerX - x;
      const dzBox = box.centerZ - z;
      const fwdToBoxCenter = dxBox * boxC + dzBox * boxS;

      if (
        prevState === SCOOTER_STATE_DAIZHUAN_APPROACH ||
        (fwdToBoxCenter > -1.8 && fwdToBoxCenter <= M15_TRAFFIC_CONSTANTS.DAIZHUAN_APPROACH_DIST_M)
      ) {
        const claimedSlot = claimFreeDaizhuanSlot(pool, i);
        if (claimedSlot >= 0) {
          computeDaizhuanSlotWorldPose(box, claimedSlot, pool.slotPoseScratch);
          const toSlotX = pool.slotPoseScratch.x - x;
          const toSlotZ = pool.slotPoseScratch.z - z;
          const distToSlot = Math.hypot(toSlotX, toSlotZ);
          const decel = M15_TRAFFIC_CONSTANTS.DAIZHUAN_DECEL_MPS2;

          // Verify scooter never cuts diagonally left across opposing lane before reaching box
          const latRelBox = -(x - box.centerX) * boxS + (z - box.centerZ) * boxC;
          if (latRelBox > 3.6 && fwdToBoxCenter > 3.0) {
            pool.diagonalLeftCutViolations += 1;
          }

          if (distToSlot <= Math.max(0.18, speed * dt + 0.04)) {
            x = pool.slotPoseScratch.x;
            z = pool.slotPoseScratch.z;
            heading = pool.slotPoseScratch.releaseHeadingRad;
            speed = 0.0;
            accel = -decel;
            nextState = SCOOTER_STATE_DAIZHUAN_BOX_WAIT;
            pool.boxWaitElapsedSec[i] = 0.0;
            blinkerDir = 1;
          } else {
            nextState = SCOOTER_STATE_DAIZHUAN_APPROACH;
            blinkerDir = -1; // right blinker while pulling right into the painted待轉區 box
            const vEnvelope = Math.sqrt(2.0 * decel * distToSlot);
            if (speed > vEnvelope) {
              accel = -decel;
              speed = Math.max(0.35, speed - decel * dt);
            } else {
              accel = Math.min(1.4, (vEnvelope - speed) / Math.max(dt, 0.016));
              speed = clamp(speed + accel * dt, 0.35, Math.min(desiredSpeed, vEnvelope));
            }
            const targetHeading = Math.atan2(toSlotZ, toSlotX);
            const blend = distToSlot < 1.8 ? 0.45 : 0.0;
            const blendedTarget =
              blend > 0.0
                ? wrapAngleRad(
                    targetHeading +
                      shortestAngleDeltaRad(targetHeading, pool.slotPoseScratch.releaseHeadingRad) *
                        blend,
                  )
                : targetHeading;
            const hDelta = shortestAngleDeltaRad(heading, blendedTarget);
            heading = wrapAngleRad(heading + clamp(hDelta, -6.5 * dt, 6.5 * dt));
            const moveStep = Math.min(distToSlot, speed * dt);
            x += (toSlotX / distToSlot) * moveStep;
            z += (toSlotZ / distToSlot) * moveStep;
          }

          pool.posX[i] = x;
          pool.posZ[i] = z;
          pool.headingRad[i] = heading;
          pool.speedMps[i] = speed;
          pool.accelMps2[i] = accel;
          pool.state[i] = nextState;
          pool.blinkerDir[i] = blinkerDir;
          pool.brakeLight[i] = accel < -0.25 || speed <= 0.05 ? 1.0 : 0.0;
          continue;
        }
      }
    }

    // D. Low-Speed Right-Curb Filtering vs Coastal Passing vs IDM Platooning
    const curbFilterEligible =
      isScooter &&
      (ctx.roadZoneMask & ZONE_NO_OVERTAKE_TUNNEL) === 0 &&
      ctx.mainLaneTrafficSpeedKmh < M15_TRAFFIC_CONSTANTS.CURB_FILTER_MAIN_LANE_MAX_KMH &&
      ctx.clearCurbWidthM >= M15_TRAFFIC_CONSTANTS.CURB_FILTER_MIN_CLEAR_WIDTH_M;

    findLeadVehicleInCorridorInto(
      pool,
      spatialHash,
      i,
      cRoad,
      sRoad,
      pool.halfWidM[i] + 0.35,
    );
    const leadGapM = pool.leadScratch[0];
    const approachRateMps = pool.leadScratch[1];

    let targetSpeed = desiredSpeed;
    let targetLatOffset = pool.baseLaneOffsetM[i];

    if (curbFilterEligible) {
      nextState = SCOOTER_STATE_CURB_FILTERING;
      const filterCapMps = M15_TRAFFIC_CONSTANTS.CURB_FILTER_MAX_SPEED_KMH * KMH_TO_MPS;
      targetSpeed = Math.min(desiredSpeed, filterCapMps);
      targetLatOffset = pool.baseLaneOffsetM[i] - 0.95;
      accel = computeIdmAccelerationMps2(speed, targetSpeed, leadGapM, approachRateMps, true);
      if (speed + accel * dt > filterCapMps) {
        accel = (filterCapMps - speed) / dt;
      }
    } else {
      const blockedBySlowerLead =
        Number.isFinite(leadGapM) &&
        leadGapM < 28.0 &&
        speed - approachRateMps < desiredSpeed * 0.84;

      const passingLaneShiftM = 3.2;
      const latToPassingLaneM =
        pool.baseLaneOffsetM[i] + passingLaneShiftM - pool.laneLateralOffsetM[i];
      const opposingTtcSec =
        blockedBySlowerLead || prevState === SCOOTER_STATE_COASTAL_OVERTAKE
          ? computeCorridorMinTtcSec(
              spatialHash,
              i,
              Math.max(160.0, ctx.sightDistanceM),
              latToPassingLaneM,
              pool.halfWidM[i] + 0.35,
              cRoad,
              sRoad,
            )
          : 0.0;

      const passPermitted = canExecuteCoastalOvertake(
        ctx.roadZoneMask,
        ctx.sightDistanceM,
        opposingTtcSec,
      );

      if (passPermitted && (blockedBySlowerLead || prevState === SCOOTER_STATE_COASTAL_OVERTAKE)) {
        nextState = SCOOTER_STATE_COASTAL_OVERTAKE;
        targetLatOffset = pool.baseLaneOffsetM[i] + passingLaneShiftM;
        targetSpeed = Math.min(desiredSpeed * 1.12, desiredSpeed + 3.0);
        blinkerDir = 1;
        accel = computeIdmAccelerationMps2(
          speed,
          targetSpeed,
          leadGapM,
          approachRateMps,
          isScooter,
        );
        const latShiftToBaseM = pool.baseLaneOffsetM[i] - pool.laneLateralOffsetM[i];
        const baseOccupied = isBaseLaneOccupiedBesideOvertaker(
          pool,
          spatialHash,
          i,
          cRoad,
          sRoad,
          latShiftToBaseM,
        );
        if (
          prevState === SCOOTER_STATE_COASTAL_OVERTAKE &&
          !baseOccupied &&
          Math.abs(pool.laneLateralOffsetM[i] - targetLatOffset) < 0.35
        ) {
          nextState = isScooter ? SCOOTER_STATE_CRUISE_SHOULDER : SCOOTER_STATE_IDM_PLATOON;
          targetLatOffset = pool.baseLaneOffsetM[i];
          blinkerDir = -1;
        }
      } else {
        targetLatOffset = pool.baseLaneOffsetM[i];
        if (Number.isFinite(leadGapM) && leadGapM < 55.0) {
          nextState = SCOOTER_STATE_IDM_PLATOON;
        } else {
          nextState = isScooter ? SCOOTER_STATE_CRUISE_SHOULDER : SCOOTER_STATE_IDM_PLATOON;
        }
        accel = computeIdmAccelerationMps2(
          speed,
          targetSpeed,
          leadGapM,
          approachRateMps,
          isScooter,
        );
      }
    }

    const prevLat = pool.laneLateralOffsetM[i];
    const newLat = moveTowards(prevLat, targetLatOffset, 2.4 * dt);
    const latStep = newLat - prevLat;
    pool.laneLateralOffsetM[i] = newLat;

    speed = clamp(speed + accel * dt, 0.0, curbFilterEligible ? 28.0 * KMH_TO_MPS : targetSpeed * 1.15);
    const latSteerAngle = speed > 0.4 ? Math.atan2(latStep / dt, speed) : 0.0;
    const desiredHeading = wrapAngleRad(ctx.corridorHeadingRad + clamp(latSteerAngle, -0.35, 0.35));
    const hDelta = shortestAngleDeltaRad(heading, desiredHeading);
    heading = wrapAngleRad(heading + clamp(hDelta, -4.2 * dt, 4.2 * dt));

    x += cRoad * (speed * dt) - sRoad * latStep;
    z += sRoad * (speed * dt) + cRoad * latStep;

    pool.posX[i] = x;
    pool.posZ[i] = z;
    pool.headingRad[i] = heading;
    pool.speedMps[i] = speed;
    pool.accelMps2[i] = accel;
    pool.state[i] = nextState;
    pool.blinkerDir[i] = blinkerDir;
    pool.brakeLight[i] = accel < -0.35 || (speed < 0.1 && Number.isFinite(leadGapM)) ? 1.0 : 0.0;
  }
}

/**
 * Packs brake intensity `[0..1]` and turn-blinker pulse state into a single normalized
 * `[0..1]` alpha float for single-draw thin-instance shader decoding:
 * - `[0.00..0.30]`: blinker off, brake `0..1`
 * - `[0.35..0.65]`: right blinker hot, brake `0..1`
 * - `[0.70..1.00]`: left blinker hot, brake `0..1`
 */
export function packInstanceSignalAlpha(
  brakeIntensity01: number,
  blinkerDir: number,
  blinkerHot: boolean,
): number {
  const brakeScaled = clamp01(brakeIntensity01) * 0.3;
  if (!blinkerHot || blinkerDir === 0) {
    return brakeScaled;
  }
  if (blinkerDir < 0) {
    return 0.35 + brakeScaled;
  }
  return 0.7 + brakeScaled;
}

export function unpackInstanceSignalAlpha(alpha: number): UnpackedInstanceSignal {
  const a = clamp01(alpha);
  if (a >= 0.68) {
    return {
      brakeIntensity: clamp01((a - 0.7) / 0.3),
      leftBlinkerHot: true,
      rightBlinkerHot: false,
    };
  }
  if (a >= 0.33) {
    return {
      brakeIntensity: clamp01((a - 0.35) / 0.3),
      leftBlinkerHot: false,
      rightBlinkerHot: true,
    };
  }
  return {
    brakeIntensity: clamp01(a / 0.3),
    leftBlinkerHot: false,
    rightBlinkerHot: false,
  };
}

/**
 * Writes active vehicle 4x4 column-major world matrices directly into `outMatrices16`
 * (`Float32Array(N * 16)`) and RGBA tint+brake+blinker signals into `outSignalsRgba4`
 * (`Float32Array(N * 4)`) with zero heap allocations.
 */
export function writeThinInstanceMatricesAndSignals(
  pool: TaiwanTrafficPool,
  outMatrices16: Float32Array,
  outSignalsRgba4: Float32Array,
  filterKind?: TrafficAgentKind,
): number {
  const maxByMatrix = Math.floor(outMatrices16.length / 16);
  const maxBySignal = Math.floor(outSignalsRgba4.length / 4);
  const capacity = Math.min(maxByMatrix, maxBySignal);
  if (capacity <= 0) {
    return 0;
  }

  const halfPeriod = 0.5 * M15_TRAFFIC_CONSTANTS.BLINKER_PERIOD_SEC;
  let written = 0;

  for (let i = 0; i < pool.maxAgents; i += 1) {
    if (pool.active[i] === 0) {
      continue;
    }
    if (filterKind !== undefined && pool.kind[i] !== filterKind) {
      continue;
    }

    const h = pool.headingRad[i];
    const ch = Math.cos(h);
    const sh = Math.sin(h);

    const mBase = written * 16;
    // Column 0 (forward X axis)
    outMatrices16[mBase + 0] = ch;
    outMatrices16[mBase + 1] = 0.0;
    outMatrices16[mBase + 2] = sh;
    outMatrices16[mBase + 3] = 0.0;
    // Column 1 (up Y axis)
    outMatrices16[mBase + 4] = 0.0;
    outMatrices16[mBase + 5] = 1.0;
    outMatrices16[mBase + 6] = 0.0;
    outMatrices16[mBase + 7] = 0.0;
    // Column 2 (right-handed Z axis: det = +1)
    outMatrices16[mBase + 8] = -sh;
    outMatrices16[mBase + 9] = 0.0;
    outMatrices16[mBase + 10] = ch;
    outMatrices16[mBase + 11] = 0.0;
    // Column 3 (world translation)
    outMatrices16[mBase + 12] = pool.posX[i];
    outMatrices16[mBase + 13] = pool.posY[i];
    outMatrices16[mBase + 14] = pool.posZ[i];
    outMatrices16[mBase + 15] = 1.0;

    const sBase = written * 4;
    const blinkerHot = pool.blinkerDir[i] !== 0 && pool.blinkerTimerSec[i] < halfPeriod;
    outSignalsRgba4[sBase + 0] = pool.tintR[i];
    outSignalsRgba4[sBase + 1] = pool.tintG[i];
    outSignalsRgba4[sBase + 2] = pool.tintB[i];
    outSignalsRgba4[sBase + 3] = packInstanceSignalAlpha(
      pool.brakeLight[i],
      pool.blinkerDir[i],
      blinkerHot,
    );

    written += 1;
    if (written >= capacity) {
      break;
    }
  }

  return written;
}
