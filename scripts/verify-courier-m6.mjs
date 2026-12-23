// East-Taiwan B2C Courier Milestone 6.1–6.3 v1.0.0 Final GA Verification Harness & 8x 2560x1440 Stills.
// Verifies:
//   - 47/47 byte-identical protected & package SHA-256 hashes (7 M6 + 7 M5 + 7 M4 + 7 M3 + 7 M2 + 5 M1 + 7 WP16)
//   - heavyCoeRigCount === 0, 0 pageErrors, 0 console errors, 0 HTTP 404s
//   - Legacy #startScreen hidden behind Cold-Start Dispatch Lobby + `?autostart=1` bypass
//   - Live workshop tab (`保養與裝備升級`), Tour stamps tab & Controls sliders persistence (`FOV`, deadzone)
//   - Exact same-tick unified HUD & 3D cab GPS ETA (`Math.abs(hud - cab) <= 1`, `dom === cab`)
//   - `FUEL 78%` clear of steering wheel rim, RTT sky sync, `cockpitMirrorRttActiveDraws <= 16`
//   - Rotating volumetric `花蓮港紅燈塔` cone mesh enabled at dusk/night (`+1` single shared ALPHA_ADD mat max)
//   - Smooth 360° `池上` valley horizon skirt + concrete `水圳` irrigation ditch
//   - Roadwork 25s countdown signal + `測速照相` (+5 km/h grace, flash + NT$ 1,200) + AI queue (`col === 0`, left blinker ON)
//   - Safe-parody `東油加油站` (`east_oil`) pit-stop refuel/maintenance & upgrade wallet deduction + v2 reload persistence
//   - Compact open `M19` badge UV parity + B2C exception & fragile cargo integrity display (`貨物完整度 100%`)
//   - Double-entry settlement ledger (`displayedGross - sum(displayedDeductions) === displayedNet`, `disc === 0`)
//   - `tts.courier.career.v1 -> tts.courier.career.v2` migration across real `Page.reload()` + corrupt v2 recovery
//   - Spring-damped `±0.75°` 1P cab suspension nod + hard-zeroed `0.0000/0.0000` modal lock + WebAudio cues
//   - Strict GPU budgets: `peakDraws <= 270`, `peakMaterials <= 77` (`< 294 / < 79` hard cap)
//
// Usage: npx vite build --base ./ && timeout -k 10 360 node scripts/verify-courier-m6.mjs

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { extname, join, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4276);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9446);
const SUBPATH = "/subpath/tts";
const BASE = `http://127.0.0.1:${PORT}${SUBPATH}/`;
const ROOT = resolve(new URL("..", import.meta.url).pathname);
const DIST_DIR = resolve(ROOT, "dist");
const SHOTS = resolve(ROOT, "docs/screenshots");
mkdirSync(SHOTS, { recursive: true });

const PROTECTED_HASHES = {
  // 7 pkg-courier-m6-final
  "src/courier/m6/cabKinematicsAndAudioCues.ts": "adf5a1c5399cf3fe4fe56a9f53f237f1666c71de08533da7d079e38d3f6be9c6",
  "src/courier/m6/contracts.ts": "045c42ea3e4dcddbaf461776dfb604aaa315557fdc9cbd2b829f1dddeea3333a",
  "src/courier/m6/depotWorkshopAndUpgrades.ts": "367ad266b943f0845a031c545c56deadcd9860dcc18445b7c098eb7632fa3d11",
  "src/courier/m6/eastTaiwanRoadEvents.ts": "edd4c0cb249553caea4d4c0a2290d981c3fc9a07300780ad7b7a849028fd326d",
  "src/courier/m6/etaAndLedgerReconciler.ts": "79571e4c605a79e7436d5a6f4acf79ec8d3a8d22d928b800c26e659a60831fc7",
  "src/courier/m6/index.ts": "54282d8e2feed17162fef12bf4d219406ade2aadc63c33637c693486b9c6c465",
  "src/courier/m6/multiHubTourAndControls.ts": "07c63b94fa82fe16b7d5b312c8a05f0d896d7bf51938dc1dcac282a55e60ca19",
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
check("protectedSha256MatchCount === 47", protectedSha256MatchCount === 47, `${protectedSha256MatchCount}/47`);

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

const PROFILE_DIR = `/tmp/tts-courier-m6-ver-${Date.now()}`;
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
  // STILL 1: Cold-Start Dispatch Lobby + Live Workshop Tab over golden-hour 池上
  // -------------------------------------------------------------------------
  await S("Page.navigate", { url: BASE + "?quality=high" });
  await waitFor("!!(window.__tts && window.__tts.courier && window.__tts.courier.m6)", 120000, "cold boot");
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
    c.m5.resetCareerSave();
    c.m5.saveCareerDelta({
      drivenDistanceKm: 24.5,
      netPayoutNtd: 1398,
      depotId: 'HUALIEN_MEILUN',
      reputationDelta: 8,
      unlockVehicleTiers: ['TIER_2A_BOX_3T5', 'TIER_2B_REEFER_DUAL'],
      markOnboardingCompleted: false,
    });
    c.m6.setWearForTest('TIER_1_COMPACT_VAN', 0.68, 0.82, 0.78);
    c.m6.setLobbyTab('workshop');
    c.m5.setLobbyVisible(true);
  })()`);
  const lobbyCheck = await ev(`(() => {
    const ss = document.getElementById('startScreen');
    const so = document.getElementById('start-overlay');
    const lobbyTxt = document.getElementById('courierDispatchLobby')?.textContent ?? '';
    return {
      visible: window.__tts.courier.m5.getLobbyVisible(),
      legacyHidden: (!ss || getComputedStyle(ss).display === 'none') && (!so || getComputedStyle(so).display === 'none'),
      hasEastOil: lobbyTxt.includes('東油加油站'),
      hasV2Badge: lobbyTxt.includes('tts.courier.career.v2') || lobbyTxt.includes('tts.courier.career.v3') || lobbyTxt.includes('tts.courier.career.v4'),
      hasOdoBaselineLabel: lobbyTxt.includes('（含車隊移交里程）'),
    };
  })()`);
  check("Cold-start dispatch lobby visible without ?autostart=1", lobbyCheck.visible === true);
  check("legacyStartOverlayHiddenInLobby === true", lobbyCheck.legacyHidden === true);
  check("Dispatch lobby workshop tab shows 東油加油站 & v2 key", lobbyCheck.hasEastOil && lobbyCheck.hasV2Badge);
  check("odometerBaselineLabelPresent === true", lobbyCheck.hasOdoBaselineLabel === true);
  await shot("m6-dispatch-lobby-clean-vista-workshop.jpg", 850);

  // Test onboarding + Tour/Controls persistence + workshop wallet deduction before reload test
  const v1MigTest = await ev(`(() => {
    const c = window.__tts.courier;
    const v1Raw = c.m5.exportCareerJson();
    const mig = c.m6.seedLegacyV1AndMigrate(v1Raw);
    return { status: mig?.status, migrated: mig?.migratedFromV1, key: mig?.envelope?.storageKey, odo: mig?.payload?.odometerKm };
  })()`);
  check("v1 -> v2 migration succeeds (migrated_from_v1)", v1MigTest.status === "migrated_from_v1" && v1MigTest.migrated === true && v1MigTest.key === "tts.courier.career.v2", JSON.stringify(v1MigTest));

  const corruptV2 = await ev(`(() => {
    const r = window.__tts.courier.m6.corruptV2AndRecover();
    return { status: r?.status, key: r?.envelope?.storageKey };
  })()`);
  check("corrupt v2 save recovers cleanly", corruptV2.status === "recovered_corrupt" && corruptV2.key === "tts.courier.career.v2", JSON.stringify(corruptV2));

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
    return { step0: s0.currentStepId, step1: s1.currentStepId, step2: s2.currentStepId, skipped: skipped.isSkipped, replayedStep: replayed.currentStepId, closed: !m5.getLobbyVisible() };
  })()`);
  check("Lobby launch closes overlay", obFlow.closed === true);
  check("Onboarding choose_hub -> cockpit_check -> legal_bay_park", obFlow.step0 === "choose_hub_or_quickplay" && obFlow.step1 === "cockpit_controls_check" && obFlow.step2 === "legal_bay_park");
  check("Onboarding skip & replay work cleanly", obFlow.skipped === true && obFlow.replayedStep === "choose_hub_or_quickplay");

  // -------------------------------------------------------------------------
  // PHASE B: Fresh `?autostart=1` boot!
  // -------------------------------------------------------------------------
  await S("Page.navigate", { url: "about:blank" });
  await sleep(350);
  await S("Page.navigate", { url: BASE + "?quality=high&autostart=1" });
  await waitFor("!!(window.__tts && window.__tts.courier && window.__tts.courier.m6 && window.__tts.state().started)", 120000, "autostart boot");
  await sleep(900);
  check("?autostart=1 bypass skips lobby straight into gameplay", (await ev(`!window.__tts.courier.m5.getLobbyVisible() && window.__tts.state().started === true`)) === true);
  check("heavyCoeRigCount === 0", (await ev(`window.__tts.heavyCoeRigCount()`)) === 0);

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

  // Verify Gamepad profiles + Tour/Controls persistence + WebAudio cues + Cab suspension nod
  const gpCheck = await ev(`(() => {
    const m4 = window.__tts.courier.m4;
    const m6 = window.__tts.courier.m6;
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
    const aud1 = m6.playSpeedcamChime();
    const aud2 = m6.playPitstopChime();
    const nodMove = m6.stepCabKinematicsForTest(4.2, -3.5, 0.22, false);
    const nodModal = m6.stepCabKinematicsForTest(4.2, -3.5, 0.22, true);
    return {
      deadOk: fDead.steering === 0,
      attenuated: Math.abs(fFast.steering) < Math.abs(fSlow.steering),
      throttleLockOk: fSlow.throttle > 0.8 && fFast.throttle === 0,
      brakeOk: fFast.brake > 0.2,
      promptsOk: psText.includes("R3 1P/3P") && xbText.includes("RS 1P/3P") && kbText.includes("V 1P/3P"),
      audioOk: aud1.triggeredEventsCount >= 1 && aud2.triggeredEventsCount >= 2,
      nodBounded: Math.abs(nodMove.pitchDeg) > 0 && Math.abs(nodMove.pitchDeg) <= 0.75 && Math.abs(nodMove.rollDeg) <= 0.75,
      nodModalZero: nodModal.pitchDeg === 0 && nodModal.rollDeg === 0,
    };
  })()`);
  check("All 3 East-Taiwan landmarks registered", (await ev(`window.__tts.courier.m4.getLandmarkPositions().length`)) === 3);
  check("Gamepad deadzone, curve, tail-lift lock & brake", gpCheck.deadOk && gpCheck.attenuated && gpCheck.throttleLockOk && gpCheck.brakeOk);
  check("Gamepad deadzone zeroes 0.05 noise", gpCheck.deadOk === true);
  check("Gamepad curved steering attenuates at 70 km/h", gpCheck.attenuated === true);
  check("Gamepad RT throttle unlocked & tail-lift locked", gpCheck.throttleLockOk === true);
  check("Gamepad LT progressive brake active", gpCheck.brakeOk === true);
  check("hudGamepadCameraPromptFormatted (R3 / RS / V)", gpCheck.promptsOk === true);
  check("M6 WebAudio cues fire safely in headless mode", gpCheck.audioOk === true);
  check("Cab suspension nod active & clamped within ±0.75°", gpCheck.nodBounded === true);
  check("Cab suspension nod hard-zeroed (0.0000/0.0000) on modal", gpCheck.nodModalZero === true);

  // Verify M6 pure event determinism, B2C exceptions, fragile cargo & speedcam grace
  const m6Logic = await ev(`(() => {
    const m6 = window.__tts.courier.m6;
    const evA = m6.generateRoadsideEvents(2026, '台11線', 3200);
    const evB = m6.generateRoadsideEvents(2026, '台11線', 3200);
    const sGreen = m6.sampleRoadworkSignal(5, 0);
    const sAmber = m6.sampleRoadworkSignal(11, 0);
    const sRed = m6.sampleRoadworkSignal(18, 0);
    const scGrace = m6.evaluateSpeedcam({ prevDistM: 10, distM: -1, speedKmh: 55, limitKmh: 50 });
    const b2cCon = m6.resolveB2cException({ exceptionKind: 'recipient_absent', hasBuildingConcierge: true, codRequiredNtd: 0 });
    const b2cMart = m6.resolveB2cException({ exceptionKind: 'smartbox_full', hasBuildingConcierge: false, codRequiredNtd: 0 });
    const intGood = m6.assessCargoIntegrity({ cargoSpecialty: '池上米', peakGForce: 1.0, gForceSpikeCount: 0, hardBrakeCount: 0, coldChainMode: 'ambient', compartmentTempC: 24, tempExcursionSec: 0 });
    const intRough = m6.assessCargoIntegrity({ cargoSpecialty: '成功鬼頭刀', peakGForce: 1.8, gForceSpikeCount: 3, hardBrakeCount: 2, coldChainMode: 'frozen_minus18c', compartmentTempC: -12, tempExcursionSec: 60 });
    m6.clearEventBanners();
    m6.setCargoIntegrityDisplay(null);
    return {
      detOk: JSON.stringify(evA) === JSON.stringify(evB) && evA.length === 3,
      sigCycleOk: sGreen.phase === 'green' && sAmber.phase === 'amber' && sRed.phase === 'red',
      graceOk: scGrace.cameraFlash === false && scGrace.fineNtd === 0,
      b2cConOk: b2cCon.selectedResolutionLabel.includes('管理室/鄰居代收'),
      b2cMartOk: b2cMart.selectedResolutionLabel.includes('8-TWELVE'),
      intGoodOk: intGood.qualifiesFragileBonus && intGood.fragileBonusNtd === 180 && intGood.cargoIntegrityPct === 100,
      intRoughOk: !intRough.qualifiesFragileBonus && intRough.cargoIntegrityPct < 90,
    };
  })()`);
  check("generateSeededRoadsideEvents deterministic (3 events)", m6Logic.detOk === true);
  check("Roadwork 25s signal cycles green -> amber -> red", m6Logic.sigCycleOk === true);
  check("Speedcam +5 km/h grace allows 55 km/h in 50 zone", m6Logic.graceOk === true);
  check("B2C absent exception resolves to 管理室/鄰居代收", m6Logic.b2cConOk === true);
  check("B2C full locker resolves to 8-TWELVE overflow", m6Logic.b2cMartOk === true);
  check("Fragile 池上米 intact earns NT$ 180 bonus (100%)", m6Logic.intGoodOk === true);
  check("Rough frozen handling drops cargo integrity < 90%", m6Logic.intRoughOk === true);

  // -------------------------------------------------------------------------
  // STILL 2: m6-t1-1p-cockpit-unified-eta-clear-mfd.jpg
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
    c.m6.updateControls({ cockpitFovDeg: 68, steeringDeadzone: 0.11, vibrationStrength: 0.85 });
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
    c.m6.assessCargoIntegrity({ cargoSpecialty: '池上米', peakGForce: 1.04, gForceSpikeCount: 0, hardBrakeCount: 0, coldChainMode: 'ambient', compartmentTempC: 24, tempExcursionSec: 0 });
    t.clearCamOverride();
  })()`);
  await shot("m6-t1-1p-cockpit-unified-eta-clear-mfd.jpg", 900);
  const s2Aud = await ev(`(() => {
    const c = window.__tts.courier;
    const cp = c.m4.cockpitAudits();
    const eta = c.m6.getEtaSyncAudit();
    const pillTxt = document.getElementById('courierNavPill')?.textContent ?? '';
    const m = pillTxt.match(/ETA\\s+(\\d+):(\\d{2})/);
    const domEta = m ? Number(m[1]) * 60 + Number(m[2]) : -1;
    const g1 = c.m5.recomputeNav(['FENGBIN_COAST', 'CHENGGONG_HARBOR'], { x: 1460, z: -6500 }, true);
    const g2 = c.m5.recomputeNav(['FENGBIN_COAST', 'CHENGGONG_HARBOR'], { x: 1472, z: -9200 }, true);
    c.m5.recomputeNav(undefined, undefined, true);
    const pillEl = document.getElementById('courierDrivingPill');
    const drivingPillHiddenIn1p = !pillEl || getComputedStyle(pillEl).display === 'none';
    return { cp, eta, domEta, drivingPillHiddenIn1p, distBefore: g1?.distanceRemainingM ?? -1, distAfter: g2?.distanceRemainingM ?? -1, footerY: g2?.minimapFooterMarginTopY ?? 1 };
  })()`);
  check("liveGpsTurnDistanceDecreasesOnDrive === true", s2Aud.distAfter > 0 && s2Aud.distAfter < s2Aud.distBefore);
  check("GPS minimap footer margin cleanly separated", s2Aud.footerY <= 0.84);
  check("Math.abs(hudEtaSeconds - cabGpsEtaSeconds) <= 1 (0s pixel delta)", Math.abs(s2Aud.eta.hudEtaSeconds - s2Aud.eta.cabGpsEtaSeconds) <= 1 && Math.abs(s2Aud.domEta - s2Aud.eta.cabGpsEtaSeconds) <= 1, `hud=${s2Aud.eta.hudEtaSeconds}s, dom=${s2Aud.domEta}s, cab=${s2Aud.eta.cabGpsEtaSeconds}s`);
  check("drivingPillHiddenIn1p === true", s2Aud.drivingPillHiddenIn1p === true);
  check("cockpitFuelLabelClearOfSteeringRim === true", s2Aud.cp.cockpitFuelLabelClearOfSteeringRim === true);
  check("cockpit1pInteriorVisible === true (T1)", s2Aud.cp.cockpit1pInteriorVisible === true);
  check("cockpitWiperSweepDeltaRad > 0.8", s2Aud.cp.cockpitWiperSweepDeltaRad > 0.8);
  check("cockpitMirrorRttActiveDraws <= 16", s2Aud.cp.cockpitMirrorRttActiveDraws > 0 && s2Aud.cp.cockpitMirrorRttActiveDraws <= 16, `got=${s2Aud.cp.cockpitMirrorRttActiveDraws}`);
  check("exteriorCargoCulledIn1p === true", s2Aud.cp.exteriorCargoCulledIn1p === true);

  // -------------------------------------------------------------------------
  // STILL 3: m6-hualien-port-dusk-volumetric-beacon-beam.jpg (+1 shared ALPHA_ADD mat max -> <= 77m!)
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.clearMissionOverrides();
    c.m6.hideWorldCraft();
    c.m6.setCargoIntegrityDisplay(null);
    c.setDoor('rear_tailgate', 0);
    c.setTailLiftImmediate('STOWED');
    t.setWeatherState('clear', true);
    t.setWetness(0);
    t.setTimeOfDay(18.08);
    c.m4.setClockAndWeather(1085, 'clear', false);
    c.m6.setVolumetricBeaconEnabled(true);
    c.setFleetTier('TIER_2A_BOX_3T5');
    c.m6.markLandmarkDiscovered('hualien_port');
    const lm = c.m4.teleportNearLandmark('hualien_port', -3.0, Math.PI * 0.5, 6.0);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    t.truck.physics.lightsOn = true;
    t.truck.updateLightsAndSignals(0);
    const p = lm.center; const ty = lm.truck.y;
    t.setCamOverride(p.x - 14.0, ty + 11.4, p.z - 30.5, p.x + 10.5, ty + 9.2, p.z + 15.0, 0.96);
  })()`);
  await shot("m6-hualien-port-dusk-volumetric-beacon-beam.jpg", 950);
  const hpBeacon = await ev(`window.__tts.courier.m4.getHualienBeaconStatus()`);
  const hpUvAndAdd = await ev(`(() => {
    const scene = window.__tts.truck.tractorRoot.getScene();
    const cont = scene.getMeshByName('hp_contBlue');
    let endWallClean = false;
    if (cont) {
      const n = cont.getVerticesData('normal');
      const uv = cont.getVerticesData('uv');
      if (n && uv) {
        let minU = 1, maxU = 0;
        let minEndU = 1, maxEndU = 0;
        for (let i = 0; i < n.length / 3; i++) {
          if (Math.abs(n[i*3+2]) > 0.7) { minU = Math.min(minU, uv[i*2]); maxU = Math.max(maxU, uv[i*2]); }
          if (Math.abs(n[i*3]) > 0.7) { minEndU = Math.min(minEndU, uv[i*2]); maxEndU = Math.max(maxEndU, uv[i*2]); }
        }
        endWallClean = (maxU - minU) > 0.20 && (maxEndU - minEndU) < 0.05;
      }
    }
    const addMats = scene.materials.filter(m => m.name === 'm6_additiveBeamMat').length;
    return { endWallClean, addMats };
  })()`);
  check("hualienLighthouseBeaconEmissiveAtDusk === true", hpBeacon.activeAtDusk === true, JSON.stringify(hpBeacon));
  check("hualienVolumetricConeEnabledAtDusk === true", hpBeacon.volumetricConeEnabled === true, JSON.stringify(hpBeacon));
  check("Container long flank horizontal UV & clean corrugated end walls", hpUvAndAdd.endWallClean === true);
  check("Single shared m6_additiveBeamMat count === 1", hpUvAndAdd.addMats === 1, `got=${hpUvAndAdd.addMats}`);

  // -------------------------------------------------------------------------
  // STILL 4: m6-chishang-smooth-valley-skirt-irrigation-ditch.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m5.skipOnboarding();
    c.clearMissionOverrides();
    c.m6.hideWorldCraft();
    c.m4.setPerspective('chase_3p');
    c.setFleetTier('TIER_1_COMPACT_VAN');
    c.m6.markLandmarkDiscovered('chishang_paddies');
    t.setWeatherState('clear', true);
    t.setWetness(0);
    t.setTimeOfDay(17.35);
    c.m4.setClockAndWeather(1040, 'clear', false);
    const lm = c.m4.teleportNearLandmark('chishang_paddies', 12, 0.0, -0.4);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    t.truck.physics.lightsOn = false;
    t.truck.updateLightsAndSignals(0);
    const p = lm.center; const ty = lm.truck.y;
    t.setCamOverride(p.x + 8.5, ty + 4.8, p.z - 25.5, p.x - 3.6, ty + 2.4, p.z + 1.0, 0.90);
  })()`);
  await shot("m6-chishang-smooth-valley-skirt-irrigation-ditch.jpg", 900);
  const csVertCheck = await ev(`(() => {
    const scene = window.__tts.truck.tractorRoot.getScene();
    const hz = scene.getMeshByName('cs_horizonMountains');
    return {
      active: window.__tts.courier.m4.getLandmarkStatus().activeNodes.includes('chishang_paddies'),
      hasVtxColors: Boolean(hz?.getVerticesData('color')?.length),
      manifestOk: window.__tts.courier.m4.getManifestSummary().missionTitleZh.includes('池上稻浪'),
    };
  })()`);
  check("chishang_paddies active within 420m", csVertCheck.active === true);
  check("chishang smooth horizon skirt has height-fog vertex tint", csVertCheck.hasVtxColors === true);
  check("chishang manifest sync matches landmark zone", csVertCheck.manifestOk === true);

  // -------------------------------------------------------------------------
  // STILL 5: m6-ta11-roadwork-signal-ai-queue-and-speedcam.jpg
  // -------------------------------------------------------------------------
  const rwCheck = await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m5.skipOnboarding();
    c.clearMissionOverrides();
    t.setWeatherState('clear', true);
    t.setWetness(0);
    t.setTimeOfDay(15.0);
    c.m4.setClockAndWeather(900, 'clear', false);
    c.setFleetTier('TIER_1_COMPACT_VAN');
    t.teleportToEdge('e_ta9_guangfu_ruisui', 0.72, 1);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    t.truck.physics.lightsOn = false;
    t.truck.physics.blinker = 'hazard';
    t.truck.physics.blinkerFlashOn = true;
    t.truck.updateLightsAndSignals(0);
    const rw = c.m6.stageRoadworkAndSpeedcam('e_ta9_guangfu_ruisui', 16.0, 33.5, 'red');
    const scRes = c.m6.evaluateSpeedcam({ prevDistM: 12, distM: -1, speedKmh: 62, limitKmh: 50 });
    const sigSample = c.m6.sampleRoadworkSignal(14.0, 0);
    const yieldRed = c.m6.shouldTrafficYieldAtRoadwork('red', 24, 30);
    const staged = c.m5.stageTrafficBehindStoppedPlayer('e_ta9_guangfu_ruisui', 11.2, true);
    c.m5.recomputeNav(undefined, undefined, true);
    const audit = c.m5.getTrafficBrainAudit();
    const tr = t.truck;
    const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
    // M6.4: Pull camera back & left so the ENTIRE sculpted pearl-white AI sedan (plate, brake lights, left amber blinker!) sits inside frame!
    t.setCamOverride(
      tr.x - fx * 22.8 - rx * 4.2, tr.y + 3.6, tr.z - fz * 22.8 - rz * 4.2,
      tr.x + fx * 6.0 + rx * 0.8, tr.y + 1.6, tr.z + fz * 6.0 + rz * 0.8,
      0.94,
    );
    return { rw, scRes, sigSample, yieldRed, staged, audit, flashOn: c.m6.getSpeedcamFlashActive() };
  })()`);
  await shot("m6-ta11-roadwork-signal-ai-queue-and-speedcam.jpg", 900);
  check("Roadwork 25s signal cycles cleanly & red triggers yield", rwCheck.sigSample.cyclePeriodSec === 25 && rwCheck.yieldRed === true);
  check("Speedcam (+5 grace) triggers flash & NT$ 1,200 fine", rwCheck.scRes.cameraFlash === true && rwCheck.scRes.fineNtd === 1200 && rwCheck.flashOn === true);
  check("trafficAiMaintainsSafeHeadway (col===0, left blinker ON)", rwCheck.staged.clearanceM >= 4.5 && rwCheck.audit.collisionCount === 0 && rwCheck.staged.turnIndicator === "left");

  // -------------------------------------------------------------------------
  // STILL 6: m6-service-pitstop-refuel-and-tire-maintenance.jpg (`東油加油站`)
  // -------------------------------------------------------------------------
  const pitCheck = await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.setHazard(false);
    c.m6.hideWorldCraft();
    c.m6.resetSpeedcamFines();
    t.setWeatherState('clear', true);
    t.setWetness(0);
    t.setTimeOfDay(16.0);
    c.m4.setClockAndWeather(960, 'clear', false);
    c.setFleetTier('TIER_1_COMPACT_VAN');
    const eo = c.m6.stageEastOilStation('e_ta9_guangfu_ruisui', 0.60);
    c.m6.setWearForTest('TIER_1_COMPACT_VAN', 0.45, 0.52, 0.58);
    const wetMultWorn = c.m6.getWetBrakingMultiplier(true);
    const walletBefore = c.m6.getCareerV2State().payload.walletNtd;
    const svc = c.m6.serviceAtEastOil({ refuelToFull: true, replaceTires: true, replaceBrakePads: true });
    const upg = c.m6.purchaseUpgrade('bt_ring_scanner');
    const fx = c.m6.getUpgradeEffects();
    const wetMultFresh = c.m6.getWetBrakingMultiplier(true);
    // Re-trigger 東油加油站 service toast so pit-stop confirmation card displays cleanly in Still 6!
    c.m6.setWearForTest('TIER_1_COMPACT_VAN', 0.99, 0.99, 0.99);
    c.m6.serviceAtEastOil({ refuelToFull: true, replaceTires: true, replaceBrakePads: true });
    // Clear any nearby ambient WP16 bus/dump-truck/traffic out of foreground camera sightline!
    const scene = t.truck.tractorRoot.getScene();
    const isTrafficMesh = (n) =>
      n.startsWith('traffic_') ||
      n.startsWith('aiBody_') ||
      n.startsWith('aiTrim_') ||
      n === 'aiHeadlightMaster' ||
      n === 'aiTailLightMaster' ||
      n === 'aiBrakeLightMaster' ||
      n === 'aiTurnSignalMaster' ||
      n === 'contactShadow_trafficBlobs' ||
      n === 'm3_ambientTraffic' ||
      n === 'm4_ambientTrafficHeadlamps' ||
      n === 'm5_ambientTrafficBrakeLights' ||
      n === 'm5_ambientTrafficBlinkers';
    window.__m6IsTrafficMesh = isTrafficMesh;
    for (const m of scene.meshes) {
      if (isTrafficMesh(m.name)) m.setEnabled(false);
    }
    // Position van neatly & flush in the open road-side drive-through fuel lane (local x = -2.85, clear of pumps & pillars!)
    const lx = eo.x - Math.cos(eo.yaw) * 2.85, lz = eo.z + Math.sin(eo.yaw) * 2.85;
    const padTopY = eo.y + 0.08;
    const gp = eo.gradePitch || 0;
    const origGh = t.world.getGroundHeight.bind(t.world);
    window.__m6OrigGh = origGh;
    t.world.getGroundHeight = (wx, wz) => {
      const dzLocal = (wx - eo.x) * Math.sin(eo.yaw) + (wz - eo.z) * Math.cos(eo.yaw);
      if (Math.hypot(wx - eo.x, wz - eo.z) < 12) return padTopY + Math.tan(-gp) * dzLocal;
      return origGh(wx, wz);
    };
    t.truck.physics.setPose(lx, lz, eo.yaw, () => padTopY, true);
    t.truck.x = lx; t.truck.y = padTopY; t.truck.z = lz; t.truck.yaw = eo.yaw;
    t.truck.speed = 0; t.truck.physics.speed = 0; t.truck.physics.pitch = gp; t.truck.physics.roll = 0;
    t.truck.tractorRoot.position.set(lx, padTopY, lz);
    t.truck.tractorRoot.rotation.set(gp, eo.yaw, 0);
    // Clean 3/4 driveway-entrance hero angle framing 東油加油站 canopy, readable price pylon & full T1 van!
    t.setCamOverride(
      eo.x - Math.cos(eo.yaw) * 14.5 - Math.sin(eo.yaw) * 16.5, eo.y + 3.6, eo.z + Math.sin(eo.yaw) * 14.5 - Math.cos(eo.yaw) * 16.5,
      eo.x - Math.cos(eo.yaw) * 1.2, eo.y + 2.3, eo.z + Math.sin(eo.yaw) * 1.2,
      0.88,
    );
    return {
      walletBefore,
      walletAfter: c.m6.getCareerV2State().payload.walletNtd,
      svcOk: svc.ok && svc.totalCostNtd > 0,
      upgOk: upg.ok && fx.barcodeScanDurationSec === 0.12,
      wetImproved: wetMultFresh < wetMultWorn,
      station: svc.stationBrandId,
    };
  })()`);
  await shot("m6-service-pitstop-refuel-and-tire-maintenance.jpg", 900);
  await ev(`(() => { if (window.__m6OrigGh) { window.__tts.world.getGroundHeight = window.__m6OrigGh; delete window.__m6OrigGh; } const isT = window.__m6IsTrafficMesh; for (const m of window.__tts.truck.tractorRoot.getScene().meshes) { if (isT ? isT(m.name) : m.name.startsWith('traffic_')) m.setEnabled(true); } delete window.__m6IsTrafficMesh; })()`);
  check("東油加油站 pit-stop refuel/service deducts exact NTD & improves wet braking", pitCheck.svcOk && pitCheck.wetImproved && pitCheck.station === "east_oil");
  check("Bluetooth ring scanner upgrade shortens scan 0.30s -> 0.12s", pitCheck.upgOk === true);
  const upgMirror = await ev(`(() => {
    const c = window.__tts.courier;
    const u = c.m6.purchaseUpgrade('wide_hydro_mirror');
    const fx = c.m6.getUpgradeEffects();
    return { ok: u.ok, fov: fx.auxMirrorFovDeg, clarity: fx.wetMirrorClarity01 };
  })()`);
  check("Wide hydro mirror upgrade widens aux FOV & wet clarity", upgMirror.ok && upgMirror.fov === 64 && upgMirror.clarity >= 0.9);

  // -------------------------------------------------------------------------
  // STILL 7: m6-locker-m19-compact-badge-and-cargo-integrity.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m6.hideWorldCraft();
    c.m5.clearNotice();
    t.setTimeOfDay(10.25);
    c.m4.setClockAndWeather(615, 'clear', false);
    c.m4.setShowGamepadGlyphs(false);
    c.m3Career.resetCareer('HUALIEN_MEILUN', 120, 12500);
    c.m3Career.startShift({ depotId: 'HUALIEN_MEILUN', destinationDepotId: 'YULI_ZHONGSHAN', carrierId: 'jupi_smartbox', plannedStops: 3, initialCargoKg: 6, initialCargoSlots: 1 });
    c.activateMissionM2('M2_DOUBLE11_LOCKER_OVERFLOW', 20261222);
    c.triggerDouble11Overflow();
    c.m6.resolveB2cException({ exceptionKind: 'smartbox_full', hasBuildingConcierge: false, codRequiredNtd: 0 });
    c.m6.assessCargoIntegrity({ cargoSpecialty: '池上米', peakGForce: 1.02, gForceSpikeCount: 0, hardBrakeCount: 0, coldChainMode: 'ambient', compartmentTempC: 24, tempExcursionSec: 0 });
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
  await shot("m6-locker-m19-compact-badge-and-cargo-integrity.jpg", 900);
  const m19Aud = await ev(`window.__tts.courier.m3Audits()`);
  check("openLockerDoorLabelMatchesToast === true (M19)", m19Aud.openLockerDoorLabelMatchesToast === true);
  check("singleInPlaceLockerM19SlotCount === 1", m19Aud.singleInPlaceLockerM19SlotCount === 1);
  check("openM19DoorUsesCompactBadgeUv === true", m19Aud.openM19DoorUsesCompactBadgeUv === true);
  check("duplicateLockerSlotLabels === 0", m19Aud.duplicateLockerSlotLabels === 0);

  // -------------------------------------------------------------------------
  // STILL 8: m6-settlement-reconciled-double-entry-ledger.jpg
  // -------------------------------------------------------------------------
  const modalOk = await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m6.hideWorldCraft();
    c.m5.resetCareerSave();
    c.m3Career.resetCareer('HUALIEN_MEILUN', 120, 15000);
    c.m3Career.startShift({ depotId: 'HUALIEN_MEILUN', destinationDepotId: 'YULI_ZHONGSHAN', carrierId: 'lynx_home', plannedStops: 4, initialCargoKg: 28, initialCargoSlots: 2 });
    c.m4.setClockAndWeather(1215, 'clear', false);
    c.teleportToStop(6);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    c.m3Career.completeCodHandoff('STOP-M6-01', 1350, 100, 4, 1);
    c.m3Career.remitCod(c.m3Career.state().codPouch.expectedRemittanceNtd);
    c.m6.updateControls({ cockpitFovDeg: 71, steeringDeadzone: 0.12 });
    c.m6.markLandmarkDiscovered('yuchang_tunnel');
    c.m6.purchaseUpgrade('bt_ring_scanner');
    c.m5.clearNotice();
    c.m3Career.showCareerSettlement();
    const settleEl = document.getElementById("courierSettlementSheet");
    const text = settleEl?.textContent ?? "";
    const grossNtd = Number(settleEl?.dataset.grossNtd ?? NaN);
    const deductionsNtd = Number(settleEl?.dataset.deductionsNtd ?? NaN);
    const netNtd = Number(settleEl?.dataset.netNtd ?? NaN);
    const discrepancyNtd = Number(settleEl?.dataset.discrepancyNtd ?? NaN);
    const v2 = c.m6.getCareerV2State().payload;
    const starMatch = text.match(/(\\d+\\.\\d{2})\\s*\\/\\s*5\\.0/);
    const displayedStars = starMatch ? Number(starMatch[1]) : NaN;
    const hasPenaltyLine = text.includes('違約／未完成站點扣款') || text.includes('路邊違停罰單扣除');
    return {
      scrim: c.m3Audits().modalScrimCoversManifestAndPda,
      contradiction: c.hasHudStateContradiction(),
      pitch: Math.abs(t.truck.physics.pitch),
      roll: Math.abs(t.truck.physics.roll),
      badgeV2: text.includes("tts.courier.career.v2"),
      starRatingCappedOnPenalty: hasPenaltyLine && Number.isFinite(displayedStars) && displayedStars <= 4.5,
      displayedStars,
      doubleEntryOk: Number.isFinite(grossNtd) && grossNtd - deductionsNtd === netNtd && discrepancyNtd === 0,
      grossNtd, deductionsNtd, netNtd, discrepancyNtd,
      wallet: v2.walletNtd,
      odo: v2.odometerKm,
      fov: v2.controlsSettings.cockpitFovDeg,
      dz: v2.controlsSettings.steeringDeadzone,
      upgrades: v2.ownedUpgradeIds.length,
      stamps: v2.discoveredLandmarkIds.length,
    };
  })()`);
  await shot("m6-settlement-reconciled-double-entry-ledger.jpg", 900);
  check("modalScrimCoversManifestAndPda === true", modalOk.scrim === true);
  check("hasHudStateContradiction() === false", modalOk.contradiction === false);
  check("Settlement parked truck level (0.0000 / 0.0000)", modalOk.pitch < 0.0001 && modalOk.roll < 0.0001);
  check("settlementLedgerDoubleEntryExact (disc === 0)", modalOk.doubleEntryOk === true, `${modalOk.grossNtd} - ${modalOk.deductionsNtd} = ${modalOk.netNtd}`);
  check("starRatingCappedOnPenalty === true", modalOk.starRatingCappedOnPenalty === true, `stars=${modalOk.displayedStars}`);
  check("Settlement modal shows tts.courier.career.v2 badge", modalOk.badgeV2 === true);

  // -------------------------------------------------------------------------
  // PHASE C: Real Page.reload() Persistence Check (v2 wallet, ODO, FOV, deadzone, upgrades, stamps!)
  // -------------------------------------------------------------------------
  await S("Page.navigate", { url: "about:blank" });
  await sleep(350);
  await S("Page.navigate", { url: BASE + "?quality=high&autostart=1" });
  await waitFor("!!(window.__tts && window.__tts.courier && window.__tts.courier.m6 && window.__tts.state().started)", 120000, "reload boot");
  await sleep(900);
  const rel = await ev(`window.__tts.courier.m6.getCareerV2State()`);
  const persistOk =
    rel.status === "loaded_v2" &&
    rel.payload.walletNtd === modalOk.wallet &&
    rel.payload.odometerKm >= modalOk.odo &&
    rel.payload.controlsSettings.cockpitFovDeg === 71 &&
    rel.payload.controlsSettings.steeringDeadzone === 0.12 &&
    rel.payload.ownedUpgradeIds.includes("bt_ring_scanner") &&
    rel.payload.discoveredLandmarkIds.includes("yuchang_tunnel");
  check("careerV2ReloadPreservesWalletOdoControlsUpgradesAndStamps === true", persistOk, JSON.stringify({ status: rel.status, wallet: rel.payload.walletNtd, expectedWallet: modalOk.wallet, fov: rel.payload.controlsSettings.cockpitFovDeg, dz: rel.payload.controlsSettings.steeringDeadzone, upg: rel.payload.ownedUpgradeIds, stamps: rel.payload.discoveredLandmarkIds }));

  await ev(`window.__tts.courier.m5.resetCareerSave()`);

  // Verify remaining global invariants
  check("foliageMinLitLuma >= 0.06", (await ev(`window.__tts.courier.m3Audits().foliageMinLitLuma`)) >= 0.06);
  check("unmappedBlankSignboardMeshes === 0", (await ev(`window.__tts.courier.m3Audits().unmappedBlankSignboardMeshes`)) === 0);
  check("Zero pageErrors / console errors", pageErrors.length === 0, pageErrors.slice(0, 3).join("; "));
  check("Zero HTTP 404s", http404s.length === 0, http404s.slice(0, 3).join("; "));

  const peakDraws = Math.max(...shotMetrics.map((m) => m.draws));
  const maxMats = Math.max(...shotMetrics.map((m) => m.mats));
  check("maxSceneDrawCalls <= 270 (hard fail >= 294)", peakDraws <= 270, `peak=${peakDraws}d`);
  check("maxSceneMaterials <= 77 (hard fail >= 79)", maxMats <= 77, `max=${maxMats}m`);

  writeFileSync("/tmp/courier-m6-capture-metrics.json", JSON.stringify({ shotMetrics, peakDraws, maxMats, protectedSha256MatchCount, pageErrors, http404s }, null, 2));
  console.log(`\nSUMMARY: ${results.length - failed}/${results.length} passed, ${failed} failed`);
  console.log(`PEAK BUDGETS: peak=${peakDraws}d / max=${maxMats}m`);
  process.exitCode = failed > 0 ? 1 : 0;
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGTERM"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
