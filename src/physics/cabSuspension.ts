/**
 * Phase 10: Damped 4-Point Cab-Over-Chassis Spring Suspension.
 *
 * Pure TypeScript (zero DOM/Babylon dependencies) so unit tests and the fixed
 * 120 Hz VehiclePhysics loop exercise the exact same 4-corner solver.
 *
 * Geometry (cab-local, metres):
 *   front-left  (-x, +z)   front-right (+x, +z)
 *   rear-left   (-x, -z)   rear-right  (+x, -z)
 *   x = ±0.92 m, z = ±1.05 m
 *
 * Each mount is an independent spring-damper unit (k/c slightly firmer at the
 * rear) driven by:
 *   - longitudinal acceleration (brake dive / throttle squat load transfer)
 *   - lateral cornering acceleration (body roll toward outside of turn)
 *   - road / bridge expansion-joint vertical impulses
 *   - idle diesel micro-vibration
 *
 * The four mount compressions resolve into cab heave, pitch and roll, which in
 * turn drive both the visible cab mesh rigid-body motion and the filtered
 * cockpit camera inertia. The live Gameplay "Cab Suspension" slider scales the
 * response linearly over 0%–150% (default 100% = 1.0).
 */

export const CAB_MOUNT_X_M = 0.92;
export const CAB_MOUNT_Z_M = 1.05;
export const CAB_CORNER_MASS_KG = 260;
export const CAB_MOUNT_K_FRONT = 47000; // N/m
export const CAB_MOUNT_K_REAR = 54000; // N/m (rear cab mounts carry engine/air tanks)
export const CAB_MOUNT_C_FRONT = 3200; // N·s/m
export const CAB_MOUNT_C_REAR = 3600;
export const CAB_SUSPENSION_MIN_SCALE = 0.0;
export const CAB_SUSPENSION_MAX_SCALE = 1.5;
export const CAB_SUSPENSION_DEFAULT_SCALE = 1.0;

export interface CabMountState {
  /** Compression displacement [m], positive = compressed downward. */
  compression: number;
  velocity: number;
}

export interface CabSuspensionState {
  frontLeft: CabMountState;
  frontRight: CabMountState;
  rearLeft: CabMountState;
  rearRight: CabMountState;
  /** Simulation phase (rad) for idle diesel micro-vibration. */
  idlePhase: number;
  /** Total requested response multiplier [0..1.5]. */
  intensity: number;
  /** Outputs of the latest step (convenience mirrors). */
  heaveY: number;
  pitch: number;
  roll: number;
  /** Expansion-joint / road-thump impulse accounting. */
  impulseCount: number;
  lastImpulseStrength: number;
  /** Accumulated simulation time (s). */
  timeSec: number;
}

export interface CabSuspensionInput {
  dt: number;
  /** Longitudinal acceleration (m/s², + = accelerating / squat, - = braking / dive). */
  longitudinalAccel: number;
  /** Lateral acceleration (m/s², + = turning right → body rolls toward driver left/outside). */
  lateralAccel: number;
  /** Chassis vertical acceleration from terrain/bridge undulation (m/s², + = upward). */
  roadHeaveAccel: number;
  /** Instantaneous expansion-joint vertical velocity impulse (m/s), 0 when none. */
  jointImpulse?: number;
  /** Optional extra vertical road impulse on front axle only (e.g. road seam). */
  frontImpulse?: number;
  speedMps: number;
  coupled: boolean;
  idleRpm: number;
  /** Live slider response multiplier 0..1.5; defaults to state.intensity. */
  intensity?: number;
}

export interface CabSuspensionSample {
  heaveY: number;
  pitch: number;
  roll: number;
  /** [frontLeft, frontRight, rearLeft, rearRight] compression in metres. */
  mountCompression: readonly [number, number, number, number];
  impulseEvent: boolean;
  impulseStrength: number;
  intensity: number;
}

export function createCabSuspensionState(intensity = CAB_SUSPENSION_DEFAULT_SCALE): CabSuspensionState {
  return {
    frontLeft: { compression: 0, velocity: 0 },
    frontRight: { compression: 0, velocity: 0 },
    rearLeft: { compression: 0, velocity: 0 },
    rearRight: { compression: 0, velocity: 0 },
    idlePhase: 0,
    intensity: clampIntensity(intensity),
    heaveY: 0,
    pitch: 0,
    roll: 0,
    impulseCount: 0,
    lastImpulseStrength: 0,
    timeSec: 0,
  };
}

export function resetCabSuspensionState(state: CabSuspensionState): void {
  state.frontLeft.compression = 0;
  state.frontLeft.velocity = 0;
  state.frontRight.compression = 0;
  state.frontRight.velocity = 0;
  state.rearLeft.compression = 0;
  state.rearLeft.velocity = 0;
  state.rearRight.compression = 0;
  state.rearRight.velocity = 0;
  state.idlePhase = 0;
  state.heaveY = 0;
  state.pitch = 0;
  state.roll = 0;
  state.impulseCount = 0;
  state.lastImpulseStrength = 0;
  state.timeSec = 0;
}

export function clampIntensity(v: number): number {
  if (!Number.isFinite(v)) return CAB_SUSPENSION_DEFAULT_SCALE;
  return Math.max(CAB_SUSPENSION_MIN_SCALE, Math.min(CAB_SUSPENSION_MAX_SCALE, v));
}

function clampNum(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(lo, Math.min(hi, v));
}

function stepMount(
  mount: CabMountState,
  stiffness: number,
  damping: number,
  externalForceN: number,
  impulseVel: number,
  dt: number,
): void {
  if (impulseVel !== 0) mount.velocity += impulseVel;
  const acc = (-stiffness * mount.compression - damping * mount.velocity + externalForceN) / CAB_CORNER_MASS_KG;
  mount.velocity += acc * dt;
  mount.compression += mount.velocity * dt;
  // Physical bump-stop travel limits (~±62 mm at 100%; wider at 150% slider).
  if (mount.compression > 0.075) { mount.compression = 0.075; mount.velocity *= -0.18; }
  if (mount.compression < -0.045) { mount.compression = -0.045; mount.velocity *= -0.18; }
}

/**
 * Advance the 4-point cab suspension by `dt` seconds.
 * Pure deterministic function; mutates `state` and returns the resolved sample.
 */
export function stepCabSuspension(
  state: CabSuspensionState,
  input: CabSuspensionInput,
  dt: number,
): CabSuspensionSample {
  const safeDt = clampNum(dt, 0, 0.05);
  if (!Number.isFinite(dt) || dt <= 0) {
    return sampleFromState(state, false, 0);
  }
  const response = clampIntensity(input.intensity ?? state.intensity);
  state.intensity = response;
  state.timeSec += safeDt;

  const speed = Math.abs(Number.isFinite(input.speedMps) ? input.speedMps : 0);
  const aLon = clampNum(input.longitudinalAccel, -12, 10) * response;
  const aLat = clampNum(input.lateralAccel, -8, 8) * response;
  const heaveAcc = clampNum(input.roadHeaveAccel, -18, 18) * response;

  // Idle diesel micro-vibration (~5.4 Hz at idle, rises subtly with RPM).
  const rpm = clampNum(input.idleRpm, 500, 2300);
  const rpmNorm = clampNum((rpm - 625) / (2200 - 625), 0, 1);
  const idleOmega = 34 + rpmNorm * 22;
  state.idlePhase = (state.idlePhase + idleOmega * safeDt) % (Math.PI * 2);
  const idleForceN = Math.sin(state.idlePhase) * 64 * (0.55 + rpmNorm * 0.85) * response;
  const idleMicroSide = Math.cos(state.idlePhase * 0.5) * 14 * (0.5 + rpmNorm) * response;

  // Load transfer (force in newtons at each corner):
  //   braking aLon < 0  -> front mounts compress, rear extends (nose dive / negative pitch)
  //   accelerating      -> rear mounts compress (squat / positive pitch)
  //   right turn aLat>0 -> left/outside mounts compress (positive roll)
  const pitchTransferN = -CAB_CORNER_MASS_KG * aLon * 0.55;
  const rollTransferN = CAB_CORNER_MASS_KG * aLat * 0.55;
  // Chassis vertical acceleration enters the non-inertial cab frame as a
  // downward pseudo-force when the chassis accelerates upward.
  const heaveForcePerCornerN = CAB_CORNER_MASS_KG * heaveAcc * 0.52;
  // Coupled trailers add a small low-frequency tug on the rear mounts over joints.
  const coupledRearBias = input.coupled && speed > 2 ? Math.sin(state.idlePhase * 0.22) * 18 * response : 0;

  const joint = clampNum(input.jointImpulse ?? 0, -1.5, 1.5) * response;
  const frontExtra = clampNum(input.frontImpulse ?? 0, -1.5, 1.5) * response;
  const impulseStrength = Math.max(Math.abs(joint), Math.abs(frontExtra));
  const impulseEvent = impulseStrength > 0.005;
  if (impulseEvent) {
    state.impulseCount++;
    state.lastImpulseStrength = impulseStrength;
  }

  // Front/rear & left/right independent spring-damper updates (semi-implicit Euler).
  stepMount(
    state.frontLeft,
    CAB_MOUNT_K_FRONT,
    CAB_MOUNT_C_FRONT,
    heaveForcePerCornerN + pitchTransferN + rollTransferN + idleForceN + idleMicroSide,
    joint + frontExtra,
    safeDt,
  );
  stepMount(
    state.frontRight,
    CAB_MOUNT_K_FRONT,
    CAB_MOUNT_C_FRONT,
    heaveForcePerCornerN + pitchTransferN - rollTransferN + idleForceN - idleMicroSide,
    joint + frontExtra,
    safeDt,
  );
  stepMount(
    state.rearLeft,
    CAB_MOUNT_K_REAR,
    CAB_MOUNT_C_REAR,
    heaveForcePerCornerN - pitchTransferN + rollTransferN + idleForceN + idleMicroSide + coupledRearBias,
    joint * 0.42 + frontExtra * 0.2,
    safeDt,
  );
  stepMount(
    state.rearRight,
    CAB_MOUNT_K_REAR,
    CAB_MOUNT_C_REAR,
    heaveForcePerCornerN - pitchTransferN - rollTransferN + idleForceN - idleMicroSide + coupledRearBias,
    joint * 0.42 + frontExtra * 0.2,
    safeDt,
  );

  resolveOutputs(state);
  return sampleFromState(state, impulseEvent, impulseStrength);
}

function resolveOutputs(state: CabSuspensionState): void {
  const fl = state.frontLeft.compression;
  const fr = state.frontRight.compression;
  const rl = state.rearLeft.compression;
  const rr = state.rearRight.compression;
  const frontAvg = (fl + fr) * 0.5;
  const rearAvg = (rl + rr) * 0.5;
  const leftAvg = (fl + rl) * 0.5;
  const rightAvg = (fr + rr) * 0.5;
  const avg = (fl + fr + rl + rr) * 0.25;

  const intensityFactor = Math.max(1, state.intensity);
  // Positive compression = cab moves down relative to chassis.
  state.heaveY = clampNum(-avg * 1.18, -0.085 * intensityFactor, 0.085 * intensityFactor);
  // Front compression > rear → nose dive (negative pitch; +pitch = nose up).
  state.pitch = clampNum(-(frontAvg - rearAvg) * 1.55, -0.062 * intensityFactor, 0.062 * intensityFactor);
  // Left compression > right → body rolls toward left/outside (positive roll).
  state.roll = clampNum((leftAvg - rightAvg) * 1.55, -0.070 * intensityFactor, 0.070 * intensityFactor);
}

function sampleFromState(state: CabSuspensionState, impulseEvent: boolean, impulseStrength: number): CabSuspensionSample {
  return {
    heaveY: state.heaveY,
    pitch: state.pitch,
    roll: state.roll,
    mountCompression: [
      state.frontLeft.compression,
      state.frontRight.compression,
      state.rearLeft.compression,
      state.rearRight.compression,
    ],
    impulseEvent,
    impulseStrength,
    intensity: state.intensity,
  };
}

export interface CabSuspensionTelemetry {
  intensity: number;
  heaveY: number;
  pitch: number;
  roll: number;
  mounts: [number, number, number, number];
  impulseCount: number;
  lastImpulseStrength: number;
  active: boolean;
}

export function getCabSuspensionTelemetry(state: CabSuspensionState): CabSuspensionTelemetry {
  const mounts: [number, number, number, number] = [
    +state.frontLeft.compression.toFixed(5),
    +state.frontRight.compression.toFixed(5),
    +state.rearLeft.compression.toFixed(5),
    +state.rearRight.compression.toFixed(5),
  ];
  return {
    intensity: +state.intensity.toFixed(3),
    heaveY: +state.heaveY.toFixed(5),
    pitch: +state.pitch.toFixed(5),
    roll: +state.roll.toFixed(5),
    mounts,
    impulseCount: state.impulseCount,
    lastImpulseStrength: +state.lastImpulseStrength.toFixed(3),
    active: Math.abs(state.heaveY) > 0.0004 || Math.abs(state.pitch) > 0.0004 || Math.abs(state.roll) > 0.0004,
  };
}
