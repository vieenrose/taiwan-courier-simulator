#!/usr/bin/env node
/**
 * WP20.2 — Beveled Taiwan Architecture GLB Kit, Shared PBR Singleton Rebinding,
 * Dynamic Fresnel Harbor Water & 7-Still Verification Suite (`scripts/verify-v20-pbr-slice.mjs`).
 *
 * Serves `dist/` locally on a subpath (`--base ./` verification), launches headless Chromium
 * at 2560×1440 (1280×720 @ dpr=2), verifies all WP20.2 rendering/asset/budget gates, and
 * captures all 7 stills:
 *   1. docs/screenshots/v20-taitung-4carrier-pbr.jpg
 *   2. docs/screenshots/v20-chuanguang-locker-glb.jpg
 *   3. docs/screenshots/v20-fugang-harbor-pbr.jpg
 *   4. docs/screenshots/v20-guanshan-granary-pbr.jpg
 *   5. docs/screenshots/v20-hualien-qilou-shophouse.jpg
 *   6. docs/screenshots/v20-ta30-1p-cockpit-pbr.jpg
 *   7. docs/screenshots/v20-closeup-shadow-material-macro.jpg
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
const REQUIRED_GLBS = [
  "jupi_locker_bank.glb",
  "carrier_depot_bay.glb",
  "taiwan_shophouse_qilou.glb",
  "fugang_island_ferry.glb",
  "fugang_coldchain_pier.glb",
  "taitung_carp_hill_rail.glb",
  "guanshan_granary_compound.glb",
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
// Static & Integrity Checks (75/75 hashes, README/LICENSE, asset sizes)
// ---------------------------------------------------------------------------
const PROTECTED_HASHES = {};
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
const modelsV2Bytes = dirSizeBytes(resolve(ROOT, "public/assets/models-v2"));
const decodersBytes = dirSizeBytes(resolve(ROOT, "public/assets/decoders"));
const newV2Bytes = pbrV2Bytes + modelsV2Bytes + decodersBytes;
const totalAssetsBytes = dirSizeBytes(resolve(ROOT, "public/assets"));
check(
  "G0 new public/assets/{pbr-v2,models-v2,decoders} <= 14 MB",
  newV2Bytes > 0 && newV2Bytes <= 14 * 1024 * 1024,
  `${(newV2Bytes / 1048576).toFixed(2)} MB (pbr=${(pbrV2Bytes / 1048576).toFixed(2)} models=${(modelsV2Bytes / 1048576).toFixed(2)} dec=${(decodersBytes / 1024).toFixed(1)}KB)`,
);
check(
  "G0 local meshopt_decoder.js exists",
  existsSync(resolve(ROOT, "public/assets/decoders/meshopt_decoder.js")),
);
for (const g of REQUIRED_GLBS) {
  const p = resolve(ROOT, "public/assets/models-v2", g);
  const sz = existsSync(p) ? statSync(p).size : 0;
  check(`G0 GLB present: ${g}`, sz > 0 && sz <= 1.5 * 1024 * 1024, `${(sz / 1024).toFixed(1)} KB`);
}
console.log(`INFO: total public/assets/ size = ${(totalAssetsBytes / 1048576).toFixed(2)} MB`);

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
    check(`Budget ${name} (draws<450 hard, mats<=95 hard)`, fsStats.draws < 450 && fsStats.mats <= 95, `${fsStats.draws}d/${fsStats.mats}m`);
  }

  // Boot game directly at High tier with ?autostart=1
  await S("Page.navigate", { url: BASE + "?quality=high&autostart=1" });
  await waitFor("!!(window.__tts && window.__tts.courier && window.__tts.courier.m10 && window.__tts.state().started)", 120000, "autostart boot");
  await sleep(900);

  const pbrReady = await ev(`window.__tts.waitPbrV2Ready(20000)`);
  check(
    "G1 >= 8 pbrV2_* materials loaded albedo+normal+ORM (isReady)",
    pbrReady.readyTexturedCount >= 8 && pbrReady.failedIds.length === 0,
    `${pbrReady.readyTexturedCount}/${pbrReady.texturedMaterialCount} ready, failed=[${pbrReady.failedIds.join(",")}]`,
  );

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
    // Wide unclipped view of 4 steel-truss depots + TRA Rail Village canopy + Carp Hill + apron curb + 透天厝 backdrop
    t.setCamOverride(anc.x - fx * 26.5 - rx * 0.5, anc.y + 8.4, anc.z - fz * 26.5 - rz * 0.5, anc.x + fx * 5.0 - rx * 0.4, anc.y + 3.4, anc.z + fz * 5.0 - rz * 0.4, 0.96);
  })()`);
  const lockerLoaded = await ev(`window.__tts.courier.m10.waitForLockerGlb(20000)`);
  const archWait1 = await ev(`window.__tts.courier.m10.waitForArchGlbs(25000)`);
  console.log("INFO archWait1:", JSON.stringify(archWait1));
  check("G2 Zero failed architectural GLBs", archWait1.failed.length === 0 && archWait1.pending.length === 0, JSON.stringify(archWait1));

  const lightAud = await ev(`window.__tts.lightingV2Audit()`);
  check("G1 scene.environmentTexture non-null & ready", lightAud.envTextureReady === true, `envInt=${lightAud.environmentIntensity}`);
  check(
    "G1 active shadow generator (CSM or fallback) with >= 15 casters",
    (lightAud.activeShadowGeneratorKind === "CascadedShadowGenerator" || lightAud.activeShadowGeneratorKind === "ShadowGenerator") && lightAud.shadowCasterCount >= 15,
    `${lightAud.activeShadowGeneratorKind} map=${lightAud.shadowMapSize} cascades=${lightAud.numCascades} casters=${lightAud.shadowCasterCount}`,
  );
  check("G1 ACES tone mapping active", lightAud.toneMappingEnabled === true);
  console.log("INFO lightingV2Audit:", JSON.stringify(lightAud));

  await shot("v20-taitung-4carrier-pbr.jpg", 1300);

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
    t.setCamOverride(anc.x - rx * 8.6 + fx * 1.6, anc.y + 2.8, anc.z - rz * 8.6 + fz * 1.6, anc.x - rx * 12.6 - fx * 8.4, anc.y + 2.0, anc.z - rz * 12.6 - fz * 8.4, 0.88);
  })()`);
  await shot("v20-chuanguang-locker-glb.jpg", 1100);

  // -------------------------------------------------------------------------
  // STILL 7 (taken right here while at Chuanguang locker!): v20-closeup-shadow-material-macro.jpg
  // Re-framed cleanly from the front-right clear of the T0 scooter so beveled cubbies,
  // bolted yellow/black bollards, concrete expansion joints & cast shadows shine!
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    const anc = c.m10.stageZone('taitung_city_south_hub');
    const fx = Math.sin(anc.yaw), fz = Math.cos(anc.yaw), rx = Math.cos(anc.yaw), rz = -Math.sin(anc.yaw);
    // Tuck scooter cleanly back to left side, courier further right
    const sx = anc.x - rx * 16.5 - fx * 5.0;
    const sz = anc.z - rz * 16.5 - fz * 5.0;
    const vy = anc.y + 0.16;
    t.truck.physics.setPose(sx, sz, anc.yaw + Math.PI * 0.5, () => vy, true);
    t.truck.x = sx; t.truck.y = vy; t.truck.z = sz; t.truck.yaw = anc.yaw + Math.PI * 0.5;
    t.truck.tractorRoot.position.set(sx, vy, sz);
    t.truck.tractorRoot.rotation.set(0, anc.yaw + Math.PI * 0.5, 0);
    const lx2 = anc.x - rx * 8.8 - fx * 5.8;
    const lz2 = anc.z - rz * 8.8 - fz * 5.8;
    c.m8.stageOnFootUnloading(lx2, vy, lz2, anc.yaw + Math.PI * 0.85, true);
    t.setCamOverride(anc.x - rx * 11.4 - fx * 4.5, anc.y + 1.65, anc.z - rz * 11.4 - fz * 4.5, anc.x - rx * 13.0 - fx * 9.0, anc.y + 1.25, anc.z - rz * 13.0 - fz * 9.0, 0.72);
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
    const vx = anc.x - rx * 4.6 - fx * 2.2, vz = anc.z - rz * 4.6 - fz * 2.2;
    const vy = anc.y + 0.16;
    t.truck.physics.setPose(vx, vz, anc.yaw, () => vy, true);
    t.truck.x = vx; t.truck.y = vy; t.truck.z = vz; t.truck.yaw = anc.yaw;
    t.truck.tractorRoot.position.set(vx, vy, vz);
    t.truck.tractorRoot.rotation.set(0, anc.yaw, 0);
    t.setCamOverride(anc.x - fx * 20.5 - rx * 3.2, anc.y + 6.4, anc.z - fz * 20.5 - rz * 3.2, anc.x - rx * 5.2 + fx * 1.5, anc.y + 2.8, anc.z - rz * 5.2 + fz * 1.5, 0.96);
  })()`);
  const waterBefore = await ev(`window.__tts.courier.m10.v20Audit()?.water`);
  await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))))`);
  const waterAfter = await ev(`window.__tts.courier.m10.v20Audit()?.water`);
  console.log("INFO waterBefore:", JSON.stringify(waterBefore), "waterAfter:", JSON.stringify(waterAfter));
  check(
    "G2 Dynamic Fresnel PBR harbor water active & scrolling",
    Boolean(waterBefore?.dualNormal && waterAfter?.enabled && (waterAfter.scrollA[0] !== waterBefore.scrollA[0] || waterAfter.scrollB[0] !== waterBefore.scrollB[0])),
    waterAfter ? `ior=${waterAfter.clearCoatIor} A=${waterAfter.scrollA} B=${waterAfter.scrollB}` : "MISSING",
  );
  // Check meshes near Fugang pier to catch any unexpected stray trucks/walls
  const fugangNearby = await ev(`(() => {
    const c = window.__tts.courier; const anc = c.m10.stageZone('fugang_harbor');
    const sc = window.__tts.scene;
    if (!sc) return [];
    const hits = [];
    for (const m of sc.meshes) {
      if (!m.isEnabled(true) || !m.isVisible) continue;
      const b = m.getBoundingInfo?.()?.boundingBox;
      if (!b) continue;
      const ctr = b.centerWorld;
      const dx = ctr.x - anc.x, dz = ctr.z - anc.z;
      if (dx * dx + dz * dz < 35 * 35 && !m.name.startsWith('m10_') && !m.name.startsWith('terrainChunk') && !m.name.startsWith('grass') && !m.name.startsWith('foliage') && !m.name.startsWith('road') && !m.name.startsWith('tree') && !m.name.startsWith('contactShadow')) {
        const ext = b.extendSizeWorld;
        if (ext.y > 0.6) hits.push({ name: m.name, d: Math.round(Math.hypot(dx, dz)), y: Number(ctr.y.toFixed(1)), size: [Number((ext.x*2).toFixed(1)), Number((ext.y*2).toFixed(1)), Number((ext.z*2).toFixed(1))] });
      }
    }
    return hits.slice(0, 25);
  })()`);
  console.log("INFO fugangNearby:", JSON.stringify(fugangNearby));

  await shot("v20-fugang-harbor-pbr.jpg", 1200);

  // -------------------------------------------------------------------------
  // STILL 4: v20-guanshan-granary-pbr.jpg + sign unclipped check (minX >= 16px)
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
    // Framed wider & shifted slightly left so GUANSHAN GRANARY sign is 100% unclipped inside Still 4!
    t.setCamOverride(anc.x - fx * 25.0 - rx * 1.0, anc.y + 6.4, anc.z - fz * 25.0 - rz * 1.0, anc.x - rx * 3.8, anc.y + 2.8, anc.z - rz * 3.8, 0.92);
  })()`);
  await sleep(700);
  const gsSignScreen = await ev(`(() => {
    const sc = window.__tts.scene;
    if (!sc) return null;
    const sign = sc.getMeshByName('m10_gs_signGranary');
    if (!sign) return null;
    sign.computeWorldMatrix(true);
    const b = sign.getBoundingInfo().boundingBox;
    const cam = sc.activeCamera;
    const eng = sc.getEngine();
    const w = eng.getRenderWidth() / (window.devicePixelRatio || 1);
    const h = eng.getRenderHeight() / (window.devicePixelRatio || 1);
    const vm = cam.getViewMatrix();
    const pm = cam.getProjectionMatrix();
    const tMat = vm.multiply(pm);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const c of b.vectorsWorld) {
      const p = c.clone();
      const x = p.x * tMat.m[0] + p.y * tMat.m[4] + p.z * tMat.m[8] + tMat.m[12];
      const y = p.x * tMat.m[1] + p.y * tMat.m[5] + p.z * tMat.m[9] + tMat.m[13];
      const ww = p.x * tMat.m[3] + p.y * tMat.m[7] + p.z * tMat.m[11] + tMat.m[15];
      if (ww <= 0) continue;
      const sx = ((x / ww) * 0.5 + 0.5) * w;
      const sy = (0.5 - (y / ww) * 0.5) * h;
      minX = Math.min(minX, sx); maxX = Math.max(maxX, sx);
      minY = Math.min(minY, sy); maxY = Math.max(maxY, sy);
    }
    return { minX: Math.round(minX), maxX: Math.round(maxX), minY: Math.round(minY), maxY: Math.round(maxY), vw: Math.round(w), vh: Math.round(h) };
  })()`);
  // Clean check without temporary diagnostic spam
  console.log("INFO gsSignScreen:", JSON.stringify(gsSignScreen));
  check(
    "G2 GUANSHAN GRANARY sign unclipped (minX >= 16px)",
    Boolean(gsSignScreen && gsSignScreen.minX >= 16 && gsSignScreen.maxX <= gsSignScreen.vw - 16),
    gsSignScreen ? `minX=${gsSignScreen.minX} maxX=${gsSignScreen.maxX} vw=${gsSignScreen.vw}` : "NO_SIGN_MESH",
  );
  await shot("v20-guanshan-granary-pbr.jpg", 1100);

  // -------------------------------------------------------------------------
  // STILL 5: v20-hualien-qilou-shophouse.jpg (multi-bay taiwan_shophouse_qilou.glb row!)
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m10.hideAllZones();
    c.m4.setPerspective('chase_3p');
    t.setTimeOfDay(10.2);
    c.m4.setClockAndWeather(612, 'clear', false);
    const row = c.m10.stageQilouRow('e_conn_north_hualien', 0.33);
    if (row) {
      const fx = Math.sin(row.yaw), fz = Math.cos(row.yaw), rx = Math.cos(row.yaw), rz = -Math.sin(row.yaw);
      // Park van softly along curb across the street facing the row
      const vx = row.x - rx * 4.5 - fx * 6.0, vz = row.z - rz * 4.5 - fz * 6.0;
      const vy = row.y + 0.08;
      t.truck.physics.setPose(vx, vz, row.yaw, () => vy, true);
      t.truck.x = vx; t.truck.y = vy; t.truck.z = vz; t.truck.yaw = row.yaw;
      t.truck.tractorRoot.position.set(vx, vy, vz);
      t.truck.tractorRoot.rotation.set(0, row.yaw, 0);
      // Oblique street-level view highlighting 騎樓 colonnade shadows, ceramic tile facade normals, extruded 鐵窗 cages & rooftop 水塔
      t.setCamOverride(
        row.x - rx * 14.5 - fx * 16.5, row.y + 4.4, row.z - rz * 14.5 - fz * 16.5,
        row.x + rx * 2.5 + fx * 3.0, row.y + 5.6, row.z + rz * 2.5 + fz * 3.0,
        0.92,
      );
    }
  })()`);
  await ev(`window.__tts.courier.m10.waitForArchGlbs(25000)`);
  await shot("v20-hualien-qilou-shophouse.jpg", 1200);

  // -------------------------------------------------------------------------
  // Audit ALL 7 GLBs loaded live + shared PBR singleton rebinding + local decoder
  // -------------------------------------------------------------------------
  const glbAud = await ev(`window.__tts.glbV2Audit()`);
  const v20Aud = await ev(`window.__tts.courier.m10.v20Audit()`);
  console.log("INFO glbV2Audit summary:", JSON.stringify({
    loadedAssetCount: glbAud.loadedAssetCount,
    liveInstanceCount: glbAud.liveInstanceCount,
    reboundPrimitiveCount: glbAud.reboundPrimitiveCount,
    disposedPlaceholderCount: glbAud.disposedPlaceholderCount,
    unboundPlaceholderNames: glbAud.unboundPlaceholderNames,
    glbMaterialNames: glbAud.glbMaterialNames,
    decoderUrls: glbAud.decoderUrls,
  }));
  for (const g of REQUIRED_GLBS) {
    const inst = glbAud.instances.find((i) => i.path.includes(g));
    check(
      `G2 ${g} loaded live (meshCount>0, receiveShadows, TANGENT, COLOR_0)`,
      Boolean(inst && inst.meshCount > 0 && inst.receiveShadowCount > 0 && inst.hasTangents && inst.hasColors),
      inst ? `${inst.meshCount}m/${inst.vertexCount}v/${inst.instanceCount}inst/${inst.receiveShadowCount}rcv mats=${inst.materials.length}` : "MISSING",
    );
  }
  check("G2 Shared PBR rebinding zero unbound placeholders", glbAud.unboundPlaceholderNames.length === 0, glbAud.unboundPlaceholderNames.join(","));
  check(
    "G2 Local Meshopt decoder configured (0 CDN)",
    Boolean(glbAud.decoderUrls?.meshopt && !/cdn\.babylonjs\.com/i.test(glbAud.decoderUrls.meshopt)),
    String(glbAud.decoderUrls?.meshopt),
  );

  // -------------------------------------------------------------------------
  // STILL 6: v20-ta30-1p-cockpit-pbr.jpg
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m10.releaseQilouRow();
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
  check("G1 Target maxMaterials <= 88 (hard <= 95)", maxMats <= 88, `max=${maxMats}m`);
  check("G1 Zero pageErrors / console errors", pageErrors.length === 0, pageErrors.slice(0, 3).join("; "));
  check("G1 Zero HTTP 404s", http404s.length === 0, http404s.slice(0, 3).join("; "));
  check("G1 Zero runtime CDN / external network fetches", externalRequests.length === 0, externalRequests.slice(0, 3).join("; "));

  const summary = {
    version: PKG_JSON.version,
    protectedSha256MatchCount: hashMatch,
    pbrV2MB: Number((pbrV2Bytes / 1048576).toFixed(2)),
    modelsV2MB: Number((modelsV2Bytes / 1048576).toFixed(2)),
    decodersKB: Number((decodersBytes / 1024).toFixed(1)),
    newV2MB: Number((newV2Bytes / 1048576).toFixed(2)),
    totalPublicAssetsMB: Number((totalAssetsBytes / 1048576).toFixed(2)),
    pbrReady,
    lightAud,
    glbAud,
    v20Aud,
    waterBefore,
    waterAfter,
    gsSignScreen,
    fugangNearby,
    rttDraws: cp.cockpitMirrorRttActiveDraws,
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
  console.log(`PEAK BUDGETS: peak=${peakDraws}d (target <=380, hard <450) / max=${maxMats}m (target <=88, hard <=95)`);
  process.exitCode = failed > 0 ? 1 : 0;
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGTERM"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
