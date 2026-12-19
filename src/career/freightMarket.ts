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
  getOwnedTrailerDef,
  type OwnedTrailerId,
} from "./trailerFleet";
import {
  deadlineSecFor,
  generateMultiLegRoute,
  isCargoUnlocked,
  requiredLevelForModifiers,
} from "./phase6";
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

  // ---- Phase-6 level-gated classes (fragile Lv2 · cold-chain premium Lv4 · oversize Lv6) ----
  {
    id: "cargo_glass_panels",
    cargoZh: "建築玻璃帷幕板",
    cargoEn: "Architectural Glass Curtain Panels",
    trailer: "flatbed",
    massTonnes: 16,
    modifiers: ["fragile", "highValue"],
    preferredOrigins: ["hualien", "taitung"],
  },
  {
    id: "cargo_premium_seafood",
    cargoZh: "成功特級海鮮冷鏈",
    cargoEn: "Premium Seafood Cold-Chain Export",
    trailer: "reefer",
    massTonnes: 18,
    modifiers: ["coldChain", "highValue", "urgent"],
    preferredOrigins: ["chenggong", "hualien"],
  },
  {
    id: "cargo_turbine_blade",
    cargoZh: "風機葉片超限大件",
    cargoEn: "Wind Turbine Blade Oversize Load",
    trailer: "flatbed",
    massTonnes: 26,
    modifiers: ["heavy", "oversize", "fragile"],
    preferredOrigins: ["hualien", "taitung"],
  },
  {
    id: "cargo_prestressed_girder",
    cargoZh: "預力混凝土大梁",
    cargoEn: "Prestressed Concrete Girder",
    trailer: "flatbed",
    massTonnes: 34,
    modifiers: ["heavy", "oversize"],
    preferredOrigins: ["hualien", "fenglin", "yuli"],
  },
]);

export interface FreightLeg {
  readonly fromId: string;
  readonly toId: string;
  readonly fromZh: string;
  readonly toZh: string;
  readonly distanceM: number;
  readonly distanceKmShown: number;
  readonly basePayNT: number;
  readonly skillBonusNT: number;
  readonly estimatedPayNT: number;
  readonly baseXp: number;
  readonly deadlineSec: number;
  readonly express: boolean;
}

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
  /** Phase-6: general delivery deadline (seconds from leg start; null = none). */
  readonly deadlineSec?: number | null;
  /** Phase-6: express contract (tighter deadline, on-time bonus). */
  readonly express?: boolean;
  /** Phase-6: minimum driver level for this cargo class. */
  readonly requiredLevel?: number;
  /** Phase-6: multi-leg route (2–4 legs); undefined = single direct leg. */
  readonly legs?: readonly FreightLeg[];
  /** Phase-7: locked high-level aspiration job shown at the bottom of the Freight Market. */
  readonly lockedTeaser?: boolean;
  /** Phase-7: explicit unlock requirement badge (e.g. `需 Lv.8 · 危險品證照`). */
  readonly unlockBadge?: string;
  /** Phase-7: short teaser specialization label. */
  readonly teaserTagZh?: string;
  /** Phase 14 WP14.3: dedicated Cargo Market contract unlocked by owning a trailer. */
  readonly cargoMarket?: boolean;
  /** Phase 14 WP14.3: trailer id that must be owned to accept this Cargo Market contract. */
  readonly requiredOwnedTrailerId?: OwnedTrailerId;
  /** Phase 14 WP14.3: bilingual owned-trailer requirement label. */
  readonly requiredTrailerLabelZh?: string;
}

export interface FreightMarketFilter {
  mode: "all" | JobMode | "cargo";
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
  /** Phase-6: informational — contracts carry requiredLevel; Jobs rejects locked accepts. Board shows locks. */
  driverLevel?: number;
  /** Phase 14 WP14.3: owned trailer ids (informational; Cargo Market contracts stay listed until owned). */
  ownedTrailers?: readonly OwnedTrailerId[];
}): FreightContract[] {
  const { depots, getRouteDistanceM, skills } = opts;
  void isCargoUnlocked;
  const cargoPool = EAST_TAIWAN_CARGOS;
  const depotZh = new Map(depots.map((d) => [d.id, d.nameZh]));
  if (depots.length < 2) return [];

  const targetCount = Math.max(12, opts.count ?? 16);
  const rand = makeSeededRng(opts.seed ?? 42024);
  const contracts: FreightContract[] = [];
  const usedPairs = new Set<string>();

  // Shuffle the (level-filtered) cargo pool so all unlocked cargos & trailers appear
  const shuffledCargos = [...cargoPool];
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

    // Phase-6/7: every 4th contract is a multi-leg tour (2–4 legs through several depots)
    // routed monotonically along 台9線 / 台11線 with at most one legal Coastal Range crossing.
    const wantMultiLeg = idx % 4 === 3;
    const routeLegs = wantMultiLeg
      ? generateMultiLegRoute({
          depots,
          getRouteDistanceM,
          // Force an odd derived seed so the alternating crossing logic visits BOTH
          // transverse corridors on every board (台30 玉長公路 & 台11甲 光豐公路).
          seed: (((opts.seed ?? 42024) * 31 + idx * 977) | 1),
          legCount: 2 + (idx % 3),
          startDepotId: fromDep.id,
          express: cargo.modifiers.includes("urgent"),
        })
      : [];
    const effectiveToDep = routeLegs.length >= 2 ? depots.find((d) => d.id === routeLegs[routeLegs.length - 1].toId) ?? toDep : toDep;
    const distanceM = routeLegs.length >= 2
      ? routeLegs.reduce((s, l) => s + l.distanceM, 0)
      : Math.max(1000, getRouteDistanceM(fromDep.id, effectiveToDep.id));
    const distanceKmShown = +(distanceM * DISTANCE_SCALE_KM).toFixed(1);
    const effLegCount = routeLegs.length >= 2 ? routeLegs.length : 1;
    const pay = computeContractPay({
      distanceKmShown,
      cargoMassTonnes: cargo.massTonnes,
      mode,
      modifiers: cargo.modifiers,
      skills,
      legCount: effLegCount,
    });

    const isUrgent = cargo.modifiers.includes("urgent");
    const baseUrgentSec = Math.max(95, Math.round(distanceM / 11.5));
    const urgentDeadlineSec = isUrgent
      ? Math.round(baseUrgentSec * (skills ? urgentDeadlineMultiplier(skills) : 1))
      : null;

    // Per-leg pay split for multi-leg contracts (sum of legs == contract estimate)
    let legs: FreightLeg[] | undefined;
    let legBaseTotal = pay.basePayNT;
    let legSkillTotal = pay.skillBonusNT;
    if (routeLegs.length >= 2) {
      legs = routeLegs.map((l, li) => {
        const last = li === routeLegs.length - 1;
        const legKm = +(l.distanceM * DISTANCE_SCALE_KM).toFixed(1);
        const frac = distanceM > 0 ? l.distanceM / distanceM : 0;
        const legPay = last
          ? { basePayNT: Math.max(0, legBaseTotal), skillBonusNT: Math.max(0, legSkillTotal) }
          : {
              basePayNT: Math.round((pay.basePayNT * frac) / 50) * 50,
              skillBonusNT: Math.round((pay.skillBonusNT * frac) / 50) * 50,
            };
        legBaseTotal -= legPay.basePayNT;
        legSkillTotal -= legPay.skillBonusNT;
        const legXp = Math.round(45 + legKm * 4.2 + cargo.massTonnes * 1.4 + cargo.modifiers.length * 18 + (mode === "freight" ? 25 : 0));
        return {
          fromId: l.fromId, toId: l.toId,
          fromZh: depotZh.get(l.fromId) ?? l.fromId, toZh: depotZh.get(l.toId) ?? l.toId,
          distanceM: l.distanceM, distanceKmShown: legKm,
          basePayNT: legPay.basePayNT, skillBonusNT: legPay.skillBonusNT,
          estimatedPayNT: legPay.basePayNT + legPay.skillBonusNT,
          baseXp: legXp, deadlineSec: l.deadlineSec, express: l.express,
        };
      });
    }
    const isExpress = !!legs?.[0]?.express || cargo.modifiers.includes("urgent");
    contracts.push({
      id: `ct_${(opts.seed ?? 1)}_${idx}_${fromDep.id}_${effectiveToDep.id}`,
      legs,
      mode,
      cargoId: cargo.id,
      cargoZh: cargo.cargoZh,
      cargoEn: cargo.cargoEn,
      trailer: cargo.trailer,
      cargoMassTonnes: cargo.massTonnes,
      modifiers: [...cargo.modifiers],
      fromId: fromDep.id,
      fromZh: fromDep.nameZh,
      toId: effectiveToDep.id,
      toZh: effectiveToDep.nameZh,
      distanceM: Math.round(distanceM),
      distanceKmShown,
      basePayNT: pay.basePayNT,
      skillBonusNT: pay.skillBonusNT,
      estimatedPayNT: pay.estimatedPayNT,
      payPerKmNT: pay.payPerKmNT,
      baseXp: pay.baseXp,
      urgentDeadlineSec,
      deadlineSec: deadlineSecFor(distanceM, isExpress),
      express: isExpress,
      requiredLevel: requiredLevelForModifiers(cargo.modifiers),
    });
  }

  // Ensure every trailer variant is represented at least twice
  const requiredTrailers: TrailerVariant[] = ["reefer", "container", "flatbed", "tipper"];
  for (const tv of requiredTrailers) {
    if (!contracts.some((c) => c.trailer === tv)) {
      const sample = cargoPool.find((c) => c.trailer === tv) ?? EAST_TAIWAN_CARGOS.find((c) => c.trailer === tv)!;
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

  // Phase 7: 4 locked higher-level high-paying aspiration jobs at the bottom of
  // the Freight Market (greyed-out buttons + explicit unlock requirement badges).
  const teaserSpecs: {
    id: string; tag: string; cargoZh: string; cargoEn: string; trailer: TrailerVariant;
    mass: number; modifiers: CargoModifier[]; lvl: number; badge: string; fromId: string; toId: string;
  }[] = [
    {
      id: "teaser_hazmat", tag: "危險品運輸 Hazardous", cargoZh: "工業區溶劑槽櫃", cargoEn: "Industrial Solvent ISO Tank",
      trailer: "iso_tank", mass: 22, modifiers: ["heavy", "highValue"], lvl: 8,
      badge: "需 Lv.8 · 危險品證照", fromId: "hualien", toId: "taitung",
    },
    {
      id: "teaser_oversize", tag: "超限大件 Oversize", cargoZh: "離岸風機塔筒", cargoEn: "Offshore Wind Tower Section",
      trailer: "flatbed", mass: 34, modifiers: ["heavy", "oversize", "fragile"], lvl: 10,
      badge: "需 Lv.10 · 超限運輸許可", fromId: "hualien", toId: "chishang",
    },
    {
      id: "teaser_coldchain", tag: "國際冷鏈 Cold Chain", cargoZh: "外銷頂級黑鮪魚", cargoEn: "Export Bluefin Tuna Cold Chain",
      trailer: "reefer", mass: 16, modifiers: ["coldChain", "highValue", "urgent"], lvl: 12,
      badge: "需 Lv.12 · 國際冷鏈認證", fromId: "chenggong", toId: "hualien",
    },
    {
      id: "teaser_heavyhaul", tag: "重件專案 Heavy Haul", cargoZh: "電廠變壓器重件", cargoEn: "Power Plant Transformer Heavy Haul",
      trailer: "flatbed", mass: 35, modifiers: ["heavy", "oversize", "highValue", "fragile"], lvl: 15,
      badge: "需 Lv.15 · 重件專案車隊", fromId: "taitung", toId: "yuli",
    },
  ];
  const knownDepotIds = new Set(depots.map((d) => d.id));
  for (let ti = 0; ti < teaserSpecs.length; ti++) {
    const ts = teaserSpecs[ti];
    const fromDep = depots.find((d) => d.id === ts.fromId) ?? depots[ti % depots.length];
    const toDep = depots.find((d) => d.id === ts.toId) ?? depots[(ti + 1) % depots.length];
    if (!knownDepotIds.has(fromDep.id) && depots.every((d) => d.id.length <= 1)) continue;
    const distanceM = Math.max(1200, getRouteDistanceM(fromDep.id, toDep.id));
    const distanceKmShown = +(distanceM * DISTANCE_SCALE_KM).toFixed(1);
    const pay = computeContractPay({
      distanceKmShown,
      cargoMassTonnes: ts.mass,
      mode: "freight",
      modifiers: ts.modifiers,
      skills,
      legCount: 3,
      requiredLevel: ts.lvl,
    });
    contracts.push({
      id: `locked_${ts.id}`,
      mode: "freight",
      cargoId: ts.id,
      cargoZh: ts.cargoZh,
      cargoEn: ts.cargoEn,
      trailer: ts.trailer,
      cargoMassTonnes: ts.mass,
      modifiers: [...ts.modifiers],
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
      urgentDeadlineSec: null,
      deadlineSec: deadlineSecFor(distanceM, false),
      express: false,
      requiredLevel: ts.lvl,
      lockedTeaser: true,
      unlockBadge: ts.badge,
      teaserTagZh: ts.tag,
    });
  }

  // Phase 14 WP14.3: dedicated Cargo Market contracts for the 3 purchasable owned trailers.
  // They use the player's own trailer + livery and pay a small owner-operator premium.
  const cargoMarketSpecs: readonly {
    trailerId: OwnedTrailerId;
    cargoId: string;
    cargoZh: string;
    cargoEn: string;
    trailer: TrailerVariant;
    mass: number;
    modifiers: CargoModifier[];
    fromId: string;
    toId: string;
  }[] = [
    {
      trailerId: "container40", cargoId: "cm_container_export",
      cargoZh: "自有貨櫃・花蓮港精密電子出口", cargoEn: "Owned Container · Hualien Precision Electronics Export",
      trailer: "container", mass: 22, modifiers: ["highValue", "fragile"], fromId: "hualien", toId: "yuli",
    },
    {
      trailerId: "reefer", cargoId: "cm_reefer_seafood",
      cargoZh: "自有冷鏈・成功漁港冰鮮直送", cargoEn: "Owned Reefer · Chenggong Chilled Seafood Direct",
      trailer: "reefer", mass: 18, modifiers: ["coldChain", "urgent"], fromId: "chenggong", toId: "hualien",
    },
    {
      trailerId: "lowbed", cargoId: "cm_lowbed_turbine",
      cargoZh: "自有低床・縱谷風機葉片重運", cargoEn: "Owned Lowbed · Rift Valley Turbine Blade Heavy Haul",
      trailer: "flatbed", mass: 34, modifiers: ["heavy", "oversize", "fragile"], fromId: "hualien", toId: "chishang",
    },
  ];
  for (const spec of cargoMarketSpecs) {
    const trailerDef = getOwnedTrailerDef(spec.trailerId);
    if (!trailerDef) continue;
    const fromDep = depots.find((d) => d.id === spec.fromId) ?? depots[0];
    const toDep = depots.find((d) => d.id === spec.toId) ?? depots[depots.length - 1];
    const distanceM = Math.max(1200, getRouteDistanceM(fromDep.id, toDep.id));
    const distanceKmShown = +(distanceM * DISTANCE_SCALE_KM).toFixed(1);
    const basePay = computeContractPay({
      distanceKmShown,
      cargoMassTonnes: spec.mass,
      mode: "freight",
      modifiers: spec.modifiers,
      skills,
      legCount: 1,
    });
    const ownerBonus = 1.12;
    const basePayNT = Math.round((basePay.basePayNT * ownerBonus) / 50) * 50;
    const skillRate = basePay.basePayNT > 0 ? basePay.skillBonusNT / basePay.basePayNT : 0;
    const skillBonusNT = Math.round((basePayNT * skillRate) / 50) * 50;
    const estimatedPayNT = basePayNT + skillBonusNT;
    const isExpress = spec.modifiers.includes("urgent");
    contracts.push({
      id: `cm_${spec.trailerId}_${(opts.seed ?? 1)}`,
      mode: "freight",
      cargoId: spec.cargoId,
      cargoZh: spec.cargoZh,
      cargoEn: spec.cargoEn,
      trailer: spec.trailer,
      cargoMassTonnes: spec.mass,
      modifiers: [...spec.modifiers],
      fromId: fromDep.id,
      fromZh: fromDep.nameZh,
      toId: toDep.id,
      toZh: toDep.nameZh,
      distanceM: Math.round(distanceM),
      distanceKmShown,
      basePayNT,
      skillBonusNT,
      estimatedPayNT,
      payPerKmNT: Math.round(estimatedPayNT / Math.max(1, distanceKmShown)),
      baseXp: basePay.baseXp + 30,
      urgentDeadlineSec: isExpress ? Math.max(95, Math.round(distanceM / 11.5)) : null,
      deadlineSec: deadlineSecFor(distanceM, isExpress),
      express: isExpress,
      requiredLevel: requiredLevelForModifiers(spec.modifiers),
      cargoMarket: true,
      requiredOwnedTrailerId: spec.trailerId,
      requiredTrailerLabelZh: trailerDef.nameZh,
    });
  }

  return contracts;
}

export function filterAndSortContracts(
  contracts: readonly FreightContract[],
  filter: FreightMarketFilter,
): FreightContract[] {
  const filtered = contracts.filter((c) => {
    if (filter.mode === "cargo") {
      if (!c.cargoMarket) return false;
    } else if (filter.mode !== "all") {
      if (c.mode !== filter.mode) return false;
      // Cargo Market has its own tab; keep legacy Freight/Quick filters unchanged.
      if (c.cargoMarket) return false;
    }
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
