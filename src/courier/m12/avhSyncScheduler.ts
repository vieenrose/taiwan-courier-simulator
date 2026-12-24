// POSL-NC v1.0 — Copyright (c) 2026 Luigi LIU

import type { VehicleTierId } from './steeringResponseCurves.ts';

export type KinestheticEventKind =
  | 'expansion_joint'
  | 'glancing_scrape'
  | 'curb_climb'
  | 'cargo_shift'
  | 'dock_latch'
  | 'micro_ack';

export type ImpulseAxleTag = 'front' | 'rear' | 'chassis';

export interface HapticDualRumbleSpec {
  readonly startDelayMs: number;
  readonly durationMs: number;
  readonly strongMagnitude: number;
  readonly weakMagnitude: number;
}

export interface AvhImpulseTuple {
  readonly eventKind: KinestheticEventKind;
  readonly axle: ImpulseAxleTag;
  readonly visualFrameTimeMs: number;
  readonly audioCtxTargetSec: number;
  readonly hapticDualRumbleSpec: HapticDualRumbleSpec;
  readonly syncDeltaMs: number;
}

export interface AvhScheduleInput {
  readonly eventKind: KinestheticEventKind;
  readonly tier: VehicleTierId;
  readonly visualFrameTimeMs: number;
  readonly speedKmh?: number;
  readonly speedMps?: number;
  readonly intensity?: number;
  readonly audioClockOffsetSec?: number;
  readonly includeRearAxleFollowUp?: boolean;
}

export const AVH_MAX_DELTA_MS = 35.0;
export const AUDIO_LOOKAHEAD_SEC = 0.008;

export const WHEELBASE_M: Readonly<Record<VehicleTierId, number>> = Object.freeze({
  T0: 1.32,
  T1: 2.45,
  T2A: 3.10,
  T2B: 3.60,
});

interface BaseRumbleTemplate {
  readonly durationMs: number;
  readonly strong: number;
  readonly weak: number;
  readonly dualAxleDefault: boolean;
}

const EVENT_RUMBLE_TEMPLATES: Readonly<Record<KinestheticEventKind, BaseRumbleTemplate>> =
  Object.freeze({
    expansion_joint: Object.freeze({
      durationMs: 42,
      strong: 0.62,
      weak: 0.85,
      dualAxleDefault: true,
    }),
    glancing_scrape: Object.freeze({
      durationMs: 95,
      strong: 0.48,
      weak: 0.92,
      dualAxleDefault: false,
    }),
    curb_climb: Object.freeze({
      durationMs: 68,
      strong: 0.78,
      weak: 0.54,
      dualAxleDefault: true,
    }),
    cargo_shift: Object.freeze({
      durationMs: 110,
      strong: 0.72,
      weak: 0.44,
      dualAxleDefault: false,
    }),
    dock_latch: Object.freeze({
      durationMs: 130,
      strong: 0.94,
      weak: 0.76,
      dualAxleDefault: false,
    }),
    micro_ack: Object.freeze({
      durationMs: 18,
      strong: 0.14,
      weak: 0.36,
      dualAxleDefault: false,
    }),
  });

const TIER_HEFT_SCALE: Readonly<Record<VehicleTierId, number>> = Object.freeze({
  T0: 0.72,
  T1: 0.88,
  T2A: 0.96,
  T2B: 1.0,
});

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  if (value < min) {
    return min;
  }
  if (value > max) {
    return max;
  }
  return value;
}

function sanitizeZero(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Object.is(value, -0) || Math.abs(value) < 1e-12 ? 0 : value;
}

export function computeAvhSyncDeltaMs(
  tupleOrVisualMs:
    | (Pick<AvhImpulseTuple, 'visualFrameTimeMs' | 'audioCtxTargetSec'> & {
        readonly hapticTriggerTimeMs?: number;
      })
    | number,
  audioCtxTargetSec?: number,
  hapticTriggerTimeMs?: number,
): number {
  let visMs: number;
  let audSec: number;
  let hapMs: number | undefined;

  if (typeof tupleOrVisualMs === 'number') {
    visMs = sanitizeZero(tupleOrVisualMs);
    audSec = sanitizeZero(audioCtxTargetSec ?? visMs / 1000);
    hapMs = hapticTriggerTimeMs;
  } else {
    visMs = sanitizeZero(tupleOrVisualMs.visualFrameTimeMs);
    audSec = sanitizeZero(tupleOrVisualMs.audioCtxTargetSec);
    hapMs = tupleOrVisualMs.hapticTriggerTimeMs;
  }

  const audioDeltaMs = sanitizeZero(audSec * 1000 - visMs);
  if (hapMs === undefined || !Number.isFinite(hapMs)) {
    return audioDeltaMs;
  }
  const hapticDeltaMs = sanitizeZero(hapMs - visMs);
  return Math.abs(hapticDeltaMs) > Math.abs(audioDeltaMs) ? hapticDeltaMs : audioDeltaMs;
}

function buildSingleTuple(
  eventKind: KinestheticEventKind,
  axle: ImpulseAxleTag,
  visualFrameTimeMs: number,
  startDelayMs: number,
  intensity: number,
  heftScale: number,
  axleScale: number,
  audioClockOffsetSec: number,
): AvhImpulseTuple {
  const tpl = EVENT_RUMBLE_TEMPLATES[eventKind];
  const audioCtxTargetSec = sanitizeZero(
    visualFrameTimeMs / 1000 + audioClockOffsetSec + AUDIO_LOOKAHEAD_SEC,
  );
  const strongMagnitude = clamp(tpl.strong * intensity * heftScale * axleScale, 0, 1);
  const weakMagnitude = clamp(tpl.weak * intensity * (0.75 + 0.25 * heftScale) * axleScale, 0, 1);

  const hapticDualRumbleSpec: HapticDualRumbleSpec = Object.freeze({
    startDelayMs: sanitizeZero(Math.max(0, startDelayMs)),
    durationMs: tpl.durationMs,
    strongMagnitude: sanitizeZero(strongMagnitude),
    weakMagnitude: sanitizeZero(weakMagnitude),
  });

  const syncDeltaMs = computeAvhSyncDeltaMs(
    visualFrameTimeMs,
    audioCtxTargetSec - audioClockOffsetSec,
    visualFrameTimeMs,
  );

  return Object.freeze({
    eventKind,
    axle,
    visualFrameTimeMs: sanitizeZero(visualFrameTimeMs),
    audioCtxTargetSec,
    hapticDualRumbleSpec,
    syncDeltaMs,
  });
}

export function computeRearAxleFollowUpDelayMs(
  tier: VehicleTierId,
  speedMps: number,
): number {
  const wheelbaseM = WHEELBASE_M[tier];
  const safeSpeedMps = Math.max(Number.isFinite(speedMps) ? speedMps : 0, 1.0);
  return (wheelbaseM / safeSpeedMps) * 1000;
}

export function scheduleAvhImpulse(input: AvhScheduleInput): readonly AvhImpulseTuple[] {
  const baseVisualMs = Math.max(
    0,
    Number.isFinite(input.visualFrameTimeMs) ? input.visualFrameTimeMs : 0,
  );
  const intensity = clamp(input.intensity ?? 1.0, 0, 1.5);
  const heftScale = TIER_HEFT_SCALE[input.tier];
  const audioClockOffsetSec = sanitizeZero(input.audioClockOffsetSec ?? 0);

  const tpl = EVENT_RUMBLE_TEMPLATES[input.eventKind];
  const emitRearPulse = input.includeRearAxleFollowUp ?? tpl.dualAxleDefault;

  if (!emitRearPulse) {
    return Object.freeze([
      buildSingleTuple(
        input.eventKind,
        'chassis',
        baseVisualMs,
        0,
        intensity,
        heftScale,
        1.0,
        audioClockOffsetSec,
      ),
    ]);
  }

  const rawSpeedMps =
    input.speedMps !== undefined && Number.isFinite(input.speedMps)
      ? Math.max(0, input.speedMps)
      : Math.max(0, Number.isFinite(input.speedKmh) ? (input.speedKmh ?? 0) / 3.6 : 0);

  const rearDelayMs = computeRearAxleFollowUpDelayMs(input.tier, rawSpeedMps);
  const rearVisualMs = baseVisualMs + rearDelayMs;

  const frontTuple = buildSingleTuple(
    input.eventKind,
    'front',
    baseVisualMs,
    0,
    intensity,
    heftScale,
    1.0,
    audioClockOffsetSec,
  );

  const rearTuple = buildSingleTuple(
    input.eventKind,
    'rear',
    rearVisualMs,
    rearDelayMs,
    intensity,
    heftScale,
    0.88,
    audioClockOffsetSec,
  );

  return Object.freeze([frontTuple, rearTuple]);
}
