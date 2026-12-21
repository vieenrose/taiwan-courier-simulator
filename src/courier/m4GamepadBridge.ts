/**
 * M4.1 Xbox / PS4 DualShock 4 / PS5 DualSense Gamepad Bridge (`0d / 0m`).
 *
 * Strictly delegates deadzone, curved speed-attenuated steering, progressive
 * RT/LT triggers (w/ tail-lift interlock), edge-detected buttons, glyph switching,
 * and dual-rumble events to `src/courier/m4/gamepadInputMapper.ts`.
 */

import {
  detectGamepadProfile,
  getGamepadGlyphMap,
  mapStandardGamepad,
  type GamepadEventContext,
  type GamepadGlyphMap,
  type GamepadProfileId,
  type ProcessedGamepadFrame,
  type RawGamepadButtonInput,
} from "./m4/index.ts";

export interface SyntheticGamepadInjection {
  readonly id: string;
  readonly axes: readonly number[];
  readonly buttons: readonly RawGamepadButtonInput[];
}

export class M4GamepadBridge {
  private prevButtons: boolean[] = [];
  private activeProfileId: GamepadProfileId = "xbox_standard";
  private lastFrame: ProcessedGamepadFrame | null = null;
  private synthetic: SyntheticGamepadInjection | null = null;
  private connected = false;

  setSyntheticState(inj: SyntheticGamepadInjection | null): void {
    this.synthetic = inj;
    if (inj) {
      this.activeProfileId = detectGamepadProfile(inj.id);
      this.connected = true;
    } else {
      this.connected = false;
    }
  }

  forceProfile(profileId: GamepadProfileId): GamepadGlyphMap {
    this.activeProfileId = profileId;
    this.connected = true;
    return getGamepadGlyphMap(profileId);
  }

  poll(
    speedKmh: number,
    vehicleLockedByTailLift: boolean,
    context?: GamepadEventContext,
  ): ProcessedGamepadFrame | null {
    let rawId = "";
    let rawAxes: readonly number[] = [];
    let rawButtons: readonly RawGamepadButtonInput[] = [];
    let liveGamepad: Gamepad | null = null;

    if (this.synthetic) {
      rawId = this.synthetic.id;
      rawAxes = this.synthetic.axes;
      rawButtons = this.synthetic.buttons;
      this.connected = true;
    } else if (typeof navigator !== "undefined" && typeof navigator.getGamepads === "function") {
      const pads = navigator.getGamepads();
      liveGamepad = pads.find((p): p is Gamepad => !!p && p.connected) ?? null;
      if (!liveGamepad) {
        this.connected = false;
        this.lastFrame = null;
        return null;
      }
      rawId = liveGamepad.id;
      rawAxes = liveGamepad.axes;
      rawButtons = liveGamepad.buttons.map((b) => ({ pressed: b.pressed, value: b.value }));
      this.connected = true;
    } else {
      return null;
    }

    this.activeProfileId = detectGamepadProfile(rawId);
    const frame = mapStandardGamepad(
      rawAxes,
      rawButtons,
      speedKmh,
      vehicleLockedByTailLift,
      this.prevButtons,
      this.activeProfileId,
      context,
    );
    this.prevButtons = [...frame.pressedButtonsSnapshot];
    this.lastFrame = frame;

    // Safe dual-rumble haptics (never throws in headless browsers)
    if (liveGamepad && frame.rumbleEvents.length > 0) {
      const act = (liveGamepad as unknown as {
        vibrationActuator?: {
          playEffect?: (type: string, opts: Record<string, number>) => Promise<unknown>;
        };
      }).vibrationActuator;
      const top = frame.rumbleEvents[0]!;
      act?.playEffect?.("dual-rumble", {
        startDelay: 0,
        duration: top.durationMs,
        strongMagnitude: top.strongMagnitude,
        weakMagnitude: top.weakMagnitude,
      }).catch(() => { /* ignore */ });
    }
    return frame;
  }

  getProfileId(): GamepadProfileId {
    return this.activeProfileId;
  }

  getGlyphs(): GamepadGlyphMap {
    return getGamepadGlyphMap(this.activeProfileId);
  }

  getLastFrame(): ProcessedGamepadFrame | null {
    return this.lastFrame;
  }

  isConnected(): boolean {
    return this.connected;
  }
}
