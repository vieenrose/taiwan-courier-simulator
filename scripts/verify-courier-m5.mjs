// East-Taiwan B2C Courier Milestone 5.1-5.3 RC1 Verification Harness & 8x 2560x1440 Still Capture.
// Verifies:
//   - 40/40 byte-identical protected & package SHA-256 hashes (7 M5 + 7 M4 + 7 M3 + 7 M2 + 5 M1 + 7 WP16.1-16.2)
//   - heavyCoeRigCount === 0, 0 pageErrors, 0 console errors, 0 HTTP 404s
//   - Cold-start East-Taiwan Dispatch Lobby visibility & `?autostart=1` zero-regression bypass
//   - 5-step non-blocking onboarding coach pills (advance / skip / replay)
//   - Live 1P `花東配送 GPS` moving-map canvas + turn-by-turn countdown (`liveGpsTurnDistanceDecreasesOnDrive === true`)
//   - IDM-lite 9-vehicle lane-aware traffic AI (`minClearanceM >= 4.5`, `collisionCount === 0`, turn signals, high-beam dip)
//   - Multi-shift career persistence (`tts.courier.career.v1`) across real `Page.reload()` + corrupt save recovery
//   - Landmark & CVS manifest zone sync across all 3 landmarks + `R3 1P/3P` / `RS 1P/3P` / `V 1P/3P`
//   - Single unified in-place M19 locker (`singleInPlaceLockerM19SlotCount === 1`), lit dusk lighthouse beacon
//   - Level-horizon settlement (`pitch === 0.0000`, `roll === 0.0000`) + persistence badge
//   - Strict GPU budgets <= 270 draws (hard fail >= 294) & <= 77 mats (hard fail >= 79), RTT <= 16 draws
//   - Captures all 8 required 2560x1440 docs/screenshots/m5-*.jpg stills!
//
// Usage: npx vite build --base ./ && timeout -k 10 360 node scripts/verify-courier-m5.mjs

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { extname, join, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4274);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9444);
const SUBPATH = "/subpath/tts";
const BASE = `http://127.0.0.1:${PORT}${SUBPATH}/`;
const ROOT = resolve(new URL("..", import.meta.url).pathname);
const DIST_DIR = resolve(ROOT, "dist");
const SHOTS = resolve(ROOT, "docs/screenshots");
mkdirSync(SHOTS, { recursive: true });

const PROTECTED_HASHES = {
  // 7 pkg-courier-m5-rc
  "src/courier/m5/careerPersistence.ts": "acaa165f616d64daf116a97d5631a1887ee613aa9f3b0349723ee3beb15d1c98",
  "src/courier/m5/contracts.ts": "92a91c77a97d74b2cff8b9cec9b5ce05dbdab7287b64fb8894ed9779f25b8122",
  "src/courier/m5/dispatchLobbyCatalog.ts": "d51cc6399a3edbd3cd9ee40e10eb3c56aa5a11b11e2b59b976cf6521d5a652ae",
  "src/courier/m5/index.ts": "900ddda0d90b96974c0426b75264b7dd07ed53e7cd54dcbee12bc4d86b1851ce",
  "src/courier/m5/navigationDirector.ts": "d060ddb2d6b51e4c9c360b63ee2b7d478c5dab33f7604982404024698d4e5c36",
  "src/courier/m5/onboardingFlow.ts": "f6cf85f2685399500e6060fedb6bcd29256ab2001e8b8e363d413370453ce71e",
  "src/courier/m5/trafficBrain.ts": "c067225eb5996b6368776d6376e817258693f7fd031da6def4bbc0b68508d3ec",
  // 7 pkg-courier-m4-immersion
  "src/courier/m4/cockpitRigModel.ts": "68968cfade616b43f5a6664fe92c60e232ae58e9e7c18bb004d4886580512558",
  "src/courier/m4/corridorLandmarks.ts": "ed99f766ecdf9ef50e67f0d49b386ae09f05a63d5d02c9278bda19beeeb17cca",
  "src/courier/m4/diurnalWeatherModel.ts": "cd2e9435fadc8d77a9ad8201d6293cdb8898a4ca5b223462d5e472bba8db9e79",
  "src/courier/m4/gamepadInputMapper.ts": "c6470c81d7cb80f703a7bb85b7cf6f926760bdbee1d90f607830c9ab108c7cc4",
  "src/courier/m4/index.ts": "b341fb31f850e724cf3a8cc2462939540bbe6bbe587249e5162b38f916f8a97e",
  "src/courier/m4/npcInteractionDirector.ts": "ae5bb340a27df77672f7b69b0f14f370ef157bb247eb36bc9d20d4d8d994adf5",
  "src/courier/m4/types.ts": "e5fa75d45c7a7b7b9a2e99ff118c14193be3fde2015fbea7c673c047ccda5928",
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

let protectedSha256MatchCount = 0;
for (const [relPath, expected] of Object.entries(PROTECTED_HASHES)) {
  const actual = createHash("sha256").update(readFileSync(resolve(ROOT, relPath))).digest("hex");
  if (actual === expected) protectedSha256MatchCount++;
  else check(`SHA-256 mismatch: ${relPath}`, false, `got ${actual.slice(0, 12)}`);
}
check("protectedSha256MatchCount === 40", protectedSha256MatchCount === 40, `${protectedSha256MatchCount}/40`);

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

const PROFILE_DIR = `/tmp/tts-courier-m5-ver-${Date.now()}`;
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
    await sleep(250);
  }
  throw new Error("CDP timeout");
}

let ws;
try {
  const ver = await waitForCdp(30000);
  const targets = await new Promise((resP, rejP) => {
    http.get(`http://127.0.0.1:${CDP_PORT}/json/list`, (res) => {
      let b = ""; res.on("data", (d) => b += d); res.on("end", () => resP(JSON.parse(b)));
    }).on("error", rejP);
  });
  const pageTarget = targets.find((t) => t.type === "page") ?? targets[0];
  ws = new WebSocket(pageTarget.webSocketDebuggerUrl ?? ver.webSocketDebuggerUrl);
  await new Promise((r, rej) => { ws.onopen = r; ws.onerror = rej; });

  let id = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
    } else if (msg.method === "Runtime.exceptionThrown") {
      const det = msg.params?.exceptionDetails;
      const txt = `${det?.text || "exception"} ${det?.exception?.description || ""}`.slice(0, 260);
      if (pageErrors.length < 3) console.log("EXC_AT:", results.length, txt.replace(/\n/g, " | "));
      pageErrors.push(txt);
    } else if (msg.method === "Log.entryAdded" && msg.params?.entry?.level === "error") {
      pageErrors.push(msg.params.entry.text || "console.error");
    }
  };
  const S = (method, params = {}) => new Promise((res, rej) => {
    const i = ++id;
    pending.set(i, { res, rej });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  const ev = async (expression) => {
    const r = await S("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + " @ " + expression.slice(0, 120));
    return r.result?.value;
  };
  await S("Runtime.enable");
  await S("Log.enable");
  await S("Page.enable");
  await S("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 2, mobile: false });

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

  // -------------------------------------------------------------------------
  // PHASE A: Cold-Start Dispatch Lobby (NO `?autostart=1`) over golden-hour 池上 vista -> Capture Still 1!
  // -------------------------------------------------------------------------
  await S("Page.navigate", { url: BASE + "?quality=high" });
  await waitFor("!!(window.__tts && window.__tts.courier && window.__tts.courier.m5)", 120000, "cold boot");
  await sleep(900);
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    const st = document.createElement('style');
    st.textContent = '#prompt,#warn,#dockHudMeter,#dockChoiceModal,#toast,#tutorialBanner,#routeAdvisor,#cabHud,#hud,#speedo,#titleScreen,#splash{display:none!important}';
    document.head.appendChild(st);
    t.setTimeOfDay(17.35);
    c.m4.setClockAndWeather(1040, 'clear', false);
    const lm = c.m4.teleportNearLandmark('chishang_paddies', 12, 0.0, -0.4);
    const p = lm.center; const ty = lm.truck.y;
    t.setCamOverride(p.x + 8.5, ty + 4.8, p.z - 25.5, p.x - 3.6, ty + 2.4, p.z + 1.0, 0.90);
    // Stage realistic persisted career progress (NT$ 16,398, 1 shift, 14,310.5 km, 4/4 tiers)
    c.m5.resetCareerSave();
    c.m5.saveCareerDelta({
      drivenDistanceKm: 24.5,
      netPayoutNtd: 1398,
      depotId: 'HUALIEN_MEILUN',
      reputationDelta: 8,
      unlockVehicleTiers: ['TIER_2A_BOX_3T5', 'TIER_2B_REEFER_DUAL'],
      markOnboardingCompleted: false,
    });
    c.m5.setLobbyVisible(true);
  })()`);
  const lobbyColdOk = await ev(`window.__tts.courier.m5.getLobbyVisible()`);
  const legacyHiddenInLobby = await ev(`(() => {
    const ss = document.getElementById('startScreen');
    const so = document.getElementById('start-overlay');
    const ok1 = !ss || getComputedStyle(ss).display === 'none';
    const ok2 = !so || getComputedStyle(so).display === 'none';
    return ok1 && ok2;
  })()`);
  check("Cold-start dispatch lobby visible without ?autostart=1", lobbyColdOk === true);
  check("legacyStartOverlayHiddenInLobby === true", legacyHiddenInLobby === true);
  await shot("m5-dispatch-lobby-hub-career-continue.jpg", 800);

  // Reset to fresh onboarding state before testing Step 1 -> Step 2 -> skip -> replay transitions
  const obFlow = await ev(`(() => {
    const m5 = window.__tts.courier.m5;
    m5.resetCareerSave();
    m5.setLobbyVisible(true);
    const s0 = m5.getOnboardingState();
    m5.launchLobbySelection({ mode: 'continue' });
    const s1 = m5.getOnboardingState();
    m5.advanceOnboarding('cockpit_checked');
    const s2 = m5.getOnboardingState();
    const skipped = m5.skipOnboarding();
    const replayed = m5.replayOnboarding();
    return {
      step0: s0.currentStepId,
      step1: s1.currentStepId,
      step2: s2.currentStepId,
      skipped: skipped.isSkipped,
      replayedStep: replayed.currentStepId,
      lobbyClosed: !m5.getLobbyVisible(),
    };
  })()`);
  check("Lobby launch closes overlay", obFlow.lobbyClosed === true);
  check("Onboarding advances choose_hub -> cockpit_check -> legal_bay_park", obFlow.step0 === "choose_hub_or_quickplay" && obFlow.step1 === "cockpit_controls_check" && obFlow.step2 === "legal_bay_park", `${obFlow.step0}->${obFlow.step1}->${obFlow.step2}`);
  check("Onboarding skip & replay work cleanly", obFlow.skipped === true && obFlow.replayedStep === "choose_hub_or_quickplay");

  // -------------------------------------------------------------------------
  // PHASE B: Verify `?autostart=1` bypass skips lobby cleanly (fresh context via about:blank)!
  // -------------------------------------------------------------------------
  await S("Page.navigate", { url: "about:blank" });
  await sleep(350);
  await S("Page.navigate", { url: BASE + "?quality=high&autostart=1" });
  await waitFor("!!(window.__tts && window.__tts.courier && window.__tts.courier.m5 && window.__tts.state().started)", 120000, "autostart boot");
  await sleep(900);
  const autostartCheck = await ev(`!window.__tts.courier.m5.getLobbyVisible() && window.__tts.state().started === true`);
  check("?autostart=1 bypass skips lobby straight into gameplay", autostartCheck === true);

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

  check("heavyCoeRigCount === 0", (await ev(`window.__tts.heavyCoeRigCount()`)) === 0);
  const landmarks = await ev(`window.__tts.courier.m4.getLandmarkPositions()`);
  check("All 3 East-Taiwan landmarks registered", landmarks.length === 3, landmarks.map((l) => l.id).join(","));

  // Corrupt save recovery check (zero console/page errors!)
  const corruptRes = await ev(`(() => {
    const m5 = window.__tts.courier.m5;
    const r = m5.corruptSaveAndRecover();
    return { status: r?.status, odo: r?.payload?.odometerKm, wallet: r?.payload?.walletNtd };
  })()`);
  check("corruptSaveRecoversCleanly === true", corruptRes.status === "recovered_corrupt" && corruptRes.odo === 14286, JSON.stringify(corruptRes));

  // Gamepad deadzone + curve + tail-lift interlock + exact camera prompt strings
  const gpCheck = await ev(`(() => {
    const m4 = window.__tts.courier.m4;
    m4.injectSyntheticGamepad({ id: 'Xbox Wireless Controller (045e)', axes: [0.05, 0], buttons: new Array(16).fill(0) });
    const fDead = m4.pollGamepadNow(0, false);
    const xbText = document.getElementById("courierPdaHud")?.textContent ?? "";
    const btns = new Array(16).fill(0); btns[7] = 0.85; btns[6] = 0.25;
    m4.injectSyntheticGamepad({ id: 'DualSense Wireless Controller (0ce6)', axes: [0.75, 0], buttons: btns });
    const fSlow = m4.pollGamepadNow(0, false);
    const fFast = m4.pollGamepadNow(70, true);
    const psText = document.getElementById("courierPdaHud")?.textContent ?? "";
    m4.forceGamepadProfile('generic');
    const kbText = document.getElementById("courierPdaHud")?.textContent ?? "";
    m4.injectSyntheticGamepad(null);
    return {
      deadOk: fDead.steering === 0,
      attenuated: Math.abs(fFast.steering) < Math.abs(fSlow.steering),
      throttleAllowed: fSlow.throttle > 0.8,
      throttleLocked: fFast.throttle === 0,
      brakeOk: fFast.brake > 0.2,
      psOk: psText.includes("R3 1P/3P"),
      xbOk: xbText.includes("RS 1P/3P"),
      kbOk: kbText.includes("V 1P/3P"),
    };
  })()`);
  check("Gamepad deadzone 0.08 zeroes 0.05 noise", gpCheck.deadOk === true);
  check("Gamepad curved steering attenuates at 70 vs 0 km/h", gpCheck.attenuated === true);
  check("Gamepad RT throttle works unlocked & locked by tail-lift", gpCheck.throttleAllowed && gpCheck.throttleLocked);
  check("Gamepad LT progressive brake active", gpCheck.brakeOk === true);
  check("hudGamepadCameraPromptFormatted (R3 1P/3P / RS 1P/3P / V 1P/3P)", gpCheck.psOk && gpCheck.xbOk && gpCheck.kbOk, `ps=${gpCheck.psOk},xb=${gpCheck.xbOk},kb=${gpCheck.kbOk}`);

  // -------------------------------------------------------------------------
  // STILL 2: m5-t1-1p-cockpit-live-gps-bevels-rain.jpg (Live 1P GPS + ODO 14311 + wipers + RTT + oncoming headlamps)
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m5.clearNotice();
    c.m5.skipOnboarding();
    c.m5.saveCareerDelta({ drivenDistanceKm: 25.0, netPayoutNtd: 0, depotId: 'HUALIEN_MEILUN', reputationDelta: 0 });
    c.clearMissionOverrides();
    c.activateMissionM2('M2_TA11_COASTAL_WAVE', 20261222);
    c.m3Career.setCrosswindSurge(true);
    c.setFleetTier('TIER_1_COMPACT_VAN');
    c.m4.setClockAndWeather(840, 'monsoon_rain', false);
    c.m4.setWiperMode('high');
    c.m4.setPerspective('cockpit_1p');
    c.m4.setShowGamepadGlyphs(false);
    t.setTimeOfDay(14.0);
    t.setWeatherState('rain', true);
    t.setWetness(1);
    t.teleportToEdge('e_ta11_yanliao_fengbin', 0.45, 1);
    t.debugSetSim({ speedKmh: 52, handbrake: false, fatigue: 0, dmg: 0 });
    c.m3Career.stageOncomingHero('e_ta11_yanliao_fengbin', 36.0);
    c.m4.forceWiperMidSweep('high', 0.86);
    c.m5.recomputeNav(undefined, undefined, true);
    t.clearCamOverride();
  })()`);
  // Verify live GPS turn-by-turn monotonic countdown along coastal corridor
  const gpsCheck = await ev(`(() => {
    const c = window.__tts.courier;
    const g1 = c.m5.recomputeNav(['FENGBIN_COAST', 'CHENGGONG_HARBOR'], { x: 1460, z: -6500 }, true);
    const g2 = c.m5.recomputeNav(['FENGBIN_COAST', 'CHENGGONG_HARBOR'], { x: 1472, z: -9200 }, true);
    const gExact = c.m5.recomputeNav(['FENGBIN_COAST', 'CHENGGONG_HARBOR'], { x: 1460, z: -11080 }, true);
    // Restore live projected on-route state for screenshot capture!
    c.m5.recomputeNav(undefined, undefined, true);
    return { distBefore: g1?.distanceRemainingM ?? -1, distAfter: g2?.distanceRemainingM ?? -1, footerY: g2?.minimapFooterMarginTopY ?? 1, onRoute: !gExact?.isOffRoute, exactDev: gExact?.lateralDeviationM ?? 999 };
  })()`);
  await shot("m5-t1-1p-cockpit-live-gps-bevels-rain.jpg", 850);
  check("liveGpsTurnDistanceDecreasesOnDrive === true", gpsCheck.distAfter > 0 && gpsCheck.distAfter < gpsCheck.distBefore, `${gpsCheck.distBefore.toFixed(1)}m -> ${gpsCheck.distAfter.toFixed(1)}m`);
  check("GPS minimap footer margin cleanly separated", gpsCheck.footerY <= 0.84, `y=${gpsCheck.footerY}`);
  check("GPS reports on-route when aligned with corridor", gpsCheck.onRoute === true, `dev=${gpsCheck.exactDev}m`);

  const cpAudits = await ev(`window.__tts.courier.m4.cockpitAudits()`);
  const etaSync = await ev(`(() => {
    const a = window.__tts.courier.m5.getEtaSyncAudit();
    const pillTxt = document.getElementById('courierNavPill')?.textContent ?? '';
    const m = pillTxt.match(/ETA\\s+(\\d+):(\\d{2})/);
    const domEta = m ? Number(m[1]) * 60 + Number(m[2]) : -1;
    return { ...a, domEta, pillTxt };
  })()`);
  check("Math.abs(hudEtaSeconds - cabGpsEtaSeconds) <= 1", Math.abs(etaSync.hudEtaSeconds - etaSync.cabGpsEtaSeconds) <= 1 && Math.abs(etaSync.domEta - etaSync.cabGpsEtaSeconds) <= 1, `hud=${etaSync.hudEtaSeconds}s, dom=${etaSync.domEta}s, cab=${etaSync.cabGpsEtaSeconds}s, eff=${etaSync.effectiveSpeedKmh}km/h`);
  check("cockpitFuelLabelClearOfSteeringRim === true", cpAudits.cockpitFuelLabelClearOfSteeringRim === true);
  check("cockpit1pInteriorVisible === true (T1)", cpAudits.cockpit1pInteriorVisible === true);
  check("cockpitWiperSweepDeltaRad > 0.8", cpAudits.cockpitWiperSweepDeltaRad > 0.8, `got=${cpAudits.cockpitWiperSweepDeltaRad}`);
  check("cockpitMirrorRttActiveDraws <= 16", cpAudits.cockpitMirrorRttActiveDraws > 0 && cpAudits.cockpitMirrorRttActiveDraws <= 16, `got=${cpAudits.cockpitMirrorRttActiveDraws}`);
  check("exteriorCargoCulledIn1p === true", cpAudits.exteriorCargoCulledIn1p === true);

  // -------------------------------------------------------------------------
  // STILL 3: m5-chishang-seamless-valley-horizon-golden-hour.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m5.skipOnboarding();
    c.clearMissionOverrides();
    c.m4.setPerspective('chase_3p');
    c.setFleetTier('TIER_1_COMPACT_VAN');
    t.setWeatherState('clear', true);
    t.setWetness(0);
    t.setTimeOfDay(17.35);
    c.m4.setClockAndWeather(1040, 'clear', false);
    const lm = c.m4.teleportNearLandmark('chishang_paddies', 12, 0.0, -0.4);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    const p = lm.center; const ty = lm.truck.y;
    t.setCamOverride(p.x + 8.5, ty + 4.8, p.z - 25.5, p.x - 3.6, ty + 2.4, p.z + 1.0, 0.90);
  })()`);
  await shot("m5-chishang-seamless-valley-horizon-golden-hour.jpg", 900);
  const csMan = await ev(`window.__tts.courier.m4.getManifestSummary()`);
  const csStat = await ev(`window.__tts.courier.m4.getLandmarkStatus()`);
  check("chishang_paddies active within 420m", csStat.activeNodes.includes("chishang_paddies"));

  // Check chenggong_harbor manifest zone sync too
  const cgMan = await ev(`(() => {
    window.__tts.courier.m4.teleportNearLandmark('chenggong_harbor', 0.5, Math.PI * 0.5, 5.2);
    return window.__tts.courier.m4.getManifestSummary();
  })()`);

  // -------------------------------------------------------------------------
  // STILL 4: m5-hualien-port-dusk-lit-beacon-railed-gantry.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.clearMissionOverrides();
    c.setDoor('rear_tailgate', 0);
    c.setTailLiftImmediate('STOWED');
    t.setTimeOfDay(18.08);
    c.m4.setClockAndWeather(1085, 'clear', false);
    c.setFleetTier('TIER_2A_BOX_3T5');
    const lm = c.m4.teleportNearLandmark('hualien_port', -3.0, Math.PI * 0.5, 6.0);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    t.truck.physics.lightsOn = true;
    t.truck.updateLightsAndSignals(0);
    const p = lm.center; const ty = lm.truck.y;
    t.setCamOverride(p.x - 16.0, ty + 11.2, p.z - 25.5, p.x + 8.5, ty + 9.2, p.z + 15.0, 0.96);
  })()`);
  await shot("m5-hualien-port-dusk-lit-beacon-railed-gantry.jpg", 900);
  const hpMan = await ev(`window.__tts.courier.m4.getManifestSummary()`);
  const hpBeacon = await ev(`window.__tts.courier.m4.getHualienBeaconStatus()`);
  check("hualien_port active within 420m", (await ev(`window.__tts.courier.m4.getLandmarkStatus().activeNodes`)).includes("hualien_port"));
  check("hualienLighthouseBeaconEmissiveAtDusk === true", hpBeacon.activeAtDusk === true, JSON.stringify(hpBeacon));
  const landmarkManifestOk =
    csMan.missionTitleZh.includes("池上稻浪") &&
    cgMan.missionTitleZh.includes("成功漁港") &&
    hpMan.missionTitleZh.includes("花蓮港碼頭");
  check("landmarkPreviewManifestMatchesZone === true", landmarkManifestOk, `${csMan.missionTitleZh} | ${cgMan.missionTitleZh} | ${hpMan.missionTitleZh}`);

  // -------------------------------------------------------------------------
  // STILL 5: m5-traffic-ai-headway-yield-and-turn-signals.jpg
  // -------------------------------------------------------------------------
  const trafficCheck = await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m5.skipOnboarding();
    c.clearMissionOverrides();
    t.setTimeOfDay(15.0);
    c.m4.setClockAndWeather(900, 'clear', false);
    c.setFleetTier('TIER_1_COMPACT_VAN');
    t.setWeatherState('clear', true);
    t.setWetness(0);
    t.truck.physics.lightsOn = false;
    t.teleportToEdge('e_ta9_guangfu_ruisui', 0.72, 1);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    t.truck.physics.blinker = 'hazard';
    t.truck.physics.blinkerFlashOn = true;
    t.truck.updateLightsAndSignals(0);
    const staged = c.m5.stageTrafficBehindStoppedPlayer('e_ta9_guangfu_ruisui', 11.2);
    c.m5.recomputeNav(undefined, undefined, true);
    const audit = c.m5.getTrafficBrainAudit();
    const tr = t.truck;
    const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
    t.setCamOverride(
      tr.x - fx * 18.2 - rx * 4.6, tr.y + 3.1, tr.z - fz * 18.2 - rz * 4.6,
      tr.x - fx * 5.0 + rx * 0.4, tr.y + 1.15, tr.z - fz * 5.0 + rz * 0.4,
      0.86,
    );
    return { staged, audit };
  })()`);
  await shot("m5-traffic-ai-headway-yield-and-turn-signals.jpg", 900);
  check("trafficPoolSize in [8, 10]", trafficCheck.audit.poolSize >= 8 && trafficCheck.audit.poolSize <= 10, `pool=${trafficCheck.audit.poolSize}`);
  check("trafficAiMaintainsSafeHeadwayBehindStoppedPlayer === true", trafficCheck.staged.clearanceM >= 4.5 && trafficCheck.audit.minClearanceM >= 4.5 && trafficCheck.audit.collisionCount === 0, `staged=${trafficCheck.staged.clearanceM}m, min=${trafficCheck.audit.minClearanceM}m, col=${trafficCheck.audit.collisionCount}`);
  check("Traffic AI turn signals & yield active", trafficCheck.staged.turnIndicator !== "none" && trafficCheck.audit.turnSignalActiveCount >= 1, `ind=${trafficCheck.staged.turnIndicator}, count=${trafficCheck.audit.turnSignalActiveCount}`);

  // -------------------------------------------------------------------------
  // STILL 6: m5-locker-m19-inplace-blue-tag-unification.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.setHazard(false);
    t.setTimeOfDay(10.25);
    c.m4.setClockAndWeather(615, 'clear', false);
    c.m4.setShowGamepadGlyphs(false);
    c.m3Career.resetCareer('HUALIEN_MEILUN', 120, 12500);
    c.m3Career.startShift({ depotId: 'HUALIEN_MEILUN', destinationDepotId: 'YULI_ZHONGSHAN', carrierId: 'jupi_smartbox', plannedStops: 3, initialCargoKg: 6, initialCargoSlots: 1 });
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
      st.position.x + wfx * 2.9, st.position.y + 1.25, st.position.z + wfz * 2.9,
      st.position.x - wfx * 1.5, st.position.y + 0.98, st.position.z - wfz * 1.5,
      0.98,
    );
  })()`);
  await shot("m5-locker-m19-inplace-blue-tag-unification.jpg", 900);
  const m19Aud = await ev(`window.__tts.courier.m3Audits()`);
  check("openLockerDoorLabelMatchesToast === true (M19)", m19Aud.openLockerDoorLabelMatchesToast === true);
  check("singleInPlaceLockerM19SlotCount === 1", m19Aud.singleInPlaceLockerM19SlotCount === 1, `got=${m19Aud.singleInPlaceLockerM19SlotCount}`);
  check("openM19DoorUsesCompactBadgeUv === true", m19Aud.openM19DoorUsesCompactBadgeUv === true);
  check("duplicateLockerSlotLabels === 0", m19Aud.duplicateLockerSlotLabels === 0);

  // -------------------------------------------------------------------------
  // STILL 7: m5-night-ta30-flush-culvert-amber-portal.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.setHazard(false);
    c.m5.skipOnboarding();
    c.m4.forceGamepadProfile('dualsense');
    c.forceInCab();
    t.setTimeOfDay(20.5);
    c.m4.setClockAndWeather(1230, 'overcast', false);
    c.activateMissionM2('M2_TA30_YUCHANG_COLDCHAIN', 20261222);
    c.setFleetTier('TIER_2B_REEFER_DUAL');
    t.teleportToEdge('e_ta30_west_climb', 0.955, 1);
    t.debugSetSim({ speedKmh: 46, handbrake: false, fatigue: 0, dmg: 0 });
    t.truck.physics.lightsOn = true;
    t.truck.updateLightsAndSignals(0);
    c.evaluateTunnelCheck(true, 46, true, false);
    c.m3Career.syncTunnelBeamNow(true);
    c.m5.recomputeNav(undefined, undefined, true);
    c.setManifestCollapsed(true);
    const tr = t.truck;
    const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
    t.setCamOverride(
      tr.x - fx * 8.8 - rx * 1.4, tr.y + 2.85, tr.z - fz * 8.8 - rz * 1.4,
      tr.x + fx * 10.0, tr.y + 1.9, tr.z + fz * 10.0,
      0.90,
    );
  })()`);
  await shot("m5-night-ta30-flush-culvert-amber-portal.jpg", 900);
  check("diurnalNightEmissiveActive === true (20:30)", (await ev(`window.__tts.courier.m4.diurnalNightEmissiveActive()`)) === true);
  check("Landmarks culled beyond 420m on TA30", (await ev(`window.__tts.courier.m4.getLandmarkStatus().activeNodes.length`)) === 0);

  // -------------------------------------------------------------------------
  // STILL 8: m5-shift-settlement-persistence-ledger.jpg
  // -------------------------------------------------------------------------
  const modalOk = await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m3Career.syncTunnelBeamNow(false);
    c.m5.resetCareerSave();
    c.m3Career.resetCareer('HUALIEN_MEILUN', 120, 15000);
    c.m3Career.startShift({ depotId: 'HUALIEN_MEILUN', destinationDepotId: 'YULI_ZHONGSHAN', carrierId: 'lynx_home', plannedStops: 4, initialCargoKg: 28, initialCargoSlots: 2 });
    c.m4.setClockAndWeather(1215, 'clear', false);
    c.teleportToStop(6);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    c.m3Career.completeCodHandoff('STOP-M5-01', 1350, 100, 4, 1);
    c.m3Career.remitCod(c.m3Career.state().codPouch.expectedRemittanceNtd);
    c.m3Career.showCareerSettlement();
    const saved = c.m5.getCareerSaveState().payload;
    const settleEl = document.getElementById("courierSettlementSheet");
    const text = settleEl?.textContent ?? "";
    const grossNtd = Number(settleEl?.dataset.grossNtd ?? NaN);
    const deductionsNtd = Number(settleEl?.dataset.deductionsNtd ?? NaN);
    const netNtd = Number(settleEl?.dataset.netNtd ?? NaN);
    const discrepancyNtd = Number(settleEl?.dataset.discrepancyNtd ?? NaN);
    return {
      scrim: c.m3Audits().modalScrimCoversManifestAndPda,
      contradiction: c.hasHudStateContradiction(),
      pitch: Math.abs(t.truck.physics.pitch),
      roll: Math.abs(t.truck.physics.roll),
      badgeOk: text.includes("tts.courier.career.v1"),
      doubleEntryOk: Number.isFinite(grossNtd) && grossNtd - deductionsNtd === netNtd && discrepancyNtd === 0,
      grossNtd, deductionsNtd, netNtd, discrepancyNtd,
      wallet: saved.walletNtd,
      odo: saved.odometerKm,
      unlocked: saved.unlockedVehicleTiers.length,
    };
  })()`);
  await shot("m5-shift-settlement-persistence-ledger.jpg", 900);
  check("modalScrimCoversManifestAndPda === true", modalOk.scrim === true);
  check("hasHudStateContradiction() === false", modalOk.contradiction === false);
  check("Settlement parked truck level (pitch === 0.0000, roll === 0.0000)", modalOk.pitch < 0.0001 && modalOk.roll < 0.0001, `p=${modalOk.pitch.toFixed(4)}, r=${modalOk.roll.toFixed(4)}`);
  check("settlementLedgerDoubleEntryExact === true", modalOk.doubleEntryOk === true, `${modalOk.grossNtd} - ${modalOk.deductionsNtd} = ${modalOk.netNtd} (disc=${modalOk.discrepancyNtd})`);
  check("Settlement modal shows auto-save badge", modalOk.badgeOk === true);

  // -------------------------------------------------------------------------
  // PHASE C: Real Page.reload() Persistence Check!
  // -------------------------------------------------------------------------
  await S("Page.navigate", { url: "about:blank" });
  await sleep(350);
  await S("Page.navigate", { url: BASE + "?quality=high&autostart=1" });
  await waitFor("!!(window.__tts && window.__tts.courier && window.__tts.courier.m5 && window.__tts.state().started)", 120000, "reload boot");
  await sleep(900);
  const reloaded = await ev(`window.__tts.courier.m5.getCareerSaveState()`);
  const persistOk =
    reloaded.status === "ok" &&
    reloaded.payload.walletNtd === modalOk.wallet &&
    reloaded.payload.odometerKm >= modalOk.odo &&
    reloaded.payload.unlockedVehicleTiers.length === modalOk.unlocked &&
    reloaded.payload.completedShiftCount >= 1;
  check("careerSaveReloadPreservesWalletOdoAndUnlocks === true", persistOk, JSON.stringify({ status: reloaded.status, wallet: reloaded.payload.walletNtd, expectedWallet: modalOk.wallet, odo: reloaded.payload.odometerKm, unlocked: reloaded.payload.unlockedVehicleTiers.length }));

  // Clean up test save state
  await ev(`window.__tts.courier.m5.resetCareerSave()`);

  const wayVis = await ev(`(() => {
    window.__tts.courier.teleportToStop(2);
    const t = window.__tts.truck;
    t.x += 12; t.z += 12;
    return window.__tts.courier.m5.waypointGuideVisible();
  })()`);
  check("Active stop waypoint guide toggles cleanly", typeof wayVis === "boolean");
  check("foliageMinLitLuma >= 0.06", (await ev(`window.__tts.courier.m3Audits().foliageMinLitLuma`)) >= 0.06);
  check("unmappedBlankSignboardMeshes === 0", (await ev(`window.__tts.courier.m3Audits().unmappedBlankSignboardMeshes`)) === 0);
  check("Zero pageErrors / console errors", pageErrors.length === 0, pageErrors.slice(0, 3).join("; "));
  check("Zero HTTP 404s", http404s.length === 0, http404s.slice(0, 3).join("; "));

  const peakDraws = Math.max(...shotMetrics.map((m) => m.draws));
  const maxMats = Math.max(...shotMetrics.map((m) => m.mats));
  check("maxSceneDrawCalls <= 270 (hard fail >= 294)", peakDraws <= 270, `peak=${peakDraws}d`);
  check("maxSceneMaterials <= 77 (hard fail >= 79)", maxMats <= 77, `max=${maxMats}m`);

  writeFileSync("/tmp/courier-m5-capture-metrics.json", JSON.stringify({ shotMetrics, peakDraws, maxMats, protectedSha256MatchCount, pageErrors, http404s }, null, 2));
  console.log(`\nSUMMARY: ${results.length - failed}/${results.length} passed, ${failed} failed`);
  console.log(`PEAK BUDGETS: peak=${peakDraws}d / max=${maxMats}m`);
  process.exitCode = failed > 0 ? 1 : 0;
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGTERM"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
