/**
 * Phase-6 Career Depth: level-gated cargo classes, multi-leg contracts,
 * delivery deadlines & express bonuses, cargo-damage claims, per-station
 * fuel prices, bank/loans + monthly costs, whole-truck purchases with
 * trade-in, hire-a-driver stub, and achievements.
 *
 * Pure TypeScript (zero DOM/Babylon) so unit tests exercise the exact
 * formulas the running game uses.
 */

import type { CargoModifier } from "./economy";
import {
  makeDriverSpecialties,
  type DriverSpecialtyId,
  type DriverSpecialtyRanks,
} from "./driverSpecialties";

// ---------------------------------------------------------------------------
// Cargo classes & driver-level unlocks
// ---------------------------------------------------------------------------

export type CargoClassId = "standard" | "fragile" | "coldChain" | "heavy" | "oversize";

export interface CargoClassDef {
  readonly id: CargoClassId;
  readonly nameZh: string;
  readonly nameEn: string;
  /** Minimum driver level required to accept cargo of this class. */
  readonly requiredLevel: number;
}

export const CARGO_CLASS_LEVELS: Readonly<Record<CargoClassId, CargoClassDef>> = Object.freeze({
  standard: { id: "standard", nameZh: "一般貨物", nameEn: "Standard", requiredLevel: 1 },
  fragile: { id: "fragile", nameZh: "易碎品", nameEn: "Fragile", requiredLevel: 2 },
  coldChain: { id: "coldChain", nameZh: "冷鏈", nameEn: "Cold-Chain", requiredLevel: 3 },
  heavy: { id: "heavy", nameZh: "重載", nameEn: "Heavy", requiredLevel: 2 },
  oversize: { id: "oversize", nameZh: "超限大件", nameEn: "Oversize", requiredLevel: 6 },
});

/** Cargo classes implied by a modifier list (oversize checked first, then heavy...). */
export function cargoClassesForModifiers(modifiers: readonly CargoModifier[]): CargoClassId[] {
  const out = new Set<CargoClassId>(["standard"]);
  if (modifiers.includes("fragile")) out.add("fragile");
  if (modifiers.includes("coldChain")) out.add("coldChain");
  if (modifiers.includes("heavy")) out.add("heavy");
  if ((modifiers as readonly string[]).includes("oversize")) out.add("oversize");
  return [...out];
}

/** Minimum driver level needed to take cargo with these modifiers. */
export function requiredLevelForModifiers(modifiers: readonly CargoModifier[]): number {
  let lvl = 1;
  for (const c of cargoClassesForModifiers(modifiers)) {
    lvl = Math.max(lvl, CARGO_CLASS_LEVELS[c].requiredLevel);
  }
  return lvl;
}

export function isCargoUnlocked(modifiers: readonly CargoModifier[], driverLevel: number): boolean {
  return Math.max(1, Math.floor(driverLevel)) >= requiredLevelForModifiers(modifiers);
}

// ---------------------------------------------------------------------------
// Deadlines, express bonuses, late penalties, cargo-damage claims
// ---------------------------------------------------------------------------

/** Comfortable baseline pace (m/s) used for par-time and deadline maths. */
export const PAR_PACE_MPS = 10.5;

/** Par time in seconds for a leg of `distanceM` metres. */
export function parTimeSec(distanceM: number): number {
  return Math.max(45, distanceM / PAR_PACE_MPS);
}

/**
 * Delivery deadline (seconds) for a leg.
 * Normal contracts: par × 1.8. Urgent/express: par × 1.25 (tight).
 */
export function deadlineSecFor(distanceM: number, express: boolean): number {
  const par = parTimeSec(distanceM);
  return Math.round(par * (express ? 1.25 : 1.8));
}

/** Express/on-time bonus: 12% of base pay when an express leg beats its deadline. */
export function expressBonusNT(basePayNT: number, express: boolean, elapsedSec: number, deadlineSec: number | null): number {
  if (!express || deadlineSec === null) return 0;
  if (elapsedSec > deadlineSec) return 0;
  return Math.round((Math.max(0, basePayNT) * 0.12) / 50) * 50;
}

/** Late penalty: NT$15 per second late, capped at 20% of base pay. */
export function latePenaltyNT(basePayNT: number, elapsedSec: number, deadlineSec: number | null): number {
  if (deadlineSec === null || elapsedSec <= deadlineSec) return 0;
  const lateSec = elapsedSec - deadlineSec;
  return Math.min(Math.round(Math.max(0, basePayNT) * 0.2), Math.round(lateSec * 15));
}

/** Declared cargo value used for damage claims (2.2× base pay, scaled by modifiers). */
export function cargoValueNT(basePayNT: number, modifiers: readonly CargoModifier[]): number {
  let mult = 2.2;
  if (modifiers.includes("highValue")) mult += 0.9;
  if (modifiers.includes("fragile")) mult += 0.4;
  if ((modifiers as readonly string[]).includes("oversize")) mult += 0.8;
  return Math.round(Math.max(0, basePayNT) * mult);
}

/**
 * Cargo-damage claim: declared value × damage%, ×1.3 for fragile/oversize,
 * capped at 60% of declared value. This is in ADDITION to the legacy %-of-pay
 * cargo penalty (insurer/cargo-owner claim against the carrier).
 */
export function cargoDamageClaimNT(
  basePayNT: number,
  modifiers: readonly CargoModifier[],
  cargoDamagePct: number,
): number {
  const value = cargoValueNT(basePayNT, modifiers);
  const pct = Math.max(0, Math.min(100, cargoDamagePct));
  const sensitive = modifiers.includes("fragile") || (modifiers as readonly string[]).includes("oversize");
  const raw = value * (pct / 100) * (sensitive ? 1.3 : 1.0);
  return Math.round(Math.min(value * 0.6, raw));
}

// ---------------------------------------------------------------------------
// Multi-leg contracts (2–4 legs through several depots)
// ---------------------------------------------------------------------------

export interface DepotLike {
  readonly id: string;
  readonly nameZh: string;
  readonly nameEn: string;
  /** Optional corridor hint (`台9線` / `台11線`); the real East Taiwan depots also resolve via id table. */
  readonly corridor?: string;
}

/** North→south depot ordering along each East Taiwan corridor (Phase 7 monotonic routing). */
export const CORRIDOR_DEPOT_ORDER: Readonly<Record<"east" | "west", readonly string[]>> = Object.freeze({
  east: Object.freeze(["hualien", "fengbin", "chenggong", "taitung"]),
  west: Object.freeze(["fenglin", "guangfu", "yuli", "chishang"]),
});

/** Legal single Coastal Mountain Range crossings (台11甲 光豐公路 / 台30線 玉長公路). */
export const CORRIDOR_CROSSING_PAIRS: readonly (readonly [string, string])[] = Object.freeze([
  Object.freeze(["guangfu", "fengbin"] as const),
  Object.freeze(["yuli", "chenggong"] as const),
]);

function corridorOfDepotId(id: string): { corridor: "east" | "west"; index: number } | null {
  for (const c of ["east", "west"] as const) {
    const i = CORRIDOR_DEPOT_ORDER[c].indexOf(id);
    if (i >= 0) return { corridor: c, index: i };
  }
  return null;
}

export interface ContractLegSpec {
  readonly fromId: string;
  readonly toId: string;
  readonly distanceM: number;
  readonly express: boolean;
  readonly deadlineSec: number;
}

function makeRng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) | 0;
    return (s >>> 0) / 4294967296;
  };
}

/**
 * Build a multi-leg route: `legCount` (clamped 2–4) consecutive legs through
 * distinct neighbouring depots. A leg whose route distance is < 1000 m is
 * skipped/retried; returns [] if no valid chain exists.
 */
export function generateMultiLegRoute(opts: {
  depots: readonly DepotLike[];
  getRouteDistanceM: (fromId: string, toId: string) => number;
  seed?: number;
  legCount?: number;
  startDepotId?: string;
  express?: boolean;
}): ContractLegSpec[] {
  const { depots, getRouteDistanceM } = opts;
  if (depots.length < 3) return [];
  const legCount = Math.max(2, Math.min(4, Math.floor(opts.legCount ?? 3)));
  const rand = makeRng(opts.seed ?? 777);
  const start = opts.startDepotId
    ? depots.find((d) => d.id === opts.startDepotId) ?? depots[0]
    : depots[Math.floor(rand() * depots.length)];

  // ---- Phase 7: monotonic corridor routing for the real East Taiwan depot set ----
  // Multi-leg contracts along 台9線 / 台11線 must visit stops in sorted north→south
  // (or south→north) order and may cross the Coastal Mountain Range at most once,
  // only via a legal 台11甲 / 台30線 crossing pair (no zig-zag bouncing across the range).
  const depotById = new Map(depots.map((d) => [d.id, d]));
  const startPos = corridorOfDepotId(start.id);
  const allKnown = depots.every((d) => corridorOfDepotId(d.id) !== null);
  if (startPos && allKnown) {
    const tryCorridor = (dir: 1 | -1, allowCross: boolean): ContractLegSpec[] => {
      const legs: ContractLegSpec[] = [];
      const visited = new Set<string>([start.id]);
      let curCorridor: "east" | "west" = startPos.corridor;
      let curIdx = startPos.index;
      let current = start;
      let crossed = false;
      const addLeg = (to: DepotLike): boolean => {
        const dist = getRouteDistanceM(current.id, to.id);
        if (dist < 1000) return false;
        legs.push({
          fromId: current.id,
          toId: to.id,
          distanceM: Math.round(dist),
          express: !!opts.express,
          deadlineSec: deadlineSecFor(dist, !!opts.express),
        });
        visited.add(to.id);
        current = to;
        return true;
      };
      while (legs.length < legCount) {
        const order = CORRIDOR_DEPOT_ORDER[curCorridor];
        // Collect same-corridor stops further along in the travel direction (sorted monotonic).
        const same: { depot: DepotLike; idx: number }[] = [];
        for (let i = curIdx + dir; i >= 0 && i < order.length; i += dir) {
          const d = depotById.get(order[i]);
          if (d && !visited.has(d.id)) same.push({ depot: d, idx: i });
        }
        // Optionally cross the Coastal Mountain Range once at a legal crossing depot.
        let crossing: { depot: DepotLike; corridor: "east" | "west"; idx: number } | null = null;
        if (allowCross && !crossed) {
          for (const [a, b] of CORRIDOR_CROSSING_PAIRS) {
            const partnerId = current.id === a ? b : current.id === b ? a : null;
            if (!partnerId) continue;
            const p = corridorOfDepotId(partnerId);
            const pDep = depotById.get(partnerId);
            if (!p || !pDep || visited.has(partnerId)) continue;
            // Cross only when it continues the same general north/south direction
            // (or when no same-corridor stop remains ahead).
            if (dir === 1 && p.index < curIdx) continue;
            if (dir === -1 && p.index > curIdx) continue;
            crossing = { depot: pDep, corridor: p.corridor, idx: p.index };
            if (same.length === 0) break;
          }
        }
        // Prefer same-corridor stop (sorted); use the single legal crossing when the
        // remaining same-corridor stops cannot satisfy the requested leg count, or when
        // the current corridor runs out ahead. This still crosses at most once and keeps
        // stop order strictly monotonic (no zig-zags).
        const needCrossForLength = crossing !== null && (legs.length + same.length < legCount);
        // Phase 11: when a crossing would exactly complete the tour, alternate between
        // continuing one more same-corridor stop (e.g. 台9 玉里→光復 then cross via 台11甲 光豐公路)
        // and crossing immediately (e.g. 台9 玉里→台30 玉長公路→台11 成功). This guarantees the
        // Job Board actually exercises BOTH transverse corridors (台30 & 台11甲).
        const canCrossNow = crossing !== null && legs.length + same.length <= legCount;
        const preferCross = canCrossNow && (((opts.seed ?? 0) + legs.length) & 1) === 1;
        if (same.length > 0 && !needCrossForLength && !preferCross) {
          const pick = same[0];
          if (!addLeg(pick.depot)) break;
          curIdx = pick.idx;
        } else if (crossing) {
          if (!addLeg(crossing.depot)) break;
          crossed = true;
          curCorridor = crossing.corridor;
          curIdx = crossing.idx;
        } else if (same.length > 0) {
          const pick = same[0];
          if (!addLeg(pick.depot)) break;
          curIdx = pick.idx;
        } else {
          break;
        }
      }
      return legs;
    };

    // Try both directions and pick the longest valid monotonic chain (prefer southbound
    // on ties, matching the real 花蓮→臺東 freight flow). Short-circuit as soon as a
    // full-length chain is found to keep market generation fast.
    const south = tryCorridor(1, true);
    if (south.length >= legCount) return south;
    const north = tryCorridor(-1, true);
    const chosen = south.length >= north.length ? south : north;
    if (chosen.length >= 2) return chosen;
    // Fall back to a shorter crossing-free monotonic route if crossings were the only option.
    const southNoCross = tryCorridor(1, false);
    if (southNoCross.length >= legCount) return southNoCross;
    const northNoCross = tryCorridor(-1, false);
    const bestNoCross = southNoCross.length >= northNoCross.length ? southNoCross : northNoCross;
    if (bestNoCross.length >= 2) return bestNoCross;
  }

  // ---- Legacy random fallback for synthetic/unknown depot sets (unit tests) ----
  const legs: ContractLegSpec[] = [];
  const visited = new Set<string>([start.id]);
  let current = start;
  for (let i = 0; i < legCount; i++) {
    const candidates = depots.filter((d) => !visited.has(d.id));
    if (candidates.length === 0) break;
    let picked: (typeof candidates)[number] | null = null;
    let dist = 0;
    for (let attempt = 0; attempt < 10 && !picked; attempt++) {
      const cand = candidates[Math.floor(rand() * candidates.length)];
      const d = getRouteDistanceM(current.id, cand.id);
      if (d >= 1000) { picked = cand; dist = d; }
    }
    if (!picked) break;
    legs.push({
      fromId: current.id,
      toId: picked.id,
      distanceM: Math.round(dist),
      express: !!opts.express,
      deadlineSec: deadlineSecFor(dist, !!opts.express),
    });
    visited.add(picked.id);
    current = picked;
  }
  return legs.length >= 2 ? legs : [];
}

// ---------------------------------------------------------------------------
// Per-station fuel pricing
// ---------------------------------------------------------------------------

/** Deterministic ±12% price variation per station id (NT$/L, base NT$30). */
export function stationFuelPriceNTperLitre(stationId: string, baseNTperLitre = 30): number {
  let h = 2166136261;
  for (let i = 0; i < stationId.length; i++) {
    h ^= stationId.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const frac = ((h >>> 0) % 1000) / 1000; // 0..0.999
  const mult = 0.88 + frac * 0.24; // 0.88..1.12
  return Math.round(baseNTperLitre * mult * 10) / 10;
}

// ---------------------------------------------------------------------------
// Bank: loans and monthly costs
// ---------------------------------------------------------------------------

export interface BankState {
  loanPrincipalNT: number;
  /** Whole in-game months elapsed (30 driving-days each). */
  monthsElapsed: number;
  totalInterestPaidNT: number;
}

export function defaultBankState(): BankState {
  return { loanPrincipalNT: 0, monthsElapsed: 0, totalInterestPaidNT: 0 };
}

export const LOAN_MAX_NT = 2_000_000;
export const LOAN_MONTHLY_RATE = 0.015; // 1.5%/month

export function takeLoan(bank: BankState, amountNT: number): { ok: boolean; creditedNT: number; reason?: string } {
  const amt = Math.max(0, Math.round(amountNT));
  if (amt <= 0) return { ok: false, creditedNT: 0, reason: "invalid_amount" };
  const room = LOAN_MAX_NT - bank.loanPrincipalNT;
  if (room <= 0) return { ok: false, creditedNT: 0, reason: "credit_limit" };
  const credited = Math.min(room, amt);
  bank.loanPrincipalNT += credited;
  return { ok: true, creditedNT: credited };
}

export function repayLoan(bank: BankState, moneyNT: number, amountNT?: number): { paidNT: number; moneyAfterNT: number } {
  const want = amountNT === undefined ? bank.loanPrincipalNT : Math.max(0, Math.round(amountNT));
  const paid = Math.max(0, Math.min(bank.loanPrincipalNT, Math.floor(moneyNT), want));
  bank.loanPrincipalNT -= paid;
  return { paidNT: paid, moneyAfterNT: Math.round(moneyNT) - paid };
}

export function monthlyLoanInterestNT(principalNT: number): number {
  return Math.round(Math.max(0, principalNT) * LOAN_MONTHLY_RATE);
}

export interface MonthlyCostLines {
  insuranceNT: number;
  depotFeesNT: number;
  loanInterestNT: number;
  driverWagesNT: number;
  totalNT: number;
}

/** Monthly fixed costs: NT$4,500 insurance per owned truck, NT$3,000 per owned garage/depot. */
export function computeMonthlyCosts(input: {
  ownedTrucks: number;
  ownedGarages: number;
  loanPrincipalNT: number;
  driverWagesNT?: number;
}): MonthlyCostLines {
  const insuranceNT = Math.max(1, Math.floor(input.ownedTrucks)) * 4500;
  const depotFeesNT = Math.max(0, Math.floor(input.ownedGarages)) * 3000;
  const loanInterestNT = monthlyLoanInterestNT(input.loanPrincipalNT);
  const driverWagesNT = Math.max(0, Math.round(input.driverWagesNT ?? 0));
  return {
    insuranceNT, depotFeesNT, loanInterestNT, driverWagesNT,
    totalNT: insuranceNT + depotFeesNT + loanInterestNT + driverWagesNT,
  };
}

// ---------------------------------------------------------------------------
// Whole-truck models (fictional Taiwan COE tractors) + trade-in
// ---------------------------------------------------------------------------

export type TruckModelId = "formosa_460" | "valley_runner_380" | "alishan_540" | "pacific_king_620";

export interface TruckModelSpec {
  readonly id: TruckModelId;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly priceNT: number;
  readonly hp: number;
  readonly torqueNm: number;
  readonly fuelMult: number;
  readonly torqueScale: number; // vs the 460 hp / 2250 Nm baseline
  readonly descZh: string;
}

export const TRUCK_MODELS: readonly TruckModelSpec[] = Object.freeze([
  {
    id: "formosa_460", nameZh: "福爾摩沙 460", nameEn: "Formosa 460 COE",
    priceNT: 1_850_000, hp: 460, torqueNm: 2250, fuelMult: 1.0, torqueScale: 1.0,
    descZh: "花東標準主力，均衡耐用（車隊起始車型）",
  },
  {
    id: "valley_runner_380", nameZh: "縱谷跑者 380", nameEn: "Valley Runner 380 Eco",
    priceNT: 1_420_000, hp: 380, torqueNm: 1900, fuelMult: 0.88, torqueScale: 1900 / 2250,
    descZh: "省油 12%，適合平路冷鏈與輕載聯運",
  },
  {
    id: "alishan_540", nameZh: "阿里山 540", nameEn: "Alishan 540 High-Torque",
    priceNT: 2_480_000, hp: 540, torqueNm: 2650, fuelMult: 1.06, torqueScale: 2650 / 2250,
    descZh: "山道高扭力，光豐/玉長重載爬坡顯著提速",
  },
  {
    id: "pacific_king_620", nameZh: "太平洋王 620", nameEn: "Pacific King 620 V8",
    priceNT: 3_360_000, hp: 620, torqueNm: 3050, fuelMult: 1.14, torqueScale: 3050 / 2250,
    descZh: "旗艦 V8 重載專用，35t 水泥鋼構無壓力",
  },
]);

export function getTruckModel(id: TruckModelId): TruckModelSpec {
  return TRUCK_MODELS.find((t) => t.id === id) ?? TRUCK_MODELS[0];
}

/** Trade-in value of a model: 65% of list, minus 1.5% per 10 lifetime deliveries (min 35%). */
export function tradeInValueNT(modelId: TruckModelId, lifetimeDeliveries = 0): number {
  const price = getTruckModel(modelId).priceNT;
  const ageFactor = Math.max(0.35, 0.65 - Math.max(0, lifetimeDeliveries) * 0.0015);
  return Math.round(price * ageFactor);
}

export interface TruckPurchaseResult {
  ok: boolean;
  reason?: "insufficient_funds" | "invalid_model" | "already_owned";
  costNT: number;        // net cash spent after trade-in credit
  tradeInNT: number;
  moneyAfterNT: number;
  modelId: TruckModelId;
}

/**
 * Buy a truck model: current truck is traded in (credited), difference paid
 * from `moneyNT`. Owned list gains the new model; it becomes current.
 */
export function buyTruckModel(
  owned: TruckModelId[],
  current: TruckModelId,
  moneyNT: number,
  target: TruckModelId,
  lifetimeDeliveries = 0,
): TruckPurchaseResult {
  const spec = TRUCK_MODELS.find((t) => t.id === target);
  if (!spec) return { ok: false, reason: "invalid_model", costNT: 0, tradeInNT: 0, moneyAfterNT: moneyNT, modelId: current };
  if (owned.includes(target)) {
    return { ok: false, reason: "already_owned", costNT: 0, tradeInNT: 0, moneyAfterNT: moneyNT, modelId: current };
  }
  const tradeInNT = tradeInValueNT(current, lifetimeDeliveries);
  const costNT = spec.priceNT - tradeInNT;
  if (moneyNT < costNT) {
    return { ok: false, reason: "insufficient_funds", costNT, tradeInNT, moneyAfterNT: moneyNT, modelId: current };
  }
  owned.push(target);
  return { ok: true, costNT, tradeInNT, moneyAfterNT: moneyNT - costNT, modelId: target };
}

// ---------------------------------------------------------------------------
// Hire-a-driver (stub: deterministic monthly income vs wages)
// ---------------------------------------------------------------------------

export interface HiredDriver {
  id: string;
  nameZh: string;
  nameEn: string;
  wagePerMonthNT: number;
  skill: number; // 1..5, scales monthly earnings
  active: boolean;
  /** Phase 10: assigned owned regional garage depot (`hualien` | `yuli` | `taitung`). */
  garageId?: string;
  /** Phase 10: 0-based bay slot inside the assigned garage (0..2). */
  slotIndex?: number;
  /** Phase 10: assigned fleet tractor model. */
  truckModel?: TruckModelId;
  /** Phase 14 WP14.3: five trainable specialties (ranks 0..5). */
  specialties?: DriverSpecialtyRanks;
  /** Phase 14 WP14.3: current primary specialty id. */
  primarySpecialty?: DriverSpecialtyId;
}

export const HIRABLE_DRIVERS: readonly HiredDriver[] = Object.freeze([
  { id: "drv_aming", nameZh: "林志明", nameEn: "Lin Chih-Ming", wagePerMonthNT: 42000, skill: 2, active: true, specialties: makeDriverSpecialties("ecoDriving", 2), primarySpecialty: "ecoDriving" },
  { id: "drv_aguang", nameZh: "陳建宏", nameEn: "Chen Chien-Hung", wagePerMonthNT: 58000, skill: 3, active: true, specialties: makeDriverSpecialties("coldChainUrgent", 3), primarySpecialty: "coldChainUrgent" },
  { id: "drv_xiaowen", nameZh: "張家豪", nameEn: "Chang Chia-Hao", wagePerMonthNT: 76000, skill: 4, active: true, specialties: makeDriverSpecialties("heavyOversize", 4), primarySpecialty: "heavyOversize" },
  { id: "drv_laoshi", nameZh: "黃淑芬", nameEn: "Huang Shu-Fen", wagePerMonthNT: 98000, skill: 5, active: true, specialties: makeDriverSpecialties("fragile", 5), primarySpecialty: "fragile" },
  { id: "drv_meiling", nameZh: "林美玲", nameEn: "Lin Mei-Ling", wagePerMonthNT: 52000, skill: 3, active: true, specialties: makeDriverSpecialties("longDistance", 3, { ecoDriving: 1 }), primarySpecialty: "longDistance" },
  { id: "drv_junjie", nameZh: "李俊傑", nameEn: "Li Chun-Chieh", wagePerMonthNT: 70000, skill: 4, active: true, specialties: makeDriverSpecialties("heavyOversize", 3, { coldChainUrgent: 2 }), primarySpecialty: "heavyOversize" },
]);

/** Stub monthly gross earnings for a hired driver (deterministic per driver+month). */
export function hiredDriverMonthlyGrossNT(driver: HiredDriver, monthIndex: number): number {
  const base = 52000 + driver.skill * 9000;
  const h = Math.abs(Math.sin((monthIndex + 1) * (driver.id.length + driver.skill) * 12.9898) * 43758.5453) % 1;
  return Math.round((base * (0.85 + h * 0.35)) / 100) * 100;
}

export function simulateHiredDriversMonth(
  drivers: readonly HiredDriver[],
  monthIndex: number,
): { grossNT: number; wagesNT: number; netNT: number } {
  let grossNT = 0;
  let wagesNT = 0;
  for (const d of drivers) {
    if (!d.active) continue;
    grossNT += hiredDriverMonthlyGrossNT(d, monthIndex);
    wagesNT += d.wagePerMonthNT;
  }
  return { grossNT, wagesNT, netNT: grossNT - wagesNT };
}

// ---------------------------------------------------------------------------
// Achievements
// ---------------------------------------------------------------------------

export interface AchievementStats {
  deliveries: number;
  lifetimeEarningsNT: number;
  moneyNT: number;
  level: number;
  exploredPercent: number;
  cleanDeliveries: number;
  multiLegTripsCompleted: number;
  expressOnTimeDeliveries: number;
  ownedTrucks: number;
  totalDistanceKm: number;
}

export interface AchievementDef {
  readonly id: string;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly descZh: string;
  readonly check: (s: AchievementStats) => boolean;
}

export const ACHIEVEMENTS: readonly AchievementDef[] = Object.freeze([
  { id: "first_delivery", nameZh: "首趟送達", nameEn: "First Delivery", descZh: "完成第一趟貨運", check: (s) => s.deliveries >= 1 },
  { id: "ten_deliveries", nameZh: "老司傅", nameEn: "Seasoned Driver", descZh: "完成 10 趟貨運", check: (s) => s.deliveries >= 10 },
  { id: "fifty_deliveries", nameZh: "花東傳奇", nameEn: "East Taiwan Legend", descZh: "完成 50 趟貨運", check: (s) => s.deliveries >= 50 },
  { id: "clean_streak", nameZh: "零貨損達人", nameEn: "Clean Haul", descZh: "累計 5 趟無貨損、無罰單送達", check: (s) => s.cleanDeliveries >= 5 },
  { id: "level_5", nameZh: "資深駕駛", nameEn: "Senior Driver", descZh: "駕駛等級達 5", check: (s) => s.level >= 5 },
  { id: "level_10", nameZh: "大車隊長", nameEn: "Fleet Captain", descZh: "駕駛等級達 10", check: (s) => s.level >= 10 },
  { id: "millionaire", nameZh: "百萬富翁", nameEn: "Millionaire", descZh: "帳戶餘額達 NT$ 100 萬", check: (s) => s.moneyNT >= 1_000_000 },
  { id: "earnings_1m", nameZh: "金字招牌", nameEn: "Golden Haulier", descZh: "累計收入達 NT$ 100 萬", check: (s) => s.lifetimeEarningsNT >= 1_000_000 },
  { id: "explorer_25", nameZh: "花東探路者", nameEn: "Explorer", descZh: "探索 25% 東部路段", check: (s) => s.exploredPercent >= 25 },
  { id: "explorer_75", nameZh: "全島縱貫", nameEn: "Island Crossing", descZh: "探索 75% 東部路段", check: (s) => s.exploredPercent >= 75 },
  { id: "long_hauler", nameZh: "萬里奔馳", nameEn: "Long Haul", descZh: "累計行駛 500 公里（顯示公里）", check: (s) => s.totalDistanceKm >= 500 },
  { id: "multi_leg", nameZh: "多站巡迴", nameEn: "Multi-Leg Runner", descZh: "完成一趟多段（多腿）合約", check: (s) => s.multiLegTripsCompleted >= 1 },
  { id: "express", nameZh: "限時達人", nameEn: "Express Ace", descZh: "限時內完成 3 趟特急件", check: (s) => s.expressOnTimeDeliveries >= 3 },
  { id: "fleet_owner", nameZh: "車隊老闆", nameEn: "Fleet Owner", descZh: "擁有 2 輛以上卡車", check: (s) => s.ownedTrucks >= 2 },
]);

/** Returns ids of achievements newly unlocked given stats + already-unlocked set (does not mutate set). */
export function newlyUnlockedAchievements(stats: AchievementStats, unlocked: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const a of ACHIEVEMENTS) {
    if (!unlocked.has(a.id) && a.check(stats)) out.push(a.id);
  }
  return out;
}
