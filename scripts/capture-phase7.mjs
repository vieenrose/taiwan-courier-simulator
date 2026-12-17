// Phase 7 visual evidence capture (High preset, real GPU headless Chrome).
// Captures all required p7-*.jpg stills into docs/screenshots/.
// Usage: npm run build && node scripts/capture-phase7.mjs

import { spawn, spawnSync } from "node:child_process";
import http from "node:http";
import { rmSync, writeFileSync } from "node:fs";

const PORT = Number(process.env.TTS_PORT || 4189);
const BASE = process.env.TTS_URL || `http://127.0.0.1:${PORT}/`;
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9351);

const pageErrors = [];
const http404s = [];
let failures = 0;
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
const PROFILE_DIR = `/tmp/tts-p7-capture-${Date.now()}`;
const chrome = spawn("google-chrome", [
  "--headless=new", "--no-sandbox", "--disable-dev-shm-usage",
  "--use-gl=angle", "--enable-gpu",
  "--ignore-gpu-blocklist",
  `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${PROFILE_DIR}`,
  "--window-size=1280,720", "--mute-audio", "about:blank",
], { stdio: "ignore" });

let ws;
try {
  await waitForHttp(BASE, 20000);
  await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/version`, 20000);
  const ver = await new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${CDP_PORT}/json/version`, (res) => {
      res.setEncoding("utf8");
      let body = "";
      res.on("data", (d) => { body += d; });
      res.on("end", () => resolve(JSON.parse(body)));
    }).on("error", reject);
  });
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
  handlers.push((m) => {
    if (!m.sessionId || m.sessionId !== sessionId) return;
    if (m.method === "Runtime.exceptionThrown") {
      pageErrors.push("exception: " + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || "?"));
    } else if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
      pageErrors.push("console.error: " + m.params.args.map((a) => a.value ?? a.description ?? "").join(" "));
    } else if (m.method === "Log.entryAdded" && m.params.entry.level === "error") {
      pageErrors.push("log: " + m.params.entry.text);
    } else if (m.method === "Network.responseReceived" && m.params.response?.status >= 400) {
      const u = m.params.response.url;
      if (u.includes("/subpath/tts/") || u.includes("tts") || u.includes(`:${PORT}`)) http404s.push(`${m.params.response.status} ${u}`);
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
      await sleep(400);
    }
  }
  async function key(type, code, keyName, vk) {
    await S("Input.dispatchKeyEvent", { type, code, key: keyName, windowsVirtualKeyCode: vk });
  }
  const keyDown = (code, k, vk) => key("keyDown", code, k, vk);
  const keyUp = (code, k, vk) => key("keyUp", code, k, vk);

  const SHOTS = new URL("../docs/screenshots/", import.meta.url).pathname;
  async function shot(name) {
    await sleep(180);
    const r = await S("Page.captureScreenshot", { format: "jpeg", quality: 86 });
    writeFileSync(SHOTS + name, Buffer.from(r.data, "base64"));
    console.log("screenshot:", name);
  }
  const hideToast = () => ev(`document.getElementById('toast')?.style.setProperty('opacity', '0')`);

  // 1) Career Launchpad (fresh boot, orbiting truck)
  await S("Page.navigate", { url: BASE + "?quality=high" });
  await waitFor("!!(window.__tts && window.__tts.state() && !window.__tts.state().started)", 120000, "launchpad boot");
  await waitFor("window.__tts.state().drawCalls > 150", 20000, "launchpad render").catch(() => undefined);
  await sleep(2600);
  await shot("p7-launchpad.jpg");

  // Enter game
  await ev(`document.querySelector('#startBtn')?.click()`);
  await waitFor("window.__tts.state().started", 30000, "started");
  await sleep(900);

  // 2) Tabbed Settings (Graphics tab) on a clean coastal straight
  await ev(`(() => {
    const t = window.__tts;
    t.setAutopilot(false);
    t.setTimeOfDay(10);
    t.teleportToEdge('e_ta11_hualien_yanliao', 0.28, 1);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
    document.getElementById('toast')?.style.setProperty('opacity', '0');
  })()`);
  await sleep(1400);
  await ev(`window.__tts.setPaused(true);`);
  await sleep(450);
  await ev(`(() => {
    const sel = document.getElementById('setQuality');
    if (sel) { sel.value = 'high'; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    document.querySelector('.pauseTabBtn[data-ptab="graphics"]')?.click();
    document.getElementById('toast')?.style.setProperty('opacity', '0');
    document.getElementById('tutorialBanner')?.style.setProperty('display', 'none');
  })()`);
  await sleep(500);
  await shot("p7-settings-tabs.jpg");
  await ev(`window.__tts.setPaused(false)`);
  await sleep(350);

  // 3) Tutorial + 3D bay trigger showcase (aligned green frame at destination)
  {
    const st0 = await st();
    // Advance onboarding step 1 (cockpit + mirror setup) so the banner shows the docking step.
    await ev(`window.__tts.setCamera('cab');`);
    await sleep(650);
    await ev(`window.__tts.setCamera('chase');`);
    await sleep(350);
    // Load the starter quick job at the origin depot, then wait for toDeliver.
    await ev(`(() => {
      const t = window.__tts;
      t.setCamera('chase');
      t.teleportToDepot(${JSON.stringify(st0.job.from)});
      t.debugSetSim({ speedKmh: 0, cargoDmg: 0, fatigue: 0, handbrake: true });
      document.getElementById('toast')?.style.setProperty('opacity', '0');
    })()`);
    await waitFor("window.__tts.state().job.phase === 'toDeliver'", 20000, "quick job loaded");
    await ev(`(() => {
      const t = window.__tts;
      t.teleportToDepot(${JSON.stringify(st0.job.to)});
      t.debugSetSim({ speedKmh: 0, cargoDmg: 0, fatigue: 0, handbrake: true });
      document.getElementById('toast')?.style.setProperty('opacity', '0');
    })()`);
    await sleep(900);
    await ev(`(() => {
      const t = window.__tts;
      t.chooseDockingTier('skilled_reverse');
      t.alignRigToActiveBay(1.0);
      document.getElementById('toast')?.style.setProperty('opacity', '0');
    })()`);
    await waitFor("!!window.__tts.state().docking.activeBay", 8000, "skilled bay active").catch(() => undefined);
    await waitFor("window.__tts.state().phase7.tutorialText.includes('4/5')", 8000, "tutorial alignment step").catch(() => undefined);
    await sleep(700);
    await ev(`(() => {
      const t = window.__tts;
      const st = t.state();
      const d = t.world.depots.find(x => x.id === ${JSON.stringify(st0.job.to)});
      const bay = st.docking.activeBay;
      if (!d || !bay) return;
      const fx = d.tangent.x, fz = d.tangent.z;
      const ox = d.outward.x, oz = d.outward.z;
      // Yard/road-side elevated 3/4 view: truck in the green bay frame with depot fascia behind.
      t.setCamOverride(
        d.zoneCenter.x - fx * 18 - ox * 10, d.elevation + 9.4, d.zoneCenter.z - fz * 18 - oz * 10,
        bay.centerX, bay.centerY + 1.55, bay.centerZ,
      );
      document.getElementById('toast')?.style.setProperty('opacity', '0');
    })()`);
    await sleep(750);
    await shot("p7-tutorial-bay.jpg");
    await ev(`(() => {
      const t = window.__tts;
      t.clearCamOverride();
      t.snapCamera();
      // Keep remaining evidence stills clean: suppress retriggered onboarding banner/toast overlays.
      if (!document.getElementById('p7CleanUiStyle')) {
        const st = document.createElement('style');
        st.id = 'p7CleanUiStyle';
        st.textContent = '#tutorialBanner{display:none!important} #toast{opacity:0!important;transition:none!important} #dockHudMeter{display:none!important}';
        document.head.appendChild(st);
      }
    })()`);
    await sleep(350);
  }

  // 4) Freight Market job board (route preview SVG, stops, teasers)
  await ev(`window.__tts.setTimeOfDay(10); window.__tts.refreshMarket(); window.__tts.toggleFreightMarket(true);`);
  await sleep(650);
  await ev(`(() => {
    const rows = [...document.querySelectorAll('#fmTbody tr[data-contract-id]')];
    const multi = rows.find(r => r.querySelectorAll('.fmStopChip').length >= 4) || rows.find(r => r.querySelectorAll('.fmStopChip').length >= 3) || rows[0];
    multi?.click();
    // Scroll to the bottom so the taller multi-leg preview stays paired with the locked Lv.2/3 teasers,
    // then snap the first fully visible row directly beneath the sticky header (the 118 px bottom
    // spacer leaves enough slack that the final locked teaser stays fully in view too).
    const wrap = document.getElementById('fmTableWrap');
    if (wrap) {
      wrap.scrollTop = wrap.scrollHeight;
      const wr = wrap.getBoundingClientRect();
      const thead = wrap.querySelector('thead');
      const headH = thead ? thead.getBoundingClientRect().height : 0;
      const rows = [...wrap.querySelectorAll('#fmTbody tr[data-contract-id], #fmTbody tr.fmTeaserRow')];
      const firstBelow = rows.findIndex(r => r.getBoundingClientRect().top >= wr.top + headH - 1);
      // Snap the partially clipped row just above the fold down to sit cleanly under the sticky header.
      const snap = firstBelow > 0 ? rows[firstBelow - 1] : rows[Math.max(0, firstBelow)];
      if (snap) wrap.scrollTop += snap.getBoundingClientRect().top - (wr.top + headH);
    }
  })()`);
  await sleep(500);
  await shot("p7-job-board.jpg");
  await ev(`window.__tts.toggleFreightMarket(false)`);
  await sleep(300);

  // 5) Gas station with tactile hold-to-refuel modal, symmetric pump islands & LED price totem
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(10);
    t.setAutopilot(false);
    t.teleportToService('fuel-roadside');
    t.debugSetSim({ speedKmh: 0, fuel: 95, money: 5000, handbrake: true, fatigue: 0, dmg: 0 });
    const sp = t.state().servicePoints.find(x => x.id === 'fuel-roadside');
    const fx = Math.sin(sp.yaw), fz = Math.cos(sp.yaw);
    const rx = Math.cos(sp.yaw), rz = -Math.sin(sp.yaw);
    t.setCamOverride(
      sp.x - fx * 20 - rx * 18, sp.y + 8.2, sp.z - fz * 20 - rz * 18,
      sp.x + fx * 2 + rx * 0.5, sp.y + 2.2, sp.z + fz * 2 + rz * 0.5,
    );
    document.getElementById('tutorialBanner')?.style.setProperty('display', 'none');
    document.getElementById('toast')?.style.setProperty('opacity', '0');
  })()`);
  await sleep(1200);
  await keyDown("KeyE", "e", 69);
  await sleep(1350);
  await shot("p7-gas-station.jpg");
  await keyUp("KeyE", "e", 69);
  await sleep(250);
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
  await sleep(350);

  // 6) Town shophouses street (Yuli 台9線: 騎樓 arcades, tin roofs, shop signs, scooters, crosswalk, traffic light, sugar smokestack, 50 km/h)
  await ev(`(() => {
    const t = window.__tts;
    const e = t.world.graph.getEdge('e_ta9_yuli_chishang');
    t.setTimeOfDay(14.5);
    t.setAutopilot(false);
    // Park inside town_yuli (edgeS=100, r=180) behind the camera so HUD shows 50 km/h town drop & Rift Valley elevation
    t.teleportToEdge('e_ta9_yuli_chishang', 235 / e.length, 1);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
  })()`);
  await sleep(1800);
  await ev(`(() => {
    const t = window.__tts;
    const w = t.world;
    const e = w.graph.getEdge('e_ta9_yuli_chishang');
    // Hide pooled AI traffic for a crisp unobstructed streetscape view of 騎樓 arcades, signs, scooters, crosswalk & signal
    for (const m of w.scene.meshes) {
      if (/^(aiBody_|aiTrim_|aiBrakeLightMaster|aiTurnSignalMaster|contactShadow_trafficBlobs)/.test(m.name)) {
        m.metadata = { ...(m.metadata ?? {}), p7WasEnabled: m.isEnabled() };
        m.setEnabled(false);
      }
    }
    const a = w.graph.sampleEdgeAtS(e, 126);
    const b = w.graph.sampleEdgeAtS(e, 18);
    t.setCamOverride(a.x - a.rx * 1.4, a.y + 4.25, a.z - a.rz * 1.4, b.x - b.rx * 0.6, b.y + 2.65, b.z - b.rz * 0.6);
  })()`);
  await sleep(900);
  await shot("p7-town-shophouses.jpg");
  await ev(`(() => {
    const t = window.__tts;
    for (const m of t.world.scene.meshes) {
      if (m.metadata && typeof m.metadata.p7WasEnabled === 'boolean') {
        m.setEnabled(m.metadata.p7WasEnabled);
        delete m.metadata.p7WasEnabled;
      }
    }
    t.clearCamOverride();
    t.snapCamera();
  })()`);
  await sleep(300);

  // 7) Night market at ~20:30 with eye-level lanterns, vendor menus, glow pools & patrons
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(20.5);
    // Park the truck just past the market on 台11線 so the camera looks cleanly down the side street.
    const len = t.world.graph.getEdge('e_ta11_hualien_yanliao').length;
    t.teleportToEdge('e_ta11_hualien_yanliao', 258 / len, 1);
    t.debugSetSim({ speedKmh: 0, fatigue: 20, handbrake: true });
  })()`);
  await sleep(1400);
  await ev(`(() => {
    const t = window.__tts;
    const w = t.world;
    const p = w.poiSystem.nightMarkets.find(n => n.id === 'nm_hualien');
    const pad = p.pad;
    // Eye-level inside the entrance arch looking down the lantern-lit market corridor
    t.setCamOverride(
      pad.cx - pad.outX * 17 + pad.tanX * 0.45, p.y + 2.55, pad.cz - pad.outZ * 17 + pad.tanZ * 0.45,
      pad.cx + pad.outX * 11, p.y + 1.65, pad.cz + pad.outZ * 11,
    );
    document.getElementById('toast')?.style.setProperty('opacity', '0');
    document.getElementById('tutorialBanner')?.style.setProperty('display', 'none');
  })()`);
  await sleep(1000);
  await shot("p7-night-market.jpg");
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
  await sleep(400);

  // 8) Speed camera: crisp 警52 yellow-diamond warning sign + gantry ahead + clean grass-free asphalt
  await ev(`(() => {
    const t = window.__tts;
    const e = t.world.graph.getEdge('e_ta11_yanliao_fengbin');
    t.setTimeOfDay(10);
    // Keep the truck well behind the camera so the 警52 sign and gantry are unobstructed.
    t.teleportToEdge('e_ta11_yanliao_fengbin', 540 / e.length, 1);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0 });
  })()`);
  await sleep(1300);
  await ev(`(() => {
    const t = window.__tts;
    const w = t.world;
    const e = w.graph.getEdge('e_ta11_yanliao_fengbin');
    const cam = w.speedCameras.find(c => c.id === 'hwy-0');
    const a = w.graph.sampleEdgeAtS(e, 628);
    // Temporarily hide pooled AI traffic so the asphalt surface & gantry ahead stay cleanly unobstructed.
    for (const m of w.scene.meshes) {
      if (/^(aiBody_|aiTrim_|aiBrakeLightMaster|aiTurnSignalMaster|contactShadow_trafficBlobs)/.test(m.name)) {
        m.metadata = { ...(m.metadata ?? {}), p7WasEnabled: m.isEnabled() };
        m.setEnabled(false);
      }
    }
    // Natural telephoto FOV (0.52 rad) frames BOTH the crisp 警52 diamond clearly LEFT of the HUD
    // AND the overhead speed-camera gantry + yellow 測速 plate ahead down clean grass-free asphalt.
    t.setCamOverride(
      a.x + a.rx * 4.4, a.y + 3.0, a.z + a.rz * 4.4,
      cam.x + a.rx * 9.5, cam.y + 2.8, cam.z + a.rz * 9.5,
      0.52,
    );
    document.getElementById('toast')?.style.setProperty('opacity', '0');
    document.getElementById('tutorialBanner')?.style.setProperty('display', 'none');
  })()`);
  await sleep(900);
  await shot("p7-speed-camera.jpg");
  await ev(`(() => {
    const t = window.__tts;
    for (const m of t.world.scene.meshes) {
      if (m.metadata && typeof m.metadata.p7WasEnabled === 'boolean') {
        m.setEnabled(m.metadata.p7WasEnabled);
        delete m.metadata.p7WasEnabled;
      }
    }
    t.clearCamOverride();
    t.snapCamera();
  })()`);
  await sleep(300);

  // 9) Police stop: rebuilt sedan + Taiwanese citation slip + red/blue strobe
  await ev(`window.__tts.setTimeOfDay(10); window.__tts.teleportToPoi('checkpoint', 'cp-fengbin');`);
  await sleep(650);
  {
    const t0 = Date.now();
    while (Date.now() - t0 < 12000) {
      await ev(`window.__tts.debugSetSim({ speedKmh: 115, handbrake: false })`);
      if (await ev(`window.__tts.state().phase7.citation.open`)) break;
      await sleep(250);
    }
    await ev(`window.__tts.debugSetSim({ speedKmh: 0, handbrake: true })`);
    await sleep(250);
    await ev(`(() => {
      const t = window.__tts;
      const g = t.world.graph;
      const e = g.getEdge('e_ta11_fengbin_shitiping');
      const smp = g.sampleEdgeAtS(e, 300);
      const carX = smp.x + smp.rx * 8.4, carZ = smp.z + smp.rz * 8.4;
      // 3/4 front-left view from the carriageway; aim just right of the sedan so it frames on the left
      // beside the Taiwanese citation slip on the right edge.
      t.setCamOverride(
        carX + smp.tx * 5.4 - smp.rx * 6.2, smp.y + 2.55, carZ + smp.tz * 5.4 - smp.rz * 6.2,
        carX - smp.rx * 3.0 - smp.tx * 0.9, smp.y + 0.95, carZ - smp.rz * 3.0 - smp.tz * 0.9,
      );
      document.getElementById('toast')?.style.setProperty('opacity', '0');
      document.getElementById('tutorialBanner')?.style.setProperty('display', 'none');
    })()`);
    await sleep(650);
    await shot("p7-police-stop.jpg");
    await ev(`window.__tts.acknowledgeCitation(); window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
    await sleep(500);
  }

  // 10) Save screen (Career → Saves with ETS2 stats rows, file upload/download UI)
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(10);
    document.getElementById('toast')?.style.setProperty('opacity', '0');
    document.getElementById('tutorialBanner')?.style.setProperty('display', 'none');
    t.toggleCareer(true);
  })()`);
  await sleep(550);
  await ev(`document.querySelector('[data-tab="saves"]')?.click()`);
  await sleep(600);
  await shot("p7-save-screen.jpg");
  await ev(`window.__tts.toggleCareer(false)`);
  await sleep(300);

  // 11) Cockpit verification showcase (LHD cockpit, live RTT mirrors, DynamicTexture cluster/GPS)
  await ev(`(() => {
    const t = window.__tts;
    t.teleportToEdge('e_ta11_hualien_yanliao', 0.46, 1);
    t.setTrailerVariant('reefer');
    t.setCamera('cab'); t.resetLook(); t.setHudMirrors('off');
    t.debugSetSim({ speedKmh: 55, fuel: 285, dmg: 0, cargoDmg: 0, handbrake: false });
    if (!t.state().truck.lightsOn) t.toggleLights();
    document.getElementById('toast')?.style.setProperty('opacity', '0');
    document.getElementById('tutorialBanner')?.style.setProperty('display', 'none');
  })()`);
  await sleep(1000);
  await shot("p7-cockpit.jpg");

  // 12) Depot archetype stills
  const depotShots = [
    { id: "hualien", file: "p7-depot-hualien.jpg", back: 38, side: -14, h: 16.0, tf: 0, to: 8 },
    { id: "chishang", file: "p7-depot-chishang.jpg", back: 38, side: -14, h: 15.0, tf: -4, to: 8 },
    { id: "guangfu", file: "p7-depot-guangfu.jpg", back: 29, side: -22, h: 17.5, tf: 3, to: 6 },
    { id: "chenggong", file: "p7-depot-chenggong.jpg", back: 38, side: -14, h: 16.0, tf: 0, to: 8 },
    { id: "fengbin", file: "p7-depot-fengbin.jpg", back: 38, side: -14, h: 15.0, tf: 2, to: 8 },
  ];
  for (const ds of depotShots) {
    await ev(`(() => {
      const t = window.__tts;
      t.setCamera('chase');
      t.clearCamOverride();
      t.setTimeOfDay(10);
      t.teleportToDepot(${JSON.stringify(ds.id)});
      t.debugSetSim({ speedKmh: 0, handbrake: true });
    })()`);
    await sleep(1200);
    await ev(`(() => {
      const t = window.__tts;
      // Dismiss any delivery-choice dialog so the depot archetype itself stays unobstructed.
      if (t.state().docking.choiceOpen) {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }));
      }
    })()`);
    await sleep(250);
    await ev(`(() => {
      const t = window.__tts;
      const d = t.world.depots.find(x => x.id === ${JSON.stringify(ds.id)});
      const fx = d.tangent.x, fz = d.tangent.z;
      const ox = d.outward.x, oz = d.outward.z;
      t.setCamOverride(
        d.zoneCenter.x - fx * ${ds.back} - ox * ${-ds.side}, d.elevation + ${ds.h}, d.zoneCenter.z - fz * ${ds.back} - oz * ${-ds.side},
        d.zoneCenter.x + fx * ${ds.tf} + ox * ${ds.to}, d.elevation + 2.6, d.zoneCenter.z + fz * ${ds.tf} + oz * ${ds.to},
      );
      document.getElementById('toast')?.style.setProperty('opacity', '0');
      document.getElementById('tutorialBanner')?.style.setProperty('display', 'none');
    })()`);
    await sleep(900);
    await shot(ds.file);
    await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);
    await sleep(250);
  }

  if (pageErrors.length) { console.log("pageErrors:", pageErrors.slice(0, 6)); failures++; }
  if (http404s.length) { console.log("http404s:", http404s.slice(0, 6)); failures++; }
} catch (e) { console.error("fatal", e); failures++; } finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGKILL"); } catch { /* ignore */ }
  try { preview.kill("SIGKILL"); } catch { /* ignore */ }
  try { spawnSync("pkill", ["-9", "-f", PROFILE_DIR]); } catch { /* ignore */ }
  try { spawnSync("pkill", ["-9", "-f", `vite.*${PORT}`]); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
console.log(failures === 0 ? "capture-phase7 OK" : `capture-phase7 failures=${failures}`);
process.exit(failures ? 1 : 0);
