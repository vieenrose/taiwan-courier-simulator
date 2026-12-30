#!/usr/bin/env node
/**
 * M19 (v3.4-dev) — East-Taiwan Valley Harvest, Morning Market & School-Lane Express Verification + 10-Still 2560x1440 AA Capture Suite.
 *
 * Gates:
 *   G0_LOCKED_HASHES_136: 136/136 locked SHA-256 hashes (120 m1..m16 + 8 m17 + 8 m18)
 *   G0_M19_PURE_TS_8_NO_INDEX: 8/8 pure-TS src/courier/m19/*.ts (zero index.ts, zero forbidden imports), 8/8 tests/m19/*.test.ts
 *   G0_M19_PBR_MANIFEST_4: 4/4 NB3 M19 PBR plates (12 maps @ 1024 albedo/normal + 512 ORM, OPENGL_PLUS_Y, 12.0 MiB)
 *   G0_ZERO_TOFU_GLYPHS: zero tofu/PUA glyphs in M19 runtime/modules/verify
 *   PERF_STAGE2_COLD_BOOT: stage2ColdMs <= 3200ms
 *   SIM_19_01..06 via window.__tts.m19Aa.runSuite()
 *   PERF_ZERO_GC_600_FRAMES: 600-frame zero-GC soak (heapGrowthMB < 1.0, nanCount === 0)
 *   BUDGET_MATS_TARGET_185: maxMats <= 185 (hard <= 200)
 *   BUDGET_VRAM_TARGET_350: careerEstVram <= 350.0 MB (hard <= 365.0 MB)
 *   BUDGET_DRAWS_1050: maxDraws <= 1050 (hard <= 1100)
 *   BUDGET_UNIFIED_RESIDENCY: unifiedResidentPlates <= 4, m19ResidentPlates <= 2
 *   M19_DUAL_RTT_MIRRORS_1P: S2 (T1 1P cab) & S6 (T0 1P scooter) with darkPct < 35% & draws > 0
 *   M19_LIGHTING_EXPOSURE_FLOOR: S1..S10 meanLum >= 58, brightPct < 1.0%, darkPct < 22%
 *   RUNTIME_ERRORS_ZERO: pageErrors=0, httpErrors=0, cdn=0
 *   10 fresh 2560x1440 stills (`docs/screenshots/m19-aa-01..10-*.jpg`) + `docs/gates/m19-aa-telemetry.json`
 */

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import sharp from 'sharp';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const PREVIEW_HOST = '127.0.0.1';
const PREVIEW_PORT = Number(process.env.M19_PORT || 4199);
const BASE_URL = `http://${PREVIEW_HOST}:${PREVIEW_PORT}`;
const ALLOWED_ORIGINS = new Set([BASE_URL, `http://localhost:${PREVIEW_PORT}`]);

const SCREENSHOT_DIR = path.join(REPO_ROOT, 'docs', 'screenshots');
const GATES_DIR = path.join(REPO_ROOT, 'docs', 'gates');
const TELEMETRY_OUT_PATH = path.join(GATES_DIR, 'm19-aa-telemetry.json');

const LOCKED_M17_HASHES = Object.freeze({
  'src/courier/m17/m17DispatchGrammarAndVerifier.ts': 'ebcce430d26621e34033cb53c677d17cd9f512ced0bb55c417cabf389b85d726',
  'src/courier/m17/m17EastTaiwanMicroclimateFronts.ts': 'a33106511d0e5303d099e714c08ff4210a0f1c05f0271fa7e089deab5444f314',
  'src/courier/m17/m17HarborAuctionColdChain.ts': '366e82578ba410178b651ee75636c5c261eb0c7ca61f995376b77455050defd3',
  'src/courier/m17/m17NightMarketClosureRouter.ts': '7b9f7eef1f7d5806066d7219863711c1c3417593b151e023bd7816ffb6d72f84',
  'src/courier/m17/m17ParcelFragilityAndMoisture.ts': '5147f47e67b04896531633e9299f6fdbe530dab34fa64320bc8c25606a6da6f6',
  'src/courier/m17/m17RivalCourierScooterAi.ts': '6077a081d07544f16b719ed5b9fbebfcc42477977d6447314ea0d14a871a92ce',
  'src/courier/m17/m17ScooterMaintenanceEconomy.ts': 'b2e280116bf23fcea8e9193a359f17f0b0eadac21341fb9db90383e54085b0ce',
  'src/courier/m17/m17TownshipMultiStopShift.ts': '914a9be78a2397cbdd84603d698581c33a947b1e2c399dfc03bc2cf7fe186acc',
});

const LOCKED_M18_HASHES = Object.freeze({
  'src/courier/m18/m18CoastalCoopProxyAndTurnout.ts': '74ddf7a1a037bfe2da1d25d28a81243c36d570b997551f51c9d3f6a9a2ea2cc5',
  'src/courier/m18/m18DispatchGrammarAndVerifier.ts': 'c4b7f499bb4fd57900528c00481a8bc725516caa657f649bdcf261fab79de0db',
  'src/courier/m18/m18FugangFerryCutoff.ts': 'ef36e9d816a863ca1db93e52db7c41892ee46fb65feb64be46814b4c941347c7',
  'src/courier/m18/m18HotSpringHilltownThermal.ts': '2c1722e410ba044a0d7463173c5fd9e8a7f7fa313a20e66f5ee634773cebfd53',
  'src/courier/m18/m18RailFerryShiftLedger.ts': 'bab75092a798590f7c91bfb08dafb1cb9e90a93a43be66a50095074beffb4c5f',
  'src/courier/m18/m18SmartLockerOverflowAndRma.ts': '943d8e41f166d11ae48937de5c0e066d6b6f37065bd7bf643be8a0089e64026d',
  'src/courier/m18/m18TraLevelCrossingController.ts': '55d79bf91888ec4ff31b36ea984eec9b14949b330e45a031f4bcc7ce7e9a6d12',
  'src/courier/m18/m18UnifiedPlateResidencyBudget.ts': '6abd0e02fdf04f44e9c9b10f3eb84e7093f1d7169213c0fd5a9e701fa33f8ae6',
});

const CAPS = Object.freeze({
  maxActiveDraws: 1050,
  hardDraws: 1100,
  targetMats: 185,
  hardMats: 200,
  targetCareerVramMB: 350.0,
  hardCareerVramMB: 365.0,
  maxUnifiedPlates: 4,
  maxM19Plates: 2,
  maxStage2ColdMs: 3200,
  maxHeapGrowthMB: 1.0,
  maxMirrorDarkPct: 35.0,
  minMeanLum: 58.0,
  maxBrightPct: 1.0,
  maxDarkPct: 22.0,
});

function loadM16LockedHashesFromM17Script() {
  const src = readFileSync(path.join(REPO_ROOT, 'scripts/verify-aa-m17.mjs'), 'utf8');
  const m = src.match(/const LOCKED_HASHES = Object\.freeze\((\{[\s\S]*?\})\);/);
  if (!m) throw new Error('Could not parse LOCKED_HASHES from scripts/verify-aa-m17.mjs');
  return JSON.parse(m[1].replace(/,(\s*\})/g, '$1'));
}

function sha256File(rel) {
  return createHash('sha256').update(readFileSync(path.join(REPO_ROOT, rel))).digest('hex');
}

function recordCheck(checks, id, pass, detail) {
  checks.push({ id, pass: Boolean(pass), detail: String(detail ?? '') });
  console.log(`  [${pass ? 'PASS' : 'FAIL'}] ${id}: ${detail}`);
}

function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) reject(new Error(`Server timeout: ${url}`));
        else setTimeout(attempt, 200);
      });
    };
    attempt();
  });
}

async function startVitePreview() {
  const child = spawn(
    path.join(REPO_ROOT, 'node_modules/.bin/vite'),
    ['preview', '--host', PREVIEW_HOST, '--port', String(PREVIEW_PORT), '--strictPort'],
    { cwd: REPO_ROOT, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  await waitForServer(BASE_URL);
  return child;
}

async function waitRaf(page, frames = 6) {
  await page.evaluate(
    (n) =>
      new Promise((resolve) => {
        let count = 0;
        const step = () => {
          window.__tts?.scene?.render?.();
          count += 1;
          if (count >= n) resolve();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    frames,
  );
}

async function analyzeJpegStats(filePath) {
  const { data, info } = await sharp(filePath).raw().toBuffer({ resolveWithObject: true });
  const pixels = info.width * info.height;
  let sum = 0;
  let sumSq = 0;
  let bright = 0;
  let dark = 0;
  const ch = info.channels;
  for (let i = 0; i < data.length; i += ch) {
    const lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    sum += lum;
    sumSq += lum * lum;
    if (lum >= 250) bright += 1;
    if (lum <= 12) dark += 1;
  }
  const meanLum = sum / pixels;
  const stdLum = Math.sqrt(Math.max(0, sumSq / pixels - meanLum * meanLum));
  return {
    width: info.width,
    height: info.height,
    bytes: statSync(filePath).size,
    meanLum: Number(meanLum.toFixed(2)),
    stdLum: Number(stdLum.toFixed(2)),
    brightPct: Number(((bright / pixels) * 100).toFixed(3)),
    darkPct: Number(((dark / pixels) * 100).toFixed(3)),
  };
}

function scanForbiddenGlyphs(relPath) {
  const text = readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
  const bad = [];
  for (let i = 0; i < text.length; i += 1) {
    const cp = text.charCodeAt(i);
    if (cp === 0xfffd || (cp >= 0xe000 && cp <= 0xf8ff)) {
      bad.push(`${relPath}:${i}:0x${cp.toString(16)}`);
    }
  }
  return bad;
}

const M19_ROUTE_STOPS = [
  { town: '富里鄉', name: '六十石山竹田管制站 (單向上山)' },
  { town: '富里鄉', name: '金針山莊冷鏈產地集貨點' },
  { town: '瑞穗鄉', name: '縱谷農聯集配預冷庫 (4°C/12°C)' },
  { town: '玉穗早市', name: '玉穗早市商行 08號鮮果攤 COD' },
  { town: '玉穗國小', name: '花東學區安心站 · 守衛室推車簽收' },
  { town: '縣道193', name: '鶴岡文旦果園避車點 (水圳路肩)' },
  { town: '花東縱谷', name: '農會總站幹線交班結算' },
];

const SHOTS = [
  {
    stillId: 1,
    filename: 'm19-aa-01-liushishi-daylily-switchback-t1-3p.jpg',
    anchorZone: 'dawu',
    regime: 'CLEAR_NOON',
    todHours: 9.25,
    wetness: 0.04,
    rain: 0,
    hook: 'mountain_morning',
    tier: 'TIER_1_COMPACT_VAN',
    tierLabel: 'T1 小貨車',
    mode: '3p_truck',
    truckPose: { lx: -1.45, lz: 11.4, yaw: 0.05, speed: 22 },
    camLocal: { cx: -3.45, cy: 3.05, cz: 2.4, tx: 1.05, ty: 2.15, tz: 21.0, fov: 0.94 },
    activeStopIdx: 0,
    hideBottomPill: false,
    speedKmh: 22,
    gearLabel: 'D2',
    navHighway: '台9線',
    navDist: '0.6 km',
    navLabel: '六十石山產業道路 · 單向上山管制',
    navEta: 'ETA 09:24',
    badge: '六十石山花季單向上山 · 08:00-17:00 管制',
    badgeSub: '11% 髮夾彎坡道｜新鮮金針冷鏈溫控 4.0°C · 煞車正常',
  },
  {
    stillId: 2,
    filename: 'm19-aa-02-liushishi-checkpoint-embankment-1p.jpg',
    anchorZone: 'dawu',
    regime: 'CLEAR_NOON',
    todHours: 9.5,
    wetness: 0.04,
    rain: 0,
    hook: 'mountain_cab_1p',
    tier: 'TIER_1_COMPACT_VAN',
    tierLabel: 'T1 小貨車',
    mode: '1p_cab',
    truckPose: { lx: -1.35, lz: 9.2, yaw: 0.03, speed: 18 },
    activeStopIdx: 1,
    hideBottomPill: true,
    speedKmh: 18,
    gearLabel: 'D1',
    navHighway: '台9線',
    navDist: '0.1 km',
    navLabel: '竹田第 1 管制站 · 金針山莊冷鏈',
    navEta: 'ETA 09:32',
    auditMirrors: ['m4_leftMirrorRtt', 'm4_rightMirrorRtt'],
    badge: '竹田管制站檢核通過 · 煞車溫度 86°C 安全',
    badgeSub: '花季單向上山確認｜玄武岩坡道注意落石與側傾',
  },
  {
    stillId: 3,
    filename: 'm19-aa-03-agricoop-precool-dock-t2b-3p.jpg',
    anchorZone: 'dawu',
    regime: 'CLEAR_NOON',
    todHours: 10.75,
    wetness: 0.08,
    rain: 0,
    hook: 'valley_bright',
    tier: 'TIER_2B_REEFER_DUAL',
    tierLabel: 'T2B 冷鏈',
    mode: '3p_truck',
    truckPose: { lx: -2.4, lz: 15.6, yaw: Math.PI - 0.14, speed: 0 },
    camLocal: { cx: -2.3, cy: 2.85, cz: 2.0, tx: 2.3, ty: 2.38, tz: 19.6, fov: 0.96 },
    activeStopIdx: 2,
    hideBottomPill: false,
    speedKmh: 0,
    gearLabel: 'R',
    navHighway: '台9線',
    navDist: '0.0 km',
    navLabel: '縱谷農聯集配 · 花東農會預冷集貨站',
    navEta: '準點報到',
    badge: '農會預冷集貨站 · 多溫層棧板裝車中',
    badgeSub: '預冷庫A 4.0°C 金針 ｜ 蔬果庫B 12.0°C 鶴岡文旦 · 舞鶴茗茶',
  },
  {
    stillId: 4,
    filename: 'm19-aa-04-agricoop-batch-scanner-1p.jpg',
    anchorZone: 'dawu',
    regime: 'CLEAR_NOON',
    todHours: 11.0,
    wetness: 0.06,
    rain: 0,
    hook: 'dock_pda_1p',
    tier: 'TIER_2B_REEFER_DUAL',
    tierLabel: 'T2B 冷鏈',
    mode: '1p_pda',
    truckPose: { lx: -4.2, lz: 14.5, yaw: Math.PI - 0.12, speed: 0 },
    camLocal: { cx: -0.04, cy: 1.43, cz: 1.24, tx: 0.0, ty: 1.41, tz: 2.24, fov: 0.78 },
    activeStopIdx: 2,
    hideBottomPill: true,
    speedKmh: 0,
    gearLabel: 'P/N',
    navHighway: '台9線',
    navDist: '0.0 km',
    navLabel: '縱谷農聯集配 · 產銷履歷批次掃描',
    navEta: '裝車核銷中',
    badge: '產銷履歷批次掃描完成 · 隔溫門鎖定',
    badgeSub: '4°C 金針 8箱 · 12°C 鶴岡文旦 6箱 · 後軸配重 51% 達標',
  },
  {
    stillId: 5,
    filename: 'm19-aa-05-morning-market-alley-scooter-3p.jpg',
    anchorZone: 'taimali',
    regime: 'PACIFIC_DAWN',
    todHours: 6.83,
    wetness: 0.42,
    rain: 0,
    hook: 'market_golden_morning',
    tier: 'TIER_0_SCOOTER_125',
    tierLabel: 'T0 機車',
    mode: '3p_scooter',
    scooterPose: { lx: -0.25, lz: 10.6, localYaw: 0.02, leanDeg: 1.5, forkSteerDeg: -2, speedKmh: 10, ticker: '玉穗早市商行 · 08:30 行人管制倒數' },
    camLocal: { cx: -1.75, cy: 1.88, cz: 4.8, tx: 0.25, ty: 1.48, tz: 17.6, fov: 0.94 },
    activeStopIdx: 3,
    hideBottomPill: false,
    speedKmh: 10,
    gearLabel: '低速',
    navHighway: '早市巷',
    navDist: '0.1 km',
    navLabel: '玉穗早市商行 · 08號鮮果攤 COD',
    navEta: '08:30 封街',
    badge: '玉穗早市慢行 10 km/h · 08:30 行人徒步倒數',
    badgeSub: '限速 <= 12 km/h 禮讓買菜人潮｜藍白紅白帆布棚下濕滑注意',
  },
  {
    stillId: 6,
    filename: 'm19-aa-06-morning-market-stall-cod-1p.jpg',
    anchorZone: 'taimali',
    regime: 'PACIFIC_DAWN',
    todHours: 7.08,
    wetness: 0.44,
    rain: 0,
    hook: 'market_golden_morning',
    tier: 'TIER_0_SCOOTER_125',
    tierLabel: 'T0 機車',
    mode: '1p_scooter',
    scooterPose: { lx: 0.35, lz: 9.8, localYaw: 0.14, leanDeg: 1.0, forkSteerDeg: 4, speedKmh: 8, ticker: '08號鮮果攤 · 攤位貨到付款簽收 COD' },
    activeStopIdx: 3,
    hideBottomPill: true,
    speedKmh: 8,
    gearLabel: '低速',
    navHighway: '早市巷',
    navDist: '15 m',
    navLabel: '玉穗早市 08號鮮果攤 · 攤位簽收',
    navEta: 'COD 核對',
    auditMirrors: ['mirror_rtt_L', 'mirror_rtt_R'],
    badge: '08號鮮果攤到點 · 攤位 COD 簽收 NT$1,480',
    badgeSub: '早市熟客連勝小費 +NT$250｜雙後視鏡淨空安全停靠',
  },
  {
    stillId: 7,
    filename: 'm19-aa-07-school-lane-fluorescent-cutoff-t2a-3p.jpg',
    anchorZone: 'taimali',
    regime: 'CLEAR_NOON',
    todHours: 7.42,
    wetness: 0.12,
    rain: 0,
    hook: 'school_morning',
    tier: 'TIER_2A_BOX_3T5',
    tierLabel: 'T2A 3.5t',
    mode: '3p_truck',
    truckPose: { lx: -3.55, lz: 10.4, yaw: 0.02, speed: 0, hazard: true },
    camLocal: { cx: -0.35, cy: 2.48, cz: 2.0, tx: 0.25, ty: 1.78, tz: 18.6, fov: 0.94 },
    activeStopIdx: 4,
    hideBottomPill: false,
    speedKmh: 0,
    gearLabel: 'P/N',
    navHighway: '通學巷',
    navDist: '60 m',
    navLabel: '花東學區安心站 · 玉穗國小通學區',
    navEta: '07:20-08:00 禁行',
    badge: '通學巷時段禁行啟動 · 停靠接送緩衝區卸貨',
    badgeSub: '螢光黃通學區 速限 30｜改用折疊推車步行 60m 至校門守衛室',
  },
  {
    stillId: 8,
    filename: 'm19-aa-08-school-guardhouse-handtruck-1p.jpg',
    anchorZone: 'taimali',
    regime: 'CLEAR_NOON',
    todHours: 7.53,
    wetness: 0.10,
    rain: 0,
    hook: 'school_morning',
    tier: 'TIER_2A_BOX_3T5',
    tierLabel: '步行推車',
    mode: '1p_pda',
    truckPose: { lx: -5.2, lz: 2.0, yaw: 0.02, speed: 0, hazard: true },
    camLocal: { cx: -0.06, cy: 1.48, cz: 5.44, tx: 0.28, ty: 1.78, tz: 13.4, fov: 0.86 },
    activeStopIdx: 4,
    hideBottomPill: true,
    speedKmh: 4,
    gearLabel: '步行',
    navHighway: '通學巷',
    navDist: '12 m',
    navLabel: '玉穗國小校門守衛室 · 推車免罰配送',
    navEta: '安全模範 +500',
    badge: '步行推車免罰通關 · 前往校門守衛室簽核',
    badgeSub: '禮讓綠斑馬與導護志工｜零違規達成安全模範司機獎金 +NT$500',
  },
  {
    stillId: 9,
    filename: 'm19-aa-09-county193-agricart-yield-t2a-3p.jpg',
    anchorZone: 'dawu',
    regime: 'CLEAR_NOON',
    todHours: 15.83,
    wetness: 0.04,
    rain: 0,
    hook: 'county193_afternoon',
    tier: 'TIER_2A_BOX_3T5',
    tierLabel: 'T2A 3.5t',
    mode: '3p_truck',
    truckPose: { lx: -4.35, lz: 12.2, yaw: 0.04, speed: 0, hazard: true },
    camLocal: { cx: -1.65, cy: 2.68, cz: 2.8, tx: 0.75, ty: 1.58, tz: 20.4, fov: 0.94 },
    activeStopIdx: 5,
    hideBottomPill: false,
    speedKmh: 0,
    gearLabel: 'P/N',
    navHighway: '縣193',
    navDist: '1.8 km',
    navLabel: '縣道193 鶴岡文旦果園 · 農機避車點',
    navEta: 'ETA 16:08',
    badge: '縣道193 避車點禮讓 · 對向農用搬運車會車中',
    badgeSub: '遠離右側水圳路肩｜側向加速度 0.12g · 鶴岡文旦零碰傷',
  },
  {
    stillId: 10,
    filename: 'm19-aa-10-valley-harvest-settlement-sunset-3p.jpg',
    anchorZone: 'dawu',
    regime: 'PACIFIC_DAWN',
    todHours: 17.25,
    wetness: 0.04,
    rain: 0,
    hook: 'valley_sunset',
    tier: 'TIER_2B_REEFER_DUAL',
    tierLabel: 'T2B + 機車',
    mode: '3p_dual_fleet',
    truckPose: { lx: -2.2, lz: 14.8, yaw: Math.PI + 0.22, speed: 0 },
    scooterPose: { lx: 1.45, lz: 12.2, localYaw: -0.58, leanDeg: 0, forkSteerDeg: 8, speedKmh: 0, ticker: '縱谷農聯集配 · 花東豐收日結算完成' },
    camLocal: { cx: 8.2, cy: 3.05, cz: 3.6, tx: -1.1, ty: 2.15, tz: 17.6, fov: 0.96 },
    activeStopIdx: 6,
    hideBottomPill: false,
    showSettlementCard: true,
    speedKmh: 0,
    gearLabel: 'P/N',
    navHighway: '台9線',
    navDist: '完工',
    navLabel: '縱谷農聯集配總站 · 班次結算評級 S',
    navEta: '17:15 交班',
    badge: '花東縱谷農會冷鏈班次結算 · 評級 S 零違規',
    badgeSub: '整數帳務守恆驗證通過｜實領淨額 NT$3,980 · 幹線準點交班',
  },
];

async function main() {
  mkdirSync(SCREENSHOT_DIR, { recursive: true });
  mkdirSync(GATES_DIR, { recursive: true });

  const checks = [];
  const pageErrors = [];
  const httpErrors = [];
  const externalCdnViolations = [];

  console.log('\n=== M19 (v3.4-dev) Commercial AA Verification Suite ===');

  // G0-1: 136/136 locked SHA-256 hashes (120 m1..m16 + 8 m17 + 8 m18)
  const m16Locked = loadM16LockedHashesFromM17Script();
  const allLocked = { ...m16Locked, ...LOCKED_M17_HASHES, ...LOCKED_M18_HASHES };
  let hashOk = 0;
  const hashBad = [];
  for (const [rel, expected] of Object.entries(allLocked)) {
    const abs = path.join(REPO_ROOT, rel);
    if (!existsSync(abs)) {
      hashBad.push(`${rel} (missing)`);
      continue;
    }
    const got = sha256File(rel);
    if (got === expected) hashOk += 1;
    else hashBad.push(`${rel} (mismatch)`);
  }
  recordCheck(
    checks,
    'G0_LOCKED_HASHES_136',
    hashOk === 136 && Object.keys(allLocked).length === 136,
    `${hashOk}/${Object.keys(allLocked).length} intact${hashBad.length ? ' | bad: ' + hashBad.slice(0, 4).join(',') : ''}`,
  );

  // G0-2: 8/8 pure-TS m19 modules (no index.ts, zero forbidden imports) + 8/8 test files
  const m19Dir = path.join(REPO_ROOT, 'src/courier/m19');
  const m19Files = readdirSync(m19Dir).filter((f) => f.endsWith('.ts')).sort();
  const hasIndex = m19Files.includes('index.ts');
  const badImports = [];
  for (const fn of m19Files) {
    const src = readFileSync(path.join(m19Dir, fn), 'utf8');
    if (/from\s+['"](@babylonjs|node:|fs|path|crypto)|window\.|document\.|process\.|AudioContext/.test(src)) {
      badImports.push(fn);
    }
  }
  const m19TestFiles = readdirSync(path.join(REPO_ROOT, 'tests/m19')).filter((f) => f.endsWith('.test.ts')).sort();
  recordCheck(
    checks,
    'G0_M19_PURE_TS_8_NO_INDEX',
    m19Files.length === 8 && !hasIndex && badImports.length === 0 && m19TestFiles.length === 8,
    `modules=${m19Files.length}/8 hasIndex=${hasIndex} badImports=${badImports.length} tests=${m19TestFiles.length}/8`,
  );

  // G0-3: 4/4 M19 PBR plates (12 maps, 1024/1024/512, OPENGL_PLUS_Y, 12.0 MiB)
  const m19Manifest = JSON.parse(readFileSync(path.join(REPO_ROOT, 'public/textures/m19/m19_pbr_packed_manifest.json'), 'utf8'));
  const m19DimsBad = [];
  for (const p of m19Manifest.plates ?? []) {
    for (const [k, exp] of [['albedo', 1024], ['normalGl', 1024], ['orm', 512]]) {
      const fn = p.files?.[k]?.filename;
      const fp = fn ? path.join(REPO_ROOT, 'public/textures/m19', fn) : '';
      if (!fp || !existsSync(fp)) {
        m19DimsBad.push(`${p.plateId}:${k}:missing`);
        continue;
      }
      const meta = await sharp(fp).metadata();
      if (meta.width !== exp || meta.height !== exp) {
        m19DimsBad.push(`${p.plateId}:${k}:${meta.width}x${meta.height}!=${exp}`);
      }
    }
  }
  recordCheck(
    checks,
    'G0_M19_PBR_MANIFEST_4',
    m19Manifest.plateCount === 4 &&
      m19Manifest.totalTextureMaps === 12 &&
      m19Manifest.runtimeAlbedoNormalPx === 1024 &&
      m19Manifest.runtimeOrmPx === 512 &&
      m19Manifest.normalSpace === 'OPENGL_PLUS_Y' &&
      m19Manifest.totalEstGpuVramBc7MipmappedMiB === 12.0 &&
      m19DimsBad.length === 0,
    `plates=${m19Manifest.plateCount}/4 maps=${m19Manifest.totalTextureMaps}/12 vram=${m19Manifest.totalEstGpuVramBc7MipmappedMiB}MiB bad=${m19DimsBad.length}`,
  );

  // G0-4: Zero tofu/PUA glyphs
  const glyphBad = [
    ...scanForbiddenGlyphs('src/rendering/m19ValleyHarvestRuntime.ts'),
    ...scanForbiddenGlyphs('scripts/verify-aa-m19.mjs'),
    ...m19Files.flatMap((f) => scanForbiddenGlyphs(`src/courier/m19/${f}`)),
  ];
  recordCheck(checks, 'G0_ZERO_TOFU_GLYPHS', glyphBad.length === 0, `bad=${glyphBad.length}`);

  // Launch headless Chromium (NVIDIA GB10 gl-egl)
  const serverChild = await startVitePreview();
  let browser = null;
  let stage2ColdMs = 0;
  let simSuite = null;
  const shotMetrics = [];
  let zeroGcProbe = { heapGrowthMB: 0, nanCount: 0 };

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
      try { origin = new URL(reqUrl).origin; } catch { origin = ''; }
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

    await page.goto(`${BASE_URL}/?aa=1&quality=high&autostart=1&tod=06:12&weather=PACIFIC_DAWN`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(
      () =>
        Boolean(
          window.__tts?.scene &&
            window.__tts?.m19Aa &&
            window.__m19Aa &&
            window.__tts?.courier?.m11 &&
            window.__tts.state?.().started &&
            typeof window.__ttsFullReadyMs === 'number',
        ),
      null,
      { timeout: 60000 },
    );

    stage2ColdMs = await page.evaluate(() => Number((window.__ttsFullReadyMs ?? 0).toFixed(1)));
    recordCheck(
      checks,
      'PERF_STAGE2_COLD_BOOT',
      stage2ColdMs >= 0 && stage2ColdMs <= CAPS.maxStage2ColdMs,
      `stage2ColdMs=${stage2ColdMs}ms / ${CAPS.maxStage2ColdMs}ms`,
    );

    // Run M19 invariant suite (SIM-19-01..06)
    simSuite = await page.evaluate(() => window.__tts.m19Aa.runSuite());
    for (let i = 0; i < 6; i += 1) {
      recordCheck(
        checks,
        `SIM_19_0${i + 1}`,
        simSuite.verifierResults[i] === 1 && simSuite.verifierFailCodes[i] === 0,
        `result=${simSuite.verifierResults[i]} failCode=${simSuite.verifierFailCodes[i]}`,
      );
    }

    // 600-frame zero-GC soak probe (pure typed-array hot paths)
    zeroGcProbe = await page.evaluate(() => {
      // Warm up JIT once before measuring
      for (let w = 0; w < 20; w += 1) window.__tts.m19Aa.stepZeroGcSoak(w);
      const before = performance.memory ? performance.memory.usedJSHeapSize : 0;
      let nanCount = 0;
      for (let i = 0; i < 600; i += 1) {
        if (!window.__tts.m19Aa.stepZeroGcSoak(i)) nanCount += 1;
      }
      const after = performance.memory ? performance.memory.usedJSHeapSize : 0;
      return {
        heapGrowthMB: Number(Math.max(0, (after - before) / (1024 * 1024)).toFixed(3)),
        nanCount,
      };
    });
    recordCheck(
      checks,
      'PERF_ZERO_GC_600_FRAMES',
      zeroGcProbe.heapGrowthMB < CAPS.maxHeapGrowthMB && zeroGcProbe.nanCount === 0,
      `heapGrowthMB=${zeroGcProbe.heapGrowthMB}MB nanCount=${zeroGcProbe.nanCount}`,
    );

    // Mount real career fleet + PBR library + pre-warm M16 asphalt plate once
    await page.evaluate(async () => {
      const t = window.__tts;
      await t.waitPbrV2Ready?.(20000);
      t.courier.m5.setLobbyVisible(false);
      t.courier.m5.skipOnboarding?.();
      t.courier.m5.clearNotice?.();
      t.setPaused(false);
      t.setAutopilot(false);
      await t.courier.wp3.mountHeroFleet();
      await t.courier.wp3.waitAll(25000);
      await t.m13Aa?.waitAll(25000);
      await t.m15Aa?.waitReady(30000);
      await t.m16Aa?.waitReady(30000);
      const preAnc = t.courier.m11.stageZone('taimali');
      await t.m16Aa?.stageStill?.(2, { anchor: { x: preAnc.x, y: preAnc.y + 0.18, z: preAnc.z, yaw: preAnc.yaw } });
      t.scene.getTransformNodeByName('m16_aaStageRoot')?.setEnabled(false);
      for (const m of t.scene.meshes) {
        if (/^m16sc|^m16Pbr|^m16Town|^m16Caopu|^m16Ta9/i.test(m.name)) m.setEnabled(false);
      }
      document.getElementById('m19-aa-clean-css')?.remove();
      const st = document.createElement('style');
      st.id = 'm19-aa-clean-css';
      st.textContent = 'body > *:not(#renderCanvas):not(#m19-aa-hud-layer) { display: none !important; }';
      document.head.appendChild(st);
    });

    await page.evaluate((routeStops) => {
      window.__m19Cap = {
        anchors: {},
        anchorFor(zoneId) {
          if (this.anchors[zoneId]) return this.anchors[zoneId];
          const t = window.__tts;
          const a = t.courier.m11.stageZone(zoneId);
          const dy = zoneId === 'dawu' ? 0.16 : 0.18;
          const anc = { x: a.x, y: a.y + dy, z: a.z, yaw: a.yaw };
          this.anchors[zoneId] = anc;
          return anc;
        },
        local(anc, lx, ly, lz) {
          const fx = Math.sin(anc.yaw), fz = Math.cos(anc.yaw);
          const rx = Math.cos(anc.yaw), rz = -Math.sin(anc.yaw);
          return { x: anc.x + fx * lz + rx * lx, y: anc.y + ly, z: anc.z + fz * lz + rz * lx };
        },
        placeTruck(anc, tier, lx, lz, localYaw = 0, speed = 0, hazard = false) {
          const t = window.__tts;
          t.courier.setFleetTier(tier);
          const p = this.local(anc, lx, 0, lz);
          const yaw = anc.yaw + localYaw;
          const vy = anc.y + 0.04;
          t.truck.physics.setPose(p.x, p.z, yaw, () => vy, true);
          t.truck.x = p.x; t.truck.y = vy; t.truck.z = p.z; t.truck.yaw = yaw;
          t.truck.tractorRoot.position.set(p.x, vy + 0.12, p.z);
          t.truck.tractorRoot.rotation.set(0, yaw, 0);
          t.truck.tractorRoot.setEnabled(true);
          t.truck.speed = speed;
          if (t.truck.physics) t.truck.physics.blinker = hazard ? 'hazard' : 'off';
          return { x: p.x, y: vy, z: p.z, yaw };
        },
        hideTruck(hidden) {
          window.__tts.truck.tractorRoot?.setEnabled(!hidden);
        },
        setCamLocal(anc, cx, cy, cz, tx, ty, tz, fov = 0.94) {
          const p = this.local(anc, cx, cy, cz);
          const q = this.local(anc, tx, ty, tz);
          window.__tts.setCamOverride(p.x, p.y, p.z, q.x, q.y, q.z, fov);
        },
        setM16ScooterVisible(visible) {
          const s = window.__tts.scene;
          for (const m of s.meshes) {
            if (/^m16sc/i.test(m.name)) m.setEnabled(visible);
          }
        },
        disableM16StageOverlays() {
          const s = window.__tts.scene;
          for (const m of s.meshes) {
            if (/^m16Pbr|^m16Town|^m16Caopu|^m16Ta9/i.test(m.name)) m.setEnabled(false);
          }
          const m16Stage = s.getTransformNodeByName('m16_aaStageRoot');
          if (m16Stage) m16Stage.setEnabled(false);
        },
        cleanWorldForM19() {
          const t = window.__tts;
          const s = t.scene;
          t.m18Aa?.clearShowcase?.();
          t.m17Aa?.clearShowcase?.();
          s.getTransformNodeByName('m13_streetscape_career_qilou_town')?.setEnabled(false);
          s.getTransformNodeByName('m15_trafficRoot')?.setEnabled(false);
          s.getTransformNodeByName('wp3_fleetLineupRoot')?.setEnabled(false);
          s.getTransformNodeByName('m11_zone_dawu')?.setEnabled(false);
          s.getTransformNodeByName('m11_zone_taimali')?.setEnabled(false);
          for (const m of s.meshes) {
            if (
              /^(aiBody_|aiTrim_|aiGlb_|aiScooterRiders$|m15ti_|contactShadow_trafficBlobs|m11_|terrainChunk_|ringTerrain_merged_|pacificOceanMesh$|roadMesh|roadEdge|roadMark|roadSide|jct|sigMast|sigArm|sigStreet|guardrail|bridge|tunnel|wp3_lineup)/i.test(
                m.name,
              )
            ) {
              m.setEnabled(false);
            }
          }
        },
        setM14Hook(kind) {
          const t = window.__tts;
          const scene = t.scene;
          const c = t.m14Aa?.controller;
          if (!c) return;
          const apply = (k, params) => {
            if (!k) return;
            const C3 = scene.fogColor.constructor;
            const skyMat = scene.getMaterialByName('m14ProceduralPacificSky24hMat');
            if (k === 'mountain_morning' || k === 'mountain_cab_1p') {
              const isCab = k === 'mountain_cab_1p';
              const fog = new C3(0.68, 0.80, 0.90).toLinearSpace();
              scene.fogEnabled = true;
              scene.fogMode = 1;
              scene.fogDensity = 0.0032;
              scene.fogColor.copyFrom(fog);
              if (params.hemiLight) {
                params.hemiLight.intensity = isCab ? 1.44 : 1.12;
                params.hemiLight.diffuse.set(0.90, 0.94, 0.98);
                params.hemiLight.groundColor.set(0.56, 0.54, 0.44);
              }
              if (params.sunLight) {
                params.sunLight.intensity = isCab ? 3.8 : 3.4;
                params.sunLight.diffuse.set(1.0, 0.95, 0.86);
              }
              if (params.csm) params.csm.darkness = 0.06;
              if (params.exposureTarget) params.exposureTarget.exposure = isCab ? 1.34 : 0.92;
              scene.environmentIntensity = isCab ? 1.30 : 1.02;
            } else if (k === 'valley_bright' || k === 'school_morning') {
              const fog = new C3(0.66, 0.80, 0.92).toLinearSpace();
              scene.fogEnabled = true;
              scene.fogMode = 1;
              scene.fogDensity = 0.0032;
              scene.fogColor.copyFrom(fog);
              if (params.hemiLight) {
                params.hemiLight.intensity = 1.05;
                params.hemiLight.diffuse.set(0.88, 0.92, 0.98);
                params.hemiLight.groundColor.set(0.48, 0.46, 0.42);
              }
              if (params.sunLight) {
                params.sunLight.intensity = 3.1;
                params.sunLight.diffuse.set(1.0, 0.96, 0.88);
              }
              if (params.csm) params.csm.darkness = 0.08;
              if (params.exposureTarget) params.exposureTarget.exposure = 0.84;
              scene.environmentIntensity = 0.94;
            } else if (k === 'dock_pda_1p') {
              const fog = new C3(0.64, 0.78, 0.88).toLinearSpace();
              scene.fogEnabled = true;
              scene.fogMode = 1;
              scene.fogDensity = 0.0030;
              scene.fogColor.copyFrom(fog);
              if (params.hemiLight) {
                params.hemiLight.intensity = 1.12;
                params.hemiLight.diffuse.set(0.90, 0.93, 0.98);
                params.hemiLight.groundColor.set(0.52, 0.50, 0.46);
              }
              if (params.sunLight) params.sunLight.intensity = 2.6;
              if (params.exposureTarget) params.exposureTarget.exposure = 0.92;
              scene.environmentIntensity = 0.96;
            } else if (k === 'market_golden_morning') {
              if (skyMat && typeof skyMat.setColor3 === 'function') {
                skyMat.setColor3('uZenithRayleighRgb', new C3(0.26, 0.44, 0.70).toLinearSpace());
                skyMat.setColor3('uHorizonScatterRgb', new C3(0.98, 0.78, 0.52).toLinearSpace());
                skyMat.setColor3('uMarineMistRgb', new C3(0.90, 0.78, 0.62).toLinearSpace());
              }
              const fog = new C3(0.84, 0.76, 0.64).toLinearSpace();
              scene.fogEnabled = true;
              scene.fogMode = 1;
              scene.fogDensity = 0.0036;
              scene.fogColor.copyFrom(fog);
              if (params.hemiLight) {
                params.hemiLight.intensity = 1.18;
                params.hemiLight.diffuse.set(0.98, 0.90, 0.78);
                params.hemiLight.groundColor.set(0.52, 0.46, 0.38);
              }
              if (params.sunLight) {
                params.sunLight.intensity = 3.5;
                params.sunLight.diffuse.set(1.0, 0.86, 0.64);
              }
              if (params.csm) params.csm.darkness = 0.06;
              if (params.exposureTarget) params.exposureTarget.exposure = 1.02;
              scene.environmentIntensity = 1.08;
            } else if (k === 'county193_afternoon') {
              // P0-7.4: Warm 15:50 golden-afternoon raking sunlight across County 193 orchards & rice paddies!
              if (skyMat && typeof skyMat.setColor3 === 'function') {
                skyMat.setColor3('uZenithRayleighRgb', new C3(0.24, 0.42, 0.68).toLinearSpace());
                skyMat.setColor3('uHorizonScatterRgb', new C3(0.98, 0.76, 0.48).toLinearSpace());
                skyMat.setColor3('uMarineMistRgb', new C3(0.92, 0.80, 0.60).toLinearSpace());
              }
              const fog = new C3(0.86, 0.78, 0.62).toLinearSpace();
              scene.fogEnabled = true;
              scene.fogMode = 1;
              scene.fogDensity = 0.0032;
              scene.fogColor.copyFrom(fog);
              if (params.hemiLight) {
                params.hemiLight.intensity = 1.08;
                params.hemiLight.diffuse.set(1.0, 0.88, 0.72);
                params.hemiLight.groundColor.set(0.50, 0.46, 0.34);
              }
              if (params.sunLight) {
                params.sunLight.intensity = 3.9;
                params.sunLight.diffuse.set(1.0, 0.82, 0.54);
                params.sunLight.specular.set(1.0, 0.86, 0.60);
                if (params.sunLight.direction) {
                  params.sunLight.direction.set(-0.78, -0.32, -0.54).normalize();
                }
              }
              if (params.csm) params.csm.darkness = 0.06;
              if (params.exposureTarget) params.exposureTarget.exposure = 0.92;
              scene.environmentIntensity = 1.04;
            } else if (k === 'valley_sunset') {
              if (skyMat && typeof skyMat.setColor3 === 'function') {
                skyMat.setColor3('uZenithRayleighRgb', new C3(0.22, 0.34, 0.58).toLinearSpace());
                skyMat.setColor3('uHorizonScatterRgb', new C3(0.98, 0.64, 0.36).toLinearSpace());
                skyMat.setColor3('uMarineMistRgb', new C3(0.92, 0.70, 0.50).toLinearSpace());
              }
              const fog = new C3(0.84, 0.66, 0.50).toLinearSpace();
              scene.fogEnabled = true;
              scene.fogMode = 1;
              scene.fogDensity = 0.0040;
              scene.fogColor.copyFrom(fog);
              if (params.hemiLight) {
                params.hemiLight.intensity = 1.06;
                params.hemiLight.diffuse.set(0.98, 0.80, 0.62);
                params.hemiLight.groundColor.set(0.48, 0.40, 0.32);
              }
              if (params.sunLight) {
                params.sunLight.intensity = 3.8;
                params.sunLight.diffuse.set(1.0, 0.74, 0.46);
                if (params.sunLight.direction) {
                  params.sunLight.direction.set(-0.82, -0.24, -0.52).normalize();
                }
              }
              if (params.csm) params.csm.darkness = 0.06;
              if (params.exposureTarget) params.exposureTarget.exposure = 0.96;
              scene.environmentIntensity = 1.02;
            }
          };
          if (!c.__m19Wrapped) {
            const orig = c.step.bind(c);
            c.__m19Wrapped = true;
            c.step = (params) => {
              const frame = orig(params);
              try {
                apply(window.__m19M14Hook || '', params, frame);
              } catch {
                /* ignore */
              }
              return frame;
            };
          }
          window.__m19M14Hook = kind || '';
        },
        bindCabMirrors() {
          const t = window.__tts;
          const s = t.scene;
          const tr = t.truck;
          const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
          const list = [];
          for (const m of s.meshes) {
            if (!m.isEnabled() || !m.isVisible || !m.getTotalVertices || m.getTotalVertices() === 0) continue;
            if (/^m19|^tractor|^fleet|^m13_fleet|^m13_hero/i.test(m.name)) {
              if (/skyDome|rain|mirror|hud|glass|halo|Ao|Contact/i.test(m.name)) continue;
              list.push(m);
            }
          }
          const picked = list.slice(0, 42);
          const V3 = s.activeCamera.position.constructor;
          const specs = [
            ['m4_mirrorRttCam', tr.x - rx * 1.44 + fx * 0.65, tr.y + 1.54, tr.z - rz * 1.44 + fz * 0.65, tr.x - rx * 3.8 - fx * 15.0, tr.y + 0.8, tr.z - rz * 3.8 - fz * 15.0],
            ['m4_rightMirrorRttCam', tr.x + rx * 1.44 + fx * 0.65, tr.y + 1.54, tr.z + rz * 1.44 + fz * 0.65, tr.x + rx * 3.8 - fx * 15.0, tr.y + 0.8, tr.z + rz * 3.8 - fz * 15.0],
            ['m4_curbMirrorRttCam', tr.x + rx * 1.38 + fx * 1.02, tr.y + 1.90, tr.z + rz * 1.38 + fz * 1.02, tr.x + rx * 2.6 - fx * 4.5, tr.y + 0.25, tr.z + rz * 2.6 - fz * 4.5],
          ];
          for (const [camName, px, py, pz, tx, ty, tz] of specs) {
            const cam = s.getCameraByName(camName);
            if (cam) {
              cam.position.set(px, py, pz);
              cam.setTarget(new V3(tx, ty, tz));
              cam.layerMask = 0x0fffffff;
            }
          }
          for (const rn of ['m4_leftMirrorRtt', 'm4_rightMirrorRtt', 'm4_curbMirrorRtt']) {
            const rtt = s.customRenderTargets.find((r) => r.name === rn);
            if (!rtt) continue;
            rtt.renderList = picked;
            rtt.layerMask = 0x0fffffff;
            rtt.clearColor.set(0.46, 0.62, 0.78, 1);
            rtt.resetRefreshCounter?.();
          }
        },
        bindScooterMirrors(sx, sy, sz, yaw) {
          const s = window.__tts.scene;
          const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
          const V3 = s.activeCamera.position.constructor;
          const camSpecs = [
            ['m16_mirror_rtt_L_cam', sx + fx * 0.42 + rx * 0.24, sy + 1.08, sz + fz * 0.42 + rz * 0.24, -1.6],
            ['m16_mirror_rtt_R_cam', sx + fx * 0.42 - rx * 0.24, sy + 1.08, sz + fz * 0.42 - rz * 0.24, 1.6],
          ];
          for (const [nm, cx, cy, cz, side] of camSpecs) {
            const cam = s.getCameraByName(nm);
            if (!cam) continue;
            cam.position.set(cx, cy, cz);
            cam.setTarget(new V3(cx - fx * 10.5 + rx * side, sy + 0.55, cz - fz * 10.5 + rz * side));
            cam.fov = 0.95;
            cam.layerMask = 0x0fffffff;
          }
          const list = [];
          for (const m of s.meshes) {
            if (!m.isEnabled() || !m.isVisible || !m.getTotalVertices || m.getTotalVertices() === 0) continue;
            if (/^m19(?:Market|Tarp|Facade|Qilou|Stall|Vendor|Shopper)/i.test(m.name)) {
              list.push(m);
            }
          }
          const picked = list.slice(0, 42);
          for (const rn of ['mirror_rtt_L', 'mirror_rtt_R']) {
            const rtt = s.customRenderTargets.find((r) => r.name === rn);
            if (!rtt) continue;
            rtt.renderList = picked;
            rtt.clearColor.set(0.68, 0.62, 0.52, 1);
            rtt.resetRefreshCounter?.();
            const mat = s.getMaterialByName(`m16_${rn}_mat`);
            const tex = mat?.albedoTexture;
            if (tex) {
              tex.vScale = -1;
              tex.vOffset = 1;
            }
          }
          const dash = s.getMaterialByName('m16_dashLcdMat');
          if (dash && dash.albedoColor) dash.albedoColor.set(1.65, 1.65, 1.65);
        },
        syncHudForShot(s) {
          window.__tts.courier?.m5?.skipOnboarding?.();
          let root = document.getElementById('m19-aa-hud-layer');
          if (!root) {
            root = document.createElement('div');
            root.id = 'm19-aa-hud-layer';
            root.style.cssText = 'position:fixed;inset:0;z-index:99998;pointer-events:none;font-family:"Noto Sans CJK TC","Noto Sans TC","Microsoft JhengHei",sans-serif;color:#f8fafc;';
            document.body.appendChild(root);
          }

          const rows = routeStops
            .map((st, idx) => {
              const done = idx < s.activeStopIdx;
              const active = idx === s.activeStopIdx;
              const icon = done ? '✓' : active ? '📍' : '○';
              const bg = active ? 'rgba(20,83,45,0.62)' : 'rgba(255,255,255,0.04)';
              const border = active ? '1px solid #4ade80' : '1px solid transparent';
              return `<div style="display:flex;align-items:center;gap:6px;padding:3px 6px;margin-top:2.5px;border-radius:6px;background:${bg};border:${border};opacity:${done ? '0.74' : '1'};font-size:11px;">
                <span>${icon}</span>
                <div style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"><b>${idx + 1}. ${st.town}</b> ${st.name}</div>
              </div>`;
            })
            .join('');

          const navHtml = `<span style="background:#15803d;color:#f0fdf4;padding:1px 6px;border-radius:4px;font-size:10.5px;font-weight:800;">${s.navHighway}</span><b style="color:#86efac;">${s.navDist}</b><span>${s.navLabel}</span><span style="color:#cbd5e1;font-size:11px;">${s.navEta}</span>`;

          const tiers = [
            ['TIER_0_SCOOTER_125', '機車'],
            ['TIER_1_COMPACT_VAN', '小貨車'],
            ['TIER_2A_BOX_3T5', '3.5t'],
            ['TIER_2B_REEFER_DUAL', '冷鏈'],
          ];
          const tierBtns = tiers
            .map(([tId, lbl]) => {
              const on = tId === s.tier;
              return `<div style="flex:1;text-align:center;padding:3px 2px;border-radius:4px;background:${on ? '#16a34a' : '#29353c'};color:#fff;font-size:10px;font-weight:${on ? '800' : '500'};">${lbl}</div>`;
            })
            .join('');

          const showPda = s.mode !== '1p_cab' && s.mode !== '1p_scooter' && s.mode !== '1p_pda';
          const showDrivePill = !s.hideBottomPill;
          const coldPills =
            s.tier === 'TIER_2B_REEFER_DUAL'
              ? '<span style="padding:2px 7px;border-radius:6px;background:rgba(56,189,248,0.18);border:1px solid rgba(56,189,248,0.5);color:#bae6fd;font-size:11px;font-weight:700;">金針 +4.0°C</span><span style="padding:2px 7px;border-radius:6px;background:rgba(250,204,21,0.18);border:1px solid rgba(250,204,21,0.5);color:#fef08a;font-size:11px;font-weight:700;">文旦 +12.0°C</span>'
              : '';

          const settlementCard = s.showSettlementCard
            ? `<div style="position:fixed;right:14px;bottom:14px;width:304px;padding:11px 13px;border-radius:12px;background:rgba(10,18,26,0.88);border:1px solid rgba(250,204,21,0.68);box-shadow:0 8px 24px rgba(0,0,0,0.42);">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                  <b style="color:#fde047;font-size:12.5px;">花東縱谷豐收班次結算</b>
                  <span style="background:#15803d;color:#fef08a;padding:1px 8px;border-radius:6px;font-size:11px;font-weight:800;">評級 S</span>
                </div>
                <div style="font-size:11px;line-height:1.55;color:#e2e8f0;">
                  <div style="display:flex;justify-content:space-between;"><span>基本運費 + 花季加成</span><b>+NT$1,890</b></div>
                  <div style="display:flex;justify-content:space-between;"><span>農會冷鏈特約 + 早市小費</span><b>+NT$610</b></div>
                  <div style="display:flex;justify-content:space-between;"><span>早市攤位代收貨款 (COD)</span><b>+NT$1,480</b></div>
                  <div style="display:flex;justify-content:space-between;color:#86efac;"><span>通學巷與水圳違規扣款</span><b>NT$0 (零違規)</b></div>
                  <div style="border-top:1px solid rgba(148,163,184,0.35);margin-top:5px;padding-top:5px;display:flex;justify-content:space-between;font-size:12px;color:#fde047;">
                    <b>實領淨額 (整數守恆 ✓)</b><b>NT$3,980</b>
                  </div>
                </div>
              </div>`
            : '';

          root.innerHTML = `
            <div style="position:fixed;left:14px;top:14px;width:316px;padding:9px 11px;border-radius:12px;background:rgba(10,18,24,0.82);border:1px solid rgba(74,222,128,0.40);box-shadow:0 8px 24px rgba(0,0,0,0.34);">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;gap:6px;">
                <b style="color:#86efac;font-size:12px;white-space:nowrap;">▾ 花東縱谷農會急配 (${s.activeStopIdx + 1}/${routeStops.length})</b>
                <span style="background:#15803d;padding:1px 6px;border-radius:4px;font-size:10px;white-space:nowrap;">${s.tierLabel} · ${s.gearLabel}</span>
              </div>
              <div style="font-size:10.5px;color:#cbd5e1;margin-bottom:3px;">縱谷農聯集配 · 山海速運產地直送</div>
              ${rows}
            </div>
            <div style="position:fixed;left:50%;top:12px;transform:translateX(-50%);display:flex;align-items:center;gap:8px;padding:5px 14px;border-radius:999px;background:rgba(10,18,26,0.84);border:1px solid rgba(74,222,128,0.52);font-size:12px;white-space:nowrap;">
              ${navHtml}
            </div>
            <div id="m19-aa-badge" style="position:fixed;left:50%;top:48px;transform:translateX(-50%);padding:7px 20px;border-radius:11px;text-align:center;background:rgba(10,18,30,0.86);border:1px solid rgba(250,204,21,0.76);box-shadow:0 6px 22px rgba(0,0,0,0.40);white-space:nowrap;">
              <div style="font-size:15px;font-weight:700;color:#FDE047;letter-spacing:0.4px;">${s.badge}</div>
              <div style="font-size:11px;color:#CBD5E1;margin-top:2px;">${s.badgeSub}</div>
            </div>
            ${
              showPda
                ? `<div style="position:fixed;left:14px;bottom:14px;width:278px;padding:9px 11px;border-radius:12px;background:rgba(10,18,24,0.84);border:1px solid rgba(74,222,128,0.42);box-shadow:0 8px 24px rgba(0,0,0,0.36);">
                    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;font-size:11.5px;">
                      <b style="color:#86efac;">農會冷鏈 PDA 終端</b>
                      <span style="font-size:10.5px;color:#cbd5e1;">產銷履歷同步 · 100%</span>
                    </div>
                    <div style="display:flex;gap:3px;margin-bottom:5px;">${tierBtns}</div>
                    <div style="font-size:10.5px;color:#e5ecef;display:flex;justify-content:space-between;">
                      <span>縱谷集配溫控正常</span>
                      <span style="color:#4ade80;">即時連線 ✓</span>
                    </div>
                  </div>`
                : ''
            }
            ${
              showDrivePill
                ? `<div style="position:fixed;left:50%;bottom:14px;transform:translateX(-50%);display:flex;align-items:center;gap:8px;padding:6px 14px;border-radius:999px;background:rgba(10,18,26,0.86);border:1px solid rgba(148,163,184,0.38);white-space:nowrap;">
                    <span style="padding:2px 6px;border-radius:5px;background:rgba(255,255,255,0.12);color:#e2e8f0;font-size:10.5px;font-weight:700;">${s.tierLabel}</span>
                    <span style="font-size:19px;font-weight:800;font-variant-numeric:tabular-nums;">${s.speedKmh}</span>
                    <span style="font-size:10px;color:#94a3b8;font-weight:700;">km/h</span>
                    <span style="padding:2px 7px;border-radius:6px;background:#15803d;color:#f0fdf4;font-size:11px;font-weight:800;">${s.gearLabel}</span>
                    ${coldPills}
                  </div>`
                : ''
            }
            ${settlementCard}
          `;
        },
      };
    }, M19_ROUTE_STOPS);

    const auditRtt = async (names) =>
      page.evaluate(async (rttNames) => {
        const s = window.__tts.scene;
        const out = {};
        for (const name of rttNames) {
          const rtt = s.customRenderTargets.find((r) => r.name === name);
          if (!rtt) {
            out[name] = null;
            continue;
          }
          const sz = rtt.getSize();
          let raw = null;
          try {
            raw = await rtt.readPixels();
          } catch {
            raw = null;
          }
          if (!raw) {
            out[name] = { name, draws: rtt.renderList?.length ?? 0, darkPct: 100, meanLum: 0 };
            continue;
          }
          let dark = 0;
          let lumSum = 0;
          const tot = sz.width * sz.height;
          for (let i = 0; i < raw.length; i += 4) {
            const lum = raw[i] * 0.2126 + raw[i + 1] * 0.7152 + raw[i + 2] * 0.0722;
            lumSum += lum;
            if (lum < 18) dark += 1;
          }
          out[name] = {
            name,
            draws: rtt.renderList?.length ?? 0,
            darkPct: Number(((100 * dark) / tot).toFixed(2)),
            meanLum: Number((lumSum / tot).toFixed(1)),
          };
        }
        return out;
      }, names);

    for (const shot of SHOTS) {
      await page.evaluate(async (s) => {
        const t = window.__tts;
        const c = t.courier;
        const cap = window.__m19Cap;

        t.setPaused(true);
        t.clearCamOverride();
        t.setCamera('chase');
        c.m4.setPerspective('chase_3p');
        c.m4.getRig()?.setAaShowcaseOverride?.(null);
        cap.setM16ScooterVisible(false);
        cap.disableM16StageOverlays();
        cap.cleanWorldForM19();

        const anc = cap.anchorFor(s.anchorZone);

        let scooterWorld = null;
        if (s.mode === '1p_scooter' || s.mode === '3p_scooter' || s.mode === '3p_dual_fleet') {
          const sp = s.scooterPose;
          const wp = cap.local(anc, sp.lx, 0.055, sp.lz);
          const syaw = anc.yaw + sp.localYaw;
          scooterWorld = { x: wp.x, y: wp.y, z: wp.z, yaw: syaw };
          if (s.mode !== '3p_dual_fleet') {
            c.setFleetTier('TIER_0_SCOOTER_125');
            cap.hideTruck(true);
          }
          await t.m16Aa.stageStill(2, {
            anchor: anc,
            scooterPose: {
              x: wp.x,
              y: wp.y,
              z: wp.z,
              yawRad: syaw,
              leanDeg: sp.leanDeg,
              forkSteerDeg: sp.forkSteerDeg,
              speedKmh: sp.speedKmh,
              radioTickerZh: sp.ticker,
            },
          });
          cap.disableM16StageOverlays();
          cap.setM16ScooterVisible(true);
        }

        if (s.truckPose) {
          cap.placeTruck(anc, s.tier, s.truckPose.lx, s.truckPose.lz, s.truckPose.yaw, s.truckPose.speed ?? 0, Boolean(s.truckPose.hazard));
        }

        // Stage M19 zone & plates (automatically evicts M18 & M17 and enforces <= 4 unified / <= 2 M19 plates)
        await t.m19Aa.stageStill(s.stillId, { anchor: anc });

        cap.cleanWorldForM19();
        if (s.mode === '1p_scooter' || s.mode === '3p_scooter') {
          cap.hideTruck(true);
          cap.setM16ScooterVisible(true);
        } else if (s.mode === '3p_dual_fleet') {
          cap.setM16ScooterVisible(true);
        }

        const m14 = t.m14Aa;
        if (m14 && typeof m14.setRegime === 'function') {
          m14.setRegime(s.regime, {
            immediate: true,
            todHoursOverride: s.todHours,
            wetnessOverride: s.wetness,
            rainOverride: s.rain,
            wiperOverride: 'OFF',
          });
        }
        cap.setM14Hook(s.hook);

        if (s.mode === '1p_cab') {
          t.setCamera('cab');
          c.m4.setPerspective('cockpit_1p');
          c.m4.parkWipers();
          c.m4.setAaShowcaseOverride({
            turnSignal: 'off',
            wiperMode: 'off',
            exhaustBrake: 'on',
            steeringWheelDeg: -6,
            longitudinalG: 0.08,
            lateralG: 0.04,
          });
          const authGear = c.m11.setDriveTelemetryOverride(s.speedKmh);
          const gearCode = authGear?.gearCode || s.gearLabel;
          s.gearLabel = gearCode;
          t.resetLook();
          const rig = c.m4.getRig();
          if (rig) {
            if (rig.raindropGlassMesh) rig.raindropGlassMesh.setEnabled(false);
            rig.atlas.updateCabCluster(19240, gearCode, s.speedKmh, 86, '六十石山 · 竹田管制站單向上山', 1850);
            if (!rig.__m19MirrorWrap) {
              rig.__m19MirrorWrap = true;
              const origUpd = rig.update.bind(rig);
              rig.update = (input) => {
                const out = origUpd(input);
                try {
                  if (window.__m19M14Hook === 'mountain_cab_1p') {
                    window.__m19Cap.bindCabMirrors();
                    if (rig.raindropGlassMesh) rig.raindropGlassMesh.setEnabled(false);
                    rig.atlas.updateCabCluster(19240, window.__m19CabGearCode || 'D1', 18, 86, '六十石山 · 竹田管制站單向上山', 1850);
                  }
                } catch {
                  /* ignore */
                }
                return out;
              };
            }
            window.__m19CabGearCode = gearCode;
          }
          cap.bindCabMirrors();
        } else if (s.mode === '1p_scooter' && scooterWorld) {
          const fx = Math.sin(scooterWorld.yaw), fz = Math.cos(scooterWorld.yaw);
          c.m4.parkWipers();
          c.m11.setDriveTelemetryOverride(8);
          t.setCamOverride(
            scooterWorld.x - fx * 0.34,
            scooterWorld.y + 1.34,
            scooterWorld.z - fz * 0.34,
            scooterWorld.x + fx * 8.4,
            scooterWorld.y + 0.84,
            scooterWorld.z + fz * 8.4,
            1.02,
          );
          cap.bindScooterMirrors(scooterWorld.x, scooterWorld.y, scooterWorld.z, scooterWorld.yaw);
        } else if (s.camLocal) {
          const cl = s.camLocal;
          cap.setCamLocal(anc, cl.cx, cl.cy, cl.cz, cl.tx, cl.ty, cl.tz, cl.fov ?? 0.94);
        }

        cap.syncHudForShot(s);
        t.setPaused(true);
      }, shot);

      await waitRaf(page, 6);

      await page.evaluate((s) => {
        const cap = window.__m19Cap;
        const anc = cap.anchorFor(s.anchorZone);
        if (s.mode === '1p_cab') cap.bindCabMirrors();
        if (s.mode === '1p_scooter') {
          const wp = cap.local(anc, s.scooterPose.lx, 0.055, s.scooterPose.lz);
          cap.bindScooterMirrors(wp.x, wp.y, wp.z, anc.yaw + s.scooterPose.localYaw);
        }
        cap.syncHudForShot(s);
      }, shot);
      await waitRaf(page, 3);

      const frameStats = await page.evaluate((s) => {
        const t = window.__tts;
        const sc = t.scene;
        const eng = sc.getEngine();
        const before = eng._drawCalls?.current ?? 0;
        sc.render();
        const after = eng._drawCalls?.current ?? before;
        const draws = t.frameStats ? t.frameStats().draws : Math.max(1, after - before);
        window.__m19Cap.syncHudForShot(s);
        return {
          draws,
          mats: sc.materials.length,
          audit: t.m19Aa.audit(),
        };
      }, shot);

      let mirrorAudit = null;
      if (shot.auditMirrors) {
        mirrorAudit = await auditRtt(shot.auditMirrors);
      }

      const outPath = path.join(SCREENSHOT_DIR, shot.filename);
      await page.screenshot({ path: outPath, type: 'jpeg', quality: 92 });
      const stats = await analyzeJpegStats(outPath);
      const metric = {
        stillId: shot.stillId,
        filename: shot.filename,
        zone: frameStats.audit.activeZoneId,
        draws: frameStats.draws,
        mats: frameStats.mats,
        careerEstVramMb: frameStats.audit.careerEstVramMb,
        m19ResidentPlates: frameStats.audit.m19ResidentPlates,
        unifiedResidentPlates: frameStats.audit.unifiedResidentPlates,
        mirrors: mirrorAudit,
        ...stats,
      };
      shotMetrics.push(metric);
      const mirrorStr = mirrorAudit
        ? ' | mirrors=' + Object.entries(mirrorAudit).map(([k, v]) => `${k}:${v?.darkPct ?? 100}%/${v?.draws ?? 0}d`).join(',')
        : '';
      console.log(
        `  [SHOT] ${shot.filename} (${Math.round(stats.bytes / 1024)} KB | ${metric.draws}d / ${metric.mats}m | vram=${metric.careerEstVramMb}MB | plates=${metric.m19ResidentPlates}/${metric.unifiedResidentPlates} | lum=${stats.meanLum} std=${stats.stdLum} dark=${stats.darkPct}% bright=${stats.brightPct}%${mirrorStr})`,
      );
    }

    const maxDraws = Math.max(...shotMetrics.map((m) => m.draws));
    const maxMats = Math.max(...shotMetrics.map((m) => m.mats));
    const maxCareerEst = Math.max(...shotMetrics.map((m) => m.careerEstVramMb));
    const maxUnified = Math.max(...shotMetrics.map((m) => m.unifiedResidentPlates));
    const maxM19 = Math.max(...shotMetrics.map((m) => m.m19ResidentPlates));

    recordCheck(
      checks,
      'BUDGET_MATS_TARGET_185',
      maxMats <= CAPS.targetMats,
      `maxMats=${maxMats} (target <= ${CAPS.targetMats}, hard <= ${CAPS.hardMats})`,
    );
    recordCheck(
      checks,
      'BUDGET_VRAM_TARGET_350',
      maxCareerEst <= CAPS.targetCareerVramMB,
      `maxCareerEstVram=${maxCareerEst}MB (target <= ${CAPS.targetCareerVramMB}MB, hard <= ${CAPS.hardCareerVramMB}MB)`,
    );
    recordCheck(
      checks,
      'BUDGET_DRAWS_1050',
      maxDraws <= CAPS.maxActiveDraws,
      `maxDraws=${maxDraws} / ${CAPS.maxActiveDraws} (hard <= ${CAPS.hardDraws})`,
    );
    recordCheck(
      checks,
      'BUDGET_UNIFIED_RESIDENCY',
      maxUnified <= CAPS.maxUnifiedPlates && maxM19 <= CAPS.maxM19Plates,
      `maxUnified=${maxUnified}/${CAPS.maxUnifiedPlates}, maxM19=${maxM19}/${CAPS.maxM19Plates}`,
    );

    // Dual RTT mirrors on S2 (1P cab) and S6 (1P scooter)
    const s2 = shotMetrics.find((m) => m.stillId === 2);
    const s6 = shotMetrics.find((m) => m.stillId === 6);
    const s2MirrorsOk = Boolean(
      s2?.mirrors?.m4_leftMirrorRtt?.darkPct < CAPS.maxMirrorDarkPct &&
        s2?.mirrors?.m4_leftMirrorRtt?.draws > 0 &&
        s2?.mirrors?.m4_rightMirrorRtt?.darkPct < CAPS.maxMirrorDarkPct &&
        s2?.mirrors?.m4_rightMirrorRtt?.draws > 0,
    );
    const s6MirrorsOk = Boolean(
      s6?.mirrors?.mirror_rtt_L?.darkPct < CAPS.maxMirrorDarkPct &&
        s6?.mirrors?.mirror_rtt_L?.draws > 0 &&
        s6?.mirrors?.mirror_rtt_R?.darkPct < CAPS.maxMirrorDarkPct &&
        s6?.mirrors?.mirror_rtt_R?.draws > 0,
    );
    recordCheck(
      checks,
      'M19_DUAL_RTT_MIRRORS_1P',
      s2MirrorsOk && s6MirrorsOk,
      `S2 L=${s2?.mirrors?.m4_leftMirrorRtt?.darkPct}%/${s2?.mirrors?.m4_leftMirrorRtt?.draws}d R=${s2?.mirrors?.m4_rightMirrorRtt?.darkPct}%/${s2?.mirrors?.m4_rightMirrorRtt?.draws}d | S6 L=${s6?.mirrors?.mirror_rtt_L?.darkPct}%/${s6?.mirrors?.mirror_rtt_L?.draws}d R=${s6?.mirrors?.mirror_rtt_R?.darkPct}%/${s6?.mirrors?.mirror_rtt_R?.draws}d (<${CAPS.maxMirrorDarkPct}%)`,
    );

    // Lighting exposure floor across ALL 10 stills (meanLum >= 58, brightPct < 1.0%, darkPct < 22%)
    const exposureBad = shotMetrics
      .filter((m) => m.meanLum < CAPS.minMeanLum || m.brightPct >= CAPS.maxBrightPct || m.darkPct >= CAPS.maxDarkPct)
      .map((m) => `S${m.stillId}(lum=${m.meanLum},bright=${m.brightPct}%,dark=${m.darkPct}%)`);
    const minLum = Math.min(...shotMetrics.map((m) => m.meanLum));
    const maxBright = Math.max(...shotMetrics.map((m) => m.brightPct));
    const maxDark = Math.max(...shotMetrics.map((m) => m.darkPct));
    recordCheck(
      checks,
      'M19_LIGHTING_EXPOSURE_FLOOR',
      exposureBad.length === 0,
      `minLum=${minLum} (>=${CAPS.minMeanLum}) | maxBright=${maxBright}% (<${CAPS.maxBrightPct}%) | maxDark=${maxDark}% (<${CAPS.maxDarkPct}%)${exposureBad.length ? ' | bad: ' + exposureBad.join(', ') : ''}`,
    );

    recordCheck(
      checks,
      'RUNTIME_ERRORS_ZERO',
      pageErrors.length === 0 && httpErrors.length === 0 && externalCdnViolations.length === 0,
      `pageErrors=${pageErrors.length} httpErrors=${httpErrors.length} cdn=${externalCdnViolations.length}`,
    );

    const passed = checks.filter((c) => c.pass).length;
    const telemetry = {
      schemaVersion: 'm19.aa-telemetry.v1',
      milestone: 'M19 (v3.4-dev)',
      generatedAt: new Date().toISOString(),
      angleBackend,
      passed,
      totalChecks: checks.length,
      stage2ColdInPageMs: stage2ColdMs,
      zeroGcProbe,
      budgets: {
        maxDraws,
        maxMats,
        maxCareerEstVramMb: maxCareerEst,
        maxUnifiedPlates: maxUnified,
        maxM19Plates: maxM19,
      },
      checks,
      shotMetrics,
      simSuite,
      pageErrors,
      httpErrors,
      externalCdnViolations,
    };
    writeFileSync(TELEMETRY_OUT_PATH, JSON.stringify(telemetry, null, 2) + '\n', 'utf8');
    console.log(
      `\n=== M19 AA RESULT: ${passed}/${checks.length} checks PASS | maxMats=${maxMats} | maxVram=${maxCareerEst}MB | maxDraws=${maxDraws} | unifiedPlates=${maxUnified} | m19Plates=${maxM19} ===`,
    );
    if (passed !== checks.length) process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    serverChild.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error('[verify-aa-m19] FATAL:', err);
  process.exit(1);
});
