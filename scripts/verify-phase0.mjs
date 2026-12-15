// Phase-0 multi-preset verification & evidence capture (real-GPU headless Chrome).
// Never touches port 5173 (uses free ports 4175 / 9335 by default).
//
// Tests Low, Medium, and High presets (including --base ./ relative asset loading!),
// asserts every Phase-0 hard budget and bugfix, and captures all 5 rebuild screenshots:
//   - docs/screenshots/p0-rebuild-01-cabfront.jpg
//   - docs/screenshots/p0-rebuild-02-coastal.jpg
//   - docs/screenshots/p0-rebuild-03-depot-medium.jpg
//   - docs/screenshots/p0-rebuild-04-depot-high.jpg
//   - docs/screenshots/p0-rebuild-05-cabview.jpg
//
// Usage: npx vite build --base ./ && node scripts/verify-phase0.mjs

import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync, rmSync } from "node:fs";
import http from "node:http";

const PORT = Number(process.env.TTS_PORT || 4175);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9335);
const BASE = `http://127.0.0.1:${PORT}/`;
const SHOTS = new URL("../docs/screenshots/", import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

const results = {};
const pageErrors = [];
let failures = 0;
function check(name, cond, detail = "") {
  results[name] = { pass: !!cond, detail: String(detail) };
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
  if (!cond) failures++;
}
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
    await sleep(300);
  }
  throw new Error("timeout waiting for " + url);
}

const preview = spawn(
  "node_modules/.bin/vite",
  ["preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"],
  { cwd: new URL("..", import.meta.url).pathname, stdio: "ignore" },
);

const PROFILE_DIR = `/tmp/tts-p0-verify-${Date.now()}`;
const chrome = spawn("google-chrome", [
  "--headless=new", "--no-sandbox", "--disable-dev-shm-usage",
  "--use-gl=angle", "--use-angle=gl", "--ignore-gpu-blocklist", "--enable-gpu",
  `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${PROFILE_DIR}`,
  "--window-size=1280,720", "--mute-audio", "about:blank",
], { stdio: "ignore" });

let ws;
const telemetryByPreset = {};

try {
  await waitForHttp(BASE, 20000);
  await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/version`, 20000);
  const ver = JSON.parse(await new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${CDP_PORT}/json/version`, (res) => {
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
  const S = (method, params = {}) => send(method, params, sessionId);
  handlers.push((m) => {
    if (m.sessionId !== sessionId) return;
    if (m.method === "Runtime.exceptionThrown") {
      pageErrors.push("exception: " + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || "?"));
    } else if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
      pageErrors.push("console.error: " + m.params.args.map((a) => a.value ?? a.description ?? "").join(" "));
    } else if (m.method === "Log.entryAdded" && m.params.entry.level === "error") {
      pageErrors.push("log: " + m.params.entry.text);
    }
  });
  await S("Page.enable");
  await S("Runtime.enable");
  await S("Log.enable");
  await S("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

  const ev = async (expr) => {
    const r = await S("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) {
      throw new Error("eval failed: " + JSON.stringify(r.exceptionDetails).slice(0, 500) + "\nexpr: " + expr.slice(0, 140));
    }
    return r.result?.value;
  };
  const waitFor = async (expr, timeoutMs = 45000, label = expr) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      try { if (await ev(expr)) return true; } catch { /* retry */ }
      await sleep(300);
    }
    throw new Error("timeout waiting for: " + label);
  };
  const keyDown = (code, key, vk) => S("Input.dispatchKeyEvent", { type: "rawKeyDown", code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  const keyUp = (code, key, vk) => S("Input.dispatchKeyEvent", { type: "keyUp", code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  const shot = async (name) => {
    const r = await S("Page.captureScreenshot", { format: "jpeg", quality: 92 });
    writeFileSync(SHOTS + name, Buffer.from(r.data, "base64"));
    console.log("  screenshot:", name);
  };

  async function bootPreset(quality) {
    await S("Page.navigate", { url: `${BASE}?quality=${quality}&start=1` });
    await waitFor("!!(window.__tts && window.__tts.state().started)", 60000, `boot ${quality}`);
    await sleep(3000); // allow async textures + GLB + shader compiles + FPS settle
    const gl = await ev(`(() => {
      const gl = window.__tts.engine._gl;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    })()`);
    // Sample FPS + drawCalls across 8 samples for an honest stable average
    const samples = [];
    for (let i = 0; i < 8; i++) {
      await sleep(220);
      samples.push(await ev("window.__tts.state()"));
    }
    const avg = (fn) => Math.round(samples.reduce((a, s) => a + fn(s), 0) / samples.length);
    const max = (fn) => Math.max(...samples.map(fn));
    const last = samples[samples.length - 1];
    return {
      quality,
      renderer: gl,
      drawCallsAvg: avg((s) => s.drawCalls),
      drawCallsMax: max((s) => s.drawCalls),
      materials: last.materials,
      totalMeshes: last.totalMeshes,
      activeMeshesAvg: avg((s) => s.activeMeshes),
      shadowCasters: last.shadowCasters,
      fpsAvg: avg((s) => s.fps),
      glbLoadedCount: last.glbLoadedCount,
      glbInstanceCount: last.glbInstanceCount,
    };
  }

  // Helper to stage clean coastal southbound pose on 台11線 (heading South, Ocean on LEFT +X!)
  const stageCoastalSouthExpr = `(() => {
    const t = window.__tts, w = t.world;
    // frac 0.161 sits on the open scenic coastal straight heading South beside a GLB kilometre post & Pacific Ocean!
    const idx = Math.floor(0.161 * w.samples.length);
    const s = w.sampleAtFloat(idx);
    const tx = s.pos.x - s.perp.x * 3.6;
    const tz = s.pos.z - s.perp.z * 3.6;
    t.setAutopilot(false);
    t.truck.setPose(tx, tz, s.yaw);
    t.truck.speed = 0;
    t.snapCamera();
    t.renderPipeline.shadowManager.markDirty();
    return { tx, tz, yaw: s.yaw, tangent: { x: s.tangent.x, z: s.tangent.z }, left: { x: s.perp.x, z: s.perp.z } };
  })()`;

  // ============================================================== 1. LOW PRESET
  console.log("\n=== Testing LOW preset ===");
  const lowStats = await bootPreset("low");
  telemetryByPreset.low = lowStats;
  console.log("  LOW stats:", JSON.stringify(lowStats));
  check("[Low] glbLoadedCount >= 1", lowStats.glbLoadedCount >= 1, `glb=${lowStats.glbLoadedCount} instances=${lowStats.glbInstanceCount}`);
  check("[Low] materials < 80", lowStats.materials < 80, `materials=${lowStats.materials}`);
  check("[Low] drawCalls < 300", lowStats.drawCallsMax < 300, `avg=${lowStats.drawCallsAvg} max=${lowStats.drawCallsMax}`);

  // ============================================================== 2. MEDIUM PRESET
  console.log("\n=== Testing MEDIUM preset ===");
  const medDepotStats = await bootPreset("medium");
  telemetryByPreset.medium_depot = medDepotStats;
  console.log("  MEDIUM (depot) stats:", JSON.stringify(medDepotStats));

  check("[Medium] glbLoadedCount >= 1", medDepotStats.glbLoadedCount >= 1, `glb=${medDepotStats.glbLoadedCount} instances=${medDepotStats.glbInstanceCount}`);
  check("[Medium] materials < 80", medDepotStats.materials < 80, `materials=${medDepotStats.materials}`);
  check("[Medium] shadowCasters < 120", medDepotStats.shadowCasters < 120 && medDepotStats.shadowCasters > 0, `shadowCasters=${medDepotStats.shadowCasters}`);
  check("[Medium] depot drawCalls < 300", medDepotStats.drawCallsMax < 300, `avg=${medDepotStats.drawCallsAvg} max=${medDepotStats.drawCallsMax}`);

  // Capture p0-rebuild-03-depot-medium.jpg (depot overview showing clean apron, weighbridge off lane, GLB freight containers, crisp CSM shadows)
  await ev(`(() => {
    const t = window.__tts, d = t.world.depots[0];
    t.setAutopilot(false);
    t.debugSetSim({ dmg: 0, cargoDmg: 0, fatigue: 0, fuel: 350, speedKmh: 0 });
    t.teleportToDepot('hualien');
    t.setCamera('chase');
    // Elevated 3/4 depot shot clearly framing highway edge, concrete apron, weighbridge, truck & GLB freight containers
    const fwd = { x: Math.sin(d.yaw), z: Math.cos(d.yaw) };
    const right = { x: Math.cos(d.yaw), z: -Math.sin(d.yaw) };
    const cx = d.roadPoint.x - fwd.x * 31 + right.x * 5;
    const cz = d.roadPoint.z - fwd.z * 31 + right.z * 5;
    const tx = d.roadPoint.x - fwd.x * 2 + right.x * 18;
    const tz = d.roadPoint.z - fwd.z * 2 + right.z * 18;
    t.setCamOverride(cx, 12.2, cz, tx, 2.0, tz);
    return true;
  })()`);
  await sleep(600);
  const medDepotFramedDc = await ev("window.__tts.state().drawCalls");
  check("[Medium] framed depot shot drawCalls < 300", medDepotFramedDc < 300, `drawCalls=${medDepotFramedDc}`);
  await shot("p0-rebuild-03-depot-medium.jpg");

  // Measure coastal road pose on Medium too
  await ev("window.__tts.clearCamOverride()");
  const coastalInfo = await ev(stageCoastalSouthExpr);
  await sleep(900);
  const medCoastal = await ev("window.__tts.state()");
  telemetryByPreset.medium_coastal = {
    drawCalls: medCoastal.drawCalls,
    activeMeshes: medCoastal.activeMeshes,
    shadowCasters: medCoastal.shadowCasters,
    fps: medCoastal.fps,
  };
  check("[Medium] coastal road drawCalls < 300", medCoastal.drawCalls < 300, `drawCalls=${medCoastal.drawCalls}`);
  check("[Geography] southbound on 台11線 puts Pacific Ocean (+X) on driver LEFT",
    coastalInfo.tangent.z < -0.7 && coastalInfo.left.x > 0.7,
    `tangent=(${coastalInfo.tangent.x.toFixed(2)},${coastalInfo.tangent.z.toFixed(2)}) left=(${coastalInfo.left.x.toFixed(2)},${coastalInfo.left.z.toFixed(2)})`);

  // --- Core Phase-0 behavioural assertions (on Medium preset) ---
  // 1. Neutral RPM check when stopped (0 km/h) and creeping (<1 km/h)
  {
    await ev("window.__tts.debugSetSim({speedKmh: 0})");
    await sleep(250);
    const s0 = await ev("window.__tts.state()");
    await ev("window.__tts.debugSetSim({speedKmh: 0.5})");
    await sleep(100);
    const s05 = await ev("window.__tts.state()");
    check("Neutral RPM in [600, 700] when stopped (0 & 0.5 km/h)",
      s0.truck.gear === "N" && s0.truck.rpm >= 600 && s0.truck.rpm <= 700
      && s05.truck.gear === "N" && s05.truck.rpm >= 600 && s05.truck.rpm <= 700,
      `0km/h: ${s0.truck.gear}/${s0.truck.rpm}rpm, 0.5km/h: ${s05.truck.gear}/${s05.truck.rpm}rpm`);
  }

  // 2. Brake-hold from forward motion stops cleanly at 0 without reversing
  {
    await ev(stageCoastalSouthExpr);
    await ev("window.__tts.debugSetSim({speedKmh: 36})");
    await sleep(100);
    await keyDown("KeyS", "s", 83);
    let minSpeed = Infinity;
    for (let i = 0; i < 20; i++) {
      await sleep(150);
      const sp = await ev("window.__tts.state().truck.speed");
      if (sp < minSpeed) minSpeed = sp;
    }
    const heldSpeed = await ev("window.__tts.state().truck.speed");
    await keyUp("KeyS", "s", 83);
    await sleep(200);
    // Re-press S after release -> reverse engages cleanly
    await keyDown("KeyS", "s", 83);
    await sleep(900);
    const revSpeed = await ev("window.__tts.state().truck.speed");
    await keyUp("KeyS", "s", 83);
    await ev("window.__tts.debugSetSim({speedKmh: 0})");
    check("Brake-hold from forward stops cleanly at 0 without negative speed (re-press reverses)",
      minSpeed >= -0.001 && Math.abs(heldSpeed) < 0.05 && revSpeed < -0.5,
      `minDuringHold=${minSpeed.toFixed(3)} held=${heldSpeed.toFixed(3)} afterRepress=${revSpeed.toFixed(2)}`);
  }

  // 3. #navArrow rotation matches target right (+deg) and target left (-deg)
  {
    const navCheck = await ev(`(() => {
      const t = window.__tts;
      const target = t.jobs.getState().targetDepot.zoneCenter;
      const readDeg = () => {
        const tf = document.getElementById('navArrow').style.transform || '';
        const m = tf.match(/rotate\\(([\\-0-9.]+)deg\\)/);
        return m ? parseFloat(m[1]) : NaN;
      };
      // Place truck 50m West of target facing North (yaw=0): target is directly to driver's RIGHT (+X) -> expect +90deg!
      t.truck.setPose(target.x - 50, target.z, 0);
      t.truck.speed = 0;
      return { target: { x: target.x, z: target.z } };
    })()`);
    await sleep(250);
    const degRight = await ev(`(() => { const m = document.getElementById('navArrow').style.transform.match(/rotate\\(([\\-0-9.]+)deg\\)/); return m ? parseFloat(m[1]) : NaN; })()`);
    await ev(`(() => { const t = window.__tts; const tgt = t.jobs.getState().targetDepot.zoneCenter; t.truck.setPose(tgt.x + 50, tgt.z, 0); t.truck.speed = 0; })()`);
    await sleep(250);
    const degLeft = await ev(`(() => { const m = document.getElementById('navArrow').style.transform.match(/rotate\\(([\\-0-9.]+)deg\\)/); return m ? parseFloat(m[1]) : NaN; })()`);
    check("#navArrow points right (+90deg) when target is right and left (-90deg) when target is left",
      Math.abs(degRight - 90) < 3 && Math.abs(degLeft + 90) < 3,
      `right=${degRight.toFixed(1)}deg left=${degLeft.toFixed(1)}deg`);
    void navCheck;
  }

  // 4. LHD cab camera sits strictly on vehicle local -X (driver LEFT)
  {
    await ev(stageCoastalSouthExpr);
    await ev("window.__tts.setCamera('cab')");
    await sleep(400);
    const cabCheck = await ev(`(() => {
      const t = window.__tts;
      const camPos = t.camera.position;
      const dx = camPos.x - t.truck.x;
      const dz = camPos.z - t.truck.z;
      const rx = Math.cos(t.truck.yaw), rz = -Math.sin(t.truck.yaw);
      const fx = Math.sin(t.truck.yaw), fz = Math.cos(t.truck.yaw);
      const localX = dx * rx + dz * rz;
      const localZ = dx * fx + dz * fz;
      return { localX, localZ, camY: camPos.y };
    })()`);
    check("LHD cab camera mounted on vehicle local -X (~ -0.62 m)",
      cabCheck.localX < -0.5 && cabCheck.localX > -0.75 && cabCheck.localZ > 2.5,
      `localX=${cabCheck.localX.toFixed(3)} localZ=${cabCheck.localZ.toFixed(2)} y=${cabCheck.camY.toFixed(2)}`);
  }

  // ============================================================== 3. HIGH PRESET + SHOTS
  console.log("\n=== Testing HIGH preset & capturing Phase-0 evidence screenshots ===");
  const highDepotStats = await bootPreset("high");
  telemetryByPreset.high_depot = highDepotStats;
  console.log("  HIGH (depot) stats:", JSON.stringify(highDepotStats));

  check("[High] glbLoadedCount >= 1", highDepotStats.glbLoadedCount >= 1, `glb=${highDepotStats.glbLoadedCount} instances=${highDepotStats.glbInstanceCount}`);
  check("[High] materials < 80", highDepotStats.materials < 80, `materials=${highDepotStats.materials}`);
  check("[High] shadowCasters < 120", highDepotStats.shadowCasters < 120 && highDepotStats.shadowCasters > 0, `shadowCasters=${highDepotStats.shadowCasters}`);
  check("[High] depot drawCalls < 300", highDepotStats.drawCallsMax < 300, `avg=${highDepotStats.drawCallsAvg} max=${highDepotStats.drawCallsMax}`);

  // Screenshot 4: p0-rebuild-04-depot-high.jpg (matching High depot overview with HUD visible for draw-call/lighting honesty)
  await ev(`(() => {
    const t = window.__tts, d = t.world.depots[0];
    t.setAutopilot(false);
    t.debugSetSim({ dmg: 0, cargoDmg: 0, fatigue: 0, fuel: 350, speedKmh: 0 });
    t.teleportToDepot('hualien');
    t.setCamera('chase');
    const fwd = { x: Math.sin(d.yaw), z: Math.cos(d.yaw) };
    const right = { x: Math.cos(d.yaw), z: -Math.sin(d.yaw) };
    const cx = d.roadPoint.x - fwd.x * 31 + right.x * 5;
    const cz = d.roadPoint.z - fwd.z * 31 + right.z * 5;
    const tx = d.roadPoint.x - fwd.x * 2 + right.x * 18;
    const tz = d.roadPoint.z - fwd.z * 2 + right.z * 18;
    t.setCamOverride(cx, 12.2, cz, tx, 2.0, tz);
    return true;
  })()`);
  await sleep(700);
  const highDepotFramedDc = await ev("window.__tts.state().drawCalls");
  check("[High] framed depot shot drawCalls < 300", highDepotFramedDc < 300, `drawCalls=${highDepotFramedDc}`);
  await shot("p0-rebuild-04-depot-high.jpg");

  // Screenshot 1: p0-rebuild-01-cabfront.jpg (clean front-on cab closeup proving true LHD -X steering wheel on viewer-right + ACES lighting)
  await ev(`(() => {
    const t = window.__tts;
    t.teleportToDepot('hualien');
    t.setCamera('chase');
    document.getElementById('tts-ui').style.display = 'none';
    for (const m of t.scene.meshes) if (/^(zone_|serviceZone_|fuelZone|beacon)/.test(m.name)) m.setEnabled(false);
    const fx = Math.sin(t.truck.yaw), fz = Math.cos(t.truck.yaw);
    const rx = Math.cos(t.truck.yaw), rz = -Math.sin(t.truck.yaw);
    const cx = t.truck.x + fx * 10.2 + rx * 2.2;
    const cz = t.truck.z + fz * 10.2 + rz * 2.2;
    t.setCamOverride(cx, 2.75, cz, t.truck.x + fx * 3.8, 2.35, t.truck.z + fz * 3.8);
    return true;
  })()`);
  await sleep(600);
  await shot("p0-rebuild-01-cabfront.jpg");

  // Restore HUD + staging for live driving shots (coastal + cabview)
  await ev(`(() => {
    const t = window.__tts;
    document.getElementById('tts-ui').style.display = '';
    for (const m of t.scene.meshes) if (/^(zone_|serviceZone_|fuelZone)/.test(m.name)) m.setEnabled(true);
    t.clearCamOverride();
    return true;
  })()`);

  // Screenshot 2: p0-rebuild-02-coastal.jpg (chase view heading SOUTH on 台11線: Ocean on driver LEFT, mountains RIGHT, weathered grey asphalt, GLB kilometre post & coastal freight container visible!)
  await ev(stageCoastalSouthExpr);
  await ev(`(() => {
    const t = window.__tts;
    t.setCamera('chase');
    const fx = Math.sin(t.truck.yaw), fz = Math.cos(t.truck.yaw);
    const rx = Math.cos(t.truck.yaw), rz = -Math.sin(t.truck.yaw);
    // Slightly elevated chase framing behind & slightly left so ocean (left), asphalt, guardrail, GLB kilometre post & mountains (right) all read clearly
    t.setCamOverride(
      t.truck.x - fx * 18.5 - rx * 2.2, 6.6, t.truck.z - fz * 18.5 - rz * 2.2,
      t.truck.x + fx * 18.0 - rx * 1.5, 2.2, t.truck.z + fz * 18.0 - rz * 1.5,
    );
    return true;
  })()`);
  await sleep(800);
  const highCoastal = await ev("window.__tts.state()");
  telemetryByPreset.high_coastal = {
    drawCalls: highCoastal.drawCalls,
    activeMeshes: highCoastal.activeMeshes,
    shadowCasters: highCoastal.shadowCasters,
    fps: highCoastal.fps,
  };
  check("[High] coastal road drawCalls < 300", highCoastal.drawCalls < 300, `drawCalls=${highCoastal.drawCalls}`);
  await shot("p0-rebuild-02-coastal.jpg");

  // Screenshot 5: p0-rebuild-05-cabview.jpg (LHD interior cab view heading South on 台11線: steering wheel centered in front of driver on LEFT, dashboard extending right, Pacific Ocean on driver's LEFT, North-UP minimap!)
  await ev("window.__tts.clearCamOverride()");
  await ev(stageCoastalSouthExpr);
  await ev("window.__tts.setCamera('cab')");
  await sleep(700);
  await shot("p0-rebuild-05-cabview.jpg");

  check("zero page errors across Low, Medium, and High", pageErrors.length === 0, pageErrors.slice(0, 6).join(" | ") || "none");

  console.log("\n==== PHASE-0 MULTI-PRESET SUMMARY ====");
  console.log(JSON.stringify({
    failures,
    passed: Object.values(results).filter((r) => r.pass).length,
    total: Object.keys(results).length,
    telemetryByPreset,
    pageErrors,
  }, null, 2));
} catch (err) {
  failures++;
  console.error("HARNESS ERROR:", err?.message || err);
  console.log(JSON.stringify({ results, pageErrors }, null, 2));
} finally {
  try { ws?.close(); } catch {}
  try { chrome.kill("SIGKILL"); } catch {}
  try { preview.kill("SIGKILL"); } catch {}
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch {}
}
process.exit(failures ? 1 : 0);
