/**
 * Phase-4 Truck Garage Catalog & Purchase/Equip State Logic.
 *
 * Pure TypeScript (zero DOM/Babylon dependencies):
 *  - 4 Engines (380 / 460 / 540 / 620 hp) wired LIVE into drivetrainModel peak torque & power!
 *  - 2 Gearboxes (12-Speed Standard / 16-Speed Heavy Splitter) wired LIVE into gear ratios!
 *  - 5 Two-Tone Clearcoat Cab Paint Liveries applied LIVE onto coe-tractor.glb!
 *  - 3 Toggleable 3D Cab Accessories (Roof Lightbar, Front Bullbar, Chrome Aero Sun Visor)!
 */

import type { PowertrainSpec } from "../physics/drivetrainModel";
import { GEAR_RATIOS, GEAR_RATIOS_16, GEAR_RATIOS_HEAVY_12 } from "../physics/drivetrainModel";

export type EngineId = "eng_380" | "eng_460" | "eng_540" | "eng_620";
export type GearboxId = "gb_12" | "gb_12_heavy" | "gb_16";
export type ChassisId = "4x2" | "6x2" | "6x4";
export type PaintId = "ivory_emerald" | "pacific_navy" | "formosa_crimson" | "obsidian_gold" | "pearl_white";
export type AccessoryId = "roof_lightbar" | "front_bullbar" | "sun_visor" | "roof_deflector" | "led_aux_bar" | "twin_exhaust";
export type OrnamentId = "mazu" | "jade" | "tassel" | "fragrance";

export interface EngineUpgradeSpec {
  readonly id: EngineId;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly hp: number;
  readonly torqueNm: number;
  readonly priceNT: number;
  readonly fuelMult: number;
  readonly torqueScale: number;
  readonly powerKw: number;
  readonly descZh: string;
}

export interface GearboxUpgradeSpec {
  readonly id: GearboxId;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly gearCount: 12 | 16;
  readonly finalDriveRatio: number;
  readonly priceNT: number;
  readonly descZh: string;
  /** Phase 10: economy vs heavy-haul shift mapping role. */
  readonly role: "economy" | "heavy" | "heavy16";
}

export interface ChassisConfigSpec {
  readonly id: ChassisId;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly axleZh: string;
  readonly axleEn: string;
  readonly tractorMassKg: number;
  readonly tractionScale: number;
  readonly brakeScale: number;
  readonly fuelMult: number;
  readonly descZh: string;
}

export interface OrnamentSpec {
  readonly id: OrnamentId;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly descZh: string;
}

export interface CabPaintSpec {
  readonly id: PaintId;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly priceNT: number;
  /** Primary cab shell sRGB hex */
  readonly primaryHex: string;
  /** Lower bumper / door stripe sRGB hex */
  readonly accentHex: string;
  /** Pin-stripe trim sRGB hex */
  readonly stripeHex: string;
}

export interface CabAccessorySpec {
  readonly id: AccessoryId;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly priceNT: number;
  readonly descZh: string;
}

export interface GarageState {
  ownedEngines: EngineId[];
  equippedEngine: EngineId;
  ownedGearboxes: GearboxId[];
  equippedGearbox: GearboxId;
  ownedPaint: PaintId[];
  equippedPaint: PaintId;
  ownedAccessories: AccessoryId[];
  equippedAccessories: AccessoryId[];
  /** Phase 10: live 3D chassis / rear-axle configuration. */
  equippedChassis: ChassisId;
  /** Phase 10: hanging interior cabin charm style. */
  equippedOrnament: OrnamentId;
  /** Phase 10: custom company name painted on cab door & roof header decal. */
  companyName: string;
}

export const ENGINE_UPGRADES: readonly EngineUpgradeSpec[] = Object.freeze([
  {
    id: "eng_380",
    nameZh: "380 hp 經濟直六",
    nameEn: "380 hp / 1,900 Nm Eco Inline-6",
    hp: 380,
    torqueNm: 1900,
    priceNT: 0,
    fuelMult: 0.90,
    torqueScale: 1900 / 2250,
    powerKw: 283,
    descZh: "省油 10%，適合平路冷鏈與輕載聯運",
  },
  {
    id: "eng_460",
    nameZh: "460 hp 標準 13L 渦輪",
    nameEn: "460 hp / 2,250 Nm Standard 13L Turbo",
    hp: 460,
    torqueNm: 2250,
    priceNT: 0,
    fuelMult: 1.0,
    torqueScale: 1.0,
    powerKw: 343,
    descZh: "花東標準公路主力動力，均衡耐用",
  },
  {
    id: "eng_540",
    nameZh: "540 hp 山道高扭力",
    nameEn: "540 hp / 2,650 Nm Mountain High-Torque",
    hp: 540,
    torqueNm: 2650,
    priceNT: 55000,
    fuelMult: 1.06,
    torqueScale: 2650 / 2250,
    powerKw: 403,
    descZh: "光豐公路與玉長公路重載爬坡顯著提速 (+18% 扭力)",
  },
  {
    id: "eng_620",
    nameZh: "620 hp 重載 V8 旗艦",
    nameEn: "620 hp / 3,050 Nm Heavy-Haul V8",
    hp: 620,
    torqueNm: 3050,
    priceNT: 110000,
    fuelMult: 1.14,
    torqueScale: 3050 / 2250,
    powerKw: 462,
    descZh: "35 t 水泥鋼構重載專用，頂尖爬坡扭力 (+36% 扭力)",
  },
]);

export const GEARBOX_UPGRADES: readonly GearboxUpgradeSpec[] = Object.freeze([
  {
    id: "gb_12",
    nameZh: "12 速經濟型變速箱",
    nameEn: "12-Speed Economy",
    gearCount: 12,
    finalDriveRatio: 3.42,
    priceNT: 0,
    descZh: "14.94 爬坡檔至 0.78 超比檔，平路巡航最省油",
    role: "economy",
  },
  {
    id: "gb_12_heavy",
    nameZh: "12 速重載型變速箱",
    nameEn: "12-Speed Heavy-Haul",
    gearCount: 12,
    finalDriveRatio: 4.10,
    priceNT: 48000,
    descZh: "16.41 重載起步檔 + 密齒山道檔位、4.10 終傳比，35 t 爬坡更從容",
    role: "heavy",
  },
  {
    id: "gb_16",
    nameZh: "16 速重載密齒副箱",
    nameEn: "16-Speed Heavy Splitter",
    gearCount: 16,
    finalDriveRatio: 3.64,
    priceNT: 38000,
    descZh: "16.41 超低爬坡齒比 + 密齒山道檔位，重載不掉轉",
    role: "heavy16",
  },
]);

export const CHASSIS_CONFIGS: readonly ChassisConfigSpec[] = Object.freeze([
  {
    id: "4x2",
    nameZh: "4×2 單驅動軸",
    nameEn: "4×2 Single Drive Axle",
    axleZh: "前單軸 + 後單驅動軸",
    axleEn: "1 steer + 1 drive axle",
    tractorMassKg: 7600,
    tractionScale: 0.82,
    brakeScale: 0.86,
    fuelMult: 0.92,
    descZh: "輕量省油，適合 16 t 以下輕載與平路冷鏈",
  },
  {
    id: "6x2",
    nameZh: "6×2 後隨動軸 + 驅動軸",
    nameEn: "6×2 Tag Axle + Drive Axle",
    axleZh: "前單軸 + 後隨動軸 + 單驅動軸",
    axleEn: "1 steer + 1 tag + 1 drive axle",
    tractorMassKg: 8250,
    tractionScale: 0.90,
    brakeScale: 0.94,
    fuelMult: 0.96,
    descZh: "載重與油耗均衡，單驅動軸搭配後隨動軸",
  },
  {
    id: "6x4",
    nameZh: "6×4 雙驅動串聯軸",
    nameEn: "6×4 Dual Drive Tandems",
    axleZh: "前單軸 + 後雙驅動串聯軸",
    axleEn: "1 steer + 2 drive tandems",
    tractorMassKg: 8500,
    tractionScale: 1.0,
    brakeScale: 1.0,
    fuelMult: 1.0,
    descZh: "花東山道重載標配，雙驅動軸抓地與煞車最強",
  },
]);

export const CAB_ORNAMENTS: readonly OrnamentSpec[] = Object.freeze([
  { id: "mazu", nameZh: "北港媽祖平安符", nameEn: "Mazu Temple Charm", descZh: "花蓮港天后宮過爐平安符，行車平安" },
  { id: "jade", nameZh: "翠玉平安扣", nameEn: "Jade Peace Pendant", descZh: "溫潤翠玉平安扣，沉穩內斂" },
  { id: "tassel", nameZh: "大紅流蘇結", nameEn: "Red Tassel Knot", descZh: "傳統大紅中國結流蘇，喜氣招財" },
  { id: "fragrance", nameZh: "玉蘭花清香片", nameEn: "Magnolia Air Charm", descZh: "玉蘭花香氛吊片，提神醒腦" },
]);

export const CAB_PAINTS: readonly CabPaintSpec[] = Object.freeze([
  {
    id: "ivory_emerald",
    nameZh: "榮聯象牙綠",
    nameEn: "Ivory Emerald",
    priceNT: 0,
    primaryHex: "#edece3",
    accentHex: "#0a5e36",
    stripeHex: "#e6b32e",
  },
  {
    id: "pacific_navy",
    nameZh: "太平洋深藍",
    nameEn: "Pacific Navy",
    priceNT: 12000,
    primaryHex: "#184b7d",
    accentHex: "#0d2b4a",
    stripeHex: "#5ac2f0",
  },
  {
    id: "formosa_crimson",
    nameZh: "花東朱紅",
    nameEn: "Formosa Crimson",
    priceNT: 12000,
    primaryHex: "#a82424",
    accentHex: "#5e1111",
    stripeHex: "#f2c64b",
  },
  {
    id: "obsidian_gold",
    nameZh: "曜石黑金",
    nameEn: "Obsidian Gold",
    priceNT: 18000,
    primaryHex: "#22262e",
    accentHex: "#12151a",
    stripeHex: "#e6b437",
  },
  {
    id: "pearl_white",
    nameZh: "玉山純白",
    nameEn: "Pearl White",
    priceNT: 10000,
    primaryHex: "#f2f5f7",
    accentHex: "#2d6a8e",
    stripeHex: "#d93d32",
  },
]);

export const CAB_ACCESSORIES: readonly CabAccessorySpec[] = Object.freeze([
  {
    id: "roof_lightbar",
    nameZh: "鍍鉻車頂探照燈架",
    nameEn: "Chrome Roof Lightbar (4 LEDs)",
    priceNT: 15000,
    descZh: "不鏽鋼弧形車頂燈架 + 4 顆高亮度 LED 探照燈",
  },
  {
    id: "front_bullbar",
    nameZh: "重型不鏽鋼防撞護欄",
    nameEn: "Heavy Stainless Front Bullbar",
    priceNT: 18000,
    descZh: "車頭三橫桿防撞牛欄，山路夜間氣勢滿點",
  },
  {
    id: "sun_visor",
    nameZh: "空力鍍鉻遮陽飾板",
    nameEn: "Chrome Aero Sun Visor Trim",
    priceNT: 8000,
    descZh: "前擋上緣鍍鉻空力遮陽飾條與邊燈",
  },
  {
    id: "roof_deflector",
    nameZh: "車頂空力導流板",
    nameEn: "Roof Wind Deflector",
    priceNT: 12000,
    descZh: "降低貨櫃前緣風阻的高頂空力導流板",
  },
  {
    id: "led_aux_bar",
    nameZh: "LED 輔助燈條",
    nameEn: "LED Auxiliary Light Bar",
    priceNT: 16000,
    descZh: "保險桿上方 6 顆白光 LED 輔助燈條，雨霧夜間更清晰",
  },
  {
    id: "twin_exhaust",
    nameZh: "雙直立鍍鉻排氣管",
    nameEn: "Vertical Twin Exhaust Trim",
    priceNT: 14000,
    descZh: "駕駛室後方雙直立鍍鉻排氣尾管",
  },
]);

export function defaultGarageState(): GarageState {
  return {
    ownedEngines: ["eng_380", "eng_460"],
    equippedEngine: "eng_460",
    ownedGearboxes: ["gb_12"],
    equippedGearbox: "gb_12",
    ownedPaint: ["ivory_emerald"],
    equippedPaint: "ivory_emerald",
    ownedAccessories: [],
    equippedAccessories: [],
    equippedChassis: "6x4",
    equippedOrnament: "mazu",
    companyName: "榮聯貨運 RONG-LIAN",
  };
}

export function getEngineSpec(id: EngineId): EngineUpgradeSpec {
  return ENGINE_UPGRADES.find((e) => e.id === id) ?? ENGINE_UPGRADES[1];
}

export function getGearboxSpec(id: GearboxId): GearboxUpgradeSpec {
  return GEARBOX_UPGRADES.find((g) => g.id === id) ?? GEARBOX_UPGRADES[0];
}

export function getPaintSpec(id: PaintId): CabPaintSpec {
  return CAB_PAINTS.find((p) => p.id === id) ?? CAB_PAINTS[0];
}

export function getAccessorySpec(id: AccessoryId): CabAccessorySpec | undefined {
  return CAB_ACCESSORIES.find((a) => a.id === id);
}

export function getChassisSpec(id: ChassisId): ChassisConfigSpec {
  return CHASSIS_CONFIGS.find((c) => c.id === id) ?? CHASSIS_CONFIGS[2];
}

export function getOrnamentSpec(id: OrnamentId): OrnamentSpec {
  return CAB_ORNAMENTS.find((o) => o.id === id) ?? CAB_ORNAMENTS[0];
}

export function isChassisId(v: unknown): v is ChassisId {
  return v === "4x2" || v === "6x2" || v === "6x4";
}

export function isOrnamentId(v: unknown): v is OrnamentId {
  return v === "mazu" || v === "jade" || v === "tassel" || v === "fragrance";
}

/** Build the live PowertrainSpec consumed directly by VehiclePhysics / drivetrainModel! */
export function buildPowertrainSpec(
  engineId: EngineId,
  gearboxId: GearboxId,
  chassisId: ChassisId = "6x4",
): PowertrainSpec {
  const eng = getEngineSpec(engineId);
  const gb = getGearboxSpec(gearboxId);
  const chassis = getChassisSpec(chassisId);
  const ratios = gb.role === "heavy16"
    ? GEAR_RATIOS_16
    : gb.role === "heavy"
      ? GEAR_RATIOS_HEAVY_12
      : GEAR_RATIOS;
  return {
    engineId: eng.id,
    gearboxId: gb.id,
    peakHp: eng.hp,
    peakTorqueNm: eng.torqueNm,
    peakPowerKw: eng.powerKw,
    torqueScale: eng.torqueScale,
    gearCount: gb.gearCount,
    gearRatios: ratios,
    finalDriveRatio: gb.finalDriveRatio,
    chassisId: chassis.id,
    tractorMassKg: chassis.tractorMassKg,
    tractionScale: chassis.tractionScale,
    brakeScale: chassis.brakeScale,
    gearboxRole: gb.role,
  };
}

export interface PurchaseResult {
  ok: boolean;
  reason?: "insufficient_funds" | "invalid_item";
  costNT: number;
  moneyAfter: number;
  equippedNow: boolean;
}

export function buyOrEquipEngine(garage: GarageState, money: number, id: EngineId): PurchaseResult {
  const spec = ENGINE_UPGRADES.find((e) => e.id === id);
  if (!spec) return { ok: false, reason: "invalid_item", costNT: 0, moneyAfter: money, equippedNow: false };
  if (garage.ownedEngines.includes(id)) {
    garage.equippedEngine = id;
    return { ok: true, costNT: 0, moneyAfter: money, equippedNow: true };
  }
  if (money < spec.priceNT) {
    return { ok: false, reason: "insufficient_funds", costNT: spec.priceNT, moneyAfter: money, equippedNow: false };
  }
  garage.ownedEngines.push(id);
  garage.equippedEngine = id;
  return { ok: true, costNT: spec.priceNT, moneyAfter: money - spec.priceNT, equippedNow: true };
}

export function buyOrEquipGearbox(garage: GarageState, money: number, id: GearboxId): PurchaseResult {
  const spec = GEARBOX_UPGRADES.find((g) => g.id === id);
  if (!spec) return { ok: false, reason: "invalid_item", costNT: 0, moneyAfter: money, equippedNow: false };
  if (garage.ownedGearboxes.includes(id)) {
    garage.equippedGearbox = id;
    return { ok: true, costNT: 0, moneyAfter: money, equippedNow: true };
  }
  if (money < spec.priceNT) {
    return { ok: false, reason: "insufficient_funds", costNT: spec.priceNT, moneyAfter: money, equippedNow: false };
  }
  garage.ownedGearboxes.push(id);
  garage.equippedGearbox = id;
  return { ok: true, costNT: spec.priceNT, moneyAfter: money - spec.priceNT, equippedNow: true };
}

export function buyOrEquipPaint(garage: GarageState, money: number, id: PaintId): PurchaseResult {
  const spec = CAB_PAINTS.find((p) => p.id === id);
  if (!spec) return { ok: false, reason: "invalid_item", costNT: 0, moneyAfter: money, equippedNow: false };
  if (garage.ownedPaint.includes(id)) {
    garage.equippedPaint = id;
    return { ok: true, costNT: 0, moneyAfter: money, equippedNow: true };
  }
  if (money < spec.priceNT) {
    return { ok: false, reason: "insufficient_funds", costNT: spec.priceNT, moneyAfter: money, equippedNow: false };
  }
  garage.ownedPaint.push(id);
  garage.equippedPaint = id;
  return { ok: true, costNT: spec.priceNT, moneyAfter: money - spec.priceNT, equippedNow: true };
}

export function buyOrToggleAccessory(garage: GarageState, money: number, id: AccessoryId): PurchaseResult {
  const spec = CAB_ACCESSORIES.find((a) => a.id === id);
  if (!spec) return { ok: false, reason: "invalid_item", costNT: 0, moneyAfter: money, equippedNow: false };
  if (garage.ownedAccessories.includes(id)) {
    const idx = garage.equippedAccessories.indexOf(id);
    if (idx >= 0) {
      garage.equippedAccessories.splice(idx, 1);
      return { ok: true, costNT: 0, moneyAfter: money, equippedNow: false };
    }
    garage.equippedAccessories.push(id);
    return { ok: true, costNT: 0, moneyAfter: money, equippedNow: true };
  }
  if (money < spec.priceNT) {
    return { ok: false, reason: "insufficient_funds", costNT: spec.priceNT, moneyAfter: money, equippedNow: false };
  }
  garage.ownedAccessories.push(id);
  garage.equippedAccessories.push(id);
  return { ok: true, costNT: spec.priceNT, moneyAfter: money - spec.priceNT, equippedNow: true };
}
