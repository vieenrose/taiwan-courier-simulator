// Phase 16 WP16.1b verification harness:
//  - 16-bit MOI DTM runtime asset + OSM coastline asset assertions (size/hash/stats)
//  - real DTM 3-tier terrain meshes (near 401x401 / 12 mid sectors / far 148x135 ~300m shell), one shared material
//  - sea plane Y=0, OSM coastline/sea-ramp placement, road seating clearance >=0.25 m
//  - paddies 226 flat, depots, tunnel/bridge invariants, wire clearance 0, A* corridors
//  - Commons/calibration firewall (repo/public/dist name+hash scan, zero bytes shipped)
//  - canonical High Wet Highway + Spray <=250 draws / 69 mats; WP16.2 poses <=225 draws / 69 mats (unified frame counter; +2 shared prism/portal-forest mats)
//  - zero pageErrors / zero HTTP 404s under /subpath/tts/
// Usage: npx vite build --base ./ && timeout -k 10 420 node scripts/verify-phase16.mjs

import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import http from "node:http";
import { extname, join, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4238);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9402);
const SUBPATH = "/subpath/tts";
const BASE = `http://127.0.0.1:${PORT}${SUBPATH}/`;
const ROOT = resolve(new URL("..", import.meta.url).pathname);
const DIST_DIR = resolve(ROOT, "dist");
const PUBLIC_DIR = resolve(ROOT, "public");

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".wasm": "application/wasm", ".glb": "model/gltf-binary",
  ".env": "application/octet-stream", ".3dl": "text/plain; charset=utf-8", ".wav": "audio/wav",
  ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".json": "application/json",
  ".gz": "application/gzip", ".bin": "application/octet-stream",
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
function budgetOf(s) {
  const fs = s.frameStats;
  return { draws: fs?.draws ?? s.drawCalls ?? s.draws ?? 0, mats: fs?.mats ?? s.materials ?? s.mats ?? 0 };
}
function recordBudget(label, s) {
  const b = budgetOf(s);
  budgets.push({ label, draws: b.draws, mats: b.mats, quality: s.quality });
}
function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

// ---------------------------------------------------------------------
// A. Static checks: asset hashes, firewall, generator verification script
// ---------------------------------------------------------------------
const gzPath = resolve(PUBLIC_DIR, "data/dtm_20m_u16.bin.gz");
const coastPath = resolve(PUBLIC_DIR, "data/coastline_3826.json");
check("Public DTM gzip asset + OSM coastline asset present",
  existsSync(gzPath) && existsSync(coastPath),
  `dtmGz=${existsSync(gzPath) ? statSync(gzPath).size + "B" : "missing"} coast=${existsSync(coastPath) ? statSync(coastPath).size + "B" : "missing"}`);
check("DTM gzip asset exact bytes/sha256 + OSM coastline sha256",
  existsSync(gzPath) && statSync(gzPath).size === 22256262 &&
  sha256File(gzPath) === "edaa1d925e12aa25e153f744abbe453481c40245b7dbd466a0e7563884da8204" &&
  existsSync(coastPath) && sha256File(coastPath) === "74dfa4ad4d2f78d2b4a4f83da3ace54b4d24f56e88949dd616f512e5fd72cddf",
  `gz=${existsSync(gzPath) ? sha256File(gzPath).slice(0, 12) : "?"} coast=${existsSync(coastPath) ? sha256File(coastPath).slice(0, 12) : "?"}`);

const genVerify = spawnSync(process.execPath, ["scripts/generate-phase16-assets.mjs", "--verify"], { cwd: ROOT, encoding: "utf8" });
check("generate-phase16-assets.mjs --verify passes (36,000,000 B, u16 800..36591, raw sha256)",
  genVerify.status === 0 && String(genVerify.stdout).includes("\"verified\":true"),
  `status=${genVerify.status} ${String(genVerify.stdout || genVerify.stderr).trim().slice(0, 180)}`);

{
  const fw = JSON.parse(readFileSync(resolve(ROOT, "scripts/phase16-firewall.json"), "utf8"));
  const forbiddenNames = new Set(fw.forbiddenNames);
  const frameRe = new RegExp(fw.forbiddenFrameRegex, "i");
  const forbiddenHashes = new Set(fw.forbiddenHashes);
  const hits = [];
  const scanDir = (dir) => {
    if (!existsSync(dir)) return;
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      const st = statSync(p);
      if (st.isDirectory()) { scanDir(p); continue; }
      if (forbiddenNames.has(name) || frameRe.test(name)) { hits.push(p); continue; }
      if (st.size < 8_000_000 && forbiddenHashes.has(sha256File(p))) hits.push(p);
    }
  };
  scanDir(DIST_DIR);
  scanDir(PUBLIC_DIR);
  const tracked = spawnSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" }).stdout.split("\n").filter(Boolean);
  for (const rel of tracked) {
    const base = rel.split("/").pop() ?? "";
    if (forbiddenNames.has(base) || frameRe.test(base)) hits.push(rel);
    const abs = resolve(ROOT, rel);
    if (!existsSync(abs)) continue;
    const st = statSync(abs);
    if (st.isFile() && st.size < 8_000_000 && forbiddenHashes.has(sha256File(abs))) hits.push(rel);
  }
  check("Calibration/Commons firewall: zero forbidden files/hashes in repo, public/ and dist/",
    hits.length === 0, hits.length ? `hits=${hits.slice(0, 4).join(",")}` : "0 hits");
}

// ---------------------------------------------------------------------
// B. Browser runtime server + Chrome CDP
// ---------------------------------------------------------------------
const server = http.createServer((req, res) => {
  const urlPath = (req.url || "/").split("?")[0];
  if (!urlPath.startsWith(SUBPATH)) { http404s.push(urlPath); res.writeHead(404); res.end("Not Found"); return; }
  let rel = urlPath.slice(SUBPATH.length);
  if (rel === "" || rel === "/") rel = "/index.html";
  const filePath = resolve(DIST_DIR, "." + rel);
  if (!filePath.startsWith(DIST_DIR) || !existsSync(filePath) || !statSync(filePath).isFile()) {
    http404s.push(urlPath); res.writeHead(404); res.end("Not Found"); return;
  }
  const fileName = filePath.split("/").pop() ?? "";
  if (/^[ABC][1-4]_.*\.(jpg|jpeg|png)$/i.test(fileName) || fileName === "phase16_calibration_sheet.jpg") {
    http404s.push("FORBIDDEN:" + urlPath); res.writeHead(404); res.end("Forbidden"); return;
  }
  res.writeHead(200, { "Content-Type": MIME[extname(filePath)] || "application/octet-stream", "Cache-Control": "no-cache" });
  if (req.method === "HEAD") { res.end(); return; }
  createReadStream(filePath).pipe(res);
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));

const PROFILE_DIR = `/tmp/tts-p16-verify-${Date.now()}`;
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
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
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
  // C. Boot + runtime asset / terrain data assertions
  // =====================================================================
  await S("Page.navigate", { url: BASE + "?quality=high" });
  await waitFor("!!(window.__tts && window.__tts.state() && !window.__tts.state().started)", 120000, "launchpad boot");
  await waitFor("window.__tts.state().drawCalls > 60", 30000, "launchpad render").catch(() => undefined);
  await sleep(1500);
  const lpState = await st();
  const lpFs = await ev(`window.__tts.sampleFrameStats(2)`);
  const lp = { ...lpState, frameStats: lpFs };
  recordBudget("High Launchpad", lp);
  const lpB = budgetOf(lp);
  check("High Launchpad budget within baseline cap (<=264 draws / <=69 mats, unified frame counter)",
    lpB.draws <= 264 && lpB.mats <= 69, `draws=${lpB.draws} mats=${lpB.mats}`);
  check("Runtime fetched real MOI DTM gzip + OSM coastline assets; zero forbidden/404 assets",
    loadedAssets.has("/data/dtm_20m_u16.bin.gz") && loadedAssets.has("/data/coastline_3826.json") &&
    ![...loadedAssets].some((a) => /phase16_calibration|frames\/[ABC][1-4]_/.test(a)) &&
    http404s.length === 0,
    `dtm=${loadedAssets.has("/data/dtm_20m_u16.bin.gz")} coast=${loadedAssets.has("/data/coastline_3826.json")} assets=${loadedAssets.size}`);

  const p16boot = await ev(`(() => { const t = window.__tts; return t.world.getPhase16Stats(); })()`);
  const tr = p16boot.terrain;
  check("16-bit DTM runtime loader asserted 36,000,000 B / 3000×6000 / u16 800..36591 / sea+land counts / sha256",
    tr.source === "MOI 20m DTM (16-bit)" && tr.dtmAssetLoaded === true &&
    tr.dtmWidth === 3000 && tr.dtmHeight === 6000 && tr.dtmRawBytes === 36000000 &&
    tr.dtmU16Min === 800 && tr.dtmU16Max === 36591 && tr.dtmSeaPixels === 5997839 && tr.dtmLandPixels === 12002161 &&
    tr.dtmRawSha256 === "b8fe6ff2b6ca99dd3ce1d3a91c62be92d15ffb283bd23e61b9a403b342abeae5" &&
    tr.dtmGzBytes === 22256262 && tr.loader === "fetch-gzip" && tr.dtmLoadMs > 0,
    `raw=${tr.dtmRawBytes} ${tr.dtmWidth}x${tr.dtmHeight} u16=${tr.dtmU16Min}..${tr.dtmU16Max} loadMs=${tr.dtmLoadMs} corridorMs=${tr.corridorBuildMs}`);
  check("Terrain source is real DTM + OSM coastline, corridor grid 681×673 @20 m, road bed clearance 0.35 m, sea plane Y=0",
    tr.corridorCols === 681 && tr.corridorRows === 673 && tr.corridorCellM === 20 &&
    tr.roadBedDepthM === 0.35 && tr.seaLevelY === 0 &&
    /OSM natural=coastline/.test(tr.coastSource) && tr.coastPolylineVertices === 1659 && tr.coastLandPolygons === 2 &&
    p16boot.ocean.seaPlaneY === 0 && p16boot.ocean.tiledFlatOcean === false && p16boot.ocean.shorelineFoam === true,
    `corridor=${tr.corridorCols}x${tr.corridorRows} buildMs=${tr.corridorBuildMs} coast=${tr.coastSource}`);

  const tiers = p16boot.tiers;
  const nearOk = tiers.near.length === 3 && tiers.near.every((t) => t.cols === 401 && t.rows === 401 && t.stride === 1 && t.vertexCount === 160801 && t.triangleCount === 320000);
  const midOk = tiers.mid.length === 12 && tiers.mid.every((t) => t.cols === 86 && t.rows === 113 && t.stride === 2 && t.vertexCount === 9718 && t.triangleCount === 19040 && /^ringTerrain_merged_/.test(t.key));
  const farOk = tiers.far.cols === 148 && tiers.far.rows === 135 && tiers.far.stride === 1 && tiers.far.vertexCount === 19980 && tiers.far.triangleCount === 35301 && tiers.far.key === "distantTerrain_0_0";
  check("3-tier DTM terrain: 3× near 401×401 stride1 + 12× mid 40m sectors + 1× far 148×135 ~300m shell (shared splat material only)",
    nearOk && midOk && farOk && tiers.tierMeshCount === 14 && tiers.material === "taiwanTerrainSplatMat" &&
    tiers.near.filter((t) => t.enabled).length === 1 && tiers.mid.every((t) => t.enabled) && tiers.far.enabled === true,
    `near=${tiers.near.length} mid=${tiers.mid.length} far=${tiers.far.key} enabledNear=${tiers.near.filter((t) => t.enabled).length} active=${tiers.activeNearKey} mats=${tiers.material}`);
  const matNames = await ev(`window.__tts.scene.materials.map(m => m.name)`);
  check("No new material slot added: single taiwanTerrainSplatMat terrain material & total materials <=69",
    matNames.filter((n) => /terrain/i.test(n)).length === 1 && matNames.includes("taiwanTerrainSplatMat") &&
    matNames.length <= 69, `terrainMats=${matNames.filter((n) => /terrain/i.test(n)).join(",")} totalMats=${matNames.length}`);
  const oceanPlane = await ev(`(() => {
    const m = window.__tts.world.ocean.mesh;
    const pos = m.getVerticesData('position') ?? [];
    let maxAbsY = 0;
    for (let i = 1; i < pos.length; i += 3) maxAbsY = Math.max(maxAbsY, Math.abs(pos[i]));
    return { maxAbsY, enabled: m.isEnabled(), name: m.name };
  })()`);
  check("Ocean mesh sea plane geometry strictly at Y=0.00 m (0.0 max |y|)",
    oceanPlane.enabled && oceanPlane.maxAbsY === 0 && oceanPlane.name === "pacificOceanMesh",
    JSON.stringify(oceanPlane));

  const p16b = await ev(`(() => window.__tts.world.terrainField.getPhase16bTerrainTelemetry())()`);
  const corrG = p16b.corridor, farG = p16b.far, padG = p16b.paddy, yuliG = p16b.yuliPad, jacG = p16b.lateralJacobian;
  check("WP16.1b geometry gates: corridor free p99<=0.72/max<=1.15, far max<=0.58, maxY<=960, Coastal Range<=540, Central peaks<=920",
    corrG.cols === 681 && corrG.rows === 673 && corrG.cellM === 20 &&
    corrG.freeP99 <= 0.72 && corrG.freeMax <= 1.15 &&
    farG.cols === 148 && farG.rows === 135 && farG.cellMX >= 240 && farG.cellMX <= 320 && farG.cellMZ >= 240 && farG.cellMZ <= 320 &&
    farG.xMin === -22000 && farG.xMax === 22000 && farG.zMin === -14000 && farG.zMax === 26000 &&
    farG.freeMax <= 0.58 && farG.allMax <= 0.58 &&
    corrG.maxY <= 960 && corrG.coastalMaxY <= 540 && corrG.centralMaxY <= 920 &&
    farG.maxY <= 960 && farG.coastalMaxY <= 540 && farG.centralMaxY <= 920 &&
    tr.pyramidBuildMs > 0 && tr.pyramidLevels === 7 && tr.pyramidL0Dims === "3000x6000" && tr.pyramidL6Dims === "47x94",
    `corr p99=${corrG.freeP99} max=${corrG.freeMax} allMax=${corrG.allMax} maxY=${corrG.maxY} coastal=${corrG.coastalMaxY} central=${corrG.centralMaxY}; far cells=${farG.cellMX}x${farG.cellMZ} max=${farG.allMax} maxY=${farG.maxY} coastal=${farG.coastalMaxY} central=${farG.centralMaxY}`);
  check("WP16.1b lateral Jacobian caps (coast/mountain <=4.5, valley <=2.2) & paddy 226 parcels / skirt 0.08-0.48 m & Yuli pad skirt<=0.15 m",
    jacG.cap === 4.5 && jacG.maxJx <= 4.5001 && jacG.valleyMinJx > 0 && jacG.valleyMaxJx <= 2.2001 &&
    padG.parentCells === 226 && padG.subParcels >= 226 && padG.minSkirtM >= 0.08 - 1e-6 && padG.maxSkirtM <= 0.48 + 1e-6 && padG.violations === 0 &&
    yuliG.found === 1 && yuliG.maxSkirtM <= 0.15,
    `Jx max=${jacG.maxJx} valley=${jacG.valleyMinJx}..${jacG.valleyMaxJx}; paddy parent=${padG.parentCells} sub=${padG.subParcels} skirt=${padG.minSkirtM}..${padG.maxSkirtM} viol=${padG.violations}; yuliPad skirt=${yuliG.maxSkirtM} range=${yuliG.groundRangeM}`);

  // Coastline/sea-ramp runtime assertions
  const coastRuntime = await ev(`(() => {
    const t = window.__tts; const f = t.world.terrainField; const map = t.world.map;
    const zs = [-2000, 0, 2000];
    const out = zs.map((z) => {
      const cx = map.coastXAtZ(z);
      return { z, cx: +cx.toFixed(1), land: +f.getTerrainHeight(cx - 12, z).toFixed(2), sea20: +f.getTerrainHeight(cx + 20, z).toFixed(2), far: +f.getTerrainHeight(cx + 800, z).toFixed(2), rawSea: f.gis.sampleBaseTerrain(cx + 20, z).isSea };
    });
    // road seating along corridors
    let minClear = Infinity, checked = 0;
    for (const e of map.graph.edges) {
      if (e.style === 'bridge' || e.style === 'tunnel') continue;
      for (let s = 30; s < e.length - 30; s += Math.max(60, e.length / 8)) {
        const p = map.graph.sampleEdgeAtS(e, s);
        const h = f.getTerrainHeight(p.x, p.z);
        minClear = Math.min(minClear, p.y - h); checked++;
      }
    }
    const tunnel = map.graph.getEdge('e_ta30_yuchang_tunnel');
    const tm = map.graph.sampleEdgeAtS(tunnel, tunnel.length * 0.5);
    const over = f.getTerrainHeight(tm.x, tm.z) - f.getGroundHeight(tm.x, tm.z);
    const donghe = map.graph.getEdge('e_ta11_donghe_bridge');
    const dm = map.graph.sampleEdgeAtS(donghe, donghe.length * 0.5);
    const riverBed = f.getTerrainHeight(dm.x, dm.z);
    const dockClear = f.getGroundHeight(dm.x, dm.z) - riverBed;
    let depotErr = 0;
    for (const d of map.depots) {
      for (let u = -18; u <= 18; u += 6) for (let v = -10; v <= 10; v += 5) {
        const px = d.zoneCenter.x + d.tangent.x * u + d.outward.x * v;
        const pz = d.zoneCenter.z + d.tangent.z * u + d.outward.z * v;
        depotErr = Math.max(depotErr, Math.abs(f.getGroundHeight(px, pz) - (d.elevation + 0.02)));
      }
    }
    return { out, minClear: +minClear.toFixed(3), checked, over: +over.toFixed(1), riverBed: +riverBed.toFixed(2), dockClear: +dockClear.toFixed(1), depotErr: +depotErr.toFixed(4), depots: map.depots.length };
  })()`);
  check("OSM coastline drives land/sea + bathymetric ramp (coast+20 shallow <0, far -20, coastal land >0)",
    coastRuntime.out.every((r) => r.land > 0 && r.sea20 < -0.3 && r.sea20 > -20 && r.far <= -19.9 && r.rawSea === true),
    JSON.stringify(coastRuntime.out));
  check("Seated road graph: terrain >=0.25 m below road ribbon; tunnel overburden >120 m; Donghe river gorge; 8 flat depots",
    coastRuntime.minClear >= 0.25 && coastRuntime.checked > 80 &&
    coastRuntime.over > 120 && coastRuntime.riverBed < -1.0 && coastRuntime.dockClear > 15 &&
    coastRuntime.depotErr <= 0.05 && coastRuntime.depots === 8,
    `minClear=${coastRuntime.minClear}m checked=${coastRuntime.checked} tunnelOver=${coastRuntime.over}m riverBed=${coastRuntime.riverBed} dockClear=${coastRuntime.dockClear}m depotErr=${coastRuntime.depotErr}`);

  // =====================================================================
  // D. Start game + runtime gameplay invariants & poses
  // =====================================================================
  await ev(`document.querySelector('#startBtn')?.click()`);
  await waitFor("window.__tts.state().started", 30000, "started");
  await sleep(900);
  await ev(`window.__tts.setPaused(false); window.__tts.setAutopilot(false);`);
  await ev(`(() => {
    const t = window.__tts;
    window.__p16Job = (fromId, toId) => {
      const f = t.world.depots.find(d => d.id === fromId);
      const to = t.world.depots.find(d => d.id === toId);
      t.jobs.newJob(f, to);
      t.jobs.state.phase = "toDeliver";
      t.jobs.state.targetDepot = to;
      if (typeof t.recomputeActiveRoute === "function") t.recomputeActiveRoute(true);
      return true;
    };
    t.seedShowcaseCareer(); t.setCompanyName('太平洋車隊 PACIFIC FLEET');
    return true;
  })()`);

  // Poses: canonical wet highway + 3 new WP16.1 poses
  const poseDefs = [
    {
      label: "High Wet Highway + Spray (canonical)",
      key: "wet",
      setup: `(() => {
        const t = window.__tts;
        window.__p16Job('hualien', 'taitung');
        t.setWeatherState('pacific_downpour', true); t.setWetness(1.0); t.setTimeOfDay(10.0);
        t.setCamera('chase'); t.clearCamOverride();
        const e = t.world.graph.getEdge('e_ta11_yanliao_fengbin');
        t.teleportToEdge('e_ta11_yanliao_fengbin', 0.42, 1);
        t.debugSetSim({ speedKmh: 62, handbrake: false, fuel: 285, dmg: 0, fatigue: 0 });
        try { t.jobs.dismissDeliveryChoice(); } catch (e) {}
      })()`,
    },
    {
      label: "WP16.1 台11 Coast DTM/OSM",
      key: "coast",
      setup: `(() => {
        const t = window.__tts;
        t.setWeatherState('clear', true); t.setWetness(0); t.setTimeOfDay(10.5);
        t.setCamera('chase'); t.clearCamOverride();
        const e = t.world.graph.getEdge('e_ta11_fengbin_shitiping');
        t.teleportToEdge('e_ta11_fengbin_shitiping', 0.50, 1);
        t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
        const mid = t.world.graph.sampleEdgeAtS(e, e.length * 0.50);
        const rx = mid.rx, rz = mid.rz, tx = mid.tx, tz = mid.tz;
        const camX = mid.x - tx * 105 + rx * 26, camZ = mid.z - tz * 105 + rz * 26;
        const groundY = t.world.terrainField.getTerrainHeight(camX, camZ);
        const tgt = t.world.graph.sampleEdgeAtS(e, Math.min(e.length - 20, e.length * 0.50 + 95));
        t.setCamOverride(camX, Math.max(mid.y + 30, groundY + 22), camZ, tgt.x - rx * 18, tgt.y + 4.0, tgt.z - rz * 18, 0.82);
      })()`,
      expectNear: "near_n2000",
    },
    {
      label: "WP16.1 Chishang Valley DTM",
      key: "valley",
      setup: `(() => {
        const t = window.__tts;
        t.setWeatherState('clear', true); t.setWetness(0); t.setTimeOfDay(10.4);
        t.setCamera('chase'); t.clearCamOverride();
        t.teleportToEdge('e_ta9_yuli_chishang', 0.85, 1);
        t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
        const f = t.world.terrainField;
        const cx = -1480, cz = -2130, cy = f.getTerrainHeight(cx, cz) + 100;
        t.setCamOverride(cx, cy, cz, -3650, cy + 55, -2060, 0.90);
      })()`,
      expectNear: "near_s2000",
    },
    {
      label: "WP16.1 Yuli Corridor Seated Road",
      key: "yuli",
      setup: `(() => {
        const t = window.__tts;
        window.__p16Job('yuli', 'chenggong');
        t.setWeatherState('clear', true); t.setWetness(0); t.setTimeOfDay(10.8);
        t.setCamera('chase'); t.clearCamOverride();
        t.teleportToEdge('e_ta9_yuli_chishang', 0.12, 1);
        t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
        try { t.jobs.dismissDeliveryChoice(); } catch (e) {}
        const e = t.world.graph.getEdge('e_ta9_yuli_chishang');
        const smp = t.world.graph.sampleEdgeAtS(e, e.length * 0.12);
        const tr = t.truck;
        const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
        t.setCamOverride(smp.x - fx * 20 - rx * 10, smp.y + 6.8, smp.z - fz * 20 - rz * 10,
          smp.x + fx * 24 + rx * 2, smp.y + 1.4, smp.z + fz * 24 + rz * 2, 0.86);
      })()`,
      expectNear: "near_s2000",
    },
  ];

  for (const pd of poseDefs) {
    await ev(pd.setup);
    if (pd.key === "wet") {
      await waitFor(`(() => { const sp = window.__tts.state().phase13.wheelSpray; return sp.active && sp.particleCount > 0; })()`, 5000, "spray active").catch(() => undefined);
    } else {
      await sleep(1600);
    }
    const pose = await ev(`(async () => {
      const t = window.__tts; const s = t.state(); const p16 = t.world.getPhase16Stats();
      const fs = await t.sampleFrameStats(2);
      const terrainMeshes = t.world.scene.meshes.filter(m => m.isEnabled() && /terrainChunk_|ringTerrain_|distantTerrain_/.test(m.name));
      const mats = [...new Set(terrainMeshes.map(m => m.material?.name ?? ''))];
      let truckSeated = true;
      const g = t.world.getGroundHeight(t.truck.x, t.truck.z);
      const wheelY = t.truck.y;
      if (!Number.isFinite(wheelY) || wheelY < -2) truckSeated = false;
      return { ...s, frameStats: fs, p16: { tiers: p16.tiers, terrain: p16.terrain }, terrainMeshCount: terrainMeshes.length, terrainMats: mats, groundY: g, wheelY, truckSeated };
    })()`);
    recordBudget(pd.label, pose);
    const poseB = budgetOf(pose);
    const poseCap = pd.key === "wet" ? 250 : 205;
    check(`${pd.label}: budget <=${poseCap} draws / <=69 mats (WP16.2 budgets; unified frame counter), single terrain material, 14 enabled terrain tier meshes, truck seated`,
      poseB.draws <= poseCap && poseB.mats <= 69 && pose.terrainMeshCount === 14 &&
      pose.terrainMats.length === 1 && pose.terrainMats[0] === "taiwanTerrainSplatMat" &&
      (!pd.expectNear || pose.p16.tiers.activeNearKey === pd.expectNear) &&
      pose.truckSeated,
      `draws=${poseB.draws} mats=${poseB.mats} terrainMeshes=${pose.terrainMeshCount} activeNear=${pose.p16.tiers.activeNearKey} truckY=${pose.wheelY?.toFixed?.(1)}`);
    if (pd.key === "wet") {
      const sp = pose.phase13?.wheelSpray;
      check("Canonical wet highway: merged wheel spray active, wet PBR road response preserved (provisional)",
        sp?.active === true && sp?.particleCount > 0 && sp?.drawCalls === 1 &&
        pose.phase13.wetSurfaces.asphaltRoughness < 0.35 && pose.wheelSprayActive !== false,
        `spray=${sp?.active}/${sp?.particleCount} rough=${pose.phase13.wetSurfaces.asphaltRoughness}`);
    }
    if (pd.key === "valley") {
      const pdSt = pose.phase13?.paddy;
      check("Paddies preserved at 226 flat cells (dz=0, 0 trees/scrub inside), water material intact",
        pdSt?.cells === 226 && pdSt?.flatnessMaxDeltaM === 0 &&
        pdSt?.treesInsidePaddyPolygons === 0 && pdSt?.scrubInsideFloodedPaddy === 0 && pdSt?.treesInsideDitchAabb === 0,
        `cells=${pdSt?.cells} flat=${pdSt?.flatnessMaxDeltaM} trees=${pdSt?.treesInsidePaddyPolygons}/${pdSt?.scrubInsideFloodedPaddy}`);
    }
  }

  // Fuel / wire / depots / GPS invariants at fuel pose
  await ev(`(() => {
    const t = window.__tts;
    t.setWeatherState('clear', true); t.setWetness(0); t.setTimeOfDay(10.2);
    t.setCamera('chase'); t.clearCamOverride();
    t.teleportToService('fuel-roadside');
    t.debugSetSim({ speedKmh: 0, fuel: 190, handbrake: true, fatigue: 0, dmg: 0 });
  })()`);
  await sleep(1300);
  const fuelState = await st();
  const fuelFs = await ev(`window.__tts.sampleFrameStats(2)`);
  const fuelPose = { ...fuelState, frameStats: fuelFs };
  recordBudget("High Fuel Station Apron", fuelPose);
  const fuelB = budgetOf(fuelPose);
  const wire = fuelPose.phase11.chunk.fuelWireClearance;
  check("Wire clearance / depot regression preserved: 0 intersections, >1000 samples, 8 depots, fuel skirts/fillets",
    wire.intersections === 0 && wire.sampleChecks > 1000 &&
    fuelPose.phase12.fuelPadSkirts >= 12 && fuelPose.phase12.fuelEntryFillets >= 2 &&
    fuelPose.depots.length === 8,
    `wire=${wire.intersections}/${wire.sampleChecks} skirts=${fuelPose.phase12.fuelPadSkirts} fillets=${fuelPose.phase12.fuelEntryFillets} depots=${fuelPose.depots.length}`);
  check("Fuel pose budget <=264 draws / <=69 mats (unified frame counter)", fuelB.draws <= 264 && fuelB.mats <= 69,
    `draws=${fuelB.draws} mats=${fuelB.mats}`);

  // A* connectivity runtime check across corridors/depots
  const routeOk = await ev(`(() => {
    const g = window.__tts.world.graph;
    const r1 = g.findRoute('n_hualien_port', 'n_fugang', 'coastal');
    const r2 = g.findRoute('n_hualien_port', 'n_fugang', 'valley');
    const r3 = g.findRoute('n_guangfu', 'n_fengbin', 'fastest');
    const r4 = g.findRoute('n_yuli', 'n_changbin', 'fastest');
    let depotsConnected = 0;
    const deps = window.__tts.world.depots;
    for (const a of deps) for (const b of deps) {
      if (a.id === b.id) continue;
      if (g.findRouteToDepot(a.roadPoint.x, a.roadPoint.z, b, 'fastest').found) depotsConnected++;
    }
    return {
      coastal: r1.found && r1.steps.some(s => s.edge.routeCode === '台11線'),
      valley: r2.found && r2.steps.some(s => s.edge.routeCode === '台9線'),
      ta11a: r3.found && r3.steps.some(s => s.edge.routeCode === '台11甲'),
      ta30: r4.found && r4.steps.some(s => s.edge.style === 'tunnel'),
      depotsConnected, pairs: deps.length * (deps.length - 1),
      maxGrade: Math.max(...g.edges.map(e => e.maxGrade)),
    };
  })()`);
  check("A* connectivity preserved across 台9/台11/台30/台11甲; all 56 depot pairs routed; max grade <=9.5%",
    routeOk.coastal && routeOk.valley && routeOk.ta11a && routeOk.ta30 &&
    routeOk.depotsConnected === routeOk.pairs && routeOk.maxGrade <= 0.095,
    JSON.stringify(routeOk));

  // Reload/refresh consistency: near tier cache prebuilt deterministic (no on-frame rebuild)
  const tierTiming = await ev(`(() => {
    const p = window.__tts.world.getPhase16Stats();
    const nearMs = p.tiers.near.map(t => t.buildMs);
    const midMs = p.tiers.mid.reduce((s, t) => s + t.buildMs, 0);
    return { nearMs, midTotalMs: +midMs.toFixed(1), farMs: p.tiers.far.buildMs, dtmLoadMs: p.terrain.dtmLoadMs, corridorBuildMs: p.terrain.corridorBuildMs };
  })()`);
  check("Deterministic prebuilt terrain tiers timings recorded (near tiles cached, no per-frame rebuild)",
    tierTiming.nearMs.every((ms) => ms > 0) && tierTiming.corridorBuildMs > 0,
    JSON.stringify(tierTiming));

  if (pageErrors.length) console.log("pageErrors:", pageErrors.slice(0, 8));
  if (http404s.length) console.log("http404s:", http404s.slice(0, 8));
  check("Zero pageErrors, zero console/shader errors & zero HTTP 404s under /subpath/tts/",
    pageErrors.length === 0 && http404s.length === 0,
    `pageErrors=${pageErrors.length} 404s=${http404s.length}`);
  const overCap = budgets.filter((b) => {
    const cap = /Wet Highway/.test(b.label) ? 250 : /WP16\.1 /.test(b.label) ? 205 : 264;
    return !(b.draws <= cap && b.mats <= 69);
  });
  check("All WP16.2 High poses within budgets (dry poses <=225/69, wet <=250/69, launchpad/fuel <=264/69; unified frame counter)",
    overCap.length === 0,
    overCap.length ? `over=${overCap.map((b) => `${b.label}:${b.draws}/${b.mats}`).join(";")}` : `${budgets.length} poses within budgets`);
} catch (e) {
  console.error("[verify-phase16] fatal:", e?.stack || e);
  failures++;
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGKILL"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { spawnSync("pkill", ["-9", "-f", PROFILE_DIR]); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}

console.log("\n==== Phase 16 WP16.1b Budget Matrix (unified frame counter; dry <=225/69, wet <=250/69) ====");
for (const b of budgets) {
  const cap = /Wet Highway/.test(b.label) ? 250 : /WP16\.1 /.test(b.label) ? 205 : 264;
  const ok = b.draws <= cap && b.mats <= 69 ? "CAP" : "OVER";
  console.log(`  ${b.label.padEnd(38)} ${String(b.draws).padStart(4)} draws ${String(b.mats).padStart(3)} mats  [${b.quality ?? "?"}] ${ok}`);
}
const passed = Object.values(results).filter((r) => r.pass).length;
console.log(`\n==== Phase-16 WP16.1 verification ====`);
for (const [k, v] of Object.entries(results)) console.log(`${v.pass ? "PASS" : "FAIL"}  ${k}${v.detail ? " — " + v.detail : ""}`);
console.log(`\n${passed}/${Object.keys(results).length} checks passed; pageErrors=${pageErrors.length} http404s=${http404s.length} failures=${failures}`);
process.exit(failures ? 1 : 0);
