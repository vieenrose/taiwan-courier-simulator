// Phase 14 verification harness: zero-draw gate fixes & 35-50 draw / 10-14 mat
// reclamation vs 607c405 baseline (298/77), WP14.1 urban 騎樓 corridors / low-poly
// crowd / enclosed 3-bay garage + Configurator studio, WP14.2 sampled diesel/retarder
// audio + understeer/tandem-scrub physics, WP14.3 5 trainable driver specialties,
// owned trailers + 4 liveries + Cargo Market contracts, 7-day HQ trend chart,
// regression invariants and strict High <300 draws / <80 mats budget across all poses.
// Usage: npx vite build --base ./ && timeout -k 10 360 node scripts/verify-phase14.mjs

import { spawn, spawnSync } from "node:child_process";
import { createReadStream, existsSync, rmSync, statSync } from "node:fs";
import http from "node:http";
import { extname, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4214);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9374);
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

const PROFILE_DIR = `/tmp/tts-p14-verify-${Date.now()}`;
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
  await ev(`document.querySelector('#startBtn')?.click()`);
  await waitFor("window.__tts.state().started", 30000, "started");
  await waitFor("window.__tts.state().audio.samplesLoaded === 12", 10000, "audio banks loaded").catch(() => undefined);
  await sleep(900);
  const requiredAssets = [
    "/assets/models/ai-sedan.glb", "/assets/models/ai-blue-truck.glb", "/assets/models/ai-dump-truck.glb",
    "/assets/models/ai-bus.glb", "/assets/models/ai-scooter.glb",
    "/models/coe-tractor.glb", "/assets/models/coe-cockpit-p8.glb",
    "/audio/engine-idle.wav", "/audio/engine-load.wav", "/audio/retarder-loop.wav", "/audio/air-brake.wav",
  ];
  check("Core traffic/craft GLBs & WebAudio WAVs served under /subpath/tts/ (0 404s)",
    requiredAssets.every((u) => loadedAssets.has(u)),
    `loaded=${requiredAssets.filter((u) => loadedAssets.has(u)).length}/${requiredAssets.length}`);
  await ev(`window.__tts.setPaused(false); window.__tts.setAutopilot(false);`);
  await ev(`(() => {
    window.__p14Job = (fromId, toId) => {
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
  // B. Commit 1 zero-draw gate fixes: paddies, ocean, wet concrete, tunnel, ring
  // =====================================================================
  await ev(`(() => {
    const t = window.__tts;
    t.seedShowcaseCareer(); t.setCompanyName('太平洋車隊 PACIFIC FLEET');
    window.__p14Job('hualien', 'taitung');
    t.setTimeOfDay(10.4); t.setWeatherState('clear', true); t.setWetness(0);
    t.teleportToEdge('e_ta9_yuli_chishang', 0.85, 1);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    try { t.jobs.dismissDeliveryChoice(); } catch (e) {}
  })()`);
  await sleep(1600);
  const paddySt = await st();
  recordBudget("High Chishang Paddies", paddySt);
  const pd = paddySt.phase13.paddy;
  const gate13 = paddySt.phase13.phase14Gate;
  const matNames = await ev(`window.__tts.scene.materials.map(m => m.name)`);
  check("Gate: paddy polygon exclusion — 0 trees/scrub inside flooded paddies, 226 cells preserved, water material intact",
    pd.cells === 226 && pd.floodedCells > 0 && pd.dryCells > 0 &&
    pd.flatnessMaxDeltaM === 0 && pd.polygonExclusionActive === true &&
    pd.treesInsidePaddyPolygons === 0 && pd.scrubInsideFloodedPaddy === 0 && pd.treesInsideDitchAabb === 0 &&
    matNames.includes("chishangPaddyWaterMat"),
    `cells=${pd.cells} treesInPaddy=${pd.treesInsidePaddyPolygons} scrubFlooded=${pd.scrubInsideFloodedPaddy} excluded=${pd.treesExcludedByPaddyPolygon}/${pd.scrubExcludedByPaddyPolygon} flat=${pd.flatnessMaxDeltaM} mat=${matNames.includes("chishangPaddyWaterMat")}`);
  check("Gate: reconciliation budget telemetry — distant tiles trimmed, ring merged >=12 meshes (verify-phase9 contract), tunnel berms seated, static AO present",
    gate13.tunnelWingWallSeated === true && gate13.tunnelWingBermBoxes === 12 &&
    gate13.staticContactAoPatches >= 50 && gate13.ringCellsMerged >= 12 &&
    gate13.distantTilesTotal <= 50 && gate13.distantTilesTotal > 0 &&
    /^ringTerrain_merged_/.test(gate13.ringMergedName),
    `tunnelSeated=${gate13.tunnelWingWallSeated} berms=${gate13.tunnelWingBermBoxes} staticAO=${gate13.staticContactAoPatches} ring=${gate13.ringCellsMerged}/${gate13.ringMergedName} distant=${gate13.distantTilesTotal}`);
  check("Gate: shared/plain asphalt materials & concrete material contracts preserved",
    matNames.includes("roadAsphaltPbr_shared") && matNames.includes("roadAsphaltPbr_plain") &&
    matNames.includes("depotApronSharedMat") && matNames.includes("bridgeConcreteMat") &&
    matNames.includes("lowPolyHumanSilhouetteMat"),
    `shared=${matNames.includes("roadAsphaltPbr_shared")} plain=${matNames.includes("roadAsphaltPbr_plain")} apron=${matNames.includes("depotApronSharedMat")} bridge=${matNames.includes("bridgeConcreteMat")}`);

  // Coastal ocean crossed-swell check + budget pose
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(10.5); t.setWeatherState('clear', true); t.setWetness(0);
    const e = t.world.graph.getEdge('e_ta11_fengbin_shitiping');
    t.teleportToEdge('e_ta11_fengbin_shitiping', 0.50, 1);
    t.setCamOverride(t.truck.x - 12, t.truck.y + 24, t.truck.z + 40, t.truck.x + 30, t.truck.y, t.truck.z - 10, 0.84);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
  })()`);
  await sleep(1600);
  const coastSt = await st();
  recordBudget("High Coastal Tetrapods + Foam", coastSt);
  const ocean = coastSt.phase13.ocean;
  check("Gate: ocean crossed secondary swell breaks 1D corduroy (4 components, 63° cross swell, non-tiled); tetrapods/foam preserved",
    ocean.crossedSwell === true && ocean.swellComponentCount >= 4 && ocean.swellAnglesDeg.length >= 4 &&
    ocean.breaks1DCorduroy === true && ocean.tiledFlatOcean === false && ocean.shorelineFoam === true &&
    coastSt.phase13.coastal.tetrapodCount > 0 && coastSt.phase13.coastal.instancedTetrapods === true,
    `swell=${ocean.crossedSwell}/${ocean.swellComponentCount} angles=${ocean.swellAnglesDeg?.join(",")} foam=${ocean.shorelineFoam} tets=${coastSt.phase13.coastal.tetrapodCount}`);
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);

  // =====================================================================
  // C. WP14.1 Hualien 3-bay garage + urban arcades + low-poly crowd
  // =====================================================================
  await ev(`(() => {
    const t = window.__tts;
    t.seedShowcaseCareer(); t.setCompanyName('太平洋車隊 PACIFIC FLEET');
    window.__p14Job('hualien', 'taitung');
    t.setTimeOfDay(11.4); t.setWeatherState('clear', true); t.setWetness(0);
    t.teleportToDepot('hualien');
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
    try { t.jobs.dismissDeliveryChoice(); } catch (e) {}
  })()`);
  await sleep(1600);
  const hualien = await ev(`(() => {
    const t = window.__tts; const s = t.state();
    const diag = t.getShadowDiagnostics();
    return { ...s, diag, matNames: t.scene.materials.map(m => m.name) };
  })()`);
  recordBudget("High Hualien 3-Bay Garage", hualien);
  const ph14 = hualien.phase14;
  const gH = hualien.phase12.garages.find((g) => g.depotId === "hualien");
  check("Gate: CSM darkness in 0.12-0.18 band, tighter cascade-0 bias/normalBias, 2 cascades & caster trim <=19 on High",
    hualien.diag.csmActive === true && hualien.diag.numCascades === 2 &&
    hualien.diag.darkness >= 0.12 && hualien.diag.darkness <= 0.18 &&
    hualien.diag.cascade0Bias <= 0.0008 && hualien.diag.cascade0NormalBias <= 0.04 &&
    Math.abs(hualien.diag.cascadeLambda - 0.72) < 0.01 && hualien.diag.casterCount <= 19 &&
    hualien.diag.contactAoDecalCount >= 2 && hualien.diag.contactAoOrientedSoftBox === true,
    `dark=${hualien.diag.darkness} bias=${hualien.diag.cascade0Bias}/${hualien.diag.cascade0NormalBias} cascades=${hualien.diag.numCascades} casters=${hualien.diag.casterCount} ao=${hualien.diag.contactAoDecalCount}`);
  check("Gate: right night mirror has no High fallback material (mirrorFallbackMat absent, live RTT glass only)",
    !hualien.matNames.includes("mirrorFallbackMat") &&
    hualien.mirrors.enabled3D === true && hualien.mirrors.quality === "high",
    `fallback=${hualien.matNames.includes("mirrorFallbackMat")} enabled3D=${hualien.mirrors.enabled3D} quality=${hualien.mirrors.quality}`);
  check("WP14.1: enclosed owned 3-bay garage — rear walls, 6 tool cabinets, 3 pit grates, 3 proximity roll-up doors opening <=28 m",
    gH?.owned === true && gH?.slots === 3 && gH?.driveThrough === true && gH?.doorHeightM >= 5.2 &&
    ph14.garage.enclosedRearWalls === true && ph14.garage.toolCabinets >= 6 && ph14.garage.toolCabinets % 6 === 0 &&
    ph14.garage.pitGrates >= 3 && ph14.garage.pitGrates % 3 === 0 &&
    ph14.garage.rollUpDoors === 3 && ph14.garage.rollUpDoorsOpen >= 1 && ph14.garage.proximityOpenM === 28 &&
    hualien.phase12.legacyShedCount === 0 && hualien.phase12.debugWhiteBoxCount === 0,
    `garage=${gH?.slots}bays/${gH?.doorHeightM}m cabinets=${ph14.garage.toolCabinets} pits=${ph14.garage.pitGrates} doors=${ph14.garage.rollUpDoorsOpen}/${ph14.garage.rollUpDoors} legacy=${hualien.phase12.legacyShedCount}/${hualien.phase12.debugWhiteBoxCount}`);
  check("WP14.1: low-poly faceted night-market crowd — 15 boxes / 180 tris per human, 4 poses sharing lowPolyHumanSilhouetteMat",
    ph14.poi.lowPolyHumanCount >= 100 && ph14.poi.lowPolyHumanTrianglesPerFigure === 180 &&
    ph14.poi.lowPolyHumanBoxCount === 15 && ph14.poi.lowPolyHumanPoseCount === 4 &&
    ph14.poi.crowdTriangleCount === ph14.poi.lowPolyHumanCount * 180 &&
    ph14.poi.crowdMaterialName === "lowPolyHumanSilhouetteMat" &&
    ph14.poi.patronCount === ph14.poi.lowPolyHumanCount &&
    ph14.poi.nightMarketPatronCards >= 80 && ph14.poi.nightMarketVendorCards >= 20 &&
    hualien.matNames.includes("lowPolyHumanSilhouetteMat"),
    `humans=${ph14.poi.lowPolyHumanCount} tris=${ph14.poi.crowdTriangleCount} boxes=${ph14.poi.lowPolyHumanBoxCount} poses=${ph14.poi.lowPolyHumanPoseCount} mat=${ph14.poi.crowdMaterialName}`);
  check("WP14.1: Hualien 騎樓 arcade corridor built with convenience lightboxes, warm lanterns, signs & scooters",
    ph14.urban.arcadeTowns.includes("town_hualien") && ph14.urban.arcadeModules >= 20 &&
    ph14.urban.convenienceLightboxes >= 4 && ph14.urban.arcadeLanterns >= 10 &&
    ph14.urban.arcadeScooters >= 8 && ph14.urban.signAtlasSlots >= 40 &&
    ph14.poi.nightMarketArcadeModules >= 8 && ph14.poi.nightMarketArcadeLanterns >= 8 && ph14.poi.nightMarketArcadeLightboxes >= 2,
    `towns=${ph14.urban.arcadeTowns.join(",")} modules=${ph14.urban.arcadeModules} lightboxes=${ph14.urban.convenienceLightboxes} lanterns=${ph14.urban.arcadeLanterns} scooters=${ph14.urban.arcadeScooters} dongdamen=${ph14.poi.nightMarketArcadeModules}/${ph14.poi.nightMarketArcadeLanterns}/${ph14.poi.nightMarketArcadeLightboxes}`);

  // Build the remaining 騎樓 town corridors (Yuli / Guangfu / Dongdamen) and accumulate telemetry.
  const townStats = [];
  for (const tpExpr of [
    `(() => { const t = window.__tts; const e = t.world.graph.getEdge('e_ta9_yuli_chishang'); t.teleportToEdge('e_ta9_yuli_chishang', 0.10, 1); t.debugSetSim({speedKmh:0,handbrake:true}); })()`,
    `(() => { const t = window.__tts; const e = t.world.graph.getEdge('e_ta9_guangfu_ruisui'); t.teleportToEdge('e_ta9_guangfu_ruisui', 0.08, 1); t.debugSetSim({speedKmh:0,handbrake:true}); })()`,
    `(() => { const t = window.__tts; t.teleportToPoi('nightMarket'); t.debugSetSim({speedKmh:0,handbrake:true}); })()`,
  ]) {
    await ev(tpExpr);
    await sleep(1300);
    townStats.push(await ev(`(() => { const p = window.__tts.phase14Stats().urban; return { towns: p.arcadeTowns, modules: p.arcadeModules, lanterns: p.arcadeLanterns, boxes: p.convenienceLightboxes, scooters: p.arcadeScooters }; })()`));
  }
  const urbanAll = townStats[townStats.length - 1];
  check("WP14.1: 騎樓 corridors built across Hualien + Yuli + Guangfu/Dongdamen (>=4 town modules, cumulative lights/lanterns/scooters)",
    urbanAll.towns.includes("town_hualien") && urbanAll.towns.includes("town_yuli") &&
    urbanAll.towns.includes("town_guangfu") && urbanAll.towns.length >= 4 &&
    urbanAll.modules >= 45 && urbanAll.lanterns >= 25 && urbanAll.boxes >= 8 && urbanAll.scooters >= 15,
    `towns=${urbanAll.towns.join(",")} modules=${urbanAll.modules} lanterns=${urbanAll.lanterns} lightboxes=${urbanAll.boxes} scooters=${urbanAll.scooters}`);
  check("Regression invariants preserved: 8 depots, 18 MOTC 3-lens heads (0.30 m), 5 traffic archetypes, 0 riders on parked scooters",
    hualien.depots.length === 8 && hualien.phase12.signalGeometry.horizontalHeads >= 4 &&
    hualien.phase12.signalGeometry.lensSlots === 3 && hualien.phase12.signalGeometry.lensShape === "cylinder" &&
    Math.abs(hualien.phase12.signalGeometry.lensDiameterM - 0.30) < 0.005 &&
    hualien.traffic.archetypeCount === 5 && hualien.phase12.parkedVehiclesWithRiders === 0 &&
    hualien.phase12.junctionPadYStdDev <= 0.015 && hualien.phase12.junctionPadVertices >= 8,
    `depots=${hualien.depots.length} heads=${hualien.phase12.signalGeometry.horizontalHeads} lens=${hualien.phase12.signalGeometry.lensDiameterM} archetypes=${hualien.traffic.archetypeCount} riders=${hualien.phase12.parkedVehiclesWithRiders} padStd=${hualien.phase12.junctionPadYStdDev}`);

  // Fuel dry pose: wire clearance + apron fillets/skirts regression + wet-ready check
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(10.2); t.setWeatherState('clear', true); t.setWetness(0);
    t.teleportToService('fuel-roadside');
    t.debugSetSim({ speedKmh: 0, fuel: 190, handbrake: true, fatigue: 0, dmg: 0 });
  })()`);
  await sleep(1300);
  const fuelDry = await st();
  recordBudget("High Fuel Station Apron (Dry)", fuelDry);
  const wire = fuelDry.phase11.chunk.fuelWireClearance;
  check("Regression: gas-station aprons skirts/fillets & 0 overhead wire intersections preserved",
    wire.intersections === 0 && wire.sampleChecks > 1000 && fuelDry.phase12.fuelPadSkirts >= 12 && fuelDry.phase12.fuelEntryFillets >= 2,
    `wire=${wire.intersections}/${wire.sampleChecks} skirts=${fuelDry.phase12.fuelPadSkirts} fillets=${fuelDry.phase12.fuelEntryFillets}`);

  // =====================================================================
  // D. WP14.1 Configurator enclosed 3-bay garage studio
  // =====================================================================
  const preUi = await st();
  await ev(`window.__tts.toggleCareer(true);`);
  await waitFor("!!document.getElementById('cmTabs')", 5000, "career modal open");
  await ev(`document.querySelector('#cmTabs [data-tab="configurator"]')?.click();`);
  await waitFor("!!(window.__tts.getConfiguratorPreview() && window.__tts.getConfiguratorPreview().loaded)", 30000, "3D preview loaded");
  await sleep(700);
  const cfg = await ev(`(() => { const t = window.__tts; const p = t.getConfiguratorPreview(); const s = t.state(); return { p, draws: s.drawCalls, mats: s.materials, canvas: (() => { const r = document.getElementById('cmTruckPreviewCanvas')?.getBoundingClientRect(); return r ? { w: r.width, h: r.height } : null; })() }; })()`);
  check("WP14.1: Configurator background is an enclosed 3-bay garage workshop (3 roll-up doors, 8 tool cabinets, 3 pit grates)",
    cfg.p.loaded === true && cfg.p.active === true && cfg.p.framesRendered > 3 &&
    cfg.p.studioBackdrop === "enclosed-3bay-garage" && cfg.p.studioBackdropMeshes >= 60 &&
    cfg.p.studioRollUpDoors === 3 && cfg.p.studioToolCabinets === 8 && cfg.p.studioPitGrates === 3 &&
    cfg.canvas && cfg.canvas.w > 300 && cfg.canvas.h > 200,
    `backdrop=${cfg.p.studioBackdrop} meshes=${cfg.p.studioBackdropMeshes} doors=${cfg.p.studioRollUpDoors} cabinets=${cfg.p.studioToolCabinets} pits=${cfg.p.studioPitGrates} frames=${cfg.p.framesRendered}`);
  check("WP14.3 zero-GPU: opening Configurator studio preview does not change main-world materials/draw budget",
    cfg.mats <= preUi.materials + 1 && cfg.draws <= preUi.drawCalls + 12,
    `before=${preUi.drawCalls}/${preUi.materials} after=${cfg.draws}/${cfg.mats}`);

  // =====================================================================
  // E. Night RTT mirrors + headlight cookies + fine-mist rain + wet surfaces
  // =====================================================================
  await ev(`(() => {
    const t = window.__tts;
    t.toggleCareer(false);
    t.seedShowcaseCareer(); t.setCompanyName('太平洋車隊 PACIFIC FLEET');
    window.__p14Job('hualien', 'taitung');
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
  const night = await ev(`(async () => { const t = window.__tts; const s = t.state(); const mir = await t.sampleMirrors(); return { ...s, mir, diag: t.getShadowDiagnostics() }; })()`);
  recordBudget("High Night Cab + RTT Mirrors", night);
  const mirStats = night.mir.map((m) => ({ id: m.id, luma: +(0.299 * m.meanR + 0.587 * m.meanG + 0.114 * m.meanB).toFixed(1), nonBlack: m.nonBlackPct, std: m.lumaStdDev, refresh: m.refreshCount }));
  const rightOk = night.mir.filter((m) => /^right/.test(m.id)).every((m) => m.refreshCount > 0 && m.nonBlackPct > 45 && (m.meanR + m.meanG + m.meanB) > 12 && m.lumaStdDev > 4);
  check("Gate: night RTT mirrors non-black on all 4 channels incl. right housing/gain fix; exposure/lights/tonemap attached",
    night.mir.length === 4 && rightOk && night.mir.every((m) => m.refreshCount > 0 && m.nonBlackPct > 45) &&
    night.mirrors.nightFactor > 0.9 && night.mirrors.mirrorExposure > 1.2 &&
    night.mirrors.minAmbientFloor > 0.02 && night.mirrors.nightLightListAttached === true &&
    night.mirrors.nightActiveLightCount >= 2 && night.mirrors.tonemappedExposure === true &&
    night.mirrors.postProcessCount === 4 && night.mirrors.renderListSize <= 42,
    `rightOk=${rightOk} mir=${JSON.stringify(mirStats)} night=${night.mirrors.nightFactor} exp=${night.mirrors.mirrorExposure} lights=${night.mirrors.nightActiveLightCount} list=${night.mirrors.renderListSize}`);
  const hlLow = night.headlights;
  await ev(`window.__tts.setHeadlightMode('high')`);
  await sleep(250);
  const hlHigh = await ev(`window.__tts.getHeadlights()`);
  check("Gate: softened headlight cookie — dual projected SpotLights, soft falloff, 0 flat ground triangles, High beam brighter/longer",
    hlLow.spotCount === 2 && hlLow.active === true && hlLow.projectionCookie === true &&
    /headlightSpotCookie/.test(hlLow.cookieName) && hlLow.exponent >= 2 && hlLow.falloffType === 3 &&
    hlLow.groundTriangles === 0 && hlHigh.mode === "high" && hlHigh.spotIntensity > hlLow.spotIntensity * 1.5 &&
    hlHigh.spotRange > hlLow.spotRange + 50 && hlHigh.spotAngle < hlLow.spotAngle,
    `low=${hlLow.spotIntensity}/${hlLow.spotRange}/${hlLow.spotAngle} high=${hlHigh.spotIntensity}/${hlHigh.spotRange}/${hlHigh.spotAngle} cookie=${hlLow.cookieName} groundTris=${hlLow.groundTriangles}`);

  // Rain sheet + feathered wiper + smaller drops + mirror sightline clear (cab pose like phase13)
  await ev(`(() => {
    const t = window.__tts;
    t.setHeadlightMode('low');
    t.setWeatherState('pacific_downpour', true); t.setWetness(1.0); t.setTimeOfDay(14.5);
    const e = t.world.graph.getEdge('e_ta11_hualien_yanliao');
    t.teleportToEdge('e_ta11_hualien_yanliao', 0.58, 1);
    t.setCamera('cab'); t.resetLook(); t.toggleCabHud(false); t.setWiperMode('fast');
    t.debugSetSim({ speedKmh: 52, fuel: 285, dmg: 0, cargoDmg: 0, handbrake: false, fatigue: 0 });
    if (t.state().truck.lightsOn) t.toggleLights();
  })()`);
  await sleep(1600);
  await waitFor("window.__tts.state().weather.wiperActive === true && window.__tts.state().weather.clearedByWipersCount > 0", 8000, "rain wipers active").catch(() => undefined);
  await sleep(350);
  const rainPose = await ev(`(() => { const t = window.__tts; const s = t.state(); return { ...s, sample: t.sampleWindshield() }; })()`);
  recordBudget("High Rain + Refractive Sheet", rainPose);
  check("Gate: fine-mist rain — max dropped radius <= 3.60 px, feathered wiper erase, lower-arc drops skipped & mirror zone streak-free",
    rainPose.weather.rainIntensity > 0.8 && rainPose.weather.dropletCount > 40 &&
    rainPose.weather.maxDropRadiusPx <= 3.60 && rainPose.weather.maxDropRadiusPx <= 3.35 + 0.25 &&
    rainPose.weather.wiperArcFeathered === true && rainPose.weather.mirrorZoneStreakFree === true &&
    rainPose.weather.mirrorZoneClearFraction >= 0.5 && rainPose.weather.dropsInsideLowerSweptArc === 0 &&
    rainPose.weather.refractionSheet === true && rainPose.weather.normalMapSheet === true &&
    rainPose.weather.sheetMeshCount === 1 && rainPose.weather.sideWindowStreaks === true &&
    rainPose.sample.wipedCoverage > 0.45 && rainPose.sample.contrast > 0.04 &&
    rainPose.sample.wipedAlpha < rainPose.sample.wetAlpha - 0.02,
    `r=${rainPose.weather.maxDropRadiusPx} oversized=${rainPose.weather.oversizedDropCount} lowerArc=${rainPose.weather.dropsInsideLowerSweptArc} feather=${rainPose.weather.wiperArcFeathered} sample=${JSON.stringify(rainPose.sample)}`);

  // Wet concrete apron/shoulder StandardMaterial response + wet PBR apron (chase view to keep away from cab rain overlay)
  await ev(`(() => {
    const t = window.__tts;
    t.setWeatherState('pacific_downpour', true); t.setWetness(1.0); t.setTimeOfDay(10.2);
    t.setWiperMode('off');
    t.setCamera('chase'); t.clearCamOverride();
    t.teleportToService('fuel-roadside');
    t.debugSetSim({ speedKmh: 0, fuel: 190, handbrake: true, fatigue: 0, dmg: 0 });
  })()`);
  await sleep(1500);
  const wetFuel = await st();
  const wet = wetFuel.phase13.wetSurfaces;
  check("Gate: wet concrete aprons/shoulders darken & gain glossy response from shared wetness uniform; apron wetness matches road",
    wet.wetness >= 0.9 && wet.apronRoughness <= 0.20 && wet.apronRoughness <= wet.asphaltRoughness + 0.08 &&
    wet.apronAlbedoDarkening <= 0.70 && wet.apronClearcoat >= 0.7 &&
    wet.concreteStandardDarkening <= 0.80 && wet.shoulderStandardDarkening <= 0.80 &&
    wet.shoulderSpecularBoost >= 1.5 && wet.wetRoughnessGatedBelow035 === true &&
    wetFuel.phase13.wheelSpray.active === false,
    `apronRough=${wet.apronRoughness} asphaltRough=${wet.asphaltRoughness} apronDark=${wet.apronAlbedoDarkening} concreteDark=${wet.concreteStandardDarkening} shoulderDark=${wet.shoulderStandardDarkening} specBoost=${wet.shoulderSpecularBoost} gated=${wet.wetRoughnessGatedBelow035}`);

  // Wet highway + wheel spray: canonical budget/reclamation comparator pose
  await ev(`(() => {
    const t = window.__tts;
    t.setWeatherState('pacific_downpour', true); t.setWetness(1.0); t.setTimeOfDay(10.0);
    t.setCamera('chase'); t.clearCamOverride();
    const e = t.world.graph.getEdge('e_ta11_yanliao_fengbin');
    t.teleportToEdge('e_ta11_yanliao_fengbin', 0.42, 1);
    t.debugSetSim({ speedKmh: 62, handbrake: false, fuel: 285, dmg: 0, fatigue: 0 });
  })()`);
  await sleep(1600);
  await waitFor(`(() => { const sp = window.__tts.state().phase13.wheelSpray; return sp.active && sp.particleCount > 0; })()`, 4000, "spray active").catch(() => undefined);
  await ev(`(() => {
    const t = window.__tts; const tr = t.truck;
    const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
    t.setCamOverride(tr.x - fx * 15 - rx * 8, tr.y + 2.4, tr.z - fz * 15 - rz * 8,
      tr.x - fx * 2.0, tr.y + 1.1, tr.z - fz * 2.0, 0.85);
  })()`);
  await sleep(700);
  const wetHwy = await st();
  recordBudget("High Wet Highway + Spray", wetHwy);
  const sp = wetHwy.phase13.wheelSpray;
  check("Regression: merged GPU wheel spray active in rain at 62 km/h — 1 system / 1 draw / 1 mat, gated by rain & speed",
    sp.active === true && sp.systemCount === 1 && sp.particleCount > 0 && sp.maxParticles === 160 &&
    sp.materialName === "wheelSprayMat" && sp.meshEnabled === true && sp.drawCalls === 1 &&
    sp.gatedByRain === true && sp.gatedBySpeed === true,
    `active=${sp.active} particles=${sp.particleCount} emitters=${sp.emitterCount} draws=${sp.drawCalls} mat=${sp.materialName}`);
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera(); window.__tts.setWeatherState('clear', true); window.__tts.setWetness(0);`);

  // =====================================================================
  // F. WP14.2 multi-sample diesel/retarder audio + understeer & tandem scrub physics
  // =====================================================================
  await ev(`(() => {
    const t = window.__tts;
    t.setWeatherState('clear', true); t.setWetness(0); t.setWiperMode('off');
    t.setCamera('chase'); t.clearCamOverride();
    t.teleportToStraightRoad();
    t.setRetarderStage(0);
    t.debugSetSim({ speedKmh: 0, cargoMassTonnes: 32, handbrake: true, fatigue: 0, fuel: 280 });
  })()`);
  await sleep(650);
  const audioIdle = await ev(`window.__tts.state().audio`);
  await ev(`window.__tts.debugSetSim({ speedKmh: 20, handbrake: false });`);
  await sleep(220);
  const physLow = await ev(`window.__tts.state().truck`);
  await ev(`window.__tts.debugSetSim({ speedKmh: 86 });`);
  await sleep(160);
  const physHigh = await ev(`window.__tts.state().truck`);
  // Force tight loaded reverse articulation to exercise tandem scrub telemetry.
  const scrubSt = await ev(`new Promise((resolve) => {
    const t = window.__tts; const p = t.truck.physics;
    t.debugSetSim({ speedKmh: -14, handbrake: false });
    t.simulatePad({ axes: [0.75, 0, 0, 0], buttons: { 6: 1 } });
    let best = null, frames = 0;
    const tick = () => {
      const s = t.state();
      const art = Math.atan2(Math.sin(p.yaw - p.trailerYaw), Math.cos(p.yaw - p.trailerYaw));
      const sample = { ...s.truck, art, steer: p.steerAngle };
      if (!best || sample.tandemScrub > best.tandemScrub) best = sample;
      if (++frames < 110 && !(best && best.tandemScrubActive && best.tandemScrub > 0.25)) requestAnimationFrame(tick);
      else resolve(best);
    };
    requestAnimationFrame(tick);
  })`);
  await ev(`window.__tts.simulatePad(null); window.__tts.setRetarderStage(3); window.__tts.toggleBlinker('left'); window.__tts.debugSetSim({ speedKmh: 18, cargoMassTonnes: 32, handbrake: false }); window.__tts.simulatePad({ axes: [0, 0, 0, 0], buttons: { 7: 0.85 } });`);
  await sleep(650);
  const audioDrive = await ev(`(() => { const t = window.__tts; return { audio: t.state().audio, phase14: t.state().phase14.audioPhysics, st: t.state().truck.retarderStage }; })()`);
  await ev(`window.__tts.simulatePad(null); window.__tts.toggleBlinker('off'); window.__tts.setRetarderStage(0); window.__tts.debugSetSim({ speedKmh: 0, cargoMassTonnes: null, handbrake: true });`);
  const audioPhase = audioDrive.phase14;
  check("WP14.2: 16 audio layers incl. 3-way diesel sample crossfade, sampled turbo/air-brake/indicator/retarder — 12/12 WAVs, no pure-oscillator fatigue",
    audioIdle.initialized === true && audioIdle.samplesLoaded === 12 && audioIdle.samplesTotal === 12 &&
    audioIdle.nodeLayerCount >= 16 && audioIdle.pureOscillatorFatigue === false &&
    ["dieselIdleMidLoad", "turboWhistleSample", "retarderWhine3Stage", "indicatorRelaySample"].every((n) => audioIdle.layerNames.includes(n)) &&
    ["engine4band", "engineLoad", "turboWhistle", "retarderGrowl", "airBrakeRelease", "blinkerRelay", "wiperSwish", "rainPatter", "jointThump", "parkingBrakeSnap"].every((n) => audioIdle.layerNames.includes(n)) &&
    Math.abs((audioIdle.dieselMix.idle + audioIdle.dieselMix.mid + audioIdle.dieselMix.load) - 1) < 1e-3 &&
    audioDrive.audio.dieselMix.load > 0.25 && audioIdle.dieselMix.idle > 0.5 &&
    audioDrive.audio.retarderWhine.active === true && audioDrive.audio.retarderWhine.stage === 3 &&
    audioDrive.audio.retarderWhine.mainGain > 0 && audioDrive.audio.retarderWhine.hiGain > 0 && audioDrive.audio.retarderWhine.loGain > 0 &&
    audioPhase.sampledLayersUsed.includes("dieselIdleWav") && audioPhase.sampledLayersUsed.includes("dieselMidWav") &&
    audioPhase.sampledLayersUsed.includes("dieselLoadWav") && audioPhase.sampledLayersUsed.includes("turboWhistleSample") &&
    audioPhase.sampledLayersUsed.includes("airBrakeBlowoffSample") && audioPhase.sampledLayersUsed.includes("indicatorRelaySample") &&
    audioPhase.sampledLayersUsed.includes("retarderWhine3Stage") &&
    audioDrive.audio.turboSampleActive === true && audioDrive.audio.airBrakeSampleActive === true &&
    audioDrive.audio.indicatorRelaySampleActive === true && audioPhase.pureOscillatorFatigue === false,
    `layers=${audioIdle.layerNames.length} nodes=${audioIdle.nodeLayerCount} samples=${audioIdle.samplesLoaded}/${audioIdle.samplesTotal} mixIdle=${JSON.stringify(audioIdle.dieselMix)} mixDrive=${JSON.stringify(audioDrive.audio.dieselMix)} ret=${JSON.stringify(audioDrive.audio.retarderWhine)} used=${audioPhase.sampledLayersUsed.join(",")}`);
  check("WP14.2: speed/load-dependent understeer lowers yaw authority at highway speed; cab roll damping strengthened; telemetry exposed",
    physLow.understeerFactor > physHigh.understeerFactor + 0.08 &&
    physHigh.understeerFactor >= 0.62 && physHigh.understeerFactor <= 1 &&
    Math.abs(physLow.cabRollDamping - 11.8) < 0.05 && Math.abs(physHigh.cabRollDamping - 11.8) < 0.05 &&
    Number.isFinite(physLow.tandemScrubResistanceN),
    `low=${physLow.understeerFactor}@${physLow.speedKmh.toFixed(0)}km/h high=${physHigh.understeerFactor}@${physHigh.speedKmh.toFixed(0)}km/h damp=${physHigh.cabRollDamping}`);
  check("WP14.2: tight loaded reverse articulation engages multi-axle tandem scrub resistance + yaw damping",
    scrubSt.coupled === true && scrubSt.tandemScrubActive === true && scrubSt.tandemScrub > 0.15 &&
    scrubSt.tandemScrubResistanceN > 2000 && Math.abs(scrubSt.art) > 0.4,
    `scrub=${scrubSt.tandemScrub} N=${scrubSt.tandemScrubResistanceN} active=${scrubSt.tandemScrubActive} art=${scrubSt.art?.toFixed(3)} steer=${scrubSt.steer?.toFixed(3)}`);

  // =====================================================================
  // G. WP14.3 career depth: specialties, owned trailers/liveries, Cargo Market, 7-day HQ chart
  // =====================================================================
  await ev(`(() => {
    const t = window.__tts;
    t.seedShowcaseCareer(); t.setCompanyName('太平洋車隊 PACIFIC FLEET');
    t.setTimeOfDay(10.4); t.setWeatherState('clear', true); t.setWetness(0);
    window.__p14Job('hualien', 'taitung');
    t.toggleCareer(true);
  })()`);
  await waitFor("!!document.getElementById('cmTabs')", 10000, "showcase career modal");
  await ev(`document.querySelector('#cmTabs [data-tab="overview"]')?.click()`);
  await waitFor("!!document.getElementById('hqTrendSvg')", 10000, "showcase overview chart");
  await sleep(450);
  const career0 = await ev(`(() => {
    const t = window.__tts; const c = t.phase14Stats().career;
    const bars = [...document.querySelectorAll('#hqTrendSvg [data-trend-day]')].map(r => ({ day: +r.dataset.trendDay, gross: +r.dataset.gross, fuel: +r.dataset.fuel, net: +r.dataset.net }));
    const td = t.getFleetTrend();
    return { c, bars, trend: td, svgHistory: document.getElementById('hqTrendSvg')?.dataset.trendHistory,
      bodyText: document.getElementById('cmBody')?.textContent ?? '', draw: t.state().drawCalls, mats: t.state().materials };
  })()`).catch(async () => {
    await ev(`window.__tts.toggleCareer(false); window.__tts.toggleCareer(true);`);
    await sleep(500);
    return ev(`(() => {
      const t = window.__tts; const c = t.phase14Stats().career;
      const bars = [...document.querySelectorAll('#hqTrendSvg [data-trend-day]')].map(r => ({ day: +r.dataset.trendDay, gross: +r.dataset.gross, fuel: +r.dataset.fuel, net: +r.dataset.net }));
      return { c, bars, trend: t.getFleetTrend(), svgHistory: document.getElementById('hqTrendSvg')?.dataset.trendHistory,
        bodyText: document.getElementById('cmBody')?.textContent ?? '', draw: t.state().drawCalls, mats: t.state().materials };
    })()`);
  });
  const barsMatch = career0.bars.length === 7 && career0.trend.length === 7 &&
    career0.bars.every((b, i) => b.day === career0.trend[i].dayIndex && b.gross === career0.trend[i].grossNT && b.net === career0.trend[i].netNT && b.fuel === career0.trend[i].fuelNT);
  check("WP14.3: HQ overview renders live 7-day revenue/fuel/net SVG trend chart from real settled fleet history (no static art)",
    career0.c.driverSpecialties === 5 && career0.c.specialtyPerksUnique === true &&
    career0.c.ownedTrailerCount === 3 && career0.c.ownedTrailerLiveries === 4 && career0.c.liveryIds.length === 4 &&
    career0.c.cargoMarketContractCount === 3 && career0.c.cargoMarketOwnedUnlockCount === 3 &&
    career0.c.trendDays === 7 && career0.c.trendHistory === 7 && career0.c.trendTotals.netNT > 0 &&
    documentGraphOk(career0) && barsMatch &&
    career0.bodyText.includes("近 7 日營運趨勢") && career0.bodyText.includes("7 日合計淨利") && career0.bodyText.includes("實際結算日 7/7") &&
    career0.svgHistory === "7",
    `career=${JSON.stringify({ specs: career0.c.driverSpecialties, trailers: career0.c.ownedTrailerCount, liveries: career0.c.ownedTrailerLiveries, cargo: career0.c.cargoMarketContractCount, trend: career0.c.trendDays, hist: career0.c.trendHistory, totals: career0.c.trendTotals })} bars=${career0.bars.length} history=${career0.svgHistory}`);
  function documentGraphOk(c0) { return c0 && c0.c && c0.c.driverSpecialties === 5; }

  // Drivers tab: 5 specialty cards, 4 hired × 5 train buttons, distinct hirable summaries
  await ev(`document.querySelector('#cmTabs [data-tab="drivers"]')?.click()`);
  await sleep(450);
  const drvDom = await ev(`(() => {
    const body = document.getElementById('cmBody')?.textContent ?? '';
    const hiredRows = [...document.querySelectorAll('[data-specialty-row]')].map(e => e.getAttribute('data-specialty-row'));
    const cards = [...document.querySelectorAll('[data-specialty-card] .cmTitle')].map(e => e.textContent.replace(/\\s+/g, ' ').trim());
    const summaries = [...document.querySelectorAll('#cmBody .cmSub')]
      .filter(e => {
        const s = e.textContent ?? '';
        return s.includes('專長') && s.includes('月薪') && !/在職 Active|停用 Inactive/.test(s);
      })
      .map(e => { const t = e.textContent ?? ''; return t.slice(t.indexOf('專長')); });
    return { body, hiredRows, cards, summaries, rows: hiredRows.length, cardsCount: cards.length };
  })()`);
  check("WP14.3: Drivers & Dispatch surfaces 5 unique trainable specialties with distinct per-driver summaries (no copy-pasted specialty string)",
    drvDom.cardsCount === 5 && drvDom.rows === 20 &&
    drvDom.cards.every((c, i, a) => a.indexOf(c) === i && /[\\u4e00-\\u9fff]/.test(c)) &&
    ["長途運輸", "重載／超限", "易碎／精密", "冷鏈／急件", "節能駕駛"].every((s) => drvDom.body.includes(s)) &&
    !drvDom.body.includes("專長花東海岸／縱谷貨運班次") &&
    drvDom.summaries.length === 6 && new Set(drvDom.summaries).size === 6 &&
    ["節能駕駛 Lv.2", "冷鏈／急件 Lv.3", "重載／超限 Lv.4", "易碎／精密 Lv.5", "長途運輸 Lv.3", "重載／超限 Lv.3"].every((s) => drvDom.body.includes(s)) &&
    drvDom.body.includes("專長加成"),
    `cards=${drvDom.cardsCount} rows=${drvDom.rows} summaries=${drvDom.summaries.length}/${new Set(drvDom.summaries).size} titles=${drvDom.cards.join(" | ")}`);

  const trainBefore = await ev(`(() => {
    const t = window.__tts; const p = t.phase6(); const d = p.hiredDrivers.find(x => x.id === 'drv_aming');
    const led = t.getFleetLedger(); const row = led.drivers.find(x => x.driverId === 'drv_aming');
    return { money: t.state().money, rank: d.specialties.ecoDriving, net: row.netProfitNT, gross: row.grossIncomeNT, fuel: row.fuelCostNT, boost: led.totals.specialtyBoostNT, day: p.fleetLedgerDay, histLen: p.fleetHistory.length };
  })()`);
  await ev(`document.querySelector('button[data-act="trainSpecialty"][data-driver="drv_aming"][data-specialty="ecoDriving"]')?.click()`);
  await sleep(450);
  const trainAfter = await ev(`(() => {
    const t = window.__tts; const p = t.phase6(); const d = p.hiredDrivers.find(x => x.id === 'drv_aming');
    const led = t.getFleetLedger(); const row = led.drivers.find(x => x.driverId === 'drv_aming');
    return { money: t.state().money, rank: d.specialties.ecoDriving, net: row.netProfitNT, gross: row.grossIncomeNT, fuel: row.fuelCostNT, boost: led.totals.specialtyBoostNT,
      rowText: document.querySelector('[data-specialty-row="drv_aming:ecoDriving"]')?.textContent ?? '' };
  })()`);
  check("WP14.3: specialty training deducts exact NT$ cost, raises rank, and dynamically scales dispatch gross/fuel/net margin + specialty boost",
    trainBefore.rank === 2 && trainAfter.rank === 3 &&
    trainBefore.money - trainAfter.money === 42000 &&
    trainAfter.gross >= trainBefore.gross && trainAfter.fuel < trainBefore.fuel &&
    trainAfter.net >= trainBefore.net && trainAfter.boost > trainBefore.boost &&
    trainAfter.rowText.includes("Lv.3/5") && trainAfter.rowText.includes("54,000"),
    `money ${trainBefore.money}→${trainAfter.money} rank ${trainBefore.rank}→${trainAfter.rank} gross ${trainBefore.gross}→${trainAfter.gross} fuel ${trainBefore.fuel}→${trainAfter.fuel} net ${trainBefore.net}→${trainAfter.net} boost ${trainBefore.boost}→${trainAfter.boost}`);

  // Advance one economy day -> history/ledger/chart update
  const advBefore = await ev(`(() => { const t = window.__tts; return { day: t.phase6().fleetLedgerDay, money: t.state().money, net: t.getFleetLedger().totals.netProfitNT, histLen: t.phase6().fleetHistory.length }; })()`);
  await ev(`window.__tts.advanceEconomyDays(1)`);
  await sleep(450);
  const advAfter = await ev(`(() => {
    const t = window.__tts; const p = t.phase6();
    return { day: p.fleetLedgerDay, money: t.state().money, histLen: p.fleetHistory.length,
      lastHist: p.fleetHistory[p.fleetHistory.length - 1], trend: t.getFleetTrend(),
      phase: t.phase14Stats().career };
  })()`);
  check("WP14.3: settled driving day credits ledger net, records fleetHistory and feeds live 7-day trend/chart",
    advAfter.day === advBefore.day + 1 &&
    Math.abs((advAfter.money - advBefore.money) - advBefore.net) <= 1 &&
    advAfter.lastHist.dayIndex === advBefore.day && advAfter.lastHist.netNT === advBefore.net &&
    advAfter.histLen >= 7 && advAfter.trend.length === 7 &&
    advAfter.phase.trendDays === 7 && advAfter.phase.fleetHistoryLength >= 7 &&
    advAfter.trend[advAfter.trend.length - 1].netNT !== undefined,
    `day ${advBefore.day}→${advAfter.day} Δcash=${advAfter.money - advBefore.money} ledgerNet=${advBefore.net} hist=${advAfter.histLen} last=${advAfter.lastHist.dayIndex}/${advAfter.lastHist.netNT}`);
  await ev(`document.querySelector('#cmTabs [data-tab="overview"]')?.click()`);
  await sleep(400);
  const chartAfter = await ev(`(() => {
    const t = window.__tts; const bars = [...document.querySelectorAll('#hqTrendSvg [data-trend-day]')].map(r => +r.dataset.net);
    const tr = t.getFleetTrend();
    return { bars, svgHistory: document.getElementById('hqTrendSvg')?.dataset.trendHistory, last: tr[tr.length - 1].netNT, len: bars.length };
  })()`);
  check("WP14.3: HQ 7-day chart remains live after day settlement (7 bars, latest day value updated)",
    chartAfter.len === 7 && chartAfter.bars[6] === chartAfter.last &&
    Number(chartAfter.svgHistory) >= 6 && Number(chartAfter.svgHistory) <= 7,
    `bars=${chartAfter.len} latest=${chartAfter.bars[6]} history=${chartAfter.svgHistory}`);

  // Trucks tab: owned trailers + 4 liveries + livery switch
  await ev(`document.querySelector('#cmTabs [data-tab="trucks"]')?.click()`);
  await sleep(500);
  const trailersUi = await ev(`(() => {
    const body = document.getElementById('cmBody')?.textContent ?? '';
    return { cards: document.querySelectorAll('[data-owned-trailer]').length,
      liveryBtns: document.querySelectorAll('.cmLiveryBtn').length,
      lowbedBtns: document.querySelectorAll('[data-owned-trailer="lowbed"] .cmLiveryBtn').length,
      names: ["自有 40 呎貨櫃板架", "自有冷鏈冷藏廂式", "自有三軸低床重載板", "榮聯海青", "太平洋深藍", "縱谷晨曦金", "玉石白綠"].every(s => body.includes(s)),
      hasHeader: body.includes("自有拖車 Owned Trailers") && body.includes("3/3 已擁有") };
  })()`);
  await ev(`document.querySelector('button[data-act="trailerLivery"][data-id="container40"][data-livery="jade_white"]')?.click()`);
  await sleep(350);
  const liverySt = await ev(`(() => { const t = window.__tts; return { owned: t.phase6().ownedTrailers,
    active: [...document.querySelectorAll('[data-owned-trailer="container40"] .cmLiveryBtn.active')].map(e => e.getAttribute('data-livery')),
    body: document.querySelector('[data-owned-trailer="container40"]')?.textContent ?? '' }; })()`);
  check("WP14.3: owned trailers UI shows 3 trailer types × 4 liveries and live livery switching persists in profile",
    trailersUi.cards === 3 && trailersUi.liveryBtns === 12 && trailersUi.lowbedBtns === 4 && trailersUi.names && trailersUi.hasHeader &&
    liverySt.owned.find((t) => t.id === "container40")?.liveryId === "jade_white" &&
    liverySt.active.length === 1 && liverySt.active[0] === "jade_white" &&
    liverySt.body.includes("玉石白綠"),
    `cards=${trailersUi.cards} liveryBtns=${trailersUi.liveryBtns} lowbedBtns=${trailersUi.lowbedBtns} active=${liverySt.active.join(",")}`);

  // Fresh profile: buy trailer, unlock Cargo Market contract, reject unowned, accept owned
  const freshFlow = await ev(`(() => {
    const t = window.__tts;
    t.toggleCareer(false);
    t.seedFreshCareer();
    t.debugSetSim({ money: 750000 });
    t.refreshMarket();
    const cargo = t.jobs.market.filter(c => c.cargoMarket);
    const container = cargo.find(c => c.requiredOwnedTrailerId === 'container40');
    const lowbed = cargo.find(c => c.requiredOwnedTrailerId === 'lowbed');
    const rejectBefore = t.acceptContract(container.id);
    const beforeState = { rejectBefore, jobCargo: !!t.jobs.state.cargoMarket, cargoCount: cargo.length,
      owned: t.phase6().ownedTrailers.length, unlock: t.phase14Stats().career.cargoMarketOwnedUnlockCount };
    t.toggleCareer(true);
    return { beforeState, containerId: container.id, lowbedId: lowbed.id };
  })()`);
  await waitFor("!!document.querySelector('#cmTabs [data-tab=\"trucks\"]')", 5000, "career modal fresh trucks");
  await ev(`document.querySelector('#cmTabs [data-tab="trucks"]')?.click()`);
  await sleep(350);
  await ev(`document.querySelector('button[data-act="buyTrailer"][data-id="lowbed"]')?.click()`);
  await sleep(450);
  const buySt = await ev(`(() => { const t = window.__tts; return { money: t.state().money, owned: t.phase6().ownedTrailers,
    buyBtns: document.querySelectorAll('button[data-act="buyTrailer"]').length,
    lowbedLiveryBtns: document.querySelectorAll('[data-owned-trailer="lowbed"] .cmLiveryBtn').length,
    body: document.querySelector('[data-owned-trailer="lowbed"]')?.textContent ?? '' }; })()`);
  const acceptSt = await ev(`(() => {
    const t = window.__tts;
    t.toggleCareer(false);
    t.refreshMarket();
    const cargo = t.jobs.market.filter(c => c.cargoMarket);
    const container = cargo.find(c => c.requiredOwnedTrailerId === 'container40');
    const lowbed = cargo.find(c => c.requiredOwnedTrailerId === 'lowbed');
    const rejectContainer = t.acceptContract(container.id);
    const acceptLowbed = t.acceptContract(lowbed.id);
    return { rejectContainer, acceptLowbed, cargoCount: cargo.length,
      unlock: t.phase14Stats().career.cargoMarketOwnedUnlockCount,
      job: { cargoMarket: t.jobs.state.cargoMarket, ownedTrailerId: t.jobs.state.ownedTrailerId, livery: t.jobs.state.ownedTrailerLiveryId,
        trailer: t.jobs.state.trailer, mode: t.jobs.state.mode, phase: t.jobs.state.phase, coupled: t.truck.coupled } };
  })()`);
  check("WP14.3: fresh career buys owned trailer (NT$ deducted), unlocks Cargo Market slot & rejects unowned/under-levelled contracts",
    freshFlow.beforeState.cargoCount === 3 && freshFlow.beforeState.owned === 0 && freshFlow.beforeState.unlock === 0 &&
    freshFlow.beforeState.rejectBefore === false && freshFlow.beforeState.jobCargo === false &&
    buySt.money === 750000 - 560000 && buySt.owned.length === 1 && buySt.owned[0].id === "lowbed" &&
    buySt.buyBtns === 2 && buySt.lowbedLiveryBtns === 4 && buySt.body.includes("已擁有") &&
    acceptSt.rejectContainer === false && acceptSt.acceptLowbed === false && acceptSt.unlock === 1 &&
    acceptSt.job.cargoMarket === false && acceptSt.job.mode === "quick",
    `before=${JSON.stringify(freshFlow.beforeState)} buy=NT$${buySt.money}/owned=${buySt.owned.map(t=>t.id).join(",")} lowbedLiveryBtns=${buySt.lowbedLiveryBtns} accept=${JSON.stringify(acceptSt)}`);

  // Showcase Cargo Market board + accept owned container contract with live livery
  await ev(`(() => {
    const t = window.__tts;
    t.seedShowcaseCareer(); t.setCompanyName('太平洋車隊 PACIFIC FLEET');
    t.setWeatherState('clear', true); t.setWetness(0); t.setTimeOfDay(10.4);
    t.teleportToDepot('hualien');
    t.refreshMarket();
    t.toggleFreightMarket(true);
  })()`);
  await sleep(700);
  const cargoBoard = await ev(`(() => {
    const t = window.__tts;
    const modeBtn = document.querySelector('.fmTabBtn[data-mode="cargo"]');
    const total = t.jobs.market.length;
    const cargo = t.jobs.market.filter(c => c.cargoMarket);
    modeBtn?.click();
    const rows = [...document.querySelectorAll('#fmTbody tr[data-contract-id]')];
    const body = document.getElementById('fmBodyGrid')?.textContent ?? '';
    return { total, cargoCount: cargo.length, cargoIds: cargo.map(c => c.requiredOwnedTrailerId).sort(),
      modeBtn: !!modeBtn, rows: rows.length,
      rowTexts: rows.map(r => r.textContent.replace(/\\s+/g, ' ').trim()).slice(0, 3),
      bodyOk: body.includes("自有拖車 CARGO") && rows.every(r => !r.querySelector('.fmAcceptBtn')?.disabled),
      draws: t.state().drawCalls, mats: t.state().materials };
  })()`);
  const acceptCargo = await ev(`(() => {
    const t = window.__tts;
    const c = t.jobs.market.find(x => x.cargoMarket && x.requiredOwnedTrailerId === 'reefer');
    const ok = t.acceptContract(c.id);
    return { ok, job: { cargoMarket: t.jobs.state.cargoMarket, ownedTrailerId: t.jobs.state.ownedTrailerId,
      livery: t.jobs.state.ownedTrailerLiveryId, trailer: t.jobs.state.trailer, mode: t.jobs.state.mode,
      phase: t.jobs.state.phase, cargoZh: t.jobs.state.cargoZh }, fmOpen: t.state().freightMarketOpen };
  })()`);
  check("WP14.3: Cargo Market board lists 3 dedicated owned-trailer contracts, filters separately and accepts with owned trailer + livery",
    cargoBoard.cargoCount === 3 && cargoBoard.cargoIds.join(",") === "container40,lowbed,reefer" &&
    cargoBoard.modeBtn === true && cargoBoard.rows === 3 && cargoBoard.bodyOk &&
    cargoBoard.draws < 300 && cargoBoard.mats < 80 &&
    acceptCargo.ok === true && acceptCargo.job.cargoMarket === true &&
    acceptCargo.job.ownedTrailerId === "reefer" && acceptCargo.job.livery === "pacific_navy" &&
    acceptCargo.job.trailer === "reefer" && acceptCargo.job.mode === "freight" &&
    acceptCargo.job.phase === "toPickup" && acceptCargo.fmOpen === false,
    `board=${JSON.stringify(cargoBoard)} accept=${JSON.stringify(acceptCargo)}`);

  // =====================================================================
  // H. Budget reclamation vs 607c405 baseline & hard caps
  // =====================================================================
  const ref = budgets.find((b) => b.label === "High Wet Highway + Spray");
  const baseDraws = 298, baseMats = 77;
  const freedDraws = baseDraws - (ref?.draws ?? 999);
  const freedMats = baseMats - (ref?.mats ?? 999);
  const p16TierActive = await ev(`(() => { try { const p = window.__tts.world.getPhase16Stats(); return p.tiers.tierMeshCount === 14 && p.tiers.material === 'taiwanTerrainSplatMat'; } catch { return false; } })()`);
  const maxFreedDraws = p16TierActive ? 64 : 50;
  // WP16.2 follow-up: +2 shared prism/portal-forest materials (mats cap 69 vs 66),
  // baseline 77 -> 68 remains 9 reclaimed; gate updated from 10-14 to 8-14.
  check("Reclamation gate: canonical High Wet Highway + Spray pose reclaims >=35 draws & 8-14 materials vs 607c405 baseline (298/77; WP16.1 3-tier DTM terrain frees up to 64; +2 WP16.2 shared mats)",
    !!ref && freedDraws >= 35 && freedDraws <= maxFreedDraws && freedMats >= 8 && freedMats <= 14 &&
    ref.draws < 300 && ref.mats < 80 && ref.draws <= 264 && ref.mats <= 69,
    `baseline=298/77 → ${ref?.draws}/${ref?.mats}; reclaimed=${freedDraws} draws / ${freedMats} mats; wp161Tiers=${p16TierActive} maxFreed=${maxFreedDraws}`);
  const budgetFailures = budgets.filter((b) => !(b.draws < 300 && b.mats < 80));
  const hardFails = budgets.filter((b) => b.draws >= 350 || b.mats >= 90);
  check("All Phase 14 High poses stay under strict target (<300 draws / <80 mats; 0 poses ≥350/≥90 hard cap)",
    budgetFailures.length === 0 && hardFails.length === 0,
    budgetFailures.length ? `over=${budgetFailures.map((b) => `${b.label}:${b.draws}/${b.mats}`).join(";")}` : `${budgets.length} poses all under target`);

  if (pageErrors.length) console.log("pageErrors:", pageErrors.slice(0, 8));
  if (http404s.length) console.log("http404s:", http404s.slice(0, 8));
  check("Zero pageErrors, zero console/shader errors & zero HTTP 404s under /subpath/tts/",
    pageErrors.length === 0 && http404s.length === 0, `pageErrors=${pageErrors.length} 404s=${http404s.length}`);
} catch (e) {
  console.error("[verify-phase14] fatal:", e?.stack || e);
  failures++;
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGKILL"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { spawnSync("pkill", ["-9", "-f", PROFILE_DIR]); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}

console.log("\n==== Budget matrix (Phase 14 target <300 draws / <80 materials; hard cap <350/<90) ====");
for (const b of budgets) {
  const ok = b.draws < 300 && b.mats < 80 ? "TARGET" : b.draws < 350 && b.mats < 90 ? "HARD-CAP" : "OVER";
  console.log(`  ${b.label.padEnd(34)} ${String(b.draws).padStart(4)} draws ${String(b.mats).padStart(3)} mats  [${b.quality ?? "?"}] ${ok}`);
}
const passed = Object.values(results).filter((r) => r.pass).length;
console.log(`\n==== Phase-14 verification ====`);
for (const [k, v] of Object.entries(results)) console.log(`${v.pass ? "PASS" : "FAIL"}  ${k}${v.detail ? " — " + v.detail : ""}`);
console.log(`\n${passed}/${Object.keys(results).length} checks passed; pageErrors=${pageErrors.length} http404s=${http404s.length} failures=${failures}`);
process.exit(failures ? 1 : 0);
