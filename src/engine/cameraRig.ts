import { FreeCamera, Scene, Vector3 } from "@babylonjs/core";
import {
  LHD_DRIVER_LOCAL_X,
  clamp,
  wrapAngle,
  worldForwardFromYaw,
  worldRightFromYaw,
  vehicleLocalToWorldXZ,
} from "./coords";
import type { VehicleCameraAnchor } from "../systems/interfaces";

export type CameraMode = "cab" | "chase" | "parking" | "roof" | "hood" | "leanout" | "orbit";

/**
 * C-key cycle preserves legacy order (`chase -> cab -> hood -> parking`) at its prefix
 * so existing Phase 0-2 workflows and tests continue working identically, while also cycling
 * through Phase-3 `roof` and `leanout` cameras!
 */
export const DRIVE_CAMERA_CYCLE: readonly CameraMode[] = Object.freeze([
  "chase",
  "cab",
  "hood",
  "parking",
  "roof",
  "leanout",
]);

/** Direct ETS2 number-key camera mapping (`1`–`6`). */
export const ETS2_CAMERA_BY_DIGIT: Readonly<Record<string, CameraMode>> = Object.freeze({
  Digit1: "cab",
  Digit2: "chase",
  Digit3: "parking",
  Digit4: "roof",
  Digit5: "hood",
  Digit6: "leanout",
});

export interface CabSeatConfig {
  /** Lateral driver seat shift in metres (-0.15 left .. +0.15 right). */
  seatX: number;
  /** Vertical driver seat height shift in metres (-0.15 down .. +0.15 up). */
  seatY: number;
  /** Longitudinal seat fore/aft shift in metres (-0.20 back .. +0.20 forward). */
  seatZ: number;
  /** Interior Cab View vertical FOV in degrees (50° .. 85°, default 68°). */
  fovDeg: number;
}

export const DEFAULT_CAB_SEAT: Readonly<CabSeatConfig> = Object.freeze({
  seatX: 0,
  seatY: 0,
  seatZ: 0,
  fovDeg: 72,
});

export const CAB_SEAT_LIMITS = Object.freeze({
  seatX: [-0.15, 0.15] as const,
  seatY: [-0.15, 0.15] as const,
  seatZ: [-0.20, 0.20] as const,
  fovDeg: [50, 85] as const,
});

/** Canonical Lean-Out Driver-Window Reverse Cam offset in vehicle-local LH coordinates (-X = driver left). */
export const LEANOUT_LOCAL_OFFSET = Object.freeze({
  x: -1.74,
  y: 2.52,
  z: 3.92,
});

/** Clamp any partial Seat XYZ & FOV configuration safely inside interior bounds. */
export function clampCabSeatConfig(partial?: Partial<CabSeatConfig> | null): CabSeatConfig {
  const num = (v: unknown, fb: number) => (typeof v === "number" && Number.isFinite(v) ? v : fb);
  return {
    seatX: clamp(num(partial?.seatX, DEFAULT_CAB_SEAT.seatX), CAB_SEAT_LIMITS.seatX[0], CAB_SEAT_LIMITS.seatX[1]),
    seatY: clamp(num(partial?.seatY, DEFAULT_CAB_SEAT.seatY), CAB_SEAT_LIMITS.seatY[0], CAB_SEAT_LIMITS.seatY[1]),
    seatZ: clamp(num(partial?.seatZ, DEFAULT_CAB_SEAT.seatZ), CAB_SEAT_LIMITS.seatZ[0], CAB_SEAT_LIMITS.seatZ[1]),
    fovDeg: clamp(num(partial?.fovDeg, DEFAULT_CAB_SEAT.fovDeg), CAB_SEAT_LIMITS.fovDeg[0], CAB_SEAT_LIMITS.fovDeg[1]),
  };
}

const CAB_MAX_LOOK_YAW = (110 * Math.PI) / 180; // ±110° authentic ETS2 cab look-around
const MAX_LOOK_PITCH = (28 * Math.PI) / 180;    // ±28° vertical look
const EXTERIOR_FOV_RAD = 0.95;

export interface MirrorRenderHook {
  updateMirrors: (anchor: VehicleCameraAnchor) => void;
}

/**
 * Full ETS2 Camera Suite (`1`–`6` + `C` cycle + `R` recenter + `F4` Seat/FOV):
 *  - `1` Cab View: inside full 3D LHD COE cockpit (-0.62 m), cab air-ride, ±110° mouse/stick look,
 *    Steering-Follow look, configurable Seat XYZ & FOV (50°–85°), live mirrors & displays!
 *  - `2` Chase Cam: smooth speed-reactive orbitable follow (±180° orbit, tunnel duck)
 *  - `3` Top-Down Parking Cam: overhead reversing/fifth-wheel coupling view
 *  - `4` Roof / Cab-Top Cam: elevated high-roof highway perspective
 *  - `5` Bumper / Hood Cam: low forward road-speed perspective
 *  - `6` Lean-Out Driver-Window Reverse Cam: leaning cleanly outside left (-X) window looking
 *    rearward down the left flank of tractor & coupled trailer for ETS2 reverse docking!
 */
export class CameraRig {
  readonly camera: FreeCamera;
  private mode: CameraMode = "chase";
  private camYaw = 0;
  private camPos = new Vector3(0, 8, -20);
  private menuAngle = -0.58;
  private lookYawOffset = 0;
  private lookPitchOffset = 0;
  private smoothLookYaw = 0;
  private smoothLookPitch = 0;
  private steerFollowYaw = 0;
  private steeringFollowEnabled = true;
  private cabSeat: CabSeatConfig = { ...DEFAULT_CAB_SEAT };
  /** Phase 10: filtered cockpit inertia (low-pass cab heave / pitch / roll for comfort). */
  private filteredCabHeave = 0;
  private filteredCabPitch = 0;
  private filteredCabRoll = 0;
  private override: { pos: Vector3; tgt: Vector3 } | null = null;
  private mirrorHooks: MirrorRenderHook[] = [];
  compactVanMode = true;

  constructor(scene: Scene, name = "camera") {
    this.camera = new FreeCamera(name, new Vector3(0, 30, 40), scene);
    this.camera.fov = EXTERIOR_FOV_RAD;
    this.camera.minZ = 0.14;
    this.camera.maxZ = 5200;
    this.camera.inputs.clear();
  }

  getMode(): CameraMode {
    return this.mode;
  }

  setMode(mode: CameraMode, anchor?: VehicleCameraAnchor): void {
    this.mode = mode;
    this.resetLook(true);
    this.applyFovForMode();
    if (mode === "chase" && anchor) {
      this.snapChase(anchor);
    }
  }

  /** Cycle through driving cameras: Chase -> Cab -> Hood -> Parking -> Roof -> Lean-Out -> Chase. */
  toggleDriveMode(anchor?: VehicleCameraAnchor): CameraMode {
    const idx = DRIVE_CAMERA_CYCLE.indexOf(this.mode);
    const next = DRIVE_CAMERA_CYCLE[(idx + 1) % DRIVE_CAMERA_CYCLE.length];
    this.setMode(next, anchor);
    return next;
  }

  getCabSeat(): CabSeatConfig {
    return { ...this.cabSeat };
  }

  setCabSeat(partial: Partial<CabSeatConfig>): CabSeatConfig {
    this.cabSeat = clampCabSeatConfig({ ...this.cabSeat, ...partial });
    this.applyFovForMode();
    return this.getCabSeat();
  }

  resetCabSeat(): CabSeatConfig {
    this.cabSeat = { ...DEFAULT_CAB_SEAT };
    this.applyFovForMode();
    return this.getCabSeat();
  }

  private applyFovForMode(): void {
    if (this.mode === "cab") {
      this.camera.fov = (this.cabSeat.fovDeg * Math.PI) / 180;
      this.camera.minZ = 0.12;
    } else if (this.mode === "leanout") {
      this.camera.fov = 0.96;
      this.camera.minZ = 0.18;
    } else {
      this.camera.fov = EXTERIOR_FOV_RAD;
      this.camera.minZ = 0.25;
    }
  }

  setSteeringFollowLook(enabled: boolean): void {
    this.steeringFollowEnabled = enabled;
    if (!enabled) this.steerFollowYaw = 0;
  }

  isSteeringFollowLookEnabled(): boolean {
    return this.steeringFollowEnabled;
  }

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

  applyRightStickLook(lookX: number, lookY: number, dt: number): void {
    if (dt <= 0) return;
    if (Math.abs(lookX) > 0.001 || Math.abs(lookY) > 0.001) {
      this.addLookDelta(lookX * 2.1 * dt, -lookY * 1.25 * dt);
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
    }
  }

  setOverride(px: number, py: number, pz: number, tx: number, ty: number, tz: number, fovRad?: number): void {
    // Guard against bad debug/eval coordinates: a single NaN poisons the camera
    // rotation permanently and blanks the whole WebGL scene.
    if (![px, py, pz, tx, ty, tz].every((n) => Number.isFinite(n))) return;
    this.override = { pos: new Vector3(px, py, pz), tgt: new Vector3(tx, ty, tz) };
    this.camera.fov = typeof fovRad === "number" && Number.isFinite(fovRad) ? Math.max(0.18, Math.min(1.4, fovRad)) : EXTERIOR_FOV_RAD;
    this.camera.upVector.set(0, 1, 0);
    this.camera.position.copyFrom(this.override.pos);
    this.camera.rotation.z = 0;
    this.camera.setTarget(this.override.tgt);
    this.camera.rotation.z = 0;
  }

  clearOverride(): void {
    this.override = null;
    this.applyFovForMode();
  }

  hasOverride(): boolean {
    return this.override !== null;
  }

  registerMirrorHook(hook: MirrorRenderHook): void {
    if (!this.mirrorHooks.includes(hook)) this.mirrorHooks.push(hook);
  }

  /** World-space driver eye inside the 3D LHD cabin (with Seat XYZ + filtered cab air-ride inertia). */
  getLhdCabEyePosition(anchor: VehicleCameraAnchor): Vector3 {
    if (this.compactVanMode) {
      const localX = -0.38 + this.cabSeat.seatX - this.filteredCabRoll * 0.14;
      const localZ = 0.64 + this.cabSeat.seatZ;
      const xz = vehicleLocalToWorldXZ(anchor.x, anchor.z, anchor.yaw, localX, localZ);
      const pitch = anchor.pitch ?? 0;
      const cabHeave = this.filteredCabHeave * 0.45;
      return new Vector3(
        xz.x,
        anchor.y + 1.48 + this.cabSeat.seatY + cabHeave + Math.sin(pitch) * localZ,
        xz.z,
      );
    }
    // Filtered cab inertia: heave 68%, brake-dive/throttle-squat pitch and curve roll
    // are deliberately softened so the 3D cockpit moves without motion sickness or
    // mirror/windshield-frame clipping.
    const localX = LHD_DRIVER_LOCAL_X + 0.03 + this.cabSeat.seatX - this.filteredCabRoll * 0.24;
    const localZ = 3.44 + this.cabSeat.seatZ;
    const xz = vehicleLocalToWorldXZ(anchor.x, anchor.z, anchor.yaw, localX, localZ);
    const pitch = anchor.pitch ?? 0;
    const cabHeave = this.filteredCabHeave * 0.68;
    const cabPitchEye = Math.sin(this.filteredCabPitch) * 1.45;
    // tractorRoot sits at anchor.y + 0.12; cab-local eye height = 2.47 m -> world +2.59 m
    return new Vector3(
      xz.x,
      anchor.y + 2.59 + this.cabSeat.seatY + cabHeave + cabPitchEye + Math.sin(pitch) * localZ,
      xz.z,
    );
  }

  /** Phase 10: expose filtered cockpit inertia for QA telemetry/tests. */
  getCabInertiaState(): { heave: number; pitch: number; roll: number; rawHeave: number; rawPitch: number; rawRoll: number } {
    return {
      heave: +this.filteredCabHeave.toFixed(5),
      pitch: +this.filteredCabPitch.toFixed(5),
      roll: +this.filteredCabRoll.toFixed(5),
      rawHeave: +this.lastRawCabInertia.heave.toFixed(5),
      rawPitch: +this.lastRawCabInertia.pitch.toFixed(5),
      rawRoll: +this.lastRawCabInertia.roll.toFixed(5),
    };
  }

  private lastRawCabInertia = { heave: 0, pitch: 0, roll: 0 };

  /** World-space Lean-Out Driver-Window Reverse Cam position (strictly outside left -X window). */
  getLeanOutEyePosition(anchor: VehicleCameraAnchor): Vector3 {
    const xz = vehicleLocalToWorldXZ(
      anchor.x,
      anchor.z,
      anchor.yaw,
      LEANOUT_LOCAL_OFFSET.x,
      LEANOUT_LOCAL_OFFSET.z,
    );
    const pitch = anchor.pitch ?? 0;
    const cabHeave = anchor.cabHeaveY ?? 0;
    return new Vector3(
      xz.x,
      anchor.y + 0.12 + LEANOUT_LOCAL_OFFSET.y + cabHeave + Math.sin(pitch) * LEANOUT_LOCAL_OFFSET.z,
      xz.z,
    );
  }

  update(dt: number, anchor: VehicleCameraAnchor, opts: { started: boolean }): void {
    // Phase 10: smooth cockpit inertia low-pass filter (~55 ms time constant).
    const rawHeave = clamp(anchor.cabHeaveY ?? 0, -0.12, 0.12);
    const rawPitch = clamp(anchor.cabPitch ?? 0, -0.08, 0.08);
    const rawRoll = clamp(anchor.cabRoll ?? 0, -0.09, 0.09);
    this.lastRawCabInertia.heave = rawHeave;
    this.lastRawCabInertia.pitch = rawPitch;
    this.lastRawCabInertia.roll = rawRoll;
    const inertiaK = dt <= 0 ? 1 : 1 - Math.exp(-dt * 18);
    this.filteredCabHeave += (rawHeave - this.filteredCabHeave) * inertiaK;
    this.filteredCabPitch += (rawPitch - this.filteredCabPitch) * inertiaK;
    this.filteredCabRoll += (rawRoll - this.filteredCabRoll) * inertiaK;

    if (this.override) {
      this.camera.upVector.set(0, 1, 0);
      this.camera.position.copyFrom(this.override.pos);
      this.camera.setTarget(this.override.tgt);
      this.camera.rotation.z = 0;
      return;
    }

    const pitch = anchor.pitch ?? 0;
    const lookK = dt === 0 ? 1 : 1 - Math.exp(-dt * 14);
    this.smoothLookYaw += wrapAngle(this.lookYawOffset - this.smoothLookYaw) * lookK;
    this.smoothLookPitch += (this.lookPitchOffset - this.smoothLookPitch) * lookK;

    if (!opts.started || this.mode === "orbit") {
      this.camera.fov = EXTERIOR_FOV_RAD;
      // Phase 7 Career Launchpad: slow cinematic orbit around the parked home-garage truck
      this.menuAngle += dt * 0.085;
      const cx = anchor.x + Math.cos(this.menuAngle) * 17.8;
      const cz = anchor.z + Math.sin(this.menuAngle) * 17.8;
      this.camera.position.set(cx, anchor.y + 5.6, cz);
      this.camera.setTarget(new Vector3(anchor.x, anchor.y + 2.25, anchor.z));
      return;
    }

    if (this.mode === "cab") {
      // `1` — Full 3D LHD Cockpit View (Seat XYZ, FOV 50-85°, cab air-ride, ±110° look)
      const eye = this.getLhdCabEyePosition(anchor);
      const steerTarget = this.steeringFollowEnabled && Math.abs(this.lookYawOffset) < 0.08
        ? clamp((anchor.steerAngle ?? 0) * 0.42, -0.26, 0.26)
        : 0;
      this.steerFollowYaw += (steerTarget - this.steerFollowYaw) * (dt === 0 ? 1 : 1 - Math.exp(-dt * 5.5));

      const lookYaw = anchor.yaw + this.smoothLookYaw + this.steerFollowYaw;
      const cabPitch = this.filteredCabPitch * 0.58;
      // Subtle curve roll gaze shift (keeps horizon stable while conveying cornering inertia)
      const rollLookX = -this.filteredCabRoll * 1.25;
      const lookFwd = worldForwardFromYaw(lookYaw);
      const lookRight = worldRightFromYaw(lookYaw);
      this.camera.position.copyFrom(eye);
      // Natural downward gaze frames 900-deg steering wheel, glowing gauges, live GPS, 平安符 & both L/R RTT mirrors!
      this.camera.setTarget(
        new Vector3(
          eye.x + lookFwd.x * 30 + lookRight.x * rollLookX,
          eye.y - 3.35 + Math.sin(pitch + cabPitch + this.smoothLookPitch) * 30,
          eye.z + lookFwd.z * 30 + lookRight.z * rollLookX,
        ),
      );
      // Restrained cockpit roll horizon tilt (max ~0.022 rad) matching filtered cab inertia.
      this.camera.rotation.z = clamp(this.filteredCabRoll * 0.42, -0.026, 0.026);
      for (const h of this.mirrorHooks) h.updateMirrors(anchor);
      return;
    }

    if (this.mode === "leanout") {
      // `6` — ETS2 Lean-Out Driver-Window Reverse Cam (outside left -X window looking rearward along trailer!)
      const eye = this.getLeanOutEyePosition(anchor);
      // Aim rearward (-Z) slightly inboard (+0.03 rad) so the left flank of tractor & trailer frames cleanly!
      const rearYaw = anchor.yaw + Math.PI + 0.03 + this.smoothLookYaw;
      const rearFwd = worldForwardFromYaw(rearYaw);
      this.camera.position.copyFrom(eye);
      this.camera.setTarget(
        new Vector3(
          eye.x + rearFwd.x * 24,
          eye.y - 1.35 + Math.sin(-pitch + this.smoothLookPitch) * 24,
          eye.z + rearFwd.z * 24,
        ),
      );
      for (const h of this.mirrorHooks) h.updateMirrors(anchor);
      return;
    }

    if (this.mode === "roof") {
      // `4` — Roof / Cab-Top Camera
      const xz = vehicleLocalToWorldXZ(anchor.x, anchor.z, anchor.yaw, 0, 3.65);
      const fwd = worldForwardFromYaw(anchor.yaw + this.smoothLookYaw);
      this.camera.position.set(
        xz.x,
        anchor.y + 3.68 + (anchor.cabHeaveY ?? 0) * 0.7 + Math.sin(pitch) * 3.65,
        xz.z,
      );
      this.camera.setTarget(
        new Vector3(
          xz.x + fwd.x * 32,
          anchor.y + 2.65 + Math.sin(pitch + this.smoothLookPitch) * 32,
          xz.z + fwd.z * 32,
        ),
      );
      return;
    }

    if (this.mode === "hood") {
      // `5` — Bumper / Hood Camera
      const xz = vehicleLocalToWorldXZ(anchor.x, anchor.z, anchor.yaw, 0, 5.12);
      const fwd = worldForwardFromYaw(anchor.yaw + this.smoothLookYaw);
      this.camera.position.set(
        xz.x,
        anchor.y + 1.68 + (anchor.cabHeaveY ?? 0) * 0.4 + Math.sin(pitch) * 5.12,
        xz.z,
      );
      this.camera.setTarget(
        new Vector3(
          xz.x + fwd.x * 30,
          anchor.y + 1.48 + Math.sin(pitch + this.smoothLookPitch) * 32,
          xz.z + fwd.z * 30,
        ),
      );
      return;
    }

    if (this.mode === "parking") {
      // `3` — Top-Down Parking & Coupling Camera
      this.camYaw += wrapAngle(anchor.yaw - this.camYaw) * Math.min(1, dt * 4.0 + (dt === 0 ? 1 : 0));
      const viewYaw = this.camYaw + this.smoothLookYaw;
      const fwd = worldForwardFromYaw(viewYaw);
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

    // `2` — Orbitable Chase Cam (default)
    this.camYaw += wrapAngle(anchor.yaw - this.camYaw) * Math.min(1, dt * 3.2 + (dt === 0 ? 1 : 0));
    const chaseYaw = this.camYaw + this.smoothLookYaw;
    const fwd = worldForwardFromYaw(chaseYaw);
    const speedStretch = clamp(Math.abs(anchor.speedMps) / 25, 0, 1) * (this.compactVanMode ? 0.9 : 1.4);
    const followDist = this.compactVanMode
      ? (anchor.inTunnel ? 6.0 : 6.9 + speedStretch)
      : (anchor.inTunnel ? 13.5 : 16.5 + speedStretch);
    const pitchElevOffset = Math.sin(this.smoothLookPitch) * (this.compactVanMode ? 3.2 : 7.5);
    const followHeight = this.compactVanMode
      ? (anchor.inTunnel ? 2.6 : clamp(2.85 - pitchElevOffset, 1.8, 5.4))
      : (anchor.inTunnel ? 4.4 : clamp(8.2 - pitchElevOffset, 3.2, 13.5));
    const desired = new Vector3(
      anchor.x - fwd.x * followDist,
      anchor.y + followHeight - Math.sin(pitch) * (anchor.inTunnel ? 3 : 6),
      anchor.z - fwd.z * followDist,
    );
    const k = dt === 0 ? 1 : 1 - Math.exp(-dt * (anchor.inTunnel ? 9 : 5.5));
    this.camPos.addInPlace(desired.subtract(this.camPos).scaleInPlace(k));
    this.camera.position.copyFrom(this.camPos);
    if (anchor.offroad && Math.abs(anchor.speedMps) > 2) {
      this.camera.position.y += Math.sin(performance.now() / 55) * 0.04;
    }
    const lookFocusDist = this.compactVanMode
      ? (Math.abs(this.smoothLookYaw) > 0.35 ? 0.8 : 2.8)
      : (Math.abs(this.smoothLookYaw) > 0.35 ? 1.8 : 6.0);
    const lookFocusH = this.compactVanMode ? 1.25 : 2.4;
    const truckFwd = worldForwardFromYaw(anchor.yaw);
    this.camera.setTarget(
      new Vector3(
        anchor.x + truckFwd.x * lookFocusDist,
        anchor.y + lookFocusH + Math.sin(pitch) * lookFocusDist,
        anchor.z + truckFwd.z * lookFocusDist,
      ),
    );
  }
}
