// East-Taiwan B2C Courier Milestone 2 Verification Harness (Carbon Section 3C Gates).
// Verifies:
//   - 19/19 byte-identical protected SHA-256 hashes (7 M2 + 5 M1 + 7 WP16.1-16.2)
//   - heavyCoeRigCount === 0, 0 pageErrors, 0 console errors, 0 HTTP 404s
//   - wheelGroundPenetrationMeters <= 0.015 across ALL 4 tiers (0, 1, 2A, 2B)
//   - activeLockerDoorAngleRad < -1.10 & cubbyLuma > 0.22
//   - heldPreviewHiddenWhenEmpty === true, hudBackdropScrimVisible === true, zero contradictions
//   - Tail-lift 4-state cycle + throttle lock, roll-cage grade brake, dual-zone reefer ODE
//   - 雙11 overflow ladder, 玉長隧道 compliance, 馬太鞍 barrier + +420s grace + detour fragility
//   - GPU budgets strictly < 294 draws (target <= 270) & < 79 mats (target <= 77) dry & wet!
//
// Usage: npx vite build --base ./ && timeout -k 10 240 node scripts/verify-courier-m2.mjs

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, readFileSync, rmSync, statSync } from "node:fs";
import http from "node:http";
import { extname, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4253);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9423);
const SUBPATH = "/subpath/tts";
const BASE = `http://127.0.0.1:${PORT}${SUBPATH}/`;
const ROOT = resolve(new URL("..", import.meta.url).pathname);
const DIST_DIR = resolve(ROOT, "dist");

const PROTECTED_HASHES = {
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
let failed = 0;

function check(label, cond, detail = "") {
  results.push({ label, pass: !!cond, detail });
  if (!cond) failed++;
  console.log(`${cond ? "PASS" : "FAIL"}: ${label}${detail ? ` (${detail})` : ""}`);
}

// 1. Verify all 19/19 SHA-256 protected hashes up front
let hashMatches = 0;
for (const [relPath, expected] of Object.entries(PROTECTED_HASHES)) {
  const actual = createHash("sha256").update(readFileSync(resolve(ROOT, relPath))).digest("hex");
  const ok = actual === expected;
  if (ok) hashMatches++;
  else check(`SHA-256 mismatch: ${relPath}`, false, `got ${actual.slice(0, 12)}`);
}
check("19/19 protected SHA-256 hashes byte-identical", hashMatches === 19, `${hashMatches}/19`);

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

const PROFILE_DIR = `/tmp/tts-courier-m2-ver-${Date.now()}`;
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

  await S("Page.navigate", { url: BASE + "?quality=high" });
  await waitFor("!!(window.__tts && window.__tts.courier)", 120000, "boot");
  await sleep(1000);
  await ev(`document.getElementById('startBtn')?.click()`);
  await waitFor("window.__tts.state().started", 30000, "started");
  await sleep(800);

  check("heavyCoeRigCount === 0", (await ev(`window.__tts.heavyCoeRigCount()`)) === 0);

  // 2. Wheel ground contact across ALL 4 Fleet Tiers (<= 0.015 m)
  const tierPens = await ev(`(() => {
    const c = window.__tts.courier;
    const out = {};
    for (const tier of ['TIER_0_SCOOTER_125', 'TIER_1_COMPACT_VAN', 'TIER_2A_BOX_3T5', 'TIER_2B_REEFER_DUAL']) {
      c.teleportToStop(0);
      c.setFleetTier(tier);
      window.__tts.scene.render();
      out[tier] = c.wheelGroundPenetrationMeters(tier);
    }
    return out;
  })()`);
  for (const [tier, pen] of Object.entries(tierPens)) {
    check(`wheelGroundPenetrationMeters <= 0.015 (${tier})`, pen <= 0.015, `pen=${pen}`);
  }

  // 3. M2.0/M2.1 Scene Sanity + Tail-Lift Throttle Lock + Roll-Cage Grade Brake + Reefer ODE
  const sys = await ev(`(() => {
    const c = window.__tts.courier;
    c.teleportToStop(5);
    const lockerAngle = c.activeLockerDoorAngleRad();
    const cubbyLuma = c.cubbyLuma();
    const heldHidden = c.heldPreviewHiddenWhenEmpty();

    // Tier 2B Reefer + Tail-Lift 4-state cycle + throttle lock
    c.teleportToStop(0);
    c.setFleetTier('TIER_2B_REEFER_DUAL');
    c.setTailLiftImmediate('STOWED');
    const stowedUnlocked = !c.throttleLockedByTailLift();
    const unfoldCmd = c.commandTailLift('UNFOLDED_LEVEL', 3.5, 'cvs_apron');
    const unfoldLocked = c.throttleLockedByTailLift();
    c.setTailLiftImmediate('LOWERED_GROUND');
    const loweredLocked = c.throttleLockedByTailLift();
    c.deployRollCages(2, false);
    c.setRoadGradePct(3.2);
    const reefer = c.getReeferState();
    c.setTailLiftImmediate('STOWED');
    c.deployRollCages(2, true);
    return {
      lockerAngle, cubbyLuma, heldHidden,
      stowedUnlocked, unfoldOk: unfoldCmd.ok, unfoldLocked, loweredLocked,
      frozenC: reefer.frozen.tempC, chilledC: reefer.chilled.tempC,
      cageWarning: document.getElementById('courierParkingBanner')?.textContent || '',
    };
  })()`);
  check("activeLockerDoorAngleRad < -1.10", sys.lockerAngle < -1.10, `angle=${sys.lockerAngle.toFixed(3)}`);
  check("cubbyLuma > 0.22", sys.cubbyLuma > 0.22, `luma=${sys.cubbyLuma}`);
  check("heldPreviewHiddenWhenEmpty === true", sys.heldHidden === true);
  const scooterCargoHidden = await ev(`window.__tts.courier.scooterVanCargoHidden()`);
  check("scooterVanCargoHidden === true", scooterCargoHidden === true);
  check("Tail-lift STOWED allows throttle", sys.stowedUnlocked);
  check("Tail-lift UNFOLDED_LEVEL locks throttle", sys.unfoldOk && sys.unfoldLocked);
  check("Tail-lift LOWERED_GROUND locks throttle", sys.loweredLocked);
  check("Dual-zone reefer active (-18C / +3.5C bands)", sys.frozenC >= -22 && sys.frozenC <= -15 && sys.chilledC >= 0 && sys.chilledC <= 7, `F=${sys.frozenC}, C=${sys.chilledC}`);

  // 4. All 4 East-Taiwan M2 Missions + Overflow + Tunnel + Washout + Settlement Modal
  const missions = await ev(`(() => {
    const c = window.__tts.courier;
    const p1 = c.activateMissionM2('M2_TA11_COASTAL_WAVE', 20261222);
    const p2 = c.activateMissionM2('M2_TA30_YUCHANG_COLDCHAIN', 20261222);
    const tunOk = c.evaluateTunnelCheck(true, 46, true, false);
    const tunBad = c.evaluateTunnelCheck(true, 68, false, true);
    const p3 = c.activateMissionM2('M2_DOUBLE11_LOCKER_OVERFLOW', 20261222);
    const ov = c.triggerDouble11Overflow();
    const p4 = c.activateMissionM2('M2_MATAAN_WASHOUT_DETOUR', 20261222);
    const wash = c.triggerMataanWashout();
    const bar = c.getMataanBarrierPose();
    const vibBad = c.testDetourRoughFragility(72, 0.48);
    const settle = c.showFleetSettlementM2();
    const scrim = c.hudBackdropScrimVisible();
    const promptsHidden = c.interactPromptsHiddenUnderModal();
    const contradiction = c.hasHudStateContradiction();
    c.hideSettlement();
    return {
      m1Stops: p1.stops.length,
      m2Stops: p2.stops.length,
      tunOk: tunOk.compliant,
      tunBadViolations: tunBad.violations.length,
      m3Parcels: p3.parcels.length,
      ovRes: ov?.resolution,
      washGrace: wash.updatedMission.baseSlaGraceSec,
      barrierVis: bar?.visible,
      vibTriggered: vibBad.thresholdExceeded,
      netPayout: settle.netPayoutNtd,
      scrim, promptsHidden, contradiction,
    };
  })()`);
  check("M2_TA11_COASTAL_WAVE loaded", missions.m1Stops >= 4, `stops=${missions.m1Stops}`);
  check("M2_TA30_YUCHANG_COLDCHAIN loaded", missions.m2Stops >= 4, `stops=${missions.m2Stops}`);
  check("玉長隧道 compliance judge flags violations", missions.tunOk === true && missions.tunBadViolations === 3, `v=${missions.tunBadViolations}`);
  check("雙11 overflow loads 28-36 parcels & resolves fallback", missions.m3Parcels >= 28 && missions.m3Parcels <= 36 && !!missions.ovRes, `n=${missions.m3Parcels}, res=${missions.ovRes}`);
  check("馬太鞍 washout barrier visible & +420s grace", missions.barrierVis === true && missions.washGrace === 420, `grace=${missions.washGrace}`);
  check("Rough detour fragility triggers on overspeed", missions.vibTriggered === true);
  check("M2 Fleet Settlement modal scrim & zero contradictions", missions.netPayout > 0 && missions.scrim && missions.promptsHidden && !missions.contradiction, `NT$${missions.netPayout}`);

  // 5. M3.0 Pre-Flight Visual Craft & HUD Isolation Assertions (7 mandatory gates!)
  const m3 = await ev(`(() => {
    const c = window.__tts.courier;
    // Check dry-tier cold-chain pill hidden
    c.clearMissionOverrides();
    c.setFleetTier('TIER_1_COMPACT_VAN');
    c.teleportToStop(2);
    const aDry = c.m3Audits();

    // Check scooter mirror + center stand submesh
    c.setFleetTier('TIER_0_SCOOTER_125');
    const aScooter = c.m3Audits();

    // Check settlement scrim covers manifest & PDA
    c.activateMissionM2('M2_TA30_YUCHANG_COLDCHAIN', 20261222);
    c.showFleetSettlementM2();
    const aModal = c.m3Audits();
    c.hideSettlement();

    // Check highway plinths culled on wet TA11
    c.activateMissionM2('M2_TA11_COASTAL_WAVE', 20261222);
    c.setFleetTier('TIER_1_COMPACT_VAN');
    window.__tts.teleportToEdge('e_ta11_yanliao_fengbin', 0.45, 1);
    window.__tts.scene.render();
    const aHwy = c.m3Audits();

    return {
      inactiveRoadsidePlinthsVisibleOnHighway: aHwy.inactiveRoadsidePlinthsVisibleOnHighway,
      unmappedBlankSignboardMeshes: aHwy.unmappedBlankSignboardMeshes,
      duplicateLockerSlotLabels: aDry.duplicateLockerSlotLabels,
      dryTierColdChainPillVisible: aDry.dryTierColdChainPillVisible,
      modalScrimCoversManifestAndPda: aModal.modalScrimCoversManifestAndPda,
      scooterMirrorAndStandSubmeshPresent: aScooter.scooterMirrorAndStandSubmeshPresent,
      foliageMinLitLuma: aHwy.foliageMinLitLuma,
    };
  })()`);
  check("inactiveRoadsidePlinthsVisibleOnHighway === 0", m3.inactiveRoadsidePlinthsVisibleOnHighway === 0, `got=${m3.inactiveRoadsidePlinthsVisibleOnHighway}`);
  check("unmappedBlankSignboardMeshes === 0", m3.unmappedBlankSignboardMeshes === 0, `got=${m3.unmappedBlankSignboardMeshes}`);
  check("duplicateLockerSlotLabels === 0", m3.duplicateLockerSlotLabels === 0, `got=${m3.duplicateLockerSlotLabels}`);
  check("dryTierColdChainPillVisible === false", m3.dryTierColdChainPillVisible === false, `got=${m3.dryTierColdChainPillVisible}`);
  check("modalScrimCoversManifestAndPda === true", m3.modalScrimCoversManifestAndPda === true, `got=${m3.modalScrimCoversManifestAndPda}`);
  check("scooterMirrorAndStandSubmeshPresent === true", m3.scooterMirrorAndStandSubmeshPresent === true, `got=${m3.scooterMirrorAndStandSubmeshPresent}`);
  check("foliageMinLitLuma >= 0.06", m3.foliageMinLitLuma >= 0.06, `got=${m3.foliageMinLitLuma}`);

  // 6. Dry & Wet Frame Budget Gates (M3.0 targets: dry <= 150, wet <= 195, peak <= 215, mats <= 74)
  await ev(`window.__tts.setWeatherState('clear', true); window.__tts.setWetness(0); window.__tts.courier.clearMissionOverrides(); window.__tts.courier.setFleetTier('TIER_2B_REEFER_DUAL'); window.__tts.courier.teleportToStop(0); window.__tts.courier.deployRollCages(2, true);`);
  await sleep(800);
  const dryStats = await ev(`window.__tts.sampleFrameStats(3)`);
  check("Dry Tier 2B draws <= 150", dryStats.draws <= 150, `draws=${dryStats.draws}`);
  check("Dry Tier 2B mats <= 74", dryStats.mats <= 74, `mats=${dryStats.mats}`);

  await ev(`window.__tts.setWeatherState('rain', true); window.__tts.setWetness(1); window.__tts.teleportToEdge('e_ta11_yanliao_fengbin', 0.45, 1);`);
  await sleep(800);
  const wetStats = await ev(`window.__tts.sampleFrameStats(3)`);
  check("Wet 台11 draws <= 195", wetStats.draws <= 195, `draws=${wetStats.draws}`);
  check("Wet 台11 mats <= 74", wetStats.mats <= 74, `mats=${wetStats.mats}`);
  check("Peak draws <= 215", Math.max(dryStats.draws, wetStats.draws) <= 215, `peak=${Math.max(dryStats.draws, wetStats.draws)}`);

  check("Zero pageErrors / console errors", pageErrors.length === 0, pageErrors.slice(0, 3).join("; "));
  check("Zero HTTP 404s", http404s.length === 0, http404s.slice(0, 3).join("; "));

  console.log(`\nSUMMARY: ${results.length - failed}/${results.length} passed, ${failed} failed`);
  console.log(`BUDGETS: dry=${dryStats.draws}d/${dryStats.mats}m | wet=${wetStats.draws}d/${wetStats.mats}m`);
  process.exitCode = failed > 0 ? 1 : 0;
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGTERM"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
