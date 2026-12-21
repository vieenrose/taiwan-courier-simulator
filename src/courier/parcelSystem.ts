/**
 * Pure-TypeScript Taiwan B2C Courier M1 Core — Parcel Manifest, Parody Brand Catalog,
 * Carry Encumbrance, Rain/Fragile Physics Ticks, COD Cash Pouch, and Shift Settlement.
 *
 * Strict isolation: zero Babylon.js, zero DOM, zero external npm dependencies.
 * Coordinate convention (Babylon.js 7 Y-up compatible): +X East/Right, +Y Up, +Z North/Forward.
 */

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Ground-plane 2D axis-aligned bounding box on the XZ plane (Babylon.js Y-up world). */
export interface Aabb2D {
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
}

export function vec3Distance(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function vec3HorizontalDistance(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dz * dz);
}

export function pointInAabb2D(point: Vec3, box: Aabb2D): boolean {
  return (
    point.x >= box.minX &&
    point.x <= box.maxX &&
    point.z >= box.minZ &&
    point.z <= box.maxZ
  );
}

export function aabb2DOverlapRatio(subject: Aabb2D, zone: Aabb2D): number {
  const subjW = Math.max(0, subject.maxX - subject.minX);
  const subjD = Math.max(0, subject.maxZ - subject.minZ);
  const subjArea = subjW * subjD;
  if (subjArea <= 0) {
    return 0;
  }
  const interMinX = Math.max(subject.minX, zone.minX);
  const interMaxX = Math.min(subject.maxX, zone.maxX);
  const interMinZ = Math.max(subject.minZ, zone.minZ);
  const interMaxZ = Math.min(subject.maxZ, zone.maxZ);
  const interW = Math.max(0, interMaxX - interMinX);
  const interD = Math.max(0, interMaxZ - interMinZ);
  return (interW * interD) / subjArea;
}

/** Deterministic Mulberry32 PRNG returning floats in [0, 1). */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Section 5 — Parody Brand Catalog (All 12 Safe Fictionalized Taiwanese Brands)
// ---------------------------------------------------------------------------

export type ParodyBrandId =
  | 'lynx_home'
  | 'gull_way'
  | 'wind_grid'
  | 'tung_jung'
  | 'jupi_mall'
  | 'bobo_mall'
  | 'pc_fast'
  | 'koo_wind'
  | 'formosa_post'
  | 'eight_twelve'
  | 'all_neighbor'
  | 'lucky_haoke';

export type ParodyBrandCategory =
  | 'carrier'
  | 'ecommerce_locker'
  | 'ecommerce'
  | 'postal_locker'
  | 'cvs';

export interface ParodyBrandSpec {
  readonly id: ParodyBrandId;
  readonly zhName: string;
  readonly enName: string;
  readonly category: ParodyBrandCategory;
  readonly paletteHex: {
    readonly base: string;
    readonly primaryAccent: string;
    readonly secondaryAccent: string;
    readonly extraAccent?: string;
  };
  readonly liveryLayoutHint: string;
  readonly primaryVehicleHint: string;
  readonly signaturePropHint: string;
}

export const PARODY_BRAND_CATALOG: readonly ParodyBrandSpec[] = [
  {
    id: 'lynx_home',
    zhName: '山貓宅急送',
    enName: 'LynxHome Express',
    category: 'carrier',
    paletteHex: {
      base: '#F2E8D5',
      primaryAccent: '#1F6E58',
      secondaryAccent: '#E8A328',
    },
    liveryLayoutHint:
      'Warm sand-ivory base with diagonal slate-emerald & marigold-gold chevron and round Formosan mountain cat courier-cap badge',
    primaryVehicleHint: '3.5t/5t Dual-Zone Reefer Truck, Compact Van Mini-Box',
    signaturePropHint:
      'Insulated cold-chain cartons (低溫箱), green-trimmed rain vest, 花蓮/玉里/成功 營業所',
  },
  {
    id: 'gull_way',
    zhName: '台灣海鷗通',
    enName: 'GullWay Express',
    category: 'carrier',
    paletteHex: {
      base: '#FFFFFF',
      primaryAccent: '#FF6F59',
      secondaryAccent: '#F5C542',
    },
    liveryLayoutHint:
      'Crisp white body with sunset-coral & lemon-gold curved lower-sill wave and Pacific gull ribbon emblem',
    primaryVehicleHint: 'Compact Van, 3.5t Dry Box Truck',
    signaturePropHint: 'Eutectic cold-plate roll cage (蓄冷籠車), bright coral/white shipping waybills',
  },
  {
    id: 'wind_grid',
    zhName: '竹風快運',
    enName: 'WindGrid Logistics / HWL',
    category: 'carrier',
    paletteHex: {
      base: '#F9FBFD',
      primaryAccent: '#007BA7',
      secondaryAccent: '#00A8B5',
    },
    liveryLayoutHint:
      'Clean white box with cerulean-blue & teal-cyan twin forward speed-blocks on cab doors and upper box corner; bold stencil HWL',
    primaryVehicleHint: '3.5t Electric Box Truck & 5t Tail-Lift Box',
    signaturePropHint: 'Blue folding 600x400 totes, coastal 週二・五 fixed-route clipboards',
  },
  {
    id: 'tung_jung',
    zhName: '東榮貨運',
    enName: 'TungJung Express / TJX',
    category: 'carrier',
    paletteHex: {
      base: '#9AA2A8',
      primaryAccent: '#D96B27',
      secondaryAccent: '#2F3438',
    },
    liveryLayoutHint:
      'Burnt-amber orange cab paired with cool titanium-grey ribbed aluminum box and angled charcoal stripe',
    primaryVehicleHint: '5t 14尺 Aluminum Dry Box Truck w/ Tail-Lift',
    signaturePropHint: 'Heavy S150 boxed rural hardware/appliance parcels & orange pallet jacks',
  },
  {
    id: 'jupi_mall',
    zhName: '橘皮購 / 橘皮智取店',
    enName: 'JuPi Mall / JuPi SmartBox',
    category: 'ecommerce_locker',
    paletteHex: {
      base: '#FFF8EC',
      primaryAccent: '#F06423',
      secondaryAccent: '#FF9F1C',
    },
    liveryLayoutHint:
      'Tangerine-persimmon & cream-white split vertical block with cheerful tangerine-slice shopping bag icon',
    primaryVehicleHint: 'Compact Van & 3.5t Tail-Lift Locker-Supply Truck',
    signaturePropHint:
      '24h 橘皮智取店 unmanned locker shops (white standard + orange next-day return cabinets & dual-slot cash kiosk)',
  },
  {
    id: 'bobo_mall',
    zhName: '波波購 / 波波速配',
    enName: 'BoBo Mall / BoBo Swift',
    category: 'ecommerce',
    paletteHex: {
      base: '#FFFFFF',
      primaryAccent: '#D8316A',
      secondaryAccent: '#FF7F8A',
    },
    liveryLayoutHint:
      'White van/trike body with berry-rose & coral-pink polka-wave tail wrap and boba-pearl / wax-apple (蓮霧) mascot',
    primaryVehicleHint: 'Compact Van & Enclosed Electric 3-Wheeler / Scooter',
    signaturePropHint: 'Berry-pink e-commerce cartons (波波箱) & fragile cosmetics/3C boxes',
  },
  {
    id: 'pc_fast',
    zhName: 'PC快購 24h / 網速配',
    enName: 'PCFast / NetDash',
    category: 'ecommerce',
    paletteHex: {
      base: '#FFFFFF',
      primaryAccent: '#D72638',
      secondaryAccent: '#1B499F',
    },
    liveryLayoutHint:
      'White box with scarlet-red & ultramarine-blue angled lightning stripe; electric-blue 125cc scooter trunk',
    primaryVehicleHint: '125cc Express Scooter & 3.5t Box Truck',
    signaturePropHint: 'Red-taped 24h 花東跨區 electronics cartons',
  },
  {
    id: 'koo_wind',
    zhName: '酷風購',
    enName: 'KooWind',
    category: 'ecommerce',
    paletteHex: {
      base: '#FFFFFF',
      primaryAccent: '#C84B31',
      secondaryAccent: '#1D8A99',
      extraAccent: '#D49A3A',
    },
    liveryLayoutHint:
      'Crisp white van with terracotta-red, teal, and ochre comet tail graphic',
    primaryVehicleHint: 'Compact Van (upstream shipper cartons in 花東)',
    signaturePropHint: 'Perforated easy-tear kraft cartons (一撕即開箱) at 透天厝 stops',
  },
  {
    id: 'formosa_post',
    zhName: '東華郵務 / e郵櫃',
    enName: 'Formosa Post / e-PostBox',
    category: 'postal_locker',
    paletteHex: {
      base: '#1E6B4B',
      primaryAccent: '#F4E3B2',
      secondaryAccent: '#FFFFFF',
    },
    liveryLayoutHint:
      'Jade-cypress green (翠柏綠) hull with double cream-gold pinstripes and stylized white Pacific swallow emblem',
    primaryVehicleHint: '125cc Green Delivery Scooter / EV Bike & Cab-Over Van',
    signaturePropHint: '24h e郵櫃 outside town post offices (tap-card pad + dual green/red mail chutes)',
  },
  {
    id: 'eight_twelve',
    zhName: '8-TWELVE 便利通',
    enName: '8-12 Mart',
    category: 'cvs',
    paletteHex: {
      base: '#FFFFFF',
      primaryAccent: '#E59F24',
      secondaryAccent: '#196F3D',
      extraAccent: '#D9381E',
    },
    liveryLayoutHint:
      'White storefront fascia & supply truck with amber-gold, pine-green, and vermilion triple-ribbon trim',
    primaryVehicleHint: '5t Multi-Temp CVS Tote Truck',
    signaturePropHint: 'Highway parking-lot CVS, e-Bon label kiosk, 末三碼 self-pickup wire racks',
  },
  {
    id: 'all_neighbor',
    zhName: '全鄰超商',
    enName: 'AllNeighbor Mart',
    category: 'cvs',
    paletteHex: {
      base: '#FFFFFF',
      primaryAccent: '#78BE20',
      secondaryAccent: '#00A3E0',
    },
    liveryLayoutHint: 'White fascia with lime-green & sky-cyan dual horizontal bands',
    primaryVehicleHint: '5t CVS Box Truck & Store Counter',
    signaturePropHint: 'POS counter 冷凍店配 backroom freezer & digital QR ID check',
  },
  {
    id: 'lucky_haoke',
    zhName: '來福 / 好客超商',
    enName: 'LuckyMart / HaoKe',
    category: 'cvs',
    paletteHex: {
      base: '#FFFFFF',
      primaryAccent: '#E65C8A',
      secondaryAccent: '#6E2C33',
      extraAccent: '#E87A24',
    },
    liveryLayoutHint:
      'Cherry-pink/white (來福) & burgundy-brown/orange (好客) town arcade signage',
    primaryVehicleHint: 'Compact Van tote drop',
    signaturePropHint: 'Secondary town-street 騎樓 pickup counters',
  },
] as const;

export function getParodyBrandById(id: ParodyBrandId): ParodyBrandSpec {
  const found = PARODY_BRAND_CATALOG.find((b) => b.id === id);
  if (!found) {
    throw new Error(`Unknown ParodyBrandId: ${id}`);
  }
  return found;
}

// ---------------------------------------------------------------------------
// Core Parcel, Locker, Guard Lobby & Delivery Stop Types
// ---------------------------------------------------------------------------

export type TempTier = 'ambient' | 'chilled' | 'frozen';
export type SizeTier = 'S60' | 'S90' | 'S120' | 'S150';
export type StopArchetype =
  | 'depot'
  | 'ibox'
  | 'toutian'
  | 'cvs'
  | 'smart_locker'
  | 'guard_lobby';
export type TimeSlot = 'unassigned' | 'before_13' | 'slot_14_18';
export type ParcelChannel =
  | 'home_delivery'
  | 'cvs_tote'
  | 'locker_replenish'
  | 'reverse_return';
export type LockerSlotSize = 'S' | 'M' | 'L';
export type CorridorTownZh = '花蓮' | '吉安' | '光復' | '玉里' | '池上' | '豐濱' | '長濱' | '成功';

export interface ParcelItem {
  readonly trackingId: string;
  readonly brandId: ParodyBrandId;
  readonly stopId: string;
  readonly townZh: CorridorTownZh;
  readonly channel: ParcelChannel;
  readonly sizeTier: SizeTier;
  readonly weightKg: number;
  readonly tempTier: TempTier;
  readonly currentTempC: number;
  readonly timeSlot: TimeSlot;
  readonly codAmountNtd: number;
  readonly isReversePickup: boolean;
  readonly isFragile: boolean;
  readonly isScamSuspect: boolean;
  readonly scamWarningSigns?: readonly string[];
  readonly isInClosedTote: boolean;
  readonly toteId?: string;
  readonly moisturePct: number;
  readonly integrityPct: number;
  readonly recipientLabelZh: string;
  readonly itemDescZh: string;
}

export interface LockerCabinetSlot {
  readonly doorId: string;
  readonly slotSize: LockerSlotSize;
  readonly occupiedParcelId: string | null;
  readonly overdueDays: number;
  readonly isReturnDropCabinet: boolean;
}

export interface ToutianStopRule {
  readonly recipientPresent: boolean;
  readonly callToHideAllowed: boolean;
  readonly safeHideSpotLabelZh?: '採光罩' | '鞋櫃';
  readonly callInstructionZh?: string;
}

export interface CvsStopRule {
  readonly inboundToteIds: readonly string[];
  readonly returnToteIds: readonly string[];
}

export interface SmartLockerStopRule {
  readonly overdueDayThreshold: number;
  readonly cabinets: readonly LockerCabinetSlot[];
}

export interface GuardLobbyStopRule {
  readonly lunchStartMinutes: number;
  readonly lunchEndMinutes: number;
  readonly refusesColdChain: boolean;
  readonly refusesUnenvelopedCod: boolean;
}

export interface DeliveryStop {
  readonly stopId: string;
  readonly sequenceIndex: number;
  readonly townZh: CorridorTownZh;
  readonly nameZh: string;
  readonly addressZh: string;
  readonly corridorHighwayZh: string;
  readonly archetype: StopArchetype;
  readonly brandId: ParodyBrandId;
  readonly position: Vec3;
  readonly drySafeZone?: Aabb2D;
  readonly outboundParcelIds: readonly string[];
  readonly reversePickupParcels: readonly ParcelItem[];
  readonly toutianRule?: ToutianStopRule;
  readonly cvsRule?: CvsStopRule;
  readonly lockerRule?: SmartLockerStopRule;
  readonly guardLobbyRule?: GuardLobbyStopRule;
}

export interface MorningSweepShiftOptions {
  readonly enableGhostParcelFlag?: boolean;
}

export interface MorningSweepShiftManifest {
  readonly shiftId: string;
  readonly seed: number;
  readonly titleZh: string;
  readonly corridorSummaryZh: string;
  readonly shiftStartMinutes: number;
  readonly returnCheckInHubZh: string;
  readonly stops: readonly DeliveryStop[];
  readonly outboundParcels: readonly ParcelItem[];
  readonly reversePickupParcels: readonly ParcelItem[];
}

// ---------------------------------------------------------------------------
// Smart Locker S/M/L Door-Slot Mapping & 5-Day Overdue Clearing
// ---------------------------------------------------------------------------

export const LOCKER_OVERDUE_DAYS_THRESHOLD = 5;

/**
 * Maps a parcel SizeTier to its minimum required S/M/L steel locker slot.
 * S150 bulky cartons exceed standard locker apertures and return null (overflow).
 */
export function mapParcelSizeToLockerSlot(sizeTier: SizeTier): LockerSlotSize | null {
  switch (sizeTier) {
    case 'S60':
      return 'S';
    case 'S90':
      return 'M';
    case 'S120':
      return 'L';
    case 'S150':
      return null;
  }
}

const LOCKER_SIZE_RANK: Readonly<Record<LockerSlotSize, number>> = {
  S: 1,
  M: 2,
  L: 3,
};

export interface LockerInsertionResult {
  readonly fits: boolean;
  readonly jammed: boolean;
  readonly assignedDoorId: string | null;
  readonly reasonZh: string;
  readonly updatedCabinets: readonly LockerCabinetSlot[];
}

/**
 * Clears >=5-day overdue unclaimed parcels (逾期未取) and return drop-cabinet items
 * so occupied cabinets become available before replenishment.
 */
export function clearOverdueLockerCabinets(
  cabinets: readonly LockerCabinetSlot[],
  minOverdueDays: number = LOCKER_OVERDUE_DAYS_THRESHOLD,
): {
  readonly updatedCabinets: readonly LockerCabinetSlot[];
  readonly clearedParcelIds: readonly string[];
  readonly clearedDoorIds: readonly string[];
} {
  const clearedParcelIds: string[] = [];
  const clearedDoorIds: string[] = [];
  const updatedCabinets = cabinets.map((slot) => {
    const shouldClear =
      slot.occupiedParcelId !== null &&
      (slot.overdueDays >= minOverdueDays || slot.isReturnDropCabinet);
    if (!shouldClear || slot.occupiedParcelId === null) {
      return slot;
    }
    clearedParcelIds.push(slot.occupiedParcelId);
    clearedDoorIds.push(slot.doorId);
    return {
      ...slot,
      occupiedParcelId: null,
      overdueDays: 0,
    };
  });
  return { updatedCabinets, clearedParcelIds, clearedDoorIds };
}

/**
 * Assigns the smallest available compatible S/M/L locker door for a parcel.
 * Oversized boxes (S150) or boxes inserted at an excessive tilt (>12 deg on tight fit) jam.
 */
export function assignLockerSlotForParcel(
  parcel: ParcelItem,
  cabinets: readonly LockerCabinetSlot[],
  insertionTiltDeg: number = 0,
): LockerInsertionResult {
  const minSlot = mapParcelSizeToLockerSlot(parcel.sizeTier);
  if (minSlot === null) {
    return {
      fits: false,
      jammed: true,
      assignedDoorId: null,
      reasonZh: 'S150大型包裹超出智取櫃格口尺寸，需改轉人工櫃台或營業所',
      updatedCabinets: cabinets,
    };
  }

  const requiredRank = LOCKER_SIZE_RANK[minSlot];
  const candidate = [...cabinets]
    .filter(
      (c) =>
        !c.isReturnDropCabinet &&
        c.occupiedParcelId === null &&
        LOCKER_SIZE_RANK[c.slotSize] >= requiredRank,
    )
    .sort((a, b) => LOCKER_SIZE_RANK[a.slotSize] - LOCKER_SIZE_RANK[b.slotSize])[0];

  if (!candidate) {
    return {
      fits: false,
      jammed: false,
      assignedDoorId: null,
      reasonZh: '櫃位已滿，請先執行5日逾期未取下架或轉備援門市',
      updatedCabinets: cabinets,
    };
  }

  const isTightFit = LOCKER_SIZE_RANK[candidate.slotSize] === requiredRank;
  if (Math.abs(insertionTiltDeg) > 12 && (isTightFit || parcel.sizeTier === 'S120')) {
    return {
      fits: false,
      jammed: true,
      assignedDoorId: candidate.doorId,
      reasonZh: `包裹傾斜角度過大(${insertionTiltDeg.toFixed(1)}°)，卡住格門 ${candidate.doorId}`,
      updatedCabinets: cabinets,
    };
  }

  const updatedCabinets = cabinets.map((c) =>
    c.doorId === candidate.doorId
      ? { ...c, occupiedParcelId: parcel.trackingId, overdueDays: 0 }
      : c,
  );

  return {
    fits: true,
    jammed: false,
    assignedDoorId: candidate.doorId,
    reasonZh: `已配對格門 ${candidate.doorId} (${candidate.slotSize}格) 並完成入櫃`,
    updatedCabinets,
  };
}

// ---------------------------------------------------------------------------
// Guard Lobby (華廈警衛室) Lunch Break & Cold-Chain / COD Refusal Rule
// ---------------------------------------------------------------------------

export interface GuardLobbyEvaluation {
  readonly guardOnLunchBreak: boolean;
  readonly batchAcceptedParcelIds: readonly string[];
  readonly intercomFallbackParcelIds: readonly string[];
  readonly refusalReasonsByParcelId: Readonly<Record<string, string>>;
  readonly statusBannerZh: string;
}

export function evaluateGuardLobbyStop(
  rule: GuardLobbyStopRule,
  parcels: readonly ParcelItem[],
  clockMinutesFromMidnight: number,
): GuardLobbyEvaluation {
  const onLunch =
    clockMinutesFromMidnight >= rule.lunchStartMinutes &&
    clockMinutesFromMidnight < rule.lunchEndMinutes;

  if (onLunch) {
    const reasons: Record<string, string> = {};
    for (const p of parcels) {
      reasons[p.trackingId] = '管理員午休中(12:00–13:00)，請改按住戶對講機';
    }
    return {
      guardOnLunchBreak: true,
      batchAcceptedParcelIds: [],
      intercomFallbackParcelIds: parcels.map((p) => p.trackingId),
      refusalReasonsByParcelId: reasons,
      statusBannerZh: '管理員午休中 — 請改由大廳對講機聯絡住戶下樓領取',
    };
  }

  const accepted: string[] = [];
  const fallback: string[] = [];
  const reasons: Record<string, string> = {};

  for (const p of parcels) {
    const isCold = p.tempTier === 'chilled' || p.tempTier === 'frozen';
    const hasCod = p.codAmountNtd > 0;
    if (rule.refusesColdChain && isCold) {
      fallback.push(p.trackingId);
      reasons[p.trackingId] = '管理室拒收冷凍/冷藏包裹，請按對講機請住戶親領';
    } else if (rule.refusesUnenvelopedCod && hasCod) {
      fallback.push(p.trackingId);
      reasons[p.trackingId] = '管理室拒收代墊貨款(COD)，請按對講機請住戶親領';
    } else {
      accepted.push(p.trackingId);
    }
  }

  const statusBannerZh =
    fallback.length === 0
      ? `警衛室一次批次簽收完成(${accepted.length}件常溫免代收)`
      : `警衛室已收${accepted.length}件；拒收${fallback.length}件(低溫/貨到付款)需按對講機`;

  return {
    guardOnLunchBreak: false,
    batchAcceptedParcelIds: accepted,
    intercomFallbackParcelIds: fallback,
    refusalReasonsByParcelId: reasons,
    statusBannerZh,
  };
}

// ---------------------------------------------------------------------------
// Deterministic Valley Ribbon-Town Morning Sweep Shift Generator
// Route: 花蓮營業所 → 光復 → 玉里 (7 stops covering all 6 StopArchetypes)
// ---------------------------------------------------------------------------

export function generateMorningSweepShift(
  seed: number = 20261221,
  options: MorningSweepShiftOptions = {},
): MorningSweepShiftManifest {
  const rng = createSeededRng(seed);
  const enableGhost = options.enableGhostParcelFlag ?? true;

  const makeTracking = (prefix: string, idx: number): string => {
    const randDigits = Math.floor(100000 + rng() * 900000);
    return `${prefix}-${idx.toString().padStart(2, '0')}-${randDigits}`;
  };

  const outboundParcels: ParcelItem[] = [];
  const allReverseParcels: ParcelItem[] = [];

  // Stop 0: 花蓮營業所 (Depot sort & load bay)
  const stop0DepotId = 'STOP-01-HUALIEN-DEPOT';

  // Stop 1: 光復糖廠 e郵櫃 (ibox) — 2 small/medium postal locker parcels
  const stop1IboxId = 'STOP-02-GUANGFU-IBOX';
  const iboxParcels: ParcelItem[] = [
    {
      trackingId: makeTracking('FP', 1),
      brandId: 'formosa_post',
      stopId: stop1IboxId,
      townZh: '光復',
      channel: 'locker_replenish',
      sizeTier: 'S60',
      weightKg: 1.4,
      tempTier: 'ambient',
      currentTempC: 24,
      timeSlot: 'before_13',
      codAmountNtd: 0,
      isReversePickup: false,
      isFragile: false,
      isScamSuspect: false,
      isInClosedTote: false,
      moisturePct: 0,
      integrityPct: 100,
      recipientLabelZh: '光復糖廠宿舎 林先生',
      itemDescZh: '文具書籍小包 (e郵櫃投遞)',
    },
    {
      trackingId: makeTracking('FP', 2),
      brandId: 'formosa_post',
      stopId: stop1IboxId,
      townZh: '光復',
      channel: 'locker_replenish',
      sizeTier: 'S90',
      weightKg: 3.2,
      tempTier: 'ambient',
      currentTempC: 24,
      timeSlot: 'before_13',
      codAmountNtd: 0,
      isReversePickup: false,
      isFragile: true,
      isScamSuspect: false,
      isInClosedTote: false,
      moisturePct: 0,
      integrityPct: 100,
      recipientLabelZh: '大進村 陳小姐',
      itemDescZh: '玻璃罐裝蜂蜜禮盒 (易碎)',
    },
  ];
  outboundParcels.push(...iboxParcels);

  // Stop 2: 光復中正路 透天厝 #1 — COD cash + optional 幽靈包裹 scam-suspect COD parcel
  const stop2ToutianCodId = 'STOP-03-GUANGFU-TOUTIAN-COD';
  const codOptions = [1340, 1460, 1580, 1680] as const;
  const primaryCodNtd = codOptions[Math.floor(rng() * codOptions.length)] ?? 1340;
  const toutianCodParcels: ParcelItem[] = [
    {
      trackingId: makeTracking('LH', 3),
      brandId: 'lynx_home',
      stopId: stop2ToutianCodId,
      townZh: '光復',
      channel: 'home_delivery',
      sizeTier: 'S90',
      weightKg: 6.5,
      tempTier: 'chilled',
      currentTempC: 4.0,
      timeSlot: 'before_13',
      codAmountNtd: primaryCodNtd,
      isReversePickup: false,
      isFragile: false,
      isScamSuspect: false,
      isInClosedTote: false,
      moisturePct: 0,
      integrityPct: 100,
      recipientLabelZh: '中正路一段 吳阿嬤',
      itemDescZh: '低溫冷藏鮮奶與手工饅頭組',
    },
  ];

  if (enableGhost) {
    toutianCodParcels.push({
      trackingId: makeTracking('GW', 4),
      brandId: 'gull_way',
      stopId: stop2ToutianCodId,
      townZh: '光復',
      channel: 'home_delivery',
      sizeTier: 'S60',
      weightKg: 0.45,
      tempTier: 'ambient',
      currentTempC: 25,
      timeSlot: 'unassigned',
      codAmountNtd: 1680,
      isReversePickup: false,
      isFragile: false,
      isScamSuspect: true,
      scamWarningSigns: [
        '寄件人僅標示「跨境集運倉儲客服組」無實體退貨地址',
        '品名標示「精品百貨配件」與收件長輩網購紀錄不符',
      ],
      isInClosedTote: false,
      moisturePct: 0,
      integrityPct: 100,
      recipientLabelZh: '中正路一段 吳阿嬤',
      itemDescZh: '跨境代收貨到付款小包 (疑似幽靈包裹)',
    });
  }
  outboundParcels.push(...toutianCodParcels);

  // Stop 3: 光復中正路 透天厝 #2 — Absent recipient -> call-to-hide under 採光罩 + porch 退貨 pickup
  const stop3ToutianAbsentId = 'STOP-04-GUANGFU-TOUTIAN-ABSENT';
  const toutianAbsentParcels: ParcelItem[] = [
    {
      trackingId: makeTracking('KW', 5),
      brandId: 'koo_wind',
      stopId: stop3ToutianAbsentId,
      townZh: '光復',
      channel: 'home_delivery',
      sizeTier: 'S60',
      weightKg: 2.8,
      tempTier: 'ambient',
      currentTempC: 25,
      timeSlot: 'before_13',
      codAmountNtd: 0,
      isReversePickup: false,
      isFragile: false,
      isScamSuspect: false,
      isInClosedTote: false,
      moisturePct: 0,
      integrityPct: 100,
      recipientLabelZh: '中正路二段 張先生',
      itemDescZh: '一撕即開箱日用濾水壺濾芯',
    },
    {
      trackingId: makeTracking('BB', 6),
      brandId: 'bobo_mall',
      stopId: stop3ToutianAbsentId,
      townZh: '光復',
      channel: 'home_delivery',
      sizeTier: 'S90',
      weightKg: 4.1,
      tempTier: 'ambient',
      currentTempC: 25,
      timeSlot: 'before_13',
      codAmountNtd: 0,
      isReversePickup: true,
      isFragile: true,
      isScamSuspect: false,
      isInClosedTote: false,
      moisturePct: 0,
      integrityPct: 100,
      recipientLabelZh: '中正路二段 張先生 (預約退貨放置門廊)',
      itemDescZh: '波波箱小家電預約退貨件',
    },
  ];
  const stop3Outbound = [toutianAbsentParcels[0]!];
  const stop3Reverse = [toutianAbsentParcels[1]!];
  outboundParcels.push(...stop3Outbound);
  allReverseParcels.push(...stop3Reverse);

  // Stop 4: 光復 8-TWELVE 便利通 (CVS tote drop + return tote reverse pickup)
  const stop4CvsId = 'STOP-05-GUANGFU-CVS';
  const cvsInboundParcels: ParcelItem[] = [
    {
      trackingId: makeTracking('ET', 7),
      brandId: 'eight_twelve',
      stopId: stop4CvsId,
      townZh: '光復',
      channel: 'cvs_tote',
      sizeTier: 'S60',
      weightKg: 2.2,
      tempTier: 'ambient',
      currentTempC: 24,
      timeSlot: 'before_13',
      codAmountNtd: 0,
      isReversePickup: false,
      isFragile: false,
      isScamSuspect: false,
      isInClosedTote: true,
      toteId: 'TOTE-GF-IN-01',
      moisturePct: 0,
      integrityPct: 100,
      recipientLabelZh: '8-TWELVE 光復門市店配箱 #1',
      itemDescZh: '便利通店到店常溫物流箱 A',
    },
    {
      trackingId: makeTracking('ET', 8),
      brandId: 'eight_twelve',
      stopId: stop4CvsId,
      townZh: '光復',
      channel: 'cvs_tote',
      sizeTier: 'S90',
      weightKg: 4.8,
      tempTier: 'ambient',
      currentTempC: 24,
      timeSlot: 'before_13',
      codAmountNtd: 0,
      isReversePickup: false,
      isFragile: false,
      isScamSuspect: false,
      isInClosedTote: true,
      toteId: 'TOTE-GF-IN-02',
      moisturePct: 0,
      integrityPct: 100,
      recipientLabelZh: '8-TWELVE 光復門市店配箱 #2',
      itemDescZh: '便利通店到店常溫物流箱 B',
    },
  ];
  const cvsReturnParcels: ParcelItem[] = [
    {
      trackingId: makeTracking('RT', 9),
      brandId: 'eight_twelve',
      stopId: stop4CvsId,
      townZh: '光復',
      channel: 'reverse_return',
      sizeTier: 'S90',
      weightKg: 5.4,
      tempTier: 'ambient',
      currentTempC: 24,
      timeSlot: 'unassigned',
      codAmountNtd: 0,
      isReversePickup: true,
      isFragile: false,
      isScamSuspect: false,
      isInClosedTote: true,
      toteId: 'TOTE-GF-RET-01',
      moisturePct: 0,
      integrityPct: 100,
      recipientLabelZh: '8-TWELVE 光復門市退貨便回收箱',
      itemDescZh: '門市顧客退貨逆物流封閉物流箱',
    },
  ];
  outboundParcels.push(...cvsInboundParcels);
  allReverseParcels.push(...cvsReturnParcels);

  // Stop 5: 玉里中山路 橘皮智取店 (smart_locker — replenishment across S/M/L + 5-day overdue clearing)
  const stop5LockerId = 'STOP-06-YULI-SMART-LOCKER';
  const lockerSizes: readonly SizeTier[] = ['S60', 'S60', 'S60', 'S90', 'S90', 'S120'];
  const lockerParcels: ParcelItem[] = lockerSizes.map((sz, idx) => ({
    trackingId: makeTracking('JP', 10 + idx),
    brandId: 'jupi_mall',
    stopId: stop5LockerId,
    townZh: '玉里',
    channel: 'locker_replenish',
    sizeTier: sz,
    weightKg: sz === 'S60' ? 1.5 : sz === 'S90' ? 3.8 : 7.6,
    tempTier: 'ambient',
    currentTempC: 25,
    timeSlot: 'unassigned',
    codAmountNtd: 0,
    isReversePickup: false,
    isFragile: idx === 4,
    isScamSuspect: false,
    isInClosedTote: true,
    toteId: idx < 3 ? 'TOTE-YL-JP-01' : 'TOTE-YL-JP-02',
    moisturePct: 0,
    integrityPct: 100,
    recipientLabelZh: `橘皮智取玉里中山店 取件戶#${idx + 1}`,
    itemDescZh: `橘皮智取店補貨包裹 (${sz})`,
  }));
  outboundParcels.push(...lockerParcels);

  const overdueParcelIdA = makeTracking('JP-EXP', 91);
  const overdueParcelIdB = makeTracking('JP-EXP', 92);
  const lockerReturnDropId = makeTracking('JP-DROP', 93);
  const lockerCabinets: readonly LockerCabinetSlot[] = [
    { doorId: 'A01', slotSize: 'S', occupiedParcelId: null, overdueDays: 0, isReturnDropCabinet: false },
    { doorId: 'A02', slotSize: 'S', occupiedParcelId: null, overdueDays: 0, isReturnDropCabinet: false },
    { doorId: 'A04', slotSize: 'S', occupiedParcelId: overdueParcelIdA, overdueDays: 6, isReturnDropCabinet: false },
    { doorId: 'B11', slotSize: 'M', occupiedParcelId: 'JP-ACTIVE-2DAY', overdueDays: 2, isReturnDropCabinet: false },
    { doorId: 'B12', slotSize: 'M', occupiedParcelId: overdueParcelIdB, overdueDays: 5, isReturnDropCabinet: false },
    { doorId: 'B13', slotSize: 'M', occupiedParcelId: null, overdueDays: 0, isReturnDropCabinet: false },
    { doorId: 'C02', slotSize: 'L', occupiedParcelId: null, overdueDays: 0, isReturnDropCabinet: false },
    { doorId: 'R01', slotSize: 'M', occupiedParcelId: lockerReturnDropId, overdueDays: 1, isReturnDropCabinet: true },
  ];

  // Stop 6: 玉里 6樓華廈警衛室 (guard_lobby — ambient prepaid batch + frozen & COD refusal -> intercom fallback)
  const stop6GuardId = 'STOP-07-YULI-GUARD-LOBBY';
  const guardParcels: ParcelItem[] = [
    {
      trackingId: makeTracking('PC', 20),
      brandId: 'pc_fast',
      stopId: stop6GuardId,
      townZh: '玉里',
      channel: 'home_delivery',
      sizeTier: 'S90',
      weightKg: 3.6,
      tempTier: 'ambient',
      currentTempC: 25,
      timeSlot: 'before_13',
      codAmountNtd: 0,
      isReversePickup: false,
      isFragile: true,
      isScamSuspect: false,
      isInClosedTote: false,
      moisturePct: 0,
      integrityPct: 100,
      recipientLabelZh: '玉里山水華廈 3F-A 劉先生',
      itemDescZh: '24h跨區無線路由器 (常溫已付款)',
    },
    {
      trackingId: makeTracking('LH', 21),
      brandId: 'lynx_home',
      stopId: stop6GuardId,
      townZh: '玉里',
      channel: 'home_delivery',
      sizeTier: 'S90',
      weightKg: 7.2,
      tempTier: 'frozen',
      currentTempC: -18.0,
      timeSlot: 'before_13',
      codAmountNtd: 0,
      isReversePickup: false,
      isFragile: false,
      isScamSuspect: false,
      isInClosedTote: false,
      moisturePct: 0,
      integrityPct: 100,
      recipientLabelZh: '玉里山水華廈 5F-B 黃太太',
      itemDescZh: '山貓冷凍海鮮水餃組 (-18°C)',
    },
    {
      trackingId: makeTracking('TJ', 22),
      brandId: 'tung_jung',
      stopId: stop6GuardId,
      townZh: '玉里',
      channel: 'home_delivery',
      sizeTier: 'S120',
      weightKg: 12.4,
      tempTier: 'ambient',
      currentTempC: 25,
      timeSlot: 'slot_14_18',
      codAmountNtd: 890,
      isReversePickup: false,
      isFragile: false,
      isScamSuspect: false,
      isInClosedTote: false,
      moisturePct: 0,
      integrityPct: 100,
      recipientLabelZh: '玉里山水華廈 6F-C 鄭先生',
      itemDescZh: '東榮五金工具箱 (貨到付款)',
    },
  ];
  outboundParcels.push(...guardParcels);

  const stops: readonly DeliveryStop[] = [
    {
      stopId: stop0DepotId,
      sequenceIndex: 0,
      townZh: '花蓮',
      nameZh: '花蓮山貓營業所 (晨間理貨裝車區)',
      addressZh: '花蓮縣吉安鄉/花蓮市台9線物流園區1號',
      corridorHighwayZh: '台9線 0K 起點',
      archetype: 'depot',
      brandId: 'lynx_home',
      position: { x: 120, y: 18, z: 420 },
      drySafeZone: { minX: 112, minZ: 412, maxX: 128, maxZ: 428 },
      outboundParcelIds: [],
      reversePickupParcels: [],
    },
    {
      stopId: stop1IboxId,
      sequenceIndex: 1,
      townZh: '光復',
      nameZh: '光復糖廠 東華郵務 e郵櫃',
      addressZh: '花蓮縣光復鄉糖廠街19號旁郵務櫃亭',
      corridorHighwayZh: '台9線 光復段',
      archetype: 'ibox',
      brandId: 'formosa_post',
      position: { x: 340, y: 132, z: -18200 },
      drySafeZone: { minX: 337, minZ: -18203, maxX: 343, maxZ: -18197 },
      outboundParcelIds: iboxParcels.map((p) => p.trackingId),
      reversePickupParcels: [],
    },
    {
      stopId: stop2ToutianCodId,
      sequenceIndex: 2,
      townZh: '光復',
      nameZh: '光復中正路一段 吳宅透天厝',
      addressZh: '花蓮縣光復鄉中正路一段88號',
      corridorHighwayZh: '台9線 / 光復中正路',
      archetype: 'toutian',
      brandId: 'lynx_home',
      position: { x: 410, y: 134, z: -18650 },
      drySafeZone: { minX: 407, minZ: -18653, maxX: 413, maxZ: -18647 },
      outboundParcelIds: toutianCodParcels.map((p) => p.trackingId),
      reversePickupParcels: [],
      toutianRule: {
        recipientPresent: true,
        callToHideAllowed: false,
      },
    },
    {
      stopId: stop3ToutianAbsentId,
      sequenceIndex: 3,
      townZh: '光復',
      nameZh: '光復中正路二段 張宅透天厝',
      addressZh: '花蓮縣光復鄉中正路二段142號',
      corridorHighwayZh: '台9線 / 光復中正路',
      archetype: 'toutian',
      brandId: 'koo_wind',
      position: { x: 455, y: 135, z: -18910 },
      drySafeZone: { minX: 452, minZ: -18913, maxX: 458, maxZ: -18907 },
      outboundParcelIds: stop3Outbound.map((p) => p.trackingId),
      reversePickupParcels: stop3Reverse,
      toutianRule: {
        recipientPresent: false,
        callToHideAllowed: true,
        safeHideSpotLabelZh: '採光罩',
        callInstructionZh: '收件人外出上班：請放車庫採光罩下乾燥處並拍照存證，順便收走門廊退貨件',
      },
    },
    {
      stopId: stop4CvsId,
      sequenceIndex: 4,
      townZh: '光復',
      nameZh: '8-TWELVE 便利通 光復中正門市',
      addressZh: '花蓮縣光復鄉中正路一段215號',
      corridorHighwayZh: '台9線 光復市區',
      archetype: 'cvs',
      brandId: 'eight_twelve',
      position: { x: 490, y: 134, z: -19120 },
      drySafeZone: { minX: 484, minZ: -19126, maxX: 496, maxZ: -19114 },
      outboundParcelIds: cvsInboundParcels.map((p) => p.trackingId),
      reversePickupParcels: cvsReturnParcels,
      cvsRule: {
        inboundToteIds: ['TOTE-GF-IN-01', 'TOTE-GF-IN-02'],
        returnToteIds: ['TOTE-GF-RET-01'],
      },
    },
    {
      stopId: stop5LockerId,
      sequenceIndex: 5,
      townZh: '玉里',
      nameZh: '橘皮智取店 玉里中山門市',
      addressZh: '花蓮縣玉里鎮中山路二段56號',
      corridorHighwayZh: '台9線 → 玉里中山路',
      archetype: 'smart_locker',
      brandId: 'jupi_mall',
      position: { x: -620, y: 142, z: -56400 },
      drySafeZone: { minX: -625, minZ: -56405, maxX: -615, maxZ: -56395 },
      outboundParcelIds: lockerParcels.map((p) => p.trackingId),
      reversePickupParcels: [],
      lockerRule: {
        overdueDayThreshold: LOCKER_OVERDUE_DAYS_THRESHOLD,
        cabinets: lockerCabinets,
      },
    },
    {
      stopId: stop6GuardId,
      sequenceIndex: 6,
      townZh: '玉里',
      nameZh: '玉里山水6樓華廈 警衛管理室',
      addressZh: '花蓮縣玉里鎮中山路一段198號',
      corridorHighwayZh: '玉里市區 → 玉里營業所簽到',
      archetype: 'guard_lobby',
      brandId: 'lynx_home',
      position: { x: -540, y: 143, z: -56880 },
      drySafeZone: { minX: -544, minZ: -56884, maxX: -536, maxZ: -56876 },
      outboundParcelIds: guardParcels.map((p) => p.trackingId),
      reversePickupParcels: [],
      guardLobbyRule: {
        lunchStartMinutes: 12 * 60,
        lunchEndMinutes: 13 * 60,
        refusesColdChain: true,
        refusesUnenvelopedCod: true,
      },
    },
  ];

  return {
    shiftId: `SHIFT-MORNING-SWEEP-${seed}`,
    seed,
    titleZh: '縱谷晨間綜合配 (花蓮營業所 → 光復 → 玉里)',
    corridorSummaryZh: '花蓮營業所 → 台9線 → 光復(糖廠/中正路/超商) → 玉里(智取店/華廈警衛室/玉里營業所)',
    shiftStartMinutes: 7 * 60 + 30,
    returnCheckInHubZh: '玉里營業所',
    stops,
    outboundParcels,
    reversePickupParcels: allReverseParcels,
  };
}

// ---------------------------------------------------------------------------
// Carry Encumbrance Calculator (1-Hand, 2-Hand, 4-Wheel Folding Hand Trolley)
// ---------------------------------------------------------------------------

export type CarryMode = 'empty' | 'one_hand' | 'two_hand' | 'trolley' | 'overloaded';
export type GroundSurfaceType = 'smooth' | 'gravel' | 'curb_lip' | 'stairs';

export interface CarryEncumbranceInput {
  readonly parcels: readonly ParcelItem[];
  readonly usingTrolley: boolean;
  readonly surface?: GroundSurfaceType;
  readonly explicitToteCount?: number;
}

export interface CarryEncumbranceResult {
  readonly mode: CarryMode;
  readonly isValidLoad: boolean;
  readonly totalWeightKg: number;
  readonly parcelCount: number;
  readonly toteCount: number;
  readonly speedMps: number;
  readonly pdaFree: boolean;
  readonly canSprint: boolean;
  readonly lowerFovObscured: boolean;
  readonly trolleyRattle: boolean;
  readonly fragileDamageMultiplier: number;
  readonly blockedByStairs: boolean;
  readonly violationReasonZh?: string;
}

export const ONE_HAND_MAX_WEIGHT_KG = 5.0;
export const TWO_HAND_MAX_WEIGHT_KG = 20.0;
export const TROLLEY_MAX_PARCELS = 6;
export const TROLLEY_MAX_TOTES = 3;
export const TROLLEY_MAX_WEIGHT_KG = 120.0;

export function calculateCarryEncumbrance(
  input: CarryEncumbranceInput,
): CarryEncumbranceResult {
  const { parcels, usingTrolley } = input;
  const surface: GroundSurfaceType = input.surface ?? 'smooth';
  const totalWeightKg = Number(
    parcels.reduce((sum, p) => sum + p.weightKg, 0).toFixed(4),
  );
  const distinctTotes = new Set(
    parcels.map((p) => p.toteId).filter((id): id is string => id !== undefined),
  );
  const toteCount = input.explicitToteCount ?? distinctTotes.size;

  if (usingTrolley) {
    const overWeight = totalWeightKg > TROLLEY_MAX_WEIGHT_KG;
    const overParcels = parcels.length > TROLLEY_MAX_PARCELS;
    const overTotes = toteCount > TROLLEY_MAX_TOTES;

    if (overWeight || overParcels || overTotes) {
      return {
        mode: 'overloaded',
        isValidLoad: false,
        totalWeightKg,
        parcelCount: parcels.length,
        toteCount,
        speedMps: 0,
        pdaFree: false,
        canSprint: false,
        lowerFovObscured: false,
        trolleyRattle: false,
        fragileDamageMultiplier: 1.0,
        blockedByStairs: surface === 'stairs',
        violationReasonZh: '折疊手推車超載(上限6件包裹/3只物流箱/120公斤)',
      };
    }

    if (surface === 'stairs') {
      return {
        mode: 'trolley',
        isValidLoad: true,
        totalWeightKg,
        parcelCount: parcels.length,
        toteCount,
        speedMps: 0,
        pdaFree: false,
        canSprint: false,
        lowerFovObscured: false,
        trolleyRattle: false,
        fragileDamageMultiplier: 1.0,
        blockedByStairs: true,
        violationReasonZh: '折疊手推車無法上下樓梯，請停放一樓入口改徒手搬運',
      };
    }

    const isRough = surface === 'gravel' || surface === 'curb_lip';
    const speedMps =
      surface === 'smooth' ? 3.6 : surface === 'gravel' ? 2.7 : 2.1;
    const fragileDamageMultiplier =
      surface === 'smooth' ? 1.0 : surface === 'gravel' ? 2.25 : 3.2;

    return {
      mode: 'trolley',
      isValidLoad: true,
      totalWeightKg,
      parcelCount: parcels.length,
      toteCount,
      speedMps,
      pdaFree: false,
      canSprint: false,
      lowerFovObscured: false,
      trolleyRattle: isRough,
      fragileDamageMultiplier,
      blockedByStairs: false,
    };
  }

  // Not using trolley (on-foot hand carry)
  if (parcels.length === 0) {
    return {
      mode: 'empty',
      isValidLoad: true,
      totalWeightKg: 0,
      parcelCount: 0,
      toteCount: 0,
      speedMps: 4.5,
      pdaFree: true,
      canSprint: true,
      lowerFovObscured: false,
      trolleyRattle: false,
      fragileDamageMultiplier: 1.0,
      blockedByStairs: false,
    };
  }

  const singleParcel = parcels.length === 1 ? parcels[0] : undefined;

  // 1-hand carry: single S60 parcel <= 5 kg
  if (
    singleParcel !== undefined &&
    singleParcel.sizeTier === 'S60' &&
    totalWeightKg <= ONE_HAND_MAX_WEIGHT_KG
  ) {
    return {
      mode: 'one_hand',
      isValidLoad: true,
      totalWeightKg,
      parcelCount: 1,
      toteCount,
      speedMps: 4.5,
      pdaFree: true,
      canSprint: true,
      lowerFovObscured: false,
      trolleyRattle: false,
      fragileDamageMultiplier: 1.0,
      blockedByStairs: false,
    };
  }

  // Validate 2-hand carry constraints:
  // Either 1 parcel (S60 >5kg, or S90..S150) up to 20 kg, OR 2 stacked S60 parcels up to 20 kg
  const isTwoStackedS60 =
    parcels.length === 2 && parcels.every((p) => p.sizeTier === 'S60');
  const canTwoHand =
    totalWeightKg <= TWO_HAND_MAX_WEIGHT_KG &&
    (parcels.length === 1 || isTwoStackedS60);

  if (!canTwoHand) {
    return {
      mode: 'overloaded',
      isValidLoad: false,
      totalWeightKg,
      parcelCount: parcels.length,
      toteCount,
      speedMps: 0,
      pdaFree: false,
      canSprint: false,
      lowerFovObscured: parcels.some((p) => p.sizeTier === 'S150'),
      trolleyRattle: false,
      fragileDamageMultiplier: 1.0,
      blockedByStairs: false,
      violationReasonZh: '徒手搬運超限(上限20公斤；雙箱堆疊僅限2件S60)，請改用折疊手推車',
    };
  }

  // Linearly scale 2-hand walk speed 3.2 -> 2.2 m/s across 5..20 kg
  const clampedW = Math.min(
    TWO_HAND_MAX_WEIGHT_KG,
    Math.max(ONE_HAND_MAX_WEIGHT_KG, totalWeightKg),
  );
  const weightRatio =
    (clampedW - ONE_HAND_MAX_WEIGHT_KG) /
    (TWO_HAND_MAX_WEIGHT_KG - ONE_HAND_MAX_WEIGHT_KG);
  const speedMps = Number((3.2 - weightRatio * 1.0).toFixed(4));

  return {
    mode: 'two_hand',
    isValidLoad: true,
    totalWeightKg,
    parcelCount: parcels.length,
    toteCount,
    speedMps,
    pdaFree: false,
    canSprint: false,
    lowerFovObscured: parcels.some((p) => p.sizeTier === 'S150'),
    trolleyRattle: false,
    fragileDamageMultiplier: 1.0,
    blockedByStairs: false,
  };
}

// ---------------------------------------------------------------------------
// Rain Moisture Tick (+8%/s uncovered in heavy rain, 0%/s sheltered)
// & Fragile Deceleration / Rattle Damage Tick
// ---------------------------------------------------------------------------

export const HEAVY_RAIN_MOISTURE_RATE_PCT_PER_SEC = 8.0;
export const WET_DAMAGE_CLAIM_THRESHOLD_PCT = 25.0;
export const SAFE_BRAKING_DECEL_MPS2 = 4.5;
export const SAFE_CORNERING_ACCEL_MPS2 = 3.8;
export const SAFE_VERTICAL_JOLT_MPS2 = 2.0;

export interface RainExposureInput {
  readonly heavyRain: boolean;
  readonly isSheltered?: boolean;
  readonly underCanopy?: boolean; // 採光罩
  readonly insideArcade?: boolean; // 騎樓
  readonly trolleyRainCover?: boolean;
  readonly insideClosedTote?: boolean;
}

export function tickRainMoisture(
  parcel: ParcelItem,
  dtSeconds: number,
  exposure: RainExposureInput,
): ParcelItem {
  if (dtSeconds <= 0 || !exposure.heavyRain) {
    return parcel;
  }

  const protectedFromRain =
    parcel.isInClosedTote ||
    (exposure.insideClosedTote ?? false) ||
    (exposure.isSheltered ?? false) ||
    (exposure.underCanopy ?? false) ||
    (exposure.insideArcade ?? false) ||
    (exposure.trolleyRainCover ?? false);

  if (protectedFromRain) {
    return parcel;
  }

  const nextMoisture = Math.min(
    100,
    Number(
      (parcel.moisturePct + HEAVY_RAIN_MOISTURE_RATE_PCT_PER_SEC * dtSeconds).toFixed(4),
    ),
  );
  return {
    ...parcel,
    moisturePct: nextMoisture,
  };
}

export interface DecelerationShockInput {
  readonly longitudinalDecelMps2: number;
  readonly lateralAccelMps2?: number;
  readonly verticalJoltMps2?: number;
  readonly surfaceDamageMultiplier?: number;
}

export function tickFragileDecelerationDamage(
  parcel: ParcelItem,
  dtSeconds: number,
  shock: DecelerationShockInput,
): ParcelItem {
  if (dtSeconds <= 0) {
    return parcel;
  }

  const excessBraking = Math.max(0, shock.longitudinalDecelMps2 - SAFE_BRAKING_DECEL_MPS2);
  const excessLateral = Math.max(
    0,
    (shock.lateralAccelMps2 ?? 0) - SAFE_CORNERING_ACCEL_MPS2,
  );
  const excessJolt = Math.max(
    0,
    (shock.verticalJoltMps2 ?? 0) - SAFE_VERTICAL_JOLT_MPS2,
  );

  const combinedExcess = excessBraking + excessLateral * 0.9 + excessJolt * 1.4;
  if (combinedExcess <= 0) {
    return parcel;
  }

  // Non-fragile cartons resist normal hard braking and only dent under severe crash/drop jolts
  if (!parcel.isFragile && combinedExcess < 5.0) {
    return parcel;
  }

  const sensitivity = parcel.isFragile ? 3.2 : 0.65;
  const mult = shock.surfaceDamageMultiplier ?? 1.0;
  const lossPct = combinedExcess * sensitivity * mult * dtSeconds;
  const nextIntegrity = Math.max(
    0,
    Number((parcel.integrityPct - lossPct).toFixed(4)),
  );

  return {
    ...parcel,
    integrityPct: nextIntegrity,
  };
}

// ---------------------------------------------------------------------------
// COD Change Calculator & Waist-Pouch Denomination Tracker
// (NT$1000 / 500 / 100 / 50 / 10)
// ---------------------------------------------------------------------------

export const TW_DENOMINATIONS = [1000, 500, 100, 50, 10] as const;
export type TwDenomination = (typeof TW_DENOMINATIONS)[number];
export type DenominationCountMap = Readonly<Record<TwDenomination, number>>;

export interface CodWaistPouchState {
  readonly openingFloatNtd: number;
  readonly bills: DenominationCountMap;
  readonly recordedCashCodNtd: number;
  readonly recordedEpayCodNtd: number;
}

export function sumDenominationBills(
  bills: Partial<Record<TwDenomination, number>>,
): number {
  let total = 0;
  for (const denom of TW_DENOMINATIONS) {
    total += denom * (bills[denom] ?? 0);
  }
  return total;
}

export function createCodWaistPouch(
  initialBills: Partial<Record<TwDenomination, number>> = {
    1000: 0,
    500: 2,
    100: 8,
    50: 4,
    10: 10,
  },
): CodWaistPouchState {
  const normalized: Record<TwDenomination, number> = {
    1000: Math.max(0, Math.trunc(initialBills[1000] ?? 0)),
    500: Math.max(0, Math.trunc(initialBills[500] ?? 0)),
    100: Math.max(0, Math.trunc(initialBills[100] ?? 0)),
    50: Math.max(0, Math.trunc(initialBills[50] ?? 0)),
    10: Math.max(0, Math.trunc(initialBills[10] ?? 0)),
  };
  return {
    openingFloatNtd: sumDenominationBills(normalized),
    bills: normalized,
    recordedCashCodNtd: 0,
    recordedEpayCodNtd: 0,
  };
}

export interface CodChangeComputation {
  readonly ok: boolean;
  readonly codAmountNtd: number;
  readonly tenderedNtd: number;
  readonly changeDueNtd: number;
  readonly changeBills: DenominationCountMap;
  readonly updatedPouch?: CodWaistPouchState;
  readonly insufficientChangeAlert: boolean;
  readonly needsCvsBillBreakAlert: boolean;
  readonly messageZh: string;
}

const ZERO_BILLS: DenominationCountMap = {
  1000: 0,
  500: 0,
  100: 0,
  50: 0,
  10: 0,
};

function solveBoundedChange(
  amountNtd: number,
  available: DenominationCountMap,
): DenominationCountMap | null {
  if (amountNtd === 0) {
    return { ...ZERO_BILLS };
  }
  if (amountNtd < 0 || amountNtd % 10 !== 0) {
    return null;
  }

  const chosen: Record<TwDenomination, number> = {
    1000: 0,
    500: 0,
    100: 0,
    50: 0,
    10: 0,
  };

  const search = (idx: number, remaining: number): boolean => {
    if (remaining === 0) {
      return true;
    }
    if (idx >= TW_DENOMINATIONS.length) {
      return false;
    }
    const denom = TW_DENOMINATIONS[idx]!;
    const maxUse = Math.min(available[denom], Math.floor(remaining / denom));
    for (let count = maxUse; count >= 0; count -= 1) {
      chosen[denom] = count;
      if (search(idx + 1, remaining - count * denom)) {
        return true;
      }
    }
    chosen[denom] = 0;
    return false;
  };

  return search(0, amountNtd) ? chosen : null;
}

export function settleCodCashPayment(
  pouch: CodWaistPouchState,
  codAmountNtd: number,
  tenderedBills: Partial<Record<TwDenomination, number>>,
): CodChangeComputation {
  if (codAmountNtd <= 0 || codAmountNtd % 10 !== 0) {
    return {
      ok: false,
      codAmountNtd,
      tenderedNtd: sumDenominationBills(tenderedBills),
      changeDueNtd: 0,
      changeBills: ZERO_BILLS,
      insufficientChangeAlert: false,
      needsCvsBillBreakAlert: false,
      messageZh: 'COD應收金額需為NT$10之正整數倍',
    };
  }

  const tenderedNtd = sumDenominationBills(tenderedBills);
  if (tenderedNtd < codAmountNtd) {
    return {
      ok: false,
      codAmountNtd,
      tenderedNtd,
      changeDueNtd: 0,
      changeBills: ZERO_BILLS,
      insufficientChangeAlert: false,
      needsCvsBillBreakAlert: false,
      messageZh: `收現不足：應收 NT$${codAmountNtd}，實收 NT$${tenderedNtd}`,
    };
  }

  const changeDueNtd = tenderedNtd - codAmountNtd;
  const pooled: Record<TwDenomination, number> = {
    1000: pouch.bills[1000] + Math.max(0, Math.trunc(tenderedBills[1000] ?? 0)),
    500: pouch.bills[500] + Math.max(0, Math.trunc(tenderedBills[500] ?? 0)),
    100: pouch.bills[100] + Math.max(0, Math.trunc(tenderedBills[100] ?? 0)),
    50: pouch.bills[50] + Math.max(0, Math.trunc(tenderedBills[50] ?? 0)),
    10: pouch.bills[10] + Math.max(0, Math.trunc(tenderedBills[10] ?? 0)),
  };

  const solved = solveBoundedChange(changeDueNtd, pooled);
  if (solved === null) {
    const needsHundreds = (changeDueNtd % 500) >= 100 && pooled[100] === 0;
    return {
      ok: false,
      codAmountNtd,
      tenderedNtd,
      changeDueNtd,
      changeBills: ZERO_BILLS,
      insufficientChangeAlert: true,
      needsCvsBillBreakAlert: needsHundreds || pooled[100] === 0,
      messageZh:
        '腰包零鈔不足無法找零！請引導改刷QR電子支付或先至超商換開NT$1,000百鈔',
    };
  }

  const nextBills: Record<TwDenomination, number> = {
    1000: pooled[1000] - solved[1000],
    500: pooled[500] - solved[500],
    100: pooled[100] - solved[100],
    50: pooled[50] - solved[50],
    10: pooled[10] - solved[10],
  };

  const updatedPouch: CodWaistPouchState = {
    openingFloatNtd: pouch.openingFloatNtd,
    bills: nextBills,
    recordedCashCodNtd: pouch.recordedCashCodNtd + codAmountNtd,
    recordedEpayCodNtd: pouch.recordedEpayCodNtd,
  };

  const lowHundredWarning = nextBills[100] === 0;
  return {
    ok: true,
    codAmountNtd,
    tenderedNtd,
    changeDueNtd,
    changeBills: solved,
    updatedPouch,
    insufficientChangeAlert: false,
    needsCvsBillBreakAlert: lowHundredWarning,
    messageZh:
      changeDueNtd === 0
        ? `剛好免找零 (實收 NT$${codAmountNtd})`
        : lowHundredWarning
          ? `找零 NT$${changeDueNtd} 完成 (注意：腰包NT$100百鈔已用罄)`
          : `找零 NT$${changeDueNtd} 完成`,
  };
}

export function settleCodEpayPayment(
  pouch: CodWaistPouchState,
  codAmountNtd: number,
): CodWaistPouchState {
  if (codAmountNtd <= 0) {
    return pouch;
  }
  return {
    ...pouch,
    recordedEpayCodNtd: pouch.recordedEpayCodNtd + codAmountNtd,
  };
}

export interface DrawerReconciliationResult {
  readonly expectedCashInPouchNtd: number;
  readonly actualCashInPouchNtd: number;
  readonly expectedTotalCodNtd: number;
  readonly discrepancyNtd: number;
  readonly shortfallDeductionNtd: number;
  readonly isBalanced: boolean;
}

export function reconcileCodWaistPouch(
  pouch: CodWaistPouchState,
  manifestCollectedCashCodNtd: number,
  manifestCollectedEpayCodNtd: number = pouch.recordedEpayCodNtd,
): DrawerReconciliationResult {
  const expectedCashInPouchNtd = pouch.openingFloatNtd + manifestCollectedCashCodNtd;
  const actualCashInPouchNtd = sumDenominationBills(pouch.bills);
  const discrepancyNtd = actualCashInPouchNtd - expectedCashInPouchNtd;
  const epayDiff = pouch.recordedEpayCodNtd - manifestCollectedEpayCodNtd;
  const totalNetDiff = discrepancyNtd + epayDiff;
  const shortfallDeductionNtd = totalNetDiff < 0 ? Math.abs(totalNetDiff) : 0;

  return {
    expectedCashInPouchNtd,
    actualCashInPouchNtd,
    expectedTotalCodNtd: manifestCollectedCashCodNtd + manifestCollectedEpayCodNtd,
    discrepancyNtd: totalNetDiff,
    shortfallDeductionNtd,
    isBalanced: totalNetDiff === 0,
  };
}

// ---------------------------------------------------------------------------
// Shift Settlement Scorer (班次結算單 & 5-Star Corridor Town Reputation)
// ---------------------------------------------------------------------------

export type ParcelDeliveryOutcomeType =
  | 'delivered'
  | 'reverse_picked_up'
  | 'advised_scam_refusal'
  | 'undelivered_exception';

export interface ParcelSettlementRecord {
  readonly parcel: ParcelItem;
  readonly outcome: ParcelDeliveryOutcomeType;
  readonly completedAtMinutes: number;
  readonly thawed?: boolean;
}

export interface ShiftSettlementInput {
  readonly records: readonly ParcelSettlementRecord[];
  readonly trafficTicketFinesNtd: readonly number[];
  readonly codShortfallNtd: number;
  readonly initialTownStars?: Partial<Record<CorridorTownZh, number>>;
}

export interface ShiftSettlementSummary {
  readonly pieceEarningsNtd: number;
  readonly slaEligibleCount: number;
  readonly slaOnTimeCount: number;
  readonly slaCompliancePct: number;
  readonly slaBonusNtd: number;
  readonly ticketDeductionNtd: number;
  readonly wetClaimDeductionNtd: number;
  readonly crushClaimDeductionNtd: number;
  readonly thawClaimDeductionNtd: number;
  readonly codMismatchDeductionNtd: number;
  readonly totalDeductionsNtd: number;
  readonly netPayoutNtd: number;
  readonly townReputation: Readonly<
    Record<
      string,
      {
        readonly previousStars: number;
        readonly deltaStars: number;
        readonly updatedStars: number;
      }
    >
  >;
}

/**
 * Per-piece base rates (Section 4.5):
 * - Standard home parcel: NT$25–45 by SizeTier
 * - Cold-chain parcel (chilled/frozen): NT$55–75 by SizeTier
 * - Bulk locker/CVS item: NT$15–20 by SizeTier
 * - Verified 退貨 reverse pickup: NT$40 flat
 */
export function computePieceBaseRateNtd(parcel: ParcelItem): number {
  if (parcel.isReversePickup || parcel.channel === 'reverse_return') {
    return 40;
  }
  if (parcel.tempTier === 'chilled' || parcel.tempTier === 'frozen') {
    switch (parcel.sizeTier) {
      case 'S60':
        return 55;
      case 'S90':
        return 62;
      case 'S120':
        return 68;
      case 'S150':
        return 75;
    }
  }
  if (parcel.channel === 'locker_replenish' || parcel.channel === 'cvs_tote') {
    switch (parcel.sizeTier) {
      case 'S60':
        return 15;
      case 'S90':
        return 17;
      case 'S120':
        return 19;
      case 'S150':
        return 20;
    }
  }
  switch (parcel.sizeTier) {
    case 'S60':
      return 25;
    case 'S90':
      return 32;
    case 'S120':
      return 38;
    case 'S150':
      return 45;
  }
}

export function isParcelOnTimeForSla(
  timeSlot: TimeSlot,
  completedAtMinutes: number,
): boolean {
  if (timeSlot === 'unassigned') {
    return true;
  }
  if (timeSlot === 'before_13') {
    return completedAtMinutes <= 13 * 60;
  }
  // slot_14_18: 14:00 (840) to 18:00 (1080)
  return completedAtMinutes >= 14 * 60 && completedAtMinutes <= 18 * 60;
}

export function scoreShiftSettlement(
  input: ShiftSettlementInput,
): ShiftSettlementSummary {
  let pieceEarningsNtd = 0;
  let slaEligibleCount = 0;
  let slaOnTimeCount = 0;
  let wetClaimDeductionNtd = 0;
  let crushClaimDeductionNtd = 0;
  let thawClaimDeductionNtd = 0;

  const townDeltaMap = new Map<CorridorTownZh, number>();
  const addTownDelta = (town: CorridorTownZh, delta: number): void => {
    townDeltaMap.set(town, (townDeltaMap.get(town) ?? 0) + delta);
  };

  for (const rec of input.records) {
    const { parcel, outcome } = rec;
    addTownDelta(parcel.townZh, 0);

    if (outcome === 'advised_scam_refusal') {
      if (parcel.isScamSuspect) {
        addTownDelta(parcel.townZh, 0.35);
      } else {
        addTownDelta(parcel.townZh, -0.15);
      }
      continue;
    }

    if (outcome === 'undelivered_exception') {
      if (parcel.timeSlot !== 'unassigned') {
        slaEligibleCount += 1;
      }
      addTownDelta(parcel.townZh, -0.1);
      continue;
    }

    pieceEarningsNtd += computePieceBaseRateNtd(parcel);

    if (parcel.timeSlot !== 'unassigned') {
      slaEligibleCount += 1;
      if (isParcelOnTimeForSla(parcel.timeSlot, rec.completedAtMinutes)) {
        slaOnTimeCount += 1;
        addTownDelta(parcel.townZh, 0.06);
      } else {
        addTownDelta(parcel.townZh, -0.18);
      }
    } else {
      addTownDelta(parcel.townZh, 0.04);
    }

    if (parcel.moisturePct >= WET_DAMAGE_CLAIM_THRESHOLD_PCT) {
      const claim = parcel.moisturePct >= 60 ? 600 : 300;
      wetClaimDeductionNtd += claim;
      addTownDelta(parcel.townZh, -0.35);
    }

    if (parcel.integrityPct < 75) {
      const severity = 75 - parcel.integrityPct;
      const claim = Math.min(2000, Math.max(300, Math.round(300 + severity * 18)));
      crushClaimDeductionNtd += claim;
      addTownDelta(parcel.townZh, -0.4);
    }

    const isThawed =
      (rec.thawed ?? false) ||
      (parcel.tempTier === 'frozen' && parcel.currentTempC > -10.0) ||
      (parcel.tempTier === 'chilled' && parcel.currentTempC > 10.0);
    if (isThawed) {
      const claim = parcel.tempTier === 'frozen' ? 1200 : 700;
      thawClaimDeductionNtd += claim;
      addTownDelta(parcel.townZh, -0.5);
    }
  }

  const fullSlaCompliance =
    input.records.length > 0 &&
    (slaEligibleCount === 0 || slaOnTimeCount === slaEligibleCount) &&
    input.records.every((r) => r.outcome !== 'undelivered_exception');

  const slaCompliancePct =
    slaEligibleCount === 0
      ? input.records.length > 0
        ? 100
        : 0
      : Number(((slaOnTimeCount / slaEligibleCount) * 100).toFixed(2));

  const slaBonusNtd = fullSlaCompliance ? Math.round(pieceEarningsNtd * 0.2) : 0;

  const ticketDeductionNtd = input.trafficTicketFinesNtd.reduce(
    (sum, fine) => sum + Math.max(0, fine),
    0,
  );
  const codMismatchDeductionNtd = Math.max(0, Math.round(input.codShortfallNtd));

  const totalDeductionsNtd =
    ticketDeductionNtd +
    wetClaimDeductionNtd +
    crushClaimDeductionNtd +
    thawClaimDeductionNtd +
    codMismatchDeductionNtd;

  const netPayoutNtd = pieceEarningsNtd + slaBonusNtd - totalDeductionsNtd;

  const townReputation: Record<
    string,
    { previousStars: number; deltaStars: number; updatedStars: number }
  > = {};

  for (const [town, rawDelta] of townDeltaMap.entries()) {
    const prev = input.initialTownStars?.[town] ?? 4.0;
    const clampedUpdated = Math.min(5.0, Math.max(1.0, Number((prev + rawDelta).toFixed(2))));
    const actualDelta = Number((clampedUpdated - prev).toFixed(2));
    townReputation[town] = {
      previousStars: prev,
      deltaStars: actualDelta,
      updatedStars: clampedUpdated,
    };
  }

  return {
    pieceEarningsNtd,
    slaEligibleCount,
    slaOnTimeCount,
    slaCompliancePct,
    slaBonusNtd,
    ticketDeductionNtd,
    wetClaimDeductionNtd,
    crushClaimDeductionNtd,
    thawClaimDeductionNtd,
    codMismatchDeductionNtd,
    totalDeductionsNtd,
    netPayoutNtd,
    townReputation,
  };
}
