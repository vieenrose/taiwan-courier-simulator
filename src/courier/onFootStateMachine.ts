/**
 * Seamless Cab <-> On-Foot State Machine, Stamina Model, Contextual E/F Interactable Resolver,
 * Diegetic PDA 2D Barcode Laser Alignment Timer (0.3 s within 0.35 m), and Drop-Photo Dry-Zone Verifier.
 */

import { COMPACT_VAN_SPEC } from './compactVanSpec.ts';
import {
  type Aabb2D,
  type Vec3,
  WET_DAMAGE_CLAIM_THRESHOLD_PCT,
  pointInAabb2D,
  vec3Distance,
  vec3HorizontalDistance,
} from './parcelSystem.ts';

// ---------------------------------------------------------------------------
// Cab <-> On-Foot State Machine & Stamina Model
// ---------------------------------------------------------------------------

export type CourierPresencePhase =
  | 'in_cab'
  | 'exiting_cab'
  | 'on_foot'
  | 'entering_cab';

export type OnFootCameraPerspective = 'first_person' | 'third_person';

export interface CourierCharacterCapsuleSpec {
  readonly radiusM: number;
  readonly heightM: number;
  readonly firstPersonEyeOffset: Vec3;
  readonly thirdPersonShoulderOffset: Vec3;
  readonly driverDoorExitLocalOffset: Vec3;
  readonly curbsideFallbackExitLocalOffset: Vec3;
  readonly cabDoorInteractRadiusM: number;
}

export const COURIER_CAPSULE_SPEC: CourierCharacterCapsuleSpec = {
  radiusM: 0.35,
  heightM: 1.75,
  firstPersonEyeOffset: { x: 0.0, y: 1.62, z: 0.08 },
  thirdPersonShoulderOffset: { x: 0.42, y: 1.78, z: -1.85 },
  // Taiwan LHD: driver exits on -X (left cab door)
  driverDoorExitLocalOffset: { x: -1.26, y: 0.0, z: 0.55 },
  curbsideFallbackExitLocalOffset: { x: 1.26, y: 0.0, z: 0.55 },
  cabDoorInteractRadiusM: 1.85,
} as const;

export const MAX_EXIT_CAB_SPEED_MPS = 0.5;
export const CAB_TRANSITION_DURATION_SEC = 0.55;
export const UPHILL_SPRINT_GRADE_THRESHOLD_PCT = 2.0;
export const STAIRS_HEAVY_CARRY_THRESHOLD_KG = 10.0;
export const STAMINA_RECOVERY_PER_SEC = 14.0;

export interface OnFootStateMachineState {
  readonly phase: CourierPresencePhase;
  readonly transitionProgress01: number;
  readonly playerPosition: Vec3;
  readonly playerYawRad: number;
  readonly cameraPerspective: OnFootCameraPerspective;
  readonly staminaPct: number;
}

export function createOnFootStateMachine(
  initialVanPosition: Vec3 = { x: 0, y: 0, z: 0 },
  initialVanYawRad: number = 0,
): OnFootStateMachineState {
  return {
    phase: 'in_cab',
    transitionProgress01: 0,
    playerPosition: initialVanPosition,
    playerYawRad: initialVanYawRad,
    cameraPerspective: 'first_person',
    staminaPct: 100,
  };
}

/** Transforms a vehicle-local offset (+X right, +Y up, +Z forward) into world space. */
export function localToWorldTransform(
  origin: Vec3,
  yawRad: number,
  localOffset: Vec3,
): Vec3 {
  const cos = Math.cos(yawRad);
  const sin = Math.sin(yawRad);
  return {
    x: Number((origin.x + localOffset.x * cos + localOffset.z * sin).toFixed(5)),
    y: Number((origin.y + localOffset.y).toFixed(5)),
    z: Number((origin.z - localOffset.x * sin + localOffset.z * cos).toFixed(5)),
  };
}

export function computeDriverExitSpawnWorldPos(
  vanPosition: Vec3,
  vanYawRad: number,
  driverSideBlocked: boolean = false,
): Vec3 {
  const offset = driverSideBlocked
    ? COURIER_CAPSULE_SPEC.curbsideFallbackExitLocalOffset
    : COURIER_CAPSULE_SPEC.driverDoorExitLocalOffset;
  return localToWorldTransform(vanPosition, vanYawRad, offset);
}

export interface CabTransitionAttemptResult {
  readonly accepted: boolean;
  readonly state: OnFootStateMachineState;
  readonly rejectionCode?:
    | 'speed_above_threshold'
    | 'parking_brake_not_set'
    | 'already_transitioning'
    | 'hands_not_empty'
    | 'too_far_from_cab_door';
  readonly messageZh: string;
}

export function requestExitCab(
  state: OnFootStateMachineState,
  vehicle: {
    readonly speedMps: number;
    readonly parkingBrakeOn: boolean;
    readonly vanPosition: Vec3;
    readonly vanYawRad: number;
    readonly driverDoorBlocked?: boolean;
  },
): CabTransitionAttemptResult {
  if (state.phase !== 'in_cab') {
    return {
      accepted: false,
      state,
      rejectionCode: 'already_transitioning',
      messageZh: '目前已不在駕駛座內',
    };
  }
  if (Math.abs(vehicle.speedMps) > MAX_EXIT_CAB_SPEED_MPS) {
    return {
      accepted: false,
      state,
      rejectionCode: 'speed_above_threshold',
      messageZh: '車速高於 0.5 m/s，請完全煞停後再下車',
    };
  }
  if (!vehicle.parkingBrakeOn) {
    return {
      accepted: false,
      state,
      rejectionCode: 'parking_brake_not_set',
      messageZh: '請先拉起手煞車再按 F 下車',
    };
  }

  const spawnPos = computeDriverExitSpawnWorldPos(
    vehicle.vanPosition,
    vehicle.vanYawRad,
    vehicle.driverDoorBlocked ?? false,
  );

  return {
    accepted: true,
    state: {
      ...state,
      phase: 'exiting_cab',
      transitionProgress01: 0,
      playerPosition: spawnPos,
      playerYawRad: vehicle.vanYawRad,
    },
    messageZh: '已拉妥手煞車，開門下車中',
  };
}

export function requestEnterCab(
  state: OnFootStateMachineState,
  context: {
    readonly vanPosition: Vec3;
    readonly vanYawRad: number;
    readonly carryingParcelCount: number;
    readonly pushingTrolley: boolean;
  },
): CabTransitionAttemptResult {
  if (state.phase !== 'on_foot') {
    return {
      accepted: false,
      state,
      rejectionCode: 'already_transitioning',
      messageZh: '目前非徒步狀態，無法上車',
    };
  }
  if (context.carryingParcelCount > 0 || context.pushingTrolley) {
    return {
      accepted: false,
      state,
      rejectionCode: 'hands_not_empty',
      messageZh: '請先將手中包裹或折疊手推車收納入艙再上車',
    };
  }

  const driverDoorWorld = computeDriverExitSpawnWorldPos(
    context.vanPosition,
    context.vanYawRad,
    false,
  );
  const dist = vec3HorizontalDistance(state.playerPosition, driverDoorWorld);
  if (dist > COURIER_CAPSULE_SPEC.cabDoorInteractRadiusM) {
    return {
      accepted: false,
      state,
      rejectionCode: 'too_far_from_cab_door',
      messageZh: '距離駕駛座車門太遠，請靠近左前車門再按 F 上車',
    };
  }

  return {
    accepted: true,
    state: {
      ...state,
      phase: 'entering_cab',
      transitionProgress01: 0,
    },
    messageZh: '開啟駕駛座車門上車中',
  };
}

export function toggleOnFootCameraPerspective(
  state: OnFootStateMachineState,
): OnFootStateMachineState {
  return {
    ...state,
    cameraPerspective:
      state.cameraPerspective === 'first_person'
        ? 'third_person'
        : 'first_person',
  };
}

export function computeActiveCameraRigOffsets(
  state: OnFootStateMachineState,
  vanPosition: Vec3,
  vanYawRad: number,
): {
  readonly localOffset: Vec3;
  readonly worldEyePosition: Vec3;
} {
  if (state.phase === 'in_cab') {
    const localOffset = COMPACT_VAN_SPEC.driverSeatEyeLocalOffset;
    return {
      localOffset,
      worldEyePosition: localToWorldTransform(vanPosition, vanYawRad, localOffset),
    };
  }

  const onFootLocal =
    state.cameraPerspective === 'first_person'
      ? COURIER_CAPSULE_SPEC.firstPersonEyeOffset
      : COURIER_CAPSULE_SPEC.thirdPersonShoulderOffset;

  if (state.phase === 'on_foot') {
    return {
      localOffset: onFootLocal,
      worldEyePosition: localToWorldTransform(
        state.playerPosition,
        state.playerYawRad,
        onFootLocal,
      ),
    };
  }

  const cabWorld = localToWorldTransform(
    vanPosition,
    vanYawRad,
    COMPACT_VAN_SPEC.driverSeatEyeLocalOffset,
  );
  const footWorld = localToWorldTransform(
    state.playerPosition,
    state.playerYawRad,
    onFootLocal,
  );
  const t =
    state.phase === 'exiting_cab'
      ? state.transitionProgress01
      : 1 - state.transitionProgress01;

  return {
    localOffset: onFootLocal,
    worldEyePosition: {
      x: Number((cabWorld.x + (footWorld.x - cabWorld.x) * t).toFixed(5)),
      y: Number((cabWorld.y + (footWorld.y - cabWorld.y) * t).toFixed(5)),
      z: Number((cabWorld.z + (footWorld.z - cabWorld.z) * t).toFixed(5)),
    },
  };
}

export interface OnFootMotionStepInput {
  readonly dtSeconds: number;
  readonly moveLocalVector?: Vec3;
  readonly effectiveSpeedMps?: number;
  readonly yawDeltaRad?: number;
  readonly isSprinting?: boolean;
  readonly slopeGradePct?: number;
  readonly isOnStairs?: boolean;
  readonly carriedWeightKg?: number;
  readonly vanPosition?: Vec3;
  readonly vanYawRad?: number;
}

/**
 * Advances cab exit/enter transitions, on-foot translation, and stamina.
 * Stamina drains ONLY when sprinting uphill (grade > 2%) or carrying > 10 kg on stairs
 * (never punitive on flat normal walking).
 */
export function stepOnFootStateMachine(
  state: OnFootStateMachineState,
  input: OnFootMotionStepInput,
): OnFootStateMachineState {
  const dt = Math.max(0, input.dtSeconds);
  if (dt === 0) {
    return state;
  }

  if (state.phase === 'exiting_cab') {
    const nextProg = Math.min(
      1,
      Number((state.transitionProgress01 + dt / CAB_TRANSITION_DURATION_SEC).toFixed(5)),
    );
    return {
      ...state,
      transitionProgress01: nextProg >= 1 ? 0 : nextProg,
      phase: nextProg >= 1 ? 'on_foot' : 'exiting_cab',
    };
  }

  if (state.phase === 'entering_cab') {
    const nextProg = Math.min(
      1,
      Number((state.transitionProgress01 + dt / CAB_TRANSITION_DURATION_SEC).toFixed(5)),
    );
    return {
      ...state,
      transitionProgress01: nextProg >= 1 ? 0 : nextProg,
      phase: nextProg >= 1 ? 'in_cab' : 'entering_cab',
      playerPosition:
        nextProg >= 1 && input.vanPosition !== undefined
          ? input.vanPosition
          : state.playerPosition,
      playerYawRad:
        nextProg >= 1 && input.vanYawRad !== undefined
          ? input.vanYawRad
          : state.playerYawRad,
    };
  }

  if (state.phase === 'in_cab') {
    const recovered = Math.min(
      100,
      Number((state.staminaPct + STAMINA_RECOVERY_PER_SEC * dt).toFixed(4)),
    );
    return {
      ...state,
      staminaPct: recovered,
      playerPosition: input.vanPosition ?? state.playerPosition,
      playerYawRad: input.vanYawRad ?? state.playerYawRad,
    };
  }

  const nextYaw = state.playerYawRad + (input.yawDeltaRad ?? 0);
  const grade = input.slopeGradePct ?? 0;
  const weightKg = input.carriedWeightKg ?? 0;
  const isSprinting = (input.isSprinting ?? false) && state.staminaPct > 0;
  const isOnStairs = input.isOnStairs ?? false;

  const sprintingUphill = isSprinting && grade > UPHILL_SPRINT_GRADE_THRESHOLD_PCT;
  const heavyStairsClimb = isOnStairs && weightKg > STAIRS_HEAVY_CARRY_THRESHOLD_KG;

  let nextStamina = state.staminaPct;
  if (sprintingUphill || heavyStairsClimb) {
    let drainPerSec = 0;
    if (sprintingUphill) {
      drainPerSec += 8.0 + (grade - UPHILL_SPRINT_GRADE_THRESHOLD_PCT) * 1.25;
    }
    if (heavyStairsClimb) {
      drainPerSec += 7.5 + (weightKg - STAIRS_HEAVY_CARRY_THRESHOLD_KG) * 0.85;
    }
    nextStamina = Math.max(
      0,
      Number((state.staminaPct - drainPerSec * dt).toFixed(4)),
    );
  } else {
    nextStamina = Math.min(
      100,
      Number((state.staminaPct + STAMINA_RECOVERY_PER_SEC * dt).toFixed(4)),
    );
  }

  let nextPos = state.playerPosition;
  if (input.moveLocalVector !== undefined) {
    const baseSpeed = input.effectiveSpeedMps ?? 4.5;
    const fatigueFactor = nextStamina <= 0 && (sprintingUphill || heavyStairsClimb) ? 0.65 : 1.0;
    const stepSpeed = baseSpeed * fatigueFactor;
    const stepLocal: Vec3 = {
      x: input.moveLocalVector.x * stepSpeed * dt,
      y: input.moveLocalVector.y * stepSpeed * dt,
      z: input.moveLocalVector.z * stepSpeed * dt,
    };
    nextPos = localToWorldTransform(state.playerPosition, nextYaw, stepLocal);
  }

  return {
    ...state,
    playerPosition: nextPos,
    playerYawRad: nextYaw,
    staminaPct: nextStamina,
  };
}

// ---------------------------------------------------------------------------
// Contextual E / F Interactable Resolver
// ---------------------------------------------------------------------------

export type CourierInteractableKind =
  | 'van_side_door'
  | 'van_rear_door'
  | 'trolley'
  | 'parcel'
  | 'doorbell'
  | 'intercom'
  | 'kiosk'
  | 'locker_slot'
  | 'guard_window'
  | 'pos_counter';

export interface WorldInteractableTarget {
  readonly id: string;
  readonly kind: CourierInteractableKind;
  readonly position: Vec3;
  readonly maxRangeM?: number;
  readonly customPromptZh?: string;
}

export interface ResolvedInteractionPrompt {
  readonly keyBinding: 'E' | 'F';
  readonly targetId: string;
  readonly kind: CourierInteractableKind | 'cab_enter_exit';
  readonly distanceM: number;
  readonly blockedByTwoHandCarry: boolean;
  readonly promptZh: string;
}

const DEFAULT_INTERACT_RANGE_M: Readonly<Record<CourierInteractableKind, number>> = {
  van_side_door: 1.9,
  van_rear_door: 2.1,
  trolley: 1.8,
  parcel: 1.75,
  doorbell: 1.6,
  intercom: 1.6,
  kiosk: 1.8,
  locker_slot: 1.75,
  guard_window: 2.2,
  pos_counter: 2.2,
};

const DEFAULT_INTERACT_LABEL_ZH: Readonly<Record<CourierInteractableKind, string>> = {
  van_side_door: '開關側滑門',
  van_rear_door: '開關上掀後尾門',
  trolley: '取放/推拉折疊手推車',
  parcel: '拿取/放置包裹',
  doorbell: '按透天厝門鈴',
  intercom: '呼叫住戶大廳對講機',
  kiosk: '操作智取櫃/e郵櫃主機',
  locker_slot: '放入包裹並關上格門',
  guard_window: '警衛室窗口簽收交寄',
  pos_counter: '超商POS櫃台交寄與退貨便點收',
};

function requiresFreeHandForInteractable(kind: CourierInteractableKind): boolean {
  switch (kind) {
    case 'parcel':
    case 'locker_slot':
    case 'guard_window':
    case 'pos_counter':
      return false;
    case 'van_side_door':
    case 'van_rear_door':
    case 'trolley':
    case 'doorbell':
    case 'intercom':
    case 'kiosk':
      return true;
  }
}

export function resolveContextualInteractable(params: {
  readonly state: OnFootStateMachineState;
  readonly lookForwardWorld: Vec3;
  readonly targets: readonly WorldInteractableTarget[];
  readonly pdaFree: boolean;
  readonly vanDriverDoorWorld?: Vec3;
  readonly handsEmpty?: boolean;
  readonly minLookDot?: number;
}): {
  readonly primaryE: ResolvedInteractionPrompt | null;
  readonly cabF: ResolvedInteractionPrompt | null;
} {
  const { state, lookForwardWorld, targets, pdaFree } = params;
  const minDot = params.minLookDot ?? 0.35;

  let cabF: ResolvedInteractionPrompt | null = null;
  if (state.phase === 'in_cab') {
    cabF = {
      keyBinding: 'F',
      targetId: 'CAB_DRIVER_SEAT',
      kind: 'cab_enter_exit',
      distanceM: 0,
      blockedByTwoHandCarry: false,
      promptZh: '[F] 拉手煞車並開門下車',
    };
    return { primaryE: null, cabF };
  }

  if (state.phase === 'on_foot' && params.vanDriverDoorWorld !== undefined) {
    const cabDist = vec3HorizontalDistance(
      state.playerPosition,
      params.vanDriverDoorWorld,
    );
    if (cabDist <= COURIER_CAPSULE_SPEC.cabDoorInteractRadiusM) {
      const blocked = !(params.handsEmpty ?? pdaFree);
      cabF = {
        keyBinding: 'F',
        targetId: 'CAB_DRIVER_DOOR',
        kind: 'cab_enter_exit',
        distanceM: Number(cabDist.toFixed(4)),
        blockedByTwoHandCarry: blocked,
        promptZh: blocked
          ? '[F] 雙手搬運中無法上車（請先收妥貨物/推車）'
          : '[F] 開門坐回駕駛座',
      };
    }
  }

  if (state.phase !== 'on_foot') {
    return { primaryE: null, cabF };
  }

  const fwdLen = Math.sqrt(
    lookForwardWorld.x * lookForwardWorld.x +
      lookForwardWorld.y * lookForwardWorld.y +
      lookForwardWorld.z * lookForwardWorld.z,
  );
  const fwd: Vec3 =
    fwdLen > 1e-6
      ? {
          x: lookForwardWorld.x / fwdLen,
          y: lookForwardWorld.y / fwdLen,
          z: lookForwardWorld.z / fwdLen,
        }
      : { x: Math.sin(state.playerYawRad), y: 0, z: Math.cos(state.playerYawRad) };

  const eyeOrigin: Vec3 = {
    x: state.playerPosition.x,
    y: state.playerPosition.y + COURIER_CAPSULE_SPEC.firstPersonEyeOffset.y * 0.75,
    z: state.playerPosition.z,
  };

  let bestScore = -Infinity;
  let bestPrompt: ResolvedInteractionPrompt | null = null;

  for (const target of targets) {
    const maxRange = target.maxRangeM ?? DEFAULT_INTERACT_RANGE_M[target.kind];
    const dist = vec3Distance(eyeOrigin, target.position);
    if (dist > maxRange) {
      continue;
    }

    let dot = 1.0;
    if (dist > 1e-4) {
      const dirX = (target.position.x - eyeOrigin.x) / dist;
      const dirY = (target.position.y - eyeOrigin.y) / dist;
      const dirZ = (target.position.z - eyeOrigin.z) / dist;
      dot = dirX * fwd.x + dirY * fwd.y + dirZ * fwd.z;
    }
    if (dot < minDot) {
      continue;
    }

    const score = dot * 2.0 - dist / maxRange;
    if (score > bestScore) {
      bestScore = score;
      const blocked = !pdaFree && requiresFreeHandForInteractable(target.kind);
      const baseText =
        target.customPromptZh ?? DEFAULT_INTERACT_LABEL_ZH[target.kind];
      bestPrompt = {
        keyBinding: 'E',
        targetId: target.id,
        kind: target.kind,
        distanceM: Number(dist.toFixed(4)),
        blockedByTwoHandCarry: blocked,
        promptZh: blocked
          ? `[E] ${baseText}（需先放下雙手包裹）`
          : `[E] ${baseText}`,
      };
    }
  }

  return {
    primaryE: bestPrompt,
    cabF,
  };
}

// ---------------------------------------------------------------------------
// PDA 2D Barcode Scanner Alignment Timer (0.3 s hold within 0.35 m distance)
// ---------------------------------------------------------------------------

export const PDA_SCAN_REQUIRED_HOLD_SEC = 0.3;
export const PDA_SCAN_MAX_DISTANCE_M = 0.35;
export const PDA_SCAN_MAX_ANGLE_DEG = 14.0;

export interface PdaBarcodeScannerState {
  readonly activeTargetId: string | null;
  readonly alignedHoldSec: number;
  readonly completedScanIds: readonly string[];
}

export function createPdaScannerState(): PdaBarcodeScannerState {
  return {
    activeTargetId: null,
    alignedHoldSec: 0,
    completedScanIds: [],
  };
}

export interface PdaScannerStepInput {
  readonly dtSeconds: number;
  readonly pdaRaised: boolean;
  readonly pdaFree: boolean;
  readonly targetBarcodeId: string | null;
  readonly distanceToLabelM: number;
  readonly crosshairAngleErrorDeg: number;
}

export interface PdaScannerStepResult {
  readonly state: PdaBarcodeScannerState;
  readonly isLaserAligned: boolean;
  readonly progress01: number;
  readonly scanJustCompleted: boolean;
  readonly beepTriggered: boolean;
}

export function stepPdaBarcodeScanner(
  prev: PdaBarcodeScannerState,
  input: PdaScannerStepInput,
): PdaScannerStepResult {
  const dt = Math.max(0, input.dtSeconds);

  const validAlignment =
    input.pdaRaised &&
    input.pdaFree &&
    input.targetBarcodeId !== null &&
    input.distanceToLabelM >= 0 &&
    input.distanceToLabelM <= PDA_SCAN_MAX_DISTANCE_M &&
    Math.abs(input.crosshairAngleErrorDeg) <= PDA_SCAN_MAX_ANGLE_DEG;

  if (!validAlignment || input.targetBarcodeId === null) {
    return {
      state: {
        ...prev,
        activeTargetId: null,
        alignedHoldSec: 0,
      },
      isLaserAligned: false,
      progress01: 0,
      scanJustCompleted: false,
      beepTriggered: false,
    };
  }

  const sameTarget = prev.activeTargetId === input.targetBarcodeId;
  const alreadyCompleted = prev.completedScanIds.includes(input.targetBarcodeId);
  if (alreadyCompleted) {
    return {
      state: {
        ...prev,
        activeTargetId: input.targetBarcodeId,
        alignedHoldSec: PDA_SCAN_REQUIRED_HOLD_SEC,
      },
      isLaserAligned: true,
      progress01: 1,
      scanJustCompleted: false,
      beepTriggered: false,
    };
  }

  const baseHold = sameTarget ? prev.alignedHoldSec : 0;
  const nextHold = Number((baseHold + dt).toFixed(5));
  const completedNow = nextHold >= PDA_SCAN_REQUIRED_HOLD_SEC;

  const nextCompleted = completedNow
    ? [...prev.completedScanIds, input.targetBarcodeId]
    : prev.completedScanIds;

  return {
    state: {
      activeTargetId: input.targetBarcodeId,
      alignedHoldSec: Math.min(PDA_SCAN_REQUIRED_HOLD_SEC, nextHold),
      completedScanIds: nextCompleted,
    },
    isLaserAligned: true,
    progress01: Math.min(
      1,
      Number((nextHold / PDA_SCAN_REQUIRED_HOLD_SEC).toFixed(4)),
    ),
    scanJustCompleted: completedNow,
    beepTriggered: completedNow,
  };
}

// ---------------------------------------------------------------------------
// Drop-Photo Dry-Zone Proof-of-Delivery (放置拍照存證) Verification Check
// ---------------------------------------------------------------------------

export interface DropPhotoVerificationInput {
  readonly parcelPosition: Vec3;
  readonly parcelMoisturePct: number;
  readonly drySafeZone: Aabb2D;
  readonly isRaining: boolean;
  readonly cameraPosition: Vec3;
  readonly cameraForward: Vec3;
  readonly housePlatePosition: Vec3;
  readonly cameraFovDeg?: number;
  readonly maxPhotoDistanceM?: number;
}

export interface DropPhotoVerificationResult {
  readonly verified: boolean;
  readonly insideDrySafeZone: boolean;
  readonly parcelFramed: boolean;
  readonly housePlateFramed: boolean;
  readonly failureCode?:
    | 'outside_dry_safe_zone'
    | 'exposed_rain_complaint'
    | 'parcel_already_wet'
    | 'parcel_out_of_frame'
    | 'house_plate_out_of_frame'
    | 'camera_too_far';
  readonly messageZh: string;
}

function isTargetInsideViewfinder(
  camPos: Vec3,
  camFwd: Vec3,
  targetPos: Vec3,
  halfFovRad: number,
  maxDistM: number,
): { readonly inRange: boolean; readonly inCone: boolean } {
  const dist = vec3Distance(camPos, targetPos);
  if (dist > maxDistM || dist < 0.2) {
    return { inRange: false, inCone: false };
  }
  const fLen = Math.sqrt(
    camFwd.x * camFwd.x + camFwd.y * camFwd.y + camFwd.z * camFwd.z,
  );
  if (fLen <= 1e-6) {
    return { inRange: true, inCone: false };
  }
  const dx = (targetPos.x - camPos.x) / dist;
  const dy = (targetPos.y - camPos.y) / dist;
  const dz = (targetPos.z - camPos.z) / dist;
  const dot = (dx * camFwd.x + dy * camFwd.y + dz * camFwd.z) / fLen;
  return {
    inRange: true,
    inCone: dot >= Math.cos(halfFovRad),
  };
}

export function verifyDropPhotoDryZone(
  input: DropPhotoVerificationInput,
): DropPhotoVerificationResult {
  const insideDrySafeZone = pointInAabb2D(
    input.parcelPosition,
    input.drySafeZone,
  );
  const fovDeg = input.cameraFovDeg ?? 62;
  const maxDistM = input.maxPhotoDistanceM ?? 4.5;
  const halfFovRad = ((fovDeg * 0.5) * Math.PI) / 180;

  const parcelView = isTargetInsideViewfinder(
    input.cameraPosition,
    input.cameraForward,
    input.parcelPosition,
    halfFovRad,
    maxDistM,
  );
  const plateView = isTargetInsideViewfinder(
    input.cameraPosition,
    input.cameraForward,
    input.housePlatePosition,
    halfFovRad,
    maxDistM,
  );

  if (!insideDrySafeZone) {
    return {
      verified: false,
      insideDrySafeZone: false,
      parcelFramed: parcelView.inCone,
      housePlateFramed: plateView.inCone,
      failureCode: input.isRaining
        ? 'exposed_rain_complaint'
        : 'outside_dry_safe_zone',
      messageZh: input.isRaining
        ? '雨天露天放置警告：包裹未置於採光罩/騎樓遮雨區，將觸發雨淋客訴'
        : '包裹未放置於指定採光罩/鞋櫃乾燥安全區內',
    };
  }

  if (input.parcelMoisturePct >= WET_DAMAGE_CLAIM_THRESHOLD_PCT) {
    return {
      verified: false,
      insideDrySafeZone: true,
      parcelFramed: parcelView.inCone,
      housePlateFramed: plateView.inCone,
      failureCode: 'parcel_already_wet',
      messageZh: '外箱濕損值過高，無法以放置拍照完成無瑕簽收',
    };
  }

  if (!parcelView.inRange || !plateView.inRange) {
    return {
      verified: false,
      insideDrySafeZone: true,
      parcelFramed: parcelView.inCone,
      housePlateFramed: plateView.inCone,
      failureCode: 'camera_too_far',
      messageZh: '拍照距離過遠或過近(需在 0.2m–4.5m 內同時拍入包裹與門牌)',
    };
  }

  if (!parcelView.inCone) {
    return {
      verified: false,
      insideDrySafeZone: true,
      parcelFramed: false,
      housePlateFramed: plateView.inCone,
      failureCode: 'parcel_out_of_frame',
      messageZh: 'PDA取景框未完整對準包裹',
    };
  }

  if (!plateView.inCone) {
    return {
      verified: false,
      insideDrySafeZone: true,
      parcelFramed: true,
      housePlateFramed: false,
      failureCode: 'house_plate_out_of_frame',
      messageZh: 'PDA取景框需同時拍入門牌號碼/玄關特徵以資存證',
    };
  }

  return {
    verified: true,
    insideDrySafeZone: true,
    parcelFramed: true,
    housePlateFramed: true,
    messageZh: '放置採光罩安全區拍照存證成功',
  };
}
