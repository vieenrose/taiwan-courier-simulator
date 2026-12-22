import {
  CHILLED_TARGET_TEMP_C,
  FROZEN_TARGET_TEMP_C,
} from './m8Types.ts';
import type { DoorIngressState, UnloadTimerBand } from './m8Types.ts';

export const PVC_STRIP_CURTAIN_FLUX_FACTOR = 0.48 as const;
export const UNLOAD_GREEN_LIMIT_SEC = 45 as const;
export const UNLOAD_AMBER_LIMIT_SEC = 75 as const;
export const LATCH_ALARM_SPEED_THRESHOLD_KMH = 3.0 as const;

const REAR_TAILGATE_FROZEN_COEFF_W_PER_K = 22.5;
const REAR_TAILGATE_CHILLED_COEFF_W_PER_K = 46.0;

const RIGHT_SLIDING_FROZEN_COEFF_W_PER_K = 26.0;
const RIGHT_SLIDING_CHILLED_COEFF_W_PER_K = 20.5;

const DUAL_DOOR_CROSS_DRAFT_FACTOR = 1.18;
const CRITICAL_BOUNDARY_COLLAPSE_MULTIPLIER = 1.68;

function clamp(val: number, minVal: number, maxVal: number): number {
  if (val < minVal) {
    return minVal;
  }
  if (val > maxVal) {
    return maxVal;
  }
  return val;
}

export function classifyUnloadTimerBand(
  continuousOpenSec: number,
  anyDoorOpen: boolean,
): UnloadTimerBand {
  if (!anyDoorOpen || continuousOpenSec <= UNLOAD_GREEN_LIMIT_SEC) {
    return 'green';
  }
  if (continuousOpenSec <= UNLOAD_AMBER_LIMIT_SEC) {
    return 'amber';
  }
  return 'critical';
}

export interface InitialDoorStateOptions {
  readonly rearDoorOpen?: boolean | undefined;
  readonly sideDoorOpen?: boolean | undefined;
  readonly pvcStripCurtainFitted?: boolean | undefined;
  readonly vehicleSpeedKmh?: number | undefined;
  readonly continuousOpenSec?: number | undefined;
}

export function createInitialDoorIngressState(
  options?: InitialDoorStateOptions,
): DoorIngressState {
  const rearOpen = options?.rearDoorOpen ?? false;
  const sideOpen = options?.sideDoorOpen ?? false;
  const pvcFitted = options?.pvcStripCurtainFitted ?? true;
  const speedKmh = Math.max(0, options?.vehicleSpeedKmh ?? 0);
  const anyOpen = rearOpen || sideOpen;
  const openSec = anyOpen ? Math.max(0, options?.continuousOpenSec ?? 0) : 0;
  const band = classifyUnloadTimerBand(openSec, anyOpen);

  return {
    rearDoorOpen: rearOpen,
    sideDoorOpen: sideOpen,
    pvcStripCurtainFitted: pvcFitted,
    vehicleSpeedKmh: speedKmh,
    continuousOpenSec: openSec,
    remainingGreenSec: anyOpen
      ? Math.max(0, UNLOAD_GREEN_LIMIT_SEC - openSec)
      : UNLOAD_GREEN_LIMIT_SEC,
    timerBand: band,
    latchForgotOpenAlarm: anyOpen && speedKmh > LATCH_ALARM_SPEED_THRESHOLD_KMH,
    frozenIngressWatts: 0,
    chilledIngressWatts: 0,
    airSpikeRateFrozenCPerMin: 0,
    airSpikeRateChilledCPerMin: 0,
    coreSpikeRateFrozenCPerMin: 0,
    coreSpikeRateChilledCPerMin: 0,
  };
}

export function stepDoorOpenIngress(
  doorState: DoorIngressState,
  ambientC: number,
  humidityPct: number,
  dtSec: number,
): DoorIngressState {
  const safeDt = dtSec > 0 && Number.isFinite(dtSec) ? dtSec : 0;
  const anyOpen = doorState.rearDoorOpen || doorState.sideDoorOpen;
  const speedKmh = Math.max(0, doorState.vehicleSpeedKmh);
  const alarmActive = anyOpen && speedKmh > LATCH_ALARM_SPEED_THRESHOLD_KMH;

  if (!anyOpen) {
    return {
      rearDoorOpen: false,
      sideDoorOpen: false,
      pvcStripCurtainFitted: doorState.pvcStripCurtainFitted,
      vehicleSpeedKmh: speedKmh,
      continuousOpenSec: 0,
      remainingGreenSec: UNLOAD_GREEN_LIMIT_SEC,
      timerBand: 'green',
      latchForgotOpenAlarm: false,
      frozenIngressWatts: 0,
      chilledIngressWatts: 0,
      airSpikeRateFrozenCPerMin: 0,
      airSpikeRateChilledCPerMin: 0,
      coreSpikeRateFrozenCPerMin: 0,
      coreSpikeRateChilledCPerMin: 0,
    };
  }

  const nextOpenSec = doorState.continuousOpenSec + safeDt;
  const band = classifyUnloadTimerBand(nextOpenSec, true);
  const remainingGreenSec = Math.max(0, UNLOAD_GREEN_LIMIT_SEC - nextOpenSec);

  const clampedAmbient = clamp(ambientC, -15.0, 50.0);
  const clampedHumidity = clamp(humidityPct, 0, 100.0);

  // Buoyancy natural convection scales super-linearly with deltaT + moist latent condensation load
  const frozenDeltaT = Math.max(0, clampedAmbient - FROZEN_TARGET_TEMP_C);
  const chilledDeltaT = Math.max(0, clampedAmbient - CHILLED_TARGET_TEMP_C);

  const frozenBuoyancyScale =
    frozenDeltaT * Math.sqrt(Math.max(1.0, frozenDeltaT) / 25.0);
  const chilledBuoyancyScale =
    chilledDeltaT * Math.sqrt(Math.max(1.0, chilledDeltaT) / 20.0);

  const latentHumidityMultiplier = 1.0 + 0.0052 * clampedHumidity;

  let frozenCoeff = 0;
  let chilledCoeff = 0;
  if (doorState.rearDoorOpen) {
    frozenCoeff += REAR_TAILGATE_FROZEN_COEFF_W_PER_K;
    chilledCoeff += REAR_TAILGATE_CHILLED_COEFF_W_PER_K;
  }
  if (doorState.sideDoorOpen) {
    frozenCoeff += RIGHT_SLIDING_FROZEN_COEFF_W_PER_K;
    chilledCoeff += RIGHT_SLIDING_CHILLED_COEFF_W_PER_K;
  }
  if (doorState.rearDoorOpen && doorState.sideDoorOpen) {
    frozenCoeff *= DUAL_DOOR_CROSS_DRAFT_FACTOR;
    chilledCoeff *= DUAL_DOOR_CROSS_DRAFT_FACTOR;
  }

  // Amber & critical open durations collapse the cold air curtain inside the cargo box
  const durationSurgeFactor =
    band === 'green'
      ? 1.0
      : band === 'amber'
        ? 1.0 +
          0.26 *
            ((nextOpenSec - UNLOAD_GREEN_LIMIT_SEC) /
              (UNLOAD_AMBER_LIMIT_SEC - UNLOAD_GREEN_LIMIT_SEC))
        : CRITICAL_BOUNDARY_COLLAPSE_MULTIPLIER +
          Math.min(0.45, (nextOpenSec - UNLOAD_AMBER_LIMIT_SEC) * 0.004);

  const motionWindScoopFactor = alarmActive
    ? 1.0 + Math.min(1.6, (speedKmh - LATCH_ALARM_SPEED_THRESHOLD_KMH) * 0.045)
    : 1.0;

  const curtainFactor = doorState.pvcStripCurtainFitted
    ? PVC_STRIP_CURTAIN_FLUX_FACTOR
    : 1.0;

  const uncurtainedFrozenW =
    frozenCoeff *
    frozenBuoyancyScale *
    latentHumidityMultiplier *
    durationSurgeFactor *
    motionWindScoopFactor;

  const uncurtainedChilledW =
    chilledCoeff *
    chilledBuoyancyScale *
    latentHumidityMultiplier *
    durationSurgeFactor *
    motionWindScoopFactor;

  const frozenIngressWatts = uncurtainedFrozenW * curtainFactor;
  const chilledIngressWatts = uncurtainedChilledW * curtainFactor;

  // Instantaneous spike rate telemetry (°C/min) matching thermal node capacitances
  const airSpikeRateFrozenCPerMin = (frozenIngressWatts / 2400.0) * 60.0;
  const airSpikeRateChilledCPerMin = (chilledIngressWatts / 2700.0) * 60.0;
  const coreSpikeRateFrozenCPerMin = (frozenIngressWatts / 16000.0) * 60.0;
  const coreSpikeRateChilledCPerMin = (chilledIngressWatts / 18000.0) * 60.0;

  return {
    rearDoorOpen: doorState.rearDoorOpen,
    sideDoorOpen: doorState.sideDoorOpen,
    pvcStripCurtainFitted: doorState.pvcStripCurtainFitted,
    vehicleSpeedKmh: speedKmh,
    continuousOpenSec: nextOpenSec,
    remainingGreenSec,
    timerBand: band,
    latchForgotOpenAlarm: alarmActive,
    frozenIngressWatts,
    chilledIngressWatts,
    airSpikeRateFrozenCPerMin,
    airSpikeRateChilledCPerMin,
    coreSpikeRateFrozenCPerMin,
    coreSpikeRateChilledCPerMin,
  };
}
