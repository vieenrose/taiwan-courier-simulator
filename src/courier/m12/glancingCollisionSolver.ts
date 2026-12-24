// POSL-NC v1.0 — Copyright (c) 2026 Luigi LIU

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface GlancingContactInput {
  readonly velocityMps: Vec3;
  readonly contactNormal: Vec3;
  readonly obstacleHeightM?: number;
  readonly rawSnagYawTorqueNm?: number;
  readonly vehicleMassKg?: number;
  readonly wallFrictionMu?: number;
}

export interface GlancingContactResolution {
  readonly resolvedVelocityMps: Vec3;
  readonly resolvedYawTorqueNm: number;
  readonly grazingAngleDeg: number;
  readonly speedRetentionRatio: number;
  readonly isGlancingScrape: boolean;
  readonly isCurbClimb: boolean;
  readonly isHardSnag: boolean;
  readonly wheelLiftDeltaVyMps: number;
  readonly wheelLiftImpulseNs: number;
}

export const GLANCING_MAX_ANGLE_DEG = 25.0;
export const WALL_SLIDE_MU = 0.08;
export const MAX_GLANCING_SPEED_LOSS = 0.18;
export const BEVEL_CURB_MAX_HEIGHT_M = 0.22;
export const CURB_CLIMB_MAX_SPEED_KMH = 26.0;

const GRAVITY_MPS2 = 9.80665;
const RAD_TO_DEG = 180 / Math.PI;
const NORMAL_BOUNCE_FACTOR = 0.02;
const HARD_IMPACT_RESTITUTION = 0.12;
const HARD_IMPACT_FRICTION_MU = 0.42;
const DEFAULT_CONTACT_MASS_KG = 1420.0;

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

function sanitizeFinite(value: number, fallback = 0): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Object.is(value, -0) || Math.abs(value) < 1e-12 ? 0 : value;
}

export function resolveGlancingOrCurbContact(
  input: GlancingContactInput,
): GlancingContactResolution {
  const vx = sanitizeFinite(input.velocityMps.x);
  const vy = sanitizeFinite(input.velocityMps.y);
  const vz = sanitizeFinite(input.velocityMps.z);

  const nxRaw = sanitizeFinite(input.contactNormal.x);
  const nzRaw = sanitizeFinite(input.contactNormal.z);

  const speedHoriz = Math.hypot(vx, vz);
  const speedKmh = speedHoriz * 3.6;
  const normalHorizLen = Math.hypot(nxRaw, nzRaw);

  const massKg = Math.max(
    50,
    input.vehicleMassKg !== undefined && Number.isFinite(input.vehicleMassKg)
      ? input.vehicleMassKg
      : DEFAULT_CONTACT_MASS_KG,
  );
  const muWall = clamp(
    input.wallFrictionMu !== undefined && Number.isFinite(input.wallFrictionMu)
      ? input.wallFrictionMu
      : WALL_SLIDE_MU,
    0,
    1,
  );
  const rawTorque = sanitizeFinite(input.rawSnagYawTorqueNm ?? 0);

  if (speedHoriz < 1e-9 || normalHorizLen < 1e-9) {
    return Object.freeze({
      resolvedVelocityMps: Object.freeze({ x: vx, y: vy, z: vz }),
      resolvedYawTorqueNm: 0,
      grazingAngleDeg: 0,
      speedRetentionRatio: 1,
      isGlancingScrape: false,
      isCurbClimb: false,
      isHardSnag: false,
      wheelLiftDeltaVyMps: 0,
      wheelLiftImpulseNs: 0,
    });
  }

  let nHatX = nxRaw / normalHorizLen;
  let nHatZ = nzRaw / normalHorizLen;

  // Ensure outward wall normal opposes incoming horizontal approach component if inward normal was supplied
  const rawDot = vx * nHatX + vz * nHatZ;
  if (rawDot > 0) {
    nHatX = -nHatX;
    nHatZ = -nHatZ;
  }

  const vHatX = vx / speedHoriz;
  const vHatZ = vz / speedHoriz;
  const absCosNormal = clamp(Math.abs(vHatX * nHatX + vHatZ * nHatZ), 0, 1);
  const grazingAngleDeg = sanitizeFinite(Math.asin(absCosNormal) * RAD_TO_DEG);

  const vnSigned = vx * nHatX + vz * nHatZ;
  const vnMag = Math.abs(vnSigned);

  const vtVecX = vx - vnSigned * nHatX;
  const vtVecZ = vz - vnSigned * nHatZ;
  const vtMag = Math.hypot(vtVecX, vtVecZ);

  // Orthonormal horizontal tangent aligned with forward motion
  let tHatX: number;
  let tHatZ: number;
  if (vtMag > 1e-9) {
    tHatX = vtVecX / vtMag;
    tHatZ = vtVecZ / vtMag;
  } else {
    tHatX = -nHatZ;
    tHatZ = nHatX;
  }

  const hasObstacleHeight =
    input.obstacleHeightM !== undefined && Number.isFinite(input.obstacleHeightM);
  const obstacleHeightM = hasObstacleHeight ? Math.max(0, input.obstacleHeightM ?? 0) : Infinity;

  const eligibleCurbClimb =
    obstacleHeightM > 0 &&
    obstacleHeightM <= BEVEL_CURB_MAX_HEIGHT_M &&
    speedKmh <= CURB_CLIMB_MAX_SPEED_KMH;

  if (eligibleCurbClimb) {
    const refLiftVy = Math.sqrt(2 * GRAVITY_MPS2 * obstacleHeightM);
    const approachBlend = clamp(vnMag / Math.max(refLiftVy, 0.35), 0.2, 1.0);
    const wheelLiftDeltaVyMps = sanitizeFinite(refLiftVy * approachBlend);
    const wheelLiftImpulseNs = sanitizeFinite(massKg * wheelLiftDeltaVyMps);

    const heightFrac = clamp(obstacleHeightM / BEVEL_CURB_MAX_HEIGHT_M, 0, 1);
    const forwardRetention = 1 - 0.14 * heightFrac * absCosNormal;
    const outVx = sanitizeFinite(vx * forwardRetention);
    const outVz = sanitizeFinite(vz * forwardRetention);
    const outVy = sanitizeFinite(Math.max(vy, wheelLiftDeltaVyMps));
    const retention = clamp(Math.hypot(outVx, outVz) / speedHoriz, 0, 1.5);

    return Object.freeze({
      resolvedVelocityMps: Object.freeze({ x: outVx, y: outVy, z: outVz }),
      resolvedYawTorqueNm: 0,
      grazingAngleDeg,
      speedRetentionRatio: retention,
      isGlancingScrape: false,
      isCurbClimb: true,
      isHardSnag: false,
      wheelLiftDeltaVyMps,
      wheelLiftImpulseNs,
    });
  }

  if (grazingAngleDeg < GLANCING_MAX_ANGLE_DEG) {
    const minPreservedSpeed = (1 - MAX_GLANCING_SPEED_LOSS) * speedHoriz;
    const tangentialOutMag = Math.max(minPreservedSpeed, vtMag - muWall * vnMag);
    const normalOutMag = NORMAL_BOUNCE_FACTOR * vnMag;

    const outVx = sanitizeFinite(tangentialOutMag * tHatX + normalOutMag * nHatX);
    const outVz = sanitizeFinite(tangentialOutMag * tHatZ + normalOutMag * nHatZ);
    const outHorizSpeed = Math.hypot(outVx, outVz);
    const retention = outHorizSpeed / speedHoriz;

    return Object.freeze({
      resolvedVelocityMps: Object.freeze({ x: outVx, y: vy, z: outVz }),
      resolvedYawTorqueNm: 0,
      grazingAngleDeg,
      speedRetentionRatio: retention,
      isGlancingScrape: true,
      isCurbClimb: false,
      isHardSnag: false,
      wheelLiftDeltaVyMps: 0,
      wheelLiftImpulseNs: 0,
    });
  }

  // Hard snag / steep collision (alpha >= 25 deg on non-climbable wall or high-speed curb)
  const hardTangentialMag = Math.max(0, vtMag - HARD_IMPACT_FRICTION_MU * vnMag);
  const hardNormalMag = HARD_IMPACT_RESTITUTION * vnMag;
  const outVx = sanitizeFinite(hardTangentialMag * tHatX + hardNormalMag * nHatX);
  const outVz = sanitizeFinite(hardTangentialMag * tHatZ + hardNormalMag * nHatZ);
  const retention = Math.hypot(outVx, outVz) / speedHoriz;

  return Object.freeze({
    resolvedVelocityMps: Object.freeze({ x: outVx, y: vy, z: outVz }),
    resolvedYawTorqueNm: sanitizeFinite(rawTorque * 0.65),
    grazingAngleDeg,
    speedRetentionRatio: retention,
    isGlancingScrape: false,
    isCurbClimb: false,
    isHardSnag: true,
    wheelLiftDeltaVyMps: 0,
    wheelLiftImpulseNs: 0,
  });
}
