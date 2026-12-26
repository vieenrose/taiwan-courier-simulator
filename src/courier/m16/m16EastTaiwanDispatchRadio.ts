/**
 * Milestone 16 (v3.1.0) — Deterministic Offline 繁體中文 East-Taiwan Cab Radio & Weather Scheduler.
 * Pure TypeScript scheduler (zero remote/CDN/TTS calls): contextual bulletins for 台9線 392.5K/421.5K
 * rockfall control, 金崙大橋 typhoon crosswinds, 草埔森永隧道 125cc prohibition + 台9戊 detour,
 * and 玉里 / 池上 / 太麻里 shift dispatch updates, with cooldown throttling & zero-tofu glyph verification.
 */

import {
  HEAVY_COE_RIG_COUNT,
  M16_PARODY_BRANDS,
  type M16ParodyBrand,
  createM16Rng,
  nextM16RngInt,
} from './m16ScooterKinematics';
import { type GarageVehicleTierId } from './m16CareerGarageState';
import {
  CAOPU_TUNNEL_START_ROUTE_M,
  JINLUN_VIADUCT_END_ROUTE_M,
  JINLUN_VIADUCT_START_ROUTE_M,
} from './m16JinlunCrosswindEngine';

export type DispatchRadioCategory =
  | 'TAI9_ROCKFALL_CONTROL'
  | 'JINLUN_CROSSWIND_ADVISORY'
  | 'CAOPU_SCOOTER_DETOUR_LAW'
  | 'EAST_TAIWAN_TOWNSHIP_SHIFT';

export type DispatchRadioPriority = 'NORMAL' | 'ADVISORY' | 'CRITICAL';

export type EastTaiwanRadioHub = 'YULI' | 'CHISHANG' | 'TAIMALI';

export const RADIO_CATEGORY_COUNT = 4 as const;
export const RADIO_CATEGORY_INDEX_ROCKFALL = 0 as const;
export const RADIO_CATEGORY_INDEX_JINLUN = 1 as const;
export const RADIO_CATEGORY_INDEX_CAOPU = 2 as const;
export const RADIO_CATEGORY_INDEX_TOWNSHIP = 3 as const;

export interface DispatchRadioBulletinTemplate {
  readonly bulletinId: string;
  readonly category: DispatchRadioCategory;
  readonly categoryIndex: number;
  readonly priority: DispatchRadioPriority;
  readonly hub: EastTaiwanRadioHub | null;
  readonly channelBrand: M16ParodyBrand;
  readonly channelHeaderZh: string;
  readonly transcriptZh: string;
  readonly displayDurationSec: number;
  readonly cooldownSec: number;
}

export const M16_DISPATCH_RADIO_CATALOG: readonly DispatchRadioBulletinTemplate[] = Object.freeze([
  Object.freeze({
    bulletinId: 'RADIO_ROCKFALL_392K5_TAIMALI',
    category: 'TAI9_ROCKFALL_CONTROL',
    categoryIndex: RADIO_CATEGORY_INDEX_ROCKFALL,
    priority: 'ADVISORY',
    hub: 'TAIMALI',
    channelBrand: '台灣海鷗通',
    channelHeaderZh: '台灣海鷗通 · 南迴路況即時廣播',
    transcriptZh:
      '路況通報：台9線 392.5K 太麻里香蘭段實施落石警戒單線雙向管制，請依移動式紅綠燈倒數停等，切勿搶黃燈或闖紅燈。',
    displayDurationSec: 7.5,
    cooldownSec: 55.0,
  }),
  Object.freeze({
    bulletinId: 'RADIO_ROCKFALL_421K5_SHANGWU',
    category: 'TAI9_ROCKFALL_CONTROL',
    categoryIndex: RADIO_CATEGORY_INDEX_ROCKFALL,
    priority: 'ADVISORY',
    hub: null,
    channelBrand: '台灣海鷗通',
    channelHeaderZh: '台灣海鷗通 · 南迴路況即時廣播',
    transcriptZh:
      '工務段廣播：台9線 421.5K 大武尚武段邊坡落石防護作業，單線雙向機動管制中，請注意路面濕滑碎石並減速慢行。',
    displayDurationSec: 7.5,
    cooldownSec: 55.0,
  }),
  Object.freeze({
    bulletinId: 'RADIO_JINLUN_WIND_MODERATE',
    category: 'JINLUN_CROSSWIND_ADVISORY',
    categoryIndex: RADIO_CATEGORY_INDEX_JINLUN,
    priority: 'ADVISORY',
    hub: 'TAIMALI',
    channelBrand: '台灣海鷗通',
    channelHeaderZh: '台灣海鷗通 · 東台灣氣象特報',
    transcriptZh:
      '氣象路況：金崙大橋海側橫風增強至每秒12公尺以上，高廂體3.5噸貨車與125cc配送機車請握穩方向並適度降速。',
    displayDurationSec: 7.0,
    cooldownSec: 48.0,
  }),
  Object.freeze({
    bulletinId: 'RADIO_JINLUN_WIND_SEVERE_TYPHOON',
    category: 'JINLUN_CROSSWIND_ADVISORY',
    categoryIndex: RADIO_CATEGORY_INDEX_JINLUN,
    priority: 'CRITICAL',
    hub: 'TAIMALI',
    channelBrand: '台灣海鷗通',
    channelHeaderZh: '台灣海鷗通 · 颱風強陣風警戒',
    transcriptZh:
      '強風特報：金崙大橋 397K 至 398.6K 測得颱風級側向強陣風，山貓宅急送冷鏈車慎防車身側傾，機車騎士請逆風壓車穩住車道。',
    displayDurationSec: 8.5,
    cooldownSec: 42.0,
  }),
  Object.freeze({
    bulletinId: 'RADIO_CAOPU_TUNNEL_SCOOTER_BAN',
    category: 'CAOPU_SCOOTER_DETOUR_LAW',
    categoryIndex: RADIO_CATEGORY_INDEX_CAOPU,
    priority: 'CRITICAL',
    hub: null,
    channelBrand: '東榮速配',
    channelHeaderZh: '東榮速配 · 法規導航強制提醒',
    transcriptZh:
      '道路法規提醒：前方草埔森永隧道禁止125cc普通重型機車進入，請依指示標誌右轉改行台9戊線壽卡山路前往達仁與楓港。',
    displayDurationSec: 9.0,
    cooldownSec: 38.0,
  }),
  Object.freeze({
    bulletinId: 'RADIO_SHIFT_YULI_ARCADE',
    category: 'EAST_TAIWAN_TOWNSHIP_SHIFT',
    categoryIndex: RADIO_CATEGORY_INDEX_TOWNSHIP,
    priority: 'NORMAL',
    hub: 'YULI',
    channelBrand: '東榮貨運',
    channelHeaderZh: '東榮貨運 · 花東縱谷調度台',
    transcriptZh:
      '玉里站調度通報：玉里鎮中山路騎樓商圈午後陣雨，好鄰居智取店包裹請優先掃碼入櫃，巷弄轉彎留意機車待轉車流。',
    displayDurationSec: 6.5,
    cooldownSec: 65.0,
  }),
  Object.freeze({
    bulletinId: 'RADIO_SHIFT_CHISHANG_RICE_TEA',
    category: 'EAST_TAIWAN_TOWNSHIP_SHIFT',
    categoryIndex: RADIO_CATEGORY_INDEX_TOWNSHIP,
    priority: 'NORMAL',
    hub: 'CHISHANG',
    channelBrand: '山貓快遞',
    channelHeaderZh: '山貓快遞 · 縱谷農產專線',
    transcriptZh:
      '池上站班次更新：池上鄉與東台茶行易碎禮盒批次已完成理貨，通過橋面伸縮縫請減速避免震損扣分。',
    displayDurationSec: 6.5,
    cooldownSec: 65.0,
  }),
  Object.freeze({
    bulletinId: 'RADIO_SHIFT_TAIMALI_POSTAL_HARBOR',
    category: 'EAST_TAIWAN_TOWNSHIP_SHIFT',
    categoryIndex: RADIO_CATEGORY_INDEX_TOWNSHIP,
    priority: 'NORMAL',
    hub: 'TAIMALI',
    channelBrand: '東華郵務',
    channelHeaderZh: '東華郵務 · 太麻里南迴聯播',
    transcriptZh:
      '太麻里班次通報：太麻里街區透天厝與77-PLUS門市配送尖峰開始，保溫後箱下車取件後請確實扣妥上鎖。',
    displayDurationSec: 6.5,
    cooldownSec: 65.0,
  }),
]);

export interface GlyphSafetyAuditResult {
  readonly zeroTofuSafe: boolean;
  readonly totalCodePoints: number;
  readonly cjkIdeographCount: number;
  readonly unsafeCodePoints: readonly number[];
}

function isAllowedDiegeticCodePoint(cp: number): boolean {
  // Explicitly reject Unicode replacement char and geometric hollow/filled tofu squares
  if (cp === 0xfffd || cp === 0x25a1 || cp === 0x25a0) {
    return false;
  }
  // Printable ASCII
  if (cp >= 0x20 && cp <= 0x7e) {
    return true;
  }
  // Middle dot '·' (U+00B7) and degree sign '°' (U+00B0)
  if (cp === 0x00b7 || cp === 0x00b0) {
    return true;
  }
  // General typographical dashes & quotes (U+2013..U+2026)
  if (cp >= 0x2013 && cp <= 0x2026) {
    return true;
  }
  // CJK Symbols and Punctuation (、 。 「 」 『 』 【 】)
  if (cp >= 0x3000 && cp <= 0x303f) {
    return true;
  }
  // CJK Unified Ideographs (Traditional Chinese core block)
  if (cp >= 0x4e00 && cp <= 0x9fff) {
    return true;
  }
  // Fullwidth ASCII & Halfwidth/Fullwidth punctuation (： ， （ ） ！ ？)
  if (cp >= 0xff01 && cp <= 0xff60) {
    return true;
  }
  return false;
}

export function auditTraditionalChineseGlyphSafety(text: string): GlyphSafetyAuditResult {
  let total = 0;
  let cjkCount = 0;
  const unsafe: number[] = [];

  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp === undefined) {
      continue;
    }
    total += 1;
    if (cp >= 0x4e00 && cp <= 0x9fff) {
      cjkCount += 1;
    }
    if (!isAllowedDiegeticCodePoint(cp)) {
      unsafe.push(cp);
    }
  }

  return {
    zeroTofuSafe: total > 0 && unsafe.length === 0,
    totalCodePoints: total,
    cjkIdeographCount: cjkCount,
    unsafeCodePoints: Object.freeze(unsafe),
  };
}

export function auditRadioCatalogGlyphAndParodyCompliance(): {
  readonly allZeroTofu: boolean;
  readonly allParodyCompliant: boolean;
  readonly heavyCoeRigCount: typeof HEAVY_COE_RIG_COUNT;
  readonly bulletinCount: number;
} {
  const allowedBrands = new Set<string>(M16_PARODY_BRANDS);
  let allZeroTofu = true;
  let allParody = true;

  for (let i = 0; i < M16_DISPATCH_RADIO_CATALOG.length; i += 1) {
    const item = M16_DISPATCH_RADIO_CATALOG[i];
    if (item === undefined) {
      continue;
    }
    const headerCheck = auditTraditionalChineseGlyphSafety(item.channelHeaderZh);
    const bodyCheck = auditTraditionalChineseGlyphSafety(item.transcriptZh);
    if (!headerCheck.zeroTofuSafe || !bodyCheck.zeroTofuSafe || bodyCheck.cjkIdeographCount < 10) {
      allZeroTofu = false;
    }
    if (!allowedBrands.has(item.channelBrand)) {
      allParody = false;
    }
  }

  return {
    allZeroTofu,
    allParodyCompliant: allParody,
    heavyCoeRigCount: HEAVY_COE_RIG_COUNT,
    bulletinCount: M16_DISPATCH_RADIO_CATALOG.length,
  };
}

export interface DispatchRadioSchedulerState {
  readonly categoryCooldownRemainingSec: Float32Array;
  readonly rngState: Uint32Array;
  interBulletinGapRemainingSec: number;
  activeBulletin: DispatchRadioBulletinTemplate | null;
  activeRemainingDisplaySec: number;
  lastBulletinId: string | null;
  totalDispatchedCount: number;
  suppressedByCooldownCount: number;
}

export interface DispatchRadioContextInput {
  readonly dtSec: number;
  readonly routeMeterM: number;
  readonly activeVehicleTier: GarageVehicleTierId;
  readonly rockfallControlActive: boolean;
  readonly lateralWindMps: number;
  readonly nearestTownshipHub?: EastTaiwanRadioHub | null | undefined;
  readonly shiftJustStartedOrSwapped?: boolean | undefined;
}

const MIN_INTER_BULLETIN_GAP_SEC = 4.0;

export function createDispatchRadioScheduler(
  seed: number = 1606,
): DispatchRadioSchedulerState {
  const rng = createM16Rng(seed);
  return {
    categoryCooldownRemainingSec: new Float32Array(RADIO_CATEGORY_COUNT),
    rngState: rng.state,
    interBulletinGapRemainingSec: 0.0,
    activeBulletin: null,
    activeRemainingDisplaySec: 0.0,
    lastBulletinId: null,
    totalDispatchedCount: 0,
    suppressedByCooldownCount: 0,
  };
}

export function resetDispatchRadioScheduler(
  state: DispatchRadioSchedulerState,
  seed: number = 1606,
): void {
  state.categoryCooldownRemainingSec.fill(0.0);
  const fresh = createM16Rng(seed);
  state.rngState[0] = fresh.state[0] ?? 0x6d2b79f5;
  state.interBulletinGapRemainingSec = 0.0;
  state.activeBulletin = null;
  state.activeRemainingDisplaySec = 0.0;
  state.lastBulletinId = null;
  state.totalDispatchedCount = 0;
  state.suppressedByCooldownCount = 0;
}

function findTemplateById(id: string): DispatchRadioBulletinTemplate | null {
  for (let i = 0; i < M16_DISPATCH_RADIO_CATALOG.length; i += 1) {
    const t = M16_DISPATCH_RADIO_CATALOG[i];
    if (t !== undefined && t.bulletinId === id) {
      return t;
    }
  }
  return null;
}

function selectCandidateBulletin(
  state: DispatchRadioSchedulerState,
  ctx: DispatchRadioContextInput,
): DispatchRadioBulletinTemplate | null {
  const rM = ctx.routeMeterM;
  const absWind = Math.abs(ctx.lateralWindMps);

  // 1. CRITICAL: 125cc scooter approaching 草埔森永隧道 portal (424.5K .. 426.2K)
  if (
    ctx.activeVehicleTier === 'T0_SCOOTER_125CC' &&
    rM >= CAOPU_TUNNEL_START_ROUTE_M - 1500.0 &&
    rM <= CAOPU_TUNNEL_START_ROUTE_M + 200.0
  ) {
    return findTemplateById('RADIO_CAOPU_TUNNEL_SCOOTER_BAN');
  }

  // 2. CRITICAL / ADVISORY: 金崙大橋 crosswind (approaching or on viaduct 396.6K .. 398.8K)
  if (
    rM >= JINLUN_VIADUCT_START_ROUTE_M - 650.0 &&
    rM <= JINLUN_VIADUCT_END_ROUTE_M + 200.0 &&
    absWind >= 12.0
  ) {
    return findTemplateById(
      absWind >= 20.0 ? 'RADIO_JINLUN_WIND_SEVERE_TYPHOON' : 'RADIO_JINLUN_WIND_MODERATE',
    );
  }

  // 3. ADVISORY: 台9線 392.5K or 421.5K rockfall single-lane control advance zone
  if (ctx.rockfallControlActive) {
    if (rM >= 391600.0 && rM <= 392850.0) {
      return findTemplateById('RADIO_ROCKFALL_392K5_TAIMALI');
    }
    if (rM >= 420600.0 && rM <= 421850.0) {
      return findTemplateById('RADIO_ROCKFALL_421K5_SHANGWU');
    }
  }

  // 4. NORMAL: 玉里 / 池上 / 太麻里 township shift dispatch updates
  const hub = ctx.nearestTownshipHub ?? null;
  if (hub === 'YULI') {
    return findTemplateById('RADIO_SHIFT_YULI_ARCADE');
  }
  if (hub === 'CHISHANG') {
    return findTemplateById('RADIO_SHIFT_CHISHANG_RICE_TEA');
  }
  if (hub === 'TAIMALI') {
    return findTemplateById('RADIO_SHIFT_TAIMALI_POSTAL_HARBOR');
  }

  if (ctx.shiftJustStartedOrSwapped) {
    const townshipIds = [
      'RADIO_SHIFT_YULI_ARCADE',
      'RADIO_SHIFT_CHISHANG_RICE_TEA',
      'RADIO_SHIFT_TAIMALI_POSTAL_HARBOR',
    ] as const;
    const idx = nextM16RngInt({ state: state.rngState }, 0, townshipIds.length - 1);
    return findTemplateById(townshipIds[idx] ?? 'RADIO_SHIFT_TAIMALI_POSTAL_HARBOR');
  }

  return null;
}

function priorityRank(p: DispatchRadioPriority): number {
  if (p === 'CRITICAL') {
    return 3;
  }
  if (p === 'ADVISORY') {
    return 2;
  }
  return 1;
}

export function stepDispatchRadioScheduler(
  state: DispatchRadioSchedulerState,
  ctx: DispatchRadioContextInput,
): DispatchRadioBulletinTemplate | null {
  if (!Number.isFinite(ctx.dtSec) || ctx.dtSec < 0.0) {
    return state.activeBulletin;
  }

  const dt = ctx.dtSec;
  for (let c = 0; c < RADIO_CATEGORY_COUNT; c += 1) {
    const rem = state.categoryCooldownRemainingSec[c] ?? 0.0;
    state.categoryCooldownRemainingSec[c] = Math.max(0.0, rem - dt);
  }
  state.interBulletinGapRemainingSec = Math.max(0.0, state.interBulletinGapRemainingSec - dt);

  if (state.activeBulletin !== null) {
    state.activeRemainingDisplaySec -= dt;
    if (state.activeRemainingDisplaySec <= 0.0) {
      state.activeBulletin = null;
      state.activeRemainingDisplaySec = 0.0;
      state.interBulletinGapRemainingSec = MIN_INTER_BULLETIN_GAP_SEC;
    }
  }

  const candidate = selectCandidateBulletin(state, ctx);
  if (candidate === null) {
    return state.activeBulletin;
  }

  const catCooldown = state.categoryCooldownRemainingSec[candidate.categoryIndex] ?? 0.0;
  if (catCooldown > 0.0) {
    state.suppressedByCooldownCount += 1;
    return state.activeBulletin;
  }

  const isCriticalPreempt =
    candidate.priority === 'CRITICAL' &&
    (state.activeBulletin === null ||
      priorityRank(candidate.priority) > priorityRank(state.activeBulletin.priority));

  if (!isCriticalPreempt) {
    if (state.activeBulletin !== null || state.interBulletinGapRemainingSec > 0.0) {
      state.suppressedByCooldownCount += 1;
      return state.activeBulletin;
    }
  }

  state.activeBulletin = candidate;
  state.activeRemainingDisplaySec = candidate.displayDurationSec;
  state.lastBulletinId = candidate.bulletinId;
  state.categoryCooldownRemainingSec[candidate.categoryIndex] = candidate.cooldownSec;
  state.totalDispatchedCount += 1;

  return state.activeBulletin;
}
