// FILE: src/courier/m14/dispatch_reverse_cues.ts
/**
 * Taiwan Courier Simulator (台灣宅配模擬器) — Milestone 14 (v2.4-dev)
 * Module 7: Deterministic Taiwanese Truck Reverse Alert (`倒車請注意` + 980 Hz Intermittent Chime)
 * & Offline-Bundled `繁體中文` East-Taiwan Dispatch Radio Callout Scheduler / Acoustic Manifest.
 *  - Strictly gated on `gear === 'R'`, `<= 1` tick cancel on `R -> D`
 *  - Attenuated `-11 dB` + `1.6 kHz` LPF in 1P cab vs 3P exterior
 *  - 4 `繁體中文` dispatch radio callouts (`太麻里支局`, `金崙大橋側風提醒`, `大武漁港冷鏈簽收`,
 *    `草埔隧道限速七十`) <= 1.8 MB total, 0 external URLs, 0 runtime TTS/CDN fetches.
 * Pure TypeScript — Zero engine, DOM, WebAudio, or Node.js dependencies.
 */

import {
  sanitizeZeroDcHeadroomBuffer,
  type DrivetrainGearCode,
} from './webaudio_diesel_drivetrain_dsp.js';

export const REVERSE_ALERT_PHRASE_ZH = '倒車請注意' as const;
export const REVERSE_ALERT_CHIME_HZ = 980.0 as const;
export const REVERSE_ALERT_CYCLE_HZ = 1.05 as const; // inside [0.8, 1.4] Hz modulation window
export const REVERSE_CAB_1P_ATTENUATION_DB = -11.0 as const;
export const REVERSE_CAB_1P_LPF_HZ = 1600.0 as const;
export const REVERSE_EXTERIOR_3P_LPF_HZ = 16000.0 as const;
export const DISPATCH_OFFLINE_MAX_PAYLOAD_BYTES = Math.floor(1.8 * 1024 * 1024);

export type ReverseCameraPerspective = '1P_CAB' | '3P_EXTERIOR';

export interface ReverseAlertSchedulerState {
  readonly active: boolean;
  readonly gear: DrivetrainGearCode;
  readonly perspective: ReverseCameraPerspective;
  readonly cyclePhase01: number;
  readonly chimeGateOpen: boolean;
  readonly voiceSyllableIndex: -1 | 0 | 1 | 2 | 3 | 4;
  readonly attenuationDb: number;
  readonly gainLinear: number;
  readonly lowpassCutoffHz: number;
  readonly ticksSinceGearExit: number;
  readonly activeSubtitleZh: string | null;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

export function dbToLinearGain(db: number): number {
  return Math.pow(10, db / 20);
}

export function createInitialReverseAlertState(): ReverseAlertSchedulerState {
  return Object.freeze({
    active: false,
    gear: 'N',
    perspective: '1P_CAB',
    cyclePhase01: 0,
    chimeGateOpen: false,
    voiceSyllableIndex: -1,
    attenuationDb: REVERSE_CAB_1P_ATTENUATION_DB,
    gainLinear: 0,
    lowpassCutoffHz: REVERSE_CAB_1P_LPF_HZ,
    ticksSinceGearExit: 0,
    activeSubtitleZh: null,
  });
}

/**
 * Step the Taiwanese commercial truck `倒車請注意` + `980 Hz` reverse alert scheduler.
 * Immediate (`0` extra tick, i.e., `<= 1` tick!) hard cancel upon shifting `R -> D` (or any non-`R` gear).
 */
export function stepReverseAlertScheduler(
  prev: ReverseAlertSchedulerState,
  gear: DrivetrainGearCode,
  perspective: ReverseCameraPerspective,
  dtSec: number,
): ReverseAlertSchedulerState {
  const isCab1P = perspective === '1P_CAB';
  const attenuationDb = isCab1P ? REVERSE_CAB_1P_ATTENUATION_DB : 0.0;
  const lowpassCutoffHz = isCab1P ? REVERSE_CAB_1P_LPF_HZ : REVERSE_EXTERIOR_3P_LPF_HZ;

  if (gear !== 'R') {
    const justExited = prev.active || prev.gear === 'R';
    return Object.freeze({
      active: false,
      gear,
      perspective,
      cyclePhase01: 0,
      chimeGateOpen: false,
      voiceSyllableIndex: -1,
      attenuationDb,
      gainLinear: 0,
      lowpassCutoffHz,
      ticksSinceGearExit: justExited ? 1 : Math.min(999, prev.ticksSinceGearExit + 1),
      activeSubtitleZh: null,
    });
  }

  const dt = clamp(dtSec, 0, 0.5);
  const rawPhase = (prev.active ? prev.cyclePhase01 : 0) + dt * REVERSE_ALERT_CYCLE_HZ;
  const cyclePhase01 = rawPhase - Math.floor(rawPhase);

  // First 36% of cycle: crisp 980 Hz intermittent piezo chime; remaining 54%: 5-syllable 倒-車-請-注-意 cadence
  const chimeGateOpen = cyclePhase01 < 0.36;
  let voiceSyllableIndex: -1 | 0 | 1 | 2 | 3 | 4 = -1;
  if (cyclePhase01 >= 0.40 && cyclePhase01 < 0.92) {
    const idx = Math.min(4, Math.floor(((cyclePhase01 - 0.40) / 0.52) * 5));
    voiceSyllableIndex = idx as 0 | 1 | 2 | 3 | 4;
  }

  const gainLinear = Number(dbToLinearGain(attenuationDb).toFixed(6));

  return Object.freeze({
    active: true,
    gear: 'R',
    perspective,
    cyclePhase01: Number(cyclePhase01.toFixed(6)),
    chimeGateOpen,
    voiceSyllableIndex,
    attenuationDb,
    gainLinear,
    lowpassCutoffHz,
    ticksSinceGearExit: 0,
    activeSubtitleZh: `【${REVERSE_ALERT_PHRASE_ZH}】`,
  });
}

/**
 * Synthesize deterministic PCM for the `倒車請注意` + `980 Hz` reverse alert across `durationSec`,
 * applying exact `-11 dB` gain + `1.6 kHz` low-pass cab shell isolation in `1P_CAB` vs `3P_EXTERIOR`.
 */
export function synthesizeReverseAlertBuffer(params: {
  readonly gear: DrivetrainGearCode;
  readonly perspective: ReverseCameraPerspective;
  readonly durationSec?: number;
  readonly sampleRate?: number;
}): Float32Array {
  const sr = Math.max(8000, Math.round(params.sampleRate ?? 48000));
  const dur = clamp(params.durationSec ?? 1.5, 0.05, 10.0);
  const n = Math.max(64, Math.round(dur * sr));
  const out = new Float32Array(n);

  if (params.gear !== 'R') {
    return out;
  }

  const isCab1P = params.perspective === '1P_CAB';
  const linGain = isCab1P ? dbToLinearGain(REVERSE_CAB_1P_ATTENUATION_DB) : 1.0;
  const fc = isCab1P ? REVERSE_CAB_1P_LPF_HZ : Math.min(REVERSE_EXTERIOR_3P_LPF_HZ, sr * 0.45);

  const w0 = (2 * Math.PI * fc) / sr;
  const alpha = Math.sin(w0) / (2 * 0.7071);
  const cosW0 = Math.cos(w0);
  const a0 = 1 + alpha;
  const b1 = (1 - cosW0) / a0;
  const b0 = b1 * 0.5;
  const b2 = b0;
  const a1 = (-2 * cosW0) / a0;
  const a2 = (1 - alpha) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;

  // Pitch contour (Hz) & 1st/2nd formant frequencies for Mandarin 倒(4)-車(1)-請(3)-注(4)-意(4)
  const syllablePitchF0 = [235, 265, 198, 255, 215] as const;
  const syllableFormant1 = [680, 560, 420, 460, 360] as const;
  const syllableFormant2 = [1180, 1460, 2150, 1040, 2280] as const;
  const twoPi = 2 * Math.PI;

  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const cyclePhase = (t * REVERSE_ALERT_CYCLE_HZ) % 1.0;
    let raw = 0;

    if (cyclePhase < 0.36) {
      // Crisp 980 Hz piezo truck chime + rich upper harmonics (attenuated extra by 1.6 kHz LPF in 1P cab!)
      const local = cyclePhase / 0.36;
      const env = Math.sin(Math.min(1, local * 14.0) * Math.PI * 0.5) * Math.sin(Math.min(1, (1 - local) * 14.0) * Math.PI * 0.5);
      raw =
        (Math.sin(twoPi * REVERSE_ALERT_CHIME_HZ * t) * 0.62 +
          Math.sin(twoPi * REVERSE_ALERT_CHIME_HZ * 2.0 * t) * 0.24 +
          Math.sin(twoPi * REVERSE_ALERT_CHIME_HZ * 3.0 * t) * 0.14) *
        env *
        0.78;
    } else if (cyclePhase >= 0.42 && cyclePhase < 0.90) {
      const vSpan = (cyclePhase - 0.42) / 0.48;
      const sylIdx = Math.min(4, Math.floor(vSpan * 5));
      const sylLocal = vSpan * 5 - sylIdx;
      const sylEnv = Math.sin(sylLocal * Math.PI) * 0.85;
      const f0 = syllablePitchF0[sylIdx]!;
      const f1 = syllableFormant1[sylIdx]!;
      const f2 = syllableFormant2[sylIdx]!;
      raw =
        (Math.sin(twoPi * f0 * t) * 0.35 +
          Math.sin(twoPi * f1 * t) * 0.42 +
          Math.sin(twoPi * f2 * t) * 0.23) *
        sylEnv *
        0.66;
    }

    const filtered = b0 * raw + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = raw;
    y2 = y1;
    y1 = filtered;
    out[i] = filtered * linGain;
  }

  // Zero-mean center without rescaling upward so 1P vs 3P -11 dB attenuation delta is preserved verbatim!
  let sum = 0;
  for (let i = 0; i < n; i++) sum += out[i]!;
  const mean = sum / n;
  for (let i = 0; i < n; i++) {
    out[i] = clamp(out[i]! - mean, -0.96, 0.96);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Offline-Bundled `繁體中文` Dispatch Radio Callout Manifest & Scheduler
// ---------------------------------------------------------------------------
export type DispatchCalloutId =
  | 'taimali_post_branch'
  | 'jinlun_bridge_crosswind'
  | 'dawu_harbor_coldchain'
  | 'caopu_tunnel_speed_70';

export interface DispatchFormantSyllable {
  readonly f0Hz: number;
  readonly f1Hz: number;
  readonly f2Hz: number;
  readonly durationMs: number;
}

export interface DispatchCalloutDescriptor {
  readonly id: DispatchCalloutId;
  readonly shortTitleZh: string;
  readonly subtitleZh: string;
  readonly corridorZone: 'taimali' | 'jinlun_viaduct' | 'dawu_harbor' | 'caopu_tunnel';
  readonly offlineSourceKind: 'procedural_formant_bundle';
  readonly externalUrl: null;
  readonly estimatedOfflineBytes: number;
  readonly cooldownSec: number;
  readonly durationMs: number;
  readonly formantContour: readonly DispatchFormantSyllable[];
}

export const M14_DISPATCH_CALLOUT_MANIFEST: Readonly<
  Record<DispatchCalloutId, DispatchCalloutDescriptor>
> = Object.freeze({
  taimali_post_branch: Object.freeze({
    id: 'taimali_post_branch',
    shortTitleZh: '太麻里支局',
    subtitleZh: '東華郵務調度：太麻里支局郵袋已備妥，請靠黃線裝卸區簽收。',
    corridorZone: 'taimali',
    offlineSourceKind: 'procedural_formant_bundle',
    externalUrl: null,
    estimatedOfflineBytes: 42_400,
    cooldownSec: 45,
    durationMs: 2800,
    formantContour: Object.freeze([
      Object.freeze({ f0Hz: 192, f1Hz: 710, f2Hz: 1240, durationMs: 210 }),
      Object.freeze({ f0Hz: 208, f1Hz: 660, f2Hz: 1320, durationMs: 200 }),
      Object.freeze({ f0Hz: 176, f1Hz: 390, f2Hz: 2180, durationMs: 210 }),
      Object.freeze({ f0Hz: 215, f1Hz: 460, f2Hz: 1850, durationMs: 220 }),
      Object.freeze({ f0Hz: 198, f1Hz: 410, f2Hz: 2060, durationMs: 240 }),
    ]),
  }),
  jinlun_bridge_crosswind: Object.freeze({
    id: 'jinlun_bridge_crosswind',
    shortTitleZh: '金崙大橋側風提醒',
    subtitleZh: '南迴路況通報：金崙大橋側風提醒，太平洋陣風增強請握穩方向盤。',
    corridorZone: 'jinlun_viaduct',
    offlineSourceKind: 'procedural_formant_bundle',
    externalUrl: null,
    estimatedOfflineBytes: 48_600,
    cooldownSec: 40,
    durationMs: 3100,
    formantContour: Object.freeze([
      Object.freeze({ f0Hz: 212, f1Hz: 380, f2Hz: 2210, durationMs: 200 }),
      Object.freeze({ f0Hz: 204, f1Hz: 490, f2Hz: 1520, durationMs: 200 }),
      Object.freeze({ f0Hz: 228, f1Hz: 740, f2Hz: 1220, durationMs: 210 }),
      Object.freeze({ f0Hz: 202, f1Hz: 540, f2Hz: 1940, durationMs: 220 }),
      Object.freeze({ f0Hz: 224, f1Hz: 520, f2Hz: 1620, durationMs: 210 }),
      Object.freeze({ f0Hz: 210, f1Hz: 480, f2Hz: 1380, durationMs: 230 }),
    ]),
  }),
  dawu_harbor_coldchain: Object.freeze({
    id: 'dawu_harbor_coldchain',
    shortTitleZh: '大武漁港冷鏈簽收',
    subtitleZh: '山貓低溫調度：大武漁港冷鏈簽收，請確認冷凍廂負十八度恆溫。',
    corridorZone: 'dawu_harbor',
    offlineSourceKind: 'procedural_formant_bundle',
    externalUrl: null,
    estimatedOfflineBytes: 46_200,
    cooldownSec: 45,
    durationMs: 2950,
    formantContour: Object.freeze([
      Object.freeze({ f0Hz: 222, f1Hz: 730, f2Hz: 1210, durationMs: 200 }),
      Object.freeze({ f0Hz: 184, f1Hz: 410, f2Hz: 940, durationMs: 210 }),
      Object.freeze({ f0Hz: 206, f1Hz: 360, f2Hz: 2080, durationMs: 210 }),
      Object.freeze({ f0Hz: 195, f1Hz: 680, f2Hz: 1150, durationMs: 210 }),
      Object.freeze({ f0Hz: 182, f1Hz: 530, f2Hz: 1580, durationMs: 220 }),
      Object.freeze({ f0Hz: 218, f1Hz: 590, f2Hz: 1920, durationMs: 230 }),
    ]),
  }),
  caopu_tunnel_speed_70: Object.freeze({
    id: 'caopu_tunnel_speed_70',
    shortTitleZh: '草埔隧道限速七十',
    subtitleZh: '草埔森永隧道行控：草埔隧道限速七十公里，請開啟近光頭燈保持車距。',
    corridorZone: 'caopu_tunnel',
    offlineSourceKind: 'procedural_formant_bundle',
    externalUrl: null,
    estimatedOfflineBytes: 44_800,
    cooldownSec: 50,
    durationMs: 2900,
    formantContour: Object.freeze([
      Object.freeze({ f0Hz: 186, f1Hz: 690, f2Hz: 1260, durationMs: 200 }),
      Object.freeze({ f0Hz: 190, f1Hz: 430, f2Hz: 980, durationMs: 200 }),
      Object.freeze({ f0Hz: 225, f1Hz: 510, f2Hz: 1780, durationMs: 210 }),
      Object.freeze({ f0Hz: 220, f1Hz: 680, f2Hz: 1180, durationMs: 210 }),
      Object.freeze({ f0Hz: 214, f1Hz: 380, f2Hz: 2220, durationMs: 195 }),
      Object.freeze({ f0Hz: 202, f1Hz: 440, f2Hz: 1640, durationMs: 225 }),
    ]),
  }),
});

export function computeDispatchManifestTotalBytes(): number {
  let total = 0;
  for (const item of Object.values(M14_DISPATCH_CALLOUT_MANIFEST)) {
    total += item.estimatedOfflineBytes;
  }
  return total;
}

export interface DispatchRadioSchedulerState {
  readonly activeCalloutId: DispatchCalloutId | null;
  readonly activeSubtitleZh: string | null;
  readonly remainingMs: number;
  readonly clockSec: number;
  readonly lastTriggeredAtSec: Readonly<Partial<Record<DispatchCalloutId, number>>>;
}

export function createInitialDispatchSchedulerState(): DispatchRadioSchedulerState {
  return Object.freeze({
    activeCalloutId: null,
    activeSubtitleZh: null,
    remainingMs: 0,
    clockSec: 0,
    lastTriggeredAtSec: Object.freeze({}),
  });
}

export function stepDispatchCalloutScheduler(
  prev: DispatchRadioSchedulerState,
  dtSec: number,
  requestedCalloutId?: DispatchCalloutId | null,
): DispatchRadioSchedulerState {
  const dt = clamp(dtSec, 0, 3600.0);
  const nextClock = Number((prev.clockSec + dt).toFixed(4));
  let activeId = prev.activeCalloutId;
  let activeSub = prev.activeSubtitleZh;
  let remMs = Math.max(0, prev.remainingMs - dt * 1000);
  const nextLast: Partial<Record<DispatchCalloutId, number>> = { ...prev.lastTriggeredAtSec };

  if (remMs <= 0) {
    activeId = null;
    activeSub = null;
    remMs = 0;
  }

  if (requestedCalloutId && M14_DISPATCH_CALLOUT_MANIFEST[requestedCalloutId]) {
    const desc = M14_DISPATCH_CALLOUT_MANIFEST[requestedCalloutId];
    const lastT = nextLast[requestedCalloutId];
    const offCooldown = lastT === undefined || nextClock - lastT >= desc.cooldownSec;
    if (offCooldown && activeId === null) {
      activeId = desc.id;
      activeSub = desc.subtitleZh;
      remMs = desc.durationMs;
      nextLast[requestedCalloutId] = nextClock;
    }
  }

  return Object.freeze({
    activeCalloutId: activeId,
    activeSubtitleZh: activeSub,
    remainingMs: Math.round(remMs),
    clockSec: nextClock,
    lastTriggeredAtSec: Object.freeze(nextLast),
  });
}

/**
 * Synthesize offline VHF courier dispatch radio buffer (PTT squelch chirp + 400-2900 Hz voice-band formant contour).
 */
export function synthesizeDispatchCalloutRadioBuffer(
  calloutId: DispatchCalloutId,
  sampleRate = 48000,
): Float32Array {
  const desc = M14_DISPATCH_CALLOUT_MANIFEST[calloutId];
  const sr = Math.max(8000, Math.round(sampleRate));
  const totalSec = clamp(desc.durationMs / 1000, 0.3, 4.0);
  const n = Math.round(totalSec * sr);
  const pcm = new Float32Array(n);
  const twoPi = 2 * Math.PI;

  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const ms = t * 1000;
    if (ms < 65) {
      // Classic Taiwanese VHF dispatch PTT dual-tone key-up chirp (1200 -> 1850 Hz)
      const f = ms < 32 ? 1200 : 1850;
      pcm[i] = Math.sin(twoPi * f * t) * 0.32;
      continue;
    }
    if (ms > desc.durationMs - 75) {
      pcm[i] = Math.sin(twoPi * 1450 * t) * Math.exp(-(ms - (desc.durationMs - 75)) * 0.08) * 0.25;
      continue;
    }
    const voiceMs = ms - 85;
    let cursor = 0;
    for (const syl of desc.formantContour) {
      if (voiceMs >= cursor && voiceMs < cursor + syl.durationMs) {
        const u = (voiceMs - cursor) / syl.durationMs;
        const env = Math.sin(u * Math.PI);
        const s =
          (Math.sin(twoPi * syl.f0Hz * t) * 0.34 +
            Math.sin(twoPi * syl.f1Hz * t) * 0.42 +
            Math.sin(twoPi * syl.f2Hz * t) * 0.24) *
          env *
          0.52;
        // Radio compander soft-clip character
        pcm[i] = Math.tanh(s * 1.45) * 0.55;
        break;
      }
      cursor += syl.durationMs + 42;
    }
  }

  return sanitizeZeroDcHeadroomBuffer(pcm, 0.90);
}
