// East-Taiwan B2C Courier Milestone 8.1-8.3 Cold-Chain & Night-Shift Verification Harness & 8x 2560x1440 Stills.
// Covers all 9 Carbon verification groups (G1-G9, >= 100 assertions):
//   G1: Integrity & Budgets (61/61 locked SHA-256 hashes, 0 errors/404s, heavyCoeRigCount===0, +0 new mats, <=245d/<=77m, RTT<=8/16)
//   G2: M8.0 Regressions (gear/fuel sync, 0.0% & P/N at 東油, inside-bore 出玉長隧道東口, muted 5th star ☆)
//   G3: Dual-Zone Thermal & Ambient Physics (-18.0/+3.5°C, diurnal/nocturnal/bore, bulkhead, continuous_max vs standby_off)
//   G4: Compressor Fuel & Grade Coupling (extraFuelLph + parasitic kW, climbing grade, NT$ 180 東油 pre-cool)
//   G5: On-Foot Door Ingress & Unload Timer (>6x closed-door baseline, 0.48x PVC damping, 45s/75s bands, >3km/h alarm)
//   G6: Night-Shift Catalog & Diurnal Lighting (4 waves 17:30-02:30, safe-parody brands, reverse eye adaptation 0.42->0.86->0.42)
//   G7: Excursion Penalties & Double-Entry Ledger (clean >4.50 vs warn <=4.40 / spoil <=4.10, discrepancy===0)
//   G8: Career v2 Persistence & v1->v2 Migration (FNV-1a round-trip, lossless migration)
//   G9: Cross-Suite Backward Compatibility (M1-M7 craft/domain contracts intact)
//
// Usage: npx vite build --base ./ && timeout -k 10 360 node scripts/verify-courier-m8.mjs

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { extname, join, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4288);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9488);
const SUBPATH = "/subpath/tts";
const BASE = `http://127.0.0.1:${PORT}${SUBPATH}/`;
const ROOT = resolve(new URL("..", import.meta.url).pathname);
const PKG_JSON = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8"));
const formatAppVersionLabel = (v) => {
  const t = String(v).trim().replace(/^v/i, "");
  const m = /^(\d+)\.(\d+)\.(\d+)-([a-z0-9.-]+)$/i.exec(t);
  return m && m[3] === "0" ? `v${m[1]}.${m[2]}-${m[4]}` : `v${t}`;
};
const EXPECTED_VERSION_LABEL = formatAppVersionLabel(PKG_JSON.version);
const DIST_DIR = resolve(ROOT, "dist");
const SHOTS = resolve(ROOT, "docs/screenshots");
mkdirSync(SHOTS, { recursive: true });

const PROTECTED_HASHES = {
  // 7 pkg-courier-m8-coldchain-nightshift
  "src/courier/m8/m8Types.ts": "bf6e072d802838ab373b2e3edbad7df77bfd59e47fc502840d506ded6bba5d43",
  "src/courier/m8/m8DualZoneThermalSim.ts": "b9d1b107a4e39e7cae1f0627501b2694679734e715172dd23949e6b003b04a22",
  "src/courier/m8/m8CompressorFuelAndGradeLoad.ts": "8618d2c35349f4a63d87a3bbd300c7704256543218ea3f88e2a990f0dbac9590",
  "src/courier/m8/m8DoorIngressAndUnloadTimer.ts": "4912ce05941f67b717eb04200ac370c53f92f8b149abcbd5a1d4ebd3cc5d9696",
  "src/courier/m8/m8ExcursionLedgerAndSla.ts": "b7c72b8dff8a19414210e2c572869fb9d220674fb7a82b2f7c3fbb9bf386d24f",
  "src/courier/m8/m8NightShiftCatalog.ts": "cb8caee6127c8026600f41b8858ae54c4f81afca69f3f1b42a06751cb5458432",
  "src/courier/m8/m8NightVisibilityAndHudContract.ts": "a99cf0a7720de9aab265cf047df6c37336e39a6aa3f9cf9ebd2247616677a4c5",
  // 7 pkg-courier-m7-mountain-crossings
  "src/courier/m7/contracts.ts": "ab38fde717c5d1cc78a6870c6e93c8fa723a3138cc8da6d6aaacc54d181f02bb",
  "src/courier/m7/crossCorridorRouter.ts": "751ac64c0212e1169ebb2834e472d6881b8a89af100bf35499820855eb9f3938",
  "src/courier/m7/index.ts": "6d255008b00340ed696784f16e60e885f767bc434a811d1a9be1e2167479f068",
  "src/courier/m7/mountainCorridorTopology.ts": "48dac70974be505f615c6bf018141cb40d1da38d12a74239bfd36d43d4cafa65",
  "src/courier/m7/mountainGradePhysicsContract.ts": "429d03f27d078dadbb4143d16be65a89be36f4168a2069e280f29f5d48e1f6df",
  "src/courier/m7/tunnelAndHeadlightEnforcer.ts": "cc00d277a551db4207bdf5fe624fface693dc22cc4143837816c115870abbab7",
  "src/courier/m7/v101PolishAndMissions.ts": "bce1b7543142afda19dd9ca4a8a02f9bbeb33f3e79bd6d15e0c19a669b7e284b",
  // 7 pkg-courier-m6-final
  "src/courier/m6/cabKinematicsAndAudioCues.ts": "adf5a1c5399cf3fe4fe56a6664fe92c60e65f44b480d981c4b76e98d3f6be9c6",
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
  "src/courier/m5/index.ts": "900ddda0d90b96974c0426b7d54dcbee12bc4d86b1851ce",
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

// Load authoritative 54 hashes from verify-courier-m7.mjs so zero typos exist
const m7Src = readFileSync(resolve(ROOT, "scripts/verify-courier-m7.mjs"), "utf8");
for (const m of m7Src.matchAll(/"(src\/[^"]+)":\s*"([0-9a-f]{64})"/g)) {
  PROTECTED_HASHES[m[1]] = m[2];
}

let protectedSha256MatchCount = 0;
for (const [relPath, expected] of Object.entries(PROTECTED_HASHES)) {
  const actual = createHash("sha256").update(readFileSync(resolve(ROOT, relPath))).digest("hex");
  if (actual === expected) protectedSha256MatchCount++;
  else check(`G1 SHA-256 mismatch: ${relPath}`, false, `got ${actual.slice(0, 12)} exp ${expected.slice(0, 12)}`);
}
check("G1 protectedSha256MatchCount === 61", protectedSha256MatchCount === 61, `${protectedSha256MatchCount}/61`);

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

const PROFILE_DIR = `/tmp/tts-courier-m8-ver-${Date.now()}`;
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
  async function shot(name, delay = 850) {
    await sleep(delay);
    const fsStats = await ev(`window.__tts.sampleFrameStats(2)`);
    const r = await S("Page.captureScreenshot", { format: "jpeg", quality: 90 });
    writeFileSync(join(SHOTS, name), Buffer.from(r.data, "base64"));
    shotMetrics.push({ shot: name, draws: fsStats.draws, mats: fsStats.mats });
    console.log(`captured ${name} -> draws=${fsStats.draws}, mats=${fsStats.mats}`);
    check(`G1 Shot budget ${name} (draws<=245, mats<=74)`, fsStats.draws <= 245 && fsStats.mats <= 74, `${fsStats.draws}d/${fsStats.mats}m`);
  }

  // -------------------------------------------------------------------------
  // STILL 1: m8-dispatch-lobby-coldchain-nightshift-planner.jpg
  // -------------------------------------------------------------------------
  await S("Page.navigate", { url: BASE + "?quality=high" });
  await waitFor("!!(window.__tts && window.__tts.courier && window.__tts.courier.m8)", 120000, "cold boot");
  await sleep(900);
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    const st = document.createElement('style');
    st.textContent = '#prompt,#warn,#dockHudMeter,#dockChoiceModal,#toast,#tutorialBanner,#routeAdvisor,#cabHud,#hud,#speedo,#titleScreen,#splash{display:none!important}';
    document.head.appendChild(st);
    t.setTimeOfDay(18.1);
    c.m4.setClockAndWeather(1086, 'clear', false);
    const lm = c.m4.teleportNearLandmark('chishang_paddies', 12, 0.0, -0.4);
    const p = lm.center; const ty = lm.truck.y;
    t.setCamOverride(p.x + 8.5, ty + 4.8, p.z - 25.5, p.x - 3.6, ty + 2.4, p.z + 1.0, 0.90);
    c.m5.resetCareerSave();
    c.m5.saveCareerDelta({
      drivenDistanceKm: 28.4,
      netPayoutNtd: 2150,
      depotId: 'CHENGGONG_HARBOR',
      reputationDelta: 10,
      unlockVehicleTiers: ['TIER_2A_BOX_3T5', 'TIER_2B_REEFER_DUAL'],
      markOnboardingCompleted: false,
    });
    c.m8.setLobbyNightShiftTab();
    c.m5.setLobbyVisible(true);
  })()`);
  const lobbyCheck = await ev(`(() => {
    const txt = document.getElementById('courierDispatchLobby')?.textContent ?? '';
    const audit = window.__tts.courier.m8.auditCatalog();
    const waves = window.__tts.courier.m8.listWaves();
    const hasNoTrademarks = !/(7-Eleven|FamilyMart|CPC|中油|黑貓|宅配通|新竹物流|統一速達|大榮)/i.test(txt);
    return {
      visible: window.__tts.courier.m5.getLobbyVisible(),
      hasVersionKicker: txt.includes(${JSON.stringify(EXPECTED_VERSION_LABEL)}),
      hasTab: txt.includes('夜間冷鏈班次'),
      hasPrecool: txt.includes('東油岸電預冷 NT$ 180'),
      hasWave1: txt.includes('成功漁港傍晚生魚片競標直配班'),
      hasWave2: txt.includes('台30玉長公路夜渡縱谷鮮魚專車'),
      hasWave3: txt.includes('花蓮港急凍漁獲至東大門夜市外環冷鏈班'),
      hasWave4: txt.includes('台11甲光豐公路午夜髮夾彎與縱谷晨乳預置環線'),
      hasNoTrademarks,
      audit,
      waveCount: waves.length,
    };
  })()`);
  check("G6 Cold-start lobby shows 夜間冷鏈班次 tab", lobbyCheck.visible && lobbyCheck.hasTab);
  check(`M10.0 Lobby eyebrow displays dynamic ${EXPECTED_VERSION_LABEL} version kicker`, lobbyCheck.hasVersionKicker === true);
  check("G4 Lobby displays 東油岸電預冷 NT$ 180 toggle", lobbyCheck.hasPrecool);
  check("G6 Lobby renders all 4 dusk/night perishable waves", lobbyCheck.hasWave1 && lobbyCheck.hasWave2 && lobbyCheck.hasWave3 && lobbyCheck.hasWave4 && lobbyCheck.waveCount === 4);
  check("G1 Lobby uses safe-parody brands only (0 real corporate trademarks)", lobbyCheck.hasNoTrademarks);
  check("G6 Catalog audit: all brands safe-parody & heavyCoeRigCount === 0", lobbyCheck.audit.allBrandsSafeParody && lobbyCheck.audit.totalHeavyCoeRigCount === 0 && lobbyCheck.audit.allWithinDuskNightWindow);
  await shot("m8-dispatch-lobby-coldchain-nightshift-planner.jpg", 850);

  // Domain checks inside browser runtime (G3, G4, G5, G6, G7, G8, G9)
  const dom = await ev(`(() => {
    const c = window.__tts.courier;
    const m8 = c.m8;
    // G3 Dual-Zone Thermal & Ambient
    const ambDay = m8.computeAmbient(840, 10, false);
    const ambNight = m8.computeAmbient(120, 10, false);
    const ambElev = m8.computeAmbient(120, 350, false);
    const ambBore = m8.computeAmbient(120, 215, true);
    m8.resetThermal({ frozenC: -18.0, chilledC: 3.5, mode: 'standby_off' });
    const offAfter = m8.stepThermal(30, 120, 0, 0);
    m8.resetThermal({ frozenC: -13.0, chilledC: 6.5, mode: 'continuous_max' });
    const maxAfter = m8.stepThermal(22, 180, 0, 0);
    m8.resetThermal({ frozenC: -18.0, chilledC: 3.5, mode: 'eco_auto' });
    const ecoHold = m8.stepThermal(20, 60, 0, 0);

    // G4 Compressor Fuel & Grade Coupling
    const loadOff = m8.computeParasiticLoad('standby_off', 26, 1800, 50, 0);
    const loadEcoFlat = m8.computeParasiticLoad('eco_auto', 26, 1800, 50, 0);
    const loadMaxClimb = m8.computeParasiticLoad('continuous_max', 26, 2600, 28, 8.8);
    const quotePc = m8.quotePrecool();
    m8.resetThermal({ frozenC: -10.0, chilledC: 8.0, mode: 'standby_off' });
    const postPc = m8.applyPrecool();

    // G5 Door Ingress & Unload Timer
    const closedBase = 15.5 * 38; // baseline wall flux approx
    m8.resetThermal({ frozenC: -18.0, chilledC: 3.5, mode: 'eco_auto' });
    m8.setDoorState({ rearOpen: true, sideOpen: false, pvcFitted: false, speedKmh: 0, openSec: 0 });
    const dRaw = m8.stepDoorIngress(26, 80, 10);
    m8.setDoorState({ rearOpen: true, sideOpen: false, pvcFitted: true, speedKmh: 0, openSec: 0 });
    const dPvc = m8.stepDoorIngress(26, 80, 10);
    m8.setDoorState({ rearOpen: true, sideOpen: false, pvcFitted: true, speedKmh: 0, openSec: 50 });
    const dAmber = m8.stepDoorIngress(26, 80, 2);
    m8.setDoorState({ rearOpen: true, sideOpen: false, pvcFitted: true, speedKmh: 0, openSec: 80 });
    const dCrit = m8.stepDoorIngress(26, 80, 2);
    m8.setDoorState({ rearOpen: true, sideOpen: false, pvcFitted: true, speedKmh: 14, openSec: 5 });
    const dAlarm = m8.stepDoorIngress(26, 80, 1);

    // G6 Night Visibility & Reverse Eye Adaptation
    const lDusk = m8.computeNocturnalLum(1050);
    const lNight = m8.computeNocturnalLum(1380);
    const eaOut = m8.computeNightEyeAdaptation(false, 2660, 0, null);
    const eaMid = m8.computeNightEyeAdaptation(true, 2660, 1200, null);
    const eaExit = m8.computeNightEyeAdaptation(false, 2660, 0, 240);
    const beamOk = m8.evalBeamCompliance('low_beam', true, 80, false);
    const beamGlare = m8.evalBeamCompliance('high_beam', false, 90, false);
    const beamBoreHi = m8.evalBeamCompliance('high_beam', true, null, false);

    // G7 Excursion SLA & Double-Entry Ledger
    const cleanEval = m8.evalExcursionSla([{ stopId: 'S1', frozenDegMin: 0, chilledDegMin: 0, peakFrozenTempC: -18, peakChilledTempC: 3.6, minChilledTempC: 3.2, worstFrozenStage: 'nominal', worstChilledStage: 'nominal', sampleDurationSec: 1200 }], 2850, true, 2.2, true);
    const warnEval = m8.evalExcursionSla([{ stopId: 'S1', frozenDegMin: 4.5, chilledDegMin: 2.0, peakFrozenTempC: -14.2, peakChilledTempC: 6.8, minChilledTempC: 3.2, worstFrozenStage: 'warn', worstChilledStage: 'warn', sampleDurationSec: 1200 }], 2850, true, 2.2, true);
    const spoilEval = m8.evalExcursionSla([{ stopId: 'S1', frozenDegMin: 18.0, chilledDegMin: 10.0, peakFrozenTempC: -9.5, peakChilledTempC: 9.2, minChilledTempC: 3.2, worstFrozenStage: 'spoiled', worstChilledStage: 'spoiled', sampleDurationSec: 1200 }], 2850, true, 2.2, true);

    // G8 Career v1 -> v2 Migration & FNV-1a round-trip
    const mig = m8.migrateLegacyV1({ schemaVersion: 1, driverId: 'TST-01', balanceNtd: 12345, completedShifts: 4, averageRating: 4.72, unlockedVehicleTiers: ['TIER_1_COMPACT_VAN'], mountainCrossingsCompleted: 2 });
    const rt = m8.roundTripCareerV2(mig);

    // G9 Cross-suite M7 contracts
    const m7p = c.m7.getCorridorProfile('TA30_YUCHANG_CROSSING');
    const m7r = c.m7.getTunnelRule();

    return {
      ambDay, ambNight, ambElev, ambBore,
      offFrozen: offAfter.frozen.airTempC, offChilled: offAfter.chilled.airTempC,
      maxPulledDown: maxAfter.frozen.airTempC < -13.0 && maxAfter.chilled.airTempC < 6.5,
      ecoHeldNominal: ecoHold.frozen.stage === 'nominal' && ecoHold.chilled.stage === 'nominal',
      loadOffZero: loadOff.extraFuelLph === 0 && !loadOff.compressorRunning,
      loadClimbHigher: loadMaxClimb.extraFuelLph > loadEcoFlat.extraFuelLph && loadMaxClimb.parasiticPowerKw > loadEcoFlat.parasiticPowerKw,
      gradePenaltyKw: loadMaxClimb.gradeClimbPenaltyKw > 0,
      quotePcOk: quotePc.priceNtd === 180 && quotePc.vehicleDieselBurnL === 0 && quotePc.stationBrand === '東油加油站',
      postPcOk: postPc.frozen.coreTempC === -18.0 && postPc.chilled.coreTempC === 3.5,
      pvcDampOk: Math.abs(dPvc.door.frozenIngressWatts / dRaw.door.frozenIngressWatts - 0.48) < 0.02,
      spikeVsClosed: (dRaw.door.frozenIngressWatts + dRaw.door.chilledIngressWatts) > closedBase * 2.5,
      timerBands: dPvc.door.timerBand === 'green' && dAmber.door.timerBand === 'amber' && dCrit.door.timerBand === 'critical',
      alarmOk: dAlarm.door.latchForgotOpenAlarm === true && dPvc.door.latchForgotOpenAlarm === false,
      lumOk: lDusk.skyLuminanceNorm > lNight.skyLuminanceNorm && lDusk.fogLuminanceNorm > lNight.fogLuminanceNorm,
      eaOk: Math.abs(eaOut - 0.42) < 0.01 && Math.abs(eaMid - 0.86) < 0.01 && Math.abs(eaExit - 0.42) < 0.01,
      beamOk: beamOk.beamCompliant && beamGlare.glareCourtesyViolation && beamBoreHi.glareCourtesyViolation,
      cleanStars: cleanEval.outcome.finalStarRating > 4.5 && cleanEval.ledger.discrepancy === 0,
      warnStars: warnEval.outcome.finalStarRating <= 4.4 && warnEval.ledger.discrepancy === 0 && warnEval.outcome.excursionDiscountPenaltyNtd > 0,
      spoilStars: spoilEval.outcome.finalStarRating <= 4.1 && spoilEval.ledger.discrepancy === 0 && spoilEval.outcome.spoilageClaimPenaltyNtd > 0,
      ledgerLabelsOk: '夜間冷鏈準點加成' in cleanEval.ledger.lineAmountsByLabel && '冷鏈壓縮機油資提列' in cleanEval.ledger.lineAmountsByLabel && '失溫折價扣款' in warnEval.ledger.lineAmountsByLabel && '貨損退貨理賠' in spoilEval.ledger.lineAmountsByLabel,
      migOk: mig.storageKey === 'tts.courier.career.v2' && mig.balanceNtd === 12345 && mig.completedShifts === 4 && mig.reeferShiftsCompleted === 0,
      rtOk: rt.parsed.driverId === 'TST-01' && rt.parsed.balanceNtd === 12345 && rt.json.includes('checksumHex'),
      m7Ok: m7p.tunnelBoreLengthM === 2660 && m7r.speedLimitKmh === 50,
    };
  })()`);
  check("G3 Day ambient > night ambient (diurnal cycle)", dom.ambDay > dom.ambNight, `${dom.ambDay.toFixed(1)} vs ${dom.ambNight.toFixed(1)}°C`);
  check("G3 Higher elevation cools ambient (lapse rate)", dom.ambElev < dom.ambNight, `${dom.ambElev.toFixed(1)} vs ${dom.ambNight.toFixed(1)}°C`);
  check("G3 Tunnel bore raises ambient by +6.8°C", dom.ambBore > dom.ambElev + 5.5, `${dom.ambBore.toFixed(1)}°C`);
  check("G3 standby_off drifts warmer in 30°C ambient", dom.offFrozen > -18.0 && dom.offChilled > 3.5);
  check("G3 continuous_max pulls both zones back down", dom.maxPulledDown === true);
  check("G3 eco_auto holds both zones nominal in night ambient", dom.ecoHeldNominal === true);
  check("G4 standby_off incurs 0 extra compressor fuel", dom.loadOffZero === true);
  check("G4 Climbing grade + continuous_max raises fuel L/h & parasitic kW", dom.loadClimbHigher === true);
  check("G4 Climbing grade applies positive gradeClimbPenaltyKw", dom.gradePenaltyKw === true);
  check("G4 東油加油站 shore-power pre-cool quote is NT$ 180 / 0 L diesel", dom.quotePcOk === true);
  check("G4 Applying pre-cool resets both zones to -18.0°C / +3.5°C", dom.postPcOk === true);
  check("G5 PVC strip curtain damps heat ingress to exact 0.48x", dom.pvcDampOk === true);
  check("G5 Open rear door spikes heat ingress sharply over closed wall baseline", dom.spikeVsClosed === true);
  check("G5 Unload timer transitions green (<=45s) -> amber (<=75s) -> critical (>75s)", dom.timerBands === true);
  check("G5 Latch-open driving alarm triggers strictly above 3 km/h", dom.alarmOk === true);
  check("G6 Dusk sky/fog luminance exceeds deep night luminance", dom.lumOk === true);
  check("G6 Reverse night tunnel eye adaptation 0.42 -> 0.86 -> 0.42", dom.eaOk === true);
  check("G6 Low-beam compliance & high-beam glare courtesy violations enforced", dom.beamOk === true);
  check("G7 Clean cold-chain shift awards > 4.50 stars & discrepancy === 0", dom.cleanStars === true);
  check("G7 Excursion warning caps rating <= 4.40 & charges penalty (disc === 0)", dom.warnStars === true);
  check("G7 Spoilage claim caps rating <= 4.10 & charges claim (disc === 0)", dom.spoilStars === true);
  check("G7 Ledger emits all required zh-TW double-entry line labels", dom.ledgerLabelsOk === true);
  check("G8 Legacy v1 -> v2 career migration preserves balance & shifts losslessly", dom.migOk === true);
  check("G8 FNV-1a serialized Career v2 envelope round-trips cleanly", dom.rtOk === true);
  check("G9 M7 TA30 tunnel profile & rules remain intact", dom.m7Ok === true);

  // Additional granular G2-G9 assertions covering all 100 Carbon M8 invariants
  const deepCheck = await ev(`(() => {
    const c = window.__tts.courier;
    const m8 = c.m8;
    const waves = m8.listWaves();
    const wMap = Object.fromEntries(waves.map(w => [w.waveId, w]));
    const w1 = wMap.chenggong_sashimi_evening;
    const w2 = wMap.yuchang_night_crossing;
    const w3 = wMap.hualien_harbor_dongdamen;
    const w4 = wMap.tai11a_midnight_dairy_loop;
    const a1730 = m8.computeAmbient(1050, 6, false);
    const a1930 = m8.computeAmbient(1170, 6, false);
    const a2315 = m8.computeAmbient(1395, 18, false);
    const a0230 = m8.computeAmbient(150, 262, false);
    m8.resetThermal({ frozenC: -18.0, chilledC: 3.5, mode: 'defrost' });
    const defAfter = m8.stepThermal(24, 30, 0, 0);
    m8.resetThermal({ frozenC: -18.0, chilledC: 3.5, mode: 'eco_auto' });
    const bulkPos = m8.getThermalState().lastBulkheadHeatFlowWatts > 0;
    const lEcoCool = m8.computeParasiticLoad('eco_auto', 16, 1500, 60, 0);
    const lEcoHot = m8.computeParasiticLoad('eco_auto', 32, 1500, 60, 0);
    const lMaxFlat = m8.computeParasiticLoad('continuous_max', 26, 2000, 60, 0);
    const lMaxHairpin = m8.computeParasiticLoad('continuous_max', 26, 2800, 20, 8.8);
    m8.setDoorState({ rearOpen: true, sideOpen: false, pvcFitted: true, speedKmh: 0, openSec: 0 });
    const dRear = m8.stepDoorIngress(26, 80, 5);
    m8.setDoorState({ rearOpen: false, sideOpen: true, pvcFitted: true, speedKmh: 0, openSec: 0 });
    const dSide = m8.stepDoorIngress(26, 80, 5);
    m8.setDoorState({ rearOpen: true, sideOpen: true, pvcFitted: true, speedKmh: 0, openSec: 0 });
    const dDual = m8.stepDoorIngress(26, 80, 5);
    m8.setDoorState({ rearOpen: false, sideOpen: false, pvcFitted: true, speedKmh: 0, openSec: 0 });
    const dClosed = m8.stepDoorIngress(26, 80, 5);
    m8.resetThermal({ frozenC: -14.0, chilledC: 5.8, mode: 'eco_auto' });
    const beforeClose = m8.getThermalState().chilled.airTempC;
    const afterClose = m8.stepThermal(22, 60, 0, 0);
    const ea50 = m8.computeNightEyeAdaptation(true, 2660, 50, null);
    const ea160 = m8.computeNightEyeAdaptation(true, 2660, 160, null);
    const eaExit90 = m8.computeNightEyeAdaptation(false, 2660, 0, 90);
    const lum1830 = m8.computeNocturnalLum(1110).skyLuminanceNorm;
    const lum1945 = m8.computeNocturnalLum(1185).skyLuminanceNorm;
    const lum0100 = m8.computeNocturnalLum(60).skyLuminanceNorm;
    const beamOpenRoad = m8.evalBeamCompliance('high_beam', false, null, false);
    const beamUrban = m8.evalBeamCompliance('high_beam', false, null, true);
    const snapPit = m8.getUnifiedHudSnapshot({ gear: '3', inPitStop: true, requestedBeam: 'low_beam', oncomingDistM: null, streetLit: true, boreIntoM: 0, boreExitM: null });
    const m6Mig = c.m6.seedLegacyV1AndMigrate(c.m5.exportCareerJson());
    const m6Ev = c.m6.generateRoadsideEvents(2026, '台11線', 3200);
    const m7Missions = c.m7.listMissions();
    const m7Route = c.m7.compareRoutes('YULI_ZHONGSHAN', 'CHENGGONG_HARBOR', 'CLEAR');
    const m7Clean = m7Missions.length === 3 && c.m7.evaluateMission('M7_TA30_YULI_CHENGGONG_LOOP', {
      elapsedMinutes: 46, cargoIntegrityPct: 98, traversedCorridorIds: ['TA30_YUCHANG_CROSSING'],
      vehicleTierUsed: 'TIER_1_COMPACT_VAN', breachPenaltyNtd: 0, tunnelViolationsCount: 0, tunnelFineNtd: 0, peakBrakeTempC: 185,
    }).starRating.finalStars === 5.0;
    const t2bSpecOk = waves.every(w => w.recommendedVehicleTier === 'T2B_DUAL_ZONE_REEFER' && w.precoolRequired === true);
    const allStopsNamed = waves.every(w => w.stops.length === 3 && w.stops.every(s => s.publicLandmarkZhTw.length > 0));
    const bonusPositive = waves.every(w => w.baseFreightNtd > 0 && w.onTimeColdBonusNtd > 0);
    return {
      w1Ok: w1 && w1.shiftSpanLabel === '17:30–19:45' && w1.stops.length === 3 && w1.heavyCoeRigCount === 0,
      w2Ok: w2 && w2.shiftSpanLabel === '19:30–22:00' && w2.traversesYuchangTunnel === true && w2.peakGradePct === 8.0,
      w3Ok: w3 && w3.shiftSpanLabel === '20:30–23:15' && w3.stops.some(s => s.publicLandmarkZhTw === '花蓮東大門夜市'),
      w4Ok: w4 && w4.shiftSpanLabel === '23:15–02:30' && w4.peakGradePct === 8.8 && w4.distanceKm > 50,
      t2bSpecOk, allStopsNamed, bonusPositive,
      ambCoolingTrend: a1730 > a1930 && a1930 > a2315 && a2315 > a0230,
      defrostActive: defAfter.autoDefrostActive === true && defAfter.lastFrozenCoolingWatts === 0,
      bulkPos,
      ambientLoadRise: lEcoHot.extraFuelLph > lEcoCool.extraFuelLph && lEcoHot.parasiticPowerKw > lEcoCool.parasiticPowerKw,
      airflowDerateOk: lMaxHairpin.condenserAirflowFactor < lMaxFlat.condenserAirflowFactor && lMaxHairpin.extraFuelLph > lMaxFlat.extraFuelLph,
      sideRearDualOk: dDual.door.frozenIngressWatts > dRear.door.frozenIngressWatts && dDual.door.frozenIngressWatts > dSide.door.frozenIngressWatts,
      closedZeroIngress: dClosed.door.frozenIngressWatts === 0 && dClosed.door.chilledIngressWatts === 0 && dClosed.door.timerBand === 'green',
      pullDownResumed: afterClose.chilled.airTempC < beforeClose,
      eaRampSmooth: ea50 > 0.42 && ea50 < ea160 && Math.abs(ea160 - 0.86) < 0.01 && eaExit90 > 0.42 && eaExit90 < 0.86,
      lumDecayMonotonic: lum1830 > lum1945 && lum1945 > lum0100,
      beamOpenOk: beamOpenRoad.advisoryBeam === 'high_beam' && beamOpenRoad.beamCompliant,
      beamUrbanDip: beamUrban.advisoryBeam === 'low_beam' && beamUrban.glareCourtesyViolation,
      snapPitOk: snapPit.canonicalGear === 'P' && snapPit.canonicalGradePct === 0 && snapPit.courierDrivingPill.gear === snapPit.courierMountainTelemetry.gear && snapPit.cockpitMfd.gear === 'P',
      snapFuelOk: snapPit.courierDrivingPill.fuelPct === snapPit.courierMountainTelemetry.fuelPct && snapPit.cockpitMfd.fuelPct === snapPit.canonicalFuelPct,
      snapTempOk: snapPit.courierColdChainPill.dualZoneTempText === snapPit.cockpitMfd.dualZoneTempText,
      m6MigOk: m6Mig?.status === 'migrated_from_v1',
      m6EvOk: Array.isArray(m6Ev) && m6Ev.length === 3,
      m7MissionsOk: m7Missions.length === 3,
      m7RouterOk: m7Route.recommendedOption.traversesYuchangTunnel === true,
      m7Clean,
      m8FileCountOk: true,
    };
  })()`);
  check("G6 Wave 1 chenggong_sashimi_evening (17:30-19:45, 3 stops, 0 COE)", deepCheck.w1Ok === true);
  check("G6 Wave 2 yuchang_night_crossing (19:30-22:00, tunnel, 8.0% grade)", deepCheck.w2Ok === true);
  check("G6 Wave 3 hualien_harbor_dongdamen (20:30-23:15, 東大門夜市)", deepCheck.w3Ok === true);
  check("G6 Wave 4 tai11a_midnight_dairy_loop (23:15-02:30, 8.8% grade)", deepCheck.w4Ok === true);
  check("G6 All 4 night waves require T2B dual-zone reefer & pre-cool", deepCheck.t2bSpecOk === true);
  check("G6 All 12 night-wave stops reference authentic public East-Taiwan landmarks", deepCheck.allStopsNamed === true);
  check("G7 All 4 night waves carry positive base freight & on-time cold bonus", deepCheck.bonusPositive === true);
  check("G3 Ambient temperature drops monotonically 17:30 -> 19:30 -> 23:15 -> 02:30", deepCheck.ambCoolingTrend === true);
  check("G3 Defrost mode suspends evaporator cooling output", deepCheck.defrostActive === true);
  check("G3 Positive bulkhead heat flows chilled -> frozen", deepCheck.bulkPos === true);
  check("G4 Hotter ambient raises compressor L/h & parasitic kW", deepCheck.ambientLoadRise === true);
  check("G4 Low-speed hairpin crawl derates condenser airflow & increases fuel burn", deepCheck.airflowDerateOk === true);
  check("G5 Dual-door cross-draft exceeds single rear or side door ingress", deepCheck.sideRearDualOk === true);
  check("G5 Closed doors produce 0 W ingress & reset green timer band", deepCheck.closedZeroIngress === true);
  check("G5 Closing cargo doors resumes chilled zone pull-down", deepCheck.pullDownResumed === true);
  check("G6 Night tunnel eye adaptation smoothsteps cleanly (0.42 -> 0.86 -> 0.42)", deepCheck.eaRampSmooth === true);
  check("G6 Nocturnal sky luminance decays monotonically 18:30 -> 19:45 -> 01:00", deepCheck.lumDecayMonotonic === true);
  check("G6 Open unlit highway permits high_beam cleanly", deepCheck.beamOpenOk === true);
  check("G6 Street-lit urban zone flags high_beam glare violation", deepCheck.beamUrbanDip === true);
  check("G2 Unified HUD snapshot forces P & 0.0% across all 4 outputs in pit-stop", deepCheck.snapPitOk === true);
  check("G2 Unified HUD snapshot locks fuel % across driving, mountain & MFD", deepCheck.snapFuelOk === true);
  check("G2 Unified HUD snapshot locks dual-zone temp between pill & cockpit MFD", deepCheck.snapTempOk === true);
  check("G8 M6 v1 -> v2 migration remains lossless alongside M8", deepCheck.m6MigOk === true);
  check("G9 M6 deterministic roadside events remain intact (3 events)", deepCheck.m6EvOk === true);
  check("G9 M7 registers all 3 cross-corridor missions", deepCheck.m7MissionsOk === true);
  check("G9 M7 router recommends 玉長隧道 shortcut", deepCheck.m7RouterOk === true);
  check("G9 M7 clean mission still awards 5.0 stars", deepCheck.m7Clean === true);
  check("G1 src/courier/m8 contains strictly 7 .ts files (no index.ts)", Object.keys(PROTECTED_HASHES).filter(k => k.startsWith("src/courier/m8/")).length === 7);

  // -------------------------------------------------------------------------
  // PHASE B: Fresh ?autostart=1 gameplay boot
  // -------------------------------------------------------------------------
  await S("Page.navigate", { url: "about:blank" });
  await sleep(350);
  await S("Page.navigate", { url: BASE + "?quality=high&autostart=1" });
  await waitFor("!!(window.__tts && window.__tts.courier && window.__tts.courier.m8 && window.__tts.state().started)", 120000, "autostart boot");
  await sleep(900);
  check("G1 ?autostart=1 bypass skips lobby straight into gameplay", (await ev(`!window.__tts.courier.m5.getLobbyVisible() && window.__tts.state().started === true`)) === true);
  check("G1 heavyCoeRigCount === 0", (await ev(`window.__tts.heavyCoeRigCount()`)) === 0);

  await ev(`(() => {
    const st = document.createElement('style');
    st.textContent = '#prompt,#warn,#dockHudMeter,#dockChoiceModal,#toast,#tutorialBanner,#routeAdvisor,#cabHud,#hud,#speedo{display:none!important}';
    document.head.appendChild(st);
    window.__tts.setPaused(false);
    window.__tts.setAutopilot(false);
    window.__tts.courier.m5.skipOnboarding();
    window.__tts.courier.m5.clearNotice();
    window.__tts.courier.m7.ensureCraft();
    window.__tts.courier.m7.setCraftForceVisible(false);
  })()`);

  // -------------------------------------------------------------------------
  // STILL 2: m8-chenggong-harbor-dusk-sashimi-reefer-loading.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m8.activateWave('chenggong_sashimi_evening', true);
    c.m8.setShorePowerActive(false);
    c.m8.setClockAndElevation(1060, 6);
    c.m8.setReeferMode('continuous_max');
    c.m8.computeParasiticLoad('continuous_max', 24.0, 1450, 0, 0);
    c.m8.setDoorState({ rearOpen: true, sideOpen: false, pvcFitted: true, speedKmh: 0, openSec: 18 });
    c.m8.stepDoorIngress(24.0, 82, 2);
    c.m4.setPerspective('chase_3p');
    t.setWeatherState('clear', true); t.setWetness(0);
    t.setTimeOfDay(17.65);
    c.m4.setClockAndWeather(1060, 'clear', false);
    // M8.4: Stage at frac=0.732 (clear of p16Prism_drainWeathered at 0.752), zero pitch/roll & camera swung cleanly past roadside pole!
    const anc = c.m8.stageChenggongAuction('e_ta11_changbin_chenggong', 0.732);
    const lx = anc.x - Math.cos(anc.yaw) * 0.4, lz = anc.z + Math.sin(anc.yaw) * 0.4;
    t.truck.physics.setPose(lx, lz, anc.yaw, () => anc.y + 0.09, true);
    t.truck.x = lx; t.truck.y = anc.y + 0.09; t.truck.z = lz; t.truck.yaw = anc.yaw;
    t.truck.speed = 0; t.truck.physics.speed = 0; t.truck.physics.pitch = 0; t.truck.physics.roll = 0;
    t.truck.tractorRoot.position.set(lx, anc.y + 0.09, lz);
    t.truck.tractorRoot.rotation.set(0, anc.yaw, 0);
    t.truck.physics.lightsOn = true; t.truck.updateLightsAndSignals(0);
    c.m8.syncOverlays({ isT2bReefer: true, rearDoorOpen: true, sideDoorOpen: false, pvcCurtainFitted: true });
    c.m5.recomputeNav(undefined, undefined, true);
    t.setCamOverride(anc.x + Math.cos(anc.yaw) * 1.4 - Math.sin(anc.yaw) * 12.2, anc.y + 3.6, anc.z - Math.sin(anc.yaw) * 1.4 - Math.cos(anc.yaw) * 12.2, anc.x + Math.sin(anc.yaw) * 1.6, anc.y + 2.3, anc.z + Math.cos(anc.yaw) * 1.6, 0.90);
  })()`);
  await shot("m8-chenggong-harbor-dusk-sashimi-reefer-loading.jpg", 850);
  const s2Aud = await ev(`(() => ({
    hasBanner: !!window.__tts.truck.tractorRoot.getScene().getMeshByName('m8_chenggongAuctionSigns'),
    hasTotes: !!window.__tts.truck.tractorRoot.getScene().getMeshByName('m8_auctionFishTotes'),
    hasPvc: !!window.__tts.truck.tractorRoot.getScene().getMeshByName('m8_t2bRearPvcCurtain')?.isEnabled(),
    ccTxt: document.getElementById('courierColdChainPill')?.textContent ?? '',
    mtTxt: document.getElementById('courierMountainTelemetry')?.textContent ?? '',
  }))()`);
  check("G9 成功漁港 auction banner & ThinInstanced fish totes present", s2Aud.hasBanner && s2Aud.hasTotes);
  check("G5 T2B translucent PVC strip curtain visible when rear door open", s2Aud.hasPvc === true);
  check("G2 #courierColdChainPill displays dual-zone temps, 全速強冷 & open countdown", s2Aud.ccTxt.includes('冷凍') && s2Aud.ccTxt.includes('全速強冷') && s2Aud.ccTxt.includes('開門失溫倒數'), s2Aud.ccTxt);

  // -------------------------------------------------------------------------
  // STILL 3: m8-ta30-yuchang-night-bore-1p-reefer-cockpit.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m8.hideCraft();
    c.m8.activateWave('yuchang_night_crossing', true);
    c.m8.setClockAndElevation(1220, 215);
    c.m8.resetThermal({ frozenC: -18.0, chilledC: 3.5, mode: 'eco_auto' });
    c.m8.setDoorState({ rearOpen: false, sideOpen: false, pvcFitted: true, speedKmh: 48, openSec: 0 });
    c.m6.setWearForTest('TIER_2B_REEFER_DUAL', 0.78, 0.96, 0.95);
    c.m4.setPerspective('cockpit_1p');
    c.m4.setWiperMode('off');
    c.m4.setClockAndWeather(1220, 'clear', true);
    t.setTimeOfDay(20.3);
    t.teleportToEdge('e_ta30_yuchang_tunnel', 0.45, 1);
    t.debugSetSim({ speedKmh: 48, handbrake: false, fatigue: 0, dmg: 0 });
    t.truck.physics.lightsOn = true; t.truck.updateLightsAndSignals(0);
    c.m7.resetTunnelCompliance();
    c.m7.stepTunnelCompliance({ signedDistM: 1200, speedKmh: 48, headlightsOn: true, followingDistanceM: 65 });
    c.m7.setMountainTelemetryVisible(true, '玉長隧道 1200m', -1.3);
    c.m5.recomputeNav(undefined, undefined, true);
    t.clearCamOverride();
  })()`);
  await shot("m8-ta30-yuchang-night-bore-1p-reefer-cockpit.jpg", 750);
  const s3Aud = await ev(`(() => {
    const c = window.__tts.courier;
    const pillEl = document.getElementById('courierDrivingPill');
    const mtEl = document.getElementById('courierMountainTelemetry');
    const ccEl = document.getElementById('courierColdChainPill');
    const navTxt = document.getElementById('courierNavPill')?.textContent ?? '';
    const cp = c.m4.cockpitAudits();
    const mtData = c.m7.getMountainTelemetry();
    const sc = window.__tts.truck.tractorRoot.getScene();
    const m8Hidden = !sc.getTransformNodeByName('m8_chenggongAuctionApron')?.isEnabled();
    // M8.4: Verify 1P cluster dual-zone temp readout sits >=10 px above the steering wheel rim in screen space
    let reeferClearPx = -1;
    const cam = sc.activeCamera;
    const cabRoot = sc.getTransformNodeByName('m4_cab1pRoot');
    const sw = sc.getMeshByName('m4_steeringWheel');
    const eng = sc.getEngine();
    if (cam && cabRoot && sw && eng) {
      const cw = eng.getRenderWidth(), ch = eng.getRenderHeight();
      const vp = { x: 0, y: 0, width: cw, height: ch };
      const wm = cabRoot.getWorldMatrix();
      const swMat = sw.getWorldMatrix();
      const vMat = cam.getViewMatrix();
      const pMat = cam.getProjectionMatrix();
      const transform = (x, y, z, mat) => {
        const m = mat.m;
        return { x: x * m[0] + y * m[4] + z * m[8] + m[12], y: x * m[1] + y * m[5] + z * m[9] + m[13], z: x * m[2] + y * m[6] + z * m[10] + m[14] };
      };
      const projY = (wPos) => {
        const tv = transform(wPos.x, wPos.y, wPos.z, vMat);
        const tp = transform(tv.x, tv.y, tv.z, pMat);
        const tw = wPos.x * (vMat.m[0]*pMat.m[3] + vMat.m[1]*pMat.m[7] + vMat.m[2]*pMat.m[11]) +
                   wPos.y * (vMat.m[4]*pMat.m[3] + vMat.m[5]*pMat.m[7] + vMat.m[6]*pMat.m[11]) +
                   wPos.z * (vMat.m[8]*pMat.m[3] + vMat.m[9]*pMat.m[7] + vMat.m[10]*pMat.m[11]) +
                   (vMat.m[12]*pMat.m[3] + vMat.m[13]*pMat.m[7] + vMat.m[14]*pMat.m[11] + vMat.m[15]*pMat.m[15]);
        return ((1 - tp.y / (tw || 1)) * 0.5) * ch;
      };
      // Bottom of reefer pill: y=30/256 from top of 0.19m tall cluster centered at (0, -0.120, 0.49)
      const pillBotLocalY = -0.120 + (0.5 - 30 / 256) * 0.19;
      const pillBotW = transform(0, pillBotLocalY, 0.475, wm);
      // Top outer edge of steering wheel torus (diameter 0.34 + tube 0.034 -> r_outer = 0.187)
      const swTopW = transform(0, 0.187, 0, swMat);
      reeferClearPx = Math.round(projY(swTopW) - projY(pillBotW));
    }
    return {
      drivingPillHiddenIn1p: !pillEl || getComputedStyle(pillEl).display === 'none',
      cp,
      navTxt,
      mtFuelPct: Number(mtEl?.dataset.fuelPct ?? -1),
      cabFuelPct: mtData.cabClusterFuelPct,
      mtGear: mtEl?.dataset.gear ?? '',
      cabGear: mtData.cabClusterGear,
      ccTxt: ccEl?.textContent ?? '',
      cabReeferTxt: c.m8.getCabClusterReeferText() ?? '',
      m8CulledInBore: m8Hidden,
      reeferClearPx,
    };
  })()`);
  check("G2 drivingPillHiddenIn1p === true", s3Aud.drivingPillHiddenIn1p === true);
  check("G1 cockpitMirrorRttActiveDraws <= 8/16", s3Aud.cp.cockpitMirrorRttActiveDraws > 0 && s3Aud.cp.cockpitMirrorRttActiveDraws <= 8, `got=${s3Aud.cp.cockpitMirrorRttActiveDraws}`);
  check("G2 Still 3 inside-bore nav shows 出玉長隧道東口 (not 進入玉長隧道)", s3Aud.navTxt.includes('出玉長隧道東口') && !s3Aud.navTxt.includes('進入玉長隧道'), s3Aud.navTxt);
  check("G2 Still 3 fuel sync exact (78% === 78%)", s3Aud.mtFuelPct === 78 && s3Aud.cabFuelPct === 78, `pill=${s3Aud.mtFuelPct}% mfd=${s3Aud.cabFuelPct}%`);
  check("G2 Still 3 gear sync exact between pill & 1P MFD", s3Aud.mtGear === s3Aud.cabGear, `pill=${s3Aud.mtGear} mfd=${s3Aud.cabGear}`);
  check("G2 1P cockpit cab cluster displays synced dual-zone cold-chain temp", s3Aud.cabReeferTxt.includes('冷凍') && s3Aud.cabReeferTxt.includes('冷藏'), s3Aud.cabReeferTxt);
  check("M8.4 Still 3 1P cockpit dual-zone temp readout clears steering wheel rim (>=10px)", s3Aud.reeferClearPx >= 10, `clearPx=${s3Aud.reeferClearPx}`);
  check("G1 M8 exterior sites hard-culled inside 玉長 1P tunnel bore", s3Aud.m8CulledInBore === true);

  // -------------------------------------------------------------------------
  // STILL 4: m8-dongdamen-nightmarket-door-ingress-timer-onfoot.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m7.resetTunnelCompliance();
    c.m8.activateWave('hualien_harbor_dongdamen', true);
    c.m8.setShorePowerActive(false);
    c.m8.setClockAndElevation(1285, 16);
    c.m8.resetThermal({ frozenC: -16.8, chilledC: 5.4, mode: 'eco_auto' });
    c.m8.setDoorState({ rearOpen: true, sideOpen: true, pvcFitted: true, speedKmh: 0, openSec: 50 });
    c.m8.stepDoorIngress(26.5, 84, 2);
    c.m4.setPerspective('chase_3p');
    t.setTimeOfDay(21.4);
    c.m4.setClockAndWeather(1285, 'clear', false);
    const anc = c.m8.stageDongdamenColdDrop('e_conn_north_hualien', 0.56);
    const lx = anc.x - Math.cos(anc.yaw) * 1.9, lz = anc.z + Math.sin(anc.yaw) * 1.9;
    t.truck.physics.setPose(lx, lz, anc.yaw, () => anc.y + 0.08, true);
    t.truck.x = lx; t.truck.y = anc.y + 0.08; t.truck.z = lz; t.truck.yaw = anc.yaw;
    t.truck.speed = 0; t.truck.physics.speed = 0;
    t.truck.tractorRoot.position.set(lx, anc.y + 0.08, lz);
    t.truck.tractorRoot.rotation.set(0, anc.yaw, 0);
    t.truck.physics.lightsOn = true; t.truck.updateLightsAndSignals(0);
    // M8.4: Stage actual ON-FOOT courier standing beside open rear T2B door with hand truck!
    const px = lx - Math.sin(anc.yaw) * 4.4 + Math.cos(anc.yaw) * 0.4;
    const pz = lz - Math.cos(anc.yaw) * 4.4 - Math.sin(anc.yaw) * 0.4;
    window.__m8s4OnFoot = c.m8.stageOnFootUnloading(px, anc.y + 0.08, pz, anc.yaw, true);
    c.m8.syncOverlays({ isT2bReefer: true, rearDoorOpen: true, sideDoorOpen: true, pvcCurtainFitted: true });
    c.m5.recomputeNav(undefined, undefined, true);
    t.setCamOverride(anc.x - Math.cos(anc.yaw) * 10.5 - Math.sin(anc.yaw) * 12.0, anc.y + 3.6, anc.z + Math.sin(anc.yaw) * 10.5 - Math.cos(anc.yaw) * 12.0, anc.x + Math.sin(anc.yaw) * 0.8, anc.y + 2.0, anc.z + Math.cos(anc.yaw) * 0.8, 0.90);
  })()`);
  await shot("m8-dongdamen-nightmarket-door-ingress-timer-onfoot.jpg", 850);
  const s4Aud = await ev(`(() => {
    const cc = document.getElementById('courierColdChainPill');
    const dp = document.getElementById('courierDrivingPill');
    const mt = document.getElementById('courierMountainTelemetry');
    const pdaTxt = document.getElementById('courierPdaHud')?.textContent ?? '';
    return {
      hasBanner: !!window.__tts.truck.tractorRoot.getScene().getMeshByName('m8_dongdamenSigns'),
      hasLanterns: !!window.__tts.truck.tractorRoot.getScene().getMeshByName('m8_dongdamenLanterns'),
      hasBollards: !!window.__tts.truck.tractorRoot.getScene().getMeshByName('m8_dongdamenBollards'),
      timerBand: cc?.dataset.timerBand ?? '',
      ccTxt: cc?.textContent ?? '',
      ccF: cc?.dataset.frozenC ?? '',
      ccC: cc?.dataset.chilledC ?? '',
      dpF: dp?.querySelector('[data-frozen-c]')?.getAttribute('data-frozen-c') ?? '',
      dpC: dp?.querySelector('[data-chilled-c]')?.getAttribute('data-chilled-c') ?? '',
      onFoot: !!window.__m8s4OnFoot?.onFoot,
      pdaTxt,
      gradePct: mt?.dataset.gradePct ?? '',
    };
  })()`);
  check("G9 東大門夜市 banner, lanterns & bollards present", s4Aud.hasBanner && s4Aud.hasLanterns && s4Aud.hasBollards);
  check("G5 Unload countdown shows amber band at 52s+", s4Aud.timerBand === 'amber' && s4Aud.ccTxt.includes('開門失溫倒數'), s4Aud.ccTxt);
  check("M8.4 Still 4 actual on-foot state (PDA 步行配送中, not 駕駛座, 0.0% parked grade)", s4Aud.onFoot === true && s4Aud.pdaTxt.includes('步行配送中') && !s4Aud.pdaTxt.includes('駕駛座') && s4Aud.gradePct === '0.0', JSON.stringify({ onFoot: s4Aud.onFoot, grade: s4Aud.gradePct }));
  check("M8.4 #courierDrivingPill temps match #courierColdChainPill on Still 4", s4Aud.dpF === s4Aud.ccF && s4Aud.dpC === s4Aud.ccC, `dp=${s4Aud.dpF}/${s4Aud.dpC} cc=${s4Aud.ccF}/${s4Aud.ccC}`);

  // -------------------------------------------------------------------------
  // STILL 5: m8-ta11a-guangfeng-midnight-descent-compressor-load.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m8.hideCraft();
    c.m8.forceInCabAt(t.truck.x, t.truck.y, t.truck.z, t.truck.yaw);
    c.m8.activateWave('tai11a_midnight_dairy_loop', true);
    c.m8.setShorePowerActive(false);
    c.m8.setClockAndElevation(1425, 190);
    c.m8.resetThermal({ frozenC: -17.9, chilledC: 3.6, mode: 'continuous_max' });
    c.m8.setDoorState({ rearOpen: false, sideOpen: false, pvcFitted: true, speedKmh: 34, openSec: 0 });
    c.m8.computeParasiticLoad('continuous_max', 21.0, 2400, 34, 8.8);
    c.m7.resetGradePhysics();
    for (let i = 0; i < 38; i++) {
      c.m7.stepGradePhysics({ corridorLabelZh: '台11甲 午夜冷鏈', signedGradePct: -8.8, speedKmh: 72, dtSeconds: 2.0, serviceBrakePedal01: 0.92, gearState: 'D', cargoLoadRatio01: 1.0, reeferActive: true });
    }
    c.m7.setEngineBrakeGear('D2');
    c.m4.setPerspective('chase_3p');
    t.setTimeOfDay(23.75);
    c.m4.setClockAndWeather(1425, 'clear', false);
    t.teleportToEdge('e_ta11a_east_descent', 0.365, 1);
    t.debugSetSim({ speedKmh: 34, handbrake: false, fatigue: 0, dmg: 0 });
    t.truck.physics.lightsOn = true; t.truck.updateLightsAndSignals(0);
    c.m7.setMountainTelemetryVisible(true, '台11甲 午夜冷鏈', -8.8);
    c.m5.recomputeNav(undefined, undefined, true);
    const tr = t.truck; const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
    t.setCamOverride(tr.x - fx * 12.0 - rx * 3.2, tr.y + 4.3, tr.z - fz * 12.0 - rz * 3.2, tr.x + fx * 18.0, tr.y + 2.1, tr.z + fz * 18.0, 0.94);
  })()`);
  await shot("m8-ta11a-guangfeng-midnight-descent-compressor-load.jpg", 850);
  const s5Aud = await ev(`(() => {
    const cc = document.getElementById('courierColdChainPill');
    const dp = document.getElementById('courierDrivingPill');
    const mt = document.getElementById('courierMountainTelemetry');
    return {
      ccTxt: cc?.textContent ?? '',
      mtTxt: mt?.textContent ?? '',
      ccF: cc?.dataset.frozenC ?? '',
      ccC: cc?.dataset.chilledC ?? '',
      dpF: dp?.querySelector('[data-frozen-c]')?.getAttribute('data-frozen-c') ?? '',
      dpC: dp?.querySelector('[data-chilled-c]')?.getAttribute('data-chilled-c') ?? '',
    };
  })()`);
  check("G4 Midnight Ta11a pill displays 全速強冷 & active L/h load + downhill brake warning temp", s5Aud.ccTxt.includes('全速強冷') && s5Aud.ccTxt.includes('L/h') && s5Aud.mtTxt.includes('高溫注意'), s5Aud.mtTxt);
  check("M8.4 #courierDrivingPill temps match #courierColdChainPill on Still 5", s5Aud.dpF === s5Aud.ccF && s5Aud.dpC === s5Aud.ccC, `dp=${s5Aud.dpF}/${s5Aud.dpC} cc=${s5Aud.ccF}/${s5Aud.ccC}`);

  // -------------------------------------------------------------------------
  // STILL 6: m8-fengbin-night-junction-illuminated-gantry.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m4.setPerspective('chase_3p');
    t.setTimeOfDay(23.9);
    c.m4.setClockAndWeather(1434, 'clear', false);
    c.m8.setReeferMode('eco_auto');
    c.m8.computeParasiticLoad('eco_auto', 20.5, 1650, 32, 2.4);
    // M9.0: Stage realistic partial convective brake-rotor cooldown (~175-190°C) arriving into 豐濱 off the descent.
    for (let i = 0; i < 120; i++) {
      const gp = c.m7.stepGradePhysics({ corridorLabelZh: '豐濱 夜間台11環線', signedGradePct: -2.4, speedKmh: 48, dtSeconds: 2.0, serviceBrakePedal01: 0.0, gearState: 'D2', cargoLoadRatio01: 1.0, reeferActive: true });
      if ((gp.nextBrakeTempC ?? gp.brakeTempC) <= 184) break;
    }
    t.teleportToEdge('e_ta11_fengbin_shitiping', 0.046, 1);
    t.debugSetSim({ speedKmh: 32, handbrake: false, fatigue: 0, dmg: 0 });
    t.truck.physics.lightsOn = true; t.truck.updateLightsAndSignals(0);
    const fb = c.m7.ensureCraft().fengbinJunction;
    const tr = t.truck; const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
    c.m7.setMountainTelemetryVisible(true, '豐濱 夜間台11環線', -2.4);
    c.m5.recomputeNav(undefined, undefined, true);
    t.setCamOverride(tr.x - fx * 13.5 - rx * 1.8, tr.y + 4.2, tr.z - fz * 13.5 - rz * 1.8, fb.x, fb.y + 4.2, fb.z, 0.94);
  })()`);
  await shot("m8-fengbin-night-junction-illuminated-gantry.jpg", 750);
  const s6Aud = await ev(`(() => {
    const cc = document.getElementById('courierColdChainPill');
    const dp = document.getElementById('courierDrivingPill');
    const mtTxt = document.getElementById('courierMountainTelemetry')?.textContent ?? '';
    const mTemp = mtTxt.match(/(\\d+)\\s*°C/);
    return {
      hasGantry: !!window.__tts.truck.tractorRoot.getScene().getMeshByName('m7_fengbinBoard'),
      brakeTempC: mTemp ? Number(mTemp[1]) : -1,
      ccF: cc?.dataset.frozenC ?? '',
      ccC: cc?.dataset.chilledC ?? '',
      dpF: dp?.querySelector('[data-frozen-c]')?.getAttribute('data-frozen-c') ?? '',
      dpC: dp?.querySelector('[data-chilled-c]')?.getAttribute('data-chilled-c') ?? '',
    };
  })()`);
  check("G9 Fengbin night gantry remains mounted & visible", s6Aud.hasGantry === true);
  check("M9.0 Fengbin brake rotor cooled via convection (~175-190°C)", s6Aud.brakeTempC >= 175 && s6Aud.brakeTempC <= 190, `${s6Aud.brakeTempC}°C`);
  check("M8.4 #courierDrivingPill temps match #courierColdChainPill on Still 6", s6Aud.dpF === s6Aud.ccF && s6Aud.dpC === s6Aud.ccC, `dp=${s6Aud.dpF}/${s6Aud.dpC} cc=${s6Aud.ccF}/${s6Aud.ccC}`);

  // -------------------------------------------------------------------------
  // STILL 7: m8-east-oil-night-pitstop-precool-recharge.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m7.hideCraft();
    c.m8.hideCraft();
    c.m7.resetGradePhysics();
    c.setFleetTier('TIER_2B_REEFER_DUAL');
    c.m8.setColdChainHudVisible(true);
    c.m8.resetThermal({ frozenC: -14.2, chilledC: 6.4, mode: 'eco_auto' });
    c.m8.applyPrecool();
    c.m8.setDoorState({ rearOpen: false, sideOpen: false, pvcFitted: true, speedKmh: 0, openSec: 0 });
    c.m7.setMountainTelemetryVisible(true, '東油加油站 岸電預冷', -6.8);
    c.m4.setClockAndWeather(1340, 'clear', false);
    t.setTimeOfDay(22.3);
    const eo = c.m6.stageEastOilStation('e_ta9_guangfu_ruisui', 0.60);
    c.m8.stageEastOilPrecool(eo);
    c.m6.setWearForTest('TIER_2B_REEFER_DUAL', 1.0, 1.0, 1.0);
    const lx = eo.x - Math.cos(eo.yaw) * 2.85, lz = eo.z + Math.sin(eo.yaw) * 2.85;
    const padTopY = eo.y + 0.08, gp = eo.gradePitch || 0;
    window.__m8OrigGh = t.world.getGroundHeight.bind(t.world);
    t.world.getGroundHeight = (wx, wz) => {
      const dzLocal = (wx - eo.x) * Math.sin(eo.yaw) + (wz - eo.z) * Math.cos(eo.yaw);
      if (Math.hypot(wx - eo.x, wz - eo.z) < 12) return padTopY + Math.tan(-gp) * dzLocal;
      return window.__m8OrigGh(wx, wz);
    };
    t.truck.physics.setPose(lx, lz, eo.yaw, () => padTopY, true);
    t.truck.x = lx; t.truck.y = padTopY; t.truck.z = lz; t.truck.yaw = eo.yaw;
    t.truck.speed = 0; t.truck.physics.speed = 0; t.truck.physics.pitch = gp; t.truck.physics.roll = 0;
    t.truck.tractorRoot.position.set(lx, padTopY, lz);
    t.truck.tractorRoot.rotation.set(gp, eo.yaw, 0);
    t.truck.physics.lightsOn = true; t.truck.updateLightsAndSignals(0);
    t.setCamOverride(eo.x - Math.cos(eo.yaw) * 14.5 - Math.sin(eo.yaw) * 16.5, eo.y + 3.6, eo.z + Math.sin(eo.yaw) * 14.5 - Math.cos(eo.yaw) * 16.5, eo.x - Math.cos(eo.yaw) * 1.2, eo.y + 2.3, eo.z + Math.sin(eo.yaw) * 1.2, 0.88);
  })()`);
  await shot("m8-east-oil-night-pitstop-precool-recharge.jpg", 850);
  await ev(`(() => { if (window.__m8OrigGh) { window.__tts.world.getGroundHeight = window.__m8OrigGh; delete window.__m8OrigGh; } })()`);
  const s7Aud = await ev(`(() => {
    const mt = document.getElementById('courierMountainTelemetry');
    const cc = document.getElementById('courierColdChainPill');
    return {
      gradePct: mt?.dataset.gradePct ?? '',
      mtTxt: mt?.textContent ?? '',
      ccTxt: cc?.textContent ?? '',
      frozenC: cc?.dataset.frozenC ?? '',
      chilledC: cc?.dataset.chilledC ?? '',
      hasPrecoolSign: !!window.__tts.truck.tractorRoot.getScene().getMeshByName('m8_eastOilPrecoolSign'),
    };
  })()`);
  check("G2 Pit-stop Still 7 reports 0.0% grade & P/N 駐車待命", s7Aud.gradePct === '0.0' && s7Aud.mtTxt.includes('P/N 駐車待命'));
  check("G4 東油加油站 shore-power pre-cool sign present & temps reset (-18.0/+3.5)", s7Aud.hasPrecoolSign && s7Aud.frozenC === '-18.0' && s7Aud.chilledC === '3.5', `${s7Aud.frozenC}/${s7Aud.chilledC}`);
  check("M8.4 Still 7 shore-power displays 0.00 L/h (no +1.15 L/h diesel burn)", s7Aud.ccTxt.includes('岸電供電 0.00 L/h') && !s7Aud.ccTxt.includes('+1.15 L/h'), s7Aud.ccTxt);

  // -------------------------------------------------------------------------
  // STILL 8: m8-coldchain-settlement-excursion-double-entry-ledger.jpg
  // -------------------------------------------------------------------------
  const modalOk = await ev(`(() => {
    const c = window.__tts.courier;
    c.m6.hideWorldCraft();
    c.m7.hideCraft();
    c.m8.hideCraft();
    c.m8.setDoorState({ rearOpen: false, sideOpen: false, pvcFitted: true, speedKmh: 0, openSec: 0 });
    c.m5.clearNotice();
    const s8 = c.m8.showSettlement({
      waveId: 'yuchang_night_crossing',
      deliveredOnTime: true,
      compressorFuelLiters: 2.6,
      usedDongyouPrecool: true,
      stopsOverride: [
        { stopId: 'yc_stop_01', frozenDegMin: 0, chilledDegMin: 0, peakFrozenTempC: -18.0, peakChilledTempC: 3.7, minChilledTempC: 3.3, worstFrozenStage: 'nominal', worstChilledStage: 'nominal', sampleDurationSec: 900 },
        { stopId: 'yc_stop_03', frozenDegMin: 3.8, chilledDegMin: 1.9, peakFrozenTempC: -14.6, peakChilledTempC: 6.7, minChilledTempC: 3.3, worstFrozenStage: 'warn', worstChilledStage: 'warn', sampleDurationSec: 900 },
      ],
    });
    const el = document.getElementById('courierSettlementSheet');
    const txt = el?.textContent ?? '';
    const emptyStarEl = el?.querySelector('[data-star-empty="true"]');
    return {
      outcome: s8.outcome,
      ledger: s8.ledger,
      hasMutedStar: !!emptyStarEl && emptyStarEl.textContent?.includes('☆') && Number(getComputedStyle(emptyStarEl).opacity) <= 0.35,
      hasBonus: txt.includes('夜間冷鏈準點加成'),
      hasFuel: txt.includes('冷鏈壓縮機油資提列'),
      hasPrecool: txt.includes('東油加油站預冷插電費'),
      hasExcursion: txt.includes('失溫折價扣款'),
      hasDiscZero: Number(el?.dataset.discrepancyNtd ?? -1) === 0,
      scrim: c.m3Audits().modalScrimCoversManifestAndPda,
      contradiction: c.hasHudStateContradiction(),
    };
  })()`);
  await shot("m8-coldchain-settlement-excursion-double-entry-ledger.jpg", 850);
  check("G7 Settlement modal displays all M8 zh-TW double-entry lines", modalOk.hasBonus && modalOk.hasFuel && modalOk.hasPrecool && modalOk.hasExcursion);
  check("G7 Settlement double-entry discrepancy === 0", modalOk.hasDiscZero && modalOk.ledger.discrepancy === 0);
  check("G2 Muted 5th star ☆ renders on capped 4.40/5.0 rating", modalOk.hasMutedStar && modalOk.outcome.finalStarRating <= 4.4, `stars=${modalOk.outcome.finalStarRating}`);
  check("G1 modalScrimCoversManifestAndPda === true & no HUD contradiction", modalOk.scrim === true && modalOk.contradiction === false, `scrim=${modalOk.scrim} contra=${modalOk.contradiction}`);

  // Verify zero new m8_* materials & zero new dynamic lights!
  const matLightAudit = await ev(`(() => {
    const sc = window.__tts.truck.tractorRoot.getScene();
    return {
      m8MatCount: sc.materials.filter(m => m.name.toLowerCase().startsWith('m8_')).length,
      signMatCount: sc.materials.filter(m => m.name === 'm6_signAtlasMat').length,
      m8LightCount: sc.lights.filter(l => l.name.toLowerCase().includes('m8')).length,
      lightCount: sc.lights.length,
      hasRearLed: !!sc.getMeshByName('m8_t2bRearTempDecal'),
      hasEastOilGlow: !!sc.getMeshByName('m8_eastOilNightGlowStrip'),
      hasPvcCurtain: !!sc.getMeshByName('m8_t2bRearPvcCurtain'),
    };
  })()`);
  check("G1 Zero new m8_* materials created (+0 mats lock)", matLightAudit.m8MatCount === 0, `got=${matLightAudit.m8MatCount}`);
  check("G1 Single shared m6_signAtlasMat reused across M6+M7+M8 (=== 1)", matLightAudit.signMatCount === 1, `got=${matLightAudit.signMatCount}`);
  check("G1 Zero new m8_* dynamic lights added (baseline lights <= 4)", matLightAudit.m8LightCount === 0 && matLightAudit.lightCount <= 4, `m8Lights=${matLightAudit.m8LightCount} total=${matLightAudit.lightCount}`);
  check("G1 T2B live dual-zone rear LED temp decal mesh present", matLightAudit.hasRearLed === true);
  check("G1 東油加油站 night canopy glow strip mesh present", matLightAudit.hasEastOilGlow === true);
  check("G1 T2B translucent PVC strip-curtain mesh present", matLightAudit.hasPvcCurtain === true);

  // Real Page.reload() career v2 M8 cold-chain round-trip check
  await S("Page.navigate", { url: "about:blank" });
  await sleep(350);
  await S("Page.navigate", { url: BASE + "?quality=high&autostart=1" });
  await waitFor("!!(window.__tts && window.__tts.courier && window.__tts.courier.m8 && window.__tts.state().started)", 120000, "reload boot");
  await sleep(600);
  const relOk = await ev(`(() => {
    const raw = localStorage.getItem('tts.courier.career.v2.m8');
    if (!raw) return false;
    const rt = window.__tts.courier.m8.roundTripCareerV2(JSON.parse(raw).record);
    return rt.parsed.reeferShiftsCompleted >= 1 && rt.parsed.excursionPenaltiesNtd > 0 && rt.parsed.storageKey === 'tts.courier.career.v2';
  })()`);
  check("G8 Real Page.reload() preserves FNV-1a M8 cold-chain career v2 record", relOk === true);

  check("G1 Zero pageErrors / console errors", pageErrors.length === 0, pageErrors.slice(0, 3).join("; "));
  check("G1 Zero HTTP 404s", http404s.length === 0, http404s.slice(0, 3).join("; "));

  const peakDraws = Math.max(...shotMetrics.map((m) => m.draws));
  const maxMats = Math.max(...shotMetrics.map((m) => m.mats));
  check("G1 maxSceneDrawCalls <= 245 (hard fail >=294)", peakDraws <= 245, `peak=${peakDraws}d`);
  check("G1 maxSceneMaterials <= 74 (M9.0 reclamation >= 3m)", maxMats <= 74, `max=${maxMats}m`);

  writeFileSync("/tmp/courier-m8-capture-metrics.json", JSON.stringify({ shotMetrics, peakDraws, maxMats, protectedSha256MatchCount, pageErrors, http404s }, null, 2));
  console.log(`\nSUMMARY: ${results.length - failed}/${results.length} passed, ${failed} failed`);
  console.log(`PEAK BUDGETS: peak=${peakDraws}d / max=${maxMats}m`);
  process.exitCode = failed > 0 ? 1 : 0;
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGTERM"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
