/**
 * Procedural WebAudio Synthesizer for East-Taiwan B2C Courier M3.1.
 *
 * Strictly ZERO draw calls / ZERO materials and safe headless no-op whenever
 * `AudioContext` is absent, blocked, or suspended!
 *
 * Channels:
 *  - 125cc CVT scooter whine vs 5t diesel idle/turbo drone
 *  - `逼!` barcode laser chirp
 *  - `叮咚` convenience-store proximity chime (classic Taiwan CVS 2-tone!)
 *  - Hydraulic tail-lift electric pump + steel latch clank
 *  - Dual-zone reefer compressor hum
 *  - `雙黃燈` flasher relay tick
 *  - Coastal rain patter (filtered noise bed)
 */

import type { FleetVehicleTier } from "./m3/index.ts";
import { scheduleCourierAudioCues, type AudioCueEvent, type CourierAudioScheduleInput } from "./m6/index.ts";

export interface CourierAudioStatus {
  readonly initialized: boolean;
  readonly headlessNoOp: boolean;
  readonly muted: boolean;
  readonly contextState: string;
  readonly lastTriggeredEvent: string | null;
  readonly triggeredEventsCount: number;
}

type AudioCtor = new () => AudioContext;

export class CourierAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private reeferOsc: OscillatorNode | null = null;
  private reeferGain: GainNode | null = null;
  private rainSource: AudioBufferSourceNode | null = null;
  private rainGain: GainNode | null = null;
  private initialized = false;
  private headlessNoOp = false;
  private muted = false;
  private lastTriggeredEvent: string | null = null;
  private triggeredEventsCount = 0;

  private getAudioCtor(): AudioCtor | null {
    if (typeof window === "undefined") return null;
    const w = window as unknown as {
      AudioContext?: AudioCtor;
      webkitAudioContext?: AudioCtor;
    };
    return w.AudioContext ?? w.webkitAudioContext ?? null;
  }

  /** Safe idempotent initialization (never throws in headless Chromium). */
  init(): boolean {
    if (this.initialized) return !this.headlessNoOp;
    this.initialized = true;
    const Ctor = this.getAudioCtor();
    if (!Ctor) {
      this.headlessNoOp = true;
      return false;
    }
    try {
      const ctx = new Ctor();
      this.ctx = ctx;
      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.22;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Engine continuous loop (morphed smoothly between 125cc CVT & 5t diesel!)
      const engOsc = ctx.createOscillator();
      const engGain = ctx.createGain();
      engOsc.type = "sawtooth";
      engOsc.frequency.value = 62;
      engGain.gain.value = 0;
      const engFilter = ctx.createBiquadFilter();
      engFilter.type = "lowpass";
      engFilter.frequency.value = 280;
      engOsc.connect(engFilter);
      engFilter.connect(engGain);
      engGain.connect(master);
      engOsc.start();
      this.engineOsc = engOsc;
      this.engineGain = engGain;

      // Reefer compressor hum (subtle 58 Hz + 116 Hz refrigeration drone)
      const rfOsc = ctx.createOscillator();
      const rfGain = ctx.createGain();
      rfOsc.type = "triangle";
      rfOsc.frequency.value = 58;
      rfGain.gain.value = 0;
      rfOsc.connect(rfGain);
      rfGain.connect(master);
      rfOsc.start();
      this.reeferOsc = rfOsc;
      this.reeferGain = rfGain;

      // Rain patter filtered white-noise loop
      const bufSize = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let seed = 1337;
      for (let i = 0; i < bufSize; i++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        data[i] = (seed / 0xffffffff) * 2 - 1;
      }
      const rainSrc = ctx.createBufferSource();
      rainSrc.buffer = buf;
      rainSrc.loop = true;
      const rainBp = ctx.createBiquadFilter();
      rainBp.type = "bandpass";
      rainBp.frequency.value = 1850;
      rainBp.Q.value = 0.7;
      const rGain = ctx.createGain();
      rGain.gain.value = 0;
      rainSrc.connect(rainBp);
      rainBp.connect(rGain);
      rGain.connect(master);
      rainSrc.start();
      this.rainSource = rainSrc;
      this.rainGain = rGain;

      this.headlessNoOp = false;
      return true;
    } catch {
      this.headlessNoOp = true;
      this.ctx = null;
      return false;
    }
  }

  private recordEvent(name: string): void {
    this.lastTriggeredEvent = name;
    this.triggeredEventsCount++;
  }

  private canPlay(): AudioContext | null {
    if (!this.initialized) this.init();
    if (this.headlessNoOp || !this.ctx || !this.masterGain || this.muted) return null;
    if (this.ctx.state !== "running") return null;
    return this.ctx;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.22, this.ctx.currentTime, 0.04);
    }
  }

  /** Update continuous engine (125cc CVT vs 5t diesel), reefer hum & rain patter beds. */
  updateContinuous(params: {
    readonly tier: FleetVehicleTier;
    readonly speedKmh: number;
    readonly reeferRunning: boolean;
    readonly rainIntensity01: number;
  }): void {
    const ctx = this.canPlay();
    if (!ctx) return;
    const t = ctx.currentTime;
    const spd01 = Math.min(1, Math.max(0, params.speedKmh / 85));

    if (this.engineOsc && this.engineGain) {
      if (params.tier === "TIER_0_SCOOTER_125") {
        // High-pitched 125cc CVT scooter buzz
        this.engineOsc.type = "triangle";
        this.engineOsc.frequency.setTargetAtTime(118 + spd01 * 210, t, 0.08);
        this.engineGain.gain.setTargetAtTime(0.05 + spd01 * 0.08, t, 0.1);
      } else if (params.tier === "TIER_2A_BOX_3T5" || params.tier === "TIER_2B_REEFER_DUAL") {
        // Deeper 5t diesel idle / turbo rumble
        this.engineOsc.type = "sawtooth";
        this.engineOsc.frequency.setTargetAtTime(46 + spd01 * 88, t, 0.08);
        this.engineGain.gain.setTargetAtTime(0.09 + spd01 * 0.11, t, 0.1);
      } else {
        // Tier 1 compact 1.5L Town Ace van
        this.engineOsc.type = "sawtooth";
        this.engineOsc.frequency.setTargetAtTime(64 + spd01 * 125, t, 0.08);
        this.engineGain.gain.setTargetAtTime(0.06 + spd01 * 0.09, t, 0.1);
      }
    }

    if (this.reeferGain && this.reeferOsc) {
      this.reeferOsc.frequency.setTargetAtTime(params.reeferRunning ? 58 : 48, t, 0.15);
      this.reeferGain.gain.setTargetAtTime(params.reeferRunning ? 0.065 : 0, t, 0.15);
    }

    if (this.rainGain) {
      this.rainGain.gain.setTargetAtTime(
        Math.max(0, Math.min(1, params.rainIntensity01)) * 0.11,
        t,
        0.18,
      );
    }
  }

  /** `逼!` crisp PDA barcode laser confirmation chirp (2.4 kHz, 85 ms). */
  playBarcodeChirp(): void {
    this.recordEvent("barcode_chirp");
    const ctx = this.canPlay();
    if (!ctx || !this.masterGain) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(2420, t);
    g.gain.setValueAtTime(0.24, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.095);
  }

  /** `叮咚` Taiwan convenience-store automatic door chime (F#5 -> D5!). */
  playCvsChime(): void {
    this.recordEvent("cvs_chime");
    const ctx = this.canPlay();
    if (!ctx || !this.masterGain) return;
    const t = ctx.currentTime;
    const notes: readonly [number, number, number][] = [
      [740, 0, 0.24],
      [587, 0.22, 0.34],
    ];
    for (const [freq, delay, dur] of notes) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, t + delay);
      g.gain.setValueAtTime(0.001, t + delay);
      g.gain.linearRampToValueAtTime(0.22, t + delay + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + delay + dur);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t + delay);
      osc.stop(t + delay + dur + 0.02);
    }
  }

  /** Hydraulic tail-lift electric pump whirr + metallic latch clank. */
  playTailLiftPump(): void {
    this.recordEvent("tail_lift_pump");
    const ctx = this.canPlay();
    if (!ctx || !this.masterGain) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(145, t);
    osc.frequency.linearRampToValueAtTime(205, t + 0.36);
    g.gain.setValueAtTime(0.11, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.45);
  }

  /** `雙黃燈` hazard relay tick-tock click. */
  playHazardRelayTick(onPhase: boolean): void {
    this.recordEvent(onPhase ? "hazard_tick" : "hazard_tock");
    const ctx = this.canPlay();
    if (!ctx || !this.masterGain) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(onPhase ? 920 : 710, t);
    g.gain.setValueAtTime(0.07, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.022);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.026);
  }

  /** M4.2: Regional landmark ambient audio cues (`harbor_gulls`, `paddy_wind`, `fish_auction`). */
  playLandmarkAmbientCue(cueId: "harbor_gulls" | "paddy_wind" | "fish_auction"): void {
    this.recordEvent(cueId);
    const ctx = this.canPlay();
    if (!ctx || !this.masterGain) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    if (cueId === "harbor_gulls") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(1680, t);
      osc.frequency.linearRampToValueAtTime(1120, t + 0.24);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.06, t + 0.05);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    } else if (cueId === "paddy_wind") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(210, t);
      osc.frequency.linearRampToValueAtTime(240, t + 0.45);
      g.gain.setValueAtTime(0.03, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.50);
    } else {
      // fish_auction gentle morning harbor bell
      osc.type = "triangle";
      osc.frequency.setValueAtTime(880, t);
      g.gain.setValueAtTime(0.07, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    }
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.55);
  }

  /** M6.2: Play a scheduled procedural WebAudio cue from `pkg-courier-m6-final` (`0d / 0m`). */
  playCueEvent(ev: AudioCueEvent): void {
    this.recordEvent(ev.cueId);
    const ctx = this.canPlay();
    if (!ctx || !this.masterGain) return;
    const t = ctx.currentTime;
    const durSec = Math.max(0.02, ev.durationMs / 1000);
    const playTone = (freq: number, delay: number, d: number) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = ev.waveform;
      osc.frequency.setValueAtTime(freq, t + delay);
      g.gain.setValueAtTime(Math.max(0.001, ev.gain01 * 0.45), t + delay);
      g.gain.exponentialRampToValueAtTime(0.001, t + delay + d);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(t + delay);
      osc.stop(t + delay + d + 0.02);
    };
    if (ev.secondaryFrequencyHz !== null) {
      playTone(ev.frequencyHz, 0, durSec * 0.55);
      playTone(ev.secondaryFrequencyHz, durSec * 0.42, durSec * 0.65);
    } else {
      playTone(ev.frequencyHz, 0, durSec);
    }
  }

  /** M6.2: Dual-tone warning chime for `前方 250m 測速照相`. */
  playSpeedcamWarnChime(): void {
    this.scheduleAndPlayM6Cues({
      frameStartSec: 0,
      frameDurationSec: 0.25,
      vehicleTier: "TIER_1_COMPACT_VAN",
      speedcamWarningTriggered: true,
    });
  }

  /** M6.2: Service completion chime at `東油加油站` pit-stop. */
  playPitstopServiceChime(): void {
    this.scheduleAndPlayM6Cues({
      frameStartSec: 0,
      frameDurationSec: 0.3,
      vehicleTier: "TIER_1_COMPACT_VAN",
      pitstopServiceTriggered: true,
    });
  }

  /** M6.2: Schedule & dispatch procedural cues via locked `scheduleCourierAudioCues`. */
  scheduleAndPlayM6Cues(input: CourierAudioScheduleInput): readonly AudioCueEvent[] {
    const events = scheduleCourierAudioCues(input);
    for (const ev of events) {
      this.playCueEvent(ev);
    }
    return events;
  }

  getStatus(): CourierAudioStatus {
    return {
      initialized: this.initialized,
      headlessNoOp: this.headlessNoOp,
      muted: this.muted,
      contextState: this.ctx?.state ?? "none",
      lastTriggeredEvent: this.lastTriggeredEvent,
      triggeredEventsCount: this.triggeredEventsCount,
    };
  }

  dispose(): void {
    try { this.engineOsc?.stop(); } catch { /* ignore */ }
    try { this.reeferOsc?.stop(); } catch { /* ignore */ }
    try { this.rainSource?.stop(); } catch { /* ignore */ }
    try { this.ctx?.close(); } catch { /* ignore */ }
    this.ctx = null;
    this.masterGain = null;
    this.engineOsc = null;
    this.engineGain = null;
    this.reeferOsc = null;
    this.reeferGain = null;
    this.rainSource = null;
    this.rainGain = null;
  }
}
