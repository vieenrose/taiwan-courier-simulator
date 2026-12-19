// Phase 10 visual evidence capture (High preset, High DPR 2x, real-GPU headless Chrome).
// Serves `dist/` (built via `npx vite build --base ./`) strictly under `/subpath/tts/`
// and captures all 8 p10-*.jpg stills into docs/screenshots/.
// Usage: npx vite build --base ./ && node scripts/capture-phase10.mjs

import { spawn, spawnSync } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { extname, join, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4195);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9358);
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

const PROFILE_DIR = `/tmp/tts-p10-capture-${Date.now()}`;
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
    if (!document.getElementById('p10CaptureStyle')) {
      const st = document.createElement('style');
      st.id = 'p10CaptureStyle';
      st.textContent = '#prompt{display:none!important} #dockHudMeter{display:none!important} #dockChoiceModal{display:none!important} #toast{opacity:0!important} #tutorialBanner{display:none!important}';
      document.head.appendChild(st);
    }
    document.getElementById('toast')?.style.setProperty('opacity', '0');
    document.getElementById('tutorialBanner')?.style.setProperty('display', 'none');
  })()`);
  const setTruckVisible = (visible) => ev(`(() => {
    const t = window.__tts;
    try { t.truck.tractorRoot.setEnabled(${visible}); t.truck.trailerRoot.setEnabled(${visible}); t.truck.tireMasterMesh?.setEnabled(${visible}); t.truck.rimMasterMesh?.setEnabled(${visible}); } catch (e) {}
  })()`);
  const setRa = (visible) => ev(`(() => { const ra = document.getElementById('routeAdvisor'); if (ra) ra.style.display = ${visible ? "''" : "'none'"}; })()`);

  await S("Page.navigate", { url: BASE + "?quality=high" });
  await waitFor("!!(window.__tts && window.__tts.state() && !window.__tts.state().started)", 120000, "launchpad boot");
  await waitFor("window.__tts.state().drawCalls > 100", 25000, "launchpad render").catch(() => undefined);
  await sleep(1500);
  await ev(`document.getElementById('startBtn')?.click()`);
  await waitFor("window.__tts.state().started", 30000, "started");
  await sleep(900);
  await ev(`window.__tts.setPaused(false); window.__tts.setAutopilot(false);`);
  await hideOverlays();
  // Phase 12 WP12.3: deterministic forward delivery job so GPS poses always align with the active route.
  await ev(`(() => {
    window.__p10Job = (fromId, toId) => {
      const t = window.__tts;
      const f = t.world.depots.find(d => d.id === fromId);
      const to = t.world.depots.find(d => d.id === toId);
      t.jobs.newJob(f, to);
      t.jobs.state.phase = "toDeliver";
      t.jobs.state.targetDepot = to;
      if (typeof t.recomputeActiveRoute === 'function') t.recomputeActiveRoute(true);
      return true;
    };
    return true;
  })()`);

  // ---------------------------------------------------------------------
  // 1) Cockpit heavy Pacific downpour + articulated 3D wipers clearing arcs
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    window.__p10Job('hualien', 'taitung');
    t.setWeatherState('pacific_downpour', true);
    t.setTimeOfDay(14.5);
    const e = t.world.graph.getEdge('e_ta11_hualien_yanliao');
    t.teleportToEdge('e_ta11_hualien_yanliao', 0.58, 1);
    t.setCamera('cab'); t.resetLook(); t.toggleCabHud(false);
    t.setWiperMode('fast');
    t.debugSetSim({ speedKmh: 52, fuel: 290, dmg: 0, cargoDmg: 0, handbrake: false, fatigue: 0 });
    if (!t.state().truck.lightsOn) t.toggleLights();
  })()`);
  await sleep(1700);
  await setRa(false);
  await hideOverlays();
  // Wait for wiper arms mid-sweep then capture immediately.
  for (let i = 0; i < 40; i++) {
    const ang = await ev(`window.__tts.truck.wiperLeftPivot.rotation.z`);
    if (ang > 0.52 && ang < 0.94) break;
    await sleep(35);
  }
  await shot("p10-cockpit-rain-wipers.jpg", 20);
  await setRa(true);

  // ---------------------------------------------------------------------
  // 2) Night cockpit High-Beam headlight cones cutting through mist/wet Ta11
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.setPaused(false);
    window.__p10Job('hualien', 'taitung');
    t.setWeatherState('coastal_mist', true);
    t.setWetness(0.88);
    t.setTimeOfDay(21.8);
    const e = t.world.graph.getEdge('e_ta11_hualien_yanliao');
    t.teleportToEdge('e_ta11_hualien_yanliao', 0.47, 1);
    t.setCamera('cab'); t.resetLook(); t.setLookOffset(0, -0.075, true); t.toggleCabHud(false);
    t.setWiperMode('off');
    t.setHeadlightMode('high');
    t.debugSetSim({ speedKmh: 0, handbrake: true, fuel: 290, dmg: 0, fatigue: 0 });
    if (!t.state().truck.lightsOn) t.toggleLights();
  })()`);
  await sleep(1200);
  await setRa(false);
  await hideOverlays();
  await shot("p10-cockpit-night-headlights.jpg", 280);
  await ev(`window.__tts.setHeadlightMode('low');`);
  await setRa(true);

  // ---------------------------------------------------------------------
  // 3) Steep Chishang-grade climb — 35 t heavy load, cab suspension & grade HUD
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    window.__p10Job('yuli', 'taitung');
    t.setWeatherState('clear', true);
    t.setTimeOfDay(10.5);
    t.setCabSuspension(1.25);
    t.setCamera('chase');
    t.clearCamOverride();
    const e = t.world.graph.getEdge('e_ta9_yuli_chishang');
    t.teleportToEdge('e_ta9_yuli_chishang', 1180 / e.length, 1);
    t.setTrailerVariant('flatbed');
    t.debugSetSim({ cargoMassTonnes: 32, speedKmh: 26, handbrake: false, fuel: 280, dmg: 0, cargoDmg: 0, fatigue: 0 });
    if (!t.state().truck.lightsOn) t.toggleLights();
    t.hud?.setRouteAdvisorTab?.('gps');
  })()`);
  await sleep(800);
  await ev(`(() => {
    const t = window.__tts; const tr = t.truck;
    const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
    t.setCamOverride(tr.x + fx * 13.5 - rx * 8.0, tr.y + 4.0, tr.z + fz * 13.5 - rz * 8.0, tr.x + fx * 2.2, tr.y + 2.2, tr.z + fz * 2.2, 0.86);
  })()`);
  await sleep(450);
  await ev(`window.__tts.debugSetSim({ speedKmh: 24, handbrake: false })`);
  await hideOverlays();
  await sleep(320);
  await shot("p10-cab-suspension-grade.jpg", 180);
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera(); window.__tts.setCargoMassTonnes(null); window.__tts.setTrailerVariant('reefer'); window.__tts.setCabSuspension(1.0);`);

  // ---------------------------------------------------------------------
  // 4) Wet coastal highway + sea/mountain coastal mist
  //    Phase 12 WP12.3: southbound legal lane with northbound 花蓮港 destination
  //    exercises live forward A* rerouting (no false U-turn banner).
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    window.__p10Job('taitung', 'hualien');
    t.setWeatherState('coastal_mist', true);
    t.setWetness(0.90);
    t.setTimeOfDay(8.6);
    t.setCamera('chase');
    t.clearCamOverride();
    const e = t.world.graph.getEdge('e_ta11_yanliao_fengbin');
    t.teleportToEdge('e_ta11_yanliao_fengbin', 0.42, 1);
    t.debugSetSim({ speedKmh: 44, handbrake: false, fuel: 285, dmg: 0, fatigue: 0 });
    if (!t.state().truck.lightsOn) t.toggleLights();
  })()`);
  await sleep(1300);
  await ev(`(() => {
    const t = window.__tts; const tr = t.truck;
    const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
    t.setCamOverride(tr.x - fx * 21 - rx * 3.4, tr.y + 8.0, tr.z - fz * 21 - rz * 3.4, tr.x + fx * 38 - rx * 3.2, tr.y + 3.2, tr.z + fz * 38 - rz * 3.2, 0.82);
  })()`);
  await sleep(800);
  await hideOverlays();
  await shot("p10-wet-highway-mist.jpg", 260);
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera(); window.__tts.setWetness(0); window.__tts.setWeatherState('clear', true);`);

  // ---------------------------------------------------------------------
  // 5-8) Company HQ, 3D Configurator, Drivers & Dispatch, Owned Garage
  // ---------------------------------------------------------------------
  await ev(`window.__tts.debugSetSim({ money: 9_000_000, speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });`);
  await ev(`(() => {
    const t = window.__tts;
    // Configure a flagship fleet tractor for the configurator still.
    t.buyPaint('pacific_navy');
    t.setChassis('6x2');
    t.buyGearbox('gb_12_heavy');
    t.buyEngine('eng_620');
    for (const id of ['roof_deflector','sun_visor','front_bullbar','led_aux_bar','twin_exhaust']) t.toggleAccessory(id);
    t.setCabOrnament('jade');
    t.setCompanyName('太平洋車隊');
    // Regional garages + fleet.
    t.buyGarage('hualien'); t.upgradeGarage('hualien'); t.upgradeGarage('hualien');
    t.buyGarage('yuli'); t.upgradeGarage('yuli');
    t.buyGarage('taitung');
    t.buyTruckModel('alishan_540');
    t.buyTruckModel('pacific_king_620');
    t.hireDriver('drv_aming');
    t.hireDriver('drv_aguang');
    t.hireDriver('drv_xiaowen');
    t.hireDriver('drv_laoshi');
    t.assignDriverSlot('drv_laoshi', 'taitung', 0);
    t.assignDriverTruck('drv_laoshi', 'pacific_king_620');
    t.advanceEconomyDays(2);
    t.debugSetSim({ money: 3_486_500 });
    t.saveProfile();
  })()`);
  await sleep(300);

  // 5) Full-screen HQ Overview
  await ev(`window.__tts.toggleCareer(true)`);
  await sleep(320);
  await ev(`document.querySelector('#cmTabs [data-tab="overview"]')?.click()`);
  await sleep(420);
  await shot("p10-company-hq.jpg", 280);

  // 6) Drivers & Dispatch
  await ev(`document.querySelector('#cmTabs [data-tab="drivers"]')?.click()`);
  await sleep(420);
  await shot("p10-fleet-drivers.jpg", 260);

  // 7) Live 3D Truck Configurator
  await ev(`document.querySelector('#cmTabs [data-tab="configurator"]')?.click()`);
  await waitFor("!!(window.__tts.getConfiguratorPreview() && window.__tts.getConfiguratorPreview().loaded)", 30000, "preview loaded");
  await sleep(1950);
  await shot("p10-truck-configurator.jpg", 280);
  await ev(`window.__tts.toggleCareer(false)`);
  await sleep(320);

  // 8) Owned Hualien garage in the 3D world — fascia sign, warm lights & 3 lit bays at dusk
  await ev(`(() => {
    const t = window.__tts;
    t.setWeatherState('clear', true);
    t.setWetness(0);
    t.setTimeOfDay(17.7);
    t.teleportToDepot('hualien');
    t.setCamera('chase');
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
    try { t.jobs.dismissDeliveryChoice(); } catch (e) {}
  })()`);
  await sleep(1300);
  await ev(`(() => {
    const t = window.__tts; const sc = t.world.scene;
    const sign = sc.getMeshByName('ownedGarageSign_hualien');
    const dep = t.world.depots.find(d => d.id === 'hualien');
    const tf = t.truck;
    tf.tractorRoot.setEnabled(false); tf.trailerRoot.setEnabled(false); tf.tireMasterMesh?.setEnabled(false); tf.rimMasterMesh?.setEnabled(false);
    const ox = dep.outward.x, oz = dep.outward.z, tx = dep.tangent.x, tz = dep.tangent.z;
    // Phase 12 WP12.2: re-bind p10-garage-owned canary to the canonical 1:1 3-bay Hualien garage (花蓮港車庫).
    const glF = -42.5, glO = 5.5, baseY = dep.zoneCenter.y;
    const place = (f, o, ly) => [dep.zoneCenter.x + tx * f + ox * o, baseY + ly, dep.zoneCenter.z + tz * f + oz * o];
    // 3/4 front-left eye-level angle (local depot frame) matching p11-garage-3bay-scale, clear of warehouse.
    const cp = place(-32.5, -21.5, 6.9);
    const tp = place(-42.5, 0.4, 2.9);
    t.setCamOverride(cp[0], cp[1], cp[2], tp[0], tp[1], tp[2], 0.94);
  })()`);
  await sleep(1000);
  await setRa(false);
  await hideOverlays();
  await shot("p10-garage-owned.jpg", 260);
  await ev(`(() => { const t = window.__tts; const tf = t.truck; tf.tractorRoot.setEnabled(true); tf.trailerRoot.setEnabled(true); tf.tireMasterMesh?.setEnabled(true); tf.rimMasterMesh?.setEnabled(true); t.clearCamOverride(); t.snapCamera(); })()`);

  if (pageErrors.length) { console.log("pageErrors:", pageErrors.slice(0, 6)); failures++; }
  if (http404s.length) { console.log("http404s:", http404s.slice(0, 6)); failures++; }
} catch (e) { console.error("fatal", e); failures++; } finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGKILL"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { spawnSync("pkill", ["-9", "-f", PROFILE_DIR]); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
console.log(failures === 0 ? "capture-phase10 OK" : `capture-phase10 failures=${failures}`);
process.exit(failures ? 1 : 0);
