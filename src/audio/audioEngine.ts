import type { AudioSfxKind, IAudioEngine } from "../systems/interfaces";

/**
 * WebAudio diesel engine & horn synthesizer behind the clean IAudioEngine contract.
 * Phase 3 will swap in multi-layer OGG/MP3 diesel samples behind this same interface
 * with zero changes to main.ts or gameplay systems.
 */
export class AudioEngine implements IAudioEngine {
  private ctx: AudioContext | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private hornGain: GainNode | null = null;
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

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 420;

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
      this.engineGain = engineGain;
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

  updateEngine(rpm: number, throttle: number, horn: boolean, active: boolean): void {
    if (!this.ctx || !this.engineOsc || !this.engineGain) return;
    const now = this.ctx.currentTime;
    const freq = 40 + (rpm / 2200) * 95;
    this.engineOsc.frequency.setTargetAtTime(freq, now, 0.08);
    this.engineOsc2?.frequency.setTargetAtTime(freq / 2, now, 0.08);
    const engLevel = this.muted || !active ? 0 : (0.035 + throttle * 0.05) * this.volume;
    this.engineGain.gain.setTargetAtTime(engLevel, now, 0.1);
    if (this.hornGain) {
      const hornLevel = horn && !this.muted && active ? 0.12 * this.volume : 0;
      this.hornGain.gain.setTargetAtTime(hornLevel, now, 0.03);
    }
  }

  playSfx(kind: AudioSfxKind): void {
    if (!this.ctx || this.muted || this.volume <= 0.01) return;
    try {
      const now = this.ctx.currentTime;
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
    this.engineGain = null;
    this.hornGain = null;
  }
}
