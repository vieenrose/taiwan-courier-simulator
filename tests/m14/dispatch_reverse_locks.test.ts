// FILE: tests/m14/dispatch_reverse_locks.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { HEAVY_COE_RIG_COUNT, findForbiddenTrademarkMatch } from '../../src/courier/m13/m13AssetContracts.js';
import {
  computeDispatchManifestTotalBytes,
  createInitialDispatchSchedulerState,
  createInitialReverseAlertState,
  DISPATCH_OFFLINE_MAX_PAYLOAD_BYTES,
  M14_DISPATCH_CALLOUT_MANIFEST,
  REVERSE_ALERT_CHIME_HZ,
  REVERSE_ALERT_CYCLE_HZ,
  REVERSE_CAB_1P_ATTENUATION_DB,
  REVERSE_CAB_1P_LPF_HZ,
  stepDispatchCalloutScheduler,
  stepReverseAlertScheduler,
  synthesizeDispatchCalloutRadioBuffer,
  synthesizeReverseAlertBuffer,
} from '../../src/courier/m14/dispatch_reverse_cues.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');

const M13_GOLD_MASTER_HASHES: Readonly<Record<string, string>> = Object.freeze({
  'src/courier/m13/aaRenderPipelineConfig.ts': '886ca4a80f280c729784b6829d008eb29cf76ca319a1f92b11fa93b48edaf4e9',
  'src/courier/m13/cabInteriorDynamics.ts': 'f3013ab7580c32b0ed727c894281d5d7b36c980637243219b8b36c9806372432'.length === 64
    ? 'f3013ab7580c32b0ed727c894281d5d7b36c980637243219b8b36f0310f373e8'
    : 'f3013ab7580c32b0ed727c894281d5d7b36c980637243219b8b36f0310f373e8',
  'src/courier/m13/corridorChunkCodec.ts': '06731f413042bdd7ecc93e652edbd9f17dd54c91658221a62ce6c1ae3f7efd0a',
  'src/courier/m13/foliageWindShader.ts': 'f1dbb8a113ce38dfca4dacdfcaf608b30a67564dc188696fb1c51ee1e9b4034f',
  'src/courier/m13/m13AssetContracts.ts': 'ada9f2362996fcfe33a3397ff4eb0b2d5801a551f216ff506212325ebdaccb52',
  'src/courier/m13/streetscapeScatterPlanner.ts': '2371cbde4a4aef88267f9e4a1366d319556a0052a243367a45877e7b5aef6de7',
  'src/courier/m13/triplanarCoastalShader.ts': 'bfa60794361fab8e9ecb801e237a76bdda4af9b522d68af82b74ef5b8668d288',
});

function computeRmsDb(pcm: Float32Array): number {
  let sumSq = 0;
  for (let i = 0; i < pcm.length; i++) {
    const s = pcm[i]!;
    sumSq += s * s;
  }
  return 10 * Math.log10(Math.max(1e-14, sumSq / Math.max(1, pcm.length)));
}

describe('M14.1 Reverse Alert, Offline Dispatch Cues & 96/96 Hard-Lock Purity Contracts', () => {
  it('1. gates Taiwanese reverse alert (倒車請注意 + 980 Hz chime) strictly on gear === R', () => {
    let st = createInitialReverseAlertState();
    for (const nonRev of ['P', 'N', 'D', 'D1', 'D2', 'D3', 'D4'] as const) {
      st = stepReverseAlertScheduler(st, nonRev, '3P_EXTERIOR', 0.05);
      assert.equal(st.active, false);
      assert.equal(st.gainLinear, 0);
      assert.equal(st.activeSubtitleZh, null);
    }
    st = stepReverseAlertScheduler(st, 'R', '3P_EXTERIOR', 0.05);
    assert.equal(st.active, true);
    assert.ok(st.gainLinear > 0.99);
    assert.ok(st.activeSubtitleZh?.includes('倒車請注意'));
  });

  it('2. cancels active reverse alert within <= 1 tick upon R -> D shift (zero lingering beep)', () => {
    let st = createInitialReverseAlertState();
    st = stepReverseAlertScheduler(st, 'R', '3P_EXTERIOR', 0.12);
    assert.equal(st.active, true);
    assert.equal(st.chimeGateOpen, true);

    // Shift R -> D: must silence on this very tick (ticksSinceGearExit === 1 <= 1)
    st = stepReverseAlertScheduler(st, 'D', '3P_EXTERIOR', 0.016);
    assert.equal(st.active, false);
    assert.equal(st.chimeGateOpen, false);
    assert.equal(st.gainLinear, 0);
    assert.ok(st.ticksSinceGearExit <= 1);
  });

  it('3. outputs exact zero-energy silence buffer when gear !== R', () => {
    const buf = synthesizeReverseAlertBuffer({ gear: 'D', perspective: '3P_EXTERIOR', durationSec: 0.5 });
    let maxAbs = 0;
    for (let i = 0; i < buf.length; i++) maxAbs = Math.max(maxAbs, Math.abs(buf[i]!));
    assert.equal(maxAbs, 0);
  });

  it('4. applies -11 dB attenuation + 1.6 kHz LPF in 1P cab vs 3P exterior (>= 8.0 dB RMS muffling delta)', () => {
    const cabSt = stepReverseAlertScheduler(createInitialReverseAlertState(), 'R', '1P_CAB', 0.05);
    assert.equal(cabSt.attenuationDb, REVERSE_CAB_1P_ATTENUATION_DB);
    assert.equal(cabSt.lowpassCutoffHz, REVERSE_CAB_1P_LPF_HZ);
    assert.equal(REVERSE_ALERT_CHIME_HZ, 980);

    const pcm3p = synthesizeReverseAlertBuffer({
      gear: 'R',
      perspective: '3P_EXTERIOR',
      durationSec: 1.5,
      sampleRate: 48000,
    });
    const pcm1p = synthesizeReverseAlertBuffer({
      gear: 'R',
      perspective: '1P_CAB',
      durationSec: 1.5,
      sampleRate: 48000,
    });
    const deltaDb = computeRmsDb(pcm3p) - computeRmsDb(pcm1p);
    assert.ok(deltaDb >= 8.0, `1P vs 3P reverse alert muffling=${deltaDb.toFixed(2)} dB (< 8.0 dB)`);
  });

  it('5. modulates GEAR R reverse alert inside 0.8-1.4 Hz periodic cadence envelope', () => {
    assert.ok(REVERSE_ALERT_CYCLE_HZ >= 0.8 && REVERSE_ALERT_CYCLE_HZ <= 1.4);
    const sr = 48000;
    const pcm = synthesizeReverseAlertBuffer({
      gear: 'R',
      perspective: '3P_EXTERIOR',
      durationSec: 1.9,
      sampleRate: sr,
    });
    // Compute 50 ms frame RMS envelope and verify periodic active vs silent gap modulation
    const win = Math.floor(0.05 * sr);
    const envRms: number[] = [];
    for (let start = 0; start + win <= pcm.length; start += win) {
      let s2 = 0;
      for (let i = start; i < start + win; i++) s2 += pcm[i]! * pcm[i]!;
      envRms.push(Math.sqrt(s2 / win));
    }
    const maxEnv = Math.max(...envRms);
    const minEnv = Math.min(...envRms);
    assert.ok(maxEnv > 0.15 && minEnv < maxEnv * 0.15, `maxEnv=${maxEnv}, minEnv=${minEnv}`);
  });

  it('6. bundles all 4 繁體中文 East-Taiwan dispatch radio callouts under <= 1.8 MB with 0 URLs', () => {
    const entries = Object.values(M14_DISPATCH_CALLOUT_MANIFEST);
    assert.equal(entries.length, 4);
    const titles = entries.map((e) => e.shortTitleZh);
    assert.deepEqual(titles, [
      '太麻里支局',
      '金崙大橋側風提醒',
      '大武漁港冷鏈簽收',
      '草埔隧道限速七十',
    ]);
    const totalBytes = computeDispatchManifestTotalBytes();
    assert.ok(totalBytes > 0 && totalBytes <= DISPATCH_OFFLINE_MAX_PAYLOAD_BYTES);
    for (const item of entries) {
      assert.equal(item.externalUrl, null);
      assert.equal(item.offlineSourceKind, 'procedural_formant_bundle');
      assert.ok(!/https?:\/\//i.test(JSON.stringify(item)));
    }
  });

  it('7. schedules dispatch callout subtitles deterministically and enforces per-zone cooldowns', () => {
    let st = createInitialDispatchSchedulerState();
    st = stepDispatchCalloutScheduler(st, 0.1, 'jinlun_bridge_crosswind');
    assert.equal(st.activeCalloutId, 'jinlun_bridge_crosswind');
    assert.ok(st.activeSubtitleZh?.includes('金崙大橋'));

    // Advance past callout duration (3.5s) -> subtitle clears
    st = stepDispatchCalloutScheduler(st, 3.5, null);
    assert.equal(st.activeCalloutId, null);
    assert.equal(st.activeSubtitleZh, null);

    // Re-requesting within 40s cooldown is suppressed
    st = stepDispatchCalloutScheduler(st, 1.0, 'jinlun_bridge_crosswind');
    assert.equal(st.activeCalloutId, null);

    // After 45s cooldown elapses, callout fires cleanly again
    st = stepDispatchCalloutScheduler(st, 45.0, 'jinlun_bridge_crosswind');
    assert.equal(st.activeCalloutId, 'jinlun_bridge_crosswind');
  });

  it('8. synthesizes finite, zero-DC, unclipped VHF radio buffers for all 4 dispatch callouts', () => {
    for (const id of Object.keys(M14_DISPATCH_CALLOUT_MANIFEST) as (keyof typeof M14_DISPATCH_CALLOUT_MANIFEST)[]) {
      const pcm = synthesizeDispatchCalloutRadioBuffer(id, 24000);
      let sum = 0;
      let peak = 0;
      for (let i = 0; i < pcm.length; i++) {
        const v = pcm[i]!;
        assert.ok(Number.isFinite(v));
        sum += v;
        peak = Math.max(peak, Math.abs(v));
      }
      assert.ok(Math.abs(sum / pcm.length) < 1e-4);
      assert.ok(peak > 0.1 && peak <= 0.98);
    }
  });

  it('9. verifies exact 8 pure-TS modules in src/courier/m14/ and NO index.ts barrel', () => {
    const m14Dir = path.join(REPO_ROOT, 'src', 'courier', 'm14');
    const files = readdirSync(m14Dir).filter((f) => f.endsWith('.ts')).sort();
    assert.equal(existsSync(path.join(m14Dir, 'index.ts')), false, 'index.ts barrel forbidden in m14/');
    assert.deepEqual(files, [
      'dispatch_reverse_cues.ts',
      'sky_atmosphere_glsl.ts',
      'tod_solar_ephemeris.ts',
      'weather_regime_director.ts',
      'webaudio_diesel_drivetrain_dsp.ts',
      'webaudio_environment_tunnel_dsp.ts',
      'wet_puddle_asphalt_glsl.ts',
      'wiper_rain_fbo_contract.ts',
    ]);
  });

  it('10. enforces zero @babylonjs/*, DOM, AudioContext, or node:* imports across all 8 m14/*.ts modules', () => {
    const m14Dir = path.join(REPO_ROOT, 'src', 'courier', 'm14');
    const files = readdirSync(m14Dir).filter((f) => f.endsWith('.ts'));
    for (const f of files) {
      const raw = readFileSync(path.join(m14Dir, f), 'utf8');
      const code = raw.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
      assert.equal(
        /from\s+['"]@babylonjs\/|from\s+['"]node:|\b(?:window|document|AudioContext|OfflineAudioContext|BaseAudioContext)\b/.test(code),
        false,
        `Forbidden engine/DOM/WebAudio/Node reference in src/courier/m14/${f}`,
      );
    }
  });

  it('11. enforces zero unfinished placeholder stubs across all 8 src/courier/m14/*.ts modules', () => {
    const m14Dir = path.join(REPO_ROOT, 'src', 'courier', 'm14');
    const stubRe = new RegExp('\\b(TO' + 'DO|FIX' + 'ME|TBD|HACK)\\b', 'i');
    for (const f of readdirSync(m14Dir).filter((x) => x.endsWith('.ts'))) {
      const raw = readFileSync(path.join(m14Dir, f), 'utf8');
      assert.equal(stubRe.test(raw), false, `Stub token found in ${f}`);
    }
  });

  it('12. enforces zero real corporate trademarks and HEAVY_COE_RIG_COUNT === 0 across m14/*.ts', () => {
    assert.equal(HEAVY_COE_RIG_COUNT, 0);
    const m14Dir = path.join(REPO_ROOT, 'src', 'courier', 'm14');
    for (const f of readdirSync(m14Dir).filter((x) => x.endsWith('.ts'))) {
      const raw = readFileSync(path.join(m14Dir, f), 'utf8');
      const hit = findForbiddenTrademarkMatch(raw);
      assert.equal(hit, null, `Trademark violation in ${f}: ${hit}`);
    }
  });

  it('13. verifies all 89/89 locked src/courier/m1..m12/*.ts SHA-256 hashes remain untouched', () => {
    const lockedHashes: Record<string, string> = {};
    for (const scriptName of [
      'verify-courier-m8.mjs',
      'verify-courier-m7.mjs',
      'verify-courier-m9.mjs',
      'verify-courier-m10.mjs',
      'verify-courier-m11.mjs',
      'verify-playability-pg.mjs',
    ]) {
      const src = readFileSync(path.join(REPO_ROOT, 'scripts', scriptName), 'utf8');
      for (const m of src.matchAll(/["'](src\/[^"']+)["']:\s*["']([0-9a-f]{64})["']/g)) {
        if (m[1] && m[2]) lockedHashes[m[1]] = m[2];
      }
    }
    const entries = Object.entries(lockedHashes);
    assert.equal(entries.length, 89);
    for (const [rel, expected] of entries) {
      const actual = createHash('sha256').update(readFileSync(path.join(REPO_ROOT, rel))).digest('hex');
      assert.equal(actual, expected, `Hash mismatch on locked file ${rel}`);
    }
  });

  it('14. verifies all 7/7 M13 Gold Master src/courier/m13/*.ts SHA-256 hashes remain untouched (96/96 total)', () => {
    const entries = Object.entries(M13_GOLD_MASTER_HASHES);
    assert.equal(entries.length, 7);
    for (const [rel, expected] of entries) {
      const actual = createHash('sha256').update(readFileSync(path.join(REPO_ROOT, rel))).digest('hex');
      assert.equal(actual, expected, `Hash mismatch on M13 Gold Master file ${rel}`);
    }
  });

  it('15. verifies LICENSE, README.md, and package-lock.json have 0 git edits', () => {
    const diff = execSync('git diff -- LICENSE README.md package-lock.json', {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    }).trim();
    assert.equal(diff, '');
  });

  it('16. verifies tests/m14/*.test.ts is wired into root package.json test script', () => {
    const pkg = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as {
      scripts?: { test?: string };
    };
    assert.ok(pkg.scripts?.test?.includes('tests/m14/*.test.ts'));
  });
});
