#!/usr/bin/env node
/**
 * WP20.3 — Full 8-Still Verification Suite (`scripts/verify-v20-pbr-slice.mjs`).
 *
 * Serves `dist/` locally on a subpath (`--base ./`), boots headless Chromium at 2560×1440,
 * verifies ALL 19 live `.glb` assets (7 WP20.2 arch + 12 WP20.3 fleet/traffic/courier/cockpit/foliage),
 * 0 unbound placeholders, 4 named Courier_* AnimationGroups, shared PBR singletons, budgets
 * (`draws <= 380`, `materials <= 94/95`, `RTT <= 8`, new assets `<= 19.5 MB`, 0 CDN), and captures
 * all 8 Carbon mandatory 2560×1440 stills:
 *   1. docs/screenshots/v20-taitung-south-gateway-4carrier-wide.jpg
 *   2. docs/screenshots/v20-chuanguang-jupi-locker-macro-bevel.jpg
 *   3. docs/screenshots/v20-fugang-harbor-ferry-reefer-medium.jpg
 *   4. docs/screenshots/v20-ta30-1p-cockpit-typhoon-rain-macro.jpg
 *   5. docs/screenshots/v20-guanshan-granary-t1-van-medium.jpg
 *   6. docs/screenshots/v20-hualien-qilou-shophouse-t2a-street-medium.jpg
 *   7. docs/screenshots/v20-fleet-lineup-pbr-turntable-medium.jpg
 *   8. docs/screenshots/v20-taroko-cliff-foliage-road-wide.jpg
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
const REQUIRED_ARCH_GLBS = [
  "jupi_locker_bank.glb",
  "carrier_depot_bay.glb",
  "taiwan_shophouse_qilou.glb",
  "fugang_island_ferry.glb",
  "fugang_coldchain_pier.glb",
  "taitung_carp_hill_rail.glb",
  "guanshan_granary_compound.glb",
  "taroko_cliff_face.glb",
];
const REQUIRED_WP3_GLBS = [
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
const ALL_REQUIRED_GLBS = [...REQUIRED_ARCH_GLBS, ...REQUIRED_WP3_GLBS];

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
// Static & Integrity Checks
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
check("G0 README.md and LICENSE completely untouched", execSync("git diff -- README.md LICENSE", { cwd: ROOT, encoding: "utf8" }).trim().length === 0);
check("G0 package.json version matches v2 semver", /^(?:2|3)\.\d+\.\d+(-dev)?$/.test(PKG_JSON.version), PKG_JSON.version);

const pbrV2Bytes = dirSizeBytes(resolve(ROOT, "public/assets/pbr-v2"));
const modelsV2Bytes = dirSizeBytes(resolve(ROOT, "public/assets/models-v2"));
const decodersBytes = dirSizeBytes(resolve(ROOT, "public/assets/decoders"));
const newV2Bytes = pbrV2Bytes + modelsV2Bytes + decodersBytes;
check(
  "G0 new public/assets/{pbr-v2,models-v2,decoders} <= 19.5 MB",
  newV2Bytes > 0 && newV2Bytes <= 19.5 * 1024 * 1024,
  `${(newV2Bytes / 1048576).toFixed(2)} MB (pbr=${(pbrV2Bytes / 1048576).toFixed(2)} models=${(modelsV2Bytes / 1048576).toFixed(2)} dec=${(decodersBytes / 1024).toFixed(1)}KB)`,
);
// WP20.5b: Assert fleet_t1_van.glb flush crowned roof (zero side/trim vertices protrude above roofEdgeY=1.90)
{
  const tb = readFileSync(resolve(ROOT, "public/assets/models-v2/fleet_t1_van.glb"));
  const jl = tb.readUInt32LE(12);
  const tg = JSON.parse(tb.subarray(20, 20 + jl).toString("utf8"));
  const binStart = 20 + jl + 8;
  let maxNonRoofY = -1e9, maxRoofY = -1e9;
  for (const m of tg.meshes) {
    if (!m.name.startsWith("van_body_")) continue;
    const p = m.primitives[0];
    const pa = tg.accessors[p.attributes.POSITION];
    const bv = tg.bufferViews[pa.bufferView];
    const off = binStart + (bv.byteOffset || 0) + (pa.byteOffset || 0);
    const isClearcoat = m.name.includes("vehicleClearcoat");
    for (let k = 0; k < pa.count; k++) {
      const y = tb.readFloatLE(off + k * 12 + 4);
      if (isClearcoat) { if (y > maxRoofY) maxRoofY = y; }
      else { if (y > maxNonRoofY) maxNonRoofY = y; }
    }
  }
  check("G5 fleet_t1_van.glb flush crowned roof above all side/trim verts", maxRoofY > maxNonRoofY + 0.04, `roofMaxY=${maxRoofY.toFixed(3)} trimMaxY=${maxNonRoofY.toFixed(3)}`);
}
check("G0 CC0_MANIFEST.json present", existsSync(resolve(ROOT, "public/assets/models-v2/CC0_MANIFEST.json")));
check("G0 local meshopt_decoder.js exists", existsSync(resolve(ROOT, "public/assets/decoders/meshopt_decoder.js")));
for (const g of ALL_REQUIRED_GLBS) {
  const p = resolve(ROOT, "public/assets/models-v2", g);
  const sz = existsSync(p) ? statSync(p).size : 0;
  check(`G0 GLB present: ${g}`, sz > 0 && sz <= 2.0 * 1024 * 1024, `${(sz / 1024).toFixed(1)} KB`);
}

// ---------------------------------------------------------------------------
// Local Static Server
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

const PROFILE_DIR = `/tmp/tts-v20-wp3-${Date.now()}`;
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
    check(`Budget ${name} (draws<450 hard, mats<=95 hard)`, fsStats.draws < 450 && fsStats.mats <= 95, `${fsStats.draws}d/${fsStats.mats}m`);
  }

  await S("Page.navigate", { url: BASE + "?quality=high&autostart=1" });
  await waitFor("!!(window.__tts && window.__tts.courier && window.__tts.courier.m10 && window.__tts.courier.wp3 && window.__tts.state().started)", 120000, "autostart boot");
  await sleep(900);

  const pbrReady = await ev(`window.__tts.waitPbrV2Ready(20000)`);
  check("G1 >= 8 pbrV2_* textures ready", pbrReady.readyTexturedCount >= 8 && pbrReady.failedIds.length === 0, `${pbrReady.readyTexturedCount}/${pbrReady.texturedMaterialCount}`);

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
  check("G0 heavyCoeRigCount === 0", (await ev(`window.__tts.heavyCoeRigCount()`)) === 0);

  // Trigger hero fleet GLB mount immediately
  await ev(`window.__tts.courier.wp3.mountHeroFleet()`);

  // -------------------------------------------------------------------------
  // STILL 1: v20-taitung-south-gateway-4carrier-wide.jpg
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
    t.truck.tractorRoot.position.set(vx, vy, vz);
    t.truck.tractorRoot.rotation.set(0, anc.yaw, 0);
    t.setCamOverride(anc.x - fx * 26.5 - rx * 0.5, anc.y + 8.4, anc.z - fz * 26.5 - rz * 0.5, anc.x + fx * 5.0 - rx * 0.4, anc.y + 3.4, anc.z + fz * 5.0 - rz * 0.4, 0.96);
  })()`);
  await ev(`window.__tts.courier.m10.waitForLockerGlb(20000)`);
  const archWait = await ev(`window.__tts.courier.m10.waitForArchGlbs(25000)`);
  check("G2 Zero failed arch GLBs", archWait.failed.length === 0 && archWait.pending.length === 0, JSON.stringify(archWait.failed));
  await shot("v20-taitung-south-gateway-4carrier-wide.jpg", 1200);

  // -------------------------------------------------------------------------
  // STILL 2: v20-chuanguang-jupi-locker-macro-bevel.jpg (rigged humanoid courier + tubular dolly + T0 scooter!)
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    t.setTimeOfDay(10.4);
    c.m4.setClockAndWeather(624, 'clear', false);
    const anc = c.m10.stageZone('taitung_city_south_hub');
    const fx = Math.sin(anc.yaw), fz = Math.cos(anc.yaw), rx = Math.cos(anc.yaw), rz = -Math.sin(anc.yaw);
    const sx = anc.x - rx * 14.0 - fx * 5.65, sz = anc.z - rz * 14.0 - fz * 5.65, vy = anc.y + 0.16;
    t.truck.physics.setPose(sx, sz, anc.yaw + Math.PI * 0.5, () => vy, true);
    t.truck.x = sx; t.truck.y = vy; t.truck.z = sz; t.truck.yaw = anc.yaw + Math.PI * 0.5;
    t.truck.tractorRoot.position.set(sx, vy, sz);
    t.truck.tractorRoot.rotation.set(0, anc.yaw + Math.PI * 0.5, 0);
    // Courier facing locker/dolly cleanly from behind (+0.0 -> pushing toward locker)
    const lx = anc.x - rx * 10.6 - fx * 4.4, lz = anc.z - rz * 10.6 - fz * 4.4;
    c.m4.setPerspective('chase_3p');
    c.m8.stageOnFootUnloading(lx, vy, lz, anc.yaw + Math.PI * 0.72, true);
    c.wp3.playCourierAnim('Courier_PushDolly');
    t.setCamOverride(anc.x - rx * 8.2 + fx * 0.8, anc.y + 2.35, anc.z - rz * 8.2 + fz * 0.8, anc.x - rx * 12.6 - fx * 8.4, anc.y + 1.45, anc.z - rz * 12.6 - fz * 8.4, 0.82);
  })()`);
  await ev(`window.__tts.courier.wp3.waitAll(25000)`);
  await shot("v20-chuanguang-jupi-locker-macro-bevel.jpg", 1200);

  // -------------------------------------------------------------------------
  // STILL 3: v20-fugang-harbor-ferry-reefer-medium.jpg (wider water margin showing Fresnel ripples + T2B reefer!)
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
    const vx = anc.x - rx * 4.6 - fx * 2.2, vz = anc.z - rz * 4.6 - fz * 2.2, vy = anc.y + 0.16;
    t.truck.physics.setPose(vx, vz, anc.yaw, () => vy, true);
    t.truck.x = vx; t.truck.y = vy; t.truck.z = vz; t.truck.yaw = anc.yaw;
    t.truck.tractorRoot.position.set(vx, vy, vz);
    t.truck.tractorRoot.rotation.set(0, anc.yaw, 0);
    // WP20.5-C: Wider seaward coastal angle framing 35–45% open shimmering Fresnel harbor water + distant breakwater + ferry + T2B reefer!
    t.setCamOverride(anc.x - fx * 22.0 - rx * 8.5, anc.y + 6.2, anc.z - fz * 22.0 - rz * 8.5, anc.x - rx * 14.5 + fx * 3.0, anc.y + 1.6, anc.z - rz * 14.5 + fz * 3.0, 0.98);
  })()`);
  const waterBefore = await ev(`window.__tts.courier.m10.v20Audit()?.water`);
  await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))))`);
  const waterAfter = await ev(`window.__tts.courier.m10.v20Audit()?.water`);
  check("G2 Dynamic Fresnel harbor water active & scrolling", Boolean(waterBefore?.dualNormal && waterAfter?.enabled && (waterAfter.scrollA[0] !== waterBefore.scrollA[0] || waterAfter.scrollB[0] !== waterBefore.scrollB[0])));
  const bwInfo = await ev(`(() => {
    const s = window.__tts.scene;
    const hw = s.getMeshByName('m10_fg_harborWater');
    const tb = s.getMeshByName('m10_fg_tidalWaterline');
    return { waterWidth: hw ? Math.round(hw.getBoundingInfo().boundingBox.extendSize.x * 2) : 0, tidalOk: Boolean(tb && tb.isEnabled(true)) };
  })()`);
  check("G5 Fugang open basin water (>=120m) & wet tidal waterline", bwInfo.waterWidth >= 120 && bwInfo.tidalOk, JSON.stringify(bwInfo));
  await shot("v20-fugang-harbor-ferry-reefer-medium.jpg", 1100);

  // -------------------------------------------------------------------------
  // STILL 5: v20-guanshan-granary-t1-van-medium.jpg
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
    const vx = anc.x - fx * 3.0 + rx * 0.6, vz = anc.z - fz * 3.0 + rz * 0.6, vy = anc.y + 0.10;
    t.truck.physics.setPose(vx, vz, anc.yaw, () => vy, true);
    t.truck.x = vx; t.truck.y = vy; t.truck.z = vz; t.truck.yaw = anc.yaw;
    t.truck.tractorRoot.position.set(vx, vy, vz);
    t.truck.tractorRoot.rotation.set(0, anc.yaw, 0);
    t.setCamOverride(anc.x - fx * 25.0 - rx * 1.0, anc.y + 6.4, anc.z - fz * 25.0 - rz * 1.0, anc.x - rx * 3.8, anc.y + 2.8, anc.z - rz * 3.8, 0.92);
  })()`);
  await shot("v20-guanshan-granary-t1-van-medium.jpg", 1100);

  // -------------------------------------------------------------------------
  // STILL 6: v20-hualien-qilou-shophouse-t2a-street-medium.jpg (6 painted 騎樓 signs + T2A box truck!)
  // -------------------------------------------------------------------------
  await ev(`(() => {
    const t = window.__tts; const c = t.courier;
    c.m10.hideAllZones();
    c.setFleetTier('TIER_2A_BOX_3T5');
    c.m4.setPerspective('chase_3p');
    t.setTimeOfDay(10.2);
    c.m4.setClockAndWeather(612, 'clear', false);
    const row = c.m10.stageQilouRow('e_conn_north_hualien', 0.33);
    if (row) {
      const fx = Math.sin(row.yaw), fz = Math.cos(row.yaw), rx = Math.cos(row.yaw), rz = -Math.sin(row.yaw);
      const vx = row.x - rx * 4.5 - fx * 6.0, vz = row.z - rz * 4.5 - fz * 6.0, vy = row.y + 0.08;
      t.truck.physics.setPose(vx, vz, row.yaw, () => vy, true);
      t.truck.x = vx; t.truck.y = vy; t.truck.z = vz; t.truck.yaw = row.yaw;
      t.truck.tractorRoot.position.set(vx, vy, vz);
      t.truck.tractorRoot.rotation.set(0, row.yaw, 0);
      t.setCamOverride(row.x - rx * 14.5 - fx * 16.5, row.y + 4.4, row.z - rz * 14.5 - fz * 16.5, row.x + rx * 2.5 + fx * 3.0, row.y + 5.6, row.z + rz * 2.5 + fz * 3.0, 0.92);
    }
  })()`);
  await shot("v20-hualien-qilou-shophouse-t2a-street-medium.jpg", 1200);

  // -------------------------------------------------------------------------
  // STILL 7: v20-fleet-lineup-pbr-turntable-medium.jpg (all 4 sculpted classes T0/T1/T2A/T2B @ 35°!)
  // -------------------------------------------------------------------------
  await ev(`(async () => {
    const t = window.__tts; const c = t.courier;
    c.m10.releaseQilouRow();
    c.m10.hideAllZones();
    t.setTimeOfDay(11.0);
    c.m4.setClockAndWeather(660, 'clear', false);
    const e = t.world.graph.getEdge('e_ta9_chishang_guanshan');
    const s = t.world.graph.sampleEdgeAtS(e, e.length * 0.50);
    const lx = s.x + s.rx * 28.0, lz = s.z + s.rz * 28.0, ly = s.y + 2.5;
    // Hide hero truck off-screen while showing the 4-class turntable lineup!
    t.truck.tractorRoot.position.set(lx, ly - 50, lz);
    const anc = await c.wp3.stageLineup(lx, ly, lz, s.yaw);
    await c.wp3.waitAll(25000);
    const fx = Math.sin(anc.yaw), fz = Math.cos(anc.yaw), rx = Math.cos(anc.yaw), rz = -Math.sin(anc.yaw);
    // Slightly wider 3/4 front turntable camera framing ALL 4 liveried vehicles with clean left/right breathing room!
    t.setCamOverride(anc.x + fx * 13.0 + rx * 4.0, anc.y + 2.7, anc.z + fz * 13.0 + rz * 4.0, anc.x - rx * 0.25, anc.y + 1.15, anc.z - rz * 0.25, 0.88);
  })()`);
  await shot("v20-fleet-lineup-pbr-turntable-medium.jpg", 1200);

  // -------------------------------------------------------------------------
  // STILL 8: v20-taroko-cliff-foliage-road-wide.jpg (cliff normal + multi-layer banyan/palm/bamboo + rounded traffic!)
  // -------------------------------------------------------------------------
  await ev(`(async () => {
    const t = window.__tts; const c = t.courier;
    c.wp3.hideLineup();
    c.setFleetTier('TIER_1_COMPACT_VAN');
    t.setTimeOfDay(10.8);
    c.m4.setClockAndWeather(648, 'clear', false);
    t.teleportToEdge('e_ta30_east_descent', 0.22, 1);
    const fx = Math.sin(t.truck.yaw), fz = Math.cos(t.truck.yaw), rx = Math.cos(t.truck.yaw), rz = -Math.sin(t.truck.yaw);
    await c.wp3.stageFoliage(t.truck.x, t.truck.y, t.truck.z, t.truck.yaw);
    await c.wp3.stageTrafficOnEdge('e_ta30_east_descent', 0.22);
    await c.wp3.waitAll(25000);
    t.setCamOverride(t.truck.x - fx * 14.5 - rx * 1.4, t.truck.y + 4.8, t.truck.z - fz * 14.5 - rz * 1.4, t.truck.x + fx * 22.0, t.truck.y + 3.0, t.truck.z + fz * 22.0, 0.94);
  })()`);
  const trafficAud = await ev(`window.__tts.courier.wp3.audit().trafficSamples || []`);
  const trafficAligned = trafficAud.length > 0 && trafficAud.every((s) => {
    const dy = Math.abs(Math.atan2(Math.sin(s.yaw - s.roadYaw), Math.cos(s.yaw - s.roadYaw)));
    const alignOk = dy <= 0.18 || Math.abs(dy - Math.PI) <= 0.18;
    return Math.abs(s.latOffset) <= 2.6 && alignOk;
  });
  check("G4 Zero off-road AI traffic vehicles (lane-aligned)", trafficAligned, `n=${trafficAud.length}`);
  await shot("v20-taroko-cliff-foliage-road-wide.jpg", 1200);

  // -------------------------------------------------------------------------
  // STILL 4: v20-ta30-1p-cockpit-typhoon-rain-macro.jpg (sculpted cockpit_lhd_v2.glb + wet rain windshield + RTT <= 8!)
  // -------------------------------------------------------------------------
  await ev(`(async () => {
    const t = window.__tts; const c = t.courier;
    c.wp3.hideFoliage();
    c.wp3.hideTraffic();
    c.setFleetTier('TIER_1_COMPACT_VAN');
    c.m4.setPerspective('cockpit_1p');
    c.m4.setWiperMode('high');
    c.m4.forceWiperMidSweep('high', 0.85);
    t.setWeatherState('rain', true);
    t.setWetness(0.75);
    t.setTimeOfDay(11.2);
    c.m4.setClockAndWeather(672, 'monsoon_rain', false);
    t.teleportToEdge('e_ta30_east_descent', 0.055, 1);
    t.debugSetSim({ speedKmh: 50, handbrake: false, fatigue: 0, dmg: 0 });
    t.truck.physics.lightsOn = true; t.truck.updateLightsAndSignals(0);
    t.clearCamOverride();
    await c.wp3.waitAll(25000);
    c.m4.forceWiperMidSweep('high', 0.88);
  })()`);
  await shot("v20-ta30-1p-cockpit-typhoon-rain-macro.jpg", 1200);
  const cp = await ev(`window.__tts.courier.m4.cockpitAudits()`);
  check("G1 RTT mirror draws <= 8 on 1P cockpit", cp.cockpitMirrorRttActiveDraws >= 0 && cp.cockpitMirrorRttActiveDraws <= 8, `rtt=${cp.cockpitMirrorRttActiveDraws}`);
  // WP20.5b: Assert left 1P RTT mirror renders live non-black rear highway pixels (not crushed black void!)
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
    return {
      ok: true,
      w, h,
      darkPct: +(100 * dark / tot).toFixed(1),
      brightPct: +(100 * bright / tot).toFixed(1),
      renderListCount: rtt.renderList ? rtt.renderList.length : 0,
    };
  })()`);
  check("G4 Still 4 RTT mirror non-black live rear view", Boolean(mirrorPixels.ok && mirrorPixels.darkPct < 25 && mirrorPixels.brightPct > 35), JSON.stringify(mirrorPixels));

  // WP20.4 programmatic assertions: exterior vehicle hidden in 1P + gauge cluster clear margins!
  const cpVis = await ev(`(() => {
    const scene = window.__tts.scene;
    const extVisible = scene.meshes.filter((m) =>
      m.isEnabled(true) && m.isVisible &&
      (m.name.startsWith('wp3_hero_') || m.name === 'compactVan_cargoCartons' || m.name === 'compactVan_trolley')
    ).map((m) => m.name);
    const cam = scene.activeCamera;
    const eng = scene.getEngine();
    const W = eng.getRenderWidth(), H = eng.getRenderHeight();
    const cab = scene.getTransformNodeByName('m4_cab1pRoot');
    let gaugeProj = null;
    if (cab && cam) {
      cab.computeWorldMatrix(true);
      const wm = cab.getWorldMatrix();
      const tm = scene.getTransformMatrix();
      const vp = { x: 0, y: 0, width: W, height: H };
      const proj = (lx, ly, lz) => {
        const w = wm.m;
        const wx = lx*w[0] + ly*w[4] + lz*w[8] + w[12];
        const wy = lx*w[1] + ly*w[5] + lz*w[9] + w[13];
        const wz = lx*w[2] + ly*w[6] + lz*w[10] + w[14];
        const cw = wx*tm.m[3] + wy*tm.m[7] + wz*tm.m[11] + tm.m[15];
        const cx = (wx*tm.m[0] + wy*tm.m[4] + wz*tm.m[8] + tm.m[12]) / cw;
        const cy = (wx*tm.m[1] + wy*tm.m[5] + wz*tm.m[9] + tm.m[13]) / cw;
        return { x: (cx * 0.5 + 0.5) * W, y: (0.5 - cy * 0.5) * H };
      };
      const cTop = proj(0, -0.008, 0.468);
      const cBot = proj(0, -0.182, 0.468);
      const rimTop = proj(0, -0.365 + 0.193 * Math.cos(0.28), 0.355 + 0.193 * Math.sin(0.28));
      const binnacleLip = proj(0, 0.0, 0.44);
      gaugeProj = {
        W, H,
        binnacleLipY: Math.round(binnacleLip.y),
        clusterTopY: Math.round(cTop.y),
        clusterBottomY: Math.round(cBot.y),
        wheelTopY: Math.round(rimTop.y),
        gapAboveClusterPx: Math.round(cTop.y - binnacleLip.y),
        gapBelowClusterPx: Math.round(rimTop.y - cBot.y),
      };
    }
    return { extVisible, gaugeProj };
  })()`);
  check("G4 1P exterior vehicle meshes hidden in cockpit_1p", cpVis.extVisible.length === 0, cpVis.extVisible.slice(0, 4).join(","));
  check(
    "G4 1P gauge cluster unoccluded inside frame",
    Boolean(cpVis.gaugeProj && cpVis.gaugeProj.clusterTopY > 0 && cpVis.gaugeProj.wheelTopY > cpVis.gaugeProj.clusterBottomY),
    JSON.stringify(cpVis.gaugeProj),
  );

  // -------------------------------------------------------------------------
  // Audit ALL 19 GLBs loaded live + 0 unbound placeholders + 4 Courier_* AnimationGroups!
  // -------------------------------------------------------------------------
  const glbAud = await ev(`window.__tts.glbV2Audit()`);
  const wp3Aud = await ev(`window.__tts.courier.wp3.audit()`);
  console.log("INFO wp3Aud:", JSON.stringify(wp3Aud));
  console.log("INFO glbV2Audit:", JSON.stringify({
    loadedAssetCount: glbAud.loadedAssetCount,
    liveInstanceCount: glbAud.liveInstanceCount,
    reboundPrimitiveCount: glbAud.reboundPrimitiveCount,
    disposedPlaceholderCount: glbAud.disposedPlaceholderCount,
    unboundPlaceholderNames: glbAud.unboundPlaceholderNames,
    glbMaterialCount: glbAud.glbMaterialNames.length,
    decoderUrls: glbAud.decoderUrls,
  }));
  for (const g of ALL_REQUIRED_GLBS) {
    const inst = glbAud.instances.find((i) => i.path.includes(g));
    check(
      `G2 ${g} loaded live`,
      Boolean(inst && inst.meshCount > 0 && inst.receiveShadowCount > 0),
      inst ? `${inst.meshCount}m/${inst.vertexCount}v/${inst.instanceCount}inst anims=${inst.animationGroupCount}` : "MISSING",
    );
  }
  const courierInst = glbAud.instances.find((i) => i.path.includes("courier_avatar.glb"));
  check(
    "G3 courier_avatar.glb has >= 4 named AnimationGroups",
    Boolean(courierInst && courierInst.animationGroupCount >= 4),
    courierInst ? courierInst.animationGroupNames.join(",") : "MISSING",
  );
  check("G3 cockpit_lhd_v2.glb mounted live in 1P", wp3Aud.cockpitGlbLoaded === true);
  check("G2 Shared PBR rebinding zero unbound placeholders", glbAud.unboundPlaceholderNames.length === 0, glbAud.unboundPlaceholderNames.join(","));
  check("G2 Local Meshopt decoder configured (0 CDN)", Boolean(glbAud.decoderUrls?.meshopt && !/cdn\.babylonjs\.com/i.test(glbAud.decoderUrls.meshopt)));

  const peakDraws = Math.max(...shotMetrics.map((m) => m.draws));
  const maxMats = Math.max(...shotMetrics.map((m) => m.mats));
  check("G1 Target peakDraws <= 380 (WP20.5b ceiling, hard < 450)", peakDraws <= 380, `peak=${peakDraws}d`);
  check("G1 Target maxMaterials <= 94 (WP20.5c-1 ceiling, hard <= 95)", maxMats <= 94, `max=${maxMats}m`);
  check("G1 Zero pageErrors / console errors", pageErrors.length === 0, pageErrors.slice(0, 3).join("; "));
  check("G1 Zero HTTP 404s", http404s.length === 0, http404s.slice(0, 3).join("; "));
  check("G1 Zero runtime CDN / external network fetches", externalRequests.length === 0, externalRequests.slice(0, 3).join("; "));

  writeFileSync("/tmp/v20-wp5b-metrics.json", JSON.stringify({
    version: PKG_JSON.version,
    protectedSha256MatchCount: hashMatch,
    pbrV2MB: Number((pbrV2Bytes / 1048576).toFixed(2)),
    modelsV2MB: Number((modelsV2Bytes / 1048576).toFixed(2)),
    decodersKB: Number((decodersBytes / 1024).toFixed(1)),
    newV2MB: Number((newV2Bytes / 1048576).toFixed(2)),
    glbAud,
    wp3Aud,
    rttDraws: cp.cockpitMirrorRttActiveDraws,
    cpVis,
    trafficAud,
    shotMetrics,
    peakDraws,
    maxMats,
    pageErrors,
    http404s,
    externalRequests,
    passed: results.length - failed,
    failed,
    total: results.length,
  }, null, 2));
  console.log(`\nSUMMARY: ${results.length - failed}/${results.length} passed, ${failed} failed`);
  console.log(`PEAK BUDGETS: peak=${peakDraws}d (target <=380, hard <450) / max=${maxMats}m (target <=94, cap <=95)`);
  process.exitCode = failed > 0 ? 1 : 0;
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGTERM"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
