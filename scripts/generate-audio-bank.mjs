/**
 * Reproducible Multi-Layer Diesel & Taiwan Ambience PCM WAV Sample Bank Generator (Phase 3).
 *
 * Generates 12 seamless, royalty-free 16-bit 22.05 kHz mono PCM .wav assets under public/audio/
 * (total ~1.7 MB, universal browser WebAudio decodeAudioData support, zero external downloads):
 *   - engine-idle.wav    (625 RPM inline-6 diesel idle loop)
 *   - engine-low.wav     (950 RPM low-end diesel pull loop)
 *   - engine-mid.wav     (1350 RPM peak-torque cruise loop)
 *   - engine-high.wav    (1900 RPM full-load climb loop)
 *   - engine-load.wav    (deep exhaust/manifold lugging growl layer)
 *   - retarder-loop.wav  (hydraulic retarder / exhaust-brake growl loop)
 *   - air-brake.wav      (pneumatic air-brake release hiss one-shot)
 *   - gear-shift.wav     (12-speed mechanical transmission shift clunk)
 *   - couple-clank.wav   (heavy steel fifth-wheel jaw lock + airline hiss)
 *   - air-horn.wav       (Taiwanese dual-tone brass truck air horn loop)
 *   - road-loop.wav      (tire/asphalt highway rolling hum loop)
 *   - ocean-loop.wav     (Pacific Ocean coastal surf ambience loop)
 *
 * Usage: node scripts/generate-audio-bank.mjs
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = resolve(ROOT, "public/audio");
mkdirSync(OUT_DIR, { recursive: true });

const SR = 22050;
const TAU = Math.PI * 2;

function mulberry32(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Encode Float32 samples [-1..1] into a standard RIFF/WAVE 16-bit mono PCM Buffer. */
function encodeWav16Mono(samples, sampleRate = SR) {
  const n = samples.length;
  const dataBytes = n * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write("RIFF", 0, 4, "ascii");
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write("WAVE", 8, 4, "ascii");
  buf.write("fmt ", 12, 4, "ascii");
  buf.writeUInt32LE(16, 16);        // PCM chunk size
  buf.writeUInt16LE(1, 20);         // PCM format
  buf.writeUInt16LE(1, 22);         // Mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);         // Block align
  buf.writeUInt16LE(16, 34);        // Bits per sample
  buf.write("data", 36, 4, "ascii");
  buf.writeUInt32LE(dataBytes, 40);

  for (let i = 0; i < n; i++) {
    const v = Math.max(-0.98, Math.min(0.98, samples[i]));
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  return buf;
}

function normalize(samples, targetPeak = 0.88) {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > peak) peak = a;
  }
  if (peak < 1e-6) return samples;
  const g = targetPeak / peak;
  for (let i = 0; i < samples.length; i++) samples[i] *= g;
  return samples;
}

/** Smooth single-pole lowpass filter. */
function lowpass(samples, cutoffHz, sr = SR) {
  const out = new Float32Array(samples.length);
  const rc = 1 / (TAU * cutoffHz);
  const dt = 1 / sr;
  const alpha = dt / (rc + dt);
  let y = samples[0] || 0;
  for (let i = 0; i < samples.length; i++) {
    y += alpha * (samples[i] - y);
    out[i] = y;
  }
  return out;
}

/** Simple resonant biquad bandpass filter for combustion formants & pneumatic hiss. */
function bandpass(samples, freqHz, q = 2.0, sr = SR) {
  const out = new Float32Array(samples.length);
  const w0 = TAU * Math.min(freqHz, sr * 0.45) / sr;
  const alpha = Math.sin(w0) / (2 * q);
  const b0 = alpha, b1 = 0, b2 = -alpha;
  const a0 = 1 + alpha, a1 = -2 * Math.cos(w0), a2 = 1 - alpha;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < samples.length; i++) {
    const x0 = samples[i];
    const y0 = (b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = x0; y2 = y1; y1 = y0;
    out[i] = y0;
  }
  return out;
}

/** Seamless overlap-add crossfade for perfectly click-free looping noise/engine beds. */
function makeSeamlessLoop(raw, loopLen) {
  const fadeLen = Math.min(Math.floor(loopLen * 0.14), raw.length - loopLen);
  const out = new Float32Array(loopLen);
  for (let i = 0; i < loopLen; i++) {
    if (i < fadeLen) {
      const t = i / fadeLen;
      const wIn = 0.5 - 0.5 * Math.cos(Math.PI * t);
      out[i] = raw[i] * wIn + raw[loopLen + i] * (1 - wIn);
    } else {
      out[i] = raw[i];
    }
  }
  return out;
}

/**
 * Synthesize a genuinely rich 13L Inline-6 Heavy Diesel loop at exact `rpm`.
 * Features:
 *  - Exact integer firing-order cycles over ~2.2 s for zero pitch/phase seam
 *  - Fundamental firing frequency (3 * rpm / 60) + crankshaft sub-harmonic lope (0.5x & 1/3x)
 *  - Soft-clipped combustion pressure wave + diesel injection clatter burst per firing stroke
 *  - Warm cast-iron exhaust manifold formant resonances (~95 Hz, ~230 Hz, ~540 Hz)
 */
function buildDieselLoop(rpm, opts) {
  const firingHz = (rpm * 3) / 60; // 4-stroke inline-6 = 3 firings per rev
  const crankHz = rpm / 60;
  const targetSec = 2.0;
  // Lock exact integer number of 2-revolution 4-stroke cycles so every sub-harmonic wraps seamlessly!
  const fourStrokeHz = crankHz / 2;
  const cycles = Math.max(8, Math.round(fourStrokeHz * targetSec));
  const loopLen = Math.round((cycles / fourStrokeHz) * SR);
  const padLen = Math.round(SR * 0.25);
  const totalLen = loopLen + padLen;
  const rnd = mulberry32(opts.seed);

  const body = new Float32Array(totalLen);
  const clatterRaw = new Float32Array(totalLen);

  // Subtle cylinder-to-cylinder imbalance amplitudes (authentic inline-6 1-5-3-6-2-4 cadence!)
  const cylAmp = [1.06, 0.96, 1.02, 0.95, 1.05, 0.97];

  for (let i = 0; i < totalLen; i++) {
    const t = i / SR;
    const fPhase = (t * firingHz) % 1;
    const cylIdx = Math.floor(t * firingHz) % 6;
    const cAmp = cylAmp[cylIdx];

    // Smooth micro-jitter in fuel-rack cadence
    const lope = 1 + 0.06 * Math.sin(TAU * fourStrokeHz * t + 0.4) + 0.04 * Math.sin(TAU * crankHz * t);

    // Rich harmonic exhaust fundamental + overtones (shaped warm, never harsh raw square)
    let sig = 0;
    const hWeights = opts.harmonics;
    for (let h = 0; h < hWeights.length; h++) {
      sig += hWeights[h] * Math.sin(TAU * firingHz * (h + 1) * t + h * 0.55);
    }
    // Add deep 0.5x crankshaft rumble & 1/3x 4-stroke throb
    sig += opts.subCrank * Math.sin(TAU * crankHz * t + 0.2);
    sig += opts.subCycle * Math.sin(TAU * fourStrokeHz * t + 1.1);

    // Combustion expansion pulse (sharp rise, exponential decay per firing stroke)
    const pulse = Math.exp(-fPhase * opts.pulseDecay) * Math.sin(Math.min(1, fPhase * 4.5) * Math.PI);
    sig += pulse * opts.pulseGain * cAmp;

    // Warm diesel saturation (soft tanh compression like cast-iron manifold + muffler)
    body[i] = Math.tanh(sig * opts.drive * lope) * 0.82;

    // Direct-injection diesel mechanical clatter burst synced to top-dead-center of each cylinder
    const knockEnv = Math.exp(-fPhase * 22.0) * cAmp;
    clatterRaw[i] = (rnd() * 2 - 1) * (0.28 + 0.72 * knockEnv);
  }

  // Shape exhaust body with lowpass + manifold formant resonance
  const bodyLp = lowpass(body, opts.bodyCutoffHz);
  const formantA = bandpass(body, opts.formantHz, 1.8);
  const clatterBp = bandpass(clatterRaw, opts.clatterHz, 1.6);

  const mixed = new Float32Array(totalLen);
  for (let i = 0; i < totalLen; i++) {
    mixed[i] = bodyLp[i] * 0.74 + formantA[i] * 0.34 + clatterBp[i] * opts.clatterGain;
  }

  return normalize(makeSeamlessLoop(mixed, loopLen), opts.peak ?? 0.86);
}

/** Deep throttle-load / mountain-climb exhaust lugging layer. */
function buildEngineLoadLoop() {
  return buildDieselLoop(1180, {
    seed: 55101,
    harmonics: [1.0, 0.78, 0.52, 0.34, 0.18, 0.08],
    subCrank: 0.42,
    subCycle: 0.22,
    pulseDecay: 7.5,
    pulseGain: 0.72,
    drive: 1.55,
    bodyCutoffHz: 320,
    formantHz: 115,
    clatterHz: 680,
    clatterGain: 0.22,
    peak: 0.88,
  });
}

/** Hydraulic Retarder / Exhaust-Brake rhythmic growl & stator drone loop. */
function buildRetarderLoop() {
  const loopLen = Math.round(1.8 * SR);
  const padLen = Math.round(0.2 * SR);
  const totalLen = loopLen + padLen;
  const rnd = mulberry32(77302);
  const rawNoise = new Float32Array(totalLen);
  const rawTone = new Float32Array(totalLen);
  const flutterHz = 28.0; // authentic rhythmic exhaust-brake flutter!
  for (let i = 0; i < totalLen; i++) {
    const t = i / SR;
    const mod = 0.62 + 0.38 * Math.sin(TAU * flutterHz * t);
    rawTone[i] = Math.tanh((
      0.70 * Math.sin(TAU * 138 * t) +
      0.42 * Math.sin(TAU * 276 * t + 0.4) +
      0.22 * Math.sin(TAU * 414 * t + 1.1)
    ) * 1.4) * mod;
    rawNoise[i] = (rnd() * 2 - 1) * (0.45 + 0.55 * mod);
  }
  const nBp = bandpass(rawNoise, 460, 1.3);
  const tLp = lowpass(rawTone, 640);
  const out = new Float32Array(totalLen);
  for (let i = 0; i < totalLen; i++) out[i] = tLp[i] * 0.55 + nBp[i] * 0.55;
  return normalize(makeSeamlessLoop(out, loopLen), 0.84);
}

/** Crisp pneumatic WABCO truck air-brake release hiss one-shot (~0.52 s). */
function buildAirBrakeOneShot() {
  const len = Math.round(0.52 * SR);
  const rnd = mulberry32(99401);
  const n1 = new Float32Array(len);
  const n2 = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const attack = Math.min(1, t / 0.012);
    const decay = Math.exp(-t * 6.8);
    const tail = Math.exp(-Math.max(0, t - 0.16) * 11.0);
    const w = rnd() * 2 - 1;
    n1[i] = w * attack * decay;
    n2[i] = w * attack * tail;
  }
  const hi = bandpass(n1, 3200, 1.1);
  const mid = bandpass(n2, 1350, 1.4);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    // Brief mechanical valve pop at t=0
    const pop = Math.exp(-t * 90) * Math.sin(TAU * 190 * t) * 0.38;
    out[i] = hi[i] * 0.72 + mid[i] * 0.58 + pop;
  }
  return normalize(out, 0.88);
}

/** Mechanical 12-speed heavy gearbox synchro/pneumatic shift clunk (~0.24 s). */
function buildGearShiftOneShot() {
  const len = Math.round(0.24 * SR);
  const rnd = mulberry32(44219);
  const hiss = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    hiss[i] = (rnd() * 2 - 1) * Math.exp(-t * 22);
  }
  const hissBp = bandpass(hiss, 2100, 1.5);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    // Two-stage heavy mechanical detents (disengage + engage clunk 65 ms later)
    const c1 = Math.exp(-t * 38) * (Math.sin(TAU * 135 * t) * 0.7 + Math.sin(TAU * 310 * t) * 0.35);
    const t2 = Math.max(0, t - 0.065);
    const c2 = t >= 0.065 ? Math.exp(-t2 * 34) * (Math.sin(TAU * 105 * t2) * 0.85 + Math.sin(TAU * 245 * t2) * 0.4) : 0;
    out[i] = c1 * 0.6 + c2 * 0.85 + hissBp[i] * 0.38;
  }
  return normalize(out, 0.86);
}

/** Heavy steel fifth-wheel kingpin jaw lock clank + airline hiss (~0.68 s). */
function buildCoupleClankOneShot() {
  const len = Math.round(0.68 * SR);
  const rnd = mulberry32(88321);
  const hissRaw = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const th = Math.max(0, t - 0.14);
    hissRaw[i] = t >= 0.14 ? (rnd() * 2 - 1) * Math.min(1, th / 0.015) * Math.exp(-th * 6.5) : 0;
  }
  const hissBp = bandpass(hissRaw, 2200, 1.3);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    // Heavy steel impact resonance (metallic inharmonic modes)
    const metal1 = Math.exp(-t * 16) * (
      0.75 * Math.sin(TAU * 168 * t) +
      0.55 * Math.sin(TAU * 386 * t + 0.5) +
      0.40 * Math.sin(TAU * 712 * t + 1.2) +
      0.24 * Math.sin(TAU * 1190 * t)
    );
    const t2 = Math.max(0, t - 0.09);
    const latch = t >= 0.09 ? Math.exp(-t2 * 24) * (0.65 * Math.sin(TAU * 235 * t2) + 0.35 * Math.sin(TAU * 620 * t2)) : 0;
    out[i] = Math.tanh((metal1 * 0.9 + latch * 0.65) * 1.1) + hissBp[i] * 0.52;
  }
  return normalize(out, 0.90);
}

/** Iconic rich Taiwanese Dual-Tone Brass Truck Air Horn (seamless sustain loop ~1.5 s). */
function buildAirHornLoop() {
  // Eb4 (311.1 Hz) + G4 (392.0 Hz) rich dual-trumpet brass chord!
  const f1 = 310.0;
  const f2 = 390.0;
  // Choose exact loop length that is an integer multiple of 10 Hz (both f1 & f2 wrap identically!)
  const loopLen = Math.round(1.5 * SR); // 1.5 s * 10 Hz = 15 cycles!
  const out = new Float32Array(loopLen);
  for (let i = 0; i < loopLen; i++) {
    const t = i / SR;
    const vib = 1 + 0.004 * Math.sin(TAU * 6.0 * t); // gentle brass air-column shimmer
    let s1 = 0, s2 = 0;
    // Brass trumpet formant harmonic series (strong 2nd/3rd/4th, rolled off above 6th)
    const brassH = [1.0, 0.82, 0.65, 0.44, 0.28, 0.14, 0.06];
    for (let h = 0; h < brassH.length; h++) {
      s1 += brassH[h] * Math.sin(TAU * f1 * (h + 1) * t * vib + h * 0.25);
      s2 += brassH[h] * Math.sin(TAU * f2 * (h + 1) * t * vib + h * 0.45);
    }
    out[i] = Math.tanh((s1 * 0.55 + s2 * 0.52) * 0.72);
  }
  return normalize(lowpass(out, 2800), 0.85);
}

/** Highway tire / asphalt rolling hum seamless loop (~2.6 s). */
function buildRoadLoop() {
  const loopLen = Math.round(2.6 * SR);
  const padLen = Math.round(0.35 * SR);
  const totalLen = loopLen + padLen;
  const rnd = mulberry32(31415);
  const pink = new Float32Array(totalLen);
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < totalLen; i++) {
    const w = rnd() * 2 - 1;
    b0 = 0.997 * b0 + w * 0.03;
    b1 = 0.985 * b1 + w * 0.06;
    b2 = 0.950 * b2 + w * 0.10;
    pink[i] = b0 + b1 + b2 + w * 0.08;
  }
  const lowRumble = lowpass(pink, 210);
  const treadHiss = bandpass(pink, 640, 0.9);
  const mixed = new Float32Array(totalLen);
  for (let i = 0; i < totalLen; i++) mixed[i] = lowRumble[i] * 0.78 + treadHiss[i] * 0.32;
  return normalize(makeSeamlessLoop(mixed, loopLen), 0.80);
}

/** Soft rolling Pacific Ocean surf seamless loop for coastal 台11線 (~3.8 s). */
function buildOceanLoop() {
  const loopLen = Math.round(3.8 * SR);
  const padLen = Math.round(0.5 * SR);
  const totalLen = loopLen + padLen;
  const rnd = mulberry32(27182);
  const raw = new Float32Array(totalLen);
  for (let i = 0; i < totalLen; i++) {
    const t = i / SR;
    // Slow organic Pacific wave swell envelope (integer 1 cycle over 3.8 s + 2nd harmonic)
    const wPhase = (t / 3.8) * TAU;
    const swell = 0.54 + 0.34 * Math.sin(wPhase) + 0.12 * Math.sin(wPhase * 2 + 0.8);
    raw[i] = (rnd() * 2 - 1) * swell;
  }
  const surfLow = lowpass(raw, 420);
  const foamMid = bandpass(raw, 1150, 0.7);
  const mixed = new Float32Array(totalLen);
  for (let i = 0; i < totalLen; i++) mixed[i] = surfLow[i] * 0.78 + foamMid[i] * 0.28;
  return normalize(makeSeamlessLoop(mixed, loopLen), 0.78);
}

const files = [
  ["engine-idle.wav", buildDieselLoop(625, {
    seed: 10101, harmonics: [1.0, 0.74, 0.42, 0.25, 0.14, 0.08],
    subCrank: 0.48, subCycle: 0.28, pulseDecay: 9.0, pulseGain: 0.85, drive: 1.38,
    bodyCutoffHz: 390, formantHz: 118, clatterHz: 1650, clatterGain: 0.26,
  })],
  ["engine-low.wav", buildDieselLoop(950, {
    seed: 20202, harmonics: [1.0, 0.80, 0.52, 0.30, 0.17, 0.10],
    subCrank: 0.36, subCycle: 0.18, pulseDecay: 8.2, pulseGain: 0.78, drive: 1.45,
    bodyCutoffHz: 480, formantHz: 155, clatterHz: 1820, clatterGain: 0.22,
  })],
  ["engine-mid.wav", buildDieselLoop(1350, {
    seed: 30303, harmonics: [1.0, 0.76, 0.56, 0.35, 0.20, 0.11],
    subCrank: 0.26, subCycle: 0.12, pulseDecay: 7.4, pulseGain: 0.70, drive: 1.50,
    bodyCutoffHz: 620, formantHz: 210, clatterHz: 2050, clatterGain: 0.19,
  })],
  ["engine-high.wav", buildDieselLoop(1900, {
    seed: 40404, harmonics: [1.0, 0.82, 0.62, 0.42, 0.26, 0.14],
    subCrank: 0.18, subCycle: 0.08, pulseDecay: 6.5, pulseGain: 0.64, drive: 1.62,
    bodyCutoffHz: 840, formantHz: 295, clatterHz: 2350, clatterGain: 0.17,
  })],
  ["engine-load.wav", buildEngineLoadLoop()],
  ["retarder-loop.wav", buildRetarderLoop()],
  ["air-brake.wav", buildAirBrakeOneShot()],
  ["gear-shift.wav", buildGearShiftOneShot()],
  ["couple-clank.wav", buildCoupleClankOneShot()],
  ["air-horn.wav", buildAirHornLoop()],
  ["road-loop.wav", buildRoadLoop()],
  ["ocean-loop.wav", buildOceanLoop()],
];

let totalBytes = 0;
for (const [name, samples] of files) {
  const wav = encodeWav16Mono(samples, SR);
  const outPath = resolve(OUT_DIR, name);
  writeFileSync(outPath, wav);
  totalBytes += wav.length;
  console.log(`Generated ${name.padEnd(20)} ${(wav.length / 1024).toFixed(1).padStart(6)} KB  (${(samples.length / SR).toFixed(2)} s)`);
}
console.log(`Total audio bank: ${(totalBytes / 1024 / 1024).toFixed(2)} MB across ${files.length} WAV assets`);
