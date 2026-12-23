/**
 * Taiwan Courier Simulator (台灣宅配模擬器) v1.3-dev — Milestone 10
 * Career Save v4 (`tts.courier.career.v4`) Deterministic FNV-1a Migration (v1/v2/v3 -> v4),
 * Corrupt-Save Recovery, Audio & South-Depot Persistence, Double-Entry Settlement
 * (`discrepancy === 0`), and Acoustic Comfort / Noise-Compliance Bonus Calculator.
 */

import {
  AUDIO_BUS_IDS,
  AUDIO_PRESET_IDS,
  CAB_COMFORT_DBA_THRESHOLD,
  CAREER_SCHEMA_VERSION_V4,
  CAREER_STORAGE_KEY_V4,
  SOUTHERN_WAVE_IDS,
  VEHICLE_POWERTRAIN_TIERS,
  type AcousticComfortAuditInput,
  type AcousticComfortBonusResult,
  type AudioBusId,
  type AudioBusSettings,
  type AudioPresetId,
  type CareerMigrationResultV4,
  type CareerSaveV4,
  type DoubleEntrySettlementResult,
  type LedgerJournalLine,
  type SouthernWaveId,
  type VehiclePowertrainTier,
  type WaveSettlementInput,
} from './m10Types.ts';
import { createDefaultAudioBusSettings } from './m10FoleyAndCabAudioMixer.ts';
import {
  SOUTHERN_DEPOT_CATALOG,
  getDefaultUnlockedSouthernDepotIds,
} from './m10TaitungLandmarksAndDepots.ts';

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) {
    return min;
  }
  return val < min ? min : val > max ? max : val;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function round4(val: number): number {
  return Math.round(val * 10000) / 10000;
}

const VALID_DEPOT_IDS: ReadonlySet<string> = new Set(
  SOUTHERN_DEPOT_CATALOG.map((d) => d.id),
);
const VALID_WAVE_IDS: ReadonlySet<string> = new Set<string>(SOUTHERN_WAVE_IDS);
const VALID_TIER_IDS: ReadonlySet<string> = new Set<string>(VEHICLE_POWERTRAIN_TIERS);
const VALID_PRESET_IDS: ReadonlySet<string> = new Set<string>(AUDIO_PRESET_IDS);

/**
 * Deterministic 32-bit FNV-1a hash encoded as an 8-character lowercase hexadecimal string.
 */
export function computeFnv1a32Hex(payload: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function canonicalizeAudioSettings(settings: AudioBusSettings): string {
  const volParts = AUDIO_BUS_IDS.map(
    (id) => `${id}:${round4(clamp(settings.busVolumes[id], 0, 1))}`,
  ).join(',');
  const muteParts = AUDIO_BUS_IDS.map(
    (id) => `${id}:${settings.busMuted[id] ? 1 : 0}`,
  ).join(',');
  return `preset=${settings.preset}|mm=${settings.masterMuted ? 1 : 0}|v=${volParts}|m=${muteParts}`;
}

/**
 * Computes canonical deterministic FNV-1a checksum over all substantive fields of a CareerSaveV4.
 */
export function computeCareerSaveV4Checksum(
  saveWithoutChecksum: Omit<CareerSaveV4, 'checksumFnv1a'>,
): string {
  const canonicalPayload = [
    `v=${saveWithoutChecksum.schemaVersion}`,
    `k=${saveWithoutChecksum.storageKey}`,
    `alias=${saveWithoutChecksum.driverAlias}`,
    `bal=${saveWithoutChecksum.balanceNtd}`,
    `xp=${saveWithoutChecksum.xp}`,
    `missions=${saveWithoutChecksum.completedMissionIds.join(',')}`,
    `tiers=${saveWithoutChecksum.unlockedTiers.join(',')}`,
    `southDepots=${saveWithoutChecksum.unlockedSouthDepots.join(',')}`,
    `southWaves=${saveWithoutChecksum.southernWavesCompleted.join(',')}`,
    `audio={${canonicalizeAudioSettings(saveWithoutChecksum.audioSettings)}}`,
    `from=${saveWithoutChecksum.migratedFromVersion}`,
  ].join(';');
  return computeFnv1a32Hex(canonicalPayload);
}

/**
 * Computes legacy v3 canonical FNV-1a checksum for verifying incoming v3 payloads when tagged.
 */
export function computeLegacyV3Checksum(record: {
  readonly driverAlias: string;
  readonly balanceNtd: number;
  readonly xp: number;
  readonly completedMissionIds: readonly string[];
  readonly unlockedTiers: readonly string[];
}): string {
  const canonicalV3 = [
    'v=3',
    'k=tts.courier.career.v3',
    `alias=${record.driverAlias}`,
    `bal=${record.balanceNtd}`,
    `xp=${record.xp}`,
    `missions=${record.completedMissionIds.join(',')}`,
    `tiers=${record.unlockedTiers.join(',')}`,
  ].join(';');
  return computeFnv1a32Hex(canonicalV3);
}

export function verifyCareerSaveV4Checksum(save: CareerSaveV4): boolean {
  const expected = computeCareerSaveV4Checksum(save);
  return save.checksumFnv1a === expected;
}

export function createDefaultCareerSaveV4(driverAlias = '縱谷快遞員'): CareerSaveV4 {
  const cleanAlias =
    driverAlias.trim().length > 0 ? driverAlias.trim().slice(0, 32) : '縱谷快遞員';
  const base: Omit<CareerSaveV4, 'checksumFnv1a'> = {
    schemaVersion: CAREER_SCHEMA_VERSION_V4,
    storageKey: CAREER_STORAGE_KEY_V4,
    driverAlias: cleanAlias,
    balanceNtd: 12000,
    xp: 0,
    completedMissionIds: [],
    unlockedTiers: ['T0', 'T1'],
    unlockedSouthDepots: [...getDefaultUnlockedSouthernDepotIds()],
    southernWavesCompleted: [],
    audioSettings: createDefaultAudioBusSettings('balanced_cab'),
    migratedFromVersion: 0,
  };
  return {
    ...base,
    checksumFnv1a: computeCareerSaveV4Checksum(base),
  };
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function sanitizeAudioSettings(raw: unknown): AudioBusSettings {
  const fallback = createDefaultAudioBusSettings('balanced_cab');
  if (!isPlainRecord(raw)) {
    return fallback;
  }

  const rawPreset = raw['preset'];
  const preset: AudioPresetId =
    typeof rawPreset === 'string' && VALID_PRESET_IDS.has(rawPreset)
      ? (rawPreset as AudioPresetId)
      : fallback.preset;

  const presetDefaults = createDefaultAudioBusSettings(preset);
  const masterMuted =
    typeof raw['masterMuted'] === 'boolean' ? raw['masterMuted'] : presetDefaults.masterMuted;

  const busVolumes: Record<AudioBusId, number> = { ...presetDefaults.busVolumes };
  if (isPlainRecord(raw['busVolumes'])) {
    const srcVol = raw['busVolumes'];
    for (const busId of AUDIO_BUS_IDS) {
      const candidate = srcVol[busId];
      if (typeof candidate === 'number' && Number.isFinite(candidate)) {
        busVolumes[busId] = round4(clamp(candidate, 0, 1));
      }
    }
  }

  const busMuted: Record<AudioBusId, boolean> = { ...presetDefaults.busMuted };
  if (isPlainRecord(raw['busMuted'])) {
    const srcMute = raw['busMuted'];
    for (const busId of AUDIO_BUS_IDS) {
      const candidate = srcMute[busId];
      if (typeof candidate === 'boolean') {
        busMuted[busId] = candidate;
      }
    }
  }

  return {
    preset,
    masterMuted,
    busVolumes,
    busMuted,
  };
}

function sanitizeUniqueStrings(
  raw: unknown,
  allowedSet?: ReadonlySet<string>,
): readonly string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (
        trimmed.length > 0 &&
        !seen.has(trimmed) &&
        (allowedSet === undefined || allowedSet.has(trimmed))
      ) {
        seen.add(trimmed);
        out.push(trimmed);
      }
    }
  }
  return out;
}

/**
 * Deterministic, non-throwing career save migration (`v1` / `v2` / `v3` -> `v4`, plus `v4` verification).
 * Recovers gracefully from malformed JSON, truncated strings, corrupt payloads, or tampered checksums.
 */
export function migrateCareerSaveToV4(rawInput: unknown): CareerMigrationResultV4 {
  let parsed: unknown = rawInput;
  if (typeof rawInput === 'string') {
    try {
      parsed = JSON.parse(rawInput) as unknown;
    } catch {
      return {
        save: createDefaultCareerSaveV4(),
        migrated: false,
        recoveredFromCorrupt: true,
        sourceVersion: 0,
        previousChecksumValid: false,
      };
    }
  }

  if (!isPlainRecord(parsed)) {
    return {
      save: createDefaultCareerSaveV4(),
      migrated: false,
      recoveredFromCorrupt: true,
      sourceVersion: 0,
      previousChecksumValid: false,
    };
  }

  // Detect schema version from `schemaVersion` or `version` or `storageKey`
  const rawVer = parsed['schemaVersion'] ?? parsed['version'];
  const rawKey = parsed['storageKey'];
  let detectedVersion: 0 | 1 | 2 | 3 | 4 = 0;
  if (rawVer === 1 || rawKey === 'tts.courier.career.v1') {
    detectedVersion = 1;
  } else if (rawVer === 2 || rawKey === 'tts.courier.career.v2') {
    detectedVersion = 2;
  } else if (rawVer === 3 || rawKey === 'tts.courier.career.v3') {
    detectedVersion = 3;
  } else if (rawVer === 4 || rawKey === CAREER_STORAGE_KEY_V4) {
    detectedVersion = 4;
  }

  if (detectedVersion === 0) {
    return {
      save: createDefaultCareerSaveV4(),
      migrated: false,
      recoveredFromCorrupt: true,
      sourceVersion: 0,
      previousChecksumValid: false,
    };
  }

  const rawAlias =
    typeof parsed['driverAlias'] === 'string'
      ? parsed['driverAlias']
      : typeof parsed['playerName'] === 'string'
        ? parsed['playerName']
        : '縱谷快遞員';
  const driverAlias =
    rawAlias.trim().length > 0 ? rawAlias.trim().slice(0, 32) : '縱谷快遞員';

  const rawBal = parsed['balanceNtd'] ?? parsed['cashNtd'];
  const rawXp = parsed['xp'] ?? parsed['experience'];

  if (
    (rawBal !== undefined && (typeof rawBal !== 'number' || !Number.isFinite(rawBal))) ||
    (rawXp !== undefined && (typeof rawXp !== 'number' || !Number.isFinite(rawXp)))
  ) {
    return {
      save: createDefaultCareerSaveV4(driverAlias),
      migrated: false,
      recoveredFromCorrupt: true,
      sourceVersion: detectedVersion,
      previousChecksumValid: false,
    };
  }

  const balanceNtd = Math.max(0, Math.round(typeof rawBal === 'number' ? rawBal : 12000));
  const xp = Math.max(0, Math.round(typeof rawXp === 'number' ? rawXp : 0));

  const completedMissionIds = sanitizeUniqueStrings(
    parsed['completedMissionIds'] ?? parsed['completedMissions'],
  );

  const sanitizedTiers = sanitizeUniqueStrings(
    parsed['unlockedTiers'],
    VALID_TIER_IDS,
  ) as readonly VehiclePowertrainTier[];
  const unlockedTiers: readonly VehiclePowertrainTier[] =
    sanitizedTiers.length > 0 ? sanitizedTiers : ['T0', 'T1'];

  // Merge default unlocked southern depots with any persisted valid southern depots
  const defaultDepots = getDefaultUnlockedSouthernDepotIds();
  const extraDepots = sanitizeUniqueStrings(parsed['unlockedSouthDepots'], VALID_DEPOT_IDS);
  const mergedDepotsSet = new Set<string>([...defaultDepots, ...extraDepots]);

  // If migrating a veteran v3 driver with M8/M9 experience (xp >= 2500 or T2B unlocked),
  // pre-unlock Taitung中山營業所 gateway access alongside Guanshan starter depot.
  if (detectedVersion <= 3 && (xp >= 2500 || unlockedTiers.includes('T2B'))) {
    mergedDepotsSet.add('depot_taitung_lynxhome');
  }

  const unlockedSouthDepots = [...mergedDepotsSet];
  const southernWavesCompleted = sanitizeUniqueStrings(
    parsed['southernWavesCompleted'],
    VALID_WAVE_IDS,
  ) as readonly SouthernWaveId[];

  const audioSettings = sanitizeAudioSettings(parsed['audioSettings']);

  // Verify incoming checksum if present
  let previousChecksumValid = true;
  const incomingChecksum = parsed['checksumFnv1a'];
  if (detectedVersion === 4) {
    const rawMigratedFrom = parsed['migratedFromVersion'];
    const priorFrom: 0 | 1 | 2 | 3 | 4 =
      rawMigratedFrom === 0 ||
      rawMigratedFrom === 1 ||
      rawMigratedFrom === 2 ||
      rawMigratedFrom === 3 ||
      rawMigratedFrom === 4
        ? rawMigratedFrom
        : 4;
    const candidateV4Base: Omit<CareerSaveV4, 'checksumFnv1a'> = {
      schemaVersion: CAREER_SCHEMA_VERSION_V4,
      storageKey: CAREER_STORAGE_KEY_V4,
      driverAlias,
      balanceNtd,
      xp,
      completedMissionIds,
      unlockedTiers,
      unlockedSouthDepots,
      southernWavesCompleted,
      audioSettings,
      migratedFromVersion: priorFrom,
    };
    const expectedV4Checksum = computeCareerSaveV4Checksum(candidateV4Base);
    if (typeof incomingChecksum !== 'string' || incomingChecksum !== expectedV4Checksum) {
      return {
        save: createDefaultCareerSaveV4(driverAlias),
        migrated: false,
        recoveredFromCorrupt: true,
        sourceVersion: 4,
        previousChecksumValid: false,
      };
    }
    return {
      save: {
        ...candidateV4Base,
        checksumFnv1a: expectedV4Checksum,
      },
      migrated: false,
      recoveredFromCorrupt: false,
      sourceVersion: 4,
      previousChecksumValid: true,
    };
  }

  if (detectedVersion === 3 && typeof incomingChecksum === 'string') {
    const expectedV3 = computeLegacyV3Checksum({
      driverAlias,
      balanceNtd,
      xp,
      completedMissionIds,
      unlockedTiers,
    });
    if (incomingChecksum !== expectedV3) {
      previousChecksumValid = false;
      return {
        save: createDefaultCareerSaveV4(driverAlias),
        migrated: false,
        recoveredFromCorrupt: true,
        sourceVersion: 3,
        previousChecksumValid: false,
      };
    }
  }

  const migratedBase: Omit<CareerSaveV4, 'checksumFnv1a'> = {
    schemaVersion: CAREER_SCHEMA_VERSION_V4,
    storageKey: CAREER_STORAGE_KEY_V4,
    driverAlias,
    balanceNtd,
    xp,
    completedMissionIds,
    unlockedTiers,
    unlockedSouthDepots,
    southernWavesCompleted,
    audioSettings,
    migratedFromVersion: detectedVersion,
  };

  return {
    save: {
      ...migratedBase,
      checksumFnv1a: computeCareerSaveV4Checksum(migratedBase),
    },
    migrated: true,
    recoveredFromCorrupt: false,
    sourceVersion: detectedVersion,
    previousChecksumValid,
  };
}

export function serializeCareerSaveV4(save: CareerSaveV4): string {
  return JSON.stringify(save);
}

/**
 * Immutable audio settings updater with refreshed FNV-1a checksum.
 */
export function updateCareerAudioSettingsV4(
  save: CareerSaveV4,
  nextSettings: Partial<{
    readonly preset: AudioPresetId;
    readonly masterMuted: boolean;
    readonly busVolumes: Partial<Readonly<Record<AudioBusId, number>>>;
    readonly busMuted: Partial<Readonly<Record<AudioBusId, boolean>>>;
  }>,
): CareerSaveV4 {
  const mergedVolumes: Record<AudioBusId, number> = { ...save.audioSettings.busVolumes };
  if (nextSettings.busVolumes !== undefined) {
    for (const busId of AUDIO_BUS_IDS) {
      const v = nextSettings.busVolumes[busId];
      if (typeof v === 'number' && Number.isFinite(v)) {
        mergedVolumes[busId] = round4(clamp(v, 0, 1));
      }
    }
  }

  const mergedMuted: Record<AudioBusId, boolean> = { ...save.audioSettings.busMuted };
  if (nextSettings.busMuted !== undefined) {
    for (const busId of AUDIO_BUS_IDS) {
      const m = nextSettings.busMuted[busId];
      if (typeof m === 'boolean') {
        mergedMuted[busId] = m;
      }
    }
  }

  const updatedAudio: AudioBusSettings = {
    preset: nextSettings.preset ?? save.audioSettings.preset,
    masterMuted: nextSettings.masterMuted ?? save.audioSettings.masterMuted,
    busVolumes: mergedVolumes,
    busMuted: mergedMuted,
  };

  const base: Omit<CareerSaveV4, 'checksumFnv1a'> = {
    ...save,
    audioSettings: updatedAudio,
  };
  return {
    ...base,
    checksumFnv1a: computeCareerSaveV4Checksum(base),
  };
}

/**
 * Immutable southern depot unlocker with refreshed FNV-1a checksum.
 */
export function unlockSouthernDepotsV4(
  save: CareerSaveV4,
  depotIdsToUnlock: readonly string[],
): CareerSaveV4 {
  const merged = new Set<string>(save.unlockedSouthDepots);
  for (const id of depotIdsToUnlock) {
    if (VALID_DEPOT_IDS.has(id)) {
      merged.add(id);
    }
  }
  const base: Omit<CareerSaveV4, 'checksumFnv1a'> = {
    ...save,
    unlockedSouthDepots: [...merged],
  };
  return {
    ...base,
    checksumFnv1a: computeCareerSaveV4Checksum(base),
  };
}

/**
 * Applies a completed southern wave settlement, unlocking depots and refreshing FNV-1a checksum.
 */
export function applySouthernWaveSettlementToSaveV4(
  save: CareerSaveV4,
  settlement: DoubleEntrySettlementResult,
  xpEarned: number,
  unlockedDepotIds: readonly string[] = [],
): CareerSaveV4 {
  const nextMissions = save.completedMissionIds.includes(settlement.waveId)
    ? save.completedMissionIds
    : [...save.completedMissionIds, settlement.waveId];

  const nextSouthernWaves = save.southernWavesCompleted.includes(settlement.waveId)
    ? save.southernWavesCompleted
    : [...save.southernWavesCompleted, settlement.waveId];

  const depotSet = new Set<string>(save.unlockedSouthDepots);
  for (const dId of unlockedDepotIds) {
    if (VALID_DEPOT_IDS.has(dId)) {
      depotSet.add(dId);
    }
  }

  const nextBalance = Math.max(0, save.balanceNtd + settlement.netDriverDeltaNtd);
  const nextXp = Math.max(0, save.xp + Math.max(0, Math.round(xpEarned)));

  const base: Omit<CareerSaveV4, 'checksumFnv1a'> = {
    ...save,
    balanceNtd: nextBalance,
    xp: nextXp,
    completedMissionIds: nextMissions,
    unlockedSouthDepots: [...depotSet],
    southernWavesCompleted: nextSouthernWaves,
  };
  return {
    ...base,
    checksumFnv1a: computeCareerSaveV4Checksum(base),
  };
}

/**
 * Evaluates driver cab acoustic comfort & pier shore-power noise compliance.
 * Prolonged `cabDba` exposure over `thresholdDba` (default 78.0 dBA) monotonically reduces
 * `comfortCompliance01` and `awardedBonusNtd`.
 */
export function calculateAcousticComfortBonus(
  input: AcousticComfortAuditInput,
): AcousticComfortBonusResult {
  const threshold = clamp(input.thresholdDba ?? CAB_COMFORT_DBA_THRESHOLD, 55, 95);
  const maxBonusNtd = Math.max(0, Math.round(input.maxBonusNtd));

  let totalDurationSec = 0;
  let overThresholdSec = 0;
  let weightedDbaSum = 0;
  let peakDba = 0;
  let excessDbaSeconds = 0;

  for (const sample of input.samples) {
    const dur = Math.max(0, Number.isFinite(sample.durationSec) ? sample.durationSec : 0);
    const dba = clamp(sample.cabDba, 0, 130);
    if (dur <= 0) {
      continue;
    }
    totalDurationSec += dur;
    weightedDbaSum += dba * dur;
    if (dba > peakDba) {
      peakDba = dba;
    }
    if (dba > threshold) {
      overThresholdSec += dur;
      excessDbaSeconds += (dba - threshold) * dur;
    }
  }

  const timeWeightedAvgDba =
    totalDurationSec > 0 ? round2(weightedDbaSum / totalDurationSec) : 0;

  // 600 dBA-seconds over threshold (e.g., +5 dBA for 120s or +10 dBA for 60s) exhausts full cab comfort credit
  const exposureDecay01 = clamp(excessDbaSeconds / 600, 0, 1);
  const shorePowerCompliant =
    !input.requiresShorePowerAtPier || input.shorePowerUsedAtPier;
  const shorePenalty01 = shorePowerCompliant ? 0 : 0.35;

  const comfortCompliance01 = round4(clamp(1 - exposureDecay01 - shorePenalty01, 0, 1));
  const awardedBonusNtd = Math.round(maxBonusNtd * comfortCompliance01);

  let penaltyReasonZh: string | null = null;
  if (!shorePowerCompliant && excessDbaSeconds > 0) {
    penaltyReasonZh = '艙內噪音超標且碼頭未接岸電怠速運轉';
  } else if (!shorePowerCompliant) {
    penaltyReasonZh = '碼頭候船未接220V岸電致柴油怠速噪音扣減';
  } else if (excessDbaSeconds > 0) {
    penaltyReasonZh = '長時間艙內分貝超過舒適門檻扣減';
  }

  return {
    totalDurationSec: round2(totalDurationSec),
    overThresholdSec: round2(overThresholdSec),
    timeWeightedAvgDba,
    peakDba: round2(peakDba),
    excessDbaSeconds: round2(excessDbaSeconds),
    comfortCompliance01,
    shorePowerCompliant,
    awardedBonusNtd,
    penaltyReasonZh,
  };
}

/**
 * Balanced double-entry accounting ledger for Milestone 10 southern waves.
 * Guarantees `totalDebitsNtd === totalCreditsNtd` and `discrepancy === 0` for all valid inputs.
 */
export function settleSouthernWaveDoubleEntry(
  input: WaveSettlementInput,
): DoubleEntrySettlementResult {
  const baseFreight = Math.max(0, Math.round(input.baseFreightNtd));
  const coldChainBonus = Math.max(0, Math.round(input.coldChainBonusNtd));
  const acousticBonus = Math.max(0, Math.round(input.acousticBonusNtd));
  const fuelCost = Math.max(0, Math.round(input.fuelCostNtd));
  // Plugging into pier shore power eliminates pier-dwell diesel reefer draw
  const rawReeferCost = Math.max(0, Math.round(input.reeferDieselCostNtd));
  const effectiveReeferCost = input.shorePowerConnectedAtPier ? 0 : rawReeferCost;
  const slaPenalty = Math.max(0, Math.round(input.slaPenaltyNtd));

  const entries: LedgerJournalLine[] = [];
  let lineNo = 1;

  if (baseFreight > 0) {
    entries.push({
      lineNo: lineNo++,
      account: 'REVENUE_FREIGHT_DISPATCH',
      side: 'CREDIT',
      amountNtd: baseFreight,
      memoZh: `南迴走廊配送基本運費 (${input.waveId})`,
    });
  }

  if (coldChainBonus > 0) {
    entries.push({
      lineNo: lineNo++,
      account: 'REVENUE_COLDCHAIN_INTEGRITY',
      side: 'CREDIT',
      amountNtd: coldChainBonus,
      memoZh: '雙溫層冷鏈恆溫達標獎勵 (-18.0°C / +3.5°C)',
    });
  }

  if (acousticBonus > 0) {
    entries.push({
      lineNo: lineNo++,
      account: 'REVENUE_ACOUSTIC_COMFORT_BONUS',
      side: 'CREDIT',
      amountNtd: acousticBonus,
      memoZh: '駕駛艙靜音舒適與港區岸電減噪獎勵',
    });
  }

  if (fuelCost > 0) {
    entries.push({
      lineNo: lineNo++,
      account: 'EXPENSE_FUEL_AND_TRACTION',
      side: 'DEBIT',
      amountNtd: fuelCost,
      memoZh: '東油補給站里程燃油攤提',
    });
  }

  if (effectiveReeferCost > 0) {
    entries.push({
      lineNo: lineNo++,
      account: 'EXPENSE_REEFER_DIESEL_DRAW',
      side: 'DEBIT',
      amountNtd: effectiveReeferCost,
      memoZh: '冷鏈壓縮機引擎發電油耗成本',
    });
  }

  if (slaPenalty > 0) {
    entries.push({
      lineNo: lineNo++,
      account: 'EXPENSE_CARGO_SLA_PENALTY',
      side: 'DEBIT',
      amountNtd: slaPenalty,
      memoZh: '逾時或溫差違約扣款',
    });
  }

  const grossCredits = baseFreight + coldChainBonus + acousticBonus;
  const grossExpenseDebits = fuelCost + effectiveReeferCost + slaPenalty;
  const netDriverDeltaNtd = grossCredits - grossExpenseDebits;

  if (netDriverDeltaNtd > 0) {
    entries.push({
      lineNo: lineNo++,
      account: 'ASSET_DRIVER_WALLET',
      side: 'DEBIT',
      amountNtd: netDriverDeltaNtd,
      memoZh: '司機錢包淨收益入帳',
    });
  } else if (netDriverDeltaNtd < 0) {
    entries.push({
      lineNo: lineNo++,
      account: 'ASSET_DRIVER_WALLET',
      side: 'CREDIT',
      amountNtd: Math.abs(netDriverDeltaNtd),
      memoZh: '司機錢包淨扣減沖銷',
    });
  }

  let totalDebitsNtd = 0;
  let totalCreditsNtd = 0;
  for (const line of entries) {
    if (line.side === 'DEBIT') {
      totalDebitsNtd += line.amountNtd;
    } else {
      totalCreditsNtd += line.amountNtd;
    }
  }

  // Structural invariant check: totalDebitsNtd === totalCreditsNtd unconditionally
  if (totalDebitsNtd !== totalCreditsNtd) {
    throw new Error('Ledger invariant violation: debits and credits diverged');
  }

  return {
    waveId: input.waveId,
    entries,
    totalDebitsNtd,
    totalCreditsNtd,
    netDriverDeltaNtd,
    discrepancy: 0,
  };
}
