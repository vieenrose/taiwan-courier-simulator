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
  CAB_ORNAMENTS,
  isChassisId,
  isOrnamentId,
  type GarageState,
  type EngineId,
  type GearboxId,
  type PaintId,
  type AccessoryId,
  type ChassisId,
  type OrnamentId,
} from "./career/garage";
import { isWeatherStateId, type WeatherStateId } from "./engine/weatherStates";
import {
  defaultBankState,
  ACHIEVEMENTS,
  TRUCK_MODELS,
  HIRABLE_DRIVERS,
  type BankState,
  type HiredDriver,
  type TruckModelId,
} from "./career/phase6";
import {
  isDriverSpecialtyId,
  normalizeDriverSpecialties,
  pickPrimarySpecialty,
} from "./career/driverSpecialties";
import {
  sanitizeOwnedTrailers,
  type OwnedTrailerState,
} from "./career/trailerFleet";
import type { FleetDayHistoryPoint } from "./career/fleetTrend";

export const LEGACY_PROFILE_KEY = "tts-profile-v1";
export const PROFILE_V2_KEY = "tts-profile-v2";
export const PROFILE_KEY = "tts-profile-v3";
export const PROFILE_SLOTS_INDEX_KEY = "tts-profiles-index-v3";
export const PROFILE_VERSION = 3;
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
  career: string;
  /** Phase 10: full 4-state wiper cycle (OFF/INT/LOW/HIGH), high/low beam, weather cycle. */
  wiperModes: string; headlightBeam: string; weatherCycle: string;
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
  career: "Digit7",
  wiperModes: "KeyO", headlightBeam: "KeyY", weatherCycle: "F7",
};

export interface CareerProfile {
  xp: number;
  level: number;
  skillPoints: number;
  skills: SkillRanks;
}

export interface Phase6ProfileData {
  bank: BankState;
  ownedGarages: string[]; // depot ids where a garage/depot base is owned (monthly depot fees)
  trucksOwned: TruckModelId[];
  currentTruckModel: TruckModelId;
  hiredDrivers: HiredDriver[];
  achievements: string[];
  cleanDeliveries: number;
  multiLegTripsCompleted: number;
  expressOnTimeDeliveries: number;
  tutorialDone: boolean;
  monthsCharged: number;
  economyDayProgress: number; // driving-days into the current month (30 = month end)
  /** Phase 10: owned regional garage bay capacities (1→3 slots in Hualien / Yuli / Taitung). */
  garageSlots: Record<string, number>;
  /** Phase 10: daily AI fleet ledger clock + lifetime itemized totals. */
  fleetLedgerDay: number;
  fleetLifetime: { grossNT: number; fuelNT: number; wageNT: number; maintNT: number; netNT: number };
  /** Phase 14 WP14.3: player-owned trailers (container40 / reefer / lowbed) + 4 liveries. */
  ownedTrailers: OwnedTrailerState[];
  /** Phase 14 WP14.3: settled daily fleet ledger points powering the HQ 7-day chart. */
  fleetHistory: FleetDayHistoryPoint[];
}

export function defaultPhase6(): Phase6ProfileData {
  return {
    bank: defaultBankState(),
    ownedGarages: [],
    trucksOwned: ["formosa_460"],
    currentTruckModel: "formosa_460",
    hiredDrivers: [],
    achievements: [],
    cleanDeliveries: 0,
    multiLegTripsCompleted: 0,
    expressOnTimeDeliveries: 0,
    tutorialDone: false,
    monthsCharged: 0,
    economyDayProgress: 0,
    garageSlots: {},
    fleetLedgerDay: 0,
    fleetLifetime: { grossNT: 0, fuelNT: 0, wageNT: 0, maintNT: 0, netNT: 0 },
    ownedTrailers: [],
    fleetHistory: [],
  };
}

export interface ProfileData {
  version: number;
  /** Phase-6 career depth (bank, trucks, hired drivers, achievements). */
  phase6: Phase6ProfileData;
  money: number; // NT$, may go slightly negative from tow fees in debt
  lifetime: { deliveries: number; totalEarningsNT: number; totalDistanceKm: number; playTimeSec: number };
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
    /** Phase-8 live graphics tuning (applied immediately without reload). */
    renderScale: number;          // 0.75..1.50 (multiplies High DPR & Low/Med base scaling)
    mirrorResolution: number;     // 0.50..1.50 (scales RTT mirror pixel dimensions)
    mirrorDistance: number;       // 800..3500 m (mirror camera far plane / visible traffic)
    shadowDistance: number;       // 100..420 m (CSM shadowMaxZ)
    trafficDensity: number;       // 0.40..1.50 (fraction of pooled AI vehicles drawn)
    /** Phase-8: 90 km/h commercial road-speed limiter (default ON). */
    speedLimiterEnabled: boolean;
    /** Phase 10: live 4-point cab suspension response 0%–150% (default 100%). */
    cabSuspension: number;
    /** Phase 10: East Taiwan weather state + automatic weather cycling. */
    weatherState: WeatherStateId;
    weatherAutoCycle: boolean;
    /** Phase 10: low/high beam headlight mode. */
    headlightMode: "low" | "high";
  };
  keybinds: Keybinds;
  vehicle: { fuelLitres: number; truckDamagePct: number; fatiguePct: number };
}

export function defaultProfile(): ProfileData {
  return {
    version: PROFILE_VERSION,
    phase6: defaultPhase6(),
    money: 5000, // starting float so a new driver can pay for fuel/repairs
    lifetime: { deliveries: 0, totalEarningsNT: 0, totalDistanceKm: 0, playTimeSec: 0 },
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
      renderScale: 1.0,
      mirrorResolution: 1.0,
      mirrorDistance: 2800,
      shadowDistance: 280,
      trafficDensity: 1.0,
      speedLimiterEnabled: true,
      cabSuspension: 1.0,
      weatherState: "clear",
      weatherAutoCycle: false,
      headlightMode: "low",
    },
    keybinds: { ...DEFAULT_KEYBINDS },
    vehicle: { fuelLitres: TANK_CAPACITY_LITRES, truckDamagePct: 0, fatiguePct: 0 },
  };
}

/**
 * Phase 12 WP12.4 — Fresh career initialization vs mid-career showcase/test seed.
 *
 * A brand-new driver always starts at Lv.1 / NT$ 5,000 / 0 deliveries / 0s playtime.
 * Showcase captures, integration fixtures and debug review states use this explicit
 * seed helper instead of mutating money alone (which previously produced an
 * inconsistent "Lv.1 · 0 趟 · 5s alongside NT$ 3.48M" HQ header).
 */
export const FRESH_CAREER_SEED = Object.freeze({
  level: 1,
  moneyNT: 5000,
  deliveries: 0,
  playTimeSec: 0,
});

export const SHOWCASE_CAREER_SEED = Object.freeze({
  level: 6,
  moneyNT: 3_486_500,
  deliveries: 18,
  playTimeSec: 15_600,
  totalDistanceKm: 4_820.5,
  totalEarningsNT: 1_286_400,
  loanPrincipalNT: 150_000,
  monthsElapsed: 4,
});

export function createFreshCareerProfile(): ProfileData {
  const p = defaultProfile();
  p.money = FRESH_CAREER_SEED.moneyNT;
  p.lifetime = { deliveries: FRESH_CAREER_SEED.deliveries, totalEarningsNT: 0, totalDistanceKm: 0, playTimeSec: FRESH_CAREER_SEED.playTimeSec };
  p.career = { xp: 0, level: FRESH_CAREER_SEED.level, skillPoints: 0, skills: defaultSkillRanks() };
  return p;
}

/** Build a coherent mid-career showcase/test profile (Lv.6 · 18 deliveries · 4h20m · 3 garages × 3 bays). */
export function createShowcaseCareerProfile(): ProfileData {
  const p = createFreshCareerProfile();
  const s = SHOWCASE_CAREER_SEED;
  // 350 + 550 + 750 + 950 + 1150 = 3750 XP reaches Lv.6 exactly.
  p.career.xp = 3750;
  p.career.level = 6;
  p.career.skillPoints = 4;
  p.career.skills = { ...defaultSkillRanks(), longDistance: 2, highValue: 1, fragile: 1, urgent: 0, ecoDriving: 0 };
  p.money = s.moneyNT;
  p.lifetime = {
    deliveries: s.deliveries,
    totalEarningsNT: s.totalEarningsNT,
    totalDistanceKm: s.totalDistanceKm,
    playTimeSec: s.playTimeSec,
  };
  p.garage = {
    ...defaultGarageState(),
    ownedEngines: ["eng_380", "eng_460", "eng_540", "eng_620"],
    equippedEngine: "eng_620",
    ownedGearboxes: ["gb_12", "gb_12_heavy"],
    equippedGearbox: "gb_12_heavy",
    ownedPaint: ["ivory_emerald", "pacific_navy"],
    equippedPaint: "ivory_emerald",
    ownedAccessories: ["roof_deflector", "front_bullbar", "twin_exhaust"],
    equippedAccessories: ["roof_deflector", "front_bullbar", "twin_exhaust"],
    equippedChassis: "6x4",
    equippedOrnament: "jade",
    companyName: "太平洋車隊 PACIFIC FLEET",
  };
  p.phase6.bank = { loanPrincipalNT: s.loanPrincipalNT, monthsElapsed: s.monthsElapsed, totalInterestPaidNT: 18_750 };
  p.phase6.ownedGarages = ["hualien", "yuli", "taitung"];
  p.phase6.garageSlots = { hualien: 3, yuli: 3, taitung: 3 };
  p.phase6.trucksOwned = ["formosa_460", "alishan_540", "pacific_king_620", "valley_runner_380"];
  p.phase6.currentTruckModel = "formosa_460";
  p.phase6.hiredDrivers = [
    { ...HIRABLE_DRIVERS[0], garageId: "hualien", slotIndex: 0, truckModel: "formosa_460" },
    { ...HIRABLE_DRIVERS[1], garageId: "hualien", slotIndex: 1, truckModel: "alishan_540" },
    { ...HIRABLE_DRIVERS[2], garageId: "yuli", slotIndex: 0, truckModel: "pacific_king_620" },
    { ...HIRABLE_DRIVERS[3], garageId: "taitung", slotIndex: 0, truckModel: "valley_runner_380" },
  ];
  p.phase6.cleanDeliveries = 14;
  p.phase6.multiLegTripsCompleted = 5;
  p.phase6.expressOnTimeDeliveries = 3;
  p.phase6.tutorialDone = true;
  p.phase6.achievements = ["first_delivery", "ten_deliveries", "clean_streak", "level_5", "millionaire", "earnings_1m", "explorer_25", "long_hauler", "multi_leg", "express", "fleet_owner"];
  p.phase6.fleetLedgerDay = 88;
  p.phase6.fleetLifetime = { grossNT: 1_286_400, fuelNT: 412_800, wageNT: 218_000, maintNT: 96_400, netNT: 559_200 };
  p.phase6.ownedTrailers = [
    { id: "container40", liveryId: "ronglian_teal" },
    { id: "reefer", liveryId: "pacific_navy" },
    { id: "lowbed", liveryId: "sunrise_gold" },
  ];
  p.phase6.fleetHistory = [
    { dayIndex: 82, grossNT: 26450, fuelNT: 5320, wageNT: 9133, maintNT: 2260, netNT: 9737 },
    { dayIndex: 83, grossNT: 28900, fuelNT: 5640, wageNT: 9133, maintNT: 2380, netNT: 11747 },
    { dayIndex: 84, grossNT: 25100, fuelNT: 5010, wageNT: 9133, maintNT: 2140, netNT: 8817 },
    { dayIndex: 85, grossNT: 31200, fuelNT: 5950, wageNT: 9133, maintNT: 2570, netNT: 13547 },
    { dayIndex: 86, grossNT: 33450, fuelNT: 6240, wageNT: 9133, maintNT: 2740, netNT: 15337 },
    { dayIndex: 87, grossNT: 27800, fuelNT: 5480, wageNT: 9133, maintNT: 2310, netNT: 10877 },
    { dayIndex: 88, grossNT: 30150, fuelNT: 5790, wageNT: 9133, maintNT: 2490, netNT: 12737 },
  ];
  p.settings.quality = "high";
  return p;
}

/** Apply the explicit mid-career showcase seed to a live profile store (persists). */
export function applyShowcaseCareerSeed(store: ProfileStore): ProfileData {
  const next = createShowcaseCareerProfile();
  store.data = next;
  store.save();
  return next;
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
const VALID_ORNAMENT_IDS = new Set<string>(CAB_ORNAMENTS.map((o) => o.id));
const REGIONAL_GARAGE_IDS = new Set<string>(["hualien", "yuli", "taitung"]);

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
  d.lifetime.playTimeSec = num(life.playTimeSec, 0, 0, 1e9);

  // Career XP / Level / 5 Skill Trees (supports clean v1 -> v2 migration: grant starter XP from v1 deliveries!)
  const hasRawXp = typeof car.xp === "number" && Number.isFinite(car.xp);
  const rawXp = hasRawXp
    ? Math.max(0, Math.round(car.xp))
    : Math.max(0, d.lifetime.deliveries * 120);
  const prog = getXpProgress(rawXp, 0);
  d.career.xp = prog.xp;
  // Phase 7: level is ALWAYS derived from XP so stale/desynced saves can never
  // show "Lv.13 · 0 deliveries · NT$5,000". Legacy saves without an xp field
  // get XP back-computed from their delivery count (above).
  d.career.level = prog.level;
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
  d.garage.equippedChassis = isChassisId(gar.equippedChassis) ? gar.equippedChassis : "6x4";
  d.garage.equippedOrnament = isOrnamentId(gar.equippedOrnament) && VALID_ORNAMENT_IDS.has(gar.equippedOrnament)
    ? gar.equippedOrnament
    : "mazu";
  const rawCompany = typeof gar.companyName === "string" ? gar.companyName.replace(/[\u0000-\u001f\u007f]/g, "").trim() : "";
  d.garage.companyName = rawCompany.length >= 2 ? rawCompany.slice(0, 28) : "榮聯貨運 RONG-LIAN";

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
  d.settings.renderScale = num(set.renderScale, 1.0, 0.75, 1.5);
  d.settings.mirrorResolution = num(set.mirrorResolution, 1.0, 0.5, 1.5);
  d.settings.mirrorDistance = num(set.mirrorDistance, 2800, 800, 3500);
  d.settings.shadowDistance = num(set.shadowDistance, 280, 100, 420);
  d.settings.trafficDensity = num(set.trafficDensity, 1.0, 0.4, 1.5);
  d.settings.speedLimiterEnabled = bool(set.speedLimiterEnabled, true);
  d.settings.cabSuspension = num(set.cabSuspension, 1.0, 0.0, 1.5);
  d.settings.weatherState = isWeatherStateId(set.weatherState) ? set.weatherState : "clear";
  d.settings.weatherAutoCycle = bool(set.weatherAutoCycle, false);
  d.settings.headlightMode = set.headlightMode === "high" ? "high" : "low";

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

  // Phase-6 career depth (v2 -> v3 migration: all defaults, zero data loss above)
  const p6 = (r.phase6 ?? {}) as Record<string, any>;
  const bank = (p6.bank ?? {}) as Record<string, any>;
  d.phase6.bank.loanPrincipalNT = Math.round(num(bank.loanPrincipalNT, 0, 0, 2_000_000));
  d.phase6.bank.monthsElapsed = Math.floor(num(bank.monthsElapsed, 0, 0, 100000));
  d.phase6.bank.totalInterestPaidNT = Math.round(num(bank.totalInterestPaidNT, 0, 0, 1e12));
  const validTruckIds = new Set<string>(TRUCK_MODELS.map((t) => t.id));
  const ownedTrucks = filterValidUnique<TruckModelId>(p6.trucksOwned, validTruckIds, ["formosa_460"]);
  d.phase6.trucksOwned = ownedTrucks;
  d.phase6.currentTruckModel = typeof p6.currentTruckModel === "string" && ownedTrucks.includes(p6.currentTruckModel as TruckModelId)
    ? (p6.currentTruckModel as TruckModelId)
    : "formosa_460";
  if (Array.isArray(p6.ownedGarages)) {
    d.phase6.ownedGarages = [...new Set(p6.ownedGarages.filter((g: unknown) => typeof g === "string" && /^[a-z0-9_]+$/.test(g as string)))].slice(0, 16);
  }
  if (Array.isArray(p6.hiredDrivers)) {
    d.phase6.hiredDrivers = (p6.hiredDrivers as any[])
      .filter((x) => x && typeof x === "object")
      .slice(0, 12)
      .map((x, i) => {
        const garageId = typeof x.garageId === "string" && REGIONAL_GARAGE_IDS.has(x.garageId) ? x.garageId : undefined;
        const slotIndex = typeof x.slotIndex === "number" && Number.isFinite(x.slotIndex) ? Math.floor(num(x.slotIndex, 0, 0, 2)) : undefined;
        const truckModel = typeof x.truckModel === "string" && ownedTrucks.includes(x.truckModel as TruckModelId)
          ? (x.truckModel as TruckModelId)
          : undefined;
        const id = typeof x.id === "string" && x.id ? x.id : `drv_custom_${i}`;
        const skill = Math.floor(num(x.skill, 2, 1, 5));
        const specialties = normalizeDriverSpecialties(x.specialties, id, skill);
        const primarySpecialty = isDriverSpecialtyId(x.primarySpecialty)
          ? x.primarySpecialty
          : pickPrimarySpecialty(id, specialties);
        return {
          id,
          nameZh: typeof x.nameZh === "string" && x.nameZh ? x.nameZh.slice(0, 16) : "駕駛",
          nameEn: typeof x.nameEn === "string" && x.nameEn ? x.nameEn.slice(0, 24) : "Driver",
          wagePerMonthNT: Math.round(num(x.wagePerMonthNT, 50000, 0, 1e7)),
          skill,
          active: typeof x.active === "boolean" ? x.active : true,
          specialties,
          primarySpecialty,
          ...(garageId && slotIndex !== undefined ? { garageId, slotIndex } : {}),
          ...(truckModel ? { truckModel } : {}),
        };
      });
  }
  // Phase 10: owned garage bay capacities 1→3 (default 1 for any legacy owned depot).
  const rawSlots = (p6.garageSlots ?? {}) as Record<string, unknown>;
  const slots: Record<string, number> = {};
  for (const gid of d.phase6.ownedGarages) {
    const v = rawSlots[gid];
    const n = typeof v === "number" && Number.isFinite(v) ? Math.floor(num(v, 1, 1, 3)) : 1;
    slots[gid] = Math.max(1, Math.min(3, n));
  }
  d.phase6.garageSlots = slots;
  d.phase6.fleetLedgerDay = Math.floor(num(p6.fleetLedgerDay, 0, 0, 100000));
  const fl = (p6.fleetLifetime ?? {}) as Record<string, unknown>;
  d.phase6.fleetLifetime.grossNT = Math.round(num(fl.grossNT, 0, 0, 1e12));
  d.phase6.fleetLifetime.fuelNT = Math.round(num(fl.fuelNT, 0, 0, 1e12));
  d.phase6.fleetLifetime.wageNT = Math.round(num(fl.wageNT, 0, 0, 1e12));
  d.phase6.fleetLifetime.maintNT = Math.round(num(fl.maintNT, 0, 0, 1e12));
  d.phase6.fleetLifetime.netNT = Math.round(num(fl.netNT, 0, -1e12, 1e12));
  // Phase 14 WP14.3: validate owned trailers, liveries (must match catalog) & 30-day history.
  d.phase6.ownedTrailers = sanitizeOwnedTrailers(p6.ownedTrailers);
  if (Array.isArray(p6.fleetHistory)) {
    const byDay = new Map<number, FleetDayHistoryPoint>();
    for (const item of p6.fleetHistory as unknown[]) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      if (typeof obj.dayIndex !== "number" || !Number.isFinite(obj.dayIndex)) continue;
      const dayIndex = Math.max(0, Math.min(1_000_000, Math.floor(obj.dayIndex)));
      const grossNT = Math.round(num(obj.grossNT, 0, 0, 1e12));
      const fuelNT = Math.round(num(obj.fuelNT, 0, 0, 1e12));
      const wageNT = Math.round(num(obj.wageNT, 0, 0, 1e12));
      const maintNT = Math.round(num(obj.maintNT, 0, 0, 1e12));
      const netNT = Math.round(num(obj.netNT, grossNT - fuelNT - wageNT - maintNT, -1e12, 1e12));
      byDay.set(dayIndex, { dayIndex, grossNT, fuelNT, wageNT, maintNT, netNT });
    }
    d.phase6.fleetHistory = [...byDay.values()].sort((a, b) => a.dayIndex - b.dayIndex).slice(-30);
  }
  const validAch = new Set<string>(ACHIEVEMENTS.map((a) => a.id));
  if (Array.isArray(p6.achievements)) {
    d.phase6.achievements = [...new Set(p6.achievements.filter((a: unknown) => typeof a === "string" && validAch.has(a as string)))] as string[];
  }
  d.phase6.cleanDeliveries = Math.floor(num(p6.cleanDeliveries, 0, 0, 1e9));
  d.phase6.multiLegTripsCompleted = Math.floor(num(p6.multiLegTripsCompleted, 0, 0, 1e9));
  d.phase6.expressOnTimeDeliveries = Math.floor(num(p6.expressOnTimeDeliveries, 0, 0, 1e9));
  d.phase6.tutorialDone = bool(p6.tutorialDone, false);
  d.phase6.monthsCharged = Math.floor(num(p6.monthsCharged, 0, 0, 100000));
  d.phase6.economyDayProgress = Math.floor(num(p6.economyDayProgress, 0, 0, 29));
  return d;
}

export interface ProfileSlotInfo {
  id: string;
  name: string;
  updatedAt: number;
}

export interface ProfileSlotSummary extends ProfileSlotInfo {
  active: boolean;
  money: number;
  deliveries: number;
  level: number;
  currentTruckModel: TruckModelId;
  garageCount: number;
  playTimeSec: number;
}

/** Lightweight FNV-1a checksum used to validate exported/imported profile JSON. */
export function profileChecksum(obj: unknown): string {
  const text = JSON.stringify(obj);
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export interface ProfileJsonValidation {
  ok: boolean;
  error?: string;
  data?: ProfileData;
}

/**
 * Validate a raw profile JSON string: JSON syntax, basic v1-v3 schema shape,
 * and optional embedded `checksum` (FNV-1a over the payload without checksum).
 * Legacy raw exports without a checksum are still accepted after schema checks.
 */
export function validateProfileJson(json: string): ProfileJsonValidation {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return { ok: false, error: "JSON 語法錯誤 Invalid JSON syntax" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "存檔格式錯誤：必須為物件 Profile must be a JSON object" };
  }
  const rec = parsed as Record<string, unknown>;
  if (typeof rec.version !== "number" && typeof rec.money !== "number" && !rec.lifetime) {
    return { ok: false, error: "存檔缺少必要欄位（version/money/lifetime）Missing profile fields" };
  }
  if (rec.version !== undefined && (typeof rec.version !== "number" || rec.version < 1 || rec.version > 3)) {
    return { ok: false, error: `不支援的存檔版本 Unsupported profile version: ${String(rec.version)}` };
  }
  if (rec.money !== undefined && (typeof rec.money !== "number" || !Number.isFinite(rec.money))) {
    return { ok: false, error: "存檔金額欄位無效 Invalid money field" };
  }
  if (rec.lifetime !== undefined && (typeof rec.lifetime !== "object" || rec.lifetime === null)) {
    return { ok: false, error: "存檔 lifetime 欄位無效" };
  }
  if (rec.phase6 !== undefined && (typeof rec.phase6 !== "object" || rec.phase6 === null)) {
    return { ok: false, error: "存檔 phase6 欄位無效" };
  }
  if (typeof rec.checksum === "string") {
    const { checksum, ...payload } = rec;
    if (profileChecksum(payload) !== checksum) {
      return { ok: false, error: "存檔校驗碼不符（檔案可能損毀或被修改）Checksum mismatch" };
    }
  }
  return { ok: true, data: sanitizeProfile(parsed) };
}

interface SlotsIndex {
  slots: ProfileSlotInfo[];
  activeId: string;
}

export function profileSlotKey(id: string): string {
  return `tts-profile-slot-${id}`;
}

/**
 * Multi-profile store (Phase 6): several named career slots in localStorage,
 * v1/v2 single-save migration into the default slot, JSON export/import.
 * The active slot is mirrored to the v3/v2/v1 keys for legacy tooling.
 */
export class ProfileStore {
  data: ProfileData;
  activeSlotId = "default";
  activeSlotName = "我的生涯 My Career";

  constructor() {
    this.data = this.load();
  }

  private readIndex(): SlotsIndex {
    try {
      const raw = localStorage.getItem(PROFILE_SLOTS_INDEX_KEY);
      if (raw) {
        const idx = JSON.parse(raw) as SlotsIndex;
        if (idx && Array.isArray(idx.slots) && idx.slots.length > 0) {
          return {
            slots: idx.slots.filter((s) => s && typeof s.id === "string").map((s) => ({
              id: s.id, name: typeof s.name === "string" && s.name ? s.name : s.id,
              updatedAt: typeof s.updatedAt === "number" ? s.updatedAt : 0,
            })),
            activeId: typeof idx.activeId === "string" ? idx.activeId : idx.slots[0].id,
          };
        }
      }
    } catch { /* fall through */ }
    return { slots: [{ id: "default", name: "我的生涯 My Career", updatedAt: 0 }], activeId: "default" };
  }

  private writeIndex(idx: SlotsIndex): void {
    try { localStorage.setItem(PROFILE_SLOTS_INDEX_KEY, JSON.stringify(idx)); } catch { /* ignore */ }
  }

  listSlots(): ProfileSlotInfo[] {
    return this.readIndex().slots;
  }

  /** Phase-7: ETS2-style per-slot summary stats (cash, deliveries, truck model, garages, playtime). */
  listSlotSummaries(): ProfileSlotSummary[] {
    const idx = this.readIndex();
    return idx.slots.map((slot) => {
      let data = defaultProfile();
      if (slot.id === this.activeSlotId && this.data) {
        // Active slot must reflect the LIVE in-memory profile (playtime/XP/cash)
        // rather than only the last localStorage flush.
        data = this.data;
      } else {
        try {
          const raw = localStorage.getItem(profileSlotKey(slot.id));
          if (raw) data = sanitizeProfile(JSON.parse(raw));
        } catch { /* fall back to defaults */ }
      }
      const updatedAt = slot.id === this.activeSlotId ? Math.max(slot.updatedAt || 0, Date.now()) : slot.updatedAt;
      return {
        ...slot,
        updatedAt,
        active: slot.id === this.activeSlotId,
        money: data.money,
        deliveries: data.lifetime.deliveries,
        level: data.career.level,
        currentTruckModel: data.phase6.currentTruckModel,
        garageCount: data.phase6.ownedGarages.length,
        playTimeSec: data.lifetime.playTimeSec,
      };
    });
  }

  load(): ProfileData {
    try {
      const idx = this.readIndex();
      this.activeSlotId = idx.slots.some((s) => s.id === idx.activeId) ? idx.activeId : idx.slots[0].id;
      this.activeSlotName = idx.slots.find((s) => s.id === this.activeSlotId)?.name ?? this.activeSlotId;
      const rawSlot = localStorage.getItem(profileSlotKey(this.activeSlotId));
      if (rawSlot) return sanitizeProfile(JSON.parse(rawSlot));
      // v3 single-save, then v2, then v1 — all sanitize-migrate to v3 cleanly.
      for (const key of [PROFILE_KEY, PROFILE_V2_KEY, LEGACY_PROFILE_KEY]) {
        const raw = localStorage.getItem(key);
        if (raw) {
          const migrated = sanitizeProfile(JSON.parse(raw));
          try { localStorage.setItem(profileSlotKey(this.activeSlotId), JSON.stringify(migrated)); } catch { /* ignore */ }
          return migrated;
        }
      }
      return defaultProfile();
    } catch {
      return defaultProfile();
    }
  }

  save(): void {
    try {
      const serialized = JSON.stringify(this.data);
      localStorage.setItem(profileSlotKey(this.activeSlotId), serialized);
      localStorage.setItem(PROFILE_KEY, serialized);
      localStorage.setItem(PROFILE_V2_KEY, serialized);
      localStorage.setItem(LEGACY_PROFILE_KEY, serialized);
      const idx = this.readIndex();
      const slot = idx.slots.find((s) => s.id === this.activeSlotId);
      if (slot) { slot.updatedAt = Date.now(); slot.name = this.activeSlotName; }
      else idx.slots.push({ id: this.activeSlotId, name: this.activeSlotName, updatedAt: Date.now() });
      idx.activeId = this.activeSlotId;
      this.writeIndex(idx);
    } catch { /* private mode etc. */ }
  }

  /** Create a fresh slot and switch to it. Returns the new slot id. */
  createSlot(name: string): string {
    const clean = (name || "新生涯 New Career").trim().slice(0, 32) || "新生涯 New Career";
    const id = `slot_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`;
    this.activeSlotId = id;
    this.activeSlotName = clean;
    this.data = defaultProfile();
    const idx = this.readIndex();
    idx.slots.push({ id, name: clean, updatedAt: Date.now() });
    idx.activeId = id;
    this.writeIndex(idx);
    this.save();
    return id;
  }

  /** Switch to an existing slot, loading its save. Returns false if unknown. */
  loadSlot(id: string): boolean {
    const idx = this.readIndex();
    const slot = idx.slots.find((s) => s.id === id);
    if (!slot) return false;
    this.activeSlotId = id;
    this.activeSlotName = slot.name;
    idx.activeId = id;
    this.writeIndex(idx);
    try {
      const raw = localStorage.getItem(profileSlotKey(id));
      this.data = raw ? sanitizeProfile(JSON.parse(raw)) : defaultProfile();
    } catch {
      this.data = defaultProfile();
    }
    this.save();
    return true;
  }

  deleteSlot(id: string): boolean {
    const idx = this.readIndex();
    if (!idx.slots.some((s) => s.id === id)) return false;
    if (idx.slots.length <= 1) return false;
    // Phase 7: NEVER allow deleting the currently active career profile.
    if (id === this.activeSlotId || id === idx.activeId) return false;
    idx.slots = idx.slots.filter((s) => s.id !== id);
    this.writeIndex(idx);
    try { localStorage.removeItem(profileSlotKey(id)); } catch { /* ignore */ }
    return true;
  }

  /** Export JSON with an embedded FNV-1a checksum for upload validation. */
  exportJSON(): string {
    const payload = this.data;
    return JSON.stringify({ ...payload, checksum: profileChecksum(payload) }, null, 2);
  }

  /** Import (schema + checksum validated, sanitized) profile JSON — same path as v1/v2 migration. */
  importJSON(json: string): boolean {
    const res = validateProfileJson(json);
    if (!res.ok || !res.data) return false;
    this.data = res.data;
    this.save();
    return true;
  }

  reset(): ProfileData {
    this.data = defaultProfile();
    try {
      localStorage.removeItem(profileSlotKey(this.activeSlotId));
      localStorage.removeItem(PROFILE_KEY);
      localStorage.removeItem(PROFILE_V2_KEY);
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
