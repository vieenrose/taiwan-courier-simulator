// FILE: src/courier/m17/m17DispatchGrammarAndVerifier.ts

export const M17_PARODY_BRANDS: readonly string[] = [
  "東榮速配",
  "東榮貨運",
  "山貓宅急送",
  "太平洋快送",
  "花東急便",
  "好鄰居智取店",
] as const;

export const DISPATCH_CAT_HARBOR_AUCTION = 0;
export const DISPATCH_CAT_FOEHN_COLD_CHAIN = 1;
export const DISPATCH_CAT_NIGHT_MARKET_CLOSURE = 2;
export const DISPATCH_CAT_HOOK_TURN_SLOWDOWN = 3;
export const DISPATCH_CAT_WEATHER_SLA = 4;
export type DispatchCalloutCategory = 0 | 1 | 2 | 3 | 4;

export const ZONE_HARBOR_AUCTION = "HARBOR_AUCTION" as const;
export const ZONE_NIGHT_MARKET = "NIGHT_MARKET" as const;
export const ZONE_TEMPLE_PRECINCT = "TEMPLE_PRECINCT" as const;
export const ZONE_HUADONG_VALLEY = "HUADONG_VALLEY" as const;

export type M17ZoneId =
  | typeof ZONE_HARBOR_AUCTION
  | typeof ZONE_NIGHT_MARKET
  | typeof ZONE_TEMPLE_PRECINCT
  | typeof ZONE_HUADONG_VALLEY;

export const ZONE_BIT_HARBOR_AUCTION = 1 << 0;
export const ZONE_BIT_NIGHT_MARKET = 1 << 1;
export const ZONE_BIT_TEMPLE_PRECINCT = 1 << 2;
export const ZONE_BIT_HUADONG_VALLEY = 1 << 3;

export interface M17PbrPlateEntry {
  readonly id: string;
  readonly zone: M17ZoneId;
  readonly zoneBit: number;
  readonly sourcePx: 2048;
  readonly runtimeAlbedoNormalPx: 1024;
  readonly runtimeOrmPx: 512;
  readonly normalSpace: "OPENGL_PLUS_Y";
  readonly isAtlas: boolean;
  readonly estimatedVramMb: number;
  readonly residencyPriority: number;
  readonly labelZhTw: string;
}

export const m17PbrPlateManifest: readonly M17PbrPlateEntry[] = [
  {
    id: "pbr_tw_chenggong_harbor_quay_2k",
    zone: ZONE_HARBOR_AUCTION,
    zoneBit: ZONE_BIT_HARBOR_AUCTION,
    sourcePx: 2048,
    runtimeAlbedoNormalPx: 1024,
    runtimeOrmPx: 512,
    normalSpace: "OPENGL_PLUS_Y",
    isAtlas: false,
    estimatedVramMb: 3.1,
    residencyPriority: 6,
    labelZhTw: "成功漁港濕潤水泥碼頭地坪",
  },
  {
    id: "pbr_tw_nightmarket_wet_terrazzo_2k",
    zone: ZONE_NIGHT_MARKET,
    zoneBit: ZONE_BIT_NIGHT_MARKET,
    sourcePx: 2048,
    runtimeAlbedoNormalPx: 1024,
    runtimeOrmPx: 512,
    normalSpace: "OPENGL_PLUS_Y",
    isAtlas: false,
    estimatedVramMb: 3.1,
    residencyPriority: 5,
    labelZhTw: "夜市雨後磨石子騎樓地坪",
  },
  {
    id: "pbr_tw_temple_hongzhuan_granite_2k",
    zone: ZONE_TEMPLE_PRECINCT,
    zoneBit: ZONE_BIT_TEMPLE_PRECINCT,
    sourcePx: 2048,
    runtimeAlbedoNormalPx: 1024,
    runtimeOrmPx: 512,
    normalSpace: "OPENGL_PLUS_Y",
    isAtlas: false,
    estimatedVramMb: 3.0,
    residencyPriority: 4,
    labelZhTw: "廟埕紅磚與花崗岩鋪面",
  },
  {
    id: "pbr_tw_huadong_farm_gravel_shoulder_2k",
    zone: ZONE_HUADONG_VALLEY,
    zoneBit: ZONE_BIT_HUADONG_VALLEY,
    sourcePx: 2048,
    runtimeAlbedoNormalPx: 1024,
    runtimeOrmPx: 512,
    normalSpace: "OPENGL_PLUS_Y",
    isAtlas: false,
    estimatedVramMb: 3.0,
    residencyPriority: 3,
    labelZhTw: "花東縱谷農路碎石路肩",
  },
  {
    id: "pbr_tw_harbor_styrofoam_icebox_atlas_2k",
    zone: ZONE_HARBOR_AUCTION,
    zoneBit: ZONE_BIT_HARBOR_AUCTION,
    sourcePx: 2048,
    runtimeAlbedoNormalPx: 1024,
    runtimeOrmPx: 512,
    normalSpace: "OPENGL_PLUS_Y",
    isAtlas: true,
    estimatedVramMb: 2.9,
    residencyPriority: 2,
    labelZhTw: "漁港保麗龍碎冰漁獲箱圖集",
  },
  {
    id: "pbr_tw_nightmarket_signage_awning_atlas_2k",
    zone: ZONE_NIGHT_MARKET,
    zoneBit: ZONE_BIT_NIGHT_MARKET,
    sourcePx: 2048,
    runtimeAlbedoNormalPx: 1024,
    runtimeOrmPx: 512,
    normalSpace: "OPENGL_PLUS_Y",
    isAtlas: true,
    estimatedVramMb: 2.9,
    residencyPriority: 1,
    labelZhTw: "夜市帆布遮雨棚與攤招圖集",
  },
] as const;

export const M17_BUDGET_LIMITS = {
  maxCareerEstVramMb: 365.0,
  maxMats: 200,
  maxStage2ColdMs: 3200,
  maxResidentZonePlates: 5,
} as const;

export const BUDGET_FAIL_NONE = 0;
export const BUDGET_FAIL_VRAM = 1 << 0;
export const BUDGET_FAIL_MATS = 1 << 1;
export const BUDGET_FAIL_STAGE2_COLD = 1 << 2;
export const BUDGET_FAIL_RESIDENT_PLATES = 1 << 3;
export const BUDGET_FAIL_INVALID_INPUT = 1 << 4;

export interface M17BudgetTelemetry {
  readonly careerEstVramMb: number;
  readonly maxMats: number;
  readonly stage2ColdMs: number;
  readonly residentZonePlates: number;
}

export interface M17BudgetGateResult {
  readonly passed: boolean;
  readonly failMask: number;
}

const HARBOR_AUCTION_LINES: readonly string[] = [
  "成功漁港早市起標完成，請立即確認碎冰保麗龍箱封口後發車",
  "漁港拍賣場鬼頭刀冷鏈急件已出單，請於十五分鐘內離港上台十一線",
  "新港魚市第二輪起標完畢，雙溫層後箱請優先裝載鮮魚保冷貨件",
  "漁港碼頭起標尖峰車多濕滑，裝車完畢請依序由北側出口切出",
];

const FOEHN_COLD_CHAIN_LINES: readonly string[] = [
  "焚風高溫冷鏈警報：台東平地飆破三十八度，雙溫層後箱請縮短開蓋時間",
  "焚風乾熱強襲警告：保溫內襯失溫加速，請優先派送低溫水產與鮮果",
  "高溫焚風冷鏈紅燈：箱溫逼近上限，請切入陰影處停靠並加速最後一哩",
  "焚風警報生效中：請勿於烈日下久停，確保冷鏈保冷時效達標",
];

const NIGHT_MARKET_CLOSURE_LINES: readonly string[] = [
  "夜市封街管制生效，貨車禁入主街，請於外圍轉運點改騎 125cc 接駁配送",
  "夜市徒步區封街中，請改騎 125cc 進入巷弄完成攤商與智取店補貨",
  "晚間夜市封街時段啟動，請切換 125cc 機車並避開主幹道人潮動線",
  "夜市人流管制封街，請以 125cc 低速穿行外圍巷道完成急件簽收",
];

const HOOK_TURN_SLOWDOWN_LINES: readonly string[] = [
  "前方大路口設有兩段式左轉待轉區，請提前收油減速靠右進格",
  "提醒進入待轉區前減速慢行，留意右側公車與後方來車保持安全車距",
  "雨後標線濕滑，進入待轉區請輕含前後煞車平穩降速避免打滑",
  "市區幹道待轉區車流密集，請於三十公尺前減速並確實停等號誌",
];

const WEATHER_SLA_LINES: readonly string[] = [
  "太平洋沿岸陣雨增強，急件時效倒數二十分鐘，請穩速把握安全與準點",
  "花東縱谷農路碎石濕滑，請保留制動緩衝並在時效內完成鄉鎮巡迴簽收",
  "海線側風偏強且路面反光，冷鏈與易碎急件請減速過彎確保零損達交",
  "山海線鋒面過境豪雨特報，請優先完成高時效急件並回報站點簽收狀態",
];

const CALLOUT_POOLS: readonly (readonly string[])[] = [
  HARBOR_AUCTION_LINES,
  FOEHN_COLD_CHAIN_LINES,
  NIGHT_MARKET_CLOSURE_LINES,
  HOOK_TURN_SLOWDOWN_LINES,
  WEATHER_SLA_LINES,
];

const CALLOUT_PREFIX_ZH_TW: readonly string[] = [
  "【漁港起標】",
  "【焚風冷鏈】",
  "【夜市封街】",
  "【待轉減速】",
  "【天候時效】",
];

const STRICT_SIMPLIFIED_CODEPOINTS: Readonly<Uint16Array> = new Uint16Array([
  0x8f66,
  0x8fd0,
  0x9012,
  0x6e14,
  0x98ce,
  0x94fe,
  0x70ed,
  0x533a,
  0x8f6c,
  0x51cf,
  0x8d27,
  0x732b,
  0x4e1c,
  0x8363,
  0x90bb,
  0x62a5,
  0x7ebf,
  0x6e7f,
  0x65f6,
  0x8f6e,
  0x706f,
  0x573a,
  0x95e8,
  0x5f00,
  0x5173,
  0x540e,
  0x6807,
  0x53d1,
  0x88c5,
]);

export function nextDeterministicU32(seed: number): number {
  let x = Number.isFinite(seed) ? seed | 0 : 0x6d2b79f5;
  if (x === 0) {
    x = 0x9e3779b9 | 0;
  }
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  return x >>> 0;
}

export function isValidParodyBrand(brand: string): boolean {
  for (let i = 0; i < M17_PARODY_BRANDS.length; i += 1) {
    if (M17_PARODY_BRANDS[i] === brand) {
      return true;
    }
  }
  return false;
}

export function isZeroTofuTraditionalChinese(text: string): boolean {
  if (typeof text !== "string" || text.length === 0) {
    return false;
  }
  let hasNonWhitespace = false;
  const len = text.length;
  for (let i = 0; i < len; i += 1) {
    const code = text.charCodeAt(i);
    if (code === 0xfffd) {
      return false;
    }
    if (code < 0x20 && code !== 0x09 && code !== 0x0a) {
      return false;
    }
    if (code >= 0xd800 && code <= 0xdfff) {
      return false;
    }
    if (code >= 0xe000 && code <= 0xf8ff) {
      return false;
    }
    if (code !== 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x3000) {
      hasNonWhitespace = true;
    }
    for (let j = 0; j < STRICT_SIMPLIFIED_CODEPOINTS.length; j += 1) {
      if (code === STRICT_SIMPLIFIED_CODEPOINTS[j]) {
        return false;
      }
    }
  }
  return hasNonWhitespace;
}

export function synthesizeDispatchCallout(
  category: DispatchCalloutCategory,
  seed: number,
  brandIndex?: number
): string {
  const safeCat: DispatchCalloutCategory =
    category >= 0 && category <= 4 ? category : DISPATCH_CAT_WEATHER_SLA;
  const r1 = nextDeterministicU32(seed ^ ((safeCat + 1) * 0x45d9f3b));
  const r2 = nextDeterministicU32(r1 ^ 0x27d4eb2d);

  const pool = CALLOUT_POOLS[safeCat];
  const lineIdx = r1 % pool.length;
  const resolvedBrandIdx =
    brandIndex !== undefined && Number.isFinite(brandIndex)
      ? Math.abs(Math.trunc(brandIndex)) % M17_PARODY_BRANDS.length
      : r2 % M17_PARODY_BRANDS.length;

  return `${CALLOUT_PREFIX_ZH_TW[safeCat]}${M17_PARODY_BRANDS[resolvedBrandIdx]}調度：${pool[lineIdx]}`;
}

export function checkBudgetGateMask(
  careerEstVramMb: number,
  maxMats: number,
  stage2ColdMs: number,
  residentZonePlates: number
): number {
  if (
    !Number.isFinite(careerEstVramMb) ||
    !Number.isFinite(maxMats) ||
    !Number.isFinite(stage2ColdMs) ||
    !Number.isFinite(residentZonePlates) ||
    careerEstVramMb < 0 ||
    maxMats < 0 ||
    stage2ColdMs < 0 ||
    residentZonePlates < 0
  ) {
    return BUDGET_FAIL_INVALID_INPUT;
  }

  let failMask = BUDGET_FAIL_NONE;
  if (careerEstVramMb > M17_BUDGET_LIMITS.maxCareerEstVramMb) {
    failMask |= BUDGET_FAIL_VRAM;
  }
  if (maxMats > M17_BUDGET_LIMITS.maxMats) {
    failMask |= BUDGET_FAIL_MATS;
  }
  if (stage2ColdMs > M17_BUDGET_LIMITS.maxStage2ColdMs) {
    failMask |= BUDGET_FAIL_STAGE2_COLD;
  }
  if (residentZonePlates > M17_BUDGET_LIMITS.maxResidentZonePlates) {
    failMask |= BUDGET_FAIL_RESIDENT_PLATES;
  }
  return failMask;
}

export function evaluateBudgetGates(telemetry: M17BudgetTelemetry): M17BudgetGateResult {
  const failMask = checkBudgetGateMask(
    telemetry.careerEstVramMb,
    telemetry.maxMats,
    telemetry.stage2ColdMs,
    telemetry.residentZonePlates
  );
  return {
    passed: failMask === BUDGET_FAIL_NONE,
    failMask,
  };
}

export function selectResidentPlateMask(activeZoneMask: number): number {
  const safeMask = Number.isFinite(activeZoneMask) ? activeZoneMask & 0x0f : 0;
  let candidateMask = 0;
  let count = 0;

  for (let i = 0; i < m17PbrPlateManifest.length; i += 1) {
    if ((safeMask & m17PbrPlateManifest[i].zoneBit) !== 0) {
      candidateMask |= 1 << i;
      count += 1;
    }
  }

  while (count > M17_BUDGET_LIMITS.maxResidentZonePlates) {
    let evictIdx = -1;
    let lowestPrio = 0x7fffffff;
    for (let i = 0; i < m17PbrPlateManifest.length; i += 1) {
      if ((candidateMask & (1 << i)) !== 0) {
        const prio = m17PbrPlateManifest[i].residencyPriority;
        if (prio < lowestPrio) {
          lowestPrio = prio;
          evictIdx = i;
        }
      }
    }
    if (evictIdx < 0) {
      break;
    }
    candidateMask &= ~(1 << evictIdx);
    count -= 1;
  }

  return candidateMask;
}

export function countBitsU32(mask: number): number {
  let v = mask >>> 0;
  let c = 0;
  while (v !== 0) {
    v &= v - 1;
    c += 1;
  }
  return c;
}

export function estimateResidentManifestVramMb(residentPlateMask: number): number {
  const safeMask = Number.isFinite(residentPlateMask) ? residentPlateMask >>> 0 : 0;
  let total = 0;
  for (let i = 0; i < m17PbrPlateManifest.length; i += 1) {
    if ((safeMask & (1 << i)) !== 0) {
      total += m17PbrPlateManifest[i].estimatedVramMb;
    }
  }
  return Math.round(total * 100) / 100;
}

export function verifyManifestMetadata(): boolean {
  if (m17PbrPlateManifest.length !== 6) {
    return false;
  }
  for (let i = 0; i < m17PbrPlateManifest.length; i += 1) {
    const p = m17PbrPlateManifest[i];
    if (p.sourcePx !== 2048) {
      return false;
    }
    if (p.runtimeAlbedoNormalPx !== 1024) {
      return false;
    }
    if (p.runtimeOrmPx !== 512) {
      return false;
    }
    if (p.normalSpace !== "OPENGL_PLUS_Y") {
      return false;
    }
    if (!Number.isFinite(p.estimatedVramMb) || p.estimatedVramMb <= 0) {
      return false;
    }
    if (!isZeroTofuTraditionalChinese(p.labelZhTw)) {
      return false;
    }
  }
  return true;
}

export const SIM_17_01_COLD_CHAIN = 0;
export const SIM_17_02_NIGHT_MARKET_ROUTING = 1;
export const SIM_17_03_FRAGILITY_MOISTURE = 2;
export const SIM_17_04_MAINT_ECONOMY = 3;
export const SIM_17_05_DISPATCH_GRAMMAR = 4;
export const SIM_17_06_PBR_BUDGET_GATES = 5;
export const SIM_17_INVARIANT_COUNT = 6;

export const SIM_17_INVARIANT_IDS: readonly string[] = [
  "SIM-17-01",
  "SIM-17-02",
  "SIM-17-03",
  "SIM-17-04",
  "SIM-17-05",
  "SIM-17-06",
] as const;

export const SIM_17_INVARIANT_NAMES_ZH_TW: readonly string[] = [
  "漁港起標與焚風冷鏈溫控不變量",
  "夜市封街改騎 125 與待轉減速路由不變量",
  "包裹防摔與防潮邊界守恆不變量",
  "T0 125cc 維保法規與車庫 NT$ 守恆不變量",
  "零豆腐字繁體中文與虛構品牌文法不變量",
  "NB3 2K 材質盤與硬體預算閘門不變量",
] as const;

export interface M17SimulationSnapshot {
  readonly boxTempC: number;
  readonly maxAllowedTempC: number;
  readonly nightMarketClosed: boolean;
  readonly usingScooter125: boolean;
  readonly detourEtaSec: number;
  readonly parcelIntegrity01: number;
  readonly parcelMoisture01: number;
  readonly rearTreadMm: number;
  readonly fuelLiters: number;
  readonly balanceNtd: number;
  readonly expectedConservedBalanceNtd: number;
  readonly dispatchCallout: string;
  readonly dispatchBrand: string;
  readonly careerEstVramMb: number;
  readonly maxMats: number;
  readonly stage2ColdMs: number;
  readonly residentZonePlates: number;
}

export class M17InvariantVerifier {
  public readonly results: Uint8Array;
  public readonly failCodes: Int32Array;
  public lastPassCount: number;

  public constructor() {
    this.results = new Uint8Array(SIM_17_INVARIANT_COUNT);
    this.failCodes = new Int32Array(SIM_17_INVARIANT_COUNT);
    this.lastPassCount = 0;
  }

  public verifyAllInPlace(snapshot: M17SimulationSnapshot): number {
    let passCount = 0;

    const sim01Pass =
      Number.isFinite(snapshot.boxTempC) &&
      Number.isFinite(snapshot.maxAllowedTempC) &&
      snapshot.boxTempC >= -30 &&
      snapshot.boxTempC <= snapshot.maxAllowedTempC;
    this.results[SIM_17_01_COLD_CHAIN] = sim01Pass ? 1 : 0;
    this.failCodes[SIM_17_01_COLD_CHAIN] = sim01Pass ? 0 : 101;
    if (sim01Pass) {
      passCount += 1;
    }

    const sim02Pass =
      Number.isFinite(snapshot.detourEtaSec) &&
      snapshot.detourEtaSec >= 0 &&
      (!snapshot.nightMarketClosed || snapshot.usingScooter125);
    this.results[SIM_17_02_NIGHT_MARKET_ROUTING] = sim02Pass ? 1 : 0;
    this.failCodes[SIM_17_02_NIGHT_MARKET_ROUTING] = sim02Pass ? 0 : 102;
    if (sim02Pass) {
      passCount += 1;
    }

    const sim03Pass =
      Number.isFinite(snapshot.parcelIntegrity01) &&
      Number.isFinite(snapshot.parcelMoisture01) &&
      snapshot.parcelIntegrity01 >= 0 &&
      snapshot.parcelIntegrity01 <= 1 &&
      snapshot.parcelMoisture01 >= 0 &&
      snapshot.parcelMoisture01 <= 1;
    this.results[SIM_17_03_FRAGILITY_MOISTURE] = sim03Pass ? 1 : 0;
    this.failCodes[SIM_17_03_FRAGILITY_MOISTURE] = sim03Pass ? 0 : 103;
    if (sim03Pass) {
      passCount += 1;
    }

    const sim04Pass =
      Number.isFinite(snapshot.rearTreadMm) &&
      Number.isFinite(snapshot.fuelLiters) &&
      Number.isFinite(snapshot.balanceNtd) &&
      Number.isFinite(snapshot.expectedConservedBalanceNtd) &&
      snapshot.rearTreadMm >= 0.8 &&
      snapshot.fuelLiters >= 0 &&
      Math.trunc(snapshot.balanceNtd) === Math.trunc(snapshot.expectedConservedBalanceNtd);
    this.results[SIM_17_04_MAINT_ECONOMY] = sim04Pass ? 1 : 0;
    this.failCodes[SIM_17_04_MAINT_ECONOMY] = sim04Pass ? 0 : 104;
    if (sim04Pass) {
      passCount += 1;
    }

    const sim05Pass =
      isValidParodyBrand(snapshot.dispatchBrand) &&
      isZeroTofuTraditionalChinese(snapshot.dispatchCallout) &&
      snapshot.dispatchCallout.includes(snapshot.dispatchBrand);
    this.results[SIM_17_05_DISPATCH_GRAMMAR] = sim05Pass ? 1 : 0;
    this.failCodes[SIM_17_05_DISPATCH_GRAMMAR] = sim05Pass ? 0 : 105;
    if (sim05Pass) {
      passCount += 1;
    }

    const budgetFailMask = checkBudgetGateMask(
      snapshot.careerEstVramMb,
      snapshot.maxMats,
      snapshot.stage2ColdMs,
      snapshot.residentZonePlates
    );
    const sim06Pass = verifyManifestMetadata() && budgetFailMask === BUDGET_FAIL_NONE;
    this.results[SIM_17_06_PBR_BUDGET_GATES] = sim06Pass ? 1 : 0;
    this.failCodes[SIM_17_06_PBR_BUDGET_GATES] = sim06Pass ? 0 : 1060 + budgetFailMask;
    if (sim06Pass) {
      passCount += 1;
    }

    this.lastPassCount = passCount;
    return passCount;
  }

  public allPassed(): boolean {
    return this.lastPassCount === SIM_17_INVARIANT_COUNT;
  }
}
