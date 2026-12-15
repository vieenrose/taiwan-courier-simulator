// Phase-5c polish capture: retakes the 10 Carbon-matched p5 poses as
// docs/screenshots/p5c-*.jpg (same names/poses as verify-phase5.mjs), plus
// 2 diagnostic extras (tunnel interior, ocean shoreline). Real-GPU headless
// Chrome, High preset, served from dist/ under /subpath/tts/ (zero 404s).
// Usage: npx vite build --base ./ && node scripts/capture-phase5b.mjs
import { spawn } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { extname, join, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4181);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9341);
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

const PROFILE_DIR = `/tmp/tts-p5c-capture-${Date.now()}`;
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
          let b = ""; res.on("data", (d) => (b += d)); res.on("end", () => resolveP(JSON.parse(b)));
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
    if (m.method === "Runtime.exceptionThrown") pageErrors.push("exception: " + (m.params.exceptionDetails?.exception?.description || "?"));
    else if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") pageErrors.push("console.error: " + m.params.args.map((a) => a.value ?? a.description ?? "").join(" "));
    else if (m.method === "Log.entryAdded" && m.params.entry.level === "error") pageErrors.push("log: " + m.params.entry.text);
  });
  await S("Page.enable", {}); await S("Runtime.enable", {}); await S("Log.enable", {});
  await S("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  const ev = async (expr) => {
    const r = await S("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error("eval failed: " + (r.exceptionDetails.exception?.description || ""));
    return r.result?.value;
  };
  const shot = async (name) => {
    await sleep(450);
    const r = await S("Page.captureScreenshot", { format: "jpeg", quality: 92 });
    writeFileSync(join(SHOTS, name), Buffer.from(r.data, "base64"));
    console.log(`SHOT  docs/screenshots/${name}`);
  };

  await S("Page.navigate", { url: `${BASE}?quality=high&start=1` });
  const t0 = Date.now();
  while (Date.now() - t0 < 35000) {
    if (await ev("Boolean(window.__tts && window.__tts.state && window.__tts.state().started)")) break;
    await sleep(250);
  }
  await sleep(1500);
  await ev(`window.__tts.setTimeOfDay(10.25); window.__tts.setRainIntensity(0); window.__tts.setTimeScale(0);`);

  // --- p5c-view-01 cab interior (same pose as p5-view-01) ---
  {
    await ev(`window.__tts.teleportToEdge('e_ta11_hualien_yanliao', 0.62, 1); window.__tts.setTrailerVariant('reefer'); window.__tts.setCamera('cab'); window.__tts.resetLook(); window.__tts.setWiperMode('off'); window.__tts.setHudMirrors('off'); window.__tts.toggleCabHud(false); window.__tts.debugSetSim({speedKmh: 58, fuel: 295, dmg: 0, cargoDmg: 0, handbrake: false}); if (!window.__tts.state().truck.lightsOn) window.__tts.toggleLights(); document.getElementById('toast')?.style.setProperty('opacity', '0');`);
    await shot("p5c-view-01-cab-interior-mirrors.jpg");
  }
  // --- p5c-view-02 tractor front 3/4 ---
  {
    await ev(`window.__tts.teleportToEdge('e_ta11_hualien_yanliao', 0.38, 1); window.__tts.setTrailerVariant('reefer'); window.__tts.setCamera('chase'); window.__tts.debugSetSim({speedKmh: 0, dmg: 0, cargoDmg: 0, handbrake: true}); document.getElementById('toast')?.style.setProperty('opacity', '0');`);
    await sleep(400);
    await ev(`(() => { const t = window.__tts; const tr = t.truck; const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw); const rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw); t.setCamOverride(tr.x + fx * 8.6 + rx * 4.5, tr.y + 2.45, tr.z + fz * 8.6 + rz * 4.5, tr.x + fx * 2.5, tr.y + 1.85, tr.z + fz * 2.5); })()`);
    await shot("p5c-view-02-tractor-front34.jpg");
    await ev(`window.__tts.clearCamOverride()`);
  }
  // --- p5c-view-05 trailer container ---
  {
    await ev(`window.__tts.teleportToEdge('e_ta11_fengbin_shitiping', 0.42, 1); window.__tts.setTrailerVariant('container'); window.__tts.setCamera('chase'); window.__tts.debugSetSim({speedKmh: 0, dmg: 0, cargoDmg: 0, handbrake: true}); document.getElementById('toast')?.style.setProperty('opacity', '0');`);
    await sleep(400);
    await ev(`(() => { const t = window.__tts; const tr = t.truck; const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw); const rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw); t.setCamOverride(tr.x - rx * 15.2 - fx * 1.2, tr.y + 4.2, tr.z - rz * 15.2 - fz * 1.2, tr.x - fx * 3.4, tr.y + 2.1, tr.z - fz * 3.4); })()`);
    await shot("p5c-view-05-trailer-container.jpg");
    await ev(`window.__tts.clearCamOverride()`);
  }
  // --- p5c-view-06 trailer flatbed ---
  {
    await ev(`window.__tts.teleportToEdge('e_ta9_yuli_chishang', 0.42, 1); window.__tts.setTrailerVariant('flatbed'); window.__tts.setCamera('chase'); window.__tts.debugSetSim({speedKmh: 0, dmg: 0, cargoDmg: 0, handbrake: true}); document.getElementById('toast')?.style.setProperty('opacity', '0');`);
    await sleep(400);
    await ev(`(() => { const t = window.__tts; const tr = t.truck; const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw); const rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw); t.setCamOverride(tr.x + rx * 14.8 - fx * 0.6, tr.y + 4.8, tr.z + rz * 14.8 - fz * 0.6, tr.x - fx * 3.2, tr.y + 2.0, tr.z - fz * 3.2); })()`);
    await shot("p5c-view-06-trailer-flatbed.jpg");
    await ev(`window.__tts.clearCamOverride()`);
  }
  // --- 6 world poses (reefer) ---
  await ev(`window.__tts.setTrailerVariant('reefer');`);
  const WORLD_POSES = [
    { shot: "p5c-world-01-ta11-coast.jpg", setup: `(() => { const t = window.__tts; t.clearCamOverride(); t.teleportToEdge('e_ta11_fengbin_shitiping', 0.45, 1); t.setCamera('chase'); const tr = t.truck; const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw); t.setCamOverride(tr.x - fx * 19 - rx * 2.5, tr.y + 7.2, tr.z - fz * 19 - rz * 2.5, tr.x + fx * 35 - rx * 4.0, tr.y + 3.0, tr.z + fz * 35 - rz * 4.0); document.getElementById('toast')?.style.setProperty('opacity', '0'); })()` },
    { shot: "p5c-world-02-ta9-valley.jpg", setup: `(() => { const t = window.__tts; t.clearCamOverride(); t.teleportToEdge('e_ta9_yuli_chishang', 0.62, 1); t.setCamera('chase'); const tr = t.truck; const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw); t.setCamOverride(tr.x - fx * 20 - rx * 4.5, tr.y + 9.0, tr.z - fz * 20 - rz * 4.5, tr.x + fx * 38 + rx * 2.0, tr.y + 4.5, tr.z + fz * 38 + rz * 2.0); document.getElementById('toast')?.style.setProperty('opacity', '0'); })()` },
    { shot: "p5c-world-04-mountain-pass.jpg", setup: `(() => { const t = window.__tts; t.clearCamOverride(); t.teleportToEdge('e_ta11a_west_climb', 0.62, 1); t.setCamera('chase'); const tr = t.truck; const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw); t.setCamOverride(tr.x - fx * 21 + rx * 5.2, tr.y + 8.4, tr.z - fz * 21 + rz * 5.2, tr.x + fx * 32, tr.y + 5.0, tr.z + fz * 32); document.getElementById('toast')?.style.setProperty('opacity', '0'); })()` },
    { shot: "p5c-world-05-tunnel.jpg", setup: `(() => { const t = window.__tts; t.clearCamOverride(); t.teleportToEdge('e_ta30_west_climb', 0.965, 1); t.setCamera('chase'); const tr = t.truck; const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw); t.setCamOverride(tr.x - fx * 22 - rx * 2.8, tr.y + 6.2, tr.z - fz * 22 - rz * 2.8, tr.x + fx * 55, tr.y + 4.4, tr.z + fz * 55); document.getElementById('toast')?.style.setProperty('opacity', '0'); })()` },
    { shot: "p5c-world-06-bridge.jpg", setup: `(() => { const t = window.__tts; t.clearCamOverride(); t.teleportToEdge('e_ta11_donghe_bridge', 0.42, 1); t.setCamera('chase'); const tr = t.truck; const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw); t.setCamOverride(tr.x - fx * 36 - rx * 14, tr.y + 12.5, tr.z - fz * 36 - rz * 14, tr.x + fx * 28, tr.y + 3.5, tr.z + fz * 28); document.getElementById('toast')?.style.setProperty('opacity', '0'); })()` },
    { shot: "p5c-world-07-depot.jpg", setup: `(() => { const t = window.__tts; t.clearCamOverride(); t.teleportToDepot('hualien'); t.setCamera('chase'); const d = t.world.depots[0]; const fx = d.tangent.x, fz = d.tangent.z, ox = d.outward.x, oz = d.outward.z; t.setCamOverride(d.zoneCenter.x - fx * 34 - ox * 14, d.elevation + 13.5, d.zoneCenter.z - fz * 34 - oz * 14, d.zoneCenter.x + fx * 2 + ox * 6, d.elevation + 2.8, d.zoneCenter.z + fz * 2 + oz * 6); document.getElementById('toast')?.style.setProperty('opacity', '0'); })()` },
  ];
  for (const wp of WORLD_POSES) { await ev(wp.setup); await sleep(500); await shot(wp.shot); }
  await ev(`window.__tts.clearCamOverride()`);

  // --- Diagnostic extra A: tunnel bore interior (cab view inside 玉長隧道) ---
  {
    await ev(`(() => { const t = window.__tts; t.clearCamOverride(); t.teleportToEdge('e_ta30_yuchang_tunnel', 0.42, 1); t.setCamera('cab'); t.resetLook(); t.toggleCabHud(false); t.debugSetSim({speedKmh: 0, handbrake: true}); if (!t.state().truck.lightsOn) t.toggleLights(); document.getElementById('toast')?.style.setProperty('opacity', '0'); })()`);
    await sleep(1200);
    const info = await ev(`(() => { const t = window.__tts; return { tunnelFactor: t.renderPipeline.getTunnelFactor ? +t.renderPipeline.getTunnelFactor().toFixed(3) : null, drawCalls: t.state().drawCalls, materials: t.state().materials }; })()`);
    console.log("tunnel-interior", JSON.stringify(info));
    await shot("p5c-extra-tunnel-interior.jpg");
  }
  // --- Diagnostic extra B: shoreline surf close-up on 台11 coast ---
  {
    await ev(`(() => { const t = window.__tts; t.clearCamOverride(); t.teleportToEdge('e_ta11_fengbin_shitiping', 0.45, 1); t.setCamera('chase'); const tr = t.truck; const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw); t.setCamOverride(tr.x - rx * 24 + fx * 6, tr.y + 5.5, tr.z - rz * 24 + fz * 6, tr.x - rx * 70 + fx * 18, tr.y + 0.5, tr.z - rz * 70 + fz * 18); document.getElementById('toast')?.style.setProperty('opacity', '0'); })()`);
    await sleep(700);
    await shot("p5c-extra-ocean-shore.jpg");
    await ev(`window.__tts.clearCamOverride()`);
  }

  const stats = await ev(`(() => { const s = window.__tts.state(); return { drawCalls: s.drawCalls, materials: s.materials, foliage: s.foliage }; })()`);
  console.log("STATS", JSON.stringify(stats));
  console.log(`pageErrors=${pageErrors.length} http404s=${http404s.length}`);
  if (pageErrors.length) console.log(pageErrors.slice(0, 6).join(" | "));
  if (http404s.length) console.log(http404s.slice(0, 10).join(", "));
  if (pageErrors.length || http404s.length) process.exitCode = 1;
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGTERM"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
