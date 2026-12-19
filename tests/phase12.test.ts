import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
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
import {
  createDirectedGuidanceState,
  DIRECTED_GUIDANCE,
  evaluateDirectedGuidance,
} from "../src/world/routeGuidance";
import { getEastTaiwanMap } from "../src/world/eastTaiwanMap";
import { MOTC_SIGNAL_SPEC } from "../src/world/trafficLights";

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


describe("Phase 12 WP12.3: two-vector directed lane GPS & dynamic forward A* auto-rerouting", () => {
  it("suppresses U-turn and reroute timers inside depot/garage apron yards at low speed", () => {
    const st = createDirectedGuidanceState();
    let res = evaluateDirectedGuidance(st, {
      dLane: -0.9, dRoute: -0.9, speedMps: 3.0, signedSpeedMps: -2.0,
      lateralRouteDistM: 40, apronDistanceM: 22,
    }, 0.12);
    assert.equal(res.suppressed, true);
    assert.equal(res.uTurnVisible, false);
    assert.equal(res.wrongSec, 0);
    res = evaluateDirectedGuidance(st, {
      dLane: 0.95, dRoute: -0.9, speedMps: 3.0, signedSpeedMps: 3.0,
      lateralRouteDistM: 40, apronDistanceM: 10, justBound: true,
    }, 0.12);
    assert.equal(res.suppressed, true);
    assert.equal(res.rerouteRequested, false);
    assert.equal(res.offRouteForwardSec, 0);
  });

  it("triggers genuine oncoming-lane wrong-way U-turn only after sustained 0.24 s", () => {
    const st = createDirectedGuidanceState();
    let res = evaluateDirectedGuidance(st, {
      dLane: -0.8, dRoute: -0.8, speedMps: 5.0, signedSpeedMps: 5.0,
      lateralRouteDistM: 1, apronDistanceM: 400,
    }, 0.10);
    assert.equal(res.uTurnVisible, false);
    res = evaluateDirectedGuidance(st, {
      dLane: -0.8, dRoute: -0.8, speedMps: 5.0, signedSpeedMps: 5.0,
      lateralRouteDistM: 1, apronDistanceM: 400,
    }, 0.10);
    assert.equal(res.uTurnVisible, false);
    res = evaluateDirectedGuidance(st, {
      dLane: -0.8, dRoute: -0.8, speedMps: 5.0, signedSpeedMps: 5.0,
      lateralRouteDistM: 1, apronDistanceM: 400,
    }, 0.10);
    assert.equal(res.uTurnVisible, true);
    assert.ok(res.wrongSec >= DIRECTED_GUIDANCE.wrongTriggerSec);
    assert.equal(res.branch, "wrong_way");
  });

  it("triggers sustained reverse U-turn outside aprons and clears when moving forward", () => {
    const st = createDirectedGuidanceState();
    let res = evaluateDirectedGuidance(st, {
      dLane: 1, dRoute: 1, speedMps: 0, signedSpeedMps: -2.2,
      lateralRouteDistM: 0, apronDistanceM: 500,
    }, 0.12);
    assert.equal(res.uTurnVisible, false);
    res = evaluateDirectedGuidance(st, {
      dLane: 1, dRoute: 1, speedMps: 0, signedSpeedMps: -2.2,
      lateralRouteDistM: 0, apronDistanceM: 500,
    }, 0.12);
    assert.equal(res.uTurnVisible, true);
    for (let i = 0; i < 4; i++) {
      res = evaluateDirectedGuidance(st, {
        dLane: 1, dRoute: 1, speedMps: 10, signedSpeedMps: 10,
        lateralRouteDistM: 0, apronDistanceM: 500,
      }, 0.12);
    }
    assert.equal(res.uTurnVisible, false);
    assert.equal(res.wrongSec, 0);
  });

  it("preserves Phase 11 stationary opposite-route U-turn detection", () => {
    const st = createDirectedGuidanceState();
    for (let i = 0; i < 3; i++) {
      evaluateDirectedGuidance(st, {
        dLane: 1, dRoute: -0.95, speedMps: 0, signedSpeedMps: 0,
        lateralRouteDistM: 0, apronDistanceM: 500,
      }, 0.12);
    }
    assert.equal(st.uTurnVisible, true);
    assert.equal(st.branch, "wrong_way");
  });

  it("legal forward off-route travel never shows U-turn and requests forward reroute after 1.5 s", () => {
    const st = createDirectedGuidanceState();
    let res = evaluateDirectedGuidance(st, {
      dLane: 0.95, dRoute: -0.8, speedMps: 10, signedSpeedMps: 10,
      lateralRouteDistM: 1, apronDistanceM: 200,
    }, 0.12);
    assert.equal(res.uTurnVisible, false);
    assert.equal(res.rerouteRequested, false);
    assert.equal(res.branch, "forward_off_route");
    let triggeredAt = -1;
    for (let i = 0; i < 20; i++) {
      res = evaluateDirectedGuidance(st, {
        dLane: 0.95, dRoute: -0.8, speedMps: 10, signedSpeedMps: 10,
        lateralRouteDistM: 1, apronDistanceM: 200,
      }, 0.12);
      assert.equal(res.uTurnVisible, false);
      if (res.rerouteRequested && triggeredAt < 0) triggeredAt = (i + 1) * 0.12;
    }
    assert.ok(triggeredAt >= 1.4 && triggeredAt <= 1.8, `reroute triggered at ${triggeredAt}`);
    // Cooldown prevents immediate re-trigger within 3 s.
    let retrigger = false;
    for (let i = 0; i < 12; i++) {
      res = evaluateDirectedGuidance(st, {
        dLane: 0.95, dRoute: -0.8, speedMps: 10, signedSpeedMps: 10,
        lateralRouteDistM: 1, apronDistanceM: 200,
      }, 0.12);
      if (res.rerouteRequested) retrigger = true;
    }
    assert.equal(retrigger, false);
  });

  it("immediate forward reroute on route-bind settle (dLane >= 0.80, moving) and lateral >18 m off-route", () => {
    const st = createDirectedGuidanceState();
    const res = evaluateDirectedGuidance(st, {
      dLane: 0.9, dRoute: -0.5, speedMps: 8, signedSpeedMps: 8,
      lateralRouteDistM: 2, apronDistanceM: 300, justBound: true,
    }, 0.12);
    assert.equal(res.rerouteRequested, true);
    assert.equal(res.uTurnVisible, false);
    assert.equal(st.rerouteCooldownSec, DIRECTED_GUIDANCE.rerouteCooldownSec);

    const st2 = createDirectedGuidanceState();
    let res2 = evaluateDirectedGuidance(st2, {
      dLane: 0.9, dRoute: 0.9, speedMps: 8, signedSpeedMps: 8,
      lateralRouteDistM: 24, apronDistanceM: 300,
    }, 0.12);
    assert.equal(res2.branch, "forward_off_route");
    assert.equal(res2.rerouteRequested, false);
    for (let i = 0; i < 12; i++) {
      res2 = evaluateDirectedGuidance(st2, {
        dLane: 0.9, dRoute: 0.9, speedMps: 8, signedSpeedMps: 8,
        lateralRouteDistM: 24, apronDistanceM: 300,
      }, 0.12);
    }
    assert.equal(res2.rerouteRequested, true);
  });

  it("directed forward A* routes forward via loops with +25 km reverse-edge penalty (no immediate reverse)", () => {
    const map = getEastTaiwanMap();
    const g = map.graph;
    const edge = g.getEdge("e_ta11_yanliao_fengbin")!;
    const samp = g.sampleEdgeAtS(edge, edge.length * 0.5);
    // Northbound legal lane (east side, base lateralOffset > 0) while job target is Fugang (south)
    const target = map.depots.find((d) => d.id === "taitung")!;
    const q = g.queryDirectedLane(samp.x + samp.lx * 2.4, samp.z + samp.lz * 2.4, 30);
    assert.ok(q, "directed lane resolved");
    assert.equal(q!.edgeId, "e_ta11_yanliao_fengbin");
    assert.equal(q!.direction, -1);
    const res = g.findForwardRouteToDepot(
      samp.x + samp.lx * 2.4, samp.z + samp.lz * 2.4,
      target, "fastest", q!.direction, { x: samp.tx * -1, z: samp.tz * -1 },
    );
    assert.equal(res.forwardFound, true);
    assert.ok(res.route.found && res.route.steps.length >= 2);
    assert.ok(res.reversePenaltySec > 800, `reverse penalty ${res.reversePenaltySec}s ~25 km`);
    assert.equal(res.route.steps[0].edgeId, "e_ta11_yanliao_fengbin");
    assert.equal(res.route.steps[0].direction, -1);
    // Never immediately reverses the current directed edge as step 1
    assert.ok(!(res.route.steps[1] && res.route.steps[1].edgeId === "e_ta11_yanliao_fengbin" && res.route.steps[1].direction === 1));
  });

  it("directed A* natural forward route runs along the legal lane without unnecessary loops", () => {
    const map = getEastTaiwanMap();
    const g = map.graph;
    const edge = g.getEdge("e_ta11_yanliao_fengbin")!;
    const samp = g.sampleEdgeAtS(edge, 520);
    const target = map.depots.find((d) => d.id === "taitung")!;
    // Right-hand southbound lane (west side: base lateralOffset < 0)
    const x = samp.x + samp.rx * 2.2;
    const z = samp.z + samp.rz * 2.2;
    const q = g.queryDirectedLane(x, z, 30);
    assert.ok(q && q.direction === 1);
    const res = g.findForwardRouteToDepot(x, z, target, "fastest", 1, { x: samp.tx, z: samp.tz });
    assert.equal(res.forwardFound, true);
    assert.equal(res.fallbackUturn, false);
    assert.equal(res.reversePenaltySec > 800, true);
    assert.equal(res.route.steps[0].edgeId, "e_ta11_yanliao_fengbin");
    assert.equal(res.route.steps[0].direction, 1);
  });

  it("directed A* emits fallback U-turn on a true degree-1 dead-end spur", () => {
    const map = getEastTaiwanMap();
    const g = map.graph;
    const cross = g.getEdge("e_yuli_cross_w")!;
    const dead = g.getNode("n_yuli_cross_w")!;
    // Stand near the dead-end facing into the spur (legal westbound = dir +1 if from n_yuli -> cross)
    const samp = g.sampleEdgeAtS(cross, cross.length - 8);
    const heading = cross.fromNode === "n_yuli" ? 1 : -1;
    const target = map.depots.find((d) => d.id === "hualien")!;
    const res = g.findForwardRouteToDepot(samp.x, samp.z, target, "fastest", heading, { x: samp.tx * heading, z: samp.tz * heading });
    assert.equal(res.deadEndSpur, true);
    assert.equal(res.fallbackUturn, true);
    assert.equal(res.forwardFound, false);
  });
});


describe("Phase 12 WP12.2: prefab grading, MOTC 3-lens signals, aprons & gables", () => {
  it("MOTC horizontal signal head spec has 3 circular 30 cm lenses within 4.6..5.6 m clearance", () => {
    assert.equal(MOTC_SIGNAL_SPEC.horizontal, true);
    assert.equal(MOTC_SIGNAL_SPEC.lensSlots, 3);
    assert.equal(MOTC_SIGNAL_SPEC.lensDiameterM, 0.30);
    assert.equal(MOTC_SIGNAL_SPEC.lensOffsetsX.length, 3);
    assert.ok(MOTC_SIGNAL_SPEC.cantileverClearanceM >= 4.6 && MOTC_SIGNAL_SPEC.cantileverClearanceM <= 5.6);
    assert.ok(MOTC_SIGNAL_SPEC.housingCenterY - MOTC_SIGNAL_SPEC.housingHeightM / 2 >= 4.6);
    assert.ok(MOTC_SIGNAL_SPEC.housingCenterY - MOTC_SIGNAL_SPEC.housingHeightM / 2 <= 5.6);
    assert.equal(MOTC_SIGNAL_SPEC.hoodedVisorsPerHead, 3);
  });

  it("junction approaches keep the MOTC lane pockets on primary 台9 corridors", () => {
    const map = getEastTaiwanMap();
    for (const nodeId of ["n_yuli", "n_guangfu"]) {
      const connected = map.graph.getConnectedEdges(nodeId);
      const primary = connected.filter((c) => c.edge.routeCode === "台9線" || c.edge.routeCode === "台11線");
      assert.ok(primary.length >= 2, `${nodeId} has primary highway approaches`);
      assert.ok(primary.every((c) => c.edge.laneWidth > 3.0));
    }
  });
});


describe("Phase 12 WP12.1: hero truck craft, cargo domain kits & split rider geometry", () => {
  const parseGlbJson = (rel: string) => {
    const buf = readFileSync(resolve("public", rel));
    assert.equal(buf.toString("ascii", 0, 4), "glTF");
    const jsonLen = buf.readUInt32LE(12);
    return JSON.parse(buf.toString("utf8", 20, 20 + jsonLen)) as {
      nodes: { name?: string; mesh?: number; extras?: Record<string, any> }[];
      meshes: { primitives: { attributes: Record<string, number>; indices?: number; material?: number }[] }[];
      materials: unknown[];
      accessors: { count: number }[];
    };
  };
  const meshStats = (json: ReturnType<typeof parseGlbJson>, nodeName: string) => {
    const node = json.nodes.find((n) => n.name === nodeName);
    assert.ok(node && node.mesh !== undefined, `${nodeName} node exists`);
    const mesh = json.meshes[node.mesh!];
    const vertices = mesh.primitives.reduce((a, p) => a + json.accessors[p.attributes.POSITION].count, 0);
    const triangles = mesh.primitives.reduce(
      (a, p) => a + (p.indices !== undefined ? json.accessors[p.indices].count : json.accessors[p.attributes.POSITION].count) / 3,
      0,
    );
    return { node, vertices, triangles, primitives: mesh.primitives.length };
  };

  it("coe-tractor GLB embeds modeled chamfer/bevel, weighted normals, AO, lamp bezels, fifth-wheel & hub rings", () => {
    const json = parseGlbJson("models/coe-tractor.glb");
    const cab = meshStats(json, "TractorCab");
    const chassis = meshStats(json, "TractorChassis");
    const rim = meshStats(json, "WheelRim");
    assert.equal(cab.node.extras?.phase12Craft?.chamfered, true);
    assert.equal(cab.node.extras?.phase12Craft?.weightedNormals, true);
    assert.equal(cab.node.extras?.phase12Craft?.vertexAO, true);
    assert.equal(cab.node.extras?.phase12Craft?.headlampBezels, 2);
    assert.equal(cab.node.extras?.phase12Craft?.roofDeflectorChamfer, true);
    assert.equal(cab.node.extras?.phase12Craft?.wheelArchFlare, true);
    assert.ok(cab.triangles >= 12000, `cab tris ${cab.triangles} upgraded for craft`);
    assert.equal(chassis.node.extras?.phase12Craft?.fifthWheelPlate, true);
    assert.equal(chassis.node.extras?.phase12Craft?.taillampBezels, 2);
    assert.ok(chassis.vertices >= 4000, `chassis verts ${chassis.vertices}`);
    assert.equal(rim.node.extras?.phase12Craft?.hubRing, true);
    assert.equal(rim.node.extras?.phase12Craft?.lugNutCount, 10);
    assert.ok(rim.triangles >= 1000, `rim tris ${rim.triangles} hub/lug detail`);
    assert.ok(cab.primitives >= 5, "multiple PBR materials preserved");
  });

  it("ai-scooter GLB splits VehicleRider into its own node while sharing the vehicle atlas", () => {
    const json = parseGlbJson("assets/models/ai-scooter.glb");
    assert.equal(json.materials.length, 1);
    assert.equal(json.meshes.length, 3);
    const body = meshStats(json, "VehicleBody");
    const trim = meshStats(json, "VehicleTrim");
    const rider = meshStats(json, "VehicleRider");
    assert.ok(body.triangles > 150 && trim.triangles > 800 && rider.triangles > 800);
    assert.ok(body.triangles + trim.triangles + rider.triangles >= 2000 && body.triangles + trim.triangles + rider.triangles <= 2500);
    // Rider is a separate node/mesh, never merged into body or trim.
    assert.ok(body.node.mesh !== rider.node.mesh && trim.node.mesh !== rider.node.mesh);
  });

  it("ai-bus 遊覽 coach GLB ships high-detail two-tone livery geometry on one shared atlas", () => {
    const json = parseGlbJson("assets/models/ai-bus.glb");
    assert.equal(json.materials.length, 1);
    assert.equal(json.meshes.length, 2);
    const body = meshStats(json, "VehicleBody");
    const trim = meshStats(json, "VehicleTrim");
    assert.ok(trim.triangles >= 3000, `coach trim tris ${trim.triangles} upgraded`);
    assert.ok(body.triangles + trim.triangles >= 3500 && body.triangles + trim.triangles <= 4200);
  });
});
