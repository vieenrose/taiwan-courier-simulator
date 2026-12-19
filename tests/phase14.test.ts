import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  P14_SHADOW_SPEC,
  P14_RAIN_SPEC,
  P14_OCEAN_SPEC,
  P14_PADDY_SPEC,
  P14_WET_SPEC,
  P14_RECLAIM_SPEC,
  P14_URBAN_SPEC,
  P14_AUDIO_PHYSICS_SPEC,
  P14_CAREER_SPEC,
  isPointInPaddyPolygon,
  countPointsInPaddyPolygons,
  countPointsInFloodedPaddyPolygons,
  wetApronMatchesRoad,
  P14_PHYSICS_TUNING,
  computeUndersteerFactor,
  computeTandemScrub,
  computeDieselSampleMix,
  computeRetarderWhineStage,
} from "../src/world/phase14Specs";
import { WET_PROFILES } from "../src/engine/wetSurfaces";
import {
  DRIVER_SPECIALTIES,
  DRIVER_SPECIALTY_IDS,
  MAX_DRIVER_SPECIALTY_RANK,
  computeDriverSpecialtyModifiers,
  driverSpecialtySummary,
  emptyDriverSpecialtyRanks,
  getDriverSpecialties,
  specialtyTrainingCostNT,
  trainDriverSpecialty,
} from "../src/career/driverSpecialties";
import {
  OWNED_TRAILERS,
  TRAILER_LIVERIES,
  getOwnedTrailerDef,
  getOwnedTrailerState,
  purchaseOwnedTrailer,
  sanitizeOwnedTrailers,
  setOwnedTrailerLivery,
} from "../src/career/trailerFleet";
import { simulateFleetDayLedger, simulateDriverDayRun } from "../src/career/fleet";
import { FLEET_TREND_DAYS, getFleetTrend7Days, recordFleetHistoryDay, renderFleetTrendSvg } from "../src/career/fleetTrend";
import { generateFreightMarket, filterAndSortContracts, DEFAULT_MARKET_FILTER } from "../src/career/freightMarket";
import { defaultSkillRanks } from "../src/career/economy";
import { HIRABLE_DRIVERS } from "../src/career/phase6";
import { createFreshCareerProfile, createShowcaseCareerProfile, sanitizeProfile } from "../src/profile";

describe("Phase 14 Commit 1 gate: zero-draw fixes & budget reclamation specs", () => {
  it("CSM darkness raised into 0.12-0.18 band with tighter cascade-0 bias", () => {
    assert.ok(P14_SHADOW_SPEC.darkness >= 0.12 && P14_SHADOW_SPEC.darkness <= 0.18);
    assert.ok(P14_SHADOW_SPEC.cascade0Bias < 0.0008, "cascade-0 bias tighter than Phase 13");
    assert.ok(P14_SHADOW_SPEC.cascade0NormalBias < 0.04, "cascade-0 normalBias tighter than Phase 13");
    assert.equal(P14_SHADOW_SPEC.cascadeLambda, 0.72, "preserves verify-phase13 cascade lambda invariant");
    assert.ok(P14_SHADOW_SPEC.contactAoTireLift > 0);
  });

  it("rain tuning shrinks oversized drops, feathers wiper arc & clears mirror sightline", () => {
    assert.ok(P14_RAIN_SPEC.maxDropRadiusPx <= 3.6);
    assert.ok(P14_RAIN_SPEC.wiperArcHalfAngleRad >= 0.78);
    assert.ok(P14_RAIN_SPEC.wiperArcFeatherPx >= 6);
    assert.ok(P14_RAIN_SPEC.mirrorZoneClearFraction >= 0.5);
  });

  it("ocean shader adds crossed secondary swell to break 1D corduroy banding", () => {
    assert.equal(P14_OCEAN_SPEC.crossedSwell, true);
    assert.ok(P14_OCEAN_SPEC.swellComponentCount >= 4);
    assert.ok(P14_OCEAN_SPEC.crossedSwellAngleDeg >= 45);
    assert.equal(P14_OCEAN_SPEC.tiledFlatOcean, false);
  });

  it("paddy polygon exclusion rejects trees inside flooded and dry cells", () => {
    const cells = [
      { x: 0, z: 0, halfW: 19, halfD: 13.5, water: true },
      { x: 40, z: 0, halfW: 19, halfD: 13.5, water: false },
    ];
    assert.equal(isPointInPaddyPolygon(0, 0, cells), true);
    assert.equal(isPointInPaddyPolygon(18.5, 12.5, cells), true);
    assert.equal(isPointInPaddyPolygon(20, 0, cells), false);
    const trees = [{ x: 0, z: 0 }, { x: 40, z: 2 }, { x: 100, z: 100 }];
    assert.equal(countPointsInPaddyPolygons(trees, cells), 2);
    assert.equal(countPointsInFloodedPaddyPolygons(trees, cells), 1);
    assert.equal(P14_PADDY_SPEC.treesInsidePaddyPolygons, 0);
  });

  it("wet concrete aprons & shoulders share the wetness uniform response", () => {
    for (const p of [WET_PROFILES.depotConcrete, WET_PROFILES.weatheredConcrete, WET_PROFILES.shoulderGravel]) {
      assert.ok(p.albedoDarkening >= 0.3, `${p.name} soaked darkening`);
    }
    assert.ok(WET_PROFILES.depotConcrete.wetRoughness <= P14_WET_SPEC.apronRoughnessMax);
    assert.ok(WET_PROFILES.depotConcrete.albedoDarkening >= P14_WET_SPEC.apronAlbedoDarkeningMin);
    assert.ok((WET_PROFILES.shoulderGravel.standardSpecBoost ?? 0) >= P14_WET_SPEC.shoulderSpecularBoostMin);
    assert.equal(wetApronMatchesRoad({
      wetness: 1,
      asphaltRoughness: 0.14,
      asphaltAlbedoDarkening: 0.62,
      apronRoughness: 0.12,
      apronAlbedoDarkening: 0.56,
      apronClearcoat: 0.98,
      concreteStandardDarkening: 0.62,
      shoulderStandardDarkening: 0.64,
      shoulderSpecularBoost: 5.15,
    }), true);
    assert.equal(wetApronMatchesRoad({
      wetness: 1,
      asphaltRoughness: 0.14,
      asphaltAlbedoDarkening: 0.62,
      apronRoughness: 0.9,
      apronAlbedoDarkening: 0.95,
      apronClearcoat: 0,
      concreteStandardDarkening: 1,
      shoulderStandardDarkening: 1,
      shoulderSpecularBoost: 1,
    }), false);
  });

  it("reclamation target is a real 35-50 draw / 10-14 material reduction vs 607c405 peak", () => {
    assert.equal(P14_RECLAIM_SPEC.basePeakDraws, 298);
    assert.equal(P14_RECLAIM_SPEC.basePeakMats, 77);
    assert.equal(P14_RECLAIM_SPEC.minDrawsFreed, 35);
    assert.equal(P14_RECLAIM_SPEC.maxDrawsFreed, 50);
    assert.ok(P14_RECLAIM_SPEC.minMatsFreed >= 10 && P14_RECLAIM_SPEC.maxMatsFreed <= 14);
    assert.equal(P14_RECLAIM_SPEC.targetPeakDraws, 300);
    assert.equal(P14_RECLAIM_SPEC.targetPeakMats, 80);
  });
});

describe("Phase 14 WP14.2: multi-sample diesel/retarder audio & tandem scrub physics specs", () => {
  it("speed-dependent understeer reduces yaw authority with speed, load and wetness", () => {
    const low = computeUndersteerFactor({ speedMps: 6, steerAngleRad: 0.08, wetGripFactor: 1, cargoTonnes: 0 });
    const high = computeUndersteerFactor({ speedMps: 24, steerAngleRad: 0.08, wetGripFactor: 1, cargoTonnes: 35 });
    const wet = computeUndersteerFactor({ speedMps: 18, steerAngleRad: 0.08, wetGripFactor: 0.8, cargoTonnes: 20 });
    const dry = computeUndersteerFactor({ speedMps: 18, steerAngleRad: 0.08, wetGripFactor: 1, cargoTonnes: 20 });
    assert.ok(low > 0.9 && low <= 1);
    assert.ok(high < low - 0.15, `high-speed loaded ${high} < low ${low}`);
    assert.ok(wet < dry, "wet road understeer stronger");
    assert.ok(high >= P14_PHYSICS_TUNING.understeerMinFactor);
  });

  it("multi-axle tandem scrub resists tight 90° reversing reversals, stronger when loaded", () => {
    const straight = computeTandemScrub({ coupled: true, speedMps: -1.5, articulationRad: 0, steerAngleRad: 0.6, cargoTonnes: 30 });
    const tight = computeTandemScrub({ coupled: true, speedMps: -1.5, articulationRad: 1.05, steerAngleRad: 0.6, cargoTonnes: 30 });
    const light = computeTandemScrub({ coupled: true, speedMps: -1.5, articulationRad: 0.9, steerAngleRad: 0.55, cargoTonnes: 8 });
    const heavy = computeTandemScrub({ coupled: true, speedMps: -1.5, articulationRad: 0.9, steerAngleRad: 0.55, cargoTonnes: 35 });
    const forward = computeTandemScrub({ coupled: true, speedMps: 1.5, articulationRad: 0.9, steerAngleRad: 0.55, cargoTonnes: 35 });
    const bobtail = computeTandemScrub({ coupled: false, speedMps: -1.5, articulationRad: 1.0, steerAngleRad: 0.6, cargoTonnes: 30 });
    assert.equal(straight.active, false);
    assert.equal(tight.active, true);
    assert.ok(tight.resistanceN > 1200, `tight reversal tandem scrub ${tight.resistanceN}N`);
    assert.ok(heavy.resistanceN > light.resistanceN, "loaded tandem scrub increases");
    assert.ok(tight.resistanceN > forward.resistanceN * 1.8, "reversing scrub dominates forward");
    assert.equal(bobtail.scrub, 0);
    assert.ok(P14_PHYSICS_TUNING.cabRollDamping > 9.2);
  });

  it("idle/mid/load diesel sample mix sums to 1 and shifts load/retarder harmonics by stage", () => {
    for (const [rpm, thr, climb] of [[625, 0, 0], [1300, 0.5, 0.2], [1900, 1, 0.9]] as const) {
      const m = computeDieselSampleMix(rpm, thr, climb);
      assert.ok(Math.abs(m.idle + m.mid + m.load - 1) < 1e-3);
      assert.ok(m.idle >= 0 && m.mid >= 0 && m.load >= 0);
    }
    const idle = computeDieselSampleMix(625, 0, 0);
    const pull = computeDieselSampleMix(1800, 1, 0.8);
    assert.ok(idle.idle > idle.load && pull.load > pull.idle);
    assert.equal(computeRetarderWhineStage(0, 0.8).active, false);
    const s1 = computeRetarderWhineStage(1, 0.8);
    const s3 = computeRetarderWhineStage(3, 0.8);
    assert.ok(s1.active && s3.active);
    assert.ok(s3.mainGain > s1.mainGain);
    assert.ok(s3.hiGain > s1.hiGain && s3.hiGain > s3.loGain);
    assert.ok(s1.loGain > s1.hiGain, "stage 1 emphasizes low harmonic");
  });
});

describe("Phase 14 WP14.1-14.3 specs exist and stay internally consistent", () => {
  it("urban, audio/physics and career specs pin the required feature sets", () => {
    assert.equal(P14_URBAN_SPEC.lowPolyHumanTriCount, 180);
    assert.equal(P14_URBAN_SPEC.lowPolyHumanPoses, 4);
    assert.equal(P14_URBAN_SPEC.enclosedGarageBays, 3);
    assert.equal(P14_URBAN_SPEC.configuratorStudioBackdrop, "enclosed-3bay-garage");
    assert.equal(P14_AUDIO_PHYSICS_SPEC.dieselLayers, 3);
    assert.equal(P14_AUDIO_PHYSICS_SPEC.retarderStages, 3);
    assert.equal(P14_CAREER_SPEC.driverSpecialties, 5);
    assert.equal(P14_CAREER_SPEC.hqTrendDays, 7);
    assert.deepEqual([...P14_CAREER_SPEC.ownedTrailers], ["container40", "reefer", "lowbed"]);
  });
});

describe("Phase 14 WP14.3: driver specialties, owned trailers & 7-day HQ chart", () => {
  it("defines 5 distinct trainable driver specialties with unique perks and costs", () => {
    assert.equal(DRIVER_SPECIALTIES.length, 5);
    assert.deepEqual([...DRIVER_SPECIALTY_IDS], [...P14_CAREER_SPEC.specialtyIds]);
    assert.equal(new Set(DRIVER_SPECIALTIES.map((s) => s.nameZh)).size, 5);
    assert.equal(new Set(DRIVER_SPECIALTIES.map((s) => s.nameEn)).size, 5);
    assert.equal(new Set(DRIVER_SPECIALTIES.map((s) => s.perkZh)).size, 5);
    assert.equal(new Set(DRIVER_SPECIALTIES.map((s) => s.perkEn)).size, 5);
    const summaries = HIRABLE_DRIVERS.map((d) => driverSpecialtySummary(d));
    assert.equal(new Set(summaries).size, HIRABLE_DRIVERS.length, `summaries must be unique: ${summaries.join(" | ")}`);
    assert.ok(summaries.every((s) => s.length > 8 && /[\u4e00-\u9fff]/.test(s)));
    // Every one of the 5 specialties is represented by at least one hirable driver.
    for (const id of DRIVER_SPECIALTY_IDS) {
      assert.ok(HIRABLE_DRIVERS.some((d) => getDriverSpecialties(d)[id] > 0), `${id} represented in roster`);
    }
    const starter = { ...HIRABLE_DRIVERS[0], specialties: emptyDriverSpecialtyRanks(), primarySpecialty: undefined as never };
    assert.equal(trainDriverSpecialty(starter, "bogus", 100_000).reason, "invalid_specialty");
    const r1 = trainDriverSpecialty(starter, "heavyOversize", 100_000);
    assert.equal(r1.ok, true);
    assert.equal(r1.rankBefore, 0);
    assert.equal(r1.rankAfter, 1);
    assert.equal(r1.costNT, specialtyTrainingCostNT(0));
    assert.equal(r1.moneyAfterNT, 100_000 - r1.costNT);
    assert.equal(starter.specialties!.heavyOversize, 1);
    assert.equal(starter.primarySpecialty, "heavyOversize");
    const broke = trainDriverSpecialty(starter, "heavyOversize", 10);
    assert.equal(broke.ok, false);
    assert.equal(broke.reason, "insufficient_funds");
    starter.specialties!.heavyOversize = MAX_DRIVER_SPECIALTY_RANK;
    assert.equal(trainDriverSpecialty(starter, "heavyOversize", 1e9).reason, "max_rank");
  });

  it("specialties dynamically scale dispatch gross/fuel/maint and daily net margins", () => {
    const baseDriver = { ...HIRABLE_DRIVERS[0], id: "drv_spec_test", skill: 3, specialties: emptyDriverSpecialtyRanks(), primarySpecialty: "ecoDriving" as const };
    const basePhase6: any = {
      ownedGarages: ["hualien"], garageSlots: { hualien: 1 },
      trucksOwned: ["formosa_460"],
      hiredDrivers: [{ ...baseDriver, garageId: "hualien", slotIndex: 0, truckModel: "formosa_460" }],
    };
    const baseRow = simulateFleetDayLedger(basePhase6, 0).drivers[0];
    assert.equal(baseRow.specialtyGrossMult, 1);
    assert.equal(baseRow.specialtyFuelMult, 1);
    assert.equal(baseRow.specialtyMaintMult, 1);
    assert.equal(baseRow.specialtyNetDeltaNT, 0);

    const ecDriver = { ...baseDriver, specialties: { ...emptyDriverSpecialtyRanks(), ecoDriving: 5 } };
    const heavy = computeDriverSpecialtyModifiers(
      { ...baseDriver, specialties: { ...emptyDriverSpecialtyRanks(), heavyOversize: 5 } },
      { distanceKm: 80, cargoZh: "橋梁鋼構 H 型鋼", cargoEn: "Structural steel", flags: { heavyOversize: true } },
    );
    const nonHeavy = computeDriverSpecialtyModifiers(
      { ...baseDriver, specialties: { ...emptyDriverSpecialtyRanks(), heavyOversize: 5 } },
      { distanceKm: 80, cargoZh: "池上稻米", cargoEn: "Chishang rice", flags: { heavyOversize: false } },
    );
    assert.ok(heavy.grossMult > 1.25 && heavy.grossMult > nonHeavy.grossMult + 0.2);
    const cold = computeDriverSpecialtyModifiers(
      { ...baseDriver, specialties: { ...emptyDriverSpecialtyRanks(), coldChainUrgent: 4 } },
      { distanceKm: 30, cargoZh: "冷鏈漁獲", cargoEn: "Chilled seafood" },
    );
    assert.ok(cold.distanceMult > 1.05 && cold.grossMult > 1.2 && cold.flags.coldChainUrgent);
    const longMods = computeDriverSpecialtyModifiers(
      { ...baseDriver, specialties: { ...emptyDriverSpecialtyRanks(), longDistance: 5 } },
      { distanceKm: 88, cargoZh: "花蓮 → 玉里" },
    );
    assert.ok(longMods.flags.longDistance && longMods.grossMult > 1.19);
    const eco = computeDriverSpecialtyModifiers(ecDriver, { distanceKm: 60, cargoZh: "一般貨物" });
    assert.ok(eco.fuelMult <= 0.76 && eco.grossMult > 1.07);
    const fragile = computeDriverSpecialtyModifiers(
      { ...baseDriver, specialties: { ...emptyDriverSpecialtyRanks(), fragile: 5 } },
      { distanceKm: 40, cargoZh: "玻璃帷幕易碎品" },
    );
    assert.ok(fragile.maintMult < 0.85 && fragile.grossMult > 1.2);

    const trainedPhase6: any = {
      ...basePhase6,
      hiredDrivers: [{ ...baseDriver, specialties: { ...emptyDriverSpecialtyRanks(), ecoDriving: 5 }, garageId: "hualien", slotIndex: 0, truckModel: "formosa_460" }],
    };
    const trainedLedger = simulateFleetDayLedger(trainedPhase6, 0);
    const trainedRow = trainedLedger.drivers[0];
    assert.ok(trainedRow.fuelCostNT < baseRow.fuelCostNT, "eco rank cuts fuel");
    assert.ok(trainedRow.netProfitNT > baseRow.netProfitNT, "specialty raises net margin");
    assert.ok(trainedRow.specialtyNetDeltaNT > 0 && trainedLedger.totals.specialtyBoostNT > 0);
    assert.equal(trainedRow.netProfitNT, trainedRow.grossIncomeNT - trainedRow.fuelCostNT - trainedRow.driverWageNT - trainedRow.maintenanceNT);
    const unassigned = simulateDriverDayRun({ ...baseDriver, specialties: { ...emptyDriverSpecialtyRanks(), fragile: 3 } }, 0, basePhase6);
    assert.equal(unassigned.assigned, false);
    assert.equal(unassigned.primarySpecialtyZh, "易碎／精密");
    assert.equal(unassigned.specialtyNetDeltaNT, 0);
  });

  it("persists owned trailers, 3 trailer types, 4 liveries & sanitizes old/corrupt saves", () => {
    assert.deepEqual(OWNED_TRAILERS.map((t) => t.id), [...P14_CAREER_SPEC.ownedTrailers]);
    assert.equal(TRAILER_LIVERIES.length, P14_CAREER_SPEC.ownedTrailerLiveries);
    assert.equal(new Set(TRAILER_LIVERIES.map((l) => l.id)).size, 4);
    assert.equal(new Set(TRAILER_LIVERIES.map((l) => l.primaryHex)).size, 4);
    const owned: any[] = [];
    const buy = purchaseOwnedTrailer(owned, 1_000_000, "container40");
    assert.equal(buy.ok, true);
    assert.equal(buy.costNT, getOwnedTrailerDef("container40")!.priceNT);
    assert.equal(buy.moneyAfterNT, 1_000_000 - buy.costNT);
    assert.equal(purchaseOwnedTrailer(owned, 1_000_000, "container40").reason, "already_owned");
    assert.equal(purchaseOwnedTrailer(owned, 100, "reefer").reason, "insufficient_funds");
    assert.equal(purchaseOwnedTrailer(owned, 1_000_000, "not_a_trailer" as never).reason, "invalid_trailer");
    for (const l of TRAILER_LIVERIES) {
      assert.equal(setOwnedTrailerLivery(owned, "container40", l.id).ok, true);
      assert.equal(getOwnedTrailerState(owned, "container40")!.liveryId, l.id);
    }
    assert.equal(setOwnedTrailerLivery(owned, "container40", "bogus").reason, "invalid_livery");
    assert.equal(setOwnedTrailerLivery(owned, "lowbed", TRAILER_LIVERIES[1].id).reason, "not_owned");

    // Sanitizer accepts valid saves, drops duplicates/unknown ids and repairs liveries.
    const dirty = sanitizeOwnedTrailers([
      { id: "container40", liveryId: "bogus" }, { id: "container40", liveryId: "jade_white" },
      { id: "reefer", liveryId: "sunrise_gold" }, "lowbed", { id: "unknown" }, 42,
    ]);
    assert.deepEqual(dirty.map((t) => t.id), ["container40", "reefer", "lowbed"]);
    assert.equal(dirty[0].liveryId, "ronglian_teal");
    assert.equal(dirty[1].liveryId, "sunrise_gold");
    assert.equal((dirty[2] as any).liveryId, "ronglian_teal");
    const fresh = createFreshCareerProfile();
    assert.deepEqual(fresh.phase6.ownedTrailers, []);
    const show = createShowcaseCareerProfile();
    assert.equal(show.phase6.ownedTrailers.length, 3);
    const roundShow = sanitizeProfile(JSON.parse(JSON.stringify(show)));
    assert.deepEqual(roundShow.phase6.ownedTrailers.map((t) => t.id), ["container40", "reefer", "lowbed"]);
    assert.equal(roundShow.phase6.ownedTrailers[1].liveryId, "pacific_navy");
    const oldSave: any = JSON.parse(JSON.stringify(fresh));
    oldSave.phase6.hiredDrivers = [{ id: "drv_old", nameZh: "老司機", nameEn: "Old Driver", wagePerMonthNT: 50000, skill: 4, active: true }];
    oldSave.phase6.ownedTrailers = [{ id: "lowbed", liveryId: "invalid_livery_id" }, { id: "bad" }];
    oldSave.phase6.fleetHistory = [{ dayIndex: 4, grossNT: -5, fuelNT: 1, wageNT: 1, maintNT: 1, netNT: "x" }, { dayIndex: 4, grossNT: 999, fuelNT: 2, wageNT: 2, maintNT: 2, netNT: 993 }, "bad"];
    const clean = sanitizeProfile(oldSave);
    assert.equal(clean.phase6.hiredDrivers[0].specialties![clean.phase6.hiredDrivers[0].primarySpecialty!], 4);
    assert.equal(clean.phase6.ownedTrailers.length, 1);
    assert.equal(clean.phase6.ownedTrailers[0].id, "lowbed");
    assert.equal(clean.phase6.ownedTrailers[0].liveryId, "ronglian_teal");
    assert.equal(clean.phase6.fleetHistory.length, 1);
    assert.equal(clean.phase6.fleetHistory[0].grossNT, 999);
    assert.equal(clean.phase6.fleetHistory[0].netNT, 993);
  });

  it("adds 3 Cargo Market contracts tied to owned trailers and filters them separately", () => {
    const depots = [
      { id: "hualien", nameZh: "花蓮港" }, { id: "chenggong", nameZh: "成功漁港" },
      { id: "yuli", nameZh: "玉里" }, { id: "chishang", nameZh: "池上" },
    ];
    const board = generateFreightMarket({
      depots, getRouteDistanceM: () => 4200,
      skills: defaultSkillRanks(), seed: 1414, count: 16,
    });
    const cargo = board.filter((c) => c.cargoMarket);
    assert.equal(cargo.length, 3);
    assert.deepEqual(cargo.map((c) => c.requiredOwnedTrailerId).sort(), ["container40", "lowbed", "reefer"]);
    for (const c of cargo) {
      const def = getOwnedTrailerDef(c.requiredOwnedTrailerId!)!;
      assert.equal(c.trailer, def.trailerVariant);
      assert.ok((c.requiredTrailerLabelZh ?? "").includes(def.nameZh.slice(0, 4)));
      assert.equal(c.mode, "freight");
      assert.ok(c.estimatedPayNT >= 8000 && c.payPerKmNT > 0);
      assert.equal(c.requiredLevel, c.modifiers.includes("oversize") ? 6 : c.modifiers.includes("coldChain") ? 3 : 2);
    }
    const cargoOnly = filterAndSortContracts(board, { ...DEFAULT_MARKET_FILTER, mode: "cargo" });
    assert.equal(cargoOnly.length, 3);
    assert.ok(cargoOnly.every((c) => c.cargoMarket));
    const freightOnly = filterAndSortContracts(board, { ...DEFAULT_MARKET_FILTER, mode: "freight" });
    assert.ok(freightOnly.length >= 6 && freightOnly.every((c) => c.mode === "freight" && !c.cargoMarket));
    const normalSingles = board.filter((c) => !c.lockedTeaser && !c.cargoMarket && !(c.legs && c.legs.length >= 2));
    const multi = board.filter((c) => c.legs && c.legs.length >= 2);
    assert.ok(normalSingles.length >= 6 && multi.length >= 2);
  });

  it("renders a profile-driven 7-day revenue/fuel/net trend chart and records settled days", () => {
    assert.equal(P14_CAREER_SPEC.hqTrendDays, FLEET_TREND_DAYS);
    const show = createShowcaseCareerProfile();
    const trend = getFleetTrend7Days(show.phase6);
    assert.equal(trend.length, 7);
    assert.equal(trend.filter((d) => d.source === "history").length, 7);
    assert.equal(new Set(trend.map((d) => d.dayIndex)).size, 7);
    assert.ok(trend.every((d) => d.grossNT > 0 && d.fuelNT > 0 && d.netNT > 0));
    assert.ok(new Set(trend.map((d) => d.netNT)).size > 3, "chart values vary across real days");
    const last = trend[trend.length - 1];
    assert.equal(last.netNT, last.grossNT - last.fuelNT - last.wageNT - last.maintNT);
    const svg = renderFleetTrendSvg(trend);
    assert.ok(svg.includes('id="hqTrendSvg"') && svg.includes('data-trend-days="7"') && svg.includes('data-trend-history="7"'));
    assert.equal((svg.match(/data-trend-day=/g) ?? []).length, 7);
    assert.ok(svg.includes(`data-gross="${last.grossNT}"`) && svg.includes(`data-net="${last.netNT}"`));
    const fresh = createFreshCareerProfile();
    const zeroTrend = getFleetTrend7Days(fresh.phase6);
    assert.equal(zeroTrend.length, 7);
    assert.ok(zeroTrend.every((d) => d.grossNT === 0 && d.netNT === 0));
    const zeroSvg = renderFleetTrendSvg(zeroTrend);
    assert.ok(zeroSvg.includes("尚未聘任司機出勤"));

    // Recording a settled ledger day updates/appends history and caps at 30 days.
    const p6: any = { ...fresh.phase6, fleetHistory: [] };
    const ledger = simulateFleetDayLedger(show.phase6, 88);
    recordFleetHistoryDay(p6, ledger);
    assert.equal(p6.fleetHistory.length, 1);
    assert.equal(p6.fleetHistory[0].dayIndex, 88);
    assert.equal(p6.fleetHistory[0].netNT, ledger.totals.netProfitNT);
    recordFleetHistoryDay(p6, ledger);
    assert.equal(p6.fleetHistory.length, 1, "same day updates rather than duplicates");
    p6.fleetHistory = [];
    for (let day = 0; day < 35; day++) {
      recordFleetHistoryDay(p6, { dayIndex: day, totals: { grossIncomeNT: 1000 + day, fuelCostNT: 100, driverWageNT: 200, maintenanceNT: 50, netProfitNT: 650 + day } });
    }
    assert.equal(p6.fleetHistory.length, 30);
    assert.equal(p6.fleetHistory[p6.fleetHistory.length - 1].dayIndex, 34);
    assert.ok(p6.fleetHistory[0].dayIndex >= 5);
  });
});
