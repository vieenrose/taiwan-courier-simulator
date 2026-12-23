// Copyright (c) 2026 Luigi LIU. Licensed under POSL-NC-1.0.
// Taiwan Courier Simulator (台灣宅配模擬器) v1.4-dev — Career v5 Migration & Balanced Double-Entry Ledger.

import {
  APPROVED_PARODY_BRAND_IDS,
  CAOPU_TUNNEL_SPEED_LIMIT_KMH,
  CAREER_SCHEMA_VERSION_V5,
  CAREER_STORAGE_KEY_V1,
  CAREER_STORAGE_KEY_V2,
  CAREER_STORAGE_KEY_V3,
  CAREER_STORAGE_KEY_V4,
  CAREER_STORAGE_KEY_V5,
  COURIER_VEHICLE_TIER_IDS,
  DAILY_MEDAL_IDS,
  GAMEPAD_PROFILE_IDS,
  HAPTIC_MIN_RATE_LIMIT_MS,
  SOUTH_LINK_WAVE_IDS,
} from './m11Types.ts';

import {
  clampUnit01,
  DEFAULT_HAPTICS_USER_SETTINGS,
} from './m11GamepadHapticsEngine.ts';

import {
  fnv1aHex8,
  getSouthLinkWaveById,
  isValidDailySeedDateIso,
} from './m11SouthLinkMissionsAndDailySeed.ts';

import type {
  ApprovedParodyBrandId,
  CareerAudioSettingsV4Compat,
  CareerMigrationResultV5,
  CareerSaveV5,
  CourierVehicleTierId,
  DailyChallengeBestRecord,
  DailyMedalId,
  GamepadProfileId,
  HapticsUserSettings,
  LedgerPostingLine,
  SouthLinkSettlementInput,
  SouthLinkSettlementReceipt,
  SouthLinkWaveId,
} from './m11Types.ts';

export const DEFAULT_CAREER_AUDIO_SETTINGS_V4: CareerAudioSettingsV4Compat = {
  masterGain01: 0.85,
  engineGain01: 0.8,
  foleyGain01: 0.9,
  ambientGain01: 0.75,
  cabinWindowOpen01: 0.25,
} as const;

const MEDAL_RANK: Readonly<Record<DailyMedalId, number>> = {
  gold: 4,
  silver: 3,
  bronze: 2,
  completed: 1,
} as const;

type CareerSaveV5PayloadWithoutChecksum = Omit<CareerSaveV5, 'checksumHex'>;

export function computeCareerSaveV5ChecksumHex(
  payload: CareerSaveV5PayloadWithoutChecksum,
): string {
  const sortedDates = Object.keys(payload.dailyChallengeBestRecords).sort();
  const serializedDaily = sortedDates
    .map((k) => {
      const r = payload.dailyChallengeBestRecords[k];
      if (r === undefined) {
        return '';
      }
      return `${r.dateIso}:${r.seedHex}:${r.bestMedal}:${r.bestElapsedSeconds}:${r.bestBonusNtd}:${r.ecoGoalMet ? 1 : 0}:${r.acousticGoalMet ? 1 : 0}`;
    })
    .join(';');

  const canonical = [
    payload.storageKey,
    String(payload.schemaVersion),
    payload.driverNameZh,
    payload.carrierBrandId,
    String(payload.balanceNtd),
    String(payload.totalXp),
    payload.ownedVehicleTiers.join(','),
    [
      payload.audioSettings.masterGain01,
      payload.audioSettings.engineGain01,
      payload.audioSettings.foleyGain01,
      payload.audioSettings.ambientGain01,
      payload.audioSettings.cabinWindowOpen01,
    ].join(','),
    [
      payload.hapticsSettings.enabled ? '1' : '0',
      payload.hapticsSettings.profileId,
      payload.hapticsSettings.masterIntensity01,
      payload.hapticsSettings.roadAndWeatherGain01,
      payload.hapticsSettings.foleyCueGain01,
      payload.hapticsSettings.adaptiveTriggersEnabled ? '1' : '0',
      payload.hapticsSettings.minUpdateIntervalMs,
    ].join(','),
    [...payload.unlockedSouthLinkDepots].sort().join(','),
    [...payload.southLinkWavesCompleted].sort().join(','),
    [...payload.legacyCompletedWaveIds].sort().join(','),
    serializedDaily,
    String(payload.photoGalleryCount),
  ].join('|');

  return fnv1aHex8(canonical);
}

function stampCareerSaveV5(payload: CareerSaveV5PayloadWithoutChecksum): CareerSaveV5 {
  return {
    ...payload,
    checksumHex: computeCareerSaveV5ChecksumHex(payload),
  };
}

export function verifyCareerSaveV5Checksum(save: CareerSaveV5): boolean {
  const expected = computeCareerSaveV5ChecksumHex(save);
  return save.checksumHex === expected;
}

export function createDefaultCareerSaveV5(): CareerSaveV5 {
  return stampCareerSaveV5({
    storageKey: CAREER_STORAGE_KEY_V5,
    schemaVersion: CAREER_SCHEMA_VERSION_V5,
    driverNameZh: '南迴宅配駕駛員',
    carrierBrandId: 'lynxhome',
    balanceNtd: 15000,
    totalXp: 0,
    ownedVehicleTiers: ['T0', 'T1'],
    audioSettings: { ...DEFAULT_CAREER_AUDIO_SETTINGS_V4 },
    hapticsSettings: { ...DEFAULT_HAPTICS_USER_SETTINGS },
    unlockedSouthLinkDepots: ['depot_taimali_lynxhome'],
    southLinkWavesCompleted: [],
    legacyCompletedWaveIds: [],
    dailyChallengeBestRecords: {},
    photoGalleryCount: 0,
  });
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function sanitizeNonNegInt(raw: unknown, fallback: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return fallback;
  }
  return Math.max(0, Math.round(raw));
}

function sanitizeAudioSettings(raw: unknown): CareerAudioSettingsV4Compat {
  if (!isPlainRecord(raw)) {
    return { ...DEFAULT_CAREER_AUDIO_SETTINGS_V4 };
  }
  return {
    masterGain01:
      typeof raw['masterGain01'] === 'number'
        ? clampUnit01(raw['masterGain01'])
        : DEFAULT_CAREER_AUDIO_SETTINGS_V4.masterGain01,
    engineGain01:
      typeof raw['engineGain01'] === 'number'
        ? clampUnit01(raw['engineGain01'])
        : DEFAULT_CAREER_AUDIO_SETTINGS_V4.engineGain01,
    foleyGain01:
      typeof raw['foleyGain01'] === 'number'
        ? clampUnit01(raw['foleyGain01'])
        : DEFAULT_CAREER_AUDIO_SETTINGS_V4.foleyGain01,
    ambientGain01:
      typeof raw['ambientGain01'] === 'number'
        ? clampUnit01(raw['ambientGain01'])
        : DEFAULT_CAREER_AUDIO_SETTINGS_V4.ambientGain01,
    cabinWindowOpen01:
      typeof raw['cabinWindowOpen01'] === 'number'
        ? clampUnit01(raw['cabinWindowOpen01'])
        : DEFAULT_CAREER_AUDIO_SETTINGS_V4.cabinWindowOpen01,
  };
}

function sanitizeHapticsSettings(raw: unknown): HapticsUserSettings {
  if (!isPlainRecord(raw)) {
    return { ...DEFAULT_HAPTICS_USER_SETTINGS };
  }
  const rawProfile = raw['profileId'];
  const profileId: GamepadProfileId =
    typeof rawProfile === 'string' &&
    (GAMEPAD_PROFILE_IDS as readonly string[]).includes(rawProfile)
      ? (rawProfile as GamepadProfileId)
      : DEFAULT_HAPTICS_USER_SETTINGS.profileId;

  const minUpdateIntervalMs =
    typeof raw['minUpdateIntervalMs'] === 'number' && Number.isFinite(raw['minUpdateIntervalMs'])
      ? Math.max(8, Math.min(250, Math.round(raw['minUpdateIntervalMs'])))
      : HAPTIC_MIN_RATE_LIMIT_MS;

  return {
    enabled:
      typeof raw['enabled'] === 'boolean'
        ? raw['enabled']
        : DEFAULT_HAPTICS_USER_SETTINGS.enabled,
    profileId,
    masterIntensity01:
      typeof raw['masterIntensity01'] === 'number'
        ? clampUnit01(raw['masterIntensity01'])
        : DEFAULT_HAPTICS_USER_SETTINGS.masterIntensity01,
    roadAndWeatherGain01:
      typeof raw['roadAndWeatherGain01'] === 'number'
        ? clampUnit01(raw['roadAndWeatherGain01'])
        : DEFAULT_HAPTICS_USER_SETTINGS.roadAndWeatherGain01,
    foleyCueGain01:
      typeof raw['foleyCueGain01'] === 'number'
        ? clampUnit01(raw['foleyCueGain01'])
        : DEFAULT_HAPTICS_USER_SETTINGS.foleyCueGain01,
    adaptiveTriggersEnabled:
      typeof raw['adaptiveTriggersEnabled'] === 'boolean'
        ? raw['adaptiveTriggersEnabled']
        : DEFAULT_HAPTICS_USER_SETTINGS.adaptiveTriggersEnabled,
    minUpdateIntervalMs,
  };
}

function sanitizeDailyRecords(
  raw: unknown,
): Readonly<Record<string, DailyChallengeBestRecord>> {
  if (!isPlainRecord(raw)) {
    return {};
  }
  const out: Record<string, DailyChallengeBestRecord> = {};
  for (const [key, entry] of Object.entries(raw)) {
    if (!isValidDailySeedDateIso(key) || !isPlainRecord(entry)) {
      continue;
    }
    const rawMedal = entry['bestMedal'];
    if (
      typeof rawMedal !== 'string' ||
      !(DAILY_MEDAL_IDS as readonly string[]).includes(rawMedal)
    ) {
      continue;
    }
    const bestElapsedSeconds = sanitizeNonNegInt(entry['bestElapsedSeconds'], 0);
    if (bestElapsedSeconds <= 0) {
      continue;
    }
    out[key] = {
      dateIso: key,
      seedHex: typeof entry['seedHex'] === 'string' ? entry['seedHex'] : fnv1aHex8(key),
      bestElapsedSeconds,
      bestMedal: rawMedal as DailyMedalId,
      bestBonusNtd: sanitizeNonNegInt(entry['bestBonusNtd'], 0),
      ecoGoalMet: Boolean(entry['ecoGoalMet']),
      acousticGoalMet: Boolean(entry['acousticGoalMet']),
    };
  }
  return out;
}

function inferSourceVersion(
  record: Record<string, unknown>,
  sourceKeyHint?: string,
): 1 | 2 | 3 | 4 | 5 | null {
  const sv = record['schemaVersion'] ?? record['version'];
  if (sv === 1 || sv === 2 || sv === 3 || sv === 4 || sv === 5) {
    return sv;
  }
  const sk = typeof record['storageKey'] === 'string' ? record['storageKey'] : sourceKeyHint;
  if (sk === CAREER_STORAGE_KEY_V1) return 1;
  if (sk === CAREER_STORAGE_KEY_V2) return 2;
  if (sk === CAREER_STORAGE_KEY_V3) return 3;
  if (sk === CAREER_STORAGE_KEY_V4) return 4;
  if (sk === CAREER_STORAGE_KEY_V5) return 5;
  return null;
}

export function migrateCareerSaveToV5(
  rawInput: unknown,
  sourceKeyHint?: string,
): CareerMigrationResultV5 {
  const warnings: string[] = [];

  if (rawInput === null || rawInput === undefined) {
    warnings.push('Empty save input; initialized fresh Career v5 profile.');
    return {
      save: createDefaultCareerSaveV5(),
      migratedFromVersion: null,
      recoveredFromCorrupt: true,
      warnings,
    };
  }

  let parsed: unknown = rawInput;
  if (typeof rawInput === 'string') {
    const trimmed = rawInput.trim();
    if (trimmed.length === 0) {
      warnings.push('Blank JSON string; initialized fresh Career v5 profile.');
      return {
        save: createDefaultCareerSaveV5(),
        migratedFromVersion: null,
        recoveredFromCorrupt: true,
        warnings,
      };
    }
    try {
      parsed = JSON.parse(trimmed) as unknown;
    } catch {
      warnings.push('Malformed JSON string; recovered with default Career v5 profile.');
      return {
        save: createDefaultCareerSaveV5(),
        migratedFromVersion: null,
        recoveredFromCorrupt: true,
        warnings,
      };
    }
  }

  if (!isPlainRecord(parsed)) {
    warnings.push('Non-object career payload; recovered with default Career v5 profile.');
    return {
      save: createDefaultCareerSaveV5(),
      migratedFromVersion: null,
      recoveredFromCorrupt: true,
      warnings,
    };
  }

  const migratedFromVersion = inferSourceVersion(parsed, sourceKeyHint);
  if (migratedFromVersion === null) {
    warnings.push('Unrecognized career schema version; salvaged valid fields into Career v5.');
  }

  const rawDriver =
    typeof parsed['driverNameZh'] === 'string' && parsed['driverNameZh'].trim().length > 0
      ? parsed['driverNameZh'].trim()
      : typeof parsed['playerAlias'] === 'string' && parsed['playerAlias'].trim().length > 0
        ? parsed['playerAlias'].trim()
        : '南迴宅配駕駛員';

  const rawBrand = parsed['carrierBrandId'];
  const carrierBrandId: ApprovedParodyBrandId =
    typeof rawBrand === 'string' &&
    (APPROVED_PARODY_BRAND_IDS as readonly string[]).includes(rawBrand)
      ? (rawBrand as ApprovedParodyBrandId)
      : 'lynxhome';

  const balanceNtd = sanitizeNonNegInt(
    parsed['balanceNtd'] ?? parsed['cashNtd'] ?? parsed['creditsNtd'],
    15000,
  );
  const totalXp = sanitizeNonNegInt(parsed['totalXp'] ?? parsed['xp'], 0);

  const rawTiers = Array.isArray(parsed['ownedVehicleTiers'])
    ? parsed['ownedVehicleTiers']
    : Array.isArray(parsed['unlockedTiers'])
      ? parsed['unlockedTiers']
      : [];
  const validTierSet = new Set<CourierVehicleTierId>();
  for (const item of rawTiers) {
    if (
      typeof item === 'string' &&
      (COURIER_VEHICLE_TIER_IDS as readonly string[]).includes(item)
    ) {
      validTierSet.add(item as CourierVehicleTierId);
    }
  }
  if (validTierSet.size === 0) {
    validTierSet.add('T0');
    validTierSet.add('T1');
  }

  const rawSouthDepots = Array.isArray(parsed['unlockedSouthLinkDepots'])
    ? parsed['unlockedSouthLinkDepots']
    : [];
  const southDepotSet = new Set<string>(['depot_taimali_lynxhome']);
  for (const dep of rawSouthDepots) {
    if (typeof dep === 'string' && dep.trim().length > 0) {
      southDepotSet.add(dep.trim());
    }
  }

  const southWavesSet = new Set<SouthLinkWaveId>();
  const legacyWavesSet = new Set<string>();

  const candidateWaveLists = [
    parsed['southLinkWavesCompleted'],
    parsed['legacyCompletedWaveIds'],
    parsed['completedWaveIds'],
    parsed['wavesCompleted'],
  ];

  for (const list of candidateWaveLists) {
    if (!Array.isArray(list)) {
      continue;
    }
    for (const w of list) {
      if (typeof w !== 'string' || w.trim().length === 0) {
        continue;
      }
      if ((SOUTH_LINK_WAVE_IDS as readonly string[]).includes(w)) {
        southWavesSet.add(w as SouthLinkWaveId);
      } else {
        legacyWavesSet.add(w.trim());
      }
    }
  }

  const candidateSaveWithoutChecksum: CareerSaveV5PayloadWithoutChecksum = {
    storageKey: CAREER_STORAGE_KEY_V5,
    schemaVersion: CAREER_SCHEMA_VERSION_V5,
    driverNameZh: rawDriver,
    carrierBrandId,
    balanceNtd,
    totalXp,
    ownedVehicleTiers: COURIER_VEHICLE_TIER_IDS.filter((t) => validTierSet.has(t)),
    audioSettings: sanitizeAudioSettings(parsed['audioSettings']),
    hapticsSettings: sanitizeHapticsSettings(parsed['hapticsSettings']),
    unlockedSouthLinkDepots: Array.from(southDepotSet).sort(),
    southLinkWavesCompleted: SOUTH_LINK_WAVE_IDS.filter((w) => southWavesSet.has(w)),
    legacyCompletedWaveIds: Array.from(legacyWavesSet).sort(),
    dailyChallengeBestRecords: sanitizeDailyRecords(parsed['dailyChallengeBestRecords']),
    photoGalleryCount: sanitizeNonNegInt(parsed['photoGalleryCount'], 0),
  };

  const expectedChecksum = computeCareerSaveV5ChecksumHex(candidateSaveWithoutChecksum);
  let recoveredFromCorrupt = migratedFromVersion === null;

  if (
    migratedFromVersion === 5 &&
    typeof parsed['checksumHex'] === 'string' &&
    parsed['checksumHex'] !== expectedChecksum
  ) {
    warnings.push('Career v5 checksum mismatch detected; recomputed deterministic FNV-1a seal.');
    recoveredFromCorrupt = true;
  }

  return {
    save: {
      ...candidateSaveWithoutChecksum,
      checksumHex: expectedChecksum,
    },
    migratedFromVersion,
    recoveredFromCorrupt,
    warnings,
  };
}

export function serializeCareerSaveV5(save: CareerSaveV5): string {
  return JSON.stringify(stampCareerSaveV5(save));
}

export function upsertDailyChallengeBestRecordV5(
  save: CareerSaveV5,
  incoming: DailyChallengeBestRecord,
): CareerSaveV5 {
  if (!isValidDailySeedDateIso(incoming.dateIso)) {
    return save;
  }
  const existing = save.dailyChallengeBestRecords[incoming.dateIso];
  let chosen = incoming;

  if (existing !== undefined) {
    const incomingRank = MEDAL_RANK[incoming.bestMedal];
    const existingRank = MEDAL_RANK[existing.bestMedal];
    const isBetter =
      incomingRank > existingRank ||
      (incomingRank === existingRank &&
        incoming.bestElapsedSeconds < existing.bestElapsedSeconds) ||
      (incomingRank === existingRank &&
        incoming.bestElapsedSeconds === existing.bestElapsedSeconds &&
        incoming.bestBonusNtd > existing.bestBonusNtd);
    chosen = isBetter ? incoming : existing;
  }

  return stampCareerSaveV5({
    ...save,
    dailyChallengeBestRecords: {
      ...save.dailyChallengeBestRecords,
      [incoming.dateIso]: chosen,
    },
  });
}

export function updateCareerHapticsSettingsV5(
  save: CareerSaveV5,
  patch: Partial<HapticsUserSettings>,
): CareerSaveV5 {
  const merged = sanitizeHapticsSettings({
    ...save.hapticsSettings,
    ...patch,
  });
  return stampCareerSaveV5({
    ...save,
    hapticsSettings: merged,
  });
}

export function incrementPhotoGalleryCountV5(
  save: CareerSaveV5,
  addedPhotos: number = 1,
): CareerSaveV5 {
  const delta = Math.max(0, Math.round(addedPhotos));
  return stampCareerSaveV5({
    ...save,
    photoGalleryCount: save.photoGalleryCount + delta,
  });
}

export function settleSouthLinkDispatchV5(
  currentSave: CareerSaveV5,
  input: SouthLinkSettlementInput,
): SouthLinkSettlementReceipt {
  const wave = getSouthLinkWaveById(input.waveId);

  const baseFreightNtd = sanitizeNonNegInt(input.baseFreightNtd, wave.basePayoutNtd);
  const dailyChallengeBonusAwardedNtd = sanitizeNonNegInt(input.dailyChallengeBonusNtd, 0);

  // 草埔隧道合規獎勵: headlights ON ('請開頭燈') AND peak speed <= 70 km/h across the 4617 m bore
  const tunnelCompliant =
    input.traversedCaopuTunnel &&
    input.caopuHeadlightsCompliant &&
    input.caopuPeakSpeedKmh > 0 &&
    input.caopuPeakSpeedKmh <= CAOPU_TUNNEL_SPEED_LIMIT_KMH;

  const caopuTunnelComplianceBonusNtd = tunnelCompliant
    ? (wave.tunnelConstraint?.complianceBonusNtd ?? 800)
    : 0;

  // 隔音平順駕駛獎勵
  const acousticComfortBonusNtd =
    input.acousticComfortScore >= wave.targetAcousticComfortScore ? 450 : 0;

  // 220V岸電冷鏈節能獎勵
  const shorePowerIsolationBonusNtd =
    input.used220vShorePowerStandby && input.coldChainDualTempMaintained ? 600 : 0;

  const fuelCostNtd = sanitizeNonNegInt(input.fuelAndMaintenanceCostNtd, 0);
  const damageCostNtd = sanitizeNonNegInt(input.cargoDamageDeductionNtd, 0);

  const grossCreditsNtd =
    baseFreightNtd +
    dailyChallengeBonusAwardedNtd +
    caopuTunnelComplianceBonusNtd +
    acousticComfortBonusNtd +
    shorePowerIsolationBonusNtd;

  const operatingDeductionsNtd = fuelCostNtd + damageCostNtd;
  const netBalanceDeltaNtd = grossCreditsNtd - operatingDeductionsNtd;

  // Construct strictly balanced double-entry accounting postings
  const postings: LedgerPostingLine[] = [];

  if (baseFreightNtd > 0) {
    postings.push({
      accountCode: '4101',
      accountNameZh: '南迴幹線基本運費收入',
      direction: 'credit',
      amountNtd: baseFreightNtd,
      memoZh: `${wave.titleZh} 基本運費`,
    });
  }

  if (dailyChallengeBonusAwardedNtd > 0) {
    postings.push({
      accountCode: '4120',
      accountNameZh: '每日限時挑戰獎金',
      direction: 'credit',
      amountNtd: dailyChallengeBonusAwardedNtd,
      memoZh: `每日派車挑戰獎勵 (${input.dailyChallengeDateIso ?? '當日'} / ${input.dailyChallengeMedal ?? 'completed'})`,
    });
  }

  if (caopuTunnelComplianceBonusNtd > 0) {
    postings.push({
      accountCode: '4130',
      accountNameZh: '草埔隧道合規獎勵',
      direction: 'credit',
      amountNtd: caopuTunnelComplianceBonusNtd,
      memoZh: '草埔森永隧道4617公尺開頭燈及速限70合規獎勵',
    });
  }

  if (acousticComfortBonusNtd > 0) {
    postings.push({
      accountCode: '4140',
      accountNameZh: '隔音平順駕駛獎勵',
      direction: 'credit',
      amountNtd: acousticComfortBonusNtd,
      memoZh: `座艙隔音平順度達標 (${Math.round(input.acousticComfortScore)}分)`,
    });
  }

  if (shorePowerIsolationBonusNtd > 0) {
    postings.push({
      accountCode: '4150',
      accountNameZh: '220V岸電冷鏈節能獎勵',
      direction: 'credit',
      amountNtd: shorePowerIsolationBonusNtd,
      memoZh: '大武漁港220V岸電待機與雙溫冷鏈達標獎勵',
    });
  }

  if (fuelCostNtd > 0) {
    postings.push({
      accountCode: '5101',
      accountNameZh: '南迴燃油與輪胎保養費用',
      direction: 'debit',
      amountNtd: fuelCostNtd,
      memoZh: '台9線南迴段營運油料與保養攤提',
    });
  }

  if (damageCostNtd > 0) {
    postings.push({
      accountCode: '5120',
      accountNameZh: '貨物溫控與碰撞賠償費用',
      direction: 'debit',
      amountNtd: damageCostNtd,
      memoZh: '貨損或溫差扣款',
    });
  }

  if (netBalanceDeltaNtd > 0) {
    postings.push({
      accountCode: '1101',
      accountNameZh: '營運現金帳戶',
      direction: 'debit',
      amountNtd: netBalanceDeltaNtd,
      memoZh: '任務結算淨現金流入',
    });
  } else if (netBalanceDeltaNtd < 0) {
    postings.push({
      accountCode: '1101',
      accountNameZh: '營運現金帳戶',
      direction: 'credit',
      amountNtd: Math.abs(netBalanceDeltaNtd),
      memoZh: '任務結算淨現金流出沖銷',
    });
  }

  let totalDebitsNtd = 0;
  let totalCreditsNtd = 0;
  for (const line of postings) {
    if (line.direction === 'debit') {
      totalDebitsNtd += line.amountNtd;
    } else {
      totalCreditsNtd += line.amountNtd;
    }
  }

  if (totalDebitsNtd !== totalCreditsNtd) {
    throw new Error(
      `Double-entry ledger imbalance: debits=${totalDebitsNtd}, credits=${totalCreditsNtd}`,
    );
  }
  const discrepancy = 0 as const;

  // Update CareerSaveV5 immutably
  const completedWavesSet = new Set<SouthLinkWaveId>(currentSave.southLinkWavesCompleted);
  completedWavesSet.add(input.waveId);

  const unlockedDepotsSet = new Set<string>(currentSave.unlockedSouthLinkDepots);
  unlockedDepotsSet.add(wave.destinationDepotId);
  if (input.unlockedDepotId !== undefined && input.unlockedDepotId.trim().length > 0) {
    unlockedDepotsSet.add(input.unlockedDepotId.trim());
  }

  const xpEarned =
    180 +
    (caopuTunnelComplianceBonusNtd > 0 ? 60 : 0) +
    (shorePowerIsolationBonusNtd > 0 ? 50 : 0) +
    (dailyChallengeBonusAwardedNtd > 0 ? 80 : 0);

  let nextSave: CareerSaveV5 = stampCareerSaveV5({
    ...currentSave,
    balanceNtd: Math.max(0, currentSave.balanceNtd + netBalanceDeltaNtd),
    totalXp: currentSave.totalXp + xpEarned,
    unlockedSouthLinkDepots: Array.from(unlockedDepotsSet).sort(),
    southLinkWavesCompleted: SOUTH_LINK_WAVE_IDS.filter((w) => completedWavesSet.has(w)),
    photoGalleryCount:
      currentSave.photoGalleryCount + sanitizeNonNegInt(input.photosCapturedInRun, 0),
  });

  if (input.dailyRecordToPersist !== undefined) {
    nextSave = upsertDailyChallengeBestRecordV5(nextSave, input.dailyRecordToPersist);
  }

  const receiptChecksumHex = fnv1aHex8(
    [
      input.settlementId,
      input.waveId,
      String(totalDebitsNtd),
      String(totalCreditsNtd),
      String(netBalanceDeltaNtd),
      nextSave.checksumHex,
    ].join('|'),
  );

  return {
    settlementId: input.settlementId,
    waveId: input.waveId,
    grossCreditsNtd,
    operatingDeductionsNtd,
    netBalanceDeltaNtd,
    dailyChallengeBonusAwardedNtd,
    caopuTunnelComplianceBonusNtd,
    acousticComfortBonusNtd,
    shorePowerIsolationBonusNtd,
    totalDebitsNtd,
    totalCreditsNtd,
    discrepancy,
    postings,
    updatedSave: nextSave,
    receiptChecksumHex,
  };
}
