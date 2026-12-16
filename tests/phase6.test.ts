import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  cargoDamageClaimNT,
  cargoValueNT,
  computeMonthlyCosts,
  deadlineSecFor,
  defaultBankState,
  expressBonusNT,
  generateMultiLegRoute,
  getTruckModel,
  hiredDriverMonthlyGrossNT,
  isCargoUnlocked,
  latePenaltyNT,
  monthlyLoanInterestNT,
  newlyUnlockedAchievements,
  parTimeSec,
  repayLoan,
  requiredLevelForModifiers,
  simulateHiredDriversMonth,
  stationFuelPriceNTperLitre,
  takeLoan,
  tradeInValueNT,
  buyTruckModel,
  type AchievementStats,
} from "../src/career/phase6";
import { computeDeliverySettlement } from "../src/career/economy";
import { generateFreightMarket } from "../src/career/freightMarket";
import { getEastTaiwanMap } from "../src/world/eastTaiwanMap";
import { sanitizeProfile, defaultProfile, ProfileStore, PROFILE_VERSION } from "../src/profile";

const DEPOTS = [
  { id: "a", nameZh: "甲", nameEn: "A" },
  { id: "b", nameZh: "乙", nameEn: "B" },
  { id: "c", nameZh: "丙", nameEn: "C" },
  { id: "d", nameZh: "丁", nameEn: "D" },
  { id: "e", nameZh: "戊", nameEn: "E" },
];
const dist = (x: string, y: string) => 2000 + (x.charCodeAt(0) + y.charCodeAt(0)) * 37;

describe("Phase 6: cargo-class level unlocks", () => {
  it("unlocks fragile@2, heavy@2, coldChain@3, oversize@6", () => {
    assert.equal(requiredLevelForModifiers([]), 1);
    assert.equal(requiredLevelForModifiers(["fragile"]), 2);
    assert.equal(requiredLevelForModifiers(["heavy"]), 2);
    assert.equal(requiredLevelForModifiers(["coldChain"]), 3);
    assert.equal(requiredLevelForModifiers(["oversize"]), 6);
    assert.equal(requiredLevelForModifiers(["heavy", "oversize", "fragile"]), 6);
    assert.equal(requiredLevelForModifiers(["coldChain", "urgent"]), 3);
    assert.equal(isCargoUnlocked(["fragile"], 1), false);
    assert.equal(isCargoUnlocked(["fragile"], 2), true);
    assert.equal(isCargoUnlocked(["oversize"], 5), false);
    assert.equal(isCargoUnlocked(["oversize"], 6), true);
  });
});

describe("Phase 6: deadlines, express bonus, late penalty, damage claims", () => {
  it("computes par/deadline/late/express/claim formulas", () => {
    assert.equal(parTimeSec(1050), 100);
    assert.equal(deadlineSecFor(1050, true), 125);
    assert.equal(deadlineSecFor(1050, false), 180);
    assert.equal(expressBonusNT(10000, true, 100, 125), 1200);
    assert.equal(expressBonusNT(10000, true, 126, 125), 0);
    assert.equal(expressBonusNT(10000, false, 100, 125), 0);
    assert.equal(latePenaltyNT(10000, 135, 125), 150);
    assert.equal(latePenaltyNT(10000, 99999, 125), 2000); // capped 20%
    assert.equal(cargoValueNT(10000, []), 22000);
    assert.equal(cargoDamageClaimNT(10000, [], 50), 11000);
    // fragile value = 10000×2.6 = 26000; 50% ×1.3 = 16900 → capped at 60% of value = 15600
    assert.equal(cargoDamageClaimNT(10000, ["fragile"], 50), 15600);
    assert.equal(cargoDamageClaimNT(10000, ["fragile"], 100), 15600);
    assert.equal(cargoDamageClaimNT(10000, [], 0), 0);
  });

  it("settlement: legacy invariant without phase-6 inputs; phase-6 lines deduct correctly", () => {
    const base = {
      basePayNT: 20000, skillBonusNT: 0, baseXp: 200, mode: "freight" as const,
      modifiers: ["urgent"] as const, dockingTier: "auto_skip" as const, perfectDock: false,
      elapsedSec: 100, parTimeSec: 300, urgentDeadlineSec: 250, cargoDamagePct: 0,
      fatiguePct: 0, finesNT: 0,
    };
    const legacy = computeDeliverySettlement({ ...base, modifiers: ["urgent"] });
    assert.equal(legacy.netPayNT, legacy.grossPayNT); // clean legacy delivery
    assert.equal(legacy.expressBonusNT, 0);
    assert.equal(legacy.damageClaimNT, 0);

    const p6 = computeDeliverySettlement({
      ...base, modifiers: ["fragile"], urgentDeadlineSec: null,
      deadlineSec: 250, express: true, elapsedSec: 240, cargoDamagePct: 10,
      damageClaimNT: cargoDamageClaimNT(20000, ["fragile"], 10),
    });
    assert.equal(p6.expressBonusNT, 2400); // 12% of 20000
    assert.ok(p6.damageClaimNT > 0);
    assert.equal(p6.netPayNT, p6.grossPayNT - p6.cargoPenaltyNT - p6.fatiguePenaltyNT - p6.finesNT - p6.damageClaimNT);

    const late = computeDeliverySettlement({
      ...base, modifiers: [], urgentDeadlineSec: null, deadlineSec: 100, express: false, elapsedSec: 160,
    });
    assert.equal(late.deadlineLatePenaltyNT, Math.min(4000, 60 * 15));
    assert.equal(late.expressBonusNT, 0);
  });
});

describe("Phase 6: multi-leg routes & market integration", () => {
  it("generates 2–4 leg chains through distinct depots with deadlines", () => {
    const legs = generateMultiLegRoute({ depots: DEPOTS, getRouteDistanceM: dist, seed: 42, legCount: 3, startDepotId: "a", express: true });
    assert.ok(legs.length >= 2 && legs.length <= 4);
    assert.equal(legs[0].fromId, "a");
    for (let i = 1; i < legs.length; i++) assert.equal(legs[i].fromId, legs[i - 1].toId);
    const visited = [legs[0].fromId, ...legs.map((l) => l.toId)];
    assert.equal(new Set(visited).size, visited.length);
    for (const l of legs) {
      assert.ok(l.distanceM >= 1000);
      assert.equal(l.express, true);
      assert.equal(l.deadlineSec, deadlineSecFor(l.distanceM, true));
    }
  });

  it("market board carries multi-leg contracts with per-leg pay summing to the total", () => {
    const map = getEastTaiwanMap();
    const contracts = generateFreightMarket({
      depots: map.depots,
      getRouteDistanceM: (a, b) => {
        const da = map.depots.find((d) => d.id === a)!;
        const db = map.depots.find((d) => d.id === b)!;
        const r = map.graph.findRouteToDepot(da.roadPoint.x, da.roadPoint.z, db, "fastest");
        return r.found ? r.totalLengthM : 2000;
      },
      seed: 1042,
      count: 16,
    });
    const multi = contracts.filter((c) => c.legs && c.legs.length >= 2);
    assert.ok(multi.length >= 2, `expected several multi-leg contracts, got ${multi.length}`);
    for (const c of multi) {
      const sumBase = c.legs!.reduce((s, l) => s + l.basePayNT, 0);
      assert.equal(sumBase, c.basePayNT);
      assert.equal(c.toId, c.legs![c.legs.length - 1].toId);
      assert.equal(c.fromId, c.legs![0].fromId);
    }
    for (const c of contracts) {
      assert.ok((c.requiredLevel ?? 1) >= 1);
      assert.ok(isCargoUnlocked(c.modifiers, 99));
    }
  });
});

describe("Phase 6: fuel prices, bank, monthly costs", () => {
  it("station prices are deterministic and within ±12% of NT$30", () => {
    for (const id of ["fuel-roadside", "fuel-valley-north", "svc-hualien", "x"]) {
      const p = stationFuelPriceNTperLitre(id);
      assert.equal(p, stationFuelPriceNTperLitre(id));
      assert.ok(p >= 26.4 && p <= 33.6, `${id} -> ${p}`);
    }
    assert.notEqual(stationFuelPriceNTperLitre("fuel-roadside"), stationFuelPriceNTperLitre("fuel-valley-south"));
  });

  it("loans: take/repay/credit-limit/interest and monthly cost lines", () => {
    const bank = defaultBankState();
    assert.equal(takeLoan(bank, 500_000).creditedNT, 500_000);
    assert.equal(bank.loanPrincipalNT, 500_000);
    assert.equal(monthlyLoanInterestNT(500_000), 7500);
    const r = repayLoan(bank, 300_000, 100_000);
    assert.equal(r.paidNT, 100_000);
    assert.equal(bank.loanPrincipalNT, 400_000);
    const capped = takeLoan(bank, 99_000_000);
    assert.equal(bank.loanPrincipalNT, 2_000_000);
    assert.equal(capped.ok, true);
    assert.equal(takeLoan(bank, 1).ok, false);

    const costs = computeMonthlyCosts({ ownedTrucks: 2, ownedGarages: 3, loanPrincipalNT: 100_000, driverWagesNT: 42000 });
    assert.deepEqual(costs, { insuranceNT: 9000, depotFeesNT: 9000, loanInterestNT: 1500, driverWagesNT: 42000, totalNT: 61500 });
  });
});

describe("Phase 6: truck purchases with trade-in, hired drivers, achievements", () => {
  it("buyTruckModel: trade-in credit, insufficient funds, already owned", () => {
    const owned: string[] = ["formosa_460"];
    const poor = buyTruckModel(owned as never, "formosa_460", 1000, "pacific_king_620", 0);
    assert.equal(poor.ok, false);
    assert.equal(poor.reason, "insufficient_funds");
    assert.equal(owned.length, 1);
    const rich = buyTruckModel(owned as never, "formosa_460", 5_000_000, "alishan_540", 10);
    assert.equal(rich.ok, true);
    assert.equal(rich.modelId, "alishan_540");
    assert.equal(rich.tradeInNT, tradeInValueNT("formosa_460", 10));
    assert.equal(rich.moneyAfterNT, 5_000_000 - (getTruckModel("alishan_540").priceNT - rich.tradeInNT));
    assert.equal(owned.length, 2);
    assert.equal(buyTruckModel(owned as never, "alishan_540", 5_000_000, "alishan_540", 10).reason, "already_owned");
  });

  it("hired drivers: deterministic monthly gross and net", () => {
    const d = { id: "drv_aming", nameZh: "阿明", nameEn: "A-Ming", wagePerMonthNT: 42000, skill: 2, active: true };
    const g1 = hiredDriverMonthlyGrossNT(d, 3);
    assert.equal(g1, hiredDriverMonthlyGrossNT(d, 3));
    assert.ok(g1 > 40000);
    const sim = simulateHiredDriversMonth([d], 3);
    assert.equal(sim.grossNT, g1);
    assert.equal(sim.netNT, g1 - 42000);
    assert.deepEqual(simulateHiredDriversMonth([], 0), { grossNT: 0, wagesNT: 0, netNT: 0 });
  });

  it("achievements unlock from stats without mutating the unlocked set", () => {
    const stats: AchievementStats = {
      deliveries: 12, lifetimeEarningsNT: 1_200_000, moneyNT: 1_500_000, level: 6,
      exploredPercent: 30, cleanDeliveries: 6, multiLegTripsCompleted: 1,
      expressOnTimeDeliveries: 3, ownedTrucks: 2, totalDistanceKm: 600,
    };
    const fresh = newlyUnlockedAchievements(stats, new Set(["first_delivery"]));
    assert.ok(fresh.includes("ten_deliveries"));
    assert.ok(fresh.includes("millionaire"));
    assert.ok(fresh.includes("fleet_owner"));
    assert.ok(!fresh.includes("first_delivery"));
    assert.ok(!fresh.includes("fifty_deliveries"));
  });
});

describe("Phase 6: profile v3 migration, slots, export/import", () => {
  it("sanitize migrates a v2-shaped save to v3 with phase6 defaults and keeps money/career", () => {
    const raw = {
      version: 2, money: 123456,
      lifetime: { deliveries: 7, totalEarningsNT: 90000, totalDistanceKm: 42 },
      career: { xp: 900, level: 3, skillPoints: 1, skills: { longDistance: 1 } },
      garage: { ownedEngines: ["eng_460"], equippedEngine: "eng_460", ownedGearboxes: ["gb_12"], equippedGearbox: "gb_12", ownedPaint: ["ivory_emerald"], equippedPaint: "ivory_emerald", ownedAccessories: [], equippedAccessories: [] },
      exploredEdges: ["e1"],
      settings: {}, keybinds: {},
      vehicle: { fuelLitres: 100, truckDamagePct: 3, fatiguePct: 9 },
    };
    const p = sanitizeProfile(raw);
    assert.equal(p.version, PROFILE_VERSION);
    assert.ok(PROFILE_VERSION >= 3);
    assert.equal(p.money, 123456);
    assert.equal(p.career.level, 3);
    assert.equal(p.phase6.currentTruckModel, "formosa_460");
    assert.deepEqual(p.phase6.trucksOwned, ["formosa_460"]);
    assert.equal(p.phase6.bank.loanPrincipalNT, 0);
    assert.deepEqual(p.phase6.achievements, []);
    assert.equal(p.keybinds.career, "Digit7");
  });

  it("ProfileStore slots: create/load/delete + JSON export/import round-trip (stubbed localStorage)", () => {
    const store = new Map<string, string>();
    const stub = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    };
    (globalThis as Record<string, unknown>).localStorage = stub;
    const ps = new ProfileStore();
    ps.data.money = 777;
    ps.save();
    const json = ps.exportJSON();
    const id2 = ps.createSlot("第二生涯");
    assert.notEqual(id2, "default");
    assert.equal(ps.activeSlotId, id2);
    assert.equal(ps.data.money, 5000); // fresh slot
    assert.equal(ps.listSlots().length, 2);
    ps.data.money = 31337;
    ps.save();
    assert.equal(ps.loadSlot("default"), true);
    assert.equal(ps.data.money, 777);
    assert.equal(ps.importJSON(json), true);
    assert.equal(ps.data.money, 777);
    assert.equal(ps.importJSON("{not json"), false);
    assert.equal(ps.deleteSlot(id2), true);
    assert.equal(ps.listSlots().length, 1);
    assert.equal(ps.deleteSlot("default"), false); // last slot protected
    delete (globalThis as Record<string, unknown>).localStorage;
  });

  it("defaultProfile carries phase6 state", () => {
    const d = defaultProfile();
    assert.equal(d.phase6.tutorialDone, false);
    assert.equal(d.phase6.hiredDrivers.length, 0);
    assert.equal(d.phase6.economyDayProgress, 0);
  });
});
