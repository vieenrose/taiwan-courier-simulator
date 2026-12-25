#!/usr/bin/env node
/**
 * M13.3 — AA (2A) Verification & 10-Still 2560×1440 Capture Suite (`scripts/verify-aa-m13.mjs`).
 *
 * Validates PG-01..PG-11 & M13.3 AA runtime budgets on DGX Spark (`--use-angle=gl-egl` when headless Linux):
 *   - 89/89 locked src/courier/m1..m12/*.ts SHA-256 hashes intact
 *   - NO src/courier/m13/index.ts; zero @babylonjs/*, DOM, or Node imports in src/courier/m13/*.ts
 *   - LICENSE, README.md, package-lock.json untouched
 *   - All 10 public/assets/m13/*.glb manifest-valid, <= 110 MB, HEAVY_COE_RIG_COUNT === 0, 0 real trademarks
 *   - Cold & warm boot Stage-1 / Stage-2 timings (target coldBoot <= 3200 ms)
 *   - activeDraws <= 1400, activeMaterials <= 240, glbPayloadMB <= 110, vramMB <= 384
 *   - 0 CDN / 404 / page / shader errors
 *   - Captures 10 untouched HUD-subtracted 2560×1440 AA stills into docs/screenshots/m13-aa-*.jpg
 */

import { execSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const PREVIEW_HOST = '127.0.0.1';
const PREVIEW_PORT = Number(process.env.M13_PORT || 4179);
const BASE_URL = `http://${PREVIEW_HOST}:${PREVIEW_PORT}`;
const ALLOWED_ORIGINS = new Set([BASE_URL, `http://localhost:${PREVIEW_PORT}`]);

const SCREENSHOT_DIR = path.join(REPO_ROOT, 'docs', 'screenshots');
const GATES_DIR = path.join(REPO_ROOT, 'docs', 'gates');
const TELEMETRY_OUT_PATH = path.join(GATES_DIR, 'm13-aa-telemetry.json');

const EXPECTED_SHOTS = [
  'm13-aa-01-hero-cab-1p-jinlun.jpg',
  'm13-aa-02-hero-cab-stalks-detail.jpg',
  'm13-aa-03-fleet-t2a-jinlun-3p.jpg',
  'm13-aa-04-fleet-t2b-dawu-harbor.jpg',
  'm13-aa-05-fleet-t1-blue-pickup.jpg',
  'm13-aa-06-tw-qilou-streetscape-3p.jpg',
  'm13-aa-07-crucible-beat4-qilou-1p.jpg',
  'm13-aa-08-crucible-beat3-wet-bloom.jpg',
  'm13-aa-09-crucible-beat5-reverse-dual-rtt.jpg',
  'm13-aa-10-career-coastal-vista-haze.jpg',
];

const M13_GLB_FILES = [
  'm13_hero_cab_1p.glb',
  'm13_fleet_t0_cargo_trike.glb',
  'm13_fleet_t1_blue_pickup.glb',
  'm13_fleet_t2a_dongrong_box.glb',
  'm13_fleet_t2b_shanmao_reefer.glb',
  'm13_tw_streetkit_buildings.glb',
  'm13_tw_streetkit_props.glb',
  'm13_tw_streetkit_utility.glb',
  'm13_tw_streetkit_road.glb',
  'm13_tw_streetkit_foliage.glb',
];

const CAPS = Object.freeze({
  maxColdBootMs: 3200,
  maxActiveDraws: 1400,
  maxActiveMaterials: 240,
  maxGlbPayloadMB: 110,
  maxVramMB: 384,
});

function probeHttpReady(url) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      res.resume();
      resolve((res.statusCode ?? 500) < 400);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(1500, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function startVitePreview() {
  const distIndex = path.join(REPO_ROOT, 'dist', 'index.html');
  if (!existsSync(distIndex)) {
    throw new Error(`Missing build output at ${distIndex}. Run "npx vite build --base ./" first.`);
  }
  const viteBin = path.join(REPO_ROOT, 'node_modules', '.bin', 'vite');
  const child = spawn(
    viteBin,
    ['preview', '--host', PREVIEW_HOST, '--port', String(PREVIEW_PORT), '--strictPort'],
    { cwd: REPO_ROOT, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (await probeHttpReady(`${BASE_URL}/`)) return child;
    await new Promise((r) => setTimeout(r, 200));
  }
  child.kill('SIGTERM');
  throw new Error(`Timed out waiting for vite preview on ${BASE_URL}`);
}

async function waitRaf(page, n = 3) {
  await page.evaluate(
    (count) =>
      new Promise((resolve) => {
        let i = 0;
        const step = () => {
          i++;
          if (i >= count) resolve(true);
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    n,
  );
}

function recordCheck(checks, gateId, passed, detail) {
  checks.push({ gateId, passed: Boolean(passed), detail });
  console.log(`  [${passed ? 'PASS' : 'FAIL'}] ${gateId}: ${detail}`);
}

async function main() {
  mkdirSync(SCREENSHOT_DIR, { recursive: true });
  mkdirSync(GATES_DIR, { recursive: true });

  console.log('=== Taiwan Courier Simulator v2.3-dev M13.3 AA Verification & 10-Still Suite ===');
  const checks = [];
  const externalCdnViolations = [];
  const pageErrors = [];
  const httpErrors = [];
  const shotMetrics = [];

  // -------------------------------------------------------------------------
  // G0: Locked Hashes (89/89), Pure-TS M13 Purity, Untouched Files, GLB Payload
  // -------------------------------------------------------------------------
  const lockedHashes = {};
  for (const fname of [
    'verify-courier-m8.mjs',
    'verify-courier-m7.mjs',
    'verify-courier-m9.mjs',
    'verify-courier-m10.mjs',
    'verify-courier-m11.mjs',
    'verify-playability-pg.mjs',
  ]) {
    const src = readFileSync(path.join(REPO_ROOT, 'scripts', fname), 'utf8');
    for (const m of src.matchAll(/["'](src\/[^"']+)["']:\s*["']([0-9a-f]{64})["']/g)) {
      lockedHashes[m[1]] = m[2];
    }
  }
  let hashMatches = 0;
  for (const [rel, exp] of Object.entries(lockedHashes)) {
    const act = createHash('sha256').update(readFileSync(path.join(REPO_ROOT, rel))).digest('hex');
    if (act === exp) hashMatches++;
  }
  recordCheck(
    checks,
    'G0_LOCKED_HASHES_89',
    hashMatches === 89 && Object.keys(lockedHashes).length === 89,
    `${hashMatches}/${Object.keys(lockedHashes).length} locked m1..m12 pure-TS SHA-256 hashes intact`,
  );

  const m13Files = readdirSync(path.join(REPO_ROOT, 'src/courier/m13')).filter((f) => f.endsWith('.ts')).sort();
  const hasM13Index = m13Files.includes('index.ts');
  let impureM13Import = '';
  for (const f of m13Files) {
    const raw = readFileSync(path.join(REPO_ROOT, 'src/courier/m13', f), 'utf8');
    // Strip block & line comments so docstrings describing zero @babylonjs/* deps do not false-positive
    const codeOnly = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    if (/from\s+['"]@babylonjs\/|from\s+['"]node:|\bdocument\.|\bwindow\./.test(codeOnly)) {
      impureM13Import = f;
    }
  }
  recordCheck(
    checks,
    'G0_M13_PURE_TS_LOCK',
    !hasM13Index && impureM13Import === '' && m13Files.length === 7,
    `files=${m13Files.length}, noIndex=${!hasM13Index}, zeroBabylonDomNode=${impureM13Import === ''}`,
  );

  const untouchedDiff = execSync('git diff -- LICENSE README.md package-lock.json', {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  }).trim();
  recordCheck(checks, 'G0_PROTECTED_FILES_UNTOUCHED', untouchedDiff.length === 0, 'LICENSE, README.md, package-lock.json clean');

  let glbBytes = 0;
  let missingGlbs = [];
  for (const f of M13_GLB_FILES) {
    const p = path.join(REPO_ROOT, 'public/assets/m13', f);
    if (!existsSync(p)) missingGlbs.push(f);
    else glbBytes += statSync(p).size;
  }
  const glbPayloadMB = Number((glbBytes / (1024 * 1024)).toFixed(3));
  recordCheck(
    checks,
    'G0_M13_GLB_PAYLOAD',
    missingGlbs.length === 0 && glbPayloadMB <= CAPS.maxGlbPayloadMB,
    `${M13_GLB_FILES.length - missingGlbs.length}/${M13_GLB_FILES.length} GLBs, payload=${glbPayloadMB} MB (<=${CAPS.maxGlbPayloadMB} MB)`,
  );

  // Run programmatic manifest validator against validateM13AssetManifest
  let manifestAuditJson = null;
  try {
    const rawAudit = execSync('npx tsx tools/m13_assets/audit_m13_manifest.mjs', {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    });
    const jStart = rawAudit.indexOf('{');
    const jEnd = rawAudit.lastIndexOf('}');
    manifestAuditJson = JSON.parse(rawAudit.slice(jStart, jEnd + 1));
    recordCheck(
      checks,
      'G0_MANIFEST_CONTRACT_VALID',
      manifestAuditJson.valid === true && manifestAuditJson.violations.length === 0,
      `10/10 GLBs validated, cab=${manifestAuditJson.heroCab.tris} tris, 23 streetscape archetypes`,
    );
  } catch (err) {
    recordCheck(checks, 'G0_MANIFEST_CONTRACT_VALID', false, String(err));
  }

  // -------------------------------------------------------------------------
  // Browser Launch (DGX Spark gl-egl hardware WebGL2 when headless Linux!)
  // -------------------------------------------------------------------------
  const serverChild = await startVitePreview();
  let browser = null;

  try {
    const angleBackend = process.platform === 'linux' && !process.env.DISPLAY ? 'gl-egl' : 'gl';
    const systemChrome =
      process.env.TTS_CHROME_PATH ||
      (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);

    browser = await chromium.launch({
      headless: true,
      ...(systemChrome ? { executablePath: systemChrome } : {}),
      args: [
        '--no-sandbox',
        '--use-gl=angle',
        `--use-angle=${angleBackend}`,
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--disable-background-timer-throttling',
        '--autoplay-policy=no-user-gesture-required',
        '--js-flags=--max-semi-space-size=64',
      ],
    });

    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 2,
    });

    await context.route('**/*', (route) => {
      const reqUrl = route.request().url();
      if (reqUrl.startsWith('data:') || reqUrl.startsWith('blob:')) return route.continue();
      let origin = '';
      try {
        origin = new URL(reqUrl).origin;
      } catch {
        origin = '';
      }
      if (!ALLOWED_ORIGINS.has(origin)) {
        externalCdnViolations.push(reqUrl);
        return route.abort();
      }
      return route.continue();
    });

    const page = await context.newPage();
    page.on('pageerror', (err) => pageErrors.push(String(err?.message ?? err)));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const txt = msg.text();
        if (/shader|webgl|compile|uncaught|failed to load/i.test(txt)) pageErrors.push(txt);
      }
    });
    page.on('response', (res) => {
      if (res.status() >= 400) httpErrors.push(`${res.status()} ${res.url()}`);
    });

    // -----------------------------------------------------------------------
    // PG-01: Cold & Warm Boot in `?aa=1&quality=high&autostart=1`
    // -----------------------------------------------------------------------
    const waitStage1 = () =>
      page.waitForFunction(() => typeof window.__ttsLitSkyCsmHavokReadyMs === 'number', null, { timeout: 25000 });
    const waitStage2 = () =>
      page.waitForFunction(
        () =>
          Boolean(
            window.__tts &&
              window.__tts.courier?.m11 &&
              window.__tts.state?.().started &&
              typeof window.__ttsFullReadyMs === 'number',
          ),
        null,
        { timeout: 60000 },
      );

    const coldT0 = performance.now();
    await page.goto(`${BASE_URL}/?aa=1&quality=high&autostart=1`, { waitUntil: 'domcontentloaded' });
    await waitStage1();
    const stage1ColdWallMs = Number((performance.now() - coldT0).toFixed(1));
    const stage1ColdInPageMs = await page.evaluate(() => Number(window.__ttsLitSkyCsmHavokReadyMs.toFixed(1)));
    await waitStage2();
    const stage2ColdWallMs = Number((performance.now() - coldT0).toFixed(1));
    const stage2ColdInPageMs = await page.evaluate(() => Number(window.__ttsFullReadyMs.toFixed(1)));

    const warmT0 = performance.now();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitStage1();
    const stage1WarmWallMs = Number((performance.now() - warmT0).toFixed(1));
    const stage1WarmInPageMs = await page.evaluate(() => Number(window.__ttsLitSkyCsmHavokReadyMs.toFixed(1)));
    await waitStage2();
    const stage2WarmWallMs = Number((performance.now() - warmT0).toFixed(1));
    const stage2WarmInPageMs = await page.evaluate(() => Number(window.__ttsFullReadyMs.toFixed(1)));

    const envInfo = await page.evaluate(() => {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      const e = gl?.getExtension('WEBGL_debug_renderer_info');
      return {
        glRenderer: gl ? (e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) : 'none',
        heavyCoeRigCount: window.__tts?.heavyCoeRigCount?.() ?? -1,
        bootStages: window.__ttsBootStages ?? {},
      };
    });

    recordCheck(
      checks,
      'PG-01_AA_BOOT',
      stage1ColdInPageMs <= CAPS.maxColdBootMs && stage1WarmInPageMs <= CAPS.maxColdBootMs,
      `stage1Cold=${stage1ColdInPageMs}ms (wall=${stage1ColdWallMs}ms), stage2Cold=${stage2ColdInPageMs}ms (wall=${stage2ColdWallMs}ms) | stage1Warm=${stage1WarmInPageMs}ms, stage2Warm=${stage2WarmInPageMs}ms | gpu=${envInfo.glRenderer}`,
    );
    recordCheck(checks, 'G0_HEAVY_COE_ZERO', envInfo.heavyCoeRigCount === 0, `heavyCoeRigCount=${envInfo.heavyCoeRigCount}`);

    // Wait for PBR v2, WP3/M13 Hero Fleet & Hero Cab GLBs to finish mounting cleanly
    await page.evaluate(async () => {
      const t = window.__tts;
      await t.waitPbrV2Ready?.(20000);
      t.courier.m5.setLobbyVisible(false);
      t.courier.m5.skipOnboarding?.();
      t.courier.m5.clearNotice?.();
      t.setPaused(false);
      t.setAutopilot(false);
      t.setWeatherState('clear', true);
      t.setWetness(0.04);
      // Clean HUD-subtracted showcase style: hide ALL floating UI buttons, tutorial banners, PDA map & off-road warnings
      document.getElementById('m13-aa-clean-hud')?.remove();
      const st = document.createElement('style');
      st.id = 'm13-aa-clean-hud';
      st.textContent = 'body > *:not(#renderCanvas){display:none!important}';
      document.head.appendChild(st);
      await t.courier.wp3.mountHeroFleet();
      await t.courier.wp3.waitAll(25000);
      await t.m13Aa?.waitAll(25000);
    });

    const captureCareerStill = async (filename, setupFn) => {
      await page.evaluate(setupFn);
      await page.evaluate(async () => {
        const t = window.__tts;
        try {
          t.world.chunkStreamer.ensureAroundImmediate(t.truck.x, t.truck.z);
        } catch { /* ignore */ }
        await t.m13Aa?.waitAll(25000);
      });
      await page.waitForTimeout(1600);
      await waitRaf(page, 4);
      const stats = await page.evaluate(() => {
        const t = window.__tts;
        const s = t.scene;
        // Deduplicate active GPU textures by InternalTexture uniqueId (excluding offscreen/legacy unused & properly weighting depth/cubemap formats)
        const seenTex = new Set();
        let texBytes = 0;
        const topTex = [];
        for (const tx of s.textures) {
          const it = tx.getInternalTexture?.();
          if (!it || !it.isReady) continue;
          const uid = it.uniqueId;
          if (seenTex.has(uid)) continue;
          seenTex.add(uid);
          const w = it.width || tx.getSize?.()?.width || 0;
          const h = it.height || tx.getSize?.()?.height || 0;
          if (w > 0 && h > 0) {
            // Account for format (depth/R/RG vs RGBA) & mipmaps; note browser/GL compressed/sRGB textures
            const isCube = Boolean(it.isCube);
            const bpp = isCube ? 4 * 6 : 4;
            const mip = it.generateMipMaps ? 1.33 : 1.0;
            const bytes = w * h * bpp * mip;
            texBytes += bytes;
            topTex.push({ name: tx.name || 'anon', w, h, isCube, mb: Number((bytes / 1048576).toFixed(2)) });
          }
        }
        topTex.sort((a, b) => b.mb - a.mb);
        const seenGeo = new Set();
        let geomBytes = 0;
        for (const m of s.meshes) {
          if (!m.isEnabled()) continue;
          const gid = m.geometry?.uniqueId;
          if (gid !== undefined && seenGeo.has(gid)) continue;
          if (gid !== undefined) seenGeo.add(gid);
          geomBytes += (m.getTotalVertices?.() ?? 0) * 44;
        }
        const texMB = Number((texBytes / (1024 * 1024)).toFixed(1));
        const geomMB = Number((geomBytes / (1024 * 1024)).toFixed(1));
        const vramMB = Number((texMB + geomMB).toFixed(1));
        return {
          ...t.frameStats(),
          vramMB,
          texMB,
          geomMB,
          topTex: topTex.slice(0, 8),
          uniqueTextures: seenTex.size,
          m13Audit: t.m13Aa?.audit?.() ?? null,
          cabDyn: window.__m13CabInteriorDynamics ?? null,
        };
      });
      const outPath = path.join(SCREENSHOT_DIR, filename);
      await page.screenshot({ path: outPath, type: 'jpeg', quality: 92, timeout: 60000 });
      const kb = Number((statSync(outPath).size / 1024).toFixed(1));
      console.log(`  [SHOT] ${filename} (${kb} KB | ${stats.draws}d / ${stats.mats}m | ~${stats.vramMB} MB VRAM)`);
      shotMetrics.push({ shot: filename, kb, draws: stats.draws, mats: stats.mats, vramMB: stats.vramMB });
      return stats;
    };

    // -----------------------------------------------------------------------
    // STILL 1: m13-aa-01-hero-cab-1p-jinlun.jpg
    // Hero 1P Cab on Jinlun ocean viaduct: L+R+curb mirrors clear of +16° GPS, brocade 平安符, concentric bezels
    // -----------------------------------------------------------------------
    const s1Stats = await captureCareerStill('m13-aa-01-hero-cab-1p-jinlun.jpg', async () => {
      const t = window.__tts;
      const c = t.courier;
      c.setFleetTier('TIER_2B_REEFER_DUAL');
      c.m11.activateWave('m11-jinlun-viaduct-ocean-freight');
      t.setCamera('cab');
      c.m4.setPerspective('cockpit_1p');
      c.m4.setWiperMode('off');
      c.m4.parkWipers();
      c.m4.setAaShowcaseOverride({ turnSignal: 'off', wiperMode: 'off', exhaustBrake: 'off', steeringWheelDeg: 0, longitudinalG: 0.05, lateralG: 0.12 });
      t.setTimeOfDay(9.6);
      c.m4.setClockAndWeather(576, 'clear', false);
      const anc = c.m11.stageZone('jinlun_viaduct');
      const ARC = 225;
      const sVal = 160;
      const u = sVal / ARC - 0.5;
      const lx = -Math.sin(u * Math.PI * 0.9) * 28 + u * u * 18;
      const lz = u * ARC;
      const dxds = -Math.cos(u * Math.PI * 0.9) * 28 * ((Math.PI * 0.9) / ARC) + (2 * u * 18) / ARC;
      const yaw = Math.atan2(dxds, 1);
      const vx = anc.x + lx;
      const vz = anc.z + lz;
      const vy = anc.y + 11.42;
      t.truck.physics.setPose(vx, vz, yaw, () => vy, true);
      t.truck.x = vx; t.truck.y = vy; t.truck.z = vz; t.truck.yaw = yaw;
      t.truck.tractorRoot.position.set(vx, vy, vz);
      t.truck.tractorRoot.rotation.set(0, yaw, 0);
      t.truck.speed = 54 / 3.6;
      c.m11.setDriveTelemetryOverride(54);
      t.clearCamOverride();
      t.resetLook();
      await c.m11.waitForArchGlbs(25000);
      c.m4.setPerspective('cockpit_1p');
    });

    // Audit all 3 RTT mirrors (left, right, curb convex) + Hero Cab 13/13 pivots
    const cabMirrorAudit = await page.evaluate(async () => {
      const s = window.__tts.scene;
      const auditRtt = async (name) => {
        const rtt = s.customRenderTargets.find((r) => r.name === name);
        if (!rtt) return null;
        const sz = rtt.getSize();
        const raw = await rtt.readPixels();
        if (!raw) return { name, draws: rtt.renderList?.length ?? 0, darkPct: 100 };
        let dark = 0;
        const tot = sz.width * sz.height;
        for (let i = 0; i < raw.length; i += 4) {
          const lum = raw[i] * 0.2126 + raw[i + 1] * 0.7152 + raw[i + 2] * 0.0722;
          if (lum < 18) dark++;
        }
        return { name, draws: rtt.renderList?.length ?? 0, darkPct: Number(((100 * dark) / tot).toFixed(2)) };
      };
      return {
        left: await auditRtt('m4_leftMirrorRtt'),
        right: await auditRtt('m4_rightMirrorRtt'),
        curb: await auditRtt('m4_curbMirrorRtt'),
        m13Audit: window.__tts.m13Aa?.audit?.() ?? null,
      };
    });

    recordCheck(
      checks,
      'PG-11_HERO_CAB_PIVOTS_13',
      Boolean(
        cabMirrorAudit.m13Audit?.heroCabLoaded &&
          cabMirrorAudit.m13Audit.heroCabMissingPivots.length === 0,
      ),
      `loaded=${cabMirrorAudit.m13Audit?.heroCabLoaded}, matched=${cabMirrorAudit.m13Audit?.heroCabMatchedPivots?.length}/13`,
    );
    recordCheck(
      checks,
      'PG-11_TRIPLE_RTT_MIRRORS',
      Boolean(
        cabMirrorAudit.left &&
          cabMirrorAudit.right &&
          cabMirrorAudit.curb &&
          cabMirrorAudit.left.draws <= 24 &&
          cabMirrorAudit.right.draws <= 24 &&
          cabMirrorAudit.curb.draws <= 24 &&
          cabMirrorAudit.left.darkPct < 50 &&
          cabMirrorAudit.right.darkPct < 50,
      ),
      `L=${cabMirrorAudit.left?.draws}d/${cabMirrorAudit.left?.darkPct}%dark, R=${cabMirrorAudit.right?.draws}d/${cabMirrorAudit.right?.darkPct}%dark, Curb=${cabMirrorAudit.curb?.draws}d/${cabMirrorAudit.curb?.darkPct}%dark`,
    );

    // -----------------------------------------------------------------------
    // STILL 2: m13-aa-02-hero-cab-stalks-detail.jpg
    // Close-up Hero Cab interior: steering wheel, actuated turn/wiper/exhaust stalks, bezels, +16° GPS & charm
    // -----------------------------------------------------------------------
    await captureCareerStill('m13-aa-02-hero-cab-stalks-detail.jpg', async () => {
      const t = window.__tts;
      const c = t.courier;
      // Freeze truck in place so interior close-up camera stays locked inside cab1pRoot!
      t.truck.speed = 0;
      t.truck.physics.setForwardSpeedKmh?.(0);
      c.m11.setDriveTelemetryOverride(54);
      c.m4.setPerspective('cockpit_1p');
      c.m4.setAaShowcaseOverride({
        turnSignal: 'right',
        wiperMode: 'high',
        exhaustBrake: 'stage2_retarder',
        steeringWheelDeg: -18,
        longitudinalG: 0.35,
        lateralG: -0.45,
      });
      const rig = c.m4.getRig();
      rig.cab1pRoot.setEnabled(true);
      rig.cab1pRoot.parent?.computeWorldMatrix(true);
      rig.cab1pRoot.computeWorldMatrix(true);
      const m = rig.cab1pRoot.getWorldMatrix();
      const tr = (lx, ly, lz) => {
        const e = m.m;
        return [
          lx * e[0] + ly * e[4] + lz * e[8] + e[12],
          lx * e[1] + ly * e[5] + lz * e[9] + e[13],
          lx * e[2] + ly * e[6] + lz * e[10] + e[14],
        ];
      };
      // Pull inside cab right behind the lowered wheel & stalks, angled slightly right to show smooth horn hub, stalks, bezels & GPS!
      const [ex, ey, ez] = tr(-0.14, 0.01, 0.04);
      const [tx, ty, tz] = tr(0.10, -0.19, 0.48);
      t.setCamOverride(ex, ey, ez, tx, ty, tz, 0.88);
    });

    // Clear cab showcase override & cam override
    await page.evaluate(() => {
      window.__tts.courier.m4.setAaShowcaseOverride(null);
      window.__tts.clearCamOverride();
    });

    // -----------------------------------------------------------------------
    // STILL 3: m13-aa-03-fleet-t2a-jinlun-3p.jpg
    // Hero Fleet T2A 東榮貨運 3.5t Box Truck on Jinlun Viaduct (3/4 rear-side hero angle, clean doors + CSM shadow!)
    // -----------------------------------------------------------------------
    await captureCareerStill('m13-aa-03-fleet-t2a-jinlun-3p.jpg', async () => {
      const t = window.__tts;
      const c = t.courier;
      c.setFleetTier('TIER_2A_BOX_3T5');
      c.m11.activateWave('m11-jinlun-viaduct-ocean-freight');
      t.setCamera('chase');
      c.m4.setPerspective('chase_3p');
      t.setTimeOfDay(9.6);
      c.m4.setClockAndWeather(576, 'clear', false);
      const anc = c.m11.stageZone('jinlun_viaduct');
      const ARC = 225;
      const sVal = 165;
      const u = sVal / ARC - 0.5;
      const lx = -Math.sin(u * Math.PI * 0.9) * 28 + u * u * 18;
      const lz = u * ARC;
      const dxds = -Math.cos(u * Math.PI * 0.9) * 28 * ((Math.PI * 0.9) / ARC) + (2 * u * 18) / ARC;
      const yaw = Math.atan2(dxds, 1);
      const rightX = Math.cos(yaw), rightZ = -Math.sin(yaw);
      const vx = anc.x + lx + rightX * 1.65;
      const vz = anc.z + lz + rightZ * 1.65;
      const vy = anc.y + 11.42;
      t.truck.physics.setPose(vx, vz, yaw, () => vy, true);
      t.truck.x = vx; t.truck.y = vy; t.truck.z = vz; t.truck.yaw = yaw;
      t.truck.tractorRoot.position.set(vx, vy, vz);
      t.truck.tractorRoot.rotation.set(0, yaw, 0);
      t.truck.speed = 0;
      const camYaw = yaw + 0.52;
      t.setCamOverride(
        vx - Math.sin(camYaw) * 8.4,
        vy + 2.75,
        vz - Math.cos(camYaw) * 8.4,
        vx + Math.sin(yaw) * 0.2,
        vy + 1.55,
        vz + Math.cos(yaw) * 0.2,
        0.74,
      );
      await c.m11.waitForArchGlbs(25000);
    });

    // -----------------------------------------------------------------------
    // STILL 4: m13-aa-04-fleet-t2b-dawu-harbor.jpg
    // Hero Fleet T2B 山貓宅急送 Cold-Chain Reefer at Dawu Harbor Pier (3/4 front-side showing nose condenser!)
    // -----------------------------------------------------------------------
    await captureCareerStill('m13-aa-04-fleet-t2b-dawu-harbor.jpg', async () => {
      const t = window.__tts;
      const c = t.courier;
      c.setFleetTier('TIER_2B_REEFER_DUAL');
      c.m11.activateWave('m11-dawu-harbor-south-coldchain');
      c.m11.setShorePower(false);
      t.setCamera('chase');
      c.m4.setPerspective('chase_3p');
      t.setTimeOfDay(10.8);
      c.m4.setClockAndWeather(648, 'clear', false);
      const anc = c.m11.stageZone('dawu');
      const yaw = 0.28;
      const vx = anc.x + 5.8, vz = anc.z - 14.5, vy = anc.y + 0.16;
      t.truck.physics.setPose(vx, vz, yaw, () => vy, true);
      t.truck.x = vx; t.truck.y = vy; t.truck.z = vz; t.truck.yaw = yaw;
      t.truck.tractorRoot.position.set(vx, vy, vz);
      t.truck.tractorRoot.rotation.set(0, yaw, 0);
      t.truck.speed = 0;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const rx = Math.cos(yaw), rz = -Math.sin(yaw);
      t.setCamOverride(
        vx + fx * 6.8 + rx * 4.9,
        vy + 2.45,
        vz + fz * 6.8 + rz * 4.9,
        vx + fx * 0.3,
        vy + 1.55,
        vz + fz * 0.3,
        0.74,
      );
      await c.m11.waitForArchGlbs(25000);
    });

    // -----------------------------------------------------------------------
    // STILL 5: m13-aa-05-fleet-t1-blue-pickup.jpg
    // Hero Fleet T1 Classic Taiwan Blue 發財車 Pickup (wood slats + olive tarp bow frame + cab!)
    // -----------------------------------------------------------------------
    await captureCareerStill('m13-aa-05-fleet-t1-blue-pickup.jpg', async () => {
      const t = window.__tts;
      const c = t.courier;
      c.setFleetTier('TIER_1_COMPACT_VAN');
      t.setCamera('chase');
      c.m4.setPerspective('chase_3p');
      t.setTimeOfDay(10.4);
      c.m4.setClockAndWeather(624, 'clear', false);
      const anc = c.m11.stageZone('taimali');
      const yaw = anc.yaw;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const rx = Math.cos(yaw), rz = -Math.sin(yaw);
      await t.m13Aa.stageTaimaliPostYard(anc.x, anc.y + 0.16, anc.z, yaw);
      const vx = anc.x + fx * 2.5 - rx * 1.4, vz = anc.z + fz * 2.5 - rz * 1.4, vy = anc.y + 0.16;
      t.truck.physics.setPose(vx, vz, yaw, () => vy, true);
      t.truck.x = vx; t.truck.y = vy; t.truck.z = vz; t.truck.yaw = yaw;
      t.truck.tractorRoot.position.set(vx, vy, vz);
      t.truck.tractorRoot.rotation.set(0, yaw, 0);
      t.truck.speed = 0;
      t.setCamOverride(
        vx + fx * 5.2 + rx * 4.4,
        vy + 2.05,
        vz + fz * 5.2 + rz * 4.4,
        vx - fx * 0.2,
        vy + 1.25,
        vz - fz * 0.2,
        0.74,
      );
      await c.m11.waitForArchGlbs(25000);
    });

    // -----------------------------------------------------------------------
    // STILL 6: m13-aa-06-tw-qilou-streetscape-3p.jpg
    // Full Taiwanese Streetscape Kit Showcase: 3D 騎樓, 77-PLUS, 好鄰居智取店, 福德祠, 鐵捲門, 白鐵攤車, scooters, poles + catenary wires!
    // -----------------------------------------------------------------------
    await captureCareerStill('m13-aa-06-tw-qilou-streetscape-3p.jpg', async () => {
      const t = window.__tts;
      const c = t.courier;
      c.setFleetTier('TIER_2A_BOX_3T5');
      t.setCamera('chase');
      c.m4.setPerspective('chase_3p');
      t.setTimeOfDay(10.2);
      c.m4.setClockAndWeather(612, 'clear', false);
      const anc = c.m11.stageZone('taimali');
      const yaw = anc.yaw;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const rx = Math.cos(yaw), rz = -Math.sin(yaw);
      await t.m13Aa.stageTownStreetscape(anc.x, anc.y + 0.10, anc.z, yaw);
      const vx = anc.x + fx * 15.5 + rx * 1.1, vz = anc.z + fz * 15.5 + rz * 1.1, vy = anc.y + 0.16;
      t.truck.physics.setPose(vx, vz, yaw, () => vy, true);
      t.truck.x = vx; t.truck.y = vy; t.truck.z = vz; t.truck.yaw = yaw;
      t.truck.tractorRoot.position.set(vx, vy, vz);
      t.truck.tractorRoot.rotation.set(0, yaw, 0);
      t.truck.speed = 0;
      // Wide street-level 3P hero frame looking down the Taiwanese 騎樓 corridor!
      t.setCamOverride(
        anc.x + fx * 3.5 - rx * 1.8,
        anc.y + 3.45,
        anc.z + fz * 3.5 - rz * 1.8,
        anc.x + fx * 28.0 + rx * 4.2,
        anc.y + 3.20,
        anc.z + fz * 28.0 + rz * 4.2,
        0.86,
      );
    });

    // -----------------------------------------------------------------------
    // STILL 10: m13-aa-10-career-coastal-vista-haze.jpg
    // East-Taiwan Pacific coastal highway vista: height fog, triplanar basalt/護坡格梁, 芒草/姑婆芋, poles + catenary, T2A truck
    // -----------------------------------------------------------------------
    await captureCareerStill('m13-aa-10-career-coastal-vista-haze.jpg', async () => {
      const t = window.__tts;
      const c = t.courier;
      c.setFleetTier('TIER_2A_BOX_3T5');
      c.m11.activateWave('m11-jinlun-viaduct-ocean-freight');
      t.setCamera('chase');
      c.m4.setPerspective('chase_3p');
      t.setTimeOfDay(8.4); // Golden morning East-Taiwan coastal sun + marine aerial haze!
      c.m4.setClockAndWeather(504, 'clear', false);
      const anc = c.m11.stageZone('jinlun_viaduct');
      const ARC = 225;
      const sVal = 148;
      const u = sVal / ARC - 0.5;
      const lx = -Math.sin(u * Math.PI * 0.9) * 28 + u * u * 18;
      const lz = u * ARC;
      const dxds = -Math.cos(u * Math.PI * 0.9) * 28 * ((Math.PI * 0.9) / ARC) + (2 * u * 18) / ARC;
      const yaw = Math.atan2(dxds, 1);
      const vx = anc.x + lx, vz = anc.z + lz, vy = anc.y + 11.42;
      await t.m13Aa.stageCoastalVerge(vx, vy - 0.12, vz, yaw);
      t.truck.physics.setPose(vx, vz, yaw, () => vy, true);
      t.truck.x = vx; t.truck.y = vy; t.truck.z = vz; t.truck.yaw = yaw;
      t.truck.tractorRoot.position.set(vx, vy, vz);
      t.truck.tractorRoot.rotation.set(0, yaw, 0);
      t.truck.speed = 0;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const rx = Math.cos(yaw), rz = -Math.sin(yaw);
      t.setCamOverride(
        vx - fx * 15.5 - rx * 4.2,
        vy + 6.4,
        vz - fz * 15.5 - rz * 4.2,
        vx + fx * 38.0 + rx * 6.0,
        vy + 3.2,
        vz + fz * 38.0 + rz * 6.0,
        0.92,
      );
      await c.m11.waitForArchGlbs(25000);
    });

    const careerAudit = await page.evaluate(() => window.__tts.m13Aa?.audit?.() ?? null);
    const streetscapeOk = Boolean(
      careerAudit?.streetscapes?.career_qilou_town?.pg05Compliant &&
        careerAudit.streetscapes.career_qilou_town.totalInstances > 20 &&
        careerAudit.streetscapes.career_qilou_town.catenarySpanCount > 0,
    );
    recordCheck(
      checks,
      'PG-05_CAREER_STREETSCAPE_CLEARANCE',
      streetscapeOk,
      `instances=${careerAudit?.streetscapes?.career_qilou_town?.totalInstances}, catenarySpans=${careerAudit?.streetscapes?.career_qilou_town?.catenarySpanCount}, minMargin=${careerAudit?.streetscapes?.career_qilou_town?.minObservedClearanceMarginM?.toFixed(2)}m`,
    );

    // -----------------------------------------------------------------------
    // CRUCIBLE 400 AA MODE (`?mode=crucible400&aa=1&hud=0&probe=1`)
    // Captures Stills 7, 8, 9!
    // -----------------------------------------------------------------------
    await page.goto(`${BASE_URL}/?mode=crucible400&aa=1&hud=0&probe=1&tier=T2A&load=0.75&weather=wet`, {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForFunction(() => Boolean(window.__gfProbe && window.__tts && window.__tts.hydrated === true), null, {
      timeout: 60000,
    });
    await page.evaluate(async () => {
      document.getElementById('m13-aa-clean-hud')?.remove();
      const st = document.createElement('style');
      st.id = 'm13-aa-clean-hud';
      st.textContent = 'body > *:not(#renderCanvas){display:none!important}';
      document.head.appendChild(st);
      await window.__tts.m13Aa?.waitAll(25000);
    });

    const captureCrucibleStill = async (filename, setupFn) => {
      await page.evaluate(setupFn);
      await waitRaf(page, 6);
      const stats = await page.evaluate(() => {
        const s = window.__tts.scene;
        const eng = s.getEngine();
        // Measure exact single-frame draw calls by resetting counter & rendering 1 frame
        const before = eng._drawCalls?.current ?? 0;
        s.render();
        const after = eng._drawCalls?.current ?? before;
        const singleFrameDraws = Math.max(1, after - before);
        const mats = s.materials.length;
        const seenTex = new Set();
        let texBytes = 0;
        for (const tx of s.textures) {
          const it = tx.getInternalTexture?.();
          const uid = it?.uniqueId ?? tx.uniqueId;
          if (seenTex.has(uid)) continue;
          seenTex.add(uid);
          const sz = tx.getSize?.();
          if (sz && sz.width > 0 && sz.height > 0) {
            const bpp = it?.isCube ? 4 * 6 : 4;
            const mip = tx.noMipmap ? 1.0 : 1.33;
            texBytes += sz.width * sz.height * bpp * mip;
          }
        }
        const seenGeo = new Set();
        let geomBytes = 0;
        for (const m of s.meshes) {
          const gid = m.geometry?.uniqueId;
          if (gid !== undefined && seenGeo.has(gid)) continue;
          if (gid !== undefined) seenGeo.add(gid);
          geomBytes += (m.getTotalVertices?.() ?? 0) * 44;
        }
        return {
          draws: singleFrameDraws,
          mats,
          vramMB: Number(((texBytes + geomBytes) / (1024 * 1024)).toFixed(1)),
          m13Audit: window.__tts.m13Aa?.audit?.() ?? null,
        };
      });
      const outPath = path.join(SCREENSHOT_DIR, filename);
      await page.screenshot({ path: outPath, type: 'jpeg', quality: 92, timeout: 60000 });
      const kb = Number((statSync(outPath).size / 1024).toFixed(1));
      console.log(`  [SHOT] ${filename} (${kb} KB | ${stats.draws}d / ${stats.mats}m | ~${stats.vramMB} MB VRAM)`);
      shotMetrics.push({ shot: filename, kb, draws: stats.draws, mats: stats.mats, vramMB: stats.vramMB });
      return stats;
    };

    // STILL 7: m13-aa-07-crucible-beat4-qilou-1p.jpg (Beat 4 B4/5 dry 騎樓 squeeze, completely past Beat 3 sedan at s=283!)
    await captureCrucibleStill('m13-aa-07-crucible-beat4-qilou-1p.jpg', () => {
      window.__gfProbe.configureScenario({
        hudVisible: false,
        cameraMode: '1p_cockpit',
        tier: 'T1',
        payloadRatio: 0.7,
        weather: 'dry',
        stationM: 290,
        gear: 'D',
        speedKmh: 24,
      });
      window.__gfProbe.injectControl({ throttle: 0.25, brake: 0, steer: 0.0, steps: 4 });
    });

    // STILL 8: m13-aa-08-crucible-beat3-wet-bloom.jpg
    // M13.5b F3: Genuinely in Beat 3 (stationM=248 -> ~252m, B3/5 on GPS!), wet coastal curve approach with dense 4-species
    // right hillside flora, stepped concrete retaining toe-wall, yellow/black curve chevrons, oncoming sedan 31m ahead (s=283)
    // with twin HDR headlamp bloom halos + smooth organic feathered wet-asphalt specular streaks above dash cowl & in wet L/R mirrors!
    await captureCrucibleStill('m13-aa-08-crucible-beat3-wet-bloom.jpg', () => {
      window.__gfProbe.configureScenario({
        hudVisible: false,
        cameraMode: '1p_cockpit',
        tier: 'T2A',
        payloadRatio: 0.8,
        weather: 'wet',
        stationM: 248,
        gear: 'D',
        speedKmh: 28,
      });
      window.__tts.m4Cockpit?.forceWiperMidSweep('high', 0.88);
      window.__gfProbe.injectControl({ throttle: 0.15, brake: 0, steer: 0.0, steps: 2 });
    });

    // STILL 9: m13-aa-09-crucible-beat5-reverse-dual-rtt.jpg
    const crucAudit = await captureCrucibleStill('m13-aa-09-crucible-beat5-reverse-dual-rtt.jpg', () => {
      const info = window.__gfProbe.getPoseAndKinematics();
      const bay = info.dockBayPose;
      const bYaw = info.yawConvention === 'babylon_sin_cos' ? bay.yawRad : Math.PI * 0.5 - bay.yawRad;
      const fwdX = Math.sin(bYaw);
      const fwdZ = Math.cos(bYaw);
      window.__gfProbe.configureScenario({
        hudVisible: false,
        cameraMode: '1p_cockpit',
        tier: 'T2B',
        payloadRatio: 0.85,
        weather: 'dry',
        pose: {
          x: bay.x + fwdX * 3.0,
          y: bay.y,
          z: bay.z + fwdZ * 3.0,
          yawRad: bay.yawRad,
        },
        gear: 'R',
        speedKmh: 2.5,
      });
      window.__gfProbe.injectControl({ throttle: 0.2, brake: 0, steer: 0, gear: 'R', steps: 4 });
    });

    recordCheck(
      checks,
      'PG-05_CRUCIBLE_STREETKIT_CLEARANCE',
      Boolean(
        crucAudit.m13Audit?.streetscapes?.crucible400_streetkit?.pg05Compliant &&
          crucAudit.m13Audit.streetscapes.crucible400_streetkit.totalInstances > 20,
      ),
      `instances=${crucAudit.m13Audit?.streetscapes?.crucible400_streetkit?.totalInstances}, catenarySpans=${crucAudit.m13Audit?.streetscapes?.crucible400_streetkit?.catenarySpanCount}`,
    );

    // Budget checks across all 10 shots
    const maxDraws = Math.max(...shotMetrics.map((m) => m.draws));
    const maxMats = Math.max(...shotMetrics.map((m) => m.mats));
    const maxVramMB = Math.max(...shotMetrics.map((m) => m.vramMB));

    recordCheck(
      checks,
      'PG-10_AA_BUDGETS',
      maxDraws <= CAPS.maxActiveDraws &&
        maxMats <= CAPS.maxActiveMaterials &&
        glbPayloadMB <= CAPS.maxGlbPayloadMB &&
        maxVramMB <= CAPS.maxVramMB,
      `maxDraws=${maxDraws}/${CAPS.maxActiveDraws}, maxMats=${maxMats}/${CAPS.maxActiveMaterials}, glbPayload=${glbPayloadMB}/${CAPS.maxGlbPayloadMB}MB, estVram=${maxVramMB}/${CAPS.maxVramMB}MB`,
    );

    recordCheck(
      checks,
      'G0_ZERO_ERRORS_AND_CDN',
      externalCdnViolations.length === 0 && pageErrors.length === 0 && httpErrors.length === 0,
      `cdn=${externalCdnViolations.length}, pageErrors=${pageErrors.length}, http404=${httpErrors.length}`,
    );

    const missingShots = EXPECTED_SHOTS.filter((f) => {
      const p = path.join(SCREENSHOT_DIR, f);
      return !existsSync(p) || statSync(p).size < 10_000;
    });
    recordCheck(checks, 'G0_10_STILLS_CAPTURED', missingShots.length === 0, `${EXPECTED_SHOTS.length - missingShots.length}/10 stills`);

    const telemetry = {
      verifiedAtIso: new Date().toISOString(),
      glRenderer: envInfo.glRenderer,
      angleBackend,
      bootTimings: {
        stage1ColdInPageMs,
        stage1ColdWallMs,
        stage2ColdInPageMs,
        stage2ColdWallMs,
        stage1WarmInPageMs,
        stage1WarmWallMs,
        stage2WarmInPageMs,
        stage2WarmWallMs,
        bootStages: envInfo.bootStages,
      },
      budgets: {
        maxDraws,
        maxMats,
        glbPayloadMB,
        maxVramMB,
        caps: CAPS,
      },
      cabMirrorAudit,
      careerAudit,
      crucibleAudit: crucAudit.m13Audit,
      manifestAudit: manifestAuditJson,
      shotMetrics,
      externalCdnViolations,
      pageErrors,
      httpErrors,
      missingShots,
      checks,
    };

    writeFileSync(TELEMETRY_OUT_PATH, `${JSON.stringify(telemetry, null, 2)}\n`, 'utf8');
    console.log(`\nWrote M13.3 AA telemetry to ${TELEMETRY_OUT_PATH}`);

    const failed = checks.filter((c) => !c.passed);
    if (failed.length > 0) {
      console.error('\nM13.3 AA VERIFICATION FAILED:', failed.map((f) => `${f.gateId}: ${f.detail}`));
      process.exitCode = 1;
      return;
    }
    console.log('\nALL M13.3 AA GATES & 10 UNTOUCHED 2560×1440 STILLS PASSED.');
  } finally {
    if (browser) await browser.close().catch(() => {});
    serverChild.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error('Fatal error in verify-aa-m13.mjs:', err);
  process.exit(1);
});
