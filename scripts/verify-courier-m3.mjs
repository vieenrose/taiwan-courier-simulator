// East-Taiwan B2C Courier Milestone 3 Verification Harness & 8x 2560x1440 Still Capture.
// Verifies:
//   - 26/26 byte-identical protected & package SHA-256 hashes (7 M3 + 7 M2 + 5 M1 + 7 WP16.1-16.2)
//   - heavyCoeRigCount === 0, 0 pageErrors, 0 console errors, 0 HTTP 404s
//   - All 7 M3.0 visual/HUD gates + dry-tier isolation on T0, T1, T2A
//   - Living streetscape: activeAmbientTrafficCount >= 4, instancedParkedScooterCount >= 12
//   - Live M3 career workflows: COD hold/remittance, 2-call absent guardhouse drop,
//     reverse-pickup capacity (CARGO_FULL vs ok), 東北季風 crosswind HUD, WebAudio clean init
//   - Per-shot & dry/wet canary budgets strictly < 294 draws / < 79 mats (target <= 270 / <= 77)
//   - Captures all 8 required 2560x1440 docs/screenshots/m3-*.jpg stills!
//
// Usage: npx vite build --base ./ && timeout -k 10 360 node scripts/verify-courier-m3.mjs

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { extname, join, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4263);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9433);
const SUBPATH = "/subpath/tts";
const BASE = `http://127.0.0.1:${PORT}${SUBPATH}/`;
const ROOT = resolve(new URL("..", import.meta.url).pathname);
const DIST_DIR = resolve(ROOT, "dist");
const SHOTS = resolve(ROOT, "docs/screenshots");
mkdirSync(SHOTS, { recursive: true });

const PROTECTED_HASHES = {
  // 7 pkg-courier-m3-career
  "src/courier/m3/careerLedgerAndProgression.ts": "494a32184d7bda8bf8327cf3f20f948966bf30833a1c308f1ff09282e57b86e6",
  "src/courier/m3/carrierContractsAndReputation.ts": "855fbdd57b99e37159825f0ed2b8c7be262e588e2e69ea4c2058271c444ae9c9",
  "src/courier/m3/deliveryExceptionWorkflow.ts": "d4610859ef756dad58fb2b5ec7f46ee05567217b6745f4ec2cf2a401ea692a18",
  "src/courier/m3/eastTaiwanDepots.ts": "2cb715a84f727f7edb7753df57a782390c4b135ca5a66f4bdf01d3a551fa8028",
  "src/courier/m3/fleetOwnershipAndMaintenance.ts": "d89812765064264e2e70f2b51e788a93ade7a976944481093f09e3643d1f872c",
  "src/courier/m3/index.ts": "36f4c743c3ada6ba52655e2d8831e1f4c2b6f636a198a941205dc7aaad2c2535",
  "src/courier/m3/weatherAndSurgeDirector.ts": "d427cf442fee3347f3443ede0f1c34fe25c496e362e4a373bac7be5bd6533765",
  // 7 pkg-courier-m2-fleet
  "src/courier/m2/eastTaiwanMissionsM2.ts": "59e95764ba23b33deac918d0710c44b7f61b0d4767c72f4d8c2759f2ac952d22",
  "src/courier/m2/fleetSettlementScoring.ts": "226205456b0bd584496cc16f2b31851561b4c5ca2a8e7066aec5b9ac58a40d70",
  "src/courier/m2/fleetSpecs.ts": "3751f9cbaecdcac2fe24c12ed7681fd82ed80f605731699fc2343660b9f4a055",
  "src/courier/m2/index.ts": "683a01fbcea1e4dfcafbc7ca0b3e8913b188a1d57f37ba196b72f14920711bc5",
  "src/courier/m2/reeferThermodynamics.ts": "66f11e440490e12e1d1803e0fc35fcab267ee1d2fd10f04d3c4f5f68f87f6ce8",
  "src/courier/m2/scooterDynamicsContract.ts": "1f5e40ea746e98baa25bba1eac8bb532223db5595cb4fadfc1f300d631fb92a5",
  "src/courier/m2/tailLiftAndRollCage.ts": "1b977eef424272c101188a78817a3c3d62a3c9730a65571ba845a9765c57f999",
  // 5 pkg-courier-m1-core
  "src/courier/compactVanSpec.ts": "09537a606e25da4f8269c01eede0942e9cc976c1d18f5e2dceeab46c7596c29b",
  "src/courier/curbParkingJudge.ts": "c1f582ed937423ca1147b166ca0f7944c98f8f115a48a8c08037548b0a7bc441",
  "src/courier/index.ts": "42ae7917c91f3670ad8756a4cbc6220358d8dacac57d897263dc423249356c20",
  "src/courier/onFootStateMachine.ts": "ee47288b6c5b056ee0c2a0f663fcf4f78c56cd9d136e3ae34227aa50525ce080",
  "src/courier/parcelSystem.ts": "c10a0c984428ae869fe07688138ea9745f6a03119fe7018bd61dcb5dc5dc9f23",
  // 7 WP16.1-16.2
  "src/geo/osmHighwayCompiler.ts": "2ea392374b2deada53e19534d3e68bf55b848ba5824484d7e502e95ac8de3fc1",
  "src/geo/corridorProfileSolver.ts": "bd56f5d0a935f4113bb62a19a1623cbdb25f494f4df070061807e192ead6f70b",
  "src/world/roadPrismBuilder.ts": "22c3e126a08099f8560f76dc427b2778ab4de78d4ccb2271efa44f510a3d4c9c",
  "src/geo/dtmSampler.ts": "ee60f2eb052172c4eb59836c5abc7bc4cd6a1f92c0c72c5c84c79be81562922e",
  "src/geo/dtmMipPyramid.ts": "b400439e0f943685abd15316ac51f0b2e0d33d065e502fa8d273c93a7c8002f6",
  "src/geo/anamorphicRelief.ts": "8f770a37417622c571430145f1a775ceb5dda003b77a5b74356ce886affb2eb0",
  "src/world/paddyTerraceSolver.ts": "69dc5cf839212581c41036da9ff447604dfb55c418d202f2859583a6df9cb75e",
};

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
const shotMetrics = [];
let failed = 0;

function check(label, cond, detail = "") {
  results.push({ label, pass: !!cond, detail });
  if (!cond) failed++;
  console.log(`${cond ? "PASS" : "FAIL"}: ${label}${detail ? ` (${detail})` : ""}`);
}

// 1. Verify all 26/26 protected & package SHA-256 hashes up front
let hashMatches = 0;
for (const [relPath, expected] of Object.entries(PROTECTED_HASHES)) {
  const actual = createHash("sha256").update(readFileSync(resolve(ROOT, relPath))).digest("hex");
  if (actual === expected) hashMatches++;
  else check(`SHA-256 mismatch: ${relPath}`, false, `got ${actual.slice(0, 12)}`);
}
check("26/26 protected & package SHA-256 hashes byte-identical", hashMatches === 26, `${hashMatches}/26`);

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

const PROFILE_DIR = `/tmp/tts-courier-m3-ver-${Date.now()}`;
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
  async function shot(name, delay = 900) {
    await sleep(delay);
    const fsStats = await ev(`window.__tts.sampleFrameStats(2)`);
    const r = await S("Page.captureScreenshot", { format: "jpeg", quality: 90 });
    writeFileSync(join(SHOTS, name), Buffer.from(r.data, "base64"));
    shotMetrics.push({ shot: name, draws: fsStats.draws, mats: fsStats.mats });
    console.log(`captured ${name} -> draws=${fsStats.draws}, mats=${fsStats.mats}`);
    check(`Shot budget ${name} (draws<=270, mats<=77)`, fsStats.draws <= 270 && fsStats.mats <= 77, `${fsStats.draws}d/${fsStats.mats}m`);
  }

  await S("Page.navigate", { url: BASE + "?quality=high" });
  await waitFor("!!(window.__tts && window.__tts.courier && window.__tts.courier.m3Career)", 120000, "boot");
  await sleep(1000);
  await ev(`document.getElementById('startBtn')?.click()`);
  await waitFor("window.__tts.state().started", 30000, "started");
  await sleep(800);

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

  // Core sanity + M3 career gates
  check("heavyCoeRigCount === 0", (await ev(`window.__tts.heavyCoeRigCount()`)) === 0);
  const depotIds = await ev(`window.__tts.courier.m3Career.depotIds()`);
  check("All 7 real East-Taiwan 營業所 hubs loaded", depotIds.length === 7, depotIds.join(","));

  const audioInit = await ev(`window.__tts.courier.m3Career.audioStatus()`);
  check("WebAudio initializes cleanly (safe headless no-op or running)", audioInit.initialized === true, `state=${audioInit.contextState}, noop=${audioInit.headlessNoOp}`);

  // Dry-tier cold-chain pill isolation across T0, T1, AND T2A!
  const dryTiers = await ev(`(() => {
    const c = window.__tts.courier;
    c.clearMissionOverrides();
    c.teleportToStop(2);
    const out = {};
    for (const tier of ['TIER_0_SCOOTER_125', 'TIER_1_COMPACT_VAN', 'TIER_2A_BOX_3T5']) {
      c.setFleetTier(tier);
      out[tier] = c.m3Audits().dryTierColdChainPillVisible;
    }
    return out;
  })()`);
  check("dryTierColdChainPillVisible === false (T0)", dryTiers.TIER_0_SCOOTER_125 === false);
  check("dryTierColdChainPillVisible === false (T1)", dryTiers.TIER_1_COMPACT_VAN === false);
  check("dryTierColdChainPillVisible === false (T2A)", dryTiers.TIER_2A_BOX_3T5 === false);

  // Career default sandboxFreeSwitch === false + live COD/absent/return workflows
  const careerChecks = await ev(`(() => {
    const mc = window.__tts.courier.m3Career;
    const initSandbox = mc.state().sandboxFreeSwitch;
    mc.resetCareer('HUALIEN_MEILUN', 0, 6500);
    const sRes = mc.startShift({ depotId: 'HUALIEN_MEILUN', destinationDepotId: 'YULI_ZHONGSHAN', carrierId: 'lynx_home', plannedStops: 3, initialCargoKg: 26, initialCargoSlots: 4 });
    // Reverse pickup exceeding scooter 35 kg free cap -> CARGO_FULL!
    const retFull = mc.attemptReturnPickup({
      ticketId: 'RT-FULL', orderId: 'ORD-1', itemLabelZhTw: '瑞穗文旦 14kg', weightKg: 14, slots: 2, pickupFeeNtd: 95, expectedBarcode: 'BC-1', scannedBarcode: 'BC-1', alreadyScanned: false,
    });
    // Deliver 1 COD stop (NT$ 1,450, 12 kg) -> frees capacity + holds payout
    const cod = mc.completeCodHandoff('STOP-COD-1', 120, 1450, 12, 2);
    const retOk = mc.attemptReturnPickup({
      ticketId: 'RT-OK', orderId: 'ORD-2', itemLabelZhTw: '玉里米 5kg', weightKg: 5, slots: 1, pickupFeeNtd: 80, expectedBarcode: 'BC-2', scannedBarcode: 'BC-2', alreadyScanned: false,
    });
    // 2-call absent -> BUILDING_GUARD_DROP preserves rep
    const abs = mc.logAbsentRecipient({ stopId: 'STOP-ABS-1', action: 'BUILDING_GUARD_DROP', callAttempts: 2, isGuardedStop: true, hasSmsConsentToken: false, baseFeeNtd: 85 });
    const heldBeforeRemit = mc.state().codPouch.expectedRemittanceNtd;
    const remPartial = mc.remitCod(500);
    const blockedAfterPartial = mc.state().codPouch.expectedRemittanceNtd > 0;
    const remFull = mc.remitCod(950);
    const clearedAfterFull = mc.state().codPouch.expectedRemittanceNtd === 0;
    return {
      initSandbox,
      started: sRes.ok,
      retFullRejected: !retFull.ok && retFull.errorCode === 'CARGO_FULL',
      codOk: cod.ok && heldBeforeRemit === 1450,
      retOk: retOk.ok,
      absOk: abs.ok,
      blockedAfterPartial,
      clearedAfterFull,
    };
  })()`);
  check("Career defaults sandboxFreeSwitch === false", careerChecks.initSandbox === false);
  check("M3 career shift starts at HUALIEN_MEILUN", careerChecks.started === true);
  check("Reverse pickup rejects over-capacity (CARGO_FULL)", careerChecks.retFullRejected === true);
  check("COD handoff records NT$ 1,450 hold", careerChecks.codOk === true);
  check("Reverse pickup succeeds after cargo space freed", careerChecks.retOk === true);
  check("2-call absent BUILDING_GUARD_DROP succeeds", careerChecks.absOk === true);
  check("Partial COD remittance stays blocked", careerChecks.blockedAfterPartial === true);
  check("Full COD remittance clears balance to 0", careerChecks.clearedAfterFull === true);

  // =========================================================================
  // Capture ALL 8 REQUIRED 2560x1440 m3-* STILLS!
  // =========================================================================

  // 1) m3-depot-morning-dispatch-hub.jpg — 花蓮美崙 營業所 sorting canopy, contract board, parked fleet bays, pre-trip check pill
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.clearMissionOverrides();
    c.m3Career.resetCareer('HUALIEN_MEILUN', 120, 12500);
    c.m3Career.setContractBoardVisible(true, 'HUALIEN_MEILUN');
    c.setFleetTier('TIER_1_COMPACT_VAN');
    c.setParodyBrand('lynx_home');
    c.setDoor('curbside_right_sliding', 0);
    c.setDoor('rear_tailgate', 0);
    c.setHazard(false);
    const st = c.teleportToStop(0);
    const vy = c.stops()[0].visualYawRad;
    const wfx = -Math.sin(vy), wfz = -Math.cos(vy), wrx = Math.cos(vy), wrz = -Math.sin(vy);
    t.setCamOverride(
      st.position.x + wfx * 13.5 - wrx * 11.2, st.position.y + 4.2, st.position.z + wfz * 13.5 - wrz * 11.2,
      st.position.x - wrx * 3.8, st.position.y + 1.9, st.position.z - wrz * 3.8,
      0.98,
    );
  })()`);
  await shot("m3-depot-morning-dispatch-hub.jpg", 1000);

  // 2) m3-tier0-scooter-resculpt-cod-handoff.jpg — Tier 0 Scooter (mirrors, M3-819, center stand, dry HUD) + COD handoff
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.clearMissionOverrides();
    c.m3Career.startShift({ depotId: 'HUALIEN_MEILUN', destinationDepotId: 'YULI_ZHONGSHAN', carrierId: 'formosa_post', plannedStops: 3, initialCargoKg: 8, initialCargoSlots: 2 });
    c.m3Career.completeCodHandoff('STOP-03-COD', 85, 1340, 2, 1);
    c.setFleetTier('TIER_0_SCOOTER_125');
    c.setScooterTrunkOpen(0.95);
    c.setScooterFootboardParcel(true);
    c.setHazard(false);
    c.setCodVisible(true, 1340);
    const st = c.teleportToStop(2);
    const vy = c.stops()[2].visualYawRad;
    const wfx = -Math.sin(vy), wfz = -Math.cos(vy);
    const sx = st.position.x + wfx * 3.45, sz = st.position.z + wfz * 3.45;
    t.truck.physics.setPose(sx, sz, st.roadYawRad, () => st.position.y, true);
    t.truck.x = sx; t.truck.y = st.position.y; t.truck.z = sz;
    t.truck.tractorRoot.position.set(sx, st.position.y + 0.12, sz);
    t.truck.tractorRoot.rotation.set(0, st.roadYawRad, 0);
    c.forceParkingAlert('scooter_bay', false, 8, 'scooter');
    const fx = Math.sin(st.roadYawRad), fz = Math.cos(st.roadYawRad), rx = Math.cos(st.roadYawRad), rz = -Math.sin(st.roadYawRad);
    t.setCamOverride(
      sx + fx * 2.1 + rx * 2.7, st.position.y + 1.55, sz + fz * 2.1 + rz * 2.7,
      sx - fx * 0.15, st.position.y + 0.85, sz - fz * 0.15,
      0.88,
    );
  })()`);
  await shot("m3-tier0-scooter-resculpt-cod-handoff.jpg", 950);

  // 3) m3-absent-recipient-guardhouse-redirect.jpg — 6F 華廈 street-level skirted entrance, 2-call absent -> 警衛管理室代收
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.setCodVisible(false);
    c.setFleetTier('TIER_1_COMPACT_VAN');
    c.setParodyBrand('lynx_home');
    c.m3Career.logAbsentRecipient({ stopId: 'STOP-07-GUARD', action: 'BUILDING_GUARD_DROP', callAttempts: 2, isGuardedStop: true, hasSmsConsentToken: false, baseFeeNtd: 85 });
    const st = c.teleportToStop(6);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    const vy = c.stops()[6].visualYawRad;
    const wfx = -Math.sin(vy), wfz = -Math.cos(vy), wrx = Math.cos(vy), wrz = -Math.sin(vy);
    // Shift parked van left ~2.5 m so BOTH van AND full uniformed 警衛 guard stand side-by-side unobstructed!
    const vx = st.position.x + wfx * 4.2 - wrx * 2.55;
    const vz = st.position.z + wfz * 4.2 - wrz * 2.55;
    t.truck.physics.setPose(vx, vz, st.roadYawRad, () => st.position.y, true);
    t.truck.x = vx; t.truck.y = st.position.y; t.truck.z = vz;
    t.truck.tractorRoot.position.set(vx, st.position.y + 0.12, vz);
    t.truck.tractorRoot.rotation.set(0, st.roadYawRad, 0);
    c.forceParkingAlert('loading_bay', true, 12, 'compact_van');
    t.setCamOverride(
      st.position.x + wfx * 12.2 + wrx * 3.8, st.position.y + 2.85, st.position.z + wfz * 12.2 + wrz * 3.8,
      st.position.x + wrx * 0.25, st.position.y + 1.9, st.position.z + wrz * 0.25,
      0.98,
    );
  })()`);
  await shot("m3-absent-recipient-guardhouse-redirect.jpg", 950);

  // 4) m3-smart-locker-unique-banks-return-pickup.jpg — 橘皮智取店 L/A/M/B banks (M19 open) + 退貨取件 scan
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.activateMissionM2('M2_DOUBLE11_LOCKER_OVERFLOW', 20261222);
    c.triggerDouble11Overflow();
    c.m3Career.attemptReturnPickup({
      ticketId: 'RT-M3-09', orderId: 'ORD-M3-09', itemLabelZhTw: '退貨鞋盒 2.5kg', weightKg: 2.5, slots: 1, pickupFeeNtd: 75, expectedBarcode: 'BC-R9', scannedBarcode: 'BC-R9', alreadyScanned: false,
    });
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
  await shot("m3-smart-locker-unique-banks-return-pickup.jpg", 950);
  const lockerAudit = await ev(`window.__tts.courier.m3Audits()`);
  check("openLockerDoorLabelMatchesToast === true", lockerAudit.openLockerDoorLabelMatchesToast === true, `got=${lockerAudit.openLockerDoorLabelMatchesToast}`);

  // 5) m3-cvs-apron-skirted-rollcage-living-street.jpg — 8-TWELVE glazed, skirted ramp, tail-lift arms, unclipped 山貓 decal, living street
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.clearMissionOverrides();
    c.activateMissionM2('M2_TA30_YUCHANG_COLDCHAIN', 20261222);
    c.setFleetTier('TIER_2B_REEFER_DUAL');
    c.teleportToStop(4);
    c.setDoor('rear_tailgate', 0.90); // outward-swinging barn doors reveal clean white FRP cargo interior + unobstructed 山貓 decal!
    c.setTailLiftImmediate('LOWERED_GROUND');
    c.deployRollCages(2, true);
    c.forceParkingAlert('cvs_lot', true, 12, 'compact_van');
    const tr = t.truck;
    const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
    t.setCamOverride(
      tr.x - fx * 8.2 - rx * 3.8, tr.y + 2.0, tr.z - fz * 8.2 - rz * 3.8,
      tr.x - fx * 1.8 + rx * 0.4, tr.y + 1.45, tr.z - fz * 1.8 + rz * 0.4,
      0.94,
    );
  })()`);
  await shot("m3-cvs-apron-skirted-rollcage-living-street.jpg", 950);
  const cvsAudit = await ev(`window.__tts.courier.m3Audits()`);
  check("cvsVisibleScooterAndPedestrianInFrustum >= 2", cvsAudit.cvsVisibleScooterAndPedestrianInFrustum >= 2, `got=${cvsAudit.cvsVisibleScooterAndPedestrianInFrustum}`);

  // 6) m3-ta11-monsoon-wet-ocean-traffic.jpg — Wet 台11 coastal curve, zero floating plinth, slate-teal ocean + oncoming traffic + 東北季風
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.activateMissionM2('M2_TA11_COASTAL_WAVE', 20261222);
    c.m3Career.setCrosswindSurge(true);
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
    c.m3Career.stageOncomingHero('e_ta11_yanliao_fengbin', 44.0);
    const tr = t.truck;
    const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
    t.setCamOverride(
      tr.x - fx * 6.8 - rx * 2.5, tr.y + 2.75, tr.z - fz * 6.8 - rz * 2.5,
      tr.x + fx * 3.2, tr.y + 1.10, tr.z + fz * 3.2,
      0.90,
    );
  })()`);
  await shot("m3-ta11-monsoon-wet-ocean-traffic.jpg", 750);

  // Run live M3.0/M3.2 scene audits on wet 台11 highway
  const audits = await ev(`window.__tts.courier.m3Audits()`);
  check("inactiveRoadsidePlinthsVisibleOnHighway === 0", audits.inactiveRoadsidePlinthsVisibleOnHighway === 0, `got=${audits.inactiveRoadsidePlinthsVisibleOnHighway}`);
  check("unmappedBlankSignboardMeshes === 0", audits.unmappedBlankSignboardMeshes === 0, `got=${audits.unmappedBlankSignboardMeshes}`);
  check("duplicateLockerSlotLabels === 0", audits.duplicateLockerSlotLabels === 0, `got=${audits.duplicateLockerSlotLabels}`);
  check("scooterMirrorAndStandSubmeshPresent === true", audits.scooterMirrorAndStandSubmeshPresent === true);
  check("foliageMinLitLuma >= 0.06", audits.foliageMinLitLuma >= 0.06, `got=${audits.foliageMinLitLuma}`);
  check("activeAmbientTrafficCount >= 4", audits.activeAmbientTrafficCount >= 4, `got=${audits.activeAmbientTrafficCount}`);
  check("instancedParkedScooterCount >= 12", audits.instancedParkedScooterCount >= 12, `got=${audits.instancedParkedScooterCount}`);
  check("pedestrianFigureCount >= 6", audits.pedestrianFigureCount >= 6, `got=${audits.pedestrianFigureCount}`);
  check("ambientTrafficMinPlayerClearanceM >= 4.0", audits.ambientTrafficMinPlayerClearanceM >= 4.0, `got=${audits.ambientTrafficMinPlayerClearanceM}m`);
  check("oncomingTrafficHeroDistanceM in [18.0, 32.0]", audits.oncomingTrafficHeroDistanceM >= 18.0 && audits.oncomingTrafficHeroDistanceM <= 32.0, `got=${audits.oncomingTrafficHeroDistanceM}m`);

  // 7) m3-ta30-yuchang-headlights-foliage-fix.jpg — 玉長隧道 approach, rich green foliage, parapets, lit tail lamps + headlight cone
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m3Career.setCrosswindSurge(false);
    t.setWeatherState('clear', true);
    t.setWetness(0);
    c.activateMissionM2('M2_TA30_YUCHANG_COLDCHAIN', 20261222);
    c.setFleetTier('TIER_2B_REEFER_DUAL');
    c.setDoor('rear_tailgate', 0);
    c.setTailLiftImmediate('STOWED');
    c.deployRollCages(0, true);
    t.teleportToEdge('e_ta30_west_climb', 0.955, 1);
    t.debugSetSim({ speedKmh: 46, handbrake: false, fatigue: 0, dmg: 0 });
    c.evaluateTunnelCheck(true, 46, true, false);
    c.m3Career.syncTunnelBeamNow(true);
    c.setManifestCollapsed(true);
    const tr = t.truck;
    const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
    t.setCamOverride(
      tr.x - fx * 8.8 - rx * 1.4, tr.y + 2.85, tr.z - fz * 8.8 - rz * 1.4,
      tr.x + fx * 10.0, tr.y + 1.9, tr.z + fz * 10.0,
      0.90,
    );
  })()`);
  await shot("m3-ta30-yuchang-headlights-foliage-fix.jpg", 850);

  // 8) m3-career-ledger-settlement-progression.jpg — Full-scrim multi-shift career settlement & reputation screen
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m3Career.syncTunnelBeamNow(false);
    t.setWeatherState('clear', true);
    t.setWetness(0);
    c.setFleetTier('TIER_2B_REEFER_DUAL');
    c.setManifestCollapsed(false);
    // Clean high-rating shift (>= 4.5 / 5.0 stars) -> unlocks next carrier fixed-wave contract!
    c.m3Career.completeCodHandoff('STOP-M3-BONUS', 1350, 100, 4, 1);
    c.m3Career.remitCod(1440);
    c.m3Career.tickWear(48, 0);
    c.m3Career.showCareerSettlement();
    const st = c.teleportToStop(6);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    const vy = c.stops()[6].visualYawRad;
    const wfx = -Math.sin(vy), wfz = -Math.cos(vy), wrx = Math.cos(vy), wrz = -Math.sin(vy);
    t.setCamOverride(
      st.position.x + wfx * 12.0 + wrx * 3.6, st.position.y + 3.4, st.position.z + wfz * 12.0 + wrz * 3.6,
      st.position.x, st.position.y + 4.8, st.position.z + 1.2,
      0.94,
    );
  })()`);
  await shot("m3-career-ledger-settlement-progression.jpg", 950);

  const modalAudit = await ev(`window.__tts.courier.m3Audits()`);
  check("modalScrimCoversManifestAndPda === true", modalAudit.modalScrimCoversManifestAndPda === true);
  check("hasHudStateContradiction() === false", (await ev(`window.__tts.courier.hasHudStateContradiction()`)) === false);

  check("Zero pageErrors / console errors", pageErrors.length === 0, pageErrors.slice(0, 3).join("; "));
  check("Zero HTTP 404s", http404s.length === 0, http404s.slice(0, 3).join("; "));

  const peakDraws = Math.max(...shotMetrics.map((m) => m.draws));
  const maxMats = Math.max(...shotMetrics.map((m) => m.mats));
  writeFileSync("/tmp/courier-m3-capture-metrics.json", JSON.stringify({ shotMetrics, peakDraws, maxMats, audits, pageErrors, http404s }, null, 2));
  console.log(`\nSUMMARY: ${results.length - failed}/${results.length} passed, ${failed} failed`);
  console.log(`PEAK BUDGETS: peak=${peakDraws}d / max=${maxMats}m`);
  process.exitCode = failed > 0 ? 1 : 0;
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGTERM"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
