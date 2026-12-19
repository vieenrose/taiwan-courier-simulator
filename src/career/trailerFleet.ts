/**
 * Phase 14 WP14.3: player-owned trailers & four liveries (Cargo Market).
 * Pure TypeScript with zero DOM/Babylon dependencies.
 */

export const OWNED_TRAILER_IDS = Object.freeze(["container40", "reefer", "lowbed"] as const);
export type OwnedTrailerId = (typeof OWNED_TRAILER_IDS)[number];

export interface OwnedTrailerDef {
  readonly id: OwnedTrailerId;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly trailerVariant: "container" | "reefer" | "flatbed";
  readonly descZh: string;
  readonly descEn: string;
  readonly capacityTonnes: number;
  readonly monthlyUpkeepNT: number;
  readonly priceNT: number;
  readonly cargoClassZh: string;
}

export const OWNED_TRAILERS: readonly OwnedTrailerDef[] = Object.freeze([
  {
    id: "container40",
    nameZh: "自有 40 呎貨櫃板架",
    nameEn: "Owned 40 ft Container Chassis",
    trailerVariant: "container",
    descZh: "花蓮港與富岡海運貨櫃專用，適合高價值精密電子與進出口家電。",
    descEn: "Port intermodal container chassis for export electronics and appliances.",
    capacityTonnes: 26,
    monthlyUpkeepNT: 1200,
    priceNT: 380_000,
    cargoClassZh: "貨櫃／高價值",
  },
  {
    id: "reefer",
    nameZh: "自有冷鏈冷藏廂式",
    nameEn: "Owned Refrigerated Box Trailer",
    trailerVariant: "reefer",
    descZh: "溫控冷鏈廂體，直送成功漁港與池上蔬果，冷鏈及急件合約加成。",
    descEn: "Temperature-controlled box for seafood and chilled produce contracts.",
    capacityTonnes: 22,
    monthlyUpkeepNT: 1800,
    priceNT: 460_000,
    cargoClassZh: "冷鏈／急件",
  },
  {
    id: "lowbed",
    nameZh: "自有三軸低床重載板",
    nameEn: "Owned Tri-Axle Lowbed",
    trailerVariant: "flatbed",
    descZh: "低床重件專用，可載鋼構、風機葉片與超限大件，享有重載合約溢價。",
    descEn: "Low-deck heavy haul trailer for structural steel, blades and oversize loads.",
    capacityTonnes: 38,
    monthlyUpkeepNT: 2400,
    priceNT: 560_000,
    cargoClassZh: "重載／超限",
  },
]);

export interface TrailerLiveryDef {
  readonly id: string;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly primaryHex: string;
  readonly accentHex: string;
  readonly stripeHex: string;
  readonly descZh: string;
}

export const TRAILER_LIVERIES: readonly TrailerLiveryDef[] = Object.freeze([
  {
    id: "ronglian_teal",
    nameZh: "榮聯海青",
    nameEn: "Rong-Lian Teal",
    primaryHex: "#126b78",
    accentHex: "#e6f6f8",
    stripeHex: "#f0c85a",
    descZh: "經典企業海青搭配暖金腰線",
  },
  {
    id: "pacific_navy",
    nameZh: "太平洋深藍",
    nameEn: "Pacific Navy",
    primaryHex: "#173b6c",
    accentHex: "#dfeaf7",
    stripeHex: "#5cc8ff",
    descZh: "東岸海運深藍與冰藍識別條",
  },
  {
    id: "sunrise_gold",
    nameZh: "縱谷晨曦金",
    nameEn: "Rift Valley Gold",
    primaryHex: "#b8791d",
    accentHex: "#fff4d8",
    stripeHex: "#7a2d1a",
    descZh: "花東晨曦暖金與磚紅腰線",
  },
  {
    id: "jade_white",
    nameZh: "玉石白綠",
    nameEn: "Jade White",
    primaryHex: "#e9efe8",
    accentHex: "#144c3d",
    stripeHex: "#2fa37a",
    descZh: "玉石白底搭配縱谷翡翠綠",
  },
]);

export interface OwnedTrailerState {
  id: OwnedTrailerId;
  liveryId: string;
}

export function isOwnedTrailerId(v: unknown): v is OwnedTrailerId {
  return typeof v === "string" && (OWNED_TRAILER_IDS as readonly string[]).includes(v);
}

export function getOwnedTrailerDef(id: string): OwnedTrailerDef | undefined {
  return OWNED_TRAILERS.find((t) => t.id === id);
}

export function getTrailerLiveryDef(id: string): TrailerLiveryDef | undefined {
  return TRAILER_LIVERIES.find((l) => l.id === id);
}

export function getOwnedTrailerState(owned: readonly OwnedTrailerState[], id: string): OwnedTrailerState | undefined {
  return owned.find((t) => t.id === id);
}

export function listOwnedTrailerIds(owned: readonly OwnedTrailerState[]): OwnedTrailerId[] {
  return owned.map((t) => t.id);
}

export function hasOwnedTrailer(owned: readonly OwnedTrailerState[], id: string): boolean {
  return owned.some((t) => t.id === id);
}

export function sanitizeOwnedTrailers(raw: unknown): OwnedTrailerState[] {
  const out: OwnedTrailerState[] = [];
  if (!Array.isArray(raw)) return out;
  for (const item of raw) {
    let id: string | undefined;
    let liveryId: string | undefined;
    if (typeof item === "string") {
      id = item;
    } else if (item && typeof item === "object") {
      const obj = item as Record<string, unknown>;
      if (typeof obj.id === "string") id = obj.id;
      if (typeof obj.liveryId === "string") liveryId = obj.liveryId;
    }
    if (!isOwnedTrailerId(id) || out.some((t) => t.id === id)) continue;
    const validLivery = getTrailerLiveryDef(liveryId ?? "")?.id ?? TRAILER_LIVERIES[0].id;
    out.push({ id, liveryId: validLivery });
    if (out.length >= OWNED_TRAILER_IDS.length) break;
  }
  return out;
}

export interface TrailerPurchaseResult {
  ok: boolean;
  reason?: "invalid_trailer" | "already_owned" | "insufficient_funds";
  costNT: number;
  moneyAfterNT: number;
  trailer?: OwnedTrailerState;
}

export function purchaseOwnedTrailer(
  owned: OwnedTrailerState[],
  moneyNT: number,
  trailerId: string,
): TrailerPurchaseResult {
  if (!isOwnedTrailerId(trailerId)) {
    return { ok: false, reason: "invalid_trailer", costNT: 0, moneyAfterNT: moneyNT };
  }
  if (hasOwnedTrailer(owned, trailerId)) {
    return { ok: false, reason: "already_owned", costNT: 0, moneyAfterNT: moneyNT };
  }
  const def = getOwnedTrailerDef(trailerId)!;
  if (!Number.isFinite(moneyNT) || moneyNT < def.priceNT) {
    return { ok: false, reason: "insufficient_funds", costNT: def.priceNT, moneyAfterNT: moneyNT };
  }
  const state: OwnedTrailerState = { id: def.id, liveryId: TRAILER_LIVERIES[0].id };
  owned.push(state);
  return {
    ok: true,
    costNT: def.priceNT,
    moneyAfterNT: Math.round(moneyNT - def.priceNT),
    trailer: { ...state },
  };
}

export interface TrailerLiveryResult {
  ok: boolean;
  reason?: "invalid_trailer" | "not_owned" | "invalid_livery";
  liveryId: string;
}

export function setOwnedTrailerLivery(
  owned: OwnedTrailerState[],
  trailerId: string,
  liveryId: string,
): TrailerLiveryResult {
  const state = getOwnedTrailerState(owned, trailerId);
  if (!state) return { ok: false, reason: "not_owned", liveryId: "" };
  const livery = getTrailerLiveryDef(liveryId);
  if (!livery) return { ok: false, reason: "invalid_livery", liveryId: state.liveryId };
  state.liveryId = livery.id;
  return { ok: true, liveryId: livery.id };
}
