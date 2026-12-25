// FILE: src/courier/m14/webaudio_environment_tunnel_dsp.ts
/**
 * Taiwan Courier Simulator (台灣宅配模擬器) — Milestone 14 (v2.4-dev)
 * Module 6: East-Taiwan Environmental Acoustic State Machine & Deterministic Synthetic Stereo IR
 *  - Steel cab-roof rain patter + wiper blade reversal thump synced to `wiperPhase`
 *  - `草埔森永隧道` portal entry/exit crossfade (420 Hz exterior wind/rain lowpass,
 *    stereo early-reflection tunnel slapback IR, concrete wall bounce hum)
 *  - Elevation/ToD-gated `台灣騷蟬` coastal cicada chorus (3.8-5.2 kHz AM pulse burst,
 *    strictly active 06:00-18:15 when rainIntensity < 0.25)
 *  - Pacific surf pink-noise swell weighted by shoreline distance
 * Pure TypeScript — Zero engine, DOM, WebAudio, or Node.js dependencies.
 */

import { sanitizeZeroDcHeadroomBuffer } from './webaudio_diesel_drivetrain_dsp.js';

export const CAOPU_TUNNEL_NAME_ZH = '草埔森永隧道' as const;
export const CAOPU_TUNNEL_LENGTH_M = 4617 as const;
export const CAOPU_TUNNEL_SPEED_LIMIT_KMH = 70 as const;
export const CAOPU_EXTERIOR_LPF_INSIDE_HZ = 420.0 as const;
export const CAOPU_EXTERIOR_LPF_OPEN_AIR_HZ = 14000.0 as const;

export const TAIWAN_CICADA_SPECIES_ZH = '台灣騷蟬' as const;
export const CICADA_BAND_HZ = Object.freeze([3800, 5200] as const);
export const CICADA_START_HOUR = 6.0 as const;
export const CICADA_END_HOUR = 18.25 as const; // 18:15
export const CICADA_RAIN_SUPPRESS_THRESHOLD = 0.25 as const;

export interface EnvironmentTunnelDspInput {
  readonly timeOfDayHours: number;
  readonly rainIntensity01: number;
  readonly windSpeedMps?: number;
  readonly wiperStrokePhase01: number;
  readonly wiperReversalImpulse01?: number;
  readonly wiperActive: boolean;
  /** 0.0 = open South-Link highway, 0..1 = portal crossfade, 1.0 = deep inside 草埔森永隧道. */
  readonly tunnelDepth01: number;
  readonly elevationM?: number;
  readonly shorelineDistanceM?: number;
  readonly vehicleSpeedKmh?: number;
}

export interface EnvironmentTunnelDspSnapshot {
  readonly tunnelNameZh: typeof CAOPU_TUNNEL_NAME_ZH;
  readonly tunnelDepth01: number;
  readonly portalCrossfade01: number;
  readonly exteriorWindRainLpfHz: number;
  readonly tunnelSlapbackWet01: number;
  readonly tunnelWallBounceHumHz: number;
  readonly tunnelWallBounceHumGain01: number;
  readonly steelRoofRainPatterGain01: number;
  readonly wiperReversalThumpGain01: number;
  readonly cicadaSpeciesZh: typeof TAIWAN_CICADA_SPECIES_ZH;
  readonly cicadaActive: boolean;
  readonly cicadaGain01: number;
  readonly pacificSurfGain01: number;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

function wrapHours(h: number): number {
  if (!Number.isFinite(h)) return 12;
  const r = h % 24;
  return r < 0 ? r + 24 : r;
}

export function solveEnvironmentTunnelDsp(
  input: EnvironmentTunnelDspInput,
): EnvironmentTunnelDspSnapshot {
  const tod = wrapHours(input.timeOfDayHours);
  const rain = clamp(input.rainIntensity01, 0, 1);
  const tunnel = clamp(input.tunnelDepth01, 0, 1);
  const elevationM = clamp(input.elevationM ?? 24, -10, 3952);
  const shorelineDistM = Math.max(0, Number.isFinite(input.shorelineDistanceM) ? (input.shorelineDistanceM as number) : 45);
  const speedKmh = clamp(input.vehicleSpeedKmh ?? 55, 0, 140);

  // Portal crossfade peaks during portal entry/exit transition (tunnelDepth in [0.05..0.95])
  const portalCrossfade01 = Number((4.0 * tunnel * (1.0 - tunnel)).toFixed(5));

  // Exponential frequency glide from 14,000 Hz open air -> 420 Hz deep inside 草埔森永隧道
  const logOpen = Math.log(CAOPU_EXTERIOR_LPF_OPEN_AIR_HZ);
  const logInside = Math.log(CAOPU_EXTERIOR_LPF_INSIDE_HZ);
  const exteriorWindRainLpfHz = Number(
    Math.exp(logOpen + (logInside - logOpen) * tunnel).toFixed(2),
  );

  const tunnelSlapbackWet01 = Number(clamp(Math.pow(tunnel, 0.85) * 0.76, 0, 0.85).toFixed(5));
  const tunnelWallBounceHumHz = Number((98.0 + speedKmh * 0.52).toFixed(2));
  const tunnelWallBounceHumGain01 = Number(
    clamp(tunnel * (0.14 + (speedKmh / 100.0) * 0.22), 0, 0.42).toFixed(5),
  );

  // Steel cab-roof rain patter drops cleanly as truck enters concrete tunnel bore
  const steelRoofRainPatterGain01 = Number(
    clamp(Math.pow(rain, 0.82) * 0.44 * (1.0 - tunnel * 0.94), 0, 0.55).toFixed(5),
  );

  // Wiper blade reversal thump synced to stroke turnaround near 0.0 / 0.5 / 1.0
  const phase = clamp(input.wiperStrokePhase01, 0, 1);
  const distToTurnaround = Math.min(phase, Math.abs(phase - 0.5), 1.0 - phase);
  const phaseWindowPulse = input.wiperActive ? Math.exp(-distToTurnaround * 38.0) : 0.0;
  const impulse = clamp(input.wiperReversalImpulse01 ?? phaseWindowPulse, 0, 1);
  const wiperReversalThumpGain01 = Number(
    (input.wiperActive ? clamp(Math.max(impulse, phaseWindowPulse * 0.75) * 0.34, 0, 0.40) : 0).toFixed(5),
  );

  // Strict 台灣騷蟬 gate: active ONLY 06:00-18:15, rainIntensity < 0.25, elevation <= 420m, outside deep tunnel
  const inCicadaHours = tod >= CICADA_START_HOUR && tod <= CICADA_END_HOUR;
  const dryEnoughForCicada = rain < CICADA_RAIN_SUPPRESS_THRESHOLD;
  const coastalElevationOk = elevationM <= 420.0;
  const outsideDeepTunnel = tunnel < 0.45;
  const cicadaActive =
    inCicadaHours && dryEnoughForCicada && coastalElevationOk && outsideDeepTunnel;

  let cicadaGain01 = 0;
  if (cicadaActive) {
    // Warm midday & late-afternoon chorus peak along coastal trees
    const hourArch = Math.sin(((tod - CICADA_START_HOUR) / (CICADA_END_HOUR - CICADA_START_HOUR)) * Math.PI);
    const rainFade = 1.0 - rain / CICADA_RAIN_SUPPRESS_THRESHOLD;
    const altFade = 1.0 - clamp((elevationM - 80.0) / 340.0, 0, 0.75);
    const tunnelFade = 1.0 - clamp(tunnel / 0.45, 0, 1);
    cicadaGain01 = Number(
      clamp((0.12 + 0.22 * hourArch) * rainFade * altFade * tunnelFade, 0.02, 0.36).toFixed(5),
    );
  }

  // Pacific surf pink-noise swell weighted by shoreline distance (strong along Jinlun & Dawu <= 60m)
  const surfDistWeight = Math.exp(-shorelineDistM / 190.0);
  const windSurfBoost = 1.0 + clamp((input.windSpeedMps ?? 6.5) / 28.0, 0, 0.65);
  const pacificSurfGain01 = Number(
    clamp(0.26 * surfDistWeight * windSurfBoost * (1.0 - tunnel * 0.90), 0, 0.45).toFixed(5),
  );

  return Object.freeze({
    tunnelNameZh: CAOPU_TUNNEL_NAME_ZH,
    tunnelDepth01: Number(tunnel.toFixed(5)),
    portalCrossfade01,
    exteriorWindRainLpfHz,
    tunnelSlapbackWet01,
    tunnelWallBounceHumHz,
    tunnelWallBounceHumGain01,
    steelRoofRainPatterGain01,
    wiperReversalThumpGain01,
    cicadaSpeciesZh: TAIWAN_CICADA_SPECIES_ZH,
    cicadaActive,
    cicadaGain01,
    pacificSurfGain01,
  });
}

export interface TunnelStereoIrResult {
  readonly left: Float32Array;
  readonly right: Float32Array;
  readonly sampleRate: number;
  readonly durationSec: number;
  readonly estimatedRt20Sec: number;
}

/**
 * Estimate RT20 reverberation decay time (extrapolated to 60 dB from -5 dB..-25 dB Schroeder curve).
 */
export function estimateImpulseRt20Sec(irChannel: Float32Array, sampleRate: number): number {
  const n = irChannel.length;
  if (n < 32 || sampleRate <= 0) return 0;
  const edc = new Float64Array(n);
  let acc = 0;
  for (let i = n - 1; i >= 0; i--) {
    const s = irChannel[i]!;
    acc += s * s;
    edc[i] = acc;
  }
  const totalEnergy = Math.max(1e-12, edc[0]!);
  let tMinus5 = -1;
  let tMinus25 = -1;
  for (let i = 0; i < n; i++) {
    const db = 10 * Math.log10(Math.max(1e-12, edc[i]! / totalEnergy));
    if (tMinus5 < 0 && db <= -5.0) tMinus5 = i / sampleRate;
    if (tMinus25 < 0 && db <= -25.0) {
      tMinus25 = i / sampleRate;
      break;
    }
  }
  if (tMinus5 >= 0 && tMinus25 > tMinus5) {
    // Extrapolated RT60 equivalent = 3 * (t(-25dB) - t(-5dB)), return physical 20dB span * 3 (standard RT20)
    return Number((3.0 * (tMinus25 - tMinus5)).toFixed(4));
  }
  return 0;
}

/**
 * Generate a deterministic stereo early-reflection + diffuse concrete arch slapback IR
 * for `草埔森永隧道` (dual-lane ~9.6 m horseshoe concrete liner).
 */
export function synthesizeTunnelStereoIr(params?: {
  readonly durationSec?: number;
  readonly sampleRate?: number;
  readonly tunnelDepth01?: number;
}): TunnelStereoIrResult {
  const sr = Math.max(8000, Math.round(params?.sampleRate ?? 48000));
  const dur = clamp(params?.durationSec ?? 1.35, 0.25, 3.0);
  const tunnel = clamp(params?.tunnelDepth01 ?? 1.0, 0.05, 1.0);
  const len = Math.max(256, Math.round(sr * dur));

  const left = new Float32Array(len);
  const right = new Float32Array(len);

  // Decorrelated L/R concrete horseshoe arch early slapback taps (24..82 ms)
  const leftTaps: readonly [number, number][] = [
    [0.019, 0.68],
    [0.031, -0.52],
    [0.046, 0.41],
    [0.064, -0.30],
    [0.083, 0.22],
  ];
  const rightTaps: readonly [number, number][] = [
    [0.023, 0.65],
    [0.035, -0.49],
    [0.051, 0.39],
    [0.069, -0.28],
    [0.088, 0.21],
  ];

  for (const [sec, amp] of leftTaps) {
    const idx = Math.floor(sec * sr);
    if (idx < len) left[idx] += amp * tunnel;
  }
  for (const [sec, amp] of rightTaps) {
    const idx = Math.floor(sec * sr);
    if (idx < len) right[idx] += amp * tunnel;
  }

  let seedL = 0x2c4a91f3;
  let seedR = 0x7b31d855;
  const randL = () => {
    seedL = (Math.imul(seedL, 1664525) + 1013904223) >>> 0;
    return (seedL / 0xffffffff) * 2 - 1;
  };
  const randR = () => {
    seedR = (Math.imul(seedR, 1664525) + 1013904223) >>> 0;
    return (seedR / 0xffffffff) * 2 - 1;
  };

  // Concrete tunnel wall damping (high frequencies decay faster than 250-900 Hz bore modes)
  let lpL = 0;
  let lpR = 0;
  const decayRate = 4.4 / Math.max(0.35, 0.55 + 0.65 * tunnel);
  for (let i = Math.floor(0.015 * sr); i < len; i++) {
    const t = i / sr;
    const env = Math.exp(-t * decayRate) * tunnel * 0.42;
    const dampCoeff = clamp(0.48 - t * 0.24, 0.14, 0.55);
    lpL = lpL + dampCoeff * (randL() - lpL);
    lpR = lpR + dampCoeff * (randR() - lpR);
    left[i] = left[i]! + lpL * env;
    right[i] = right[i]! + lpR * env;
  }

  sanitizeZeroDcHeadroomBuffer(left, 0.92);
  sanitizeZeroDcHeadroomBuffer(right, 0.92);
  const estimatedRt20Sec = estimateImpulseRt20Sec(left, sr);

  return Object.freeze({
    left,
    right,
    sampleRate: sr,
    durationSec: dur,
    estimatedRt20Sec,
  });
}

/**
 * Deterministic stereo environmental audio synthesizer (exterior LPF rain/wind, steel roof patter,
 * wiper blade reversal thumps, `台灣騷蟬` 3.8-5.2 kHz chorus, Pacific surf pink swell & tunnel slapback).
 */
export function synthesizeEnvironmentAudioStereo(
  input: EnvironmentTunnelDspInput,
  durationSec = 0.5,
  sampleRate = 48000,
): {
  readonly left: Float32Array;
  readonly right: Float32Array;
  readonly snapshot: EnvironmentTunnelDspSnapshot;
} {
  const sr = Math.max(8000, Math.round(sampleRate));
  const dur = clamp(durationSec, 0.02, 10.0);
  const n = Math.max(64, Math.round(dur * sr));
  const snap = solveEnvironmentTunnelDsp(input);

  const left = new Float32Array(n);
  const right = new Float32Array(n);

  let rng = 0x9e3779b9;
  const nextWhite = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return (rng / 0xffffffff) * 2 - 1;
  };

  // Cascaded 2-pole Butterworth low-pass for exterior wind/rain muffling (14 kHz outside -> 420 Hz in tunnel)
  const makeLowpass2 = (fcRaw: number) => {
    const fc = clamp(fcRaw, 60, sr * 0.45);
    const w0 = (2 * Math.PI * fc) / sr;
    const alpha = Math.sin(w0) / (2 * 0.7071);
    const cosW0 = Math.cos(w0);
    const a0 = 1 + alpha;
    const b1 = (1 - cosW0) / a0;
    const b0 = b1 * 0.5;
    const b2 = b0;
    const a1 = (-2 * cosW0) / a0;
    const a2 = (1 - alpha) / a0;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    return (x: number) => {
      const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1;
      x1 = x;
      y2 = y1;
      y1 = y;
      return y;
    };
  };

  const extLpfStage1 = makeLowpass2(snap.exteriorWindRainLpfHz);
  const extLpfStage2 = makeLowpass2(snap.exteriorWindRainLpfHz);

  // Bandpass resonator (center 4450 Hz, Q=3.2) for authentic broadband 台灣騷蟬 tymbal stridulation (3.8-5.2 kHz)
  const makeCicadaBp = (fc: number, q: number) => {
    const w0 = (2 * Math.PI * fc) / sr;
    const alpha = Math.sin(w0) / (2 * q);
    const cosW0 = Math.cos(w0);
    const a0 = 1 + alpha;
    const b0 = alpha / a0;
    const b2 = -alpha / a0;
    const a1 = (-2 * cosW0) / a0;
    const a2 = (1 - alpha) / a0;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    return (x: number) => {
      const y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      return y;
    };
  };
  const cicadaBpL = makeCicadaBp(4420.0, 2.8);
  const cicadaBpR = makeCicadaBp(4560.0, 2.8);

  // Voss-McCartney / Paul Kellet pink noise state for Pacific surf & rain wash
  let b0 = 0, b1 = 0, b2 = 0;
  const twoPi = 2 * Math.PI;
  const windAmp = clamp((input.windSpeedMps ?? 7.0) / 30.0, 0.06, 0.45);
  const extWeatherAmp = clamp(0.10 + input.rainIntensity01 * 0.36 + windAmp * 0.24, 0.05, 0.65);

  // Delay lines for early tunnel concrete arch slapback (23 ms L, 31 ms R)
  const delaySamplesL = Math.max(1, Math.floor(0.023 * sr));
  const delaySamplesR = Math.max(1, Math.floor(0.031 * sr));
  const slapLineL = new Float32Array(delaySamplesL);
  const slapLineR = new Float32Array(delaySamplesR);
  let slapCursorL = 0;
  let slapCursorR = 0;

  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const wL = nextWhite();
    const wR = nextWhite();

    b0 = 0.99765 * b0 + wL * 0.099046;
    b1 = 0.96300 * b1 + wL * 0.2965164;
    b2 = 0.57000 * b2 + wL * 1.0526913;
    const pink = (b0 + b1 + b2 + wL * 0.1848) * 0.16;

    // 1. Exterior wind & rain wash passed through 4th-order tunnel portal LPF (420 Hz inside 草埔森永隧道)
    const extFiltered = extLpfStage2(extLpfStage1((wL * 0.55 + pink * 0.65) * extWeatherAmp));

    // 2. Steel cab-roof droplet pings + periodic wiper blade reversal thump
    const roofPingEnv = Math.exp(-((t * 17.0) % 1.0) * 14.0);
    const roofPatter =
      (Math.sin(twoPi * 1780.0 * t) * 0.5 + Math.sin(twoPi * 2640.0 * t) * 0.35) *
      roofPingEnv *
      snap.steelRoofRainPatterGain01 *
      0.45;

    const thumpCycle = (t * 1.7) % 1.0;
    const thumpEnv = snap.wiperReversalThumpGain01 > 0 ? Math.exp(-thumpCycle * 26.0) : 0;
    const wiperThump = Math.sin(twoPi * 96.0 * t) * thumpEnv * snap.wiperReversalThumpGain01;

    // 3. 台灣騷蟬 coastal cicada chorus (3.8-5.2 kHz tymbal resonator + multi-carrier AM pulse train)
    let cicadaL = 0;
    let cicadaR = 0;
    if (snap.cicadaActive && snap.cicadaGain01 > 0) {
      const amPulse = 0.54 + 0.46 * Math.sin(twoPi * 22.0 * t);
      const swell = 0.72 + 0.28 * Math.sin(twoPi * 0.45 * t);
      const tymbalNoiseL = cicadaBpL(wL) * 2.45;
      const tymbalNoiseR = cicadaBpR(wR) * 2.45;
      const c1 = Math.sin(twoPi * 4150.0 * t + 0.6 * Math.sin(twoPi * 13.0 * t));
      const c2 = Math.sin(twoPi * 4680.0 * t + 0.7 * Math.cos(twoPi * 17.0 * t));
      const env = amPulse * swell * snap.cicadaGain01 * 0.65;
      cicadaL = (tymbalNoiseL * 0.68 + c1 * 0.20 + c2 * 0.12) * env;
      cicadaR = (tymbalNoiseR * 0.68 + c1 * 0.12 + c2 * 0.20) * env;
    }

    // 4. Pacific surf pink-noise wave swell
    const surfSwell = 0.58 + 0.42 * Math.sin(twoPi * 0.14 * t);
    const surfL = pink * surfSwell * snap.pacificSurfGain01;
    const surfR = (pink * 0.8 + wR * 0.06) * surfSwell * snap.pacificSurfGain01;

    // 5. 草埔森永隧道 wall-bounce hum + stereo concrete arch early slapback
    const tunnelHum =
      (Math.sin(twoPi * snap.tunnelWallBounceHumHz * t) * 0.65 +
        Math.sin(twoPi * snap.tunnelWallBounceHumHz * 1.5 * t) * 0.35) *
      snap.tunnelWallBounceHumGain01 *
      0.42;

    const dryL = extFiltered + roofPatter + wiperThump + cicadaL + surfL + tunnelHum;
    const dryR = extFiltered * 0.96 + roofPatter * 0.92 + wiperThump + cicadaR + surfR + tunnelHum;

    const delayedL = slapLineL[slapCursorL]!;
    const delayedR = slapLineR[slapCursorR]!;
    slapLineL[slapCursorL] = dryL + delayedR * 0.34 * snap.tunnelSlapbackWet01;
    slapLineR[slapCursorR] = dryR + delayedL * 0.34 * snap.tunnelSlapbackWet01;
    slapCursorL = (slapCursorL + 1) % delaySamplesL;
    slapCursorR = (slapCursorR + 1) % delaySamplesR;

    left[i] = dryL + delayedL * snap.tunnelSlapbackWet01 * 0.58;
    right[i] = dryR + delayedR * snap.tunnelSlapbackWet01 * 0.58;
  }

  sanitizeZeroDcHeadroomBuffer(left, 0.94);
  sanitizeZeroDcHeadroomBuffer(right, 0.94);
  return Object.freeze({
    left,
    right,
    snapshot: snap,
  });
}
