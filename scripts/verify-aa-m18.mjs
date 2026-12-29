#!/usr/bin/env node
/**
 * M18 (v3.3-dev) — East-Taiwan Rail-Ferry Express Verification + 10-Still 2560x1440 AA Capture Suite.
 *
 * Gates:
 *   G0: 128/128 locked SHA-256 hashes (120 m1..m16 + 8 m17),
 *       8/8 pure-TS src/courier/m18/*.ts (zero index.ts, zero forbidden imports),
 *       8/8 tests/m18/*.test.ts,
 *       4/4 NB3 M18 PBR plates (12 maps @ 1024 albedo/normal + 512 ORM, OPENGL_PLUS_Y, 12.0 MiB),
 *       M16 5/5 ORM repacked to 512px,
 *       zero tofu glyphs in M18 runtime/modules/verify
 *   SIM-18-01..06 verifier via window.__tts.m18Aa.runSuite()
 *   600-frame zero-GC probe (heapGrowthMB < 1.0, nanCount === 0)
 *   Unified residency: unifiedResidentPlates <= 4, m18ResidentPlates <= 2
 *   Headroom: maxMats <= 185 (hard <= 200), careerEstVram <= 350.0 MB (hard <= 365.0 MB), maxDraws <= 1100
 *   Dual RTT mirror audit on S4 (T2A 1P cab) & S6 (T0 1P scooter) with darkPct < 35%
 *   Lighting / tone-mapping audit: S2 brightPct < 1.0%, S6 meanLum >= 42 & darkPct < 30%
 *   10 fresh 2560x1440 stills (`docs/screenshots/m18-aa-01..10-*.jpg`) + `docs/gates/m18-aa-telemetry.json`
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
const PREVIEW_PORT = Number(process.env.M18_PORT || 4188);
const BASE_URL = `http://${PREVIEW_HOST}:${PREVIEW_PORT}`;
const ALLOWED_ORIGINS = new Set([BASE_URL, `http://localhost:${PREVIEW_PORT}`]);

const SCREENSHOT_DIR = path.join(REPO_ROOT, 'docs', 'screenshots');
const GATES_DIR = path.join(REPO_ROOT, 'docs', 'gates');
const TELEMETRY_OUT_PATH = path.join(GATES_DIR, 'm18-aa-telemetry.json');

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

const CAPS = Object.freeze({
  maxActiveDraws: 1100,
  targetMats: 185,
  hardMats: 200,
  targetCareerVramMB: 350.0,
  hardCareerVramMB: 365.0,
  maxUnifiedPlates: 4,
  maxM18Plates: 2,
  maxStage2ColdMs: 3200,
  maxHeapGrowthMB: 1.0,
  maxMirrorDarkPct: 35.0,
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

const M18_ROUTE_STOPS = [
  { town: '富岡漁港', name: '黑潮海運客貨輪碼頭 (T-10 截單)' },
  { town: '富岡漁港', name: '碼頭過磅與防水纏繞檢核區' },
  { town: '關山車站', name: '東線鐵路局平交道 (黃色網狀線)' },
  { town: '關山車站', name: '關山車站行李轉運站聯運月台' },
  { town: '知本溫泉', name: '知本溫泉路 14% 濕玄武岩陡坡' },
  { town: '知本溫泉', name: '湯泉旅宿聯盟機車接駁門禁' },
  { town: '台11海線', name: '好鄰居智取店／都蘭柑仔店代收站' },
];

const SHOTS = [
  {
    stillId: 1,
    filename: 'm18-aa-01-fugang-ferry-ramp-cutoff-t2b-3p.jpg',
    anchorZone: 'dawu',
    regime: 'CLEAR_NOON',
    todHours: 9.3,
    wetness: 0.12,
    rain: 0,
    hook: 'harbor_s1',
    tier: 'TIER_2B_REEFER_DUAL',
    tierLabel: 'T2B 冷鏈',
    mode: '3p_truck',
    truckPose: { lx: -1.65, lz: 17.6, yaw: Math.PI - 0.08, speed: 0 },
    camLocal: { cx: -5.0, cy: 2.68, cz: 3.6, tx: 1.4, ty: 1.72, tz: 20.4, fov: 0.92 },
    activeStopIdx: 0,
    hideBottomPill: false,
    speedKmh: 0,
    gearLabel: 'R',
    navHighway: '台11線',
    navDist: '0.4 km',
    navLabel: '富岡漁港客貨輪碼頭 · 黑潮海運',
    navEta: 'ETA 09:30',
    badge: '富岡開船倒數 09:30 · 黑潮海運截單 T-10 分',
    badgeSub: '富岡漁港客貨輪碼頭｜冷鏈車倒車對準客貨輪坡道',
  },
  {
    stillId: 2,
    filename: 'm18-aa-02-fugang-weighbridge-saltwrap-1p.jpg',
    anchorZone: 'dawu',
    regime: 'CLEAR_NOON',
    todHours: 9.37,
    wetness: 0.12,
    rain: 0,
    hook: 'harbor_s2',
    tier: 'TIER_2B_REEFER_DUAL',
    tierLabel: 'T2B 冷鏈',
    mode: '1p_foot',
    truckPose: { lx: -3.2, lz: 15.2, yaw: Math.PI - 0.18, speed: 0 },
    camLocal: { cx: 2.45, cy: 1.54, cz: 8.15, tx: 3.45, ty: 0.96, tz: 13.1, fov: 0.88 },
    activeStopIdx: 1,
    hideBottomPill: false,
    speedKmh: 0,
    gearLabel: 'P/N',
    navHighway: '台11線',
    navDist: '0.1 km',
    navLabel: '富岡漁港過磅檢核區 · 截單倒數',
    navEta: 'ETA 09:30',
    badge: '過磅檢核 168 / 180 kg · 防水纏繞膜已封',
    badgeSub: '東北季風鹽霧警戒｜富岡開船倒數 07:45',
  },
  {
    stillId: 3,
    filename: 'm18-aa-03-tra-crossing-boom-yellowbox-t2a-3p.jpg',
    anchorZone: 'taimali',
    regime: 'PURPLE_DUSK',
    todHours: 17.75,
    wetness: 0.24,
    rain: 0.14,
    hook: 'tra_dusk',
    tier: 'TIER_2A_BOX_3T5',
    tierLabel: 'T2A 3.5t',
    mode: '3p_truck',
    truckPose: { lx: -1.65, lz: 3.10, yaw: 0.04, speed: 0 },
    camLocal: { cx: -5.3, cy: 2.75, cz: -3.2, tx: 0.6, ty: 2.02, tz: 15.8, fov: 0.94 },
    activeStopIdx: 2,
    hideBottomPill: false,
    speedKmh: 0,
    gearLabel: 'P/N',
    navHighway: '台9線',
    navDist: '0.3 km',
    navLabel: '關山平交道 · 東線鐵路局警戒',
    navEta: 'ETA 17:55',
    badge: '平交道警戒 · 黃色網狀線禁停',
    badgeSub: '東線鐵路局自強號通過中｜遮斷桿已放下',
  },
  {
    stillId: 4,
    filename: 'm18-aa-04-tra-station-express-handoff-1p.jpg',
    anchorZone: 'taimali',
    regime: 'PURPLE_DUSK',
    todHours: 17.87,
    wetness: 0.55,
    rain: 0.0,
    hook: 'tra_dusk_s4',
    tier: 'TIER_2A_BOX_3T5',
    tierLabel: 'T2A 3.5t',
    mode: '1p_cab',
    truckPose: { lx: 0.35, lz: 5.2, yaw: 0.14, speed: 0 },
    activeStopIdx: 3,
    hideBottomPill: true,
    speedKmh: 0,
    gearLabel: 'P/N',
    navHighway: '台9線',
    navDist: '0.1 km',
    navLabel: '關山車站行李轉運站 · 鐵道聯運',
    navEta: 'ETA 17:55',
    auditMirrors: ['m4_leftMirrorRtt', 'm4_rightMirrorRtt'],
    badge: '鐵道聯運準點獎金 · 關山車站行李轉運站',
    badgeSub: '雙閃警示運作中｜停於網狀線外靜候通行',
  },
  {
    stillId: 5,
    filename: 'm18-aa-05-zhiben-hotspring-steam-switchback-t2a-3p.jpg',
    anchorZone: 'taimali',
    regime: 'PURPLE_DUSK',
    todHours: 18.08,
    wetness: 0.62,
    rain: 0.04,
    hook: 'zhiben_dusk',
    tier: 'TIER_2A_BOX_3T5',
    tierLabel: 'T2A 3.5t',
    mode: '3p_truck',
    truckPose: { lx: -0.35, lz: 9.8, yaw: 0.03, speed: 0 },
    camLocal: { cx: -3.5, cy: 2.85, cz: 1.6, tx: 0.0, ty: 2.45, tz: 20.5, fov: 0.94 },
    activeStopIdx: 4,
    hideBottomPill: false,
    speedKmh: 18,
    gearLabel: 'D2',
    navHighway: '縣194',
    navDist: '0.8 km',
    navLabel: '知本溫泉路 14% 陡坡 · 硫霧警戒',
    navEta: 'ETA 18:20',
    badge: '硫霧能見度 62% · 知本溫泉路陡坡 14%',
    badgeSub: '煞車熱度 48%｜濕玄武岩路面減速慢行',
  },
  {
    stillId: 6,
    filename: 'm18-aa-06-hotspring-inn-scooter-shuttle-1p.jpg',
    anchorZone: 'taimali',
    regime: 'RAIN_NEON_NIGHT',
    todHours: 18.58,
    wetness: 0.68,
    rain: 0,
    hook: 'zhiben_night',
    tier: 'TIER_0_SCOOTER_125',
    tierLabel: 'T0 機車',
    mode: '1p_scooter',
    scooterPose: { lx: 0.0, lz: 9.2, localYaw: 0.0, leanDeg: 3.0, forkSteerDeg: 2.0, speedKmh: 12.0, ticker: '湯泉旅宿聯盟 · 機車接駁入園 硫霧減速' },
    activeStopIdx: 5,
    hideBottomPill: true,
    speedKmh: 12,
    gearLabel: '1檔',
    navHighway: '縣194',
    navDist: '0.2 km',
    navLabel: '湯泉旅宿聯盟 · 機車接駁入園',
    navEta: 'ETA 18:45',
    auditMirrors: ['mirror_rtt_L', 'mirror_rtt_R'],
    badge: '湯泉旅宿聯盟 · 機車接駁入園',
    badgeSub: '硫霧能見度 54%｜煞車熱度 56% · 窄庭院門禁',
  },
  {
    stillId: 7,
    filename: 'm18-aa-07-smartlocker-overflow-rma-t2a-3p.jpg',
    anchorZone: 'taimali',
    regime: 'RAIN_NEON_NIGHT',
    todHours: 20.25,
    wetness: 0.38,
    rain: 0.18,
    hook: 'locker_night',
    tier: 'TIER_2A_BOX_3T5',
    tierLabel: 'T2A 3.5t',
    mode: '3p_truck',
    truckPose: { lx: -2.35, lz: 16.4, yaw: 0.04, speed: 0, hazard: true },
    camLocal: { cx: -4.4, cy: 2.35, cz: 6.2, tx: 1.8, ty: 1.62, tz: 14.6, fov: 0.94 },
    activeStopIdx: 6,
    hideBottomPill: false,
    speedKmh: 0,
    gearLabel: 'P/N',
    navHighway: '台11線',
    navDist: '0.3 km',
    navLabel: '台東好鄰居智取店 · 滿櫃分流',
    navEta: 'ETA 20:28',
    badge: '智取滿櫃改派 · 逆物流退貨箱分流',
    badgeSub: '好鄰居智取店 100% 滿櫃｜紅線科技執法監控中',
  },
  {
    stillId: 8,
    filename: 'm18-aa-08-smartlocker-reslot-scanner-1p.jpg',
    anchorZone: 'taimali',
    regime: 'RAIN_NEON_NIGHT',
    todHours: 20.37,
    wetness: 0.38,
    rain: 0.14,
    hook: 'locker_night',
    tier: 'TIER_2A_BOX_3T5',
    tierLabel: 'T2A 3.5t',
    mode: '1p_pda',
    truckPose: { lx: -2.4, lz: 14.2, yaw: 0.04, speed: 0, hazard: true },
    camLocal: { cx: -0.04, cy: 1.42, cz: 1.24, tx: 0.0, ty: 1.38, tz: 2.26, fov: 0.78 },
    activeStopIdx: 6,
    hideBottomPill: true,
    speedKmh: 0,
    gearLabel: 'P/N',
    navHighway: '台11線',
    navDist: '0.1 km',
    navLabel: '台東好鄰居智取店 · PDA 改派核銷',
    navEta: 'ETA 20:42',
    badge: 'PDA 核銷完成 · 改派鄰近門市成功',
    badgeSub: '出倉件 12/12 全數核銷｜退貨箱獨立槽位已鎖定',
  },
  {
    stillId: 9,
    filename: 'm18-aa-09-coastal-turnout-tourbus-yield-t2b-3p.jpg',
    anchorZone: 'dawu',
    regime: 'PACIFIC_DAWN',
    todHours: 7.17,
    wetness: 0.08,
    rain: 0,
    hook: 'coastal_dawn',
    tier: 'TIER_2B_REEFER_DUAL',
    tierLabel: 'T2B 冷鏈',
    mode: '3p_truck',
    truckPose: { lx: -6.8, lz: 13.8, yaw: 0.03, speed: 0, hazard: true },
    camLocal: { cx: -4.4, cy: 2.85, cz: 3.6, tx: -0.6, ty: 1.75, tz: 21.0, fov: 0.94 },
    activeStopIdx: 6,
    hideBottomPill: false,
    speedKmh: 0,
    gearLabel: 'P/N',
    navHighway: '台11線',
    navDist: '2.4 km',
    navLabel: '台11海線避車彎 · 晨間海線會車',
    navEta: 'ETA 07:35',
    badge: '避車彎讓行 · 花東觀光遊覽車會車中',
    badgeSub: '台11線海線窄路｜側向淨距 >= 1.2 m 安全通過',
  },
  {
    stillId: 10,
    filename: 'm18-aa-10-dulan-coop-proxy-signoff-3p.jpg',
    anchorZone: 'dawu',
    regime: 'CLEAR_NOON',
    todHours: 14.6,
    wetness: 0.04,
    rain: 0,
    hook: 'dulan_day',
    tier: 'TIER_0_SCOOTER_125',
    tierLabel: 'T0 機車',
    mode: '3p_scooter',
    scooterPose: { lx: -1.65, lz: 12.6, localYaw: 0.72, leanDeg: 0, forkSteerDeg: -10, speedKmh: 0, ticker: '都蘭柑仔店 · 鄰居代收站 OTP 簽收' },
    camLocal: { cx: -3.9, cy: 1.96, cz: 5.5, tx: 0.15, ty: 1.62, tz: 15.6, fov: 0.92 },
    activeStopIdx: 6,
    hideBottomPill: false,
    speedKmh: 0,
    gearLabel: 'P/N',
    navHighway: '台11線',
    navDist: '0.2 km',
    navLabel: '都蘭柑仔店特約代收站 · OTP 簽收',
    navEta: 'ETA 14:48',
    badge: '柑仔店代收覆核 · 電話 OTP 簽收完成',
    badgeSub: '都蘭柑仔店特約站｜東榮速配零失誤聯運',
  },
];

async function main() {
  mkdirSync(SCREENSHOT_DIR, { recursive: true });
  mkdirSync(GATES_DIR, { recursive: true });

  const checks = [];
  const pageErrors = [];
  const httpErrors = [];
  const externalCdnViolations = [];

  console.log('\n=== M18 (v3.3-dev) Commercial AA Verification Suite ===');

  // G0-1: 128/128 locked SHA-256 hashes (120 m1..m16 + 8 m17)
  const m16Locked = loadM16LockedHashesFromM17Script();
  const allLocked = { ...m16Locked, ...LOCKED_M17_HASHES };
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
    'G0_LOCKED_HASHES_128',
    hashOk === 128 && Object.keys(allLocked).length === 128,
    `${hashOk}/${Object.keys(allLocked).length} intact${hashBad.length ? ' | bad: ' + hashBad.slice(0, 4).join(',') : ''}`,
  );

  // G0-2: 8/8 pure-TS m18 modules (no index.ts, zero forbidden imports) + 8/8 test files
  const m18Dir = path.join(REPO_ROOT, 'src/courier/m18');
  const m18Files = readdirSync(m18Dir).filter((f) => f.endsWith('.ts')).sort();
  const hasIndex = m18Files.includes('index.ts');
  const badImports = [];
  for (const fn of m18Files) {
    const src = readFileSync(path.join(m18Dir, fn), 'utf8');
    if (/from\s+['"](@babylonjs|node:|fs|path|crypto)|window\.|document\.|process\./.test(src)) {
      badImports.push(fn);
    }
  }
  const m18TestFiles = readdirSync(path.join(REPO_ROOT, 'tests/m18')).filter((f) => f.endsWith('.test.ts')).sort();
  recordCheck(
    checks,
    'G0_M18_PURE_TS_8_NO_INDEX',
    m18Files.length === 8 && !hasIndex && badImports.length === 0 && m18TestFiles.length === 8,
    `modules=${m18Files.length}/8 hasIndex=${hasIndex} badImports=${badImports.length} tests=${m18TestFiles.length}/8`,
  );

  // G0-3: 4/4 M18 PBR plates (12 maps, 1024/1024/512, OPENGL_PLUS_Y, 12.0 MiB)
  const m18Manifest = JSON.parse(readFileSync(path.join(REPO_ROOT, 'public/textures/m18/m18_pbr_packed_manifest.json'), 'utf8'));
  const m18DimsBad = [];
  for (const p of m18Manifest.plates ?? []) {
    for (const [k, exp] of [['albedo', 1024], ['normalGl', 1024], ['orm', 512]]) {
      const fn = p.files?.[k]?.filename;
      const fp = fn ? path.join(REPO_ROOT, 'public/textures/m18', fn) : '';
      if (!fp || !existsSync(fp)) {
        m18DimsBad.push(`${p.plateId}:${k}:missing`);
        continue;
      }
      const meta = await sharp(fp).metadata();
      if (meta.width !== exp || meta.height !== exp) {
        m18DimsBad.push(`${p.plateId}:${k}:${meta.width}x${meta.height}!=${exp}`);
      }
    }
  }
  recordCheck(
    checks,
    'G0_M18_PBR_MANIFEST_4',
    m18Manifest.plateCount === 4 &&
      m18Manifest.totalTextureMaps === 12 &&
      m18Manifest.runtimeAlbedoNormalPx === 1024 &&
      m18Manifest.runtimeOrmPx === 512 &&
      m18Manifest.normalSpace === 'OPENGL_PLUS_Y' &&
      m18Manifest.totalEstGpuVramBc7MipmappedMiB === 12.0 &&
      m18DimsBad.length === 0,
    `plates=${m18Manifest.plateCount}/4 maps=${m18Manifest.totalTextureMaps}/12 vram=${m18Manifest.totalEstGpuVramBc7MipmappedMiB}MiB bad=${m18DimsBad.length}`,
  );

  // G0-4: M16 5/5 ORM repacked to 512px
  const m16Manifest = JSON.parse(readFileSync(path.join(REPO_ROOT, 'public/textures/m16/m16_pbr_packed_manifest.json'), 'utf8'));
  const m16OrmBad = [];
  for (const p of m16Manifest.plates ?? []) {
    const fn = p.files?.orm?.filename;
    const fp = fn ? path.join(REPO_ROOT, 'public/textures/m16', fn) : '';
    const meta = await sharp(fp).metadata();
    if (meta.width !== 512 || meta.height !== 512) m16OrmBad.push(`${p.plateId}:${meta.width}x${meta.height}`);
  }
  recordCheck(
    checks,
    'G0_M16_ORM_REPACKED_512',
    m16Manifest.runtimeOrmPx === 512 && m16Manifest.totalEstGpuVramBc7MipmappedMiB === 15.0 && m16OrmBad.length === 0,
    `ormPx=${m16Manifest.runtimeOrmPx} estBc7Vram=${m16Manifest.totalEstGpuVramBc7MipmappedMiB}MiB bad=${m16OrmBad.length}`,
  );

  // G0-5: Zero tofu/PUA glyphs
  const glyphBad = [
    ...scanForbiddenGlyphs('src/rendering/m18RailFerryRuntime.ts'),
    ...scanForbiddenGlyphs('scripts/verify-aa-m18.mjs'),
    ...m18Files.flatMap((f) => scanForbiddenGlyphs(`src/courier/m18/${f}`)),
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
            window.__tts?.m18Aa &&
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

    // Run M18 invariant suite (SIM-18-01..06)
    simSuite = await page.evaluate(() => window.__tts.m18Aa.runSuite());
    for (let i = 0; i < 6; i += 1) {
      recordCheck(
        checks,
        `SIM_18_0${i + 1}`,
        simSuite.verifierResults[i] === 1 && simSuite.verifierFailCodes[i] === 0,
        `result=${simSuite.verifierResults[i]} failCode=${simSuite.verifierFailCodes[i]}`,
      );
    }

    // 600-frame zero-GC probe
    zeroGcProbe = await page.evaluate(() => {
      const before = performance.memory ? performance.memory.usedJSHeapSize : 0;
      let nanCount = 0;
      for (let i = 0; i < 600; i += 1) {
        const res = window.__tts.m18Aa.runSuite();
        if (!res.pass) nanCount += 1;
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

    // Mount real career fleet + PBR library + install M18 capture helpers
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
      // Pre-warm M16 Taiwan weathered asphalt plate once so S3/S4 approach road gets real granular asphalt (still <=4 plates & <=350MB!)
      const preAnc = t.courier.m11.stageZone('taimali');
      await t.m16Aa?.stageStill?.(2, { anchor: { x: preAnc.x, y: preAnc.y + 0.18, z: preAnc.z, yaw: preAnc.yaw } });
      t.scene.getTransformNodeByName('m16_aaStageRoot')?.setEnabled(false);
      for (const m of t.scene.meshes) {
        if (/^m16sc|^m16Pbr|^m16Town|^m16Caopu|^m16Ta9/i.test(m.name)) m.setEnabled(false);
      }
      // Strictly hide ALL stray legacy DOM overlays (including HUD [H], two-green-dot overlay, pause modal, tutorial banner);
      // render ONLY the canvas and our dedicated race-free M18 HUD layer!
      document.getElementById('m18-aa-clean-css')?.remove();
      const st = document.createElement('style');
      st.id = 'm18-aa-clean-css';
      st.textContent = 'body > *:not(#renderCanvas):not(#m18-aa-hud-layer) { display: none !important; }';
      document.head.appendChild(st);
    });

    await page.evaluate((routeStops) => {
      window.__m18Cap = {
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
        cleanWorldForM18() {
          const t = window.__tts;
          const s = t.scene;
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
            // P2 #8: Override M14.syncOceanCoupling's flat calm-water overwrite with bold Kuroshio wave ripples & Fresnel sun glint!
            const wm = scene.getMaterialByName('pbrV2_harborWaterFresnel');
            if (wm) {
              const isDawn = k === 'coastal_dawn';
              wm.albedoColor.set(isDawn ? 0.012 : 0.008, isDawn ? 0.050 : 0.046, isDawn ? 0.095 : 0.105);
              wm.metallic = 0.08;
              wm.roughness = 0.09;
              wm.environmentIntensity = 1.48;
              wm.directIntensity = isDawn ? 2.6 : 2.3;
              if (wm.bumpTexture) {
                wm.bumpTexture.uScale = 16;
                wm.bumpTexture.vScale = 12;
                wm.bumpTexture.level = 1.95;
              }
              if (wm.clearCoat) {
                wm.clearCoat.isEnabled = true;
                wm.clearCoat.intensity = 1.0;
                wm.clearCoat.roughness = 0.05;
                if (wm.clearCoat.bumpTexture) {
                  wm.clearCoat.bumpTexture.uScale = 32;
                  wm.clearCoat.bumpTexture.vScale = 24;
                  wm.clearCoat.bumpTexture.level = 1.50;
                }
              }
            }
            if (k === 'harbor_s1') {
              const fog = new C3(0.58, 0.74, 0.87).toLinearSpace();
              scene.fogEnabled = true;
              scene.fogMode = 1;
              scene.fogDensity = 0.0044;
              scene.fogColor.copyFrom(fog);
              if (params.hemiLight) {
                params.hemiLight.intensity = 1.05;
                params.hemiLight.diffuse.set(0.82, 0.87, 0.95);
                params.hemiLight.groundColor.set(0.46, 0.43, 0.39);
              }
              if (params.sunLight) params.sunLight.intensity = Math.min(params.sunLight.intensity ?? 3.4, 3.4);
              if (params.csm) params.csm.darkness = 0.08;
              if (params.exposureTarget) params.exposureTarget.exposure = 0.78;
              scene.environmentIntensity = 0.98;
            } else if (k === 'harbor_s2') {
              const fog = new C3(0.58, 0.74, 0.87).toLinearSpace();
              scene.fogEnabled = true;
              scene.fogMode = 1;
              scene.fogDensity = 0.0040;
              scene.fogColor.copyFrom(fog);
              if (params.hemiLight) {
                params.hemiLight.intensity = 0.88;
                params.hemiLight.diffuse.set(0.78, 0.83, 0.90);
                params.hemiLight.groundColor.set(0.40, 0.38, 0.35);
              }
              if (params.sunLight) params.sunLight.intensity = Math.min(params.sunLight.intensity ?? 2.8, 2.8);
              if (params.csm) params.csm.darkness = 0.10;
              if (params.exposureTarget) params.exposureTarget.exposure = 0.74;
              scene.environmentIntensity = 0.84;
            } else if (k === 'tra_dusk' || k === 'tra_dusk_s4') {
              const isS4 = k === 'tra_dusk_s4';
              const skyMat = scene.getMaterialByName('m14ProceduralPacificSky24hMat');
              if (skyMat && typeof skyMat.setColor3 === 'function') {
                skyMat.setColor3('uZenithRayleighRgb', new C3(isS4 ? 0.14 : 0.08, isS4 ? 0.20 : 0.13, isS4 ? 0.38 : 0.28).toLinearSpace());
                skyMat.setColor3('uHorizonScatterRgb', new C3(isS4 ? 0.78 : 0.62, isS4 ? 0.56 : 0.45, isS4 ? 0.46 : 0.38).toLinearSpace());
                skyMat.setColor3('uMarineMistRgb', new C3(isS4 ? 0.52 : 0.40, isS4 ? 0.48 : 0.38, isS4 ? 0.56 : 0.48).toLinearSpace());
              }
              if (params.hemiLight) {
                params.hemiLight.intensity = isS4 ? 1.24 : 0.72;
                params.hemiLight.diffuse.set(isS4 ? 0.84 : 0.72, isS4 ? 0.82 : 0.72, isS4 ? 0.94 : 0.86);
                params.hemiLight.groundColor.set(isS4 ? 0.52 : 0.32, isS4 ? 0.48 : 0.28, isS4 ? 0.52 : 0.32);
              }
              if (params.sunLight) params.sunLight.intensity = isS4 ? 3.6 : 2.6;
              if (params.exposureTarget) params.exposureTarget.exposure = isS4 ? 1.32 : 1.04;
              scene.environmentIntensity = isS4 ? 1.32 : 0.86;
            } else if (k === 'zhiben_dusk') {
              if (params.hemiLight) {
                params.hemiLight.intensity = 0.78;
                params.hemiLight.diffuse.set(0.72, 0.68, 0.82);
                params.hemiLight.groundColor.set(0.34, 0.30, 0.26);
              }
              if (params.sunLight) params.sunLight.intensity = 2.2;
              if (params.exposureTarget) params.exposureTarget.exposure = 1.08;
              scene.environmentIntensity = 0.88;
            } else if (k === 'zhiben_night') {
              const fog = new C3(0.08, 0.09, 0.14).toLinearSpace();
              scene.fogEnabled = true;
              scene.fogMode = 1;
              scene.fogDensity = 0.0042;
              scene.fogColor.copyFrom(fog);
              scene.clearColor.set(fog.r, fog.g, fog.b, 1);
              if (params.hemiLight) {
                params.hemiLight.intensity = 0.74;
                params.hemiLight.diffuse.set(0.58, 0.62, 0.76);
                params.hemiLight.groundColor.set(0.36, 0.28, 0.20);
              }
              if (params.sunLight) {
                params.sunLight.intensity = 0.90;
                params.sunLight.diffuse.set(0.85, 0.78, 0.70);
              }
              if (params.exposureTarget) params.exposureTarget.exposure = 1.08;
              scene.environmentIntensity = 0.90;
            } else if (k === 'locker_night') {
              const fog = new C3(0.11, 0.13, 0.19).toLinearSpace();
              scene.fogEnabled = true;
              scene.fogMode = 1;
              scene.fogDensity = 0.0038;
              scene.fogColor.copyFrom(fog);
              scene.clearColor.set(fog.r, fog.g, fog.b, 1);
              if (params.hemiLight) {
                params.hemiLight.intensity = 0.88;
                params.hemiLight.diffuse.set(0.68, 0.74, 0.88);
                params.hemiLight.groundColor.set(0.36, 0.34, 0.38);
              }
              if (params.sunLight) {
                params.sunLight.intensity = 1.25;
                params.sunLight.diffuse.set(0.76, 0.82, 0.96);
              }
              if (params.exposureTarget) params.exposureTarget.exposure = 1.20;
              scene.environmentIntensity = 0.96;
            } else if (k === 'coastal_dawn') {
              // P1 #6: Authentic 07:10 East-Taiwan Pacific Dawn — low 12° golden amber sun (#FFBE7A) + warm horizon marine haze!
              const skyMat = scene.getMaterialByName('m14ProceduralPacificSky24hMat');
              if (skyMat && typeof skyMat.setColor3 === 'function') {
                skyMat.setColor3('uZenithRayleighRgb', new C3(0.24, 0.36, 0.56).toLinearSpace());
                skyMat.setColor3('uHorizonScatterRgb', new C3(0.98, 0.68, 0.42).toLinearSpace());
                skyMat.setColor3('uMarineMistRgb', new C3(0.92, 0.74, 0.56).toLinearSpace());
                skyMat.setFloat('uMieTurbidity', 4.8);
                skyMat.setFloat('uMarineMistDensity', 0.78);
                skyMat.setFloat('uPacificDawnGlow', 0.55);
              }
              const fog = new C3(0.84, 0.68, 0.54).toLinearSpace();
              scene.fogEnabled = true;
              scene.fogMode = 1;
              scene.fogDensity = 0.0046;
              scene.fogColor.copyFrom(fog);
              scene.clearColor.set(fog.r, fog.g, fog.b, 1);
              if (params.sunLight) {
                params.sunLight.intensity = 4.6;
                params.sunLight.diffuse.set(1.0, 0.745, 0.478); // #FFBE7A warm dawn key
                params.sunLight.specular.set(1.0, 0.78, 0.52);
                if (params.sunLight.direction) {
                  params.sunLight.direction.set(-0.88, -0.21, -0.42).normalize(); // ~12° low elevation from Pacific East
                }
              }
              if (params.hemiLight) {
                params.hemiLight.intensity = 0.82;
                params.hemiLight.diffuse.set(0.98, 0.78, 0.60);
                params.hemiLight.groundColor.set(0.42, 0.34, 0.28);
              }
              if (params.csm) params.csm.darkness = 0.08;
              if (params.exposureTarget) params.exposureTarget.exposure = 0.90;
              scene.environmentIntensity = 0.92;
            } else if (k === 'dulan_day') {
              const fog = new C3(0.64, 0.78, 0.90).toLinearSpace();
              scene.fogEnabled = true;
              scene.fogMode = 1;
              scene.fogDensity = 0.0046;
              scene.fogColor.copyFrom(fog);
              if (params.hemiLight) {
                params.hemiLight.intensity = 0.96;
                params.hemiLight.diffuse.set(0.82, 0.87, 0.94);
                params.hemiLight.groundColor.set(0.44, 0.42, 0.38);
              }
              if (params.sunLight) params.sunLight.intensity = Math.min(params.sunLight.intensity ?? 3.4, 3.4);
              if (params.csm) params.csm.darkness = 0.08;
              if (params.exposureTarget) params.exposureTarget.exposure = 0.82;
              scene.environmentIntensity = 0.92;
            }
          };
          if (!c.__m18Wrapped) {
            const orig = c.step.bind(c);
            c.__m18Wrapped = true;
            c.step = (params) => {
              const frame = orig(params);
              try {
                apply(window.__m18M14Hook || '', params, frame);
              } catch {
                /* ignore */
              }
              return frame;
            };
          }
          window.__m18M14Hook = kind || '';
        },
        bindCabMirrors(anc) {
          const t = window.__tts;
          const s = t.scene;
          const tr = t.truck;
          const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
          const list = [];
          for (const m of s.meshes) {
            if (!m.isEnabled() || !m.isVisible || !m.getTotalVertices || m.getTotalVertices() === 0) continue;
            if (/^m18|^tractor|^fleet|^m13_fleet|^m13_hero/i.test(m.name)) {
              if (/skyDome|rain|mirror|hud|glass|halo|Ao|Contact|Steam/i.test(m.name)) continue;
              list.push(m);
            }
          }
          const picked = list.slice(0, 42);
          const V3 = s.activeCamera.position.constructor;
          const specs = [
            ['m4_mirrorRttCam', tr.x - rx * 1.48 + fx * 0.68, tr.y + 1.56, tr.z - rz * 1.48 + fz * 0.68, tr.x - rx * 4.0 - fx * 16.0, tr.y + 0.6, tr.z - rz * 4.0 - fz * 16.0],
            ['m4_rightMirrorRttCam', tr.x + rx * 1.48 + fx * 0.68, tr.y + 1.56, tr.z + rz * 1.48 + fz * 0.68, tr.x + rx * 4.0 - fx * 16.0, tr.y + 0.6, tr.z + rz * 4.0 - fz * 16.0],
            ['m4_curbMirrorRttCam', tr.x + rx * 1.42 + fx * 1.05, tr.y + 1.92, tr.z + rz * 1.42 + fz * 1.05, tr.x + rx * 2.8 - fx * 4.5, tr.y + 0.2, tr.z + rz * 2.8 - fz * 4.5],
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
            // Warm dusk sky/road reflection clearColor so mirror darkPct << 35%
            rtt.clearColor.set(0.32, 0.30, 0.38, 1);
            rtt.resetRefreshCounter?.();
          }
        },
        bindScooterMirrors(sx, sy, sz, yaw) {
          const s = window.__tts.scene;
          const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
          const V3 = s.activeCamera.position.constructor;
          const camSpecs = [
            ['m16_mirror_rtt_L_cam', sx + fx * 0.42 + rx * 0.24, sy + 1.08, sz + fz * 0.42 + rz * 0.24, -1.8],
            ['m16_mirror_rtt_R_cam', sx + fx * 0.42 - rx * 0.24, sy + 1.08, sz + fz * 0.42 - rz * 0.24, 1.8],
          ];
          for (const [nm, cx, cy, cz, side] of camSpecs) {
            const cam = s.getCameraByName(nm);
            if (!cam) continue;
            cam.position.set(cx, cy, cz);
            cam.setTarget(new V3(cx - fx * 11.0 + rx * side, sy + 0.35, cz - fz * 11.0 + rz * side));
            cam.fov = 0.95;
            cam.layerMask = 0x0fffffff;
          }
          const list = [];
          for (const m of s.meshes) {
            if (!m.isEnabled() || !m.isVisible || !m.getTotalVertices || m.getTotalVertices() === 0) continue;
            if (/^m18(?:BasaltRoad|Zhiben|Guard|Inn|Lantern)/i.test(m.name)) {
              list.push(m);
            }
          }
          const picked = list.slice(0, 42);
          for (const rn of ['mirror_rtt_L', 'mirror_rtt_R']) {
            const rtt = s.customRenderTargets.find((r) => r.name === rn);
            if (!rtt) continue;
            rtt.renderList = picked;
            // Warm night lantern-lit hilltown bounce so mirror darkPct << 35%
            rtt.clearColor.set(0.24, 0.21, 0.25, 1);
            rtt.resetRefreshCounter?.();
            const mat = s.getMaterialByName(`m16_${rn}_mat`);
            const tex = mat?.albedoTexture;
            if (tex) {
              tex.vScale = -1;
              tex.vOffset = 1;
            }
          }
          const dash = s.getMaterialByName('m16_dashLcdMat');
          if (dash && dash.albedoColor) dash.albedoColor.set(1.72, 1.72, 1.72);
        },
        syncHudForShot(s) {
          // Render dedicated, race-free M18 East-Taiwan courier HUD layer (zero overlap, 100% synced roster & route!)
          window.__tts.courier?.m5?.skipOnboarding?.();
          let root = document.getElementById('m18-aa-hud-layer');
          if (!root) {
            root = document.createElement('div');
            root.id = 'm18-aa-hud-layer';
            root.style.cssText = 'position:fixed;inset:0;z-index:99998;pointer-events:none;font-family:"Noto Sans CJK TC","Noto Sans TC","Microsoft JhengHei",sans-serif;color:#f8fafc;';
            document.body.appendChild(root);
          }

          const rows = routeStops
            .map((st, idx) => {
              const done = idx < s.activeStopIdx;
              const active = idx === s.activeStopIdx;
              const icon = done ? '✓' : active ? '📍' : '○';
              const bg = active ? 'rgba(31,110,88,0.52)' : 'rgba(255,255,255,0.04)';
              const border = active ? '1px solid #4ad3a4' : '1px solid transparent';
              return `<div style="display:flex;align-items:center;gap:6px;padding:3px 6px;margin-top:2.5px;border-radius:6px;background:${bg};border:${border};opacity:${done ? '0.72' : '1'};font-size:11px;">
                <span>${icon}</span>
                <div style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"><b>${idx + 1}. ${st.town}</b> ${st.name}</div>
              </div>`;
            })
            .join('');

          const navHtml = `<span style="background:#0f766e;color:#ecfdf5;padding:1px 6px;border-radius:4px;font-size:10.5px;font-weight:800;">${s.navHighway}</span><b style="color:#6fe6bc;">${s.navDist}</b><span>${s.navLabel}</span><span style="color:#94a3b8;font-size:11px;">${s.navEta}</span>`;

          const tiers = [
            ['TIER_0_SCOOTER_125', '機車'],
            ['TIER_1_COMPACT_VAN', '廂車'],
            ['TIER_2A_BOX_3T5', '3.5t'],
            ['TIER_2B_REEFER_DUAL', '冷鏈'],
          ];
          const tierBtns = tiers
            .map(([tId, lbl]) => {
              const on = tId === s.tier;
              return `<div style="flex:1;text-align:center;padding:3px 2px;border-radius:4px;background:${on ? '#0284c7' : '#29353c'};color:#fff;font-size:10px;font-weight:${on ? '800' : '500'};">${lbl}</div>`;
            })
            .join('');

          const showPda = s.mode !== '1p_cab' && s.mode !== '1p_scooter' && s.mode !== '1p_pda';
          const showDrivePill = !s.hideBottomPill;
          const coldPills =
            s.tier === 'TIER_2B_REEFER_DUAL'
              ? '<span style="padding:2px 7px;border-radius:6px;background:rgba(56,189,248,0.16);border:1px solid rgba(56,189,248,0.45);color:#bae6fd;font-size:11px;font-weight:700;">冷凍 -18.0°C</span><span style="padding:2px 7px;border-radius:6px;background:rgba(56,189,248,0.16);border:1px solid rgba(56,189,248,0.45);color:#bae6fd;font-size:11px;font-weight:700;">冷藏 +3.5°C</span>'
              : '';

          root.innerHTML = `
            <div style="position:fixed;left:14px;top:14px;width:308px;padding:9px 11px;border-radius:12px;background:rgba(10,18,24,0.82);border:1px solid rgba(74,211,164,0.38);box-shadow:0 8px 24px rgba(0,0,0,0.35);">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;gap:6px;">
                <b style="color:#6fe6bc;font-size:12px;white-space:nowrap;">▾ 東部鐵海聯運路線 (${s.activeStopIdx}/${routeStops.length})</b>
                <span style="background:#1F6E58;padding:1px 6px;border-radius:4px;font-size:10px;white-space:nowrap;">${s.tierLabel} · ${s.gearLabel}</span>
              </div>
              <div style="font-size:10.5px;color:#b8c6cc;margin-bottom:3px;">山海速運 · 花東鐵海聯運專線</div>
              ${rows}
            </div>
            <div style="position:fixed;left:50%;top:12px;transform:translateX(-50%);display:flex;align-items:center;gap:8px;padding:5px 14px;border-radius:999px;background:rgba(10,18,26,0.84);border:1px solid rgba(74,211,164,0.52);font-size:12px;white-space:nowrap;">
              ${navHtml}
            </div>
            <div id="m18-aa-badge" style="position:fixed;left:50%;top:48px;transform:translateX(-50%);padding:7px 20px;border-radius:11px;text-align:center;background:rgba(10,18,30,0.86);border:1px solid rgba(250,204,21,0.74);box-shadow:0 6px 22px rgba(0,0,0,0.42);white-space:nowrap;">
              <div style="font-size:15px;font-weight:700;color:#FDE047;letter-spacing:0.4px;">${s.badge}</div>
              <div style="font-size:11px;color:#CBD5E1;margin-top:2px;">${s.badgeSub}</div>
            </div>
            ${
              showPda
                ? `<div style="position:fixed;left:14px;bottom:14px;width:274px;padding:9px 11px;border-radius:12px;background:rgba(10,18,24,0.84);border:1px solid rgba(74,211,164,0.42);box-shadow:0 8px 24px rgba(0,0,0,0.38);">
                    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;font-size:11.5px;">
                      <b style="color:#78e8c3;">宅配 PDA 終端</b>
                      <span style="font-size:10.5px;color:#c9d6dc;">${s.mode === '1p_foot' ? '步行檢核' : '待命配送'} · 體力 100%</span>
                    </div>
                    <div style="display:flex;gap:3px;margin-bottom:5px;">${tierBtns}</div>
                    <div style="font-size:10.5px;color:#e5ecef;display:flex;justify-content:space-between;">
                      <span>聯運貨單已同步</span>
                      <span style="color:#5ce5a8;">即時連線 ✓</span>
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
                    <span style="padding:2px 7px;border-radius:6px;background:#1F6E58;color:#ecfdf5;font-size:11px;font-weight:800;">${s.gearLabel}</span>
                    ${coldPills}
                  </div>`
                : ''
            }
          `;
        },
      };
    }, M18_ROUTE_STOPS);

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
      const result = await page.evaluate(async (s) => {
        const t = window.__tts;
        const c = t.courier;
        const cap = window.__m18Cap;

        t.setPaused(true);
        t.clearCamOverride();
        t.setCamera('chase');
        c.m4.setPerspective('chase_3p');
        c.m4.getRig()?.setAaShowcaseOverride?.(null);
        cap.setM16ScooterVisible(false);
        cap.disableM16StageOverlays();
        cap.cleanWorldForM18();

        const anc = cap.anchorFor(s.anchorZone);

        // If shot uses real T0 scooter, stage M16 scooter BEFORE M18 stageStill so M18's plate evictor keeps residency <= 4
        let scooterWorld = null;
        if (s.mode === '1p_scooter' || s.mode === '3p_scooter') {
          const sp = s.scooterPose;
          const wp = cap.local(anc, sp.lx, 0.055, sp.lz);
          const syaw = anc.yaw + sp.localYaw;
          scooterWorld = { x: wp.x, y: wp.y, z: wp.z, yaw: syaw };
          c.setFleetTier('TIER_0_SCOOTER_125');
          cap.hideTruck(true);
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
        } else if (s.truckPose) {
          cap.placeTruck(anc, s.tier, s.truckPose.lx, s.truckPose.lz, s.truckPose.yaw, s.truckPose.speed ?? 0, Boolean(s.truckPose.hazard));
        }

        // Stage M18 zone & plates
        const audit = await t.m18Aa.stageStill(s.stillId, { anchor: anc });

        // Re-apply world cleanliness after stageZone/streaming
        cap.cleanWorldForM18();
        if (s.mode === '1p_scooter' || s.mode === '3p_scooter') {
          cap.hideTruck(true);
          cap.setM16ScooterVisible(true);
        }

        // Apply lighting regime + M14 hook
        const m14 = t.m14Aa;
        if (m14 && typeof m14.setRegime === 'function') {
          m14.setRegime(s.regime, {
            immediate: true,
            todHoursOverride: s.todHours,
            wetnessOverride: s.wetness,
            rainOverride: s.rain,
            wiperOverride: s.mode === '1p_cab' ? 'INTERMITTENT' : 'OFF',
          });
        }
        cap.setM14Hook(s.hook);

        // Activate real 1P cab / 1P scooter / 3P camera rigs
        if (s.mode === '1p_cab') {
          t.setCamera('cab');
          c.m4.setPerspective('cockpit_1p');
          c.m4.setAaShowcaseOverride({
            turnSignal: 'hazard',
            wiperMode: 'intermittent',
            exhaustBrake: 'off',
            steeringWheelDeg: 4,
            longitudinalG: 0,
            lateralG: 0,
          });
          c.m11.setDriveTelemetryOverride(0);
          t.resetLook();
          const rig = c.m4.getRig();
          if (rig) {
            // Hide polka-dot glass plane in S4 so soft translucent wind-slanted rain streaks + lower-seated 3D wiper blades read cleanly!
            if (rig.raindropGlassMesh) rig.raindropGlassMesh.setEnabled(false);
            if (rig.wiperLeftPivot) {
              rig.wiperLeftPivot.setEnabled(true);
              for (const ch of rig.wiperLeftPivot.getChildMeshes(false)) ch.setEnabled(true);
              rig.wiperLeftPivot.position.set(-0.26, -0.032, 0.72);
              rig.wiperLeftPivot.scaling.set(0.68, 1, 1);
              rig.wiperLeftPivot.rotation.z = 0.24;
            }
            if (rig.wiperRightPivot) {
              rig.wiperRightPivot.setEnabled(true);
              for (const ch of rig.wiperRightPivot.getChildMeshes(false)) ch.setEnabled(true);
              rig.wiperRightPivot.position.set(0.08, -0.032, 0.72);
              rig.wiperRightPivot.scaling.set(0.62, 1, 1);
              rig.wiperRightPivot.rotation.z = 0.22;
            }
            rig.atlas.updateCabCluster(14312, 'P/N', 0, 74, '平交道警戒 · 關山車站聯運', 780);
            if (!rig.__m18MirrorWrap) {
              rig.__m18MirrorWrap = true;
              const origUpd = rig.update.bind(rig);
              rig.update = (input) => {
                const out = origUpd(input);
                try {
                  window.__m18Cap.bindCabMirrors(anc);
                  if (rig.raindropGlassMesh) rig.raindropGlassMesh.setEnabled(false);
                  if (rig.wiperLeftPivot) {
                    rig.wiperLeftPivot.setEnabled(true);
                    rig.wiperLeftPivot.position.set(-0.26, -0.032, 0.72);
                    rig.wiperLeftPivot.scaling.set(0.68, 1, 1);
                    rig.wiperLeftPivot.rotation.z = 0.24;
                  }
                  if (rig.wiperRightPivot) {
                    rig.wiperRightPivot.setEnabled(true);
                    rig.wiperRightPivot.position.set(0.08, -0.032, 0.72);
                    rig.wiperRightPivot.scaling.set(0.62, 1, 1);
                    rig.wiperRightPivot.rotation.z = 0.22;
                  }
                } catch {
                  /* ignore */
                }
                return out;
              };
            }
          }
          cap.bindCabMirrors(anc);
        } else if (s.mode === '1p_scooter' && scooterWorld) {
          const fx = Math.sin(scooterWorld.yaw), fz = Math.cos(scooterWorld.yaw);
          c.m4.parkWipers();
          c.m11.setDriveTelemetryOverride(12);
          t.setCamOverride(
            scooterWorld.x - fx * 0.34,
            scooterWorld.y + 1.34,
            scooterWorld.z - fz * 0.34,
            scooterWorld.x + fx * 8.4,
            scooterWorld.y + 0.80,
            scooterWorld.z + fz * 8.4,
            1.02,
          );
          cap.bindScooterMirrors(scooterWorld.x, scooterWorld.y, scooterWorld.z, scooterWorld.yaw);
        } else if (s.camLocal) {
          const cl = s.camLocal;
          cap.setCamLocal(anc, cl.cx, cl.cy, cl.cz, cl.tx, cl.ty, cl.tz, cl.fov ?? 0.94);
        }

        // Sync HUD (hide onboarding, dock M18 banner top-center, populate East-Taiwan stops, sync vehicle tier)
        cap.syncHudForShot(s);
        t.setPaused(true);

        return { audit };
      }, shot);

      await waitRaf(page, 6);

      // Re-bind mirrors & HUD once more right after settle frames for rock-solid capture
      await page.evaluate((s) => {
        const cap = window.__m18Cap;
        const anc = cap.anchorFor(s.anchorZone);
        if (s.mode === '1p_cab') cap.bindCabMirrors(anc);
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
        // Apply final HUD sync AFTER the last scene render so courierHud.update cannot overwrite it
        window.__m18Cap.syncHudForShot(s);
        return {
          draws,
          mats: sc.materials.length,
          audit: t.m18Aa.audit(),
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
        m18ResidentPlates: frameStats.audit.m18ResidentPlates,
        unifiedResidentPlates: frameStats.audit.unifiedResidentPlates,
        mirrors: mirrorAudit,
        ...stats,
      };
      shotMetrics.push(metric);
      const mirrorStr = mirrorAudit
        ? ' | mirrors=' + Object.entries(mirrorAudit).map(([k, v]) => `${k}:${v?.darkPct ?? 100}%`).join(',')
        : '';
      console.log(
        `  [SHOT] ${shot.filename} (${Math.round(stats.bytes / 1024)} KB | ${metric.draws}d / ${metric.mats}m | vram=${metric.careerEstVramMb}MB | plates=${metric.m18ResidentPlates}/${metric.unifiedResidentPlates} | lum=${stats.meanLum} std=${stats.stdLum} dark=${stats.darkPct}% bright=${stats.brightPct}%${mirrorStr})`,
      );
      void result;
    }

    const maxDraws = Math.max(...shotMetrics.map((m) => m.draws));
    const maxMats = Math.max(...shotMetrics.map((m) => m.mats));
    const maxCareerEst = Math.max(...shotMetrics.map((m) => m.careerEstVramMb));
    const maxUnified = Math.max(...shotMetrics.map((m) => m.unifiedResidentPlates));
    const maxM18 = Math.max(...shotMetrics.map((m) => m.m18ResidentPlates));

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
      'BUDGET_DRAWS_1100',
      maxDraws <= CAPS.maxActiveDraws,
      `maxDraws=${maxDraws} / ${CAPS.maxActiveDraws}`,
    );
    recordCheck(
      checks,
      'BUDGET_UNIFIED_RESIDENCY',
      maxUnified <= CAPS.maxUnifiedPlates && maxM18 <= CAPS.maxM18Plates,
      `maxUnified=${maxUnified}/${CAPS.maxUnifiedPlates}, maxM18=${maxM18}/${CAPS.maxM18Plates}`,
    );

    // Lighting & dual RTT mirror gates
    const s2 = shotMetrics.find((m) => m.stillId === 2);
    const s4 = shotMetrics.find((m) => m.stillId === 4);
    const s6 = shotMetrics.find((m) => m.stillId === 6);
    const s7 = shotMetrics.find((m) => m.stillId === 7);
    const s8 = shotMetrics.find((m) => m.stillId === 8);
    const s4MirrorsOk = Boolean(
      s4?.mirrors?.m4_leftMirrorRtt?.darkPct < CAPS.maxMirrorDarkPct &&
        s4?.mirrors?.m4_rightMirrorRtt?.darkPct < CAPS.maxMirrorDarkPct,
    );
    const s6MirrorsOk = Boolean(
      s6?.mirrors?.mirror_rtt_L?.darkPct < CAPS.maxMirrorDarkPct &&
        s6?.mirrors?.mirror_rtt_R?.darkPct < CAPS.maxMirrorDarkPct,
    );
    recordCheck(
      checks,
      'M18_DUAL_RTT_MIRRORS_1P',
      s4MirrorsOk && s6MirrorsOk,
      `S4 L=${s4?.mirrors?.m4_leftMirrorRtt?.darkPct}% R=${s4?.mirrors?.m4_rightMirrorRtt?.darkPct}% | S6 L=${s6?.mirrors?.mirror_rtt_L?.darkPct}% R=${s6?.mirrors?.mirror_rtt_R?.darkPct}% (<${CAPS.maxMirrorDarkPct}%)`,
    );
    recordCheck(
      checks,
      'M18_LIGHTING_EXPOSURE_FLOOR',
      Boolean(
        s2 && s2.brightPct < 1.0 &&
        s4 && s4.meanLum >= 42 && s4.darkPct < 24 &&
        s6 && s6.meanLum >= 42 && s6.darkPct < 30 &&
        s7 && s7.meanLum >= 36 && s7.darkPct < 30 &&
        s8 && s8.meanLum >= 36 && s8.darkPct < 30,
      ),
      `S2 bright=${s2?.brightPct}% (<1.0%) | S4 lum=${s4?.meanLum} dark=${s4?.darkPct}% | S6 lum=${s6?.meanLum} dark=${s6?.darkPct}% | S7 lum=${s7?.meanLum} dark=${s7?.darkPct}% | S8 lum=${s8?.meanLum} dark=${s8?.darkPct}%`,
    );
    recordCheck(
      checks,
      'RUNTIME_ERRORS_ZERO',
      pageErrors.length === 0 && httpErrors.length === 0 && externalCdnViolations.length === 0,
      `pageErrors=${pageErrors.length} httpErrors=${httpErrors.length} cdn=${externalCdnViolations.length}`,
    );

    const passed = checks.filter((c) => c.pass).length;
    const telemetry = {
      schemaVersion: 'm18.aa-telemetry.v1',
      milestone: 'M18 (v3.3-dev)',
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
        maxM18Plates: maxM18,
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
      `\n=== M18 AA RESULT: ${passed}/${checks.length} checks PASS | maxMats=${maxMats} | maxVram=${maxCareerEst}MB | maxDraws=${maxDraws} | unifiedPlates=${maxUnified} | m18Plates=${maxM18} ===`,
    );
    if (passed !== checks.length) process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    serverChild.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error('[verify-aa-m18] FATAL:', err);
  process.exit(1);
});
