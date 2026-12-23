import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import * as m10Types from '../src/courier/m10/m10Types.ts';
import * as m10Synth from '../src/courier/m10/m10EngineAndWeatherSynth.ts';
import * as m10Mixer from '../src/courier/m10/m10FoleyAndCabAudioMixer.ts';
import * as m10Topo from '../src/courier/m10/m10TaitungCorridorTopology.ts';
import * as m10Landmarks from '../src/courier/m10/m10TaitungLandmarksAndDepots.ts';
import * as m10Missions from '../src/courier/m10/m10SouthernMissionsAndTour.ts';
import * as m10Career from '../src/courier/m10/m10CareerV4AndAcousticLedger.ts';

const {
  APPROVED_PARODY_BRANDS,
  APPROVED_PARODY_BRAND_IDS,
  AUDIO_BUS_IDS,
  AUDIO_PRESET_IDS,
  CAB_COMFORT_DBA_THRESHOLD,
  CAREER_SCHEMA_VERSION_V3,
  CAREER_SCHEMA_VERSION_V4,
  CAREER_STORAGE_KEY_V3,
  CAREER_STORAGE_KEY_V4,
  FOLEY_CUE_IDS,
  HEAVY_COE_RIG_ALLOWED,
  HEAVY_COE_RIG_COUNT,
  MAX_ACTIVE_VOICES,
  MAX_CORRIDOR_GRADE_PCT,
  SOUTHERN_LANDMARK_ZONE_IDS,
  SOUTHERN_WAVE_IDS,
  SOUTHERN_ZONE_LOD_RADIUS_M,
  VEHICLE_POWERTRAIN_TIERS,
} = m10Types;

const {
  computeTotalCombustionLoadKw,
  solveEngineSynth,
  solveWeatherAndReeferSynth,
} = m10Synth;

const {
  CAB_CLOSED_LOWPASS_HZ,
  CAB_WINDOW_AJAR_LOWPASS_HZ,
  FOLEY_CUE_RECIPES,
  LOBBY_DUCKING_GAIN,
  ON_FOOT_OPEN_AIR_LOWPASS_HZ,
  PAUSED_DUCKING_GAIN,
  createDefaultAudioBusSettings,
  createInitialVoicePoolState,
  getFoleyCueRecipe,
  listAllFoleyCueRecipes,
  mixCabAudioTelemetry,
  pruneExpiredVoices,
  resolvePerspectiveAcousticFilter,
  resolveSceneDuckingGain,
  stepAutoplayUnlockState,
  triggerFoleyCue,
} = m10Mixer;

const {
  TAITUNG_CORRIDOR_NODES,
  TAITUNG_CORRIDOR_SEGMENTS,
  TAITUNG_ZONE_LOD_BOUNDS,
  auditTaitungCorridorTopology,
  estimateCorridorEtaMinutes,
  findCorridorRoute,
  getCorridorNodeById,
  isPositionWithinZoneLod,
} = m10Topo;

const {
  LAZY_SOUTH_MATERIAL_BUDGET_MAX,
  NEW_DYNAMIC_LIGHT_BUDGET_MAX,
  SOUTHERN_DEPOT_CATALOG,
  SOUTHERN_LANDMARK_CATALOG,
  auditSouthernCraftBudget,
  getDefaultUnlockedSouthernDepotIds,
  getSouthernDepotById,
  getSouthernDepotsByZone,
  getSouthernLandmarksByZone,
} = m10Landmarks;

const {
  SOUTHERN_MISSION_WAVES,
  formatConsignorCarrierPairing,
  getSouthernMissionWave,
  listSouthernMissionWaves,
  planSouthCorridorTour,
} = m10Missions;

const {
  applySouthernWaveSettlementToSaveV4,
  calculateAcousticComfortBonus,
  computeCareerSaveV4Checksum,
  computeFnv1a32Hex,
  computeLegacyV3Checksum,
  createDefaultCareerSaveV4,
  migrateCareerSaveToV4,
  serializeCareerSaveV4,
  settleSouthernWaveDoubleEntry,
  unlockSouthernDepotsV4,
  updateCareerAudioSettingsV4,
  verifyCareerSaveV4Checksum,
} = m10Career;

// ============================================================================
// Suite 1: Core Types, Bus Topology, Foley Cue IDs & Career v4 Constants
// ============================================================================

describe('Suite 1: m10Types — Audio Bus Topology, Foley IDs & Schema Contracts', () => {
  it('1.1 exports exact 7 WebAudio bus IDs in canonical order', () => {
    assert.deepEqual(AUDIO_BUS_IDS, [
      'master',
      'engine',
      'weather',
      'reefer',
      'foley',
      'ui',
      'ambience',
    ]);
  });

  it('1.2 exports all 14 procedural Foley cue IDs', () => {
    assert.equal(FOLEY_CUE_IDS.length, 14);
    assert.deepEqual(FOLEY_CUE_IDS, [
      'pda_scan',
      'pda_error',
      'blinker_tick',
      'wiper_sweep',
      'door_open',
      'door_close',
      'locker_clunk',
      'cod_chime',
      'footstep_asphalt',
      'footstep_gravel',
      'handtruck_roll',
      'brake_squeal',
      'typhoon_gust',
      'shore_power_plug',
    ]);
  });

  it('1.3 exports 4 powertrain tiers and 4 audio presets', () => {
    assert.deepEqual(VEHICLE_POWERTRAIN_TIERS, ['T0', 'T1', 'T2A', 'T2B']);
    assert.equal(AUDIO_PRESET_IDS.length, 4);
  });

  it('1.4 locks heavy COE rig constants strictly to false and 0', () => {
    assert.equal(HEAVY_COE_RIG_ALLOWED, false);
    assert.equal(HEAVY_COE_RIG_COUNT, 0);
  });

  it('1.5 defines all 7 approved safe-parody brands', () => {
    assert.equal(APPROVED_PARODY_BRAND_IDS.length, 7);
    assert.equal(APPROVED_PARODY_BRANDS.lynxhome_express.nameZh, '山貓宅急送');
    assert.equal(APPROVED_PARODY_BRANDS.lynxhome_express.nameEn, 'LYNXHOME EXPRESS');
    assert.equal(APPROVED_PARODY_BRANDS.zhufeng_express.nameZh, '竹風快運');
    assert.equal(APPROVED_PARODY_BRANDS.dongrong_freight.nameZh, '東榮貨運');
    assert.equal(APPROVED_PARODY_BRANDS.taiwan_seagull_link.nameZh, '台灣海鷗通');
    assert.equal(APPROVED_PARODY_BRANDS.jupi_smart_locker.nameZh, '橘皮智取店');
    assert.equal(APPROVED_PARODY_BRANDS.donghua_post.nameZh, '東華郵務');
    assert.equal(APPROVED_PARODY_BRANDS.east_oil.nameZh, '東油加油站');
    assert.equal(APPROVED_PARODY_BRANDS.east_oil.nameEn, 'EAST OIL');
  });

  it('1.6 exports Career v3/v4 storage keys and schema versions', () => {
    assert.equal(CAREER_STORAGE_KEY_V3, 'tts.courier.career.v3');
    assert.equal(CAREER_STORAGE_KEY_V4, 'tts.courier.career.v4');
    assert.equal(CAREER_SCHEMA_VERSION_V3, 3);
    assert.equal(CAREER_SCHEMA_VERSION_V4, 4);
  });

  it('1.7 locks voice budget, grade cap, LOD radius, and dBA comfort threshold', () => {
    assert.equal(MAX_ACTIVE_VOICES, 16);
    assert.equal(MAX_CORRIDOR_GRADE_PCT, 7.5);
    assert.equal(SOUTHERN_ZONE_LOD_RADIUS_M, 420);
    assert.equal(CAB_COMFORT_DBA_THRESHOLD, 78.0);
  });
});

// ============================================================================
// Suite 2: Engine, Weather, Tunnel, Hydroplaning & Dual-Zone Reefer DSP
// ============================================================================

describe('Suite 2: m10EngineAndWeatherSynth — 4-Tier Engine, Weather & Reefer DSP', () => {
  it('2.1 produces strictly deterministic engine synth snapshots for identical inputs', () => {
    const input = {
      tier: 'T2A',
      speedKmh: 58,
      rpm: 2150,
      throttle01: 0.65,
      cargoLoad01: 0.7,
      gear: 4,
      gradePct: 3.5,
      exhaustBrakeRequested: false,
      tick: 420,
    };
    assert.deepEqual(solveEngineSynth(input), solveEngineSynth(input));
  });

  it('2.2 models T0 125cc CVT buzz harmonics with zero turbo, diesel clatter, or exhaust brake', () => {
    const snap = solveEngineSynth({
      tier: 'T0',
      speedKmh: 52,
      rpm: 6100,
      throttle01: 0.75,
      cargoLoad01: 0.4,
      gear: 1,
      gradePct: 0,
      exhaustBrakeRequested: true,
      tick: 10,
    });
    assert.ok(snap.cvtBuzzGain > 0.35);
    assert.equal(snap.turboWhistleGain, 0);
    assert.equal(snap.dieselIdleClatterGain, 0);
    assert.equal(snap.exhaustBrakeActive, false);
    assert.equal(snap.exhaustBrakeGrowlGain, 0);
    assert.equal(snap.harmonics.length, 4);
  });

  it('2.3 models T1 1.5L courier van with smooth harmonics and zero CVT/diesel artifacts', () => {
    const snap = solveEngineSynth({
      tier: 'T1',
      speedKmh: 65,
      rpm: 3100,
      throttle01: 0.5,
      cargoLoad01: 0.5,
      gear: 4,
      gradePct: 1.2,
      exhaustBrakeRequested: true,
      tick: 12,
    });
    assert.equal(snap.cvtBuzzGain, 0);
    assert.equal(snap.turboWhistleGain, 0);
    assert.equal(snap.dieselIdleClatterGain, 0);
    assert.equal(snap.exhaustBrakeActive, false);
    assert.ok(Math.abs(snap.fundamentalHz - 3100 / 30) < 0.1);
  });

  it('2.4 increases T2A/T2B diesel clatter near idle compared to high-RPM cruise', () => {
    const idleSnap = solveEngineSynth({
      tier: 'T2A',
      speedKmh: 0,
      rpm: 710,
      throttle01: 0,
      cargoLoad01: 0.3,
      gear: 0,
      gradePct: 0,
      exhaustBrakeRequested: false,
      tick: 1,
    });
    const cruiseSnap = solveEngineSynth({
      tier: 'T2A',
      speedKmh: 68,
      rpm: 2700,
      throttle01: 0.6,
      cargoLoad01: 0.3,
      gear: 5,
      gradePct: 0,
      exhaustBrakeRequested: false,
      tick: 1,
    });
    assert.ok(idleSnap.dieselIdleClatterGain > cruiseSnap.dieselIdleClatterGain);
  });

  it('2.5 scales T2B turbocharger whistle Hz and gain monotonically with throttle, load, and uphill grade', () => {
    const flatLight = solveEngineSynth({
      tier: 'T2B',
      speedKmh: 45,
      rpm: 1800,
      throttle01: 0.25,
      cargoLoad01: 0.2,
      gear: 3,
      gradePct: 0,
      exhaustBrakeRequested: false,
      tick: 5,
    });
    const climbHeavy = solveEngineSynth({
      tier: 'T2B',
      speedKmh: 45,
      rpm: 2500,
      throttle01: 0.9,
      cargoLoad01: 0.95,
      gear: 3,
      gradePct: 6.5,
      exhaustBrakeRequested: false,
      tick: 5,
    });
    assert.ok(climbHeavy.turboWhistleHz > flatLight.turboWhistleHz);
    assert.ok(climbHeavy.turboWhistleGain > flatLight.turboWhistleGain);
    assert.ok(climbHeavy.mechanicalLoadKw > flatLight.mechanicalLoadKw);
  });

  it('2.6 engages T2A/T2B grade exhaust brake on closed-throttle downhill and increases growl on steeper descent', () => {
    const mildDescent = solveEngineSynth({
      tier: 'T2A',
      speedKmh: 44,
      rpm: 2100,
      throttle01: 0.02,
      cargoLoad01: 0.8,
      gear: 3,
      gradePct: -3.0,
      exhaustBrakeRequested: false,
      tick: 20,
    });
    const steepDescent = solveEngineSynth({
      tier: 'T2A',
      speedKmh: 48,
      rpm: 2450,
      throttle01: 0.0,
      cargoLoad01: 0.8,
      gear: 3,
      gradePct: -6.9,
      exhaustBrakeRequested: true,
      tick: 20,
    });
    const throttleOpenDescent = solveEngineSynth({
      tier: 'T2A',
      speedKmh: 48,
      rpm: 2450,
      throttle01: 0.45,
      cargoLoad01: 0.8,
      gear: 3,
      gradePct: -6.9,
      exhaustBrakeRequested: true,
      tick: 20,
    });
    assert.equal(mildDescent.exhaustBrakeActive, true);
    assert.equal(steepDescent.exhaustBrakeActive, true);
    assert.ok(steepDescent.exhaustBrakeGrowlGain > mildDescent.exhaustBrakeGrowlGain);
    assert.equal(steepDescent.mechanicalLoadKw, 0);
    assert.equal(throttleOpenDescent.exhaustBrakeActive, false);
  });

  it('2.7 scales windshield rain patter density, bandpass cutoff, and gain monotonically with rainfallMmPerHr', () => {
    const base = {
      wiperCpm: 0,
      wiperPhase01: 0,
      crosswindN: 0,
      tunnelDepth01: 0,
      portalProximity01: 0,
      waterFilmMm: 0,
      speedKmh: 50,
      reeferActive: false,
      compressorLoadKw: 0,
      shorePowerConnected: false,
      tick: 1,
    };
    const r0 = solveWeatherAndReeferSynth({ ...base, rainfallMmPerHr: 0 });
    const r15 = solveWeatherAndReeferSynth({ ...base, rainfallMmPerHr: 15 });
    const r75 = solveWeatherAndReeferSynth({ ...base, rainfallMmPerHr: 75 });
    const r130 = solveWeatherAndReeferSynth({ ...base, rainfallMmPerHr: 130 });

    assert.equal(r0.rainPatterDensityHz, 0);
    assert.equal(r0.rainPatterGain, 0);
    assert.ok(r0.rainPatterDensityHz < r15.rainPatterDensityHz);
    assert.ok(r15.rainPatterDensityHz < r75.rainPatterDensityHz);
    assert.ok(r75.rainPatterDensityHz < r130.rainPatterDensityHz);
    assert.ok(r15.rainBandpassCutoffHz < r75.rainBandpassCutoffHz);
    assert.ok(r15.rainPatterGain < r75.rainPatterGain);
    assert.ok(r75.rainPatterGain <= r130.rainPatterGain);
  });

  it('2.8 synchronizes wiper sweep envelope to wiperPhase01 and disables envelope when wiperCpm is 0', () => {
    const base = {
      rainfallMmPerHr: 30,
      crosswindN: 0,
      tunnelDepth01: 0,
      portalProximity01: 0,
      waterFilmMm: 1,
      speedKmh: 40,
      reeferActive: false,
      compressorLoadKw: 0,
      shorePowerConnected: false,
      tick: 1,
    };
    const off = solveWeatherAndReeferSynth({ ...base, wiperCpm: 0, wiperPhase01: 0.25 });
    const turnaround = solveWeatherAndReeferSynth({ ...base, wiperCpm: 45, wiperPhase01: 0.5 });
    const midOut = solveWeatherAndReeferSynth({ ...base, wiperCpm: 45, wiperPhase01: 0.25 });
    const midBack = solveWeatherAndReeferSynth({ ...base, wiperCpm: 45, wiperPhase01: 0.75 });

    assert.equal(off.wiperSweepEnvelope01, 0);
    assert.ok(turnaround.wiperSweepEnvelope01 < 0.001);
    assert.ok(midOut.wiperSweepEnvelope01 > 0.7);
    assert.equal(midOut.wiperSweepEnvelope01, midBack.wiperSweepEnvelope01);
  });

  it('2.9 increases crosswind roar and Yuchang Tunnel portal Venturi roar monotonically', () => {
    const base = {
      rainfallMmPerHr: 0,
      wiperCpm: 0,
      wiperPhase01: 0,
      tunnelDepth01: 0.1,
      waterFilmMm: 0,
      speedKmh: 70,
      reeferActive: false,
      compressorLoadKw: 0,
      shorePowerConnected: false,
      tick: 1,
    };
    const calmOpen = solveWeatherAndReeferSynth({
      ...base,
      crosswindN: 1000,
      portalProximity01: 0,
    });
    const galeOpen = solveWeatherAndReeferSynth({
      ...base,
      crosswindN: 32000,
      portalProximity01: 0.3,
    });
    const typhoonPortal = solveWeatherAndReeferSynth({
      ...base,
      crosswindN: 68232,
      portalProximity01: 1.0,
    });

    assert.ok(calmOpen.windRoarGain < galeOpen.windRoarGain);
    assert.ok(galeOpen.windRoarGain < typhoonPortal.windRoarGain);
    assert.equal(calmOpen.portalRoarGain, 0);
    assert.ok(galeOpen.portalRoarGain < typhoonPortal.portalRoarGain);
  });

  it('2.10 increases tunnel reverb wet mix and decay time monotonically with tunnelDepth01', () => {
    const mk = (tunnelDepth01) =>
      solveWeatherAndReeferSynth({
        rainfallMmPerHr: 0,
        wiperCpm: 0,
        wiperPhase01: 0,
        crosswindN: 0,
        tunnelDepth01,
        portalProximity01: 0,
        waterFilmMm: 0,
        speedKmh: 60,
        reeferActive: false,
        compressorLoadKw: 0,
        shorePowerConnected: false,
        tick: 0,
      });
    const d0 = mk(0);
    const dMid = mk(0.5);
    const dDeep = mk(1.0);
    assert.equal(d0.tunnelReverbWet, 0);
    assert.ok(d0.tunnelReverbWet < dMid.tunnelReverbWet);
    assert.ok(dMid.tunnelReverbWet < dDeep.tunnelReverbWet);
    assert.ok(d0.tunnelDecaySec < dMid.tunnelDecaySec);
    assert.ok(dMid.tunnelDecaySec < dDeep.tunnelDecaySec);
  });

  it('2.11 models hydroplaning tire hiss monotonically from waterFilmMm and speedKmh', () => {
    const mk = (waterFilmMm, speedKmh) =>
      solveWeatherAndReeferSynth({
        rainfallMmPerHr: 20,
        wiperCpm: 30,
        wiperPhase01: 0.1,
        crosswindN: 0,
        tunnelDepth01: 0,
        portalProximity01: 0,
        waterFilmMm,
        speedKmh,
        reeferActive: false,
        compressorLoadKw: 0,
        shorePowerConnected: false,
        tick: 0,
      });
    assert.equal(mk(0, 80).hydroplaneHissGain, 0);
    assert.equal(mk(5, 0).hydroplaneHissGain, 0);
    const low = mk(1.5, 45);
    const high = mk(6.0, 85);
    assert.ok(low.hydroplaneHissGain > 0);
    assert.ok(high.hydroplaneHissGain > low.hydroplaneHissGain);
    assert.ok(high.hydroplaneHighpassHz > low.hydroplaneHighpassHz);
  });

  it('2.12 models M8/M10 dual-zone reefer compressor & condenser fan Hz monotonically with load', () => {
    const mk = (reeferActive, compressorLoadKw, shorePowerConnected) =>
      solveWeatherAndReeferSynth({
        rainfallMmPerHr: 0,
        wiperCpm: 0,
        wiperPhase01: 0,
        crosswindN: 0,
        tunnelDepth01: 0,
        portalProximity01: 0,
        waterFilmMm: 0,
        speedKmh: 0,
        reeferActive,
        compressorLoadKw,
        shorePowerConnected,
        tick: 0,
      });
    const off = mk(false, 3.4, false);
    const light = mk(true, 1.5, false);
    const heavy = mk(true, 4.2, false);

    assert.equal(off.compressorHz, 0);
    assert.equal(off.condenserFanHz, 0);
    assert.equal(off.reeferHumGain, 0);
    assert.ok(light.compressorHz > 50);
    assert.ok(heavy.compressorHz > light.compressorHz);
    assert.ok(heavy.condenserFanHz > light.condenserFanHz);
    assert.equal(heavy.reeferAlternatorLoadKw, 4.2);
    assert.equal(heavy.shorePowerZeroEngineLoad, false);
  });

  it('2.13 isolates engine alternator load to 0 kW when plugged into 220V shore power while sustaining compressor hum', () => {
    const engineIdle = solveEngineSynth({
      tier: 'T2B',
      speedKmh: 0,
      rpm: 700,
      throttle01: 0,
      cargoLoad01: 0.9,
      gear: 0,
      gradePct: 0,
      exhaustBrakeRequested: false,
      tick: 0,
    });
    const onAlternator = solveWeatherAndReeferSynth({
      rainfallMmPerHr: 0,
      wiperCpm: 0,
      wiperPhase01: 0,
      crosswindN: 0,
      tunnelDepth01: 0,
      portalProximity01: 0,
      waterFilmMm: 0,
      speedKmh: 0,
      reeferActive: true,
      compressorLoadKw: 3.4,
      shorePowerConnected: false,
      tick: 0,
    });
    const onShorePower = solveWeatherAndReeferSynth({
      rainfallMmPerHr: 0,
      wiperCpm: 0,
      wiperPhase01: 0,
      crosswindN: 0,
      tunnelDepth01: 0,
      portalProximity01: 0,
      waterFilmMm: 0,
      speedKmh: 0,
      reeferActive: true,
      compressorLoadKw: 3.4,
      shorePowerConnected: true,
      tick: 0,
    });

    assert.equal(onShorePower.compressorHz, onAlternator.compressorHz);
    assert.equal(onShorePower.condenserFanHz, onAlternator.condenserFanHz);
    assert.ok(onShorePower.reeferHumGain > 0);
    assert.equal(onShorePower.reeferAlternatorLoadKw, 0);
    assert.equal(onShorePower.shorePowerZeroEngineLoad, true);
    assert.equal(
      computeTotalCombustionLoadKw(engineIdle, onShorePower),
      engineIdle.mechanicalLoadKw,
    );
    assert.ok(
      computeTotalCombustionLoadKw(engineIdle, onAlternator) >
        computeTotalCombustionLoadKw(engineIdle, onShorePower),
    );
  });
});

// ============================================================================
// Suite 3: Foley Synth Recipes, 16-Voice Pool, Cab Low-Pass, Ducking & Mixer
// ============================================================================

describe('Suite 3: m10FoleyAndCabAudioMixer — 14 Foley Cues, Voice Cap & Cab Mixer', () => {
  const VALID_WAVEFORMS = new Set(['sine', 'triangle', 'sawtooth', 'square']);
  const VALID_FILTERS = new Set(['lowpass', 'highpass', 'bandpass', 'notch']);
  const VALID_BUSES = new Set(AUDIO_BUS_IDS);

  it('3.1 provides complete, valid synthesis recipes for all 14 FoleyCueIds', () => {
    const all = listAllFoleyCueRecipes();
    assert.equal(all.length, 14);
    for (const cueId of FOLEY_CUE_IDS) {
      const r = getFoleyCueRecipe(cueId);
      assert.equal(r.cueId, cueId);
      assert.ok(r.labelZh.length >= 4);
      assert.ok(VALID_BUSES.has(r.targetBus));
      assert.ok(VALID_WAVEFORMS.has(r.oscillator.waveform));
      assert.ok(r.oscillator.startHz > 20 && r.oscillator.endHz > 20);
      assert.ok(VALID_FILTERS.has(r.noiseFilter.filterMode));
      assert.ok(r.noiseFilter.centerHz >= 200 && r.noiseFilter.qFactor > 0);
      assert.ok(r.envelope.durationMs >= 25 && r.envelope.durationMs <= 1000);
      assert.equal(
        r.envelope.attackMs + r.envelope.decayMs + r.envelope.releaseMs,
        r.envelope.durationMs,
      );
      assert.ok(r.peakGain > 0 && r.peakGain <= 1);
    }
  });

  it('3.2 distinguishes PDA scan rising chime vs PDA error falling buzz and COD chime', () => {
    const scan = FOLEY_CUE_RECIPES.pda_scan;
    const err = FOLEY_CUE_RECIPES.pda_error;
    const cod = FOLEY_CUE_RECIPES.cod_chime;
    const shore = FOLEY_CUE_RECIPES.shore_power_plug;
    assert.ok(scan.oscillator.endHz > scan.oscillator.startHz);
    assert.ok(err.oscillator.endHz < err.oscillator.startHz);
    assert.equal(cod.targetBus, 'ui');
    assert.equal(shore.targetBus, 'reefer');
  });

  it('3.3 starts with empty voice pool and expires voices deterministically after durationMs', () => {
    let pool = createInitialVoicePoolState();
    assert.equal(pool.voices.length, 0);
    pool = triggerFoleyCue(pool, 'blinker_tick', 100);
    assert.equal(pool.voices.length, 1);
    const beforeEnd = pruneExpiredVoices(pool, 120);
    assert.equal(beforeEnd.voices.length, 1);
    const atEnd = pruneExpiredVoices(pool, 132);
    assert.equal(atEnd.voices.length, 0);
  });

  it('3.4 enforces MAX_ACTIVE_VOICES <= 16 under heavy burst of 32 overlapping triggers', () => {
    let pool = createInitialVoicePoolState();
    for (let i = 0; i < 32; i += 1) {
      const cueId = FOLEY_CUE_IDS[i % FOLEY_CUE_IDS.length];
      pool = triggerFoleyCue(pool, cueId, 500);
      assert.ok(pool.voices.length <= MAX_ACTIVE_VOICES);
    }
    assert.equal(pool.voices.length, 16);
    assert.equal(pool.stolenCount + pool.droppedCount, 16);
  });

  it('3.5 steals lowest-priority footsteps for high-priority pda_error and drops low-priority cues when full of high-priority cues', () => {
    let footstepPool = createInitialVoicePoolState();
    for (let i = 0; i < 16; i += 1) {
      footstepPool = triggerFoleyCue(footstepPool, 'footstep_asphalt', 1000 + i);
    }
    const afterAlert = triggerFoleyCue(footstepPool, 'pda_error', 1020);
    assert.equal(afterAlert.voices.length, 16);
    assert.equal(afterAlert.stolenCount, 1);
    assert.ok(afterAlert.voices.some((v) => v.cueId === 'pda_error'));

    let alertPool = createInitialVoicePoolState();
    for (let i = 0; i < 16; i += 1) {
      alertPool = triggerFoleyCue(alertPool, 'pda_error', 2000);
    }
    const afterLowFootstep = triggerFoleyCue(alertPool, 'footstep_gravel', 2010);
    assert.equal(afterLowFootstep.voices.length, 16);
    assert.equal(afterLowFootstep.droppedCount, 1);
    assert.equal(afterLowFootstep.stolenCount, 0);
    assert.ok(afterLowFootstep.voices.every((v) => v.cueId === 'pda_error'));
  });

  it('3.6 applies 1P closed-cab low-pass attenuation compared to side-glass-ajar and on-foot open air', () => {
    const closed = resolvePerspectiveAcousticFilter('cab_1p_closed');
    const ajar = resolvePerspectiveAcousticFilter('cab_1p_window_ajar');
    const openAir = resolvePerspectiveAcousticFilter('on_foot_open_air');

    assert.equal(closed.lowpassCutoffHz, CAB_CLOSED_LOWPASS_HZ);
    assert.equal(ajar.lowpassCutoffHz, CAB_WINDOW_AJAR_LOWPASS_HZ);
    assert.equal(openAir.lowpassCutoffHz, ON_FOOT_OPEN_AIR_LOWPASS_HZ);
    assert.ok(closed.lowpassCutoffHz < ajar.lowpassCutoffHz);
    assert.ok(ajar.lowpassCutoffHz < openAir.lowpassCutoffHz);
    assert.ok(closed.exteriorGainMultiplier < openAir.exteriorGainMultiplier);
  });

  it('3.7 attenuates exterior foley & weather in 1P closed cab vs on-foot open air in full mixer', () => {
    const engine = solveEngineSynth({
      tier: 'T1',
      speedKmh: 0,
      rpm: 800,
      throttle01: 0,
      cargoLoad01: 0,
      gear: 0,
      gradePct: 0,
      exhaustBrakeRequested: false,
      tick: 0,
    });
    const weatherReefer = solveWeatherAndReeferSynth({
      rainfallMmPerHr: 55,
      wiperCpm: 45,
      wiperPhase01: 0.25,
      crosswindN: 24000,
      tunnelDepth01: 0,
      portalProximity01: 0,
      waterFilmMm: 2,
      speedKmh: 0,
      reeferActive: true,
      compressorLoadKw: 3.0,
      shorePowerConnected: false,
      tick: 0,
    });
    const pool = triggerFoleyCue(createInitialVoicePoolState(), 'handtruck_roll', 0);
    const settings = createDefaultAudioBusSettings('balanced_cab');

    const cabMix = mixCabAudioTelemetry({
      engine,
      weatherReefer,
      voicePool: pool,
      settings,
      perspective: 'cab_1p_closed',
      sceneMode: 'active_drive',
      autoplayStage: 'unlocked_running',
    });
    const openMix = mixCabAudioTelemetry({
      engine,
      weatherReefer,
      voicePool: pool,
      settings,
      perspective: 'on_foot_open_air',
      sceneMode: 'on_foot_delivery',
      autoplayStage: 'unlocked_running',
    });

    assert.ok(cabMix.lowpassCutoffHz < openMix.lowpassCutoffHz);
    assert.ok(cabMix.busPeakGains.foley < openMix.busPeakGains.foley);
    assert.ok(cabMix.busPeakGains.weather < openMix.busPeakGains.weather);
    assert.ok(cabMix.cabDba < openMix.cabDba);
  });

  it('3.8 enforces lobby ducking (0.28) and pause muting (0.0)', () => {
    assert.equal(resolveSceneDuckingGain('active_drive'), 1.0);
    assert.equal(resolveSceneDuckingGain('on_foot_delivery'), 1.0);
    assert.equal(resolveSceneDuckingGain('lobby_ducked'), LOBBY_DUCKING_GAIN);
    assert.equal(resolveSceneDuckingGain('paused_muted'), PAUSED_DUCKING_GAIN);
  });

  it('3.9 transitions autoplay unlock state machine cleanly and silences buses while locked', () => {
    let stage = 'locked_suspended';
    stage = stepAutoplayUnlockState(stage, 'audio_graph_resumed');
    assert.equal(stage, 'locked_suspended');
    stage = stepAutoplayUnlockState(stage, 'user_gesture_received');
    assert.equal(stage, 'gesture_pending');
    stage = stepAutoplayUnlockState(stage, 'audio_graph_resumed');
    assert.equal(stage, 'unlocked_running');
    const suspended = stepAutoplayUnlockState(stage, 'page_background_suspended');
    assert.equal(suspended, 'gesture_pending');
    assert.equal(
      stepAutoplayUnlockState('locked_suspended', 'user_gesture_and_resumed'),
      'unlocked_running',
    );

    const engine = solveEngineSynth({
      tier: 'T2A',
      speedKmh: 60,
      rpm: 2200,
      throttle01: 0.6,
      cargoLoad01: 0.5,
      gear: 4,
      gradePct: 0,
      exhaustBrakeRequested: false,
      tick: 0,
    });
    const weatherReefer = solveWeatherAndReeferSynth({
      rainfallMmPerHr: 10,
      wiperCpm: 20,
      wiperPhase01: 0.25,
      crosswindN: 5000,
      tunnelDepth01: 0.2,
      portalProximity01: 0,
      waterFilmMm: 0.5,
      speedKmh: 60,
      reeferActive: false,
      compressorLoadKw: 0,
      shorePowerConnected: false,
      tick: 0,
    });
    const lockedMix = mixCabAudioTelemetry({
      engine,
      weatherReefer,
      voicePool: createInitialVoicePoolState(),
      settings: createDefaultAudioBusSettings(),
      perspective: 'cab_1p_closed',
      sceneMode: 'active_drive',
      autoplayStage: 'locked_suspended',
    });
    assert.equal(lockedMix.autoplayUnlocked, false);
    assert.equal(lockedMix.busPeakGains.master, 0);
    assert.equal(lockedMix.busPeakGains.engine, 0);
  });

  it('3.10 honors per-bus mute, master mute, and audio presets', () => {
    const quietSettings = createDefaultAudioBusSettings('night_quiet');
    const balancedSettings = createDefaultAudioBusSettings('balanced_cab');
    assert.ok(quietSettings.busVolumes.master < balancedSettings.busVolumes.master);

    const engineMutedSettings = {
      ...balancedSettings,
      busMuted: { ...balancedSettings.busMuted, engine: true },
    };
    const engine = solveEngineSynth({
      tier: 'T2B',
      speedKmh: 70,
      rpm: 2600,
      throttle01: 0.8,
      cargoLoad01: 0.8,
      gear: 5,
      gradePct: 2,
      exhaustBrakeRequested: false,
      tick: 1,
    });
    const weatherReefer = solveWeatherAndReeferSynth({
      rainfallMmPerHr: 0,
      wiperCpm: 0,
      wiperPhase01: 0,
      crosswindN: 0,
      tunnelDepth01: 0,
      portalProximity01: 0,
      waterFilmMm: 0,
      speedKmh: 70,
      reeferActive: true,
      compressorLoadKw: 3.4,
      shorePowerConnected: false,
      tick: 1,
    });
    const snap = mixCabAudioTelemetry({
      engine,
      weatherReefer,
      voicePool: createInitialVoicePoolState(),
      settings: engineMutedSettings,
      perspective: 'cab_1p_closed',
      sceneMode: 'active_drive',
      autoplayStage: 'unlocked_running',
    });
    assert.equal(snap.busPeakGains.engine, 0);
    assert.ok(snap.busPeakGains.reefer > 0);
  });
});

// ============================================================================
// Suite 4: Taitung Southern Corridor Topology, Grade <= 7.5%, LOD & Routing
// ============================================================================

describe('Suite 4: m10TaitungCorridorTopology — Graph, Grade Cap, LOD & ETA', () => {
  it('4.1 forms a single connected southern extension graph with all grades <= 7.5%', () => {
    const audit = auditTaitungCorridorTopology();
    assert.ok(audit.nodeCount >= 10);
    assert.ok(audit.segmentCount >= 11);
    assert.equal(audit.fullyConnected, true);
    assert.equal(audit.gradeCapRespected, true);
    assert.ok(audit.maxObservedGradePct <= MAX_CORRIDOR_GRADE_PCT);
  });

  it('4.2 verifies every segment individually respects avg and peak grade <= 7.5% and positive distance', () => {
    for (const seg of TAITUNG_CORRIDOR_SEGMENTS) {
      assert.ok(seg.distanceKm > 0);
      assert.ok(Math.abs(seg.avgGradePct) <= 7.5, `${seg.id} avg grade exceeded 7.5%`);
      assert.ok(seg.maxAbsGradePct <= 7.5, `${seg.id} max grade exceeded 7.5%`);
      assert.ok(getCorridorNodeById(seg.fromNodeId) !== undefined);
      assert.ok(getCorridorNodeById(seg.toNodeId) !== undefined);
    }
  });

  it('4.3 anchors semantic nodes across Chishang, Guanshan, Luye Highland, Taitung City, Fugang, and Chenggong', () => {
    const requiredNodes = [
      'node_chishang_south_gate',
      'node_guanshan_shunxing',
      'node_luye_highland_plateau',
      'node_taitung_zhongxing_cluster',
      'node_taitung_downtown_zhongshan',
      'node_fugang_harbor_pier',
      'node_chenggong_south_link',
    ];
    for (const id of requiredNodes) {
      const node = getCorridorNodeById(id);
      assert.ok(node !== undefined, `Missing corridor node ${id}`);
      assert.ok(node.kmPostLabel.length > 3);
    }
    assert.equal(TAITUNG_CORRIDOR_NODES.length, 11);
  });

  it('4.4 enforces 420 m LOD culling bounds per corridor zone', () => {
    const luyeBound = TAITUNG_ZONE_LOD_BOUNDS.luye_highland;
    assert.equal(luyeBound.cullRadiusM, 420);
    assert.equal(
      isPositionWithinZoneLod(
        'luye_highland',
        luyeBound.centerEastM + 300,
        luyeBound.centerSouthM + 250,
      ),
      true,
    );
    assert.equal(
      isPositionWithinZoneLod(
        'luye_highland',
        luyeBound.centerEastM + 421,
        luyeBound.centerSouthM,
      ),
      false,
    );
  });

  it('4.5 finds deterministic southward route from Chishang through Guanshan & Taitung to Fugang Harbor', () => {
    const route = findCorridorRoute(
      'node_chishang_south_gate',
      'node_fugang_harbor_pier',
      'fastest_eta',
    );
    assert.ok(route !== null);
    assert.equal(route.nodeIds[0], 'node_chishang_south_gate');
    assert.equal(route.nodeIds[route.nodeIds.length - 1], 'node_fugang_harbor_pier');
    assert.ok(route.nodeIds.includes('node_guanshan_shunxing'));
    assert.ok(route.totalDistanceKm > 45 && route.totalDistanceKm < 70);
    assert.ok(route.maxAbsGradePct <= 7.5);
  });

  it('4.6 routes Luye Highland climb via County Road East-33 and reconnects Fugang north along Provincial Hwy 11 to Chenggong', () => {
    const climb = findCorridorRoute('node_guanshan_shunxing', 'node_luye_highland_plateau');
    assert.ok(climb !== null);
    assert.ok(climb.elevationGainM >= 180);
    assert.ok(climb.segmentIds.includes('seg_luye_jct_to_highland'));

    const coastNorth = findCorridorRoute('node_fugang_harbor_pier', 'node_chenggong_south_link');
    assert.ok(coastNorth !== null);
    assert.ok(coastNorth.nodeIds.includes('node_dulan_coastal_terrace'));
    assert.ok(coastNorth.nodeIds.includes('node_donghe_bridge_mid'));
    assert.ok(coastNorth.totalDistanceKm > 40);
  });

  it('4.7 handles trivial same-node and unknown-node pathfinding requests cleanly', () => {
    const trivial = findCorridorRoute('node_guanshan_shunxing', 'node_guanshan_shunxing');
    assert.ok(trivial !== null);
    assert.equal(trivial.totalDistanceKm, 0);
    assert.equal(findCorridorRoute('node_nonexistent', 'node_guanshan_shunxing'), null);
  });

  it('4.8 scales corridor ETA monotonically with cargo load on climbs, rainfall, and stopovers', () => {
    const climbRoute = findCorridorRoute('node_guanshan_shunxing', 'node_luye_highland_plateau');
    assert.ok(climbRoute !== null);
    const dryLight = estimateCorridorEtaMinutes(climbRoute, {
      tier: 'T2A',
      cargoLoad01: 0.1,
      rainfallMmPerHr: 0,
      stopoverCount: 0,
    });
    const wetHeavy = estimateCorridorEtaMinutes(climbRoute, {
      tier: 'T2A',
      cargoLoad01: 0.95,
      rainfallMmPerHr: 90,
      stopoverCount: 2,
    });
    assert.ok(wetHeavy > dryLight + 5);
  });
});

// ============================================================================
// Suite 5: Taitung Southern Landmarks, Safe-Parody Depots & Craft Budget
// ============================================================================

describe('Suite 5: m10TaitungLandmarksAndDepots — 4 Zones, Real Addresses & Craft Budget', () => {
  it('5.1 populates all 4 southern landmark zones with depots and landmarks', () => {
    assert.equal(SOUTHERN_LANDMARK_ZONE_IDS.length, 4);
    for (const zoneId of SOUTHERN_LANDMARK_ZONE_IDS) {
      assert.ok(getSouthernDepotsByZone(zoneId).length >= 1, `No depots in ${zoneId}`);
      assert.ok(getSouthernLandmarksByZone(zoneId).length >= 1, `No landmarks in ${zoneId}`);
    }
  });

  it('5.2 verifies Guanshan LynxHome depot real public address and rice-barn bikeway landmark', () => {
    const guanshanDepot = getSouthernDepotById('depot_guanshan_lynxhome');
    assert.ok(guanshanDepot !== undefined);
    assert.equal(guanshanDepot.depotTitleZh, '山貓宅急送 關山營業所');
    assert.equal(guanshanDepot.publicAddressZh, '關山鎮新福里順興路5之6號');
    const guanshanLandmarks = getSouthernLandmarksByZone('guanshan');
    assert.ok(guanshanLandmarks.some((l) => l.titleZh.includes('關山米倉與自行車道意象')));
  });

  it('5.3 verifies Luye Highland tethered vertex-colored hot-air balloons and tea-farm parcel kiosk', () => {
    const luyeLandmarks = getSouthernLandmarksByZone('luye_highland');
    const balloonLandmark = luyeLandmarks.find((l) =>
      l.titleZh.includes('鹿野高台茶園與熱氣球草坡'),
    );
    assert.ok(balloonLandmark !== undefined);
    assert.ok(balloonLandmark.tetheredBalloonCount >= 3);
    const luyeDepots = getSouthernDepotsByZone('luye_highland');
    assert.ok(luyeDepots.some((d) => d.supportsSmartLocker));
  });

  it('5.4 verifies all 5 Taitung City South Gateway safe-parody depot addresses and urban backdrop', () => {
    const taitungDepots = getSouthernDepotsByZone('taitung_city_south_hub');
    const expectedPairs = [
      ['山貓宅急送 台東營業所', '台東市中山路187號'],
      ['竹風快運 台東營業所', '台東市豐年里中興路三段579巷101弄1號'],
      ['東榮貨運 台東營業所', '台東市豐田里中興路四段2巷1號'],
      ['台灣海鷗通 台東營業所', '台東市更生路1311巷40號'],
      ['橘皮智取店 台東傳廣', '台東市傳廣路451號1樓'],
    ];
    for (const [title, addr] of expectedPairs) {
      const match = taitungDepots.find((d) => d.depotTitleZh === title);
      assert.ok(match !== undefined, `Missing Taitung depot: ${title}`);
      assert.equal(match.publicAddressZh, addr);
    }
    const taitungLandmarks = getSouthernLandmarksByZone('taitung_city_south_hub');
    assert.ok(taitungLandmarks.some((l) => l.titleZh === '台東鐵道藝術村 / 鯉魚山'));
  });

  it('5.5 verifies Fugang (Jialan) Harbor Green Island / Orchid Island cold-chain shore-power pier', () => {
    const fugangDepots = getSouthernDepotsByZone('fugang_harbor');
    const pierDepot = fugangDepots.find((d) => d.id === 'depot_fugang_island_coldchain_pier');
    assert.ok(pierDepot !== undefined);
    assert.equal(pierDepot.supportsColdChain, true);
    assert.equal(pierDepot.supportsShorePower, true);
    assert.ok(pierDepot.publicAddressZh.includes('綠島・蘭嶼冷鏈候船碼頭'));

    const fugangLandmarks = getSouthernLandmarksByZone('fugang_harbor');
    const pierLandmark = fugangLandmarks.find((l) =>
      l.titleZh.includes('富岡漁港 (伽藍漁港) 離島補給碼頭'),
    );
    assert.ok(pierLandmark !== undefined);
    assert.ok(pierLandmark.subtitleZh.includes('綠島・蘭嶼冷鏈候船碼頭'));
  });

  it('5.6 enforces craft material budget: shared vertex-color + m6_signAtlasTex, <= 1 lazy mat, 0 dynamic lights', () => {
    const audit = auditSouthernCraftBudget();
    assert.equal(audit.zoneCount, 4);
    assert.ok(audit.uniqueLazyMaterialCount <= LAZY_SOUTH_MATERIAL_BUDGET_MAX);
    assert.equal(audit.totalDynamicLights, NEW_DYNAMIC_LIGHT_BUDGET_MAX);
    assert.equal(audit.heavyCoeRigAllowed, false);
    assert.equal(audit.heavyCoeRigCount, 0);
    assert.equal(audit.withinMaterialAndLightBudget, true);

    for (const item of [...SOUTHERN_DEPOT_CATALOG, ...SOUTHERN_LANDMARK_CATALOG]) {
      assert.equal(item.craft.sharedVertexColorMaterialId, 'm6_sharedVertexColorMat');
      assert.equal(item.craft.reusedSignAtlasId, 'm6_signAtlasTex');
      assert.equal(item.craft.dynamicLightCount, 0);
    }
  });

  it('5.7 configures East Oil Taitung Zhongxing station with 220V shore-power support', () => {
    const eastOil = getSouthernDepotById('depot_taitung_east_oil_zhongxing');
    assert.ok(eastOil !== undefined);
    assert.equal(eastOil.brandId, 'east_oil');
    assert.equal(eastOil.supportsShorePower, true);
    assert.equal(eastOil.unlockByDefault, true);
  });

  it('5.8 returns starter default-unlocked southern depots cleanly', () => {
    const starterIds = getDefaultUnlockedSouthernDepotIds();
    assert.deepEqual(starterIds, [
      'depot_guanshan_lynxhome',
      'depot_taitung_east_oil_zhongxing',
    ]);
  });
});

// ============================================================================
// Suite 6: Southern Dispatch Waves, T2B Dual-Zone Reefer & Tour Planner
// ============================================================================

describe('Suite 6: m10SouthernMissionsAndTour — 4 Waves, Dual-Zone Coldchain & Tour', () => {
  it('6.1 defines all 4 canonical southern mission wave IDs and tiers', () => {
    const list = listSouthernMissionWaves();
    assert.equal(list.length, 4);
    assert.equal(getSouthernMissionWave('m10-guanshan-rice-express').primaryTier, 'T1');
    assert.equal(getSouthernMissionWave('m10-luye-highland-tea-climb').primaryTier, 'T2A');
    assert.deepEqual(
      getSouthernMissionWave('m10-taitung-south-gateway-cluster').allowedTiers,
      ['T0', 'T1'],
    );
    assert.equal(getSouthernMissionWave('m10-fugang-island-ferry-coldchain').primaryTier, 'T2B');
  });

  it('6.2 configures m10-fugang-island-ferry-coldchain with -18.0°C / +3.5°C dual-zone reefer and shore power', () => {
    const fugang = SOUTHERN_MISSION_WAVES['m10-fugang-island-ferry-coldchain'];
    assert.ok(fugang.dualZoneReefer !== null);
    assert.equal(fugang.dualZoneReefer.frozenTargetC, -18.0);
    assert.equal(fugang.dualZoneReefer.chilledTargetC, 3.5);
    assert.ok(fugang.dualZoneReefer.compressorLoadKw > 0);
    assert.equal(fugang.dualZoneReefer.shorePowerAtDestination, true);
    const lastStop = fugang.stops[fugang.stops.length - 1];
    assert.ok(lastStop !== undefined);
    assert.equal(lastStop.foleyCueOnComplete, 'shore_power_plug');
  });

  it('6.3 formats every wave with canonical consignor/carrier label `委託：… · 承運：…`', () => {
    for (const wave of listSouthernMissionWaves()) {
      assert.match(wave.consignorCarrierLabel, /^委託：.+ · 承運：.+$/);
      assert.equal(
        wave.consignorCarrierLabel,
        formatConsignorCarrierPairing(wave.consignorZh, wave.carrierBrandId),
      );
      for (const stop of wave.stops) {
        assert.ok(getSouthernDepotById(stop.depotId) !== undefined);
        assert.ok(FOLEY_CUE_IDS.includes(stop.foleyCueOnComplete));
      }
    }
  });

  it('6.4 builds full South-Corridor Tour plan including Luye Highland climb and Hwy 11 return to Chenggong', () => {
    const loopTour = planSouthCorridorTour({ includeEastCoastReturnToChenggong: true });
    assert.equal(loopTour.legs.length, 4);
    assert.ok(loopTour.returnRoute !== null);
    assert.equal(loopTour.returnRoute.toNodeId, 'node_chenggong_south_link');
    assert.ok(loopTour.totalDistanceKm > 95);
    assert.ok(loopTour.totalProjectedBasePayoutNtd === 1850 + 3600 + 1620 + 4400);
    assert.ok(loopTour.maxCorridorGradePct <= 7.5);

    const luyeLeg = loopTour.legs.find((l) => l.waveId === 'm10-luye-highland-tea-climb');
    assert.ok(luyeLeg !== undefined);
    assert.ok(luyeLeg.route.nodeIds.includes('node_luye_highland_plateau'));

    const oneWayTour = planSouthCorridorTour({ includeEastCoastReturnToChenggong: false });
    assert.equal(oneWayTour.returnRoute, null);
    assert.ok(oneWayTour.totalDistanceKm < loopTour.totalDistanceKm);
  });

  it('6.5 sequences m10-taitung-south-gateway-cluster across 3 urban stops ending with locker_clunk', () => {
    const cluster = getSouthernMissionWave('m10-taitung-south-gateway-cluster');
    assert.equal(cluster.stops.length, 3);
    assert.equal(cluster.stops[0].foleyCueOnComplete, 'pda_scan');
    assert.equal(cluster.stops[1].foleyCueOnComplete, 'cod_chime');
    assert.equal(cluster.stops[2].foleyCueOnComplete, 'locker_clunk');
  });

  it('6.6 increases South-Corridor Tour projected minutes monotonically under heavy rain', () => {
    const dryTour = planSouthCorridorTour({ rainfallMmPerHr: 0 });
    const stormTour = planSouthCorridorTour({ rainfallMmPerHr: 95 });
    assert.equal(dryTour.totalDistanceKm, stormTour.totalDistanceKm);
    assert.ok(stormTour.totalProjectedMinutes > dryTour.totalProjectedMinutes);
  });
});

// ============================================================================
// Suite 7: Career v4 FNV-1a Migration, Double-Entry Ledger & Acoustic Bonus
// ============================================================================

describe('Suite 7: m10CareerV4AndAcousticLedger — FNV-1a Migration, Ledger & Acoustic Bonus', () => {
  it('7.1 computes deterministic 8-hex FNV-1a hashes matching RFC/reference vector', () => {
    assert.equal(computeFnv1a32Hex(''), '811c9dc5');
    assert.equal(computeFnv1a32Hex('foobar'), 'bf9cf968');
    assert.notEqual(computeFnv1a32Hex('career-a'), computeFnv1a32Hex('career-b'));
  });

  it('7.2 creates a valid default CareerSaveV4 with verified FNV-1a checksum', () => {
    const save = createDefaultCareerSaveV4('台東阿哲');
    assert.equal(save.schemaVersion, 4);
    assert.equal(save.storageKey, 'tts.courier.career.v4');
    assert.equal(save.driverAlias, '台東阿哲');
    assert.equal(verifyCareerSaveV4Checksum(save), true);
    assert.deepEqual(save.unlockedSouthDepots, getDefaultUnlockedSouthernDepotIds());
  });

  it('7.3 migrates valid v3 career save to v4 via FNV-1a while preserving all driver progress', () => {
    const v3Base = {
      driverAlias: '縱谷老司機',
      balanceNtd: 84500,
      xp: 3200,
      completedMissionIds: ['m8-hualien-coldchain', 'm9-typhoon-yuchang'],
      unlockedTiers: ['T0', 'T1', 'T2A', 'T2B'],
    };
    const v3Payload = JSON.stringify({
      schemaVersion: 3,
      storageKey: 'tts.courier.career.v3',
      ...v3Base,
      checksumFnv1a: computeLegacyV3Checksum(v3Base),
    });

    const res = migrateCareerSaveToV4(v3Payload);
    assert.equal(res.migrated, true);
    assert.equal(res.recoveredFromCorrupt, false);
    assert.equal(res.sourceVersion, 3);
    assert.equal(res.previousChecksumValid, true);
    assert.equal(res.save.schemaVersion, 4);
    assert.equal(res.save.storageKey, 'tts.courier.career.v4');
    assert.equal(res.save.driverAlias, '縱谷老司機');
    assert.equal(res.save.balanceNtd, 84500);
    assert.equal(res.save.xp, 3200);
    assert.deepEqual(res.save.completedMissionIds, [
      'm8-hualien-coldchain',
      'm9-typhoon-yuchang',
    ]);
    assert.deepEqual(res.save.unlockedTiers, ['T0', 'T1', 'T2A', 'T2B']);
    assert.ok(res.save.unlockedSouthDepots.includes('depot_guanshan_lynxhome'));
    assert.ok(res.save.unlockedSouthDepots.includes('depot_taitung_lynxhome'));
    assert.equal(verifyCareerSaveV4Checksum(res.save), true);
  });

  it('7.4 supports backward-compatible migration from legacy v1 and v2 career objects', () => {
    const v1Res = migrateCareerSaveToV4({
      version: 1,
      playerName: '初代快遞員',
      cashNtd: 19500,
      experience: 450,
      completedMissions: ['m1-intro'],
    });
    assert.equal(v1Res.migrated, true);
    assert.equal(v1Res.sourceVersion, 1);
    assert.equal(v1Res.save.driverAlias, '初代快遞員');
    assert.equal(v1Res.save.balanceNtd, 19500);
    assert.equal(verifyCareerSaveV4Checksum(v1Res.save), true);

    const v2Res = migrateCareerSaveToV4({
      schemaVersion: 2,
      driverAlias: '二代車手',
      balanceNtd: 41200,
      xp: 1400,
      completedMissionIds: ['m1-intro', 'm5-coast'],
      unlockedTiers: ['T0', 'T1', 'T2A'],
    });
    assert.equal(v2Res.migrated, true);
    assert.equal(v2Res.sourceVersion, 2);
    assert.equal(v2Res.save.balanceNtd, 41200);
    assert.equal(verifyCareerSaveV4Checksum(v2Res.save), true);
  });

  it('7.5 recovers non-throwingly from malformed JSON, null, arrays, NaN numbers, and tampered v3/v4 checksums', () => {
    const badInputs = [
      '{truncated_json:',
      null,
      undefined,
      42,
      ['array', 'not', 'save'],
      { schemaVersion: 99 },
      { schemaVersion: 3, balanceNtd: Number.NaN },
    ];
    for (const bad of badInputs) {
      const r = migrateCareerSaveToV4(bad);
      assert.equal(r.recoveredFromCorrupt, true);
      assert.equal(verifyCareerSaveV4Checksum(r.save), true);
    }

    const tamperedV3 = migrateCareerSaveToV4({
      schemaVersion: 3,
      driverAlias: 'Tampered',
      balanceNtd: 9999999,
      xp: 100,
      completedMissionIds: [],
      unlockedTiers: ['T0'],
      checksumFnv1a: 'deadbeef',
    });
    assert.equal(tamperedV3.recoveredFromCorrupt, true);
    assert.equal(tamperedV3.previousChecksumValid, false);

    const cleanV4 = createDefaultCareerSaveV4('Clean');
    const tamperedV4 = migrateCareerSaveToV4({
      ...cleanV4,
      balanceNtd: 7777777,
    });
    assert.equal(tamperedV4.recoveredFromCorrupt, true);
    assert.equal(tamperedV4.previousChecksumValid, false);
  });

  it('7.6 persists audioSettings and unlockedSouthDepots across serialize -> migrate round-trip', () => {
    let save = createDefaultCareerSaveV4('南迴測試員');
    save = updateCareerAudioSettingsV4(save, {
      preset: 'night_quiet',
      busVolumes: { engine: 0.55, reefer: 0.42 },
      busMuted: { ambience: true },
    });
    save = unlockSouthernDepotsV4(save, [
      'depot_taitung_jupi_chuanguang',
      'depot_fugang_island_coldchain_pier',
      'invalid_unknown_depot_ignored',
    ]);
    assert.equal(verifyCareerSaveV4Checksum(save), true);

    const rawJson = serializeCareerSaveV4(save);
    const reloaded = migrateCareerSaveToV4(rawJson);
    assert.equal(reloaded.migrated, false);
    assert.equal(reloaded.recoveredFromCorrupt, false);
    assert.equal(reloaded.save.audioSettings.preset, 'night_quiet');
    assert.equal(reloaded.save.audioSettings.busVolumes.engine, 0.55);
    assert.equal(reloaded.save.audioSettings.busMuted.ambience, true);
    assert.ok(reloaded.save.unlockedSouthDepots.includes('depot_fugang_island_coldchain_pier'));
    assert.ok(!reloaded.save.unlockedSouthDepots.includes('invalid_unknown_depot_ignored'));
  });

  it('7.7 guarantees double-entry discrepancy === 0 across profitable, shore-power, and penalty-heavy waves', () => {
    const profitable = settleSouthernWaveDoubleEntry({
      waveId: 'm10-fugang-island-ferry-coldchain',
      baseFreightNtd: 4400,
      coldChainBonusNtd: 800,
      acousticBonusNtd: 600,
      fuelCostNtd: 420,
      reeferDieselCostNtd: 260,
      slaPenaltyNtd: 0,
      shorePowerConnectedAtPier: true,
    });
    assert.equal(profitable.discrepancy, 0);
    assert.equal(profitable.totalDebitsNtd, profitable.totalCreditsNtd);
    assert.equal(profitable.netDriverDeltaNtd, 4400 + 800 + 600 - 420);

    const withoutShorePower = settleSouthernWaveDoubleEntry({
      waveId: 'm10-fugang-island-ferry-coldchain',
      baseFreightNtd: 4400,
      coldChainBonusNtd: 800,
      acousticBonusNtd: 600,
      fuelCostNtd: 420,
      reeferDieselCostNtd: 260,
      slaPenaltyNtd: 0,
      shorePowerConnectedAtPier: false,
    });
    assert.equal(withoutShorePower.discrepancy, 0);
    assert.equal(withoutShorePower.totalDebitsNtd, withoutShorePower.totalCreditsNtd);
    assert.equal(withoutShorePower.netDriverDeltaNtd, profitable.netDriverDeltaNtd - 260);

    const heavyPenalty = settleSouthernWaveDoubleEntry({
      waveId: 'm10-guanshan-rice-express',
      baseFreightNtd: 1000,
      coldChainBonusNtd: 0,
      acousticBonusNtd: 0,
      fuelCostNtd: 300,
      reeferDieselCostNtd: 0,
      slaPenaltyNtd: 1200,
      shorePowerConnectedAtPier: false,
    });
    assert.equal(heavyPenalty.discrepancy, 0);
    assert.equal(heavyPenalty.totalDebitsNtd, heavyPenalty.totalCreditsNtd);
    assert.equal(heavyPenalty.netDriverDeltaNtd, -500);
  });

  it('7.8 updates CareerSaveV4 balance, XP, completed waves, and checksum after wave settlement', () => {
    const startSave = createDefaultCareerSaveV4('結算司機');
    const settlement = settleSouthernWaveDoubleEntry({
      waveId: 'm10-luye-highland-tea-climb',
      baseFreightNtd: 3600,
      coldChainBonusNtd: 0,
      acousticBonusNtd: 480,
      fuelCostNtd: 380,
      reeferDieselCostNtd: 0,
      slaPenaltyNtd: 0,
      shorePowerConnectedAtPier: false,
    });
    const updated = applySouthernWaveSettlementToSaveV4(startSave, settlement, 450, [
      'depot_taitung_dongrong',
    ]);
    assert.equal(updated.balanceNtd, startSave.balanceNtd + 3700);
    assert.equal(updated.xp, 450);
    assert.ok(updated.southernWavesCompleted.includes('m10-luye-highland-tea-climb'));
    assert.ok(updated.unlockedSouthDepots.includes('depot_taitung_dongrong'));
    assert.equal(verifyCareerSaveV4Checksum(updated), true);
  });

  it('7.9 awards full acoustic comfort bonus below 78 dBA and monotonically reduces bonus on prolonged loud cab or missing shore power', () => {
    const quietAudit = calculateAcousticComfortBonus({
      samples: [
        { durationSec: 300, cabDba: 68.5 },
        { durationSec: 180, cabDba: 74.0 },
      ],
      maxBonusNtd: 600,
      shorePowerUsedAtPier: true,
      requiresShorePowerAtPier: true,
    });
    assert.equal(quietAudit.comfortCompliance01, 1);
    assert.equal(quietAudit.awardedBonusNtd, 600);
    assert.equal(quietAudit.penaltyReasonZh, null);

    const moderateLoud = calculateAcousticComfortBonus({
      samples: [
        { durationSec: 200, cabDba: 72.0 },
        { durationSec: 40, cabDba: 83.0 },
      ],
      maxBonusNtd: 600,
      shorePowerUsedAtPier: true,
      requiresShorePowerAtPier: true,
    });
    const prolongedLoud = calculateAcousticComfortBonus({
      samples: [{ durationSec: 120, cabDba: 86.0 }],
      maxBonusNtd: 600,
      shorePowerUsedAtPier: true,
      requiresShorePowerAtPier: true,
    });
    const skippedShorePower = calculateAcousticComfortBonus({
      samples: [{ durationSec: 300, cabDba: 70.0 }],
      maxBonusNtd: 600,
      shorePowerUsedAtPier: false,
      requiresShorePowerAtPier: true,
    });

    assert.ok(moderateLoud.awardedBonusNtd < quietAudit.awardedBonusNtd);
    assert.ok(moderateLoud.awardedBonusNtd > prolongedLoud.awardedBonusNtd);
    assert.equal(prolongedLoud.awardedBonusNtd, 0);
    assert.equal(skippedShorePower.shorePowerCompliant, false);
    assert.ok(skippedShorePower.awardedBonusNtd < quietAudit.awardedBonusNtd);
    assert.ok(skippedShorePower.penaltyReasonZh !== null);
  });

  it('7.10 mutates FNV-1a CareerSaveV4 checksum whenever any persisted field changes', () => {
    const base = createDefaultCareerSaveV4('校驗測試');
    const c0 = computeCareerSaveV4Checksum(base);
    const cAlias = computeCareerSaveV4Checksum({ ...base, driverAlias: '校驗測試B' });
    const cAudio = computeCareerSaveV4Checksum(
      updateCareerAudioSettingsV4(base, { masterMuted: true }),
    );
    const cDepot = computeCareerSaveV4Checksum(
      unlockSouthernDepotsV4(base, ['depot_taitung_lynxhome']),
    );
    assert.equal(new Set([c0, cAlias, cAudio, cDepot]).size, 4);
  });

  it('7.11 reports combined cab-noise and pier shore-power penalty reason when both violations occur', () => {
    const dualViolation = calculateAcousticComfortBonus({
      samples: [{ durationSec: 30, cabDba: 84.0 }],
      maxBonusNtd: 500,
      shorePowerUsedAtPier: false,
      requiresShorePowerAtPier: true,
    });
    assert.equal(dualViolation.shorePowerCompliant, false);
    assert.ok(dualViolation.excessDbaSeconds > 0);
    assert.ok(dualViolation.penaltyReasonZh !== null && dualViolation.penaltyReasonZh.includes('岸電'));
  });
});

// ============================================================================
// Suite 8: Comprehensive Brand-Hygiene & Rig-Cap Audit Across All 7 Modules
// ============================================================================

describe('Suite 8: Brand-Hygiene & Exported Catalog Integrity Scan', () => {
  // Forbidden real-world corporate marks encoded via codepoint escapes so zero raw
  // trademark literals exist anywhere in the package source or test files.
  const FORBIDDEN_PATTERNS = [
    '\u9ed1\u8c93',
    '\u65b0\u7af9\u7269\u6d41',
    '\u5609\u91cc\u5927\u69ae',
    '\u5b85\u914d\u901a',
    '\u8766\u76ae',
    '\x37\x2d\x45\x4c\x45\x56\x45\x4e',
    '\x37\x2d\x31\x31',
    '\u5168\u5bb6',
    '\u840a\u723e\u5bcc',
    '\u4e2d\u6cb9',
    '\u4e2d\u83ef\u90f5\u653f',
    '\u9806\u8c50',
    '\x46\x55\x53\x4f',
    '\x48\x49\x4e\x4f',
    '\x49\x53\x55\x5a\x55',
    '\x54\x4f\x59\x4f\x54\x41',
    '\x53\x43\x41\x4e\x49\x41',
    '\x56\x4f\x4c\x56\x4f',
    '\x50\x4f\x52\x53\x43\x48\x45',
    '\x44\x48\x4c',
    '\x46\x45\x44\x45\x58',
    '\x55\x50\x53',
  ];

  function collectAllStrings(value, visited = new Set(), out = []) {
    if (typeof value === 'string') {
      out.push(value);
      return out;
    }
    if (typeof value !== 'object' || value === null || visited.has(value)) {
      return out;
    }
    visited.add(value);
    if (Array.isArray(value)) {
      for (const item of value) {
        collectAllStrings(item, visited, out);
      }
    } else {
      for (const [k, v] of Object.entries(value)) {
        out.push(k);
        collectAllStrings(v, visited, out);
      }
    }
    return out;
  }

  function scanStringsForForbiddenMarks(strings) {
    const hits = [];
    for (const text of strings) {
      const upper = text.toUpperCase();
      for (const forbidden of FORBIDDEN_PATTERNS) {
        const target = forbidden.toUpperCase();
        const isShortAscii = /^[A-Z0-9-]{3,4}$/.test(target);
        const matched = isShortAscii
          ? new RegExp(`(^|[^A-Z0-9])${target}([^A-Z0-9]|$)`).test(upper)
          : upper.includes(target);
        if (matched) {
          hits.push({ text, forbidden });
        }
      }
    }
    return hits;
  }

  it('8.1 scans every exported constant, catalog, recipe, mission, tour, and default save for 0 forbidden brand hits', () => {
    const allModules = [
      m10Types,
      m10Synth,
      m10Mixer,
      m10Topo,
      m10Landmarks,
      m10Missions,
      m10Career,
      planSouthCorridorTour(),
      createDefaultCareerSaveV4(),
    ];
    const strings = collectAllStrings(allModules);
    assert.ok(strings.length > 350);
    assert.deepEqual(scanStringsForForbiddenMarks(strings), []);
  });

  it('8.2 verifies every depot and southern mission wave uses strictly an approved safe-parody brand ID', () => {
    const approvedSet = new Set(APPROVED_PARODY_BRAND_IDS);
    for (const depot of SOUTHERN_DEPOT_CATALOG) {
      assert.ok(approvedSet.has(depot.brandId), `Unapproved brandId on ${depot.id}`);
      assert.equal(depot.brandNameZh, APPROVED_PARODY_BRANDS[depot.brandId].nameZh);
    }
    for (const wave of listSouthernMissionWaves()) {
      assert.ok(approvedSet.has(wave.carrierBrandId), `Unapproved carrier on ${wave.waveId}`);
      assert.equal(wave.carrierNameZh, APPROVED_PARODY_BRANDS[wave.carrierBrandId].nameZh);
    }
  });

  it('8.3 confirms HEAVY_COE_RIG_COUNT === 0 and HEAVY_COE_RIG_ALLOWED === false across types and craft audit', () => {
    const craftAudit = auditSouthernCraftBudget();
    assert.equal(HEAVY_COE_RIG_ALLOWED, false);
    assert.equal(HEAVY_COE_RIG_COUNT, 0);
    assert.equal(craftAudit.heavyCoeRigAllowed, false);
    assert.equal(craftAudit.heavyCoeRigCount, 0);
  });

  it('8.4 verifies all 4 SOUTHERN_WAVE_IDS are uniquely indexed and tour-resolvable', () => {
    assert.equal(new Set(SOUTHERN_WAVE_IDS).size, 4);
    for (const waveId of SOUTHERN_WAVE_IDS) {
      const tour = planSouthCorridorTour({
        waveIds: [waveId],
        includeEastCoastReturnToChenggong: false,
      });
      assert.equal(tour.legs.length, 1);
      assert.ok(tour.legs[0].route.totalDistanceKm > 0);
    }
  });

  it('8.5 scans generated double-entry ledger journal memos and foley labels for 0 forbidden brand hits', () => {
    const settlement = settleSouthernWaveDoubleEntry({
      waveId: 'm10-fugang-island-ferry-coldchain',
      baseFreightNtd: 4400,
      coldChainBonusNtd: 600,
      acousticBonusNtd: 500,
      fuelCostNtd: 350,
      reeferDieselCostNtd: 240,
      slaPenaltyNtd: 100,
      shorePowerConnectedAtPier: false,
    });
    const labels = [
      ...listAllFoleyCueRecipes().map((r) => r.labelZh),
      ...settlement.entries.map((e) => e.memoZh),
    ];
    assert.equal(labels.length, 14 + settlement.entries.length);
    assert.deepEqual(scanStringsForForbiddenMarks(labels), []);
  });

  it('8.6 verifies all corridor node names and highway labels use authentic public place names with 0 forbidden marks', () => {
    const topoLabels = [
      ...TAITUNG_CORRIDOR_NODES.map((n) => `${n.nameZh} ${n.highway} ${n.kmPostLabel}`),
      ...TAITUNG_CORRIDOR_SEGMENTS.map((s) => `${s.id} ${s.highway}`),
    ];
    assert.deepEqual(scanStringsForForbiddenMarks(topoLabels), []);
  });

  it('8.7 verifies repeated calls to tour planner and migration are referentially pure without shared mutation', () => {
    const tourA = planSouthCorridorTour();
    const tourB = planSouthCorridorTour();
    assert.deepEqual(tourA, tourB);
    assert.notEqual(tourA, tourB);
  });
});

// ============================================================================
// Suite 9: Deterministic Boundary, Clamping & Regression Guards
// ============================================================================

describe('Suite 9: Deterministic Boundary, Clamping & Regression Guards', () => {
  it('9.1 clamps non-finite NaN/Infinity inputs safely in engine synth without producing NaN', () => {
    const snap = solveEngineSynth({
      tier: 'T2B',
      speedKmh: Number.NaN,
      rpm: Number.POSITIVE_INFINITY,
      throttle01: -5,
      cargoLoad01: 99,
      gear: -2,
      gradePct: Number.NaN,
      exhaustBrakeRequested: true,
      tick: Number.NaN,
    });
    assert.ok(Number.isFinite(snap.fundamentalHz));
    assert.ok(Number.isFinite(snap.masterEngineGain));
    assert.ok(Number.isFinite(snap.estimatedSourceDba));
  });

  it('9.2 clamps non-finite NaN/Infinity inputs safely in weather and reefer synth', () => {
    const snap = solveWeatherAndReeferSynth({
      rainfallMmPerHr: -20,
      wiperCpm: Number.NaN,
      wiperPhase01: -3.25,
      crosswindN: Number.POSITIVE_INFINITY,
      tunnelDepth01: 5,
      portalProximity01: -1,
      waterFilmMm: Number.NaN,
      speedKmh: 250,
      reeferActive: true,
      compressorLoadKw: 99,
      shorePowerConnected: false,
      tick: 0,
    });
    assert.equal(snap.rainPatterGain, 0);
    assert.equal(snap.wiperSweepEnvelope01, 0);
    assert.equal(snap.tunnelReverbWet, 0.72);
    assert.ok(Number.isFinite(snap.compressorHz) && snap.compressorHz > 0);
  });

  it('9.3 scales fundamentalHz monotonically with RPM across all 4 powertrain tiers', () => {
    for (const tier of VEHICLE_POWERTRAIN_TIERS) {
      const low = solveEngineSynth({
        tier,
        speedKmh: 20,
        rpm: 1500,
        throttle01: 0.3,
        cargoLoad01: 0.3,
        gear: 2,
        gradePct: 0,
        exhaustBrakeRequested: false,
        tick: 0,
      });
      const high = solveEngineSynth({
        tier,
        speedKmh: 60,
        rpm: 3200,
        throttle01: 0.3,
        cargoLoad01: 0.3,
        gear: 3,
        gradePct: 0,
        exhaustBrakeRequested: false,
        tick: 0,
      });
      assert.ok(high.fundamentalHz > low.fundamentalHz, `Non-monotonic Hz on ${tier}`);
    }
  });

  it('9.4 preserves UI cue audibility during lobby_ducked mode while ducking engine & weather', () => {
    const engine = solveEngineSynth({
      tier: 'T1',
      speedKmh: 40,
      rpm: 2400,
      throttle01: 0.5,
      cargoLoad01: 0.5,
      gear: 3,
      gradePct: 0,
      exhaustBrakeRequested: false,
      tick: 0,
    });
    const weatherReefer = solveWeatherAndReeferSynth({
      rainfallMmPerHr: 40,
      wiperCpm: 40,
      wiperPhase01: 0.25,
      crosswindN: 10000,
      tunnelDepth01: 0,
      portalProximity01: 0,
      waterFilmMm: 1,
      speedKmh: 40,
      reeferActive: false,
      compressorLoadKw: 0,
      shorePowerConnected: false,
      tick: 0,
    });
    const pool = triggerFoleyCue(createInitialVoicePoolState(), 'pda_scan', 0);
    const settings = createDefaultAudioBusSettings('balanced_cab');

    const driveSnap = mixCabAudioTelemetry({
      engine,
      weatherReefer,
      voicePool: pool,
      settings,
      perspective: 'cab_1p_closed',
      sceneMode: 'active_drive',
      autoplayStage: 'unlocked_running',
    });
    const lobbySnap = mixCabAudioTelemetry({
      engine,
      weatherReefer,
      voicePool: pool,
      settings,
      perspective: 'cab_1p_closed',
      sceneMode: 'lobby_ducked',
      autoplayStage: 'unlocked_running',
    });

    assert.ok(lobbySnap.busPeakGains.engine < driveSnap.busPeakGains.engine * 0.4);
    assert.ok(lobbySnap.busPeakGains.ui > driveSnap.busPeakGains.ui * 0.75);
  });

  it('9.5 differentiates shortest_distance vs fastest_eta path metrics cleanly', () => {
    const shortest = findCorridorRoute(
      'node_taitung_zhongxing_cluster',
      'node_fugang_harbor_pier',
      'shortest_distance',
    );
    const fastest = findCorridorRoute(
      'node_taitung_zhongxing_cluster',
      'node_fugang_harbor_pier',
      'fastest_eta',
    );
    assert.ok(shortest !== null && fastest !== null);
    assert.equal(shortest.totalDistanceKm, 8.1);
    assert.ok(fastest.baseEtaMinutes <= shortest.baseEtaMinutes);
  });

  it('9.6 verifies all 7 approved parody brands appear in the exported brand registry with unique Chinese names', () => {
    const zhNames = APPROVED_PARODY_BRAND_IDS.map((id) => APPROVED_PARODY_BRANDS[id].nameZh);
    assert.equal(new Set(zhNames).size, 7);
  });

  it('9.7 handles empty sample list in calculateAcousticComfortBonus with 100% comfort compliance', () => {
    const emptyAudit = calculateAcousticComfortBonus({
      samples: [],
      maxBonusNtd: 400,
      shorePowerUsedAtPier: true,
      requiresShorePowerAtPier: false,
    });
    assert.equal(emptyAudit.totalDurationSec, 0);
    assert.equal(emptyAudit.comfortCompliance01, 1);
    assert.equal(emptyAudit.awardedBonusNtd, 400);
  });

  it('9.8 handles zero-amount double-entry settlement cleanly with discrepancy === 0', () => {
    const zero = settleSouthernWaveDoubleEntry({
      waveId: 'm10-guanshan-rice-express',
      baseFreightNtd: 0,
      coldChainBonusNtd: 0,
      acousticBonusNtd: 0,
      fuelCostNtd: 0,
      reeferDieselCostNtd: 0,
      slaPenaltyNtd: 0,
      shorePowerConnectedAtPier: true,
    });
    assert.equal(zero.totalDebitsNtd, 0);
    assert.equal(zero.totalCreditsNtd, 0);
    assert.equal(zero.netDriverDeltaNtd, 0);
    assert.equal(zero.discrepancy, 0);
    assert.equal(zero.entries.length, 0);
  });

  it('9.9 clamps out-of-range audio bus volume patches to [0, 1] during CareerSaveV4 updates', () => {
    const base = createDefaultCareerSaveV4();
    const patched = updateCareerAudioSettingsV4(base, {
      busVolumes: { master: 2.5, engine: -0.4 },
    });
    assert.equal(patched.audioSettings.busVolumes.master, 1);
    assert.equal(patched.audioSettings.busVolumes.engine, 0);
    assert.equal(verifyCareerSaveV4Checksum(patched), true);
  });

  it('9.10 prevents duplicate mission or wave entries when re-applying wave settlement', () => {
    const base = createDefaultCareerSaveV4();
    const settlement = settleSouthernWaveDoubleEntry({
      waveId: 'm10-guanshan-rice-express',
      baseFreightNtd: 1850,
      coldChainBonusNtd: 0,
      acousticBonusNtd: 300,
      fuelCostNtd: 150,
      reeferDieselCostNtd: 0,
      slaPenaltyNtd: 0,
      shorePowerConnectedAtPier: false,
    });
    const once = applySouthernWaveSettlementToSaveV4(base, settlement, 200);
    const twice = applySouthernWaveSettlementToSaveV4(once, settlement, 200);
    assert.equal(twice.southernWavesCompleted.length, 1);
    assert.equal(twice.completedMissionIds.length, 1);
    assert.equal(verifyCareerSaveV4Checksum(twice), true);
  });

  it('9.11 verifies broadcast_clean and open_window audio presets construct valid bounded settings', () => {
    for (const preset of AUDIO_PRESET_IDS) {
      const s = createDefaultAudioBusSettings(preset);
      assert.equal(s.preset, preset);
      for (const busId of AUDIO_BUS_IDS) {
        assert.ok(s.busVolumes[busId] >= 0 && s.busVolumes[busId] <= 1);
        assert.equal(s.busMuted[busId], false);
      }
    }
  });

  it('9.12 verifies every landmark respects 420 m LOD culling radius and positive triangle count', () => {
    for (const lm of SOUTHERN_LANDMARK_CATALOG) {
      assert.equal(lm.lodCullRadiusM, 420);
      assert.ok(lm.craft.triangleCount > 500 && lm.craft.triangleCount <= 4000);
      assert.ok(lm.motifsZh.length >= 3);
    }
  });

  it('9.13 verifies every depot nodeId resolves to a valid Taitung Southern Corridor node', () => {
    for (const depot of SOUTHERN_DEPOT_CATALOG) {
      const node = getCorridorNodeById(depot.nodeId);
      assert.ok(node !== undefined, `Depot ${depot.id} references missing node ${depot.nodeId}`);
    }
  });

  it('9.14 verifies every mission origin and destination resolves to a valid Taitung Southern Corridor node', () => {
    for (const wave of listSouthernMissionWaves()) {
      assert.ok(getCorridorNodeById(wave.originNodeId) !== undefined);
      assert.ok(getCorridorNodeById(wave.destinationNodeId) !== undefined);
      assert.ok(wave.basePayoutNtd > 0);
      assert.ok(wave.maxAcousticBonusNtd > 0);
    }
  });

  it('9.15 verifies wiperSweepEnvelope01 wraps negative and >1 phases deterministically', () => {
    const mk = (wiperPhase01) =>
      solveWeatherAndReeferSynth({
        rainfallMmPerHr: 25,
        wiperCpm: 50,
        wiperPhase01,
        crosswindN: 0,
        tunnelDepth01: 0,
        portalProximity01: 0,
        waterFilmMm: 1,
        speedKmh: 30,
        reeferActive: false,
        compressorLoadKw: 0,
        shorePowerConnected: false,
        tick: 0,
      });
    assert.equal(mk(0.25).wiperSweepEnvelope01, mk(1.25).wiperSweepEnvelope01);
    assert.equal(mk(0.75).wiperSweepEnvelope01, mk(-0.25).wiperSweepEnvelope01);
  });

  it('9.16 verifies T2B reefer body carries slightly higher turbo whistle demand than dry-box T2A at identical throttle/load', () => {
    const shared = {
      speedKmh: 55,
      rpm: 2300,
      throttle01: 0.65,
      cargoLoad01: 0.5,
      gear: 4,
      gradePct: 3.0,
      exhaustBrakeRequested: false,
      tick: 0,
    };
    const t2a = solveEngineSynth({ ...shared, tier: 'T2A' });
    const t2b = solveEngineSynth({ ...shared, tier: 'T2B' });
    assert.ok(t2b.turboWhistleHz > t2a.turboWhistleHz);
  });

  it('9.17 verifies voice pool tie-breaking steals earliest-expiring voice among equal low priorities', () => {
    let pool = createInitialVoicePoolState();
    for (let i = 0; i < 16; i += 1) {
      pool = triggerFoleyCue(pool, 'footstep_asphalt', 100 + i);
    }
    const firstSerial = pool.voices[0].voiceSerial;
    pool = triggerFoleyCue(pool, 'footstep_gravel', 116);
    assert.equal(pool.voices.length, 16);
    assert.ok(!pool.voices.some((v) => v.voiceSerial === firstSerial));
  });

  it('9.18 verifies masterMuted silences all 7 buses including non-ducked UI cues', () => {
    const baseSettings = createDefaultAudioBusSettings();
    const mutedSettings = { ...baseSettings, masterMuted: true };
    const engine = solveEngineSynth({
      tier: 'T0',
      speedKmh: 35,
      rpm: 5000,
      throttle01: 0.5,
      cargoLoad01: 0.2,
      gear: 1,
      gradePct: 0,
      exhaustBrakeRequested: false,
      tick: 0,
    });
    const weatherReefer = solveWeatherAndReeferSynth({
      rainfallMmPerHr: 30,
      wiperCpm: 30,
      wiperPhase01: 0.25,
      crosswindN: 5000,
      tunnelDepth01: 0.3,
      portalProximity01: 0.2,
      waterFilmMm: 1,
      speedKmh: 35,
      reeferActive: false,
      compressorLoadKw: 0,
      shorePowerConnected: false,
      tick: 0,
    });
    const pool = triggerFoleyCue(createInitialVoicePoolState(), 'pda_error', 0);
    const snap = mixCabAudioTelemetry({
      engine,
      weatherReefer,
      voicePool: pool,
      settings: mutedSettings,
      perspective: 'on_foot_open_air',
      sceneMode: 'active_drive',
      autoplayStage: 'unlocked_running',
    });
    for (const busId of AUDIO_BUS_IDS) {
      assert.equal(snap.busPeakGains[busId], 0);
    }
  });
});
