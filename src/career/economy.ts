/**
 * Phase-4 Rebalanced East Taiwan Trucking Economy, Driver XP/Leveling,
 * 5 ETS2 Skill Trees & Road Exploration Progress Tracker.
 *
 * Pure TypeScript (zero DOM/Babylon dependencies) so unit tests exercise
 * the exact same formulas as the running game.
 */

import { cargoPenaltyNT, fatiguePenaltyNT, SIM_CONFIG } from "../sim";

export type CargoModifier = "coldChain" | "fragile" | "urgent" | "heavy" | "highValue" | "oversize";

export type JobMode = "freight" | "quick";

export type DockingTier = "skilled_reverse" | "easy_pull" | "auto_skip";

export type SkillId = "longDistance" | "highValue" | "fragile" | "urgent" | "ecoDriving";

export type SkillRanks = Record<SkillId, number>;

export const MAX_SKILL_RANK = 5;

export interface SkillDef {
  readonly id: SkillId;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly icon: string;
  readonly descZh: string;
  readonly perRankSummary: (rank: number) => string;
}

export const SKILL_DEFS: readonly SkillDef[] = Object.freeze([
  {
    id: "longDistance",
    nameZh: "長途運輸",
    nameEn: "Long Distance",
    icon: "🛣",
    descZh: "長距離路線 (>=10 km) 貨運酬勞提升，每級 +6%",
    perRankSummary: (r) => `+${r * 6}% 長途加成`,
  },
  {
    id: "highValue",
    nameZh: "高價值貨物",
    nameEn: "High-Value Cargo",
    icon: "💎",
    descZh: "精密電子、重機具等高價值貨物酬勞每級 +8%",
    perRankSummary: (r) => `+${r * 8}% 高價值加成`,
  },
  {
    id: "fragile",
    nameZh: "易碎品搬運",
    nameEn: "Fragile Cargo",
    icon: "🥂",
    descZh: "易碎貨物酬勞每級 +7%，且碰撞貨損降低 12%",
    perRankSummary: (r) => `+${r * 7}% 酬勞 · -${r * 12}% 貨損`,
  },
  {
    id: "urgent",
    nameZh: "急件運輸",
    nameEn: "Just-in-Time",
    icon: "⏱",
    descZh: "急件貨物酬勞每級 +8%，截止時限延長 +10%",
    perRankSummary: (r) => `+${r * 8}% 急件 · +${r * 10}% 時限`,
  },
  {
    id: "ecoDriving",
    nameZh: "節能駕駛",
    nameEn: "Eco-Driving",
    icon: "🌿",
    descZh: "降低油耗每級 -6%，加油單價每級省 -4%",
    perRankSummary: (r) => `-${r * 6}% 油耗 · -${r * 4}% 油價`,
  },
]);

export function defaultSkillRanks(): SkillRanks {
  return {
    longDistance: 0,
    highValue: 0,
    fragile: 0,
    urgent: 0,
    ecoDriving: 0,
  };
}

export function clampSkillRank(rank: number): number {
  if (!Number.isFinite(rank)) return 0;
  return Math.max(0, Math.min(MAX_SKILL_RANK, Math.floor(rank)));
}

/** Multiplier for diesel consumption based on Eco-Driving skill (1.0 -> 0.70 at rank 5). */
export function ecoFuelConsumptionMultiplier(skills: SkillRanks): number {
  const r = clampSkillRank(skills.ecoDriving);
  return Math.max(0.65, 1 - r * 0.06);
}

/** Diesel price per litre in NT$ discounted by Eco-Driving skill (NT$30/L -> NT$24/L at rank 5). */
export function ecoFuelPriceNTperLitre(skills: SkillRanks): number {
  const r = clampSkillRank(skills.ecoDriving);
  return Math.max(18, Math.round(SIM_CONFIG.fuelPriceNTperLitre * (1 - r * 0.04) * 10) / 10);
}

/** Multiplier for cargo damage taken on impact (Fragile skill reduces damage up to -60%). */
export function fragileDamageMultiplier(skills: SkillRanks, modifiers: readonly CargoModifier[]): number {
  const r = clampSkillRank(skills.fragile);
  const base = modifiers.includes("fragile") ? 1.15 : 1.0;
  return Math.max(0.35, base * (1 - r * 0.12));
}

/** Urgent deadline extension multiplier (+10% per Urgent skill rank). */
export function urgentDeadlineMultiplier(skills: SkillRanks): number {
  const r = clampSkillRank(skills.urgent);
  return 1 + r * 0.10;
}

/**
 * Total skill payout bonus fraction (e.g., 0.18 = +18%) for a given contract.
 */
export function computeSkillBonusRate(
  skills: SkillRanks,
  distanceKmShown: number,
  modifiers: readonly CargoModifier[],
): number {
  let rate = 0;
  if (distanceKmShown >= 10) {
    rate += clampSkillRank(skills.longDistance) * 0.06;
  }
  if (modifiers.includes("highValue")) {
    rate += clampSkillRank(skills.highValue) * 0.08;
  }
  if (modifiers.includes("fragile")) {
    rate += clampSkillRank(skills.fragile) * 0.07;
  }
  if (modifiers.includes("urgent")) {
    rate += clampSkillRank(skills.urgent) * 0.08;
  }
  return rate;
}

export const MODIFIER_LABELS: Readonly<Record<CargoModifier, { zh: string; en: string; color: string; payRate: number }>> =
  Object.freeze({
    coldChain: { zh: "冷鏈", en: "Cold-Chain", color: "#2da6d8", payRate: 0.10 },
    fragile: { zh: "易碎", en: "Fragile", color: "#e5893a", payRate: 0.14 },
    urgent: { zh: "急件", en: "Urgent", color: "#e84c3d", payRate: 0.16 },
    heavy: { zh: "重載", en: "Heavy", color: "#9c6fe4", payRate: 0.12 },
    highValue: { zh: "高價值", en: "High-Value", color: "#e0b532", payRate: 0.18 },
    oversize: { zh: "超限大件", en: "Oversize", color: "#d94f70", payRate: 0.22 },
  });

/** Required driver level implied by cargo modifiers (mirrors Phase-6 cargo-class table). */
export function requiredLevelForModifierList(modifiers: readonly CargoModifier[]): number {
  if ((modifiers as readonly string[]).includes("oversize")) return 6;
  if (modifiers.includes("coldChain")) return 3;
  if (modifiers.includes("fragile") || modifiers.includes("heavy")) return 2;
  return 1;
}

export interface ContractPayInput {
  distanceKmShown: number;
  cargoMassTonnes: number;
  mode: JobMode;
  modifiers: readonly CargoModifier[];
  skills?: SkillRanks;
  /** Number of legs (multi-leg contracts earn a per-leg routing bonus). Default 1. */
  legCount?: number;
  /** Minimum driver level required by the cargo class (drives B_level). Derived from modifiers if omitted. */
  requiredLevel?: number;
}

export interface ContractPayEstimate {
  /** Base contract pay before skill & docking bonuses (uncapped ETS2 multiplicative formula). */
  basePayNT: number;
  /** Additional NT$ from driver skills. */
  skillBonusNT: number;
  /** Displayed estimated contract payout (basePayNT + skillBonusNT). */
  estimatedPayNT: number;
  /** Estimated NT$ per displayed km. */
  payPerKmNT: number;
  /** Base delivery XP (excluding optional reverse-docking bonus). */
  baseXp: number;
}

/**
 * ETS2-style multiplicative contract payout model (Phase 7 — NT$ 38,000 cap removed):
 *   Pay = (Base + km * Rate) * M_market * (1 + B_legs + B_urgent + B_fragile + B_level)
 *
 *  - Base = NT$ 6,000 dispatch fee, Rate = NT$ 320 per displayed km
 *  - M_market: Freight Market 1.15× / Quick Job 0.85×
 *  - B_legs: +20% per extra leg (2 legs +20%, 3 legs +40%, 4 legs +60%)
 *  - B_urgent: +22% urgent/express; B_fragile: +15% fragile
 *  - B_level: cargo-class tier bonus (+12% Lv.2 fragile/heavy, +24% Lv.3 cold-chain, +60% Lv.6 oversize)
 *  - Mass adds a small sublinear payload adjustment inside the base line so a short 1-leg
 *    haul never out-earns a long 4-leg urgent contract.
 */
export function computeContractPay(input: ContractPayInput): ContractPayEstimate {
  const distKm = Math.max(4, input.distanceKmShown);
  const massT = Math.max(8, input.cargoMassTonnes);
  const legs = Math.max(1, Math.min(6, Math.floor(input.legCount ?? 1)));
  const base = 6000 + distKm * 320 + massT * 35;
  const modeMult = input.mode === "freight" ? 1.15 : 0.85;

  const bLegs = (legs - 1) * 0.28;
  const bUrgent = input.modifiers.includes("urgent") ? 0.22 : 0;
  const bFragile = input.modifiers.includes("fragile") ? 0.15 : 0;
  const derivedLevel = requiredLevelForModifierList(input.modifiers);
  const lvl = Math.max(derivedLevel, Math.floor(input.requiredLevel ?? derivedLevel));
  const bLevel = Math.max(0, lvl - 1) * 0.12;

  const baseUnclamped = base * modeMult * (1 + bLegs + bUrgent + bFragile + bLevel);
  const basePayNT = Math.round(Math.max(8000, baseUnclamped) / 50) * 50;

  const skillRate = input.skills ? computeSkillBonusRate(input.skills, distKm, input.modifiers) : 0;
  const skillBonusNT = Math.round((basePayNT * skillRate) / 50) * 50;
  const estimatedPayNT = basePayNT + skillBonusNT;
  const payPerKmNT = Math.round(estimatedPayNT / Math.max(1, distKm));

  const modXp = input.modifiers.length * 18;
  const modeXp = input.mode === "freight" ? 25 : 0;
  const baseXp = Math.round(45 + distKm * 4.2 + massT * 1.4 + modXp + modeXp);

  return { basePayNT, skillBonusNT, estimatedPayNT, payPerKmNT, baseXp };
}

// ---------------------------------------------------------------------------
// Driver XP & Level Curve
// ---------------------------------------------------------------------------

/** XP needed to advance from `level` to `level + 1` (Level 1 -> 2 = 350 XP). */
export function xpRequiredForLevel(level: number): number {
  const lv = Math.max(1, Math.floor(level));
  return 350 + (lv - 1) * 200;
}

/** Total cumulative XP needed to reach `level`. */
export function totalXpForLevel(level: number): number {
  const lv = Math.max(1, Math.floor(level));
  let sum = 0;
  for (let i = 1; i < lv; i++) sum += xpRequiredForLevel(i);
  return sum;
}

export interface XpProgress {
  xp: number;
  level: number;
  skillPoints: number;
  levelsGained: number;
  xpInLevel: number;
  xpForNextLevel: number;
  progressPct: number;
}

export function getXpProgress(totalXp: number, currentSkillPoints = 0): XpProgress {
  const xp = Math.max(0, Math.round(totalXp));
  let level = 1;
  let remaining = xp;
  while (remaining >= xpRequiredForLevel(level)) {
    remaining -= xpRequiredForLevel(level);
    level++;
    if (level >= 99) break;
  }
  const need = xpRequiredForLevel(level);
  return {
    xp,
    level,
    skillPoints: Math.max(0, Math.floor(currentSkillPoints)),
    levelsGained: 0,
    xpInLevel: remaining,
    xpForNextLevel: need,
    progressPct: Math.min(100, Math.round((remaining / need) * 1000) / 10),
  };
}

export function applyXpAward(
  currentXp: number,
  currentLevel: number,
  currentSkillPoints: number,
  earnedXp: number,
): XpProgress {
  const prevLevel = Math.max(1, Math.floor(currentLevel));
  const nextXp = Math.max(0, Math.round(currentXp + Math.max(0, earnedXp)));
  const prog = getXpProgress(nextXp, currentSkillPoints);
  const gained = Math.max(0, prog.level - prevLevel);
  return {
    ...prog,
    skillPoints: Math.max(0, Math.floor(currentSkillPoints) + gained),
    levelsGained: gained,
  };
}

// ---------------------------------------------------------------------------
// Delivery Settlement (ETS2 Itemized Pay + XP + Docking Bonus)
// ---------------------------------------------------------------------------

export interface DeliverySettlementInput {
  basePayNT: number;
  skillBonusNT: number;
  baseXp: number;
  mode: JobMode;
  modifiers: readonly CargoModifier[];
  dockingTier: DockingTier;
  perfectDock: boolean;
  elapsedSec: number;
  parTimeSec: number;
  /** If Urgent modifier is present, deadline in seconds (null if non-urgent). */
  urgentDeadlineSec: number | null;
  cargoDamagePct: number;
  fatiguePct: number;
  finesNT: number;
  /** Quick Jobs reimburse fuel/repair spent during the trip. */
  quickJobReimbursedNT?: number;
  /** Phase-6: general (all-modes) delivery deadline in seconds; null = no deadline. */
  deadlineSec?: number | null;
  /** Phase-6: express leg — beating the deadline pays a bonus. */
  express?: boolean;
  /** Phase-6: cargo-damage claim (NT$) deducted on top of the %-of-pay penalty. */
  damageClaimNT?: number;
}

export interface DeliverySettlement {
  basePayNT: number;
  skillBonusNT: number;
  dockingBonusNT: number;
  onTimeBonusNT: number;
  urgentLatePenaltyNT: number;
  reimbursedNT: number;
  grossPayNT: number;
  cargoPenaltyNT: number;
  fatiguePenaltyNT: number;
  finesNT: number;
  /** Phase-6 lines (0 unless the phase-6 inputs above are supplied). */
  expressBonusNT: number;
  deadlineLatePenaltyNT: number;
  damageClaimNT: number;
  netPayNT: number;
  baseXp: number;
  dockingXp: number;
  perfectDockXp: number;
  cleanHaulXp: number;
  totalXp: number;
  dockingLabelZh: string;
}

export function computeDeliverySettlement(inp: DeliverySettlementInput): DeliverySettlement {
  const dockingBonusNT = inp.dockingTier === "skilled_reverse"
    ? Math.round((inp.basePayNT * 0.25) / 50) * 50
    : 0;
  const dockingXp = inp.dockingTier === "skilled_reverse"
    ? 90
    : inp.dockingTier === "easy_pull"
      ? 25
      : 0;
  const perfectDockXp = inp.dockingTier === "skilled_reverse" && inp.perfectDock ? 30 : 0;

  // Urgent deadline: late delivery trims bonus cleanly rather than failing the job outright
  const isUrgent = inp.modifiers.includes("urgent") && inp.urgentDeadlineSec !== null;
  const isLate = isUrgent && inp.elapsedSec > inp.urgentDeadlineSec!;
  const onTimeBonusNT = !isLate && inp.elapsedSec < inp.parTimeSec ? 600 : 0;
  const urgentLatePenaltyNT = isLate
    ? Math.min(Math.round(inp.basePayNT * 0.14), Math.round((inp.elapsedSec - inp.urgentDeadlineSec!) * 12))
    : 0;

  const reimbursedNT = inp.mode === "quick" ? Math.max(0, Math.round(inp.quickJobReimbursedNT ?? 0)) : 0;

  // Phase-6: express bonus / general deadline late penalty (legacy calls omit
  // these inputs, so both stay 0 and old NET invariants hold exactly).
  const deadlineSec = inp.deadlineSec ?? null;
  const expressBonusNT = inp.express && deadlineSec !== null && inp.elapsedSec <= deadlineSec
    ? Math.round((inp.basePayNT * 0.12) / 50) * 50
    : 0;
  const deadlineLatePenaltyNT = deadlineSec !== null && inp.elapsedSec > deadlineSec
    ? Math.min(Math.round(inp.basePayNT * 0.2), Math.round((inp.elapsedSec - deadlineSec) * 15))
    : 0;
  const damageClaimNT = Math.max(0, Math.round(inp.damageClaimNT ?? 0));

  // Keep grossPayNT exact sum of credited pay lines so itemised NET matches legacy invariants:
  // NET = max(0, gross - cargoPenalty - fatiguePenalty - fines - damageClaim)
  const grossPayNT = Math.max(
    0,
    Math.round(inp.basePayNT + inp.skillBonusNT + dockingBonusNT + onTimeBonusNT + reimbursedNT + expressBonusNT - urgentLatePenaltyNT - deadlineLatePenaltyNT),
  );
  const cargoPen = cargoPenaltyNT(grossPayNT, inp.cargoDamagePct);
  const fatiguePen = fatiguePenaltyNT(grossPayNT, inp.fatiguePct);
  const fines = Math.max(0, Math.round(inp.finesNT));
  const netPayNT = Math.max(0, grossPayNT - cargoPen - fatiguePen - fines - damageClaimNT);

  const cleanHaulXp = inp.cargoDamagePct < 0.5 && fines === 0 ? 35 : 0;
  const totalXp = Math.max(10, Math.round(inp.baseXp + dockingXp + perfectDockXp + cleanHaulXp));

  const dockingLabelZh = inp.dockingTier === "skilled_reverse"
    ? (inp.perfectDock ? "專業倒車入庫（完美入庫 ≤4°）" : "專業倒車入庫 Skilled Reverse")
    : inp.dockingTier === "easy_pull"
      ? "簡易前進停靠 Easy Pull-Through"
      : "自動停靠 Auto-Park";

  return {
    basePayNT: inp.basePayNT,
    skillBonusNT: inp.skillBonusNT,
    dockingBonusNT,
    onTimeBonusNT,
    urgentLatePenaltyNT,
    reimbursedNT,
    grossPayNT,
    cargoPenaltyNT: cargoPen,
    fatiguePenaltyNT: fatiguePen,
    finesNT: fines,
    expressBonusNT,
    deadlineLatePenaltyNT,
    damageClaimNT,
    netPayNT,
    baseXp: inp.baseXp,
    dockingXp,
    perfectDockXp,
    cleanHaulXp,
    totalXp,
    dockingLabelZh,
  };
}

// ---------------------------------------------------------------------------
// Road Exploration Tracker (Explored-Road % across 30.0 km RoadGraph)
// ---------------------------------------------------------------------------

export interface RoadEdgeLengthLike {
  readonly id: string;
  readonly length: number;
}

export interface RoadExplorationStats {
  exploredEdgeCount: number;
  totalEdgeCount: number;
  exploredMeters: number;
  totalMeters: number;
  exploredKm: number;
  totalKm: number;
  exploredPercent: number;
}

export function computeRoadExploration(
  exploredEdgeIds: ReadonlySet<string> | readonly string[],
  edges: readonly RoadEdgeLengthLike[],
): RoadExplorationStats {
  const visited = exploredEdgeIds instanceof Set ? exploredEdgeIds : new Set(exploredEdgeIds);
  let totalMeters = 0;
  let exploredMeters = 0;
  let exploredEdgeCount = 0;
  for (const e of edges) {
    totalMeters += e.length;
    if (visited.has(e.id)) {
      exploredMeters += e.length;
      exploredEdgeCount++;
    }
  }
  const exploredPercent = totalMeters > 0
    ? Math.min(100, Math.round((exploredMeters / totalMeters) * 1000) / 10)
    : 0;
  return {
    exploredEdgeCount,
    totalEdgeCount: edges.length,
    exploredMeters: Math.round(exploredMeters),
    totalMeters: Math.round(totalMeters),
    exploredKm: +(exploredMeters / 1000).toFixed(2),
    totalKm: +(totalMeters / 1000).toFixed(2),
    exploredPercent,
  };
}
