import {
  CAREER_SCHEMA_VERSION,
  CAREER_STORAGE_KEY,
  DEFAULT_STARTER_ODOMETER_KM,
  EAST_TAIWAN_DEPOT_IDS,
  FLEET_VEHICLE_TIERS,
  type CareerLoadResult,
  type CareerSaveEnvelopeV1,
  type CareerSavePayloadV1,
  type EastTaiwanDepotId,
  type FleetVehicleTier,
  type KeyValueStorageLike,
  type ShiftSettlementDelta,
} from './contracts.ts';

const FNV1A_32_OFFSET_BASIS = 0x811c9dc5;
const FNV1A_32_PRIME = 0x01000193;
const DEFAULT_STARTER_WALLET_NTD = 15000;

function encodeUtf8Bytes(input: string): readonly number[] {
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i += 1) {
    const codePoint = input.codePointAt(i);
    if (codePoint === undefined) {
      continue;
    }
    if (codePoint > 0xffff) {
      i += 1;
    }
    if (codePoint <= 0x7f) {
      bytes.push(codePoint);
    } else if (codePoint <= 0x7ff) {
      bytes.push(0xc0 | (codePoint >> 6), 0x80 | (codePoint & 0x3f));
    } else if (codePoint <= 0xffff) {
      bytes.push(
        0xe0 | (codePoint >> 12),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f),
      );
    } else {
      bytes.push(
        0xf0 | (codePoint >> 18),
        0x80 | ((codePoint >> 12) & 0x3f),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f),
      );
    }
  }
  return bytes;
}

export function computeFnv1a32Hex(input: string): string {
  const utf8 = encodeUtf8Bytes(input);
  let hash = FNV1A_32_OFFSET_BASIS >>> 0;
  for (const byte of utf8) {
    hash ^= byte & 0xff;
    hash = Math.imul(hash, FNV1A_32_PRIME) >>> 0;
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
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

function clamp(v: number, lo: number, hi: number): number {
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

export function createDefaultCareerPayload(): CareerSavePayloadV1 {
  const hubReputation: Record<EastTaiwanDepotId, number> = {
    HUALIEN_MEILUN: 10,
    JIAN_ZHONGZHENG: 5,
    GUANGFU_SUGAR: 0,
    RUISUI_STATION: 0,
    YULI_ZHONGSHAN: 0,
    CHISHANG_FUXING: 0,
    CHENGGONG_HARBOR: 0,
  };

  const vehicleConditionByTier: Record<FleetVehicleTier, number> = {
    TIER_0_SCOOTER_125: 100,
    TIER_1_COMPACT_VAN: 100,
    TIER_2A_BOX_3T5: 100,
    TIER_2B_REEFER_DUAL: 100,
  };

  return Object.freeze({
    odometerKm: DEFAULT_STARTER_ODOMETER_KM,
    walletNtd: DEFAULT_STARTER_WALLET_NTD,
    activeDepotId: 'HUALIEN_MEILUN',
    activeVehicleTier: 'TIER_1_COMPACT_VAN',
    unlockedVehicleTiers: Object.freeze([
      'TIER_0_SCOOTER_125',
      'TIER_1_COMPACT_VAN',
    ] as const),
    vehicleConditionByTier: Object.freeze(vehicleConditionByTier),
    hubReputation: Object.freeze(hubReputation),
    completedRouteBadges: Object.freeze([] as const),
    completedShiftCount: 0,
    onboardingCompleted: false,
  });
}

function canonicalizePayloadForChecksum(payload: CareerSavePayloadV1): string {
  const orderedCondition: Record<string, number> = {};
  for (const tier of FLEET_VEHICLE_TIERS) {
    orderedCondition[tier] = payload.vehicleConditionByTier[tier];
  }
  const orderedReputation: Record<string, number> = {};
  for (const depot of EAST_TAIWAN_DEPOT_IDS) {
    orderedReputation[depot] = payload.hubReputation[depot];
  }
  const canonicalObj = {
    schemaVersion: CAREER_SCHEMA_VERSION,
    storageKey: CAREER_STORAGE_KEY,
    odometerKm: payload.odometerKm,
    walletNtd: payload.walletNtd,
    activeDepotId: payload.activeDepotId,
    activeVehicleTier: payload.activeVehicleTier,
    unlockedVehicleTiers: payload.unlockedVehicleTiers.slice(),
    vehicleConditionByTier: orderedCondition,
    hubReputation: orderedReputation,
    completedRouteBadges: payload.completedRouteBadges.slice(),
    completedShiftCount: payload.completedShiftCount,
    onboardingCompleted: payload.onboardingCompleted,
  };
  return JSON.stringify(canonicalObj);
}

export function buildCareerEnvelope(
  payload: CareerSavePayloadV1,
  savedAtIso: string,
): CareerSaveEnvelopeV1 {
  const checksumHex = computeFnv1a32Hex(canonicalizePayloadForChecksum(payload));
  return Object.freeze({
    schemaVersion: CAREER_SCHEMA_VERSION,
    storageKey: CAREER_STORAGE_KEY,
    savedAtIso,
    checksumHex,
    payload,
  });
}

export function serializeCareerEnvelope(
  payload: CareerSavePayloadV1,
  savedAtIso: string,
): string {
  const envelope = buildCareerEnvelope(payload, savedAtIso);
  return JSON.stringify(envelope);
}

function recoverCorrupt(reason: string): CareerLoadResult {
  return Object.freeze({
    status: 'recovered_corrupt',
    payload: createDefaultCareerPayload(),
    envelope: null,
    reason,
  });
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

export function deserializeCareerEnvelope(rawJson: unknown): CareerLoadResult {
  if (typeof rawJson !== 'string' || rawJson.trim().length === 0) {
    return recoverCorrupt('malformed_json:empty_or_non_string');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return recoverCorrupt('malformed_json:parse_error');
  }

  if (!isPlainRecord(parsed)) {
    return recoverCorrupt('invalid_envelope:not_object');
  }

  if (parsed['schemaVersion'] !== CAREER_SCHEMA_VERSION) {
    return recoverCorrupt('schema_version_mismatch');
  }

  if (parsed['storageKey'] !== CAREER_STORAGE_KEY) {
    return recoverCorrupt('storage_key_mismatch');
  }

  const savedAtIso = parsed['savedAtIso'];
  const checksumHex = parsed['checksumHex'];
  if (
    typeof savedAtIso !== 'string' ||
    savedAtIso.trim().length === 0 ||
    typeof checksumHex !== 'string' ||
    !/^[0-9a-f]{8}$/.test(checksumHex)
  ) {
    return recoverCorrupt('invalid_envelope_metadata');
  }

  const rawPayload = parsed['payload'];
  if (!isPlainRecord(rawPayload)) {
    return recoverCorrupt('invalid_payload:not_object');
  }

  const odometerKm = rawPayload['odometerKm'];
  if (
    typeof odometerKm !== 'number' ||
    !Number.isFinite(odometerKm) ||
    odometerKm < 0 ||
    odometerKm > 10_000_000
  ) {
    return recoverCorrupt('invalid_numeric_field:odometerKm');
  }

  const walletNtd = rawPayload['walletNtd'];
  if (
    typeof walletNtd !== 'number' ||
    !Number.isFinite(walletNtd) ||
    walletNtd < 0 ||
    walletNtd > 1_000_000_000
  ) {
    return recoverCorrupt('invalid_numeric_field:walletNtd');
  }

  const completedShiftCount = rawPayload['completedShiftCount'];
  if (
    typeof completedShiftCount !== 'number' ||
    !Number.isFinite(completedShiftCount) ||
    !Number.isInteger(completedShiftCount) ||
    completedShiftCount < 0
  ) {
    return recoverCorrupt('invalid_numeric_field:completedShiftCount');
  }

  const onboardingCompleted = rawPayload['onboardingCompleted'];
  if (typeof onboardingCompleted !== 'boolean') {
    return recoverCorrupt('invalid_boolean_field:onboardingCompleted');
  }

  const activeDepotId = rawPayload['activeDepotId'];
  if (!isEastTaiwanDepotId(activeDepotId)) {
    return recoverCorrupt('invalid_depot_id');
  }

  const activeVehicleTier = rawPayload['activeVehicleTier'];
  if (!isFleetVehicleTier(activeVehicleTier)) {
    return recoverCorrupt('unknown_vehicle_tier:activeVehicleTier');
  }

  const rawUnlocked = rawPayload['unlockedVehicleTiers'];
  if (!Array.isArray(rawUnlocked) || rawUnlocked.length === 0) {
    return recoverCorrupt('invalid_unlocked_tiers:empty_or_not_array');
  }

  const unlockedList: FleetVehicleTier[] = [];
  for (const item of rawUnlocked) {
    if (!isFleetVehicleTier(item)) {
      return recoverCorrupt('unknown_vehicle_tier:unlockedVehicleTiers');
    }
    if (!unlockedList.includes(item)) {
      unlockedList.push(item);
    }
  }
  if (!unlockedList.includes(activeVehicleTier)) {
    return recoverCorrupt('active_tier_not_unlocked');
  }

  const rawCondition = rawPayload['vehicleConditionByTier'];
  if (!isPlainRecord(rawCondition)) {
    return recoverCorrupt('invalid_vehicle_condition_map');
  }
  const conditionMap = {} as Record<FleetVehicleTier, number>;
  for (const tier of FLEET_VEHICLE_TIERS) {
    const condVal = rawCondition[tier];
    if (
      typeof condVal !== 'number' ||
      !Number.isFinite(condVal) ||
      condVal < 0 ||
      condVal > 100
    ) {
      return recoverCorrupt(`invalid_vehicle_condition:${tier}`);
    }
    conditionMap[tier] = condVal;
  }

  const rawReputation = rawPayload['hubReputation'];
  if (!isPlainRecord(rawReputation)) {
    return recoverCorrupt('invalid_hub_reputation_map');
  }
  const reputationMap = {} as Record<EastTaiwanDepotId, number>;
  for (const depot of EAST_TAIWAN_DEPOT_IDS) {
    const repVal = rawReputation[depot];
    if (
      typeof repVal !== 'number' ||
      !Number.isFinite(repVal) ||
      repVal < 0 ||
      repVal > 1000
    ) {
      return recoverCorrupt(`invalid_hub_reputation:${depot}`);
    }
    reputationMap[depot] = repVal;
  }

  const rawBadges = rawPayload['completedRouteBadges'];
  if (!Array.isArray(rawBadges)) {
    return recoverCorrupt('invalid_route_badges');
  }
  for (const badge of rawBadges) {
    if (typeof badge !== 'string' || badge.trim().length === 0) {
      return recoverCorrupt('invalid_route_badge_entry');
    }
  }

  const exactUnlockedOrder: FleetVehicleTier[] = rawUnlocked.filter(
    (item, idx): item is FleetVehicleTier =>
      isFleetVehicleTier(item) && rawUnlocked.indexOf(item) === idx,
  );
  const exactBadgeOrder: string[] = rawBadges.filter(
    (b, idx): b is string =>
      typeof b === 'string' && rawBadges.indexOf(b) === idx,
  );

  const validatedPayload: CareerSavePayloadV1 = Object.freeze({
    odometerKm,
    walletNtd,
    activeDepotId,
    activeVehicleTier,
    unlockedVehicleTiers: Object.freeze(exactUnlockedOrder),
    vehicleConditionByTier: Object.freeze(conditionMap),
    hubReputation: Object.freeze(reputationMap),
    completedRouteBadges: Object.freeze(exactBadgeOrder),
    completedShiftCount,
    onboardingCompleted,
  });

  const expectedChecksum = computeFnv1a32Hex(
    canonicalizePayloadForChecksum(validatedPayload),
  );
  if (expectedChecksum !== checksumHex) {
    return recoverCorrupt('checksum_mismatch');
  }

  const validatedEnvelope: CareerSaveEnvelopeV1 = Object.freeze({
    schemaVersion: CAREER_SCHEMA_VERSION,
    storageKey: CAREER_STORAGE_KEY,
    savedAtIso,
    checksumHex,
    payload: validatedPayload,
  });

  return Object.freeze({
    status: 'ok',
    payload: validatedPayload,
    envelope: validatedEnvelope,
    reason: null,
  });
}

export function applyShiftSettlementToCareer(
  payload: CareerSavePayloadV1,
  delta: ShiftSettlementDelta,
): CareerSavePayloadV1 {
  const safeDistanceKm =
    Number.isFinite(delta.drivenDistanceKm) && delta.drivenDistanceKm > 0
      ? delta.drivenDistanceKm
      : 0;
  const safePayoutNtd = Number.isFinite(delta.netPayoutNtd)
    ? delta.netPayoutNtd
    : 0;
  const safeRepairCostNtd =
    delta.repairCostNtd !== undefined &&
    Number.isFinite(delta.repairCostNtd) &&
    delta.repairCostNtd > 0
      ? delta.repairCostNtd
      : 0;
  const safeRepDelta = Number.isFinite(delta.reputationDelta)
    ? delta.reputationDelta
    : 0;

  const nextOdometerKm = round3(payload.odometerKm + safeDistanceKm);
  const nextWalletNtd = Math.max(
    0,
    Math.round(payload.walletNtd + safePayoutNtd - safeRepairCostNtd),
  );

  const nextHubReputation = {} as Record<EastTaiwanDepotId, number>;
  for (const depot of EAST_TAIWAN_DEPOT_IDS) {
    nextHubReputation[depot] = payload.hubReputation[depot];
  }
  if (isEastTaiwanDepotId(delta.depotId)) {
    nextHubReputation[delta.depotId] = Math.round(
      clamp(nextHubReputation[delta.depotId] + safeRepDelta, 0, 1000),
    );
  }

  const unlockedSet = new Set<FleetVehicleTier>(payload.unlockedVehicleTiers);
  if (delta.unlockVehicleTiers) {
    for (const tier of delta.unlockVehicleTiers) {
      if (isFleetVehicleTier(tier)) {
        unlockedSet.add(tier);
      }
    }
  }
  const nextUnlockedTiers: FleetVehicleTier[] = FLEET_VEHICLE_TIERS.filter(
    (tier) => unlockedSet.has(tier),
  );

  const nextCondition = {} as Record<FleetVehicleTier, number>;
  for (const tier of FLEET_VEHICLE_TIERS) {
    nextCondition[tier] = payload.vehicleConditionByTier[tier];
  }
  if (delta.wearDeltaByTier) {
    for (const tier of FLEET_VEHICLE_TIERS) {
      const wearDelta = delta.wearDeltaByTier[tier];
      if (wearDelta !== undefined && Number.isFinite(wearDelta)) {
        nextCondition[tier] = round3(clamp(nextCondition[tier] + wearDelta, 0, 100));
      }
    }
  }
  if (delta.repairedConditionByTier) {
    for (const tier of FLEET_VEHICLE_TIERS) {
      const repairedVal = delta.repairedConditionByTier[tier];
      if (repairedVal !== undefined && Number.isFinite(repairedVal)) {
        nextCondition[tier] = round3(clamp(repairedVal, 0, 100));
      }
    }
  }

  const nextBadges = payload.completedRouteBadges.slice();
  if (delta.earnedRouteBadgeIds) {
    for (const badgeId of delta.earnedRouteBadgeIds) {
      const trimmed = badgeId.trim();
      if (trimmed.length > 0 && !nextBadges.includes(trimmed)) {
        nextBadges.push(trimmed);
      }
    }
  }

  const nextActiveTier =
    delta.activeVehicleTier && nextUnlockedTiers.includes(delta.activeVehicleTier)
      ? delta.activeVehicleTier
      : payload.activeVehicleTier;

  const nextActiveDepot = isEastTaiwanDepotId(delta.depotId)
    ? delta.depotId
    : payload.activeDepotId;

  return Object.freeze({
    odometerKm: nextOdometerKm,
    walletNtd: nextWalletNtd,
    activeDepotId: nextActiveDepot,
    activeVehicleTier: nextActiveTier,
    unlockedVehicleTiers: Object.freeze(nextUnlockedTiers),
    vehicleConditionByTier: Object.freeze(nextCondition),
    hubReputation: Object.freeze(nextHubReputation),
    completedRouteBadges: Object.freeze(nextBadges),
    completedShiftCount: payload.completedShiftCount + 1,
    onboardingCompleted:
      payload.onboardingCompleted || Boolean(delta.markOnboardingCompleted),
  });
}

export function saveCareerToStorage(
  storage: KeyValueStorageLike,
  payload: CareerSavePayloadV1,
  savedAtIso: string,
): CareerSaveEnvelopeV1 {
  const envelope = buildCareerEnvelope(payload, savedAtIso);
  storage.setItem(CAREER_STORAGE_KEY, JSON.stringify(envelope));
  return envelope;
}

export function loadCareerFromStorage(
  storage: KeyValueStorageLike,
): CareerLoadResult {
  let raw: string | null = null;
  try {
    raw = storage.getItem(CAREER_STORAGE_KEY);
  } catch {
    return recoverCorrupt('storage_read_error');
  }

  if (raw === null) {
    return Object.freeze({
      status: 'empty_default',
      payload: createDefaultCareerPayload(),
      envelope: null,
      reason: null,
    });
  }

  return deserializeCareerEnvelope(raw);
}
