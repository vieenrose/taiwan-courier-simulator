import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  HEAVY_COE_RIG_COUNT,
  VEHICLE_TIERS,
  TIER_MAX_LOCK_DEG,
  V_HALF_KMH,
  ACK_SPRING_WN,
  ACK_SPRING_ZETA,
  STEER_ATTENUATION_POWER,
  STEER_ATTENUATION_GAIN,
  createInitialSteerAckState,
  sampleSteerSensitivityCurve,
  stepSteeringAndMicroAck,
} from '../src/courier/m12/steeringResponseCurves.ts';

import {
  GLANCING_MAX_ANGLE_DEG,
  WALL_SLIDE_MU,
  MAX_GLANCING_SPEED_LOSS,
  BEVEL_CURB_MAX_HEIGHT_M,
  CURB_CLIMB_MAX_SPEED_KMH,
  resolveGlancingOrCurbContact,
} from '../src/courier/m12/glancingCollisionSolver.ts';

import {
  BASE_MASS_KG,
  MAX_PAYLOAD_KG,
  SURFACE_MU,
  CARGO_RATTLE_LAT_G_THRESHOLD,
  computeTyphoonGustForceN,
  computeMassAndGripProfile,
  estimateStoppingDistanceM,
} from '../src/courier/m12/cargoMassAndGripModifiers.ts';

import {
  SEAT_HEAVE_WN,
  SEAT_HEAVE_ZETA,
  HORIZON_LOCK_GAIN,
  MAX_APEX_LOOKAHEAD_DEG,
  APEX_LOOKAHEAD_MIN_SPEED_KMH,
  REVERSE_MIRROR_GLANCE_DEG,
  MAX_HORIZON_JITTER_DEG,
  createInitialCameraRigState,
  stepCockpitCameraRig,
} from '../src/courier/m12/cameraSpringLookAhead.ts';

import {
  AVH_MAX_DELTA_MS,
  AUDIO_LOOKAHEAD_SEC,
  WHEELBASE_M,
  computeRearAxleFollowUpDelayMs,
  scheduleAvhImpulse,
  computeAvhSyncDeltaMs,
} from '../src/courier/m12/avhSyncScheduler.ts';

import {
  RING_CAPACITY,
  GC_SPIKE_THRESHOLD_MS,
  PG_THRESHOLDS,
  GfTelemetryAggregator,
} from '../src/courier/m12/telemetryAggregator.ts';

import {
  CRUCIBLE_TOTAL_LENGTH_M,
  BEAT_RANGES_M,
  EXPANSION_JOINT_STATIONS_M,
  DOCK_BAY_POSE,
  LATCH_MAX_SPEED_KMH,
  LATCH_LAT_TOL_M,
  LATCH_YAW_TOL_DEG,
  CRUCIBLE_CENTERLINE_ANCHORS,
  projectToCrucibleFrenet,
  createInitialCrucibleRunState,
  evaluateCrucible400Step,
  resolveCrucibleResetPose,
} from '../src/courier/m12/crucible400Scoring.ts';

// 1) steeringResponseCurves.ts (15 tests)
describe('steeringResponseCurves', () => {
  it('enforces HEAVY_COE_RIG_COUNT === 0 and exact tier constants', () => {
    assert.equal(HEAVY_COE_RIG_COUNT, 0);
    assert.deepEqual(TIER_MAX_LOCK_DEG, { T0: 42, T1: 40, T2A: 37, T2B: 36 });
    assert.deepEqual(V_HALF_KMH, { T0: 28, T1: 26, T2A: 24, T2B: 22 });
    assert.equal(ACK_SPRING_WN, 28.0);
    assert.equal(ACK_SPRING_ZETA, 0.72);
    assert.ok(STEER_ATTENUATION_POWER > 1.8 && STEER_ATTENUATION_GAIN >= 1.0);
  });

  it('creates frozen zeroed initial steer acknowledgment state', () => {
    const s0 = createInitialSteerAckState();
    assert.equal(Object.isFrozen(s0), true);
    assert.equal(s0.wheelAngleDeg, 0);
    assert.equal(s0.ackAngleDeg, 0);
    assert.equal(s0.ackVelocityDegPerSec, 0);
    assert.equal(s0.elapsedMs, 0);
    assert.equal(s0.firstAckLatencyMs, null);
  });

  it('satisfies PG-04 effective lock >= 36.0 deg at 10 km/h across all 4 tiers', () => {
    for (const tier of VEHICLE_TIERS) {
      const [pt10] = sampleSteerSensitivityCurve(tier, [10]);
      assert.ok(
        pt10.effectiveMaxLockDeg >= 36.0,
        `${tier} at 10 km/h lock=${pt10.effectiveMaxLockDeg} must be >= 36.0`,
      );
    }
  });

  it('satisfies PG-04 effective lock <= 7.5 deg at 70 km/h across all 4 tiers', () => {
    for (const tier of VEHICLE_TIERS) {
      const [pt70] = sampleSteerSensitivityCurve(tier, [70]);
      assert.ok(
        pt70.effectiveMaxLockDeg <= 7.5 && pt70.effectiveMaxLockDeg > 1.5,
        `${tier} at 70 km/h lock=${pt70.effectiveMaxLockDeg} must be in (1.5, 7.5]`,
      );
    }
  });

  it('preserves tier ordering T0 > T1 > T2A > T2B at standstill and highway speed', () => {
    const s0 = VEHICLE_TIERS.map((t) => sampleSteerSensitivityCurve(t, [0])[0].effectiveMaxLockDeg);
    const s70 = VEHICLE_TIERS.map((t) => sampleSteerSensitivityCurve(t, [70])[0].effectiveMaxLockDeg);
    assert.ok(s0[0] > s0[1] && s0[1] > s0[2] && s0[2] > s0[3]);
    assert.ok(s70[0] > s70[1] && s70[1] > s70[2] && s70[2] > s70[3]);
  });

  it('produces non-increasing effective lock as speed rises from 0 to 100 km/h', () => {
    const speeds = [0, 10, 20, 30, 45, 60, 70, 85, 100];
    for (const tier of VEHICLE_TIERS) {
      const curve = sampleSteerSensitivityCurve(tier, speeds);
      for (let i = 1; i < curve.length; i += 1) {
        assert.ok(curve[i].effectiveMaxLockDeg <= curve[i - 1].effectiveMaxLockDeg + 1e-12);
      }
    }
  });

  it('computes exact input shaping exponent 1.15 at 0 km/h and 1.95 at >= 70 km/h', () => {
    const pts = sampleSteerSensitivityCurve('T1', [0, 35, 70, 110]);
    assert.ok(Math.abs(pts[0].inputExponent - 1.15) < 1e-9);
    assert.ok(Math.abs(pts[1].inputExponent - 1.55) < 1e-9);
    assert.ok(Math.abs(pts[2].inputExponent - 1.95) < 1e-9);
    assert.ok(Math.abs(pts[3].inputExponent - 1.95) < 1e-9);
  });

  it('shapes input antisymmetrically and clamps |u| > 1 cleanly', () => {
    const s0 = createInitialSteerAckState();
    const pos = stepSteeringAndMicroAck(s0, {
      tier: 'T1',
      rawSteerInput: 0.5,
      speedKmh: 35,
      dtSec: 1 / 60,
    });
    const neg = stepSteeringAndMicroAck(s0, {
      tier: 'T1',
      rawSteerInput: -0.5,
      speedKmh: 35,
      dtSec: 1 / 60,
    });
    assert.ok(Math.abs(pos.shapedInput + neg.shapedInput) < 1e-12);
    assert.ok(Math.abs(pos.shapedInput - Math.pow(0.5, 1.55)) < 1e-9);

    const over = stepSteeringAndMicroAck(s0, {
      tier: 'T1',
      rawSteerInput: 2.5,
      speedKmh: 20,
      dtSec: 1 / 60,
    });
    assert.equal(over.shapedInput, 1);
  });

  it('achieves PG-03 frame-1 micro-ack |delta theta_ack| > 0.15 deg within 16.7 ms across all tiers', () => {
    const dtSec = 1 / 60; // 16.6667 ms
    for (const tier of VEHICLE_TIERS) {
      for (const speedKmh of [0, 10, 40, 70]) {
        const s0 = createInitialSteerAckState();
        const out = stepSteeringAndMicroAck(s0, {
          tier,
          rawSteerInput: 1.0,
          speedKmh,
          dtSec,
        });
        assert.ok(
          Math.abs(out.deltaAckDeg) > 0.15,
          `${tier} @ ${speedKmh} km/h deltaAck=${out.deltaAckDeg} must exceed 0.15 deg`,
        );
        assert.ok(out.state.firstAckLatencyMs !== null && out.state.firstAckLatencyMs <= 16.7);
      }
    }
  });

  it('converges ackAngleDeg and wheelAngleDeg smoothly to targetWheelAngleDeg over 1 second', () => {
    let state = createInitialSteerAckState();
    let lastOut = null;
    for (let i = 0; i < 60; i += 1) {
      lastOut = stepSteeringAndMicroAck(state, {
        tier: 'T2A',
        rawSteerInput: 0.75,
        speedKmh: 30,
        dtSec: 1 / 60,
      });
      state = lastOut.state;
    }
    assert.ok(lastOut !== null);
    assert.ok(Math.abs(lastOut.ackAngleDeg - lastOut.targetWheelAngleDeg) < 0.05);
    assert.ok(Math.abs(lastOut.wheelAngleDeg - lastOut.targetWheelAngleDeg) < 0.05);
  });

  it('exhibits bounded underdamped overshoot (< 10%) without instability', () => {
    let state = createInitialSteerAckState();
    let peak = 0;
    let target = 0;
    for (let i = 0; i < 90; i += 1) {
      const out = stepSteeringAndMicroAck(state, {
        tier: 'T0',
        rawSteerInput: 1.0,
        speedKmh: 20,
        dtSec: 1 / 120,
      });
      state = out.state;
      target = out.targetWheelAngleDeg;
      if (out.ackAngleDeg > peak) {
        peak = out.ackAngleDeg;
      }
    }
    assert.ok(peak >= target);
    assert.ok(peak <= target * 1.08);
  });

  it('scales steering column feedback torque down in wet and typhoon regimes', () => {
    const s0 = createInitialSteerAckState();
    const dry = stepSteeringAndMicroAck(s0, {
      tier: 'T2B',
      rawSteerInput: 0.8,
      speedKmh: 45,
      dtSec: 1 / 60,
      weather: 'dry',
    });
    const wet = stepSteeringAndMicroAck(s0, {
      tier: 'T2B',
      rawSteerInput: 0.8,
      speedKmh: 45,
      dtSec: 1 / 60,
      weather: 'wet',
    });
    const typhoon = stepSteeringAndMicroAck(s0, {
      tier: 'T2B',
      rawSteerInput: 0.8,
      speedKmh: 45,
      dtSec: 1 / 60,
      weather: 'typhoon',
    });
    assert.ok(dry.columnTorqueNorm > wet.columnTorqueNorm);
    assert.ok(wet.columnTorqueNorm > typhoon.columnTorqueNorm);
  });

  it('returns opposite chassisRollAckDeg sign relative to positive turn angle', () => {
    const s0 = createInitialSteerAckState();
    const out = stepSteeringAndMicroAck(s0, {
      tier: 'T1',
      rawSteerInput: 0.9,
      speedKmh: 50,
      dtSec: 1 / 60,
    });
    assert.ok(out.ackAngleDeg > 0);
    assert.ok(out.chassisRollAckDeg < 0);
  });

  it('handles dtSec === 0 without mutating wheel or ack angles', () => {
    const s0 = createInitialSteerAckState();
    const out = stepSteeringAndMicroAck(s0, {
      tier: 'T1',
      rawSteerInput: 1.0,
      speedKmh: 20,
      dtSec: 0,
    });
    assert.equal(out.ackAngleDeg, 0);
    assert.equal(out.wheelAngleDeg, 0);
    assert.equal(out.deltaAckDeg, 0);
  });

  it('sanitizes negative speeds and NaN inputs deterministically without NaN output', () => {
    const s0 = createInitialSteerAckState();
    const out = stepSteeringAndMicroAck(s0, {
      tier: 'T2B',
      rawSteerInput: Number.NaN,
      speedKmh: -15,
      dtSec: 1 / 60,
    });
    assert.equal(Number.isFinite(out.ackAngleDeg), true);
    assert.equal(out.shapedInput, 0);
    assert.equal(out.effectiveMaxLockDeg, 36);
  });
});

// 2) glancingCollisionSolver.ts (14 tests)
describe('glancingCollisionSolver', () => {
  it('exposes exact blueprint constants for glancing scrapes and beveled curbs', () => {
    assert.equal(GLANCING_MAX_ANGLE_DEG, 25.0);
    assert.equal(WALL_SLIDE_MU, 0.08);
    assert.equal(MAX_GLANCING_SPEED_LOSS, 0.18);
    assert.equal(BEVEL_CURB_MAX_HEIGHT_M, 0.22);
    assert.equal(CURB_CLIMB_MAX_SPEED_KMH, 26.0);
  });

  it('classifies shallow 12 deg guardrail contact as glancing scrape with zero yaw torque', () => {
    const speed = 18;
    const rad = (12 * Math.PI) / 180;
    const res = resolveGlancingOrCurbContact({
      velocityMps: { x: Math.sin(rad) * speed, y: 0, z: Math.cos(rad) * speed },
      contactNormal: { x: -1, y: 0, z: 0 },
      rawSnagYawTorqueNm: 4200,
    });
    assert.equal(res.isGlancingScrape, true);
    assert.equal(res.isHardSnag, false);
    assert.equal(res.isCurbClimb, false);
    assert.equal(res.resolvedYawTorqueNm, 0);
    assert.ok(Math.abs(res.grazingAngleDeg - 12) < 1e-6);
  });

  it('preserves >= 82% speed across all shallow angles 0..24.9 deg', () => {
    for (const deg of [1, 5, 10, 15, 20, 24.9]) {
      const rad = (deg * Math.PI) / 180;
      const speed = 20;
      const res = resolveGlancingOrCurbContact({
        velocityMps: { x: Math.sin(rad) * speed, y: 0, z: Math.cos(rad) * speed },
        contactNormal: { x: -1, y: 0, z: 0 },
      });
      assert.equal(res.isGlancingScrape, true);
      assert.ok(
        res.speedRetentionRatio >= 0.82 - 1e-9,
        `deg=${deg} retention=${res.speedRetentionRatio} must be >= 0.82`,
      );
    }
  });

  it('adds 0.02 * ||v_n|| outward wall separation component during glancing scrape', () => {
    const rad = (15 * Math.PI) / 180;
    const speed = 10;
    const vn = Math.sin(rad) * speed;
    const res = resolveGlancingOrCurbContact({
      velocityMps: { x: vn, y: 0, z: Math.cos(rad) * speed },
      contactNormal: { x: -1, y: 0, z: 0 },
    });
    assert.ok(res.resolvedVelocityMps.x < 0);
    assert.ok(Math.abs(res.resolvedVelocityMps.x - -0.02 * vn) < 1e-9);
  });

  it('clamps speed floor to 0.82 * ||v|| when high custom wall friction would drop below 82%', () => {
    const rad = (24 * Math.PI) / 180;
    const speed = 15;
    const res = resolveGlancingOrCurbContact({
      velocityMps: { x: Math.sin(rad) * speed, y: 0, z: Math.cos(rad) * speed },
      contactNormal: { x: -1, y: 0, z: 0 },
      wallFrictionMu: 0.95,
    });
    assert.equal(res.isGlancingScrape, true);
    assert.ok(res.speedRetentionRatio >= 0.82);
  });

  it('flags steep >= 25 deg full-wall impact as hard snag and retains damped torque', () => {
    const rad = (35 * Math.PI) / 180;
    const speed = 16;
    const res = resolveGlancingOrCurbContact({
      velocityMps: { x: Math.sin(rad) * speed, y: 0, z: Math.cos(rad) * speed },
      contactNormal: { x: -1, y: 0, z: 0 },
      rawSnagYawTorqueNm: 3000,
    });
    assert.equal(res.isGlancingScrape, false);
    assert.equal(res.isHardSnag, true);
    assert.equal(res.isCurbClimb, false);
    assert.ok(res.resolvedYawTorqueNm > 0);
  });

  it('treats exact 25.0 deg boundary on full barrier as non-glancing hard snag', () => {
    const rad = (25.0 * Math.PI) / 180;
    const res = resolveGlancingOrCurbContact({
      velocityMps: { x: Math.sin(rad) * 12, y: 0, z: Math.cos(rad) * 12 },
      contactNormal: { x: -1, y: 0, z: 0 },
    });
    assert.equal(res.isGlancingScrape, false);
    assert.equal(res.isHardSnag, true);
  });

  it('climbs beveled curb (height <= 0.22 m at <= 26 km/h) smoothly without dead stop even at 45 deg', () => {
    const speedMps = 18 / 3.6; // 18 km/h <= 26 km/h
    const rad = (45 * Math.PI) / 180;
    const res = resolveGlancingOrCurbContact({
      velocityMps: { x: Math.sin(rad) * speedMps, y: 0, z: Math.cos(rad) * speedMps },
      contactNormal: { x: -1, y: 0, z: 0 },
      obstacleHeightM: 0.16,
      vehicleMassKg: 2850,
      rawSnagYawTorqueNm: 1800,
    });
    assert.equal(res.isCurbClimb, true);
    assert.equal(res.isHardSnag, false);
    assert.equal(res.resolvedYawTorqueNm, 0);
    assert.ok(res.wheelLiftDeltaVyMps > 0.5);
    assert.ok(Math.abs(res.wheelLiftImpulseNs - 2850 * res.wheelLiftDeltaVyMps) < 1e-6);
    assert.ok(res.speedRetentionRatio > 0.85);
  });

  it('allows curb climb right at exact boundary height 0.22 m and speed 26.0 km/h', () => {
    const speedMps = 26.0 / 3.6;
    const res = resolveGlancingOrCurbContact({
      velocityMps: { x: speedMps, y: 0, z: 0 },
      contactNormal: { x: -1, y: 0, z: 0 },
      obstacleHeightM: 0.22,
    });
    assert.equal(res.isCurbClimb, true);
    assert.equal(res.isHardSnag, false);
    assert.ok(res.wheelLiftDeltaVyMps > 0);
  });

  it('rejects curb climb when obstacle height exceeds 0.22 m', () => {
    const speedMps = 18 / 3.6;
    const res = resolveGlancingOrCurbContact({
      velocityMps: { x: speedMps, y: 0, z: 0 },
      contactNormal: { x: -1, y: 0, z: 0 },
      obstacleHeightM: 0.28,
    });
    assert.equal(res.isCurbClimb, false);
    assert.equal(res.isHardSnag, true);
  });

  it('rejects steep curb climb when approach speed exceeds 26.0 km/h', () => {
    const speedMps = 34 / 3.6;
    const res = resolveGlancingOrCurbContact({
      velocityMps: { x: speedMps, y: 0, z: 0 },
      contactNormal: { x: -1, y: 0, z: 0 },
      obstacleHeightM: 0.18,
    });
    assert.equal(res.isCurbClimb, false);
    assert.equal(res.isHardSnag, true);
  });

  it('falls back to glancing scrape when 0.18 m curb is brushed at > 26 km/h but < 25 deg', () => {
    const speedMps = 55 / 3.6;
    const rad = (10 * Math.PI) / 180;
    const res = resolveGlancingOrCurbContact({
      velocityMps: { x: Math.sin(rad) * speedMps, y: 0, z: Math.cos(rad) * speedMps },
      contactNormal: { x: -1, y: 0, z: 0 },
      obstacleHeightM: 0.18,
    });
    assert.equal(res.isCurbClimb, false);
    assert.equal(res.isGlancingScrape, true);
    assert.equal(res.isHardSnag, false);
  });

  it('normalizes inward-pointing normals consistently with outward normals', () => {
    const v = { x: 2, y: 0, z: 14 };
    const outNorm = resolveGlancingOrCurbContact({
      velocityMps: v,
      contactNormal: { x: -1, y: 0, z: 0 },
    });
    const inNorm = resolveGlancingOrCurbContact({
      velocityMps: v,
      contactNormal: { x: 3, y: 0, z: 0 },
    });
    assert.deepEqual(outNorm, inNorm);
  });

  it('handles zero velocity and purely vertical normals safely with zero NaNs', () => {
    const stationary = resolveGlancingOrCurbContact({
      velocityMps: { x: 0, y: 0, z: 0 },
      contactNormal: { x: -1, y: 0, z: 0 },
    });
    assert.equal(stationary.isHardSnag, false);
    assert.equal(stationary.isGlancingScrape, false);
    assert.equal(stationary.speedRetentionRatio, 1);

    const verticalNormal = resolveGlancingOrCurbContact({
      velocityMps: { x: 5, y: 0, z: 5 },
      contactNormal: { x: 0, y: 1, z: 0 },
    });
    assert.equal(verticalNormal.isHardSnag, false);
    assert.equal(Number.isFinite(verticalNormal.resolvedVelocityMps.x), true);
  });
});

// 3) cargoMassAndGripModifiers.ts (15 tests)
describe('cargoMassAndGripModifiers', () => {
  it('exposes exact fleet mass, payload, and surface friction constants', () => {
    assert.deepEqual(BASE_MASS_KG, { T0: 215, T1: 1420, T2A: 2850, T2B: 3400 });
    assert.deepEqual(MAX_PAYLOAD_KG, { T0: 45, T1: 1180, T2A: 2450, T2B: 3400 });
    assert.deepEqual(SURFACE_MU, { dry: 0.88, wet: 0.58, typhoon: 0.49 });
    assert.equal(CARGO_RATTLE_LAT_G_THRESHOLD, 0.28);
  });

  it('computes exact empty and loaded gross mass on all four tiers', () => {
    for (const tier of VEHICLE_TIERS) {
      const empty = computeMassAndGripProfile({ tier, payloadRatio: 0, weather: 'dry' });
      const half = computeMassAndGripProfile({ tier, payloadRatio: 0.5, weather: 'dry' });
      const full = computeMassAndGripProfile({ tier, payloadRatio: 1, weather: 'dry' });
      assert.equal(empty.grossMassKg, BASE_MASS_KG[tier]);
      assert.ok(Math.abs(half.grossMassKg - (BASE_MASS_KG[tier] + 0.5 * MAX_PAYLOAD_KG[tier])) < 1e-9);
      assert.equal(full.grossMassKg, BASE_MASS_KG[tier] + MAX_PAYLOAD_KG[tier]);
    }
  });

  it('matches exact T2B full-load CoM shift (+0.44 m Y / -0.38 m Z) and Izz x1.72', () => {
    const t2bFull = computeMassAndGripProfile({
      tier: 'T2B',
      payloadRatio: 1.0,
      weather: 'dry',
    });
    assert.equal(t2bFull.comOffsetM.x, 0);
    assert.ok(Math.abs(t2bFull.comOffsetM.y - 0.44) < 1e-9);
    assert.ok(Math.abs(t2bFull.comOffsetM.z - -0.38) < 1e-9);
    assert.ok(Math.abs(t2bFull.izzMultiplier - 1.72) < 1e-9);
    assert.ok(
      Math.abs(t2bFull.yawInertiaIzzKgM2 / t2bFull.baseYawInertiaKgM2 - 1.72) < 1e-9,
    );
  });

  it('evaluates quadratic brake fade eta_brake(lambda) = 1 - 0.14 * lambda^2', () => {
    for (const lam of [0, 0.25, 0.5, 0.75, 1.0]) {
      const prof = computeMassAndGripProfile({ tier: 'T2A', payloadRatio: lam, weather: 'dry' });
      assert.ok(Math.abs(prof.brakeFadeEta - (1 - 0.14 * lam * lam)) < 1e-12);
    }
  });

  it('guarantees PG-06 stopDist(loaded_dry) / stopDist(empty_dry) >= 1.28 across all 4 tiers', () => {
    for (const tier of VEHICLE_TIERS) {
      const emptyDry = estimateStoppingDistanceM(60, tier, 0.0, 'dry');
      const loadedDry = estimateStoppingDistanceM(60, tier, 1.0, 'dry');
      const ratio = loadedDry / emptyDry;
      assert.ok(
        ratio >= 1.28,
        `${tier} loaded_dry/empty_dry=${ratio} (${loadedDry}m / ${emptyDry}m) must be >= 1.28`,
      );
    }
  });

  it('guarantees PG-06 stopDist(loaded_typhoon) / stopDist(loaded_dry) >= 1.35 across all 4 tiers', () => {
    for (const tier of VEHICLE_TIERS) {
      const loadedDry = estimateStoppingDistanceM(60, tier, 1.0, 'dry');
      const loadedTyphoon = estimateStoppingDistanceM(60, tier, 1.0, 'typhoon');
      const ratio = loadedTyphoon / loadedDry;
      assert.ok(
        ratio >= 1.35,
        `${tier} loaded_typhoon/loaded_dry=${ratio} must be >= 1.35`,
      );
    }
  });

  it('orders stopping distances dry < wet < typhoon monotonically', () => {
    const dDry = estimateStoppingDistanceM(50, 'T1', 0.6, 'dry');
    const dWet = estimateStoppingDistanceM(50, 'T1', 0.6, 'wet');
    const dTyph = estimateStoppingDistanceM(50, 'T1', 0.6, 'typhoon');
    assert.ok(dDry < dWet && dWet < dTyph);
  });

  it('scales stopping distance quadratically with speed and returns 0 at 0 km/h', () => {
    assert.equal(estimateStoppingDistanceM(0, 'T2B', 1.0, 'dry'), 0);
    const d30 = estimateStoppingDistanceM(30, 'T2B', 0.8, 'wet');
    const d60 = estimateStoppingDistanceM(60, 'T2B', 0.8, 'wet');
    assert.ok(Math.abs(d60 / d30 - 4.0) < 1e-9);
  });

  it('generates zero crosswind gust force in dry and wet regimes', () => {
    const gDry = computeTyphoonGustForceN('T2B', 'dry', 1.2, 42);
    const gWet = computeTyphoonGustForceN('T2B', 'wet', 1.2, 42);
    assert.deepEqual(gDry, { x: 0, y: 0, z: 0 });
    assert.deepEqual(gWet, { x: 0, y: 0, z: 0 });
  });

  it('produces deterministic repeatable typhoon crosswind vectors for identical (phase, seed)', () => {
    const g1 = computeTyphoonGustForceN('T2B', 'typhoon', 1.85, 20261224);
    const g2 = computeTyphoonGustForceN('T2B', 'typhoon', 1.85, 20261224);
    assert.deepEqual(g1, g2);
    assert.ok(Math.abs(g1.x) > 50);
  });

  it('varies typhoon gust force across windPhaseRad and scales T2B > T0', () => {
    const phases = [0.1, 0.9, 1.7, 2.6, 3.5];
    const t2bForces = phases.map((p) => Math.abs(computeTyphoonGustForceN('T2B', 'typhoon', p, 77).x));
    const t0Forces = phases.map((p) => Math.abs(computeTyphoonGustForceN('T0', 'typhoon', p, 77).x));
    const maxT2B = Math.max(...t2bForces);
    const maxT0 = Math.max(...t0Forces);
    assert.ok(maxT2B > maxT0 * 8);
    assert.ok(new Set(t2bForces.map((v) => v.toFixed(3))).size >= 4);
  });

  it('triggers cargo shift rattle strictly above |a_lat| > 0.28 g when loaded', () => {
    const below = computeMassAndGripProfile({
      tier: 'T2A',
      payloadRatio: 0.7,
      weather: 'dry',
      lateralAccelG: 0.279,
    });
    const exact = computeMassAndGripProfile({
      tier: 'T2A',
      payloadRatio: 0.7,
      weather: 'dry',
      lateralAccelG: 0.28,
    });
    const aboveNeg = computeMassAndGripProfile({
      tier: 'T2A',
      payloadRatio: 0.7,
      weather: 'dry',
      lateralAccelG: -0.34,
    });
    assert.equal(below.cargoShiftRattle, false);
    assert.equal(exact.cargoShiftRattle, false);
    assert.equal(aboveNeg.cargoShiftRattle, true);
    assert.ok(aboveNeg.cargoRattleIntensity > 0);
  });

  it('suppresses cargo shift rattle when payloadRatio === 0 even at high lateral G', () => {
    const emptyHardCorner = computeMassAndGripProfile({
      tier: 'T2B',
      payloadRatio: 0,
      weather: 'dry',
      lateralAccelG: 0.55,
    });
    assert.equal(emptyHardCorner.cargoShiftRattle, false);
    assert.equal(emptyHardCorner.cargoRattleIntensity, 0);
  });

  it('converts lateralAccelMps2 to G accurately when lateralAccelG is omitted', () => {
    const prof = computeMassAndGripProfile({
      tier: 'T1',
      payloadRatio: 0.8,
      weather: 'wet',
      lateralAccelMps2: 3.5, // ~0.3569 g > 0.28 g
    });
    assert.equal(prof.cargoShiftRattle, true);
    assert.ok(prof.lateralAccelG > 0.35);
  });

  it('clamps out-of-range payloadRatio into [0, 1]', () => {
    const under = computeMassAndGripProfile({ tier: 'T1', payloadRatio: -0.5, weather: 'dry' });
    const over = computeMassAndGripProfile({ tier: 'T1', payloadRatio: 1.8, weather: 'dry' });
    assert.equal(under.payloadRatio, 0);
    assert.equal(under.grossMassKg, 1420);
    assert.equal(over.payloadRatio, 1);
    assert.equal(over.grossMassKg, 2600);
  });
});

// 4) cameraSpringLookAhead.ts (11 tests)
describe('cameraSpringLookAhead', () => {
  it('exposes exact blueprint camera spring and look-ahead constants', () => {
    assert.equal(SEAT_HEAVE_WN, 14.5);
    assert.equal(SEAT_HEAVE_ZETA, 0.68);
    assert.equal(HORIZON_LOCK_GAIN, 0.86);
    assert.equal(MAX_APEX_LOOKAHEAD_DEG, 11.5);
    assert.equal(APEX_LOOKAHEAD_MIN_SPEED_KMH, 12.0);
    assert.equal(REVERSE_MIRROR_GLANCE_DEG, -6.5);
  });

  it('creates zeroed immutable initial camera rig state', () => {
    const s0 = createInitialCameraRigState();
    assert.equal(Object.isFrozen(s0), true);
    assert.equal(s0.seatHeaveM, 0);
    assert.equal(s0.lookAheadYawDeg, 0);
  });

  it('applies exact -0.86 * chassisPitchRad horizon decoupling counter-pitch', () => {
    const s0 = createInitialCameraRigState();
    const out = stepCockpitCameraRig(s0, {
      chassisPitchRad: 0.05,
      speedKmh: 40,
      yawRateRadPerSec: 0,
      dtSec: 1 / 60,
    });
    assert.ok(Math.abs(out.pitchCompensationRad - -0.86 * 0.05) < 1e-12);
  });

  it('bounds frame-to-frame residual horizon jitter to <= 0.25 deg under violent pitch chatter', () => {
    let state = createInitialCameraRigState();
    for (let i = 0; i < 40; i += 1) {
      const pitch = (i % 2 === 0 ? 1 : -1) * 0.12;
      const out = stepCockpitCameraRig(state, {
        chassisPitchRad: pitch,
        speedKmh: 65,
        yawRateRadPerSec: 0,
        dtSec: 1 / 60,
      });
      assert.ok(
        out.horizonJitterDeg <= MAX_HORIZON_JITTER_DEG + 1e-9,
        `jitter=${out.horizonJitterDeg} exceeded 0.25 deg`,
      );
      state = out.state;
    }
  });

  it('responds to road bump excitation with damped 2nd-order seat heave and settles back to 0', () => {
    let state = createInitialCameraRigState();
    const pulse = stepCockpitCameraRig(state, {
      chassisPitchRad: 0,
      roadBumpDisplacementM: 0.04,
      speedKmh: 50,
      yawRateRadPerSec: 0,
      dtSec: 1 / 60,
    });
    assert.ok(pulse.seatHeaveOffsetM > 0);
    state = pulse.state;

    for (let i = 0; i < 90; i += 1) {
      const out = stepCockpitCameraRig(state, {
        chassisPitchRad: 0,
        roadBumpDisplacementM: 0,
        speedKmh: 50,
        yawRateRadPerSec: 0,
        dtSec: 1 / 60,
      });
      state = out.state;
    }
    assert.ok(Math.abs(state.seatHeaveM) < 1e-3);
  });

  it('gates apex look-ahead strictly to 0 deg below 12 km/h despite high yaw rate', () => {
    const s0 = createInitialCameraRigState();
    for (const lowSpeed of [0, 5, 11.99]) {
      const out = stepCockpitCameraRig(s0, {
        chassisPitchRad: 0,
        speedKmh: lowSpeed,
        yawRateRadPerSec: 0.9,
        gear: 'D',
        dtSec: 1 / 60,
      });
      assert.equal(out.targetLookAheadYawDeg, 0);
      assert.equal(out.lookAheadYawDeg, 0);
    }
  });

  it('ramps apex look-ahead smoothly above 12 km/h and saturates <= 11.5 deg', () => {
    let state = createInitialCameraRigState();
    let out = null;
    for (let i = 0; i < 60; i += 1) {
      out = stepCockpitCameraRig(state, {
        chassisPitchRad: 0,
        speedKmh: 60,
        yawRateRadPerSec: 3.0,
        gear: 'D',
        dtSec: 1 / 60,
      });
      state = out.state;
      assert.ok(Math.abs(out.lookAheadYawDeg) <= MAX_APEX_LOOKAHEAD_DEG + 1e-9);
    }
    assert.ok(out !== null && out.lookAheadYawDeg > 11.0 && out.lookAheadYawDeg <= 11.5);
  });

  it('Produces symmetric left/right apex look-ahead for opposite yaw rates', () => {
    const s0 = createInitialCameraRigState();
    const right = stepCockpitCameraRig(s0, {
      chassisPitchRad: 0,
      speedKmh: 45,
      yawRateRadPerSec: 0.5,
      dtSec: 0.05,
    });
    const left = stepCockpitCameraRig(s0, {
      chassisPitchRad: 0,
      speedKmh: 45,
      yawRateRadPerSec: -0.5,
      dtSec: 0.05,
    });
    assert.ok(Math.abs(right.lookAheadYawDeg + left.lookAheadYawDeg) < 1e-12);
  });

  it('engages -6.5 deg reverse-gear auto-glance toward left RTT mirror regardless of low speed', () => {
    let state = createInitialCameraRigState();
    let out = null;
    for (let i = 0; i < 60; i += 1) {
      out = stepCockpitCameraRig(state, {
        chassisPitchRad: 0,
        speedKmh: 3.2,
        yawRateRadPerSec: 0.2,
        gear: 'R',
        dtSec: 1 / 60,
      });
      state = out.state;
    }
    assert.ok(out !== null);
    assert.equal(out.isReverseMirrorGlance, true);
    assert.equal(out.targetLookAheadYawDeg, -6.5);
    assert.ok(Math.abs(out.lookAheadYawDeg - -6.5) < 0.02);
  });

  it('supports isReverse boolean flag equivalently to gear === R', () => {
    const s0 = createInitialCameraRigState();
    const byFlag = stepCockpitCameraRig(s0, {
      chassisPitchRad: 0,
      speedKmh: 2,
      yawRateRadPerSec: 0,
      isReverse: true,
      dtSec: 0.1,
    });
    assert.equal(byFlag.isReverseMirrorGlance, true);
    assert.equal(byFlag.targetLookAheadYawDeg, -6.5);
  });

  it('clamps extreme vertical acceleration spikes to physical seat stroke limit', () => {
    const s0 = createInitialCameraRigState();
    const out = stepCockpitCameraRig(s0, {
      chassisPitchRad: 0,
      chassisVerticalAccelMps2: 500,
      speedKmh: 40,
      yawRateRadPerSec: 0,
      dtSec: 0.05,
    });
    assert.ok(Math.abs(out.seatHeaveOffsetM) <= 0.085 + 1e-9);
  });
});

// 5) avhSyncScheduler.ts (12 tests)
describe('avhSyncScheduler', () => {
  it('exposes exact AVH sync threshold, audio lookahead, and fleet wheelbases', () => {
    assert.equal(AVH_MAX_DELTA_MS, 35.0);
    assert.equal(AUDIO_LOOKAHEAD_SEC, 0.008);
    assert.deepEqual(WHEELBASE_M, { T0: 1.32, T1: 2.45, T2A: 3.10, T2B: 3.60 });
  });

  it('schedules front and rear axle pulses at ~185.14 ms on T2B @ 70 km/h expansion joint', () => {
    const tuples = scheduleAvhImpulse({
      eventKind: 'expansion_joint',
      tier: 'T2B',
      visualFrameTimeMs: 1000,
      speedKmh: 70,
    });
    assert.equal(tuples.length, 2);
    assert.equal(tuples[0].axle, 'front');
    assert.equal(tuples[1].axle, 'rear');
    const delayMs = tuples[1].visualFrameTimeMs - tuples[0].visualFrameTimeMs;
    assert.ok(Math.abs(delayMs - 185.142857) < 0.01);
    assert.ok(Math.abs(tuples[1].hapticDualRumbleSpec.startDelayMs - delayMs) < 0.01);
  });

  it('clamps low/zero vehicle speed to max(v, 1.0 m/s) for rear-axle delay safety', () => {
    const delayZero = computeRearAxleFollowUpDelayMs('T0', 0);
    assert.ok(Math.abs(delayZero - 1320) < 1e-9);
  });

  it('emits dual-axle tuple pair for curb_climb and single chassis tuple for non-axle events', () => {
    const curb = scheduleAvhImpulse({
      eventKind: 'curb_climb',
      tier: 'T1',
      visualFrameTimeMs: 500,
      speedKmh: 20,
    });
    assert.equal(curb.length, 2);

    for (const kind of ['glancing_scrape', 'cargo_shift', 'dock_latch', 'micro_ack']) {
      const single = scheduleAvhImpulse({
        eventKind: kind,
        tier: 'T1',
        visualFrameTimeMs: 500,
        speedKmh: 40,
      });
      assert.equal(single.length, 1);
      assert.equal(single[0].axle, 'chassis');
    }
  });

  it('sets audioCtxTargetSec to visualFrameTimeMs / 1000 + 0.008 lookahead', () => {
    const [tuple] = scheduleAvhImpulse({
      eventKind: 'dock_latch',
      tier: 'T2B',
      visualFrameTimeMs: 2500,
    });
    assert.ok(Math.abs(tuple.audioCtxTargetSec - 2.508) < 1e-9);
    assert.ok(Math.abs(tuple.syncDeltaMs - 8.0) < 1e-9);
  });

  it('keeps signed AVH sync delta strictly within <= 35 ms across all 6 event types (PG-07)', () => {
    const kinds = [
      'expansion_joint',
      'glancing_scrape',
      'curb_climb',
      'cargo_shift',
      'dock_latch',
      'micro_ack',
    ];
    for (const eventKind of kinds) {
      const tuples = scheduleAvhImpulse({
        eventKind,
        tier: 'T2A',
        visualFrameTimeMs: 4200,
        speedKmh: 55,
      });
      for (const t of tuples) {
        assert.ok(Math.abs(t.syncDeltaMs) <= AVH_MAX_DELTA_MS);
        assert.ok(Math.abs(computeAvhSyncDeltaMs(t)) <= AVH_MAX_DELTA_MS);
      }
    }
  });

  it('computes signed positive and negative AVH sync errors accurately', () => {
    assert.ok(Math.abs(computeAvhSyncDeltaMs(1000, 1.012) - 12.0) < 1e-9);
    assert.ok(Math.abs(computeAvhSyncDeltaMs(1000, 0.978) - -22.0) < 1e-9);
  });

  it('selects worst-magnitude signed error between audio and haptic channels', () => {
    const hapLag = computeAvhSyncDeltaMs(1000, 1.008, 1039);
    assert.equal(hapLag, 39);
    const hapLead = computeAvhSyncDeltaMs(1000, 1.008, 960);
    assert.equal(hapLead, -40);
  });

  it('scales rumble magnitudes monotonically with vehicle tier heft T0 < T1 < T2A < T2B', () => {
    const strongs = VEHICLE_TIERS.map(
      (tier) =>
        scheduleAvhImpulse({
          eventKind: 'dock_latch',
          tier,
          visualFrameTimeMs: 100,
          intensity: 0.9,
        })[0].hapticDualRumbleSpec.strongMagnitude,
    );
    assert.ok(strongs[0] < strongs[1] && strongs[1] < strongs[2] && strongs[2] < strongs[3]);
  });

  it('clamps haptic strong and weak rumble magnitudes into [0, 1]', () => {
    const [over] = scheduleAvhImpulse({
      eventKind: 'dock_latch',
      tier: 'T2B',
      visualFrameTimeMs: 100,
      intensity: 5.0,
    });
    assert.ok(over.hapticDualRumbleSpec.strongMagnitude <= 1.0);
    assert.ok(over.hapticDualRumbleSpec.weakMagnitude <= 1.0);

    const [zero] = scheduleAvhImpulse({
      eventKind: 'micro_ack',
      tier: 'T0',
      visualFrameTimeMs: 100,
      intensity: 0,
    });
    assert.equal(zero.hapticDualRumbleSpec.strongMagnitude, 0);
    assert.equal(zero.hapticDualRumbleSpec.weakMagnitude, 0);
  });

  it('respects explicit includeRearAxleFollowUp override on both axle and chassis events', () => {
    const suppressed = scheduleAvhImpulse({
      eventKind: 'expansion_joint',
      tier: 'T2B',
      visualFrameTimeMs: 100,
      speedKmh: 60,
      includeRearAxleFollowUp: false,
    });
    assert.equal(suppressed.length, 1);

    const forced = scheduleAvhImpulse({
      eventKind: 'cargo_shift',
      tier: 'T2B',
      visualFrameTimeMs: 100,
      speedKmh: 60,
      includeRearAxleFollowUp: true,
    });
    assert.equal(forced.length, 2);
  });

  it('accepts direct speedMps input identically to speedKmh / 3.6', () => {
    const byKmh = scheduleAvhImpulse({
      eventKind: 'expansion_joint',
      tier: 'T2A',
      visualFrameTimeMs: 300,
      speedKmh: 54,
    });
    const byMps = scheduleAvhImpulse({
      eventKind: 'expansion_joint',
      tier: 'T2A',
      visualFrameTimeMs: 300,
      speedMps: 15,
    });
    assert.deepEqual(byKmh, byMps);
  });
});

// 6) telemetryAggregator.ts (13 tests)
describe('telemetryAggregator', () => {
  it('exposes RING_CAPACITY=3600, GC_SPIKE_THRESHOLD_MS=25.0, and frozen PG_THRESHOLDS PG-01..PG-10', () => {
    assert.equal(RING_CAPACITY, 3600);
    assert.equal(GC_SPIKE_THRESHOLD_MS, 25.0);
    assert.equal(Object.isFrozen(PG_THRESHOLDS), true);
    for (let i = 1; i <= 10; i += 1) {
      const id = `PG-${String(i).padStart(2, '0')}`;
      assert.ok(id in PG_THRESHOLDS, `Missing ${id}`);
      assert.equal(Object.isFrozen(PG_THRESHOLDS[id]), true);
    }
  });

  it('produces complete gf.telemetry.v1 snapshot passing all PG-01..PG-10 on healthy run', () => {
    const agg = new GfTelemetryAggregator();
    agg.setScenario({
      activeTier: 'T2B',
      payloadRatio: 1.0,
      weather: 'typhoon',
      ttfiColdMs: 2100,
      ttfiWarmMs: 640,
      hudOffReadabilityReady: true,
      distanceTraveledM: 400,
    });
    agg.setBudgets({
      activeDrawCalls: 347,
      activeMaterialCount: 94,
      rttDrawCalls: 8,
      rttDarkPct: 0,
    });
    for (let i = 0; i < 300; i += 1) {
      agg.recordFrame({
        frameTimeMs: 16.6,
        crossTrackErrorM: 0.14,
        laneHalfWidthM: 1.75,
        isDeadTime: false,
        distanceDeltaM: 1.35,
      });
    }
    agg.recordInputAck(14.2, 24.0);
    agg.recordContact({ isGlancingScrape: true, isHardSnag: false });
    for (let k = 0; k < 8; k += 1) {
      agg.recordDecision({ timestampMs: k * 7500, salience: 0.75 });
    }
    agg.recordAvhDelta(8.0);
    agg.recordReset(75.0);

    const snap = agg.evaluateGates();
    assert.equal(snap.schemaVersion, 'gf.telemetry.v1');
    assert.equal(snap.buildVersion, '2.2.0-dev');
    assert.equal(snap.activeTier, 'T2B');
    assert.equal(snap.payloadRatio, 1.0);
    assert.equal(snap.weather, 'typhoon');
    assert.equal(snap.gateVerdicts.length, 10);
    for (const verdict of snap.gateVerdicts) {
      assert.equal(verdict.passed, true, `${verdict.gateId} failed: ${verdict.summary}`);
    }
  });

  it('computes exact P99 and Max frame times from 100 samples', () => {
    const agg = new GfTelemetryAggregator();
    for (let i = 1; i <= 100; i += 1) {
      agg.recordFrame(10 + i * 0.1); // 10.1 .. 20.0 ms
    }
    const snap = agg.evaluateGates();
    assert.ok(Math.abs(snap.frameTimeMaxMs - 20.0) < 1e-9);
    assert.ok(Math.abs(snap.frameTimeP99Ms - 19.9) < 1e-9);
    assert.equal(snap.gcSpikeCountOver25ms, 0);
  });

  it('ages out old >25 ms GC spikes after ring buffer wraps past 3600 frames', () => {
    const agg = new GfTelemetryAggregator();
    for (let i = 0; i < 5; i += 1) {
      agg.recordFrame(31.0);
    }
    assert.equal(agg.evaluateGates().gcSpikeCountOver25ms, 5);
    assert.equal(
      agg.evaluateGates().gateVerdicts.find((g) => g.gateId === 'PG-02').passed,
      false,
    );

    for (let i = 0; i < 3600; i += 1) {
      agg.recordFrame(16.5);
    }
    const afterWrap = agg.evaluateGates();
    assert.equal(afterWrap.gcSpikeCountOver25ms, 0);
    assert.equal(afterWrap.gateVerdicts.find((g) => g.gateId === 'PG-02').passed, true);
  });

  it('fails PG-01 when cold or warm TTFI exceeds threshold', () => {
    const agg = new GfTelemetryAggregator();
    agg.setScenario({ ttfiColdMs: 4100, ttfiWarmMs: 500 });
    assert.equal(
      agg.evaluateGates().gateVerdicts.find((g) => g.gateId === 'PG-01').passed,
      false,
    );
  });

  it('fails PG-03 when inputToAckMs exceeds 16.7 ms', () => {
    const agg = new GfTelemetryAggregator();
    agg.recordInputAck(19.2, 28.0);
    const snap = agg.evaluateGates();
    assert.equal(snap.gateVerdicts.find((g) => g.gateId === 'PG-03').passed, false);
  });

  it('computes cross-track IPDR and fails PG-04 when sustained lateral deviation > 0.25', () => {
    const agg = new GfTelemetryAggregator();
    for (let i = 0; i < 30; i += 1) {
      agg.recordFrame({ frameTimeMs: 16.6, crossTrackErrorM: 0.8, laneHalfWidthM: 1.75 });
    }
    const snap = agg.evaluateGates();
    assert.ok(snap.ipdr > 0.45);
    assert.equal(snap.gateVerdicts.find((g) => g.gateId === 'PG-04').passed, false);
  });

  it('tracks hardSnagCountPer10Km vs glancingScrapeCount and fails PG-05 on hard snags', () => {
    const agg = new GfTelemetryAggregator();
    agg.setScenario({ distanceTraveledM: 2000 }); // 2 km
    agg.recordContact({ isGlancingScrape: true, isHardSnag: false });
    agg.recordContact({ isGlancingScrape: true, isHardSnag: false });
    assert.equal(agg.evaluateGates().glancingScrapeCount, 2);
    assert.equal(agg.evaluateGates().gateVerdicts.find((g) => g.gateId === 'PG-05').passed, true);

    agg.recordContact({ isGlancingScrape: false, isHardSnag: true }); // 5 per 10 km
    const snap = agg.evaluateGates();
    assert.ok(Math.abs(snap.hardSnagCountPer10Km - 5.0) < 1e-9);
    assert.equal(snap.gateVerdicts.find((g) => g.gateId === 'PG-05').passed, false);
  });

  it('applies Schmitt hysteresis to suppress high-frequency decision chatter in MDPM', () => {
    const agg = new GfTelemetryAggregator();
    // 60 seconds session
    for (let i = 0; i < 3600; i += 1) {
      agg.recordFrame(16.6667);
    }
    // Single decision with noisy oscillation staying above low threshold (0.14)
    agg.recordDecision({ timestampMs: 1000, salience: 0.45 });
    agg.recordDecision({ timestampMs: 1200, salience: 0.35 });
    agg.recordDecision({ timestampMs: 1400, salience: 0.29 });
    // Drop below 0.14 to re-arm, then fire 3 more clean decisions
    agg.recordDecision({ timestampMs: 1600, salience: 0.05 });
    agg.recordDecision({ timestampMs: 10000, salience: 0.6 });
    agg.recordDecision({ timestampMs: 20000, salience: 0.6 });
    agg.recordDecision({ timestampMs: 30000, salience: 0.6 });

    const snap = agg.evaluateGates();
    assert.ok(Math.abs(snap.mdpmEstimate - 4.0) < 0.05);
  });

  it('fails PG-07 when worst-magnitude signed AVH sync error exceeds 35 ms', () => {
    const agg = new GfTelemetryAggregator();
    agg.recordAvhDelta(8.0);
    agg.recordAvhDelta(-38.5);
    agg.recordAvhDelta(6.0);
    const snap = agg.evaluateGates();
    assert.equal(snap.avhSyncDeltaMs, -38.5);
    assert.equal(snap.gateVerdicts.find((g) => g.gateId === 'PG-07').passed, false);
  });

  it('fails PG-08 when deadTimeRatio, emergencyBayBrakeRatio, or hudOffReadabilityReady violates gate', () => {
    const agg = new GfTelemetryAggregator();
    for (let i = 0; i < 100; i += 1) {
      agg.recordFrame({ frameTimeMs: 16.6, isDeadTime: i < 40 }); // 0.40 > 0.22
    }
    assert.equal(agg.evaluateGates().gateVerdicts.find((g) => g.gateId === 'PG-08').passed, false);

    const aggHud = new GfTelemetryAggregator();
    aggHud.setScenario({ hudOffReadabilityReady: false });
    assert.equal(
      aggHud.evaluateGates().gateVerdicts.find((g) => g.gateId === 'PG-08').passed,
      false,
    );
  });

  it('fails PG-09 when lastResetRecoveryMs exceeds 250 ms', () => {
    const agg = new GfTelemetryAggregator();
    agg.recordReset(310);
    assert.equal(agg.evaluateGates().gateVerdicts.find((g) => g.gateId === 'PG-09').passed, false);
  });

  it('enforces PG-10 render budgets (<=380d, <=95m, RTT<=8, rttDarkPct===0)', () => {
    const agg = new GfTelemetryAggregator();
    agg.setBudgets({
      activeDrawCalls: 381,
      activeMaterialCount: 94,
      rttDrawCalls: 8,
      rttDarkPct: 0,
    });
    assert.equal(agg.evaluateGates().gateVerdicts.find((g) => g.gateId === 'PG-10').passed, false);

    agg.setBudgets({
      activeDrawCalls: 380,
      activeMaterialCount: 95,
      rttDrawCalls: 8,
      rttDarkPct: 0.2,
    });
    assert.equal(agg.evaluateGates().gateVerdicts.find((g) => g.gateId === 'PG-10').passed, false);

    agg.setBudgets({
      activeDrawCalls: 380,
      activeMaterialCount: 95,
      rttDrawCalls: 8,
      rttDarkPct: 0,
    });
    assert.equal(agg.evaluateGates().gateVerdicts.find((g) => g.gateId === 'PG-10').passed, true);
  });
});

// 7) crucible400Scoring.ts (12 tests)
describe('crucible400Scoring', () => {
  it('exposes exact Crucible-400 track length, beat ranges, expansion joints, and dock bay pose', () => {
    assert.equal(CRUCIBLE_TOTAL_LENGTH_M, 400.0);
    assert.deepEqual(BEAT_RANGES_M, [
      [0, 85],
      [85, 170],
      [170, 265],
      [265, 345],
      [345, 400],
    ]);
    assert.deepEqual(EXPANSION_JOINT_STATIONS_M, [120, 145]);
    assert.deepEqual(DOCK_BAY_POSE, { x: 96.5, y: 2.1, z: 334.0, yawRad: 0 });
    assert.equal(LATCH_MAX_SPEED_KMH, 4.5);
    assert.equal(LATCH_LAT_TOL_M, 0.28);
    assert.equal(LATCH_YAW_TOL_DEG, 6.0);
  });

  it('projects all 6 centerline anchors to exact beat boundary stations with 0 cross-track error', () => {
    const expectedStations = [0, 85, 170, 265, 345, 400];
    for (let i = 0; i < CRUCIBLE_CENTERLINE_ANCHORS.length; i += 1) {
      const a = CRUCIBLE_CENTERLINE_ANCHORS[i];
      const proj = projectToCrucibleFrenet(a.x, a.z);
      assert.ok(
        Math.abs(proj.stationM - expectedStations[i]) < 1e-6,
        `anchor ${i} station=${proj.stationM} expected=${expectedStations[i]}`,
      );
      assert.ok(Math.abs(proj.crossTrackErrorM) < 1e-9);
      assert.ok(Math.abs(proj.referenceElevationY - a.y) < 1e-9);
    }
  });

  it('computes signed lateral cross-track error in meters along straight Northbound bridge', () => {
    const right = projectToCrucibleFrenet(1.35, 120.0);
    const left = projectToCrucibleFrenet(-0.9, 120.0);
    assert.ok(Math.abs(right.crossTrackErrorM - 1.35) < 1e-9);
    assert.ok(Math.abs(left.crossTrackErrorM - -0.9) < 1e-9);
    assert.equal(right.beatIndex, 1);
  });

  it('records beat split durations cleanly as vehicle advances across Beat 1 -> Beat 3', () => {
    let state = createInitialCrucibleRunState();
    // Step inside Beat 1 (t = 4.0s)
    state = evaluateCrucible400Step(state, {
      x: 0,
      z: 50,
      yawRad: 0,
      speedKmh: 50,
      dtSec: 4.0,
    }).state;
    assert.equal(state.activeBeatIndex, 0);
    assert.equal(state.beatSplitDurationsSec[0], null);

    // Cross into Beat 2 (t = 7.5s)
    state = evaluateCrucible400Step(state, {
      x: 0,
      z: 100,
      yawRad: 0,
      speedKmh: 55,
      dtSec: 3.5,
    }).state;
    assert.equal(state.activeBeatIndex, 1);
    assert.equal(state.beatSplitDurationsSec[0], 7.5);

    // Cross into Beat 3 (t = 13.0s)
    state = evaluateCrucible400Step(state, {
      x: 20,
      z: 190,
      yawRad: 0.8,
      speedKmh: 45,
      dtSec: 5.5,
    }).state;
    assert.equal(state.activeBeatIndex, 2);
    assert.equal(state.beatSplitDurationsSec[1], 5.5);
  });

  it('detects bridge expansion joints at s = 120 m and s = 145 m exactly once per forward pass', () => {
    let state = createInitialCrucibleRunState();
    // Move to s ~ 115 m (z = 114.8)
    let out = evaluateCrucible400Step(state, {
      x: 0,
      z: 114.8,
      yawRad: 0,
      speedKmh: 60,
      dtSec: 1.0,
    });
    assert.deepEqual(out.crossedExpansionJointsM, []);
    state = out.state;

    // Cross s = 120 m (z = 125.0 -> s = 125.2)
    out = evaluateCrucible400Step(state, {
      x: 0,
      z: 125.0,
      yawRad: 0,
      speedKmh: 60,
      dtSec: 0.6,
    });
    assert.deepEqual(out.crossedExpansionJointsM, [120]);
    state = out.state;

    // Stay past 120 m without crossing 145 m (z = 135.0)
    out = evaluateCrucible400Step(state, {
      x: 0,
      z: 135.0,
      yawRad: 0,
      speedKmh: 60,
      dtSec: 0.6,
    });
    assert.deepEqual(out.crossedExpansionJointsM, []);
    state = out.state;

    // Cross s = 145 m (z = 150.0)
    out = evaluateCrucible400Step(state, {
      x: 0,
      z: 150.0,
      yawRad: 0,
      speedKmh: 60,
      dtSec: 0.9,
    });
    assert.deepEqual(out.crossedExpansionJointsM, [145]);
    assert.deepEqual(out.state.triggeredExpansionJointsM, [120, 145]);
  });

  it('transitions reverse dock state machine approaching -> staging_reverse -> aligning_bay -> latched', () => {
    let state = createInitialCrucibleRunState();

    // Forward into yard
    let out = evaluateCrucible400Step(state, {
      x: 90,
      z: 312,
      yawRad: 0.2,
      speedKmh: 18,
      gear: 'D',
      dtSec: 1.0,
    });
    assert.equal(out.state.dockLatchPhase, 'approaching');
    state = out.state;

    // Engage reverse 16 m from dock bay
    out = evaluateCrucible400Step(state, {
      x: 95.0,
      z: 320.0,
      yawRad: 0.1,
      speedKmh: 7.0,
      gear: 'R',
      dtSec: 1.0,
    });
    assert.equal(out.state.dockLatchPhase, 'staging_reverse');
    state = out.state;

    // Within 5 m of bay in reverse
    out = evaluateCrucible400Step(state, {
      x: 96.3,
      z: 330.0,
      yawRad: 0.04,
      speedKmh: 3.5,
      gear: 'R',
      dtSec: 1.0,
    });
    assert.equal(out.state.dockLatchPhase, 'aligning_bay');
    state = out.state;

    // Final dock contact inside tolerances
    out = evaluateCrucible400Step(state, {
      x: 96.62, // +0.12 m <= 0.28 m
      z: 333.85, // -0.15 m <= 0.55 m
      yawRad: (3.5 * Math.PI) / 180, // 3.5 deg <= 6.0 deg
      speedKmh: 2.8, // <= 4.5 km/h
      gear: 'R',
      dtSec: 1.0,
    });
    assert.equal(out.justLatchedDock, true);
    assert.equal(out.state.dockLatchPhase, 'latched');
    assert.equal(out.state.isDockLatched, true);
    assert.equal(out.state.isRunComplete, true);
    assert.ok(out.state.beatSplitDurationsSec[4] !== null);
  });

  it('refuses dock latch when reverse speed exceeds 4.5 km/h', () => {
    const s0 = createInitialCrucibleRunState();
    const out = evaluateCrucible400Step(s0, {
      x: 96.5,
      z: 334.0,
      yawRad: 0,
      speedKmh: 5.2,
      gear: 'R',
      dtSec: 0.5,
    });
    assert.equal(out.state.isDockLatched, false);
  });

  it('refuses dock latch when lateral offset exceeds 0.28 m or yaw exceeds 6.0 deg', () => {
    const s0 = createInitialCrucibleRunState();
    const latFail = evaluateCrucible400Step(s0, {
      x: 96.5 + 0.35,
      z: 334.0,
      yawRad: 0,
      speedKmh: 2.0,
      gear: 'R',
      dtSec: 0.5,
    });
    assert.equal(latFail.state.isDockLatched, false);

    const yawFail = evaluateCrucible400Step(s0, {
      x: 96.5,
      z: 334.0,
      yawRad: (7.2 * Math.PI) / 180,
      speedKmh: 2.0,
      gear: 'R',
      dtSec: 0.5,
    });
    assert.equal(yawFail.state.isDockLatched, false);
  });

  it('refuses dock latch when approaching in forward gear D instead of reverse', () => {
    const s0 = createInitialCrucibleRunState();
    const out = evaluateCrucible400Step(s0, {
      x: 96.5,
      z: 334.0,
      yawRad: 0,
      speedKmh: 1.5,
      gear: 'D',
      dtSec: 0.5,
    });
    assert.equal(out.state.isDockLatched, false);
  });

  it('keeps latched state sticky and justLatchedDock false on subsequent frames', () => {
    const s0 = createInitialCrucibleRunState();
    const first = evaluateCrucible400Step(s0, {
      x: 96.5,
      z: 334.0,
      yawRad: 0,
      speedKmh: 1.0,
      isReverse: true,
      dtSec: 0.5,
    });
    assert.equal(first.justLatchedDock, true);

    const second = evaluateCrucible400Step(first.state, {
      x: 96.5,
      z: 334.0,
      yawRad: 0,
      speedKmh: 0,
      gear: 'P',
      dtSec: 0.5,
    });
    assert.equal(second.justLatchedDock, false);
    assert.equal(second.state.isDockLatched, true);
  });

  it('resolves KeyR to active beat checkpoint pose while preserving earlier beat splits (PG-09)', () => {
    let state = createInitialCrucibleRunState();
    state = evaluateCrucible400Step(state, {
      x: 0,
      z: 100,
      yawRad: 0,
      speedKmh: 50,
      dtSec: 6.0,
    }).state;
    state = evaluateCrucible400Step(state, {
      x: 30,
      z: 200,
      yawRad: 0.7,
      speedKmh: 45,
      dtSec: 5.0,
    }).state;
    assert.equal(state.activeBeatIndex, 2);

    const reset = resolveCrucibleResetPose(state, { code: 'KeyR', shiftKey: false });
    assert.equal(reset.mode, 'beat_checkpoint');
    assert.equal(reset.targetBeatIndex, 2);
    assert.equal(reset.stationM, 170);
    assert.equal(reset.pose.x, 0);
    assert.equal(reset.pose.y, 6.1);
    assert.equal(reset.pose.z, 169.8);
    assert.equal(reset.nextState.beatSplitDurationsSec[0], 6.0);
    assert.equal(reset.nextState.beatSplitDurationsSec[1], 5.0);
    assert.equal(reset.nextState.beatSplitDurationsSec[2], null);
    assert.equal(reset.nextState.resetCount, 1);
  });

  it('resolves Shift+KeyR to full-start origin pose (0, 0, 0) and clears all splits (PG-09)', () => {
    let state = createInitialCrucibleRunState();
    state = evaluateCrucible400Step(state, {
      x: 60,
      z: 230,
      yawRad: 0.4,
      speedKmh: 40,
      dtSec: 12.0,
    }).state;

    const reset = resolveCrucibleResetPose(state, { code: 'KeyR', shiftKey: true });
    assert.equal(reset.mode, 'full_start');
    assert.equal(reset.targetBeatIndex, 0);
    assert.equal(reset.stationM, 0);
    assert.deepEqual(reset.pose, { x: 0, y: 0, z: 0, yawRad: 0 });
    assert.deepEqual(reset.nextState.beatSplitDurationsSec, [null, null, null, null, null]);
    assert.deepEqual(reset.nextState.triggeredExpansionJointsM, []);
    assert.equal(reset.nextState.resetCount, 1);
  });
});
