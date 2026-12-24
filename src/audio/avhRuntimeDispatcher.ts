// POSL-NC v1.0 — Copyright (c) 2026 Luigi LIU

import {
  AUDIO_LOOKAHEAD_SEC,
  AVH_MAX_DELTA_MS,
  WHEELBASE_M,
  computeAvhSyncDeltaMs,
  computeRearAxleFollowUpDelayMs,
  scheduleAvhImpulse,
  type AvhImpulseTuple,
  type HapticDualRumbleSpec,
  type KinestheticEventKind,
} from '../courier/m12/avhSyncScheduler';

import type { VehicleTierId } from '../courier/m12/steeringResponseCurves';
import type { GfTelemetryAggregator } from '../courier/m12/telemetryAggregator';

const RECENT_IMPULSE_RING_CAPACITY = 32;

interface GamepadHapticActuatorLike {
  playEffect?: (
    type: 'dual-rumble',
    params: { startDelay: number; duration: number; strongMagnitude: number; weakMagnitude: number },
  ) => Promise<unknown> | void;
}

interface GamepadWithVibration extends Omit<Gamepad, 'vibrationActuator'> {
  readonly vibrationActuator?: GamepadHapticActuatorLike | null;
}

export interface AvhTriggerRequest {
  readonly eventKind: KinestheticEventKind;
  readonly tier: VehicleTierId;
  readonly visualFrameTimeMs?: number;
  readonly speedKmh?: number;
  readonly speedMps?: number;
  readonly intensity?: number;
  readonly includeRearAxleFollowUp?: boolean;
}

export interface AvhRuntimeDispatcherOptions {
  readonly getTelemetryAggregator: () => GfTelemetryAggregator;
  readonly m11HapticsCallback?: (tuple: AvhImpulseTuple) => void;
  readonly masterGain?: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export class AvhRuntimeDispatcher {
  public readonly maxAllowedSyncDeltaMs = AVH_MAX_DELTA_MS;
  public readonly audioLookaheadSec = AUDIO_LOOKAHEAD_SEC;
  public readonly tierWheelbaseM = WHEELBASE_M;

  private readonly getTelemetryAggregator: () => GfTelemetryAggregator;
  private readonly m11HapticsCallback?: (tuple: AvhImpulseTuple) => void;
  private readonly masterGainValue: number;

  private audioCtx: AudioContext | null = null;
  private masterGainNode: GainNode | null = null;
  private sharedNoiseBuffer: AudioBuffer | null = null;
  private muted = false;

  private readonly recentImpulses: AvhImpulseTuple[] = [];
  private liveSampleCount = 0;
  private lastLiveDeltaMs = 0;

  public constructor(options: AvhRuntimeDispatcherOptions) {
    this.getTelemetryAggregator = options.getTelemetryAggregator;
    this.m11HapticsCallback = options.m11HapticsCallback;
    this.masterGainValue = clamp(options.masterGain ?? 0.42, 0, 1);
  }

  public unlockAudioContext(): boolean {
    if (typeof window === 'undefined') {
      return false;
    }
    const AudioCtxCtor =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtxCtor) {
      return false;
    }

    try {
      if (!this.audioCtx) {
        this.audioCtx = new AudioCtxCtor();
        this.masterGainNode = this.audioCtx.createGain();
        this.masterGainNode.gain.value = this.muted ? 0 : this.masterGainValue;
        this.masterGainNode.connect(this.audioCtx.destination);
        this.sharedNoiseBuffer = this.buildReusableNoiseBuffer(this.audioCtx);
      }
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => {});
      }
      return this.audioCtx.state === 'running';
    } catch {
      return false;
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGainNode && this.audioCtx) {
      this.masterGainNode.gain.setValueAtTime(muted ? 0 : this.masterGainValue, this.audioCtx.currentTime);
    }
  }

  public estimateRearAxleDelayMs(tier: VehicleTierId, speedKmh: number): number {
    return computeRearAxleFollowUpDelayMs(tier, Math.max(0.5, speedKmh / 3.6));
  }

  public triggerEvent(request: AvhTriggerRequest): readonly AvhImpulseTuple[] {
    if (!this.audioCtx || this.audioCtx.state !== 'running') {
      this.unlockAudioContext();
    }
    const visualFrameTimeMs =
      typeof request.visualFrameTimeMs === 'number' && Number.isFinite(request.visualFrameTimeMs)
        ? request.visualFrameTimeMs
        : performance.now();

    const audioClockOffsetSec = this.resolveAudioClockOffsetSec(visualFrameTimeMs);
    const tuples = scheduleAvhImpulse({
      eventKind: request.eventKind,
      tier: request.tier,
      visualFrameTimeMs,
      speedKmh: request.speedKmh,
      speedMps: request.speedMps,
      intensity: clamp(request.intensity ?? 0.75, 0.05, 1.0),
      audioClockOffsetSec,
      includeRearAxleFollowUp: request.includeRearAxleFollowUp,
    });

    const aggregator = this.getTelemetryAggregator();

    for (let i = 0; i < tuples.length; i += 1) {
      const tuple = tuples[i];
      this.scheduleProceduralVoice(tuple, clamp(request.intensity ?? 0.75, 0.1, 1.0));
      this.dispatchGamepadDualRumble(tuple.hapticDualRumbleSpec);
      this.m11HapticsCallback?.(tuple);

      const verifiedDeltaMs = Number.isFinite(tuple.syncDeltaMs)
        ? tuple.syncDeltaMs
        : computeAvhSyncDeltaMs(tuple.visualFrameTimeMs, tuple.audioCtxTargetSec, audioClockOffsetSec);
      let liveDeltaMs = verifiedDeltaMs;
      if (i === 0 && this.audioCtx && this.audioCtx.state === 'running') {
        const baseLatencyMs = (this.audioCtx.baseLatency ?? 0) * 1000;
        liveDeltaMs = (tuple.audioCtxTargetSec - this.audioCtx.currentTime) * 1000 + baseLatencyMs;
        this.liveSampleCount += 1;
        this.lastLiveDeltaMs = liveDeltaMs;
      }
      aggregator.recordAvhDelta(liveDeltaMs);

      if (this.recentImpulses.length >= RECENT_IMPULSE_RING_CAPACITY) {
        this.recentImpulses.shift();
      }
      this.recentImpulses.push(tuple);
    }

    return tuples;
  }

  public getAudioClockDiagnostics(): {
    readonly state: string;
    readonly currentTimeSec: number;
    readonly baseLatencyMs: number;
    readonly liveSampleCount: number;
    readonly lastLiveDeltaMs: number;
  } {
    return {
      state: this.audioCtx?.state ?? 'uninitialized',
      currentTimeSec: this.audioCtx?.currentTime ?? 0,
      baseLatencyMs: (this.audioCtx?.baseLatency ?? 0) * 1000,
      liveSampleCount: this.liveSampleCount,
      lastLiveDeltaMs: this.lastLiveDeltaMs,
    };
  }

  public getRecentImpulses(): readonly AvhImpulseTuple[] {
    return this.recentImpulses;
  }

  public clearRecentImpulses(): void {
    this.recentImpulses.length = 0;
  }

  public dispose(): void {
    this.recentImpulses.length = 0;
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
      this.masterGainNode = null;
      this.sharedNoiseBuffer = null;
    }
  }

  private resolveAudioClockOffsetSec(visualFrameTimeMs: number): number {
    if (this.audioCtx && this.audioCtx.state === 'running') {
      return this.audioCtx.currentTime - visualFrameTimeMs / 1000;
    }
    return 0;
  }

  private buildReusableNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const frameCount = Math.floor(sampleRate * 0.5);
    const buffer = ctx.createBuffer(1, frameCount, sampleRate);
    const data = buffer.getChannelData(0);
    let lfsr = 0x5f3759df;
    let prev = 0;
    for (let i = 0; i < frameCount; i += 1) {
      lfsr ^= lfsr << 13;
      lfsr ^= lfsr >>> 17;
      lfsr ^= lfsr << 5;
      const white = ((lfsr & 0xffff) / 32768 - 1) * 0.85;
      prev = prev * 0.62 + white * 0.38;
      data[i] = prev;
    }
    return buffer;
  }

  private scheduleProceduralVoice(tuple: AvhImpulseTuple, intensity: number): void {
    if (this.muted || !this.audioCtx || this.audioCtx.state !== 'running' || !this.masterGainNode) {
      return;
    }

    const ctx = this.audioCtx;
    const targetSec = Math.max(ctx.currentTime + 0.001, tuple.audioCtxTargetSec);

    switch (tuple.eventKind) {
      case 'expansion_joint': {
        const baseFreq = tuple.axle === 'rear' ? 84 : 98;
        this.playFilteredNoiseBurst(ctx, targetSec, 0.062, 'bandpass', baseFreq * 1.25, 3.4, intensity * 0.68);
        this.playPitchDropThump(ctx, targetSec, baseFreq, 38, 0.058, intensity * 0.74);
        break;
      }
      case 'glancing_scrape': {
        this.playFilteredNoiseBurst(ctx, targetSec, 0.115, 'bandpass', 940, 4.6, intensity * 0.55);
        this.playPitchDropThump(ctx, targetSec, 245, 175, 0.09, intensity * 0.28);
        break;
      }
      case 'curb_climb': {
        const curbFreq = tuple.axle === 'rear' ? 66 : 76;
        this.playFilteredNoiseBurst(ctx, targetSec, 0.085, 'lowpass', 210, 1.4, intensity * 0.58);
        this.playPitchDropThump(ctx, targetSec, curbFreq, 34, 0.082, intensity * 0.72);
        break;
      }
      case 'cargo_shift': {
        this.playFilteredNoiseBurst(ctx, targetSec, 0.095, 'bandpass', 165, 2.2, intensity * 0.52);
        this.playFilteredNoiseBurst(ctx, targetSec + 0.045, 0.075, 'bandpass', 220, 2.8, intensity * 0.36);
        break;
      }
      case 'dock_latch': {
        this.playFilteredNoiseBurst(ctx, targetSec, 0.16, 'highpass', 2350, 0.9, intensity * 0.48);
        this.playPitchDropThump(ctx, targetSec + 0.012, 68, 31, 0.11, intensity * 0.85);
        break;
      }
      case 'micro_ack': {
        this.playPitchDropThump(ctx, targetSec, 178, 112, 0.018, intensity * 0.16);
        break;
      }
    }
  }

  private playFilteredNoiseBurst(
    ctx: AudioContext,
    startSec: number,
    durationSec: number,
    filterType: BiquadFilterType,
    freqHz: number,
    qFactor: number,
    gainPeak: number,
  ): void {
    if (!this.sharedNoiseBuffer || !this.masterGainNode) {
      return;
    }
    const src = ctx.createBufferSource();
    src.buffer = this.sharedNoiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freqHz, startSec);
    filter.Q.setValueAtTime(qFactor, startSec);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startSec);
    env.gain.exponentialRampToValueAtTime(Math.max(0.001, gainPeak), startSec + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, startSec + durationSec);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.masterGainNode);

    src.start(startSec, 0, durationSec + 0.01);
    src.stop(startSec + durationSec + 0.015);
  }

  private playPitchDropThump(
    ctx: AudioContext,
    startSec: number,
    startHz: number,
    endHz: number,
    durationSec: number,
    gainPeak: number,
  ): void {
    if (!this.masterGainNode) {
      return;
    }
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(startHz, startSec);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endHz), startSec + durationSec);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startSec);
    env.gain.exponentialRampToValueAtTime(Math.max(0.001, gainPeak), startSec + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, startSec + durationSec);

    osc.connect(env);
    env.connect(this.masterGainNode);

    osc.start(startSec);
    osc.stop(startSec + durationSec + 0.01);
  }

  private dispatchGamepadDualRumble(spec: HapticDualRumbleSpec): void {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return;
    }
    let pads: (Gamepad | null)[];
    try {
      pads = navigator.getGamepads();
    } catch {
      return;
    }
    for (let i = 0; i < pads.length; i += 1) {
      const pad = pads[i] as GamepadWithVibration | null;
      const actuator = pad?.vibrationActuator;
      if (pad?.connected && actuator && typeof actuator.playEffect === 'function') {
        try {
          const maybePromise = actuator.playEffect('dual-rumble', {
            startDelay: Math.max(0, Math.round(spec.startDelayMs)),
            duration: Math.max(12, Math.round(spec.durationMs)),
            strongMagnitude: clamp(spec.strongMagnitude, 0, 1),
            weakMagnitude: clamp(spec.weakMagnitude, 0, 1),
          });
          if (maybePromise && typeof (maybePromise as Promise<unknown>).catch === 'function') {
            void (maybePromise as Promise<unknown>).catch(() => {});
          }
        } catch {
          // Ignore unsupported haptic actuator errors in unfocused tabs.
        }
      }
    }
  }
}
