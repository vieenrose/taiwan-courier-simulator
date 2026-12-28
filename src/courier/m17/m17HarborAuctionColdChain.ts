// FILE: src/courier/m17/m17HarborAuctionColdChain.ts
// M17: 成功新港漁市場 15:00–16:30 拍賣冷鏈模組（純 TypeScript、零 GC 熱路徑）

export const AUCTION_PHASE = {
  CLOSED: 0,
  STAGING: 1,
  LIVE_AUCTION: 2,
  POST_DISPATCH: 3,
} as const;

export type AuctionPhase = (typeof AUCTION_PHASE)[keyof typeof AUCTION_PHASE];

export const FISH_SPECIES = {
  SAILFISH: 0,
  MAHI_MAHI: 1,
  YELLOWFIN_TUNA: 2,
} as const;

export type FishSpeciesId = (typeof FISH_SPECIES)[keyof typeof FISH_SPECIES];

export const COOLING_MODE = {
  AMBIENT_QUAY: 0,
  ICE_SLURRY: 1,
  REEFER_MINUS_18: 2,
} as const;

export type CoolingModeId = (typeof COOLING_MODE)[keyof typeof COOLING_MODE];

export const LOT_STATUS = {
  EMPTY: 0,
  BIDDING: 1,
  WON_STAGED: 2,
  LOADED: 3,
  SPOILED: 4,
  REJECTED_COD: 5,
} as const;

export type LotStatusId = (typeof LOT_STATUS)[keyof typeof LOT_STATUS];

export const MANIFEST_ERR = {
  NONE: 0,
  INVALID_SLOT: 1 << 0,
  COD_FORBIDDEN: 1 << 1,
  UNPAID: 1 << 2,
  SPOILED: 1 << 3,
  OVER_TEMP: 1 << 4,
  INVALID_CARRIER: 1 << 5,
} as const;

export interface FishSpeciesSpec {
  readonly id: FishSpeciesId;
  readonly nameZh: string;
  readonly minMassKg: number;
  readonly maxMassKg: number;
  readonly basePricePerKgNtd: number;
  readonly safeCoreTempC: number;
  readonly spoilCoreTempC: number;
  readonly thermalDecayPerSec: number;
  readonly defaultIceRatio: number;
}

export interface CoolingProfileSpec {
  readonly id: CoolingModeId;
  readonly labelZh: string;
  readonly targetTempC: number;
  readonly maxDispatchTempC: number;
  readonly heatTransferRatePerSec: number;
  readonly iceMeltConductance: number;
  readonly refreezeRateKgPerSec: number;
}

export const HARBOR_AUCTION_WINDOW = {
  marketNameZh: "成功新港漁市場",
  locationZh: "臺東縣成功鎮新港漁港",
  stagingStartSec: 14 * 3600 + 45 * 60, // 14:45 (53100)
  auctionStartSec: 15 * 3600,           // 15:00 (54000)
  auctionEndSec: 16 * 3600 + 30 * 60,   // 16:30 (59400)
  dispatchCutoffSec: 16 * 3600 + 45 * 60, // 16:45 (60300)
  maxLots: 24,
  defaultSeed: 17051530,
  maxDtSec: 10,
  minAmbientC: -30,
  maxAmbientC: 55,
  meltwaterRetentionRatio: 0.72,
  minDispatchFreshness01: 0.35,
  maxSloshLateralOffsetM: 0.28,
} as const;

export const AUCTION_PHASE_LABELS_ZH: readonly string[] = [
  "休市（非拍賣時段）",
  "進場整貨備冰中（14:45–15:00）",
  "成功新港漁市場喊價拍賣中（15:00–16:30）",
  "拍賣結束冷鏈出貨中（16:30–16:45）",
];

export const PARODY_COLD_CHAIN_CARRIERS: readonly string[] = [
  "東榮速配",
  "東榮貨運",
  "山貓宅急送",
  "太平洋快送",
  "花東急便",
  "好鄰居智取店",
];

export const FISH_SPECIES_TABLE: readonly FishSpeciesSpec[] = [
  {
    id: FISH_SPECIES.SAILFISH,
    nameZh: "白肉旗魚",
    minMassKg: 28,
    maxMassKg: 64,
    basePricePerKgNtd: 420,
    safeCoreTempC: 2.0,
    spoilCoreTempC: 11.0,
    thermalDecayPerSec: 0.00042,
    defaultIceRatio: 0.42,
  },
  {
    id: FISH_SPECIES.MAHI_MAHI,
    nameZh: "鬼頭刀",
    minMassKg: 12,
    maxMassKg: 34,
    basePricePerKgNtd: 210,
    safeCoreTempC: 3.0,
    spoilCoreTempC: 12.5,
    thermalDecayPerSec: 0.00036,
    defaultIceRatio: 0.38,
  },
  {
    id: FISH_SPECIES.YELLOWFIN_TUNA,
    nameZh: "黃鰭鮪",
    minMassKg: 35,
    maxMassKg: 78,
    basePricePerKgNtd: 520,
    safeCoreTempC: 1.5,
    spoilCoreTempC: 9.5,
    thermalDecayPerSec: 0.0005,
    defaultIceRatio: 0.48,
  },
];

export const COOLING_MODE_TABLE: readonly CoolingProfileSpec[] = [
  {
    id: COOLING_MODE.AMBIENT_QUAY,
    labelZh: "碼頭常溫曝露",
    targetTempC: 28.0,
    maxDispatchTempC: 4.0,
    heatTransferRatePerSec: 0.0032,
    iceMeltConductance: 0.00095,
    refreezeRateKgPerSec: 0,
  },
  {
    id: COOLING_MODE.ICE_SLURRY,
    labelZh: "碎冰海水箱保鮮",
    targetTempC: 0.5,
    maxDispatchTempC: 3.5,
    heatTransferRatePerSec: 0.0024,
    iceMeltConductance: 0.00028,
    refreezeRateKgPerSec: 0,
  },
  {
    id: COOLING_MODE.REEFER_MINUS_18,
    labelZh: "-18°C 冷凍廂車",
    targetTempC: -18.0,
    maxDispatchTempC: -12.0,
    heatTransferRatePerSec: 0.0045,
    iceMeltConductance: 0,
    refreezeRateKgPerSec: 0.008,
  },
];

export const MANIFEST_ERROR_MESSAGES_ZH = {
  ok: "預付冷鏈託運單驗證通過（免代收貨款）",
  invalidSlot: "無效的漁獲拍賣批號",
  codForbidden: "成功新港漁獲冷鏈僅限預付，拒收代收貨款（COD）",
  unpaid: "尚未完成預付結算，禁止裝車出貨",
  spoiled: "漁獲鮮度不足或已變質，禁止冷鏈配送",
  overTemp: "中心溫度超過該冷鏈溫層上限，須重新覆冰或轉入冷凍車",
  invalidCarrier: "託運承攬品牌無效",
} as const;

export interface AuctionStepOutput {
  phase: AuctionPhase;
  phaseLabelZh: string;
  windowProgress01: number;
  activeLotCount: number;
  spoiledLotCount: number;
  totalFishMassKg: number;
  totalIceMassKg: number;
  totalMeltwaterKg: number;
  totalCargoMassKg: number;
  cgShiftLateralM: number;
  meanCoreTempC: number;
  meanFreshness01: number;
  ambientClampedC: number;
}

export interface ManifestValidationOutput {
  lotIndex: number;
  valid: boolean;
  errorMask: number;
  messageZh: string;
  carrierNameZh: string;
}

export interface ManifestBatchOutput {
  totalChecked: number;
  approvedCount: number;
  rejectedCount: number;
  codRejectedCount: number;
  spoiledRejectedCount: number;
  overTempRejectedCount: number;
}

export interface HarborAuctionState {
  readonly capacity: number;
  readonly rngState: Uint32Array;
  readonly lotSpecies: Uint8Array;
  readonly lotCoolingMode: Uint8Array;
  readonly lotStatus: Uint8Array;
  readonly lotCarrierIndex: Uint8Array;
  readonly lotPrepaidFlags: Uint8Array;
  readonly lotCodAmountNtd: Int32Array;
  readonly lotBidPriceNtd: Int32Array;
  readonly lotReleaseSec: Float64Array;
  readonly lotCoreTempC: Float32Array;
  readonly lotFishMassKg: Float32Array;
  readonly lotIceMassKg: Float32Array;
  readonly lotMeltwaterKg: Float32Array;
  readonly lotFreshness01: Float32Array;
  readonly lotSloshOffsetM: Float32Array;
  readonly lotSloshPhaseRad: Float32Array;
  lotCount: number;
  lastClockSec: number;
  readonly stepOut: AuctionStepOutput;
  readonly manifestOut: ManifestValidationOutput;
  readonly manifestBatchOut: ManifestBatchOutput;
}

function clampFinite(value: number, minVal: number, maxVal: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  if (value < minVal) {
    return minVal;
  }
  if (value > maxVal) {
    return maxVal;
  }
  return value;
}

function nextSeededFloat01(rngState: Uint32Array): number {
  let t = (rngState[0] + 0x6d2b79f5) >>> 0;
  rngState[0] = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function createHarborAuctionState(
  seed: number = HARBOR_AUCTION_WINDOW.defaultSeed
): HarborAuctionState {
  const cap = HARBOR_AUCTION_WINDOW.maxLots;
  const safeSeed = Number.isFinite(seed) ? (seed >>> 0) || HARBOR_AUCTION_WINDOW.defaultSeed : HARBOR_AUCTION_WINDOW.defaultSeed;
  const state: HarborAuctionState = {
    capacity: cap,
    rngState: new Uint32Array([safeSeed]),
    lotSpecies: new Uint8Array(cap),
    lotCoolingMode: new Uint8Array(cap),
    lotStatus: new Uint8Array(cap),
    lotCarrierIndex: new Uint8Array(cap),
    lotPrepaidFlags: new Uint8Array(cap),
    lotCodAmountNtd: new Int32Array(cap),
    lotBidPriceNtd: new Int32Array(cap),
    lotReleaseSec: new Float64Array(cap),
    lotCoreTempC: new Float32Array(cap),
    lotFishMassKg: new Float32Array(cap),
    lotIceMassKg: new Float32Array(cap),
    lotMeltwaterKg: new Float32Array(cap),
    lotFreshness01: new Float32Array(cap),
    lotSloshOffsetM: new Float32Array(cap),
    lotSloshPhaseRad: new Float32Array(cap),
    lotCount: 0,
    lastClockSec: 0,
    stepOut: {
      phase: AUCTION_PHASE.CLOSED,
      phaseLabelZh: AUCTION_PHASE_LABELS_ZH[AUCTION_PHASE.CLOSED],
      windowProgress01: 0,
      activeLotCount: 0,
      spoiledLotCount: 0,
      totalFishMassKg: 0,
      totalIceMassKg: 0,
      totalMeltwaterKg: 0,
      totalCargoMassKg: 0,
      cgShiftLateralM: 0,
      meanCoreTempC: 0,
      meanFreshness01: 1,
      ambientClampedC: 26,
    },
    manifestOut: {
      lotIndex: -1,
      valid: false,
      errorMask: MANIFEST_ERR.INVALID_SLOT,
      messageZh: MANIFEST_ERROR_MESSAGES_ZH.invalidSlot,
      carrierNameZh: "",
    },
    manifestBatchOut: {
      totalChecked: 0,
      approvedCount: 0,
      rejectedCount: 0,
      codRejectedCount: 0,
      spoiledRejectedCount: 0,
      overTempRejectedCount: 0,
    },
  };
  seedHarborAuctionLots(safeSeed, state);
  return state;
}

export function seedHarborAuctionLots(
  seed: number,
  state: HarborAuctionState = DEFAULT_HARBOR_AUCTION_STATE,
  requestedLotCount: number = 12
): number {
  const safeSeed = Number.isFinite(seed) ? (seed >>> 0) || HARBOR_AUCTION_WINDOW.defaultSeed : HARBOR_AUCTION_WINDOW.defaultSeed;
  state.rngState[0] = safeSeed;

  const cap = state.capacity;
  const count = Math.floor(clampFinite(requestedLotCount, 1, cap, 12));
  state.lotCount = count;
  state.lastClockSec = 0;

  const auctionSpanSec = HARBOR_AUCTION_WINDOW.auctionEndSec - HARBOR_AUCTION_WINDOW.auctionStartSec;
  const carrierCount = PARODY_COLD_CHAIN_CARRIERS.length;
  const speciesCount = FISH_SPECIES_TABLE.length;

  for (let i = 0; i < cap; i++) {
    if (i >= count) {
      state.lotStatus[i] = LOT_STATUS.EMPTY;
      state.lotFishMassKg[i] = 0;
      state.lotIceMassKg[i] = 0;
      state.lotMeltwaterKg[i] = 0;
      state.lotCoreTempC[i] = 0;
      state.lotFreshness01[i] = 0;
      state.lotSloshOffsetM[i] = 0;
      state.lotSloshPhaseRad[i] = 0;
      state.lotPrepaidFlags[i] = 0;
      state.lotCodAmountNtd[i] = 0;
      state.lotBidPriceNtd[i] = 0;
      state.lotReleaseSec[i] = 0;
      continue;
    }

    const rSpecies = nextSeededFloat01(state.rngState);
    const speciesIdx = Math.min(speciesCount - 1, Math.floor(rSpecies * speciesCount));
    const spec = FISH_SPECIES_TABLE[speciesIdx];

    const rMass = nextSeededFloat01(state.rngState);
    const fishMass = spec.minMassKg + rMass * (spec.maxMassKg - spec.minMassKg);
    const iceMass = fishMass * spec.defaultIceRatio;

    const rCooling = nextSeededFloat01(state.rngState);
    const coolingMode = rCooling < 0.65 ? COOLING_MODE.ICE_SLURRY : COOLING_MODE.REEFER_MINUS_18;

    const rCarrier = nextSeededFloat01(state.rngState);
    const carrierIdx = Math.min(carrierCount - 1, Math.floor(rCarrier * carrierCount));

    const rPriceJitter = nextSeededFloat01(state.rngState);
    const bidPrice = Math.round(fishMass * spec.basePricePerKgNtd * (0.9 + rPriceJitter * 0.25));

    const rPhase = nextSeededFloat01(state.rngState);
    const releaseOffset = count > 1 ? (i / count) * (auctionSpanSec * 0.85) : 0;

    state.lotSpecies[i] = speciesIdx;
    state.lotCoolingMode[i] = coolingMode;
    state.lotStatus[i] = LOT_STATUS.BIDDING;
    state.lotCarrierIndex[i] = carrierIdx;
    state.lotPrepaidFlags[i] = 1;
    state.lotCodAmountNtd[i] = 0;
    state.lotBidPriceNtd[i] = bidPrice;
    state.lotReleaseSec[i] = HARBOR_AUCTION_WINDOW.auctionStartSec + releaseOffset;
    state.lotFishMassKg[i] = fishMass;
    state.lotIceMassKg[i] = iceMass;
    state.lotMeltwaterKg[i] = 0;
    state.lotCoreTempC[i] = coolingMode === COOLING_MODE.REEFER_MINUS_18 ? -14.0 : 0.8;
    state.lotFreshness01[i] = 1.0;
    state.lotSloshOffsetM[i] = 0;
    state.lotSloshPhaseRad[i] = rPhase * Math.PI * 2;
  }

  return count;
}

export function resolveAuctionPhase(clockSec: number): AuctionPhase {
  const safeClock = clampFinite(clockSec, 0, 86400, 0);
  if (safeClock < HARBOR_AUCTION_WINDOW.stagingStartSec) {
    return AUCTION_PHASE.CLOSED;
  }
  if (safeClock < HARBOR_AUCTION_WINDOW.auctionStartSec) {
    return AUCTION_PHASE.STAGING;
  }
  if (safeClock < HARBOR_AUCTION_WINDOW.auctionEndSec) {
    return AUCTION_PHASE.LIVE_AUCTION;
  }
  if (safeClock < HARBOR_AUCTION_WINDOW.dispatchCutoffSec) {
    return AUCTION_PHASE.POST_DISPATCH;
  }
  return AUCTION_PHASE.CLOSED;
}

export function setLotCoolingMode(
  lotIndex: number,
  coolingMode: CoolingModeId,
  state: HarborAuctionState = DEFAULT_HARBOR_AUCTION_STATE
): boolean {
  if (!Number.isInteger(lotIndex) || lotIndex < 0 || lotIndex >= state.lotCount) {
    return false;
  }
  if (
    coolingMode !== COOLING_MODE.AMBIENT_QUAY &&
    coolingMode !== COOLING_MODE.ICE_SLURRY &&
    coolingMode !== COOLING_MODE.REEFER_MINUS_18
  ) {
    return false;
  }
  state.lotCoolingMode[lotIndex] = coolingMode;
  return true;
}

export function setLotPaymentTerms(
  lotIndex: number,
  prepaid: boolean,
  codAmountNtd: number,
  state: HarborAuctionState = DEFAULT_HARBOR_AUCTION_STATE
): boolean {
  if (!Number.isInteger(lotIndex) || lotIndex < 0 || lotIndex >= state.lotCount) {
    return false;
  }
  const safeCod = Math.round(clampFinite(codAmountNtd, 0, 10_000_000, 0));
  state.lotPrepaidFlags[lotIndex] = prepaid ? 1 : 0;
  state.lotCodAmountNtd[lotIndex] = safeCod;
  if (safeCod > 0) {
    state.lotStatus[lotIndex] = LOT_STATUS.REJECTED_COD;
  }
  return true;
}

export function validatePrepaidManifest(
  lotIndex: number,
  state: HarborAuctionState = DEFAULT_HARBOR_AUCTION_STATE
): ManifestValidationOutput {
  const out = state.manifestOut;
  out.lotIndex = lotIndex;

  if (!Number.isInteger(lotIndex) || lotIndex < 0 || lotIndex >= state.lotCount || state.lotStatus[lotIndex] === LOT_STATUS.EMPTY) {
    out.valid = false;
    out.errorMask = MANIFEST_ERR.INVALID_SLOT;
    out.messageZh = MANIFEST_ERROR_MESSAGES_ZH.invalidSlot;
    out.carrierNameZh = "";
    return out;
  }

  let mask = MANIFEST_ERR.NONE;
  const cod = state.lotCodAmountNtd[lotIndex];
  const prepaid = state.lotPrepaidFlags[lotIndex];
  const status = state.lotStatus[lotIndex];
  const freshness = state.lotFreshness01[lotIndex];
  const coreTemp = state.lotCoreTempC[lotIndex];
  const coolingIdx = state.lotCoolingMode[lotIndex];
  const carrierIdx = state.lotCarrierIndex[lotIndex];

  if (cod > 0) {
    mask |= MANIFEST_ERR.COD_FORBIDDEN;
  }
  if (prepaid !== 1) {
    mask |= MANIFEST_ERR.UNPAID;
  }
  if (status === LOT_STATUS.SPOILED || freshness < HARBOR_AUCTION_WINDOW.minDispatchFreshness01) {
    mask |= MANIFEST_ERR.SPOILED;
  }

  const coolingProfile = COOLING_MODE_TABLE[coolingIdx] ?? COOLING_MODE_TABLE[COOLING_MODE.AMBIENT_QUAY];
  if (coreTemp > coolingProfile.maxDispatchTempC) {
    mask |= MANIFEST_ERR.OVER_TEMP;
  }

  if (carrierIdx >= PARODY_COLD_CHAIN_CARRIERS.length) {
    mask |= MANIFEST_ERR.INVALID_CARRIER;
    out.carrierNameZh = "";
  } else {
    out.carrierNameZh = PARODY_COLD_CHAIN_CARRIERS[carrierIdx];
  }

  out.errorMask = mask;
  out.valid = mask === MANIFEST_ERR.NONE;

  if (mask === MANIFEST_ERR.NONE) {
    out.messageZh = MANIFEST_ERROR_MESSAGES_ZH.ok;
  } else if ((mask & MANIFEST_ERR.COD_FORBIDDEN) !== 0) {
    out.messageZh = MANIFEST_ERROR_MESSAGES_ZH.codForbidden;
  } else if ((mask & MANIFEST_ERR.UNPAID) !== 0) {
    out.messageZh = MANIFEST_ERROR_MESSAGES_ZH.unpaid;
  } else if ((mask & MANIFEST_ERR.SPOILED) !== 0) {
    out.messageZh = MANIFEST_ERROR_MESSAGES_ZH.spoiled;
  } else if ((mask & MANIFEST_ERR.OVER_TEMP) !== 0) {
    out.messageZh = MANIFEST_ERROR_MESSAGES_ZH.overTemp;
  } else {
    out.messageZh = MANIFEST_ERROR_MESSAGES_ZH.invalidCarrier;
  }

  return out;
}

export function validateManifestBatch(
  state: HarborAuctionState = DEFAULT_HARBOR_AUCTION_STATE
): ManifestBatchOutput {
  const batch = state.manifestBatchOut;
  batch.totalChecked = 0;
  batch.approvedCount = 0;
  batch.rejectedCount = 0;
  batch.codRejectedCount = 0;
  batch.spoiledRejectedCount = 0;
  batch.overTempRejectedCount = 0;

  const count = state.lotCount;
  for (let i = 0; i < count; i++) {
    if (state.lotStatus[i] === LOT_STATUS.EMPTY) {
      continue;
    }
    const res = validatePrepaidManifest(i, state);
    batch.totalChecked += 1;
    if (res.valid) {
      batch.approvedCount += 1;
    } else {
      batch.rejectedCount += 1;
      if ((res.errorMask & MANIFEST_ERR.COD_FORBIDDEN) !== 0) {
        batch.codRejectedCount += 1;
      }
      if ((res.errorMask & MANIFEST_ERR.SPOILED) !== 0) {
        batch.spoiledRejectedCount += 1;
      }
      if ((res.errorMask & MANIFEST_ERR.OVER_TEMP) !== 0) {
        batch.overTempRejectedCount += 1;
      }
    }
  }
  return batch;
}

export function stepAuctionWindow(
  dt: number,
  clockSec: number,
  ambientC: number,
  state: HarborAuctionState = DEFAULT_HARBOR_AUCTION_STATE
): AuctionStepOutput {
  const safeDt = clampFinite(dt, 0, HARBOR_AUCTION_WINDOW.maxDtSec, 0);
  const safeClock = clampFinite(clockSec, 0, 86400, state.lastClockSec);
  const safeAmbient = clampFinite(
    ambientC,
    HARBOR_AUCTION_WINDOW.minAmbientC,
    HARBOR_AUCTION_WINDOW.maxAmbientC,
    26.0
  );

  state.lastClockSec = safeClock;

  const phase = resolveAuctionPhase(safeClock);
  const auctionSpan = HARBOR_AUCTION_WINDOW.auctionEndSec - HARBOR_AUCTION_WINDOW.auctionStartSec;
  let progress01 = 0;
  if (safeClock >= HARBOR_AUCTION_WINDOW.auctionEndSec) {
    progress01 = 1;
  } else if (safeClock > HARBOR_AUCTION_WINDOW.auctionStartSec) {
    progress01 = (safeClock - HARBOR_AUCTION_WINDOW.auctionStartSec) / auctionSpan;
  }

  let activeLotCount = 0;
  let spoiledLotCount = 0;
  let totalFishMassKg = 0;
  let totalIceMassKg = 0;
  let totalMeltwaterKg = 0;
  let weightedSloshKgM = 0;
  let sumTemp = 0;
  let sumFreshness = 0;

  const count = state.lotCount;

  for (let i = 0; i < count; i++) {
    const status = state.lotStatus[i];
    if (status === LOT_STATUS.EMPTY) {
      continue;
    }

    if (
      phase === AUCTION_PHASE.LIVE_AUCTION &&
      status === LOT_STATUS.BIDDING &&
      safeClock >= state.lotReleaseSec[i]
    ) {
      state.lotStatus[i] = state.lotCodAmountNtd[i] > 0 ? LOT_STATUS.REJECTED_COD : LOT_STATUS.WON_STAGED;
    } else if (phase === AUCTION_PHASE.POST_DISPATCH && status === LOT_STATUS.BIDDING) {
      state.lotStatus[i] = state.lotCodAmountNtd[i] > 0 ? LOT_STATUS.REJECTED_COD : LOT_STATUS.WON_STAGED;
    }

    const species = FISH_SPECIES_TABLE[state.lotSpecies[i]] ?? FISH_SPECIES_TABLE[0];
    const modeIdx = state.lotCoolingMode[i];
    const cooling = COOLING_MODE_TABLE[modeIdx] ?? COOLING_MODE_TABLE[COOLING_MODE.AMBIENT_QUAY];

    let coreTemp = state.lotCoreTempC[i];
    let iceKg = state.lotIceMassKg[i];
    let meltKg = state.lotMeltwaterKg[i];
    const fishKg = state.lotFishMassKg[i];
    let freshness = state.lotFreshness01[i];

    if (safeDt > 0) {
      if (modeIdx === COOLING_MODE.REEFER_MINUS_18) {
        const pull = 1 - Math.exp(-cooling.heatTransferRatePerSec * safeDt);
        coreTemp += (cooling.targetTempC - coreTemp) * pull;
        if (meltKg > 0 && coreTemp < -2.0) {
          const refrozen = Math.min(meltKg, cooling.refreezeRateKgPerSec * safeDt);
          meltKg -= refrozen;
          iceKg += refrozen;
        }
      } else if (modeIdx === COOLING_MODE.ICE_SLURRY) {
        const deltaAmbient = safeAmbient > 0.5 ? safeAmbient - 0.5 : 0;
        if (iceKg > 0 && deltaAmbient > 0) {
          const meltKgDelta = Math.min(iceKg, deltaAmbient * cooling.iceMeltConductance * safeDt);
          iceKg -= meltKgDelta;
          meltKg += meltKgDelta * HARBOR_AUCTION_WINDOW.meltwaterRetentionRatio;
        }
        const effectiveTarget = iceKg > 0.05 ? cooling.targetTempC : safeAmbient;
        const rate = iceKg > 0.05 ? cooling.heatTransferRatePerSec : COOLING_MODE_TABLE[COOLING_MODE.AMBIENT_QUAY].heatTransferRatePerSec;
        const stepFactor = 1 - Math.exp(-rate * safeDt);
        coreTemp += (effectiveTarget - coreTemp) * stepFactor;
      } else {
        const deltaAmbient = safeAmbient > 0.5 ? safeAmbient - 0.5 : 0;
        if (iceKg > 0 && deltaAmbient > 0) {
          const meltKgDelta = Math.min(iceKg, deltaAmbient * cooling.iceMeltConductance * safeDt);
          iceKg -= meltKgDelta;
          meltKg += meltKgDelta * HARBOR_AUCTION_WINDOW.meltwaterRetentionRatio;
        }
        const effectiveTarget = safeAmbient;
        const stepFactor = 1 - Math.exp(-cooling.heatTransferRatePerSec * safeDt);
        coreTemp += (effectiveTarget - coreTemp) * stepFactor;
      }

      coreTemp = clampFinite(coreTemp, -35, 60, 0);
      iceKg = clampFinite(iceKg, 0, 500, 0);
      meltKg = clampFinite(meltKg, 0, 500, 0);

      if (coreTemp > species.safeCoreTempC) {
        const excessC = coreTemp - species.safeCoreTempC;
        const qFactor = 1 + excessC * 0.45;
        freshness -= species.thermalDecayPerSec * qFactor * safeDt;
      } else if (coreTemp > -10.0) {
        freshness -= species.thermalDecayPerSec * 0.05 * safeDt;
      }

      freshness = clampFinite(freshness, 0, 1, 0);
      if (freshness <= 0 || coreTemp >= species.spoilCoreTempC) {
        if (coreTemp >= species.spoilCoreTempC) {
          freshness = Math.min(freshness, 0.1);
        }
        state.lotStatus[i] = LOT_STATUS.SPOILED;
      }

      const sloshPhase = (state.lotSloshPhaseRad[i] + safeDt * 1.35) % (Math.PI * 2);
      state.lotSloshPhaseRad[i] = sloshPhase;
    }

    const lotTotalMass = fishKg + iceKg + meltKg;
    const meltRatio = lotTotalMass > 0 ? meltKg / lotTotalMass : 0;
    const sloshAmp = Math.min(
      HARBOR_AUCTION_WINDOW.maxSloshLateralOffsetM,
      meltRatio * 0.85
    );
    const sloshOffset = sloshAmp * Math.abs(Math.sin(state.lotSloshPhaseRad[i] + 0.6));

    state.lotCoreTempC[i] = coreTemp;
    state.lotIceMassKg[i] = iceKg;
    state.lotMeltwaterKg[i] = meltKg;
    state.lotFreshness01[i] = freshness;
    state.lotSloshOffsetM[i] = sloshOffset;

    activeLotCount += 1;
    if (state.lotStatus[i] === LOT_STATUS.SPOILED) {
      spoiledLotCount += 1;
    }
    totalFishMassKg += fishKg;
    totalIceMassKg += iceKg;
    totalMeltwaterKg += meltKg;
    weightedSloshKgM += meltKg * sloshOffset;
    sumTemp += coreTemp;
    sumFreshness += freshness;
  }

  const totalCargoMassKg = totalFishMassKg + totalIceMassKg + totalMeltwaterKg;
  const cgShiftLateralM = totalCargoMassKg > 0 ? weightedSloshKgM / totalCargoMassKg : 0;

  const out = state.stepOut;
  out.phase = phase;
  out.phaseLabelZh = AUCTION_PHASE_LABELS_ZH[phase];
  out.windowProgress01 = progress01;
  out.activeLotCount = activeLotCount;
  out.spoiledLotCount = spoiledLotCount;
  out.totalFishMassKg = totalFishMassKg;
  out.totalIceMassKg = totalIceMassKg;
  out.totalMeltwaterKg = totalMeltwaterKg;
  out.totalCargoMassKg = totalCargoMassKg;
  out.cgShiftLateralM = cgShiftLateralM;
  out.meanCoreTempC = activeLotCount > 0 ? sumTemp / activeLotCount : 0;
  out.meanFreshness01 = activeLotCount > 0 ? sumFreshness / activeLotCount : 1;
  out.ambientClampedC = safeAmbient;

  return out;
}

export const DEFAULT_HARBOR_AUCTION_STATE: HarborAuctionState = createHarborAuctionState(
  HARBOR_AUCTION_WINDOW.defaultSeed
);
