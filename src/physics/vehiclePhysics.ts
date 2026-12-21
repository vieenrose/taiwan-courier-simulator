import { clamp, wrapAngle, worldForwardFromYaw, worldRightFromYaw } from "../engine/coords";
import {
  createInitialDrivetrainState,
  formatGearLabel,
  pickBestGearForSpeed,
  requestSequentialShift,
  adjustRetarderStage,
  toggleCruiseControl,
  adjustCruiseSpeed,
  stepDrivetrain,
  AIR_LOW_WARN_BAR,
  IDLE_RPM,
  DEFAULT_POWERTRAIN_SPEC,
  type DrivetrainState,
  type GearIndex,
  type PowertrainSpec,
  type TransmissionMode,
} from "./drivetrainModel";
import {
  resolveVehicleObbCollision,
  testObbCircle,
  type Obb2D,
} from "./obbCollision";
import { maxSteerAngleRad, stepKeyboardSteerAxis } from "./steeringCurve";
import {
  createCabSuspensionState,
  resetCabSuspensionState,
  stepCabSuspension,
  getCabSuspensionTelemetry,
  clampIntensity,
  CAB_SUSPENSION_DEFAULT_SCALE,
  type CabSuspensionState,
  type CabSuspensionTelemetry,
} from "./cabSuspension";
import { P14_PHYSICS_TUNING, computeUndersteerFactor, computeTandemScrub } from "../world/phase14Specs";

/**
 * Fixed-120 Hz 3D Sprung Articulated Heavy-Truck Physics Engine (6x4 Tractor + Tri-Axle Trailer).
 *
 * Zero DOM / Babylon rendering dependencies so `npm test` directly drives the real physics!
 *
 * Features:
 *  - Fixed-timestep accumulator (FIXED_DT = 1/120 s, clamped frame dt <= 0.05 s)
 *  - 6 tractor wheel stations + 6 trailer wheel stations heightfield spring-damper suspension
 *  - Secondary Cab Air-Ride damped spring-mass (pitch/heave/roll felt in Cab View!)
 *  - 13 L 460 hp / 2,250 Nm diesel + 12-speed Automated/Sequential gearbox, 3-stage Retarder,
 *    Air-Brake reservoir, Brake-Hold stop latch, Parking Handbrake, Cruise Control
 *  - True cargo mass (0–35 t) + tractor (8.5 t) + trailer (6.8 t) longitudinal force balance
 *  - Independent 3D trailer body with physical fifth-wheel coupling/uncoupling (`T`) & landing gear
 *  - Soft progressive jackknife stop (75° bump-stop, 80° mechanical lock, 68° warning)
 *  - SAT OBB glancing collision & deflection solver (guardrails, tunnels, bridges, buildings, traffic)
 *  - ETS2 turn signal state machine with automatic cancel after completing a turn (>18°)
 */

export const FIXED_DT = 1 / 120;
export const MAX_FRAME_DT = 0.05;

export const TRACTOR_MASS_KG = 8500;
export const EMPTY_TRAILER_MASS_KG = 6800;

export const TRACTOR_WHEELBASE_M = 3.90;
export const HITCH_AHEAD_OF_REAR_AXLE_M = 0.50;
export const KINGPIN_TO_TRAILER_AXLE_M = 7.40;
export const WHEEL_RADIUS_M = 0.525;

// Vehicle OBB half-extents matching src/truck.ts visual dimensions exactly
export const TRACTOR_OBB_LOCAL_Z = 1.55;
export const TRACTOR_OBB_HALF_W = 1.28;
export const TRACTOR_OBB_HALF_L = 3.45;

export const TRAILER_OBB_LOCAL_Z_FROM_KINGPIN = -5.625;
export const TRAILER_OBB_HALF_W = 1.32;
export const TRAILER_OBB_HALF_L = 6.38;

export const COUPLE_MAX_DIST_M = 1.35;
export const COUPLE_MAX_YAW_DEG = 26;
export const COUPLE_MAX_SPEED_KMH = 3.5;
export const UNCOUPLE_MAX_SPEED_KMH = 2.0;

export const JACKKNIFE_WARN_RAD = (68 * Math.PI) / 180;
export const JACKKNIFE_SOFT_RAD = (75 * Math.PI) / 180;
export const JACKKNIFE_HARD_RAD = (80 * Math.PI) / 180;

export type BlinkerState = "off" | "left" | "right" | "hazard";

export interface WheelStation {
  readonly id: string;
  readonly localX: number;
  readonly localZ: number;
  readonly steered: boolean;
  worldX: number;
  worldZ: number;
  groundY: number;
  /** Spring compression [0..0.28 m] for telemetry/visuals. */
  compression: number;
  /** Vertical hub displacement relative to nominal rest y = 0.525 m. */
  hubOffsetY: number;
  grounded: boolean;
}

export interface DynamicPropCollider {
  id: string;
  x: number;
  z: number;
  radius: number;
  active: boolean;
}

export interface PropHitEvent {
  id: string;
  contactX: number;
  contactZ: number;
  impulseX: number;
  impulseZ: number;
  speedMps: number;
}

export interface PhysicsDriveInput {
  throttle: number; // 0..1
  brake: number;    // 0..1
  /** -1 (player RIGHT / D) .. +1 (player LEFT / A), screen-relative. */
  steer: number;
  handbrake: boolean;
  /** True when steer comes from digital keyboard keys (applies progressive shaping). */
  steerIsDigital?: boolean;
}

export interface PhysicsStepOptions {
  offroad: boolean;
  wrongWay: boolean;
  getGroundHeight: (x: number, z: number) => number;
  obstacles?: readonly Obb2D[];
  dynamicProps?: readonly DynamicPropCollider[];
}

export interface CouplingCheck {
  coupled: boolean;
  canCouple: boolean;
  canUncouple: boolean;
  distM: number;
  yawDiffDeg: number;
  reason: "ok" | "too_far" | "misaligned" | "too_fast" | "already_coupled";
}

export interface CouplingActionResult {
  ok: boolean;
  action: "coupled" | "uncoupled" | "none";
  reason: "ok" | "too_far" | "misaligned" | "too_fast";
  distM: number;
  yawDiffDeg: number;
}

export interface PhysicsSnapshot {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  speed: number;
  speedKmh: number;
  steerAngle: number;
  wheelSpin: number;
  trailerWheelSpin: number;
  // Cab air-ride relative motion (4-point spring-damper outputs)
  cabHeaveY: number;
  cabPitch: number;
  cabRoll: number;
  /** Phase 10: [frontLeft, frontRight, rearLeft, rearRight] mount compression (m). */
  cabMountCompression: [number, number, number, number];
  cabSuspensionIntensity: number;
  jointThumpEvent: boolean;
  jointThumpStrength: number;
  retarderEffort: number;
  // Trailer independent body state
  coupled: boolean;
  landingGearDeploy: number; // 0 = retracted, 1 = extended
  trailerKingpinX: number;
  trailerKingpinY: number;
  trailerKingpinZ: number;
  trailerX: number;
  trailerY: number;
  trailerZ: number;
  trailerYaw: number;
  trailerPitch: number;
  trailerRoll: number;
  trailerSpeed: number;
  jackknifeRad: number;
  jackknifeWarning: boolean;
  // Drivetrain & systems
  gear: string;
  gearIndex: GearIndex;
  transmissionMode: TransmissionMode;
  rpm: number;
  turboBar: number;
  airPressureBar: number;
  lowAirWarning: boolean;
  retarderStage: 0 | 1 | 2 | 3;
  cruiseEnabled: boolean;
  cruiseTargetKmh: number;
  handbrake: boolean;
  cargoMassTonnes: number;
  totalMassTonnes: number;
  // Signals & lights
  blinker: BlinkerState;
  blinkerFlashOn: boolean;
  lightsOn: boolean;
  // Step flags & telemetry
  offroad: boolean;
  wrongWay: boolean;
  hitSomething: boolean;
  impactKmh: number;
  hitKind: import("./obbCollision").ObstacleKind | null;
  glancingScrape: boolean;
  glancingScrapeCount: number;
  airHissEvent: boolean;
  shiftEvent: boolean;
  blinkerTickEvent: boolean;
  /** Phase 14 WP14.2: understeer, tandem scrub & tactile cab roll damping telemetry. */
  understeerFactor: number;
  tandemScrub: number;
  tandemScrubResistanceN: number;
  tandemScrubActive: boolean;
  cabRollDamping: number;
  couplingStatus: CouplingCheck;
  propHits: PropHitEvent[];
}

function createTractorWheels(): WheelStation[] {
  return [
    { id: "tr_fl", localX: -1.02, localZ: TRACTOR_WHEELBASE_M, steered: true, worldX: 0, worldZ: 0, groundY: 0, compression: 0.08, hubOffsetY: 0, grounded: true },
    { id: "tr_fr", localX: 1.02, localZ: TRACTOR_WHEELBASE_M, steered: true, worldX: 0, worldZ: 0, groundY: 0, compression: 0.08, hubOffsetY: 0, grounded: true },
    { id: "tr_ml", localX: -0.95, localZ: 0.75, steered: false, worldX: 0, worldZ: 0, groundY: 0, compression: 0.08, hubOffsetY: 0, grounded: true },
    { id: "tr_mr", localX: 0.95, localZ: 0.75, steered: false, worldX: 0, worldZ: 0, groundY: 0, compression: 0.08, hubOffsetY: 0, grounded: true },
    { id: "tr_rl", localX: -0.95, localZ: -0.62, steered: false, worldX: 0, worldZ: 0, groundY: 0, compression: 0.08, hubOffsetY: 0, grounded: true },
    { id: "tr_rr", localX: 0.95, localZ: -0.62, steered: false, worldX: 0, worldZ: 0, groundY: 0, compression: 0.08, hubOffsetY: 0, grounded: true },
  ];
}

function createTrailerWheels(): WheelStation[] {
  return [
    { id: "tl_1l", localX: -1.05, localZ: -6.10, steered: false, worldX: 0, worldZ: 0, groundY: 0, compression: 0.08, hubOffsetY: 0, grounded: true },
    { id: "tl_1r", localX: 1.05, localZ: -6.10, steered: false, worldX: 0, worldZ: 0, groundY: 0, compression: 0.08, hubOffsetY: 0, grounded: true },
    { id: "tl_2l", localX: -1.05, localZ: -7.40, steered: false, worldX: 0, worldZ: 0, groundY: 0, compression: 0.08, hubOffsetY: 0, grounded: true },
    { id: "tl_2r", localX: 1.05, localZ: -7.40, steered: false, worldX: 0, worldZ: 0, groundY: 0, compression: 0.08, hubOffsetY: 0, grounded: true },
    { id: "tl_3l", localX: -1.05, localZ: -8.70, steered: false, worldX: 0, worldZ: 0, groundY: 0, compression: 0.08, hubOffsetY: 0, grounded: true },
    { id: "tl_3r", localX: 1.05, localZ: -8.70, steered: false, worldX: 0, worldZ: 0, groundY: 0, compression: 0.08, hubOffsetY: 0, grounded: true },
  ];
}

export class VehiclePhysics {
  // Tractor pose & kinematics
  x = 0;
  y = 0;
  z = 0;
  yaw = 0;
  pitch = 0;
  roll = 0;
  speed = 0; // signed longitudinal m/s
  yawRate = 0;
  steerAngle = 0; // rad, visual front wheel pivot rotation.y (+ = screen-right)
  private understeerFactor = 1;
  private tandemScrub = 0;
  private tandemScrubResistanceN = 0;
  private tandemScrubActive = false;
  private kbSteerAxis = 0;
  private wetGripFactor = 1.0;

  /** Scale road traction/braking grip (1.0 = dry asphalt, ~0.80 = heavy rain wet road). */
  setWetGripFactor(factor: number): void {
    this.wetGripFactor = clamp(Number.isFinite(factor) ? factor : 1.0, 0.55, 1.0);
  }

  getWetGripFactor(): number {
    return this.wetGripFactor;
  }

  // Suspension spring-damper dynamics (chassis relative to ground plane)
  private groundPlaneY = 0;
  private prevGroundPlaneY = 0;
  private groundPitch = 0;
  private groundRoll = 0;
  private heaveOffset = 0;
  private heaveVel = 0;
  private dynPitch = 0;
  private dynPitchVel = 0;
  private dynRoll = 0;
  private dynRollVel = 0;
  private lastAccel = 0;
  private prevSpeed = 0;

  // Phase 10: Secondary 4-point Cab-Over-Chassis Spring Suspension (relative to tractor frame)
  cabHeaveY = 0;
  cabPitch = 0;
  cabRoll = 0;
  readonly cabSuspension: CabSuspensionState = createCabSuspensionState(CAB_SUSPENSION_DEFAULT_SCALE);
  private pendingJointImpulse = 0;
  private pendingFrontImpulse = 0;
  private frameJointThump = false;
  private frameJointThumpStrength = 0;

  // Trailer independent body state
  coupled = true;
  landingGearDeploy = 0; // 0 = retracted, 1 = extended
  trailerKingpinX = 0;
  trailerKingpinY = 0;
  trailerKingpinZ = 0;
  trailerX = 0; // tri-axle bogie midpoint world X
  trailerY = 0; // trailer kingpin world Y
  trailerZ = 0; // tri-axle bogie midpoint world Z
  trailerYaw = 0;
  trailerPitch = 0;
  trailerRoll = 0;
  private trailerDynRoll = 0;
  private trailerDynRollVel = 0;
  trailerSpeed = 0;
  jackknifeWarning = false;

  // Wheel stations & spin angles
  readonly tractorWheels: WheelStation[] = createTractorWheels();
  readonly trailerWheels: WheelStation[] = createTrailerWheels();
  wheelSpin = 0;
  trailerWheelSpin = 0;

  // Drivetrain & cargo
  readonly drivetrain: DrivetrainState = createInitialDrivetrainState("auto");
  powertrain: PowertrainSpec = DEFAULT_POWERTRAIN_SPEC;
  cargoMassTonnes = 0; // 0..35 t

  // Signals & lighting
  blinker: BlinkerState = "off";
  blinkerFlashOn = false;
  private blinkerTimer = 0;
  private blinkerTurnArmed = false;
  lightsOn = false;

  // Fixed-timestep accumulator & per-frame diagnostics
  private accumulator = 0;
  private simClock = 0;
  offroad = false;
  wrongWay = false;
  hitSomething = false;
  impactKmh = 0;
  hitKind: import("./obbCollision").ObstacleKind | null = null;
  glancingScrape = false;
  glancingScrapeCount = 0;
  private frameAirHiss = false;
  private frameShift = false;
  private frameBlinkerTick = false;
  private framePropHits: PropHitEvent[] = [];

  // ------------------------------------------------------------------ Setup / Controls

  setCargoMassTonnes(tonnes: number): void {
    this.cargoMassTonnes = clamp(Number.isFinite(tonnes) ? tonnes : 0, 0, 35);
  }

  getActiveCargoMassTonnes(): number {
    return this.coupled ? this.cargoMassTonnes : 0;
  }

  // Compact Van (Tier 1 B2C Courier) runtime override — null for legacy heavy-rig unit tests.
  private compactVanOverride: {
    totalMassKg: number;
    wheelbaseM: number;
    maxSteerRad: number;
    tireRadiusM: number;
    halfW: number;
    halfL: number;
    computeDriveForceN?: (speedMps: number, throttle: number, brake: number, gearSign: number) => number;
  } | null = null;

  setCompactVanOverride(cfg: {
    totalMassKg: number;
    wheelbaseM: number;
    maxSteerRad: number;
    tireRadiusM: number;
    halfW: number;
    halfL: number;
    computeDriveForceN?: (speedMps: number, throttle: number, brake: number, gearSign: number) => number;
  } | null): void {
    this.compactVanOverride = cfg;
    if (cfg) {
      this.coupled = false;
      this.landingGearDeploy = 0;
      this.jackknifeWarning = false;
    }
  }

  getTotalMassKg(): number {
    if (this.compactVanOverride) return this.compactVanOverride.totalMassKg;
    const tractorMassKg = this.powertrain.tractorMassKg ?? TRACTOR_MASS_KG;
    if (!this.coupled) return tractorMassKg;
    return tractorMassKg + EMPTY_TRAILER_MASS_KG + this.cargoMassTonnes * 1000;
  }

  setPowertrainSpec(spec: PowertrainSpec): void {
    this.powertrain = spec;
    if (this.drivetrain.gearIndex > spec.gearCount) {
      this.drivetrain.gearIndex = spec.gearCount as GearIndex;
      this.drivetrain.targetGearIndex = spec.gearCount as GearIndex;
    }
  }

  /** Phase 10: live Gameplay "Cab Suspension" slider (0.0–1.5, default 1.0). */
  setCabSuspensionIntensity(scale: number): number {
    const next = clampIntensity(scale);
    this.cabSuspension.intensity = next;
    return next;
  }

  getCabSuspensionIntensity(): number {
    return this.cabSuspension.intensity;
  }

  getCabSuspensionTelemetry(): CabSuspensionTelemetry {
    return getCabSuspensionTelemetry(this.cabSuspension);
  }

  /**
   * Phase 10: trigger a bridge/road expansion-joint thump impulse (vertical m/s
   * added to front axle mounts, 42% to the rear bogie mounts).
   */
  applyCabJointImpulse(strength = 1): void {
    if (!Number.isFinite(strength) || strength <= 0) return;
    this.pendingJointImpulse = Math.min(1.5, this.pendingJointImpulse + clamp(strength, 0, 1.5));
  }

  /** Extra front-axle-only seam/brake-dive impulse (used by collisions / shift torque cut). */
  applyCabFrontImpulse(velocityMps: number): void {
    if (!Number.isFinite(velocityMps)) return;
    this.pendingFrontImpulse = clamp(this.pendingFrontImpulse + velocityMps, -1.5, 1.5);
  }

  getPowertrainSpec(): PowertrainSpec {
    return this.powertrain;
  }

  setTransmissionMode(mode: TransmissionMode): void {
    this.drivetrain.mode = mode;
    if (mode === "sequential" && this.drivetrain.gearIndex === 0 && Math.abs(this.speed) > 0.5) {
      this.drivetrain.gearIndex = pickBestGearForSpeed(this.speed, this.getTotalMassKg(), this.pitch, this.powertrain);
      this.drivetrain.targetGearIndex = this.drivetrain.gearIndex;
    }
  }

  toggleTransmissionMode(): TransmissionMode {
    const next: TransmissionMode = this.drivetrain.mode === "auto" ? "sequential" : "auto";
    this.setTransmissionMode(next);
    return next;
  }

  shiftUp(): boolean {
    if (this.drivetrain.mode !== "sequential") return false;
    return requestSequentialShift(this.drivetrain, 1, this.speed, this.powertrain);
  }

  shiftDown(): boolean {
    if (this.drivetrain.mode !== "sequential") return false;
    return requestSequentialShift(this.drivetrain, -1, this.speed, this.powertrain);
  }

  retarderUp(): 0 | 1 | 2 | 3 {
    return adjustRetarderStage(this.drivetrain, 1);
  }

  retarderDown(): 0 | 1 | 2 | 3 {
    return adjustRetarderStage(this.drivetrain, -1);
  }

  setRetarderStage(stage: 0 | 1 | 2 | 3): void {
    this.drivetrain.retarderStage = clamp(Math.round(stage), 0, 3) as 0 | 1 | 2 | 3;
    if (this.drivetrain.retarderStage > 0) this.drivetrain.cruiseEnabled = false;
  }

  toggleCruise(): boolean {
    return toggleCruiseControl(this.drivetrain, this.speed);
  }

  adjustCruise(deltaKmh: number): number {
    return adjustCruiseSpeed(this.drivetrain, deltaKmh);
  }

  toggleBlinker(side: "left" | "right" | "hazard"): BlinkerState {
    if (this.blinker === side) {
      this.blinker = "off";
      this.blinkerFlashOn = false;
      this.blinkerTurnArmed = false;
    } else {
      this.blinker = side;
      this.blinkerFlashOn = true;
      this.blinkerTimer = 0;
      this.blinkerTurnArmed = false;
      this.frameBlinkerTick = true;
    }
    return this.blinker;
  }

  toggleLights(): boolean {
    this.lightsOn = !this.lightsOn;
    return this.lightsOn;
  }

  /** Set signed vehicle speed (used by debugSetSim / tests), syncing gear & RPM cleanly. */
  setSpeedMps(speedMps: number): void {
    this.speed = Number.isFinite(speedMps) ? speedMps : 0;
    this.prevSpeed = this.speed;
    if (this.coupled) this.trailerSpeed = this.speed;
    const g = pickBestGearForSpeed(this.speed, this.getTotalMassKg(), this.pitch, this.powertrain);
    this.drivetrain.gearIndex = g;
    this.drivetrain.targetGearIndex = g;
    this.drivetrain.shiftTimer = 0;
    this.drivetrain.brakeHoldLatched = false;
    if (Math.abs(this.speed) <= 0.16) {
      this.drivetrain.gearIndex = 0;
      this.drivetrain.targetGearIndex = 0;
      this.drivetrain.rpm = IDLE_RPM;
      this.drivetrain.cruiseEnabled = false;
    }
  }

  /**
   * Place the trailer independently (uncoupled, parked on extended landing gear)
   * at a specific kingpin world pose — used by Freight Market yard pickups!
   */
  placeTrailerUncoupled(
    kingpinX: number,
    kingpinZ: number,
    trailerYaw: number,
    getGroundHeight?: (wx: number, wz: number) => number,
  ): void {
    this.coupled = false;
    this.landingGearDeploy = 1;
    this.trailerYaw = wrapAngle(trailerYaw);
    const fwd = worldForwardFromYaw(this.trailerYaw);
    this.trailerKingpinX = kingpinX;
    this.trailerKingpinZ = kingpinZ;
    this.trailerX = kingpinX - fwd.x * KINGPIN_TO_TRAILER_AXLE_M;
    this.trailerZ = kingpinZ - fwd.z * KINGPIN_TO_TRAILER_AXLE_M;
    this.trailerSpeed = 0;
    if (getGroundHeight) {
      this.snapSuspensionToGround(getGroundHeight);
    }
  }

  /** Place tractor (and coupled trailer) cleanly at world pose `(x, z, yaw)` on ground. */
  setPose(
    x: number,
    z: number,
    yaw: number,
    getGroundHeight?: (wx: number, wz: number) => number,
    keepUncoupled = false,
  ): void {
    this.x = x;
    this.z = z;
    this.yaw = wrapAngle(yaw);
    this.speed = 0;
    this.prevSpeed = 0;
    this.yawRate = 0;
    this.steerAngle = 0;
    this.kbSteerAxis = 0;
    this.accumulator = 0;

    this.heaveOffset = 0;
    this.heaveVel = 0;
    this.dynPitch = 0;
    this.dynPitchVel = 0;
    this.dynRoll = 0;
    this.dynRollVel = 0;
    this.lastAccel = 0;
    resetCabSuspensionState(this.cabSuspension);
    this.cabHeaveY = 0;
    this.cabPitch = 0;
    this.cabRoll = 0;
    this.pendingJointImpulse = 0;
    this.pendingFrontImpulse = 0;
    this.frameJointThump = false;
    this.frameJointThumpStrength = 0;
    this.trailerDynRoll = 0;
    this.trailerDynRollVel = 0;
    this.glancingScrapeCount = 0;

    this.drivetrain.gearIndex = 0;
    this.drivetrain.targetGearIndex = 0;
    this.drivetrain.rpm = IDLE_RPM;
    this.drivetrain.turboBar = 0;
    this.drivetrain.shiftTimer = 0;
    this.drivetrain.shiftCooldown = 0;
    this.drivetrain.brakeHoldLatched = false;
    this.drivetrain.cruiseEnabled = false;
    this.drivetrain.airPressureBar = Math.max(this.drivetrain.airPressureBar, 9.5);

    if (!keepUncoupled) {
      this.coupled = true;
      this.landingGearDeploy = 0;
      const fwd = worldForwardFromYaw(this.yaw);
      const h = this.getTractorHitchWorld();
      this.trailerKingpinX = h.x;
      this.trailerKingpinZ = h.z;
      this.trailerYaw = this.yaw;
      this.trailerX = h.x - fwd.x * KINGPIN_TO_TRAILER_AXLE_M;
      this.trailerZ = h.z - fwd.z * KINGPIN_TO_TRAILER_AXLE_M;
      this.trailerSpeed = 0;
    }

    if (getGroundHeight) {
      this.snapSuspensionToGround(getGroundHeight);
    }
  }

  /** World XZ of tractor fifth-wheel plate. */
  getTractorHitchWorld(): { x: number; z: number } {
    const fwd = worldForwardFromYaw(this.yaw);
    return {
      x: this.x + fwd.x * HITCH_AHEAD_OF_REAR_AXLE_M,
      z: this.z + fwd.z * HITCH_AHEAD_OF_REAR_AXLE_M,
    };
  }

  /** World OBB of tractor chassis (or Tier 1 Compact Van when override active). */
  getTractorObb(): Obb2D {
    if (this.compactVanOverride) {
      return {
        cx: this.x,
        cz: this.z,
        halfW: this.compactVanOverride.halfW,
        halfL: this.compactVanOverride.halfL,
        yaw: this.yaw,
      };
    }
    const fwd = worldForwardFromYaw(this.yaw);
    return {
      cx: this.x + fwd.x * TRACTOR_OBB_LOCAL_Z,
      cz: this.z + fwd.z * TRACTOR_OBB_LOCAL_Z,
      halfW: TRACTOR_OBB_HALF_W,
      halfL: TRACTOR_OBB_HALF_L,
      yaw: this.yaw,
    };
  }

  /** World OBB of trailer box (valid whether coupled or parked!). */
  getTrailerObb(): Obb2D {
    const fwd = worldForwardFromYaw(this.trailerYaw);
    return {
      cx: this.trailerKingpinX + fwd.x * TRAILER_OBB_LOCAL_Z_FROM_KINGPIN,
      cz: this.trailerKingpinZ + fwd.z * TRAILER_OBB_LOCAL_Z_FROM_KINGPIN,
      halfW: TRAILER_OBB_HALF_W,
      halfL: TRAILER_OBB_HALF_L,
      yaw: this.trailerYaw,
    };
  }

  /** Inspect whether fifth-wheel coupling or uncoupling is currently valid. */
  checkCouplingStatus(): CouplingCheck {
    const h = this.getTractorHitchWorld();
    const distM = Math.hypot(h.x - this.trailerKingpinX, h.z - this.trailerKingpinZ);
    const yawDiffDeg = (Math.abs(wrapAngle(this.yaw - this.trailerYaw)) * 180) / Math.PI;
    const absKmh = Math.abs(this.speed * 3.6);

    if (this.coupled) {
      const canUncouple = absKmh < UNCOUPLE_MAX_SPEED_KMH;
      return {
        coupled: true,
        canCouple: false,
        canUncouple,
        distM: 0,
        yawDiffDeg,
        reason: canUncouple ? "already_coupled" : "too_fast",
      };
    }

    if (absKmh >= COUPLE_MAX_SPEED_KMH) {
      return { coupled: false, canCouple: false, canUncouple: false, distM, yawDiffDeg, reason: "too_fast" };
    }
    if (distM > COUPLE_MAX_DIST_M) {
      return { coupled: false, canCouple: false, canUncouple: false, distM, yawDiffDeg, reason: "too_far" };
    }
    if (yawDiffDeg > COUPLE_MAX_YAW_DEG) {
      return { coupled: false, canCouple: false, canUncouple: false, distM, yawDiffDeg, reason: "misaligned" };
    }
    return { coupled: false, canCouple: true, canUncouple: false, distM, yawDiffDeg, reason: "ok" };
  }

  /** Execute physical fifth-wheel coupling or uncoupling (`T` key). */
  toggleCoupling(): CouplingActionResult {
    const status = this.checkCouplingStatus();
    if (this.coupled) {
      if (!status.canUncouple) {
        return { ok: false, action: "none", reason: "too_fast", distM: 0, yawDiffDeg: status.yawDiffDeg };
      }
      // Lock trailer kingpin at current fifth-wheel world coordinates & release lock
      const h = this.getTractorHitchWorld();
      this.trailerKingpinX = h.x;
      this.trailerKingpinZ = h.z;
      this.trailerSpeed = 0;
      this.coupled = false;
      this.drivetrain.airPressureBar = Math.max(0, this.drivetrain.airPressureBar - 0.25);
      this.frameAirHiss = true;
      return { ok: true, action: "uncoupled", reason: "ok", distM: 0, yawDiffDeg: status.yawDiffDeg };
    }

    if (!status.canCouple) {
      return {
        ok: false,
        action: "none",
        reason: status.reason === "already_coupled" ? "ok" : status.reason,
        distM: status.distM,
        yawDiffDeg: status.yawDiffDeg,
      };
    }

    // Lock fifth wheel onto trailer kingpin and re-establish articulated constraint
    const h = this.getTractorHitchWorld();
    const fwdT = worldForwardFromYaw(this.trailerYaw);
    this.trailerKingpinX = h.x;
    this.trailerKingpinZ = h.z;
    this.trailerX = h.x - fwdT.x * KINGPIN_TO_TRAILER_AXLE_M;
    this.trailerZ = h.z - fwdT.z * KINGPIN_TO_TRAILER_AXLE_M;
    this.coupled = true;
    this.drivetrain.airPressureBar = Math.max(0, this.drivetrain.airPressureBar - 0.30);
    this.frameAirHiss = true;
    return { ok: true, action: "coupled", reason: "ok", distM: status.distM, yawDiffDeg: status.yawDiffDeg };
  }

  // ------------------------------------------------------------------ Fixed-120 Hz Step

  /**
   * Advance the simulation by frame delta `frameDt` (clamped to <= 0.05 s) using
   * fixed 120 Hz substeps so physics is 100% deterministic across 30 / 60 / 120 FPS!
   */
  step(frameDt: number, input: PhysicsDriveInput, opts: PhysicsStepOptions): PhysicsSnapshot {
    const dtClamped = clamp(Number.isFinite(frameDt) ? frameDt : 0, 0, MAX_FRAME_DT);

    // Reset per-frame transient flags
    this.hitSomething = false;
    this.impactKmh = 0;
    this.hitKind = null;
    this.glancingScrape = false;
    this.frameAirHiss = false;
    this.frameShift = false;
    this.frameBlinkerTick = false;
    this.frameJointThump = false;
    this.frameJointThumpStrength = 0;
    this.framePropHits = [];
    this.offroad = opts.offroad;
    this.wrongWay = opts.wrongWay;

    this.accumulator += dtClamped;
    let steps = 0;
    const maxSubsteps = 8; // safety guard (> 0.05 / (1/120) = 6)
    while (this.accumulator >= FIXED_DT - 1e-7 && steps < maxSubsteps) {
      this.stepFixed(FIXED_DT, input, opts);
      this.accumulator = Math.max(0, this.accumulator - FIXED_DT);
      steps++;
    }

    // If dt was tiny (< FIXED_DT, e.g. >120 Hz monitor), still ensure blinker/suspension stays valid
    if (steps === 0 && dtClamped === 0) {
      this.snapSuspensionToGround(opts.getGroundHeight);
    }

    return this.getSnapshot();
  }

  /** Step a single deterministic 1/120 s physics tick. */
  private stepFixed(dt: number, input: PhysicsDriveInput, opts: PhysicsStepOptions): void {
    this.simClock += dt;
    this.drivetrain.airHissEvent = false;
    this.drivetrain.shiftEvent = false;

    const absSpeed = Math.abs(this.speed);

    // 1) Speed-Adaptive Non-Linear Steering & Caster Self-Centering
    const cv = this.compactVanOverride;
    const maxSteer = cv
      ? cv.maxSteerRad * Math.max(0.28, 1 - (absSpeed / 36) * 0.65)
      : maxSteerAngleRad(absSpeed, this.coupled);
    let steerCmd = clamp(input.steer, -1, 1);
    if (input.steerIsDigital) {
      this.kbSteerAxis = stepKeyboardSteerAxis(this.kbSteerAxis, steerCmd, absSpeed, dt);
      steerCmd = this.kbSteerAxis;
    } else {
      this.kbSteerAxis = steerCmd;
    }
    // SIGN: DriveInput.steer > 0 = player LEFT (A), Babylon pivot rotation.y < 0 = wheels point LEFT!
    const steerTarget = -steerCmd * maxSteer;
    const steerRate = steerCmd !== 0 ? 3.2 : 3.4 + clamp(absSpeed / 20, 0, 1) * 2.4;
    this.steerAngle += clamp(steerTarget - this.steerAngle, -steerRate * dt, steerRate * dt);

    // 2) Turn-Signal Oscillator & Auto-Cancel (>18° turn then return through center)
    this.stepBlinker(dt);

    // 3) 12-Speed Diesel Drivetrain, Retarder, Air Brakes, Handbrake & Cruise Control
    const totalMassKg = this.getTotalMassKg();
    const dtRes = stepDrivetrain(
      this.drivetrain,
      { throttle: input.throttle, brake: input.brake, handbrake: input.handbrake },
      {
        speedMps: this.speed,
        pitchRad: this.groundPitch, // physical road grade slope!
        totalMassKg,
        coupled: this.coupled,
        offroad: opts.offroad,
        powertrain: this.powertrain,
      },
      dt,
    );
    if (this.drivetrain.airHissEvent) this.frameAirHiss = true;
    if (this.drivetrain.shiftEvent) this.frameShift = true;

    // 4) Longitudinal Velocity Integration (F = m * a; rain slightly reduces wet-road traction/braking grip!)
    // Phase 14 WP14.2: speed-dependent understeer & multi-axle tandem scrub resistance.
    const cargoT = this.getActiveCargoMassTonnes();
    const relArt = this.coupled ? wrapAngle(this.yaw - this.trailerYaw) : 0;
    this.understeerFactor = computeUndersteerFactor({
      speedMps: this.speed, steerAngleRad: this.steerAngle, wetGripFactor: this.wetGripFactor, cargoTonnes: cargoT,
    });
    const scrub = computeTandemScrub({
      coupled: this.coupled, speedMps: this.speed, articulationRad: relArt, steerAngleRad: this.steerAngle, cargoTonnes: cargoT,
    });
    this.tandemScrub = scrub.scrub;
    this.tandemScrubResistanceN = scrub.resistanceN;
    this.tandemScrubActive = scrub.active;
    this.prevSpeed = this.speed;
    if (dtRes.holdZero) {
      this.speed = 0;
      this.lastAccel = 0;
    } else {
      const driveDir = Math.sign(this.speed || this.prevSpeed) || 0;
      const scrubForce = scrub.resistanceN > 0 && Math.abs(this.prevSpeed) > 0.2 ? driveDir * scrub.resistanceN : 0;
      let netForceN = dtRes.netLongitudinalForceN;
      if (this.compactVanOverride?.computeDriveForceN && input.throttle > 0.01 && input.brake < 0.05 && !input.handbrake) {
        const gearSign = this.speed < -0.15 ? -1 : 1;
        const vanF = this.compactVanOverride.computeDriveForceN(this.speed, input.throttle, input.brake, gearSign);
        const aeroDrag = 0.5 * 1.225 * 0.42 * 2.75 * this.speed * Math.abs(this.speed);
        const gradeF = totalMassKg * 9.81 * Math.sin(this.groundPitch);
        const rollF = driveDir * totalMassKg * 9.81 * (opts.offroad ? 0.045 : 0.014);
        netForceN = vanF - aeroDrag - gradeF - rollF;
      } else if (this.compactVanOverride && input.brake > 0.05) {
        const brakeDir = Math.sign(this.speed || 1);
        const maxBrakeN = totalMassKg * 8.6 * input.brake;
        netForceN = Math.abs(this.speed) < 0.25 && input.throttle < 0.02
          ? -totalMassKg * 9.81 * Math.sin(this.groundPitch)
          : -brakeDir * maxBrakeN;
      }
      const accel = (netForceN * this.wetGripFactor - scrubForce) / totalMassKg;
      this.speed += accel * dt;
      if (scrubForce !== 0 && Math.sign(this.speed) !== Math.sign(this.prevSpeed) && this.prevSpeed !== 0) {
        this.speed = 0;
      }
      // Prevent brake-hold latch or handbrake from crossing zero into reverse
      if (this.drivetrain.brakeHoldLatched && this.prevSpeed >= 0 && this.speed < 0) {
        this.speed = 0;
      }
      if (input.handbrake && Math.sign(this.prevSpeed) !== 0 && Math.sign(this.speed) !== Math.sign(this.prevSpeed)) {
        this.speed = 0;
      }
      if (Math.abs(this.speed) < 0.015 && dtRes.effectiveThrottle < 0.05 && input.brake < 0.05 && Math.abs(Math.sin(this.groundPitch)) < 0.015) {
        this.speed = 0;
      }
      this.lastAccel = (this.speed - this.prevSpeed) / dt;
    }

    // Shift torque-cut subtle cab nod impulse (front mounts compress a touch)
    if (this.drivetrain.shiftEvent && Math.abs(this.speed) > 1.5) {
      this.applyCabFrontImpulse(0.12);
    }

    // 5) Tractor Planar Ackermann Kinematics + speed-dependent understeer & tight-reversal tandem scrub damping
    const scrubYawDamp = 1 - P14_PHYSICS_TUNING.tandemScrubYawDamp * this.tandemScrub;
    const wbM = this.compactVanOverride ? this.compactVanOverride.wheelbaseM : TRACTOR_WHEELBASE_M;
    this.yawRate = (this.speed / wbM) * Math.tan(this.steerAngle) * this.understeerFactor * scrubYawDamp;
    this.yaw = wrapAngle(this.yaw + this.yawRate * dt);
    const fwd = worldForwardFromYaw(this.yaw);
    this.x += fwd.x * this.speed * dt;
    this.z += fwd.z * this.speed * dt;

    // 6) Trailer Articulation OR Independent Parked State + Landing Gear Animation
    if (!this.compactVanOverride && this.coupled) {
      this.landingGearDeploy = Math.max(0, this.landingGearDeploy - dt / 1.15);
      this.stepCoupledTrailer(dt, fwd);
    } else if (!this.compactVanOverride) {
      this.landingGearDeploy = Math.min(1, this.landingGearDeploy + dt / 1.15);
      this.trailerSpeed = 0;
      this.jackknifeWarning = false;
    }

    // 7) 3D SAT OBB Collisions (Buildings, Guardrails, Bridge Rails, Tunnel Walls, Traffic & Props)
    this.resolveCollisions(opts.obstacles, opts.dynamicProps);

    // 8) 6-Wheel Tractor + 6-Wheel Trailer Heightfield Suspension & Cab Air-Ride
    this.stepSuspension(dt, opts.getGroundHeight);

    // 9) Tire Rolling Spin
    const tRad = this.compactVanOverride ? this.compactVanOverride.tireRadiusM : WHEEL_RADIUS_M;
    this.wheelSpin += (this.speed / tRad) * dt;
    if (!this.compactVanOverride && this.coupled) {
      this.trailerWheelSpin += (this.trailerSpeed / WHEEL_RADIUS_M) * dt;
    }
  }

  private stepCoupledTrailer(dt: number, tractorFwd: { x: number; z: number }): void {
    const h = this.getTractorHitchWorld();
    this.trailerKingpinX = h.x;
    this.trailerKingpinZ = h.z;

    const tfwd = worldForwardFromYaw(this.trailerYaw);
    // Fifth wheel velocity = tractor forward velocity + lateral sweep from yawRate at hitch offset
    const rightT = worldRightFromYaw(this.yaw);
    const hitchVx = tractorFwd.x * this.speed + rightT.x * this.yawRate * HITCH_AHEAD_OF_REAR_AXLE_M;
    const hitchVz = tractorFwd.z * this.speed + rightT.z * this.yawRate * HITCH_AHEAD_OF_REAR_AXLE_M;

    // Tri-axle rolls along trailer heading (lateral tire grip produces authentic corner off-tracking & reverse feel)
    this.trailerSpeed = hitchVx * tfwd.x + hitchVz * tfwd.z;
    const txPred = this.trailerX + tfwd.x * this.trailerSpeed * dt;
    const tzPred = this.trailerZ + tfwd.z * this.trailerSpeed * dt;

    let dirX = h.x - txPred;
    let dirZ = h.z - tzPred;
    const len = Math.hypot(dirX, dirZ) || 1;
    dirX /= len;
    dirZ /= len;

    let nextTrailerYaw = Math.atan2(dirX, dirZ);
    let rel = wrapAngle(nextTrailerYaw - this.yaw);
    const absRel = Math.abs(rel);

    this.jackknifeWarning = absRel >= JACKKNIFE_WARN_RAD;

    // Soft progressive bump-stop between 75° and 80°, hard mechanical lock at ±80°
    if (absRel > JACKKNIFE_SOFT_RAD) {
      if (absRel > JACKKNIFE_HARD_RAD) {
        rel = Math.sign(rel) * JACKKNIFE_HARD_RAD;
        // Arrest reversing push into hard jackknife stop cleanly
        if (this.speed < -0.2) this.speed *= 0.85;
      } else {
        const excess = absRel - JACKKNIFE_SOFT_RAD;
        const frac = excess / (JACKKNIFE_HARD_RAD - JACKKNIFE_SOFT_RAD);
        rel -= Math.sign(rel) * excess * (0.28 + 0.45 * frac);
      }
      nextTrailerYaw = wrapAngle(this.yaw + rel);
      dirX = Math.sin(nextTrailerYaw);
      dirZ = Math.cos(nextTrailerYaw);
    }

    this.trailerYaw = nextTrailerYaw;
    this.trailerX = h.x - dirX * KINGPIN_TO_TRAILER_AXLE_M;
    this.trailerZ = h.z - dirZ * KINGPIN_TO_TRAILER_AXLE_M;
  }

  private resolveCollisions(
    obstacles?: readonly Obb2D[],
    dynamicProps?: readonly DynamicPropCollider[],
  ): void {
    const obsList = obstacles ?? [];

    // Tractor OBB against all world/traffic obstacles
    if (obsList.length > 0) {
      let tractorBox = this.getTractorObb();
      for (const obs of obsList) {
        const res = resolveVehicleObbCollision(tractorBox, this.speed, obs);
        if (!res.hit) continue;
        this.x += res.pushX;
        this.z += res.pushZ;
        this.yaw = wrapAngle(this.yaw + res.yawDelta);
        this.speed = res.newSpeed;
        this.dynPitchVel += res.pitchImpulse;
        this.applyCabFrontImpulse(clamp(res.pitchImpulse * 0.65, -0.5, 0.5));
        this.hitSomething = true;
        if (res.impactKmh > this.impactKmh) { this.impactKmh = res.impactKmh; this.hitKind = res.kind; }
        if (res.isGlancing) { this.glancingScrape = true; this.glancingScrapeCount++; }
        tractorBox = this.getTractorObb();
      }

      // If coupled, also test Trailer OBB (and prevent bobtail tractor from driving through its own parked trailer!)
      if (this.coupled) {
        // Re-sync kingpin to updated tractor position before testing trailer
        const h = this.getTractorHitchWorld();
        const tfwd = worldForwardFromYaw(this.trailerYaw);
        this.trailerKingpinX = h.x;
        this.trailerKingpinZ = h.z;
        this.trailerX = h.x - tfwd.x * KINGPIN_TO_TRAILER_AXLE_M;
        this.trailerZ = h.z - tfwd.z * KINGPIN_TO_TRAILER_AXLE_M;

        let trailerBox = this.getTrailerObb();
        for (const obs of obsList) {
          const res = resolveVehicleObbCollision(trailerBox, this.trailerSpeed, obs);
          if (!res.hit) continue;
          // Push trailer axle/yaw away from obstacle cleanly without detaching kingpin
          this.trailerX += res.pushX * 0.7;
          this.trailerZ += res.pushZ * 0.7;
          this.x += res.pushX * 0.35;
          this.z += res.pushZ * 0.35;
          const nh = this.getTractorHitchWorld();
          const dx = nh.x - this.trailerX;
          const dz = nh.z - this.trailerZ;
          const dLen = Math.hypot(dx, dz) || 1;
          this.trailerYaw = Math.atan2(dx / dLen, dz / dLen);
          this.trailerKingpinX = nh.x;
          this.trailerKingpinZ = nh.z;
          this.trailerX = nh.x - (dx / dLen) * KINGPIN_TO_TRAILER_AXLE_M;
          this.trailerZ = nh.z - (dz / dLen) * KINGPIN_TO_TRAILER_AXLE_M;

          // Preserve tangential speed on trailer graze
          if (Math.abs(this.speed) > Math.abs(res.newSpeed)) {
            this.speed = Math.sign(this.speed) * Math.max(Math.abs(res.newSpeed), Math.abs(this.speed) * (res.isGlancing ? 0.88 : 0.55));
          }
          this.hitSomething = true;
          if (res.impactKmh > this.impactKmh) { this.impactKmh = res.impactKmh; this.hitKind = res.kind; }
          if (res.isGlancing) { this.glancingScrape = true; this.glancingScrapeCount++; }
          trailerBox = this.getTrailerObb();
        }
      }
    }

    // Dynamic Havok props (roadside safety cones & loose depot crates) tested against Tractor + Trailer OBB!
    if (dynamicProps && dynamicProps.length > 0) {
      const tractorBox = this.getTractorObb();
      const trailerBox = this.coupled ? this.getTrailerObb() : null;
      const fwd = worldForwardFromYaw(this.yaw);

      for (const prop of dynamicProps) {
        if (!prop.active) continue;
        let hit = testObbCircle(tractorBox, prop.x, prop.z, prop.radius);
        if (!hit.hit && trailerBox) {
          hit = testObbCircle(trailerBox, prop.x, prop.z, prop.radius);
        }
        if (hit.hit) {
          // Impulse pushes prop OUTWARD away from vehicle (-hit.nx, -hit.nz) + vehicle forward carry
          const spd = Math.max(2.2, Math.abs(this.speed));
          const impX = (-hit.nx * 0.55 + fwd.x * Math.sign(this.speed || 1) * 0.85) * spd;
          const impZ = (-hit.nz * 0.55 + fwd.z * Math.sign(this.speed || 1) * 0.85) * spd;
          this.framePropHits.push({
            id: prop.id,
            contactX: hit.contactX,
            contactZ: hit.contactZ,
            impulseX: impX,
            impulseZ: impZ,
            speedMps: spd,
          });
          // Negligible momentum loss when clipping a plastic cone or empty crate
          this.speed *= 0.985;
        }
      }
    }
  }

  private sampleWheelStations(
    originX: number,
    originZ: number,
    yaw: number,
    stations: WheelStation[],
    getGroundHeight: (x: number, z: number) => number,
  ): void {
    const fwd = worldForwardFromYaw(yaw);
    const right = worldRightFromYaw(yaw);
    for (const w of stations) {
      w.worldX = originX + right.x * w.localX + fwd.x * w.localZ;
      w.worldZ = originZ + right.z * w.localX + fwd.z * w.localZ;
      w.groundY = getGroundHeight(w.worldX, w.worldZ);
    }
  }

  private snapSuspensionToGround(getGroundHeight: (x: number, z: number) => number): void {
    this.sampleWheelStations(this.x, this.z, this.yaw, this.tractorWheels, getGroundHeight);
    const tw = this.tractorWheels;
    const frontY = 0.5 * (tw[0].groundY + tw[1].groundY);
    const rearY = 0.25 * (tw[2].groundY + tw[3].groundY + tw[4].groundY + tw[5].groundY);
    const leftY = (tw[0].groundY + tw[2].groundY + tw[4].groundY) / 3;
    const rightY = (tw[1].groundY + tw[3].groundY + tw[5].groundY) / 3;

    this.groundPlaneY = rearY;
    this.prevGroundPlaneY = rearY;
    this.groundPitch = clamp(Math.atan2(frontY - rearY, TRACTOR_WHEELBASE_M - 0.065), -0.25, 0.25);
    this.groundRoll = clamp(Math.atan2(rightY - leftY, 1.95), -0.18, 0.18);
    this.y = this.groundPlaneY;
    this.pitch = this.groundPitch;
    this.roll = this.groundRoll;

    for (const w of tw) {
      const refY = this.y + w.localZ * Math.sin(this.pitch) + w.localX * Math.sin(this.roll);
      w.hubOffsetY = clamp(w.groundY - refY, -0.14, 0.16);
      w.compression = clamp(0.10 + w.hubOffsetY, 0, 0.28);
      w.grounded = true;
    }

    this.sampleWheelStations(this.trailerKingpinX, this.trailerKingpinZ, this.trailerYaw, this.trailerWheels, getGroundHeight);
    const tl = this.trailerWheels;
    const kingpinGroundY = this.coupled
      ? this.y + HITCH_AHEAD_OF_REAR_AXLE_M * Math.sin(this.pitch)
      : getGroundHeight(this.trailerKingpinX, this.trailerKingpinZ);
    const bogieY = (tl[0].groundY + tl[1].groundY + tl[2].groundY + tl[3].groundY + tl[4].groundY + tl[5].groundY) / 6;
    const tlLeftY = (tl[0].groundY + tl[2].groundY + tl[4].groundY) / 3;
    const tlRightY = (tl[1].groundY + tl[3].groundY + tl[5].groundY) / 3;

    this.trailerKingpinY = kingpinGroundY;
    this.trailerY = kingpinGroundY;
    this.trailerPitch = clamp(Math.atan2(kingpinGroundY - bogieY, KINGPIN_TO_TRAILER_AXLE_M), -0.25, 0.25);
    this.trailerRoll = clamp(Math.atan2(tlRightY - tlLeftY, 2.10), -0.18, 0.18);

    for (const w of tl) {
      const refY = this.trailerY + w.localZ * Math.sin(this.trailerPitch) + w.localX * Math.sin(this.trailerRoll);
      w.hubOffsetY = clamp(w.groundY - refY, -0.14, 0.16);
      w.compression = clamp(0.10 + w.hubOffsetY, 0, 0.28);
      w.grounded = true;
    }
  }

  private stepSuspension(dt: number, getGroundHeight: (x: number, z: number) => number): void {
    // ---- Tractor 6-Wheel Multi-Axle Spring-Damper ----
    this.sampleWheelStations(this.x, this.z, this.yaw, this.tractorWheels, getGroundHeight);
    const tw = this.tractorWheels;
    const frontY = 0.5 * (tw[0].groundY + tw[1].groundY);
    const rearY = 0.25 * (tw[2].groundY + tw[3].groundY + tw[4].groundY + tw[5].groundY);
    const leftY = (tw[0].groundY + tw[2].groundY + tw[4].groundY) / 3;
    const rightY = (tw[1].groundY + tw[3].groundY + tw[5].groundY) / 3;

    const newGroundY = rearY;
    const targetGroundPitch = clamp(Math.atan2(frontY - rearY, TRACTOR_WHEELBASE_M - 0.065), -0.25, 0.25);
    const targetGroundRoll = clamp(Math.atan2(rightY - leftY, 1.95), -0.18, 0.18);

    // Road vertical rate excites suspension heave naturally over crests & valleys
    const groundDeltaY = newGroundY - this.prevGroundPlaneY;
    this.prevGroundPlaneY = newGroundY;
    this.groundPlaneY = newGroundY;
    this.groundPitch += (targetGroundPitch - this.groundPitch) * Math.min(1, dt * 18);
    this.groundRoll += (targetGroundRoll - this.groundRoll) * Math.min(1, dt * 18);

    // Off-road washboard / subtle road micro-roughness excitation
    const absSpeed = Math.abs(this.speed);
    const bumpExc = this.offroad && absSpeed > 0.8
      ? Math.sin(this.simClock * 17.3) * Math.min(1, absSpeed / 6) * 0.35
      : absSpeed > 4
        ? Math.sin(this.simClock * 11.7) * 0.012 * Math.min(1, absSpeed / 20)
        : 0;

    // Heave spring-damper (chassis vertical bounce relative to terrain plane)
    this.heaveOffset -= clamp(groundDeltaY, -0.25, 0.25);
    const heaveAcc = -48 * this.heaveOffset - 12.0 * this.heaveVel + bumpExc * 12;
    this.heaveVel += heaveAcc * dt;
    this.heaveOffset = clamp(this.heaveOffset + this.heaveVel * dt, -0.14, 0.14);

    // Pitch spring-damper: acceleration squat (+) & braking nose dive (-)
    const targetDynPitch = clamp(this.lastAccel * 0.0072, -0.055, 0.045);
    const pitchAcc = -38 * (this.dynPitch - targetDynPitch) - 9.8 * this.dynPitchVel;
    this.dynPitchVel += pitchAcc * dt;
    this.dynPitch = clamp(this.dynPitch + this.dynPitchVel * dt, -0.08, 0.07);

    // Roll spring-damper: centrifugal body lean outward in corners!
    // Babylon LH verified: rotation.z > 0 leans cab roof toward -X (LEFT = outside of a right turn where yawRate > 0!)
    const latAccel = this.speed * this.yawRate; // m/s^2 (+ = turning right)
    const cgRollGain = this.coupled ? 0.0115 : 0.0085;
    const targetDynRoll = clamp(latAccel * cgRollGain, -0.075, 0.075);
    // Phase 14 WP14.2: firmer tactile cab/chassis roll damping (less oscillation over coastal dips).
    const rollAcc = -P14_PHYSICS_TUNING.cabRollStiffness * (this.dynRoll - targetDynRoll) - P14_PHYSICS_TUNING.cabRollDamping * this.dynRollVel;
    this.dynRollVel += rollAcc * dt;
    this.dynRoll = clamp(this.dynRoll + this.dynRollVel * dt, -0.09, 0.09);

    this.y = this.groundPlaneY + this.heaveOffset;
    this.pitch = clamp(this.groundPitch + this.dynPitch, -0.28, 0.28);
    this.roll = clamp(this.groundRoll + this.dynRoll, -0.22, 0.22);

    // Per-wheel vertical hub articulation so tires stay cleanly grounded on slopes & bridges
    for (const w of tw) {
      const mountGroundRef = this.y + w.localZ * Math.sin(this.pitch) + w.localX * Math.sin(this.roll);
      const targetHub = clamp(w.groundY - mountGroundRef, -0.14, 0.16);
      w.hubOffsetY += (targetHub - w.hubOffsetY) * Math.min(1, dt * 28);
      w.compression = clamp(0.10 + w.hubOffsetY, 0, 0.28);
      w.grounded = w.groundY >= mountGroundRef - 0.16;
    }

    // ---- Phase 10: Independent 4-Point Cab-Over-Chassis Spring Suspension ----
    // Driven by real longitudinal/lateral acceleration, road heave, expansion-joint
    // impulses, idle diesel micro-vibration, and the live 0%–150% slider.
    const jointImpulse = this.pendingJointImpulse;
    const frontImpulse = this.pendingFrontImpulse;
    this.pendingJointImpulse = 0;
    this.pendingFrontImpulse = 0;
    const cabSample = stepCabSuspension(
      this.cabSuspension,
      {
        dt,
        longitudinalAccel: this.lastAccel,
        lateralAccel: latAccel,
        roadHeaveAccel: heaveAcc + bumpExc * 6,
        jointImpulse,
        frontImpulse,
        speedMps: this.speed,
        coupled: this.coupled,
        idleRpm: this.drivetrain.rpm,
        intensity: this.cabSuspension.intensity,
      },
      dt,
    );
    this.cabHeaveY = cabSample.heaveY;
    this.cabPitch = cabSample.pitch;
    this.cabRoll = cabSample.roll;
    if (cabSample.impulseEvent) {
      this.frameJointThump = true;
      this.frameJointThumpStrength = Math.max(this.frameJointThumpStrength, cabSample.impulseStrength);
    }

    // ---- Trailer 6-Wheel Tri-Axle Suspension ----
    this.sampleWheelStations(this.trailerKingpinX, this.trailerKingpinZ, this.trailerYaw, this.trailerWheels, getGroundHeight);
    const tl = this.trailerWheels;
    const bogieY = (tl[0].groundY + tl[1].groundY + tl[2].groundY + tl[3].groundY + tl[4].groundY + tl[5].groundY) / 6;
    const tlLeftY = (tl[0].groundY + tl[2].groundY + tl[4].groundY) / 3;
    const tlRightY = (tl[1].groundY + tl[3].groundY + tl[5].groundY) / 3;

    const kingpinTargetY = this.coupled
      ? this.y + HITCH_AHEAD_OF_REAR_AXLE_M * Math.sin(this.pitch)
      : getGroundHeight(this.trailerKingpinX, this.trailerKingpinZ);

    this.trailerKingpinY += (kingpinTargetY - this.trailerKingpinY) * Math.min(1, dt * 22);
    this.trailerY = this.trailerKingpinY;

    const targetTrailerPitch = clamp(Math.atan2(this.trailerY - bogieY, KINGPIN_TO_TRAILER_AXLE_M), -0.25, 0.25);
    const targetTrailerGroundRoll = clamp(Math.atan2(tlRightY - tlLeftY, 2.10), -0.18, 0.18);

    // Loaded high-CG trailer leans realistically through mountain & coastal turns!
    const trailerLatAccel = this.coupled
      ? clamp(-wrapAngle(this.trailerYaw - this.yaw) * Math.abs(this.trailerSpeed) * 0.45 + latAccel * 0.65, -5.5, 5.5)
      : 0;
    const cargoRollScale = 0.0055 + (this.getActiveCargoMassTonnes() / 35) * 0.0055;
    const trailerDynRollTarget = clamp(trailerLatAccel * cargoRollScale, -0.065, 0.065);
    const trRollAcc = -30 * (this.trailerDynRoll - trailerDynRollTarget) - 8.5 * this.trailerDynRollVel;
    this.trailerDynRollVel += trRollAcc * dt;
    this.trailerDynRoll = clamp(this.trailerDynRoll + this.trailerDynRollVel * dt, -0.075, 0.075);

    this.trailerPitch += (targetTrailerPitch - this.trailerPitch) * Math.min(1, dt * 16);
    this.trailerRoll = clamp(targetTrailerGroundRoll + this.trailerDynRoll, -0.20, 0.20);

    for (const w of tl) {
      const mountGroundRef = this.trailerY + w.localZ * Math.sin(this.trailerPitch) + w.localX * Math.sin(this.trailerRoll);
      const targetHub = clamp(w.groundY - mountGroundRef, -0.14, 0.16);
      w.hubOffsetY += (targetHub - w.hubOffsetY) * Math.min(1, dt * 26);
      w.compression = clamp(0.10 + w.hubOffsetY, 0, 0.28);
      w.grounded = w.groundY >= mountGroundRef - 0.16;
    }
  }

  private stepBlinker(dt: number): void {
    if (this.blinker === "off") {
      this.blinkerFlashOn = false;
      this.blinkerTimer = 0;
      this.blinkerTurnArmed = false;
      return;
    }

    this.blinkerTimer += dt;
    if (this.blinkerTimer >= 0.36) {
      this.blinkerTimer -= 0.36;
      this.blinkerFlashOn = !this.blinkerFlashOn;
      this.frameBlinkerTick = true;
    }

    // Automatic cancel after completing a turn (>18° steer in signaled direction, then wheel returns near center)
    if (this.blinker === "left" || this.blinker === "right") {
      // Remember: left turn has steerAngle < 0; right turn has steerAngle > 0!
      const signedTurn = this.blinker === "left" ? -this.steerAngle : this.steerAngle;
      const armThresholdRad = (18 * Math.PI) / 180; // 18°
      const cancelThresholdRad = (5 * Math.PI) / 180; // 5°
      if (signedTurn >= armThresholdRad) {
        this.blinkerTurnArmed = true;
      } else if (this.blinkerTurnArmed && Math.abs(this.steerAngle) <= cancelThresholdRad && Math.abs(this.speed) > 1.2) {
        this.blinker = "off";
        this.blinkerFlashOn = false;
        this.blinkerTurnArmed = false;
      }
    }
  }

  // ------------------------------------------------------------------ Snapshot

  getSnapshot(): PhysicsSnapshot {
    const dt = this.drivetrain;
    const gear = formatGearLabel(dt.gearIndex, dt.mode);
    const totalMassTonnes = +(this.getTotalMassKg() / 1000).toFixed(1);
    return {
      x: this.x,
      y: this.y,
      z: this.z,
      yaw: this.yaw,
      pitch: this.pitch,
      roll: this.roll,
      speed: this.speed,
      speedKmh: this.speed * 3.6,
      steerAngle: this.steerAngle,
      wheelSpin: this.wheelSpin,
      trailerWheelSpin: this.trailerWheelSpin,
      cabHeaveY: this.cabHeaveY,
      cabPitch: this.cabPitch,
      cabRoll: this.cabRoll,
      cabMountCompression: [
        this.cabSuspension.frontLeft.compression,
        this.cabSuspension.frontRight.compression,
        this.cabSuspension.rearLeft.compression,
        this.cabSuspension.rearRight.compression,
      ],
      cabSuspensionIntensity: this.cabSuspension.intensity,
      jointThumpEvent: this.frameJointThump,
      jointThumpStrength: this.frameJointThumpStrength,
      retarderEffort: this.drivetrain.retarderEffort,
      coupled: this.coupled,
      landingGearDeploy: this.landingGearDeploy,
      trailerKingpinX: this.trailerKingpinX,
      trailerKingpinY: this.trailerKingpinY,
      trailerKingpinZ: this.trailerKingpinZ,
      trailerX: this.trailerX,
      trailerY: this.trailerY,
      trailerZ: this.trailerZ,
      trailerYaw: this.trailerYaw,
      trailerPitch: this.trailerPitch,
      trailerRoll: this.trailerRoll,
      trailerSpeed: this.trailerSpeed,
      jackknifeRad: this.coupled ? Math.abs(wrapAngle(this.yaw - this.trailerYaw)) : 0,
      jackknifeWarning: this.jackknifeWarning,
      gear,
      gearIndex: dt.gearIndex,
      transmissionMode: dt.mode,
      rpm: Math.round(dt.rpm),
      turboBar: +dt.turboBar.toFixed(2),
      airPressureBar: +dt.airPressureBar.toFixed(2),
      lowAirWarning: dt.airPressureBar < AIR_LOW_WARN_BAR,
      retarderStage: dt.retarderStage,
      cruiseEnabled: dt.cruiseEnabled,
      cruiseTargetKmh: dt.cruiseTargetKmh,
      handbrake: dt.handbrakeEngaged,
      cargoMassTonnes: this.getActiveCargoMassTonnes(),
      totalMassTonnes,
      blinker: this.blinker,
      blinkerFlashOn: this.blinkerFlashOn,
      lightsOn: this.lightsOn,
      offroad: this.offroad,
      wrongWay: this.wrongWay,
      hitSomething: this.hitSomething,
      impactKmh: this.impactKmh,
      hitKind: this.hitKind,
      glancingScrape: this.glancingScrape,
      glancingScrapeCount: this.glancingScrapeCount,
      airHissEvent: this.frameAirHiss,
      shiftEvent: this.frameShift,
      blinkerTickEvent: this.frameBlinkerTick,
      understeerFactor: +this.understeerFactor.toFixed(4),
      tandemScrub: +this.tandemScrub.toFixed(4),
      tandemScrubResistanceN: this.tandemScrubResistanceN,
      tandemScrubActive: this.tandemScrubActive,
      cabRollDamping: P14_PHYSICS_TUNING.cabRollDamping,
      couplingStatus: this.checkCouplingStatus(),
      propHits: this.framePropHits,
    };
  }
}
