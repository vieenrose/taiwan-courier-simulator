// POSL-NC v1.0 — Copyright (c) 2026 Luigi LIU

import {
  sampleSteerSensitivityCurve,
  type SteerSensitivityPoint,
  type VehicleTierId,
  type WeatherRegimeId,
} from './steeringResponseCurves.ts';
import { estimateStoppingDistanceM } from './cargoMassAndGripModifiers.ts';
import { AVH_MAX_DELTA_MS } from './avhSyncScheduler.ts';

export type PlayabilityGateId =
  | 'PG-01'
  | 'PG-02'
  | 'PG-03'
  | 'PG-04'
  | 'PG-05'
  | 'PG-06'
  | 'PG-07'
  | 'PG-08'
  | 'PG-09'
  | 'PG-10';

export interface GfGateVerdict {
  readonly gateId: PlayabilityGateId;
  readonly passed: boolean;
  readonly summary: string;
}

export interface GfTelemetrySnapshot {
  readonly schemaVersion: 'gf.telemetry.v1';
  readonly buildVersion: '2.2.0-dev';
  readonly activeTier: VehicleTierId;
  readonly payloadRatio: number;
  readonly weather: WeatherRegimeId;
  readonly ttfiColdMs: number;
  readonly ttfiWarmMs: number;
  readonly frameTimeP99Ms: number;
  readonly frameTimeMaxMs: number;
  readonly gcSpikeCountOver25ms: number;
  readonly inputToAckMs: number;
  readonly inputToPhotonMs: number;
  readonly steerSensitivityCurve: readonly SteerSensitivityPoint[];
  readonly ipdr: number;
  readonly hardSnagCountPer10Km: number;
  readonly glancingScrapeCount: number;
  readonly deadTimeRatio: number;
  readonly mdpmEstimate: number;
  readonly emergencyBayBrakeRatio: number;
  readonly avhSyncDeltaMs: number;
  readonly hudOffReadabilityReady: boolean;
  readonly lastResetRecoveryMs: number;
  readonly activeDrawCalls: number;
  readonly activeMaterialCount: number;
  readonly rttDrawCalls: number;
  readonly rttDarkPct: number;
  readonly gateVerdicts: readonly GfGateVerdict[];
}

export interface GfFrameRecordInput {
  readonly frameTimeMs: number;
  readonly crossTrackErrorM?: number;
  readonly laneHalfWidthM?: number;
  readonly isDeadTime?: boolean;
  readonly distanceDeltaM?: number;
}

export interface GfContactRecordInput {
  readonly isGlancingScrape: boolean;
  readonly isHardSnag: boolean;
  readonly distanceDeltaM?: number;
}

export interface GfDecisionRecordInput {
  readonly timestampMs: number;
  readonly salience: number;
  readonly isEmergencyBayBrake?: boolean;
}

export interface GfScenarioConfig {
  readonly activeTier?: VehicleTierId;
  readonly payloadRatio?: number;
  readonly weather?: WeatherRegimeId;
  readonly ttfiColdMs?: number;
  readonly ttfiWarmMs?: number;
  readonly hudOffReadabilityReady?: boolean;
  readonly distanceTraveledM?: number;
}

export interface GfRenderBudgetConfig {
  readonly activeDrawCalls: number;
  readonly activeMaterialCount: number;
  readonly rttDrawCalls: number;
  readonly rttDarkPct: number;
}

export const RING_CAPACITY = 3600;
export const GC_SPIKE_THRESHOLD_MS = 25.0;

export const PG_THRESHOLDS = Object.freeze({
  'PG-01': Object.freeze({
    ttfiColdMaxMs: 3500.0,
    ttfiWarmMaxMs: 1200.0,
  }),
  'PG-02': Object.freeze({
    frameTimeP99MaxMs: 20.0,
    frameTimeMaxMs: 33.4,
    gcSpikeMaxPerWindow: 3,
  }),
  'PG-03': Object.freeze({
    inputToAckMaxMs: 16.7,
    inputToPhotonMaxMs: 33.4,
  }),
  'PG-04': Object.freeze({
    minLockAt10KmhDeg: 36.0,
    maxLockAt70KmhDeg: 7.5,
    maxIpdr: 0.25,
  }),
  'PG-05': Object.freeze({
    maxHardSnagsPer10Km: 0.5,
  }),
  'PG-06': Object.freeze({
    minLoadedDryToEmptyDryStopRatio: 1.28,
    minLoadedTyphoonToLoadedDryStopRatio: 1.35,
  }),
  'PG-07': Object.freeze({
    maxAbsAvhSyncDeltaMs: AVH_MAX_DELTA_MS,
  }),
  'PG-08': Object.freeze({
    maxDeadTimeRatio: 0.22,
    minMdpm: 3.0,
    maxMdpm: 20.0,
    maxEmergencyBayBrakeRatio: 0.15,
    requireHudOffReadability: true,
  }),
  'PG-09': Object.freeze({
    maxResetRecoveryMs: 250.0,
  }),
  'PG-10': Object.freeze({
    maxActiveDrawCalls: 380,
    maxActiveMaterials: 95,
    maxRttDrawCalls: 8,
    exactRttDarkPct: 0,
  }),
});

const DECISION_HYSTERESIS_HIGH = 0.28;
const DECISION_HYSTERESIS_LOW = 0.14;
const DECISION_AUTO_DECAY_GAP_MS = 1500.0;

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

function sanitizeNonNeg(value: number, fallback = 0): number {
  if (!Number.isFinite(value) || value < 0) {
    return fallback;
  }
  return value;
}

function sanitizeSigned(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Object.is(value, -0) || Math.abs(value) < 1e-12 ? 0 : value;
}

export class GfTelemetryAggregator {
  readonly #frameRing: Float64Array;
  readonly #sortScratch: Float64Array;

  #writeCursor = 0;
  #filledCount = 0;
  #totalFramesRecorded = 0;
  #deadTimeFrames = 0;
  #elapsedSessionMs = 0;

  #crossTrackNormalizedSum = 0;
  #crossTrackSamples = 0;

  #distanceTraveledM = 0;
  #hardSnagCount = 0;
  #glancingScrapeCount = 0;

  #decisionCount = 0;
  #emergencyBrakeDecisions = 0;
  #decisionSchmittLatched = false;
  #firstDecisionTimestampMs: number | null = null;
  #lastDecisionSampleMs: number | null = null;

  #ttfiColdMs = 1800.0;
  #ttfiWarmMs = 520.0;
  #inputToAckMs = 12.0;
  #inputToPhotonMs = 16.7;
  #avhSyncDeltaMs = 8.0;
  #hasRecordedAvhDelta = false;
  #hudOffReadabilityReady = true;
  #lastResetRecoveryMs = 60.0;

  #activeTier: VehicleTierId = 'T2B';
  #payloadRatio = 0.0;
  #weather: WeatherRegimeId = 'dry';

  #activeDrawCalls = 347;
  #activeMaterialCount = 94;
  #rttDrawCalls = 8;
  #rttDarkPct = 0;

  constructor() {
    this.#frameRing = new Float64Array(RING_CAPACITY);
    this.#sortScratch = new Float64Array(RING_CAPACITY);
  }

  recordFrame(input: number | GfFrameRecordInput): void {
    const isNumber = typeof input === 'number';
    const frameTimeMs = sanitizeNonNeg(isNumber ? input : input.frameTimeMs);

    this.#frameRing[this.#writeCursor] = frameTimeMs;
    this.#writeCursor = (this.#writeCursor + 1) % RING_CAPACITY;
    if (this.#filledCount < RING_CAPACITY) {
      this.#filledCount += 1;
    }
    this.#totalFramesRecorded += 1;
    this.#elapsedSessionMs += frameTimeMs;

    if (!isNumber) {
      if (input.isDeadTime === true) {
        this.#deadTimeFrames += 1;
      }
      if (input.distanceDeltaM !== undefined && Number.isFinite(input.distanceDeltaM)) {
        this.#distanceTraveledM += Math.max(0, input.distanceDeltaM);
      }
      if (input.crossTrackErrorM !== undefined && Number.isFinite(input.crossTrackErrorM)) {
        const halfWidth = Math.max(0.25, sanitizeNonNeg(input.laneHalfWidthM ?? 1.75, 1.75));
        this.#crossTrackNormalizedSum += Math.abs(input.crossTrackErrorM) / halfWidth;
        this.#crossTrackSamples += 1;
      }
    }
  }

  recordInputAck(inputToAckMs: number, inputToPhotonMs?: number): void {
    const safeAck = sanitizeNonNeg(inputToAckMs);
    this.#inputToAckMs = safeAck;
    if (inputToPhotonMs !== undefined && Number.isFinite(inputToPhotonMs)) {
      this.#inputToPhotonMs = Math.max(safeAck, sanitizeNonNeg(inputToPhotonMs));
    } else {
      this.#inputToPhotonMs = Math.max(safeAck, safeAck + 4.5);
    }
  }

  recordContact(contact: GfContactRecordInput): void {
    if (contact.isGlancingScrape) {
      this.#glancingScrapeCount += 1;
    }
    if (contact.isHardSnag) {
      this.#hardSnagCount += 1;
    }
    if (contact.distanceDeltaM !== undefined && Number.isFinite(contact.distanceDeltaM)) {
      this.#distanceTraveledM += Math.max(0, contact.distanceDeltaM);
    }
  }

  recordDecision(
    eventOrTimestampMs: GfDecisionRecordInput | number,
    salienceArg = 1.0,
    isEmergencyBayBrakeArg = false,
  ): void {
    const timestampMs =
      typeof eventOrTimestampMs === 'number'
        ? sanitizeNonNeg(eventOrTimestampMs)
        : sanitizeNonNeg(eventOrTimestampMs.timestampMs);
    const salience =
      typeof eventOrTimestampMs === 'number'
        ? clamp(salienceArg, 0, 2)
        : clamp(eventOrTimestampMs.salience, 0, 2);
    const isEmergency =
      typeof eventOrTimestampMs === 'number'
        ? isEmergencyBayBrakeArg
        : eventOrTimestampMs.isEmergencyBayBrake === true;

    if (
      this.#lastDecisionSampleMs !== null &&
      timestampMs - this.#lastDecisionSampleMs >= DECISION_AUTO_DECAY_GAP_MS
    ) {
      this.#decisionSchmittLatched = false;
    }
    this.#lastDecisionSampleMs = timestampMs;

    if (this.#decisionSchmittLatched) {
      if (salience <= DECISION_HYSTERESIS_LOW) {
        this.#decisionSchmittLatched = false;
      }
      return;
    }

    if (salience >= DECISION_HYSTERESIS_HIGH) {
      this.#decisionSchmittLatched = true;
      this.#decisionCount += 1;
      if (isEmergency) {
        this.#emergencyBrakeDecisions += 1;
      }
      if (this.#firstDecisionTimestampMs === null) {
        this.#firstDecisionTimestampMs = timestampMs;
      }
    }
  }

  recordReset(recoveryMs: number): void {
    this.#lastResetRecoveryMs = sanitizeNonNeg(recoveryMs);
  }

  recordAvhDelta(deltaMs: number): void {
    if (!Number.isFinite(deltaMs)) {
      return;
    }
    const clean = sanitizeSigned(deltaMs);
    if (!this.#hasRecordedAvhDelta || Math.abs(clean) >= Math.abs(this.#avhSyncDeltaMs)) {
      this.#avhSyncDeltaMs = clean;
      this.#hasRecordedAvhDelta = true;
    }
  }

  setScenario(config: GfScenarioConfig): void {
    if (config.activeTier !== undefined) {
      this.#activeTier = config.activeTier;
    }
    if (config.payloadRatio !== undefined && Number.isFinite(config.payloadRatio)) {
      this.#payloadRatio = clamp(config.payloadRatio, 0, 1);
    }
    if (config.weather !== undefined) {
      this.#weather = config.weather;
    }
    if (config.ttfiColdMs !== undefined && Number.isFinite(config.ttfiColdMs)) {
      this.#ttfiColdMs = sanitizeNonNeg(config.ttfiColdMs);
    }
    if (config.ttfiWarmMs !== undefined && Number.isFinite(config.ttfiWarmMs)) {
      this.#ttfiWarmMs = sanitizeNonNeg(config.ttfiWarmMs);
    }
    if (config.hudOffReadabilityReady !== undefined) {
      this.#hudOffReadabilityReady = config.hudOffReadabilityReady;
    }
    if (config.distanceTraveledM !== undefined && Number.isFinite(config.distanceTraveledM)) {
      this.#distanceTraveledM = sanitizeNonNeg(config.distanceTraveledM);
    }
  }

  setBudgets(budgets: GfRenderBudgetConfig): void {
    this.#activeDrawCalls = Math.round(sanitizeNonNeg(budgets.activeDrawCalls));
    this.#activeMaterialCount = Math.round(sanitizeNonNeg(budgets.activeMaterialCount));
    this.#rttDrawCalls = Math.round(sanitizeNonNeg(budgets.rttDrawCalls));
    this.#rttDarkPct = sanitizeNonNeg(budgets.rttDarkPct);
  }

  evaluateGates(): GfTelemetrySnapshot {
    let frameTimeP99Ms = 0;
    let frameTimeMaxMs = 0;
    let rawSpikesInRing = 0;

    const count = this.#filledCount;
    if (count > 0) {
      for (let i = 0; i < count; i += 1) {
        const sample = this.#frameRing[i] ?? 0;
        this.#sortScratch[i] = sample;
        if (sample > GC_SPIKE_THRESHOLD_MS) {
          rawSpikesInRing += 1;
        }
      }
      const activeSlice = this.#sortScratch.subarray(0, count);
      activeSlice.sort();
      frameTimeMaxMs = activeSlice[count - 1] ?? 0;
      const p99Idx = Math.min(count - 1, Math.max(0, Math.ceil(count * 0.99) - 1));
      frameTimeP99Ms = activeSlice[p99Idx] ?? 0;
    }

    const gcSpikeCountOver25ms = rawSpikesInRing;

    const steerSensitivityCurve = sampleSteerSensitivityCurve(this.#activeTier);
    const point10 = steerSensitivityCurve.find((pt) => pt.speedKmh === 10);
    const point70 = steerSensitivityCurve.find((pt) => pt.speedKmh === 70);
    const lock10Deg = point10 ? point10.effectiveMaxLockDeg : 0;
    const lock70Deg = point70 ? point70.effectiveMaxLockDeg : 999;

    const ipdr =
      this.#crossTrackSamples > 0
        ? this.#crossTrackNormalizedSum / this.#crossTrackSamples
        : 0;

    const effectiveDistanceKm = Math.max(this.#distanceTraveledM / 1000, 0.4);
    const hardSnagCountPer10Km =
      this.#hardSnagCount === 0 ? 0 : (this.#hardSnagCount / effectiveDistanceKm) * 10.0;

    const deadTimeRatio =
      this.#totalFramesRecorded > 0 ? this.#deadTimeFrames / this.#totalFramesRecorded : 0;

    const decisionSpanMs =
      this.#firstDecisionTimestampMs !== null &&
      this.#lastDecisionSampleMs !== null &&
      this.#lastDecisionSampleMs > this.#firstDecisionTimestampMs
        ? this.#lastDecisionSampleMs - this.#firstDecisionTimestampMs
        : 0;
    const effectiveMinutes = Math.max(
      Math.max(this.#elapsedSessionMs, decisionSpanMs) / 60000,
      this.#decisionCount > 0 ? 1.0 : 0,
    );
    const mdpmEstimate =
      this.#decisionCount > 0 && effectiveMinutes > 0
        ? this.#decisionCount / effectiveMinutes
        : 8.0;

    const emergencyBayBrakeRatio =
      this.#decisionCount > 0 ? this.#emergencyBrakeDecisions / this.#decisionCount : 0;

    const emptyDryStop = estimateStoppingDistanceM(60, this.#activeTier, 0.0, 'dry');
    const loadedDryStop = estimateStoppingDistanceM(60, this.#activeTier, 1.0, 'dry');
    const loadedTyphoonStop = estimateStoppingDistanceM(60, this.#activeTier, 1.0, 'typhoon');
    const loadStopRatio = loadedDryStop / Math.max(emptyDryStop, 1e-6);
    const typhoonStopRatio = loadedTyphoonStop / Math.max(loadedDryStop, 1e-6);

    const pg01Pass =
      this.#ttfiColdMs <= PG_THRESHOLDS['PG-01'].ttfiColdMaxMs &&
      this.#ttfiWarmMs <= PG_THRESHOLDS['PG-01'].ttfiWarmMaxMs;

    const pg02Pass =
      frameTimeP99Ms <= PG_THRESHOLDS['PG-02'].frameTimeP99MaxMs &&
      frameTimeMaxMs <= PG_THRESHOLDS['PG-02'].frameTimeMaxMs &&
      gcSpikeCountOver25ms <= PG_THRESHOLDS['PG-02'].gcSpikeMaxPerWindow;

    const pg03Pass =
      this.#inputToAckMs <= PG_THRESHOLDS['PG-03'].inputToAckMaxMs &&
      this.#inputToPhotonMs <= PG_THRESHOLDS['PG-03'].inputToPhotonMaxMs;

    const pg04Pass =
      lock10Deg >= PG_THRESHOLDS['PG-04'].minLockAt10KmhDeg &&
      lock70Deg <= PG_THRESHOLDS['PG-04'].maxLockAt70KmhDeg &&
      ipdr <= PG_THRESHOLDS['PG-04'].maxIpdr;

    const pg05Pass =
      hardSnagCountPer10Km <= PG_THRESHOLDS['PG-05'].maxHardSnagsPer10Km;

    const pg06Pass =
      loadStopRatio >= PG_THRESHOLDS['PG-06'].minLoadedDryToEmptyDryStopRatio &&
      typhoonStopRatio >= PG_THRESHOLDS['PG-06'].minLoadedTyphoonToLoadedDryStopRatio;

    const pg07Pass =
      Math.abs(this.#avhSyncDeltaMs) <= PG_THRESHOLDS['PG-07'].maxAbsAvhSyncDeltaMs;

    const pg08Pass =
      deadTimeRatio <= PG_THRESHOLDS['PG-08'].maxDeadTimeRatio &&
      mdpmEstimate >= PG_THRESHOLDS['PG-08'].minMdpm &&
      mdpmEstimate <= PG_THRESHOLDS['PG-08'].maxMdpm &&
      emergencyBayBrakeRatio <= PG_THRESHOLDS['PG-08'].maxEmergencyBayBrakeRatio &&
      (!PG_THRESHOLDS['PG-08'].requireHudOffReadability || this.#hudOffReadabilityReady);

    const pg09Pass =
      this.#lastResetRecoveryMs <= PG_THRESHOLDS['PG-09'].maxResetRecoveryMs;

    const pg10Pass =
      this.#activeDrawCalls <= PG_THRESHOLDS['PG-10'].maxActiveDrawCalls &&
      this.#activeMaterialCount <= PG_THRESHOLDS['PG-10'].maxActiveMaterials &&
      this.#rttDrawCalls <= PG_THRESHOLDS['PG-10'].maxRttDrawCalls &&
      this.#rttDarkPct === PG_THRESHOLDS['PG-10'].exactRttDarkPct;

    const gateVerdicts: readonly GfGateVerdict[] = Object.freeze([
      Object.freeze({
        gateId: 'PG-01',
        passed: pg01Pass,
        summary: `cold=${this.#ttfiColdMs.toFixed(0)}ms warm=${this.#ttfiWarmMs.toFixed(0)}ms`,
      }),
      Object.freeze({
        gateId: 'PG-02',
        passed: pg02Pass,
        summary: `p99=${frameTimeP99Ms.toFixed(2)}ms max=${frameTimeMaxMs.toFixed(2)}ms spikes=${gcSpikeCountOver25ms}`,
      }),
      Object.freeze({
        gateId: 'PG-03',
        passed: pg03Pass,
        summary: `ack=${this.#inputToAckMs.toFixed(2)}ms photon=${this.#inputToPhotonMs.toFixed(2)}ms`,
      }),
      Object.freeze({
        gateId: 'PG-04',
        passed: pg04Pass,
        summary: `lock10=${lock10Deg.toFixed(2)}deg lock70=${lock70Deg.toFixed(2)}deg ipdr=${ipdr.toFixed(3)}`,
      }),
      Object.freeze({
        gateId: 'PG-05',
        passed: pg05Pass,
        summary: `hardSnagsPer10Km=${hardSnagCountPer10Km.toFixed(2)} scrapes=${this.#glancingScrapeCount}`,
      }),
      Object.freeze({
        gateId: 'PG-06',
        passed: pg06Pass,
        summary: `loadRatio=${loadStopRatio.toFixed(2)} typhoonRatio=${typhoonStopRatio.toFixed(2)}`,
      }),
      Object.freeze({
        gateId: 'PG-07',
        passed: pg07Pass,
        summary: `avhDelta=${this.#avhSyncDeltaMs.toFixed(2)}ms`,
      }),
      Object.freeze({
        gateId: 'PG-08',
        passed: pg08Pass,
        summary: `dead=${deadTimeRatio.toFixed(2)} mdpm=${mdpmEstimate.toFixed(1)} eBrake=${emergencyBayBrakeRatio.toFixed(2)} hudOff=${this.#hudOffReadabilityReady}`,
      }),
      Object.freeze({
        gateId: 'PG-09',
        passed: pg09Pass,
        summary: `resetRecovery=${this.#lastResetRecoveryMs.toFixed(1)}ms`,
      }),
      Object.freeze({
        gateId: 'PG-10',
        passed: pg10Pass,
        summary: `draws=${this.#activeDrawCalls} mats=${this.#activeMaterialCount} rtt=${this.#rttDrawCalls} darkPct=${this.#rttDarkPct}`,
      }),
    ]);

    return Object.freeze({
      schemaVersion: 'gf.telemetry.v1',
      buildVersion: '2.2.0-dev',
      activeTier: this.#activeTier,
      payloadRatio: this.#payloadRatio,
      weather: this.#weather,
      ttfiColdMs: this.#ttfiColdMs,
      ttfiWarmMs: this.#ttfiWarmMs,
      frameTimeP99Ms,
      frameTimeMaxMs,
      gcSpikeCountOver25ms,
      inputToAckMs: this.#inputToAckMs,
      inputToPhotonMs: this.#inputToPhotonMs,
      steerSensitivityCurve,
      ipdr,
      hardSnagCountPer10Km,
      glancingScrapeCount: this.#glancingScrapeCount,
      deadTimeRatio,
      mdpmEstimate,
      emergencyBayBrakeRatio,
      avhSyncDeltaMs: this.#avhSyncDeltaMs,
      hudOffReadabilityReady: this.#hudOffReadabilityReady,
      lastResetRecoveryMs: this.#lastResetRecoveryMs,
      activeDrawCalls: this.#activeDrawCalls,
      activeMaterialCount: this.#activeMaterialCount,
      rttDrawCalls: this.#rttDrawCalls,
      rttDarkPct: this.#rttDarkPct,
      gateVerdicts,
    });
  }
}
