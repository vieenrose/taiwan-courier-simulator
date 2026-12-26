import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  GRAVITY_MPS2,
  KMH_TO_MPS,
  M15_CAB_6DOF_CONSTANTS,
  RAD_TO_DEG,
} from '../../src/courier/m15/m15LivingWorldContracts';
import {
  computeCabMechanicalEnergy,
  createCabSuspension6DofState,
  getCabPitchDeg,
  getCabRollDeg,
  resetCabSuspension6DofState,
  sampleEastTaiwanSurfaceDisplacementM,
  stepCabSuspension6Dof,
  triggerExpansionJointImpulse,
} from '../../src/courier/m15/m15CabSuspension6DofSolver';

describe('M15 CabSuspension6DofSolver — Symplectic 6-DOF, Road Exciters & 出入平安 Pendulum', () => {
  it('initializes at neutral equilibrium with 1.0G vertical load and zero NaNs', () => {
    const state = createCabSuspension6DofState();
    assert.equal(state.wheelbaseM, M15_CAB_6DOF_CONSTANTS.DEFAULT_WHEELBASE_M);
    assert.equal(state.heaveM, 0.0);
    assert.equal(state.pitchRad, 0.0);
    assert.equal(state.rollRad, 0.0);
    assert.equal(state.charmPitchRad, 0.0);
    assert.equal(state.charmRollRad, 0.0);
    assert.equal(state.verticalPeakG, 1.0);
    assert.equal(state.nanCount, 0);
  });

  it('subdivides caller dt up to 0.1s into >= 2 symplectic substeps (each <= 0.05s) stably', () => {
    const state = createCabSuspension6DofState();
    stepCabSuspension6Dof(state, {
      dtSec: 1.0 / 60.0,
      speedMps: 15.0,
      longitudinalAccelMps2: -3.0,
      lateralAccelMps2: 2.0,
      surfaceProfile: 'TOWNSHIP_PATCHED_QILOU',
    });
    assert.equal(state.substepsLastTick, 2);

    for (let i = 0; i < 200; i += 1) {
      stepCabSuspension6Dof(state, {
        dtSec: 0.1,
        speedMps: 18.0,
        longitudinalAccelMps2: i % 2 === 0 ? -4.5 : 2.5,
        lateralAccelMps2: i % 3 === 0 ? 3.0 : -3.0,
        crosswindMps: 16.0,
        surfaceProfile: 'TUNNEL_PORTAL_RUMBLE_STRIP',
      });
      assert.equal(state.substepsLastTick, 2);
      assert.equal(state.nanCount, 0);
      assert.ok(Math.abs(state.heaveM) <= M15_CAB_6DOF_CONSTANTS.HEAVE_LIMIT_M + 1e-6);
    }
  });

  it('safely ignores zero, negative, or NaN dtSec without advancing or producing NaNs', () => {
    const state = createCabSuspension6DofState();
    for (const badDt of [0.0, -0.016, Number.NaN]) {
      stepCabSuspension6Dof(state, {
        dtSec: badDt,
        speedMps: 12.0,
        longitudinalAccelMps2: -4.0,
        lateralAccelMps2: 1.0,
        surfaceProfile: 'HIGHWAY_SMOOTH_ASPHALT',
      });
      assert.equal(state.substepsLastTick, 0);
      assert.equal(state.wheelDistanceM, 0.0);
      assert.equal(state.nanCount, 0);
    }
  });

  it('produces SIM-02 forward braking pitch dive within [+1.8 deg, +4.5 deg] under -4.5 m/s^2 stop', () => {
    const state = createCabSuspension6DofState();
    let maxDiveDeg = 0.0;
    for (let t = 0; t < 60; t += 1) {
      stepCabSuspension6Dof(state, {
        dtSec: 1.0 / 60.0,
        speedMps: 0.0,
        longitudinalAccelMps2: -4.5,
        lateralAccelMps2: 0.0,
        surfaceProfile: 'HIGHWAY_SMOOTH_ASPHALT',
      });
      const deg = getCabPitchDeg(state);
      if (deg > maxDiveDeg) {
        maxDiveDeg = deg;
      }
    }
    const steadyDiveDeg = getCabPitchDeg(state);
    assert.ok(steadyDiveDeg >= 1.8 && steadyDiveDeg <= 4.5);
    assert.ok(maxDiveDeg >= 1.8 && maxDiveDeg <= 4.5);
    assert.ok(state.surgeM > 0.005);
  });

  it('produces negative backward cab squat under positive launch acceleration', () => {
    const state = createCabSuspension6DofState();
    for (let t = 0; t < 45; t += 1) {
      stepCabSuspension6Dof(state, {
        dtSec: 1.0 / 60.0,
        speedMps: 8.0,
        longitudinalAccelMps2: 3.2,
        lateralAccelMps2: 0.0,
        surfaceProfile: 'HIGHWAY_SMOOTH_ASPHALT',
      });
    }
    assert.ok(getCabPitchDeg(state) < -1.5);
    assert.ok(state.surgeM < -0.005);
  });

  it('clamps all 6-DOF displacements strictly within hard physical bump-stop limits', () => {
    const state = createCabSuspension6DofState();
    triggerExpansionJointImpulse(state, 0.065);
    for (let t = 0; t < 120; t += 1) {
      stepCabSuspension6Dof(state, {
        dtSec: 1.0 / 60.0,
        speedMps: 25.0,
        longitudinalAccelMps2: -12.0,
        lateralAccelMps2: 12.0,
        crosswindMps: 45.0,
        surfaceProfile: 'DEPOT_SPEED_HUMP',
      });
      assert.ok(Math.abs(state.heaveM) <= M15_CAB_6DOF_CONSTANTS.HEAVE_LIMIT_M + 1e-6);
      assert.ok(Math.abs(getCabPitchDeg(state)) <= M15_CAB_6DOF_CONSTANTS.PITCH_LIMIT_DEG + 1e-4);
      assert.ok(Math.abs(getCabRollDeg(state)) <= M15_CAB_6DOF_CONSTANTS.ROLL_LIMIT_DEG + 1e-4);
      assert.ok(Math.abs(state.surgeM) <= M15_CAB_6DOF_CONSTANTS.SURGE_LIMIT_M + 1e-6);
      assert.ok(Math.abs(state.swayM) <= M15_CAB_6DOF_CONSTANTS.SWAY_LIMIT_M + 1e-6);
    }
  });

  it('produces SIM-02 coastal cornering roll within [+2.0 deg, +5.2 deg] at 0.28g lateral load', () => {
    const state = createCabSuspension6DofState();
    let peakRollDeg = 0.0;
    for (let t = 0; t < 60; t += 1) {
      stepCabSuspension6Dof(state, {
        dtSec: 1.0 / 60.0,
        speedMps: 0.0,
        longitudinalAccelMps2: 0.0,
        lateralAccelMps2: 0.28 * GRAVITY_MPS2,
        surfaceProfile: 'HIGHWAY_SMOOTH_ASPHALT',
      });
      peakRollDeg = Math.max(peakRollDeg, getCabRollDeg(state));
    }
    const steadyRollDeg = getCabRollDeg(state);
    assert.ok(steadyRollDeg >= 2.0 && steadyRollDeg <= 5.2);
    assert.ok(peakRollDeg >= 2.0 && peakRollDeg <= 5.2);
    assert.ok(state.swayM > 0.005);
  });

  it('applies directional typhoon crosswind roll torque and sway on straight coastal segments', () => {
    const eastWind = createCabSuspension6DofState();
    const westWind = createCabSuspension6DofState();
    for (let t = 0; t < 45; t += 1) {
      stepCabSuspension6Dof(eastWind, {
        dtSec: 1.0 / 60.0,
        speedMps: 16.0,
        longitudinalAccelMps2: 0.0,
        lateralAccelMps2: 0.0,
        crosswindMps: 22.0,
        surfaceProfile: 'HIGHWAY_SMOOTH_ASPHALT',
      });
      stepCabSuspension6Dof(westWind, {
        dtSec: 1.0 / 60.0,
        speedMps: 16.0,
        longitudinalAccelMps2: 0.0,
        lateralAccelMps2: 0.0,
        crosswindMps: -22.0,
        surfaceProfile: 'HIGHWAY_SMOOTH_ASPHALT',
      });
    }
    assert.ok(getCabRollDeg(eastWind) > 2.2);
    assert.ok(getCabRollDeg(westWind) < -2.2);
  });

  it('decays cab mechanical energy to < 5% within 1.4s settle after combined brake + corner release', () => {
    const state = createCabSuspension6DofState();
    for (let t = 0; t < 35; t += 1) {
      stepCabSuspension6Dof(state, {
        dtSec: 1.0 / 60.0,
        speedMps: 0.0,
        longitudinalAccelMps2: -4.5,
        lateralAccelMps2: 0.28 * GRAVITY_MPS2,
        surfaceProfile: 'HIGHWAY_SMOOTH_ASPHALT',
      });
    }
    const excitedEnergy = computeCabMechanicalEnergy(state);
    assert.ok(excitedEnergy > 0.01);

    // Settle for 1.4s (84 ticks @ 60 Hz)
    for (let t = 0; t < 84; t += 1) {
      stepCabSuspension6Dof(state, {
        dtSec: 1.0 / 60.0,
        speedMps: 0.0,
        longitudinalAccelMps2: 0.0,
        lateralAccelMps2: 0.0,
        surfaceProfile: 'HIGHWAY_SMOOTH_ASPHALT',
      });
    }
    const residualEnergy = computeCabMechanicalEnergy(state);
    assert.ok(
      residualEnergy < 0.05 * excitedEnergy,
      `Expected <5% residual energy, got ${(residualEnergy / excitedEnergy) * 100}%`,
    );
  });

  it('differentiates smooth highway asphalt from rough patched township qilou excitation', () => {
    const smooth = createCabSuspension6DofState();
    const qilou = createCabSuspension6DofState();
    let smoothRmsAcc = 0.0;
    let qilouRmsAcc = 0.0;

    for (let t = 0; t < 180; t += 1) {
      stepCabSuspension6Dof(smooth, {
        dtSec: 1.0 / 60.0,
        speedMps: 50.0 * KMH_TO_MPS,
        longitudinalAccelMps2: 0.0,
        lateralAccelMps2: 0.0,
        surfaceProfile: 'HIGHWAY_SMOOTH_ASPHALT',
      });
      stepCabSuspension6Dof(qilou, {
        dtSec: 1.0 / 60.0,
        speedMps: 50.0 * KMH_TO_MPS,
        longitudinalAccelMps2: 0.0,
        lateralAccelMps2: 0.0,
        surfaceProfile: 'TOWNSHIP_PATCHED_QILOU',
      });
      smoothRmsAcc += smooth.surfaceExcitationRmsMps;
      qilouRmsAcc += qilou.surfaceExcitationRmsMps;
    }
    assert.ok(qilouRmsAcc > smoothRmsAcc * 5.0);
  });

  it('separates dual-axle bridge expansion-joint impulses by wheelbaseM / speedMps', () => {
    const wheelbaseM = 2.85;
    const speedMps = 14.25; // expected axle delay = 2.85 / 14.25 = 0.200s
    const expectedDelaySec = wheelbaseM / speedMps;

    const state = createCabSuspension6DofState(wheelbaseM);
    // Start away from periodic 24m seam so only the triggered +35mm joint fires
    state.wheelDistanceM = 10.0;
    triggerExpansionJointImpulse(state, 0.035);

    const dt = 0.002;
    let minTiltTimeSec = -1.0;
    let minTiltVal = 0.0;
    let maxTiltTimeSec = -1.0;
    let maxTiltVal = 0.0;

    for (let step = 1; step <= 200; step += 1) {
      stepCabSuspension6Dof(state, {
        dtSec: dt,
        speedMps,
        longitudinalAccelMps2: 0.0,
        lateralAccelMps2: 0.0,
        surfaceProfile: 'HIGHWAY_SMOOTH_ASPHALT',
      });
      const tSec = step * dt;
      // Front axle climb tilts road negative; rear axle climb tilts road positive
      if (state.prevRoadTiltRad < minTiltVal) {
        minTiltVal = state.prevRoadTiltRad;
        minTiltTimeSec = tSec;
      }
      if (state.prevRoadTiltRad > maxTiltVal) {
        maxTiltVal = state.prevRoadTiltRad;
        maxTiltTimeSec = tSec;
      }
    }

    assert.ok(minTiltVal < -0.008);
    assert.ok(maxTiltVal > 0.008);
    const measuredDelaySec = maxTiltTimeSec - minTiltTimeSec;
    assert.ok(
      Math.abs(measuredDelaySec - expectedDelaySec) <= 0.015,
      `Expected dual-axle delay ${expectedDelaySec}s, got ${measuredDelaySec}s`,
    );
  });

  it('excites cab heave at 8.5 Hz when traversing TUNNEL_PORTAL_RUMBLE_STRIP at 60 km/h', () => {
    const state = createCabSuspension6DofState();
    const speed60KmhMps = 60.0 * KMH_TO_MPS;
    const dt = 1.0 / 240.0;

    // 1.0s warmup so transient settles into steady-state 8.5 Hz periodic oscillation
    for (let i = 0; i < 240; i += 1) {
      stepCabSuspension6Dof(state, {
        dtSec: dt,
        speedMps: speed60KmhMps,
        longitudinalAccelMps2: 0.0,
        lateralAccelMps2: 0.0,
        surfaceProfile: 'TUNNEL_PORTAL_RUMBLE_STRIP',
      });
    }

    let upwardZeroCrossings = 0;
    let prevVel = state.jounceVelMps;
    const measureDurationSec = 2.0;
    const totalSteps = Math.round(measureDurationSec / dt);

    for (let i = 0; i < totalSteps; i += 1) {
      stepCabSuspension6Dof(state, {
        dtSec: dt,
        speedMps: speed60KmhMps,
        longitudinalAccelMps2: 0.0,
        lateralAccelMps2: 0.0,
        surfaceProfile: 'TUNNEL_PORTAL_RUMBLE_STRIP',
      });
      if (prevVel <= 0.0 && state.jounceVelMps > 0.0) {
        upwardZeroCrossings += 1;
      }
      prevVel = state.jounceVelMps;
    }

    const measuredHz = upwardZeroCrossings / measureDurationSec;
    assert.ok(
      Math.abs(measuredHz - 8.5) <= 0.55,
      `Expected ~8.5 Hz rumble frequency, got ${measuredHz} Hz`,
    );
  });

  it('generates periodic 6.0m seam dips on HARBOR_CONCRETE_SLAB_SEAM', () => {
    const atSeam = sampleEastTaiwanSurfaceDisplacementM('HARBOR_CONCRETE_SLAB_SEAM', 12.0);
    const midSlab = sampleEastTaiwanSurfaceDisplacementM('HARBOR_CONCRETE_SLAB_SEAM', 15.0);
    assert.ok(atSeam < -0.009);
    assert.ok(Math.abs(midSlab) > 0.001 && midSlab > atSeam);
  });

  it('keeps DEPOT_SPEED_HUMP peak vertical G < 1.65G at crawl speed and spikes > 1.65G when hit fast', () => {
    const crawl = createCabSuspension6DofState();
    crawl.wheelDistanceM = 31.2;
    let maxCrawlG = 1.0;
    for (let i = 0; i < 120; i += 1) {
      stepCabSuspension6Dof(crawl, {
        dtSec: 1.0 / 60.0,
        speedMps: 8.0 * KMH_TO_MPS,
        longitudinalAccelMps2: 0.0,
        lateralAccelMps2: 0.0,
        surfaceProfile: 'DEPOT_SPEED_HUMP',
      });
      maxCrawlG = Math.max(maxCrawlG, crawl.verticalPeakG);
    }

    const fast = createCabSuspension6DofState();
    fast.wheelDistanceM = 31.2;
    let maxFastG = 1.0;
    for (let i = 0; i < 60; i += 1) {
      stepCabSuspension6Dof(fast, {
        dtSec: 1.0 / 120.0,
        speedMps: 45.0 * KMH_TO_MPS,
        longitudinalAccelMps2: 0.0,
        lateralAccelMps2: 0.0,
        surfaceProfile: 'DEPOT_SPEED_HUMP',
      });
      maxFastG = Math.max(maxFastG, fast.verticalPeakG);
    }

    assert.ok(maxCrawlG < 1.65, `Expected crawl hump G < 1.65, got ${maxCrawlG}`);
    assert.ok(maxFastG > 1.65, `Expected fast hump G > 1.65, got ${maxFastG}`);
  });

  it('exhibits SIM-02 出入平安 charm secondary pendulum phase lag within [80, 180] ms under braking dive', () => {
    const state = createCabSuspension6DofState();
    const dt = 0.002; // 2 ms resolution
    let cabPeakTimeMs = 0.0;
    let cabPeakRad = 0.0;
    let charmPeakTimeMs = 0.0;
    let charmPeakRad = 0.0;

    for (let step = 1; step <= 350; step += 1) {
      stepCabSuspension6Dof(state, {
        dtSec: dt,
        speedMps: 0.0,
        longitudinalAccelMps2: -4.5,
        lateralAccelMps2: 0.0,
        surfaceProfile: 'HIGHWAY_SMOOTH_ASPHALT',
      });
      const tMs = step * dt * 1000.0;
      if (state.pitchRad > cabPeakRad) {
        cabPeakRad = state.pitchRad;
        cabPeakTimeMs = tMs;
      }
      if (state.charmPitchRad > charmPeakRad) {
        charmPeakRad = state.charmPitchRad;
        charmPeakTimeMs = tMs;
      }
    }

    const lagMs = charmPeakTimeMs - cabPeakTimeMs;
    assert.ok(charmPeakRad * RAD_TO_DEG > 12.0);
    assert.ok(
      lagMs >= 80.0 && lagMs <= 180.0,
      `Expected charm secondary phase lag in [80, 180] ms, got ${lagMs} ms (cab=${cabPeakTimeMs}ms, charm=${charmPeakTimeMs}ms)`,
    );
  });

  it('oscillates and damps 出入平安 lateral roll pendulum under coastal cornering release', () => {
    const state = createCabSuspension6DofState();
    for (let t = 0; t < 30; t += 1) {
      stepCabSuspension6Dof(state, {
        dtSec: 1.0 / 60.0,
        speedMps: 0.0,
        longitudinalAccelMps2: 0.0,
        lateralAccelMps2: 0.28 * GRAVITY_MPS2,
        surfaceProfile: 'HIGHWAY_SMOOTH_ASPHALT',
      });
    }
    const initialCharmRoll = Math.abs(state.charmRollRad);
    assert.ok(initialCharmRoll > 0.12);

    let crossedNegative = false;
    for (let t = 0; t < 180; t += 1) {
      stepCabSuspension6Dof(state, {
        dtSec: 1.0 / 60.0,
        speedMps: 0.0,
        longitudinalAccelMps2: 0.0,
        lateralAccelMps2: 0.0,
        surfaceProfile: 'HIGHWAY_SMOOTH_ASPHALT',
      });
      if (state.charmRollRad < -0.02) {
        crossedNegative = true;
      }
    }
    assert.equal(crossedNegative, true);
    assert.ok(Math.abs(state.charmRollRad) < initialCharmRoll * 0.25);
  });

  it('resets all 6-DOF, road distance, and pendulum states cleanly to zero', () => {
    const state = createCabSuspension6DofState();
    triggerExpansionJointImpulse(state, 0.04);
    for (let i = 0; i < 20; i += 1) {
      stepCabSuspension6Dof(state, {
        dtSec: 1.0 / 60.0,
        speedMps: 15.0,
        longitudinalAccelMps2: -3.5,
        lateralAccelMps2: 2.2,
        surfaceProfile: 'BRIDGE_EXPANSION_JOINT',
      });
    }
    resetCabSuspension6DofState(state);
    assert.equal(state.heaveM, 0.0);
    assert.equal(state.pitchRad, 0.0);
    assert.equal(state.rollRad, 0.0);
    assert.equal(state.charmPitchRad, 0.0);
    assert.equal(state.wheelDistanceM, 0.0);
    assert.equal(state.verticalPeakG, 1.0);
  });

  it('replays deterministically bit-for-bit across identical multi-profile driving sequences', () => {
    const runSequence = (): number[] => {
      const s = createCabSuspension6DofState();
      const profiles = [
        'HIGHWAY_SMOOTH_ASPHALT',
        'BRIDGE_EXPANSION_JOINT',
        'TUNNEL_PORTAL_RUMBLE_STRIP',
        'TOWNSHIP_PATCHED_QILOU',
      ] as const;
      for (let i = 0; i < 120; i += 1) {
        stepCabSuspension6Dof(s, {
          dtSec: 1.0 / 60.0,
          speedMps: 14.0,
          longitudinalAccelMps2: Math.sin(i * 0.1) * 3.0,
          lateralAccelMps2: Math.cos(i * 0.08) * 2.0,
          surfaceProfile: profiles[Math.floor(i / 30)],
        });
      }
      return [s.heaveM, s.pitchRad, s.rollRad, s.charmPitchRad, s.charmRollRad];
    };
    assert.deepEqual(runSequence(), runSequence());
  });

  it('sanitizes non-finite acceleration and speed inputs without NaN contamination', () => {
    const state = createCabSuspension6DofState();
    stepCabSuspension6Dof(state, {
      dtSec: 1.0 / 60.0,
      speedMps: Number.NaN,
      longitudinalAccelMps2: Number.POSITIVE_INFINITY,
      lateralAccelMps2: Number.NEGATIVE_INFINITY,
      crosswindMps: Number.NaN,
      surfaceProfile: 'HIGHWAY_SMOOTH_ASPHALT',
    });
    assert.equal(state.nanCount, 0);
    assert.equal(Number.isFinite(state.heaveM), true);
    assert.equal(Number.isFinite(state.pitchRad), true);
    assert.equal(Number.isFinite(state.charmPitchRad), true);
  });
});
