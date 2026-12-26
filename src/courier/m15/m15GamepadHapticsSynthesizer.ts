/**
 * Milestone 15 (v3.0 Living Taiwan World) — Gamepad Dual-Rumble & Trigger Haptics Synthesizer.
 * Synthesizes 4 normalized [0, 1] haptics channels:
 * - lowFreqHeavy: 6-DOF jounce compression, engine lugging (<1,100 RPM @ throttle >0.65), GEAR R dock impact
 * - highFreqCrisp: road micro-texture (rumble strip, slab seams, qilou patches), 排氣煞車 rasp, wet tire scrub
 * - leftTriggerBrakeAbs: hydraulic brake load + 12 Hz square-sine ABS pulse over wet puddles above slip threshold
 * - rightTriggerThrottleLoad: progressive resistance scaled by parcel payload mass (0..1,450 kg) and grade (%)
 * Enforces continuous thermal cap (<= 0.85) and instant zeroing (0.0) on paused, focusBlurred, or onFoot.
 */

import {
  type EastTaiwanSurfaceProfile,
  type GamepadHapticsChannels,
  M15_HAPTICS_CONSTANTS,
  type TruckGearState,
  clamp,
  clamp01,
} from './m15LivingWorldContracts';

export interface GamepadHapticsState {
  absPhaseSec: number;
  thermalEnergy01: number;
  readonly channels: GamepadHapticsChannels;
}

export interface GamepadHapticsInput {
  readonly dtSec: number;
  readonly surfaceProfile: EastTaiwanSurfaceProfile;
  readonly speedMps: number;
  readonly cabJounceVelMps: number;
  readonly cabVerticalPeakG: number;
  readonly engineRpm: number;
  readonly throttle01: number;
  readonly brake01: number;
  readonly exhaustBrakeActive: boolean;
  readonly wetness01: number;
  readonly wheelSlipRatio: number;
  readonly payloadMassKg: number;
  readonly gradePct: number;
  readonly gear: TruckGearState;
  readonly dockBumperImpact01: number;
  readonly paused: boolean;
  readonly focusBlurred: boolean;
  readonly onFoot: boolean;
}

export function createGamepadHapticsState(): GamepadHapticsState {
  return {
    absPhaseSec: 0.0,
    thermalEnergy01: 0.0,
    channels: {
      lowFreqHeavy: 0.0,
      highFreqCrisp: 0.0,
      leftTriggerBrakeAbs: 0.0,
      rightTriggerThrottleLoad: 0.0,
    },
  };
}

export function resetGamepadHapticsState(state: GamepadHapticsState): void {
  state.absPhaseSec = 0.0;
  state.thermalEnergy01 = 0.0;
  state.channels.lowFreqHeavy = 0.0;
  state.channels.highFreqCrisp = 0.0;
  state.channels.leftTriggerBrakeAbs = 0.0;
  state.channels.rightTriggerThrottleLoad = 0.0;
}

function getSurfaceFrequencyWeights(
  profile: EastTaiwanSurfaceProfile,
): readonly [number, number] {
  switch (profile) {
    case 'HIGHWAY_SMOOTH_ASPHALT':
      return [0.04, 0.08] as const;
    case 'TOWNSHIP_PATCHED_QILOU':
      return [0.22, 0.28] as const;
    case 'BRIDGE_EXPANSION_JOINT':
      return [0.58, 0.24] as const;
    case 'TUNNEL_PORTAL_RUMBLE_STRIP':
      return [0.18, 0.72] as const;
    case 'HARBOR_CONCRETE_SLAB_SEAM':
      return [0.26, 0.52] as const;
    case 'DEPOT_SPEED_HUMP':
      return [0.64, 0.14] as const;
  }
}

/**
 * Evaluates a crisp 12 Hz square-sine ABS trigger pulse train in [0, 1].
 */
export function evaluateAbsSquareSinePulse01(phaseSec: number): number {
  const s = Math.sin(2.0 * Math.PI * M15_HAPTICS_CONSTANTS.ABS_PULSE_HZ * phaseSec);
  if (s <= 0.0) {
    return 0.0;
  }
  return clamp01(Math.pow(s, 0.32));
}

export function stepGamepadHaptics(
  state: GamepadHapticsState,
  input: GamepadHapticsInput,
): GamepadHapticsChannels {
  const out = state.channels;

  // Instant zeroing on pause, focus blur, or 1P on-foot dismount
  if (input.paused || input.focusBlurred || input.onFoot) {
    out.lowFreqHeavy = 0.0;
    out.highFreqCrisp = 0.0;
    out.leftTriggerBrakeAbs = 0.0;
    out.rightTriggerThrottleLoad = 0.0;
    const coolDt = Number.isFinite(input.dtSec) ? Math.max(0.0, input.dtSec) : 0.0;
    state.thermalEnergy01 = Math.max(0.0, state.thermalEnergy01 - coolDt * 0.35);
    return out;
  }

  const dt = Number.isFinite(input.dtSec) ? clamp(input.dtSec, 0.0, 0.25) : 0.0;
  const speed01 = clamp01(Math.max(0.0, input.speedMps) / 18.0);
  const throttle = clamp01(input.throttle01);
  const brake = clamp01(input.brake01);
  const wetness = clamp01(input.wetness01);
  const slip = Math.max(0.0, Number.isFinite(input.wheelSlipRatio) ? input.wheelSlipRatio : 0.0);
  const rpm = Math.max(0.0, Number.isFinite(input.engineRpm) ? input.engineRpm : 750.0);

  const weights = getSurfaceFrequencyWeights(input.surfaceProfile);
  const surfLow = weights[0] * speed01;
  const surfHigh = weights[1] * speed01;

  // 1. Heavy Low-Frequency Motor: 6-DOF jounce + engine lugging + GEAR R dock bumper contact
  const jounceImpulse01 =
    clamp01(Math.abs(input.cabJounceVelMps) / 0.42) * 0.45 +
    clamp01((Math.max(1.0, input.cabVerticalPeakG) - 1.08) / 0.85) * 0.52;

  let lugging01 = 0.0;
  if (
    rpm < M15_HAPTICS_CONSTANTS.LUGGING_MAX_RPM &&
    throttle > M15_HAPTICS_CONSTANTS.LUGGING_MIN_THROTTLE
  ) {
    const rpmDeficit01 = clamp01((M15_HAPTICS_CONSTANTS.LUGGING_MAX_RPM - rpm) / 420.0);
    const throttleExcess01 = clamp01(
      (throttle - M15_HAPTICS_CONSTANTS.LUGGING_MIN_THROTTLE) /
        (1.0 - M15_HAPTICS_CONSTANTS.LUGGING_MIN_THROTTLE),
    );
    lugging01 = 0.25 + 0.55 * rpmDeficit01 * (0.4 + 0.6 * throttleExcess01);
  }

  const dockImpact01 =
    input.gear === 'R' ? clamp01(input.dockBumperImpact01) * 0.78 : clamp01(input.dockBumperImpact01) * 0.35;

  const exhaustBrakeActive = input.exhaustBrakeActive && throttle <= 0.08 && rpm > 1250.0;
  const exhaustRpm01 = exhaustBrakeActive ? clamp01((rpm - 1250.0) / 1350.0) : 0.0;

  let rawLow = surfLow + jounceImpulse01 + lugging01 + dockImpact01 + exhaustRpm01 * 0.16;

  // 2. Crisp High-Frequency Motor: surface texture + 排氣煞車 valve rasp + wet puddle hydro-scrub
  const exhaustCrisp01 = exhaustBrakeActive ? 0.24 + 0.42 * exhaustRpm01 : 0.0;
  const wetScrub01 = wetness * clamp01(slip / 0.45) * speed01 * 0.34;
  let rawHigh = surfHigh + exhaustCrisp01 + wetScrub01 + clamp01(Math.abs(input.cabJounceVelMps) / 0.9) * 0.12;

  // 3. Left Trigger: base hydraulic pedal pressure + 12 Hz ABS pulse over wet standing puddles
  const wetAbsActive =
    brake >= M15_HAPTICS_CONSTANTS.WET_ABS_MIN_BRAKE &&
    wetness >= M15_HAPTICS_CONSTANTS.WET_ABS_MIN_WETNESS &&
    slip > M15_HAPTICS_CONSTANTS.WET_ABS_SLIP_THRESHOLD &&
    input.speedMps > 0.6;

  let rawLeftTrigger = brake * 0.2;
  if (wetAbsActive) {
    state.absPhaseSec = (state.absPhaseSec + dt) % 10.0;
    const pulse = evaluateAbsSquareSinePulse01(state.absPhaseSec);
    const slipSeverity = clamp01(
      (slip - M15_HAPTICS_CONSTANTS.WET_ABS_SLIP_THRESHOLD) / 0.32,
    );
    const absDepth = 0.48 + 0.32 * slipSeverity;
    rawLeftTrigger = 0.04 + absDepth * pulse;
  } else {
    state.absPhaseSec = 0.0;
  }

  // 4. Right Trigger: progressive throttle load scaled by parcel payload mass (0..1,450 kg) & grade (%)
  const mass01 = clamp01(Math.max(0.0, input.payloadMassKg) / M15_HAPTICS_CONSTANTS.MAX_PAYLOAD_MASS_KG);
  const uphill01 = clamp01(Math.max(0.0, input.gradePct) / 10.0);
  const loadFactor = 0.16 + 0.42 * mass01 + 0.3 * uphill01 + 0.1 * lugging01;
  let rawRightTrigger = throttle * loadFactor;

  // 5. Continuous thermal protection envelope (never exceeds <= 0.85 duty cap)
  const cap = M15_HAPTICS_CONSTANTS.THERMAL_DUTY_CAP;
  const meanDemand = 0.25 * (clamp01(rawLow) + clamp01(rawHigh) + clamp01(rawLeftTrigger) + clamp01(rawRightTrigger));
  if (meanDemand > 0.55) {
    state.thermalEnergy01 = clamp01(state.thermalEnergy01 + (meanDemand - 0.55) * dt * 0.25);
  } else {
    state.thermalEnergy01 = clamp01(state.thermalEnergy01 - (0.55 - meanDemand) * dt * 0.3);
  }
  const activeThermalCeiling = cap * (1.0 - 0.14 * state.thermalEnergy01);

  rawLow = clamp(rawLow, 0.0, Math.min(cap, activeThermalCeiling));
  rawHigh = clamp(rawHigh, 0.0, Math.min(cap, activeThermalCeiling));
  rawLeftTrigger = clamp(rawLeftTrigger, 0.0, cap);
  rawRightTrigger = clamp(rawRightTrigger, 0.0, cap);

  out.lowFreqHeavy = rawLow;
  out.highFreqCrisp = rawHigh;
  out.leftTriggerBrakeAbs = rawLeftTrigger;
  out.rightTriggerThrottleLoad = rawRightTrigger;
  return out;
}
