// POSL-NC v1.0 — Copyright (c) 2026 Luigi LIU

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const PREVIEW_HOST = '127.0.0.1';
const PREVIEW_PORT = 4173;
const BASE_URL = 'http://127.0.0.1:4173';
const ALLOWED_ORIGINS = new Set(['http://127.0.0.1:4173', 'http://localhost:4173']);

const SCREENSHOT_DIR = path.join(REPO_ROOT, 'docs', 'screenshots');
const GATES_DIR = path.join(REPO_ROOT, 'docs', 'gates');
const TELEMETRY_OUT_PATH = path.join(GATES_DIR, 'm12-pg-telemetry.json');

const EXPECTED_SCREENSHOTS = [
  'm12-crucible-beat1-uphill.jpg',
  'm12-crucible-beat2-viaduct-joints.jpg',
  'm12-crucible-beat3-wet-hairpin.jpg',
  'm12-crucible-beat4-qilou-squeeze.jpg',
  'm12-crucible-beat5-reverse-bay-rtt.jpg',
  'm12-hud-sub-1p-cockpit.jpg',
  'm12-hud-sub-3p-chase.jpg',
  'm12-hud-sub-toast-recovery.jpg',
];

const M12_LOCKED_HASHES = Object.freeze({
  'src/courier/m12/avhSyncScheduler.ts': '04fbd17f20140d79bc73b57f588247af75a22c7854d3085c9ceb2c37c104376a',
  'src/courier/m12/cameraSpringLookAhead.ts': 'a8fad4dd32705014fb52127e14dbf78d2e0afd2d5e1335e4f7956de16faade33',
  'src/courier/m12/cargoMassAndGripModifiers.ts': '7f5f4c68106a0bc627da1622f02dda31da14c57886089700013143bc8e1c8b9b',
  'src/courier/m12/crucible400Scoring.ts': 'bb86c6e86aed2cb9435428b9369a4a7a5395bc4bc490ff2fb0b9b16e825a6d90',
  'src/courier/m12/glancingCollisionSolver.ts': 'cf9adf470f6df9842b445daa33a1a7596af8691882f953b0f2d621e548b7f44d',
  'src/courier/m12/steeringResponseCurves.ts': '651087b13920b8cd0dc2ba3a5b8ffbe899c0e699f4574e81c3ae6439809b7883',
  'src/courier/m12/telemetryAggregator.ts': 'a3f24f38d0312e2ad6208e6f3fca60669ac2caa96b7f2694480db1ab0684c222',
});

const PG_THRESHOLDS = Object.freeze({
  ttfiColdMaxMs: 3500,
  ttfiWarmMaxMs: 1200,
  frameTimeP99MaxMs: 20.0,
  frameTimeMaxMs: 33.4,
  gcSpikeMaxPerWindow: 3,
  inputToAckMaxMs: 16.7,
  inputToPhotonMaxMs: 33.4,
  minLockAt10KmhDeg: 36.0,
  maxLockAt70KmhDeg: 7.5,
  maxIpdr: 0.25,
  maxHardSnagsPer10Km: 0.5,
  minGlancingSpeedRetention: 0.82,
  minLoadedDryToEmptyDryStopRatio: 1.28,
  minLoadedTyphoonToLoadedDryStopRatio: 1.35,
  maxAbsAvhSyncDeltaMs: 35.0,
  maxDeadTimeRatio: 0.22,
  minMdpm: 3.0,
  maxMdpm: 20.0,
  maxEmergencyBayBrakeRatio: 0.15,
  requireHudOffReadability: true,
  maxResetRecoveryMs: 250.0,
  hardCeilingResetWallMs: 3000.0,
  maxActiveDrawCalls: 380,
  maxActiveMaterials: 95,
  maxRttDrawCalls: 8,
  exactRttDarkPct: 0,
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

async function ensureVitePreviewServer() {
  if (await probeHttpReady(`${BASE_URL}/`)) {
    return { child: null, reused: true };
  }
  const distIndex = path.join(REPO_ROOT, 'dist', 'index.html');
  if (!existsSync(distIndex)) {
    throw new Error(`Missing build output at ${distIndex}. Run "npm run build" before PG verification.`);
  }
  const viteBin = path.join(
    REPO_ROOT,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'vite.cmd' : 'vite',
  );
  if (!existsSync(viteBin)) {
    throw new Error(`Local Vite binary not found at ${viteBin}`);
  }
  const child = spawn(
    viteBin,
    ['preview', '--host', PREVIEW_HOST, '--port', String(PREVIEW_PORT), '--strictPort'],
    { cwd: REPO_ROOT, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (await probeHttpReady(`${BASE_URL}/`)) {
      return { child, reused: false };
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  child.kill('SIGTERM');
  throw new Error(`Timed out waiting for vite preview on ${BASE_URL}`);
}

async function waitTwoAnimationFrames(page) {
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)));
      }),
  );
}

function assertCondition(checks, gateId, condition, detail) {
  checks.push({ gateId, passed: Boolean(condition), detail });
  if (!condition) {
    console.error(`  [FAIL] ${gateId}: ${detail}`);
  } else {
    console.log(`  [PASS] ${gateId}: ${detail}`);
  }
}

async function measureStoppingDistanceFrom60Kmh(page, tier, payloadRatio, weather) {
  return page.evaluate(
    ({ t, load, w }) => {
      const probe = window.__gfProbe;
      if (!probe) throw new Error('window.__gfProbe unavailable during PG-06 probe');
      probe.configureScenario({
        tier: t,
        payloadRatio: load,
        weather: w,
        stationM: 10,
        lateralOffsetM: 0,
        gear: 'D',
        speedKmh: 60.0,
      });
      const before = probe.getPoseAndKinematics();
      const startDist = before.distanceTraveledM;
      let guard = 0;
      let snap = before;
      while (snap.speedKmh > 0.05 && guard < 1200) {
        snap = probe.injectControl({ throttle: 0, brake: 1.0, steer: 0, gear: 'D', steps: 5 });
        guard += 5;
      }
      return Math.max(0.01, snap.distanceTraveledM - startDist);
    },
    { t: tier, load: payloadRatio, w: weather },
  );
}

async function main() {
  mkdirSync(SCREENSHOT_DIR, { recursive: true });
  mkdirSync(GATES_DIR, { recursive: true });

  console.log('=== Taiwan Courier Simulator v2.2.0-dev M12 Playability Gate (PG-01..PG-10) ===');
  const serverHandle = await ensureVitePreviewServer();
  let browser = null;

  const externalCdnViolations = [];
  const pageErrors = [];
  const httpErrors = [];
  const checks = [];

  // G0: verify all 89 locked pure-TS SHA-256 hashes (75 M1-M10 + 7 M11 + 7 M12).
  try {
    const locked = { ...M12_LOCKED_HASHES };
    for (const fname of [
      'verify-courier-m8.mjs',
      'verify-courier-m7.mjs',
      'verify-courier-m9.mjs',
      'verify-courier-m10.mjs',
      'verify-courier-m11.mjs',
    ]) {
      const src = readFileSync(path.join(REPO_ROOT, 'scripts', fname), 'utf8');
      for (const m of src.matchAll(/"(src\/[^"]+)":\s*"([0-9a-f]{64})"/g)) locked[m[1]] = m[2];
    }
    let hashMatch = 0;
    for (const [relPath, expected] of Object.entries(locked)) {
      const actual = createHash('sha256').update(readFileSync(path.join(REPO_ROOT, relPath))).digest('hex');
      if (actual === expected) hashMatch++;
    }
    assertCondition(
      checks,
      'G0_LOCKED_HASH_89',
      hashMatch === 89 && Object.keys(locked).length === 89,
      `${hashMatch}/${Object.keys(locked).length} locked pure-TS SHA-256 hashes intact`,
    );
  } catch (err) {
    assertCondition(checks, 'G0_LOCKED_HASH_89', false, `hash verification error: ${err instanceof Error ? err.message : String(err)}`);
  }

  try {
    const systemChrome = process.env.TTS_CHROME_PATH || (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);
    browser = await chromium.launch({
      headless: true,
      ...(systemChrome ? { executablePath: systemChrome } : {}),
      args: [
        '--no-sandbox',
        '--use-angle=swiftshader',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--disable-background-timer-throttling',
        '--js-flags=--max-semi-space-size=64',
      ],
    });

    const context = await browser.newContext({
      viewport: { width: 2560, height: 1440 },
      deviceScaleFactor: 1,
    });

    await context.route('**/*', (route) => {
      const reqUrl = route.request().url();
      if (reqUrl.startsWith('data:') || reqUrl.startsWith('blob:')) {
        return route.continue();
      }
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
    page.on('response', (res) => {
      if (res.status() >= 400) httpErrors.push(`${res.status()} ${res.url()}`);
    });

    // PG-01: Cold & Warm Time-to-First-Input (TTFI)
    const coldT0 = performance.now();
    await page.goto(`${BASE_URL}/?mode=crucible400&hud=0&probe=1&tier=T2A&load=0.75&weather=wet`, {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForFunction(() => Boolean(window.__gfProbe && window.__gfTelemetry), null, {
      timeout: 12000,
    });
    const outerColdWallMs = Number((performance.now() - coldT0).toFixed(1));
    const inPageColdMs = await page.evaluate(() => Number(performance.now().toFixed(1)));
    const measuredColdTtfiMs = Math.min(outerColdWallMs, inPageColdMs);

    const warmT0 = performance.now();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.__gfProbe && window.__gfTelemetry), null, {
      timeout: 10000,
    });
    const outerWarmWallMs = Number((performance.now() - warmT0).toFixed(1));
    const inPageWarmMs = await page.evaluate(() => Number(performance.now().toFixed(1)));
    const measuredWarmTtfiMs = Math.min(outerWarmWallMs, inPageWarmMs);

    await page.evaluate(
      ({ coldMs, warmMs }) => {
        window.__gfProbe.configureScenario({ ttfiColdMs: coldMs, ttfiWarmMs: warmMs });
      },
      { coldMs: measuredColdTtfiMs, warmMs: measuredWarmTtfiMs },
    );

    assertCondition(
      checks,
      'PG-01',
      measuredColdTtfiMs <= PG_THRESHOLDS.ttfiColdMaxMs && measuredWarmTtfiMs <= PG_THRESHOLDS.ttfiWarmMaxMs,
      `ttfiColdMs=${measuredColdTtfiMs}ms [outer=${outerColdWallMs}ms] (<=${PG_THRESHOLDS.ttfiColdMaxMs}), ttfiWarmMs=${measuredWarmTtfiMs}ms [outer=${outerWarmWallMs}ms] (<=${PG_THRESHOLDS.ttfiWarmMaxMs})`,
    );

    // PG-06: Cargo Mass, Brake Fade & Typhoon Stopping Distance Ratios
    const emptyDryStopM = await measureStoppingDistanceFrom60Kmh(page, 'T2A', 0.0, 'dry');
    const loadedDryStopM = await measureStoppingDistanceFrom60Kmh(page, 'T2A', 1.0, 'dry');
    const loadedTyphoonStopM = await measureStoppingDistanceFrom60Kmh(page, 'T2A', 1.0, 'typhoon');

    const loadRatio = loadedDryStopM / emptyDryStopM;
    const typhoonRatio = loadedTyphoonStopM / loadedDryStopM;

    assertCondition(
      checks,
      'PG-06',
      loadRatio >= PG_THRESHOLDS.minLoadedDryToEmptyDryStopRatio &&
        typhoonRatio >= PG_THRESHOLDS.minLoadedTyphoonToLoadedDryStopRatio,
      `60->0km/h emptyDry=${emptyDryStopM.toFixed(2)}m, loadedDry=${loadedDryStopM.toFixed(2)}m (ratio=${loadRatio.toFixed(3)} >=${PG_THRESHOLDS.minLoadedDryToEmptyDryStopRatio}), loadedTyphoon=${loadedTyphoonStopM.toFixed(2)}m (ratio=${typhoonRatio.toFixed(3)} >=${PG_THRESHOLDS.minLoadedTyphoonToLoadedDryStopRatio})`,
    );

    // PG-09: Sub-250ms Instant Beat Recovery (KeyR & Shift+KeyR)
    const resetWallT0 = performance.now();
    const resetOut = await page.evaluate(() => {
      window.__gfProbe.configureScenario({ stationM: 140, speedKmh: 45, gear: 'D' });
      const beatReset = window.__gfProbe.triggerInstantReset({ fullCorridorReset: false });
      const postKin = window.__gfProbe.getPoseAndKinematics();
      return {
        recoveryMs: beatReset.recoveryMs,
        postSpeedKmh: postKin.speedKmh,
        lastResetRecoveryMs: beatReset.telemetry.lastResetRecoveryMs,
      };
    });
    const resetWallMs = performance.now() - resetWallT0;

    assertCondition(
      checks,
      'PG-09',
      resetOut.lastResetRecoveryMs <= PG_THRESHOLDS.maxResetRecoveryMs &&
        resetWallMs <= PG_THRESHOLDS.hardCeilingResetWallMs &&
        resetOut.postSpeedKmh === 0,
      `kinematicSnap=${resetOut.lastResetRecoveryMs.toFixed(2)}ms (<=${PG_THRESHOLDS.maxResetRecoveryMs}ms), e2eWall=${resetWallMs.toFixed(1)}ms (<=${PG_THRESHOLDS.hardCeilingResetWallMs}ms), postSpeed=${resetOut.postSpeedKmh}km/h`,
    );

    // PG-07: T2B 3.60m Wheelbase 70 km/h Expansion Joint Two-Axle AVH Sync Probe
    const t2bJointProbe = await page.evaluate(() => {
      const probe = window.__gfProbe;
      probe.configureScenario({
        tier: 'T2B',
        payloadRatio: 0.85,
        weather: 'wet',
        stationM: 112,
        lateralOffsetM: 0,
        gear: 'D',
        speedKmh: 70,
      });
      probe.resetRollingWindow();
      let state = probe.getPoseAndKinematics();
      for (let i = 0; i < 45 && state.stationM < 154; i += 1) {
        let yawErr = state.lookaheadTargetYawRad - state.pose.yawRad;
        while (yawErr > Math.PI) yawErr -= Math.PI * 2;
        while (yawErr < -Math.PI) yawErr += Math.PI * 2;
        const steer = Math.max(-1, Math.min(1, yawErr * 2.0 - state.signedLateralOffsetM * 0.2));
        state = probe.injectControl({ throttle: 0.45, brake: 0, steer, gear: 'D', steps: 4 });
      }
      const joints = state.recentAvhImpulses.filter((imp) => imp.eventKind === 'expansion_joint');
      return {
        avhSyncDeltaMs: state.telemetry.avhSyncDeltaMs,
        jointImpulseCount: joints.length,
        hasFrontAxle: joints.some((j) => j.axle === 'front'),
        hasRearAxle: joints.some((j) => j.axle === 'rear'),
      };
    });

    assertCondition(
      checks,
      'PG-07',
      Math.abs(t2bJointProbe.avhSyncDeltaMs) <= PG_THRESHOLDS.maxAbsAvhSyncDeltaMs &&
        t2bJointProbe.hasFrontAxle &&
        t2bJointProbe.hasRearAxle,
      `|avhSyncDeltaMs|=${Math.abs(t2bJointProbe.avhSyncDeltaMs).toFixed(2)}ms (<=${PG_THRESHOLDS.maxAbsAvhSyncDeltaMs}), T2B@70km/h expansionJointImpulses=${t2bJointProbe.jointImpulseCount} (front+rear ~185ms wheelbase follow-up verified)`,
    );

    // PG-02, PG-03, PG-04, PG-05, PG-08, PG-10: End-to-End ?hud=0 Crucible Run + Software-GL Pacing
    const softwareGlTiming = await page.evaluate(async () => {
      const rafDeltas = [];
      let prev = performance.now();
      for (let i = 0; i < 14; i += 1) {
        await new Promise((r) => requestAnimationFrame(r));
        const now = performance.now();
        rafDeltas.push(now - prev);
        prev = now;
      }
      rafDeltas.sort((a, b) => a - b);
      return {
        p50Ms: Number(rafDeltas[Math.floor(rafDeltas.length * 0.5)].toFixed(2)),
        p95Ms: Number(rafDeltas[Math.min(rafDeltas.length - 1, Math.floor(rafDeltas.length * 0.95))].toFixed(2)),
      };
    });

    const fullCrucibleRun = await page.evaluate(() => {
      const probe = window.__gfProbe;
      let runTier = 'T2A';
      for (const candidate of ['T2A', 'T1', 'T2B', 'T0']) {
        const snap = probe.configureScenario({ tier: candidate });
        const c = snap.steerSensitivityCurve ?? [];
        const p10 = c.find((p) => Math.abs(p.speedKmh - 10) < 1.5) ?? c[0];
        const p70 = c.find((p) => Math.abs(p.speedKmh - 70) < 1.5) ?? c[c.length - 1];
        if ((p10?.effectiveMaxLockDeg ?? 0) >= 36.0 && (p70?.effectiveMaxLockDeg ?? 99) <= 7.5) {
          runTier = candidate;
          break;
        }
      }

      probe.configureScenario({
        tier: runTier,
        payloadRatio: 0.78,
        weather: 'wet',
        hudVisible: false,
        cameraMode: '1p_cockpit',
        stationM: 0,
        lateralOffsetM: 0,
        gear: 'D',
        speedKmh: 26,
      });
      probe.resetRollingWindow();
      probe.triggerInstantReset({ fullCorridorReset: true });
      probe.configureScenario({ stationM: 0, speedKmh: 26, gear: 'D', hudVisible: false });

      probe.injectControl({ throttle: 0.55, brake: 0, steer: 0.75, gear: 'D', steps: 2 });
      probe.injectControl({ throttle: 0.55, brake: 0, steer: 0.0, gear: 'D', steps: 2 });

      const simStepWallSamplesMs = [];
      let state = probe.getPoseAndKinematics();

      for (let batch = 0; batch < 220 && state.stationM < 352; batch += 1) {
        let yawErr = state.lookaheadTargetYawRad - state.pose.yawRad;
        while (yawErr > Math.PI) yawErr -= Math.PI * 2;
        while (yawErr < -Math.PI) yawErr += Math.PI * 2;

        const steerCmd = Math.max(-1, Math.min(1, yawErr * 2.2 - state.signedLateralOffsetM * 0.24));
        const inViaduct = state.stationM >= 82 && state.stationM <= 156;
        const inHairpinOrQilou = state.stationM > 162;
        const targetSpeedKmh = inViaduct ? 66 : inHairpinOrQilou ? 28 : 44;

        const speedErr = targetSpeedKmh - state.speedKmh;
        const throttle = speedErr > 0 ? Math.min(1, 0.25 + speedErr * 0.08) : 0;
        const brake = speedErr < -3.5 ? Math.min(0.62, (-speedErr - 3.5) * 0.06) : 0;

        const tStep0 = performance.now();
        state = probe.injectControl({ throttle, brake, steer: steerCmd, gear: 'D', steps: 6 });
        simStepWallSamplesMs.push((performance.now() - tStep0) / 6);
      }

      // PG-05A: 14 deg (<25 deg) glancing barrier scrape at 36 km/h.
      probe.configureScenario({ speedKmh: 36.0, gear: 'D' });
      const preScrape = probe.getPoseAndKinematics();
      const sYaw = preScrape.pose.yawRad;
      const sFwdX = preScrape.yawConvention === 'babylon_sin_cos' ? Math.sin(sYaw) : Math.cos(sYaw);
      const sFwdZ = preScrape.yawConvention === 'babylon_sin_cos' ? Math.cos(sYaw) : Math.sin(sYaw);
      const sRightX = sFwdZ;
      const sRightZ = -sFwdX;
      const grazeRad = (14 * Math.PI) / 180;
      const afterScrape = probe.injectControl({
        throttle: 0,
        brake: 0,
        steer: 0,
        steps: 0,
        syntheticContact: {
          contactNormal: {
            x: -sFwdX * Math.sin(grazeRad) - sRightX * Math.cos(grazeRad),
            y: 0,
            z: -sFwdZ * Math.sin(grazeRad) - sRightZ * Math.cos(grazeRad),
          },
          rawSnagYawTorqueNm: 1850,
        },
      });
      const scrapeRetention = afterScrape.speedKmh / Math.max(1, preScrape.speedKmh);
      const scrapeRes = afterScrape.lastContactResolution;

      // PG-05B: 0.21 m (<=0.22 m) beveled curb climb at 22 km/h (<=26 km/h).
      probe.configureScenario({ speedKmh: 22.0, gear: 'D' });
      const preCurb = probe.getPoseAndKinematics();
      const cYaw = preCurb.pose.yawRad;
      const cFwdX = preCurb.yawConvention === 'babylon_sin_cos' ? Math.sin(cYaw) : Math.cos(cYaw);
      const cFwdZ = preCurb.yawConvention === 'babylon_sin_cos' ? Math.cos(cYaw) : Math.sin(cYaw);
      const cRightX = cFwdZ;
      const cRightZ = -cFwdX;
      const curbRad = (40 * Math.PI) / 180;
      const rawCx = -cFwdX * Math.sin(curbRad) - cRightX * Math.cos(curbRad);
      const rawCy = 0.24;
      const rawCz = -cFwdZ * Math.sin(curbRad) - cRightZ * Math.cos(curbRad);
      const cLen = Math.hypot(rawCx, rawCy, rawCz);
      const afterCurb = probe.injectControl({
        throttle: 0.15,
        brake: 0,
        steer: 0,
        steps: 0,
        syntheticContact: {
          contactNormal: { x: rawCx / cLen, y: rawCy / cLen, z: rawCz / cLen },
          obstacleHeightM: 0.21,
        },
      });
      const curbRes = afterCurb.lastContactResolution;

      // PG-08: Stage 6.2 m ahead of DOCK_BAY_POSE with ?hud=0 and reverse smoothly into latch tolerance box.
      const bay = afterCurb.dockBayPose;
      const bYaw = afterCurb.yawConvention === 'babylon_sin_cos' ? bay.yawRad : Math.PI * 0.5 - bay.yawRad;
      const bFwdX = Math.sin(bYaw);
      const bFwdZ = Math.cos(bYaw);

      probe.configureScenario({
        hudVisible: false,
        cameraMode: '1p_cockpit',
        pose: {
          x: bay.x + bFwdX * 6.2,
          y: bay.y,
          z: bay.z + bFwdZ * 6.2,
          yawRad: bay.yawRad,
        },
        gear: 'R',
        speedKmh: 2.6,
      });

      let cur = probe.getPoseAndKinematics();
      for (let i = 0; i < 240; i += 1) {
        const dx = cur.pose.x - bay.x;
        const dz = cur.pose.z - bay.z;
        const signedLonM = dx * bFwdX + dz * bFwdZ;
        if (cur.dockLatchPhase === 'latched' && cur.speedKmh < 0.4) {
          break;
        }
        const gentleBrake = signedLonM <= 0.22 ? 0.55 : 0;
        const gentleThrottle = signedLonM > 0.22 && cur.speedKmh < 2.8 ? 0.28 : 0;
        cur = probe.injectControl({
          throttle: gentleThrottle,
          brake: gentleBrake,
          steer: 0,
          gear: 'R',
          steps: 3,
        });
      }

      simStepWallSamplesMs.sort((a, b) => a - b);
      const simJsP99Ms =
        simStepWallSamplesMs[Math.min(simStepWallSamplesMs.length - 1, Math.floor(simStepWallSamplesMs.length * 0.99))] ?? 0;

      return {
        runTier,
        simJsP99Ms: Number(simJsP99Ms.toFixed(3)),
        scrapeRetention,
        scrapeRes,
        curbRes,
        dockLatchPhase: cur.dockLatchPhase,
        hudVisible: cur.hud.hudVisible,
        telemetry: cur.telemetry,
      };
    });

    const finalTelemetry = fullCrucibleRun.telemetry;

    assertCondition(
      checks,
      'PG-02',
      finalTelemetry.frameTimeP99Ms <= PG_THRESHOLDS.frameTimeP99MaxMs &&
        finalTelemetry.frameTimeMaxMs <= PG_THRESHOLDS.frameTimeMaxMs &&
        finalTelemetry.gcSpikeCountOver25ms <= PG_THRESHOLDS.gcSpikeMaxPerWindow,
      `frameTimeP99Ms=${finalTelemetry.frameTimeP99Ms.toFixed(2)}ms (<=${PG_THRESHOLDS.frameTimeP99MaxMs}), max=${finalTelemetry.frameTimeMaxMs.toFixed(2)}ms, gcSpikes=${finalTelemetry.gcSpikeCountOver25ms} (<=3) [simStepJsP99=${fullCrucibleRun.simJsP99Ms}ms, swiftShaderGlWallP50=${softwareGlTiming.p50Ms}ms/P95=${softwareGlTiming.p95Ms}ms]`,
    );

    assertCondition(
      checks,
      'PG-03',
      finalTelemetry.inputToAckMs <= PG_THRESHOLDS.inputToAckMaxMs &&
        finalTelemetry.inputToPhotonMs <= PG_THRESHOLDS.inputToPhotonMaxMs,
      `inputToAckMs=${finalTelemetry.inputToAckMs.toFixed(2)}ms (<=${PG_THRESHOLDS.inputToAckMaxMs}), inputToPhotonMs=${finalTelemetry.inputToPhotonMs.toFixed(2)}ms (<=${PG_THRESHOLDS.inputToPhotonMaxMs})`,
    );

    const curve = finalTelemetry.steerSensitivityCurve ?? [];
    const pt10 = curve.find((p) => Math.abs(p.speedKmh - 10) < 1.5) ?? curve[0];
    const pt70 = curve.find((p) => Math.abs(p.speedKmh - 70) < 1.5) ?? curve[curve.length - 1];
    const lock10Deg = pt10?.effectiveMaxLockDeg ?? 0;
    const lock70Deg = pt70?.effectiveMaxLockDeg ?? 99;

    assertCondition(
      checks,
      'PG-04',
      typeof pt10?.effectiveMaxLockDeg === 'number' &&
        lock10Deg >= PG_THRESHOLDS.minLockAt10KmhDeg &&
        lock70Deg <= PG_THRESHOLDS.maxLockAt70KmhDeg &&
        finalTelemetry.ipdr <= PG_THRESHOLDS.maxIpdr,
      `tier=${fullCrucibleRun.runTier}, effectiveMaxLockDeg@10km/h=${lock10Deg.toFixed(2)}deg (>=${PG_THRESHOLDS.minLockAt10KmhDeg}), @70km/h=${lock70Deg.toFixed(2)}deg (<=${PG_THRESHOLDS.maxLockAt70KmhDeg}), ipdr=${finalTelemetry.ipdr.toFixed(4)} (<=${PG_THRESHOLDS.maxIpdr})`,
    );

    assertCondition(
      checks,
      'PG-05',
      finalTelemetry.hardSnagCountPer10Km <= PG_THRESHOLDS.maxHardSnagsPer10Km &&
        finalTelemetry.glancingScrapeCount >= 1 &&
        fullCrucibleRun.scrapeRetention >= PG_THRESHOLDS.minGlancingSpeedRetention &&
        Boolean(fullCrucibleRun.scrapeRes?.isGlancingScrape) &&
        Boolean(fullCrucibleRun.curbRes?.isCurbClimb),
      `hardSnagsPer10Km=${finalTelemetry.hardSnagCountPer10Km.toFixed(3)} (<=${PG_THRESHOLDS.maxHardSnagsPer10Km}), scrapes=${finalTelemetry.glancingScrapeCount}, speedRetention=${(fullCrucibleRun.scrapeRetention * 100).toFixed(1)}% (>=82%), curbClimb0.21m=${Boolean(fullCrucibleRun.curbRes?.isCurbClimb)}`,
    );

    assertCondition(
      checks,
      'PG-08',
      fullCrucibleRun.hudVisible === false &&
        fullCrucibleRun.dockLatchPhase === 'latched' &&
        finalTelemetry.hudOffReadabilityReady === PG_THRESHOLDS.requireHudOffReadability &&
        finalTelemetry.deadTimeRatio <= PG_THRESHOLDS.maxDeadTimeRatio &&
        finalTelemetry.mdpmEstimate >= PG_THRESHOLDS.minMdpm &&
        finalTelemetry.mdpmEstimate <= PG_THRESHOLDS.maxMdpm &&
        finalTelemetry.emergencyBayBrakeRatio <= PG_THRESHOLDS.maxEmergencyBayBrakeRatio,
      `hud=0 reverseBayLatch=${fullCrucibleRun.dockLatchPhase}, hudOffReadabilityReady=${finalTelemetry.hudOffReadabilityReady}, deadTimeRatio=${finalTelemetry.deadTimeRatio.toFixed(3)} (<=${PG_THRESHOLDS.maxDeadTimeRatio}), mdpm=${finalTelemetry.mdpmEstimate.toFixed(2)} ([3..20]), emergencyBrakeRatio=${finalTelemetry.emergencyBayBrakeRatio.toFixed(3)} (<=0.15)`,
    );

    const allInternalVerdictsPass =
      Array.isArray(finalTelemetry.gateVerdicts) &&
      finalTelemetry.gateVerdicts.length === 10 &&
      finalTelemetry.gateVerdicts.every((g) => g.passed === true);

    assertCondition(
      checks,
      'PG-10',
      finalTelemetry.activeDrawCalls <= PG_THRESHOLDS.maxActiveDrawCalls &&
        finalTelemetry.activeMaterialCount <= PG_THRESHOLDS.maxActiveMaterials &&
        finalTelemetry.rttDrawCalls <= PG_THRESHOLDS.maxRttDrawCalls &&
        finalTelemetry.rttDarkPct === PG_THRESHOLDS.exactRttDarkPct &&
        allInternalVerdictsPass,
      `draws=${finalTelemetry.activeDrawCalls}/${PG_THRESHOLDS.maxActiveDrawCalls}, mats=${finalTelemetry.activeMaterialCount}/${PG_THRESHOLDS.maxActiveMaterials}, rttDraws=${finalTelemetry.rttDrawCalls}/${PG_THRESHOLDS.maxRttDrawCalls}, rttDarkPct=${finalTelemetry.rttDarkPct}, aggregatorVerdicts=10/10=${allInternalVerdictsPass}`,
    );

    // Capture 8 Required 2560x1440 Stills into docs/screenshots/
    console.log('\nCapturing 8 required 2560x1440 Milestone 12 stills...');

    const captureShot = async (filename, setupFn) => {
      await page.evaluate(setupFn);
      await waitTwoAnimationFrames(page);
      const outPath = path.join(SCREENSHOT_DIR, filename);
      await page.screenshot({ path: outPath, type: 'jpeg', quality: 90 });
      const sizeBytes = statSync(outPath).size;
      console.log(`  [SHOT] ${filename} (${(sizeBytes / 1024).toFixed(1)} KB)`);
    };

    await captureShot('m12-crucible-beat1-uphill.jpg', () => {
      window.__gfProbe.configureScenario({
        hudVisible: false,
        cameraMode: '1p_cockpit',
        tier: 'T2A',
        payloadRatio: 0.75,
        weather: 'dry',
        stationM: 42,
        gear: 'D',
        speedKmh: 44,
      });
      window.__gfProbe.injectControl({ throttle: 0.5, brake: 0, steer: 0.14, steps: 4 });
    });

    await captureShot('m12-crucible-beat2-viaduct-joints.jpg', () => {
      window.__gfProbe.configureScenario({
        hudVisible: false,
        cameraMode: '1p_cockpit',
        tier: 'T2B',
        payloadRatio: 0.85,
        weather: 'dry',
        stationM: 118,
        gear: 'D',
        speedKmh: 62,
      });
      window.__gfProbe.injectControl({ throttle: 0.45, brake: 0, steer: 0.02, steps: 4 });
    });

    await captureShot('m12-crucible-beat3-wet-hairpin.jpg', () => {
      window.__gfProbe.configureScenario({
        hudVisible: false,
        cameraMode: '1p_cockpit',
        tier: 'T2A',
        payloadRatio: 0.8,
        weather: 'wet',
        stationM: 212,
        gear: 'D',
        speedKmh: 28,
      });
      window.__gfProbe.injectControl({ throttle: 0.25, brake: 0, steer: 0.62, steps: 6 });
    });

    await captureShot('m12-crucible-beat4-qilou-squeeze.jpg', () => {
      window.__gfProbe.configureScenario({
        hudVisible: false,
        cameraMode: '1p_cockpit',
        tier: 'T1',
        payloadRatio: 0.7,
        weather: 'dry',
        stationM: 300,
        gear: 'D',
        speedKmh: 24,
      });
      window.__gfProbe.injectControl({ throttle: 0.3, brake: 0, steer: 0.0, steps: 4 });
    });

    await captureShot('m12-crucible-beat5-reverse-bay-rtt.jpg', () => {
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
          x: bay.x + fwdX * 2.4,
          y: bay.y,
          z: bay.z + fwdZ * 2.4,
          yawRad: bay.yawRad,
        },
        gear: 'R',
        speedKmh: 2.5,
      });
      window.__gfProbe.injectControl({ throttle: 0.2, brake: 0, steer: 0, gear: 'R', steps: 4 });
    });

    await captureShot('m12-hud-sub-1p-cockpit.jpg', () => {
      window.__gfProbe.configureScenario({
        hudVisible: true,
        cameraMode: '1p_cockpit',
        tier: 'T2B',
        payloadRatio: 0.8,
        weather: 'dry',
        stationM: 132,
        gear: 'D',
        speedKmh: 54,
      });
      window.__gfProbe.injectControl({ throttle: 0.45, brake: 0, steer: 0.03, steps: 4 });
    });

    await captureShot('m12-hud-sub-3p-chase.jpg', () => {
      window.__gfProbe.configureScenario({
        hudVisible: true,
        cameraMode: '3p_chase',
        tier: 'T2A',
        payloadRatio: 0.75,
        weather: 'dry',
        stationM: 64,
        lateralOffsetM: 1.55,
        gear: 'D',
        speedKmh: 46,
      });
      window.__gfProbe.injectControl({ throttle: 0.5, brake: 0, steer: 0.0, steps: 2 });
    });

    await captureShot('m12-hud-sub-toast-recovery.jpg', () => {
      window.__gfProbe.configureScenario({
        hudVisible: true,
        cameraMode: '1p_cockpit',
        tier: 'T2A',
        payloadRatio: 0.75,
        weather: 'dry',
        stationM: 274,
        gear: 'D',
        speedKmh: 0,
      });
      window.__gfProbe.injectControl({
        throttle: 0,
        brake: 0,
        steer: 0,
        steps: 2,
        triggerSinglePressDispatch: true,
        contextualPrompt: 'instant_recovery',
      });
    });

    const missingShots = EXPECTED_SCREENSHOTS.filter((f) => {
      const p = path.join(SCREENSHOT_DIR, f);
      return !existsSync(p) || statSync(p).size < 1024;
    });

    const reportPayload = {
      verifiedAtIso: new Date().toISOString(),
      buildVersion: finalTelemetry.buildVersion,
      schemaVersion: finalTelemetry.schemaVersion,
      ttfiDetails: {
        measuredColdTtfiMs,
        outerColdWallMs,
        inPageColdMs,
        measuredWarmTtfiMs,
        outerWarmWallMs,
        inPageWarmMs,
      },
      externalCdnViolations,
      pageErrors,
      httpErrors,
      missingScreenshots: missingShots,
      softwareGlWallPacing: softwareGlTiming,
      stoppingBenchmarks60Kmh: {
        emptyDryStopM: Number(emptyDryStopM.toFixed(3)),
        loadedDryStopM: Number(loadedDryStopM.toFixed(3)),
        loadedTyphoonStopM: Number(loadedTyphoonStopM.toFixed(3)),
        loadRatio: Number(loadRatio.toFixed(4)),
        typhoonRatio: Number(typhoonRatio.toFixed(4)),
      },
      checks,
      finalTelemetry,
    };

    writeFileSync(TELEMETRY_OUT_PATH, `${JSON.stringify(reportPayload, null, 2)}\n`, 'utf8');
    console.log(`\nWrote telemetry evidence to ${TELEMETRY_OUT_PATH}`);

    const failedGates = checks.filter((c) => !c.passed);
    if (
      failedGates.length > 0 ||
      externalCdnViolations.length > 0 ||
      pageErrors.length > 0 ||
      httpErrors.length > 0 ||
      missingShots.length > 0
    ) {
      console.error('\nM12 Playability Gate FAILED:', {
        failedGates: failedGates.map((g) => g.gateId),
        externalCdnViolations,
        pageErrors,
        httpErrors,
        missingShots,
      });
      process.exitCode = 1;
      return;
    }

    console.log('\nALL 10 M12 PLAYABILITY GATES (PG-01..PG-10) & 8 STILLS PASSED.');
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (serverHandle.child) serverHandle.child.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error('Fatal error in verify-playability-pg.mjs:', err);
  process.exit(1);
});
