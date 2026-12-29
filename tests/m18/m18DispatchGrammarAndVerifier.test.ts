// FILE: tests/m18/m18DispatchGrammarAndVerifier.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  M18_BUDGET_GATE_BIT,
  M18_BUDGET_LIMITS,
  M18_FAIL_CODES,
  M18_PARODY_BRANDS,
  M18_ZONE_COASTAL_BUS_TURNOUT,
  M18_ZONE_FUGANG_FERRY,
  M18_ZONE_LOCKER_RMA,
  M18_ZONE_TRA_CROSSING,
  M18_ZONE_ZHIBEN_HILLTOWN,
  M18InvariantVerifier,
  checkM18BudgetGateMask,
  isZeroTofuTraditionalChineseM18,
  m18PbrPlateManifest,
  synthesizeM18DispatchCallout,
  verifyM18ManifestMetadata,
} from '../../src/courier/m18/m18DispatchGrammarAndVerifier.ts';
import type {
  M18InvariantSnapshot,
  M18ParodyBrandKey,
  M18PbrPlateSpec,
  M18ZoneId,
} from '../../src/courier/m18/m18DispatchGrammarAndVerifier.ts';

describe('M18 Dispatch Grammar, PBR Manifest & Invariant Verifier', () => {
  it('1. validates all M18_PARODY_BRANDS as zero-tofu Traditional Chinese with zero real trademarks', () => {
    const keys = Object.keys(M18_PARODY_BRANDS) as M18ParodyBrandKey[];
    assert.ok(keys.length >= 6);
    for (const key of keys) {
      const brand = M18_PARODY_BRANDS[key];
      assert.equal(
        isZeroTofuTraditionalChineseM18(brand),
        true,
        `Parody brand ${key} (${brand}) must pass zero-tofu Traditional Chinese check`,
      );
    }
  });

  it('2. synthesizes valid zero-tofu zh-TW callouts across all 5 M18 zones and 3 urgency levels', () => {
    const zones: readonly M18ZoneId[] = [
      M18_ZONE_FUGANG_FERRY,
      M18_ZONE_TRA_CROSSING,
      M18_ZONE_ZHIBEN_HILLTOWN,
      M18_ZONE_LOCKER_RMA,
      M18_ZONE_COASTAL_BUS_TURNOUT,
    ];
    const urgencies: readonly (0 | 1 | 2)[] = [0, 1, 2];

    for (const zoneId of zones) {
      for (const urgencyLevel of urgencies) {
        const text = synthesizeM18DispatchCallout({
          zoneId,
          brandKey: 'SHANHAI_EXPRESS',
          urgencyLevel,
          metricValue: 12,
        });
        assert.equal(isZeroTofuTraditionalChineseM18(text), true, `Callout failed: ${text}`);
        assert.ok(text.includes('12'));
      }
    }
  });

  it('3. rejects U+FFFD replacement characters and BMP private-use code points', () => {
    assert.equal(isZeroTofuTraditionalChineseM18('富岡渡輪\uFFFD末班船'), false);
    assert.equal(isZeroTofuTraditionalChineseM18('知本溫泉\uE001坡道'), false);
    assert.equal(isZeroTofuTraditionalChineseM18('東岸智取櫃\uF8FF滿櫃'), false);
  });

  it('4. rejects mojibake sequences and simplified-only Chinese glyphs', () => {
    assert.equal(isZeroTofuTraditionalChineseM18('Ã©富岡渡輪'), false);
    assert.equal(isZeroTofuTraditionalChineseM18('东线铁道平交道栅栏'), false);
    assert.equal(isZeroTofuTraditionalChineseM18('富冈渡轮码头进站'), false);
    assert.equal(isZeroTofuTraditionalChineseM18('智取柜满柜退换货'), false);
  });

  it('5. rejects real-world Taiwanese courier, convenience store, and rail trademarks', () => {
    assert.equal(isZeroTofuTraditionalChineseM18('7-ELEVEN智取櫃取件'), false);
    assert.equal(isZeroTofuTraditionalChineseM18('全家超商寄件通知'), false);
    assert.equal(isZeroTofuTraditionalChineseM18('黑貓宅急便到達通知'), false);
    assert.equal(isZeroTofuTraditionalChineseM18('台鐵平交道柵欄放下'), false);
    assert.equal(isZeroTofuTraditionalChineseM18('臺鐵東線列車通過'), false);
  });

  it('6. verifies canonical 4-plate M18 PBR manifest metadata (1024/1024/512, OPENGL_PLUS_Y, 3.0 MiB)', () => {
    assert.equal(m18PbrPlateManifest.length, 4);
    assert.equal(verifyM18ManifestMetadata(m18PbrPlateManifest), true);

    const ids = m18PbrPlateManifest.map((p) => p.id);
    assert.deepEqual(ids, [
      'pbr_tw_fugang_ferry_pier_2k',
      'pbr_tw_tra_crossing_asphalt_2k',
      'pbr_tw_zhiben_hotspring_basalt_2k',
      'pbr_tw_coastal_coop_awning_atlas_2k',
    ]);
  });

  it('7. fails manifest verification if normal convention, resolution, or VRAM deviates', () => {
    const wrongNormal: M18PbrPlateSpec[] = m18PbrPlateManifest.map((p, idx) =>
      idx === 1 ? { ...p, normalConvention: 'DIRECTX_MINUS_Y' } : p,
    );
    assert.equal(verifyM18ManifestMetadata(wrongNormal), false);

    const wrongOrm: M18PbrPlateSpec[] = m18PbrPlateManifest.map((p, idx) =>
      idx === 2 ? { ...p, ormPx: 1024 } : p,
    );
    assert.equal(verifyM18ManifestMetadata(wrongOrm), false);

    const wrongVram: M18PbrPlateSpec[] = m18PbrPlateManifest.map((p, idx) =>
      idx === 0 ? { ...p, vramMiB: 4.0 } : p,
    );
    assert.equal(verifyM18ManifestMetadata(wrongVram), false);
  });

  it('8. fails manifest verification on missing or duplicate plate IDs', () => {
    const missingOne = m18PbrPlateManifest.slice(0, 3);
    assert.equal(verifyM18ManifestMetadata(missingOne), false);

    const duplicated: M18PbrPlateSpec[] = [
      m18PbrPlateManifest[0]!,
      m18PbrPlateManifest[0]!,
      m18PbrPlateManifest[2]!,
      m18PbrPlateManifest[3]!,
    ];
    assert.equal(verifyM18ManifestMetadata(duplicated), false);
  });

  it('9. checkM18BudgetGateMask returns 0 when all metrics are at or below M18_BUDGET_LIMITS', () => {
    const mask = checkM18BudgetGateMask({
      maxSinglePlateVramMiB: M18_BUDGET_LIMITS.maxPlateVramMiB,
      totalPlateVramMiB: M18_BUDGET_LIMITS.maxTotalPlateVramMiB,
      drawCalls: M18_BUDGET_LIMITS.maxDrawCalls,
      activeInstances: M18_BUDGET_LIMITS.maxActiveInstances,
      stepTimeMs: M18_BUDGET_LIMITS.maxStepTimeMs,
      audioVoices: M18_BUDGET_LIMITS.maxAudioVoices,
    });
    assert.equal(mask, 0);
  });

  it('10. checkM18BudgetGateMask sets exact bits for each exceeded or non-finite metric', () => {
    const mask = checkM18BudgetGateMask({
      maxSinglePlateVramMiB: 3.5,
      totalPlateVramMiB: 12.0,
      drawCalls: 200,
      activeInstances: 4096,
      stepTimeMs: Number.NaN,
      audioVoices: 25,
    });
    const expected =
      M18_BUDGET_GATE_BIT.PLATE_VRAM |
      M18_BUDGET_GATE_BIT.DRAW_CALLS |
      M18_BUDGET_GATE_BIT.STEP_TIME_MS |
      M18_BUDGET_GATE_BIT.AUDIO_VOICES;
    assert.equal(mask, expected);
  });

  it('11. M18InvariantVerifier reports 0 failures and all-1 results for healthy snapshot', () => {
    const verifier = new M18InvariantVerifier();
    const healthy: M18InvariantSnapshot = {
      dispatchCalloutZeroTofu: true,
      zeroRealTrademarks: true,
      manifestValid: true,
      budgetGateMask: 0,
      ledgerConserved: true,
      crossingDeadlockCount: 0,
      coastalTurnoutBlockedCount: 0,
      leakedPoolSlots: 0,
      hilltownThermalWithinBounds: true,
    };

    const failures = verifier.verifyAllInPlace(healthy);
    assert.equal(failures, 0);
    assert.deepEqual(Array.from(verifier.results), [1, 1, 1, 1, 1, 1]);
    assert.deepEqual(Array.from(verifier.failCodes), [0, 0, 0, 0, 0, 0]);
  });

  it('12. M18InvariantVerifier emits exact fail codes 181..186 when all 6 invariants fail', () => {
    const verifier = new M18InvariantVerifier();
    const failing: M18InvariantSnapshot = {
      dispatchCalloutZeroTofu: false,
      zeroRealTrademarks: false,
      manifestValid: false,
      budgetGateMask: M18_BUDGET_GATE_BIT.TOTAL_PLATE_VRAM,
      ledgerConserved: false,
      crossingDeadlockCount: 1,
      coastalTurnoutBlockedCount: 2,
      leakedPoolSlots: 3,
      hilltownThermalWithinBounds: false,
    };

    const failures = verifier.verifyAllInPlace(failing);
    assert.equal(failures, 6);
    assert.deepEqual(Array.from(verifier.results), [0, 0, 0, 0, 0, 0]);
    assert.deepEqual(Array.from(verifier.failCodes), [
      M18_FAIL_CODES.SIM_18_01,
      M18_FAIL_CODES.SIM_18_02,
      M18_FAIL_CODES.SIM_18_03,
      M18_FAIL_CODES.SIM_18_04,
      M18_FAIL_CODES.SIM_18_05,
      M18_FAIL_CODES.SIM_18_06,
    ]);
  });

  it('13. M18InvariantVerifier reuses typed-array buffers cleanly across successive verifyAllInPlace calls', () => {
    const verifier = new M18InvariantVerifier();
    const resultsRef = verifier.results;
    const failCodesRef = verifier.failCodes;

    const firstFailures = verifier.verifyAllInPlace({
      dispatchCalloutZeroTofu: true,
      zeroRealTrademarks: true,
      manifestValid: true,
      budgetGateMask: M18_BUDGET_GATE_BIT.STEP_TIME_MS,
      ledgerConserved: false,
      crossingDeadlockCount: 0,
      coastalTurnoutBlockedCount: 0,
      leakedPoolSlots: 0,
      hilltownThermalWithinBounds: true,
    });
    assert.equal(firstFailures, 2);
    assert.equal(verifier.failCodes[2], 183);
    assert.equal(verifier.failCodes[3], 184);

    const secondFailures = verifier.verifyAllInPlace({
      dispatchCalloutZeroTofu: true,
      zeroRealTrademarks: true,
      manifestValid: true,
      budgetGateMask: 0,
      ledgerConserved: true,
      crossingDeadlockCount: 0,
      coastalTurnoutBlockedCount: 0,
      leakedPoolSlots: 0,
      hilltownThermalWithinBounds: true,
    });
    assert.equal(secondFailures, 0);
    assert.equal(verifier.results, resultsRef);
    assert.equal(verifier.failCodes, failCodesRef);
    assert.deepEqual(Array.from(verifier.failCodes), [0, 0, 0, 0, 0, 0]);
  });

  it('14. clamps negative or non-finite callout metrics safely and remains zero-tofu Traditional Chinese', () => {
    const negCallout = synthesizeM18DispatchCallout({
      zoneId: M18_ZONE_FUGANG_FERRY,
      brandKey: 'FUGANG_FERRY_LINK',
      urgencyLevel: 2,
      metricValue: -42,
    });
    const nanCallout = synthesizeM18DispatchCallout({
      zoneId: M18_ZONE_ZHIBEN_HILLTOWN,
      brandKey: 'ZHIBEN_SULFUR_DEPOT',
      urgencyLevel: 1,
      metricValue: Number.NaN,
    });

    assert.equal(isZeroTofuTraditionalChineseM18(negCallout), true);
    assert.equal(isZeroTofuTraditionalChineseM18(nanCallout), true);
    assert.ok(negCallout.includes('0分鐘'));
    assert.ok(nanCallout.includes('0公尺'));
  });
});
