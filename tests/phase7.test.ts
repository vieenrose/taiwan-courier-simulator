import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  computeContractPay,
  computeDeliverySettlement,
  defaultSkillRanks,
  requiredLevelForModifierList,
} from "../src/career/economy";
import {
  CORRIDOR_CROSSING_PAIRS,
  CORRIDOR_DEPOT_ORDER,
  generateMultiLegRoute,
} from "../src/career/phase6";
import { generateFreightMarket } from "../src/career/freightMarket";
import { getEastTaiwanMap } from "../src/world/eastTaiwanMap";
import { PavingMask, shouldDiscardFoliage } from "../src/world/pavingMask";
import { TerrainField } from "../src/world/terrainField";
import { isDockingTriggerAligned, getDepotBays } from "../src/career/dockingController";
import {
  sanitizeProfile,
  defaultProfile,
  ProfileStore,
  validateProfileJson,
  profileChecksum,
  PROFILE_VERSION,
} from "../src/profile";
import {
  atmospherePhaseName,
  ATMOSPHERE_KEYFRAMES,
  computeSkyAtmosphere,
} from "../src/sky";
import {
  compassHeadingFromForward,
  compassCardinalFromHeading,
  worldForwardFromYaw,
} from "../src/engine/coords";
import { getTruckModel, TRUCK_MODELS } from "../src/career/phase6";

const MAP = getEastTaiwanMap();
const DEPOTS = MAP.depots;
const fakeDist = (a: string, b: string) => 9000 + ((a.charCodeAt(0) * 31 + b.charCodeAt(0) * 17) % 900);

describe("Phase 7: uncapped ETS2 multiplicative contract payout", () => {
  it("removes the NT$ 38,000 cap and pays long 4-leg urgent contracts materially more than short 1-leg hauls", () => {
    const short = computeContractPay({
      distanceKmShown: 18, cargoMassTonnes: 14, mode: "quick",
      modifiers: [], skills: defaultSkillRanks(), legCount: 1,
    });
    const fourLegUrgent = computeContractPay({
      distanceKmShown: 92, cargoMassTonnes: 30, mode: "freight",
      modifiers: ["urgent", "fragile"], skills: defaultSkillRanks(), legCount: 4,
    });
    assert.ok(fourLegUrgent.basePayNT > 38000, `expected uncapped > NT$38k, got ${fourLegUrgent.basePayNT}`);
    assert.ok(fourLegUrgent.estimatedPayNT > short.estimatedPayNT * 3.5,
      `4-leg long urgent ${fourLegUrgent.estimatedPayNT} should far exceed short ${short.estimatedPayNT}`);

    // Formula components: formula = (Base + km*Rate) * M_market * (1 + B_legs + B_urgent + B_fragile + B_level)
    const base1 = computeContractPay({
      distanceKmShown: 50, cargoMassTonnes: 20, mode: "freight",
      modifiers: ["urgent"], skills: defaultSkillRanks(), legCount: 1,
    });
    const base3 = computeContractPay({
      distanceKmShown: 50, cargoMassTonnes: 20, mode: "freight",
      modifiers: ["urgent"], skills: defaultSkillRanks(), legCount: 3,
    });
    assert.ok(base3.basePayNT > base1.basePayNT * 1.3, "extra legs must add +20% per leg multiplicatively");
    const fragile = computeContractPay({
      distanceKmShown: 50, cargoMassTonnes: 20, mode: "freight",
      modifiers: ["fragile"], skills: defaultSkillRanks(), legCount: 1,
    });
    const cold = computeContractPay({
      distanceKmShown: 50, cargoMassTonnes: 20, mode: "freight",
      modifiers: ["coldChain"], skills: defaultSkillRanks(), legCount: 1,
    });
    const oversize = computeContractPay({
      distanceKmShown: 50, cargoMassTonnes: 20, mode: "freight",
      modifiers: ["heavy", "oversize"], skills: defaultSkillRanks(), legCount: 1,
    });
    const plain = computeContractPay({
      distanceKmShown: 50, cargoMassTonnes: 20, mode: "freight",
      modifiers: [], skills: defaultSkillRanks(), legCount: 1,
    });
    assert.ok(oversize.basePayNT > cold.basePayNT && cold.basePayNT > plain.basePayNT);
    assert.ok(fragile.basePayNT > plain.basePayNT);
    assert.equal(requiredLevelForModifierList(["heavy", "oversize"]), 6);

    // Easy pull tier now awards +25 XP per Phase 7 spec
    const set = computeDeliverySettlement({
      basePayNT: 20000, skillBonusNT: 0, baseXp: 100, mode: "freight", modifiers: [],
      dockingTier: "easy_pull", perfectDock: false, elapsedSec: 100, parTimeSec: 200,
      urgentDeadlineSec: null, cargoDamagePct: 0, fatiguePct: 0, finesNT: 0,
    });
    assert.equal(set.dockingXp, 25);
    assert.equal(set.dockingBonusNT, 0);
  });
});

describe("Phase 7: monotonic corridor multi-leg routing", () => {
  const posOf = (id: string): { c: "east" | "west"; i: number } | null => {
    for (const c of ["east", "west"] as const) {
      const i = CORRIDOR_DEPOT_ORDER[c].indexOf(id);
      if (i >= 0) return { c, i };
    }
    return null;
  };
  const isLegalCrossing = (a: string, b: string) =>
    CORRIDOR_CROSSING_PAIRS.some(([x, y]) => (a === x && b === y) || (a === y && b === x));

  it("always traverses sorted monotonic stops along 台9/台11 and crosses the Coastal Range at most once", () => {
    let checked = 0;
    for (const start of DEPOTS) {
      for (let seed = 1; seed <= 24; seed++) {
        const legs = generateMultiLegRoute({
          depots: DEPOTS, getRouteDistanceM: fakeDist, seed: seed * 131 + start.id.length,
          legCount: 2 + (seed % 3), startDepotId: start.id,
        });
        if (legs.length === 0) continue;
        checked++;
        assert.ok(legs.length >= 2 && legs.length <= 4);
        let dir: 1 | -1 | 0 = 0;
        let crossings = 0;
        for (const leg of legs) {
          const a = posOf(leg.fromId)!;
          const b = posOf(leg.toId)!;
          assert.ok(a && b, "unknown depot in leg");
          assert.ok(new Set([leg.fromId, leg.toId]).size === 2);
          if (a.c === b.c) {
            const d = Math.sign(b.i - a.i);
            assert.notEqual(d, 0, `zero-index leg ${leg.fromId}->${leg.toId}`);
            if (dir === 0) dir = d as 1 | -1;
            assert.equal(d, dir, `non-monotonic leg ${leg.fromId}->${leg.toId} in chain ${legs.map((l) => l.fromId + ">" + l.toId).join(",")}`);
          } else {
            crossings++;
            assert.equal(crossings, 1, "must cross Coastal Range at most once");
            assert.ok(isLegalCrossing(leg.fromId, leg.toId), `illegal crossing ${leg.fromId}->${leg.toId}`);
            // After crossing, continuation must respect the same general N/S direction.
            // Cross-corridor indices can be equal (e.g. 成功 east idx 2 ↔ 玉里 west idx 2),
            // in which case the true travel direction is established by the next same-corridor leg.
            if (dir === 0 && b.i !== a.i) dir = b.i > a.i ? 1 : -1;
          }
        }
        // Consecutive legs chain cleanly
        for (let i = 1; i < legs.length; i++) assert.equal(legs[i].fromId, legs[i - 1].toId);
      }
    }
    assert.ok(checked > 100, `expected many generated chains, got ${checked}`);
  });

  it("pins 3–4 locked high-level teaser jobs at the board with explicit bilingual unlock badges", () => {
    const board = generateFreightMarket({
      depots: DEPOTS, getRouteDistanceM: fakeDist, skills: defaultSkillRanks(), seed: 777, count: 16,
    });
    const teasers = board.filter((c) => c.lockedTeaser);
    assert.ok(teasers.length >= 3 && teasers.length <= 4, `teasers=${teasers.length}`);
    for (const t of teasers) {
      assert.ok((t.requiredLevel ?? 1) >= 8, `teaser level ${t.requiredLevel}`);
      assert.ok((t.unlockBadge ?? "").includes(`Lv.${t.requiredLevel}`));
      assert.ok(/[\u4e00-\u9fff]/.test(t.unlockBadge ?? ""), "badge must include Traditional Chinese");
      assert.ok(t.estimatedPayNT > 50000, `teaser pay should be aspirational: ${t.estimatedPayNT}`);
    }
    const normal = board.filter((c) => !c.lockedTeaser);
    assert.ok(normal.length >= 12);
    assert.ok(teasers[teasers.length - 1].requiredLevel! >= teasers[0].requiredLevel!);
  });
});

describe("Phase 7: HUD compass, profile sync, saves checksum & slot summaries", () => {
  it("compass heading comes from chassis forward vector (stopped south-facing truck shows S, not N)", () => {
    const southFwd = worldForwardFromYaw(Math.PI);
    assert.ok(Math.abs(southFwd.x) < 1e-6 && southFwd.z < -0.99);
    const degS = compassHeadingFromForward(southFwd.x, southFwd.z);
    assert.ok(Math.abs(degS - 180) < 0.01, `south heading ${degS}`);
    assert.equal(compassCardinalFromHeading(degS), "S");
    assert.equal(compassCardinalFromHeading(compassHeadingFromForward(0, 1)), "N");
    assert.equal(compassCardinalFromHeading(compassHeadingFromForward(1, 0)), "E");
    assert.equal(compassCardinalFromHeading(compassHeadingFromForward(-1, 0)), "W");
  });

  it("sanitize derives level from XP (kills Lv.13 · 0 deliveries · NT$5,000 desync), validates checksum, protects active slot & sums stats", () => {
    const stale = sanitizeProfile({
      version: 3, money: 5000,
      lifetime: { deliveries: 0, totalEarningsNT: 0, totalDistanceKm: 0 },
      career: { xp: 0, level: 13, skillPoints: 12, skills: {} },
    });
    assert.equal(stale.career.level, 1);
    assert.equal(stale.money, 5000);
    assert.equal(stale.lifetime.deliveries, 0);

    const p = defaultProfile();
    assert.equal(p.version, PROFILE_VERSION);
    assert.equal(p.lifetime.playTimeSec, 0);
    const payload = { ...p, money: 123456 };
    const good = JSON.stringify({ ...payload, checksum: profileChecksum(payload) });
    assert.equal(validateProfileJson(good).ok, true);
    const tampered = JSON.stringify({ ...payload, money: 999999, checksum: profileChecksum(payload) });
    const v = validateProfileJson(tampered);
    assert.equal(v.ok, false);
    assert.ok((v.error ?? "").includes("Checksum") || (v.error ?? "").includes("校驗"));
    assert.equal(validateProfileJson("{bad json").ok, false);
    assert.equal(validateProfileJson(JSON.stringify({ version: 99, money: 1 })).ok, false);

    // ProfileStore active-slot deletion protection + slot summary fields
    const store = new Map<string, string>();
    (globalThis as Record<string, unknown>).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, val: string) => { store.set(k, val); },
      removeItem: (k: string) => { store.delete(k); },
    };
    const ps = new ProfileStore();
    ps.data.money = 43210;
    ps.data.lifetime.deliveries = 5;
    ps.data.lifetime.playTimeSec = 3720;
    ps.data.phase6.ownedGarages = ["hualien"];
    ps.save();
    assert.equal(ps.deleteSlot(ps.activeSlotId), false, "active slot deletion must be blocked");
    const id2 = ps.createSlot("Second Career");
    ps.data.money = 7777;
    ps.data.lifetime.playTimeSec = 125;
    ps.save();
    assert.equal(ps.deleteSlot(id2), false, "active second slot deletion also blocked");
    const sums = ps.listSlotSummaries();
    const s2 = sums.find((s) => s.id === id2)!;
    assert.ok(s2 && s2.active && s2.money === 7777 && s2.playTimeSec === 125 && "garageCount" in s2 && "currentTruckModel" in s2);

    // switch back to default, then delete non-active second slot succeeds
    assert.equal(ps.loadSlot("default"), true);
    const sums2 = ps.listSlotSummaries();
    const sDef = sums2.find((s) => s.id === "default")!;
    assert.equal(sDef.deliveries, 5);
    assert.equal(sDef.garageCount, 1);
    assert.equal(sDef.playTimeSec, 3720);
    assert.equal(ps.deleteSlot(id2), true);
    assert.equal(ps.deleteSlot("default"), false, "active slot remains protected even when last");
    delete (globalThis as Record<string, unknown>).localStorage;
  });

  it("truck models expose distinct progression metadata & heavier tiers have more torque", () => {
    assert.ok(TRUCK_MODELS.length >= 4);
    assert.ok(getTruckModel("pacific_king_620").torqueNm > getTruckModel("formosa_460").torqueNm);
  });
});

describe("Phase 7: real elevation profiles, paving mask & foliage exclusion", () => {
  it("restores realistic 台9/台11 elevation profiles and coastal headlands while keeping grades <= 9.5%", () => {
    const depotY = (id: string) => DEPOTS.find((d) => d.id === id)!.elevation;
    assert.ok(Math.abs(depotY("hualien") - 15) <= 3, `Hualien ${depotY("hualien")}`);
    assert.ok(Math.abs(depotY("fenglin") - 95) <= 8, `Fenglin ${depotY("fenglin")}`);
    assert.ok(Math.abs(depotY("guangfu") - 130) <= 8, `Guangfu ${depotY("guangfu")}`);
    assert.ok(Math.abs(depotY("yuli") - 140) <= 8, `Yuli ${depotY("yuli")}`);
    assert.ok(depotY("chishang") >= 262 && depotY("chishang") <= 278, `Chishang ${depotY("chishang")}`);
    assert.ok(Math.abs(depotY("taitung") - 20) <= 4, `Taitung ${depotY("taitung")}`);
    const ruisui = MAP.graph.getNode("n_ruisui_n")!;
    assert.ok(Math.abs(ruisui.elevation - 220) <= 5, `Ruisui terrace ${ruisui.elevation}`);
    const yanliao = MAP.graph.getNode("n_yanliao")!;
    assert.ok(yanliao.elevation >= 35, `Coastal headland 鹽寮 ${yanliao.elevation}`);
    for (const e of MAP.graph.edges) assert.ok(e.maxGrade <= 0.095, `${e.id} grade ${(e.maxGrade * 100).toFixed(1)}%`);
    // Terrain valley floor follows the Rift Valley terraces (not flat 22 m)
    const field = new TerrainField(MAP);
    assert.ok(field.getTerrainHeight(-1980, 3000) > 70, "Fenglin valley terrace must not be flat 22 m");
    assert.ok(field.getTerrainHeight(-1920, -2500) > 220, "Chishang valley terrace must be elevated");
  });

  it("occupancy mask marks roads, depot pads, fuel pads, town sidewalks as paved and rejects foliage there + trees >40°", () => {
    const field = new TerrainField(MAP);
    const mask = new PavingMask(MAP, field);
    // Road centre + shoulder buffer
    const edge = MAP.graph.getEdge("e_ta11_yanliao_fengbin")!;
    const smp = MAP.graph.sampleEdgeAtS(edge, edge.length * 0.4);
    assert.equal(mask.isPaved(smp.x, smp.z), true);
    const shoulderPtX = smp.x + smp.rx * (edge.asphaltHalfWidth + edge.shoulderWidth + 1.0);
    const shoulderPtZ = smp.z + smp.rz * (edge.asphaltHalfWidth + edge.shoulderWidth + 1.0);
    assert.equal(mask.isPaved(shoulderPtX, shoulderPtZ), true);
    // Depot concrete pad
    const hualien = DEPOTS[0];
    assert.equal(mask.isPaved(hualien.zoneCenter.x, hualien.zoneCenter.z), true);
    // Fuel station pad
    const fs = MAP.fuelStations[0];
    assert.equal(mask.isPaved(fs.x, fs.z), true);
    // Open valley field away from pavements is NOT paved
    assert.equal(mask.isPaved(-2350, 2350), false);
    // Foliage exclusion predicate
    assert.equal(shouldDiscardFoliage(mask, smp.x, smp.z, 2, true), true);
    assert.equal(shouldDiscardFoliage(mask, smp.x, smp.z, 2, false), true);
    assert.equal(shouldDiscardFoliage(mask, -2350, 2350, 12, false), false);
    assert.equal(shouldDiscardFoliage(mask, -2350, 2350, 52, true), true, "trees > 40° cliff must be excluded");
    assert.equal(shouldDiscardFoliage(mask, -2350, 2350, 52, false), false, "grass predicate only excludes steep for trees");
    assert.ok(mask.occupiedCellCount > 10000);
  });

  it("3D bay trigger turns green only within ±0.4 m lateral and ±5° heading", () => {
    const dep = DEPOTS[0];
    const { skilledBay } = getDepotBays(dep);
    const base = { localX: 0, localZ: 0, yawDiffDeg: 0 };
    assert.equal(isDockingTriggerAligned(base), true);
    assert.equal(isDockingTriggerAligned({ ...base, localX: 0.39 }), true);
    assert.equal(isDockingTriggerAligned({ ...base, localX: 0.45 }), false);
    assert.equal(isDockingTriggerAligned({ ...base, yawDiffDeg: 4.9 }), true);
    assert.equal(isDockingTriggerAligned({ ...base, yawDiffDeg: 5.2 }), false);
    assert.equal(isDockingTriggerAligned({ ...base, localZ: 3 }), false);
    assert.equal(isDockingTriggerAligned(null), false);
    void skilledBay;
  });
});

describe("Phase 7: 5-keyframe dynamic atmosphere clock", () => {
  it("names Dawn / Noon / Golden Hour / Dusk / Night across the 24h clock", () => {
    assert.equal(atmospherePhaseName(6.0), "Dawn");
    assert.equal(atmospherePhaseName(12.5), "Noon");
    assert.equal(atmospherePhaseName(16.9), "Golden Hour");
    assert.equal(atmospherePhaseName(18.4), "Dusk");
    assert.equal(atmospherePhaseName(22.0), "Night");
    assert.equal(atmospherePhaseName(2.0), "Night");
    assert.ok(ATMOSPHERE_KEYFRAMES.length >= 8);
    // Atmosphere still satisfies deep night / bright noon contrast
    const noon = computeSkyAtmosphere(12.5);
    const night = computeSkyAtmosphere(22);
    const golden = computeSkyAtmosphere(16.9);
    assert.ok(noon.dayFactor > 0.95 && night.dayFactor < 0.05);
    assert.ok(golden.skyTint.r > golden.skyTint.b, "golden hour must be warm-tinted");
    assert.ok(noon.fogColor.r > night.fogColor.r * 5);
  });
});
