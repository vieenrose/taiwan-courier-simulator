import { FreeCamera, Scene, Vector3 } from "@babylonjs/core";
import {
  LHD_DRIVER_LOCAL_X,
  clamp,
  wrapAngle,
  worldForwardFromYaw,
  vehicleLocalToWorldXZ,
} from "./coords";
import type { VehicleCameraAnchor } from "../systems/interfaces";

export type CameraMode = "chase" | "cab" | "hood" | "orbit";

export interface MirrorRenderHook {
  updateMirrors: (anchor: VehicleCameraAnchor) => void;
}

/**
 * Modular CameraRig extracted from main.ts.
 *
 * Supports:
 *  - Chase cam (smooth low-slung follow behind the tractor)
 *  - True Taiwan LHD Cab cam (driver eye mounted at vehicle local -X = LHD_DRIVER_LOCAL_X = -0.62)
 *  - Hood/bumper cam
 *  - Menu/photo orbit cam
 *  - Mouse / right-stick look-around offset hooks (ready for Phase 2/3)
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
    this.resetLook();
    if (mode === "chase" && anchor) {
      this.snapChase(anchor);
    }
  }

  /** Standard C-key toggle between Chase and LHD Cab views. */
  toggleDriveMode(anchor?: VehicleCameraAnchor): CameraMode {
    const next: CameraMode = this.mode === "chase" ? "cab" : "chase";
    this.setMode(next, anchor);
    return next;
  }

  /** Immediately snap chase camera behind the vehicle (used on teleport/reset). */
  snapChase(anchor: VehicleCameraAnchor): void {
    this.camYaw = anchor.yaw;
    const fwd = worldForwardFromYaw(this.camYaw);
    const pitch = anchor.pitch ?? 0;
    const followDist = anchor.inTunnel ? 13.5 : 17;
    const followHeight = anchor.inTunnel ? 4.4 : 8.6;
    this.camPos.set(
      anchor.x - fwd.x * followDist,
      anchor.y + followHeight - Math.sin(pitch) * (anchor.inTunnel ? 6 : 10),
      anchor.z - fwd.z * followDist,
    );
  }

  /** Set explicit look-around offset (radians), e.g., from mouse drag or gamepad right stick. */
  setLookOffset(yawRad: number, pitchRad: number): void {
    this.lookYawOffset = clamp(yawRad, -1.65, 1.65);
    this.lookPitchOffset = clamp(pitchRad, -0.45, 0.55);
  }

  addLookDelta(dYaw: number, dPitch: number): void {
    this.setLookOffset(this.lookYawOffset + dYaw, this.lookPitchOffset + dPitch);
  }

  resetLook(): void {
    this.lookYawOffset = 0;
    this.lookPitchOffset = 0;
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

  /** Compute the exact world-space LHD driver eye position (vehicle local x = -0.62, z = +3.15). */
  getLhdCabEyePosition(anchor: VehicleCameraAnchor): Vector3 {
    const pitch = anchor.pitch ?? 0;
    const xz = vehicleLocalToWorldXZ(anchor.x, anchor.z, anchor.yaw, LHD_DRIVER_LOCAL_X, 3.15);
    return new Vector3(xz.x, anchor.y + 3.02 + Math.sin(pitch) * 3.15, xz.z);
  }

  update(dt: number, anchor: VehicleCameraAnchor, opts: { started: boolean }): void {
    if (this.override) {
      this.camera.position.copyFrom(this.override.pos);
      this.camera.setTarget(this.override.tgt);
      return;
    }

    const pitch = anchor.pitch ?? 0;

    if (!opts.started || this.mode === "orbit") {
      this.menuAngle += dt * 0.12;
      const cx = anchor.x + Math.cos(this.menuAngle) * 30;
      const cz = anchor.z + Math.sin(this.menuAngle) * 30;
      this.camera.position.set(cx, anchor.y + 11, cz);
      this.camera.setTarget(new Vector3(anchor.x, anchor.y + 2.5, anchor.z));
      return;
    }

    if (this.mode === "cab") {
      // True Taiwan LHD driver eye: vehicle local -X (LHD_DRIVER_LOCAL_X = -0.62 = driver's LEFT).
      const eye = this.getLhdCabEyePosition(anchor);
      const lookYaw = anchor.yaw + this.lookYawOffset;
      const lookFwd = worldForwardFromYaw(lookYaw);
      this.camera.position.copyFrom(eye);
      this.camera.setTarget(
        new Vector3(
          eye.x + lookFwd.x * 30,
          eye.y - 0.58 + Math.sin(pitch + this.lookPitchOffset) * 30,
          eye.z + lookFwd.z * 30,
        ),
      );
      for (const h of this.mirrorHooks) h.updateMirrors(anchor);
      return;
    }

    if (this.mode === "hood") {
      const xz = vehicleLocalToWorldXZ(anchor.x, anchor.z, anchor.yaw, 0, 4.95);
      const fwd = worldForwardFromYaw(anchor.yaw + this.lookYawOffset);
      this.camera.position.set(xz.x, anchor.y + 2.35 + Math.sin(pitch) * 4.95, xz.z);
      this.camera.setTarget(new Vector3(xz.x + fwd.x * 30, anchor.y + 1.9 + Math.sin(pitch) * 35, xz.z + fwd.z * 30));
      return;
    }

    // Chase camera (default) — tracks exact 3D elevation & mountain grade, and ducks cleanly inside tunnels!
    this.camYaw += wrapAngle(anchor.yaw - this.camYaw) * Math.min(1, dt * 3.2 + (dt === 0 ? 1 : 0));
    const chaseYaw = this.camYaw + this.lookYawOffset;
    const fwd = worldForwardFromYaw(chaseYaw);
    const followDist = anchor.inTunnel ? 13.5 : 17;
    const followHeight = anchor.inTunnel ? 4.4 : 8.6;
    const desired = new Vector3(
      anchor.x - fwd.x * followDist,
      anchor.y + followHeight - Math.sin(pitch) * (anchor.inTunnel ? 6 : 9),
      anchor.z - fwd.z * followDist,
    );
    const k = dt === 0 ? 0 : 1 - Math.exp(-dt * (anchor.inTunnel ? 9 : 5));
    this.camPos.addInPlace(desired.subtract(this.camPos).scaleInPlace(k));
    this.camera.position.copyFrom(this.camPos);
    if (anchor.offroad && Math.abs(anchor.speedMps) > 2) {
      this.camera.position.y += Math.sin(performance.now() / 55) * 0.06;
    }
    const truckFwd = worldForwardFromYaw(anchor.yaw);
    this.camera.setTarget(
      new Vector3(anchor.x + truckFwd.x * 6, anchor.y + 2.4 + Math.sin(pitch) * 6, anchor.z + truckFwd.z * 6),
    );
  }
}
