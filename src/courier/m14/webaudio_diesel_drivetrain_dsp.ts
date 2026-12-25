// FILE: src/courier/m14/webaudio_diesel_drivetrain_dsp.ts
/**
 * Taiwan Courier Simulator (台灣宅配模擬器) — Milestone 14 (v2.4-dev)
 * Module 5: Deterministic Procedural WebAudio Diesel Drivetrain Parameter & Float32Array Synthesis
 *  - 4-cyl 3.0L / 3.5t common-rail turbo-diesel firing-order (1-3-4-2) pulse train (2 * RPM / 60 Hz)
 *  - Crankshaft harmonics + TDC high-pressure common-rail combustion clatter noise band
 *  - Load-coupled turbocharger whistle (1.8-4.6 kHz resonant bandpass)
 *  - 排氣煞車 (exhaust butterfly brake) low-mid rasp envelope (110-340 Hz sawtooth/filtered burst
 *    strictly when throttle === 0 && RPM > 1650 && stalkActive)
 * Guarantees finite samples, |mean| < 1e-4 (zero DC), and peak <= 0.98.
 * Pure TypeScript — Zero engine, DOM, WebAudio, or Node.js dependencies.
 */

export const DIESEL_IDLE_RPM = 750 as const;
export const DIESEL_REDLINE_RPM = 3400 as const;
export const EXHAUST_BRAKE_MIN_RPM = 1650 as const;
export const TURBO_WHISTLE_MIN_HZ = 1800 as const;
export const TURBO_WHISTLE_MAX_HZ = 4600 as const;
export const EXHAUST_BRAKE_BAND_HZ = Object.freeze([110, 340] as const);

export type DrivetrainGearCode = 'P' | 'R' | 'N' | 'D' | 'D1' | 'D2' | 'D3' | 'D4' | 'D5';

export interface DieselDrivetrainDspInput {
  readonly rpm: number;
  readonly throttle01: number;
  readonly load01?: number;
  readonly stalkActive: boolean;
  readonly gear?: DrivetrainGearCode;
  readonly prevTurboSpool01?: number;
  readonly dtSec?: number;
}

export interface DieselHarmonicPartial {
  readonly orderMultiple: number;
  readonly frequencyHz: number;
  readonly gain: number;
}

export interface DieselDrivetrainDspSnapshot {
  readonly clampedRpm: number;
  readonly throttle01: number;
  readonly effectiveLoad01: number;
  /** 4-stroke 4-cylinder fundamental firing frequency: 2 * RPM / 60 Hz. */
  readonly fundamentalFiringHz: number;
  readonly crankRevolutionHz: number;
  readonly harmonics: readonly DieselHarmonicPartial[];
  readonly clatterBandCenterHz: number;
  readonly clatterBandQ: number;
  readonly clatterGain01: number;
  readonly turboSpool01: number;
  readonly turboWhistleHz: number;
  readonly turboBandpassQ: number;
  readonly turboWhistleGain01: number;
  readonly exhaustBrakeEngaged: boolean;
  readonly exhaustBrakeCenterHz: number;
  readonly exhaustBrakeRaspGain01: number;
  readonly masterDrivetrainGain01: number;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

/**
 * Exact 排氣煞車 (exhaust butterfly brake) engagement predicate:
 * engages strictly when `throttle === 0 && rpm > 1650 && stalkActive === true`
 * (and transmission is not in Neutral/Park/Reverse when gear is specified).
 */
export function isExhaustButterflyBrakeEngaged(params: {
  readonly throttle01: number;
  readonly rpm: number;
  readonly stalkActive: boolean;
  readonly gear?: DrivetrainGearCode;
}): boolean {
  if (!Number.isFinite(params.throttle01) || !Number.isFinite(params.rpm)) {
    return false;
  }
  if (params.gear === 'N' || params.gear === 'P' || params.gear === 'R') {
    return false;
  }
  return (
    params.throttle01 === 0 &&
    params.rpm > EXHAUST_BRAKE_MIN_RPM &&
    params.stalkActive === true
  );
}

export function solveDieselDrivetrainDsp(
  input: DieselDrivetrainDspInput,
): DieselDrivetrainDspSnapshot {
  const clampedRpm = clamp(input.rpm, 550, 3800);
  const throttle01 = clamp(input.throttle01, 0, 1);
  const baseLoad = clamp(input.load01 ?? throttle01, 0, 1);
  const effectiveLoad01 = clamp(0.62 * throttle01 + 0.38 * baseLoad, 0, 1);

  const crankRevolutionHz = clampedRpm / 60.0;
  const fundamentalFiringHz = (2.0 * clampedRpm) / 60.0;
  const rpmNorm = clamp((clampedRpm - DIESEL_IDLE_RPM) / (DIESEL_REDLINE_RPM - DIESEL_IDLE_RPM), 0, 1);

  // Turbocharger inertial spool [0..1] coupled to exhaust enthalpy (RPM * load)
  const targetSpool = clamp(
    Math.pow(clamp((clampedRpm - 920) / 1950, 0, 1), 1.15) * (0.20 + 0.80 * effectiveLoad01),
    0,
    1,
  );
  const dt = clamp(input.dtSec ?? 0.05, 0.001, 1.0);
  const tau = targetSpool > (input.prevTurboSpool01 ?? targetSpool) ? 0.18 : 0.26;
  const alpha = input.prevTurboSpool01 === undefined ? 1.0 : 1.0 - Math.exp(-dt / tau);
  const turboSpool01 = clamp(
    (input.prevTurboSpool01 ?? targetSpool) + (targetSpool - (input.prevTurboSpool01 ?? targetSpool)) * alpha,
    0,
    1,
  );

  // Keep loaded-climb whistle squarely centered inside 2.2-4.2 kHz band while spanning 1.8-4.6 kHz across full spool
  const turboWhistleHz = clamp(
    TURBO_WHISTLE_MIN_HZ + (TURBO_WHISTLE_MAX_HZ - TURBO_WHISTLE_MIN_HZ) * (0.14 * rpmNorm + 0.86 * turboSpool01),
    TURBO_WHISTLE_MIN_HZ,
    TURBO_WHISTLE_MAX_HZ,
  );
  const turboBandpassQ = Number((5.5 + 6.5 * turboSpool01).toFixed(3));
  const turboWhistleGain01 = Number(
    clamp(0.006 + 0.34 * Math.pow(turboSpool01, 1.25), 0, 0.42).toFixed(5),
  );

  const exhaustBrakeEngaged = isExhaustButterflyBrakeEngaged({
    throttle01: input.throttle01,
    rpm: clampedRpm,
    stalkActive: input.stalkActive,
    gear: input.gear,
  });

  const exhaustRpmFactor = exhaustBrakeEngaged
    ? clamp((clampedRpm - EXHAUST_BRAKE_MIN_RPM) / 1150.0, 0.25, 1.0)
    : 0.0;
  const exhaustBrakeCenterHz = Number(
    clamp(135.0 + 145.0 * rpmNorm, EXHAUST_BRAKE_BAND_HZ[0], EXHAUST_BRAKE_BAND_HZ[1]).toFixed(3),
  );
  const exhaustBrakeRaspGain01 = Number((exhaustBrakeEngaged ? 0.38 + 0.44 * exhaustRpmFactor : 0.0).toFixed(5));

  // Common-rail direct-injection clatter (prominent crisp idle knock, smoothed slightly at high rail boost)
  const clatterBandCenterHz = Number((1420.0 + 620.0 * rpmNorm).toFixed(2));
  const clatterBandQ = 2.4;
  const clatterGain01 = Number(
    clamp(0.14 * (1.0 - 0.32 * rpmNorm) + 0.16 * effectiveLoad01, 0.04, 0.34).toFixed(5),
  );

  // 1-3-4-2 4-cylinder firing harmonics (0.5x crank imbalance + 1x..6x firing multiples)
  const orders = [0.5, 1.0, 1.5, 2.0, 3.0, 4.0, 5.0] as const;
  const weights = [
    0.16,
    0.58 + 0.22 * effectiveLoad01,
    0.14 + 0.18 * exhaustRpmFactor,
    0.34 + 0.16 * effectiveLoad01 + 0.28 * exhaustRpmFactor,
    0.20 + 0.24 * exhaustRpmFactor,
    0.12 + 0.14 * rpmNorm,
    0.07 + 0.08 * rpmNorm,
  ];
  const harmonics: DieselHarmonicPartial[] = orders.map((mult, idx) =>
    Object.freeze({
      orderMultiple: mult,
      frequencyHz: Number((fundamentalFiringHz * mult).toFixed(4)),
      gain: Number(clamp(weights[idx]!, 0, 0.95).toFixed(5)),
    }),
  );

  const masterDrivetrainGain01 = Number(
    clamp(0.36 + 0.34 * effectiveLoad01 + 0.18 * rpmNorm + 0.20 * exhaustRpmFactor, 0.25, 0.94).toFixed(5),
  );

  return Object.freeze({
    clampedRpm: Number(clampedRpm.toFixed(3)),
    throttle01: Number(throttle01.toFixed(5)),
    effectiveLoad01: Number(effectiveLoad01.toFixed(5)),
    fundamentalFiringHz: Number(fundamentalFiringHz.toFixed(5)),
    crankRevolutionHz: Number(crankRevolutionHz.toFixed(5)),
    harmonics: Object.freeze(harmonics),
    clatterBandCenterHz,
    clatterBandQ,
    clatterGain01,
    turboSpool01: Number(turboSpool01.toFixed(5)),
    turboWhistleHz: Number(turboWhistleHz.toFixed(3)),
    turboBandpassQ,
    turboWhistleGain01,
    exhaustBrakeEngaged,
    exhaustBrakeCenterHz,
    exhaustBrakeRaspGain01,
    masterDrivetrainGain01,
  });
}

/** Remove DC offset (< 1e-7) and enforce finite headroom peak <= 0.98 in-place. */
export function sanitizeZeroDcHeadroomBuffer(
  samples: Float32Array,
  maxPeak = 0.96,
): Float32Array {
  const n = samples.length;
  if (n === 0) return samples;
  const safeCap = clamp(maxPeak, 0.05, 0.98);

  let sum = 0;
  for (let i = 0; i < n; i++) {
    const v = samples[i]!;
    const clean = Number.isFinite(v) ? v : 0;
    samples[i] = clean;
    sum += clean;
  }
  const mean1 = sum / n;
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const centered = samples[i]! - mean1;
    samples[i] = centered;
    const a = Math.abs(centered);
    if (a > peak) peak = a;
  }

  if (peak > safeCap) {
    const scale = safeCap / peak;
    for (let i = 0; i < n; i++) {
      samples[i] = samples[i]! * scale;
    }
  }

  // Second fine mean subtraction pass after scaling so |mean| < 1e-6 << 1e-4
  let sum2 = 0;
  for (let i = 0; i < n; i++) sum2 += samples[i]!;
  const mean2 = sum2 / n;
  for (let i = 0; i < n; i++) {
    samples[i] = clamp(samples[i]! - mean2, -0.98, 0.98);
  }
  return samples;
}

/**
 * Deterministic procedural `Float32Array` synthesizer for the 4-cyl 3.0L/3.5t common-rail
 * turbo-diesel drivetrain (firing pulse train + clatter + turbo whistle + 排氣煞車 rasp).
 */
export function synthesizeDieselDrivetrainBuffer(
  input: DieselDrivetrainDspInput,
  durationSec = 0.5,
  sampleRate = 48000,
): {
  readonly pcm: Float32Array;
  readonly snapshot: DieselDrivetrainDspSnapshot;
} {
  const sr = Math.max(8000, Math.round(sampleRate));
  const dur = clamp(durationSec, 0.02, 10.0);
  const frameCount = Math.max(64, Math.round(dur * sr));
  const snap = solveDieselDrivetrainDsp(input);
  const pcm = new Float32Array(frameCount);

  // Deterministic LCG PRNG for combustion clatter & turbo airflow turbulence
  let rng = 0x51a7c3d9;
  const nextWhite = (): number => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return (rng / 0xffffffff) * 2.0 - 1.0;
  };

  // Biquad bandpass coefficients for turbo aerodynamic noise & common-rail clatter
  const makeBandpass = (fcRaw: number, qRaw: number) => {
    const fc = clamp(fcRaw, 40, sr * 0.44);
    const q = Math.max(0.5, qRaw);
    const w0 = (2 * Math.PI * fc) / sr;
    const alpha = Math.sin(w0) / (2 * q);
    const cosW0 = Math.cos(w0);
    const a0 = 1 + alpha;
    const b0 = alpha / a0;
    const b2 = -alpha / a0;
    const a1 = (-2 * cosW0) / a0;
    const a2 = (1 - alpha) / a0;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    return (x: number): number => {
      const y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1;
      x1 = x;
      y2 = y1;
      y1 = y;
      return y;
    };
  };

  const clatterBp = makeBandpass(snap.clatterBandCenterHz, snap.clatterBandQ);
  const turboBp = makeBandpass(snap.turboWhistleHz, snap.turboBandpassQ);
  const raspBp1 = makeBandpass(175.0, 1.45);
  const raspBp2 = makeBandpass(265.0, 1.65);

  // 1-3-4-2 cylinder asymmetry weights per firing event in a 2-revolution cycle
  const cylWeights = [1.04, 0.96, 1.02, 0.98] as const;

  let firingPhase = 0;
  let turboPhase = 0;
  let raspPhase = 0;
  const f0 = snap.fundamentalFiringHz;
  const twoPi = 2 * Math.PI;

  for (let i = 0; i < frameCount; i++) {
    const t = i / sr;
    const white = nextWhite();

    // 1. Harmonic firing-order pulse train
    firingPhase += f0 / sr;
    const cylIdx = Math.floor(firingPhase) & 3;
    const strokeFrac = firingPhase - Math.floor(firingPhase);
    const cylScale = cylWeights[cylIdx]!;

    let harmonicSum = 0;
    for (let h = 0; h < snap.harmonics.length; h++) {
      const part = snap.harmonics[h]!;
      harmonicSum += part.gain * Math.sin(twoPi * part.frequencyHz * t + h * 0.37);
    }
    harmonicSum *= 0.28 * cylScale;

    // 2. TDC common-rail injection clatter burst (sharp exponential decay right after TDC)
    const tdcEnv = Math.exp(-strokeFrac * 9.5);
    const clatterSample = clatterBp(white) * tdcEnv * snap.clatterGain01 * 1.45;

    // 3. Load-coupled turbocharger compressor whistle (1.8-4.6 kHz tonal vane whine + narrowband air rush)
    const whistleVib = 1.0 + 0.004 * Math.sin(twoPi * 6.5 * t);
    turboPhase += (snap.turboWhistleHz * whistleVib) / sr;
    if (turboPhase >= 1) turboPhase -= 1;
    const turboTone = Math.sin(twoPi * turboPhase) * 0.68 + Math.sin(twoPi * turboPhase * 1.5) * 0.14;
    const turboAir = turboBp(white) * 1.85;
    const turboSample = (turboTone + turboAir) * snap.turboWhistleGain01;

    // 4. 排氣煞車 (exhaust butterfly brake) 110-340 Hz throttled back-pressure sawtooth rasp
    let exhaustRaspSample = 0;
    if (snap.exhaustBrakeEngaged && snap.exhaustBrakeRaspGain01 > 0) {
      raspPhase += snap.exhaustBrakeCenterHz / sr;
      if (raspPhase >= 1) raspPhase -= 1;
      const rawSaw = 2.0 * raspPhase - 1.0;
      const valveFlutter = 0.72 + 0.28 * Math.sin(twoPi * f0 * t);
      const shaped = raspBp1(rawSaw + white * 0.38) * 1.35 + raspBp2(rawSaw * valveFlutter) * 1.25;
      exhaustRaspSample = shaped * snap.exhaustBrakeRaspGain01 * 0.85;
    }

    pcm[i] = (harmonicSum + clatterSample + turboSample + exhaustRaspSample) * snap.masterDrivetrainGain01;
  }

  sanitizeZeroDcHeadroomBuffer(pcm, 0.94);
  return Object.freeze({
    pcm,
    snapshot: snap,
  });
}
