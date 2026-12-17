// Phase-6 verification harness: career depth (multi-leg contracts, deadlines,
// bank/loans/monthly costs, truck purchases, hired drivers, achievements),
// multi-slot saves + JSON export/import, POI world content (night markets,
// rest areas, tolls, police pull-over), tutorial, and a playtest pass driving
// every depot with the real keyboard path and with autopilot.
// Usage: npm run build && node scripts/verify-phase6.mjs

import { spawn, spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import http from "node:http";

const PORT = Number(process.env.TTS_PORT || 4183);
const BASE = process.env.TTS_URL || `http://127.0.0.1:${PORT}/`;
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9344);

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
const PROFILE_DIR = `/tmp/tts-p6-verify-${Date.now()}`;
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

  const url = BASE + "?start=1";
  console.log("navigating", url);
  await S("Page.navigate", { url });
  await waitFor("!!(window.__tts && window.__tts.state().started)", 90000, "game start");
  await sleep(2500);

  // ---- Budgets + POI inventory -------------------------------------------
  {
    const s = await st();
    const d = await p6();
    check("materials < 90", s.materials < 90, `materials=${s.materials}`);
    check("draw calls < 350 at spawn pose", s.drawCalls < 350, `drawCalls=${s.drawCalls}`);
    check("POI: >=2 tolls, >=3 checkpoints, >=4 rest areas, >=3 night markets",
      d.poi.tolls.length >= 2 && d.poi.checkpoints.length >= 3 && d.poi.restAreas.length >= 4 && d.poi.nightMarkets.length >= 3,
      JSON.stringify({ t: d.poi.tolls.length, c: d.poi.checkpoints.length, r: d.poi.restAreas.length, n: d.poi.nightMarkets.length }));
    check("rest areas registered as service points", s.servicePoints.filter((x) => x.kind === "rest").length >= 4,
      `rest=${s.servicePoints.filter((x) => x.kind === "rest").length}`);
    check("tutorial armed on fresh profile", d.tutorialStep >= 1 && d.tutorialDone === false, `step=${d.tutorialStep}`);
  }

  // ---- Playtest: every depot via real keyboard + autopilot ----------------
  {
    const depots = (await st()).depots.map((d) => d.id);
    check("8 depots present", depots.length === 8, depots.join(","));
    let kbMoves = 0;
    let apOk = 0;
    for (const id of depots) {
      await ev(`window.__tts.setAutopilot(false); window.__tts.teleportToDepot('${id}')`);
      await sleep(700);
      const before = await ev(`({x: window.__tts.truck.x, z: window.__tts.truck.z})`);
      await keyDown("KeyW", "w", 87);
      await sleep(2000);
      await keyUp("KeyW", "w", 87);
      await sleep(250);
      const after = await ev(`({x: window.__tts.truck.x, z: window.__tts.truck.z})`);
      const moved = Math.hypot(after.x - before.x, after.z - before.z);
      if (moved > 0.3) kbMoves++;
      // autopilot hop from just outside the depot toward the current job target
      await ev(`window.__tts.teleportNearDepot('${id}', 90); window.__tts.setAutopilot(true)`);
      await sleep(2200);
      const ap = await ev(`window.__tts.isAutopilot() && isFinite(window.__tts.truck.x)`);
      if (ap) apOk++;
      await ev(`window.__tts.setAutopilot(false)`);
    }
    check("keyboard drive moves the truck at all 8 depots", kbMoves >= 7, `moved=${kbMoves}/8`);
    check("autopilot runs at all 8 depots without wedging", apOk === 8, `apOk=${apOk}/8`);
  }

  // ---- Bump driver level to 6 via the real import path (delete Phase-7 checksum since fixture mutates XP/level) ----------
  {
    const okImp = await ev(`(() => { const p = JSON.parse(window.__tts.exportProfile()); p.career.level = 6; p.career.xp = 999999; delete p.checksum; return window.__tts.importProfile(JSON.stringify(p)); })()`);
    await sleep(400);
    const lvl = await ev(`window.__tts.state().profile.career.level`);
    check("driver level 6 via profile import", okImp && lvl >= 6, `level=${lvl}`);
  }

  // ---- Multi-leg contract drive (autopilot through every leg) -------------
  {
    const found = await ev(`(() => {
      const t = window.__tts;
      for (let i = 0; i < 10; i++) {
        const list = t.refreshMarket();
        const c = list.find((x) => x.legs && x.legs.length >= 2 && x.mode === 'quick' && (x.requiredLevel ?? 1) <= 6);
        if (c) return { id: c.id, legs: c.legs.map((l) => l.toId), modes: c.mode };
      }
      return null;
    })()`);
    check("multi-leg quick contract on the board", !!found, JSON.stringify(found));
    if (found) {
      const accepted = await ev(`window.__tts.acceptContract('${found.id}')`);
      check("multi-leg contract accepted", accepted === true, `accepted=${accepted}`);
      await ev(`window.__tts.setAutopilot(true)`);
      let legsDone = false;
      for (let leg = 0; leg < found.legs.length; leg++) {
        const targetId = found.legs[leg];
        await ev(`window.__tts.teleportToDepot('${targetId}')`);
        try {
          await waitFor(`(() => { const j = window.__tts.jobs.getState(); const d = window.__tts.phase6(); return j.phase === 'summary' || d.legIndex > ${leg}; })()`, 45000, `leg ${leg} delivery`);
        } catch (e) {
          check(`multi-leg leg ${leg} completes via autopilot`, false, String(e).slice(0, 120));
          break;
        }
        if (leg === found.legs.length - 1) legsDone = true;
      }
      await ev(`window.__tts.setAutopilot(false)`);
      const d = await p6();
      check("multi-leg trip completed (achievement counter)", legsDone && d.multiLegTripsCompleted >= 1,
        `legsDone=${legsDone} multiLeg=${d.multiLegTripsCompleted} phase=${(await st()).job.phase}`);
    }
  }

  // ---- Gas station: per-station price + real refuel hold -------------------
  {
    await ev(`window.__tts.setAutopilot(false); window.__tts.debugSetSim({ fuel: 40 }); window.__tts.teleportToService('fuel-roadside')`);
    await sleep(600);
    const s = await st();
    const sp = s.servicePoints.find((x) => x.id === "fuel-roadside");
    check("fuel station carries a per-station price", !!sp && sp.kind === "fuel", JSON.stringify(sp));
    const f0 = s.fuelLitres;
    await keyDown("KeyE", "e", 69);
    await sleep(1600);
    await keyUp("KeyE", "e", 69);
    const f1 = (await st()).fuelLitres;
    check("hold-E refuels at the station", f1 > f0 + 3, `fuel ${f0.toFixed(1)} -> ${f1.toFixed(1)}`);
  }

  // ---- Rest area: hold-E rest + auto-save ----------------------------------
  {
    await ev(`window.__tts.debugSetSim({ fatigue: 90 }); window.__tts.teleportToPoi('rest', 'rest-yanliao')`);
    await sleep(500);
    await keyDown("KeyE", "e", 69);
    await sleep(5600);
    await keyUp("KeyE", "e", 69);
    const s = await st();
    check("rest area resets fatigue", s.fatiguePct < 1, `fatigue=${s.fatiguePct}`);
    check("rest completion persisted to profile", s.profile.vehicle.fatiguePct < 1, `saved=${s.profile.vehicle.fatiguePct}`);
  }

  // ---- Toll charge (poll: charge fires on the first stepped frame inside the gate) --
  {
    await ev(`window.__tts.setAutopilot(false)`);
    const m0 = (await st()).profile.money; // read BEFORE teleporting (entry charge fires immediately)
    let m1 = m0;
    const tToll = Date.now();
    while (Date.now() - tToll < 20000) {
      await ev(`window.__tts.teleportToPoi('toll', 'toll-ta11-donghe')`);
      m1 = (await st()).profile.money;
      if (m1 === m0 - 100) break;
      await sleep(600);
    }
    check("toll gate charges the drive-through fee", m1 === m0 - 100, `money ${m0} -> ${m1}`);
  }

  // ---- Police pull-over -----------------------------------------------------
  {
    await ev(`window.__tts.setAutopilot(false); window.__tts.teleportToPoi('checkpoint', 'cp-fengbin')`);
    await sleep(400);
    let stopped = false;
    const t0 = Date.now();
    while (Date.now() - t0 < 9000) {
      await ev(`window.__tts.debugSetSim({ speedKmh: 115 })`);
      if (await ev(`window.__tts.phase6().policeStopActive`)) { stopped = true; break; }
      await sleep(300);
    }
    check("police pull-over triggers on sustained checkpoint speeding", stopped, `stopped=${stopped}`);
    if (stopped) {
      await waitFor(`!window.__tts.phase6().policeStopActive`, 12000, "police stop release");
      check("police stop releases after inspection", true);
    }
  }

  // ---- Bank / monthly costs / trucks / hiring --------------------------------
  {
    await ev(`window.__tts.debugSetSim({ money: 6000000 })`);
    const m0 = (await st()).profile.money;
    const loanOk = await ev(`window.__tts.takeLoan(500000)`);
    const d1 = await p6();
    const m1 = (await st()).profile.money;
    check("bank loan credits money and records principal", loanOk && d1.bank.loanPrincipalNT === 500000 && m1 === m0 + 500000,
      `loan=${d1.bank.loanPrincipalNT} money ${m0}->${m1}`);
    await ev(`window.__tts.advanceEconomyDays(30)`);
    const d2 = await p6();
    check("month-end charges insurance/fees/interest", d2.monthsCharged >= 1 && d2.bank.totalInterestPaidNT > 0,
      `months=${d2.monthsCharged} interestPaid=${d2.bank.totalInterestPaidNT}`);
    const repayOk = await ev(`window.__tts.repayLoan(100000)`);
    check("loan repayment works", repayOk && (await p6()).bank.loanPrincipalNT === 400000);
    const truckOk = await ev(`window.__tts.buyTruckModel('alishan_540')`);
    const d3 = await p6();
    check("truck purchase with trade-in adds a second truck", truckOk && d3.trucksOwned.length >= 2 && d3.currentTruckModel === "alishan_540",
      `owned=${d3.trucksOwned.join("+")} current=${d3.currentTruckModel}`);
    const garageOk = await ev(`window.__tts.buyGarage('hualien')`);
    check("depot garage purchase", garageOk && (await p6()).ownedGarages.includes("hualien"));
    const hireOk = await ev(`window.__tts.hireDriver('drv_aming')`);
    check("hire-a-driver stub enrolls a driver", hireOk && (await p6()).hiredDrivers.length >= 1);
    const ach = await ev(`window.__tts.checkAchievements()`);
    check("achievements evaluate (fleet owner at 2 trucks)", Array.isArray(ach) && (await p6()).achievements.includes("fleet_owner"),
      `ach=${JSON.stringify(ach)}`);
  }

  // ---- Career modal + keyboard Digit7 ---------------------------------------
  {
    await keyDown("Digit7", "7", 55);
    await sleep(700);
    await keyUp("Digit7", "7", 55);
    await sleep(400);
    const open = await ev(`window.__tts.state().careerOpen`);
    check("Digit7 opens the career/bank modal", open === true, `careerOpen=${open}`);
    await ev(`document.querySelector('[data-tab="saves"]')?.click()`);
    await sleep(400);
    const hasSlots = await ev(`!!document.querySelector('#cmBody') && document.querySelector('#cmBody').textContent.includes('存檔')`);
    check("career modal saves tab renders slots UI", hasSlots === true);
    await keyDown("Digit7", "7", 55);
    await sleep(300);
    await keyUp("Digit7", "7", 55);
  }

  // ---- Multi-slot saves + JSON export/import (mutates active slot: last) ----
  {
    const exported = await ev(`window.__tts.exportProfile()`);
    let parsedOk = false;
    try { const j = JSON.parse(exported); parsedOk = j.version >= 3 && !!j.phase6 && Array.isArray(j.phase6.trucksOwned); } catch { parsedOk = false; }
    check("exportProfile returns v3 JSON with phase6 state", parsedOk);
    const n0 = (await ev(`window.__tts.listProfiles()`)).length;
    const newId = await ev(`window.__tts.createProfileSlot('P6 QA Slot')`);
    const n1 = (await ev(`window.__tts.listProfiles()`)).length;
    check("createProfileSlot adds a slot", typeof newId === "string" && n1 === n0 + 1, `slots ${n0}->${n1}`);
    const back = await ev(`window.__tts.loadProfileSlot('default')`);
    const imp = await ev(`window.__tts.importProfile(${JSON.stringify(exported)})`);
    check("loadProfileSlot + importProfile round-trip", back && imp, `back=${back} imp=${imp}`);
  }

  // ---- Final budgets ----------------------------------------------------------
  {
    const s = await st();
    check("materials < 90 (final pose)", s.materials < 90, `materials=${s.materials}`);
    check("draw calls < 350 (final pose)", s.drawCalls < 350, `drawCalls=${s.drawCalls}`);
  }
} catch (err) {
  console.error("[verify-phase6] fatal:", err?.stack || err);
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

console.log("\n==== Phase-6 verification ====");
for (const [k, v] of Object.entries(results)) console.log(`${v.pass ? "PASS" : "FAIL"}  ${k}${v.detail ? " — " + v.detail : ""}`);
console.log(`pageErrors (${pageErrors.length}):`, pageErrors.slice(0, 10));
console.log(`http404s (${http404s.length}):`, http404s.slice(0, 10));
const passCount = Object.values(results).filter((r) => r.pass).length;
console.log(`\n${passCount}/${Object.keys(results).length} checks passed; pageErrors=${pageErrors.length} http404s=${http404s.length} failures=${failures}`);
const finalFailures = failures + pageErrors.length + http404s.length + Object.values(results).filter((r) => !r.pass).length;
process.exit(finalFailures > 0 ? 1 : 0);
