/**
 * M11.2 — Live Web Gamepad Haptics Adapter (`src/courier/m11GamepadHapticsAdapter.ts`).
 *
 * Bridges the pure deterministic `m11GamepadHapticsEngine.ts` solver to real browser
 * `navigator.getGamepads()` `vibrationActuator.playEffect("dual-rumble", ...)` hardware,
 * synced to M10 Foley cues, 45 m Jinlun viaduct expansion-joint thumps, monsoon hydroplaning,
 * Pacific coastal crosswind, downhill exhaust brake, and 220V shore-power standby isolation.
 */

import {
  createInitialHapticRateLimiterState,
  DEFAULT_HAPTICS_USER_SETTINGS,
  solveGamepadHaptics,
} from "./m11/m11GamepadHapticsEngine.ts";
import type {
  CourierVehicleTierId,
  GamepadHapticFrame,
  GamepadProfileId,
  HapticDiscreteCueTrigger,
  HapticFoleyCueId,
  HapticRateLimiterState,
  HapticsUserSettings,
} from "./m11/m11Types.ts";

export interface M11HapticsStepInput {
  readonly inLobby: boolean;
  readonly isPaused: boolean;
  readonly vehicleTier: CourierVehicleTierId;
  readonly engineRpm: number;
  readonly speedKmh: number;
  readonly throttle01: number;
  readonly brake01: number;
  readonly expansionJointImpulse01: number;
  readonly hydroplaning01: number;
  readonly crosswindBuffeting01: number;
  readonly downhillExhaustBrake01: number;
  readonly shorePowerConnected: boolean;
}

export interface M11HapticsTelemetry {
  readonly activeHapticReasonZh: string;
  readonly strongMagnitude: number;
  readonly weakMagnitude: number;
  readonly adaptiveTriggerLeft: number;
  readonly adaptiveTriggerRight: number;
  readonly profileId: GamepadProfileId;
  readonly isSilent: boolean;
  readonly rumbleEvents: number;
  readonly connectedGamepadName: string | null;
  readonly lastFrameTimestampMs: number;
}

interface QueuedCue {
  readonly cueId: HapticFoleyCueId;
  readonly startedAtMs: number;
  readonly strength01: number;
}

export class M11GamepadHapticsAdapter {
  private settings: HapticsUserSettings = { ...DEFAULT_HAPTICS_USER_SETTINGS };
  private limiter: HapticRateLimiterState = createInitialHapticRateLimiterState("dualsense");
  private queuedCues: QueuedCue[] = [];
  private rumbleEvents = 0;
  private lastFrame: GamepadHapticFrame = this.limiter.lastEmittedFrame;
  private connectedGamepadName: string | null = null;
  private syntheticOverride: Partial<M11HapticsStepInput> | null = null;

  getSettings(): HapticsUserSettings {
    return this.settings;
  }

  setSettings(patch: Partial<HapticsUserSettings>): HapticsUserSettings {
    this.settings = { ...this.settings, ...patch };
    return this.settings;
  }

  setProfile(profileId: GamepadProfileId): HapticsUserSettings {
    this.settings = { ...this.settings, profileId };
    return this.settings;
  }

  triggerCue(cueId: HapticFoleyCueId, strength01 = 1.0): void {
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    this.queuedCues.push({ cueId, startedAtMs: now, strength01 });
    if (this.queuedCues.length > 8) this.queuedCues.shift();
  }

  setSyntheticOverride(override: Partial<M11HapticsStepInput> | null): void {
    this.syntheticOverride = override;
  }

  step(baseInput: M11HapticsStepInput): GamepadHapticFrame {
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    const input = this.syntheticOverride ? { ...baseInput, ...this.syntheticOverride } : baseInput;

    // Expire cues older than 300 ms
    this.queuedCues = this.queuedCues.filter((c) => now - c.startedAtMs <= 300);
    const activeCues: HapticDiscreteCueTrigger[] = this.queuedCues.map((c) => ({
      cueId: c.cueId,
      ageMs: Math.max(0, now - c.startedAtMs),
      strength01: c.strength01,
    }));

    const out = solveGamepadHaptics(
      {
        timestampMs: now,
        ...input,
        activeCues,
      },
      this.settings,
      this.limiter,
    );
    this.limiter = out.nextLimiterState;
    this.lastFrame = out.frame;

    if (!out.frame.isSilent && !out.frame.rateLimited) {
      this.rumbleEvents += 1;
      this.dispatchDualRumble(out.frame);
    }
    return out.frame;
  }

  private dispatchDualRumble(frame: GamepadHapticFrame): void {
    if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") {
      this.connectedGamepadName = null;
      return;
    }
    let pads: (Gamepad | null)[] = [];
    try {
      pads = Array.from(navigator.getGamepads() ?? []);
    } catch {
      return;
    }
    const pad = pads.find((p): p is Gamepad => Boolean(p && p.connected));
    this.connectedGamepadName = pad?.id ?? null;
    const actuator = (pad as unknown as {
      vibrationActuator?: { playEffect?: (type: string, opts: Record<string, number>) => Promise<unknown> };
    })?.vibrationActuator;
    if (actuator?.playEffect) {
      try {
        void actuator.playEffect("dual-rumble", {
          startDelay: 0,
          duration: 36,
          weakMagnitude: frame.high_frequency,
          strongMagnitude: frame.low_frequency,
        });
      } catch {
        // Ignore headless / denied actuator errors
      }
    }
  }

  getTelemetry(): M11HapticsTelemetry {
    return {
      activeHapticReasonZh: this.lastFrame.activeHapticReasonZh,
      strongMagnitude: this.lastFrame.low_frequency,
      weakMagnitude: this.lastFrame.high_frequency,
      adaptiveTriggerLeft: this.lastFrame.adaptive_trigger_left,
      adaptiveTriggerRight: this.lastFrame.adaptive_trigger_right,
      profileId: this.lastFrame.profileId,
      isSilent: this.lastFrame.isSilent,
      rumbleEvents: this.rumbleEvents,
      connectedGamepadName: this.connectedGamepadName,
      lastFrameTimestampMs: this.lastFrame.timestampMs,
    };
  }
}
