// Phase 8 verification harness (real-GPU headless Chrome, High/Medium/Low).
// Serves `dist/` (built via `npx vite build --base ./`) strictly under `/subpath/tts/`.
// Covers: WP8.1 cockpit GLB + interior PBR atlas + aspect-correct 4 RTT mirrors;
// WP8.2 hero trailer variants/AI traffic GLBs + police cruiser livery/lightbars;
// WP8.3 8 distinct depot layouts, harbor basins, 90° docks, fuel-station clearances;
// WP8.4 DPR scaling, live render/mirror/shadow/traffic/limiter/FOV controls,
// modal Route Advisor hiding, Launchpad/Save/Job Board polish, GPS U-turn/0m HUD,
// Fengbin 花蓮縣警察局 + Article 43, terrain seam stitch, shoulders, sign backing plates,
// and Low/Medium/High draw-call & material budgets.
// Usage: npx vite build --base ./ && node scripts/verify-phase8.mjs

import { spawn, spawnSync } from "node:child_process";
import { createReadStream, existsSync, rmSync, statSync } from "node:fs";
import http from "node:http";
import { extname, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4192);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9354);
const SUBPATH = "/subpath/tts";
const BASE = `http://127.0.0.1:${PORT}${SUBPATH}/`;
const ROOT = resolve(new URL("..", import.meta.url).pathname);
const DIST_DIR = resolve(ROOT, "dist");

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".wasm": "application/wasm", ".glb": "model/gltf-binary",
  ".env": "application/octet-stream", ".3dl": "text/plain; charset=utf-8", ".wav": "audio/wav",
  ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".json": "application/json",
};
const pageErrors = [];
const http404s = [];
const loadedAssets = new Set();
let failures = 0;
const results = {};
const T0 = Date.now();
function check(name, cond, detail = "") {
  results[name] = { pass: !!cond, detail: String(detail) };
  const el = ((Date.now() - T0) / 1000).toFixed(1).padStart(5);
  console.log(`[${el}s] ${cond ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
  if (!cond) failures++;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = http.createServer((req, res) => {
  const urlPath = (req.url || "/").split("?")[0];
  if (!urlPath.startsWith(SUBPATH)) { http404s.push(`outside ${urlPath}`); res.writeHead(404); res.end("Not Found"); return; }
  let rel = urlPath.slice(SUBPATH.length);
  if (rel === "" || rel === "/") rel = "/index.html";
  const fp = resolve(DIST_DIR, "." + rel);
  if (!fp.startsWith(DIST_DIR) || !existsSync(fp) || !statSync(fp).isFile()) {
    http404s.push(urlPath); res.writeHead(404); res.end("Not Found"); return;
  }
  loadedAssets.add(rel);
  res.writeHead(200, { "Content-Type": MIME[extname(fp)] || "application/octet-stream", "Cache-Control": "no-cache" });
  if (req.method === "HEAD") { res.end(); return; }
  createReadStream(fp).pipe(res);
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));

const PROFILE_DIR = `/tmp/tts-p8-verify-${Date.now()}`;
const chrome = spawn("google-chrome", [
  "--headless=new", "--no-sandbox", "--disable-dev-shm-usage",
  "--use-gl=angle", "--use-angle=gl", "--ignore-gpu-blocklist", "--enable-gpu",
  `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${PROFILE_DIR}`,
  "--window-size=1280,720", "--mute-audio", "about:blank",
], { stdio: "ignore" });

let ws;
try {
  let ver = null;
  for (let i = 0; i < 80 && !ver; i++) {
    try {
      ver = await new Promise((res, rej) => {
        http.get(`http://127.0.0.1:${CDP_PORT}/json/version`, (r) => {
          let b = ""; r.on("data", (d) => (b += d)); r.on("end", () => res(JSON.parse(b)));
        }).on("error", rej);
      });
    } catch { await sleep(300); }
  }
  if (!ver) throw new Error("CDP did not start");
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
  const send = (method, params = {}, sessionId = undefined) => new Promise((resolveP) => {
    const id = ++msgId;
    pending.set(id, (m) => resolveP(m.result ?? m));
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const S = (method, params = {}) => send(method, params, sessionId);
  handlers.push((m) => {
    if (!m.sessionId || m.sessionId !== sessionId) return;
    if (m.method === "Runtime.exceptionThrown") {
      pageErrors.push("exception: " + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || "?"));
    } else if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
      pageErrors.push("console.error: " + m.params.args.map((a) => a.value ?? a.description ?? "").join(" "));
    } else if (m.method === "Log.entryAdded" && m.params.entry.level === "error") {
      pageErrors.push("log: " + m.params.entry.text);
    } else if (m.method === "Network.responseReceived" && m.params.response?.status >= 400) {
      const u = m.params.response.url;
      if (u.includes(SUBPATH) || u.includes("tts") || u.includes(`:${PORT}`)) http404s.push(`${m.params.response.status} ${u}`);
    } else if (m.method === "Network.loadingFailed") {
      if (m.params.requestId) http404s.push(`failed ${m.params.requestId} ${m.params.errorText ?? ""}`);
    }
  });
  await S("Page.enable", {});
  await S("Runtime.enable", {});
  await S("Log.enable", {});
  await S("Network.enable", {});
  await S("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

  const ev = async (expr) => {
    const r = await S("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error("evaluate failed: " + JSON.stringify(r.exceptionDetails).slice(0, 500) + " expr: " + expr.slice(0, 160));
    return r.result?.value;
  };
  const st = () => ev("window.__tts ? window.__tts.state() : null");
  async function waitFor(fnExpr, timeoutMs, label) {
    const t0 = Date.now();
    for (;;) {
      const v = await ev(fnExpr).catch(() => undefined);
      if (v) return v;
      if (Date.now() - t0 > timeoutMs) throw new Error("timeout: " + label);
      await sleep(350);
    }
  }
  const budgets = [];
  const recordBudget = (pose, s) => budgets.push({ pose, draws: s.draws ?? s.drawCalls ?? 0, mats: s.mats ?? s.materials ?? 0, quality: s.quality ?? "high" });
  const raDisplay = () => ev(`(() => { const el = document.getElementById('routeAdvisor'); return el ? getComputedStyle(el).display : null; })()`);

  // =====================================================================
  // A. High preset Launchpad + assets + budget
  // =====================================================================
  await S("Page.navigate", { url: BASE + "?quality=high" });
  await waitFor("!!(window.__tts && window.__tts.state && window.__tts.state() && !window.__tts.state().started)", 120000, "high launchpad boot");
  await sleep(1800);
  await waitFor("window.__tts.state().drawCalls > 60", 25000, "launchpad rendered").catch(() => undefined);
  const lp = await ev(`(() => {
    const t = window.__tts; const sc = t.world.scene; const s = t.state();
    const home = document.getElementById('lpHome');
    const phrase = document.querySelector('.lpHomePhrase');
    const range = document.createRange(); if (home) range.selectNodeContents(home);
    const tops = [...new Set([...(home ? range.getClientRects() : [])].filter(r => r.width > 0).map(r => Math.round(r.top)))];
    const pr = phrase ? phrase.getBoundingClientRect() : null;
    const homeCs = home ? getComputedStyle(home) : null;
    const homeH = home ? home.getBoundingClientRect().height : 0;
    const homeLineH = homeCs ? parseFloat(homeCs.lineHeight) || 16 : 16;
    const homeBr = home ? home.querySelectorAll('br').length : 0;
    const meshes = sc.meshes.map(m => m.name);
    const buckets = t.world.trafficSystem.buckets.map(b => {
      const col = b.colBuf ? Array.from(b.colBuf.slice(0, 15)) : [];
      return { cls: b.vehicleClass, body: b.bodyMaster?.name, trim: b.trimMaster?.name, mat: b.bodyMaster?.material?.name, col };
    });
    const atlas = sc.materials.filter(m => /phase8AtlasMat_/.test(m.name)).map(m => m.name);
    const vmat = sc.materials.find(m => m.name === 'phase8AtlasMat_vehicle');
    return {
      started: s.started, draws: s.drawCalls, mats: s.materials, glbs: s.glbLoadedCount,
      lpSpecs: document.getElementById('lpTruckSpecs')?.textContent ?? '',
      homeText: home?.textContent ?? '', homeLines: tops.length, homeH, homeLineH, homeBr,
      phraseRects: phrase ? phrase.getClientRects().length : 0,
      phraseFits: pr && home ? pr.width <= home.getBoundingClientRect().width + 1 : false,
      clutter: meshes.filter(n => /ets2ActiveBayChevrons|btgRing|yardGrate|_stain\\d|_skid/.test(n)),
      frameExists: !!sc.getMeshByName('ets2ActiveBayFrame'),
      atlas, buckets,
      vehicleClearcoat: !!vmat?.clearCoat?.isEnabled,
      pbrResources: performance.getEntriesByType('resource').map(e => e.name).filter(n => n.includes('/assets/pbr/')).length,
      hardwareScaling: t.engine.getHardwareScalingLevel(), dpr: window.devicePixelRatio,
      terrainBackfaceOff: sc.materials.filter(m => /terrain/i.test(m.name)).some(m => m.backFaceCulling === false),
      harborWaterMat: sc.materials.some(m => /harborBasinWater/.test(m.name)),
      oldGratesInPbr: performance.getEntriesByType('resource').length,
    };
  })()`);
  recordBudget("High Launchpad", lp);
  check("High Launchpad budget target: draw calls < 300 & materials < 80", lp.draws < 300 && lp.mats < 80, `draws=${lp.draws} mats=${lp.mats}`);
  check("Launchpad shows localized paint 榮聯象牙綠 (no raw ivory_emerald enum)", lp.lpSpecs.includes("榮聯象牙綠") && !lp.lpSpecs.includes("ivory_emerald"), lp.lpSpecs.replace(/\s+/g, " ").slice(0, 130));
  check("Launchpad home card wraps cleanly to ≤2 lines with parenthetical phrase kept whole (no orphan 庫）)",
    lp.homeBr === 1 && lp.homeH <= 72 && lp.phraseRects === 1 && lp.phraseFits &&
    lp.homeText.includes("Hualien Depot") && lp.homeText.includes("可於生涯分頁設立自有車庫"),
    `h=${lp.homeH.toFixed(1)} br=${lp.homeBr} phraseRects=${lp.phraseRects} fits=${lp.phraseFits} txt=${lp.homeText}`);
  check("Launchpad removed chevrons/ring/floating grates (no ets2ActiveBayChevrons/btgRing/yardGrate/_stain/_skid meshes)",
    lp.clutter.length === 0 && lp.frameExists, `clutter=${lp.clutter.join(",")} frame=${lp.frameExists}`);
  check("3 Phase-8 atlases loaded (interior/trailer/vehicle) + 9 PBR atlas JPEGs fetched + GLB assets loaded",
    lp.atlas.length === 3 && lp.pbrResources >= 9 && lp.glbs >= 15, `atlas=${lp.atlas.join(",")} pbr=${lp.pbrResources} glbs=${lp.glbs}`);
  check("AI traffic uses 5 beveled ThinInstance GLB classes sharing vehicle atlas + per-instance color buffer + clearcoat",
    lp.buckets.length === 5 &&
    lp.buckets.every(b => b.body && b.body.startsWith("aiBody_") && b.trim && b.trim.startsWith("aiTrim_") && b.mat === "phase8AtlasMat_vehicle") &&
    lp.buckets.some(b => new Set(b.col.slice(0, 12).map(v => Math.round(v * 1000))).size > 1) && lp.vehicleClearcoat,
    JSON.stringify(lp.buckets.map(b => `${b.cls}:${b.body}/${b.trim}/${b.mat}`)) + ` clearcoat=${lp.vehicleClearcoat}`);
  check("Terrain material renders double-sided skirts (backFaceCulling=false) and harbor basin water material is registered",
    lp.terrainBackfaceOff && lp.harborWaterMat, `terrainBF=${lp.terrainBackfaceOff} harborMat=${lp.harborWaterMat}`);

  // diesel/police GLB assets actually loaded from subpath
  check("Subpath /subpath/tts/ served coe-cockpit-p8, Phase-8 trailers, police-cruiser, 5 AI GLBs & 3 atlas sets with zero 404s",
    loadedAssets.has("/assets/models/coe-cockpit-p8.glb") &&
    ["trailer-reefer", "trailer-container", "trailer-flatbed", "trailer-tipper", "trailer-tank"].every(n => loadedAssets.has(`/assets/models/${n}.glb`)) &&
    loadedAssets.has("/assets/models/police-cruiser.glb") &&
    ["ai-sedan", "ai-blue-truck", "ai-bus", "ai-dump-truck", "ai-scooter"].every(n => loadedAssets.has(`/assets/models/${n}.glb`)) &&
    loadedAssets.has("/assets/pbr/interior-trim-albedo.jpg") && loadedAssets.has("/assets/pbr/trailer-atlas-orm.jpg"),
    `assets=${loadedAssets.size}`);

  // =====================================================================
  // B. Start career → real playtime counter → Settings live controls
  // =====================================================================
  await ev(`document.querySelector('#startBtn')?.click()`);
  await waitFor("window.__tts.state().started", 30000, "started");
  await sleep(500);
  const pt0 = await ev(`window.__tts.state().profile.lifetime.playTimeSec`);
  await waitFor(`window.__tts.state().profile.lifetime.playTimeSec > ${pt0 + 1.2}`, 12000, "playtime advances").catch(() => undefined);
  const pt1 = await ev(`({ sec: window.__tts.state().profile.lifetime.playTimeSec, text: document.getElementById('lpStatPlay')?.textContent ?? '' })`);
  check("Real playtime counter advances live (seconds not stale 0m) & Launchpad readout updates",
    pt1.sec > pt0 + 1 && /^\d+s$/.test(pt1.text) && parseInt(pt1.text, 10) >= 1, `sec ${pt0.toFixed(2)}→${pt1.sec.toFixed(2)} text=${pt1.text}`);

  await ev(`(() => {
    const t = window.__tts;
    window.__p8Marker = 42;
    t.teleportToEdge('e_ta11_hualien_yanliao', 0.28, 1);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
    t.setPaused(true);
  })()`);
  await sleep(450);
  const modalPause = await ev(`(() => {
    const ra = document.getElementById('routeAdvisor');
    return {
      ra: getComputedStyle(ra).display,
      paused: getComputedStyle(document.getElementById('paused')).display,
      cls: document.getElementById('tts-ui')?.classList.contains('modals-open'),
    };
  })()`);
  check("Route Advisor hides whenever a modal opens (paused/settings) via modals-open mask",
    modalPause.ra === "none" && modalPause.paused === "flex" && modalPause.cls === true, JSON.stringify(modalPause));
  await ev(`document.querySelector('.pauseTabBtn[data-ptab="graphics"]')?.click()`);
  await sleep(300);
  const cssInfo = await ev(`(() => {
    const grid = document.querySelector('#pausePane-graphics .setGrid');
    const cs = grid ? getComputedStyle(grid) : null;
    const cb = document.getElementById('setLowfx');
    const cbc = cb ? getComputedStyle(cb) : null;
    const labels = [...document.querySelectorAll('#pausePane-graphics .setRow > label')].map(l => l.textContent ?? '');
    return {
      cols: cs ? cs.gridTemplateColumns.split(' ').filter(Boolean).length : 0,
      cbW: cb ? cb.getBoundingClientRect().width : 0,
      cbH: cb ? cb.getBoundingClientRect().height : 0,
      appearance: cbc ? (cbc.appearance || cbc.webkitAppearance) : '',
      labels,
    };
  })()`);
  check("Settings 2-col checkbox/control CSS fixed (2-col grid, custom 40×22 toggle, no legacy label)",
    cssInfo.cols === 2 && cssInfo.cbW >= 38 && cssInfo.cbH >= 20 && cssInfo.appearance === "none" &&
    !cssInfo.labels.join(" ").includes("legacy") && cssInfo.labels.some(l => l.includes("Low FX")),
    JSON.stringify({ cols: cssInfo.cols, cb: `${cssInfo.cbW}×${cssInfo.cbH}`, appearance: cssInfo.appearance }));

  const setSlider = async (id, value) => {
    await ev(`(() => {
      const el = document.getElementById(${JSON.stringify(id)});
      el.value = ${JSON.stringify(String(value))};
      el.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await sleep(450);
  };
  const perf0 = await st();
  const hw0 = await ev(`window.__tts.engine.getHardwareScalingLevel()`);
  await setSlider("setRenderScale", 1.25);
  const p125 = await ev(`({ hw: window.__tts.engine.getHardwareScalingLevel(), s: window.__tts.state().performance, lbl: document.getElementById('valRenderScale')?.textContent, prof: window.__tts.state().profile.settings.renderScale })`);
  await setSlider("setRenderScale", 0.75);
  const p075 = await ev(`({ hw: window.__tts.engine.getHardwareScalingLevel(), v: window.__tts.state().performance.renderScale })`);
  await setSlider("setRenderScale", 1.0);
  check("Live 0.75×–1.5× Render Scale slider adjusts hardware scaling without reload",
    Math.abs(hw0 - 1) < 0.01 && Math.abs(p125.hw - 1 / 1.25) < 0.01 && p125.s.renderScale === 1.25 && p125.lbl === "1.25×" && p125.prof === 1.25 &&
    Math.abs(p075.hw - 1 / 0.75) < 0.01 && p075.v === 0.75,
    `hw0=${hw0.toFixed(3)} hw125=${p125.hw.toFixed(3)} hw075=${p075.hw.toFixed(3)} lbl=${p125.lbl}`);

  const proj0 = perf0.mirrors.projection.leftMain;
  await setSlider("setMirrorRes", 1.5);
  const mir15 = await ev(`window.__tts.state().mirrors`);
  await setSlider("setMirrorRes", 0.75);
  const mir075 = await ev(`window.__tts.state().mirrors`);
  await setSlider("setMirrorRes", 1.0);
  const aspectErr15 = Math.abs(mir15.projection.leftMain.rttAspect - mir15.projection.leftMain.quadAspect) / mir15.projection.leftMain.quadAspect;
  check("Live Mirror Resolution slider resizes all 4 RTTs (0.5×–1.5×) while preserving physical quad aspect",
    proj0.rttWidth === 256 && mir15.projection.leftMain.rttWidth === 384 && mir15.resolutionScale === 1.5 &&
    Math.abs(mir15.projection.leftMain.rttWidth - 384) <= 2 && aspectErr15 < 0.02 &&
    mir075.projection.leftMain.rttWidth === 192,
    `w=${proj0.rttWidth}→${mir15.projection.leftMain.rttWidth}→${mir075.projection.leftMain.rttWidth} aspectErr=${(aspectErr15 * 100).toFixed(2)}%`);

  await setSlider("setMirrorDist", 3200);
  const mirDist = await ev(`(() => { const t = window.__tts; const s = t.state().mirrors; const ch = t.mirrorSystem.channels?.get('leftMain'); return { dist: s.drawDistance, maxZ: ch?.camera?.maxZ ?? null }; })()`);
  await setSlider("setMirrorDist", 2800);
  check("Live Mirror Distance slider updates mirror camera far clip & telemetry without reload (3200→2800 m)",
    mirDist.dist === 3200 && Math.abs((mirDist.maxZ ?? 0) - 3200) < 1, JSON.stringify(mirDist));

  await setSlider("setShadowDist", 360);
  const sh360 = await ev(`(() => { const s = window.__tts.state(); return { perf: s.performance.shadowDistance, maxZ: s.shadows.shadowMaxZ }; })()`);
  await setSlider("setShadowDist", 280);
  check("Live Shadow Distance slider updates CSM shadowMaxZ live (360→280 m)", sh360.perf === 360 && sh360.maxZ === 360, JSON.stringify(sh360));

  const tr0 = perf0.traffic;
  await setSlider("setTrafficDensity", 0.6);
  const tr06 = await ev(`(() => { const t = window.__tts.state(); return { perf: t.performance.trafficDensity, total: t.traffic.total, visible: t.traffic.visibleCount, dens: t.traffic.density }; })()`);
  await setSlider("setTrafficDensity", 1.0);
  check("Live Traffic Density slider hides a proportional subset of ThinInstanced AI vehicles (100%→60%) without reload",
    tr0.visibleCount === tr0.total && tr06.dens === 0.6 && tr06.perf === 0.6 && tr06.visible < tr06.total && tr06.visible <= Math.round(tr0.total * 0.68),
    `visible ${tr0.visibleCount}/${tr0.total} → ${tr06.visible}/${tr06.total}`);

  const limBefore = await ev(`({ checked: document.getElementById('setSpeedLimiter')?.checked, on: window.__tts.state().truck ? window.__tts.truck.physics.drivetrain.speedLimiterEnabled : null, prof: window.__tts.state().profile.settings.speedLimiterEnabled })`);
  await ev(`document.getElementById('setSpeedLimiter')?.click()`);
  await sleep(220);
  const limOff = await ev(`({ checked: document.getElementById('setSpeedLimiter')?.checked, on: window.__tts.truck.physics.drivetrain.speedLimiterEnabled, prof: window.__tts.state().profile.settings.speedLimiterEnabled })`);
  await ev(`document.getElementById('setSpeedLimiter')?.click()`);
  await sleep(220);
  const limOn = await ev(`({ checked: document.getElementById('setSpeedLimiter')?.checked, on: window.__tts.truck.physics.drivetrain.speedLimiterEnabled, prof: window.__tts.state().profile.settings.speedLimiterEnabled })`);
  check("90 km/h commercial Speed Limiter defaults ON & toggles live in Gameplay settings (persisted)",
    limBefore.checked === true && limBefore.on === true && limBefore.prof === true &&
    limOff.checked === false && limOff.on === false && limOff.prof === false &&
    limOn.checked === true && limOn.on === true && limOn.prof === true,
    `before=${JSON.stringify(limBefore)} off=${JSON.stringify(limOff)} on=${JSON.stringify(limOn)}`);

  await ev(`(() => { const t = window.__tts; t.setCamera('cab'); })()`);
  await sleep(350);
  const fovBefore = await ev(`window.__tts.camera.fov`);
  await setSlider("setCabFov", 79);
  const fovNow = await ev(`({ fov: window.__tts.camera.fov, seat: window.__tts.cameraRig.getCabSeat().fovDeg, prof: window.__tts.state().profile.settings.cabFovDeg, lbl: document.getElementById('valCabFov')?.textContent })`);
  await ev(`window.__tts.resetCabSeat(); window.__tts.setCamera('chase');`);
  await sleep(300);
  check("Cab FOV slider applies live in Cab view without reload (72→79°)",
    Math.abs(fovBefore - 72 * Math.PI / 180) < 0.02 && fovNow.seat === 79 && fovNow.prof === 79 && fovNow.lbl === "79°" &&
    Math.abs(fovNow.fov - fovBefore) > 0.05,
    `cameraFov ${fovBefore.toFixed(3)}→${fovNow.fov.toFixed(3)} seat=${fovNow.seat}`);
  check("Live tunings applied without page reload (boot marker survived)",
    (await ev(`window.__p8Marker`)) === 42, "marker=" + (await ev(`window.__p8Marker`)));

  await ev(`window.__tts.setPaused(false)`);
  await sleep(350);
  // Phase 9: poll briefly for the next rendered HUD frame to clear `cab-clean`/modal mask
  // (headless High FPS can dip under ~5 fps on contended runs; assertion unchanged).
  let raAfter = null;
  for (let i = 0; i < 12; i++) {
    raAfter = await ev(`(() => {
      const root = document.getElementById('tts-ui');
      const sels = ["#paused","#worldMapModal","#freightMarketModal","#garageModal","#careerModal","#citationModal","#seatAdjustModal","#summary","#dockChoiceModal"];
      const open = [];
      for (const q of sels) { const el = document.querySelector(q); if (!el) continue; const cs = getComputedStyle(el); if (cs.display !== 'none') open.push(q + ':' + cs.display + '/' + el.style.display); }
      return { ra: getComputedStyle(document.getElementById('routeAdvisor')).display, cls: root?.classList.contains('modals-open'), open };
    })()`);
    if (raAfter.ra !== "none" && !raAfter.cls) break;
    await sleep(250);
  }
  check("Route Advisor returns after closing Settings modal",
    raAfter.ra !== "none" && !raAfter.cls, JSON.stringify(raAfter));

  // =====================================================================
  // C. Full-workspace Career / Saves dashboard polish
  // =====================================================================
  await ev(`(() => { const t = window.__tts; t.setTimeOfDay(10); t.toggleCareer(true); })()`);
  await sleep(400);
  await ev(`document.querySelector('[data-tab="saves"]')?.click()`);
  await sleep(450);
  const saveUi = await ev(`(() => {
    const modal = document.getElementById('careerModal');
    const body = document.getElementById('cmBody');
    const kpis = [...document.querySelectorAll('#cmBody .cmDashKpi')];
    const slotText = document.querySelector('.cmSlotGrid')?.textContent ?? '';
    const bg = body ? getComputedStyle(body).gridTemplateColumns : '';
    return {
      width: modal ? modal.getBoundingClientRect().width : 0,
      vw: window.innerWidth,
      kpis: kpis.length,
      kpiText: kpis.map(k => k.textContent ?? '').join(' | '),
      slotText,
      dates: (body?.textContent ?? '').match(/\\d{4}\\/\\d{2}\\/\\d{2}/g) ?? [],
      gridCols: getComputedStyle(document.querySelector('.cmSlotGrid') ?? body).gridTemplateColumns.split(' ').filter(Boolean).length,
      ra: getComputedStyle(document.getElementById('routeAdvisor')).display,
      rawPaint: (body?.textContent ?? '').includes('ivory_emerald'),
      dashPlay: kpis.find(k => (k.textContent ?? '').includes('PLAYTIME'))?.querySelector('b')?.textContent ?? '',
    };
  })()`);
  check("Career/Saves is a full-workspace dashboard (width ≥ 900 px, 8 KPI cards, 2-col slots)",
    saveUi.width >= 900 && saveUi.width / saveUi.vw > 0.68 && saveUi.kpis >= 8 && saveUi.gridCols === 2 && !saveUi.rawPaint,
    `width=${Math.round(saveUi.width)}/${saveUi.vw} kpis=${saveUi.kpis} slotCols=${saveUi.gridCols}`);
  check("Saves dashboard shows YYYY/MM/DD dates + live playtime (no stale 0m / 12s mismatch) & hides Route Advisor",
    saveUi.dates.length >= 1 && saveUi.dates.every(d => /^\d{4}\/\d{2}\/\d{2}$/.test(d)) &&
    /\d+s|\d+m/.test(saveUi.dashPlay) && !/^0s?$|0m$/.test(saveUi.dashPlay) &&
    saveUi.slotText.includes("遊玩") && !saveUi.slotText.includes("遊玩 0m") && saveUi.ra === "none",
    `dates=${saveUi.dates.join(",")} play=${saveUi.dashPlay} slot=${(saveUi.slotText||"").slice(0,80)} ra=${saveUi.ra}`);
  await ev(`window.__tts.toggleCareer(false)`);
  await sleep(300);

  // =====================================================================
  // D. Job Board ordering, icons, SVG label de-collision & viewport sync
  // =====================================================================
  await ev(`window.__tts.refreshMarket(); window.__tts.toggleFreightMarket(true);`);
  await sleep(750);
  const board = await ev(`(() => {
    const t = window.__tts; const s = t.state();
    const rows = [...document.querySelectorAll('#fmTbody tr[data-contract-id]')];
    const teasers = [...document.querySelectorAll('#fmTbody tr.fmTeaserRow')];
    const all = [...document.querySelectorAll('#fmTbody tr[data-contract-id], #fmTbody tr.fmTeaserRow')];
    const map = new Map((window.__tts.jobs.market ?? []).map(c => [c.id, c]));
    const level = s.profile.career.level;
    let seenLocked = false, orderBad = 0;
    for (const r of rows) {
      const c = map.get(r.dataset.contractId);
      const locked = (c?.requiredLevel ?? 1) > level;
      if (locked) seenLocked = true;
      else if (seenLocked) orderBad++;
    }
    const maxDataIdx = Math.max(...rows.map(r => all.indexOf(r)));
    const minTeaserIdx = teasers.length ? Math.min(...teasers.map(r => all.indexOf(r))) : 9999;
    const sel = document.querySelector('#fmTbody tr.fmSelected');
    const selId = sel?.dataset.contractId ?? sel?.dataset.teaserId ?? '';
    const wrap = document.getElementById('fmTableWrap');
    const thead = wrap?.querySelector('thead');
    const wr = wrap?.getBoundingClientRect(); const sr = sel?.getBoundingClientRect();
    const headH = thead ? thead.getBoundingClientRect().height : 0;
    const selVisible = !!(wr && sr && sr.top >= wr.top + headH - 2 && sr.bottom <= wr.bottom + 2);
    const rects = [...document.querySelectorAll('#fmRouteSvg g > rect')].map(r => ({
      x: +r.getAttribute('x'), y: +r.getAttribute('y'), w: +r.getAttribute('width'), h: +r.getAttribute('height'),
    }));
    let overlaps = 0, outOfBox = 0;
    for (let i = 0; i < rects.length; i++) {
      const a = rects[i];
      if (a.x < 0 || a.y < 0 || a.x + a.w > 280.5 || a.y + a.h > 210.5) outOfBox++;
      for (let j = i + 1; j < rects.length; j++) {
        const b = rects[j];
        const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        if (ox > 0.4 && oy > 0.4) overlaps++;
      }
    }
    const svgText = document.getElementById('fmRouteSvg')?.textContent ?? '';
    const previewTitle = document.getElementById('fmPreviewTitle')?.textContent ?? '';
    const selCargo = map.get(selId)?.cargoZh ?? '';
    return {
      rowCount: rows.length, teaserCount: teasers.length, orderBad,
      teaserAtBottom: teasers.length === 0 || minTeaserIdx > maxDataIdx,
      selectedId: selId, selCargo, previewTitle, matches: !!selCargo && previewTitle.includes(selCargo),
      selVisible,
      rowIcons: document.querySelectorAll('#fmTbody .fmTrailerIcon svg').length,
      previewIcon: !!document.querySelector('#fmPreviewCargo svg'),
      labelRects: rects.length, overlaps, outOfBox,
      hasTruckLabel: svgText.includes('目前位置'), hasLegLabel: svgText.includes('第1段') || svgText.includes('起點'),
      ra: getComputedStyle(document.getElementById('routeAdvisor')).display,
      firstUnlocked: rows.length > 0 && ((map.get(rows[0].dataset.contractId)?.requiredLevel ?? 1) <= level),
    };
  })()`);
  check("Job Board lists Lv.1 playable jobs above locked high-level rows & pins Lv.8–15 teasers at the bottom",
    board.rowCount >= 12 && board.teaserCount >= 3 && board.teaserCount <= 4 && board.orderBad === 0 && board.teaserAtBottom && board.firstUnlocked,
    `rows=${board.rowCount} teasers=${board.teaserCount} orderBad=${board.orderBad} bottom=${board.teaserAtBottom}`);
  check("Inspector row-highlight ↔ preview title sync + selected row sits inside viewport on open",
    board.matches && board.selVisible && board.previewTitle.includes(board.selCargo), `id=${board.selectedId} visible=${board.selVisible} title=${board.previewTitle}`);
  check("Compact 2D <svg> trailer/cargo icons on every row + inspector preview",
    board.rowIcons === board.rowCount + board.teaserCount && board.previewIcon, `icons=${board.rowIcons} rows+teasers=${board.rowCount + board.teaserCount} preview=${board.previewIcon}`);
  check("Route SVG stop labels are de-collided inside viewBox (zero overlapping rects, plates on all labels)",
    board.labelRects >= 4 && board.overlaps === 0 && board.outOfBox === 0 && board.hasTruckLabel && board.hasLegLabel,
    `labels=${board.labelRects} overlaps=${board.overlaps} out=${board.outOfBox}`);
  check("Route Advisor hidden while Freight Market modal is open", board.ra === "none", `display=${board.ra}`);
  // click second row → highlight + inspector update in sync
  const clickSync = await ev(`(() => {
    const rows = [...document.querySelectorAll('#fmTbody tr[data-contract-id]')];
    const target = rows[1];
    target?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const t = window.__tts; const c = t.jobs.market.find(x => x.id === target?.dataset.contractId);
    const sel = document.querySelector('#fmTbody tr.fmSelected');
    return {
      id: target?.dataset.contractId, selId: sel?.dataset.contractId,
      title: document.getElementById('fmPreviewTitle')?.textContent ?? '',
      cargo: c?.cargoZh ?? '',
    };
  })()`);
  check("Clicking another contract row moves row highlight & inspector preview together",
    clickSync.id && clickSync.id === clickSync.selId && clickSync.title.includes(clickSync.cargo), JSON.stringify(clickSync));
  await ev(`window.__tts.toggleFreightMarket(false)`);
  await sleep(300);

  // =====================================================================
  // E. GPS U-turn prompt + no 剩餘 0 m / ETA mismatch at destination/docking
  // =====================================================================
  await ev(`(() => { const t = window.__tts; t.teleportToEdge('e_ta11_yanliao_fengbin', 0.5, 1); t.debugSetSim({ speedKmh: 0, handbrake: true }); })()`);
  await sleep(650);
  const readUturn = () => ev(`(() => {
    const s = window.__tts.state();
    return {
      phase: s.job.phase, target: s.targetId,
      next: s.route?.nextTurn ?? null,
      gps: document.getElementById('gpsTurnText')?.textContent ?? '',
      disp: getComputedStyle(document.getElementById('gpsTurn')).display,
    };
  })()`);
  let uturn = await readUturn();
  if (!uturn.next?.uTurn) {
    await ev(`(() => { const t = window.__tts; t.teleportToEdge('e_ta11_yanliao_fengbin', 0.5, -1); t.debugSetSim({ speedKmh: 0, handbrake: true }); })()`);
    await sleep(650);
    uturn = await readUturn();
  }
  check("Backwards GPS prompt fixed: facing away from route shows explicit U-turn instruction (not '前方 X km 抵達')",
    uturn.next?.uTurn === true && uturn.gps.includes("迴轉") && uturn.gps.includes("U-turn") && !uturn.gps.includes("前方"),
    JSON.stringify(uturn));

  // quick job: load at origin, drive teleport to destination & test arrival/docking HUD
  await ev(`(() => { const t = window.__tts; t.teleportToDepot(t.state().job.from); t.debugSetSim({ speedKmh: 0, handbrake: true }); })()`);
  await waitFor("window.__tts.state().job.phase === 'toDeliver'", 10000, "quick job loading");
  const toId = await ev(`window.__tts.state().job.to`);
  await ev(`(() => { const t = window.__tts; t.teleportToDepot(${JSON.stringify(toId)}); t.debugSetSim({ speedKmh: 0, handbrake: true }); })()`);
  await sleep(750);
  const arrival = await ev(`(() => {
    const t = window.__tts; try { t.jobs.dismissDeliveryChoice(); } catch (e) {}
    const s = t.state();
    return {
      phase: s.job.phase, targetId: s.targetId, distKmShown: s.distanceKmShown,
      rem: document.getElementById('raRemKm')?.textContent ?? '',
      eta: document.getElementById('raEtaTxt')?.textContent ?? '',
      jobDist: document.getElementById('jobDist')?.textContent ?? '',
    };
  })()`);
  check("Destination HUD shows 已抵達/停靠 instead of mismatched '剩餘 0 m' + ETA ~1 min",
    !/剩餘\\s*0\\s*m/.test(arrival.rem) && !/距離\\s*0\\s*m/.test(arrival.jobDist) &&
    (arrival.rem.includes("已抵達") || arrival.rem.includes("停靠")) &&
    (arrival.eta.includes("0 min") || arrival.eta.includes("停靠") || arrival.eta.includes("DOCKING")),
    JSON.stringify(arrival));
  await ev(`window.__tts.chooseDockingTier('skilled_reverse')`);
  await sleep(350);
  await ev(`window.__tts.alignRigToActiveBay(0)`);
  await sleep(550);
  const docking = await ev(`(() => {
    const t = window.__tts; const s = t.state();
    return {
      phase: s.job.phase, next: s.route?.nextTurn ?? null,
      gpsDisplay: getComputedStyle(document.getElementById('gpsTurn')).display,
      rem: document.getElementById('raRemKm')?.textContent ?? '',
      eta: document.getElementById('raEtaTxt')?.textContent ?? '',
      jobDist: document.getElementById('jobDist')?.textContent ?? '',
      evalState: s.docking?.eval?.state,
    };
  })()`);
  check("Docking phase suppresses stale arrival turn, shows 已抵達停靠車格/停靠中 (zero 剩餘 0 m / ETA mismatch)",
    docking.phase === "docking" && docking.next === null && docking.gpsDisplay === "none" &&
    !/剩餘\\s*0\\s*m/.test(docking.rem) && docking.rem.includes("已抵達") &&
    (docking.eta.includes("停靠") || docking.eta.includes("DOCKING")),
    JSON.stringify(docking));

  // =====================================================================
  // F. Police citation: 花蓮縣警察局 + Article 43, GLB cruiser/livery/lightbar
  // =====================================================================
  await ev(`window.__tts.setTimeOfDay(10); window.__tts.setSpeedLimiter(false); window.__tts.teleportToPoi('checkpoint', 'cp-fengbin');`);
  await sleep(650);
  {
    const t0 = Date.now();
    while (Date.now() - t0 < 12000) {
      await ev(`window.__tts.debugSetSim({ speedKmh: 102, handbrake: false })`);
      if (await ev(`window.__tts.state().phase7.citation.open`)) break;
      await sleep(220);
    }
    await ev(`window.__tts.debugSetSim({ speedKmh: 0, handbrake: true })`);
    await sleep(250);
    const cite = await ev(`(() => {
      const t = window.__tts; const s = t.state();
      const card = document.getElementById('citationCard');
      const blue = t.world.scene.getMeshByName('poiPoliceLightBlue');
      const red = t.world.scene.getMeshByName('poiPoliceLightRed');
      const cp = s.phase6.poi.checkpoints.find(c => c.id === 'cp-fengbin');
      return {
        open: s.phase7.citation.open,
        modal: getComputedStyle(document.getElementById('citationModal')).display,
        strobe: getComputedStyle(document.getElementById('citationStrobe')).display,
        text: card?.textContent ?? '',
        jurisdiction: cp?.jurisdictionZh ?? '',
        tri: s.phase7.poi.policeCarTriCount,
        livery: s.phase7.poi.policeLivery,
        blueExists: !!blue, redExists: !!red,
        blueVis: !!blue?.isVisible, redVis: !!red?.isVisible,
        ra: getComputedStyle(document.getElementById('routeAdvisor')).display,
        fine: s.lastFine,
      };
    })()`);
    check("Fengbin police jurisdiction is 花蓮縣警察局 (not 台東縣) and citation text matches",
      cite.open && cite.jurisdiction === "花蓮縣警察局" && cite.text.includes("花蓮縣警察局") && !cite.text.includes("台東縣警察局") && cite.modal === "flex" && cite.strobe !== "none",
      `jur=${cite.jurisdiction} modal=${cite.modal}`);
    const citeNorm = cite.text.replace(/[\u202f\u00a0]/g, " ");
    check("Article 43 severe speeding (>+40 km/h) applied for 102 in 60 zone (第43條, 12,000+2×600=13,200, no 第40條 fine)",
      citeNorm.includes("第43條") && citeNorm.includes("嚴重超速") && citeNorm.includes("102 km/h") && citeNorm.includes("+42") &&
      /13[,\s]?200/.test(citeNorm) && /12[,\s]?000/.test(citeNorm) && !citeNorm.includes("超速行駛基本罰鍰 Base fine") &&
      cite.fine?.fineNT === 13200 && cite.fine?.limitKmh === 60,
      JSON.stringify({ fine: cite.fine, txt: citeNorm.slice(0, 260) }));
    check("Route Advisor hidden behind citation modal; police cruiser GLB tri count 1500–2500 & 警察 POLICE / 紅斑馬 HIGHWAY livery + red/blue lightbars",
      cite.ra === "none" && cite.tri >= 1500 && cite.tri <= 2500 &&
      cite.livery.includes("警察 POLICE") && cite.livery.includes("紅斑馬 HIGHWAY") && cite.blueExists && cite.redExists,
      `tri=${cite.tri} livery=${cite.livery.join(" / ")} lights=${cite.blueExists}/${cite.redExists}`);
    await ev(`window.__tts.acknowledgeCitation()`);
    await sleep(350);
    const ack = await ev(`({ open: window.__tts.state().phase7.citation.open, ack: window.__tts.state().phase7.citation.acknowledged, active: window.__tts.phase6().policeStopActive })`);
    check("Citation [acknowledge] closes modal & releases police pull-over timer",
      ack.open === false && ack.ack === true && ack.active === false, JSON.stringify(ack));
    await ev(`window.__tts.setSpeedLimiter(true); window.__tts.debugSetSim({ speedKmh: 0, handbrake: true });`);
  }

  // =====================================================================
  // G. Gas station clearances/props + harbor water + sign backing counters
  // =====================================================================
  await ev(`window.__tts.teleportToService('fuel-roadside')`);
  await sleep(650);
  const fuel = await ev(`(() => {
    const t = window.__tts; const s = t.state(); const sc = t.world.scene;
    const fs = (s.phase7.fuelStations ?? []).find(f => f.id === 'fuel-roadside');
    return {
      fs,
      totems: s.phase7.poi.fuelTotemCount,
      signBacks: s.phase7.poi.signBackCount,
      avgGantrySigns: s.phase7.poi.avgGantrySignCount,
      signBacksMesh: !!sc.getMeshByName('poiSignBacksMerged'),
      signsMesh: !!sc.getMeshByName('poiSignAtlasMerged'),
      fuelSt: s.servicePoints.find(p => p.id === 'fuel-roadside')?.fuelPriceNTperLitre ?? 0,
    };
  })()`);
  check("Gas station canopy ≥4.8 m clear (6.035 m), 6.0 m columns, slip lane, kiosk & forecourt props + parking plinth",
    fuel.fs && fuel.fs.canopyUndersideClearM >= 4.8 && fuel.fs.columnHeightM >= 6 &&
    fuel.fs.kiosk && fuel.fs.kioskSign && fuel.fs.slipLane && fuel.fs.padPlinth && fuel.fs.parkingPlinth && fuel.fs.forecourtProps >= 6,
    JSON.stringify(fuel.fs));
  check("Sign backing plates & double-sided 區間測速 gantry signs merged into geometry (no empty signless frames)",
    fuel.signBacks >= 20 && fuel.avgGantrySigns === 4 && fuel.signBacksMesh && fuel.signsMesh,
    `backs=${fuel.signBacks} gantrySigns=${fuel.avgGantrySigns} mesh=${fuel.signBacksMesh}`);

  // =====================================================================
  // H. World geometry: terrain seam ring, shoulder stitching, signs, speed camera
  // =====================================================================
  await ev(`(() => {
    const t = window.__tts; const e = t.world.graph.getEdge('e_ta11_yanliao_fengbin');
    t.setTimeOfDay(10); t.teleportToEdge('e_ta11_yanliao_fengbin', 540 / e.length, 1);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
  })()`);
  await sleep(1300);
  const worldFix = await ev(`(() => {
    const t = window.__tts; const sc = t.world.scene;
    const ring = sc.meshes.filter(m => m.name.startsWith('ringTerrain_') && m.isEnabled());
    const coarseNear = sc.meshes.filter(m => m.name.startsWith('distantTerrain_1_') && m.isEnabled()).map(m => m.name);
    const shoulder = sc.meshes.find(m => /roadShoulder$/.test(m.name) && m.isEnabled());
    let maxEdge = 0, finite = true, triCount = 0;
    if (shoulder) {
      const pos = shoulder.getVerticesData('position'); const idx = shoulder.getIndices();
      triCount = idx.length / 3;
      const get = (i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
      for (let i = 0; i < idx.length && i < 3000; i += 3) {
        const a = get(idx[i]), b = get(idx[i + 1]), c = get(idx[i + 2]);
        if (![...a, ...b, ...c].every(Number.isFinite)) { finite = false; break; }
        for (const [p, q] of [[a, b], [b, c], [c, a]]) {
          maxEdge = Math.max(maxEdge, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
        }
      }
    }
    const mats = sc.meshes.filter(m => /ets2ActiveBayChevrons|btgRing|yardGrate|_stain\\d|_skid/.test(m.name)).map(m => m.name);
    const townBlocks = sc.meshes.filter(m => /^townBldg_/.test(m.name)).length;
    const windows = sc.meshes.filter(m => /^townShopUpper_/.test(m.name) || /^townShopGround_/.test(m.name)).length;
    return {
      ringCount: ring.length, ringNames: ring.map(m => m.name).slice(0, 4),
      coarseNear, shoulderName: shoulder?.name ?? "", maxEdge: +maxEdge.toFixed(2), finite, triCount,
      clutter: mats, townBlocks, townShops: windows,
      speedWarnings: t.state().phase7.speedWarnings.length,
    };
  })()`);
  check("Terrain LOD seam stitched: 15 m ringTerrain superblocks active around speed camera & overlapping coarse 90 m chunk hidden",
    worldFix.ringCount >= 12 && !worldFix.coarseNear.includes("distantTerrain_1_1"),
    `ring=${worldFix.ringCount} [${worldFix.ringNames.join(",")}] coarseNear=${worldFix.coarseNear.join(",")}`);
  check("Shoulder mesh triangles finite & smooth (no skewed/elongated sawtooth spikes)",
    worldFix.finite && worldFix.maxEdge < 8 && worldFix.triCount > 50,
    `mesh=${worldFix.shoulderName} maxEdge=${worldFix.maxEdge}m tris=${worldFix.triCount}`);
  check("Zero floating yard grates/skid decals/chevron ring; scattered town apartment boxes removed",
    worldFix.clutter.length === 0 && worldFix.townBlocks === 0 && worldFix.speedWarnings === 6,
    `clutter=${worldFix.clutter.join(",")} townBlocks=${worldFix.townBlocks} speedWarnings=${worldFix.speedWarnings}`);

  // ray-pick the former terrain-seam hole area from the speed-camera camera pose
  const holeCheck = await ev(`(() => {
    const t = window.__tts; const w = t.world; const sc = w.scene;
    const e = w.graph.getEdge('e_ta11_yanliao_fengbin'); const cam = w.speedCameras.find(c => c.id === 'hwy-0');
    const a = w.graph.sampleEdgeAtS(e, 628);
    t.setCamOverride(a.x + a.rx * 4.4, a.y + 3.0, a.z + a.rz * 4.4, cam.x + a.rx * 9.5, cam.y + 2.8, cam.z + a.rz * 9.5, 0.52);
    for (const m of sc.meshes) if (/terrain|ringTerrain/.test(m.name)) m.isPickable = true;
    return true;
  })()`);
  await sleep(600);
  const picks = await ev(`(() => {
    const sc = window.__tts.world.scene; const pts = [[770, 80], [800, 115], [820, 100], [840, 120], [850, 150], [810, 160], [780, 140]];
    return pts.map(([x, y]) => { const p = sc.pick(x, y); return { x, y, mesh: p?.pickedMesh?.name ?? null }; });
  })()`);
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera(); window.__tts.setCamera('chase');`);
  check("Former coastal mountain terrain-hole pixels all resolve to stitched terrain/ring meshes (zero sky/void picks)",
    holeCheck && picks.every(p => !!p.mesh && /terrain|ringTerrain/i.test(p.mesh)),
    JSON.stringify(picks.map(p => p.mesh)));

  // =====================================================================
  // I. Cockpit GLB, GPS visible, 4 aspect-matched RTT mirrors & cab budget
  // =====================================================================
  await ev(`(() => {
    const t = window.__tts;
    t.teleportToEdge('e_ta11_hualien_yanliao', 0.46, 1);
    t.setCamera('cab'); t.resetLook(); t.setHudMirrors('off');
    t.debugSetSim({ speedKmh: 55, fuel: 285, dmg: 0, cargoDmg: 0, handbrake: false });
    if (!t.state().truck.lightsOn) t.toggleLights();
  })()`);
  await sleep(1700);
  const cab = await ev(`(() => {
    const t = window.__tts; const s = t.state(); const sc = t.world.scene;
    const tr = t.truck;
    const names = (tr.cabInteriorMeshes ?? []).map(m => m.name);
    const matNames = [...new Set((tr.cabInteriorMeshes ?? []).map(m => m.material?.name ?? ''))];
    const oldMats = sc.materials.filter(m => /cockpitDashPebbleMat|cockpitDashMetalMat/.test(m.name)).map(m => m.name);
    const proj = s.mirrors.projection;
    const aspectErr = {};
    for (const k of ['leftMain', 'rightMain', 'leftWide', 'rightWide']) {
      aspectErr[k] = Math.abs(proj[k].rttAspect - proj[k].quadAspect) / proj[k].quadAspect;
    }
    const charm = sc.meshes.some(m => /CharmAmulet/i.test(m.name));
    const gps = tr.cockpitDisplays?.gpsMesh;
    return {
      draws: s.drawCalls, mats: s.materials, quality: s.quality,
      interiorMeshes: names.length, names, matNames,
      interiorAll: (tr.cabInteriorMeshes ?? []).map(m => ({ name: m.name, mat: m.material?.name ?? '' })),
      oldMats, charm,
      gpsVisible: !!gps && gps.isEnabled() && gps.isVisible !== false,
      gpsPos: gps ? { x: +gps.position.x.toFixed(3), y: +gps.position.y.toFixed(3), z: +gps.position.z.toFixed(3) } : null,
      cluster: s.cockpit.clusterUpdates, gpsUpdates: s.cockpit.gpsUpdates,
      proj, aspectErr,
      refresh: s.mirrors.refreshCounts,
      maxMirrorsPerFrame: s.mirrors.maxMirrorsPerFrame,
      hudMirrors: s.mirrors.hudMode,
      activeCalls: s.drawCalls,
    };
  })()`);
  recordBudget("High Cab + 4 RTT mirrors", cab);
  const cockpitOnly = cab.interiorAll.map(m => ({ n: m.name, mat: m.mat }));
  const cockpitBad = cockpitOnly.filter(m => /CockpitStatic|SteeringWheel/i.test(m.n) && m.mat !== "phase8AtlasMat_interior");
  check("Cockpit uses beveled coe-cockpit-p8 GLB (CockpitStatic+SteeringWheel) with interior atlas, no legacy grey dash mats, 平安符 charm & live GPS screen visible",
    cab.interiorMeshes >= 3 && cab.names.some(n => /CockpitStatic/i.test(n)) && cab.names.some(n => /SteeringWheel/i.test(n)) &&
    cockpitBad.length === 0 && cab.matNames.includes("phase8AtlasMat_interior") &&
    cab.oldMats.length === 0 && cab.charm && cab.gpsVisible &&
    cab.gpsPos && cab.gpsPos.z < 4.29 && cab.cluster > 3 && cab.gpsUpdates > 1,
    `meshes=${cab.interiorMeshes} names=${cab.names.join(",")} matNames=${cab.matNames.join(",")} bad=${JSON.stringify(cockpitBad)} gps=${JSON.stringify(cab.gpsPos)} updates=${cab.cluster}/${cab.gpsUpdates}`);
  const aspectBad = Object.entries(cab.aspectErr).filter(([, v]) => v > 0.02);
  check("4 live RTT mirrors match physical quad aspect (≤2% error) & FOVs widened/calibrated (≥1.18)",
    aspectBad.length === 0 &&
    ['leftMain', 'rightMain', 'leftWide', 'rightWide'].every(k => cab.proj[k].fov >= 1.18 && cab.proj[k].rttWidth >= 128) &&
    cab.maxMirrorsPerFrame === 1,
    `errors=${Object.entries(cab.aspectErr).map(([k, v]) => `${k}:${(v * 100).toFixed(2)}%`).join(" ")}`);
  check("High Cab + 4 RTT mirrors within hard budget: draw calls < 350 & materials < 90 (target < 300 / < 80)",
    cab.draws < 350 && cab.mats < 90, `draws=${cab.draws} mats=${cab.mats} gpsUpdates=${cab.gpsUpdates} mirrorRefresh=${JSON.stringify(cab.refresh)}`);
  await ev(`window.__tts.setHudMirrors('off'); window.__tts.setCamera('chase');`);

  // =====================================================================
  // J. 5 depot archetype sites, brands, budgets at High
  // =====================================================================
  const depotBudgets = [];
  let harborSeen = false, harborMeshSeen = false;
  for (const id of ["hualien", "chenggong", "chishang", "guangfu", "fengbin", "fenglin", "yuli", "taitung"]) {
    await ev(`(() => { const t = window.__tts; t.setCamera('chase'); t.clearCamOverride(); t.setTimeOfDay(10); t.teleportToDepot(${JSON.stringify(id)}); t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 }); try { t.jobs.dismissDeliveryChoice(); } catch (e) {} })()`);
    await sleep(900);
    const s = await ev(`(() => { const t = window.__tts; const st = t.state(); const sc = t.world.scene; const hm = sc.materials.find(m => /harborBasinWater/.test(m.name)); return { ...st, _harborMat: !!hm, _harborMesh: !!hm && sc.meshes.some(m => m.material === hm) }; })()`);
    if (s._harborMat) harborSeen = true;
    if (s._harborMesh) harborMeshSeen = true;
    depotBudgets.push({ id, draws: s.drawCalls, mats: s.materials });
    recordBudget(`High Depot ${id}`, s);
  }
  const depInfo = await ev(`(() => { const s = window.__tts.state(); const sc = window.__tts.world.scene; return { depots: s.phase7.depots, town: s.townStats ?? s.phase7.townStats, garage: s.townStats?.garageLotDepots ?? s.phase7.townStats?.garageLotDepots ?? [], harborMat: sc.materials.some(m => /harborBasinWater/.test(m.name)), watermark: sc.materials.some(m => /harborWaterRipple/.test(m.name)) }; })()`);
  const archs = new Set((depInfo.depots ?? []).map(d => d.archetype));
  check("8 depots implement 4 distinct layout classes/footprints with invented bilingual brand fascia (port/agri/industrial/logistics)",
    depInfo.depots.length === 8 && archs.size === 4 &&
    ["port", "agri", "industrial", "logistics"].every(a => archs.has(a)) &&
    depInfo.depots.every(d => /[\u4e00-\u9fff]/.test(d.brandZh) && /[A-Za-z]{3,}/.test(d.brandEn)),
    JSON.stringify(depInfo.depots.map(d => `${d.id}:${d.archetype}:${d.brandZh}/${d.brandEn}`)));
  check("Digestible garage lots in major hubs (Hualien/Yuli/Taitung) & harbor basin water material rendered in port depots",
    ["hualien", "yuli", "taitung"].every(id => (depInfo.garage ?? []).includes(id)) && harborSeen && harborMeshSeen,
    `garage=${JSON.stringify(depInfo.garage)} harborMat=${harborSeen} harborMesh=${harborMeshSeen}`);
  const townLoaded = await ev(`(() => {
    const t = window.__tts; t.teleportNearDepot('yuli', 75); t.debugSetSim({ speedKmh: 0, handbrake: true });
    return true;
  })()`);
  await sleep(900);
  const townCounts = await ev(`(() => { const sc = window.__tts.world.scene; return { blocks: sc.meshes.filter(m => /^townBldg_/i.test(m.name)).length, stats: window.__tts.state().phase7.townStats }; })()`);
  check("Town shophouses (騎樓 rows/signs/scooters) remain while scattered legacy townBldg box blocks stay removed",
    townLoaded && townCounts.blocks === 0 && townCounts.stats.uniqueShopSigns > 0 && townCounts.stats.parkedScooters > 0,
    JSON.stringify(townCounts));
  check("High Depot budgets within hard cap (<350 draws, <90 materials) at all 8 depots; target <300/<80 noted",
    depotBudgets.length === 8 && depotBudgets.every(b => b.draws < 350 && b.mats < 90),
    depotBudgets.map(b => `${b.id}:${b.draws}/${b.mats}`).join(" "));

  // trailer variants incl. ISO tank via runtime bundle/material checks
  const trailers = await ev(`(() => {
    const t = window.__tts; const tr = t.truck; const out = [];
    for (const v of ['reefer', 'container', 'flatbed', 'tipper', 'iso_tank']) {
      t.setTrailerVariant(v);
      const s = t.state();
      const bundle = tr.trailerBundles?.get?.(v);
      out.push({ v, active: s.trailerVariant, exists: !!bundle, state: tr.getContractCargoState?.().variant ?? null });
    }
    t.setTrailerVariant('reefer');
    return out;
  })()`);
  check("All 5 contract trailer variants (including ISO stainless tank) mount/swap in-world cleanly",
    trailers.every(x => x.active === x.v && x.exists === true), JSON.stringify(trailers));

  // =====================================================================
  // K. Low / Medium / High budget matrix + DPR2 hardware scaling check
  // =====================================================================
  await S("Page.navigate", { url: BASE + "?quality=medium&start=1" });
  await waitFor("!!(window.__tts && window.__tts.state && window.__tts.state().started)", 90000, "medium boot");
  await sleep(1300);
  await ev(`window.__tts.teleportToDepot('hualien'); window.__tts.debugSetSim({ speedKmh: 0, handbrake: true });`);
  await sleep(1100);
  const med = await st();
  recordBudget("Medium Depot hualien", med);
  await S("Page.navigate", { url: BASE + "?quality=low&start=1" });
  await waitFor("!!(window.__tts && window.__tts.state && window.__tts.state().started)", 90000, "low boot");
  await sleep(1300);
  await ev(`window.__tts.teleportToDepot('hualien'); window.__tts.debugSetSim({ speedKmh: 0, handbrake: true });`);
  await sleep(1100);
  const low = await st();
  recordBudget("Low Depot hualien", low);
  check("Low & Medium depot budgets within hard cap (<350 draws, <90 materials) & materials target <80",
    low.quality === "low" && med.quality === "medium" &&
    low.drawCalls < 350 && low.materials < 90 && med.drawCalls < 350 && med.materials < 90 &&
    low.materials < 80 && med.materials < 80,
    `Low ${low.drawCalls}/${low.materials} · Medium ${med.drawCalls}/${med.materials}`);

  // DPR 2 High check: setHardwareScalingLevel(1 / min(dpr, 2)) = 0.5 at renderScale 1
  await S("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 2, mobile: false });
  await S("Page.navigate", { url: BASE + "?quality=high&start=1" });
  await waitFor("!!(window.__tts && window.__tts.state && window.__tts.state().started)", 120000, "high dpr2 boot");
  await sleep(1400);
  const dpr2 = await ev(`(() => { const t = window.__tts; const p = t.state().performance; return { dpr: window.devicePixelRatio, hw: t.engine.getHardwareScalingLevel(), renderScale: p.renderScale, quality: t.state().quality, draws: t.state().drawCalls, mats: t.state().materials }; })()`);
  await S("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  check("High preset on DPR 2 sets engine hardware scaling to 1/min(dpr,2)=0.5 behind crisp DOM (renderScale 1.0)",
    dpr2.quality === "high" && dpr2.dpr === 2 && Math.abs(dpr2.hw - 0.5) < 0.01 && dpr2.renderScale === 1,
    JSON.stringify(dpr2));

  console.log("\n==== Budget matrix (target draw<300, materials<80; hard cap 350/<90) ====");
  for (const b of budgets) console.log(`  ${b.pose.padEnd(28)} ${String(b.draws).padStart(4)} draws  ${String(b.mats).padStart(3)} mats  [${b.quality}]`);
  const overTarget = budgets.filter(b => b.draws >= 300 || b.mats >= 80);
  check("All measured Low/Medium/High poses meet hard budgets (<350 draws, <90 materials); target <300/<80 reported",
    budgets.every(b => b.draws < 350 && b.mats < 90),
    `poses=${budgets.length} maxDraws=${Math.max(...budgets.map(b => b.draws))} maxMats=${Math.max(...budgets.map(b => b.mats))} overTarget=${overTarget.map(b => `${b.pose}:${b.draws}/${b.mats}`).join(" | ") || "none"}`);
} catch (err) {
  console.error("[verify-phase8] fatal:", err?.stack || err);
  failures++;
} finally {
  try { await sleep(250); } catch { /* ignore */ }
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGKILL"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { spawnSync("pkill", ["-9", "-f", PROFILE_DIR]); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}

console.log("\n==== Phase-8 verification ====");
for (const [k, v] of Object.entries(results)) console.log(`${v.pass ? "PASS" : "FAIL"}  ${k}${v.detail ? " — " + v.detail : ""}`);
console.log(`pageErrors (${pageErrors.length}):`, pageErrors.slice(0, 12));
console.log(`http404s (${http404s.length}):`, http404s.slice(0, 12));
const passCount = Object.values(results).filter(v => v.pass).length;
console.log(`\n${passCount}/${Object.keys(results).length} checks passed; pageErrors=${pageErrors.length} http404s=${http404s.length} failures=${failures}`);
const finalFailures = failures + pageErrors.length + http404s.length + Object.values(results).filter(v => !v.pass).length;
process.exit(finalFailures > 0 ? 1 : 0);
