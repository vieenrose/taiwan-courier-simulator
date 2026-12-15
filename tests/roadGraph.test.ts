import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Matrix, Vector3 } from "@babylonjs/core";
import { getEastTaiwanMap } from "../src/world/eastTaiwanMap";
import { TerrainField } from "../src/world/terrainField";
import { worldLeftFromYaw, worldRightFromYaw } from "../src/engine/coords";

describe("East Taiwan Multi-Corridor RoadGraph & A* Route Planner", () => {
  const map = getEastTaiwanMap();
  const graph = map.graph;
  const field = new TerrainField(map);

  it("builds >= 22 km of drivable highway with all 4 corridors and 8 distinct depots", () => {
    const totalKm = graph.totalLengthM / 1000;
    assert.ok(totalKm >= 22 && totalKm <= 40, `Expected 22..40 km road network, got ${totalKm.toFixed(2)} km`);
    assert.equal(map.depots.length, 8, "Expected exactly 8 East Taiwan depots");

    const routesPresent = new Set(graph.edges.map((e) => e.routeCode));
    for (const code of ["台11線", "台9線", "台11甲", "台30線", "connector"] as const) {
      assert.ok(routesPresent.has(code), `Missing corridor ${code}`);
    }
  });

  it("connects all 8 depots mutually via A* and returns valid polylines & turn instructions", () => {
    for (const from of map.depots) {
      for (const to of map.depots) {
        if (from.id === to.id) continue;
        const route = graph.findRouteToDepot(from.roadPoint.x, from.roadPoint.z, to, "fastest");
        assert.ok(route.found, `No route from ${from.id} to ${to.id}`);
        assert.ok(route.totalLengthM > 500, `Suspiciously short route ${from.id}->${to.id}: ${route.totalLengthM}m`);
        assert.ok(route.polyline.length >= 20, `Route polyline too sparse for ${from.id}->${to.id}`);
        assert.ok(route.instructions.length >= 1, `Missing turn/arrive instructions for ${from.id}->${to.id}`);
      }
    }
  });

  it("provides >= 2 distinct north-south corridors between 花蓮港 and 富岡/臺東 (台11線 coastal vs 台9線 valley)", () => {
    const coastal = graph.findRoute("n_hualien_port", "n_fugang", "coastal");
    const valley = graph.findRoute("n_hualien_port", "n_fugang", "valley");

    assert.ok(coastal.found && valley.found);
    const coastCodes = new Set(coastal.steps.map((s) => s.edge.routeCode));
    const valleyCodes = new Set(valley.steps.map((s) => s.edge.routeCode));

    assert.ok(coastCodes.has("台11線") && !coastCodes.has("台9線"), `Coastal route should stay on 台11線: ${[...coastCodes]}`);
    assert.ok(valleyCodes.has("台9線") && !valleyCodes.has("台11線"), `Valley route should stay on 台9線: ${[...valleyCodes]}`);

    const coastEdgeIds = new Set(coastal.steps.map((s) => s.edgeId));
    const overlap = valley.steps.filter((s) => coastEdgeIds.has(s.edgeId));
    assert.equal(overlap.length, 0, "Coastal and Valley corridors must be edge-disjoint");

    // Cross-pass check: 光復 <-> 豐濱 uses 台11甲, 玉里 <-> 長濱 uses 台30線 + 玉長隧道
    const rGuangfeng = graph.findRoute("n_guangfu", "n_fengbin", "fastest");
    assert.ok(rGuangfeng.steps.some((s) => s.edge.routeCode === "台11甲"), "Guangfu->Fengbin should use 台11甲");

    const rYuchang = graph.findRoute("n_yuli", "n_changbin", "fastest");
    assert.ok(rYuchang.steps.some((s) => s.edge.style === "tunnel"), "Yuli->Changbin should traverse 玉長隧道");
  });

  it("enforces realistic elevation climbs (>=55m on 台11甲 & 台30線) and safe grades (<=9.5% everywhere)", () => {
    for (const e of graph.edges) {
      assert.ok(
        e.maxGrade <= 0.095,
        `Edge ${e.id} maxGrade ${(e.maxGrade * 100).toFixed(2)}% exceeds 9.5%`,
      );
    }

    const ta11aEdges = graph.edges.filter((e) => e.routeCode === "台11甲");
    const ta11aMinY = Math.min(...ta11aEdges.flatMap((e) => e.samples.map((s) => s.y)));
    const ta11aMaxY = Math.max(...ta11aEdges.flatMap((e) => e.samples.map((s) => s.y)));
    assert.ok(ta11aMaxY - ta11aMinY >= 55, `台11甲 climb too small: ${(ta11aMaxY - ta11aMinY).toFixed(1)} m`);

    const ta30Edges = graph.edges.filter((e) => e.routeCode === "台30線");
    const ta30MinY = Math.min(...ta30Edges.flatMap((e) => e.samples.map((s) => s.y)));
    const ta30MaxY = Math.max(...ta30Edges.flatMap((e) => e.samples.map((s) => s.y)));
    assert.ok(ta30MaxY - ta30MinY >= 55, `台30線 climb too small: ${(ta30MaxY - ta30MinY).toFixed(1)} m`);
  });

  it("guarantees tunnel overburden, clean portal cutouts, drivable bridge river gorges & flat depot terraces (±0.05m)", () => {
    // 1. Yuchang Tunnel (620 m) sits cleanly under the Coastal Range with portal cutouts open
    const tunnel = graph.getEdge("e_ta30_yuchang_tunnel")!;
    assert.ok(tunnel.length >= 500 && tunnel.length <= 720, `Unexpected tunnel length ${tunnel.length}m`);
    const mid = graph.sampleEdgeAtS(tunnel, tunnel.length * 0.5);
    const mountainOver = field.getTerrainHeight(mid.x, mid.z);
    const roadDeck = field.getGroundHeight(mid.x, mid.z);
    assert.ok(mountainOver - roadDeck > 120, `Mountain must rise cleanly over tunnel: over=${mountainOver}m deck=${roadDeck}m`);
    assert.ok(Math.abs(roadDeck - (mid.y + 0.03)) < 0.05, "Road deck query inside tunnel must return tunnel roadY");

    // Both tunnel portals must activate terrain aperture cutout right inside the mouth
    for (const p of map.tunnelPortals) {
      assert.ok(
        field.isInTunnelPortalCutout(p.x + p.dirX * 8, p.z + p.dirZ * 8),
        `Portal cutout missing at ${p.id}`,
      );
      const qPortal = graph.queryNearestRoad(p.x + p.dirX * 15, p.z + p.dirZ * 15)!;
      assert.equal(qPortal.inTunnel, true, `Expected inTunnel=true inside ${p.id}`);
    }

    // 2. Donghe Bridge spans cleanly above river-mouth water (y < 0 riverbed, deck ~20 m)
    const donghe = graph.getEdge("e_ta11_donghe_bridge")!;
    const brMid = graph.sampleEdgeAtS(donghe, donghe.length * 0.5);
    const riverBed = field.getTerrainHeight(brMid.x, brMid.z);
    const brDeck = field.getGroundHeight(brMid.x, brMid.z);
    assert.ok(riverBed < -1.0, `Donghe river mouth should be below sea level, got ${riverBed}m`);
    assert.ok(brDeck - riverBed > 15, `Donghe bridge clearance too low: ${brDeck - riverBed}m`);

    // 3. All 8 depot pads flat within ±0.05 m
    for (const d of map.depots) {
      for (let u = -18; u <= 18; u += 6) {
        for (let v = -10; v <= 10; v += 5) {
          const px = d.zoneCenter.x + d.tangent.x * u + d.outward.x * v;
          const pz = d.zoneCenter.z + d.tangent.z * u + d.outward.z * v;
          const gh = field.getGroundHeight(px, pz);
          assert.ok(
            Math.abs(gh - (d.elevation + 0.02)) <= 0.05,
            `Depot ${d.id} uneven at (${u},${v}): got ${gh} expected ${d.elevation + 0.02}`,
          );
        }
      }
    }
  });

  it("places Pacific Ocean on driver LEFT and Coastal Range on driver RIGHT when heading South on 台11線", () => {
    const coastalEdge = graph.getEdge("e_ta11_fengbin_shitiping")!;
    const samp = graph.sampleEdgeAtS(coastalEdge, coastalEdge.length * 0.5);
    // Verify heading is predominantly South (-Z)
    assert.ok(samp.tz < -0.7, `Expected southbound tangent on 台11線, got tz=${samp.tz}`);

    const left = worldLeftFromYaw(samp.yaw);
    const right = worldRightFromYaw(samp.yaw);

    // 220 m to driver's LEFT -> Pacific Ocean (seabed < -5 m)
    const seaH = field.getTerrainHeight(samp.x + left.x * 220, samp.z + left.z * 220);
    assert.ok(seaH < -3, `Expected Pacific Ocean (< -3m) on driver LEFT southbound, got ${seaH.toFixed(1)}m`);

    // 600 m to driver's RIGHT -> Coastal Range emerald mountains (> 80 m)
    const mtnH = field.getTerrainHeight(samp.x + right.x * 600, samp.z + right.z * 600);
    assert.ok(mtnH > 80, `Expected Coastal Range mountains (> 80m) on driver RIGHT southbound, got ${mtnH.toFixed(1)}m`);
  });

  it("verifies Babylon LH pitch convention: rotation.x = -pitch tilts vehicle nose UP on uphill grade", () => {
    const uphillPitch = 0.08; // ~8% climb
    const m = Matrix.RotationYawPitchRoll(0, -uphillPitch, 0);
    const fwd = Vector3.TransformNormal(new Vector3(0, 0, 1), m);
    assert.ok(fwd.y > 0.075, `Expected vehicle forward +Z to point UP (+Y) on uphill climb, got fwd.y=${fwd.y}`);
  });
});
