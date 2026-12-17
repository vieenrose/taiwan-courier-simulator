// Wedge diagnostic: same start as probe job mode; log nearest traffic ahead + yaw every 2s for 120s.
import { spawn, spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import http from "node:http";
const PORT = Number(process.env.TTS_PORT || 4193);
const BASE = process.env.TTS_URL || `http://127.0.0.1:${PORT}/`;
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9357);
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
const PROFILE_DIR = `/tmp/tts-p6-wedge-${Date.now()}`;
const chrome = spawn("google-chrome", [
  "--headless=new", "--no-sandbox", "--disable-dev-shm-usage",
  "--use-gl=angle", "--enable-gpu", "--ignore-gpu-blocklist",
  `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${PROFILE_DIR}`,
  "--window-size=1280,720", "--mute-audio", "about:blank",
], { stdio: "ignore" });
let ws;
try {
  await waitForHttp(BASE, 20000);
  await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/version`, 20000);
  const ver = await new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${CDP_PORT}/json/version`, (res) => {
      res.setEncoding("utf8"); let body = "";
      res.on("data", (d) => { body += d; });
      res.on("end", () => resolve(JSON.parse(body)));
    }).on("error", reject);
  });
  ws = new WebSocket(ver.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let msgId = 0;
  const pending = new Map();
  ws.onmessage = (evd) => {
    const m = JSON.parse(evd.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  };
  const send = (method, params = {}, sessionId = undefined) => new Promise((resolve) => {
    const id = ++msgId;
    pending.set(id, (m) => resolve(m.result ?? m));
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const S = (method, params) => send(method, params, sessionId);
  await S("Page.enable", {}); await S("Runtime.enable", {});
  const ev = async (expr) => {
    const r = await S("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error("evaluate failed");
    return r.result?.value;
  };
  async function waitFor(fnExpr, timeoutMs, label) {
    const t0 = Date.now();
    for (;;) {
      const v = await ev(fnExpr).catch(() => undefined);
      if (v) return v;
      if (Date.now() - t0 > timeoutMs) throw new Error("timeout: " + label);
      await sleep(400);
    }
  }
  await S("Page.navigate", { url: BASE + "?start=1" });
  await waitFor("!!(window.__tts && window.__tts.state().started)", 90000, "start");
  await sleep(1200);
  const pick = await ev(`(() => { const t = window.__tts; let best = null; for (let i = 0; i < 6 && !best; i++) for (const c of t.refreshMarket()) { if (c.mode !== 'quick') continue; if (c.legs && c.legs.length >= 2) continue; if ((c.requiredLevel ?? 1) > 1) continue; if (c.distanceM < 1200) continue; if (!best || c.distanceM < best.distanceM) best = c; } return best; })()`);
  console.log("pick:", pick.fromId, "->", pick.toId, pick.distanceM);
  await ev(`window.__tts.acceptContract('${pick.id}')`);
  await ev(`window.__tts.teleportNearDepot('${pick.fromId}', 80); window.__tts.setAutopilot(true)`);
  const t0 = Date.now();
  while (Date.now() - t0 < 130000) {
    const row = await ev(`(() => {
      const t = window.__tts, truck = t.truck;
      const fwdX = Math.sin(truck.yaw), fwdZ = Math.cos(truck.yaw);
      let best = null;
      for (const v of t.world.traffic) {
        const rx = v.pos.x - truck.x, rz = v.pos.z - truck.z;
        const ahead = rx * fwdX + rz * fwdZ;
        if (ahead < 0 || ahead > 70) continue;
        if (!best || ahead < best.ahead) best = { ahead: Math.round(ahead), speedKmh: Math.round(v.speed * 3.6), cls: v.vehicleClass, lat: Math.round(Math.abs(rx * fwdZ - rz * fwdX) * 10) / 10 };
      }
      const tele = truck.telemetry();
      return { x: Math.round(truck.x), z: Math.round(truck.z), yawDeg: Math.round(truck.yaw * 57.3), speedKmh: Math.round(Math.abs(truck.speed * 3.6) * 10) / 10, gear: tele.gear, handbrake: tele.handbrake, ahead: best };
    })()`);
    console.log(`t=${((Date.now() - t0) / 1000).toFixed(0)}s`, JSON.stringify(row));
    if (row.speedKmh > 25 && Date.now() - t0 > 20000) { console.log("moving fast - wedge cleared"); break; }
    await sleep(2500);
  }
} catch (err) {
  console.error("fatal:", err?.stack || err);
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGKILL"); } catch { /* ignore */ }
  try { preview.kill("SIGKILL"); } catch { /* ignore */ }
  try { spawnSync("pkill", ["-9", "-f", PROFILE_DIR]); } catch { /* ignore */ }
  try { spawnSync("pkill", ["-9", "-f", `vite.*${PORT}`]); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
