import type {
  CameraPerspectiveMode,
  CockpitPose,
  CockpitTelemetryState,
  FleetVehicleTier,
  Vec3,
  WiperSpeedMode,
  WiperWetnessState,
} from './types.ts';

export const CAB_STEERING_RATIO = 14.5 as const;
export const SCOOTER_STEERING_RATIO = 1.0 as const;

export const CAB_WHEEL_MAX_DEG = 420 as const;
export const SCOOTER_HANDLEBAR_MAX_DEG = 32 as const;

export const WIPER_MAX_SWEEP_RAD = 1.92 as const;

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

const CAB_WHEEL_MAX_RAD = CAB_WHEEL_MAX_DEG * DEG_TO_RAD;
const SCOOTER_HANDLEBAR_MAX_RAD = SCOOTER_HANDLEBAR_MAX_DEG * DEG_TO_RAD;

const INTERMITTENT_DWELL_SEC = 2.2;
const INTERMITTENT_SWEEP_HZ = 0.8;
const LOW_SWEEP_HZ = 0.85;
const HIGH_SWEEP_HZ = 1.65;
const PARK_RETURN_HZ = 0.95;

interface CockpitRigSpec {
  readonly isLeftHandDriveCab: boolean;
  readonly baseEye: Vec3;
  readonly steeringRatio: number;
  readonly maxVisualWheelRad: number;
  readonly maxVerticalTravelM: number;
  readonly maxLateralSwayM: number;
  readonly baseFovDeg: number;
}

const RIG_SPECS: Readonly<Record<FleetVehicleTier, CockpitRigSpec>> = {
  TIER_0_SCOOTER_125: {
    isLeftHandDriveCab: false,
    baseEye: { x: 0, y: 1.46, z: 0.12 },
    steeringRatio: SCOOTER_STEERING_RATIO,
    maxVisualWheelRad: SCOOTER_HANDLEBAR_MAX_RAD,
    maxVerticalTravelM: 0.055,
    maxLateralSwayM: 0,
    baseFovDeg: 76,
  },
  TIER_1_COMPACT_VAN: {
    isLeftHandDriveCab: true,
    baseEye: { x: -0.38, y: 1.54, z: 0.68 },
    steeringRatio: CAB_STEERING_RATIO,
    maxVisualWheelRad: CAB_WHEEL_MAX_RAD,
    maxVerticalTravelM: 0.065,
    maxLateralSwayM: 0.035,
    baseFovDeg: 71,
  },
  TIER_2A_BOX_3T5: {
    isLeftHandDriveCab: true,
    baseEye: { x: -0.52, y: 1.98, z: 1.24 },
    steeringRatio: CAB_STEERING_RATIO,
    maxVisualWheelRad: CAB_WHEEL_MAX_RAD,
    maxVerticalTravelM: 0.075,
    maxLateralSwayM: 0.04,
    baseFovDeg: 69,
  },
  TIER_2B_REEFER_DUAL: {
    isLeftHandDriveCab: true,
    baseEye: { x: -0.54, y: 2.02, z: 1.26 },
    steeringRatio: CAB_STEERING_RATIO,
    maxVisualWheelRad: CAB_WHEEL_MAX_RAD,
    maxVerticalTravelM: 0.075,
    maxLateralSwayM: 0.04,
    baseFovDeg: 69,
  },
};

function cleanZero(value: number): number {
  return value === 0 ? 0 : value;
}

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

function evaluateSawtoothSineBladeAngle(cyclePhase01: number): number {
  const u = clamp(cyclePhase01, 0, 1);
  if (u <= 0 || u >= 1) {
    return 0;
  }
  const triangle = 1 - Math.abs(2 * u - 1);
  const smoothSine = Math.sin(Math.PI * u);
  const blended = 0.35 * triangle + 0.65 * smoothSine;
  return cleanZero(clamp(WIPER_MAX_SWEEP_RAD * blended, 0, WIPER_MAX_SWEEP_RAD));
}

export function computeCockpitPose(
  tierId: FleetVehicleTier,
  steerRad: number,
  speedKmh: number,
  suspensionJolt: number,
): CockpitPose {
  const spec = RIG_SPECS[tierId];
  const safeSteerRad = Number.isFinite(steerRad) ? steerRad : 0;
  const safeSpeedKmh = clamp(Math.abs(speedKmh), 0, 140);
  const safeJolt = Number.isFinite(suspensionJolt) ? suspensionJolt : 0;

  const rawVisualWheelRad = safeSteerRad * spec.steeringRatio;
  const wheelVisualAngleRad = cleanZero(
    clamp(rawVisualWheelRad, -spec.maxVisualWheelRad, spec.maxVisualWheelRad),
  );
  const wheelVisualAngleDeg = cleanZero(wheelVisualAngleRad * RAD_TO_DEG);

  const speedNorm = clamp(safeSpeedKmh / 90, 0, 1);
  const speedRoadSettleY = -0.006 * speedNorm;
  const softJoltY = Math.tanh(safeJolt * 1.35) * (spec.maxVerticalTravelM * 0.92);
  const headBobOffsetY = cleanZero(
    clamp(softJoltY + speedRoadSettleY, -spec.maxVerticalTravelM, spec.maxVerticalTravelM),
  );

  const lateralLean =
    spec.maxLateralSwayM > 0
      ? clamp(-Math.tanh(safeSteerRad * 1.8) * spec.maxLateralSwayM, -spec.maxLateralSwayM, spec.maxLateralSwayM)
      : 0;

  const eyeX = spec.isLeftHandDriveCab ? cleanZero(spec.baseEye.x + lateralLean) : 0;
  const eyeY = cleanZero(spec.baseEye.y + headBobOffsetY);
  const eyeZ = cleanZero(spec.baseEye.z - 0.008 * speedNorm);

  const cabPitchTiltRad = cleanZero(
    clamp(Math.tanh(safeJolt * 0.8) * 0.035 - 0.006 * speedNorm, -0.045, 0.045),
  );
  const fovDeg = cleanZero(spec.baseFovDeg + 3.5 * speedNorm);

  const withinVerticalBounds = Math.abs(eyeY - spec.baseEye.y) <= spec.maxVerticalTravelM + 1e-9;
  const withinLateralBounds = spec.isLeftHandDriveCab
    ? eyeX < 0 && Math.abs(eyeX - spec.baseEye.x) <= spec.maxLateralSwayM + 1e-9
    : eyeX === 0;

  return {
    tierId,
    isLeftHandDriveCab: spec.isLeftHandDriveCab,
    baseEyeOffsetLocal: spec.baseEye,
    eyeOffsetLocal: {
      x: eyeX,
      y: eyeY,
      z: eyeZ,
    },
    steeringRatio: spec.steeringRatio,
    wheelVisualAngleRad,
    wheelVisualAngleDeg,
    headBobOffsetY,
    maxVerticalTravelM: spec.maxVerticalTravelM,
    cabPitchTiltRad,
    fovDeg,
    withinCabBounds: withinVerticalBounds && withinLateralBounds,
  };
}

export function createInitialWiperState(): WiperWetnessState {
  return {
    mode: 'off',
    cyclePhase01: 0,
    bladeAngleRad: 0,
    sweepDeltaRad: 0,
    angularVelocityRadPerSec: 0,
    windshieldWetness01: 0,
    clearedArcFactor01: 0,
    dwellRemainingSec: 0,
  };
}

export function stepWiperAndWetness(
  prev: WiperWetnessState,
  mode: WiperSpeedMode,
  rainIntensity01: number,
  dtSec: number,
): WiperWetnessState {
  const dt = Number.isFinite(dtSec) && dtSec > 0 ? Math.min(dtSec, 2.0) : 0;
  const rain = clamp(rainIntensity01, 0, 1);

  let nextPhase = clamp(prev.cyclePhase01, 0, 1);
  let nextDwell = Math.max(0, Number.isFinite(prev.dwellRemainingSec) ? prev.dwellRemainingSec : 0);

  if (dt > 0) {
    switch (mode) {
      case 'off': {
        nextDwell = 0;
        if (nextPhase > 0) {
          const foldedReturnPhase = nextPhase < 0.5 ? 1 - nextPhase : nextPhase;
          const advanced = foldedReturnPhase + PARK_RETURN_HZ * dt;
          nextPhase = advanced >= 1 ? 0 : advanced;
        }
        break;
      }
      case 'intermittent': {
        if (prev.mode !== 'intermittent') {
          nextDwell = 0;
        }
        if (nextDwell > 0) {
          if (dt < nextDwell) {
            nextDwell = cleanZero(nextDwell - dt);
            nextPhase = 0;
          } else {
            const activeDt = dt - nextDwell;
            nextDwell = 0;
            const advanced = activeDt * INTERMITTENT_SWEEP_HZ;
            if (advanced >= 1) {
              nextPhase = 0;
              nextDwell = INTERMITTENT_DWELL_SEC;
            } else {
              nextPhase = advanced;
            }
          }
        } else {
          const advanced = nextPhase + dt * INTERMITTENT_SWEEP_HZ;
          if (advanced >= 1) {
            nextPhase = 0;
            nextDwell = INTERMITTENT_DWELL_SEC;
          } else {
            nextPhase = advanced;
          }
        }
        break;
      }
      case 'low': {
        nextDwell = 0;
        nextPhase = (nextPhase + dt * LOW_SWEEP_HZ) % 1;
        break;
      }
      case 'high': {
        nextDwell = 0;
        nextPhase = (nextPhase + dt * HIGH_SWEEP_HZ) % 1;
        break;
      }
    }
  }

  nextPhase = cleanZero(nextPhase);
  const nextBladeAngleRad = evaluateSawtoothSineBladeAngle(nextPhase);
  const signedDeltaRad = nextBladeAngleRad - prev.bladeAngleRad;

  let totalArcTraversedRad = Math.abs(signedDeltaRad);
  if (dt > 0 && mode !== 'off') {
    const prevU = clamp(prev.cyclePhase01, 0, 1);
    if (prevU < 0.5 && nextPhase > 0.5) {
      totalArcTraversedRad =
        (WIPER_MAX_SWEEP_RAD - prev.bladeAngleRad) + (WIPER_MAX_SWEEP_RAD - nextBladeAngleRad);
    } else if (nextPhase < prevU && prevU > 0) {
      totalArcTraversedRad = prev.bladeAngleRad + nextBladeAngleRad;
    }
  }

  const sweepDeltaRad = cleanZero(Math.max(0, totalArcTraversedRad));
  const angularVelocityRadPerSec = dt > 0 ? cleanZero(signedDeltaRad / dt) : 0;

  const rainDeposit = rain * 0.44 * dt;
  const dryEvaporation = (1 - rain) * 0.03 * dt;
  const preWipeWetness = clamp(prev.windshieldWetness01 + rainDeposit - dryEvaporation, 0, 1);

  const sweepArcRatio = sweepDeltaRad / WIPER_MAX_SWEEP_RAD;
  const wipedMoisture = Math.min(preWipeWetness, sweepArcRatio * (0.72 * preWipeWetness + 0.08));
  const windshieldWetness01 = cleanZero(clamp(preWipeWetness - wipedMoisture, 0, 1));

  const clearedGain =
    preWipeWetness > 0.005
      ? sweepArcRatio * (0.55 + 0.45 * preWipeWetness)
      : sweepArcRatio * 0.08;
  const clearedDecay = (0.07 + 0.58 * rain) * dt;
  const clearedArcFactor01 = cleanZero(
    clamp(prev.clearedArcFactor01 + clearedGain - clearedDecay, 0, 1),
  );

  return {
    mode,
    cyclePhase01: nextPhase,
    bladeAngleRad: nextBladeAngleRad,
    sweepDeltaRad,
    angularVelocityRadPerSec,
    windshieldWetness01,
    clearedArcFactor01,
    dwellRemainingSec: nextDwell,
  };
}

export function shouldCullExteriorCargoIn1p(
  perspective: CameraPerspectiveMode,
  tierId: FleetVehicleTier,
): boolean {
  return perspective === 'cockpit_1p' && tierId !== 'TIER_0_SCOOTER_125';
}

export function cycleWiperSpeedMode(current: WiperSpeedMode): WiperSpeedMode {
  switch (current) {
    case 'off':
      return 'intermittent';
    case 'intermittent':
      return 'low';
    case 'low':
      return 'high';
    case 'high':
      return 'off';
  }
}

export function buildCockpitTelemetryState(params: {
  readonly tierId: FleetVehicleTier;
  readonly perspective: CameraPerspectiveMode;
  readonly pose: CockpitPose;
  readonly wiper: WiperWetnessState;
  readonly speedKmh: number;
  readonly headlightsOn: boolean;
  readonly blinkerLeftOn: boolean;
  readonly blinkerRightOn: boolean;
  readonly tailLiftLocked: boolean;
  readonly reeferSetpointCelsius?: number | null | undefined;
}): CockpitTelemetryState {
  const reeferSetpoint =
    params.tierId === 'TIER_2B_REEFER_DUAL'
      ? (params.reeferSetpointCelsius ?? -18)
      : null;

  return {
    tierId: params.tierId,
    perspective: params.perspective,
    cullExteriorCargo: shouldCullExteriorCargoIn1p(params.perspective, params.tierId),
    pose: params.pose,
    wiper: params.wiper,
    speedDisplayKmh: cleanZero(Math.round(Math.max(0, params.speedKmh))),
    headlightsOn: params.headlightsOn,
    blinkerLeftOn: params.blinkerLeftOn,
    blinkerRightOn: params.blinkerRightOn,
    tailLiftLocked: params.tailLiftLocked,
    reeferSetpointCelsius: reeferSetpoint,
  };
}
