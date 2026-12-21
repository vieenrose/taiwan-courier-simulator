// East-Taiwan B2C Courier Milestone 2 Verification Stills (8 x 2560x1440, DPR 2x).
// Captures all 8 required Carbon Section 3C screenshots in docs/screenshots/:
//   1. m2-compact-van-3q-street.jpg
//   2. m2-smart-locker-3d-cubby-overflow.jpg
//   3. m2-tier0-scooter-qilou-alley.jpg
//   4. m2-tier2b-reefer-taillift-rollcage.jpg
//   5. m2-ta11-coastal-wave-wet.jpg
//   6. m2-ta30-yuchang-tunnel-coldchain.jpg
//   7. m2-mataan-washout-detour.jpg
//   8. m2-shift-settlement-clean-scrim.jpg
//
// Usage: npx vite build --base ./ && timeout -k 10 320 node scripts/capture-courier-m2.mjs

import { spawn } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { extname, join, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4254);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9424);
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

const PROFILE_DIR = `/tmp/tts-courier-m2-cap-${Date.now()}`;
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
  async function shot(name, delay = 950) {
    await sleep(delay);
    const fsStats = await ev(`window.__tts.sampleFrameStats(2)`);
    const r = await S("Page.captureScreenshot", { format: "jpeg", quality: 90 });
    writeFileSync(join(SHOTS, name), Buffer.from(r.data, "base64"));
    metrics.push({ shot: name, draws: fsStats.draws, mats: fsStats.mats });
    console.log(`captured ${name} -> draws=${fsStats.draws}, mats=${fsStats.mats}`);
  }

  await S("Page.navigate", { url: BASE + "?quality=high" });
  await waitFor("!!(window.__tts && window.__tts.courier)", 120000, "boot");
  await sleep(1200);
  await ev(`document.getElementById('startBtn')?.click()`);
  await waitFor("window.__tts.state().started", 30000, "started");
  await sleep(700);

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

  // 1) m2-compact-van-3q-street.jpg — Tier 1 front/side 3/4 flush on yellow curb before full 3.5F 光復 透天厝 + 頂樓加蓋
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.clearMissionOverrides();
    c.setFleetTier('TIER_1_COMPACT_VAN');
    c.setParodyBrand('lynx_home');
    c.setDoor('curbside_right_sliding', 0);
    c.setDoor('rear_tailgate', 0);
    c.setHazard(true);
    const st = c.teleportToStop(2);
    const vy = c.stops()[2].visualYawRad;
    const wfx = -Math.sin(vy), wfz = -Math.cos(vy), wrx = Math.cos(vy), wrz = -Math.sin(vy);
    c.forceParkingAlert('yellow_line', true, 18);
    t.setCamOverride(
      st.position.x + wfx * 11.8 + wrx * 5.2, st.position.y + 2.75, st.position.z + wfz * 11.8 + wrz * 5.2,
      st.position.x + wfx * 1.4, st.position.y + 3.4, st.position.z + wfz * 1.4,
      1.02,
    );
  })()`);
  await shot("m2-compact-van-3q-street.jpg", 1100);

  // 2) m2-smart-locker-3d-cubby-overflow.jpg — Bright 橘皮智取店 during 雙11 overflow, outward door (-1.32 rad), PDA overflow prompt
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.activateMissionM2('M2_DOUBLE11_LOCKER_OVERFLOW', 20261222);
    c.triggerDouble11Overflow();
    c.clearHeldParcels();
    c.forceInCab();
    const st = c.teleportToStop(5);
    const vy = c.stops()[5].visualYawRad;
    const wfx = -Math.sin(vy), wfz = -Math.cos(vy);
    c.setParodyBrand('jupi_mall');
    c.forceOnFootAt({ x: st.position.x + wfx * 1.2, y: st.position.y, z: st.position.z + wfz * 1.2 }, vy + Math.PI, 'first_person');
    t.setCamOverride(
      st.position.x + wfx * 2.6, st.position.y + 1.50, st.position.z + wfz * 2.6,
      st.position.x - wfx * 1.5, st.position.y + 1.28, st.position.z - wfz * 1.5,
      0.98,
    );
  })()`);
  await shot("m2-smart-locker-3d-cubby-overflow.jpg", 1000);

  // 3) m2-tier0-scooter-qilou-alley.jpg — Tier 0 125cc Scooter in legal white 機車格 beside 透天厝 騎樓 w/ open trunk & footboard parcel
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.clearMissionOverrides();
    c.setFleetTier('TIER_0_SCOOTER_125');
    c.setScooterTrunkOpen(1);
    c.setScooterFootboardParcel(true);
    c.setHazard(false);
    const st = c.teleportToStop(2);
    const vy = c.stops()[2].visualYawRad;
    const wfx = -Math.sin(vy), wfz = -Math.cos(vy);
    // Align scooter squarely inside the painted white 機車格 bay at local z = -3.45!
    const sx = st.position.x + wfx * 3.45, sz = st.position.z + wfz * 3.45;
    t.truck.physics.setPose(sx, sz, st.roadYawRad, () => st.position.y, true);
    t.truck.x = sx; t.truck.y = st.position.y; t.truck.z = sz;
    t.truck.tractorRoot.position.set(sx, st.position.y + 0.12, sz);
    t.truck.tractorRoot.rotation.set(0, st.roadYawRad, 0);
    c.forceParkingAlert('scooter_bay', false, 8, 'scooter');
    const fx = Math.sin(st.roadYawRad), fz = Math.cos(st.roadYawRad), rx = Math.cos(st.roadYawRad), rz = -Math.sin(st.roadYawRad);
    t.setCamOverride(
      sx + fx * 1.9 + rx * 2.5, st.position.y + 1.55, sz + fz * 1.9 + rz * 2.5,
      sx - fx * 0.25, st.position.y + 0.85, sz - fz * 0.25,
      0.88,
    );
  })()`);
  await shot("m2-tier0-scooter-qilou-alley.jpg", 1000);

  // 4) m2-tier2b-reefer-taillift-rollcage.jpg — Tier 2B 5t Dual-Zone Reefer close apron framing (no exposed plinth corner!)
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.activateMissionM2('M2_TA30_YUCHANG_COLDCHAIN', 20261222);
    c.setFleetTier('TIER_2B_REEFER_DUAL');
    c.teleportToStop(4);
    c.setDoor('rear_tailgate', 1);
    c.setTailLiftImmediate('LOWERED_GROUND');
    c.deployRollCages(2, true);
    c.forceParkingAlert('cvs_lot', true, 12, 'compact_van');
    const tr = t.truck;
    const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
    t.setCamOverride(
      tr.x - fx * 7.8 - rx * 3.1, tr.y + 1.95, tr.z - fz * 7.8 - rz * 3.1,
      tr.x - fx * 2.0 + rx * 0.5, tr.y + 1.45, tr.z - fz * 2.0 + rz * 0.5,
      0.92,
    );
  })()`);
  await shot("m2-tier2b-reefer-taillift-rollcage.jpg", 1100);

  // 5) m2-ta11-coastal-wave-wet.jpg — Wet 台11 coastal highway w/ driving mini-HUD pill & wet draw count < 294
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.activateMissionM2('M2_TA11_COASTAL_WAVE', 20261222);
    c.setFleetTier('TIER_1_COMPACT_VAN');
    c.setTailLiftImmediate('STOWED');
    c.deployRollCages(0, true);
    c.setManifestCollapsed(true);
    c.setDoor('rear_tailgate', 0);
    c.setDoor('curbside_right_sliding', 0);
    t.setWeatherState('rain', true);
    t.setWetness(1);
    t.teleportToEdge('e_ta11_yanliao_fengbin', 0.45, 1);
    t.debugSetSim({ speedKmh: 52, handbrake: false, fatigue: 0, dmg: 0 });
    const tr = t.truck;
    const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
    t.setCamOverride(
      tr.x - fx * 6.8 - rx * 2.2, tr.y + 2.65, tr.z - fz * 6.8 - rz * 2.2,
      tr.x + fx * 3.0, tr.y + 1.15, tr.z + fz * 3.0,
      0.86,
    );
  })()`);
  await shot("m2-ta11-coastal-wave-wet.jpg", 650);

  // 6) m2-ta30-yuchang-tunnel-coldchain.jpg — Tier 2B Reefer entering 台30 玉長隧道 w/ headlights + dual-zone HUD
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    t.setWeatherState('clear', true);
    t.setWetness(0);
    c.activateMissionM2('M2_TA30_YUCHANG_COLDCHAIN', 20261222);
    c.setFleetTier('TIER_2B_REEFER_DUAL');
    c.setDoor('rear_tailgate', 0);
    c.setTailLiftImmediate('STOWED');
    c.deployRollCages(0, true);
    c.evaluateTunnelCheck(true, 46, true, false);
    c.setManifestCollapsed(true);
    t.teleportToEdge('e_ta30_west_climb', 0.955, 1);
    t.debugSetSim({ speedKmh: 46, handbrake: false, fatigue: 0, dmg: 0 });
    const tr = t.truck;
    const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
    t.setCamOverride(
      tr.x - fx * 8.8 - rx * 1.4, tr.y + 2.85, tr.z - fz * 8.8 - rz * 1.4,
      tr.x + fx * 10.0, tr.y + 1.9, tr.z + fz * 10.0,
      0.90,
    );
  })()`);
  await shot("m2-ta30-yuchang-tunnel-coldchain.jpg", 800);

  // 7) m2-mataan-washout-detour.jpg — 馬太鞍 flood-barrier + warning sign south of 光復 w/ live detour banner
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.activateMissionM2('M2_MATAAN_WASHOUT_DETOUR', 20261222);
    c.setFleetTier('TIER_1_COMPACT_VAN');
    c.setManifestCollapsed(false);
    t.setWeatherState('rain', true);
    t.setWetness(1);
    const wash = c.triggerMataanWashout();
    const bp = c.getMataanBarrierPose();
    const fx = Math.sin(bp.yaw), fz = Math.cos(bp.yaw), rx = Math.cos(bp.yaw), rz = -Math.sin(bp.yaw);
    // Back the 橘皮購 van cleanly ~6.8 m behind the barrier (well behind crosswalk!) so sign +07:00 reads cleanly!
    const vx = bp.x - fx * 8.4 + rx * 1.9, vz = bp.z - fz * 8.4 + rz * 1.9;
    t.truck.physics.setPose(vx, vz, bp.yaw, () => bp.y, true);
    t.truck.x = vx; t.truck.y = bp.y; t.truck.z = vz;
    t.truck.tractorRoot.position.set(vx, bp.y + 0.12, vz);
    t.truck.tractorRoot.rotation.set(0, bp.yaw, 0);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    c.setHazard(true);
    t.setCamOverride(
      bp.x - fx * 14.2 - rx * 3.2, bp.y + 3.0, bp.z - fz * 14.2 - rz * 3.2,
      bp.x, bp.y + 1.55, bp.z,
      0.94,
    );
    void wash;
  })()`);
  await shot("m2-mataan-washout-detour.jpg", 950);

  // 8) m2-shift-settlement-clean-scrim.jpg — 班次結算單 over dimmed scrim w/ cold-chain/roll-cage lines & synced stops
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    t.setWeatherState('clear', true);
    t.setWetness(0);
    c.activateMissionM2('M2_TA30_YUCHANG_COLDCHAIN', 20261222);
    c.setFleetTier('TIER_2B_REEFER_DUAL');
    c.setManifestCollapsed(false);
    c.showFleetSettlementM2();
    const st = c.teleportToStop(6);
    const vy = c.stops()[6].visualYawRad;
    const wfx = -Math.sin(vy), wfz = -Math.cos(vy), wrx = Math.cos(vy), wrz = -Math.sin(vy);
    t.setCamOverride(
      st.position.x + wfx * 12.0 + wrx * 3.6, st.position.y + 3.4, st.position.z + wfz * 12.0 + wrz * 3.6,
      st.position.x, st.position.y + 4.8, st.position.z + 1.2,
      0.94,
    );
  })()`);
  await shot("m2-shift-settlement-clean-scrim.jpg", 1000);

  writeFileSync("/tmp/courier-m2-capture-metrics.json", JSON.stringify({ metrics, pageErrors, http404s }, null, 2));
  console.log("METRICS:", JSON.stringify({ metrics, pageErrorsCount: pageErrors.length, http404sCount: http404s.length }));
  if (pageErrors.length) console.log("PAGE_ERRORS:", pageErrors);
  if (http404s.length) console.log("HTTP_404S:", http404s);
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGTERM"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
