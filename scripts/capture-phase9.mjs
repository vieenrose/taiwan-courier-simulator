// Phase 9 visual evidence capture (High preset, High DPR, real-GPU headless Chrome).
// Serves `dist/` (built via `vite build --base ./`) strictly under `/subpath/tts/`
// and captures all 9 p9-*.jpg stills into docs/screenshots/.
// Usage: npx vite build --base ./ && node scripts/capture-phase9.mjs

import { spawn, spawnSync } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { extname, join, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4191);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9353);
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

const PROFILE_DIR = `/tmp/tts-p9-capture-${Date.now()}`;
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
      const u = m.params.requestId;
      if (u) http404s.push(`failed ${u} ${m.params.errorText ?? ""}`);
    }
  });
  await S("Page.enable", {});
  await S("Runtime.enable", {});
  await S("Log.enable", {});
  await S("Network.enable", {});
  // Crisp High DPR (2x) stills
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
      await sleep(300);
    }
  }
  async function shot(name) {
    await sleep(320);
    const r = await S("Page.captureScreenshot", { format: "jpeg", quality: 90 });
    writeFileSync(join(SHOTS, name), Buffer.from(r.data, "base64"));
    console.log("screenshot:", name);
  }
  const hideOverlays = () => ev(`(() => {
    if (!document.getElementById('p9CaptureStyle')) {
      const st = document.createElement('style');
      st.id = 'p9CaptureStyle';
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
  const setRa = (visible) => ev(`(() => {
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

  // 1) Yuli town — narrow 4.5–5.5 m 透天厝 rows, glowing signs, scooters, MOTC crosswalk, cantilevered signal
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(10.5);
    t.setRainIntensity(0);
    const e = t.world.graph.getEdge('e_ta9_yuli_chishang');
    const town = t.world.map.towns.find(x => x.id === 'town_yuli');
    t.teleportToEdge('e_ta9_yuli_chishang', Math.max(0.05, (town.edgeS - 44) / e.length), 1);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
  })()`);
  await sleep(1500);
  await setTruckVisible(false);
  await ev(`(() => {
    const t = window.__tts;
    const e = t.world.graph.getEdge('e_ta9_yuli_chishang');
    const town = t.world.map.towns.find(x => x.id === 'town_yuli');
    const s = t.world.graph.sampleEdgeAtS(e, Math.max(20, town.edgeS - 36));
    const look = t.world.graph.sampleEdgeAtS(e, town.edgeS + 12);
    const fx = s.tx, fz = s.tz, rx = s.rx, rz = s.rz;
    t.setCamOverride(
      s.x + fx * 2 + rx * 1.1, s.y + 3.55, s.z + fz * 2 + rz * 1.1,
      look.x - rx * 0.5, look.y + 2.6, look.z - rz * 0.5,
      0.82,
    );
  })()`);
  await sleep(1200);
  await setRa(false);
  await hideOverlays();
  await shot("p9-town-yuli.jpg");
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
  await setTruckVisible(true);
  await setRa(true);
  await sleep(250);

  // 2) Guangfu town — rural town streetscape, zero roadless farmland boxes
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(10.5);
    t.setCamera('chase');
    t.clearCamOverride();
    const e = t.world.graph.getEdge('e_ta9_guangfu_ruisui');
    const town = t.world.map.towns.find(x => x.id === 'town_guangfu');
    t.teleportToEdge('e_ta9_guangfu_ruisui', Math.max(0.05, (town.edgeS - 14) / e.length), 1);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
  })()`);
  await sleep(1500);
  await setTruckVisible(false);
  await ev(`(() => {
    const t = window.__tts;
    const e = t.world.graph.getEdge('e_ta9_guangfu_ruisui');
    const town = t.world.map.towns.find(x => x.id === 'town_guangfu');
    const s = t.world.graph.sampleEdgeAtS(e, town.edgeS - 12);
    const look = t.world.graph.sampleEdgeAtS(e, town.edgeS + 26);
    t.setCamOverride(
      s.x + s.rx * 1.2, s.y + 3.4, s.z + s.rz * 1.2,
      look.x + look.rx * 0.6, look.y + 2.4, look.z + look.rz * 0.6,
      0.82,
    );
  })()`);
  await sleep(1200);
  await setRa(false);
  await hideOverlays();
  await shot("p9-town-guangfu.jpg");
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
  await setTruckVisible(true);
  await setRa(true);

  // 3) Roadside cab-view Night Market at 20:30 (frontage stalls, 夜市 arch, light pools, scooters)
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(20.5);
    t.setCamera('chase');
    const nm = t.world.poiSystem.nightMarkets.find(n => n.id === 'nm_hualien');
    const e = t.world.graph.getEdge('e_ta11_hualien_yanliao');
    const ox = nm.pad.outX, oz = nm.pad.outZ;
    const tx = nm.pad.tanX, tz = nm.pad.tanZ;
    t.teleportToPoi('nightMarket', 'nm_hualien');
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
    const s = t.world.graph.sampleEdgeAtS(e, 220 - 39);
    t.setCamOverride(
      s.x - ox * 1.4, s.y + 3.0, s.z - oz * 1.4,
      nm.x + tx * 7 - ox * 1.0, nm.y + 2.25, nm.z + tz * 7 - oz * 1.0,
      0.92,
    );
  })()`);
  await sleep(1500);
  await setRa(false);
  await hideOverlays();
  await shot("p9-night-market.jpg");
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera(); window.__tts.setTimeOfDay(10.5);`);
  await setRa(true);
  await sleep(300);

  // 4) Chishang rice paddies framed by Central + Coastal Rift Valley mountain walls
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(10.5);
    t.setRainIntensity(0);
    t.setCamera('chase');
    t.clearCamOverride();
    t.teleportToEdge('e_ta9_yuli_chishang', 0.85, 1);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
  })()`);
  await sleep(1700);
  await setTruckVisible(false);
  await ev(`(() => {
    const t = window.__tts;
    const f = t.world.terrainField;
    const cx = -1945, cz = -1870;
    const cy = f.getTerrainHeight(cx, cz) + 64;
    const lx = -2025, lz = -2490;
    const ly = f.getTerrainHeight(lx, lz) + 16;
    t.setCamOverride(cx, cy, cz, lx, ly, lz, 1.10);
  })()`);
  await sleep(1500);
  await setRa(false);
  await hideOverlays();
  await shot("p9-chishang-paddies.jpg");
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
  await setTruckVisible(true);
  await setRa(true);

  // 5) East Taiwan coastal slate cliffs (tri-planar rock >38°, cliff cut, coastal scrub/palms)
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(10.5);
    t.setRainIntensity(0);
    t.setCamera('chase');
    t.clearCamOverride();
    const e = t.world.graph.getEdge('e_ta11a_east_descent');
    t.teleportToEdge('e_ta11a_east_descent', 1688 / e.length, 1);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
  })()`);
  await sleep(1700);
  await setTruckVisible(false);
  await ev(`(() => {
    const t = window.__tts;
    const e = t.world.graph.getEdge('e_ta11a_east_descent');
    const s0 = t.world.graph.sampleEdgeAtS(e, 1660);
    const s1 = t.world.graph.sampleEdgeAtS(e, 1768);
    const f = t.world.terrainField;
    const clx = s1.x + s1.lx * 26, clz = s1.z + s1.lz * 26;
    const cly = f.getTerrainHeight(clx, clz) + 8;
    t.setCamOverride(
      s0.x + s0.rx * 2.4, s0.y + 3.2, s0.z + s0.rz * 2.4,
      clx - s1.tx * 12, cly, clz - s1.tz * 12,
      0.84,
    );
  })()`);
  await sleep(1500);
  await setRa(false);
  await hideOverlays();
  await shot("p9-coastal-cliffs.jpg");
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
  await setTruckVisible(true);
  await setRa(true);

  // 6) Speed camera gantry + 警52 + terrain stitch + clean HUD (no stale DOCKING)
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(10);
    t.setRainIntensity(0);
    const e = t.world.graph.getEdge('e_ta11_yanliao_fengbin');
    t.teleportToEdge('e_ta11_yanliao_fengbin', 540 / e.length, 1);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
  })()`);
  await sleep(1300);
  await ev(`(() => {
    const t = window.__tts;
    const w = t.world;
    const e = w.graph.getEdge('e_ta11_yanliao_fengbin');
    const cam = w.speedCameras.find(c => c.id === 'hwy-0');
    const a = w.graph.sampleEdgeAtS(e, 628);
    for (const m of w.scene.meshes) {
      if (/^(aiBody_|aiTrim_|aiBrakeLightMaster|aiTurnSignalMaster|contactShadow_trafficBlobs)/.test(m.name)) {
        m.metadata = { ...(m.metadata ?? {}), p9WasEnabled: m.isEnabled() };
        m.setEnabled(false);
      }
    }
    t.setCamOverride(
      a.x + a.rx * 4.4, a.y + 3.0, a.z + a.rz * 4.4,
      cam.x + a.rx * 9.5, cam.y + 2.8, cam.z + a.rz * 9.5,
      0.52,
    );
  })()`);
  await sleep(900);
  await hideOverlays();
  await shot("p9-speed-camera.jpg");
  await ev(`(() => {
    const t = window.__tts;
    for (const m of t.world.scene.meshes) {
      if (m.metadata && typeof m.metadata.p9WasEnabled === 'boolean') {
        m.setEnabled(m.metadata.p9WasEnabled);
        delete m.metadata.p9WasEnabled;
      }
    }
    t.clearCamOverride();
    t.snapCamera();
  })()`);
  await sleep(300);

  // 7) Gas station clean canopy / forecourt / terrain road-bed transition
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(10);
    t.setAutopilot(false);
    t.teleportToService('fuel-roadside');
    t.debugSetSim({ speedKmh: 0, fuel: 180, money: 5000, handbrake: true, fatigue: 0, dmg: 0 });
    const sp = t.state().servicePoints.find(x => x.id === 'fuel-roadside');
    const fx = Math.sin(sp.yaw), fz = Math.cos(sp.yaw);
    const rx = Math.cos(sp.yaw), rz = -Math.sin(sp.yaw);
    t.setCamOverride(
      sp.x + fx * 21 - rx * 25, sp.y + 11.8, sp.z + fz * 21 - rz * 25,
      sp.x + fx * 3.0 + rx * 3.2, sp.y + 2.4, sp.z + fz * 3.0 + rz * 3.2,
      0.80,
    );
  })()`);
  await sleep(1200);
  await setRa(false);
  await hideOverlays();
  await shot("p9-gas-station.jpg");
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
  await setRa(true);
  await sleep(300);

  // 8) Fengbin depot (4-bay cross-dock + driveway tapers + terrain)
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(10);
    t.setCamera('chase');
    t.clearCamOverride();
    t.teleportToDepot('fengbin');
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
    try { t.jobs.dismissDeliveryChoice(); } catch (e) {}
  })()`);
  await sleep(1400);
  await ev(`(() => {
    const t = window.__tts;
    try { t.jobs.dismissDeliveryChoice(); } catch (e) {}
    document.getElementById('dockChoiceModal')?.style.setProperty('display', 'none');
    document.getElementById('dockHudMeter')?.style.setProperty('display', 'none');
    const d = t.world.depots.find(x => x.id === 'fengbin');
    const fx = d.tangent.x, fz = d.tangent.z;
    const ox = d.outward.x, oz = d.outward.z;
    const place = (f, o, y) => [d.zoneCenter.x + fx * f + ox * o, d.zoneCenter.y + y, d.zoneCenter.z + fz * f + oz * o];
    const cp = place(20, -35, 11.0);
    const tp = place(4, 8, 2.5);
    t.setCamOverride(cp[0], cp[1], cp[2], tp[0], tp[1], tp[2], 0.90);
  })()`);
  await sleep(950);
  await setRa(false);
  await hideOverlays();
  await shot("p9-depot-fengbin.jpg");
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
  await setRa(true);
  await sleep(300);

  // 9) High DPR cockpit driving through new Yuli town streetscape
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(10.5);
    t.setRainIntensity(0);
    const e = t.world.graph.getEdge('e_ta9_yuli_chishang');
    const town = t.world.map.towns.find(x => x.id === 'town_yuli');
    t.teleportToEdge('e_ta9_yuli_chishang', (town.edgeS - 18) / e.length, 1);
    t.setTrailerVariant('reefer');
    t.setCamera('cab');
    t.resetLook();
    t.setHudMirrors('off');
    t.debugSetSim({ speedKmh: 24, fuel: 285, dmg: 0, cargoDmg: 0, handbrake: false });
    if (!t.state().truck.lightsOn) t.toggleLights();
  })()`);
  await sleep(900);
  await hideOverlays();
  await shot("p9-cockpit-town.jpg");

  if (pageErrors.length) { console.log("pageErrors:", pageErrors.slice(0, 6)); failures++; }
  if (http404s.length) { console.log("http404s:", http404s.slice(0, 6)); failures++; }
} catch (e) { console.error("fatal", e); failures++; } finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGKILL"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { spawnSync("pkill", ["-9", "-f", PROFILE_DIR]); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
console.log(failures === 0 ? "capture-phase9 OK" : `capture-phase9 failures=${failures}`);
process.exit(failures ? 1 : 0);
