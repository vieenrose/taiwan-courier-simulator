/**
 * Milestone 15 (v3.0 Living Taiwan World) — Seeded East-Taiwan B2C Township Shift Manifest Generator.
 * Generates deterministic 4..7-stop courier shifts across 台東營業所 -> 太麻里 -> 金崙 -> 大武 -> 草埔
 * using 100% original fictional Taiwanese parody brands and natural 繁體中文 SKUs.
 */

import {
  type CourierManifestStop,
  type CourierParcelSpec,
  type CourierShiftManifest,
  type CourierStopArchetype,
  type CourierTruckVariant,
  HEAVY_COE_RIG_COUNT,
  type M15CorridorTown,
  type M15ParodyBrand,
  M15_FRAGILITY_CONSTANTS,
  M15_HAPTICS_CONSTANTS,
  M15_PARODY_BRANDS,
  type Xorshift32Rng,
  clamp,
  createRngState,
  isValidLockerSlotId,
  nextRngInt,
} from './m15LivingWorldContracts';

export interface GenerateManifestOptions {
  readonly seed: number;
  readonly stopCount?: number;
  readonly includeAllArchetypes?: boolean;
}

export interface ManifestComplianceAudit {
  readonly valid: boolean;
  readonly heavyCoeRigCount: typeof HEAVY_COE_RIG_COUNT;
  readonly stopCountInBounds: boolean;
  readonly massWithinLimit: boolean;
  readonly parodyBrandsOnly: boolean;
  readonly lockerSlotsValid: boolean;
  readonly coldChainCodValid: boolean;
  readonly uniqueArchetypeCount: number;
}

interface StopCatalogTemplate {
  readonly archetype: CourierStopArchetype;
  readonly town: M15CorridorTown;
  readonly locationNameZh: string;
  readonly brand: M15ParodyBrand;
  readonly routeKm: number;
  readonly bayX: number;
  readonly bayZ: number;
  readonly curbsideHazard: boolean;
  readonly baseTariffNt: number;
}

interface ParcelCatalogTemplate {
  readonly skuTitleZh: string;
  readonly consigneeZh: string;
  readonly brand: M15ParodyBrand;
  readonly massKg: number;
  readonly fragile: boolean;
  readonly coldChain: boolean;
  readonly codAmountNt: number;
}

const DEPOT_TEMPLATES: readonly StopCatalogTemplate[] = Object.freeze([
  {
    archetype: 'DEPOT_LOADOUT',
    town: '台東營業所',
    locationNameZh: '東榮貨運 台東營業所 第一裝卸月台',
    brand: '東榮貨運',
    routeKm: 0.0,
    bayX: 0.0,
    bayZ: 0.0,
    curbsideHazard: false,
    baseTariffNt: 350,
  },
  {
    archetype: 'DEPOT_LOADOUT',
    town: '太麻里',
    locationNameZh: '東榮貨運 太麻里營業所 捲門理貨區',
    brand: '東榮貨運',
    routeKm: 0.0,
    bayX: 12.0,
    bayZ: -4.0,
    curbsideHazard: false,
    baseTariffNt: 350,
  },
]);

const DELIVERY_STOP_TEMPLATES: readonly StopCatalogTemplate[] = Object.freeze([
  {
    archetype: 'TOUTIAN_DOORSTEP',
    town: '太麻里',
    locationNameZh: '東台茶行 太麻里街區透天厝騎樓',
    brand: '東台茶行',
    routeKm: 11.4,
    bayX: 420.0,
    bayZ: -18.5,
    curbsideHazard: true,
    baseTariffNt: 420,
  },
  {
    archetype: 'POSTAL_COUNTER_BULK',
    town: '太麻里',
    locationNameZh: '東華郵務 太麻里支局 臨櫃交寄前庭',
    brand: '東華郵務',
    routeKm: 13.2,
    bayX: 545.0,
    bayZ: 14.0,
    curbsideHazard: false,
    baseTariffNt: 480,
  },
  {
    archetype: 'SMART_LOCKER_BARCODE',
    town: '金崙',
    locationNameZh: '好鄰居智取店 24H 自助包裹智取櫃 (金崙站前店)',
    brand: '好鄰居智取店',
    routeKm: 24.6,
    bayX: 1120.0,
    bayZ: -12.0,
    curbsideHazard: true,
    baseTariffNt: 390,
  },
  {
    archetype: 'TOUTIAN_DOORSTEP',
    town: '金崙',
    locationNameZh: '福德祠 金崙溫泉街口騎樓奉茶亭',
    brand: '福德祠',
    routeKm: 25.8,
    bayX: 1215.0,
    bayZ: -15.5,
    curbsideHazard: true,
    baseTariffNt: 430,
  },
  {
    archetype: 'SMART_LOCKER_BARCODE',
    town: '大武',
    locationNameZh: '77-PLUS 門市智取櫃 (大武濱海門市)',
    brand: '77-PLUS',
    routeKm: 43.5,
    bayX: 2040.0,
    bayZ: -10.5,
    curbsideHazard: true,
    baseTariffNt: 400,
  },
  {
    archetype: 'HARBOR_FROSTLINK_COD',
    town: '大武',
    locationNameZh: '大武漁港 FROSTLINK 極凍冷鏈集貨碼頭',
    brand: 'FROSTLINK',
    routeKm: 45.2,
    bayX: 2190.0,
    bayZ: 34.0,
    curbsideHazard: false,
    baseTariffNt: 680,
  },
  {
    archetype: 'SMART_LOCKER_BARCODE',
    town: '草埔',
    locationNameZh: '好鄰居智取店 24H 自助包裹智取櫃 (草埔南迴門市)',
    brand: '好鄰居智取店',
    routeKm: 56.8,
    bayX: 2860.0,
    bayZ: -11.0,
    curbsideHazard: true,
    baseTariffNt: 460,
  },
]);

const TOUTIAN_PARCELS: readonly ParcelCatalogTemplate[] = Object.freeze([
  {
    skuTitleZh: '鹿野紅烏龍陶甕禮盒 [易碎]',
    consigneeZh: '東台茶行 林掌櫃',
    brand: '東台茶行',
    massKg: 8.5,
    fragile: true,
    coldChain: false,
    codAmountNt: 0,
  },
  {
    skuTitleZh: '金崙溫泉民宿備品箱',
    consigneeZh: '東台茶行 金崙溫泉門市',
    brand: '東台茶行',
    massKg: 14.0,
    fragile: false,
    coldChain: false,
    codAmountNt: 0,
  },
  {
    skuTitleZh: '福德祠祈福琉璃宮燈組 [易碎]',
    consigneeZh: '福德祠 管理委員會陳主委',
    brand: '福德祠',
    massKg: 11.2,
    fragile: true,
    coldChain: false,
    codAmountNt: 0,
  },
]);

const LOCKER_PARCELS: readonly ParcelCatalogTemplate[] = Object.freeze([
  {
    skuTitleZh: '花東縱谷洛神花蜜餞智取箱',
    consigneeZh: '好鄰居智取店 會員取件櫃',
    brand: '好鄰居智取店',
    massKg: 5.4,
    fragile: false,
    coldChain: false,
    codAmountNt: 0,
  },
  {
    skuTitleZh: '77-PLUS 門市預購手作鳳梨酥禮盒 [易碎]',
    consigneeZh: '77-PLUS 門市智取櫃收件中心',
    brand: '77-PLUS',
    massKg: 6.8,
    fragile: true,
    coldChain: false,
    codAmountNt: 0,
  },
  {
    skuTitleZh: '南迴山產乾燥段木香菇禮袋',
    consigneeZh: '好鄰居智取店 自助取貨站',
    brand: '好鄰居智取店',
    massKg: 4.2,
    fragile: false,
    coldChain: false,
    codAmountNt: 0,
  },
]);

const POSTAL_PARCELS: readonly ParcelCatalogTemplate[] = Object.freeze([
  {
    skuTitleZh: '太麻里產地直寄釋迦雙層防撞箱 [易碎]',
    consigneeZh: '東華郵務 太麻里支局 大宗郵務窗口',
    brand: '東華郵務',
    massKg: 22.0,
    fragile: true,
    coldChain: false,
    codAmountNt: 0,
  },
  {
    skuTitleZh: '東華郵務 花東標準郵務包裹籠車箱',
    consigneeZh: '東華郵務 太麻里支局 值班襄理',
    brand: '東華郵務',
    massKg: 28.5,
    fragile: false,
    coldChain: false,
    codAmountNt: 0,
  },
]);

const FROSTLINK_PARCELS: readonly ParcelCatalogTemplate[] = Object.freeze([
  {
    skuTitleZh: '大武漁港極凍鬼頭刀魚排保冷箱 (<= -16.0°C)',
    consigneeZh: '大武漁港 FROSTLINK 極凍冷鏈水產行',
    brand: 'FROSTLINK',
    massKg: 32.0,
    fragile: true,
    coldChain: true,
    codAmountNt: 3600,
  },
  {
    skuTitleZh: '太平洋急凍生食級胭脂蝦箱 (<= -16.0°C)',
    consigneeZh: '山貓宅急送 大武港冷鏈轉運組',
    brand: '山貓宅急送',
    massKg: 26.0,
    fragile: true,
    coldChain: true,
    codAmountNt: 2400,
  },
  {
    skuTitleZh: '深海紅魽真空極凍生魚片箱 (<= -16.0°C)',
    consigneeZh: '大武漁港 FROSTLINK 海鮮直銷站',
    brand: 'FROSTLINK',
    massKg: 35.0,
    fragile: true,
    coldChain: true,
    codAmountNt: 4800,
  },
]);

const LOCKER_BANKS = ['A', 'B', 'C', 'D'] as const;

function makeLockerSlotId(rng: Xorshift32Rng, usedSlots: Set<string>): string {
  for (let attempt = 0; attempt < 64; attempt += 1) {
    const bank = LOCKER_BANKS[nextRngInt(rng, 0, 3)];
    const num = nextRngInt(rng, 1, 12);
    const slot = `${bank}${num < 10 ? `0${num}` : `${num}`}`;
    if (!usedSlots.has(slot)) {
      usedSlots.add(slot);
      return slot;
    }
  }
  return 'A01';
}

function buildParcelsForStop(
  rng: Xorshift32Rng,
  stopIndex: number,
  stopTemplate: StopCatalogTemplate,
  usedLockerSlots: Set<string>,
): readonly CourierParcelSpec[] {
  if (stopTemplate.archetype === 'DEPOT_LOADOUT') {
    const barcode = `TW-DR-${100000 + nextRngInt(rng, 0, 899999)}`;
    return Object.freeze([
      {
        parcelId: `P-${stopIndex}-01`,
        stopIndex,
        skuTitleZh: '東榮貨運 班次理貨總單與封條確認箱',
        consigneeZh: stopTemplate.locationNameZh,
        brand: '東榮貨運',
        massKg: 12.0,
        fragile: false,
        requiresColdChain: false,
        targetMaxTempC: null,
        codAmountNt: 0,
        barcode,
        lockerSlotId: null,
      },
    ]);
  }

  const count = stopTemplate.archetype === 'SMART_LOCKER_BARCODE' ? nextRngInt(rng, 1, 2) : nextRngInt(rng, 1, 2);
  let pool: readonly ParcelCatalogTemplate[];
  switch (stopTemplate.archetype) {
    case 'TOUTIAN_DOORSTEP':
      pool = TOUTIAN_PARCELS;
      break;
    case 'SMART_LOCKER_BARCODE':
      pool = LOCKER_PARCELS;
      break;
    case 'POSTAL_COUNTER_BULK':
      pool = POSTAL_PARCELS;
      break;
    case 'HARBOR_FROSTLINK_COD':
      pool = FROSTLINK_PARCELS;
      break;
  }

  const parcels: CourierParcelSpec[] = [];
  for (let p = 0; p < count; p += 1) {
    const tpl = pool[nextRngInt(rng, 0, pool.length - 1)];
    const barcode = `TW-M15-${stopIndex}${p + 1}-${10000 + nextRngInt(rng, 0, 89999)}`;
    const lockerSlotId =
      stopTemplate.archetype === 'SMART_LOCKER_BARCODE'
        ? makeLockerSlotId(rng, usedLockerSlots)
        : null;
    const brand: M15ParodyBrand =
      stopTemplate.archetype === 'SMART_LOCKER_BARCODE' ? stopTemplate.brand : tpl.brand;

    parcels.push({
      parcelId: `P-${stopIndex}-0${p + 1}`,
      stopIndex,
      skuTitleZh: tpl.skuTitleZh,
      consigneeZh:
        stopTemplate.archetype === 'SMART_LOCKER_BARCODE'
          ? `${stopTemplate.brand} 智取櫃收件格 ${lockerSlotId}`
          : tpl.consigneeZh,
      brand,
      massKg: tpl.massKg,
      fragile: tpl.fragile,
      requiresColdChain: tpl.coldChain,
      targetMaxTempC: tpl.coldChain ? M15_FRAGILITY_CONSTANTS.FROSTLINK_TARGET_MAX_TEMP_C : null,
      codAmountNt: tpl.codAmountNt,
      barcode,
      lockerSlotId,
    });
  }
  return Object.freeze(parcels);
}

export function generateEastTaiwanShiftManifest(
  optionsOrSeed: GenerateManifestOptions | number,
): CourierShiftManifest {
  const opts: GenerateManifestOptions =
    typeof optionsOrSeed === 'number' ? { seed: optionsOrSeed } : optionsOrSeed;
  const rng = createRngState(opts.seed);

  const requestedStops =
    opts.stopCount !== undefined
      ? clamp(Math.trunc(opts.stopCount), 4, 7)
      : nextRngInt(rng, 4, 7);
  const deliveryCount = requestedStops - 1;

  const depotTemplate = DEPOT_TEMPLATES[nextRngInt(rng, 0, DEPOT_TEMPLATES.length - 1)];

  // Ensure diverse archetype coverage in south-bound corridor order
  const mandatoryIndices: number[] = [];
  if (deliveryCount >= 4 || opts.includeAllArchetypes) {
    // 0: TOUTIAN (Taimali), 1: POSTAL (Taimali), 2: LOCKER (Jinlun), 5: HARBOR_FROSTLINK_COD (Dawu)
    mandatoryIndices.push(0, 1, 2, 5);
  } else {
    // 3 delivery stops (4-stop shift): TOUTIAN, SMART_LOCKER_BARCODE, HARBOR_FROSTLINK_COD
    mandatoryIndices.push(0, 2, 5);
  }

  const remainingIndices: number[] = [];
  for (let idx = 0; idx < DELIVERY_STOP_TEMPLATES.length; idx += 1) {
    if (!mandatoryIndices.includes(idx)) {
      remainingIndices.push(idx);
    }
  }

  while (mandatoryIndices.length < deliveryCount && remainingIndices.length > 0) {
    const pickPos = nextRngInt(rng, 0, remainingIndices.length - 1);
    mandatoryIndices.push(remainingIndices[pickPos]);
    remainingIndices.splice(pickPos, 1);
  }

  // Sort along Tai-9 corridor route progression
  mandatoryIndices.sort(
    (a, b) => DELIVERY_STOP_TEMPLATES[a].routeKm - DELIVERY_STOP_TEMPLATES[b].routeKm,
  );

  const usedLockerSlots = new Set<string>();
  const stops: CourierManifestStop[] = [];
  let totalParcels = 0;
  let totalMassKg = 0.0;
  let expectedTotalCodNt = 0;
  let hasColdChain = false;

  const depotParcels = buildParcelsForStop(rng, 0, depotTemplate, usedLockerSlots);
  for (const parcel of depotParcels) {
    totalParcels += 1;
    totalMassKg += parcel.massKg;
  }

  stops.push({
    stopIndex: 0,
    stopId: 'STOP-00-DEPOT',
    archetype: 'DEPOT_LOADOUT',
    town: depotTemplate.town,
    locationNameZh: depotTemplate.locationNameZh,
    brand: depotTemplate.brand,
    routeKmFromOrigin: 0.0,
    bayWorldX: depotTemplate.bayX,
    bayWorldZ: depotTemplate.bayZ,
    curbsideQilouHazardRequired: false,
    deadlineSec: 300,
    baseTariffNt: depotTemplate.baseTariffNt,
    parcels: depotParcels,
  });

  for (let s = 0; s < mandatoryIndices.length; s += 1) {
    const stopIndex = s + 1;
    const tpl = DELIVERY_STOP_TEMPLATES[mandatoryIndices[s]];
    const parcels = buildParcelsForStop(rng, stopIndex, tpl, usedLockerSlots);
    for (const parcel of parcels) {
      totalParcels += 1;
      totalMassKg += parcel.massKg;
      expectedTotalCodNt += parcel.codAmountNt;
      if (parcel.requiresColdChain) {
        hasColdChain = true;
      }
    }

    const travelBudgetSec = Math.round(360 + tpl.routeKm * 72 + stopIndex * 165);
    stops.push({
      stopIndex,
      stopId: `STOP-0${stopIndex}-${tpl.archetype}`,
      archetype: tpl.archetype,
      town: tpl.town,
      locationNameZh: tpl.locationNameZh,
      brand: tpl.brand,
      routeKmFromOrigin: tpl.routeKm,
      bayWorldX: tpl.bayX,
      bayWorldZ: tpl.bayZ,
      curbsideQilouHazardRequired: tpl.curbsideHazard,
      deadlineSec: travelBudgetSec,
      baseTariffNt: tpl.baseTariffNt,
      parcels,
    });
  }

  const truckVariant: CourierTruckVariant = hasColdChain
    ? 'T2B_REEFER'
    : totalMassKg > 85.0
      ? 'T2A_DRYBOX'
      : 'T1_FLATBED';

  const normalizedSeed = Math.trunc(opts.seed) >>> 0;
  return Object.freeze({
    shiftId: `M15-SHIFT-${normalizedSeed.toString(16).toUpperCase().padStart(8, '0')}`,
    seed: normalizedSeed,
    truckVariant,
    originTown: depotTemplate.town,
    totalStops: stops.length,
    totalParcels,
    totalMassKg: Math.round(totalMassKg * 10) / 10,
    expectedTotalCodNt,
    stops: Object.freeze(stops),
  });
}

export function validateManifestParodyCompliance(
  manifest: CourierShiftManifest,
): ManifestComplianceAudit {
  const allowedBrands = new Set<string>(M15_PARODY_BRANDS);
  const stopCountInBounds =
    manifest.totalStops >= 4 &&
    manifest.totalStops <= 7 &&
    manifest.stops.length === manifest.totalStops;
  const massWithinLimit =
    manifest.totalMassKg > 0.0 &&
    manifest.totalMassKg <= M15_HAPTICS_CONSTANTS.MAX_PAYLOAD_MASS_KG;

  let parodyBrandsOnly = true;
  let lockerSlotsValid = true;
  let coldChainCodValid = true;
  const archetypes = new Set<CourierStopArchetype>();

  for (const stop of manifest.stops) {
    archetypes.add(stop.archetype);
    if (!allowedBrands.has(stop.brand)) {
      parodyBrandsOnly = false;
    }
    for (const parcel of stop.parcels) {
      if (!allowedBrands.has(parcel.brand)) {
        parodyBrandsOnly = false;
      }
      if (stop.archetype === 'SMART_LOCKER_BARCODE') {
        if (parcel.lockerSlotId === null || !isValidLockerSlotId(parcel.lockerSlotId)) {
          lockerSlotsValid = false;
        }
      }
      if (stop.archetype === 'HARBOR_FROSTLINK_COD') {
        if (
          !parcel.requiresColdChain ||
          parcel.targetMaxTempC === null ||
          parcel.targetMaxTempC > M15_FRAGILITY_CONSTANTS.FROSTLINK_TARGET_MAX_TEMP_C ||
          !Number.isInteger(parcel.codAmountNt) ||
          parcel.codAmountNt <= 0
        ) {
          coldChainCodValid = false;
        }
      }
    }
  }

  const valid =
    HEAVY_COE_RIG_COUNT === 0 &&
    stopCountInBounds &&
    massWithinLimit &&
    parodyBrandsOnly &&
    lockerSlotsValid &&
    coldChainCodValid;

  return {
    valid,
    heavyCoeRigCount: HEAVY_COE_RIG_COUNT,
    stopCountInBounds,
    massWithinLimit,
    parodyBrandsOnly,
    lockerSlotsValid,
    coldChainCodValid,
    uniqueArchetypeCount: archetypes.size,
  };
}
