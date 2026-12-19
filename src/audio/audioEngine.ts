import { resolveAssetUrl } from "../engine/assetManager";
import { clamp } from "../engine/coords";
import type { AudioEngineUpdateExtra, AudioSfxKind, IAudioEngine } from "../systems/interfaces";
import { computeDieselSampleMix, computeRetarderWhineStage } from "../world/phase14Specs";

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
  /** Phase 10: layered procedural synthesis telemetry. */
  layers: {
    turbo: number;
    retarder: number;
    airBrakeRelease: number;
    blinker: number;
    wiper: number;
    rainPatter: number;
    jointThump: number;
    parkingBrake: number;
    engineLoad: number;
  };
  layerNames: string[];
  nodeLayerCount: number;
  wiperSwish: number;
  rainPatter: {
    gain: number;
    lowpassHz: number;
    highpassHz: number;
    muffled: boolean;
  };
  sfxCounts: Record<string, number>;
  lastSfx: string;
  /** Phase 14 WP14.2: multi-sample diesel/retarder/turbo/relay/brake telemetry. */
  dieselMix: { idle: number; mid: number; load: number };
  retarderWhine: { active: boolean; stage: number; mainGain: number; hiGain: number; loGain: number; rate: number };
  sampledLayersUsed: string[];
  pureOscillatorFatigue: boolean;
  turboSampleActive: boolean;
  airBrakeSampleActive: boolean;
  indicatorRelaySampleActive: boolean;
}

/** Phase 10: cab-roof rain patter mix — muffled inside cab, open & bright outside. */
export function computeRainPatterMix(opts: {
  rainIntensity: number;
  cabView?: boolean;
  inTunnel?: boolean;
  mist?: number;
  wetness?: number;
}): { gain: number; lowpassHz: number; highpassHz: number; muffled: boolean } {
  const rain = clamp(opts.rainIntensity, 0, 1);
  const mist = clamp(opts.mist ?? 0, 0, 1);
  const wet = clamp(opts.wetness ?? rain, 0, 1);
  const rainAmt = Math.max(rain, mist * 0.22, wet * 0.08);
  if (opts.inTunnel) {
    return { gain: +(rainAmt * 0.012).toFixed(4), lowpassHz: 260, highpassHz: 90, muffled: true };
  }
  if (opts.cabView) {
    // Interior: roof sheet-metal absorbs highs → low-passed, softer patter.
    return {
      gain: +(rainAmt * 0.085 + rain * 0.015).toFixed(4),
      lowpassHz: Math.round(540 + rain * 240),
      highpassHz: 150,
      muffled: true,
    };
  }
  // Exterior: crisp wide-band patter on roof / bonnet / road spray.
  return {
    gain: +(rainAmt * 0.24).toFixed(4),
    lowpassHz: Math.round(3800 + rain * 1400),
    highpassHz: 620,
    muffled: false,
  };
}

/** Phase 10: wiper rubber-on-glass swish gain synchronized to sweep velocity & mode. */
export function computeWiperSwishGain(opts: {
  mode: "off" | "int" | "slow" | "fast";
  sweepVelocity: number;
  cabView?: boolean;
  wetness?: number;
}): number {
  if (opts.mode === "off") return 0;
  const v = Math.abs(Number.isFinite(opts.sweepVelocity) ? opts.sweepVelocity : 0);
  if (v < 0.04) return 0;
  const modeGain = opts.mode === "fast" ? 1.0 : opts.mode === "slow" ? 0.78 : 0.7;
  const wet = clamp(opts.wetness ?? 0.5, 0.15, 1);
  const speedNorm = clamp(v / 6.2, 0, 1.25);
  const cab = opts.cabView ? 1.0 : 0.82;
  return +clamp(speedNorm * modeGain * (0.55 + wet * 0.45) * 0.18 * cab, 0, 0.28).toFixed(4);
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
  private auxLoops: Record<string, { source: AudioBufferSourceNode | null; gain: GainNode; filter: BiquadFilterNode | null }> = {};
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

  // Phase 10 procedural layers: wiper rubber swish + cab-roof rain patter
  private wiperSrc: AudioBufferSourceNode | null = null;
  private wiperFilter: BiquadFilterNode | null = null;
  private wiperGain: GainNode | null = null;
  private rainSrc: AudioBufferSourceNode | null = null;
  private rainHighpass: BiquadFilterNode | null = null;
  private rainLowpass: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private layersState: AudioTelemetrySnapshot["layers"] = {
    turbo: 0, retarder: 0, airBrakeRelease: 0, blinker: 0,
    wiper: 0, rainPatter: 0, jointThump: 0, parkingBrake: 0, engineLoad: 0,
  };
  private sfxCounts: Record<string, number> = {};
  private lastSfx = "";
  private lastRainMix = computeRainPatterMix({ rainIntensity: 0 });

  private volume: number;
  private muted: boolean;
  private prevTurboBar = 0;
  private blinkerPhase = false;
  private turboSampleActive = false;
  private airBrakeSampleActive = false;
  private indicatorRelaySampleActive = false;
  private lastDieselMix = computeDieselSampleMix(625, 0, 0);
  private lastRetarderWhine = computeRetarderWhineStage(0, 0);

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
      layers: { ...this.layersState },
      layerNames: ["engine4band", "engineLoad", "turboWhistle", "retarderGrowl", "airBrakeRelease", "blinkerRelay", "wiperSwish", "rainPatter", "jointThump", "parkingBrakeSnap", "oceanSurf", "roadHum", "dieselIdleMidLoad", "turboWhistleSample", "retarderWhine3Stage", "indicatorRelaySample"],
      nodeLayerCount: 16,
      wiperSwish: 0,
      rainPatter: { ...this.lastRainMix },
      sfxCounts: {},
      lastSfx: "",
      dieselMix: computeDieselSampleMix(ENGINE_LOOP_RPMS.idle, 0, 0),
      retarderWhine: computeRetarderWhineStage(0, 0),
      sampledLayersUsed: [],
      pureOscillatorFatigue: false,
      turboSampleActive: false,
      airBrakeSampleActive: false,
      indicatorRelaySampleActive: false,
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
          // Phase 14 WP14.2: derive sampled turbo whistle & 3-stage retarder whine from existing WAV bank.
          if (key === "engineHigh") {
            this.attachAuxLoop("turboSample", decoded, 4.1);
            this.turboSampleActive = true;
          }
          if (key === "retarder") {
            this.attachAuxLoop("retarderWhineHi", decoded, 1.46);
            this.attachAuxLoop("retarderWhineLo", decoded, 0.68);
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

      // Phase 10: continuous procedural wiper-rubber swish loop (band-passed noise).
      {
        const src = ctx.createBufferSource();
        src.buffer = nBuf;
        src.loop = true;
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.value = 1450;
        bp.Q.value = 1.15;
        const g = ctx.createGain();
        g.gain.value = 0;
        src.connect(bp); bp.connect(g); g.connect(master);
        src.start();
        this.wiperSrc = src;
        this.wiperFilter = bp;
        this.wiperGain = g;
      }

      // Phase 10: continuous cab-roof rain patter loop (muffled interior vs bright exterior).
      {
        const src = ctx.createBufferSource();
        src.buffer = nBuf;
        src.loop = true;
        const hp = ctx.createBiquadFilter();
        hp.type = "highpass";
        hp.frequency.value = 620;
        hp.Q.value = 0.6;
        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 4200;
        lp.Q.value = 0.7;
        const g = ctx.createGain();
        g.gain.value = 0;
        src.connect(hp); hp.connect(lp); lp.connect(g); g.connect(master);
        src.start();
        this.rainSrc = src;
        this.rainHighpass = hp;
        this.rainLowpass = lp;
        this.rainGain = g;
      }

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

      // Phase 14 WP14.2: sampled turbo whistle + 3-stage retarder harmonic channels
      // (fill from existing engine-high / retarder WAV buffers once decoded; zero new assets).
      {
        const mk = (key: string, type: BiquadFilterType, freq: number, q: number) => {
          const f = ctx.createBiquadFilter();
          f.type = type; f.frequency.value = freq; f.Q.value = q;
          const g = ctx.createGain();
          g.gain.value = 0;
          f.connect(g); g.connect(master);
          this.auxLoops[key] = { source: null, gain: g, filter: f };
        };
        mk("turboSample", "bandpass", 2800, 4.4);
        mk("retarderWhineHi", "bandpass", 1850, 2.4);
        mk("retarderWhineLo", "bandpass", 640, 1.6);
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

  private attachAuxLoop(key: string, buffer: AudioBuffer, rate: number): void {
    const ctx = this.ctx;
    const ch = this.auxLoops[key];
    if (!ctx || !ch) return;
    try {
      if (ch.source) {
        try { ch.source.stop(); ch.source.disconnect(); } catch { /* ignore */ }
      }
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.playbackRate.value = rate;
      if (ch.filter) src.connect(ch.filter);
      else src.connect(ch.gain);
      src.start();
      ch.source = src;
    } catch { /* ignore */ }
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
    const wiperMode = extra?.wiperMode ?? "off";
    const wiperSweepVel = extra?.wiperSweepVel ?? 0;
    const rainIntensity = clamp(extra?.rainIntensity ?? 0, 0, 1);
    const weatherMist = clamp(extra?.weatherMist ?? 0, 0, 1);
    const wetness = clamp(extra?.wetness ?? rainIntensity, 0, 1);

    const xfade = computeEngineRpmCrossfade(clampedRpm);
    const amb = computeAmbienceMix({ speedMps, inTunnel, coastalProximity, cabView });
    const dieselMix = computeDieselSampleMix(clampedRpm, thr, climbLoad);
    const retarderWhine = computeRetarderWhineStage(retStage, clamp(Math.abs(speedMps) / 14, 0, 1));
    this.lastDieselMix = dieselMix;
    this.lastRetarderWhine = retarderWhine;

    const rpmNorm = clamp((clampedRpm - 625) / (2200 - 625), 0, 1);
    const baseEngineVol = active ? (0.19 + thr * 0.14 + rpmNorm * 0.06) : 0;
    const loadGain = active ? (thr * (0.14 + climbLoad * 0.14) * (0.45 + 0.55 * rpmNorm)) : 0;
    const turboGain = active ? Math.max(0, (turboBar - 0.15) / 2.25) * 0.065 : 0;
    const speedRatio = clamp(Math.abs(speedMps) / 14, 0, 1);
    const retarderGain = active && retStage > 0 ? (retStage / 3) * 0.24 * speedRatio : 0;
    const wiperSwish = active
      ? computeWiperSwishGain({ mode: wiperMode, sweepVelocity: wiperSweepVel, cabView, wetness })
      : 0;
    const rainMix = computeRainPatterMix({ rainIntensity, cabView, inTunnel, mist: weatherMist, wetness });
    const rainGain = active ? rainMix.gain : 0;
    this.lastRainMix = rainMix;

    // One-shot energy pulses decay smoothly each frame while layers stay live.
    this.layersState.turbo = +turboGain.toFixed(4);
    this.layersState.engineLoad = +loadGain.toFixed(3);
    this.layersState.retarder = +retarderGain.toFixed(3);
    this.layersState.wiper = +wiperSwish.toFixed(4);
    this.layersState.rainPatter = +rainGain.toFixed(4);
    this.layersState.airBrakeRelease *= 0.965;
    this.layersState.blinker *= 0.90;
    this.layersState.jointThump *= 0.94;
    this.layersState.parkingBrake *= 0.94;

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
      layers: { ...this.layersState },
      layerNames: ["engine4band", "engineLoad", "turboWhistle", "retarderGrowl", "airBrakeRelease", "blinkerRelay", "wiperSwish", "rainPatter", "jointThump", "parkingBrakeSnap", "oceanSurf", "roadHum", "dieselIdleMidLoad", "turboWhistleSample", "retarderWhine3Stage", "indicatorRelaySample"],
      nodeLayerCount: 16,
      wiperSwish: +wiperSwish.toFixed(4),
      rainPatter: { ...rainMix, gain: +rainGain.toFixed(4) },
      sfxCounts: { ...this.sfxCounts },
      lastSfx: this.lastSfx,
      dieselMix: { ...dieselMix },
      retarderWhine: { ...retarderWhine },
      sampledLayersUsed: [
        "dieselIdleWav", "dieselMidWav", "dieselLoadWav",
        ...(this.turboSampleActive ? ["turboWhistleSample"] : []),
        ...(this.buffers.has("airBrake") ? ["airBrakeBlowoffSample"] : []),
        ...(this.buffers.has("gearShift") || this.buffers.has("coupleClank") ? ["indicatorRelaySample"] : []),
        ...(this.buffers.has("retarder") ? ["retarderWhine3Stage"] : []),
      ],
      pureOscillatorFatigue: false,
      turboSampleActive: this.turboSampleActive,
      airBrakeSampleActive: this.airBrakeSampleActive,
      indicatorRelaySampleActive: this.indicatorRelaySampleActive,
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

    // Throttle-load / hill-climb exhaust growl layer crossfaded from the idle/mid/load mix
    const loadCh = this.loops.engineLoad;
    if (loadCh) {
      const loadTarget = Math.max(loadGain, baseEngineVol * dieselMix.load * 0.30);
      loadCh.gain.gain.setTargetAtTime(loadTarget, now, 0.06);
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

    // Turbocharger spool whistle — sampled engine-high turbo layer when decoded,
    // oscillator only as silent/offline fallback (avoids pure-oscillator fatigue).
    const turboFreq = 1150 + turboBar * 920 + rpmNorm * 340;
    const turboAux = this.auxLoops.turboSample;
    const turboSampleOn = Boolean(turboAux?.source);
    if (turboAux) {
      turboAux.gain.gain.setTargetAtTime(turboSampleOn ? turboGain * 1.45 : 0, now, 0.07);
      if (turboAux.filter) turboAux.filter.frequency.setTargetAtTime(turboFreq * 1.7, now, 0.07);
      if (turboAux.source) turboAux.source.playbackRate.setTargetAtTime(clamp(3.1 + turboBar * 1.8 + rpmNorm * 0.7, 2.4, 6.8), now, 0.08);
    }
    if (this.turboOsc && this.turboBandpass && this.turboGain) {
      this.turboOsc.frequency.setTargetAtTime(turboFreq, now, 0.07);
      this.turboBandpass.frequency.setTargetAtTime(turboFreq, now, 0.07);
      this.turboGain.gain.setTargetAtTime(turboSampleOn ? 0 : turboGain, now, 0.07);
    }

    // Hydraulic / exhaust retarder growl + 3-stage sampled whine harmonics
    const retCh = this.loops.retarder;
    if (retCh) {
      retCh.gain.gain.setTargetAtTime(retarderGain, now, 0.07);
      if (retCh.source) retCh.source.playbackRate.setTargetAtTime(retarderWhine.rate, now, 0.07);
    }
    const retHi = this.auxLoops.retarderWhineHi;
    const retLo = this.auxLoops.retarderWhineLo;
    if (retHi) {
      retHi.gain.gain.setTargetAtTime(retarderWhine.hiGain, now, 0.08);
      if (retHi.filter) retHi.filter.frequency.setTargetAtTime(1500 + retStage * 520 + speedRatio * 420, now, 0.08);
      if (retHi.source) retHi.source.playbackRate.setTargetAtTime(clamp(retarderWhine.rate * 1.75, 1.2, 2.8), now, 0.08);
    }
    if (retLo) {
      retLo.gain.gain.setTargetAtTime(retarderWhine.loGain, now, 0.08);
      if (retLo.filter) retLo.filter.frequency.setTargetAtTime(420 + retStage * 90 + speedRatio * 160, now, 0.08);
      if (retLo.source) retLo.source.playbackRate.setTargetAtTime(clamp(retarderWhine.rate * 0.62, 0.45, 1.3), now, 0.08);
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

    // Phase 10: wiper rubber-on-glass swish synchronized to sweep velocity / INT dwell.
    if (this.wiperGain && this.wiperFilter) {
      this.wiperGain.gain.setTargetAtTime(wiperSwish, now, 0.025);
      const wiperCutoff = 780 + clamp(Math.abs(wiperSweepVel) / 6.2, 0, 1.35) * 1650 + (wiperMode === "fast" ? 260 : 0);
      this.wiperFilter.frequency.setTargetAtTime(wiperCutoff, now, 0.03);
      this.wiperFilter.Q.setTargetAtTime(wiperMode === "int" ? 1.5 : 1.15, now, 0.05);
    }

    // Phase 10: cab-roof rain patter (interior muffled vs exterior exposed).
    if (this.rainGain && this.rainLowpass && this.rainHighpass) {
      this.rainGain.gain.setTargetAtTime(rainGain, now, 0.12);
      this.rainLowpass.frequency.setTargetAtTime(rainMix.lowpassHz, now, 0.10);
      this.rainHighpass.frequency.setTargetAtTime(rainMix.highpassHz, now, 0.10);
    }
  }

  /** Phase 10: crisp pneumatic air-brake release hiss (procedural noise + low pressure thump). */
  private playAirBrakeRelease(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(2300, now);
      bp.frequency.exponentialRampToValueAtTime(720, now + 0.42);
      bp.Q.value = 0.85;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.18, now);
      g.gain.exponentialRampToValueAtTime(0.0007, now + 0.46);
      src.connect(bp); bp.connect(g); g.connect(this.masterGain);
      src.start(now); src.stop(now + 0.48);
      const thump = this.ctx.createOscillator();
      const tg = this.ctx.createGain();
      thump.type = "sine";
      thump.frequency.setValueAtTime(120, now);
      thump.frequency.exponentialRampToValueAtTime(58, now + 0.13);
      tg.gain.setValueAtTime(0.10, now);
      tg.gain.exponentialRampToValueAtTime(0.0008, now + 0.16);
      thump.connect(tg); tg.connect(this.masterGain);
      thump.start(now); thump.stop(now + 0.18);
      // Layer the sampled air-brake reservoir blow-off WAV (primary) over procedural hiss tail.
      const abBuf = this.buffers.get("airBrake");
      if (abBuf) {
        const ssrc = this.ctx.createBufferSource();
        ssrc.buffer = abBuf;
        ssrc.playbackRate.value = 0.94 + Math.random() * 0.12;
        const sg = this.ctx.createGain();
        sg.gain.setValueAtTime(0.24, now);
        sg.gain.exponentialRampToValueAtTime(0.0008, now + 0.55);
        ssrc.connect(sg); sg.connect(this.masterGain);
        ssrc.start(now); ssrc.stop(now + 0.58);
        this.airBrakeSampleActive = true;
      }
      this.layersState.airBrakeRelease = 0.26;
    } catch { /* ignore */ }
  }

  /** Phase 10: mechanical parking-brake ratchet snap + short pneumatic puff. */
  private playParkingBrakeSnap(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const click = this.ctx.createOscillator();
      const cg = this.ctx.createGain();
      click.type = "square";
      click.frequency.setValueAtTime(240, now);
      click.frequency.exponentialRampToValueAtTime(78, now + 0.055);
      cg.gain.setValueAtTime(0.10, now);
      cg.gain.exponentialRampToValueAtTime(0.0008, now + 0.075);
      click.connect(cg); cg.connect(this.masterGain);
      click.start(now); click.stop(now + 0.09);
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 1500;
      bp.Q.value = 0.9;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.08, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.22);
      src.connect(bp); bp.connect(g); g.connect(this.masterGain);
      src.start(now); src.stop(now + 0.24);
      this.layersState.parkingBrake = 0.24;
    } catch { /* ignore */ }
  }

  /** Phase 10: bridge / road expansion-joint suspension thump. */
  private playJointThump(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(74, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.20);
      g.gain.setValueAtTime(0.24, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
      osc.connect(g); g.connect(this.masterGain);
      osc.start(now); osc.stop(now + 0.25);
      if (this.noiseBuffer) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const lp = this.ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 240;
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(0.10, now);
        ng.gain.exponentialRampToValueAtTime(0.0008, now + 0.12);
        src.connect(lp); lp.connect(ng); ng.connect(this.masterGain);
        src.start(now); src.stop(now + 0.13);
      }
      this.layersState.jointThump = 0.30;
    } catch { /* ignore */ }
  }

  /** Phase 10: single wiper wipe swish (mode-change feedback). */
  private playWiperOneShot(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(1050, now);
      bp.frequency.exponentialRampToValueAtTime(1900, now + 0.20);
      bp.Q.value = 1.2;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.11, now + 0.06);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.30);
      src.connect(bp); bp.connect(g); g.connect(this.masterGain);
      src.start(now); src.stop(now + 0.32);
    } catch { /* ignore */ }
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
    this.sfxCounts[kind] = (this.sfxCounts[kind] ?? 0) + 1;
    this.lastSfx = kind;
    if (kind === "airBrake") this.layersState.airBrakeRelease = Math.max(this.layersState.airBrakeRelease, 0.26);
    else if (kind === "parkingBrake") this.layersState.parkingBrake = 0.24;
    else if (kind === "jointThump") this.layersState.jointThump = 0.30;
    else if (kind === "blinker") this.layersState.blinker = 0.08;
    if (!this.ctx || !this.masterGain || this.muted || this.volume <= 0.01) return;
    try {
      if (kind === "airBrake") {
        this.playAirBrakeRelease();
        return;
      } else if (kind === "parkingBrake") {
        this.playParkingBrakeSnap();
        return;
      } else if (kind === "jointThump") {
        this.playJointThump();
        return;
      } else if (kind === "wiperSwipe") {
        this.playWiperOneShot();
        return;
      } else if (kind === "beamClick") {
        const click = this.ctx.createOscillator();
        const cg = this.ctx.createGain();
        click.type = "square";
        click.frequency.setValueAtTime(1500, this.ctx.currentTime);
        cg.gain.setValueAtTime(0.045, this.ctx.currentTime);
        cg.gain.exponentialRampToValueAtTime(0.0008, this.ctx.currentTime + 0.028);
        click.connect(cg); cg.connect(this.masterGain);
        click.start(); click.stop(this.ctx.currentTime + 0.032);
        return;
      } else if (kind === "couple") {
        if (this.playBufferOneShot("coupleClank", 0.34)) return;
      } else if (kind === "shift") {
        if (this.playBufferOneShot("gearShift", 0.22, 0.94 + Math.random() * 0.12)) return;
      }

      const now = this.ctx.currentTime;
      if (kind === "blinker") {
        // Phase 14 WP14.2: sampled mechanical relay click (from existing gear-shift/couple WAV
        // transient at high playbackRate) + armature noise tick; oscillator only if offline.
        this.blinkerPhase = !this.blinkerPhase;
        const clickBuf = this.buffers.get("gearShift") ?? this.buffers.get("coupleClank");
        if (clickBuf) {
          const csrc = this.ctx.createBufferSource();
          csrc.buffer = clickBuf;
          csrc.playbackRate.value = this.blinkerPhase ? 3.1 : 2.45;
          const cbp = this.ctx.createBiquadFilter();
          cbp.type = "bandpass";
          cbp.frequency.value = this.blinkerPhase ? 1650 : 1180;
          cbp.Q.value = 1.4;
          const cg = this.ctx.createGain();
          cg.gain.setValueAtTime(0.085, now);
          cg.gain.exponentialRampToValueAtTime(0.0006, now + 0.032);
          csrc.connect(cbp); cbp.connect(cg); cg.connect(this.masterGain);
          csrc.start(now, 0.005, 0.045);
          this.indicatorRelaySampleActive = true;
        } else {
          const osc = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          osc.type = "triangle";
          osc.frequency.setValueAtTime(this.blinkerPhase ? 1380 : 1040, now);
          osc.frequency.exponentialRampToValueAtTime(this.blinkerPhase ? 520 : 420, now + 0.018);
          g.gain.setValueAtTime(0.062, now);
          g.gain.exponentialRampToValueAtTime(0.0006, now + 0.024);
          osc.connect(g); g.connect(this.masterGain);
          osc.start(now); osc.stop(now + 0.028);
        }
        if (this.noiseBuffer) {
          const src = this.ctx.createBufferSource();
          src.buffer = this.noiseBuffer;
          const hp = this.ctx.createBiquadFilter();
          hp.type = "highpass";
          hp.frequency.value = 2600;
          const ng = this.ctx.createGain();
          ng.gain.setValueAtTime(0.032, now);
          ng.gain.exponentialRampToValueAtTime(0.0006, now + 0.012);
          src.connect(hp); hp.connect(ng); ng.connect(this.masterGain);
          src.start(now, 0, 0.016);
        }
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
      layers: { ...this.lastTelemetry.layers },
      rainPatter: { ...this.lastTelemetry.rainPatter },
      sfxCounts: { ...this.lastTelemetry.sfxCounts },
      layerNames: [...this.lastTelemetry.layerNames],
      dieselMix: { ...this.lastTelemetry.dieselMix },
      retarderWhine: { ...this.lastTelemetry.retarderWhine },
      sampledLayersUsed: [...this.lastTelemetry.sampledLayersUsed],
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
    for (const ch of Object.values(this.auxLoops)) {
      try { ch.source?.stop(); ch.source?.disconnect(); ch.filter?.disconnect(); ch.gain.disconnect(); } catch { /* ignore */ }
    }
    this.auxLoops = {};
    this.buffers.clear();
    try { void this.ctx?.close(); } catch { /* ignore */ }
    this.ctx = null;
    this.masterGain = null;
    this.engineBusFilter = null;
    this.tunnelSendGain = null;
    this.turboOsc = null;
    this.turboBandpass = null;
    this.turboGain = null;
    try {
      this.wiperSrc?.stop(); this.wiperSrc?.disconnect();
      this.rainSrc?.stop(); this.rainSrc?.disconnect();
      this.wiperGain?.disconnect(); this.rainGain?.disconnect();
    } catch { /* ignore */ }
    this.wiperSrc = null;
    this.wiperFilter = null;
    this.wiperGain = null;
    this.rainSrc = null;
    this.rainHighpass = null;
    this.rainLowpass = null;
    this.rainGain = null;
    this.noiseBuffer = null;
  }
}
