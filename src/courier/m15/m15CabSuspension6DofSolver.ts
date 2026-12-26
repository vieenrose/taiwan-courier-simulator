/**
 * Milestone 15 (v3.0 Living Taiwan World) — 6-DOF Cab-Over-Engine Suspension & Surface Solver.
 * - 2-substep symplectic Euler integrator (clamped <= 0.05s per substep; handles caller dt up to 0.1s)
 * - 6 East-Taiwan spatial-frequency road surface exciters including dual-axle expansion joints
 *   spaced by wheelbaseM / speedMps and 8.5 Hz @ 60 km/h tunnel portal rumble strips
 * - 2-DOF secondary spherical pendulum for hanging 出入平安 cab charm (L=0.14m, zeta=0.11, omega_n=8.37 rad/s)
 */

import {
  DEG_TO_RAD,
  type EastTaiwanSurfaceProfile,
  GRAVITY_MPS2,
  M15_CAB_6DOF_CONSTANTS,
  RAD_TO_DEG,
  clamp,
} from './m15LivingWorldContracts';

export interface CabSuspension6DofState {
  readonly wheelbaseM: number;
  heaveM: number;
  jounceVelMps: number;
  jounceAccelMps2: number;
  pitchRad: number;
  pitchVelRadS: number;
  pitchAccelRadS2: number;
  rollRad: number;
  rollVelRadS: number;
  rollAccelRadS2: number;
  surgeM: number;
  surgeVelMps: number;
  swayM: number;
  swayVelMps: number;
  charmPitchRad: number;
  charmPitchVelRadS: number;
  charmRollRad: number;
  charmRollVelRadS: number;
  wheelDistanceM: number;
  prevRoadCabHeightM: number;
  prevRoadTiltRad: number;
  roadInitialized: boolean;
  triggeredJointAnchorDistM: number;
  triggeredJointHeightM: number;
  verticalPeakG: number;
  surfaceExcitationRmsMps: number;
  substepsLastTick: number;
  nanCount: number;
}

export interface CabSuspensionStepInput {
  readonly dtSec: number;
  readonly speedMps: number;
  readonly longitudinalAccelMps2: number;
  readonly lateralAccelMps2: number;
  readonly crosswindMps?: number;
  readonly surfaceProfile: EastTaiwanSurfaceProfile;
}

export function createCabSuspension6DofState(
  wheelbaseM: number = M15_CAB_6DOF_CONSTANTS.DEFAULT_WHEELBASE_M,
): CabSuspension6DofState {
  const safeWheelbase =
    Number.isFinite(wheelbaseM) && wheelbaseM > 0.8
      ? wheelbaseM
      : M15_CAB_6DOF_CONSTANTS.DEFAULT_WHEELBASE_M;
  return {
    wheelbaseM: safeWheelbase,
    heaveM: 0.0,
    jounceVelMps: 0.0,
    jounceAccelMps2: 0.0,
    pitchRad: 0.0,
    pitchVelRadS: 0.0,
    pitchAccelRadS2: 0.0,
    rollRad: 0.0,
    rollVelRadS: 0.0,
    rollAccelRadS2: 0.0,
    surgeM: 0.0,
    surgeVelMps: 0.0,
    swayM: 0.0,
    swayVelMps: 0.0,
    charmPitchRad: 0.0,
    charmPitchVelRadS: 0.0,
    charmRollRad: 0.0,
    charmRollVelRadS: 0.0,
    wheelDistanceM: 0.0,
    prevRoadCabHeightM: 0.0,
    prevRoadTiltRad: 0.0,
    roadInitialized: false,
    triggeredJointAnchorDistM: -1000.0,
    triggeredJointHeightM: 0.0,
    verticalPeakG: 1.0,
    surfaceExcitationRmsMps: 0.0,
    substepsLastTick: 0,
    nanCount: 0,
  };
}

export function resetCabSuspension6DofState(state: CabSuspension6DofState): void {
  state.heaveM = 0.0;
  state.jounceVelMps = 0.0;
  state.jounceAccelMps2 = 0.0;
  state.pitchRad = 0.0;
  state.pitchVelRadS = 0.0;
  state.pitchAccelRadS2 = 0.0;
  state.rollRad = 0.0;
  state.rollVelRadS = 0.0;
  state.rollAccelRadS2 = 0.0;
  state.surgeM = 0.0;
  state.surgeVelMps = 0.0;
  state.swayM = 0.0;
  state.swayVelMps = 0.0;
  state.charmPitchRad = 0.0;
  state.charmPitchVelRadS = 0.0;
  state.charmRollRad = 0.0;
  state.charmRollVelRadS = 0.0;
  state.wheelDistanceM = 0.0;
  state.prevRoadCabHeightM = 0.0;
  state.prevRoadTiltRad = 0.0;
  state.roadInitialized = false;
  state.triggeredJointAnchorDistM = -1000.0;
  state.triggeredJointHeightM = 0.0;
  state.verticalPeakG = 1.0;
  state.surfaceExcitationRmsMps = 0.0;
  state.substepsLastTick = 0;
  state.nanCount = 0;
}

/**
 * Schedules a discrete transverse bridge expansion-joint bump ahead of the front axle,
 * exciting the front axle immediately as it traverses the seam and the rear axle
 * exact `wheelbaseM / speedMps` seconds later.
 */
export function triggerExpansionJointImpulse(
  state: CabSuspension6DofState,
  jointHeightM: number = 0.035,
): void {
  const safeH = clamp(jointHeightM, -0.065, 0.065);
  state.triggeredJointAnchorDistM = state.wheelDistanceM + 0.06;
  state.triggeredJointHeightM = safeH;
}

function evalHalfCosineBump(distFromCenterM: number, halfWidthM: number, heightM: number): number {
  const a = Math.abs(distFromCenterM);
  if (a >= halfWidthM || halfWidthM <= 1e-5) {
    return 0.0;
  }
  return 0.5 * heightM * (1.0 + Math.cos((Math.PI * distFromCenterM) / halfWidthM));
}

export function sampleEastTaiwanSurfaceDisplacementM(
  profile: EastTaiwanSurfaceProfile,
  wheelDistM: number,
): number {
  const s = Number.isFinite(wheelDistM) ? wheelDistM : 0.0;
  switch (profile) {
    case 'HIGHWAY_SMOOTH_ASPHALT': {
      return (
        0.0011 * Math.sin((2.0 * Math.PI * s) / 14.5) +
        0.0005 * Math.sin((2.0 * Math.PI * s) / 5.2 + 0.7)
      );
    }
    case 'TOWNSHIP_PATCHED_QILOU': {
      return (
        0.0048 * Math.sin((2.0 * Math.PI * s) / 3.4) +
        0.0034 * Math.sin((2.0 * Math.PI * s) / 1.65 + 1.3) +
        0.0021 * Math.cos((2.0 * Math.PI * s) / 0.82)
      );
    }
    case 'BRIDGE_EXPANSION_JOINT': {
      const spacing = M15_CAB_6DOF_CONSTANTS.EXPANSION_JOINT_SPACING_M;
      const nearestJoint = Math.round(s / spacing) * spacing;
      const seamPulse = evalHalfCosineBump(s - nearestJoint, 0.14, 0.028);
      const deckMicro = 0.001 * Math.sin((2.0 * Math.PI * s) / 12.0);
      return seamPulse + deckMicro;
    }
    case 'TUNNEL_PORTAL_RUMBLE_STRIP': {
      const lambda = M15_CAB_6DOF_CONSTANTS.RUMBLE_STRIP_WAVELENGTH_M;
      return 0.0075 * Math.sin((2.0 * Math.PI * s) / lambda);
    }
    case 'HARBOR_CONCRETE_SLAB_SEAM': {
      const slab = M15_CAB_6DOF_CONSTANTS.HARBOR_SLAB_SPACING_M;
      const nearestSeam = Math.round(s / slab) * slab;
      const seamStep = evalHalfCosineBump(s - nearestSeam, 0.09, -0.011);
      const slabCamber = 0.0022 * Math.sin((Math.PI * s) / slab);
      return seamStep + slabCamber;
    }
    case 'DEPOT_SPEED_HUMP': {
      const spacing = M15_CAB_6DOF_CONSTANTS.DEPOT_HUMP_SPACING_M;
      const nearestHump = Math.round(s / spacing) * spacing;
      const halfW = 0.5 * M15_CAB_6DOF_CONSTANTS.DEPOT_HUMP_WIDTH_M;
      return evalHalfCosineBump(
        s - nearestHump,
        halfW,
        M15_CAB_6DOF_CONSTANTS.DEPOT_HUMP_HEIGHT_M,
      );
    }
  }
}

function sampleAxleHeightWithTriggeredJoint(
  state: CabSuspension6DofState,
  profile: EastTaiwanSurfaceProfile,
  axleDistM: number,
): number {
  let z = sampleEastTaiwanSurfaceDisplacementM(profile, axleDistM);
  if (Math.abs(state.triggeredJointHeightM) > 1e-6) {
    z += evalHalfCosineBump(
      axleDistM - state.triggeredJointAnchorDistM,
      0.13,
      state.triggeredJointHeightM,
    );
  }
  return z;
}

export function getCabPitchDeg(state: CabSuspension6DofState): number {
  return state.pitchRad * RAD_TO_DEG;
}

export function getCabRollDeg(state: CabSuspension6DofState): number {
  return state.rollRad * RAD_TO_DEG;
}

export function computeCabMechanicalEnergy(state: CabSuspension6DofState): number {
  const c = M15_CAB_6DOF_CONSTANTS;
  const eHeave =
    0.5 * state.jounceVelMps * state.jounceVelMps +
    0.5 * c.HEAVE_OMEGA_RAD_S * c.HEAVE_OMEGA_RAD_S * state.heaveM * state.heaveM;
  const ePitch =
    0.5 * state.pitchVelRadS * state.pitchVelRadS +
    0.5 * c.PITCH_OMEGA_RAD_S * c.PITCH_OMEGA_RAD_S * state.pitchRad * state.pitchRad;
  const eRoll =
    0.5 * state.rollVelRadS * state.rollVelRadS +
    0.5 * c.ROLL_OMEGA_RAD_S * c.ROLL_OMEGA_RAD_S * state.rollRad * state.rollRad;
  const eSurge =
    0.5 * state.surgeVelMps * state.surgeVelMps +
    0.5 * c.SURGE_OMEGA_RAD_S * c.SURGE_OMEGA_RAD_S * state.surgeM * state.surgeM;
  const eSway =
    0.5 * state.swayVelMps * state.swayVelMps +
    0.5 * c.SWAY_OMEGA_RAD_S * c.SWAY_OMEGA_RAD_S * state.swayM * state.swayM;
  return eHeave + ePitch + eRoll + eSurge + eSway;
}

export function stepCabSuspension6Dof(
  state: CabSuspension6DofState,
  input: CabSuspensionStepInput,
): void {
  if (!Number.isFinite(input.dtSec) || input.dtSec <= 0.0) {
    state.substepsLastTick = 0;
    return;
  }

  const c = M15_CAB_6DOF_CONSTANTS;
  const totalDt = Math.min(input.dtSec, c.MAX_CALLER_DT_SEC);
  const substeps = Math.max(2, Math.ceil(totalDt / c.MAX_SUBSTEP_DT_SEC));
  const h = totalDt / substeps;
  state.substepsLastTick = substeps;

  const speed = Number.isFinite(input.speedMps) ? Math.max(0.0, input.speedMps) : 0.0;
  const aLong = Number.isFinite(input.longitudinalAccelMps2)
    ? clamp(input.longitudinalAccelMps2, -12.0, 8.0)
    : 0.0;
  const aLat = Number.isFinite(input.lateralAccelMps2)
    ? clamp(input.lateralAccelMps2, -12.0, 12.0)
    : 0.0;
  const windMps =
    input.crosswindMps !== undefined && Number.isFinite(input.crosswindMps)
      ? clamp(input.crosswindMps, -45.0, 45.0)
      : 0.0;

  // Steady-state physical targets:
  // Braking (aLong = -4.5 m/s^2) -> +3.2 deg forward pitch dive (transient ~+3.47 deg in [+1.8, +4.5])
  // Cornering (aLat = +0.28g = +2.746 m/s^2) -> +3.4 deg outward roll (transient ~+3.72 deg in [+2.0, +5.2])
  const kPitchPerMps2 = (3.2 * DEG_TO_RAD) / 4.5;
  const kRollPerMps2 = (3.4 * DEG_TO_RAD) / (0.28 * GRAVITY_MPS2);
  const windRollTorqueRad = Math.sign(windMps) * windMps * windMps * 0.000105;

  const steadySurgeTargetM = clamp(-aLong * 0.0042, -c.SURGE_LIMIT_M, c.SURGE_LIMIT_M);
  const steadySwayTargetM = clamp(
    aLat * 0.0052 + windRollTorqueRad * 0.16,
    -c.SWAY_LIMIT_M,
    c.SWAY_LIMIT_M,
  );

  let maxTickVerticalG = 1.0;
  let roadVelSqSum = 0.0;

  if (!state.roadInitialized) {
    const zF0 = sampleAxleHeightWithTriggeredJoint(
      state,
      input.surfaceProfile,
      state.wheelDistanceM,
    );
    const zR0 = sampleAxleHeightWithTriggeredJoint(
      state,
      input.surfaceProfile,
      state.wheelDistanceM - state.wheelbaseM,
    );
    state.prevRoadCabHeightM = 0.84 * zF0 + 0.16 * zR0;
    state.prevRoadTiltRad = (zR0 - zF0) / state.wheelbaseM;
    state.roadInitialized = true;
  }

  for (let step = 0; step < substeps; step += 1) {
    state.wheelDistanceM += speed * h;

    const sFront = state.wheelDistanceM;
    const sRear = sFront - state.wheelbaseM;
    const zFront = sampleAxleHeightWithTriggeredJoint(state, input.surfaceProfile, sFront);
    const zRear = sampleAxleHeightWithTriggeredJoint(state, input.surfaceProfile, sRear);

    // COE cab sits primarily over front axle (84% front / 16% rear)
    const roadCabHeightM = 0.84 * zFront + 0.16 * zRear;
    const roadCabVelMps = clamp((roadCabHeightM - state.prevRoadCabHeightM) / h, -3.2, 3.2);
    state.prevRoadCabHeightM = roadCabHeightM;
    roadVelSqSum += roadCabVelMps * roadCabVelMps;

    // Front wheel rise -> nose tilts back (-pitch); rear wheel rise -> nose pitches forward (+pitch)
    const roadTiltRad = (zRear - zFront) / state.wheelbaseM;
    const roadTiltVelRadS = clamp((roadTiltRad - state.prevRoadTiltRad) / h, -2.5, 2.5);
    state.prevRoadTiltRad = roadTiltRad;

    const rollAsymRad =
      input.surfaceProfile === 'TOWNSHIP_PATCHED_QILOU'
        ? 0.0045 * Math.sin((2.0 * Math.PI * sFront) / 2.3 + 0.9)
        : 0.0;

    // 1. Heave (z_m) symplectic Euler step
    const wH = c.HEAVE_OMEGA_RAD_S;
    const zH = c.HEAVE_ZETA;
    const heaveAccel =
      wH * wH * (roadCabHeightM - state.heaveM) + 2.0 * zH * wH * (roadCabVelMps - state.jounceVelMps);
    state.jounceAccelMps2 = heaveAccel;
    state.jounceVelMps += heaveAccel * h;
    state.heaveM += state.jounceVelMps * h;
    if (state.heaveM > c.HEAVE_LIMIT_M) {
      state.heaveM = c.HEAVE_LIMIT_M;
      if (state.jounceVelMps > 0.0) {
        state.jounceVelMps *= -0.15;
      }
    } else if (state.heaveM < -c.HEAVE_LIMIT_M) {
      state.heaveM = -c.HEAVE_LIMIT_M;
      if (state.jounceVelMps < 0.0) {
        state.jounceVelMps *= -0.15;
      }
    }

    const stepVerticalG = Math.abs(1.0 + heaveAccel / GRAVITY_MPS2);
    if (stepVerticalG > maxTickVerticalG) {
      maxTickVerticalG = stepVerticalG;
    }

    // 2. Pitch (theta_rad) symplectic Euler step
    const wP = c.PITCH_OMEGA_RAD_S;
    const zP = c.PITCH_ZETA;
    const pitchTarget = clamp(
      -aLong * kPitchPerMps2 + roadTiltRad * 1.35,
      -c.PITCH_LIMIT_RAD,
      c.PITCH_LIMIT_RAD,
    );
    const pitchAccel =
      wP * wP * (pitchTarget - state.pitchRad) +
      2.0 * zP * wP * (roadTiltVelRadS * 0.45 - state.pitchVelRadS);
    state.pitchAccelRadS2 = pitchAccel;
    state.pitchVelRadS += pitchAccel * h;
    state.pitchRad += state.pitchVelRadS * h;
    if (state.pitchRad > c.PITCH_LIMIT_RAD) {
      state.pitchRad = c.PITCH_LIMIT_RAD;
      if (state.pitchVelRadS > 0.0) {
        state.pitchVelRadS *= -0.15;
      }
    } else if (state.pitchRad < -c.PITCH_LIMIT_RAD) {
      state.pitchRad = -c.PITCH_LIMIT_RAD;
      if (state.pitchVelRadS < 0.0) {
        state.pitchVelRadS *= -0.15;
      }
    }

    // 3. Roll (phi_rad) symplectic Euler step
    const wR = c.ROLL_OMEGA_RAD_S;
    const zR = c.ROLL_ZETA;
    const rollTarget = clamp(
      aLat * kRollPerMps2 + windRollTorqueRad + rollAsymRad,
      -c.ROLL_LIMIT_RAD,
      c.ROLL_LIMIT_RAD,
    );
    const rollAccel = wR * wR * (rollTarget - state.rollRad) - 2.0 * zR * wR * state.rollVelRadS;
    state.rollAccelRadS2 = rollAccel;
    state.rollVelRadS += rollAccel * h;
    state.rollRad += state.rollVelRadS * h;
    if (state.rollRad > c.ROLL_LIMIT_RAD) {
      state.rollRad = c.ROLL_LIMIT_RAD;
      if (state.rollVelRadS > 0.0) {
        state.rollVelRadS *= -0.15;
      }
    } else if (state.rollRad < -c.ROLL_LIMIT_RAD) {
      state.rollRad = -c.ROLL_LIMIT_RAD;
      if (state.rollVelRadS < 0.0) {
        state.rollVelRadS *= -0.15;
      }
    }

    // 4. Surge (x_m) & Sway (y_m) cab mount bush compliance
    const wSg = c.SURGE_OMEGA_RAD_S;
    const zSg = c.SURGE_ZETA;
    const surgeAccel =
      wSg * wSg * (steadySurgeTargetM - state.surgeM) - 2.0 * zSg * wSg * state.surgeVelMps;
    state.surgeVelMps += surgeAccel * h;
    state.surgeM = clamp(state.surgeM + state.surgeVelMps * h, -c.SURGE_LIMIT_M, c.SURGE_LIMIT_M);

    const wSw = c.SWAY_OMEGA_RAD_S;
    const zSw = c.SWAY_ZETA;
    const swayAccel =
      wSw * wSw * (steadySwayTargetM - state.swayM) - 2.0 * zSw * wSw * state.swayVelMps;
    state.swayVelMps += swayAccel * h;
    state.swayM = clamp(state.swayM + state.swayVelMps * h, -c.SWAY_LIMIT_M, c.SWAY_LIMIT_M);

    // 5. 出入平安 2-DOF Secondary Spherical Pendulum (L = 0.14m, zeta = 0.11, omega_n = 8.37 rad/s)
    // Forced by 3D cab roof-header linear acceleration (chassis accel + surge/sway + roof angular kick)
    const wC = c.CHARM_OMEGA_N_RAD_S;
    const zC = c.CHARM_DAMPING_ZETA;
    const hRoof = c.CHARM_ROOF_MOUNT_HEIGHT_M;
    const effectiveGravity = Math.max(2.0, GRAVITY_MPS2 + heaveAccel);
    const omegaSqScaled = wC * wC * (effectiveGravity / GRAVITY_MPS2);

    const roofLongAccel = aLong + surgeAccel + hRoof * pitchAccel;
    const roofLatAccel = aLat + swayAccel - hRoof * rollAccel;

    // Braking (roofLongAccel < 0) swings charm forward (+charmPitchRad), with ~115-135ms secondary lag
    const charmPitchForcing = (-roofLongAccel / c.CHARM_LENGTH_M) * 0.65 - omegaSqScaled * state.pitchRad * 0.35;
    const charmPitchDdot =
      charmPitchForcing -
      2.0 * zC * wC * state.charmPitchVelRadS -
      omegaSqScaled * state.charmPitchRad;
    state.charmPitchVelRadS += charmPitchDdot * h;
    state.charmPitchRad = clamp(
      state.charmPitchRad + state.charmPitchVelRadS * h,
      -c.CHARM_MAX_ANGLE_RAD,
      c.CHARM_MAX_ANGLE_RAD,
    );

    const charmRollForcing = (roofLatAccel / c.CHARM_LENGTH_M) * 0.65 - omegaSqScaled * state.rollRad * 0.35;
    const charmRollDdot =
      charmRollForcing -
      2.0 * zC * wC * state.charmRollVelRadS -
      omegaSqScaled * state.charmRollRad;
    state.charmRollVelRadS += charmRollDdot * h;
    state.charmRollRad = clamp(
      state.charmRollRad + state.charmRollVelRadS * h,
      -c.CHARM_MAX_ANGLE_RAD,
      c.CHARM_MAX_ANGLE_RAD,
    );
  }

  state.verticalPeakG = maxTickVerticalG;
  state.surfaceExcitationRmsMps = Math.sqrt(roadVelSqSum / substeps);

  // Guard against any numerical NaN contamination
  if (
    !Number.isFinite(state.heaveM) ||
    !Number.isFinite(state.pitchRad) ||
    !Number.isFinite(state.rollRad) ||
    !Number.isFinite(state.charmPitchRad) ||
    !Number.isFinite(state.charmRollRad)
  ) {
    state.nanCount += 1;
    const prevNans = state.nanCount;
    resetCabSuspension6DofState(state);
    state.nanCount = prevNans;
  }
}
