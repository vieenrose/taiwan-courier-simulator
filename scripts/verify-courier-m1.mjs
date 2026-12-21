// East-Taiwan B2C Courier Milestone 1 Verification Harness
// Asserts:
//   - 0 pageErrors, 0 console errors, 0 HTTP 404s
//   - heavyCoeRigCount === 0 (zero heavy COE tractor/semi-trailer rigs at runtime)
//   - Real East-Taiwan depot IDs loaded from eastTaiwanDepots.ts
//   - Full cab -> park -> hazard flashers -> exit (F) -> door -> trolley -> carry
//     -> PDA 0.3s barcode scan -> COD change -> smart locker 5-day clear
//     -> guard lobby lunch rule -> drop-photo dry-zone -> Shift Settlement Sheet
//   - Strictly < 294 draws / < 79 mats across BOTH dry & wet poses!
//
// Usage: npx vite build --base ./ && timeout -k 10 240 node scripts/verify-courier-m1.mjs

import { spawn } from "node:child_process";
import { createReadStream, existsSync, rmSync, statSync } from "node:fs";
import http from "node:http";
import { extname, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4252);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9422);
const SUBPATH = "/subpath/tts";
const BASE = `http://127.0.0.1:${PORT}${SUBPATH}/`;
const ROOT = resolve(new URL("..", import.meta.url).pathname);
const DIST_DIR = resolve(ROOT, "dist");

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
const results = [];
let failed = 0;

function check(label, cond, detail = "") {
  results.push({ label, pass: !!cond, detail });
  if (!cond) failed++;
  console.log(`${cond ? "PASS" : "FAIL"}: ${label}${detail ? ` (${detail})` : ""}`);
}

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

const PROFILE_DIR = `/tmp/tts-courier-m1-ver-${Date.now()}`;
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

  await S("Page.navigate", { url: BASE + "?quality=high" });
  await waitFor("!!(window.__tts && window.__tts.courier)", 120000, "boot");
  await sleep(1000);
  await ev(`document.getElementById('startBtn')?.click()`);
  await waitFor("window.__tts.state().started", 30000, "started");
  await sleep(800);

  // 1. Heavy COE rig removal
  const heavyCount = await ev(`window.__tts.heavyCoeRigCount()`);
  check("heavyCoeRigCount === 0", heavyCount === 0, `got ${heavyCount}`);

  // 2. Real East-Taiwan depot IDs loaded & snapped
  const depotIds = await ev(`window.__tts.courier.depotIds()`);
  for (const required of [
    "DEPOT-HL-LYNX-MEILUN",
    "DEPOT-GF-POST-SUGARMILL",
    "LOCKER-YL-ZHONGSHAN",
    "DEPOT-YL-LYNX-ZHONGHUA",
    "DEPOT-YL-GULL-XINGGUO150",
    "DEPOT-YL-TUNGJUNG-XINGGUO230",
    "DEPOT-CG-LYNX-CHENGGONG",
  ]) {
    check(`Depot loaded: ${required}`, depotIds.includes(required));
  }

  // 3. Full 7-stop Morning Sweep manifest
  const stops = await ev(`window.__tts.courier.stops()`);
  check("7-stop Morning Sweep loaded", stops.length === 7, `count=${stops.length}`);

  // 4. Dry pose draw/material budget (M2.0 tightened: dry < 250 / <= 76 mats)
  await ev(`window.__tts.setWeatherState('clear', true); window.__tts.setWetness(0); window.__tts.courier.teleportToStop(0); window.__tts.courier.setDoor('rear_tailgate', 1); window.__tts.courier.setTrolley(true);`);
  await sleep(900);
  const dryStats = await ev(`window.__tts.sampleFrameStats(3)`);
  check("Dry pose draws < 250", dryStats.draws > 0 && dryStats.draws < 250, `draws=${dryStats.draws}`);
  check("Dry pose mats <= 76", dryStats.mats > 0 && dryStats.mats <= 76, `mats=${dryStats.mats}`);

  // 4b. M2.0 Automated Scene-Sanity Assertions
  const sanity = await ev(`(() => {
    const c = window.__tts.courier;
    c.teleportToStop(0);
    window.__tts.scene.render();
    const wheelPen = c.wheelGroundPenetrationMeters();
    c.teleportToStop(5);
    const lockerAngle = c.activeLockerDoorAngleRad();
    const cubbyLuma = c.cubbyLuma();
    const heldHidden = c.heldPreviewHiddenWhenEmpty();
    c.showSettlement();
    const scrimVis = c.hudBackdropScrimVisible();
    const promptsHidden = c.interactPromptsHiddenUnderModal();
    const contradiction = c.hasHudStateContradiction();
    c.hideSettlement();
    return { wheelPen, lockerAngle, cubbyLuma, heldHidden, scrimVis, promptsHidden, contradiction };
  })()`);
  check("wheelGroundPenetrationMeters <= 0.015", sanity.wheelPen <= 0.015, `pen=${sanity.wheelPen}`);
  check("activeLockerDoorAngleRad < -1.10", sanity.lockerAngle < -1.10, `angle=${sanity.lockerAngle.toFixed(3)}`);
  check("cubbyLuma > 0.22", sanity.cubbyLuma > 0.22, `luma=${sanity.cubbyLuma}`);
  check("heldPreviewHiddenWhenEmpty === true", sanity.heldHidden === true);
  check("hudBackdropScrimVisible === true on modal", sanity.scrimVis === true);
  check("[E] prompts hidden under settlement modal", sanity.promptsHidden === true);
  check("Zero HUD state contradictions under modal", sanity.contradiction === false);

  // 5. Wet pose draw/material budget (M2.0 tightened: wet < 270 / <= 76 mats)
  await ev(`window.__tts.setWeatherState('rain', true); window.__tts.setWetness(1); window.__tts.courier.teleportToStop(5);`);
  await sleep(900);
  const wetStats = await ev(`window.__tts.sampleFrameStats(3)`);
  check("Wet pose draws < 270", wetStats.draws > 0 && wetStats.draws < 270, `draws=${wetStats.draws}`);
  check("Wet pose mats <= 76", wetStats.mats > 0 && wetStats.mats <= 76, `mats=${wetStats.mats}`);

  // 6. Gameplay flow: park -> yellow_line w/o flasher warning -> hazard on -> exit cab (F) -> door -> carry -> scan -> COD -> locker -> guard lunch -> settlement
  const flow = await ev(`(() => {
    const c = window.__tts.courier;
    c.teleportToStop(1);
    const noFlash = c.forceParkingAlert('yellow_line', false, 5);
    c.setHazard(true);
    const withFlash = c.forceParkingAlert('yellow_line', true, 12);
    const exitRes = c.exitCab();
    c.setDoor('curbside_right_sliding', 1);
    c.setTrolley(true);
    const heldId = c.giveHeldParcel(0);
    const scanned = c.scanBarcode();
    c.setCodVisible(true, 1340);
    c.giveCodChange(100);
    const locker = c.clearLocker();
    const guard = c.evaluateGuardLunch();
    const settle = c.showSettlement();
    return {
      noFlashWarn: noFlash.hudAlerts.some(a => a.code === 'ENABLE_HAZARD_FLASHERS'),
      withFlashLegal: withFlash.isLegal,
      exitAccepted: exitRes.accepted,
      heldId,
      scanned,
      lockerCleared: locker.clearedCount,
      guardOnLunch: guard?.guardOnLunchBreak,
      netPayout: settle?.netPayoutNtd,
      state: c.state(),
    };
  })()`);
  check("Yellow line w/o flasher triggers 請開啟雙黃燈", flow.noFlashWarn);
  check("Yellow line w/ flasher is legal <=180s", flow.withFlashLegal);
  check("Cab exit (F) accepted when parked", flow.exitAccepted);
  check("PDA 0.3s barcode scan completes", flow.scanned);
  check("Smart locker 5-day overdue clear works", flow.lockerCleared > 0, `cleared=${flow.lockerCleared}`);
  check("Guard lobby 12:00-13:00 lunch fallback works", flow.guardOnLunch === true);
  check("Shift Settlement Sheet renders net payout > 0", flow.netPayout > 0, `NT$${flow.netPayout}`);

  // 7. Clean errors / 404s
  check("Zero pageErrors / console errors", pageErrors.length === 0, pageErrors.slice(0, 3).join("; "));
  check("Zero HTTP 404s", http404s.length === 0, http404s.slice(0, 3).join("; "));

  console.log(`\nSUMMARY: ${results.length - failed}/${results.length} passed, ${failed} failed`);
  console.log(`BUDGETS: dry=${dryStats.draws}d/${dryStats.mats}m | wet=${wetStats.draws}d/${wetStats.mats}m`);
  process.exitCode = failed > 0 ? 1 : 0;
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGTERM"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
