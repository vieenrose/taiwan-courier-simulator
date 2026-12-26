/**
 * Milestone 16 (v3.1.0) — Playable 125cc Taiwanese Delivery Scooter Kinematics & Article 88 Validator.
 * Pure TypeScript zero-GC module: zero engine, browser, audio, storage, or runtime I/O dependencies.
 */

/** Immutable Taiwan Courier fleet law: strictly light 125cc..3.5T vehicles, zero heavyCOE rigs. */
export const HEAVY_COE_RIG_COUNT = 0 as const;

export const DEG_TO_RAD = Math.PI / 180.0;
export const RAD_TO_DEG = 180.0 / Math.PI;
export const GRAVITY_MPS2 = 9.80665;
export const KMH_TO_MPS = 1.0 / 3.6;
export const MPS_TO_KMH = 3.6;

export const M16_PARODY_BRANDS = Object.freeze([
  '東榮貨運',
  '東榮速配',
  '山貓宅急送',
  '山貓快遞',
  '東華郵務',
  '好鄰居智取店',
  '77-PLUS',
  '東台茶行',
  '台灣海鷗通',
  'FROSTLINK',
] as const);

export type M16ParodyBrand = (typeof M16_PARODY_BRANDS)[number];

/** Pre-allocated single-slot Uint32Array container for zero-GC deterministic xorshift32 PRNG. */
export interface M16Xorshift32Rng {
  readonly state: Uint32Array;
}

const XORSHIFT_FALLBACK_SEED = 0x6d2b79f5;

export function stepM16Xorshift32(rawState: number): number {
  let x = rawState >>> 0;
  if (x === 0) {
    x = XORSHIFT_FALLBACK_SEED;
  }
  x ^= (x << 13) >>> 0;
  x ^= x >>> 17;
  x ^= (x << 5) >>> 0;
  const out = x >>> 0;
  return out === 0 ? XORSHIFT_FALLBACK_SEED : out;
}

export function createM16Rng(seed: number): M16Xorshift32Rng {
  const arr = new Uint32Array(1);
  const normalized = (Math.trunc(seed) >>> 0) || XORSHIFT_FALLBACK_SEED;
  arr[0] = normalized;
  return { state: arr };
}

export function nextM16RngUint32(rng: M16Xorshift32Rng): number {
  const current = rng.state[0] ?? XORSHIFT_FALLBACK_SEED;
  const next = stepM16Xorshift32(current);
  rng.state[0] = next;
  return next;
}

export function nextM16RngFloat(rng: M16Xorshift32Rng): number {
  return nextM16RngUint32(rng) / 4294967296.0;
}

export function nextM16RngRange(rng: M16Xorshift32Rng, min: number, max: number): number {
  return min + (max - min) * nextM16RngFloat(rng);
}

export function nextM16RngInt(
  rng: M16Xorshift32Rng,
  minInclusive: number,
  maxInclusive: number,
): number {
  const lo = Math.ceil(Math.min(minInclusive, maxInclusive));
  const hi = Math.floor(Math.max(minInclusive, maxInclusive));
  const span = hi - lo + 1;
  if (span <= 1) {
    return lo;
  }
  return lo + (nextM16RngUint32(rng) % span);
}

export function clamp(value: number, min: number, max: number): number {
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

export function clamp01(value: number): number {
  return clamp(value, 0.0, 1.0);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp01(t);
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 === edge0) {
    return x < edge0 ? 0.0 : 1.0;
  }
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3.0 - 2.0 * t);
}

export function wrapAngleRad(angleRad: number): number {
  if (!Number.isFinite(angleRad)) {
    return 0.0;
  }
  const twoPi = Math.PI * 2.0;
  let wrapped = (angleRad + Math.PI) % twoPi;
  if (wrapped < 0.0) {
    wrapped += twoPi;
  }
  return wrapped - Math.PI;
}

export function moveTowards(current: number, target: number, maxDelta: number): number {
  if (maxDelta <= 0.0) {
    return current;
  }
  const delta = target - current;
  if (Math.abs(delta) <= maxDelta) {
    return target;
  }
  return current + Math.sign(delta) * maxDelta;
}

export const M16_SCOOTER_CONSTANTS = Object.freeze({
  WHEELBASE_M: 1.26,
  CG_HEIGHT_UNLOADED_M: 0.56,
  CG_HEIGHT_LOADED_M: 0.68,
  MAX_LEAN_DEG: 34.0,
  MAX_LEAN_RAD: 34.0 * (Math.PI / 180.0),
  ALLEY_MIN_TURN_RADIUS_M: 1.85,
  MAX_LOW_SPEED_STEER_RAD: Math.atan(1.26 / 1.85),
  HANDLEBAR_WIDTH_M: 0.7,
  DEFAULT_SHOULDER_ABOVE_SEAT_M: 0.62,
  CURB_PLUS_RIDER_MASS_KG: 178.0,
  STATUTORY_MAX_CARGO_MASS_KG: 80.0,
  STATUTORY_WIDTH_MARGIN_M: 0.2,
  STATUTORY_MAX_FORWARD_OVERHANG_M: 0.0,
  STATUTORY_MAX_REAR_AXLE_OVERHANG_M: 0.5,
  ARTICLE_31_MIN_FINE_NT: 300,
  ARTICLE_31_MID_FINE_NT: 450,
  ARTICLE_31_MAX_FINE_NT: 600,
  MAX_SPEED_KMH: 86.0,
  MAX_SPEED_MPS: 86.0 / 3.6,
  MAX_DRIVE_ACCEL_MPS2: 5.0,
  MAX_BRAKE_DECEL_MPS2: 7.4,
  COUNTERSTEER_MIN_SPEED_MPS: 3.2,
  COUNTERSTEER_IMPULSE_GAIN: 0.24,
  COUNTERSTEER_DECAY_PER_SEC: 7.5,
  ROLL_NATURAL_OMEGA_RAD_S: 9.6,
  ROLL_DAMPING_ZETA: 0.78,
  MU_DRY_ASPHALT: 0.92,
  MU_WET_ASPHALT: 0.62,
  MU_WET_ROCK_DEBRIS: 0.34,
  LOWSIDE_SLIP_WARNING_THRESHOLD: 0.78,
  MAX_SUBSTEP_DT_SEC: 0.025,
  MAX_CALLER_DT_SEC: 0.1,
} as const);

export type ScooterSurfaceCondition = 'DRY_ASPHALT' | 'WET_ASPHALT' | 'WET_ROCK_DEBRIS';

export interface ScooterKinematicsState {
  readonly wheelbaseM: number;
  xM: number;
  zM: number;
  headingRad: number;
  yawRateRadS: number;
  speedMps: number;
  longitudinalAccelMps2: number;
  lateralAccelMps2: number;
  cargoMassKg: number;
  cgHeightM: number;
  steerInputPrev: number;
  forkSteerRad: number;
  counterSteerImpulseRad: number;
  leanRad: number;
  leanVelRadS: number;
  equilibriumLeanRad: number;
  instantaneousTurnRadiusM: number;
  surfaceMu: number;
  lateralSlipRatio: number;
  longitudinalSlipRatio: number;
  combinedSlipRatio: number;
  lowsideWarningActive: boolean;
  visorDropletDensity01: number;
  visorFogging01: number;
  kickstandDown: boolean;
  substepsLastTick: number;
  nanCount: number;
}

export interface ScooterKinematicsStepInput {
  readonly dtSec: number;
  readonly throttle01: number;
  readonly brake01: number;
  readonly steerCommand: number;
  readonly cargoMassKg: number;
  readonly surfaceCondition: ScooterSurfaceCondition;
  readonly rainIntensity01: number;
  readonly ambientHumidity01?: number | undefined;
  readonly lateralWindForceN?: number | undefined;
  readonly wetTireGripBonusMu?: number | undefined;
  readonly visorAntiFogBonus01?: number | undefined;
}

export function computeScooterCgHeightM(cargoMassKg: number): number {
  const massRatio = clamp01(
    cargoMassKg / M16_SCOOTER_CONSTANTS.STATUTORY_MAX_CARGO_MASS_KG,
  );
  return lerp(
    M16_SCOOTER_CONSTANTS.CG_HEIGHT_UNLOADED_M,
    M16_SCOOTER_CONSTANTS.CG_HEIGHT_LOADED_M,
    massRatio,
  );
}

export function resolveScooterSurfaceFrictionMu(
  surfaceCondition: ScooterSurfaceCondition,
  rainIntensity01: number,
  wetTireGripBonusMu: number = 0.0,
): number {
  const wet = clamp01(rainIntensity01);
  const safeBonus = clamp(wetTireGripBonusMu, 0.0, 0.12);
  if (surfaceCondition === 'WET_ROCK_DEBRIS') {
    const debrisBase = lerp(0.46, M16_SCOOTER_CONSTANTS.MU_WET_ROCK_DEBRIS, Math.max(0.5, wet));
    return clamp(debrisBase + safeBonus * 0.5, M16_SCOOTER_CONSTANTS.MU_WET_ROCK_DEBRIS, 0.65);
  }
  if (surfaceCondition === 'WET_ASPHALT') {
    const wetMu = lerp(
      M16_SCOOTER_CONSTANTS.MU_DRY_ASPHALT,
      M16_SCOOTER_CONSTANTS.MU_WET_ASPHALT,
      Math.max(0.35, wet),
    );
    return clamp(wetMu + safeBonus, M16_SCOOTER_CONSTANTS.MU_WET_ASPHALT, 0.94);
  }
  const dryWithLightDamp = lerp(
    M16_SCOOTER_CONSTANTS.MU_DRY_ASPHALT,
    M16_SCOOTER_CONSTANTS.MU_WET_ASPHALT,
    wet * 0.65,
  );
  return clamp(dryWithLightDamp + safeBonus * wet, M16_SCOOTER_CONSTANTS.MU_WET_ASPHALT, 0.95);
}

export function computeScooterMinTurnRadiusM(speedMps: number, surfaceMu: number = 0.92): number {
  const safeSpeed = Math.max(0.0, Number.isFinite(speedMps) ? speedMps : 0.0);
  const safeMu = clamp(surfaceMu, 0.25, 1.1);
  const geometricMinM = M16_SCOOTER_CONSTANTS.ALLEY_MIN_TURN_RADIUS_M;
  if (safeSpeed <= 1.5) {
    return geometricMinM;
  }
  const maxLatTan = Math.min(Math.tan(M16_SCOOTER_CONSTANTS.MAX_LEAN_RAD), safeMu * 0.92);
  const dynamicMinM = (safeSpeed * safeSpeed) / Math.max(0.5, GRAVITY_MPS2 * maxLatTan);
  return Math.max(geometricMinM, dynamicMinM);
}

export function computeScooterTireSlipCurve(
  demandRatio: number,
  cgLoadFactor: number,
): number {
  const x = Math.max(0.0, Number.isFinite(demandRatio) ? demandRatio : 0.0) * cgLoadFactor;
  if (x <= 0.0) {
    return 0.0;
  }
  // Smooth magic-formula saturation curve in [0..1] with steeper knee above 0.72 friction utilization
  const linearPart = 0.42 * x;
  const knee = x > 0.55 ? 0.58 * Math.pow((x - 0.55) / 0.65, 1.65) : 0.0;
  const raw = linearPart + knee;
  return clamp01(raw / (1.0 + Math.max(0.0, raw - 0.92) * 0.85));
}

export function createScooterKinematicsState(): ScooterKinematicsState {
  return {
    wheelbaseM: M16_SCOOTER_CONSTANTS.WHEELBASE_M,
    xM: 0.0,
    zM: 0.0,
    headingRad: 0.0,
    yawRateRadS: 0.0,
    speedMps: 0.0,
    longitudinalAccelMps2: 0.0,
    lateralAccelMps2: 0.0,
    cargoMassKg: 0.0,
    cgHeightM: M16_SCOOTER_CONSTANTS.CG_HEIGHT_UNLOADED_M,
    steerInputPrev: 0.0,
    forkSteerRad: 0.0,
    counterSteerImpulseRad: 0.0,
    leanRad: 0.0,
    leanVelRadS: 0.0,
    equilibriumLeanRad: 0.0,
    instantaneousTurnRadiusM: M16_SCOOTER_CONSTANTS.ALLEY_MIN_TURN_RADIUS_M,
    surfaceMu: M16_SCOOTER_CONSTANTS.MU_DRY_ASPHALT,
    lateralSlipRatio: 0.0,
    longitudinalSlipRatio: 0.0,
    combinedSlipRatio: 0.0,
    lowsideWarningActive: false,
    visorDropletDensity01: 0.0,
    visorFogging01: 0.0,
    kickstandDown: true,
    substepsLastTick: 0,
    nanCount: 0,
  };
}

export function resetScooterKinematicsState(state: ScooterKinematicsState): void {
  state.xM = 0.0;
  state.zM = 0.0;
  state.headingRad = 0.0;
  state.yawRateRadS = 0.0;
  state.speedMps = 0.0;
  state.longitudinalAccelMps2 = 0.0;
  state.lateralAccelMps2 = 0.0;
  state.cargoMassKg = 0.0;
  state.cgHeightM = M16_SCOOTER_CONSTANTS.CG_HEIGHT_UNLOADED_M;
  state.steerInputPrev = 0.0;
  state.forkSteerRad = 0.0;
  state.counterSteerImpulseRad = 0.0;
  state.leanRad = 0.0;
  state.leanVelRadS = 0.0;
  state.equilibriumLeanRad = 0.0;
  state.instantaneousTurnRadiusM = M16_SCOOTER_CONSTANTS.ALLEY_MIN_TURN_RADIUS_M;
  state.surfaceMu = M16_SCOOTER_CONSTANTS.MU_DRY_ASPHALT;
  state.lateralSlipRatio = 0.0;
  state.longitudinalSlipRatio = 0.0;
  state.combinedSlipRatio = 0.0;
  state.lowsideWarningActive = false;
  state.visorDropletDensity01 = 0.0;
  state.visorFogging01 = 0.0;
  state.kickstandDown = true;
  state.substepsLastTick = 0;
  state.nanCount = 0;
}

export function getScooterLeanDeg(state: ScooterKinematicsState): number {
  return state.leanRad * RAD_TO_DEG;
}

export function getScooterForkSteerDeg(state: ScooterKinematicsState): number {
  return state.forkSteerRad * RAD_TO_DEG;
}

export function triggerVisorGloveWipe(state: ScooterKinematicsState): void {
  state.visorDropletDensity01 = clamp01(state.visorDropletDensity01 * 0.12);
  state.visorFogging01 = clamp01(state.visorFogging01 * 0.65);
}

export function stepScooterKinematics(
  state: ScooterKinematicsState,
  input: ScooterKinematicsStepInput,
): void {
  if (!Number.isFinite(input.dtSec) || input.dtSec <= 0.0) {
    state.substepsLastTick = 0;
    return;
  }

  const totalDt = Math.min(input.dtSec, M16_SCOOTER_CONSTANTS.MAX_CALLER_DT_SEC);
  const substeps = Math.max(
    1,
    Math.ceil(totalDt / M16_SCOOTER_CONSTANTS.MAX_SUBSTEP_DT_SEC),
  );
  const dt = totalDt / substeps;

  const throttle = clamp01(input.throttle01);
  const brake = clamp01(input.brake01);
  const steerCmd = clamp(input.steerCommand, -1.0, 1.0);
  const safeCargoKg = clamp(input.cargoMassKg, 0.0, 160.0);
  const rain01 = clamp01(input.rainIntensity01);
  const humidity01 = clamp01(input.ambientHumidity01 ?? (0.55 + 0.4 * rain01));
  const latWindN = clamp(input.lateralWindForceN ?? 0.0, -3500.0, 3500.0);
  const gripBonus = clamp(input.wetTireGripBonusMu ?? 0.0, 0.0, 0.12);
  const antiFogBonus = clamp01(input.visorAntiFogBonus01 ?? 0.0);

  state.cargoMassKg = safeCargoKg;
  state.cgHeightM = computeScooterCgHeightM(safeCargoKg);
  const totalMassKg = M16_SCOOTER_CONSTANTS.CURB_PLUS_RIDER_MASS_KG + safeCargoKg;
  const cgScale = state.cgHeightM / M16_SCOOTER_CONSTANTS.CG_HEIGHT_UNLOADED_M;
  const mu = resolveScooterSurfaceFrictionMu(input.surfaceCondition, rain01, gripBonus);
  state.surfaceMu = mu;

  if (throttle > 0.05 && state.kickstandDown) {
    state.kickstandDown = false;
  }

  const totalSteerDelta = steerCmd - state.steerInputPrev;
  const steerDeltaPerSubstep = totalSteerDelta / substeps;

  for (let s = 0; s < substeps; s += 1) {
    const prevSpeed = state.speedMps;

    // Aerodynamic + rolling drag + CVT drive torque & combined brake deceleration
    const aeroDragMps2 = 0.0021 * prevSpeed * prevSpeed + 0.045 * prevSpeed;
    const massPenalty = M16_SCOOTER_CONSTANTS.CURB_PLUS_RIDER_MASS_KG / totalMassKg;
    const driveAccel = throttle * M16_SCOOTER_CONSTANTS.MAX_DRIVE_ACCEL_MPS2 * massPenalty;
    const maxMuDecel = mu * GRAVITY_MPS2 * 0.94;
    const requestedBrakeDecel = brake * M16_SCOOTER_CONSTANTS.MAX_BRAKE_DECEL_MPS2;
    const effectiveBrakeDecel = Math.min(requestedBrakeDecel, maxMuDecel);

    let netLongAccel = driveAccel - effectiveBrakeDecel - aeroDragMps2;
    if (prevSpeed <= 0.001 && netLongAccel < 0.0) {
      netLongAccel = 0.0;
    }

    state.speedMps = clamp(
      prevSpeed + netLongAccel * dt,
      0.0,
      M16_SCOOTER_CONSTANTS.MAX_SPEED_MPS,
    );
    state.longitudinalAccelMps2 = (state.speedMps - prevSpeed) / dt;

    // Speed-scheduled steering lock: full lock (atan(1.26/1.85)) at alley crawl, tapering at highway speed
    const highSpeedBlend = smoothstep(3.5, 20.0, state.speedMps);
    const maxSteerAtSpeedRad = lerp(
      M16_SCOOTER_CONSTANTS.MAX_LOW_SPEED_STEER_RAD,
      7.5 * DEG_TO_RAD,
      highSpeedBlend,
    );
    const baseSteerRad = steerCmd * maxSteerAtSpeedRad;

    // Counter-steer out-tracking transient above COUNTERSTEER_MIN_SPEED_MPS
    if (state.speedMps >= M16_SCOOTER_CONSTANTS.COUNTERSTEER_MIN_SPEED_MPS) {
      const steerRate = steerDeltaPerSubstep / dt;
      const counterImpulseTarget = clamp(
        -steerRate * M16_SCOOTER_CONSTANTS.COUNTERSTEER_IMPULSE_GAIN * 0.06,
        -0.18,
        0.18,
      );
      state.counterSteerImpulseRad +=
        (counterImpulseTarget - state.counterSteerImpulseRad) *
        Math.min(1.0, M16_SCOOTER_CONSTANTS.COUNTERSTEER_DECAY_PER_SEC * dt);
    } else {
      state.counterSteerImpulseRad *= Math.max(0.0, 1.0 - 12.0 * dt);
    }

    state.forkSteerRad = clamp(
      baseSteerRad + state.counterSteerImpulseRad,
      -M16_SCOOTER_CONSTANTS.MAX_LOW_SPEED_STEER_RAD,
      M16_SCOOTER_CONSTANTS.MAX_LOW_SPEED_STEER_RAD,
    );

    // Kinematic curvature & lateral acceleration
    const kinematicKappa =
      Math.tan(baseSteerRad) / M16_SCOOTER_CONSTANTS.WHEELBASE_M;
    const minRadiusAtSpeed = computeScooterMinTurnRadiusM(state.speedMps, mu);
    const maxAbsKappa = 1.0 / minRadiusAtSpeed;
    const effectiveKappa = clamp(kinematicKappa, -maxAbsKappa, maxAbsKappa);

    state.instantaneousTurnRadiusM =
      Math.abs(effectiveKappa) > 1e-4
        ? Math.max(M16_SCOOTER_CONSTANTS.ALLEY_MIN_TURN_RADIUS_M, 1.0 / Math.abs(effectiveKappa))
        : 999.0;

    const centripetalAccelMps2 = state.speedMps * state.speedMps * effectiveKappa;
    const windLatAccelMps2 = latWindN / totalMassKg;
    state.lateralAccelMps2 = centripetalAccelMps2;

    // Equilibrium roll lean: leans INTO turn (+steerCmd -> +leanRad) and leans INTO opposing crosswind
    const leanFactor =
      state.speedMps > 0.6
        ? ((centripetalAccelMps2 - windLatAccelMps2) / GRAVITY_MPS2) *
          (1.0 + 0.16 * (cgScale - 1.0))
        : 0.0;
    const rawEqLean = Math.atan(leanFactor);
    state.equilibriumLeanRad = clamp(
      rawEqLean,
      -M16_SCOOTER_CONSTANTS.MAX_LEAN_RAD,
      M16_SCOOTER_CONSTANTS.MAX_LEAN_RAD,
    );

    // Second-order damped roll dynamics (higher CG slows natural roll omega slightly)
    const omega = M16_SCOOTER_CONSTANTS.ROLL_NATURAL_OMEGA_RAD_S / Math.sqrt(cgScale);
    const zeta = M16_SCOOTER_CONSTANTS.ROLL_DAMPING_ZETA;
    const leanError = state.equilibriumLeanRad - state.leanRad;
    const leanAccel = omega * omega * leanError - 2.0 * zeta * omega * state.leanVelRadS;
    state.leanVelRadS += leanAccel * dt;
    state.leanRad += state.leanVelRadS * dt;

    if (state.leanRad > M16_SCOOTER_CONSTANTS.MAX_LEAN_RAD) {
      state.leanRad = M16_SCOOTER_CONSTANTS.MAX_LEAN_RAD;
      if (state.leanVelRadS > 0.0) {
        state.leanVelRadS = 0.0;
      }
    } else if (state.leanRad < -M16_SCOOTER_CONSTANTS.MAX_LEAN_RAD) {
      state.leanRad = -M16_SCOOTER_CONSTANTS.MAX_LEAN_RAD;
      if (state.leanVelRadS < 0.0) {
        state.leanVelRadS = 0.0;
      }
    }

    // Tire friction ellipse & slip ratios
    const availAccel = Math.max(1.0, mu * GRAVITY_MPS2);
    const latForceDemand = Math.abs(Math.tan(state.leanRad) * GRAVITY_MPS2 + windLatAccelMps2 * 0.35);
    const longForceDemand = Math.max(requestedBrakeDecel, driveAccel * 0.85);

    const latUtil = latForceDemand / availAccel;
    const longUtil = longForceDemand / availAccel;
    const combinedUtil = Math.hypot(latUtil, longUtil);

    const targetLatSlip = computeScooterTireSlipCurve(latUtil, cgScale);
    const targetLongSlip = computeScooterTireSlipCurve(longUtil, 1.0);
    const targetCombinedSlip = computeScooterTireSlipCurve(combinedUtil, cgScale);

    const slipFollow = Math.min(1.0, 11.0 * dt);
    state.lateralSlipRatio += (targetLatSlip - state.lateralSlipRatio) * slipFollow;
    state.longitudinalSlipRatio += (targetLongSlip - state.longitudinalSlipRatio) * slipFollow;
    state.combinedSlipRatio += (targetCombinedSlip - state.combinedSlipRatio) * slipFollow;
    state.lowsideWarningActive =
      state.combinedSlipRatio >= M16_SCOOTER_CONSTANTS.LOWSIDE_SLIP_WARNING_THRESHOLD;

    // Heading & world position integration (+Z forward at heading = 0, +steer turns right)
    state.yawRateRadS = state.speedMps * effectiveKappa;
    state.headingRad = wrapAngleRad(state.headingRad + state.yawRateRadS * dt);
    const slipDriftMps =
      (windLatAccelMps2 - Math.tan(state.leanRad) * GRAVITY_MPS2 + centripetalAccelMps2) *
      0.04 *
      (1.0 + state.lateralSlipRatio);
    const cosH = Math.cos(state.headingRad);
    const sinH = Math.sin(state.headingRad);
    state.xM += (sinH * state.speedMps + cosH * slipDriftMps) * dt;
    state.zM += (cosH * state.speedMps - sinH * slipDriftMps) * dt;

    // Rain-visor droplet & fog cue state evolution
    const dropletInflux = rain01 * (0.28 + 0.55 * clamp01(state.speedMps / 16.0));
    const aeroShedding =
      (0.08 + 0.42 * smoothstep(10.0, 22.0, state.speedMps)) * (1.0 + 0.65 * antiFogBonus);
    state.visorDropletDensity01 = clamp01(
      state.visorDropletDensity01 + (dropletInflux - aeroShedding * state.visorDropletDensity01) * dt,
    );

    const lowSpeedStagnation = 1.0 - smoothstep(1.5, 8.5, state.speedMps);
    const fogBuildRate =
      (0.06 * humidity01 + 0.12 * rain01) * lowSpeedStagnation * (1.0 - 0.75 * antiFogBonus);
    const fogVentClearRate =
      0.04 + 0.34 * smoothstep(4.0, 14.0, state.speedMps) * (1.0 + 0.5 * antiFogBonus);
    state.visorFogging01 = clamp01(
      state.visorFogging01 + (fogBuildRate - fogVentClearRate * state.visorFogging01) * dt,
    );

    state.steerInputPrev += steerDeltaPerSubstep;
  }

  state.steerInputPrev = steerCmd;
  state.substepsLastTick = substeps;

  if (
    !Number.isFinite(state.xM) ||
    !Number.isFinite(state.zM) ||
    !Number.isFinite(state.leanRad) ||
    !Number.isFinite(state.combinedSlipRatio)
  ) {
    state.nanCount += 1;
    state.leanRad = 0.0;
    state.leanVelRadS = 0.0;
    state.combinedSlipRatio = 0.0;
  }
}

export const ARTICLE_88_MASK_NONE = 0 as const;
export const ARTICLE_88_MASK_MASS_OVER_80KG = 1 << 0;
export const ARTICLE_88_MASK_HEIGHT_ABOVE_SHOULDERS = 1 << 1;
export const ARTICLE_88_MASK_WIDTH_OVER_LIMIT = 1 << 2;
export const ARTICLE_88_MASK_FORWARD_OVERHANG = 1 << 3;
export const ARTICLE_88_MASK_REAR_AXLE_OVERHANG = 1 << 4;

export type Article88ViolationCode =
  | 'MASS_OVER_80KG'
  | 'HEIGHT_ABOVE_SHOULDERS'
  | 'WIDTH_EXCEEDS_HANDLEBAR_PLUS_20CM'
  | 'FORWARD_OVERHANG_PAST_SEAT'
  | 'REAR_OVERHANG_OVER_50CM';

export interface ScooterCargoLoadSpec {
  readonly cargoMassKg: number;
  readonly cargoTopAboveSeatM: number;
  readonly riderShoulderHeightAboveSeatM?: number | undefined;
  readonly cargoWidthM: number;
  readonly handlebarWidthM?: number | undefined;
  readonly forwardOverhangPastSeatRearM: number;
  readonly rearOverhangFromAxleM: number;
}

export interface Article88ValidationResult {
  legal: boolean;
  dispatchAllowed: boolean;
  violationMask: number;
  violationCount: number;
  maxAllowedMassKg: number;
  maxAllowedHeightAboveSeatM: number;
  maxAllowedWidthM: number;
  maxAllowedForwardOverhangM: number;
  maxAllowedRearAxleOverhangM: number;
  statuteCitationZh: string;
  penaltyCitationZh: string;
  fineAmountNt: number;
  fineRangeMinNt: number;
  fineRangeMaxNt: number;
  violations: Article88ViolationCode[];
  summaryZh: string;
}

export function createArticle88ValidationResult(): Article88ValidationResult {
  return {
    legal: true,
    dispatchAllowed: true,
    violationMask: ARTICLE_88_MASK_NONE,
    violationCount: 0,
    maxAllowedMassKg: M16_SCOOTER_CONSTANTS.STATUTORY_MAX_CARGO_MASS_KG,
    maxAllowedHeightAboveSeatM: M16_SCOOTER_CONSTANTS.DEFAULT_SHOULDER_ABOVE_SEAT_M,
    maxAllowedWidthM:
      M16_SCOOTER_CONSTANTS.HANDLEBAR_WIDTH_M + M16_SCOOTER_CONSTANTS.STATUTORY_WIDTH_MARGIN_M,
    maxAllowedForwardOverhangM: M16_SCOOTER_CONSTANTS.STATUTORY_MAX_FORWARD_OVERHANG_M,
    maxAllowedRearAxleOverhangM: M16_SCOOTER_CONSTANTS.STATUTORY_MAX_REAR_AXLE_OVERHANG_M,
    statuteCitationZh: '道路交通安全規則第88條',
    penaltyCitationZh: '道路交通管理處罰條例第31條第5項',
    fineAmountNt: 0,
    fineRangeMinNt: M16_SCOOTER_CONSTANTS.ARTICLE_31_MIN_FINE_NT,
    fineRangeMaxNt: M16_SCOOTER_CONSTANTS.ARTICLE_31_MAX_FINE_NT,
    violations: [],
    summaryZh: '符合道路交通安全規則第88條重型機車附載規定，准予出車配送。',
  };
}

export function validateScooterCargoArticle88Into(
  spec: ScooterCargoLoadSpec,
  out: Article88ValidationResult,
): Article88ValidationResult {
  const handlebarW =
    Number.isFinite(spec.handlebarWidthM) && (spec.handlebarWidthM ?? 0) > 0.3
      ? (spec.handlebarWidthM ?? M16_SCOOTER_CONSTANTS.HANDLEBAR_WIDTH_M)
      : M16_SCOOTER_CONSTANTS.HANDLEBAR_WIDTH_M;
  const shoulderH =
    Number.isFinite(spec.riderShoulderHeightAboveSeatM) &&
    (spec.riderShoulderHeightAboveSeatM ?? 0) > 0.25
      ? (spec.riderShoulderHeightAboveSeatM ?? M16_SCOOTER_CONSTANTS.DEFAULT_SHOULDER_ABOVE_SEAT_M)
      : M16_SCOOTER_CONSTANTS.DEFAULT_SHOULDER_ABOVE_SEAT_M;
  const maxWidthM = Number((handlebarW + M16_SCOOTER_CONSTANTS.STATUTORY_WIDTH_MARGIN_M).toFixed(4));

  out.violations.length = 0;
  let mask = 0;

  if (!Number.isFinite(spec.cargoMassKg) || spec.cargoMassKg < 0.0 || spec.cargoMassKg > 80.0 + 1e-6) {
    mask |= ARTICLE_88_MASK_MASS_OVER_80KG;
    out.violations.push('MASS_OVER_80KG');
  }
  if (!Number.isFinite(spec.cargoTopAboveSeatM) || spec.cargoTopAboveSeatM > shoulderH + 1e-6) {
    mask |= ARTICLE_88_MASK_HEIGHT_ABOVE_SHOULDERS;
    out.violations.push('HEIGHT_ABOVE_SHOULDERS');
  }
  if (!Number.isFinite(spec.cargoWidthM) || spec.cargoWidthM > maxWidthM + 1e-6) {
    mask |= ARTICLE_88_MASK_WIDTH_OVER_LIMIT;
    out.violations.push('WIDTH_EXCEEDS_HANDLEBAR_PLUS_20CM');
  }
  if (
    !Number.isFinite(spec.forwardOverhangPastSeatRearM) ||
    spec.forwardOverhangPastSeatRearM > M16_SCOOTER_CONSTANTS.STATUTORY_MAX_FORWARD_OVERHANG_M + 1e-6
  ) {
    mask |= ARTICLE_88_MASK_FORWARD_OVERHANG;
    out.violations.push('FORWARD_OVERHANG_PAST_SEAT');
  }
  if (
    !Number.isFinite(spec.rearOverhangFromAxleM) ||
    spec.rearOverhangFromAxleM > M16_SCOOTER_CONSTANTS.STATUTORY_MAX_REAR_AXLE_OVERHANG_M + 1e-6
  ) {
    mask |= ARTICLE_88_MASK_REAR_AXLE_OVERHANG;
    out.violations.push('REAR_OVERHANG_OVER_50CM');
  }

  const count = out.violations.length;
  out.violationMask = mask;
  out.violationCount = count;
  out.maxAllowedMassKg = M16_SCOOTER_CONSTANTS.STATUTORY_MAX_CARGO_MASS_KG;
  out.maxAllowedHeightAboveSeatM = shoulderH;
  out.maxAllowedWidthM = maxWidthM;
  out.maxAllowedForwardOverhangM = M16_SCOOTER_CONSTANTS.STATUTORY_MAX_FORWARD_OVERHANG_M;
  out.maxAllowedRearAxleOverhangM = M16_SCOOTER_CONSTANTS.STATUTORY_MAX_REAR_AXLE_OVERHANG_M;
  out.statuteCitationZh = '道路交通安全規則第88條';
  out.penaltyCitationZh = '道路交通管理處罰條例第31條第5項';
  out.fineRangeMinNt = M16_SCOOTER_CONSTANTS.ARTICLE_31_MIN_FINE_NT;
  out.fineRangeMaxNt = M16_SCOOTER_CONSTANTS.ARTICLE_31_MAX_FINE_NT;

  if (count === 0) {
    out.legal = true;
    out.dispatchAllowed = true;
    out.fineAmountNt = 0;
    out.summaryZh = '符合道路交通安全規則第88條重型機車附載規定，准予出車配送。';
  } else {
    out.legal = false;
    out.dispatchAllowed = false;
    const severeOverload = !Number.isFinite(spec.cargoMassKg) || spec.cargoMassKg > 95.0;
    if (count >= 3 || severeOverload) {
      out.fineAmountNt = M16_SCOOTER_CONSTANTS.ARTICLE_31_MAX_FINE_NT;
    } else if (count === 2) {
      out.fineAmountNt = M16_SCOOTER_CONSTANTS.ARTICLE_31_MID_FINE_NT;
    } else {
      out.fineAmountNt = M16_SCOOTER_CONSTANTS.ARTICLE_31_MIN_FINE_NT;
    }
    out.summaryZh = `違反道路交通安全規則第88條（共${count}項超限），依道路交通管理處罰條例第31條第5項處新臺幣${out.fineAmountNt}元罰鍰並禁止出車。`;
  }

  return out;
}

export function validateScooterCargoArticle88(
  spec: ScooterCargoLoadSpec,
): Article88ValidationResult {
  const out = createArticle88ValidationResult();
  return validateScooterCargoArticle88Into(spec, out);
}
