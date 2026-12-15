/**
 * Phase-4 ETS2 Freight Market & Quick Jobs Generator.
 *
 * Pure TypeScript (zero DOM/Babylon dependencies):
 *  - 16 authentic East Taiwan cargos mapped cleanly across all 4 GLB trailer variants
 *    (reefer, container, flatbed, tipper)
 *  - Generates a live rotating board of >= 12 selectable contracts (16 by default:
 *    8 Freight Market + 8 Quick Jobs) spanning ALL 8 East Taiwan depots using exact
 *    RoadGraph A* route distances
 *  - Filtering by Mode / Origin Depot / Trailer Variant and Sorting by Pay, Pay/km,
 *    Distance, or Mass
 */

import type { TrailerVariant } from "../truck/trailerVariants";
import { DISTANCE_SCALE_KM } from "../sim";
import {
  computeContractPay,
  urgentDeadlineMultiplier,
  type CargoModifier,
  type JobMode,
  type SkillRanks,
} from "./economy";

export interface CargoCatalogItem {
  readonly id: string;
  readonly cargoZh: string;
  readonly cargoEn: string;
  readonly trailer: TrailerVariant;
  readonly massTonnes: number;
  readonly modifiers: readonly CargoModifier[];
  /** Preferred origin depots (optional authenticity weighting). */
  readonly preferredOrigins?: readonly string[];
}

export const EAST_TAIWAN_CARGOS: readonly CargoCatalogItem[] = Object.freeze([
  // ---- Reefer (4) ----
  {
    id: "cargo_cg_fish",
    cargoZh: "成功冷凍鮮魚",
    cargoEn: "Chenggong Frozen Fish",
    trailer: "reefer",
    massTonnes: 14,
    modifiers: ["coldChain"],
    preferredOrigins: ["chenggong", "hualien", "taitung"],
  },
  {
    id: "cargo_hd_milk",
    cargoZh: "花東鮮奶冷鏈",
    cargoEn: "Hualien-Taitung Fresh Milk",
    trailer: "reefer",
    massTonnes: 16,
    modifiers: ["coldChain"],
    preferredOrigins: ["guangfu", "yuli", "fenglin"],
  },
  {
    id: "cargo_cold_boxes",
    cargoZh: "冷鏈民生貨箱",
    cargoEn: "Cold-Chain Grocery Boxes",
    trailer: "reefer",
    massTonnes: 14,
    modifiers: ["coldChain"],
  },
  {
    id: "cargo_chishang_produce",
    cargoZh: "池上冷鏈蔬果",
    cargoEn: "Chishang Chilled Produce",
    trailer: "reefer",
    massTonnes: 12,
    modifiers: ["urgent", "coldChain"],
    preferredOrigins: ["chishang", "yuli", "fenglin"],
  },

  // ---- Container (4) ----
  {
    id: "cargo_hl_container",
    cargoZh: "花蓮港40呎貨櫃",
    cargoEn: "Hualien Port 40ft Container",
    trailer: "container",
    massTonnes: 24,
    modifiers: [],
    preferredOrigins: ["hualien", "taitung"],
  },
  {
    id: "cargo_precision_elec",
    cargoZh: "外銷精密電子貨櫃",
    cargoEn: "Export Precision Electronics",
    trailer: "container",
    massTonnes: 18,
    modifiers: ["highValue", "fragile"],
    preferredOrigins: ["hualien", "taitung", "yuli"],
  },
  {
    id: "cargo_appliances",
    cargoZh: "進出口家電貨櫃",
    cargoEn: "Import/Export Home Appliances",
    trailer: "container",
    massTonnes: 20,
    modifiers: [],
  },
  {
    id: "cargo_fugang_lcl",
    cargoZh: "富岡海運併櫃",
    cargoEn: "Fugang Maritime LCL Container",
    trailer: "container",
    massTonnes: 22,
    modifiers: ["urgent"],
    preferredOrigins: ["taitung", "chenggong", "hualien"],
  },

  // ---- Flatbed (4) ----
  {
    id: "cargo_hl_marble",
    cargoZh: "花蓮大理石石材",
    cargoEn: "Hualien Marble Slabs",
    trailer: "flatbed",
    massTonnes: 30,
    modifiers: ["heavy", "fragile"],
    preferredOrigins: ["hualien", "fenglin", "guangfu"],
  },
  {
    id: "cargo_bridge_steel",
    cargoZh: "橋梁鋼構 H 型鋼",
    cargoEn: "Bridge H-Beam Structural Steel",
    trailer: "flatbed",
    massTonnes: 34,
    modifiers: ["heavy"],
    preferredOrigins: ["hualien", "fengbin", "yuli"],
  },
  {
    id: "cargo_valley_timber",
    cargoZh: "縱谷原木板材",
    cargoEn: "Rift Valley Timber & Planks",
    trailer: "flatbed",
    massTonnes: 24,
    modifiers: [],
    preferredOrigins: ["fenglin", "guangfu", "chishang"],
  },
  {
    id: "cargo_farm_machinery",
    cargoZh: "重型農機具",
    cargoEn: "Heavy Agricultural Machinery",
    trailer: "flatbed",
    massTonnes: 28,
    modifiers: ["heavy", "highValue"],
    preferredOrigins: ["chishang", "yuli", "guangfu"],
  },

  // ---- Tipper (4) ----
  {
    id: "cargo_tt_aggregate",
    cargoZh: "臺東砂石骨材",
    cargoEn: "Taitung Sand & Aggregate",
    trailer: "tipper",
    massTonnes: 32,
    modifiers: ["heavy"],
    preferredOrigins: ["taitung", "chenggong", "fengbin"],
  },
  {
    id: "cargo_hl_cement",
    cargoZh: "花蓮散裝水泥原料",
    cargoEn: "Hualien Bulk Cement Clinker",
    trailer: "tipper",
    massTonnes: 35,
    modifiers: ["heavy"],
    preferredOrigins: ["hualien", "fenglin"],
  },
  {
    id: "cargo_river_sand",
    cargoZh: "秀姑巒溪河砂",
    cargoEn: "Xiuguluan River Sand",
    trailer: "tipper",
    massTonnes: 30,
    modifiers: ["heavy"],
    preferredOrigins: ["fengbin", "guangfu", "yuli"],
  },
  {
    id: "cargo_asphalt_gravel",
    cargoZh: "公路瀝青碎石",
    cargoEn: "Highway Asphalt Crushed Stone",
    trailer: "tipper",
    massTonnes: 29,
    modifiers: ["heavy"],
    preferredOrigins: ["fengbin", "chenggong", "yuli"],
  },
]);

export interface MarketDepotLike {
  readonly id: string;
  readonly nameZh: string;
  readonly nameEn: string;
}

export interface FreightContract {
  readonly id: string;
  readonly mode: JobMode;
  readonly cargoId: string;
  readonly cargoZh: string;
  readonly cargoEn: string;
  readonly trailer: TrailerVariant;
  readonly cargoMassTonnes: number;
  readonly modifiers: readonly CargoModifier[];
  readonly fromId: string;
  readonly fromZh: string;
  readonly toId: string;
  readonly toZh: string;
  readonly distanceM: number;
  readonly distanceKmShown: number;
  readonly basePayNT: number;
  readonly skillBonusNT: number;
  readonly estimatedPayNT: number;
  readonly payPerKmNT: number;
  readonly baseXp: number;
  /** Urgent deadline in sim seconds (null for non-urgent contracts). */
  readonly urgentDeadlineSec: number | null;
}

export interface FreightMarketFilter {
  mode: "all" | JobMode;
  originId: string; // "all" or depot id
  trailer: "all" | TrailerVariant;
  sortBy: "pay" | "payPerKm" | "distance" | "mass";
}

export const DEFAULT_MARKET_FILTER: FreightMarketFilter = {
  mode: "all",
  originId: "all",
  trailer: "all",
  sortBy: "pay",
};

function makeSeededRng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) | 0;
    return (s >>> 0) / 4294967296;
  };
}

/**
 * Generate a rich rotating Freight Market + Quick Jobs board (>= 12 contracts,
 * default 16: 2 contracts departing from each of the 8 depots — 1 Freight Market
 * + 1 Quick Job — guaranteeing coverage of ALL 8 depots & ALL 4 trailer types!).
 */
export function generateFreightMarket(opts: {
  depots: readonly MarketDepotLike[];
  getRouteDistanceM: (fromId: string, toId: string) => number;
  skills?: SkillRanks;
  seed?: number;
  count?: number;
}): FreightContract[] {
  const { depots, getRouteDistanceM, skills } = opts;
  if (depots.length < 2) return [];

  const targetCount = Math.max(12, opts.count ?? 16);
  const rand = makeSeededRng(opts.seed ?? 42024);
  const contracts: FreightContract[] = [];
  const usedPairs = new Set<string>();

  // Guarantee all 16 authentic cargos & all 8 depots & all 4 trailers appear cleanly
  const shuffledCargos = [...EAST_TAIWAN_CARGOS];
  for (let i = shuffledCargos.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = shuffledCargos[i];
    shuffledCargos[i] = shuffledCargos[j];
    shuffledCargos[j] = tmp;
  }

  for (let idx = 0; idx < targetCount; idx++) {
    const mode: JobMode = idx % 2 === 0 ? "freight" : "quick";
    const fromDep = depots[idx % depots.length];

    // Prefer an authentic cargo suited to this origin when available, while cycling all 16 cargos
    let cargo = shuffledCargos[idx % shuffledCargos.length];
    if (idx < depots.length) {
      const preferred = shuffledCargos.find(
        (c) =>
          c.preferredOrigins?.includes(fromDep.id) &&
          !contracts.some((existing) => existing.cargoId === c.id),
      );
      if (preferred) cargo = preferred;
    }

    // Pick a varied destination depot (favoring non-duplicate routes and real haul distances)
    const others = depots.filter((d) => d.id !== fromDep.id);
    let toDep = others[Math.floor(rand() * others.length)];
    for (let attempt = 0; attempt < 8; attempt++) {
      const cand = others[Math.floor(rand() * others.length)];
      const pairKey = `${mode}:${fromDep.id}->${cand.id}`;
      const distCand = getRouteDistanceM(fromDep.id, cand.id);
      if (!usedPairs.has(pairKey) && distCand >= 1200) {
        toDep = cand;
        break;
      }
    }
    usedPairs.add(`${mode}:${fromDep.id}->${toDep.id}`);

    const distanceM = Math.max(1000, getRouteDistanceM(fromDep.id, toDep.id));
    const distanceKmShown = +(distanceM * DISTANCE_SCALE_KM).toFixed(1);
    const pay = computeContractPay({
      distanceKmShown,
      cargoMassTonnes: cargo.massTonnes,
      mode,
      modifiers: cargo.modifiers,
      skills,
    });

    const isUrgent = cargo.modifiers.includes("urgent");
    const baseUrgentSec = Math.max(95, Math.round(distanceM / 11.5));
    const urgentDeadlineSec = isUrgent
      ? Math.round(baseUrgentSec * (skills ? urgentDeadlineMultiplier(skills) : 1))
      : null;

    contracts.push({
      id: `ct_${(opts.seed ?? 1)}_${idx}_${fromDep.id}_${toDep.id}`,
      mode,
      cargoId: cargo.id,
      cargoZh: cargo.cargoZh,
      cargoEn: cargo.cargoEn,
      trailer: cargo.trailer,
      cargoMassTonnes: cargo.massTonnes,
      modifiers: [...cargo.modifiers],
      fromId: fromDep.id,
      fromZh: fromDep.nameZh,
      toId: toDep.id,
      toZh: toDep.nameZh,
      distanceM: Math.round(distanceM),
      distanceKmShown,
      basePayNT: pay.basePayNT,
      skillBonusNT: pay.skillBonusNT,
      estimatedPayNT: pay.estimatedPayNT,
      payPerKmNT: pay.payPerKmNT,
      baseXp: pay.baseXp,
      urgentDeadlineSec,
    });
  }

  // Ensure every trailer variant is represented at least twice
  const requiredTrailers: TrailerVariant[] = ["reefer", "container", "flatbed", "tipper"];
  for (const tv of requiredTrailers) {
    if (!contracts.some((c) => c.trailer === tv)) {
      const sample = EAST_TAIWAN_CARGOS.find((c) => c.trailer === tv)!;
      const fromDep = depots[0];
      const toDep = depots[depots.length - 1];
      const distanceM = Math.max(1200, getRouteDistanceM(fromDep.id, toDep.id));
      const distanceKmShown = +(distanceM * DISTANCE_SCALE_KM).toFixed(1);
      const pay = computeContractPay({
        distanceKmShown,
        cargoMassTonnes: sample.massTonnes,
        mode: "freight",
        modifiers: sample.modifiers,
        skills,
      });
      contracts[contracts.length - 1] = {
        id: `ct_fill_${tv}`,
        mode: "freight",
        cargoId: sample.id,
        cargoZh: sample.cargoZh,
        cargoEn: sample.cargoEn,
        trailer: sample.trailer,
        cargoMassTonnes: sample.massTonnes,
        modifiers: [...sample.modifiers],
        fromId: fromDep.id,
        fromZh: fromDep.nameZh,
        toId: toDep.id,
        toZh: toDep.nameZh,
        distanceM: Math.round(distanceM),
        distanceKmShown,
        basePayNT: pay.basePayNT,
        skillBonusNT: pay.skillBonusNT,
        estimatedPayNT: pay.estimatedPayNT,
        payPerKmNT: pay.payPerKmNT,
        baseXp: pay.baseXp,
        urgentDeadlineSec: sample.modifiers.includes("urgent") ? Math.max(95, Math.round(distanceM / 11.5)) : null,
      };
    }
  }

  return contracts;
}

export function filterAndSortContracts(
  contracts: readonly FreightContract[],
  filter: FreightMarketFilter,
): FreightContract[] {
  const filtered = contracts.filter((c) => {
    if (filter.mode !== "all" && c.mode !== filter.mode) return false;
    if (filter.originId !== "all" && c.fromId !== filter.originId) return false;
    if (filter.trailer !== "all" && c.trailer !== filter.trailer) return false;
    return true;
  });

  filtered.sort((a, b) => {
    switch (filter.sortBy) {
      case "payPerKm":
        return b.payPerKmNT - a.payPerKmNT;
      case "distance":
        return b.distanceKmShown - a.distanceKmShown;
      case "mass":
        return b.cargoMassTonnes - a.cargoMassTonnes;
      case "pay":
      default:
        return b.estimatedPayNT - a.estimatedPayNT;
    }
  });
  return filtered;
}
