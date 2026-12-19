/**
 * Phase 14 WP14.3: five trainable AI-driver specialties (distinct bilingual
 * specialties, perks & training costs) and the pure dispatch-margin model.
 * Zero DOM/Babylon/profile imports so unit tests and the fleet ledger share
 * the exact same formulas.
 */

export const DRIVER_SPECIALTY_IDS = Object.freeze([
  "longDistance",
  "heavyOversize",
  "fragile",
  "coldChainUrgent",
  "ecoDriving",
] as const);

export type DriverSpecialtyId = (typeof DRIVER_SPECIALTY_IDS)[number];
export type DriverSpecialtyRanks = Record<DriverSpecialtyId, number>;

export const MAX_DRIVER_SPECIALTY_RANK = 5;

export interface DriverSpecialtyDef {
  readonly id: DriverSpecialtyId;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly icon: string;
  readonly descZh: string;
  readonly descEn: string;
  readonly perkZh: string;
  readonly perkEn: string;
  readonly color: string;
}

export const DRIVER_SPECIALTIES: readonly DriverSpecialtyDef[] = Object.freeze([
  {
    id: "longDistance",
    nameZh: "長途運輸",
    nameEn: "Long-Distance",
    icon: "🛣",
    descZh: "55 km 以上長途班次貨運收入每級 +4%",
    descEn: "+4% gross per rank on routes 55 km or longer",
    perkZh: "長途班次收入每級 +4%",
    perkEn: "+4% long-haul gross per rank",
    color: "#4da8f0",
  },
  {
    id: "heavyOversize",
    nameZh: "重載／超限",
    nameEn: "Heavy / Oversize",
    icon: "🏗",
    descZh: "鋼構、水泥、砂石與重件班次收入每級 +5.5%",
    descEn: "+5.5% gross per rank on heavy / oversize cargo",
    perkZh: "重載超限班次收入每級 +5.5%",
    perkEn: "+5.5% heavy/oversize gross per rank",
    color: "#d99a3a",
  },
  {
    id: "fragile",
    nameZh: "易碎／精密",
    nameEn: "Fragile / Precision",
    icon: "🥂",
    descZh: "易碎與精密貨運收入每級 +4.5%、保修每級 -4%",
    descEn: "+4.5% fragile gross and -4% maintenance per rank",
    perkZh: "易碎貨運 +4.5%／保修 -4% 每級",
    perkEn: "+4.5% fragile gross / -4% maintenance per rank",
    color: "#e07d8a",
  },
  {
    id: "coldChainUrgent",
    nameZh: "冷鏈／急件",
    nameEn: "Cold-Chain / Urgent",
    icon: "❄",
    descZh: "冷鏈、漁獲與急件班次收入每級 +5.5%、里程每級 +1.5%",
    descEn: "+5.5% gross and +1.5% distance per rank on cold-chain/urgent cargo",
    perkZh: "冷鏈急件收入 +5.5%／里程 +1.5% 每級",
    perkEn: "+5.5% cold-chain gross / +1.5% distance per rank",
    color: "#39b6c9",
  },
  {
    id: "ecoDriving",
    nameZh: "節能駕駛",
    nameEn: "Eco-Driving",
    icon: "🌿",
    descZh: "油料成本每級 -5%、貨運收入每級 +1.5%",
    descEn: "-5% fuel cost and +1.5% gross per rank",
    perkZh: "油料 -5%／收入 +1.5% 每級",
    perkEn: "-5% fuel / +1.5% gross per rank",
    color: "#58c98a",
  },
]);

export function isDriverSpecialtyId(v: unknown): v is DriverSpecialtyId {
  return typeof v === "string" && (DRIVER_SPECIALTY_IDS as readonly string[]).includes(v);
}

export function getDriverSpecialtyDef(id: DriverSpecialtyId | string): DriverSpecialtyDef {
  return DRIVER_SPECIALTIES.find((s) => s.id === id) ?? DRIVER_SPECIALTIES[0];
}

export function emptyDriverSpecialtyRanks(): DriverSpecialtyRanks {
  return { longDistance: 0, heavyOversize: 0, fragile: 0, coldChainUrgent: 0, ecoDriving: 0 };
}

export function clampDriverSpecialtyRank(rank: unknown): number {
  const n = typeof rank === "number" && Number.isFinite(rank) ? Math.floor(rank) : 0;
  return Math.max(0, Math.min(MAX_DRIVER_SPECIALTY_RANK, n));
}

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic primary specialty for legacy drivers/saves without explicit data. */
export function defaultPrimarySpecialtyForDriver(driverId: string): DriverSpecialtyId {
  const idx = hashString(driverId || "driver") % DRIVER_SPECIALTY_IDS.length;
  return DRIVER_SPECIALTY_IDS[idx];
}

/** Build explicit ranks for the catalog drivers. */
export function makeDriverSpecialties(primary: DriverSpecialtyId, primaryRank: number, extras?: Partial<DriverSpecialtyRanks>): DriverSpecialtyRanks {
  const ranks = emptyDriverSpecialtyRanks();
  ranks[primary] = clampDriverSpecialtyRank(primaryRank);
  if (extras) {
    for (const id of DRIVER_SPECIALTY_IDS) {
      if (extras[id] !== undefined) ranks[id] = clampDriverSpecialtyRank(extras[id]);
    }
  }
  return ranks;
}

/**
 * Normalize untrusted/persisted specialty ranks. Legacy drivers with no
 * specialty data get a deterministic primary specialty scaled from `skill`.
 */
export function normalizeDriverSpecialties(raw: unknown, driverId: string, skill: number): DriverSpecialtyRanks {
  const ranks = emptyDriverSpecialtyRanks();
  let hasAnyKey = false;
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    for (const id of DRIVER_SPECIALTY_IDS) {
      if (typeof obj[id] === "number" && Number.isFinite(obj[id])) {
        hasAnyKey = true;
        ranks[id] = clampDriverSpecialtyRank(obj[id]);
      }
    }
  }
  if (!hasAnyKey) {
    const primary = defaultPrimarySpecialtyForDriver(driverId);
    const baseSkill = Number.isFinite(skill) ? Math.max(1, Math.min(5, Math.floor(skill))) : 1;
    ranks[primary] = clampDriverSpecialtyRank(baseSkill);
  }
  return ranks;
}

export function getDriverSpecialties(driver: { id: string; skill: number; specialties?: Partial<DriverSpecialtyRanks> | null }): DriverSpecialtyRanks {
  const ranks = emptyDriverSpecialtyRanks();
  if (driver.specialties && typeof driver.specialties === "object") {
    let hasAny = false;
    for (const id of DRIVER_SPECIALTY_IDS) {
      const val = driver.specialties[id];
      if (typeof val === "number" && Number.isFinite(val)) {
        hasAny = true;
        ranks[id] = clampDriverSpecialtyRank(val);
      }
    }
    if (hasAny) return ranks;
  }
  return normalizeDriverSpecialties(null, driver.id, driver.skill);
}

export function pickPrimarySpecialty(driverId: string, ranks: DriverSpecialtyRanks): DriverSpecialtyId {
  let bestId = defaultPrimarySpecialtyForDriver(driverId);
  let bestRank = -1;
  // Deterministic tie-break order starts from the driver's hashed specialty.
  const start = DRIVER_SPECIALTY_IDS.indexOf(bestId);
  for (let i = 0; i < DRIVER_SPECIALTY_IDS.length; i++) {
    const id = DRIVER_SPECIALTY_IDS[(start + i) % DRIVER_SPECIALTY_IDS.length];
    const r = ranks[id] ?? 0;
    if (r > bestRank) {
      bestRank = r;
      bestId = id;
    }
  }
  return bestId;
}

export function primarySpecialtyForDriver(driver: { id: string; skill: number; primarySpecialty?: string | null; specialties?: Partial<DriverSpecialtyRanks> | null }): DriverSpecialtyId {
  if (isDriverSpecialtyId(driver.primarySpecialty)) return driver.primarySpecialty;
  return pickPrimarySpecialty(driver.id, getDriverSpecialties(driver));
}

/** Distinct human-readable specialty string (bilingual, with current ranks & primary perk). */
export function driverSpecialtySummary(driver: { id: string; skill: number; primarySpecialty?: string | null; specialties?: Partial<DriverSpecialtyRanks> | null }): string {
  const ranks = getDriverSpecialties(driver);
  const primaryId = primarySpecialtyForDriver(driver);
  const parts = DRIVER_SPECIALTY_IDS
    .filter((id) => (ranks[id] ?? 0) > 0)
    .map((id) => {
      const def = getDriverSpecialtyDef(id);
      return `${def.icon} ${def.nameZh} Lv.${ranks[id]}`;
    });
  const primaryDef = getDriverSpecialtyDef(primaryId);
  return `${parts.join(" · ")} — ${primaryDef.perkZh}`;
}

/** Training cost to advance a specialty from `currentRank` to `currentRank + 1`. */
export function specialtyTrainingCostNT(currentRank: number): number {
  const r = clampDriverSpecialtyRank(currentRank);
  return 18_000 + r * 12_000;
}

export interface TrainDriverSpecialtyResult {
  ok: boolean;
  reason?: "invalid_specialty" | "max_rank" | "insufficient_funds";
  costNT: number;
  moneyAfterNT: number;
  rankBefore: number;
  rankAfter: number;
}

/** Mutates the driver's specialty ranks when the company can afford training. */
export function trainDriverSpecialty(
  driver: { id: string; skill: number; primarySpecialty?: string | null; specialties?: Partial<DriverSpecialtyRanks> | null },
  specialtyId: string,
  moneyNT: number,
): TrainDriverSpecialtyResult {
  if (!isDriverSpecialtyId(specialtyId)) {
    return { ok: false, reason: "invalid_specialty", costNT: 0, moneyAfterNT: moneyNT, rankBefore: 0, rankAfter: 0 };
  }
  const ranks = getDriverSpecialties(driver);
  const before = ranks[specialtyId] ?? 0;
  if (before >= MAX_DRIVER_SPECIALTY_RANK) {
    return { ok: false, reason: "max_rank", costNT: 0, moneyAfterNT: moneyNT, rankBefore: before, rankAfter: before };
  }
  const costNT = specialtyTrainingCostNT(before);
  if (!Number.isFinite(moneyNT) || moneyNT < costNT) {
    return { ok: false, reason: "insufficient_funds", costNT, moneyAfterNT: moneyNT, rankBefore: before, rankAfter: before };
  }
  ranks[specialtyId] = before + 1;
  driver.specialties = ranks;
  driver.primarySpecialty = pickPrimarySpecialty(driver.id, ranks);
  return {
    ok: true,
    costNT,
    moneyAfterNT: Math.round(moneyNT - costNT),
    rankBefore: before,
    rankAfter: before + 1,
  };
}

export interface DriverCargoFlags {
  readonly longDistance: boolean;
  readonly heavyOversize: boolean;
  readonly fragile: boolean;
  readonly coldChainUrgent: boolean;
}

/** Infer cargo duty flags from the actual dispatch route's bilingual cargo text. */
export function deriveDriverCargoFlags(cargoZh: string, cargoEn = ""): DriverCargoFlags {
  const text = `${cargoZh} ${cargoEn}`.toLowerCase();
  const heavyOversize = /鋼|重載|超限|砂石|水泥|骨材|建材|併櫃|steel|heavy|oversize|aggregate|cement|clinker|sea freight|structural/.test(text);
  const fragile = /玻璃|易碎|精密|fragile|glass|precision/.test(text);
  const coldChainUrgent = /冷鏈|冷凍|冰鮮|漁獲|海鮮|冷藏|蔬果|急件|urgent|cold.?chain|chilled|seafood|frozen|iced|produce/.test(text);
  return {
    longDistance: false,
    heavyOversize,
    fragile,
    coldChainUrgent,
  };
}

export interface DriverSpecialtyModifiers {
  readonly grossMult: number;
  readonly fuelMult: number;
  readonly maintMult: number;
  readonly distanceMult: number;
  readonly ranks: DriverSpecialtyRanks;
  readonly primarySpecialty: DriverSpecialtyId;
  readonly flags: DriverCargoFlags;
}

const round4 = (v: number) => Math.round(v * 10000) / 10000;

/**
 * Convert specialty ranks + route context into multiplicative dispatch ledger
 * modifiers. All multipliers are exactly 1 when ranks are zero.
 */
export function computeDriverSpecialtyModifiers(
  driver: { id: string; skill: number; primarySpecialty?: string | null; specialties?: Partial<DriverSpecialtyRanks> | null },
  ctx: {
    distanceKm: number;
    cargoZh?: string;
    cargoEn?: string;
    flags?: Partial<DriverCargoFlags>;
  },
): DriverSpecialtyModifiers {
  const ranks = getDriverSpecialties(driver);
  const derived = deriveDriverCargoFlags(ctx.cargoZh ?? "", ctx.cargoEn ?? "");
  const distanceKm = Number.isFinite(ctx.distanceKm) ? Math.max(0, ctx.distanceKm) : 0;
  const flags: DriverCargoFlags = {
    longDistance: ctx.flags?.longDistance ?? distanceKm >= 55,
    heavyOversize: ctx.flags?.heavyOversize ?? derived.heavyOversize,
    fragile: ctx.flags?.fragile ?? derived.fragile,
    coldChainUrgent: ctx.flags?.coldChainUrgent ?? derived.coldChainUrgent,
  };
  const longHaul = flags.longDistance ? 1 : 0;
  const grossRaw = 1
    + ranks.longDistance * 0.04 * longHaul
    + ranks.heavyOversize * 0.055 * (flags.heavyOversize ? 1 : 0)
    + ranks.fragile * 0.045 * (flags.fragile ? 1 : 0)
    + ranks.coldChainUrgent * 0.055 * (flags.coldChainUrgent ? 1 : 0)
    + ranks.ecoDriving * 0.015;
  const fuelRaw = Math.max(0.65, 1 - ranks.ecoDriving * 0.05);
  // Fragile/precision specialists also reduce wear on every dispatch, full effect on fragile routes.
  const maintRaw = Math.max(0.72, 1 - ranks.fragile * 0.04 * (flags.fragile ? 1 : 0.25));
  const distanceRaw = flags.coldChainUrgent ? 1 + ranks.coldChainUrgent * 0.015 : 1;
  return {
    grossMult: round4(grossRaw),
    fuelMult: round4(fuelRaw),
    maintMult: round4(maintRaw),
    distanceMult: round4(distanceRaw),
    ranks,
    primarySpecialty: pickPrimarySpecialty(driver.id, ranks),
    flags,
  };
}
