// Headless verification harness for Taiwan Truck Simulator (Phase 0+1).
// Uses system Chrome via the DevTools Protocol (no extra deps) against a
// production preview server on port 4173 (never touches a dev server on
// 5173 that may be running for the owner). SwiftShader software WebGL:
// keyboard/pad/autopilot/camera paths are exercised for real through the
// game's own input paths; sim values are forced only via the documented
// test-only __tts.debugSetSim hook where a test says so.
//
// Usage: npm run build && node scripts/verify-headless.mjs
// Screenshots land in docs/screenshots/p0-*.jpg / p1-*.jpg.

import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";
import http from "node:http";

const BASE = process.env.TTS_URL || "http://127.0.0.1:4173/";
const CDP_PORT = 9333;
const SHOTS = new URL("../docs/screenshots/", import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

const results = {};
const pageErrors = [];
let failures = 0;
function check(name, cond, detail = "") {
  results[name] = { pass: !!cond, detail: String(detail) };
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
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
  ["preview", "--host", "127.0.0.1", "--port", "4173"],
  { cwd: new URL("..", import.meta.url).pathname, stdio: "ignore" });
const chrome = spawn("google-chrome", [
  "--headless=new", "--no-sandbox", "--disable-dev-shm-usage",
  "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
  "--ignore-gpu-blocklist", "--enable-webgl",
  `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=/tmp/tts-verify-profile-${Date.now()}`,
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
    await ev(`window.__tts.teleportToDepot(window.__tts.state().job.from)`);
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
    while (Date.now() - t0 < 360000) {
      s = await st();
      if (s.job.phase === "summary") break;
      await sleep(1200);
    }
    await ev(`window.__tts.setAutopilot(false)`);
    s = await st();
    cleanInfo = { gross: s.job.grossPay, net: s.job.netPay, cargoPen: s.job.cargoPenaltyNT, fatPen: s.job.fatiguePenaltyNT, fines: s.job.finesNT, money: s.money, lastFine: s.lastFine };
    check("autopilot clean delivery NET==gross",
      s.job.phase === "summary" && s.job.netPay === s.job.grossPay && s.job.grossPay > 0
      && s.job.cargoPenaltyNT === 0 && s.job.fatiguePenaltyNT === 0 && s.job.finesNT === 0,
      JSON.stringify(cleanInfo));
    check("clean delivery credits profile money by NET", s.money === 5000 + s.job.netPay, `money=${s.money} net=${s.job.netPay}`);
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
    const anchor105 = `(() => { const t = window.__tts; const cam = t.state().speedCameras.find(c => c.id === 'hwy-0'); const s = t.world.sampleAtFloat(cam.sampleIndex); t.truck.setPose(s.pos.x - s.perp.x*3.6, s.pos.z - s.perp.z*3.6, s.yaw); t.debugSetSim({speedKmh:105}); return true; })()`;
    await ev(anchor105);
    const t0 = Date.now(); let fineAt = 0;
    while (Date.now() - t0 < 120000) {
      const s = await st();
      if (s.jobFinesNT > 0) { fineAt = s.jobFinesNT; break; }
      await ev(anchor105);
      await sleep(300);
    }
    // stay fast a bit longer (still in the zone) — must not double-fine this pass
    for (let i = 0; i < 24; i++) { await ev(anchor105); await sleep(400); }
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
    await ev(`(() => { const t = window.__tts; t.teleportToService('fuel-roadside'); const sp = t.state().servicePoints.find(x => x.id === 'fuel-roadside'); t.setCamOverride(sp.x - 16, 8, sp.z - 16, sp.x, 2, sp.z); return true; })()`);
    await sleep(900);
    await shot("p1-fuel-station.jpg");
    await ev(`window.__tts.clearCamOverride()`);
    const before = await st();
    await keyDown("KeyE", "e", 69);
    const t0 = Date.now(); let after = before;
    while (Date.now() - t0 < 45000) {
      after = await st();
      if (after.fuelLitres > 320) break;
      await sleep(500);
    }
    await keyUp("KeyE", "e", 69);
    await sleep(400);
    after = await st();
    const litres = after.fuelLitres - before.fuelLitres;
    const spent = before.money - after.money;
    const expected = litres * 30;
    refuelInfo = { litres: +litres.toFixed(1), spent, expected: Math.round(expected) };
    check("refuel zone restores litres and deducts NT$30/L", litres > 80 && Math.abs(spent - expected) <= 90, JSON.stringify(refuelInfo));
  }

  // ---- collision damage (unloaded), then repair ---------------------------
  let dmgInfo = {};
  {
    await ev(`window.__tts.debugSetSim({fuel:350, dmg:0, cargoDmg:0, fatigue:0, money:5000, speedKmh:0}); window.__tts.setAutopilot(false)`);
    const pose = await ev(`(() => { const t = window.__tts; const d = t.world.depots[0]; const o = d.outward; const yaw = Math.atan2(o.x, o.z); t.truck.setPose(d.zoneCenter.x - o.x*10, d.zoneCenter.z - o.z*10, yaw); t.debugSetSim({speedKmh:50}); return true; })()`);
    const t0 = Date.now(); let s;
    while (Date.now() - t0 < 30000) {
      s = await st();
      if (s.truckDamagePct > 2) break;
      await sleep(400);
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
      await sleep(500);
    }
    await keyUp("KeyE", "e", 69);
    await sleep(300);
    s2 = await st();
    const spent = before.money - s2.money;
    const expected = before.truckDamagePct * 30;
    dmgInfo.repair = { fromPct: +before.truckDamagePct.toFixed(1), spent, expected: Math.round(expected) };
    check("hold-interact repair zeroes damage at NT$30/%", s2.truckDamagePct <= 0.05 && Math.abs(spent - expected) <= 90, JSON.stringify(dmgInfo.repair));
  }

  // ---- loaded collision -> cargo damage, dirty itemised delivery ----------
  let dirtyInfo = {};
  {
    await ev(`window.__tts.debugSetSim({fuel:350, dmg:0, cargoDmg:0, fatigue:0, speedKmh:0})`);
    await ev(`window.__tts.teleportToDepot(window.__tts.state().job.from)`);
    await waitFor(`window.__tts.state().job.phase === 'toDeliver'`, 60000, "cargo loaded");
    await ev(`(() => { const t = window.__tts; const d = t.world.depots[0]; const o = d.outward; const yaw = Math.atan2(o.x, o.z); t.truck.setPose(d.zoneCenter.x - o.x*10, d.zoneCenter.z - o.z*10, yaw); t.debugSetSim({speedKmh:50}); return true; })()`);
    const t0 = Date.now(); let s;
    while (Date.now() - t0 < 30000) {
      s = await st();
      if (s.cargoDamagePct > 0.5) break;
      await sleep(400);
    }
    dirtyInfo.cargoDamagePct = +(s?.cargoDamagePct ?? 0).toFixed(2);
    check("loaded collision raises cargo damage", (s?.cargoDamagePct ?? 0) > 0.5, `cargoDamage=${dirtyInfo.cargoDamagePct}% truck=${s?.truckDamagePct}%`);
    // stage the dirty delivery: realign on the road, fatigue 100% (debug), money snapshot
    await ev(`window.__tts.teleportToDepot(window.__tts.state().job.from); window.__tts.debugSetSim({fatigue:100, speedKmh:0})`);
    const moneyStart = (await st()).money;
    await ev(`window.__tts.setAutopilot(true)`);
    const t1 = Date.now(); let sEnd;
    while (Date.now() - t1 < 420000) {
      sEnd = await st();
      if (sEnd.job.phase === "summary") break;
      await sleep(1500);
    }
    await ev(`window.__tts.setAutopilot(false)`);
    sEnd = await st();
    const j = sEnd.job;
    dirtyInfo.delivery = { gross: j.grossPay, cargoPen: j.cargoPenaltyNT, fatPen: j.fatiguePenaltyNT, fines: j.finesNT, net: j.netPay, moneyStart, moneyEnd: sEnd.money, lastFine: sEnd.lastFine };
    check("itemised NET = gross - cargo - fatigue - fines (profile credited NET only)",
      sEnd.job.phase === "summary"
      && j.netPay === Math.max(0, j.grossPay - j.cargoPenaltyNT - j.fatiguePenaltyNT - j.finesNT)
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
      await sleep(500);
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

  const fin = await st().catch(() => null);
  check("zero page errors", pageErrors.length === 0, pageErrors.slice(0, 6).join(" | ") || "none");
  console.log("\n==== SUMMARY ====");
  console.log(JSON.stringify({
    failures,
    clean: cleanInfo, fine: fineInfo, refuel: refuelInfo, damage: dmgInfo, dirty: dirtyInfo,
    finalState: fin ? { money: fin.money, fuelLitres: fin.fuelLitres, deliveries: fin.job.deliveriesCompleted, fps: fin.fps, meshes: fin.meshes } : null,
    pageErrors: pageErrors.slice(0, 10),
  }, null, 2));
} catch (e) {
  failures++;
  console.error("HARNESS ERROR:", e?.message || e);
  try { console.log(JSON.stringify({ results, pageErrors: pageErrors.slice(0, 10) }, null, 2)); } catch {}
} finally {
  try { ws?.close(); } catch {}
  try { chrome.kill("SIGKILL"); } catch {}
  try { preview.kill("SIGKILL"); } catch {}
}
process.exit(failures ? 1 : 0);
