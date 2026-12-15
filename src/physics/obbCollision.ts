import { clamp, worldForwardFromYaw, worldRightFromYaw } from "../engine/coords";

/**
 * Pure 2D/3D Oriented Bounding Box (OBB) SAT Collision & Glancing Deflection Solver.
 * Zero DOM/Babylon dependencies so `npm test` verifies glancing deflection directly.
 *
 * Replaces legacy circle push-out & `speed *= 0.35` wall-glue with:
 *  - Exact Separating Axis Theorem (SAT) overlap & Minimum Translation Vector (MTV)
 *  - Shallow-angle (<25°) guardrail/tunnel glancing deflection preserving >65% tangential speed
 *  - Gentle aligning yaw torque away from barriers so trucks smoothly ride guardrails
 *  - Realistic normal impulse & closing-speed impactKmh for head-on impacts
 */

export type ObstacleKind = "building" | "guardrail" | "tunnel_wall" | "bridge_rail" | "traffic" | "prop";

export interface Obb2D {
  cx: number;
  cz: number;
  halfW: number; // local X half-width
  halfL: number; // local Z half-length
  yaw: number;   // Babylon LH yaw (0 = +Z, +π/2 = +X)
  kind?: ObstacleKind;
  label?: string;
  /** Optional obstacle velocity (for moving AI traffic vehicles). */
  vx?: number;
  vz?: number;
}

export interface SatContact {
  hit: boolean;
  /** Penetration depth along normal (m, > 0 when overlapping). */
  depth: number;
  /** Unit separation normal pointing FROM obstacle B TOWARD vehicle A. */
  nx: number;
  nz: number;
  /** Approximate contact point in world XZ (used for yaw deflection lever arm). */
  contactX: number;
  contactZ: number;
}

export interface GlancingResolution {
  hit: boolean;
  /** Position correction to resolve penetration cleanly. */
  pushX: number;
  pushZ: number;
  /** Resulting velocity after deflection & scrape friction. */
  newVx: number;
  newVz: number;
  /** Signed longitudinal speed along vehicle forward after collision. */
  newSpeed: number;
  /** Gentle aligning yaw deflection delta (rad) for shallow barrier grazes. */
  yawDelta: number;
  /** Pitch jolt impulse (rad/s) for head-on/steep impacts. */
  pitchImpulse: number;
  /** Normal closing speed in km/h (used for realistic damage calculation). */
  impactKmh: number;
  /** True when contact was a shallow glancing scrape (<25°). */
  isGlancing: boolean;
  /** Contact normal pointing away from obstacle. */
  nx: number;
  nz: number;
  kind: ObstacleKind;
}

/** Compute the 4 world-space XZ corners of an Obb2D. */
export function obbCornersXZ(b: Obb2D): [number, number][] {
  const fwd = worldForwardFromYaw(b.yaw);
  const right = worldRightFromYaw(b.yaw);
  const rx = right.x * b.halfW;
  const rz = right.z * b.halfW;
  const fx = fwd.x * b.halfL;
  const fz = fwd.z * b.halfL;
  return [
    [b.cx + rx + fx, b.cz + rz + fz],
    [b.cx - rx + fx, b.cz - rz + fz],
    [b.cx - rx - fx, b.cz - rz - fz],
    [b.cx + rx - fx, b.cz + rz - fz],
  ];
}

function projectExtent(
  box: Obb2D,
  ax: number,
  az: number,
  rx: number,
  rz: number,
  fx: number,
  fz: number,
): number {
  return Math.abs(rx * ax + rz * az) * box.halfW + Math.abs(fx * ax + fz * az) * box.halfL;
}

/**
 * Exact 2D Separating Axis Theorem (SAT) test between vehicle OBB `a` and obstacle OBB `b`.
 * Returns MTV normal pointing from `b` toward `a` so pushing `a` by `(nx * depth, nz * depth)`
 * cleanly separates both boxes with zero overlap.
 */
export function testObbSat(a: Obb2D, b: Obb2D): SatContact {
  const dx = a.cx - b.cx;
  const dz = a.cz - b.cz;

  // Fast bounding-circle broadphase reject
  const maxR = Math.hypot(a.halfW, a.halfL) + Math.hypot(b.halfW, b.halfL);
  if (dx * dx + dz * dz > maxR * maxR) {
    return { hit: false, depth: 0, nx: 0, nz: 0, contactX: 0, contactZ: 0 };
  }

  const aF = worldForwardFromYaw(a.yaw);
  const aR = worldRightFromYaw(a.yaw);
  const bF = worldForwardFromYaw(b.yaw);
  const bR = worldRightFromYaw(b.yaw);

  const axes: [number, number][] = [
    [aR.x, aR.z],
    [aF.x, aF.z],
    [bR.x, bR.z],
    [bF.x, bF.z],
  ];

  let minOverlap = Infinity;
  let bestNx = 0;
  let bestNz = 0;

  for (let i = 0; i < 4; i++) {
    const ax = axes[i][0];
    const az = axes[i][1];
    const centerDist = dx * ax + dz * az;
    const extA = projectExtent(a, ax, az, aR.x, aR.z, aF.x, aF.z);
    const extB = projectExtent(b, ax, az, bR.x, bR.z, bF.x, bF.z);
    const overlap = extA + extB - Math.abs(centerDist);
    if (overlap <= 0) {
      return { hit: false, depth: 0, nx: 0, nz: 0, contactX: 0, contactZ: 0 };
    }
    if (overlap < minOverlap) {
      minOverlap = overlap;
      // Ensure normal points from B toward A
      const sign = centerDist >= 0 ? 1 : -1;
      bestNx = ax * sign;
      bestNz = az * sign;
    }
  }

  // Estimate contact point as the deepest corner of vehicle A along -normal (into B)
  const corners = obbCornersXZ(a);
  let minProj = Infinity;
  let cx = a.cx;
  let cz = a.cz;
  for (const [px, pz] of corners) {
    const p = px * bestNx + pz * bestNz;
    if (p < minProj) {
      minProj = p;
      cx = px;
      cz = pz;
    }
  }

  return {
    hit: true,
    depth: minOverlap,
    nx: bestNx,
    nz: bestNz,
    contactX: cx,
    contactZ: cz,
  };
}

/**
 * Test a vehicle OBB against a circle obstacle (e.g. safety cone / loose prop broadphase).
 */
export function testObbCircle(
  a: Obb2D,
  circleX: number,
  circleZ: number,
  radius: number,
): SatContact {
  const dx = circleX - a.cx;
  const dz = circleZ - a.cz;
  const aF = worldForwardFromYaw(a.yaw);
  const aR = worldRightFromYaw(a.yaw);

  // Transform circle center into OBB local frame
  const lx = dx * aR.x + dz * aR.z;
  const lz = dx * aF.x + dz * aF.z;

  const clampedX = clamp(lx, -a.halfW, a.halfW);
  const clampedZ = clamp(lz, -a.halfL, a.halfL);

  const diffX = lx - clampedX;
  const diffZ = lz - clampedZ;
  const distSq = diffX * diffX + diffZ * diffZ;
  if (distSq >= radius * radius) {
    return { hit: false, depth: 0, nx: 0, nz: 0, contactX: 0, contactZ: 0 };
  }

  const dist = Math.sqrt(distSq);
  // Contact point in world XZ
  const contactX = a.cx + aR.x * clampedX + aF.x * clampedZ;
  const contactZ = a.cz + aR.z * clampedX + aF.z * clampedZ;

  let nx: number;
  let nz: number;
  if (dist > 1e-4) {
    // Normal pointing from circle toward vehicle A
    const lnx = -diffX / dist;
    const lnz = -diffZ / dist;
    nx = aR.x * lnx + aF.x * lnz;
    nz = aR.z * lnx + aF.z * lnz;
  } else {
    nx = -aF.x;
    nz = -aF.z;
  }

  return {
    hit: true,
    depth: radius - dist,
    nx,
    nz,
    contactX,
    contactZ,
  };
}

/**
 * Resolve a vehicle OBB collision against a static or moving obstacle OBB with
 * authentic glancing deflection (<25° graze keeps >65% tangential speed, zero wall glue!)
 * and realistic head-on impact deceleration & pitch jolt.
 */
export function resolveVehicleObbCollision(
  vehicleBox: Obb2D,
  vehicleSpeed: number,
  obstacle: Obb2D,
): GlancingResolution {
  const kind: ObstacleKind = obstacle.kind ?? "building";
  const contact = testObbSat(vehicleBox, obstacle);
  if (!contact.hit) {
    const fwd = worldForwardFromYaw(vehicleBox.yaw);
    return {
      hit: false,
      pushX: 0,
      pushZ: 0,
      newVx: fwd.x * vehicleSpeed,
      newVz: fwd.z * vehicleSpeed,
      newSpeed: vehicleSpeed,
      yawDelta: 0,
      pitchImpulse: 0,
      impactKmh: 0,
      isGlancing: false,
      nx: 0,
      nz: 0,
      kind,
    };
  }

  const fwd = worldForwardFromYaw(vehicleBox.yaw);
  const vx = fwd.x * vehicleSpeed;
  const vz = fwd.z * vehicleSpeed;

  const obsVx = obstacle.vx ?? 0;
  const obsVz = obstacle.vz ?? 0;
  const relVx = vx - obsVx;
  const relVz = vz - obsVz;

  const { nx, nz, depth } = contact;
  // Tangent unit vector perpendicular to contact normal
  let tx = -nz;
  let tz = nx;
  // Orient tangent along current velocity projection
  const vtRaw = relVx * tx + relVz * tz;
  if (vtRaw < 0) {
    tx = -tx;
    tz = -tz;
  }

  const vn = relVx * nx + relVz * nz; // negative when approaching obstacle
  const vt = relVx * tx + relVz * tz; // >= 0 along tangent
  const relSpeed = Math.hypot(relVx, relVz);

  // Cleanly separate with 2 cm clearance slop so zero frame-to-frame wall sticking
  const sep = depth + 0.02;
  const pushX = nx * sep;
  const pushZ = nz * sep;

  // Grazing angle between velocity vector and barrier surface (0° = parallel scrape, 90° = head-on)
  const closingSpeed = Math.max(0, -vn);
  const grazeAngleRad = relSpeed > 0.25 ? Math.asin(clamp(closingSpeed / relSpeed, 0, 1)) : Math.PI * 0.5;
  const grazeAngleDeg = (grazeAngleRad * 180) / Math.PI;
  const isGlancing = grazeAngleDeg < 25 && Math.abs(vt) > 0.5;

  let outVn = vn;
  let outVt = vt;
  let yawDelta = 0;
  let pitchImpulse = 0;

  let newVx: number;
  let newVz: number;

  if (kind === "traffic") {
    // Finite-mass two-body impulse: a 15–43 t heavy rig absorbs only ~22% of the closing
    // velocity against a passenger car / small box truck — never catapulted backwards!
    const massShare = 0.22;
    if (vn < 0) {
      if (isGlancing) {
        const dvN = closingSpeed * 0.30 * massShare;
        const dvT = Math.min(Math.abs(vt), closingSpeed * 0.25 * massShare);
        newVx = vx + nx * dvN - tx * dvT;
        newVz = vz + nz * dvN - tz * dvT;
        pitchImpulse = clamp(closingSpeed * 0.02, 0, 0.15);
      } else {
        const dvN = closingSpeed * 1.15 * massShare;
        const dvT = Math.min(Math.abs(vt), closingSpeed * 0.35 * massShare);
        newVx = vx + nx * dvN - tx * dvT;
        newVz = vz + nz * dvN - tz * dvT;
        pitchImpulse = -Math.sign(vehicleSpeed || 1) * clamp(closingSpeed * 0.06, 0.12, 0.9);
      }
    } else {
      newVx = vx * 0.96;
      newVz = vz * 0.96;
    }
  } else {
    if (vn < 0) {
      if (isGlancing) {
        // Glancing guardrail / tunnel-wall scrape using Coulomb friction impulse (Δv_t = -μ · Δv_n)
        // Substep-invariant: retains ~78%–92% tangential velocity across the entire graze!
        const restitution = 0.08;
        const normalImpulse = closingSpeed * (1 + restitution);
        outVn = closingSpeed * restitution;
        const muScrape = kind === "guardrail" || kind === "tunnel_wall" || kind === "bridge_rail" ? 0.30 : 0.38;
        outVt = Math.max(0, vt - muScrape * normalImpulse);

        // Aligning yaw deflection torque: guides vehicle nose cleanly parallel to barrier tangent
        const fwdDotN = fwd.x * nx + fwd.z * nz; // negative when nose points into wall
        if (fwdDotN < -0.01) {
          const right = worldRightFromYaw(vehicleBox.yaw);
          const rightDotN = right.x * nx + right.z * nz;
          const alignSign = Math.sign(rightDotN) || 1;
          const angleIntoWall = Math.asin(clamp(-fwdDotN, 0, 1));
          yawDelta = alignSign * clamp(angleIntoWall * 0.65, 0.02, 0.24);
        }
        pitchImpulse = clamp(closingSpeed * 0.035, 0, 0.22);
      } else {
        // Head-on or steep static wall impact (>25°): strong impulse arrest + chassis nose-dive jolt
        const restitution = 0.10;
        outVn = closingSpeed * restitution;
        outVt = vt * 0.42;
        pitchImpulse = -Math.sign(vehicleSpeed || 1) * clamp(closingSpeed * 0.12, 0.15, 1.4);
      }
    } else {
      // Already separating — only resolve overlap with minimal side rub
      outVt = vt * 0.992;
    }

    newVx = obsVx + nx * outVn + tx * outVt;
    newVz = obsVz + nz * outVn + tz * outVt;
  }

  // Project resulting velocity onto the post-deflection forward axis
  const newFwd = worldForwardFromYaw(vehicleBox.yaw + yawDelta);
  let newSpeed = newVx * newFwd.x + newVz * newFwd.z;
  // On a steep head-on static wall hit, never allow forward speed to stay positive into the wall
  if (kind !== "traffic" && !isGlancing && vn < -0.8) {
    const fwdIntoWall = fwd.x * nx + fwd.z * nz;
    if (fwdIntoWall < -0.5 && newSpeed > 0) {
      newSpeed = -Math.min(1.5, closingSpeed * 0.08);
    }
  }

  return {
    hit: true,
    pushX,
    pushZ,
    newVx,
    newVz,
    newSpeed,
    yawDelta,
    pitchImpulse,
    impactKmh: closingSpeed * 3.6,
    isGlancing,
    nx,
    nz,
    kind,
  };
}
