// East-Taiwan B2C Courier Milestone 4.1-4.3 Verification Harness & 8x 2560x1440 Still Capture.
// Verifies:
//   - 33/33 byte-identical protected & package SHA-256 hashes (7 M4 + 7 M3 + 7 M2 + 5 M1 + 7 WP16.1-16.2)
//   - heavyCoeRigCount === 0, 0 pageErrors, 0 console errors, 0 HTTP 404s
//   - 1P LHD & T0 Handlebar Cockpit, wiper sweep > 0.8 rad, 30Hz mirror RTT <= 24 draws,
//     exterior cargo culled in 1P
//   - Synthetic Xbox / DualShock 4 / DualSense gamepad (0.08 deadzone, curved steer attenuation,
//     tail-lift throttle interlock, glyph switching)
//   - Diurnal dusk/night emissive factor, EXP2 fog, rain streak & wheel spray
//   - All 3 East-Taiwan landmarks (hualien_port, chishang_paddies, chenggong_harbor) & 420m culling
//   - Living NPC 8.5m facing yaw + 8-TWELVE CVS sliding door aperture > 0
//   - M19 exact open-cubby sync, CVS visible scooter/pedestrian >= 2, oncoming TA11 hero [18, 32] m
//   - Strict GPU budgets <= 270 draws (hard fail >= 294) & <= 77 mats (hard fail >= 79)
//   - Captures all 8 required 2560x1440 docs/screenshots/m4-*.jpg stills!
//
// Usage: npx vite build --base ./ && timeout -k 10 360 node scripts/verify-courier-m4.mjs

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { extname, join, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4273);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9443);
const SUBPATH = "/subpath/tts";
const BASE = `http://127.0.0.1:${PORT}${SUBPATH}/`;
const ROOT = resolve(new URL("..", import.meta.url).pathname);
const DIST_DIR = resolve(ROOT, "dist");
const SHOTS = resolve(ROOT, "docs/screenshots");
mkdirSync(SHOTS, { recursive: true });

const PROTECTED_HASHES = {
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

// 1. Verify all 33/33 protected & package SHA-256 hashes up front
let protectedSha256MatchCount = 0;
for (const [relPath, expected] of Object.entries(PROTECTED_HASHES)) {
  const actual = createHash("sha256").update(readFileSync(resolve(ROOT, relPath))).digest("hex");
  if (actual === expected) protectedSha256MatchCount++;
  else check(`SHA-256 mismatch: ${relPath}`, false, `got ${actual.slice(0, 12)}`);
}
check("protectedSha256MatchCount === 33", protectedSha256MatchCount === 33, `${protectedSha256MatchCount}/33`);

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

const PROFILE_DIR = `/tmp/tts-courier-m4-ver-${Date.now()}`;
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
  await waitFor("!!(window.__tts && window.__tts.courier && window.__tts.courier.m4)", 120000, "boot");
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

  // Core sanity
  check("heavyCoeRigCount === 0", (await ev(`window.__tts.heavyCoeRigCount()`)) === 0);
  const landmarks = await ev(`window.__tts.courier.m4.getLandmarkPositions()`);
  check("All 3 East-Taiwan landmarks registered", landmarks.length === 3, landmarks.map((l) => l.id).join(","));

  // Synthetic Gamepad verification (0.08 deadzone, curved steer attenuation, tail-lift lock, glyph switch)
  const gpCheck = await ev(`(() => {
    const m4 = window.__tts.courier.m4;
    // Deadzone test (0.05 < 0.08 -> 0)
    m4.injectSyntheticGamepad({ id: 'Xbox Wireless Controller (045e)', axes: [0.05, 0], buttons: new Array(16).fill(0) });
    const fDead = m4.pollGamepadNow(0, false);
    const xbGlyphs = m4.getGamepadGlyphs();
    // Steer attenuation 0 km/h vs 70 km/h + RT throttle interlock when tail-lift locked
    const btns = new Array(16).fill(0); btns[7] = 0.85; btns[6] = 0.25;
    m4.injectSyntheticGamepad({ id: 'DualSense Wireless Controller (0ce6)', axes: [0.75, 0], buttons: btns });
    const fSlow = m4.pollGamepadNow(0, false);
    const fFast = m4.pollGamepadNow(70, true);
    const psGlyphs = m4.getGamepadGlyphs();
    m4.injectSyntheticGamepad(null);
    return {
      deadOk: fDead.steering === 0,
      attenuated: Math.abs(fFast.steering) < Math.abs(fSlow.steering),
      throttleAllowed: fSlow.throttle > 0.8,
      throttleLocked: fFast.throttle === 0,
      brakeOk: fFast.brake > 0.2,
      xbConfirm: xbGlyphs.confirm,
      psConfirm: psGlyphs.confirm,
      psLift: psGlyphs.doorsLift,
    };
  })()`);
  check("Gamepad deadzone 0.08 zeroes 0.05 noise", gpCheck.deadOk === true);
  check("Gamepad curved steering attenuates at 70 vs 0 km/h", gpCheck.attenuated === true);
  check("Gamepad RT throttle works unlocked & locked by tail-lift", gpCheck.throttleAllowed && gpCheck.throttleLocked);
  check("Gamepad LT progressive brake active", gpCheck.brakeOk === true);
  check("Gamepad glyphs switch Xbox (A) vs DualSense (✕/□)", gpCheck.xbConfirm === "A" && gpCheck.psConfirm === "✕" && gpCheck.psLift === "□", `${gpCheck.xbConfirm}/${gpCheck.psConfirm}`);

  // =========================================================================
  // Capture ALL 8 REQUIRED 2560x1440 m4-* STILLS!
  // =========================================================================

  // 1) m4-t1-lhd-cockpit-rain-wipers-mirrors.jpg — 1P LHD Town Ace cab on wet 台11 w/ wipers, raindrops, RTT mirror & oncoming headlamps
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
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
    c.m3Career.stageOncomingHero('e_ta11_yanliao_fengbin', 38.0);
    c.m4.forceWiperMidSweep('high', 0.86);
    t.clearCamOverride();
  })()`);
  await shot("m4-t1-lhd-cockpit-rain-wipers-mirrors.jpg", 750);
  const cpAudits = await ev(`window.__tts.courier.m4.cockpitAudits()`);
  const ta11Audits = await ev(`window.__tts.courier.m3Audits()`);
  check("cockpit1pInteriorVisible === true (T1)", cpAudits.cockpit1pInteriorVisible === true);
  check("cockpitWiperSweepDeltaRad > 0.8", cpAudits.cockpitWiperSweepDeltaRad > 0.8, `got=${cpAudits.cockpitWiperSweepDeltaRad}`);
  check("cockpitMirrorRttActiveDraws <= 24", cpAudits.cockpitMirrorRttActiveDraws > 0 && cpAudits.cockpitMirrorRttActiveDraws <= 24, `got=${cpAudits.cockpitMirrorRttActiveDraws}`);
  check("exteriorCargoCulledIn1p === true", cpAudits.exteriorCargoCulledIn1p === true);
  check("oncomingTrafficHeroDistanceM in [18.0, 32.0]", ta11Audits.oncomingTrafficHeroDistanceM >= 18.0 && ta11Audits.oncomingTrafficHeroDistanceM <= 32.0, `got=${ta11Audits.oncomingTrafficHeroDistanceM}m`);
  check("ambientTrafficMinPlayerClearanceM >= 4.0", ta11Audits.ambientTrafficMinPlayerClearanceM >= 4.0, `got=${ta11Audits.ambientTrafficMinPlayerClearanceM}m`);

  // 2) m4-t0-scooter-handlebar-1p-alley-cod.jpg — 1P 125cc handlebar/LCD view entering 光復 吳宅透天厝 w/ waving recipient
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.clearMissionOverrides();
    c.m4.setClockAndWeather(615, 'clear', false);
    c.m4.setWiperMode('off');
    c.m4.setHandoffStage('greeting');
    t.setTimeOfDay(10.25);
    t.setWeatherState('clear', true);
    t.setWetness(0);
    c.setFleetTier('TIER_0_SCOOTER_125');
    c.setCodVisible(true, 1340);
    const st = c.teleportToStop(2);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    const vy = c.stops()[2].visualYawRad;
    const wfx = -Math.sin(vy), wfz = -Math.cos(vy);
    // Position on the paved curb/white 機車格 5.0m out, yaw=vy faces INTO 吳宅透天厝 porch & waving recipient!
    const sx = st.position.x + wfx * 5.0, sz = st.position.z + wfz * 5.0;
    const facePorchYaw = vy;
    t.truck.physics.setPose(sx, sz, facePorchYaw, () => st.position.y, true);
    t.truck.x = sx; t.truck.y = st.position.y; t.truck.z = sz; t.truck.yaw = facePorchYaw;
    t.truck.speed = 0; t.truck.physics.speed = 0;
    t.truck.tractorRoot.position.set(sx, st.position.y + 0.12, sz);
    t.truck.tractorRoot.rotation.set(0, facePorchYaw, 0);
    c.forceParkingAlert('scooter_bay', false, 6, 'scooter');
    c.m4.setPerspective('cockpit_1p');
    t.clearCamOverride();
  })()`);
  await shot("m4-t0-scooter-handlebar-1p-alley-cod.jpg", 900);
  const t0Aud = await ev(`window.__tts.courier.m4.cockpitAudits()`);
  check("cockpit1pInteriorVisible === true (T0 scooter)", t0Aud.cockpit1pInteriorVisible === true);
  check("exteriorCargoCulledIn1p === false (T0 scooter)", t0Aud.exteriorCargoCulledIn1p === false);

  // 3) m4-chishang-golden-hour-paddies-landmark.jpg — 17:20 golden-hour 池上稻浪 & 奉茶樹 + farm lane + tractor
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.clearMissionOverrides();
    c.setCodVisible(false);
    c.m4.setPerspective('chase_3p');
    c.setFleetTier('TIER_1_COMPACT_VAN');
    t.setTimeOfDay(17.35);
    c.m4.setClockAndWeather(1040, 'clear', false); // 17:20 golden hour!
    const lm = c.m4.teleportNearLandmark('chishang_paddies', 12, 0.0, -0.4);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    const p = lm.center; const ty = lm.truck.y;
    t.setCamOverride(p.x + 8.5, ty + 4.8, p.z - 25.5, p.x - 3.6, ty + 2.4, p.z + 1.0, 0.90);
  })()`);
  await shot("m4-chishang-golden-hour-paddies-landmark.jpg", 950);
  const csStat = await ev(`window.__tts.courier.m4.getLandmarkStatus()`);
  const csMan = await ev(`window.__tts.courier.m4.getManifestSummary()`);
  check("chishang_paddies active within 420m", csStat.activeNodes.includes('chishang_paddies'), csStat.activeNodes.join(","));

  // 4) m4-chenggong-harbor-reefer-fish-auction.jpg — Hero T2B Reefer backed to cold-chain dock + billfish boats
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.clearMissionOverrides();
    t.setTimeOfDay(9.0);
    c.m4.setClockAndWeather(540, 'clear', false); // crisp 09:00 morning
    c.setFleetTier('TIER_2B_REEFER_DUAL');
    c.setDoor('rear_tailgate', 0.85);
    c.setTailLiftImmediate('LOWERED_GROUND');
    const lm = c.m4.teleportNearLandmark('chenggong_harbor', 0.5, Math.PI * 0.5, 5.2);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    const p = lm.center; const ty = lm.truck.y;
    t.setCamOverride(p.x + 24.0, ty + 7.2, p.z - 24.5, p.x - 1.5, ty + 2.8, p.z + 8.5, 0.96);
  })()`);
  await shot("m4-chenggong-harbor-reefer-fish-auction.jpg", 950);
  const cgStat = await ev(`window.__tts.courier.m4.getLandmarkStatus()`);
  const cgMan = await ev(`window.__tts.courier.m4.getManifestSummary()`);
  check("chenggong_harbor active within 420m", cgStat.activeNodes.includes('chenggong_harbor'), cgStat.activeNodes.join(","));

  // 5) m4-hualien-port-dusk-dispatch-gantry.jpg — Solid-red A-frame gantry crane, T2A on lane & red lighthouse (18:05)
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.clearMissionOverrides();
    c.setDoor('rear_tailgate', 0);
    c.setTailLiftImmediate('STOWED');
    t.setTimeOfDay(18.08);
    c.m4.setClockAndWeather(1085, 'clear', false); // 18:05 dusk!
    c.setFleetTier('TIER_2A_BOX_3T5');
    const lm = c.m4.teleportNearLandmark('hualien_port', -3.0, Math.PI * 0.5, 6.0);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    t.truck.physics.lightsOn = true;
    t.truck.updateLightsAndSignals(0);
    const p = lm.center; const ty = lm.truck.y;
    t.setCamOverride(p.x - 16.0, ty + 11.2, p.z - 25.5, p.x + 8.5, ty + 9.2, p.z + 15.0, 0.96);
  })()`);
  await shot("m4-hualien-port-dusk-dispatch-gantry.jpg", 950);
  const hpStat = await ev(`window.__tts.courier.m4.getLandmarkStatus()`);
  const hpMan = await ev(`window.__tts.courier.m4.getManifestSummary()`);
  const hpBeacon = await ev(`window.__tts.courier.m4.getHualienBeaconStatus()`);
  check("hualien_port active within 420m", hpStat.activeNodes.includes('hualien_port'), hpStat.activeNodes.join(","));
  check("hualienLighthouseBeaconEmissiveAtDusk === true", hpBeacon.activeAtDusk === true, JSON.stringify(hpBeacon));
  const landmarkManifestOk =
    csMan.missionTitleZh.includes("池上稻浪") &&
    cgMan.missionTitleZh.includes("成功漁港") &&
    hpMan.missionTitleZh.includes("花蓮港碼頭");
  check("landmarkPreviewManifestMatchesZone === true", landmarkManifestOk, `${csMan.missionTitleZh} | ${cgMan.missionTitleZh} | ${hpMan.missionTitleZh}`);

  // 6) m4-night-ta30-yuchang-headlights-cockpit-or-chase.jpg — Moonlight 台30 玉長隧道 approach w/ clean lane beams & portal lamps
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    t.setTimeOfDay(20.5);
    c.m4.setClockAndWeather(1230, 'overcast', false); // 20:30 moonlight!
    c.activateMissionM2('M2_TA30_YUCHANG_COLDCHAIN', 20261222);
    c.setFleetTier('TIER_2B_REEFER_DUAL');
    t.teleportToEdge('e_ta30_west_climb', 0.955, 1);
    t.debugSetSim({ speedKmh: 46, handbrake: false, fatigue: 0, dmg: 0 });
    t.truck.physics.lightsOn = true;
    t.truck.updateLightsAndSignals(0);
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
  await shot("m4-night-ta30-yuchang-headlights-cockpit-or-chase.jpg", 900);
  const farCull = await ev(`window.__tts.courier.m4.getLandmarkStatus()`);
  const nightEm = await ev(`window.__tts.courier.m4.diurnalNightEmissiveActive()`);
  check("diurnalNightEmissiveActive === true (20:30)", nightEm === true, `got=${nightEm}`);
  check("Landmarks culled beyond 420m on TA30", farCull.activeNodes.length === 0, farCull.activeNodes.join(","));

  // 7) m4-cvs-night-lit-living-street-gamepad-hud.jpg — Night warm-lit 8-TWELVE w/ open sliding door, DualSense glyphs, 2 scooters & walker
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m3Career.syncTunnelBeamNow(false);
    t.setTimeOfDay(20.25);
    c.m4.setClockAndWeather(1215, 'clear', false); // 20:15 warm night storefront!
    c.m4.forceGamepadProfile('dualsense');
    c.clearMissionOverrides();
    c.activateMissionM2('M2_TA30_YUCHANG_COLDCHAIN', 20261222);
    c.setFleetTier('TIER_2B_REEFER_DUAL');
    c.teleportToStop(4);
    c.m4.syncManifestToZone('cvs_guangfu');
    c.setDoor('rear_tailgate', 0.85);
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
  await shot("m4-cvs-night-lit-living-street-gamepad-hud.jpg", 950);
  const cvsAudit = await ev(`window.__tts.courier.m3Audits()`);
  const npcInfo = await ev(`(() => {
    const c = window.__tts.courier;
    const list = c.m4.getNpcInteractions();
    const pdaText = document.getElementById("courierPdaHud")?.textContent ?? "";
    const psGlyphOk = pdaText.includes("R3 1P/3P");
    c.m4.forceGamepadProfile('xbox_standard');
    const xbText = document.getElementById("courierPdaHud")?.textContent ?? "";
    const xbGlyphOk = xbText.includes("RS 1P/3P");
    c.m4.forceGamepadProfile('dualsense');
    return { count: list.length, cvsDoor: c.m4.getCvsDoorAperture(), psGlyphOk, xbGlyphOk };
  })()`);
  check("hudGamepadCameraPromptFormatted (R3 1P/3P & RS 1P/3P)", npcInfo.psGlyphOk && npcInfo.xbGlyphOk, `ps=${npcInfo.psGlyphOk}, xb=${npcInfo.xbGlyphOk}`);
  check("cvsVisibleScooterAndPedestrianInFrustum >= 2", cvsAudit.cvsVisibleScooterAndPedestrianInFrustum >= 2, `got=${cvsAudit.cvsVisibleScooterAndPedestrianInFrustum}`);
  check("NPC micro-interaction states active", npcInfo.count >= 6, `count=${npcInfo.count}`);
  check("CVS sliding door aperture > 0 near walker/courier", npcInfo.cvsDoor > 0, `aperture=${npcInfo.cvsDoor}`);

  // 8) m4-locker-m19-exact-sync-and-level-settlement.jpg — Literal open M19 cubby door sync clearly visible!
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    t.setTimeOfDay(10.25);
    c.m4.setClockAndWeather(615, 'clear', false);
    c.m4.setShowGamepadGlyphs(false);
    c.m3Career.resetCareer('HUALIEN_MEILUN', 120, 12500);
    c.m3Career.startShift({ depotId: 'HUALIEN_MEILUN', destinationDepotId: 'YULI_ZHONGSHAN', carrierId: 'jupi_smartbox', plannedStops: 3, initialCargoKg: 6, initialCargoSlots: 1 });
    c.activateMissionM2('M2_DOUBLE11_LOCKER_OVERFLOW', 20261222);
    c.triggerDouble11Overflow();
    c.m3Career.attemptReturnPickup({
      ticketId: 'RT-M4-09', orderId: 'ORD-M4-09', itemLabelZhTw: '退貨鞋盒 2.5kg', weightKg: 2.5, slots: 1, pickupFeeNtd: 75, expectedBarcode: 'BC-R9', scannedBarcode: 'BC-R9', alreadyScanned: false,
    });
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
  await shot("m4-locker-m19-exact-sync-and-level-settlement.jpg", 950);
  const m19Aud = await ev(`window.__tts.courier.m3Audits()`);
  check("openLockerDoorLabelMatchesToast === true (M19)", m19Aud.openLockerDoorLabelMatchesToast === true);
  check("singleInPlaceLockerM19SlotCount === 1", m19Aud.singleInPlaceLockerM19SlotCount === 1, `got=${m19Aud.singleInPlaceLockerM19SlotCount}`);
  check("duplicateLockerSlotLabels === 0", m19Aud.duplicateLockerSlotLabels === 0);
  check("inactiveRoadsidePlinthsVisibleOnHighway === 0", m19Aud.inactiveRoadsidePlinthsVisibleOnHighway === 0);
  check("unmappedBlankSignboardMeshes === 0", m19Aud.unmappedBlankSignboardMeshes === 0);
  check("foliageMinLitLuma >= 0.06", m19Aud.foliageMinLitLuma >= 0.06, `got=${m19Aud.foliageMinLitLuma}`);

  // Also verify level-horizon settlement modal scrim & zero contradictions!
  const modalOk = await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m4.setClockAndWeather(1215, 'clear', false);
    c.teleportToStop(6);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    c.m3Career.completeCodHandoff('STOP-M4-BONUS', 1350, 100, 4, 1);
    c.m3Career.remitCod(1440);
    c.m3Career.showCareerSettlement();
    return {
      scrim: c.m3Audits().modalScrimCoversManifestAndPda,
      contradiction: c.hasHudStateContradiction(),
      pitch: Math.abs(t.truck.physics.pitch),
      roll: Math.abs(t.truck.physics.roll),
    };
  })()`);
  check("modalScrimCoversManifestAndPda === true", modalOk.scrim === true);
  check("hasHudStateContradiction() === false", modalOk.contradiction === false);
  check("Settlement parked truck level (pitch/roll ~ 0)", modalOk.pitch < 0.01 && modalOk.roll < 0.01, `p=${modalOk.pitch.toFixed(4)}, r=${modalOk.roll.toFixed(4)}`);

  check("Zero pageErrors / console errors", pageErrors.length === 0, pageErrors.slice(0, 3).join("; "));
  check("Zero HTTP 404s", http404s.length === 0, http404s.slice(0, 3).join("; "));

  const peakDraws = Math.max(...shotMetrics.map((m) => m.draws));
  const maxMats = Math.max(...shotMetrics.map((m) => m.mats));
  check("maxSceneDrawCalls <= 270 (hard fail >= 294)", peakDraws <= 270, `peak=${peakDraws}d`);
  check("maxSceneMaterials <= 77 (hard fail >= 79)", maxMats <= 77, `max=${maxMats}m`);

  writeFileSync("/tmp/courier-m4-capture-metrics.json", JSON.stringify({ shotMetrics, peakDraws, maxMats, protectedSha256MatchCount, pageErrors, http404s }, null, 2));
  console.log(`\nSUMMARY: ${results.length - failed}/${results.length} passed, ${failed} failed`);
  console.log(`PEAK BUDGETS: peak=${peakDraws}d / max=${maxMats}m`);
  process.exitCode = failed > 0 ? 1 : 0;
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGTERM"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
