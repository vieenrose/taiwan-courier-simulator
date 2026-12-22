export const FLEET_VEHICLE_TIERS = Object.freeze([
  'TIER_0_SCOOTER_125',
  'TIER_1_COMPACT_VAN',
  'TIER_2A_BOX_3T5',
  'TIER_2B_REEFER_DUAL',
] as const);

export type FleetVehicleTier = (typeof FLEET_VEHICLE_TIERS)[number];

export const HEAVY_COE_RIG_ALLOWED = false as const;
export const HEAVY_COE_RIG_COUNT = 0 as const;

export const SAFE_PARODY_BRAND_IDS = Object.freeze([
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
] as const);

export type SafeParodyBrandId = (typeof SAFE_PARODY_BRAND_IDS)[number];

export const SAFE_PARODY_BRAND_LABELS: Readonly<Record<SafeParodyBrandId, string>> = Object.freeze({
  lynx_home: '山貓宅急送',
  gull_way: '鷗途快遞',
  wind_grid: '風格物流',
  tung_jung: '東榮貨運',
  jupi_smartbox: '橘皮智取店',
  bobo_swift: '波波速購',
  pcfast_netdash: '網衝24h',
  koowind: '酷風直送',
  formosa_post: '福爾摩沙郵務',
  mart_8_12: '8-TWELVE 超商',
  all_neighbor: '全鄰超商',
  lucky_haoke: '好客超商',
});

export const SAFE_SERVICE_STATION_BRAND_ID = 'east_oil' as const;
export const SAFE_SERVICE_STATION_DISPLAY_NAME = '東油加油站' as const;
export type SafeServiceStationBrandId = typeof SAFE_SERVICE_STATION_BRAND_ID;

export const EAST_TAIWAN_DEPOT_IDS = Object.freeze([
  'HUALIEN_MEILUN',
  'JIAN_ZHONGZHENG',
  'GUANGFU_SUGAR',
  'RUISUI_STATION',
  'YULI_ZHONGSHAN',
  'CHISHANG_FUXING',
  'CHENGGONG_HARBOR',
] as const);

export type EastTaiwanDepotId = (typeof EAST_TAIWAN_DEPOT_IDS)[number];

export const LANDMARK_ZONE_IDS = Object.freeze([
  'hualien_port',
  'chishang_paddies',
  'chenggong_harbor',
] as const);

export type LandmarkZoneId = (typeof LANDMARK_ZONE_IDS)[number];

export const DISCOVERY_LANDMARK_IDS = Object.freeze([
  'hualien_port',
  'chishang_paddies',
  'chenggong_harbor',
  'yuchang_tunnel',
] as const);

export type DiscoveryLandmarkId = (typeof DISCOVERY_LANDMARK_IDS)[number];

export const GAMEPAD_PROFILE_IDS = Object.freeze([
  'xbox_standard',
  'dualshock4',
  'dualsense',
  'generic',
] as const);

export type GamepadProfileId = (typeof GAMEPAD_PROFILE_IDS)[number];

export const EAST_TAIWAN_HIGHWAY_NAMES = Object.freeze([
  '台9線',
  '台11線',
  '台30線玉長公路',
  '193縣道',
  '花64瑞港公路',
  '台11甲光豐公路',
] as const);

export type EastTaiwanHighwayName = (typeof EAST_TAIWAN_HIGHWAY_NAMES)[number];

export const COURIER_UPGRADE_IDS = Object.freeze([
  'wide_hydro_mirror',
  'bt_ring_scanner',
  'dual_temp_curtain_trolley',
] as const);

export type CourierUpgradeId = (typeof COURIER_UPGRADE_IDS)[number];

export const CAREER_V1_STORAGE_KEY = 'tts.courier.career.v1' as const;
export const CAREER_V1_SCHEMA_VERSION = 1 as const;

export const CAREER_V2_STORAGE_KEY = 'tts.courier.career.v2' as const;
export const CAREER_V2_SCHEMA_VERSION = 2 as const;

export interface KeyValueStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface ControlsCalibrationSettings {
  readonly steeringDeadzone: number;
  readonly vibrationStrength: number;
  readonly cockpitFovDeg: number;
}

export const DEFAULT_CONTROLS_CALIBRATION: ControlsCalibrationSettings = Object.freeze({
  steeringDeadzone: 0.08,
  vibrationStrength: 0.7,
  cockpitFovDeg: 68,
});

export interface CareerSavePayloadV1 {
  readonly odometerKm: number;
  readonly walletNtd: number;
  readonly activeDepotId: EastTaiwanDepotId;
  readonly activeVehicleTier: FleetVehicleTier;
  readonly unlockedVehicleTiers: readonly FleetVehicleTier[];
  readonly vehicleConditionByTier: Readonly<Record<FleetVehicleTier, number>>;
  readonly hubReputation: Readonly<Record<EastTaiwanDepotId, number>>;
  readonly completedRouteBadges: readonly string[];
  readonly completedShiftCount: number;
  readonly onboardingCompleted: boolean;
}

export interface CareerSaveEnvelopeV1 {
  readonly schemaVersion: 1;
  readonly storageKey: 'tts.courier.career.v1';
  readonly savedAtIso: string;
  readonly checksumHex: string;
  readonly payload: CareerSavePayloadV1;
}

export interface CareerSavePayloadV2 extends CareerSavePayloadV1 {
  readonly fuelByTier01: Readonly<Record<FleetVehicleTier, number>>;
  readonly tireTreadByTier01: Readonly<Record<FleetVehicleTier, number>>;
  readonly brakePadByTier01: Readonly<Record<FleetVehicleTier, number>>;
  readonly ownedUpgradeIds: readonly CourierUpgradeId[];
  readonly discoveredLandmarkIds: readonly DiscoveryLandmarkId[];
  readonly controlsSettings: ControlsCalibrationSettings;
}

export interface CareerSaveEnvelopeV2 {
  readonly schemaVersion: 2;
  readonly storageKey: 'tts.courier.career.v2';
  readonly savedAtIso: string;
  readonly checksumHex: string;
  readonly payload: CareerSavePayloadV2;
}

export interface UnifiedEtaSample {
  readonly distanceRemainingM: number;
  readonly emaCruiseKmh: number;
  readonly effectiveSpeedKmh: number;
  readonly segmentSpeedLimitKmh: number;
  readonly isOnFoot: boolean;
  readonly etaSec: number;
  readonly hudEtaSec: number;
  readonly gpsEtaSec: number;
  readonly formattedMmSs: string;
  readonly formattedEta: string;
}

export type LedgerRowKind = 'credit' | 'deduction';

export type LedgerRowCode =
  | 'freight_surge_gross'
  | 'fragile_cargo_bonus'
  | 'cod_cash_collected'
  | 'cod_remittance'
  | 'lease_fixed_fee'
  | 'fuel_wear_reserve'
  | 'traffic_fines';

export interface LedgerRow {
  readonly code: LedgerRowCode;
  readonly kind: LedgerRowKind;
  readonly label: string;
  readonly amountNtd: number;
}

export interface LedgerAuditReceipt {
  readonly rows: readonly LedgerRow[];
  readonly displayedGrossNtd: number;
  readonly displayedDeductionsNtd: readonly number[];
  readonly totalDeductionsNtd: number;
  readonly displayedNetNtd: number;
  readonly unitemizedDeltaNtd: number;
  readonly isReconciled: boolean;
}

export type RoadsideEventKind =
  | 'roadwork_signal'
  | 'fixed_speed_camera'
  | 'b2c_delivery_exception';

export interface RoadsideEventNode {
  readonly id: string;
  readonly kind: RoadsideEventKind;
  readonly highway: EastTaiwanHighwayName;
  readonly routeOffsetM: number;
  readonly postedSpeedLimitKmh: 50 | 60;
  readonly signalPhaseOffsetSec: number;
  readonly redLightPenaltyNtd: number;
  readonly b2cExceptionKind: 'recipient_absent' | 'smartbox_full' | null;
}

export interface FleetWearAndUpgradeState {
  readonly walletNtd: number;
  readonly fuelByTier01: Readonly<Record<FleetVehicleTier, number>>;
  readonly tireTreadByTier01: Readonly<Record<FleetVehicleTier, number>>;
  readonly brakePadByTier01: Readonly<Record<FleetVehicleTier, number>>;
  readonly ownedUpgradeIds: readonly CourierUpgradeId[];
}

export interface CabKinematicsState {
  readonly pitchDeg: number;
  readonly rollDeg: number;
  readonly pitchVelDegPerSec: number;
  readonly rollVelDegPerSec: number;
}

export type CourierAudioCueId =
  | 'turn_signal_tick'
  | 't2_reverse_buzzer'
  | 'barcode_beep'
  | 'speedcam_warn_chime'
  | 'pitstop_service_chime';

export interface AudioCueEvent {
  readonly cueId: CourierAudioCueId;
  readonly triggerAtSec: number;
  readonly durationMs: number;
  readonly frequencyHz: number;
  readonly secondaryFrequencyHz: number | null;
  readonly waveform: 'sine' | 'triangle' | 'square';
  readonly gain01: number;
}

export type DeserializeCareerV2Result =
  | {
      readonly status: 'ok';
      readonly envelope: CareerSaveEnvelopeV2;
      readonly payload: CareerSavePayloadV2;
    }
  | {
      readonly status: 'recovered_corrupt';
      readonly reason: string;
      readonly envelope: CareerSaveEnvelopeV2;
      readonly payload: CareerSavePayloadV2;
    };

export type LoadCareerV2Status =
  | 'loaded_v2'
  | 'migrated_from_v1'
  | 'created_fresh'
  | 'recovered_corrupt';

export interface LoadCareerV2Result {
  readonly status: LoadCareerV2Status;
  readonly migratedFromV1: boolean;
  readonly reason?: string;
  readonly envelope: CareerSaveEnvelopeV2;
  readonly payload: CareerSavePayloadV2;
}

const FALLBACK_ISO_TIMESTAMP = '2026-01-01T00:00:00.000Z';

export function computeFnv1a32Hex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    const cp = input.codePointAt(i) ?? 0;
    if (cp > 0xffff) {
      i += 1;
    }
    if (cp <= 0x7f) {
      hash ^= cp;
      hash = Math.imul(hash, 0x01000193) >>> 0;
    } else if (cp <= 0x7ff) {
      hash ^= 0xc0 | (cp >> 6);
      hash = Math.imul(hash, 0x01000193) >>> 0;
      hash ^= 0x80 | (cp & 0x3f);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    } else if (cp <= 0xffff) {
      hash ^= 0xe0 | (cp >> 12);
      hash = Math.imul(hash, 0x01000193) >>> 0;
      hash ^= 0x80 | ((cp >> 6) & 0x3f);
      hash = Math.imul(hash, 0x01000193) >>> 0;
      hash ^= 0x80 | (cp & 0x3f);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    } else {
      hash ^= 0xf0 | (cp >> 18);
      hash = Math.imul(hash, 0x01000193) >>> 0;
      hash ^= 0x80 | ((cp >> 12) & 0x3f);
      hash = Math.imul(hash, 0x01000193) >>> 0;
      hash ^= 0x80 | ((cp >> 6) & 0x3f);
      hash = Math.imul(hash, 0x01000193) >>> 0;
      hash ^= 0x80 | (cp & 0x3f);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function computeCodeUnitFnv1a32Hex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function canonicalJsonStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    const parts: string[] = [];
    for (let i = 0; i < value.length; i += 1) {
      parts.push(canonicalJsonStringify(value[i]));
    }
    return `[${parts.join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  const pairs: string[] = [];
  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i];
    if (k !== undefined && record[k] !== undefined) {
      pairs.push(`${JSON.stringify(k)}:${canonicalJsonStringify(record[k])}`);
    }
  }
  return `{${pairs.join(',')}}`;
}

export function createFullTierUnitRecord(): Readonly<Record<FleetVehicleTier, number>> {
  return Object.freeze({
    TIER_0_SCOOTER_125: 1.0,
    TIER_1_COMPACT_VAN: 1.0,
    TIER_2A_BOX_3T5: 1.0,
    TIER_2B_REEFER_DUAL: 1.0,
  });
}

export function createZeroDepotReputationRecord(): Readonly<Record<EastTaiwanDepotId, number>> {
  return Object.freeze({
    HUALIEN_MEILUN: 0,
    JIAN_ZHONGZHENG: 0,
    GUANGFU_SUGAR: 0,
    RUISUI_STATION: 0,
    YULI_ZHONGSHAN: 0,
    CHISHANG_FUXING: 0,
    CHENGGONG_HARBOR: 0,
  });
}

export function createDefaultCareerPayloadV1(): CareerSavePayloadV1 {
  return Object.freeze({
    odometerKm: 0,
    walletNtd: 1200,
    activeDepotId: 'HUALIEN_MEILUN',
    activeVehicleTier: 'TIER_0_SCOOTER_125',
    unlockedVehicleTiers: Object.freeze(['TIER_0_SCOOTER_125'] as const),
    vehicleConditionByTier: createFullTierUnitRecord(),
    hubReputation: createZeroDepotReputationRecord(),
    completedRouteBadges: Object.freeze([] as const),
    completedShiftCount: 0,
    onboardingCompleted: false,
  });
}

export function createDefaultCareerPayloadV2(): CareerSavePayloadV2 {
  return migrateCareerV1ToV2(createDefaultCareerPayloadV1());
}

export function migrateCareerV1ToV2(v1Payload: CareerSavePayloadV1): CareerSavePayloadV2 {
  const clonedCondition: Record<FleetVehicleTier, number> = {
    TIER_0_SCOOTER_125: v1Payload.vehicleConditionByTier.TIER_0_SCOOTER_125,
    TIER_1_COMPACT_VAN: v1Payload.vehicleConditionByTier.TIER_1_COMPACT_VAN,
    TIER_2A_BOX_3T5: v1Payload.vehicleConditionByTier.TIER_2A_BOX_3T5,
    TIER_2B_REEFER_DUAL: v1Payload.vehicleConditionByTier.TIER_2B_REEFER_DUAL,
  };
  const clonedReputation: Record<EastTaiwanDepotId, number> = {
    HUALIEN_MEILUN: v1Payload.hubReputation.HUALIEN_MEILUN,
    JIAN_ZHONGZHENG: v1Payload.hubReputation.JIAN_ZHONGZHENG,
    GUANGFU_SUGAR: v1Payload.hubReputation.GUANGFU_SUGAR,
    RUISUI_STATION: v1Payload.hubReputation.RUISUI_STATION,
    YULI_ZHONGSHAN: v1Payload.hubReputation.YULI_ZHONGSHAN,
    CHISHANG_FUXING: v1Payload.hubReputation.CHISHANG_FUXING,
    CHENGGONG_HARBOR: v1Payload.hubReputation.CHENGGONG_HARBOR,
  };
  return Object.freeze({
    odometerKm: v1Payload.odometerKm,
    walletNtd: v1Payload.walletNtd,
    activeDepotId: v1Payload.activeDepotId,
    activeVehicleTier: v1Payload.activeVehicleTier,
    unlockedVehicleTiers: Object.freeze(Array.from(v1Payload.unlockedVehicleTiers)),
    vehicleConditionByTier: Object.freeze(clonedCondition),
    hubReputation: Object.freeze(clonedReputation),
    completedRouteBadges: Object.freeze(Array.from(v1Payload.completedRouteBadges)),
    completedShiftCount: v1Payload.completedShiftCount,
    onboardingCompleted: v1Payload.onboardingCompleted,
    fuelByTier01: createFullTierUnitRecord(),
    tireTreadByTier01: createFullTierUnitRecord(),
    brakePadByTier01: createFullTierUnitRecord(),
    ownedUpgradeIds: Object.freeze([] as const),
    discoveredLandmarkIds: Object.freeze([] as const),
    controlsSettings: Object.freeze({
      steeringDeadzone: DEFAULT_CONTROLS_CALIBRATION.steeringDeadzone,
      vibrationStrength: DEFAULT_CONTROLS_CALIBRATION.vibrationStrength,
      cockpitFovDeg: DEFAULT_CONTROLS_CALIBRATION.cockpitFovDeg,
    }),
  });
}

export function serializeCareerV1Envelope(
  payload: CareerSavePayloadV1,
  savedAtIso: string,
): string {
  const safeIso = typeof savedAtIso === 'string' && savedAtIso.length > 0
    ? savedAtIso
    : FALLBACK_ISO_TIMESTAMP;
  const checksumHex = computeFnv1a32Hex(canonicalJsonStringify(payload));
  const envelope: CareerSaveEnvelopeV1 = {
    schemaVersion: CAREER_V1_SCHEMA_VERSION,
    storageKey: CAREER_V1_STORAGE_KEY,
    savedAtIso: safeIso,
    checksumHex,
    payload,
  };
  return JSON.stringify(envelope);
}

export function serializeCareerV2Envelope(
  payload: CareerSavePayloadV2,
  savedAtIso: string,
): string {
  const safeIso = typeof savedAtIso === 'string' && savedAtIso.length > 0
    ? savedAtIso
    : FALLBACK_ISO_TIMESTAMP;
  const checksumHex = computeFnv1a32Hex(canonicalJsonStringify(payload));
  const envelope: CareerSaveEnvelopeV2 = {
    schemaVersion: CAREER_V2_SCHEMA_VERSION,
    storageKey: CAREER_V2_STORAGE_KEY,
    savedAtIso: safeIso,
    checksumHex,
    payload,
  };
  return JSON.stringify(envelope);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFleetVehicleTier(value: unknown): value is FleetVehicleTier {
  return (
    typeof value === 'string' &&
    (FLEET_VEHICLE_TIERS as readonly string[]).includes(value)
  );
}

function isEastTaiwanDepotId(value: unknown): value is EastTaiwanDepotId {
  return (
    typeof value === 'string' &&
    (EAST_TAIWAN_DEPOT_IDS as readonly string[]).includes(value)
  );
}

function isCourierUpgradeId(value: unknown): value is CourierUpgradeId {
  return (
    typeof value === 'string' &&
    (COURIER_UPGRADE_IDS as readonly string[]).includes(value)
  );
}

function isDiscoveryLandmarkId(value: unknown): value is DiscoveryLandmarkId {
  return (
    typeof value === 'string' &&
    (DISCOVERY_LANDMARK_IDS as readonly string[]).includes(value)
  );
}

function validateTierRangeRecord(
  raw: unknown,
  minVal: number,
  maxVal: number,
): { readonly ok: true; readonly record: Readonly<Record<FleetVehicleTier, number>> } | { readonly ok: false; readonly reason: string } {
  if (!isPlainRecord(raw)) {
    return { ok: false, reason: 'invalid_tier_map' };
  }
  const keys = Object.keys(raw);
  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i];
    if (!isFleetVehicleTier(k)) {
      return { ok: false, reason: 'unknown_vehicle_tier' };
    }
  }
  const result: Record<string, number> = {};
  for (let i = 0; i < FLEET_VEHICLE_TIERS.length; i += 1) {
    const tier = FLEET_VEHICLE_TIERS[i];
    if (tier === undefined) {
      continue;
    }
    const val = raw[tier];
    if (typeof val !== 'number' || !Number.isFinite(val) || val < minVal || val > maxVal) {
      return { ok: false, reason: `tier_value_out_of_range:${tier}` };
    }
    result[tier] = val;
  }
  return {
    ok: true,
    record: Object.freeze(result as Record<FleetVehicleTier, number>),
  };
}

function validateDepotReputationRecord(
  raw: unknown,
): { readonly ok: true; readonly record: Readonly<Record<EastTaiwanDepotId, number>> } | { readonly ok: false; readonly reason: string } {
  if (!isPlainRecord(raw)) {
    return { ok: false, reason: 'invalid_hub_reputation_map' };
  }
  const keys = Object.keys(raw);
  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i];
    if (!isEastTaiwanDepotId(k)) {
      return { ok: false, reason: 'unknown_depot_id' };
    }
  }
  const result: Record<string, number> = {};
  for (let i = 0; i < EAST_TAIWAN_DEPOT_IDS.length; i += 1) {
    const depot = EAST_TAIWAN_DEPOT_IDS[i];
    if (depot === undefined) {
      continue;
    }
    const val = raw[depot];
    if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > 100000) {
      return { ok: false, reason: `hub_reputation_out_of_range:${depot}` };
    }
    result[depot] = val;
  }
  return {
    ok: true,
    record: Object.freeze(result as Record<EastTaiwanDepotId, number>),
  };
}

function validateBaseV1Payload(
  raw: unknown,
): { readonly ok: true; readonly payload: CareerSavePayloadV1 } | { readonly ok: false; readonly reason: string } {
  if (!isPlainRecord(raw)) {
    return { ok: false, reason: 'payload_not_object' };
  }
  const odometerKm = raw['odometerKm'];
  if (typeof odometerKm !== 'number' || !Number.isFinite(odometerKm) || odometerKm < 0) {
    return { ok: false, reason: 'invalid_odometer_km' };
  }
  const walletNtd = raw['walletNtd'];
  if (typeof walletNtd !== 'number' || !Number.isFinite(walletNtd) || walletNtd < 0) {
    return { ok: false, reason: 'invalid_wallet_ntd' };
  }
  const activeDepotId = raw['activeDepotId'];
  if (!isEastTaiwanDepotId(activeDepotId)) {
    return { ok: false, reason: 'unknown_active_depot_id' };
  }
  const activeVehicleTier = raw['activeVehicleTier'];
  if (!isFleetVehicleTier(activeVehicleTier)) {
    return { ok: false, reason: 'unknown_vehicle_tier' };
  }
  const rawUnlocked = raw['unlockedVehicleTiers'];
  if (!Array.isArray(rawUnlocked) || rawUnlocked.length === 0) {
    return { ok: false, reason: 'invalid_unlocked_tiers' };
  }
  const unlockedTiers: FleetVehicleTier[] = [];
  for (let i = 0; i < rawUnlocked.length; i += 1) {
    const item = rawUnlocked[i];
    if (!isFleetVehicleTier(item)) {
      return { ok: false, reason: 'unknown_vehicle_tier' };
    }
    unlockedTiers.push(item);
  }
  if (!unlockedTiers.includes(activeVehicleTier)) {
    return { ok: false, reason: 'active_tier_not_unlocked' };
  }
  const conditionCheck = validateTierRangeRecord(raw['vehicleConditionByTier'], 0, 100);
  if (!conditionCheck.ok) {
    return conditionCheck;
  }
  const repCheck = validateDepotReputationRecord(raw['hubReputation']);
  if (!repCheck.ok) {
    return repCheck;
  }
  const rawBadges = raw['completedRouteBadges'];
  if (!Array.isArray(rawBadges)) {
    return { ok: false, reason: 'invalid_route_badges' };
  }
  const badges: string[] = [];
  for (let i = 0; i < rawBadges.length; i += 1) {
    const b = rawBadges[i];
    if (typeof b !== 'string') {
      return { ok: false, reason: 'invalid_route_badge_entry' };
    }
    badges.push(b);
  }
  const completedShiftCount = raw['completedShiftCount'];
  if (
    typeof completedShiftCount !== 'number' ||
    !Number.isFinite(completedShiftCount) ||
    !Number.isInteger(completedShiftCount) ||
    completedShiftCount < 0
  ) {
    return { ok: false, reason: 'invalid_completed_shift_count' };
  }
  const onboardingCompleted = raw['onboardingCompleted'];
  if (typeof onboardingCompleted !== 'boolean') {
    return { ok: false, reason: 'invalid_onboarding_completed' };
  }
  return {
    ok: true,
    payload: Object.freeze({
      odometerKm,
      walletNtd,
      activeDepotId,
      activeVehicleTier,
      unlockedVehicleTiers: Object.freeze(unlockedTiers),
      vehicleConditionByTier: conditionCheck.record,
      hubReputation: repCheck.record,
      completedRouteBadges: Object.freeze(badges),
      completedShiftCount,
      onboardingCompleted,
    }),
  };
}

function buildRecoveredV2Result(reason: string, savedAtIso?: string): DeserializeCareerV2Result {
  const safeIso = typeof savedAtIso === 'string' && savedAtIso.length > 0
    ? savedAtIso
    : FALLBACK_ISO_TIMESTAMP;
  const payload = createDefaultCareerPayloadV2();
  const checksumHex = computeFnv1a32Hex(canonicalJsonStringify(payload));
  const envelope: CareerSaveEnvelopeV2 = Object.freeze({
    schemaVersion: CAREER_V2_SCHEMA_VERSION,
    storageKey: CAREER_V2_STORAGE_KEY,
    savedAtIso: safeIso,
    checksumHex,
    payload,
  });
  return Object.freeze({
    status: 'recovered_corrupt',
    reason,
    envelope,
    payload,
  });
}

export function deserializeCareerV2Envelope(
  rawJson: string,
  fallbackIso?: string,
): DeserializeCareerV2Result {
  if (typeof rawJson !== 'string' || rawJson.trim().length === 0) {
    return buildRecoveredV2Result('empty_or_non_string_json', fallbackIso);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return buildRecoveredV2Result('malformed_json', fallbackIso);
  }
  if (!isPlainRecord(parsed)) {
    return buildRecoveredV2Result('envelope_not_object', fallbackIso);
  }
  if (parsed['schemaVersion'] !== CAREER_V2_SCHEMA_VERSION) {
    return buildRecoveredV2Result('unsupported_schema_version', fallbackIso);
  }
  if (parsed['storageKey'] !== CAREER_V2_STORAGE_KEY) {
    return buildRecoveredV2Result('invalid_storage_key', fallbackIso);
  }
  const savedAtIso = parsed['savedAtIso'];
  if (typeof savedAtIso !== 'string' || savedAtIso.length === 0) {
    return buildRecoveredV2Result('invalid_saved_at_iso', fallbackIso);
  }
  const checksumHex = parsed['checksumHex'];
  if (typeof checksumHex !== 'string' || !/^[0-9a-fA-F]{8}$/.test(checksumHex)) {
    return buildRecoveredV2Result('invalid_checksum_format', fallbackIso);
  }
  const rawPayload = parsed['payload'];
  const baseCheck = validateBaseV1Payload(rawPayload);
  if (!baseCheck.ok) {
    return buildRecoveredV2Result(baseCheck.reason, fallbackIso);
  }
  if (!isPlainRecord(rawPayload)) {
    return buildRecoveredV2Result('payload_not_object', fallbackIso);
  }
  const fuelCheck = validateTierRangeRecord(rawPayload['fuelByTier01'], 0, 1);
  if (!fuelCheck.ok) {
    return buildRecoveredV2Result(`fuel:${fuelCheck.reason}`, fallbackIso);
  }
  const treadCheck = validateTierRangeRecord(rawPayload['tireTreadByTier01'], 0, 1);
  if (!treadCheck.ok) {
    return buildRecoveredV2Result(`tire_tread:${treadCheck.reason}`, fallbackIso);
  }
  const brakeCheck = validateTierRangeRecord(rawPayload['brakePadByTier01'], 0, 1);
  if (!brakeCheck.ok) {
    return buildRecoveredV2Result(`brake_pad:${brakeCheck.reason}`, fallbackIso);
  }

  const rawUpgrades = rawPayload['ownedUpgradeIds'];
  if (!Array.isArray(rawUpgrades)) {
    return buildRecoveredV2Result('invalid_owned_upgrades', fallbackIso);
  }
  const ownedUpgradeIds: CourierUpgradeId[] = [];
  for (let i = 0; i < rawUpgrades.length; i += 1) {
    const u = rawUpgrades[i];
    if (!isCourierUpgradeId(u)) {
      return buildRecoveredV2Result('unknown_upgrade_id', fallbackIso);
    }
    if (!ownedUpgradeIds.includes(u)) {
      ownedUpgradeIds.push(u);
    }
  }

  const rawLandmarks = rawPayload['discoveredLandmarkIds'];
  if (!Array.isArray(rawLandmarks)) {
    return buildRecoveredV2Result('invalid_discovered_landmarks', fallbackIso);
  }
  const discoveredLandmarkIds: DiscoveryLandmarkId[] = [];
  for (let i = 0; i < rawLandmarks.length; i += 1) {
    const lm = rawLandmarks[i];
    if (!isDiscoveryLandmarkId(lm)) {
      return buildRecoveredV2Result('unknown_landmark_id', fallbackIso);
    }
    if (!discoveredLandmarkIds.includes(lm)) {
      discoveredLandmarkIds.push(lm);
    }
  }

  const rawControls = rawPayload['controlsSettings'];
  if (!isPlainRecord(rawControls)) {
    return buildRecoveredV2Result('invalid_controls_settings', fallbackIso);
  }
  const steeringDeadzone = rawControls['steeringDeadzone'];
  const vibrationStrength = rawControls['vibrationStrength'];
  const cockpitFovDeg = rawControls['cockpitFovDeg'];
  if (
    typeof steeringDeadzone !== 'number' ||
    !Number.isFinite(steeringDeadzone) ||
    steeringDeadzone < 0.02 ||
    steeringDeadzone > 0.25
  ) {
    return buildRecoveredV2Result('steering_deadzone_out_of_range', fallbackIso);
  }
  if (
    typeof vibrationStrength !== 'number' ||
    !Number.isFinite(vibrationStrength) ||
    vibrationStrength < 0 ||
    vibrationStrength > 1
  ) {
    return buildRecoveredV2Result('vibration_strength_out_of_range', fallbackIso);
  }
  if (
    typeof cockpitFovDeg !== 'number' ||
    !Number.isFinite(cockpitFovDeg) ||
    cockpitFovDeg < 58 ||
    cockpitFovDeg > 75
  ) {
    return buildRecoveredV2Result('cockpit_fov_out_of_range', fallbackIso);
  }

  const canonicalStr = canonicalJsonStringify(rawPayload);
  const rawStr = JSON.stringify(rawPayload);
  const expectedCanonicalChecksum = computeFnv1a32Hex(canonicalStr);
  const expectedRawChecksum = computeFnv1a32Hex(rawStr);
  const normalizedChecksum = checksumHex.toLowerCase();
  if (
    normalizedChecksum !== expectedCanonicalChecksum &&
    normalizedChecksum !== expectedRawChecksum
  ) {
    return buildRecoveredV2Result('checksum_mismatch', fallbackIso);
  }

  const validPayload: CareerSavePayloadV2 = Object.freeze({
    odometerKm: baseCheck.payload.odometerKm,
    walletNtd: baseCheck.payload.walletNtd,
    activeDepotId: baseCheck.payload.activeDepotId,
    activeVehicleTier: baseCheck.payload.activeVehicleTier,
    unlockedVehicleTiers: baseCheck.payload.unlockedVehicleTiers,
    vehicleConditionByTier: baseCheck.payload.vehicleConditionByTier,
    hubReputation: baseCheck.payload.hubReputation,
    completedRouteBadges: baseCheck.payload.completedRouteBadges,
    completedShiftCount: baseCheck.payload.completedShiftCount,
    onboardingCompleted: baseCheck.payload.onboardingCompleted,
    fuelByTier01: fuelCheck.record,
    tireTreadByTier01: treadCheck.record,
    brakePadByTier01: brakeCheck.record,
    ownedUpgradeIds: Object.freeze(ownedUpgradeIds),
    discoveredLandmarkIds: Object.freeze(discoveredLandmarkIds),
    controlsSettings: Object.freeze({
      steeringDeadzone,
      vibrationStrength,
      cockpitFovDeg,
    }),
  });

  const envelope: CareerSaveEnvelopeV2 = Object.freeze({
    schemaVersion: CAREER_V2_SCHEMA_VERSION,
    storageKey: CAREER_V2_STORAGE_KEY,
    savedAtIso,
    checksumHex: normalizedChecksum,
    payload: validPayload,
  });

  return Object.freeze({
    status: 'ok',
    envelope,
    payload: validPayload,
  });
}

function parseAndValidateV1Envelope(
  rawJson: string,
): { readonly ok: true; readonly payload: CareerSavePayloadV1 } | { readonly ok: false; readonly reason: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, reason: 'v1_malformed_json' };
  }
  if (!isPlainRecord(parsed)) {
    return { ok: false, reason: 'v1_envelope_not_object' };
  }
  if (parsed['schemaVersion'] !== CAREER_V1_SCHEMA_VERSION) {
    return { ok: false, reason: 'v1_invalid_schema_version' };
  }
  if (parsed['storageKey'] !== CAREER_V1_STORAGE_KEY) {
    return { ok: false, reason: 'v1_invalid_storage_key' };
  }
  const savedAtIso = parsed['savedAtIso'];
  if (typeof savedAtIso !== 'string' || savedAtIso.length === 0) {
    return { ok: false, reason: 'v1_invalid_saved_at_iso' };
  }
  const checksumHex = parsed['checksumHex'];
  if (typeof checksumHex !== 'string' || !/^[0-9a-fA-F]{8}$/.test(checksumHex)) {
    return { ok: false, reason: 'v1_invalid_checksum_format' };
  }
  const rawPayload = parsed['payload'];
  const baseCheck = validateBaseV1Payload(rawPayload);
  if (!baseCheck.ok) {
    return { ok: false, reason: `v1_${baseCheck.reason}` };
  }
  const canonicalStr = canonicalJsonStringify(rawPayload);
  const rawStr = JSON.stringify(rawPayload);
  const normalized = checksumHex.toLowerCase();
  const validDigests = [
    computeFnv1a32Hex(canonicalStr),
    computeFnv1a32Hex(rawStr),
    computeCodeUnitFnv1a32Hex(canonicalStr),
    computeCodeUnitFnv1a32Hex(rawStr),
  ];
  if (!validDigests.includes(normalized)) {
    return { ok: false, reason: 'v1_checksum_mismatch' };
  }
  return { ok: true, payload: baseCheck.payload };
}

function safeWriteStorage(storage: KeyValueStorageLike, key: string, value: string): void {
  try {
    storage.setItem(key, value);
  } catch {
    // Quota or read-only storage failure ignored to keep load non-throwing.
  }
}

export function loadCareerV2WithV1Migration(
  storage: KeyValueStorageLike,
  nowIso: string,
): LoadCareerV2Result {
  const safeIso = typeof nowIso === 'string' && nowIso.length > 0
    ? nowIso
    : FALLBACK_ISO_TIMESTAMP;

  let rawV2: string | null = null;
  try {
    rawV2 = storage.getItem(CAREER_V2_STORAGE_KEY);
  } catch {
    rawV2 = null;
  }

  if (rawV2 !== null) {
    const v2Result = deserializeCareerV2Envelope(rawV2, safeIso);
    if (v2Result.status === 'ok') {
      return Object.freeze({
        status: 'loaded_v2',
        migratedFromV1: false,
        envelope: v2Result.envelope,
        payload: v2Result.payload,
      });
    }
    safeWriteStorage(
      storage,
      CAREER_V2_STORAGE_KEY,
      serializeCareerV2Envelope(v2Result.payload, safeIso),
    );
    return Object.freeze({
      status: 'recovered_corrupt',
      migratedFromV1: false,
      reason: v2Result.reason,
      envelope: v2Result.envelope,
      payload: v2Result.payload,
    });
  }

  let rawV1: string | null = null;
  try {
    rawV1 = storage.getItem(CAREER_V1_STORAGE_KEY);
  } catch {
    rawV1 = null;
  }

  if (rawV1 !== null) {
    const v1Check = parseAndValidateV1Envelope(rawV1);
    if (v1Check.ok) {
      const migratedPayload = migrateCareerV1ToV2(v1Check.payload);
      const serialized = serializeCareerV2Envelope(migratedPayload, safeIso);
      safeWriteStorage(storage, CAREER_V2_STORAGE_KEY, serialized);
      const checksumHex = computeFnv1a32Hex(canonicalJsonStringify(migratedPayload));
      const envelope: CareerSaveEnvelopeV2 = Object.freeze({
        schemaVersion: CAREER_V2_SCHEMA_VERSION,
        storageKey: CAREER_V2_STORAGE_KEY,
        savedAtIso: safeIso,
        checksumHex,
        payload: migratedPayload,
      });
      return Object.freeze({
        status: 'migrated_from_v1',
        migratedFromV1: true,
        envelope,
        payload: migratedPayload,
      });
    }
    const recovered = buildRecoveredV2Result(v1Check.reason, safeIso);
    safeWriteStorage(
      storage,
      CAREER_V2_STORAGE_KEY,
      serializeCareerV2Envelope(recovered.payload, safeIso),
    );
    return Object.freeze({
      status: 'recovered_corrupt',
      migratedFromV1: false,
      reason: v1Check.reason,
      envelope: recovered.envelope,
      payload: recovered.payload,
    });
  }

  const freshPayload = createDefaultCareerPayloadV2();
  const serializedFresh = serializeCareerV2Envelope(freshPayload, safeIso);
  safeWriteStorage(storage, CAREER_V2_STORAGE_KEY, serializedFresh);
  const checksumHex = computeFnv1a32Hex(canonicalJsonStringify(freshPayload));
  const freshEnvelope: CareerSaveEnvelopeV2 = Object.freeze({
    schemaVersion: CAREER_V2_SCHEMA_VERSION,
    storageKey: CAREER_V2_STORAGE_KEY,
    savedAtIso: safeIso,
    checksumHex,
    payload: freshPayload,
  });
  return Object.freeze({
    status: 'created_fresh',
    migratedFromV1: false,
    envelope: freshEnvelope,
    payload: freshPayload,
  });
}
