import { FreeCamera, Scene, Vector3 } from "@babylonjs/core";
import {
  LHD_DRIVER_LOCAL_X,
  clamp,
  wrapAngle,
  worldForwardFromYaw,
  vehicleLocalToWorldXZ,
} from "./coords";
import type { VehicleCameraAnchor } from "../systems/interfaces";

export type CameraMode = "chase" | "cab" | "hood" | "parking" | "orbit";

const DRIVE_CAMERA_CYCLE: readonly CameraMode[] = ["chase", "cab", "hood", "parking"];
const CAB_MAX_LOOK_YAW = (105 * Math.PI) / 180; // ±105° authentic ETS2 cab look-around
const MAX_LOOK_PITCH = (25 * Math.PI) / 180;    // ±25° vertical look

export interface MirrorRenderHook {
  updateMirrors: (anchor: VehicleCameraAnchor) => void;
}

/**
 * ETS2-Grade CameraRig:
 *  - Chase cam (smooth low-slung follow with ±180° mouse/right-stick orbit & tunnel duck)
 *  - True Taiwan LHD Cab cam (vehicle local -X = -0.62, air-ride cab heave/pitch/roll feel,
 *    ±105° yaw / ±25° pitch look-around, optional Steering-Follow Cab Look!)
 *  - Hood/bumper cam
 *  - Top-Down Parking cam (bird's-eye angle over fifth wheel & trailer for coupling & reversing!)
 *  - Menu/photo orbit cam
 *  - Phase 3 RTT mirror hook registration
 */
export class CameraRig {
  readonly camera: FreeCamera;
  private mode: CameraMode = "chase";
  private camYaw = 0;
  private camPos = new Vector3(0, 8, -20);
  private menuAngle = 0;
  private lookYawOffset = 0;
  private lookPitchOffset = 0;
  private smoothLookYaw = 0;
  private smoothLookPitch = 0;
  private steerFollowYaw = 0;
  private steeringFollowEnabled = true;
  private override: { pos: Vector3; tgt: Vector3 } | null = null;
  private mirrorHooks: MirrorRenderHook[] = [];

  constructor(scene: Scene, name = "camera") {
    this.camera = new FreeCamera(name, new Vector3(0, 30, 40), scene);
    this.camera.fov = 0.95;
    this.camera.minZ = 0.3;
    this.camera.maxZ = 5200;
    this.camera.inputs.clear();
  }

  getMode(): CameraMode {
    return this.mode;
  }

  setMode(mode: CameraMode, anchor?: VehicleCameraAnchor): void {
    this.mode = mode;
    this.resetLook(true);
    if (mode === "chase" && anchor) {
      this.snapChase(anchor);
    }
  }

  /** Cycle through ETS2 driving cameras: Chase -> Cab -> Hood -> Top-Down Parking -> Chase. */
  toggleDriveMode(anchor?: VehicleCameraAnchor): CameraMode {
    const idx = DRIVE_CAMERA_CYCLE.indexOf(this.mode);
    const next = DRIVE_CAMERA_CYCLE[(idx + 1) % DRIVE_CAMERA_CYCLE.length];
    this.setMode(next, anchor);
    return next;
  }

  setSteeringFollowLook(enabled: boolean): void {
    this.steeringFollowEnabled = enabled;
    if (!enabled) this.steerFollowYaw = 0;
  }

  isSteeringFollowLookEnabled(): boolean {
    return this.steeringFollowEnabled;
  }

  /** Immediately snap chase camera behind the vehicle (used on teleport/reset). */
  snapChase(anchor: VehicleCameraAnchor): void {
    this.camYaw = anchor.yaw;
    const fwd = worldForwardFromYaw(this.camYaw + this.smoothLookYaw);
    const pitch = anchor.pitch ?? 0;
    const followDist = anchor.inTunnel ? 13.5 : 17;
    const followHeight = anchor.inTunnel ? 4.4 : 8.6;
    this.camPos.set(
      anchor.x - fwd.x * followDist,
      anchor.y + followHeight - Math.sin(pitch) * (anchor.inTunnel ? 6 : 10),
      anchor.z - fwd.z * followDist,
    );
  }

  /** Set explicit look-around offset (radians) from mouse drag, right stick, or debug hook. */
  setLookOffset(yawRad: number, pitchRad: number, immediate = false): void {
    const maxYaw = this.mode === "chase" || this.mode === "parking" ? Math.PI : CAB_MAX_LOOK_YAW;
    this.lookYawOffset = clamp(yawRad, -maxYaw, maxYaw);
    this.lookPitchOffset = clamp(pitchRad, -MAX_LOOK_PITCH, MAX_LOOK_PITCH);
    if (immediate) {
      this.smoothLookYaw = this.lookYawOffset;
      this.smoothLookPitch = this.lookPitchOffset;
    }
  }

  addLookDelta(dYaw: number, dPitch: number): void {
    const maxYaw = this.mode === "chase" || this.mode === "parking" ? Math.PI : CAB_MAX_LOOK_YAW;
    if (this.mode === "chase" || this.mode === "parking") {
      this.lookYawOffset = wrapAngle(this.lookYawOffset + dYaw);
    } else {
      this.lookYawOffset = clamp(this.lookYawOffset + dYaw, -maxYaw, maxYaw);
    }
    this.lookPitchOffset = clamp(this.lookPitchOffset + dPitch, -MAX_LOOK_PITCH, MAX_LOOK_PITCH);
  }

  /** Smoothly drive look-around from gamepad right stick (`axes[2]`, `axes[3]`). */
  applyRightStickLook(lookX: number, lookY: number, dt: number): void {
    if (dt <= 0) return;
    if (Math.abs(lookX) > 0.001 || Math.abs(lookY) > 0.001) {
      const yawSpeed = 2.1;   // rad/s
      const pitchSpeed = 1.25; // rad/s
      this.addLookDelta(lookX * yawSpeed * dt, -lookY * pitchSpeed * dt);
    }
  }

  getLookOffset(): { yaw: number; pitch: number } {
    return { yaw: this.smoothLookYaw, pitch: this.smoothLookPitch };
  }

  resetLook(immediate = false): void {
    this.lookYawOffset = 0;
    this.lookPitchOffset = 0;
    if (immediate) {
      this.smoothLookYaw = 0;
      this.smoothLookPitch = 0;
      this.steerFollowYaw = 0;
    }
  }

  setOverride(px: number, py: number, pz: number, tx: number, ty: number, tz: number): void {
    this.override = { pos: new Vector3(px, py, pz), tgt: new Vector3(tx, ty, tz) };
  }

  clearOverride(): void {
    this.override = null;
  }

  /** Phase-3 hook: register RTT side/kerb mirror render-target updater. */
  registerMirrorHook(hook: MirrorRenderHook): void {
    this.mirrorHooks.push(hook);
  }

  /** Compute exact world-space LHD driver eye position (vehicle local -X = -0.62, plus subtle air-ride heave). */
  getLhdCabEyePosition(anchor: VehicleCameraAnchor): Vector3 {
    const pitch = anchor.pitch ?? 0;
    const cabHeave = anchor.cabHeaveY ?? 0;
    const xz = vehicleLocalToWorldXZ(anchor.x, anchor.z, anchor.yaw, LHD_DRIVER_LOCAL_X, 3.15);
    return new Vector3(xz.x, anchor.y + 3.02 + cabHeave + Math.sin(pitch) * 3.15, xz.z);
  }

  update(dt: number, anchor: VehicleCameraAnchor, opts: { started: boolean }): void {
    if (this.override) {
      this.camera.position.copyFrom(this.override.pos);
      this.camera.setTarget(this.override.tgt);
      return;
    }

    const pitch = anchor.pitch ?? 0;
    const lookK = dt === 0 ? 1 : 1 - Math.exp(-dt * 14);
    this.smoothLookYaw += wrapAngle(this.lookYawOffset - this.smoothLookYaw) * lookK;
    this.smoothLookPitch += (this.lookPitchOffset - this.smoothLookPitch) * lookK;

    if (!opts.started || this.mode === "orbit") {
      this.menuAngle += dt * 0.12;
      const cx = anchor.x + Math.cos(this.menuAngle) * 30;
      const cz = anchor.z + Math.sin(this.menuAngle) * 30;
      this.camera.position.set(cx, anchor.y + 11, cz);
      this.camera.setTarget(new Vector3(anchor.x, anchor.y + 2.5, anchor.z));
      return;
    }

    if (this.mode === "cab") {
      // True Taiwan LHD driver eye + subtle air-ride pitch/heave + optional Steering-Follow Cab Look
      const eye = this.getLhdCabEyePosition(anchor);
      const steerTarget = this.steeringFollowEnabled && Math.abs(this.lookYawOffset) < 0.08
        ? clamp((anchor.steerAngle ?? 0) * 0.45, -0.28, 0.28)
        : 0;
      this.steerFollowYaw += (steerTarget - this.steerFollowYaw) * (dt === 0 ? 1 : 1 - Math.exp(-dt * 5.5));

      const lookYaw = anchor.yaw + this.smoothLookYaw + this.steerFollowYaw;
      const cabPitch = (anchor.cabPitch ?? 0) * 0.65;
      const lookFwd = worldForwardFromYaw(lookYaw);
      this.camera.position.copyFrom(eye);
      this.camera.setTarget(
        new Vector3(
          eye.x + lookFwd.x * 30,
          eye.y - 0.58 + Math.sin(pitch + cabPitch + this.smoothLookPitch) * 30,
          eye.z + lookFwd.z * 30,
        ),
      );
      for (const h of this.mirrorHooks) h.updateMirrors(anchor);
      return;
    }

    if (this.mode === "hood") {
      const xz = vehicleLocalToWorldXZ(anchor.x, anchor.z, anchor.yaw, 0, 4.95);
      const fwd = worldForwardFromYaw(anchor.yaw + this.smoothLookYaw);
      this.camera.position.set(xz.x, anchor.y + 2.35 + (anchor.cabHeaveY ?? 0) * 0.5 + Math.sin(pitch) * 4.95, xz.z);
      this.camera.setTarget(
        new Vector3(
          xz.x + fwd.x * 30,
          anchor.y + 1.9 + Math.sin(pitch + this.smoothLookPitch) * 32,
          xz.z + fwd.z * 30,
        ),
      );
      return;
    }

    if (this.mode === "parking") {
      // Top-Down Parking & Coupling Camera: clear overhead view of fifth wheel, trailer angle & kingpin!
      this.camYaw += wrapAngle(anchor.yaw - this.camYaw) * Math.min(1, dt * 4.0 + (dt === 0 ? 1 : 0));
      const viewYaw = this.camYaw + this.smoothLookYaw;
      const fwd = worldForwardFromYaw(viewYaw);
      // Center focus slightly aft of tractor rear axle so both fifth wheel & parked trailer nose frame crisply
      const focusX = anchor.x - Math.sin(anchor.yaw) * 2.2;
      const focusZ = anchor.z - Math.cos(anchor.yaw) * 2.2;
      const height = anchor.inTunnel ? 6.2 : 17.5 - this.smoothLookPitch * 8.0;
      const back = anchor.inTunnel ? 8.5 : 8.2;
      const desired = new Vector3(focusX - fwd.x * back, anchor.y + height, focusZ - fwd.z * back);
      const k = dt === 0 ? 1 : 1 - Math.exp(-dt * 8);
      this.camPos.addInPlace(desired.subtract(this.camPos).scaleInPlace(k));
      this.camera.position.copyFrom(this.camPos);
      this.camera.setTarget(new Vector3(focusX, anchor.y + 1.1, focusZ));
      return;
    }

    // Chase camera (default) — tracks 3D elevation & slope, supports mouse/right-stick orbit + pitch!
    this.camYaw += wrapAngle(anchor.yaw - this.camYaw) * Math.min(1, dt * 3.2 + (dt === 0 ? 1 : 0));
    const chaseYaw = this.camYaw + this.smoothLookYaw;
    const fwd = worldForwardFromYaw(chaseYaw);
    const followDist = anchor.inTunnel ? 13.5 : 17.0;
    const pitchElevOffset = Math.sin(this.smoothLookPitch) * 7.5;
    const followHeight = anchor.inTunnel ? 4.4 : clamp(8.6 - pitchElevOffset, 3.2, 13.5);
    const desired = new Vector3(
      anchor.x - fwd.x * followDist,
      anchor.y + followHeight - Math.sin(pitch) * (anchor.inTunnel ? 6 : 9),
      anchor.z - fwd.z * followDist,
    );
    const k = dt === 0 ? 1 : 1 - Math.exp(-dt * (anchor.inTunnel ? 9 : 5.5));
    this.camPos.addInPlace(desired.subtract(this.camPos).scaleInPlace(k));
    this.camera.position.copyFrom(this.camPos);
    if (anchor.offroad && Math.abs(anchor.speedMps) > 2) {
      this.camera.position.y += Math.sin(performance.now() / 55) * 0.05;
    }
    const lookFocusDist = Math.abs(this.smoothLookYaw) > 0.35 ? 1.8 : 6.0;
    const truckFwd = worldForwardFromYaw(anchor.yaw);
    this.camera.setTarget(
      new Vector3(
        anchor.x + truckFwd.x * lookFocusDist,
        anchor.y + 2.4 + Math.sin(pitch) * lookFocusDist,
        anchor.z + truckFwd.z * lookFocusDist,
      ),
    );
  }
}
