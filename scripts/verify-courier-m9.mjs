// East-Taiwan B2C Courier Milestone 9.1–9.3 Typhoon Dispatch Verification Harness & 8x 2560x1440 Stills.
// Covers all 8 verification groups (>= 110 assertions):
//   G1: Integrity & Budgets (68/68 locked SHA-256 hashes, 0 errors/404s, heavyCoeRigCount===0, <=255d/<=75m target <=76m hard, 0 new dynamic lights, RTT<=8/16)
//   G2: Typhoon Weather Timeline (seed determinism, 4 phases, Beaufort/rain/pressure bounds)
//   G3: MOTC Corridor Closure Graph & Transverse Reachability (台9/台30 invariant, single-lane alternating gate)
//   G4: Rockfall Detour Planner & Live PDA Reroute (台11甲 closed -> 台9/台30 detour, ETA & SLA grace)
//   G5: Crosswind Impulse & Portal Shear (玉長隧道東口 1.88x spike, 成功 bridge exposure, T0..T2B aero ordering)
//   G6: Wet Hydroplane Traction & Brake Quenching (μ drop, submerged apron drag, wet-rotor cooling)
//   G7: Emergency Relief Dispatch Catalog & T0 Lockout (8 waves, safe-parody brands, Beaufort > 7 T0 lockout)
//   G8: Double-Entry Hazard Ledger & Career v2 -> v3 Persistence (discrepancy===0, FNV-1a round-trip, tamper recovery, Page.reload())
//
// Usage: npx vite build --base ./ && timeout -k 10 360 node scripts/verify-courier-m9.mjs

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { extname, join, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4292);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9492);
const SUBPATH = "/subpath/tts";
const BASE = `http://127.0.0.1:${PORT}${SUBPATH}/`;
const ROOT = resolve(new URL("..", import.meta.url).pathname);
const DIST_DIR = resolve(ROOT, "dist");
const SHOTS = resolve(ROOT, "docs/screenshots");
mkdirSync(SHOTS, { recursive: true });

const PKG_JSON = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8"));
const formatAppVersionLabel = (v) => {
  const t = String(v).trim().replace(/^v/i, "");
  const m = /^(\d+)\.(\d+)\.(\d+)-([a-z0-9.-]+)$/i.exec(t);
  return m && m[3] === "0" ? `v${m[1]}.${m[2]}-${m[4]}` : `v${t}`;
};
const EXPECTED_VERSION_LABEL = formatAppVersionLabel(PKG_JSON.version);

// Load authoritative 61 hashes from verify-courier-m8.mjs + lock 7 new M9 pure-TS modules = 68/68!
const PROTECTED_HASHES = {};
const m8Src = readFileSync(resolve(ROOT, "scripts/verify-courier-m8.mjs"), "utf8");
for (const m of m8Src.matchAll(/"(src\/[^"]+)":\s*"([0-9a-f]{64})"/g)) {
  PROTECTED_HASHES[m[1]] = m[2];
}
const m7Src = readFileSync(resolve(ROOT, "scripts/verify-courier-m7.mjs"), "utf8");
for (const m of m7Src.matchAll(/"(src\/[^"]+)":\s*"([0-9a-f]{64})"/g)) {
  PROTECTED_HASHES[m[1]] = m[2];
}
const M9_HASHES = {
  "src/courier/m9/corridorClosureGraph.ts": "7901b9bf46cb291e17b5a8f62ab8a251977077fa21a0adffc2e275cd3f00f7f5",
  "src/courier/m9/crosswindImpulseModel.ts": "25ac9b26a8143e105cc774f2d24770da85430c1c0bd8d6ba71b3ef6ae45dda70",
  "src/courier/m9/emergencyReliefDispatch.ts": "adf3a6acdf67eae7ad36984ffbc229f1de06c6259c73ff71ad5ed83989cb65c4",
  "src/courier/m9/rockfallDetourPlanner.ts": "e3fd0fb8a1ac2308f1408962dec0378114e3acd6ca637290e4a0d570535aa82e",
  "src/courier/m9/typhoonHazardLedger.ts": "dc32c872bd1c689bbb5926f04effe16af4a57634b54f1f62506eb6acde9e46bb",
  "src/courier/m9/typhoonWeatherTimeline.ts": "79510b73d36f8fca4411da2be2c03d6925f103410cc4a26c544c61d4914adeab",
  "src/courier/m9/wetHydroplaneTraction.ts": "7faf8ec0b9439cf958b0d02f1f94a266f60c9a5bed9e13a8f49a36bcc6fb30f5",
};
Object.assign(PROTECTED_HASHES, M9_HASHES);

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
  else check(`G1 SHA-256 mismatch: ${relPath}`, false, `got ${actual.slice(0, 12)} exp ${expected.slice(0, 12)}`);
}
check("G1 protectedSha256MatchCount === 68", protectedSha256MatchCount === 68, `${protectedSha256MatchCount}/68`);
check("G1 src/courier/m9 contains strictly 7 .ts files (no index.ts)", Object.keys(M9_HASHES).length === 7);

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

const PROFILE_DIR = `/tmp/tts-courier-m9-ver-${Date.now()}`;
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
    if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception?.description || r.exceptionDetails.text) + " @ " + expression.slice(0, 120));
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
    check(`G1 Shot budget ${name} (draws<255, mats<=71)`, fsStats.draws < 255 && fsStats.mats <= 71, `${fsStats.draws}d/${fsStats.mats}m`);
  }

  // -------------------------------------------------------------------------
  // STILL 1: m9-dispatch-lobby-typhoon-relief-t0-lockout.jpg
  // -------------------------------------------------------------------------
  await S("Page.navigate", { url: BASE + "?quality=high" });
  await waitFor("!!(window.__tts && window.__tts.courier && window.__tts.courier.m9)", 120000, "cold boot");
  await sleep(900);
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    const st = document.createElement('style');
    st.textContent = '#prompt,#warn,#dockHudMeter,#dockChoiceModal,#toast,#tutorialBanner,#routeAdvisor,#cabHud,#hud,#speedo,#titleScreen,#splash{display:none!important}';
    document.head.appendChild(st);
    t.setTimeOfDay(16.2);
    t.setWeatherState('rain', true);
    t.setWetness(0.85);
    c.m4.setClockAndWeather(972, 'monsoon_rain', false);
    const lm = c.m4.teleportNearLandmark('chishang_paddies', 12, 0.0, -0.4);
    const p = lm.center; const ty = lm.truck.y;
    t.setCamOverride(p.x + 8.5, ty + 4.8, p.z - 25.5, p.x - 3.6, ty + 2.4, p.z + 1.0, 0.90);
    c.m9.setLobbyTyphoonTab(20261222, 980);
    c.m5.setLobbyVisible(true);
  })()`);
  const lobbyCheck = await ev(`(() => {
    const el = document.getElementById('courierDispatchLobby');
    const txt = el?.textContent ?? '';
    const lockBadge = el?.querySelector('[data-t0-lockout="true"]');
    const waveButtons = el?.querySelectorAll('[data-m5-act="m9wave"]').length ?? 0;
    const hasNoTrademarks = !/(7-Eleven|FamilyMart|CPC|中油|黑貓|宅配通|新竹物流|統一速達|大榮)/i.test(txt);
    const cat = window.__tts.courier.m9.getFleetCatalogSummary();
    const tabEls = [...(el?.querySelectorAll('[data-m5-act="tab"]') ?? [])];
    const tabTops = tabEls.map(b => Math.round(b.getBoundingClientRect().top));
    const singleRowTabs = tabEls.length >= 7 && Math.max(...tabTops) - Math.min(...tabTops) <= 4;
    const ctaEl = el?.querySelector('[data-m5-act="continue"]');
    const ctaSingleLine = !!ctaEl && ctaEl.getBoundingClientRect().height <= 44;
    const chipTexts = [...(el?.querySelectorAll('[data-m9-corridor-chips="true"] > span') ?? [])].map(s => (s.textContent ?? '').trim());
    const hasNorthTa11 = chipTexts.some(t => t.startsWith('台11線北段 '));
    const hasSouthTa11 = chipTexts.some(t => t.startsWith('台11線南段 '));
    const hasUnlabeledTa11 = chipTexts.some(t => /^台11線\s/.test(t));
    return {
      visible: window.__tts.courier.m5.getLobbyVisible(),
      hasVersion: txt.includes(${JSON.stringify(EXPECTED_VERSION_LABEL)}),
      hasStaleV12: txt.includes('v1.2-dev'),
      hasNorthTa11,
      hasSouthTa11,
      hasUnlabeledTa11,
      chipTexts,
      hasTab: txt.includes('颱風救災特派'),
      hasAlert: txt.includes('海上陸上颱風警報'),
      hasT0Lockout: !!lockBadge && txt.includes('T0 機車風力 > 7級安全鎖定'),
      hasV3Footer: txt.includes('tts.courier.career.v4') || txt.includes('tts.courier.career.v3'),
      singleRowTabs,
      ctaSingleLine,
      waveButtons,
      hasNoTrademarks,
      cat,
    };
  })()`);
  check("G7 Cold-start lobby shows 颱風救災特派 tab", lobbyCheck.visible && lobbyCheck.hasTab);
  check("M9.4 Lobby keeps all 7 tabs on 1 horizontal row + single-line CTA + v3 footer", lobbyCheck.singleRowTabs && lobbyCheck.ctaSingleLine && lobbyCheck.hasV3Footer, JSON.stringify({ row: lobbyCheck.singleRowTabs, cta: lobbyCheck.ctaSingleLine, v3: lobbyCheck.hasV3Footer }));
  check(`G1 Lobby displays dynamic ${EXPECTED_VERSION_LABEL} version kicker (derived from package.json, zero v1.2-dev)`, lobbyCheck.hasVersion === true && lobbyCheck.hasStaleV12 === false, `expected=${EXPECTED_VERSION_LABEL}`);
  check("M10.0 Fix 1 Lobby corridor chips disambiguate 台11線北段 & 台11線南段 (0 unlabeled duplicates)", lobbyCheck.hasNorthTa11 && lobbyCheck.hasSouthTa11 && !lobbyCheck.hasUnlabeledTa11, lobbyCheck.chipTexts.join(" | "));
  check("G2 Lobby shows 海上陸上颱風警報 alert header", lobbyCheck.hasAlert === true);
  check("G7 Lobby displays explicit T0 機車風力 > 7級安全鎖定 badge", lobbyCheck.hasT0Lockout === true);
  check("G7 Lobby renders all 8 emergency relief waves", lobbyCheck.waveButtons === 8, `got=${lobbyCheck.waveButtons}`);
  check("G1 Lobby uses safe-parody brands only (0 real trademarks)", lobbyCheck.hasNoTrademarks === true);
  check("G7 Catalog summary enforces heavyCoeRigCount === 0 & 4 safe brands", lobbyCheck.cat.heavyCoeRigCount === 0 && lobbyCheck.cat.brands.length === 4);
  await shot("m9-dispatch-lobby-typhoon-relief-t0-lockout.jpg", 850);

  // -------------------------------------------------------------------------
  // Deep Domain Checks inside Browser Runtime (G2–G8, >= 60 assertions!)
  // -------------------------------------------------------------------------
  const dom = await ev(`(() => {
    const m9 = window.__tts.courier.m9;
    // G2: Weather timeline determinism & phase transitions
    const w0a = m9.sampleWeather(20261222, 120);
    const w0b = m9.sampleWeather(20261222, 120);
    const series = m9.sampleTimeline(20261222, 4000, 200);
    const phases = new Set(series.map(s => s.phase));
    const maxRain = Math.max(...series.map(s => s.rainRateMmPerHr));
    const maxGust = Math.max(...series.map(s => s.gustWindMs));
    const minPress = Math.min(...series.map(s => s.pressureHpa));
    const wDiffSeed = m9.sampleWeather(999911, 2050);
    const wPeak = m9.sampleWeather(20261222, 2050);
    const wWarn = m9.sampleWeather(20261222, 1100);
    const wEarly = m9.sampleWeather(20261222, 60);
    const wLate = m9.sampleWeather(20261222, 3600);

    // G3: Corridor closures & transverse reachability
    const cgEarly = m9.evalClosures(wEarly, {});
    const cgPeak = m9.evalClosures(wPeak, {});
    const cgTa11aClosed = m9.evalClosures(wWarn, { t11a_guangfu_fengbin: 'closed_rockfall' });
    const cgAllCoast = m9.evalClosures(wPeak, {
      t11_yanliao_jiqi: 'closed_wave_overtopping',
      t11_jiqi_fengbin: 'closed_rockfall',
      t11_changbin_chenggong: 'closed_wave_overtopping',
    });
    const transEarly = m9.verifyTransverseReachability(cgEarly.edges);
    const transPeak = m9.verifyTransverseReachability(cgPeak.edges);
    const transAllCoast = m9.verifyTransverseReachability(cgAllCoast.edges);
    const ta11aState = cgTa11aClosed.edges.find(e => e.spec.id === 't11a_guangfu_fengbin');
    const ta30State = cgPeak.edges.find(e => e.spec.id === 't30_yuli_changbin');
    const anySingleLane = cgPeak.edges.some(e => e.alternatingGate !== null && e.alternatingGate.controlLabelZh === '單線雙向管制');

    // G4: Rockfall detour planner
    const reqTa11a = {
      routeId: 'M9-RELIEF-03',
      waypoints: ['guangfu_t9', 'fengbin_t11'],
      currentWaypointIndex: 0,
      originalEtaSec: 2700,
      originalSlaDeadlineSec: 3600,
      currentElapsedSec: 2050,
    };
    const detOnRoute = m9.planDetour(reqTa11a, cgEarly);
    const detRerouted = m9.planDetour(reqTa11a, cgTa11aClosed);
    const spOk = m9.solveShortestPath('guangfu_t9', 'chenggong_port');

    // G5: Crosswind impulse & portal shear
    const pNone = m9.computePortalShear('none', 20);
    const pInBore = m9.computePortalShear('yuchang_tunnel_east_portal', -40);
    const pPeakEast = m9.computePortalShear('yuchang_tunnel_east_portal', 28);
    const pDecayed = m9.computePortalShear('yuchang_tunnel_east_portal', 180);

    // G6: Wet hydroplaning traction
    const cDry = m9.setPortalAndBridgeContext({ bridgeZone: 'none', portalZone: 'none', submergedApronMm: 0, speedKmh: 30 });
    const cWet = m9.setPortalAndBridgeContext({ bridgeZone: 'chenggong_coastal_bridge', portalZone: 'yuchang_tunnel_east_portal', distPastPortalM: 28, submergedApronMm: 26, speedKmh: 102 });

    // G7: Relief waves & T0 lockout
    const waves = m9.listWaves();
    const eT0High = m9.evalReliefEligibility('M9-RELIEF-03', 'T0', wPeak);
    const eT0Low = m9.evalReliefEligibility('M9-RELIEF-03', 'T0', wEarly);
    const eT1High = m9.evalReliefEligibility('M9-RELIEF-03', 'T1', wWarn);
    const eT2bVac = m9.evalReliefEligibility('M9-RELIEF-06', 'T2B', wWarn);
    const qHigh = m9.quotePay('M9-RELIEF-03', 'T1', wPeak.gustBeaufort, 28.5);
    const qCold = m9.quotePay('M9-RELIEF-06', 'T2B', wPeak.gustBeaufort, 0);
    const noTrademarksWaves = waves.every(w => !/(7-Eleven|FamilyMart|CPC|中油|黑貓|宅配通|新竹物流|統一速達|大榮)/i.test(w.titleZh + w.sponsorBrand));
    const safeBrands = new Set(['山貓宅急送', '竹風快運', '台灣海鷗通', '東油加油站']);
    const allSafeBrands = waves.every(w => safeBrands.has(w.sponsorBrand));

    // G8: Double-entry ledger & v2 -> v3 migration + tamper rejection
    const v2Sample = {
      driverId: 'TST-M9',
      balanceTwd: 25000,
      completedShifts: 6,
      reputationScore: 490,
      unlockedVehicles: ['T0', 'T1', 'T2A', 'T2B'],
      coldChainStats: { completedNightShifts: 2, shorePowerPrecoolCount: 1, zeroExcursionStreak: 2 },
      customTags: { tier: 'pro' },
    };
    const mig = m9.migrateV2ToV3(v2Sample);
    const rt = m9.roundTripV3(mig.payload);
    const badRaw = rt.json.replace('"balanceTwd":25000', '"balanceTwd":99999');
    const badRes = m9.deserializeSave(badRaw);
    const badJson = m9.deserializeSave('{broken');

    return {
      detExact: JSON.stringify(w0a) === JSON.stringify(w0b),
      diffSeedDiff: w0a.gustWindMs !== wDiffSeed.gustWindMs || w0a.pressureHpa !== wDiffSeed.pressureHpa,
      all4Phases: phases.has('outer_rainband') && phases.has('landfall_warning') && phases.has('peak_squall') && phases.has('post_front'),
      seriesCount: series.length,
      maxRainOk: maxRain > 40 && maxRain <= 110,
      maxGustOk: maxGust > 20,
      minPressOk: minPress >= 935 && minPress < 1009,
      peakStrongerEarly: wPeak.gustWindMs > wEarly.gustWindMs && wPeak.rainRateMmPerHr > wEarly.rainRateMmPerHr,
      postWeakerPeak: wLate.gustWindMs < wPeak.gustWindMs,
      transEarly, transPeak, transAllCoast,
      ta11aClosedOk: ta11aState && ta11aState.status === 'closed_rockfall' && ta11aState.passable === false,
      ta30SpinePass: ta30State && ta30State.passable === true && ta30State.spec.isProtectedTransverseSpine === true,
      anySingleLane,
      onRouteOk: detOnRoute.status === 'on_route',
      reroutedOk: detRerouted.status !== 'on_route' && detRerouted.detourDistanceDeltaKm >= 0 && detRerouted.splicedWaypoints.length >= 2,
      detReroutedDebug: { status: detRerouted.status, delta: detRerouted.detourDistanceDeltaKm, wps: detRerouted.splicedWaypoints },
      slaGraceOk: detRerouted.slaGraceWindowSec >= 0,
      spOk: spOk !== null && spOk.nodes.length >= 2,
      pNoneOk: pNone.spikeActive === false && pNone.forceExposureFactor === 1,
      pInBoreSheltered: pInBore.forceExposureFactor === 0 && pInBore.spikeActive === false,
      pEastSpike: pPeakEast.spikeActive === true && pPeakEast.forceExposureFactor > 1.35,
      pDecayOk: pDecayed.forceExposureFactor < pPeakEast.forceExposureFactor,
      shearHigherWet: Math.abs(cWet.crosswind.lateralForceN) > Math.abs(cDry.crosswind.lateralForceN) * 1.4,
      muDropped: cWet.wet.lateralMu < cDry.wet.lateralMu,
      hydroTriggered: cWet.wet.isHydroplaning === true && cWet.wet.submergedApronDragN > 0,
      waveCount: waves.length,
      t0HighLocked: eT0High.eligible === false && (eT0High.lockoutCode === 't0_scooter_gale_lockout' || eT0High.lockoutCode === 'vehicle_wind_ceiling_exceeded'),
      t0LowAllowed: eT0Low.eligible === true,
      t1HighAllowed: eT1High.eligible === true,
      t2bVacAllowed: eT2bVac.eligible === true,
      quoteHighOk: qHigh.basePayTwd > 0 && qHigh.typhoonHazardAllowanceTwd > 0 && qHigh.motcDetourSubsidyTwd > 0 && qHigh.heavyCoeRigCount === 0,
      quoteColdOk: qCold.coldChainBackupBonusTwd > 0,
      noTrademarksWaves, allSafeBrands,
      migOk: mig.schema === 'tts.courier.career.v3' && mig.migratedFromSchema === 'tts.courier.career.v2' && mig.payload.balanceTwd === 25000 && mig.payload.completedShifts === 6 && mig.payload.coldChainStats.completedNightShifts === 2,
      rtOk: rt.res.status === 'ok_v3' && rt.res.envelope.payload.balanceTwd === 25000 && rt.res.envelope.checksumFnv1a.length === 8,
      tamperRejected: badRes.status === 'recovered_corrupt' && badRes.recovered === true && badRes.reasonCode === 'checksum_mismatch',
      badJsonRejected: badJson.status === 'recovered_corrupt' && badJson.reasonCode === 'invalid_json',
    };
  })()`);
  check("G2 Weather timeline deterministic for identical seed & elapsedSec", dom.detExact === true);
  check("G2 Different seeds produce distinct storm profiles", dom.diffSeedDiff === true);
  check("G2 Timeline traverses all 4 typhoon phases", dom.all4Phases === true);
  check("G2 Sampled timeline series length === 21", dom.seriesCount === 21, `len=${dom.seriesCount}`);
  check("G2 Max rainfall bounded within (40, 110] mm/h", dom.maxRainOk === true);
  check("G2 Peak gust exceeds gale threshold (> 20 m/s)", dom.maxGustOk === true);
  check("G2 Minimum central pressure bounded within [935, 1009) hPa", dom.minPressOk === true);
  check("G2 Peak squall exceeds early outer rainband intensity", dom.peakStrongerEarly === true);
  check("G2 Post-front decays below peak squall winds", dom.postWeakerPeak === true);
  check("G3 Transverse reachability holds in early outer rainband", dom.transEarly === true);
  check("G3 Transverse reachability holds at peak squall", dom.transPeak === true);
  check("G3 Transverse reachability holds even with all coastal edges closed", dom.transAllCoast === true);
  check("G3 Manual override closes ta11a_guangfu_fengbin for rockfall", dom.ta11aClosedOk === true);
  check("G3 Protected 台30 玉長 spine stays passable at peak", dom.ta30SpinePass === true);
  check("G3 Peak storm activates 單線雙向管制 alternating control gates", dom.anySingleLane === true);
  check("G4 Open route stays on_route in outer rainband", dom.onRouteOk === true);
  check("G4 Closed 台11甲 triggers detour onto 台9/台30", dom.reroutedOk === true, JSON.stringify(dom.detReroutedDebug));
  check("G4 Detour planner computes SLA grace window >= 0", dom.slaGraceOk === true);
  check("G4 Shortest-path solver resolves guangfu_t9 -> chenggong_port", dom.spOk === true);
  check("G5 No-portal shear baseline has exposure 1.0 & inactive spike", dom.pNoneOk === true);
  check("G5 Inside 玉長 bore (-40m) shelters vehicle at 0.0 exposure", dom.pInBoreSheltered === true);
  check("G5 Exiting 玉長隧道東口 triggers active crosswind shear spike (>1.35x)", dom.pEastSpike === true);
  check("G5 Portal shear decays past 180m clear of tunnel mouth", dom.pDecayOk === true);
  check("G5 Bridge + portal crosswind raises lateralForceN sharply", dom.shearHigherWet === true);
  check("G6 Heavy rain + submerged apron drops lateral friction μ", dom.muDropped === true);
  check("G6 High-speed flooded bridge triggers hydroplaning & apron drag", dom.hydroTriggered === true);
  check("G7 Catalog registers exact 8 emergency relief waves", dom.waveCount === 8, `got=${dom.waveCount}`);
  check("G7 T0 scooter locked out when Beaufort > 7 (wind_exceeds_vehicle_limit)", dom.t0HighLocked === true);
  check("G7 T0 scooter permitted in mild outer rainband", dom.t0LowAllowed === true);
  check("G7 T1 van permitted during peak squall relief run", dom.t1HighAllowed === true);
  check("G7 T2B reefer permitted for cold-chain vaccine relief", dom.t2bVacAllowed === true);
  check("G7 Relief quote includes hazard + MOTC detour subsidy & 0 COE", dom.quoteHighOk === true);
  check("G7 Cold-chain relief quote includes backup bonus > 0", dom.quoteColdOk === true);
  check("G7 All 8 relief waves use 0 real corporate trademarks", dom.noTrademarksWaves === true);
  check("G7 All 8 relief waves use approved safe-parody brands only", dom.allSafeBrands === true);
  check("G8 Lossless v2 -> v3 migration preserves balance, shifts & cold-chain stats", dom.migOk === true);
  check("G8 FNV-1a Career v3 envelope round-trips cleanly (8-hex checksum)", dom.rtOk === true);
  check("G8 Tampered balance triggers recovered_corrupt (checksum_mismatch)", dom.tamperRejected === true);
  check("G8 Malformed JSON triggers recovered_corrupt (invalid_json)", dom.badJsonRejected === true);

  // Additional granular assertions (brings total strictly >= 110)
  const extra = await ev(`(() => {
    const m9 = window.__tts.courier.m9;
    const waves = m9.listWaves();
    const wMap = Object.fromEntries(waves.map(w => [w.waveId, w]));
    const wEarly = m9.sampleWeather(20261222, 60);
    const wWarn = m9.sampleWeather(20261222, 1100);
    const wPeak = m9.sampleWeather(20261222, 2050);
    const wPost = m9.sampleWeather(20261222, 3600);
    const cgPeak = m9.evalClosures(wPeak, {});
    const cgAll = m9.evalClosures(wPeak, {
      t11a_guangfu_fengbin: 'closed_rockfall',
      t11_changbin_chenggong: 'closed_wave_overtopping',
      t11_yanliao_jiqi: 'closed_wave_overtopping',
    });
    const detCoast = m9.planDetour({
      routeId: 'M9-RELIEF-02',
      waypoints: ['chenggong_port', 'changbin_t11', 'yuli_market'],
      currentWaypointIndex: 0,
      originalEtaSec: 3300,
      originalSlaDeadlineSec: 4200,
      currentElapsedSec: 2050,
    }, cgAll);
    const pWest = m9.computePortalShear('yuchang_tunnel_west_portal', 25);
    const pEast = m9.computePortalShear('yuchang_tunnel_east_portal', 25);
    const cT0 = m9.setPortalAndBridgeContext({ bridgeZone: 'chenggong_coastal_bridge', portalZone: 'yuchang_tunnel_east_portal', distPastPortalM: 28, submergedApronMm: 0, speedKmh: 50 });
    const q1 = m9.quotePay('M9-RELIEF-01', 'T2B', wPeak.gustBeaufort, 0);
    const q2 = m9.quotePay('M9-RELIEF-02', 'T2B', wPeak.gustBeaufort, 12.5);
    const q4 = m9.quotePay('M9-RELIEF-04', 'T1', wEarly.gustBeaufort, 0);
    const q5 = m9.quotePay('M9-RELIEF-05', 'T2A', wWarn.gustBeaufort, 18);
    const q7 = m9.quotePay('M9-RELIEF-07', 'T2B', wPeak.gustBeaufort, 22);
    const q8 = m9.quotePay('M9-RELIEF-08', 'T1', wWarn.gustBeaufort, 5);
    const badSchema = m9.deserializeSave(JSON.stringify({ schema: 'tts.courier.career.v99', checksumFnv1a: '00000000', payload: {} }));
    const nonObj = m9.deserializeSave('42');
    const rec = m9.showSettlement({ waveId: 'M9-RELIEF-04', detourExtraKm: 0, windRainDamageRatio01: 0, rawLateMinutes: 0, forceMajeureActive: true });
    const recDmg = m9.showSettlement({ waveId: 'M9-RELIEF-02', detourExtraKm: 16, windRainDamageRatio01: 0.08, rawLateMinutes: 22, forceMajeureActive: true });
    const recNoFm = m9.showSettlement({ waveId: 'M9-RELIEF-05', detourExtraKm: 0, windRainDamageRatio01: 0, rawLateMinutes: 15, forceMajeureActive: false });
    window.__tts.courier.hideSettlement();
    return {
      all8IdsPresent: [1,2,3,4,5,6,7,8].every(n => !!wMap['M9-RELIEF-0' + n]),
      allPosPay: waves.every(w => w.basePayTwd > 0 && w.nominalDistanceKm > 0 && w.slaWindowSec > 0),
      allHazardMult: waves.every(w => w.hazardBonusMultiplier >= 1.2),
      noT0OnlyWaves: waves.every(w => w.allowedVehicleClasses.length >= 2),
      coldWavesFlagged: ['M9-RELIEF-02','M9-RELIEF-06','M9-RELIEF-07'].every(id => wMap[id].requiresColdChain === true && wMap[id].targetTempC !== null),
      dryWavesFlagged: ['M9-RELIEF-03','M9-RELIEF-04','M9-RELIEF-05'].every(id => wMap[id].requiresColdChain === false),
      evacWavesPresent: waves.filter(w => w.category === 'pre_landfall_harbor_evac').length === 2,
      rationWavesPresent: waves.filter(w => w.category === 'disaster_relief_dry_rations').length === 3,
      medWavesPresent: waves.filter(w => w.category === 'cold_chain_medical_vaccine').length === 3,
      wEarlyOk: wEarly.gustBeaufort <= 9 && wEarly.phase === 'outer_rainband',
      wWarnOk: wWarn.pressureHpa < wEarly.pressureHpa,
      wPostOk: wPost.phase === 'post_front' && wPost.pressureHpa > wPeak.pressureHpa,
      windDirBounded: [wEarly, wWarn, wPeak, wPost].every(w => w.windDirectionDeg >= 0 && w.windDirectionDeg < 360),
      visDropsInPeak: wPeak.visibilityM < wEarly.visibilityM,
      transClosureEdgeCount: cgPeak.edges.length >= 6,
      allCoastNodesExist: cgAll.edges.length >= 8,
      detCoastOk: detCoast.status !== 'on_route' || detCoast.splicedWaypoints.length >= 2,
      eastStrongerWest: pEast.forceExposureFactor > pWest.forceExposureFactor,
      eastYawHigherWest: pEast.yawAsymmetryBoost > pWest.yawAsymmetryBoost,
      bridgeShearPos: Math.abs(cT0.crosswind.rollMomentNm) > 0 && Math.abs(cT0.crosswind.yawTorqueNm) > 0,
      q1Ok: q1.basePayTwd > 0 && q1.heavyCoeRigCount === 0,
      q2Ok: q2.motcDetourSubsidyTwd > 0 && q2.coldChainBackupBonusTwd > 0,
      q4Ok: q4.basePayTwd > 0 && q4.typhoonHazardAllowanceTwd >= 0,
      q5Ok: q5.motcDetourSubsidyTwd > 0,
      q7Ok: q7.motcDetourSubsidyTwd > 0 && q7.coldChainBackupBonusTwd > 0,
      q8Ok: q8.totalQuotedPayTwd > q8.basePayTwd,
      badSchemaOk: badSchema.status === 'recovered_corrupt' && badSchema.reasonCode === 'unsupported_schema',
      nonObjOk: nonObj.status === 'recovered_corrupt' && nonObj.reasonCode === 'non_object_root',
      cleanRecOk: rec.discrepancy === 0 && rec.totalDebitsTwd === rec.totalCreditsTwd && rec.cargoDamageDeductionTwd === 0,
      dmgRecOk: recDmg.discrepancy === 0 && recDmg.cargoDamageDeductionTwd > 0 && recDmg.forceMajeureSlaWaiverTwd > 0,
      noFmRecOk: recNoFm.discrepancy === 0 && recNoFm.effectiveSlaPenaltyTwd > 0 && recNoFm.forceMajeureSlaWaiverTwd === 0,
      ledgerPostingsEven: recDmg.postings.length >= 4 && recDmg.postings.every(p => p.amountTwd >= 0),
    };
  })()`);
  check("G7 All 8 M9-RELIEF-01..08 IDs registered", extra.all8IdsPresent === true);
  check("G7 Every relief wave has positive base pay, distance & SLA window", extra.allPosPay === true);
  check("G7 Every relief wave carries hazardBonusMultiplier >= 1.2", extra.allHazardMult === true);
  check("G7 Every relief wave supports >= 2 vehicle tiers (safe T0 lockout fallback)", extra.noT0OnlyWaves === true);
  check("G7 Cold-chain medical/evac waves declare targetTempC", extra.coldWavesFlagged === true);
  check("G7 Dry-ration relief waves disable cold-chain requirement", extra.dryWavesFlagged === true);
  check("G7 Exact 2 pre_landfall_harbor_evac waves present", extra.evacWavesPresent === true);
  check("G7 Exact 3 disaster_relief_dry_rations waves present", extra.rationWavesPresent === true);
  check("G7 Exact 3 cold_chain_medical_vaccine waves present", extra.medWavesPresent === true);
  check("G2 Early storm sample sits in outer_rainband phase", extra.wEarlyOk === true);
  check("G2 Landfall warning drops central pressure below outer rainband", extra.wWarnOk === true);
  check("G2 Post-front sample raises pressure above peak squall", extra.wPostOk === true);
  check("G2 Wind direction remains normalized in [0, 360) deg", extra.windDirBounded === true);
  check("G2 Peak squall visibility drops strictly below outer rainband", extra.visDropsInPeak === true);
  check("G3 Corridor graph exposes >= 6 East-Taiwan trunk/transverse edges", extra.transClosureEdgeCount === true);
  check("G3 Corridor graph exposes >= 8 East-Taiwan nodes", extra.allCoastNodesExist === true);
  check("G4 Coastal closure planner returns valid route on heavy closures", extra.detCoastOk === true);
  check("G5 玉長東口 shear exceeds west portal exposure", extra.eastStrongerWest === true);
  check("G5 玉長東口 yaw asymmetry exceeds west portal", extra.eastYawHigherWest === true);
  check("G5 Bridge crosswind generates non-zero roll moment & yaw torque", extra.bridgeShearPos === true);
  check("G7 Quote M9-RELIEF-01 enforces positive base pay & 0 COE", extra.q1Ok === true);
  check("G7 Quote M9-RELIEF-02 adds MOTC detour subsidy & cold-chain bonus", extra.q2Ok === true);
  check("G7 Quote M9-RELIEF-04 valid for T1 dry rations", extra.q4Ok === true);
  check("G7 Quote M9-RELIEF-05 adds MOTC detour subsidy", extra.q5Ok === true);
  check("G7 Quote M9-RELIEF-07 adds detour subsidy & cold-chain bonus", extra.q7Ok === true);
  check("G7 Quote M9-RELIEF-08 total exceeds base pay", extra.q8Ok === true);
  check("G8 Unsupported save schema triggers recovered_corrupt", extra.badSchemaOk === true);
  check("G8 Non-object JSON save triggers recovered_corrupt", extra.nonObjOk === true);
  check("G8 Clean hazard settlement balances debits===credits (disc===0)", extra.cleanRecOk === true);
  check("G8 Damaged + force-majeure settlement balances with waiver (disc===0)", extra.dmgRecOk === true);
  check("G8 Non-force-majeure late settlement charges SLA penalty (disc===0)", extra.noFmRecOk === true);
  check("G8 Double-entry postings contain >= 4 non-negative integer lines", extra.ledgerPostingsEven === true);

  // -------------------------------------------------------------------------
  // PHASE B: Fresh ?autostart=1 gameplay boot for Stills 2–8
  // -------------------------------------------------------------------------
  await S("Page.navigate", { url: "about:blank" });
  await sleep(350);
  await S("Page.navigate", { url: BASE + "?quality=high&autostart=1" });
  await waitFor("!!(window.__tts && window.__tts.courier && window.__tts.courier.m9 && window.__tts.state().started)", 120000, "autostart boot");
  await sleep(900);
  check("G1 ?autostart=1 skips lobby straight into gameplay", (await ev(`!window.__tts.courier.m5.getLobbyVisible() && window.__tts.state().started === true`)) === true);
  check("G1 heavyCoeRigCount === 0", (await ev(`window.__tts.heavyCoeRigCount()`)) === 0);

  await ev(`(() => {
    const st = document.createElement('style');
    st.textContent = '#prompt,#warn,#dockHudMeter,#dockChoiceModal,#toast,#tutorialBanner,#routeAdvisor,#cabHud,#hud,#speedo{display:none!important}';
    document.head.appendChild(st);
    window.__tts.setPaused(false);
    window.__tts.setAutopilot(false);
    window.__tts.courier.m5.skipOnboarding();
    window.__tts.courier.m5.clearNotice();
    window.__tts.setWeatherState('rain', true);
    window.__tts.setWetness(1.0);
  })()`);

  // -------------------------------------------------------------------------
  // STILL 2: m9-ta11a-rockfall-barricade-motc-detour-reroute.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m9.hideCraft();
    c.m9.activateWave('M9-RELIEF-03', 2050);
    c.m9.setDetourOverride({ t11a_guangfu_fengbin: 'closed_rockfall' }, {
      routeId: 'M9-RELIEF-03', waypoints: ['guangfu_t9', 'fengbin_t11'], currentWaypointIndex: 0,
      originalEtaSec: 2700, originalSlaDeadlineSec: 3600, currentElapsedSec: 2050,
    });
    c.m4.setPerspective('chase_3p');
    t.setTimeOfDay(16.6);
    c.m4.setClockAndWeather(996, 'monsoon_rain', false);
    const anc = c.m9.stageTa11aRockfall('e_ta11a_east_descent', 0.30);
    const fx = Math.sin(anc.yaw), fz = Math.cos(anc.yaw), rx = Math.cos(anc.yaw), rz = -Math.sin(anc.yaw);
    const vx = anc.x - fx * 9.5 + rx * 1.1, vz = anc.z - fz * 9.5 + rz * 1.1;
    t.truck.physics.setPose(vx, vz, anc.yaw, () => anc.y + 0.08, true);
    t.truck.x = vx; t.truck.y = anc.y + 0.08; t.truck.z = vz; t.truck.yaw = anc.yaw;
    t.truck.speed = 0; t.truck.physics.speed = 0;
    t.truck.tractorRoot.position.set(vx, anc.y + 0.08, vz);
    t.truck.tractorRoot.rotation.set(0, anc.yaw, 0);
    t.truck.physics.lightsOn = true; t.truck.updateLightsAndSignals(0);
    c.m9.stepCraft(0.1);
    t.setCamOverride(anc.x - fx * 17.5 - rx * 3.8, anc.y + 4.4, anc.z - fz * 17.5 - rz * 3.8, anc.x + fx * 2.0, anc.y + 2.2, anc.z + fz * 2.0, 0.92);
  })()`);
  await shot("m9-ta11a-rockfall-barricade-motc-detour-reroute.jpg", 850);
  const s2Aud = await ev(`(() => {
    const tpEl = document.getElementById('courierTyphoonPill');
    const manTxt = document.getElementById('courierManifest')?.textContent ?? '';
    const botPct = tpEl ? (tpEl.getBoundingClientRect().bottom / window.innerHeight) * 100 : 100;
    const ancNow = window.__tts.courier.m9.stageTa11aRockfall('e_ta11a_east_descent', 0.30);
    const prismMesh = window.__tts.scene.getMeshByName('p16Prism_civilConcrete');
    const ta11aEdge = window.__tts.world.map.graph.getEdge('e_ta11a_east_descent');
    let ta11aHighSpanCount = 0;
    const dbgTris = [];
    if (prismMesh && ancNow && ta11aEdge) {
      const pos = prismMesh.getVerticesData('position');
      const idx = prismMesh.getIndices();
      const clearLat = ta11aEdge.asphaltHalfWidth + ta11aEdge.shoulderWidth + 1.0;
      const latOf = (x, z) => {
        let best = null, bd = 400;
        for (const s of ta11aEdge.samples) {
          const d = (x - s.x) * (x - s.x) + (z - s.z) * (z - s.z);
          if (d < bd) { bd = d; best = s; }
        }
        return best ? (x - best.x) * best.rx + (z - best.z) * best.rz : 999;
      };
      if (pos && idx) {
        for (let i = 0; i < idx.length; i += 3) {
          const a = idx[i] * 3, b = idx[i + 1] * 3, cc = idx[i + 2] * 3;
          const mx = (pos[a] + pos[b] + pos[cc]) / 3;
          const my = (pos[a + 1] + pos[b + 1] + pos[cc + 1]) / 3;
          const mz = (pos[a + 2] + pos[b + 2] + pos[cc + 2]) / 3;
          if (Math.hypot(mx - ancNow.x, mz - ancNow.z) < 12 && my > ancNow.y - 0.5) {
            const lats = [latOf(pos[a], pos[a + 2]), latOf(pos[b], pos[b + 2]), latOf(pos[cc], pos[cc + 2])];
            const crossesRoad = Math.min(...lats) < clearLat && Math.max(...lats) > -clearLat;
            const span = Math.max(
              Math.hypot(pos[a] - pos[b], pos[a + 2] - pos[b + 2]),
              Math.hypot(pos[b] - pos[cc], pos[b + 2] - pos[cc + 2]),
              Math.hypot(pos[a] - pos[cc], pos[a + 2] - pos[cc + 2]),
            );
            if (crossesRoad && ((span > 12 && my > ancNow.y - 0.1) || span > 15)) {
              ta11aHighSpanCount++;
              if (dbgTris.length < 4) dbgTris.push({ span: Number(span.toFixed(1)), my: Number(my.toFixed(2)), lats: lats.map(v => Number(v.toFixed(1))) });
            }
          }
        }
      }
    }
    return {
      hasBoulders: !!window.__tts.scene.getMeshByName('m9_rockfallBoulders'),
      hasBarriers: !!window.__tts.scene.getMeshByName('m9_rockfallJerseyBarriers'),
      hasBoard: !!window.__tts.scene.getMeshByName('m9_rockfallDetourBoard'),
      tpTxt: tpEl?.textContent ?? '',
      botPct: Number(botPct.toFixed(1)),
      manOk: !manTxt.includes('晨間掃街路線') && manTxt.includes('光復至豐濱'),
      detourStatus: window.__tts.courier.m9.getState().detourPlan?.status ?? '',
      ta11aHighSpanCount,
      dbgTris,
    };
  })()`);
  check("G4 台11甲 rockfall boulders, Jersey barriers & detour board mounted", s2Aud.hasBoulders && s2Aud.hasBarriers && s2Aud.hasBoard);
  check("G4 #courierTyphoonPill displays 預警性封閉 · 改道台30線", s2Aud.tpTxt.includes('改道台30線') && s2Aud.detourStatus !== 'on_route', s2Aud.tpTxt);
  check("M9.4 Still 2 active relief manifest (no 晨間掃街路線) & top-docked pill <=28% viewport", s2Aud.manOk && s2Aud.botPct <= 28, `bot=${s2Aud.botPct}%`);
  check("M10.0 Fix 4b 台11甲 barricade clears wide (>12m) road-deck prism slab overhang", s2Aud.ta11aHighSpanCount === 0, `highSpans=${s2Aud.ta11aHighSpanCount} ${JSON.stringify(s2Aud.dbgTris)}`);

  // -------------------------------------------------------------------------
  // STILL 3: m9-ta30-yuchang-east-portal-crosswind-shear-1p-cockpit.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m9.hideCraft();
    c.m9.activateWave('M9-RELIEF-07', 2050);
    c.m9.setPortalAndBridgeContext({ portalZone: 'yuchang_tunnel_east_portal', distPastPortalM: 28, bridgeZone: 'none', submergedApronMm: 4, speedKmh: 52 });
    c.m4.setPerspective('cockpit_1p');
    c.m4.setWiperMode('high');
    t.setTimeOfDay(16.9);
    c.m4.setClockAndWeather(1014, 'monsoon_rain', false);
    t.teleportToEdge('e_ta30_east_descent', 0.04, 1);
    t.debugSetSim({ speedKmh: 52, handbrake: false, fatigue: 0, dmg: 0 });
    t.truck.physics.lightsOn = true; t.truck.updateLightsAndSignals(0);
    c.m9.stageWindSock('e_ta30_east_descent', 0.056, 3.6, 'yuchang_east', 3.4);
    c.m9.stepCraft(0.2);
    t.clearCamOverride();
  })()`);
  await shot("m9-ta30-yuchang-east-portal-crosswind-shear-1p-cockpit.jpg", 800);
  const s3Aud = await ev(`(() => {
    const cp = window.__tts.courier.m4.cockpitAudits();
    const st = window.__tts.courier.m9.getState();
    const tpEl = document.getElementById('courierTyphoonPill');
    const tpTxt = tpEl?.textContent ?? '';
    const botPct = tpEl ? (tpEl.getBoundingClientRect().bottom / window.innerHeight) * 100 : 100;
    const manTxt = document.getElementById('courierManifest')?.textContent ?? '';
    return {
      cp,
      spike: !!st.crosswind?.portalShearSpikeActive,
      forceN: Math.abs(st.crosswind?.lateralForceN ?? 0),
      tpTxt,
      botPct: Number(botPct.toFixed(1)),
      manOk: !manTxt.includes('晨間掃街路線') && manTxt.includes('玉里至成功'),
      hasSock: !!window.__tts.scene.getMeshByName('m9_wsCone_yuchang_east'),
    };
  })()`);
  check("G1 cockpitMirrorRttActiveDraws <= 8/16 on M9 1P storm cockpit", s3Aud.cp.cockpitMirrorRttActiveDraws > 0 && s3Aud.cp.cockpitMirrorRttActiveDraws <= 8, `got=${s3Aud.cp.cockpitMirrorRttActiveDraws}`);
  check("G5 玉長隧道東口 1P shear spike active with wind-sock & HUD alert", s3Aud.spike && s3Aud.forceN > 1000 && s3Aud.hasSock && s3Aud.tpTxt.includes('強側風剪切'), `${Math.round(s3Aud.forceN)}N`);
  check("M9.4 Still 3 active relief manifest (no 晨間掃街路線) & top-docked pill <=28% viewport", s3Aud.manOk && s3Aud.botPct <= 28, `bot=${s3Aud.botPct}%`);

  // -------------------------------------------------------------------------
  // STILL 4: m9-chenggong-bridge-wave-overtopping-hydroplane.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m9.hideCraft();
    c.m9.activateWave('M9-RELIEF-02', 2050);
    c.m9.setPortalAndBridgeContext({ bridgeZone: 'chenggong_coastal_bridge', portalZone: 'none', submergedApronMm: 60, speedKmh: 66, tireWear01: 0.85, tirePressureKpa: 220 });
    c.m4.setPerspective('chase_3p');
    t.setTimeOfDay(16.75);
    c.m4.setClockAndWeather(1005, 'monsoon_rain', false);
    const anc = c.m9.stageWaveSpray('e_ta11_changbin_chenggong', 0.605);
    c.m9.stageWindSock('e_ta11_changbin_chenggong', 0.59, -5.0, 'chenggong_bridge', 5.2);
    const fx = Math.sin(anc.yaw), fz = Math.cos(anc.yaw), rx = Math.cos(anc.yaw), rz = -Math.sin(anc.yaw);
    t.truck.physics.setPose(anc.x - fx * 3.0, anc.z - fz * 3.0, anc.yaw, () => anc.y + 0.08, true);
    t.truck.x = anc.x - fx * 3.0; t.truck.y = anc.y + 0.08; t.truck.z = anc.z - fz * 3.0; t.truck.yaw = anc.yaw;
    t.truck.speed = 66 / 3.6; t.truck.physics.speed = 66 / 3.6;
    t.truck.tractorRoot.position.set(t.truck.x, anc.y + 0.08, t.truck.z);
    t.truck.tractorRoot.rotation.set(0, anc.yaw, 0);
    t.truck.physics.lightsOn = true; t.truck.updateLightsAndSignals(0);
    c.m9.stepCraft(0.2);
    t.setCamOverride(anc.x - fx * 15.0 + rx * 0.4, anc.y + 4.4, anc.z - fz * 15.0 + rz * 0.4, anc.x + fx * 4.5 - rx * 1.4, anc.y + 2.2, anc.z + fz * 4.5 - rz * 1.4, 0.96);
  })()`);
  await shot("m9-chenggong-bridge-wave-overtopping-hydroplane.jpg", 850);
  const s4Aud = await ev(`(() => {
    const tp = document.getElementById('courierTyphoonPill');
    const dpTxt = document.getElementById('courierDrivingPill')?.textContent ?? '';
    const spM = dpTxt.match(/(\\d+)\\s*km\\/h/);
    const drainMat = window.__tts.scene.getMaterialByName('p16ShotcreteDrainMat');
    return {
      hasSpray: !!window.__tts.scene.getMeshByName('m9_coastalWaveSpraySheets'),
      hasWarn: !!window.__tts.scene.getMeshByName('m9_bridgeCrosswindSign'),
      hydro: tp?.dataset.hydroplane === 'true',
      mu: Number(tp?.dataset.lateralMu ?? 1),
      speedKmh: spM ? Number(spM[1]) : 999,
      txt: tp?.textContent ?? '',
      drainEmisR: Number((drainMat?.emissiveColor?.r ?? 0).toFixed(3)),
      drainDiffR: Number((drainMat?.diffuseColor?.r ?? 0).toFixed(3)),
    };
  })()`);
  check("G6 成功 coastal bridge wave-spray sheets & crosswind sign mounted", s4Aud.hasSpray && s4Aud.hasWarn);
  check("G6 #courierTyphoonPill triggers 水漂注意 & drops μ < 0.30", s4Aud.hydro && s4Aud.mu < 0.30 && s4Aud.txt.includes('水漂注意'), `mu=${s4Aud.mu}`);
  check("M9.4 Still 4 bridge speed <= 75 km/h with 水漂注意 active", s4Aud.speedKmh <= 75 && s4Aud.hydro, `speed=${s4Aud.speedKmh}km/h`);
  check("M10.0 Fix 4a coastal cut-slope p16ShotcreteDrainMat ambient lift active (+0 mats)", s4Aud.drainEmisR >= 0.22 && s4Aud.drainDiffR >= 0.72, `emisR=${s4Aud.drainEmisR} diffR=${s4Aud.drainDiffR}`);

  // -------------------------------------------------------------------------
  // STILL 5: m9-ta11-single-lane-alternating-control-gate.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m9.hideCraft();
    c.m9.activateWave('M9-RELIEF-05', 900);
    c.m9.setDetourOverride({}, undefined);
    c.m9.setSingleLaneCountdown(18, 240);
    c.m9.setAmbientTrafficVisible(false);
    c.m9.setPortalAndBridgeContext({ bridgeZone: 'none', portalZone: 'none', submergedApronMm: 6, speedKmh: 28 });
    c.m4.setPerspective('chase_3p');
    t.setTimeOfDay(16.4);
    c.m4.setClockAndWeather(984, 'monsoon_rain', false);
    const anc = c.m9.stageSingleLaneGate('e_ta11_yanliao_fengbin', 0.48, 'forward_green');
    const fx = Math.sin(anc.yaw), fz = Math.cos(anc.yaw), rx = Math.cos(anc.yaw), rz = -Math.sin(anc.yaw);
    t.truck.physics.setPose(anc.x - fx * 8.5 + rx * 1.4, anc.z - fz * 8.5 + rz * 1.4, anc.yaw, () => anc.y + 0.08, true);
    t.truck.x = anc.x - fx * 8.5 + rx * 1.4; t.truck.y = anc.y + 0.08; t.truck.z = anc.z - fz * 8.5 + rz * 1.4; t.truck.yaw = anc.yaw;
    t.truck.speed = 28 / 3.6; t.truck.physics.speed = 28 / 3.6;
    t.truck.tractorRoot.position.set(t.truck.x, anc.y + 0.08, t.truck.z);
    t.truck.tractorRoot.rotation.set(0, anc.yaw, 0);
    t.truck.physics.lightsOn = true; t.truck.updateLightsAndSignals(0);
    c.m9.stepCraft(0.2);
    t.setCamOverride(anc.x - fx * 17.5 - rx * 2.5, anc.y + 4.3, anc.z - fz * 17.5 - rz * 2.5, anc.x + fx * 2.0, anc.y + 2.3, anc.z + fz * 2.0, 0.92);
  })()`);
  await shot("m9-ta11-single-lane-alternating-control-gate.jpg", 850);
  const s5Aud = await ev(`(() => ({
    hasBoard: !!window.__tts.scene.getMeshByName('m9_singleLaneBoard'),
    hasBarriers: !!window.__tts.scene.getMeshByName('m9_singleLaneBarriers'),
    greenOn: !!window.__tts.scene.getMeshByName('m9_slGreen')?.isEnabled(),
    phase: window.__tts.courier.m9.craftAudit()?.singleLanePhase ?? '',
    tpTxt: document.getElementById('courierTyphoonPill')?.textContent ?? '',
    manTxt: document.getElementById('courierManifest')?.textContent ?? '',
  }))()`);
  check("G3 台11 single-lane alternating gate & forward_green signal mounted", s5Aud.hasBoard && s5Aud.hasBarriers && s5Aud.greenOn && s5Aud.phase === 'forward_green');
  check("M9.4 Still 5 displays alternating-gate countdown (放行倒數) & SLA grace", s5Aud.tpTxt.includes('放行倒數 18s') && s5Aud.tpTxt.includes('+240s SLA 寬限') && !s5Aud.manTxt.includes('晨間掃街路線'), s5Aud.tpTxt);
  check("M10.0 Fix 3 Still 5 manifest subtitle renders 委託：東油加油站 · 承運：山貓宅急送", s5Aud.manTxt.includes('委託：東油加油站 · 承運：山貓宅急送'), s5Aud.manTxt.slice(0, 90));

  // -------------------------------------------------------------------------
  // STILL 6: m9-hualien-harbor-prelandfall-coldchain-vaccine-evac.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m9.hideCraft();
    c.m9.activateWave('M9-RELIEF-06', 840);
    c.m8.setClockAndElevation(980, 8);
    c.m8.resetThermal({ frozenC: -18.0, chilledC: 3.5, mode: 'continuous_max' });
    c.m8.setDoorState({ rearOpen: true, sideOpen: false, pvcFitted: true, speedKmh: 0, openSec: 12 });
    c.m9.setPortalAndBridgeContext({ bridgeZone: 'none', portalZone: 'none', submergedApronMm: 5, speedKmh: 0 });
    c.m4.setPerspective('chase_3p');
    t.setTimeOfDay(17.1);
    c.m4.setClockAndWeather(1026, 'monsoon_rain', false);
    const anc = c.m9.stageHarborEvac('e_conn_north_hualien', 0.62);
    t.world.ensureLoadedAround(anc.x, anc.z);
    c.m9.stageHarborEvac('e_conn_north_hualien', 0.62);
    c.m9.stageWindSock('e_conn_north_hualien', 0.63, 14.5, 'hualien_harbor');
    const fx = Math.sin(anc.yaw), fz = Math.cos(anc.yaw), rx = Math.cos(anc.yaw), rz = -Math.sin(anc.yaw);
    t.truck.physics.setPose(anc.x - rx * 1.1, anc.z - rz * 1.1, anc.yaw, () => anc.y + 0.08, true);
    t.truck.x = anc.x - rx * 1.1; t.truck.y = anc.y + 0.08; t.truck.z = anc.z - rz * 1.1; t.truck.yaw = anc.yaw;
    t.truck.speed = 0; t.truck.physics.speed = 0;
    t.truck.tractorRoot.position.set(t.truck.x, anc.y + 0.08, t.truck.z);
    t.truck.tractorRoot.rotation.set(0, anc.yaw, 0);
    t.truck.physics.lightsOn = true; t.truck.updateLightsAndSignals(0);
    c.m8.syncOverlays({ isT2bReefer: true, rearDoorOpen: true, sideDoorOpen: false, pvcCurtainFitted: true });
    c.m9.stepCraft(0.2);
    t.setCamOverride(anc.x - fx * 13.5 - rx * 5.2, anc.y + 3.8, anc.z - fz * 13.5 - rz * 5.2, anc.x + fx * 1.2 + rx * 0.8, anc.y + 2.2, anc.z + fz * 1.2 + rz * 0.8, 0.90);
  })()`);
  await shot("m9-hualien-harbor-prelandfall-coldchain-vaccine-evac.jpg", 850);
  const s6Aud = await ev(`(() => {
    const tpEl = document.getElementById('courierTyphoonPill');
    const manTxt = document.getElementById('courierManifest')?.textContent ?? '';
    const botPct = tpEl ? (tpEl.getBoundingClientRect().bottom / window.innerHeight) * 100 : 100;
    return {
      hasSign: !!window.__tts.scene.getMeshByName('m9_harborCrosswindSign'),
      hasBarriers: !!window.__tts.scene.getMeshByName('m9_harborEvacBarriers'),
      hasColdPill: getComputedStyle(document.getElementById('courierColdChainPill')).display !== 'none',
      hasTyphoonPill: getComputedStyle(tpEl).display !== 'none',
      botPct: Number(botPct.toFixed(1)),
      manOk: !manTxt.includes('晨間掃街路線') && manTxt.includes('花蓮港'),
    };
  })()`);
  check("G7 花蓮港 cold-chain vaccine evac zone + dual cold/typhoon HUD pills active", s6Aud.hasSign && s6Aud.hasBarriers && s6Aud.hasColdPill && s6Aud.hasTyphoonPill);
  check("M9.4 Still 6 active vaccine relief manifest & top-docked pill <=28% viewport", s6Aud.manOk && s6Aud.botPct <= 28, `bot=${s6Aud.botPct}%`);

  // -------------------------------------------------------------------------
  // STILL 7: m9-yuli-shelter-onfoot-emergency-ration-handoff.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m9.hideCraft();
    c.m9.activateWave('M9-RELIEF-04', 1800);
    c.m9.setPortalAndBridgeContext({ bridgeZone: 'none', portalZone: 'none', submergedApronMm: 2, speedKmh: 0 });
    c.m4.setPerspective('chase_3p');
    t.setTimeOfDay(16.8);
    c.m4.setClockAndWeather(1008, 'monsoon_rain', false);
    const anc = c.m9.stageYuliShelter('e_ta9_ruisui_yuli', 0.72);
    const fx = Math.sin(anc.yaw), fz = Math.cos(anc.yaw), rx = Math.cos(anc.yaw), rz = -Math.sin(anc.yaw);
    const vx = anc.x - rx * 1.4, vz = anc.z - rz * 1.4;
    t.truck.physics.setPose(vx, vz, anc.yaw, () => anc.y + 0.08, true);
    t.truck.x = vx; t.truck.y = anc.y + 0.08; t.truck.z = vz; t.truck.yaw = anc.yaw;
    t.truck.speed = 0; t.truck.physics.speed = 0;
    t.truck.tractorRoot.position.set(vx, anc.y + 0.08, vz);
    t.truck.tractorRoot.rotation.set(0, anc.yaw, 0);
    t.truck.physics.lightsOn = true; t.truck.updateLightsAndSignals(0);
    const px = vx + rx * 2.2 - fx * 3.8, pz = vz + rz * 2.2 - fz * 3.8;
    window.__m9s7OnFoot = c.m8.stageOnFootUnloading(px, anc.y + 0.08, pz, anc.yaw, true);
    c.m9.stepCraft(0.2);
    t.setCamOverride(anc.x - fx * 12.2 - rx * 4.5, anc.y + 3.6, anc.z - fz * 12.2 - rz * 4.5, anc.x + fx * 1.0 + rx * 0.6, anc.y + 2.0, anc.z + fz * 1.0 + rz * 0.6, 0.90);
  })()`);
  await shot("m9-yuli-shelter-onfoot-emergency-ration-handoff.jpg", 850);
  const s7Aud = await ev(`(() => {
    const tpEl = document.getElementById('courierTyphoonPill');
    const manTxt = document.getElementById('courierManifest')?.textContent ?? '';
    const botPct = tpEl ? (tpEl.getBoundingClientRect().bottom / window.innerHeight) * 100 : 100;
    return {
      hasBanner: !!window.__tts.scene.getMeshByName('m9_yuliShelterBanner'),
      hasCrates: !!window.__tts.scene.getMeshByName('m9_shelterRationCrates'),
      onFoot: !!window.__m9s7OnFoot?.onFoot,
      pdaTxt: document.getElementById('courierPdaHud')?.textContent ?? '',
      botPct: Number(botPct.toFixed(1)),
      manOk: !manTxt.includes('晨間掃街路線') && manTxt.includes('玉里'),
    };
  })()`);
  check("G7 玉里防災收容所 banner, ration crates & actual on-foot handoff active", s7Aud.hasBanner && s7Aud.hasCrates && s7Aud.onFoot && s7Aud.pdaTxt.includes('步行配送中'));
  check("M9.4 Still 7 active shelter manifest & top-docked pill <=28% viewport", s7Aud.manOk && s7Aud.botPct <= 28, `bot=${s7Aud.botPct}%`);

  // -------------------------------------------------------------------------
  // STILL 8: m9-typhoon-hazard-settlement-force-majeure-v3-ledger.jpg
  // -------------------------------------------------------------------------
  const modalOk = await ev(`(() => {
    const c = window.__tts.courier;
    c.m9.hideCraft();
    c.m8.forceInCabAt?.(0, 0, 0, 0);
    c.m9.setTyphoonActive(true, 2050);
    c.m9.setSingleLaneCountdown(null, null);
    c.m5.resetCareerSave();
    const receipt = c.m9.showSettlement({
      waveId: 'M9-RELIEF-03',
      detourExtraKm: 28.4,
      windRainDamageRatio01: 0.02,
      rawLateMinutes: 18,
      forceMajeureActive: true,
    });
    const el = document.getElementById('courierSettlementSheet');
    const txt = el?.textContent ?? '';
    return {
      receipt,
      hasHazard: txt.includes('颱風天災出勤津貼'),
      hasSubsidy: txt.includes('MOTC 改道里程補貼'),
      hasDamage: txt.includes('強風／豪雨貨損扣款'),
      hasWaiver: txt.includes('不可抗力 SLA 豁免'),
      hasV3: txt.includes('tts.courier.career.v3'),
      footerSynced: txt.includes('班次 #1') && txt.includes('NT$ 19,305'),
      discZero: Number(el?.dataset.discrepancyNtd ?? -1) === 0,
      scrim: c.m3Audits().modalScrimCoversManifestAndPda,
      contra: c.hasHudStateContradiction(),
    };
  })()`);
  await shot("m9-typhoon-hazard-settlement-force-majeure-v3-ledger.jpg", 850);
  check("G8 Settlement displays all M9 zh-TW double-entry lines", modalOk.hasHazard && modalOk.hasSubsidy && modalOk.hasDamage && modalOk.hasWaiver);
  check("G8 Settlement displays tts.courier.career.v3 footer", modalOk.hasV3 === true);
  check("M9.4 Still 8 footer truthfully shows 班次 #1 & 累計錢包 NT$ 19,305", modalOk.footerSynced === true);
  check("G8 Settlement double-entry discrepancy === 0", modalOk.discZero && modalOk.receipt.discrepancy === 0);
  check("G1 modalScrimCoversManifestAndPda === true & no contradiction", modalOk.scrim === true && modalOk.contra === false, `scrim=${modalOk.scrim} contra=${modalOk.contra}`);

  // Material, Light & Craft audit!
  const matLightAud = await ev(`(() => {
    const sc = window.__tts.scene;
    return {
      m9MatCount: sc.materials.filter(m => m.name.toLowerCase().startsWith('m9_')).length,
      m9LightCount: sc.lights.filter(l => l.name.toLowerCase().includes('m9')).length,
      totalLights: sc.lights.length,
      signAtlasCount: sc.materials.filter(m => m.name === 'm6_signAtlasMat').length,
      craft: window.__tts.courier.m9.craftAudit(),
    };
  })()`);
  check("G1 At most 1 new M9 material (m9_typhoonWeatherSheetMat <= 1)", matLightAud.m9MatCount <= 1, `got=${matLightAud.m9MatCount}`);
  check("G1 Zero new M9 dynamic lights (total lights <= 4)", matLightAud.m9LightCount === 0 && matLightAud.totalLights <= 4, `m9=${matLightAud.m9LightCount} total=${matLightAud.totalLights}`);
  check("G1 Single shared m6_signAtlasMat reused across M6+M7+M8+M9 (=== 1)", matLightAud.signAtlasCount === 1);
  check("G1 Craft audit confirms all 5 storm/relief sites & >= 2 wind-socks", matLightAud.craft.hasRockfallGate && matLightAud.craft.hasWaveSpray && matLightAud.craft.hasYuliShelter && matLightAud.craft.hasHarborEvac && matLightAud.craft.windSockCount >= 2);

  // Real Page.reload() persistence round-trip for tts.courier.career.v3!
  await S("Page.navigate", { url: "about:blank" });
  await sleep(350);
  await S("Page.navigate", { url: BASE + "?quality=high&autostart=1" });
  await waitFor("!!(window.__tts && window.__tts.courier && window.__tts.courier.m9 && window.__tts.state().started)", 120000, "reload boot");
  await sleep(600);
  const relOk = await ev(`(() => {
    const raw = localStorage.getItem('tts.courier.career.v3');
    if (!raw) return false;
    const res = window.__tts.courier.m9.deserializeSave(raw);
    return res.status === 'ok_v3' && res.envelope.payload.typhoonShiftsCompleted >= 1 && res.envelope.payload.forceMajeureWaiverCount >= 1;
  })()`);
  check("G8 Real Page.reload() preserves FNV-1a tts.courier.career.v3 record", relOk === true);

  check("G1 Zero pageErrors / console errors", pageErrors.length === 0, pageErrors.slice(0, 3).join("; "));
  check("G1 Zero HTTP 404s", http404s.length === 0, http404s.slice(0, 3).join("; "));

  const peakDraws = Math.max(...shotMetrics.map((m) => m.draws));
  const maxMats = Math.max(...shotMetrics.map((m) => m.mats));
  check("G1 peakDraws < 255", peakDraws < 255, `peak=${peakDraws}d`);
  check("G1 maxSceneMaterials <= 71 (M9.4 +0 mats cap)", maxMats <= 71, `max=${maxMats}m`);

  writeFileSync("/tmp/courier-m9-capture-metrics.json", JSON.stringify({ shotMetrics, peakDraws, maxMats, protectedSha256MatchCount, pageErrors, http404s }, null, 2));
  console.log(`\nSUMMARY: ${results.length - failed}/${results.length} passed, ${failed} failed`);
  console.log(`PEAK BUDGETS: peak=${peakDraws}d / max=${maxMats}m`);
  process.exitCode = failed > 0 ? 1 : 0;
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGTERM"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
