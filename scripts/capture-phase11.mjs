// Phase 11 visual evidence capture (High preset, High DPR 2x, real-GPU headless Chrome).
// Serves `dist/` strictly under `/subpath/tts/` and captures all 9 p11-*.jpg stills into
// docs/screenshots/. Uses a hard Chrome profile teardown in `finally`.
// Usage: npx vite build --base ./ && timeout -k 10 300 node scripts/capture-phase11.mjs

import { spawn, spawnSync } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { extname, join, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4197);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9360);
const SUBPATH = "/subpath/tts";
const BASE = `http://127.0.0.1:${PORT}${SUBPATH}/`;
const ROOT = resolve(new URL("..", import.meta.url).pathname);
const DIST_DIR = resolve(ROOT, "dist");
const SHOTS = resolve(ROOT, "docs/screenshots");
mkdirSync(SHOTS, { recursive: true });

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".wasm": "application/wasm", ".glb": "model/gltf-binary",
  ".env": "application/octet-stream", ".3dl": "text/plain; charset=utf-8", ".wav": "audio/wav",
  ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".json": "application/json",
};
const pageErrors = [];
const http404s = [];
let failures = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
await new Promise((res) => server.listen(PORT, "127.0.0.1", res));

const PROFILE_DIR = `/tmp/tts-p11-capture-${Date.now()}`;
const chrome = spawn("google-chrome", [
  "--headless=new", "--no-sandbox", "--disable-dev-shm-usage",
  "--use-gl=angle", "--use-angle=gl", "--ignore-gpu-blocklist", "--enable-gpu",
  `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${PROFILE_DIR}`,
  "--window-size=1280,720", "--mute-audio", "about:blank",
], { stdio: "ignore" });

async function waitForCdp(timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const data = await new Promise((resolveP, rejectP) => {
        http.get(`http://127.0.0.1:${CDP_PORT}/json/version`, (res) => {
          let b = ""; res.on("data", (d) => b += d); res.on("end", () => resolveP(JSON.parse(b)));
        }).on("error", rejectP);
      });
      if (data?.webSocketDebuggerUrl) return data;
    } catch { /* retry */ }
    await sleep(300);
  }
  throw new Error("timeout waiting for CDP");
}

let ws;
try {
  const ver = await waitForCdp(25000);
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
    } else if (m.method === "Network.responseReceived" && m.params.response?.status >= 400) {
      const u = m.params.response.url;
      if (u.includes(SUBPATH) || u.includes("tts") || u.includes(`:${PORT}`)) http404s.push(`${m.params.response.status} ${u}`);
    } else if (m.method === "Network.loadingFailed") {
      const rid = m.params.requestId;
      if (rid) http404s.push(`failed ${rid} ${m.params.errorText ?? ""}`);
    }
  });
  await S("Page.enable", {});
  await S("Runtime.enable", {});
  await S("Log.enable", {});
  await S("Network.enable", {});
  await S("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 2, mobile: false });

  const ev = async (expr) => {
    const r = await S("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error("evaluate failed: " + JSON.stringify(r.exceptionDetails).slice(0, 500) + " expr: " + expr.slice(0, 160));
    return r.result?.value;
  };
  async function waitFor(fnExpr, timeoutMs, label) {
    const t0 = Date.now();
    for (;;) {
      const v = await ev(fnExpr).catch(() => undefined);
      if (v) return v;
      if (Date.now() - t0 > timeoutMs) throw new Error("timeout: " + label);
      await sleep(250);
    }
  }
  async function shot(name, delay = 320) {
    await sleep(delay);
    const r = await S("Page.captureScreenshot", { format: "jpeg", quality: 90 });
    writeFileSync(join(SHOTS, name), Buffer.from(r.data, "base64"));
    console.log("screenshot:", name);
  }
  const hideOverlays = () => ev(`(() => {
    if (!document.getElementById('p11CaptureStyle')) {
      const st = document.createElement('style');
      st.id = 'p11CaptureStyle';
      st.textContent = '#prompt{display:none!important} #warn{display:none!important} #dockHudMeter{display:none!important} #dockChoiceModal{display:none!important} #toast{opacity:0!important} #tutorialBanner{display:none!important}';
      document.head.appendChild(st);
    }
    document.getElementById('toast')?.style.setProperty('opacity', '0');
    document.getElementById('tutorialBanner')?.style.setProperty('display', 'none');
  })()`);
  const setTruckVisible = (visible) => ev(`(() => {
    const t = window.__tts;
    try { t.truck.tractorRoot.setEnabled(${visible}); t.truck.trailerRoot.setEnabled(${visible}); t.truck.tireMasterMesh?.setEnabled(${visible}); t.truck.rimMasterMesh?.setEnabled(${visible}); } catch (e) {}
  })()`);
  const setRa = (visible) => ev(`(() => {
    const t = window.__tts;
    const ra = document.getElementById('routeAdvisor');
    if (ra) ra.style.display = ${visible ? "''" : "'none'"};
  })()`);

  await S("Page.navigate", { url: BASE + "?quality=high" });
  await waitFor("!!(window.__tts && window.__tts.state() && !window.__tts.state().started)", 120000, "launchpad boot");
  await waitFor("window.__tts.state().drawCalls > 100", 25000, "launchpad render").catch(() => undefined);
  await sleep(1600);
  await ev(`document.getElementById('startBtn')?.click()`);
  await waitFor("window.__tts.state().started", 30000, "started");
  await sleep(1000);
  await ev(`window.__tts.setPaused(false); window.__tts.setAutopilot(false);`);
  await hideOverlays();

  // Deterministic forward delivery job helper so Route Advisor never shows a stale reverse prompt.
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

  // ---------------------------------------------------------------------
  // 1) Yuli 4-way signalized MOTC intersection + 透天厝 cross-street + live instanced traffic/scooters
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    window.__p11Job('hualien', 'taitung');
    t.setTimeOfDay(10.4);
    t.setWeatherState('clear', true);
    t.toggleFreightMarket(false);
    t.setSignalPhase('n_yuli', 0); // Green for 台9 main highway, red for cross street
    t.teleportToJunction('n_yuli', 34, 'e_ta9_ruisui_yuli');
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    // Deterministically stage the 5 regional archetypes around the 4-way hub for the still.
    const ts = t.world.trafficSystem;
    const g = t.world.graph;
    const stage = (cls, edgeId, dir, s, speed) => {
      const v = ts.vehicles.find(x => x.vehicleClass === cls && !x.__p11Used);
      if (!v) return;
      v.__p11Used = true;
      v.edge = g.getEdge(edgeId);
      v.direction = dir;
      v.s = Math.max(4, Math.min(v.edge.length - 4, s));
      v.speed = speed;
      v.cruise = Math.max(speed, 10);
      v.accel = 0;
      v.braking = false;
      v.turnSignal = "off";
      v.plannedNextEdgeId = null;
      ts.syncVehiclePose(v);
    };
    stage('blue_truck', 'e_yuli_cross_w', -1, 27.5, 0.5);
    stage('scooter', 'e_yuli_cross_w', -1, 29.0, 0.3);
    stage('sedan', 'e_yuli_cross_w', -1, 35.0, 0.4);
    stage('dump_truck', 'e_ta9_ruisui_yuli', 1, g.getEdge('e_ta9_ruisui_yuli').length - 32, 4.5);
    stage('bus', 'e_ta9_ruisui_yuli', -1, g.getEdge('e_ta9_ruisui_yuli').length - 24, 5.0);
    stage('scooter', 'e_yuli_cross_w', -1, 44.0, 0.2);
    stage('sedan', 'e_ta9_ruisui_yuli', 1, g.getEdge('e_ta9_ruisui_yuli').length - 46, 4.0);
    stage('blue_truck', 'e_yuli_cross_w', -1, 48.0, 0.0);
    return true;
  })()`);
  await sleep(1200);
  await setTruckVisible(false);
  await ev(`(() => {
    const t = window.__tts;
    const node = t.world.graph.getNode('n_yuli');
    const e = t.world.graph.getEdge('e_ta9_yuli_chishang');
    const cs = t.world.graph.sampleEdgeAtS(e, 29.5);
    const travelYaw = cs.yaw + Math.PI;
    const rgtX = Math.cos(travelYaw), rgtZ = -Math.sin(travelYaw);
    t.setCamOverride(
      cs.x + rgtX * 1.4, cs.y + 4.5, cs.z + rgtZ * 1.4,
      node.position.x - 8.5, node.position.y + 2.4, node.position.z + 2.0,
      0.92,
    );
  })()`);
  await sleep(900);
  await setRa(false);
  await hideOverlays();
  await shot("p11-yuli-intersection-traffic.jpg");
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera(); window.__tts.setSignalPhase('n_yuli', null);`);
  await setTruckVisible(true);
  await setRa(true);
  await sleep(250);

  // ---------------------------------------------------------------------
  // 2) 台30 玉長公路 climb & illuminated 玉長隧道 portal
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    window.__p11Job('yuli', 'chenggong');
    t.setTimeOfDay(10.8);
    t.setWeatherState('clear', true);
    t.setCamera('chase'); t.clearCamOverride();
    const e = t.world.graph.getEdge('e_ta30_west_climb');
    t.teleportToEdge('e_ta30_west_climb', 0.80, 1);
    t.setSpeedLimiter(false);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
  })()`);
  await sleep(1300);
  await setTruckVisible(false);
  await ev(`(() => {
    const t = window.__tts;
    const e = t.world.graph.getEdge('e_ta30_west_climb');
    const portal = t.world.map.tunnelPortals[0];
    const s0 = t.world.graph.sampleEdgeAtS(e, e.length - 66);
    t.setCamOverride(
      s0.x + s0.rx * 2.2, s0.y + 4.4, s0.z + s0.rz * 2.2,
      portal.x - 10, portal.y + 4.4, portal.z,
      0.84,
    );
  })()`);
  await sleep(900);
  await hideOverlays();
  await shot("p11-ta30-yuchang-tunnel.jpg");
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
  await setTruckVisible(true);
  await sleep(250);

  // ---------------------------------------------------------------------
  // 3) Job Board — real multi-corridor RoadGraph splines & clean scroll container
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.setPaused(true);
    t.teleportToDepot('hualien');
    t.toggleFreightMarket(true);
    return true;
  })()`);
  await sleep(550);
  // Select a rich multi-leg contract so the A* route highlight traverses multiple corridors.
  await ev(`(() => {
    const rows = [...document.querySelectorAll('#fmTbody tr[data-contract-id]')];
    const target = rows.find(r => r.querySelectorAll('.fmStopChip').length >= 3) || rows[0];
    target?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    return true;
  })()`);
  await sleep(650);
  await hideOverlays();
  await shot("p11-job-board-splines.jpg", 350);
  await ev(`window.__tts.toggleFreightMarket(false); window.__tts.setPaused(false);`);
  await sleep(300);

  // ---------------------------------------------------------------------
  // 4) CPC-style gas station — utility lines clear of canopy, tapered slip lane & blended apron
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(10.2);
    t.setCamera('chase'); t.clearCamOverride();
    t.teleportToService('fuel-roadside');
    t.debugSetSim({ speedKmh: 0, fuel: 190, handbrake: true, fatigue: 0, dmg: 0 });
    const sp = t.state().servicePoints.find(x => x.id === 'fuel-roadside');
    const fx = Math.sin(sp.yaw), fz = Math.cos(sp.yaw);
    const rx = Math.cos(sp.yaw), rz = -Math.sin(sp.yaw);
    t.setCamOverride(
      sp.x + fx * 8 - rx * 29, sp.y + 13.8, sp.z + fz * 8 - rz * 29,
      sp.x + fx * 2.0 + rx * 1.2, sp.y + 1.8, sp.z + fz * 2.0 + rz * 1.2,
      0.80,
    );
  })()`);
  await sleep(1300);
  await setRa(false);
  await hideOverlays();
  await shot("p11-gas-station-clear.jpg");
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
  await setRa(true);
  await sleep(250);

  // ---------------------------------------------------------------------
  // 5) Highway 區間測速 steel truss gantry + rescaled 警52 + clean forward GPS HUD
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    window.__p11Job('hualien', 'taitung');
    t.setTimeOfDay(10.6);
    t.setWeatherState('clear', true);
    t.setCamera('chase'); t.clearCamOverride();
    const e = t.world.graph.getEdge('e_ta11_fengbin_shitiping');
    const entryS = Math.round(e.length * 0.29);
    t.teleportToEdge('e_ta11_fengbin_shitiping', (entryS - 84) / e.length, 1);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    t.setRouteAdvisorMode('full');
    t.setRouteAdvisorTab('gps');
  })()`);
  await sleep(1300);
  await setTruckVisible(false);
  await ev(`(() => {
    const t = window.__tts;
    const e = t.world.graph.getEdge('e_ta11_fengbin_shitiping');
    const entryS = Math.round(e.length * 0.29);
    const s0 = t.world.graph.sampleEdgeAtS(e, entryS - 55);
    const s1 = t.world.graph.sampleEdgeAtS(e, entryS);
    t.setCamOverride(
      s0.x + s0.rx * 1.1, s0.y + 3.7, s0.z + s0.rz * 1.1,
      s1.x - s1.rx * 0.4, s1.y + 6.4, s1.z - s1.rz * 0.4,
      0.84,
    );
  })()`);
  await sleep(900);
  await setRa(true);
  await hideOverlays();
  await shot("p11-speed-camera-gantry.jpg");
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
  await setTruckVisible(true);
  await sleep(250);

  // ---------------------------------------------------------------------
  // 6) Chishang flat horizontal water terraces（田埂 / 水圳）with Rift Valley backdrop
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(10.4);
    t.setWeatherState('clear', true);
    t.setCamera('chase'); t.clearCamOverride();
    t.teleportToEdge('e_ta9_yuli_chishang', 0.85, 1);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
  })()`);
  await sleep(1700);
  await setTruckVisible(false);
  await ev(`(() => {
    const t = window.__tts;
    const f = t.world.terrainField;
    const cx = -1810, cz = -2185;
    const cy = f.getTerrainHeight(cx, cz) + 43;
    const lx = -2015, lz = -2465;
    const ly = f.getTerrainHeight(lx, lz) + 6;
    t.setCamOverride(cx, cy, cz, lx, ly, lz, 0.86);
  })()`);
  await sleep(1100);
  await setRa(false);
  await hideOverlays();
  await shot("p11-chishang-terraces.jpg");
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
  await setTruckVisible(true);
  await sleep(250);

  // ---------------------------------------------------------------------
  // 7) Owned 3-bay 1:1 heavy-truck drive-through garage + Formosa COE tractor
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.debugSetSim({ money: 9_000_000 });
    t.buyGarage('hualien'); t.upgradeGarage('hualien'); t.upgradeGarage('hualien');
    t.buyGarage('yuli'); t.upgradeGarage('yuli');
    t.buyGarage('taitung');
    t.setCompanyName('太平洋車隊 PACIFIC FLEET');
    t.debugSetSim({ money: 3_450_000 });
    t.setTimeOfDay(17.65);
    t.setWeatherState('clear', true);
    t.teleportToDepot('hualien');
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    try { t.jobs.dismissDeliveryChoice(); } catch (e) {}
    const dep = t.world.depots.find(d => d.id === 'hualien');
    const fx = dep.tangent.x, fz = dep.tangent.z;
    const ox = dep.outward.x, oz = dep.outward.z;
    const place = (f, o, ly = 0) => [dep.zoneCenter.x + fx * f + ox * o, dep.zoneCenter.y + ly, dep.zoneCenter.z + fz * f + oz * o];
    // Park the Formosa COE tractor nose-in ahead of the centre bay for a clear 1:1 door-scale read.
    const tp = place(-42.5, -6.2, 0);
    t.truck.setPose(tp[0], tp[2], dep.yaw + Math.PI * 0.5, true);
    t.truck.speed = 0;
    t.truck.trailerRoot.setEnabled(false);
    // Park the (hidden) trailer far away so its wheel ThinInstances never ghost into the frame.
    t.truck.placeTrailerUncoupled(9999, 9999, 0);
    const cp = place(-32.5, -21.5, 6.9);
    const tgt = place(-42.5, 0.4, 2.9);
    t.setCamOverride(cp[0], cp[1], cp[2], tgt[0], tgt[1], tgt[2], 0.94);
  })()`);
  await sleep(1200);
  await setRa(false);
  await hideOverlays();
  await shot("p11-garage-3bay-scale.jpg", 350);
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera(); window.__tts.truck.trailerRoot.setEnabled(true);`);
  await setRa(true);
  await sleep(250);

  // ---------------------------------------------------------------------
  // 8) Hualien Port 90° docks — recessed loading doors, bumpers, continuous seawall & 1:1 scale
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(11.2);
    t.setWeatherState('clear', true);
    t.teleportToDepot('hualien');
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
    try { t.jobs.dismissDeliveryChoice(); } catch (e) {}
    const dep = t.world.depots.find(d => d.id === 'hualien');
    const fx = dep.tangent.x, fz = dep.tangent.z;
    const ox = dep.outward.x, oz = dep.outward.z;
    const place = (f, o, ly = 0) => [dep.zoneCenter.x + fx * f + ox * o, dep.zoneCenter.y + ly, dep.zoneCenter.z + fz * f + oz * o];
    const cp = place(20, -8.5, 9.2);
    const tgt = place(-4, 8.5, 2.0);
    t.setCamOverride(cp[0], cp[1], cp[2], tgt[0], tgt[1], tgt[2], 0.92);
  })()`);
  await sleep(1300);
  await setRa(false);
  await hideOverlays();
  await shot("p11-depot-hualien-docks.jpg");
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
  await setRa(true);
  await sleep(250);

  // ---------------------------------------------------------------------
  // 9) Dongdamen Night Market recessed pull-off plaza at 20:30
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(20.5);
    t.setWeatherState('clear', true);
    t.teleportToPoi('nightMarket', 'nm_hualien');
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
    const nm = t.world.poiSystem.nightMarkets.find(n => n.id === 'nm_hualien');
    const ox = nm.pad.outX, oz = nm.pad.outZ;
    const tx = nm.pad.tanX, tz = nm.pad.tanZ;
    const e = t.world.graph.getEdge('e_ta11_hualien_yanliao');
    const s = t.world.graph.sampleEdgeAtS(e, 220 - 34);
    t.setCamOverride(
      s.x + ox * 2.4, s.y + 3.6, s.z + oz * 2.4,
      nm.x + tx * 4.5 + ox * 1.2, nm.y + 2.15, nm.z + tz * 4.5 + oz * 1.2,
      0.92,
    );
  })()`);
  await sleep(1400);
  await setRa(false);
  await hideOverlays();
  await shot("p11-night-market-plaza.jpg", 350);
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);

  if (pageErrors.length) { console.log("pageErrors:", pageErrors.slice(0, 6)); failures++; }
  if (http404s.length) { console.log("http404s:", http404s.slice(0, 6)); failures++; }
} catch (e) { console.error("fatal", e); failures++; } finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGKILL"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { spawnSync("pkill", ["-9", "-f", PROFILE_DIR]); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
console.log(failures === 0 ? "capture-phase11 OK" : `capture-phase11 failures=${failures}`);
process.exit(failures ? 1 : 0);
