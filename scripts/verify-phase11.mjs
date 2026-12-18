// Phase 11 verification harness: directed GPS fix, 台30 玉長公路 + 玉長隧道,
// real Job Board RoadGraph splines & scroll polish, 4-way MOTC signalized Yuli/Guangfu
// intersections, 5-archetype instanced traffic & slow-lane scooters with night emissives,
// 1:1 3-bay owned garage, wire-free gas stations, 區間測速 truss gantries, terraced
// Chishang paddies, 90° recessed depot docks & Hualien Port scale — all under
// /subpath/tts/ with strict <300 draws / <80 mats target and /tmp Chrome teardown.
// Usage: npx vite build --base ./ && timeout -k 10 300 node scripts/verify-phase11.mjs

import { spawn, spawnSync } from "node:child_process";
import { createReadStream, existsSync, rmSync, statSync } from "node:fs";
import http from "node:http";
import { extname, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4198);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9361);
const SUBPATH = "/subpath/tts";
const BASE = `http://127.0.0.1:${PORT}${SUBPATH}/`;
const ROOT = resolve(new URL("..", import.meta.url).pathname);
const DIST_DIR = resolve(ROOT, "dist");

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".wasm": "application/wasm", ".glb": "model/gltf-binary",
  ".env": "application/octet-stream", ".3dl": "text/plain; charset=utf-8", ".wav": "audio/wav",
  ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".json": "application/json",
};
const pageErrors = [];
const http404s = [];
const loadedAssets = new Set();
let failures = 0;
const results = {};
const budgets = [];
const T0 = Date.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function check(name, cond, detail = "") {
  results[name] = { pass: !!cond, detail: String(detail) };
  const el = ((Date.now() - T0) / 1000).toFixed(1).padStart(5);
  console.log(`[${el}s] ${cond ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
  if (!cond) failures++;
}
function recordBudget(label, s) {
  budgets.push({ label, draws: s.drawCalls ?? s.draws ?? 0, mats: s.materials ?? s.mats ?? 0, quality: s.quality });
}

const server = http.createServer((req, res) => {
  const urlPath = (req.url || "/").split("?")[0];
  if (!urlPath.startsWith(SUBPATH)) { http404s.push(urlPath); res.writeHead(404); res.end("Not Found"); return; }
  let rel = urlPath.slice(SUBPATH.length);
  if (rel === "" || rel === "/") rel = "/index.html";
  const filePath = resolve(DIST_DIR, "." + rel);
  if (!filePath.startsWith(DIST_DIR) || !existsSync(filePath) || !statSync(filePath).isFile()) {
    http404s.push(urlPath); res.writeHead(404); res.end("Not Found"); return;
  }
  res.writeHead(200, { "Content-Type": MIME[extname(filePath)] || "application/octet-stream", "Cache-Control": "no-cache" });
  if (req.method === "HEAD") { res.end(); return; }
  createReadStream(filePath).pipe(res);
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));

const PROFILE_DIR = `/tmp/tts-p11-verify-${Date.now()}`;
const chrome = spawn("google-chrome", [
  "--headless=new", "--no-sandbox", "--disable-dev-shm-usage",
  "--use-gl=angle", "--use-angle=gl", "--ignore-gpu-blocklist", "--enable-gpu",
  `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${PROFILE_DIR}`,
  "--window-size=1280,720", "--mute-audio", "about:blank",
], { stdio: "ignore" });

let ws;
try {
  let ver;
  const tCdp = Date.now();
  for (;;) {
    try {
      ver = await new Promise((resolveP, rejectP) => {
        http.get(`http://127.0.0.1:${CDP_PORT}/json/version`, (r) => {
          let b = ""; r.on("data", (d) => b += d); r.on("end", () => resolveP(JSON.parse(b)));
        }).on("error", rejectP);
      });
      if (ver?.webSocketDebuggerUrl) break;
    } catch { /* retry */ }
    if (Date.now() - tCdp > 25000) throw new Error("timeout waiting for CDP");
    await sleep(300);
  }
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
  const send = (method, params = {}, sessionId = undefined) => new Promise((resolveP) => {
    const id = ++msgId;
    pending.set(id, (m) => resolveP(m.result ?? m));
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
    } else if (m.method === "Network.responseReceived") {
      const u = m.params.response?.url ?? "";
      if (m.params.response?.status >= 400 && (u.includes(SUBPATH) || u.includes(`:${PORT}`))) {
        http404s.push(`${m.params.response.status} ${u}`);
      }
      const idx = u.indexOf(SUBPATH + "/");
      if (idx >= 0) loadedAssets.add(u.slice(idx + SUBPATH.length));
    } else if (m.method === "Network.loadingFailed") {
      const rid = m.params.requestId;
      if (rid) http404s.push(`failed ${rid} ${m.params.errorText ?? ""}`);
    }
  });
  await S("Page.enable", {});
  await S("Runtime.enable", {});
  await S("Log.enable", {});
  await S("Network.enable", {});
  await S("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

  const ev = async (expr) => {
    const r = await S("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error("evaluate failed: " + JSON.stringify(r.exceptionDetails).slice(0, 500) + " expr: " + expr.slice(0, 160));
    return r.result?.value;
  };
  const st = () => ev("window.__tts ? window.__tts.state() : null");
  async function waitFor(fnExpr, timeoutMs, label) {
    const t0 = Date.now();
    for (;;) {
      const v = await ev(fnExpr).catch(() => undefined);
      if (v) return v;
      if (Date.now() - t0 > timeoutMs) throw new Error("timeout: " + label);
      await sleep(250);
    }
  }
  const key = (type, code, keyName, vk) => S("Input.dispatchKeyEvent", { type, code, key: keyName, windowsVirtualKeyCode: vk });
  const keyTap = async (code, keyName, vk, ms = 80) => {
    await key("rawKeyDown", code, keyName, vk);
    await sleep(ms);
    await key("keyUp", code, keyName, vk);
    await sleep(150);
  };

  // =====================================================================
  // A. High launchpad boot, p11 telemetry & budgets
  // =====================================================================
  await S("Page.navigate", { url: BASE + "?quality=high" });
  await waitFor("!!(window.__tts && window.__tts.state() && !window.__tts.state().started)", 120000, "launchpad boot");
  await waitFor("window.__tts.state().drawCalls > 90", 25000, "launchpad render").catch(() => undefined);
  await sleep(1500);
  const lp = await st();
  recordBudget("High Launchpad", lp);
  check("High Launchpad budget within target (<300 draws / <80 mats)", lp.drawCalls < 300 && lp.materials < 80, `draws=${lp.drawCalls} mats=${lp.materials}`);
  const requiredAssets = [
    "/assets/models/ai-sedan.glb", "/assets/models/ai-blue-truck.glb", "/assets/models/ai-dump-truck.glb",
    "/assets/models/ai-bus.glb", "/assets/models/ai-scooter.glb",
  ];
  check("All 5 regional vehicle archetype GLBs served under /subpath/tts/", requiredAssets.every((u) => loadedAssets.has(u)), `loaded=${requiredAssets.filter((u) => loadedAssets.has(u)).length}/5`);

  await ev(`document.querySelector('#startBtn')?.click()`);
  await waitFor("window.__tts.state().started", 30000, "started");
  await sleep(700);
  await ev(`window.__tts.setPaused(false); window.__tts.setAutopilot(false);`);
  await ev(`window.__tts.debugSetSim({ money: 12_000_000, speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });`);
  await ev(`(() => {
    window.__p11Job = (fromId, toId) => {
      const t = window.__tts;
      const f = t.world.depots.find(d => d.id === fromId);
      const to = t.world.depots.find(d => d.id === toId);
      t.jobs.newJob(f, to);
      t.jobs.state.phase = "toDeliver";
      t.jobs.state.targetDepot = to;
      return true;
    };
    return true;
  })()`);

  // =====================================================================
  // B. Directed GPS fix across 台11 / 台9 / 台11甲 / 台30 + real U-turn on reverse
  // =====================================================================
  {
    const samples = [
      { code: "台11線", from: "hualien", to: "taitung", edge: "e_ta11_yanliao_fengbin", frac: 0.45, dir: 1 },
      { code: "台9線", from: "hualien", to: "chishang", edge: "e_ta9_guangfu_ruisui", frac: 0.45, dir: 1 },
      { code: "台11甲", from: "guangfu", to: "fengbin", edge: "e_ta11a_west_climb", frac: 0.42, dir: 1 },
      { code: "台30線", from: "yuli", to: "chenggong", edge: "e_ta30_west_climb", frac: 0.36, dir: 1 },
    ];
    const details = [];
    let allClean = true;
    for (const sm of samples) {
      await ev(`(() => {
        const t = window.__tts;
        window.__p11Job(${JSON.stringify(sm.from)}, ${JSON.stringify(sm.to)});
        t.setCamera('chase');
        t.teleportToEdge(${JSON.stringify(sm.edge)}, ${sm.frac}, ${sm.dir});
        t.debugSetSim({ speedKmh: 42, handbrake: false, fatigue: 0, dmg: 0 });
      })()`);
      await sleep(350);
      let clean = true;
      let last = null;
      for (let k = 0; k < 6; k++) {
        await ev(`window.__tts.debugSetSim({ speedKmh: 42, handbrake: false })`);
        await sleep(160);
        last = await ev(`(() => {
          const s = window.__tts.state();
          return {
            corridors: s.route?.corridors ?? [],
            next: s.route?.nextTurn ?? null,
            dot: s.route?.yawDot ?? 0,
            wrongSec: s.route?.wrongWaySec ?? 0,
            gps: document.getElementById('gpsTurnText')?.textContent ?? '',
            fwd: s.input.throttle,
          };
        })()`);
        if (last.next?.uTurn === true || last.gps.includes("迴轉") || last.gps.includes("U-turn") || last.wrongSec > 0.05 || last.dot < 0.3) {
          clean = false;
        }
      }
      const hasCorridor = last && last.corridors.includes(sm.code);
      if (!clean || !hasCorridor) allClean = false;
      details.push(`${sm.code}:${clean ? "ok" : "UTURN"} dot=${last?.dot} corr=${hasCorridor} gps="${(last?.gps ?? "").slice(0, 18)}"`);
    }
    check("Directed GPS: forward travel on 台11/台9/台11甲/台30 never shows false 請迴轉", allClean, details.join(" | "));

    // Genuine reversed heading still detects U-turn with sustained wrong-way timer.
    await ev(`(() => {
      const t = window.__tts;
      window.__p11Job('hualien', 'taitung');
      t.teleportToEdge('e_ta11_yanliao_fengbin', 0.5, -1);
      t.debugSetSim({ speedKmh: 0, handbrake: true });
    })()`);
    await sleep(850);
    const rev = await ev(`(() => {
      const s = window.__tts.state();
      return { next: s.route?.nextTurn ?? null, gps: document.getElementById('gpsTurnText')?.textContent ?? '', wrongSec: s.route?.wrongWaySec ?? 0, dot: s.route?.yawDot ?? 0 };
    })()`);
    check("Directed GPS: sustained reverse travel genuinely triggers 請迴轉 U-turn 返回路線",
      rev.next?.uTurn === true && rev.gps.includes("迴轉") && rev.gps.includes("U-turn") && rev.wrongSec >= 0.24 && rev.dot < -0.35,
      `dot=${rev.dot} wrongSec=${rev.wrongSec} gps="${rev.gps}"`);
  }

  // =====================================================================
  // C. 台30 玉長公路 + 玉長隧道 + multi-corridor A*/Job Board routing
  // =====================================================================
  {
    await ev(`(() => {
      const t = window.__tts;
      window.__p11Job('yuli', 'chenggong');
      t.setCamera('chase');
      t.teleportToEdge('e_ta30_yuchang_tunnel', 0.5, 1);
      t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
    })()`);
    await sleep(900);
    const tunnel = await ev(`(() => {
      const t = window.__tts; const s = t.state(); const sc = t.world.scene;
      const names = ['tunnelSign_west', 'tunnelSign_east', 'tunnelLights_e_ta30_yuchang_tunnel', 'tunnelLightPools_e_ta30_yuchang_tunnel', 'tunnelPortal_west', 'tunnelPortal_east'];
      const meshes = names.map(n => ({ n, exists: !!sc.getMeshByName(n) && sc.getMeshByName(n).isEnabled() }));
      const rYC = t.world.findRouteBetweenDepots('yuli', 'chenggong');
      const rGF = t.world.findRouteBetweenDepots('guangfu', 'fengbin');
      const codes = new Set();
      for (const c of t.jobs.market) {
        if (!c.legs) continue;
        for (const l of c.legs) {
          const r = t.world.findRouteBetweenDepots(l.fromId, l.toId);
          for (const st of r.steps) codes.add(st.edge.routeCode);
        }
      }
      return {
        inTunnel: s.road.inTunnel, routeCode: s.road.routeCode, elev: s.truck.y,
        meshes,
        ycCodes: [...new Set(rYC.steps.map(x => x.edge.routeCode))],
        gfCodes: [...new Set(rGF.steps.map(x => x.edge.routeCode))],
        marketCodes: [...codes],
        signKeys: s.phase7.signAtlas.keys.filter(k => k.includes('玉長')).length,
        corridors: s.route?.corridors ?? [],
      };
    })()`);
    check("台30 玉長公路 graph + A* (玉里↔成功 via 玉長隧道) + illuminated tunnel portal signage/lighting",
      tunnel.inTunnel === true && tunnel.routeCode === "台30線" && tunnel.elev > 120 &&
      tunnel.meshes.every((m) => m.exists) && tunnel.ycCodes.some((c) => c === "台30線") &&
      tunnel.gfCodes.includes("台11甲") && tunnel.signKeys >= 1,
      `inTunnel=${tunnel.inTunnel} route=${tunnel.routeCode} y=${tunnel.elev.toFixed(1)} meshes=${tunnel.meshes.map(m => m.n + ":" + m.exists).join(",")}`);
    check("Job Board / A* multi-leg contracts route across BOTH 台30 and 台11甲 (not only perimeter corridors)",
      tunnel.ycCodes.includes("台30線") && tunnel.gfCodes.includes("台11甲") &&
      tunnel.marketCodes.includes("台30線") && tunnel.marketCodes.includes("台11甲"),
      `marketCorridors=${tunnel.marketCodes.join(",")}`);
  }

  // =====================================================================
  // D. 4-way signalized Yuli intersection: phases, crosswalk, left-turn pocket, AI stop-line
  // =====================================================================
  {
    await ev(`(() => {
      const t = window.__tts;
      window.__p11Job('hualien', 'taitung');
      t.setCamera('chase');
      t.teleportToJunction('n_yuli', 36, 'e_ta9_ruisui_yuli');
      t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
    })()`);
    await sleep(1100);
    const yuli = await ev(`(() => {
      const t = window.__tts; const s = t.state();
      const g = t.world.graph;
      const ctrl = t.world.trafficLights.controller;
      const apps = ctrl.approaches.filter(a => a.nodeId === 'n_yuli');
      // Cycle aspects deterministically through a full 30 s signal cycle.
      const seen0 = new Set(), seen1 = new Set();
      let bothGreen = 0;
      const savedT = ctrl.timeSec;
      for (let tt = 0; tt <= 30.01; tt += 0.25) {
        ctrl.timeSec = tt;
        const a0 = ctrl.getGroupAspect('n_yuli', 0);
        const a1 = ctrl.getGroupAspect('n_yuli', 1);
        seen0.add(a0); seen1.add(a1);
        if (a0 === 'green' && a1 === 'green') bothGreen++;
      }
      ctrl.timeSec = savedT;
      t.world.trafficLights.update(0.016);
      const lens = ['sigLensRedMaster', 'sigLensAmberMaster', 'sigLensGreenMaster'].map(n => ({
        n, exists: !!t.world.scene.getMeshByName(n), count: t.world.scene.getMeshByName(n)?.thinInstanceCount ?? 0,
      }));
      const node = g.getNode('n_yuli');
      return {
        kind: node?.kind,
        crossEdges: g.getConnectedEdges('n_yuli').length,
        crossStreet: g.getEdge('e_yuli_cross_w')?.style,
        approaches: apps.length,
        p11: s.phase11.chunk,
        seen0: [...seen0].sort(), seen1: [...seen1].sort(), bothGreen,
        lens,
        summon: s.trafficLights,
      };
    })()`);
    check("Yuli is a true 4-way MOTC intersection with paved cross-street, 4 approaches, 枕木紋 crosswalks & left-turn arrows",
      yuli.kind === "junction_4way" && yuli.crossEdges >= 4 && yuli.crossStreet === "town" && yuli.approaches >= 4 &&
      yuli.p11.fourWayBuilt.includes("n_yuli") && yuli.p11.fourWayCrosswalkBars >= 32 &&
      yuli.p11.fourWayLeftTurnArrows >= 2 && yuli.p11.fourWayLeftTurnPockets >= 2 &&
      yuli.p11.crossStreetTowns.includes("town_yuli_cross"),
      `kind=${yuli.kind} edges=${yuli.crossEdges} approaches=${yuli.approaches} bars=${yuli.p11.fourWayCrosswalkBars} arrows=${yuli.p11.fourWayLeftTurnArrows} towns=${yuli.p11.crossStreetTowns.join(",")}`);
    check("4-way signal heads cycle Green → Amber → Red on both phase groups, never conflicting, with glowing ThinInstance lenses",
      yuli.seen0.join(",") === "amber,green,red" && yuli.seen1.join(",") === "amber,green,red" && yuli.bothGreen === 0 &&
      yuli.lens.every((l) => l.exists && l.count > 0),
      `g0=${yuli.seen0.join("/")} g1=${yuli.seen1.join("/")} bothGreen=${yuli.bothGreen} lens=${JSON.stringify(yuli.lens)}`);

    // AI stop-line compliance: red phase must stop an approaching 台9 sedan cleanly behind the stop bar.
    const stopTest = await ev(`(() => {
      const t = window.__tts; const ctrl = t.world.trafficLights.controller; const g = t.world.graph;
      const app = ctrl.approaches.find(a => a.nodeId === 'n_yuli' && a.phaseGroup === 0 && g.getEdge(a.edgeId)?.routeCode === '台9線');
      const edge = g.getEdge(app.edgeId);
      const ts = t.world.trafficSystem;
      const v = ts.vehicles.find(x => x.vehicleClass === 'sedan' && !x.__p11StopTest);
      if (!v) return { error: 'no sedan' };
      v.__p11StopTest = true;
      // move other vehicles on this lane away so the test vehicle has a clean approach
      for (const o of ts.vehicles) {
        if (o === v) continue;
        if (o.edge.id === edge.id && o.direction === app.approachDirection) o.s = o.s + 200 < edge.length - 20 ? o.s + 200 : Math.max(20, o.s - 200);
      }
      ctrl.setPhaseOverride('n_yuli', 1); // group 1 green => group 0 (台9) red
      v.edge = edge;
      v.direction = app.approachDirection;
      v.s = app.stopBarS - app.approachDirection * 30;
      v.speed = 12;
      v.cruise = 12;
      v.accel = 0;
      v.braking = false;
      v.stoppedAtLight = false;
      v.plannedNextEdgeId = null;
      ts.syncVehiclePose(v);
      window.__p11StopVeh = v;
      window.__p11StopApp = app;
      return { ok: true, barS: app.stopBarS, dir: app.approachDirection, edge: edge.id };
    })()`);
    await sleep(5300);
    const stopRes = await ev(`(() => {
      const t = window.__tts; const v = window.__p11StopVeh; const app = window.__p11StopApp;
      const ctrl = t.world.trafficLights.controller;
      const aspect = ctrl.getGroupAspect('n_yuli', 0);
      const aheadM = (app.stopBarS - v.s) * app.approachDirection;
      const out = { aspect, speed: v.speed, aheadM, stoppedAtLight: v.stoppedAtLight, s: v.s, dir: app.approachDirection, barS: app.stopBarS };
      ctrl.setPhaseOverride('n_yuli', null);
      delete v.__p11StopTest;
      return out;
    })()`);
    check("AI traffic obeys red light: approaching 台9 sedan stops behind Yuli stop line without crossing",
      stopTest.ok === true && stopRes.aspect === "red" && stopRes.aheadM >= 0.5 && stopRes.speed < 1.0,
      `aspect=${stopRes.aspect} aheadM=${stopRes.aheadM?.toFixed(2)} speed=${stopRes.speed?.toFixed(2)} stoppedAtLight=${stopRes.stoppedAtLight}`);

    // Guangfu 4-way hub parity check
    await ev(`(() => {
      const t = window.__tts;
      t.teleportToJunction('n_guangfu', 36, 'e_ta9_fenglin_guangfu');
      t.debugSetSim({ speedKmh: 0, handbrake: true });
    })()`);
    await sleep(1000);
    const gf = await ev(`(() => { const t = window.__tts; const s = t.state(); const g = t.world.graph; return { kind: g.getNode('n_guangfu')?.kind, edges: g.getConnectedEdges('n_guangfu').length, p11: s.phase11.chunk, fourWay: s.phase11.fourWayHubs }; })()`);
    check("Guangfu 4-way signalized hub + cross-street 透天厝 mirror Yuli",
      gf.kind === "junction_4way" && gf.edges >= 4 && gf.p11.fourWayBuilt.includes("n_guangfu") &&
      gf.p11.crossStreetTowns.includes("town_guangfu_cross") && gf.p11.fourWayLeftTurnArrows >= 4 &&
      gf.fourWay.every((h) => h.kind === "junction_4way" && h.connectedEdges >= 4 && h.crossEdgeLengthM >= 80),
      `kind=${gf.kind} edges=${gf.edges} built=${gf.p11.fourWayBuilt.join(",")} arrows=${gf.p11.fourWayLeftTurnArrows}`);
  }

  // =====================================================================
  // E. Instanced 5-archetype traffic, slow-lane scooters & night emissives
  // =====================================================================
  {
    await ev(`(() => { const t = window.__tts; t.setTimeOfDay(10.5); t.setCamera('chase'); t.teleportToEdge('e_ta11_hualien_yanliao', 0.5, 1); t.debugSetSim({ speedKmh: 0, handbrake: true }); t.reseedTraffic(); })()`);
    await sleep(900);
    const dayT = await ev(`(() => {
      const t = window.__tts; const s = t.state(); const sc = t.world.scene;
      const ts = t.world.trafficSystem;
      const scootersTown = ts.vehicles.filter(v => v.vehicleClass === 'scooter' && v.edge.style === 'town').length;
      return {
        byClass: s.traffic.byClass, total: s.traffic.total, right: s.traffic.rightLaneCount,
        overlaps: s.traffic.sameLaneOverlapCount, archetypeCount: s.traffic.archetypeCount,
        dayNight: s.traffic.nightFactor, dayHeadlights: s.traffic.headlightActiveCount,
        scooterTown: scootersTown,
        garageSpec: s.phase11.garageSpec,
        scootersMesh: sc.getMeshByName('globalParkedScootersBranded')?.thinInstanceCount ?? 0,
        atlasMat: !!sc.materials.find(m => m.name === 'phase8AtlasMat_vehicle'),
        hlMesh: !!sc.getMeshByName('aiHeadlightMaster'), tlMesh: !!sc.getMeshByName('aiTailLightMaster'),
        parkedScooterRiders: 0,
      };
    })()`);
    check("5 regional vehicle archetypes active on shared vehicle PBR atlas (sedan/發財車/砂石車/遊覽車/機車) with right-hand lanes & zero overlap",
      dayT.total >= 40 && dayT.archetypeCount === 5 &&
      Object.keys(dayT.byClass).length === 5 && Object.values(dayT.byClass).every((n) => n > 0) &&
      dayT.byClass.scooter >= 10 && dayT.right === dayT.total && dayT.overlaps === 0 && dayT.atlasMat,
      `total=${dayT.total} classes=${JSON.stringify(dayT.byClass)} right=${dayT.right}/${dayT.total} overlaps=${dayT.overlaps} atlas=${dayT.atlasMat}`);

    // Night headlights & taillights emissive accents
    await ev(`window.__tts.setTimeOfDay(22.0)`);
    await sleep(1200);
    const night = await ev(`(() => {
      const t = window.__tts; const s = t.state(); const sc = t.world.scene;
      const hm = sc.getMeshByName('aiHeadlightMaster'); const tm = sc.getMeshByName('aiTailLightMaster');
      return {
        nightFactor: s.traffic.nightFactor, active: s.traffic.headlightActiveCount,
        hmOn: !!hm && hm.isEnabled(), hmCount: hm?.thinInstanceCount ?? 0, hmMat: hm?.material?.name ?? '',
        tmOn: !!tm && tm.isEnabled(), tmCount: tm?.thinInstanceCount ?? 0,
      };
    })()`);
    check("Dusk/night AI traffic headlights & taillights glow via ThinInstance emissive accents (oncoming night traffic visible)",
      night.nightFactor > 0.8 && night.active >= 40 && night.hmOn && night.tmOn &&
      night.hmCount >= 40 && night.tmCount >= 40 && /tunnelCeilingLight|Headlight/i.test(night.hmMat),
      `night=${night.nightFactor} active=${night.active} hm=${night.hmOn}/${night.hmCount}/${night.hmMat} tm=${night.tmOn}/${night.tmCount}`);

    // Night market pull-off plaza (tables, vendor silhouettes, scooter rows, recessed depth)
    await ev(`(() => { const t = window.__tts; t.setTimeOfDay(20.5); t.teleportToPoi('nightMarket', 'nm_hualien'); t.debugSetSim({ speedKmh: 0, handbrake: true }); })()`);
    await sleep(1200);
    const nm = await ev(`(() => {
      const s = window.__tts.state(); const poi = s.phase7.phase9.poi;
      return { open: poi.nightMarketOpen, stalls: poi.nightMarketStalls, arches: poi.nightMarketArches,
        cards: poi.nightMarketPatronCards, scooters: poi.nightMarketScooters, tables: poi.nightMarketTables,
        vendors: poi.nightMarketVendorCards, plazaDepth: poi.nightMarketPlazaDepthM, parked: s.phase11.chunk ? 1 : 0 };
    })()`);
    check("Recessed night-market pull-off plaza: 20 m deep bay, 33 stalls, 3 arches, tables, vendor/crowd silhouettes & scooter rows",
      nm.open === true && nm.stalls >= 30 && nm.arches === 3 && nm.plazaDepth >= 18 &&
      nm.tables >= 20 && nm.vendors >= 24 && nm.cards >= 90 && nm.scooters >= 75,
      `stalls=${nm.stalls} arches=${nm.arches} depth=${nm.plazaDepth} tables=${nm.tables} vendors=${nm.vendors} cards=${nm.cards} scooters=${nm.scooters}`);
  }

  // =====================================================================
  // F. Job Board real RoadGraph splines + scroll clipping polish + configurator scroll
  // =====================================================================
  {
    await ev(`(() => { const t = window.__tts; t.setTimeOfDay(10.5); t.setPaused(true); t.teleportToDepot('hualien'); t.toggleFreightMarket(true); })()`);
    await sleep(500);
    await ev(`(() => {
      const rows = [...document.querySelectorAll('#fmTbody tr[data-contract-id]')];
      const multi = rows.find(r => r.querySelectorAll('.fmStopChip').length >= 3) || rows[0];
      multi?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    })()`);
    await sleep(450);
    const board = await ev(`(() => {
      const svg = document.getElementById('fmRouteSvg');
      const corridors = [...svg.querySelectorAll('polyline[data-corridor]')];
      const codes = [...new Set(corridors.map(p => p.getAttribute('data-corridor')))];
      const hl = svg.querySelector('polyline[data-route-highlight]');
      const hlPts = (hl?.getAttribute('points') ?? '').trim().split(/\\s+/).filter(Boolean).length;
      const wrap = document.getElementById('fmTableWrap');
      const cs = getComputedStyle(wrap);
      const mask = cs.maskImage || cs.webkitMaskImage || 'none';
      const labels = [...svg.querySelectorAll('g > rect')].map(r => ({ x: +r.getAttribute('x'), y: +r.getAttribute('y'), w: +r.getAttribute('width'), h: +r.getAttribute('height') }));
      let overlaps = 0, out = 0;
      for (let i = 0; i < labels.length; i++) {
        const a = labels[i];
        if (a.x < 0 || a.y < 0 || a.x + a.w > 280.5 || a.y + a.h > 210.5) out++;
        for (let j = i + 1; j < labels.length; j++) {
          const b = labels[j];
          if (Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.4 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.4) overlaps++;
        }
      }
      return {
        codes, corridorPolys: corridors.length, hlPts,
        terrainCells: svg.querySelectorAll('.fmTerrainCell').length,
        coast: !!svg.querySelector('polygon[data-coastline]'),
        corridorCount: svg.getAttribute('data-corridor-count'),
        hasTerrain: svg.getAttribute('data-has-terrain'),
        mask: mask.slice(0, 38), maskSet: mask !== 'none',
        spb: cs.scrollPaddingBottom,
        spacer: !!document.querySelector('#fmTbody tr.fmBottomSpacer'),
        labels: labels.length, overlaps, out,
        legend: svg.textContent.includes('台11線') && svg.textContent.includes('台9線') && svg.textContent.includes('台11甲') && svg.textContent.includes('台30線'),
        stopsVisible: [...document.querySelectorAll('#fmTbody tr.fmSelected .fmStopChip')].length,
      };
    })()`);
    check("Job Board renders real RoadGraph corridor splines (台11線/台9線/台11甲/台30線), terrain/coast context & A* route highlight",
      board.codes.includes("台11線") && board.codes.includes("台9線") && board.codes.includes("台11甲") && board.codes.includes("台30線") &&
      board.corridorPolys >= 14 && board.corridorCount === "4" && board.hasTerrain === "1" &&
      board.terrainCells >= 250 && board.coast && board.legend && board.hlPts >= 50 && board.stopsVisible >= 3 &&
      board.labels >= 4 && board.overlaps === 0 && board.out === 0,
      `codes=${board.codes.join(",")} polys=${board.corridorPolys} hlPts=${board.hlPts} terrain=${board.terrainCells} coast=${board.coast} labels=${board.labels} overlaps=${board.overlaps} out=${board.out}`);
    check("Job Board scroll container has bottom scroll padding, fade mask & bottom spacer (no half-sliced rows at rest)",
      board.maskSet && board.spb !== "0px" && board.spacer,
      `mask=${board.mask} scrollPaddingBottom=${board.spb} spacer=${board.spacer}`);
    await ev(`window.__tts.toggleFreightMarket(false); window.__tts.toggleCareer(true);`);
    await sleep(300);
    await ev(`document.querySelector('#cmTabs [data-tab="configurator"]')?.click()`);
    await sleep(600);
    const cfgScroll = await ev(`(() => {
      const panel = document.querySelector('.cmConfigPanel');
      const body = document.getElementById('cmBody');
      const ps = panel ? getComputedStyle(panel) : null;
      const bs = body ? getComputedStyle(body) : null;
      const pm = ps ? (ps.maskImage || ps.webkitMaskImage || 'none') : 'none';
      const bm = bs ? (bs.maskImage || bs.webkitMaskImage || 'none') : 'none';
      return { panel: !!panel, pMask: pm !== 'none', pPad: ps?.paddingBottom ?? '', pSpb: ps?.scrollPaddingBottom ?? '',
        bodyMask: bm !== 'none', bodyPad: bs?.paddingBottom ?? '', bodySpb: bs?.scrollPaddingBottom ?? '' };
    })()`);
    check("Truck Configurator scroll panels add clean bottom padding + fade mask (no clipped cards)",
      cfgScroll.panel && cfgScroll.pMask && cfgScroll.bodyMask &&
      parseFloat(cfgScroll.pPad) >= 18 && parseFloat(cfgScroll.pSpb) >= 18 &&
      parseFloat(cfgScroll.bodyPad) >= 16 && parseFloat(cfgScroll.bodySpb) >= 16,
      JSON.stringify(cfgScroll));
    await ev(`window.__tts.toggleCareer(false); window.__tts.setPaused(false);`);
    await sleep(250);
  }

  // =====================================================================
  // G. Gas-station power-line clearance + apron blend audit across all 4 stations
  // =====================================================================
  {
    const fuelIds = ["fuel-roadside", "fuel-coast-south", "fuel-valley-north", "fuel-valley-south"];
    for (const id of fuelIds) {
      await ev(`(() => { const t = window.__tts; t.setTimeOfDay(10.4); t.setCamera('chase'); t.teleportToService(${JSON.stringify(id)}); t.debugSetSim({ speedKmh: 0, handbrake: true }); })()`);
      await sleep(850);
    }
    const fuel = await ev(`(() => {
      const t = window.__tts; const s = t.state(); const sc = t.world.scene;
      const chunk = s.phase11.chunk;
      const stations = s.phase7.fuelStations ?? [];
      const wireMeshes = sc.meshes.filter(m => /powerWires/.test(m.name) && m.isEnabled()).length;
      return {
        clearance: chunk.fuelWireClearance,
        stations: stations.map(f => ({ id: f.id, curbRamps: f.curbRamps, apronBlend: f.apronBlend, parkedVehicle: f.parkedVehicle, slipLane: f.slipLane })),
        fuelCount: t.world.map.fuelStations.length,
        canopyMesh: sc.getMeshByName('fuelCanopy_fuel-roadside') ? true : false,
        wireMeshes,
      };
    })()`);
    check("Zero utility-pole/wire intersections with gas-station canopies & kiosks (poles break cleanly around all 4 stations)",
      fuel.clearance.intersections === 0 && fuel.clearance.sampleChecks > 1000 && fuel.clearance.polesSkippedForFuel >= 1 &&
      fuel.clearance.chainsBroken >= 1 && fuel.clearance.obstacleBoxes === fuel.fuelCount * 2,
      `samples=${fuel.clearance.sampleChecks} intersections=${fuel.clearance.intersections} polesSkipped=${fuel.clearance.polesSkippedForFuel} chainsBroken=${fuel.clearance.chainsBroken} obstacles=${fuel.clearance.obstacleBoxes}`);
    check("Gas stations: tapered slip lanes, blended concrete parking apron, curb ramps & parked blue 發財車/scooters",
      fuel.stations.length === 4 && fuel.stations.every((f) => f.curbRamps >= 2 && f.apronBlend && f.parkedVehicle && f.slipLane),
      JSON.stringify(fuel.stations));
  }

  // =====================================================================
  // H. 區間測速 steel truss gantry + rescaled 警52 + terraced Chishang paddies
  // =====================================================================
  {
    await ev(`(() => {
      const t = window.__tts;
      const e = t.world.graph.getEdge('e_ta11_fengbin_shitiping');
      t.teleportToEdge('e_ta11_fengbin_shitiping', 0.30, 1);
      t.setCamera('chase');
      t.debugSetSim({ speedKmh: 0, handbrake: true });
    })()`);
    await sleep(1000);
    const gantry = await ev(`(() => {
      const s = window.__tts.state(); const sc = window.__tts.world.scene;
      const poi = s.phase7.phase9.poi;
      return {
        trussCount: poi.avgGantryTrussCount, members: poi.avgGantryTrussMembers, span: poi.avgGantryTrussSpanM,
        warnSize: poi.speedWarningSignSizeM, warnPole: poi.speedWarningPoleHeightM,
        avgWarn: poi.avgWarningSigns, signBacks: poi.signBackCount,
        keys: s.phase7.signAtlas.keys.filter(k => k.includes('avgzone') || k.includes('avgwarn') || k.includes('w52')).length,
        solid: !!sc.getMeshByName('poiSolidMerged'), signs: !!sc.getMeshByName('poiSignAtlasMerged'),
      };
    })()`);
    check("Overhead 區間測速 steel Warren-truss gantries span the highway with camera housings & signboard backplates",
      gantry.trussCount === 2 && gantry.members >= 28 && gantry.span >= 12 && gantry.avgWarn >= 1 &&
      gantry.signBacks >= 90 && gantry.solid && gantry.signs && gantry.keys >= 5,
      `truss=${gantry.trussCount} members=${gantry.members} span=${gantry.span}m avgWarn=${gantry.avgWarn} backplates=${gantry.signBacks} keys=${gantry.keys}`);
    check("Roadside yellow 警52 diamond speed-camera signs rescaled to realistic MOTC height/size",
      gantry.warnSize >= 0.9 && gantry.warnSize <= 1.25 && gantry.warnPole >= 2.4 && gantry.warnPole <= 3.0,
      `diamond=${gantry.warnSize}m pole=${gantry.warnPole}m`);

    await ev(`(() => { const t = window.__tts; t.teleportToEdge('e_ta9_yuli_chishang', 0.85, 1); t.setCamera('chase'); t.debugSetDebug = null; })()`);
    await sleep(1100);
    const paddy = await ev(`(() => {
      const t = window.__tts; const s = t.state(); const sc = t.world.scene;
      const info = s.phase11.chunk.chishangTerraces;
      const mesh = sc.getMeshByName('chishangTerracePaddies');
      const mat = sc.materials.find(m => m.name === 'chishangPaddyWaterMat');
      const bunds = sc.getMeshByName('chishangTerraceBunds');
      const ditches = sc.getMeshByName('chishangTerraceDitches');
      let maxFlatDelta = 999, tris = 0;
      if (mesh) {
        const pos = mesh.getVerticesData('position');
        const idx = mesh.getIndices();
        maxFlatDelta = 0;
        if (pos && idx) {
          for (let i = 0; i + 2 < idx.length; i += 3) {
            const y0 = pos[idx[i] * 3 + 1], y1 = pos[idx[i + 1] * 3 + 1], y2 = pos[idx[i + 2] * 3 + 1];
            maxFlatDelta = Math.max(maxFlatDelta, Math.abs(y1 - y0), Math.abs(y2 - y0));
            tris++;
          }
        }
      }
      return {
        info, meshExists: !!mesh && mesh.isEnabled(), meshTris: tris, maxFlatDelta: +maxFlatDelta.toFixed(5),
        matOk: !!mat && mat.specularPower >= 32 && mat.specularColor.b > 0.6,
        bundsVerts: bunds?.getTotalVertices() ?? 0, ditchesVerts: ditches?.getTotalVertices() ?? 0,
      };
    })()`);
    check("Chishang rice paddies rebuilt as flat horizontal terraces（梯田/水田）with raised bunds（田埂）, concrete ditches（水圳）& water sheen",
      paddy.meshExists && paddy.meshTris >= 300 && paddy.maxFlatDelta <= 0.001 &&
      paddy.info.cells >= 150 && paddy.info.bunds >= 300 && paddy.info.ditches >= 60 &&
      paddy.info.flatnessMaxDeltaM === 0 && paddy.bundsVerts > 1000 && paddy.ditchesVerts > 1000 && paddy.matOk,
      `cells=${paddy.info.cells} tris=${paddy.meshTris} flatDelta=${paddy.maxFlatDelta} bunds=${paddy.info.bunds} ditches=${paddy.info.ditches} verts=${paddy.bundsVerts}/${paddy.ditchesVerts} mat=${paddy.matOk}`);
  }

  // =====================================================================
  // I. Owned 1:1 3-bay garage, recessed dock bays & Hualien Port scale
  // =====================================================================
  {
    const buy = await ev(`(() => {
      const t = window.__tts;
      t.debugSetSim({ money: 9_000_000 });
      const okH = t.buyGarage('hualien'), upH1 = t.upgradeGarage('hualien'), upH2 = t.upgradeGarage('hualien');
      const okY = t.buyGarage('yuli'), upY = t.upgradeGarage('yuli');
      const okT = t.buyGarage('taitung');
      t.setCompanyName('太平洋車隊 PACIFIC FLEET');
      return { okH, upH1, upH2, okY, upY, okT, overlay: t.getGarageOverlay(), spec: t.state().phase11.garageSpec, p6: t.phase6() };
    })()`);
    await ev(`window.__tts.teleportToDepot('hualien'); window.__tts.setCamera('chase'); window.__tts.debugSetSim({ speedKmh: 0, handbrake: true });`);
    await sleep(1000);
    const garage = await ev(`(() => {
      const t = window.__tts; const s = t.state(); const sc = t.world.scene;
      const dep = t.world.depots.find(d => d.id === 'hualien');
      const bays = [1, 2, 3].map(i => {
        const m = sc.getMeshByName('ownedGarageBay_hualien_' + i);
        const bb = m?.getBoundingInfo().boundingBox;
        return {
          exists: !!m, enabled: !!m && m.isEnabled(),
          worldMinY: bb ? bb.minimumWorld.y : 0,
          h: bb ? bb.maximumWorld.y - bb.minimumWorld.y : 0,
          w: bb ? bb.maximumWorld.x - bb.minimumWorld.x : 0,
        };
      });
      const sign = sc.getMeshByName('ownedGarageSign_hualien');
      return {
        overlay: s.phase11.garages.find(g => g.depotId === 'hualien'),
        p6: t.phase6().garageSlots,
        structure: s.phase11.chunk.garages.hualien,
        bays, depY: dep.elevation,
        signOn: !!sign && sign.isEnabled(), signMat: sign?.material?.name ?? '',
        warmMat: sc.getMeshByName('ownedGarageWarm_hualien')?.material?.name ?? '',
      };
    })()`);
    const gFlags = {
      buy: !!(buy.okH && buy.upH1 && buy.upH2 && buy.okY && buy.upY && buy.okT),
      p6: buy.p6?.garageSlots?.hualien === 3 && buy.p6?.garageSlots?.yuli === 2 && buy.p6?.garageSlots?.taitung === 1,
      spec: !!(buy.spec.doorHeightM >= 4.6 && buy.spec.doorWidthM >= 4.2 && buy.spec.clearsCoeTractor && buy.spec.driveThrough),
      ovDoor: (buy.overlay.find((g) => g.depotId === "hualien")?.doorHeightM ?? 0) >= 4.6,
      struct: !!(garage.structure?.doorHeightM >= 4.6 && garage.structure?.bayCount === 3 && garage.structure?.driveThrough === true),
      slots: garage.overlay?.slots === 3 && (garage.overlay?.signText ?? "").includes("3/3"),
      sign: !!(garage.signOn && garage.signMat === "signAtlasMat"),
      warm: /depotLampWarm/.test(garage.warmMat),
      signMat: garage.signMat, warmMat: garage.warmMat,
    };
    check("1:1 heavy-truck 3-bay owned garage: door clearance ≥ 4.6 m (5.2 m × 4.9 m), drive-through, 3 lit bays & PACIFIC FLEET sign",
      gFlags.buy && gFlags.p6 && gFlags.spec && gFlags.ovDoor && gFlags.struct && gFlags.slots && gFlags.sign && gFlags.warm,
      `doors=${garage.structure?.doorWidthM}×${garage.structure?.doorHeightM}m bays=${garage.overlay?.slots} sign="${garage.overlay?.signText}" p6=${JSON.stringify(garage.p6)} flags=${JSON.stringify(gFlags)}`);
    check("Owned garage 1→3 bay markers are small floating holograms above portals (no opaque orange floor slabs / black pillar)",
      garage.bays.every((b) => b.exists && b.enabled && b.worldMinY > garage.depY + 4.4 && b.h <= 1.2 && b.w <= 3.2),
      JSON.stringify(garage.bays));
  }

  // =====================================================================
  // J. Budget matrix: High Yuli Traffic, Tunnel, Garage, Docks, Cab+4RTT, Rain, Configurator,
  //    all 8 High depots, Medium & Low depot poses
  // =====================================================================
  {
    // High Yuli 4-way intersection + live instanced traffic
    await ev(`(() => {
      const t = window.__tts;
      t.setTimeOfDay(10.4); t.setWeatherState('clear', true);
      t.setCamera('chase'); t.clearCamOverride();
      window.__p11Job('hualien', 'taitung');
      t.teleportToJunction('n_yuli', 36, 'e_ta9_ruisui_yuli');
      t.reseedTraffic();
      t.setSignalPhase('n_yuli', 0);
      t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    })()`);
    await sleep(1300);
    const yuliPose = await ev(`(() => { const t = window.__tts; const s = t.state(); return { ...s, gps: document.getElementById('gpsTurnText')?.textContent ?? '' }; })()`);
    recordBudget("High Yuli Intersection + Traffic", yuliPose);
    check("High Yuli 4-way intersection + live traffic within target (<300 draws / <80 mats)",
      yuliPose.drawCalls < 300 && yuliPose.materials < 80 &&
      yuliPose.traffic.archetypeCount === 5 && yuliPose.traffic.total >= 40 &&
      !yuliPose.gps.includes("迴轉") && yuliPose.route?.nextTurn?.uTurn !== true,
      `draws=${yuliPose.drawCalls} mats=${yuliPose.materials} traffic=${yuliPose.traffic.total} gps="${yuliPose.gps.slice(0, 28)}"`);
    await ev(`window.__tts.setSignalPhase('n_yuli', null)`);

    // High 台30 Tunnel
    await ev(`(() => {
      const t = window.__tts;
      t.teleportToEdge('e_ta30_yuchang_tunnel', 0.5, 1);
      t.setCamera('chase'); t.clearCamOverride();
      t.debugSetSim({ speedKmh: 0, handbrake: true });
    })()`);
    await sleep(1000);
    const tunPose = await st();
    recordBudget("High 台30 Tunnel", tunPose);
    check("High 台30 玉長隧道 within target (<300 draws / <80 mats; inTunnel active)",
      tunPose.drawCalls < 300 && tunPose.materials < 80 && tunPose.road.inTunnel === true,
      `draws=${tunPose.drawCalls} mats=${tunPose.materials} inTunnel=${tunPose.road.inTunnel}`);

    // High 3-Bay Owned Garage
    await ev(`(() => {
      const t = window.__tts;
      t.setCamera('chase'); t.clearCamOverride();
      t.teleportToDepot('hualien');
      t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
      try { t.jobs.dismissDeliveryChoice(); } catch (e) {}
    })()`);
    await sleep(1000);
    const garPose = await st();
    recordBudget("High 3-Bay Owned Garage", garPose);
    check("High 3-bay owned garage pose within target (<300 draws / <80 mats)",
      garPose.drawCalls < 300 && garPose.materials < 80 && garPose.phase11.garages.find((g) => g.depotId === "hualien")?.owned,
      `draws=${garPose.drawCalls} mats=${garPose.materials}`);

    // High Hualien Port Docks camera pose
    await ev(`(() => {
      const t = window.__tts; const dep = t.world.depots.find(d => d.id === 'hualien');
      const fx = dep.tangent.x, fz = dep.tangent.z, ox = dep.outward.x, oz = dep.outward.z;
      const place = (f, o, ly = 0) => [dep.zoneCenter.x + fx * f + ox * o, dep.zoneCenter.y + ly, dep.zoneCenter.z + fz * f + oz * o];
      t.setTimeOfDay(11.2); t.teleportToDepot('hualien'); t.debugSetSim({ speedKmh: 0, handbrake: true });
      const cp = place(20, -8.5, 9.2), tg = place(-4, 8.5, 2.0);
      t.setCamOverride(cp[0], cp[1], cp[2], tg[0], tg[1], tg[2], 0.92);
    })()`);
    await sleep(1000);
    const dockPose = await ev(`(() => { const t = window.__tts; const s = t.state(); const d = s.phase11.chunk.depots.hualien; return { ...s, dock: d }; })()`);
    recordBudget("High Hualien Port Docks", dockPose);
    check("High Hualien Port 90° Docks pose within target (<300 draws / <80 mats) with recessed doors/bumpers/levelers & continuous seawall",
      dockPose.drawCalls < 300 && dockPose.materials < 80 &&
      dockPose.dock?.dockDoors >= 2 && dockPose.dock?.dockBumpers >= 4 && dockPose.dock?.dockLevelers >= 2 &&
      dockPose.dock?.quaySeawallSegments >= 5 && dockPose.dock?.harborTractorHeightM >= 3.0 && dockPose.dock?.harborTractorHeightM <= 3.8,
      `draws=${dockPose.drawCalls} mats=${dockPose.materials} dock=${JSON.stringify(dockPose.dock)}`);
    await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);

    // High Cab + 4 RTT mirrors
    await ev(`(() => {
      const t = window.__tts;
      t.setWeatherState('clear', true); t.setTimeOfDay(10);
      const e = t.world.graph.getEdge('e_ta11_hualien_yanliao');
      t.teleportToEdge('e_ta11_hualien_yanliao', 0.46, 1);
      t.setCamera('cab'); t.resetLook(); t.setHudMirrors('off');
      t.debugSetSim({ speedKmh: 55, fuel: 285, dmg: 0, cargoDmg: 0, handbrake: false, fatigue: 0 });
    })()`);
    await sleep(1700);
    const cabPose = await ev(`(() => { const t = window.__tts; const s = t.state(); return { ...s, mirrorList: s.mirrors.renderListSize, projOk: Object.values(s.mirrors.projection ?? {}).every(p => Math.abs(p.rttAspect - p.quadAspect) / p.quadAspect <= 0.02) }; })()`);
    recordBudget("High Cab + 4 RTT mirrors", cabPose);
    check("High Cab + 4 RTT mirrors within target (<300 draws / <80 mats; mirror integrity)",
      cabPose.drawCalls < 300 && cabPose.materials < 80 && cabPose.mirrorList <= 34 && cabPose.projOk,
      `draws=${cabPose.drawCalls} mats=${cabPose.materials} mirrorList=${cabPose.mirrorList}`);

    // High Rain + Wipers active
    await ev(`(() => {
      const t = window.__tts;
      t.setWeatherState('pacific_downpour', true);
      t.setTimeOfDay(14.5);
      const e = t.world.graph.getEdge('e_ta11_hualien_yanliao');
      t.teleportToEdge('e_ta11_hualien_yanliao', 0.58, 1);
      t.setCamera('cab'); t.resetLook(); t.toggleCabHud(false);
      t.setWiperMode('fast');
      t.debugSetSim({ speedKmh: 52, handbrake: false, fatigue: 0 });
    })()`);
    await sleep(1500);
    // First frames after switching into the downpour can hitch while rain PBR/glass shaders compile; wait for an actual sweep.
    await waitFor("window.__tts.state().weather.wiperActive === true && window.__tts.state().weather.clearedByWipersCount > 0", 8000, "rain wipers active").catch(() => undefined);
    await sleep(350);
    const rainPose = await st();
    recordBudget("High Rain + Wipers active", rainPose);
    check("High Rain + Wipers active within target (<300 draws / <80 mats; wipers sweeping & wet PBR)",
      rainPose.drawCalls < 300 && rainPose.materials < 80 &&
      rainPose.wiperMode === "fast" && rainPose.weather.wiperActive === true && rainPose.weather.rainIntensity > 0.85,
      `draws=${rainPose.drawCalls} mats=${rainPose.materials} rain=${rainPose.weather.rainIntensity} mode=${rainPose.wiperMode} active=${rainPose.weather.wiperActive} paused=${rainPose.paused} started=${rainPose.started}`);

    // High 3D Configurator pose
    await ev(`window.__tts.setWeatherState('clear', true); window.__tts.setWiperMode('off'); window.__tts.toggleCabHud(false); window.__tts.setCamera('chase'); window.__tts.toggleCareer(true);`);
    await sleep(300);
    await ev(`document.querySelector('#cmTabs [data-tab="configurator"]')?.click()`);
    await waitFor("!!(window.__tts.getConfiguratorPreview() && window.__tts.getConfiguratorPreview().loaded)", 30000, "configurator preview");
    await sleep(900);
    const cfgPose = await ev(`(() => { const t = window.__tts; const s = t.state(); return { ...s, pv: t.getConfiguratorPreview() }; })()`);
    recordBudget("High 3D Configurator", cfgPose);
    check("High 3D Configurator pose within target (<300 draws / <80 mats; live preview rendering)",
      cfgPose.drawCalls < 300 && cfgPose.materials < 80 && cfgPose.pv.framesRendered > 0,
      `draws=${cfgPose.drawCalls} mats=${cfgPose.materials} frames=${cfgPose.pv.framesRendered}`);
    await ev(`window.__tts.toggleCareer(false);`);

    // All 8 High depots (owned garages active on Hualien/Yuli/Taitung)
    let harborSeen = false;
    for (const id of ["hualien", "chenggong", "chishang", "guangfu", "fengbin", "fenglin", "yuli", "taitung"]) {
      await ev(`(() => { const t = window.__tts; t.setCamera('chase'); t.clearCamOverride(); t.setTimeOfDay(10); t.teleportToDepot(${JSON.stringify(id)}); t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 }); try { t.jobs.dismissDeliveryChoice(); } catch (e) {} })()`);
      await sleep(780);
      const s = await ev(`(() => { const t = window.__tts; const st = t.state(); const sc = t.world.scene; return { ...st, _hw: sc.meshes.some(m => /harborWater_/.test(m.name) && m.isEnabled()) }; })()`);
      if (s._hw) harborSeen = true;
      recordBudget(`High Depot ${id}`, s);
    }
    const highDepots = budgets.filter((b) => b.label.startsWith("High Depot"));
    const depotsP11 = await ev(`(() => { const s = window.__tts.state(); return { depots: s.phase11.chunk.depots, seawalls: s.phase11.chunk.harborSeawallSegments, tractor: s.phase11.chunk.harborTractorHeightM }; })()`);
    check("All 8 High depots within target (<300 draws / <80 mats; hard cap <350/<90) with recessed 90° dock bays",
      highDepots.length === 8 && highDepots.every((b) => b.draws < 300 && b.mats < 80) &&
      highDepots.every((b) => b.draws < 350 && b.mats < 90) && harborSeen &&
      Object.keys(depotsP11.depots).length === 8 &&
      Object.values(depotsP11.depots).every((d) => d.dockDoors >= 2 && d.dockBumpers >= d.dockDoors * 2 && d.dockLevelers >= d.dockDoors) &&
      depotsP11.seawalls >= 5 && depotsP11.tractor >= 3.0,
      `${highDepots.map((b) => `${b.label.replace("High Depot ", "")}:${b.draws}/${b.mats}`).join(" ")} | docks=${Object.keys(depotsP11.depots).length} seawallSegments=${depotsP11.seawalls} tractorH=${depotsP11.tractor}`);

    // Medium & Low depot poses
    for (const preset of ["medium", "low"]) {
      await S("Page.navigate", { url: `${BASE}?quality=${preset}&start=1` });
      await waitFor("!!(window.__tts && window.__tts.state && window.__tts.state().started)", 90000, `${preset} boot`);
      await sleep(1200);
      await ev(`window.__tts.teleportToDepot('hualien'); window.__tts.debugSetSim({ speedKmh: 0, handbrake: true });`);
      await sleep(1000);
      const ps = await st();
      recordBudget(`${preset === "medium" ? "Medium" : "Low"} Depot hualien`, ps);
      check(`${preset === "medium" ? "Medium" : "Low"} depot pose within target (<300 draws / <80 mats)`,
        ps.drawCalls < 300 && ps.materials < 80,
        `draws=${ps.drawCalls} mats=${ps.materials}`);
    }
  }

  if (pageErrors.length) console.log("pageErrors:", pageErrors.slice(0, 8));
  if (http404s.length) console.log("http404s:", http404s.slice(0, 8));
  check("Zero pageErrors, zero console errors & zero HTTP 404s under /subpath/tts/", pageErrors.length === 0 && http404s.length === 0, `pageErrors=${pageErrors.length} 404s=${http404s.length}`);
} catch (e) {
  console.error("[verify-phase11] fatal:", e?.stack || e);
  failures++;
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGKILL"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { spawnSync("pkill", ["-9", "-f", PROFILE_DIR]); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}

console.log("\n==== Budget matrix (Phase 11 target <300 draws, <80 materials; hard cap <350/<90) ====");
for (const b of budgets) {
  const ok = b.draws < 300 && b.mats < 80 ? "TARGET" : b.draws < 350 && b.mats < 90 ? "HARD-CAP" : "OVER";
  console.log(`  ${b.label.padEnd(32)} ${String(b.draws).padStart(4)} draws ${String(b.mats).padStart(3)} mats  [${b.quality ?? "?"}] ${ok}`);
}
const passed = Object.values(results).filter((r) => r.pass).length;
console.log(`\n==== Phase-11 verification ====`);
for (const [k, v] of Object.entries(results)) console.log(`${v.pass ? "PASS" : "FAIL"}  ${k}${v.detail ? " — " + v.detail : ""}`);
console.log(`\n${passed}/${Object.keys(results).length} checks passed; pageErrors=${pageErrors.length} http404s=${http404s.length} failures=${failures}`);
process.exit(failures ? 1 : 0);
