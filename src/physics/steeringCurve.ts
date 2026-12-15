import { clamp } from "../engine/coords";

/**
 * Pure non-linear steering & deadzone response curves (zero DOM dependency).
 * Shared by GamepadReader, VehiclePhysics, and unit tests.
 */

export const DEFAULT_GAMEPAD_DEADZONE = 0.12;
export const DEFAULT_STEERING_NON_LINEARITY = 1.8;

/**
 * Apply configurable radial deadzone and power-law non-linearity to a raw [-1, 1] stick axis.
 *  - deadzone clamped to [0.06, 0.25] (default 0.12)
 *  - nonLinearity clamped to [1.0, 2.5] (default 1.8)
 * Preserves exact 0 inside deadzone, exact ±1 at full deflection, and smooth fine center control.
 */
export function applySteeringCurve(
  rawAxis: number,
  deadzone = DEFAULT_GAMEPAD_DEADZONE,
  nonLinearity = DEFAULT_STEERING_NON_LINEARITY,
): number {
  if (!Number.isFinite(rawAxis)) return 0;
  const dz = clamp(deadzone, 0.06, 0.25);
  const nl = clamp(nonLinearity, 1.0, 2.5);
  const absV = Math.abs(rawAxis);
  if (absV <= dz) return 0;
  const norm = clamp((absV - dz) / (1 - dz), 0, 1);
  return Math.sign(rawAxis) * Math.pow(norm, nl);
}

/**
 * Compute speed-adaptive maximum steer wheel angle (rad) for a 6x4 heavy tractor.
 *  - Tight low-speed lock for yard maneuvering (slightly sharper when bobtail)
 *  - Fine progressive highway authority so 80-90 km/h cruising is rock-steady
 */
export function maxSteerAngleRad(absSpeedMps: number, coupled: boolean): number {
  const lowSpeedMax = coupled ? 0.62 : 0.68;
  return lowSpeedMax / (1 + absSpeedMps * 0.105);
}

/**
 * Progressive keyboard steering input shaping:
 *  - Smooth non-linear ramp from center so brief taps nudge lane position delicately at 80 km/h
 *  - Speed-dependent caster self-centering pulls front wheels back smoothly when keys are released
 */
export function stepKeyboardSteerAxis(
  currentAxis: number,
  targetDir: number, // -1, 0, or +1
  absSpeedMps: number,
  dt: number,
): number {
  const speedFrac = clamp(absSpeedMps / 25, 0, 1);
  if (targetDir !== 0) {
    // Slower fine ramp near center at highway speed, responsive full lock at yard speed
    const nearCenter = Math.abs(currentAxis) < 0.35 ? 0.65 : 1.0;
    const rampRate = (2.8 - speedFrac * 1.05) * nearCenter;
    // If reversing steer direction across center, move briskly
    const reversing = Math.sign(currentAxis) !== 0 && Math.sign(currentAxis) !== Math.sign(targetDir);
    const effRate = reversing ? rampRate * 1.9 : rampRate;
    return clamp(currentAxis + Math.sign(targetDir) * effRate * dt, -1, 1);
  }
  // Caster self-centering scales up smoothly with forward speed
  const returnRate = 2.4 + speedFrac * 2.8;
  if (Math.abs(currentAxis) <= returnRate * dt) return 0;
  return currentAxis - Math.sign(currentAxis) * returnRate * dt;
}
