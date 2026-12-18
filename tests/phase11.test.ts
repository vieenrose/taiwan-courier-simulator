import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { getEastTaiwanMap } from "../src/world/eastTaiwanMap";
import { TerrainField } from "../src/world/terrainField";
import {
  createRouteGuidanceState,
  evaluateRouteGuidance,
  type GuidancePolyPoint,
} from "../src/world/routeGuidance";
import {
  P11_VEHICLE_ARCHETYPES,
  P11_HEAVY_GARAGE,
  P11_WARNING_SIGN,
  P11_FOURWAY_HUBS,
  getHeavyGarageClearance,
  garageBayOffsets,
  garageLocalBounds,
  vehicleArchetypeAtlasKeys,
  fuelStationObstacleBoxes,
  countWireBoxIntersections,
  computeTerracedPaddyLayout,
  computeAverageSpeedTrussMembers,
} from "../src/world/phase11Specs";
import {
  TrafficLightController,
  SIGNAL_CYCLE_SEC,
} from "../src/world/trafficLights";
import {
  computeIdmAccel,
  laneOffsetForClass,
} from "../src/world/trafficSystem";
import { generateFreightMarket } from "../src/career/freightMarket";
import { getDepotLayoutSpec, getAllDepotLayoutSpecs } from "../src/career/depotLayout";
import { REGIONAL_GARAGES } from "../src/career/fleet";

const PUB = resolve(new URL("..", import.meta.url).pathname, "public");

function routeFor(code: string) {
  const map = getEastTaiwanMap();
  const g = map.graph;
  if (code === "台11線") return g.findRoute("n_hualien_port", "n_fugang", "coastal");
  if (code === "台9線") return g.findRoute("n_hualien_port", "n_fugang", "valley");
  if (code === "台11甲") return g.findRoute("n_guangfu", "n_fengbin", "fastest");
  return g.findRoute("n_yuli", "n_changbin", "fastest");
}

describe("Phase 11 WP11.1: directed GPS guidance, 台30/台11甲 routing & 4-way signals", () => {
  it("forward travel on 台11/台9/台11甲/台30 never shows false U-turn; genuine reversed heading triggers sustained U-turn", () => {
    for (const corridor of ["台11線", "台9線", "台11甲", "台30線"] as const) {
      const route = routeFor(corridor);
      assert.ok(route.found && route.polyline.length > 20, `${corridor} route found`);
      const corridorStep = route.steps.find((s) => s.edge.routeCode === corridor);
      assert.ok(corridorStep, `${corridor} step present`);
      // Find a mid-route polyline point on the requested corridor (not at junction transition).
      let idx = Math.floor(route.polyline.length * 0.5);
      for (let i = 8; i < route.polyline.length - 8; i++) {
        if (route.polyline[i].edgeId === corridorStep.edgeId) { idx = i; break; }
      }
      const st = createRouteGuidanceState();
      // Warm up projection at the point, then walk forward along the directed polyline for ~2.4 s.
      let uTurnSeen = false;
      let dotMin = 1;
      for (let step = 0; step < 20; step++) {
        const p = route.polyline[Math.min(route.polyline.length - 1, idx + step)];
        const res = evaluateRouteGuidance(route.polyline, route.instructions, p.x, p.z, p.yaw, 0.12, st);
        if (res.uTurn) uTurnSeen = true;
        dotMin = Math.min(dotMin, res.yawDot);
      }
      assert.equal(uTurnSeen, false, `${corridor} forward travel must never show U-turn (min dot=${dotMin.toFixed(3)})`);
      assert.ok(dotMin > 0.75, `${corridor} forward route tangent dot should be strongly positive, got ${dotMin}`);

      // Now face the exact opposite direction (still at the same position) and hold for 5 ticks (0.6 s).
      const base = route.polyline[Math.min(route.polyline.length - 1, idx + 2)];
      const st2 = createRouteGuidanceState();
      // First a single opposite tick must NOT trigger (sustained requirement)
      let r = evaluateRouteGuidance(route.polyline, route.instructions, base.x, base.z, base.yaw + Math.PI, 0.12, st2);
      assert.equal(r.uTurn, false, `${corridor} single wrong-way tick should not trigger U-turn`);
      for (let k = 0; k < 5; k++) {
        r = evaluateRouteGuidance(route.polyline, route.instructions, base.x, base.z, base.yaw + Math.PI, 0.12, st2);
      }
      assert.equal(r.uTurn, true, `${corridor} sustained reversed heading must trigger U-turn`);
      assert.ok(r.wrongWaySec >= 0.24);
      assert.ok(r.yawDot < -0.35);
      // Turning back forward clears the sustained wrong-way timer.
      for (let k = 0; k < 5; k++) {
        r = evaluateRouteGuidance(route.polyline, route.instructions, base.x, base.z, base.yaw, 0.12, st2);
      }
      assert.equal(r.uTurn, false, `${corridor} recovering forward must clear U-turn prompt`);
    }
  });

  it("detects overshooting / missing an active left/right junction without a bogus prompt while on-route", () => {
    const poly: GuidancePolyPoint[] = [];
    for (let i = 0; i <= 20; i++) {
      poly.push({ x: 0, z: i * 5, yaw: 0, distAlongRouteM: i * 5 });
    }
    const inst = [{
      action: "left" as const, distanceAlongRouteM: 50, nodeNameZh: "玉里路口",
      nextRouteCode: "台30線", nextEdgeNameZh: "台30線 玉山公路",
    }];
    const stOn = createRouteGuidanceState();
    const onRoute = evaluateRouteGuidance(poly, inst, 0, 60, 0, 0.12, stOn);
    assert.equal(onRoute.uTurn, false, "on-route past straight section never triggers U-turn");
    const stOff = createRouteGuidanceState();
    const missed = evaluateRouteGuidance(poly, inst, 22, 82, 0, 0.12, stOff);
    assert.equal(missed.missedJunction, true, "overshooting a left/right junction off the polyline is detected");
    assert.equal(missed.uTurn, true);
  });

  it("adds 台30 玉長公路 + 玉長隧道 and routes Job Board multi-leg contracts across BOTH 台30 and 台11甲", () => {
    const map = getEastTaiwanMap();
    const g = map.graph;
    assert.ok(g.getNode("n_yuchang_w") && g.getNode("n_yuchang_e"), "玉長隧道 portal nodes present");
    const tunnel = g.getEdge("e_ta30_yuchang_tunnel");
    assert.ok(tunnel && tunnel.style === "tunnel" && tunnel.length >= 500 && tunnel.routeCode === "台30線");
    const yuliChangbin = g.findRoute("n_yuli", "n_changbin", "fastest");
    assert.ok(yuliChangbin.found);
    assert.ok(yuliChangbin.steps.some((s) => s.edge.routeCode === "台30線"));
    assert.ok(yuliChangbin.steps.some((s) => s.edge.style === "tunnel"));
    const gfFengbin = g.findRoute("n_guangfu", "n_fengbin", "fastest");
    assert.ok(gfFengbin.steps.some((s) => s.edge.routeCode === "台11甲"));
    assert.ok(gfFengbin.steps.some((s) => s.edge.style === "mountain_pass"));

    // Yuli & Guangfu are real 4-way hubs with a perpendicular west cross street.
    assert.equal(P11_FOURWAY_HUBS.length, 2);
    assert.deepEqual(map.fourWayHubs.map((h) => h.nodeId).sort(), ["n_guangfu", "n_yuli"]);
    for (const h of map.fourWayHubs) {
      const node = g.getNode(h.nodeId)!;
      assert.equal(node.kind, "junction_4way", `${h.nodeId} is a 4-way junction`);
      assert.ok(g.getConnectedEdges(h.nodeId).length >= 4, `${h.nodeId} has 4 connected approaches`);
      const cross = g.getEdge(h.crossEdgeId);
      assert.ok(cross && cross.style === "town" && cross.length >= 80, `${h.crossEdgeId} paved cross street`);
      assert.ok(map.towns.some((t) => t.edgeId === h.crossEdgeId), `${h.nodeId} cross street has a 透天厝 town row`);
    }

    // Generate a full market board and confirm real A* legs use both transverse corridors.
    const getRouteDistanceM = (a: string, b: string) => {
      const da = map.depots.find((d) => d.id === a)!;
      const db = map.depots.find((d) => d.id === b)!;
      const r = g.findRouteToDepot(da.roadPoint.x, da.roadPoint.z, db, "fastest");
      return r.found ? r.totalLengthM : 2000;
    };
    const contracts = generateFreightMarket({
      depots: map.depots,
      getRouteDistanceM,
      seed: 42024,
      count: 16,
    });
    const legCorridors = new Set<string>();
    for (const c of contracts) {
      if (!c.legs) continue;
      for (const leg of c.legs) {
        const from = map.depots.find((d) => d.id === leg.fromId)!;
        const to = map.depots.find((d) => d.id === leg.toId)!;
        const r = g.findRouteToDepot(from.roadPoint.x, from.roadPoint.z, to, "fastest");
        for (const s of r.steps) legCorridors.add(s.edge.routeCode);
      }
    }
    assert.ok(legCorridors.has("台30線"), `Job Board multi-stop legs should route over 台30: ${[...legCorridors]}`);
    assert.ok(legCorridors.has("台11甲"), `Job Board multi-stop legs should route over 台11甲: ${[...legCorridors]}`);
  });

  it("cycles 4-way MOTC Red/Yellow/Green signal phases and makes AI vehicles stop at red before the stop line", () => {
    const map = getEastTaiwanMap();
    const g = map.graph;
    const ctrl = new TrafficLightController(g);
    for (const id of ["n_yuli", "n_guangfu"]) {
      const apps = ctrl.approaches.filter((a) => a.nodeId === id);
      assert.ok(apps.length >= 4, `${id} has >= 4 signalized approaches, got ${apps.length}`);
      assert.ok(apps.some((a) => a.phaseGroup === 0) && apps.some((a) => a.phaseGroup === 1));
    }
    // Full cycle: both groups observe green/amber/red and never simultaneous green.
    const seen0 = new Set<string>();
    const seen1 = new Set<string>();
    for (let t = 0; t <= SIGNAL_CYCLE_SEC; t += 0.25) {
      ctrl.timeSec = t;
      const a0 = ctrl.getGroupAspect("n_yuli", 0);
      const a1 = ctrl.getGroupAspect("n_yuli", 1);
      seen0.add(a0); seen1.add(a1);
      assert.ok(!(a0 === "green" && a1 === "green"), "opposing phase groups must never be green together");
      assert.ok(!(a0 === "amber" && a1 === "green") && !(a1 === "amber" && a0 === "green"));
    }
    assert.deepEqual([...seen0].sort(), ["amber", "green", "red"]);
    assert.deepEqual([...seen1].sort(), ["amber", "green", "red"]);

    // Simulate an AI sedan approaching Yuli on 台9 at red vs green with the exact IDM used by TrafficSystem.
    const app = ctrl.approaches.find((a) => a.nodeId === "n_yuli" && a.phaseGroup === 0 && g.getEdge(a.edgeId)?.routeCode === "台9線")!;
    assert.ok(app);
    const simStop = (red: boolean) => {
      ctrl.setPhaseOverride("n_yuli", red ? (app.phaseGroup === 0 ? 1 : 0) : app.phaseGroup);
      const aspect = ctrl.getGroupAspect(app.nodeId, app.phaseGroup);
      const dir = app.approachDirection;
      const len = 4.5;
      let sPos = app.stopBarS - dir * 34;
      let speed = 13.5;
      let minMargin = Infinity;
      for (let i = 0; i < 60 * 9; i++) {
        let gap: number | null = null;
        if (aspect === "red" || aspect === "amber") {
          gap = Math.max(0.2, (app.stopBarS - sPos) * dir - len * 0.5);
          if (gap > 70) gap = null;
        }
        const acc = computeIdmAccel(speed, gap, 0, {
          desiredSpeedMps: 13.5, maxAccel: 2.1, comfortDecel: 3.2, timeHeadwaySec: 1.5, minGapM: 3.4,
        });
        speed = Math.max(0, Math.min(14, speed + acc / 60));
        sPos += speed * dir / 60;
        const margin = (app.stopBarS - sPos) * dir;
        minMargin = Math.min(minMargin, margin);
      }
      return { speed, minMargin, sPos };
    };
    const red = simStop(true);
    assert.ok(red.speed < 0.3, `AI must stop for red, speed=${red.speed}`);
    assert.ok(red.minMargin > -0.1, `AI must not cross red stop bar, minMargin=${red.minMargin}`);
    const green = simStop(false);
    assert.ok(green.speed > 5 && green.sPos * app.approachDirection > app.stopBarS * app.approachDirection + 8, "AI proceeds through green");
    ctrl.setPhaseOverride("n_yuli", null);
  });
});

describe("Phase 11 WP11.2: 5 archetype instanced traffic registry & slow-lane scooters", () => {
  it("registers 5 regional vehicle archetypes sharing one vehicle PBR atlas with valid GLBs & bilingual labels", () => {
    assert.equal(P11_VEHICLE_ARCHETYPES.length, 5);
    assert.deepEqual(P11_VEHICLE_ARCHETYPES.map((a) => a.id), ["sedan", "blue_truck", "dump_truck", "bus", "scooter"]);
    assert.deepEqual(vehicleArchetypeAtlasKeys(), ["vehicle"]);
    for (const a of P11_VEHICLE_ARCHETYPES) {
      assert.ok(a.atlasKey === "vehicle");
      assert.ok(existsSync(resolve(PUB, a.glbPath)), `${a.glbPath} exists`);
      assert.ok(/[\u4e00-\u9fff]/.test(a.nameZh) && a.nameEn.length > 3);
      assert.ok(a.lengthM > 1 && a.widthM > 0.7 && a.heightM > 1);
    }
    // Scooter is shortest, bus & dump truck longer than sedans/blue trucks.
    const byId = Object.fromEntries(P11_VEHICLE_ARCHETYPES.map((a) => [a.id, a]));
    assert.ok(byId.bus.lengthM > byId.dump_truck.lengthM && byId.dump_truck.lengthM > byId.blue_truck.lengthM);
    assert.ok(byId.blue_truck.lengthM > byId.sedan.lengthM && byId.sedan.lengthM > byId.scooter.lengthM);
    // Scooter sits in the outer 機慢車優先道 slow lane well right of standard cars on town roads.
    const scooterOff = laneOffsetForClass("scooter", 3.6, "town");
    const sedanOff = laneOffsetForClass("sedan", 3.6, "town");
    assert.ok(scooterOff > sedanOff * 1.8, `scooter ${scooterOff} vs sedan ${sedanOff}`);
    assert.ok(scooterOff <= 5.5, "scooter lane offset remains inside the 5.5 m town asphalt half-width");
  });
});

describe("Phase 11 WP11.3: 1:1 garage clearance, wire/gas clearance, gantries & terraced paddies", () => {
  it("1:1 3-bay owned heavy-truck garage clears a full COE tractor (doors >= 4.6 m, drive-through)", () => {
    const clear = getHeavyGarageClearance();
    assert.equal(clear.bayCount, 3);
    assert.ok(clear.doorHeightM >= 4.6, `door height ${clear.doorHeightM} >= 4.6 m`);
    assert.ok(clear.doorHeightM >= P11_HEAVY_GARAGE.coeTractorHeightM + 1.4);
    assert.ok(clear.doorWidthM > P11_HEAVY_GARAGE.coeTractorWidthM + 1.5);
    assert.equal(clear.clearsCoeTractor, true);
    assert.equal(clear.driveThrough, true);
    assert.deepEqual([...garageBayOffsets()], [-P11_HEAVY_GARAGE.bayPitchM, 0, P11_HEAVY_GARAGE.bayPitchM]);

    // Every owned regional garage fits inside a concrete pad rect, clear of its warehouse.
    for (const def of REGIONAL_GARAGES) {
      const layout = getDepotLayoutSpec(def.id);
      const gl = layout.garageLot;
      assert.ok(gl, `${def.id} garage lot`);
      const b = garageLocalBounds(gl.f, gl.o);
      assert.ok(b.f1 - b.f0 >= P11_HEAVY_GARAGE.shellWidthM - 0.01);
      assert.ok(b.o1 - b.o0 >= P11_HEAVY_GARAGE.shellDepthM - 0.01);
      const insidePad = layout.padRects.some((r) =>
        b.f0 >= r.f0 - 1.5 && b.f1 <= r.f1 + 1.5 && b.o0 >= r.o0 - 1.5 && b.o1 <= r.o1 + 1.5,
      );
      assert.ok(insidePad, `${def.id} garage bounds inside concrete pad rect`);
      const wh = layout.warehouse;
      const overlapsWh = !(b.f1 <= wh.f - wh.wF * 0.5 || b.f0 >= wh.f + wh.wF * 0.5 ||
        b.o1 <= wh.o - wh.wO * 0.5 || b.o0 >= wh.o + wh.wO * 0.5);
      assert.equal(overlapsWh, false, `${def.id} garage does not overlap warehouse`);
    }
    // All 8 depots keep 90° recessed dock doors wide/high enough for 40 ft trailers.
    for (const s of getAllDepotLayoutSpecs()) {
      assert.ok(s.dockFace.doorW >= 4.0 && s.dockFace.doorH >= 4.1, `${s.id} dock door clearance`);
      assert.ok(s.dockFace.doors.length >= 2);
    }
  });

  it("gas-station obstacles & wire clearance invariant rejects any catenary crossing canopy/kiosk boxes", () => {
    const map = getEastTaiwanMap();
    assert.ok(map.fuelStations.length >= 4);
    for (const fs of map.fuelStations) {
      const boxes = fuelStationObstacleBoxes(fs);
      assert.ok(boxes.canopy.maxY > fs.y + 6.0 && boxes.canopy.minX < boxes.canopy.maxX);
      assert.ok(boxes.kiosk.maxY > fs.y + 2.5);
      // A sagging wire across the canopy centre must be detected as an intersection.
      const hitPts = [
        { x: (boxes.canopy.minX + boxes.canopy.maxX) * 0.5, y: fs.y + 6.4, z: (boxes.canopy.minZ + boxes.canopy.maxZ) * 0.5 },
      ];
      assert.ok(countWireBoxIntersections(hitPts, [boxes.canopy, boxes.kiosk]) >= 1);
      // A wire chain routed >10 m outside the station footprint registers zero intersections.
      const safePts: { x: number; y: number; z: number }[] = [];
      for (let k = -5; k <= 5; k++) {
        safePts.push({ x: boxes.canopy.minX - 12, y: fs.y + 8.6, z: boxes.canopy.minZ + k * 6 });
      }
      assert.equal(countWireBoxIntersections(safePts, [boxes.canopy, boxes.kiosk]), 0);
    }
    // Overhead 區間測速 steel truss spans the carriageway with chords + diagonals.
    const members = computeAverageSpeedTrussMembers(14.4);
    assert.ok(members.length >= 14);
    assert.ok(members.some((m) => m.w >= 14.3), "top/bottom chord spans whole gantry");
    assert.ok(members.filter((m) => Math.abs(m.angleRad) > 0.1).length >= 6, "Warren diagonals present");
    // Realistic MOTC 警52 diamond sign rescaled down from the old oversized board.
    assert.ok(P11_WARNING_SIGN.diamondSizeM >= 0.9 && P11_WARNING_SIGN.diamondSizeM <= P11_WARNING_SIGN.maxRealisticSizeM);
    assert.ok(P11_WARNING_SIGN.poleHeightM >= 2.4 && P11_WARNING_SIGN.poleHeightM <= 3.0);
  });

  it("Chishang terraced paddies are strictly horizontal per level, stepped, with bunds（田埂）& ditches（水圳）", () => {
    const synthetic = computeTerracedPaddyLayout({
      centerX: 0, centerZ: 0,
      cellsX: 6, cellsZ: 8, cellW: 32, cellD: 24, stepM: 0.45, seed: 77,
      elevationAt: (x, z) => 200 + z * 0.055 + x * 0.012,
    });
    assert.ok(synthetic.cells.length >= 40);
    assert.equal(synthetic.flatnessMaxDeltaM, 0);
    for (const c of synthetic.cells) {
      assert.ok(Number.isFinite(c.levelY) && c.widthM > 0 && c.depthM > 0);
    }
    const levels = new Set(synthetic.cells.map((c) => c.levelY));
    assert.ok(levels.size >= 4, `terraced levels should step with valley slope, got ${levels.size}`);
    assert.ok(synthetic.stepMaxM > 0.2);
    assert.ok(synthetic.bunds.length >= synthetic.cells.length * 2, "raised bunds on field edges");
    assert.ok(synthetic.ditches.length >= 10, "concrete irrigation ditches present");

    // Real Chishang terrain layout grounded on flat valley floor around 池上.
    const map = getEastTaiwanMap();
    const field = new TerrainField(map);
    const actual = computeTerracedPaddyLayout({
      centerX: -1978, centerZ: -2360, cellsX: 8, cellsZ: 10, cellW: 38, cellD: 27, stepM: 0.45, seed: 1107,
      elevationAt: (x, z) => field.getTerrainHeight(x, z),
      skipAt: (x, z) => !!map.graph.queryNearestRoad(x, z, 26),
    });
    assert.ok(actual.cells.length >= 40);
    assert.equal(actual.flatnessMaxDeltaM, 0);
    const actualLevels = new Set(actual.cells.map((c) => c.levelY));
    assert.ok(actualLevels.size >= 4, `real Chishang terraces step across valley fall, got ${actualLevels.size}`);
    for (const c of actual.cells) {
      assert.ok(c.levelY > 180 && c.levelY < 340, `Chishang terrace elevation ${c.levelY} in valley range`);
    }
  });
});
