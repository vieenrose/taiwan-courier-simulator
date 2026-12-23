/**
 * Taiwan Courier Simulator (台灣宅配模擬器) v1.3-dev — Milestone 10
 * Deterministic Procedural Engine, Weather, Tunnel, Hydroplaning & Dual-Zone Reefer DSP Solver.
 *
 * Pure mathematical functions only: zero WebAudio globals, zero timers, zero non-determinism.
 */

import type {
  EngineSynthInput,
  EngineSynthSnapshot,
  HarmonicPartialSpec,
  VehiclePowertrainTier,
  WeatherReeferSynthInput,
  WeatherReeferSynthSnapshot,
} from './m10Types.ts';

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) {
    return min;
  }
  return val < min ? min : val > max ? max : val;
}

function clamp01(val: number): number {
  return clamp(val, 0, 1);
}

function round4(val: number): number {
  return Math.round(val * 10000) / 10000;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

interface TierRpmEnvelope {
  readonly idleRpm: number;
  readonly redlineRpm: number;
  readonly ratedPowerKw: number;
  readonly baseCurbLoad01: number;
}

const TIER_RPM_ENVELOPES: Readonly<Record<VehiclePowertrainTier, TierRpmEnvelope>> = {
  T0: { idleRpm: 1650, redlineRpm: 8800, ratedPowerKw: 7.8, baseCurbLoad01: 0.18 },
  T1: { idleRpm: 760, redlineRpm: 6200, ratedPowerKw: 72.0, baseCurbLoad01: 0.25 },
  T2A: { idleRpm: 680, redlineRpm: 3600, ratedPowerKw: 110.0, baseCurbLoad01: 0.34 },
  T2B: { idleRpm: 700, redlineRpm: 3600, ratedPowerKw: 115.0, baseCurbLoad01: 0.42 },
} as const;

/**
 * Deterministic 4-tier powertrain DSP parameter solver:
 * - T0: 125cc single-cylinder 4-stroke CVT scooter with belt/variator buzz harmonics.
 * - T1: 1.5L inline-4 light courier van with smooth even-order combustion harmonics.
 * - T2A / T2B: 3.5t turbodiesel box truck (T2B dual-zone reefer body) with low-RPM diesel
 *   clatter, load/grade-reactive turbocharger whistle, and downhill grade exhaust brake.
 */
export function solveEngineSynth(input: EngineSynthInput): EngineSynthSnapshot {
  const env = TIER_RPM_ENVELOPES[input.tier];
  const rpm = clamp(input.rpm, env.idleRpm * 0.75, env.redlineRpm * 1.05);
  const rpmNorm = clamp01((rpm - env.idleRpm) / (env.redlineRpm - env.idleRpm));
  const speedKmh = clamp(input.speedKmh, 0, 160);
  const throttle01 = clamp01(input.throttle01);
  const cargoLoad01 = clamp01(input.cargoLoad01);
  const gradePct = clamp(input.gradePct, -15, 15);
  const uphillFactor = clamp01(Math.max(0, gradePct) / 8.0);
  const downhillSeverity = clamp01(Math.max(0, -gradePct) / 7.5);
  const gear = Math.max(0, Math.trunc(Number.isFinite(input.gear) ? input.gear : 1));
  const tickJitter = Math.sin((Number.isFinite(input.tick) ? input.tick : 0) * 0.137) * 0.008;

  const effectiveEffort01 = clamp01(
    env.baseCurbLoad01 * 0.35 +
      throttle01 * 0.55 +
      cargoLoad01 * 0.22 +
      uphillFactor * 0.28 +
      tickJitter,
  );

  const isDieselTruck = input.tier === 'T2A' || input.tier === 'T2B';

  // Fundamental firing frequency:
  // T0 1-cyl 4-stroke fires once per 2 revolutions (rpm / 120), lifted slightly by CVT casing resonance.
  // T1 / T2A / T2B 4-cyl 4-stroke fires twice per revolution (rpm / 30).
  const rawFundamentalHz =
    input.tier === 'T0' ? (rpm / 120) * (1.18 + rpmNorm * 0.14) : rpm / 30;
  const fundamentalHz = round2(clamp(rawFundamentalHz, 12, 260));

  // Grade exhaust brake activates on 3.5t turbodiesel tiers (T2A / T2B) during closed-throttle
  // downhill engine braking or explicit exhaust-brake switch activation.
  const exhaustBrakeActive =
    isDieselTruck &&
    gear >= 1 &&
    throttle01 <= 0.08 &&
    speedKmh >= 12 &&
    rpm >= 1050 &&
    (input.exhaustBrakeRequested || gradePct <= -2.5);

  const exhaustBrakeGrowlGain = exhaustBrakeActive
    ? round4(
        clamp(
          0.22 +
            downhillSeverity * 0.44 +
            rpmNorm * 0.26 +
            (input.exhaustBrakeRequested ? 0.08 : 0),
          0,
          0.95,
        ),
      )
    : 0;

  let cvtBuzzGain = 0;
  let turboWhistleHz = 0;
  let turboWhistleGain = 0;
  let dieselIdleClatterGain = 0;
  let harmonics: readonly HarmonicPartialSpec[];

  if (input.tier === 'T0') {
    cvtBuzzGain = round4(clamp(0.14 + rpmNorm * 0.48 + throttle01 * 0.24, 0, 0.88));
    harmonics = [
      { orderRatio: 1.0, waveform: 'sawtooth', gain: round4(0.52 + throttle01 * 0.18), detuneCents: 0 },
      { orderRatio: 2.0, waveform: 'square', gain: round4(0.28 + rpmNorm * 0.22), detuneCents: 4 },
      { orderRatio: 3.0, waveform: 'sawtooth', gain: round4(0.19 + cvtBuzzGain * 0.25), detuneCents: -5 },
      { orderRatio: 4.5, waveform: 'triangle', gain: round4(0.11 + cvtBuzzGain * 0.18), detuneCents: 7 },
    ];
  } else if (input.tier === 'T1') {
    harmonics = [
      { orderRatio: 1.0, waveform: 'triangle', gain: round4(0.56 + effectiveEffort01 * 0.16), detuneCents: 0 },
      { orderRatio: 2.0, waveform: 'sine', gain: round4(0.36 + rpmNorm * 0.18), detuneCents: 2 },
      { orderRatio: 4.0, waveform: 'sawtooth', gain: round4(0.14 + throttle01 * 0.20), detuneCents: -3 },
    ];
  } else {
    const reeferBodyMassBias = input.tier === 'T2B' ? 0.06 : 0;
    const idleProximity01 = clamp01(1 - Math.max(0, rpm - env.idleRpm) / 850);
    dieselIdleClatterGain = round4(clamp(0.12 + idleProximity01 * 0.52, 0.08, 0.68));

    const boostDemand01 = clamp01(
      throttle01 * 0.52 +
        rpmNorm * 0.30 +
        (cargoLoad01 + reeferBodyMassBias) * 0.18 +
        uphillFactor * 0.30,
    );
    turboWhistleHz = round2(1850 + boostDemand01 * 2750);
    turboWhistleGain = exhaustBrakeActive
      ? round4(0.06 + rpmNorm * 0.08)
      : round4(clamp(boostDemand01 * 0.42, 0, 0.45));

    harmonics = [
      { orderRatio: 0.5, waveform: 'triangle', gain: round4(0.26 + dieselIdleClatterGain * 0.22), detuneCents: -4 },
      { orderRatio: 1.0, waveform: 'sawtooth', gain: round4(0.60 + effectiveEffort01 * 0.20), detuneCents: 0 },
      {
        orderRatio: 2.0,
        waveform: 'square',
        gain: round4(0.24 + (exhaustBrakeActive ? exhaustBrakeGrowlGain * 0.30 : throttle01 * 0.16)),
        detuneCents: 5,
      },
      { orderRatio: 3.5, waveform: 'sawtooth', gain: round4(0.16 + dieselIdleClatterGain * 0.24), detuneCents: -7 },
    ];
  }

  const lowpassCutoffHz = round2(
    input.tier === 'T0'
      ? 950 + rpmNorm * 2800 + throttle01 * 900
      : input.tier === 'T1'
        ? 680 + rpmNorm * 2400 + throttle01 * 750
        : 520 + rpmNorm * 1850 + effectiveEffort01 * 720 + (exhaustBrakeActive ? 460 : 0),
  );

  const masterEngineGain = round4(
    clamp(
      0.24 +
        rpmNorm * 0.36 +
        effectiveEffort01 * 0.26 +
        (exhaustBrakeActive ? exhaustBrakeGrowlGain * 0.14 : 0),
      0.18,
      0.96,
    ),
  );

  const mechanicalLoadKw = exhaustBrakeActive
    ? 0
    : round2(
        env.ratedPowerKw *
          clamp(
            0.06 + throttle01 * 0.62 + cargoLoad01 * 0.16 + uphillFactor * 0.24,
            0.04,
            1.0,
          ) *
          (0.35 + rpmNorm * 0.65),
      );

  const baseTierDba = input.tier === 'T0' ? 66 : input.tier === 'T1' ? 59 : 64;
  const estimatedSourceDba = round2(
    clamp(
      baseTierDba +
        rpmNorm * 14.5 +
        effectiveEffort01 * 6.5 +
        (exhaustBrakeActive ? 4.8 * downhillSeverity + 2.2 : 0),
      52,
      94,
    ),
  );

  return {
    tier: input.tier,
    fundamentalHz,
    harmonics,
    cvtBuzzGain,
    turboWhistleHz,
    turboWhistleGain,
    dieselIdleClatterGain,
    exhaustBrakeActive,
    exhaustBrakeGrowlGain,
    lowpassCutoffHz,
    masterEngineGain,
    mechanicalLoadKw,
    estimatedSourceDba,
  };
}

/**
 * Continuous weather, 玉長隧道 portal & bore acoustics, hydroplaning tire hiss,
 * and M8/M10 dual-zone reefer DSP parameter solver.
 *
 * SHORE POWER CONTRACT (`shorePowerConnected === true`):
 * When plugged into a 220V pier or depot shore-power bollard (e.g. 富岡漁港冷鏈候船碼頭),
 * the electric scroll compressor (`compressorHz`) and condenser fan (`condenserFanHz`)
 * continue operating so `-18.0°C / +3.5°C` cold-chain compartments stay locked on target,
 * while `reeferAlternatorLoadKw` drops strictly to `0` (`shorePowerZeroEngineLoad === true`),
 * imposing zero alternator/PTO mechanical load on the vehicle powertrain.
 */
export function solveWeatherAndReeferSynth(
  input: WeatherReeferSynthInput,
): WeatherReeferSynthSnapshot {
  const rainfall = clamp(input.rainfallMmPerHr, 0, 180);
  const rainNorm = rainfall <= 0 ? 0 : clamp01(Math.sqrt(rainfall / 130));

  const rainPatterDensityHz = rainfall <= 0 ? 0 : round2(14 + rainfall * 2.65);
  const rainBandpassCutoffHz = round2(920 + rainNorm * 2680);
  const rainPatterGain = rainfall <= 0 ? 0 : round4(clamp(0.05 + rainNorm * 0.78, 0, 0.88));

  // Wiper sweep envelope synced to wiperPhase01 (two blade sweeps per full cycle: out 0..0.5, back 0.5..1.0)
  const wiperCpm = clamp(input.wiperCpm, 0, 90);
  const rawPhase = Number.isFinite(input.wiperPhase01) ? input.wiperPhase01 : 0;
  const wrappedPhase = ((rawPhase % 1) + 1) % 1;
  const halfCyclePhase = (wrappedPhase * 2) % 1;
  const strokeArch = Math.sin(Math.PI * halfCyclePhase);
  const wiperRateFactor = wiperCpm <= 0 ? 0 : clamp(0.55 + (wiperCpm / 90) * 0.45, 0, 1);
  const wiperSweepEnvelope01 = wiperCpm <= 0 ? 0 : round4(clamp01(strokeArch * wiperRateFactor));
  const wiperBandpassHz = round2(650 + strokeArch * 1750);

  // Crosswind buffeting (0 .. 68,232 N M9 typhoon shear scale) + 玉長隧道 portal Venturi wind roar
  const crosswindN = clamp(input.crosswindN, 0, 75000);
  const speedKmh = clamp(input.speedKmh, 0, 160);
  const windNorm = clamp01(crosswindN / 68232);
  const aeroSpeedNorm = clamp01(speedKmh / 110);
  const portalProximity01 = clamp01(input.portalProximity01);

  const windRoarGain = round4(
    clamp(windNorm * 0.68 + aeroSpeedNorm * 0.22 + windNorm * aeroSpeedNorm * 0.10, 0, 0.94),
  );
  const windBuffetLfoHz = round2(0.45 + windNorm * 4.8 + aeroSpeedNorm * 1.4);
  const portalRoarGain = round4(
    clamp(portalProximity01 * (0.12 + windNorm * 0.64 + aeroSpeedNorm * 0.18), 0, 0.92),
  );

  // Tunnel bore reverberation mix
  const tunnelDepth01 = clamp01(input.tunnelDepth01);
  const tunnelReverbWet = round4(tunnelDepth01 * 0.72);
  const tunnelDecaySec = round2(0.25 + tunnelDepth01 * 2.15);

  // Hydroplaning water-film tire hiss
  const waterFilmMm = clamp(input.waterFilmMm, 0, 15);
  const filmNorm = waterFilmMm <= 0 ? 0 : clamp01(waterFilmMm / 8.0);
  const rollingSpeedNorm = speedKmh <= 1 ? 0 : clamp01((speedKmh - 1) / 95);
  const hydroplaneHissGain =
    waterFilmMm <= 0 || speedKmh <= 1
      ? 0
      : round4(clamp(filmNorm * rollingSpeedNorm * 0.86, 0, 0.86));
  const hydroplaneHighpassHz = round2(1450 + filmNorm * 1650 + rollingSpeedNorm * 1500);

  // M8/M10 Dual-Zone Reefer compressor + condenser fan + shore-power alternator isolation
  const clampedLoadKw = clamp(input.compressorLoadKw, 0, 6.0);
  const reeferRunning = input.reeferActive && clampedLoadKw > 0;
  const loadNorm = clamp01(clampedLoadKw / 5.0);

  const compressorHz = reeferRunning ? round2(52 + loadNorm * 38) : 0;
  const condenserFanHz = reeferRunning ? round2(118 + loadNorm * 112) : 0;
  const reeferHumGain = reeferRunning ? round4(clamp(0.16 + loadNorm * 0.34, 0, 0.54)) : 0;
  const shorePowerZeroEngineLoad = input.shorePowerConnected;
  const reeferAlternatorLoadKw =
    !reeferRunning || input.shorePowerConnected ? 0 : round2(clampedLoadKw);

  return {
    rainPatterDensityHz,
    rainBandpassCutoffHz,
    rainPatterGain,
    wiperSweepEnvelope01,
    wiperBandpassHz,
    windRoarGain,
    windBuffetLfoHz,
    portalRoarGain,
    tunnelReverbWet,
    tunnelDecaySec,
    hydroplaneHissGain,
    hydroplaneHighpassHz,
    compressorHz,
    condenserFanHz,
    reeferHumGain,
    reeferAlternatorLoadKw,
    shorePowerZeroEngineLoad,
  };
}

/**
 * Returns total powertrain + reefer alternator load placed on the combustion engine (kW).
 * When `shorePowerConnected` is true, the reefer contributes strictly 0 kW to engine load.
 */
export function computeTotalCombustionLoadKw(
  engine: EngineSynthSnapshot,
  weatherReefer: WeatherReeferSynthSnapshot,
): number {
  return round2(engine.mechanicalLoadKw + weatherReefer.reeferAlternatorLoadKw);
}
