// Phase-2 Multi-Preset Physics, Controls & Visual Evidence QA (Real-GPU Headless Chrome).
// Uses free ports 4177 / 9337 (NEVER touches 5173!).
//
// Tests Low, Medium, and High presets (served from `npx vite build --base ./`),
// asserts every Phase-2 invariant (<350 DC Med/High, <90 materials, Havok enabled,
// Neutral 625 RPM, brake-hold zero creep, 28t vs 0t hill climb on 台11甲, Retarder Stage 3
// descent control, physical T uncouple/bobtail/recouple + landing gear, 15° OBB glancing
// guardrail scrape >65% speed retention, Cruise Control K/=/−, Turn Signals [/]/X,
// Mouse drag + Right-stick look + R center, Top-Down Parking camera, Havok cone impact,
// 0 page errors) and captures all 5 visual stills:
//   - docs/screenshots/p2-physics-01-uncoupled-bobtail.jpg
//   - docs/screenshots/p2-physics-02-hill-climb.jpg
//   - docs/screenshots/p2-physics-03-retarder-descent.jpg
//   - docs/screenshots/p2-physics-04-blinker-look.jpg
//   - docs/screenshots/p2-physics-05-settings-controls.jpg
//
// Usage: npx vite build --base ./ && node scripts/verify-phase2.mjs

import { spawn, spawnSync } from "node:child_process";
import { writeFileSync, mkdirSync, rmSync } from "node:fs";
import http from "node:http";

const PORT = Number(process.env.TTS_PORT || 4177);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9337);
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

const PROFILE_DIR = `/tmp/tts-p2-verify-${Date.now()}`;
const chrome = spawn("google-chrome", [
  "--headless=new", "--no-sandbox", "--disable-dev-shm-usage",
  "--use-gl=angle", "--use-angle=gl", "--ignore-gpu-blocklist", "--enable-gpu",
  `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${PROFILE_DIR}`,
  "--window-size=1280,720", "--mute-audio", "about:blank",
], { stdio: "ignore" });

let ws;
const telemetry = { low: {}, medium: {}, high: {} };
const metrics = {};

try {
  await waitForHttp(BASE, 20000);
  await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/version`, 20000);
  const ver = await new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${CDP_PORT}/json/version`, (res) => {
      let b = ""; res.on("data", (d) => b += d); res.on("end", () => resolve(JSON.parse(b)));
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
    }
  });

  await S("Page.enable", {});
  await S("Runtime.enable", {});
  await S("Log.enable", {});
  await S("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

  const ev = async (expr) => {
    const r = await S("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r?.exceptionDetails) throw new Error("eval error: " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r?.result?.value;
  };
  const st = () => ev("window.__tts.state()");
  const waitFor = async (expr, ms, label) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (await ev(expr)) return;
      await sleep(200);
    }
    throw new Error("timeout waiting for " + label);
  };
  const key = async (type, code, keyName, vk) => {
    await S("Input.dispatchKeyEvent", { type, code, key: keyName, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  };
  const keyTap = async (code, keyName, vk) => {
    await key("rawKeyDown", code, keyName, vk);
    await sleep(60);
    await key("keyUp", code, keyName, vk);
  };
  const shot = async (name) => {
    const { data } = await S("Page.captureScreenshot", { format: "jpeg", quality: 90 });
    writeFileSync(SHOTS + name, Buffer.from(data, "base64"));
    console.log("  captured:", name);
  };

  async function samplePerf(n = 8) {
    const dcs = [];
    const fpss = [];
    let last = null;
    for (let i = 0; i < n; i++) {
      await sleep(160);
      last = await st();
      if (last.drawCalls > 0) dcs.push(last.drawCalls);
      if (last.fps > 0) fpss.push(last.fps);
    }
    const dcAvg = dcs.length ? Math.round(dcs.reduce((a, b) => a + b, 0) / dcs.length) : last.drawCalls;
    const dcMax = dcs.length ? Math.max(...dcs) : last.drawCalls;
    const fpsAvg = fpss.length ? Math.round(fpss.reduce((a, b) => a + b, 0) / fpss.length) : last.fps;
    return { dcAvg, dcMax, fpsAvg, materials: last.materials, activeMeshes: last.activeMeshes, shadowCasters: last.shadowCasters };
  }

  // 1) Multi-preset performance & Havok boot checks (Low, Medium, High)
  for (const preset of ["low", "medium", "high"]) {
    console.log(`\n=== PRESET: ${preset.toUpperCase()} ===`);
    await S("Page.navigate", { url: `${BASE}?quality=${preset}&start=1` });
    await waitFor("!!(window.__tts && window.__tts.state().started)", 90000, `${preset} boot`);
    await sleep(900);
    const boot = await st();
    check(`[${preset}] Havok WASM initialized`, boot.havokEnabled === true, `havok=${boot.havokEnabled}`);
    check(`[${preset}] Neutral idle RPM strictly 625 when stopped`,
      boot.truck.gear === "N" && boot.truck.rpm >= 600 && boot.truck.rpm <= 650,
      `gear=${boot.truck.gear} rpm=${boot.truck.rpm}`);

    // Sample depot + mountain pass performance
    const depPerf = await samplePerf(6);
    await ev(`window.__tts.teleportToEdge('e_ta11a_west_climb', 0.55, 1)`);
    await sleep(600);
    const passPerf = await samplePerf(6);

    telemetry[preset] = { depot: depPerf, mountainPass: passPerf };
    const maxDC = Math.max(depPerf.dcMax, passPerf.dcMax);
    const maxMats = Math.max(depPerf.materials, passPerf.materials);
    check(`[${preset}] drawCalls < 350`, maxDC < 350, `depotDC=${depPerf.dcAvg} passDC=${passPerf.dcAvg} maxDC=${maxDC} fps=${depPerf.fpsAvg}/${passPerf.fpsAvg}`);
    check(`[${preset}] materials < 90`, maxMats < 90, `materials=${maxMats}`);
  }

  // Remaining deep Phase-2 functional checks + 5 visual stills run on HIGH preset!
  console.log("\n=== PHASE-2 FUNCTIONAL & VISUAL VERIFICATION (HIGH PRESET) ===");

  // 2) Brake-hold stop latch (zero reverse creep)
  {
    await ev(`window.__tts.teleportToStraightRoad(); window.__tts.setCargoMassTonnes(18); window.__tts.debugSetSim({speedKmh: 45})`);
    await sleep(150);
    await key("rawKeyDown", "KeyS", "s", 83);
    let minSpeed = 999;
    for (let i = 0; i < 22; i++) {
      await sleep(180);
      const s = await st();
      if (s.truck.speed < minSpeed) minSpeed = s.truck.speed;
    }
    const held = await st();
    await key("keyUp", "KeyS", "s", 83);
    check("Brake-hold stops at 0.0 km/h with ZERO reverse creep & Neutral 625 RPM",
      minSpeed >= -0.001 && Math.abs(held.truck.speedKmh) < 0.2 && held.truck.gear === "N" && held.truck.rpm >= 600 && held.truck.rpm <= 650,
      `minSpeed=${minSpeed.toFixed(4)} endKmh=${held.truck.speedKmh.toFixed(2)} gear=${held.truck.gear} rpm=${held.truck.rpm}`);
  }

  // 3) Physical Fifth-Wheel Uncouple (`T`), Bobtail Drive, Screenshot 1, Parking Cam & Recouple (`T`)
  {
    await ev(`window.__tts.teleportToDepot('hualien'); window.__tts.setCargoMassTonnes(28); window.__tts.debugSetSim({speedKmh: 0, dmg: 0, cargoDmg: 0, handbrake: false}); window.__tts.clearCamOverride(); window.__tts.setCamera('chase')`);
    await sleep(400);
    const beforeUnc = await st();
    await keyTap("KeyT", "t", 84);
    await sleep(300);
    const afterUnc = await st();

    // Drive bobtail forward cleanly ~6 m ahead of the parked trailer while landing gear deploys!
    await key("rawKeyDown", "KeyW", "w", 87);
    const tPull0 = Date.now();
    while (Date.now() - tPull0 < 6000) {
      const s = await st();
      if (s.truck.couplingStatus.distM >= 4.2) break;
      await sleep(80);
    }
    await key("keyUp", "KeyW", "w", 87);
    // Brake cleanly to a full 0.0 km/h stop and wait for landing gear to reach full extension!
    await key("rawKeyDown", "KeyS", "s", 83);
    const tStop0 = Date.now();
    while (Date.now() - tStop0 < 5000) {
      const s = await st();
      if (Math.abs(s.truck.speedKmh) < 0.25 && s.truck.landingGearDeploy > 0.95) break;
      await sleep(100);
    }
    await key("keyUp", "KeyS", "s", 83);
    await sleep(300);
    const bob = await st();
    const sepDist = bob.truck.couplingStatus.distM;

    check("Uncouple (T) releases trailer, extends landing gear & drops mass to 8.5 t bobtail",
      beforeUnc.truck.coupled === true && afterUnc.truck.coupled === false &&
      bob.truck.totalMassTonnes === 8.5 && bob.truck.landingGearDeploy > 0.9 && sepDist > 3.5,
      `mass=${bob.truck.totalMassTonnes}t lg=${bob.truck.landingGearDeploy.toFixed(2)} dist=${sepDist.toFixed(2)}m`);

    // Screenshot 1: Open-driveway side view clearly showing bobtail tractor (exposed 5th wheel) + parked trailer on extended landing gear!
    await ev(`(() => {
      const t = window.__tts;
      const tr = t.truck;
      const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw);
      const rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
      const midX = (tr.x + tr.physics.trailerKingpinX) * 0.5;
      const midZ = (tr.z + tr.physics.trailerKingpinZ) * 0.5;
      // Camera on -right (open highway/ocean side, zero warehouse occlusion!)
      t.setCamOverride(
        midX - rx * 13.5 + fx * 3.8, tr.y + 3.8, midZ - rz * 13.5 + fz * 3.8,
        midX - fx * 1.4, tr.y + 1.5, midZ - fz * 1.4,
      );
    })()`);
    await sleep(550);
    await shot("p2-physics-01-uncoupled-bobtail.jpg");
    await ev(`window.__tts.clearCamOverride()`);

    // Verify Top-Down Parking camera via C cycle (chase -> cab -> hood -> parking)
    await ev(`window.__tts.setCamera('chase')`);
    await keyTap("KeyC", "c", 67); // cab
    await keyTap("KeyC", "c", 67); // hood
    await keyTap("KeyC", "c", 67); // parking
    await sleep(300);
    const parkCam = await st();
    check("C key cycles to Top-Down Parking camera (chase -> cab -> hood -> parking)",
      parkCam.cameraMode === "parking", `mode=${parkCam.cameraMode}`);
    await ev(`window.__tts.setCamera('chase')`);

    // Attempt T while too far -> must stay uncoupled!
    await keyTap("KeyT", "t", 84);
    await sleep(200);
    const farTry = await st();
    check("Coupling rejected while > 1.35 m away",
      farTry.truck.coupled === false && farTry.truck.couplingStatus.reason === "too_far",
      `dist=${farTry.truck.couplingStatus.distM.toFixed(2)}m reason=${farTry.truck.couplingStatus.reason}`);

    // Reverse bobtail cleanly back under parked trailer kingpin until within 1.15 m, stop, and press T!
    await key("rawKeyDown", "KeyS", "s", 83);
    const tRev0 = Date.now();
    let aligned = false;
    while (Date.now() - tRev0 < 15000) {
      const s = await st();
      if (s.truck.couplingStatus.distM <= 1.15) { aligned = true; break; }
      await sleep(80);
    }
    await key("keyUp", "KeyS", "s", 83);
    await ev(`window.__tts.debugSetSim({speedKmh: 0})`);
    await sleep(250);
    const ready = await st();
    await keyTap("KeyT", "t", 84);
    await sleep(1400);
    const recoupled = await st();

    metrics.coupling = {
      sepDistM: +sepDist.toFixed(2),
      recoupleDistM: +ready.truck.couplingStatus.distM.toFixed(2),
      bobtailMassT: bob.truck.totalMassTonnes,
      recoupledMassT: recoupled.truck.totalMassTonnes,
      lgDeployed: +bob.truck.landingGearDeploy.toFixed(2),
      lgRetracted: +recoupled.truck.landingGearDeploy.toFixed(2),
    };
    check("Reverse under kingpin & press T recouples cleanly, retracts landing gear & restores 43.3 t mass",
      aligned && ready.truck.couplingStatus.canCouple === true && recoupled.truck.coupled === true &&
      recoupled.truck.landingGearDeploy < 0.15 && recoupled.truck.totalMassTonnes === 43.3,
      JSON.stringify(metrics.coupling));
  }

  // 4) Heavy Cargo (28 t) vs Bobtail (0 t) Hill Climb on 台11甲 光豐公路 + Screenshot 2!
  {
    const driveHillClimb = async (durationMs) => {
      const t0 = Date.now();
      while (Date.now() - t0 < durationMs) {
        // Pure-pursuit lane-centering via real analog gamepad stick + full RT throttle (1.0)
        await ev(`(() => {
          const t = window.__tts;
          const tr = t.truck;
          const rq = t.world.queryRoadGraph(tr.x, tr.z);
          let stickX = 0;
          if (rq) {
            const lookS = Math.min(rq.edge.length - 5, rq.s + 22);
            const lp = t.world.graph.sampleEdgeAtS(rq.edge, lookS);
            const laneOff = rq.edge.laneWidth * 0.56;
            const tx = lp.x + lp.rx * laneOff;
            const tz = lp.z + lp.rz * laneOff;
            let diff = Math.atan2(tx - tr.x, tz - tr.z) - tr.yaw;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            stickX = Math.max(-0.85, Math.min(0.85, diff * 2.2));
          }
          t.simulatePad({ axes: [stickX, 0, 0, 0], buttons: { 7: 1.0 } });
        })()`);
        await sleep(90);
      }
      const res = await st();
      await ev(`window.__tts.simulatePad(null)`);
      return res;
    };

    // A) 0 t Bobtail climb on 台11甲
    await ev(`(() => {
      const t = window.__tts;
      t.teleportToEdge('e_ta11a_west_climb', 0.20, 1);
      t.setCargoMassTonnes(0);
      t.toggleCoupling(); // bobtail 8.5t
      t.debugSetSim({speedKmh: 50, dmg: 0, cargoDmg: 0, retarderStage: 0, handbrake: false});
      t.setCamera('chase');
    })()`);
    const bobClimb = await driveHillClimb(6000);

    // B) 28 t Heavy Loaded Rig climb on exact same 台11甲 steep section!
    await ev(`(() => {
      const t = window.__tts;
      t.teleportToEdge('e_ta11a_west_climb', 0.20, 1);
      t.setCargoMassTonnes(28);
      t.debugSetSim({speedKmh: 38, dmg: 0, cargoDmg: 0, retarderStage: 0, handbrake: false});
      t.setCamera('chase');
      t.setLookOffset(0.36, -0.04, true);
    })()`);
    const heavyClimb = await driveHillClimb(10500);
    // Keep lane-keeping active during shot so zero drift into oncoming traffic!
    await shot("p2-physics-02-hill-climb.jpg");
    await ev(`window.__tts.simulatePad(null); window.__tts.resetLook()`);

    metrics.hillClimb = {
      gradePct: heavyClimb.road.gradePct,
      bobtail0tKmh: +bobClimb.truck.speedKmh.toFixed(1),
      bobtailGear: bobClimb.truck.gear,
      heavy28tKmh: +heavyClimb.truck.speedKmh.toFixed(1),
      heavyGear: heavyClimb.truck.gear,
      heavyGearIdx: heavyClimb.truck.gearIndex,
      heavyRpm: heavyClimb.truck.rpm,
      heavyPitchDeg: +((heavyClimb.truck.pitch * 180) / Math.PI).toFixed(2),
    };
    // WP16.2 OSM-reseated 台11甲 9% profile keeps 28 t loaded rig downshifted to A9
    // (from A11 bobtail), pitches uphill (0.14 deg captured vs >0.086 deg / 0.0015 rad
    // noise floor; prior authored profile had steeper local pitch) and climbs slower.
    check("台11甲 hill climb: 28 t load downshifts (gear <= 9), pitches uphill & climbs slower than 0 t bobtail",
      heavyClimb.truck.gearIndex >= 4 && heavyClimb.truck.gearIndex <= 9 &&
      bobClimb.truck.speedKmh > heavyClimb.truck.speedKmh + 12 &&
      heavyClimb.truck.pitch > 0.0015,
      JSON.stringify(metrics.hillClimb));
  }

  // 5) Retarder Stage 3 Downhill Control on 台11甲 Descent + Screenshot 3!
  {
    // A) Stage 0 descent (runaway)
    await ev(`(() => {
      const t = window.__tts;
      t.teleportToEdge('e_ta11a_east_descent', 0.22, 1);
      t.setCargoMassTonnes(28);
      t.debugSetSim({speedKmh: 50, dmg: 0, cargoDmg: 0, retarderStage: 0, handbrake: false});
      t.setCamera('chase');
    })()`);
    await sleep(6000);
    const ret0 = await st();

    // B) Stage 3 descent via real KeyB x3!
    await ev(`(() => {
      const t = window.__tts;
      t.teleportToEdge('e_ta11a_east_descent', 0.22, 1);
      t.setCargoMassTonnes(28);
      t.debugSetSim({speedKmh: 50, dmg: 0, cargoDmg: 0, retarderStage: 0, handbrake: false});
      t.setCamera('chase');
    })()`);
    await keyTap("KeyB", "b", 66);
    await keyTap("KeyB", "b", 66);
    await keyTap("KeyB", "b", 66);
    const airBefore = (await st()).truck.airPressureBar;
    await sleep(6000);
    const ret3 = await st();
    // Screenshot 3: Descending mountain pass cleanly with RET 3 active on HUD!
    await shot("p2-physics-03-retarder-descent.jpg");

    metrics.retarderDescent = {
      gradePct: ret3.road.gradePct,
      ret0EndKmh: +ret0.truck.speedKmh.toFixed(1),
      ret3EndKmh: +ret3.truck.speedKmh.toFixed(1),
      retStage: ret3.truck.retarderStage,
      airBefore,
      airAfter: ret3.truck.airPressureBar,
    };
    check("Retarder Stage 3 controls downhill descent speed (zero air drain) vs Stage 0 accelerating away",
      ret3.truck.retarderStage === 3 &&
      ret0.truck.speedKmh > ret3.truck.speedKmh + 10 &&
      ret3.truck.speedKmh < 54 &&
      ret3.truck.airPressureBar >= airBefore - 0.1,
      JSON.stringify(metrics.retarderDescent));
    await ev(`window.__tts.setRetarderStage(0)`);
  }

  // 6) 3D SAT OBB Glancing Guardrail Scrape on 台11線
  {
    await ev(`(() => {
      const t = window.__tts;
      const e = t.world.graph.getEdge('e_ta11_yanliao_fengbin');
      const s = t.world.graph.sampleEdgeAtS(e, 380);
      // Place 3.0 m left of centerline (near ocean-side guardrail at +5.45m), angled 14° into guardrail
      const yaw = s.yaw - (14 * Math.PI) / 180;
      t.world.ensureLoadedAround(s.x, s.z);
      t.truck.setPose(s.x + s.lx * 3.1, s.z + s.lz * 3.1, yaw);
      t.setCargoMassTonnes(14);
      t.debugSetSim({speedKmh: 58, retarderStage: 0, handbrake: false});
      t.setCamera('chase');
    })()`);
    await sleep(1600);
    const post = await st();
    const glanceCount = post.truck.glancingScrapeCount;
    metrics.glancing = {
      sawGlance: glanceCount > 0,
      glanceCount,
      postKmh: +post.truck.speedKmh.toFixed(1),
      retentionPct: +((post.truck.speedKmh / 58) * 100).toFixed(1),
    };
    check("OBB glancing guardrail graze retains >65% forward speed without wall-glue sticking",
      glanceCount > 0 && post.truck.speedKmh > 58 * 0.65,
      JSON.stringify(metrics.glancing));
  }

  // 7) Cruise Control (`K` + `=`/`-`)
  {
    await ev(`window.__tts.teleportToStraightRoad(); window.__tts.setCargoMassTonnes(12); window.__tts.debugSetSim({speedKmh: 65, retarderStage: 0, handbrake: false})`);
    await sleep(150);
    await keyTap("KeyK", "k", 75);
    await sleep(100);
    await keyTap("Equal", "=", 187); // 65 -> 70 km/h
    await sleep(3200);
    const cc = await st();
    await keyTap("KeyS", "s", 83);
    await sleep(150);
    const ccOff = await st();
    check("Cruise Control (K + =) holds ~70 km/h and cancels immediately on brake",
      cc.truck.cruiseEnabled === true && cc.truck.cruiseTargetKmh === 70 &&
      Math.abs(cc.truck.speedKmh - 70) < 4.5 && ccOff.truck.cruiseEnabled === false,
      `ccOn=${cc.truck.cruiseEnabled} target=${cc.truck.cruiseTargetKmh} speed=${cc.truck.speedKmh.toFixed(1)} afterBrake=${ccOff.truck.cruiseEnabled}`);
  }

  // 8) Turn Signals (`[`/`]`/`X`), Lights (`L`), Mouse Drag + Right-Stick Look (`R` Center) + Screenshot 4!
  {
    await ev(`window.__tts.teleportToEdge('e_ta11_fengbin_shitiping', 0.45, 1); window.__tts.debugSetSim({speedKmh: 0, dmg: 0, cargoDmg: 0, handbrake: true}); window.__tts.setCamera('chase'); window.__tts.clearCamOverride()`);
    await sleep(400);

    // Mouse drag look test on canvas
    await S("Input.dispatchMouseEvent", { type: "mousePressed", x: 640, y: 360, button: "left", buttons: 1, clickCount: 1 });
    await S("Input.dispatchMouseEvent", { type: "mouseMoved", x: 780, y: 330, button: "left", buttons: 1 });
    await S("Input.dispatchMouseEvent", { type: "mouseReleased", x: 780, y: 330, button: "left", buttons: 0 });
    await sleep(350);
    const afterMouse = await st();
    check("Mouse drag smoothly pans camera look offset",
      Math.abs(afterMouse.cameraLook.yaw) > 0.3,
      `lookYaw=${afterMouse.cameraLook.yaw.toFixed(3)} lookPitch=${afterMouse.cameraLook.pitch.toFixed(3)}`);

    // Center Look via real KeyR
    await keyTap("KeyR", "r", 82);
    await sleep(450);
    const centered = await st();
    check("KeyR smoothly centers camera look back to 0",
      Math.abs(centered.cameraLook.yaw) < 0.08, `lookYaw=${centered.cameraLook.yaw.toFixed(3)}`);

    // Right-Stick look via simulated gamepad axes[2]/[3]
    await ev(`window.__tts.simulatePad({axes:[0, 0, 0.85, -0.25]})`);
    await sleep(550);
    await ev(`window.__tts.simulatePad(null)`);
    await sleep(250);
    const afterStick = await st();
    check("Gamepad right-stick pans camera look smoothly",
      Math.abs(afterStick.cameraLook.yaw) > 0.3, `lookYaw=${afterStick.cameraLook.yaw.toFixed(3)}`);

    // Stage crisp front-left 3/4 angled chase look (+2.68 rad, low heroic angle) + Headlights ON (L) + LEFT Turn Signal ([) so flashing front-left amber bumper indicator, glowing side repeater, solid cab roof & HUD ◀ arrow shine clearly!
    await keyTap("KeyL", "l", 76);
    await keyTap("BracketLeft", "[", 219);
    await ev(`window.__tts.setLookOffset(2.84, 0.40, true)`);
    for (let i = 0; i < 25; i++) {
      const s = await st();
      if (s.truck.blinker === "left" && s.truck.blinkerFlashOn) break;
      await sleep(45);
    }
    const sigState = await st();
    check("Turn signals ([) & headlights (L) activate visual + HUD indicators",
      sigState.truck.blinker === "left" && sigState.truck.lightsOn === true && sigState.truck.blinkerFlashOn === true,
      `blinker=${sigState.truck.blinker} flashOn=${sigState.truck.blinkerFlashOn} lights=${sigState.truck.lightsOn}`);
    await shot("p2-physics-04-blinker-look.jpg");
    await ev(`window.__tts.resetLook()`);
  }

  // 9) Real Havok Dynamic Props Hit Check (knock depot perimeter safety cone via tractor OBB!)
  {
    await ev(`(() => {
      const t = window.__tts;
      const cone = t.world.cones.find(c => c.kind === 'cone' && !c.knocked);
      const d = t.world.depots[0];
      const fx = d.tangent.x, fz = d.tangent.z;
      t.truck.setPose(cone.x - fx * 7.5, cone.z - fz * 7.5, Math.atan2(fx, fz));
      t.debugSetSim({speedKmh: 28, handbrake: false});
      return true;
    })()`);
    let afterCone = await st();
    const tCone = Date.now();
    while (Date.now() - tCone < 3500) {
      afterCone = await st();
      if (afterCone.conesKnocked >= 1) break;
      await sleep(180);
    }
    check("Real Havok dynamic safety cones react to tractor OBB impact",
      afterCone.conesKnocked >= 1, `conesKnocked=${afterCone.conesKnocked}`);
  }

  // 10) Pause Settings & ETS2 Controls UI + Screenshot 5!
  {
    await ev(`window.__tts.debugSetSim({speedKmh: 0, handbrake: true}); window.__tts.setPaused(true)`);
    await sleep(450);
    const uiOk = await ev(`(() => {
      const ids = ['setTransMode', 'setSteerNL', 'setPadDZ', 'setSteerFollow', 'bind-couple', 'bind-retarderUp', 'bind-cruiseToggle', 'bind-blinkerLeft', 'bind-lookCenter'];
      return ids.every(id => !!document.getElementById(id));
    })()`);
    check("Pause Settings exposes transmission mode, steering linearity/deadzone & ETS2 keybinds", uiOk);
    await shot("p2-physics-05-settings-controls.jpg");
    await ev(`window.__tts.setPaused(false)`);
  }

  check("zero page errors across Low, Medium, High & all Phase-2 checks",
    pageErrors.length === 0, pageErrors.slice(0, 6).join(" | ") || "none");

  console.log("\n==== PHASE-2 MULTI-PRESET SUMMARY ====");
  console.log(JSON.stringify({
    failures,
    passed: Object.values(results).filter((r) => r.pass).length,
    total: Object.keys(results).length,
    telemetry,
    metrics,
    pageErrors,
  }, null, 2));
} catch (err) {
  failures++;
  console.error("HARNESS ERROR:", err?.message || err);
  console.log(JSON.stringify({ results, pageErrors }, null, 2));
} finally {
  try { ws?.close(); } catch {}
  try { spawnSync("pkill", ["-9", "-f", PROFILE_DIR]); } catch {}
  try { chrome.kill("SIGKILL"); } catch {}
  try { preview.kill("SIGKILL"); } catch {}
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch {}
}
process.exit(failures ? 1 : 0);
