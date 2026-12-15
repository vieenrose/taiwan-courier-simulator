// Persistent profile (Phase 0): money, lifetime stats, settings, keybinds
// and vehicle state, stored in localStorage under a versioned key.
// Load is defensive: unknown/partial/corrupt data falls back to defaults
// per-field, so an old save can never brick the game.

import { TANK_CAPACITY_LITRES } from "./sim";

export const PROFILE_KEY = "tts-profile-v1";
export const PROFILE_VERSION = 1;
export { TANK_CAPACITY_LITRES };

export type CameraModePref = "chase" | "cab";

export interface Keybinds {
  throttle: string; brake: string; steerLeft: string; steerRight: string;
  handbrake: string; interact: string; camera: string; pause: string;
  reset: string; horn: string; mute: string; photo: string; worldMap: string;
}

export const DEFAULT_KEYBINDS: Keybinds = {
  throttle: "KeyW", brake: "KeyS", steerLeft: "KeyA", steerRight: "KeyD",
  handbrake: "Space", interact: "KeyE", camera: "KeyC", pause: "KeyP",
  reset: "KeyR", horn: "KeyH", mute: "KeyN", photo: "KeyF", worldMap: "KeyM",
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
    /** v5 graphics preset, applied at boot (URL ?quality / ?lowfx overrides). */
    quality: "low" | "medium" | "high";
    showFps: boolean;
  };
  keybinds: Keybinds;
  vehicle: { fuelLitres: number; truckDamagePct: number; fatiguePct: number };
}

export function defaultProfile(): ProfileData {
  return {
    version: PROFILE_VERSION,
    money: 5000, // starting float so a new driver can pay for fuel/repairs
    lifetime: { deliveries: 0, totalEarningsNT: 0, totalDistanceKm: 0 },
    settings: { volume: 0.8, muted: false, defaultCamera: "chase", lowfx: false, quality: "medium", showFps: false },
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
  (Object.keys(DEFAULT_KEYBINDS) as (keyof Keybinds)[]).forEach((k) => {
    d.keybinds[k] = code(binds[k], DEFAULT_KEYBINDS[k]);
  });
  // Migrate legacy Phase-0 saves where KeyM was mute before World Map (M) was added
  if (!binds.worldMap && d.keybinds.mute === "KeyM") {
    d.keybinds.mute = "KeyN";
    d.keybinds.worldMap = "KeyM";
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
      // version guard: only v1 is understood today; anything else is
      // sanitized onto defaults (future versions add a migration here)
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
    Space: "Space", Escape: "Esc", Enter: "Enter", ShiftLeft: "LShift",
    ShiftRight: "RShift", ControlLeft: "LCtrl", ControlRight: "RCtrl",
    AltLeft: "LAlt", AltRight: "RAlt",
  };
  return map[codeValue] ?? codeValue;
}
