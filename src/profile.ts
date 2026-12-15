// Persistent profile: money, lifetime stats, ETS2 driving settings, keybinds
// and vehicle state, stored in localStorage under a versioned key.
// Load is defensive: unknown/partial/corrupt data falls back to defaults
// per-field, so an old save can never brick the game.

import { TANK_CAPACITY_LITRES } from "./sim";
import {
  DEFAULT_GAMEPAD_DEADZONE,
  DEFAULT_STEERING_NON_LINEARITY,
} from "./physics/steeringCurve";
import type { TransmissionMode } from "./physics/drivetrainModel";

export const PROFILE_KEY = "tts-profile-v1";
export const PROFILE_VERSION = 1;
export { TANK_CAPACITY_LITRES };

export type CameraModePref = "chase" | "cab";

export interface Keybinds {
  throttle: string; brake: string; steerLeft: string; steerRight: string;
  handbrake: string; couple: string;
  cruiseToggle: string; cruiseUp: string; cruiseDown: string;
  retarderUp: string; retarderDown: string;
  blinkerLeft: string; blinkerRight: string; hazards: string;
  transmissionMode: string; shiftUp: string; shiftDown: string;
  lights: string; lookCenter: string;
  wipers: string; hudMirrors: string; seatAdjust: string;
  interact: string; camera: string; worldMap: string; pause: string;
  reset: string; horn: string; mute: string; photo: string;
}

export const DEFAULT_KEYBINDS: Keybinds = {
  throttle: "KeyW", brake: "KeyS", steerLeft: "KeyA", steerRight: "KeyD",
  handbrake: "Space", couple: "KeyT",
  cruiseToggle: "KeyK", cruiseUp: "Equal", cruiseDown: "Minus",
  retarderUp: "KeyB", retarderDown: "KeyV",
  blinkerLeft: "BracketLeft", blinkerRight: "BracketRight", hazards: "KeyX",
  transmissionMode: "KeyG", shiftUp: "ShiftLeft", shiftDown: "ControlLeft",
  lights: "KeyL", lookCenter: "KeyR",
  wipers: "KeyU", hudMirrors: "F2", seatAdjust: "F4",
  interact: "KeyE", camera: "KeyC", worldMap: "KeyM", pause: "KeyP",
  reset: "Backspace", horn: "KeyH", mute: "KeyN", photo: "KeyF",
};

export interface ProfileData {
  version: number;
  money: number; // NT$, may go slightly negative from tow fees in debt
  lifetime: { deliveries: number; totalEarningsNT: number; totalDistanceKm: number };
  settings: {
    volume: number; // 0..1
    muted: boolean;
    defaultCamera: CameraModePref;
    lowfx: boolean; // legacy Phase-0 flag, kept for old saves/docs
    /** Graphics preset, applied at boot (URL ?quality / ?lowfx overrides). */
    quality: "low" | "medium" | "high";
    showFps: boolean;
    /** Phase-2 ETS2 driving & steering settings */
    transmissionMode: TransmissionMode;
    gamepadDeadzone: number;      // 0.06..0.25 (default 0.12)
    steeringNonLinearity: number; // 1.0..2.5 (default 1.8)
    steeringFollowLook: boolean;  // gently pan cab look into curves
    /** Phase-3 Cab Seat XYZ & FOV settings */
    cabSeatX: number;             // -0.15..+0.15 m
    cabSeatY: number;             // -0.15..+0.15 m
    cabSeatZ: number;             // -0.20..+0.20 m
    cabFovDeg: number;            // 50..85 deg (default 68)
  };
  keybinds: Keybinds;
  vehicle: { fuelLitres: number; truckDamagePct: number; fatiguePct: number };
}

export function defaultProfile(): ProfileData {
  return {
    version: PROFILE_VERSION,
    money: 5000, // starting float so a new driver can pay for fuel/repairs
    lifetime: { deliveries: 0, totalEarningsNT: 0, totalDistanceKm: 0 },
    settings: {
      volume: 0.8,
      muted: false,
      defaultCamera: "chase",
      lowfx: false,
      quality: "medium",
      showFps: false,
      transmissionMode: "auto",
      gamepadDeadzone: DEFAULT_GAMEPAD_DEADZONE,
      steeringNonLinearity: DEFAULT_STEERING_NON_LINEARITY,
      steeringFollowLook: true,
      cabSeatX: 0,
      cabSeatY: 0,
      cabSeatZ: 0,
      cabFovDeg: 72,
    },
    keybinds: { ...DEFAULT_KEYBINDS },
    vehicle: { fuelLitres: TANK_CAPACITY_LITRES, truckDamagePct: 0, fatiguePct: 0 },
  };
}

function num(v: unknown, fallback: number, lo: number, hi: number): number {
  const n = typeof v === "number" && Number.isFinite(v) ? v : fallback;
  return Math.max(lo, Math.min(hi, n));
}
function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === "boolean" ? v : fallback;
}
function code(v: unknown, fallback: string): string {
  return typeof v === "string" && /^[A-Za-z0-9]+$/.test(v) ? v : fallback;
}

/** Merge untrusted stored JSON onto defaults, field by field. */
export function sanitizeProfile(raw: unknown): ProfileData {
  const d = defaultProfile();
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Record<string, any>;
  const life = (r.lifetime ?? {}) as Record<string, any>;
  const set = (r.settings ?? {}) as Record<string, any>;
  const binds = (r.keybinds ?? {}) as Record<string, any>;
  const veh = (r.vehicle ?? {}) as Record<string, any>;
  d.money = Math.round(num(r.money, d.money, -1000000, 1e9));
  d.lifetime.deliveries = Math.floor(num(life.deliveries, 0, 0, 1e9));
  d.lifetime.totalEarningsNT = Math.round(num(life.totalEarningsNT, 0, -1e9, 1e12));
  d.lifetime.totalDistanceKm = num(life.totalDistanceKm, 0, 0, 1e9);
  d.settings.volume = num(set.volume, d.settings.volume, 0, 1);
  d.settings.muted = bool(set.muted, d.settings.muted);
  d.settings.defaultCamera = set.defaultCamera === "cab" ? "cab" : "chase";
  d.settings.lowfx = bool(set.lowfx, d.settings.lowfx);
  d.settings.quality = set.quality === "low" || set.quality === "high" || set.quality === "medium"
    ? set.quality
    : (d.settings.lowfx ? "low" : "medium");
  d.settings.showFps = bool(set.showFps, d.settings.showFps);
  d.settings.transmissionMode = set.transmissionMode === "sequential" ? "sequential" : "auto";
  d.settings.gamepadDeadzone = num(set.gamepadDeadzone, DEFAULT_GAMEPAD_DEADZONE, 0.06, 0.25);
  d.settings.steeringNonLinearity = num(set.steeringNonLinearity, DEFAULT_STEERING_NON_LINEARITY, 1.0, 2.5);
  d.settings.steeringFollowLook = bool(set.steeringFollowLook, true);
  d.settings.cabSeatX = num(set.cabSeatX, 0, -0.15, 0.15);
  d.settings.cabSeatY = num(set.cabSeatY, 0, -0.15, 0.15);
  d.settings.cabSeatZ = num(set.cabSeatZ, 0, -0.20, 0.20);
  d.settings.cabFovDeg = num(set.cabFovDeg, 72, 50, 85);

  (Object.keys(DEFAULT_KEYBINDS) as (keyof Keybinds)[]).forEach((k) => {
    d.keybinds[k] = code(binds[k], DEFAULT_KEYBINDS[k]);
  });
  // Migrate legacy Phase-0 saves where KeyM was mute before World Map (M) was added
  if (!binds.worldMap && d.keybinds.mute === "KeyM") {
    d.keybinds.mute = "KeyN";
    d.keybinds.worldMap = "KeyM";
  }
  // Migrate legacy Phase-0/1 saves where KeyR was reset before R became Center Look
  if (!binds.lookCenter && d.keybinds.reset === "KeyR") {
    d.keybinds.reset = "Backspace";
    d.keybinds.lookCenter = "KeyR";
  }

  d.vehicle.fuelLitres = num(veh.fuelLitres, TANK_CAPACITY_LITRES, 0, TANK_CAPACITY_LITRES);
  d.vehicle.truckDamagePct = num(veh.truckDamagePct, 0, 0, 100);
  d.vehicle.fatiguePct = num(veh.fatiguePct, 0, 0, 100);
  return d;
}

export class ProfileStore {
  data: ProfileData;

  constructor() {
    this.data = this.load();
  }

  load(): ProfileData {
    try {
      const raw = localStorage.getItem(PROFILE_KEY);
      if (!raw) return defaultProfile();
      const parsed = JSON.parse(raw);
      return sanitizeProfile(parsed);
    } catch {
      return defaultProfile();
    }
  }

  save(): void {
    try { localStorage.setItem(PROFILE_KEY, JSON.stringify(this.data)); } catch { /* private mode etc. */ }
  }

  reset(): ProfileData {
    this.data = defaultProfile();
    try { localStorage.removeItem(PROFILE_KEY); } catch { /* ignore */ }
    this.save();
    return this.data;
  }
}

/** Human label for a KeyboardEvent.code, for the bindings UI. */
export function keyLabel(codeValue: string): string {
  if (codeValue.startsWith("Key")) return codeValue.slice(3);
  if (codeValue.startsWith("Digit")) return codeValue.slice(5);
  if (codeValue.startsWith("Numpad")) return "Num" + codeValue.slice(6);
  const map: Record<string, string> = {
    ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→",
    Space: "Space", Escape: "Esc", Enter: "Enter", Backspace: "Bksp",
    ShiftLeft: "LShift", ShiftRight: "RShift",
    ControlLeft: "LCtrl", ControlRight: "RCtrl",
    AltLeft: "LAlt", AltRight: "RAlt",
    BracketLeft: "[", BracketRight: "]",
    Equal: "=", Minus: "-",
    PageUp: "PgUp", PageDown: "PgDn",
  };
  return map[codeValue] ?? codeValue;
}
