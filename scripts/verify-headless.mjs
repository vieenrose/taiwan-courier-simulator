// Headless verification harness for Taiwan Truck Simulator (Phase 0+1).
// Uses system Chrome via the DevTools Protocol (no extra deps) against a
// production preview server on port 4173 (never touches a dev server on
// 5173 that may be running for the owner). SwiftShader software WebGL:
// keyboard/pad/autopilot/camera paths are exercised for real through the
// game's own input paths; sim values are forced only via the documented
// test-only __tts.debugSetSim hook where a test says so.
//
// Usage: npm run build && node scripts/verify-headless.mjs
// Screenshots land in docs/screenshots/p0-*.jpg / p1-*.jpg / fix-steer-*.jpg
// (fix-steer-*: steering-direction regression — start / pressing-left /
// pressing-right mid-turn, captured in the screen-relative steer section).

import { spawn, spawnSync } from "node:child_process";
import { writeFileSync, mkdirSync, rmSync } from "node:fs";
import http from "node:http";

const PORT = Number(process.env.TTS_PORT || 4176);
const BASE = process.env.TTS_URL || `http://127.0.0.1:${PORT}/`;
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9336);
const SHOTS = process.env.WRITE_LEGACY_SHOTS === "1"
  ? new URL("../docs/screenshots/", import.meta.url).pathname
  : "/tmp/tts-headless-shots/";
mkdirSync(SHOTS, { recursive: true });

const results = {};
const pageErrors = [];
let failures = 0;
const T0_SCRIPT = Date.now();
function check(name, cond, detail = "") {
  results[name] = { pass: !!cond, detail: String(detail) };
  const el = ((Date.now() - T0_SCRIPT) / 1000).toFixed(1).padStart(5);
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

// ------------------------------------------------------------- servers
const preview = spawn("node_modules/.bin/vite",
  ["preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"],
  { cwd: new URL("..", import.meta.url).pathname, stdio: "ignore" });
const PROFILE_DIR = `/tmp/tts-verify-profile-${Date.now()}`;
const USE_SWIFTSHADER = process.env.TTS_SWIFTSHADER === "1";
const chrome = spawn("google-chrome", [
  "--headless=new", "--no-sandbox", "--disable-dev-shm-usage",
  "--use-gl=angle",
  ...(USE_SWIFTSHADER
    ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--enable-webgl"]
    : ["--use-angle=gl", "--enable-gpu"]),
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
      let b = ""; res.on("data", (d) => b += d); res.on("end", () => resolve(JSON.parse(b)));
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
  // page target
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
    const r = await S("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error("evaluate failed: " + JSON.stringify(r.exceptionDetails).slice(0, 400) + " expr: " + expr.slice(0, 120));
    return r.result?.value;
  };
  const st = () => ev("window.__tts ? window.__tts.state() : null");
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
  async function shot(name) {
    const r = await S("Page.captureScreenshot", { format: "jpeg", quality: 85 });
    writeFileSync(SHOTS + name, Buffer.from(r.data, "base64"));
    console.log("  screenshot:", name);
  }

  // Shared deterministic straight-road placement on the RoadGraph (right-hand lane,
  // chase camera snapped behind, standstill, no autopilot/pad leftovers).
  const placeOnStraightRoadExpr = `(() => { const t = window.__tts; const p = t.teleportToStraightRoad(); t.setCamera('chase'); try { t.snapCamera(); } catch (e) {} return { edgeId: p.edgeId, yaw: p.yaw, tx: p.x, tz: p.z }; })()`;

  const url = BASE + "?lowfx=1&start=1";
  console.log("navigating", url);
  await S("Page.navigate", { url });
  await waitFor("!!(window.__tts && window.__tts.state().started)", 60000, "game start");
  await sleep(1500);

  // ---- wrong-depot guard -------------------------------------------------
  {
    const s0 = await st();
    const wrongId = await ev(`window.__tts.state().depots.map(d=>d.id).find(id => id !== window.__tts.state().job.targetId)`);
    await ev(`window.__tts.teleportToDepot(${JSON.stringify(wrongId)})`);
    await ev(`window.__tts.debugSetSim({speedKmh:0})`);
    await sleep(3500);
    const s1 = await st();
    check("wrong-depot makes no progress", s1.job.phase === s0.job.phase && s1.job.deliveriesCompleted === s0.job.deliveriesCompleted,
      `phase ${s0.job.phase}->${s1.job.phase} at wrong depot ${wrongId}`);
  }

  // ---- keyboard drive ----------------------------------------------------
  {
    // Deterministic on-road start (straightest segment, lane centre) instead
    // of the depot spawn: that spawn sits 15 m off the centreline in the yard,
    // where the off-road speed cap (9 m/s top speed + heavy drag) makes the
    // original >15 km/h target unreachable and the result CPU-timing
    // dependent. The assertion itself is unchanged: >15 km/h within 30 s.
    await ev(placeOnStraightRoadExpr);
    await keyDown("KeyW", "w", 87);
    const t0 = Date.now();
    let ok = false, kmh = 0;
    while (Date.now() - t0 < 30000) {
      const s = await st(); kmh = Math.abs(s.truck.speedKmh);
      if (kmh > 15) { ok = true; break; }
      await sleep(500);
    }
    await keyUp("KeyW", "w", 87);
    check("keyboard W accelerates", ok, `speedKmh=${kmh.toFixed(1)}`);
    await keyDown("KeyS", "s", 83); await sleep(1800); await keyUp("KeyS", "s", 83);
  }

  // ---- simulated pad -------------------------------------------------------
  {
    await ev(`window.__tts.simulatePad({buttons:{7:0.65}})`);
    await sleep(600);
    const ps1 = await st();
    const thr = ps1.pad?.throttle ?? 0;
    await ev(`window.__tts.simulatePad({axes:[-0.8,0,0,0],buttons:{7:0.65}})`);
    await sleep(900);
    const ps2 = await st();
    await ev(`window.__tts.simulatePad(null)`);
    check("simulatePad RT throttle + stick steer", thr > 0.5 && Math.abs(ps2.pad?.steer ?? 0) > 0.1,
      `throttle=${thr} steer=${ps2.pad?.steer}`);
  }

  // ---- steering direction: SCREEN-relative sign (regression) -------------
  // Metric: screenTurnAngle = atan2(F1·R0, F1·F0), where F0/F1 are the truck's
  // unit forward (sin yaw, cos yaw) before/after steering and R0 is the
  // INITIAL chase-camera right vector (camera.getDirection(Vector3.Right()),
  // horizontal component). Positive = nose rotated toward camera-right =
  // screen-right; negative = screen-left. This is deliberately NOT raw yaw
  // delta: Babylon is left-handed, so camera-right happens to align with
  // increasing yaw, which is exactly how the original bug (steerLeft turning
  // screen-right) hid from yaw-only checks. Validated visually against the
  // Fugang road sign (placed on the road-outward side, seen screen-right).
  // Speed is preset via the documented debug hook (25 km/h) so the yaw rate
  // is useful immediately at SwiftShader frame rates; steering/throttle
  // themselves always go through the real keyboard/pad input paths.
  const steerResults = {};
  {
    const wrapAng = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
    const steerProbe = () => ev(`(() => { const t = window.__tts; const cam = t.camera; const truck = t.truck; const V = cam.position.constructor; let right = null; try { right = cam.getDirection(V.Right()); } catch (e) {} const s = t.state(); return { yaw: truck.yaw, steerAngle: truck.steerAngle, speedKmh: truck.speed * 3.6, fwd: { x: Math.sin(truck.yaw), z: Math.cos(truck.yaw) }, camRight: right ? { x: right.x, y: right.y, z: right.z } : null, wheelPivotY: truck.frontWheelPivots?.[0]?.rotation?.y ?? null, steeringSpinZ: truck.steeringSpin?.rotation?.z ?? null, padSteer: s.pad?.steer ?? null, cameraMode: s.cameraMode }; })()`);
    const screenTurn = (p0, p1) => {
      const R = p0.camRight; const rl = Math.hypot(R.x, R.z);
      const rx = R.x / rl, rz = R.z / rl;
      const dotR = p1.fwd.x * rx + p1.fwd.z * rz;
      const dotF = p1.fwd.x * p0.fwd.x + p1.fwd.z * p0.fwd.z;
      return { screenTurnAngle: Math.atan2(dotR, dotF), screenTurnSin: dotR, rawYawDelta: wrapAng(p1.yaw - p0.yaw) };
    };
    // placement shared with the keyboard-acceleration check (defined above)
    async function steerCase(name, setup, teardown, expectScreenSign, opts = {}) {
      const expectWheelSign = opts.expectWheelSign ?? expectScreenSign; // -1 left wheel, +1 right wheel (Babylon pivot rotation.y)
      await ev(placeOnStraightRoadExpr);
      await sleep(900);
      await ev(`window.__tts.debugSetSim({speedKmh:${opts.presetSpeedKmh ?? 25}, fuel:350, dmg:0, cargoDmg:0, fatigue:0})`);
      await sleep(500);
      const p0 = await steerProbe();
      await setup();
      const threshold = opts.threshold ?? 0.30;
      const t0 = Date.now(); let p1 = null, metric = null;
      while (Date.now() - t0 < 30000) {
        await sleep(350);
        const pm = await steerProbe();
        metric = screenTurn(p0, pm);
        if (Math.abs(metric.screenTurnAngle) >= threshold) { p1 = pm; break; }
      }
      if (!p1) { p1 = await steerProbe(); metric = screenTurn(p0, p1); }
      if (opts.shot) await fixShot(opts.shot); // keys still down: mid-turn frame
      await teardown();
      await sleep(300);
      const pass = !!p0.camRight && Math.sign(metric.screenTurnAngle) === expectScreenSign && Math.abs(metric.screenTurnAngle) >= 0.20
        && Math.sign(p1.steerAngle) === expectWheelSign && Math.sign(p1.wheelPivotY) === expectWheelSign
        && Math.sign(p1.steeringSpinZ) === -expectWheelSign
        && (opts.padSteerSign === undefined || Math.sign(p1.padSteer) === opts.padSteerSign);
      steerResults[name] = { ...metric, steerAngle: p1.steerAngle, wheelPivotY: p1.wheelPivotY, steeringSpinZ: p1.steeringSpinZ, padSteer: p1.padSteer };
      check(name, pass,
        `screenTurnAngle=${metric.screenTurnAngle.toFixed(3)} screenTurnSin=${metric.screenTurnSin.toFixed(3)} rawYawDelta=${metric.rawYawDelta.toFixed(3)} steerAngle=${p1.steerAngle.toFixed(3)} wheelPivotY=${p1.wheelPivotY.toFixed(3)} steeringSpinZ=${p1.steeringSpinZ.toFixed(3)} padSteer=${p1.padSteer} speedKmh=${p1.speedKmh.toFixed(1)}`);
      return steerResults[name];
    }
    const W = () => keyDown("KeyW", "w", 87);
    // Documentation camera for the fix-steer-*.jpg frames: a FIXED world
    // pose computed from the pre-steer placement (22 m behind, 4 m to the
    // vehicle's screen-left, 20 m up — high enough to see the cab past the
    // trailer — aimed 6 m ahead of the start pose), reused for all three
    // frames. A fixed camera is what makes the nose swing visible — a camera
    // that follows the truck's yaw keeps the truck in the same screen pose
    // and only rotates the scenery. Documentation only — every measured
    // check (screenTurnAngle, wheel/steering-wheel signs) uses the real
    // chase camera, and no camera or minimap mirroring is involved.
    let docPose = null;
    const fixShot = async (name) => {
      const p = docPose;
      const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw), rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
      await ev(`window.__tts.setCamOverride(${(p.tx - fx * 22 - rx * 4).toFixed(3)}, 20, ${(p.tz - fz * 22 - rz * 4).toFixed(3)}, ${(p.tx + fx * 6).toFixed(3)}, 1.5, ${(p.tz + fz * 6).toFixed(3)})`);
      await sleep(260);
      await shot(name);
      await ev(`window.__tts.clearCamOverride()`);
      await sleep(120);
    };
    // start frame (straight; fixed documentation camera)
    docPose = await ev(placeOnStraightRoadExpr); await sleep(900);
    await fixShot("fix-steer-start.jpg");
    await steerCase("steer screen-dir keyboard A (primary left) = screen-left", async () => { await W(); await keyDown("KeyA", "a", 65); }, async () => { await keyUp("KeyA", "a", 65); await keyUp("KeyW", "w", 87); }, -1, { shot: "fix-steer-pressing-left.jpg", threshold: 0.42 });
    await steerCase("steer screen-dir keyboard D (primary right) = screen-right", async () => { await W(); await keyDown("KeyD", "d", 68); }, async () => { await keyUp("KeyD", "d", 68); await keyUp("KeyW", "w", 87); }, 1, { shot: "fix-steer-pressing-right.jpg", threshold: 0.42 });
    await steerCase("steer screen-dir ArrowLeft = screen-left", async () => { await W(); await keyDown("ArrowLeft", "ArrowLeft", 37); }, async () => { await keyUp("ArrowLeft", "ArrowLeft", 37); await keyUp("KeyW", "w", 87); }, -1);
    await steerCase("steer screen-dir ArrowRight = screen-right", async () => { await W(); await keyDown("ArrowRight", "ArrowRight", 39); }, async () => { await keyUp("ArrowRight", "ArrowRight", 39); await keyUp("KeyW", "w", 87); }, 1);
    await steerCase("steer screen-dir pad stick left = screen-left", async () => { await ev(`window.__tts.simulatePad({axes:[-0.8,0,0,0],buttons:{7:0.7}})`); }, async () => { await ev(`window.__tts.simulatePad(null)`); }, -1, { padSteerSign: 1 });
    await steerCase("steer screen-dir pad stick right = screen-right", async () => { await ev(`window.__tts.simulatePad({axes:[0.8,0,0,0],buttons:{7:0.7}})`); }, async () => { await ev(`window.__tts.simulatePad(null)`); }, 1, { padSteerSign: -1 });
    await steerCase("steer screen-dir pad D-Pad left = screen-left", async () => { await ev(`window.__tts.simulatePad({axes:[0,0,0,0],buttons:{7:0.7,14:1}})`); }, async () => { await ev(`window.__tts.simulatePad(null)`); }, -1, { padSteerSign: 1 });
    await steerCase("steer screen-dir pad D-Pad right = screen-right", async () => { await ev(`window.__tts.simulatePad({axes:[0,0,0,0],buttons:{7:0.7,15:1}})`); }, async () => { await ev(`window.__tts.simulatePad(null)`); }, 1, { padSteerSign: -1 });
    // rebound steering keys (Phase 0 path): steerLeft -> KeyJ, steerRight -> KeyL, via the real Settings capture
    {
      await ev(`window.__tts.setPaused(true); document.querySelector('#bind-steerLeft').click()`);
      await keyDown("KeyJ", "j", 74); await keyUp("KeyJ", "j", 74); await sleep(250);
      await ev(`document.querySelector('#bind-steerRight').click()`);
      await keyDown("KeyL", "l", 76); await keyUp("KeyL", "l", 76); await sleep(250);
      await ev(`window.__tts.setPaused(false)`);
      const rb = await ev(`window.__tts.state().profile.keybinds.steerLeft + '/' + window.__tts.state().profile.keybinds.steerRight`);
      check("rebound steer binds capture KeyJ/KeyL", rb === "KeyJ/KeyL", rb);
    }
    await steerCase("steer screen-dir rebound KeyJ (steerLeft) = screen-left", async () => { await W(); await keyDown("KeyJ", "j", 74); }, async () => { await keyUp("KeyJ", "j", 74); await keyUp("KeyW", "w", 87); }, -1);
    await steerCase("steer screen-dir rebound KeyL (steerRight) = screen-right", async () => { await W(); await keyDown("KeyL", "l", 76); }, async () => { await keyUp("KeyL", "l", 76); await keyUp("KeyW", "w", 87); }, 1);
    {
      await ev(`window.__tts.setPaused(true); document.querySelector('#bind-steerLeft').click()`);
      await keyDown("KeyA", "a", 65); await keyUp("KeyA", "a", 65); await sleep(250);
      await ev(`document.querySelector('#bind-steerRight').click()`);
      await keyDown("KeyD", "d", 68); await keyUp("KeyD", "d", 68); await sleep(250);
      await ev(`window.__tts.setPaused(false)`); await sleep(300);
      const rb = await ev(`window.__tts.state().profile.keybinds.steerLeft + '/' + window.__tts.state().profile.keybinds.steerRight`);
      check("steer binds restored to KeyA/KeyD", rb === "KeyA/KeyD", rb);
    }
    // reverse is physical: left wheel angle, but heading mirrors (screen-right while reversing)
    await steerCase("steer reverse: A wheel-left but heading mirrors screen-right (physical)", async () => { await keyDown("KeyS", "s", 83); await keyDown("KeyA", "a", 65); }, async () => { await keyUp("KeyA", "a", 65); await keyUp("KeyS", "s", 83); }, 1, { expectWheelSign: -1, presetSpeedKmh: -18, threshold: 0.25 });
    await ev(`window.__tts.simulatePad(null); window.__tts.setCamera('chase'); window.__tts.debugSetSim({speedKmh:0})`);
    console.log("steer screenTurnAngles:", JSON.stringify(steerResults));
  }

  // ---- cab camera ----------------------------------------------------------
  {
    await ev(`window.__tts.setCamera('cab')`);
    await sleep(400);
    const s = await st();
    check("cab camera toggle", s.cameraMode === "cab", s.cameraMode);
    await ev(`window.__tts.setCamera('chase')`);
  }

  // ---- clean autopilot delivery (NET == gross) ----------------------------
  let cleanInfo = {};
  {
    await ev(`window.__tts.setAutopilot(false); window.__tts.debugSetSim({money:5000, fuel:350, dmg:0, cargoDmg:0, fatigue:0, speedKmh:0})`);
    await ev(`window.__tts.teleportToDepot(window.__tts.state().job.from)`);
    // if a previous job is mid-delivery the teleport target is still a valid road pose;
    // autopilot drives to pickup first when phase==toPickup, else straight to delivery.
    await ev(`window.__tts.setAutopilot(true); window.__tts.start()`);
    const t0 = Date.now();
    let s;
    let latN = 0, latSum = 0, latMax = 0;
    const latVals = [];
    while (Date.now() - t0 < 360000) {
      s = await st();
      if (s.job.phase === "summary") break;
      // In-lane metric for the open-road leg only. Depot yards sit 15 m off
      // the centreline by design (zoneCenter = roadPoint + outward*15) and the
      // autopilot leaves the lane inside its 80 m approach, so skip samples
      // within 150 m of ANY depot (pickup yard exit and delivery yard entry).
      // |road.lateral| is the distance from the road centreline; the autopilot
      // drives the 3.6 m lane offset and the paved half-width is 7 m, so an
      // inverted steer would blow past this within seconds.
      const nearDepot = s.depots.some((d) => Math.hypot(s.truck.x - d.x, s.truck.z - d.z) < 150);
      if (!nearDepot) {
        const l = Math.abs(s.road.lateral);
        latN++; latSum += l; latMax = Math.max(latMax, l); latVals.push(l);
      }
      await sleep(200);
    }
    await ev(`window.__tts.setAutopilot(false)`);
    s = await st();
    cleanInfo = { gross: s.job.grossPay, net: s.job.netPay, cargoPen: s.job.cargoPenaltyNT, fatPen: s.job.fatiguePenaltyNT, fines: s.job.finesNT, money: s.money, lastFine: s.lastFine };
    check("autopilot clean delivery NET==gross",
      s.job.phase === "summary" && s.job.netPay === s.job.grossPay && s.job.grossPay > 0
      && s.job.cargoPenaltyNT === 0 && s.job.fatiguePenaltyNT === 0 && s.job.finesNT === 0,
      JSON.stringify(cleanInfo));
    check("clean delivery credits profile money by NET", s.money === 5000 + s.job.netPay, `money=${s.money} net=${s.job.netPay}`);
    latVals.sort((a, b) => a - b);
    const latMean = latN ? latSum / latN : 0;
    const latP95 = latVals.length ? latVals[Math.min(latVals.length - 1, Math.floor(latVals.length * 0.95))] : 0;
    check("autopilot stays in lane on the open-road leg", latN >= 20 && latMean <= 6 && latMax <= 12,
      `mean|road.lateral|=${latMean.toFixed(2)} m p95=${latP95.toFixed(2)} m max=${latMax.toFixed(2)} m over ${latN} samples (lane centre 3.6 m, paved half-width 7 m)`);
    await sleep(600);
    await shot("p1-summary-clean.jpg");
    await ev(`window.__tts.nextJob()`);
    await sleep(400);
  }

  // ---- profile persistence across reload + settings/rebind ----------------
  {
    await ev(`window.__tts.debugSetSim({money:7777})`);
    await ev(`(() => { const v = document.querySelector('#setVolume'); v.value = '0.33'; v.dispatchEvent(new Event('input', {bubbles:true})); const f = document.querySelector('#setShowFps'); if (!f.checked) f.click(); return true; })()`);
    await sleep(300);
    const stored = await ev(`JSON.parse(localStorage.getItem('tts-profile-v1') || 'null')`);
    check("profile written to localStorage", !!stored && stored.money === 7777 && stored.settings.showFps === true,
      `money=${stored?.money} showFps=${stored?.settings?.showFps} volume=${stored?.settings?.volume}`);
    // rebind throttle to KeyI via the real Settings UI + a real key press
    await ev(`window.__tts.setPaused(true)`);
    await ev(`document.querySelector('#bind-throttle').click()`);
    await keyDown("KeyI", "i", 73); await keyUp("KeyI", "i", 73);
    await sleep(300);
    const bindAfter = await ev(`window.__tts.state().profile.keybinds.throttle`);
    check("keybind capture stores KeyboardEvent.code", bindAfter === "KeyI", bindAfter);
    await shot("p0-settings.jpg"); // settings panel (bindings + profile summary) before reload
    await ev(`window.__tts.setPaused(false); window.__tts.__reloadToken = true`);
    await S("Page.reload", {});
    // freshness token: the pre-reload document still has __tts until navigation commits
    await waitFor("!!(window.__tts && window.__tts.state().started && !window.__tts.__reloadToken)", 90000, "reload start");
    await sleep(800);
    const s = await st();
    check("profile persists across reload (money/settings/keybind)",
      s.money === 7777 && s.profile.settings.showFps === true && Math.abs(s.profile.settings.volume - 0.33) < 0.02
      && s.profile.keybinds.throttle === "KeyI" && s.fps >= 0,
      `money=${s.money} vol=${s.profile.settings.volume} fpsToggle=${s.profile.settings.showFps} bind=${s.profile.keybinds.throttle} fpsNow=${s.fps}`);
    await waitFor(`document.querySelector('#fpsCounter').style.display === 'block'`, 45000, "fps counter visible");
    check("FPS counter visible after reload", true, "");
    // restore throttle bind to KeyW and hide FPS for the remaining tests
    await ev(`window.__tts.setPaused(true); document.querySelector('#bind-throttle').click()`);
    await keyDown("KeyW", "w", 87); await keyUp("KeyW", "w", 87);
    await ev(`(() => { const f = document.querySelector('#setShowFps'); if (f.checked) f.click(); })(); window.__tts.setPaused(false)`);
    await sleep(300);
    const bb = await ev(`window.__tts.state().profile.keybinds.throttle`);
    check("keybind restored to KeyW", bb === "KeyW", bb);
  }

  // ---- speeding: exactly one fine per camera per pass ----------------------
  let fineInfo = {};
  {
    await ev(`window.__tts.setAutopilot(false); window.__tts.debugSetSim({money:5000, fuel:350, dmg:0, cargoDmg:0, fatigue:0})`);
    // Headless-simulated speeding: the truck is anchored at the camera
    // centre lane pose at a forced 105 km/h, re-posed every poll without
    // advancing (SwiftShader runs at ~4 fps => sim time is ~0.2x real
    // time, so free-driving out of the zone would exit before 2 sim-sec
    // of sustained speeding could elapse). The sustained->2s tracker
    // logic itself runs in the real game loop.
    const anchor105 = `(() => { const t = window.__tts; const cam = t.state().speedCameras.find(c => c.id === 'hwy-0'); const e = t.world.graph.getEdge(cam.edgeId); const s = t.world.graph.sampleEdgeAtS(e, cam.edgeS); t.world.ensureLoadedAround(s.x, s.z); t.truck.setPose(s.x + s.rx * 2.0, s.z + s.rz * 2.0, s.yaw); t.debugSetSim({speedKmh:105}); return true; })()`;
    await ev(anchor105);
    const t0 = Date.now(); let fineAt = 0;
    while (Date.now() - t0 < 120000) {
      const s = await st();
      if (s.jobFinesNT > 0) { fineAt = s.jobFinesNT; break; }
      await ev(anchor105);
      await sleep(300);
    }
    // stay fast a bit longer (still in the zone) — must not double-fine this pass
    for (let i = 0; i < 16; i++) { await ev(anchor105); await sleep(350); }
    const s2 = await st();
    await ev(`window.__tts.debugSetSim({speedKmh:0})`);
    fineInfo = { fineNT: fineAt, afterWait: s2.jobFinesNT, limit: s2.speedLimitKmh, lastFine: s2.lastFine };
    check("speeding >limit+10 sustained >2s creates exactly one fine",
      fineAt >= 1480 && fineAt <= 2600 && s2.jobFinesNT === fineAt,
      `fine=NT$${fineAt} (80-limit formula range 1480..2600) unchanged after +5s=${s2.jobFinesNT}`);
  }

  // ---- refuel at roadside station (litres up, money down NT$30/L) ---------
  let refuelInfo = {};
  {
    await ev(`window.__tts.debugSetSim({money:5000, fuel:200, dmg:0, fatigue:0, cargoDmg:0, speedKmh:0})`);
    // staged shot: roadside fuel station with prompt visible
    await ev(`(() => { const t = window.__tts; t.teleportToService('fuel-roadside'); const sp = t.state().servicePoints.find(x => x.id === 'fuel-roadside'); t.setCamOverride(sp.x - 16, sp.y + 8, sp.z - 16, sp.x, sp.y + 2, sp.z); return true; })()`);
    await sleep(900);
    await shot("p1-fuel-station.jpg");
    await ev(`window.__tts.clearCamOverride()`);
    const before = await st();
    await keyDown("KeyE", "e", 69);
    const t0 = Date.now(); let after = before;
    while (Date.now() - t0 < 45000) {
      after = await st();
      if (after.fuelLitres > 320) break;
      await sleep(200);
    }
    await keyUp("KeyE", "e", 69);
    await sleep(400);
    after = await st();
    const litres = after.fuelLitres - before.fuelLitres;
    const spent = before.money - after.money;
    // Phase-6: roadside stations charge their own per-station price (±12% of NT$30 base,
    // Eco-Driving discount applied) — the debug state exposes the effective price.
    const stationPrice = before.servicePoints.find((x) => x.id === "fuel-roadside")?.fuelPriceNTperLitre ?? 30;
    const expected = litres * stationPrice;
    refuelInfo = { litres: +litres.toFixed(1), spent, expected: Math.round(expected), stationPrice };
    check("refuel zone restores litres and deducts the station fuel price/L", litres > 80 && Math.abs(spent - expected) <= 90, JSON.stringify(refuelInfo));
  }

  // ---- collision damage (unloaded), then repair ---------------------------
  let dmgInfo = {};
  {
    await ev(`window.__tts.debugSetSim({fuel:350, dmg:0, cargoDmg:0, fatigue:0, money:5000, speedKmh:0}); window.__tts.setAutopilot(false)`);
    const pose = await ev(`(() => { const t = window.__tts; const d = t.world.depots[0]; const o = d.outward, tg = d.tangent; const yaw = Math.atan2(o.x, o.z); t.truck.setPose(d.zoneCenter.x + tg.x*(-11) + o.x*(-8), d.zoneCenter.z + tg.z*(-11) + o.z*(-8), yaw); t.debugSetSim({speedKmh:50}); return true; })()`);
    const t0 = Date.now(); let s;
    while (Date.now() - t0 < 30000) {
      s = await st();
      if (s.truckDamagePct > 2) break;
      await sleep(150);
    }
    dmgInfo.impactTruckDamagePct = +(s?.truckDamagePct ?? 0).toFixed(2);
    check("forced collision raises truck damage", (s?.truckDamagePct ?? 0) > 2, `truckDamage=${dmgInfo.impactTruckDamagePct}% cargo=${s?.cargoDamagePct}%`);
    // HUD damage shot at the depot service point, then hold-E repair
    await ev(`window.__tts.teleportToService('svc-hualien'); window.__tts.debugSetSim({speedKmh:0})`);
    await sleep(700);
    await shot("p1-service-hud.jpg");
    const before = await st();
    await keyDown("KeyE", "e", 69);
    const t1 = Date.now(); let s2 = before;
    while (Date.now() - t1 < 45000) {
      s2 = await st();
      if (s2.truckDamagePct <= 0.05) break;
      await sleep(200);
    }
    await keyUp("KeyE", "e", 69);
    await sleep(300);
    s2 = await st();
    const spent = before.money - s2.money;
    const repairRate = s2.simConfig?.repairPriceNTperPct ?? 45;
    const expected = before.truckDamagePct * repairRate;
    dmgInfo.repair = { fromPct: +before.truckDamagePct.toFixed(1), spent, expected: Math.round(expected), rate: repairRate };
    check(`hold-interact repair zeroes damage at NT$${repairRate}/%`, s2.truckDamagePct <= 0.05 && Math.abs(spent - expected) <= 90, JSON.stringify(dmgInfo.repair));
  }

  // ---- loaded collision -> cargo damage, dirty itemised delivery ----------
  let dirtyInfo = {};
  {
    await ev(`window.__tts.debugSetSim({fuel:350, dmg:0, cargoDmg:0, fatigue:0, speedKmh:0})`);
    await ev(`window.__tts.teleportToDepot(window.__tts.state().job.from)`);
    await waitFor(`window.__tts.state().job.phase === 'toDeliver'`, 60000, "cargo loaded");
    await ev(`(() => { const t = window.__tts; const d = t.world.depots[0]; const o = d.outward, tg = d.tangent; const yaw = Math.atan2(o.x, o.z); t.truck.setPose(d.zoneCenter.x + tg.x*(-11) + o.x*(-8), d.zoneCenter.z + tg.z*(-11) + o.z*(-8), yaw); t.debugSetSim({speedKmh:50}); return true; })()`);
    const t0 = Date.now(); let s;
    while (Date.now() - t0 < 30000) {
      s = await st();
      if (s.cargoDamagePct > 0.5) break;
      await sleep(150);
    }
    dirtyInfo.cargoDamagePct = +(s?.cargoDamagePct ?? 0).toFixed(2);
    check("loaded collision raises cargo damage", (s?.cargoDamagePct ?? 0) > 0.5, `cargoDamage=${dirtyInfo.cargoDamagePct}% truck=${s?.truckDamagePct}%`);
    // stage the dirty delivery: position 260m before destination depot on the RoadGraph so autopilot completes delivery cleanly, fatigue 100%
    await ev(`(() => { const t = window.__tts; const toId = t.state().job.to; t.teleportNearDepot(toId, 260); t.debugSetSim({fatigue:100, speedKmh:0}); })()`);
    const moneyStart = (await st()).money;
    await ev(`window.__tts.setAutopilot(true)`);
    const t1 = Date.now(); let sEnd;
    while (Date.now() - t1 < 420000) {
      sEnd = await st();
      if (sEnd.job.phase === "summary") break;
      await sleep(400);
    }
    await ev(`window.__tts.setAutopilot(false)`);
    sEnd = await st();
    const j = sEnd.job;
    dirtyInfo.delivery = { gross: j.grossPay, cargoPen: j.cargoPenaltyNT, fatPen: j.fatiguePenaltyNT, fines: j.finesNT, claim: j.damageClaimNT, net: j.netPay, moneyStart, moneyEnd: sEnd.money, lastFine: sEnd.lastFine };
    // Phase-6 settlement adds a cargo-damage CLAIM line on top of the %-of-pay penalty;
    // NET identity now includes it (strict equality retained).
    check("itemised NET = gross - cargo - fatigue - fines - claim (profile credited NET only)",
      sEnd.job.phase === "summary"
      && j.netPay === Math.max(0, j.grossPay - j.cargoPenaltyNT - j.fatiguePenaltyNT - j.finesNT - (j.damageClaimNT ?? 0))
      && j.fatiguePenaltyNT === Math.round(j.grossPay * 0.10)
      && sEnd.money === moneyStart + j.netPay,
      JSON.stringify(dirtyInfo.delivery));
    await sleep(600);
    await shot("p1-summary-itemised.jpg");
    await ev(`window.__tts.nextJob()`);
    await sleep(400);
  }

  // ---- fatigue: HUD/vignette shot at 90%, rest zone returns it to 0 -------
  {
    await ev(`window.__tts.debugSetSim({fuel:210, dmg:0, cargoDmg:0, fatigue:90, money:5000, speedKmh:0})`);
    await ev(`window.__tts.teleportToService('svc-hualien')`);
    await sleep(900);
    await shot("p1-hud-fuel-fatigue.jpg");
    const s90 = await st();
    check("fatigue debug-set to 90% shows in state/HUD", Math.abs(s90.fatiguePct - 90) < 0.5, `fatigue=${s90.fatiguePct}`);
    await ev(`window.__tts.debugSetSim({fuel:350})`);
    await keyDown("KeyE", "e", 69);
    const t0 = Date.now(); let s;
    while (Date.now() - t0 < 60000) {
      s = await st();
      if (s.fatiguePct < 1) break;
      await sleep(200);
    }
    await keyUp("KeyE", "e", 69);
    check("rest zone (hold interact ~4s) returns fatigue to ~0", (s?.fatiguePct ?? 99) < 1, `fatigue=${s?.fatiguePct}`);
  }

  // ---- photo mode -----------------------------------------------------------
  {
    await ev(`window.__tts.teleportToDepot('hualien'); window.__tts.debugSetSim({speedKmh:0})`);
    await ev(`window.__tts.togglePhotoMode(true)`);
    await sleep(700);
    const on = await st();
    await shot("p1-photo-mode.jpg");
    const snapOk = await ev(`(() => { try { window.__tts.snapshot(); return true; } catch { return false; } })()`);
    await ev(`window.__tts.togglePhotoMode(false)`);
    await sleep(300);
    const off = await st();
    check("photo mode toggles clean HUD + snapshot hook runs", on.photoMode === true && snapOk === true && off.photoMode === false,
      `on=${on.photoMode} snapshot=${snapOk} off=${off.photoMode}`);
  }

  // ---- Phase-0 pipeline, spatial & drivetrain regression assertions ---------
  {
    const s0 = await st();
    check("Phase-0 glbLoadedCount >= 1", s0.glbLoadedCount >= 1, `glb=${s0.glbLoadedCount} instances=${s0.glbInstanceCount}`);
    check("Phase-1 materials < 90", s0.materials < 90, `materials=${s0.materials}`);
    check("Phase-1 Low drawCalls < 350", s0.drawCalls < 350, `drawCalls=${s0.drawCalls}`);

    await ev(`window.__tts.debugSetSim({speedKmh: 0})`);
    await sleep(200);
    const sn = await st();
    check("Phase-0 Neutral RPM in [600, 700] when stopped",
      sn.truck.gear === "N" && sn.truck.rpm >= 600 && sn.truck.rpm <= 700,
      `gear=${sn.truck.gear} rpm=${sn.truck.rpm}`);

    // LHD cab camera check (-X)
    await ev(`window.__tts.setCamera('cab')`);
    await sleep(250);
    const cabLocalX = await ev(`(() => {
      const t = window.__tts;
      const dx = t.camera.position.x - t.truck.x, dz = t.camera.position.z - t.truck.z;
      return dx * Math.cos(t.truck.yaw) - dz * Math.sin(t.truck.yaw);
    })()`);
    check("Phase-0 LHD cab camera on vehicle -X", cabLocalX < -0.5 && cabLocalX > -0.75, `localX=${cabLocalX.toFixed(3)}`);
    await ev(`window.__tts.setCamera('chase')`);

    // #navArrow left/right sign check (open inland point (0, 0), zero colliders, pure yaw check)
    await ev(`(() => { const t = window.__tts, tgt = t.jobs.getState().targetDepot.zoneCenter; const b = Math.atan2(tgt.x, tgt.z); t.truck.setPose(0, 0, b - Math.PI / 2); })()`);
    await sleep(180);
    const degR = await ev(`parseFloat((document.getElementById('navArrow').style.transform.match(/rotate\\(([\\-0-9.]+)deg\\)/) || [])[1])`);
    await ev(`(() => { const t = window.__tts, tgt = t.jobs.getState().targetDepot.zoneCenter; const b = Math.atan2(tgt.x, tgt.z); t.truck.setPose(0, 0, b + Math.PI / 2); })()`);
    await sleep(180);
    const degL = await ev(`parseFloat((document.getElementById('navArrow').style.transform.match(/rotate\\(([\\-0-9.]+)deg\\)/) || [])[1])`);
    check("Phase-0 #navArrow matches target right (+90) and left (-90)",
      Math.abs(degR - 90) < 2 && Math.abs(degL + 90) < 2, `right=${degR} left=${degL}`);
  }

  const fin = await st().catch(() => null);
  check("zero page errors", pageErrors.length === 0, pageErrors.slice(0, 6).join(" | ") || "none");
  console.log("\n==== SUMMARY ====");
  console.log(JSON.stringify({
    failures,
    passed: Object.values(results).filter((r) => r.pass).length,
    total: Object.keys(results).length,
    clean: cleanInfo, fine: fineInfo, refuel: refuelInfo, damage: dmgInfo, dirty: dirtyInfo,
    finalState: fin ? { money: fin.money, fuelLitres: fin.fuelLitres, deliveries: fin.job.deliveriesCompleted, fps: fin.fps, meshes: fin.meshes, materials: fin.materials, drawCalls: fin.drawCalls, glbLoadedCount: fin.glbLoadedCount } : null,
    pageErrors: pageErrors.slice(0, 10),
  }, null, 2));
} catch (e) {
  failures++;
  console.error("HARNESS ERROR:", e?.message || e);
  try { console.log(JSON.stringify({ results, pageErrors: pageErrors.slice(0, 10) }, null, 2)); } catch {}
} finally {
  try { ws?.close(); } catch {}
  try { spawnSync("pkill", ["-9", "-f", PROFILE_DIR]); } catch {}
  try { chrome.kill("SIGKILL"); } catch {}
  try { preview.kill("SIGKILL"); } catch {}
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch {}
}
process.exit(failures ? 1 : 0);
