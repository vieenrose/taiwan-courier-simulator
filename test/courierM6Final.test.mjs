import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  BASE_BARCODE_SCAN_DURATION_SEC,
  B2C_RESOLUTION_CONCIERGE_LABEL,
  B2C_RESOLUTION_MART_OVERFLOW_LABEL,
  CAB_MAX_PITCH_ROLL_DEG,
  CAREER_V1_SCHEMA_VERSION,
  CAREER_V1_STORAGE_KEY,
  CAREER_V2_SCHEMA_VERSION,
  CAREER_V2_STORAGE_KEY,
  COD_REMITTANCE_ROW_LABEL,
  COURIER_UPGRADE_CATALOG,
  COURIER_UPGRADE_IDS,
  DEFAULT_CONTROLS_CALIBRATION,
  DISCOVERY_LANDMARK_IDS,
  EAST_TAIWAN_DEPOT_IDS,
  EAST_TAIWAN_HIGHWAY_NAMES,
  FLEET_VEHICLE_TIERS,
  FRAGILE_AGRICULTURAL_BONUS_NTD,
  GAMEPAD_PROFILE_IDS,
  HEAVY_COE_RIG_ALLOWED,
  HEAVY_COE_RIG_COUNT,
  LANDMARK_ZONE_IDS,
  ROADWORK_RED_LIGHT_PENALTY_NTD,
  ROADWORK_SIGNAL_CYCLE_SEC,
  SAFE_PARODY_BRAND_IDS,
  SAFE_PARODY_BRAND_LABELS,
  SAFE_SERVICE_STATION_BRAND_ID,
  SAFE_SERVICE_STATION_DISPLAY_NAME,
  SPEED_CAMERA_FINE_NTD,
  SPEED_CAMERA_WARN_BANNER,
  UPGRADED_BARCODE_SCAN_DURATION_SEC,
  advanceFleetWear,
  applySteeringDeadzone,
  applyWorkshopStateToCareerV2,
  buildCameraPromptParityTable,
  buildLandmarkTourChecklist,
  buildReconciledSettlementLedger,
  canonicalJsonStringify,
  computeFnv1a32Hex,
  computeUnifiedRouteEta,
  computeWetBrakingDistanceMultiplier,
  createDefaultCareerPayloadV2,
  createZeroCabKinematicsState,
  deserializeCareerV2Envelope,
  evaluateCargoIntegrity,
  evaluateRoadworkStopLineCrossing,
  evaluateSpeedCameraZone,
  formatEtaMinutesSeconds,
  generateSeededRoadsideEvents,
  loadCareerV2WithV1Migration,
  markLandmarkDiscovered,
  migrateCareerV1ToV2,
  normalizeControlsSettings,
  purchaseCourierUpgrade,
  redLightPenaltyNtd,
  resolveB2cDeliveryException,
  resolveCameraTogglePrompt,
  resolveCourierUpgradeEffects,
  sampleRoadworkSignalState,
  scheduleCourierAudioCues,
  serializeCareerV1Envelope,
  serializeCareerV2Envelope,
  serviceVehicleAtPitStop,
  shouldTrafficYield,
  stepCabKinematics,
} from '../src/courier/m6/index.ts';

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const M6_SRC_DIR = join(TEST_DIR, '..', 'src', 'courier', 'm6');

function createMemoryStorage(initialEntries = {}) {
  const store = new Map(Object.entries(initialEntries));
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
    dump() {
      return Object.fromEntries(store.entries());
    },
  };
}

function makeRichV1Payload() {
  return {
    odometerKm: 482.75,
    walletNtd: 18450,
    activeDepotId: 'YULI_ZHONGSHAN',
    activeVehicleTier: 'TIER_2B_REEFER_DUAL',
    unlockedVehicleTiers: [
      'TIER_0_SCOOTER_125',
      'TIER_1_COMPACT_VAN',
      'TIER_2A_BOX_3T5',
      'TIER_2B_REEFER_DUAL',
    ],
    vehicleConditionByTier: {
      TIER_0_SCOOTER_125: 0.94,
      TIER_1_COMPACT_VAN: 0.88,
      TIER_2A_BOX_3T5: 0.91,
      TIER_2B_REEFER_DUAL: 0.97,
    },
    hubReputation: {
      HUALIEN_MEILUN: 85,
      JIAN_ZHONGZHENG: 60,
      GUANGFU_SUGAR: 45,
      RUISUI_STATION: 70,
      YULI_ZHONGSHAN: 92,
      CHISHANG_FUXING: 78,
      CHENGGONG_HARBOR: 64,
    },
    completedRouteBadges: ['rift_valley_express', 'yuchang_cross_ridge'],
    completedShiftCount: 19,
    onboardingCompleted: true,
  };
}

describe('Suite 1: Canonical M3-M6 Literals, Fleet Lock & Brand Hygiene', () => {
  it('locks exact 4 B2C fleet vehicle tiers and forbids heavy COE rigs', () => {
    assert.deepEqual(FLEET_VEHICLE_TIERS, [
      'TIER_0_SCOOTER_125',
      'TIER_1_COMPACT_VAN',
      'TIER_2A_BOX_3T5',
      'TIER_2B_REEFER_DUAL',
    ]);
    assert.equal(HEAVY_COE_RIG_ALLOWED, false);
    assert.equal(HEAVY_COE_RIG_COUNT, 0);
  });

  it('locks exact 12 safe-parody logistics/retail brands', () => {
    assert.equal(SAFE_PARODY_BRAND_IDS.length, 12);
    assert.deepEqual(SAFE_PARODY_BRAND_IDS, [
      'lynx_home',
      'gull_way',
      'wind_grid',
      'tung_jung',
      'jupi_smartbox',
      'bobo_swift',
      'pcfast_netdash',
      'koowind',
      'formosa_post',
      'mart_8_12',
      'all_neighbor',
      'lucky_haoke',
    ]);
  });

  it('locks safe-parody service station brand east_oil (東油加油站)', () => {
    assert.equal(SAFE_SERVICE_STATION_BRAND_ID, 'east_oil');
    assert.equal(SAFE_SERVICE_STATION_DISPLAY_NAME, '東油加油站');
  });

  it('contains zero real-world corporate trademarks across brand labels and station strings', () => {
    const forbiddenTrademarks = [
      '7-ELEVEN',
      '7-11',
      'FamilyMart',
      '全家',
      '萊爾富',
      '黑貓',
      '新竹物流',
      '嘉里大榮',
      '宅配通',
      '蝦皮',
      'Shopee',
      'PChome',
      'momo',
      'Coupang',
      '酷澎',
      '中華郵政',
      '台灣中油',
      '中油',
      '台塑石油',
    ];
    const corpus = [
      ...SAFE_PARODY_BRAND_IDS,
      ...Object.values(SAFE_PARODY_BRAND_LABELS),
      SAFE_SERVICE_STATION_BRAND_ID,
      SAFE_SERVICE_STATION_DISPLAY_NAME,
      B2C_RESOLUTION_CONCIERGE_LABEL,
      B2C_RESOLUTION_MART_OVERFLOW_LABEL,
    ].join(' | ');

    for (const mark of forbiddenTrademarks) {
      assert.equal(
        corpus.toLowerCase().includes(mark.toLowerCase()),
        false,
        `Unexpected trademark substring: ${mark}`,
      );
    }
  });

  it('enforces zero browser/DOM/Babylon/Havok/Date.now/Math.random/localStorage globals in src/courier/m6/*.ts', () => {
    const tsFiles = readdirSync(M6_SRC_DIR).filter((f) => f.endsWith('.ts'));
    assert.equal(tsFiles.length, 7);
    const forbiddenTokens = [
      'babylon',
      'havok',
      'window',
      'document',
      'navigator',
      'audiocontext',
      'date.now',
      'math.random',
      'localstorage',
      'todo',
      'fixme',
    ];
    for (const fname of tsFiles) {
      const content = readFileSync(join(M6_SRC_DIR, fname), 'utf8').toLowerCase();
      for (const token of forbiddenTokens) {
        assert.equal(
          content.includes(token),
          false,
          `Forbidden token "${token}" found in ${fname}`,
        );
      }
    }
  });

  it('locks exact 7 East-Taiwan depot IDs', () => {
    assert.deepEqual(EAST_TAIWAN_DEPOT_IDS, [
      'HUALIEN_MEILUN',
      'JIAN_ZHONGZHENG',
      'GUANGFU_SUGAR',
      'RUISUI_STATION',
      'YULI_ZHONGSHAN',
      'CHISHANG_FUXING',
      'CHENGGONG_HARBOR',
    ]);
  });

  it('locks exact 3 core landmark zones and 4 free-roam discovery landmarks', () => {
    assert.deepEqual(LANDMARK_ZONE_IDS, [
      'hualien_port',
      'chishang_paddies',
      'chenggong_harbor',
    ]);
    assert.deepEqual(DISCOVERY_LANDMARK_IDS, [
      'hualien_port',
      'chishang_paddies',
      'chenggong_harbor',
      'yuchang_tunnel',
    ]);
  });

  it('locks exact 4 gamepad profile IDs', () => {
    assert.deepEqual(GAMEPAD_PROFILE_IDS, [
      'xbox_standard',
      'dualshock4',
      'dualsense',
      'generic',
    ]);
  });

  it('locks exact 6 East-Taiwan highway names', () => {
    assert.deepEqual(EAST_TAIWAN_HIGHWAY_NAMES, [
      '台9線',
      '台11線',
      '台30線玉長公路',
      '193縣道',
      '花64瑞港公路',
      '台11甲光豐公路',
    ]);
  });

  it('locks exact 3 purchasable courier upgrade IDs', () => {
    assert.deepEqual(COURIER_UPGRADE_IDS, [
      'wide_hydro_mirror',
      'bt_ring_scanner',
      'dual_temp_curtain_trolley',
    ]);
  });

  it('locks exact M5 v1 and M6 v2 storage keys and schema versions', () => {
    assert.equal(CAREER_V1_STORAGE_KEY, 'tts.courier.career.v1');
    assert.equal(CAREER_V1_SCHEMA_VERSION, 1);
    assert.equal(CAREER_V2_STORAGE_KEY, 'tts.courier.career.v2');
    assert.equal(CAREER_V2_SCHEMA_VERSION, 2);
  });
});

describe('Suite 2: FNV-1a Checksum, Career V1->V2 Migration & Corrupt Save Recovery', () => {
  it('computes canonical 32-bit FNV-1a hex test vectors deterministically', () => {
    assert.equal(computeFnv1a32Hex(''), '811c9dc5');
    assert.equal(computeFnv1a32Hex('a'), 'e40c292c');
    assert.equal(computeFnv1a32Hex('foobar'), 'bf9cf968');
    assert.equal(computeFnv1a32Hex('台灣宅配模擬器'), computeFnv1a32Hex('台灣宅配模擬器'));
  });

  it('canonicalizes JSON deterministically regardless of object key order', () => {
    const a = { z: 1, a: { d: true, b: [3, 2, 1] } };
    const b = { a: { b: [3, 2, 1], d: true }, z: 1 };
    assert.equal(canonicalJsonStringify(a), canonicalJsonStringify(b));
  });

  it('migrates CareerSavePayloadV1 to V2 preserving all M5 progression fields', () => {
    const v1 = makeRichV1Payload();
    const v2 = migrateCareerV1ToV2(v1);

    assert.equal(v2.odometerKm, 482.75);
    assert.equal(v2.walletNtd, 18450);
    assert.equal(v2.activeDepotId, 'YULI_ZHONGSHAN');
    assert.equal(v2.activeVehicleTier, 'TIER_2B_REEFER_DUAL');
    assert.deepEqual(v2.unlockedVehicleTiers, v1.unlockedVehicleTiers);
    assert.deepEqual(v2.vehicleConditionByTier, v1.vehicleConditionByTier);
    assert.deepEqual(v2.hubReputation, v1.hubReputation);
    assert.deepEqual(v2.completedRouteBadges, v1.completedRouteBadges);
    assert.equal(v2.completedShiftCount, 19);
    assert.equal(v2.onboardingCompleted, true);
  });

  it('populates exact V2 defaults during V1->V2 migration', () => {
    const v2 = migrateCareerV1ToV2(makeRichV1Payload());

    for (const tier of FLEET_VEHICLE_TIERS) {
      assert.equal(v2.fuelByTier01[tier], 1.0);
      assert.equal(v2.tireTreadByTier01[tier], 1.0);
      assert.equal(v2.brakePadByTier01[tier], 1.0);
    }
    assert.deepEqual(v2.ownedUpgradeIds, []);
    assert.deepEqual(v2.discoveredLandmarkIds, []);
    assert.deepEqual(v2.controlsSettings, {
      steeringDeadzone: 0.08,
      vibrationStrength: 0.7,
      cockpitFovDeg: 68,
    });
  });

  it('round-trips serializeCareerV2Envelope and deserializeCareerV2Envelope losslessly', () => {
    const payload = {
      ...migrateCareerV1ToV2(makeRichV1Payload()),
      ownedUpgradeIds: ['bt_ring_scanner'],
      discoveredLandmarkIds: ['hualien_port', 'yuchang_tunnel'],
    };
    const json = serializeCareerV2Envelope(payload, '2026-12-22T05:00:00.000Z');
    const res = deserializeCareerV2Envelope(json);

    assert.equal(res.status, 'ok');
    assert.equal(res.envelope.schemaVersion, 2);
    assert.equal(res.envelope.storageKey, 'tts.courier.career.v2');
    assert.equal(res.envelope.savedAtIso, '2026-12-22T05:00:00.000Z');
    assert.deepEqual(res.payload, payload);
  });

  it('recovers safely without throwing on malformed JSON', () => {
    const res = deserializeCareerV2Envelope('{not-valid-json');
    assert.equal(res.status, 'recovered_corrupt');
    assert.equal(res.reason, 'malformed_json');
    assert.equal(res.payload.activeDepotId, 'HUALIEN_MEILUN');
  });

  it('recovers safely when checksum is tampered or walletNtd is edited in raw JSON', () => {
    const payload = migrateCareerV1ToV2(makeRichV1Payload());
    const raw = serializeCareerV2Envelope(payload, '2026-12-22T05:00:00.000Z');
    const tampered = raw.replace('"walletNtd":18450', '"walletNtd":9999999');

    const res = deserializeCareerV2Envelope(tampered);
    assert.equal(res.status, 'recovered_corrupt');
    assert.equal(res.reason, 'checksum_mismatch');
  });

  it('recovers safely on unknown vehicle tier in V2 payload', () => {
    const payload = {
      ...createDefaultCareerPayloadV2(),
      activeVehicleTier: 'TIER_9_SEMI_TRACTOR',
      unlockedVehicleTiers: ['TIER_0_SCOOTER_125', 'TIER_9_SEMI_TRACTOR'],
    };
    const checksumHex = computeFnv1a32Hex(canonicalJsonStringify(payload));
    const raw = JSON.stringify({
      schemaVersion: 2,
      storageKey: 'tts.courier.career.v2',
      savedAtIso: '2026-12-22T05:00:00.000Z',
      checksumHex,
      payload,
    });

    const res = deserializeCareerV2Envelope(raw);
    assert.equal(res.status, 'recovered_corrupt');
    assert.equal(res.reason, 'unknown_vehicle_tier');
  });

  it('recovers safely on out-of-range fuel (>1) or FOV (>75) or negative wallet', () => {
    const badFuelPayload = {
      ...createDefaultCareerPayloadV2(),
      fuelByTier01: {
        ...createDefaultCareerPayloadV2().fuelByTier01,
        TIER_0_SCOOTER_125: 1.5,
      },
    };
    const badFuelJson = serializeCareerV2Envelope(badFuelPayload, '2026-12-22T05:00:00.000Z');
    const resFuel = deserializeCareerV2Envelope(badFuelJson);
    assert.equal(resFuel.status, 'recovered_corrupt');

    const badFovPayload = {
      ...createDefaultCareerPayloadV2(),
      controlsSettings: {
        ...DEFAULT_CONTROLS_CALIBRATION,
        cockpitFovDeg: 95,
      },
    };
    const badFovJson = serializeCareerV2Envelope(badFovPayload, '2026-12-22T05:00:00.000Z');
    const resFov = deserializeCareerV2Envelope(badFovJson);
    assert.equal(resFov.status, 'recovered_corrupt');
    assert.equal(resFov.reason, 'cockpit_fov_out_of_range');
  });

  it('recovers safely when numeric field is NaN/null or non-finite', () => {
    const badNanPayload = {
      ...createDefaultCareerPayloadV2(),
      odometerKm: Number.NaN,
    };
    const json = serializeCareerV2Envelope(badNanPayload, '2026-12-22T05:00:00.000Z');
    const res = deserializeCareerV2Envelope(json);
    assert.equal(res.status, 'recovered_corrupt');
    assert.equal(res.reason, 'invalid_odometer_km');
  });

  it('loadCareerV2WithV1Migration creates and persists fresh V2 when storage is empty', () => {
    const storage = createMemoryStorage();
    const loaded = loadCareerV2WithV1Migration(storage, '2026-12-22T06:00:00.000Z');

    assert.equal(loaded.status, 'created_fresh');
    assert.equal(loaded.migratedFromV1, false);
    assert.notEqual(storage.getItem(CAREER_V2_STORAGE_KEY), null);
  });

  it('loadCareerV2WithV1Migration migrates valid V1 save, writes V2, and loads V2 on next boot', () => {
    const v1Payload = makeRichV1Payload();
    const rawV1 = serializeCareerV1Envelope(v1Payload, '2026-12-20T12:00:00.000Z');
    const storage = createMemoryStorage({
      [CAREER_V1_STORAGE_KEY]: rawV1,
    });

    const firstBoot = loadCareerV2WithV1Migration(storage, '2026-12-22T06:30:00.000Z');
    assert.equal(firstBoot.status, 'migrated_from_v1');
    assert.equal(firstBoot.migratedFromV1, true);
    assert.equal(firstBoot.payload.walletNtd, 18450);
    assert.equal(firstBoot.payload.odometerKm, 482.75);
    assert.equal(firstBoot.payload.completedShiftCount, 19);
    assert.notEqual(storage.getItem(CAREER_V2_STORAGE_KEY), null);

    const secondBoot = loadCareerV2WithV1Migration(storage, '2026-12-22T07:00:00.000Z');
    assert.equal(secondBoot.status, 'loaded_v2');
    assert.equal(secondBoot.migratedFromV1, false);
    assert.equal(secondBoot.payload.walletNtd, 18450);
  });

  it('loadCareerV2WithV1Migration recovers safely from corrupt V1 save and writes valid V2', () => {
    const v1Payload = makeRichV1Payload();
    const tamperedV1 = serializeCareerV1Envelope(v1Payload, '2026-12-20T12:00:00.000Z').replace(
      '"walletNtd":18450',
      '"walletNtd":777777',
    );
    const storage = createMemoryStorage({
      [CAREER_V1_STORAGE_KEY]: tamperedV1,
    });

    const recovered = loadCareerV2WithV1Migration(storage, '2026-12-22T08:00:00.000Z');
    assert.equal(recovered.status, 'recovered_corrupt');
    assert.equal(recovered.migratedFromV1, false);
    assert.equal(recovered.reason, 'v1_checksum_mismatch');

    const persistedV2 = deserializeCareerV2Envelope(storage.getItem(CAREER_V2_STORAGE_KEY));
    assert.equal(persistedV2.status, 'ok');
  });
});

describe('Suite 3: Unified Route ETA & Double-Entry Settlement Ledger Reconciler', () => {
  it('guarantees zero delta between HUD nav pill ETA and 3D cab GPS ETA', () => {
    const sample = computeUnifiedRouteEta(1450, 48, 44, 60, false);
    assert.equal(sample.hudEtaSec, sample.gpsEtaSec);
    assert.equal(Math.abs(sample.hudEtaSec - sample.gpsEtaSec), 0);
    assert.equal(sample.etaSec, sample.hudEtaSec);
  });

  it('clamps low in-vehicle speed up to 22 km/h minimum effective speed', () => {
    const stalled = computeUnifiedRouteEta(2200, 0, 0, 50, false);
    assert.equal(stalled.effectiveSpeedKmh, 22);
    assert.equal(stalled.etaSec, 360);
    assert.equal(stalled.formattedEta, '6:00');
  });

  it('clamps high in-vehicle speed down to segmentSpeedLimitKmh ceiling', () => {
    const speeding = computeUnifiedRouteEta(1500, 88, 84, 50, false);
    assert.equal(speeding.effectiveSpeedKmh, 50);
    assert.equal(speeding.etaSec, 108);
    assert.equal(speeding.formattedMmSs, '1:48');
  });

  it('blends previous EMA cruise speed and current vehicle speed deterministically', () => {
    const sample = computeUnifiedRouteEta(1000, 60, 40, 60, false);
    assert.equal(sample.emaCruiseKmh, 45);
    assert.equal(sample.effectiveSpeedKmh, 45);
    assert.equal(sample.etaSec, 80);
    assert.equal(sample.formattedEta, '1:20');
  });

  it('clamps on-foot courier walking/jogging speed strictly within 4..6 km/h', () => {
    const slowWalk = computeUnifiedRouteEta(100, 1.2, 1.5, 50, true);
    assert.equal(slowWalk.effectiveSpeedKmh, 4);
    assert.equal(slowWalk.etaSec, 90);
    assert.equal(slowWalk.formattedEta, '1:30');

    const sprint = computeUnifiedRouteEta(100, 14, 12, 50, true);
    assert.equal(sprint.effectiveSpeedKmh, 6);
    assert.equal(sprint.etaSec, 60);
    assert.equal(sprint.formattedEta, '1:00');
  });

  it('formats zero and multi-minute M:SS strings accurately', () => {
    assert.equal(formatEtaMinutesSeconds(0), '0:00');
    assert.equal(formatEtaMinutesSeconds(93), '1:33');
    assert.equal(formatEtaMinutesSeconds(546), '9:06');
    assert.equal(computeUnifiedRouteEta(0, 45, 45, 50, false).formattedEta, '0:00');
  });

  it('reconciles exact M5 NT$ 400 lease delta with unitemizedDeltaNtd === 0', () => {
    const receipt = buildReconciledSettlementLedger({
      baseFreightNtd: 1200,
      surgeBonusNtd: 150,
      leaseFixedFeeNtd: 400,
      fuelWearReserveNtd: 260,
      trafficFinesNtd: 187,
    });

    const deductionSum = receipt.displayedDeductionsNtd.reduce((acc, v) => acc + v, 0);
    assert.equal(receipt.displayedGrossNtd, 1350);
    assert.equal(deductionSum, 847);
    assert.equal(receipt.displayedNetNtd, 503);
    assert.equal(receipt.displayedGrossNtd - deductionSum, receipt.displayedNetNtd);
    assert.equal(receipt.unitemizedDeltaNtd, 0);
    assert.equal(receipt.isReconciled, true);
  });

  it('includes explicit COD remittance row 代收貨款 (COD) 繳回營業所 and balances collected COD', () => {
    const receipt = buildReconciledSettlementLedger({
      baseFreightNtd: 1800,
      surgeBonusNtd: 200,
      fragileCargoBonusNtd: 180,
      codCollectedNtd: 2500,
      leaseFixedFeeNtd: 350,
      fuelWearReserveNtd: 190,
    });

    const codRemitRow = receipt.rows.find((r) => r.code === 'cod_remittance');
    assert.ok(codRemitRow);
    assert.equal(codRemitRow.label, COD_REMITTANCE_ROW_LABEL);
    assert.equal(codRemitRow.amountNtd, 2500);

    const sumDeductions = receipt.displayedDeductionsNtd.reduce((acc, v) => acc + v, 0);
    assert.equal(receipt.displayedGrossNtd - sumDeductions, receipt.displayedNetNtd);
    assert.equal(receipt.displayedNetNtd, 1800 + 200 + 180 - 350 - 190);
    assert.equal(receipt.unitemizedDeltaNtd, 0);
  });

  it('supports explicit codRemittanceNtd deduction when gross already reflects pouch total', () => {
    const receipt = buildReconciledSettlementLedger({
      baseFreightNtd: 3000,
      codRemittanceNtd: 800,
      leaseFixedFeeNtd: 300,
    });
    const sumDeductions = receipt.displayedDeductionsNtd.reduce((acc, v) => acc + v, 0);
    assert.equal(receipt.displayedGrossNtd, 3000);
    assert.equal(sumDeductions, 1100);
    assert.equal(receipt.displayedNetNtd, 1900);
    assert.equal(receipt.unitemizedDeltaNtd, 0);
  });

  it('aggregates traffic, speedcam, and roadwork fines cleanly into traffic_fines row', () => {
    const receipt = buildReconciledSettlementLedger({
      baseFreightNtd: 2400,
      fragileCargoBonusNtd: 180,
      trafficFinesNtd: 300,
      speedcamFinesNtd: 1200,
      roadworkFinesNtd: 1800,
    });
    const fineRow = receipt.rows.find((r) => r.code === 'traffic_fines');
    assert.ok(fineRow);
    assert.equal(fineRow.amountNtd, 3300);
    assert.equal(receipt.displayedNetNtd, 2580 - 3300);
    assert.equal(
      receipt.displayedGrossNtd -
        receipt.displayedDeductionsNtd.reduce((acc, v) => acc + v, 0),
      receipt.displayedNetNtd,
    );
    assert.equal(receipt.unitemizedDeltaNtd, 0);
  });

  it('handles zeroed shifts and sanitizes negative or NaN inputs safely', () => {
    const receipt = buildReconciledSettlementLedger({
      baseFreightNtd: -100,
      surgeBonusNtd: Number.NaN,
      fragileCargoBonusNtd: 0,
      leaseFixedFeeNtd: -50,
      fuelWearReserveNtd: 0,
      trafficFinesNtd: 0,
    });
    assert.equal(receipt.displayedGrossNtd, 0);
    assert.equal(receipt.totalDeductionsNtd, 0);
    assert.equal(receipt.displayedNetNtd, 0);
    assert.equal(receipt.unitemizedDeltaNtd, 0);
    assert.equal(receipt.isReconciled, true);
  });

  it('emits every required canonical row code in receipt.rows', () => {
    const receipt = buildReconciledSettlementLedger({
      baseFreightNtd: 1500,
      fragileCargoBonusNtd: 180,
      codCollectedNtd: 600,
      leaseFixedFeeNtd: 300,
      fuelWearReserveNtd: 150,
      speedcamFinesNtd: 1200,
    });
    const codes = receipt.rows.map((r) => r.code);
    assert.ok(codes.includes('freight_surge_gross'));
    assert.ok(codes.includes('fragile_cargo_bonus'));
    assert.ok(codes.includes('cod_remittance'));
    assert.ok(codes.includes('lease_fixed_fee'));
    assert.ok(codes.includes('fuel_wear_reserve'));
    assert.ok(codes.includes('traffic_fines'));
  });
});

describe('Suite 4: East-Taiwan Provincial Highway Events & B2C Cargo Integrity', () => {
  it('generates identical roadside event nodes for identical seed and highway', () => {
    const runA = generateSeededRoadsideEvents(20261222, '台9線', 4800);
    const runB = generateSeededRoadsideEvents(20261222, '台9線', 4800);
    const diffSeed = generateSeededRoadsideEvents(999999, '台9線', 4800);

    assert.deepEqual(runA, runB);
    assert.notDeepEqual(runA, diffSeed);
    assert.equal(runA.length, 3);
  });

  it('supports seeded generation across 台9線, 台11線, and 台30線玉長公路', () => {
    for (const hwy of ['台9線', '台11線', '台30線玉長公路']) {
      const events = generateSeededRoadsideEvents(42, hwy, 3600);
      assert.equal(events.length, 3);
      assert.deepEqual(
        events.map((e) => e.kind),
        ['roadwork_signal', 'fixed_speed_camera', 'b2c_delivery_exception'],
      );
      for (const node of events) {
        assert.equal(node.highway, hwy);
        assert.ok(node.routeOffsetM > 0 && node.routeOffsetM < 3600);
      }
    }
  });

  it('cycles roadwork portable signal through green, amber, red over exact 25 s period', () => {
    assert.equal(ROADWORK_SIGNAL_CYCLE_SEC, 25);
    const sGreen = sampleRoadworkSignalState(4.0, 0);
    const sAmber = sampleRoadworkSignalState(11.5, 0);
    const sRed = sampleRoadworkSignalState(18.0, 0);
    const sWrap = sampleRoadworkSignalState(29.0, 0);

    assert.equal(sGreen.phase, 'green');
    assert.equal(sAmber.phase, 'amber');
    assert.equal(sRed.phase, 'red');
    assert.equal(sWrap.phase, 'green');
    assert.equal(sWrap.cycleTimeSec, 4.0);
  });

  it('integrates stop-line headway yield decisions via shouldTrafficYield', () => {
    assert.equal(shouldTrafficYield('green', 15, 45), false);
    assert.equal(shouldTrafficYield('red', 25, 40), true);
    assert.equal(shouldTrafficYield('red', 95, 40), false);
    assert.equal(shouldTrafficYield('amber', 20, 35), true);
    assert.equal(shouldTrafficYield('amber', 1.5, 40), false);
  });

  it('charges red-light roadwork penalty only when crossing stop-line on red', () => {
    assert.equal(redLightPenaltyNtd(true), ROADWORK_RED_LIGHT_PENALTY_NTD);
    assert.equal(redLightPenaltyNtd(false), 0);

    const redViolation = evaluateRoadworkStopLineCrossing('red', 2.5, -0.4, 32);
    assert.equal(redViolation.crossedOnRed, true);
    assert.equal(redViolation.redLightPenaltyNtd, ROADWORK_RED_LIGHT_PENALTY_NTD);

    const greenPass = evaluateRoadworkStopLineCrossing('green', 2.5, -0.4, 42);
    assert.equal(greenPass.crossedOnRed, false);
    assert.equal(greenPass.redLightPenaltyNtd, 0);
  });

  it('displays 前方 250 m 測速照相 warning banner strictly within 250 m upstream', () => {
    const far = evaluateSpeedCameraZone({
      prevDistanceToCameraM: 310,
      distanceToCameraM: 280,
      currentSpeedKmh: 58,
      postedLimitKmh: 50,
    });
    assert.equal(far.warningBannerActive, false);
    assert.equal(far.warningBannerText, null);

    const inside = evaluateSpeedCameraZone({
      prevDistanceToCameraM: 255,
      distanceToCameraM: 240,
      currentSpeedKmh: 52,
      postedLimitKmh: 50,
    });
    assert.equal(inside.warningBannerActive, true);
    assert.equal(inside.warningBannerText, SPEED_CAMERA_WARN_BANNER);
  });

  it('enforces 50 km/h speed camera with +5 km/h grace buffer and NT$ 1,200 fine', () => {
    const withinGrace = evaluateSpeedCameraZone({
      prevDistanceToCameraM: 4,
      distanceToCameraM: -1,
      currentSpeedKmh: 55.0,
      postedLimitKmh: 50,
    });
    assert.equal(withinGrace.cameraFlash, false);
    assert.equal(withinGrace.fineNtd, 0);

    const exceeded = evaluateSpeedCameraZone({
      prevDistanceToCameraM: 4,
      distanceToCameraM: -1,
      currentSpeedKmh: 55.5,
      postedLimitKmh: 50,
    });
    assert.equal(exceeded.cameraFlash, true);
    assert.equal(exceeded.fineNtd, SPEED_CAMERA_FINE_NTD);
    assert.equal(exceeded.fineNtd, 1200);
  });

  it('enforces 60 km/h speed camera with +5 km/h grace buffer and NT$ 1,200 fine', () => {
    const withinGrace = evaluateSpeedCameraZone({
      prevDistanceToCameraM: 5,
      distanceToCameraM: 0,
      currentSpeedKmh: 65.0,
      postedLimitKmh: 60,
    });
    assert.equal(withinGrace.cameraFlash, false);
    assert.equal(withinGrace.fineNtd, 0);

    const exceeded = evaluateSpeedCameraZone({
      prevDistanceToCameraM: 5,
      distanceToCameraM: -2,
      currentSpeedKmh: 69.0,
      postedLimitKmh: 60,
    });
    assert.equal(exceeded.cameraFlash, true);
    assert.equal(exceeded.fineNtd, 1200);
    assert.notEqual(exceeded.violationRowLabel, null);
  });

  it('prevents duplicate camera flashes when alreadyTriggered is true', () => {
    const repeat = evaluateSpeedCameraZone({
      prevDistanceToCameraM: 3,
      distanceToCameraM: -1,
      currentSpeedKmh: 82,
      postedLimitKmh: 50,
      alreadyTriggered: true,
    });
    assert.equal(repeat.cameraFlash, false);
    assert.equal(repeat.fineNtd, 0);
  });

  it('resolves B2C recipient-absent non-COD stop via 管理室/鄰居代收 when concierge exists', () => {
    const res = resolveB2cDeliveryException({
      exceptionKind: 'recipient_absent',
      hasBuildingConcierge: true,
      codRequiredNtd: 0,
    });
    assert.equal(res.selectedResolutionId, 'concierge_or_neighbor');
    assert.equal(res.selectedResolutionLabel, '管理室/鄰居代收');
    assert.equal(res.overflowStoreBrandId, null);
  });

  it('resolves smartbox_full cubby overflow via 爆櫃轉鄰近 8-TWELVE 寄放 (mart_8_12)', () => {
    const res = resolveB2cDeliveryException({
      exceptionKind: 'smartbox_full',
      hasBuildingConcierge: false,
      codRequiredNtd: 450,
    });
    assert.equal(res.selectedResolutionId, 'overflow_mart_8_12');
    assert.equal(res.selectedResolutionLabel, '爆櫃轉鄰近 8-TWELVE 寄放');
    assert.equal(res.overflowStoreBrandId, 'mart_8_12');
  });

  it('awards fragile agricultural bonus when 池上米 or 成功鬼頭刀 stays >= 90% integrity', () => {
    const rice = evaluateCargoIntegrity({
      cargoSpecialty: '池上米',
      peakGForce: 1.08,
      gForceSpikeCount: 0,
      hardBrakeCount: 1,
      coldChainMode: 'ambient',
      compartmentTempC: 24,
      tempExcursionSec: 0,
    });
    assert.ok(rice.cargoIntegrityPct >= 90);
    assert.equal(rice.qualifiesFragileBonus, true);
    assert.equal(rice.fragileBonusNtd, FRAGILE_AGRICULTURAL_BONUS_NTD);

    const mahi = evaluateCargoIntegrity({
      cargoSpecialty: '成功鬼頭刀',
      peakGForce: 1.12,
      gForceSpikeCount: 0,
      hardBrakeCount: 0,
      coldChainMode: 'frozen_minus18c',
      compartmentTempC: -18.2,
      tempExcursionSec: 10,
    });
    assert.ok(mahi.cargoIntegrityPct >= 90);
    assert.equal(mahi.qualifiesFragileBonus, true);
    assert.equal(mahi.fragileBonusNtd, FRAGILE_AGRICULTURAL_BONUS_NTD);
    assert.equal(mahi.coldChainCompliant, true);
  });

  it('revokes fragile bonus when G-force spikes and hard braking drop integrity below 90%', () => {
    const roughRide = evaluateCargoIntegrity({
      cargoSpecialty: '池上米',
      peakGForce: 1.85,
      gForceSpikeCount: 3,
      hardBrakeCount: 4,
      coldChainMode: 'ambient',
      compartmentTempC: 25,
      tempExcursionSec: 0,
    });
    assert.ok(roughRide.cargoIntegrityPct < 90);
    assert.equal(roughRide.qualifiesFragileBonus, false);
    assert.equal(roughRide.fragileBonusNtd, 0);
  });

  it('penalizes cold-chain excursion (-18°C / +3.5°C) and reduces loss with thermal curtain upgrade', () => {
    const unshielded = evaluateCargoIntegrity({
      cargoSpecialty: '成功鬼頭刀',
      peakGForce: 1.05,
      gForceSpikeCount: 0,
      hardBrakeCount: 0,
      coldChainMode: 'chilled_3p5c',
      compartmentTempC: 11.5,
      tempExcursionSec: 120,
      hasEnhancedThermalCurtain: false,
    });
    const shielded = evaluateCargoIntegrity({
      cargoSpecialty: '成功鬼頭刀',
      peakGForce: 1.05,
      gForceSpikeCount: 0,
      hardBrakeCount: 0,
      coldChainMode: 'chilled_3p5c',
      compartmentTempC: 11.5,
      tempExcursionSec: 120,
      hasEnhancedThermalCurtain: true,
    });
    assert.equal(unshielded.coldChainCompliant, false);
    assert.ok(shielded.cargoIntegrityPct > unshielded.cargoIntegrityPct);
  });
});

describe('Suite 5: Depot Workshop Wear, 東油加油站 Pit-Stop & Equipment Upgrades', () => {
  it('advances fuel, tire tread, and brake pad wear monotonically for active tier only', () => {
    const start = createDefaultCareerPayloadV2();
    const after = advanceFleetWear(start, {
      tier: 'TIER_1_COMPACT_VAN',
      distanceKm: 35,
      hardBrakeCount: 3,
      isWetRoad: true,
      mountainGrade01: 0.4,
    });

    assert.ok(after.fuelByTier01.TIER_1_COMPACT_VAN < 1.0);
    assert.ok(after.tireTreadByTier01.TIER_1_COMPACT_VAN < 1.0);
    assert.ok(after.brakePadByTier01.TIER_1_COMPACT_VAN < 1.0);
    assert.equal(after.fuelByTier01.TIER_0_SCOOTER_125, 1.0);
    assert.equal(after.tireTreadByTier01.TIER_2B_REEFER_DUAL, 1.0);
  });

  it('accelerates brake pad and fuel consumption on steep mountain grades', () => {
    const base = createDefaultCareerPayloadV2();
    const flat = advanceFleetWear(base, {
      tier: 'TIER_2A_BOX_3T5',
      distanceKm: 20,
      mountainGrade01: 0,
    });
    const ridge = advanceFleetWear(base, {
      tier: 'TIER_2A_BOX_3T5',
      distanceKm: 20,
      mountainGrade01: 0.9,
    });

    assert.ok(ridge.fuelByTier01.TIER_2A_BOX_3T5 < flat.fuelByTier01.TIER_2A_BOX_3T5);
    assert.ok(ridge.brakePadByTier01.TIER_2A_BOX_3T5 < flat.brakePadByTier01.TIER_2A_BOX_3T5);
  });

  it('increases wet 台11 braking distance multiplier nonlinearly as tread and pads wear', () => {
    const dryFresh = computeWetBrakingDistanceMultiplier(1.0, 1.0, false);
    const wetFresh = computeWetBrakingDistanceMultiplier(1.0, 1.0, true);
    const wetHalf = computeWetBrakingDistanceMultiplier(0.5, 0.7, true);
    const wetBald = computeWetBrakingDistanceMultiplier(0.15, 0.3, true);

    assert.equal(dryFresh, 1.0);
    assert.ok(wetFresh > dryFresh);
    assert.ok(wetHalf > wetFresh);
    assert.ok(wetBald > wetHalf);
  });

  it('refuels and services tires/brakes at 東油加油站 deducting exact NTD from wallet', () => {
    const worn = {
      walletNtd: 5000,
      fuelByTier01: { ...createDefaultCareerPayloadV2().fuelByTier01, TIER_1_COMPACT_VAN: 0.5 },
      tireTreadByTier01: {
        ...createDefaultCareerPayloadV2().tireTreadByTier01,
        TIER_1_COMPACT_VAN: 0.75,
      },
      brakePadByTier01: {
        ...createDefaultCareerPayloadV2().brakePadByTier01,
        TIER_1_COMPACT_VAN: 0.5,
      },
      ownedUpgradeIds: [],
    };

    const serviced = serviceVehicleAtPitStop(worn, {
      tier: 'TIER_1_COMPACT_VAN',
      refuelToFull: true,
      replaceTires: true,
      replaceBrakePads: true,
    });

    assert.equal(serviced.ok, true);
    assert.equal(serviced.stationBrandId, 'east_oil');
    assert.equal(serviced.stationName, '東油加油站');
    assert.equal(serviced.totalCostNtd, 480 + 600 + 900);
    assert.equal(serviced.state.walletNtd, 5000 - 1980);
    assert.equal(serviced.state.fuelByTier01.TIER_1_COMPACT_VAN, 1.0);
    assert.equal(serviced.state.tireTreadByTier01.TIER_1_COMPACT_VAN, 1.0);
    assert.equal(serviced.state.brakePadByTier01.TIER_1_COMPACT_VAN, 1.0);
  });

  it('guards pit-stop service against insufficient wallet funds without mutating state', () => {
    const broke = {
      walletNtd: 200,
      fuelByTier01: { ...createDefaultCareerPayloadV2().fuelByTier01, TIER_2B_REEFER_DUAL: 0.2 },
      tireTreadByTier01: createDefaultCareerPayloadV2().tireTreadByTier01,
      brakePadByTier01: createDefaultCareerPayloadV2().brakePadByTier01,
      ownedUpgradeIds: [],
    };

    const denied = serviceVehicleAtPitStop(broke, {
      tier: 'TIER_2B_REEFER_DUAL',
      refuelToFull: true,
    });

    assert.equal(denied.ok, false);
    assert.equal(denied.reason, 'insufficient_funds');
    assert.equal(denied.state.walletNtd, 200);
    assert.equal(denied.state.fuelByTier01.TIER_2B_REEFER_DUAL, 0.2);
  });

  it('purchases bt_ring_scanner and reduces barcode scan duration from 0.30s to 0.12s', () => {
    const baseEffects = resolveCourierUpgradeEffects([]);
    assert.equal(baseEffects.barcodeScanDurationSec, BASE_BARCODE_SCAN_DURATION_SEC);
    assert.equal(baseEffects.barcodeScanDurationSec, 0.30);

    const initial = { ...createDefaultCareerPayloadV2(), walletNtd: 10000 };
    const bought = purchaseCourierUpgrade(initial, 'bt_ring_scanner');

    assert.equal(bought.ok, true);
    assert.equal(bought.chargedNtd, COURIER_UPGRADE_CATALOG.bt_ring_scanner.priceNtd);
    assert.equal(
      bought.state.walletNtd,
      10000 - COURIER_UPGRADE_CATALOG.bt_ring_scanner.priceNtd,
    );

    const upgradedEffects = resolveCourierUpgradeEffects(bought.state.ownedUpgradeIds);
    assert.equal(upgradedEffects.barcodeScanDurationSec, UPGRADED_BARCODE_SCAN_DURATION_SEC);
    assert.equal(upgradedEffects.barcodeScanDurationSec, 0.12);
  });

  it('purchases wide_hydro_mirror and dual_temp_curtain_trolley with expected gameplay effects', () => {
    let state = { ...createDefaultCareerPayloadV2(), walletNtd: 10000 };
    const r1 = purchaseCourierUpgrade(state, 'wide_hydro_mirror');
    assert.equal(r1.ok, true);
    state = r1.state;

    const r2 = purchaseCourierUpgrade(state, 'dual_temp_curtain_trolley');
    assert.equal(r2.ok, true);
    state = r2.state;

    const effects = resolveCourierUpgradeEffects(state.ownedUpgradeIds);
    assert.ok(effects.auxMirrorFovDeg > 42);
    assert.ok(effects.wetMirrorClarity01 > 0.55);
    assert.equal(effects.thermalDriftMultiplier, 0.65);
    assert.ok(effects.onFootTrolleySpeedMultiplier > 1.0);
  });

  it('enforces idempotent upgrade purchases without double-charging or duplicating IDs', () => {
    const start = { ...createDefaultCareerPayloadV2(), walletNtd: 5000 };
    const first = purchaseCourierUpgrade(start, 'wide_hydro_mirror');
    const second = purchaseCourierUpgrade(first.state, 'wide_hydro_mirror');

    assert.equal(first.ok, true);
    assert.equal(first.alreadyOwned, false);
    assert.equal(second.ok, true);
    assert.equal(second.alreadyOwned, true);
    assert.equal(second.chargedNtd, 0);
    assert.equal(second.state.walletNtd, first.state.walletNtd);
    assert.deepEqual(second.state.ownedUpgradeIds, ['wide_hydro_mirror']);
  });

  it('rejects upgrade purchase on insufficient funds cleanly', () => {
    const lowFunds = { ...createDefaultCareerPayloadV2(), walletNtd: 300 };
    const outcome = purchaseCourierUpgrade(lowFunds, 'dual_temp_curtain_trolley');
    assert.equal(outcome.ok, false);
    assert.equal(outcome.reason, 'insufficient_funds');
    assert.equal(outcome.chargedNtd, 0);
    assert.equal(outcome.state.walletNtd, 300);
    assert.deepEqual(outcome.state.ownedUpgradeIds, []);
  });

  it('persists workshop wear, wallet balance, and owned upgrades into CareerSavePayloadV2', () => {
    const baseCareer = migrateCareerV1ToV2(makeRichV1Payload());
    const worn = advanceFleetWear(baseCareer, {
      tier: 'TIER_2B_REEFER_DUAL',
      distanceKm: 40,
      hardBrakeCount: 2,
    });
    const bought = purchaseCourierUpgrade(worn, 'bt_ring_scanner');
    const updatedCareer = applyWorkshopStateToCareerV2(baseCareer, bought.state);

    const serialized = serializeCareerV2Envelope(updatedCareer, '2026-12-22T09:00:00.000Z');
    const reloaded = deserializeCareerV2Envelope(serialized);

    assert.equal(reloaded.status, 'ok');
    assert.equal(reloaded.payload.walletNtd, bought.state.walletNtd);
    assert.deepEqual(reloaded.payload.ownedUpgradeIds, ['bt_ring_scanner']);
    assert.equal(
      reloaded.payload.fuelByTier01.TIER_2B_REEFER_DUAL,
      worn.fuelByTier01.TIER_2B_REEFER_DUAL,
    );
  });

  it('clamps extreme distance wear at 0 without producing negative fuel or tread', () => {
    const base = createDefaultCareerPayloadV2();
    const depleted = advanceFleetWear(base, {
      tier: 'TIER_0_SCOOTER_125',
      distanceKm: 50000,
      hardBrakeCount: 5000,
      isWetRoad: true,
    });
    assert.equal(depleted.fuelByTier01.TIER_0_SCOOTER_125, 0);
    assert.equal(depleted.tireTreadByTier01.TIER_0_SCOOTER_125, 0);
    assert.equal(depleted.brakePadByTier01.TIER_0_SCOOTER_125, 0);
  });
});

describe('Suite 6: Multi-Hub Free-Roam Landmark Tour & Controls Calibration', () => {
  it('exposes all 4 vista landmarks with camera presets in Dispatch Lobby tour checklist', () => {
    const checklist = buildLandmarkTourChecklist([]);
    assert.equal(checklist.totalCount, 4);
    assert.equal(checklist.discoveredCount, 0);
    assert.equal(checklist.completionPct, 0);
    assert.deepEqual(
      checklist.items.map((i) => i.id),
      ['hualien_port', 'chishang_paddies', 'chenggong_harbor', 'yuchang_tunnel'],
    );
    for (const item of checklist.items) {
      assert.equal(item.vistaCameraPreset.eyeOffsetM.length, 3);
      assert.equal(item.vistaCameraPreset.lookAtOffsetM.length, 3);
      assert.ok(item.vistaCameraPreset.fovDeg >= 58 && item.vistaCameraPreset.fovDeg <= 75);
    }
  });

  it('marks landmarks discovered idempotently and updates completion percentage to 100%', () => {
    let ids = [];
    const step1 = markLandmarkDiscovered(ids, 'hualien_port');
    assert.equal(step1.newlyDiscovered, true);
    assert.equal(step1.completionPct, 25);
    ids = step1.discoveredLandmarkIds;

    const dup = markLandmarkDiscovered(ids, 'hualien_port');
    assert.equal(dup.newlyDiscovered, false);
    assert.equal(dup.completionPct, 25);

    ids = markLandmarkDiscovered(ids, 'chishang_paddies').discoveredLandmarkIds;
    ids = markLandmarkDiscovered(ids, 'chenggong_harbor').discoveredLandmarkIds;
    const finalStep = markLandmarkDiscovered(ids, 'yuchang_tunnel');

    assert.equal(finalStep.discoveredCount, 4);
    assert.equal(finalStep.completionPct, 100);
  });

  it('clamps steeringDeadzone strictly to [0.02..0.25]', () => {
    assert.equal(normalizeControlsSettings({ steeringDeadzone: 0.001 }).steeringDeadzone, 0.02);
    assert.equal(normalizeControlsSettings({ steeringDeadzone: 0.65 }).steeringDeadzone, 0.25);
    assert.equal(normalizeControlsSettings({ steeringDeadzone: 0.12 }).steeringDeadzone, 0.12);
  });

  it('clamps vibrationStrength strictly to [0..1]', () => {
    assert.equal(normalizeControlsSettings({ vibrationStrength: -0.5 }).vibrationStrength, 0);
    assert.equal(normalizeControlsSettings({ vibrationStrength: 2.4 }).vibrationStrength, 1);
    assert.equal(normalizeControlsSettings({ vibrationStrength: 0.45 }).vibrationStrength, 0.45);
  });

  it('clamps cockpitFovDeg strictly to [58..75] and recovers from NaN', () => {
    assert.equal(normalizeControlsSettings({ cockpitFovDeg: 40 }).cockpitFovDeg, 58);
    assert.equal(normalizeControlsSettings({ cockpitFovDeg: 110 }).cockpitFovDeg, 75);
    assert.equal(
      normalizeControlsSettings({ cockpitFovDeg: Number.NaN }).cockpitFovDeg,
      DEFAULT_CONTROLS_CALIBRATION.cockpitFovDeg,
    );
  });

  it('zeroes steering input inside deadzone without negative zero', () => {
    const pos = applySteeringDeadzone(0.05, 0.10);
    const neg = applySteeringDeadzone(-0.05, 0.10);
    assert.equal(Object.is(pos, 0), true);
    assert.equal(Object.is(neg, 0), true);
  });

  it('rescales steering curve smoothly from 0 at deadzone edge to ±1 at full stick deflection', () => {
    const midRight = applySteeringDeadzone(0.55, 0.10);
    const midLeft = applySteeringDeadzone(-0.55, 0.10);
    assert.ok(Math.abs(midRight - 0.5) < 1e-9);
    assert.ok(Math.abs(midLeft - -0.5) < 1e-9);
    assert.equal(applySteeringDeadzone(1.0, 0.10), 1.0);
    assert.equal(applySteeringDeadzone(-1.0, 0.10), -1.0);
  });

  it('enforces exact R3 1P/3P, RS 1P/3P, and V 1P/3P camera prompt parity', () => {
    const table = buildCameraPromptParityTable();
    assert.equal(table.keyboard, 'V 1P/3P');
    assert.equal(table.xbox_standard, 'RS 1P/3P');
    assert.equal(table.generic, 'RS 1P/3P');
    assert.equal(table.dualshock4, 'R3 1P/3P');
    assert.equal(table.dualsense, 'R3 1P/3P');
    assert.equal(resolveCameraTogglePrompt('dualsense'), 'R3 1P/3P');
    assert.equal(resolveCameraTogglePrompt('xbox_standard'), 'RS 1P/3P');
    assert.equal(resolveCameraTogglePrompt('keyboard'), 'V 1P/3P');
  });

  it('persists discovered landmarks and normalized controls settings in V2 save envelope', () => {
    const base = createDefaultCareerPayloadV2();
    const stamped = markLandmarkDiscovered(base.discoveredLandmarkIds, 'chenggong_harbor');
    const settings = normalizeControlsSettings({
      steeringDeadzone: 0.11,
      vibrationStrength: 0.85,
      cockpitFovDeg: 72,
    });
    const nextPayload = {
      ...base,
      discoveredLandmarkIds: stamped.discoveredLandmarkIds,
      controlsSettings: settings,
    };
    const raw = serializeCareerV2Envelope(nextPayload, '2026-12-22T10:00:00.000Z');
    const parsed = deserializeCareerV2Envelope(raw);
    assert.equal(parsed.status, 'ok');
    assert.deepEqual(parsed.payload.discoveredLandmarkIds, ['chenggong_harbor']);
    assert.deepEqual(parsed.payload.controlsSettings, settings);
  });
});

describe('Suite 7: 1P Cab Suspension Kinematics & Procedural Audio Cue Scheduler', () => {
  it('induces opposite pitch nod under braking versus acceleration', () => {
    const zero = createZeroCabKinematicsState();
    const braking = stepCabKinematics(zero, {
      longitudinalAccelMps2: -4.2,
      lateralAccelMps2: 0,
      dtSec: 0.08,
      modalOpen: false,
    });
    const accelerating = stepCabKinematics(zero, {
      longitudinalAccelMps2: 3.5,
      lateralAccelMps2: 0,
      dtSec: 0.08,
      modalOpen: false,
    });

    assert.ok(braking.pitchDeg > 0);
    assert.ok(accelerating.pitchDeg < 0);
  });

  it('induces lateral cab roll during cornering', () => {
    const zero = createZeroCabKinematicsState();
    const leftTurn = stepCabKinematics(zero, {
      longitudinalAccelMps2: 0,
      lateralAccelMps2: 3.0,
      dtSec: 0.08,
      modalOpen: false,
    });
    assert.ok(leftTurn.rollDeg > 0);
  });

  it('clamps cab pitch and roll strictly within ±0.75 deg under extreme accelerations', () => {
    assert.equal(CAB_MAX_PITCH_ROLL_DEG, 0.75);
    let state = createZeroCabKinematicsState();
    for (let i = 0; i < 40; i += 1) {
      state = stepCabKinematics(state, {
        longitudinalAccelMps2: -25.0,
        lateralAccelMps2: 25.0,
        dtSec: 0.05,
        modalOpen: false,
      });
      assert.ok(Math.abs(state.pitchDeg) <= 0.75);
      assert.ok(Math.abs(state.rollDeg) <= 0.75);
    }
    assert.equal(state.pitchDeg, 0.75);
    assert.equal(state.rollDeg, 0.75);
  });

  it('converges smoothly back to zero pitch and roll when acceleration returns to zero', () => {
    let state = stepCabKinematics(createZeroCabKinematicsState(), {
      longitudinalAccelMps2: -4.5,
      lateralAccelMps2: 3.8,
      dtSec: 0.15,
      modalOpen: false,
    });
    assert.ok(Math.abs(state.pitchDeg) > 0.2);

    for (let i = 0; i < 60; i += 1) {
      state = stepCabKinematics(state, {
        longitudinalAccelMps2: 0,
        lateralAccelMps2: 0,
        dtSec: 0.05,
        modalOpen: false,
      });
    }
    assert.ok(Math.abs(state.pitchDeg) < 0.001);
    assert.ok(Math.abs(state.rollDeg) < 0.001);
  });

  it('hard-zeroes pitchDeg === 0 and rollDeg === 0 immediately whenever modalOpen === true', () => {
    const tilted = stepCabKinematics(createZeroCabKinematicsState(), {
      longitudinalAccelMps2: -5.0,
      lateralAccelMps2: 4.5,
      dtSec: 0.12,
      modalOpen: false,
    });
    assert.notEqual(tilted.pitchDeg, 0);
    assert.notEqual(tilted.rollDeg, 0);

    const locked = stepCabKinematics(tilted, {
      longitudinalAccelMps2: -5.0,
      lateralAccelMps2: 4.5,
      dtSec: 0.016,
      modalOpen: true,
    });
    assert.equal(Object.is(locked.pitchDeg, 0), true);
    assert.equal(Object.is(locked.rollDeg, 0), true);
    assert.equal(locked.pitchVelDegPerSec, 0);
    assert.equal(locked.rollVelDegPerSec, 0);
  });

  it('schedules alternating turn_signal_tick relay clicks across time frame', () => {
    const cues = scheduleCourierAudioCues({
      frameStartSec: 0,
      frameDurationSec: 1.1,
      vehicleTier: 'TIER_1_COMPACT_VAN',
      turnSignalActive: true,
    });
    const ticks = cues.filter((c) => c.cueId === 'turn_signal_tick');
    assert.equal(ticks.length, 3);
    assert.notEqual(ticks[0].frequencyHz, ticks[1].frequencyHz);
  });

  it('schedules t2_reverse_buzzer only for TIER_2A_BOX_3T5 and TIER_2B_REEFER_DUAL', () => {
    const t0Reverse = scheduleCourierAudioCues({
      frameStartSec: 0,
      frameDurationSec: 1.0,
      vehicleTier: 'TIER_0_SCOOTER_125',
      reverseGearEngaged: true,
    });
    const t1Reverse = scheduleCourierAudioCues({
      frameStartSec: 0,
      frameDurationSec: 1.0,
      vehicleTier: 'TIER_1_COMPACT_VAN',
      reverseGearEngaged: true,
    });
    const t2aReverse = scheduleCourierAudioCues({
      frameStartSec: 0,
      frameDurationSec: 1.3,
      vehicleTier: 'TIER_2A_BOX_3T5',
      reverseGearEngaged: true,
    });
    const t2bReverse = scheduleCourierAudioCues({
      frameStartSec: 0,
      frameDurationSec: 1.3,
      vehicleTier: 'TIER_2B_REEFER_DUAL',
      reverseGearEngaged: true,
    });

    assert.equal(t0Reverse.some((c) => c.cueId === 't2_reverse_buzzer'), false);
    assert.equal(t1Reverse.some((c) => c.cueId === 't2_reverse_buzzer'), false);
    assert.equal(t2aReverse.some((c) => c.cueId === 't2_reverse_buzzer'), true);
    assert.equal(t2bReverse.some((c) => c.cueId === 't2_reverse_buzzer'), true);
  });

  it('schedules barcode_beep cue on parcel scan trigger', () => {
    const cues = scheduleCourierAudioCues({
      frameStartSec: 12.4,
      frameDurationSec: 0.05,
      vehicleTier: 'TIER_0_SCOOTER_125',
      barcodeScanTriggered: true,
    });
    assert.equal(cues.length, 1);
    assert.equal(cues[0].cueId, 'barcode_beep');
    assert.equal(cues[0].triggerAtSec, 12.4);
  });

  it('schedules speedcam_warn_chime and pitstop_service_chime dual-tone cues', () => {
    const cues = scheduleCourierAudioCues({
      frameStartSec: 40.0,
      frameDurationSec: 0.1,
      vehicleTier: 'TIER_1_COMPACT_VAN',
      speedcamWarningTriggered: true,
      pitstopServiceTriggered: true,
    });
    const ids = cues.map((c) => c.cueId);
    assert.deepEqual(ids, ['speedcam_warn_chime', 'pitstop_service_chime']);
    assert.notEqual(cues[0].secondaryFrequencyHz, null);
    assert.notEqual(cues[1].secondaryFrequencyHz, null);
  });

  it('produces byte-identical AudioCueEvent schedules for identical inputs', () => {
    const input = {
      frameStartSec: 5.0,
      frameDurationSec: 1.5,
      vehicleTier: 'TIER_2B_REEFER_DUAL',
      turnSignalActive: true,
      reverseGearEngaged: true,
      barcodeScanTriggered: true,
      speedcamWarningTriggered: true,
      pitstopServiceTriggered: true,
    };
    const first = scheduleCourierAudioCues(input);
    const second = scheduleCourierAudioCues(input);
    assert.deepEqual(first, second);
  });
});
