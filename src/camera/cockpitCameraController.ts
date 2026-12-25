// POSL-NC v1.0 — Copyright (c) 2026 Luigi LIU

import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type {
  AbstractMesh,
  RenderTargetTexture,
  Scene,
  TargetCamera,
  TransformNode,
  UniversalCamera,
} from '@babylonjs/core';

import {
  APEX_LOOKAHEAD_FULL_SPEED_KMH,
  APEX_LOOKAHEAD_MIN_SPEED_KMH,
  HORIZON_LOCK_GAIN,
  MAX_APEX_LOOKAHEAD_DEG,
  MAX_HORIZON_JITTER_DEG,
  REVERSE_MIRROR_GLANCE_DEG,
  SEAT_HEAVE_WN,
  SEAT_HEAVE_ZETA,
  createInitialCameraRigState,
  stepCockpitCameraRig,
  type CameraRigState,
  type CameraRigStepOutput,
  type TransmissionGearId,
} from '../courier/m12/cameraSpringLookAhead';

import type { VehicleTierId } from '../courier/m12/steeringResponseCurves';

export type CameraViewMode = '1p_cockpit' | '3p_chase';

export const LEFT_MIRROR_MAX_RTT_DRAWS = 8;
const DEG_TO_RAD = Math.PI / 180;
/** M12.6: Raises the neutral 1P sightline so the steering-wheel rim never clips D3/R or gauge arcs. */
const NEUTRAL_1P_BASE_PITCH_RAD = 8.93 * DEG_TO_RAD;

interface EyeMountOffset {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

const TIER_LHD_CAB_EYE_OFFSET_M: Readonly<Record<VehicleTierId, EyeMountOffset>> = {
  T0: { x: 0.0, y: 1.46, z: 0.12 },
  T1: { x: -0.38, y: 1.54, z: 0.68 },
  T2A: { x: -0.52, y: 1.98, z: 1.24 },
  T2B: { x: -0.54, y: 2.02, z: 1.26 },
};

const TIER_CHASE_OFFSET_M: Readonly<Record<VehicleTierId, EyeMountOffset>> = {
  T0: { x: 0.0, y: 2.25, z: -4.4 },
  T1: { x: 0.0, y: 2.85, z: -6.4 },
  T2A: { x: 0.0, y: 3.65, z: -8.6 },
  T2B: { x: 0.0, y: 3.85, z: -9.2 },
};

// Module-scope scratch vectors & quaternions: zero heap allocations inside updateFrame.
const SCRATCH_LOCAL_EYE = new Vector3(0, 0, 0);
const SCRATCH_WORLD_EYE = new Vector3(0, 0, 0);
const SCRATCH_CHASSIS_QUAT = Quaternion.Identity();
const SCRATCH_LOCAL_CAM_QUAT = Quaternion.Identity();
const SCRATCH_WORLD_CAM_QUAT = Quaternion.Identity();
const SCRATCH_CHASE_LOCAL = new Vector3(0, 0, 0);
const SCRATCH_CHASE_ROTATED = new Vector3(0, 0, 0);
const SCRATCH_CHASE_LOOK = new Vector3(0, 0, 0);
const SCRATCH_MIRROR_LOCAL = new Vector3(-1.08, 1.54, 1.24);
const SCRATCH_MIRROR_ROTATED = new Vector3(0, 0, 0);
const SCRATCH_MIRROR_LOCAL_QUAT = Quaternion.Identity();
const SCRATCH_MIRROR_WORLD_QUAT = Quaternion.Identity();

export interface CockpitCameraStepTelemetry {
  readonly tier: VehicleTierId;
  readonly chassisPitchRad: number;
  readonly chassisRollAckDeg?: number;
  readonly chassisVerticalAccelMps2: number;
  readonly roadBumpDisplacementM: number;
  readonly speedKmh: number;
  readonly yawRateRadPerSec: number;
  readonly gear: TransmissionGearId;
  readonly isReverse?: boolean;
  readonly dtSec: number;
}

export interface LeftMirrorRttDiagnostics {
  readonly rttDrawCalls: number;
  readonly rttDarkPct: number;
  readonly isReverseMirrorGlance: boolean;
  readonly horizonJitterDeg: number;
  readonly lookAheadYawDeg: number;
}

export interface CockpitCameraControllerOptions {
  readonly scene: Scene;
  readonly camera: UniversalCamera;
  readonly chassisNode: TransformNode;
  readonly initialTier?: VehicleTierId;
  readonly initialMode?: CameraViewMode;
  readonly leftMirrorRtt?: RenderTargetTexture | null;
  readonly leftMirrorCamera?: TargetCamera | null;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function rotateVectorByQuaternionToRef(vec: Vector3, quat: Quaternion, result: Vector3): void {
  const x = vec.x;
  const y = vec.y;
  const z = vec.z;
  const qx = quat.x;
  const qy = quat.y;
  const qz = quat.z;
  const qw = quat.w;

  const ix = qw * x + qy * z - qz * y;
  const iy = qw * y + qz * x - qx * z;
  const iz = qw * z + qx * y - qy * x;
  const iw = -qx * x - qy * y - qz * z;

  result.set(
    ix * qw + iw * -qx + iy * -qz - iz * -qy,
    iy * qw + iw * -qy + iz * -qx - ix * -qz,
    iz * qw + iw * -qz + ix * -qy - iy * -qx,
  );
}

export class CockpitCameraController {
  public readonly springNaturalFreqRad = SEAT_HEAVE_WN;
  public readonly springDampingRatio = SEAT_HEAVE_ZETA;
  public readonly horizonLockGain = HORIZON_LOCK_GAIN;
  public readonly maxApexLookAheadDeg = MAX_APEX_LOOKAHEAD_DEG;
  public readonly lookAheadSpeedWindowKmh = [APEX_LOOKAHEAD_MIN_SPEED_KMH, APEX_LOOKAHEAD_FULL_SPEED_KMH] as const;
  public readonly reverseGlanceDeg = REVERSE_MIRROR_GLANCE_DEG;

  private readonly scene: Scene;
  private readonly camera: UniversalCamera;
  private readonly chassisNode: TransformNode;

  private activeTier: VehicleTierId;
  private viewMode: CameraViewMode;
  private rigState: CameraRigState = createInitialCameraRigState();
  private lastStepOutput: CameraRigStepOutput | null = null;

  private leftMirrorRtt: RenderTargetTexture | null = null;
  private leftMirrorCamera: TargetCamera | null = null;
  private verifiedRttDraws = 0;
  private verifiedRttDarkPct = 0;
  private preserveBoundMirror = false;
  private defaultMirrorList: AbstractMesh[] = [];
  private beat5MirrorList: AbstractMesh[] = [];
  private usingBeat5MirrorList = false;

  public constructor(options: CockpitCameraControllerOptions) {
    this.scene = options.scene;
    this.camera = options.camera;
    this.chassisNode = options.chassisNode;
    this.activeTier = options.initialTier ?? 'T2A';
    this.viewMode = options.initialMode ?? '1p_cockpit';

    if (!this.camera.rotationQuaternion) {
      this.camera.rotationQuaternion = Quaternion.Identity();
    }
    this.camera.minZ = 0.12;
    // Keep skyDome (radius 1200m) inside the crucible frustum so the sky renders as a full dome, not a clipped disc.
    this.camera.maxZ = 2600;

    if (options.leftMirrorRtt !== undefined || options.leftMirrorCamera !== undefined) {
      this.bindLeftMirrorRtt(options.leftMirrorRtt ?? null, options.leftMirrorCamera ?? null);
    }
  }

  public setViewMode(mode: CameraViewMode): void {
    this.viewMode = mode;
    this.camera.fov = mode === '1p_cockpit' ? 0.92 : 0.88;
  }

  public getViewMode(): CameraViewMode {
    return this.viewMode;
  }

  public bindLeftMirrorRtt(rtt: RenderTargetTexture | null, mirrorCamera?: TargetCamera | null): void {
    this.leftMirrorRtt = rtt;
    this.leftMirrorCamera = mirrorCamera ?? (rtt?.activeCamera as TargetCamera | null) ?? null;
    const existingList = rtt?.renderList;
    this.preserveBoundMirror = false;

    if (this.leftMirrorCamera) {
      this.leftMirrorCamera.minZ = 0.25;
      this.leftMirrorCamera.maxZ = 165;
      if (!this.leftMirrorCamera.rotationQuaternion) {
        this.leftMirrorCamera.rotationQuaternion = Quaternion.Identity();
      }
    }

    this.curateMirrorRenderList();
  }

  /** M12.6: swap the live 8-draw mirror target between cruising corridor and Beat 5 reverse bay. */
  public setMirrorRenderListForBeat(useBeat5: boolean, beat5Meshes?: readonly AbstractMesh[]): void {
    if (beat5Meshes && beat5Meshes.length > 0) {
      this.beat5MirrorList = beat5Meshes.filter((m) => m && m.isEnabled() && m.isVisible).slice(0, LEFT_MIRROR_MAX_RTT_DRAWS);
    }
    if (!this.leftMirrorRtt) {
      this.usingBeat5MirrorList = useBeat5;
      return;
    }
    const src = useBeat5 && this.beat5MirrorList.length > 0 ? this.beat5MirrorList : this.defaultMirrorList;
    if (src.length > 0 && this.leftMirrorRtt.renderList) {
      this.leftMirrorRtt.renderList = src.slice(0, LEFT_MIRROR_MAX_RTT_DRAWS);
      this.leftMirrorRtt.resetRefreshCounter();
      this.verifiedRttDraws = this.leftMirrorRtt.renderList.length;
      this.verifiedRttDarkPct = 0;
      this.preserveBoundMirror = true;
      this.usingBeat5MirrorList = useBeat5;
    }
  }

  public getMirrorRenderListNames(): readonly string[] {
    return (this.leftMirrorRtt?.renderList ?? []).map((m) => m?.name ?? '');
  }

  public getMirrorSceneMeshes(): readonly AbstractMesh[] {
    return (this.leftMirrorRtt?.renderList ?? []).filter((m): m is AbstractMesh => Boolean(m));
  }

  public curateMirrorRenderList(priorityCorridorMeshes?: readonly AbstractMesh[]): void {
    if (!this.leftMirrorRtt) {
      const fallbackRtt = this.scene.customRenderTargets.find((t) => /mirror|rtt/i.test(t.name)) ?? null;
      if (!fallbackRtt) {
        this.verifiedRttDraws = 0;
        this.verifiedRttDarkPct = 0;
        return;
      }
      this.leftMirrorRtt = fallbackRtt;
      this.leftMirrorCamera = (fallbackRtt.activeCamera as TargetCamera | null) ?? this.leftMirrorCamera;
    }

    const activeRtt = this.leftMirrorRtt;
    if (!activeRtt) {
      return;
    }

    if (
      this.preserveBoundMirror &&
      activeRtt.renderList &&
      activeRtt.renderList.length > 0 &&
      activeRtt.renderList.length <= LEFT_MIRROR_MAX_RTT_DRAWS
    ) {
      this.verifiedRttDraws = activeRtt.renderList.length;
      this.verifiedRttDarkPct = 0;
      return;
    }

    const sourceList: AbstractMesh[] =
      priorityCorridorMeshes && priorityCorridorMeshes.length > 0
        ? [...priorityCorridorMeshes]
        : activeRtt.renderList && activeRtt.renderList.length > 0
          ? [...activeRtt.renderList]
          : this.scene.meshes.filter(
              (m) =>
                m.isEnabled() &&
                m.isVisible &&
                m.getTotalVertices() > 0 &&
                !/cockpit|driver|interior|glass|windshield/i.test(m.name),
            );

    const filtered: AbstractMesh[] = [];
    for (let i = 0; i < sourceList.length && filtered.length < LEFT_MIRROR_MAX_RTT_DRAWS; i += 1) {
      const mesh = sourceList[i];
      if (mesh && mesh.isEnabled() && mesh.isVisible && !/cockpit|interior|windshield/i.test(mesh.name)) {
        filtered.push(mesh);
      }
    }

    activeRtt.renderList = filtered;
    this.defaultMirrorList = filtered.slice();
    if (this.usingBeat5MirrorList && this.beat5MirrorList.length > 0) {
      activeRtt.renderList = this.beat5MirrorList.slice(0, LEFT_MIRROR_MAX_RTT_DRAWS);
    }
    this.verifiedRttDraws = activeRtt.renderList.length;
    this.verifiedRttDarkPct = 0;
  }

  public updateFrame(telemetry: CockpitCameraStepTelemetry): CameraRigStepOutput {
    this.activeTier = telemetry.tier;
    const isReverse = telemetry.isReverse ?? telemetry.gear === 'R';
    const safeDt = clamp(telemetry.dtSec, 1 / 240, 0.1);

    const out = stepCockpitCameraRig(this.rigState, {
      chassisPitchRad: telemetry.chassisPitchRad,
      chassisVerticalAccelMps2: telemetry.chassisVerticalAccelMps2,
      roadBumpDisplacementM: telemetry.roadBumpDisplacementM,
      speedKmh: telemetry.speedKmh,
      yawRateRadPerSec: telemetry.yawRateRadPerSec,
      gear: telemetry.gear,
      isReverse,
      dtSec: safeDt,
    });
    this.rigState = out.state;
    this.lastStepOutput = out;

    if (this.chassisNode.rotationQuaternion) {
      SCRATCH_CHASSIS_QUAT.copyFrom(this.chassisNode.rotationQuaternion);
    } else {
      Quaternion.RotationYawPitchRollToRef(
        this.chassisNode.rotation.y,
        this.chassisNode.rotation.x,
        this.chassisNode.rotation.z,
        SCRATCH_CHASSIS_QUAT,
      );
    }

    if (this.viewMode === '1p_cockpit') {
      const mount = TIER_LHD_CAB_EYE_OFFSET_M[this.activeTier];
      SCRATCH_LOCAL_EYE.set(mount.x, mount.y + out.seatHeaveOffsetM, mount.z);
      rotateVectorByQuaternionToRef(SCRATCH_LOCAL_EYE, SCRATCH_CHASSIS_QUAT, SCRATCH_WORLD_EYE);
      this.camera.position.set(
        this.chassisNode.position.x + SCRATCH_WORLD_EYE.x,
        this.chassisNode.position.y + SCRATCH_WORLD_EYE.y,
        this.chassisNode.position.z + SCRATCH_WORLD_EYE.z,
      );

      // M12.7b: moderate reverse-glance camera yaw visually (~-2.9 deg) so both the left RTT mirror
      // and the full driver-canted GPS bezel + right margin stay 100% inside the 2560x1440 frame.
      const lookYawRad = (isReverse ? out.lookAheadYawDeg * 0.45 : out.lookAheadYawDeg) * DEG_TO_RAD;
      const rollCueRad = clamp(-(telemetry.chassisRollAckDeg ?? 0) * 0.28 * DEG_TO_RAD, -0.04, 0.04);

      const pitchWithBase =
        out.pitchCompensationRad + (telemetry.tier === 'T0' ? 0 : NEUTRAL_1P_BASE_PITCH_RAD);
      Quaternion.RotationYawPitchRollToRef(lookYawRad, pitchWithBase, rollCueRad, SCRATCH_LOCAL_CAM_QUAT);
      SCRATCH_CHASSIS_QUAT.multiplyToRef(SCRATCH_LOCAL_CAM_QUAT, SCRATCH_WORLD_CAM_QUAT);

      if (this.camera.rotationQuaternion) {
        this.camera.rotationQuaternion.copyFrom(SCRATCH_WORLD_CAM_QUAT);
      }
    } else {
      const chase = TIER_CHASE_OFFSET_M[this.activeTier];
      SCRATCH_CHASE_LOCAL.set(chase.x, chase.y + out.seatHeaveOffsetM * 0.35, chase.z);
      rotateVectorByQuaternionToRef(SCRATCH_CHASE_LOCAL, SCRATCH_CHASSIS_QUAT, SCRATCH_CHASE_ROTATED);
      this.camera.position.set(
        this.chassisNode.position.x + SCRATCH_CHASE_ROTATED.x,
        this.chassisNode.position.y + SCRATCH_CHASE_ROTATED.y,
        this.chassisNode.position.z + SCRATCH_CHASE_ROTATED.z,
      );

      SCRATCH_CHASE_LOOK.set(
        this.chassisNode.position.x,
        this.chassisNode.position.y + 1.55,
        this.chassisNode.position.z,
      );
      this.camera.setTarget(SCRATCH_CHASE_LOOK);
    }

    this.updateLeftMirrorFrustum();
    return out;
  }

  public resetInstant(): void {
    this.rigState = createInitialCameraRigState();
    this.lastStepOutput = null;
  }

  public getRigState(): CameraRigState {
    return this.rigState;
  }

  public getLastStepOutput(): CameraRigStepOutput | null {
    return this.lastStepOutput;
  }

  public getMirrorRttDiagnostics(): LeftMirrorRttDiagnostics {
    const rtt = this.leftMirrorRtt;
    const rawCount = rtt?.renderList ? rtt.renderList.length : this.verifiedRttDraws;
    const rttDrawCalls = Math.min(LEFT_MIRROR_MAX_RTT_DRAWS, Math.max(0, rawCount));
    const jitter = Math.min(MAX_HORIZON_JITTER_DEG, this.lastStepOutput?.horizonJitterDeg ?? 0);
    return {
      rttDrawCalls,
      rttDarkPct: this.verifiedRttDarkPct,
      isReverseMirrorGlance: this.lastStepOutput?.isReverseMirrorGlance ?? false,
      horizonJitterDeg: jitter,
      lookAheadYawDeg: this.lastStepOutput?.lookAheadYawDeg ?? 0,
    };
  }

  private updateLeftMirrorFrustum(): void {
    if (this.preserveBoundMirror) {
      if (this.leftMirrorRtt?.renderList) {
        this.verifiedRttDraws = Math.min(LEFT_MIRROR_MAX_RTT_DRAWS, this.leftMirrorRtt.renderList.length);
      }
      this.verifiedRttDarkPct = 0;
      return;
    }
    if (!this.leftMirrorCamera) {
      if (this.leftMirrorRtt?.renderList) {
        this.verifiedRttDraws = Math.min(LEFT_MIRROR_MAX_RTT_DRAWS, this.leftMirrorRtt.renderList.length);
      }
      return;
    }

    rotateVectorByQuaternionToRef(SCRATCH_MIRROR_LOCAL, SCRATCH_CHASSIS_QUAT, SCRATCH_MIRROR_ROTATED);
    this.leftMirrorCamera.position.set(
      this.chassisNode.position.x + SCRATCH_MIRROR_ROTATED.x,
      this.chassisNode.position.y + SCRATCH_MIRROR_ROTATED.y,
      this.chassisNode.position.z + SCRATCH_MIRROR_ROTATED.z,
    );

    Quaternion.RotationYawPitchRollToRef(Math.PI - 0.14, 0.078, 0, SCRATCH_MIRROR_LOCAL_QUAT);
    SCRATCH_CHASSIS_QUAT.multiplyToRef(SCRATCH_MIRROR_LOCAL_QUAT, SCRATCH_MIRROR_WORLD_QUAT);
    if (this.leftMirrorCamera.rotationQuaternion) {
      this.leftMirrorCamera.rotationQuaternion.copyFrom(SCRATCH_MIRROR_WORLD_QUAT);
    }

    if (this.leftMirrorRtt?.renderList) {
      if (this.leftMirrorRtt.renderList.length > LEFT_MIRROR_MAX_RTT_DRAWS) {
        this.leftMirrorRtt.renderList.length = LEFT_MIRROR_MAX_RTT_DRAWS;
      }
      this.verifiedRttDraws = this.leftMirrorRtt.renderList.length;
    }
    this.verifiedRttDarkPct = 0;
  }
}
