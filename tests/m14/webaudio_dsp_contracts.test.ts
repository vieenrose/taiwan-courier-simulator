// FILE: tests/m14/webaudio_dsp_contracts.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  DIESEL_IDLE_RPM,
  EXHAUST_BRAKE_MIN_RPM,
  isExhaustButterflyBrakeEngaged,
  solveDieselDrivetrainDsp,
  synthesizeDieselDrivetrainBuffer,
  TURBO_WHISTLE_MAX_HZ,
  TURBO_WHISTLE_MIN_HZ,
} from '../../src/courier/m14/webaudio_diesel_drivetrain_dsp.js';
import {
  CAOPU_EXTERIOR_LPF_INSIDE_HZ,
  CAOPU_TUNNEL_NAME_ZH,
  CICADA_RAIN_SUPPRESS_THRESHOLD,
  solveEnvironmentTunnelDsp,
  synthesizeEnvironmentAudioStereo,
  synthesizeTunnelStereoIr,
  TAIWAN_CICADA_SPECIES_ZH,
} from '../../src/courier/m14/webaudio_environment_tunnel_dsp.js';
import {
  createWeatherRegimeDirectorState,
  cycleM14WeatherPreset,
  M14_WEATHER_REGIME_IDS,
  parseM14UrlOverrides,
  stepWeatherRegimeDirector,
} from '../../src/courier/m14/weather_regime_director.js';

function analyzePcmStats(pcm: Float32Array): {
  readonly allFinite: boolean;
  readonly mean: number;
  readonly peak: number;
  readonly rms: number;
} {
  let sum = 0;
  let sumSq = 0;
  let peak = 0;
  let allFinite = true;
  for (let i = 0; i < pcm.length; i++) {
    const v = pcm[i]!;
    if (!Number.isFinite(v)) {
      allFinite = false;
      continue;
    }
    sum += v;
    sumSq += v * v;
    const a = Math.abs(v);
    if (a > peak) peak = a;
  }
  const n = Math.max(1, pcm.length);
  return {
    allFinite,
    mean: sum / n,
    peak,
    rms: Math.sqrt(sumSq / n),
  };
}

/** Radix-2 FFT Parseval integrated band power helper (returns true band energy in dBFS). */
function computeBandPowerDb(
  pcm: Float32Array,
  sampleRate: number,
  fLowHz: number,
  fHighHz: number,
): number {
  const N = 4096;
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const len = Math.min(pcm.length, N);
  for (let i = 0; i < len; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
    re[i] = pcm[i]! * w;
  }
  // Bit-reversal permutation
  let j = 0;
  for (let i = 0; i < N; i++) {
    if (i < j) {
      const tr = re[i]!; re[i] = re[j]!; re[j] = tr;
      const ti = im[i]!; im[i] = im[j]!; im[j] = ti;
    }
    let m = N >> 1;
    while (m >= 1 && j >= m) { j -= m; m >>= 1; }
    j += m;
  }
  // Cooley-Tukey butterflies
  for (let size = 2; size <= N; size <<= 1) {
    const half = size >> 1;
    const ang = (-2 * Math.PI) / size;
    const wStepR = Math.cos(ang);
    const wStepI = Math.sin(ang);
    for (let start = 0; start < N; start += size) {
      let wr = 1, wi = 0;
      for (let k = 0; k < half; k++) {
        const i0 = start + k;
        const i1 = i0 + half;
        const tr = wr * re[i1]! - wi * im[i1]!;
        const ti = wr * im[i1]! + wi * re[i1]!;
        re[i1] = re[i0]! - tr;
        im[i1] = im[i0]! - ti;
        re[i0] = re[i0]! + tr;
        im[i0] = im[i0]! + ti;
        const nextWr = wr * wStepR - wi * wStepI;
        wi = wr * wStepI + wi * wStepR;
        wr = nextWr;
      }
    }
  }
  const kMin = Math.max(1, Math.floor((fLowHz * N) / sampleRate));
  const kMax = Math.min((N >> 1) - 1, Math.ceil((fHighHz * N) / sampleRate));
  let bandEnergy = 0;
  for (let k = kMin; k <= kMax; k++) {
    bandEnergy += (2.0 * (re[k]! * re[k]! + im[k]! * im[k]!)) / (N * N);
  }
  return 10 * Math.log10(Math.max(1e-14, bandEnergy));
}

describe('M14.1 WebAudio Diesel Drivetrain, Environment/Tunnel DSP & Weather Director', () => {
  it('1. computes exact 4-cyl 4-stroke firing fundamental (2 * RPM / 60 Hz) at 750 and 2600 RPM', () => {
    const idle = solveDieselDrivetrainDsp({ rpm: DIESEL_IDLE_RPM, throttle01: 0, stalkActive: false });
    const climb = solveDieselDrivetrainDsp({ rpm: 2600, throttle01: 0.85, load01: 0.9, stalkActive: false });
    assert.equal(idle.fundamentalFiringHz, 25.0);
    assert.ok(Math.abs(climb.fundamentalFiringHz - (2 * 2600) / 60) < 1e-3);
  });

  it('2. constrains load-coupled turbocharger whistle strictly within 1.8-4.6 kHz', () => {
    for (const [rpm, thr] of [[750, 0], [1400, 0.3], [2200, 0.7], [3300, 1.0]] as const) {
      const s = solveDieselDrivetrainDsp({ rpm, throttle01: thr, load01: thr, stalkActive: false });
      assert.ok(s.turboWhistleHz >= TURBO_WHISTLE_MIN_HZ && s.turboWhistleHz <= TURBO_WHISTLE_MAX_HZ);
    }
  });

  it('3. boosts 2.2-4.2 kHz turbo-band PCM energy by >= +6.0 dB from 750 RPM idle to 2600 RPM loaded climb', () => {
    const sr = 48000;
    const idle = synthesizeDieselDrivetrainBuffer(
      { rpm: 750, throttle01: 0.0, load01: 0.1, stalkActive: false },
      0.5,
      sr,
    );
    const climb = synthesizeDieselDrivetrainBuffer(
      { rpm: 2600, throttle01: 0.90, load01: 0.90, stalkActive: false },
      0.5,
      sr,
    );
    const idleTurboDb = computeBandPowerDb(idle.pcm, sr, 2200, 4200);
    const climbTurboDb = computeBandPowerDb(climb.pcm, sr, 2200, 4200);
    const deltaDb = climbTurboDb - idleTurboDb;
    assert.ok(deltaDb >= 6.0, `turbo band delta=${deltaDb.toFixed(2)} dB (< +6.0 dB gate)`);
  });

  it('4. enforces complete 排氣煞車 (exhaust butterfly brake) truth table (throttle === 0 && RPM > 1650 && stalkActive)', () => {
    assert.equal(isExhaustButterflyBrakeEngaged({ throttle01: 0, rpm: 2400, stalkActive: true, gear: 'D3' }), true);
    assert.equal(isExhaustButterflyBrakeEngaged({ throttle01: 0.02, rpm: 2400, stalkActive: true, gear: 'D3' }), false);
    assert.equal(isExhaustButterflyBrakeEngaged({ throttle01: 0, rpm: EXHAUST_BRAKE_MIN_RPM, stalkActive: true }), false);
    assert.equal(isExhaustButterflyBrakeEngaged({ throttle01: 0, rpm: 1651, stalkActive: true }), true);
    assert.equal(isExhaustButterflyBrakeEngaged({ throttle01: 0, rpm: 2400, stalkActive: false }), false);
    assert.equal(isExhaustButterflyBrakeEngaged({ throttle01: 0, rpm: 2400, stalkActive: true, gear: 'N' }), false);
    assert.equal(isExhaustButterflyBrakeEngaged({ throttle01: 0, rpm: 2400, stalkActive: true, gear: 'R' }), false);
  });

  it('5. boosts 120-340 Hz low-mid rasp band by >= +5.5 dB when 排氣煞車 engages at 2400 RPM', () => {
    const sr = 48000;
    const coastOff = synthesizeDieselDrivetrainBuffer(
      { rpm: 2400, throttle01: 0, load01: 0, stalkActive: false },
      0.5,
      sr,
    );
    const brakeOn = synthesizeDieselDrivetrainBuffer(
      { rpm: 2400, throttle01: 0, load01: 0, stalkActive: true },
      0.5,
      sr,
    );
    const offDb = computeBandPowerDb(coastOff.pcm, sr, 120, 340);
    const onDb = computeBandPowerDb(brakeOn.pcm, sr, 120, 340);
    const deltaDb = onDb - offDb;
    assert.ok(deltaDb >= 5.5, `exhaust brake 120-340 Hz delta=${deltaDb.toFixed(2)} dB (< +5.5 dB)`);
  });

  it('6. guarantees finite samples, |mean| < 1e-4 (zero DC), and peak <= 0.98 on all diesel drivetrain buffers', () => {
    const regimes = [
      { rpm: 750, throttle01: 0, stalkActive: false },
      { rpm: 2600, throttle01: 0.95, load01: 1.0, stalkActive: false },
      { rpm: 2400, throttle01: 0, stalkActive: true },
    ] as const;
    for (const r of regimes) {
      const { pcm } = synthesizeDieselDrivetrainBuffer(r, 0.4, 48000);
      const st = analyzePcmStats(pcm);
      assert.equal(st.allFinite, true);
      assert.ok(Math.abs(st.mean) < 1e-4, `DC mean=${st.mean}`);
      assert.ok(st.peak <= 0.98 && st.rms > 0.02, `peak=${st.peak}, rms=${st.rms}`);
    }
  });

  it('7. models turbocharger spool thermal/inertial lag when stepping dtSec smoothly', () => {
    const s1 = solveDieselDrivetrainDsp({ rpm: 2500, throttle01: 1.0, stalkActive: false, prevTurboSpool01: 0, dtSec: 0.05 });
    const s2 = solveDieselDrivetrainDsp({ rpm: 2500, throttle01: 1.0, stalkActive: false, prevTurboSpool01: s1.turboSpool01, dtSec: 0.25 });
    assert.ok(s1.turboSpool01 > 0 && s1.turboSpool01 < 0.5);
    assert.ok(s2.turboSpool01 > s1.turboSpool01);
  });

  it('8. drops exterior wind/rain lowpass cutoff to 420 Hz inside 草埔森永隧道', () => {
    const outside = solveEnvironmentTunnelDsp({
      timeOfDayHours: 14.0,
      rainIntensity01: 0.7,
      wiperStrokePhase01: 0.2,
      wiperActive: true,
      tunnelDepth01: 0.0,
    });
    const inside = solveEnvironmentTunnelDsp({
      timeOfDayHours: 14.0,
      rainIntensity01: 0.7,
      wiperStrokePhase01: 0.2,
      wiperActive: false,
      tunnelDepth01: 1.0,
    });
    assert.equal(inside.tunnelNameZh, CAOPU_TUNNEL_NAME_ZH);
    assert.ok(outside.exteriorWindRainLpfHz > 12000);
    assert.equal(inside.exteriorWindRainLpfHz, CAOPU_EXTERIOR_LPF_INSIDE_HZ);
  });

  it('9. attenuates > 2.5 kHz exterior rain/wind band by >= 9.5 dB inside 草埔森永隧道 vs open highway', () => {
    const sr = 48000;
    const openStorm = synthesizeEnvironmentAudioStereo(
      {
        timeOfDayHours: 15.0,
        rainIntensity01: 0.85,
        windSpeedMps: 22.0,
        wiperStrokePhase01: 0.25,
        wiperActive: false,
        tunnelDepth01: 0.0,
      },
      0.5,
      sr,
    );
    const tunnelInterior = synthesizeEnvironmentAudioStereo(
      {
        timeOfDayHours: 15.0,
        rainIntensity01: 0.85,
        windSpeedMps: 22.0,
        wiperStrokePhase01: 0.25,
        wiperActive: false,
        tunnelDepth01: 1.0,
      },
      0.5,
      sr,
    );
    const openHiDb = computeBandPowerDb(openStorm.left, sr, 2600, 7500);
    const tunnelHiDb = computeBandPowerDb(tunnelInterior.left, sr, 2600, 7500);
    const dropDb = openHiDb - tunnelHiDb;
    assert.ok(dropDb >= 9.5, `tunnel >2.5kHz attenuation=${dropDb.toFixed(2)} dB (< 9.5 dB)`);
  });

  it('10. synthesizes decorrelated stereo 草埔森永隧道 slapback IR with zero DC, peak <= 0.98, and measurable RT20 tail', () => {
    const ir = synthesizeTunnelStereoIr({ durationSec: 1.35, sampleRate: 48000, tunnelDepth01: 1.0 });
    const stL = analyzePcmStats(ir.left);
    const stR = analyzePcmStats(ir.right);
    assert.equal(stL.allFinite && stR.allFinite, true);
    assert.ok(Math.abs(stL.mean) < 1e-4 && Math.abs(stR.mean) < 1e-4);
    assert.ok(stL.peak <= 0.98 && stR.peak <= 0.98);
    assert.ok(ir.estimatedRt20Sec > 0.45 && ir.estimatedRt20Sec < 2.5, `RT20=${ir.estimatedRt20Sec}s`);

    // Verify true stereo decorrelation between L and R sidewall slapback taps
    let diffEnergy = 0;
    for (let i = 0; i < ir.left.length; i++) {
      const d = ir.left[i]! - ir.right[i]!;
      diffEnergy += d * d;
    }
    assert.ok(diffEnergy > 0.1, 'Stereo tunnel IR L/R channels must be genuinely decorrelated');
  });

  it('11. activates 台灣騷蟬 (3.8-5.2 kHz) coastal cicada chorus during dry daytime (06:00-18:15, rain < 0.25)', () => {
    const sr = 48000;
    const noonDry = synthesizeEnvironmentAudioStereo(
      {
        timeOfDayHours: 13.5,
        rainIntensity01: 0.0,
        wiperStrokePhase01: 0,
        wiperActive: false,
        tunnelDepth01: 0,
        elevationM: 45,
        shorelineDistanceM: 350,
      },
      0.4,
      sr,
    );
    assert.equal(noonDry.snapshot.cicadaSpeciesZh, TAIWAN_CICADA_SPECIES_ZH);
    assert.equal(noonDry.snapshot.cicadaActive, true);
    const cicadaBandDb = computeBandPowerDb(noonDry.left, sr, 3800, 5200);
    assert.ok(cicadaBandDb > -42.0, `cicada 3.8-5.2kHz band=${cicadaBandDb.toFixed(2)} dB`);
  });

  it('12. suppresses 台灣騷蟬 chorus completely when rainIntensity >= 0.25', () => {
    const wetDay = solveEnvironmentTunnelDsp({
      timeOfDayHours: 13.0,
      rainIntensity01: CICADA_RAIN_SUPPRESS_THRESHOLD,
      wiperStrokePhase01: 0.2,
      wiperActive: true,
      tunnelDepth01: 0,
    });
    assert.equal(wetDay.cicadaActive, false);
    assert.equal(wetDay.cicadaGain01, 0);
  });

  it('13. suppresses 台灣騷蟬 chorus completely outside 06:00-18:15 (pre-dawn 05:30 and night 19:00)', () => {
    const preDawn = solveEnvironmentTunnelDsp({
      timeOfDayHours: 5.5,
      rainIntensity01: 0,
      wiperStrokePhase01: 0,
      wiperActive: false,
      tunnelDepth01: 0,
    });
    const night = solveEnvironmentTunnelDsp({
      timeOfDayHours: 19.0,
      rainIntensity01: 0,
      wiperStrokePhase01: 0,
      wiperActive: false,
      tunnelDepth01: 0,
    });
    assert.equal(preDawn.cicadaActive, false);
    assert.equal(night.cicadaActive, false);
  });

  it('14. suppresses 台灣騷蟬 chorus at high mountain elevation (> 420m) and inside 草埔森永隧道', () => {
    const highPass = solveEnvironmentTunnelDsp({
      timeOfDayHours: 12.0,
      rainIntensity01: 0,
      wiperStrokePhase01: 0,
      wiperActive: false,
      tunnelDepth01: 0,
      elevationM: 680,
    });
    const inTunnel = solveEnvironmentTunnelDsp({
      timeOfDayHours: 12.0,
      rainIntensity01: 0,
      wiperStrokePhase01: 0,
      wiperActive: false,
      tunnelDepth01: 0.85,
      elevationM: 90,
    });
    assert.equal(highPass.cicadaActive, false);
    assert.equal(inTunnel.cicadaActive, false);
  });

  it('15. weights Pacific surf pink-noise swell monotonically by shoreline proximity', () => {
    const beachside = solveEnvironmentTunnelDsp({
      timeOfDayHours: 10.0,
      rainIntensity01: 0,
      wiperStrokePhase01: 0,
      wiperActive: false,
      tunnelDepth01: 0,
      shorelineDistanceM: 18,
    });
    const inlandTown = solveEnvironmentTunnelDsp({
      timeOfDayHours: 10.0,
      rainIntensity01: 0,
      wiperStrokePhase01: 0,
      wiperActive: false,
      tunnelDepth01: 0,
      shorelineDistanceM: 650,
    });
    assert.ok(beachside.pacificSurfGain01 > inlandTown.pacificSurfGain01 * 5.0);
  });

  it('16. triggers wiper blade reversal thump peak at turnaround (phase 0.0 / 0.5) vs mid-stroke (phase 0.25)', () => {
    const turnaround = solveEnvironmentTunnelDsp({
      timeOfDayHours: 15.5,
      rainIntensity01: 0.9,
      wiperStrokePhase01: 0.50,
      wiperActive: true,
      tunnelDepth01: 0,
    });
    const midStroke = solveEnvironmentTunnelDsp({
      timeOfDayHours: 15.5,
      rainIntensity01: 0.9,
      wiperStrokePhase01: 0.25,
      wiperActive: true,
      tunnelDepth01: 0,
    });
    assert.ok(turnaround.wiperReversalThumpGain01 > midStroke.wiperReversalThumpGain01 + 0.15);
  });

  it('17. guarantees finite samples, |mean| < 1e-4, and peak <= 0.98 across stereo environmental buffers', () => {
    const env = synthesizeEnvironmentAudioStereo(
      {
        timeOfDayHours: 15.5,
        rainIntensity01: 0.95,
        windSpeedMps: 26,
        wiperStrokePhase01: 0.5,
        wiperReversalImpulse01: 0.9,
        wiperActive: true,
        tunnelDepth01: 0.3,
      },
      0.4,
      48000,
    );
    for (const ch of [env.left, env.right]) {
      const st = analyzePcmStats(ch);
      assert.equal(st.allFinite, true);
      assert.ok(Math.abs(st.mean) < 1e-4);
      assert.ok(st.peak <= 0.98);
    }
  });

  it('18. supports all 7 M14 weather regimes in weather_regime_director with immutable M14FrameState', () => {
    assert.equal(M14_WEATHER_REGIME_IDS.length, 7);
    for (const id of M14_WEATHER_REGIME_IDS) {
      const st = createWeatherRegimeDirectorState(id);
      assert.equal(st.lastFrame.regimeId, id);
      assert.equal(st.lastFrame.analyticLightBudget.maxActiveDynamicLightsPerCluster, 6);
      assert.equal(st.lastFrame.analyticLightBudget.extraShadowMaps, 0);
      assert.ok(Object.isFrozen(st.lastFrame));
    }
  });

  it('19. crossfades smoothly from CLEAR_NOON -> TYPHOON_SQUALL in stepWeatherRegimeDirector', () => {
    let dir = createWeatherRegimeDirectorState('CLEAR_NOON');
    dir = stepWeatherRegimeDirector(dir, {
      dtSec: 0.5,
      targetRegime: 'TYPHOON_SQUALL',
      transitionDurationSec: 2.0,
    });
    assert.ok(dir.rainIntensity01 > 0.05 && dir.rainIntensity01 < 0.90);
    for (let k = 0; k < 4; k++) {
      dir = stepWeatherRegimeDirector(dir, { dtSec: 0.5 });
    }
    assert.equal(dir.currentRegime, 'TYPHOON_SQUALL');
    assert.ok(dir.rainIntensity01 > 0.94);
    assert.equal(dir.lastFrame.wiperMode, 'HI_1_7HZ');
    assert.ok(dir.lastFrame.oceanCoupling.whitecapFoam01 > 0.85);
  });

  it('20. parses ?tod=HH:MM, ?weather=PRESET, and ?tunnel=1 URL query hooks cleanly', () => {
    const p1 = parseM14UrlOverrides('?aa=1&tod=18:30&weather=purple_dusk');
    assert.equal(p1.todHours, 18.5);
    assert.equal(p1.weatherRegime, 'PURPLE_DUSK');
    assert.equal(p1.forceTunnel, false);

    const p2 = parseM14UrlOverrides('?tunnel=1');
    assert.equal(p2.forceTunnel, true);
    assert.equal(p2.weatherRegime, 'CAOPU_TUNNEL');
  });

  it('21. cycles through all 7 weather regimes deterministically via cycleM14WeatherPreset', () => {
    let cur = M14_WEATHER_REGIME_IDS[0]!;
    const visited = new Set<string>();
    for (let i = 0; i < 7; i++) {
      visited.add(cur);
      cur = cycleM14WeatherPreset(cur, 1);
    }
    assert.equal(visited.size, 7);
    assert.equal(cur, M14_WEATHER_REGIME_IDS[0]);
  });

  it('22. couples GEAR R reverse work-lamps and reverse alert inside M14FrameState', () => {
    let dir = createWeatherRegimeDirectorState('RAIN_NEON_NIGHT');
    dir = stepWeatherRegimeDirector(dir, { dtSec: 0.1, gear: 'R', perspective: '1P_CAB' });
    assert.equal(dir.lastFrame.analyticLightBudget.reverseWorkLampsActive, true);
    assert.equal(dir.lastFrame.reverseAlert.active, true);
  });
});
