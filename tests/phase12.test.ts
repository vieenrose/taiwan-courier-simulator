import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeClippedScrollItems } from "../src/ui/scrollViewport";
import {
  CARGO_THUMB_HEIGHT,
  CARGO_THUMB_WIDTH,
  REQUIRED_CARGO_THUMB_KEYS,
  cargoThumbKeyFor,
  getCargoThumbCacheStats,
} from "../src/ui/cargoThumbnails";
import {
  GARAGE_CAPACITY_SLOTS,
  MAX_GARAGE_SLOTS,
  assignDriverTruck,
  autoAssignDriver,
  countActiveDispatchedDrivers,
  findFreeFleetTruck,
  projectFleetMonthLedger,
  resolveFleetDispatchAssignments,
  simulateFleetDayLedger,
  totalOwnedGarageSlots,
  purchaseRegionalGarage,
  upgradeRegionalGarage,
} from "../src/career/fleet";
import {
  SHOWCASE_CAREER_SEED,
  FRESH_CAREER_SEED,
  createFreshCareerProfile,
  createShowcaseCareerProfile,
  sanitizeProfile,
} from "../src/profile";
import { HIRABLE_DRIVERS } from "../src/career/phase6";

describe("Phase 12 WP12.4: UI scroll viewports, 3D cargo thumbnails & career/fleet integrity", () => {
  it("scroll clipping evaluator hides rows straddling the viewport bottom/top edges", () => {
    const items = [
      { top: 0, bottom: 40 },
      { top: 44, bottom: 84 },
      { top: 88, bottom: 128 }, // straddles 110 bottom edge
      { top: 132, bottom: 172 }, // fully below viewport
    ];
    const res = computeClippedScrollItems(items, 0, 110, 1);
    assert.deepEqual(res.hidden, [2]);
    assert.equal(res.visible, 2);
    const atBottom = computeClippedScrollItems(items, 64, 176, 1);
    assert.deepEqual(atBottom.hidden, [1]); // item 1 straddles top edge
    assert.equal(atBottom.visible, 2);
  });

  it("scroll clipping evaluator ignores zero-height rows and tolerates sub-pixel edges", () => {
    const items = [
      { top: 0, bottom: 50 },
      { top: 50.4, bottom: 90 },
      { top: 90, bottom: 90 },
      { top: 100, bottom: 150 },
    ];
    const res = computeClippedScrollItems(items, 0, 102.5, 1.0);
    assert.deepEqual(res.hidden, [3]);
    assert.equal(res.visible, 2);
  });

  it("boot 3D cargo/trailer thumbnail specs cover the 5 required prefabs at 128x72", () => {
    assert.equal(CARGO_THUMB_WIDTH, 128);
    assert.equal(CARGO_THUMB_HEIGHT, 72);
    assert.deepEqual([...REQUIRED_CARGO_THUMB_KEYS].sort(), ["container", "reefer", "timber", "tipper", "wind_blade"]);
    for (const key of REQUIRED_CARGO_THUMB_KEYS) {
      assert.ok(key.length >= 3);
    }
    const stats = getCargoThumbCacheStats();
    assert.equal(stats.width, 128);
    assert.equal(stats.height, 72);
    assert.deepEqual([...stats.requiredKeys], [...REQUIRED_CARGO_THUMB_KEYS]);
  });

  it("maps trailers/cargo/modifiers deterministically to the matching thumbnail prefab", () => {
    assert.equal(cargoThumbKeyFor("container", "花蓮港40呎貨櫃", "40ft Container"), "container");
    assert.equal(cargoThumbKeyFor("reefer", "冷凍漁獲", "Chilled seafood"), "reefer");
    assert.equal(cargoThumbKeyFor("tipper", "砂石", "Gravel aggregate"), "tipper");
    assert.equal(cargoThumbKeyFor("iso_tank", "化學溶劑", "ISO tank"), "tank");
    assert.equal(cargoThumbKeyFor("flatbed", "風機葉片超限大件", "Wind turbine blade"), "wind_blade");
    assert.equal(cargoThumbKeyFor("flatbed", "風塔葉片", "Wind blade oversize"), "wind_blade");
    assert.equal(cargoThumbKeyFor("flatbed", "綁帶原木", "Strapped timber"), "timber");
  });

  it("thumbnail cache stats expose render counts without throwing in Node (no DOM)", () => {
    const stats = getCargoThumbCacheStats();
    // Calls are idempotent and expose all required key slots.
    const stats2 = getCargoThumbCacheStats();
    assert.deepEqual(stats2.requiredKeys, stats.requiredKeys);
    assert.equal(stats2.width, 128);
    assert.ok("renderCounts" in stats2 && "byteLengths" in stats2);
  });

  it("garage capacity constant is 3 bays per garage (3 garages = 9 total slots)", () => {
    assert.equal(GARAGE_CAPACITY_SLOTS, 3);
    assert.equal(MAX_GARAGE_SLOTS, 3);
    assert.equal(totalOwnedGarageSlots(["hualien", "yuli", "taitung"], { hualien: 3, yuli: 2, taitung: 1 }), 9);
    assert.equal(totalOwnedGarageSlots(["hualien", "yuli"], { hualien: 1, yuli: 1 }), 6);
    assert.equal(totalOwnedGarageSlots([], {}), 0);

    const owned: string[] = [];
    const slots: Record<string, number> = {};
    let money = 3_000_000;
    for (const id of ["hualien", "yuli", "taitung"]) {
      const buy = purchaseRegionalGarage(owned, slots, money, id);
      assert.equal(buy.ok, true);
      money = buy.moneyAfterNT;
    }
    assert.equal(slots.hualien, 1);
    const up = upgradeRegionalGarage(owned, slots, money, "hualien");
    assert.equal(up.ok, true);
    assert.equal(up.slotsAfter, 2);
  });

  it("resolver enforces activeDispatchedDrivers <= ownedFleetTrucks (4 drivers / 3 tractors → 1 Standby)", () => {
    const drivers = HIRABLE_DRIVERS.slice(0, 4).map((d, i) => ({
      ...d,
      garageId: i < 2 ? "hualien" : "yuli",
      slotIndex: i < 2 ? i : i - 2,
      // duplicate truck on 4th driver simulates the old double-shift bug
      truckModel: (i < 3 ? ["formosa_460", "alishan_540", "pacific_king_620"][i] : "pacific_king_620") as const,
    }));
    const phase6 = {
      ownedGarages: ["hualien", "yuli"],
      garageSlots: { hualien: 3, yuli: 3 },
      trucksOwned: ["formosa_460", "alishan_540", "pacific_king_620"] as const,
      hiredDrivers: drivers,
    };
    const plan = resolveFleetDispatchAssignments(phase6 as never);
    assert.equal(plan.size, 3);
    assert.equal(countActiveDispatchedDrivers(phase6 as never), 3);
    const day = simulateFleetDayLedger(phase6 as never, 0);
    assert.equal(day.totals.activeDrivers, 4);
    assert.equal(day.totals.assignedDrivers, 3);
    assert.equal(day.totals.activeDispatchedDrivers, 3);
    assert.equal(day.totals.standbyDrivers, 1);
    assert.equal(day.totals.ownedFleetTrucks, 3);
    assert.ok(day.totals.activeDispatchedDrivers <= day.totals.ownedFleetTrucks);
    const standby = day.drivers.filter((r) => !r.assigned);
    assert.equal(standby.length, 1);
    assert.match(standby[0].routeLabelZh, /待命|Standby/);
    assert.equal(standby[0].grossIncomeNT, 0);
    assert.equal(standby[0].fuelCostNT, 0);
    assert.equal(standby[0].netProfitNT, 0);
  });

  it("fleet truck lookup never double-assigns a tractor and rejects in-use truck assignment", () => {
    const drivers = HIRABLE_DRIVERS.slice(0, 2).map((d, i) => ({
      ...d,
      garageId: "hualien",
      slotIndex: i,
      truckModel: i === 0 ? ("formosa_460" as const) : undefined,
    }));
    assert.equal(findFreeFleetTruck(["formosa_460"], drivers, drivers[1].id), null);
    const res = assignDriverTruck(["formosa_460"], drivers, drivers[1].id, "formosa_460");
    assert.equal(res.ok, false);
    assert.equal(res.reason, "truck_in_use");
    const autoRes = autoAssignDriver(["hualien"], { hualien: 3 }, ["formosa_460"], drivers, drivers[1].id);
    assert.ok(autoRes);
    assert.equal(drivers[1].truckModel, undefined);
  });

  it("monthly fleet projection carries dispatch invariant fields", () => {
    const phase6 = {
      ownedGarages: ["hualien"],
      garageSlots: { hualien: 3 },
      trucksOwned: ["formosa_460"] as const,
      hiredDrivers: HIRABLE_DRIVERS.slice(0, 2).map((d, i) => ({
        ...d, garageId: "hualien", slotIndex: i, truckModel: "formosa_460" as const,
      })),
    };
    const month = projectFleetMonthLedger(phase6 as never, 0);
    assert.equal(month.ownedFleetTrucks, 1);
    assert.ok(month.activeDispatchedDrivers <= 1);
    assert.ok(month.standbyDrivers >= 0);
  });

  it("fresh career init is isolated at Lv.1 / NT$5,000 / 0 trips / 0s playtime", () => {
    const fresh = createFreshCareerProfile();
    assert.equal(fresh.career.level, FRESH_CAREER_SEED.level);
    assert.equal(fresh.money, FRESH_CAREER_SEED.moneyNT);
    assert.equal(fresh.lifetime.deliveries, FRESH_CAREER_SEED.deliveries);
    assert.equal(fresh.lifetime.playTimeSec, FRESH_CAREER_SEED.playTimeSec);
    assert.equal(fresh.phase6.ownedGarages.length, 0);
    assert.equal(fresh.phase6.trucksOwned.length, 1);
    assert.equal(fresh.phase6.bank.loanPrincipalNT, 0);
  });

  it("showcase seed is coherent mid-career (Lv.6, >=18 deliveries, >=15600s, principal > 0, 9 slots)", () => {
    const show = createShowcaseCareerProfile();
    assert.equal(show.career.level, SHOWCASE_CAREER_SEED.level);
    assert.equal(show.career.level, 6);
    assert.equal(show.money, 3_486_500);
    assert.ok(show.lifetime.deliveries >= 18);
    assert.ok(show.lifetime.playTimeSec >= 15_600);
    assert.ok(show.phase6.bank.loanPrincipalNT > 0);
    assert.equal(show.phase6.ownedGarages.length, 3);
    for (const id of ["hualien", "yuli", "taitung"]) assert.equal(show.phase6.garageSlots[id], 3);
    assert.equal(totalOwnedGarageSlots(show.phase6.ownedGarages, show.phase6.garageSlots), 9);
    assert.ok(show.phase6.hiredDrivers.length <= show.phase6.trucksOwned.length);
    const day = simulateFleetDayLedger(show.phase6, 0);
    assert.equal(day.totals.assignedDrivers, show.phase6.hiredDrivers.length);
    assert.equal(day.totals.standbyDrivers, 0);
  });

  it("showcase seed survives profile sanitization without reverting to Lv.1/0 趟", () => {
    const show = createShowcaseCareerProfile();
    const round = sanitizeProfile(JSON.parse(JSON.stringify(show)));
    assert.equal(round.career.level, 6);
    assert.equal(round.money, 3_486_500);
    assert.ok(round.lifetime.deliveries >= 18);
    assert.ok(round.lifetime.playTimeSec >= 15_600);
    assert.deepEqual(round.phase6.garageSlots, { hualien: 3, yuli: 3, taitung: 3 });
    assert.equal(round.phase6.ownedGarages.length, 3);
    assert.equal(round.phase6.hiredDrivers.length, 4);
    assert.equal(round.phase6.trucksOwned.length, 4);
  });
});
