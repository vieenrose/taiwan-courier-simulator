export const DRY_ASPHALT_MU = 0.88 as const;
export const MIN_HYDROPLANE_MU = 0.1 as const;
export const MAX_WATER_FILM_DEPTH_MM = 80 as const;
export const AMBIENT_ROTOR_TEMP_C = 26 as const;
export const MAX_ROTOR_TEMP_C = 680 as const;

export interface WetTractionState {
  readonly waterFilmDepthMm: number;
  readonly brakeRotorTempC: number;
  readonly rotorWetness01: number;
}

export interface WetTractionStepInput {
  readonly state: WetTractionState;
  readonly dtSec: number;
  readonly rainRateMmPerHr: number;
  readonly drainageEfficiency01: number;
  readonly speedKmh: number;
  readonly tireWear01: number;
  readonly tirePressureKpa?: number;
  readonly submergedApronDepthMm?: number;
  readonly brakePedal01?: number;
  readonly downhillGradePct?: number;
  readonly vehicleMassKg?: number;
}

export interface WetTractionStepOutput {
  readonly nextState: WetTractionState;
  readonly steadyStateFilmDepthMm: number;
  readonly effectiveWaterDepthMm: number;
  readonly hydroplaneOnsetKmh: number;
  readonly hydroplaneRatio: number;
  readonly isHydroplaning: boolean;
  readonly lateralMu: number;
  readonly longitudinalMu: number;
  readonly submergedApronDragN: number;
  readonly engineWadingDragTorqueNm: number;
  readonly wetBrakeBiteFactor: number;
  readonly thermalBrakeFadeFactor: number;
  readonly effectiveBrakeEfficiency01: number;
  readonly brakeCoolingRateCPerSec: number;
}

function normalizeZero(v: number): number {
  return v === 0 || Object.is(v, -0) ? 0 : v;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) {
    return min;
  }
  if (v < min) {
    return min;
  }
  if (v > max) {
    return max;
  }
  return normalizeZero(v);
}

export function createInitialWetTractionState(
  overrides?: Partial<WetTractionState>,
): WetTractionState {
  return {
    waterFilmDepthMm: clamp(overrides?.waterFilmDepthMm ?? 0, 0, MAX_WATER_FILM_DEPTH_MM),
    brakeRotorTempC: clamp(overrides?.brakeRotorTempC ?? AMBIENT_ROTOR_TEMP_C, -10, MAX_ROTOR_TEMP_C),
    rotorWetness01: clamp(overrides?.rotorWetness01 ?? 0, 0, 1),
  };
}

export function computeSteadyWaterFilmDepthMm(
  rainRateMmPerHr: number,
  drainageEfficiency01: number,
): number {
  const rain = clamp(rainRateMmPerHr, 0, 150);
  if (rain <= 0) {
    return 0;
  }
  const drainage = clamp(drainageEfficiency01, 0.1, 1.0);
  const effectiveSlope = 0.008 + 0.032 * drainage;
  const rawFilmMm = 0.038 * Math.pow(rain, 0.62) * Math.pow(1 / effectiveSlope, 0.48);
  return normalizeZero(Number(clamp(rawFilmMm, 0, 22).toFixed(4)));
}

export function computeHydroplaneOnsetKmh(params: {
  readonly effectiveWaterDepthMm: number;
  readonly tireWear01: number;
  readonly tirePressureKpa?: number;
}): number {
  const depthMm = clamp(params.effectiveWaterDepthMm, 0, MAX_WATER_FILM_DEPTH_MM);
  const wear01 = clamp(params.tireWear01, 0, 1);
  const pressureKpa = clamp(params.tirePressureKpa ?? 280, 160, 750);

  const horneBaseKmh = 6.36 * Math.sqrt(pressureKpa);
  const treadDepthFactor = 1.08 - 0.28 * wear01;
  const filmPenaltyFactor = depthMm <= 0.35
    ? 1.35
    : clamp(1.18 - 0.085 * Math.log(1 + depthMm * 1.8), 0.58, 1.25);

  const onsetKmh = clamp(horneBaseKmh * treadDepthFactor * filmPenaltyFactor, 42, 165);
  return normalizeZero(Number(onsetKmh.toFixed(3)));
}

export function stepWetHydroplaneTraction(input: WetTractionStepInput): WetTractionStepOutput {
  const dt = clamp(input.dtSec, 0, 10);
  const rain = clamp(input.rainRateMmPerHr, 0, 150);
  const drainage = clamp(input.drainageEfficiency01, 0.1, 1.0);
  const speedKmh = clamp(input.speedKmh, 0, 180);
  const speedMs = speedKmh / 3.6;
  const wear01 = clamp(input.tireWear01, 0, 1);
  const apronDepthMm = clamp(input.submergedApronDepthMm ?? 0, 0, MAX_WATER_FILM_DEPTH_MM);
  const brakePedal01 = clamp(input.brakePedal01 ?? 0, 0, 1);
  const downhillPct = clamp(input.downhillGradePct ?? 0, 0, 25);
  const massKg = clamp(input.vehicleMassKg ?? 2650, 110, 8500);

  const steadyFilmMm = computeSteadyWaterFilmDepthMm(rain, drainage);
  const tauSec = rain > 0 ? 14 / (0.4 + 0.6 * drainage) : 22 / (0.35 + 0.65 * drainage);
  const alpha = dt > 0 ? 1 - Math.exp(-dt / Math.max(1, tauSec)) : 0;
  const nextRainFilmMm = clamp(
    input.state.waterFilmDepthMm + (steadyFilmMm - input.state.waterFilmDepthMm) * alpha,
    0,
    MAX_WATER_FILM_DEPTH_MM,
  );
  const effectiveWaterDepthMm = normalizeZero(
    Number(Math.max(nextRainFilmMm, apronDepthMm).toFixed(4)),
  );

  const hydroplaneOnsetKmh = computeHydroplaneOnsetKmh({
    effectiveWaterDepthMm,
    tireWear01: wear01,
    ...(input.tirePressureKpa !== undefined ? { tirePressureKpa: input.tirePressureKpa } : {}),
  });

  const hydroplaneRatio = effectiveWaterDepthMm < 0.8
    ? normalizeZero(Number(((speedKmh / hydroplaneOnsetKmh) * (effectiveWaterDepthMm / 0.8) * 0.65).toFixed(4)))
    : normalizeZero(Number((speedKmh / hydroplaneOnsetKmh).toFixed(4)));

  const isHydroplaning = effectiveWaterDepthMm >= 1.2 && speedKmh >= hydroplaneOnsetKmh;

  const wetness01 = clamp(effectiveWaterDepthMm / 4.5, 0, 1);
  const surfaceWetPenalty = wetness01 * (0.21 + 0.14 * wear01);
  const speedViscousDecay = wetness01 * (0.15 + 0.13 * wear01) * clamp(speedKmh / 110, 0, 1.3);

  let dynamicHydroplaneLoss = 0;
  if (effectiveWaterDepthMm >= 0.8 && hydroplaneRatio > 0.72) {
    const excess = (hydroplaneRatio - 0.72) / 0.35;
    dynamicHydroplaneLoss = clamp(0.38 * Math.min(1.25, excess * excess * 0.65 + excess * 0.45), 0, 0.48);
  }
  if (isHydroplaning) {
    const overRatio = clamp((speedKmh - hydroplaneOnsetKmh) / 35, 0, 1);
    dynamicHydroplaneLoss = Math.max(dynamicHydroplaneLoss, 0.36 + 0.12 * overRatio);
  }

  const rawLateralMu = DRY_ASPHALT_MU - surfaceWetPenalty - speedViscousDecay - dynamicHydroplaneLoss;
  const lateralMu = normalizeZero(
    Number(
      clamp(
        isHydroplaning ? Math.min(rawLateralMu, 0.22 - 0.06 * wear01) : rawLateralMu,
        MIN_HYDROPLANE_MU,
        DRY_ASPHALT_MU,
      ).toFixed(4),
    ),
  );
  const longitudinalMu = normalizeZero(
    Number(clamp(lateralMu * (isHydroplaning ? 1.05 : 1.04), MIN_HYDROPLANE_MU, 0.91).toFixed(4)),
  );

  let submergedApronDragN = 0;
  let engineWadingDragTorqueNm = 0;
  if (effectiveWaterDepthMm > 4.0 && speedMs > 0) {
    const wadingDepthM = (effectiveWaterDepthMm - 4.0) / 1000;
    const effectiveTireWidthTotalM = massKg < 400 ? 0.24 : 0.78;
    const hydrodynamicDrag = 0.5 * 1000 * 1.15 * (wadingDepthM * effectiveTireWidthTotalM) * speedMs * speedMs;
    const displacementSplashDrag = 42 * (wadingDepthM * 100) * Math.pow(speedMs, 1.15) * (massKg / 2200);
    submergedApronDragN = normalizeZero(
      Number(clamp(hydrodynamicDrag + displacementSplashDrag, 0, 18500).toFixed(3)),
    );
    const submergenceRatio = clamp((effectiveWaterDepthMm - 15) / 65, 0, 1);
    engineWadingDragTorqueNm = normalizeZero(
      Number((submergenceRatio * (18 + 1.6 * speedMs)).toFixed(3)),
    );
  }

  const prevTempC = clamp(input.state.brakeRotorTempC, -10, MAX_ROTOR_TEMP_C);
  const deltaAboveAmbient = Math.max(0, prevTempC - AMBIENT_ROTOR_TEMP_C);

  const dryConvectiveCoeff = 0.014 + 0.00055 * speedMs;
  const rainSprayBoost = (rain / 110) * (0.018 + 0.0009 * speedMs);
  const apronQuenchBoost = clamp(apronDepthMm / 45, 0, 1) * (0.045 + 0.0014 * speedMs);
  const totalCoolingCoeff = dryConvectiveCoeff + rainSprayBoost + apronQuenchBoost;
  const brakeCoolingRateCPerSec = normalizeZero(
    Number((deltaAboveAmbient * totalCoolingCoeff).toFixed(4)),
  );

  const gradeForcePowerW = downhillPct > 0
    ? massKg * 9.81 * (downhillPct / 100) * speedMs * (0.35 + 0.65 * brakePedal01)
    : 0;
  const pedalFrictionPowerW = brakePedal01 * massKg * 1.85 * speedMs;
  const heatingRateCPerSec = (gradeForcePowerW + pedalFrictionPowerW) / (massKg * 0.42 + 320);

  const nextRotorTempC = normalizeZero(
    Number(
      clamp(
        prevTempC + (heatingRateCPerSec - brakeCoolingRateCPerSec) * dt,
        AMBIENT_ROTOR_TEMP_C,
        MAX_ROTOR_TEMP_C,
      ).toFixed(3),
    ),
  );

  const wettingIngressRate = (rain / 110) * 0.35 + clamp(apronDepthMm / 30, 0, 1) * 0.85;
  const thermalDryingRate =
    brakePedal01 * (0.45 + 0.02 * speedMs) + Math.max(0, nextRotorTempC - 95) * 0.012;
  const nextRotorWetness01 = normalizeZero(
    Number(
      clamp(
        input.state.rotorWetness01 + (wettingIngressRate - thermalDryingRate) * dt,
        0,
        1,
      ).toFixed(4),
    ),
  );

  const wetBrakeBiteFactor = normalizeZero(
    Number(clamp(1.0 - 0.24 * nextRotorWetness01, 0.72, 1.0).toFixed(4)),
  );

  const thermalBrakeFadeFactor = nextRotorTempC <= 340
    ? 1.0
    : normalizeZero(
        Number(clamp(1.0 - ((nextRotorTempC - 340) / 340) * 0.56, 0.42, 1.0).toFixed(4)),
      );

  const effectiveBrakeEfficiency01 = normalizeZero(
    Number(clamp(wetBrakeBiteFactor * thermalBrakeFadeFactor, 0.3, 1.0).toFixed(4)),
  );

  return {
    nextState: {
      waterFilmDepthMm: normalizeZero(Number(nextRainFilmMm.toFixed(4))),
      brakeRotorTempC: nextRotorTempC,
      rotorWetness01: nextRotorWetness01,
    },
    steadyStateFilmDepthMm: steadyFilmMm,
    effectiveWaterDepthMm,
    hydroplaneOnsetKmh,
    hydroplaneRatio,
    isHydroplaning,
    lateralMu,
    longitudinalMu,
    submergedApronDragN,
    engineWadingDragTorqueNm,
    wetBrakeBiteFactor,
    thermalBrakeFadeFactor,
    effectiveBrakeEfficiency01,
    brakeCoolingRateCPerSec,
  };
}
