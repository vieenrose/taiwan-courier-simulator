import { clamp } from "./coords";

/**
 * Pure longitudinal & drivetrain helpers shared by Truck and automated unit tests.
 *
 * Fixes two Phase-0 driving defects:
 *   1. Neutral RPM: when gear is "N" (|speed| <= 0.3 m/s ≈ 1.08 km/h), RPM strictly
 *      idles at 625 RPM (within [600, 650]), with only a gentle throttle blip when
 *      pressing gas in neutral — never revving to 2,009+ RPM while stopped.
 *   2. Brake-to-reverse latch: holding brake while moving forward decelerates smoothly
 *      and holds cleanly at 0 m/s without creeping backwards. Engaging reverse requires
 *      releasing the brake pedal after coming to a stop, then pressing brake again.
 */

export interface LongitudinalState {
  speed: number;
  /** Latched true when braking from forward motion so holding brake stops at 0 without reversing. */
  brakeHoldLatched: boolean;
}

export interface LongitudinalInput {
  throttle: number; // 0..1
  brake: number;    // 0..1
  handbrake: boolean;
  offroad: boolean;
}

export interface LongitudinalResult {
  speed: number;
  accel: number;
  brakeHoldLatched: boolean;
}

const STOP_EPS_MPS = 0.15;
const PEDAL_EPS = 0.05;
const TOP_REVERSE_MPS = -7;

export function stepLongitudinal(
  state: LongitudinalState,
  input: LongitudinalInput,
  dt: number,
): LongitudinalResult {
  const topSpeed = input.offroad ? 9 : 29; // m/s ≈ 104 km/h on road
  const throttle = clamp(input.throttle, 0, 1);
  const brake = clamp(input.brake, 0, 1);
  let speed = state.speed;
  let brakeHoldLatched = state.brakeHoldLatched;

  // Latch whenever braking from forward travel so holding brake never slips into reverse.
  if (speed > STOP_EPS_MPS && brake > PEDAL_EPS) {
    brakeHoldLatched = true;
  }
  // Release the hold latch once stopped and brake is released (or driver presses throttle).
  if (Math.abs(speed) <= STOP_EPS_MPS && (brake <= PEDAL_EPS || throttle > PEDAL_EPS)) {
    brakeHoldLatched = false;
  }

  let accel = 0;
  const enginePower = 3.1 * (1 - Math.max(0, speed) / (topSpeed + 4));

  if (throttle > PEDAL_EPS) {
    if (speed < -STOP_EPS_MPS) {
      // Pressing throttle while reversing brakes smoothly back toward 0.
      accel += 6.5 * throttle;
    } else if (speed < topSpeed) {
      accel += throttle * Math.max(0.35, enginePower);
    }
  }

  if (brake > PEDAL_EPS) {
    if (speed > STOP_EPS_MPS) {
      // Service braking from forward speed.
      accel -= 6.5 * brake;
    } else if (brakeHoldLatched) {
      // Holding brake after braking from forward motion: lock at 0 m/s.
      speed = 0;
      accel = 0;
    } else if (throttle <= PEDAL_EPS) {
      // Stopped with latch released (or already reversing): pull away in reverse.
      accel -= 2.4 * brake;
    }
  }

  if (input.handbrake) {
    if (Math.abs(speed) <= 0.2) {
      speed = 0;
      accel = 0;
    } else {
      accel -= Math.sign(speed) * 7.5;
    }
  }

  // Aerodynamic drag + rolling resistance (heavier off-road).
  if (!(brakeHoldLatched && brake > PEDAL_EPS && speed === 0)) {
    accel -= speed * (input.offroad ? 0.55 : 0.045);
    accel -= Math.sign(speed) * (input.offroad ? 1.4 : 0.35);
  }

  if (throttle <= PEDAL_EPS && brake <= PEDAL_EPS && Math.abs(speed) < 0.25) {
    accel = -speed * 8;
  }

  const prevSpeed = speed;
  speed += accel * dt;

  // Prevent service braking from crossing zero into reverse while latched.
  if (brakeHoldLatched && prevSpeed >= 0 && speed < 0) {
    speed = 0;
    accel = 0;
  }
  // Prevent handbrake from flipping direction across zero.
  if (input.handbrake && Math.sign(prevSpeed) !== 0 && Math.sign(speed) !== Math.sign(prevSpeed)) {
    speed = 0;
    accel = 0;
  }

  if (speed < TOP_REVERSE_MPS) speed = TOP_REVERSE_MPS;
  if (speed > topSpeed && prevSpeed <= topSpeed) speed = Math.min(speed, topSpeed + 1);
  if (Math.abs(speed) < 0.02 && throttle <= PEDAL_EPS && brake <= PEDAL_EPS) {
    speed = 0;
  }

  return { speed, accel, brakeHoldLatched };
}

export interface EngineTelemetry {
  gear: string;
  rpm: number;
}

const GEAR_BANDS: Record<string, [number, number]> = {
  "1": [0, 12],
  "2": [12, 28],
  "3": [28, 48],
  "4": [48, 68],
  "5": [68, 88],
  "6": [88, 110],
  R: [0, 25],
};

/**
 * Compute diesel engine gear & RPM from speed (m/s) and current throttle (0..1).
 * Guarantees neutral idle stays strictly in [600, 650] when throttle is 0 and
 * speed is <= ~1 km/h (0.3 m/s).
 */
export function computeEngineTelemetry(speedMps: number, throttle = 0): EngineTelemetry {
  const kmh = speedMps * 3.6;
  const absKmh = Math.abs(kmh);
  const thr = clamp(throttle, 0, 1);

  let gear = "N";
  if (speedMps < -0.3) {
    gear = "R";
  } else if (speedMps > 0.3) {
    if (absKmh <= 12) gear = "1";
    else if (absKmh <= 28) gear = "2";
    else if (absKmh <= 48) gear = "3";
    else if (absKmh <= 68) gear = "4";
    else if (absKmh <= 88) gear = "5";
    else gear = "6";
  }

  if (gear === "N") {
    const idleRpm = 625;
    const blip = thr > PEDAL_EPS ? Math.round(thr * 420) : 0;
    return { gear, rpm: idleRpm + blip };
  }

  const [lo, hi] = GEAR_BANDS[gear] ?? [0, 100];
  const frac = clamp((absKmh - lo) / Math.max(1, hi - lo), 0, 1);
  const rpm = Math.round(700 + frac * 1300 + thr * 160);
  return { gear, rpm };
}
