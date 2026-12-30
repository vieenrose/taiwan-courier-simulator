// FILE: src/courier/m19/m19DispatchGrammarAndVerifier.ts

export const M19_ZONE_DAYLILY_RIDGE = 0;
export const M19_ZONE_AGRI_COOP = 1;
export const M19_ZONE_MORNING_MARKET = 2;
export const M19_ZONE_SCHOOL_LANE = 3;
export const M19_ZONE_COUNTY193_ORCHARD = 4;

export type M19ZoneId =
  | typeof M19_ZONE_DAYLILY_RIDGE
  | typeof M19_ZONE_AGRI_COOP
  | typeof M19_ZONE_MORNING_MARKET
  | typeof M19_ZONE_SCHOOL_LANE
  | typeof M19_ZONE_COUNTY193_ORCHARD;

export const M19_PARODY_BRANDS = [
  '縱谷農聯集配',
  '金針山莊冷鏈',
  '舞鶴茗茶產銷班',
  '玉穗早市商行',
  '花東學區安心站',
  '山海速運',
  '黑熊快遞',
  '東岸智取櫃',
] as const;

export const REQUIRED_M19_PLATE_IDS = [
  'pbr_tw_liushishi_daylily_basalt_2k',
  'pbr_tw_agri_coop_precool_concrete_2k',
  'pbr_tw_morning_market_wet_alley_2k',
  'pbr_tw_valley_market_school_atlas_2k',
] as const;

export interface M19PbrPlateMetadata {
  readonly id: string;
  readonly albedoSize: number;
  readonly normalGlSize: number;
  readonly ormSize: number;
  readonly normalConvention: string;
  readonly bc7EstimateMib: number;
  readonly zoneId: M19ZoneId;
  readonly labelZhTw: string;
}

export const m19PbrPlateManifest: readonly M19PbrPlateMetadata[] = [
  {
    id: 'pbr_tw_liushishi_daylily_basalt_2k',
    albedoSize: 1024,
    normalGlSize: 1024,
    ormSize: 512,
    normalConvention: 'OPENGL_PLUS_Y',
    bc7EstimateMib: 3.0,
    zoneId: M19_ZONE_DAYLILY_RIDGE,
    labelZhTw: '六十石山金針坡玄武岩鋪面',
  },
  {
    id: 'pbr_tw_agri_coop_precool_concrete_2k',
    albedoSize: 1024,
    normalGlSize: 1024,
    ormSize: 512,
    normalConvention: 'OPENGL_PLUS_Y',
    bc7EstimateMib: 3.0,
    zoneId: M19_ZONE_AGRI_COOP,
    labelZhTw: '花東農會預冷集貨場混凝土地坪',
  },
  {
    id: 'pbr_tw_morning_market_wet_alley_2k',
    albedoSize: 1024,
    normalGlSize: 1024,
    ormSize: 512,
    normalConvention: 'OPENGL_PLUS_Y',
    bc7EstimateMib: 3.0,
    zoneId: M19_ZONE_MORNING_MARKET,
    labelZhTw: '玉穗早市濕滑巷道磚面',
  },
  {
    id: 'pbr_tw_valley_market_school_atlas_2k',
    albedoSize: 1024,
    normalGlSize: 1024,
    ormSize: 512,
    normalConvention: 'OPENGL_PLUS_Y',
    bc7EstimateMib: 3.0,
    zoneId: M19_ZONE_SCHOOL_LANE,
    labelZhTw: '花東縱谷早市與通學巷標誌圖集',
  },
] as const;

export const M19_BUDGET_LIMITS = {
  maxMats: 185,
  hardMaxMats: 200,
  careerEstVramMb: 350.0,
  hardCareerEstVramMb: 365.0,
  maxDraws: 1050,
  hardMaxDraws: 1100,
  unifiedResidentPlates: 4,
  m19ResidentPlates: 2,
  stage2ColdMs: 3200,
  stepTimeMs: 4.0,
  audioVoices: 24,
} as const;

export const M19_BUDGET_FAIL_MATS = 1 << 0;
export const M19_BUDGET_FAIL_HARD_MATS = 1 << 1;
export const M19_BUDGET_FAIL_VRAM = 1 << 2;
export const M19_BUDGET_FAIL_HARD_VRAM = 1 << 3;
export const M19_BUDGET_FAIL_DRAWS = 1 << 4;
export const M19_BUDGET_FAIL_HARD_DRAWS = 1 << 5;
export const M19_BUDGET_FAIL_UNIFIED_PLATES = 1 << 6;
export const M19_BUDGET_FAIL_M19_PLATES = 1 << 7;
export const M19_BUDGET_FAIL_STAGE2_COLD_MS = 1 << 8;
export const M19_BUDGET_FAIL_STEP_TIME_MS = 1 << 9;
export const M19_BUDGET_FAIL_AUDIO_VOICES = 1 << 10;

export const M19_FAIL_CODES = {
  SIM_19_01_SWITCHBACK_STABILITY: 191,
  SIM_19_02_COLD_CHAIN_INTEGRITY: 192,
  SIM_19_03_MORNING_MARKET_CLEARANCE: 193,
  SIM_19_04_SCHOOL_LANE_SPEED_LIMIT: 194,
  SIM_19_05_LEDGER_CONSERVATION: 195,
  SIM_19_06_BUDGET_AND_TEXT_HYGIENE: 196,
} as const;

export interface M19BudgetMetrics {
  readonly mats: number;
  readonly careerEstVramMb: number;
  readonly draws: number;
  readonly unifiedResidentPlates: number;
  readonly m19ResidentPlates: number;
  readonly stage2ColdMs: number;
  readonly stepTimeMs: number;
  readonly audioVoices: number;
}

export interface M19ManifestVerificationResult {
  readonly ok: boolean;
  readonly plateCount: number;
  readonly totalBc7Mib: number;
  readonly errorCode: number;
}

export interface M19SimulationSnapshot {
  readonly switchbackMaxRollDeg: number;
  readonly switchbackMaxWheelSlip: number;
  readonly switchbackOffRoadCount: number;
  readonly reeferTempC: number;
  readonly coldChainBreachSec: number;
  readonly marketPedestrianNearMissCount: number;
  readonly marketStallCollisionCount: number;
  readonly schoolLaneMaxSpeedKmh: number;
  readonly schoolLaneCurfewViolations: number;
  readonly ledgerConserved: boolean;
  readonly ledgerNetDriftNtd: number;
  readonly budgetGateMask: number;
  readonly manifestValid: boolean;
  readonly calloutValid: boolean;
  readonly forbiddenTrademarkCount: number;
}

const FORBIDDEN_TRADEMARKS_LOWER: readonly string[] = [
  '黑貓宅急便',
  '黑貓',
  '宅急便',
  '統一速達',
  '新竹物流',
  '嘉里大榮',
  '大榮貨運',
  '台灣宅配通',
  '宅配通',
  '中華郵政',
  '順豐',
  '7-eleven',
  '7-11',
  '全家便利商店',
  '全家',
  '萊爾富',
  'ok超商',
  '蝦皮',
  'shopee',
  'lalamove',
  'foodpanda',
  'ubereats',
  'uber',
  'fedex',
  'dhl',
  'ups',
  'yamato',
  'pelican',
  'isuzu',
  'hino',
  'fuso',
  'toyota',
  'mitsubishi',
  'kymco',
  'gogoro',
  '全聯',
  '家樂福',
  '好市多',
  'costco',
  'pchome',
];

const SIMPLIFIED_ONLY_GLYPHS = new Set<string>(
  Array.from(
    '发车运递货柜农产销链区学线号点钟温冻鲜单东莲湾国会联庄时间进过让请减险弯机礼预仓库装载签账钱罚损坏护导县乡镇门开关响应报员师长队挤摊贩买卖总结补贴奖励达标准备确认实际网络电话语简体汉铁桥雾风湿热压缩',
  ),
);

const ZONE_TAGS_ZH_TW: readonly string[] = [
  '六十石山稜線',
  '農會預冷站',
  '玉穗早市巷',
  '花東通學巷',
  '縣道一九三果園',
];

const ZONE_TEMPLATES_ZH_TW: readonly (readonly string[])[] = [
  [
    '六十石山髮夾彎起霧，請降檔慢行並禮讓上坡農車。',
    '金針山稜線窄道會車，注意路肩玄武岩落石與側傾角度。',
    '高海拔金針鮮採急件已裝車，請維持低速平穩下坡。',
  ],
  [
    '花東農會預冷集貨站溫控啟動，請確認冷鏈車廂維持零至四度。',
    '農會月台鮮果預冷完畢，請於時限內完成裝載與封條點交。',
    '縱谷冷鏈急配單號已派發，請全程監控壓縮機回風溫度。',
  ],
  [
    '玉穗早市巷道攤販密集且地面濕滑，請鳴笛示意並減速慢行。',
    '早市蔬果生鮮代收件到點，請避開買菜人潮並確認貨款金額。',
    '早市尖峰時段單向通行，請留意手推車與臨時棚架淨空。',
  ],
  [
    '進入花東通學巷限速二十五公里，請禮讓導護志工與學童通行。',
    '通學時段管制啟動，請依規定繞行安心站臨停格卸貨。',
    '學區路口設有減速丘與行人優先區，請勿急煞或鳴按長喇叭。',
  ],
  [
    '縣道一九三線果園路段農機緩行，請保持安全距離耐心禮讓。',
    '舞鶴茶園與文旦果園集貨點開放，請確認箱體防震墊妥善固定。',
    '縣道一九三線狹窄彎道偶有灌溉水漬，請提早減速通過。',
  ],
];

function hashSeedU32(seed: number): number {
  let x = (Math.trunc(seed) ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

export function containsForbiddenTrademarkM19(text: string): boolean {
  if (text.length === 0) {
    return false;
  }
  const normalized = text.toLowerCase();
  for (let i = 0; i < FORBIDDEN_TRADEMARKS_LOWER.length; i++) {
    if (normalized.includes(FORBIDDEN_TRADEMARKS_LOWER[i])) {
      return true;
    }
  }
  return false;
}

export function isZeroTofuTraditionalChineseM19(text: string): boolean {
  if (text.length === 0 || text.trim().length === 0) {
    return false;
  }

  let hasCjkIdeograph = false;

  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);

    if (unit === 0xfffd || unit === 0xfeff) {
      return false;
    }

    if (
      (unit < 0x20 && unit !== 0x09 && unit !== 0x0a && unit !== 0x0d) ||
      (unit >= 0x7f && unit <= 0xff)
    ) {
      return false;
    }

    if (unit >= 0xe000 && unit <= 0xf8ff) {
      return false;
    }

    if (unit >= 0xd800 && unit <= 0xdbff) {
      if (i + 1 >= text.length) {
        return false;
      }
      const low = text.charCodeAt(i + 1);
      if (low < 0xdc00 || low > 0xdfff) {
        return false;
      }
      const cp = ((unit - 0xd800) << 10) + (low - 0xdc00) + 0x10000;
      if ((cp >= 0xf0000 && cp <= 0xffffd) || (cp >= 0x100000 && cp <= 0x10fffd)) {
        return false;
      }
      i += 1;
      continue;
    }

    if (unit >= 0xdc00 && unit <= 0xdfff) {
      return false;
    }

    if (unit >= 0x4e00 && unit <= 0x9fff) {
      hasCjkIdeograph = true;
      if (SIMPLIFIED_ONLY_GLYPHS.has(text[i])) {
        return false;
      }
    }
  }

  return hasCjkIdeograph;
}

export function synthesizeM19DispatchCallout(
  zoneId: number,
  seed: number,
  brandIndex?: number,
): string {
  const safeZone =
    Number.isFinite(zoneId)
      ? Math.max(M19_ZONE_DAYLILY_RIDGE, Math.min(M19_ZONE_COUNTY193_ORCHARD, Math.trunc(zoneId)))
      : M19_ZONE_DAYLILY_RIDGE;
  const h1 = hashSeedU32(seed + safeZone * 131);
  const h2 = hashSeedU32(h1 ^ 0x517cc1b7);

  const chosenBrandIdx =
    brandIndex !== undefined && Number.isFinite(brandIndex)
      ? ((Math.trunc(brandIndex) % M19_PARODY_BRANDS.length) + M19_PARODY_BRANDS.length) %
        M19_PARODY_BRANDS.length
      : h1 % M19_PARODY_BRANDS.length;

  const brand = M19_PARODY_BRANDS[chosenBrandIdx];
  const zoneTag = ZONE_TAGS_ZH_TW[safeZone];
  const templates = ZONE_TEMPLATES_ZH_TW[safeZone];
  const template = templates[h2 % templates.length];
  const orderCode = 1000 + (h1 % 9000);

  return `【${brand}】${zoneTag}：${template}（派單序號#${orderCode}）`;
}

export function verifyM19ManifestMetadata(
  manifest: readonly M19PbrPlateMetadata[] = m19PbrPlateManifest,
): M19ManifestVerificationResult {
  if (manifest.length !== REQUIRED_M19_PLATE_IDS.length) {
    return {
      ok: false,
      plateCount: manifest.length,
      totalBc7Mib: 0,
      errorCode: 1,
    };
  }

  let matchedMask = 0;
  let totalBc7Tenths = 0;

  for (let i = 0; i < manifest.length; i++) {
    const plate = manifest[i];

    let reqIdx = -1;
    for (let j = 0; j < REQUIRED_M19_PLATE_IDS.length; j++) {
      if (plate.id === REQUIRED_M19_PLATE_IDS[j]) {
        reqIdx = j;
        break;
      }
    }
    if (reqIdx < 0 || (matchedMask & (1 << reqIdx)) !== 0) {
      return {
        ok: false,
        plateCount: manifest.length,
        totalBc7Mib: totalBc7Tenths / 10,
        errorCode: 2,
      };
    }
    matchedMask |= 1 << reqIdx;

    if (
      plate.albedoSize !== 1024 ||
      plate.normalGlSize !== 1024 ||
      plate.ormSize !== 512 ||
      plate.normalConvention !== 'OPENGL_PLUS_Y' ||
      plate.bc7EstimateMib !== 3.0
    ) {
      return {
        ok: false,
        plateCount: manifest.length,
        totalBc7Mib: totalBc7Tenths / 10,
        errorCode: 3,
      };
    }

    if (
      !isZeroTofuTraditionalChineseM19(plate.labelZhTw) ||
      containsForbiddenTrademarkM19(plate.labelZhTw)
    ) {
      return {
        ok: false,
        plateCount: manifest.length,
        totalBc7Mib: totalBc7Tenths / 10,
        errorCode: 4,
      };
    }

    totalBc7Tenths += Math.round(plate.bc7EstimateMib * 10);
  }

  const totalBc7Mib = totalBc7Tenths / 10;
  if (matchedMask !== 0b1111 || totalBc7Tenths !== 120) {
    return {
      ok: false,
      plateCount: manifest.length,
      totalBc7Mib,
      errorCode: 5,
    };
  }

  return {
    ok: true,
    plateCount: manifest.length,
    totalBc7Mib,
    errorCode: 0,
  };
}

export function checkM19BudgetGateMask(metrics: M19BudgetMetrics): number {
  let mask = 0;

  if (metrics.mats > M19_BUDGET_LIMITS.maxMats) {
    mask |= M19_BUDGET_FAIL_MATS;
  }
  if (metrics.mats > M19_BUDGET_LIMITS.hardMaxMats) {
    mask |= M19_BUDGET_FAIL_HARD_MATS;
  }
  if (metrics.careerEstVramMb > M19_BUDGET_LIMITS.careerEstVramMb) {
    mask |= M19_BUDGET_FAIL_VRAM;
  }
  if (metrics.careerEstVramMb > M19_BUDGET_LIMITS.hardCareerEstVramMb) {
    mask |= M19_BUDGET_FAIL_HARD_VRAM;
  }
  if (metrics.draws > M19_BUDGET_LIMITS.maxDraws) {
    mask |= M19_BUDGET_FAIL_DRAWS;
  }
  if (metrics.draws > M19_BUDGET_LIMITS.hardMaxDraws) {
    mask |= M19_BUDGET_FAIL_HARD_DRAWS;
  }
  if (metrics.unifiedResidentPlates > M19_BUDGET_LIMITS.unifiedResidentPlates) {
    mask |= M19_BUDGET_FAIL_UNIFIED_PLATES;
  }
  if (metrics.m19ResidentPlates > M19_BUDGET_LIMITS.m19ResidentPlates) {
    mask |= M19_BUDGET_FAIL_M19_PLATES;
  }
  if (metrics.stage2ColdMs > M19_BUDGET_LIMITS.stage2ColdMs) {
    mask |= M19_BUDGET_FAIL_STAGE2_COLD_MS;
  }
  if (metrics.stepTimeMs > M19_BUDGET_LIMITS.stepTimeMs) {
    mask |= M19_BUDGET_FAIL_STEP_TIME_MS;
  }
  if (metrics.audioVoices > M19_BUDGET_LIMITS.audioVoices) {
    mask |= M19_BUDGET_FAIL_AUDIO_VOICES;
  }

  return mask;
}

export class M19InvariantVerifier {
  readonly results: Uint8Array = new Uint8Array(6);
  readonly failCodes: Int32Array = new Int32Array(6);

  verifyAllInPlace(snapshot: M19SimulationSnapshot): number {
    let failCount = 0;

    // SIM-19-01 (191): Daylily ridge switchback stability
    const sim01Pass =
      snapshot.switchbackMaxRollDeg <= 18.0 &&
      snapshot.switchbackMaxWheelSlip <= 0.35 &&
      snapshot.switchbackOffRoadCount === 0;
    this.results[0] = sim01Pass ? 1 : 0;
    this.failCodes[0] = sim01Pass ? 0 : M19_FAIL_CODES.SIM_19_01_SWITCHBACK_STABILITY;
    if (!sim01Pass) failCount += 1;

    // SIM-19-02 (192): Agri-coop cold-chain thermal integrity
    const sim02Pass =
      snapshot.reeferTempC >= 0.0 &&
      snapshot.reeferTempC <= 4.0 &&
      snapshot.coldChainBreachSec === 0;
    this.results[1] = sim02Pass ? 1 : 0;
    this.failCodes[1] = sim02Pass ? 0 : M19_FAIL_CODES.SIM_19_02_COLD_CHAIN_INTEGRITY;
    if (!sim02Pass) failCount += 1;

    // SIM-19-03 (193): Morning-market alley pedestrian & stall clearance
    const sim03Pass =
      snapshot.marketPedestrianNearMissCount === 0 &&
      snapshot.marketStallCollisionCount === 0;
    this.results[2] = sim03Pass ? 1 : 0;
    this.failCodes[2] = sim03Pass ? 0 : M19_FAIL_CODES.SIM_19_03_MORNING_MARKET_CLEARANCE;
    if (!sim03Pass) failCount += 1;

    // SIM-19-04 (194): School-lane cutoff speed & curfew compliance
    const sim04Pass =
      snapshot.schoolLaneMaxSpeedKmh <= 25.0 &&
      snapshot.schoolLaneCurfewViolations === 0;
    this.results[3] = sim04Pass ? 1 : 0;
    this.failCodes[3] = sim04Pass ? 0 : M19_FAIL_CODES.SIM_19_04_SCHOOL_LANE_SPEED_LIMIT;
    if (!sim04Pass) failCount += 1;

    // SIM-19-05 (195): Exact integer shift ledger conservation
    const sim05Pass = snapshot.ledgerConserved && snapshot.ledgerNetDriftNtd === 0;
    this.results[4] = sim05Pass ? 1 : 0;
    this.failCodes[4] = sim05Pass ? 0 : M19_FAIL_CODES.SIM_19_05_LEDGER_CONSERVATION;
    if (!sim05Pass) failCount += 1;

    // SIM-19-06 (196): Budget gate, PBR manifest, and zero-tofu/trademark text hygiene
    const sim06Pass =
      snapshot.budgetGateMask === 0 &&
      snapshot.manifestValid &&
      snapshot.calloutValid &&
      snapshot.forbiddenTrademarkCount === 0;
    this.results[5] = sim06Pass ? 1 : 0;
    this.failCodes[5] = sim06Pass ? 0 : M19_FAIL_CODES.SIM_19_06_BUDGET_AND_TEXT_HYGIENE;
    if (!sim06Pass) failCount += 1;

    return failCount;
  }
}
