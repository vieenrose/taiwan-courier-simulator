// v5 graphics screenshot capture (real-GPU headless Chrome).
// Usage: npm run build && node scripts/capture-v5.mjs
// Writes docs/screenshots/v5-01..08 at the same camera angles as v4-01..04
// (plus scenery shots) at HIGH quality with the HUD hidden. Ports 4185/9388
// are used so a running verification suite (4173/9333) is never disturbed.
import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync, rmSync } from "node:fs";
import http from "node:http";

const SHOTS = new URL("../docs/screenshots/", import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });
const PORT = 4185;
const CDP = 9388;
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
    await sleep(350);
  }
  throw new Error("timeout waiting for " + url);
}

const preview = spawn("node_modules/.bin/vite", ["preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"], {
  cwd: new URL("..", import.meta.url).pathname, stdio: "ignore",
});
const PROFILE_DIR = `/tmp/tts-v5shots-${Date.now()}`;
const chrome = spawn("google-chrome", [
  "--headless=new", "--no-sandbox", "--disable-dev-shm-usage",
  "--use-gl=angle", "--use-angle=gl", "--ignore-gpu-blocklist", "--enable-gpu",
  `--remote-debugging-port=${CDP}`, `--user-data-dir=${PROFILE_DIR}`,
  "--window-size=1280,720", "--mute-audio", "about:blank",
], { stdio: "ignore" });

let ws;
try {
  await waitForHttp(`http://127.0.0.1:${PORT}/`, 30000);
  await waitForHttp(`http://127.0.0.1:${CDP}/json/version`, 30000);
  const ver = JSON.parse(await new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${CDP}/json/version`, (res) => {
      let b = ""; res.on("data", (d) => (b += d)); res.on("end", () => resolve(b));
    }).on("error", reject);
  }));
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
  const send = (method, params = {}, sessionId = undefined) => new Promise((resolve) => {
    const id = ++msgId;
    pending.set(id, (m) => resolve(m.result ?? m));
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const S = (method, params) => send(method, params, sessionId);
  const errors = [];
  handlers.push((m) => {
    if (m.sessionId !== sessionId) return;
    if (m.method === "Runtime.exceptionThrown") errors.push("exception: " + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text));
    else if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push("console.error: " + m.params.args.map((a) => a.value ?? a.description ?? "").join(" "));
  });
  await S("Runtime.enable");
  await S("Page.enable");
  await S("Log.enable");
  await S("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  const ev = async (expr) => {
    const r = await S("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 500) + "\nexpr: " + expr.slice(0, 100));
    return r.result?.value;
  };
  async function shot(name) {
    const r = await S("Page.captureScreenshot", { format: "jpeg", quality: 91 });
    writeFileSync(SHOTS + name, Buffer.from(r.data, "base64"));
    console.log("  screenshot:", name);
  }

  await S("Page.navigate", { url: `http://127.0.0.1:${PORT}/?quality=high&start=1` });
  await waitForHttp(`http://127.0.0.1:${PORT}/`, 10000);
  const t0 = Date.now();
  while (Date.now() - t0 < 90000) {
    if (await ev("!!(window.__tts && window.__tts.state().started)").catch(() => false)) break;
    await sleep(500);
  }
  await sleep(6000); // let async generated textures + shader compiles finish

  // Deterministic staging helper: pick the road sample whose heading is
  // closest to targetYaw, preferring a straight stretch and (optionally)
  // the eastern coastal half. Used to put the sun behind the camera for the
  // front-view comparison shots instead of back-lighting the cab.
  const stageHeading = async (targetYaw, coastal) => ev(`(() => {
    const t = window.__tts, w = t.world, n = w.samples.length;
    const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
    let best = 0, bestScore = 1e9;
    for (let i = 40; i < n - 200; i++) {
      const a = w.sampleAtFloat(i), b = w.sampleAtFloat(i + 100);
      const bend = Math.abs(wrap(b.yaw - a.yaw));
      const heading = Math.abs(wrap(a.yaw - (${targetYaw})));
      const nearDepot = w.depots.some((d) => Math.hypot(d.zoneCenter.x - a.pos.x, d.zoneCenter.z - a.pos.z) < 90);
      const score = heading * 2.4 + bend * 1.2 + (nearDepot ? 0.5 : 0) + (${coastal} && a.pos.x < 150 ? 0.4 : 0);
      if (score < bestScore) { bestScore = score; best = i; }
    }
    const p = w.sampleAtFloat(best);
    t.truck.setPose(p.pos.x - p.perp.x * 3.6, p.pos.z - p.perp.z * 3.6, p.yaw);
    t.truck.speed = 0;
    return { index: best, x: p.pos.x, z: p.pos.z, yaw: p.yaw };
  })()`);

  // deterministic initial placement (straightest sea-side stretch)
  await ev(`(() => {
    const t = window.__tts, s = t.scene;
    t.setAutopilot(false);
    t.setCamera('chase');
    document.getElementById('tts-ui').style.display = 'none';
    t.world.traffic.forEach((c) => c.node.setEnabled(false));
    // gameplay zone beacons (70 m translucent pillars) are documentation noise
    try { if (t.world.beacons) t.world.beacons.forEach((b) => b.setEnabled(false)); } catch { /* private */ }
    // gameplay zone discs are documentation noise
    for (const m of s.meshes) { if (/^(zone_|serviceZone_|fuelZone)/.test(m.name)) m.setEnabled(false); }
    const w = t.world, n = w.samples.length;
    const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
    let best = 0, bestScore = 1e9;
    for (let i = 40; i < n - 200; i++) {
      const a = w.sampleAtFloat(i), b = w.sampleAtFloat(i + 110);
      const straight = Math.abs(wrap(b.yaw - a.yaw));
      const nearDepot = w.depots.some((d) => Math.hypot(d.zoneCenter.x - a.pos.x, d.zoneCenter.z - a.pos.z) < 90);
      const score = straight + (nearDepot ? 0.5 : 0) + (a.pos.x < 160 ? 0.35 : 0);
      if (score < bestScore) { bestScore = score; best = i; }
    }
    window.__v5Stage = { index: best };
    const p = w.sampleAtFloat(best);
    t.truck.setPose(p.pos.x - p.perp.x * 3.6, p.pos.z - p.perp.z * 3.6, p.yaw);
    t.truck.speed = 0;
    return { index: best, x: p.pos.x, z: p.pos.z, yaw: p.yaw };
  })()`);
  await sleep(1000);

  // Truck-only staging for the 4 v4-comparison angles. Camera pose is built
  // from the truck's yaw, forward and local +X, exactly like v4.
  const cam = async (fwd, right, y, tgtFwd, tgtY) => {
    await ev(`(() => {
      const t = window.__tts, tr = t.truck;
      const yaw = tr.yaw, fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
      t.setCamOverride(
        tr.x + fx * (${fwd}) + rx * (${right}), ${y}, tr.z + fz * (${fwd}) + rz * (${right}),
        tr.x + fx * (${tgtFwd}), ${tgtY}, tr.z + fz * (${tgtFwd})
      );
    })()`);
    await sleep(500);
  };
  await stageHeading(Math.PI / 2, true);
  await sleep(400);
  await cam(9.6, 0, 2.72, 4.0, 2.05);
  await shot("v5-01-cabfront.jpg");
  await stageHeading(0, true);
  await sleep(400);
  await cam(9.5, -7.0, 3.4, 0.3, 2.0);
  await shot("v5-02-front34.jpg");
  await stageHeading(0, true);
  await sleep(400);
  await cam(0.5, -17, 2.9, 0.4, 2.25);
  await shot("v5-03-side.jpg");
  await cam(-19, -7.5, 4.4, -6, 2.3);
  await shot("v5-04-rear34.jpg");

  // ---- scenery shots: direct road views staged at three places ----
  // coastal road: eastern straight, camera behind/inland looking along the
  // guardrail+sea; a helper finds the widest x on the eastern carriageway.
  const coastal = await ev(`(() => {
    const t = window.__tts, w = t.world, n = w.samples.length;
    let best = 0, bestX = -1e9;
    for (let i = 60; i < n - 120; i++) {
      const a = w.sampleAtFloat(i);
      if (a.pos.x > bestX) { bestX = a.pos.x; best = i; }
    }
    window.__v5Coast = best;
    const yaw = w.sampleAtFloat(best).yaw;
    const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const p = w.sampleAtFloat(best);
    t.truck.setPose(p.pos.x - p.perp.x * 3.6, p.pos.z - p.perp.z * 3.6, yaw);
    t.truck.speed = 0;
    t.setCamOverride(
      p.pos.x - fx * 30 - rx * 10, 6.6, p.pos.z - fz * 30 - rz * 10,
      p.pos.x + fx * 48 + rx * 8, 2.6, p.pos.z + fz * 48 + rz * 8
    );
    return { index: best, x: p.pos.x, z: p.pos.z, yaw };
  })()`);
  void coastal;
  await sleep(800);
  await shot("v5-05-coastal-road.jpg");

  // depot: wide side view across the Chenggong yard toward the harbour
  await ev(`(() => {
    const t = window.__tts, w = t.world;
    try { if (w.beacons) w.beacons.forEach((b) => b.setEnabled(false)); } catch (e) {}
    const d = w.depots.find((x) => x.id === 'chenggong');
    const o = d.outward, yaw = d.yaw;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    t.truck.setPose(d.zoneCenter.x + fx * 10, d.zoneCenter.z + fz * 10, yaw + 0.4);
    t.truck.speed = 0;
    t.setCamOverride(
      d.roadPoint.x - fx * 50 - o.x * 16, 30, d.roadPoint.z - fz * 50 - o.z * 16,
      d.roadPoint.x + o.x * 30 + fx * 10, 2.5, d.roadPoint.z + o.z * 30 + fz * 10
    );
    void rx; void rz;
  })()`);
  await sleep(800);
  await shot("v5-06-depot.jpg");

  // village: street-level storefront — camera 10 m off a shop sign on the
  // road-facing facade (window recesses, awning, shop sign in frame)
  await ev(`(() => {
    const t = window.__tts, w = t.world, s = t.scene;
    const p = w.sampleAtFloat(Math.floor(0.14 * w.samples.length));
    t.truck.setPose(p.pos.x - p.perp.x * 3.6, p.pos.z - p.perp.z * 3.6, p.yaw);
    t.truck.speed = 0;
    let best = null, bestScore = -1e9;
    for (const m of s.meshes) {
      if (m.name !== 'shopSign' || !m.isEnabled()) continue;
      const d = Math.hypot(m.position.x - p.pos.x, m.position.z - p.pos.z);
      let nx = p.pos.x - m.position.x, nz = p.pos.z - m.position.z;
      const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
      // prefer a road-facing shop whose facade catches the eastern sun
      const sun = nx * 0.93 + nz * -0.36;
      const score = sun * 3 - d * 0.03;
      if (score > bestScore) { bestScore = score; best = m; }
    }
    if (!best) return false;
    const q = best.position;
    let dx = p.pos.x - q.x, dz = p.pos.z - q.z;
    const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
    // camera 22 m out on the road side at sign height, aimed at the shop
    // sign so the recessed windows and awning read in the same frame
    t.setCamOverride(q.x + dx * 22, q.y + 1.5, q.z + dz * 22, q.x, q.y, q.z);
    return { sign: best.name, score: bestScore, sy: q.y };
  })()`);
  await sleep(800);
  await shot("v5-07-village.jpg");

  // low-sun mood: coast road looking east over the water at the sun disc
  await ev(`(() => {
    const t = window.__tts, w = t.world, n = w.samples.length;
    const base = window.__v5Coast || Math.floor(0.50 * n);
    const p = w.sampleAtFloat(base - 14);
    const p2 = w.sampleAtFloat(base);
    const yaw = p2.yaw;
    t.truck.setPose(p2.pos.x - p2.perp.x * 3.6, p2.pos.z - p2.perp.z * 3.6, yaw);
    t.truck.speed = 0;
    t.setCamOverride(
      p.pos.x - p.perp.x * 1.5, 8.0, p.pos.z - p.perp.z * 1.5,
      p.pos.x + 260, 58, p.pos.z - 70
    );
  })()`);
  await sleep(800);
  await shot("v5-08-low-sun.jpg");

  const fin = await ev("(() => { const s = window.__tts.state(); return { quality: s.quality, meshes: s.meshes, active: s.activeMeshes, materials: s.materials, drawCalls: s.drawCalls, fps: s.fps }; })()");
  console.log("final state:", JSON.stringify(fin));
  console.log("page errors:", errors.length ? JSON.stringify(errors.slice(0, 8), null, 2) : "none");
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGKILL"); } catch { /* ignore */ }
  try { preview.kill("SIGKILL"); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
