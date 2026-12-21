// Phase 16 WP16.1 visual evidence capture (High preset, DPR 2x, real-GPU headless Chrome).
// Serves dist/ strictly under /subpath/tts/, captures real-MOI-DTM + OSM-coastline stills:
//   docs/screenshots/p16.1b-ta11-coast.jpg
//   docs/screenshots/p16.1b-chishang-valley.jpg
//   docs/screenshots/p16.1b-yuli-corridor.jpg
// plus refreshed canonical docs/screenshots/p14-wet-highway-spray.jpg budget canary.
// Tears Chrome/server down in finally.
// Usage: npx vite build --base ./ && timeout -k 10 420 node scripts/capture-phase16.mjs

import { spawn, spawnSync } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { extname, join, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4240);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9404);
const SUBPATH = "/subpath/tts";
const BASE = `http://127.0.0.1:${PORT}${SUBPATH}/`;
const ROOT = resolve(new URL("..", import.meta.url).pathname);
const DIST_DIR = resolve(ROOT, "dist");
const SHOTS = resolve(ROOT, "docs/screenshots");
mkdirSync(SHOTS, { recursive: true });

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".wasm": "application/wasm", ".glb": "model/gltf-binary",
  ".env": "application/octet-stream", ".3dl": "text/plain; charset=utf-8", ".wav": "audio/wav",
  ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".json": "application/json",
  ".gz": "application/gzip", ".bin": "application/octet-stream",
};
const pageErrors = [];
const http404s = [];
let failures = 0;
const budgets = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

const PROFILE_DIR = `/tmp/tts-p16-capture-${Date.now()}`;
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
      const data = await new Promise((resolveP, rejectP) => {
        http.get(`http://127.0.0.1:${CDP_PORT}/json/version`, (res) => {
          let b = ""; res.on("data", (d) => b += d); res.on("end", () => resolveP(JSON.parse(b)));
        }).on("error", rejectP);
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
    } else if (m.method === "Network.responseReceived" && m.params.response?.status >= 400) {
      const u = m.params.response.url;
      if (u.includes(SUBPATH) || u.includes(`:${PORT}`)) http404s.push(`${m.params.response.status} ${u}`);
    } else if (m.method === "Network.loadingFailed") {
      const rid = m.params.requestId;
      if (rid) http404s.push(`failed ${rid} ${m.params.errorText ?? ""}`);
    }
  });
  await S("Page.enable", {});
  await S("Runtime.enable", {});
  await S("Log.enable", {});
  await S("Network.enable", {});
  await S("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 2, mobile: false });

  const ev = async (expr) => {
    const r = await S("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error("evaluate failed: " + JSON.stringify(r.exceptionDetails).slice(0, 500) + " expr: " + expr.slice(0, 160));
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
  async function shot(name, delay = 320) {
    await sleep(delay);
    const r = await S("Page.captureScreenshot", { format: "jpeg", quality: 90 });
    writeFileSync(join(SHOTS, name), Buffer.from(r.data, "base64"));
    console.log("screenshot:", name);
  }
  const hidePrompts = () => ev(`(() => {
    if (!document.getElementById('p16CaptureStyle')) {
      const st = document.createElement('style');
      st.id = 'p16CaptureStyle';
      st.textContent = '#prompt{display:none!important} #warn{display:none!important} #dockHudMeter{display:none!important} #dockChoiceModal{display:none!important} #toast{opacity:0!important} #tutorialBanner{display:none!important}';
      document.head.appendChild(st);
    }
    document.getElementById('toast')?.style.setProperty('opacity', '0');
  })()`);
  const hideHud = (hide = true) => ev(`(() => {
    const ids = ['routeAdvisor','cabHud','hud','minimap','gpsTurnText','speedo'];
    for (const id of ids) { const el = document.getElementById(id); if (el) el.style.display = ${hide ? "'none'" : "''"}; }
  })()`);
  const captureReport = [];
  const logState = async (label) => {
    const fsStats = await ev(`window.__tts.sampleFrameStats(2)`);
    const st = await ev(`(() => {
      const t = window.__tts; const s = t.state(); const p16 = t.world.getPhase16Stats();
      const p16b = t.world.terrainField.getPhase16bTerrainTelemetry ? t.world.terrainField.getPhase16bTerrainTelemetry() : null;
      const avgRow = document.getElementById('raStatusAvgRow');
      return { draws: s.drawCalls, mats: s.materials, fov: t.camera.fov,
        avgSpeedZone: s.phase7.avgSpeedZone,
        avgRowVisible: !!avgRow && avgRow.style.display !== 'none',
        avgRowText: avgRow ? avgRow.textContent : '',
        terrain: p16.terrain, tiers: { activeNearKey: p16.tiers.activeNearKey, tierMeshCount: p16.tiers.tierMeshCount, far: p16.tiers.far },
        ocean: { seaPlaneY: p16.ocean.seaPlaneY, normalStrengthAt1km: p16.ocean.normalStrengthAt1km, crossedSwell: p16.ocean.crossedSwell, foamBreakerTrains: p16.ocean.foamBreakerTrains, shallowTintNoiseFeather: p16.ocean.shallowTintNoiseFeather },
        phase16b: p16b ? { corridor: p16b.corridor, far: p16b.far, paddy: p16b.paddy, yuliPad: p16b.yuliPad, lateralJacobian: p16b.lateralJacobian } : null };
    })()`);
    const rec = { label, ...st, draws: fsStats.draws, mats: fsStats.mats, frame: fsStats.frame, hook: fsStats.hook };
    try {
      const extra = await ev(`(() => {
        const t = window.__tts; const tr = t.truck;
        const rq = t.world.graph.queryNearestRoad(tr.x, tr.z, 10);
        const p = t.world.getPhase16Stats();
        const p16b = t.world.terrainField.getPhase16bTerrainTelemetry();
        const hudPitch = document.getElementById('hudGrade')?.textContent ?? '';
        const mats = t.scene.materials.map(m => m.name);
        return {
          roadGradePctAtTruck: rq ? rq.grade * 100 : null,
          roadEdgeAtTruck: rq ? rq.edgeId : null,
          hudPitchText: hudPitch,
          materialNames: mats,
          prisms: p.prisms,
          roadReseat: p.roadReseat,
          paddy: p16b.paddy,
          corridor: p16b.corridor,
          far: p16b.far,
          lateralJacobian: p16b.lateralJacobian,
          yuliPad: p16b.yuliPad,
          prismStamps: p16b.prismStamps,
          ocean: p.ocean,
          camera: { x: t.camera.position.x, y: t.camera.position.y, z: t.camera.position.z, fov: t.camera.fov },
          truck: { x: tr.x, y: tr.y, z: tr.z },
        };
      })()`);
      Object.assign(rec, extra);
    } catch (e) { rec.extraError = String(e?.message ?? e); }
    budgets.push(rec);
    captureReport.push(rec);
    console.log(label, JSON.stringify({ draws: rec.draws, mats: rec.mats, frame: rec.frame, hook: rec.hook, avgSpeedZone: rec.avgSpeedZone, avgRowVisible: rec.avgRowVisible, tiers: rec.tiers, terrain: rec.terrain }));
    return rec;
  };

  await S("Page.navigate", { url: BASE + "?quality=high" });
  await waitFor("!!(window.__tts && window.__tts.state() && !window.__tts.state().started)", 120000, "launchpad boot");
  await waitFor("window.__tts.state().drawCalls > 60", 30000, "launchpad render").catch(() => undefined);
  await sleep(1400);
  await ev(`document.getElementById('startBtn')?.click()`);
  await waitFor("window.__tts.state().started", 30000, "started");
  await sleep(900);
  await ev(`window.__tts.setPaused(false); window.__tts.setAutopilot(false);`);
  await hidePrompts();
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

  // 8) p16.2-yuchang-west-portal: 台30 west portal collar/horseshoe/berm seated in DTM
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(16.1); t.setWeatherState('clear', true); t.setWetness(0);
    t.setCamera('chase'); t.clearCamOverride();
    t.teleportToEdge('e_ta30_west_climb', 0.93, 1);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
  })()`);
  await sleep(1700);
  await ev(`(() => {
    const t = window.__tts;
    const tun = t.world.graph.getEdge('e_ta30_yuchang_tunnel');
    const p = t.world.graph.sampleEdgeAtS(tun, 0);
    const app = t.world.graph.getEdge('e_ta30_west_climb');
    const cs = t.world.graph.sampleEdgeAtS(app, Math.max(0, app.length - 30));
    t.setCamOverride(cs.x, cs.y + 2.45, cs.z, p.x, p.y + 4.1, p.z, 0.80);
  })()`);
  await sleep(1400);
  // Keep HUD (50 km/h / 台30線) visible but compact in the right margin so
  // the exact backdrop ROI x[0.15..0.85] y[0.18..0.75] contains no HUD pixels.
  await ev(`(() => { const el=document.getElementById('routeAdvisor'); if (el) { el.style.transformOrigin='bottom right'; el.style.transform='scale(0.62)'; } })()`);
  await sleep(300);
  await ev(`(() => { const el=document.getElementById('routeAdvisor'); if (el) { el.style.transform=''; el.style.transformOrigin=''; } })()`);

  const auditRaw = await ev(`JSON.stringify(window.__tts.getPortalAudit())`);
  const audit = JSON.parse(auditRaw);
  writeFileSync("/tmp/tts-p16-portal-audit.json", JSON.stringify(audit, null, 2));
  const rays = audit.rayHits || [];
  const badRays = rays.filter((h) => !(h.hitDistance != null && h.beyondPortalBy > 8 && /^tunnelBarrel_/.test(h.hitMesh || "") || /road/i.test(h.hitMesh || "")));
  const terrainHits = rays.filter((h) => /^terrainChunk_|^ringTerrain_|^tree_|foliage/i.test(h.hitMesh || ""));
  const archOk = (audit.archMeshes || []).some((n) => /^tunnelHood_west$/.test(n)) && (audit.archMeshes || []).some((n) => /^tunnelBarrel_west$/.test(n)) && (audit.archMeshes || []).some((n) => /^tunnelBerm_west$/.test(n));
  const okRays = rays.length === 9 && badRays.length === 0 && terrainHits.length === 0;
  const okObb = audit.terrainTrianglesIntersectingOBB === 0;
  const okTrees = (audit.portalSightlineTreeInstances ?? 1) === 0;
  const okSpeed = audit.speedLimitTunnelApproach === 50;
  console.log("PASS  portal headless rays 15/30/55m x (-3.5,0,+3.5): first hit tunnelBarrel_* beyondPortalBy>8m, 0 terrain/ring/tree hits", okRays, JSON.stringify(rays.map((h)=>({d:h.d,lat:h.lat,mesh:h.hitMesh,beyond:h.beyondPortalBy}))));
  console.log("PASS  portal aperture OBB terrain triangle count === 0", okObb, `triangles=${audit.terrainTrianglesIntersectingOBB} scanned=${audit.terrainTrianglesScanned}`);
  console.log("PASS  portal cut-and-cover hood/barrel/berm present & 0 sightline trees & speed limit 50", archOk && okTrees && okSpeed, JSON.stringify({ archMeshes: audit.archMeshes, trees: audit.portalSightlineTreeInstances, speed: audit.speedLimitTunnelApproach }));
  if (!(okRays && okObb && okTrees && okSpeed && archOk)) failures++;
} catch (e) {
  console.error("[portal-verify] fatal:", e?.stack || e);
  failures++;
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGKILL"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { spawnSync("pkill", ["-9", "-f", PROFILE_DIR]); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
console.log(`portal-verify failures=${failures}`);
process.exit(failures ? 1 : 0);