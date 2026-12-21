/**
 * Canonical Babylon.js Left-Handed (LH) Coordinate Convention for Taiwan Courier Simulator.
 *
 * World Space (Babylon LH):
 *   - North = +Z (0, 0, +1)
 *   - South = -Z (0, 0, -1)
 *   - East  = +X (+1, 0, 0)  -> Pacific Ocean along Taiwan's east coast (台11線)
 *   - West  = -X (-1, 0, 0)  -> Coastal Range (海岸山脈) / Central Mountains
 *   - Up    = +Y (0, +1, 0)
 *
 * LH Cross Product Verification:
 *   Babylon's Vector3.Cross(a, b) computes (ay*bz - az*by, az*bx - ax*bz, ax*by - ay*bx).
 *   In LH space:
 *     right = cross(UP, forward)
 *     left  = cross(forward, UP) = -right
 *   When heading South along 台11線 (yaw = π, forward = (0, 0, -1)):
 *     left  = (+1, 0, 0) = East  (Pacific Ocean is on the driver's LEFT)
 *     right = (-1, 0, 0) = West  (Coastal Range mountains are on the driver's RIGHT)
 *
 * Vehicle Local Space (Babylon LH, rotation.y = yaw):
 *   - Forward = +Z (0, 0, +1)
 *   - Up      = +Y (0, +1, 0)
 *   - Right   = +X (+1, 0, 0)  -> Passenger side in Taiwan LHD
 *   - Left    = -X (-1, 0, 0)  -> Driver side in Taiwan LHD (x = -0.62 m)
 *
 * Heading Yaw Convention:
 *   - yaw = 0       -> North (+Z)
 *   - yaw = +π / 2  -> East  (+X)
 *   - yaw = ±π      -> South (-Z)
 *   - yaw = -π / 2  -> West  (-X)
 *   - Increasing yaw rotates clockwise when viewed from +Y (turning RIGHT).
 *   - Decreasing yaw rotates counter-clockwise when viewed from +Y (turning LEFT).
 */

export interface Vec2XZ {
  readonly x: number;
  readonly z: number;
}

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export const WORLD_NORTH: Vec3 = Object.freeze({ x: 0, y: 0, z: 1 });
export const WORLD_SOUTH: Vec3 = Object.freeze({ x: 0, y: 0, z: -1 });
export const WORLD_EAST: Vec3 = Object.freeze({ x: 1, y: 0, z: 0 });
export const WORLD_WEST: Vec3 = Object.freeze({ x: -1, y: 0, z: 0 });
export const WORLD_UP: Vec3 = Object.freeze({ x: 0, y: 1, z: 0 });

export const VEHICLE_FORWARD: Vec3 = Object.freeze({ x: 0, y: 0, z: 1 });
export const VEHICLE_UP: Vec3 = Object.freeze({ x: 0, y: 1, z: 0 });
export const VEHICLE_RIGHT: Vec3 = Object.freeze({ x: 1, y: 0, z: 0 });
export const VEHICLE_LEFT: Vec3 = Object.freeze({ x: -1, y: 0, z: 0 });

/** Canonical Taiwan LHD driver lateral offset in vehicle local space (-X = vehicle left). */
export const LHD_DRIVER_LOCAL_X = -0.62;

/** Algebraic cross product matching Babylon.js Vector3.Cross in LH space. */
export function crossLH(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** Wrap an angle in radians into (-π, π]. */
export function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a <= -Math.PI) a += Math.PI * 2;
  return a;
}

/** World forward unit XZ vector for a Babylon LH heading yaw (0 = +Z North, +π/2 = +X East). */
export function worldForwardFromYaw(yaw: number): Vec2XZ {
  return { x: Math.sin(yaw), z: Math.cos(yaw) };
}

/** World right unit XZ vector for a Babylon LH heading yaw (equals cross(UP, forward)). */
export function worldRightFromYaw(yaw: number): Vec2XZ {
  return { x: Math.cos(yaw), z: -Math.sin(yaw) };
}

/** World left unit XZ vector for a Babylon LH heading yaw (equals cross(forward, UP)). */
export function worldLeftFromYaw(yaw: number): Vec2XZ {
  return { x: -Math.cos(yaw), z: Math.sin(yaw) };
}

/**
 * Signed relative bearing in radians from the vehicle's forward heading to target delta (dx, dz).
 *   0       = straight ahead
 *   +π / 2  = directly to driver's RIGHT  (matches CSS rotate(+90deg) clockwise)
 *   -π / 2  = directly to driver's LEFT   (matches CSS rotate(-90deg) counter-clockwise)
 *   ±π      = directly behind
 */
export function relativeBearingRad(headingYaw: number, dx: number, dz: number): number {
  if (dx === 0 && dz === 0) return 0;
  const targetBearing = Math.atan2(dx, dz);
  return wrapAngle(targetBearing - headingYaw);
}

/**
 * Transform a vehicle-local (localX, localZ) offset into world XZ coordinates.
 * Vehicle local +Z = forward, +X = right, -X = left (Taiwan LHD driver side).
 */
export function vehicleLocalToWorldXZ(
  originX: number,
  originZ: number,
  yaw: number,
  localX: number,
  localZ: number,
): Vec2XZ {
  const fwd = worldForwardFromYaw(yaw);
  const right = worldRightFromYaw(yaw);
  return {
    x: originX + fwd.x * localZ + right.x * localX,
    z: originZ + fwd.z * localZ + right.z * localX,
  };
}


/**
 * Phase 7 compass heading (degrees clockwise from North) derived from the truck
 * CHASSIS forward vector in Babylon LH world coords: N=+Z, E=+X, S=-Z, W=-X.
 * `Math.atan2(fwd.x, fwd.z)` maps a stopped south-facing truck (fwd = (0,-1)) to 180° => S.
 */
export function compassHeadingFromForward(fwdX: number, fwdZ: number): number {
  return ((Math.atan2(fwdX, fwdZ) * 180) / Math.PI + 360) % 360;
}

export function compassCardinalFromHeading(deg: number): string {
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][idx];
}
