import { resolveAssetUrl } from "../engine/assetManager";
import { clamp } from "../engine/coords";
import type { AudioEngineUpdateExtra, AudioSfxKind, IAudioEngine } from "../systems/interfaces";

export type AudioSampleKey =
  | "engineIdle"
  | "engineLow"
  | "engineMid"
  | "engineHigh"
  | "engineLoad"
  | "retarder"
  | "airBrake"
  | "gearShift"
  | "coupleClank"
  | "airHorn"
  | "road"
  | "ocean";

export const AUDIO_SAMPLE_MANIFEST: Readonly<Record<AudioSampleKey, string>> = Object.freeze({
  engineIdle: "audio/engine-idle.wav",
  engineLow: "audio/engine-low.wav",
  engineMid: "audio/engine-mid.wav",
  engineHigh: "audio/engine-high.wav",
  engineLoad: "audio/engine-load.wav",
  retarder: "audio/retarder-loop.wav",
  airBrake: "audio/air-brake.wav",
  gearShift: "audio/gear-shift.wav",
  coupleClank: "audio/couple-clank.wav",
  airHorn: "audio/air-horn.wav",
  road: "audio/road-loop.wav",
  ocean: "audio/ocean-loop.wav",
});

export const ENGINE_LOOP_RPMS = Object.freeze({
  idle: 625,
  low: 950,
  mid: 1350,
  high: 1900,
});

export interface EngineRpmCrossfade {
  readonly weights: {
    readonly idle: number;
    readonly low: number;
    readonly mid: number;
    readonly high: number;
  };
  readonly rates: {
    readonly idle: number;
    readonly low: number;
    readonly mid: number;
    readonly high: number;
  };
}

export interface AmbienceMix {
  readonly roadGain: number;
  readonly tunnelGain: number;
  readonly oceanGain: number;
  readonly engineLowpassHz: number;
  readonly tunnelEchoGain: number;
}

export interface AudioTelemetrySnapshot {
  initialized: boolean;
  samplesLoaded: number;
  samplesTotal: number;
  usingDecodedSamples: boolean;
  muted: boolean;
  volume: number;
  rpm: number;
  weights: EngineRpmCrossfade["weights"];
  loadGain: number;
  turboGain: number;
  retarderGain: number;
  ambience: AmbienceMix;
  pumpActive?: boolean;
}

function smoothstep01(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

/**
 * Pure, deterministic 4-band diesel RPM crossfade & pitch-tracking helper.
 *
 * Weights ALWAYS sum strictly to 1.0 across the full operating band [600..2300 RPM]
 * with smooth C1-continuous transitions between idle (625), low (950), mid (1350), and high (1900).
 */
export function computeEngineRpmCrossfade(rpm: number): EngineRpmCrossfade {
  const r = clamp(rpm, 550, 2350);
  let idle = 0, low = 0, mid = 0, high = 0;

  if (r <= ENGINE_LOOP_RPMS.idle) {
    idle = 1;
  } else if (r < ENGINE_LOOP_RPMS.low) {
    const t = smoothstep01((r - ENGINE_LOOP_RPMS.idle) / (ENGINE_LOOP_RPMS.low - ENGINE_LOOP_RPMS.idle));
    idle = 1 - t;
    low = t;
  } else if (r < ENGINE_LOOP_RPMS.mid) {
    const t = smoothstep01((r - ENGINE_LOOP_RPMS.low) / (ENGINE_LOOP_RPMS.mid - ENGINE_LOOP_RPMS.low));
    low = 1 - t;
    mid = t;
  } else if (r < ENGINE_LOOP_RPMS.high) {
    const t = smoothstep01((r - ENGINE_LOOP_RPMS.mid) / (ENGINE_LOOP_RPMS.high - ENGINE_LOOP_RPMS.mid));
    mid = 1 - t;
    high = t;
  } else {
    high = 1;
  }

  return {
    weights: { idle, low, mid, high },
    rates: {
      idle: clamp(r / ENGINE_LOOP_RPMS.idle, 0.72, 1.65),
      low: clamp(r / ENGINE_LOOP_RPMS.low, 0.62, 1.55),
      mid: clamp(r / ENGINE_LOOP_RPMS.mid, 0.62, 1.55),
      high: clamp(r / ENGINE_LOOP_RPMS.high, 0.65, 1.40),
    },
  };
}

/**
 * Compute dynamic environment soundscape mix for road tire hum, 玉長隧道 tunnel acoustic
 * lowpass + echo resonance, and 台11線 Pacific Ocean coastal surf.
 */
export function computeAmbienceMix(opts: {
  speedMps: number;
  inTunnel: boolean;
  coastalProximity: number;
  cabView?: boolean;
}): AmbienceMix {
  const absSpeed = Math.abs(opts.speedMps);
  const speedNorm = clamp((absSpeed - 1.5) / 22.0, 0, 1);
  const cabAtten = opts.cabView ? 0.76 : 1.0;

  const roadGain = speedNorm * (opts.inTunnel ? 0.34 : 0.24) * cabAtten;
  const tunnelGain = opts.inTunnel ? (0.28 + speedNorm * 0.42) : 0;
  const oceanGain = opts.inTunnel ? 0 : clamp(opts.coastalProximity, 0, 1) * 0.22 * (opts.cabView ? 0.65 : 1.0);
  const engineLowpassHz = opts.inTunnel
    ? 580
    : (opts.cabView ? 1280 : 2100);
  const tunnelEchoGain = opts.inTunnel ? 0.34 : 0;

  return { roadGain, tunnelGain, oceanGain, engineLowpassHz, tunnelEchoGain };
}

interface LoopChannel {
  source: AudioBufferSourceNode | null;
  gain: GainNode;
}

/**
 * Phase-3 Multi-Layer Heavy Diesel & East-Taiwan Ambience WebAudio Engine.
 *
 * Features:
 *  - 4 seamlessly crossfaded inline-6 diesel RPM sample loops (625 / 950 / 1350 / 1900 RPM)
 *  - Throttle-load / hill-climb exhaust growl layer
 *  - Dynamic turbocharger spool whine + shift blow-off flutter
 *  - Hydraulic retarder / exhaust-brake rhythmic growl (Stages 1-3)
 *  - Authentic sampled pneumatic air-brake hiss, 12-speed shift clunk, fifth-wheel jaw lock clank,
 *    alternating mechanical blinker relay tick-tock & Taiwanese dual-tone brass air horn
 *  - Dynamic speed-scaled road hum, 玉長隧道 acoustic tunnel echo/lowpass & 台11線 ocean surf
 *  - Automatic relative BASE_URL loading + zero-error procedural fallback when suspended/offline
 */
export class AudioEngine implements IAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineBusFilter: BiquadFilterNode | null = null;
  private tunnelSendGain: GainNode | null = null;

  private loops: Partial<Record<AudioSampleKey, LoopChannel>> = {};
  private buffers = new Map<AudioSampleKey, AudioBuffer>();
  private samplesLoadedCount = 0;
  private preloadStarted = false;

  // Synthesized continuous turbocharger turbine + fallback noise buffer
  private turboOsc: OscillatorNode | null = null;
  private turboBandpass: BiquadFilterNode | null = null;
  private turboGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  // Phase 7: tactile Web Audio fuel-pump loop (motor hum + fluid nozzle hiss)
  private pumpSrc: AudioBufferSourceNode | null = null;
  private pumpOsc: OscillatorNode | null = null;
  private pumpGain: GainNode | null = null;
  private pumpActive = false;

  private volume: number;
  private muted: boolean;
  private prevTurboBar = 0;
  private blinkerPhase = false;

  private lastTelemetry: AudioTelemetrySnapshot;

  constructor(opts: { volume: number; muted: boolean }) {
    this.volume = clamp(opts.volume, 0, 1);
    this.muted = opts.muted;
    this.lastTelemetry = {
      initialized: false,
      samplesLoaded: 0,
      samplesTotal: Object.keys(AUDIO_SAMPLE_MANIFEST).length,
      usingDecodedSamples: false,
      muted: this.muted,
      volume: this.volume,
      rpm: ENGINE_LOOP_RPMS.idle,
      weights: computeEngineRpmCrossfade(ENGINE_LOOP_RPMS.idle).weights,
      loadGain: 0,
      turboGain: 0,
      retarderGain: 0,
      ambience: computeAmbienceMix({ speedMps: 0, inTunnel: false, coastalProximity: 0 }),
    };
  }

  /** Begin non-blocking fetch + decode of the 12-asset audio bank (safe to call on boot or start). */
  preloadSamples(): void {
    if (this.preloadStarted || !this.ctx) return;
    this.preloadStarted = true;
    const ctx = this.ctx;
    const entries = Object.entries(AUDIO_SAMPLE_MANIFEST) as [AudioSampleKey, string][];

    for (const [key, relPath] of entries) {
      const url = resolveAssetUrl(relPath);
      fetch(url)
        .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(`HTTP ${res.status}`))))
        .then((arr) => ctx.decodeAudioData(arr))
        .then((decoded) => {
          if (!this.ctx || this.ctx !== ctx) return;
          this.buffers.set(key, decoded);
          this.samplesLoadedCount++;
          // Hot-swap looping channels seamlessly once their high-craft WAV buffer arrives
          if (this.loops[key]) {
            this.attachLoopBuffer(key, decoded);
          }
        })
        .catch(() => {
          // Keep clean procedural fallback silently with 0 console errors!
        });
    }
  }

  init(): void {
    if (this.ctx) return;
    try {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtor();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : this.volume;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Engine bus dynamic lowpass (warms inside cab & deepens inside 玉長隧道)
      const engineFilter = ctx.createBiquadFilter();
      engineFilter.type = "lowpass";
      engineFilter.frequency.value = 1800;
      engineFilter.Q.value = 0.85;
      engineFilter.connect(master);
      this.engineBusFilter = engineFilter;

      // Tunnel acoustic resonance / slapback echo bus (fed when inTunnel === true)
      const tunnelSend = ctx.createGain();
      tunnelSend.gain.value = 0;
      const tunnelDelay = ctx.createDelay(0.25);
      tunnelDelay.delayTime.value = 0.068;
      const tunnelFeedback = ctx.createGain();
      tunnelFeedback.gain.value = 0.28;
      const tunnelLp = ctx.createBiquadFilter();
      tunnelLp.type = "lowpass";
      tunnelLp.frequency.value = 460;
      engineFilter.connect(tunnelSend);
      tunnelSend.connect(tunnelDelay);
      tunnelDelay.connect(tunnelLp);
      tunnelLp.connect(master);
      tunnelLp.connect(tunnelFeedback);
      tunnelFeedback.connect(tunnelDelay);
      this.tunnelSendGain = tunnelSend;

      // Procedural white noise buffer for turbo blow-off / fallback air hiss
      const nLen = Math.floor(ctx.sampleRate * 0.5);
      const nBuf = ctx.createBuffer(1, nLen, ctx.sampleRate);
      const nd = nBuf.getChannelData(0);
      for (let i = 0; i < nLen; i++) nd[i] = Math.random() * 2 - 1;
      this.noiseBuffer = nBuf;

      // Create all continuous loop channels immediately using lightweight fallback buffers
      // until the real 12-sample WAV bank finishes async decode (usually < 80 ms!)
      const engineKeys: AudioSampleKey[] = ["engineIdle", "engineLow", "engineMid", "engineHigh", "engineLoad", "retarder"];
      for (const k of engineKeys) {
        const g = ctx.createGain();
        g.gain.value = 0;
        g.connect(engineFilter);
        this.loops[k] = { source: null, gain: g };
      }
      for (const k of ["airHorn", "road", "ocean"] as AudioSampleKey[]) {
        const g = ctx.createGain();
        g.gain.value = 0;
        g.connect(master);
        this.loops[k] = { source: null, gain: g };
      }

      // Smooth procedural fallback loop buffers for immediate zero-latency sound
      this.attachLoopBuffer("engineIdle", this.createFallbackDieselBuffer(ctx, 625));
      this.attachLoopBuffer("engineLow", this.createFallbackDieselBuffer(ctx, 950));
      this.attachLoopBuffer("engineMid", this.createFallbackDieselBuffer(ctx, 1350));
      this.attachLoopBuffer("engineHigh", this.createFallbackDieselBuffer(ctx, 1900));

      // Continuous turbocharger turbine whistle (smooth sine + subtle bandpass harmonics)
      const turboOsc = ctx.createOscillator();
      turboOsc.type = "sine";
      turboOsc.frequency.value = 1150;
      const turboBp = ctx.createBiquadFilter();
      turboBp.type = "bandpass";
      turboBp.frequency.value = 2100;
      turboBp.Q.value = 3.2;
      const turboGain = ctx.createGain();
      turboGain.gain.value = 0;
      turboOsc.connect(turboBp);
      turboBp.connect(turboGain);
      turboGain.connect(master);
      turboOsc.start();

      this.turboOsc = turboOsc;
      this.turboBandpass = turboBp;
      this.turboGain = turboGain;

      this.lastTelemetry.initialized = true;
      this.preloadSamples();
    } catch {
      this.ctx = null;
    }
  }

  private createFallbackDieselBuffer(ctx: AudioContext, rpm: number): AudioBuffer {
    const sr = ctx.sampleRate;
    const firingHz = (rpm * 3) / 60;
    const cycles = Math.max(6, Math.round(firingHz * 0.5));
    const len = Math.max(512, Math.round((cycles / firingHz) * sr));
    const buf = ctx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const w = Math.sin(Math.PI * 2 * firingHz * t) * 0.55
        + Math.sin(Math.PI * 2 * firingHz * 2 * t) * 0.30
        + Math.sin(Math.PI * 2 * firingHz * 0.5 * t) * 0.25;
      data[i] = Math.tanh(w * 1.3) * 0.55;
    }
    return buf;
  }

  private attachLoopBuffer(key: AudioSampleKey, buffer: AudioBuffer): void {
    const ctx = this.ctx;
    const ch = this.loops[key];
    if (!ctx || !ch) return;
    try {
      if (ch.source) {
        try { ch.source.stop(); ch.source.disconnect(); } catch { /* ignore */ }
      }
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.connect(ch.gain);
      src.start();
      ch.source = src;
    } catch {
      /* ignore transient audio error */
    }
  }

  resume(): void {
    if (this.ctx && this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
  }

  updateEngine(
    rpm: number,
    throttle: number,
    horn: boolean,
    active: boolean,
    extra?: AudioEngineUpdateExtra,
  ): void {
    const clampedRpm = clamp(rpm, 580, 2350);
    const thr = clamp(throttle, 0, 1);
    const turboBar = clamp(extra?.turboBar ?? 0, 0, 2.5);
    const retStage = clamp(extra?.retarderStage ?? 0, 0, 3);
    const speedMps = extra?.speedMps ?? 0;
    const inTunnel = Boolean(extra?.inTunnel);
    const coastalProximity = clamp(extra?.coastalProximity ?? 0, 0, 1);
    const cabView = Boolean(extra?.cabView);
    const climbLoad = clamp((extra?.gradePct ?? 0) / 8, 0, 1);

    const xfade = computeEngineRpmCrossfade(clampedRpm);
    const amb = computeAmbienceMix({ speedMps, inTunnel, coastalProximity, cabView });

    const rpmNorm = clamp((clampedRpm - 625) / (2200 - 625), 0, 1);
    const baseEngineVol = active ? (0.19 + thr * 0.14 + rpmNorm * 0.06) : 0;
    const loadGain = active ? (thr * (0.14 + climbLoad * 0.14) * (0.45 + 0.55 * rpmNorm)) : 0;
    const turboGain = active ? Math.max(0, (turboBar - 0.15) / 2.25) * 0.065 : 0;
    const speedRatio = clamp(Math.abs(speedMps) / 14, 0, 1);
    const retarderGain = active && retStage > 0 ? (retStage / 3) * 0.24 * speedRatio : 0;

    // Detect brief turbo wastegate / blow-off flutter when high boost abruptly cuts on shift!
    if (active && this.prevTurboBar > 1.1 && turboBar < this.prevTurboBar - 0.45) {
      this.playTurboBlowOff();
    }
    this.prevTurboBar = turboBar;

    this.lastTelemetry = {
      initialized: Boolean(this.ctx),
      samplesLoaded: this.samplesLoadedCount,
      samplesTotal: Object.keys(AUDIO_SAMPLE_MANIFEST).length,
      usingDecodedSamples: this.samplesLoadedCount >= 4,
      muted: this.muted,
      volume: this.volume,
      rpm: Math.round(clampedRpm),
      weights: xfade.weights,
      loadGain: +loadGain.toFixed(3),
      turboGain: +turboGain.toFixed(4),
      retarderGain: +retarderGain.toFixed(3),
      ambience: amb,
      pumpActive: this.pumpActive,
    };

    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const masterTarget = this.muted ? 0 : this.volume;
    this.masterGain.gain.setTargetAtTime(masterTarget, now, 0.04);

    // 4 crossfaded inline-6 diesel RPM loops
    const bandPairs: [AudioSampleKey, number, number][] = [
      ["engineIdle", xfade.weights.idle, xfade.rates.idle],
      ["engineLow", xfade.weights.low, xfade.rates.low],
      ["engineMid", xfade.weights.mid, xfade.rates.mid],
      ["engineHigh", xfade.weights.high, xfade.rates.high],
    ];
    for (const [k, w, rate] of bandPairs) {
      const ch = this.loops[k];
      if (!ch) continue;
      ch.gain.gain.setTargetAtTime(baseEngineVol * w, now, 0.045);
      if (ch.source) ch.source.playbackRate.setTargetAtTime(rate, now, 0.05);
    }

    // Throttle-load / hill-climb exhaust growl layer
    const loadCh = this.loops.engineLoad;
    if (loadCh) {
      loadCh.gain.gain.setTargetAtTime(loadGain, now, 0.06);
      if (loadCh.source) loadCh.source.playbackRate.setTargetAtTime(clamp(clampedRpm / 1180, 0.6, 1.65), now, 0.06);
    }

    // Dynamic engine lowpass & tunnel echo send
    if (this.engineBusFilter) {
      const targetCutoff = amb.engineLowpassHz + thr * 680 + rpmNorm * 420;
      this.engineBusFilter.frequency.setTargetAtTime(targetCutoff, now, 0.08);
    }
    if (this.tunnelSendGain) {
      this.tunnelSendGain.gain.setTargetAtTime(active ? amb.tunnelEchoGain : 0, now, 0.12);
    }

    // Turbocharger spool whistle
    if (this.turboOsc && this.turboBandpass && this.turboGain) {
      const turboFreq = 1150 + turboBar * 920 + rpmNorm * 340;
      this.turboOsc.frequency.setTargetAtTime(turboFreq, now, 0.07);
      this.turboBandpass.frequency.setTargetAtTime(turboFreq, now, 0.07);
      this.turboGain.gain.setTargetAtTime(turboGain, now, 0.07);
    }

    // Hydraulic retarder growl
    const retCh = this.loops.retarder;
    if (retCh) {
      retCh.gain.gain.setTargetAtTime(retarderGain, now, 0.07);
      if (retCh.source) retCh.source.playbackRate.setTargetAtTime(0.75 + speedRatio * 0.55 + retStage * 0.08, now, 0.07);
    }

    // Dual-tone Taiwan air horn
    const hornCh = this.loops.airHorn;
    if (hornCh) {
      hornCh.gain.gain.setTargetAtTime(horn && active ? 0.30 : 0, now, 0.025);
    }

    // Road / tire hum & Pacific Ocean coastal surf ambience
    const roadCh = this.loops.road;
    if (roadCh) {
      roadCh.gain.gain.setTargetAtTime(active ? amb.roadGain : 0, now, 0.10);
      if (roadCh.source) roadCh.source.playbackRate.setTargetAtTime(0.72 + speedRatio * 0.52, now, 0.12);
    }
    const oceanCh = this.loops.ocean;
    if (oceanCh) {
      oceanCh.gain.gain.setTargetAtTime(active ? amb.oceanGain : 0, now, 0.18);
    }
  }

  private playBufferOneShot(key: AudioSampleKey, gainLevel: number, playbackRate = 1.0): boolean {
    if (!this.ctx || !this.masterGain) return false;
    const buf = this.buffers.get(key);
    if (!buf) return false;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = playbackRate;
      const g = this.ctx.createGain();
      g.gain.value = gainLevel;
      src.connect(g);
      g.connect(this.masterGain);
      src.start();
      return true;
    } catch {
      return false;
    }
  }

  private playTurboBlowOff(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(2800, now);
      bp.frequency.exponentialRampToValueAtTime(1250, now + 0.18);
      bp.Q.value = 3.6;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.032, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.19);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.masterGain);
      src.start(now);
      src.stop(now + 0.21);
    } catch { /* ignore */ }
  }

  /** Phase 7: continuous audible fuel pump + nozzle fluid loop while holding E to refuel. */
  setFuelPump(active: boolean): void {
    const on = !!active;
    this.pumpActive = on;
    this.lastTelemetry.pumpActive = on;
    const ctx = this.ctx;
    const master = this.masterGain;
    if (!ctx || !master) return;
    try {
      if (on && !this.pumpGain) {
        const g = ctx.createGain();
        g.gain.value = 0;
        g.connect(master);
        this.pumpGain = g;
        // Low motor hum
        const osc = ctx.createOscillator();
        osc.type = "sawtooth";
        osc.frequency.value = 58;
        const oscLp = ctx.createBiquadFilter();
        oscLp.type = "lowpass";
        oscLp.frequency.value = 240;
        const oscG = ctx.createGain();
        oscG.gain.value = 0.10;
        osc.connect(oscLp); oscLp.connect(oscG); oscG.connect(g);
        osc.start();
        this.pumpOsc = osc;
        // Fluid/nozzle hiss from looping noise
        if (this.noiseBuffer) {
          const src = ctx.createBufferSource();
          src.buffer = this.noiseBuffer;
          src.loop = true;
          const bp = ctx.createBiquadFilter();
          bp.type = "bandpass";
          bp.frequency.value = 520;
          bp.Q.value = 0.9;
          const ng = ctx.createGain();
          ng.gain.value = 0.16;
          src.connect(bp); bp.connect(ng); ng.connect(g);
          src.start();
          this.pumpSrc = src;
        }
      }
      if (this.pumpGain) {
        const now = ctx.currentTime;
        this.pumpGain.gain.cancelScheduledValues(now);
        this.pumpGain.gain.setTargetAtTime(on ? 0.42 : 0, now, 0.06);
        if (!on) {
          const oldSrc = this.pumpSrc, oldOsc = this.pumpOsc, oldG = this.pumpGain;
          this.pumpSrc = null; this.pumpOsc = null; this.pumpGain = null;
          window.setTimeout(() => {
            try { oldSrc?.stop(); oldOsc?.stop(); oldG?.disconnect(); } catch { /* ignore */ }
          }, 220);
        }
      }
    } catch { /* ignore audio errors */ }
  }

  playSfx(kind: AudioSfxKind): void {
    if (!this.ctx || !this.masterGain || this.muted || this.volume <= 0.01) return;
    try {
      if (kind === "airBrake") {
        if (this.playBufferOneShot("airBrake", 0.26)) return;
      } else if (kind === "couple") {
        if (this.playBufferOneShot("coupleClank", 0.34)) return;
      } else if (kind === "shift") {
        if (this.playBufferOneShot("gearShift", 0.22, 0.94 + Math.random() * 0.12)) return;
      }

      const now = this.ctx.currentTime;
      if (kind === "blinker") {
        // Authentic alternating warm mechanical relay tick-tock!
        this.blinkerPhase = !this.blinkerPhase;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(this.blinkerPhase ? 1180 : 920, now);
        osc.frequency.exponentialRampToValueAtTime(this.blinkerPhase ? 460 : 380, now + 0.022);
        g.gain.setValueAtTime(0.055, now);
        g.gain.exponentialRampToValueAtTime(0.0008, now + 0.028);
        osc.connect(g);
        g.connect(this.masterGain);
        osc.start(now);
        osc.stop(now + 0.032);
        return;
      }

      if (kind === "gpsChime") {
        // Clean ETS2-style two-tone GPS proximity chime (880 Hz -> 1174.7 Hz)
        for (const [freq, off, dur] of [[880, 0, 0.16], [1174.66, 0.14, 0.26]] as [number, number, number][]) {
          const o = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          o.type = "sine";
          o.frequency.setValueAtTime(freq, now + off);
          g.gain.setValueAtTime(0.0001, now + off);
          g.gain.exponentialRampToValueAtTime(0.16, now + off + 0.015);
          g.gain.exponentialRampToValueAtTime(0.0008, now + off + dur);
          o.connect(g); g.connect(this.masterGain);
          o.start(now + off); o.stop(now + off + dur + 0.02);
        }
        return;
      }
      if (kind === "shutter") {
        // 60 ms camera shutter click: sharp filtered noise burst + mechanical tick
        if (this.noiseBuffer) {
          const src = this.ctx.createBufferSource();
          src.buffer = this.noiseBuffer;
          const bp = this.ctx.createBiquadFilter();
          bp.type = "bandpass";
          bp.frequency.value = 2400;
          bp.Q.value = 1.6;
          const g = this.ctx.createGain();
          g.gain.setValueAtTime(0.16, now);
          g.gain.exponentialRampToValueAtTime(0.0008, now + 0.07);
          src.connect(bp); bp.connect(g); g.connect(this.masterGain);
          src.start(now, 0, 0.08);
        }
        const tick = this.ctx.createOscillator();
        const tg = this.ctx.createGain();
        tick.type = "square";
        tick.frequency.setValueAtTime(1750, now);
        tg.gain.setValueAtTime(0.05, now);
        tg.gain.exponentialRampToValueAtTime(0.0008, now + 0.03);
        tick.connect(tg); tg.connect(this.masterGain);
        tick.start(now); tick.stop(now + 0.035);
        return;
      }

      // Synthesized clean fallback for UI / fine / deliver / collision / unloaded one-shots
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      if (kind === "collision") {
        osc.type = "triangle";
        osc.frequency.setValueAtTime(112, now);
        osc.frequency.exponentialRampToValueAtTime(36, now + 0.18);
        gain.gain.setValueAtTime(0.28, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.20);
      } else if (kind === "fine") {
        osc.type = "sine";
        osc.frequency.setValueAtTime(880, now);
        osc.frequency.setValueAtTime(660, now + 0.08);
        gain.gain.setValueAtTime(0.14, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      } else if (kind === "deliver") {
        osc.type = "sine";
        osc.frequency.setValueAtTime(523.25, now);
        osc.frequency.setValueAtTime(659.25, now + 0.09);
        osc.frequency.setValueAtTime(783.99, now + 0.18);
        gain.gain.setValueAtTime(0.16, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      } else {
        osc.type = "sine";
        osc.frequency.setValueAtTime(640, now);
        gain.gain.setValueAtTime(0.07, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      }
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.36);
    } catch {
      /* ignore transient audio scheduling issues */
    }
  }

  getTelemetry(): AudioTelemetrySnapshot {
    return {
      ...this.lastTelemetry,
      weights: { ...this.lastTelemetry.weights },
      ambience: { ...this.lastTelemetry.ambience },
    };
  }

  setVolume(volume: number): void {
    this.volume = clamp(volume, 0, 1);
    this.lastTelemetry.volume = this.volume;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.lastTelemetry.muted = muted;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  dispose(): void {
    for (const ch of Object.values(this.loops)) {
      if (!ch) continue;
      try { ch.source?.stop(); ch.source?.disconnect(); ch.gain.disconnect(); } catch { /* ignore */ }
    }
    this.loops = {};
    this.buffers.clear();
    try { void this.ctx?.close(); } catch { /* ignore */ }
    this.ctx = null;
    this.masterGain = null;
    this.engineBusFilter = null;
    this.tunnelSendGain = null;
    this.turboOsc = null;
    this.turboBandpass = null;
    this.turboGain = null;
    this.noiseBuffer = null;
  }
}
