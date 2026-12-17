// Phase 8 visual evidence capture (High preset, real-GPU headless Chrome).
// Serves `dist/` (built via `vite build --base ./`) strictly under `/subpath/tts/`
// and captures all 14 p8-*.jpg stills into docs/screenshots/.
// Usage: npx vite build --base ./ && node scripts/capture-phase8.mjs

import { spawn, spawnSync } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { extname, join, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4190);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9352);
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

const PROFILE_DIR = `/tmp/tts-p8-capture-${Date.now()}`;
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
      await sleep(300);
    }
  }
  async function shot(name) {
    await sleep(250);
    const r = await S("Page.captureScreenshot", { format: "jpeg", quality: 88 });
    writeFileSync(join(SHOTS, name), Buffer.from(r.data, "base64"));
    console.log("screenshot:", name);
  }
  const hideOverlays = () => ev(`(() => {
    if (!document.getElementById('p8CaptureStyle')) {
      const st = document.createElement('style');
      st.id = 'p8CaptureStyle';
      st.textContent = '#prompt{display:none!important} #dockHudMeter{display:none!important} #toast{opacity:0!important}';
      document.head.appendChild(st);
    }
    document.getElementById('toast')?.style.setProperty('opacity', '0');
    document.getElementById('tutorialBanner')?.style.setProperty('display', 'none');
    document.getElementById('dockChoiceModal')?.style.setProperty('display', 'none');
    document.getElementById('dockHudMeter')?.style.setProperty('display', 'none');
    document.getElementById('prompt')?.style.setProperty('display', 'none');
  })()`);
  const setRa = (visible) => ev(`(() => {
    const ra = document.getElementById('routeAdvisor');
    if (ra) ra.style.display = ${visible ? "''" : "'none'"};
  })()`);

  // 1) Career Launchpad (fresh boot, orbiting truck; fixed paint label/home wrap/no chevrons/ring/grates)
  await S("Page.navigate", { url: BASE + "?quality=high" });
  await waitFor("!!(window.__tts && window.__tts.state() && !window.__tts.state().started)", 120000, "launchpad boot");
  await waitFor("window.__tts.state().drawCalls > 120", 25000, "launchpad render").catch(() => undefined);
  await sleep(2800);
  await ev(`document.getElementById('toast')?.style.setProperty('opacity', '0')`);
  await shot("p8-launchpad.jpg");

  // Enter game
  await ev(`document.querySelector('#startBtn')?.click()`);
  await waitFor("window.__tts.state().started", 30000, "started");
  await sleep(900);

  // 2) Tabbed Settings (Graphics live render scale / mirror / shadow / traffic controls + clean toggle CSS)
  await ev(`(() => {
    const t = window.__tts;
    t.setAutopilot(false);
    t.setTimeOfDay(10);
    t.teleportToEdge('e_ta11_hualien_yanliao', 0.28, 1);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
    document.getElementById('toast')?.style.setProperty('opacity', '0');
  })()`);
  await sleep(1200);
  await ev(`window.__tts.setPaused(true);`);
  await sleep(450);
  await ev(`(() => {
    document.querySelector('.pauseTabBtn[data-ptab="graphics"]')?.click();
    document.getElementById('toast')?.style.setProperty('opacity', '0');
    document.getElementById('tutorialBanner')?.style.setProperty('display', 'none');
  })()`);
  await sleep(500);
  await shot("p8-settings-tabs.jpg");
  await ev(`window.__tts.setPaused(false)`);
  await sleep(350);

  // 2b) Tutorial & 90° dock bay telemetry still (clean 90° reverse alignment + 已抵達 / ETA 停靠 HUD + onboarding banner)
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(10);
    t.setAutopilot(false);
    t.teleportToDepot(t.state().job.from);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
  })()`);
  await waitFor("window.__tts.state().job.phase === 'toDeliver'", 12000, "tutorial bay loading");
  await ev(`(() => {
    const t = window.__tts;
    const toId = t.state().job.to;
    t.teleportToDepot(toId);
    t.debugSetSim({ speedKmh: 0, handbrake: true });
    t.chooseDockingTier('skilled_reverse');
    t.alignRigToActiveBay(0);
    const d = t.world.depots.find(x => x.id === toId);
    const fx = d.tangent.x, fz = d.tangent.z;
    const ox = d.outward.x, oz = d.outward.z;
    t.setCamOverride(
      d.zoneCenter.x - fx * 18 - ox * 14, d.zoneCenter.y + 9.5, d.zoneCenter.z - fz * 18 - oz * 14,
      t.truck.x + fx * 1.5, d.zoneCenter.y + 2.0, t.truck.z + fz * 1.5,
      0.80,
    );
    document.getElementById('toast')?.style.setProperty('opacity', '0');
    const tb = document.getElementById('tutorialBanner');
    if (tb) {
      if (!tb.textContent?.trim()) tb.textContent = '教學 1/5 · 駕駛艙與後視鏡：按 1 進 3D 左駕駕駛艙、F2 開虛擬後視鏡、F4 調座椅與 FOV；停進 90° 卸貨月台綠框後按 T 脫鉤交貨';
      tb.style.setProperty('display', 'block');
    }
    document.getElementById('dockHudMeter')?.style.removeProperty('display');
  })()`);
  await sleep(320);
  await shot("p8-tutorial-bay.jpg");
  await ev(`(() => {
    const t = window.__tts;
    t.clearCamOverride();
    t.snapCamera();
    try { t.jobs.dismissDeliveryChoice(); } catch (e) {}
    try { t.chooseDockingTier('skip'); } catch (e) {}
    t.nextJob();
    try { t.setTrailerVariant('reefer'); } catch (e) {}
    t.debugSetSim({ money: 5000 });
    document.getElementById('dockHudMeter')?.style.setProperty('display', 'none');
    document.getElementById('tutorialBanner')?.style.setProperty('display', 'none');
  })()`);
  await sleep(400);

  // 3) Freight Market job board: unlocked Lv.1 jobs above locked teasers + SVG cargo icons + de-collided labels + row highlight
  await ev(`window.__tts.setTimeOfDay(10); window.__tts.refreshMarket(); window.__tts.toggleFreightMarket(true);`);
  await sleep(650);
  await ev(`document.querySelector('#toast')?.style.setProperty('opacity', '0')`);
  await sleep(450);
  await shot("p8-job-board.jpg");
  await ev(`window.__tts.toggleFreightMarket(false)`);
  await sleep(300);

  // 4) Gas station: 6.0 m canopy columns (>= 4.8 m clear), slip-lane curb cuts, attendant kiosk & forecourt props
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
    document.getElementById('tutorialBanner')?.style.setProperty('display', 'none');
    document.getElementById('toast')?.style.setProperty('opacity', '0');
  })()`);
  await sleep(1200);
  await setRa(false);
  await hideOverlays();
  await shot("p8-gas-station.jpg");
  await setRa(true);
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
  await sleep(350);

  // 5) Speed camera: 警52 warning diamond + overhead gantry + backing plates + fixed terrain/shoulder/trees
  await ev(`(() => {
    const t = window.__tts;
    const e = t.world.graph.getEdge('e_ta11_yanliao_fengbin');
    t.setTimeOfDay(10);
    t.setRainIntensity(0);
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
        m.metadata = { ...(m.metadata ?? {}), p8WasEnabled: m.isEnabled() };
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
  await shot("p8-speed-camera.jpg");
  await ev(`(() => {
    const t = window.__tts;
    for (const m of t.world.scene.meshes) {
      if (m.metadata && typeof m.metadata.p8WasEnabled === 'boolean') {
        m.setEnabled(m.metadata.p8WasEnabled);
        delete m.metadata.p8WasEnabled;
      }
    }
    t.clearCamOverride();
    t.snapCamera();
  })()`);
  await sleep(300);

  // 6) Police stop: beveled GLB cruiser on flat shoulder, flush alternating lightbar, 花蓮縣警察局 + Article 43 citation
  await ev(`window.__tts.setTimeOfDay(10); window.__tts.setSpeedLimiter(false); window.__tts.teleportToPoi('checkpoint', 'cp-fengbin');`);
  await sleep(650);
  {
    const t0 = Date.now();
    while (Date.now() - t0 < 12000) {
      await ev(`window.__tts.debugSetSim({ speedKmh: 102, handbrake: false })`);
      if (await ev(`window.__tts.state().phase7.citation.open`)) break;
      await sleep(220);
    }
    await ev(`(() => { const t = window.__tts; t.debugSetSim({ speedKmh: 100, handbrake: true }); const el = document.getElementById('citTime'); return el?.textContent ?? ''; })()`);
    await sleep(200);
    await ev(`(() => {
      const t = window.__tts; const g = t.world.graph;
      const e = g.getEdge('e_ta11_fengbin_shitiping');
      const smp = g.sampleEdgeAtS(e, 300);
      const carX = smp.x + smp.rx * 8.4, carZ = smp.z + smp.rz * 8.4;
      t.setCamOverride(
        carX + smp.tx * 8.4 - smp.rx * 5.2, smp.y + 3.4, carZ + smp.tz * 8.4 - smp.rz * 5.2,
        carX - smp.rx * 2.2 - smp.tx * 0.4, smp.y + 0.95, carZ - smp.rz * 2.2 - smp.tz * 0.4,
        0.72,
      );
      document.getElementById('toast')?.style.setProperty('opacity', '0');
      document.getElementById('tutorialBanner')?.style.setProperty('display', 'none');
    })()`);
    await sleep(650);
    await shot("p8-police-stop.jpg");
    await ev(`window.__tts.acknowledgeCitation(); window.__tts.setSpeedLimiter(true); window.__tts.debugSetSim({ speedKmh: 0, handbrake: true }); window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
    await sleep(450);
  }

  // 7) Full-workspace Career / Saves dashboard (YYYY/MM/DD dates, live playtime, 2-col slot dashboard)
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(10);
    document.getElementById('toast')?.style.setProperty('opacity', '0');
    document.getElementById('tutorialBanner')?.style.setProperty('display', 'none');
    t.toggleCareer(true);
  })()`);
  await sleep(550);
  await ev(`document.querySelector('[data-tab="saves"]')?.click()`);
  await sleep(600);
  await shot("p8-save-screen.jpg");
  await ev(`window.__tts.toggleCareer(false)`);
  await sleep(300);

  // 8) Cockpit showcase: beveled 10.8k-tri LHD cockpit GLB, 2048² interior PBR trim atlas, 4 live undistorted RTT mirrors
  await ev(`(() => {
    const t = window.__tts;
    t.teleportToEdge('e_ta11_hualien_yanliao', 0.46, 1);
    t.setTrailerVariant('reefer');
    t.setCamera('cab'); t.resetLook(); t.setHudMirrors('off');
    t.debugSetSim({ speedKmh: 55, fuel: 285, dmg: 0, cargoDmg: 0, handbrake: false });
    if (!t.state().truck.lightsOn) t.toggleLights();
    document.getElementById('toast')?.style.setProperty('opacity', '0');
    document.getElementById('tutorialBanner')?.style.setProperty('display', 'none');
  })()`);
  await sleep(1000);
  await hideOverlays();
  await shot("p8-cockpit.jpg");

  // 9-13) Depot archetype stills (port containers, fishing harbor, rice co-op, sugar mill, logistics cross-dock)
  const depotShots = [
    { id: "hualien", file: "p8-depot-hualien.jpg", cf: -38, co: -13, ch: 20.0, tf: 8, to: 27, th: 1.0, fov: 0.82 },
    { id: "chenggong", file: "p8-depot-chenggong.jpg", cf: 35, co: -10, ch: 21.0, tf: -3, to: 26, th: 0.5, fov: 0.84 },
    { id: "chishang", file: "p8-depot-chishang.jpg", cf: -34, co: -16, ch: 14.0, tf: 14, to: 15, th: 2.0, fov: 0.82 },
    { id: "guangfu", file: "p8-depot-guangfu.jpg", cf: -32, co: -16, ch: 15.0, tf: 4, to: 13, th: 2.8, fov: 0.84 },
    { id: "fengbin", file: "p8-depot-fengbin.jpg", cf: 20, co: -35, ch: 11.0, tf: 4, to: 8, th: 2.5, fov: 0.90 },
  ];
  for (const ds of depotShots) {
    await ev(`(() => {
      const t = window.__tts;
      t.setCamera('chase');
      t.clearCamOverride();
      t.setTimeOfDay(10);
      t.teleportToDepot(${JSON.stringify(ds.id)});
      t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
      try { t.jobs.dismissDeliveryChoice(); } catch (e) {}
    })()`);
    await sleep(1400);
    await ev(`(() => {
      const t = window.__tts;
      try { t.jobs.dismissDeliveryChoice(); } catch (e) {}
      document.getElementById('dockChoiceModal')?.style.setProperty('display', 'none');
      document.getElementById('dockHudMeter')?.style.setProperty('display', 'none');
      document.getElementById('toast')?.style.setProperty('opacity', '0');
      document.getElementById('tutorialBanner')?.style.setProperty('display', 'none');
      const d = t.world.depots.find(x => x.id === ${JSON.stringify(ds.id)});
      const fx = d.tangent.x, fz = d.tangent.z;
      const ox = d.outward.x, oz = d.outward.z;
      const place = (f, o, y) => [d.zoneCenter.x + fx * f + ox * o, d.zoneCenter.y + y, d.zoneCenter.z + fz * f + oz * o];
      const cp = place(${ds.cf}, ${ds.co}, ${ds.ch});
      const tp = place(${ds.tf}, ${ds.to}, ${ds.th});
      t.setCamOverride(cp[0], cp[1], cp[2], tp[0], tp[1], tp[2], ${ds.fov});
    })()`);
    await sleep(950);
    await setRa(false);
    await hideOverlays();
    await shot(ds.file);
    await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
    await setRa(true);
    await sleep(250);
  }

  // 14) Hero Formosa 460 clearcoat + weathered reefer + all 5 beveled AI traffic GLBs on the coast
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(10);
    t.setCamera('chase');
    t.clearCamOverride();
    t.teleportToEdge('e_ta11_yanliao_fengbin', 0.44, 1);
    t.setTrailerVariant('reefer');
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
    t.reseedTraffic();
    const w = t.world;
    const tr = t.truck;
    const rq = w.graph.queryNearestRoad(tr.x, tr.z, 30);
    if (rq) {
      const e = rq.edge;
      const s0 = rq.s;
      const vehs = w.trafficSystem.vehicles;
      const pick = (cls, idx = 0) => vehs.filter(v => v.vehicleClass === cls)[idx];
      const stage = (v, ds, dir) => {
        if (!v) return;
        v.edge = e; v.s = s0 + ds; v.direction = dir;
        v.speed = 0; v.cruise = 0; v.braking = true; v.accel = 0;
        v.plannedNextEdgeId = null; v.turnSignal = 'off';
        w.trafficSystem.syncVehiclePose(v);
        v.speed = 0; v.braking = true;
      };
      stage(pick('scooter', 0), -8, -1);
      stage(pick('blue_truck', 0), -21, -1);
      stage(pick('sedan', 0), -34, -1);
      stage(pick('dump_truck', 0), -50, -1);
      stage(pick('bus', 0), -27, 1);
      if (w.trafficSystem.syncThinInstanceBuffers) w.trafficSystem.syncThinInstanceBuffers();
    }
    const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw);
    const rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
    t.setCamOverride(
      tr.x + fx * 14.5 - rx * 11.5, tr.y + 3.7, tr.z + fz * 14.5 - rz * 11.5,
      tr.x - fx * 4.0 + rx * 0.5, tr.y + 1.75, tr.z - fz * 4.0 + rz * 0.5,
      0.82,
    );
    document.getElementById('toast')?.style.setProperty('opacity', '0');
    document.getElementById('tutorialBanner')?.style.setProperty('display', 'none');
  })()`);
  await sleep(1200);
  await setRa(false);
  await hideOverlays();
  await shot("p8-hero-traffic.jpg");
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
  await setRa(true);

  if (pageErrors.length) { console.log("pageErrors:", pageErrors.slice(0, 6)); failures++; }
  if (http404s.length) { console.log("http404s:", http404s.slice(0, 6)); failures++; }
} catch (e) { console.error("fatal", e); failures++; } finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGKILL"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { spawnSync("pkill", ["-9", "-f", PROFILE_DIR]); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
console.log(failures === 0 ? "capture-phase8 OK" : `capture-phase8 failures=${failures}`);
process.exit(failures ? 1 : 0);
