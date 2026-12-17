// v6 evidence capture (real-GPU headless Chrome).
// Usage: npm run build && node scripts/capture-v6.mjs
// Ports 4185/9388 are used so a verification suite on 4173/9333 is not disturbed.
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
const PROFILE_DIR = `/tmp/tts-v6shots-${Date.now()}`;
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
  await S("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  const ev = async (expr) => {
    const r = await S("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 700) + "\nexpr: " + expr.slice(0, 120));
    return r.result?.value;
  };
  async function shot(name) {
    const r = await S("Page.captureScreenshot", { format: "jpeg", quality: 91 });
    writeFileSync(SHOTS + name, Buffer.from(r.data, "base64"));
    console.log("  screenshot:", name);
  }

  await S("Page.navigate", { url: `http://127.0.0.1:${PORT}/?quality=high&start=1` });
  const t0 = Date.now();
  while (Date.now() - t0 < 90000) {
    if (await ev("!!(window.__tts && window.__tts.state().started)").catch(() => false)) break;
    await sleep(500);
  }
  await sleep(6500); // async generated textures + shader compiles

  // deterministic documentation staging: NO traffic cars, beacons or zone discs
  await ev(`(() => {
    const t = window.__tts, s = t.scene;
    t.setAutopilot(false);
    t.setCamera('chase');
    document.getElementById('tts-ui').style.display = 'none';
    t.world.traffic.forEach((c) => c.node.setEnabled(false));
    try { if (t.world.beacons) t.world.beacons.forEach((b) => b.setEnabled(false)); } catch (e) {}
    for (const m of s.meshes) if (/^(zone_|serviceZone_|fuelZone)/.test(m.name)) m.setEnabled(false);
    return true;
  })()`);

  const camRel = async (fwd, right, y, tfwd, rightTgt, ty) => {
    await ev(`(() => {
      const t = window.__tts, tr = t.truck;
      const yaw = tr.yaw, fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
      t.setCamOverride(tr.x + fx * (${fwd}) + rx * (${right}), ${y}, tr.z + fz * (${fwd}) + rz * (${right}),
        tr.x + fx * (${tfwd}) + rx * (${rightTgt}), ${ty}, tr.z + fz * (${tfwd}) + rz * (${rightTgt}));
      return true;
    })()`);
    await sleep(650);
  };

  // ------------------------------------------------- v6-01 cab front (v4-01)
  // Same location family as v4-01: a road-sign back on the ocean side and an
  // inland town building visible over the cab, shot head-on at the v4 camera
  // offset. Prefer a taller building so the background reads like v4.
  const stage01 = await ev(`(() => {
    const t = window.__tts, w = t.world, s = t.scene, n = w.samples.length;
    const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
    const backs = s.meshes.filter((m) => m.name === 'signBack').map((m) => m.getAbsolutePosition());
    const blds = s.meshes.filter((m) => m.name === 'townBld').map((m) => { const e = m.getBoundingInfo().boundingBox.extendSize; return { x: m.position.x, z: m.position.z, h: e.y * 2 }; });
    let best = null, bestScore = 1e9;
    for (let i = 0; i < n; i += 1) {
      const p = w.sampleAtFloat(i);
      if (Math.abs(wrap(p.yaw)) > 0.55) continue;
      const out = p.perp.multiplyByFloats(-1, 0, -1);
      let sd = 1e9, sfwd = 0;
      for (const q of backs) {
        const dx = q.x - p.pos.x, dz = q.z - p.pos.z;
        const side = dx * out.x + dz * out.z;
        const fwd = dx * p.tangent.x + dz * p.tangent.z;
        if (side > 2 && fwd > -8) { const d = Math.hypot(dx, dz); if (d < sd) { sd = d; sfwd = fwd; } }
      }
      let bd = 1e9, bh = 0;
      for (const b of blds) {
        const dx = b.x - p.pos.x, dz = b.z - p.pos.z;
        const side = dx * p.perp.x + dz * p.perp.z;
        if (side > 3) { const d = Math.hypot(dx, dz); if (d < bd) { bd = d; bh = b.h; } }
      }
      if (sd > 24 || bd > 46 || bh < 7) continue;
      const score = Math.abs(sd - 9) * 0.8 + Math.abs(bd - 22) * 0.25 + Math.abs(bh - 14) * 0.12 + (bh < 10 ? 1.2 : 0);
      if (score < bestScore) { bestScore = score; best = { i, sd, bd, bh, sfwd, score, yaw: p.yaw, x: p.pos.x, z: p.pos.z }; }
    }
    if (!best) return { ok: false };
    const p = w.sampleAtFloat(best.i);
    t.truck.setPose(p.pos.x - p.perp.x * 3.6, p.pos.z - p.perp.z * 3.6, p.yaw);
    t.truck.speed = 0;
    return { ok: true, ...best };
  })()`);
  console.log("stage01", JSON.stringify(stage01));
  await camRel(9.6, 0, 2.72, 4.0, 0, 2.05);
  await shot("v6-01-cabfront.jpg");

  // ------------------------------------------------- v6-02 front 3/4 (v4-02)
  // The 五金 shop. Try the four lane/heading combinations with the v4 camera
  // offset and keep the one that actually frames the shop sign on the right
  // without hiding it behind the cab.
  const stage02 = await ev(`(() => {
    const t = window.__tts, w = t.world, s = t.scene;
    const m = s.meshes.find((x) => x.metadata && x.metadata.text === '五金');
    if (!m) return { ok: false };
    const q = m.getAbsolutePosition();
    const near = w.nearestIndex(q.x, q.z);
    const smp = w.sampleAtFloat(near.index);
    const V = s.getLightByName('sun').position.constructor;
    const cam = s.activeCamera;
    const W = 1280, H = 720;
    const proj = (x, y, z) => {
      const p = V.TransformCoordinates(new V(x, y, z), cam.getViewMatrix().multiply(cam.getProjectionMatrix()));
      return { x: (p.x * 0.5 + 0.5) * W, y: (0.5 - p.y * 0.5) * H };
    };
    let best = null, bestScore = -1e9;
    for (const flip of [0, 1]) for (const lane of [-3.6, 3.6]) for (const right of [-7.0, 7.0]) {
      const yaw = smp.yaw + (flip ? Math.PI : 0);
      const tx = smp.pos.x + smp.perp.x * lane, tz = smp.pos.z + smp.perp.z * lane;
      const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
      const cx = tx + fx * 9.5 + rx * right, cz = tz + fz * 9.5 + rz * right, cy = 3.4;
      cam.position.set(cx, cy, cz);
      cam.setTarget(new V(tx + fx * 0.3, 2.0, tz + fz * 0.3));
      const sp = proj(q.x, q.y + 0.6, q.z);
      const tp = proj(tx, 1.9, tz);
      const signIn = sp.x > W * 0.55 && sp.x < W * 0.99 && sp.y > H * 0.08 && sp.y < H * 0.8;
      const truckIn = tp.x > W * 0.15 && tp.x < W * 0.85 && tp.y > H * 0.2 && tp.y < H * 0.95;
      const sep = Math.hypot(sp.x - tp.x, sp.y - tp.y);
      const score = (signIn ? 100 : -50) + (truckIn ? 20 : -50) + Math.min(sep, 350) * 0.28
        - Math.abs(sp.x - W * 0.75) * 0.06 - Math.abs(sp.y - H * 0.3) * 0.05;
      if (score > bestScore) { bestScore = score; best = { flip, lane, right, yaw, tx, tz, cx, cz, cy, sp, tp, score }; }
    }
    if (!best) return { ok: false };
    t.truck.setPose(best.tx, best.tz, best.yaw);
    t.truck.speed = 0;
    t.setCamOverride(best.cx, best.cy, best.cz,
      best.tx + Math.sin(best.yaw) * 0.3, 2.0, best.tz + Math.cos(best.yaw) * 0.3);
    return { ok: true, sign: { x: q.x, y: q.y, z: q.z }, ...best };
  })()`);
  console.log("stage02", JSON.stringify(stage02));
  await sleep(800);
  await shot("v6-02-front34.jpg");

  // ------------------------------------------------- v6-03 side (v4-03)
  await ev(`(() => {
    const t = window.__tts, w = t.world, n = w.samples.length;
    const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
    let best = 0, bestScore = 1e9;
    for (let i = 80; i < n - 160; i++) {
      const p = w.sampleAtFloat(i);
      if (p.pos.x < 205) continue;
      const bend = Math.abs(wrap(w.sampleAtFloat(i + 100).yaw - p.yaw));
      const score = Math.abs(wrap(p.yaw)) * 1.5 + bend * 2 - p.pos.x * 0.01;
      if (score < bestScore) { bestScore = score; best = i; }
    }
    const p = w.sampleAtFloat(best);
    t.truck.setPose(p.pos.x - p.perp.x * 3.6, p.pos.z - p.perp.z * 3.6, p.yaw);
    t.truck.speed = 0;
    const re = /^(signPost|signBoard|signBack|welcomeSign|utilityPoles|utilityPoleArms|powerWires|streetlightPoles|streetlightArms|streetlightHeads|kmPost|kmFace|warnPost|warnBoard|warnBack)/;
    for (const m of t.scene.meshes) if (re.test(m.name)) m.setEnabled(false);
    return best;
  })()`);
  await camRel(0.5, -17, 2.9, 0.4, 0, 2.25);
  await shot("v6-03-side.jpg");
  await ev(`(() => {
    const re = /^(signPost|signBoard|signBack|welcomeSign|utilityPoles|utilityPoleArms|powerWires|streetlightPoles|streetlightArms|streetlightHeads|kmPost|kmFace|warnPost|warnBoard|warnBack)/;
    for (const m of window.__tts.scene.meshes) if (re.test(m.name)) m.setEnabled(true);
    return true;
  })()`);

  // ------------------------------------------------- v6-04 rear 3/4 (v4-04)
  await ev(`(() => {
    const t = window.__tts, w = t.world, d = w.depots.find((x) => x.id === 'fengbin');
    const s = w.sampleAtFloat(d.sampleIndex);
    t.truck.setPose(s.pos.x - s.perp.x * 3.6, s.pos.z - s.perp.z * 3.6, s.yaw);
    t.truck.speed = 0;
    return true;
  })()`);
  await camRel(-19, -7.5, 4.4, -6, 0, 2.3);
  await shot("v6-04-rear34.jpg");

  // ------------------------------------------------- v6-05 coastal road
  // Harbour-free stretch; camera out over the water looking back at the beach,
  // road and truck so the wet-sand band + foam read in the foreground.
  const coast = await ev(`(() => {
    const t = window.__tts, w = t.world, n = w.samples.length;
    let best = Math.floor(0.155 * n), bx = -1e9;
    for (let i = 40; i < n - 120; i++) {
      const f = i / n;
      if (Math.abs(f - 0.10) < 0.035 || Math.abs(f - 0.20) < 0.035) continue;
      const p = w.sampleAtFloat(i);
      if (p.pos.x > bx) { bx = p.pos.x; best = i; }
    }
    const p = w.sampleAtFloat(best);
    t.truck.setPose(p.pos.x - p.perp.x * 3.6, p.pos.z - p.perp.z * 3.6, p.yaw);
    t.truck.speed = 0;
    const out = p.perp.multiplyByFloats(-1, 0, -1);
    t.setCamOverride(p.pos.x + out.x * 44, 4.2, p.pos.z + out.z * 44 - p.tangent.z * 22,
      p.pos.x - out.x * 10, 1.4, p.pos.z - out.z * 10 + p.tangent.z * 28);
    return { index: best, x: p.pos.x, z: p.pos.z, outZ: out.z };
  })()`);
  console.log("coast", JSON.stringify(coast));
  await sleep(800);
  await shot("v6-05-coastal-road.jpg");

  // ------------------------------------------------- v6-06 depot
  // South-west looking north-east over the yard: container, palm, bin and
  // building shadows all rake toward the apron; the driveway stays open.
  await ev(`(() => {
    const t = window.__tts, w = t.world, d = w.depots.find((x) => x.id === 'fengbin');
    const o = d.outward, tg = d.tangent;
    t.truck.setPose(d.zoneCenter.x + o.x * 2, d.zoneCenter.z + o.z * 2, d.yaw + 0.5);
    t.truck.speed = 0;
    t.setCamOverride(d.roadPoint.x - o.x * 9 - tg.x * 24, 11.0, d.roadPoint.z - o.z * 9 - tg.z * 24,
      d.roadPoint.x + o.x * 24, 2.2, d.roadPoint.z + o.z * 24);
    return true;
  })()`);
  await sleep(900);
  await shot("v6-06-depot.jpg");

  // ------------------------------------------------- v6-07 village facade
  await ev(`(() => {
    const t = window.__tts, w = t.world, s = t.scene;
    const m = s.meshes.find((x) => x.metadata && x.metadata.text === '五金');
    if (!m) return false;
    const q = m.getAbsolutePosition();
    const near = w.nearestIndex(q.x, q.z);
    const smp = w.sampleAtFloat(near.index);
    t.truck.setPose(smp.pos.x - smp.tangent.x * 32 - smp.perp.x * 3.6, smp.pos.z - smp.tangent.z * 32 - smp.perp.z * 3.6, smp.yaw);
    t.truck.speed = 0;
    // camera on the sign's own outward normal (the face plane normal is the
    // local -Z of the sign after its yaw), offset along the facade for a 3/4
    const nx = -Math.sin(m.rotation.y), nz = -Math.cos(m.rotation.y);
    const ax = nz, az = -nx;
    t.setCamOverride(q.x + nx * 22 + ax * 4, 5.2, q.z + nz * 22 + az * 4, q.x, 4.9, q.z);
    return true;
  })()`);
  await sleep(900);
  await shot("v6-07-village.jpg");

  // ------------------------------------------------- v6-08 low sun / shadows
  // Camera south of the truck on the road, sun low in the east behind-right:
  // the truck's shadow rakes left across the asphalt while the roadside props
  // and trees throw long shadows toward the foreground.
  await ev(`(() => {
    const t = window.__tts, w = t.world, n = w.samples.length;
    const p = w.sampleAtFloat(Math.floor(0.322 * n));
    t.truck.setPose(p.pos.x + p.tangent.x * 6 - p.perp.x * 3.6, p.pos.z + p.tangent.z * 6 - p.perp.z * 3.6, p.yaw);
    t.truck.speed = 0;
    // inland shoulder, looking north-east across the props and the road. The
    // low sun is ahead-right, so every pole/tree/shelter/truck shadow rakes
    // toward the camera over the grass and asphalt.
    t.setCamOverride(p.pos.x + p.perp.x * 19 - p.tangent.x * 2, 3.8, p.pos.z + p.perp.z * 19 - p.tangent.z * 2,
      p.pos.x + p.tangent.x * 12 - p.perp.x * 2, 1.7, p.pos.z + p.tangent.z * 12 - p.perp.z * 2);
    return true;
  })()`);
  await sleep(900);
  await shot("v6-08-low-sun.jpg");

  // ------------------------------------------------- v6-09 harbour quay
  await ev(`(() => {
    const t = window.__tts, w = t.world, n = w.samples.length;
    const p = w.sampleAtFloat(Math.floor(0.10 * n));
    const out = p.perp.multiplyByFloats(-1, 0, -1);
    const qx = p.pos.x + out.x * 52, qz = p.pos.z + out.z * 52;
    t.setCamOverride(qx + out.x * 21 - p.tangent.x * 5, 3.2, qz + out.z * 21 - p.tangent.z * 5,
      qx + out.x * 3, 1.1, qz + out.z * 3);
    return true;
  })()`);
  await sleep(900);
  await shot("v6-09-harbour.jpg");

  // ------------------------------------------------- v6-10 street props
  await ev(`(() => {
    const t = window.__tts, w = t.world, s = t.scene, n = w.samples.length;
    const p = w.sampleAtFloat(Math.floor(0.322 * n));
    const bet = s.getTransformNodeByName('betelStand');
    const sh = s.getTransformNodeByName('busShelter0');
    const a = bet ? bet.position : p.pos, b = sh ? sh.position : p.pos;
    const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
    // park the truck well clear so it does not fill the prop frame
    t.truck.setPose(p.pos.x - p.tangent.x * 80 - p.perp.x * 3.6, p.pos.z - p.tangent.z * 80 - p.perp.z * 3.6, p.yaw);
    t.truck.speed = 0;
    t.setCamOverride(mx - p.perp.x * 23 - p.tangent.x * 3, 3.4, mz - p.perp.z * 23 - p.tangent.z * 3,
      mx, 1.5, mz);
    return { bet: { x: a.x, z: a.z }, shelter: { x: b.x, z: b.z } };
  })()`);
  await sleep(900);
  await shot("v6-10-street-props.jpg");

  // close street-prop evidence: bus-shelter sign, betel-nut stand sign and
  // the two lit vending-machine faces readable in one frame
  const propsClose = await ev(`(() => {
    const t = window.__tts, w = t.world, s = t.scene, n = w.samples.length;
    const p = w.sampleAtFloat(Math.floor(0.322 * n));
    const bet = s.getTransformNodeByName('betelStand');
    const v0 = s.getTransformNodeByName('vending0');
    const v1 = s.getTransformNodeByName('vending1');
    const pts = [bet, v0, v1].filter(Boolean).map((x) => x.position);
    if (!pts.length) return false;
    let mx = 0, mz = 0;
    for (const q of pts) { mx += q.x; mz += q.z; }
    mx /= pts.length; mz /= pts.length;
    t.truck.setPose(p.pos.x - p.tangent.x * 90 - p.perp.x * 3.6, p.pos.z - p.tangent.z * 90 - p.perp.z * 3.6, p.yaw);
    t.truck.speed = 0;
    t.setCamOverride(mx - p.perp.x * 10 - p.tangent.x * 1.5, 2.3, mz - p.perp.z * 10 - p.tangent.z * 1.5,
      mx, 1.55, mz);
    return { mx, mz, bet: !!bet, v0: !!v0, v1: !!v1 };
  })()`);
  console.log("propsClose", JSON.stringify(propsClose));
  await sleep(900);
  await shot("v6-14-street-props-close.jpg");

  // ------------------------------------------------- v6-11 temple props
  await ev(`(() => {
    const t = window.__tts, s = t.scene;
    const temple = s.getTransformNodeByName('temple');
    if (!temple) return false;
    const yaw = temple.rotation.y, fx = Math.sin(yaw), fz = Math.cos(yaw);
    const p = temple.position;
    t.truck.speed = 0;
    t.setCamOverride(p.x + fx * 22 + Math.cos(yaw) * 5, 5.2, p.z + fz * 22 - Math.sin(yaw) * 5,
      p.x + Math.cos(yaw) * 1.0, 2.6, p.z - Math.sin(yaw) * 1.0);
    return true;
  })()`);
  await sleep(900);
  await shot("v6-11-temple.jpg");

  // ------------------------------------------------- v6-12 brake glow
  await ev(`(() => {
    const t = window.__tts, w = t.world, n = w.samples.length;
    const p = w.sampleAtFloat(Math.floor(0.55 * n));
    t.truck.setPose(p.pos.x - p.perp.x * 3.6, p.pos.z - p.perp.z * 3.6, p.yaw);
    t.truck.speed = 0;
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw), rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
    t.setCamOverride(p.pos.x - fx * 24 - rx * 2, 3.6, p.pos.z - fz * 24 - rz * 2, p.pos.x - fx * 18, 1.8, p.pos.z - fz * 18);
    return true;
  })()`);
  await ev(`window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS', key: 's', bubbles: true }))`);
  await sleep(260);
  await sleep(260);
  await shot("v6-12-brake.jpg");
  await ev(`window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyS', key: 's', bubbles: true }))`);
  await sleep(150);

  // ------------------------------------------------- v6-13 SSAO on/off
  // East-most container: its seaward face is sunlit, so the occlusion at the
  // deck contact and the corner is measurable rather than dark-on-dark.
  const ssaoPose = await ev(`(() => {
    const t = window.__tts, w = t.world, s = t.scene, d = w.depots.find((x) => x.id === 'fengbin');
    const conts = s.meshes.filter((m) => m.name === 'container').map((m) => m.getBoundingInfo().boundingBox.centerWorld);
    if (!conts.length) return false;
    conts.sort((a, b) => b.x - a.x || b.z - a.z);
    const c = conts[0], o = d.outward, tg = d.tangent;
    t.setCamOverride(c.x + o.x * 9 + tg.x * 3.5, 2.1, c.z + o.z * 9 + tg.z * 3.5,
      c.x - tg.x * 1.2, 0.9, c.z - tg.z * 1.2);
    return { c: { x: c.x, z: c.z } };
  })()`);
  console.log("ssaoPose", JSON.stringify(ssaoPose));
  await sleep(900);
  await shot("v6-13-ssao-on.jpg");
  await ev("window.__tts.setSSAO(false)");
  await sleep(800);
  await shot("v6-13-ssao-off.jpg");
  await ev("window.__tts.setSSAO(true)");

  const fin = await ev("(() => { const s = window.__tts.state(); return { quality: s.quality, meshes: s.meshes, active: s.activeMeshes, materials: s.materials, drawCalls: s.drawCalls, fps: s.fps }; })()");
  console.log("final state:", JSON.stringify(fin));
  console.log("page errors:", errors.length ? JSON.stringify(errors.slice(0, 8), null, 2) : "none");
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGKILL"); } catch { /* ignore */ }
  try { preview.kill("SIGKILL"); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
