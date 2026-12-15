// Persistent profile v2: money, career XP/level/5 skill trees, Truck Garage
// (engines, gearboxes, paints, 3D accessories), explored RoadGraph edges,
// lifetime stats, ETS2 driving settings, keybinds and vehicle state.
//
// Automatically migrates legacy v1 saves (`tts-profile-v1`) into v2
// (`tts-profile-v2`) with zero data loss and defensive field-by-field sanitization.

import { TANK_CAPACITY_LITRES } from "./sim";
import {
  DEFAULT_GAMEPAD_DEADZONE,
  DEFAULT_STEERING_NON_LINEARITY,
} from "./physics/steeringCurve";
import type { TransmissionMode } from "./physics/drivetrainModel";
import {
  defaultSkillRanks,
  clampSkillRank,
  getXpProgress,
  type SkillRanks,
  type SkillId,
} from "./career/economy";
import {
  defaultGarageState,
  ENGINE_UPGRADES,
  GEARBOX_UPGRADES,
  CAB_PAINTS,
  CAB_ACCESSORIES,
  type GarageState,
  type EngineId,
  type GearboxId,
  type PaintId,
  type AccessoryId,
} from "./career/garage";

export const LEGACY_PROFILE_KEY = "tts-profile-v1";
export const PROFILE_KEY = "tts-profile-v2";
export const PROFILE_VERSION = 2;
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
  freightMarket: string; garage: string; routeAdvisorMode: string; routeAdvisorTab: string;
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
  freightMarket: "KeyJ", garage: "F5", routeAdvisorMode: "F3", routeAdvisorTab: "Tab",
  interact: "KeyE", camera: "KeyC", worldMap: "KeyM", pause: "KeyP",
  reset: "Backspace", horn: "KeyH", mute: "KeyN", photo: "KeyF",
};

export interface CareerProfile {
  xp: number;
  level: number;
  skillPoints: number;
  skills: SkillRanks;
}

export interface ProfileData {
  version: number;
  money: number; // NT$, may go slightly negative from tow fees in debt
  lifetime: { deliveries: number; totalEarningsNT: number; totalDistanceKm: number };
  career: CareerProfile;
  garage: GarageState;
  /** Unique visited RoadEdge IDs across the ~30 km East Taiwan RoadGraph. */
  exploredEdges: string[];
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
    cabFovDeg: number;            // 50..85 deg (default 72)
  };
  keybinds: Keybinds;
  vehicle: { fuelLitres: number; truckDamagePct: number; fatiguePct: number };
}

export function defaultProfile(): ProfileData {
  return {
    version: PROFILE_VERSION,
    money: 5000, // starting float so a new driver can pay for fuel/repairs
    lifetime: { deliveries: 0, totalEarningsNT: 0, totalDistanceKm: 0 },
    career: {
      xp: 0,
      level: 1,
      skillPoints: 0,
      skills: defaultSkillRanks(),
    },
    garage: defaultGarageState(),
    exploredEdges: [],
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

const VALID_ENGINE_IDS = new Set<string>(ENGINE_UPGRADES.map((e) => e.id));
const VALID_GEARBOX_IDS = new Set<string>(GEARBOX_UPGRADES.map((g) => g.id));
const VALID_PAINT_IDS = new Set<string>(CAB_PAINTS.map((p) => p.id));
const VALID_ACCESSORY_IDS = new Set<string>(CAB_ACCESSORIES.map((a) => a.id));

function filterValidUnique<T extends string>(arr: unknown, validSet: Set<string>, mustInclude: readonly T[] = []): T[] {
  const out = new Set<T>(mustInclude);
  if (Array.isArray(arr)) {
    for (const item of arr) {
      if (typeof item === "string" && validSet.has(item)) {
        out.add(item as T);
      }
    }
  }
  return Array.from(out);
}

/** Merge untrusted stored JSON (v1 or v2) onto v2 defaults cleanly, field by field. */
export function sanitizeProfile(raw: unknown): ProfileData {
  const d = defaultProfile();
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Record<string, any>;
  const life = (r.lifetime ?? {}) as Record<string, any>;
  const set = (r.settings ?? {}) as Record<string, any>;
  const binds = (r.keybinds ?? {}) as Record<string, any>;
  const veh = (r.vehicle ?? {}) as Record<string, any>;
  const car = (r.career ?? {}) as Record<string, any>;
  const gar = (r.garage ?? {}) as Record<string, any>;

  d.version = PROFILE_VERSION;
  d.money = Math.round(num(r.money, d.money, -1000000, 1e9));
  d.lifetime.deliveries = Math.floor(num(life.deliveries, 0, 0, 1e9));
  d.lifetime.totalEarningsNT = Math.round(num(life.totalEarningsNT, 0, -1e9, 1e12));
  d.lifetime.totalDistanceKm = num(life.totalDistanceKm, 0, 0, 1e9);

  // Career XP / Level / 5 Skill Trees (supports clean v1 -> v2 migration: grant starter XP from v1 deliveries!)
  const rawXp = typeof car.xp === "number" && Number.isFinite(car.xp)
    ? Math.max(0, Math.round(car.xp))
    : Math.max(0, d.lifetime.deliveries * 120);
  const prog = getXpProgress(rawXp, 0);
  d.career.xp = prog.xp;
  d.career.level = Math.max(prog.level, Math.floor(num(car.level, prog.level, 1, 99)));
  const rawSkills = (car.skills ?? {}) as Record<string, unknown>;
  const skillKeys: SkillId[] = ["longDistance", "highValue", "fragile", "urgent", "ecoDriving"];
  let spentPoints = 0;
  for (const sk of skillKeys) {
    const rank = clampSkillRank(typeof rawSkills[sk] === "number" ? rawSkills[sk] as number : 0);
    d.career.skills[sk] = rank;
    spentPoints += rank;
  }
  const defaultPts = Math.max(0, d.career.level - 1 - spentPoints);
  d.career.skillPoints = Math.floor(num(car.skillPoints, defaultPts, 0, 99));

  // Truck Garage (engines, gearboxes, paints, 3D accessories)
  d.garage.ownedEngines = filterValidUnique<EngineId>(gar.ownedEngines, VALID_ENGINE_IDS, ["eng_380", "eng_460"]);
  d.garage.equippedEngine = (typeof gar.equippedEngine === "string" && d.garage.ownedEngines.includes(gar.equippedEngine as EngineId))
    ? (gar.equippedEngine as EngineId)
    : "eng_460";

  d.garage.ownedGearboxes = filterValidUnique<GearboxId>(gar.ownedGearboxes, VALID_GEARBOX_IDS, ["gb_12"]);
  d.garage.equippedGearbox = (typeof gar.equippedGearbox === "string" && d.garage.ownedGearboxes.includes(gar.equippedGearbox as GearboxId))
    ? (gar.equippedGearbox as GearboxId)
    : "gb_12";

  d.garage.ownedPaint = filterValidUnique<PaintId>(gar.ownedPaint, VALID_PAINT_IDS, ["ivory_emerald"]);
  d.garage.equippedPaint = (typeof gar.equippedPaint === "string" && d.garage.ownedPaint.includes(gar.equippedPaint as PaintId))
    ? (gar.equippedPaint as PaintId)
    : "ivory_emerald";

  d.garage.ownedAccessories = filterValidUnique<AccessoryId>(gar.ownedAccessories, VALID_ACCESSORY_IDS, []);
  const ownedAccSet = new Set<string>(d.garage.ownedAccessories);
  d.garage.equippedAccessories = filterValidUnique<AccessoryId>(gar.equippedAccessories, ownedAccSet, []);

  // Explored RoadGraph edges
  if (Array.isArray(r.exploredEdges)) {
    const edgeSet = new Set<string>();
    for (const e of r.exploredEdges) {
      if (typeof e === "string" && e.length > 0 && e.length < 64) edgeSet.add(e);
    }
    d.exploredEdges = Array.from(edgeSet);
  }

  // Settings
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
      const rawV2 = localStorage.getItem(PROFILE_KEY);
      if (rawV2) {
        return sanitizeProfile(JSON.parse(rawV2));
      }
      // Clean v1 -> v2 migration when legacy save exists
      const rawV1 = localStorage.getItem(LEGACY_PROFILE_KEY);
      if (rawV1) {
        const migrated = sanitizeProfile(JSON.parse(rawV1));
        try {
          localStorage.setItem(PROFILE_KEY, JSON.stringify(migrated));
        } catch { /* ignore */ }
        return migrated;
      }
      return defaultProfile();
    } catch {
      return defaultProfile();
    }
  }

  save(): void {
    try {
      const serialized = JSON.stringify(this.data);
      localStorage.setItem(PROFILE_KEY, serialized);
      // Mirror to legacy key for backward compatibility with Phase 0-3 tools/tests
      localStorage.setItem(LEGACY_PROFILE_KEY, serialized);
    } catch { /* private mode etc. */ }
  }

  reset(): ProfileData {
    this.data = defaultProfile();
    try {
      localStorage.removeItem(PROFILE_KEY);
      localStorage.removeItem(LEGACY_PROFILE_KEY);
    } catch { /* ignore */ }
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
    Space: "Space", Escape: "Esc", Enter: "Enter", Backspace: "Bksp", Tab: "Tab",
    ShiftLeft: "LShift", ShiftRight: "RShift",
    ControlLeft: "LCtrl", ControlRight: "RCtrl",
    AltLeft: "LAlt", AltRight: "RAlt",
    BracketLeft: "[", BracketRight: "]",
    Equal: "=", Minus: "-",
    PageUp: "PgUp", PageDown: "PgDn",
  };
  return map[codeValue] ?? codeValue;
}
