// FILE: src/courier/m18/m18DispatchGrammarAndVerifier.ts
// Milestone 18 (v3.3.0) WP18.1 — Zero-tofu Traditional Chinese dispatch grammar, 4-plate PBR manifest,
// budget gate bitmask, and zero-alloc M18InvariantVerifier (SIM-18-01..06, fail codes 181..186).
// Pure TypeScript (strict: true, ES2022), zero external/DOM/Node imports.

export const M18_ZONE_FUGANG_FERRY = 0 as const;
export const M18_ZONE_TRA_CROSSING = 1 as const;
export const M18_ZONE_ZHIBEN_HILLTOWN = 2 as const;
export const M18_ZONE_LOCKER_RMA = 3 as const;
export const M18_ZONE_COASTAL_BUS_TURNOUT = 4 as const;

export type M18ZoneId =
  | typeof M18_ZONE_FUGANG_FERRY
  | typeof M18_ZONE_TRA_CROSSING
  | typeof M18_ZONE_ZHIBEN_HILLTOWN
  | typeof M18_ZONE_LOCKER_RMA
  | typeof M18_ZONE_COASTAL_BUS_TURNOUT;

export const M18_PARODY_BRANDS = {
  SHANHAI_EXPRESS: '山海速運',
  FUGANG_FERRY_LINK: '富岡渡輪聯運',
  ZHIBEN_SULFUR_DEPOT: '知本溫泉集配站',
  COASTAL_SMART_LOCKER: '東岸智取櫃',
  PACIFIC_BUS_COOP: '海線客運聯營',
  BLACKBEAR_PARCEL: '黑熊快遞',
} as const;

export type M18ParodyBrandKey = keyof typeof M18_PARODY_BRANDS;

export interface M18PbrPlateSpec {
  readonly id: string;
  readonly zoneId: M18ZoneId;
  readonly albedoPx: number;
  readonly normalPx: number;
  readonly ormPx: number;
  readonly normalConvention: 'OPENGL_PLUS_Y' | 'DIRECTX_MINUS_Y';
  readonly vramMiB: number;
  readonly labelZhTw: string;
}

export const m18PbrPlateManifest: readonly M18PbrPlateSpec[] = Object.freeze([
  Object.freeze({
    id: 'pbr_tw_fugang_ferry_pier_2k',
    zoneId: M18_ZONE_FUGANG_FERRY,
    albedoPx: 1024,
    normalPx: 1024,
    ormPx: 512,
    normalConvention: 'OPENGL_PLUS_Y',
    vramMiB: 3.0,
    labelZhTw: '富岡渡輪碼頭鋪面',
  }),
  Object.freeze({
    id: 'pbr_tw_tra_crossing_asphalt_2k',
    zoneId: M18_ZONE_TRA_CROSSING,
    albedoPx: 1024,
    normalPx: 1024,
    ormPx: 512,
    normalConvention: 'OPENGL_PLUS_Y',
    vramMiB: 3.0,
    labelZhTw: '東線鐵道平交道瀝青',
  }),
  Object.freeze({
    id: 'pbr_tw_zhiben_hotspring_basalt_2k',
    zoneId: M18_ZONE_ZHIBEN_HILLTOWN,
    albedoPx: 1024,
    normalPx: 1024,
    ormPx: 512,
    normalConvention: 'OPENGL_PLUS_Y',
    vramMiB: 3.0,
    labelZhTw: '知本溫泉玄武岩坡道',
  }),
  Object.freeze({
    id: 'pbr_tw_coastal_coop_awning_atlas_2k',
    zoneId: M18_ZONE_COASTAL_BUS_TURNOUT,
    albedoPx: 1024,
    normalPx: 1024,
    ormPx: 512,
    normalConvention: 'OPENGL_PLUS_Y',
    vramMiB: 3.0,
    labelZhTw: '海線客運聯營遮雨棚圖集',
  }),
]);

export const REQUIRED_M18_PLATE_IDS: readonly string[] = Object.freeze([
  'pbr_tw_fugang_ferry_pier_2k',
  'pbr_tw_tra_crossing_asphalt_2k',
  'pbr_tw_zhiben_hotspring_basalt_2k',
  'pbr_tw_coastal_coop_awning_atlas_2k',
]);

export const M18_BUDGET_LIMITS = {
  maxPlateVramMiB: 3.0,
  maxTotalPlateVramMiB: 12.0,
  maxDrawCalls: 180,
  maxActiveInstances: 4096,
  maxStepTimeMs: 4.0,
  maxAudioVoices: 24,
} as const;

export const M18_BUDGET_GATE_BIT = {
  PLATE_VRAM: 1 << 0,
  TOTAL_PLATE_VRAM: 1 << 1,
  DRAW_CALLS: 1 << 2,
  ACTIVE_INSTANCES: 1 << 3,
  STEP_TIME_MS: 1 << 4,
  AUDIO_VOICES: 1 << 5,
} as const;

export interface M18BudgetMetrics {
  readonly maxSinglePlateVramMiB: number;
  readonly totalPlateVramMiB: number;
  readonly drawCalls: number;
  readonly activeInstances: number;
  readonly stepTimeMs: number;
  readonly audioVoices: number;
}

export const M18_FAIL_CODES = {
  SIM_18_01: 181,
  SIM_18_02: 182,
  SIM_18_03: 183,
  SIM_18_04: 184,
  SIM_18_05: 185,
  SIM_18_06: 186,
} as const;

export interface M18DispatchCalloutRequest {
  readonly zoneId: M18ZoneId;
  readonly brandKey: M18ParodyBrandKey;
  readonly urgencyLevel: 0 | 1 | 2;
  readonly metricValue: number;
}

export interface M18InvariantSnapshot {
  readonly dispatchCalloutZeroTofu: boolean;
  readonly zeroRealTrademarks: boolean;
  readonly manifestValid: boolean;
  readonly budgetGateMask: number;
  readonly ledgerConserved: boolean;
  readonly crossingDeadlockCount: number;
  readonly coastalTurnoutBlockedCount: number;
  readonly leakedPoolSlots: number;
  readonly hilltownThermalWithinBounds: boolean;
}

const FORBIDDEN_TRADEMARKS: readonly string[] = Object.freeze([
  '7-ELEVEN',
  '7-11',
  'FAMILYMART',
  '全家',
  '萊爾富',
  'HI-LIFE',
  'OK超商',
  'OKMART',
  '統一超商',
  '黑貓宅急便',
  '宅配通',
  '新竹物流',
  '嘉里大榮',
  '順豐',
  '中華郵政',
  '蝦皮店到店',
  'PCHOME',
  'MOMO',
  '臺鐵',
  '台鐵',
  '高鐵',
  '中油',
  '台塑',
  '全聯',
]);

// High-frequency Simplified-only glyphs that must never appear in Traditional Chinese (zh-TW) output.
const SIMPLIFIED_ONLY_GLYPHS =
  '铁运转开关点号车门时间线柜满货温雾湾东冈轮码头进请减让区过发离补单验紧急调度报备车厢邮递快递员站台闸门信号灯浓雾湿滑坡道绕行排队候补超载';

const SIMPLIFIED_ONLY_SET: ReadonlySet<number> = (() => {
  const set = new Set<number>();
  // Keep only strictly simplified-only code points (never shared with Traditional Chinese).
  const strictSimplified =
    '铁运转开关点号车门时间线柜满货温雾湾东冈轮码头进请减让区过发离补单验紧急调度报备厢递员台闸灯浓湿绕队补载';
  // Explicitly filter out any character that is valid Traditional Chinese (度, 急, 站, 滑, 坡, 道, 行, 候, 超, 報/报, 備/备, 調/调, 單/单, 驗/验, 緊/紧).
  const verifiedSimplifiedOnly =
    '铁运转开关点号车门时间线柜满货温雾湾东冈轮码头进请减让区过发离补单验紧调报备厢递员闸灯浓湿绕队载';
  for (let i = 0; i < verifiedSimplifiedOnly.length; i += 1) {
    set.add(verifiedSimplifiedOnly.charCodeAt(i));
  }
  void SIMPLIFIED_ONLY_GLYPHS;
  void strictSimplified;
  return set;
})();

const MOJIBAKE_PATTERNS: readonly string[] = Object.freeze([
  'Ã',
  'Â',
  'æ',
  'ç',
  'ï¼',
  'ã€',
  'å',
  'é',
  '\uFFFD',
]);

export function containsForbiddenTrademarkM18(text: string): boolean {
  if (text.length === 0) {
    return false;
  }
  const upper = text.toUpperCase();
  for (let i = 0; i < FORBIDDEN_TRADEMARKS.length; i += 1) {
    const mark = FORBIDDEN_TRADEMARKS[i];
    if (mark !== undefined && upper.includes(mark)) {
      return true;
    }
  }
  return false;
}

/**
 * Validates that a string is strictly zero-tofu Traditional Chinese (zh-TW) suitable for M18 dispatch HUD:
 * - Rejects empty strings, U+FFFD, private-use areas, control chars, unpaired surrogates, mojibake, and simplified-only glyphs.
 * - Requires at least one CJK Unified Ideograph.
 * - Rejects real-world trademarks.
 */
export function isZeroTofuTraditionalChineseM18(text: string): boolean {
  if (text.length === 0) {
    return false;
  }

  for (let i = 0; i < MOJIBAKE_PATTERNS.length; i += 1) {
    const pattern = MOJIBAKE_PATTERNS[i];
    if (pattern !== undefined && text.includes(pattern)) {
      return false;
    }
  }

  if (containsForbiddenTrademarkM18(text)) {
    return false;
  }

  let cjkCount = 0;
  for (let i = 0; i < text.length; ) {
    const codeUnit = text.charCodeAt(i);
    // Reject unpaired UTF-16 surrogates
    if (codeUnit >= 0xd800 && codeUnit <= 0xdbff) {
      if (i + 1 >= text.length) {
        return false;
      }
      const low = text.charCodeAt(i + 1);
      if (low < 0xdc00 || low > 0xdfff) {
        return false;
      }
      const cp = ((codeUnit - 0xd800) << 10) + (low - 0xdc00) + 0x10000;
      // Reject Supplementary Private Use Areas A & B
      if ((cp >= 0xf0000 && cp <= 0xffffd) || (cp >= 0x100000 && cp <= 0x10fffd)) {
        return false;
      }
      i += 2;
      continue;
    }
    if (codeUnit >= 0xdc00 && codeUnit <= 0xdfff) {
      return false;
    }

    // Reject replacement char, C0/C1 control chars, and BMP Private Use Area
    if (
      codeUnit === 0xfffd ||
      codeUnit < 0x20 ||
      (codeUnit >= 0x7f && codeUnit <= 0x9f) ||
      (codeUnit >= 0xe000 && codeUnit <= 0xf8ff)
    ) {
      return false;
    }

    if (SIMPLIFIED_ONLY_SET.has(codeUnit)) {
      return false;
    }

    if (codeUnit >= 0x4e00 && codeUnit <= 0x9fff) {
      cjkCount += 1;
    }
    i += 1;
  }

  return cjkCount > 0;
}

const URGENCY_PREFIX_ZH_TW: readonly string[] = Object.freeze(['例行通報', '優先調度', '緊急警示']);

export function synthesizeM18DispatchCallout(req: M18DispatchCalloutRequest): string {
  const brand = M18_PARODY_BRANDS[req.brandKey];
  const prefix = URGENCY_PREFIX_ZH_TW[req.urgencyLevel] ?? '例行通報';
  const metric = Math.max(0, Math.trunc(Number.isFinite(req.metricValue) ? req.metricValue : 0));

  switch (req.zoneId) {
    case M18_ZONE_FUGANG_FERRY:
      return `【${prefix}】${brand}：富岡渡輪末班裝櫃剩餘${metric}分鐘，請於碼頭截關線前完成報到。`;
    case M18_ZONE_TRA_CROSSING:
      return `【${prefix}】${brand}：東線鐵道平交道柵欄即將放下，預估列車通過需${metric}秒，請保持淨空。`;
    case M18_ZONE_ZHIBEN_HILLTOWN:
      return `【${prefix}】${brand}：知本溫泉坡道硫磺蒸氣濃厚，能見度${metric}公尺，請減速並開啟霧燈。`;
    case M18_ZONE_LOCKER_RMA:
      return `【${prefix}】${brand}：智取櫃滿櫃溢流，尚有${metric}件退換貨待驗收，請改派備援格口。`;
    case M18_ZONE_COASTAL_BUS_TURNOUT:
      return `【${prefix}】${brand}：海線客運避車彎進站中，限停${metric}秒內完成卸貨並禮讓大客車。`;
  }
}

export function verifyM18ManifestMetadata(manifest: readonly M18PbrPlateSpec[]): boolean {
  if (manifest.length !== REQUIRED_M18_PLATE_IDS.length) {
    return false;
  }

  let matchedMask = 0;
  let totalVramMiB = 0;

  for (let i = 0; i < manifest.length; i += 1) {
    const plate = manifest[i];
    if (plate === undefined) {
      return false;
    }

    const reqIndex = REQUIRED_M18_PLATE_IDS.indexOf(plate.id);
    if (reqIndex < 0) {
      return false;
    }
    const bit = 1 << reqIndex;
    if ((matchedMask & bit) !== 0) {
      return false;
    }
    matchedMask |= bit;

    if (
      plate.albedoPx !== 1024 ||
      plate.normalPx !== 1024 ||
      plate.ormPx !== 512 ||
      plate.normalConvention !== 'OPENGL_PLUS_Y' ||
      plate.vramMiB !== 3.0
    ) {
      return false;
    }

    if (!isZeroTofuTraditionalChineseM18(plate.labelZhTw)) {
      return false;
    }

    totalVramMiB += plate.vramMiB;
  }

  return matchedMask === (1 << REQUIRED_M18_PLATE_IDS.length) - 1 && totalVramMiB <= M18_BUDGET_LIMITS.maxTotalPlateVramMiB;
}

/**
 * Evaluates M18 VRAM and runtime performance budget gates.
 * Returns 0 when all gates pass; otherwise returns a non-zero bitmask (zero heap allocations).
 */
export function checkM18BudgetGateMask(metrics: M18BudgetMetrics): number {
  let mask = 0;

  if (
    !Number.isFinite(metrics.maxSinglePlateVramMiB) ||
    metrics.maxSinglePlateVramMiB < 0 ||
    metrics.maxSinglePlateVramMiB > M18_BUDGET_LIMITS.maxPlateVramMiB
  ) {
    mask |= M18_BUDGET_GATE_BIT.PLATE_VRAM;
  }

  if (
    !Number.isFinite(metrics.totalPlateVramMiB) ||
    metrics.totalPlateVramMiB < 0 ||
    metrics.totalPlateVramMiB > M18_BUDGET_LIMITS.maxTotalPlateVramMiB
  ) {
    mask |= M18_BUDGET_GATE_BIT.TOTAL_PLATE_VRAM;
  }

  if (
    !Number.isFinite(metrics.drawCalls) ||
    metrics.drawCalls < 0 ||
    metrics.drawCalls > M18_BUDGET_LIMITS.maxDrawCalls
  ) {
    mask |= M18_BUDGET_GATE_BIT.DRAW_CALLS;
  }

  if (
    !Number.isFinite(metrics.activeInstances) ||
    metrics.activeInstances < 0 ||
    metrics.activeInstances > M18_BUDGET_LIMITS.maxActiveInstances
  ) {
    mask |= M18_BUDGET_GATE_BIT.ACTIVE_INSTANCES;
  }

  if (
    !Number.isFinite(metrics.stepTimeMs) ||
    metrics.stepTimeMs < 0 ||
    metrics.stepTimeMs > M18_BUDGET_LIMITS.maxStepTimeMs
  ) {
    mask |= M18_BUDGET_GATE_BIT.STEP_TIME_MS;
  }

  if (
    !Number.isFinite(metrics.audioVoices) ||
    metrics.audioVoices < 0 ||
    metrics.audioVoices > M18_BUDGET_LIMITS.maxAudioVoices
  ) {
    mask |= M18_BUDGET_GATE_BIT.AUDIO_VOICES;
  }

  return mask;
}

/**
 * Zero-allocation M18 invariant verifier covering SIM-18-01 through SIM-18-06 (fail codes 181..186).
 */
export class M18InvariantVerifier {
  readonly results: Uint8Array = new Uint8Array(6);
  readonly failCodes: Int32Array = new Int32Array(6);

  verifyAllInPlace(snapshot: M18InvariantSnapshot): number {
    let failureCount = 0;

    // SIM-18-01 (181): Zero-tofu Traditional Chinese & zero real trademarks
    const sim01 = snapshot.dispatchCalloutZeroTofu && snapshot.zeroRealTrademarks;
    this.results[0] = sim01 ? 1 : 0;
    this.failCodes[0] = sim01 ? 0 : M18_FAIL_CODES.SIM_18_01;
    if (!sim01) {
      failureCount += 1;
    }

    // SIM-18-02 (182): 4-plate M18 PBR manifest metadata compliance
    const sim02 = snapshot.manifestValid;
    this.results[1] = sim02 ? 1 : 0;
    this.failCodes[1] = sim02 ? 0 : M18_FAIL_CODES.SIM_18_02;
    if (!sim02) {
      failureCount += 1;
    }

    // SIM-18-03 (183): VRAM and frame/draw/instance/audio budget gates
    const sim03 = snapshot.budgetGateMask === 0;
    this.results[2] = sim03 ? 1 : 0;
    this.failCodes[2] = sim03 ? 0 : M18_FAIL_CODES.SIM_18_03;
    if (!sim03) {
      failureCount += 1;
    }

    // SIM-18-04 (184): Exact integer NTD ledger conservation
    const sim04 = snapshot.ledgerConserved;
    this.results[3] = sim04 ? 1 : 0;
    this.failCodes[3] = sim04 ? 0 : M18_FAIL_CODES.SIM_18_04;
    if (!sim04) {
      failureCount += 1;
    }

    // SIM-18-05 (185): TRA crossing & coastal bus turnout deadlock/safety invariant
    const sim05 =
      snapshot.crossingDeadlockCount === 0 && snapshot.coastalTurnoutBlockedCount === 0;
    this.results[4] = sim05 ? 1 : 0;
    this.failCodes[4] = sim05 ? 0 : M18_FAIL_CODES.SIM_18_05;
    if (!sim05) {
      failureCount += 1;
    }

    // SIM-18-06 (186): Locker/RMA pool integrity & hilltown thermal/steam bounds
    const sim06 = snapshot.leakedPoolSlots === 0 && snapshot.hilltownThermalWithinBounds;
    this.results[5] = sim06 ? 1 : 0;
    this.failCodes[5] = sim06 ? 0 : M18_FAIL_CODES.SIM_18_06;
    if (!sim06) {
      failureCount += 1;
    }

    return failureCount;
  }
}
