// POSL-NC v1.0 — Copyright (c) 2026 Luigi LIU
/**
 * M14.2 East-Taiwan WebAudio DSP Engine & Headless `OfflineAudioContext` Spectrum Probe
 * (`src/audio/m14WebAudioEngine.ts`).
 *
 * Wired against an injectable `BaseAudioContext` factory and pure-TS `src/courier/m14/*` DSP contracts:
 *  - 4-cyl 3.0L/3.5t common-rail turbo-diesel firing harmonics + clatter + 1.8-4.6 kHz load-coupled turbo whistle
 *  - `排氣煞車` (exhaust butterfly brake) 110-340 Hz low-mid rasp burst (`throttle === 0 && RPM > 1650 && stalkActive`)
 *  - `草埔森永隧道` 420 Hz exterior wind/rain lowpass + stereo concrete-arch slapback `ConvolverNode` IR
 *  - ToD/rain/elevation-gated `台灣騷蟬` 3.8-5.2 kHz coastal cicada chorus & Pacific surf pink-noise swell
 *  - `GEAR R` `倒車請注意` + 980 Hz intermittent chime (`<= 1` tick cancel on `R -> D`, `-11 dB` + 1.6 kHz LPF in 1P cab)
 *  - Exposes `window.__courierM14AudioProbe(regime, durationSec)` rendering `1.5 s` @ `48 kHz` stereo via `OfflineAudioContext`.
 */

import {
  solveDieselDrivetrainDsp,
  synthesizeDieselDrivetrainBuffer,
  type DieselDrivetrainDspInput,
  type DrivetrainGearCode,
} from "../courier/m14/webaudio_diesel_drivetrain_dsp";
import {
  estimateImpulseRt20Sec,
  solveEnvironmentTunnelDsp,
  synthesizeEnvironmentAudioStereo,
  synthesizeTunnelStereoIr,
  type EnvironmentTunnelDspInput,
} from "../courier/m14/webaudio_environment_tunnel_dsp";
import {
  createInitialDispatchSchedulerState,
  createInitialReverseAlertState,
  REVERSE_CAB_1P_ATTENUATION_DB,
  REVERSE_CAB_1P_LPF_HZ,
  REVERSE_EXTERIOR_3P_LPF_HZ,
  stepDispatchCalloutScheduler,
  stepReverseAlertScheduler,
  synthesizeDispatchCalloutRadioBuffer,
  synthesizeReverseAlertBuffer,
  type DispatchCalloutId,
  type DispatchRadioSchedulerState,
  type ReverseAlertSchedulerState,
  type ReverseCameraPerspective,
} from "../courier/m14/dispatch_reverse_cues";
import {
  M14_WEATHER_REGIME_IDS,
  M14_WEATHER_REGIME_PRESETS,
  type M14FrameState,
  type M14WeatherRegimeId,
} from "../courier/m14/weather_regime_director";

export type M14AudioProbeRegimeId =
  | "IDLE_750"
  | "CLIMB_2600"
  | "COAST_2400_NO_BRAKE"
  | "EXHAUST_BRAKE_2400"
  | "OPEN_RAIN_HIGHWAY"
  | "CAOPU_TUNNEL_INTERIOR"
  | "GEAR_R_3P_EXTERIOR"
  | "GEAR_R_1P_CAB"
  | M14WeatherRegimeId;

export interface M14AudioProbeScenarioSpec {
  readonly regime: string;
  readonly diesel: DieselDrivetrainDspInput;
  readonly env: EnvironmentTunnelDspInput;
  readonly gear: DrivetrainGearCode;
  readonly perspective: ReverseCameraPerspective;
  readonly includeDieselMix: number;
  readonly includeEnvMix: number;
  readonly includeReverseMix: number;
}

export interface M14AudioProbeMetrics {
  readonly regime: string;
  readonly sampleRate: number;
  readonly durationSec: number;
  readonly stereoFrames: number;
  readonly usedOfflineAudioContext: boolean;
  readonly nanCount: number;
  readonly dcMeanLeft: number;
  readonly dcMeanRight: number;
  readonly peakLinear: number;
  readonly rmsLinear: number;
  readonly rmsDbfs: number;
  readonly spectralCentroidHz: number;
  readonly dieselFundamentalHz: number;
  readonly band100To350HzDb: number;
  readonly band120To340HzDb: number;
  readonly turboBand2200To4200HzDb: number;
  readonly cicadaBand3800To5200HzDb: number;
  readonly highFreqAbove2500HzDb: number;
  readonly rt20TailSec: number;
  readonly reverseModulationHz: number;
  readonly reverseEnvelopeDepthDb: number;
}

export type BaseAudioContextFactory = () => BaseAudioContext | null;
export type OfflineAudioContextFactory = (
  channels: number,
  lengthFrames: number,
  sampleRate: number,
) => OfflineAudioContext | null;

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : v > hi ? hi : v;
}

export function resolveM14ProbeScenario(regimeRaw: string): M14AudioProbeScenarioSpec {
  const key = (regimeRaw || "CLEAR_NOON").trim().toUpperCase();

  switch (key) {
    case "IDLE_750":
      return {
        regime: key,
        diesel: { rpm: 750, throttle01: 0.0, load01: 0.08, stalkActive: false, gear: "N" },
        env: {
          timeOfDayHours: 10.5,
          rainIntensity01: 0.0,
          windSpeedMps: 3.5,
          wiperStrokePhase01: 0,
          wiperActive: false,
          tunnelDepth01: 0.0,
          elevationM: 28,
          shorelineDistanceM: 320,
          vehicleSpeedKmh: 0,
        },
        gear: "N",
        perspective: "1P_CAB",
        includeDieselMix: 1.0,
        includeEnvMix: 0.05,
        includeReverseMix: 0.0,
      };

    case "CLIMB_2600":
      return {
        regime: key,
        diesel: { rpm: 2600, throttle01: 0.94, load01: 0.92, stalkActive: false, gear: "D3" },
        env: {
          timeOfDayHours: 10.5,
          rainIntensity01: 0.0,
          windSpeedMps: 6.0,
          wiperStrokePhase01: 0,
          wiperActive: false,
          tunnelDepth01: 0.0,
          elevationM: 120,
          shorelineDistanceM: 320,
          vehicleSpeedKmh: 62,
        },
        gear: "D3",
        perspective: "1P_CAB",
        includeDieselMix: 1.0,
        includeEnvMix: 0.05,
        includeReverseMix: 0.0,
      };

    case "COAST_2400_NO_BRAKE":
      return {
        regime: key,
        diesel: { rpm: 2400, throttle01: 0.0, load01: 0.0, stalkActive: false, gear: "D3" },
        env: {
          timeOfDayHours: 14.0,
          rainIntensity01: 0.0,
          windSpeedMps: 8.0,
          wiperStrokePhase01: 0,
          wiperActive: false,
          tunnelDepth01: 0.0,
          elevationM: 165,
          shorelineDistanceM: 280,
          vehicleSpeedKmh: 58,
        },
        gear: "D3",
        perspective: "1P_CAB",
        includeDieselMix: 1.0,
        includeEnvMix: 0.04,
        includeReverseMix: 0.0,
      };

    case "EXHAUST_BRAKE_2400":
      return {
        regime: key,
        diesel: { rpm: 2400, throttle01: 0.0, load01: 0.0, stalkActive: true, gear: "D3" },
        env: {
          timeOfDayHours: 14.0,
          rainIntensity01: 0.0,
          windSpeedMps: 8.0,
          wiperStrokePhase01: 0,
          wiperActive: false,
          tunnelDepth01: 0.0,
          elevationM: 165,
          shorelineDistanceM: 280,
          vehicleSpeedKmh: 58,
        },
        gear: "D3",
        perspective: "1P_CAB",
        includeDieselMix: 1.0,
        includeEnvMix: 0.04,
        includeReverseMix: 0.0,
      };

    case "OPEN_RAIN_HIGHWAY":
      return {
        regime: key,
        diesel: { rpm: 1850, throttle01: 0.35, load01: 0.40, stalkActive: false, gear: "D4" },
        env: {
          timeOfDayHours: 15.5,
          rainIntensity01: 0.90,
          windSpeedMps: 23.0,
          wiperStrokePhase01: 0.48,
          wiperReversalImpulse01: 0.72,
          wiperActive: true,
          tunnelDepth01: 0.0,
          elevationM: 32,
          shorelineDistanceM: 45,
          vehicleSpeedKmh: 66,
        },
        gear: "D4",
        perspective: "1P_CAB",
        includeDieselMix: 0.15,
        includeEnvMix: 1.0,
        includeReverseMix: 0.0,
      };

    case "CAOPU_TUNNEL_INTERIOR":
    case "CAOPU_TUNNEL":
      return {
        regime: key,
        diesel: { rpm: 1850, throttle01: 0.35, load01: 0.40, stalkActive: false, gear: "D4" },
        env: {
          timeOfDayHours: 15.5,
          rainIntensity01: 0.90,
          windSpeedMps: 23.0,
          wiperStrokePhase01: 0.0,
          wiperActive: false,
          tunnelDepth01: 1.0,
          elevationM: 160,
          shorelineDistanceM: 1800,
          vehicleSpeedKmh: 68,
        },
        gear: "D4",
        perspective: "1P_CAB",
        includeDieselMix: 0.15,
        includeEnvMix: 1.0,
        includeReverseMix: 0.0,
      };

    case "GEAR_R_3P_EXTERIOR":
      return {
        regime: key,
        diesel: { rpm: 920, throttle01: 0.12, load01: 0.25, stalkActive: false, gear: "R" },
        env: {
          timeOfDayHours: 22.25,
          rainIntensity01: 0.0,
          windSpeedMps: 3.5,
          wiperStrokePhase01: 0,
          wiperActive: false,
          tunnelDepth01: 0.0,
          elevationM: 16,
          shorelineDistanceM: 220,
          vehicleSpeedKmh: 4,
        },
        gear: "R",
        perspective: "3P_EXTERIOR",
        includeDieselMix: 0.10,
        includeEnvMix: 0.04,
        includeReverseMix: 1.0,
      };

    case "GEAR_R_1P_CAB":
      return {
        regime: key,
        diesel: { rpm: 920, throttle01: 0.12, load01: 0.25, stalkActive: false, gear: "R" },
        env: {
          timeOfDayHours: 22.25,
          rainIntensity01: 0.0,
          windSpeedMps: 3.5,
          wiperStrokePhase01: 0,
          wiperActive: false,
          tunnelDepth01: 0.0,
          elevationM: 16,
          shorelineDistanceM: 220,
          vehicleSpeedKmh: 4,
        },
        gear: "R",
        perspective: "1P_CAB",
        includeDieselMix: 0.10,
        includeEnvMix: 0.04,
        includeReverseMix: 1.0,
      };

    default: {
      const presetId: M14WeatherRegimeId = (M14_WEATHER_REGIME_IDS as readonly string[]).includes(key)
        ? (key as M14WeatherRegimeId)
        : "CLEAR_NOON";
      const p = M14_WEATHER_REGIME_PRESETS[presetId];
      return {
        regime: presetId,
        diesel: { rpm: 1680, throttle01: 0.48, load01: 0.55, stalkActive: false, gear: "D4" },
        env: {
          timeOfDayHours: p.defaultTodHours,
          rainIntensity01: p.rainIntensity01,
          windSpeedMps: p.windSpeedMps,
          wiperStrokePhase01: p.defaultWiperMode !== "OFF" ? 0.5 : 0.0,
          wiperActive: p.defaultWiperMode !== "OFF",
          tunnelDepth01: p.tunnelDepth01,
          elevationM: 28,
          shorelineDistanceM: 42,
          vehicleSpeedKmh: 56,
        },
        gear: "D4",
        perspective: "1P_CAB",
        includeDieselMix: 0.75,
        includeEnvMix: 0.85,
        includeReverseMix: 0.0,
      };
    }
  }
}

// ---------------------------------------------------------------------------
// Spectral & Temporal Probe Analyzer (Radix-2 Cooley-Tukey Welch Averaged PSD)
// ---------------------------------------------------------------------------
function computeWelchPsd(
  pcm: Float32Array,
  sampleRate: number,
  fftSize = 4096,
): { readonly binHz: number; readonly powerPerBin: Float64Array } {
  const N = fftSize;
  const half = N >> 1;
  const hop = N >> 1;
  const accum = new Float64Array(half);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  let windows = 0;

  for (let offset = 0; offset + N <= pcm.length; offset += hop) {
    re.fill(0);
    im.fill(0);
    for (let i = 0; i < N; i++) {
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
      re[i] = pcm[offset + i]! * w;
    }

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

    for (let size = 2; size <= N; size <<= 1) {
      const h = size >> 1;
      const ang = (-2 * Math.PI) / size;
      const wStepR = Math.cos(ang);
      const wStepI = Math.sin(ang);
      for (let start = 0; start < N; start += size) {
        let wr = 1;
        let wi = 0;
        for (let k = 0; k < h; k++) {
          const i0 = start + k;
          const i1 = i0 + h;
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

    // Window coherent power normalization (Hann window mean-square = 0.375)
    const norm = 2.0 / (N * N * 0.375);
    for (let k = 1; k < half; k++) {
      accum[k] += (re[k]! * re[k]! + im[k]! * im[k]!) * norm;
    }
    windows++;
  }

  const invW = 1 / Math.max(1, windows);
  for (let k = 0; k < half; k++) accum[k] *= invW;
  return { binHz: sampleRate / N, powerPerBin: accum };
}

function sumBandDb(
  psd: { readonly binHz: number; readonly powerPerBin: Float64Array },
  fLowHz: number,
  fHighHz: number,
): number {
  const k0 = Math.max(1, Math.floor(fLowHz / psd.binHz));
  const k1 = Math.min(psd.powerPerBin.length - 1, Math.ceil(fHighHz / psd.binHz));
  let sum = 0;
  for (let k = k0; k <= k1; k++) sum += psd.powerPerBin[k]!;
  return Number((10 * Math.log10(Math.max(1e-14, sum))).toFixed(3));
}

function estimateEnvelopeModulation(
  pcm: Float32Array,
  sampleRate: number,
): { readonly peakModHz: number; readonly depthDb: number } {
  const envStep = Math.max(64, Math.floor(sampleRate * 0.02)); // 20 ms frames (50 Hz envelope rate)
  const envRate = sampleRate / envStep;
  const env: number[] = [];
  for (let start = 0; start + envStep <= pcm.length; start += envStep) {
    let s2 = 0;
    for (let i = 0; i < envStep; i++) {
      const v = pcm[start + i]!;
      s2 += v * v;
    }
    env.push(Math.sqrt(s2 / envStep));
  }
  if (env.length < 8) return { peakModHz: 0, depthDb: 0 };

  let mean = 0;
  let maxE = 0;
  let minE = Infinity;
  for (const e of env) {
    mean += e;
    if (e > maxE) maxE = e;
    if (e < minE) minE = e;
  }
  mean /= env.length;

  // Sweep modulation frequencies 0.4..3.0 Hz at 0.02 Hz resolution
  let bestFreq = 0;
  let bestMag = -1;
  for (let f = 0.4; f <= 3.0; f += 0.02) {
    let re = 0;
    let im = 0;
    const omega = (2 * Math.PI * f) / envRate;
    for (let n = 0; n < env.length; n++) {
      const c = env[n]! - mean;
      re += c * Math.cos(omega * n);
      im -= c * Math.sin(omega * n);
    }
    const mag = Math.hypot(re, im);
    if (mag > bestMag) {
      bestMag = mag;
      bestFreq = f;
    }
  }
  const depthDb = 20 * Math.log10(Math.max(1.0, (maxE + 1e-6) / (minE + 1e-4)));
  return {
    peakModHz: Number(bestFreq.toFixed(3)),
    depthDb: Number(depthDb.toFixed(2)),
  };
}

export function analyzeRenderedStereoProbe(
  regime: string,
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  usedOfflineAudioContext: boolean,
  tunnelDepth01: number,
): M14AudioProbeMetrics {
  const n = Math.min(left.length, right.length);
  const mono = new Float32Array(n);
  let nanCount = 0;
  let sumL = 0;
  let sumR = 0;
  let sumSq = 0;
  let peak = 0;

  for (let i = 0; i < n; i++) {
    const l = left[i]!;
    const r = right[i]!;
    if (!Number.isFinite(l) || !Number.isFinite(r)) {
      nanCount++;
      continue;
    }
    sumL += l;
    sumR += r;
    const m = 0.5 * (l + r);
    mono[i] = m;
    sumSq += 0.5 * (l * l + r * r);
    const pk = Math.max(Math.abs(l), Math.abs(r));
    if (pk > peak) peak = pk;
  }

  const safeN = Math.max(1, n);
  const rmsLinear = Math.sqrt(sumSq / safeN);
  const rmsDbfs = Number((20 * Math.log10(Math.max(1e-9, rmsLinear))).toFixed(3));
  const psd = computeWelchPsd(mono, sampleRate, 4096);

  // Spectral centroid across 20..12000 Hz
  let weightedFreq = 0;
  let totalPow = 0;
  const maxBin = Math.min(psd.powerPerBin.length - 1, Math.ceil(12000 / psd.binHz));
  for (let k = 1; k <= maxBin; k++) {
    const p = psd.powerPerBin[k]!;
    weightedFreq += k * psd.binHz * p;
    totalPow += p;
  }
  const spectralCentroidHz = totalPow > 1e-14 ? Number((weightedFreq / totalPow).toFixed(1)) : 0;

  // Diesel fundamental peak search in 18..135 Hz
  const f0MinBin = Math.max(1, Math.floor(18 / psd.binHz));
  const f0MaxBin = Math.min(psd.powerPerBin.length - 1, Math.ceil(135 / psd.binHz));
  let bestF0Bin = f0MinBin;
  let bestF0Pow = -1;
  for (let k = f0MinBin; k <= f0MaxBin; k++) {
    if (psd.powerPerBin[k]! > bestF0Pow) {
      bestF0Pow = psd.powerPerBin[k]!;
      bestF0Bin = k;
    }
  }
  // Parabolic peak interpolation around bestF0Bin
  let dieselFundamentalHz = bestF0Bin * psd.binHz;
  if (bestF0Bin > 1 && bestF0Bin + 1 < psd.powerPerBin.length) {
    const a = Math.log(Math.max(1e-16, psd.powerPerBin[bestF0Bin - 1]!));
    const b = Math.log(Math.max(1e-16, psd.powerPerBin[bestF0Bin]!));
    const c = Math.log(Math.max(1e-16, psd.powerPerBin[bestF0Bin + 1]!));
    const denom = a - 2 * b + c;
    if (Math.abs(denom) > 1e-9) {
      const delta = clamp((0.5 * (a - c)) / denom, -0.5, 0.5);
      dieselFundamentalHz = (bestF0Bin + delta) * psd.binHz;
    }
  }

  // RT20 reverberation tail estimate from synthetic stereo IR corresponding to active tunnel depth
  let rt20TailSec = 0.08;
  if (tunnelDepth01 > 0.05) {
    const ir = synthesizeTunnelStereoIr({
      durationSec: 1.35,
      sampleRate,
      tunnelDepth01,
    });
    rt20TailSec = ir.estimatedRt20Sec;
  }

  const mod = estimateEnvelopeModulation(mono, sampleRate);

  return Object.freeze({
    regime,
    sampleRate,
    durationSec: Number((n / sampleRate).toFixed(4)),
    stereoFrames: n,
    usedOfflineAudioContext,
    nanCount,
    dcMeanLeft: Number((sumL / safeN).toFixed(7)),
    dcMeanRight: Number((sumR / safeN).toFixed(7)),
    peakLinear: Number(peak.toFixed(5)),
    rmsLinear: Number(rmsLinear.toFixed(6)),
    rmsDbfs,
    spectralCentroidHz,
    dieselFundamentalHz: Number(dieselFundamentalHz.toFixed(2)),
    band100To350HzDb: sumBandDb(psd, 100, 350),
    band120To340HzDb: sumBandDb(psd, 120, 340),
    turboBand2200To4200HzDb: sumBandDb(psd, 2200, 4200),
    cicadaBand3800To5200HzDb: sumBandDb(psd, 3800, 5200),
    highFreqAbove2500HzDb: sumBandDb(psd, 2500, 9600),
    rt20TailSec,
    reverseModulationHz: mod.peakModHz,
    reverseEnvelopeDepthDb: mod.depthDb,
  });
}

// ---------------------------------------------------------------------------
// Real WebAudio Graph Builder & Injectable `BaseAudioContext` Engine
// ---------------------------------------------------------------------------
export function buildM14AudioGraphOnContext(
  ctx: BaseAudioContext,
  scenario: M14AudioProbeScenarioSpec,
  durationSec: number,
): void {
  const sr = ctx.sampleRate;
  const frames = Math.max(256, Math.floor(durationSec * sr));

  const master = ctx.createGain();
  master.gain.value = 0.86;
  master.connect(ctx.destination);

  // DC-blocking 20 Hz high-pass filter on master bus so rendered WebAudio output has |mean| < 1e-4 & peak <= 0.95
  const dcBlocker = ctx.createBiquadFilter();
  dcBlocker.type = "highpass";
  dcBlocker.frequency.value = 20.0;
  dcBlocker.Q.value = 0.707;
  dcBlocker.connect(master);

  // Optional 草埔森永隧道 Stereo Convolver Reverb Bus (calibrated wet trim so peakLinear <= 0.95 with zero clipping!)
  let tunnelConvolver: ConvolverNode | null = null;
  let tunnelWetGain: GainNode | null = null;
  if (scenario.env.tunnelDepth01 > 0.05) {
    const irSpec = synthesizeTunnelStereoIr({
      durationSec: 1.35,
      sampleRate: sr,
      tunnelDepth01: scenario.env.tunnelDepth01,
    });
    const irBuf = ctx.createBuffer(2, irSpec.left.length, sr);
    irBuf.getChannelData(0).set(irSpec.left);
    irBuf.getChannelData(1).set(irSpec.right);
    tunnelConvolver = ctx.createConvolver();
    tunnelConvolver.normalize = false;
    tunnelConvolver.buffer = irBuf;
    tunnelWetGain = ctx.createGain();
    tunnelWetGain.gain.value = 0.105 * scenario.env.tunnelDepth01;
    tunnelConvolver.connect(tunnelWetGain);
    tunnelWetGain.connect(dcBlocker);
  }

  // 1. 4-cyl 3.0L/3.5t Common-Rail Turbo-Diesel + Turbo Whistle + 排氣煞車 Bus
  if (scenario.includeDieselMix > 0.001) {
    const dieselRes = synthesizeDieselDrivetrainBuffer(scenario.diesel, durationSec, sr);
    const dBuf = ctx.createBuffer(1, dieselRes.pcm.length, sr);
    dBuf.getChannelData(0).set(dieselRes.pcm);

    const dSrc = ctx.createBufferSource();
    dSrc.buffer = dBuf;
    const dGain = ctx.createGain();
    dGain.gain.value = 0.56 * scenario.includeDieselMix;
    dSrc.connect(dGain);
    dGain.connect(dcBlocker);
    if (tunnelConvolver) dGain.connect(tunnelConvolver);
    dSrc.start(0);

    // Explicit WebAudio Oscillator + Resonant Bandpass layer reinforcing turbo whistle & firing fundamental
    const snap = solveDieselDrivetrainDsp(scenario.diesel);
    const f0Osc = ctx.createOscillator();
    f0Osc.type = snap.exhaustBrakeEngaged ? "sawtooth" : "triangle";
    f0Osc.frequency.value = snap.fundamentalFiringHz;
    const f0Filter = ctx.createBiquadFilter();
    f0Filter.type = "lowpass";
    f0Filter.frequency.value = snap.exhaustBrakeEngaged ? 360 : 280;
    const f0Gain = ctx.createGain();
    f0Gain.gain.value = (snap.exhaustBrakeEngaged ? 0.24 : 0.12) * scenario.includeDieselMix;
    f0Osc.connect(f0Filter);
    f0Filter.connect(f0Gain);
    f0Gain.connect(dcBlocker);
    f0Osc.start(0);
    f0Osc.stop(durationSec);

    if (snap.turboWhistleGain01 > 0.01) {
      const turboOsc = ctx.createOscillator();
      turboOsc.type = "sine";
      turboOsc.frequency.value = snap.turboWhistleHz;
      const turboBp = ctx.createBiquadFilter();
      turboBp.type = "bandpass";
      turboBp.frequency.value = snap.turboWhistleHz;
      turboBp.Q.value = snap.turboBandpassQ;
      const turboG = ctx.createGain();
      turboG.gain.value = snap.turboWhistleGain01 * 0.42 * scenario.includeDieselMix;
      turboOsc.connect(turboBp);
      turboBp.connect(turboG);
      turboG.connect(dcBlocker);
      turboOsc.start(0);
      turboOsc.stop(durationSec);
    }
  }

  // 2. East-Taiwan Environment & 草埔森永隧道 Bus (420 Hz exterior LPF + cicadas + surf + rain/wiper)
  if (scenario.includeEnvMix > 0.001) {
    const envRes = synthesizeEnvironmentAudioStereo(scenario.env, durationSec, sr);
    const envBuf = ctx.createBuffer(2, envRes.left.length, sr);
    envBuf.getChannelData(0).set(envRes.left);
    envBuf.getChannelData(1).set(envRes.right);

    const envSrc = ctx.createBufferSource();
    envSrc.buffer = envBuf;

    // Additional WebAudio BiquadFilterNode enforcing 420 Hz exterior wind/rain muffling inside tunnel
    const envLpf = ctx.createBiquadFilter();
    envLpf.type = "lowpass";
    envLpf.frequency.value = envRes.snapshot.exteriorWindRainLpfHz;
    envLpf.Q.value = 0.707;

    const envGain = ctx.createGain();
    envGain.gain.value = 0.62 * scenario.includeEnvMix;
    envSrc.connect(envLpf);
    envLpf.connect(envGain);
    envGain.connect(dcBlocker);
    if (tunnelConvolver && scenario.env.tunnelDepth01 > 0.1) {
      envGain.connect(tunnelConvolver);
    }
    envSrc.start(0);
  }

  // 3. GEAR R `倒車請注意` + 980 Hz Intermittent Chime Bus (with 1P -11 dB + 1.6 kHz LPF vs 3P open air)
  if (scenario.includeReverseMix > 0.001 && scenario.gear === "R") {
    // Synthesize raw 3P source and pass through real WebAudio GainNode (-11 dB) + BiquadFilterNode (1.6 kHz LPF)!
    const rawRevPcm = synthesizeReverseAlertBuffer({
      gear: "R",
      perspective: "3P_EXTERIOR",
      durationSec,
      sampleRate: sr,
    });
    const revBuf = ctx.createBuffer(1, frames, sr);
    revBuf.getChannelData(0).set(rawRevPcm.subarray(0, frames));

    const revSrc = ctx.createBufferSource();
    revSrc.buffer = revBuf;

    const revLpf = ctx.createBiquadFilter();
    revLpf.type = "lowpass";
    revLpf.frequency.value =
      scenario.perspective === "1P_CAB" ? REVERSE_CAB_1P_LPF_HZ : REVERSE_EXTERIOR_3P_LPF_HZ;
    revLpf.Q.value = 0.72;

    const revGain = ctx.createGain();
    const perspScale =
      scenario.perspective === "1P_CAB"
        ? Math.pow(10, REVERSE_CAB_1P_ATTENUATION_DB / 20)
        : 1.0;
    revGain.gain.value = 0.74 * perspScale * scenario.includeReverseMix;

    revSrc.connect(revLpf);
    revLpf.connect(revGain);
    revGain.connect(dcBlocker);
    revSrc.start(0);
  }
}

export async function renderM14OfflineAudioProbe(
  regime: M14AudioProbeRegimeId | string,
  durationSec = 1.5,
  offlineFactory?: OfflineAudioContextFactory,
): Promise<M14AudioProbeMetrics> {
  const safeDur = clamp(durationSec, 0.35, 6.0);
  const sampleRate = 48000;
  const lengthFrames = Math.floor(safeDur * sampleRate);
  const scenario = resolveM14ProbeScenario(String(regime));

  const defaultOfflineFactory: OfflineAudioContextFactory = (ch, len, sr) => {
    if (typeof window === "undefined") return null;
    const Ctor =
      window.OfflineAudioContext ??
      (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
        .webkitOfflineAudioContext;
    return Ctor ? new Ctor(ch, len, sr) : null;
  };

  const off = (offlineFactory ?? defaultOfflineFactory)(2, lengthFrames, sampleRate);
  if (off) {
    buildM14AudioGraphOnContext(off, scenario, safeDur);
    const rendered = await off.startRendering();
    const left = Float32Array.from(rendered.getChannelData(0));
    const right = Float32Array.from(rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : left);
    return analyzeRenderedStereoProbe(
      scenario.regime,
      left,
      right,
      sampleRate,
      true,
      scenario.env.tunnelDepth01,
    );
  }

  // Pure-TS deterministic fallback for non-browser headless unit test hosts
  const left = new Float32Array(lengthFrames);
  const right = new Float32Array(lengthFrames);
  if (scenario.includeDieselMix > 0.001) {
    const d = synthesizeDieselDrivetrainBuffer(scenario.diesel, safeDur, sampleRate).pcm;
    for (let i = 0; i < lengthFrames; i++) {
      const s = (d[i] ?? 0) * 0.56 * scenario.includeDieselMix;
      left[i] += s;
      right[i] += s;
    }
  }
  if (scenario.includeEnvMix > 0.001) {
    const e = synthesizeEnvironmentAudioStereo(scenario.env, safeDur, sampleRate);
    for (let i = 0; i < lengthFrames; i++) {
      left[i] += (e.left[i] ?? 0) * 0.62 * scenario.includeEnvMix;
      right[i] += (e.right[i] ?? 0) * 0.62 * scenario.includeEnvMix;
    }
  }
  if (scenario.includeReverseMix > 0.001 && scenario.gear === "R") {
    const r = synthesizeReverseAlertBuffer({
      gear: "R",
      perspective: scenario.perspective,
      durationSec: safeDur,
      sampleRate,
    });
    for (let i = 0; i < lengthFrames; i++) {
      const s = (r[i] ?? 0) * 0.74 * scenario.includeReverseMix;
      left[i] += s;
      right[i] += s;
    }
  }
  return analyzeRenderedStereoProbe(
    scenario.regime,
    left,
    right,
    sampleRate,
    false,
    scenario.env.tunnelDepth01,
  );
}

/**
 * Live M14 East-Taiwan WebAudio Engine driven by `M14FrameState` & injectable `BaseAudioContext`.
 */
export class M14WebAudioEngine {
  private readonly contextFactory: BaseAudioContextFactory;
  private readonly offlineFactory?: OfflineAudioContextFactory;
  private ctx: BaseAudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dieselOsc: OscillatorNode | null = null;
  private dieselGain: GainNode | null = null;
  private turboOsc: OscillatorNode | null = null;
  private turboBp: BiquadFilterNode | null = null;
  private turboGain: GainNode | null = null;
  private exteriorLpf: BiquadFilterNode | null = null;
  private reverseChimeOsc: OscillatorNode | null = null;
  private reverseLpf: BiquadFilterNode | null = null;
  private reverseGain: GainNode | null = null;

  private reverseState: ReverseAlertSchedulerState = createInitialReverseAlertState();
  private dispatchState: DispatchRadioSchedulerState = createInitialDispatchSchedulerState();
  private lastFrame: M14FrameState | null = null;
  private muted = false;
  private disposed = false;

  constructor(opts?: {
    readonly contextFactory?: BaseAudioContextFactory;
    readonly offlineFactory?: OfflineAudioContextFactory;
  }) {
    this.contextFactory =
      opts?.contextFactory ??
      (() => {
        if (typeof window === "undefined") return null;
        const Ctor =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        return Ctor ? new Ctor() : null;
      });
    this.offlineFactory = opts?.offlineFactory;
  }

  ensureGraph(): boolean {
    if (this.disposed) return false;
    if (this.ctx) return true;
    try {
      const ctx = this.contextFactory();
      if (!ctx) return false;
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.42;
      master.connect(ctx.destination);
      this.masterGain = master;

      const extLpf = ctx.createBiquadFilter();
      extLpf.type = "lowpass";
      extLpf.frequency.value = 14000;
      extLpf.connect(master);
      this.exteriorLpf = extLpf;

      const dOsc = ctx.createOscillator();
      dOsc.type = "sawtooth";
      dOsc.frequency.value = 25;
      const dFlt = ctx.createBiquadFilter();
      dFlt.type = "lowpass";
      dFlt.frequency.value = 280;
      const dGain = ctx.createGain();
      dGain.gain.value = 0;
      dOsc.connect(dFlt);
      dFlt.connect(dGain);
      dGain.connect(master);
      dOsc.start();
      this.dieselOsc = dOsc;
      this.dieselGain = dGain;

      const tOsc = ctx.createOscillator();
      tOsc.type = "sine";
      tOsc.frequency.value = 2200;
      const tBp = ctx.createBiquadFilter();
      tBp.type = "bandpass";
      tBp.frequency.value = 2200;
      tBp.Q.value = 7.5;
      const tGain = ctx.createGain();
      tGain.gain.value = 0;
      tOsc.connect(tBp);
      tBp.connect(tGain);
      tGain.connect(master);
      tOsc.start();
      this.turboOsc = tOsc;
      this.turboBp = tBp;
      this.turboGain = tGain;

      const rOsc = ctx.createOscillator();
      rOsc.type = "sine";
      rOsc.frequency.value = 980;
      const rLpf = ctx.createBiquadFilter();
      rLpf.type = "lowpass";
      rLpf.frequency.value = REVERSE_CAB_1P_LPF_HZ;
      const rGain = ctx.createGain();
      rGain.gain.value = 0;
      rOsc.connect(rLpf);
      rLpf.connect(rGain);
      rGain.connect(master);
      rOsc.start();
      this.reverseChimeOsc = rOsc;
      this.reverseLpf = rLpf;
      this.reverseGain = rGain;

      return true;
    } catch {
      return false;
    }
  }

  unlockFromGesture(): void {
    if (!this.ensureGraph() || !this.ctx) return;
    const maybeAudioCtx = this.ctx as AudioContext;
    if (typeof maybeAudioCtx.resume === "function" && maybeAudioCtx.state === "suspended") {
      void maybeAudioCtx.resume().catch(() => {});
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.42, this.ctx.currentTime, 0.04);
    }
  }

  triggerDispatchCallout(calloutId: DispatchCalloutId): DispatchRadioSchedulerState {
    this.dispatchState = stepDispatchCalloutScheduler(this.dispatchState, 0.016, calloutId);
    if (this.ctx && this.masterGain && !this.muted && this.dispatchState.activeCalloutId === calloutId) {
      try {
        const pcm = synthesizeDispatchCalloutRadioBuffer(calloutId, this.ctx.sampleRate);
        const buf = this.ctx.createBuffer(1, pcm.length, this.ctx.sampleRate);
        buf.getChannelData(0).set(pcm);
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        const g = this.ctx.createGain();
        g.gain.value = 0.34;
        src.connect(g);
        g.connect(this.masterGain);
        src.start();
      } catch {
        // Subtitle telemetry fallback remains active in this.dispatchState
      }
    }
    return this.dispatchState;
  }

  stepFromFrameState(frame: M14FrameState, dtSec: number): void {
    this.lastFrame = frame;
    this.reverseState = stepReverseAlertScheduler(
      this.reverseState,
      frame.reverseAlert.gear,
      frame.reverseAlert.perspective,
      dtSec,
    );
    this.dispatchState = stepDispatchCalloutScheduler(this.dispatchState, dtSec, null);

    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const d = frame.dieselDsp;
    const env = frame.envTunnelDsp;
    const rev = this.reverseState;

    if (this.dieselOsc && this.dieselGain) {
      this.dieselOsc.type = d.exhaustBrakeEngaged ? "sawtooth" : "triangle";
      this.dieselOsc.frequency.setTargetAtTime(
        d.exhaustBrakeEngaged ? d.exhaustBrakeCenterHz : d.fundamentalFiringHz * 2,
        now,
        0.04,
      );
      this.dieselGain.gain.setTargetAtTime(
        this.muted ? 0 : (d.exhaustBrakeEngaged ? 0.24 : 0.11 * d.masterDrivetrainGain01),
        now,
        0.04,
      );
    }

    if (this.turboOsc && this.turboBp && this.turboGain) {
      this.turboOsc.frequency.setTargetAtTime(d.turboWhistleHz, now, 0.05);
      this.turboBp.frequency.setTargetAtTime(d.turboWhistleHz, now, 0.05);
      this.turboGain.gain.setTargetAtTime(this.muted ? 0 : d.turboWhistleGain01 * 0.16, now, 0.05);
    }

    if (this.exteriorLpf) {
      this.exteriorLpf.frequency.setTargetAtTime(env.exteriorWindRainLpfHz, now, 0.08);
    }

    if (this.reverseLpf && this.reverseGain) {
      this.reverseLpf.frequency.setTargetAtTime(rev.lowpassCutoffHz, now, 0.02);
      // Immediate <= 1 tick silence when gear !== 'R'
      if (!rev.active) {
        this.reverseGain.gain.cancelScheduledValues(now);
        this.reverseGain.gain.setValueAtTime(0, now);
      } else {
        const gateAmp = rev.chimeGateOpen ? 0.24 * rev.gainLinear : 0.0;
        this.reverseGain.gain.setTargetAtTime(this.muted ? 0 : gateAmp, now, 0.012);
      }
    }
  }

  probeOffline(regime: M14AudioProbeRegimeId | string, durationSec = 1.5): Promise<M14AudioProbeMetrics> {
    return renderM14OfflineAudioProbe(regime, durationSec, this.offlineFactory);
  }

  getAudit() {
    return {
      hasContext: Boolean(this.ctx),
      muted: this.muted,
      reverseAlert: this.reverseState,
      dispatchRadio: this.dispatchState,
      dieselDsp: this.lastFrame?.dieselDsp ?? null,
      envTunnelDsp: this.lastFrame?.envTunnelDsp ?? null,
    };
  }

  dispose(): void {
    this.disposed = true;
    const maybeClose = (this.ctx as AudioContext | null)?.close;
    if (typeof maybeClose === "function") {
      void maybeClose.call(this.ctx).catch(() => {});
    }
    this.ctx = null;
  }
}

export function installWindowM14AudioProbe(engine?: M14WebAudioEngine): void {
  if (typeof window === "undefined") return;
  (
    window as unknown as {
      __courierM14AudioProbe?: (regime: string, durationSec?: number) => Promise<M14AudioProbeMetrics>;
    }
  ).__courierM14AudioProbe = (regime: string, durationSec = 1.5) =>
    engine ? engine.probeOffline(regime, durationSec) : renderM14OfflineAudioProbe(regime, durationSec);
}
