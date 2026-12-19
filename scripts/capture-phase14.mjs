// Phase 14 visual evidence capture (High preset, DPR 2x, real-GPU headless Chrome).
// Serves dist/ strictly under /subpath/tts/, captures fresh p14-* stills for the
// gate fixes + WP14.1 urban/garage/studio + WP14.3 career and refreshes affected
// p10-*/p13-* canaries into docs/screenshots/, tearing Chrome/server down in finally.
// Usage: npx vite build --base ./ && timeout -k 10 420 node scripts/capture-phase14.mjs

import { spawn, spawnSync } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { extname, join, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4234);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9394);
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
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));

const PROFILE_DIR = `/tmp/tts-p14-capture-${Date.now()}`;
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
  async function shot(name, delay = 300) {
    await sleep(delay);
    const r = await S("Page.captureScreenshot", { format: "jpeg", quality: 90 });
    writeFileSync(join(SHOTS, name), Buffer.from(r.data, "base64"));
    console.log("screenshot:", name);
  }
  const hideOverlays = (hideRa = false, hideHud = false) => ev(`(() => {
    if (!document.getElementById('p14CaptureStyle')) {
      const st = document.createElement('style');
      st.id = 'p14CaptureStyle';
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
    window.__p14Job = (fromId, toId) => {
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

  const logState = async (label) => console.log(label, JSON.stringify(await ev(`(() => { const s = window.__tts.state(); return { draws: s.drawCalls, mats: s.materials }; })()`)));

  // ---------------------------------------------------------------------
  // 1) Paddies gate fix: no trees/scrub inside flooded paddies (fresh p14 + p13 canary)
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.seedShowcaseCareer(); t.setCompanyName('太平洋車隊 PACIFIC FLEET');
    t.setTimeOfDay(10.4); t.setWeatherState('clear', true); t.setWetness(0);
    window.__p14Job('hualien', 'taitung');
    t.teleportToEdge('e_ta9_yuli_chishang', 0.85, 1);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    try { t.jobs.dismissDeliveryChoice(); } catch (e) {}
    t.setPaused(false);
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
  await shot("p14-paddies-no-trees.jpg");
  await shot("p13-paddies-organic.jpg", 120);
  await logState("paddies");
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
  await setTruckVisible(true);

  // ---------------------------------------------------------------------
  // 2) Coastal ocean crossed swell + tetrapods canary
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(10.5); t.setWeatherState('clear', true); t.setWetness(0);
    t.setCamera('chase'); t.clearCamOverride();
    const e = t.world.graph.getEdge('e_ta11_fengbin_shitiping');
    t.teleportToEdge('e_ta11_fengbin_shitiping', 0.50, 1);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
  })()`);
  await sleep(1700);
  await setTruckVisible(false);
  await ev(`(() => {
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
    if (!best) { const cx = t.world.map.coastXAtZ(tr.z); best = { x: cx - 3, y: 0, z: tr.z }; }
    t.setCamOverride(best.x + 12, 12.0, best.z + 42, best.x - 4, 0.5, best.z - 22, 0.84);
  })()`);
  await sleep(1000);
  await setRa(false);
  await hideOverlays(true);
  await shot("p13-shoreline-tetrapods-foam.jpg");
  await logState("coast");
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
  await setTruckVisible(true);

  // ---------------------------------------------------------------------
  // 3) Tunnel wing walls / berms (fresh p14 + p13 daylight canary)
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    window.__p14Job('yuli', 'chenggong');
    t.setTimeOfDay(10.8); t.setWeatherState('clear', true); t.setWetness(0);
    t.setCamera('chase'); t.clearCamOverride();
    const e = t.world.graph.getEdge('e_ta30_west_climb');
    t.teleportToEdge('e_ta30_west_climb', 0.80, 1);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
  })()`);
  await sleep(1500);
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
  await shot("p14-tunnel-wingwalls.jpg");
  await shot("p13-yuchang-tunnel-daylight.jpg", 100);
  await logState("tunnel");
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
  await setTruckVisible(true);

  // ---------------------------------------------------------------------
  // 4) Hualien / Yuli 騎樓 arcades & enclosed owned 3-bay garage
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.seedShowcaseCareer(); t.setCompanyName('太平洋車隊 PACIFIC FLEET');
    t.setTimeOfDay(17.5); t.setWeatherState('clear', true); t.setWetness(0);
    const e = t.world.graph.getEdge('e_ta9_yuli_chishang');
    const town = t.world.map.towns.find(z => z.id === 'town_yuli');
    const s = town ? town.edgeS : 44;
    t.teleportToEdge('e_ta9_yuli_chishang', s / e.length, 1);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    try { t.jobs.dismissDeliveryChoice(); } catch (err) {}
    t.setPaused(false);
  })()`);
  await sleep(1800);
  await setTruckVisible(false);
  await ev(`(() => {
    const t = window.__tts;
    const e = t.world.graph.getEdge('e_ta9_yuli_chishang');
    const town = t.world.map.towns.find(z => z.id === 'town_yuli');
    const s = town ? town.edgeS : 44;
    const smp = t.world.graph.sampleEdgeAtS(e, s - 8);
    // Street-level view along the covered 騎樓 arcade row (lanterns, signs, lightboxes, scooters).
    const rx = smp.rx, rz = smp.rz, tx = smp.tx, tz = smp.tz;
    const cam = t.world.graph.sampleEdgeAtS(e, s - 18);
    t.setCamOverride(cam.x + cam.rx * 2.2, cam.y + 2.2, cam.z + cam.rz * 2.2,
      smp.x + rx * 5.8 + tx * 5, smp.y + 2.2, smp.z + rz * 5.8 + tz * 5, 1.04);
  })()`);
  await sleep(1100);
  await setRa(false);
  await hideOverlays(true);
  await shot("p14-yuli-arcade.jpg");
  await logState("yuliArcade");
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
  await setTruckVisible(true);

  // Hualien enclosed 3-bay garage: open shutter + tool cabinets / pit grates
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(11.4); t.setWeatherState('clear', true); t.setWetness(0);
    t.teleportToDepot('hualien');
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    try { t.jobs.dismissDeliveryChoice(); } catch (e) {}
  })()`);
  await sleep(1600);
  await setTruckVisible(false);
  await ev(`(() => {
    const t = window.__tts;
    const dep = t.world.depots.find(d => d.id === 'hualien');
    const tx = dep.tangent.x, tz = dep.tangent.z, ox = dep.outward.x, oz = dep.outward.z;
    const baseY = dep.zoneCenter.y;
    const place = (f, o, ly) => [dep.zoneCenter.x + tx * f + ox * o, baseY + ly, dep.zoneCenter.z + tz * f + oz * o];
    // Eye-level inside bay 1 looking toward rear roll-up door with side tool cabinets & pit grates.
    const cp = place(-42.5 - 5.4, -11.0, 2.65);
    const tp = place(-42.5 + 2.8, 5.2, 1.5);
    t.setCamOverride(cp[0], cp[1], cp[2], tp[0], tp[1], tp[2], 0.92);
  })()`);
  await sleep(1100);
  await setRa(false);
  await hideOverlays(true);
  await shot("p14-garage-enclosed.jpg");
  await logState("garage");
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
  await setTruckVisible(true);

  // Dongdamen night market low-poly crowd + 騎樓 arcade frontage at 20:30
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(20.5); t.setWeatherState('clear', true); t.setWetness(0);
    t.setCamera('chase'); t.clearCamOverride();
    const nm = t.world.poiSystem.nightMarkets.find(n => n.id === 'nm_hualien');
    const e = t.world.graph.getEdge('e_ta11_hualien_yanliao');
    t.teleportToPoi('nightMarket', 'nm_hualien');
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    const ox = nm.pad.outX, oz = nm.pad.outZ;
    const tx = nm.pad.tanX, tz = nm.pad.tanZ;
    const s = t.world.graph.sampleEdgeAtS(e, 220 - 39);
    t.setCamOverride(
      s.x - ox * 1.4 + tx * 5.0, s.y + 2.35, s.z - oz * 1.4 + tz * 5.0,
      nm.x + tx * 12 - ox * 2.2, nm.y + 1.8, nm.z + tz * 12 - oz * 2.2,
      0.96,
    );
  })()`);
  await sleep(1700);
  await setTruckVisible(false);
  await ev(`(() => { const t = window.__tts; t.setCamOverride(t.cameraRig.camera.position.x, t.cameraRig.camera.position.y, t.cameraRig.camera.position.z, t.cameraRig.camera.getTarget().x, t.cameraRig.camera.getTarget().y, t.cameraRig.camera.getTarget().z, 0.96); })()`).catch(() => {});
  await sleep(1000);
  await setRa(false);
  await hideOverlays(true, true);
  await shot("p14-dongdamen-night-market.jpg");
  await logState("dongdamen");
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
  await setTruckVisible(true);

  // ---------------------------------------------------------------------
  // 5) Gate fixes: night mirrors/headlights, rain, wet highway spray, wet apron, shadows AO
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.seedShowcaseCareer(); t.setCompanyName('太平洋車隊 PACIFIC FLEET');
    window.__p14Job('hualien', 'taitung');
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
  await waitFor(`(() => { const m = window.__tts.state().mirrors.refreshCounts; return m.leftMain > 1 && m.rightMain > 1 && m.leftWide > 0 && m.rightWide > 0; })()`, 6000, "night mirrors").catch(() => undefined);
  await setRa(false);
  await hideOverlays(true, true);
  await shot("p14-night-mirrors-headlights.jpg", 120);
  await shot("p13-night-mirrors-headlights.jpg", 100);
  await logState("nightMirrors");

  // Rain sheet + feathered wiper + right mirror clear zone
  await ev(`(() => {
    const t = window.__tts;
    t.setWeatherState('pacific_downpour', true); t.setWetness(1.0); t.setTimeOfDay(14.5);
    const e = t.world.graph.getEdge('e_ta11_hualien_yanliao');
    t.teleportToEdge('e_ta11_hualien_yanliao', 0.58, 1);
    t.setCamera('cab'); t.resetLook(); t.toggleCabHud(false); t.setWiperMode('fast');
    t.debugSetSim({ speedKmh: 52, fuel: 285, dmg: 0, cargoDmg: 0, handbrake: false, fatigue: 0 });
    if (t.state().truck.lightsOn) t.toggleLights();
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
  await shot("p14-rain-windshield.jpg", 20);
  await shot("p13-windshield-rain-refraction.jpg", 20);
  await logState("rain");

  // Wet highway spray (fresh p14 + refreshed p13 canary)
  await ev(`(() => {
    const t = window.__tts;
    t.setWeatherState('pacific_downpour', true); t.setWetness(1.0); t.setTimeOfDay(10.0);
    t.setCamera('chase'); t.clearCamOverride();
    const e = t.world.graph.getEdge('e_ta11_yanliao_fengbin');
    t.teleportToEdge('e_ta11_yanliao_fengbin', 0.42, 1);
    t.debugSetSim({ speedKmh: 62, handbrake: false, fuel: 285, dmg: 0, fatigue: 0 });
    t.setRouteAdvisorMode('full'); t.setRouteAdvisorTab('gps');
  })()`);
  await sleep(1600);
  await waitFor(`(() => { const sp = window.__tts.state().phase13.wheelSpray; return sp.active && sp.particleCount > 0; })()`, 4000, "spray active").catch(() => undefined);
  await ev(`(() => {
    const t = window.__tts; const tr = t.truck;
    const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
    t.setCamOverride(tr.x - fx * 15 - rx * 8, tr.y + 2.4, tr.z - fz * 15 - rz * 8,
      tr.x - fx * 2.0, tr.y + 1.1, tr.z - fz * 2.0, 0.85);
  })()`);
  await sleep(700);
  await setRa(false);
  await hideOverlays(true, true);
  await shot("p14-wet-highway-spray.jpg", 120);
  await shot("p13-wet-highway-spray.jpg", 100);
  await logState("wetHighway");

  // Wet fuel forecourt apron sheen (StandardMaterial concrete/shoulder response)
  await ev(`(() => {
    const t = window.__tts;
    t.setWeatherState('pacific_downpour', true); t.setWetness(1.0); t.setTimeOfDay(10.2);
    t.setWiperMode('off'); t.setCamera('chase'); t.clearCamOverride();
    t.teleportToService('fuel-roadside');
    t.debugSetSim({ speedKmh: 0, fuel: 190, handbrake: true, fatigue: 0, dmg: 0 });
    t.truck.tractorRoot.setEnabled(true);
  })()`);
  await sleep(1700);
  const trF = await ev(`(() => { const t = window.__tts; const tr = t.truck; const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw); return { x: tr.x, y: tr.y, z: tr.z, fx, fz, rx, rz }; })()`);
  await ev(`(() => {
    const t = window.__tts; const tr = t.truck;
    const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
    t.setCamOverride(tr.x - fx * 19 - rx * 6, tr.y + 4.6, tr.z - fz * 19 - rz * 6,
      tr.x + fx * 8 + rx * 7, tr.y + 0.8, tr.z + fz * 8 + rz * 7, 0.84);
  })()`);
  await sleep(900);
  await setRa(false);
  await hideOverlays(true, true);
  await shot("p14-wet-apron-sheen.jpg");
  await logState("wetApron");
  void trF;

  // Refreshed p10-wet-highway-mist canary
  await ev(`(() => {
    const t = window.__tts;
    window.__p14Job('taitung', 'hualien');
    t.setWeatherState('coastal_mist', true); t.setWetness(0.90); t.setTimeOfDay(8.6);
    t.setWiperMode('off'); t.setCamera('chase'); t.clearCamOverride();
    const e = t.world.graph.getEdge('e_ta11_yanliao_fengbin');
    t.teleportToEdge('e_ta11_yanliao_fengbin', 0.42, 1);
    t.debugSetSim({ speedKmh: 44, handbrake: false, fuel: 285, dmg: 0, fatigue: 0 });
    if (!t.state().truck.lightsOn) t.toggleLights();
    t.setRouteAdvisorMode('full'); t.setRouteAdvisorTab('gps');
  })()`);
  await sleep(1900);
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

  // Refreshed p13-shadows-contact-ao canary (CSM darkness/contact AO)
  await ev(`(() => {
    const t = window.__tts;
    t.setWeatherState('clear', true); t.setWetness(0); t.setTimeOfDay(15.6);
    t.clearCamOverride(); t.snapCamera();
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
  await sleep(1200);
  await ev(`(() => {
    const t = window.__tts; const tr = t.truck; const p = tr.tractorRoot.position;
    const yaw = tr.yaw;
    const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    t.setCamOverride(
      p.x + fx * 7.5 - rx * 8.6, p.y + 2.45, p.z + fz * 7.5 - rz * 8.6,
      p.x - fx * 1.6, p.y + 0.72, p.z - fz * 1.6, 0.82);
  })()`);
  await sleep(850);
  await setRa(false);
  await hideOverlays(true, true);
  await shot("p13-shadows-contact-ao.jpg");
  await logState("shadows");
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);

  // ---------------------------------------------------------------------
  // 6) WP14.3 career depth screens (HQ 7-day chart, specialties, owned trailers, Cargo Market)
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.seedShowcaseCareer(); t.setCompanyName('太平洋車隊 PACIFIC FLEET');
    t.setTimeOfDay(10.4); t.setWeatherState('clear', true); t.setWetness(0);
    window.__p14Job('hualien', 'taitung');
    t.teleportToDepot('hualien');
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    t.toggleCareer(true);
  })()`);
  await waitFor("!!document.getElementById('cmTabs')", 10000, "career modal");
  await ev(`document.querySelector('#cmTabs [data-tab="overview"]')?.click();`);
  await sleep(650);
  await hideOverlays(true);
  await shot("p14-career-hq-7day-chart.jpg", 180);
  await shot("p10-company-hq.jpg", 120);

  await ev(`document.querySelector('#cmTabs [data-tab="drivers"]')?.click();`);
  await sleep(550);
  await shot("p14-career-driver-specialties.jpg", 150);
  await shot("p10-fleet-drivers.jpg", 120);

  await ev(`document.querySelector('#cmTabs [data-tab="configurator"]')?.click();`);
  await waitFor("!!(window.__tts.getConfiguratorPreview() && window.__tts.getConfiguratorPreview().loaded)", 30000, "configurator preview");
  await sleep(1800);
  await shot("p14-configurator-studio.jpg", 200);
  await shot("p10-truck-configurator.jpg", 120);

  await ev(`document.querySelector('#cmTabs [data-tab="trucks"]')?.click();`);
  await sleep(550);
  await ev(`(() => {
    const body = document.getElementById('cmBody');
    const el = document.querySelector('[data-owned-trailer="container40"]');
    if (body && el) {
      const er = el.getBoundingClientRect(), br = body.getBoundingClientRect();
      body.scrollTop += er.top - br.top - 18;
    }
  })()`);
  await sleep(550);
  await hideOverlays(true);
  await shot("p14-career-owned-trailers.jpg", 150);

  // p10-garage-owned refreshed canary (owned 3-bay Hualien garage at dusk; enclosed interior/doors visible)
  await ev(`window.__tts.toggleCareer(false);`);
  await sleep(350);
  await ev(`(() => {
    const t = window.__tts;
    t.seedShowcaseCareer(); t.setCompanyName('太平洋車隊 PACIFIC FLEET');
    t.setWeatherState('clear', true); t.setWetness(0); t.setTimeOfDay(17.7);
    t.teleportToDepot('hualien');
    t.setCamera('chase');
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
    try { t.jobs.dismissDeliveryChoice(); } catch (e) {}
  })()`);
  await sleep(1400);
  await ev(`(() => {
    const t = window.__tts;
    const dep = t.world.depots.find(d => d.id === 'hualien');
    const tf = t.truck;
    tf.tractorRoot.setEnabled(false); tf.trailerRoot.setEnabled(false); tf.tireMasterMesh?.setEnabled(false); tf.rimMasterMesh?.setEnabled(false);
    const ox = dep.outward.x, oz = dep.outward.z, tx = dep.tangent.x, tz = dep.tangent.z;
    const glF = -42.5, glO = 5.5, baseY = dep.zoneCenter.y;
    const place = (f, o, ly) => [dep.zoneCenter.x + tx * f + ox * o, baseY + ly, dep.zoneCenter.z + tz * f + oz * o];
    const cp = place(-32.5, -21.5, 6.9);
    const tp = place(-42.5, 0.4, 2.9);
    t.setCamOverride(cp[0], cp[1], cp[2], tp[0], tp[1], tp[2], 0.94);
  })()`);
  await sleep(1000);
  await setRa(false);
  await hideOverlays(true);
  await shot("p10-garage-owned.jpg", 220);
  await ev(`(() => { const t = window.__tts; const tf = t.truck; tf.tractorRoot.setEnabled(true); tf.trailerRoot.setEnabled(true); tf.tireMasterMesh?.setEnabled(true); tf.rimMasterMesh?.setEnabled(true); t.clearCamOverride(); t.snapCamera(); })()`);

  // Cargo Market board (3 owned-trailer contracts)
  await ev(`(() => {
    const t = window.__tts;
    t.seedShowcaseCareer(); t.setCompanyName('太平洋車隊 PACIFIC FLEET');
    t.setWeatherState('clear', true); t.setWetness(0); t.setTimeOfDay(10.4);
    t.teleportToDepot('hualien');
    t.refreshMarket();
    t.toggleFreightMarket(true);
  })()`);
  await sleep(700);
  await ev(`document.querySelector('.fmTabBtn[data-mode="cargo"]')?.click();`);
  await sleep(450);
  await hideOverlays(true);
  await setRa(false);
  await shot("p14-career-cargo-market.jpg", 180);
  await ev(`window.__tts.toggleFreightMarket(false);`);

  // p10 cockpit canaries: night headlights/rain wipers + cab suspension grade
  await ev(`(() => {
    const t = window.__tts;
    t.seedShowcaseCareer(); t.setCompanyName('太平洋車隊 PACIFIC FLEET'); t.setPaused(false);
    window.__p14Job('hualien', 'taitung');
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

  await ev(`(() => {
    const t = window.__tts;
    t.seedShowcaseCareer(); t.setCompanyName('太平洋車隊 PACIFIC FLEET'); t.setPaused(false);
    window.__p14Job('hualien', 'taitung');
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

  // Refreshed p10-cab-suspension-grade canary (Phase 14 physics damping)
  await ev(`(() => {
    const t = window.__tts;
    window.__p14Job('yuli', 'taitung');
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
console.log(failures === 0 ? "capture-phase14 OK" : `capture-phase14 failures=${failures}`);
process.exit(failures ? 1 : 0);
