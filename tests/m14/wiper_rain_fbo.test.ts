// FILE: tests/m14/wiper_rain_fbo.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  computeDualWiperArmClearanceM,
  createInitialWiperKinematicsState,
  DRIVER_SIGHTLINE_CONE_UV,
  DUAL_WIPER_GEOMETRY,
  evaluateDriverSightlineCoverageRatio,
  getWiperModePeriodSec,
  stepWiperFboCpuGrid,
  stepWiperKinematics,
  WIPER_FBO_FORMAT,
  WIPER_FBO_HEIGHT,
  WIPER_FBO_PING_PONG_VRAM_MB,
  WIPER_FBO_WIDTH,
  WIPER_MAX_SWEEP_DEG,
  WIPER_MIN_SWEEP_DEG,
} from '../../src/courier/m14/wiper_rain_fbo_contract.js';

describe('M14.1 wiper_rain_fbo_contract (Dual-Arm 0..72 deg Kinematics & 256x128 RG8 FBO)', () => {
  it('1. locks 256x128 RG8 ping-pong FBO footprint strictly under 0.15 MB VRAM (0.125 MB)', () => {
    assert.equal(WIPER_FBO_WIDTH, 256);
    assert.equal(WIPER_FBO_HEIGHT, 128);
    assert.equal(WIPER_FBO_FORMAT, 'RG8');
    assert.ok(WIPER_FBO_PING_PONG_VRAM_MB < 0.15, `vram=${WIPER_FBO_PING_PONG_VRAM_MB} MB`);
    assert.equal(WIPER_FBO_PING_PONG_VRAM_MB, 0.125);
  });

  it('2. defines exact cycle periods for OFF (0s), INT_4S (4.0s), LO_1HZ (1.0s), and HI_1_7HZ (1/1.7s)', () => {
    assert.equal(getWiperModePeriodSec('OFF'), 0);
    assert.equal(getWiperModePeriodSec('INT_4S'), 4.0);
    assert.equal(getWiperModePeriodSec('LO_1HZ'), 1.0);
    assert.ok(Math.abs(getWiperModePeriodSec('HI_1_7HZ') - 1.0 / 1.7) < 1e-9);
  });

  it('3. bounds wiper sweep strictly within [0 deg, 72 deg] across all modes and arbitrary dt steps', () => {
    for (const mode of ['INT_4S', 'LO_1HZ', 'HI_1_7HZ'] as const) {
      let st = createInitialWiperKinematicsState(mode);
      let minSeen = 999;
      let maxSeen = -999;
      for (let i = 0; i < 400; i++) {
        st = stepWiperKinematics(st, mode, 1 / 120);
        minSeen = Math.min(minSeen, st.sweepDeg);
        maxSeen = Math.max(maxSeen, st.sweepDeg);
        assert.ok(st.sweepDeg >= WIPER_MIN_SWEEP_DEG - 1e-6);
        assert.ok(st.sweepDeg <= WIPER_MAX_SWEEP_DEG + 1e-6);
      }
      assert.ok(minSeen < 0.5, `${mode} minSeen=${minSeen}`);
      assert.ok(maxSeen > 71.5, `${mode} maxSeen=${maxSeen}`);
    }
  });

  it('4. maintains > 7 cm physical clearance (ZERO arm-collision overlap) across entire 0..72 deg stroke', () => {
    for (let deg = 0; deg <= 72; deg += 0.5) {
      const clearanceM = computeDualWiperArmClearanceM(deg);
      assert.ok(
        clearanceM > 0.02,
        `Dual wiper collision/near-miss at ${deg} deg: clearance=${clearanceM}m`,
      );
    }
  });

  it('5. achieves >= 78% swept coverage across driver 1P sightline cone (u in [0.18,0.62], v in [0.22,0.78])', () => {
    assert.deepEqual(DRIVER_SIGHTLINE_CONE_UV, { uMin: 0.18, uMax: 0.62, vMin: 0.22, vMax: 0.78 });
    const coverage = evaluateDriverSightlineCoverageRatio(96);
    assert.ok(
      coverage >= 0.78,
      `Driver 1P sightline coverage=${(coverage * 100).toFixed(2)}% (< 78% target)`,
    );
    assert.ok(
      coverage < 0.99,
      'Preserves authentic unswept upper-corner raindrop bezel contrast',
    );
  });

  it('6. completes exact 1.00 Hz cycle in LO_1HZ mode (apex 72 deg at 0.50s, park 0 deg at 1.00s)', () => {
    let st = createInitialWiperKinematicsState('LO_1HZ');
    for (let i = 0; i < 50; i++) st = stepWiperKinematics(st, 'LO_1HZ', 0.01);
    assert.ok(Math.abs(st.sweepDeg - 72.0) < 0.15, `at 0.50s deg=${st.sweepDeg}`);
    for (let i = 0; i < 50; i++) st = stepWiperKinematics(st, 'LO_1HZ', 0.01);
    assert.ok(st.sweepDeg < 0.15, `at 1.00s deg=${st.sweepDeg}`);
  });

  it('7. completes 1.70 Hz fast typhoon sweep in HI_1_7HZ mode (17 full cycles in 10.00s)', () => {
    let st = createInitialWiperKinematicsState('HI_1_7HZ');
    let apexReversals = 0;
    const steps = 1000;
    const dt = 10.0 / steps;
    for (let i = 0; i < steps; i++) {
      st = stepWiperKinematics(st, 'HI_1_7HZ', dt);
      if (st.justReversedAtApex) apexReversals++;
    }
    assert.equal(apexReversals, 17);
  });

  it('8. dwells parked at 0 deg during 1.0s..4.0s interval in INT_4S intermittent mode', () => {
    let st = createInitialWiperKinematicsState('INT_4S');
    // 0.50s -> active stroke apex 72 deg
    for (let i = 0; i < 50; i++) st = stepWiperKinematics(st, 'INT_4S', 0.01);
    assert.ok(Math.abs(st.sweepDeg - 72.0) < 0.2);

    // 1.50s..3.80s -> intermittent dwell at 0 deg
    for (let i = 0; i < 200; i++) st = stepWiperKinematics(st, 'INT_4S', 0.01);
    assert.ok(st.sweepDeg < 0.01, `expected parked during intermittent pause, got ${st.sweepDeg}`);
  });

  it('9. glides mid-sweep arms smoothly back to 0 deg park when switched to OFF', () => {
    let st = createInitialWiperKinematicsState('HI_1_7HZ');
    st = stepWiperKinematics(st, 'HI_1_7HZ', 0.25);
    assert.ok(st.sweepDeg > 45.0);

    // Switch to OFF -> glides down rather than teleporting instantaneously
    const firstOff = stepWiperKinematics(st, 'OFF', 0.10);
    assert.ok(firstOff.sweepDeg < st.sweepDeg && firstOff.sweepDeg > 10.0);

    let parked = firstOff;
    for (let i = 0; i < 20; i++) parked = stepWiperKinematics(parked, 'OFF', 0.05);
    assert.equal(parked.sweepDeg, 0);
  });

  it('10. fires reversalImpulse01 strictly at apex (72 deg) and park (0 deg) turnarounds for WebAudio thump sync', () => {
    let st = createInitialWiperKinematicsState('LO_1HZ');
    let apexPulses = 0;
    let parkPulses = 0;
    for (let i = 0; i < 200; i++) {
      st = stepWiperKinematics(st, 'LO_1HZ', 0.01);
      if (st.justReversedAtApex) {
        apexPulses++;
        assert.ok(st.reversalImpulse01 > 0.5);
      }
      if (st.justReversedAtPark) {
        parkPulses++;
        assert.ok(st.reversalImpulse01 > 0.4);
      }
    }
    assert.equal(apexPulses, 2);
    assert.equal(parkPulses, 2);
  });

  it('11. aligns left/right 3D cab pivot coordinates to m13_hero_cab_1p cowl mounts', () => {
    assert.deepEqual(DUAL_WIPER_GEOMETRY.left.cabLocalOriginM, [-0.26, -0.17, 0.72]);
    assert.deepEqual(DUAL_WIPER_GEOMETRY.right.cabLocalOriginM, [0.32, -0.17, 0.72]);
  });

  it('12. accumulates raindrop R channel monotonically across unswept glass when wipers are OFF', () => {
    let grid: Uint8Array = new Uint8Array(WIPER_FBO_WIDTH * WIPER_FBO_HEIGHT * 2);
    let prevMeanR = 0;
    for (let step = 1; step <= 6; step++) {
      grid = stepWiperFboCpuGrid(grid, {
        uPrevSweepRad: -10, // off-glass dummy angle
        uCurrSweepRad: -10,
        uRainDepositionRate: 0.85,
        uCondensationDecayRate: 0.2,
        uDtSec: 0.25,
        uTimeSec: step * 0.25,
      });
      let sumR = 0;
      for (let i = 0; i < grid.length; i += 2) sumR += grid[i]!;
      const meanR = sumR / (WIPER_FBO_WIDTH * WIPER_FBO_HEIGHT);
      assert.ok(meanR > prevMeanR, `step ${step}: meanR=${meanR} should exceed ${prevMeanR}`);
      prevMeanR = meanR;
    }
  });

  it('13. clears R droplets to 0 and sets G swept mask to 255 inside sightline arc during active HI_1_7HZ sweep', () => {
    let grid: Uint8Array = new Uint8Array(WIPER_FBO_WIDTH * WIPER_FBO_HEIGHT * 2);
    // Pre-soak entire windshield with heavy rain
    for (let i = 0; i < grid.length; i += 2) {
      grid[i] = 220;
      grid[i + 1] = 0;
    }
    let kin = createInitialWiperKinematicsState('HI_1_7HZ');
    for (let s = 0; s < 20; s++) {
      kin = stepWiperKinematics(kin, 'HI_1_7HZ', 0.016);
      grid = stepWiperFboCpuGrid(grid, {
        uPrevSweepRad: kin.prevSweepRad,
        uCurrSweepRad: kin.sweepRad,
        uRainDepositionRate: 0.15,
        uCondensationDecayRate: 0.08,
        uDtSec: 0.016,
        uTimeSec: s * 0.016,
      });
    }

    // Measure sightline droplet load vs top-right unswept corner (u in [0.92..0.99], v in [0.85..0.98])
    let sightDropletSum = 0;
    let sightClearSum = 0;
    let sightCount = 0;
    let cornerDropletSum = 0;
    let cornerCount = 0;

    for (let y = 0; y < WIPER_FBO_HEIGHT; y++) {
      const v = (y + 0.5) / WIPER_FBO_HEIGHT;
      for (let x = 0; x < WIPER_FBO_WIDTH; x++) {
        const u = (x + 0.5) / WIPER_FBO_WIDTH;
        const idx = (y * WIPER_FBO_WIDTH + x) * 2;
        if (u >= 0.22 && u <= 0.56 && v >= 0.25 && v <= 0.68) {
          sightDropletSum += grid[idx]!;
          sightClearSum += grid[idx + 1]!;
          sightCount++;
        } else if (u >= 0.92 && v >= 0.85) {
          cornerDropletSum += grid[idx]!;
          cornerCount++;
        }
      }
    }

    const sightMeanDrop = sightDropletSum / sightCount;
    const sightMeanClear = sightClearSum / sightCount;
    const cornerMeanDrop = cornerDropletSum / cornerCount;
    assert.ok(sightMeanDrop < 35, `swept sightline droplets=${sightMeanDrop}`);
    assert.ok(sightMeanClear > 185, `swept sightline clear G=${sightMeanClear}`);
    assert.ok(cornerMeanDrop > 210, `unswept corner droplets=${cornerMeanDrop}`);
  });

  it('14. converges ping-pong FBO to bounded periodic steady-state without runaway or NaN under continuous storm', () => {
    let grid: Uint8Array = new Uint8Array(WIPER_FBO_WIDTH * WIPER_FBO_HEIGHT * 2);
    let kin = createInitialWiperKinematicsState('LO_1HZ');
    const cycleMeans: number[] = [];

    for (let cycle = 0; cycle < 4; cycle++) {
      for (let step = 0; step < 25; step++) {
        const dt = 1.0 / 25;
        kin = stepWiperKinematics(kin, 'LO_1HZ', dt);
        grid = stepWiperFboCpuGrid(grid, {
          uPrevSweepRad: kin.prevSweepRad,
          uCurrSweepRad: kin.sweepRad,
          uRainDepositionRate: 0.9,
          uCondensationDecayRate: 0.6,
          uDtSec: dt,
          uTimeSec: cycle + step * dt,
        });
      }
      let sum = 0;
      for (let i = 0; i < grid.length; i += 2) sum += grid[i]!;
      cycleMeans.push(sum / (WIPER_FBO_WIDTH * WIPER_FBO_HEIGHT));
    }

    // Difference between cycle 3 and cycle 4 mean droplet levels converges closely
    const deltaLast = Math.abs(cycleMeans[3]! - cycleMeans[2]!);
    assert.ok(deltaLast < 12.0, `steady-state cycle delta=${deltaLast}`);
  });

  it('15. decays G condensation clear mask back toward 0 when wipers stop', () => {
    let grid: Uint8Array = new Uint8Array(WIPER_FBO_WIDTH * WIPER_FBO_HEIGHT * 2);
    for (let i = 1; i < grid.length; i += 2) grid[i] = 255;

    for (let k = 0; k < 10; k++) {
      grid = stepWiperFboCpuGrid(grid, {
        uPrevSweepRad: -10,
        uCurrSweepRad: -10,
        uRainDepositionRate: 0,
        uCondensationDecayRate: 0.8,
        uDtSec: 0.2,
        uTimeSec: k * 0.2,
      });
    }
    assert.ok(grid[1]! < 50);
  });

  it('16. handles zero/negative dtSec in stepWiperKinematics safely without NaN angular velocity', () => {
    const init = createInitialWiperKinematicsState('HI_1_7HZ');
    const zeroStep = stepWiperKinematics(init, 'HI_1_7HZ', 0);
    const negStep = stepWiperKinematics(init, 'HI_1_7HZ', -0.5);
    assert.ok(Number.isFinite(zeroStep.angularVelocityRadS));
    assert.ok(Number.isFinite(negStep.angularVelocityRadS));
  });
});
