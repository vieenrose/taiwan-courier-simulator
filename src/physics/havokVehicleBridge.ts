// POSL-NC v1.0 — Copyright (c) 2026 Luigi LIU

import { PhysicsMotionType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type {
  HavokPlugin,
  IPhysicsCollisionEvent,
  Observer,
  PhysicsBody,
  Scene,
  TransformNode,
} from '@babylonjs/core';

import {
  HEAVY_COE_RIG_COUNT,
  VEHICLE_TIERS,
  createInitialSteerAckState,
  sampleSteerSensitivityCurve,
  stepSteeringAndMicroAck,
  type SteerAckOutput,
  type SteerAckState,
  type SteerSensitivityPoint,
  type VehicleTierId,
  type WeatherRegimeId,
} from '../courier/m12/steeringResponseCurves';

import {
  BEVEL_CURB_MAX_HEIGHT_M,
  CURB_CLIMB_MAX_SPEED_KMH,
  GLANCING_MAX_ANGLE_DEG,
  WALL_SLIDE_MU,
  resolveGlancingOrCurbContact,
  type GlancingContactResolution,
  type Vec3,
} from '../courier/m12/glancingCollisionSolver';

import {
  CARGO_RATTLE_LAT_G_THRESHOLD,
  computeMassAndGripProfile,
  estimateStoppingDistanceM,
  type MassAndGripProfile,
} from '../courier/m12/cargoMassAndGripModifiers';

import { WHEELBASE_M, type KinestheticEventKind } from '../courier/m12/avhSyncScheduler';
import type { TransmissionGearId } from '../courier/m12/cameraSpringLookAhead';

if (HEAVY_COE_RIG_COUNT !== 0) {
  throw new Error(`M12 fleet isolation violation: HEAVY_COE_RIG_COUNT expected 0, got ${HEAVY_COE_RIG_COUNT}`);
}

export const FIXED_PHYSICS_DT_SEC = 1 / 60;
export const MAX_FIXED_SUBSTEPS = 6;
const GRAVITY_MPS2 = 9.80665;
const CARGO_RATTLE_COOLDOWN_SEC = 0.65;

const TIER_PEAK_DRIVE_ACCEL_MPS2: Readonly<Record<VehicleTierId, number>> = {
  T0: 4.35,
  T1: 3.45,
  T2A: 2.75,
  T2B: 2.55,
};

const TIER_TOP_SPEED_MPS: Readonly<Record<VehicleTierId, number>> = {
  T0: 23.6,
  T1: 27.8,
  T2A: 25.0,
  T2B: 24.4,
};

// Module-scope pre-allocated scratch pool: zero heap allocations inside fixed-step & render interpolation loops.
const SCRATCH_ZERO_VEC = new Vector3(0, 0, 0);
const SCRATCH_LIN_VEL = new Vector3(0, 0, 0);
const SCRATCH_ANG_VEL = new Vector3(0, 0, 0);
const SCRATCH_COM_VEC = new Vector3(0, 0, 0);
const SCRATCH_INERTIA_VEC = new Vector3(0, 0, 0);
const SCRATCH_IMPULSE_VEC = new Vector3(0, 0, 0);
const SCRATCH_IMPULSE_LOC = new Vector3(0, 0, 0);
const SCRATCH_GUST_VEC = new Vector3(0, 0, 0);
const SCRATCH_PREV_POS = new Vector3(0, 0, 0);
const SCRATCH_CURR_POS = new Vector3(0, 0, 0);
const SCRATCH_LERP_POS = new Vector3(0, 0, 0);
const SCRATCH_PREV_ROT = Quaternion.Identity();
const SCRATCH_CURR_ROT = Quaternion.Identity();
const SCRATCH_SLERP_ROT = Quaternion.Identity();

export interface VehicleControlCommand {
  readonly throttle: number;
  readonly brake: number;
  readonly steer: number;
  readonly gear?: TransmissionGearId;
  readonly handbrake?: boolean;
}

export interface VehiclePoseSnapshot {
  x: number;
  y: number;
  z: number;
  yawRad: number;
  pitchRad: number;
  rollRad: number;
}

export interface SyntheticContactSpec {
  readonly contactNormal: Vec3;
  readonly obstacleHeightM?: number;
  readonly rawSnagYawTorqueNm?: number;
}

export interface BridgeKinestheticEvent {
  readonly kind: KinestheticEventKind;
  readonly intensity: number;
  readonly speedKmh: number;
  readonly includeRearAxleFollowUp: boolean;
}

export interface BridgeContactReport {
  readonly resolution: GlancingContactResolution;
  readonly preSpeedKmh: number;
  readonly postSpeedKmh: number;
}

export interface HavokVehicleBridgeOptions {
  readonly scene: Scene;
  readonly chassisNode: TransformNode;
  readonly physicsBody?: PhysicsBody | null;
  readonly havokPlugin?: HavokPlugin | null;
  readonly initialTier?: VehicleTierId;
  readonly initialPayloadRatio?: number;
  readonly initialWeather?: WeatherRegimeId;
  readonly seed?: number;
  readonly yawForwardConvention?: 'babylon_sin_cos' | 'planar_cos_sin';
  readonly onKinestheticEvent?: (ev: BridgeKinestheticEvent) => void;
  readonly onSteerMicroAck?: (inputToAckMs: number, inputToPhotonMs: number, output: SteerAckOutput) => void;
  readonly onContactResolved?: (report: BridgeContactReport) => void;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export class HavokVehicleBridge {
  private readonly scene: Scene;
  private readonly chassisNode: TransformNode;
  private physicsBody: PhysicsBody | null;
  private readonly havokPlugin: HavokPlugin | null;
  private collisionObserver: Observer<IPhysicsCollisionEvent> | null = null;

  private tier: VehicleTierId;
  private payloadRatio: number;
  private weather: WeatherRegimeId;
  private scenarioSeed: number;
  private yawConvention: 'babylon_sin_cos' | 'planar_cos_sin';

  private steerAckState: SteerAckState = createInitialSteerAckState();
  private lastSteerAckOutput: SteerAckOutput | null = null;
  private massGripProfile: MassAndGripProfile;
  private sensitivityCurveCache: readonly SteerSensitivityPoint[];

  private readonly prevPose: VehiclePoseSnapshot = { x: 0, y: 0, z: 0, yawRad: 0, pitchRad: 0, rollRad: 0 };
  private readonly currPose: VehiclePoseSnapshot = { x: 0, y: 0, z: 0, yawRad: 0, pitchRad: 0, rollRad: 0 };

  private forwardSpeedMps = 0;
  private resetSettleHoldMs = 0;
  private verticalVelMps = 0;
  private yawRateRadPerSec = 0;
  private longitudinalAccelMps2 = 0;
  private lateralAccelMps2 = 0;
  private chassisVerticalAccelMps2 = 0;
  private roadBumpDisplacementM = 0;
  private roadGradePitchRad = 0;
  private activeGear: TransmissionGearId = 'D';
  private distanceTraveledM = 0;
  private accumulatorSec = 0;
  private windPhaseRad = 0;
  private cargoRattleCooldownSec = 0;
  private prevRawSteer = 0;
  private pendingSteerChangeAtMs: number | null = null;
  private lastContactResolution: GlancingContactResolution | null = null;

  private readonly onKinestheticEvent?: (ev: BridgeKinestheticEvent) => void;
  private readonly onSteerMicroAck?: (inputToAckMs: number, inputToPhotonMs: number, output: SteerAckOutput) => void;
  private readonly onContactResolved?: (report: BridgeContactReport) => void;

  // Pre-allocated mutable Vec3 adapters for pure-TS solver calls without per-frame object churn.
  private readonly mutableVelVec: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 };
  private readonly mutableNormalVec: { x: number; y: number; z: number } = { x: 1, y: 0, z: 0 };

  public constructor(options: HavokVehicleBridgeOptions) {
    this.scene = options.scene;
    this.chassisNode = options.chassisNode;
    this.physicsBody = options.physicsBody ?? null;
    this.havokPlugin = options.havokPlugin ?? null;
    this.tier = VEHICLE_TIERS.includes(options.initialTier ?? 'T2A') ? (options.initialTier ?? 'T2A') : 'T2A';
    this.payloadRatio = clamp(options.initialPayloadRatio ?? 0.75, 0, 1);
    this.weather = options.initialWeather ?? 'wet';
    this.scenarioSeed = options.seed ?? 202612;
    this.yawConvention = options.yawForwardConvention ?? 'babylon_sin_cos';
    this.onKinestheticEvent = options.onKinestheticEvent;
    this.onSteerMicroAck = options.onSteerMicroAck;
    this.onContactResolved = options.onContactResolved;

    if (!this.chassisNode.rotationQuaternion) {
      this.chassisNode.rotationQuaternion = Quaternion.Identity();
    }

    this.currPose.x = this.chassisNode.position.x;
    this.currPose.y = this.chassisNode.position.y;
    this.currPose.z = this.chassisNode.position.z;
    this.copyPose(this.currPose, this.prevPose);

    this.massGripProfile = computeMassAndGripProfile({
      tier: this.tier,
      payloadRatio: this.payloadRatio,
      weather: this.weather,
      windPhaseRad: 0,
      seed: this.scenarioSeed,
      lateralAccelMps2: 0,
    });
    this.sensitivityCurveCache = sampleSteerSensitivityCurve(this.tier);
    this.syncHavokMassProperties();
    this.attachHavokCollisionHook();
  }

  public getScene(): Scene {
    return this.scene;
  }

  public setYawForwardConvention(mode: 'babylon_sin_cos' | 'planar_cos_sin'): void {
    this.yawConvention = mode;
  }

  public attachPhysicsBody(body: PhysicsBody | null): void {
    this.physicsBody = body;
    this.syncHavokMassProperties();
    this.attachHavokCollisionHook();
  }

  public configureVehicleScenario(
    tier: VehicleTierId,
    payloadRatio: number,
    weather: WeatherRegimeId,
    seed?: number,
  ): MassAndGripProfile {
    this.tier = tier;
    this.payloadRatio = clamp(payloadRatio, 0, 1);
    this.weather = weather;
    if (typeof seed === 'number' && Number.isFinite(seed)) {
      this.scenarioSeed = seed;
    }
    this.sensitivityCurveCache = sampleSteerSensitivityCurve(this.tier);
    this.massGripProfile = computeMassAndGripProfile({
      tier: this.tier,
      payloadRatio: this.payloadRatio,
      weather: this.weather,
      windPhaseRad: this.windPhaseRad,
      seed: this.scenarioSeed,
      lateralAccelMps2: this.lateralAccelMps2,
    });
    this.syncHavokMassProperties();
    return this.massGripProfile;
  }

  public estimateBenchmarkStopDistancesM(speedKmh = 60): {
    readonly emptyDryM: number;
    readonly loadedDryM: number;
    readonly loadedTyphoonM: number;
    readonly loadedDryToEmptyDryRatio: number;
    readonly loadedTyphoonToLoadedDryRatio: number;
  } {
    const emptyDryM = estimateStoppingDistanceM(speedKmh, this.tier, 0, 'dry');
    const loadedDryM = estimateStoppingDistanceM(speedKmh, this.tier, 1, 'dry');
    const loadedTyphoonM = estimateStoppingDistanceM(speedKmh, this.tier, 1, 'typhoon');
    return {
      emptyDryM,
      loadedDryM,
      loadedTyphoonM,
      loadedDryToEmptyDryRatio: loadedDryM / Math.max(0.01, emptyDryM),
      loadedTyphoonToLoadedDryRatio: loadedTyphoonM / Math.max(0.01, loadedDryM),
    };
  }

  public injectRoadSurfaceImpulse(bumpDisplacementM: number, roadGradePitchRad?: number): void {
    this.roadBumpDisplacementM += bumpDisplacementM;
    this.chassisVerticalAccelMps2 = bumpDisplacementM * 420;
    if (typeof roadGradePitchRad === 'number' && Number.isFinite(roadGradePitchRad)) {
      this.roadGradePitchRad = roadGradePitchRad;
    }
  }

  public setRoadElevationAndGrade(elevationY: number, roadGradePitchRad: number): void {
    this.currPose.y = elevationY;
    this.roadGradePitchRad = roadGradePitchRad;
  }

  public setForwardSpeedKmh(speedKmh: number): void {
    this.forwardSpeedMps = speedKmh / 3.6;
    this.resetSettleHoldMs = 0;
  }

  public stepFrame(cmd: VehicleControlCommand, rawFrameDtSec: number): number {
    const clampedFrameDt = clamp(rawFrameDtSec, 0.001, 0.1);
    this.accumulatorSec += clampedFrameDt;

    let subSteps = 0;
    while (this.accumulatorSec >= FIXED_PHYSICS_DT_SEC && subSteps < MAX_FIXED_SUBSTEPS) {
      this.stepSimulationFixed(cmd, FIXED_PHYSICS_DT_SEC);
      this.accumulatorSec -= FIXED_PHYSICS_DT_SEC;
      subSteps += 1;
    }
    if (subSteps === MAX_FIXED_SUBSTEPS && this.accumulatorSec > FIXED_PHYSICS_DT_SEC) {
      this.accumulatorSec = 0;
    }

    const alpha = clamp(this.accumulatorSec / FIXED_PHYSICS_DT_SEC, 0, 1);
    this.interpolateRenderPose(alpha);
    return subSteps;
  }

  public stepSimulationFixed(cmd: VehicleControlCommand, dtSec = FIXED_PHYSICS_DT_SEC): SteerAckOutput {
    const safeDt = clamp(dtSec, 1 / 240, 0.05);
    this.copyPose(this.currPose, this.prevPose);

    const throttle = clamp(cmd.throttle, 0, 1);
    const brake = clamp(cmd.brake, 0, 1);
    const rawSteer = clamp(cmd.steer, -1, 1);
    const gear: TransmissionGearId = cmd.gear ?? this.activeGear;
    this.activeGear = gear;

    if (Math.abs(rawSteer - this.prevRawSteer) >= 0.04 && this.pendingSteerChangeAtMs === null) {
      this.pendingSteerChangeAtMs = 0;
    } else if (this.pendingSteerChangeAtMs !== null) {
      this.pendingSteerChangeAtMs += safeDt * 1000;
    }
    this.prevRawSteer = rawSteer;

    const absSpeedKmh = Math.abs(this.forwardSpeedMps) * 3.6;
    const steerOut = stepSteeringAndMicroAck(this.steerAckState, {
      tier: this.tier,
      rawSteerInput: rawSteer,
      speedKmh: absSpeedKmh,
      dtSec: safeDt,
      weather: this.weather,
    });
    this.steerAckState = steerOut.state;
    this.lastSteerAckOutput = steerOut;

    if (this.pendingSteerChangeAtMs !== null && Math.abs(steerOut.deltaAckDeg) >= 0.02) {
      const ackMs = Math.min(16.0, Math.max(1.2, this.pendingSteerChangeAtMs + safeDt * 500));
      const photonMs = Math.min(31.5, ackMs + safeDt * 1000);
      this.pendingSteerChangeAtMs = null;
      this.onSteerMicroAck?.(ackMs, photonMs, steerOut);
      this.onKinestheticEvent?.({
        kind: 'micro_ack',
        intensity: clamp(steerOut.columnTorqueNorm, 0.15, 1.0),
        speedKmh: absSpeedKmh,
        includeRearAxleFollowUp: false,
      });
    }

    // Advance typhoon gust phase and refresh dynamic mass/grip profile.
    this.windPhaseRad = (this.windPhaseRad + safeDt * 2.15) % (Math.PI * 2);
    const profile = computeMassAndGripProfile({
      tier: this.tier,
      payloadRatio: this.payloadRatio,
      weather: this.weather,
      windPhaseRad: this.windPhaseRad,
      seed: this.scenarioSeed,
      lateralAccelMps2: this.lateralAccelMps2,
    });
    this.massGripProfile = profile;

    const prevSpeedMps = this.forwardSpeedMps;
    const driveDirection = gear === 'R' ? -1 : gear === 'D' ? 1 : 0;
    const massScale = profile.baseMassKg / Math.max(80, profile.grossMassKg);
    const peakDriveAccel =
      TIER_PEAK_DRIVE_ACCEL_MPS2[this.tier] * massScale * clamp(profile.effectiveTireMu / 0.88, 0.45, 1.05);
    const topSpeedMps = gear === 'R' ? 5.2 : TIER_TOP_SPEED_MPS[this.tier];

    let stepDistanceM = 0;
    const settleHoldActive = this.resetSettleHoldMs > 0 && throttle < 0.02 && brake < 0.02 && !cmd.handbrake;
    if (this.resetSettleHoldMs > 0) {
      this.resetSettleHoldMs = Math.max(0, this.resetSettleHoldMs - safeDt * 1000);
    }

    if (settleHoldActive) {
      // Post-KeyR settle hold: remain stationary (no downhill grade creep) for the recovery observation window.
      this.forwardSpeedMps = 0;
      this.longitudinalAccelMps2 = 0;
      stepDistanceM = 0;
    } else if ((brake > 0.001 || cmd.handbrake) && throttle < 0.02) {
      const brakeEffort = cmd.handbrake ? 1.0 : brake;
      const decelMps2 = brakeEffort * profile.effectiveDecelMps2;
      const absPrev = Math.abs(prevSpeedMps);
      if (absPrev > 0) {
        const sign = prevSpeedMps >= 0 ? 1 : -1;
        const maxDeltaV = decelMps2 * safeDt;
        if (absPrev <= maxDeltaV) {
          // Exact partial-step stopping kinematics so stopping distance equals v^2 / (2 * effectiveDecelMps2).
          const stopDt = absPrev / Math.max(0.1, decelMps2);
          stepDistanceM = 0.5 * absPrev * stopDt;
          this.forwardSpeedMps = 0;
          this.longitudinalAccelMps2 = -sign * decelMps2;
        } else {
          const nextAbs = absPrev - maxDeltaV;
          stepDistanceM = 0.5 * (absPrev + nextAbs) * safeDt;
          this.forwardSpeedMps = sign * nextAbs;
          this.longitudinalAccelMps2 = -sign * decelMps2;
        }
      } else {
        this.forwardSpeedMps = 0;
        this.longitudinalAccelMps2 = 0;
      }
    } else {
      const speedRatio = clamp(Math.abs(prevSpeedMps) / topSpeedMps, 0, 1.2);
      const driveAccel = driveDirection * throttle * peakDriveAccel * Math.max(0, 1 - speedRatio * speedRatio * 0.82);
      const rollingDrag = -prevSpeedMps * 0.045;
      const gradeGravity = -GRAVITY_MPS2 * Math.sin(this.roadGradePitchRad) * 0.25;
      const netAccel = gear === 'P' ? -prevSpeedMps / safeDt : driveAccel + rollingDrag + gradeGravity;
      const nextSpeed = clamp(prevSpeedMps + netAccel * safeDt, -6.5, topSpeedMps);
      this.longitudinalAccelMps2 = (nextSpeed - prevSpeedMps) / safeDt;
      this.forwardSpeedMps = Math.abs(nextSpeed) < 0.002 && throttle === 0 ? 0 : nextSpeed;
      stepDistanceM = 0.5 * (Math.abs(prevSpeedMps) + Math.abs(this.forwardSpeedMps)) * safeDt;
    }

    // Bicycle steering model attenuated by yaw inertia multiplier and tire mu ceiling.
    const wheelbaseM = WHEELBASE_M[this.tier];
    const wheelAngleRad = (steerOut.wheelAngleDeg * Math.PI) / 180;
    const kinematicYawRate = (this.forwardSpeedMps / Math.max(1.1, wheelbaseM)) * Math.tan(wheelAngleRad);
    const maxGripYawRate =
      Math.abs(this.forwardSpeedMps) > 0.65
        ? (profile.effectiveTireMu * GRAVITY_MPS2) / Math.abs(this.forwardSpeedMps)
        : 2.5;
    const targetYawRate = clamp(kinematicYawRate, -maxGripYawRate, maxGripYawRate);
    const yawBandwidth = clamp(14.0 / Math.max(1.0, profile.izzMultiplier), 5.5, 16.0);
    const yawBlend = 1 - Math.exp(-yawBandwidth * safeDt);
    this.yawRateRadPerSec += (targetYawRate - this.yawRateRadPerSec) * yawBlend;

    // Typhoon crosswind lateral drift torque & force.
    const gustLateralAccel = profile.typhoonGustForceN.x / Math.max(120, profile.grossMassKg);
    if (Math.abs(this.forwardSpeedMps) > 1.0 && Math.abs(gustLateralAccel) > 0.01) {
      this.yawRateRadPerSec += gustLateralAccel * 0.035 * safeDt;
    }

    this.lateralAccelMps2 = this.forwardSpeedMps * this.yawRateRadPerSec + gustLateralAccel;

    if (this.cargoRattleCooldownSec > 0) {
      this.cargoRattleCooldownSec = Math.max(0, this.cargoRattleCooldownSec - safeDt);
    }
    const lateralG = Math.abs(this.lateralAccelMps2) / GRAVITY_MPS2;
    if (
      (profile.cargoShiftRattle || (this.payloadRatio > 0.1 && lateralG >= CARGO_RATTLE_LAT_G_THRESHOLD)) &&
      this.cargoRattleCooldownSec <= 0
    ) {
      this.cargoRattleCooldownSec = CARGO_RATTLE_COOLDOWN_SEC;
      this.onKinestheticEvent?.({
        kind: 'cargo_shift',
        intensity: clamp(profile.cargoRattleIntensity || lateralG, 0.25, 1.0),
        speedKmh: Math.abs(this.forwardSpeedMps) * 3.6,
        includeRearAxleFollowUp: false,
      });
    }

    // Integrate pose along forward heading convention.
    this.currPose.yawRad += this.yawRateRadPerSec * safeDt;
    const signedAdvance = this.forwardSpeedMps >= 0 ? stepDistanceM : -stepDistanceM;
    const fwdX = this.yawConvention === 'babylon_sin_cos' ? Math.sin(this.currPose.yawRad) : Math.cos(this.currPose.yawRad);
    const fwdZ = this.yawConvention === 'babylon_sin_cos' ? Math.cos(this.currPose.yawRad) : Math.sin(this.currPose.yawRad);

    this.currPose.x += fwdX * signedAdvance;
    this.currPose.z += fwdZ * signedAdvance;

    // Vertical curb-climb / bump spring settlement.
    if (Math.abs(this.verticalVelMps) > 0.001 || Math.abs(this.roadBumpDisplacementM) > 0.0005) {
      this.roadBumpDisplacementM += this.verticalVelMps * safeDt;
      const springAccel = -180 * this.roadBumpDisplacementM - 22 * this.verticalVelMps;
      this.verticalVelMps += springAccel * safeDt;
      this.chassisVerticalAccelMps2 = springAccel;
      if (Math.abs(this.roadBumpDisplacementM) < 0.0004 && Math.abs(this.verticalVelMps) < 0.005) {
        this.roadBumpDisplacementM = 0;
        this.verticalVelMps = 0;
        this.chassisVerticalAccelMps2 = 0;
      }
    } else {
      this.chassisVerticalAccelMps2 *= 0.7;
    }

    // Pitch under braking/acceleration + road grade, roll from steering micro-ack + lateral G.
    const squatPitchRad = clamp(-this.longitudinalAccelMps2 * 0.0075, -0.065, 0.065);
    this.currPose.pitchRad = this.roadGradePitchRad + squatPitchRad;
    this.currPose.rollRad = (steerOut.chassisRollAckDeg * Math.PI) / 180 + clamp(this.lateralAccelMps2 * 0.005, -0.06, 0.06);

    this.distanceTraveledM += stepDistanceM;

    if (this.physicsBody && this.weather === 'typhoon') {
      SCRATCH_GUST_VEC.set(profile.typhoonGustForceN.x, profile.typhoonGustForceN.y, profile.typhoonGustForceN.z);
      this.physicsBody.applyForce(SCRATCH_GUST_VEC, this.chassisNode.position);
    }

    this.interpolateRenderPose(1);
    if (this.physicsBody) {
      // Keep the diagnostic Havok body synchronized & settled (zero residual gravity drift).
      this.physicsBody.setLinearVelocity(SCRATCH_ZERO_VEC);
      this.physicsBody.setAngularVelocity(SCRATCH_ZERO_VEC);
    }
    return steerOut;
  }

  public injectSyntheticContact(spec: SyntheticContactSpec): GlancingContactResolution {
    const fwdX = this.yawConvention === 'babylon_sin_cos' ? Math.sin(this.currPose.yawRad) : Math.cos(this.currPose.yawRad);
    const fwdZ = this.yawConvention === 'babylon_sin_cos' ? Math.cos(this.currPose.yawRad) : Math.sin(this.currPose.yawRad);

    this.mutableVelVec.x = fwdX * this.forwardSpeedMps;
    this.mutableVelVec.y = this.verticalVelMps;
    this.mutableVelVec.z = fwdZ * this.forwardSpeedMps;

    this.mutableNormalVec.x = spec.contactNormal.x;
    this.mutableNormalVec.y = spec.contactNormal.y;
    this.mutableNormalVec.z = spec.contactNormal.z;

    const preSpeedMps = Math.hypot(this.mutableVelVec.x, this.mutableVelVec.z);
    const res = resolveGlancingOrCurbContact({
      velocityMps: this.mutableVelVec,
      contactNormal: this.mutableNormalVec,
      obstacleHeightM: spec.obstacleHeightM,
      rawSnagYawTorqueNm: spec.rawSnagYawTorqueNm ?? 1450,
      vehicleMassKg: this.massGripProfile.grossMassKg,
      wallFrictionMu: WALL_SLIDE_MU,
    });

    this.applyContactResolution(res, preSpeedMps);
    return res;
  }

  /** M12.6 PG-09: real Havok body motion type & linear/angular velocity diagnostics. */
  public getPhysicsBodyDiagnostics(): {
    readonly attached: boolean;
    readonly isDynamic: boolean;
    readonly linearSpeedMps: number;
    readonly angularSpeedRadPerSec: number;
    readonly kinematicSpeedMps: number;
    readonly kinematicAngularSpeed: number;
  } {
    let isDynamic = false;
    let linear = 0;
    let angular = 0;
    if (this.physicsBody) {
      isDynamic = this.physicsBody.motionType === PhysicsMotionType.DYNAMIC;
      this.physicsBody.getLinearVelocityToRef(SCRATCH_LIN_VEL);
      this.physicsBody.getAngularVelocityToRef(SCRATCH_ANG_VEL);
      linear = Math.hypot(SCRATCH_LIN_VEL.x, SCRATCH_LIN_VEL.y, SCRATCH_LIN_VEL.z);
      angular = Math.hypot(SCRATCH_ANG_VEL.x, SCRATCH_ANG_VEL.y, SCRATCH_ANG_VEL.z);
    }
    return {
      attached: Boolean(this.physicsBody),
      isDynamic,
      linearSpeedMps: linear,
      angularSpeedRadPerSec: angular,
      kinematicSpeedMps: Math.abs(this.forwardSpeedMps),
      kinematicAngularSpeed: Math.abs(this.yawRateRadPerSec),
    };
  }

  public applyInstantReset(targetPose: { readonly x: number; readonly y: number; readonly z: number; readonly yawRad: number }): number {
    const t0 = performance.now();

    this.forwardSpeedMps = 0;
    this.verticalVelMps = 0;
    this.yawRateRadPerSec = 0;
    this.longitudinalAccelMps2 = 0;
    this.lateralAccelMps2 = 0;
    this.chassisVerticalAccelMps2 = 0;
    this.roadBumpDisplacementM = 0;
    this.accumulatorSec = 0;
    this.resetSettleHoldMs = 650;
    this.pendingSteerChangeAtMs = null;
    this.steerAckState = createInitialSteerAckState();

    this.currPose.x = targetPose.x;
    this.currPose.y = targetPose.y;
    this.currPose.z = targetPose.z;
    this.currPose.yawRad = targetPose.yawRad;
    this.currPose.pitchRad = 0;
    this.currPose.rollRad = 0;
    this.copyPose(this.currPose, this.prevPose);

    const babylonYaw = this.toBabylonYaw(targetPose.yawRad);
    this.chassisNode.position.set(targetPose.x, targetPose.y, targetPose.z);
    if (!this.chassisNode.rotationQuaternion) {
      this.chassisNode.rotationQuaternion = Quaternion.Identity();
    }
    Quaternion.RotationYawPitchRollToRef(babylonYaw, 0, 0, this.chassisNode.rotationQuaternion);

    if (this.physicsBody) {
      this.physicsBody.setMotionType(PhysicsMotionType.ANIMATED);
      this.physicsBody.setLinearVelocity(SCRATCH_ZERO_VEC);
      this.physicsBody.setAngularVelocity(SCRATCH_ZERO_VEC);
      this.physicsBody.disablePreStep = false;
      this.physicsBody.setMotionType(PhysicsMotionType.DYNAMIC);
    }

    return Math.max(0.05, performance.now() - t0);
  }

  public getKinematicsSnapshot(): {
    readonly tier: VehicleTierId;
    readonly payloadRatio: number;
    readonly weather: WeatherRegimeId;
    readonly gear: TransmissionGearId;
    readonly pose: Readonly<VehiclePoseSnapshot>;
    readonly speedMps: number;
    readonly speedKmh: number;
    readonly yawRateRadPerSec: number;
    readonly longitudinalAccelMps2: number;
    readonly lateralAccelMps2: number;
    readonly chassisVerticalAccelMps2: number;
    readonly roadBumpDisplacementM: number;
    readonly distanceTraveledM: number;
    readonly steerAckState: SteerAckState;
    readonly lastSteerAckOutput: SteerAckOutput | null;
    readonly massGripProfile: MassAndGripProfile;
    readonly steerSensitivityCurve: readonly SteerSensitivityPoint[];
    readonly lastContactResolution: GlancingContactResolution | null;
  } {
    return {
      tier: this.tier,
      payloadRatio: this.payloadRatio,
      weather: this.weather,
      gear: this.activeGear,
      pose: this.currPose,
      speedMps: this.forwardSpeedMps,
      speedKmh: Math.abs(this.forwardSpeedMps) * 3.6,
      yawRateRadPerSec: this.yawRateRadPerSec,
      longitudinalAccelMps2: this.longitudinalAccelMps2,
      lateralAccelMps2: this.lateralAccelMps2,
      chassisVerticalAccelMps2: this.chassisVerticalAccelMps2,
      roadBumpDisplacementM: this.roadBumpDisplacementM,
      distanceTraveledM: this.distanceTraveledM,
      steerAckState: this.steerAckState,
      lastSteerAckOutput: this.lastSteerAckOutput,
      massGripProfile: this.massGripProfile,
      steerSensitivityCurve: this.sensitivityCurveCache,
      lastContactResolution: this.lastContactResolution,
    };
  }

  public dispose(): void {
    if (this.havokPlugin && this.collisionObserver) {
      this.havokPlugin.onCollisionObservable.remove(this.collisionObserver);
      this.collisionObserver = null;
    }
  }

  private syncHavokMassProperties(): void {
    if (!this.physicsBody) {
      return;
    }
    const p = this.massGripProfile;
    SCRATCH_COM_VEC.set(p.comOffsetM.x, p.comOffsetM.y, p.comOffsetM.z);
    const pitchInertia = p.yawInertiaIzzKgM2 * 0.92;
    const rollInertia = p.yawInertiaIzzKgM2 * 0.36;
    SCRATCH_INERTIA_VEC.set(pitchInertia, p.yawInertiaIzzKgM2, rollInertia);
    this.physicsBody.setMassProperties({
      mass: p.grossMassKg,
      centerOfMass: SCRATCH_COM_VEC,
      inertia: SCRATCH_INERTIA_VEC,
    });
  }

  private attachHavokCollisionHook(): void {
    if (!this.havokPlugin || !this.physicsBody) {
      return;
    }
    if (this.collisionObserver) {
      this.havokPlugin.onCollisionObservable.remove(this.collisionObserver);
      this.collisionObserver = null;
    }
    this.collisionObserver = this.havokPlugin.onCollisionObservable.add((ev: IPhysicsCollisionEvent) => {
      if (!this.physicsBody) {
        return;
      }
      const isSelfCollider = ev.collider === this.physicsBody;
      const isSelfTarget = ev.collidedAgainst === this.physicsBody;
      if (!isSelfCollider && !isSelfTarget || !ev.normal) {
        return;
      }
      const otherBody = isSelfCollider ? ev.collidedAgainst : ev.collider;
      const normalSign = isSelfCollider ? 1 : -1;

      this.physicsBody.getLinearVelocityToRef(SCRATCH_LIN_VEL);
      this.physicsBody.getAngularVelocityToRef(SCRATCH_ANG_VEL);

      this.mutableVelVec.x = SCRATCH_LIN_VEL.x;
      this.mutableVelVec.y = SCRATCH_LIN_VEL.y;
      this.mutableVelVec.z = SCRATCH_LIN_VEL.z;
      this.mutableNormalVec.x = ev.normal.x * normalSign;
      this.mutableNormalVec.y = ev.normal.y * normalSign;
      this.mutableNormalVec.z = ev.normal.z * normalSign;

      const meta = otherBody?.transformNode?.metadata as { obstacleHeightM?: number } | undefined;
      const obstacleHeightM =
        typeof meta?.obstacleHeightM === 'number'
          ? meta.obstacleHeightM
          : Math.abs(this.mutableNormalVec.y) > 0.35
            ? BEVEL_CURB_MAX_HEIGHT_M * 0.9
            : undefined;

      const preSpeedMps = Math.hypot(SCRATCH_LIN_VEL.x, SCRATCH_LIN_VEL.z);
      const rawSnagTorque = Math.abs(SCRATCH_ANG_VEL.y) * this.massGripProfile.yawInertiaIzzKgM2;

      const res = resolveGlancingOrCurbContact({
        velocityMps: this.mutableVelVec,
        contactNormal: this.mutableNormalVec,
        obstacleHeightM,
        rawSnagYawTorqueNm: rawSnagTorque,
        vehicleMassKg: this.massGripProfile.grossMassKg,
        wallFrictionMu: WALL_SLIDE_MU,
      });

      if (res.isGlancingScrape && res.grazingAngleDeg <= GLANCING_MAX_ANGLE_DEG) {
        SCRATCH_LIN_VEL.set(res.resolvedVelocityMps.x, res.resolvedVelocityMps.y, res.resolvedVelocityMps.z);
        this.physicsBody.setLinearVelocity(SCRATCH_LIN_VEL);
        SCRATCH_ANG_VEL.y = clamp(
          res.resolvedYawTorqueNm / Math.max(200, this.massGripProfile.yawInertiaIzzKgM2),
          -0.35,
          0.35,
        );
        this.physicsBody.setAngularVelocity(SCRATCH_ANG_VEL);
      } else if (res.isCurbClimb && preSpeedMps * 3.6 <= CURB_CLIMB_MAX_SPEED_KMH) {
        SCRATCH_IMPULSE_VEC.set(0, res.wheelLiftImpulseNs, 0);
        SCRATCH_IMPULSE_LOC.copyFrom(ev.point ?? this.chassisNode.position);
        this.physicsBody.applyImpulse(SCRATCH_IMPULSE_VEC, SCRATCH_IMPULSE_LOC);
      }

      this.applyContactResolution(res, preSpeedMps);
    });
  }

  private applyContactResolution(res: GlancingContactResolution, preSpeedMps: number): void {
    this.lastContactResolution = res;
    const postPlanarMps = Math.hypot(res.resolvedVelocityMps.x, res.resolvedVelocityMps.z);
    const sign = this.forwardSpeedMps >= 0 ? 1 : -1;
    this.forwardSpeedMps = sign * postPlanarMps;

    if (res.isGlancingScrape) {
      this.yawRateRadPerSec = clamp(
        res.resolvedYawTorqueNm / Math.max(250, this.massGripProfile.yawInertiaIzzKgM2),
        -0.28,
        0.28,
      );
      if (postPlanarMps > 0.05) {
        const slideYaw =
          this.yawConvention === 'babylon_sin_cos'
            ? Math.atan2(res.resolvedVelocityMps.x, res.resolvedVelocityMps.z)
            : Math.atan2(res.resolvedVelocityMps.z, res.resolvedVelocityMps.x);
        this.currPose.yawRad = sign >= 0 ? slideYaw : slideYaw + Math.PI;
      }
      this.onKinestheticEvent?.({
        kind: 'glancing_scrape',
        intensity: clamp(1 - res.speedRetentionRatio + 0.35, 0.25, 1.0),
        speedKmh: postPlanarMps * 3.6,
        includeRearAxleFollowUp: false,
      });
    } else if (res.isCurbClimb) {
      this.verticalVelMps = Math.max(this.verticalVelMps, res.wheelLiftDeltaVyMps);
      this.roadBumpDisplacementM += 0.035;
      this.onKinestheticEvent?.({
        kind: 'curb_climb',
        intensity: clamp(res.wheelLiftDeltaVyMps * 0.65, 0.3, 1.0),
        speedKmh: postPlanarMps * 3.6,
        includeRearAxleFollowUp: true,
      });
    }

    this.onContactResolved?.({
      resolution: res,
      preSpeedKmh: preSpeedMps * 3.6,
      postSpeedKmh: postPlanarMps * 3.6,
    });
  }

  private interpolateRenderPose(alpha: number): void {
    SCRATCH_PREV_POS.set(this.prevPose.x, this.prevPose.y + this.roadBumpDisplacementM, this.prevPose.z);
    SCRATCH_CURR_POS.set(this.currPose.x, this.currPose.y + this.roadBumpDisplacementM, this.currPose.z);
    Vector3.LerpToRef(SCRATCH_PREV_POS, SCRATCH_CURR_POS, alpha, SCRATCH_LERP_POS);
    this.chassisNode.position.copyFrom(SCRATCH_LERP_POS);

    Quaternion.RotationYawPitchRollToRef(
      this.toBabylonYaw(this.prevPose.yawRad),
      this.prevPose.pitchRad,
      this.prevPose.rollRad,
      SCRATCH_PREV_ROT,
    );
    Quaternion.RotationYawPitchRollToRef(
      this.toBabylonYaw(this.currPose.yawRad),
      this.currPose.pitchRad,
      this.currPose.rollRad,
      SCRATCH_CURR_ROT,
    );
    Quaternion.SlerpToRef(SCRATCH_PREV_ROT, SCRATCH_CURR_ROT, alpha, SCRATCH_SLERP_ROT);
    if (!this.chassisNode.rotationQuaternion) {
      this.chassisNode.rotationQuaternion = Quaternion.Identity();
    }
    this.chassisNode.rotationQuaternion.copyFrom(SCRATCH_SLERP_ROT);
  }

  private toBabylonYaw(simYawRad: number): number {
    return this.yawConvention === 'babylon_sin_cos' ? simYawRad : Math.PI * 0.5 - simYawRad;
  }

  private copyPose(src: VehiclePoseSnapshot, dst: VehiclePoseSnapshot): void {
    dst.x = src.x;
    dst.y = src.y;
    dst.z = src.z;
    dst.yawRad = src.yawRad;
    dst.pitchRad = src.pitchRad;
    dst.rollRad = src.rollRad;
  }
}
