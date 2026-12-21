// East-Taiwan B2C Courier Milestone 1 Visual Evidence Capture (2560x1440, DPR 2x).
// Captures all 6 canonical M1 screenshots in docs/screenshots/:
//   m1-depot-van-load.jpg
//   m1-corridor-van-driving.jpg
//   m1-curb-parking-exit.jpg
//   m1-toutian-pda-cod.jpg
//   m1-smart-locker-pop.jpg
//   m1-guard-lobby-cvs-settlement.jpg
//
// Usage: npx vite build --base ./ && timeout -k 10 300 node scripts/capture-courier-m1.mjs

import { spawn } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { extname, join, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4251);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9421);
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
  ".gz": "application/gzip", ".bin": "application/octet-stream",
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pageErrors = [];
const http404s = [];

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

const PROFILE_DIR = `/tmp/tts-courier-m1-cap-${Date.now()}`;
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
      const data = await new Promise((resP, rejP) => {
        http.get(`http://127.0.0.1:${CDP_PORT}/json/version`, (res) => {
          let b = ""; res.on("data", (d) => b += d); res.on("end", () => resP(JSON.parse(b)));
        }).on("error", rejP);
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
  const send = (method, params = {}, sessionId = undefined) => new Promise((resP) => {
    const id = ++msgId;
    pending.set(id, (m) => resP(m.result ?? m));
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
    } else if (m.method === "Network.responseReceived" && m.params.response?.status >= 400) {
      const u = m.params.response.url;
      if (u.includes(SUBPATH) || u.includes(`:${PORT}`)) http404s.push(`${m.params.response.status} ${u}`);
    }
  });

  await S("Page.enable", {});
  await S("Runtime.enable", {});
  await S("Network.enable", {});
  await S("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 2, mobile: false });

  const ev = async (expr) => {
    const r = await S("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error("eval failed: " + JSON.stringify(r.exceptionDetails).slice(0, 400));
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
  const metrics = [];
  async function shot(name, delay = 900) {
    await sleep(delay);
    const fsStats = await ev(`window.__tts.sampleFrameStats(2)`);
    const r = await S("Page.captureScreenshot", { format: "jpeg", quality: 90 });
    writeFileSync(join(SHOTS, name), Buffer.from(r.data, "base64"));
    metrics.push({ shot: name, draws: fsStats.draws, mats: fsStats.mats });
    console.log(`captured ${name} -> draws=${fsStats.draws}, mats=${fsStats.mats}`);
  }

  await S("Page.navigate", { url: BASE + "?quality=high" });
  await waitFor("!!(window.__tts && window.__tts.courier)", 120000, "boot");
  await sleep(1400);
  await ev(`document.getElementById('startBtn')?.click()`);
  await waitFor("window.__tts.state().started", 30000, "started");
  await sleep(800);

  // Hide legacy heavy-truck chrome overlays cleanly for crisp courier shots
  await ev(`(() => {
    const st = document.createElement('style');
    st.textContent = '#prompt,#warn,#dockHudMeter,#dockChoiceModal,#toast,#tutorialBanner,#routeAdvisor,#cabHud,#hud,#speedo{display:none!important}';
    document.head.appendChild(st);
    window.__tts.setPaused(false);
    window.__tts.setAutopilot(false);
    window.__tts.setTimeOfDay(10.5);
    window.__tts.setWeatherState('clear', true);
    window.__tts.setWetness(0);
  })()`);

  // Helper: van basis vectors from yaw (Babylon LH Y-up: fwd=(sin y,0,cos y), right=(cos y,0,-sin y))
  // Helper: stop open-front vector (local -Z rotated by visualYawRad => (-sin y,0,-cos y))

  // 1) m1-depot-van-load.jpg — 花蓮營業所 bay, rear tailgate & right door open, cartons + trolley
  await ev(`(() => {
    const t = window.__tts;
    const c = t.courier;
    c.setParodyBrand('lynx_home');
    c.teleportToStop(0);
    c.setDoor('curbside_right_sliding', 1);
    c.setDoor('rear_tailgate', 1);
    c.setTrolley(true);
    c.hideSettlement();
    c.setCodVisible(false);
    const tr = t.truck;
    const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw);
    const rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
    // Clean unobstructed rear-left/curbside 3/4 view showing open tailgate, cartons & blue hand trolley!
    t.setCamOverride(
      tr.x - fx * 4.9 + rx * 2.2, tr.y + 1.95, tr.z - fz * 4.9 + rz * 2.2,
      tr.x - fx * 0.5, tr.y + 0.95, tr.z - fz * 0.5,
      0.86,
    );
  })()`);
  await shot("m1-depot-van-load.jpg", 1200);

  // 2) m1-corridor-van-driving.jpg — Compact Van driving on 台9線 Chishang corridor (clear daylight)
  await ev(`(() => {
    const t = window.__tts;
    const c = t.courier;
    c.setDoor('curbside_right_sliding', 0);
    c.setDoor('rear_tailgate', 0);
    c.setTrolley(false);
    c.forceInCab();
    c.setHazard(false);
    c.setParodyBrand('lynx_home');
    t.teleportToEdge('e_ta9_chishang_guanshan', 0.42, 1);
    t.debugSetSim({ speedKmh: 24, handbrake: false, fatigue: 0, dmg: 0 });
    const tr = t.truck;
    const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw);
    const rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
    // Keep camera elevated above the road crown (avoid cut-bank hillside!)
    t.setCamOverride(
      tr.x - fx * 6.5 - rx * 2.2, tr.y + 2.6, tr.z - fz * 6.5 - rz * 2.2,
      tr.x + fx * 2.5, tr.y + 1.15, tr.z + fz * 2.5,
      0.86,
    );
  })()`);
  await shot("m1-corridor-van-driving.jpg", 450);

  // 3) m1-curb-parking-exit.jpg — Compact Van parked neatly on paved 黃線 apron w/ 雙黃燈 flashers +
  //    exited emerald-vest courier + right-side-up jade-green 光復糖廠 東華郵務 e郵櫃 clearly in frame!
  await ev(`(() => {
    const t = window.__tts;
    const c = t.courier;
    const st = c.teleportToStop(1);
    const meta = c.stops()[1];
    const vy = meta.visualYawRad;
    const wfx = -Math.sin(vy), wfz = -Math.cos(vy); // out toward paved apron / street
    const wrx = Math.cos(vy), wrz = -Math.sin(vy);   // along curb line
    c.setDoor('curbside_right_sliding', 1);
    c.setDoor('rear_tailgate', 0);
    c.setHazard(true);
    c.forceParkingAlert('yellow_line', true, 42);
    const tr = t.truck;
    // Place exited courier clearly standing between the open sliding door and the e郵櫃 kiosk
    c.forceOnFootAt(
      { x: st.position.x + wfx * 2.5 - wrx * 1.4, y: st.position.y + 0.02, z: st.position.z + wfz * 2.5 - wrz * 1.4 },
      vy + Math.PI * 0.85,
      'third_person',
    );
    // Wide 3/4 street-side establishing shot framing van, glowing amber hazards, courier, yellow curb & e郵櫃!
    t.setCamOverride(
      st.position.x + wfx * 9.8 + wrx * 4.4, st.position.y + 2.65, st.position.z + wfz * 9.8 + wrz * 4.4,
      st.position.x + wfx * 2.2 - wrx * 0.4, st.position.y + 1.35, st.position.z + wfz * 2.2 - wrz * 0.4,
      0.92,
    );
    void tr;
  })()`);
  await shot("m1-curb-parking-exit.jpg", 1100);

  // 4) m1-toutian-pda-cod.jpg — On-foot at 透天厝 採光罩/鞋櫃 threshold with PDA + COD pouch UI
  await ev(`(() => {
    const t = window.__tts;
    const c = t.courier;
    c.forceInCab();
    const st = c.teleportToStop(2);
    const stopMeta = c.stops()[2];
    const vy = stopMeta.visualYawRad;
    const wfx = -Math.sin(vy), wfz = -Math.cos(vy); // open front direction
    const wrx = Math.cos(vy), wrz = -Math.sin(vy);
    c.setCodVisible(true, 1340);
    c.giveHeldParcel(2);
    c.scanBarcode();
    c.forceOnFootAt(
      { x: st.position.x + wfx * 1.6 - wrx * 0.7, y: st.position.y, z: st.position.z + wfz * 1.6 - wrz * 0.7 },
      vy + Math.PI,
      'third_person',
    );
    t.setCamOverride(
      st.position.x + wfx * 4.8 + wrx * 1.2, st.position.y + 1.95, st.position.z + wfz * 4.8 + wrz * 1.2,
      st.position.x, st.position.y + 1.35, st.position.z + 0.1,
      0.88,
    );
  })()`);
  await shot("m1-toutian-pda-cod.jpg", 1100);

  // 5) m1-smart-locker-pop.jpg — Inside bright cream/orange 橘皮智取店 with popped locker door & kraft parcel
  await ev(`(() => {
    const t = window.__tts;
    const c = t.courier;
    c.setCodVisible(false);
    c.forceInCab();
    const st = c.teleportToStop(5);
    const stopMeta = c.stops()[5];
    const vy = stopMeta.visualYawRad;
    const wfx = -Math.sin(vy), wfz = -Math.cos(vy); // open front direction facing street
    c.clearLocker();
    c.setParodyBrand('jupi_mall');
    c.forceOnFootAt({ x: st.position.x + wfx * 1.2, y: st.position.y + 0.02, z: st.position.z + wfz * 1.2 }, vy + Math.PI, 'first_person');
    t.setCamOverride(
      st.position.x + wfx * 2.55, st.position.y + 1.56, st.position.z + wfz * 2.55,
      st.position.x - wfx * 1.6, st.position.y + 1.32, st.position.z - wfz * 1.6,
      0.98,
    );
  })()`);
  await shot("m1-smart-locker-pop.jpg", 1100);

  // 6) m1-guard-lobby-cvs-settlement.jpg — 華廈警衛室 with 班次結算單 Settlement Sheet
  await ev(`(() => {
    const t = window.__tts;
    const c = t.courier;
    c.forceInCab();
    const st = c.teleportToStop(6);
    const stopMeta = c.stops()[6];
    const vy = stopMeta.visualYawRad;
    const wfx = -Math.sin(vy), wfz = -Math.cos(vy);
    const wrx = Math.cos(vy), wrz = -Math.sin(vy);
    c.setParodyBrand('lynx_home');
    c.showSettlement();
    t.setCamOverride(
      st.position.x + wfx * 8.2 + wrx * 2.4, st.position.y + 3.1, st.position.z + wfz * 8.2 + wrz * 2.4,
      st.position.x, st.position.y + 1.5, st.position.z,
      0.86,
    );
  })()`);
  await shot("m1-guard-lobby-cvs-settlement.jpg", 1100);

  writeFileSync("/tmp/courier-m1-capture-metrics.json", JSON.stringify({ metrics, pageErrors, http404s }, null, 2));
  console.log("METRICS:", JSON.stringify({ metrics, pageErrorsCount: pageErrors.length, http404sCount: http404s.length }));
  if (pageErrors.length) console.log("PAGE_ERRORS:", pageErrors);
  if (http404s.length) console.log("HTTP_404S:", http404s);
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGTERM"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
