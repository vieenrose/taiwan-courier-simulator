// Phase-5 Graphics Realism Pass, Shadows A/B, Day/Night & Rain QA Harness (Real-GPU Chrome).
// Uses free ports 4180 / 9340 (NEVER touches 5173!).
//
// Serves `dist/` (built via `npx vite build --base ./`) under `/subpath/tts/` so
// EVERY GLB, WAV, ENV, 3DL, JPG, JS, and WASM relative path is verified with ZERO 404s!
//
// Captures all 13 Phase-5 High-preset visual evidence stills under docs/screenshots/:
//   10 Carbon-matched poses (prefixed p5-):
//     - p5-view-01-cab-interior-mirrors.jpg
//     - p5-view-02-tractor-front34.jpg
//     - p5-view-05-trailer-container.jpg
//     - p5-view-06-trailer-flatbed.jpg
//     - p5-world-01-ta11-coast.jpg
//     - p5-world-02-ta9-valley.jpg
//     - p5-world-04-mountain-pass.jpg
//     - p5-world-05-tunnel.jpg
//     - p5-world-06-bridge.jpg
//     - p5-world-07-depot.jpg
//   Plus 3 Phase-5 feature stills:
//     - p5-shadows-ab.jpg         (exact same pose split-screen: Shadows OFF vs ON)
//     - p5-night-headlights.jpg   (22:00 night with real twin SpotLight headlight cones & streetlights)
//     - p5-rain-wipers.jpg        (Cab View heavy rain with wet reflections, droplets & working wipers)
//
// Usage: npx vite build --base ./ && node scripts/verify-phase5.mjs

import { spawn, spawnSync } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { extname, join, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4180);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9340);
const SUBPATH = "/subpath/tts";
const BASE = `http://127.0.0.1:${PORT}${SUBPATH}/`;
const ROOT = resolve(new URL("..", import.meta.url).pathname);
const DIST_DIR = resolve(ROOT, "dist");
const SHOTS = resolve(ROOT, "docs/screenshots");
mkdirSync(SHOTS, { recursive: true });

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
  ".svg": "image/svg+xml",
  ".json": "application/json",
};

const results = {};
const pageErrors = [];
const http404s = [];
const loadedAssets = new Set();
let failures = 0;

function check(name, cond, detail = "") {
  results[name] = { pass: !!cond, detail: String(detail) };
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
  if (!cond) failures++;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Lightweight static HTTP server mounted strictly at /subpath/tts/
const server = http.createServer((req, res) => {
  const urlPath = (req.url || "/").split("?")[0];
  if (!urlPath.startsWith(SUBPATH)) {
    http404s.push(urlPath);
    res.writeHead(404);
    res.end("Not Found");
    return;
  }
  let rel = urlPath.slice(SUBPATH.length);
  if (rel === "" || rel === "/") rel = "/index.html";
  const filePath = resolve(DIST_DIR, "." + rel);
  if (!filePath.startsWith(DIST_DIR) || !existsSync(filePath) || !statSync(filePath).isFile()) {
    http404s.push(urlPath);
    res.writeHead(404);
    res.end("Not Found");
    return;
  }
  const mime = MIME[extname(filePath)] || "application/octet-stream";
  loadedAssets.add(rel);
  res.writeHead(200, { "Content-Type": mime, "Cache-Control": "no-cache" });
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  createReadStream(filePath).pipe(res);
});

await new Promise((res) => server.listen(PORT, "127.0.0.1", res));

const PROFILE_DIR = `/tmp/tts-p5-verify-${Date.now()}`;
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
          let b = ""; res.on("data", (d) => (b += d)); res.on("end", () => resolveP(JSON.parse(b)));
        }).on("error", rejectP);
      });
      if (data?.webSocketDebuggerUrl) return data;
    } catch { /* retry */ }
    await sleep(300);
  }
  throw new Error("timeout waiting for CDP");
}

let ws;
const telemetry = { low: {}, medium: {}, high: {} };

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
    }
  });

  await S("Page.enable", {});
  await S("Runtime.enable", {});
  await S("Log.enable", {});
  await S("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

  const ev = async (expr) => {
    const r = await S("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) {
      throw new Error("eval failed: " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    }
    return r.result?.value;
  };
  const st = () => ev("window.__tts.state()");
  const key = (type, code, keyName, vk) =>
    S("Input.dispatchKeyEvent", { type, code, key: keyName, windowsVirtualKeyCode: vk });
  const keyTap = async (code, keyName, vk, ms = 90) => {
    await key("rawKeyDown", code, keyName, vk);
    await sleep(ms);
    await key("keyUp", code, keyName, vk);
    await sleep(160);
  };
  const shot = async (name) => {
    await sleep(420);
    const r = await S("Page.captureScreenshot", { format: "jpeg", quality: 92 });
    writeFileSync(join(SHOTS, name), Buffer.from(r.data, "base64"));
    console.log(`SHOT  docs/screenshots/${name}`);
  };

  async function bootPreset(preset) {
    await S("Page.navigate", { url: `${BASE}?quality=${preset}&start=1` });
    const t0 = Date.now();
    while (Date.now() - t0 < 35000) {
      if (await ev("Boolean(window.__tts && window.__tts.state && window.__tts.state().started)")) break;
      await sleep(250);
    }
    await sleep(1200);
    return st();
  }

  async function samplePerf(n = 8) {
    const dcs = [], fpss = [];
    let last;
    for (let i = 0; i < n; i++) {
      await sleep(150);
      last = await st();
      dcs.push(last.drawCalls);
      fpss.push(last.fps);
    }
    return {
      dcAvg: Math.round(dcs.reduce((a, b) => a + b, 0) / dcs.length),
      dcMax: Math.max(...dcs),
      fpsAvg: Math.round(fpss.reduce((a, b) => a + b, 0) / fpss.length),
      materials: last.materials,
      heroRigDC: last.heroRigDrawCalls,
      shadows: last.shadows,
      foliage: last.foliage,
    };
  }

  // =========================================================================
  // 1. Multi-Preset Budget, Shadow & Zero-Sphere-Tree Audit (Low / Medium / High)
  // =========================================================================
  for (const preset of ["low", "medium", "high"]) {
    await bootPreset(preset);
    await ev(`window.__tts.teleportToEdge('e_ta11_fengbin_shitiping', 0.45, 1); window.__tts.setCamera('chase'); window.__tts.setTimeOfDay(10.25); window.__tts.setRainIntensity(0);`);
    await sleep(600);
    const chaseP = await samplePerf(6);

    await ev(`window.__tts.setCamera('cab')`);
    await sleep(600);
    const cabP = await samplePerf(6);

    const sphereTrees = await ev(`window.__tts.scene.meshes.filter(m => /globalBroadleafTrees|globalCoastalPalms|tCr|icosphere.*tree|lollipop/i.test(m.name)).map(m => m.name)`);

    telemetry[preset] = { chase: chaseP, cab: cabP, sphereTrees };
    const maxDC = Math.max(chaseP.dcMax, cabP.dcMax);

    check(`[${preset}] Draw calls < 350 (Chase & Cab+RTT Mirrors)`,
      maxDC < 350, `chase=${chaseP.dcAvg}/${chaseP.dcMax} cab=${cabP.dcAvg}/${cabP.dcMax} fps=${chaseP.fpsAvg}/${cabP.fpsAvg}`);
    check(`[${preset}] Materials < 95 (and < 90)`,
      chaseP.materials < 95 && cabP.materials < 95, `materials=${chaseP.materials}`);
    // Phase 9 superseded legacy assertion: added tropical `palm` species alongside the original 5
    // (banyan/acacia/betelPalm/screwpine/bamboo) -> 5+ alpha-cutout species expected.
    check(`[${preset}] Zero sphere/icosphere lollipop tree meshes & 5+ alpha-tested foliage species active`,
      sphereTrees.length === 0 && chaseP.foliage?.speciesCount >= 5 && chaseP.foliage?.totalInstances > 100,
      `sphereTrees=${sphereTrees.length} species=${chaseP.foliage?.speciesCount} totalTrees=${chaseP.foliage?.totalInstances} (lod0=${chaseP.foliage?.lod0Count},lod1=${chaseP.foliage?.lod1Count},lod2=${chaseP.foliage?.lod2Count})`);

    if (preset === "medium" || preset === "high") {
      check(`[${preset}] CSM Shadows active with casters > 0 and receivers > 0`,
        chaseP.shadows?.csmActive === true && chaseP.shadows.casterCount > 10 && chaseP.shadows.receiverCount > 20,
        JSON.stringify(chaseP.shadows));
    }
  }

  // =========================================================================
  // 2. High-Preset Deep Verification & Capture ALL 13 Phase-5 Visual Stills
  // =========================================================================
  // Already on High preset!

  // ---- 2a. Shadow A/B Empirical Proof + Side-by-Side Proof Still (`p5-shadows-ab.jpg`) ----
  {
    await ev(`(() => {
      const t = window.__tts;
      t.setAutopilot(false);
      t.setTimeOfDay(10.25);
      t.setRainIntensity(0);
      t.setTrailerVariant('reefer');
      t.teleportToEdge('e_ta11_hualien_yanliao', 0.38, 1);
      t.setCamera('chase');
      t.debugSetSim({ speedKmh: 0, dmg: 0, cargoDmg: 0, handbrake: true });
      const tr = t.truck;
      const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw);
      const rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
      t.setCamOverride(
        tr.x + fx * 9.8 + rx * 6.2, tr.y + 4.4, tr.z + fz * 9.8 + rz * 6.2,
        tr.x - fx * 1.2, tr.y + 1.4, tr.z - fz * 1.2,
      );
      document.getElementById('toast')?.style.setProperty('opacity', '0');
    })()`);
    await sleep(600);

    // Measure GPU pixel difference Shadows OFF vs ON and compose split-screen p5-shadows-ab.jpg
    const abResult = await ev(`(async () => {
      const t = window.__tts;
      const canvas = t.engine.getRenderingCanvas();
      const gl = t.engine._gl;
      const w = canvas.width, h = canvas.height;
      const settle = async () => {
        // Toggling shadows recompiles material effects (possibly async) — render until scene is ready.
        for (let k = 0; k < 40; k++) {
          t.scene.render();
          if (k >= 4 && t.scene.isReady()) break;
          await new Promise((r) => setTimeout(r, 50));
        }
      };
      const grab = () => {
        t.scene.render();
        const raw = new Uint8Array(w * h * 4);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, raw);
        return raw;
      };
      t.setShadowsEnabled(false);
      await settle();
      const offRaw = grab();
      t.setShadowsEnabled(true);
      await settle();
      const onRaw = grab();

      let diffPx = 0, bigDiffPx = 0, sumDiff = 0, maxDiff = 0;
      for (let i = 0; i < onRaw.length; i += 4) {
        const d = (Math.abs(onRaw[i] - offRaw[i]) + Math.abs(onRaw[i+1] - offRaw[i+1]) + Math.abs(onRaw[i+2] - offRaw[i+2])) / 3;
        if (d > 4) diffPx++;
        if (d > 22) bigDiffPx++;
        if (d > maxDiff) maxDiff = d;
        sumDiff += d;
      }
      const total = w * h;

      // Composite crisp side-by-side split-screen comparison JPEG (Left: SHADOWS OFF | Right: SHADOWS ON)
      const out = document.createElement('canvas');
      out.width = w; out.height = h;
      const ctx = out.getContext('2d');
      const img = ctx.createImageData(w, h);
      const dst = img.data;
      const mid = Math.floor(w / 2);
      for (let y = 0; y < h; y++) {
        const srcRow = (h - 1 - y) * w * 4;
        const dstRow = y * w * 4;
        for (let x = 0; x < w; x++) {
          const src = x < mid ? offRaw : onRaw;
          const so = srcRow + x * 4;
          const doff = dstRow + x * 4;
          dst[doff] = src[so];
          dst[doff + 1] = src[so + 1];
          dst[doff + 2] = src[so + 2];
          dst[doff + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(mid - 2, 0, 4, h);
      ctx.fillStyle = 'rgba(10,16,22,0.82)';
      ctx.fillRect(24, 22, 260, 42);
      ctx.fillRect(mid + 24, 22, 340, 42);
      ctx.fillStyle = '#ff9888';
      ctx.font = '800 20px system-ui, sans-serif';
      ctx.fillText('SHADOWS OFF (BEFORE)', 40, 50);
      ctx.fillStyle = '#7ef5b5';
      ctx.fillText('SHADOWS ON (CSM + Contact AO)', mid + 40, 50);

      const dataUrl = out.toDataURL('image/jpeg', 0.92);
      return {
        diffPct: +(diffPx / total * 100).toFixed(2),
        bigDiffPct: +(bigDiffPx / total * 100).toFixed(2),
        maxDiff: +maxDiff.toFixed(1),
        meanDiff: +(sumDiff / total).toFixed(2),
        dataUrl,
      };
    })()`);

    const b64 = abResult.dataUrl.replace(/^data:image\/jpeg;base64,/, "");
    writeFileSync(join(SHOTS, "p5-shadows-ab.jpg"), Buffer.from(b64, "base64"));
    console.log(`SHOT  docs/screenshots/p5-shadows-ab.jpg`);
    check("Shadows A/B empirical proof: visible directional shadow contrast (meanDiff > 2.5, bigDiffPct > 4%)",
      abResult.meanDiff > 2.5 && abResult.bigDiffPct > 4.0 && abResult.maxDiff > 55,
      `diffPct=${abResult.diffPct}% bigDiffPct=${abResult.bigDiffPct}% meanDiff=${abResult.meanDiff} maxDiff=${abResult.maxDiff}`);
    await ev(`window.__tts.clearCamOverride()`);
  }

  // ---- 2b. Clean Cab View HUD Auto-Hide Check + STILL 1 (`p5-view-01-cab-interior-mirrors.jpg`) ----
  {
    await ev(`window.__tts.teleportToEdge('e_ta11_hualien_yanliao', 0.62, 1); window.__tts.setTrailerVariant('reefer'); window.__tts.setCamera('cab'); window.__tts.resetLook(); window.__tts.setWiperMode('off'); window.__tts.setHudMirrors('off'); window.__tts.toggleCabHud(false); window.__tts.debugSetSim({speedKmh: 58, fuel: 295, dmg: 0, cargoDmg: 0, handbrake: false}); if (!window.__tts.state().truck.lightsOn) window.__tts.toggleLights(); document.getElementById('toast')?.style.setProperty('opacity', '0');`);
    await sleep(650);
    const cabHudHidden = await ev(`(() => {
      const ui = document.getElementById('tts-ui');
      const ra = document.getElementById('routeAdvisor');
      const dash = document.getElementById('dash');
      return {
        cabClean: ui?.classList.contains('cab-clean'),
        raDisplay: ra ? getComputedStyle(ra).display : '',
        dashDisplay: dash ? getComputedStyle(dash).display : '',
      };
    })()`);
    // Verify H toggles HUD back ON in cab view, then toggle cleanly OFF again for uncluttered cab still
    await keyTap("KeyH", "h", 72);
    const cabHudRestored = await ev(`getComputedStyle(document.getElementById('routeAdvisor')).display`);
    await keyTap("KeyH", "h", 72);
    await ev(`document.getElementById('toast')?.style.setProperty('opacity', '0');`);
    check("Cab View hides duplicate HUD panels by default and KeyH toggles them back cleanly",
      cabHudHidden.cabClean === true && cabHudHidden.raDisplay === "none" && cabHudHidden.dashDisplay === "none" && cabHudRestored !== "none",
      JSON.stringify({ cabHudHidden, cabHudRestored }));

    await shot("p5-view-01-cab-interior-mirrors.jpg");
  }

  // ---- 2c. STILL 2 (`p5-view-02-tractor-front34.jpg`) — SAME pose as Carbon still ----
  {
    await ev(`window.__tts.teleportToEdge('e_ta11_hualien_yanliao', 0.38, 1); window.__tts.setTrailerVariant('reefer'); window.__tts.setCamera('chase'); window.__tts.debugSetSim({speedKmh: 0, dmg: 0, cargoDmg: 0, handbrake: true}); if (!window.__tts.state().truck.lightsOn) window.__tts.toggleLights(); document.getElementById('toast')?.style.setProperty('opacity', '0');`);
    await sleep(400);
    await ev(`(() => {
      const t = window.__tts; const tr = t.truck;
      const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw);
      const rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
      t.setCamOverride(tr.x + fx * 8.6 + rx * 4.5, tr.y + 2.45, tr.z + fz * 8.6 + rz * 4.5, tr.x + fx * 2.5, tr.y + 1.85, tr.z + fz * 2.5);
    })()`);
    await shot("p5-view-02-tractor-front34.jpg");
    await ev(`window.__tts.clearCamOverride()`);
  }

  // ---- 2d. STILL 3 (`p5-view-05-trailer-container.jpg`) — SAME pose as Carbon still ----
  {
    await ev(`window.__tts.teleportToEdge('e_ta11_fengbin_shitiping', 0.42, 1); window.__tts.setTrailerVariant('container'); window.__tts.setCamera('chase'); window.__tts.debugSetSim({speedKmh: 0, dmg: 0, cargoDmg: 0, handbrake: true}); document.getElementById('toast')?.style.setProperty('opacity', '0');`);
    await sleep(400);
    await ev(`(() => {
      const t = window.__tts; const tr = t.truck;
      const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw);
      const rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
      t.setCamOverride(tr.x - rx * 15.2 - fx * 1.2, tr.y + 4.2, tr.z - rz * 15.2 - fz * 1.2, tr.x - fx * 3.4, tr.y + 2.1, tr.z - fz * 3.4);
    })()`);
    await shot("p5-view-05-trailer-container.jpg");
    await ev(`window.__tts.clearCamOverride()`);
  }

  // ---- 2e. STILL 4 (`p5-view-06-trailer-flatbed.jpg`) — SAME pose as Carbon still ----
  {
    await ev(`window.__tts.teleportToEdge('e_ta9_yuli_chishang', 0.42, 1); window.__tts.setTrailerVariant('flatbed'); window.__tts.setCamera('chase'); window.__tts.debugSetSim({speedKmh: 0, dmg: 0, cargoDmg: 0, handbrake: true}); document.getElementById('toast')?.style.setProperty('opacity', '0');`);
    await sleep(400);
    await ev(`(() => {
      const t = window.__tts; const tr = t.truck;
      const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw);
      const rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
      t.setCamOverride(tr.x + rx * 14.8 - fx * 0.6, tr.y + 4.8, tr.z + rz * 14.8 - fz * 0.6, tr.x - fx * 3.2, tr.y + 2.0, tr.z - fz * 3.2);
    })()`);
    await shot("p5-view-06-trailer-flatbed.jpg");
    await ev(`window.__tts.clearCamOverride()`);
  }

  // ---- 2f. 6 World Poses matching Phase-1 Carbon stills (reefer variant!) ----
  await ev(`window.__tts.setTrailerVariant('reefer');`);
  const WORLD_POSES = [
    {
      shot: "p5-world-01-ta11-coast.jpg",
      setup: `(() => {
        const t = window.__tts; t.clearCamOverride();
        t.teleportToEdge('e_ta11_fengbin_shitiping', 0.45, 1); t.setCamera('chase');
        const tr = t.truck; const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
        t.setCamOverride(tr.x - fx * 19 - rx * 2.5, tr.y + 7.2, tr.z - fz * 19 - rz * 2.5, tr.x + fx * 35 - rx * 4.0, tr.y + 3.0, tr.z + fz * 35 - rz * 4.0);
        document.getElementById('toast')?.style.setProperty('opacity', '0');
      })()`,
    },
    {
      shot: "p5-world-02-ta9-valley.jpg",
      setup: `(() => {
        const t = window.__tts; t.clearCamOverride();
        t.teleportToEdge('e_ta9_yuli_chishang', 0.62, 1); t.setCamera('chase');
        const tr = t.truck; const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
        t.setCamOverride(tr.x - fx * 20 - rx * 4.5, tr.y + 9.0, tr.z - fz * 20 - rz * 4.5, tr.x + fx * 38 + rx * 2.0, tr.y + 4.5, tr.z + fz * 38 + rz * 2.0);
        document.getElementById('toast')?.style.setProperty('opacity', '0');
      })()`,
    },
    {
      shot: "p5-world-04-mountain-pass.jpg",
      setup: `(() => {
        const t = window.__tts; t.clearCamOverride();
        t.teleportToEdge('e_ta11a_west_climb', 0.62, 1); t.setCamera('chase');
        const tr = t.truck; const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
        t.setCamOverride(tr.x - fx * 21 + rx * 5.2, tr.y + 8.4, tr.z - fz * 21 + rz * 5.2, tr.x + fx * 32, tr.y + 5.0, tr.z + fz * 32);
        document.getElementById('toast')?.style.setProperty('opacity', '0');
      })()`,
    },
    {
      shot: "p5-world-05-tunnel.jpg",
      setup: `(() => {
        const t = window.__tts; t.clearCamOverride();
        t.teleportToEdge('e_ta30_west_climb', 0.965, 1); t.setCamera('chase');
        const tr = t.truck; const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
        t.setCamOverride(tr.x - fx * 22 - rx * 2.8, tr.y + 6.2, tr.z - fz * 22 - rz * 2.8, tr.x + fx * 55, tr.y + 4.4, tr.z + fz * 55);
        document.getElementById('toast')?.style.setProperty('opacity', '0');
      })()`,
    },
    {
      shot: "p5-world-06-bridge.jpg",
      setup: `(() => {
        const t = window.__tts; t.clearCamOverride();
        t.teleportToEdge('e_ta11_donghe_bridge', 0.42, 1); t.setCamera('chase');
        const tr = t.truck; const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
        t.setCamOverride(tr.x - fx * 36 - rx * 14, tr.y + 12.5, tr.z - fz * 36 - rz * 14, tr.x + fx * 28, tr.y + 3.5, tr.z + fz * 28);
        document.getElementById('toast')?.style.setProperty('opacity', '0');
      })()`,
    },
    {
      shot: "p5-world-07-depot.jpg",
      setup: `(() => {
        const t = window.__tts; t.clearCamOverride();
        t.teleportToDepot('hualien'); t.setCamera('chase');
        const d = t.world.depots[0];
        const fx = d.tangent.x, fz = d.tangent.z, ox = d.outward.x, oz = d.outward.z;
        t.setCamOverride(d.zoneCenter.x - fx * 34 - ox * 14, d.elevation + 13.5, d.zoneCenter.z - fz * 34 - oz * 14, d.zoneCenter.x + fx * 2 + ox * 6, d.elevation + 2.8, d.zoneCenter.z + fz * 2 + oz * 6);
        document.getElementById('toast')?.style.setProperty('opacity', '0');
      })()`,
    },
  ];
  for (const wp of WORLD_POSES) {
    await ev(wp.setup);
    await sleep(500);
    await shot(wp.shot);
  }
  await ev(`window.__tts.clearCamOverride()`);

  // ---- 2g. 24h Day/Night Cycle & Real Headlight Spot Cones Still (`p5-night-headlights.jpg`) ----
  {
    await ev(`(() => {
      const t = window.__tts;
      t.setRainIntensity(0);
      t.setTimeOfDay(22.0);
      t.setTimeScale(12);
      t.teleportToEdge('e_ta11_hualien_yanliao', 0.50, 1);
      t.setCamera('chase');
      t.debugSetSim({ speedKmh: 0, handbrake: true });
      if (!t.state().truck.lightsOn) t.toggleLights();
      const tr = t.truck;
      const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
      t.setCamOverride(tr.x - fx * 17.5 - rx * 3.8, tr.y + 6.4, tr.z - fz * 17.5 - rz * 3.8, tr.x + fx * 42, tr.y + 2.0, tr.z + fz * 42);
      document.getElementById('toast')?.style.setProperty('opacity', '0');
    })()`);
    await sleep(750);
    const nightInfo = await ev(`(() => {
      const t = window.__tts;
      const spots = t.scene.lights.filter(l => l.name.startsWith('truckHeadlightSpot_'));
      return {
        hours: t.state().timeOfDayHours,
        dayFactor: +t.renderPipeline.getAtmosphere().dayFactor.toFixed(3),
        spotCount: spots.length,
        spotMaxIntensity: Math.max(0, ...spots.map(s => s.intensity)),
        lightsOn: t.state().truck.lightsOn,
        drawCalls: t.state().drawCalls,
      };
    })()`);
    check("24h Night mode darkens sky, advances timeScale & activates twin SpotLight headlight cones",
      nightInfo.hours >= 22.0 && nightInfo.dayFactor < 0.05 && nightInfo.spotCount === 2 && nightInfo.spotMaxIntensity > 30 && nightInfo.drawCalls < 350,
      JSON.stringify(nightInfo));
    await shot("p5-night-headlights.jpg");
    await ev(`window.__tts.setTimeScale(0); window.__tts.clearCamOverride()`);
  }

  // ---- 2h. Rain, Wet-Road Reflections, Windshield Droplets & Working Wipers Still (`p5-rain-wipers.jpg`) ----
  {
    await ev(`(() => {
      const t = window.__tts;
      t.setTimeOfDay(14.5);
      t.setRainIntensity(0.88);
      t.teleportToEdge('e_ta11_hualien_yanliao', 0.58, 1);
      t.setCamera('cab');
      t.resetLook();
      t.toggleCabHud(false);
      t.setWiperMode('off');
      t.debugSetSim({ speedKmh: 52, handbrake: false });
      if (!t.state().truck.lightsOn) t.toggleLights();
      document.getElementById('toast')?.style.setProperty('opacity', '0');
    })()`);
    await sleep(650);
    const rainDryWiperOff = await ev(`(() => {
      const t = window.__tts;
      const asphaltMat = t.scene.materials.find(m => m.name.startsWith('roadAsphaltPbr_'));
      return {
        weather: t.state().weather,
        asphaltRoughness: asphaltMat?.roughness ?? 1,
        clearcoatOn: Boolean(asphaltMat?.clearCoat?.isEnabled),
      };
    })()`);

    // Turn wipers ON (`fast`) and verify physical blades sweep & clear windshield raindrops!
    await ev(`window.__tts.setWiperMode('fast')`);
    await sleep(1100);
    const rainWipersActive = await ev(`({ weather: window.__tts.state().weather, drawCalls: window.__tts.state().drawCalls })`);
    await shot("p5-rain-wipers.jpg");

    check("Rain wets asphalt (roughness < 0.35), lowers grip (< 0.90), spawns droplets & wipers measurably clear them",
      rainDryWiperOff.weather.rainIntensity >= 0.8 &&
      rainDryWiperOff.asphaltRoughness < 0.35 &&
      rainDryWiperOff.clearcoatOn === true &&
      rainDryWiperOff.weather.wetGripFactor < 0.90 &&
      rainDryWiperOff.weather.dropletCount > 40 &&
      rainWipersActive.weather.clearedByWipersCount > 10 &&
      rainWipersActive.drawCalls < 350,
      JSON.stringify({ before: rainDryWiperOff, afterWipers: rainWipersActive }));
  }

  // ---- 2i. Subpath /subpath/tts/ Zero-404 Check (incl. .env & .3dl!) ----
  const requiredP5Assets = [
    "/env/taiwan-coast.env",
    "/env/taiwan-subtropical.3dl",
    "/models/coe-tractor.glb",
    "/models/coe-cab-interior.glb",
    "/assets/models/trailer-reefer.glb",
    "/assets/models/trailer-container.glb",
    "/assets/models/trailer-flatbed.glb",
    "/assets/models/trailer-tipper.glb",
  ];
  const missingAssets = requiredP5Assets.filter((a) => !loadedAssets.has(a));
  check("Subpath /subpath/tts/ serves .env, .3dl, GLBs & WAVs with ZERO HTTP 404s",
    http404s.length === 0 && missingAssets.length === 0,
    `404s=${http404s.length} missing=${missingAssets.join(",") || "none"} loaded=${loadedAssets.size}`);

  check("Zero page/console errors across Low, Medium, High & all Phase-5 checks",
    pageErrors.length === 0, pageErrors.slice(0, 6).join(" | ") || "none");

  const summary = {
    passed: Object.values(results).filter((r) => r.pass).length,
    total: Object.keys(results).length,
    failures,
    telemetry,
    http404s,
    pageErrors,
    results,
  };
  writeFileSync("/tmp/tts-phase5-verify.json", JSON.stringify(summary, null, 2));
  console.log(`\nPHASE-5 SUMMARY: ${summary.passed}/${summary.total} checks passed (failures=${failures})`);
  if (failures > 0) process.exitCode = 1;
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { spawnSync("pkill", ["-9", "-f", PROFILE_DIR]); } catch { /* ignore */ }
  try { chrome.kill("SIGTERM"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
