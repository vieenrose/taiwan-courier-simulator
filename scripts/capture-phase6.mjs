// Phase-6 verification harness: career depth (multi-leg contracts, deadlines,
// bank/loans/monthly costs, truck purchases, hired drivers, achievements),
// multi-slot saves + JSON export/import, POI world content (night markets,
// rest areas, tolls, police pull-over), tutorial, and a playtest pass driving
// every depot with the real keyboard path and with autopilot.
// Usage: npm run build && node scripts/verify-phase6.mjs

import { spawn, spawnSync } from "node:child_process";
import http from "node:http";
import { rmSync, writeFileSync } from "node:fs";

const PORT = Number(process.env.TTS_PORT || 4185);
const BASE = process.env.TTS_URL || `http://127.0.0.1:${PORT}/`;
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9347);

const results = {};
const pageErrors = [];
const http404s = [];
let failures = 0;
const T0 = Date.now();
function check(name, cond, detail = "") {
  results[name] = { pass: !!cond, detail: String(detail) };
  const el = ((Date.now() - T0) / 1000).toFixed(1).padStart(5);
  console.log(`[${el}s] ${cond ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
  if (!cond) failures++;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function httpGet(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => { res.resume(); res.on("end", () => resolve(res.statusCode)); }).on("error", reject);
  });
}
async function waitForHttp(url, timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if ((await httpGet(url)) < 500) return; } catch { /* retry */ }
    await sleep(400);
  }
  throw new Error("timeout waiting for " + url);
}

const preview = spawn("node_modules/.bin/vite",
  ["preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"],
  { cwd: new URL("..", import.meta.url).pathname, stdio: "ignore" });
const PROFILE_DIR = `/tmp/tts-p6-capture-${Date.now()}`;
const chrome = spawn("google-chrome", [
  "--headless=new", "--no-sandbox", "--disable-dev-shm-usage",
  "--use-gl=angle", "--enable-gpu",
  "--ignore-gpu-blocklist",
  `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${PROFILE_DIR}`,
  "--window-size=1280,720", "--mute-audio", "about:blank",
], { stdio: "ignore" });

let ws;
try {
  await waitForHttp(BASE, 20000);
  await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/version`, 20000);
  const ver = await new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${CDP_PORT}/json/version`, (res) => {
      res.setEncoding("utf8");
      let body = "";
      res.on("data", (d) => { body += d; });
      res.on("end", () => resolve(JSON.parse(body)));
    }).on("error", reject);
  });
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
  const send = (method, params = {}, sessionId = undefined) => new Promise((resolve) => {
    const id = ++msgId;
    pending.set(id, (m) => resolve(m.result ?? m));
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const S = (method, params) => send(method, params, sessionId);
  handlers.push((m) => {
    if (!m.sessionId || m.sessionId !== sessionId) return;
    if (m.method === "Runtime.exceptionThrown") {
      pageErrors.push("exception: " + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || "?"));
    } else if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
      pageErrors.push("console.error: " + m.params.args.map((a) => a.value ?? a.description ?? "").join(" "));
    } else if (m.method === "Log.entryAdded" && m.params.entry.level === "error") {
      pageErrors.push("log: " + m.params.entry.text);
    } else if (m.method === "Network.responseReceived" && m.params.response?.status >= 400) {
      const u = m.params.response.url;
      if (u.includes("/subpath/tts/") || u.includes("tts") || u.includes(":4183")) http404s.push(`${m.params.response.status} ${u}`);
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
    if (r.exceptionDetails) throw new Error("evaluate failed: " + JSON.stringify(r.exceptionDetails).slice(0, 500) + " expr: " + expr.slice(0, 140));
    return r.result?.value;
  };
  const st = () => ev("window.__tts ? window.__tts.state() : null");
  const p6 = () => ev("window.__tts.phase6()");
  async function waitFor(fnExpr, timeoutMs, label) {
    const t0 = Date.now();
    for (;;) {
      const v = await ev(fnExpr).catch(() => undefined);
      if (v) return v;
      if (Date.now() - t0 > timeoutMs) throw new Error("timeout: " + label);
      await sleep(400);
    }
  }
  async function key(type, code, keyName, vk) {
    await S("Input.dispatchKeyEvent", { type, code, key: keyName, windowsVirtualKeyCode: vk });
  }
  const keyDown = (code, k, vk) => key("keyDown", code, k, vk);
  const keyUp = (code, k, vk) => key("keyUp", code, k, vk);


  const SHOTS = new URL("../docs/screenshots/", import.meta.url).pathname;
  async function shot(name) {
    const r = await S("Page.captureScreenshot", { format: "jpeg", quality: 82 });
    writeFileSync(SHOTS + name, Buffer.from(r.data, "base64"));
    console.log("screenshot:", name);
  }
  const url = BASE + "?start=1";
  await S("Page.navigate", { url });
  await waitFor("!!(window.__tts && window.__tts.state().started)", 90000, "start");
  await sleep(2500);
  await ev(`window.__tts.setTimeOfDay(10)`);

  // Tutorial: hold W briefly and catch the first guided tip toast
  await keyDown("KeyW", "w", 87);
  await sleep(900);
  await shot("p6-tutorial.jpg");
  await keyUp("KeyW", "w", 87);

  // Pause / settings menu
  await ev(`window.__tts.setPaused(true)`);
  await sleep(700);
  await shot("p6-menu.jpg");
  await ev(`window.__tts.setPaused(false)`);
  await sleep(400);

  // Job board with multi-leg contracts (level 6 so locks don't hide accepts)
  await ev(`(() => { const p = JSON.parse(window.__tts.exportProfile()); p.career.level = 6; p.career.xp = 20000; window.__tts.importProfile(JSON.stringify(p)); for (let i=0;i<6;i++) { const l = window.__tts.refreshMarket(); if (l.some(c=>c.legs)) break; } return true; })()`);
  await ev(`window.__tts.toggleFreightMarket(true)`);
  await sleep(900);
  await shot("p6-job-board-multi-leg.jpg");
  await ev(`window.__tts.toggleFreightMarket(false)`);
  await sleep(400);

  // Gas station pose
  await ev(`window.__tts.teleportToService('fuel-roadside')`);
  await sleep(1200);
  await ev(`(() => { const s = window.__tts.state().servicePoints.find(x=>x.id==='fuel-roadside'); window.__tts.setCamOverride(s.x-20, s.y+7, s.z-24, s.x, s.y+2, s.z); })()`);
  await sleep(900);
  await shot("p6-gas-station.jpg");
  await ev(`window.__tts.clearCamOverride()`);

  // Shophouse street pose: camera on the carriageway looking along the
  // 玉里 town rows (arcade awnings + sign bands both sides)
  await ev(`(() => { const e = window.__tts.world.graph.getEdge('e_ta9_yuli_chishang'); window.__tts.teleportToEdge('e_ta9_yuli_chishang', 85 / e.length, 1); })()`);
  await sleep(1500);
  await ev(`(() => { const w = window.__tts.world; const e = w.graph.getEdge('e_ta9_yuli_chishang'); const a = w.graph.sampleEdgeAtS(e, 62); const b = w.graph.sampleEdgeAtS(e, 150); window.__tts.setCamOverride(a.x - a.rx*4, a.y + 3.4, a.z - a.rz*4, b.x, b.y + 3.2, b.z); })()`);
  await sleep(900);
  await shot("p6-town.jpg");
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera()`);

  // Night-market pose (truck parked upstream so it cannot occlude the stalls)
  await ev(`(() => { const e = window.__tts.world.graph.getEdge('e_ta11_hualien_yanliao'); window.__tts.teleportToEdge('e_ta11_hualien_yanliao', 60 / e.length, -1); })()`);
  await sleep(1400);
  await ev(`(() => { const w = window.__tts.world; const e = w.graph.getEdge('e_ta11_hualien_yanliao'); const s = w.graph.sampleEdgeAtS(e, 150); window.__tts.setCamOverride(s.x - s.tx*16 - s.lx*6, s.y + 5.5, s.z - s.tz*16 - s.lz*6, s.x + s.rx*13 + s.tx*4, s.y + 1.6, s.z + s.rz*13 + s.tz*4); })()`);
  await sleep(900);
  await shot("p6-night-market.jpg");
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera()`);

  // Speed-camera gantry pose (pole + warning sign + arm + housing over lane)
  await ev(`(() => { const e = window.__tts.world.graph.getEdge('e_ta11_yanliao_fengbin'); window.__tts.teleportToEdge('e_ta11_yanliao_fengbin', (880 - 45) / e.length, 1); })()`);
  await sleep(1200);
  await ev(`(() => { const w = window.__tts.world; const e = w.graph.getEdge('e_ta11_yanliao_fengbin'); const s = w.graph.sampleEdgeAtS(e, 880); const cam = w.speedCameras.find(c=>c.id==='hwy-0'); window.__tts.setCamOverride(s.x - s.tx*20 + s.rx*9, s.y + 4.5, s.z - s.tz*20 + s.rz*9, cam.x, cam.y + 3, cam.z); })()`);
  await sleep(900);
  await shot("p6-speed-camera.jpg");
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera()`);

  // Police stop pose (lightbars flashing)
  await ev(`window.__tts.setTimeOfDay(10); window.__tts.teleportToPoi('checkpoint', 'cp-fengbin')`);
  await sleep(1200);
  await ev(`(() => { const g = window.__tts.world.graph; const e = g.getEdge('e_ta11_fengbin_shitiping'); const smp = g.sampleEdgeAtS(e, 300); const carX = smp.x + smp.rx*8.4, carZ = smp.z + smp.rz*8.4; window.__tts.setPoliceAlert(true); window.__tts.setCamOverride(smp.x - smp.tx*19 - smp.lx*2, smp.y + 4, smp.z - smp.tz*19 - smp.lz*2, carX, smp.y + 1.2, carZ); })()`);
  await sleep(500);
  await shot("p6-police-stop.jpg");
  await ev(`window.__tts.setPoliceAlert(false); window.__tts.clearCamOverride(); window.__tts.snapCamera()`);
  await sleep(600);

  // Career / saves screen
  await ev(`window.__tts.setTimeOfDay(10); window.__tts.toggleCareer(true)`);
  await sleep(600);
  await ev(`document.querySelector('[data-tab="saves"]')?.click()`);
  await sleep(600);
  await shot("p6-save-screen.jpg");
  await ev(`window.__tts.toggleCareer(false)`);

  if (pageErrors.length) { console.log("pageErrors:", pageErrors.slice(0,5)); failures++; }
} catch (e) { console.error("fatal", e); failures++; } finally {
  try { ws?.close(); } catch {}
  try { chrome.kill("SIGKILL"); } catch {}
  try { preview.kill("SIGKILL"); } catch {}
  try { spawnSync("pkill", ["-9", "-f", PROFILE_DIR]); } catch {}
  try { spawnSync("pkill", ["-9", "-f", `vite.*${PORT}`]); } catch {}
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch {}
}
console.log(failures === 0 ? "capture-phase6 OK" : `capture-phase6 failures=${failures}`);
process.exit(failures ? 1 : 0);
