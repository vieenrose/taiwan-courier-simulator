import { clamp } from "../engine/coords";

/**
 * Heavy-duty 13 L Inline-6 Turbo Diesel & 12-Speed Automated/Sequential Gearbox Model.
 * Pure TypeScript (zero DOM/Babylon dependencies) so unit tests exercise the exact solver.
 *
 * Engine Spec (Scania/Volvo/Fuso 13L heavy highway class):
 *  - 460 hp (343 kW) @ 1,500–1,900 RPM
 *  - 2,250 Nm peak torque plateau across 1,000–1,450 RPM
 *  - Strict 625 RPM idle in Neutral, 2,200 RPM redline, ~90 km/h road speed governor
 *  - 12 Forward gears (14.94 crawler 1st -> 1.00 direct 11th -> 0.78 overdrive 12th)
 *    + Neutral (N) + 2 Reverse gears (R1: -14.94, R2: -11.40), final drive 3.42
 *  - 3-Stage hydraulic Retarder / Exhaust Brake (0/1/2/3), Air-Brake reservoir (0..10.5 bar),
 *    Brake-Hold Stop Latch (zero reverse creep), Parking Handbrake, Cruise Control.
 */

export type TransmissionMode = "auto" | "sequential";

/**
 * Signed gear index representation:
 *   -2 = R2, -1 = R1, 0 = N, 1..16 = forward gears (1..12 on 12-speed, 1..16 on 16-speed)
 */
export type GearIndex = -2 | -1 | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16;

export interface PowertrainSpec {
  readonly engineId: string;
  readonly gearboxId: string;
  readonly peakHp: number;
  readonly peakTorqueNm: number;
  readonly peakPowerKw: number;
  /** Torque/power scale relative to baseline 460 hp / 2,250 Nm engine. */
  readonly torqueScale: number;
  readonly gearCount: 12 | 16;
  readonly gearRatios: Readonly<Record<number, number>>;
  readonly finalDriveRatio: number;
  /** Phase 10: optional chassis configuration (`4x2` | `6x2` | `6x4`). */
  readonly chassisId?: string;
  /** Phase 10: tractor kerb mass for the selected chassis config. */
  readonly tractorMassKg?: number;
  /** Phase 10: drive-axle traction scaling (6x4 = 1.0, 6x2 ≈ 0.90, 4x2 ≈ 0.82). */
  readonly tractionScale?: number;
  /** Phase 10: service brake authority scaling by axle count. */
  readonly brakeScale?: number;
  /** Phase 10: gearbox role (`economy` | `heavy` | `heavy16`). */
  readonly gearboxRole?: "economy" | "heavy" | "heavy16";
}

export const IDLE_RPM = 625;
export const REDLINE_RPM = 2200;
export const GOVERNED_SPEED_KMH = 90;
export const GOVERNED_SPEED_MPS = GOVERNED_SPEED_KMH / 3.6;
export const FINAL_DRIVE_RATIO = 3.42;
export const WHEEL_RADIUS_M = 0.525; // Ø1.05 m 295/80R22.5 heavy truck tire
export const DRIVELINE_EFFICIENCY = 0.85;
export const SHIFT_DURATION_SEC = 0.28;

export const AIR_MAX_BAR = 10.5;
export const AIR_LOW_WARN_BAR = 5.5;
export const AIR_DEGRADE_BAR = 4.5;

/** Exact 12-speed standard gear ratios keyed by GearIndex (-2..12). */
export const GEAR_RATIOS: Record<number, number> = {
  [-2]: -11.40,
  [-1]: -14.94,
  [0]: 0,
  [1]: 14.94,
  [2]: 11.40,
  [3]: 8.70,
  [4]: 6.64,
  [5]: 5.07,
  [6]: 3.87,
  [7]: 2.95,
  [8]: 2.25,
  [9]: 1.72,
  [10]: 1.31,
  [11]: 1.00,
  [12]: 0.78,
};

/** Phase 10: Heavy-Haul 12-speed gearbox ratios (deeper crawler + close mountain steps, 4.10 final drive). */
export const GEAR_RATIOS_HEAVY_12: Record<number, number> = {
  [-2]: -12.80,
  [-1]: -16.41,
  [0]: 0,
  [1]: 16.41,
  [2]: 12.35,
  [3]: 9.45,
  [4]: 7.20,
  [5]: 5.45,
  [6]: 4.15,
  [7]: 3.20,
  [8]: 2.45,
  [9]: 1.88,
  [10]: 1.43,
  [11]: 1.12,
  [12]: 0.86,
};

/** Heavy-haul 16-speed splitter gear ratios (ultra-low 16.41 crawler + tighter mountain steps). */
export const GEAR_RATIOS_16: Record<number, number> = {
  [-2]: -12.80,
  [-1]: -16.41,
  [0]: 0,
  [1]: 16.41,
  [2]: 13.80,
  [3]: 11.28,
  [4]: 9.49,
  [5]: 7.76,
  [6]: 6.53,
  [7]: 5.43,
  [8]: 4.57,
  [9]: 3.59,
  [10]: 3.02,
  [11]: 2.47,
  [12]: 2.08,
  [13]: 1.70,
  [14]: 1.43,
  [15]: 1.19,
  [16]: 0.80,
};

export const DEFAULT_POWERTRAIN_SPEC: PowertrainSpec = Object.freeze({
  engineId: "eng_460",
  gearboxId: "gb_12",
  peakHp: 460,
  peakTorqueNm: 2250,
  peakPowerKw: 343,
  torqueScale: 1.0,
  gearCount: 12,
  gearRatios: GEAR_RATIOS,
  finalDriveRatio: FINAL_DRIVE_RATIO,
  chassisId: "6x4",
  tractorMassKg: 8500,
  tractionScale: 1.0,
  brakeScale: 1.0,
  gearboxRole: "economy",
});

/** Peak hydraulic retarder + exhaust brake force at nominal descent speed (N). */
const RETARDER_MAX_FORCE_N = 34500;
const RETARDER_STAGE_FRAC = [0, 0.37, 0.73, 1.0] as const;

const STOP_EPS_MPS = 0.16;
const PEDAL_EPS = 0.05;

export interface DrivetrainState {
  mode: TransmissionMode;
  gearIndex: GearIndex;
  targetGearIndex: GearIndex;
  rpm: number;
  turboBar: number;          // 0..2.4 bar
  shiftTimer: number;        // >0 during clutch cut between gears
  shiftCooldown: number;     // anti-hunt cooldown between auto shifts
  brakeHoldLatched: boolean; // prevents forward service braking from creeping into reverse
  airPressureBar: number;    // 0..10.5 bar reservoir
  prevBrakeApplied: boolean; // detects new brake applications for air pulse consumption
  retarderStage: 0 | 1 | 2 | 3;
  /** Phase 10: smoothed retarder oil-pressure engagement [0..1] (prevents jerky on/off). */
  retarderEffort: number;
  cruiseEnabled: boolean;
  cruiseTargetKmh: number;
  handbrakeEngaged: boolean;
  /** Phase-8: 90 km/h commercial speed limiter (default ON; toggleable live in Settings). */
  speedLimiterEnabled: boolean;
  /** Emitted events during the latest substep (accumulated for SFX hooks). */
  airHissEvent: boolean;
  shiftEvent: boolean;
}

export interface DrivetrainInput {
  throttle: number; // 0..1
  brake: number;    // 0..1
  handbrake: boolean;
}

export interface DrivetrainStepContext {
  speedMps: number;
  /** Road pitch angle in rad (+ = uphill nose up, - = downhill nose down). */
  pitchRad: number;
  totalMassKg: number;
  coupled: boolean;
  offroad: boolean;
  /** Optional upgraded engine/gearbox powertrain spec (defaults to 460 hp / 12-speed). */
  powertrain?: PowertrainSpec;
}

export interface DrivetrainStepResult {
  netLongitudinalForceN: number;
  driveForceN: number;
  gradeForceN: number;
  dragForceN: number;
  serviceBrakeForceN: number;
  retarderForceN: number;
  engineBrakeForceN: number;
  /** True when the truck is solidly held stationary (brake hold or handbrake). */
  holdZero: boolean;
  effectiveThrottle: number;
}

export function createInitialDrivetrainState(mode: TransmissionMode = "auto"): DrivetrainState {
  return {
    mode,
    gearIndex: 0,
    targetGearIndex: 0,
    rpm: IDLE_RPM,
    turboBar: 0,
    shiftTimer: 0,
    shiftCooldown: 0,
    brakeHoldLatched: false,
    airPressureBar: 10.0,
    prevBrakeApplied: false,
    retarderStage: 0,
    retarderEffort: 0,
    cruiseEnabled: false,
    cruiseTargetKmh: 70,
    handbrakeEngaged: false,
    speedLimiterEnabled: true,
    airHissEvent: false,
    shiftEvent: false,
  };
}

/** Format human-readable ETS2 gear string: "N", "R1", "R2", "A1".."A12", "M1".."M12". */
export function formatGearLabel(gearIndex: GearIndex, mode: TransmissionMode): string {
  if (gearIndex === 0) return "N";
  if (gearIndex === -1) return "R1";
  if (gearIndex === -2) return "R2";
  return `${mode === "auto" ? "A" : "M"}${gearIndex}`;
}

/**
 * Authentic heavy diesel full-load torque curve (Nm), scaled cleanly by `torqueScale`
 * for Garage engine upgrades (380 / 460 / 540 / 620 hp).
 * Default (`torqueScale = 1.0`) is exact 460 hp / 2,250 Nm plateau across 1,000–1,450 RPM.
 */
export function dieselTorqueNm(rpm: number, torqueScale = 1.0): number {
  const r = clamp(rpm, 500, REDLINE_RPM + 200);
  let base: number;
  if (r < 625) {
    base = 1050 + ((r - 500) / 125) * 300;
  } else if (r < 1000) {
    const t = (r - 625) / (1000 - 625);
    const s = t * t * (3 - 2 * t);
    base = 1350 + s * (2250 - 1350);
  } else if (r <= 1450) {
    base = 2250;
  } else if (r <= 1900) {
    const omega = (r * 2 * Math.PI) / 60;
    base = Math.min(2250, 343000 / omega);
  } else if (r <= REDLINE_RPM) {
    const omega1900 = (1900 * 2 * Math.PI) / 60;
    const t1900 = 343000 / omega1900;
    const frac = (r - 1900) / (REDLINE_RPM - 1900);
    base = t1900 * (1 - frac * 0.88);
  } else {
    base = 0;
  }
  return base * torqueScale;
}

/** Compute mechanically coupled engine RPM for a given signed wheel speed & gear index. */
export function rpmFromSpeedAndGear(
  speedMps: number,
  gearIndex: GearIndex,
  powertrain: PowertrainSpec = DEFAULT_POWERTRAIN_SPEC,
): number {
  if (gearIndex === 0) return IDLE_RPM;
  const ratio = powertrain.gearRatios[gearIndex] ?? GEAR_RATIOS[clamp(gearIndex, -2, 12)] ?? 1.0;
  const wheelRps = speedMps / (2 * Math.PI * WHEEL_RADIUS_M);
  const engineRpm = wheelRps * ratio * powertrain.finalDriveRatio * 60;
  return Math.max(IDLE_RPM, Math.abs(engineRpm));
}

/** Compute the optimal automatic launch gear based on mass & road slope. */
function pickLaunchGear(totalMassKg: number, pitchRad: number): GearIndex {
  const gradePct = Math.sin(pitchRad) * 100;
  if (gradePct > 2.2 || totalMassKg > 24000) return 1;
  if (totalMassKg < 11000 && gradePct <= 0.8) return 3; // nimble bobtail launch!
  if (totalMassKg < 18000 && gradePct <= 1.2) return 2;
  return 1;
}

/** Choose the best matching forward gear when syncing to an externally set speed (e.g., teleport/debugSetSim). */
export function pickBestGearForSpeed(
  speedMps: number,
  totalMassKg: number,
  pitchRad: number,
  powertrain: PowertrainSpec = DEFAULT_POWERTRAIN_SPEC,
): GearIndex {
  if (Math.abs(speedMps) <= STOP_EPS_MPS) return 0;
  if (speedMps < -STOP_EPS_MPS) {
    return Math.abs(speedMps) > 3.8 ? -2 : -1;
  }
  const maxG = powertrain.gearCount;
  const gradePct = Math.sin(pitchRad) * 100;
  const targetRpm = gradePct > 2.5 ? 1520 : totalMassKg > 28000 ? 1420 : 1320;
  let bestGear: GearIndex = 1;
  let bestErr = Infinity;
  for (let g = 1; g <= maxG; g++) {
    const r = rpmFromSpeedAndGear(speedMps, g as GearIndex, powertrain);
    const err = Math.abs(r - targetRpm);
    if (r >= 850 && r <= 1980 && err < bestErr) {
      bestErr = err;
      bestGear = g as GearIndex;
    }
  }
  if (!Number.isFinite(bestErr)) {
    return (speedMps > 20 ? maxG : 1) as GearIndex;
  }
  return bestGear;
}

/** Manual sequential shift request (up: +1, down: -1). Returns true if gear changed. */
export function requestSequentialShift(
  state: DrivetrainState,
  delta: 1 | -1,
  speedMps: number,
  powertrain: PowertrainSpec = DEFAULT_POWERTRAIN_SPEC,
): boolean {
  const maxG = powertrain.gearCount;
  const next = state.gearIndex + delta;
  if (next < -2 || next > maxG) return false;
  // Block shifting from forward into reverse while moving forward > 5 km/h
  if (next < 0 && speedMps > 1.4) return false;
  // Block shifting from reverse into forward while reversing > 5 km/h
  if (next > 0 && speedMps < -1.4) return false;
  const target = next as GearIndex;
  // Prevent catastrophic over-rev downshift (>2,350 RPM)
  if (target !== 0 && Math.abs(speedMps) > 1.0 && rpmFromSpeedAndGear(speedMps, target, powertrain) > REDLINE_RPM + 180) {
    return false;
  }
  state.targetGearIndex = target;
  state.gearIndex = target;
  state.shiftTimer = target === 0 ? 0.08 : SHIFT_DURATION_SEC * 0.72;
  state.shiftEvent = true;
  return true;
}

/** Set Retarder stage directly or step by delta (-1 / +1). Cancels Cruise Control when increasing retarder. */
export function adjustRetarderStage(state: DrivetrainState, delta: 1 | -1): 0 | 1 | 2 | 3 {
  const next = clamp(state.retarderStage + delta, 0, 3) as 0 | 1 | 2 | 3;
  if (next > 0 && delta > 0 && state.cruiseEnabled) {
    state.cruiseEnabled = false;
  }
  state.retarderStage = next;
  return next;
}

/** Toggle Cruise Control (requires >= 30 km/h forward, not Neutral/Reverse, handbrake off). */
export function toggleCruiseControl(state: DrivetrainState, speedMps: number): boolean {
  if (state.cruiseEnabled) {
    state.cruiseEnabled = false;
    return false;
  }
  const kmh = speedMps * 3.6;
  if (kmh < 30 || state.gearIndex <= 0 || state.handbrakeEngaged) {
    return false;
  }
  state.cruiseEnabled = true;
  state.cruiseTargetKmh = clamp(Math.round(kmh / 5) * 5, 30, state.speedLimiterEnabled ? GOVERNED_SPEED_KMH : 115);
  return true;
}

/** Adjust Cruise Control target speed by ±5 km/h. */
export function adjustCruiseSpeed(state: DrivetrainState, deltaKmh: number): number {
  const capKmh = state.speedLimiterEnabled ? GOVERNED_SPEED_KMH : 115;
  state.cruiseTargetKmh = clamp(state.cruiseTargetKmh + deltaKmh, 30, capKmh);
  return state.cruiseTargetKmh;
}

/**
 * Step the 12-speed drivetrain, air-brake reservoir, retarder, cruise control,
 * and longitudinal force balance over a single fixed timestep `dt` (1/120 s).
 */
export function stepDrivetrain(
  state: DrivetrainState,
  input: DrivetrainInput,
  ctx: DrivetrainStepContext,
  dt: number,
): DrivetrainStepResult {
  const rawThrottle = clamp(input.throttle, 0, 1);
  const rawBrake = clamp(input.brake, 0, 1);
  const speed = ctx.speedMps;
  const absSpeed = Math.abs(speed);
  const sinPitch = Math.sin(ctx.pitchRad);
  const cosPitch = Math.cos(ctx.pitchRad);
  const mass = Math.max(4000, ctx.totalMassKg);
  const gradePct = sinPitch * 100;

  // Handbrake change emits pneumatic air hiss!
  if (input.handbrake !== state.handbrakeEngaged) {
    state.handbrakeEngaged = input.handbrake;
    state.airPressureBar = Math.max(0, state.airPressureBar - 0.22);
    state.airHissEvent = true;
  }

  // Cancel Cruise Control immediately upon service brake, handbrake, manual retarder, or low speed
  if (state.cruiseEnabled) {
    if (rawBrake > 0.08 || input.handbrake || state.retarderStage > 0 || state.gearIndex <= 0 || speed < 24 / 3.6) {
      state.cruiseEnabled = false;
    }
  }

  // Compute effective throttle (driver overrides cruise when pressing deeper)
  let throttle = rawThrottle;
  if (state.cruiseEnabled) {
    const targetMps = state.cruiseTargetKmh / 3.6;
    const err = targetMps - speed;
    const ccThrottle = clamp(0.18 + err * 0.42 + Math.max(0, sinPitch) * 3.8, 0, 1);
    throttle = Math.max(rawThrottle, err < -0.7 ? 0 : ccThrottle);
  }

  // Brake-to-reverse stop latch (Active in Auto mode; in Sequential mode brake never auto-reverses)
  if (speed > STOP_EPS_MPS && rawBrake > PEDAL_EPS) {
    state.brakeHoldLatched = true;
  }
  if (rawBrake <= PEDAL_EPS || (absSpeed <= STOP_EPS_MPS && throttle > PEDAL_EPS)) {
    state.brakeHoldLatched = false;
  }

  // Timers
  if (state.shiftTimer > 0) {
    state.shiftTimer = Math.max(0, state.shiftTimer - dt);
    if (state.shiftTimer === 0 && state.gearIndex !== state.targetGearIndex) {
      state.gearIndex = state.targetGearIndex;
    }
  }
  if (state.shiftCooldown > 0) {
    state.shiftCooldown = Math.max(0, state.shiftCooldown - dt);
  }

  // Determine whether driver is commanding reverse via brake pedal in Auto mode
  const autoReverseCommand =
    state.mode === "auto" &&
    !input.handbrake &&
    rawBrake > PEDAL_EPS &&
    throttle <= PEDAL_EPS &&
    !state.brakeHoldLatched &&
    speed <= STOP_EPS_MPS;

  // Determine whether service brakes are active
  const serviceBrakeActive =
    rawBrake > PEDAL_EPS &&
    !autoReverseCommand &&
    (speed > STOP_EPS_MPS || state.brakeHoldLatched || state.mode === "sequential" || speed < -STOP_EPS_MPS);

  // Air-brake consumption on new application & modulated hold; compressor recharge proportional to RPM
  if (serviceBrakeActive && !state.prevBrakeApplied) {
    state.airPressureBar = Math.max(0, state.airPressureBar - 0.30);
    if (absSpeed < 1.5) state.airHissEvent = true;
  } else if (serviceBrakeActive) {
    state.airPressureBar = Math.max(0, state.airPressureBar - 0.09 * rawBrake * dt);
  }
  state.prevBrakeApplied = serviceBrakeActive;

  // Compressor refills reservoir cleanly toward 10.2 bar whenever engine runs
  if (state.airPressureBar < 10.2) {
    const rechargeRate = 0.14 + 0.30 * (state.rpm / 1500);
    state.airPressureBar = Math.min(AIR_MAX_BAR, state.airPressureBar + rechargeRate * dt);
  }

  const pt = ctx.powertrain ?? DEFAULT_POWERTRAIN_SPEC;
  const maxG = pt.gearCount;
  if (state.gearIndex > maxG) {
    state.gearIndex = maxG as GearIndex;
    state.targetGearIndex = maxG as GearIndex;
  }

  // ---- Real Automatic Transmission Shifting Logic -------------------------
  if (state.mode === "auto" && state.shiftTimer <= 0) {
    if (input.handbrake && absSpeed <= STOP_EPS_MPS) {
      state.gearIndex = 0;
      state.targetGearIndex = 0;
    } else if (autoReverseCommand) {
      if (state.gearIndex >= 0) {
        state.gearIndex = -1;
        state.targetGearIndex = -1;
        state.shiftEvent = true;
      } else if (state.gearIndex === -1 && absSpeed > 3.6 && rawBrake > 0.6) {
        state.targetGearIndex = -2;
        state.shiftTimer = SHIFT_DURATION_SEC * 0.7;
        state.shiftEvent = true;
      }
    } else if (speed < -STOP_EPS_MPS && throttle > PEDAL_EPS) {
      // Pressing throttle while reversing brakes back to 0 cleanly
    } else if (absSpeed <= STOP_EPS_MPS && throttle <= PEDAL_EPS) {
      // Stopped at idle with no throttle -> Neutral (strict 625 RPM)
      state.gearIndex = 0;
      state.targetGearIndex = 0;
    } else if (state.gearIndex <= 0 && throttle > PEDAL_EPS && speed >= -STOP_EPS_MPS) {
      // Launch from standstill (or coasting slowly) into appropriate forward gear
      const launchG = absSpeed > 1.2
        ? pickBestGearForSpeed(Math.max(0.5, speed), mass, ctx.pitchRad, pt)
        : pickLaunchGear(mass, ctx.pitchRad);
      state.gearIndex = launchG;
      state.targetGearIndex = launchG;
      state.shiftCooldown = 0.35;
      state.shiftEvent = true;
    } else if (state.gearIndex > 0 && state.shiftCooldown <= 0) {
      const wheelRpm = rpmFromSpeedAndGear(speed, state.gearIndex, pt);
      const isSteepClimb = gradePct > 2.5;
      const isHeavyOrClimb = mass > 26000 || isSteepClimb;
      const isVeryLightFlat = mass < 16500 && gradePct < 1.2 && !ctx.offroad;

      // Load-adaptive upshift & downshift RPM thresholds:
      const highGearFactor = state.gearIndex >= maxG - 2 && !isSteepClimb ? -200 : 0;
      const upRpm = isSteepClimb
        ? 1740 + throttle * 140
        : (1410 + throttle * 175) + (mass > 28000 ? 60 : 0) + highGearFactor;
      const highTorque = pt.torqueScale > 1.10;
      const downRpm = gradePct > 5.0
        ? (highTorque ? 1240 : 1360)
        : gradePct > 3.2
          ? 1240
          : isHeavyOrClimb
            ? 1080
            : 940;

      if (wheelRpm > upRpm && state.gearIndex < maxG && throttle > 0.12) {
        let step = 1;
        if (isVeryLightFlat && state.gearIndex <= maxG - 4 && throttle > 0.45) {
          const skipTarget = Math.min(maxG, state.gearIndex + 2) as GearIndex;
          if (rpmFromSpeedAndGear(speed, skipTarget, pt) >= 920) step = 2;
        }
        const nextG = Math.min(maxG, state.gearIndex + step) as GearIndex;
        const nextRpm = rpmFromSpeedAndGear(speed, nextG, pt);
        // Phase 10 tuned shift curve: only upshift to a taller gear when the engine can
        // actually pull the current grade + rolling resistance at that gear's torque
        // plateau. Prevents steep-grade shift-hunting on Wuhe / Chishang climbs.
        const nextTorque = dieselTorqueNm(Math.max(1000, nextRpm), pt.torqueScale);
        const nextDriveN = (nextTorque * (pt.gearRatios[nextG] ?? 1) * pt.finalDriveRatio * DRIVELINE_EFFICIENCY) / WHEEL_RADIUS_M;
        const gradeResistN = mass * 9.81 * (Math.max(0, sinPitch) + 0.0072 * cosPitch);
        const canPullNext = gradePct <= 1.5 || nextDriveN * Math.max(0.35, throttle) > gradeResistN * 1.04;
        const minClimbNextRpm = gradePct > 5.0
          ? (highTorque ? 1240 : 1300)
          : gradePct > 3.5 ? 1240 : 1280;
        if (canPullNext && !(gradePct > 3.5 && nextRpm < minClimbNextRpm)) {
          state.targetGearIndex = nextG;
          state.shiftTimer = SHIFT_DURATION_SEC;
          state.shiftCooldown = 0.45;
          state.shiftEvent = true;
        }
      } else if (
        state.gearIndex > 1 &&
        (wheelRpm < downRpm || (gradePct > 5.0 && throttle > 0.6 && wheelRpm < (highTorque ? 1260 : (mass > 38000 ? 1500 : 1200))))
      ) {
        let step = 1;
        if (state.gearIndex >= 3) {
          const skip2 = (state.gearIndex - 2) as GearIndex;
          const r2 = rpmFromSpeedAndGear(speed, skip2, pt);
          if (r2 <= 1860 && (wheelRpm < 920 || (gradePct > 5.0 && wheelRpm < 1240))) {
            step = 2;
          }
        }
        const nextG = Math.max(1, state.gearIndex - step) as GearIndex;
        state.targetGearIndex = nextG;
        state.shiftTimer = SHIFT_DURATION_SEC * 0.72;
        state.shiftCooldown = 0.36;
        state.shiftEvent = true;
      }
    }
  }

  // ---- Engine RPM & Turbo Boost Dynamics ----------------------------------
  let targetRpm = IDLE_RPM;
  if (state.gearIndex === 0) {
    targetRpm = IDLE_RPM + (rawThrottle > PEDAL_EPS ? rawThrottle * 620 : 0);
  } else if (state.shiftTimer > 0) {
    targetRpm = rpmFromSpeedAndGear(speed, state.targetGearIndex, pt);
  } else {
    const coupledRpm = rpmFromSpeedAndGear(speed, state.gearIndex, pt);
    const launchSlip = absSpeed < 2.2 && (throttle > PEDAL_EPS || autoReverseCommand)
      ? IDLE_RPM + (throttle > PEDAL_EPS ? throttle : rawBrake) * 460
      : IDLE_RPM;
    targetRpm = Math.max(coupledRpm, launchSlip);
  }
  const rpmLerp = state.gearIndex === 0 ? 7.5 : 14.0;
  state.rpm += (clamp(targetRpm, IDLE_RPM, REDLINE_RPM + 100) - state.rpm) * Math.min(1, dt * rpmLerp);
  if (state.gearIndex === 0 && rawThrottle <= PEDAL_EPS && Math.abs(state.rpm - IDLE_RPM) < 3) {
    state.rpm = IDLE_RPM;
  }

  // Turbo boost (0..2.4 bar) spools under throttle & RPM load
  const loadDemand = state.shiftTimer > 0 ? 0.1 : (autoReverseCommand ? rawBrake * 0.45 : throttle);
  const rpmSpool = clamp((state.rpm - 750) / 850, 0, 1);
  const targetTurbo = state.gearIndex === 0 ? loadDemand * 0.35 : loadDemand * rpmSpool * 2.4;
  const turboRate = targetTurbo > state.turboBar ? 1.6 : 2.8;
  state.turboBar += (targetTurbo - state.turboBar) * Math.min(1, dt * turboRate);

  // ---- Longitudinal Force Balance -----------------------------------------
  // 1) Road Grade Gravity Force: -m * g * sin(pitch)
  const gradeForceN = -mass * 9.81 * sinPitch;

  // 2) Engine Drive Force (0 during shift clutch cut, or in Neutral)
  let driveForceN = 0;
  const clutchEngaged = state.shiftTimer <= 0 ? 1 : 0.12;
  const activeRatio = pt.gearRatios[state.gearIndex] ?? 0;

  // Speed governor smoothly trims fueling approaching 90 km/h when the commercial
  // limiter is enabled; when disabled, natural aero/rolling resistance sets top speed.
  const limiterCapMps = state.speedLimiterEnabled ? GOVERNED_SPEED_MPS : 160 / 3.6;
  const speedCapMps = ctx.offroad ? 9.5 : limiterCapMps;
  const govFactor = state.gearIndex > 0 && speed > speedCapMps - 1.5
    ? clamp((speedCapMps - speed) / 0.35, 0, 1)
    : 1;

  if (autoReverseCommand && activeRatio < 0) {
    const revSpeedCap = 7.5;
    const revGov = clamp((revSpeedCap - Math.abs(speed)) / 1.5, 0, 1);
    const engineTorque = dieselTorqueNm(state.rpm, pt.torqueScale) * (0.42 * rawBrake) * revGov;
    driveForceN = (engineTorque * activeRatio * pt.finalDriveRatio * DRIVELINE_EFFICIENCY * clutchEngaged) / WHEEL_RADIUS_M;
  } else if (state.gearIndex > 0 && throttle > PEDAL_EPS && speed >= -STOP_EPS_MPS) {
    const engineTorque = dieselTorqueNm(state.rpm, pt.torqueScale) * throttle * govFactor;
    driveForceN = (engineTorque * activeRatio * pt.finalDriveRatio * DRIVELINE_EFFICIENCY * clutchEngaged) / WHEEL_RADIUS_M;
    const maxTractionN = (ctx.offroad ? 52000 : 125000) * (pt.tractionScale ?? 1.0);
    driveForceN = Math.min(driveForceN, maxTractionN);
  } else if (state.gearIndex < 0 && state.mode === "sequential" && throttle > PEDAL_EPS) {
    const revSpeedCap = state.gearIndex === -2 ? 9.0 : 5.5;
    const revGov = clamp((revSpeedCap - Math.abs(speed)) / 1.5, 0, 1);
    const engineTorque = dieselTorqueNm(state.rpm, pt.torqueScale) * throttle * 0.72 * revGov;
    driveForceN = (engineTorque * activeRatio * pt.finalDriveRatio * DRIVELINE_EFFICIENCY * clutchEngaged) / WHEEL_RADIUS_M;
  }

  // Pressing throttle while moving backwards in Auto mode acts as smooth forward arrest
  if (state.mode === "auto" && speed < -STOP_EPS_MPS && throttle > PEDAL_EPS) {
    driveForceN = Math.max(driveForceN, mass * 6.0 * throttle);
  }

  // 3) Aerodynamic Drag + Rolling Resistance (Phase-8 audit: a loaded box semi
  // settles naturally around 90–105 km/h at 12th overdrive with the limiter off;
  // with the default-on 90 km/h commercial limiter it holds ~90 km/h.)
  const cdA = ctx.coupled ? 9.3 : 4.4; // m^2 effective (box semi w/ trailer + cargo vs bobtail tractor)
  const crr = ctx.offroad ? 0.065 : (ctx.coupled ? 0.00705 : 0.0076);
  const aeroN = 0.5 * 1.225 * cdA * speed * absSpeed;
  const rollingN = absSpeed > 0.02 ? Math.sign(speed) * mass * 9.81 * cosPitch * crr : 0;
  // High-speed heavy-truck drag rise above ~85 km/h (cooling fan clutch, underbody
  // airflow separation & tyre scrub) so a loaded rig naturally tops out around
  // 95–103 km/h when the commercial limiter is switched off.
  const highSpeedOver = Math.max(0, absSpeed - 23.6);
  const highSpeedDragN = absSpeed > 0.02 ? Math.sign(speed) * highSpeedOver * 800 : 0;
  const dragForceN = -(aeroN + rollingN + highSpeedDragN);

  // 4) Natural Diesel Compression Engine Braking (when off-throttle in gear)
  let engineBrakeForceN = 0;
  if (state.gearIndex !== 0 && throttle <= PEDAL_EPS && !autoReverseCommand && absSpeed > 0.35) {
    const gearMult = clamp(Math.abs(activeRatio) / 3.0, 0.55, 2.2);
    const compressionN = (2100 + (state.rpm / 1800) * 2600) * gearMult;
    engineBrakeForceN = -Math.sign(speed) * compressionN;
  }

  // 5) 3-Stage Hydraulic Retarder / Exhaust Brake (speed-dependent, zero air consumption!)
  // Phase 10: smooth hydraulic oil-pressure ramp avoids jerky stage toggling while holding
  // steep Wuhe / Chishang grades smoothly across 16 t and 35 t payloads.
  const retarderTarget = state.retarderStage > 0 && throttle <= PEDAL_EPS && absSpeed > 0.6 ? 1 : 0;
  state.retarderEffort += (retarderTarget - state.retarderEffort) * Math.min(1, dt * 6.5);
  let retarderForceN = 0;
  if (state.retarderStage > 0 && throttle <= PEDAL_EPS && absSpeed > 1.0) {
    const stageFrac = RETARDER_STAGE_FRAC[state.retarderStage];
    // Smooth speed-dependent torque curve: effective from 15 km/h up to full power at 45+ km/h.
    // A gentle low-speed taper holds ~30–40 km/h on steep descents without oscillation.
    const speedFactor = clamp(absSpeed / 12.5, 0.25, 1.30);
    const smoothSpeed = 1 - Math.exp(-Math.max(0, absSpeed - 0.5) * 0.55);
    retarderForceN = -Math.sign(speed) * RETARDER_MAX_FORCE_N * stageFrac * speedFactor * state.retarderEffort * (0.72 + 0.28 * smoothSpeed);
  }

  // 6) Air Service Brakes & Parking Handbrake
  let serviceBrakeForceN = 0;
  // Air pressure factor: full 100% above 4.5 bar, degrades linearly to 35% at 0 bar
  const airEff = state.airPressureBar >= AIR_DEGRADE_BAR
    ? 1.0
    : 0.35 + 0.65 * (state.airPressureBar / AIR_DEGRADE_BAR);
  // Emergency spring brake drag if reservoir severely depleted (< 2.5 bar)
  const lowAirSpringDragN = state.airPressureBar < 2.5 && absSpeed > 0.2
    ? -Math.sign(speed) * mass * 2.4 * ((2.5 - state.airPressureBar) / 2.5)
    : 0;

  if (serviceBrakeActive && absSpeed > 0.02) {
    // Heavy truck air brakes: ~7.0 m/s² nominal max decel scaled by mass, axle config & tire adhesion
    const maxBrakeDecel = (ctx.offroad ? 4.8 : 7.0) * (pt.brakeScale ?? 1.0);
    serviceBrakeForceN = -Math.sign(speed) * mass * maxBrakeDecel * rawBrake * airEff;
  }
  serviceBrakeForceN += lowAirSpringDragN;

  // Handbrake locks tractor & trailer axles solidly (easily holds 45 t on 8-12% hills!)
  const handbrakeHoldCapacityN = mass * 9.81 * 0.42;
  let handbrakeForceN = 0;
  let holdZero = false;

  if (input.handbrake) {
    if (absSpeed <= 0.22) {
      holdZero = true;
      driveForceN = 0;
    } else {
      handbrakeForceN = -Math.sign(speed) * Math.min(handbrakeHoldCapacityN, mass * 7.8);
    }
  } else if (state.brakeHoldLatched && rawBrake > PEDAL_EPS && absSpeed <= STOP_EPS_MPS) {
    // Brake-hold stop latch: hold cleanly at 0.0 km/h with zero creep even on steep hills!
    holdZero = true;
    driveForceN = 0;
  } else if (serviceBrakeActive && absSpeed <= 0.14 && Math.abs(gradeForceN) < mass * 9.81 * 0.35 * rawBrake * airEff) {
    holdZero = true;
    driveForceN = 0;
  } else if (
    absSpeed <= 0.08 &&
    throttle <= PEDAL_EPS &&
    rawBrake <= PEDAL_EPS &&
    Math.abs(gradePct) < 1.2
  ) {
    // Static tire rolling friction on nearly flat ground prevents micro-drift at rest
    holdZero = true;
  }

  const netLongitudinalForceN = holdZero
    ? 0
    : driveForceN + gradeForceN + dragForceN + engineBrakeForceN + retarderForceN + serviceBrakeForceN + handbrakeForceN;

  return {
    netLongitudinalForceN,
    driveForceN,
    gradeForceN,
    dragForceN,
    serviceBrakeForceN: serviceBrakeForceN + handbrakeForceN,
    retarderForceN,
    engineBrakeForceN,
    holdZero,
    effectiveThrottle: throttle,
  };
}
