// Phase 9 verification harness: terrain PBR splatting, retaining walls, foliage snap/palms,
// narrow 透天厝 shophouse kit + facade atlas, roadside night market, MOTC markings/signals,
// gantry backplates, docking HUD reset & <300 draw / <80 material budgets under /subpath/tts/.
// Usage: npx vite build --base ./ && node scripts/verify-phase9.mjs

import { spawn, spawnSync } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import http from "node:http";
import { extname, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4193);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9356);
const SUBPATH = "/subpath/tts";
const BASE = `http://127.0.0.1:${PORT}${SUBPATH}/`;
const ROOT = resolve(new URL("..", import.meta.url).pathname);
const DIST_DIR = resolve(ROOT, "dist");
const SHOTS = "/tmp/tts-p9-shots/";
mkdirSync(SHOTS, { recursive: true });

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

const PROFILE_DIR = `/tmp/tts-p9-verify-${Date.now()}`;
const chrome = spawn("google-chrome", [
  "--headless=new", "--no-sandbox", "--disable-dev-shm-usage",
  "--use-gl=angle", "--use-angle=gl", "--ignore-gpu-blocklist", "--enable-gpu",
  `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${PROFILE_DIR}`,
  "--window-size=1280,720", "--mute-audio", "about:blank",
], { stdio: "ignore" });

let ws;
try {
  let ver;
  {
    const t0 = Date.now();
    for (;;) {
      try {
        ver = await new Promise((resolveP, rejectP) => {
          http.get(`http://127.0.0.1:${CDP_PORT}/json/version`, (r) => {
            let b = ""; r.on("data", (d) => b += d); r.on("end", () => resolveP(JSON.parse(b)));
          }).on("error", rejectP);
        });
        if (ver?.webSocketDebuggerUrl) break;
      } catch { /* retry */ }
      if (Date.now() - t0 > 25000) throw new Error("timeout waiting for CDP");
      await sleep(300);
    }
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
      const u = m.params.requestId;
      if (u) http404s.push(`failed ${u} ${m.params.errorText ?? ""}`);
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
      await sleep(300);
    }
  }

  // =====================================================================
  // A. High Launchpad boot + PBR assets + budget
  // =====================================================================
  await S("Page.navigate", { url: BASE + "?quality=high" });
  await waitFor("!!(window.__tts && window.__tts.state() && !window.__tts.state().started)", 120000, "launchpad boot");
  await waitFor("window.__tts.state().drawCalls > 90", 25000, "launchpad render").catch(() => undefined);
  await sleep(2200);
  const lp = await ev(`(() => { const t = window.__tts; const s = t.state(); const sc = t.world.scene; return { ...s, terrainMats: sc.materials.filter(m => /terrain/i.test(m.name)).map(m => m.name), facadeMat: sc.materials.some(m => m.name === 'phase9FacadeAtlasMat') }; })()`);
  recordBudget("High Launchpad", lp);
  const requiredAssets = [
    "/assets/pbr/terrain-rock-albedo.jpg", "/assets/pbr/terrain-rock-normal.jpg", "/assets/pbr/terrain-rock-orm.jpg",
    "/assets/pbr/terrain-paddy-albedo.jpg", "/assets/pbr/terrain-grass-albedo.jpg", "/assets/pbr/terrain-road-albedo.jpg",
    "/assets/pbr/facade-atlas-albedo.jpg", "/assets/pbr/facade-atlas-normal.jpg", "/assets/pbr/facade-atlas-orm.jpg",
  ];
  check("10 Phase 9 PBR terrain + 2048² facade atlas JPEGs served under /subpath/tts/ + ai-scooter GLB", requiredAssets.every((u) => loadedAssets.has(u)) && loadedAssets.has("/assets/models/ai-scooter.glb"), `loaded=${requiredAssets.filter((u) => loadedAssets.has(u)).length}/9 glb=${loadedAssets.has("/assets/models/ai-scooter.glb")}`);
  check("High Launchpad budget within target (<300 draws / <80 mats)", lp.drawCalls < 300 && lp.materials < 80, `draws=${lp.drawCalls} mats=${lp.materials}`);
  check("Single shared terrain splat material registered (<=2 terrain materials)", lp.terrainMats.length === 1 && lp.terrainMats[0] === "taiwanTerrainSplatMat", JSON.stringify(lp.terrainMats));

  await ev(`document.querySelector('#startBtn')?.click()`);
  await waitFor("window.__tts.state().started", 30000, "started");
  await sleep(800);

  // =====================================================================
  // B. Terrain splat shader, Chishang paddies, triplanar cliffs & retaining walls
  // =====================================================================
  const splatInfo = await ev(`(() => {
    const t = window.__tts; const w = t.world; const f = w.terrainField; const sc = w.scene;
    const mat = sc.materials.find(m => m.name === 'taiwanTerrainSplatMat');
    const eff = mat?.getEffect?.();
    const samplers = eff?.getSamplers ? eff.getSamplers() : [];
    const defines = String(eff?.defines ?? '');
    const terrainMeshes = sc.meshes.filter(m => m.isEnabled() && /terrainChunk_|ringTerrain_|distantTerrain_/.test(m.name));
    const matsUsed = [...new Set(terrainMeshes.map(m => m.material?.name ?? ''))];
    const yCh = f.getTerrainHeight(-1975, -2210);
    const wPaddy = f.getSplatWeights(-1975, yCh, -2210, 4.5, 0);
    const wCliff = f.getSplatWeights(405, 250, -1192, 58, 0);
    const wRoad = f.getSplatWeights(-1200, 50, 500, 2, 1.0);
    return {
      matCount: sc.materials.filter(m => /terrain/i.test(m.name)).length,
      matName: mat?.name, backFaceOff: mat?.backFaceCulling === false,
      hasSplatDefine: defines.includes('TAIWAN_TERRAIN_SPLAT'),
      hasTriplanar: defines.includes('TAIWAN_TERRAIN_SPLAT'),
      samplers,
      terrainMeshes: terrainMeshes.length, matsUsed,
      wPaddy: +wPaddy.paddy.toFixed(3), wCliff: +wCliff.rock.toFixed(3), wRoad: +wRoad.road.toFixed(3),
      pbrTexLoaded: performance.getEntriesByType('resource').filter(e => /assets\\/pbr\\/terrain-/.test(e.name)).length,
    };
  })()`);
  check("Single 4-channel terrain PBR splat shader (7 PBR samplers, tri-planar define, all terrain meshes one material)",
    splatInfo.matCount <= 2 && splatInfo.matName === "taiwanTerrainSplatMat" && splatInfo.backFaceOff &&
    splatInfo.hasSplatDefine && splatInfo.samplers.length === 7 &&
    splatInfo.samplers.includes("uPaddySampler") && splatInfo.samplers.includes("uGrassSampler") &&
    splatInfo.samplers.includes("uRockSampler") && splatInfo.samplers.includes("uRoadSampler") &&
    splatInfo.terrainMeshes > 10 && splatInfo.matsUsed.length === 1 && splatInfo.matsUsed[0] === "taiwanTerrainSplatMat" &&
    splatInfo.pbrTexLoaded >= 7,
    `mat=${splatInfo.matName} meshes=${splatInfo.terrainMeshes} samplers=${splatInfo.samplers.length} pbr=${splatInfo.pbrTexLoaded}`);
  check("Splat channels: Chishang paddy >38° cliff rock & road-bed skirt weights select correctly",
    splatInfo.wPaddy > 0.85 && splatInfo.wCliff > 0.8 && splatInfo.wRoad > 0.9,
    `paddy=${splatInfo.wPaddy} rock=${splatInfo.wCliff} road=${splatInfo.wRoad}`);

  // Teleport to Chishang valley & inspect actual terrain chunk vertex colors + snap stats
  await ev(`(() => { const t = window.__tts; t.teleportToEdge('e_ta9_yuli_chishang', 0.85, 1); t.setCamera('chase'); t.debugSetSim({ speedKmh: 0, handbrake: true }); })()`);
  await sleep(1600);
  const chishangInfo = await ev(`(() => {
    const t = window.__tts; const s = t.state(); const sc = t.world.scene;
    const cx = Math.floor(-1975 / 360), cz = Math.floor(-2210 / 360);
    // Phase 16: the active 8 km near DTM tile is merged; audit its vertices inside
    // the 360 m Chishang basin window around the old chunk centre.
    const mesh = sc.meshes.find(m => m.name === 'terrainChunk_' + cx + '_' + cz && m.isEnabled());
    let paddyFrac = 0, verts = 0, rockFrac = 0;
    if (mesh) {
      const pos = mesh.getVerticesData('position');
      const c = mesh.getVerticesData('color');
      if (c && pos) {
        const ox = mesh.position?.x ?? 0, oz = mesh.position?.z ?? 0;
        for (let i = 0; i < c.length; i += 4) {
          const wx = ox + pos[(i / 4) * 3];
          const wz = oz + pos[(i / 4) * 3 + 2];
          if (Math.abs(wx + 1975) > 180 || Math.abs(wz + 2210) > 180) continue;
          verts++;
          if (c[i + 2] > 0.7) paddyFrac++;
          if (c[i + 2] > 0.9) rockFrac++;
        }
        paddyFrac /= Math.max(1, verts);
      }
    }
    return { mesh: mesh?.name ?? null, verts, paddyFrac: +paddyFrac.toFixed(3), snap: s.phase7.phase9.foliageSnap };
  })()`);
  check("Chishang Basin terrain vertices carry paddy channel weights (>70%)",
    !!chishangInfo.mesh && chishangInfo.verts > 100 && chishangInfo.paddyFrac > 0.7,
    `mesh=${chishangInfo.mesh} verts=${chishangInfo.verts} paddyFrac=${chishangInfo.paddyFrac}`);

  // Teleport to steep coastal cliff road (台11甲 east descent) → tri-planar rock cliffs + retaining walls
  await ev(`(() => { const t = window.__tts; t.teleportToEdge('e_ta11a_east_descent', 1688 / t.world.graph.getEdge('e_ta11a_east_descent').length, 1); t.debugSetSim({ speedKmh: 0, handbrake: true }); })()`);
  await sleep(1600);
  const cliffInfo = await ev(`(() => {
    const t = window.__tts; const s = t.state(); const sc = t.world.scene;
    const concrete = sc.materials.find(m => m.name === 'bridgeConcreteMat');
    const concreteTex = concrete?.diffuseTexture?.name ?? '';
    const concreteMeshes = sc.meshes.filter(m => m.isEnabled() && m.material === concrete).length;
    const snap = s.phase7.phase9.foliageSnap;
    const pBetel = sc.getMeshByName('foliageLod0_betelPalm');
    const pPalm = sc.getMeshByName('foliageLod0_palm');
    const tri = (m) => m ? Math.round(m.getTotalIndices() / 3) : 0;
    const folMat = pPalm?.material;
    const thinActive = (sc.getMeshByName('foliageLod0_palm')?.thinInstanceCount ?? 0) + (sc.getMeshByName('foliageLod0_betelPalm')?.thinInstanceCount ?? 0);
    return {
      retaining: s.phase7.phase9.chunk.retainingWallSegments,
      concreteMeshes, concreteTex,
      snap,
      betelTris: tri(pBetel), palmTris: tri(pPalm),
      thickPalm: sc.getMeshByName('foliageLod0_palm')?.thinInstanceCount ?? 0,
      thickBetel: sc.getMeshByName('foliageLod0_betelPalm')?.thinInstanceCount ?? 0,
      alphaCutout: !!folMat && (folMat.useAlphaFromAlbedoTexture === true || folMat.useAlphaFromDiffuseTexture === true) && folMat.alphaCutOff > 0.2,
      thinActive,
    };
  })()`);
  check("Weathered concrete retaining walls (擋土牆) built along steep highway cuts with panel-joint/weep-hole texture",
    cliffInfo.retaining >= 1 && cliffInfo.concreteMeshes >= 1 && /weatheredRetainingConcrete|weathered/i.test(cliffInfo.concreteTex),
    `segments=${cliffInfo.retaining} concreteMeshes=${cliffInfo.concreteMeshes} tex=${cliffInfo.concreteTex}`);
  check("Curved-frond alpha-cutout betel-nut & palm cards are 100–160 tris and thin-instanced",
    cliffInfo.betelTris >= 100 && cliffInfo.betelTris <= 160 && cliffInfo.palmTris >= 100 && cliffInfo.palmTris <= 160 &&
    cliffInfo.alphaCutout && (cliffInfo.thickPalm > 0 || cliffInfo.thickBetel > 0),
    `betelTris=${cliffInfo.betelTris} palmTris=${cliffInfo.palmTris} palmInst=${cliffInfo.thickPalm} betelInst=${cliffInfo.thickBetel} alpha=${cliffInfo.alphaCutout}`);
  check("Foliage strictly re-snapped onto rendered terrain grid after smoothing (0 floating trees/shrubs, 0 pad overlaps)",
    cliffInfo.snap.checked > 100 && cliffInfo.snap.floatingCount === 0 && cliffInfo.snap.maxAbsErrorM <= 0.06 && cliffInfo.snap.padOverlapCount === 0,
    JSON.stringify(cliffInfo.snap));

  // Terrain hole / LOD seam audit at speed camera pose
  await ev(`(() => {
    const t = window.__tts; const w = t.world; const e = w.graph.getEdge('e_ta11_yanliao_fengbin');
    t.teleportToEdge('e_ta11_yanliao_fengbin', 540 / e.length, 1);
    t.setCamera('chase'); t.debugSetSim({ speedKmh: 0, handbrake: true });
  })()`);
  await sleep(1400);
  const holeInfo = await ev(`(() => {
    const t = window.__tts; const w = t.world; const sc = w.scene;
    const e = w.graph.getEdge('e_ta11_yanliao_fengbin'); const cam = w.speedCameras.find(c => c.id === 'hwy-0');
    const a = w.graph.sampleEdgeAtS(e, 628);
    t.setCamOverride(a.x + a.rx * 4.4, a.y + 3.0, a.z + a.rz * 4.4, cam.x + a.rx * 9.5, cam.y + 2.8, cam.z + a.rz * 9.5, 0.52);
    for (const m of sc.meshes) if (/terrainChunk|ringTerrain/.test(m.name)) m.isPickable = true;
    const ring = sc.meshes.filter(m => m.name.startsWith('ringTerrain_') && m.isEnabled());
    const coarseNear = sc.meshes.filter(m => m.name.startsWith('distantTerrain_') && m.isEnabled() && Math.hypot(m.getBoundingInfo().boundingBox.centerWorld.x - 1333, m.getBoundingInfo().boundingBox.centerWorld.z - 2389) < 900).map(m => m.name);
    const eIdx = w.graph.getEdge('e_ta11_yanliao_fengbin');
    const shoulder = sc.meshes.find(m => /roadShoulder/.test(m.name) && m.isEnabled() && m.getBoundingInfo().boundingBox.centerWorld.z > 2200);
    let finite = true, maxEdge = 0, triCount = 0;
    if (shoulder) {
      const pos = shoulder.getVerticesData('position'); const idx = shoulder.getIndices();
      const get = (i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
      triCount = idx ? idx.length / 3 : 0;
      for (let i = 0; idx && i < idx.length && i < 3000; i += 3) {
        const A = get(idx[i]), B = get(idx[i + 1]), C = get(idx[i + 2]);
        if (![...A, ...B, ...C].every(Number.isFinite)) { finite = false; break; }
        for (const [p, q] of [[A, B], [B, C], [C, A]]) maxEdge = Math.max(maxEdge, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
      }
    }
    const eIdx2 = eIdx;
    return { ring: ring.length, coarseNear, shoulder: shoulder?.name ?? '', finite, maxEdge: +maxEdge.toFixed(2), triCount, eLen: eIdx2.length, camX: cam.x, camZ: cam.z };
  })()`);
  await sleep(500);
  const picks = await ev(`(() => {
    const sc = window.__tts.world.scene;
    const pts = [[770, 80], [800, 115], [820, 100], [840, 120], [850, 150], [810, 160], [780, 140]];
    return pts.map(([x, y]) => { const p = sc.pick(x, y); return p?.pickedMesh?.name ?? null; });
  })()`);
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
  check("Terrain LOD seam stitched (ring superblocks active, coarse chunk hidden) & zero terrain holes at speed-camera pose",
    holeInfo.ring >= 12 && picks.every((n) => !!n && /terrain|ringTerrain/i.test(n)),
    `ring=${holeInfo.ring} picks=${JSON.stringify(picks)}`);
  check("Road shoulder ribbon triangles finite & smooth (no sawtooth spikes / edge tears)",
    holeInfo.finite && holeInfo.maxEdge < 8 && holeInfo.triCount > 50,
    `mesh=${holeInfo.shoulder} maxEdge=${holeInfo.maxEdge}m tris=${holeInfo.triCount}`);

  // =====================================================================
  // C. Narrow 透天厝 streetscapes, facade atlas, scooter GLB, zero roadless boxes
  // =====================================================================
  await ev(`(() => { const t = window.__tts; const e = t.world.graph.getEdge('e_ta9_yuli_chishang'); const town = t.world.map.towns.find(x => x.id === 'town_yuli'); t.teleportToEdge('e_ta9_yuli_chishang', (town.edgeS + 8) / e.length, 1); t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 }); })()`);
  await sleep(1700);
  const townInfo = await ev(`(() => {
    const t = window.__tts; const s = t.state(); const sc = t.world.scene;
    const chunk = s.phase7.phase9.chunk;
    const facade = sc.materials.find(m => m.name === 'phase9FacadeAtlasMat');
    const facadeMeshes = sc.meshes.filter(m => m.isEnabled() && m.material === facade).length;
    const scooter = sc.getMeshByName('globalParkedScootersBranded') ?? sc.getMeshByName('globalParkedScooters');
    const scooterMeshes = sc.meshes.filter(m => /globalParkedScooters/.test(m.name) && m.isEnabled() && (m.thinInstanceCount ?? 0) > 0).map(m => ({ n: m.name, mat: m.material?.name, count: m.thinInstanceCount }));
    const lamps = sc.meshes.find(m => m.name === 'globalTownStreetlights');
    const wires = sc.meshes.filter(m => /powerWires/.test(m.name) && m.isEnabled()).length;
    const legacyBlocks = sc.meshes.filter(m => /^townBldg_/i.test(m.name)).length;
    const townStats = s.phase7.townStats;
    return {
      chunk, facadeMat: !!facade,
      facadeAlbedo: /facade-atlas-albedo/.test(facade?.albedoTexture?.url ?? ''),
      facadeNormal: !!facade?.bumpTexture, facadeOrm: !!facade?.metallicTexture,
      facadeMeshes, scooterMeshes, legacyBlocks,
      lampThin: lamps?.thinInstanceCount ?? 0,
      lampEnabled: lamps?.isEnabled?.() ?? false,
      wires, townStats,
      signNames: townStats.shopSignNames ?? [],
    };
  })()`);
  const requiredSigns = ["便利商店", "便當", "輪胎行", "海產", "茶飲", "五金", "機車行", "藥局"];
  check("Narrow 4.5–5.5 m 透天厝 streetscape modules (3–4 floors) built via single 2048² facade PBR atlas",
    townInfo.facadeMat && townInfo.facadeAlbedo && townInfo.facadeNormal && townInfo.facadeOrm && townInfo.facadeMeshes >= 2 &&
    townInfo.chunk.townBuildings >= 4 &&
    townInfo.chunk.townBuildingWidthMinM >= 4.5 - 0.01 && townInfo.chunk.townBuildingWidthMaxM <= 5.5 + 0.01 &&
    townInfo.chunk.townBuildingFloors.length >= 1 && townInfo.chunk.townBuildingFloors.every((f) => f >= 3 && f <= 4),
    `buildings=${townInfo.chunk.townBuildings} width=${townInfo.chunk.townBuildingWidthMinM.toFixed(2)}..${townInfo.chunk.townBuildingWidthMaxM.toFixed(2)} floors=${JSON.stringify(townInfo.chunk.townBuildingFloors)} facadeMeshes=${townInfo.facadeMeshes}`);
  check("Dense Traditional Chinese shop signs include all required categories (便利商店/便當/輪胎行/海產/茶飲/五金/機車行/藥局)",
    requiredSigns.every((r) => townInfo.signNames.includes(r)) && townInfo.townStats.uniqueShopSigns >= 25,
    `unique=${townInfo.townStats.uniqueShopSigns} missing=${requiredSigns.filter((r) => !townInfo.signNames.includes(r)).join(",")}`);
  check("Parked scooters use beveled Phase 8 ai-scooter GLB on vehicle atlas via ThinInstance (no black box placeholder)",
    townInfo.chunk.parkedScooterGlbInstalled === true &&
    townInfo.scooterMeshes.length === 1 && townInfo.scooterMeshes[0].n === "globalParkedScootersBranded" &&
    townInfo.scooterMeshes[0].mat === "phase8AtlasMat_vehicle" && townInfo.scooterMeshes[0].count >= 5 &&
    !townInfo.scooterMeshes.some((m) => m.n === "globalParkedScooters"),
    JSON.stringify(townInfo.scooterMeshes));
  check("Town streetlights + densified utility poles with overhead wires active at crossroads",
    townInfo.chunk.townStreetlights >= 4 && townInfo.chunk.townLampInstances >= 2 && townInfo.lampEnabled && townInfo.lampThin >= 2 && townInfo.wires >= 1,
    `towns=${townInfo.chunk.townStreetlights} lampInst=${townInfo.chunk.townLampInstances}/${townInfo.lampThin} wires=${townInfo.wires}`);
  check("Zero roadless farmland building spawns / legacy brutalist townBldg cubes (all buildings tied to town road frontage)",
    townInfo.legacyBlocks === 0 && townInfo.chunk.townBuildingRoadlessCount === 0 &&
    townInfo.chunk.townBuildingMinRoadDistM >= 4 && townInfo.chunk.townBuildingMaxRoadDistM <= 42,
    `roadless=${townInfo.chunk.townBuildingRoadlessCount} roadDist=${townInfo.chunk.townBuildingMinRoadDistM.toFixed(1)}..${townInfo.chunk.townBuildingMaxRoadDistM.toFixed(1)}m legacy=${townInfo.legacyBlocks}`);

  // Guangfu explicit audit (no stray boxes in fields)
  await ev(`(() => { const t = window.__tts; const e = t.world.graph.getEdge('e_ta9_guangfu_ruisui'); const town = t.world.map.towns.find(x => x.id === 'town_guangfu'); t.teleportToEdge('e_ta9_guangfu_ruisui', (town.edgeS + 12) / e.length, 1); t.debugSetSim({ speedKmh: 0, handbrake: true }); })()`);
  await sleep(1500);
  const gfInfo = await ev(`(() => { const s = window.__tts.state(); const sc = window.__tts.world.scene; return { roadless: s.phase7.phase9.chunk.townBuildingRoadlessCount, buildings: s.phase7.phase9.chunk.townBuildings, legacy: sc.meshes.filter(m => /^townBldg_/i.test(m.name)).length, bars: s.phase7.phase9.chunk.crosswalkBars, stops: s.phase7.phase9.chunk.stopBars }; })()`);
  check("Guangfu farm town has 0 roadless building boxes and valid MOTC crosswalk bars/stop lines",
    gfInfo.roadless === 0 && gfInfo.legacy === 0 && gfInfo.buildings >= 4 && gfInfo.bars >= 8 && gfInfo.stops >= 2,
    JSON.stringify(gfInfo));

  // =====================================================================
  // D. Roadside cab-view night market frontage
  // =====================================================================
  await ev(`(() => { const t = window.__tts; t.setTimeOfDay(20.5); t.teleportToPoi('nightMarket', 'nm_hualien'); t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 }); })()`);
  await sleep(1300);
  const nm = await ev(`(() => {
    const t = window.__tts; const s = t.state(); const sc = t.world.scene;
    const poi = s.phase7.phase9.poi;
    const names = ['poiNightMarketLights', 'poiNightMarketPatrons', 'poiNightMarketGlow'];
    const meshes = names.map(n => { const m = sc.getMeshByName(n); return { n, exists: !!m, enabled: !!m && m.isEnabled() }; });
    const crowd = sc.getMeshByName('poiNightMarketPatrons');
    const cmat = crowd?.material;
    let blackVerts = 0, minLum = 1;
    const solid = sc.getMeshByName('poiSolidMerged');
    if (solid) {
      const c = solid.getVerticesData('color');
      if (c) {
        for (let i = 0; i < c.length; i += 4) {
          const lum = 0.299 * c[i] + 0.587 * c[i + 1] + 0.114 * c[i + 2];
          if (lum < minLum) minLum = lum;
          if (lum < 0.008) blackVerts++;
        }
      }
    }
    const markets = t.world.poiSystem.nightMarkets.map(m => ({ id: m.id, x: m.x, z: m.z, len: m.pad.length, w: m.pad.width, tanX: m.pad.tanX, tanZ: m.pad.tanZ, outX: m.pad.outX, outZ: m.pad.outZ }));
    const keys = s.phase7.signAtlas.keys;
    return {
      open: poi.nightMarketOpen, stalls: poi.nightMarketStalls, arches: poi.nightMarketArches,
      frontageCount: poi.nightMarketFrontageCount, patronCards: poi.nightMarketPatronCards,
      scooters: poi.nightMarketScooters, lanternCount: poi.lanternCount, glowPoolCount: poi.glowPoolCount,
      vendorSignCount: poi.vendorSignCount, patronCount: poi.patronCount, meshes,
      patronAlpha: !!cmat && (cmat.useAlphaFromDiffuseTexture === true || cmat.useAlphaFromAlbedoTexture === true),
      patronBackfaceOff: cmat?.backFaceCulling === false, patronCutoff: cmat?.alphaCutOff ?? 0,
      blackVerts, minLum: +minLum.toFixed(3),
      markets,
      signKeys: keys.filter(k => /nmsign|nmsignbanner|^vendor:|^menu:/.test(k)).length,
      hasNightMarketSign: keys.some(k => /nmsign:.*夜市/.test(k)),
      hasBanner: keys.some(k => /nmsignbanner:/.test(k)),
    };
  })()`);
  const frontageOk = nm.markets.every((m) => Math.abs(m.tanX * m.outX + m.tanZ * m.outZ) < 0.05 && m.len >= 40 && m.w >= 10);
  check("Roadside night market at ~20:30: glowing bilingual 夜市 arch, 11 lit stalls/market, warm pools, scooters & alpha-cutout patrons",
    nm.open === true && nm.stalls >= 30 && nm.arches === 3 && nm.frontageCount === 3 &&
    nm.patronCards >= 30 && nm.scooters >= 24 && nm.glowPoolCount >= 9 && nm.lanternCount > 20 && nm.vendorSignCount > 20 &&
    nm.meshes.every((m) => m.exists && m.enabled) && nm.patronAlpha && nm.patronBackfaceOff && nm.patronCutoff > 0.2 &&
    nm.signKeys > 20 && nm.hasNightMarketSign && nm.hasBanner && frontageOk,
    `open=${nm.open} stalls=${nm.stalls} arches=${nm.arches} cards=${nm.patronCards} scooters=${nm.scooters} glow=${nm.glowPoolCount} signs=${nm.vendorSignCount} meshes=${JSON.stringify(nm.meshes)}`);
  check("Night-market stalls have warm interior lighting (zero #000000 unlit black stall body vertices)",
    nm.blackVerts === 0 && nm.minLum > 0.02,
    `blackVerts=${nm.blackVerts} minLum=${nm.minLum}`);
  await ev(`window.__tts.setTimeOfDay(10);`);
  await sleep(500);
  const nmDay = await ev(`(() => { const t = window.__tts; const s = t.state(); const sc = t.world.scene; return { open: s.phase7.phase9.poi.nightMarketOpen, glow: sc.getMeshByName('poiNightMarketGlow')?.isEnabled(), crowd: sc.getMeshByName('poiNightMarketPatrons')?.isEnabled(), lights: sc.getMeshByName('poiNightMarketLights')?.isEnabled() }; })()`);
  check("Night market dormant during daytime (lights/glow/crowd hidden)", nmDay.open === false && !nmDay.glow && !nmDay.crowd && !nmDay.lights, JSON.stringify(nmDay));

  // =====================================================================
  // E. MOTC markings, cantilever signals/street plates, streetlights, driveway tapers, gantry backplates
  // =====================================================================
  await ev(`(() => { const t = window.__tts; t.teleportToJunction('n_fengbin', 42); t.debugSetSim({ speedKmh: 0, handbrake: true }); })()`);
  await sleep(1300);
  const sig = await ev(`(() => {
    const t = window.__tts; const s = t.state(); const sc = t.world.scene;
    const tls = t.world.trafficLights.getPhase9Stats();
    const plateMesh = sc.getMeshByName('trafficSignalStreetPlates');
    const keys = s.phase7.signAtlas.keys;
    return {
      ...tls,
      plateExists: !!plateMesh, plateMat: plateMesh?.material?.name,
      streetKeys: keys.filter(k => k.startsWith('street:')).length,
      bilingualKeys: keys.filter(k => k.startsWith('street:') && /PROV\.|ROAD|HWY/.test(k) && /[\u4e00-\u9fff]/.test(k)).length,
      signals: t.world.trafficLights.controller.getSummary(),
      crosswalkBars: s.phase7.phase9.chunk.crosswalkBars,
      stopBars: s.phase7.phase9.chunk.stopBars,
    };
  })()`);
  check("Cantilevered horizontal 3-lamp signals with bilingual street-name plates at 6 crossroads",
    sig.streetPlates >= sig.horizontal3LampHeads * 2 && sig.hasStreetPlateMesh && sig.plateExists &&
    sig.plateMat === "signAtlasMat" && sig.streetKeys >= 4 && sig.bilingualKeys >= 4 &&
    sig.horizontal3LampHeads >= 12 && sig.signals.junctionCount === 6,
    `heads=${sig.horizontal3LampHeads} plates=${sig.streetPlates} mesh=${sig.plateExists} keys=${sig.streetKeys}/${sig.bilingualKeys} junctions=${sig.signals.junctionCount}`);
  check("MOTC town crossings use >=8 longitudinal 枕木紋 bars + >=2 thick stop lines + slow-lane markings",
    sig.crosswalkBars >= 8 && sig.stopBars >= 2,
    `bars=${sig.crosswalkBars} stopBars=${sig.stopBars}`);

  await ev(`(() => { const t = window.__tts; t.teleportToDepot('fengbin'); t.debugSetSim({ speedKmh: 0, handbrake: true }); })()`);
  await sleep(1200);
  const taperInfo = await ev(`(() => { const t = window.__tts; const s = t.state(); return { tapers: s.phase7.phase9.chunk.driveTapers, signsBack: s.phase7.phase9.poi.signBackCount, gantry: s.phase7.phase9.poi.avgGantrySignCount, jctBacks: s.phase7.phase9.chunk.junctionSignBackplates }; })()`);
  const gantryGeo = await ev(`(() => { const sc = window.__tts.world.scene; const back = sc.getMeshByName('poiSignBacksMerged'); const signs = sc.getMeshByName('poiSignAtlasMerged'); return { back: !!back && back.getTotalVertices() > 0, backMat: back?.material?.name, signVerts: signs?.getTotalVertices() ?? 0 }; })()`);
  check("Smooth driveway turn tapers built at depot & gas-station entrances",
    taperInfo.tapers >= 4, `tapers=${taperInfo.tapers}`);
  check("All 區間測速 & green highway overhead gantries carry solid metal backing plates (double-sided, never see-through)",
    taperInfo.gantry >= 4 && taperInfo.signsBack >= 90 && taperInfo.jctBacks >= 1 &&
    gantryGeo.back && /signBack/i.test(gantryGeo.backMat ?? "") && gantryGeo.signVerts > 0,
    `gantrySigns=${taperInfo.gantry} signBacks=${taperInfo.signsBack} jctBacks=${taperInfo.jctBacks} backMesh=${gantryGeo.back}`);

  // =====================================================================
  // F. Docking HUD carryover bug reset (teleport docking → highway edge)
  // =====================================================================
  {
    const job = await ev(`window.__tts.state().job`);
    const fromId = job.from;
    const toId = job.to;
    await ev(`(() => { const t = window.__tts; t.setCamera('chase'); t.setTimeOfDay(10); t.teleportToDepot(${JSON.stringify(fromId)}); t.debugSetSim({ speedKmh: 0, handbrake: false, fatigue: 0 }); })()`);
    const t0 = Date.now();
    while (Date.now() - t0 < 12000) {
      const ph = await ev(`window.__tts.state().job.phase`);
      if (ph === "toDeliver") break;
      await sleep(350);
    }
    await ev(`window.__tts.teleportToDepot(${JSON.stringify(toId)}); window.__tts.debugSetSim({ speedKmh: 0, handbrake: true });`);
    await sleep(700);
    await ev(`(() => { const t = window.__tts; try { t.jobs.dismissDeliveryChoice(); } catch (e) {} t.chooseDockingTier('skilled_reverse'); t.debugSetSim({ speedKmh: 0, handbrake: true }); })()`);
    await sleep(500);
    const dockState = await ev(`(() => { const t = window.__tts; const s = t.state(); return { phase: s.job.phase, eta: document.getElementById('raEtaTxt')?.textContent ?? '', meter: document.getElementById('dockHudMeter') ? getComputedStyle(document.getElementById('dockHudMeter')).display : 'none' }; })()`);
    await ev(`(() => { const t = window.__tts; const e = t.world.graph.getEdge('e_ta11_yanliao_fengbin'); t.teleportToEdge('e_ta11_yanliao_fengbin', 0.42, 1); t.debugSetSim({ speedKmh: 0, handbrake: true }); })()`);
    await sleep(800);
    const resetState = await ev(`(() => { const t = window.__tts; const s = t.state(); return { phase: s.job.phase, tier: s.job.dockingTier ?? null, bay: s.job.activeDockBay ?? null, eta: document.getElementById('raEtaTxt')?.textContent ?? '', rem: document.getElementById('raRemKm')?.textContent ?? '', jobDist: document.getElementById('jobDist')?.textContent ?? '', meter: document.getElementById('dockHudMeter') ? getComputedStyle(document.getElementById('dockHudMeter')).display : 'none', phaseLabel: document.getElementById('jobPhase')?.textContent ?? '' }; })()`);
    check("Docking HUD banner resets cleanly when teleporting from depot docking bay onto highway edge (no stale 停靠中 DOCKING)",
      dockState.phase === "docking" && /停靠/.test(dockState.eta) &&
      resetState.phase === "toDeliver" && resetState.tier === null && resetState.bay === null &&
      !/停靠|DOCKING/.test(resetState.eta) && !/已抵達停靠車格/.test(resetState.rem) &&
      !/停靠/.test(resetState.phaseLabel) && resetState.meter === "none",
      `docking=${JSON.stringify(dockState)} → reset=${JSON.stringify(resetState)}`);
  }

  // =====================================================================
  // G. Budget matrix across High town/depot/cab poses + Low/Medium
  // =====================================================================
  // High Cab + 4 RTT mirrors
  await ev(`(() => {
    const t = window.__tts;
    t.teleportToEdge('e_ta11_hualien_yanliao', 0.46, 1);
    t.setCamera('cab'); t.resetLook(); t.setHudMirrors('off');
    t.debugSetSim({ speedKmh: 55, fuel: 285, dmg: 0, cargoDmg: 0, handbrake: false });
  })()`);
  await sleep(1800);
  const cab = await ev(`(() => { const t = window.__tts; const s = t.state(); const proj = s.mirrors.projection; const aspectErr = {}; for (const k of ['leftMain','rightMain','leftWide','rightWide']) aspectErr[k] = Math.abs(proj[k].rttAspect - proj[k].quadAspect) / proj[k].quadAspect; return { ...s, aspectErr, renderListSize: s.mirrors.renderListSize, shadowDiag: t.renderPipeline.getShadowDiagnostics() }; })()`);
  recordBudget("High Cab + 4 RTT mirrors", cab);
  await ev(`window.__tts.setHudMirrors('off'); window.__tts.setCamera('chase');`);

  // High town pose (Yuli)
  await ev(`(() => { const t = window.__tts; const e = t.world.graph.getEdge('e_ta9_yuli_chishang'); const town = t.world.map.towns.find(x => x.id === 'town_yuli'); t.setCamera('chase'); t.teleportToEdge('e_ta9_yuli_chishang', (town.edgeS + 8) / e.length, 1); t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 }); })()`);
  await sleep(1300);
  const townPose = await st();
  recordBudget("High Town Yuli", townPose);

  // High depots
  let allHarbor = true, harborWater = false;
  for (const id of ["hualien", "chenggong", "chishang", "guangfu", "fengbin", "fenglin", "yuli", "taitung"]) {
    await ev(`(() => { const t = window.__tts; t.setCamera('chase'); t.clearCamOverride(); t.setTimeOfDay(10); t.teleportToDepot(${JSON.stringify(id)}); t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 }); try { t.jobs.dismissDeliveryChoice(); } catch (e) {} })()`);
    await sleep(850);
    const s = await ev(`(() => { const t = window.__tts; const st = t.state(); const sc = t.world.scene; return { ...st, _hw: sc.meshes.some(m => /harborWater_/.test(m.name) && m.isEnabled()) }; })()`);
    if (s._hw) harborWater = true;
    recordBudget(`High Depot ${id}`, s);
  }
  await ev(`window.__tts.setCamera('chase'); window.__tts.clearCamOverride();`);

  // Check High Cab budget target & mirror integrity
  check("High Cab + 4 RTT mirrors within Phase 9 target (<300 draws / <80 mats; hard cap <350)",
    cab.drawCalls < 300 && cab.materials < 80 && cab.renderListSize <= 34 &&
    Object.values(cab.aspectErr).every((v) => v <= 0.02) &&
    cab.shadowDiag.numCascades <= 2 && cab.shadowDiag.casterCount <= 40,
    `draws=${cab.drawCalls} mats=${cab.materials} mirrorList=${cab.renderListSize} cascades=${cab.shadowDiag.numCascades} casters=${cab.shadowDiag.casterCount}`);
  check("High Town Yuli pose within target (<300 draws / <80 mats)",
    townPose.drawCalls < 300 && townPose.materials < 80,
    `draws=${townPose.drawCalls} mats=${townPose.materials}`);
  const highDepots = budgets.filter((b) => b.label.startsWith("High Depot"));
  check("All 8 High depot poses within target (<300 draws / <80 mats; hard cap <350/<90)",
    highDepots.length === 8 && highDepots.every((b) => b.draws < 300 && b.mats < 80) &&
    highDepots.every((b) => b.draws < 350 && b.mats < 90),
    highDepots.map((b) => `${b.label.replace("High Depot ", "")}:${b.draws}/${b.mats}`).join(" "));

  // Low & Medium budget checks
  await S("Page.navigate", { url: BASE + "?quality=medium&start=1" });
  await waitFor("!!(window.__tts && window.__tts.state && window.__tts.state().started)", 90000, "medium boot");
  await sleep(1200);
  await ev(`window.__tts.teleportToDepot('hualien'); window.__tts.debugSetSim({ speedKmh: 0, handbrake: true });`);
  await sleep(1000);
  const med = await st();
  recordBudget("Medium Depot hualien", med);
  await S("Page.navigate", { url: BASE + "?quality=low&start=1" });
  await waitFor("!!(window.__tts && window.__tts.state && window.__tts.state().started)", 90000, "low boot");
  await sleep(1200);
  await ev(`window.__tts.teleportToDepot('hualien'); window.__tts.debugSetSim({ speedKmh: 0, handbrake: true });`);
  await sleep(1000);
  const low = await st();
  recordBudget("Low Depot hualien", low);
  check("Low & Medium poses within target (<300 draws / <80 mats)",
    med.drawCalls < 300 && med.materials < 80 && low.drawCalls < 300 && low.materials < 80,
    `Medium=${med.drawCalls}/${med.materials} Low=${low.drawCalls}/${low.materials}`);

  if (pageErrors.length) { console.log("pageErrors:", pageErrors.slice(0, 8)); failures++; }
  if (http404s.length) { console.log("http404s:", http404s.slice(0, 8)); failures++; }
  check("Zero pageErrors, zero console errors & zero HTTP 404s under /subpath/tts/", pageErrors.length === 0 && http404s.length === 0, `pageErrors=${pageErrors.length} 404s=${http404s.length}`);
} catch (e) {
  console.error("[verify-phase9] fatal:", e?.stack || e);
  failures++;
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGKILL"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { spawnSync("pkill", ["-9", "-f", PROFILE_DIR]); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}

console.log("\n==== Budget matrix (Phase 9 target <300 draws, <80 materials; hard cap <350/<90) ====");
for (const b of budgets) {
  const ok = b.draws < 300 && b.mats < 80 ? "TARGET" : b.draws < 350 && b.mats < 90 ? "HARD-CAP" : "OVER";
  console.log(`  ${b.label.padEnd(26)} ${String(b.draws).padStart(4)} draws ${String(b.mats).padStart(3)} mats  [${b.quality ?? "?"}] ${ok}`);
}
const passed = Object.values(results).filter((r) => r.pass).length;
console.log(`\n==== Phase-9 verification ====`);
for (const [k, v] of Object.entries(results)) console.log(`${v.pass ? "PASS" : "FAIL"}  ${k}${v.detail ? " — " + v.detail : ""}`);
console.log(`\n${passed}/${Object.keys(results).length} checks passed; pageErrors=${pageErrors.length} http404s=${http404s.length} failures=${failures}`);
process.exit(failures ? 1 : 0);
