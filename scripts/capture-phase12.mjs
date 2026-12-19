// Phase 12 visual evidence capture (High preset, DPR 2x, real-GPU headless Chrome).
// Serves `dist/` strictly under `/subpath/tts/`, captures 8 fresh p12-* stills plus
// 4 refreshed p10-* canaries into docs/screenshots/, and tears Chrome down in `finally`.
// Usage: npx vite build --base ./ && timeout -k 10 300 node scripts/capture-phase12.mjs

import { spawn, spawnSync } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { extname, join, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4222);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9382);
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

const PROFILE_DIR = `/tmp/tts-p12-capture-${Date.now()}`;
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
  const hideOverlays = (hideRa = false) => ev(`(() => {
    if (!document.getElementById('p12CaptureStyle')) {
      const st = document.createElement('style');
      st.id = 'p12CaptureStyle';
      st.textContent = '#prompt{display:none!important} #warn{display:none!important} #dockHudMeter{display:none!important} #dockChoiceModal{display:none!important} #toast{opacity:0!important} #tutorialBanner{display:none!important}';
      document.head.appendChild(st);
    }
    const ra = document.getElementById('routeAdvisor');
    if (ra) ra.style.display = ${hideRa ? "'none'" : "''"};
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
    window.__p12Job = (fromId, toId) => {
      const t = window.__tts;
      const f = t.world.depots.find(d => d.id === fromId);
      const to = t.world.depots.find(d => d.id === toId);
      t.jobs.newJob(f, to);
      t.jobs.state.phase = "toDeliver";
      t.jobs.state.targetDepot = to;
      if (typeof t.recomputeActiveRoute === 'function') t.recomputeActiveRoute(true);
      return true;
    };
    window.__p12Stage = (cls, edgeId, dir, s, speed, usedKey) => {
      const t = window.__tts; const ts = t.world.trafficSystem; const g = t.world.graph;
      const v = ts.vehicles.find(x => x.vehicleClass === cls && !x[usedKey]);
      if (!v) return null;
      v[usedKey] = true;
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
      return { cls, x: v.pos.x, y: v.pos.y, z: v.pos.z, yaw: v.yaw };
    };
    return true;
  })()`);

  // ---------------------------------------------------------------------
  // 1) p12-yuli-motc-junction-grade — 4-way MOTC 3-lens signal, flat pad, arrows, 5 archetypes
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.seedShowcaseCareer();
    t.setTimeOfDay(10.4); t.setWeatherState('clear', true);
    window.__p12Job('hualien', 'taitung');
    t.teleportToJunction('n_yuli', 34, 'e_ta9_ruisui_yuli');
    t.setSignalPhase('n_yuli', 0);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    t.setPaused(false);
    const g = t.world.graph;
    window.__p12Stage('blue_truck', 'e_yuli_cross_w', -1, 27.5, 0.5, '__p12Used');
    window.__p12Stage('scooter', 'e_yuli_cross_w', -1, 29.0, 0.3, '__p12Used');
    window.__p12Stage('sedan', 'e_yuli_cross_w', -1, 35.0, 0.4, '__p12Used');
    window.__p12Stage('dump_truck', 'e_ta9_ruisui_yuli', 1, g.getEdge('e_ta9_ruisui_yuli').length - 32, 4.5, '__p12Used');
    window.__p12Stage('bus', 'e_ta9_ruisui_yuli', -1, g.getEdge('e_ta9_ruisui_yuli').length - 24, 5.0, '__p12Used');
    window.__p12Stage('scooter', 'e_yuli_cross_w', -1, 44.0, 0.2, '__p12Used');
    window.__p12Stage('sedan', 'e_ta9_ruisui_yuli', 1, g.getEdge('e_ta9_ruisui_yuli').length - 46, 4.0, '__p12Used');
  })()`);
  await sleep(1300);
  await setTruckVisible(false);
  // Frame junction crosswalk, 左轉彎專用 pocket + arrows, and the full horizontal MOTC signal head.
  await ev(`(() => {
    const t = window.__tts;
    const node = t.world.graph.getNode('n_yuli');
    const e = t.world.graph.getEdge('e_ta9_yuli_chishang');
    const cs = t.world.graph.sampleEdgeAtS(e, 29.5);
    const travelYaw = cs.yaw + Math.PI;
    const rgtX = Math.cos(travelYaw), rgtZ = -Math.sin(travelYaw);
    t.setCamOverride(
      cs.x + rgtX * 1.6, cs.y + 6.0, cs.z + rgtZ * 1.6,
      node.position.x - 10.0, node.position.y + 3.0, node.position.z + 5.0,
      1.06,
    );
  })()`);
  await sleep(1000);
  await setRa(false);
  await hideOverlays(true);
  await shot("p12-yuli-motc-junction-grade.jpg");
  console.log("yuli", JSON.stringify(await ev(`(() => { const s = window.__tts.state(); return { draws: s.drawCalls, mats: s.materials, legacy: s.phase12.legacyShedCount, white: s.phase12.debugWhiteBoxCount, pad: s.phase12.junctionPadYStdDev, signal: s.phase12.signalGeometry }; })()`)));
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera(); window.__tts.setSignalPhase('n_yuli', null);`);
  await setTruckVisible(true);

  // ---------------------------------------------------------------------
  // 2) p12-ai-coach-parked-scooters — gas-station skirt/fillets, riderless scooters & two-tone bus
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(10.2); t.setWeatherState('clear', true);
    t.setCamera('chase'); t.clearCamOverride();
    t.teleportToService('fuel-roadside');
    t.debugSetSim({ speedKmh: 0, fuel: 190, handbrake: true, fatigue: 0, dmg: 0 });
    const sp = t.state().servicePoints.find(x => x.id === 'fuel-roadside');
    const rq = t.world.graph.queryNearestRoad(sp.x, sp.z, 160);
    if (rq) {
      const e = rq.edge;
      t.world.trafficSystem.vehicles.forEach(v => { if (v.vehicleClass === 'bus') v.__p12Used = false; });
      // Place a two-tone coach on the highway lane closest to the station forecourt.
      window.__p12Stage('bus', e.id, 1, Math.max(10, Math.min(e.length - 10, rq.s)), 0, '__p12Used');
      window.__p12BusEdge = e.id;
    }
    const fx = Math.sin(sp.yaw), fz = Math.cos(sp.yaw);
    const rx = Math.cos(sp.yaw), rz = -Math.sin(sp.yaw);
    t.setCamOverride(
      sp.x + fx * 6 - rx * 32, sp.y + 9.5, sp.z + fz * 6 - rz * 32,
      sp.x + fx * 1.5 + rx * 0.5, sp.y + 1.3, sp.z + fz * 1.5 + rz * 0.5,
      0.82,
    );
  })()`);
  await sleep(900);
  await setTruckVisible(false);
  await setRa(false);
  await hideOverlays(true);
  await shot("p12-ai-coach-parked-scooters.jpg");
  console.log("fuel", JSON.stringify(await ev(`(() => { const s = window.__tts.state(); const b = s.traffic.byClass; return { draws: s.drawCalls, mats: s.materials, skirts: s.phase12.fuelPadSkirts, fillets: s.phase12.fuelEntryFillets, wire: s.phase11.chunk.fuelWireClearance.intersections, bus: b.bus, scooter: b.scooter }; })()`)));
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
  await setTruckVisible(true);

  // ---------------------------------------------------------------------
  // 3) p12-hualien-garage-gable-clean — closed port gables + 3-bay garage (no legacy shed/white blocks)
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.seedShowcaseCareer();
    t.setCompanyName('太平洋車隊 PACIFIC FLEET');
    const p = t.state().profile;
    p.money = 3486500;
    t.teleportToDepot('hualien');
    t.setTimeOfDay(11.4); t.setWeatherState('clear', true);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    try { t.jobs.dismissDeliveryChoice(); } catch (e) {}
    t.setPaused(false);
    const tr = t.truck; tr.tractorRoot.setEnabled(false); tr.trailerRoot.setEnabled(false); tr.tireMasterMesh?.setEnabled(false); tr.rimMasterMesh?.setEnabled(false);
  })()`);
  await sleep(1100);
  await ev(`(() => {
    const t = window.__tts;
    const dep = t.world.depots.find(d => d.id === 'hualien');
    const fx = dep.tangent.x, fz = dep.tangent.z, ox = dep.outward.x, oz = dep.outward.z;
    const place = (f, o, ly = 0) => [dep.zoneCenter.x + fx * f + ox * o, dep.zoneCenter.y + ly, dep.zoneCenter.z + fz * f + oz * o];
    // Daylight port yard view: Hualien Port CFS warehouse (closed gables) + 1:1 3-bay drive-through garage (no floating blocks).
    const cp = place(-6, -26, 9.5);
    const tp = place(-30, 6, 3.0);
    t.setCamOverride(cp[0], cp[1], cp[2], tp[0], tp[1], tp[2], 0.92);
  })()`);
  await sleep(1000);
  await setRa(false);
  await hideOverlays(true);
  await shot("p12-hualien-garage-gable-clean.jpg");
  console.log("garage", JSON.stringify(await ev(`(() => { const s = window.__tts.state(); return { draws: s.drawCalls, mats: s.materials, legacy: s.phase12.legacyShedCount, white: s.phase12.debugWhiteBoxCount, gables: s.phase12.gablesClosed, gar: s.phase12.garages.find(g => g.depotId === 'hualien') }; })()`)));
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);

  // ---------------------------------------------------------------------
  // 4) p12-tractor-cargo-bevel-closeup — sunlit 3/4 close-up of chamfered hero + wind blade flatbed
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(10.6); t.setWeatherState('clear', true);
    t.teleportToDepot('chenggong');
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    try { t.jobs.dismissDeliveryChoice(); } catch (e) {}
    const tr = t.truck;
    tr.tractorRoot.setEnabled(true); tr.trailerRoot.setEnabled(true);
    tr.tireMasterMesh?.setEnabled(true); tr.rimMasterMesh?.setEnabled(true);
    tr.setTruckModelVisuals('pacific_king_620');
    tr.setCabAccessories(['roof_lightbar','front_bullbar','sun_visor','roof_deflector','led_aux_bar','twin_exhaust']);
    tr.setTrailerVariant('flatbed');
    tr.setContractCargo('flatbed', '風力發電機葉片', 'Wind Turbine Blade', ['oversize']);
    t.setCabSuspension(1.0);
    t.setPaused(false);
  })()`);
  await sleep(1100);
  await ev(`(() => {
    const t = window.__tts; const tr = t.truck; const p = tr.tractorRoot.position;
    const yaw = tr.tractorRoot.rotation.y || tr.tractorRoot.rotationQuaternion?.toEulerAngles?.().y || 0;
    const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const cam = (fOff, rOff, yOff, tF, tR, tY, fov) => t.setCamOverride(
      p.x + fx * fOff + rx * rOff, p.y + yOff, p.z + fz * fOff + rz * rOff,
      p.x + fx * tF + rx * tR, p.y + tY, p.z + fz * tF + rz * tR, fov,
    );
    cam(8.5, -9.5, 3.2, -2.5, 0.0, 1.5, 0.84);
  })()`);
  await sleep(900);
  await hideOverlays(true);
  await shot("p12-tractor-cargo-bevel-closeup.jpg");
  console.log("craft", JSON.stringify(await ev(`(() => { const s = window.__tts.state(); const c = s.craft; return { draws: s.drawCalls, mats: s.materials, cabTris: c.cabTriangles, rimTris: c.rimTriangles, sharp: c.sharpAccessoryBoxCount + c.sharpModelBoxCount, cargo: c.activeFlatbedCargo, accessories: c.chamferedAccessoryNames.length }; })()`)));
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);

  // ---------------------------------------------------------------------
  // 5) p12-gps-forward-reroute — southbound legal lane → northbound 花蓮港, forward A* via 台11甲
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.setPaused(false);
    t.setTimeOfDay(10.6); t.setWeatherState('clear', true);
    t.setCamera('chase'); t.clearCamOverride();
    window.__p12Job('taitung', 'hualien');
    t.teleportToEdge('e_ta11_yanliao_fengbin', 0.42, 1);
    t.setRouteAdvisorMode('full'); t.setRouteAdvisorTab('gps');
    t.debugSetSim({ speedKmh: 42, handbrake: false, fatigue: 0, dmg: 0 });
  })()`);
  await sleep(1900);
  await hideOverlays(false);
  await shot("p12-gps-forward-reroute.jpg", 120);
  console.log("gpsFwd", JSON.stringify(await ev(`(() => { const s = window.__tts.state(); return { draws: s.drawCalls, mats: s.materials, uTurn: s.route?.uTurnVisible, next: s.route?.nextTurn, gps: document.getElementById('gpsTurnText')?.textContent ?? '', reroutes: s.route?.rerouteCount, remainM: s.route?.remainingM, dLane: s.route?.dLane, dRoute: s.route?.dRoute }; })()`)));

  // ---------------------------------------------------------------------
  // 6) p12-gps-wrongway-uturn — deliberate oncoming-lane pose still fires 請迴轉 quickly
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    window.__p12Job('hualien', 'taitung');
    t.teleportToEdge('e_ta11_yanliao_fengbin', 0.42, 1);
    const tr = t.truck; tr.setPose(tr.x, tr.z, tr.yaw + Math.PI, true);
    t.debugSetSim({ speedKmh: 42, handbrake: false, fatigue: 0, dmg: 0 });
  })()`);
  await sleep(900);
  await hideOverlays(false);
  await shot("p12-gps-wrongway-uturn.jpg", 120);
  console.log("gpsWrong", JSON.stringify(await ev(`(() => { const s = window.__tts.state(); return { draws: s.drawCalls, mats: s.materials, uTurn: s.route?.uTurnVisible, branch: s.route?.directedBranch, dLane: s.route?.dLane, wrongSec: s.route?.wrongWaySec, gps: document.getElementById('gpsTurnText')?.textContent ?? '' }; })()`)));

  // ---------------------------------------------------------------------
  // 7) p12-job-board-thumbnails-scroll — 3D cargo thumbnails, clean rows, route splines
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.setPaused(false);
    t.seedShowcaseCareer();
    t.setCompanyName('太平洋車隊 PACIFIC FLEET');
    t.setTimeOfDay(10.5); t.setWeatherState('clear', true);
    t.teleportToDepot('hualien');
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    t.toggleFreightMarket(true);
  })()`);
  await sleep(700);
  await ev(`(() => {
    const rows = [...document.querySelectorAll('#fmTbody tr[data-contract-id]')];
    const multi = rows.find(r => r.querySelectorAll('.fmStopChip').length >= 3) || rows[0];
    multi?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  })()`);
  await sleep(700);
  await setRa(false);
  await hideOverlays(true);
  await shot("p12-job-board-thumbnails-scroll.jpg", 240);
  console.log("job", JSON.stringify(await ev(`(() => {
    const box = document.getElementById('fmTableWrap'); const br = box.getBoundingClientRect();
    let clippedVisible = 0;
    for (const el of box.querySelectorAll('tr[data-contract-id],tr[data-teaser-id]')) {
      if (el.getAttribute('data-clip-hidden') === '1') continue;
      const r = el.getBoundingClientRect();
      if (r.bottom <= br.top + 0.5 || r.top >= br.bottom - 0.5) continue;
      if (r.top < br.top - 1 || r.bottom > br.bottom + 1) clippedVisible++;
    }
    return { clippedVisible, scrollTop: box.scrollTop, icons: document.querySelectorAll('.fmTrailerIcon svg image').length, labels: document.querySelectorAll('#fmRouteSvg g[data-route-clear]').length };
  })()`)));
  await ev(`window.__tts.toggleFreightMarket(false)`);
  await sleep(300);

  // ---------------------------------------------------------------------
  // 8) p12-company-hq-fleet-math — coherent Lv.6 mid-career header, 3 garages = 9 slots, 4/4 active ≤ 4 trucks
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.seedShowcaseCareer();
    t.setCompanyName('太平洋車隊 PACIFIC FLEET');
    const p = t.state().profile;
    p.money = 3486500;
    t.setPaused(false);
    t.toggleCareer(true);
    document.querySelector('#cmTabs [data-tab="overview"]')?.click();
  })()`);
  await sleep(700);
  await shot("p12-company-hq-fleet-math.jpg", 240);
  console.log("hq", JSON.stringify(await ev(`(() => { const t = window.__tts; const p = t.state().profile; const p6 = p.phase6; return { summary: document.getElementById('cmSummaryText')?.textContent ?? '', garages: p6.ownedGarages.length, slots: Object.values(p6.garageSlots ?? {}).reduce((a, b) => a + b, 0), trucks: p6.trucksOwned.length, hired: p6.hiredDrivers.length, active: p6.hiredDrivers.filter(d => d.active !== false && d.garageId && d.truckModel).length }; })()`)));
  await ev(`window.__tts.toggleCareer(false)`);
  await sleep(300);

  // ---------------------------------------------------------------------
  // 9) Refreshed canary: p10-cockpit-rain-wipers (natural forward leg, no false U-turn)
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.seedShowcaseCareer();
    t.setCompanyName('太平洋車隊 PACIFIC FLEET');
    t.setPaused(false);
    window.__p12Job('hualien', 'taitung');
    t.setWeatherState('pacific_downpour', true);
    t.setTimeOfDay(14.5);
    const e = t.world.graph.getEdge('e_ta11_hualien_yanliao');
    t.teleportToEdge('e_ta11_hualien_yanliao', 0.58, 1);
    t.setCamera('cab'); t.resetLook(); t.toggleCabHud(false);
    t.setWiperMode('fast');
    t.debugSetSim({ speedKmh: 52, fuel: 290, dmg: 0, cargoDmg: 0, handbrake: false, fatigue: 0 });
    if (!t.state().truck.lightsOn) t.toggleLights();
    t.setRouteAdvisorMode('full'); t.setRouteAdvisorTab('gps');
  })()`);
  await sleep(1700);
  await setRa(false);
  await hideOverlays(true);
  for (let i = 0; i < 40; i++) {
    const ang = await ev(`window.__tts.truck.wiperLeftPivot.rotation.z`);
    if (ang > 0.52 && ang < 0.94) break;
    await sleep(35);
  }
  await shot("p10-cockpit-rain-wipers.jpg", 20);
  console.log("rainWipers", JSON.stringify(await ev(`(() => { const s = window.__tts.state(); return { uTurn: s.route?.uTurnVisible, next: s.route?.nextTurn, gps: document.getElementById('gpsTurnText')?.textContent ?? '', wiper: s.wiperMode, rain: s.weather.rainIntensity }; })()`)));
  await setRa(true);

  // ---------------------------------------------------------------------
  // 10) Refreshed canary: p10-cab-suspension-grade (natural southbound forward leg)
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    window.__p12Job('yuli', 'taitung');
    t.setWeatherState('clear', true);
    t.setTimeOfDay(10.5);
    t.setWiperMode('off');
    t.setCabSuspension(1.25);
    t.setCamera('chase');
    t.clearCamOverride();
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
    t.setCamOverride(tr.x + fx * 13.5 - rx * 8.0, tr.y + 4.0, tr.z + fz * 13.5 - rz * 8.0, tr.x + fx * 2.2, tr.y + 2.2, tr.z + fz * 2.2, 0.86);
  })()`);
  await sleep(500);
  await ev(`window.__tts.debugSetSim({ speedKmh: 24, handbrake: false })`);
  await hideOverlays(false);
  await sleep(320);
  await shot("p10-cab-suspension-grade.jpg", 180);
  console.log("cabGrade", JSON.stringify(await ev(`(() => { const s = window.__tts.state(); return { uTurn: s.route?.uTurnVisible, next: s.route?.nextTurn, gps: document.getElementById('gpsTurnText')?.textContent ?? '' }; })()`)));
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera(); window.__tts.setCargoMassTonnes(null); window.__tts.setTrailerVariant('reefer'); window.__tts.setCabSuspension(1.0);`);

  // ---------------------------------------------------------------------
  // 11) Refreshed canary: p10-wet-highway-mist — southbound lane → northbound 花蓮港 proves forward reroute
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    window.__p12Job('taitung', 'hualien');
    t.setWeatherState('coastal_mist', true);
    t.setWetness(0.90);
    t.setTimeOfDay(8.6);
    t.setCamera('chase');
    t.clearCamOverride();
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
    t.setCamOverride(tr.x - fx * 21 - rx * 3.4, tr.y + 8.0, tr.z - fz * 21 - rz * 3.4, tr.x + fx * 38 - rx * 3.2, tr.y + 3.2, tr.z + fz * 38 - rz * 3.2, 0.82);
  })()`);
  await sleep(750);
  await hideOverlays(false);
  await shot("p10-wet-highway-mist.jpg", 260);
  console.log("wetMist", JSON.stringify(await ev(`(() => { const s = window.__tts.state(); return { uTurn: s.route?.uTurnVisible, next: s.route?.nextTurn, gps: document.getElementById('gpsTurnText')?.textContent ?? '', reroutes: s.route?.rerouteCount, remainM: s.route?.remainingM }; })()`)));
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera(); window.__tts.setWetness(0); window.__tts.setWeatherState('clear', true);`);

  // ---------------------------------------------------------------------
  // 12) Refreshed canary: p10-garage-owned — canonical 1:1 3-bay Hualien garage at dusk
  // ---------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts;
    t.seedShowcaseCareer();
    t.setCompanyName('太平洋車隊 PACIFIC FLEET');
    t.setWeatherState('clear', true);
    t.setWetness(0);
    t.setTimeOfDay(17.7);
    t.teleportToDepot('hualien');
    t.setCamera('chase');
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
    try { t.jobs.dismissDeliveryChoice(); } catch (e) {}
    t.setPaused(false);
    const tr = t.truck; tr.tractorRoot.setEnabled(false); tr.trailerRoot.setEnabled(false); tr.tireMasterMesh?.setEnabled(false); tr.rimMasterMesh?.setEnabled(false);
  })()`);
  await sleep(1200);
  await ev(`(() => {
    const t = window.__tts;
    const dep = t.world.depots.find(d => d.id === 'hualien');
    const fx = dep.tangent.x, fz = dep.tangent.z, ox = dep.outward.x, oz = dep.outward.z;
    const place = (f, o, ly = 0) => [dep.zoneCenter.x + fx * f + ox * o, dep.zoneCenter.y + ly, dep.zoneCenter.z + fz * f + oz * o];
    const cp = place(-32.5, -21.5, 6.9);
    const tp = place(-42.5, 0.4, 2.9);
    t.setCamOverride(cp[0], cp[1], cp[2], tp[0], tp[1], tp[2], 0.94);
  })()`);
  await sleep(1000);
  await setRa(false);
  await hideOverlays(true);
  await shot("p10-garage-owned.jpg", 260);
  console.log("garageCanary", JSON.stringify(await ev(`(() => { const s = window.__tts.state(); return { draws: s.drawCalls, mats: s.materials, garage: s.phase12.garages.find(g => g.depotId === 'hualien') }; })()`)));

  if (pageErrors.length) { console.log("pageErrors:", pageErrors.slice(0, 6)); failures++; }
  if (http404s.length) { console.log("http404s:", http404s.slice(0, 6)); failures++; }
} catch (e) { console.error("fatal", e); failures++; } finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGKILL"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { spawnSync("pkill", ["-9", "-f", PROFILE_DIR]); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
process.exit(failures ? 1 : 0);
