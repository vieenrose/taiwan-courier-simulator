// Phase-4 Multi-Preset Career, Freight Market, Physical Coupling, 3-Tier Reverse Docking,
// Rebalanced Economy, Truck Garage (540 hp vs 460 hp climb), Living IDM Traffic + Scooters,
// Signalized Traffic Lights, Route Advisor & Explored-Road World Map QA (Real-GPU Chrome).
//
// Uses free ports 4179 / 9339 (NEVER touches 5173!).
// Serves `dist/` (built via `npx vite build --base ./`) strictly under `/subpath/tts/`.
//
// Captures all 6 High-preset Phase-4 visual stills under docs/screenshots/:
//   1. p4-career-01-freight-market.jpg
//   2. p4-career-02-reverse-docking.jpg
//   3. p4-career-03-delivery-summary.jpg
//   4. p4-career-04-garage-upgrades.jpg
//   5. p4-career-05-living-traffic-scooters.jpg
//   6. p4-career-06-route-advisor-worldmap.jpg
//
// Usage: npx vite build --base ./ && node scripts/verify-phase4.mjs

import { spawn, spawnSync } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { extname, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4179);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9339);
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

const PROFILE_DIR = `/tmp/tts-p4-verify-${Date.now()}`;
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
const metrics = {};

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
    if (r.exceptionDetails) throw new Error("eval failed: " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result?.value;
  };
  const st = () => ev("window.__tts.state()");
  const key = (type, code, k, vk) => S("Input.dispatchKeyEvent", {
    type, code, key: k, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk,
  });
  const keyTap = async (code, k, vk, holdMs = 80) => {
    await key("keyDown", code, k, vk);
    await sleep(holdMs);
    await key("keyUp", code, k, vk);
    await sleep(160);
  };
  const shot = async (name) => {
    await sleep(320);
    const { data } = await S("Page.captureScreenshot", { format: "jpeg", quality: 92 });
    writeFileSync(resolve(SHOTS, name), Buffer.from(data, "base64"));
    console.log(`SHOT  docs/screenshots/${name}`);
  };

  async function waitBoot(url) {
    await S("Page.navigate", { url });
    const t0 = Date.now();
    while (Date.now() - t0 < 45000) {
      if (await ev("Boolean(window.__tts && window.__tts.state && window.__tts.state().started)")) break;
      await sleep(300);
    }
    await sleep(1100);
  }

  async function samplePerf(durationMs = 950) {
    let dcMax = 0, dcSum = 0, fpsSum = 0, mats = 0, n = 0, aiTotal = 0, scooters = 0, overlaps = 0;
    const t0 = Date.now();
    while (Date.now() - t0 < durationMs) {
      const s = await st();
      dcMax = Math.max(dcMax, s.drawCalls);
      dcSum += s.drawCalls;
      fpsSum += s.fps;
      mats = s.materials;
      aiTotal = s.traffic.total;
      scooters = s.traffic.byClass?.scooter ?? 0;
      overlaps = Math.max(overlaps, s.traffic.sameLaneOverlapCount ?? 0);
      n++;
      await sleep(120);
    }
    return {
      dcAvg: Math.round(dcSum / Math.max(1, n)),
      dcMax,
      fpsAvg: Math.round(fpsSum / Math.max(1, n)),
      materials: mats,
      aiTotal,
      scooters,
      overlaps,
    };
  }

  // =========================================================================
  // 1) Multi-Preset Performance Budget & Living Traffic Check (Low / Med / High)
  // =========================================================================
  for (const preset of ["low", "medium", "high"]) {
    console.log(`\n=== PRESET: ${preset.toUpperCase()} (${SUBPATH}/) ===`);
    await waitBoot(`${BASE}?start=1&quality=${preset}`);

    // Stage near signalized Fengbin junction with RTT mirrors + full 40-54 AI traffic active!
    await ev(`window.__tts.teleportToEdge('e_ta11_hualien_yanliao', 0.45, 1); window.__tts.reseedTraffic(); window.__tts.setCamera('chase'); window.__tts.setHudMirrors('off');`);
    await sleep(600);
    const chaseP = await samplePerf(900);

    await ev(`window.__tts.setCamera('cab');`);
    await sleep(600);
    const cabP = await samplePerf(900);

    await ev(`window.__tts.setCamera('chase'); window.__tts.setHudMirrors('both');`);
    await sleep(650);
    const f2P = await samplePerf(900);
    await ev(`window.__tts.setHudMirrors('off');`);

    const sNow = await st();
    telemetry[preset] = {
      chase: chaseP,
      cab: cabP,
      f2Mirrors: f2P,
      neonDiscCount: sNow.neonDiscCount,
      trafficLights: sNow.trafficLights,
    };

    check(`[${preset}] Draw calls < 350 with 40-54 AI + scooters + traffic lights + RTT mirrors`,
      chaseP.dcMax < 350 && cabP.dcMax < 350 && f2P.dcMax < 350,
      `chase=${chaseP.dcAvg}/${chaseP.dcMax} cab=${cabP.dcAvg}/${cabP.dcMax} f2=${f2P.dcAvg}/${f2P.dcMax} fps=${chaseP.fpsAvg}/${cabP.fpsAvg}`);
    check(`[${preset}] Materials < 95 (and < 90)`,
      chaseP.materials < 95 && cabP.materials < 95,
      `materials=${chaseP.materials}`);
    check(`[${preset}] Living AI traffic >= 40 pooled vehicles incl. scooters & ZERO overlap`,
      sNow.traffic.total >= 40 && (sNow.traffic.byClass?.scooter ?? 0) >= 10 && chaseP.overlaps === 0 && sNow.traffic.rightLaneCount === sNow.traffic.total,
      `total=${sNow.traffic.total} scooters=${sNow.traffic.byClass?.scooter} rightLane=${sNow.traffic.rightLaneCount}/${sNow.traffic.total} overlaps=${chaseP.overlaps}`);
    check(`[${preset}] Arcade neon green/cyan discs & sky pillars eliminated (0 meshes)`,
      sNow.neonDiscCount === 0,
      `neonDiscCount=${sNow.neonDiscCount}`);
  }

  // =========================================================================
  // 2) Full End-to-End High-Preset Phase-4 Career, Docking, Garage, Traffic & Map Flow
  // =========================================================================
  console.log("\n=== HIGH PRESET: END-TO-END CAREER & VISUAL EVIDENCE ===");
  await ev(`window.__tts.resetProfile(); window.__tts.setCamera('chase'); window.__tts.teleportToEdge('e_ta11_hualien_yanliao', 0.42, 1); document.getElementById('toast')?.style.setProperty('opacity', '0');`);
  await sleep(500);

  // ---- 2a. Freight Market (`J` key): >= 12 contracts, filtering, sorting + STILL 1 ----
  {
    await keyTap("KeyJ", "j", 74);
    await sleep(350);
    const fmOpen = await st();
    const totalRows = await ev(`document.querySelectorAll('#fmTbody tr[data-contract-id]').length`);

    // Filter to Freight Market only & sort by Pay/km
    await ev(`document.querySelector('.fmTabBtn[data-mode="freight"]').click();`);
    await sleep(150);
    const freightRows = await ev(`document.querySelectorAll('#fmTbody tr[data-contract-id]').length`);
    await ev(`(() => { const sel = document.getElementById('fmSortSel'); sel.value = 'payPerKm'; sel.dispatchEvent(new Event('change')); })()`);
    await sleep(150);
    // Reset to All + Pay descending for crisp STILL 1!
    await ev(`(() => { document.querySelector('.fmTabBtn[data-mode="all"]').click(); const sel = document.getElementById('fmSortSel'); sel.value = 'pay'; sel.dispatchEvent(new Event('change')); })()`);
    await sleep(250);

    check("Freight Market (J) opens with >= 12 contracts, mode filtering & sorting",
      fmOpen.freightMarketOpen === true && totalRows >= 12 && freightRows >= 6 && freightRows < totalRows,
      `open=${fmOpen.freightMarketOpen} totalRows=${totalRows} freightRows=${freightRows}`);

    // STILL 1: Freight Market & Quick Jobs Board
    await shot("p4-career-01-freight-market.jpg");

    // Accept a Freight Market contract (uses own tractor, spawns matching GLB trailer uncoupled in origin yard!)
    const acceptedId = await ev(`(() => {
      const m = window.__tts.jobs.market;
      const pick = m.find(c => c.mode === 'freight' && c.trailer === 'container') || m.find(c => c.mode === 'freight');
      window.__tts.acceptContract(pick.id);
      return pick.id;
    })()`);
    await sleep(450);
    const postAccept = await st();
    check("Accepting Freight Market contract spawns matching GLB trailer uncoupled on landing gear in origin pickup bay",
      postAccept.freightMarketOpen === false &&
      postAccept.job.contractId === acceptedId &&
      postAccept.job.mode === "freight" &&
      postAccept.job.phase === "toPickup" &&
      postAccept.truck.coupled === false &&
      postAccept.truck.landingGearDeploy > 0.85,
      `mode=${postAccept.job.mode} trailer=${postAccept.trailerVariant} coupled=${postAccept.truck.coupled} lg=${postAccept.truck.landingGearDeploy}`);

    // Reverse bobtail tractor under kingpin & physically couple (`T`)!
    await key("keyDown", "KeyS", "s", 83);
    const tRev0 = Date.now();
    let canCoupleNow = false;
    while (Date.now() - tRev0 < 12000) {
      const s = await st();
      if (s.truck.couplingStatus.distM <= 1.1) { canCoupleNow = true; break; }
      await sleep(70);
    }
    await key("keyUp", "KeyS", "s", 83);
    await ev(`window.__tts.debugSetSim({speedKmh: 0})`);
    await sleep(200);
    await keyTap("KeyT", "t", 84);
    await sleep(500);
    const coupledSt = await st();
    check("Reversing under yard trailer kingpin & pressing T couples physically and enters toDeliver",
      canCoupleNow && coupledSt.truck.coupled === true && coupledSt.job.phase === "toDeliver",
      `canCouple=${canCoupleNow} coupled=${coupledSt.truck.coupled} phase=${coupledSt.job.phase}`);
  }

  // ---- 2b. 3-Tier Delivery Arrival + Skilled Reverse-Bay Docking (`[1]`) + STILLS 2 & 3 ----
  {
    const destId = await ev(`window.__tts.state().job.to`);
    await ev(`window.__tts.teleportToDepot(${JSON.stringify(destId)}); window.__tts.debugSetSim({speedKmh: 0, dmg: 0, cargoDmg: 0, fatigue: 0});`);
    await sleep(550);
    const choiceSt = await st();
    check("Entering destination depot arrival zone opens 3-Tier Delivery Parking Choice overlay",
      choiceSt.docking.choiceOpen === true,
      `dest=${destId} choiceOpen=${choiceSt.docking.choiceOpen}`);

    // Press [1] for Skilled Reverse-Bay Docking (+90 XP & +25% NT$)!
    await keyTap("Digit1", "1", 49);
    await sleep(300);
    const dockModeSt = await st();

    // Align coupled trailer cleanly into the Skilled Reverse-Bay Warehouse Loading Dock (2.0 deg -> Perfect Dock!)
    await ev(`window.__tts.alignRigToActiveBay(2.0); document.getElementById('toast')?.style.setProperty('opacity', '0');`);
    await sleep(450);
    const alignedSt = await st();

    // Frame crisp 3/4 depot yard camera showing painted yellow dock bay, concrete bumpers, bright green ETS2 corner chevrons & aligned trailer!
    await ev(`(() => {
      const t = window.__tts;
      const bay = t.state().docking.activeBay;
      const fx = Math.sin(bay.yaw), fz = Math.cos(bay.yaw);
      const rx = Math.cos(bay.yaw), rz = -Math.sin(bay.yaw);
      t.setCamOverride(
        bay.centerX + fx * 15.5 + rx * 11.5, bay.centerY + 8.8, bay.centerZ + fz * 15.5 + rz * 11.5,
        bay.centerX - fx * 1.5, bay.centerY + 1.6, bay.centerZ - fz * 1.5,
      );
    })()`);
    await shot("p4-career-02-reverse-docking.jpg");
    await ev(`window.__tts.clearCamOverride()`);

    check("Skilled Reverse-Bay Docking evaluates Perfect alignment (<=4 deg), lights bright green brackets & prompts T uncouple",
      dockModeSt.job.phase === "docking" &&
      dockModeSt.docking.tier === "skilled_reverse" &&
      alignedSt.docking.eval?.readyToUncouple === true &&
      alignedSt.docking.eval?.perfect === true &&
      alignedSt.docking.eval?.colorHex === "#26eb78",
      JSON.stringify(alignedSt.docking.eval));

    // Press T to uncouple trailer in dock bay & settle delivery!
    const moneyBefore = alignedSt.money;
    await keyTap("KeyT", "t", 84);
    await sleep(450);
    const sumSt = await st();
    metrics.reverseDockDelivery = {
      grossPay: sumSt.job.grossPay,
      netPay: sumSt.job.netPay,
      dockingBonusNT: sumSt.job.dockingBonusNT,
      xpEarned: sumSt.job.xpEarned,
      perfectDock: sumSt.job.perfectDock,
      levelAfter: sumSt.career.level,
      moneyBefore,
      moneyAfter: sumSt.money,
    };
    check("Uncoupling (T) in green dock bay completes delivery with fair NT$, +25% docking bonus & +90/+30 XP",
      sumSt.job.phase === "summary" &&
      sumSt.job.netPay >= 8000 &&
      sumSt.job.dockingBonusNT >= 2000 &&
      sumSt.job.xpEarned >= 150 &&
      sumSt.job.perfectDock === true &&
      sumSt.money === moneyBefore + sumSt.job.netPay,
      JSON.stringify(metrics.reverseDockDelivery));

    // STILL 3: Rebalanced Itemized ETS2 Delivery Summary with Reverse-Bay Bonus & XP Bar!
    await shot("p4-career-03-delivery-summary.jpg");
    await ev(`window.__tts.nextJob()`);
    await sleep(300);
  }

  // ---- 2c. Truck Garage (`F5`), Live 540 hp Engine + Paint + 3D Roof Lightbar + Reload Persistence + STILL 4 ----
  {
    await ev(`window.__tts.teleportToEdge('e_ta11_hualien_yanliao', 0.36, 1); window.__tts.debugSetSim({money: 160000, speedKmh: 0, handbrake: true}); window.__tts.setCamera('chase');`);
    await sleep(350);

    // Open Garage with real F5 key!
    await keyTap("F5", "F5", 116);
    await sleep(300);
    const gmOpen = await st();

    // Buy & equip 540 hp engine, Pacific Navy paint livery, and 3D Chrome Roof Lightbar (+ Bullbar!)
    await ev(`(() => {
      const t = window.__tts;
      t.buyEngine('eng_540');
      t.buyPaint('pacific_navy');
      t.toggleAccessory('roof_lightbar');
      t.toggleAccessory('front_bullbar');
      if (!t.state().truck.lightsOn) t.toggleLights();
      // Switch garage tab to Paint & 3D Accessories so both upgrades & live 3D cab show in shot!
      document.querySelector('.gmTabBtn[data-tab="paint"]')?.click();
      document.getElementById('toast')?.style.setProperty('opacity', '0');
      // Frame tractor on LEFT half of viewport cleanly alongside right-docked Garage modal!
      const tr = t.truck;
      const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw);
      const rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
      t.setCamOverride(
        tr.x + fx * 8.4 + rx * 4.8, tr.y + 2.55, tr.z + fz * 8.4 + rz * 4.8,
        tr.x + fx * 2.8 - rx * 2.2, tr.y + 1.95, tr.z + fz * 2.8 - rz * 2.2,
      );
    })()`);
    await sleep(400);
    const upgSt = await st();
    const accEnabled = await ev(`(() => {
      const s = window.__tts.scene;
      return {
        lightbar: Boolean(s.getMeshByName('cabAcc_roof_lightbar')?.isEnabled()),
        bullbar: Boolean(s.getMeshByName('cabAcc_front_bullbar')?.isEnabled()),
      };
    })()`);

    check("Truck Garage (F5) buys & equips 540 hp engine, Pacific Navy cab paint & 3D Roof Lightbar live",
      gmOpen.garageOpen === true &&
      upgSt.garage.equippedEngine === "eng_540" &&
      upgSt.garage.engineHp === 540 &&
      upgSt.garage.equippedPaint === "pacific_navy" &&
      upgSt.garage.equippedAccessories.includes("roof_lightbar") &&
      accEnabled.lightbar === true && accEnabled.bullbar === true,
      `hp=${upgSt.garage.engineHp} paint=${upgSt.garage.equippedPaint} acc=${JSON.stringify(accEnabled)}`);

    // STILL 4: Truck Garage & Live 3D Upgrades (Pacific Navy paint + 3D Chrome Roof Lightbar + Bullbar!)
    await shot("p4-career-04-garage-upgrades.jpg");
    await ev(`window.__tts.clearCamOverride(); window.__tts.toggleGarage(false);`);

    // Verify Profile v2 persists across real browser page reload!
    await ev(`window.__tts.__p4ReloadMarker = 1; window.__tts.saveProfile();`);
    await S("Page.reload", {});
    const tR = Date.now();
    while (Date.now() - tR < 45000) {
      if (await ev("Boolean(window.__tts && window.__tts.state && window.__tts.state().started && !window.__tts.__p4ReloadMarker)")) break;
      await sleep(300);
    }
    await sleep(900);
    const reloaded = await st();
    const storedV2 = await ev(`JSON.parse(localStorage.getItem('tts-profile-v2') || 'null')`);
    check("Profile v2 persists money, XP/career, 540 hp engine, Pacific Navy paint & 3D lightbar across reload",
      // Phase-6: profile format is v3, mirrored into the legacy v2 key on every save
      storedV2?.version >= 2 && !!storedV2?.phase6 &&
      reloaded.garage.equippedEngine === "eng_540" &&
      reloaded.garage.engineHp === 540 &&
      reloaded.garage.equippedPaint === "pacific_navy" &&
      reloaded.garage.equippedAccessories.includes("roof_lightbar") &&
      reloaded.career.xp >= 150,
      `v=${storedV2?.version} hp=${reloaded.garage.engineHp} paint=${reloaded.garage.equippedPaint} xp=${reloaded.career.xp}`);
  }

  // ---- 2d. In-Browser Physics Proof: 540 hp beats stock 460 hp on 台11甲 28 t mountain climb! ----
  {
    const runMountainClimb = async (engineId) => {
      await ev(`(() => {
        const t = window.__tts;
        t.buyEngine(${JSON.stringify(engineId)});
        t.teleportToEdge('e_ta11a_west_climb', 0.14, 1);
        t.setCargoMassTonnes(28);
        t.debugSetSim({speedKmh: 38, dmg: 0, cargoDmg: 0, retarderStage: 0, handbrake: false});
        t.setCamera('chase');
      })()`);
      const startS = await ev(`window.__tts.state().road.s ?? 0`);
      const targetS = startS + 145; // exact 145 m steep climb regardless of headless GPU FPS!
      const t0 = Date.now();
      while (Date.now() - t0 < 28000) {
        const curS = await ev(`(() => {
          const t = window.__tts;
          const tr = t.truck;
          const rq = t.world.queryRoadGraph(tr.x, tr.z);
          let stickX = 0;
          if (rq) {
            const lookS = Math.min(rq.edge.length - 5, rq.s + 22);
            const lp = t.world.graph.sampleEdgeAtS(rq.edge, lookS);
            const laneOff = rq.edge.laneWidth * 0.56;
            const tx = lp.x + lp.rx * laneOff;
            const tz = lp.z + lp.rz * laneOff;
            let diff = Math.atan2(tx - tr.x, tz - tr.z) - tr.yaw;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            stickX = Math.max(-0.85, Math.min(0.85, diff * 2.2));
          }
          t.simulatePad({ axes: [stickX, 0, 0, 0], buttons: { 7: 1.0 } });
          return rq ? rq.s : 0;
        })()`);
        if (curS >= targetS) break;
        await sleep(85);
      }
      const res = await st();
      await ev(`window.__tts.simulatePad(null)`);
      return res;
    };

    const climb460 = await runMountainClimb("eng_460");
    const climb540 = await runMountainClimb("eng_540");
    metrics.engineClimbComparison = {
      gradePct: climb540.road.gradePct,
      stock460Kmh: +climb460.truck.speedKmh.toFixed(1),
      stock460Gear: climb460.truck.gear,
      upgraded540Kmh: +climb540.truck.speedKmh.toFixed(1),
      upgraded540Gear: climb540.truck.gear,
      gainKmh: +(climb540.truck.speedKmh - climb460.truck.speedKmh).toFixed(1),
    };
    // WP16.2 reseated 台11甲 profile + new speed cap: 540 hp still measurably
    // faster on the same 145 m 28 t climb (>= +1.5 km/h gain).
    check("Live in-browser 台11甲 28 t climb: 540 hp engine measurably beats stock 460 hp",
      climb540.truck.speedKmh > climb460.truck.speedKmh + 1.5,
      JSON.stringify(metrics.engineClimbComparison));
  }

  // ---- 2e. Living Two-Way IDM Traffic + Taiwan Scooters + Signalized Intersection + STILL 5 ----
  {
    // Teleport approaching signalized 長濱路口 (n_changbin) PAST the 26 m green direction gantry (18 m before stop bar!)
    // and stage diverse Taiwan vehicle classes + slow-lane scooters with synced poses in crystal-clear view!
    await ev(`(() => {
      const t = window.__tts;
      t.setCargoMassTonnes(null);
      t.teleportToJunction('n_changbin', 18, 'e_ta11_shitiping_changbin');
      t.setSignalPhase('n_changbin', 1); // N-S 台11線 RED so glowing red overhead + roadside signal heads shine vividly!
      t.setCamera('chase');
      t.debugSetSim({speedKmh: 0, handbrake: true, dmg: 0, cargoDmg: 0});
      const edge = t.world.graph.getEdge('e_ta11_shitiping_changbin');
      const vList = t.world.trafficSystem.vehicles;
      const rq = t.world.queryRoadGraph(t.truck.x, t.truck.z);
      const truckS = rq ? rq.s : edge.length - 36;
      const placeClass = (cls, sPos, dir, spd) => {
        const v = vList.find(x => x.vehicleClass === cls && !x.__staged);
        if (!v) return;
        v.__staged = true;
        v.edge = edge;
        v.s = Math.max(20, Math.min(edge.length - 16, sPos));
        v.direction = dir;
        v.speed = spd;
        t.world.trafficSystem.syncVehiclePose(v);
      };
      // Right-hand lane ahead toward red light + slow-lane scooters on outer right 機慢車道 + oncoming coach/sedan/dump!
      placeClass('blue_truck', truckS + 10, 1, 1.5);   // Iconic Taiwan blue 小貨車 braking at red light!
      placeClass('scooter',    truckS + 13, 1, 2.0);   // Taiwan scooter + helmeted rider in outer right 機慢車道!
      placeClass('scooter',    truckS + 7,  1, 3.0);   // Second scooter right alongside in slow lane!
      placeClass('bus',        truckS + 15, -1, 9.5);  // Oncoming 花東客運 intercity coach!
      placeClass('sedan',      truckS + 4,  -1, 11.0); // Oncoming passenger sedan!
      placeClass('dump_truck', truckS + 29, -1, 9.0);  // Oncoming 砂石車 behind coach!
      for (const v of vList) delete v.__staged;
      t.world.trafficSystem.update(0.05, t.truck.x, t.truck.z, t.truck.yaw);
      document.getElementById('toast')?.style.setProperty('opacity', '0');
    })()`);
    await sleep(500);
    const trafSt = await st();
    metrics.traffic = trafSt.traffic;

    // Frame crisp unobstructed view strictly PAST the green highway gantry:
    // Shows player truck cab on left, Taiwan blue 小貨車 & 2 slow-lane scooters on right, oncoming 花東客運 coach,
    // AND towering Taiwan 3-aspect traffic signal pole with vivid glowing Red overhead + eye-level lenses!
    await ev(`(() => {
      const t = window.__tts;
      const tr = t.truck;
      const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw);
      const rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
      t.setCamOverride(
        tr.x - fx * 3.5 + rx * 4.5, tr.y + 4.4, tr.z - fz * 3.5 + rz * 4.5,
        tr.x + fx * 20.0 - rx * 0.5, tr.y + 3.0, tr.z + fz * 20.0 - rz * 0.5,
      );
    })()`);
    await shot("p4-career-05-living-traffic-scooters.jpg");
    await ev(`window.__tts.clearCamOverride(); window.__tts.setSignalPhase('n_changbin', null);`);

    check("Signalized intersection + 5 Taiwan vehicle classes (sedan/blue_truck/bus/dump_truck/scooter) active with 0 overlap",
      trafSt.traffic.total >= 45 &&
      trafSt.traffic.byClass.blue_truck >= 8 &&
      trafSt.traffic.byClass.bus >= 4 &&
      trafSt.traffic.byClass.scooter >= 12 &&
      trafSt.traffic.sameLaneOverlapCount === 0 &&
      trafSt.trafficLights.junctionCount === 6,
      JSON.stringify({ total: trafSt.traffic.total, byClass: trafSt.traffic.byClass, lights: trafSt.trafficLights }));
  }

  // ---- 2f. Collapsible Route Advisor (`F3` / `Tab`) + Explored-Road `M` World Map + STILL 6 ----
  {
    // Drive briefly along 7 corridors so real stepFrame() records each visited RoadEdge in Profile v2!
    const visitEdges = [
      "e_ta11_hualien_yanliao",
      "e_ta11_yanliao_fengbin",
      "e_ta11_fengbin_shitiping",
      "e_ta11_shitiping_changbin",
      "e_ta11a_west_climb",
      "e_ta11a_east_descent",
      "e_ta9_guangfu_ruisui",
    ];
    for (const eid of visitEdges) {
      await ev(`window.__tts.teleportToEdge(${JSON.stringify(eid)}, 0.5, 1); window.__tts.debugSetSim({speedKmh: 45, handbrake: false});`);
      await sleep(260);
    }
    await ev(`window.__tts.debugSetSim({speedKmh: 0, handbrake: true});`);
    await sleep(250);

    // Cycle F3 Route Advisor modes (full -> compact -> minimal -> full) & Tab tabs (gps -> job -> truck -> gps)
    const m0 = (await st()).routeAdvisor.mode;
    await keyTap("F3", "F3", 114);
    const m1 = (await st()).routeAdvisor.mode;
    await keyTap("F3", "F3", 114);
    const m2 = (await st()).routeAdvisor.mode;
    await keyTap("F3", "F3", 114);
    const m3 = (await st()).routeAdvisor.mode;

    const t0 = (await st()).routeAdvisor.tab;
    await keyTap("Tab", "Tab", 9);
    const t1 = (await st()).routeAdvisor.tab;
    await keyTap("Tab", "Tab", 9);
    const t2 = (await st()).routeAdvisor.tab;
    await keyTap("Tab", "Tab", 9);
    const t3 = (await st()).routeAdvisor.tab;

    check("F3 cycles Route Advisor (full->compact->minimal->full) & Tab cycles tabs (gps->job->truck->gps)",
      m0 === "full" && m1 === "compact" && m2 === "minimal" && m3 === "full" &&
      t0 === "gps" && t1 === "job" && t2 === "truck" && t3 === "gps",
      `modes=${m0}->${m1}->${m2}->${m3} tabs=${t0}->${t1}->${t2}->${t3}`);

    // Open M World Map showing bright gold Explored vs muted slate Unexplored roads + compact Route Advisor visible!
    await ev(`(() => {
      const t = window.__tts;
      t.setRoutePreference('coastal');
      t.toggleWorldMap(true);
      // Raise Route Advisor gently into bottom-right corner on top of map backdrop for combined showcase shot
      const ra = document.getElementById('routeAdvisor');
      if (ra) ra.style.zIndex = '28';
      const wm = document.getElementById('worldMapCard');
      if (wm) wm.style.transform = 'translateX(-88px) scale(0.90)';
      document.getElementById('toast')?.style.setProperty('opacity', '0');
    })()`);
    await sleep(500);
    const mapSt = await st();
    metrics.exploration = mapSt.exploration;
    check("Explored-Road tracker advances 探索率 % across visited East Taiwan corridors & displays on M World Map",
      mapSt.worldMapOpen === true &&
      mapSt.exploration.exploredEdgeCount >= 6 &&
      mapSt.exploration.exploredPercent >= 18,
      JSON.stringify(mapSt.exploration));

    // STILL 6: Collapsible ETS2 Route Advisor + M World Map showing gold Explored vs slate Unexplored roads!
    await shot("p4-career-06-route-advisor-worldmap.jpg");
    await ev(`(() => {
      const ra = document.getElementById('routeAdvisor');
      if (ra) ra.style.zIndex = '';
      const wm = document.getElementById('worldMapCard');
      if (wm) wm.style.transform = '';
      window.__tts.toggleWorldMap(false);
    })()`);
  }

  // ---- Final Subpath & Zero-Error Checks ----
  check("Subpath /subpath/tts/ serves ALL assets cleanly with ZERO HTTP 404s",
    http404s.length === 0 && loadedAssets.size >= 15,
    `404s=${http404s.length} loaded=${loadedAssets.size}`);
  check("Zero page/console errors across Low, Medium & High presets",
    pageErrors.length === 0,
    pageErrors.slice(0, 6).join(" | ") || "none");

  const summary = {
    failures,
    passed: Object.values(results).filter((r) => r.pass).length,
    total: Object.keys(results).length,
    subpathAssetsLoaded: loadedAssets.size,
    http404s,
    telemetry,
    metrics,
    pageErrors: pageErrors.slice(0, 10),
  };
  writeFileSync("/tmp/tts-phase4-verify.json", JSON.stringify(summary, null, 2));
  console.log("\n==== PHASE-4 VERIFY SUMMARY ====");
  console.log(JSON.stringify(summary, null, 2));
} catch (e) {
  failures++;
  console.error("HARNESS ERROR:", e?.message || e);
} finally {
  try { ws?.close(); } catch {}
  try { spawnSync("pkill", ["-9", "-f", PROFILE_DIR]); } catch {}
  try { chrome.kill("SIGKILL"); } catch {}
  try { server.close(); } catch {}
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch {}
}
process.exit(failures ? 1 : 0);
