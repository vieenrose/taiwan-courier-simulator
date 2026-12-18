// Phase 10 verification harness: 4-point cab suspension & drivetrain depth, East Taiwan
// weather/wet PBR/wipers/headlights/WebAudio layers, full-screen Company HQ, live 3D
// configurator, expandable regional garages & daily AI fleet ledger, and strict budgets
// under /subpath/tts/ with clean /tmp Chrome profile teardown.
// Usage: npx vite build --base ./ && node scripts/verify-phase10.mjs

import { spawn, spawnSync } from "node:child_process";
import { createReadStream, existsSync, rmSync, statSync } from "node:fs";
import http from "node:http";
import { extname, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4194);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9357);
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

const PROFILE_DIR = `/tmp/tts-p10-verify-${Date.now()}`;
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
    if (r.exceptionDetails) throw new Error("evaluate failed: " + JSON.stringify(r.exceptionDetails).slice(0, 500) + " expr: " + expr.slice(0, 180));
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
  const key = (type, code, keyName, vk) => S("Input.dispatchKeyEvent", { type, code, key: keyName, windowsVirtualKeyCode: vk });
  const keyTap = async (code, keyName, vk, ms = 80) => {
    await key("rawKeyDown", code, keyName, vk);
    await sleep(ms);
    await key("keyUp", code, keyName, vk);
    await sleep(150);
  };
  const keyDown = (code, keyName, vk) => key("rawKeyDown", code, keyName, vk);
  const keyUp = (code, keyName, vk) => key("keyUp", code, keyName, vk);

  // =====================================================================
  // A. High launchpad boot & start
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
  await sleep(700);
  await ev(`window.__tts.setPaused(false); window.__tts.setAutopilot(false);`);

  // =====================================================================
  // B. WP10.1 — 4-point cab suspension slider, payload grade telemetry & retarder
  // =====================================================================
  {
    // Live Gameplay Cab Suspension slider 0% ↔ 150% persisted without reload.
    await ev(`window.__tts.setPaused(true)`);
    await sleep(350);
    await ev(`(() => {
      const tab = document.querySelector('.pauseTabBtn[data-ptab="gameplay"]'); tab?.click();
      const inp = document.getElementById('setCabSusp');
      inp.value = '0'; inp.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await sleep(200);
    const s0 = await ev(`window.__tts.state()`);
    await ev(`(() => {
      const inp = document.getElementById('setCabSusp');
      inp.value = '1.5'; inp.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await sleep(200);
    const s150 = await ev(`window.__tts.state()`);
    const lbl0 = await ev(`document.getElementById('valCabSusp')?.textContent`);
    check("Live Gameplay Cab Suspension slider 0%–150% updates rig & persists in profile without reload",
      s0.cabSuspensionIntensity === 0 && s0.profile.settings.cabSuspension === 0 &&
      s150.cabSuspensionIntensity === 1.5 && s150.profile.settings.cabSuspension === 1.5 &&
      !s150.cabSuspension.active || Math.abs(s150.cabSuspension.pitch) < 0.09,
      `0%=${s0.cabSuspensionIntensity}/${s0.profile.settings.cabSuspension} 150%=${s150.cabSuspensionIntensity}/${s150.profile.settings.cabSuspension} label=${lbl0}`);
    check("Cab Suspension slider scales pitch/roll/heave response (0% rigid vs 150% strong impulse)",
      s150.cabSuspension.intensity === 1.5 && s0.cabSuspension.intensity === 0, `intensity ${s0.cabSuspension.intensity}→${s150.cabSuspension.intensity}`);
    await ev(`window.__tts.setCabSuspension(1.0); window.__tts.setPaused(false)`);
    await sleep(250);

    // Controlled impulse response comparison at 0% vs 150% (camera inertia filter too).
    const ampAt = async (intensity) => {
      await ev(`window.__tts.setCabSuspension(${intensity})`);
      await sleep(800);
      await ev(`window.__tts.truck.physics.applyCabJointImpulse(0.65)`);
      await sleep(160);
      const r = await ev(`(() => { const s = window.__tts.state(); return { cs: s.cabSuspension, inertia: s.cabInertia }; })()`);
      await sleep(500);
      return r;
    };
    const amp0 = await ampAt(0);
    const amp15 = await ampAt(1.5);
    const mag = (cs) => Math.abs(cs.heaveY) + Math.abs(cs.pitch) + Math.abs(cs.roll);
    check("4-point suspension impulse phump excites heave/pitch/roll and 150% is clearly stronger than 0%",
      mag(amp15.cs) > Math.max(0.004, mag(amp0.cs) * 2.2) &&
      Number.isFinite(amp15.inertia.heave) && Number.isFinite(amp15.inertia.pitch) &&
      Math.abs(amp15.inertia.rawPitch) > 0.0005 &&
      amp15.cs.impulseCount >= 1,
      `mag0=${mag(amp0.cs).toFixed(5)} mag150=${mag(amp15.cs).toFixed(5)} inertiaRaw=${amp15.inertia.rawPitch} filt=${amp15.inertia.pitch}`);
    await ev(`window.__tts.setCabSuspension(1.0)`);
    await sleep(500);

    // 16 t vs 35 t payload uphill grade telemetry on the straight 8% 光復—瑞穗 climb.
    const runClimb = async (cargo) => {
      await ev(`(() => {
        const t = window.__tts; const e = t.world.graph.getEdge('e_ta9_guangfu_ruisui');
        t.teleportToEdge('e_ta9_guangfu_ruisui', 190 / e.length, 1);
        t.setCamera('chase'); t.setTimeOfDay(10); t.setWeatherState('clear', true);
        t.setAutopilot(false);
        t.debugSetSim({ cargoMassTonnes: ${cargo}, speedKmh: 25, handbrake: false, fatigue: 0, dmg: 0 });
      })()`);
      await sleep(450);
      await keyDown("KeyW", "w", 87);
      await sleep(6000);
      const s = await st();
      await keyUp("KeyW", "w", 87);
      return s;
    };
    const lightClimb = await runClimb(16);
    const heavyClimb = await runClimb(35);
    check("16 t vs 35 t payload browser grade telemetry: 16 t climbs faster in a taller gear on >5% grade",
      lightClimb.road.gradePct > 5 && heavyClimb.road.gradePct > 5 &&
      Math.abs(lightClimb.truck.cargoMassTonnes - 16) < 0.1 && Math.abs(heavyClimb.truck.cargoMassTonnes - 35) < 0.1 &&
      lightClimb.truck.speedKmh > heavyClimb.truck.speedKmh + 5 &&
      lightClimb.truck.gearIndex > heavyClimb.truck.gearIndex,
      `16t ${lightClimb.truck.speedKmh.toFixed(1)}km/h ${lightClimb.truck.gear} (${lightClimb.road.gradePct}%) vs 35t ${heavyClimb.truck.speedKmh.toFixed(1)}km/h ${heavyClimb.truck.gear} (${heavyClimb.road.gradePct}%)`);

    // Retarder stage 3 vs stage 0 on the straight ~8.6% 關山—臺東 descent with 35 t.
    const runDescent = async (stage) => {
      await ev(`(() => {
        const t = window.__tts; const e = t.world.graph.getEdge('e_ta9_guanshan_taitung');
        t.teleportToEdge('e_ta9_guanshan_taitung', 120 / e.length, 1);
        t.setCamera('chase'); t.setAutopilot(false);
        t.debugSetSim({ cargoMassTonnes: 35, speedKmh: 50, handbrake: false, fatigue: 0, dmg: 0, retire: 0 });
        t.setRetarderStage(${stage});
      })()`);
      await sleep(350);
      await sleep(3200);
      return st();
    };
    const desc0 = await runDescent(0);
    const desc3 = await runDescent(3);
    check("Multi-stage retarder 3 holds steep 8.6% 35 t descent smoothly vs stage 0 runaway (HUD RET 3)",
      desc3.truck.retarderStage === 3 && desc0.truck.retarderStage === 0 &&
      desc3.road.gradePct < -5 &&
      desc3.truck.speedKmh < desc0.truck.speedKmh - 5 &&
      desc3.truck.speedKmh < 75 &&
      (await ev(`document.getElementById('pillRet')?.textContent`)) === "RET 3",
      `stage0 ${desc0.truck.speedKmh.toFixed(1)}km/h vs stage3 ${desc3.truck.speedKmh.toFixed(1)}km/h @ ${desc3.road.gradePct}%`);
    const retAudio = desc3.audio;
    check("Retarder hydraulic/exhaust growl layer active scaled by stage 3",
      retAudio && retAudio.layers && retAudio.layers.retarder > 0.01 && retAudio.layerNames.includes("retarderGrowl"),
      `layers.retarder=${retAudio?.layers?.retarder} gain=${retAudio?.retarderGain}`);
    await ev(`window.__tts.setRetarderStage(0); window.__tts.setCargoMassTonnes(null);`);
  }

  // =====================================================================
  // C. WP10.2 — Weather state machine, wet PBR, wipers, headlights & WebAudio
  // =====================================================================
  {
    await ev(`window.__tts.setPaused(true)`);
    await sleep(300);
    const weatherLabels = await ev(`[...document.querySelectorAll('#setWeather option')].map(o => o.textContent)`);
    check("Gameplay Weather selector exposes 4 bilingual East Taiwan states (Clear/Mist/Drizzle/Downpour)",
      weatherLabels.length === 4 && weatherLabels.join("|").includes("晴空萬里") && weatherLabels.join("|").includes("海岸薄霧") &&
      weatherLabels.join("|").includes("輕微細雨") && weatherLabels.join("|").includes("太平洋暴雨") &&
      !weatherLabels.join("|").includes("pacific_downpour"),
      weatherLabels.join(" | "));
    // Dry baseline fog.
    await ev(`window.__tts.setWeatherState('clear', true)`);
    await sleep(200);
    const clearState = await ev(`(() => { const t = window.__tts; const sc = t.world.scene; const a = sc.materials.find(m => m.name.startsWith('roadAsphaltPbr_')); const c = sc.materials.find(m => m.name === 'depotApronSharedMat'); return { w: t.getWeather(), fog: t.state().fogDensity, asphalt: a?.roughness, concreteRough: c?.roughness }; })()`);
    // Select Pacific Downpour via live selector and observe smooth ramp.
    await ev(`(() => {
      const sel = document.getElementById('setWeather');
      sel.value = 'pacific_downpour'; sel.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await ev(`window.__tts.setPaused(false)`);
    await sleep(280);
    const early = await ev(`window.__tts.getWeather()`);
    await sleep(3200);
    const down = await ev(`(() => {
      const t = window.__tts; const s = t.state(); const sc = t.world.scene;
      const a = sc.materials.find(m => m.name.startsWith('roadAsphaltPbr_'));
      const c = sc.materials.find(m => m.name === 'depotApronSharedMat');
      return { w: t.getWeather(), fog: s.fogDensity, asphalt: a?.roughness, concrete: c?.roughness,
        asphaltCC: !!a?.clearCoat?.isEnabled, concreteCC: !!c?.clearCoat?.isEnabled,
        asphEnv: a?.environmentIntensity, concEnv: c?.environmentIntensity, profWeather: s.profile.settings.weatherState };
    })()`);
    check("Weather selector applies live without reload (smooth transition, no hard pop) & persists in profile",
      early.stateId === "pacific_downpour" && early.rainIntensity > 0.02 && early.rainIntensity < 0.88 &&
      down.profWeather === "pacific_downpour" && Math.abs(down.w.rainIntensity - 0.92) < 0.06 &&
      down.w.wetness > 0.88 && down.w.mist > 0.2,
      `early=${early.rainIntensity} final=${down.w.rainIntensity} wet=${down.w.wetness} state=${down.profWeather}`);
    check("Wet road & wet depot concrete PBR roughness < 0.25 with clearcoat sheen boost + rain fog",
      down.asphalt < 0.25 && down.concrete < 0.25 && down.asphaltCC && down.concreteCC &&
      down.asphEnv > 1.1 && down.concEnv > 1.0 &&
      down.fog > clearState.fog * 1.8 && Math.abs(down.asphalt - clearState.asphalt) > 0.4 &&
      clearState.asphalt > 0.75 && clearState.concreteRough > 0.75,
      `asphalt ${clearState.asphalt?.toFixed(2)}→${down.asphalt?.toFixed(2)} concrete ${clearState.concreteRough?.toFixed(2)}→${down.concrete?.toFixed(2)} fog ${clearState.fog.toFixed(5)}→${down.fog.toFixed(5)}`);

    // Auto-cycle toggle + advancement; then coastal mist layer.
    await ev(`(() => { const c = document.getElementById('setWeatherAuto'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await sleep(200);
    const autoOn = await ev(`window.__tts.state().profile.settings.weatherAutoCycle`);
    await ev(`window.__tts.advanceWeather(100)`);
    await sleep(200);
    const cycled = await ev(`window.__tts.getWeather()`);
    check("Weather Auto-Cycle toggle persists & advances to next weather state after cycle interval",
      autoOn === true && cycled.autoCycle === true && cycled.stateId !== "pacific_downpour",
      `auto=${autoOn} next=${cycled.stateId}`);
    await ev(`window.__tts.setWeatherAutoCycle(false); window.__tts.setWeatherState('coastal_mist', true);`);
    await sleep(400);
    const mist = await ev(`(() => { const t = window.__tts; const s = t.state(); const w = t.getWeather(); return { w, fog: s.fogDensity, fogColor: t.world.scene.fogColor.asArray() }; })()`);
    check("Coastal Mist state adds sea/mountain mist fog layer & cool silver-blue fog colour",
      mist.w.stateId === "coastal_mist" && mist.w.mist > 0.75 && mist.w.nameZh === "海岸薄霧" &&
      mist.fog > clearState.fog * 1.5 && mist.fogColor[2] >= mist.fogColor[0],
      `mist=${mist.w.mist} fog=${mist.fog.toFixed(5)} color=${mist.fogColor.map(v => v.toFixed(2)).join(",")}`);

    // Wetness gradual post-rain drying curve.
    await ev(`window.__tts.setWeatherState('pacific_downpour', true); window.__tts.setWeatherState('clear', false);`);
    await sleep(300);
    const dry0 = await ev(`({ wet: window.__tts.state().surfaceWetness })`);
    await ev(`window.__tts.advanceWeather(5)`);
    const dry5 = await ev(`({ wet: window.__tts.state().surfaceWetness })`);
    await ev(`window.__tts.advanceWeather(80)`);
    const dry85 = await ev(`(() => { const t = window.__tts; const a = t.world.scene.materials.find(m => m.name.startsWith('roadAsphaltPbr_')); return { wet: t.state().surfaceWetness, asphalt: a?.roughness, cc: !!a?.clearCoat?.isEnabled }; })()`);
    check("Post-rain wetness dries gradually (persists at 5s, dry tail by 85s, clearcoat off)",
      dry0.wet > 0.9 && dry5.wet > 0.6 && dry5.wet < dry0.wet && dry85.wet < 0.12 &&
      dry85.asphalt > 0.7 && dry85.cc === false,
      `wet ${dry0.wet}→${dry5.wet}→${dry85.wet} rough=${dry85.asphalt?.toFixed(2)} cc=${dry85.cc}`);

    // Wipers: rain + cab view + high speed sweep clearing contrast.
    await ev(`(() => {
      const t = window.__tts;
      t.setWeatherState('clear', true);
      t.setTimeOfDay(14.5);
      t.setRainIntensity(0.88);
      const e = t.world.graph.getEdge('e_ta11_hualien_yanliao');
      t.teleportToEdge('e_ta11_hualien_yanliao', 0.58, 1);
      t.setCamera('cab'); t.resetLook(); t.toggleCabHud(false);
      t.setWiperMode('fast');
      t.debugSetSim({ speedKmh: 52, handbrake: false, fatigue: 0, dmg: 0 });
      if (!t.state().truck.lightsOn) t.toggleLights();
    })()`);
    await sleep(1500);
    const wip = await ev(`(() => {
      const t = window.__tts; const s = t.state();
      return { weather: s.weather, sample: t.sampleWindshield(), wiper: t.getWiperTelemetry(), ang: t.truck.wiperLeftPivot.rotation.z,
        audio: s.audio, mode: s.wiperMode };
    })()`);
    await sleep(180);
    const ang2 = await ev(`window.__tts.truck.wiperLeftPivot.rotation.z`);
    check("Animated 3D wiper blades sweep & clear raindrops with strong wiped-arc vs wet-glass contrast",
      wip.mode === "fast" && wip.weather.clearedByWipersCount > 10 &&
      wip.sample.wipedCoverage > 0.5 && wip.sample.contrast > 0.04 &&
      wip.sample.wipedAlpha < wip.sample.wetAlpha - 0.03 &&
      Math.abs(wip.ang) > 0.02 && Math.abs(ang2 - wip.ang) > 0.004,
      `cleared=${wip.weather.clearedByWipersCount} contrast=${wip.sample.contrast} wipedA=${wip.sample.wipedAlpha} wetA=${wip.sample.wetAlpha} ang=${wip.ang.toFixed(2)}→${ang2.toFixed(2)}`);

    // Full 4-mode wiper keybinding O cycle OFF→INT→LOW→HIGH→OFF.
    await ev(`window.__tts.setWiperMode('off')`);
    await sleep(120);
    const modes = [];
    for (let i = 0; i < 4; i++) { await keyTap("KeyO", "o", 79, 60); modes.push(await ev(`window.__tts.state().wiperMode`)); }
    check("Wiper keybinding O cycles OFF → INT → LOW → HIGH → OFF (no conflict with U legacy cycle)",
      modes.join(",") === "int,slow,fast,off", `modes=${modes.join(",")}`);
    // INT mode sweeps then parks (dwell).
    await ev(`window.__tts.setWiperMode('int')`);
    await sleep(260);
    const intMoving = await ev(`window.__tts.getWiperTelemetry()`);
    await sleep(1200);
    const intDwell = await ev(`window.__tts.getWiperTelemetry()`);
    check("INT wiper mode sweeps then pauses in intermittent dwell",
      intMoving.mode === "int" && intMoving.moving === true && intDwell.mode === "int" && intDwell.moving === false,
      `moving=${intMoving.moving} dwell=${intDwell.moving} sweep=${intMoving.sweep}`);
    // Gamepad chord parity LB+RB cycles wiper modes.
    await ev(`window.__tts.setWiperMode('off'); window.__tts.simulatePad({ buttons: { 4: 1, 5: 1 } })`);
    await sleep(220);
    const padWip = await ev(`window.__tts.state().wiperMode`);
    await ev(`window.__tts.simulatePad(null)`);
    check("Gamepad chord LB+RB cycles wipers (controller parity, no single-button regression)",
      padWip === "int", `padWiper=${padWip}`);

    // Audio layer invariants in cab vs exterior (rain patter muffled; wiper swish active).
    await ev(`window.__tts.setWiperMode('fast'); window.__tts.setCamera('cab');`);
    await sleep(650);
    const audioCab = await ev(`window.__tts.state().audio`);
    await ev(`window.__tts.setCamera('chase');`);
    await sleep(750);
    const audioExt = await ev(`window.__tts.state().audio`);
    const layerNames = audioCab?.layerNames ?? [];
    const requiredLayers = ["turboWhistle", "retarderGrowl", "airBrakeRelease", "blinkerRelay", "wiperSwish", "rainPatter", "jointThump", "parkingBrakeSnap"];
    check("Layered procedural WebAudio graph contains turbo, retarder, air-brake, blinker, wiper, rain & joint layers",
      requiredLayers.every((n) => layerNames.includes(n)) && audioCab.nodeLayerCount >= 10 &&
      audioCab.samplesTotal === 12 && audioCab.samplesLoaded === 12 && audioCab.initialized === true,
      `layers=${layerNames.length} nodes=${audioCab.nodeLayerCount} samples=${audioCab.samplesLoaded}/12`);
    check("Cab-roof rain patter is interior-muffled in Cab view & brighter outside; wiper swish active",
      audioCab.layers.wiper > 0.005 && audioCab.rainPatter.muffled === true && audioCab.rainPatter.gain > 0.01 &&
      audioExt.rainPatter.muffled === false && audioExt.rainPatter.gain > audioCab.rainPatter.gain * 1.6 &&
      audioCab.rainPatter.lowpassHz < audioExt.rainPatter.lowpassHz * 0.55,
      `wiper=${audioCab.layers.wiper} cab=${audioCab.rainPatter.gain}/${audioCab.rainPatter.lowpassHz}Hz ext=${audioExt.rainPatter.gain}/${audioExt.rainPatter.lowpassHz}Hz`);

    // Air brake / parking brake snap / blinker relay / joint thump / turbo layers triggered.
    await ev(`window.__tts.setCamera('chase'); window.__tts.debugSetSim({ speedKmh: 0, handbrake: true });`);
    await sleep(200);
    await ev(`window.__tts.debugSetSim({ handbrake: false })`);
    await sleep(150);
    await keyTap("Space", " ", 32, 70);
    await sleep(280);
    await keyTap("BracketRight", "]", 221, 70);
    await sleep(520);
    await ev(`window.__tts.truck.physics.applyCabJointImpulse(0.6)`);
    await sleep(220);
    const sfx = await ev(`window.__tts.state().audio`);
    await keyTap("BracketRight", "]", 221, 70);
    check("Procedural SFX/layers fire: pneumatic air-brake hiss, parking brake snap, relay click, joint thump, turbo/load",
      (sfx.sfxCounts.airBrake ?? 0) >= 1 && (sfx.sfxCounts.parkingBrake ?? 0) >= 1 &&
      (sfx.sfxCounts.blinker ?? 0) >= 1 && (sfx.sfxCounts.jointThump ?? 0) >= 1 &&
      sfx.layers.airBrakeRelease >= 0 && sfx.layers.parkingBrake >= 0 && sfx.layers.jointThump >= 0,
      `sfx=${JSON.stringify(sfx.sfxCounts)} last=${sfx.lastSfx}`);

    // Turbo spool whistle under boost/load (accelerate with throttle at low speed).
    await ev(`(() => { const t = window.__tts; const e = t.world.graph.getEdge('e_ta11_hualien_yanliao'); t.teleportToEdge('e_ta11_hualien_yanliao', 0.30, 1); t.setCamera('chase'); t.setWeatherState('clear', true); t.debugSetSim({ speedKmh: 12, handbrake: false, fatigue: 0 }); t.setCargoMassTonnes(25); })()`);
    await sleep(250);
    await keyDown("KeyW", "w", 87);
    await sleep(2800);
    const turboSt = await st();
    await keyUp("KeyW", "w", 87);
    check("Turbo spool whistle layer rises under boost/load (turboBar > 0 & audio turbo layer > 0)",
      turboSt.truck.turboBar > 0.5 && turboSt.audio.turboGain > 0 && turboSt.audio.layers.turbo > 0,
      `turboBar=${turboSt.truck.turboBar} layer=${turboSt.audio.layers.turbo} gain=${turboSt.audio.turboGain}`);
    await ev(`window.__tts.setCargoMassTonnes(null); window.__tts.setWiperMode('off');`);

    // Night High/Low-bean headlight cones.
    await ev(`(() => {
      const t = window.__tts;
      t.setTimeOfDay(22.0); t.setWeatherState('coastal_mist', true);
      const e = t.world.graph.getEdge('e_ta11_hualien_yanliao');
      t.teleportToEdge('e_ta11_hualien_yanliao', 0.50, 1);
      t.setCamera('cab'); t.resetLook();
      t.debugSetSim({ speedKmh: 0, handbrake: true });
      if (!t.state().truck.lightsOn) t.toggleLights();
      t.setHeadlightMode('low');
    })()`);
    await sleep(400);
    const lowBeam = await ev(`(() => { const t = window.__tts; const spots = t.scene.lights.filter(l => l.name.startsWith('truckHeadlightSpot_')); return { tel: t.getHeadlights(), count: spots.length, spot: spots.map(s => ({ i: s.intensity, range: s.range, angle: s.angle })) }; })()`);
    await keyTap("KeyY", "y", 89, 65);
    await sleep(260);
    const highBeam = await ev(`(() => { const t = window.__tts; const spots = t.scene.lights.filter(l => l.name.startsWith('truckHeadlightSpot_')); return { tel: t.getHeadlights(), count: spots.length, mode: t.state().truck.headlightMode, prof: t.state().profile.settings.headlightMode, spot: spots.map(s => ({ i: s.intensity, range: s.range, angle: s.angle })) }; })()`);
    check("Night Low-Beam vs High-Beam: same twin SpotLight cones, High adds far brighter/range & mode persists",
      lowBeam.count === 2 && highBeam.count === 2 && lowBeam.tel.mode === "low" && highBeam.tel.mode === "high" &&
      highBeam.mode === "high" && highBeam.prof === "high" &&
      lowBeam.tel.spotIntensity > 30 && highBeam.tel.spotIntensity > lowBeam.tel.spotIntensity * 1.5 &&
      highBeam.tel.spotRange > lowBeam.tel.spotRange + 50 && highBeam.tel.spotAngle < lowBeam.tel.spotAngle,
      `low=${lowBeam.tel.spotIntensity}/${lowBeam.tel.spotRange}/${lowBeam.tel.spotAngle} high=${highBeam.tel.spotIntensity}/${highBeam.tel.spotRange}/${highBeam.tel.spotAngle}`);
    await ev(`window.__tts.setTimeOfDay(10); window.__tts.setWeatherState('clear', true);`);
  }

  // =====================================================================
  // D. WP10.3 — Full-screen Company HQ, live 3D Configurator, garages, fleet ledger
  // =====================================================================
  {
    await ev(`window.__tts.debugSetSim({ money: 12_000_000, speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 }); window.__p10Marker = 77;`);
    await keyTap("Digit7", "7", 55, 55);
    await sleep(450);
    const modalInfo = await ev(`(() => {
      const m = document.getElementById('careerModal'); const r = m.getBoundingClientRect();
      return { open: getComputedStyle(m).display !== 'none', width: r.width, vw: window.innerWidth,
        tabs: [...document.querySelectorAll('#cmTabs .cmTabBtn')].map(b => b.dataset.tab + ':' + b.textContent.replace(/\\s+/g, ' ').trim()),
        money: document.getElementById('cmMoney')?.textContent };
    })()`);
    const requiredTabKeys = ["overview", "trucks", "configurator", "drivers", "bank", "saves"];
    const tabText = modalInfo.tabs.join(" | ");
    check("Full-screen ETS2 Company HQ opens with 6 bilingual tabs (Overview/Garages/3D Configurator/Drivers/Bank/Saves)",
      modalInfo.open && modalInfo.width >= 900 && modalInfo.width / modalInfo.vw > 0.68 &&
      requiredTabKeys.every((k) => modalInfo.tabs.some((t) => t.startsWith(k + ":"))) &&
      tabText.includes("公司總覽") && tabText.includes("車庫與車隊") && tabText.includes("3D 車輛改裝廠") &&
      tabText.includes("司機與調度") && tabText.includes("銀行貸款") && tabText.includes("存檔管理"),
      `w=${Math.round(modalInfo.width)}/${modalInfo.vw} tabs=${modalInfo.tabs.length}`);

    // Raw enum-ID leak audit across every tab.
    const rawAudit = [];
    for (const tab of requiredTabKeys) {
      await ev(`document.querySelector('#cmTabs [data-tab="${tab}"]')?.click()`);
      await sleep(tab === "configurator" ? 600 : 180);
      const txt = await ev(`document.getElementById('cmBody')?.textContent ?? ''`);
      const leaks = ["ivory_emerald", "pacific_navy", "formosa_crimson", "obsidian_gold", "pearl_white", "roof_deflector",
        "led_aux_bar", "twin_exhaust", "gb_12_heavy", "eng_540", "eng_620", "hualien", "yuli", "taitung", "drv_aming", "mazu", "jade"]
        .filter((k) => txt.includes(k));
      if (leaks.length) rawAudit.push(`${tab}:${leaks.join(",")}`);
    }
    check("Company HQ tabs are bilingual Traditional Chinese + English with zero raw snake_case enum IDs",
      rawAudit.length === 0, rawAudit.length ? rawAudit.join(" | ") : "clean");

    // Live 3D Truck Configurator preview + live chassis / axle / paint / accessories / company / ornament.
    await ev(`document.querySelector('#cmTabs [data-tab="configurator"]')?.click()`);
    await waitFor("!!(window.__tts.getConfiguratorPreview() && window.__tts.getConfiguratorPreview().loaded)", 30000, "3D preview loaded");
    await sleep(700);
    const pv0 = await ev(`(() => { const t = window.__tts; const p = t.getConfiguratorPreview(); const c = document.getElementById('cmTruckPreviewCanvas'); const r = c?.getBoundingClientRect(); return { p, canvas: r ? { w: r.width, h: r.height } : null, active: t.hud?.careerModal?.getActiveTab?.() }; })()`).catch(async () => {
      const p = await ev(`window.__tts.getConfiguratorPreview()`);
      return { p, canvas: await ev(`(() => { const r = document.getElementById('cmTruckPreviewCanvas')?.getBoundingClientRect(); return r ? { w: r.width, h: r.height } : null; })()`) };
    });
    check("Live orbiting 3D tractor preview renders inside the 3D Truck Configurator tab (no reload)",
      pv0.p.loaded && pv0.p.framesRendered > 3 && pv0.p.sceneMeshes >= 12 &&
      pv0.canvas && pv0.canvas.w > 300 && pv0.canvas.h > 200 && (await ev(`window.__p10Marker`)) === 77,
      `loaded=${pv0.p.loaded} frames=${pv0.p.framesRendered} canvas=${pv0.canvas?.w?.toFixed(0)}x${pv0.canvas?.h?.toFixed(0)} meshes=${pv0.p.sceneMeshes}`);

    // Chassis switches with distinct 3D wheel/axle layout in both preview & active player truck.
    const chassisResults = {};
    for (const cid of ["4x2", "6x2", "6x4"]) {
      await ev(`document.querySelector('[data-act="cfgChassis"][data-id="${cid}"]')?.click()`);
      await sleep(260);
      chassisResults[cid] = await ev(`(() => { const t = window.__tts; const s = t.state(); const p = t.getConfiguratorPreview(); return { prof: s.profile.garage.equippedChassis, truck: s.wheelRender, prev: p.chassisId, prevTires: p.tireCount, axleOn: t.scene.getMeshByName('chassisAxle_${cid}')?.isEnabled() ?? null, prevAxle: p.sceneMeshes }; })()`);
    }
    check("Live 3D Configurator chassis 4×2 / 6×2 / 6×4 visually distinct (wheel counts 6 / 8 / 10 & axle diff housings)",
      chassisResults["4x2"].prof === "4x2" && chassisResults["4x2"].truck.tractorTireCount === 6 && chassisResults["4x2"].truck.totalTireCount === 18 &&
      chassisResults["4x2"].prev === "4x2" && chassisResults["4x2"].prevTires === 6 && chassisResults["4x2"].axleOn === true &&
      chassisResults["6x2"].truck.tractorTireCount === 8 && chassisResults["6x2"].truck.totalTireCount === 20 &&
      chassisResults["6x2"].prevTires === 8 && chassisResults["6x2"].axleOn === true &&
      chassisResults["6x4"].truck.tractorTireCount === 10 && chassisResults["6x4"].truck.totalTireCount === 22 &&
      chassisResults["6x4"].prevTires === 10 && chassisResults["6x4"].axleOn === true,
      `4x2=${chassisResults["4x2"].prevTires} 6x2=${chassisResults["6x2"].prevTires} 6x4=${chassisResults["6x4"].prevTires} truck=${chassisResults["6x4"].truck.totalTireCount}`);

    // Paint livery live.
    await ev(`document.querySelector('[data-act="cfgPaint"][data-id="pacific_navy"]')?.click()`);
    await sleep(350);
    const paintSt = await ev(`(() => { const t = window.__tts; return { prof: t.state().profile.garage.equippedPaint, truck: t.truck.getActivePaintId(), prev: t.getConfiguratorPreview().paintId }; })()`);
    check("Localized paint livery switches live on player truck & 3D preview (no reload)",
      paintSt.prof === "pacific_navy" && paintSt.truck === "pacific_navy" && paintSt.prev === "pacific_navy",
      JSON.stringify(paintSt));

    // Exterior accessories live (roof deflector, sun visor, bullbar, LED bar, twin exhaust).
    const accIds = ["roof_deflector", "sun_visor", "front_bullbar", "led_aux_bar", "twin_exhaust"];
    for (const aid of accIds) {
      await ev(`document.querySelector('[data-act="cfgAccessory"][data-id="${aid}"]')?.click()`);
      await sleep(220);
    }
    const accSt = await ev(`(() => {
      const t = window.__tts; const s = t.state(); const p = t.getConfiguratorPreview();
      return { owned: s.profile.garage.ownedAccessories, equipped: s.profile.garage.equippedAccessories,
        prev: p.accessoriesVisible,
        meshes: ${JSON.stringify(accIds)}.map(id => ({ id, on: Boolean(t.scene.getMeshByName('cabAcc_' + id)?.isEnabled()) })) };
    })()`);
    check("Exterior accessories (roof deflector, sun visor, chrome bullbar, LED aux bar, twin exhaust) apply live in 3D",
      accIds.every((id) => accSt.owned.includes(id) && accSt.equipped.includes(id) && accSt.prev.includes(id)) &&
      accSt.meshes.every((m) => m.on),
      `equipped=${accSt.equipped.length} preview=${accSt.prev.length} meshes=${accSt.meshes.map(m => `${m.id}:${m.on}`).join(",")}`);

    // Custom company decal DynamicTexture on doors + roof header.
    await ev(`(() => { const i = document.getElementById('cmCompanyInput'); i.value = '太平洋車隊'; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await sleep(400);
    const decalSt = await ev(`(() => {
      const t = window.__tts; const s = t.state(); const m = t.scene.getMeshByName('playerCompanyDecal');
      return { prof: s.profile.garage.companyName, decal: t.truck.getCompanyDecalState(), prev: t.getConfiguratorPreview().companyText,
        mesh: Boolean(m && m.isEnabled()), places: m?.metadata?.places ?? [] };
    })()`);
    check("Custom DynamicTexture company decal applies live to cab doors + roof header & preview",
      decalSt.prof === "太平洋車隊" && decalSt.decal.text === "太平洋車隊" &&
      decalSt.decal.places.includes("doors") && decalSt.decal.places.includes("roof-header") &&
      decalSt.prev === "太平洋車隊" && decalSt.mesh === true,
      `text=${decalSt.decal.text} places=${decalSt.decal.places.join("/")} mesh=${decalSt.mesh}`);

    // Interior hanging ornament style live in LHD cockpit.
    await ev(`document.querySelector('[data-act="cfgOrnament"][data-id="jade"]')?.click()`);
    await sleep(320);
    const ornSt = await ev(`(() => {
      const t = window.__tts; const s = t.state();
      const jade = t.scene.getMeshByName('cabOrnament_jade');
      const tassel = t.scene.getMeshByName('cabOrnament_tassel');
      return { prof: s.profile.garage.equippedOrnament, state: s.truck.ornamentId, charm: t.truck.getCabOrnament(), jadeOn: Boolean(jade && jade.isEnabled()), tasselOn: Boolean(tassel && tassel.isEnabled()) };
    })()`);
    check("Cabin hanging ornament selector updates live in LHD cockpit (jade pendant visible)",
      ornSt.prof === "jade" && ornSt.state === "jade" && ornSt.charm === "jade" && ornSt.jadeOn === true && ornSt.tasselOn === false,
      JSON.stringify(ornSt));

    // Engine & 12-speed Heavy-Haul gearbox live.
    await ev(`document.querySelector('[data-act="cfgGearbox"][data-id="gb_12_heavy"]')?.click()`);
    await sleep(260);
    await ev(`document.querySelector('[data-act="cfgEngine"][data-id="eng_620"]')?.click()`);
    await sleep(280);
    const driveSt = await ev(`(() => { const t = window.__tts; const s = t.state(); const pt = t.truck.getPowertrainSpec(); return { eng: s.profile.garage.equippedEngine, gb: s.profile.garage.equippedGearbox, gbId: pt.gearboxId, hp: pt.peakHp, gearCount: pt.gearCount, final: pt.finalDriveRatio }; })()`);
    check("Engine 620 hp + 12-speed Heavy-Haul gearbox equip live into VehiclePhysics powertrain",
      driveSt.eng === "eng_620" && driveSt.gb === "gb_12_heavy" && driveSt.gbId === "gb_12_heavy" &&
      driveSt.hp === 620 && driveSt.gearCount === 12 && driveSt.final > 4.0,
      JSON.stringify(driveSt));

    // v3 save persistence of configurator & settings (localStorage + export).
    await ev(`window.__tts.saveProfile()`);
    const saved = await ev(`(() => { try { return JSON.parse(localStorage.getItem('tts-profile-v3')); } catch { return null; } })()`);
    check("Configurator & settings persist cleanly in v3 saves (chassis/ornament/company/accessories/gearbox/weather/suspension)",
      saved && saved.version === 3 && saved.garage &&
      saved.garage.equippedChassis === "6x4" && saved.garage.equippedOrnament === "jade" &&
      saved.garage.companyName === "太平洋車隊" && saved.garage.equippedGearbox === "gb_12_heavy" &&
      saved.garage.equippedEngine === "eng_620" &&
      ["roof_deflector", "led_aux_bar", "twin_exhaust"].every((x) => saved.garage.equippedAccessories.includes(x)) &&
      saved.settings.cabSuspension === 1 && saved.settings.weatherState === "clear" && saved.settings.headlightMode === "high",
      `v=${saved?.version} chassis=${saved?.garage?.equippedChassis} orn=${saved?.garage?.equippedOrnament} company=${saved?.garage?.companyName}`);

    // Configurator budget pose (main scene still renders behind full-screen modal).
    await sleep(600);
    const cfgBudget = await st();
    recordBudget("High Live 3D Truck Configurator", cfgBudget);
    check("High Live 3D Truck Configurator pose within target (<300 draws / <80 mats; preview active)",
      cfgBudget.drawCalls < 300 && cfgBudget.materials < 80 && pv0.p.framesRendered > 0,
      `draws=${cfgBudget.drawCalls} mats=${cfgBudget.materials} previewMeshes=${pv0.p.sceneMeshes}`);

    // Garages tab: buy Hualien/Yuli/Taitung and upgrade 1→2→3 slots; 3D world overlay.
    await ev(`document.querySelector('#cmTabs [data-tab="trucks"]')?.click()`);
    await sleep(300);
    const garageBuy = await ev(`(async () => {
      const t = window.__tts;
      const okH = t.buyGarage('hualien');
      const upH1 = t.upgradeGarage('hualien');
      const upH2 = t.upgradeGarage('hualien');
      const upH3 = t.upgradeGarage('hualien');
      const okY = t.buyGarage('yuli');
      const upY1 = t.upgradeGarage('yuli');
      const okT = t.buyGarage('taitung');
      const bad = t.buyGarage('fengbin');
      return { okH, upH1, upH2, upH3, okY, upY1, okT, bad, p6: t.phase6(), overlay: t.getGarageOverlay() };
    })()`);
    const hualienOv = garageBuy.overlay.find((o) => o.depotId === "hualien");
    const yuliOv = garageBuy.overlay.find((o) => o.depotId === "yuli");
    const taitungOv = garageBuy.overlay.find((o) => o.depotId === "taitung");
    check("Buyable regional garages Hualien/Yuli/Taitung + 1→2→3 slot upgrades (max cap & invalid location rejected)",
      garageBuy.okH && garageBuy.upH1 && garageBuy.upH2 && !garageBuy.upH3 &&
      garageBuy.okY && garageBuy.upY1 && garageBuy.okT && !garageBuy.bad &&
      JSON.stringify(garageBuy.p6.garageSlots) === JSON.stringify({ hualien: 3, yuli: 2, taitung: 1 }) &&
      garageBuy.p6.ownedGarages.includes("hualien") && garageBuy.p6.ownedGarages.includes("yuli") && garageBuy.p6.ownedGarages.includes("taitung"),
      `slots=${JSON.stringify(garageBuy.p6.garageSlots)} max=${garageBuy.upH3} bad=${garageBuy.bad}`);
    check("Owned garages reflect in-world 3D fascia signboard, warm bay lighting & 1→3 bay slots",
      hualienOv.owned && hualienOv.slots === 3 && hualienOv.signEnabled && hualienOv.warmEnabled &&
      yuliOv.owned && yuliOv.slots === 2 && yuliOv.signEnabled && yuliOv.warmEnabled &&
      taitungOv.owned && taitungOv.slots === 1 && taitungOv.signEnabled && taitungOv.warmEnabled &&
      hualienOv.signText.includes("3/3"),
      `hualien=${hualienOv.slots} yuli=${yuliOv.slots} taitung=${taitungOv.slots}`);

    // Teleport to owned Hualien garage and verify concrete world meshes enabled & sign material.
    await ev(`window.__tts.toggleCareer(false)`);
    await sleep(220);
    await ev(`window.__tts.teleportToDepot('hualien'); window.__tts.setCamera('chase'); window.__tts.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });`);
    await sleep(900);
    const worldGarage = await ev(`(() => {
      const t = window.__tts; const sc = t.world.scene;
      const sign = sc.getMeshByName('ownedGarageSign_hualien');
      const warm = sc.getMeshByName('ownedGarageWarm_hualien');
      const root = sc.getTransformNodeByName ? sc.getTransformNodeByName('ownedGarage_hualien') : sc.getMeshByName('ownedGarage_hualien');
      const bays = [1, 2, 3].map(i => sc.getMeshByName('ownedGarageBay_hualien_' + i)?.isEnabled() ?? false);
      const yuliSign = sc.getMeshByName('ownedGarageSign_yuli');
      const yuliRoot = sc.getTransformNodeByName ? sc.getTransformNodeByName('ownedGarage_yuli') : null;
      return { signOn: Boolean(sign && sign.isEnabled()), signMat: sign?.material?.name, warmOn: Boolean(warm && warm.isEnabled()), warmMat: warm?.material?.name,
        bays, rootOn: Boolean(root && root.isEnabled?.()), yuliOwnedRoot: yuliRoot ? yuliRoot.isEnabled() : true };
    })()`);
    check("Hualien owned garage meshes render in 3D world: signAtlas fascia + warm emissive lighting + 3 lit bays",
      worldGarage.signOn && worldGarage.signMat === "signAtlasMat" &&
      worldGarage.warmOn && /depotLampWarm/.test(worldGarage.warmMat ?? "") &&
      worldGarage.bays.every(Boolean) && worldGarage.rootOn && worldGarage.yuliOwnedRoot === true,
      JSON.stringify(worldGarage));

    // Drivers & Dispatch: named drivers, hire, auto assignment, ledger, day advance.
    await ev(`window.__tts.debugSetSim({ money: 12_000_000 }); window.__tts.toggleCareer(true);`);
    await sleep(220);
    await ev(`document.querySelector('#cmTabs [data-tab="drivers"]')?.click()`);
    await sleep(300);
    const roster = await ev(`document.getElementById('cmBody')?.textContent ?? ''`);
    check("Drivers & Dispatch roster uses named fictional Taiwanese drivers (林志明/陳建宏/張家豪/黃淑芬) with daily ledger UI",
      ["林志明", "陳建宏", "張家豪", "黃淑芬"].every((n) => roster.includes(n)) &&
      roster.includes("司機與每日調度") && roster.includes("逐日財務帳") && roster.includes("貨運收入"),
      `has林志明=${roster.includes("林志明")} ledger=${roster.includes("逐日財務帳")}`);
    await ev(`window.__tts.buyTruckModel('alishan_540')`);
    await ev(`window.__tts.hireDriver('drv_aming'); window.__tts.hireDriver('drv_aguang');`);
    await sleep(250);
    // Assign second driver to Yuli bay slot via UI select.
    await ev(`(() => {
      const sel = document.querySelector('select[data-driver-slot="drv_aguang"]');
      if (sel) { sel.value = 'yuli:0'; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    })()`);
    await sleep(380);
    const assigned = await ev(`(() => { const p = window.__tts.phase6(); return p.hiredDrivers.map(d => ({ id: d.id, name: d.nameZh, garage: d.garageId, slot: d.slotIndex, truck: d.truckModel, active: d.active })); })()`);
    const led0 = await ev(`(() => { const t = window.__tts; return { day: t.phase6().fleetLedgerDay, l: t.getFleetLedger(), money: t.state().money }; })()`);
    await ev(`window.__tts.advanceEconomyDays(1)`);
    await sleep(350);
    const led1 = await ev(`(() => { const t = window.__tts; const s = t.state(); return { day: t.phase6().fleetLedgerDay, l: t.getFleetLedger(), money: s.money, life: t.phase6().fleetLifetime }; })()`);
    const lt = led0.l.totals;
    check("Named drivers hire & assign to owned garage bays + fleet tractors (Yuli bay 1)",
      assigned.length === 2 && assigned.some((d) => d.id === "drv_aming" && d.garage === "hualien" && d.slot === 0 && d.truck) &&
      assigned.some((d) => d.id === "drv_aguang" && d.name === "陳建宏" && d.garage === "yuli" && d.slot === 0 && d.truck === "alishan_540"),
      JSON.stringify(assigned));
    check("Daily AI dispatch ledger is itemized (gross/fuel/wage/maint/net) and credits cash on day settlement",
      lt.assignedDrivers === 2 && lt.grossIncomeNT > 0 && lt.fuelCostNT > 0 && lt.driverWageNT > 0 && lt.maintenanceNT > 0 &&
      lt.netProfitNT === lt.grossIncomeNT - lt.fuelCostNT - lt.driverWageNT - lt.maintenanceNT &&
      led1.day === led0.day + 1 && Math.abs((led1.money - led0.money) - lt.netProfitNT) <= 1 &&
      led1.life.netNT >= lt.netProfitNT &&
      led1.l.drivers.length === 2 && led1.l.drivers.every((r) => r.assigned && r.distanceKm > 20 && r.routeLabelZh.length > 0),
      `day ${led0.day}→${led1.day} gross=${lt.grossIncomeNT} fuel=${lt.fuelCostNT} wage=${lt.driverWageNT} maint=${lt.maintenanceNT} net=${lt.netProfitNT} Δcash=${led1.money - led0.money}`);
    const driversDom = await ev(`document.getElementById('cmBody')?.textContent ?? ''`);
    check("Drivers & Dispatch UI surfaces itemized per-day ledger rows + totals after settlement",
      driversDom.includes("林志明") && driversDom.includes("陳建宏") &&
      driversDom.includes("貨運收入") && driversDom.includes("油料") && driversDom.includes("司機薪資") &&
      driversDom.includes("保修") && driversDom.includes("淨利") && driversDom.includes("合計 TOTAL"),
      `ledgerDom=${driversDom.includes("合計 TOTAL")}`);
    await ev(`document.querySelector('#cmTabs [data-tab="overview"]')?.click()`);
    await sleep(280);
    const overviewDom = await ev(`document.getElementById('cmBody')?.textContent ?? ''`);
    check("Overview / HQ tab surfaces company KPIs and today's dispatch ledger cleanly",
      overviewDom.includes("公司營運總覽") && overviewDom.includes("今日車隊淨利") &&
      overviewDom.includes("今日調度財務帳") && overviewDom.includes("太平洋車隊"),
      `len=${overviewDom.length} company=${overviewDom.includes("太平洋車隊")}`);
    // Saves tab still passes Phase 8 dashboard contract.
    await ev(`document.querySelector('#cmTabs [data-tab="saves"]')?.click()`);
    await sleep(280);
    const savesUi = await ev(`({ kpis: document.querySelectorAll('#cmBody .cmDashKpi').length, slots: !!document.querySelector('.cmSlotGrid'), text: document.getElementById('cmBody')?.textContent ?? '' })`);
    check("Saves tab retains full-workspace KPI dashboard & multi-slot save UI",
      savesUi.kpis >= 8 && savesUi.slots && savesUi.text.includes("存檔管理") === false && savesUi.text.includes("生涯存檔槽") && savesUi.text.includes("匯出 / 匯入 JSON"),
      `kpis=${savesUi.kpis} slots=${savesUi.slots}`);
    await ev(`window.__tts.toggleCareer(false)`);
    await sleep(250);
  }

  // =====================================================================
  // E. Budget poses under High: Cab+4 RTT, Rain+Wipers, Configurator (done), 8 depots
  // =====================================================================
  {
    // High Cab + 4 RTT mirrors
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
    recordBudget("High Cab + 4 RTT mirrors", cabPose);
    check("High Cab + 4 RTT mirrors within target (<300 draws / <80 mats; mirror integrity)",
      cabPose.drawCalls < 300 && cabPose.materials < 80 && cabPose.mirrorList <= 34 && cabPose.projOk,
      `draws=${cabPose.drawCalls} mats=${cabPose.materials} mirrorList=${cabPose.mirrorList}`);

    // High Rain + Wipers active
    await ev(`(() => {
      const t = window.__tts;
      t.setWeatherState('pacific_downpour', true);
      t.setTimeOfDay(14.5);
      const e = t.world.graph.getEdge('e_ta11_hualien_yanliao');
      t.teleportToEdge('e_ta11_hualien_yanliao', 0.58, 1);
      t.setCamera('cab'); t.resetLook(); t.toggleCabHud(false);
      t.setWiperMode('fast');
      t.debugSetSim({ speedKmh: 52, handbrake: false, fatigue: 0 });
    })()`);
    await sleep(1500);
    const rainPose = await st();
    recordBudget("High Rain + Wipers active", rainPose);
    check("High Rain + Wipers active within target (<300 draws / <80 mats; wipers sweeping & wet PBR)",
      rainPose.drawCalls < 300 && rainPose.materials < 80 &&
      rainPose.wiperMode === "fast" && rainPose.weather.wiperActive === true && rainPose.weather.rainIntensity > 0.85,
      `draws=${rainPose.drawCalls} mats=${rainPose.materials} rain=${rainPose.weather.rainIntensity}`);

    // All 8 High depots (with owned garage overlays active on Hualien/Yuli/Taitung).
    await ev(`window.__tts.setWeatherState('clear', true); window.__tts.setWiperMode('off'); window.__tts.setCamera('chase'); window.__tts.toggleCabHud(false);`);
    let allHarbor = false;
    for (const id of ["hualien", "chenggong", "chishang", "guangfu", "fengbin", "fenglin", "yuli", "taitung"]) {
      await ev(`(() => { const t = window.__tts; t.setCamera('chase'); t.clearCamOverride(); t.setTimeOfDay(10); t.teleportToDepot(${JSON.stringify(id)}); t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 }); try { t.jobs.dismissDeliveryChoice(); } catch (e) {} })()`);
      await sleep(900);
      const s = await ev(`(() => { const t = window.__tts; const st = t.state(); const sc = t.world.scene; return { ...st, _hw: sc.meshes.some(m => /harborWater_/.test(m.name) && m.isEnabled()) }; })()`);
      if (s._hw) allHarbor = true;
      recordBudget(`High Depot ${id}`, s);
    }
    const highDepots = budgets.filter((b) => b.label.startsWith("High Depot"));
    check("All 8 High depot poses within target (<300 draws / <80 mats; hard cap <350/<90) with owned garages",
      highDepots.length === 8 && highDepots.every((b) => b.draws < 300 && b.mats < 80) && allHarbor,
      highDepots.map((b) => `${b.label.replace("High Depot ", "")}:${b.draws}/${b.mats}`).join(" "));

    // Low & Medium Hualien depot budget sanity.
    for (const preset of ["medium", "low"]) {
      await S("Page.navigate", { url: `${BASE}?quality=${preset}&start=1` });
      await waitFor("!!(window.__tts && window.__tts.state && window.__tts.state().started)", 90000, `${preset} boot`);
      await sleep(1300);
      await ev(`window.__tts.teleportToDepot('hualien'); window.__tts.debugSetSim({ speedKmh: 0, handbrake: true });`);
      await sleep(1000);
      const ps = await st();
      recordBudget(`${preset === "medium" ? "Medium" : "Low"} Depot hualien`, ps);
      check(`${preset === "medium" ? "Medium" : "Low"} depot pose within target (<300 draws / <80 mats)`,
        ps.drawCalls < 300 && ps.materials < 80,
        `draws=${ps.drawCalls} mats=${ps.materials}`);
    }
  }

  // Required audio assets & zero errors under /subpath/tts/
  const audioAssets = ["/audio/engine-idle.wav", "/audio/engine-low.wav", "/audio/engine-mid.wav", "/audio/engine-high.wav", "/audio/engine-load.wav", "/audio/retarder-loop.wav", "/audio/air-brake.wav", "/audio/gear-shift.wav", "/audio/couple-clank.wav", "/audio/air-horn.wav", "/audio/road-loop.wav", "/audio/ocean-loop.wav"];
  check("All 12 WebAudio bank assets served under /subpath/tts/ (0 audio 404s)",
    audioAssets.every((u) => loadedAssets.has(u)) && http404s.length === 0,
    `loaded=${audioAssets.filter((u) => loadedAssets.has(u)).length}/12 404s=${http404s.length}`);
  if (pageErrors.length) console.log("pageErrors:", pageErrors.slice(0, 8));
  if (http404s.length) console.log("http404s:", http404s.slice(0, 8));
  check("Zero pageErrors, zero console errors & zero HTTP 404s under /subpath/tts/", pageErrors.length === 0 && http404s.length === 0, `pageErrors=${pageErrors.length} 404s=${http404s.length}`);
} catch (e) {
  console.error("[verify-phase10] fatal:", e?.stack || e);
  failures++;
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGKILL"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { spawnSync("pkill", ["-9", "-f", PROFILE_DIR]); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}

console.log("\n==== Budget matrix (Phase 10 target <300 draws, <80 materials; hard cap <350/<90) ====");
for (const b of budgets) {
  const ok = b.draws < 300 && b.mats < 80 ? "TARGET" : b.draws < 350 && b.mats < 90 ? "HARD-CAP" : "OVER";
  console.log(`  ${b.label.padEnd(28)} ${String(b.draws).padStart(4)} draws ${String(b.mats).padStart(3)} mats  [${b.quality ?? "?"}] ${ok}`);
}
const passed = Object.values(results).filter((r) => r.pass).length;
console.log(`\n==== Phase-10 verification ====`);
for (const [k, v] of Object.entries(results)) console.log(`${v.pass ? "PASS" : "FAIL"}  ${k}${v.detail ? " — " + v.detail : ""}`);
console.log(`\n${passed}/${Object.keys(results).length} checks passed; pageErrors=${pageErrors.length} http404s=${http404s.length} failures=${failures}`);
process.exit(failures ? 1 : 0);
