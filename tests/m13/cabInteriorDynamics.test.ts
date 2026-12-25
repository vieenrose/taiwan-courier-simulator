// FILE: tests/m13/cabInteriorDynamics.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  CHARM_MAX_ANGLE_RAD,
  CHARM_MAX_ANGULAR_VEL_RAD_S,
  CHARM_MAX_ENERGY_JOULES,
  CHARM_MAX_SUBSTEPS_PER_TICK,
  computeCabMirrorCameraFrustums,
  createInitialCharmPendulumState,
  solveCabControlsPose,
  stepCharmPendulum,
} from '../../src/courier/m13/cabInteriorDynamics.js';
import { HERO_CAB_PIVOT_TABLE } from '../../src/courier/m13/m13AssetContracts.js';

describe('cabInteriorDynamics', () => {
  it('initializes 平安符 charm pendulum cleanly at rest', () => {
    const s = createInitialCharmPendulumState();
    assert.equal(s.pitchRad, 0);
    assert.equal(s.rollRad, 0);
    assert.equal(s.pitchVelRadS, 0);
    assert.equal(s.rollVelRadS, 0);
    assert.equal(s.mechanicalEnergyJ, 0);
  });

  it('swings charm forward under braking (+G), rearward under accel (-G), and laterally in turns', () => {
    let braking = createInitialCharmPendulumState();
    let accel = createInitialCharmPendulumState();
    let cornering = createInitialCharmPendulumState();

    for (let i = 0; i < 15; i++) {
      braking = stepCharmPendulum(braking, { dtSeconds: 1 / 60, longitudinalG: 0.7, lateralG: 0 });
      accel = stepCharmPendulum(accel, { dtSeconds: 1 / 60, longitudinalG: -0.5, lateralG: 0 });
      cornering = stepCharmPendulum(cornering, {
        dtSeconds: 1 / 60,
        longitudinalG: 0,
        lateralG: 0.6,
      });
    }

    assert.ok(braking.pitchRad > 0.12);
    assert.ok(accel.pitchRad < -0.08);
    assert.ok(cornering.rollRad > 0.1);
  });

  it('excites bounded 2-axis charm motion from road bump vertical impulses', () => {
    let state = createInitialCharmPendulumState();
    state = stepCharmPendulum(state, {
      dtSeconds: 1 / 60,
      longitudinalG: 0,
      lateralG: 0,
      verticalBumpImpulseMps: 1.4,
    });
    state = stepCharmPendulum(state, {
      dtSeconds: 1 / 60,
      longitudinalG: 0,
      lateralG: 0,
    });

    assert.ok(Math.abs(state.pitchRad) > 1e-4);
    assert.ok(Math.abs(state.rollRad) > 1e-4);
    assert.ok(state.mechanicalEnergyJ > 0 && state.mechanicalEnergyJ <= CHARM_MAX_ENERGY_JOULES);
  });

  it('remains strictly bounded, finite, and energy-clamped across 10,500 chaotic driving ticks', () => {
    let state = createInitialCharmPendulumState();
    for (let step = 0; step < 10_500; step++) {
      const longG = Math.sin(step * 0.17) * 1.9 + (step % 97 === 0 ? 3.5 : 0);
      const latG = Math.cos(step * 0.11) * 1.6;
      const bump = step % 53 === 0 ? 1.8 : 0;

      state = stepCharmPendulum(state, {
        dtSeconds: 1 / 60,
        longitudinalG: longG,
        lateralG: latG,
        verticalBumpImpulseMps: bump,
      });

      assert.ok(Number.isFinite(state.pitchRad));
      assert.ok(Number.isFinite(state.rollRad));
      assert.ok(Number.isFinite(state.pitchVelRadS));
      assert.ok(Number.isFinite(state.rollVelRadS));
      assert.ok(Number.isFinite(state.mechanicalEnergyJ));
      assert.ok(Math.abs(state.pitchRad) <= CHARM_MAX_ANGLE_RAD + 1e-9);
      assert.ok(Math.abs(state.rollRad) <= CHARM_MAX_ANGLE_RAD + 1e-9);
      assert.ok(Math.abs(state.pitchVelRadS) <= CHARM_MAX_ANGULAR_VEL_RAD_S + 1e-9);
      assert.ok(Math.abs(state.rollVelRadS) <= CHARM_MAX_ANGULAR_VEL_RAD_S + 1e-9);
      assert.ok(state.mechanicalEnergyJ <= CHARM_MAX_ENERGY_JOULES + 1e-9);
    }
  });

  it('damps smoothly back to vertical equilibrium (< 1e-3 rad) once vehicle settles at 0 G', () => {
    let state = createInitialCharmPendulumState();
    for (let i = 0; i < 30; i++) {
      state = stepCharmPendulum(state, {
        dtSeconds: 1 / 60,
        longitudinalG: 0.9,
        lateralG: -0.7,
      });
    }
    assert.ok(Math.abs(state.pitchRad) > 0.25);

    for (let i = 0; i < 360; i++) {
      state = stepCharmPendulum(state, {
        dtSeconds: 1 / 60,
        longitudinalG: 0,
        lateralG: 0,
      });
    }
    assert.ok(Math.abs(state.pitchRad) < 1e-3);
    assert.ok(Math.abs(state.rollRad) < 1e-3);
    assert.ok(state.mechanicalEnergyJ < 1e-6);
  });

  it('executes deterministic fixed-dt sub-stepping and caps substeps on huge tab-hitch dt spikes', () => {
    let s1 = createInitialCharmPendulumState();
    let s2 = createInitialCharmPendulumState();
    for (let i = 0; i < 40; i++) {
      const inp = { dtSeconds: 0.0166, longitudinalG: 0.4, lateralG: -0.25 };
      s1 = stepCharmPendulum(s1, inp);
      s2 = stepCharmPendulum(s2, inp);
    }
    assert.deepEqual(s1, s2);

    const hitch = stepCharmPendulum(s1, {
      dtSeconds: 4.5,
      longitudinalG: 1.2,
      lateralG: 0.8,
    });
    assert.equal(hitch.substepsExecuted, CHARM_MAX_SUBSTEPS_PER_TICK);
    assert.ok(Number.isFinite(hitch.pitchRad));
  });

  it('survives NaN, +/-Infinity, and negative dtSeconds inputs without poisoning state', () => {
    const poisonedPrev = {
      pitchRad: Number.NaN,
      rollRad: Number.POSITIVE_INFINITY,
      pitchVelRadS: Number.NEGATIVE_INFINITY,
      rollVelRadS: Number.NaN,
      accumulatorS: Number.NaN,
      mechanicalEnergyJ: Number.NaN,
      substepsExecuted: 0,
    };

    const recovered = stepCharmPendulum(poisonedPrev, {
      dtSeconds: 1 / 60,
      longitudinalG: Number.NaN,
      lateralG: Number.POSITIVE_INFINITY,
      verticalBumpImpulseMps: Number.NEGATIVE_INFINITY,
    });

    assert.ok(Number.isFinite(recovered.pitchRad));
    assert.ok(Number.isFinite(recovered.rollRad));
    assert.ok(Number.isFinite(recovered.pitchVelRadS));
    assert.ok(Number.isFinite(recovered.rollVelRadS));
    assert.ok(Number.isFinite(recovered.mechanicalEnergyJ));

    const negDt = stepCharmPendulum(recovered, {
      dtSeconds: -0.05,
      longitudinalG: 0.5,
      lateralG: 0.5,
    });
    assert.equal(negDt.substepsExecuted, 0);
    assert.ok(Number.isFinite(negDt.pitchRad));
  });

  it('solves sw_stalk_turn poses across all 5 detents and high-beam flash pull', () => {
    const leftFull = solveCabControlsPose({
      turnStalk: 'left_full',
      highBeamFlashPull: true,
      wiperStalk: 'off',
      exhaustBrakeStalk: 'off',
      ignitionKey: 'on',
      hazardActive: false,
      acFanStep: 1,
      acTempNormalized: 0.2,
    });
    const rightTap = solveCabControlsPose({
      turnStalk: 'right_lane_tap',
      wiperStalk: 'off',
      exhaustBrakeStalk: 'off',
      ignitionKey: 'on',
      hazardActive: false,
      acFanStep: 1,
      acTempNormalized: 0.2,
    });

    assert.equal(leftFull.sw_stalk_turn.primaryAngleDeg, -24);
    assert.equal(leftFull.sw_stalk_turn.pullAngleDeg, 10);
    assert.equal(rightTap.sw_stalk_turn.primaryAngleDeg, 11);
    assert.equal(rightTap.sw_stalk_turn.pullAngleDeg, 0);
  });

  it('solves sw_stalk_wiper poses across mist/off/intermittent/low/high and washer spray pull', () => {
    const mist = solveCabControlsPose({
      turnStalk: 'neutral',
      wiperStalk: 'mist',
      washerSprayPull: true,
      exhaustBrakeStalk: 'off',
      ignitionKey: 'on',
      hazardActive: false,
      acFanStep: 2,
      acTempNormalized: 0.0,
    });
    const high = solveCabControlsPose({
      turnStalk: 'neutral',
      wiperStalk: 'high',
      exhaustBrakeStalk: 'off',
      ignitionKey: 'on',
      hazardActive: false,
      acFanStep: 2,
      acTempNormalized: 0.0,
    });

    assert.equal(mist.sw_stalk_wiper.primaryAngleDeg, -12);
    assert.equal(mist.sw_stalk_wiper.pullAngleDeg, 9);
    assert.equal(high.sw_stalk_wiper.primaryAngleDeg, 35);
  });

  it('solves 2-stage commercial sw_stalk_exhaust retarder angles monotonically', () => {
    const mk = (stage: 'off' | 'stage1_exhaust' | 'stage2_retarder') =>
      solveCabControlsPose({
        turnStalk: 'neutral',
        wiperStalk: 'off',
        exhaustBrakeStalk: stage,
        ignitionKey: 'on',
        hazardActive: false,
        acFanStep: 0,
        acTempNormalized: 0.5,
      }).sw_stalk_exhaust.primaryAngleDeg;

    assert.equal(mk('off'), 0);
    assert.equal(mk('stage1_exhaust'), 16);
    assert.equal(mk('stage2_retarder'), 30);
  });

  it('solves ignition rotary, hazard travel, A/C rotaries, steering lock, and pedal strokes', () => {
    const pose = solveCabControlsPose({
      turnStalk: 'neutral',
      wiperStalk: 'intermittent',
      exhaustBrakeStalk: 'stage1_exhaust',
      ignitionKey: 'start',
      hazardActive: true,
      acFanStep: 4,
      acTempNormalized: 1.0,
      steeringWheelDeg: -720,
      throttleNormalized: 0.5,
      brakeNormalized: 1.5,
      clutchNormalized: 1.0,
    });

    assert.equal(pose.ignitionRotaryDeg, 88);
    assert.ok(pose.hazardSwitchTravelM > 0.003);
    assert.equal(pose.acFanRotaryDeg, 60);
    assert.equal(pose.acTempRotaryDeg, 110);
    assert.equal(pose.steeringWheelDeg, -540);
    assert.equal(pose.pedalAccelDeg, 13);
    assert.equal(pose.pedalBrakeDeg, 22);
    assert.equal(pose.pedalClutchDeg, 28);
  });

  it('anchors mirror virtual camera origins directly to HERO_CAB_PIVOT_TABLE coordinates', () => {
    const frustums = computeCabMirrorCameraFrustums();
    assert.deepEqual(
      frustums.mirror_L.cameraOriginLocalM,
      HERO_CAB_PIVOT_TABLE.mirror_L.localOriginM,
    );
    assert.deepEqual(
      frustums.mirror_R.cameraOriginLocalM,
      HERO_CAB_PIVOT_TABLE.mirror_R.localOriginM,
    );
    assert.deepEqual(
      frustums.mirror_curb_convex.cameraOriginLocalM,
      HERO_CAB_PIVOT_TABLE.mirror_curb_convex.localOriginM,
    );
  });

  it('aims mirror_L and mirror_R rearward (-Z) with 512:384 aspect ratio and unit vectors', () => {
    const frustums = computeCabMirrorCameraFrustums();

    for (const id of ['mirror_L', 'mirror_R'] as const) {
      const f = frustums[id];
      const len = Math.hypot(
        f.aimDirectionLocal[0],
        f.aimDirectionLocal[1],
        f.aimDirectionLocal[2],
      );
      assert.ok(Math.abs(len - 1.0) < 1e-6);
      assert.ok(
        f.aimDirectionLocal[2] < -0.7,
        `${id} must look rearward (-Z), got ${f.aimDirectionLocal[2]}`,
      );
      assert.ok(Math.abs(f.aspectRatio - 512 / 384) < 1e-6);
      assert.ok(f.verticalFovDeg >= 20 && f.verticalFovDeg <= 26);
    }
  });

  it('aims mirror_curb_convex downward with wide-angle 54 deg FOV and responds to housing/eye adjustments', () => {
    const base = computeCabMirrorCameraFrustums();
    const curb = base.mirror_curb_convex;

    assert.equal(curb.verticalFovDeg, 54.0);
    assert.ok(
      curb.aimDirectionLocal[1] < -0.25,
      'Curb convex mirror must aim downward toward front-right curb',
    );

    const adjusted = computeCabMirrorCameraFrustums([-0.38, 1.39, 0.2], {
      mirror_curb_convex: { pitchDeg: -8, yawDeg: 5 },
    });
    assert.notDeepEqual(adjusted.mirror_curb_convex.aimDirectionLocal, curb.aimDirectionLocal);
    assert.ok(adjusted.mirror_curb_convex.aimDirectionLocal[1] < curb.aimDirectionLocal[1]);
  });
});
