// Phase-1 Multi-Preset Verification & Visual Evidence Capture (Real-GPU Headless Chrome).
// Uses free ports 4176 / 9336 (NEVER touches 5173!).
//
// Tests Low, Medium, and High presets (served from `npx vite build --base ./`),
// asserts every Phase-1 architecture & performance budget (<350 draw calls Med/High,
// <90 materials, 3D elevation conformance, ocean-left southbound, two-way right-hand traffic,
// multi-edge A* junction navigation, 0 page errors) and captures all 8 visual shots:
//   - docs/screenshots/p1-world-01-ta11-coast.jpg
//   - docs/screenshots/p1-world-02-ta9-valley.jpg
//   - docs/screenshots/p1-world-03-junction.jpg
//   - docs/screenshots/p1-world-04-mountain-pass.jpg
//   - docs/screenshots/p1-world-05-tunnel.jpg
//   - docs/screenshots/p1-world-06-bridge.jpg
//   - docs/screenshots/p1-world-07-depot.jpg
//   - docs/screenshots/p1-world-08-worldmap.jpg
//
// Usage: npx vite build --base ./ && node scripts/verify-phase1.mjs

import { spawn, spawnSync } from "node:child_process";
import { writeFileSync, mkdirSync, rmSync } from "node:fs";
import http from "node:http";

const PORT = Number(process.env.TTS_PORT || 4176);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9336);
const BASE = `http://127.0.0.1:${PORT}/`;
const SHOTS = new URL("../docs/screenshots/", import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

const results = {};
const pageErrors = [];
let failures = 0;

function check(name, cond, detail = "") {
  results[name] = { pass: !!cond, detail: String(detail) };
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
  if (!cond) failures++;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function httpGet(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => { res.resume(); res.on("end", () => resolve(res.statusCode)); }).on("error", reject);
  });
}
async function waitForHttp(url, timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if ((await httpGet(url)) < 500) return; } catch { /* retry */ }
    await sleep(300);
  }
  throw new Error("timeout waiting for " + url);
}

const preview = spawn(
  "node_modules/.bin/vite",
  ["preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"],
  { cwd: new URL("..", import.meta.url).pathname, stdio: "ignore" },
);

const PROFILE_DIR = `/tmp/tts-p1-verify-${Date.now()}`;
const chrome = spawn("google-chrome", [
  "--headless=new", "--no-sandbox", "--disable-dev-shm-usage",
  "--use-gl=angle", "--use-angle=gl", "--ignore-gpu-blocklist", "--enable-gpu",
  `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${PROFILE_DIR}`,
  "--window-size=1280,720", "--mute-audio", "about:blank",
], { stdio: "ignore" });

let ws;
const telemetry = { low: {}, medium: {}, high: {} };

const POSES = [
  {
    id: "ta11_coast",
    label: "台11線 Coast (Southbound)",
    setupExpr: `(() => {
      const t = window.__tts;
      t.setAutopilot(false);
      t.toggleWorldMap(false);
      t.clearCamOverride();
      t.teleportToEdge('e_ta11_fengbin_shitiping', 0.45, 1);
      t.setCamera('chase');
      const tr = t.truck;
      const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw);
      const rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
      t.setCamOverride(
        tr.x - fx * 19 - rx * 2.5, tr.y + 7.2, tr.z - fz * 19 - rz * 2.5,
        tr.x + fx * 35 - rx * 4.0, tr.y + 3.0, tr.z + fz * 35 - rz * 4.0,
      );
      return true;
    })()`,
    shot: "p1-world-01-ta11-coast.jpg",
  },
  {
    id: "ta9_valley",
    label: "台9線 Rift Valley (Chishang)",
    setupExpr: `(() => {
      const t = window.__tts;
      t.setAutopilot(false);
      t.toggleWorldMap(false);
      t.clearCamOverride();
      t.teleportToEdge('e_ta9_yuli_chishang', 0.62, 1);
      t.setCamera('chase');
      const tr = t.truck;
      const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw);
      const rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
      t.setCamOverride(
        tr.x - fx * 20 - rx * 4.5, tr.y + 9.0, tr.z - fz * 20 - rz * 4.5,
        tr.x + fx * 38 + rx * 2.0, tr.y + 4.5, tr.z + fz * 38 + rz * 2.0,
      );
      return true;
    })()`,
    shot: "p1-world-02-ta9-valley.jpg",
  },
  {
    id: "junction",
    label: "長濱路口 Junction (台11線 × 台30線)",
    setupExpr: `(() => {
      const t = window.__tts;
      t.setAutopilot(false);
      t.toggleWorldMap(false);
      t.clearCamOverride();
      t.teleportToJunction('n_changbin', 46, 'e_ta11_shitiping_changbin');
      t.setCamera('chase');
      const tr = t.truck;
      const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw);
      const rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
      t.setCamOverride(
        tr.x - fx * 18 - rx * 2.2, tr.y + 7.8, tr.z - fz * 18 - rz * 2.2,
        tr.x + fx * 36, tr.y + 3.8, tr.z + fz * 36,
      );
      return true;
    })()`,
    shot: "p1-world-03-junction.jpg",
  },
  {
    id: "mountain_pass",
    label: "台11甲 光豐公路 Mountain Pass",
    setupExpr: `(() => {
      const t = window.__tts;
      t.setAutopilot(false);
      t.toggleWorldMap(false);
      t.clearCamOverride();
      t.teleportToEdge('e_ta11a_west_climb', 0.62, 1);
      t.setCamera('chase');
      const tr = t.truck;
      const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw);
      const rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
      t.setCamOverride(
        tr.x - fx * 21 + rx * 5.2, tr.y + 8.4, tr.z - fz * 21 + rz * 5.2,
        tr.x + fx * 32, tr.y + 5.0, tr.z + fz * 32,
      );
      return true;
    })()`,
    shot: "p1-world-04-mountain-pass.jpg",
  },
  {
    id: "tunnel",
    label: "玉長隧道 Yuchang Tunnel Portal & Interior",
    setupExpr: `(() => {
      const t = window.__tts;
      t.setAutopilot(false);
      t.toggleWorldMap(false);
      t.clearCamOverride();
      // Place rig right at the West Portal approach entering 玉長隧道 so portal facade, signage & lighted interior vault all read clearly!
      t.teleportToEdge('e_ta30_west_climb', 0.965, 1);
      t.setCamera('chase');
      const tr = t.truck;
      const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw);
      const rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
      t.setCamOverride(
        tr.x - fx * 22 - rx * 2.8, tr.y + 6.2, tr.z - fz * 22 - rz * 2.8,
        tr.x + fx * 55, tr.y + 4.4, tr.z + fz * 55,
      );
      return true;
    })()`,
    shot: "p1-world-05-tunnel.jpg",
  },
  {
    id: "bridge",
    label: "東河橋 Donghe River-Mouth Arch Bridge",
    setupExpr: `(() => {
      const t = window.__tts;
      t.setAutopilot(false);
      t.toggleWorldMap(false);
      t.clearCamOverride();
      t.teleportToEdge('e_ta11_donghe_bridge', 0.42, 1);
      t.setCamera('chase');
      const tr = t.truck;
      const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw);
      const rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
      // Elevated 3/4 view showing iconic twin red arch bridge, truck on deck, piers & turquoise river estuary below!
      t.setCamOverride(
        tr.x - fx * 36 - rx * 14, tr.y + 12.5, tr.z - fz * 36 - rz * 14,
        tr.x + fx * 28, tr.y + 3.5, tr.z + fz * 28,
      );
      return true;
    })()`,
    shot: "p1-world-06-bridge.jpg",
  },
  {
    id: "depot",
    label: "花蓮港 Graded Depot Terrace",
    setupExpr: `(() => {
      const t = window.__tts;
      t.setAutopilot(false);
      t.toggleWorldMap(false);
      t.clearCamOverride();
      t.teleportToDepot('hualien');
      t.setCamera('chase');
      const d = t.world.depots[0];
      const fx = d.tangent.x, fz = d.tangent.z;
      const ox = d.outward.x, oz = d.outward.z;
      t.setCamOverride(
        d.zoneCenter.x - fx * 34 - ox * 14, d.elevation + 13.5, d.zoneCenter.z - fz * 34 - oz * 14,
        d.zoneCenter.x + fx * 2 + ox * 6, d.elevation + 2.8, d.zoneCenter.z + fz * 2 + oz * 6,
      );
      return true;
    })()`,
    shot: "p1-world-07-depot.jpg",
  },
];

try {
  await waitForHttp(BASE, 20000);
  await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/version`, 20000);
  const ver = JSON.parse(await new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${CDP_PORT}/json/version`, (res) => {
      let b = ""; res.on("data", (d) => (b += d)); res.on("end", () => resolve(b));
    }).on("error", reject);
  }));

  ws = new WebSocket(ver.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

  let msgId = 0;
  const pending = new Map();
  const handlers = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    for (const h of handlers) h(m);
  };
  const send = (method, params = {}, sessionId = undefined) => new Promise((resolve) => {
    const id = ++msgId;
    pending.set(id, (m) => resolve(m.result ?? m));
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });

  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const S = (method, params = {}) => send(method, params, sessionId);
  handlers.push((m) => {
    if (m.sessionId !== sessionId) return;
    if (m.method === "Runtime.exceptionThrown") {
      pageErrors.push("exception: " + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || "?"));
    } else if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
      pageErrors.push("console.error: " + m.params.args.map((a) => a.value ?? a.description ?? "").join(" "));
    } else if (m.method === "Log.entryAdded" && m.params.entry.level === "error") {
      pageErrors.push("log: " + m.params.entry.text);
    }
  });
  await S("Page.enable");
  await S("Runtime.enable");
  await S("Log.enable");
  await S("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

  const ev = async (expr) => {
    const r = await S("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) {
      throw new Error("eval failed: " + JSON.stringify(r.exceptionDetails).slice(0, 500) + "\nexpr: " + expr.slice(0, 140));
    }
    return r.result?.value;
  };
  const waitFor = async (expr, timeoutMs = 60000, label = expr) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      const v = await ev(expr).catch(() => undefined);
      if (v) return v;
      await sleep(300);
    }
    throw new Error("timeout waiting for: " + label);
  };
  const shot = async (name) => {
    const r = await S("Page.captureScreenshot", { format: "jpeg", quality: 88 });
    writeFileSync(SHOTS + name, Buffer.from(r.data, "base64"));
    console.log("  captured:", name);
  };

  async function samplePoseStats(durationMs = 1300) {
    const samples = [];
    const t0 = Date.now();
    while (Date.now() - t0 < durationMs) {
      const s = await ev("window.__tts.state()");
      samples.push({ dc: s.drawCalls, fps: s.fps, am: s.activeMeshes, mats: s.materials, sc: s.shadowCasters });
      await sleep(220);
    }
    const dcAvg = Math.round(samples.reduce((a, b) => a + b.dc, 0) / samples.length);
    const dcMax = Math.max(...samples.map((x) => x.dc));
    const fpsAvg = Math.round(samples.reduce((a, b) => a + b.fps, 0) / samples.length);
    const last = samples[samples.length - 1];
    return { drawCallsAvg: dcAvg, drawCallsMax: dcMax, fpsAvg, activeMeshes: last.am, materials: last.mats, shadowCasters: last.sc };
  }

  async function runPreset(preset, captureShots) {
    console.log(`\n=== PRESET: ${preset.toUpperCase()} ===`);
    await S("Page.navigate", { url: `${BASE}?quality=${preset}&start=1` });
    await waitFor("!!(window.__tts && window.__tts.state().started)", 60000, `${preset} boot`);
    await sleep(1200);

    const boot = await ev("window.__tts.state()");
    check(`[${preset}] 8 depots & ~30 km RoadGraph loaded`,
      boot.depots.length === 8 && boot.road.totalLength >= 22000,
      `depots=${boot.depots.length} totalKm=${(boot.road.totalLength / 1000).toFixed(2)}`);
    check(`[${preset}] GLB props loaded (containers + km posts)`,
      boot.glbLoadedCount >= 2 && boot.glbInstanceCount >= 60,
      `glbs=${boot.glbLoadedCount} instances=${boot.glbInstanceCount}`);
    check(`[${preset}] materials < 90`, boot.materials < 90, `materials=${boot.materials}`);
    check(`[${preset}] two-way right-hand AI traffic`,
      boot.traffic.total >= 6 && boot.traffic.dirPos > 0 && boot.traffic.dirNeg > 0 && boot.traffic.rightLaneCount === boot.traffic.total,
      JSON.stringify(boot.traffic));

    for (const p of POSES) {
      await ev(p.setupExpr);
      await sleep(700);
      const stats = await samplePoseStats(1000);
      telemetry[preset][p.id] = stats;
      check(`[${preset}] ${p.id} drawCalls < 350`, stats.drawCallsMax < 350,
        `avg=${stats.drawCallsAvg} max=${stats.drawCallsMax} fps=${stats.fpsAvg} mats=${stats.materials} am=${stats.activeMeshes} sc=${stats.shadowCasters}`);
      check(`[${preset}] ${p.id} materials < 90`, stats.materials < 90, `mats=${stats.materials}`);
      if (captureShots && p.shot) {
        await shot(p.shot);
      }
    }

    // Extra elevation & tunnel interior verification on High
    if (preset === "high") {
      // 1) Inside 玉長隧道 center: verify inTunnel=true, y ~ 91m, chase camera stays inside tunnel ceiling (< y + 5.5)
      await ev(`(() => {
        const t = window.__tts;
        t.clearCamOverride();
        t.teleportToEdge('e_ta30_yuchang_tunnel', 0.5, 1);
        t.setCamera('chase');
        return true;
      })()`);
      await sleep(600);
      const tunSt = await ev(`(() => {
        const t = window.__tts;
        const s = t.state();
        return { inTunnel: s.road.inTunnel, truckY: s.truck.y, camY: t.camera.position.y, drawCalls: s.drawCalls };
      })()`);
      check("[high] inside 玉長隧道: inTunnel=true, y≈91m, chase cam under vault ceiling",
        tunSt.inTunnel === true && tunSt.truckY > 85 && tunSt.camY < tunSt.truckY + 5.6 && tunSt.drawCalls < 350,
        JSON.stringify(tunSt));

      // 2) Mountain pass elevation & pitch conformance
      await ev(`window.__tts.clearCamOverride(); window.__tts.teleportToEdge('e_ta11a_west_climb', 0.65, 1);`);
      await sleep(300);
      const passSt = await ev("window.__tts.state()");
      check("[high] 台11甲 climb conforms 3D elevation (>65m) & non-zero uphill pitch",
        passSt.truck.y > 65 && passSt.truck.pitch > 0.02,
        `y=${passSt.truck.y.toFixed(1)}m pitch=${(passSt.truck.pitch * 180 / Math.PI).toFixed(2)}deg grade=${passSt.road.gradePct}%`);

      // 3) Ocean LEFT southbound check on 台11線
      const coastGeo = await ev(`(() => {
        const t = window.__tts;
        t.teleportToEdge('e_ta11_fengbin_shitiping', 0.5, 1);
        const tr = t.truck;
        const leftX = -Math.cos(tr.yaw), leftZ = Math.sin(tr.yaw);
        const rightX = Math.cos(tr.yaw), rightZ = -Math.sin(tr.yaw);
        const seaH = t.world.terrainField.getTerrainHeight(tr.x + leftX * 220, tr.z + leftZ * 220);
        const mtnH = t.world.terrainField.getTerrainHeight(tr.x + rightX * 500, tr.z + rightZ * 500);
        return { yaw: tr.yaw, seaH, mtnH };
      })()`);
      check("[high] heading South on 台11線 puts Pacific Ocean LEFT (< -2m) & Coastal Range RIGHT (> 60m)",
        coastGeo.seaH < -2 && coastGeo.mtnH > 60,
        `seaH=${coastGeo.seaH.toFixed(1)}m mtnH=${coastGeo.mtnH.toFixed(1)}m`);

      // 4) Interactive World Map (M key) + corridor route preference switching + Screenshot 8!
      await ev(`(() => {
        const t = window.__tts;
        // Stage a long north-to-south job (花蓮港 -> 富岡/臺東) so Coastal vs Valley corridors show dramatically!
        const hualien = t.world.depots.find(d => d.id === 'hualien');
        const taitung = t.world.depots.find(d => d.id === 'taitung');
        t.jobs.newJob(hualien, taitung);
        t.jobs.state.phase = 'toDeliver';
        t.jobs.state.targetDepot = taitung;
        t.teleportToDepot('hualien');
        t.setRoutePreference('coastal');
        t.toggleWorldMap(true);
        return true;
      })()`);
      await sleep(700);
      const mapCoast = await ev("window.__tts.state()");
      check("[high] M World Map opens with Coastal 台11線 route",
        mapCoast.worldMapOpen === true && mapCoast.route.found && mapCoast.route.corridors.includes("台11線"),
        JSON.stringify(mapCoast.route));

      // Switch to Valley 台9線 route via UI button click & verify route switches cleanly!
      await ev(`document.querySelector('#wmPrefValley').click()`);
      await sleep(500);
      const mapValley = await ev("window.__tts.state()");
      check("[high] World Map Valley preference switches route to 台9線",
        mapValley.route.found && mapValley.route.corridors.includes("台9線") && mapValley.route.totalLengthM !== mapCoast.route.totalLengthM,
        JSON.stringify(mapValley.route));

      // Show scenic cross-corridor route (花蓮港 -> 池上 or 光復 -> 豐濱) or Coastal route for screenshot 8
      await ev(`(() => {
        const t = window.__tts;
        const hualien = t.world.depots.find(d => d.id === 'hualien');
        const yuli = t.world.depots.find(d => d.id === 'yuli');
        t.jobs.newJob(hualien, yuli);
        t.jobs.state.phase = 'toDeliver';
        t.jobs.state.targetDepot = yuli;
        t.teleportToEdge('e_ta11_yanliao_fengbin', 0.4, 1);
        t.setRoutePreference('fastest');
        t.toggleWorldMap(true);
        return true;
      })()`);
      await sleep(700);
      await shot("p1-world-08-worldmap.jpg");
      await ev(`window.__tts.toggleWorldMap(false)`);

      // 5) Multi-edge A* Autopilot Junction & Elevation Navigation Test:
      // Start 90 m north of 長濱路口 (n_changbin) with destination 玉里 (yuli) -> autopilot must turn RIGHT onto 台30線 & climb!
      await ev(`(() => {
        const t = window.__tts;
        t.clearCamOverride();
        const chenggong = t.world.depots.find(d => d.id === 'chenggong');
        const yuli = t.world.depots.find(d => d.id === 'yuli');
        t.jobs.newJob(chenggong, yuli);
        t.jobs.state.phase = 'toDeliver';
        t.jobs.state.targetDepot = yuli;
        t.setRoutePreference('fastest');
        t.teleportToJunction('n_changbin', 85, 'e_ta11_shitiping_changbin');
        t.setAutopilot(true);
        return true;
      })()`);
      const tStart = Date.now();
      let turnedOntoTa30 = false;
      let maxElevSeen = 0;
      let lastAuto = null;
      while (Date.now() - tStart < 45000) {
        lastAuto = await ev("window.__tts.state()");
        if (lastAuto.truck.y > maxElevSeen) maxElevSeen = lastAuto.truck.y;
        if (lastAuto.road.routeCode === "台30線" && lastAuto.truck.y > 22) {
          turnedOntoTa30 = true;
          break;
        }
        await sleep(400);
      }
      await ev(`window.__tts.setAutopilot(false)`);
      check("[high] autopilot navigates A* junction turn (台11線 -> 台30線) & climbs elevation cleanly",
        turnedOntoTa30,
        `edge=${lastAuto?.road.edgeId} route=${lastAuto?.road.routeCode} y=${lastAuto?.truck.y?.toFixed(1)}m maxY=${maxElevSeen.toFixed(1)}m dist=${lastAuto?.road.dist?.toFixed(1)}m`);
    }
  }

  await runPreset("low", false);
  await runPreset("medium", false);
  await runPreset("high", true);

  check("zero page errors across Low, Medium, and High", pageErrors.length === 0, pageErrors.slice(0, 6).join(" | ") || "none");

  console.log("\n==== PHASE-1 MULTI-PRESET SUMMARY ====");
  console.log(JSON.stringify({
    failures,
    passed: Object.values(results).filter((r) => r.pass).length,
    total: Object.keys(results).length,
    telemetry,
    pageErrors,
  }, null, 2));
} catch (err) {
  failures++;
  console.error("HARNESS ERROR:", err?.message || err);
  console.log(JSON.stringify({ results, pageErrors }, null, 2));
} finally {
  try { ws?.close(); } catch {}
  try { spawnSync("pkill", ["-9", "-f", PROFILE_DIR]); } catch {}
  try { chrome.kill("SIGKILL"); } catch {}
  try { preview.kill("SIGKILL"); } catch {}
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch {}
}
process.exit(failures ? 1 : 0);
