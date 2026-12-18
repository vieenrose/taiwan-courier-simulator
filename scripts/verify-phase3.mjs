// Phase-3 Multi-Preset Realistic View, Subpath /subpath/tts/ & Visual Evidence QA (Real-GPU Chrome).
// Uses free ports 4178 / 9338 (NEVER touches 5173!).
//
// Serves `dist/` (built via `npx vite build --base ./`) under a real `/subpath/tts/` prefix so
// EVERY GLB, WAV, JS, and WASM relative path is verified with ZERO 404s!
//
// Captures all 7 Phase-3 High-preset visual stills under docs/screenshots/:
//   1. p3-view-01-cab-interior-mirrors.jpg
//   2. p3-view-02-tractor-front34.jpg
//   3. p3-view-03-leanout-reverse.jpg
//   4. p3-view-04-f2-hud-mirrors.jpg
//   5. p3-view-05-trailer-container.jpg
//   6. p3-view-06-trailer-flatbed.jpg
//   7. p3-view-07-trailer-tipper.jpg
//
// Usage: npx vite build --base ./ && node scripts/verify-phase3.mjs

import { spawn, spawnSync } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { extname, join, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4178);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9338);
const SUBPATH = "/subpath/tts";
const BASE = `http://127.0.0.1:${PORT}${SUBPATH}/`;
const ROOT = resolve(new URL("..", import.meta.url).pathname);
const DIST_DIR = resolve(ROOT, "dist");
const SHOTS = resolve(ROOT, "docs/screenshots");
mkdirSync(SHOTS, { recursive: true });

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".wasm": "application/wasm",
  ".glb": "model/gltf-binary",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".json": "application/json",
};

const results = {};
const pageErrors = [];
const http404s = [];
const loadedAssets = new Set();
let failures = 0;

function check(name, cond, detail = "") {
  results[name] = { pass: !!cond, detail: String(detail) };
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
  if (!cond) failures++;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Lightweight static HTTP server mounted strictly at /subpath/tts/ (proves --base ./ works!)
const server = http.createServer((req, res) => {
  const urlPath = (req.url || "/").split("?")[0];
  if (!urlPath.startsWith(SUBPATH)) {
    http404s.push(urlPath);
    res.writeHead(404);
    res.end("Not Found (outside subpath)");
    return;
  }
  let rel = urlPath.slice(SUBPATH.length);
  if (rel === "" || rel === "/") rel = "/index.html";
  const filePath = resolve(DIST_DIR, "." + rel);
  if (!filePath.startsWith(DIST_DIR) || !existsSync(filePath) || !statSync(filePath).isFile()) {
    http404s.push(urlPath);
    res.writeHead(404);
    res.end("Not Found");
    return;
  }
  const mime = MIME[extname(filePath)] || "application/octet-stream";
  loadedAssets.add(rel);
  res.writeHead(200, { "Content-Type": mime, "Cache-Control": "no-cache" });
  createReadStream(filePath).pipe(res);
});

await new Promise((res) => server.listen(PORT, "127.0.0.1", res));

const PROFILE_DIR = `/tmp/tts-p3-verify-${Date.now()}`;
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
const telemetry = { low: {}, medium: {}, high: {} };
let mirrorStatsHigh = [];

try {
  const ver = await waitForCdp(20000);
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
  const S = (method, params) => send(method, params, sessionId);

  handlers.push((m) => {
    if (!m.sessionId || m.sessionId !== sessionId) return;
    if (m.method === "Runtime.exceptionThrown") {
      pageErrors.push("exception: " + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || "?"));
    } else if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
      pageErrors.push("console.error: " + m.params.args.map((a) => a.value ?? a.description ?? "").join(" "));
    } else if (m.method === "Log.entryAdded" && m.params.entry.level === "error") {
      pageErrors.push("log: " + m.params.entry.text);
    }
  });

  await S("Page.enable", {});
  await S("Runtime.enable", {});
  await S("Log.enable", {});
  await S("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

  const ev = async (expr) => {
    const r = await S("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) {
      throw new Error("eval failed: " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    }
    return r.result?.value;
  };
  const st = () => ev("window.__tts.state()");
  const key = (type, code, keyName, vk) =>
    S("Input.dispatchKeyEvent", { type, code, key: keyName, windowsVirtualKeyCode: vk });
  const keyTap = async (code, keyName, vk, ms = 90) => {
    await key("rawKeyDown", code, keyName, vk);
    await sleep(ms);
    await key("keyUp", code, keyName, vk);
    await sleep(160);
  };
  const shot = async (name) => {
    await sleep(320);
    const r = await S("Page.captureScreenshot", { format: "jpeg", quality: 92 });
    writeFileSync(join(SHOTS, name), Buffer.from(r.data, "base64"));
    console.log(`SHOT  docs/screenshots/${name}`);
  };

  async function bootPreset(preset) {
    await S("Page.navigate", { url: `${BASE}?quality=${preset}&start=1` });
    const t0 = Date.now();
    while (Date.now() - t0 < 30000) {
      if (await ev("Boolean(window.__tts && window.__tts.state && window.__tts.state().started)")) break;
      await sleep(250);
    }
    await sleep(900);
    return st();
  }

  async function samplePerf(n = 8) {
    const dcs = [], fpss = [];
    let last;
    for (let i = 0; i < n; i++) {
      await sleep(140);
      last = await st();
      dcs.push(last.drawCalls);
      fpss.push(last.fps);
    }
    return {
      dcAvg: Math.round(dcs.reduce((a, b) => a + b, 0) / dcs.length),
      dcMax: Math.max(...dcs),
      fpsAvg: Math.round(fpss.reduce((a, b) => a + b, 0) / fpss.length),
      heroRigDC: last.heroRigDrawCalls,
      materials: last.materials,
      activeMeshes: last.activeMeshes,
      glbLoaded: last.glbLoadedCount,
    };
  }

  // =========================================================================
  // 1. Multi-Preset Perf & Asset Budget Audit (Low, Medium, High WITH Active Mirrors!)
  // =========================================================================
  for (const preset of ["low", "medium", "high"]) {
    await bootPreset(preset);
    // Place on open scenic 台11線 coastal highway
    await ev(`window.__tts.teleportToEdge('e_ta11_hualien_yanliao', 0.44, 1); window.__tts.setCamera('chase'); window.__tts.setHudMirrors('off')`);
    await sleep(450);
    const chasePerf = await samplePerf(6);

    // Switch to Cab View (activates 3D RTT mirrors on Med/High!)
    await ev(`window.__tts.setCamera('cab')`);
    await sleep(650);
    const cabPerf = await samplePerf(8);

    // Enable F2 Virtual HUD Mirrors (both L+R)
    await ev(`window.__tts.setHudMirrors('both')`);
    await sleep(500);
    const f2Perf = await samplePerf(6);
    await ev(`window.__tts.setHudMirrors('off')`);

    telemetry[preset] = { chase: chasePerf, cabWithMirrors: cabPerf, f2HudMirrors: f2Perf };
    const maxDC = Math.max(chasePerf.dcMax, cabPerf.dcMax, f2Perf.dcMax);

    check(`[${preset}] all 6 hero GLBs + world GLBs loaded (>= 8)`,
      cabPerf.glbLoaded >= 8, `glbLoaded=${cabPerf.glbLoaded}`);
    check(`[${preset}] hero tractor+trailer rig drawCalls <= 25`,
      cabPerf.heroRigDC > 0 && cabPerf.heroRigDC <= 25, `heroRigDC=${cabPerf.heroRigDC}`);
    check(`[${preset}] total scene drawCalls < 350 (Chase, Cab+RTT Mirrors & F2 HUD Mirrors)`,
      maxDC < 350, `chase=${chasePerf.dcAvg}/${chasePerf.dcMax} cab+RTT=${cabPerf.dcAvg}/${cabPerf.dcMax} f2=${f2Perf.dcAvg}/${f2Perf.dcMax} fps=${cabPerf.fpsAvg}`);
    check(`[${preset}] total scene materials < 90`,
      cabPerf.materials < 90, `materials=${cabPerf.materials}`);
  }

  // =========================================================================
  // 2. High-Preset Deep Phase-3 Verification & 7 Visual Evidence Stills
  // =========================================================================
  // We are already booted on `high` preset!

  // 2a. Verify 1-6 direct ETS2 camera keys!
  {
    const expected = [
      ["Digit1", "1", 49, "cab"],
      ["Digit2", "2", 50, "chase"],
      ["Digit3", "3", 51, "parking"],
      ["Digit4", "4", 52, "roof"],
      ["Digit5", "5", 53, "hood"],
      ["Digit6", "6", 54, "leanout"],
    ];
    const got = [];
    for (const [code, k, vk, want] of expected) {
      await keyTap(code, k, vk);
      const s = await st();
      got.push(`${k}:${s.cameraMode}`);
      if (s.cameraMode !== want) got.push(`ERR!=${want}`);
    }
    check("ETS2 direct camera keys 1-6 switch cab/chase/parking/roof/hood/leanout",
      !got.some((x) => x.includes("ERR")), got.join(" "));
  }

  // 2b. Full 3D LHD Cab Interior, 900-deg Wheel, Live Gauges/GPS, Wipers (U) & Real GPU RTT Mirror Pixels!
  {
    await ev(`window.__tts.teleportToEdge('e_ta11_hualien_yanliao', 0.46, 1); window.__tts.setTrailerVariant('reefer'); window.__tts.setCamera('cab'); window.__tts.resetLook(); window.__tts.setHudMirrors('off'); window.__tts.debugSetSim({speedKmh: 58, fuel: 280, dmg: 0, cargoDmg: 0, handbrake: false})`);
    await sleep(600);
    const c0 = await st();
    // Steer left briefly to test 900-degree wheel rotation & live displays
    await key("rawKeyDown", "KeyA", "a", 65);
    await sleep(650);
    const steerSnap = await ev(`({ spinZ: window.__tts.truck.steeringSpin.rotation.z, cabOn: window.__tts.truck.cabGroup.isEnabled(), intOn: window.__tts.truck.cabInterior.isEnabled() })`);
    await key("keyUp", "KeyA", "a", 65);
    await sleep(550);
    const c1 = await st();

    check("Cab View (1) keeps 3D cab shell + LHD interior enabled & rotates 900-deg steering wheel",
      steerSnap.cabOn === true && steerSnap.intOn === true && Math.abs(steerSnap.spinZ) > 0.6,
      `cabOn=${steerSnap.cabOn} intOn=${steerSnap.intOn} wheelSpinRad=${steerSnap.spinZ.toFixed(2)}`);

    check("Live backlit instrument cluster & in-dash GPS DynamicTextures actively update in Cab View",
      c1.cockpit.clusterUpdates > c0.cockpit.clusterUpdates + 3 && c1.cockpit.gpsUpdates > c0.cockpit.gpsUpdates + 2,
      `cluster=${c0.cockpit.clusterUpdates}->${c1.cockpit.clusterUpdates} gps=${c0.cockpit.gpsUpdates}->${c1.cockpit.gpsUpdates}`);

    // Test U key windshield wipers (off -> slow -> fast -> off)
    await keyTap("KeyU", "u", 85);
    await sleep(450);
    const wipSlow = await ev(`({ mode: window.__tts.truck.wiperMode, ang: window.__tts.truck.wiperLeftPivot.rotation.z })`);
    await keyTap("KeyU", "u", 85);
    const wipFast = (await st()).wiperMode;
    await keyTap("KeyU", "u", 85);
    const wipOff = (await st()).wiperMode;
    check("Wipers (U) cycle off -> slow -> fast -> off and animate physical blades",
      wipSlow.mode === "slow" && Math.abs(wipSlow.ang) > 0.05 && wipFast === "fast" && wipOff === "off",
      `slowAng=${wipSlow.ang.toFixed(2)} fast=${wipFast} off=${wipOff}`);

    // Re-center straight on open coastal 台11線 at ~58 km/h with lights ON and 0 damage/toast for STILL 1!
    await ev(`window.__tts.teleportToEdge('e_ta11_hualien_yanliao', 0.62, 1); window.__tts.setTrailerVariant('reefer'); window.__tts.setCamera('cab'); window.__tts.resetLook(); window.__tts.setWiperMode('off'); window.__tts.debugSetSim({speedKmh: 58, fuel: 295, dmg: 0, cargoDmg: 0, handbrake: false}); if (!window.__tts.state().truck.lightsOn) window.__tts.toggleLights(); document.getElementById('toast')?.style.setProperty('opacity', '0');`);
    await sleep(650);
    await ev(`window.__tts.debugSetSim({dmg: 0, cargoDmg: 0}); document.getElementById('toast')?.style.setProperty('opacity', '0');`);

    // Sample REAL GPU RTT mirror pixels to prove non-uniform trailer & road reflection!
    mirrorStatsHigh = await ev(`window.__tts.sampleMirrors()`);
    const leftM = mirrorStatsHigh.find((m) => m.id === "leftMain");
    const rightM = mirrorStatsHigh.find((m) => m.id === "rightMain");
    const leftW = mirrorStatsHigh.find((m) => m.id === "leftWide");
    const rightW = mirrorStatsHigh.find((m) => m.id === "rightWide");
    check("3D RTT side & wide mirrors render real non-uniform scene + trailer reflections (NOT blank)",
      Boolean(leftM?.hasRealSceneDetail && rightM?.hasRealSceneDetail && leftW?.hasRealSceneDetail && rightW?.hasRealSceneDetail),
      mirrorStatsHigh.map((m) => `${m.id}:ref=${m.refreshCount},std=${m.lumaStdDev},nonBlk=${m.nonBlackPct}%`).join(" | "));

    // STILL 1: Inside 3D LHD Cockpit with live gauges, live in-dash GPS, 平安符 & working L/R RTT mirrors!
    await shot("p3-view-01-cab-interior-mirrors.jpg");
  }

  // 2c. F4 Seat Position & FOV Adjuster Live Check
  {
    await keyTap("F4", "F4", 115);
    await sleep(250);
    const openSt = await st();
    await ev(`window.__tts.setCabSeat({ seatZ: 0.12, seatY: 0.05, fovDeg: 76 })`);
    await sleep(200);
    const adjSt = await st();
    const camFovDeg = await ev(`+(window.__tts.camera.fov * 180 / Math.PI).toFixed(1)`);
    await ev(`window.__tts.resetCabSeat()`);
    await keyTap("F4", "F4", 115);
    const closedSt = await st();
    check("F4 Seat/FOV Adjuster opens, updates Cab FOV & seat live, resets & closes cleanly",
      openSt.seatAdjustOpen === true && adjSt.cabSeat.fovDeg === 76 && Math.abs(camFovDeg - 76) < 0.5 && closedSt.seatAdjustOpen === false,
      `open=${openSt.seatAdjustOpen} fov=${camFovDeg}° closed=${closedSt.seatAdjustOpen}`);
  }

  // 2d. STILL 2: Close-up Front-3/4 of Smooth Curved GLB COE 6x4 Tractor!
  {
    await ev(`window.__tts.teleportToEdge('e_ta11_hualien_yanliao', 0.38, 1); window.__tts.setTrailerVariant('reefer'); window.__tts.debugSetSim({speedKmh: 0, dmg: 0, cargoDmg: 0, handbrake: true}); if (!window.__tts.state().truck.lightsOn) window.__tts.toggleLights(); document.getElementById('toast')?.style.setProperty('opacity', '0');`);
    await sleep(300);
    await ev(`(() => {
      const t = window.__tts;
      const tr = t.truck;
      const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw);
      const rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
      // Front-right 3/4 view showing curved glass into 3D interior, chrome grille, LED headlamps, deep-dish wheels & aluminium fuel tank!
      t.setCamOverride(
        tr.x + fx * 8.6 + rx * 4.5, tr.y + 2.45, tr.z + fz * 8.6 + rz * 4.5,
        tr.x + fx * 2.5, tr.y + 1.85, tr.z + fz * 2.5,
      );
    })()`);
    await shot("p3-view-02-tractor-front34.jpg");
    await ev(`window.__tts.clearCamOverride()`);
  }

  // 2e. STILL 3: `6` Lean-Out Driver-Window Reverse Cam in Depot!
  {
    await ev(`window.__tts.teleportToDepot('hualien'); window.__tts.setTrailerVariant('reefer'); window.__tts.debugSetSim({speedKmh: 0, handbrake: false});`);
    await sleep(350);
    await keyTap("Digit6", "6", 54);
    await sleep(450);
    const leanInfo = await ev(`(() => {
      const t = window.__tts;
      const tr = t.truck;
      const cam = t.camera;
      const rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
      const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw);
      const dx = cam.position.x - tr.x, dz = cam.position.z - tr.z;
      const localRight = dx * rx + dz * rz;
      const lookDir = cam.getDirection(cam.position.constructor.Forward());
      const dotFwd = lookDir.x * fx + lookDir.z * fz;
      return { mode: t.state().cameraMode, localRight: +localRight.toFixed(2), dotFwd: +dotFwd.toFixed(2) };
    })()`);
    check("6 Lean-Out Reverse Cam positions outside left (-X) driver window looking rearward",
      leanInfo.mode === "leanout" && leanInfo.localRight < -1.35 && leanInfo.dotFwd < -0.75,
      JSON.stringify(leanInfo));
    await shot("p3-view-03-leanout-reverse.jpg");
  }

  // 2f. F2 Virtual HUD Mirrors Cycle & STILL 4!
  {
    await ev(`window.__tts.teleportToEdge('e_ta11_hualien_yanliao', 0.56, 1); window.__tts.setTrailerVariant('reefer'); window.__tts.setCamera('chase'); window.__tts.setHudMirrors('off'); window.__tts.debugSetSim({speedKmh: 0, dmg: 0, cargoDmg: 0, handbrake: false}); document.getElementById('toast')?.style.setProperty('opacity', '0');`);
    await sleep(350);
    await keyTap("F2", "F2", 113); // off -> both
    await sleep(750);
    const mBoth = await st();
    await shot("p3-view-04-f2-hud-mirrors.jpg");
    await keyTap("F2", "F2", 113); // both -> right
    const mRight = (await st()).mirrors.hudMode;
    await keyTap("F2", "F2", 113); // right -> off
    const mOff = (await st()).mirrors.hudMode;
    check("F2 Virtual HUD Mirrors cycle off -> both -> right -> off with < 350 draw calls",
      mBoth.mirrors.hudMode === "both" && mRight === "right" && mOff === "off" && mBoth.drawCalls < 350,
      `bothDC=${mBoth.drawCalls} modes=both->${mRight}->${mOff}`);
  }

  // 2g. All 4 GLB Trailer Variants Swap & STILLS 5, 6, 7!
  {
    const swapped = [];
    // STILL 5: 40 ft Skeletal Container GLB on 台11線 coast (full rig centered!)
    await ev(`window.__tts.teleportToEdge('e_ta11_fengbin_shitiping', 0.42, 1); window.__tts.setTrailerVariant('container'); window.__tts.setCamera('chase'); window.__tts.debugSetSim({speedKmh: 0, dmg: 0, cargoDmg: 0, handbrake: true}); document.getElementById('toast')?.style.setProperty('opacity', '0');`);
    await sleep(350);
    const stCont = await st();
    swapped.push(`container:${stCont.heroRigDrawCalls}dc`);
    await ev(`(() => {
      const t = window.__tts; const tr = t.truck;
      const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw);
      const rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
      t.setCamOverride(tr.x - rx * 15.2 - fx * 1.2, tr.y + 4.2, tr.z - rz * 15.2 - fz * 1.2, tr.x - fx * 3.4, tr.y + 2.1, tr.z - fz * 3.4);
    })()`);
    await shot("p3-view-05-trailer-container.jpg");
    await ev(`window.__tts.clearCamOverride()`);

    // STILL 6: Strapped-cargo Flatbed GLB on 台9線 Rift Valley (full rig centered!)
    await ev(`window.__tts.teleportToEdge('e_ta9_yuli_chishang', 0.42, 1); window.__tts.setTrailerVariant('flatbed'); window.__tts.setCamera('chase'); window.__tts.debugSetSim({speedKmh: 0, dmg: 0, cargoDmg: 0, handbrake: true}); document.getElementById('toast')?.style.setProperty('opacity', '0');`);
    await sleep(350);
    const stFlat = await st();
    swapped.push(`flatbed:${stFlat.heroRigDrawCalls}dc`);
    await ev(`(() => {
      const t = window.__tts; const tr = t.truck;
      const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw);
      const rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
      t.setCamOverride(tr.x + rx * 14.8 - fx * 0.6, tr.y + 4.8, tr.z + rz * 14.8 - fz * 0.6, tr.x - fx * 3.2, tr.y + 2.0, tr.z - fz * 3.2);
    })()`);
    await shot("p3-view-06-trailer-flatbed.jpg");
    await ev(`window.__tts.clearCamOverride()`);

    // STILL 7: Cement/Aggregate Tipper GLB climbing 台11甲 mountain pass (full rig centered!)
    await ev(`window.__tts.teleportToEdge('e_ta11a_west_climb', 0.55, 1); window.__tts.setTrailerVariant('tipper'); window.__tts.setCamera('chase'); window.__tts.debugSetSim({speedKmh: 0, dmg: 0, cargoDmg: 0, handbrake: true}); document.getElementById('toast')?.style.setProperty('opacity', '0');`);
    await sleep(350);
    const stTip = await st();
    swapped.push(`tipper:${stTip.heroRigDrawCalls}dc`);
    await ev(`(() => {
      const t = window.__tts; const tr = t.truck;
      const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw);
      const rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
      t.setCamOverride(tr.x - rx * 14.6 - fx * 1.0, tr.y + 5.0, tr.z - rz * 14.6 - fz * 1.0, tr.x - fx * 3.2, tr.y + 2.1, tr.z - fz * 3.2);
    })()`);
    await shot("p3-view-07-trailer-tipper.jpg");
    await ev(`window.__tts.clearCamOverride()`);

    check("All 4 GLB trailer variants swap cleanly with <= 25 hero rig draw calls",
      stCont.trailerVariant === "container" && stFlat.trailerVariant === "flatbed" && stTip.trailerVariant === "tipper" &&
      stCont.heroRigDrawCalls <= 25 && stFlat.heroRigDrawCalls <= 25 && stTip.heroRigDrawCalls <= 25,
      swapped.join(" | "));
  }

  // 2h. Multi-Layer Diesel Audio Bank & Ambience Telemetry Check (Coast vs 玉長隧道 Tunnel!)
  {
    await ev(`window.__tts.teleportToEdge('e_ta11_hualien_yanliao', 0.45, 1); window.__tts.debugSetSim({speedKmh: 65, handbrake: false})`);
    await sleep(600);
    const coastAudio = (await st()).audio;

    await ev(`window.__tts.teleportToEdge('e_ta30_yuchang_tunnel', 0.50, 1); window.__tts.debugSetSim({speedKmh: 55, handbrake: false})`);
    await sleep(600);
    const tunnelAudio = (await st()).audio;

    const wSum = coastAudio
      ? coastAudio.weights.idle + coastAudio.weights.low + coastAudio.weights.mid + coastAudio.weights.high
      : 0;
    check("Multi-layer diesel AudioEngine loads 12 WAV samples & drives coastal ocean / 玉長隧道 tunnel ambience",
      Boolean(
        coastAudio && tunnelAudio &&
        coastAudio.samplesLoaded === 12 &&
        Math.abs(wSum - 1.0) < 0.01 &&
        coastAudio.ambience.oceanGain > 0.05 &&
        tunnelAudio.ambience.tunnelGain > 0.25 &&
        tunnelAudio.ambience.oceanGain === 0
      ),
      `samples=${coastAudio?.samplesLoaded}/12 wSum=${wSum.toFixed(2)} coastOcean=${coastAudio?.ambience?.oceanGain?.toFixed(3)} tunnelGain=${tunnelAudio?.ambience?.tunnelGain?.toFixed(3)}`);
  }

  // 2i. Real /subpath/tts/ zero-404 asset integrity check!
  const requiredSubpathAssets = [
    "/models/coe-tractor.glb",
    "/models/coe-cab-interior.glb",
    "/assets/models/trailer-reefer.glb",
    "/assets/models/trailer-container.glb",
    "/assets/models/trailer-flatbed.glb",
    "/assets/models/trailer-tipper.glb",
    "/audio/engine-idle.wav",
    "/audio/engine-low.wav",
    "/audio/engine-mid.wav",
    "/audio/engine-high.wav",
    "/audio/air-horn.wav",
    "/audio/ocean-loop.wav",
  ];
  const missingAssets = requiredSubpathAssets.filter((a) => !loadedAssets.has(a));
  check("Subpath /subpath/tts/ serves all GLB & WAV assets with 0 HTTP 404s",
    http404s.length === 0 && missingAssets.length === 0,
    `404s=${http404s.length} missing=${missingAssets.join(",") || "none"} totalLoaded=${loadedAssets.size}`);

  check("Zero page/console errors across Low, Medium, High & all Phase-3 checks",
    pageErrors.length === 0, pageErrors.slice(0, 6).join(" | ") || "none");

  const summary = {
    passed: Object.values(results).filter((r) => r.pass).length,
    total: Object.keys(results).length,
    failures,
    telemetry,
    mirrorStatsHigh,
    http404s,
    pageErrors,
    results,
  };
  writeFileSync("/tmp/tts-phase3-verify.json", JSON.stringify(summary, null, 2));
  console.log(`\nSUMMARY: ${summary.passed}/${summary.total} checks passed (failures=${failures})`);
  if (failures > 0) process.exitCode = 1;
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { spawnSync("pkill", ["-9", "-f", PROFILE_DIR]); } catch { /* ignore */ }
  try { chrome.kill("SIGTERM"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
