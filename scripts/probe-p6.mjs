// Focused diagnostic probe for playtest-phase6 failures (run3):
//  1) speed-camera fine: teleport hwy-0, force speedKmh 118 repeatedly, log tracker inputs
//  2) full-route autopilot job: accept shortest unlocked single quick job, drive it
//     with NO target teleport, log progress every 10s. Usage: node scripts/probe-p6.mjs [job|speed]
import { spawn, spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import http from "node:http";

const MODE = process.argv[2] || "both";
const PORT = Number(process.env.TTS_PORT || 4191);
const BASE = process.env.TTS_URL || `http://127.0.0.1:${PORT}/`;
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9355);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function httpGet(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => { res.resume(); res.on("end", () => resolve(res.statusCode)); }).on("error", reject);
  });
}
async function waitForHttp(url, timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if ((await httpGet(url)) < 500) return; } catch { /* retry */ }
    await sleep(400);
  }
  throw new Error("timeout waiting for " + url);
}
const preview = spawn("node_modules/.bin/vite",
  ["preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"],
  { cwd: new URL("..", import.meta.url).pathname, stdio: "ignore" });
const PROFILE_DIR = `/tmp/tts-p6-probe-${Date.now()}`;
const chrome = spawn("google-chrome", [
  "--headless=new", "--no-sandbox", "--disable-dev-shm-usage",
  "--use-gl=angle", "--enable-gpu", "--ignore-gpu-blocklist",
  `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${PROFILE_DIR}`,
  "--window-size=1280,720", "--mute-audio", "about:blank",
], { stdio: "ignore" });
let ws;
try {
  await waitForHttp(BASE, 20000);
  await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/version`, 20000);
  const ver = await new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${CDP_PORT}/json/version`, (res) => {
      res.setEncoding("utf8"); let body = "";
      res.on("data", (d) => { body += d; });
      res.on("end", () => resolve(JSON.parse(body)));
    }).on("error", reject);
  });
  ws = new WebSocket(ver.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let msgId = 0;
  const pending = new Map();
  const handlers = [];
  ws.onmessage = (evd) => {
    const m = JSON.parse(evd.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    for (const h of handlers) h(m);
  };
  const send = (method, params = {}, sessionId = undefined) => new Promise((resolve) => {
    const id = ++msgId;
    pending.set(id, (m) => resolve(m.result ?? m));
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const S = (method, params) => send(method, params, sessionId);
  handlers.push((m) => {
    if (m.sessionId !== sessionId) return;
    if (m.method === "Runtime.exceptionThrown") console.log("PAGE EXC:", m.params.exceptionDetails?.exception?.description || "?");
    else if (m.method === "Runtime.consoleAPICalled") console.log("PAGE", m.params.type + ":", m.params.args.map((a) => a.value ?? a.description ?? "").join(" "));
  });
  await S("Page.enable", {}); await S("Runtime.enable", {});
  const ev = async (expr) => {
    const r = await S("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error("evaluate failed: " + JSON.stringify(r.exceptionDetails).slice(0, 300));
    return r.result?.value;
  };
  const st = () => ev("window.__tts.state()");
  async function waitFor(fnExpr, timeoutMs, label) {
    const t0 = Date.now();
    for (;;) {
      const v = await ev(fnExpr).catch(() => undefined);
      if (v) return v;
      if (Date.now() - t0 > timeoutMs) throw new Error("timeout: " + label);
      await sleep(400);
    }
  }
  await S("Page.navigate", { url: BASE + "?start=1" });
  await waitFor("!!(window.__tts && window.__tts.state().started)", 90000, "start");
  await sleep(1500);

  if (MODE === "speed" || MODE === "both") {
    console.log("== SPEED CAMERA PROBE ==");
    await ev(`window.__tts.setAutopilot(false); window.__tts.teleportToSpeedCamera('hwy-0')`);
    await sleep(800);
    const t0 = Date.now();
    let fired = null;
    while (Date.now() - t0 < 15000) {
      await ev(`window.__tts.debugSetSim({ speedKmh: 118 })`);
      const s = await st();
      const cam = s.speedCameras.find((c) => c.id === "hwy-0");
      const d = cam ? Math.hypot(s.truck.x - cam.x, s.truck.z - cam.z) : -1;
      console.log(`  t=${((Date.now() - t0) / 1000).toFixed(1)} speedKmh=${s.truck.speedKmh.toFixed(1)} limitNow=${s.speedLimitKmh} distCam=${d.toFixed(1)} fines=${s.jobFinesNT} lastFine=${JSON.stringify(s.lastFine)} phase=${s.job.phase} paused=${s.paused}`);
      if (s.lastFine && s.lastFine.cameraId === "hwy-0") { fired = s.lastFine; break; }
      await sleep(300);
    }
    console.log("speed probe fired:", JSON.stringify(fired));
  }

  if (MODE === "kmd") {
    const dbg = await ev(`(async () => { const am = window.__tts.assetManager; const scene = window.__tts.scene; const out = {}; try { const c = await am.loadGlb('models/taiwan-kilometre-post.glb'); out.roots = c.rootNodes?.length; out.containerMeshes = c.meshes.map(m => ({ name: m.name, mat: m.material?.name ?? null, matClass: m.material?.getClassName?.() ?? null, hasColor: m.isVerticesDataPresent('color'), hasUV: m.isVerticesDataPresent('uv') })); out.containerMats = c.materials.map(m => m.name); const proto = c.instantiateModelsToScene((n) => 'dbgKm_' + n, false); out.protoRoots = proto.rootNodes.length; out.childMeshes = proto.rootNodes.flatMap(r => r.getChildMeshes(false)).map(m => ({ name: m.name, verts: m.getTotalVertices(), mat: m.material?.name ?? null, enabled: m.isEnabled(), visible: m.isVisible, kinds: ['position','normal','uv','color','tangent','matricesIndices','matricesWeights'].filter(k => m.isVerticesDataPresent(k)) })); try { const parts = proto.rootNodes.flatMap(r => r.getChildMeshes(false)); const MeshCtor = parts[0].constructor; const mergedTest = MeshCtor.MergeMeshes(parts, false, true, undefined, false, true); out.mergeTest = mergedTest ? ('ok verts=' + mergedTest.getTotalVertices()) : 'null'; if (mergedTest) mergedTest.dispose(false, false); } catch (e) { out.mergeError = String(e).slice(0, 200); } } catch (e) { out.error = String(e).slice(0, 300); } return out; })()`);
    console.log("KMDBG:", JSON.stringify(dbg, null, 1));
  }

  if (MODE === "km") {
    console.log("== KM POST VISIBILITY PROBE ==");
    const info = await ev(`(() => { const w = window.__tts.world; const e = w.graph.getEdge('e_ta11_hualien_yanliao'); const s = w.graph.sampleEdgeAtS(e, e.trimStart + 600); const px = s.x + s.rx * (e.asphaltHalfWidth + 1.35), pz = s.z + s.rz * (e.asphaltHalfWidth + 1.35); window.__tts.setCamOverride(px + s.rx * 6 - s.tx * 8, s.y + 2.0, pz + s.rz * 6 - s.tz * 8, px, s.y + 0.7, pz); return { px: Math.round(px), pz: Math.round(pz), meshNames: window.__tts.scene.meshes.filter(m => /glbKmPost/.test(m.name)).map(m => m.name + ':thin=' + (m.thinInstanceCount ?? 0) + ':enabled=' + m.isEnabled()), mats: window.__tts.scene.materials.length }; })()`);
    console.log(JSON.stringify(info, null, 1));
    await sleep(1200);
    const r = await S("Page.captureScreenshot", { format: "jpeg", quality: 85 });
    const { writeFileSync } = await import("node:fs");
    writeFileSync("/tmp/km-post-check.jpg", Buffer.from(r.data, "base64"));
    console.log("saved /tmp/km-post-check.jpg");
  }

  if (MODE === "job" || MODE === "both") {
    console.log("== JOB ROUTE PROBE ==");
    const pick = await ev(`(() => {
      const t = window.__tts; let best = null;
      for (let i = 0; i < 6 && !best; i++) {
        for (const c of t.refreshMarket()) {
          if (c.mode !== 'quick') continue;
          if (c.legs && c.legs.length >= 2) continue;
          if ((c.requiredLevel ?? 1) > 1) continue;
          if (c.distanceM < 1200) continue;
          if (!best || c.distanceM < best.distanceM) best = c;
        }
      }
      return best ? { id: best.id, fromId: best.fromId, toId: best.toId, distanceM: best.distanceM } : null;
    })()`);
    console.log("pick:", JSON.stringify(pick));
    const acc = await ev(`window.__tts.acceptContract('${pick.id}')`);
    console.log("accepted:", acc);
    await ev(`window.__tts.teleportNearDepot('${pick.fromId}', 80); window.__tts.setAutopilot(true)`);
    await sleep(1000);
    console.log("jobState:", JSON.stringify(await ev(`(() => { const j = window.__tts.jobs.getState(); return { phase: j.phase, from: j.from?.id, to: j.to?.id, coupled: window.__tts.truck.coupled }; })()`)));
    const t0 = Date.now();
    let lastLog = 0;
    while (Date.now() - t0 < 240000) {
      const s = await st().catch(() => null);
      if (!s) { await sleep(1000); continue; }
      if (s.docking?.choiceOpen) {
        console.log("  choiceOpen -> auto_skip");
        await ev(`window.__tts.chooseDockingTier('auto_skip')`);
        await sleep(800);
      }
      if (s.job.phase === "summary") { console.log("JOB DONE summary, money=", s.profile.money); break; }
      if (Date.now() - lastLog >= 10000) {
        lastLog = Date.now();
        const route = await ev(`(() => { const t = window.__tts; const j = t.jobs.getState(); const tgt = (j.phase === 'toPickup' ? j.from : j.to).id; const r = t.world.findRouteFromPosToDepot(t.truck.x, t.truck.z, tgt, 'fastest'); return { found: r.found, lenM: Math.round(r.totalLengthM || 0) }; })()`).catch((e) => ({ err: String(e).slice(0, 80) }));
        console.log(`  t=${((Date.now() - t0) / 1000).toFixed(0)}s phase=${s.job.phase} pos=(${s.truck.x.toFixed(0)},${s.truck.z.toFixed(0)}) speed=${s.truck.speedKmh.toFixed(0)} route=${JSON.stringify(route)} fines=${s.jobFinesNT}`);
      }
      await sleep(1200);
    }
    const sEnd = await st();
    console.log("final phase:", sEnd.job.phase, "money:", sEnd.profile.money, "deliveries:", sEnd.profile.lifetime.deliveries);
  }
} catch (err) {
  console.error("fatal:", err?.stack || err);
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGKILL"); } catch { /* ignore */ }
  try { preview.kill("SIGKILL"); } catch { /* ignore */ }
  try { spawnSync("pkill", ["-9", "-f", PROFILE_DIR]); } catch { /* ignore */ }
  try { spawnSync("pkill", ["-9", "-f", `vite.*${PORT}`]); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
