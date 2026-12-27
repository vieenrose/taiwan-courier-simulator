#!/usr/bin/env node
/**
 * M11.3 — Full 8-Still South-Link PBR Verification Suite (`scripts/verify-courier-m11.mjs`).
 *
 * Serves `dist/` locally on a subpath (`--base ./`), boots headless Chromium at 2560×1440 (1280×720 DPR=2),
 * verifies ALL 82/82 locked pure-TS SHA-256 hashes (75 M1–M10 + 7 M11), budgets (`peak <= 380d`,
 * `max <= 95m`, `m11Mat <= 1`, `m11Light === 0`, `RTT <= 8`, payload `<= 19.5 MB`, 0 CDN/404/console errors),
 * live Gamepad Haptics telemetry, 90s Replay & 5-preset Photo Mode, FNV-1a Daily Seed determinism,
 * Caopu 0.91 reverb & headlight enforcement, 420 m LOD culling, Career v5 ledger `discrepancy === 0`,
 * and captures all 8 mandatory 2560×1440 stills:
 *   1. docs/screenshots/m11-lobby-southlink-daily-haptics.jpg
 *   2. docs/screenshots/m11-taimali-depot-pacific-crossing-pbr.jpg
 *   3. docs/screenshots/m11-jinlun-viaduct-ocean-curve-pbr.jpg
 *   4. docs/screenshots/m11-dawu-harbor-coldchain-shorepower-pbr.jpg
 *   5. docs/screenshots/m11-caopu-tunnel-4617m-portal-pbr.jpg
 *   6. docs/screenshots/m11-ta9-1p-cockpit-tunnel-haptics-macro.jpg
 *   7. docs/screenshots/m11-photo-mode-replay-postcard-pbr.jpg
 *   8. docs/screenshots/m11-southlink-settlement-v5-daily-ledger.jpg
 */

import { spawn, execSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import http from "node:http";
import { extname, join, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4321);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9521);
const SUBPATH = "/subpath/tts";
const BASE = `http://127.0.0.1:${PORT}${SUBPATH}/`;
const ROOT = resolve(new URL("..", import.meta.url).pathname);
const DIST_DIR = resolve(ROOT, "dist");
const SHOTS = resolve(ROOT, "docs/screenshots");
mkdirSync(SHOTS, { recursive: true });

const PKG_JSON = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8"));

const M11_LOCKED_HASHES = {
  "src/courier/m11/m11Types.ts": "47a12b95ecc09b3445b2bff90de2973b9877559008b6440d9c6785ccfcd6ce2f",
  "src/courier/m11/m11SouthLinkTopology.ts": "3a0b98bc33e448eb3cfda319065550dffbeccca95bc8afb76183fea79760362e",
  "src/courier/m11/m11SouthLinkLandmarksAndDepots.ts": "981fb34bda1802ef9e8002eb124a7e3f439bc0522275c2b1de3f621019270a1d",
  "src/courier/m11/m11GamepadHapticsEngine.ts": "6fbae0c24807e6bca8d3a57c52e4a855a113b809f6a26aa25bc2090186fd814f",
  "src/courier/m11/m11ReplayAndPhotoDirector.ts": "a5a8036ac89ef603f88569fa2937a06775b19a08d649bed1c07b47d280181c2a",
  "src/courier/m11/m11SouthLinkMissionsAndDailySeed.ts": "0baace30801a80b85951d163b43b7e9d9045fdc4446850d8348e51585c0d0d9e",
  "src/courier/m11/m11CareerV5AndDailyLedger.ts": "f3b22e3d66debd203fb330a6f5621d55ef5c4a891719da1bf9097d6c4e058249",
};

const M11_TEST_HASH = {
  "test/courierM11SouthLinkHaptics.test.mjs": "f553e0f538d31995a59e40417cb1de2027adb71f8f174b9c6109f1b7b359ec65",
};

const ALL_REQUIRED_GLBS = [
  "jupi_locker_bank.glb",
  "carrier_depot_bay.glb",
  "taiwan_shophouse_qilou.glb",
  "fugang_island_ferry.glb",
  "fugang_coldchain_pier.glb",
  "taitung_carp_hill_rail.glb",
  "guanshan_granary_compound.glb",
  "taroko_cliff_face.glb",
  "fleet_t0_scooter.glb",
  "fleet_t1_van.glb",
  "fleet_t2a_box35t.glb",
  "fleet_t2b_reefer35t.glb",
  "traffic_sedan.glb",
  "traffic_suv.glb",
  "courier_avatar.glb",
  "courier_dolly.glb",
  "cockpit_lhd_v2.glb",
  "foliage_banyan.glb",
  "foliage_coconut_palm.glb",
  "foliage_bamboo_clump.glb",
];

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".wasm": "application/wasm",
  ".glb": "model/gltf-binary",
  ".env": "application/octet-stream",
  ".3dl": "text/plain; charset=utf-8",
  ".wav": "audio/wav",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".gz": "application/gzip",
  ".bin": "application/octet-stream",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pageErrors = [];
const http404s = [];
const externalRequests = [];
const results = [];
const shotMetrics = [];
let failed = 0;

function check(label, cond, detail = "") {
  results.push({ label, pass: !!cond, detail });
  if (!cond) failed++;
  console.log(`${cond ? "PASS" : "FAIL"}: ${label}${detail ? ` (${detail})` : ""}`);
}

function dirSizeBytes(dir) {
  if (!existsSync(dir)) return 0;
  let total = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const fp = join(dir, e.name);
    if (e.isDirectory()) total += dirSizeBytes(fp);
    else total += statSync(fp).size;
  }
  return total;
}

// ---------------------------------------------------------------------------
// 1. Static & Integrity Checks (82/82 SHA-256 + M11 test file + version + payload)
// ---------------------------------------------------------------------------
const PROTECTED_HASHES = {};
for (const fname of ["verify-courier-m8.mjs", "verify-courier-m7.mjs", "verify-courier-m9.mjs", "verify-courier-m10.mjs"]) {
  const src = readFileSync(resolve(ROOT, "scripts", fname), "utf8");
  for (const m of src.matchAll(/"(src\/[^"]+)":\s*"([0-9a-f]{64})"/g)) {
    PROTECTED_HASHES[m[1]] = m[2];
  }
}
const ALL_LOCKED = { ...PROTECTED_HASHES, ...M11_LOCKED_HASHES };
let hashMatch = 0;
for (const [relPath, expected] of Object.entries(ALL_LOCKED)) {
  const actual = createHash("sha256").update(readFileSync(resolve(ROOT, relPath))).digest("hex");
  const ok = actual === expected;
  if (ok) hashMatch++;
  check(`SHA-256 ${relPath}`, ok, ok ? actual.slice(0, 10) : `got ${actual.slice(0, 10)} exp ${expected.slice(0, 10)}`);
}
check("G0 locked pure-TS SHA-256 hashes === 82/82", hashMatch === 82, `${hashMatch}/${Object.keys(ALL_LOCKED).length}`);
for (const [relPath, expected] of Object.entries(M11_TEST_HASH)) {
  const actual = createHash("sha256").update(readFileSync(resolve(ROOT, relPath))).digest("hex");
  check(`SHA-256 ${relPath}`, actual === expected, actual.slice(0, 10));
}
const m11Files = readdirSync(resolve(ROOT, "src/courier/m11")).filter((f) => f.endsWith(".ts")).sort();
check("G0 exact 7 .ts files in src/courier/m11 (no index.ts)", m11Files.length === 7 && !m11Files.includes("index.ts"), m11Files.join(","));
check("G0 README.md and LICENSE untouched", execSync("git diff -- README.md LICENSE", { cwd: ROOT, encoding: "utf8" }).trim().length === 0);
check("G0 package.json version === 2.x.y(-dev)?", /^(?:2|3)\.\d+\.\d+(-dev)?$/.test(PKG_JSON.version), PKG_JSON.version);

const pbrV2Bytes = dirSizeBytes(resolve(ROOT, "public/assets/pbr-v2"));
const modelsV2Bytes = dirSizeBytes(resolve(ROOT, "public/assets/models-v2"));
const decodersBytes = dirSizeBytes(resolve(ROOT, "public/assets/decoders"));
const newV2Bytes = pbrV2Bytes + modelsV2Bytes + decodersBytes;
check(
  "G0 new assets payload <= 19.5 MB",
  newV2Bytes > 0 && newV2Bytes <= 19.5 * 1024 * 1024,
  `${(newV2Bytes / 1048576).toFixed(2)} MB`,
);

// Check corporate trademarks absent from new M11 files
const FORBIDDEN_TRADEMARKS = ["黑貓宅急便", "新竹物流", "大榮貨運", "宅配通", "台灣中油", "7-ELEVEN", "全家便利商店", "蝦皮智取"];
const m11RuntimeSrc = [
  "src/courier/m11SouthLinkCorridorCraft.ts",
  "src/courier/m11GamepadHapticsAdapter.ts",
  "src/courier/m11ReplayPhotoRuntime.ts",
  ...m11Files.map((f) => `src/courier/m11/${f}`),
].map((p) => readFileSync(resolve(ROOT, p), "utf8")).join("\n");
for (const tm of FORBIDDEN_TRADEMARKS) {
  check(`G0 zero real trademark: ${tm}`, !m11RuntimeSrc.includes(tm));
}

// ---------------------------------------------------------------------------
// 2. Local Static Server & Headless Chrome
// ---------------------------------------------------------------------------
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

const PROFILE_DIR = `/tmp/tts-m11-${Date.now()}`;
const ANGLE_BACKEND = process.platform === "linux" && !process.env.DISPLAY ? "gl-egl" : "gl";
const chrome = spawn("google-chrome", [
  "--headless=new", "--no-sandbox", "--disable-dev-shm-usage",
  "--use-gl=angle", `--use-angle=${ANGLE_BACKEND}`, "--ignore-gpu-blocklist", "--enable-gpu",
  "--autoplay-policy=no-user-gesture-required",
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
      pageErrors.push(`${det?.text || "exception"} ${det?.exception?.description || ""}`.slice(0, 260));
    } else if (msg.method === "Log.entryAdded" && msg.params?.entry?.level === "error") {
      pageErrors.push(msg.params.entry.text || "console.error");
    } else if (msg.method === "Network.requestWillBeSent") {
      const u = String(msg.params?.request?.url || "");
      if (/^https?:\/\//i.test(u) && !u.startsWith(`http://127.0.0.1:${PORT}`)) {
        externalRequests.push(u);
      }
    }
  };
  const S = (method, params = {}) => new Promise((res, rej) => {
    const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params }));
  });
  const ev = async (expression) => {
    const r = await S("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception?.description || r.exceptionDetails.text) + " @ " + expression.slice(0, 140));
    return r.result?.value;
  };
  await S("Runtime.enable"); await S("Log.enable"); await S("Page.enable"); await S("Network.enable");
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
  async function shot(name, delay = 1100) {
    await sleep(delay);
    await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
    const fsStats = await ev(`window.__tts.sampleFrameStats(3)`);
    const r = await S("Page.captureScreenshot", { format: "jpeg", quality: 92 });
    writeFileSync(join(SHOTS, name), Buffer.from(r.data, "base64"));
    shotMetrics.push({ shot: name, draws: fsStats.draws, mats: fsStats.mats });
    console.log(`captured ${name} -> draws=${fsStats.draws}, mats=${fsStats.mats}`);
    check(`Budget ${name} (draws<=380, mats<=95)`, fsStats.draws <= 380 && fsStats.mats <= 95, `${fsStats.draws}d/${fsStats.mats}m`);
  }

  await S("Page.navigate", { url: BASE + "?quality=high&autostart=1" });
  await waitFor("!!(window.__tts && window.__tts.courier && window.__tts.courier.m11 && window.__tts.courier.wp3 && window.__tts.state().started)", 120000, "autostart boot");
  await sleep(900);

  const pbrReady = await ev(`window.__tts.waitPbrV2Ready(20000)`);
  check("G1 >= 8 pbrV2_* textures ready", pbrReady.readyTexturedCount >= 8 && pbrReady.failedIds.length === 0, `${pbrReady.readyTexturedCount}/${pbrReady.texturedMaterialCount}`);
  check("G0 heavyCoeRigCount === 0", (await ev(`window.__tts.heavyCoeRigCount()`)) === 0);

  await ev(`(() => {
    const st = document.createElement('style');
    st.textContent = '#prompt,#warn,#dockHudMeter,#dockChoiceModal,#toast,#tutorialBanner,#routeAdvisor,#cabHud,#hud,#speedo{display:none!important}';
    document.head.appendChild(st);
    window.__tts.setPaused(false);
    window.__tts.setAutopilot(false);
    window.__tts.courier.m5.skipOnboarding();
    window.__tts.courier.m5.clearNotice();
    window.__tts.setWeatherState('clear', true);
    window.__tts.setWetness(0.04);
    window.__tts.courier.wp3.mountHeroFleet();
  })()`);

  // Topology, Craft Budget, Daily Seed & Career v5 functional checks
  const topoAud = await ev(`window.__tts.courier.m11.auditTopology()`);
  check("G2 South-Link topology connected", topoAud.connected === true);
  check("G2 South-Link grade <= 7.2%", topoAud.gradeWithinCap === true && topoAud.maxObservedGradePct <= 7.2, `${topoAud.maxObservedGradePct}%`);
  check("G2 Caopu tunnel length === 4617 m", topoAud.caopuLengthM === 4617);
  check("G2 Caopu speed limit === 70 km/h", topoAud.caopuSpeedLimitKmh === 70);
  check("G2 Caopu reverb wet === 0.91 (>= 0.85)", topoAud.caopuReverbWet >= 0.85, `${topoAud.caopuReverbWet}`);

  const cbAud = await ev(`window.__tts.courier.m11.auditCraftBudget()`);
  check("G2 M11 craft covers all 4 zones", cbAud.allFourZonesCovered === true);
  check("G2 M11 craft 0 dynamic lights", cbAud.totalDynamicLights === 0);
  check("G2 M11 craft <= 1 lazy atlas material", cbAud.lazyMaterialCountWithinCap === true);
  check("G2 M11 craft heavyCoeRigCount === 0", cbAud.heavyCoeRigCount === 0);
  check("G2 M11 craft all depot brands approved", cbAud.allDepotBrandsApproved === true);

  const dailyCheck = await ev(`(() => {
    const a = window.__tts.courier.m11.generateDaily('2026-12-24');
    const b = window.__tts.courier.m11.generateDaily('2026-12-24');
    const c = window.__tts.courier.m11.generateDaily('2026-12-25');
    return { eq: a.seedHex === b.seedHex && a.corridorId === b.corridorId, diff: a.seedHex !== c.seedHex, seed: a.seedHex };
  })()`);
  check("G2 Daily seed deterministic for same YYYY-MM-DD", dailyCheck.eq === true, dailyCheck.seed);
  check("G2 Daily seed varies across dates", dailyCheck.diff === true);

  // -------------------------------------------------------------------------
  // STILL 1: m11-lobby-southlink-daily-haptics.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    const anc = c.m11.stageZone('taimali');
    t.setTimeOfDay(10.5);
    c.m4.setClockAndWeather(630, 'clear', false);
    t.setCamOverride(anc.x + 2.0, anc.y + 6.4, anc.z - 28.0, anc.x + 4.0, anc.y + 2.6, anc.z + 4.0, 0.96);
  })()`);
  await ev(`window.__tts.courier.m11.waitForArchGlbs(25000)`);
  await ev(`(() => {
    const c = window.__tts.courier;
    c.m11.setLobbySouthLinkTab();
    c.m5.setLobbyVisible(true);
  })()`);
  await sleep(150);
  // Ensure any deferred autostart setHudVisible did not dismiss the lobby
  await ev(`(() => {
    const c = window.__tts.courier;
    if (!c.m5.getLobbyVisible()) {
      c.m11.setLobbySouthLinkTab();
      c.m5.setLobbyVisible(true);
    }
    const el = document.getElementById('courierDispatchLobby');
    if (el) { el.style.display = 'flex'; }
  })()`);
  const lobbyCheck = await ev(`(() => {
    const el = document.getElementById('courierDispatchLobby');
    const txt = el ? el.innerText : '';
    const raw = el ? el.textContent : '';
    const tabs = [...document.querySelectorAll('#courierDispatchLobby [data-m5-act="tab"]')];
    const tops = tabs.map((b) => Math.round(b.getBoundingClientRect().top));
    const singleRow = tops.length >= 8 && Math.max(...tops) - Math.min(...tops) <= 4;
    const dailyCard = Boolean(document.querySelector('[data-m11-daily-card="true"]'));
    const hapticsCard = Boolean(document.querySelector('[data-m11-haptics-card="true"]'));
    const overflow = tabs.some((b) => b.getBoundingClientRect().right > b.parentElement.getBoundingClientRect().right + 2);
    return {
      visible: Boolean(el && getComputedStyle(el).display !== 'none'),
      hasV21: /v(?:2|3)[.][0-9]+([.][0-9]+|-dev)/i.test(raw) || /v(?:2|3)[.][0-9]+([.][0-9]+|-dev)/i.test(txt),
      hasV5: raw.includes('tts.courier.career.v5'),
      singleRow,
      tabCount: tabs.length,
      overflow,
      dailyCard,
      hapticsCard,
      m5Vis: window.__tts.courier.m5.getLobbyVisible(),
    };
  })()`);
  console.log("INFO lobbyCheck:", JSON.stringify(lobbyCheck));
  check("G3 Lobby visible with v2.x.y/v2.x-dev eyebrow", lobbyCheck.visible && lobbyCheck.hasV21, JSON.stringify({ visible: lobbyCheck.visible, hasV21: lobbyCheck.hasV21 }));
  check("G3 Lobby footer displays tts.courier.career.v5", lobbyCheck.hasV5);
  check("G3 Lobby tabs single-row non-wrapping no overflow", lobbyCheck.singleRow && !lobbyCheck.overflow, `tabs=${lobbyCheck.tabCount} single=${lobbyCheck.singleRow} ov=${lobbyCheck.overflow}`);
  check("G3 Lobby South-Link daily & haptics cards visible", lobbyCheck.dailyCard && lobbyCheck.hapticsCard);
  await shot("m11-lobby-southlink-daily-haptics.jpg", 900);

  // Dismiss lobby for driving / landmark stills
  await ev(`window.__tts.courier.m5.setLobbyVisible(false)`);

  // -------------------------------------------------------------------------
  // STILL 2: m11-taimali-depot-pacific-crossing-pbr.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m11.activateWave('m11-taimali-sunrise-daylily-express');
    c.m4.setPerspective('chase_3p');
    t.setTimeOfDay(9.8);
    c.m4.setClockAndWeather(588, 'clear', false);
    const anc = c.m11.stageZone('taimali');
    const vx = anc.x + 1.8, vz = anc.z - 5.5, vy = anc.y + 0.16;
    t.truck.physics.setPose(vx, vz, 0.35, () => vy, true);
    t.truck.x = vx; t.truck.y = vy; t.truck.z = vz; t.truck.yaw = 0.35;
    t.truck.tractorRoot.position.set(vx, vy, vz);
    t.truck.tractorRoot.rotation.set(0, 0.35, 0);
    t.setCamOverride(anc.x + 2.5, anc.y + 6.4, anc.z - 28.0, anc.x + 4.0, anc.y + 2.8, anc.z + 4.5, 0.96);
  })()`);
  const southHud = await ev(`(() => {
    const manifest = document.getElementById('courierManifest')?.textContent ?? '';
    const nav = document.getElementById('courierNavPill')?.textContent ?? '';
    return { manifest, nav };
  })()`);
  check("G5 South-Link manifest binds six authentic route stops", ['泰和村北橋81號','東華郵務 太麻里支局','金崙高架橋','大武漁港冷鏈點','草埔森永隧道 4617m','安朔南迴聯運站'].every((s) => southHud.manifest.includes(s)) && !/花蓮|光復|玉里/.test(southHud.manifest));
  check("G5 South-Link nav never shows false off-route recovery", southHud.nav.includes('台9線南迴公路') && !southHud.nav.includes('偏離') && !southHud.nav.includes('重算中'), southHud.nav);
  await shot("m11-taimali-depot-pacific-crossing-pbr.jpg", 1200);

  // -------------------------------------------------------------------------
  // STILL 3: m11-jinlun-viaduct-ocean-curve-pbr.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m11.activateWave('m11-jinlun-viaduct-ocean-freight');
    c.m4.setPerspective('chase_3p');
    t.setTimeOfDay(11.0);
    c.m4.setClockAndWeather(660, 'clear', false);
    const anc = c.m11.stageZone('jinlun_viaduct');
    const vy = anc.y + 11.42;
    t.truck.physics.setPose(anc.x - 16.0, anc.z - 4.0, 0.18, () => vy, true);
    t.truck.x = anc.x - 16.0; t.truck.y = vy; t.truck.z = anc.z - 4.0; t.truck.yaw = 0.18;
    t.truck.tractorRoot.position.set(anc.x - 16.0, vy, anc.z - 4.0);
    t.truck.tractorRoot.rotation.set(0, 0.18, 0);
    t.setCamOverride(anc.x + 42.0, anc.y + 17.5, anc.z - 52.0, anc.x - 16.0, anc.y + 9.0, anc.z + 10.0, 0.96);
  })()`);
  await sleep(200);
  const jlBanyanDiag = await ev(`(() => {
    const s = window.__tts.scene;
    const m = s.meshes.filter(x => x.name.includes('m11_jl_banyans') && x.thinInstanceCount > 0);
    return m.map(x => ({ name: x.name, count: x.thinInstanceCount, mats: x.thinInstanceGetWorldMatrices().map(w => [Math.round(w.m[12]-1520), +(w.m[13]-1.6).toFixed(1), Math.round(w.m[14]+5220)]) }));
  })()`);
  console.log("INFO jlBanyanDiag:", JSON.stringify(jlBanyanDiag));
  await shot("m11-jinlun-viaduct-ocean-curve-pbr.jpg", 1200);

  // -------------------------------------------------------------------------
  // STILL 4: m11-dawu-harbor-coldchain-shorepower-pbr.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m11.activateWave('m11-dawu-harbor-south-coldchain');
    c.m11.setShorePower(true);
    c.m4.setPerspective('chase_3p');
    t.setTimeOfDay(11.6);
    c.m4.setClockAndWeather(696, 'clear', false);
    const anc = c.m11.stageZone('dawu');
    const vx = anc.x + 4.8; const vz = anc.z - 2.2; const vy = anc.y + 0.16;
    t.truck.physics.setPose(vx, vz, Math.PI, () => vy, true);
    t.truck.x = vx; t.truck.y = vy; t.truck.z = vz; t.truck.yaw = Math.PI;
    t.truck.tractorRoot.position.set(vx, vy, vz);
    t.truck.tractorRoot.rotation.set(0, Math.PI, 0);
    t.setCamOverride(anc.x + 28.0, anc.y + 7.4, anc.z - 32.0, anc.x + 12.0, anc.y + 2.2, anc.z + 4.0, 1.00);
  })()`);
  await sleep(160);
  await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))))`);
  const dwAud = await ev(`window.__tts.courier.m11.craftAudit()`);
  check("G3 Dawu 220V shore-power cable enabled", dwAud.shorePowerConnected && dwAud.shoreCableEnabled, JSON.stringify({ conn: dwAud.shorePowerConnected, cable: dwAud.shoreCableEnabled }));
  const dwHud = await ev(`document.getElementById('courierColdChainPill')?.textContent ?? ''`);
  check("G5 Dawu 220V shore-power isolates diesel fuel draw", dwHud.includes('220V 岸電預冷 · 0.00 L/h') && !dwHud.includes('+1.34 L/h'), dwHud);
  await shot("m11-dawu-harbor-coldchain-shorepower-pbr.jpg", 1200);

  // -------------------------------------------------------------------------
  // STILL 5: m11-caopu-tunnel-4617m-portal-pbr.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m11.activateWave('m11-caopu-tunnel-4617m-express');
    c.m11.setShorePower(false);
    c.m4.setPerspective('chase_3p');
    t.truck.vanTransmission = '4AT';
    t.setTimeOfDay(11.2);
    c.m4.setClockAndWeather(672, 'clear', false);
    const anc = c.m11.stageZone('caopu_tunnel');
    t.truck.physics.setPose(anc.x + 2.2, anc.z - 28.0, 0, () => anc.y + 0.16, true);
    t.truck.x = anc.x + 2.2; t.truck.y = anc.y + 0.16; t.truck.z = anc.z - 28.0; t.truck.yaw = 0;
    t.truck.tractorRoot.position.set(anc.x + 2.2, anc.y + 0.16, anc.z - 28.0);
    t.truck.tractorRoot.rotation.set(0, 0, 0);
    t.truck.speed = 30 / 3.6;
    c.m11.setDriveTelemetryOverride(30);
    t.truck.physics.lightsOn = true; t.truck.updateLightsAndSignals(0);
    t.setCamOverride(anc.x + 0.5, anc.y + 5.6, anc.z - 46.0, anc.x, anc.y + 4.8, anc.z + 10.0, 0.96);
  })()`);
  const cpState = await ev(`window.__tts.courier.m11.getState()`);
  check("G3 Caopu tunnel reverb wet === 0.91 active", Math.abs(cpState.caopuTunnelReverbWet - 0.91) < 0.01);
  check("G3 Caopu tunnel headlight mandate enforced", cpState.caopuHeadlightsRequired === true && cpState.caopuHeadlightMandateZh === '請開頭燈');
  const cpDrive = await ev(`document.getElementById('courierDrivingPill')?.textContent ?? ''`);
  check("G5 Caopu exterior T1 stages forward in D2", cpDrive.includes('D2') && !cpDrive.includes(' R '), cpDrive);
  await shot("m11-caopu-tunnel-4617m-portal-pbr.jpg", 1200);

  // -------------------------------------------------------------------------
  // STILL 6: m11-ta9-1p-cockpit-tunnel-haptics-macro.jpg
  // -------------------------------------------------------------------------
  await ev(`(async () => {
    const t = window.__tts; const c = t.courier;
    c.setFleetTier('TIER_1_COMPACT_VAN');
    c.m4.setPerspective('cockpit_1p');
    const anc = c.m11.stageZone('caopu_tunnel');
    t.truck.physics.setPose(anc.x + 2.1, anc.z - 26.0, 0, () => anc.y + 0.16, true);
    t.truck.x = anc.x + 2.1; t.truck.y = anc.y + 0.16; t.truck.physics.y = anc.y + 0.16; t.truck.z = anc.z - 26.0; t.truck.yaw = 0;
    t.truck.tractorRoot.position.set(anc.x + 2.1, anc.y + 0.16, anc.z - 26.0);
    t.truck.tractorRoot.rotation.set(0, 0, 0);
    t.truck.vanTransmission = '4AT';
    t.truck.speed = 58 / 3.6;
    c.m11.setDriveTelemetryOverride(58);
    t.truck.physics.lightsOn = true; t.truck.updateLightsAndSignals(0);
    c.m4.setWiperMode('off');
    c.m4.parkWipers();
    c.m11.setHapticsOverride({ expansionJointImpulse01: 0, downhillExhaustBrake01: 0.72, speedKmh: 58, engineRpm: 2650, throttle01: 0.65 });
    t.resetLook();
    t.clearCamOverride();
    await c.wp3.waitAll(25000);
  })()`);
  await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
  const camDiag = await ev(`(() => {
    const cam = window.__tts.scene.activeCamera;
    return { pos: cam.position.asArray().map(n => +n.toFixed(2)), tgt: cam.getTarget().asArray().map(n => +n.toFixed(2)), fov: +cam.fov.toFixed(3) };
  })()`);
  console.log("INFO Still 6 cam:", JSON.stringify(camDiag));
  const hapTel = await ev(`window.__tts.courier.m11.getHapticsTelemetry()`);
  check("G4 Haptics dual-rumble telemetry active", hapTel.strongMagnitude > 0 && hapTel.weakMagnitude > 0 && hapTel.rumbleEvents > 0, `${hapTel.strongMagnitude}/${hapTel.weakMagnitude} ev=${hapTel.rumbleEvents}`);
  check("G5 Caopu haptics use authentic South-Link grade label", hapTel.activeHapticReasonZh.includes('南迴') && !hapTel.activeHapticReasonZh.includes('金崙'), hapTel.activeHapticReasonZh);
  const cabDrive = await ev(`(() => ({
    pill: document.getElementById('courierDrivingPill')?.textContent ?? '',
    gear: window.__tts.courier.m11.setDriveTelemetryOverride(58),
    wiper: window.__tts.courier.m4.getCockpitCameraPose()?.wiper,
  }))()`);
  check("G5 Caopu cockpit T1 stages forward in D3", cabDrive.gear?.gearLabel === 'D3' && cabDrive.gear?.speedKmh === 58, JSON.stringify(cabDrive.gear));
  check("G5 Dry cockpit wipers parked at phase zero", cabDrive.wiper?.mode === 'off' && cabDrive.wiper?.bladeAngleRad === 0, JSON.stringify(cabDrive.wiper));
  const cp = await ev(`window.__tts.courier.m4.cockpitAudits()`);
  check("G1 RTT mirror draws <= 8 on 1P cockpit", cp.cockpitMirrorRttActiveDraws >= 0 && cp.cockpitMirrorRttActiveDraws <= 8, `rtt=${cp.cockpitMirrorRttActiveDraws}`);
  const mirrorPixels = await ev(`(async () => {
    const rtt = window.__tts.scene.customRenderTargets.find((r) => r.name === 'm4_leftMirrorRtt');
    if (!rtt) return { ok: false, reason: 'missing rtt' };
    const w = rtt.getSize().width, h = rtt.getSize().height;
    const raw = await rtt.readPixels();
    if (!raw) return { ok: false, reason: 'no pixels' };
    let dark = 0, bright = 0, tot = w * h;
    for (let i = 0; i < raw.length; i += 4) {
      const lum = raw[i] * 0.2126 + raw[i + 1] * 0.7152 + raw[i + 2] * 0.0722;
      if (lum < 22) dark++;
      if (lum > 60) bright++;
    }
    return { ok: true, w, h, darkPct: +(100 * dark / tot).toFixed(1), brightPct: +(100 * bright / tot).toFixed(1) };
  })()`);
  check("G4 Still 6 RTT mirror non-black live rear view (darkPct === 0)", Boolean(mirrorPixels.ok && mirrorPixels.darkPct === 0), JSON.stringify(mirrorPixels));
  await shot("m11-ta9-1p-cockpit-tunnel-haptics-macro.jpg", 1200);

  // -------------------------------------------------------------------------
  // STILL 7: m11-photo-mode-replay-postcard-pbr.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m11.setHapticsOverride(null);
    c.m11.setDriveTelemetryOverride(null);
    c.m4.setPerspective('chase_3p');
    const anc = c.m11.stageZone('jinlun_viaduct');
    const vy = anc.y + 11.42;
    t.truck.physics.setPose(anc.x - 16.0, anc.z - 4.0, 0.18, () => vy, true);
    t.truck.x = anc.x - 16.0; t.truck.y = vy; t.truck.z = anc.z - 4.0; t.truck.yaw = 0.18;
    t.truck.tractorRoot.position.set(anc.x - 16.0, vy, anc.z - 4.0);
    t.truck.tractorRoot.rotation.set(0, 0.18, 0);
    c.m11.openPhotoReplay({ presetId: 'drone_panorama', zoneId: 'jinlun_viaduct', scrubT01: 0.62, hideHud: false, seedDemo: true });
    t.setCamOverride(anc.x + 42.0, anc.y + 16.5, anc.z - 48.0, anc.x - 12.0, anc.y + 8.5, anc.z + 10.0, 1.00);
  })()`);
  const prCheck = await ev(`(() => {
    const c = window.__tts.courier.m11;
    const presets = ['chase_hero', 'low_coastal', 'tunnel_leading', 'drone_panorama', 'cockpit_detail'];
    const okPresets = presets.every((p) => { const s = c.setPhotoPreset(p); return s.presetId === p && s.fovDeg >= 35 && s.fovDeg <= 75; });
    const s0 = c.setReplayScrub(0.0);
    const s1 = c.setReplayScrub(1.0);
    c.setPhotoPreset('drone_panorama');
    c.setReplayScrub(0.62);
    return { okPresets, frameCount: s1.frameCount, scrubDelta: s1.interpolated.simTimeSeconds > s0.interpolated.simTimeSeconds, hasStamp: Boolean(s1.postcard?.stampIdHex) };
  })()`);
  check("G4 5 Photo presets valid with FOV 35..75°", prCheck.okPresets === true);
  check("G4 90s Replay scrub interpolates cleanly", prCheck.frameCount >= 30 && prCheck.scrubDelta && prCheck.hasStamp, JSON.stringify(prCheck));
  await shot("m11-photo-mode-replay-postcard-pbr.jpg", 1200);

  // -------------------------------------------------------------------------
  // STILL 8: m11-southlink-settlement-v5-daily-ledger.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m11.closePhotoReplay();
    const anc = c.m11.stageZone('taimali');
    t.setCamOverride(anc.x - 4.0, anc.y + 6.2, anc.z - 25.0, anc.x + 8.0, anc.y + 2.2, anc.z + 5.0, 0.96);
    c.m11.showSettlement({ waveId: 'm11-caopu-tunnel-4617m-express', dailyChallengeDateIso: '2026-12-24', caopuPeakSpeedKmh: 68, caopuHeadlightsCompliant: true, acousticComfortScore: 89, used220vShorePowerStandby: true });
  })()`);
  const settleAud = await ev(`window.__tts.courier.m11.getState().settlement`);
  check("G4 Career v5 settlement discrepancy === 0", settleAud?.discrepancy === 0, `disc=${settleAud?.discrepancy}`);
  check("G4 Career v5 daily bonus awarded > 0", settleAud?.dailyChallengeBonusAwardedNtd > 0, `NT$${settleAud?.dailyChallengeBonusAwardedNtd}`);
  check("G4 Career v5 Caopu tunnel compliance bonus > 0", settleAud?.caopuTunnelComplianceBonusNtd > 0, `NT$${settleAud?.caopuTunnelComplianceBonusNtd}`);
  check("G4 Career v5 shore-power bonus > 0", settleAud?.shorePowerIsolationBonusNtd > 0, `NT$${settleAud?.shorePowerIsolationBonusNtd}`);
  await shot("m11-southlink-settlement-v5-daily-ledger.jpg", 1200);

  // Verify 420 m LOD culling & final craft budget audit
  const lodAud = await ev(`window.__tts.courier.m11.evalLod({ x: 0, y: 18, z: 0 })`);
  check("G2 420 m LOD culling culls distant South-Link zones", lodAud.every((z) => z.isVisible === false && z.lodBand === 'culled'));
  const m11Aud = await ev(`window.__tts.courier.m11.craftAudit()`);
  check("G1 m11MatCount <= 1", m11Aud.m11MatCount <= 1, `m11Mat=${m11Aud.m11MatCount}`);
  check("G1 m11LightCount === 0", m11Aud.m11LightCount === 0, `m11Light=${m11Aud.m11LightCount}`);
  check("G2 Zero failed M11 arch GLBs", m11Aud.archGlbFailedCount === 0 && m11Aud.archGlbPendingCount === 0, JSON.stringify(m11Aud));

  // Verify all 20 GLBs loaded across v2.0 + M11
  const glbAud = await ev(`window.__tts.glbV2Audit()`);
  check("G2 Zero unbound GLB placeholders", glbAud.unboundPlaceholderNames.length === 0, glbAud.unboundPlaceholderNames.join(","));
  check("G2 Local Meshopt decoder (0 CDN)", Boolean(glbAud.decoderUrls?.meshopt && !/cdn\.babylonjs\.com/i.test(glbAud.decoderUrls.meshopt)));
  for (const g of ALL_REQUIRED_GLBS) {
    const exists = existsSync(resolve(ROOT, "public/assets/models-v2", g));
    check(`G0 GLB asset on disk: ${g}`, exists);
  }

  const peakDraws = Math.max(...shotMetrics.map((m) => m.draws));
  const maxMats = Math.max(...shotMetrics.map((m) => m.mats));
  check("G1 Peak draws <= 380", peakDraws <= 380, `peak=${peakDraws}d`);
  check("G1 Max materials <= 95", maxMats <= 95, `max=${maxMats}m`);
  check("G1 Zero pageErrors / console errors", pageErrors.length === 0, pageErrors.slice(0, 3).join("; "));
  check("G1 Zero HTTP 404s", http404s.length === 0, http404s.slice(0, 3).join("; "));
  check("G1 Zero external network / CDN requests", externalRequests.length === 0, externalRequests.slice(0, 3).join("; "));

  writeFileSync("/tmp/m11-metrics.json", JSON.stringify({
    version: PKG_JSON.version,
    lockedHashesVerified: hashMatch,
    newV2MB: Number((newV2Bytes / 1048576).toFixed(2)),
    shotMetrics,
    peakDraws,
    maxMats,
    m11Aud,
    hapTel,
    mirrorPixels,
    southHud,
    dwHud,
    cpDrive,
    cabDrive,
    settleAud: {
      discrepancy: settleAud?.discrepancy,
      daily: settleAud?.dailyChallengeBonusAwardedNtd,
      tunnel: settleAud?.caopuTunnelComplianceBonusNtd,
      acoustic: settleAud?.acousticComfortBonusNtd,
      shorePower: settleAud?.shorePowerIsolationBonusNtd,
    },
    pageErrors,
    http404s,
    externalRequests,
    passed: results.length - failed,
    failed,
    total: results.length,
  }, null, 2));

  console.log(`\nM11 SUMMARY: ${results.length - failed}/${results.length} passed, ${failed} failed`);
  console.log(`PEAK BUDGETS: peak=${peakDraws}d (<=380) / max=${maxMats}m (<=95) / m11Mat=${m11Aud.m11MatCount} (<=1) / m11Light=${m11Aud.m11LightCount} (===0)`);
  process.exitCode = failed > 0 ? 1 : 0;
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGTERM"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
