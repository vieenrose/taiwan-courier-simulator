import type { AudioSfxKind, IAudioEngine } from "../systems/interfaces";

/**
 * Lightweight WebAudio diesel engine, turbo spool, retarder whine, air-brake hiss,
 * fifth-wheel lock & indicator relay synthesizer behind the clean IAudioEngine contract.
 * Phase 3 will swap in multi-layer OGG/MP3 diesel samples behind this same interface
 * with zero changes to main.ts or gameplay systems.
 */
export class AudioEngine implements IAudioEngine {
  private ctx: AudioContext | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private turboOsc: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;
  private retarderOsc: OscillatorNode | null = null;
  private retarderGain: GainNode | null = null;
  private hornGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private volume: number;
  private muted: boolean;

  constructor(opts: { volume: number; muted: boolean }) {
    this.volume = opts.volume;
    this.muted = opts.muted;
  }

  init(): void {
    if (this.ctx) return;
    try {
      const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtor();
      this.ctx = ctx;

      // Pre-generate 0.5 s white-noise buffer for pneumatic air-brake hiss SFX
      const sampleCount = Math.floor(ctx.sampleRate * 0.5);
      const buf = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < sampleCount; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buf;

      // Inline-6 heavy diesel fundamental + sub-harmonic rumble
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 380;

      const engineGain = ctx.createGain();
      engineGain.gain.value = 0;

      const osc1 = ctx.createOscillator();
      osc1.type = "sawtooth";
      osc1.frequency.value = 54;

      const osc2 = ctx.createOscillator();
      osc2.type = "triangle";
      osc2.frequency.value = 27;

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(engineGain);
      engineGain.connect(ctx.destination);
      osc1.start();
      osc2.start();

      // Subtle turbocharger spool whine proportional to turboBar
      const turboOsc = ctx.createOscillator();
      turboOsc.type = "sine";
      turboOsc.frequency.value = 720;
      const turboGain = ctx.createGain();
      turboGain.gain.value = 0;
      turboOsc.connect(turboGain);
      turboGain.connect(ctx.destination);
      turboOsc.start();

      // Hydraulic retarder / exhaust brake tone
      const retOsc = ctx.createOscillator();
      retOsc.type = "triangle";
      retOsc.frequency.value = 180;
      const retGain = ctx.createGain();
      retGain.gain.value = 0;
      retOsc.connect(retGain);
      retGain.connect(ctx.destination);
      retOsc.start();

      // Dual-tone Taiwan truck air horn
      const hornA = ctx.createOscillator();
      hornA.type = "square";
      hornA.frequency.value = 392;
      const hornB = ctx.createOscillator();
      hornB.type = "square";
      hornB.frequency.value = 494;
      const hornGain = ctx.createGain();
      hornGain.gain.value = 0;
      hornA.connect(hornGain);
      hornB.connect(hornGain);
      hornGain.connect(ctx.destination);
      hornA.start();
      hornB.start();

      this.engineOsc = osc1;
      this.engineOsc2 = osc2;
      this.engineFilter = filter;
      this.engineGain = engineGain;
      this.turboOsc = turboOsc;
      this.turboGain = turboGain;
      this.retarderOsc = retOsc;
      this.retarderGain = retGain;
      this.hornGain = hornGain;
    } catch {
      this.ctx = null;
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
    extra?: { turboBar?: number; retarderStage?: number; speedMps?: number },
  ): void {
    if (!this.ctx || !this.engineOsc || !this.engineGain) return;
    const now = this.ctx.currentTime;
    const clampedRpm = Math.max(600, Math.min(2300, rpm));
    const rpmNorm = (clampedRpm - 625) / (2200 - 625);

    // Real 12-speed inline-6 firing frequency (~31 Hz @ 625 RPM -> ~110 Hz @ 2200 RPM)
    const freq = 34 + rpmNorm * 82;
    this.engineOsc.frequency.setTargetAtTime(freq, now, 0.05);
    this.engineOsc2?.frequency.setTargetAtTime(freq * 0.5, now, 0.05);
    this.engineFilter?.frequency.setTargetAtTime(260 + rpmNorm * 320 + throttle * 220, now, 0.07);

    const engLevel = this.muted || !active ? 0 : (0.032 + throttle * 0.045 + rpmNorm * 0.018) * this.volume;
    this.engineGain.gain.setTargetAtTime(engLevel, now, 0.08);

    // Turbo spool tone
    if (this.turboOsc && this.turboGain) {
      const turbo = Math.max(0, Math.min(2.4, extra?.turboBar ?? 0));
      this.turboOsc.frequency.setTargetAtTime(680 + turbo * 440, now, 0.09);
      const tLevel = this.muted || !active ? 0 : (turbo / 2.4) * 0.014 * this.volume;
      this.turboGain.gain.setTargetAtTime(tLevel, now, 0.1);
    }

    // Retarder hydraulic burble when braking downhill
    if (this.retarderOsc && this.retarderGain) {
      const stage = extra?.retarderStage ?? 0;
      const spd = Math.abs(extra?.speedMps ?? 0);
      const retActive = stage > 0 && throttle < 0.06 && spd > 1.5;
      this.retarderOsc.frequency.setTargetAtTime(135 + spd * 6.5, now, 0.06);
      const rLevel = this.muted || !active || !retActive ? 0 : (stage / 3) * 0.035 * this.volume;
      this.retarderGain.gain.setTargetAtTime(rLevel, now, 0.08);
    }

    if (this.hornGain) {
      const hornLevel = horn && !this.muted && active ? 0.12 * this.volume : 0;
      this.hornGain.gain.setTargetAtTime(hornLevel, now, 0.03);
    }
  }

  private playAirHiss(duration = 0.24, level = 0.065): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(2400, now);
    bp.frequency.exponentialRampToValueAtTime(1100, now + duration);
    bp.Q.value = 1.4;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(level * this.volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  playSfx(kind: AudioSfxKind): void {
    if (!this.ctx || this.muted || this.volume <= 0.01) return;
    try {
      const now = this.ctx.currentTime;
      if (kind === "airBrake") {
        this.playAirHiss(0.26, 0.07);
        return;
      }
      if (kind === "couple") {
        // Metallic fifth-wheel jaw lock clank + brief pneumatic airline hiss
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = "square";
        osc.frequency.setValueAtTime(195, now);
        osc.frequency.exponentialRampToValueAtTime(62, now + 0.12);
        gain.gain.setValueAtTime(0.11 * this.volume, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.16);
        this.playAirHiss(0.22, 0.055);
        return;
      }
      if (kind === "blinker") {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(1120, now);
        osc.frequency.exponentialRampToValueAtTime(480, now + 0.025);
        gain.gain.setValueAtTime(0.024 * this.volume, now);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.03);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.035);
        return;
      }
      if (kind === "shift") {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(140, now);
        osc.frequency.exponentialRampToValueAtTime(75, now + 0.06);
        gain.gain.setValueAtTime(0.035 * this.volume, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.08);
        return;
      }

      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      if (kind === "collision") {
        osc.type = "triangle";
        osc.frequency.setValueAtTime(110, now);
        osc.frequency.exponentialRampToValueAtTime(38, now + 0.16);
        gain.gain.setValueAtTime(0.14 * this.volume, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      } else if (kind === "fine") {
        osc.type = "sine";
        osc.frequency.setValueAtTime(880, now);
        osc.frequency.setValueAtTime(660, now + 0.08);
        gain.gain.setValueAtTime(0.08 * this.volume, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      } else if (kind === "deliver") {
        osc.type = "sine";
        osc.frequency.setValueAtTime(523.25, now);
        osc.frequency.setValueAtTime(659.25, now + 0.09);
        osc.frequency.setValueAtTime(783.99, now + 0.18);
        gain.gain.setValueAtTime(0.09 * this.volume, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      } else {
        osc.type = "sine";
        osc.frequency.setValueAtTime(640, now);
        gain.gain.setValueAtTime(0.04 * this.volume, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      }
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.36);
    } catch {
      /* ignore transient audio scheduling issues */
    }
  }

  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  dispose(): void {
    try {
      void this.ctx?.close();
    } catch {
      /* ignore */
    }
    this.ctx = null;
    this.engineOsc = null;
    this.engineOsc2 = null;
    this.engineFilter = null;
    this.engineGain = null;
    this.turboOsc = null;
    this.turboGain = null;
    this.retarderOsc = null;
    this.retarderGain = null;
    this.hornGain = null;
    this.noiseBuffer = null;
  }
}
