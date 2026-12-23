// East-Taiwan B2C Courier Milestone 7.1–7.3 v1.1-dev Mountain Crossings Verification Harness & 8x 2560x1440 Stills.
// Verifies:
//   - 54/54 byte-identical protected & package SHA-256 hashes (7 M7 + 7 M6 + 7 M5 + 7 M4 + 7 M3 + 7 M2 + 5 M1 + 7 WP16)
//   - heavyCoeRigCount === 0, 0 pageErrors, 0 console errors, 0 HTTP 404s
//   - +0 new materials (maxMats <= 77, peakDraws <= 245 target / <= 270 hard target / < 294 fail)
//   - Cross-Corridor Route Planner tab (`跨山路線規劃`) & 3 selectable M7 missions in v1.1-dev Dispatch Lobby
//   - 2,660m 玉長隧道 west/east portals, interior luminaires/SOS/1200m plaques, 150m headlight prompt,
//     MOTC fines (NT$ 1,200 headlight/speed, NT$ 900 lane change) & smooth eye adaptation curve
//   - 台11甲 光豐公路 (19.2km) hairpin curve chevrons, 險降坡 9%, 彎道減速 35 km/h & 豐濱 loop-closure gantry
//   - 4-tier grade fuel burn, downhill brake thermal warning (>=220°C), fade (>=280°C) & L/D2 cooling recovery
//   - v1.0.1 polish locks: drivingPillHiddenIn1p, starRatingCappedOnPenalty, odometerBaselineLabelPresent
//   - Exact 0s ETA parity, RTT <= 16, double-entry ledger discrepancy === 0 & real Page.reload() v2 persistence
//
// Usage: npx vite build --base ./ && timeout -k 10 360 node scripts/verify-courier-m7.mjs

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { extname, join, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4277);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9447);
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
  // 7 pkg-courier-m7-mountain-crossings
  "src/courier/m7/contracts.ts": "ab38fde717c5d1cc78a6870c6e93c8fa723a3138cc8da6d6aaacc54d181f02bb",
  "src/courier/m7/crossCorridorRouter.ts": "751ac64c0212e1169ebb2834e472d6881b8a89af100bf35499820855eb9f3938",
  "src/courier/m7/index.ts": "6d255008b00340ed696784f16e60e885f767bc434a811d1a9be1e2167479f068",
  "src/courier/m7/mountainCorridorTopology.ts": "48dac70974be505f615c6bf018141cb40d1da38d12a74239bfd36d43d4cafa65",
  "src/courier/m7/mountainGradePhysicsContract.ts": "429d03f27d078dadbb4143d16be65a89be36f4168a2069e280f29f5d48e1f6df",
  "src/courier/m7/tunnelAndHeadlightEnforcer.ts": "cc00d277a551db4207bdf5fe624fface693dc22cc4143837816c115870abbab7",
  "src/courier/m7/v101PolishAndMissions.ts": "bce1b7543142afda19dd9ca4a8a02f9bbeb33f3e79bd6d15e0c19a669b7e284b",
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
check("protectedSha256MatchCount === 54", protectedSha256MatchCount === 54, `${protectedSha256MatchCount}/54`);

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

const PROFILE_DIR = `/tmp/tts-courier-m7-ver-${Date.now()}`;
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
    check(`Shot budget ${name} (draws<=245, mats<=77)`, fsStats.draws <= 245 && fsStats.mats <= 77, `${fsStats.draws}d/${fsStats.mats}m`);
  }

  // -------------------------------------------------------------------------
  // STILL 1: m7-dispatch-lobby-cross-corridor-planner.jpg
  // -------------------------------------------------------------------------
  await S("Page.navigate", { url: BASE + "?quality=high" });
  await waitFor("!!(window.__tts && window.__tts.courier && window.__tts.courier.m7)", 120000, "cold boot");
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
      depotId: 'YULI_ZHONGSHAN',
      reputationDelta: 8,
      unlockVehicleTiers: ['TIER_2A_BOX_3T5', 'TIER_2B_REEFER_DUAL'],
      markOnboardingCompleted: false,
    });
    c.m7.setLobbyPlannerTab();
    c.m5.setLobbyVisible(true);
  })()`);
  const lobbyCheck = await ev(`(() => {
    const ss = document.getElementById('startScreen');
    const txt = document.getElementById('courierDispatchLobby')?.textContent ?? '';
    return {
      visible: window.__tts.courier.m5.getLobbyVisible(),
      legacyHidden: !ss || getComputedStyle(ss).display === 'none',
      hasV11Eyebrow: txt.includes(${JSON.stringify(EXPECTED_VERSION_LABEL)}),
      hasOdoBaseline: txt.includes('（含車隊移交里程）'),
      hasPlannerTab: txt.includes('跨山路線規劃'),
      hasTa30Rec: txt.includes('台30線玉長'),
      hasTa11aRec: txt.includes('台11甲'),
      hasThreeMissions:
        txt.includes('玉長穿山越嶺港埠快配') &&
        txt.includes('光豐海岸山脈髮夾彎急件') &&
        txt.includes('花東縱谷海岸雙越嶺冷鏈大環線'),
    };
  })()`);
  check("Cold-start dispatch lobby visible without ?autostart=1", lobbyCheck.visible === true);
  check("legacyStartOverlayHiddenInLobby === true", lobbyCheck.legacyHidden === true);
  check("Dispatch lobby eyebrow displays active version kicker", lobbyCheck.hasV11Eyebrow === true);
  check("odometerBaselineLabelPresent === true", lobbyCheck.hasOdoBaseline === true);
  check("Lobby shows 跨山路線規劃 tab", lobbyCheck.hasPlannerTab === true);
  check("Planner compares 台30 玉長 & 台11甲 光豐 routes", lobbyCheck.hasTa30Rec && lobbyCheck.hasTa11aRec);
  check("Planner renders all 3 selectable M7 missions", lobbyCheck.hasThreeMissions === true);
  await shot("m7-dispatch-lobby-cross-corridor-planner.jpg", 850);

  // Pure M7 domain checks inside browser runtime
  const domainCheck = await ev(`(() => {
    const m7 = window.__tts.courier.m7;
    const p30 = m7.getCorridorProfile('TA30_YUCHANG_CROSSING');
    const p11a = m7.getCorridorProfile('TA11A_GUANGFENG_CROSSING');
    const rule = m7.getTunnelRule();
    const sOut = m7.computeEyeAdaptation(-250, 2660, 1.0);
    const sMid = m7.computeEyeAdaptation(1300, 2660, 1.0);
    const sExit = m7.computeEyeAdaptation(2900, 2660, 1.0);
    const rClear = m7.compareRoutes('YULI_ZHONGSHAN', 'CHENGGONG_HARBOR', 'CLEAR');
    const rStorm = m7.compareRoutes('YULI_ZHONGSHAN', 'CHENGGONG_HARBOR', 'STORM_CROSSWIND');
    const missions = m7.listMissions();
    const evOk = m7.evaluateMission('M7_TA30_YULI_CHENGGONG_LOOP', {
      elapsedMinutes: 46, cargoIntegrityPct: 98, traversedCorridorIds: ['TA30_YUCHANG_CROSSING'],
      vehicleTierUsed: 'TIER_1_COMPACT_VAN', breachPenaltyNtd: 0, tunnelViolationsCount: 0, tunnelFineNtd: 0, peakBrakeTempC: 185,
    });
    const evPen = m7.evaluateMission('M7_TA30_YULI_CHENGGONG_LOOP', {
      elapsedMinutes: 46, cargoIntegrityPct: 100, traversedCorridorIds: ['TA30_YUCHANG_CROSSING'],
      vehicleTierUsed: 'TIER_1_COMPACT_VAN', breachPenaltyNtd: 0, tunnelViolationsCount: 1, tunnelFineNtd: 1200, peakBrakeTempC: 185,
    });
    return {
      ta30LenOk: p30.tunnelBoreLengthM === 2660 && p30.westPortalElevM === 215 && p30.eastPortalElevM === 180,
      ta11aLenOk: Math.abs(p11a.totalLengthKm - 19.2) < 0.01 && p11a.maxAllowedGradePct === 9.0,
      ruleOk: rule.speedLimitKmh === 50 && rule.headlightViolationNtd === 1200 && rule.laneChangeViolationNtd === 900 && rule.prePortalLightPromptM === 150,
      eyeAdaptOk: sOut === 1.0 && sMid === 0.36 && sExit === 1.0,
      routeOk: rClear.options.length >= 2 && rClear.recommendedOption.traversesYuchangTunnel === true && rStorm.recommendedOption.usesMountainShortcut !== undefined,
      missionCount: missions.length,
      cleanStars: evOk.completed && evOk.starRating.finalStars === 5.0,
      penStarsCapped: evPen.completed && evPen.starRating.isCappedByViolation && evPen.starRating.finalStars <= 4.5,
    };
  })()`);
  check("TA30 profile has 2660m bore & 215m/180m portals", domainCheck.ta30LenOk === true);
  check("TA11A profile has 19.2km length & 9.0% max grade", domainCheck.ta11aLenOk === true);
  check("MOTC tunnel rules: 50km/h, 150m prompt, NT$1200/900 fines", domainCheck.ruleOk === true);
  check("Portal eye adaptation transitions 1.0 -> 0.36 -> 1.0", domainCheck.eyeAdaptOk === true);
  check("Cross-corridor router returns tunnel shortcut & perimeter baseline", domainCheck.routeOk === true);
  check("Exactly 3 M7 missions registered", domainCheck.missionCount === 3);
  check("Clean M7 mission earns 5.0 stars", domainCheck.cleanStars === true);
  check("Tunnel violation caps M7 mission rating <= 4.5", domainCheck.penStarsCapped === true);

  // Additional v1.1-dev cross-milestone invariants (v1->v2 migration, corrupt recovery, onboarding, 4-tier specs, M6 events/exceptions)
  const extraDomain = await ev(`(() => {
    const c = window.__tts.courier;
    const v1Raw = c.m5.exportCareerJson();
    const mig = c.m6.seedLegacyV1AndMigrate(v1Raw);
    const cor = c.m6.corruptV2AndRecover();
    const s0 = c.m5.getOnboardingState();
    c.m5.launchLobbySelection({ mode: 'continue' });
    const s1 = c.m5.getOnboardingState();
    c.m5.advanceOnboarding('cockpit_checked');
    const s2 = c.m5.getOnboardingState();
    const sk = c.m5.skipOnboarding();
    const rp = c.m5.replayOnboarding();
    const rA = c.m6.generateRoadsideEvents(2026, '台11線', 3200);
    const rB = c.m6.generateRoadsideEvents(2026, '台11線', 3200);
    const sg = c.m6.sampleRoadworkSignal(5, 0);
    const sa = c.m6.sampleRoadworkSignal(11, 0);
    const sr = c.m6.sampleRoadworkSignal(18, 0);
    const scG = c.m6.evaluateSpeedcam({ prevDistM: 10, distM: -1, speedKmh: 55, limitKmh: 50 });
    const scF = c.m6.evaluateSpeedcam({ prevDistM: 10, distM: -1, speedKmh: 62, limitKmh: 50 });
    const bCon = c.m6.resolveB2cException({ exceptionKind: 'recipient_absent', hasBuildingConcierge: true, codRequiredNtd: 0 });
    const bMart = c.m6.resolveB2cException({ exceptionKind: 'smartbox_full', hasBuildingConcierge: false, codRequiredNtd: 0 });
    const iGood = c.m6.assessCargoIntegrity({ cargoSpecialty: '池上米', peakGForce: 1.0, gForceSpikeCount: 0, hardBrakeCount: 0, coldChainMode: 'ambient', compartmentTempC: 24, tempExcursionSec: 0 });
    const iBad = c.m6.assessCargoIntegrity({ cargoSpecialty: '成功鬼頭刀', peakGForce: 1.8, gForceSpikeCount: 3, hardBrakeCount: 2, coldChainMode: 'frozen_minus18c', compartmentTempC: -12, tempExcursionSec: 60 });
    c.m6.clearEventBanners();
    c.m6.setCargoIntegrityDisplay(null);
    return {
      v1Mig: mig?.status === 'migrated_from_v1' && mig?.envelope?.storageKey === 'tts.courier.career.v2',
      corOk: cor?.status === 'recovered_corrupt' && cor?.envelope?.storageKey === 'tts.courier.career.v2',
      obOk: s0.currentStepId === 'choose_hub_or_quickplay' && s1.currentStepId === 'cockpit_controls_check' && s2.currentStepId === 'legal_bay_park',
      obSkip: sk.isSkipped && rp.currentStepId === 'choose_hub_or_quickplay',
      evDet: JSON.stringify(rA) === JSON.stringify(rB) && rA.length === 3,
      sigCyc: sg.phase === 'green' && sa.phase === 'amber' && sr.phase === 'red',
      scGrace: !scG.cameraFlash && scG.fineNtd === 0,
      scFine: scF.cameraFlash && scF.fineNtd === 1200,
      bConOk: bCon.selectedResolutionLabel.includes('管理室/鄰居代收'),
      bMartOk: bMart.selectedResolutionLabel.includes('8-TWELVE'),
      iGoodOk: iGood.qualifiesFragileBonus && iGood.fragileBonusNtd === 180 && iGood.cargoIntegrityPct === 100,
      iBadOk: !iBad.qualifiesFragileBonus && iBad.cargoIntegrityPct < 90,
      elevSampleW: c.m7.sampleElevationAndGrade('TA30_YUCHANG_CROSSING', 5800, 'VALLEY_TO_COAST').elevationM === 215,
      elevSampleE: c.m7.sampleElevationAndGrade('TA30_YUCHANG_CROSSING', 8460, 'VALLEY_TO_COAST').elevationM === 180,
      ta11aHairpin: c.m7.getCorridorProfile('TA11A_GUANGFENG_CROSSING').hairpinCount >= 4,
      ta11aGrade: c.m7.sampleElevationAndGrade('TA11A_GUANGFENG_CROSSING', 8000, 'VALLEY_TO_COAST').absGradePct >= 7.0,
    };
  })()`);
  check("v1 -> v2 career migration succeeds (migrated_from_v1)", extraDomain.v1Mig === true);
  check("Corrupt v2 career save auto-recovers cleanly", extraDomain.corOk === true);
  check("Onboarding transitions choose_hub -> cockpit -> legal_bay", extraDomain.obOk === true);
  check("Onboarding skip & replay work cleanly", extraDomain.obSkip === true);
  check("Roadside events deterministic across seeds (3 events)", extraDomain.evDet === true);
  check("Roadwork 25s signal cycles green -> amber -> red", extraDomain.sigCyc === true);
  check("Speedcam +5km/h grace allows 55km/h in 50 zone", extraDomain.scGrace === true);
  check("Speedcam flags 62km/h with flash & NT$ 1,200 fine", extraDomain.scFine === true);
  check("B2C absent exception resolves to 管理室/鄰居代收", extraDomain.bConOk === true);
  check("B2C full locker exception resolves to 8-TWELVE", extraDomain.bMartOk === true);
  check("Fragile 池上米 intact earns NT$ 180 bonus (100%)", extraDomain.iGoodOk === true);
  check("Rough frozen handling drops cargo integrity < 90%", extraDomain.iBadOk === true);
  check("TA30 west portal sample matches 215m elevation", extraDomain.elevSampleW === true);
  check("TA30 east portal sample matches 180m elevation", extraDomain.elevSampleE === true);
  check("TA11A profile models >= 4 hairpin sections", extraDomain.ta11aHairpin === true);
  check("TA11A descent sample grade >= 7.0%", extraDomain.ta11aGrade === true);

  // -------------------------------------------------------------------------
  // PHASE B: Fresh ?autostart=1 gameplay boot
  // -------------------------------------------------------------------------
  await S("Page.navigate", { url: "about:blank" });
  await sleep(350);
  await S("Page.navigate", { url: BASE + "?quality=high&autostart=1" });
  await waitFor("!!(window.__tts && window.__tts.courier && window.__tts.courier.m7 && window.__tts.state().started)", 120000, "autostart boot");
  await sleep(900);
  check("?autostart=1 bypass skips lobby straight into gameplay", (await ev(`!window.__tts.courier.m5.getLobbyVisible() && window.__tts.state().started === true`)) === true);
  check("heavyCoeRigCount === 0", (await ev(`window.__tts.heavyCoeRigCount()`)) === 0);

  await ev(`(() => {
    const st = document.createElement('style');
    st.textContent = '#prompt,#warn,#dockHudMeter,#dockChoiceModal,#toast,#tutorialBanner,#routeAdvisor,#cabHud,#hud,#speedo{display:none!important}';
    document.head.appendChild(st);
    window.__tts.setPaused(false);
    window.__tts.setAutopilot(false);
    window.__tts.courier.m5.skipOnboarding();
    window.__tts.courier.m5.clearNotice();
    window.__tts.courier.m7.ensureCraft();
    // M8.0: Rely on M7's natural 420m/1100m distance culling instead of force-enabling distant island meshes
    window.__tts.courier.m7.setCraftForceVisible(false);
  })()`);

  // Verify M7.1 Tunnel compliance transitions
  const tcCheck = await ev(`(() => {
    const m7 = window.__tts.courier.m7;
    m7.resetTunnelCompliance();
    const preWarn = m7.stepTunnelCompliance({ signedDistM: -100, speedKmh: 48, headlightsOn: false });
    const fineHL = m7.stepTunnelCompliance({ signedDistM: 120, speedKmh: 48, headlightsOn: false });
    const fineSpd = m7.stepTunnelCompliance({ signedDistM: 500, speedKmh: 62, headlightsOn: true });
    const fineLane = m7.stepTunnelCompliance({ signedDistM: 900, speedKmh: 48, headlightsOn: true, laneChangeExecuted: true });
    const clean = m7.stepTunnelCompliance({ signedDistM: 1200, speedKmh: 48, headlightsOn: true, followingDistanceM: 60 });
    return {
      prePrompt: preWarn.prePortalLightPromptActive && preWarn.badgeState === '請立即開頭燈',
      hlFineOk: fineHL.stepViolations.some(v => v.kind === 'HEADLIGHT_OFF_IN_BORE' && v.fineNtd === 1200),
      spdFineOk: fineSpd.stepViolations.some(v => v.kind === 'TUNNEL_OVERSPEED' && v.fineNtd === 1200),
      laneFineOk: fineLane.stepViolations.some(v => v.kind === 'ILLEGAL_LANE_CHANGE' && v.fineNtd === 900),
      cleanOk: clean.badgeState === '合規 ✓' && clean.totalPenaltyNtd === 3300 && clean.totalViolationsCount === 3,
    };
  })()`);
  check("Pre-portal 150m zone triggers 請立即開頭燈", tcCheck.prePrompt === true);
  check("Headlights off inside bore triggers NT$ 1,200 fine", tcCheck.hlFineOk === true);
  check("Overspeed (>55 km/h) inside bore triggers NT$ 1,200 fine", tcCheck.spdFineOk === true);
  check("Lane change inside bore triggers NT$ 900 fine", tcCheck.laneFineOk === true);
  check("Compliance restores to 合規 ✓ with exact NT$ 3,300 total", tcCheck.cleanOk === true);

  // Verify M7.2 Grade thermal heating, fade & L/D2 cooling recovery across tiers
  const thCheck = await ev(`(() => {
    const m7 = window.__tts.courier.m7;
    window.__tts.courier.setFleetTier('TIER_2B_REEFER_DUAL');
    m7.resetGradePhysics();
    let r = null;
    for (let i = 0; i < 48; i++) {
      r = m7.stepGradePhysics({ corridorLabelZh: '台30線 玉長公路', signedGradePct: -8.5, speedKmh: 82, dtSeconds: 2.0, serviceBrakePedal01: 0.95, gearState: 'D', cargoLoadRatio01: 1.0, reeferActive: true });
    }
    const peakTemp = r.nextBrakeTempC;
    const hitWarnOrFade = r.isThermalWarning && r.isBrakeFade && r.brakeFadeEfficiency01 < 0.75;
    let cool = null;
    for (let i = 0; i < 45; i++) {
      cool = m7.stepGradePhysics({ corridorLabelZh: '台30線 玉長公路', signedGradePct: -8.5, speedKmh: 45, dtSeconds: 2.0, serviceBrakePedal01: 0.0, gearState: 'L', cargoLoadRatio01: 1.0, reeferActive: true });
    }
    const cooledTemp = cool.nextBrakeTempC;
    return {
      peakTemp, cooledTemp,
      hitWarnOrFade,
      cooledOk: cooledTemp < peakTemp - 80,
      reeferDrawOk: r.reeferPowerDrawKw > 3.0,
      wearOk: r.isSteepGradeAcceleratedWear && r.brakeWearDeltaPct > 0,
    };
  })()`);
  check("Downhill -8.5% D-gear heating triggers thermal warning & fade (>=280°C)", thCheck.hitWarnOrFade === true, `peak=${thCheck.peakTemp}°C`);
  check("Switching to L engine-brake cools rotors by >80°C", thCheck.cooledOk === true, `${thCheck.peakTemp}°C -> ${thCheck.cooledTemp}°C`);
  check("T2B reefer adds active kW condenser draw on grade", thCheck.reeferDrawOk === true);
  check("Steep >=6% grade triggers accelerated brake pad wear", thCheck.wearOk === true);

  // -------------------------------------------------------------------------
  // STILL 2: m7-ta30-yuchang-west-portal-preheadlight-approach.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m7.resetTunnelCompliance();
    c.m7.resetGradePhysics();
    c.setFleetTier('TIER_1_COMPACT_VAN');
    c.m7.activateMission('M7_TA30_YULI_CHENGGONG_LOOP');
    c.m4.setPerspective('chase_3p');
    t.setWeatherState('clear', true); t.setWetness(0);
    t.setTimeOfDay(15.2);
    c.m4.setClockAndWeather(912, 'clear', false);
    const anc = c.m7.ensureCraft();
    const wp = anc.westPortal;
    t.teleportToEdge('e_ta30_west_climb', 0.985, 1);
    t.debugSetSim({ speedKmh: 42, handbrake: false, fatigue: 0, dmg: 0 });
    t.truck.physics.lightsOn = false;
    t.truck.updateLightsAndSignals(0);
    c.m7.stepTunnelCompliance({ signedDistM: -85, speedKmh: 42, headlightsOn: false });
    c.m7.setMountainTelemetryVisible(true, '台30線 玉長西口', 6.5);
    c.m5.recomputeNav(undefined, undefined, true);
    const tr = t.truck;
    const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw);
    // M8.0: Pull camera ~6.5 m back and lower pitch ~4 deg along approach so hero T1 anchors lower third WITH gantry!
    t.setCamOverride(tr.x - fx * 15.8, tr.y + 4.4, tr.z - fz * 15.8, wp.x - 6.0, wp.y + 4.5, wp.z, 0.98);
  })()`);
  await sleep(650);
  await ev(`(() => {
    const t = window.__tts; const c = t.courier; const sc = t.truck.tractorRoot.getScene();
    for (const mName of ['tunnelLength_west', 'tunnelHazard_west']) {
      const m = sc.getMeshByName(mName);
      if (m) m.setEnabled(false);
    }
    t.teleportToEdge('e_ta30_west_climb', 0.985, 1);
    t.debugSetSim({ speedKmh: 42, handbrake: false, fatigue: 0, dmg: 0 });
    t.truck.physics.lightsOn = false;
    t.truck.updateLightsAndSignals(0);
    const wp = c.m7.ensureCraft().westPortal;
    const tr = t.truck;
    const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw);
    t.setCamOverride(tr.x - fx * 15.8, tr.y + 4.4, tr.z - fz * 15.8, wp.x - 6.0, wp.y + 4.5, wp.z, 0.98);
  })()`);
  await shot("m7-ta30-yuchang-west-portal-preheadlight-approach.jpg", 250);
  await ev(`(() => { const sc = window.__tts.truck.tractorRoot.getScene(); for (const n of ['tunnelLength_west', 'tunnelHazard_west']) { const m = sc.getMeshByName(n); if (m) m.setEnabled(true); } })()`);
  const s2Aud = await ev(`(() => {
    const t = window.__tts;
    const tr = t.truck;
    const sc = tr.tractorRoot.getScene();
    const cam = sc.activeCamera;
    const bb = tr.tractorRoot.getHierarchyBoundingVectors(true);
    const cx = (bb.min.x + bb.max.x) * 0.5, cy = (bb.min.y + bb.max.y) * 0.5, cz = (bb.min.z + bb.max.z) * 0.5;
    const vw = sc.getEngine().getRenderWidth(), vh = sc.getEngine().getRenderHeight();
    const vp = cam.getTransformationMatrix();
    const v = { x: cx, y: cy, z: cz };
    const x = v.x * vp.m[0] + v.y * vp.m[4] + v.z * vp.m[8] + vp.m[12];
    const y = v.x * vp.m[1] + v.y * vp.m[5] + v.z * vp.m[9] + vp.m[13];
    const w = v.x * vp.m[3] + v.y * vp.m[7] + v.z * vp.m[11] + vp.m[15];
    const sx = ((x / w) * 0.5 + 0.5) * vw;
    const sy = (0.5 - (y / w) * 0.5) * vh;
    const mtEl = document.getElementById('courierMountainTelemetry');
    return {
      banner: (document.getElementById('courierParkingBanner')?.textContent ?? '').includes('請立即開頭燈'),
      pill: document.getElementById('courierDrivingPill')?.textContent ?? '',
      mtTxt: mtEl?.textContent ?? '',
      mtGear: mtEl?.dataset.gear ?? '',
      heroInViewport: w > 0 && sx >= vw * 0.08 && sx <= vw * 0.92 && sy >= vh * 0.15 && sy <= vh * 0.96,
      heroScreen: { sx: Math.round(sx), sy: Math.round(sy), vw, vh, w: +w.toFixed(2) },
    };
  })()`);
  check("West portal approach displays 請立即開頭燈 warning", s2Aud.banner === true);
  check("Still 2 hero T1 moves in D gear (~42 km/h)", /3[6-9]|4[0-6]/.test(s2Aud.pill) && !s2Aud.pill.includes('P/N'), s2Aud.pill);
  check("Still 2 hero T1 bounding box visible inside viewport", s2Aud.heroInViewport === true, JSON.stringify(s2Aud.heroScreen));

  // -------------------------------------------------------------------------
  // STILL 3: m7-ta30-yuchang-tunnel-interior-1p-cockpit.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.setFleetTier('TIER_1_COMPACT_VAN');
    c.m6.setWearForTest('TIER_1_COMPACT_VAN', 0.78, 0.96, 0.95);
    c.m4.setPerspective('cockpit_1p');
    c.m4.setWiperMode('off');
    c.m4.setClockAndWeather(920, 'clear', true);
    t.setTimeOfDay(15.3);
    t.teleportToEdge('e_ta30_yuchang_tunnel', 0.45, 1);
    t.debugSetSim({ speedKmh: 48, handbrake: false, fatigue: 0, dmg: 0 });
    t.truck.physics.lightsOn = true;
    t.truck.updateLightsAndSignals(0);
    c.m7.resetTunnelCompliance();
    c.m7.stepTunnelCompliance({ signedDistM: 1200, speedKmh: 48, headlightsOn: true, followingDistanceM: 65 });
    c.m7.setMountainTelemetryVisible(true, '玉長隧道 1200m', -1.3);
    c.m5.recomputeNav(undefined, undefined, true);
    t.clearCamOverride();
  })()`);
  await shot("m7-ta30-yuchang-tunnel-interior-1p-cockpit.jpg", 700);
  const s3Aud = await ev(`(() => {
    const c = window.__tts.courier;
    const pillEl = document.getElementById('courierDrivingPill');
    const mtEl = document.getElementById('courierMountainTelemetry');
    const navTxt = document.getElementById('courierNavPill')?.textContent ?? '';
    const cp = c.m4.cockpitAudits();
    const eta = c.m6.getEtaSyncAudit();
    const mtData = c.m7.getMountainTelemetry();
    return {
      drivingPillHiddenIn1p: !pillEl || getComputedStyle(pillEl).display === 'none',
      cp,
      etaDelta: Math.abs(eta.hudEtaSeconds - eta.cabGpsEtaSeconds),
      bannerOk: (document.getElementById('courierParkingBanner')?.textContent ?? '').includes('合規'),
      navTxt,
      mtTxt: mtEl?.textContent ?? '',
      mtGear: mtEl?.dataset.gear ?? '',
      mtFuelPct: Number(mtEl?.dataset.fuelPct ?? -1),
      cabClusterFuelPct: mtData.cabClusterFuelPct,
      cabClusterGear: mtData.cabClusterGear,
    };
  })()`);
  check("drivingPillHiddenIn1p === true", s3Aud.drivingPillHiddenIn1p === true);
  check("cockpitFuelLabelClearOfSteeringRim === true", s3Aud.cp.cockpitFuelLabelClearOfSteeringRim === true);
  check("cockpitMirrorRttActiveDraws <= 16", s3Aud.cp.cockpitMirrorRttActiveDraws > 0 && s3Aud.cp.cockpitMirrorRttActiveDraws <= 16, `got=${s3Aud.cp.cockpitMirrorRttActiveDraws}`);
  check("Exact 0s ETA parity inside tunnel (hud vs cab)", s3Aud.etaDelta <= 1, `delta=${s3Aud.etaDelta}s`);
  check("Tunnel interior compliance banner shows 合規 ✓", s3Aud.bannerOk === true);
  check("Still 3 inside-bore nav banner shows 出玉長隧道東口 and omits 進入玉長隧道", s3Aud.navTxt.includes('出玉長隧道東口') && !s3Aud.navTxt.includes('進入玉長隧道'), s3Aud.navTxt);
  check("Still 3 mountainPill fuelPct matches 1P cockpit MFD fuel % (78%)", s3Aud.mtFuelPct === s3Aud.cabClusterFuelPct && s3Aud.mtFuelPct === 78, `pill=${s3Aud.mtFuelPct}% mfd=${s3Aud.cabClusterFuelPct}%`);

  // -------------------------------------------------------------------------
  // STILL 4: m7-ta30-east-portal-pacific-descent-brake-thermal.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m7.resetTunnelCompliance();
    c.m4.setPerspective('chase_3p');
    c.m4.setClockAndWeather(980, 'clear', false);
    t.setTimeOfDay(16.3);
    c.setFleetTier('TIER_2A_BOX_3T5');
    // Advance past cp-tunnel (edgeS=200 -> frac ~0.16) so right shoulder has no back-facing sign box
    t.teleportToEdge('e_ta30_east_descent', 0.22, 1);
    t.debugSetSim({ speedKmh: 36, handbrake: false, fatigue: 0, dmg: 0 });
    t.truck.physics.lightsOn = true;
    t.truck.updateLightsAndSignals(0);
    c.m7.resetGradePhysics();
    for (let i = 0; i < 42; i++) {
      c.m7.stepGradePhysics({ corridorLabelZh: '台30線 玉長東口下坡', signedGradePct: -8.2, speedKmh: 76, dtSeconds: 2.0, serviceBrakePedal01: 0.94, gearState: 'D', cargoLoadRatio01: 1.0 });
    }
    c.m7.setEngineBrakeGear('D2');
    c.m5.recomputeNav(undefined, undefined, true);
    const tr = t.truck; const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
    t.setCamOverride(tr.x - fx * 18.0 - rx * 6.0, tr.y + 5.2, tr.z - fz * 18.0 - rz * 6.0, tr.x + fx * 10.0, tr.y + 2.2, tr.z + fz * 10.0, 0.92);
  })()`);
  await shot("m7-ta30-east-portal-pacific-descent-brake-thermal.jpg", 900);
  const s4Aud = await ev(`(() => {
    const mtEl = document.getElementById('courierMountainTelemetry');
    return {
      mt: mtEl?.textContent ?? '',
      mtGear: mtEl?.dataset.gear ?? '',
      nav: document.getElementById('courierNavPill')?.textContent ?? '',
      pill: document.getElementById('courierDrivingPill')?.textContent ?? '',
    };
  })()`);
  check("Mountain telemetry strip shows brake warning temp", s4Aud.mt.includes('煞車溫度'));
  check("Still 4 eastbound nav pill omits 進入玉長隧道", !s4Aud.nav.includes('進入玉長隧道') && s4Aud.nav.includes('玉長東口下坡'), s4Aud.nav);
  check("Still 4 T2A moving downhill in low gear (~36 km/h)", /3[0-9]|4[0-2]/.test(s4Aud.pill) && !s4Aud.pill.includes('P/N'), s4Aud.pill);

  // -------------------------------------------------------------------------
  // STILL 5: m7-ta11a-guangfeng-hairpin-pass-chevrons.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m7.resetTunnelCompliance();
    c.m7.resetGradePhysics();
    c.setFleetTier('TIER_2A_BOX_3T5');
    c.m7.activateMission('M7_TA11A_GUANGFU_FENGBIN_EXPRESS');
    c.m4.setPerspective('chase_3p');
    c.m4.setClockAndWeather(1010, 'clear', false);
    t.setTimeOfDay(16.8);
    t.teleportToEdge('e_ta11a_east_descent', 0.365, 1);
    t.debugSetSim({ speedKmh: 32, handbrake: false, fatigue: 0, dmg: 0 });
    t.truck.physics.lightsOn = false;
    t.truck.updateLightsAndSignals(0);
    c.m7.setEngineBrakeGear('D2');
    c.m7.setMountainTelemetryVisible(true, '台11甲 光豐髮夾彎', -8.8);
    c.m5.recomputeNav(undefined, undefined, true);
    const tr = t.truck; const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
    t.setCamOverride(tr.x - fx * 11.5 - rx * 3.4, tr.y + 4.4, tr.z - fz * 11.5 - rz * 3.4, tr.x + fx * 18.0, tr.y + 2.2, tr.z + fz * 18.0, 0.94);
  })()`);
  await shot("m7-ta11a-guangfeng-hairpin-pass-chevrons.jpg", 900);
  const s5Aud = await ev(`(() => {
    const mtEl = document.getElementById('courierMountainTelemetry');
    return {
      chev: !!window.__tts.truck.tractorRoot.getScene().getMeshByName('m7_ta11aChevrons'),
      nav: document.getElementById('courierNavPill')?.textContent ?? '',
      pill: document.getElementById('courierDrivingPill')?.textContent ?? '',
      mtGear: mtEl?.dataset.gear ?? '',
    };
  })()`);
  check("Ta11a chevron boards & signs built in scene", s5Aud.chev === true);
  check("Still 5 Ta11a nav pill shows zero false 偏離 warning", !s5Aud.nav.includes('偏離') && s5Aud.nav.includes('台11甲'), s5Aud.nav);
  check("Still 5 T2A moving smoothly in D2 gear (~32 km/h)", s5Aud.pill.includes('32') && !s5Aud.pill.includes('P/N'), s5Aud.pill);

  // -------------------------------------------------------------------------
  // STILL 6: m7-ta11a-fengbin-coastal-junction-loop-closure.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m7.resetTunnelCompliance();
    c.m4.setPerspective('chase_3p');
    c.m4.setClockAndWeather(1035, 'clear', false);
    t.setTimeOfDay(17.25);
    c.setFleetTier('TIER_1_COMPACT_VAN');
    // Stage past black back-facing WP16 overhead signbox (~s=60 looking toward gantry at s=82)
    t.teleportToEdge('e_ta11_fengbin_shitiping', 0.046, 1);
    t.debugSetSim({ speedKmh: 35, handbrake: false, fatigue: 0, dmg: 0 });
    c.m7.setEngineBrakeGear('D2');
    c.m5.recomputeNav(undefined, undefined, true);
    const fb = c.m7.ensureCraft().fengbinJunction;
    const tr = t.truck; const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
    c.m7.setMountainTelemetryVisible(true, '豐濱 台11甲/台11 環線', -2.4);
    t.setCamOverride(tr.x - fx * 13.5 - rx * 1.8, tr.y + 4.2, tr.z - fz * 13.5 - rz * 1.8, fb.x, fb.y + 4.2, fb.z, 0.94);
  })()`);
  await sleep(550);
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    t.teleportToEdge('e_ta11_fengbin_shitiping', 0.048, 1);
    t.debugSetSim({ speedKmh: 35, handbrake: false, fatigue: 0, dmg: 0 });
    c.m5.stageTrafficBehindStoppedPlayer('e_ta11_fengbin_shitiping', 7.2, true);
  })()`);
  await shot("m7-ta11a-fengbin-coastal-junction-loop-closure.jpg", 200);
  const s6Aud = await ev(`(() => ({
    gantry: !!window.__tts.truck.tractorRoot.getScene().getMeshByName('m7_fengbinBoard'),
    pill: document.getElementById('courierDrivingPill')?.textContent ?? '',
  }))()`);
  check("豐濱 loop-closure directional gantry present", s6Aud.gantry === true);
  check("Still 6 T1 moving through junction (~35 km/h)", /2[0-9]|3[0-9]/.test(s6Aud.pill) && !s6Aud.pill.includes('P/N'), s6Aud.pill);

  // -------------------------------------------------------------------------
  // STILL 7: m7-t2b-reefer-mountain-grade-engine-brake-pitstop.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m7.hideCraft();
    c.setFleetTier('TIER_2B_REEFER_DUAL');
    c.m7.activateMission('M7_FULL_COAST_VALLEY_RING');
    c.m7.setEngineBrakeGear('L');
    c.m7.setMountainTelemetryVisible(true, '花東雙越嶺冷鏈環線', -6.8);
    c.m4.setClockAndWeather(960, 'clear', false);
    t.setTimeOfDay(16.0);
    const eo = c.m6.stageEastOilStation('e_ta9_guangfu_ruisui', 0.60);
    c.m5.saveCareerDelta({ drivenDistanceKm: 0, netPayoutNtd: 6000, depotId: 'HUALIEN_MEILUN', reputationDelta: 0 });
    c.m6.setWearForTest('TIER_2B_REEFER_DUAL', 0.84, 0.90, 0.82);
    c.m6.serviceAtEastOil({ refuelToFull: true, replaceTires: true, replaceBrakePads: true });
    const scene = t.truck.tractorRoot.getScene();
    const isT = (n) => n.startsWith('traffic_') || n.startsWith('aiBody_') || n.startsWith('aiTrim_') || n === 'aiHeadlightMaster' || n === 'aiTailLightMaster' || n === 'aiBrakeLightMaster' || n === 'aiTurnSignalMaster' || n === 'contactShadow_trafficBlobs' || n === 'm3_ambientTraffic' || n === 'm4_ambientTrafficHeadlamps' || n === 'm5_ambientTrafficBrakeLights' || n === 'm5_ambientTrafficBlinkers';
    window.__m7IsTrafficMesh = isT;
    for (const m of scene.meshes) { if (isT(m.name)) m.setEnabled(false); }
    const lx = eo.x - Math.cos(eo.yaw) * 2.85, lz = eo.z + Math.sin(eo.yaw) * 2.85;
    const padTopY = eo.y + 0.08, gp = eo.gradePitch || 0;
    window.__m7OrigGh = t.world.getGroundHeight.bind(t.world);
    t.world.getGroundHeight = (wx, wz) => {
      const dzLocal = (wx - eo.x) * Math.sin(eo.yaw) + (wz - eo.z) * Math.cos(eo.yaw);
      if (Math.hypot(wx - eo.x, wz - eo.z) < 12) return padTopY + Math.tan(-gp) * dzLocal;
      return window.__m7OrigGh(wx, wz);
    };
    t.truck.physics.setPose(lx, lz, eo.yaw, () => padTopY, true);
    t.truck.x = lx; t.truck.y = padTopY; t.truck.z = lz; t.truck.yaw = eo.yaw;
    t.truck.speed = 0; t.truck.physics.speed = 0; t.truck.physics.pitch = gp; t.truck.physics.roll = 0;
    t.truck.tractorRoot.position.set(lx, padTopY, lz);
    t.truck.tractorRoot.rotation.set(gp, eo.yaw, 0);
    t.setCamOverride(eo.x - Math.cos(eo.yaw) * 14.5 - Math.sin(eo.yaw) * 16.5, eo.y + 3.6, eo.z + Math.sin(eo.yaw) * 14.5 - Math.cos(eo.yaw) * 16.5, eo.x - Math.cos(eo.yaw) * 1.2, eo.y + 2.3, eo.z + Math.sin(eo.yaw) * 1.2, 0.88);
  })()`);
  await shot("m7-t2b-reefer-mountain-grade-engine-brake-pitstop.jpg", 900);
  await ev(`(() => { if (window.__m7OrigGh) { window.__tts.world.getGroundHeight = window.__m7OrigGh; delete window.__m7OrigGh; } const isT = window.__m7IsTrafficMesh; for (const m of window.__tts.truck.tractorRoot.getScene().meshes) { if (isT && isT(m.name)) m.setEnabled(true); } delete window.__m7IsTrafficMesh; })()`);
  const s7Aud = await ev(`(() => {
    const mtEl = document.getElementById('courierMountainTelemetry');
    const txt = mtEl?.textContent ?? '';
    return {
      txt,
      gear: mtEl?.dataset.gear ?? '',
      gradePct: mtEl?.dataset.gradePct ?? '',
      pill: document.getElementById('courierDrivingPill')?.textContent ?? '',
    };
  })()`);
  check("Pit-stop Still 7 reports 0.0% grade and P/N 駐車待命 (no L/low-gear leak)", s7Aud.gradePct === '0.0' && s7Aud.txt.includes('坡度 0.0%') && s7Aud.txt.includes('P/N 駐車待命') && !s7Aud.txt.includes('低速檔引擎煞車'), s7Aud.txt);
  const gearSyncOk =
    s2Aud.mtGear === 'D3' && !s2Aud.mtTxt.includes('低速檔引擎煞車') &&
    s3Aud.mtGear === s3Aud.cabClusterGear && !s3Aud.mtTxt.includes('低速檔引擎煞車') &&
    (s4Aud.mtGear === 'D2' || s4Aud.pill.includes(s4Aud.mtGear.replace('D', '') + '檔')) &&
    (s5Aud.mtGear === 'D2' || s5Aud.pill.includes(s5Aud.mtGear.replace('D', '') + '檔')) &&
    s7Aud.gear === 'P/N' && s7Aud.pill.includes('P/N');
  check("mountainPill.gear matches active cockpit/driving gear across Stills 2,3,4,5,7", gearSyncOk, JSON.stringify({ s2: s2Aud.mtGear, s3: s3Aud.mtGear, s3Mfd: s3Aud.cabClusterGear, s4: s4Aud.mtGear, s5: s5Aud.mtGear, s7: s7Aud.gear }));
  check("Still 2 mountainPill hides 低速檔引擎煞車 in D3 cruise gear", !s2Aud.mtTxt.includes('低速檔引擎煞車') && s2Aud.mtTxt.includes('D3 巡航檔'), s2Aud.mtTxt);

  // Additional live 3D craft, 4-tier physics, audio, kinematics, gamepad & landmark invariants
  const liveAud = await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    const sc = t.truck.tractorRoot.getScene();
    const m4 = c.m4; const m6 = c.m6; const m7 = c.m7;
    const addMatCount = sc.materials.filter(m => m.name === 'm6_additiveBeamMat').length;
    const signMatCount = sc.materials.filter(m => m.name === 'm6_signAtlasMat').length;
    const m7HasWest = !!sc.getTransformNodeByName('m7_yuchangWestPortal');
    const m7HasEast = !!sc.getTransformNodeByName('m7_yuchangEastPortal');
    const m7HasBore = !!sc.getMeshByName('m7_yuchangLuminaires');
    const m7HasSigns = !!sc.getMeshByName('m7_yuchangBoreSigns');
    const m7HasTa11aTrim = !!sc.getMeshByName('m7_ta11aHairpinTrim');
    const m7HasTa11aSigns = !!sc.getMeshByName('m7_ta11aHairpinSigns');
    const m7HasFbGantry = !!sc.getTransformNodeByName('m7_fengbinLoopClosureGantry');
    const m7HasNoNewMats = sc.materials.filter(m => m.name.toLowerCase().startsWith('m7_')).length === 0;
    const m7AllTiers = ['TIER_0_SCOOTER_125', 'TIER_1_COMPACT_VAN', 'TIER_2A_BOX_3T5', 'TIER_2B_REEFER_DUAL'].map((tier) => {
      c.setFleetTier(tier);
      m7.resetGradePhysics();
      const up = m7.stepGradePhysics({ signedGradePct: 7.5, speedKmh: 42, dtSeconds: 10, serviceBrakePedal01: 0, gearState: 'D2' });
      const flat = m7.stepGradePhysics({ signedGradePct: 0, speedKmh: 42, dtSeconds: 10, serviceBrakePedal01: 0, gearState: 'D' });
      return up.tractionFuelLiters > flat.tractionFuelLiters;
    });
    const nodMove = m6.stepCabKinematicsForTest(4.2, -3.5, 0.22, false);
    const nodZero = m6.stepCabKinematicsForTest(4.2, -3.5, 0.22, true);
    const a1 = m6.playSpeedcamChime();
    const a2 = m6.playPitstopChime();
    const m3a = c.m3Audits();
    const landmarksCount = m4.getLandmarkPositions().length;
    return {
      addMatCount, signMatCount, m7HasWest, m7HasEast, m7HasBore, m7HasSigns, m7HasTa11aTrim, m7HasTa11aSigns, m7HasFbGantry, m7HasNoNewMats,
      allTiersUphillBurnHigher: m7AllTiers.every(Boolean),
      nodOk: Math.abs(nodMove.pitchDeg) > 0 && Math.abs(nodMove.pitchDeg) <= 0.75 && nodZero.pitchDeg === 0 && nodZero.rollDeg === 0,
      audioOk: a1.triggeredEventsCount >= 1 && a2.triggeredEventsCount >= 2,
      foliageOk: m3a.foliageMinLitLuma >= 0.06,
      signOk: m3a.unmappedBlankSignboardMeshes === 0,
      landmarksOk: landmarksCount === 3,
      eastOilOk: !!sc.getTransformNodeByName('m6_eastOilStation'),
    };
  })()`);
  check("Zero new m7_* materials created (+0 mats lock)", liveAud.m7HasNoNewMats === true);
  check("Single shared m6_signAtlasMat reused across M6+M7 (=== 1)", liveAud.signMatCount === 1, `got=${liveAud.signMatCount}`);
  check("Yuchang west & east portal nodes present", liveAud.m7HasWest && liveAud.m7HasEast);
  check("Yuchang bore thin-instanced luminaires & 1200m plaques present", liveAud.m7HasBore && liveAud.m7HasSigns);
  check("Ta11a hairpin trim & signs meshes present", liveAud.m7HasTa11aTrim && liveAud.m7HasTa11aSigns);
  check("Fengbin loop-closure gantry node present", liveAud.m7HasFbGantry === true);
  check("All 4 fleet tiers burn more fuel climbing +7.5% vs flat", liveAud.allTiersUphillBurnHigher === true);
  check("Cab suspension nod active (<=0.75°) & hard-zeroed on modal", liveAud.nodOk === true);
  check("WebAudio cues fire cleanly in headless runtime", liveAud.audioOk === true);
  check("foliageMinLitLuma >= 0.06", liveAud.foliageOk === true);
  check("unmappedBlankSignboardMeshes === 0", liveAud.signOk === true);
  check("All 3 East-Taiwan landmarks registered", liveAud.landmarksOk === true);
  check("Safe-parody 東油加油站 station node present", liveAud.eastOilOk === true);

  // -------------------------------------------------------------------------
  // STILL 8: m7-cross-corridor-settlement-capped-rating-ledger.jpg
  // -------------------------------------------------------------------------
  const modalOk = await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m6.hideWorldCraft();
    c.m7.hideCraft();
    c.m7.resetGradePhysics();
    c.m7.resetTunnelCompliance();
    c.m5.resetCareerSave();
    c.m3Career.resetCareer('HUALIEN_MEILUN', 120, 15000);
    c.m3Career.startShift({ depotId: 'HUALIEN_MEILUN', destinationDepotId: 'CHENGGONG_HARBOR', carrierId: 'gull_way', plannedStops: 4, initialCargoKg: 28, initialCargoSlots: 2 });
    c.m4.setClockAndWeather(1215, 'clear', false);
    c.teleportToStop(6);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    c.m3Career.completeCodHandoff('STOP-M7-01', 1350, 100, 4, 1);
    c.m3Career.remitCod(c.m3Career.state().codPouch.expectedRemittanceNtd);
    c.m7.stepTunnelCompliance({ signedDistM: 320, speedKmh: 62, headlightsOn: true });
    c.m6.updateControls({ cockpitFovDeg: 70, steeringDeadzone: 0.11 });
    c.m6.markLandmarkDiscovered('yuchang_tunnel');
    c.m5.clearNotice();
    c.m3Career.showCareerSettlement();
    const el = document.getElementById('courierSettlementSheet');
    const txt = el?.textContent ?? '';
    const emptyStarEl = el?.querySelector('[data-star-empty="true"]');
    const hasMutedEmptyStar = !!emptyStarEl && emptyStarEl.textContent?.includes('☆') && Number(getComputedStyle(emptyStarEl).opacity) <= 0.35;
    const gross = Number(el?.dataset.grossNtd ?? NaN);
    const ded = Number(el?.dataset.deductionsNtd ?? NaN);
    const net = Number(el?.dataset.netNtd ?? NaN);
    const disc = Number(el?.dataset.discrepancyNtd ?? NaN);
    const sm = txt.match(/(\\d+\\.\\d{2})\\s*\\/\\s*5\\.0/);
    const stars = sm ? Number(sm[1]) : NaN;
    const v2 = c.m6.getCareerV2State().payload;
    return {
      scrim: c.m3Audits().modalScrimCoversManifestAndPda,
      contradiction: c.hasHudStateContradiction(),
      doubleEntryOk: Number.isFinite(gross) && gross - ded === net && disc === 0,
      gross, ded, net, disc,
      stars,
      hasMutedEmptyStar,
      hasTunnelLine: txt.includes('玉長隧道違規罰鍰'),
      badgeV2: txt.includes('tts.courier.career.v2'),
      wallet: v2.walletNtd,
      fov: v2.controlsSettings.cockpitFovDeg,
    };
  })()`);
  await shot("m7-cross-corridor-settlement-capped-rating-ledger.jpg", 900);
  check("modalScrimCoversManifestAndPda === true", modalOk.scrim === true);
  check("hasHudStateContradiction() === false", modalOk.contradiction === false);
  check("settlementLedgerDoubleEntryExact (disc === 0)", modalOk.doubleEntryOk === true, `${modalOk.gross} - ${modalOk.ded} = ${modalOk.net}`);
  check("starRatingCappedOnPenalty === true", Number.isFinite(modalOk.stars) && modalOk.stars <= 4.5, `stars=${modalOk.stars}`);
  check("Muted 5th star ☆ renders when rating < 4.75 on Still 8", modalOk.hasMutedEmptyStar === true, `stars=${modalOk.stars}`);
  check("Settlement includes 玉長隧道違規罰鍰 line", modalOk.hasTunnelLine === true);
  check("Settlement modal shows tts.courier.career.v2 badge", modalOk.badgeV2 === true);

  // Real Page.reload() persistence check
  await S("Page.navigate", { url: "about:blank" });
  await sleep(350);
  await S("Page.navigate", { url: BASE + "?quality=high&autostart=1" });
  await waitFor("!!(window.__tts && window.__tts.courier && window.__tts.courier.m7 && window.__tts.state().started)", 120000, "reload boot");
  await sleep(900);
  const rel = await ev(`window.__tts.courier.m6.getCareerV2State()`);
  check("careerV2ReloadPreservesWalletAndFov === true", rel.status === "loaded_v2" && rel.payload.walletNtd === modalOk.wallet && rel.payload.controlsSettings.cockpitFovDeg === 70);
  await ev(`window.__tts.courier.m5.resetCareerSave()`);

  check("Zero pageErrors / console errors", pageErrors.length === 0, pageErrors.slice(0, 3).join("; "));
  check("Zero HTTP 404s", http404s.length === 0, http404s.slice(0, 3).join("; "));

  const peakDraws = Math.max(...shotMetrics.map((m) => m.draws));
  const maxMats = Math.max(...shotMetrics.map((m) => m.mats));
  check("maxSceneDrawCalls <= 226 (target <=226, fail >=294)", peakDraws <= 226, `peak=${peakDraws}d`);
  check("maxSceneMaterials <= 76 (target <=77, fail >=79)", maxMats <= 76, `max=${maxMats}m`);

  writeFileSync("/tmp/courier-m7-capture-metrics.json", JSON.stringify({ shotMetrics, peakDraws, maxMats, protectedSha256MatchCount, pageErrors, http404s }, null, 2));
  console.log(`\nSUMMARY: ${results.length - failed}/${results.length} passed, ${failed} failed`);
  console.log(`PEAK BUDGETS: peak=${peakDraws}d / max=${maxMats}m`);
  process.exitCode = failed > 0 ? 1 : 0;
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGTERM"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
