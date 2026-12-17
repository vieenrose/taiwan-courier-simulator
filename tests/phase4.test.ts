import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { getEastTaiwanMap } from "../src/world/eastTaiwanMap";
import { TRAILER_VARIANT_LIST, trailerVariantForCargo } from "../src/truck/trailerVariants";
import {
  EAST_TAIWAN_CARGOS,
  generateFreightMarket,
  filterAndSortContracts,
  DEFAULT_MARKET_FILTER,
} from "../src/career/freightMarket";
import {
  getDepotBays,
  evaluateDocking,
  getTrailerCenterWorld,
} from "../src/career/dockingController";
import {
  computeContractPay,
  computeDeliverySettlement,
  applyXpAward,
  defaultSkillRanks,
  ecoFuelConsumptionMultiplier,
  ecoFuelPriceNTperLitre,
  fragileDamageMultiplier,
  computeRoadExploration,
} from "../src/career/economy";
import {
  defaultGarageState,
  buildPowertrainSpec,
  buyOrEquipEngine,
  buyOrEquipGearbox,
  buyOrEquipPaint,
  buyOrToggleAccessory,
} from "../src/career/garage";
import { sanitizeProfile, PROFILE_VERSION, DEFAULT_KEYBINDS } from "../src/profile";
import { VehiclePhysics } from "../src/physics/vehiclePhysics";
import { computeIdmAccel, laneOffsetForClass } from "../src/world/trafficSystem";
import { TrafficLightController, SIGNALIZED_JUNCTION_IDS } from "../src/world/trafficLights";
import { worldForwardFromYaw, worldRightFromYaw } from "../src/engine/coords";

describe("Phase 4: Freight Market & 16 Authentic East Taiwan Cargos", () => {
  it("generates >= 12 valid contracts spanning all 8 depots & all 4 GLB trailers with uncapped ETS2 multiplicative pay", () => {
    const map = getEastTaiwanMap();
    assert.ok(EAST_TAIWAN_CARGOS.length >= 16, `Expected >= 16 cargos, got ${EAST_TAIWAN_CARGOS.length}`);

    // Every catalog cargo must map deterministically to its declared GLB trailer variant
    const catalogVariants = new Set<string>();
    for (const c of EAST_TAIWAN_CARGOS) {
      assert.equal(trailerVariantForCargo(c.cargoZh, c.cargoEn), c.trailer, `Mismatch for ${c.cargoZh}`);
      catalogVariants.add(c.trailer);
    }
    assert.equal(catalogVariants.size, 4, "Catalog must cover all 4 trailer variants");

    const getRouteDistanceM = (a: string, b: string) => {
      const da = map.depots.find((d) => d.id === a)!;
      const db = map.depots.find((d) => d.id === b)!;
      const r = map.graph.findRouteToDepot(da.roadPoint.x, da.roadPoint.z, db, "fastest");
      return r.found ? r.totalLengthM : 2000;
    };

    const contracts = generateFreightMarket({
      depots: map.depots,
      getRouteDistanceM,
      skills: defaultSkillRanks(),
      seed: 2026,
      count: 16,
    });

    assert.ok(contracts.length >= 12, `Expected >= 12 contracts, got ${contracts.length}`);
    const origins = new Set(contracts.map((c) => c.fromId));
    const trailers = new Set(contracts.map((c) => c.trailer));
    const modes = new Set(contracts.map((c) => c.mode));

    assert.equal(origins.size, 8, `Expected all 8 depots represented as origins, got ${origins.size}`);
    // Phase 8 adds the ISO stainless tank trailer variant (as the hazardous Lv.8 teaser contract).
    assert.equal(trailers.size, 5, `Expected all 5 GLB trailers covered, got ${[...trailers].join(",")}`);
    assert.equal(modes.has("freight") && modes.has("quick"), true, "Expected both Freight Market & Quick Jobs");

    for (const c of contracts) {
      assert.ok(TRAILER_VARIANT_LIST.includes(c.trailer));
      assert.ok(c.distanceM >= 1000 && c.distanceKmShown > 5, `Invalid A* distance for ${c.id}`);
      assert.ok(c.basePayNT >= 8000 && c.basePayNT <= 500000, `Out-of-range base pay ${c.basePayNT} for ${c.cargoZh}`);
      assert.ok(c.cargoMassTonnes >= 10 && c.cargoMassTonnes <= 35);
      assert.ok(c.baseXp >= 50);
    }

    // Filtering & Sorting
    const onlyFreight = filterAndSortContracts(contracts, { ...DEFAULT_MARKET_FILTER, mode: "freight", sortBy: "pay" });
    assert.ok(onlyFreight.length >= 6 && onlyFreight.every((c) => c.mode === "freight"));
    for (let i = 1; i < onlyFreight.length; i++) {
      assert.ok(onlyFreight[i - 1].estimatedPayNT >= onlyFreight[i].estimatedPayNT, "Sort by pay descending failed");
    }

    const byMass = filterAndSortContracts(contracts, { ...DEFAULT_MARKET_FILTER, trailer: "tipper", sortBy: "mass" });
    assert.ok(byMass.length >= 1 && byMass.every((c) => c.trailer === "tipper"));
  });
});

describe("Phase 4: DockingEvaluator & 3-Tier Reverse-Bay Docking Math", () => {
  it("classifies outside / partial / aligned / perfect states and awards +90 XP, +30 Perfect & +25% NT$", () => {
    const map = getEastTaiwanMap();
    const dep = map.depots[0];
    const { skilledBay } = getDepotBays(dep);
    const right = worldRightFromYaw(skilledBay.yaw);
    const fwd = worldForwardFromYaw(skilledBay.yaw);

    // 1) Outside (> 5 m away)
    const out = evaluateDocking(skilledBay, skilledBay.centerX + right.x * 6, skilledBay.centerZ + right.z * 6, skilledBay.yaw, 0);
    assert.equal(out.state, "outside");
    assert.equal(out.readyToUncouple, false);
    assert.equal(out.colorHex, "#eef5ff");

    // 2) Partial (within 2 m laterally, slightly crooked)
    const part = evaluateDocking(skilledBay, skilledBay.centerX + right.x * 1.5, skilledBay.centerZ + fwd.z * 2.2, skilledBay.yaw + 0.28, 1.5);
    assert.equal(part.state, "partial");
    assert.equal(part.readyToUncouple, false);
    assert.equal(part.colorHex, "#ffb32c");

    // 3) Aligned (within 0.95m X, 1.75m Z, 7 deg yaw) — moving vs stopped
    const alignedMoving = evaluateDocking(
      skilledBay,
      skilledBay.centerX + right.x * 0.45,
      skilledBay.centerZ + fwd.z * 0.80,
      skilledBay.yaw + (7 * Math.PI) / 180,
      3.0,
    );
    assert.equal(alignedMoving.state, "aligned");
    assert.equal(alignedMoving.readyToUncouple, false, "Must be stopped (<0.8 km/h) to uncouple");

    const alignedStopped = evaluateDocking(
      skilledBay,
      skilledBay.centerX + right.x * 0.45,
      skilledBay.centerZ + fwd.z * 0.80,
      skilledBay.yaw + (7 * Math.PI) / 180,
      0.2,
    );
    assert.equal(alignedStopped.state, "aligned");
    assert.equal(alignedStopped.readyToUncouple, true);
    assert.equal(alignedStopped.perfect, false);
    assert.equal(alignedStopped.colorHex, "#26eb78");

    // 4) Perfect Dock (ideal kingpin -> exact center, yaw <= 4 deg, stopped)
    const tc = getTrailerCenterWorld(skilledBay.idealKingpinX, skilledBay.idealKingpinZ, skilledBay.yaw + (2.5 * Math.PI) / 180);
    const perf = evaluateDocking(skilledBay, tc.x, tc.z, skilledBay.yaw + (2.5 * Math.PI) / 180, 0);
    assert.equal(perf.state, "perfect");
    assert.equal(perf.perfect, true);
    assert.equal(perf.readyToUncouple, true);

    // 5) Settlement bonus math: Skilled Reverse (+25% NT$, +90 XP, +30 Perfect XP) vs Auto-Skip (+0)
    const setSkilled = computeDeliverySettlement({
      basePayNT: 20000,
      skillBonusNT: 1200,
      baseXp: 140,
      mode: "freight",
      modifiers: ["heavy"],
      dockingTier: "skilled_reverse",
      perfectDock: true,
      elapsedSec: 120,
      parTimeSec: 180,
      urgentDeadlineSec: null,
      cargoDamagePct: 0,
      fatiguePct: 0,
      finesNT: 0,
    });
    assert.equal(setSkilled.dockingBonusNT, 5000);
    assert.equal(setSkilled.dockingXp, 90);
    assert.equal(setSkilled.perfectDockXp, 30);
    assert.equal(setSkilled.netPayNT, setSkilled.grossPayNT);
    assert.equal(setSkilled.totalXp, 140 + 90 + 30 + 35);

    const setSkip = computeDeliverySettlement({
      basePayNT: 20000,
      skillBonusNT: 1200,
      baseXp: 140,
      mode: "freight",
      modifiers: ["heavy"],
      dockingTier: "auto_skip",
      perfectDock: false,
      elapsedSec: 120,
      parTimeSec: 180,
      urgentDeadlineSec: null,
      cargoDamagePct: 0,
      fatiguePct: 0,
      finesNT: 1800,
    });
    assert.equal(setSkip.dockingBonusNT, 0);
    assert.equal(setSkip.dockingXp, 0);
    assert.ok(setSkip.netPayNT > 18000, "Single NT$ 1,800 fine must never wipe out haul payout!");
  });
});

describe("Phase 4: Profile v2 Migration, 5 Skill Trees, Truck Garage & 540/620 hp Hill-Climb Physics", () => {
  it("migrates legacy v1 profiles cleanly to v2 and enforces XP, 5 skill effects & Garage purchases", () => {
    const legacyV1 = {
      version: 1,
      money: 82000,
      lifetime: { deliveries: 4, totalEarningsNT: 64000, totalDistanceKm: 120.5 },
      settings: { volume: 0.55, quality: "high", cabFovDeg: 74 },
      keybinds: { throttle: "KeyW", mute: "KeyN" },
      vehicle: { fuelLitres: 280, truckDamagePct: 4, fatiguePct: 12 },
    };
    const v2 = sanitizeProfile(legacyV1);
    assert.equal(v2.version, PROFILE_VERSION);
    assert.equal(v2.money, 82000);
    assert.equal(v2.lifetime.deliveries, 4);
    assert.equal(v2.settings.quality, "high");
    assert.equal(v2.settings.cabFovDeg, 74);
    assert.equal(v2.keybinds.freightMarket, DEFAULT_KEYBINDS.freightMarket);
    assert.equal(v2.keybinds.garage, DEFAULT_KEYBINDS.garage);
    assert.equal(v2.keybinds.routeAdvisorMode, DEFAULT_KEYBINDS.routeAdvisorMode);
    assert.equal(v2.keybinds.routeAdvisorTab, DEFAULT_KEYBINDS.routeAdvisorTab);
    assert.equal(v2.garage.equippedEngine, "eng_460");
    assert.equal(v2.garage.equippedGearbox, "gb_12");
    assert.ok(v2.career.xp >= 480 && v2.career.level >= 2, "v1 deliveries migrate into career XP/level");

    // XP progression grants skill points
    const prog = applyXpAward(0, 1, 0, 420);
    assert.equal(prog.level, 2);
    assert.equal(prog.levelsGained, 1);
    assert.equal(prog.skillPoints, 1);

    // 5 Skill Effects
    const sk0 = defaultSkillRanks();
    const sk5 = { longDistance: 5, highValue: 5, fragile: 5, urgent: 5, ecoDriving: 5 };
    assert.ok(ecoFuelConsumptionMultiplier(sk5) < ecoFuelConsumptionMultiplier(sk0) - 0.25);
    assert.ok(ecoFuelPriceNTperLitre(sk5) < ecoFuelPriceNTperLitre(sk0));
    assert.ok(fragileDamageMultiplier(sk5, ["fragile"]) < fragileDamageMultiplier(sk0, ["fragile"]) * 0.5);

    const pay0 = computeContractPay({ distanceKmShown: 40, cargoMassTonnes: 22, mode: "freight", modifiers: ["highValue", "fragile"], skills: sk0 });
    const pay5 = computeContractPay({ distanceKmShown: 40, cargoMassTonnes: 22, mode: "freight", modifiers: ["highValue", "fragile"], skills: sk5 });
    assert.ok(pay5.estimatedPayNT > pay0.estimatedPayNT * 1.5, "Maxed skills must substantially boost contract payout");

    // Garage purchase validation
    const garage = defaultGarageState();
    const failBuy = buyOrEquipEngine(garage, 10000, "eng_540");
    assert.equal(failBuy.ok, false);
    assert.equal(failBuy.reason, "insufficient_funds");

    const okBuy = buyOrEquipEngine(garage, 100000, "eng_540");
    assert.equal(okBuy.ok, true);
    assert.equal(okBuy.moneyAfter, 45000);
    assert.equal(garage.equippedEngine, "eng_540");

    const okGb = buyOrEquipGearbox(garage, 45000, "gb_16");
    assert.equal(okGb.ok, true);
    assert.equal(garage.equippedGearbox, "gb_16");

    const okPaint = buyOrEquipPaint(garage, 20000, "pacific_navy");
    assert.equal(okPaint.ok, true);
    assert.equal(garage.equippedPaint, "pacific_navy");

    const okAcc = buyOrToggleAccessory(garage, 20000, "roof_lightbar");
    assert.equal(okAcc.ok, true);
    assert.equal(okAcc.equippedNow, true);
    const toggleOff = buyOrToggleAccessory(garage, okAcc.moneyAfter, "roof_lightbar");
    assert.equal(toggleOff.ok, true);
    assert.equal(toggleOff.costNT, 0);
    assert.equal(toggleOff.equippedNow, false);
  });

  it("proves 540 hp and 620 hp engine upgrades measurably beat stock 460 hp on a +6.5% 28 t hill climb", () => {
    const climb65 = (_x: number, z: number) => z * 0.065;

    const runClimb = (engineId: "eng_460" | "eng_540" | "eng_620", gearboxId: "gb_12" | "gb_16" = "gb_12") => {
      const phys = new VehiclePhysics();
      phys.setPowertrainSpec(buildPowertrainSpec(engineId, gearboxId));
      phys.setCargoMassTonnes(28);
      phys.setPose(0, 0, 0, climb65);
      phys.setSpeedMps(35 / 3.6);
      let snap = phys.getSnapshot();
      for (let i = 0; i < 60 * 28; i++) {
        snap = phys.step(
          1 / 60,
          { throttle: 1, brake: 0, steer: 0, handbrake: false },
          { offroad: false, wrongWay: false, getGroundHeight: climb65 },
        );
      }
      return snap;
    };

    const s460 = runClimb("eng_460", "gb_12");
    const s540 = runClimb("eng_540", "gb_12");
    const s620 = runClimb("eng_620", "gb_16");

    assert.ok(
      s540.speedKmh > s460.speedKmh + 4.5,
      `Expected 540 hp (${s540.speedKmh.toFixed(1)} km/h) to clearly beat stock 460 hp (${s460.speedKmh.toFixed(1)} km/h) on +6.5% 28 t climb`,
    );
    assert.ok(
      s620.speedKmh > s540.speedKmh + 4.0,
      `Expected 620 hp (${s620.speedKmh.toFixed(1)} km/h) to clearly beat 540 hp (${s540.speedKmh.toFixed(1)} km/h) on +6.5% 28 t climb`,
    );
  });
});

describe("Phase 4: IDM Car-Following, Signalized Red-Light Enforcement, Scooters & Road Exploration", () => {
  it("prevents overlap via IDM car-following, stops before red lights, detects red-light violations & offsets scooters to slow lane", () => {
    // 1) IDM car-following: follower approaching a stopped leader at 18 m/s must stop cleanly with gap > minGap
    let pos = 0;
    let speed = 18.0;
    const stopPos = 75.0;
    const minGap = 3.4;
    const dt = 1 / 60;
    for (let step = 0; step < 60 * 14; step++) {
      const gap = stopPos - pos;
      const a = computeIdmAccel(speed, gap, 0, {
        desiredSpeedMps: 18,
        maxAccel: 2.0,
        comfortDecel: 3.0,
        timeHeadwaySec: 1.5,
        minGapM: minGap,
      });
      speed = Math.max(0, speed + a * dt);
      pos += speed * dt;
    }
    const finalGap = stopPos - pos;
    assert.ok(speed < 0.25, `IDM follower should come to a stop, speed=${speed.toFixed(2)} m/s`);
    assert.ok(finalGap >= minGap * 0.85, `IDM follower must preserve safe gap >= ${minGap * 0.85}m, got ${finalGap.toFixed(2)}m`);

    // 2) Scooter slow lane strictly right of standard traffic lane
    const laneW = 3.6;
    const carOff = laneOffsetForClass("sedan", laneW);
    const scooterOff = laneOffsetForClass("scooter", laneW);
    assert.ok(scooterOff > carOff + 1.0, `Scooter slow-lane offset (${scooterOff}) must sit strictly right of cars (${carOff})`);

    // 3) Signalized major intersections (6 junctions) + Red-light violation detection (-NT$ 1,800)
    const map = getEastTaiwanMap();
    const lights = new TrafficLightController(map.graph, SIGNALIZED_JUNCTION_IDS);
    const sum = lights.getSummary();
    assert.equal(sum.junctionCount, 6, "All 6 major junctions must be signalized");
    assert.ok(sum.approachCount >= 16, `Expected >= 16 signalized approaches, got ${sum.approachCount}`);

    // Force Phase Group 0 at n_fengbin to RED (by making Group 1 green)
    const app0 = lights.approaches.find((a) => a.nodeId === "n_fengbin" && a.phaseGroup === 0)!;
    assert.ok(app0, "Expected Group 0 approach at n_fengbin");
    lights.setPhaseOverride("n_fengbin", 1);
    assert.equal(lights.getGroupAspect("n_fengbin", 0), "red");
    assert.equal(lights.getGroupAspect("n_fengbin", 1), "green");

    const fwd = worldForwardFromYaw(app0.travelYaw);
    // Approach before stop bar -> arm tracker
    const evBefore = lights.checkPlayerRedLight(app0.stopX - fwd.x * 8, app0.stopZ - fwd.z * 8, app0.travelYaw, 14, 10);
    assert.equal(evBefore, null);
    // Cross stop bar on RED at 50 km/h -> triggers NT$ 1,800 fine!
    const evCross = lights.checkPlayerRedLight(app0.stopX + fwd.x * 3, app0.stopZ + fwd.z * 3, app0.travelYaw, 14, 10.5);
    assert.ok(evCross !== null && evCross.fineNT === 1800, "Crossing stop bar on RED must trigger NT$ 1,800 fine");
  });

  it("computes unique explored km and exact explored percentage across the East Taiwan RoadGraph", () => {
    const map = getEastTaiwanMap();
    const zero = computeRoadExploration([], map.graph.edges);
    assert.equal(zero.exploredPercent, 0);
    assert.ok(zero.totalKm >= 28 && zero.totalKm <= 36);

    const firstThree = map.graph.edges.slice(0, 3).map((e) => e.id);
    // Duplicates must not inflate percentage
    const partial = computeRoadExploration([...firstThree, firstThree[0]], map.graph.edges);
    assert.equal(partial.exploredEdgeCount, 3);
    assert.ok(partial.exploredPercent > 5 && partial.exploredPercent < 40);

    const all = computeRoadExploration(map.graph.edges.map((e) => e.id), map.graph.edges);
    assert.equal(all.exploredPercent, 100);
    assert.equal(all.exploredEdgeCount, map.graph.edges.length);
  });
});
