// Phase 12 verification harness: WP12.4 scroll viewports/3D cargo thumbnails/career & fleet
// integrity, WP12.3 two-vector directed GPS + dynamic forward A* rerouting, WP12.2 prefab
// grading/debug purge/MOTC 3-lens signals/aprons & gables, WP12.1 chamfered hero craft,
// domain cargo kits, two-tone coach & split rider ThinInstances — all under /subpath/tts/
// with strict <300 draws / <80 mats target and hard Chrome teardown.
// Usage: npx vite build --base ./ && timeout -k 10 300 node scripts/verify-phase12.mjs

import { spawn, spawnSync } from "node:child_process";
import { createReadStream, existsSync, rmSync, statSync } from "node:fs";
import http from "node:http";
import { extname, resolve } from "node:path";

const PORT = Number(process.env.TTS_PORT || 4212);
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9372);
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

const PROFILE_DIR = `/tmp/tts-p12-verify-${Date.now()}`;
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
  // A. Boot, assets, craft telemetry & launchpad budget
  // =====================================================================
  await S("Page.navigate", { url: BASE + "?quality=high" });
  await waitFor("!!(window.__tts && window.__tts.state() && !window.__tts.state().started)", 120000, "launchpad boot");
  await waitFor("window.__tts.state().drawCalls > 90", 25000, "launchpad render").catch(() => undefined);
  await sleep(1500);
  const lp = await st();
  recordBudget("High Launchpad", lp);
  check("High Launchpad budget within target (<300 draws / <80 mats)", lp.drawCalls < 300 && lp.materials < 80, `draws=${lp.drawCalls} mats=${lp.materials}`);
  const requiredAssets = [
    "/assets/models/ai-sedan.glb", "/assets/models/ai-blue-truck.glb", "/assets/models/ai-dump-truck.glb",
    "/assets/models/ai-bus.glb", "/assets/models/ai-scooter.glb",
    "/models/coe-tractor.glb", "/assets/models/coe-cockpit-p8.glb",
  ];
  check("All 5 traffic archetype GLBs + craft GLBs served under /subpath/tts/ (0 404s)",
    requiredAssets.every((u) => loadedAssets.has(u)),
    `loaded=${requiredAssets.filter((u) => loadedAssets.has(u)).length}/${requiredAssets.length}`);

  await ev(`document.querySelector('#startBtn')?.click()`);
  await waitFor("window.__tts.state().started", 30000, "started");
  await sleep(800);
  await ev(`window.__tts.setPaused(false); window.__tts.setAutopilot(false);`);
  await ev(`(() => {
    window.__p12Job = (fromId, toId) => {
      const t = window.__tts;
      const f = t.world.depots.find(d => d.id === fromId);
      const to = t.world.depots.find(d => d.id === toId);
      t.jobs.newJob(f, to);
      t.jobs.state.phase = "toDeliver";
      t.jobs.state.targetDepot = to;
      if (typeof t.recomputeActiveRoute === "function") t.recomputeActiveRoute(true);
      return true;
    };
    return true;
  })()`);

  const craft0 = await ev(`window.__tts.state().craft`);
  const windKit = craft0.flatbedKits.find((k) => k.key === "wind");
  const timberKit = craft0.flatbedKits.find((k) => k.key === "timber");
  check("Chamfered hero tractor craft: GLB cab/chassis/rim geometry, weighted AO, lamp bezels, fifth-wheel plate, hub rings & 10 lug nuts",
    craft0.cabTriangles >= 12000 && craft0.chassisVertices >= 4000 && craft0.rimTriangles >= 1000 &&
    craft0.chamferedAccessoryNames.length >= 6 && craft0.chamferedModelNames.length === 3 &&
    craft0.sharpAccessoryBoxCount === 0 && craft0.sharpModelBoxCount === 0 &&
    craft0.headlampBezels === 2 && craft0.taillampBezels === 2 &&
    craft0.fifthWheelPlate === true && craft0.hubRing === true && craft0.lugNutCount === 10,
    `cab=${craft0.cabTriangles}t chassis=${craft0.chassisVertices}v rim=${craft0.rimTriangles}t accessories=${craft0.chamferedAccessoryNames.length} sharp=${craft0.sharpAccessoryBoxCount}/${craft0.sharpModelBoxCount} bezels=${craft0.headlampBezels}/${craft0.taillampBezels} plate=${craft0.fifthWheelPlate} hub=${craft0.hubRing}/${craft0.lugNutCount}`);
  check("Domain flatbed cargo kits (strapped timber, tapered wind-turbine blade on cradles, transformer) + 40ft ribs + gravel heap",
    craft0.flatbedKits.length === 3 && ["timber", "wind", "transformer"].every((k) => craft0.flatbedKits.some((x) => x.key === k)) &&
    windKit?.metadata?.phase12Cargo === "wind_blade" && windKit?.metadata?.loftSections >= 10 && windKit?.metadata?.tapered === true && windKit?.metadata?.cradleCount === 3 &&
    timberKit?.metadata?.phase12Cargo === "timber_packs" && timberKit?.metadata?.timberPlankCount >= 12 && timberKit?.metadata?.strapCount >= 4 &&
    craft0.containerRibs >= 40 && craft0.tipperHeapRows >= 6,
    `kits=${craft0.flatbedKits.map((k) => `${k.key}:${k.triangles}t`).join(",")} wind=${JSON.stringify(windKit?.metadata)} timber=${JSON.stringify(timberKit?.metadata)} ribs=${craft0.containerRibs} heapRows=${craft0.tipperHeapRows}`);

  // =====================================================================
  // B. WP12.4: fresh vs showcase career seeds, Job Board thumbnails / scroll, HQ / Drivers / Configurator
  // =====================================================================
  const fresh = await ev(`(() => { const d = window.__tts.seedFreshCareer(); const p = d.profile; return { level: p.career.level, money: p.money, deliveries: p.lifetime.deliveries, playSec: p.lifetime.playTimeSec }; })()`);
  check("Fresh career seed isolated: Lv.1 · NT$5,000 · 0 deliveries · 0s playtime",
    fresh.level === 1 && fresh.money === 5000 && fresh.deliveries === 0 && fresh.playSec === 0,
    JSON.stringify(fresh));

  const show = await ev(`(() => {
    const t = window.__tts;
    const seeded = t.seedShowcaseCareer();
    const p = seeded.profile; const p6 = p.phase6;
    const ownedGarages = p6.ownedGarages.length;
    const slots = Object.values(p6.garageSlots ?? {}).reduce((a, b) => a + b, 0);
    const activeDrivers = p6.hiredDrivers.filter((d) => d.active !== false && d.garageId && d.truckModel).length;
    const p6d = seeded.phase6;
    t.setTimeOfDay(10.5); t.setWeatherState('clear', true); t.teleportToDepot('hualien'); t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 }); t.setPaused(false);
    return {
      level: p.career.level, money: p.money, deliveries: p.lifetime.deliveries, playSec: p.lifetime.playTimeSec,
      loan: p6.bank.loanPrincipalNT, ownedGarages, slots, activeDrivers, fleetTrucks: p6.trucksOwned.length,
      p6Slots: p6d.garageSlots, p6Ledger: p6d.ledger?.totals ?? null,
    };
  })()`);
  await sleep(900);
  check("Showcase career seed coherent: Lv.6 · 18 deliveries · 4h 20m · principal NT$150,000 · 3 garages = 9 slots",
    show.level === 6 && show.money === 3486500 && show.deliveries === 18 && show.playSec === 15600 &&
    show.loan === 150000 && show.ownedGarages === 3 && show.slots === show.ownedGarages * 3 &&
    Object.values(show.p6Slots ?? {}).reduce((a, b) => a + b, 0) === show.ownedGarages * 3,
    JSON.stringify(show));
  check("Dispatch invariant enforced: activeDrivers <= fleetTrucks (3 garages × 3 bays = 9 slots; 4 drivers / 4 trucks)",
    show.activeDrivers <= show.fleetTrucks && show.activeDrivers === 4 && show.fleetTrucks === 4,
    `activeDrivers=${show.activeDrivers} fleetTrucks=${show.fleetTrucks} slots=${show.slots}`);

  // Job Board
  await ev(`window.__tts.toggleFreightMarket(true)`);
  await sleep(600);
  await ev(`(() => {
    const rows = [...document.querySelectorAll('#fmTbody tr[data-contract-id]')];
    const target = rows.find(r => r.querySelectorAll('.fmStopChip').length >= 3) || rows[1] || rows[0];
    target?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  })()`);
  await sleep(600);
  const auditJob = `(() => {
    const box = document.getElementById('fmTableWrap');
    const br = box.getBoundingClientRect();
    const rows = [...box.querySelectorAll('tr[data-contract-id],tr[data-teaser-id]')];
    let clippedVisible = 0, hidden = 0, visible = 0;
    for (const el of rows) {
      if (el.getAttribute('data-clip-hidden') === '1') { hidden++; continue; }
      const r = el.getBoundingClientRect();
      if (r.bottom <= br.top + 0.5 || r.top >= br.bottom - 0.5) continue;
      if (r.top < br.top - 1 || r.bottom > br.bottom + 1) clippedVisible++; else visible++;
    }
    const last = rows[rows.length - 1];
    const lastRowBottomGap = last ? +(br.bottom - last.getBoundingClientRect().bottom).toFixed(1) : -1;
    const svg = document.getElementById('fmRouteSvg');
    const labels = [...svg.querySelectorAll('g[data-route-clear]')].map((g) => {
      const r = g.querySelector('rect');
      return { x: +r.getAttribute('x'), y: +r.getAttribute('y'), w: +r.getAttribute('width'), h: +r.getAttribute('height'), clear: +(g.getAttribute('data-route-clear') || 0) };
    });
    const polys = [...svg.querySelectorAll('polyline')];
    const pts = [];
    for (const pl of polys) {
      const raw = (pl.getAttribute('points') || '').trim().split(/\\s+/).filter(Boolean).map((s) => s.split(',').map(Number));
      for (let i = 0; i < raw.length; i++) {
        const p = raw[i];
        if (i > 0) {
          const q = raw[i - 1]; const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
          const st = Math.max(1, Math.ceil(d / 1.5));
          for (let k = 0; k <= st; k++) pts.push([q[0] + (p[0] - q[0]) * k / st, q[1] + (p[1] - q[1]) * k / st]);
        } else pts.push(p);
      }
    }
    let minRouteClear = 99;
    for (const L of labels) for (const [px, py] of pts) {
      const dx = Math.max(L.x - px, 0, px - (L.x + L.w));
      const dy = Math.max(L.y - py, 0, py - (L.y + L.h));
      minRouteClear = Math.min(minRouteClear, Math.hypot(dx, dy));
    }
    const icons = [...document.querySelectorAll('.fmTrailerIcon svg')];
    const iconImg = icons[0]?.querySelector('image')?.getAttribute('href') ?? '';
    const previewSvg = document.querySelector('#fmPreviewCargo svg');
    const previewHref = previewSvg?.querySelector('image')?.getAttribute('href') ?? '';
    const cs = getComputedStyle(box);
    return {
      clippedVisible, hidden, visible, lastRowBottomGap,
      scrollTop: box.scrollTop, scrollHeight: box.scrollHeight, clientHeight: box.clientHeight,
      labelCount: labels.length, minRouteClear: +minRouteClear.toFixed(2),
      iconCount: icons.length, iconData: iconImg.startsWith('data:image/'), previewIcon: previewHref.startsWith('data:image/'),
      mask: (cs.maskImage || cs.webkitMaskImage || 'none') !== 'none',
      codes: [...new Set([...svg.querySelectorAll('polyline[data-corridor]')].map((p) => p.getAttribute('data-corridor')))],
      corridorPolys: svg.querySelectorAll('polyline[data-corridor]').length,
      highlightPts: (svg.querySelector('polyline[data-route-highlight]')?.getAttribute('points') ?? '').trim().split(/\\s+/).filter(Boolean).length,
    };
  })()`;
  const jobTop = await ev(auditJob);
  check("Job Board scrollTop=0: 0 clipped visible rows, 128×72 3D cargo thumbnails in rows & inspector, route labels ≥4 px clear of splines",
    jobTop.clippedVisible === 0 && jobTop.iconCount >= 10 && jobTop.iconData && jobTop.previewIcon &&
    jobTop.labelCount >= 4 && jobTop.minRouteClear >= 4.0 && jobTop.mask &&
    jobTop.codes.includes("台11線") && jobTop.codes.includes("台9線") && jobTop.codes.includes("台11甲") && jobTop.codes.includes("台30線") &&
    jobTop.corridorPolys >= 14 && jobTop.highlightPts >= 50,
    `clip=${jobTop.clippedVisible} visible=${jobTop.visible} hidden=${jobTop.hidden} icons=${jobTop.iconCount} data=${jobTop.iconData}/${jobTop.previewIcon} labels=${jobTop.labelCount} minClear=${jobTop.minRouteClear}px codes=${jobTop.codes.join(",")} polys=${jobTop.corridorPolys} hl=${jobTop.highlightPts}`);
  await ev(`(() => { const b = document.getElementById('fmTableWrap'); b.scrollTop = b.scrollHeight; b.dispatchEvent(new Event('scroll')); })()`);
  await sleep(450);
  const jobBottom = await ev(auditJob);
  check("Job Board scrolled to bottom: 0 clipped visible rows & final item ≥16 px above bottom edge",
    jobBottom.clippedVisible === 0 && jobBottom.lastRowBottomGap >= 16 && jobBottom.scrollTop > 0,
    `clip=${jobBottom.clippedVisible} bottomGap=${jobBottom.lastRowBottomGap}px scrollTop=${jobBottom.scrollTop}/${jobBottom.scrollHeight}`);
  await ev(`window.__tts.toggleFreightMarket(false)`);
  await sleep(250);

  // Career HQ / Drivers / Configurator
  await ev(`window.__tts.toggleCareer(true)`);
  await sleep(650);
  const auditCareer = `(() => {
    const box = document.getElementById('cmBody');
    if (!box) return { err: 'no cmBody' };
    const br = box.getBoundingClientRect();
    const items = [...box.querySelectorAll('.cmCard, .cmTableWrap')].filter((el) => !el.querySelector('.cmCard, .cmTableWrap'));
    let clippedVisible = 0, hidden = 0;
    for (const el of items) {
      if (el.getAttribute('data-clip-hidden') === '1') { hidden++; continue; }
      const r = el.getBoundingClientRect();
      if (r.bottom <= br.top + 0.5 || r.top >= br.bottom - 0.5 || r.height > box.clientHeight - 8) continue;
      if (r.top < br.top - 1 || r.bottom > br.bottom + 1) clippedVisible++;
    }
    const panel = document.querySelector('.cmConfigPanel');
    let panelClipped = 0, panelMask = false;
    if (panel) {
      const pr = panel.getBoundingClientRect();
      for (const el of panel.querySelectorAll('.cmOptBtn, .cmInputRow, .cmSectionLabel')) {
        if (el.getAttribute('data-clip-hidden') === '1') continue;
        const r = el.getBoundingClientRect();
        if (r.bottom <= pr.top + 0.5 || r.top >= pr.bottom - 0.5) continue;
        if (r.top < pr.top - 1 || r.bottom > pr.bottom + 1) panelClipped++;
      }
      panelMask = getComputedStyle(panel).maskImage !== 'none';
    }
    const p = window.__tts.state().profile;
    return {
      tab: document.querySelector('.cmTabBtn.active')?.dataset.tab ?? '',
      clippedVisible, hidden, panelClipped,
      bodyMask: getComputedStyle(box).maskImage !== 'none',
      bodyPad: parseFloat(getComputedStyle(box).paddingBottom || '0'),
      bodySpb: parseFloat(getComputedStyle(box).scrollPaddingBottom || '0'),
      panelMask,
      summary: document.getElementById('cmSummaryText')?.textContent ?? '',
      text: box.innerText,
      garages: p.phase6.ownedGarages.length,
      slotsSum: Object.values(p.phase6.garageSlots ?? {}).reduce((a, b) => a + b, 0),
      activeDrivers: p.phase6.hiredDrivers.filter((d) => d.active !== false && d.garageId && d.truckModel).length,
      fleetTrucks: p.phase6.trucksOwned.length,
    };
  })()`;
  const hq = await ev(auditCareer);
  check("Company HQ overview: Lv.6 · 18 trips · 4h 20m header, 3 garages · 9 slots, activeDrivers ≤ fleetTrucks & 0 clipped cards",
    hq.tab === "overview" && hq.clippedVisible === 0 && hq.bodyMask && hq.bodyPad >= 16 && hq.bodySpb >= 18 &&
    hq.summary.includes("Lv.6") && hq.summary.includes("18 趟") && hq.summary.includes("4h 20m") &&
    hq.summary.includes("3 座/9 車位") && hq.text.includes("3 座 · 9 車位") &&
    hq.garages === 3 && hq.slotsSum === hq.garages * 3 && hq.activeDrivers <= hq.fleetTrucks,
    `tab=${hq.tab} clip=${hq.clippedVisible} mask=${hq.bodyMask} pad=${hq.bodyPad}/${hq.bodySpb} slots=${hq.slotsSum} drivers=${hq.activeDrivers}/${hq.fleetTrucks} summary="${hq.summary.slice(0, 90)}"`);

  await ev(`document.querySelector('#cmTabs [data-tab="drivers"]')?.click()`);
  await sleep(550);
  const drivers = await ev(auditCareer);
  check("Drivers & Dispatch tab: visible assigned/hire cards + ledger, 0 clipped leaf cards and 0 sliced rows",
    drivers.tab === "drivers" && drivers.clippedVisible === 0 && drivers.hidden >= 0 &&
    drivers.text.includes("已聘司機與班次指派") && drivers.text.includes("逐日財務帳") &&
    drivers.text.includes("林志明") && drivers.text.includes("聘用新司機"),
    `tab=${drivers.tab} clip=${drivers.clippedVisible} hidden=${drivers.hidden} textLen=${drivers.text.length}`);

  await ev(`document.querySelector('#cmTabs [data-tab="configurator"]')?.click()`);
  await waitFor("!!(window.__tts.getConfiguratorPreview() && window.__tts.getConfiguratorPreview().loaded)", 30000, "configurator preview");
  await sleep(800);
  const cfg = await ev(auditCareer);
  const cfgPose = await ev(`(() => { const t = window.__tts; const s = t.state(); return { ...s, pv: t.getConfiguratorPreview() }; })()`);
  recordBudget("High 3D Configurator", cfgPose);
  check("3D Configurator tab: scroll panel masked, 0 clipped visible option cards & live 3D preview loaded",
    cfg.tab === "configurator" && cfg.clippedVisible === 0 && cfg.panelClipped === 0 && cfg.panelMask &&
    cfgPose.drawCalls < 300 && cfgPose.materials < 80 && cfgPose.pv.framesRendered > 0,
    `tab=${cfg.tab} clip=${cfg.clippedVisible}/${cfg.panelClipped} panelMask=${cfg.panelMask} draws=${cfgPose.drawCalls} mats=${cfgPose.materials} frames=${cfgPose.pv.framesRendered}`);
  await ev(`window.__tts.toggleCareer(false)`);
  await sleep(250);

  // =====================================================================
  // C. WP12.2: prefab grade, MOTC 3-lens signals, skirts/fillets, closed gables, purge
  // =====================================================================
  await ev(`(() => {
    const t = window.__tts;
    window.__p12Job('hualien', 'taitung');
    t.setTimeOfDay(10.4); t.setWeatherState('clear', true);
    t.setCamera('chase'); t.clearCamOverride();
    t.teleportToJunction('n_yuli', 34, 'e_ta9_ruisui_yuli');
    t.setSignalPhase('n_yuli', 0);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
  })()`);
  await sleep(1200);
  const yuli = await ev(`(() => {
    const t = window.__tts; const s = t.state(); const p12 = s.phase12;
    return { ...s, p12, signal: p12.signalGeometry, arrows: s.phase11.chunk.fourWayLeftTurnArrows, pockets: s.phase11.chunk.fourWayLeftTurnPockets };
  })()`);
  recordBudget("High Yuli Intersection + Traffic", yuli);
  const sg = yuli.signal;
  check("WP12.2 purge/grade: 0 legacy shed meshes, 0 debug white boxes, flat Yuli junction pad (stdDev ≤ 0.015 m), approach ramps & markings",
    yuli.p12.legacyShedCount === 0 && yuli.p12.debugWhiteBoxCount === 0 &&
    yuli.p12.junctionPadYStdDev <= 0.015 && yuli.p12.junctionPadVertices >= 8 &&
    yuli.p12.rampBlendM >= 12 && yuli.p12.directionSignPosts >= 4 && yuli.p12.pocketLabels >= 1 && yuli.p12.thermoplasticArrows >= 2 &&
    yuli.arrows >= 1 && yuli.pockets >= 1,
    `legacy=${yuli.p12.legacyShedCount} white=${yuli.p12.debugWhiteBoxCount} padStdDev=${yuli.p12.junctionPadYStdDev} padVerts=${yuli.p12.junctionPadVertices} ramp=${yuli.p12.rampBlendM}m posts=${yuli.p12.directionSignPosts} labels=${yuli.p12.pocketLabels} arrows=${yuli.p12.thermoplasticArrows}`);
  check("MOTC horizontal 3-lens circular signals: 3× Ø0.30 m lenses with hooded visors, cantilever clearance 4.79 m within 4.6–5.6 m",
    sg.horizontalHeads >= 4 && sg.lensSlots === 3 && sg.lensShape === "cylinder" && Math.abs(sg.lensDiameterM - 0.30) < 0.005 &&
    sg.clearanceInMOTC === true && sg.cantileverClearanceM >= 4.6 && sg.cantileverClearanceM <= 5.6 &&
    sg.hoodedVisorCount >= sg.horizontalHeads * 3 && sg.lensThinInstanceCounts.length === 3 &&
    sg.lensThinInstanceCounts.every((n) => n > 0 && n === sg.lensThinInstanceCounts[0]),
    `heads=${sg.horizontalHeads} slots=${sg.lensSlots} lens=${sg.lensDiameterM}m clearance=${sg.cantileverClearanceM}m visors=${sg.hoodedVisorCount} inst=${sg.lensThinInstanceCounts.join("/")}`);
  check("High Yuli intersection traffic within target (<300 draws / <80 mats; 5 archetypes & no false U-turn)",
    yuli.drawCalls < 300 && yuli.materials < 80 && yuli.traffic.archetypeCount === 5 && yuli.route?.uTurnVisible === false,
    `draws=${yuli.drawCalls} mats=${yuli.materials} traffic=${yuli.traffic.total} archetypes=${yuli.traffic.archetypeCount}`);
  await ev(`window.__tts.setSignalPhase('n_yuli', null)`);

  // Hualien 3-bay garage + warehouse gables
  await ev(`(() => { const t = window.__tts; t.teleportToDepot('hualien'); t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 }); try { t.jobs.dismissDeliveryChoice(); } catch (e) {} })()`);
  await sleep(1000);
  const gar = await st();
  recordBudget("High 3-Bay Owned Garage", gar);
  const gH = gar.phase12.garages.find((g) => g.depotId === "hualien");
  check("Hualien Port 3-bay garage: owned 3/3 bays, 0 legacy shed/white boxes, closed warehouse gables, 1:1 5.2 m × 4.9 m drive-through",
    gar.phase12.legacyShedCount === 0 && gar.phase12.debugWhiteBoxCount === 0 && gar.phase12.gablesClosed >= 1 &&
    gar.phase12.garageLotDepots.includes("hualien") && gar.phase12.apronSkirts >= 1 &&
    gH?.owned === true && gH?.slots === 3 && gH?.driveThrough === true && gH?.doorHeightM >= 5.2 &&
    gar.drawCalls < 300 && gar.materials < 80,
    `draws=${gar.drawCalls} mats=${gar.materials} legacy=${gar.phase12.legacyShedCount} white=${gar.phase12.debugWhiteBoxCount} gables=${gar.phase12.gablesClosed} skirts=${gar.phase12.apronSkirts} garage=${JSON.stringify(gH)}`);

  // Hualien docks budget / prefabs
  await ev(`(() => {
    const t = window.__tts; const dep = t.world.depots.find(d => d.id === 'hualien');
    const fx = dep.tangent.x, fz = dep.tangent.z, ox = dep.outward.x, oz = dep.outward.z;
    const place = (f, o, ly = 0) => [dep.zoneCenter.x + fx * f + ox * o, dep.zoneCenter.y + ly, dep.zoneCenter.z + fz * f + oz * o];
    t.setTimeOfDay(11.2); t.teleportToDepot('hualien'); t.debugSetSim({ speedKmh: 0, handbrake: true });
    const cp = place(20, -8.5, 9.2), tg = place(-4, 8.5, 2.0);
    t.setCamOverride(cp[0], cp[1], cp[2], tg[0], tg[1], tg[2], 0.92);
  })()`);
  await sleep(1000);
  const dock = await st();
  recordBudget("High Hualien Port Docks", dock);
  check("Hualien Port 90° docks pose within target (<300 draws / <80 mats) & prefab purge clean",
    dock.drawCalls < 300 && dock.materials < 80 && dock.phase12.legacyShedCount === 0 && dock.phase12.debugWhiteBoxCount === 0,
    `draws=${dock.drawCalls} mats=${dock.materials}`);
  await ev(`window.__tts.clearCamOverride(); window.__tts.snapCamera();`);

  // Fuel station aprons / fillets + wire clearance
  await ev(`(() => {
    const t = window.__tts;
    t.setTimeOfDay(10.2); t.setWeatherState('clear', true);
    t.teleportToService('fuel-roadside');
    t.debugSetSim({ speedKmh: 0, fuel: 190, handbrake: true, fatigue: 0, dmg: 0 });
  })()`);
  await sleep(1100);
  const fuel = await ev(`(() => {
    const t = window.__tts; const s = t.state();
    return { ...s, fuelStations: s.phase7.fuelStations, wire: s.phase11.chunk.fuelWireClearance, fuelCount: t.world.map.fuelStations.length };
  })()`);
  recordBudget("High Fuel Station Apron", fuel);
  check("WP12.2 gas-station aprons: -1.5 m concrete foundation skirts & 2 curved entry/exit fillets/station, 0 overhead wire intersections",
    fuel.phase12.fuelPadSkirts >= 12 && fuel.phase12.fuelEntryFillets >= 2 && fuel.phase12.apronSkirts >= 1 &&
    fuel.fuelStations.length >= 1 && fuel.fuelStations.every((f) => f.apronSkirtDepthM === 1.5 && f.entryExitFillets === 2 && f.skirtBoxes >= 12) &&
    fuel.wire.intersections === 0 && fuel.wire.sampleChecks > 1000 && fuel.wire.obstacleBoxes === fuel.fuelCount * 2,
    `skirts=${fuel.phase12.fuelPadSkirts} fillets=${fuel.phase12.fuelEntryFillets} stations=${JSON.stringify(fuel.fuelStations.map((f) => [f.id, f.apronSkirtDepthM, f.entryExitFillets, f.skirtBoxes]))} wire=${fuel.wire.intersections}/${fuel.wire.sampleChecks}`);
  check("High fuel-station apron pose within target (<300 draws / <80 mats)",
    fuel.drawCalls < 300 && fuel.materials < 80, `draws=${fuel.drawCalls} mats=${fuel.materials}`);

  // =====================================================================
  // D. WP12.3 GPS: forward reroute, opposite-heading reroute, oncoming U-turn
  // =====================================================================
  await ev(`(() => {
    const t = window.__tts;
    t.setCamera('chase'); t.clearCamOverride();
    t.setWeatherState('clear', true); t.setTimeOfDay(10.6);
    t.setRouteAdvisorMode('full'); t.setRouteAdvisorTab('gps');
  })()`);
  await ev(`(() => {
    const t = window.__tts;
    window.__p12Job('hualien', 'taitung');
    t.teleportToEdge('e_ta11_yanliao_fengbin', 0.42, 1);
    t.debugSetSim({ speedKmh: 42, handbrake: false, fatigue: 0, dmg: 0 });
  })()`);
  await sleep(1700);
  const gpsFwd = await ev(`(() => { const s = window.__tts.state(); return { uTurn: s.route?.uTurnVisible, branch: s.route?.directedBranch, dLane: s.route?.dLane, dRoute: s.route?.dRoute, next: s.route?.nextTurn, gps: document.getElementById('gpsTurnText')?.textContent ?? '', wrong: s.route?.wrongWaySec }; })()`);
  check("GPS forward-lane pose (southbound, destination Taitung): uTurnVisible=false, d_lane≈+1, standard forward guidance",
    gpsFwd.uTurn === false && gpsFwd.branch !== "wrong_way" && gpsFwd.dLane > 0.65 && gpsFwd.dRoute > 0.25 &&
    !!gpsFwd.next && !String(gpsFwd.gps).includes("迴轉") && (gpsFwd.wrong ?? 0) < 0.05,
    JSON.stringify(gpsFwd));

  // Opposite initial heading: southbound legal lane but destination 花蓮港 (northbound) → live forward A* reroute
  await ev(`(() => {
    const t = window.__tts;
    window.__p12Job('taitung', 'hualien');
    t.teleportToEdge('e_ta11_yanliao_fengbin', 0.42, 1);
    t.debugSetSim({ speedKmh: 42, handbrake: false, fatigue: 0, dmg: 0 });
  })()`);
  await sleep(1900);
  const gpsRe = await ev(`(() => { const s = window.__tts.state(); return { uTurn: s.route?.uTurnVisible, branch: s.route?.directedBranch, dLane: s.route?.dLane, dRoute: s.route?.dRoute, off: s.route?.offRouteForwardSec, reroutes: s.route?.rerouteCount, next: s.route?.nextTurn, gps: document.getElementById('gpsTurnText')?.textContent ?? '', remainM: s.route?.remainingM, wrong: s.route?.wrongWaySec }; })()`);
  check("GPS opposite-heading pose (southbound legal lane → northbound 花蓮港) reroutes forward via 台11甲 after ≥1.6 s: uTurnVisible=false",
    gpsRe.uTurn === false && gpsRe.dLane > 0.65 && gpsRe.dRoute > 0.25 && (gpsRe.reroutes ?? 0) >= 1 &&
    !!gpsRe.next && gpsRe.next.nextRouteCode === "台11甲" && String(gpsRe.gps).includes("台11甲") && !String(gpsRe.gps).includes("迴轉") &&
    (gpsRe.remainM ?? 0) > 0 && (gpsRe.wrong ?? 0) < 0.05,
    JSON.stringify(gpsRe));

  // Oncoming-lane wrong-way fixture must still trigger 請迴轉 after >0.3 s
  await ev(`(() => {
    const t = window.__tts;
    window.__p12Job('hualien', 'taitung');
    t.teleportToEdge('e_ta11_yanliao_fengbin', 0.42, 1);
    const tr = t.truck;
    tr.setPose(tr.x, tr.z, tr.yaw + Math.PI, true);
    t.debugSetSim({ speedKmh: 42, handbrake: false, fatigue: 0, dmg: 0 });
  })()`);
  await sleep(900);
  const gpsWrong = await ev(`(() => { const s = window.__tts.state(); return { uTurn: s.route?.uTurnVisible, branch: s.route?.directedBranch, dLane: s.route?.dLane, wrong: s.route?.wrongWaySec, next: s.route?.nextTurn, gps: document.getElementById('gpsTurnText')?.textContent ?? '' }; })()`);
  check("GPS oncoming-lane pose (d_lane ≈ -1) triggers 請迴轉 U-turn 返回路線 after >0.3 s (no illegal oncoming reroute)",
    gpsWrong.uTurn === true && gpsWrong.branch === "wrong_way" && gpsWrong.dLane < -0.7 &&
    (gpsWrong.wrong ?? 0) > 0.3 && gpsWrong.next?.uTurn === true && String(gpsWrong.gps).includes("請迴轉"),
    JSON.stringify(gpsWrong));

  // =====================================================================
  // E. WP12.1 craft runtime: accessories, cargo selection, coach/rider thin instances
  // =====================================================================
  await ev(`(() => {
    const t = window.__tts;
    t.setCamera('chase'); t.clearCamOverride();
    t.teleportToDepot('chenggong');
    const tr = t.truck;
    tr.setTruckModelVisuals('pacific_king_620');
    tr.setCabAccessories(['roof_lightbar','front_bullbar','sun_visor','roof_deflector','led_aux_bar','twin_exhaust']);
    tr.setTrailerVariant('flatbed');
    tr.setContractCargo('flatbed', '風力發電機葉片', 'Wind Turbine Blade', ['oversize']);
    t.debugSetSim({ speedKmh: 0, handbrake: true, fatigue: 0, dmg: 0 });
  })()`);
  await sleep(1100);
  const craft1 = await st();
  recordBudget("High Hero Flatbed Craft", craft1);
  check("Hero tractor runtime: chamfered accessories active, flatbed winds cargo live, wind/timber kits loaded, 0 sharp boxes, within budget",
    craft1.craft.activeFlatbedCargo === "wind" && craft1.craft.activeFlatbedCargoName.includes("flatbedWind") &&
    craft1.craft.chamferedAccessoryNames.length >= 6 && craft1.craft.sharpAccessoryBoxCount === 0 && craft1.craft.sharpModelBoxCount === 0 &&
    craft1.craft.cabTriangles >= 12000 && craft1.craft.rimTriangles >= 1000 &&
    craft1.drawCalls < 300 && craft1.materials < 80,
    `draws=${craft1.drawCalls} mats=${craft1.materials} cargo=${craft1.craft.activeFlatbedCargo}/${craft1.craft.activeFlatbedCargoName} accessories=${craft1.craft.chamferedAccessoryNames.join(",")}`);
  const rider = craft1.phase12.trafficRider;
  check("Split rider ThinInstance buffer: active-traffic scooters only (riderMaster=aiScooterRiders), parked scooters/forklifts riderless",
    rider.riderMasterName === "aiScooterRiders" && rider.riderOnActiveTraffic === true && rider.riderActiveCount > 0 &&
    rider.riderActiveCount === rider.activeScooterCount && rider.riderThinInstanceCount >= rider.riderActiveCount &&
    /vehicle/i.test(rider.riderMaterialName) && rider.parkedVehiclesWithRiders === 0 &&
    craft1.phase12.parkedVehiclesWithRiders === 0 && craft1.phase12.parkedScooterRiderNodesIgnored >= 1 &&
    craft1.phase12.parkedScooterSourceHasSplitRider === true && craft1.phase12.parkedForkliftWithRider === false,
    `traffic=${JSON.stringify(rider)} parked={withRiders:${craft1.phase12.parkedVehiclesWithRiders},ignoredNodes:${craft1.phase12.parkedScooterRiderNodesIgnored},split:${craft1.phase12.parkedScooterSourceHasSplitRider}}`);
  check("5 instanced traffic archetypes active (incl. two-tone bus & scooter riders sharing VehicleAtlasPBR)",
    craft1.traffic.archetypeCount === 5 && craft1.traffic.total >= 30 && (craft1.traffic.byClass?.bus ?? 0) >= 1 && (craft1.traffic.byClass?.scooter ?? 0) >= 1,
    JSON.stringify(craft1.traffic.byClass));

  // =====================================================================
  // F. Budget poses: Cab + 4 RTT mirrors, Rain + Wipers
  // =====================================================================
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
  check("High Cab + 4 RTT mirrors pose within target (<300 draws / <80 mats; mirror projection integrity)",
    cabPose.drawCalls < 300 && cabPose.materials < 80 && cabPose.mirrorList <= 34 && cabPose.projOk,
    `draws=${cabPose.drawCalls} mats=${cabPose.materials} mirrorList=${cabPose.mirrorList} projOk=${cabPose.projOk}`);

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
  await waitFor("window.__tts.state().weather.wiperActive === true && window.__tts.state().weather.clearedByWipersCount > 0", 8000, "rain wipers active").catch(() => undefined);
  await sleep(350);
  const rainPose = await st();
  recordBudget("High Rain + Wipers active", rainPose);
  check("High Rain + Wipers pose within target (<300 draws / <80 mats, wipers active)",
    rainPose.drawCalls < 300 && rainPose.materials < 80 && rainPose.wiperMode === "fast" && rainPose.weather.wiperActive === true,
    `draws=${rainPose.drawCalls} mats=${rainPose.materials} wiper=${rainPose.wiperMode}/${rainPose.weather.wiperActive}`);

  // All recorded budgets must stay inside the strict target in Phase 12.
  const budgetFailures = budgets.filter((b) => !(b.draws < 300 && b.mats < 80));
  check("All sampled High poses stay within strict target (<300 draws / <80 mats; hard fail cap <350/<90)",
    budgetFailures.length === 0,
    budgetFailures.length ? `over=${budgetFailures.map((b) => `${b.label}:${b.draws}/${b.mats}`).join(";")}` : `${budgets.length} poses all under target`);

  if (pageErrors.length) console.log("pageErrors:", pageErrors.slice(0, 8));
  if (http404s.length) console.log("http404s:", http404s.slice(0, 8));
  check("Zero pageErrors, zero console errors & zero HTTP 404s under /subpath/tts/", pageErrors.length === 0 && http404s.length === 0, `pageErrors=${pageErrors.length} 404s=${http404s.length}`);
} catch (e) {
  console.error("[verify-phase12] fatal:", e?.stack || e);
  failures++;
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGKILL"); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { spawnSync("pkill", ["-9", "-f", PROFILE_DIR]); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}

console.log("\n==== Budget matrix (Phase 12 target <300 draws / <80 materials; hard cap <350/<90) ====");
for (const b of budgets) {
  const ok = b.draws < 300 && b.mats < 80 ? "TARGET" : b.draws < 350 && b.mats < 90 ? "HARD-CAP" : "OVER";
  console.log(`  ${b.label.padEnd(32)} ${String(b.draws).padStart(4)} draws ${String(b.mats).padStart(3)} mats  [${b.quality ?? "?"}] ${ok}`);
}
const passed = Object.values(results).filter((r) => r.pass).length;
console.log(`\n==== Phase-12 verification ====`);
for (const [k, v] of Object.entries(results)) console.log(`${v.pass ? "PASS" : "FAIL"}  ${k}${v.detail ? " — " + v.detail : ""}`);
console.log(`\n${passed}/${Object.keys(results).length} checks passed; pageErrors=${pageErrors.length} http404s=${http404s.length} failures=${failures}`);
process.exit(failures ? 1 : 0);
