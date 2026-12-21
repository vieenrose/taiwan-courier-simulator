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

  // 1) m1-depot-van-load.jpg — 花蓮營業所 bay, sculpted Town Ace rear 3/4, open tailgate inner ribs/struts + wheeled trolley + wheel stops
  await ev(`(() => {
    const t = window.__tts;
    const c = t.courier;
    c.setManifestCollapsed(false);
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
    t.setCamOverride(
      tr.x - fx * 5.2 + rx * 2.8, tr.y + 1.80, tr.z - fz * 5.2 + rz * 2.8,
      tr.x - fx * 0.2, tr.y + 0.85, tr.z - fz * 0.2,
      0.86,
    );
  })()`);
  await shot("m1-depot-van-load.jpg", 1200);

  // 2) m1-corridor-van-driving.jpg — Compact Van driving on 台9線 w/ collapsed manifest + bottom-center driving mini-HUD pill
  await ev(`(() => {
    const t = window.__tts;
    const c = t.courier;
    c.setManifestCollapsed(true);
    c.setDoor('curbside_right_sliding', 0);
    c.setDoor('rear_tailgate', 0);
    c.setTrolley(false);
    c.forceInCab();
    c.setHazard(false);
    c.setParodyBrand('lynx_home');
    t.teleportToEdge('e_ta9_chishang_guanshan', 0.42, 1);
    t.debugSetSim({ speedKmh: 48, handbrake: false, fatigue: 0, dmg: 0 });
    const tr = t.truck;
    const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw);
    const rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
    t.setCamOverride(
      tr.x - fx * 6.5 - rx * 2.1, tr.y + 2.55, tr.z - fz * 6.5 - rz * 2.1,
      tr.x + fx * 2.2, tr.y + 1.15, tr.z + fz * 2.2,
      0.84,
    );
  })()`);
  await shot("m1-corridor-van-driving.jpg", 450);

  // 3) m1-curb-parking-exit.jpg — Wide establishing shot framing BOTH the Compact Van w/ glowing amber 雙黃燈
  //    parked flush against yellow curb line AND exited emerald-vest courier + 光復糖廠 東華郵務 e郵櫃 + red-brick heritage backdrop!
  await ev(`(() => {
    const t = window.__tts;
    const c = t.courier;
    c.setManifestCollapsed(false);
    const st = c.teleportToStop(1);
    const meta = c.stops()[1];
    const vy = meta.visualYawRad;
    const wfx = -Math.sin(vy), wfz = -Math.cos(vy);
    const wrx = Math.cos(vy), wrz = -Math.sin(vy);
    const tr = t.truck;
    // Place van cleanly at curb edge right next to e郵櫃 shelter so BOTH appear side-by-side in frame!
    c.setDoor('curbside_right_sliding', 1);
    c.setDoor('rear_tailgate', 0);
    c.setHazard(true);
    c.forceParkingAlert('yellow_line', true, 42);
    c.clearHeldParcels();
    c.forceOnFootAt(
      { x: st.position.x + wfx * 2.0 - wrx * 2.0, y: st.position.y, z: st.position.z + wfz * 2.0 - wrz * 2.0 },
      vy + Math.PI * 0.85,
      'third_person',
    );
    t.setCamOverride(
      st.position.x + wfx * 10.6 - wrx * 5.6, st.position.y + 2.55, st.position.z + wfz * 10.6 - wrz * 5.6,
      st.position.x + wfx * 1.9 + wrx * 0.4, st.position.y + 1.35, st.position.z + wfz * 1.9 + wrz * 0.4,
      0.96,
    );
    void tr;
  })()`);
  await shot("m1-curb-parking-exit.jpg", 1100);

  // 4) m1-toutian-pda-cod.jpg — 2.5-3.5F 吳宅透天厝 rowhouse w/ neighbors, 2F balcony 鐵窗, AC unit, scooter, proper 門牌 & COD pouch (ZERO floating boxes!)
  await ev(`(() => {
    const t = window.__tts;
    const c = t.courier;
    c.forceInCab();
    const st = c.teleportToStop(2);
    const stopMeta = c.stops()[2];
    const vy = stopMeta.visualYawRad;
    const wfx = -Math.sin(vy), wfz = -Math.cos(vy);
    const wrx = Math.cos(vy), wrz = -Math.sin(vy);
    c.setCodVisible(true, 1340);
    c.giveHeldParcel(2);
    c.scanBarcode();
    c.forceOnFootAt(
      { x: st.position.x + wfx * 1.65 - wrx * 0.55, y: st.position.y, z: st.position.z + wfz * 1.65 - wrz * 0.55 },
      vy + Math.PI,
      'third_person',
    );
    t.setCamOverride(
      st.position.x + wfx * 3.1 + wrx * 0.9, st.position.y + 1.85, st.position.z + wfz * 3.1 + wrz * 0.9,
      st.position.x, st.position.y + 1.95, st.position.z + 1.0,
      1.04,
    );
  })()`);
  await shot("m1-toutian-pda-cod.jpg", 1100);

  // 5) m1-smart-locker-pop.jpg — Bright 500-lux 橘皮智取店: outward door (-1.32 rad), lit 3D recessed cubby w/ kraft parcel, un-squashed kiosk & ZERO leaked [E] prompt!
  await ev(`(() => {
    const t = window.__tts;
    const c = t.courier;
    c.setCodVisible(false);
    c.clearHeldParcels();
    c.forceInCab();
    const st = c.teleportToStop(5);
    const stopMeta = c.stops()[5];
    const vy = stopMeta.visualYawRad;
    const wfx = -Math.sin(vy), wfz = -Math.cos(vy);
    c.clearLocker();
    c.setParodyBrand('jupi_mall');
    c.forceOnFootAt({ x: st.position.x + wfx * 1.2, y: st.position.y, z: st.position.z + wfz * 1.2 }, vy + Math.PI, 'first_person');
    t.setCamOverride(
      st.position.x + wfx * 2.55, st.position.y + 1.50, st.position.z + wfz * 2.55,
      st.position.x - wfx * 1.5, st.position.y + 1.28, st.position.z - wfz * 1.5,
      0.98,
    );
  })()`);
  await shot("m1-smart-locker-pop.jpg", 1100);

  // 6) m1-guard-lobby-cvs-settlement.jpg — 6-story 華廈 tower behind guard lobby + scrim-backed 班次結算單 modal (7/7 synced, zero [E] prompt!)
  await ev(`(() => {
    const t = window.__tts;
    const c = t.courier;
    c.clearHeldParcels();
    c.forceInCab();
    const st = c.teleportToStop(6);
    const stopMeta = c.stops()[6];
    const vy = stopMeta.visualYawRad;
    const wfx = -Math.sin(vy), wfz = -Math.cos(vy);
    const wrx = Math.cos(vy), wrz = -Math.sin(vy);
    c.setParodyBrand('lynx_home');
    c.showSettlement();
    t.setCamOverride(
      st.position.x + wfx * 12.5 + wrx * 3.8, st.position.y + 3.4, st.position.z + wfz * 12.5 + wrz * 3.8,
      st.position.x, st.position.y + 4.8, st.position.z + 1.2,
      0.94,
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
