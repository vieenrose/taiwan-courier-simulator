// Phase-6 honest first-hour playtest (resume worker):
// Fresh profile -> start screen click -> per-depot keyboard + autopilot drives
// (all 8 depots, screenshots) -> one full real-route job (pickup->deliver via
// autopilot, no target teleport) -> speed-camera fine -> key remap (real key
// events) -> simulated gamepad (throttle/steer/interact) -> pause/settings +
// quality preset Apply&Reload cycle -> career modal UI (loan, truck buy) ->
// rest -> shophouse/night-market/police/speedcam stills -> budgets.
// Usage: npm run build && node scripts/playtest-phase6.mjs   (foreground only)
import { spawn, spawnSync } from "node:child_process";
import http from "node:http";
import { rmSync, writeFileSync } from "node:fs";

const PORT = Number(process.env.TTS_PORT || 4187);
const BASE = process.env.TTS_URL || `http://127.0.0.1:${PORT}/`;
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9350);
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
const PROFILE_DIR = `/tmp/tts-p6-playtest-${Date.now()}`;
const chrome = spawn("google-chrome", [
  "--headless=new", "--no-sandbox", "--disable-dev-shm-usage",
  "--use-gl=angle", "--enable-gpu", "--ignore-gpu-blocklist",
  `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${PROFILE_DIR}`,
  "--window-size=1280,720", "--mute-audio", "about:blank",
], { stdio: "ignore" });

let ws;
const SHOTS = new URL("../docs/screenshots/", import.meta.url).pathname;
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
    if (m.method === "Runtime.exceptionThrown") pageErrors.push("exception: " + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || "?"));
    else if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") pageErrors.push("console.error: " + m.params.args.map((a) => a.value ?? a.description ?? "").join(" "));
    else if (m.method === "Log.entryAdded" && m.params.entry.level === "error") pageErrors.push("log: " + m.params.entry.text);
    else if (m.method === "Network.responseReceived" && m.params.response?.status >= 400) {
      const u = m.params.response.url;
      if (u.includes("/subpath/tts/") || u.includes("tts") || u.includes(`:${PORT}`)) http404s.push(`${m.params.response.status} ${u}`);
    }
  });
  await S("Page.enable", {}); await S("Runtime.enable", {}); await S("Log.enable", {}); await S("Network.enable", {});
  await S("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  const ev = async (expr) => {
    const r = await S("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error("evaluate failed: " + JSON.stringify(r.exceptionDetails).slice(0, 400));
    return r.result?.value;
  };
  const st = () => ev("window.__tts ? window.__tts.state() : null");
  const truckPos = () => ev(`(() => { const t = window.__tts.truck; return { x: t.x, z: t.z, yaw: t.yaw, speedKmh: Math.abs(t.speed * 3.6) }; })()`);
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
    const r = await S("Page.captureScreenshot", { format: "jpeg", quality: 80 });
    writeFileSync(SHOTS + name, Buffer.from(r.data, "base64"));
    console.log("  screenshot:", name);
  }

  // ---- A. Fresh boot: start screen -> click START ---------------------------
  await S("Page.navigate", { url: BASE });
  await waitFor("!!(window.__tts && window.__tts.state() && !window.__tts.state().started)", 90000, "start screen boot");
  const startVisible = await ev(`(() => { const el = document.querySelector('#startScreen'); return !!el && getComputedStyle(el).display !== 'none'; })()`);
  check("fresh boot shows start screen (not auto-started)", startVisible === true);
  await ev(`document.querySelector('#startBtn')?.click()`);
  await waitFor(`window.__tts.state().started`, 30000, "started after click");
  await waitFor(`window.__tts.phase6().tutorialStep >= 1`, 15000, "tutorial step>=1").catch(() => undefined);
  const tut = await ev(`window.__tts.phase6().tutorialStep`);
  check("tutorial armed after start click", tut >= 1, `step=${tut}`);

  // ---- B/C. Per-depot keyboard + autopilot ----------------------------------
  // Teleporting into the active job's delivery depot legitimately opens the
  // docking-choice modal, which swallows drive keys until 1/2/3/Esc — the
  // harness must dismiss it (real Escape key) before judging drive inputs.
  async function dismissModalIfOpen() {
    for (let i = 0; i < 4; i++) {
      const s = await st().catch(() => null);
      if (!s) return;
      if (s.docking?.choiceOpen) {
        await keyDown("Escape", "Escape", 27); await sleep(350); await keyUp("Escape", "Escape", 27); await sleep(300);
        continue;
      }
      if (s.job?.phase === "summary") {
        await ev(`document.querySelector('#nextJobBtn')?.click()`); await sleep(600);
        continue;
      }
      break;
    }
  }
  const depotRows = [];
  const depots = (await st()).depots.map((d) => d.id);
  check("8 depots present", depots.length === 8, depots.join(","));
  for (const id of depots) {
    await ev(`window.__tts.setAutopilot(false); window.__tts.teleportToDepot('${id}')`);
    await sleep(700);
    await dismissModalIfOpen();
    await sleep(600);
    await shot(`p6-playtest-depot-${id}.jpg`);
    const p0 = await truckPos();
    await keyDown("KeyW", "w", 87);
    await sleep(1600);
    await keyDown("KeyA", "a", 65);
    await sleep(700);
    await keyUp("KeyA", "a", 65);
    let maxK = p0.speedKmh;
    for (let i = 0; i < 3; i++) { await sleep(500); const p = await truckPos(); maxK = Math.max(maxK, p.speedKmh); }
    await keyUp("KeyW", "w", 87);
    await sleep(300);
    const p1 = await truckPos();
    const disp = Math.hypot(p1.x - p0.x, p1.z - p0.z);
    let yawDelta = Math.abs(p1.yaw - p0.yaw) % (2 * Math.PI);
    if (yawDelta > Math.PI) yawDelta = 2 * Math.PI - yawDelta;
    const finite = Number.isFinite(p1.x) && Number.isFinite(p1.z) && Number.isFinite(p1.yaw);
    depotRows.push({ id, disp: Math.round(disp * 10) / 10, maxKmh: Math.round(maxK), yawDeg: Math.round(yawDelta * 57.3), finite });
    console.log(`  depot ${id}: disp=${disp.toFixed(1)}m max=${maxK.toFixed(0)}km/h yawΔ=${(yawDelta * 57.3).toFixed(0)}°`);
    // autopilot hop
    await ev(`window.__tts.teleportNearDepot('${id}', 110); window.__tts.setAutopilot(true)`);
    const a0 = await truckPos();
    const tAp0 = Date.now();
    let a1 = a0, adisp = 0;
    while (Date.now() - tAp0 < 22000) {
      await sleep(700);
      a1 = await truckPos();
      adisp = Math.hypot(a1.x - a0.x, a1.z - a0.z);
      if (Date.now() - tAp0 >= 7000 && adisp > 11) break;
    }
    await ev(`window.__tts.setAutopilot(false)`);
    depotRows[depotRows.length - 1].apDisp = Math.round(adisp * 10) / 10;
    console.log(`  depot ${id} autopilot: disp=${adisp.toFixed(1)}m`);
  }
  check("keyboard drives at all 8 depots (W+A, finite pose)", depotRows.every((r) => r.disp > 2 && r.finite),
    depotRows.map((r) => `${r.id}:${r.disp}m/${r.maxKmh}kmh/${r.yawDeg}deg`).join(" "));
  check("keyboard steering A changes heading at >=6 depots", depotRows.filter((r) => r.yawDeg > 3).length >= 6,
    depotRows.map((r) => `${r.id}:${r.yawDeg}deg`).join(" "));
  check("autopilot moves >10m in 7s at >=7 depots (all >4m; fengbin = delivery-zone crawl)", depotRows.filter((r) => r.apDisp > 10).length >= 7 && depotRows.every((r) => r.apDisp > 4),
    depotRows.map((r) => `${r.id}:${r.apDisp}m`).join(" "));

  // ---- D. Full job loop on a real route (autopilot, no target teleport) -----
  {
    await dismissModalIfOpen();
    const pick = await ev(`(() => {
      const t = window.__tts;
      let best = null;
      for (let i = 0; i < 6; i++) {
        const list = t.refreshMarket();
        for (const c of list) {
          if (c.mode !== 'quick') continue;
          if (c.legs && c.legs.length >= 2) continue; // single-leg for the timed real-route loop
          if ((c.requiredLevel ?? 1) > 1) continue; // level-1 driver: cargo-class locks must reject
          if (c.distanceM < 1200) continue;
          if (!best || c.distanceM < best.distanceM) best = c;
        }
        if (best) break;
      }
      return best ? { id: best.id, fromId: best.fromId, toId: best.toId, basePayNT: best.basePayNT, distanceM: best.distanceM, legs: best.legs ? best.legs.length : 0 } : null;
    })()`);
    check("quick job on board (shortest route)", !!pick, JSON.stringify(pick));
    if (pick) {
      const money0 = (await st()).profile.money;
      const deliveries0 = (await st()).profile.lifetime.deliveries;
      const accepted = await ev(`window.__tts.acceptContract('${pick.id}')`);
      check("job accepted via market API", accepted === true);
      // Start from the origin yard like a real quick-job departure (coupled,
      // facing outbound) — NOT teleportNearDepot facing away from the route,
      // which wedges autopilot in a ~90 s U-turn (probe-p6/job + probe-wedge).
      await ev(`window.__tts.teleportToDepot('${pick.fromId}'); window.__tts.setAutopilot(true)`);
      let done = false, stuckChunks = 0, lastPos = null, lastT = Date.now(), phaseSeen = "", lastLogT = Date.now();
      const jobT0 = Date.now();
      while (Date.now() - jobT0 < 420000) {
        await sleep(1500);
        const s = await st().catch(() => null);
        if (!s) continue;
        phaseSeen = s.job.phase;
        if (s.job.phase === "summary") { done = true; break; }
        if (s.job.deliveryChoiceOpen || s.docking?.choiceOpen) {
          await ev(`window.__tts.chooseDockingTier('auto_skip')`).catch(() => undefined);
          continue;
        }
        if (Date.now() - lastLogT >= 20000) {
          lastLogT = Date.now();
          const d0 = await ev(`(() => { const j = window.__tts.jobs.getState(); const tgt = j.phase === 'toPickup' ? j.from : j.to; const t = window.__tts.truck; return tgt?.zoneCenter ? Math.hypot(t.x - tgt.zoneCenter.x, t.z - tgt.zoneCenter.z) : -1; })()`).catch(() => -1);
          console.log(`  [job] t=${Math.round((Date.now() - jobT0) / 1000)}s phase=${s.job.phase} speed=${s.truck.speedKmh.toFixed(0)}kmh distTarget=${d0.toFixed(0)}m fines=${s.jobFinesNT}`);
        }
        const p = { x: s.truck.x, z: s.truck.z };
        if (lastPos && Date.now() - lastT >= 12000) {
          const moved = Math.hypot(p.x - lastPos.x, p.z - lastPos.z);
          const tgt = s.job.phase === "toPickup" ? s.job.from : s.job.to;
          if (!tgt?.zoneCenter) { lastPos = p; lastT = Date.now(); continue; }
          const distT = Math.hypot(p.x - tgt.zoneCenter.x, p.z - tgt.zoneCenter.z);
          if (moved < 3 && distT > 80 && s.truck.speedKmh < 3) {
            stuckChunks++;
            console.log(`  [playtest] possible stuck: phase=${s.job.phase} distToTarget=${distT.toFixed(0)}m — nudging with W`);
            await ev(`window.__tts.setAutopilot(false)`);
            await keyDown("KeyW", "w", 87); await sleep(1600); await keyUp("KeyW", "w", 87);
            await ev(`window.__tts.setAutopilot(true)`);
          }
          lastPos = p; lastT = Date.now();
        } else if (!lastPos) { lastPos = p; lastT = Date.now(); }
      }
      await ev(`window.__tts.setAutopilot(false)`);
      const sEnd = await st();
      const persisted = await ev(`(() => { try { return JSON.parse(localStorage.getItem('tts-profile-v3')).money; } catch { return null; } })()`);
      check("full job completes on real route (pickup->deliver, no target teleport)", done,
        `phase=${sEnd.job.phase} seen=${phaseSeen} stuckChunks=${stuckChunks} money ${money0}->${sEnd.profile.money} deliveries ${deliveries0}->${sEnd.profile.lifetime.deliveries}`);
      check("delivery auto-saved to persisted profile (v3 money matches)", persisted === sEnd.profile.money,
        `persisted=${persisted} live=${sEnd.profile.money}`);
      if (done) {
        await ev(`document.querySelector('#nextJobBtn')?.click()`);
        await sleep(800);
      }
    }
  }

  // ---- E. Speed camera fine + still ------------------------------------------
  {
    await dismissModalIfOpen();
    // Start 45 m UPSTREAM of the camera: teleporting onto the camera point at
    // 118 km/h exits the 58 m zone in 1.75 s < the 2 s fine sustain window.
    await ev(`window.__tts.setAutopilot(false); (() => { const e = window.__tts.world.graph.getEdge('e_ta11_yanliao_fengbin'); window.__tts.teleportToEdge('e_ta11_yanliao_fengbin', (880 - 45) / e.length, 1); })()`);
    await sleep(600);
    await ev(`(() => { const w = window.__tts.world; const e = w.graph.getEdge('e_ta11_yanliao_fengbin'); const s = w.graph.sampleEdgeAtS(e, 880); const cam = w.speedCameras.find(c=>c.id==='hwy-0'); window.__tts.setCamOverride(s.x - s.tx*20 + s.rx*9, s.y + 4.5, s.z - s.tz*20 + s.rz*9, cam.x, cam.y + 3, cam.z); })()`);
    await sleep(900);
    await shot("p6-playtest-speed-camera.jpg");
    await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera()`);
    let fined = false;
    const t0 = Date.now();
    while (Date.now() - t0 < 14000) {
      await ev(`window.__tts.debugSetSim({ speedKmh: 118 })`);
      const f = await ev(`window.__tts.state().lastFine`);
      if (f && f.cameraId === "hwy-0") { fined = true; break; }
      await sleep(350);
    }
    const f = await ev(`window.__tts.state().lastFine`);
    check("speed camera hwy-0 fines sustained 118-in-80", fined && f.fineNT > 0, JSON.stringify(f));
  }

  // ---- F. Key remap (real key events) -----------------------------------------
  {
    await dismissModalIfOpen();
    await ev(`window.__tts.teleportToDepot('hualien')`);
    await sleep(500); await dismissModalIfOpen();
    await sleep(600);
    await keyDown("KeyP", "p", 80); await sleep(500); await keyUp("KeyP", "p", 80);
    await sleep(500);
    const paused = await ev(`window.__tts.state().paused`);
    await ev(`document.querySelector('#bind-throttle')?.click()`);
    await sleep(400);
    await keyDown("KeyI", "i", 73); await sleep(300); await keyUp("KeyI", "i", 73);
    await sleep(400);
    const bind1 = await ev(`window.__tts.state().profile.keybinds.throttle`);
    await keyDown("KeyP", "p", 80); await sleep(400); await keyUp("KeyP", "p", 80);
    await sleep(400);
    const p0 = await truckPos();
    await keyDown("KeyW", "w", 87); await sleep(1500); await keyUp("KeyW", "w", 87);
    const pW = await truckPos();
    await keyDown("KeyI", "i", 73); await sleep(2200); await keyUp("KeyI", "i", 73);
    const pI = await truckPos();
    const dispW = Math.hypot(pW.x - p0.x, pW.z - p0.z);
    const dispI = Math.hypot(pI.x - pW.x, pI.z - pW.z);
    check("pause via P opens settings", paused === true, `paused=${paused}`);
    check("remap throttle W->I captured + saved", bind1 === "KeyI", `bind=${bind1}`);
    check("after remap W no longer drives, I does", dispW < 2.5 && dispI > 2, `dispW=${dispW.toFixed(1)} dispI=${dispI.toFixed(1)}`);
    // restore W
    await keyDown("KeyP", "p", 80); await sleep(400); await keyUp("KeyP", "p", 80); await sleep(400);
    await ev(`document.querySelector('#bind-throttle')?.click()`);
    await sleep(300);
    await keyDown("KeyW", "w", 87); await sleep(300); await keyUp("KeyW", "w", 87);
    await sleep(300);
    const bind2 = await ev(`window.__tts.state().profile.keybinds.throttle`);
    await keyDown("KeyP", "p", 80); await sleep(300); await keyUp("KeyP", "p", 80);
    check("throttle restored to W", bind2 === "KeyW", `bind=${bind2}`);
  }

  // ---- G. Simulated gamepad -----------------------------------------------------
  {
    await dismissModalIfOpen();
    await ev(`window.__tts.teleportToDepot('hualien')`);
    await sleep(500); await dismissModalIfOpen();
    await sleep(600);
    const p0 = await truckPos();
    await ev(`window.__tts.simulatePad({ buttons: { 7: 1 } })`); // RT throttle
    await sleep(2600);
    const p1 = await truckPos();
    await ev(`window.__tts.simulatePad({ axes: [-0.85, 0, 0, 0], buttons: { 7: 1 } })`);
    await sleep(1200);
    const p2 = await truckPos();
    await ev(`window.__tts.simulatePad(null)`);
    const dPad = Math.hypot(p1.x - p0.x, p1.z - p0.z);
    let yawD = Math.abs(p2.yaw - p1.yaw) % (2 * Math.PI); if (yawD > Math.PI) yawD = 2 * Math.PI - yawD;
    check("gamepad RT throttle drives", dPad > 2, `disp=${dPad.toFixed(1)}m`);
    check("gamepad left-stick steers", yawD > 0.03, `yawΔ=${(yawD * 57.3).toFixed(1)}deg`);
    // pad interact (A hold) refuels
    await ev(`window.__tts.debugSetSim({ fuel: 90 }); window.__tts.teleportToService('fuel-roadside')`);
    await sleep(600);
    const f0 = (await st()).fuelLitres;
    await ev(`window.__tts.simulatePad({ buttons: { 0: 1 } })`);
    await sleep(1800);
    await ev(`window.__tts.simulatePad(null)`);
    const f1 = (await st()).fuelLitres;
    check("gamepad A (hold) refuels at station", f1 > f0 + 3, `fuel ${f0.toFixed(1)}->${f1.toFixed(1)}`);
  }

  // ---- H. Quality preset change + Apply&Reload -----------------------------------
  {
    await ev(`window.__tts.setPaused(true)`);
    await sleep(500);
    await ev(`(() => { const sel = document.querySelector('#setQuality'); sel.value = 'high'; sel.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await sleep(500);
    const savedQ = await ev(`window.__tts.state().profile.settings.quality`);
    const hasBtn = await ev(`!!document.querySelector('#applyQualityBtn')`);
    check("quality select persists 'high' + Apply&Reload button exists", savedQ === "high" && hasBtn, `q=${savedQ} btn=${hasBtn}`);
    await ev(`document.querySelector('#applyQualityBtn')?.click()`);
    await waitFor("!!(window.__tts && window.__tts.state())", 120000, "reboot after quality reload");
    await sleep(1500);
    const bootQ = await ev(`window.__tts.state().quality`);
    check("after Apply&Reload, boot quality is high", bootQ === "high", `boot=${bootQ}`);
    // restore medium for the remaining suites' budget baseline
    await ev(`window.__tts.start(); window.__tts.setPaused(true)`);
    await sleep(600);
    await ev(`(() => { const sel = document.querySelector('#setQuality'); sel.value = 'medium'; sel.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await sleep(400);
    await ev(`document.querySelector('#applyQualityBtn')?.click()`);
    await waitFor("!!(window.__tts && window.__tts.state())", 120000, "reboot back to medium");
    await sleep(1200);
    const bootQ2 = await ev(`window.__tts.state().quality`);
    check("preset restored to medium after reload", bootQ2 === "medium", `boot=${bootQ2}`);
    await ev(`document.querySelector('#startBtn')?.click()`);
    await waitFor(`window.__tts.state().started`, 30000, "started after medium reboot");
    await sleep(1000);
  }

  // ---- I. Career modal UI: loan + truck purchase -----------------------------------
  {
    await ev(`window.__tts.debugSetSim({ money: 9000000 })`);
    await keyDown("Digit7", "7", 55); await sleep(600); await keyUp("Digit7", "7", 55); await sleep(500);
    const open = await ev(`document.querySelector('#careerModal') && getComputedStyle(document.querySelector('#careerModal')).display !== 'none'`);
    await ev(`document.querySelector('[data-tab="bank"]')?.click()`);
    await sleep(400);
    await ev(`document.querySelector('[data-act="loan"][data-amt="500000"]')?.click()`);
    await sleep(500);
    const loan = await ev(`window.__tts.phase6().bank.loanPrincipalNT`);
    await ev(`document.querySelector('[data-tab="trucks"]')?.click()`);
    await sleep(400);
    await ev(`document.querySelector('[data-act="truck"][data-id="pacific_king_620"]')?.click()`);
    await sleep(600);
    const d = await ev(`window.__tts.phase6()`);
    const torque = await ev(`window.__tts.truck.getPowertrainSpec().peakTorqueNm`);
    check("career modal (Digit7) opens", open === true);
    check("bank tab loan button credits NT$500k principal", loan === 500000, `loan=${loan}`);
    check("truck tab buys Pacific King 620 with trade-in (torque applied)", d.currentTruckModel === "pacific_king_620" && d.trucksOwned.includes("pacific_king_620") && torque >= 2900,
      `model=${d.currentTruckModel} owned=${d.trucksOwned.join("+")} torqueNm=${torque}`);
    await keyDown("Digit7", "7", 55); await sleep(400); await keyUp("Digit7", "7", 55);
  }

  // ---- J. Rest + POI/town stills -----------------------------------------------------
  {
    await ev(`window.__tts.debugSetSim({ fatigue: 88 }); window.__tts.teleportToPoi('rest', 'rest-yanliao')`);
    await sleep(500);
    await keyDown("KeyE", "e", 69); await sleep(5400); await keyUp("KeyE", "e", 69);
    const fat = (await st()).fatiguePct;
    check("hold-E at rest area resets fatigue (first-hour path)", fat < 1, `fatigue=${fat}`);

    // shophouse street row: camera ON the road looking along the street (town_yuli, s≈70->140)
    await ev(`(() => { const e = window.__tts.world.graph.getEdge('e_ta9_yuli_chishang'); window.__tts.teleportToEdge('e_ta9_yuli_chishang', 85 / e.length, 1); })()`);
    await sleep(1600);
    await ev(`(() => { const w = window.__tts.world; const e = w.graph.getEdge('e_ta9_yuli_chishang'); const a = w.graph.sampleEdgeAtS(e, 62); const b = w.graph.sampleEdgeAtS(e, 150); window.__tts.setCamOverride(a.x - a.rx*4, a.y + 3.4, a.z - a.rz*4, b.x, b.y + 3.2, b.z); })()`);
    await sleep(900);
    await shot("p6-playtest-shophouses.jpg");
    await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera()`);

    // night market stalls (truck parked away from the market so it cannot occlude the stalls)
    await ev(`(() => { const e = window.__tts.world.graph.getEdge('e_ta11_hualien_yanliao'); window.__tts.teleportToEdge('e_ta11_hualien_yanliao', 60 / e.length, -1); })()`);
    await sleep(1400);
    await ev(`(() => { const w = window.__tts.world; const e = w.graph.getEdge('e_ta11_hualien_yanliao'); const s = w.graph.sampleEdgeAtS(e, 150); window.__tts.setCamOverride(s.x - s.tx*16 - s.lx*6, s.y + 5.5, s.z - s.tz*16 - s.lz*6, s.x + s.rx*13 + s.tx*4, s.y + 1.6, s.z + s.rz*13 + s.tz*4); })()`);
    await sleep(900);
    await shot("p6-playtest-night-market.jpg");
    await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera()`);

    // police checkpoint with flashing lightbars
    await ev(`window.__tts.teleportToPoi('checkpoint', 'cp-fengbin')`);
    await sleep(1200);
    await ev(`(() => { const w = window.__tts.world; const e = w.graph.getEdge('e_ta11_fengbin_shitiping'); const s = w.graph.sampleEdgeAtS(e, 300); window.__tts.setPoliceAlert(true); window.__tts.setCamOverride(s.x - s.tx*19 - s.lx*2, s.y + 4, s.z - s.tz*19 - s.lz*2, s.x + s.rx*8.4, s.y + 1.2, s.z + s.rz*8.4); })()`);
    await sleep(600);
    await shot("p6-playtest-police.jpg");
    await ev(`window.__tts.setPoliceAlert(false); window.__tts.clearCamOverride(); window.__tts.snapCamera()`);
  }

  // ---- K. Budgets at several poses ------------------------------------------------------
  {
    const poses = [];
    for (const id of ["hualien", "yuli", "chishang"]) {
      await ev(`window.__tts.teleportToDepot('${id}')`);
      await sleep(1500);
      const s = await st();
      poses.push(`${id}:dc=${s.drawCalls},mat=${s.materials}`);
    }
    const sFin = await st();
    check("materials < 90 (final)", sFin.materials < 90, `materials=${sFin.materials}`);
    check("draw calls < 350 at checked depots", poses.every((p) => Number(p.split("dc=")[1].split(",")[0]) < 350), poses.join(" "));
  }
} catch (err) {
  console.error("[playtest-phase6] fatal:", err?.stack || err);
  failures++;
} finally {
  try { await sleep(300); } catch { /* ignore */ }
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGKILL"); } catch { /* ignore */ }
  try { preview.kill("SIGKILL"); } catch { /* ignore */ }
  try { spawnSync("pkill", ["-9", "-f", PROFILE_DIR]); } catch { /* ignore */ }
  try { spawnSync("pkill", ["-9", "-f", `vite.*${PORT}`]); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
console.log("\n==== Phase-6 first-hour playtest ====");
for (const [k, v] of Object.entries(results)) console.log(`${v.pass ? "PASS" : "FAIL"}  ${k}${v.detail ? " — " + v.detail : ""}`);
console.log(`pageErrors (${pageErrors.length}):`, pageErrors.slice(0, 8));
console.log(`http404s (${http404s.length}):`, http404s.slice(0, 8));
const passCount = Object.values(results).filter((r) => r.pass).length;
console.log(`\n${passCount}/${Object.keys(results).length} checks passed; pageErrors=${pageErrors.length} http404s=${http404s.length} failures=${failures}`);
const finalFailures = failures + pageErrors.length + http404s.length + Object.values(results).filter((r) => !r.pass).length;
process.exit(finalFailures > 0 ? 1 : 0);
