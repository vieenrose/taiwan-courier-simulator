import type {
  AudioCueEvent,
  CabKinematicsState,
  CourierAudioCueId,
  FleetVehicleTier,
} from './contracts.ts';

export const CAB_MAX_PITCH_ROLL_DEG = 0.75 as const;
export const TURN_SIGNAL_TICK_INTERVAL_SEC = 0.50 as const;
export const T2_REVERSE_BUZZER_INTERVAL_SEC = 0.60 as const;

const SPRING_OMEGA_RAD = 14.0;
const SPRING_DAMPING_ZETA = 0.88;
const PITCH_GAIN_DEG_PER_MPS2 = 0.16;
const ROLL_GAIN_DEG_PER_MPS2 = 0.18;
const MAX_SUBSTEP_DT_SEC = 1 / 120;

export interface CabKinematicsStepInput {
  readonly longitudinalAccelMps2: number;
  readonly lateralAccelMps2: number;
  readonly dtSec: number;
  readonly modalOpen: boolean;
}

export function createZeroCabKinematicsState(): CabKinematicsState {
  return Object.freeze({
    pitchDeg: 0,
    rollDeg: 0,
    pitchVelDegPerSec: 0,
    rollVelDegPerSec: 0,
  });
}

function clampCabAngle(deg: number): number {
  if (!Number.isFinite(deg)) {
    return 0;
  }
  if (deg > CAB_MAX_PITCH_ROLL_DEG) {
    return CAB_MAX_PITCH_ROLL_DEG;
  }
  if (deg < -CAB_MAX_PITCH_ROLL_DEG) {
    return -CAB_MAX_PITCH_ROLL_DEG;
  }
  return deg === 0 ? 0 : deg;
}

export function stepCabKinematics(
  prevState: CabKinematicsState,
  input: CabKinematicsStepInput,
): CabKinematicsState {
  if (input.modalOpen === true) {
    return createZeroCabKinematicsState();
  }

  const safeDt = Number.isFinite(input.dtSec)
    ? Math.max(0, Math.min(0.25, input.dtSec))
    : 0;
  if (safeDt === 0) {
    return Object.freeze({
      pitchDeg: clampCabAngle(prevState.pitchDeg),
      rollDeg: clampCabAngle(prevState.rollDeg),
      pitchVelDegPerSec: Number.isFinite(prevState.pitchVelDegPerSec)
        ? prevState.pitchVelDegPerSec
        : 0,
      rollVelDegPerSec: Number.isFinite(prevState.rollVelDegPerSec)
        ? prevState.rollVelDegPerSec
        : 0,
    });
  }

  const safeLongAccel = Number.isFinite(input.longitudinalAccelMps2)
    ? input.longitudinalAccelMps2
    : 0;
  const safeLatAccel = Number.isFinite(input.lateralAccelMps2)
    ? input.lateralAccelMps2
    : 0;

  const targetPitchDeg = clampCabAngle(-safeLongAccel * PITCH_GAIN_DEG_PER_MPS2);
  const targetRollDeg = clampCabAngle(safeLatAccel * ROLL_GAIN_DEG_PER_MPS2);

  let pitch = clampCabAngle(prevState.pitchDeg);
  let roll = clampCabAngle(prevState.rollDeg);
  let pitchVel = Number.isFinite(prevState.pitchVelDegPerSec)
    ? prevState.pitchVelDegPerSec
    : 0;
  let rollVel = Number.isFinite(prevState.rollVelDegPerSec)
    ? prevState.rollVelDegPerSec
    : 0;

  const steps = Math.max(1, Math.ceil(safeDt / MAX_SUBSTEP_DT_SEC));
  const subDt = safeDt / steps;
  const stiffness = SPRING_OMEGA_RAD * SPRING_OMEGA_RAD;
  const damping = 2 * SPRING_DAMPING_ZETA * SPRING_OMEGA_RAD;

  for (let i = 0; i < steps; i += 1) {
    const pitchAccel = (targetPitchDeg - pitch) * stiffness - pitchVel * damping;
    pitchVel += pitchAccel * subDt;
    pitch += pitchVel * subDt;
    if (pitch > CAB_MAX_PITCH_ROLL_DEG) {
      pitch = CAB_MAX_PITCH_ROLL_DEG;
      if (pitchVel > 0) {
        pitchVel = 0;
      }
    } else if (pitch < -CAB_MAX_PITCH_ROLL_DEG) {
      pitch = -CAB_MAX_PITCH_ROLL_DEG;
      if (pitchVel < 0) {
        pitchVel = 0;
      }
    }

    const rollAccel = (targetRollDeg - roll) * stiffness - rollVel * damping;
    rollVel += rollAccel * subDt;
    roll += rollVel * subDt;
    if (roll > CAB_MAX_PITCH_ROLL_DEG) {
      roll = CAB_MAX_PITCH_ROLL_DEG;
      if (rollVel > 0) {
        rollVel = 0;
      }
    } else if (roll < -CAB_MAX_PITCH_ROLL_DEG) {
      roll = -CAB_MAX_PITCH_ROLL_DEG;
      if (rollVel < 0) {
        rollVel = 0;
      }
    }
  }

  return Object.freeze({
    pitchDeg: clampCabAngle(pitch),
    rollDeg: clampCabAngle(roll),
    pitchVelDegPerSec: pitchVel === 0 ? 0 : pitchVel,
    rollVelDegPerSec: rollVel === 0 ? 0 : rollVel,
  });
}

export interface CourierAudioScheduleInput {
  readonly frameStartSec: number;
  readonly frameDurationSec: number;
  readonly vehicleTier: FleetVehicleTier;
  readonly turnSignalActive?: boolean;
  readonly reverseGearEngaged?: boolean;
  readonly barcodeScanTriggered?: boolean;
  readonly speedcamWarningTriggered?: boolean;
  readonly pitstopServiceTriggered?: boolean;
}

function isHeavyTier2Vehicle(tier: FleetVehicleTier): boolean {
  return tier === 'TIER_2A_BOX_3T5' || tier === 'TIER_2B_REEFER_DUAL';
}

function collectPeriodicTriggers(
  startSec: number,
  endSec: number,
  periodSec: number,
): readonly { readonly timeSec: number; readonly tickIndex: number }[] {
  const events: { readonly timeSec: number; readonly tickIndex: number }[] = [];
  if (endSec <= startSec || periodSec <= 0) {
    return events;
  }
  const firstIdx = Math.ceil(startSec / periodSec - 1e-9);
  for (let idx = firstIdx; idx < firstIdx + 128; idx += 1) {
    const t = Math.round(idx * periodSec * 10000) / 10000;
    if (t >= endSec - 1e-9) {
      break;
    }
    if (t >= startSec - 1e-9) {
      events.push({ timeSec: Math.max(startSec, t), tickIndex: idx });
    }
  }
  return events;
}

const CUE_ORDER_PRIORITY: Readonly<Record<CourierAudioCueId, number>> = Object.freeze({
  turn_signal_tick: 1,
  t2_reverse_buzzer: 2,
  barcode_beep: 3,
  speedcam_warn_chime: 4,
  pitstop_service_chime: 5,
});

export function scheduleCourierAudioCues(
  input: CourierAudioScheduleInput,
): readonly AudioCueEvent[] {
  const startSec = Number.isFinite(input.frameStartSec)
    ? Math.max(0, input.frameStartSec)
    : 0;
  const durationSec = Number.isFinite(input.frameDurationSec)
    ? Math.max(0, Math.min(10, input.frameDurationSec))
    : 0;
  const endSec = startSec + durationSec;

  const scheduled: AudioCueEvent[] = [];

  if (input.turnSignalActive === true && durationSec > 0) {
    const ticks = collectPeriodicTriggers(startSec, endSec, TURN_SIGNAL_TICK_INTERVAL_SEC);
    for (let i = 0; i < ticks.length; i += 1) {
      const tick = ticks[i];
      if (tick === undefined) {
        continue;
      }
      const isUpTick = Math.abs(tick.tickIndex) % 2 === 0;
      scheduled.push(
        Object.freeze({
          cueId: 'turn_signal_tick',
          triggerAtSec: tick.timeSec,
          durationMs: 24,
          frequencyHz: isUpTick ? 1160 : 880,
          secondaryFrequencyHz: null,
          waveform: 'triangle',
          gain01: 0.28,
        }),
      );
    }
  }

  if (
    input.reverseGearEngaged === true &&
    isHeavyTier2Vehicle(input.vehicleTier) &&
    durationSec > 0
  ) {
    const beeps = collectPeriodicTriggers(startSec, endSec, T2_REVERSE_BUZZER_INTERVAL_SEC);
    for (let i = 0; i < beeps.length; i += 1) {
      const beep = beeps[i];
      if (beep === undefined) {
        continue;
      }
      scheduled.push(
        Object.freeze({
          cueId: 't2_reverse_buzzer',
          triggerAtSec: beep.timeSec,
          durationMs: 260,
          frequencyHz: 980,
          secondaryFrequencyHz: null,
          waveform: 'square',
          gain01: 0.34,
        }),
      );
    }
  }

  if (input.barcodeScanTriggered === true) {
    scheduled.push(
      Object.freeze({
        cueId: 'barcode_beep',
        triggerAtSec: startSec,
        durationMs: 70,
        frequencyHz: 2450,
        secondaryFrequencyHz: null,
        waveform: 'sine',
        gain01: 0.42,
      }),
    );
  }

  if (input.speedcamWarningTriggered === true) {
    scheduled.push(
      Object.freeze({
        cueId: 'speedcam_warn_chime',
        triggerAtSec: startSec,
        durationMs: 210,
        frequencyHz: 880,
        secondaryFrequencyHz: 1320,
        waveform: 'sine',
        gain01: 0.38,
      }),
    );
  }

  if (input.pitstopServiceTriggered === true) {
    scheduled.push(
      Object.freeze({
        cueId: 'pitstop_service_chime',
        triggerAtSec: startSec,
        durationMs: 280,
        frequencyHz: 660,
        secondaryFrequencyHz: 990,
        waveform: 'triangle',
        gain01: 0.40,
      }),
    );
  }

  scheduled.sort((a, b) => {
    if (a.triggerAtSec !== b.triggerAtSec) {
      return a.triggerAtSec - b.triggerAtSec;
    }
    return CUE_ORDER_PRIORITY[a.cueId] - CUE_ORDER_PRIORITY[b.cueId];
  });

  return Object.freeze(scheduled);
}
