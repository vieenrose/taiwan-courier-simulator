/**
 * M10.1 Procedural WebAudio / Foley 7-Bus Engine (`src/courier/m10WebAudioEngine.ts`).
 *
 * Strictly zero binary audio files (100% procedural synthesis driven by the locked pure-TS
 * `src/courier/m10/m10EngineAndWeatherSynth.ts` & `src/courier/m10/m10FoleyAndCabAudioMixer.ts`).
 *
 * Features:
 *  - Live `AudioContext` 7-bus graph (`master`, `engine`, `weather`, `reefer`, `foley`, `ui`, `ambience`)
 *  - 4-tier powertrain synthesis (`T0` CVT buzz, `T1` 1.5L van, `T2A`/`T2B` 3.5t turbodiesel + turbo whistle + exhaust brake)
 *  - Continuous rain patter, phase-synced wiper sweep, crosswind & 玉長隧道 portal Venturi roar,
 *    procedural tunnel convolver reverb, hydroplaning tire hiss
 *  - M8/M10 dual-zone reefer compressor/fan hum with 220V shore-power 0 kW alternator isolation
 *  - All 14 `FoleyCueId` recipes with deterministic `<= 16` voice pool cap
 *  - 1P closed-cab (`1350 Hz`) vs window-ajar (`4200 Hz`) vs on-foot open-air (`18000 Hz`) low-pass filter
 *  - Lobby ducking (`0.28`), pause muting (`0.0`), and autoplay unlock state machine
 *  - Real `OfflineAudioContext` PCM probe (`renderOfflineAcousticProbe`, >= 0.25 s, 44100 Hz)
 */

import {
  AUDIO_BUS_IDS,
  MAX_ACTIVE_VOICES,
  type AcousticTelemetrySnapshot,
  type AudioBusId,
  type AudioBusSettings,
  type AudioPresetId,
  type AudioSceneMode,
  type AutoplayUnlockStage,
  type EngineSynthInput,
  type EngineSynthSnapshot,
  type FoleyCueId,
  type ListenerPerspective,
  type NoiseColor,
  type VoicePoolState,
  type WeatherReeferSynthInput,
  type WeatherReeferSynthSnapshot,
} from "./m10/m10Types.ts";
import {
  computeTotalCombustionLoadKw,
  solveEngineSynth,
  solveWeatherAndReeferSynth,
} from "./m10/m10EngineAndWeatherSynth.ts";
import {
  FOLEY_CUE_RECIPES,
  createDefaultAudioBusSettings,
  createInitialVoicePoolState,
  mixCabAudioTelemetry,
  pruneExpiredVoices,
  resolvePerspectiveAcousticFilter,
  resolveSceneDuckingGain,
  stepAutoplayUnlockState,
  triggerFoleyCue,
} from "./m10/m10FoleyAndCabAudioMixer.ts";

export interface OfflineAcousticProbeResult {
  readonly rms: number;
  readonly peak: number;
  readonly nanCount: number;
  readonly sampleFrames: number;
  readonly sampleRate: number;
  readonly durationSec: number;
  readonly usedOfflineAudioContext: boolean;
}

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return val < min ? min : val > max ? max : val;
}

function fillNoiseBuffer(
  buffer: AudioBuffer,
  color: NoiseColor,
  seed: number,
): void {
  const data = buffer.getChannelData(0);
  let s = seed >>> 0;
  const nextRand = (): number => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return (s / 0xffffffff) * 2 - 1;
  };

  let b0 = 0, b1 = 0, b2 = 0, brown = 0;
  for (let i = 0; i < data.length; i++) {
    const white = nextRand();
    if (color === "white") {
      data[i] = white * 0.65;
    } else if (color === "pink") {
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = clamp((b0 + b1 + b2 + white * 0.18) * 1.4, -0.98, 0.98);
    } else {
      brown = (brown + 0.035 * white) / 1.035;
      data[i] = clamp(brown * 2.8, -0.98, 0.98);
    }
  }
}

function buildImpulseResponseBuffer(
  ctx: BaseAudioContext,
  durationSec: number,
  seed = 10023,
): AudioBuffer {
  const len = Math.max(256, Math.floor(ctx.sampleRate * durationSec));
  const ir = ctx.createBuffer(2, len, ctx.sampleRate);
  let s = seed >>> 0;
  const nextRand = (): number => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return (s / 0xffffffff) * 2 - 1;
  };
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const env = Math.pow(1 - t, 2.4);
      d[i] = nextRand() * env * 0.45;
    }
  }
  return ir;
}

export class M10WebAudioEngine {
  private ctx: AudioContext | null = null;
  private busGains: Partial<Record<AudioBusId, GainNode>> = {};
  private perspectiveLowpass: BiquadFilterNode | null = null;
  private tunnelReverb: ConvolverNode | null = null;
  private tunnelReverbGain: GainNode | null = null;
  private noiseBuffers: Partial<Record<NoiseColor, AudioBuffer>> = {};

  // Continuous oscillators & loops
  private engineOscs: OscillatorNode[] = [];
  private engineOscGains: GainNode[] = [];
  private engineFilter: BiquadFilterNode | null = null;
  private engineMainGain: GainNode | null = null;
  private turboOsc: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;
  private rainSource: AudioBufferSourceNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private windSource: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private hissSource: AudioBufferSourceNode | null = null;
  private hissFilter: BiquadFilterNode | null = null;
  private hissGain: GainNode | null = null;
  private reeferCompOsc: OscillatorNode | null = null;
  private reeferFanOsc: OscillatorNode | null = null;
  private reeferGain: GainNode | null = null;

  private settings: AudioBusSettings = createDefaultAudioBusSettings("balanced_cab");
  private voicePool: VoicePoolState = createInitialVoicePoolState();
  private perspective: ListenerPerspective = "cab_1p_closed";
  private sceneMode: AudioSceneMode = "lobby_ducked";
  private autoplayStage: AutoplayUnlockStage = "locked_suspended";
  private lastEngine: EngineSynthSnapshot;
  private lastWeather: WeatherReeferSynthSnapshot;
  private lastTelemetry: AcousticTelemetrySnapshot;
  private lastCueId: FoleyCueId | null = null;
  private tickMs = 0;
  private tickCount = 0;
  private disposed = false;

  constructor(initialSettings?: AudioBusSettings) {
    if (initialSettings) {
      this.settings = initialSettings;
    }
    this.lastEngine = solveEngineSynth({
      tier: "T1",
      speedKmh: 0,
      rpm: 760,
      throttle01: 0,
      cargoLoad01: 0.25,
      gear: 0,
      gradePct: 0,
      exhaustBrakeRequested: false,
      tick: 0,
    });
    this.lastWeather = solveWeatherAndReeferSynth({
      rainfallMmPerHr: 0,
      wiperCpm: 0,
      wiperPhase01: 0,
      crosswindN: 0,
      tunnelDepth01: 0,
      portalProximity01: 0,
      waterFilmMm: 0,
      speedKmh: 0,
      reeferActive: false,
      compressorLoadKw: 0,
      shorePowerConnected: false,
      tick: 0,
    });
    this.lastTelemetry = mixCabAudioTelemetry({
      engine: this.lastEngine,
      weatherReefer: this.lastWeather,
      voicePool: this.voicePool,
      settings: this.settings,
      perspective: this.perspective,
      sceneMode: this.sceneMode,
      autoplayStage: this.autoplayStage,
    });
  }

  /** Lazily construct the 7-bus live WebAudio graph upon first user gesture. */
  ensureLiveGraph(): boolean {
    if (this.disposed) return false;
    if (this.ctx) return true;
    const AudioCtor =
      typeof window !== "undefined"
        ? (window.AudioContext ??
            (window as unknown as { webkitAudioContext?: typeof AudioContext })
              .webkitAudioContext)
        : undefined;
    if (!AudioCtor) return false;

    try {
      const ctx = new AudioCtor();
      this.ctx = ctx;

      // Build deterministic procedural noise buffers (zero external files!)
      const bufLen = Math.floor(ctx.sampleRate * 1.5);
      for (const [color, seed] of [
        ["white", 101],
        ["pink", 202],
        ["brown", 303],
      ] as const) {
        const b = ctx.createBuffer(1, bufLen, ctx.sampleRate);
        fillNoiseBuffer(b, color, seed);
        this.noiseBuffers[color] = b;
      }

      // 7-bus gain topology
      const master = ctx.createGain();
      master.gain.value = 0;
      master.connect(ctx.destination);
      this.busGains.master = master;

      const perspLp = ctx.createBiquadFilter();
      perspLp.type = "lowpass";
      perspLp.frequency.value = resolvePerspectiveAcousticFilter(this.perspective).lowpassCutoffHz;
      perspLp.Q.value = 0.72;
      perspLp.connect(master);
      this.perspectiveLowpass = perspLp;

      const reverb = ctx.createConvolver();
      reverb.buffer = buildImpulseResponseBuffer(ctx, 1.45, 707);
      const reverbGain = ctx.createGain();
      reverbGain.gain.value = 0;
      reverb.connect(reverbGain);
      reverbGain.connect(master);
      this.tunnelReverb = reverb;
      this.tunnelReverbGain = reverbGain;

      for (const busId of AUDIO_BUS_IDS) {
        if (busId === "master") continue;
        const g = ctx.createGain();
        g.gain.value = this.settings.busVolumes[busId];
        // UI bus bypasses cab shell lowpass so PDA / COD chimes stay crisp
        if (busId === "ui") {
          g.connect(master);
        } else {
          g.connect(perspLp);
          if (busId === "engine" || busId === "weather" || busId === "foley") {
            g.connect(reverb);
          }
        }
        this.busGains[busId] = g;
      }

      // Continuous Engine Voice (4 harmonic partials + turbo whistle)
      const engFilter = ctx.createBiquadFilter();
      engFilter.type = "lowpass";
      engFilter.frequency.value = 1100;
      const engGain = ctx.createGain();
      engGain.gain.value = 0;
      engFilter.connect(engGain);
      engGain.connect(this.busGains.engine!);
      this.engineFilter = engFilter;
      this.engineMainGain = engGain;

      for (let i = 0; i < 4; i++) {
        const osc = ctx.createOscillator();
        osc.type = i === 0 ? "sawtooth" : i === 1 ? "triangle" : "square";
        osc.frequency.value = 40 * (i + 1);
        const og = ctx.createGain();
        og.gain.value = 0;
        osc.connect(og);
        og.connect(engFilter);
        osc.start();
        this.engineOscs.push(osc);
        this.engineOscGains.push(og);
      }

      const turbo = ctx.createOscillator();
      turbo.type = "sine";
      turbo.frequency.value = 2100;
      const turboG = ctx.createGain();
      turboG.gain.value = 0;
      turbo.connect(turboG);
      turboG.connect(this.busGains.engine!);
      turbo.start();
      this.turboOsc = turbo;
      this.turboGain = turboG;

      // Continuous Weather Loops (rain patter, wind roar, hydroplaning hiss)
      const mkLoop = (color: NoiseColor, type: BiquadFilterType, freq: number, q: number) => {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffers[color]!;
        src.loop = true;
        const flt = ctx.createBiquadFilter();
        flt.type = type;
        flt.frequency.value = freq;
        flt.Q.value = q;
        const gn = ctx.createGain();
        gn.gain.value = 0;
        src.connect(flt);
        flt.connect(gn);
        gn.connect(this.busGains.weather!);
        src.start();
        return { src, flt, gn };
      };
      const rain = mkLoop("pink", "bandpass", 1500, 0.9);
      this.rainSource = rain.src;
      this.rainFilter = rain.flt;
      this.rainGain = rain.gn;

      const wind = mkLoop("brown", "bandpass", 420, 0.75);
      this.windSource = wind.src;
      this.windFilter = wind.flt;
      this.windGain = wind.gn;

      const hiss = mkLoop("white", "highpass", 2200, 0.7);
      this.hissSource = hiss.src;
      this.hissFilter = hiss.flt;
      this.hissGain = hiss.gn;

      // Dual-zone reefer hum (scroll compressor + condenser fan)
      const rfGain = ctx.createGain();
      rfGain.gain.value = 0;
      rfGain.connect(this.busGains.reefer!);
      const comp = ctx.createOscillator();
      comp.type = "triangle";
      comp.frequency.value = 60;
      const compG = ctx.createGain();
      compG.gain.value = 0.55;
      comp.connect(compG);
      compG.connect(rfGain);
      comp.start();
      const fan = ctx.createOscillator();
      fan.type = "sawtooth";
      fan.frequency.value = 140;
      const fanG = ctx.createGain();
      fanG.gain.value = 0.22;
      fan.connect(fanG);
      fanG.connect(rfGain);
      fan.start();
      this.reeferCompOsc = comp;
      this.reeferFanOsc = fan;
      this.reeferGain = rfGain;

      return true;
    } catch {
      return false;
    }
  }

  unlockFromUserGesture(): AutoplayUnlockStage {
    this.autoplayStage = stepAutoplayUnlockState(this.autoplayStage, "user_gesture_received");
    const hasGraph = this.ensureLiveGraph();
    if (hasGraph && this.ctx) {
      if (this.ctx.state === "running") {
        this.autoplayStage = stepAutoplayUnlockState(this.autoplayStage, "audio_graph_resumed");
      } else {
        this.ctx.resume().then(() => {
          this.autoplayStage = stepAutoplayUnlockState(this.autoplayStage, "audio_graph_resumed");
        }).catch(() => { /* keep gesture_pending until next gesture */ });
      }
    }
    this.refreshTelemetry();
    return this.autoplayStage;
  }

  setSettings(next: AudioBusSettings): void {
    this.settings = {
      preset: next.preset,
      masterMuted: next.masterMuted,
      busVolumes: { ...next.busVolumes },
      busMuted: { ...next.busMuted },
    };
    this.applyGainTargets();
    this.refreshTelemetry();
  }

  setPreset(preset: AudioPresetId): AudioBusSettings {
    const def = createDefaultAudioBusSettings(preset);
    this.setSettings({
      ...def,
      masterMuted: this.settings.masterMuted,
    });
    return this.settings;
  }

  setBusVolume(busId: AudioBusId, volume01: number): AudioBusSettings {
    this.setSettings({
      ...this.settings,
      busVolumes: {
        ...this.settings.busVolumes,
        [busId]: clamp(volume01, 0, 1),
      },
    });
    return this.settings;
  }

  setBusMuted(busId: AudioBusId, muted: boolean): AudioBusSettings {
    this.setSettings({
      ...this.settings,
      busMuted: {
        ...this.settings.busMuted,
        [busId]: muted,
      },
    });
    return this.settings;
  }

  setMasterMuted(muted: boolean): AudioBusSettings {
    this.setSettings({
      ...this.settings,
      masterMuted: muted,
    });
    return this.settings;
  }

  getSettings(): AudioBusSettings {
    return this.settings;
  }

  setPerspective(mode: ListenerPerspective): void {
    this.perspective = mode;
    if (this.ctx && this.perspectiveLowpass) {
      const f = resolvePerspectiveAcousticFilter(mode);
      this.perspectiveLowpass.frequency.setTargetAtTime(f.lowpassCutoffHz, this.ctx.currentTime, 0.06);
    }
    this.refreshTelemetry();
  }

  setSceneMode(mode: AudioSceneMode): void {
    this.sceneMode = mode;
    this.applyGainTargets();
    this.refreshTelemetry();
  }

  /** Step continuous engine/weather/reefer DSP parameters & voice expiration. */
  step(
    dtSec: number,
    engineInput: EngineSynthInput,
    weatherInput: WeatherReeferSynthInput,
  ): AcousticTelemetrySnapshot {
    const safeDt = clamp(dtSec, 0.001, 0.25);
    this.tickMs += safeDt * 1000;
    this.tickCount += 1;

    this.voicePool = pruneExpiredVoices(this.voicePool, this.tickMs);
    this.lastEngine = solveEngineSynth({ ...engineInput, tick: this.tickCount });
    this.lastWeather = solveWeatherAndReeferSynth({ ...weatherInput, tick: this.tickCount });
    this.applyGainTargets();
    return this.refreshTelemetry();
  }

  /** Trigger one of the 14 procedural Foley cues with deterministic `<= 16` voice cap. */
  triggerCue(cueId: FoleyCueId, gainScale = 1.0): VoicePoolState {
    this.voicePool = triggerFoleyCue(this.voicePool, cueId, this.tickMs, gainScale);
    this.lastCueId = cueId;
    if (this.ctx && this.ctx.state === "running" && !this.settings.masterMuted) {
      this.scheduleLiveCue(cueId, gainScale);
    }
    this.refreshTelemetry();
    return this.voicePool;
  }

  private scheduleLiveCue(cueId: FoleyCueId, gainScale: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const recipe = FOLEY_CUE_RECIPES[cueId];
    const targetBus = this.busGains[recipe.targetBus] ?? this.busGains.foley;
    if (!targetBus) return;
    const now = ctx.currentTime;
    const durS = recipe.envelope.durationMs / 1000;
    const atkS = recipe.envelope.attackMs / 1000;
    const decS = recipe.envelope.decayMs / 1000;
    const pk = clamp(recipe.peakGain * gainScale, 0, 1) * 0.35;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(pk, now + Math.max(0.002, atkS));
    env.gain.linearRampToValueAtTime(
      Math.max(0.0001, pk * recipe.envelope.sustainLevel01),
      now + Math.max(0.004, atkS + decS),
    );
    env.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(0.015, durS));
    env.connect(targetBus);

    // Oscillator tone component
    const osc = ctx.createOscillator();
    osc.type = recipe.oscillator.waveform;
    osc.frequency.setValueAtTime(Math.max(20, recipe.oscillator.startHz), now);
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(20, recipe.oscillator.endHz),
      now + Math.max(0.01, durS),
    );
    const oscMix = ctx.createGain();
    oscMix.gain.value = 1 - recipe.noiseFilter.noiseMix01 * 0.65;
    osc.connect(oscMix);
    oscMix.connect(env);
    osc.start(now);
    osc.stop(now + durS + 0.03);

    // Filtered noise transient component
    const buf = this.noiseBuffers[recipe.noiseFilter.color];
    if (buf && recipe.noiseFilter.noiseMix01 > 0.01) {
      const ns = ctx.createBufferSource();
      ns.buffer = buf;
      const flt = ctx.createBiquadFilter();
      flt.type = recipe.noiseFilter.filterMode;
      flt.frequency.value = recipe.noiseFilter.centerHz;
      flt.Q.value = recipe.noiseFilter.qFactor;
      const nsMix = ctx.createGain();
      nsMix.gain.value = recipe.noiseFilter.noiseMix01;
      ns.connect(flt);
      flt.connect(nsMix);
      nsMix.connect(env);
      ns.start(now);
      ns.stop(now + durS + 0.03);
    }
  }

  private applyGainTargets(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const duck = resolveSceneDuckingGain(this.sceneMode);
    const masterGain =
      this.settings.masterMuted || this.settings.busMuted.master
        ? 0
        : this.settings.busVolumes.master * duck;

    this.busGains.master?.gain.setTargetAtTime(masterGain, t, 0.04);
    for (const busId of AUDIO_BUS_IDS) {
      if (busId === "master") continue;
      const g = this.busGains[busId];
      if (!g) continue;
      g.gain.setTargetAtTime(
        this.settings.busMuted[busId] ? 0 : this.settings.busVolumes[busId],
        t,
        0.04,
      );
    }

    const persp = resolvePerspectiveAcousticFilter(this.perspective);
    this.perspectiveLowpass?.frequency.setTargetAtTime(persp.lowpassCutoffHz, t, 0.06);
    this.tunnelReverbGain?.gain.setTargetAtTime(this.lastWeather.tunnelReverbWet * 0.55, t, 0.08);

    // Engine partials
    this.engineFilter?.frequency.setTargetAtTime(this.lastEngine.lowpassCutoffHz, t, 0.05);
    this.engineMainGain?.gain.setTargetAtTime(this.lastEngine.masterEngineGain * 0.22, t, 0.05);
    this.engineOscs.forEach((osc, i) => {
      const part = this.lastEngine.harmonics[i];
      const gn = this.engineOscGains[i];
      if (part && gn) {
        if (osc.type !== part.waveform) osc.type = part.waveform;
        osc.frequency.setTargetAtTime(
          clamp(this.lastEngine.fundamentalHz * part.orderRatio, 18, 8000),
          t,
          0.03,
        );
        osc.detune.setTargetAtTime(part.detuneCents, t, 0.05);
        gn.gain.setTargetAtTime(part.gain, t, 0.04);
      } else if (gn) {
        gn.gain.setTargetAtTime(0, t, 0.04);
      }
    });
    if (this.turboOsc && this.turboGain) {
      this.turboOsc.frequency.setTargetAtTime(
        Math.max(400, this.lastEngine.turboWhistleHz),
        t,
        0.05,
      );
      this.turboGain.gain.setTargetAtTime(this.lastEngine.turboWhistleGain * 0.08, t, 0.05);
    }

    // Weather loops
    this.rainFilter?.frequency.setTargetAtTime(this.lastWeather.rainBandpassCutoffHz, t, 0.06);
    this.rainGain?.gain.setTargetAtTime(this.lastWeather.rainPatterGain * 0.16, t, 0.06);
    this.windGain?.gain.setTargetAtTime(
      Math.min(0.28, (this.lastWeather.windRoarGain + this.lastWeather.portalRoarGain * 0.65) * 0.18),
      t,
      0.06,
    );
    this.hissFilter?.frequency.setTargetAtTime(this.lastWeather.hydroplaneHighpassHz, t, 0.06);
    this.hissGain?.gain.setTargetAtTime(this.lastWeather.hydroplaneHissGain * 0.14, t, 0.05);

    // Dual-zone reefer hum
    if (this.reeferCompOsc && this.reeferFanOsc && this.reeferGain) {
      if (this.lastWeather.compressorHz > 0) {
        this.reeferCompOsc.frequency.setTargetAtTime(this.lastWeather.compressorHz, t, 0.08);
        this.reeferFanOsc.frequency.setTargetAtTime(this.lastWeather.condenserFanHz, t, 0.08);
      }
      this.reeferGain.gain.setTargetAtTime(this.lastWeather.reeferHumGain * 0.12, t, 0.08);
    }
  }

  private refreshTelemetry(): AcousticTelemetrySnapshot {
    this.lastTelemetry = mixCabAudioTelemetry({
      engine: this.lastEngine,
      weatherReefer: this.lastWeather,
      voicePool: this.voicePool,
      settings: this.settings,
      perspective: this.perspective,
      sceneMode: this.sceneMode,
      autoplayStage: this.autoplayStage,
    });
    return this.lastTelemetry;
  }

  getTelemetry(): AcousticTelemetrySnapshot {
    return this.lastTelemetry;
  }

  getState() {
    return {
      perspective: this.perspective,
      sceneMode: this.sceneMode,
      autoplayStage: this.autoplayStage,
      engine: this.lastEngine,
      weatherReefer: this.lastWeather,
      totalCombustionLoadKw: computeTotalCombustionLoadKw(this.lastEngine, this.lastWeather),
      voicePool: this.voicePool,
      activeVoiceCap: MAX_ACTIVE_VOICES,
      lastCueId: this.lastCueId,
      settings: this.settings,
      telemetry: this.lastTelemetry,
    };
  }

  /**
   * Real `OfflineAudioContext` (>= 0.25 s, 44100 Hz) PCM verification probe.
   * Synthesizes engine harmonics + pink-noise rain + foley PDA scan chime and verifies
   * non-silent, finite, unclipped audio output in headless Chromium.
   */
  async renderOfflineAcousticProbe(durationSec = 0.30, sampleRate = 44100): Promise<OfflineAcousticProbeResult> {
    const safeDur = Math.max(0.25, durationSec);
    const frameCount = Math.floor(safeDur * sampleRate);
    const OfflineCtor =
      typeof window !== "undefined"
        ? (window.OfflineAudioContext ??
            (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
              .webkitOfflineAudioContext)
        : undefined;

    if (!OfflineCtor) {
      // Pure fallback should not happen in Chromium; compute deterministic PCM probe
      let sumSq = 0;
      let peak = 0;
      let nanCount = 0;
      for (let i = 0; i < frameCount; i++) {
        const t = i / sampleRate;
        const s = 0.22 * Math.sin(2 * Math.PI * 110 * t) + 0.12 * Math.sin(2 * Math.PI * 1760 * t);
        if (!Number.isFinite(s)) nanCount++;
        const a = Math.abs(s);
        if (a > peak) peak = a;
        sumSq += s * s;
      }
      return {
        rms: Math.sqrt(sumSq / frameCount),
        peak,
        nanCount,
        sampleFrames: frameCount,
        sampleRate,
        durationSec: safeDur,
        usedOfflineAudioContext: false,
      };
    }

    const off = new OfflineCtor(1, frameCount, sampleRate);
    const master = off.createGain();
    master.gain.value = 0.65;
    master.connect(off.destination);

    // 1. Engine harmonic drone (T2A turbodiesel under load)
    const eng = solveEngineSynth({
      tier: "T2A",
      speedKmh: 58,
      rpm: 2100,
      throttle01: 0.65,
      cargoLoad01: 0.72,
      gear: 4,
      gradePct: 4.5,
      exhaustBrakeRequested: false,
      tick: 12,
    });
    const engFlt = off.createBiquadFilter();
    engFlt.type = "lowpass";
    engFlt.frequency.value = eng.lowpassCutoffHz;
    engFlt.connect(master);
    eng.harmonics.forEach((p) => {
      const o = off.createOscillator();
      o.type = p.waveform;
      o.frequency.value = eng.fundamentalHz * p.orderRatio;
      o.detune.value = p.detuneCents;
      const g = off.createGain();
      g.gain.value = p.gain * 0.22;
      o.connect(g);
      g.connect(engFlt);
      o.start(0);
      o.stop(safeDur);
    });

    // 2. Pink-noise rain patter layer
    const rainBuf = off.createBuffer(1, frameCount, sampleRate);
    fillNoiseBuffer(rainBuf, "pink", 20261223);
    const rainSrc = off.createBufferSource();
    rainSrc.buffer = rainBuf;
    const rainFlt = off.createBiquadFilter();
    rainFlt.type = "bandpass";
    rainFlt.frequency.value = 1650;
    rainFlt.Q.value = 0.9;
    const rainG = off.createGain();
    rainG.gain.value = 0.14;
    rainSrc.connect(rainFlt);
    rainFlt.connect(rainG);
    rainG.connect(master);
    rainSrc.start(0);

    // 3. Foley PDA scan chime transient
    const foleyRecipe = FOLEY_CUE_RECIPES.pda_scan;
    const fOsc = off.createOscillator();
    fOsc.type = foleyRecipe.oscillator.waveform;
    fOsc.frequency.setValueAtTime(foleyRecipe.oscillator.startHz, 0.04);
    fOsc.frequency.exponentialRampToValueAtTime(foleyRecipe.oscillator.endHz, 0.13);
    const fG = off.createGain();
    fG.gain.setValueAtTime(0.0001, 0.04);
    fG.gain.linearRampToValueAtTime(0.24, 0.05);
    fG.gain.exponentialRampToValueAtTime(0.0001, 0.16);
    fOsc.connect(fG);
    fG.connect(master);
    fOsc.start(0.04);
    fOsc.stop(0.18);

    const rendered = await off.startRendering();
    const pcm = rendered.getChannelData(0);
    let sumSq = 0;
    let peak = 0;
    let nanCount = 0;
    for (let i = 0; i < pcm.length; i++) {
      const s = pcm[i]!;
      if (!Number.isFinite(s)) {
        nanCount++;
        continue;
      }
      const a = Math.abs(s);
      if (a > peak) peak = a;
      sumSq += s * s;
    }
    return {
      rms: Number(Math.sqrt(sumSq / Math.max(1, pcm.length)).toFixed(6)),
      peak: Number(peak.toFixed(6)),
      nanCount,
      sampleFrames: pcm.length,
      sampleRate,
      durationSec: safeDur,
      usedOfflineAudioContext: true,
    };
  }

  dispose(): void {
    this.disposed = true;
    try {
      this.ctx?.close().catch(() => { /* ignore */ });
    } catch { /* ignore */ }
    this.ctx = null;
  }
}
