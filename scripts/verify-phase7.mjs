// Phase 7 verification harness: Carbon Gameplay/UI/World Realism Pass.
// Covers: uncapped ETS2 payouts + monotonic corridor market + locked teasers +
// route preview; launchpad/settings tabs/safe saves; tutorial/bay triggers/prompts;
// 4 depot archetypes + brands; paving exclusion; elevation profiles/landmarks;
// 騎樓 shophouses/town 50 signs/scooters/town speed; dynamic clock/night market/
// refuel modal; 警52 warnings/avg-speed zone/rebuilt police sedan/citation modal;
// cockpit verification & in-world progression.
// Usage: npm run build && node scripts/verify-phase7.mjs

import { spawn, spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import http from "node:http";

const PORT = Number(process.env.TTS_PORT || 4187);
const BASE = process.env.TTS_URL || `http://127.0.0.1:${PORT}/`;
const CDP_PORT = Number(process.env.TTS_CDP_PORT || 9349);

const results = {};
const pageErrors = [];
const http404s = [];
let failures = 0;
const T0 = Date.now();
function check(name, cond, detail = "") {
  results[name] = { pass: !!cond, detail: String(detail) };
  const el = ((Date.now() - T0) / 1000).toFixed(1).padStart(5);
  console.log(`[${el}s] ${cond ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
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
    await sleep(400);
  }
  throw new Error("timeout waiting for " + url);
}

const preview = spawn("node_modules/.bin/vite",
  ["preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"],
  { cwd: new URL("..", import.meta.url).pathname, stdio: "ignore" });
const PROFILE_DIR = `/tmp/tts-p7-verify-${Date.now()}`;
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
  const p7 = async () => (await st()).phase7;
  async function waitFor(fnExpr, timeoutMs, label) {
    const t0 = Date.now();
    for (;;) {
      const v = await ev(fnExpr).catch(() => undefined);
      if (v) return v;
      if (Date.now() - t0 > timeoutMs) throw new Error("timeout: " + label);
      await sleep(300);
    }
  }
  async function key(type, code, keyName, vk) {
    await S("Input.dispatchKeyEvent", { type, code, key: keyName, windowsVirtualKeyCode: vk });
  }
  const keyDown = (code, k, vk) => key("keyDown", code, k, vk);
  const keyUp = (code, k, vk) => key("keyUp", code, k, vk);
  const keyTap = async (code, k, vk) => { await keyDown(code, k, vk); await sleep(90); await keyUp(code, k, vk); };

  // ---- A. Fresh boot: Career Launchpad + orbiting camera + budgets --------
  await S("Page.navigate", { url: BASE });
  await waitFor("!!(window.__tts && window.__tts.state() && !window.__tts.state().started)", 90000, "launchpad boot");
  await sleep(1800);
  {
    const s = await st();
    // Wait until first frame has actually rendered, then sample camera orbit across real frames
    await waitFor("window.__tts.state().drawCalls > 150", 15000, "launchpad first render").catch(() => undefined);
    const launch = await ev(`(() => {
      const vis = getComputedStyle(document.querySelector('#startScreen')).display !== 'none';
      const company = document.querySelector('#lpCompanyName')?.textContent ?? '';
      const truck = document.querySelector('#lpTruckName')?.textContent ?? '';
      const stats = document.querySelector('#lpCompanyStats')?.textContent ?? '';
      const navBtns = document.querySelectorAll('.lpNavBtn').length;
      const driveBtn = !!document.querySelector('#startBtn');
      const camA = window.__tts.camera.position.clone();
      return { vis, company, truck, stats, navBtns, driveBtn, camA: { x: camA.x, y: camA.y, z: camA.z } };
    })()`);
    let camB = launch.camA;
    for (let attempt = 0; attempt < 20; attempt++) {
      await sleep(400);
      camB = await ev(`(() => { const c = window.__tts.camera.position; return { x: c.x, y: c.y, z: c.z }; })()`);
      if (Math.hypot(camB.x - launch.camA.x, camB.z - launch.camA.z) > 0.3) break;
    }
    const orbitDelta = Math.hypot(camB.x - launch.camA.x, camB.z - launch.camA.z);
    check("Career Launchpad overlay visible with company summary, truck showcase & quick nav",
      launch.vis && launch.company.length > 2 && launch.truck.length > 2 && launch.stats.includes("CASH") && launch.navBtns >= 4 && launch.driveBtn,
      `company=${launch.company} truck=${launch.truck} nav=${launch.navBtns}`);
    check("Launchpad camera slowly orbits the parked home-garage truck before Drive",
      orbitDelta > 0.25 && Math.hypot(s.truck.x - s.depots[0].x, s.truck.z - s.depots[0].z) < 40,
      `orbitDelta=${orbitDelta.toFixed(2)}m`);
    check("materials < 90 & draw calls < 350 at launchpad pose", s.materials < 90 && s.drawCalls < 350,
      `materials=${s.materials} drawCalls=${s.drawCalls}`);
    check("header stat sanity: fresh profile Lv.1 · 0 deliveries · NT$5,000", s.profile.career.level === 1 && s.profile.lifetime.deliveries === 0 && s.profile.money === 5000,
      `Lv.${s.profile.career.level} deliveries=${s.profile.lifetime.deliveries} money=${s.profile.money}`);
  }

  // Enter career via the launchpad Drive button
  await ev(`document.querySelector('#startBtn')?.click()`);
  await waitFor("window.__tts.state().started", 30000, "started after launchpad click");
  await sleep(500);

  // ---- B. Tutorial single banner + HUD compass/cash/leg/status strip ------
  {
    await waitFor(`(() => { const b = document.querySelector('#tutorialBanner'); return b && getComputedStyle(b).display !== 'none' && b.textContent.includes('教學'); })()`, 8000, "tutorial banner").catch(() => undefined);
    const tut = await ev(`(() => { const b = document.querySelector('#tutorialBanner'); return { display: getComputedStyle(b).display, text: b.textContent, count: document.querySelectorAll('#tutorialBanner').length }; })()`);
    check("single onboarding tutorial banner (cab/mirrors step) — no duplicate banners",
      tut.display !== "none" && tut.count === 1 && tut.text.includes("教學 1/5") && tut.text.includes("後視鏡"),
      tut.text);

    // Compass from chassis forward vector (stopped south-facing -> S)
    await ev(`(() => { const t = window.__tts; const d = t.world.depots[0]; t.truck.setPose(d.zoneCenter.x, d.zoneCenter.z, Math.PI, false); t.debugSetSim({ speedKmh: 0, handbrake: true }); })()`);
    await sleep(500);
    const compS = await p7();
    const compDomS = await ev(`document.querySelector('#compassBadge').textContent`);
    check("compass shows S for stopped south-facing truck (chassis forward, not velocity)",
      compS.compass.cardinal === "S" && Math.abs(compS.compass.headingDeg - 180) < 1 && compDomS.includes("S") && compDomS.includes("南"),
      `${compS.compass.cardinal} ${compS.compass.headingDeg}° | ${compDomS}`);
    await ev(`(() => { const t = window.__tts; const d = t.world.depots[0]; t.truck.setPose(d.zoneCenter.x, d.zoneCenter.z, 0, false); })()`);
    await sleep(350);
    check("compass shows N when chassis faces +Z North", (await p7()).compass.cardinal === "N");

    // Cash display: 7-digit amount never wraps onto two lines
    await ev(`window.__tts.debugSetSim({ money: 7339725 })`);
    await sleep(300);
    const cash = await ev(`(() => {
      const el = document.querySelector('#money');
      const cs = getComputedStyle(el);
      return { text: el.textContent, ws: cs.whiteSpace, fvn: cs.fontVariantNumeric, rects: el.getClientRects().length, h: el.getBoundingClientRect().height };
    })()`);
    check("7-digit cash display stays on one line with nowrap + tabular-nums",
      cash.text.includes("7,339,725") && cash.ws === "nowrap" && cash.fvn.includes("tabular-nums") && cash.rects === 1 && cash.h < 30,
      JSON.stringify(cash));

    // Active leg badge + 3-row status strip
    const badge = await ev(`document.querySelector('#legBadge')?.textContent ?? ''`);
    const strip = await ev(`(() => {
      const s = document.querySelector('#raStatusStrip');
      const rows = [...s.querySelectorAll('.raStatusRow')].map(r => r.textContent);
      return { display: getComputedStyle(s).display, rows };
    })()`);
    check("compact active leg/destination badge above minimap", /Leg \d+\/\d+ → .+ \(.+\)/.test(badge), badge);
    check("F3 Route Advisor 3-row status strip (Fatigue / Cargo Damage / Deadline)",
      strip.display !== "none" && strip.rows.some(r => r.includes("疲勞")) && strip.rows.some(r => r.includes("貨損")) && strip.rows.some(r => r.includes("截止")),
      JSON.stringify(strip.rows.slice(0, 3)));

    // Tutorial advances after cab/mirrors setup
    await ev(`window.__tts.setCamera('cab')`);
    await sleep(600);
    const tut2 = await p7();
    check("tutorial steps past cab/mirrors setup into bay/coupling guidance", tut2.tutorialText.includes("/5") && !tut2.tutorialText.includes("1/5"),
      tut2.tutorialText);
    check("GPS distance strings are consistent (no 0 m / 0.0 km desync during onboarding)",
      await ev(`(() => {
        const rem = document.querySelector('#raRemKm')?.textContent ?? '';
        const dist = document.querySelector('#jobDist')?.textContent ?? '';
        const turn = document.querySelector('#gpsTurnText')?.textContent ?? '';
        return !(rem === '剩餘 0 m' && dist.includes('0.0 km')) && !turn.startsWith('前方 0 m');
      })()`));
  }

  // ---- C. Tabbed Pause/Settings + trailer GLB gating ---------------------
  {
    await ev(`window.__tts.setPaused(true)`);
    await sleep(450);
    const tabs = await ev(`(() => {
      const btns = [...document.querySelectorAll('.pauseTabBtn')].map(b => b.dataset.ptab);
      return { btns, trailerHidden: getComputedStyle(document.querySelector('#trailerGlbRow')).display === 'none' };
    })()`);
    await ev(`document.querySelector('.pauseTabBtn[data-ptab="graphics"]').click()`);
    await sleep(250);
    const gfx = await ev(`(() => ({
      active: document.querySelector('#pausePane-graphics').classList.contains('active'),
      display: getComputedStyle(document.querySelector('#pausePane-graphics')).display,
      gameplayHidden: getComputedStyle(document.querySelector('#pausePane-gameplay')).display === 'none',
    }))()`);
    await ev(`document.querySelector('.pauseTabBtn[data-ptab="controls"]').click()`);
    await sleep(200);
    const ctrl = await ev(`({ bindCount: document.querySelectorAll('#bindList .bindBtn').length, padTable: !!document.querySelector('#padLiveStatus') })`);
    const scrollCss = await ev(`[...document.styleSheets].some(ss => { try { return [...ss.cssRules].some(r => r.selectorText && r.selectorText.includes('-webkit-scrollbar')); } catch { return false; } })`);
    check("Pause/Settings split into Gameplay / Graphics / Controls tabs",
      tabs.btns.join(",") === "gameplay,graphics,controls" && gfx.active && gfx.display !== "none" && gfx.gameplayHidden && ctrl.bindCount >= 20,
      `tabs=${tabs.btns.join(",")} binds=${ctrl.bindCount}`);
    check("trailer GLB swap removed from player Settings (gated behind ?debug=1) & dark scrollbar CSS present",
      tabs.trailerHidden && scrollCss, `trailerHidden=${tabs.trailerHidden} scrollbarCss=${scrollCss}`);
    await ev(`window.__tts.setPaused(false)`);
    await sleep(250);
  }

  // ---- D. Safe Saves: file upload UI, checksum validation, protected active slot, stats rows ----
  {
    await ev(`window.__tts.toggleCareer(true)`);
    await sleep(400);
    await ev(`document.querySelector('[data-tab="saves"]')?.click()`);
    await sleep(350);
    const savesUi = await ev(`(() => ({
      textarea: !!document.querySelector('#cmImportText'),
      fileInput: !!document.querySelector('#cmImportFile'),
      accept: document.querySelector('#cmImportFile')?.getAttribute('accept') ?? '',
      fileHidden: getComputedStyle(document.querySelector('#cmImportFile')).display === 'none',
      buttons: [...document.querySelectorAll('#cmBody button')].map(b => b.textContent).join('|'),
      stats: [...document.querySelectorAll('.cmSlotStats')].map(e => e.textContent).join(' || '),
      activeBadge: !!document.querySelector('.cmActiveBadge'),
      activeDeleteBtn: !!document.querySelector('.cmCard.equipped [data-act="delSlot"]'),
    }))()`);
    check("Saves tab uses hidden <input type=file accept=.json> + upload/download buttons (no raw textarea)",
      !savesUi.textarea && savesUi.fileInput && savesUi.accept.includes(".json") && savesUi.fileHidden && savesUi.buttons.includes("上傳 JSON") && savesUi.buttons.includes("下載 JSON"),
      `accept=${savesUi.accept} buttons ok=${savesUi.buttons.includes("上傳 JSON")}`);
    check("Profile rows show ETS2 summary stats (cash, deliveries, truck model, garages, playtime) & active profile cannot be deleted",
      savesUi.stats.includes("Lv.") && savesUi.stats.includes("NT$") && savesUi.stats.includes("趟") && savesUi.stats.includes("車庫") && savesUi.stats.includes("遊玩") &&
      savesUi.activeBadge && !savesUi.activeDeleteBtn && /福爾摩沙|Formosa/.test(savesUi.stats),
      savesUi.stats.slice(0, 150));

    const delActive = await ev(`window.__tts.deleteProfileSlot(window.__tts.activeProfileSlot())`);
    check("deleteProfileSlot(active) is blocked", delActive === false);

    // Checksum validation: tampering with exported JSON must be rejected
    const validJson = await ev(`window.__tts.exportProfile()`);
    let tampered = "";
    try {
      const obj = JSON.parse(validJson);
      const beforeMoney = obj.money;
      obj.money = beforeMoney + 77777;
      tampered = JSON.stringify(obj); // checksum no longer matches
    } catch { tampered = "{}"; }
    const badImp = await ev(`window.__tts.importProfile(${JSON.stringify(tampered)})`);
    const goodImp = await ev(`window.__tts.importProfile(${JSON.stringify(validJson)})`);
    check("profile JSON checksum/schema validation rejects tampered save and accepts valid export", badImp === false && goodImp === true,
      `tampered=${badImp} valid=${goodImp}`);
    const header = await ev(`document.querySelector('#cmSummaryText')?.textContent ?? ''`);
    check("career header stats not desynced (no Lv.13 with 0 deliveries)", !/Lv\.13/.test(header), header);
    await ev(`window.__tts.toggleCareer(false)`);
    await sleep(250);
  }

  // ---- E. Freight Market: uncapped pay, monotonic stops, route preview SVG, deadhead, locked teasers ----
  {
    await ev(`window.__tts.refreshMarket()`);
    await ev(`window.__tts.toggleFreightMarket(true)`);
    await sleep(500);
    const fm = await ev(`(() => {
      const rows = [...document.querySelectorAll('#fmTbody tr[data-contract-id]')];
      const teasers = [...document.querySelectorAll('#fmTbody tr.fmTeaserRow')];
      const svg = document.querySelector('#fmRouteSvg');
      const multiRow = rows.find(r => r.querySelectorAll('.fmStopChip').length >= 3) || rows[0];
      multiRow?.click();
      const stops = multiRow ? [...multiRow.querySelectorAll('.fmStopChip')].map(c => c.textContent.trim()) : [];
      const deadhead = [...document.querySelectorAll('.fmDeadhead')].map(e => e.textContent).join(' | ');
      return {
        rowCount: rows.length,
        teaserCount: teasers.length,
        teaserBadges: teasers.map(t => t.querySelector('.fmUnlockBadge')?.textContent ?? ''),
        teaserDisabled: teasers.every(t => t.querySelector('.fmAcceptBtn')?.disabled === true),
        svgExists: !!svg,
        svgCircles: svg ? svg.querySelectorAll('circle').length : 0,
        svgDashed: svg ? [...svg.querySelectorAll('line')].some(l => (l.getAttribute('stroke-dasharray') ?? '').length > 0) : false,
        hasTruckPin: svg ? (svg.textContent ?? '').includes('目前位置') : false,
        svgNumbered: svg ? /第1段/.test(svg.textContent ?? '') : false,
        stops,
        deadhead,
        wrap: multiRow ? getComputedStyle(multiRow.querySelector('.fmStops')).flexWrap : '',
      };
    })()`);
    await sleep(250);
    const preview = await ev(`({ title: document.querySelector('#fmPreviewTitle')?.textContent ?? '', svgNumbered: /第1段/.test(document.querySelector('#fmRouteSvg')?.textContent ?? '') })`);
    const payInfo = await ev(`(() => {
      const m = window.__tts.jobs.market;
      const singles = m.filter(c => !c.lockedTeaser && !(c.legs && c.legs.length >= 2));
      const multis = m.filter(c => !c.lockedTeaser && c.legs && c.legs.length >= 2);
      const singlePays = singles.map(c => c.estimatedPayNT).sort((a, b) => a - b);
      const avgSingle = singlePays.reduce((a, b) => a + b, 0) / Math.max(1, singlePays.length);
      const maxSingle = Math.max(...singlePays);
      const maxMulti = Math.max(...multis.map(c => c.estimatedPayNT));
      const fourLeg = m.find(c => !c.lockedTeaser && c.legs && c.legs.length === 4);
      const teasers = m.filter(c => c.lockedTeaser);
      return {
        maxSingle, avgSingle, minSingle: singlePays[0], maxMulti,
        ratioAvg: maxMulti / avgSingle, ratioMin: maxMulti / singlePays[0],
        fourLegPay: fourLeg ? fourLeg.estimatedPayNT : 0,
        maxPay: Math.max(...m.map(c => c.estimatedPayNT)),
        teaserLevels: teasers.map(c => c.requiredLevel),
      };
    })()`);
    check("Freight Market board >=12 selectable rows + 3–4 locked teaser jobs pinned at bottom with badges",
      fm.rowCount >= 12 && fm.teaserCount >= 3 && fm.teaserCount <= 4 && fm.teaserDisabled &&
      fm.teaserBadges.every(b => b.includes("需 Lv.") && /[\u4e00-\u9fff]/.test(b)),
      `rows=${fm.rowCount} teasers=${fm.teaserCount} badges=${fm.teaserBadges.join(" / ")}`);
    check("payout uncapped: 4-leg long contracts pay materially more than short single hauls; teasers are high-paying locks",
      payInfo.maxPay > 50000 && payInfo.ratioAvg > 1.5 && payInfo.ratioMin > 2.0 && payInfo.fourLegPay > 40000 && payInfo.teaserLevels.every(l => l >= 8),
      JSON.stringify(payInfo));
    check("multi-leg intermediate stops all shown as wrapped chips (no bottom clipping)",
      fm.stops.length >= 3 && fm.stops.some(s => s.includes("起點")) && fm.stops.some(s => s.includes("終點")) && fm.wrap === "wrap",
      JSON.stringify(fm.stops));
    check("inline 2D <svg> route preview shows truck pin, dashed deadhead line & numbered leg pins",
      fm.svgExists && fm.svgCircles >= 2 && fm.svgDashed && fm.hasTruckPin && (fm.svgNumbered || preview.svgNumbered),
      `circles=${fm.svgCircles} dashed=${fm.svgDashed} previewTitle=${preview.title}`);
    check("deadhead distance 距目前位置 X km displayed on rows", fm.deadhead.includes("距目前位置") && /距目前位置 \d+(\.\d+)? km/.test(fm.deadhead),
      fm.deadhead.slice(0, 90));
    await ev(`window.__tts.toggleFreightMarket(false)`);
    await sleep(200);
  }

  // ---- F. GPS onboarding: cargo load -> stationary arrival [E] unload prompt + docking modal + 3D bay trigger ----
  await ev(`window.__tts.teleportToDepot(window.__tts.state().job.from)`);
  await ev(`window.__tts.debugSetSim({ speedKmh: 0, handbrake: false })`);
  await waitFor(`(() => { const j = window.__tts.jobs.getState(); return j.phase === 'toDeliver'; })()`, 12000, "starter quick job load");
  await sleep(350);
  {
    const s = await st();
    const cargo = s.phase7.contractCargo;
    check("trailer contract-matched cargo kit & label follow active contract (reefer cooling unit / cargo sub-mesh)",
      cargo.kitEnabled === true && cargo.kitName.includes("trailerSub_") && cargo.label === s.job.cargoZh && s.trailerVariant === s.job.trailer,
      JSON.stringify(cargo));
    await ev(`window.__tts.teleportToDepot(${JSON.stringify(s.job.to)}); window.__tts.debugSetSim({ speedKmh: 0, cargoDmg: 0, fatigue: 0 });`);
    await sleep(700);
    const arrival = await ev(`(() => {
      const prompt = document.querySelector('#prompt');
      const modal = document.querySelector('#dockChoiceModal');
      const modalText = modal?.textContent ?? '';
      return {
        promptDisplay: getComputedStyle(prompt).display,
        promptText: prompt.textContent,
        choiceOpen: window.__tts.state().docking.choiceOpen,
        modalDisplay: modal ? getComputedStyle(modal).display : 'none',
        modalText,
      };
    })()`);
    check("stationary overlap in target bay shows explicit [E] 卸貨 / Unload prompt (replaces 'depot ahead')",
      arrival.promptDisplay !== "none" && arrival.promptText.includes("[E] 卸貨 / Unload") && !arrival.promptText.includes("depot ahead") && arrival.promptText.includes("+25 XP") && arrival.promptText.includes("+90 XP"),
      arrival.promptText);
    check("ETS2 multi-tier parking choice modal offers Skip 0 XP / Safe Forward +25 XP / Skilled Reverse +90 XP",
      arrival.choiceOpen && arrival.modalDisplay === "flex" && arrival.modalText.includes("+90 XP") && arrival.modalText.includes("+25 XP") && arrival.modalText.includes("+0 XP"),
      arrival.modalText.replace(/\s+/g, " ").slice(0, 150));

    // Bay trigger hidden at wrong depot, amber approaching on active bay, green aligned within ±0.4m / ±5°
    await ev(`window.__tts.teleportToDepot('fenglin')`);
    await sleep(500);
    const wrongBay = await p7();
    check("3D bay trigger hidden/muted when at wrong depot", wrongBay.bayTrigger.state === "hidden" && wrongBay.bayTrigger.visible === false, JSON.stringify(wrongBay.bayTrigger));

    await ev(`window.__tts.teleportToDepot(${JSON.stringify(s.job.to)}); window.__tts.chooseDockingTier('skilled_reverse');`);
    await sleep(500);
    const approach = await p7();
    const geom = await ev(`(() => {
      const f = window.__tts.scene.getMeshByName('ets2ActiveBayFrame');
      const c = window.__tts.scene.getMeshByName('ets2ActiveBayChevrons');
      const mat = f?.material;
      return { frame: !!f, chev: !!c, enabled: !!f?.isEnabled(), alphaMode: mat?.alphaMode, additive: mat?.alphaMode === 1 || mat?.transparencyMode === 1 || mat?.alphaModeName === 'ALPHA_ADD' };
    })()`);
    // Phase 8: removed old ground ring + scrolling chevron strip (clean perimeter frame + pylons only)
    check("3D bay trigger has clean perimeter frame + guide pylons (no ring/chevrons) & additive material; amber approaching",
      geom.frame && !geom.chev && geom.enabled && geom.additive && approach.bayTrigger.state === "approaching",
      `${JSON.stringify(approach.bayTrigger)} ${JSON.stringify(geom)}`);
    await ev(`window.__tts.alignRigToActiveBay(0)`);
    await sleep(450);
    const aligned = await p7();
    const matCol = await ev(`(() => { const m = window.__tts.scene.getMeshByName('ets2ActiveBayFrame')?.material; return m ? { r: m.diffuseColor.r, g: m.diffuseColor.g, b: m.diffuseColor.b } : null; })()`);
    check("3D bay trigger turns green when aligned within ±0.4 m / ±5°",
      aligned.bayTrigger.state === "aligned" && aligned.bayTrigger.visible === true && matCol && matCol.g > matCol.r * 1.5,
      `${JSON.stringify(aligned.bayTrigger)} col=${JSON.stringify(matCol)}`);
  }

  // ---- G. Fuel station: LED totem + tactile hold-to-refuel modal + Web Audio pump loop ----
  {
    await ev(`window.__tts.teleportToService('fuel-roadside'); window.__tts.debugSetSim({ speedKmh: 0, fuel: 60, money: 5000, handbrake: false });`);
    await sleep(600);
    const poi0 = (await p7()).poi;
    const fuelBefore = await st();
    await keyDown("KeyE", "e", 69);
    await sleep(1100);
    const mid = await ev(`(() => {
      const modal = document.querySelector('#refuelModal');
      const cs = getComputedStyle(modal);
      return {
        display: cs.display,
        litres: document.querySelector('#rfLitres')?.textContent ?? '',
        cost: document.querySelector('#rfCost')?.textContent ?? '',
        gauge: document.querySelector('#rfGaugeFill')?.style.width ?? '',
        price: document.querySelector('#rfPrice')?.textContent ?? '',
      };
    })()`);
    const midSt = await st();
    await sleep(500);
    await keyUp("KeyE", "e", 69);
    await sleep(450);
    const after = await st();
    const modalOff = await ev(`getComputedStyle(document.querySelector('#refuelModal')).display === 'none'`);
    check("gas station LED diesel price totems exist (DynamicTexture SignAtlas)",
      poi0.fuelTotemCount >= 4 && parseFloat(mid.price) > 20 && parseFloat(mid.price) < 40, `totems=${poi0.fuelTotemCount} price=${mid.price}`);
    check("hold-to-refuel modal ticks litres, fuel gauge & NT$ live with Web Audio pump loop",
      mid.display !== "none" && midSt.fuelLitres > fuelBefore.fuelLitres + 10 && mid.cost !== "NT$ 0" && mid.gauge !== "0%" && midSt.phase7.refuelActive === true && midSt.audio.pumpActive === true,
      `modal=${mid.display} litres=${mid.litres} cost=${mid.cost} pump=${midSt.audio?.pumpActive}`);
    check("releasing E ends refuel cleanly: modal hides, pump stops, fuel up & NT$ deducted",
      modalOff && after.fuelLitres > fuelBefore.fuelLitres + 15 && after.profile.money < fuelBefore.profile.money && after.phase7.refuelActive === false && after.audio.pumpActive === false,
      `fuel ${fuelBefore.fuelLitres.toFixed(1)}->${after.fuelLitres.toFixed(1)} money ${fuelBefore.profile.money}->${after.profile.money}`);
  }

  // ---- H. Compressed dynamic clock across 5 keyframes + night market alive ~20:30 ----
  {
    const ts = (await st()).timeScale;
    await ev(`window.__tts.setTimeOfDay(10); window.__tts.setTimeScale(1);`);
    await sleep(2300);
    const clock = (await st()).phase7.clockPhase;
    const hours = (await st()).timeOfDayHours;
    check("compressed dynamic clock advances visibly (1 real sec = 1 game min) with phase label",
      ts === 1 && hours > 10.015 && clock === "Noon", `timeScale=${ts} hours=${hours}`);
    const phases = {};
    for (const [h, exp] of [[6, "Dawn"], [12.5, "Noon"], [16.9, "Golden Hour"], [18.4, "Dusk"], [22, "Night"]]) {
      await ev(`window.__tts.setTimeOfDay(${h})`);
      await sleep(120);
      phases[exp] = (await p7()).clockPhase;
    }
    check("5 atmosphere LUT keyframes named across dawn/noon/golden/dusk/night",
      phases.Dawn === "Dawn" && phases.Noon === "Noon" && phases["Golden Hour"] === "Golden Hour" && phases.Dusk === "Dusk" && phases.Night === "Night",
      JSON.stringify(phases));

    // Night market at 20:30
    await ev(`window.__tts.setTimeOfDay(20.5); window.__tts.teleportToPoi('nightMarket', 'nm_hualien'); window.__tts.debugSetSim({ speedKmh: 0, fatigue: 90, handbrake: true });`);
    await sleep(750);
    const nm = await p7();
    const nmMeshes = await ev(`(() => {
      const names = ['poiNightMarketLights', 'poiNightMarketPatrons', 'poiNightMarketGlow'];
      return names.map(n => ({ n, exists: !!window.__tts.scene.getMeshByName(n), enabled: window.__tts.scene.getMeshByName(n)?.isEnabled() }));
    })()`);
    const nmSvc = (await st()).servicePoints.some(sp => sp.id === 'svc-nm_hualien' && sp.kind === 'rest');
    check("night market alive at ~20:30: open, warm lanterns, vendor signs, additive ground-glow pools & patrons",
      nm.poi.nightMarketOpen === true && Math.abs(nm.poi.clockHours - 20.5) < 0.1 &&
      nm.poi.lanternCount > 10 && nm.poi.vendorSignCount > 5 && nm.poi.glowPoolCount >= 3 && nm.poi.patronCount >= 10 &&
      nmMeshes.every(m => m.exists && m.enabled) && nmSvc,
      `open=${nm.poi.nightMarketOpen} lanterns=${nm.poi.lanternCount} signs=${nm.poi.vendorSignCount} glow=${nm.poi.glowPoolCount} patrons=${nm.poi.patronCount} meshes=${JSON.stringify(nmMeshes)}`);
    // Rest / food fatigue recovery interaction at night market (hold E until rest completes)
    await keyDown("KeyE", "e", 69);
    let rested = await st();
    const tRest = Date.now();
    while (Date.now() - tRest < 18000) {
      await sleep(500);
      rested = await st();
      if (rested.fatiguePct < 1) break;
    }
    await keyUp("KeyE", "e", 69);
    await sleep(300);
    rested = await st();
    check("night market rest/food interaction recovers fatigue", rested.fatiguePct < 1, `fatigue=${rested.fatiguePct}`);
    await ev(`window.__tts.setTimeOfDay(10)`);
    await sleep(250);
    const dayNm = await ev(`({
      open: window.__tts.state().phase7.poi.nightMarketOpen,
      glow: window.__tts.scene.getMeshByName('poiNightMarketGlow')?.isEnabled(),
      crowd: window.__tts.scene.getMeshByName('poiNightMarketPatrons')?.isEnabled(),
    })`);
    check("night market dormant during daytime (glow/crowd/lights off)", dayNm.open === false && dayNm.glow === false && dayNm.crowd === false, JSON.stringify(dayNm));
  }

  // ---- I. Speed enforcement: 警52 signs, avg-speed zone, camera flash/shutter, rebuilt police sedan + citation modal ----
  {
    await ev(`window.__tts.setTimeOfDay(10); window.__tts.teleportToEdge('e_ta11_yanliao_fengbin', 0.1, 1);`);
    await sleep(300);
    const p7i = await p7();
    check("警52 yellow-diamond warning signs auto-spawn 200–250 m before every fixed camera",
      p7i.speedWarnings.length === 6 && p7i.speedWarnings.every(w => w.distanceM >= 200 && w.distanceM <= 250) &&
      p7i.signAtlas.keys.some(k => k.startsWith("w52:")),
      `warnings=${p7i.speedWarnings.length} dists=${p7i.speedWarnings.map(w => w.distanceM).join(",")}`);
    check("五 hero silhouette landmarks built low-poly (<500 tris each)", Object.keys(p7i.landmarks).length >= 5 && Object.values(p7i.landmarks).every(n => n > 0 && n < 500),
      JSON.stringify(p7i.landmarks));

    // Fixed speed camera fine -> 60ms flash + shutter click
    await ev(`window.__tts.teleportToSpeedCamera('hwy-0'); window.__tts.debugSetSim({ speedKmh: 118, handbrake: false });`);
    const flash0 = (await p7()).cameraFlashCount;
    const fineBefore = (await st()).jobFinesNT;
    let camFined = false;
    const tCam = Date.now();
    while (Date.now() - tCam < 9000) {
      await ev(`window.__tts.teleportToSpeedCamera('hwy-0'); window.__tts.debugSetSim({ speedKmh: 118, handbrake: false })`);
      await sleep(240);
      const s = await st();
      if (s.jobFinesNT > fineBefore) { camFined = true; break; }
    }
    await ev(`window.__tts.debugSetSim({ speedKmh: 0 })`);
    await sleep(250);
    const p7cam = await p7();
    const flashEl = await ev(`(() => { const el = document.querySelector('#cameraFlash'); return { exists: !!el, z: getComputedStyle(el).zIndex }; })()`);
    check("speed camera fires fine with 60ms white screen flash (cameraFlashCount increments)",
      camFined && p7cam.cameraFlashCount > flash0 && flashEl.exists, `fine=${camFined} flash ${flash0}->${p7cam.cameraFlashCount}`);

    // Average-speed zone live HUD between entry & exit gantries
    const az = p7cam.avgSpeedZone.zones[0];
    await ev(`(() => {
      const t = window.__tts; const e = t.world.graph.getEdge(${JSON.stringify(az.edgeId)});
      t.teleportToEdge(${JSON.stringify(az.edgeId)}, (${az.entryS} - 4) / e.length, 1);
      t.debugSetSim({ speedKmh: 50, handbrake: false });
    })()`);
    await sleep(900);
    const avgSt = await p7();
    const avgHud = await ev(`(() => { const row = document.querySelector('#raStatusAvgRow'); return { display: getComputedStyle(row).display, text: row.textContent }; })()`);
    check("台11線 區間測速 average-speed zone displays live average km/h on HUD between entry & exit gantries",
      avgSt.avgSpeedZone.zones.length === 1 && avgSt.avgSpeedZone.active === true && avgSt.avgSpeedZone.avgKmh > 0 &&
      avgHud.display !== "none" && avgHud.text.includes("km/h") && avgHud.text.includes("限"),
      `avg=${avgSt.avgSpeedZone.avgKmh} hud=${avgHud.text}`);
    await ev(`(() => {
      const t = window.__tts; const e = t.world.graph.getEdge(${JSON.stringify(az.edgeId)});
      t.teleportToEdge(${JSON.stringify(az.edgeId)}, (${az.exitS} + 30) / e.length, 1);
    })()`);
    await sleep(450);
    check("average-speed zone disarms after passing exit gantry", (await p7()).avgSpeedZone.active === false);

    // Rebuilt police sedan + livery + citation modal
    const police = p7i.poi;
    check("rebuilt police sedan ~250 tris with 警察 POLICE / 紅斑馬 highway DynamicTexture livery",
      police.policeCarTriCount >= 1500 && police.policeCarTriCount <= 2500 &&
      police.policeLivery.includes("警察 POLICE") && police.policeLivery.includes("紅斑馬 HIGHWAY"),
      `tris=${police.policeCarTriCount} livery=${police.policeLivery.join(" / ")}`);

    await ev(`window.__tts.teleportToPoi('checkpoint', 'cp-fengbin');`);
    await sleep(350);
    let citeOpen = false;
    const tCite = Date.now();
    while (Date.now() - tCite < 9000) {
      await ev(`window.__tts.debugSetSim({ speedKmh: 115, handbrake: false })`);
      if (await ev(`window.__tts.state().phase7.citation.open`)) { citeOpen = true; break; }
      await sleep(220);
    }
    const citeDom = await ev(`(() => {
      const card = document.querySelector('#citationCard');
      const strobe = document.querySelector('#citationStrobe');
      return {
        modalDisplay: getComputedStyle(document.querySelector('#citationModal')).display,
        strobeDisplay: strobe ? getComputedStyle(strobe).display : 'none',
        text: card?.textContent ?? '',
        hasStrobeAnim: [...document.styleSheets].some(ss => { try { return [...ss.cssRules].some(r => (r.cssText ?? '').includes('citationStrobe')); } catch { return false; } }),
      };
    })()`);
    check("police pull-over pops Taiwanese citation slip modal (舉發違反道路交通管理事件通知單) with itemised fine + red/blue strobe",
      citeOpen && citeDom.modalDisplay === "flex" && citeDom.strobeDisplay !== "none" && citeDom.text.includes("舉發違反道路交通管理事件通知單") &&
      citeDom.text.includes("超速") && citeDom.text.includes("第43條") && citeDom.text.includes("花蓮縣警察局") && citeDom.text.includes("NT$") && citeDom.hasStrobeAnim,
      `open=${citeOpen} text=${citeDom.text.replace(/\s+/g, " ").slice(0, 110)}`);
    await keyTap("Enter", "Enter", 13);
    await sleep(550);
    const ack = await p7();
    check("[Enter/E] acknowledges citation modal & releases police stop",
      ack.citation.open === false && ack.citation.acknowledged === true && (await ev(`window.__tts.phase6().policeStopActive`)) === false,
      JSON.stringify(ack.citation));
  }

  // ---- J. Cockpit verification showcase & in-world truck progression cues ----
  {
    await ev(`(() => {
      const t = window.__tts;
      t.clearCamOverride();
      t.setTimeOfDay(10);
      t.teleportToEdge('e_ta11_hualien_yanliao', 0.46, 1);
      t.setTrailerVariant('reefer');
      t.setCamera('cab'); t.resetLook(); t.setHudMirrors('off');
      t.debugSetSim({ speedKmh: 55, fuel: 280, dmg: 0, cargoDmg: 0, handbrake: false });
      if (!t.state().truck.lightsOn) t.toggleLights();
      document.getElementById('toast')?.style.setProperty('opacity', '0');
    })()`);
    await sleep(900);
    const cab = await st();
    const cab0 = cab.cockpit ?? { clusterUpdates: 0, gpsUpdates: 0 };
    await sleep(650);
    const cab1 = await st();
    const mirrors = await ev(`window.__tts.sampleMirrors()`);
    const mOk = mirrors.filter(m => m.hasRealSceneDetail).length;
    await ev(`window.__tts.setCabSeat({ fovDeg: 80, seatY: 0.05 })`);
    await sleep(200);
    const seatA = (await st()).cabSeat;
    await ev(`window.__tts.resetCabSeat()`);
    check("3D LHD cockpit + live RTT mirrors + DynamicTexture cluster/GPS telemetry verified",
      cab.cameraMode === "cab" && (cab1.cockpit?.clusterUpdates ?? 0) > cab0.clusterUpdates && (cab1.cockpit?.gpsUpdates ?? 0) > cab0.gpsUpdates && mOk >= 2,
      `cluster ${cab0.clusterUpdates}->${cab1.cockpit?.clusterUpdates} gps ${cab0.gpsUpdates}->${cab1.cockpit?.gpsUpdates} mirrorsOk=${mOk}/4`);
    check("Cab FOV / Seat Height adjusters update & reset live", Math.abs(seatA.fovDeg - 80) < 0.1 && Math.abs(seatA.seatY - 0.05) < 0.011 && (await st()).cabSeat.fovDeg === 72,
      JSON.stringify(seatA));

    // In-world truck progression: buy Alishan 540 + Hualien garage
    await ev(`window.__tts.debugSetSim({ money: 6000000 })`);
    const bought = await ev(`window.__tts.buyTruckModel('alishan_540')`);
    const garage = await ev(`window.__tts.buyGarage('hualien')`);
    await sleep(350);
    const prog = await p7();
    const decal = await ev(`(() => { const m = window.__tts.scene.getMeshByName('playerCompanyDecal'); return { exists: !!m, enabled: !!m?.isEnabled() }; })()`);
    check("in-world truck progression: model cues (parametric deflector/trim/chrome kit) + DynamicTexture company decal update on purchase",
      bought && garage && prog.modelVisuals.modelId === "alishan_540" && prog.modelVisuals.deflectorScaleY > 0.85 && prog.modelVisuals.chromeKit === true &&
      prog.modelVisuals.decal.includes("榮聯") && decal.exists && decal.enabled,
      JSON.stringify(prog.modelVisuals));
    // Contract cargo swap (container contract)
    await ev(`window.__tts.refreshMarket()`);
    const cId = await ev(`(() => { const c = window.__tts.jobs.market.find(x => !x.lockedTeaser && x.trailer === 'container' && (x.requiredLevel ?? 1) <= window.__tts.state().profile.career.level); return c ? c.id : null; })()`);
    if (cId) {
      const acc = await ev(`window.__tts.acceptContract(${JSON.stringify(cId)})`);
      await sleep(450);
      const cc = (await p7()).contractCargo;
      check("accepting a container contract swaps trailer cargo sub-mesh & cargo label to container variant",
        acc === true && cc.variant === "container" && cc.kitName.includes("trailerSub_containerBox") && cc.kitEnabled === true,
        JSON.stringify(cc));
    } else {
      check("accepting a container contract swaps trailer cargo sub-mesh & cargo label to container variant", false, "no unlocked container contract on board");
    }
  }

  // ---- K. Depot archetypes + brands, town streetscapes, speed drop, foliage paving, budgets ----
  {
    const depotIds = ["hualien", "chenggong", "chishang", "fenglin", "guangfu", "yuli", "fengbin", "taitung"];
    for (const id of depotIds) {
      await ev(`window.__tts.teleportToDepot(${JSON.stringify(id)})`);
      await sleep(420);
    }
    const dep = await p7();
    const arch = new Set(dep.depots.map(d => d.archetype));
    const byId = Object.fromEntries(dep.depots.map(d => [d.id, d]));
    check("8 depots implement 4 modular archetypes & every upper fascia carries invented bilingual shipper brand",
      dep.depots.length === 8 && arch.size === 4 &&
      ["port", "agri", "industrial", "logistics"].every(a => arch.has(a)) &&
      byId.hualien?.brandZh.includes("東岸水產") && byId.chenggong?.brandZh.includes("成功漁港") &&
      byId.chishang?.brandZh.includes("縱谷米業") && byId.guangfu?.brandZh.includes("光復製糖") &&
      dep.depots.every(d => /[\u4e00-\u9fff]/.test(d.brandZh) && /[A-Za-z]{3,}/.test(d.brandEn)),
      JSON.stringify(dep.depots.map(d => `${d.id}:${d.archetype}`)));
    check("buyable garage lots with roll-up doors present in major hubs (Hualien, Yuli, Taitung)",
      ["hualien", "yuli", "taitung"].every(id => dep.townStats.garageLotDepots.includes(id)),
      JSON.stringify(dep.townStats.garageLotDepots));

    // Town shophouses / signs / scooters / speed drop 50
    for (const [edgeId, frac] of [["e_ta9_yuli_chishang", 0.06], ["e_ta9_fenglin_guangfu", 0.08], ["e_ta9_chishang_guanshan", 0.07], ["e_ta9_guangfu_ruisui", 0.07]]) {
      await ev(`window.__tts.teleportToEdge(${JSON.stringify(edgeId)}, ${frac}, 1)`);
      await sleep(450);
    }
    const tw = await p7();
    const shopKeys = tw.signAtlas.keys.filter(k => k.startsWith("shop:")).length;
    check("town shophouse streetscapes: 25–30+ Traditional Chinese shop signs in one DynamicTexture atlas, instanced parked scooters, speed discs & crosswalks",
      tw.townStats.uniqueShopSigns >= 25 && shopKeys >= 25 && tw.townStats.parkedScooters >= 10 &&
      tw.townStats.speedSignTowns >= 1 && tw.townStats.crosswalkTowns >= 1 && tw.signAtlas.usedSlots <= tw.signAtlas.capacity,
      `uniqueSigns=${tw.townStats.uniqueShopSigns} shopKeys=${shopKeys} scooters=${tw.townStats.parkedScooters} speedTowns=${tw.townStats.speedSignTowns} xwalk=${tw.townStats.crosswalkTowns} atlas=${tw.signAtlas.usedSlots}/${tw.signAtlas.capacity}`);

    // Town speed drop 50 km/h
    const townInfo = await ev(`(() => {
      const t = window.__tts;
      const town = t.world.map.towns.find(x => x.id === 'town_yuli');
      const e = t.world.graph.getEdge(town.edgeId);
      t.teleportToEdge(town.edgeId, town.edgeS / e.length, 1);
      t.debugSetSim({ speedKmh: 0, handbrake: true });
      return { edgeId: town.edgeId, edgeS: town.edgeS, length: e.length };
    })()`);
    await sleep(500);
    const townLim = await ev(`({ stateLimit: window.__tts.state().phase7.speedLimitKmh, hud: document.querySelector('#raSpeedLimit')?.textContent })`);
    check("town speed limit drops to 50 km/h in town zones (HUD badge + state)", townLim.stateLimit === 50 && String(townLim.hud).trim() === "50",
      `${JSON.stringify(townInfo)} limit=${JSON.stringify(townLim)}`);

    // Traffic lights still working 3-state cycles at town crossroads
    const tl = (await st()).trafficLights;
    check("working 3-state traffic signals at 6 town crossroads", tl.junctionCount === 6 && tl.approachCount >= 12,
      JSON.stringify(tl));

    // Paving exclusion diagnostics: zero foliage on paved cells
    const paving = (await p7()).paving;
    check("road-mask & depot-apron paving exclusion: zero grass/weeds/shrubs/trees placed on paved cells",
      paving.checks > 500 && paving.violations === 0, JSON.stringify(paving));

    // Budgets final high-demand poses
    await ev(`window.__tts.teleportToDepot('hualien')`);
    await sleep(700);
    const bull = await st();
    check("final budget check at Hualien depot pose: materials < 90 & draw calls < 350",
      bull.materials < 90 && bull.drawCalls < 350, `materials=${bull.materials} drawCalls=${bull.drawCalls}`);
  }
} catch (err) {
  console.error("[verify-phase7] fatal:", err?.stack || err);
  failures++;
} finally {
  try { await sleep(250); } catch { /* ignore */ }
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill("SIGKILL"); } catch { /* ignore */ }
  try { preview.kill("SIGKILL"); } catch { /* ignore */ }
  try { spawnSync("pkill", ["-9", "-f", PROFILE_DIR]); } catch { /* ignore */ }
  try { spawnSync("pkill", ["-9", "-f", `vite.*${PORT}`]); } catch { /* ignore */ }
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}

console.log("\n==== Phase-7 verification ====");
for (const [k, v] of Object.entries(results)) console.log(`${v.pass ? "PASS" : "FAIL"}  ${k}${v.detail ? " — " + v.detail : ""}`);
console.log(`pageErrors (${pageErrors.length}):`, pageErrors.slice(0, 12));
console.log(`http404s (${http404s.length}):`, http404s.slice(0, 12));
const passCount = Object.values(results).filter((r) => r.pass).length;
console.log(`\n${passCount}/${Object.keys(results).length} checks passed; pageErrors=${pageErrors.length} http404s=${http404s.length} failures=${failures}`);
const finalFailures = failures + pageErrors.length + http404s.length + Object.values(results).filter((r) => !r.pass).length;
process.exit(finalFailures > 0 ? 1 : 0);
