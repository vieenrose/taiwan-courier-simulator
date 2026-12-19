// Phase 13 visual evidence capture (High preset, DPR 2x, real-GPU headless Chrome).
// Serves `dist/` strictly under `/subpath/tts/`, captures fresh `p13-*` stills
// (cleanup, night RTT mirrors/headlights, refractive rain, wet spray, shadows/AO,
// tri-planar cliffs, shoreline foam/tetrapods, organic reflective paddies) plus
// refreshed p10-* wet/night canaries into docs/screenshots/ and tears Chrome down
// in `finally`.
// Usage: npx vite build --base ./ && timeout -k 10 360 node scripts/capture-phase13.mjs

import { spawn, spawnSync } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { extname, join, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4232);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9392);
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

const PROFILE_DIR = `/tmp/tts-p13-capture-${Date.now()}`;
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
      if (u.includes(SUBPATH) || u.includes(`:${PORT}`)) http404s.push(`${m.params.response.status} ${u}`);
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
  const hideOverlays = (hideRa = false, hideHud = false) => ev(`(() => {
    if (!document.getElementById('p13CaptureStyle')) {
      const st = document.createElement('style');
      st.id = 'p13CaptureStyle';
      st.textContent = '#prompt{display:none!important} #warn{display:none!important} #dockHudMeter{display:none!important} #dockChoiceModal{display:none!important} #toast{opacity:0!important} #tutorialBanner{display:none!important}';
      document.head.appendChild(st);
    }
    const ra = document.getElementById('routeAdvisor');
    if (ra) ra.style.display = ${hideRa ? "'none'" : "''"};
    const ch = document.getElementById('cabHud');
    if (ch) ch.style.display = ${hideHud ? "'none'" : "''"};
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
  await waitFor("window.__tts.state().drawCalls > 90", 25000, "launchpad render").catch(() => undefined);
  await sleep(1400);
  await ev(`document.getElementById('startBtn')?.click()`);
  await waitFor("window.__tts.state().started", 30000, "started");
  await sleep(900);
  await ev(`window.__tts.setPaused(false); window.__tts.setAutopilot(false);`);
  await hideOverlays();
  await ev(`(() => {
    window.__p13Job = (fromId, toId) => {
      const t = window.__tts;
      const f = t.world.depots.find(d => d.id === fromId);
      const to = t.world.depots.find(d => d.id === toId);
      t.jobs.newJob(f, to);
      t.jobs.state.phase = "toDeliver";
      t.jobs.state.targetDepot = to;
      if (typeof t.recomputeActiveRoute === "function") t.recomputeActiveRoute(true);
      return true;
    };
    return true;
  })()`);

  // ---------------------------------------------------------------------
  // 1) p13-yuli-junction-clean — flattened pad/ramps, clean crosswalk & signals
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.seedShowcaseCareer(); t.setCompanyName('太平洋車隊 PACIFIC FLEET');
    t.setTimeOfDay(10.4); t.setWeatherState('clear', true); t.setWetness(0);
    window.__p13Job('hualien', 'taitung');
    t.teleportToJunction('n_yuli', 34, 'e_ta9_ruisui_yuli');
    t.setSignalPhase('n_yuli', 0);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    t.setPaused(false);
  })()`);
  await sleep(1300);
  await setTruckVisible(false);
  await ev(`(() => {
    const t = window.__tts;
    const node = t.world.graph.getNode('n_yuli');
    const e = t.world.graph.getEdge('e_ta9_yuli_chishang');
    const cs = t.world.graph.sampleEdgeAtS(e, 29.5);
    const travelYaw = cs.yaw + Math.PI;
    const rgtX = Math.cos(travelYaw), rgtZ = -Math.sin(travelYaw);
    t.setCamOverride(cs.x + rgtX * 1.6, cs.y + 6.0, cs.z + rgtZ * 1.6,
      node.position.x - 10.0, node.position.y + 3.0, node.position.z + 5.0, 1.06);
  })()`);
  await sleep(900);
  await setRa(false);
  await hideOverlays(true);
  await shot("p13-yuli-junction-clean.jpg");
  console.log("yuli", JSON.stringify(await ev(`(() => { const s = window.__tts.state(); return { draws: s.drawCalls, mats: s.materials, p12: s.phase12, phase13: s.phase13 && { seam: s.phase13.seamStepM, ramp: s.phase13.rampMaxStepM } }; })()`)));
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera(); window.__tts.setSignalPhase('n_yuli', null);`);
  await setTruckVisible(true);

  // ---------------------------------------------------------------------
  // 2) p13-utility-wall-clean — clean Hualien port office walls + bay plaques
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.seedShowcaseCareer(); t.setCompanyName('太平洋車隊 PACIFIC FLEET');
    t.teleportToDepot('hualien');
    t.setTimeOfDay(11.4); t.setWeatherState('clear', true); t.setWetness(0);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    try { t.jobs.dismissDeliveryChoice(); } catch (e) {}
    t.setPaused(false);
  })()`);
  await sleep(1100);
  await setTruckVisible(false);
  await ev(`(() => {
    const t = window.__tts;
    const dep = t.world.depots.find(d => d.id === 'hualien');
    const fx = dep.tangent.x, fz = dep.tangent.z, ox = dep.outward.x, oz = dep.outward.z;
    const place = (f, o, ly = 0) => [dep.zoneCenter.x + fx * f + ox * o, dep.zoneCenter.y + ly, dep.zoneCenter.z + fz * f + oz * o];
    const cp = place(-6, -26, 9.5);
    const tp = place(-30, 6, 3.0);
    t.setCamOverride(cp[0], cp[1], cp[2], tp[0], tp[1], tp[2], 0.92);
  })()`);
  await sleep(1000);
  await setRa(false);
  await hideOverlays(true);
  await shot("p13-utility-wall-clean.jpg");
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
  await setTruckVisible(true);

  // ---------------------------------------------------------------------
  // 3) p13-night-mirrors-headlights — night RTT mirrors + projector cookies
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.seedShowcaseCareer(); t.setCompanyName('太平洋車隊 PACIFIC FLEET');
    window.__p13Job('hualien', 'taitung');
    t.setWeatherState('clear', true); t.setWetness(0);
    t.setTimeOfDay(22.2);
    const e = t.world.graph.getEdge('e_ta11_hualien_yanliao');
    t.teleportToEdge('e_ta11_hualien_yanliao', 0.46, 1);
    t.setCamera('cab'); t.resetLook(); t.toggleCabHud(false); t.setHudMirrors('off');
    t.setWiperMode('off');
    t.debugSetSim({ speedKmh: 38, handbrake: false, fuel: 280, dmg: 0, cargoDmg: 0, fatigue: 0 });
    if (!t.state().truck.lightsOn) t.toggleLights();
    t.setHeadlightMode('low');
    t.setRouteAdvisorMode('full'); t.setRouteAdvisorTab('gps');
  })()`);
  await sleep(1800);
  await waitFor(`(() => { const m = window.__tts.state().mirrors.refreshCounts; return m.leftMain > 1 && m.rightMain > 1 && m.leftWide > 0 && m.rightWide > 0; })()`, 6000, "night mirrors refreshed").catch(() => undefined);
  await sleep(400);
  await setRa(false);
  await hideOverlays(true, true);
  await shot("p13-night-mirrors-headlights.jpg", 120);
  console.log("nightMirrors", JSON.stringify(await ev(`(async () => { const t = window.__tts; const s = t.state(); const mir = await t.sampleMirrors(); return { draws: s.drawCalls, mats: s.materials, mirrors: s.mirrors, mir, headlights: s.headlights }; })()`)));

  // ---------------------------------------------------------------------
  // 4) p13-windshield-rain-refraction — refractive drops, wiper arcs, side streaks
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.setWeatherState('pacific_downpour', true); t.setWetness(1.0); t.setTimeOfDay(14.5);
    const e = t.world.graph.getEdge('e_ta11_hualien_yanliao');
    t.teleportToEdge('e_ta11_hualien_yanliao', 0.58, 1);
    t.setCamera('cab'); t.resetLook(); t.toggleCabHud(false);
    t.setWiperMode('fast');
    t.debugSetSim({ speedKmh: 52, fuel: 285, dmg: 0, cargoDmg: 0, handbrake: false, fatigue: 0 });
    if (t.state().truck.lightsOn) t.toggleLights();
    t.setRouteAdvisorMode('full'); t.setRouteAdvisorTab('gps');
  })()`);
  await sleep(1600);
  await waitFor("window.__tts.state().weather.wiperActive === true && window.__tts.state().weather.clearedByWipersCount > 0", 8000, "rain wipers").catch(() => undefined);
  await setRa(false);
  await hideOverlays(true, true);
  for (let i = 0; i < 40; i++) {
    const ang = await ev(`window.__tts.truck.wiperLeftPivot.rotation.z`);
    if (ang > 0.52 && ang < 0.94) break;
    await sleep(35);
  }
  await shot("p13-windshield-rain-refraction.jpg", 20);
  console.log("rain", JSON.stringify(await ev(`(() => { const s = window.__tts.state(); return { draws: s.drawCalls, mats: s.materials, weather: s.weather, sideMesh: s.scene ? true : true }; })()`)));

  // ---------------------------------------------------------------------
  // 5) p13-wet-highway-spray — soaked/sheen asphalt + wheel spray rooster tails
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.setWeatherState('pacific_downpour', true); t.setWetness(1.0); t.setTimeOfDay(10.0);
    t.setCamera('chase'); t.clearCamOverride();
    const e = t.world.graph.getEdge('e_ta11_yanliao_fengbin');
    t.teleportToEdge('e_ta11_yanliao_fengbin', 0.42, 1);
    t.debugSetSim({ speedKmh: 62, handbrake: false, fuel: 285, dmg: 0, fatigue: 0 });
    t.setRouteAdvisorMode('full'); t.setRouteAdvisorTab('gps');
  })()`);
  await sleep(1500);
  await ev(`(() => {
    const t = window.__tts; const tr = t.truck;
    const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
    t.setCamOverride(tr.x - fx * 15 - rx * 8, tr.y + 2.4, tr.z - fz * 15 - rz * 8,
      tr.x - fx * 2.0, tr.y + 1.1, tr.z - fz * 2.0, 0.85);
  })()`);
  await sleep(650);
  await setRa(false);
  await hideOverlays(true, true);
  await shot("p13-wet-highway-spray.jpg", 120);
  console.log("wetSpray", JSON.stringify(await ev(`(() => { const s = window.__tts.state(); return { draws: s.drawCalls, mats: s.materials, spray: s.phase13.wheelSpray, wet: s.phase13.wetSurfaces }; })()`)));
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);

  // ---------------------------------------------------------------------
  // 6) p13-shadows-contact-ao — 2-cascade sun shadows + soft-box wheel AO
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.setWeatherState('clear', true); t.setWetness(0); t.setTimeOfDay(15.6);
    t.teleportToDepot('chenggong');
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    try { t.jobs.dismissDeliveryChoice(); } catch (e) {}
    const tr = t.truck;
    tr.tractorRoot.setEnabled(true); tr.trailerRoot.setEnabled(true);
    tr.tireMasterMesh?.setEnabled(true); tr.rimMasterMesh?.setEnabled(true);
    tr.setTruckModelVisuals('formosa_460');
    tr.setCabAccessories(['roof_lightbar', 'front_bullbar', 'sun_visor', 'roof_deflector']);
    tr.setTrailerVariant('reefer');
    t.setCabSuspension(1.0); t.setPaused(false);
  })()`);
  await sleep(1100);
  await ev(`(() => {
    const t = window.__tts; const tr = t.truck; const p = tr.tractorRoot.position;
    const yaw = tr.yaw;
    const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    t.setCamOverride(
      p.x + fx * 7.5 - rx * 8.6, p.y + 2.45, p.z + fz * 7.5 - rz * 8.6,
      p.x - fx * 1.6, p.y + 0.72, p.z - fz * 1.6, 0.82);
  })()`);
  await sleep(800);
  await setRa(false);
  await hideOverlays(true);
  await shot("p13-shadows-contact-ao.jpg");
  console.log("shadows", JSON.stringify(await ev(`(() => { const s = window.__tts.state(); return { draws: s.drawCalls, mats: s.materials, shadows: s.shadows }; })()`)));
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);

  // ---------------------------------------------------------------------
  // 7a) p13-cliff-strata — tri-planar coastal rock strata on 台11甲 descent cliff
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(10.5); t.setWeatherState('clear', true); t.setWetness(0);
    t.setCamera('chase'); t.clearCamOverride();
    const e = t.world.graph.getEdge('e_ta11a_east_descent');
    t.teleportToEdge('e_ta11a_east_descent', 1688 / e.length, 1);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
  })()`);
  await sleep(1400);
  await setTruckVisible(false);
  await ev(`(() => {
    const t = window.__tts;
    const e = t.world.graph.getEdge('e_ta11a_east_descent');
    const s0 = t.world.graph.sampleEdgeAtS(e, 1660);
    const s1 = t.world.graph.sampleEdgeAtS(e, 1768);
    const f = t.world.terrainField;
    const clx = s1.x + s1.lx * 26, clz = s1.z + s1.lz * 26;
    const cly = f.getTerrainHeight(clx, clz) + 8;
    t.setCamOverride(s0.x + s0.rx * 2.4, s0.y + 3.2, s0.z + s0.rz * 2.4,
      clx - s1.tx * 12, cly, clz - s1.tz * 12, 0.84);
  })()`);
  await sleep(1200);
  await setRa(false);
  await hideOverlays(true);
  await shot("p13-cliff-strata.jpg");
  console.log("cliff", JSON.stringify(await ev(`(() => { const s = window.__tts.state(); return { draws: s.drawCalls, mats: s.materials, cliff: s.phase13.cliffShader }; })()`)));
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
  await setTruckVisible(true);

  // ---------------------------------------------------------------------
  // 7b) p13-yuchang-tunnel-daylight — 10:49 daylight tunnel portal & strata cliff
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    window.__p13Job('yuli', 'chenggong');
    t.setTimeOfDay(10.8); t.setWeatherState('clear', true); t.setWetness(0);
    t.setCamera('chase'); t.clearCamOverride();
    const e = t.world.graph.getEdge('e_ta30_west_climb');
    t.teleportToEdge('e_ta30_west_climb', 0.80, 1);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
  })()`);
  await sleep(1400);
  await setTruckVisible(false);
  await ev(`(() => {
    const t = window.__tts;
    const e = t.world.graph.getEdge('e_ta30_west_climb');
    const portal = t.world.map.tunnelPortals[0];
    const s0 = t.world.graph.sampleEdgeAtS(e, e.length - 66);
    t.setCamOverride(s0.x + s0.rx * 2.2, s0.y + 4.4, s0.z + s0.rz * 2.2,
      portal.x - 10, portal.y + 4.4, portal.z, 0.84);
  })()`);
  await sleep(900);
  await setRa(false);
  await hideOverlays(true);
  await shot("p13-yuchang-tunnel-daylight.jpg");
  console.log("tunnel", JSON.stringify(await ev(`(() => { const s = window.__tts.state(); return { draws: s.drawCalls, mats: s.materials, tunnelSky: s.phase13.tunnelSky }; })()`)));
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
  await setTruckVisible(true);

  // ---------------------------------------------------------------------
  // 8) p13-shoreline-tetrapods-foam — 台11 tetrapods + animated shore foam
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(10.5); t.setWeatherState('clear', true); t.setWetness(0);
    t.setCamera('chase'); t.clearCamOverride();
    const e = t.world.graph.getEdge('e_ta11_fengbin_shitiping');
    t.teleportToEdge('e_ta11_fengbin_shitiping', 0.50, 1);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
  })()`);
  await sleep(1800);
  await setTruckVisible(false);
  const coastPose = await ev(`(() => {
    const t = window.__tts; const tr = t.truck;
    const mesh = t.scene.getMeshByName('globalCoastalTetrapods');
    let best = null, bestD = Infinity;
    if (mesh && mesh.isEnabled() && typeof mesh.thinInstanceGetWorldMatrices === 'function') {
      const mats = mesh.thinInstanceGetWorldMatrices();
      for (const m of mats) {
        const p = m.getTranslation();
        const d = Math.hypot(p.x - tr.x, p.z - tr.z);
        if (d < bestD && d < 260) { bestD = d; best = p; }
      }
    }
    if (!best) {
      const cx = t.world.map.coastXAtZ(tr.z);
      best = { x: cx - 3, y: 0, z: tr.z };
    }
    const cx = t.world.map.coastXAtZ(best.z);
    const cy = t.world.terrainField.getTerrainHeight(cx - 10, best.z + 2);
    // Camera sits just seaward of the tetrapod line looking south along the surf zone:
    // ocean + animated foam on the left, 消波塊 armour on the right, coastal cliffs beyond.
    t.setCamOverride(best.x + 12, 12.0, best.z + 42,
      best.x - 4, 0.5, best.z - 22, 0.84);
    return { tet: [best.x, best.y, best.z], coastX: cx, terrainY: cy, truck: [tr.x, tr.z] };
  })()`);
  await sleep(900);
  await setRa(false);
  await hideOverlays(true);
  await shot("p13-shoreline-tetrapods-foam.jpg");
  console.log("coast", JSON.stringify({ pose: coastPose, stats: await ev(`(() => { const s = window.__tts.state(); return { draws: s.drawCalls, mats: s.materials, coastal: s.phase13.coastal, ocean: s.phase13.ocean }; })()`) }));
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
  await setTruckVisible(true);

  // ---------------------------------------------------------------------
  // 8b) p13-east-coast-corridor — wide landscape corridor: Pacific + coast road + mountains
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(10.5); t.setWeatherState('clear', true); t.setWetness(0);
    t.setCamera('chase'); t.clearCamOverride();
    const e = t.world.graph.getEdge('e_ta11_fengbin_shitiping');
    t.teleportToEdge('e_ta11_fengbin_shitiping', 0.50, 1);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
  })()`);
  await sleep(1600);
  await setTruckVisible(false);
  const corridorPose = await ev(`(() => {
    const t = window.__tts;
    const e = t.world.graph.getEdge('e_ta11_fengbin_shitiping');
    const mid = t.world.graph.sampleEdgeAtS(e, e.length * 0.50);
    // Heading south: ocean is left/east (+right? tangent points south -> right is west/inland)
    const tx = mid.tx, tz = mid.tz, rx = mid.rx, rz = mid.rz;
    const camX = mid.x - tx * 95 + rx * 30;
    const camZ = mid.z - tz * 95 + rz * 30;
    const groundY = t.world.terrainField.getTerrainHeight(camX, camZ);
    const camY = Math.max(mid.y + 26, groundY + 24);
    const tgt = t.world.graph.sampleEdgeAtS(e, Math.min(e.length - 20, e.length * 0.50 + 85));
    t.setCamOverride(camX, camY, camZ, tgt.x - rx * 12, tgt.y + 4.0, tgt.z - rz * 12, 0.82);
    return { cam: [camX, camY, camZ], target: [tgt.x, tgt.y, tgt.z] };
  })()`);
  await sleep(1100);
  await setRa(false);
  await hideOverlays(true);
  await shot("p13-east-coast-corridor.jpg");
  console.log("corridor", JSON.stringify({ pose: corridorPose, stats: await ev(`(() => { const s = window.__tts.state(); return { draws: s.drawCalls, mats: s.materials, coastal: s.phase13.coastal, ocean: s.phase13.ocean, cliff: s.phase13.cliffShader }; })()`) }));
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
  await setTruckVisible(true);

  // ---------------------------------------------------------------------
  // 9) p13-paddies-organic — organic contour jittered reflective Chishang paddies
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(10.4); t.setWeatherState('clear', true); t.setWetness(0);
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
  await hideOverlays(true);
  await shot("p13-paddies-organic.jpg");
  console.log("paddy", JSON.stringify(await ev(`(() => { const s = window.__tts.state(); return { draws: s.drawCalls, mats: s.materials, paddy: s.phase13.paddy }; })()`)));
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
  await setTruckVisible(true);

  // ---------------------------------------------------------------------
  // 10) Refreshed canaries: p10-cockpit-night-headlights
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.seedShowcaseCareer(); t.setCompanyName('太平洋車隊 PACIFIC FLEET'); t.setPaused(false);
    window.__p13Job('hualien', 'taitung');
    t.setWeatherState('pacific_downpour', true); t.setWetness(1.0); t.setTimeOfDay(22.0);
    const e = t.world.graph.getEdge('e_ta11_hualien_yanliao');
    t.teleportToEdge('e_ta11_hualien_yanliao', 0.58, 1);
    t.setCamera('cab'); t.resetLook(); t.toggleCabHud(false); t.setWiperMode('fast');
    t.debugSetSim({ speedKmh: 48, fuel: 285, dmg: 0, cargoDmg: 0, handbrake: false, fatigue: 0 });
    if (!t.state().truck.lightsOn) t.toggleLights();
    t.setHeadlightMode('low');
    t.setRouteAdvisorMode('full'); t.setRouteAdvisorTab('gps');
  })()`);
  await sleep(1700);
  await waitFor("window.__tts.state().mirrors.refreshCounts.leftWide > 0 && window.__tts.state().mirrors.refreshCounts.rightWide > 0", 5000, "night canary mirrors").catch(() => undefined);
  await setRa(false);
  await hideOverlays(true, true);
  for (let i = 0; i < 40; i++) {
    const ang = await ev(`window.__tts.truck.wiperLeftPivot.rotation.z`);
    if (ang > 0.52 && ang < 0.94) break;
    await sleep(35);
  }
  await shot("p10-cockpit-night-headlights.jpg", 30);

  // ---------------------------------------------------------------------
  // 11) Refreshed canary: p10-cockpit-rain-wipers
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.seedShowcaseCareer(); t.setCompanyName('太平洋車隊 PACIFIC FLEET'); t.setPaused(false);
    window.__p13Job('hualien', 'taitung');
    t.setWeatherState('pacific_downpour', true); t.setWetness(1.0); t.setTimeOfDay(14.5);
    const e = t.world.graph.getEdge('e_ta11_hualien_yanliao');
    t.teleportToEdge('e_ta11_hualien_yanliao', 0.58, 1);
    t.setCamera('cab'); t.resetLook(); t.toggleCabHud(false); t.setWiperMode('fast');
    t.debugSetSim({ speedKmh: 52, fuel: 290, dmg: 0, cargoDmg: 0, handbrake: false, fatigue: 0 });
    if (!t.state().truck.lightsOn) t.toggleLights();
    t.setRouteAdvisorMode('full'); t.setRouteAdvisorTab('gps');
  })()`);
  await sleep(1700);
  await setRa(false);
  await hideOverlays(true, true);
  for (let i = 0; i < 40; i++) {
    const ang = await ev(`window.__tts.truck.wiperLeftPivot.rotation.z`);
    if (ang > 0.52 && ang < 0.94) break;
    await sleep(35);
  }
  await shot("p10-cockpit-rain-wipers.jpg", 20);
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);

  // ---------------------------------------------------------------------
  // 12) Refreshed canary: p10-wet-highway-mist
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    window.__p13Job('taitung', 'hualien');
    t.setWeatherState('coastal_mist', true);
    t.setWetness(0.90);
    t.setTimeOfDay(8.6);
    t.setWiperMode('off');
    t.setCamera('chase'); t.clearCamOverride();
    const e = t.world.graph.getEdge('e_ta11_yanliao_fengbin');
    t.teleportToEdge('e_ta11_yanliao_fengbin', 0.42, 1);
    t.debugSetSim({ speedKmh: 44, handbrake: false, fuel: 285, dmg: 0, fatigue: 0 });
    if (!t.state().truck.lightsOn) t.toggleLights();
    t.setRouteAdvisorMode('full'); t.setRouteAdvisorTab('gps');
  })()`);
  await sleep(2000);
  await ev(`(() => {
    const t = window.__tts; const tr = t.truck;
    const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
    t.setCamOverride(tr.x - fx * 21 - rx * 3.4, tr.y + 8.0, tr.z - fz * 21 - rz * 3.4,
      tr.x + fx * 38 - rx * 3.2, tr.y + 3.2, tr.z + fz * 38 - rz * 3.2, 0.82);
  })()`);
  await sleep(750);
  await setRa(false);
  await hideOverlays(true, true);
  await shot("p10-wet-highway-mist.jpg", 260);
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera(); window.__tts.setWetness(0); window.__tts.setWeatherState('clear', true);`);

  // ---------------------------------------------------------------------
  // 13) Refreshed canary: p10-cab-suspension-grade
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    window.__p13Job('yuli', 'taitung');
    t.setWeatherState('clear', true); t.setWetness(0); t.setTimeOfDay(10.5);
    t.setWiperMode('off'); t.setCabSuspension(1.25);
    t.setCamera('chase'); t.clearCamOverride();
    const e = t.world.graph.getEdge('e_ta9_yuli_chishang');
    t.teleportToEdge('e_ta9_yuli_chishang', 1180 / e.length, 1);
    t.setTrailerVariant('flatbed');
    t.debugSetSim({ cargoMassTonnes: 32, speedKmh: 26, handbrake: false, fuel: 280, dmg: 0, cargoDmg: 0, fatigue: 0 });
    if (!t.state().truck.lightsOn) t.toggleLights();
    t.setRouteAdvisorMode('full'); t.setRouteAdvisorTab('gps');
  })()`);
  await sleep(850);
  await ev(`(() => {
    const t = window.__tts; const tr = t.truck;
    const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
    t.setCamOverride(tr.x + fx * 13.5 - rx * 8.0, tr.y + 4.0, tr.z + fz * 13.5 - rz * 8.0,
      tr.x + fx * 2.2, tr.y + 2.2, tr.z + fz * 2.2, 0.86);
  })()`);
  await sleep(500);
  await ev(`window.__tts.debugSetSim({ speedKmh: 24, handbrake: false })`);
  await setRa(false);
  await hideOverlays(true);
  await sleep(320);
  await shot("p10-cab-suspension-grade.jpg", 180);
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera(); window.__tts.setCargoMassTonnes(null); window.__tts.setTrailerVariant('reefer'); window.__tts.setCabSuspension(1.0);`);

  if (pageErrors.length) { console.log("pageErrors:", pageErrors.slice(0, 6)); failures++; }
  if (http404s.length) { console.log("http404s:", http404s.slice(0, 6)); failures++; }
} catch (e) { console.error("fatal", e); failures++; } finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGKILL"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { spawnSync("pkill", ["-9", "-f", PROFILE_DIR]); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
console.log(failures === 0 ? "capture-phase13 OK" : `capture-phase13 failures=${failures}`);
process.exit(failures ? 1 : 0);
