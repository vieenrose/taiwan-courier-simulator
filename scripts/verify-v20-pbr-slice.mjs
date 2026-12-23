#!/usr/bin/env node
/**
 * WP20.1 — PBR v2 + Shadow + SSAO2 + Blender GLB Verification Suite
 * (`scripts/verify-v20-pbr-slice.mjs`).
 *
 * Serves `dist/` locally on a subpath (`--base ./` verification), launches headless Chromium
 * at 2560×1440, verifies all WP20.1 rendering/asset/budget gates, and captures 6 stills:
 *   1. docs/screenshots/v20-taitung-4carrier-pbr.jpg
 *   2. docs/screenshots/v20-chuanguang-locker-glb.jpg
 *   3. docs/screenshots/v20-fugang-harbor-pbr.jpg
 *   4. docs/screenshots/v20-guanshan-granary-pbr.jpg
 *   5. docs/screenshots/v20-ta30-1p-cockpit-pbr.jpg
 *   6. docs/screenshots/v20-closeup-shadow-material-macro.jpg
 *
 * Usage: npx vite build --base ./ && timeout -k 10 360 node scripts/verify-v20-pbr-slice.mjs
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

const PORT = Number(process.env.TTS_PORT || 4320);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9520);
const SUBPATH = "/subpath/tts";
const BASE = `http://127.0.0.1:${PORT}${SUBPATH}/`;
const ROOT = resolve(new URL("..", import.meta.url).pathname);
const DIST_DIR = resolve(ROOT, "dist");
const SHOTS = resolve(ROOT, "docs/screenshots");
mkdirSync(SHOTS, { recursive: true });

const PKG_JSON = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8"));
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
// Static & Integrity Checks (75/75 hashes, README/LICENSE, asset sizes)
// ---------------------------------------------------------------------------
const PROTECTED_HASHES = {};
// Exact authoritative load order matching scripts/verify-courier-m10.mjs (m8 first, m7/m9 override typo in m8, then m10).
for (const fname of ["verify-courier-m8.mjs", "verify-courier-m7.mjs", "verify-courier-m9.mjs", "verify-courier-m10.mjs"]) {
  const src = readFileSync(resolve(ROOT, "scripts", fname), "utf8");
  for (const m of src.matchAll(/"(src\/[^"]+)":\s*"([0-9a-f]{64})"/g)) {
    PROTECTED_HASHES[m[1]] = m[2];
  }
}
let hashMatch = 0;
for (const [relPath, expected] of Object.entries(PROTECTED_HASHES)) {
  const actual = createHash("sha256").update(readFileSync(resolve(ROOT, relPath))).digest("hex");
  if (actual === expected) hashMatch++;
  else check(`SHA-256 mismatch: ${relPath}`, false, `got ${actual.slice(0, 12)} exp ${expected.slice(0, 12)}`);
}
check("G0 locked pure-TS SHA-256 hashes === 75/75", hashMatch === 75, `${hashMatch}/${Object.keys(PROTECTED_HASHES).length}`);

const readmeLicDiff = execSync("git diff -- README.md LICENSE", { cwd: ROOT, encoding: "utf8" }).trim();
check("G0 README.md and LICENSE completely untouched", readmeLicDiff.length === 0);
check("G0 package.json version === 2.0.0-dev", PKG_JSON.version === "2.0.0-dev", PKG_JSON.version);

const pbrV2Bytes = dirSizeBytes(resolve(ROOT, "public/assets/pbr-v2"));
const lockerGlbPath = resolve(ROOT, "public/assets/models-v2/jupi_locker_bank.glb");
const lockerGlbBytes = existsSync(lockerGlbPath) ? statSync(lockerGlbPath).size : 0;
const totalAssetsBytes = dirSizeBytes(resolve(ROOT, "public/assets"));
check("G0 public/assets/pbr-v2/ <= 12 MB", pbrV2Bytes > 0 && pbrV2Bytes <= 12 * 1024 * 1024, `${(pbrV2Bytes / 1048576).toFixed(2)} MB`);
check("G0 jupi_locker_bank.glb exists and <= 1.5 MB", lockerGlbBytes > 0 && lockerGlbBytes <= 1.5 * 1024 * 1024, `${(lockerGlbBytes / 1024).toFixed(1)} KB`);
console.log(`INFO: total public/assets/ size = ${(totalAssetsBytes / 1048576).toFixed(2)} MB (pre-existing legacy pbr+models + new v2 sets)`);

// ---------------------------------------------------------------------------
// Local Static Server
// ---------------------------------------------------------------------------
const server = http.createServer((req, res) => {
  const urlPath = (req.url || "/").split("?")[0];
  if (!urlPath.startsWith(SUBPATH)) {
    http404s.push(urlPath);
    res.writeHead(404);
    res.end("Not Found");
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
  res.writeHead(200, {
    "Content-Type": MIME[extname(filePath)] || "application/octet-stream",
    "Cache-Control": "no-cache",
  });
  if (req.method === "HEAD") { res.end(); return; }
  createReadStream(filePath).pipe(res);
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));

const PROFILE_DIR = `/tmp/tts-v20-pbr-${Date.now()}`;
const chrome = spawn("google-chrome", [
  "--headless=new", "--no-sandbox", "--disable-dev-shm-usage",
  "--use-gl=angle", "--use-angle=gl", "--ignore-gpu-blocklist", "--enable-gpu",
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
      const txt = `${det?.text || "exception"} ${det?.exception?.description || ""}`.slice(0, 260);
      pageErrors.push(txt);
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
    const i = ++id;
    pending.set(i, { res, rej });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  const ev = async (expression) => {
    const r = await S("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) {
      throw new Error((r.exceptionDetails.exception?.description || r.exceptionDetails.text) + " @ " + expression.slice(0, 140));
    }
    return r.result?.value;
  };
  await S("Runtime.enable");
  await S("Log.enable");
  await S("Page.enable");
  await S("Network.enable");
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
    const fsStats = await ev(`window.__tts.sampleFrameStats(3)`);
    const r = await S("Page.captureScreenshot", { format: "jpeg", quality: 92 });
    writeFileSync(join(SHOTS, name), Buffer.from(r.data, "base64"));
    shotMetrics.push({ shot: name, draws: fsStats.draws, mats: fsStats.mats });
    console.log(`captured ${name} -> draws=${fsStats.draws}, mats=${fsStats.mats}`);
    check(`Budget ${name} (draws<=450 hard, mats<=110 hard)`, fsStats.draws < 450 && fsStats.mats < 110, `${fsStats.draws}d/${fsStats.mats}m`);
  }

  // Boot game directly at High tier with ?autostart=1
  await S("Page.navigate", { url: BASE + "?quality=high&autostart=1" });
  await waitFor("!!(window.__tts && window.__tts.courier && window.__tts.courier.m10 && window.__tts.state().started)", 120000, "autostart boot");
  await sleep(900);

  // Wait for PBR v2 textures & stage Taitung zone so jupi_locker_bank.glb loads!
  const pbrReady = await ev(`window.__tts.waitPbrV2Ready(20000)`);
  check("G1 >= 8 pbrV2_* materials loaded albedo+normal+ORM (isReady)", pbrReady.readyTexturedCount >= 8 && pbrReady.failedIds.length === 0, `${pbrReady.readyTexturedCount}/${pbrReady.texturedMaterialCount} ready, failed=[${pbrReady.failedIds.join(",")}]`);

  await ev(`(() => {
    const st = document.createElement('style');
    st.textContent = '#prompt,#warn,#dockHudMeter,#dockChoiceModal,#toast,#tutorialBanner,#routeAdvisor,#cabHud,#hud,#speedo{display:none!important}';
    document.head.appendChild(st);
    window.__tts.setPaused(false);
    window.__tts.setAutopilot(false);
    window.__tts.courier.m5.skipOnboarding();
    window.__tts.courier.m5.clearNotice();
    window.__tts.setWeatherState('clear', true);
    window.__tts.setWetness(0.05);
  })()`);

  // Check lobby dynamic version badge = v2.0-dev
  const verLabelOk = await ev(`(() => {
    window.__tts.courier.m5.setLobbyVisible(true);
    const txt = document.getElementById('courierDispatchLobby')?.textContent ?? '';
    const ok = txt.includes('v2.0-dev') && !/(7-Eleven|FamilyMart|CPC|中油|黑貓|宅配通|新竹物流|統一速達|大榮)/i.test(txt);
    window.__tts.courier.m5.setLobbyVisible(false);
    return { ok, hasV2: txt.includes('v2.0-dev') };
  })()`);
  check("G0 Lobby displays v2.0-dev with 0 real trademarks", verLabelOk.ok === true, `hasV2=${verLabelOk.hasV2}`);
  check("G0 heavyCoeRigCount === 0", (await ev(`window.__tts.heavyCoeRigCount()`)) === 0);

  // -------------------------------------------------------------------------
  // STILL 1: v20-taitung-4carrier-pbr.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m10.activateWave('m10-taitung-south-gateway-cluster');
    c.m4.setPerspective('chase_3p');
    t.setTimeOfDay(10.6);
    c.m4.setClockAndWeather(636, 'clear', false);
    const anc = c.m10.stageZone('taitung_city_south_hub');
    const fx = Math.sin(anc.yaw), fz = Math.cos(anc.yaw), rx = Math.cos(anc.yaw), rz = -Math.sin(anc.yaw);
    const vx = anc.x - fx * 3.8 - rx * 1.8, vz = anc.z - fz * 3.8 - rz * 1.8;
    const vy = anc.y + 0.16;
    t.truck.physics.setPose(vx, vz, anc.yaw, () => vy, true);
    t.truck.x = vx; t.truck.y = vy; t.truck.z = vz; t.truck.yaw = anc.yaw;
    t.truck.speed = 0; t.truck.physics.speed = 0;
    t.truck.tractorRoot.position.set(vx, vy, vz);
    t.truck.tractorRoot.rotation.set(0, anc.yaw, 0);
    t.setCamOverride(anc.x - fx * 20.5 - rx * 1.2, anc.y + 6.8, anc.z - fz * 20.5 - rz * 1.2, anc.x + fx * 6.5 - rx * 0.4, anc.y + 3.2, anc.z + fz * 6.5 - rz * 0.4, 0.90);
  })()`);
  const lockerLoaded = await ev(`window.__tts.courier.m10.waitForLockerGlb(20000)`);
  const glbAud = await ev(`window.__tts.glbV2Audit()`);
  const jupiInst = glbAud.instances.find((i) => i.path.includes("jupi_locker_bank.glb"));
  check("G2 jupi_locker_bank.glb loaded live (meshCount>0, vertexCount>=500, receiveShadows)", lockerLoaded && jupiInst && jupiInst.meshCount > 0 && jupiInst.vertexCount >= 500 && jupiInst.receiveShadowCount > 0, jupiInst ? `${jupiInst.meshCount}m/${jupiInst.vertexCount}v/${jupiInst.receiveShadowCount}rcv` : "MISSING");

  const lightAud = await ev(`window.__tts.lightingV2Audit()`);
  check("G1 scene.environmentTexture non-null & ready", lightAud.envTextureReady === true, `envInt=${lightAud.environmentIntensity}`);
  check("G1 active shadow generator (CSM or fallback) with >= 15 casters", (lightAud.activeShadowGeneratorKind === "CascadedShadowGenerator" || lightAud.activeShadowGeneratorKind === "ShadowGenerator") && lightAud.shadowCasterCount >= 15, `${lightAud.activeShadowGeneratorKind} map=${lightAud.shadowMapSize} cascades=${lightAud.numCascades} casters=${lightAud.shadowCasterCount}`);
  check("G1 ACES tone mapping active", lightAud.toneMappingEnabled === true);
  console.log("INFO lightingV2Audit:", JSON.stringify(lightAud));

  await shot("v20-taitung-4carrier-pbr.jpg", 1200);

  // -------------------------------------------------------------------------
  // STILL 2: v20-chuanguang-locker-glb.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    t.setTimeOfDay(10.4);
    c.m4.setClockAndWeather(624, 'clear', false);
    const anc = c.m10.stageZone('taitung_city_south_hub');
    const fx = Math.sin(anc.yaw), fz = Math.cos(anc.yaw), rx = Math.cos(anc.yaw), rz = -Math.sin(anc.yaw);
    const sx = anc.x - rx * 14.0 - fx * 5.65;
    const sz = anc.z - rz * 14.0 - fz * 5.65;
    const vy = anc.y + 0.16;
    t.truck.physics.setPose(sx, sz, anc.yaw + Math.PI * 0.5, () => vy, true);
    t.truck.x = sx; t.truck.y = vy; t.truck.z = sz; t.truck.yaw = anc.yaw + Math.PI * 0.5;
    t.truck.tractorRoot.position.set(sx, vy, sz);
    t.truck.tractorRoot.rotation.set(0, anc.yaw + Math.PI * 0.5, 0);
    const lx = anc.x - rx * 10.6 - fx * 5.2;
    const lz = anc.z - rz * 10.6 - fz * 5.2;
    c.m4.setPerspective('chase_3p');
    c.m8.stageOnFootUnloading(lx, vy, lz, anc.yaw + Math.PI, true);
    // 3/4 establishing shot showing beveled GLB locker cubbies, canopy, bollards, scooter & courier!
    t.setCamOverride(anc.x - rx * 8.6 + fx * 1.6, anc.y + 2.8, anc.z - rz * 8.6 + fz * 1.6, anc.x - rx * 12.6 - fx * 8.4, anc.y + 2.0, anc.z - rz * 12.6 - fz * 8.4, 0.88);
  })()`);
  await shot("v20-chuanguang-locker-glb.jpg", 1100);

  // -------------------------------------------------------------------------
  // STILL 6 (taken right here while at Chuanguang locker!): v20-closeup-shadow-material-macro.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    const anc = c.m10.stageZone('taitung_city_south_hub');
    const fx = Math.sin(anc.yaw), fz = Math.cos(anc.yaw), rx = Math.cos(anc.yaw), rz = -Math.sin(anc.yaw);
    // Move courier slightly right so the macro shot showcases beveled open door + parcel + kiosk + bollards + cast shadows!
    const lx2 = anc.x - rx * 9.3 - fx * 5.8;
    const lz2 = anc.z - rz * 9.3 - fz * 5.8;
    c.m8.stageOnFootUnloading(lx2, anc.y + 0.16, lz2, anc.yaw + Math.PI * 0.85, true);
    t.setCamOverride(anc.x - rx * 14.8 - fx * 4.4, anc.y + 1.55, anc.z - rz * 14.8 - fz * 4.4, anc.x - rx * 13.0 - fx * 8.8, anc.y + 1.25, anc.z - rz * 13.0 - fz * 8.8, 0.78);
  })()`);
  await shot("v20-closeup-shadow-material-macro.jpg", 1000);

  // -------------------------------------------------------------------------
  // STILL 3: v20-fugang-harbor-pbr.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m8.forceInCabAt?.(0, 0, 0, 0);
    c.m10.activateWave('m10-fugang-island-ferry-coldchain');
    c.m10.setShorePower(true);
    c.m8.setClockAndElevation(995, 6);
    c.m4.setPerspective('chase_3p');
    t.setTimeOfDay(11.4);
    c.m4.setClockAndWeather(684, 'clear', false);
    const anc = c.m10.stageZone('fugang_harbor');
    const fx = Math.sin(anc.yaw), fz = Math.cos(anc.yaw), rx = Math.cos(anc.yaw), rz = -Math.sin(anc.yaw);
    const vx = anc.x - rx * 4.2 - fx * 3.0, vz = anc.z - rz * 4.2 - fz * 3.0;
    const vy = anc.y + 0.16;
    t.truck.physics.setPose(vx, vz, anc.yaw, () => vy, true);
    t.truck.x = vx; t.truck.y = vy; t.truck.z = vz; t.truck.yaw = anc.yaw;
    t.truck.tractorRoot.position.set(vx, vy, vz);
    t.truck.tractorRoot.rotation.set(0, anc.yaw, 0);
    // Clear view from harbor-side showing pier slabs, shelter, shore power, T2B reefer & painted marine ferry!
    t.setCamOverride(anc.x - fx * 19.5 - rx * 1.5, anc.y + 5.8, anc.z - fz * 19.5 - rz * 1.5, anc.x - rx * 5.8 + fx * 1.5, anc.y + 2.8, anc.z - rz * 5.8 + fz * 1.5, 0.96);
  })()`);
  await shot("v20-fugang-harbor-pbr.jpg", 1100);

  // -------------------------------------------------------------------------
  // STILL 4: v20-guanshan-granary-pbr.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m10.activateWave('m10-guanshan-rice-express');
    c.m10.setShorePower(false);
    c.m4.setPerspective('chase_3p');
    t.setTimeOfDay(10.5);
    c.m4.setClockAndWeather(630, 'clear', false);
    const anc = c.m10.stageZone('guanshan');
    const fx = Math.sin(anc.yaw), fz = Math.cos(anc.yaw), rx = Math.cos(anc.yaw), rz = -Math.sin(anc.yaw);
    const vx = anc.x - fx * 3.0 + rx * 0.6, vz = anc.z - fz * 3.0 + rz * 0.6;
    const vy = anc.y + 0.10;
    t.truck.physics.setPose(vx, vz, anc.yaw, () => vy, true);
    t.truck.x = vx; t.truck.y = vy; t.truck.z = vz; t.truck.yaw = anc.yaw;
    t.truck.tractorRoot.position.set(vx, vy, vz);
    t.truck.tractorRoot.rotation.set(0, anc.yaw, 0);
    t.setCamOverride(anc.x - fx * 21.0 + rx * 2.5, anc.y + 5.8, anc.z - fz * 21.0 + rz * 2.5, anc.x - rx * 2.0, anc.y + 2.8, anc.z - rz * 2.0, 0.90);
  })()`);
  await shot("v20-guanshan-granary-pbr.jpg", 1100);

  // -------------------------------------------------------------------------
  // STILL 5: v20-ta30-1p-cockpit-pbr.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m10.hideAllZones();
    c.m4.setPerspective('cockpit_1p');
    c.m4.setWiperMode('off');
    t.setWeatherState('clear', true);
    t.setWetness(0.12);
    t.setTimeOfDay(11.2);
    c.m4.setClockAndWeather(672, 'clear', false);
    t.teleportToEdge('e_ta30_east_descent', 0.04, 1);
    c.m10.refreshFoliageAt(t.truck.x, t.truck.z);
    t.debugSetSim({ speedKmh: 50, handbrake: false, fatigue: 0, dmg: 0 });
    t.truck.physics.lightsOn = true; t.truck.updateLightsAndSignals(0);
    t.clearCamOverride();
  })()`);
  await shot("v20-ta30-1p-cockpit-pbr.jpg", 1000);
  const cp = await ev(`window.__tts.courier.m4.cockpitAudits()`);
  check("G1 RTT mirror draws <= 8/16 on 1P cockpit", cp.cockpitMirrorRttActiveDraws >= 0 && cp.cockpitMirrorRttActiveDraws <= 8, `rtt=${cp.cockpitMirrorRttActiveDraws}`);

  const peakDraws = Math.max(...shotMetrics.map((m) => m.draws));
  const maxMats = Math.max(...shotMetrics.map((m) => m.mats));
  check("G1 Target peakDraws <= 380 (hard < 450)", peakDraws <= 380, `peak=${peakDraws}d`);
  check("G1 Target maxMaterials <= 95 (hard < 110)", maxMats <= 95, `max=${maxMats}m`);
  check("G1 Zero pageErrors / console errors", pageErrors.length === 0, pageErrors.slice(0, 3).join("; "));
  check("G1 Zero HTTP 404s", http404s.length === 0, http404s.slice(0, 3).join("; "));
  check("G1 Zero runtime CDN / external network fetches", externalRequests.length === 0, externalRequests.slice(0, 3).join("; "));

  const summary = {
    version: PKG_JSON.version,
    protectedSha256MatchCount: hashMatch,
    pbrV2MB: Number((pbrV2Bytes / 1048576).toFixed(2)),
    lockerGlbKB: Number((lockerGlbBytes / 1024).toFixed(1)),
    totalPublicAssetsMB: Number((totalAssetsBytes / 1048576).toFixed(2)),
    pbrReady,
    lightAud,
    jupiInst,
    shotMetrics,
    peakDraws,
    maxMats,
    pageErrors,
    http404s,
    externalRequests,
    passed: results.length - failed,
    failed,
    total: results.length,
  };
  writeFileSync("/tmp/v20-pbr-slice-metrics.json", JSON.stringify(summary, null, 2));
  console.log(`\nSUMMARY: ${results.length - failed}/${results.length} passed, ${failed} failed`);
  console.log(`PEAK BUDGETS: peak=${peakDraws}d (target <=380, hard <450) / max=${maxMats}m (target <=95, hard <110)`);
  process.exitCode = failed > 0 ? 1 : 0;
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGTERM"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
