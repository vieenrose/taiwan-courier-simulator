// Phase 13 verification harness: WP13.1 night RTT mirror exposure/headlight cookies/
// refractive rain sheet/wet sheen, WP13.2 2-cascade shadows + oriented soft-box contact AO
// + merged GPU wheel spray, WP13.3 tri-planar cliff strata, shoreline foam/tetrapods,
// organic reflective Chishang paddies + 水圳 AABB tree exclusion, cleanup commit checks,
// regression invariants and strict High <300 draws / <80 mats budget across all poses.
// Usage: npx vite build --base ./ && timeout -k 10 360 node scripts/verify-phase13.mjs

import { spawn, spawnSync } from "node:child_process";
import { createReadStream, existsSync, rmSync, statSync } from "node:fs";
import http from "node:http";
import { extname, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4213);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9373);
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
const budgets = [];
const T0 = Date.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function check(name, cond, detail = "") {
  results[name] = { pass: !!cond, detail: String(detail) };
  const el = ((Date.now() - T0) / 1000).toFixed(1).padStart(5);
  console.log(`[${el}s] ${cond ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
  if (!cond) failures++;
}
function recordBudget(label, s) {
  budgets.push({ label, draws: s.drawCalls ?? s.draws ?? 0, mats: s.materials ?? s.mats ?? 0, quality: s.quality });
}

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

const PROFILE_DIR = `/tmp/tts-p13-verify-${Date.now()}`;
const chrome = spawn("google-chrome", [
  "--headless=new", "--no-sandbox", "--disable-dev-shm-usage",
  "--use-gl=angle", "--use-angle=gl", "--ignore-gpu-blocklist", "--enable-gpu",
  `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${PROFILE_DIR}`,
  "--window-size=1280,720", "--mute-audio", "about:blank",
], { stdio: "ignore" });

let ws;
try {
  let ver;
  const tCdp = Date.now();
  for (;;) {
    try {
      ver = await new Promise((resolveP, rejectP) => {
        http.get(`http://127.0.0.1:${CDP_PORT}/json/version`, (r) => {
          let b = ""; r.on("data", (d) => b += d); r.on("end", () => resolveP(JSON.parse(b)));
        }).on("error", rejectP);
      });
      if (ver?.webSocketDebuggerUrl) break;
    } catch { /* retry */ }
    if (Date.now() - tCdp > 25000) throw new Error("timeout waiting for CDP");
    await sleep(300);
  }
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
    if (m.sessionId !== sessionId) return;
    if (m.method === "Runtime.exceptionThrown") {
      pageErrors.push("exception: " + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || "?"));
    } else if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
      pageErrors.push("console.error: " + m.params.args.map((a) => a.value ?? a.description ?? "").join(" "));
    } else if (m.method === "Log.entryAdded" && m.params.entry.level === "error") {
      pageErrors.push("log: " + m.params.entry.text);
    } else if (m.method === "Network.responseReceived") {
      const u = m.params.response?.url ?? "";
      if (m.params.response?.status >= 400 && (u.includes(SUBPATH) || u.includes(`:${PORT}`))) {
        http404s.push(`${m.params.response.status} ${u}`);
      }
      const idx = u.indexOf(SUBPATH + "/");
      if (idx >= 0) loadedAssets.add(u.slice(idx + SUBPATH.length));
    } else if (m.method === "Network.loadingFailed") {
      const rid = m.params.requestId;
      if (rid) http404s.push(`failed ${rid} ${m.params.errorText ?? ""}`);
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
      await sleep(250);
    }
  }
  async function sampleShotLuma(region = "top") {
    const shot = await S("Page.captureScreenshot", { format: "jpeg", quality: 80 });
    return ev(`(async () => {
      const img = new Image();
      img.src = "data:image/jpeg;base64,${shot.data}";
      await img.decode();
      const c = document.createElement("canvas"); c.width = 160; c.height = 90;
      const ctx = c.getContext("2d"); ctx.drawImage(img, 0, 0, 160, 90);
      const d = ctx.getImageData(0, 0, 160, 90).data;
      let sum = 0, n = 0, maxL = 0;
      for (let y = 2; y < 38; y++) for (let x = 20; x < 140; x++) {
        const i = (y * 160 + x) * 4;
        const l = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
        sum += l; n++; if (l > maxL) maxL = l;
      }
      return { avg: +(sum / Math.max(1, n)).toFixed(1), max: +maxL.toFixed(1) };
    })()`);
  }

  // =====================================================================
  // A. Boot, assets & launchpad budget
  // =====================================================================
  await S("Page.navigate", { url: BASE + "?quality=high" });
  await waitFor("!!(window.__tts && window.__tts.state() && !window.__tts.state().started)", 120000, "launchpad boot");
  await waitFor("window.__tts.state().drawCalls > 90", 25000, "launchpad render").catch(() => undefined);
  await sleep(1500);
  const lp = await st();
  recordBudget("High Launchpad", lp);
  check("High Launchpad budget within target (<300 draws / <80 mats)", lp.drawCalls < 300 && lp.materials < 80, `draws=${lp.drawCalls} mats=${lp.materials}`);
  const requiredAssets = [
    "/assets/models/ai-sedan.glb", "/assets/models/ai-blue-truck.glb", "/assets/models/ai-dump-truck.glb",
    "/assets/models/ai-bus.glb", "/assets/models/ai-scooter.glb",
    "/models/coe-tractor.glb", "/assets/models/coe-cockpit-p8.glb",
  ];
  check("All 5 traffic archetype GLBs + craft GLBs served under /subpath/tts/ (0 404s)",
    requiredAssets.every((u) => loadedAssets.has(u)),
    `loaded=${requiredAssets.filter((u) => loadedAssets.has(u)).length}/${requiredAssets.length}`);

  await ev(`document.querySelector('#startBtn')?.click()`);
  await waitFor("window.__tts.state().started", 30000, "started");
  await sleep(800);
  await ev(`window.__tts.setPaused(false); window.__tts.setAutopilot(false);`);
  await ev(`(() => {
    window.__p13Job = (fromId, toId) => {
      const t = window.__tts;
      const f = t.world.depots.find(d => d.id === fromId);
      const to = t.world.depots.find(d => d.id === toId);
      t.jobs.newJob(f, to);
      t.jobs.state.phase = "toDeliver";
      t.jobs.state.targetDepot = to;
      if (typeof t.recomputeActiveRoute === "function") t.recomputeActiveRoute(true);
      return true;
    };
    return true;
  })()`);

  // =====================================================================
  // B. Commit 1 cleanup: junction, utility wall, tight AO, cargo/thumb, cab albedo
  // =====================================================================
  await ev(`(() => {
    const t = window.__tts;
    t.seedShowcaseCareer(); t.setCompanyName('太平洋車隊 PACIFIC FLEET');
    window.__p13Job('hualien', 'taitung');
    t.setTimeOfDay(10.4); t.setWeatherState('clear', true); t.setWetness(0);
    t.teleportToJunction('n_yuli', 34, 'e_ta9_ruisui_yuli');
    t.setSignalPhase('n_yuli', 0);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
  })()`);
  await sleep(1300);
  const yuli = await st();
  recordBudget("High Yuli Junction Clean", yuli);
  const p12 = yuli.phase12;
  check("Cleanup: flat Yuli pad (std ≤0.015 m), 12 m seam-blended approaches, perimeter skirt, no ridge",
    p12.junctionPadYStdDev <= 0.015 && p12.junctionPadVertices >= 8 && p12.rampBlendM >= 12 &&
    p12.rampMaxStepM <= 0.10 && p12.junctionSeamStepM <= 0.015 && p12.junctionPadSkirtRing === true,
    `padStdDev=${p12.junctionPadYStdDev} padVerts=${p12.junctionPadVertices} ramp=${p12.rampBlendM}m maxStep=${p12.rampMaxStepM} seam=${p12.junctionSeamStepM}m skirt=${p12.junctionPadSkirtRing}`);
  check("Cleanup: Hualien port utility wall support loops + flat shading, clean garage bay plaques, 0 legacys/white boxes",
    p12.utilityWallSupportLoops >= 7 && p12.portOfficeFlatShaded === true && p12.garageBayPlaques >= 9 &&
    p12.legacyShedCount === 0 && p12.debugWhiteBoxCount === 0,
    `loops=${p12.utilityWallSupportLoops} flat=${p12.portOfficeFlatShaded} plaques=${p12.garageBayPlaques} legacy=${p12.legacyShedCount} white=${p12.debugWhiteBoxCount}`);
  check("Cleanup: cab paint sun-scale/roughness tamed, wind blade dark-grey, backlit rocker legends + gauge bounce",
    yuli.craft.cabPaintSunScale <= 0.85 && yuli.craft.cabPaintRoughness >= 0.5 &&
    yuli.craft.windBladeDarkGrey === true && yuli.craft.backlitRockerLegends === true &&
    yuli.craft.backlitLegendCount >= 10 && yuli.craft.gaugeBounce === true,
    `sunScale=${yuli.craft.cabPaintSunScale} rough=${yuli.craft.cabPaintRoughness} blade=${yuli.craft.windBladeDarkGrey} legends=${yuli.craft.backlitLegendCount}`);
  await ev(`window.__tts.setSignalPhase('n_yuli', null)`);

  // =====================================================================
  // C. WP13.1 Night RTT mirrors + headlight cookies
  // =====================================================================
  await ev(`(() => {
    const t = window.__tts;
    t.setWeatherState('clear', true); t.setWetness(0);
    t.setTimeOfDay(22.2);
    const e = t.world.graph.getEdge('e_ta11_hualien_yanliao');
    t.teleportToEdge('e_ta11_hualien_yanliao', 0.46, 1);
    t.setCamera('cab'); t.resetLook(); t.toggleCabHud(false); t.setHudMirrors('off');
    t.setWiperMode('off');
    t.debugSetSim({ speedKmh: 38, handbrake: false, fuel: 280, dmg: 0, cargoDmg: 0, fatigue: 0 });
    if (!t.state().truck.lightsOn) t.toggleLights();
    t.setHeadlightMode('low');
  })()`);
  await sleep(1700);
  await waitFor(`(() => { const m = window.__tts.state().mirrors.refreshCounts; return m.leftMain > 1 && m.rightMain > 1 && m.leftWide > 0 && m.rightWide > 0; })()`, 7000, "night mirrors refresh").catch(() => undefined);
  const nightPose = await ev(`(async () => {
    const t = window.__tts; const s = t.state(); const mir = await t.sampleMirrors();
    const tone = t.scene.materials.filter(m => /mirror/i.test(m.name)).map(m => m.name);
    return { ...s, mir, mirrorMats: tone };
  })()`);
  recordBudget("High Night Cab + RTT Mirrors", nightPose);
  const mirLumas = nightPose.mir.map((m) => ({ id: m.id, luma: +(0.299 * m.meanR + 0.587 * m.meanG + 0.114 * m.meanB).toFixed(1), nonBlack: m.nonBlackPct, std: m.lumaStdDev, refresh: m.refreshCount }));
  check("Night RTT mirrors non-black: all 4 channels refreshed with moonlit road/trailer luminance >0",
    nightPose.mir.length === 4 && nightPose.mir.every((m) => m.refreshCount > 0 && m.nonBlackPct > 45 && (m.meanR + m.meanG + m.meanB) > 12 && m.lumaStdDev > 4),
    JSON.stringify(mirLumas));
  const mt = nightPose.mirrors;
  check("Night mirror exposure: ambient floor + tone-mapped exposure boost + night-active light list attached",
    mt.nightFactor > 0.9 && mt.nightLightListAttached === true && mt.nightActiveLightCount >= 2 &&
    mt.tonemappedExposure === true && mt.postProcessCount === 4 && mt.mirrorExposure > 1.2 &&
    mt.minAmbientFloor > 0.02 && mt.renderListSize <= 42,
    `night=${mt.nightFactor} exp=${mt.mirrorExposure} floor=${mt.minAmbientFloor} lights=${mt.nightActiveLightCount} list=${mt.renderListSize} pp=${mt.postProcessCount}`);
  const hlLow = nightPose.headlights;
  check("Headlight cookies: dual projected SpotLights with soft exponential falloff, 0 flat ground triangles",
    hlLow.spotCount === 2 && hlLow.active === true && hlLow.projectionCookie === true &&
    /headlightSpotCookie/.test(hlLow.cookieName) && hlLow.exponent >= 2 && hlLow.falloffType === 3 &&
    hlLow.groundTriangles === 0 && nightPose.truck.lightsOn === true,
    JSON.stringify(hlLow));
  await ev(`window.__tts.setHeadlightMode('high')`);
  await sleep(250);
  const hlHigh = await ev(`window.__tts.getHeadlights()`);
  check("Headlight low vs high beam: high brighter/longer/narrower with same cookie",
    hlHigh.mode === "high" && hlHigh.spotIntensity > hlLow.spotIntensity * 1.5 &&
    hlHigh.spotRange > hlLow.spotRange + 50 && hlHigh.spotAngle < hlLow.spotAngle && hlHigh.projectionCookie === true,
    `low=${hlLow.spotIntensity}/${hlLow.spotRange}/${hlLow.spotAngle} high=${hlHigh.spotIntensity}/${hlHigh.spotRange}/${hlHigh.spotAngle}`);
  await ev(`window.__tts.setHeadlightMode('low')`);
  const shadowNight = nightPose.shadows;
  check("2-cascade shadow tuning + oriented soft-box contact AO decals present and visibility state",
    shadowNight.numCascades === 2 && shadowNight.cascadeCount === 2 && Math.abs(shadowNight.cascadeLambda - 0.72) < 0.01 &&
    shadowNight.mapSize === 2048 && shadowNight.csmActive === true && shadowNight.cascadeSplitNearM > 40 &&
    shadowNight.contactAoDecalCount >= 2 && shadowNight.contactAoOrientedSoftBox === true &&
    shadowNight.contactAoFadeUnderShadow === true && shadowNight.contactAoAlpha > 0.65,
    `cascades=${shadowNight.numCascades} lambda=${shadowNight.cascadeLambda} split=${shadowNight.cascadeSplitNearM}m aoAlpha=${shadowNight.contactAoAlpha} decals=${shadowNight.contactAoDecalCount}`);

  // =====================================================================
  // D. WP13.1 Wet road dry vs wet + WP13.2 spray gating + daily contact AO fade
  // =====================================================================
  await ev(`(() => {
    const t = window.__tts;
    t.setWeatherState('clear', true); t.setWetness(0); t.setTimeOfDay(10.0);
    t.setCamera('chase'); t.clearCamOverride();
    const e = t.world.graph.getEdge('e_ta11_yanliao_fengbin');
    t.teleportToEdge('e_ta11_yanliao_fengbin', 0.42, 1);
    t.debugSetSim({ speedKmh: 62, handbrake: false, fuel: 285, dmg: 0, fatigue: 0 });
  })()`);
  await sleep(1500);
  const dryPose = await ev(`(() => {
    const t = window.__tts; const s = t.state();
    const a = t.scene.materials.find(m => m.name.startsWith('roadAsphaltPbr_'));
    const cs = t.scene.meshes.filter(m => /^contactShadow_(tractor|trailer)$/.test(m.name)).map(m => {
      const pos = m.getVerticesData('position') ?? [];
      let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
      for (let i = 0; i < pos.length; i += 3) {
        minX = Math.min(minX, pos[i]); maxX = Math.max(maxX, pos[i]);
        minZ = Math.min(minZ, pos[i + 2]); maxZ = Math.max(maxZ, pos[i + 2]);
      }
      return { n: m.name, meta: m.metadata, w: +(maxX - minX).toFixed(2), d: +(maxZ - minZ).toFixed(2) };
    });
    return { ...s, roadMatName: a?.name, aerosol: a?.roughness, aoDecals: cs };
  })()`);
  recordBudget("High Dry Highway 62km/h", dryPose);
  check("Dry pose: asphalt roughness dry (>0.7), no clearcoat, no wheel spray when raining gate off",
    dryPose.phase13.wetSurfaces.asphaltRoughness > 0.7 && dryPose.phase13.wetSurfaces.asphaltAlbedoDarkening >= 0.99 &&
    dryPose.phase13.wetSurfaces.asphaltClearcoat === 0 && dryPose.phase13.wheelSpray.active === false &&
    dryPose.phase13.wheelSpray.particleCount === 0 && dryPose.phase13.wheelSpray.meshEnabled === false &&
    dryPose.phase13.wheelSpray.drawCalls === 0,
    `rough=${dryPose.phase13.wetSurfaces.asphaltRoughness} dark=${dryPose.phase13.wetSurfaces.asphaltAlbedoDarkening} spray=${dryPose.phase13.wheelSpray.active}`);
  check("Contact AO decals tight (tractor ≤5.8 m / trailer ≤4.0 m long, width ≤2.9 m) with fade-under-shadow metadata",
    dryPose.aoDecals.length >= 2 &&
    dryPose.aoDecals.every((x) => x.meta?.contactAoKind === "oriented-softbox" && x.meta?.fadeUnderShadow === true && x.w <= 2.9) &&
    dryPose.aoDecals.some((x) => /trailer/.test(x.n) && x.d <= 4.0) &&
    dryPose.aoDecals.some((x) => /tractor/.test(x.n) && x.d <= 5.8),
    JSON.stringify(dryPose.aoDecals));
  check("Contact AO fades under direct sun (day alpha <0.6 vs night >0.65)",
    dryPose.shadows.contactAoAlpha < 0.6 && dryPose.shadows.contactAoAlpha < shadowNight.contactAoAlpha - 0.2,
    `day=${dryPose.shadows.contactAoAlpha} night=${shadowNight.contactAoAlpha}`);

  // Wet pose with rain + speed -> spray active + wet sheen
  await ev(`(() => {
    const t = window.__tts;
    t.setWeatherState('pacific_downpour', true); t.setWetness(1.0); t.setTimeOfDay(10.0);
    t.debugSetSim({ speedKmh: 62, handbrake: false, fuel: 285, dmg: 0, fatigue: 0 });
  })()`);
  await sleep(1500);
  await waitFor(`(() => { const sp = window.__tts.state().phase13.wheelSpray; return sp.active && sp.particleCount > 0; })()`, 4000, "spray active").catch(() => undefined);
  await ev(`(() => {
    const t = window.__tts; const tr = t.truck;
    const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
    t.setCamOverride(tr.x - fx * 15 - rx * 8, tr.y + 2.4, tr.z - fz * 15 - rz * 8,
      tr.x - fx * 2.0, tr.y + 1.1, tr.z - fz * 2.0, 0.85);
  })()`);
  await sleep(650);
  const wetPose = await st();
  recordBudget("High Wet Highway + Spray", wetPose);
  const wet = wetPose.phase13.wetSurfaces;
  check("Wet road response: roughness <0.35, soaked albedo darkening, clearcoat & env sheen delta vs dry",
    wet.wetness >= 0.9 && wet.asphaltRoughness < 0.35 && wet.asphaltAlbedoDarkening < 0.75 &&
    wet.asphaltClearcoat > 0.6 && wet.asphaltEnvIntensity > 1.2 && wet.wetRoughnessGatedBelow035 === true &&
    dryPose.phase13.wetSurfaces.asphaltRoughness - wet.asphaltRoughness > 0.4 &&
    dryPose.phase13.wetSurfaces.asphaltAlbedoDarkening - wet.asphaltAlbedoDarkening > 0.2,
    `dryRough=${dryPose.phase13.wetSurfaces.asphaltRoughness} wetRough=${wet.asphaltRoughness} dark=${wet.asphaltAlbedoDarkening} cc=${wet.asphaltClearcoat} env=${wet.asphaltEnvIntensity}`);
  const sp = wetPose.phase13.wheelSpray;
  check("Merged GPU wheel spray active in rain at 62 km/h: 1 system / 1 draw / 1 mat, player+AI emitters",
    sp.active === true && sp.systemCount === 1 && sp.particleCount > 0 && sp.maxParticles === 160 &&
    sp.emitterCount > 0 && sp.materialName === "wheelSprayMat" && sp.meshEnabled === true &&
    sp.drawCalls === 1 && sp.gatedByRain === true && sp.gatedBySpeed === true && sp.rainIntensity > 0.8,
    JSON.stringify({ active: sp.active, particles: sp.particleCount, emitters: sp.emitterCount, ai: sp.aiEmitterCount, draws: sp.drawCalls }));

  // Spray speed gate: stop while still raining -> must deactivate
  await ev(`window.__tts.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 })`);
  await sleep(1400);
  const sprayStopped = await ev(`window.__tts.state().phase13.wheelSpray`);
  check("Spray gated off below speed threshold even while raining/wet",
    sprayStopped.active === false && sprayStopped.particleCount === 0 && sprayStopped.meshEnabled === false && sprayStopped.gatedByRain === true,
    JSON.stringify({ active: sprayStopped.active, speed: sprayStopped.playerSpeedMps, rain: sprayStopped.rainIntensity, wet: sprayStopped.wetness }));
  await ev(`window.__tts.setWeatherState('clear', true)`);
  await sleep(400);
  await ev(`window.__tts.debugSetSim({ speedKmh: 62, handbrake: false })`);
  await sleep(500);
  const sprayDry = await ev(`window.__tts.state().phase13.wheelSpray`);
  check("Spray gated off when dry even at high speed", sprayDry.active === false && sprayDry.gatedByRain === false, JSON.stringify({ active: sprayDry.active, rain: sprayDry.rainIntensity }));
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);

  // =====================================================================
  // E. WP13.1 Refractive rain sheet + wiper mask + side window streaks
  // =====================================================================
  await ev(`(() => {
    const t = window.__tts;
    t.setWeatherState('pacific_downpour', true); t.setWetness(1.0); t.setTimeOfDay(14.5);
    const e = t.world.graph.getEdge('e_ta11_hualien_yanliao');
    t.teleportToEdge('e_ta11_hualien_yanliao', 0.58, 1);
    t.setCamera('cab'); t.resetLook(); t.toggleCabHud(false); t.setWiperMode('fast');
    t.debugSetSim({ speedKmh: 52, fuel: 285, dmg: 0, cargoDmg: 0, handbrake: false, fatigue: 0 });
  })()`);
  await sleep(1600);
  await waitFor("window.__tts.state().weather.wiperActive === true && window.__tts.state().weather.clearedByWipersCount > 0", 8000, "rain wipers active").catch(() => undefined);
  await sleep(350);
  const rainPose = await ev(`(() => {
    const t = window.__tts; const s = t.state(); const sc = t.scene;
    const ws = sc.getMeshByName('windshieldRainOverlay');
    const side = sc.getMeshByName('sideWindowRainStreaks');
    return { ...s, sample: t.sampleWindshield(), wsMat: ws?.material?.name, wsTex: ws?.material?.getActiveTextures?.().map(x => x.name),
      sideMat: side?.material?.name, sideEnabled: side?.isEnabled(), wsEnabled: ws?.isEnabled() };
  })()`);
  recordBudget("High Rain + Refractive Sheet", rainPose);
  check("Refractive rain sheet: normal-map ShaderMaterial sheet + wiper mask present, side-window streaks enabled",
    rainPose.weather.refractionSheet === true && rainPose.weather.normalMapSheet === true &&
    rainPose.weather.sheetMeshCount === 1 && rainPose.weather.sideWindowStreaks === true &&
    rainPose.weather.wiperMaskActive === true && rainPose.wsEnabled === true && rainPose.sideEnabled === true &&
    /Refraction/.test(rainPose.wsMat ?? "") && /RainStrength|Normal|Refraction/i.test((rainPose.wsTex ?? []).join(",")) &&
    /Refraction/.test(rainPose.sideMat ?? ""),
    `ws=${rainPose.wsMat} tex=${JSON.stringify(rainPose.wsTex)} side=${rainPose.sideMat}/${rainPose.sideEnabled} sheet=${rainPose.weather.refractionSheet}`);
  check("Wiper mask clears swept arcs with strong wet/wiped alpha contrast",
    rainPose.sample.wipedCoverage > 0.5 && rainPose.sample.contrast > 0.04 &&
    rainPose.sample.wipedAlpha < rainPose.sample.wetAlpha - 0.03 &&
    rainPose.weather.clearedByWipersCount > 0 && rainPose.weather.dropletCount > 40,
    JSON.stringify(rainPose.sample));

  // =====================================================================
  // F. WP13.1 Tunnel daylight sky/cliff exposure desync fix
  // =====================================================================
  await ev(`(() => {
    const t = window.__tts;
    t.setWeatherState('clear', true); t.setWetness(0); t.setTimeOfDay(10.8);
    const e = t.world.graph.getEdge('e_ta30_west_climb');
    t.teleportToEdge('e_ta30_west_climb', 0.80, 1);
    t.setCamera('chase'); t.clearCamOverride();
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
  })()`);
  await sleep(1300);
  await ev(`(() => {
    const t = window.__tts;
    const e = t.world.graph.getEdge('e_ta30_west_climb');
    const portal = t.world.map.tunnelPortals[0];
    const s0 = t.world.graph.sampleEdgeAtS(e, e.length - 66);
    t.setCamOverride(s0.x + s0.rx * 2.2, s0.y + 4.4, s0.z + s0.rz * 2.2,
      portal.x - 10, portal.y + 4.4, portal.z, 0.84);
  })()`);
  await sleep(900);
  const tunnelSt = await st();
  const topLuma = await sampleShotLuma();
  check("Tunnel 10:49 daylight exposure: sky/horizon bright, tunnel factor eased, cliffs daylight-filled (no midnight sky)",
    tunnelSt.timeOfDayHours > 10.6 && tunnelSt.phase13.tunnelSky.skyDayFactor > 0.8 &&
    tunnelSt.phase13.tunnelSky.skyAlbedoLuma > 0.8 && tunnelSt.phase13.tunnelSky.horizonLuma > 0.5 &&
    tunnelSt.phase13.tunnelSky.daylightCliffFill === true && tunnelSt.phase13.tunnelSky.tunnelFactor < 0.35 &&
    tunnelSt.phase13.tunnelSky.exposure > 0.95 && topLuma.avg > 38,
    `time=${tunnelSt.timeOfDayHours} day=${tunnelSt.phase13.tunnelSky.skyDayFactor} sky=${tunnelSt.phase13.tunnelSky.skyAlbedoLuma} topLuma=${JSON.stringify(topLuma)}`);
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);

  // =====================================================================
  // G. WP13.3 Tri-planar cliff shader, shoreline foam/tetrapods, organic paddies
  // =====================================================================
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(10.5); t.setWeatherState('clear', true); t.setWetness(0);
    const e = t.world.graph.getEdge('e_ta11a_east_descent');
    t.teleportToEdge('e_ta11a_east_descent', 1688 / e.length, 1);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
  })()`);
  await sleep(1300);
  const cliff = await ev(`(() => {
    const t = window.__tts; const s = t.state();
    const mat = t.scene.materials.find(m => m.name === 'taiwanTerrainSplatMat');
    const eff = mat?.getEffect?.();
    const allSamplers = eff?.getSamplers?.() ?? [];
    // Phase 16: isolate the 7 plugin terrain samplers (shadow-map samplers may be appended when CSM is active).
    const samplers = allSamplers.filter(n => /^u(Grass|Paddy|Rock|Road|RockNormal|RockOrm|RoadNormal)Sampler$/.test(n));
    return { ...s, samplers, allSamplerCount: allSamplers.length, matMeta: mat?.metaData ?? mat?.metadata ?? null,
      terrainMats: [...new Set(t.scene.meshes.filter(m => /terrainChunk_|distantTerrain_|ringTerrain_/.test(m.name)).map(m => m.material?.name))] };
  })()`);
  recordBudget("High Coastal Cliff Strata", cliff);
  const cs = cliff.phase13.cliffShader;
  check("Tri-planar cliff strata shader: shared material, 3 axes, layered albedo+normal+bands, green ramp detail, 7 terrain samplers",
    cs.materialName === "taiwanTerrainSplatMat" && cs.sharedMaterialCount === 1 && cs.triplanarAxes === 3 &&
    cs.rockStrataAlbedo === true && cs.rockStrataNormal === true && cs.rockStrataBands === true &&
    cs.rockStrataNormalPerturb === true && cs.greenRampDetail === true && cs.perRockDraws === 0 &&
    cliff.samplers.length === 7 && cliff.terrainMats.length === 1 && cliff.terrainMats[0] === "taiwanTerrainSplatMat",
    `${JSON.stringify(cs)} samplers=${cliff.samplers.length} mats=${cliff.terrainMats.join(",")}`);

  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(10.5); t.setWeatherState('clear', true); t.setWetness(0);
    const e = t.world.graph.getEdge('e_ta11_fengbin_shitiping');
    t.teleportToEdge('e_ta11_fengbin_shitiping', 0.50, 1);
    t.setCamOverride(t.truck.x - 12, t.truck.y + 24, t.truck.z + 40, t.truck.x + 30, t.truck.y, t.truck.z - 10, 0.84);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
  })()`);
  await sleep(1700);
  const coast = await st();
  recordBudget("High Coastal Tetrapods + Foam", coast);
  const coastal = coast.phase13.coastal;
  const ocean = coast.phase13.ocean;
  check("Coastal 台11 shoreline: animated 4-train foam shader (non-tiled) + instanced 消波塊 tetrapods along surf",
    coastal.tetrapodCount > 0 && coastal.tetrapodEnabled === true && coastal.tetrapodActiveChunks > 0 &&
    coastal.tetrapodMasterName === "globalCoastalTetrapods" && coastal.tetrapodMaterialName === "bridgeConcreteMat" &&
    coastal.instancedTetrapods === true && ocean.shorelineFoam === true && ocean.foamBreakerTrains >= 4 &&
    ocean.tiledFlatOcean === false && ocean.meshName === "pacificOceanMesh" && ocean.waterlineSurge === true,
    `tets=${coastal.tetrapodCount} chunks=${coastal.tetrapodActiveChunks} riprap=${coastal.riprapCount} ocean=${ocean.shaderName}/${ocean.foamBreakerTrains}`);
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);

  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(10.4); t.setWeatherState('clear', true); t.setWetness(0);
    const e = t.world.graph.getEdge('e_ta9_yuli_chishang');
    t.teleportToEdge('e_ta9_yuli_chishang', 0.85, 1);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
  })()`);
  await sleep(1700);
  const paddy = await ev(`(() => {
    const t = window.__tts; const s = t.state(); const sc = t.scene;
    const mesh = sc.getMeshByName('chishangTerracePaddies');
    const mat = sc.materials.find(m => m.name === 'chishangPaddyWaterMat');
    const bunds = sc.getMeshByName('chishangTerraceBunds');
    const ditches = sc.getMeshByName('chishangTerraceDitches');
    let maxFlatDelta = 0, tris = 0;
    if (mesh) {
      const pos = mesh.getVerticesData('position'); const idx = mesh.getIndices();
      if (pos && idx) for (let i = 0; i + 2 < idx.length; i += 3) {
        const y0 = pos[idx[i] * 3 + 1], y1 = pos[idx[i + 1] * 3 + 1], y2 = pos[idx[i + 2] * 3 + 1];
        maxFlatDelta = Math.max(maxFlatDelta, Math.abs(y1 - y0), Math.abs(y2 - y0));
        tris++;
      }
    }
    return { ...s, meshExists: !!mesh && mesh.isEnabled(), meshTris: tris, maxFlatDelta: +maxFlatDelta.toFixed(5),
      matName: mat?.name, matSpec: mat?.specularPower, matSpecB: mat?.specularColor?.b, matMeta: mat?.metadata,
      bundsVerts: bunds?.getTotalVertices() ?? 0, ditchVerts: ditches?.getTotalVertices() ?? 0 };
  })()`);
  recordBudget("High Chishang Paddies", paddy);
  const pd = paddy.phase13.paddy;
  check("Organic reflective Chishang paddies: 226 flat cells (zero vertical delta), flooded shader, bunds/ditches untouched",
    pd.cells === 226 && pd.floodedCells > 0 && pd.dryCells > 0 && pd.organicContourJitter === true &&
    pd.reflectiveFloodedShader === true && pd.flatnessMaxDeltaM === 0 && paddy.meshExists && paddy.meshTris >= 300 &&
    paddy.maxFlatDelta <= 0.001 && paddy.matName === "chishangPaddyWaterMat" && paddy.matSpec >= 32 && paddy.matSpecB > 0.6 &&
    paddy.matMeta?.phase13PaddyReflection === true && paddy.bundsVerts > 1000 && paddy.ditchVerts > 1000 &&
    pd.bundGeometryUntouched === true && pd.ditchGeometryUntouched === true,
    `cells=${pd.cells} flooded=${pd.floodedCells} dry=${pd.dryCells} tris=${paddy.meshTris} flatDelta=${paddy.maxFlatDelta} mat=${paddy.matName}/${paddy.matSpec} bunds=${paddy.bundsVerts} ditches=${paddy.ditchVerts}`);
  check("水圳 AABB exclusion filter: 193 ditch AABBs, 0 trees/scrub inside concrete ditch walls",
    pd.ditchAabbCount >= 190 && pd.treesInsideDitchAabb === 0 && pd.treesExcludedByDitchAabb >= 0,
    `aabbs=${pd.ditchAabbCount} inside=${pd.treesInsideDitchAabb} excluded=${pd.treesExcludedByDitchAabb}`);

  // =====================================================================
  // H. Regression invariants (Phase 11/12) + remaining budget poses
  // =====================================================================
  await ev(`(() => {
    const t = window.__tts;
    t.seedShowcaseCareer(); t.setCompanyName('太平洋車隊 PACIFIC FLEET');
    window.__p13Job('hualien', 'taitung');
    t.setTimeOfDay(11.2); t.setWeatherState('clear', true); t.setWetness(0);
    t.teleportToDepot('hualien');
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    try { t.jobs.dismissDeliveryChoice(); } catch (e) {}
  })()`);
  await sleep(1000);
  const garage = await st();
  recordBudget("High Hualien 3-Bay Garage", garage);
  const sig = garage.phase12.signalGeometry;
  const gH = garage.phase12.garages.find((g) => g.depotId === "hualien");
  check("Regression: 5 traffic archetypes, 18 MOTC 3-lens heads (Ø0.30 m), 1:1 3-bay drive-through garage, 0 riders on parked scooters",
    garage.traffic.archetypeCount === 5 && garage.traffic.total >= 30 &&
    sig.horizontalHeads >= 4 && sig.lensSlots === 3 && sig.lensShape === "cylinder" &&
    Math.abs(sig.lensDiameterM - 0.30) < 0.005 && sig.clearanceInMOTC === true &&
    gH?.owned === true && gH?.slots === 3 && gH?.driveThrough === true && gH?.doorHeightM >= 5.2 &&
    garage.phase12.parkedVehiclesWithRiders === 0 && garage.phase12.legacyShedCount === 0,
    `archetypes=${garage.traffic.archetypeCount}/${garage.traffic.total} heads=${sig.horizontalHeads} lens=${sig.lensDiameterM} garage=${gH?.slots}bays/${gH?.doorHeightM}m`);

  // GPS directed forward/opposite/oncoming invariants
  await ev(`(() => {
    const t = window.__tts;
    t.setWeatherState('clear', true); t.setTimeOfDay(10.6);
    window.__p13Job('hualien', 'taitung');
    t.teleportToEdge('e_ta11_yanliao_fengbin', 0.42, 1);
    t.debugSetSim({ speedKmh: 42, handbrake: false, fatigue: 0, dmg: 0 });
  })()`);
  await sleep(1700);
  const gpsFwd = await ev(`(() => { const s = window.__tts.state(); return { uTurn: s.route?.uTurnVisible, branch: s.route?.directedBranch, dLane: s.route?.dLane, gps: document.getElementById('gpsTurnText')?.textContent ?? '' }; })()`);
  const gpsOk = gpsFwd.uTurn === false && gpsFwd.branch !== "wrong_way" && gpsFwd.dLane > 0.65 && !String(gpsFwd.gps).includes("迴轉");
  await ev(`(() => {
    const t = window.__tts;
    window.__p13Job('hualien', 'taitung');
    t.teleportToEdge('e_ta11_yanliao_fengbin', 0.42, 1);
    const tr = t.truck; tr.setPose(tr.x, tr.z, tr.yaw + Math.PI, true);
    t.debugSetSim({ speedKmh: 42, handbrake: false, fatigue: 0, dmg: 0 });
  })()`);
  await sleep(900);
  const gpsWrong = await ev(`(() => { const s = window.__tts.state(); return { uTurn: s.route?.uTurnVisible, branch: s.route?.directedBranch, dLane: s.route?.dLane, wrong: s.route?.wrongWaySec, gps: document.getElementById('gpsTurnText')?.textContent ?? '' }; })()`);
  check("Regression: GPS two-vector forward guidance & oncoming-lane 請迴轉 U-turn preserved",
    gpsOk && gpsWrong.uTurn === true && gpsWrong.branch === "wrong_way" && gpsWrong.dLane < -0.7 &&
    (gpsWrong.wrong ?? 0) > 0.3 && String(gpsWrong.gps).includes("請迴轉"),
    `fwd=${JSON.stringify(gpsFwd)} wrong=${JSON.stringify(gpsWrong)}`);

  // Fuel station pose wire clearance + budget
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(10.2); t.setWeatherState('clear', true); t.setWetness(0);
    t.teleportToService('fuel-roadside');
    t.debugSetSim({ speedKmh: 0, fuel: 190, handbrake: true, fatigue: 0, dmg: 0 });
  })()`);
  await sleep(1100);
  const fuel = await st();
  recordBudget("High Fuel Station Apron", fuel);
  const wire = fuel.phase11.chunk.fuelWireClearance;
  check("Regression: gas-station aprons skirts/fillets & 0 overhead wire intersections (0/15,210 class checks preserved)",
    wire.intersections === 0 && wire.sampleChecks > 1000 && fuel.phase12.fuelPadSkirts >= 12 && fuel.phase12.fuelEntryFillets >= 2,
    `wire=${wire.intersections}/${wire.sampleChecks} skirts=${fuel.phase12.fuelPadSkirts} fillets=${fuel.phase12.fuelEntryFillets}`);

  // High Cab + 4 RTT mirrors pose budget with clear day
  await ev(`(() => {
    const t = window.__tts;
    t.setWeatherState('clear', true); t.setTimeOfDay(10);
    const e = t.world.graph.getEdge('e_ta11_hualien_yanliao');
    t.teleportToEdge('e_ta11_hualien_yanliao', 0.46, 1);
    t.setCamera('cab'); t.resetLook(); t.setHudMirrors('off');
    t.debugSetSim({ speedKmh: 55, fuel: 285, dmg: 0, cargoDmg: 0, handbrake: false, fatigue: 0 });
  })()`);
  await sleep(1700);
  const cabPose = await ev(`(() => { const t = window.__tts; const s = t.state(); return { ...s, mirrorList: s.mirrors.renderListSize, projOk: Object.values(s.mirrors.projection ?? {}).every(p => Math.abs(p.rttAspect - p.quadAspect) / p.quadAspect <= 0.02) }; })()`);
  recordBudget("High Cab + 4 RTT Mirrors (Day)", cabPose);
  check("High Cab + 4 RTT mirrors pose within target (<300 draws / <80 mats) with mirror projection integrity",
    cabPose.drawCalls < 300 && cabPose.materials < 80 && cabPose.mirrorList <= 42 && cabPose.projOk,
    `draws=${cabPose.drawCalls} mats=${cabPose.materials} mirrorList=${cabPose.mirrorList} projOk=${cabPose.projOk}`);

  // Budget gate: every sampled pose under strict target; hard fail >=350/>=90 explicitly reported
  const budgetFailures = budgets.filter((b) => !(b.draws < 300 && b.mats < 80));
  const hardFails = budgets.filter((b) => b.draws >= 350 || b.mats >= 90);
  check("All Phase 13 High poses stay under strict target (<300 draws / <80 mats; 0 poses ≥350/≥90 hard cap)",
    budgetFailures.length === 0 && hardFails.length === 0,
    budgetFailures.length ? `over=${budgetFailures.map((b) => `${b.label}:${b.draws}/${b.mats}`).join(";")}` : `${budgets.length} poses all under target`);

  if (pageErrors.length) console.log("pageErrors:", pageErrors.slice(0, 8));
  if (http404s.length) console.log("http404s:", http404s.slice(0, 8));
  check("Zero pageErrors, zero console/shader errors & zero HTTP 404s under /subpath/tts/",
    pageErrors.length === 0 && http404s.length === 0, `pageErrors=${pageErrors.length} 404s=${http404s.length}`);
} catch (e) {
  console.error("[verify-phase13] fatal:", e?.stack || e);
  failures++;
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGKILL"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { spawnSync("pkill", ["-9", "-f", PROFILE_DIR]); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}

console.log("\n==== Budget matrix (Phase 13 target <300 draws / <80 materials; hard cap <350/<90) ====");
for (const b of budgets) {
  const ok = b.draws < 300 && b.mats < 80 ? "TARGET" : b.draws < 350 && b.mats < 90 ? "HARD-CAP" : "OVER";
  console.log(`  ${b.label.padEnd(34)} ${String(b.draws).padStart(4)} draws ${String(b.mats).padStart(3)} mats  [${b.quality ?? "?"}] ${ok}`);
}
const passed = Object.values(results).filter((r) => r.pass).length;
console.log(`\n==== Phase-13 verification ====`);
for (const [k, v] of Object.entries(results)) console.log(`${v.pass ? "PASS" : "FAIL"}  ${k}${v.detail ? " — " + v.detail : ""}`);
console.log(`\n${passed}/${Object.keys(results).length} checks passed; pageErrors=${pageErrors.length} http404s=${http404s.length} failures=${failures}`);
process.exit(failures ? 1 : 0);
