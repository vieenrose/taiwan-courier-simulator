import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  M16_DISPATCH_RADIO_CATALOG,
  RADIO_CATEGORY_INDEX_ROCKFALL,
  auditRadioCatalogGlyphAndParodyCompliance,
  auditTraditionalChineseGlyphSafety,
  createDispatchRadioScheduler,
  resetDispatchRadioScheduler,
  stepDispatchRadioScheduler,
} from '../../src/courier/m16/m16EastTaiwanDispatchRadio';

describe('M16 EastTaiwanDispatchRadio — Offline 繁體中文 Cab Radio, Cooldowns & Zero-Tofu Checker', () => {
  it('verifies 100% of built-in dispatch bulletins pass zero-tofu glyph safety and parody brand compliance', () => {
    const audit = auditRadioCatalogGlyphAndParodyCompliance();
    assert.equal(audit.heavyCoeRigCount, 0);
    assert.equal(audit.bulletinCount, 8);
    assert.equal(audit.allZeroTofu, true);
    assert.equal(audit.allParodyCompliant, true);
  });

  it('triggers 台9線 392.5K 太麻里 rockfall single-lane warning when approaching active control zone', () => {
    const sched = createDispatchRadioScheduler(1601);
    const msg = stepDispatchRadioScheduler(sched, {
      dtSec: 0.2,
      routeMeterM: 392100.0,
      activeVehicleTier: 'T2A_DRYBOX',
      rockfallControlActive: true,
      lateralWindMps: 3.0,
    });
    assert.notEqual(msg, null);
    assert.equal(msg?.bulletinId, 'RADIO_ROCKFALL_392K5_TAIMALI');
    assert.ok(msg?.transcriptZh.includes('392.5K'));
  });

  it('triggers 台9線 421.5K 尚武 rockfall warning along southern approach when control is active', () => {
    const sched = createDispatchRadioScheduler(1602);
    const msg = stepDispatchRadioScheduler(sched, {
      dtSec: 0.2,
      routeMeterM: 421100.0,
      activeVehicleTier: 'T1_FLATBED',
      rockfallControlActive: true,
      lateralWindMps: 4.0,
    });
    assert.equal(msg?.bulletinId, 'RADIO_ROCKFALL_421K5_SHANGWU');
  });

  it('suppresses rockfall radio warnings when rockfallControlActive is false', () => {
    const sched = createDispatchRadioScheduler(1603);
    const msg = stepDispatchRadioScheduler(sched, {
      dtSec: 0.2,
      routeMeterM: 392100.0,
      activeVehicleTier: 'T2A_DRYBOX',
      rockfallControlActive: false,
      lateralWindMps: 3.0,
    });
    assert.equal(msg, null);
  });

  it('triggers moderate 金崙大橋 crosswind advisory at 14 m/s and severe typhoon alert at >= 20 m/s', () => {
    const schedMod = createDispatchRadioScheduler(10);
    const modMsg = stepDispatchRadioScheduler(schedMod, {
      dtSec: 0.2,
      routeMeterM: 397400.0,
      activeVehicleTier: 'T2A_DRYBOX',
      rockfallControlActive: false,
      lateralWindMps: 14.5,
    });
    assert.equal(modMsg?.bulletinId, 'RADIO_JINLUN_WIND_MODERATE');
    assert.equal(modMsg?.priority, 'ADVISORY');

    const schedSev = createDispatchRadioScheduler(11);
    const sevMsg = stepDispatchRadioScheduler(schedSev, {
      dtSec: 0.2,
      routeMeterM: 397800.0,
      activeVehicleTier: 'T2B_REEFER',
      rockfallControlActive: false,
      lateralWindMps: 23.5,
    });
    assert.equal(sevMsg?.bulletinId, 'RADIO_JINLUN_WIND_SEVERE_TYPHOON');
    assert.equal(sevMsg?.priority, 'CRITICAL');
  });

  it('triggers CRITICAL 草埔森永隧道 prohibition + 台9戊 detour reminder for 125cc scooter', () => {
    const sched = createDispatchRadioScheduler(20);
    const msg = stepDispatchRadioScheduler(sched, {
      dtSec: 0.2,
      routeMeterM: 425200.0,
      activeVehicleTier: 'T0_SCOOTER_125CC',
      rockfallControlActive: false,
      lateralWindMps: 2.0,
    });
    assert.equal(msg?.bulletinId, 'RADIO_CAOPU_TUNNEL_SCOOTER_BAN');
    assert.equal(msg?.priority, 'CRITICAL');
    assert.ok(msg?.transcriptZh.includes('草埔森永隧道'));
    assert.ok(msg?.transcriptZh.includes('台9戊'));
  });

  it('does NOT fire 草埔森永隧道 125cc prohibition alert when driving legal 4-wheel trucks (T1/T2A/T2B)', () => {
    const sched = createDispatchRadioScheduler(21);
    for (const truckTier of ['T1_FLATBED', 'T2A_DRYBOX', 'T2B_REEFER'] as const) {
      const msg = stepDispatchRadioScheduler(sched, {
        dtSec: 0.2,
        routeMeterM: 425200.0,
        activeVehicleTier: truckTier,
        rockfallControlActive: false,
        lateralWindMps: 2.0,
      });
      assert.equal(msg, null);
    }
  });

  it('allows CRITICAL 草埔森永隧道 125cc ban alert to preempt a lower-priority NORMAL township bulletin', () => {
    const sched = createDispatchRadioScheduler(30);
    const normalMsg = stepDispatchRadioScheduler(sched, {
      dtSec: 0.2,
      routeMeterM: 350000.0,
      activeVehicleTier: 'T0_SCOOTER_125CC',
      rockfallControlActive: false,
      lateralWindMps: 1.0,
      nearestTownshipHub: 'YULI',
    });
    assert.equal(normalMsg?.bulletinId, 'RADIO_SHIFT_YULI_ARCADE');

    const criticalPreempt = stepDispatchRadioScheduler(sched, {
      dtSec: 0.5,
      routeMeterM: 425300.0,
      activeVehicleTier: 'T0_SCOOTER_125CC',
      rockfallControlActive: false,
      lateralWindMps: 1.0,
    });
    assert.equal(criticalPreempt?.bulletinId, 'RADIO_CAOPU_TUNNEL_SCOOTER_BAN');
    assert.equal(sched.totalDispatchedCount, 2);
  });

  it('dispatches contextual township shift updates for 玉里 (YULI), 池上 (CHISHANG), and 太麻里 (TAIMALI)', () => {
    const sYuli = createDispatchRadioScheduler(1);
    const sChishang = createDispatchRadioScheduler(2);
    const sTaimali = createDispatchRadioScheduler(3);

    assert.equal(
      stepDispatchRadioScheduler(sYuli, {
        dtSec: 0.1,
        routeMeterM: 300000.0,
        activeVehicleTier: 'T0_SCOOTER_125CC',
        rockfallControlActive: false,
        lateralWindMps: 0.0,
        nearestTownshipHub: 'YULI',
      })?.bulletinId,
      'RADIO_SHIFT_YULI_ARCADE',
    );
    assert.equal(
      stepDispatchRadioScheduler(sChishang, {
        dtSec: 0.1,
        routeMeterM: 320000.0,
        activeVehicleTier: 'T2A_DRYBOX',
        rockfallControlActive: false,
        lateralWindMps: 0.0,
        nearestTownshipHub: 'CHISHANG',
      })?.bulletinId,
      'RADIO_SHIFT_CHISHANG_RICE_TEA',
    );
    assert.equal(
      stepDispatchRadioScheduler(sTaimali, {
        dtSec: 0.1,
        routeMeterM: 390000.0,
        activeVehicleTier: 'T0_SCOOTER_125CC',
        rockfallControlActive: false,
        lateralWindMps: 0.0,
        nearestTownshipHub: 'TAIMALI',
      })?.bulletinId,
      'RADIO_SHIFT_TAIMALI_POSTAL_HARBOR',
    );
  });

  it('throttles repeated category triggers during category cooldown window and tracks suppressed count', () => {
    const sched = createDispatchRadioScheduler(40);
    const first = stepDispatchRadioScheduler(sched, {
      dtSec: 0.2,
      routeMeterM: 392200.0,
      activeVehicleTier: 'T2A_DRYBOX',
      rockfallControlActive: true,
      lateralWindMps: 2.0,
    });
    assert.equal(first?.bulletinId, 'RADIO_ROCKFALL_392K5_TAIMALI');

    // Step 10s so display finishes (7.5s), but 55s category cooldown is still active (~45s left)
    const afterDisplay = stepDispatchRadioScheduler(sched, {
      dtSec: 10.0,
      routeMeterM: 392300.0,
      activeVehicleTier: 'T2A_DRYBOX',
      rockfallControlActive: true,
      lateralWindMps: 2.0,
    });
    assert.equal(afterDisplay, null);
    assert.ok((sched.categoryCooldownRemainingSec[RADIO_CATEGORY_INDEX_ROCKFALL] ?? 0) > 30.0);
    assert.ok(sched.suppressedByCooldownCount >= 1);

    // Once full 55s cooldown elapses, trigger can fire again
    const reTriggered = stepDispatchRadioScheduler(sched, {
      dtSec: 50.0,
      routeMeterM: 392350.0,
      activeVehicleTier: 'T2A_DRYBOX',
      rockfallControlActive: true,
      lateralWindMps: 2.0,
    });
    assert.equal(reTriggered?.bulletinId, 'RADIO_ROCKFALL_392K5_TAIMALI');
    assert.equal(sched.totalDispatchedCount, 2);
  });

  it('enforces 4.0 s minimum inter-bulletin silence gap between back-to-back non-critical categories', () => {
    const sched = createDispatchRadioScheduler(50);
    stepDispatchRadioScheduler(sched, {
      dtSec: 0.1,
      routeMeterM: 392200.0,
      activeVehicleTier: 'T2A_DRYBOX',
      rockfallControlActive: true,
      lateralWindMps: 2.0,
    });
    // Advance 8.0s -> 7.5s bulletin ends, interBulletinGapRemainingSec becomes 4.0s
    const duringGap = stepDispatchRadioScheduler(sched, {
      dtSec: 8.0,
      routeMeterM: 390000.0,
      activeVehicleTier: 'T2A_DRYBOX',
      rockfallControlActive: false,
      lateralWindMps: 2.0,
      nearestTownshipHub: 'TAIMALI',
    });
    assert.equal(duringGap, null);

    // Advance another 4.5s past the gap -> township bulletin now dispatches
    const afterGap = stepDispatchRadioScheduler(sched, {
      dtSec: 4.5,
      routeMeterM: 390000.0,
      activeVehicleTier: 'T2A_DRYBOX',
      rockfallControlActive: false,
      lateralWindMps: 2.0,
      nearestTownshipHub: 'TAIMALI',
    });
    assert.equal(afterGap?.bulletinId, 'RADIO_SHIFT_TAIMALI_POSTAL_HARBOR');
  });

  it('picks deterministic seeded shift-start bulletin when shiftJustStartedOrSwapped is true', () => {
    const sA = createDispatchRadioScheduler(777);
    const sB = createDispatchRadioScheduler(777);
    const msgA = stepDispatchRadioScheduler(sA, {
      dtSec: 0.1,
      routeMeterM: 350000.0,
      activeVehicleTier: 'T0_SCOOTER_125CC',
      rockfallControlActive: false,
      lateralWindMps: 0.0,
      shiftJustStartedOrSwapped: true,
    });
    const msgB = stepDispatchRadioScheduler(sB, {
      dtSec: 0.1,
      routeMeterM: 350000.0,
      activeVehicleTier: 'T0_SCOOTER_125CC',
      rockfallControlActive: false,
      lateralWindMps: 0.0,
      shiftJustStartedOrSwapped: true,
    });
    assert.notEqual(msgA, null);
    assert.equal(msgA?.bulletinId, msgB?.bulletinId);
  });

  it('flags Unicode replacement char (U+FFFD), hollow/filled tofu squares (□/■), and Private Use glyphs', () => {
    assert.equal(auditTraditionalChineseGlyphSafety('正常繁體中文路況廣播 392.5K').zeroTofuSafe, true);
    assert.equal(auditTraditionalChineseGlyphSafety('缺字方塊□警示').zeroTofuSafe, false);
    assert.equal(auditTraditionalChineseGlyphSafety('實心方塊■警示').zeroTofuSafe, false);
    assert.equal(auditTraditionalChineseGlyphSafety('亂碼\uFFFD測試').zeroTofuSafe, false);
    assert.equal(auditTraditionalChineseGlyphSafety('私用區\uE001圖示').zeroTofuSafe, false);
    assert.equal(auditTraditionalChineseGlyphSafety('').zeroTofuSafe, false);
  });

  it('counts CJK Unified Ideographs accurately inside mixed ASCII + Traditional Chinese transcripts', () => {
    const check = auditTraditionalChineseGlyphSafety('台9線 392.5K 單線管制');
    assert.equal(check.zeroTofuSafe, true);
    assert.equal(check.cjkIdeographCount, 6);
  });

  it('resets dispatch radio scheduler cooldowns, active transcript, and seeded PRNG cleanly', () => {
    const sched = createDispatchRadioScheduler(99);
    stepDispatchRadioScheduler(sched, {
      dtSec: 0.2,
      routeMeterM: 392100.0,
      activeVehicleTier: 'T2A_DRYBOX',
      rockfallControlActive: true,
      lateralWindMps: 2.0,
    });
    assert.equal(sched.totalDispatchedCount, 1);

    resetDispatchRadioScheduler(sched, 99);
    assert.equal(sched.activeBulletin, null);
    assert.equal(sched.totalDispatchedCount, 0);
    assert.equal(sched.categoryCooldownRemainingSec[0], 0.0);
  });

  it('keeps catalog immutable with positive display durations and cooldowns >= 30 s', () => {
    for (const item of M16_DISPATCH_RADIO_CATALOG) {
      assert.ok(item.displayDurationSec >= 5.0 && item.displayDurationSec <= 12.0);
      assert.ok(item.cooldownSec >= 30.0);
    }
  });
});
