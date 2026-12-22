import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  CAREER_SCHEMA_VERSION_V2,
  CAREER_STORAGE_KEY_V2,
  CHILLED_FREEZE_DAMAGE_BELOW_C,
  CHILLED_SPOIL_ABOVE_C,
  CHILLED_TARGET_TEMP_C,
  CHILLED_WARN_ABOVE_C,
  CHILLED_WARN_BELOW_C,
  COLD_CHAIN_SLA_BANDS,
  COLD_ZONE_IDS,
  EXCURSION_STAGES,
  FROZEN_SPOIL_ABOVE_C,
  FROZEN_SPOIL_SUSTAINED_SEC,
  FROZEN_TARGET_TEMP_C,
  FROZEN_WARN_ABOVE_C,
  HEADLIGHT_BEAM_MODES,
  HEAVY_COE_RIG_ALLOWED,
  HEAVY_COE_RIG_COUNT,
  INSULATED_DOOR_IDS,
  LEDGER_LINE_LABELS_ZH_TW,
  NIGHT_WAVE_IDS,
  PRECOOL_SERVICE_PRICE_NTD,
  REEFER_MODES,
  SAFE_PARODY_BRANDS,
  UNLOAD_TIMER_BANDS,
} from '../src/courier/m8/m8Types.ts';

import {
  classifyColdZoneStage,
  computeAmbientTempC,
  createInitialDualZoneThermalState,
  normalizeClockMinutes,
  stepDualZoneThermal,
  worstExcursionStage,
} from '../src/courier/m8/m8DualZoneThermalSim.ts';

import {
  DONGYOU_STATION_BRAND,
  MAX_RUNNING_PARASITIC_KW,
  MAX_RUNNING_REEFER_FUEL_LPH,
  MIN_RUNNING_PARASITIC_KW,
  MIN_RUNNING_REEFER_FUEL_LPH,
  applyDongyouShorePrecool,
  computeCondenserAirflowFactor,
  computeReeferParasiticLoad,
  quoteDongyouPrecoolService,
} from '../src/courier/m8/m8CompressorFuelAndGradeLoad.ts';

import {
  PVC_STRIP_CURTAIN_FLUX_FACTOR,
  UNLOAD_AMBER_LIMIT_SEC,
  UNLOAD_GREEN_LIMIT_SEC,
  classifyUnloadTimerBand,
  createInitialDoorIngressState,
  stepDoorOpenIngress,
} from '../src/courier/m8/m8DoorIngressAndUnloadTimer.ts';

import {
  STAR_CAP_ON_EXCURSION_WARN,
  STAR_CAP_ON_SPOILED_CLAIM,
  accumulateStopExcursionSample,
  applyColdChainShiftToCareerV2,
  computeCareerV2ChecksumHex,
  computeColdChainSettlementLedger,
  computeColdChainSlaOutcome,
  computeFnv1a32Hex,
  createStopExcursionIntegral,
  deserializeCareerV2,
  migrateCareerV1ToV2,
  serializeCareerV2,
} from '../src/courier/m8/m8ExcursionLedgerAndSla.ts';

import {
  NIGHT_SHIFT_CLOSE_CLOCK_MIN,
  NIGHT_SHIFT_OPEN_CLOCK_MIN,
  auditNightShiftCatalogSafety,
  getActiveNightWavesAtClock,
  getNightShiftWaveById,
  isClockWithinNightWindow,
  listNightShiftWaves,
} from '../src/courier/m8/m8NightShiftCatalog.ts';

import {
  NIGHT_HIGHWAY_EYE_ADAPTATION,
  ONCOMING_GLARE_COURTESY_DIST_M,
  SODIUM_TUNNEL_EYE_ADAPTATION,
  buildM8UnifiedHudSnapshot,
  computeNightTunnelEyeAdaptation,
  computeNocturnalLuminanceSchedule,
  evaluateHeadlightBeamCompliance,
  formatDualZoneHudTempText,
  formatInsideBoreRemainingText,
} from '../src/courier/m8/m8NightVisibilityAndHudContract.ts';

function decodeCodePoints(codes) {
  return codes.map((c) => String.fromCharCode(c)).join('');
}

// Suite 1: m8Types (8 tests)
describe('Suite 1: m8Types canonical unions & SLA constants', () => {
  it('exposes exact ColdZoneId, ReeferMode, and ExcursionStage literal tuples', () => {
    assert.deepEqual(COLD_ZONE_IDS, ['frozen_minus18', 'chilled_plus35']);
    assert.deepEqual(REEFER_MODES, [
      'eco_auto',
      'continuous_max',
      'defrost',
      'standby_off',
    ]);
    assert.deepEqual(EXCURSION_STAGES, [
      'nominal',
      'warn',
      'critical',
      'spoiled',
    ]);
  });

  it('exposes 4 distinct NightWaveId values and door/timer/beam tuples', () => {
    assert.equal(NIGHT_WAVE_IDS.length, 4);
    assert.equal(new Set(NIGHT_WAVE_IDS).size, 4);
    assert.deepEqual(INSULATED_DOOR_IDS, ['rear_tailgate', 'right_sliding']);
    assert.deepEqual(UNLOAD_TIMER_BANDS, ['green', 'amber', 'critical']);
    assert.deepEqual(HEADLIGHT_BEAM_MODES, ['low_beam', 'high_beam']);
  });

  it('enforces frozen zone SLA band constants (-18.0C target, -15.5C warn, -12.0C spoil >= 90s)', () => {
    const frozen = COLD_CHAIN_SLA_BANDS.frozen_minus18;
    assert.equal(FROZEN_TARGET_TEMP_C, -18.0);
    assert.equal(FROZEN_WARN_ABOVE_C, -15.5);
    assert.equal(FROZEN_SPOIL_ABOVE_C, -12.0);
    assert.equal(FROZEN_SPOIL_SUSTAINED_SEC, 90);
    assert.equal(frozen.targetTempC, -18.0);
    assert.equal(frozen.warnAboveC, -15.5);
    assert.equal(frozen.spoilAboveC, -12.0);
    assert.equal(frozen.spoilSustainedSec, 90);
  });

  it('enforces chilled zone SLA band constants (+3.5C target, +6.2/+0.5 warn, +8.5/-0.5 spoil)', () => {
    const chilled = COLD_CHAIN_SLA_BANDS.chilled_plus35;
    assert.equal(CHILLED_TARGET_TEMP_C, 3.5);
    assert.equal(CHILLED_WARN_ABOVE_C, 6.2);
    assert.equal(CHILLED_WARN_BELOW_C, 0.5);
    assert.equal(CHILLED_SPOIL_ABOVE_C, 8.5);
    assert.equal(CHILLED_FREEZE_DAMAGE_BELOW_C, -0.5);
    assert.equal(chilled.targetTempC, 3.5);
    assert.equal(chilled.warnAboveC, 6.2);
    assert.equal(chilled.warnBelowC, 0.5);
    assert.equal(chilled.spoilAboveC, 8.5);
    assert.equal(chilled.freezeDamageBelowC, -0.5);
  });

  it('locks HEAVY_COE_RIG_ALLOWED=false and HEAVY_COE_RIG_COUNT=0', () => {
    assert.equal(HEAVY_COE_RIG_ALLOWED, false);
    assert.equal(HEAVY_COE_RIG_COUNT, 0);
  });

  it('locks PRECOOL_SERVICE_PRICE_NTD=180 and career v2 storage constants', () => {
    assert.equal(PRECOOL_SERVICE_PRICE_NTD, 180);
    assert.equal(CAREER_STORAGE_KEY_V2, 'tts.courier.career.v2');
    assert.equal(CAREER_SCHEMA_VERSION_V2, 2);
  });

  it('defines safe-parody brands with zero real corporate trademarks', () => {
    assert.deepEqual(SAFE_PARODY_BRANDS, [
      '山貓宅急送',
      '竹風快運',
      '台灣海鷗通',
      '東油加油站',
    ]);
    const bannedCodePointSeqs = [
      [0x9ed1, 0x8c93],
      [0x65b0, 0x7af9, 0x7269, 0x6d41],
      [0x5609, 0x91cc, 0x5927, 0x69ae],
      [0x5b85, 0x6025, 0x4fbf],
      [0x53f0, 0x7063, 0x4e2d, 0x6cb9],
    ];
    for (const brand of SAFE_PARODY_BRANDS) {
      for (const seq of bannedCodePointSeqs) {
        const forbidden = decodeCodePoints(seq);
        assert.equal(brand.includes(forbidden), false);
      }
    }
  });

  it('includes all required Traditional Chinese settlement ledger labels', () => {
    assert.ok(LEDGER_LINE_LABELS_ZH_TW.includes('夜間冷鏈準點加成'));
    assert.ok(LEDGER_LINE_LABELS_ZH_TW.includes('冷鏈壓縮機油資提列'));
    assert.ok(LEDGER_LINE_LABELS_ZH_TW.includes('失溫折價扣款'));
    assert.ok(LEDGER_LINE_LABELS_ZH_TW.includes('貨損退貨理賠'));
  });
});

// Suite 2: m8DualZoneThermalSim (14 tests)
describe('Suite 2: m8DualZoneThermalSim ambient curve & coupled 2-zone ODE', () => {
  it('cools monotonically from 17:30 dusk through midnight to 02:30 pre-dawn at sea level', () => {
    const t1730 = computeAmbientTempC(1050, 0, false);
    const t2030 = computeAmbientTempC(1230, 0, false);
    const t2330 = computeAmbientTempC(1410, 0, false);
    const t0230 = computeAmbientTempC(150, 0, false);
    assert.ok(t1730 > t2030);
    assert.ok(t2030 > t2330);
    assert.ok(t2330 > t0230);
  });

  it('decreases ambient temperature monotonically with mountain pass elevation', () => {
    const harbor0m = computeAmbientTempC(1260, 0, false);
    const midSlope220m = computeAmbientTempC(1260, 220, false);
    const ridge460m = computeAmbientTempC(1260, 460, false);
    assert.ok(harbor0m > midSlope220m);
    assert.ok(midSlope220m > ridge460m);
  });

  it('adds trapped exhaust heat inside tunnel bore relative to open mountain pass', () => {
    const outsidePortal = computeAmbientTempC(1260, 320, false);
    const insideYuchangBore = computeAmbientTempC(1260, 320, true);
    assert.ok(insideYuchangBore > outsidePortal + 6.0);
  });

  it('normalizes negative and multi-day clock minutes deterministically', () => {
    assert.equal(normalizeClockMinutes(1590), 150);
    assert.equal(normalizeClockMinutes(-90), 1350);
    assert.equal(
      computeAmbientTempC(1590, 100, false),
      computeAmbientTempC(150, 100, false),
    );
  });

  it('initializes dual-zone thermal state cleanly at -18.0C and +3.5C nominal setpoints', () => {
    const state = createInitialDualZoneThermalState();
    assert.equal(state.frozen.airTempC, -18.0);
    assert.equal(state.frozen.coreTempC, -18.0);
    assert.equal(state.frozen.stage, 'nominal');
    assert.equal(state.chilled.airTempC, 3.5);
    assert.equal(state.chilled.coreTempC, 3.5);
    assert.equal(state.chilled.stage, 'nominal');
  });

  it('maintains both zones within nominal SLA band under eco_auto closed-box cruising', () => {
    let state = createInitialDualZoneThermalState({ reeferMode: 'eco_auto' });
    for (let i = 0; i < 60; i += 1) {
      state = stepDualZoneThermal(state, { ambientTempC: 25.0 }, 10);
    }
    assert.equal(state.frozen.stage, 'nominal');
    assert.equal(state.chilled.stage, 'nominal');
    assert.ok(Math.abs(state.frozen.coreTempC - -18.0) < 1.2);
    assert.ok(Math.abs(state.chilled.coreTempC - 3.5) < 1.2);
  });

  it('pulls down elevated temperatures faster in continuous_max than standby_off', () => {
    let maxState = createInitialDualZoneThermalState({
      frozenAirTempC: -13.0,
      frozenCoreTempC: -14.2,
      chilledAirTempC: 7.2,
      chilledCoreTempC: 6.5,
      reeferMode: 'continuous_max',
    });
    let offState = createInitialDualZoneThermalState({
      frozenAirTempC: -13.0,
      frozenCoreTempC: -14.2,
      chilledAirTempC: 7.2,
      chilledCoreTempC: 6.5,
      reeferMode: 'standby_off',
    });

    maxState = stepDualZoneThermal(maxState, { ambientTempC: 26.0 }, 180);
    offState = stepDualZoneThermal(offState, { ambientTempC: 26.0 }, 180);

    assert.ok(maxState.frozen.coreTempC < -14.2);
    assert.ok(maxState.chilled.coreTempC < 6.5);
    assert.ok(offState.frozen.coreTempC > -14.2);
    assert.ok(offState.chilled.coreTempC > 6.5);
  });

  it('exhibits air vs core thermal capacitance asymmetry during sudden heat ingress', () => {
    let state = createInitialDualZoneThermalState({ reeferMode: 'standby_off' });
    state = stepDualZoneThermal(
      state,
      {
        ambientTempC: 28.0,
        doorIngressFrozenWatts: 1800,
        doorIngressChilledWatts: 2000,
      },
      30,
    );
    const frozenAirRise = state.frozen.airTempC - -18.0;
    const frozenCoreRise = state.frozen.coreTempC - -18.0;
    assert.ok(frozenAirRise > frozenCoreRise * 2.5);
  });

  it('models inter-compartment bulkhead heat transfer from warmer chilled bay to frozen bay', () => {
    const coldChilled = stepDualZoneThermal(
      createInitialDualZoneThermalState({
        reeferMode: 'standby_off',
        chilledAirTempC: 2.0,
        chilledCoreTempC: 2.0,
      }),
      { ambientTempC: -18.0 },
      60,
    );
    const hotChilled = stepDualZoneThermal(
      createInitialDualZoneThermalState({
        reeferMode: 'standby_off',
        chilledAirTempC: 18.0,
        chilledCoreTempC: 18.0,
      }),
      { ambientTempC: -18.0 },
      60,
    );
    assert.ok(hotChilled.lastBulkheadHeatFlowWatts > coldChilled.lastBulkheadHeatFlowWatts);
    assert.ok(hotChilled.frozen.airTempC > coldChilled.frozen.airTempC);
  });

  it('melts accumulated evaporator frost and injects bounded transient warmth during defrost', () => {
    let state = createInitialDualZoneThermalState({
      reeferMode: 'defrost',
      frostBuildUpPct: 75,
    });
    state = stepDualZoneThermal(state, { ambientTempC: 22.0 }, 90);
    assert.ok(state.frostBuildUpPct < 35);
    assert.equal(state.lastFrozenCoolingWatts, 0);
    assert.ok(state.frozen.airTempC > -18.0);
  });

  it('transitions frozen zone across nominal -> warn -> critical -> spoiled only after >= 90s > -12.0C', () => {
    assert.equal(classifyColdZoneStage('frozen_minus18', -18.0, 0, false), 'nominal');
    assert.equal(classifyColdZoneStage('frozen_minus18', -15.0, 0, false), 'warn');
    assert.equal(classifyColdZoneStage('frozen_minus18', -13.0, 0, false), 'critical');
    assert.equal(classifyColdZoneStage('frozen_minus18', -11.4, 89, false), 'critical');
    assert.equal(classifyColdZoneStage('frozen_minus18', -11.4, 90, false), 'spoiled');
  });

  it('detects chilled warm spoilage (> +8.5C) and freeze-damage (< -0.5C) excursions', () => {
    assert.equal(classifyColdZoneStage('chilled_plus35', 3.5, 0, false), 'nominal');
    assert.equal(classifyColdZoneStage('chilled_plus35', 6.5, 0, false), 'warn');
    assert.equal(classifyColdZoneStage('chilled_plus35', 0.3, 0, false), 'warn');
    assert.equal(classifyColdZoneStage('chilled_plus35', 8.9, 95, false), 'spoiled');
    assert.equal(classifyColdZoneStage('chilled_plus35', -0.8, 95, false), 'spoiled');
  });

  it('accumulates sustainedSpoilSec in ODE and latches spoiled status past 90s', () => {
    let state = createInitialDualZoneThermalState({
      reeferMode: 'standby_off',
      frozenAirTempC: -11.2,
      frozenCoreTempC: -11.2,
    });
    state = stepDualZoneThermal(state, { ambientTempC: 27.0 }, 85);
    assert.equal(state.frozen.stage, 'critical');
    assert.equal(state.frozen.spoiledLatched, false);

    state = stepDualZoneThermal(state, { ambientTempC: 27.0 }, 10);
    assert.equal(state.frozen.stage, 'spoiled');
    assert.equal(state.frozen.spoiledLatched, true);
    assert.ok(state.frozen.sustainedSpoilSec >= 90);
  });

  it('remains numerically bounded and strictly deterministic over long horizon steps', () => {
    const env = { ambientTempC: 26.5, doorIngressChilledWatts: 120 };
    let runA = createInitialDualZoneThermalState({ reeferMode: 'eco_auto' });
    let runB = createInitialDualZoneThermalState({ reeferMode: 'eco_auto' });
    for (let i = 0; i < 120; i += 1) {
      runA = stepDualZoneThermal(runA, env, 30);
      runB = stepDualZoneThermal(runB, env, 30);
    }
    assert.deepEqual(runA, runB);
    assert.ok(Number.isFinite(runA.frozen.coreTempC));
    assert.ok(Number.isFinite(runA.chilled.coreTempC));
    assert.equal(worstExcursionStage('warn', 'critical'), 'critical');
  });
});

// Suite 3: m8CompressorFuelAndGradeLoad (10 tests)
describe('Suite 3: m8CompressorFuelAndGradeLoad fuel, grade kW & precool', () => {
  it('returns zero extra diesel and zero parasitic kW in standby_off mode', () => {
    const res = computeReeferParasiticLoad('standby_off', 26, 2100, 55, 4);
    assert.equal(res.compressorRunning, false);
    assert.equal(res.extraFuelLph, 0);
    assert.equal(res.parasiticPowerKw, 0);
    assert.equal(res.engineTorqueDragNm, 0);
  });

  it('bounds running extra diesel burn strictly within +0.85 to +2.40 L/h across operating envelope', () => {
    const modes = ['eco_auto', 'continuous_max', 'defrost'];
    for (const mode of modes) {
      for (const amb of [10, 22, 36]) {
        for (const rpm of [850, 2200, 3400]) {
          for (const spd of [8, 35, 75]) {
            const load = computeReeferParasiticLoad(mode, amb, rpm, spd, 8);
            assert.ok(
              load.extraFuelLph >= MIN_RUNNING_REEFER_FUEL_LPH &&
                load.extraFuelLph <= MAX_RUNNING_REEFER_FUEL_LPH,
            );
          }
        }
      }
    }
  });

  it('bounds running compressor parasitic draw strictly within 3.2 to 6.8 kW', () => {
    const lowLoad = computeReeferParasiticLoad('eco_auto', 14, 950, 65, 0);
    const peakLoad = computeReeferParasiticLoad('continuous_max', 35, 3200, 12, 9);
    assert.ok(lowLoad.parasiticPowerKw >= MIN_RUNNING_PARASITIC_KW);
    assert.ok(peakLoad.parasiticPowerKw <= MAX_RUNNING_PARASITIC_KW);
    assert.ok(peakLoad.parasiticPowerKw > lowLoad.parasiticPowerKw);
  });

  it('consumes more diesel and kW in continuous_max than eco_auto at identical conditions', () => {
    const eco = computeReeferParasiticLoad('eco_auto', 25, 2000, 50, 2);
    const max = computeReeferParasiticLoad('continuous_max', 25, 2000, 50, 2);
    assert.ok(max.extraFuelLph > eco.extraFuelLph);
    assert.ok(max.parasiticPowerKw > eco.parasiticPowerKw);
  });

  it('increases parasitic climbing load and gradeClimbPenaltyKw on +8% mountain grades', () => {
    const flat = computeReeferParasiticLoad('continuous_max', 24, 2400, 42, 0);
    const grade8 = computeReeferParasiticLoad('continuous_max', 24, 2400, 42, 8);
    assert.ok(grade8.parasiticPowerKw > flat.parasiticPowerKw);
    assert.ok(grade8.gradeClimbPenaltyKw > 1.5);
    assert.equal(flat.gradeClimbPenaltyKw, 0);
  });

  it('derates condenser airflow factor in low-speed steep hairpins vs highway cruising', () => {
    const hairpin = computeCondenserAirflowFactor(14, 2850);
    const highway = computeCondenserAirflowFactor(60, 1900);
    assert.equal(highway, 1.0);
    assert.ok(hairpin < 0.78);
  });

  it('raises compressor head-pressure fuel draw during low-speed hairpin derating', () => {
    const cruise = computeReeferParasiticLoad('eco_auto', 25, 2500, 62, 6);
    const hairpinCrawl = computeReeferParasiticLoad('eco_auto', 25, 2500, 12, 6);
    assert.ok(hairpinCrawl.extraFuelLph > cruise.extraFuelLph);
    assert.ok(hairpinCrawl.effectiveCoolingEfficiency < cruise.effectiveCoolingEfficiency);
  });

  it('computes positive crankshaft torque drag (Nm) inversely related to RPM for given power', () => {
    const load = computeReeferParasiticLoad('continuous_max', 26, 2000, 45, 5);
    assert.ok(load.engineTorqueDragNm > 15.0 && load.engineTorqueDragNm < 40.0);
  });

  it('quotes 東油加油站 shore-power fast pre-cool at exact NT$ 180 and 0 L diesel burn', () => {
    const quote = quoteDongyouPrecoolService(18.0, 22.0);
    assert.equal(quote.stationBrand, DONGYOU_STATION_BRAND);
    assert.equal(quote.priceNtd, 180);
    assert.equal(quote.vehicleDieselBurnL, 0);
    assert.equal(quote.targetFrozenTempC, -18.0);
    assert.equal(quote.targetChilledTempC, 3.5);
    assert.ok(quote.estimatedPullDownMin >= 15);
  });

  it('applies 東油加油站 shore pre-cool to pull warm box cleanly to -18.0C / +3.5C with 0% frost', () => {
    const warmBox = createInitialDualZoneThermalState({
      frozenAirTempC: 12.0,
      frozenCoreTempC: 14.0,
      chilledAirTempC: 16.0,
      chilledCoreTempC: 16.0,
      reeferMode: 'standby_off',
      frostBuildUpPct: 42,
    });
    const precooled = applyDongyouShorePrecool(warmBox);
    assert.equal(precooled.frozen.coreTempC, -18.0);
    assert.equal(precooled.chilled.coreTempC, 3.5);
    assert.equal(precooled.frostBuildUpPct, 0);
    assert.equal(precooled.frozen.stage, 'nominal');
    assert.equal(precooled.chilled.stage, 'nominal');
  });
});

// Suite 4: m8DoorIngressAndUnloadTimer (11 tests)
describe('Suite 4: m8DoorIngressAndUnloadTimer buoyancy ingress, PVC 0.48x & timers', () => {
  it('keeps heat ingress at 0 W and timerBand green when both insulated doors are shut', () => {
    const closed = createInitialDoorIngressState({
      rearDoorOpen: false,
      sideDoorOpen: false,
    });
    const stepped = stepDoorOpenIngress(closed, 28, 82, 30);
    assert.equal(stepped.frozenIngressWatts, 0);
    assert.equal(stepped.chilledIngressWatts, 0);
    assert.equal(stepped.continuousOpenSec, 0);
    assert.equal(stepped.timerBand, 'green');
  });

  it('produces higher total heat ingress for full rear tailgate than right sliding door', () => {
    const rear = stepDoorOpenIngress(
      createInitialDoorIngressState({
        rearDoorOpen: true,
        pvcStripCurtainFitted: false,
      }),
      27,
      80,
      15,
    );
    const side = stepDoorOpenIngress(
      createInitialDoorIngressState({
        sideDoorOpen: true,
        pvcStripCurtainFitted: false,
      }),
      27,
      80,
      15,
    );
    const rearTotal = rear.frozenIngressWatts + rear.chilledIngressWatts;
    const sideTotal = side.frozenIngressWatts + side.chilledIngressWatts;
    assert.ok(rearTotal > sideTotal);
  });

  it('applies exact 0.48x PVC strip-curtain damping multiplier to door heat flux', () => {
    const noCurtain = stepDoorOpenIngress(
      createInitialDoorIngressState({
        rearDoorOpen: true,
        pvcStripCurtainFitted: false,
      }),
      28,
      78,
      20,
    );
    const withCurtain = stepDoorOpenIngress(
      createInitialDoorIngressState({
        rearDoorOpen: true,
        pvcStripCurtainFitted: true,
      }),
      28,
      78,
      20,
    );
    assert.equal(PVC_STRIP_CURTAIN_FLUX_FACTOR, 0.48);
    assert.ok(
      Math.abs(
        withCurtain.frozenIngressWatts / noCurtain.frozenIngressWatts - 0.48,
      ) < 1e-12,
    );
    assert.ok(
      Math.abs(
        withCurtain.chilledIngressWatts / noCurtain.chilledIngressWatts - 0.48,
      ) < 1e-12,
    );
  });

  it('keeps unload countdown in green band from 0s through 45s', () => {
    assert.equal(UNLOAD_GREEN_LIMIT_SEC, 45);
    const s45 = stepDoorOpenIngress(
      createInitialDoorIngressState({ rearDoorOpen: true }),
      25,
      75,
      45,
    );
    assert.equal(s45.timerBand, 'green');
    assert.equal(s45.remainingGreenSec, 0);
  });

  it('transitions unload countdown to amber warning between >45s and 75s', () => {
    assert.equal(UNLOAD_AMBER_LIMIT_SEC, 75);
    const s60 = stepDoorOpenIngress(
      createInitialDoorIngressState({ rearDoorOpen: true }),
      25,
      75,
      60,
    );
    assert.equal(s60.timerBand, 'amber');
    assert.equal(classifyUnloadTimerBand(75, true), 'amber');
  });

  it('escalates to critical past 75s with surging air and core temperature spike rates', () => {
    const s30 = stepDoorOpenIngress(
      createInitialDoorIngressState({
        rearDoorOpen: true,
        pvcStripCurtainFitted: false,
      }),
      27,
      82,
      30,
    );
    const s85 = stepDoorOpenIngress(
      createInitialDoorIngressState({
        rearDoorOpen: true,
        pvcStripCurtainFitted: false,
      }),
      27,
      82,
      85,
    );
    assert.equal(s85.timerBand, 'critical');
    assert.ok(s85.airSpikeRateChilledCPerMin > s30.airSpikeRateChilledCPerMin * 1.6);
    assert.ok(s85.coreSpikeRateFrozenCPerMin > s30.coreSpikeRateFrozenCPerMin * 1.6);
  });

  it('resets continuousOpenSec and returns to green immediately once doors close', () => {
    const opened = stepDoorOpenIngress(
      createInitialDoorIngressState({ sideDoorOpen: true }),
      26,
      80,
      65,
    );
    assert.equal(opened.timerBand, 'amber');
    const closingInput = Object.assign({}, opened, { sideDoorOpen: false });
    const closedAgain = stepDoorOpenIngress(closingInput, 26, 80, 5);
    assert.equal(closedAgain.continuousOpenSec, 0);
    assert.equal(closedAgain.timerBand, 'green');
    assert.equal(closedAgain.remainingGreenSec, 45);
  });

  it('triggers latch-forgot-open driving alarm when moving > 3 km/h with an unlatched door', () => {
    const stationaryOpen = stepDoorOpenIngress(
      createInitialDoorIngressState({
        sideDoorOpen: true,
        vehicleSpeedKmh: 0,
      }),
      24,
      75,
      5,
    );
    const rollingOpen = stepDoorOpenIngress(
      createInitialDoorIngressState({
        sideDoorOpen: true,
        vehicleSpeedKmh: 18,
      }),
      24,
      75,
      5,
    );
    assert.equal(stationaryOpen.latchForgotOpenAlarm, false);
    assert.equal(rollingOpen.latchForgotOpenAlarm, true);
    assert.ok(rollingOpen.frozenIngressWatts > stationaryOpen.frozenIngressWatts);
  });

  it('clears latch-forgot-open alarm when doors are latched at highway speed', () => {
    const cruisingLatched = stepDoorOpenIngress(
      createInitialDoorIngressState({
        rearDoorOpen: false,
        sideDoorOpen: false,
        vehicleSpeedKmh: 65,
      }),
      24,
      75,
      10,
    );
    assert.equal(cruisingLatched.latchForgotOpenAlarm, false);
  });

  it('increases latent heat ingress monotonically with coastal relative humidity', () => {
    const dry = stepDoorOpenIngress(
      createInitialDoorIngressState({ rearDoorOpen: true }),
      26,
      35,
      20,
    );
    const humidHarbor = stepDoorOpenIngress(
      createInitialDoorIngressState({ rearDoorOpen: true }),
      26,
      92,
      20,
    );
    assert.ok(humidHarbor.chilledIngressWatts > dry.chilledIngressWatts);
  });

  it('amplifies cross-draft heat ingress when both rear and side doors are open together', () => {
    const rearOnly = stepDoorOpenIngress(
      createInitialDoorIngressState({
        rearDoorOpen: true,
        pvcStripCurtainFitted: false,
      }),
      26,
      80,
      20,
    );
    const sideOnly = stepDoorOpenIngress(
      createInitialDoorIngressState({
        sideDoorOpen: true,
        pvcStripCurtainFitted: false,
      }),
      26,
      80,
      20,
    );
    const bothOpen = stepDoorOpenIngress(
      createInitialDoorIngressState({
        rearDoorOpen: true,
        sideDoorOpen: true,
        pvcStripCurtainFitted: false,
      }),
      26,
      80,
      20,
    );
    assert.ok(
      bothOpen.frozenIngressWatts >
        rearOnly.frozenIngressWatts + sideOnly.frozenIngressWatts,
    );
  });
});

// Suite 5: m8ExcursionLedgerAndSla (12 tests)
describe('Suite 5: m8ExcursionLedgerAndSla integrals, star caps, double-entry & v2 career', () => {
  it('keeps frozenDegMin and chilledDegMin at 0 when temperatures stay inside nominal band', () => {
    let stop = createStopExcursionIntegral('stop_clean');
    stop = accumulateStopExcursionSample(
      stop,
      -18.0,
      3.5,
      'nominal',
      'nominal',
      300,
    );
    assert.equal(stop.frozenDegMin, 0);
    assert.equal(stop.chilledDegMin, 0);
  });

  it('integrates frozen and chilled degree-minutes accurately for warm and cold excursions', () => {
    let stop = createStopExcursionIntegral('stop_excursion');
    stop = accumulateStopExcursionSample(
      stop,
      -13.5,
      8.2,
      'warn',
      'critical',
      120,
    );
    assert.ok(Math.abs(stop.frozenDegMin - 4.0) < 1e-9);
    assert.ok(Math.abs(stop.chilledDegMin - 4.0) < 1e-9);
  });

  it('allows clean on-time cold-chain delivery to achieve > 4.50 star rating', () => {
    const cleanStop = createStopExcursionIntegral('stop_1');
    const outcome = computeColdChainSlaOutcome({
      stops: [cleanStop],
      baseFreightNtd: 2850,
      deliveredOnTime: true,
      baseDriverStarScore: 4.72,
      compressorFuelLiters: 2.6,
    });
    assert.equal(outcome.cleanColdChain, true);
    assert.ok(outcome.finalStarRating > 4.5);
    assert.equal(outcome.excursionDiscountPenaltyNtd, 0);
    assert.equal(outcome.spoilageClaimPenaltyNtd, 0);
  });

  it('caps star rating at <= 4.40 when an excursion warning occurs without spoilage', () => {
    let warnStop = createStopExcursionIntegral('stop_warn');
    warnStop = accumulateStopExcursionSample(
      warnStop,
      -14.2,
      3.8,
      'warn',
      'nominal',
      180,
    );
    const outcome = computeColdChainSlaOutcome({
      stops: [warnStop],
      baseFreightNtd: 2850,
      deliveredOnTime: true,
      baseDriverStarScore: 4.95,
      compressorFuelLiters: 2.8,
    });
    assert.equal(STAR_CAP_ON_EXCURSION_WARN, 4.4);
    assert.equal(outcome.hadWarning, true);
    assert.equal(outcome.hadSpoilage, false);
    assert.ok(outcome.finalStarRating <= 4.4);
    assert.equal(outcome.finalStarRating, 4.4);
  });

  it('caps star rating at <= 4.10 on spoiled cargo claim', () => {
    let spoiledStop = createStopExcursionIntegral('stop_spoil');
    spoiledStop = accumulateStopExcursionSample(
      spoiledStop,
      -10.5,
      9.4,
      'spoiled',
      'spoiled',
      240,
    );
    const outcome = computeColdChainSlaOutcome({
      stops: [spoiledStop],
      baseFreightNtd: 2850,
      deliveredOnTime: true,
      baseDriverStarScore: 4.95,
      compressorFuelLiters: 3.1,
    });
    assert.equal(STAR_CAP_ON_SPOILED_CLAIM, 4.1);
    assert.equal(outcome.hadSpoilage, true);
    assert.ok(outcome.finalStarRating <= 4.1);
    assert.equal(outcome.finalStarRating, 4.1);
    assert.ok(outcome.spoilageClaimPenaltyNtd >= 650);
  });

  it('balances double-entry settlement ledger with discrepancy === 0 on clean run', () => {
    const outcome = computeColdChainSlaOutcome({
      stops: [createStopExcursionIntegral('s1')],
      baseFreightNtd: 2850,
      deliveredOnTime: true,
      compressorFuelLiters: 2.4,
      usedDongyouPrecool: true,
    });
    const ledger = computeColdChainSettlementLedger(outcome);
    assert.equal(ledger.discrepancy, 0);
    assert.equal(ledger.totalDebitsNtd, ledger.totalCreditsNtd);
    assert.ok(ledger.netDriverSettlementNtd > 2500);
  });

  it('balances double-entry settlement ledger with discrepancy === 0 even on severe multi-stop spoilage deficit', () => {
    const badStops = ['s1', 's2', 's3', 's4'].map((id) =>
      accumulateStopExcursionSample(
        createStopExcursionIntegral(id),
        -8.0,
        12.0,
        'spoiled',
        'spoiled',
        360,
      ),
    );
    const outcome = computeColdChainSlaOutcome({
      stops: badStops,
      baseFreightNtd: 1200,
      deliveredOnTime: false,
      compressorFuelLiters: 4.5,
      usedDongyouPrecool: true,
    });
    const ledger = computeColdChainSettlementLedger(outcome);
    assert.equal(ledger.discrepancy, 0);
    assert.equal(ledger.totalDebitsNtd, ledger.totalCreditsNtd);
    assert.ok(ledger.netDriverSettlementNtd < 0);
  });

  it('populates exact Traditional Chinese line items in double-entry postings', () => {
    let warnStop = createStopExcursionIntegral('s_zh');
    warnStop = accumulateStopExcursionSample(
      warnStop,
      -13.8,
      6.9,
      'warn',
      'warn',
      150,
    );
    const outcome = computeColdChainSlaOutcome({
      stops: [warnStop],
      baseFreightNtd: 2400,
      deliveredOnTime: true,
      compressorFuelLiters: 2.2,
    });
    const ledger = computeColdChainSettlementLedger(outcome);
    const labels = ledger.postings.map((p) => p.labelZhTw);
    assert.ok(labels.includes('夜間冷鏈準點加成'));
    assert.ok(labels.includes('冷鏈壓縮機油資提列'));
    assert.ok(labels.includes('失溫折價扣款'));
    assert.ok(labels.includes('貨損退貨理賠'));
  });

  it('migrates v1 career snapshot losslessly to tts.courier.career.v2 with initialized cold-chain fields', () => {
    const v1 = {
      schemaVersion: 1,
      driverId: 'drv_taitung_08',
      balanceNtd: 48200,
      completedShifts: 19,
      averageRating: 4.82,
      unlockedVehicleTiers: ['T1_KEI_VAN', 'T2B_DUAL_ZONE_REEFER'],
      mountainCrossingsCompleted: 6,
      legacyMetadata: { homeDepot: '成功港站', badgeCount: 4 },
    };
    const v2 = migrateCareerV1ToV2(v1);
    assert.equal(v2.storageKey, 'tts.courier.career.v2');
    assert.equal(v2.schemaVersion, 2);
    assert.equal(v2.driverId, 'drv_taitung_08');
    assert.equal(v2.balanceNtd, 48200);
    assert.equal(v2.mountainCrossingsCompleted, 6);
    assert.deepEqual(v2.legacyMetadata, { homeDepot: '成功港站', badgeCount: 4 });
    assert.equal(v2.reeferShiftsCompleted, 0);
    assert.equal(v2.cleanColdChainRate, 1.0);
    assert.equal(v2.excursionPenaltiesNtd, 0);
    assert.equal(v2.coldChainBonusesNtd, 0);
    assert.equal(v2.totalCompressorFuelNtd, 0);
  });

  it('updates career v2 cold-chain counters accurately across clean and penalized shifts', () => {
    let career = migrateCareerV1ToV2({
      driverId: 'drv_hl_01',
      balanceNtd: 10000,
      completedShifts: 2,
      averageRating: 4.75,
    });
    const cleanOutcome = computeColdChainSlaOutcome({
      stops: [createStopExcursionIntegral('a')],
      baseFreightNtd: 2500,
      deliveredOnTime: true,
      compressorFuelLiters: 2.0,
    });
    career = applyColdChainShiftToCareerV2(
      career,
      cleanOutcome,
      computeColdChainSettlementLedger(cleanOutcome),
    );

    const warnStop = accumulateStopExcursionSample(
      createStopExcursionIntegral('b'),
      -13.0,
      3.5,
      'critical',
      'nominal',
      180,
    );
    const warnOutcome = computeColdChainSlaOutcome({
      stops: [warnStop],
      baseFreightNtd: 2500,
      deliveredOnTime: false,
      compressorFuelLiters: 2.0,
    });
    career = applyColdChainShiftToCareerV2(
      career,
      warnOutcome,
      computeColdChainSettlementLedger(warnOutcome),
    );

    assert.equal(career.reeferShiftsCompleted, 2);
    assert.equal(career.cleanColdChainRate, 0.5);
    assert.ok(career.coldChainBonusesNtd > 0);
    assert.ok(career.excursionPenaltiesNtd > 0);
    assert.ok(career.totalCompressorFuelNtd > 0);
  });

  it('computes deterministic FNV-1a 32-bit hex checksums and round-trips career v2 JSON', () => {
    assert.equal(computeFnv1a32Hex(''), '811c9dc5');
    const career = migrateCareerV1ToV2({
      driverId: 'drv_fnv',
      balanceNtd: 15600,
      completedShifts: 5,
      averageRating: 4.9,
    });
    const json = serializeCareerV2(career);
    const restored = deserializeCareerV2(json);
    assert.deepEqual(restored, career);
    assert.equal(computeCareerV2ChecksumHex(restored), computeCareerV2ChecksumHex(career));
  });

  it('rejects tampered career v2 payload on FNV-1a checksum mismatch', () => {
    const career = migrateCareerV1ToV2({
      driverId: 'drv_tamper',
      balanceNtd: 12000,
      completedShifts: 3,
      averageRating: 4.7,
    });
    const json = serializeCareerV2(career);
    const tampered = json.replace('12000', '99999');
    assert.throws(() => deserializeCareerV2(tampered), /checksum mismatch/);
  });
});

// Suite 6: m8NightShiftCatalog (8 tests)
describe('Suite 6: m8NightShiftCatalog East-Taiwan nocturnal waves & parody audit', () => {
  it('lists all 4 canonical East-Taiwan dusk/night perishable waves in deterministic order', () => {
    const waves = listNightShiftWaves();
    assert.equal(waves.length, 4);
    assert.deepEqual(
      waves.map((w) => w.waveId),
      [
        'chenggong_sashimi_evening',
        'yuchang_night_crossing',
        'hualien_harbor_dongdamen',
        'tai11a_midnight_dairy_loop',
      ],
    );
  });

  it('covers 成功漁港, 台30玉長公路/玉里鎮公有市場, 花蓮港/東大門夜市, and 台11甲光豐/光復/池上', () => {
    const cg = getNightShiftWaveById('chenggong_sashimi_evening');
    const yc = getNightShiftWaveById('yuchang_night_crossing');
    const hl = getNightShiftWaveById('hualien_harbor_dongdamen');
    const gf = getNightShiftWaveById('tai11a_midnight_dairy_loop');

    assert.ok(cg.stops.some((s) => s.publicLandmarkZhTw.includes('成功漁港')));
    assert.equal(yc.traversesYuchangTunnel, true);
    assert.ok(yc.stops.some((s) => s.publicLandmarkZhTw.includes('玉里鎮公有市場')));
    assert.ok(hl.stops.some((s) => s.publicLandmarkZhTw.includes('花蓮港')));
    assert.ok(hl.stops.some((s) => s.publicLandmarkZhTw.includes('花蓮東大門夜市')));
    assert.ok(gf.corridorSummaryZhTw.includes('台11甲'));
    assert.ok(gf.stops.some((s) => s.publicLandmarkZhTw.includes('池上')));
  });

  it('constrains every wave dispatch and deadline within the 17:30-02:30 nocturnal shift window', () => {
    assert.equal(NIGHT_SHIFT_OPEN_CLOCK_MIN, 1050);
    assert.equal(NIGHT_SHIFT_CLOSE_CLOCK_MIN, 150);
    for (const wave of listNightShiftWaves()) {
      assert.equal(
        isClockWithinNightWindow(
          wave.dispatchClockMin,
          NIGHT_SHIFT_OPEN_CLOCK_MIN,
          NIGHT_SHIFT_CLOSE_CLOCK_MIN,
        ),
        true,
      );
      assert.equal(
        isClockWithinNightWindow(
          wave.deadlineClockMin,
          NIGHT_SHIFT_OPEN_CLOCK_MIN,
          NIGHT_SHIFT_CLOSE_CLOCK_MIN,
        ),
        true,
      );
    }
  });

  it('handles midnight wrap-around lookup cleanly for active waves at 20:45 and 01:15', () => {
    const at2045 = getActiveNightWavesAtClock(1245).map((w) => w.waveId);
    assert.ok(at2045.includes('yuchang_night_crossing'));
    assert.ok(at2045.includes('hualien_harbor_dongdamen'));

    const at0115 = getActiveNightWavesAtClock(75).map((w) => w.waveId);
    assert.deepEqual(at0115, ['tai11a_midnight_dairy_loop']);
  });

  it('recommends T2B_DUAL_ZONE_REEFER tier and pre-cool readiness on all 4 waves', () => {
    for (const wave of listNightShiftWaves()) {
      assert.equal(wave.recommendedVehicleTier, 'T2B_DUAL_ZONE_REEFER');
      assert.equal(wave.precoolRequired, true);
      assert.equal(wave.pvcCurtainRecommended, true);
    }
  });

  it('passes catalog brand safety audit with 100% safe-parody brands and heavyCoeRigCount === 0', () => {
    const audit = auditNightShiftCatalogSafety();
    assert.equal(audit.waveCount, 4);
    assert.equal(audit.allBrandsSafeParody, true);
    assert.equal(audit.heavyCoeRigAllowed, false);
    assert.equal(audit.totalHeavyCoeRigCount, 0);
    assert.equal(audit.allWithinDuskNightWindow, true);
  });

  it('ensures every stop carries dual-zone perishable cargo weights and safe unload budget <= 45s', () => {
    for (const wave of listNightShiftWaves()) {
      let totalFrozen = 0;
      let totalChilled = 0;
      for (const stop of wave.stops) {
        totalFrozen += stop.frozenCargoKg;
        totalChilled += stop.chilledCargoKg;
        assert.ok(stop.expectedUnloadSec > 0 && stop.expectedUnloadSec <= 45);
      }
      assert.ok(totalFrozen > 0);
      assert.ok(totalChilled > 0);
    }
  });

  it('contains zero real corporate trademarks across all catalog titles, corridors, and consignees', () => {
    const bannedSeqs = [
      [0x9ed1, 0x8c93],
      [0x65b0, 0x7af9, 0x7269, 0x6d41],
      [0x5609, 0x91cc, 0x5927, 0x69ae],
      [0x5b85, 0x6025, 0x4fbf],
      [0x7d71, 0x4e00, 0x901f, 0x9054],
      [0x53f0, 0x7063, 0x4e2d, 0x6cb9],
    ];
    const blob = JSON.stringify(listNightShiftWaves());
    for (const seq of bannedSeqs) {
      assert.equal(blob.includes(decodeCodePoints(seq)), false);
    }
  });
});

// Suite 7: m8NightVisibilityAndHudContract (10 tests)
describe('Suite 7: m8NightVisibilityAndHudContract lighting, adaptation & atomic HUD sync', () => {
  it('darkens sky and fog luminance monotonically from 17:30 dusk to 22:00 deep night', () => {
    const dusk = computeNocturnalLuminanceSchedule(1050);
    const twilight = computeNocturnalLuminanceSchedule(1125);
    const night = computeNocturnalLuminanceSchedule(1320);
    assert.ok(dusk.skyLuminanceNorm > twilight.skyLuminanceNorm);
    assert.ok(twilight.skyLuminanceNorm > night.skyLuminanceNorm);
    assert.ok(dusk.fogLuminanceNorm > night.fogLuminanceNorm);
    assert.equal(night.phaseLabel, 'deep_night');
  });

  it('maintains deep nocturnal luminance post-midnight through 02:00', () => {
    const at0200 = computeNocturnalLuminanceSchedule(120);
    assert.equal(at0200.phaseLabel, 'deep_night');
    assert.ok(at0200.skyLuminanceNorm <= 0.05);
  });

  it('follows reverse night-tunnel eye adaptation 0.42 dark highway -> 0.86 sodium bore -> 0.42 exit', () => {
    assert.equal(NIGHT_HIGHWAY_EYE_ADAPTATION, 0.42);
    assert.equal(SODIUM_TUNNEL_EYE_ADAPTATION, 0.86);

    const openHighway = computeNightTunnelEyeAdaptation({
      inTunnelBore: false,
      boreLengthM: 2660,
      distanceIntoBoreM: 0,
      distanceSinceExitM: null,
    });
    const midBore = computeNightTunnelEyeAdaptation({
      inTunnelBore: true,
      boreLengthM: 2660,
      distanceIntoBoreM: 900,
      distanceSinceExitM: null,
    });
    const justExited = computeNightTunnelEyeAdaptation({
      inTunnelBore: false,
      boreLengthM: 2660,
      distanceIntoBoreM: 0,
      distanceSinceExitM: 45,
    });
    const recoveredDark = computeNightTunnelEyeAdaptation({
      inTunnelBore: false,
      boreLengthM: 2660,
      distanceIntoBoreM: 0,
      distanceSinceExitM: 260,
    });

    assert.equal(openHighway, 0.42);
    assert.equal(midBore, 0.86);
    assert.ok(justExited > 0.42 && justExited < 0.86);
    assert.equal(recoveredDark, 0.42);
  });

  it('permits high-beam on dark unlit mountain roads when no oncoming vehicle is nearby', () => {
    const res = evaluateHeadlightBeamCompliance('high_beam', false, 340, false);
    assert.equal(ONCOMING_GLARE_COURTESY_DIST_M, 180);
    assert.equal(res.beamCompliant, true);
    assert.equal(res.glareCourtesyViolation, false);
    assert.equal(res.advisoryBeam, 'high_beam');
  });

  it('flags glare courtesy violation when high-beam is kept on facing oncoming traffic or inside bore', () => {
    const oncoming = evaluateHeadlightBeamCompliance('high_beam', false, 110, false);
    const inBore = evaluateHeadlightBeamCompliance('high_beam', true, null, false);
    const dipped = evaluateHeadlightBeamCompliance('low_beam', false, 110, false);

    assert.equal(oncoming.glareCourtesyViolation, true);
    assert.equal(oncoming.advisoryBeam, 'low_beam');
    assert.equal(inBore.glareCourtesyViolation, true);
    assert.equal(dipped.beamCompliant, true);
  });

  it('formats canonical dual-zone temperature string verbatim as 冷凍 -18.0°C / 冷藏 +3.5°C', () => {
    assert.equal(
      formatDualZoneHudTempText(-18.0, 3.5),
      '冷凍 -18.0°C / 冷藏 +3.5°C',
    );
  });

  it('formats inside-bore remaining distance string verbatim as 出玉長隧道東口 · 剩餘 <N> m', () => {
    const copy = formatInsideBoreRemainingText({
      inTunnelBore: true,
      tunnelNameZhTw: '玉長隧道',
      heading: 'eastbound',
      boreLengthM: 2660,
      distanceIntoBoreM: 1820,
      distanceSinceExitM: null,
    });
    assert.equal(copy, '出玉長隧道東口 · 剩餘 840 m');
  });

  it('synchronizes gear, fuel %, grade, and dual-zone temps identically across all 4 HUD surfaces', () => {
    const snap = buildM8UnifiedHudSnapshot(
      {
        gear: '3',
        speedKmh: 54,
        engineRpm: 2450,
        fuelPct: 68.4,
        gradePct: 7.8,
        inPitStop: false,
        clockMin: 1240,
        requestedBeam: 'low_beam',
        oncomingTrafficDistM: null,
        streetLitUrbanZone: false,
      },
      {
        mode: 'eco_auto',
        frozenAirTempC: -17.9,
        frozenCoreTempC: -18.0,
        chilledAirTempC: 3.6,
        chilledCoreTempC: 3.5,
        frozenStage: 'nominal',
        chilledStage: 'nominal',
        doorAlarmActive: false,
        extraFuelLph: 1.18,
      },
      {
        inTunnelBore: true,
        tunnelNameZhTw: '玉長隧道',
        heading: 'eastbound',
        boreLengthM: 2660,
        distanceIntoBoreM: 1460,
        distanceSinceExitM: null,
      },
      {
        activeWaveId: 'yuchang_night_crossing',
        nextStopNameZhTw: '玉里鎮公有市場',
        remainingRouteMeters: 14200,
      },
    );

    assert.equal(snap.courierDrivingPill.domId, '#courierDrivingPill');
    assert.equal(snap.courierMountainTelemetry.domId, '#courierMountainTelemetry');
    assert.equal(snap.courierColdChainPill.domId, '#courierColdChainPill');

    assert.equal(snap.courierDrivingPill.gear, '3');
    assert.equal(snap.courierMountainTelemetry.gear, '3');
    assert.equal(snap.cockpitMfd.gear, '3');

    assert.equal(snap.courierDrivingPill.fuelText, '68.4%');
    assert.equal(snap.courierMountainTelemetry.fuelText, '68.4%');
    assert.equal(snap.cockpitMfd.fuelText, '68.4%');

    assert.equal(snap.courierMountainTelemetry.gradeText, '+7.8%');
    assert.equal(snap.cockpitMfd.gradeText, '+7.8%');

    assert.equal(
      snap.courierColdChainPill.dualZoneTempText,
      '冷凍 -18.0°C / 冷藏 +3.5°C',
    );
    assert.equal(
      snap.cockpitMfd.dualZoneTempText,
      '冷凍 -18.0°C / 冷藏 +3.5°C',
    );
    assert.equal(
      snap.courierMountainTelemetry.navStatusText,
      '出玉長隧道東口 · 剩餘 1200 m',
    );
    assert.equal(snap.cockpitMfd.navBannerText, '出玉長隧道東口 · 剩餘 1200 m');
  });

  it('enforces pit-stop 0.0% grade and P/N gear across all HUD pills on 東油加油站 forecourt', () => {
    const pitSnap = buildM8UnifiedHudSnapshot(
      {
        gear: 'D',
        speedKmh: 0,
        engineRpm: 750,
        fuelPct: 92.0,
        gradePct: 3.4,
        inPitStop: true,
        clockMin: 1090,
        requestedBeam: 'low_beam',
        oncomingTrafficDistM: null,
        streetLitUrbanZone: true,
      },
      {
        mode: 'continuous_max',
        frozenAirTempC: -18.0,
        frozenCoreTempC: -18.0,
        chilledAirTempC: 3.5,
        chilledCoreTempC: 3.5,
        frozenStage: 'nominal',
        chilledStage: 'nominal',
        doorAlarmActive: false,
        extraFuelLph: 0,
      },
      {
        inTunnelBore: false,
        tunnelNameZhTw: '玉長隧道',
        heading: 'westbound',
        boreLengthM: 2660,
        distanceIntoBoreM: 0,
        distanceSinceExitM: null,
      },
      {
        activeWaveId: 'chenggong_sashimi_evening',
        nextStopNameZhTw: '寧埔台灣海鷗通海岸冷藏中繼站',
        remainingRouteMeters: 8500,
      },
    );

    assert.equal(pitSnap.canonicalGear, 'P');
    assert.equal(pitSnap.courierDrivingPill.gear, 'P');
    assert.equal(pitSnap.courierMountainTelemetry.gear, 'P');
    assert.equal(pitSnap.cockpitMfd.gear, 'P');
    assert.equal(pitSnap.canonicalGradeText, '0.0%');
    assert.equal(pitSnap.courierMountainTelemetry.gradeText, '0.0%');
    assert.equal(pitSnap.cockpitMfd.gradeText, '0.0%');
  });

  it('propagates worst excursion stage and door alarm state into #courierColdChainPill', () => {
    const alarmSnap = buildM8UnifiedHudSnapshot(
      {
        gear: '2',
        speedKmh: 24,
        engineRpm: 2100,
        fuelPct: 44.5,
        gradePct: -6.2,
        inPitStop: false,
        clockMin: 1360,
        requestedBeam: 'low_beam',
        oncomingTrafficDistM: 90,
        streetLitUrbanZone: false,
      },
      {
        mode: 'eco_auto',
        frozenAirTempC: -13.1,
        frozenCoreTempC: -14.8,
        chilledAirTempC: 8.1,
        chilledCoreTempC: 7.7,
        frozenStage: 'warn',
        chilledStage: 'critical',
        doorAlarmActive: true,
        extraFuelLph: 1.52,
      },
      {
        inTunnelBore: false,
        tunnelNameZhTw: '玉長隧道',
        heading: 'westbound',
        boreLengthM: 2660,
        distanceIntoBoreM: 0,
        distanceSinceExitM: null,
      },
      {
        activeWaveId: 'tai11a_midnight_dairy_loop',
        nextStopNameZhTw: '光復竹風山海農產冷藏預置站',
        remainingRouteMeters: 5300,
      },
    );

    assert.equal(alarmSnap.courierColdChainPill.worstStage, 'critical');
    assert.equal(alarmSnap.courierColdChainPill.doorAlarmActive, true);
    assert.equal(alarmSnap.courierColdChainPill.compressorFuelText, '+1.52 L/h');
    assert.equal(alarmSnap.courierMountainTelemetry.gradeText, '-6.2%');
  });
});
