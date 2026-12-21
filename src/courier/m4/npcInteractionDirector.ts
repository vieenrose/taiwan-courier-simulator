import type {
  HandoffStage,
  NpcAgentInput,
  NpcAnimationState,
  NpcMicroInteractionState,
  Vec2XZ,
  Vec3,
} from './types.ts';

export const NPC_FACING_TURN_RADIUS_M = 8.5 as const;
export const CVS_SLIDING_DOOR_SENSOR_RADIUS_M = 3.6 as const;
export const CVS_SLIDING_DOOR_FULL_OPEN_RADIUS_M = 1.1 as const;

const NPC_FACING_FULL_LOCK_RADIUS_M = 1.8;

function cleanZero(value: number): number {
  return value === 0 ? 0 : value;
}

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

function smoothstepRange(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) {
    return x >= edge1 ? 1 : 0;
  }
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function shortestAngleDeltaRad(fromRad: number, toRad: number): number {
  const twoPi = Math.PI * 2;
  const raw = ((toRad - fromRad + Math.PI) % twoPi + twoPi) % twoPi - Math.PI;
  return cleanZero(raw);
}

function wrapAnglePi(angleRad: number): number {
  const twoPi = Math.PI * 2;
  const wrapped = ((angleRad + Math.PI) % twoPi + twoPi) % twoPi - Math.PI;
  return cleanZero(wrapped);
}

function computeDeterministicPhaseSeed(npcId: string): number {
  let hash = 2166136261;
  for (let i = 0; i < npcId.length; i += 1) {
    hash ^= npcId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const normalized01 = (hash >>> 0) / 4294967295;
  return normalized01 * Math.PI * 2;
}

function selectNpcAnimationState(
  npc: NpcAgentInput,
  isActiveStop: boolean,
  handoffStage: HandoffStage,
  distanceToCourierM: number,
): NpcAnimationState {
  if (npc.role === 'cvs_walker') {
    return 'cvs_door_walk';
  }
  if (!isActiveStop) {
    return npc.role === 'guard' && distanceToCourierM < NPC_FACING_TURN_RADIUS_M
      ? 'hold_clipboard'
      : 'idle_breathe';
  }

  switch (handoffStage) {
    case 'idle':
      return 'idle_breathe';
    case 'approaching':
      if (npc.role === 'guard') {
        return 'hold_clipboard';
      }
      return distanceToCourierM <= 12.0 ? 'wave_greeting' : 'idle_breathe';
    case 'greeting':
      return 'wave_greeting';
    case 'scanning':
      return 'hold_clipboard';
    case 'accepted':
      return 'accept_parcel_bow';
  }
}

function computeDoorApertureFromDistance(distanceM: number): number {
  if (!Number.isFinite(distanceM) || distanceM >= CVS_SLIDING_DOOR_SENSOR_RADIUS_M) {
    return 0;
  }
  if (distanceM <= CVS_SLIDING_DOOR_FULL_OPEN_RADIUS_M) {
    return 1;
  }
  const closingProgress = smoothstepRange(
    CVS_SLIDING_DOOR_FULL_OPEN_RADIUS_M,
    CVS_SLIDING_DOOR_SENSOR_RADIUS_M,
    distanceM,
  );
  return cleanZero(clamp(1 - closingProgress, 0, 1));
}

export function stepNpcMicroInteractions(
  npcs: readonly NpcAgentInput[],
  playerPosXZ: Vec2XZ,
  activeStopId: string | null,
  handoffStage: HandoffStage,
  timeSec: number,
): readonly NpcMicroInteractionState[] {
  const safeTime = Number.isFinite(timeSec) ? Math.max(0, timeSec) : 0;
  const px = Number.isFinite(playerPosXZ.x) ? playerPosXZ.x : 0;
  const pz = Number.isFinite(playerPosXZ.z) ? playerPosXZ.z : 0;

  return npcs.map((npc): NpcMicroInteractionState => {
    const phaseSeed = computeDeterministicPhaseSeed(npc.npcId);
    const baseDistToCourier = cleanZero(
      Math.hypot(px - npc.positionXZ.x, pz - npc.positionXZ.z),
    );
    const isActiveStop = activeStopId !== null && npc.stopId === activeStopId;
    const animationState = selectNpcAnimationState(
      npc,
      isActiveStop,
      handoffStage,
      baseDistToCourier,
    );

    let armRaiseRad = 0;
    let torsoPitchRad = 0;
    let headBobY = 0;
    let walkOffsetLocal: Vec3 = { x: 0, y: 0, z: 0 };

    switch (animationState) {
      case 'idle_breathe': {
        const breatheWave = Math.sin(safeTime * 2.1 + phaseSeed);
        armRaiseRad = cleanZero(0.04 * Math.sin(safeTime * 1.4 + phaseSeed));
        torsoPitchRad = cleanZero(0.018 * breatheWave);
        headBobY = cleanZero(0.012 * breatheWave);
        break;
      }
      case 'wave_greeting': {
        armRaiseRad = cleanZero(1.85 + 0.32 * Math.sin(safeTime * 5.6 + phaseSeed));
        torsoPitchRad = cleanZero(-0.025 + 0.015 * Math.sin(safeTime * 2.8 + phaseSeed));
        headBobY = cleanZero(0.018 * Math.sin(safeTime * 3.4 + phaseSeed));
        break;
      }
      case 'hold_clipboard': {
        const steadyBreath = Math.sin(safeTime * 1.8 + phaseSeed);
        armRaiseRad = cleanZero(1.12 + 0.03 * steadyBreath);
        torsoPitchRad = cleanZero(0.085 + 0.012 * steadyBreath);
        headBobY = cleanZero(0.008 * steadyBreath);
        break;
      }
      case 'accept_parcel_bow': {
        const bowPulse01 = 0.5 + 0.5 * Math.sin(safeTime * 3.0 + phaseSeed);
        armRaiseRad = cleanZero(0.78 + 0.05 * bowPulse01);
        torsoPitchRad = cleanZero(0.32 + 0.1 * bowPulse01);
        headBobY = cleanZero(-0.032 - 0.018 * bowPulse01);
        break;
      }
      case 'cvs_door_walk': {
        const stridePhase = safeTime * 3.6 + phaseSeed;
        const patrolOffsetZ = cleanZero(4.4 * Math.sin(safeTime * 0.65));
        const lateralSwayX = cleanZero(0.03 * Math.cos(stridePhase));
        armRaiseRad = cleanZero(0.38 * Math.sin(stridePhase));
        torsoPitchRad = 0.045;
        headBobY = cleanZero(0.026 * Math.abs(Math.sin(stridePhase)));
        walkOffsetLocal = {
          x: lateralSwayX,
          y: 0,
          z: patrolOffsetZ,
        };
        break;
      }
    }

    const sinYaw = Math.sin(npc.defaultYawRad);
    const cosYaw = Math.cos(npc.defaultYawRad);
    const worldNpcX = npc.positionXZ.x + walkOffsetLocal.x * cosYaw + walkOffsetLocal.z * sinYaw;
    const worldNpcZ = npc.positionXZ.z - walkOffsetLocal.x * sinYaw + walkOffsetLocal.z * cosYaw;

    const distanceToCourierM = cleanZero(Math.hypot(px - worldNpcX, pz - worldNpcZ));

    let facingYawRad = npc.defaultYawRad;
    if (distanceToCourierM < NPC_FACING_TURN_RADIUS_M && distanceToCourierM > 1e-6) {
      const targetYawRad = Math.atan2(px - worldNpcX, pz - worldNpcZ);
      const turnWeight01 =
        1 -
        smoothstepRange(
          NPC_FACING_FULL_LOCK_RADIUS_M,
          NPC_FACING_TURN_RADIUS_M,
          distanceToCourierM,
        );
      const deltaYaw = shortestAngleDeltaRad(npc.defaultYawRad, targetYawRad);
      facingYawRad = wrapAnglePi(npc.defaultYawRad + deltaYaw * turnWeight01);
    }

    const doorAnchorXZ: Vec2XZ | null =
      npc.cvsDoorPosXZ !== undefined
        ? npc.cvsDoorPosXZ
        : npc.role === 'cvs_walker'
          ? npc.positionXZ
          : null;

    let cvsDoorAperture01 = 0;
    if (doorAnchorXZ !== null) {
      const courierDoorDistM = Math.hypot(px - doorAnchorXZ.x, pz - doorAnchorXZ.z);
      const walkerDoorDistM =
        animationState === 'cvs_door_walk'
          ? Math.hypot(worldNpcX - doorAnchorXZ.x, worldNpcZ - doorAnchorXZ.z)
          : Number.POSITIVE_INFINITY;
      cvsDoorAperture01 = computeDoorApertureFromDistance(
        Math.min(courierDoorDistM, walkerDoorDistM),
      );
    }

    return {
      npcId: npc.npcId,
      stopId: npc.stopId,
      animationState,
      distanceToCourierM,
      facingYawRad,
      armRaiseRad,
      torsoPitchRad,
      headBobY,
      walkOffsetLocal,
      cvsDoorAperture01,
    };
  });
}
