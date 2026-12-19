/**
 * Phase 10: Buyable / Expandable Regional Garages & Daily AI Fleet Dispatch.
 *
 * Pure TypeScript (zero DOM/Babylon dependencies) so unit tests exercise the
 * exact same garage slot economy, driver assignment rules and itemized daily
 * financial ledger that the Company HQ UI renders.
 *
 * Regional garages (1 → 3 bay slots):
 *   hualien  — 花蓮港車庫  Hualien Port Garage
 *   yuli     — 玉里車庫    Yuli Garage
 *   taitung  — 富岡臺東車庫 Fugang Taitung Garage
 */

import { getTruckModel, type HiredDriver, type TruckModelId } from "./phase6";
import type { Phase6ProfileData } from "../profile";
import {
  computeDriverSpecialtyModifiers,
  getDriverSpecialties,
  getDriverSpecialtyDef,
  pickPrimarySpecialty,
  type DriverSpecialtyId,
  type DriverSpecialtyRanks,
} from "./driverSpecialties";

export const GARAGE_DEPOT_IDS = Object.freeze(["hualien", "yuli", "taitung"] as const);
export type GarageDepotId = (typeof GARAGE_DEPOT_IDS)[number];

export interface RegionalGarageDef {
  readonly id: GarageDepotId;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly cityZh: string;
  readonly cityEn: string;
  readonly corridorZh: string;
  readonly purchaseCostNT: number;
  readonly monthlyUpkeepNT: number;
}

export const REGIONAL_GARAGES: readonly RegionalGarageDef[] = Object.freeze([
  {
    id: "hualien",
    nameZh: "花蓮港車庫",
    nameEn: "Hualien Port Garage",
    cityZh: "花蓮港",
    cityEn: "Hualien Port",
    corridorZh: "台11線 海岸公路",
    purchaseCostNT: 300_000,
    monthlyUpkeepNT: 3_000,
  },
  {
    id: "yuli",
    nameZh: "玉里車庫",
    nameEn: "Yuli Garage",
    cityZh: "玉里",
    cityEn: "Yuli",
    corridorZh: "台9線 花東縱谷",
    purchaseCostNT: 300_000,
    monthlyUpkeepNT: 3_000,
  },
  {
    id: "taitung",
    nameZh: "富岡臺東車庫",
    nameEn: "Fugang Taitung Garage",
    cityZh: "臺東富岡",
    cityEn: "Fugang Taitung",
    corridorZh: "台11線 南段",
    purchaseCostNT: 300_000,
    monthlyUpkeepNT: 3_000,
  },
]);

export const GARAGE_CAPACITY_SLOTS = 3;
export const MAX_GARAGE_SLOTS = GARAGE_CAPACITY_SLOTS;
export const GARAGE_UPGRADE_COSTS_NT: Readonly<Record<number, number>> = Object.freeze({
  2: 160_000,
  3: 280_000,
});

export function isRegionalGarageId(id: unknown): id is GarageDepotId {
  return typeof id === "string" && (GARAGE_DEPOT_IDS as readonly string[]).includes(id);
}

export function getRegionalGarageDef(id: string): RegionalGarageDef | undefined {
  return REGIONAL_GARAGES.find((g) => g.id === id);
}

export function garageDisplayName(id: string): string {
  return getRegionalGarageDef(id)?.nameZh ?? `${id} 車庫`;
}

export function garageSlotCount(ownedGarages: readonly string[], garageSlots: Readonly<Record<string, number>> | undefined, depotId: string): number {
  if (!ownedGarages.includes(depotId)) return 0;
  const raw = garageSlots?.[depotId];
  const slots = typeof raw === "number" && Number.isFinite(raw) ? Math.floor(raw) : 1;
  return Math.max(1, Math.min(MAX_GARAGE_SLOTS, slots));
}

/** Phase 12 WP12.4: fleet-level bay capacity constant (3 bays per owned garage; 3 garages = 9 slots). */
export function totalOwnedGarageSlots(ownedGarages: readonly string[], _garageSlots?: Readonly<Record<string, number>> | undefined): number {
  return ownedGarages.length * GARAGE_CAPACITY_SLOTS;
}

export function nextGarageUpgradeCostNT(currentSlots: number): number | null {
  const next = Math.max(1, Math.floor(currentSlots)) + 1;
  if (next > MAX_GARAGE_SLOTS) return null;
  return GARAGE_UPGRADE_COSTS_NT[next] ?? null;
}

export interface GaragePurchaseResult {
  ok: boolean;
  reason?: "already_owned" | "insufficient_funds" | "invalid_location";
  costNT: number;
  moneyAfterNT: number;
  slots: number;
}

export function purchaseRegionalGarage(
  ownedGarages: string[],
  garageSlots: Record<string, number>,
  moneyNT: number,
  depotId: string,
): GaragePurchaseResult {
  if (!isRegionalGarageId(depotId)) {
    return { ok: false, reason: "invalid_location", costNT: 0, moneyAfterNT: moneyNT, slots: 0 };
  }
  if (ownedGarages.includes(depotId)) {
    return { ok: false, reason: "already_owned", costNT: 0, moneyAfterNT: moneyNT, slots: garageSlotCount(ownedGarages, garageSlots, depotId) };
  }
  const def = getRegionalGarageDef(depotId)!;
  if (moneyNT < def.purchaseCostNT) {
    return { ok: false, reason: "insufficient_funds", costNT: def.purchaseCostNT, moneyAfterNT: moneyNT, slots: 0 };
  }
  ownedGarages.push(depotId);
  garageSlots[depotId] = 1;
  return { ok: true, costNT: def.purchaseCostNT, moneyAfterNT: Math.round(moneyNT - def.purchaseCostNT), slots: 1 };
}

export interface GarageUpgradeResult {
  ok: boolean;
  reason?: "not_owned" | "max_slots" | "insufficient_funds" | "invalid_location";
  costNT: number;
  moneyAfterNT: number;
  slotsBefore: number;
  slotsAfter: number;
}

export function upgradeRegionalGarage(
  ownedGarages: readonly string[],
  garageSlots: Record<string, number>,
  moneyNT: number,
  depotId: string,
): GarageUpgradeResult {
  if (!isRegionalGarageId(depotId)) {
    return { ok: false, reason: "invalid_location", costNT: 0, moneyAfterNT: moneyNT, slotsBefore: 0, slotsAfter: 0 };
  }
  if (!ownedGarages.includes(depotId)) {
    return { ok: false, reason: "not_owned", costNT: 0, moneyAfterNT: moneyNT, slotsBefore: 0, slotsAfter: 0 };
  }
  const before = garageSlotCount(ownedGarages, garageSlots, depotId);
  if (before >= MAX_GARAGE_SLOTS) {
    return { ok: false, reason: "max_slots", costNT: 0, moneyAfterNT: moneyNT, slotsBefore: before, slotsAfter: before };
  }
  const cost = nextGarageUpgradeCostNT(before)!;
  if (moneyNT < cost) {
    return { ok: false, reason: "insufficient_funds", costNT: cost, moneyAfterNT: moneyNT, slotsBefore: before, slotsAfter: before };
  }
  const after = before + 1;
  garageSlots[depotId] = after;
  return { ok: true, costNT: cost, moneyAfterNT: Math.round(moneyNT - cost), slotsBefore: before, slotsAfter: after };
}

// ---------------------------------------------------------------------------
// Driver assignment to owned garage slots & fleet tractors
// ---------------------------------------------------------------------------

export interface GarageSlotAssignment {
  readonly garageId: GarageDepotId;
  readonly slotIndex: number; // 0-based
}

export function driverAssignedSlot(driver: HiredDriver): GarageSlotAssignment | null {
  if (!isRegionalGarageId(driver.garageId)) return null;
  const idx = typeof driver.slotIndex === "number" && Number.isFinite(driver.slotIndex) ? Math.floor(driver.slotIndex) : -1;
  if (idx < 0 || idx >= MAX_GARAGE_SLOTS) return null;
  return { garageId: driver.garageId, slotIndex: idx };
}

export function isDriverAssigned(driver: HiredDriver): boolean {
  return Boolean(driverAssignedSlot(driver) && driver.truckModel);
}

/** Find the first free owned garage bay slot (respecting 1→3 slots per garage). */
export function findFreeGarageSlot(
  ownedGarages: readonly string[],
  garageSlots: Readonly<Record<string, number>> | undefined,
  drivers: readonly HiredDriver[],
  excludeDriverId?: string,
): GarageSlotAssignment | null {
  const occupied = new Set<string>();
  for (const d of drivers) {
    if (!d.active || d.id === excludeDriverId) continue;
    const a = driverAssignedSlot(d);
    if (a) occupied.add(`${a.garageId}:${a.slotIndex}`);
  }
  for (const id of GARAGE_DEPOT_IDS) {
    if (!ownedGarages.includes(id)) continue;
    const slots = garageSlotCount(ownedGarages, garageSlots, id);
    for (let i = 0; i < slots; i++) {
      if (!occupied.has(`${id}:${i}`)) return { garageId: id, slotIndex: i };
    }
  }
  return null;
}

/** Find an owned fleet tractor not yet assigned to another active driver. */
export function findFreeFleetTruck(
  ownedTrucks: readonly TruckModelId[],
  drivers: readonly HiredDriver[],
  excludeDriverId?: string,
): TruckModelId | null {
  const used = new Set<string>();
  for (const d of drivers) {
    if (!d.active || d.id === excludeDriverId) continue;
    if (d.truckModel) used.add(d.truckModel);
  }
  for (const t of ownedTrucks) {
    if (!used.has(t)) return t;
  }
  // Phase 12 WP12.4: one active dispatched driver per owned tractor; extra drivers stay Standby.
  return null;
}

/** Auto-assign a driver after hiring to the first free garage bay + fleet tractor. */
export function autoAssignDriver(
  ownedGarages: readonly string[],
  garageSlots: Readonly<Record<string, number>> | undefined,
  trucksOwned: readonly TruckModelId[],
  drivers: HiredDriver[],
  driverId: string,
): HiredDriver | null {
  const driver = drivers.find((d) => d.id === driverId);
  if (!driver) return null;
  if (!driverAssignedSlot(driver)) {
    const slot = findFreeGarageSlot(ownedGarages, garageSlots, drivers, driverId);
    if (slot) {
      driver.garageId = slot.garageId;
      driver.slotIndex = slot.slotIndex;
    }
  }
  if (!driver.truckModel) {
    const truck = findFreeFleetTruck(trucksOwned, drivers, driverId);
    if (truck) driver.truckModel = truck;
  }
  return driver;
}

export interface DriverAssignmentResult {
  ok: boolean;
  reason?: "driver_not_found" | "garage_not_owned" | "slot_out_of_range" | "slot_occupied" | "truck_not_owned" | "truck_in_use";
  driver?: HiredDriver;
}

export function assignDriverToGarageSlot(
  ownedGarages: readonly string[],
  garageSlots: Readonly<Record<string, number>> | undefined,
  drivers: HiredDriver[],
  driverId: string,
  depotId: string,
  slotIndex: number,
): DriverAssignmentResult {
  const driver = drivers.find((d) => d.id === driverId);
  if (!driver) return { ok: false, reason: "driver_not_found" };
  if (!isRegionalGarageId(depotId) || !ownedGarages.includes(depotId)) {
    return { ok: false, reason: "garage_not_owned" };
  }
  const capacity = garageSlotCount(ownedGarages, garageSlots, depotId);
  const idx = Math.floor(slotIndex);
  if (idx < 0 || idx >= capacity) return { ok: false, reason: "slot_out_of_range" };
  const occupiedBy = drivers.find((d) => d.id !== driverId && d.active && d.garageId === depotId && d.slotIndex === idx);
  if (occupiedBy) return { ok: false, reason: "slot_occupied" };
  driver.garageId = depotId;
  driver.slotIndex = idx;
  return { ok: true, driver };
}

export function assignDriverTruck(
  trucksOwned: readonly TruckModelId[],
  drivers: HiredDriver[],
  driverId: string,
  modelId: TruckModelId,
): DriverAssignmentResult {
  const driver = drivers.find((d) => d.id === driverId);
  if (!driver) return { ok: false, reason: "driver_not_found" };
  if (!trucksOwned.includes(modelId)) return { ok: false, reason: "truck_not_owned" };
  const takenBy = drivers.find((d) => d.id !== driverId && d.active && d.truckModel === modelId);
  if (takenBy) return { ok: false, reason: "truck_in_use" };
  driver.truckModel = modelId;
  return { ok: true, driver };
}

/** All owned-garage occupancy rows for the HQ UI: includes empty slots up to capacity. */
export interface GarageSlotRow {
  readonly garageId: string;
  readonly garageNameZh: string;
  readonly garageNameEn: string;
  readonly owned: boolean;
  readonly slots: number;
  readonly nextUpgradeCostNT: number | null;
  readonly assignments: {
    readonly slotIndex: number;
    readonly driverId: string | null;
    readonly driverNameZh: string;
    readonly driverNameEn: string;
    readonly truckModel: TruckModelId | null;
    readonly truckNameZh: string;
  }[];
}

export function buildGarageSlotRows(
  ownedGarages: readonly string[],
  garageSlots: Readonly<Record<string, number>> | undefined,
  drivers: readonly HiredDriver[],
): GarageSlotRow[] {
  const rows: GarageSlotRow[] = [];
  for (const def of REGIONAL_GARAGES) {
    const owned = ownedGarages.includes(def.id);
    const slots = owned ? garageSlotCount(ownedGarages, garageSlots, def.id) : 0;
    const assignments: GarageSlotRow["assignments"][number][] = [];
    for (let i = 0; i < slots; i++) {
      const driver = drivers.find((d) => d.active && d.garageId === def.id && d.slotIndex === i);
      const truck = driver?.truckModel ? getTruckModel(driver.truckModel) : null;
      assignments.push({
        slotIndex: i,
        driverId: driver?.id ?? null,
        driverNameZh: driver?.nameZh ?? "空車位",
        driverNameEn: driver?.nameEn ?? "Open Bay",
        truckModel: driver?.truckModel ?? null,
        truckNameZh: truck?.nameZh ?? "—",
      });
    }
    rows.push({
      garageId: def.id,
      garageNameZh: def.nameZh,
      garageNameEn: def.nameEn,
      owned,
      slots,
      nextUpgradeCostNT: owned ? nextGarageUpgradeCostNT(slots) : null,
      assignments,
    });
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Daily AI Shift Dispatch & Itemized Per-Day Financial Ledger
// ---------------------------------------------------------------------------

export interface FleetRouteDef {
  readonly id: string;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly corridorZh: string;
  readonly distanceKm: number;
  readonly cargoZh: string;
  readonly cargoEn: string;
  readonly baseRateNTperKm: number;
}

export const FLEET_DISPATCH_ROUTES: readonly FleetRouteDef[] = Object.freeze([
  { id: "rt_hualien_fengbin", labelZh: "花蓮港 → 豐濱", labelEn: "Hualien Port → Fengbin", corridorZh: "台11線 海岸公路", distanceKm: 58, cargoZh: "東岸冷鏈漁獲", cargoEn: "Pacific chilled seafood", baseRateNTperKm: 86 },
  { id: "rt_fengbin_chenggong", labelZh: "豐濱 → 成功漁港", labelEn: "Fengbin → Chenggong", corridorZh: "台11線 海岸公路", distanceKm: 52, cargoZh: "漁港冰鮮貨箱", cargoEn: "Harbour iced freight", baseRateNTperKm: 82 },
  { id: "rt_yuli_chishang", labelZh: "玉里 → 池上", labelEn: "Yuli → Chishang", corridorZh: "台9線 花東縱谷", distanceKm: 44, cargoZh: "池上稻米", cargoEn: "Chishang rice", baseRateNTperKm: 80 },
  { id: "rt_guangfu_fengbin", labelZh: "光復 → 豐濱", labelEn: "Guangfu → Fengbin", corridorZh: "台11甲 光豐公路", distanceKm: 36, cargoZh: "糖廠原料", cargoEn: "Sugar mill supplies", baseRateNTperKm: 96 },
  { id: "rt_yuli_changbin", labelZh: "玉里 → 長濱", labelEn: "Yuli → Changbin", corridorZh: "台30線 玉長公路", distanceKm: 38, cargoZh: "縱谷農產", cargoEn: "Rift Valley produce", baseRateNTperKm: 98 },
  { id: "rt_taitung_chenggong", labelZh: "富岡 → 成功漁港", labelEn: "Fugang → Chenggong", corridorZh: "台11線 南段", distanceKm: 54, cargoZh: "海運併櫃", cargoEn: "Consolidated sea freight", baseRateNTperKm: 84 },
  { id: "rt_hualien_yuli", labelZh: "花蓮 → 玉里", labelEn: "Hualien → Yuli", corridorZh: "台9線 花東縱谷", distanceKm: 88, cargoZh: "建材鋼構", cargoEn: "Structural steel", baseRateNTperKm: 90 },
  { id: "rt_chishang_taitung", labelZh: "池上 → 臺東", labelEn: "Chishang → Taitung", corridorZh: "台9線 花東縱谷", distanceKm: 62, cargoZh: "縱谷冷藏蔬果", cargoEn: "Chilled produce", baseRateNTperKm: 85 },
]);

export interface FleetDriverDayLedger {
  readonly driverId: string;
  readonly driverNameZh: string;
  readonly driverNameEn: string;
  readonly skill: number;
  readonly specialties: DriverSpecialtyRanks;
  readonly primarySpecialtyId: DriverSpecialtyId;
  readonly primarySpecialtyZh: string;
  readonly specialtyGrossMult: number;
  readonly specialtyFuelMult: number;
  readonly specialtyMaintMult: number;
  readonly specialtyNetDeltaNT: number;
  readonly active: boolean;
  readonly assigned: boolean;
  readonly garageId: string | null;
  readonly garageNameZh: string;
  readonly slotIndex: number;
  readonly truckModel: TruckModelId | null;
  readonly truckNameZh: string;
  readonly routeId: string;
  readonly routeLabelZh: string;
  readonly corridorZh: string;
  readonly distanceKm: number;
  readonly grossIncomeNT: number;
  readonly fuelCostNT: number;
  readonly driverWageNT: number;
  readonly maintenanceNT: number;
  readonly netProfitNT: number;
}

export interface FleetDayLedgerTotals {
  readonly grossIncomeNT: number;
  readonly fuelCostNT: number;
  readonly driverWageNT: number;
  readonly maintenanceNT: number;
  readonly netProfitNT: number;
  readonly activeDrivers: number;
  readonly assignedDrivers: number;
  /** Phase 14 WP14.3: aggregate daily net margin uplift from driver specialties. */
  readonly specialtyBoostNT: number;
  /** Phase 12 WP12.4: active dispatched drivers (always <= ownedFleetTrucks). */
  readonly activeDispatchedDrivers: number;
  /** Phase 12 WP12.4: active drivers awaiting a free tractor / bay (NT$0 shift). */
  readonly standbyDrivers: number;
  readonly ownedFleetTrucks: number;
  readonly totalDistanceKm: number;
}

export interface FleetDayLedger {
  readonly dayIndex: number;
  readonly drivers: readonly FleetDriverDayLedger[];
  readonly totals: FleetDayLedgerTotals;
}

function hash01(str: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

const round10 = (v: number) => Math.round(v / 10) * 10;
const round50 = (v: number) => Math.round(v / 50) * 50;

export const FLEET_DIESEL_PRICE_NT = 30.4;
export const FLEET_GARAGE_BIAS_ROUTE: Readonly<Record<string, readonly string[]>> = Object.freeze({
  hualien: ["rt_hualien_fengbin", "rt_hualien_yuli", "rt_guangfu_fengbin"],
  yuli: ["rt_yuli_chishang", "rt_hualien_yuli", "rt_yuli_changbin"],
  taitung: ["rt_taitung_chenggong", "rt_chishang_taitung", "rt_fengbin_chenggong"],
});

/**
 * Phase 12 WP12.4: resolve legal fleet dispatches so active dispatches never
 * exceed owned fleet tractors. Each tractor can be assigned to at most one
 * active dispatched driver; excess or unassigned drivers stay Standby (NT$0).
 */
export function resolveFleetDispatchAssignments(
  phase6: Pick<Phase6ProfileData, "ownedGarages" | "garageSlots" | "trucksOwned" | "hiredDrivers">,
): Map<string, TruckModelId> {
  const out = new Map<string, TruckModelId>();
  const usedTrucks = new Set<TruckModelId>();
  const usedBays = new Set<string>();
  for (const d of phase6.hiredDrivers) {
    if (!d.active) continue;
    const slot = driverAssignedSlot(d);
    if (!slot || !phase6.ownedGarages.includes(slot.garageId)) continue;
    if (slot.slotIndex >= garageSlotCount(phase6.ownedGarages, phase6.garageSlots, slot.garageId)) continue;
    const bayKey = `${slot.garageId}:${slot.slotIndex}`;
    if (usedBays.has(bayKey)) continue;
    if (!d.truckModel || !phase6.trucksOwned.includes(d.truckModel)) continue;
    if (usedTrucks.has(d.truckModel)) continue;
    if (usedTrucks.size >= phase6.trucksOwned.length) continue;
    usedBays.add(bayKey);
    usedTrucks.add(d.truckModel);
    out.set(d.id, d.truckModel);
  }
  return out;
}

export function countActiveDispatchedDrivers(
  phase6: Pick<Phase6ProfileData, "ownedGarages" | "garageSlots" | "trucksOwned" | "hiredDrivers">,
): number {
  return resolveFleetDispatchAssignments(phase6).size;
}

/** Simulate one deterministic AI driver shift/day run on an East Taiwan corridor. */
export function simulateDriverDayRun(
  driver: HiredDriver,
  dayIndex: number,
  phase6: Pick<Phase6ProfileData, "ownedGarages" | "garageSlots" | "trucksOwned">,
  dispatchedTruck: TruckModelId | null | undefined = undefined,
): FleetDriverDayLedger {
  const slot = driverAssignedSlot(driver);
  const autonomousTruck = driver.truckModel && phase6.trucksOwned.includes(driver.truckModel) ? driver.truckModel : null;
  const truckModel = dispatchedTruck === undefined ? autonomousTruck : dispatchedTruck;
  const assigned = Boolean(driver.active && slot && phase6.ownedGarages.includes(slot.garageId) && truckModel);
  const garageDef = slot ? getRegionalGarageDef(slot.garageId) : undefined;

  if (!assigned || !slot || !truckModel) {
    const unassignedSpecialties = getDriverSpecialties(driver);
    const unassignedPrimary = pickPrimarySpecialty(driver.id, unassignedSpecialties);
    return {
      driverId: driver.id,
      driverNameZh: driver.nameZh,
      driverNameEn: driver.nameEn,
      skill: driver.skill,
      specialties: unassignedSpecialties,
      primarySpecialtyId: unassignedPrimary,
      primarySpecialtyZh: getDriverSpecialtyDef(unassignedPrimary).nameZh,
      specialtyGrossMult: 1,
      specialtyFuelMult: 1,
      specialtyMaintMult: 1,
      specialtyNetDeltaNT: 0,
      active: driver.active,
      assigned: false,
      garageId: slot?.garageId ?? null,
      garageNameZh: garageDef?.nameZh ?? "尚未指派",
      slotIndex: slot ? slot.slotIndex + 1 : 0,
      truckModel,
      truckNameZh: truckModel ? getTruckModel(truckModel).nameZh : "—",
      routeId: "unassigned",
      routeLabelZh: driver.active ? "待命 Standby" : "停用 Inactive",
      corridorZh: "—",
      distanceKm: 0,
      grossIncomeNT: 0,
      fuelCostNT: 0,
      driverWageNT: 0,
      maintenanceNT: 0,
      netProfitNT: 0,
    };
  }

  const bias = FLEET_GARAGE_BIAS_ROUTE[slot.garageId] ?? FLEET_DISPATCH_ROUTES.map((r) => r.id);
  const routeIds = FLEET_DISPATCH_ROUTES.filter((r) => bias.includes(r.id));
  const pickPool = routeIds.length > 0 ? routeIds : FLEET_DISPATCH_ROUTES;
  const pickHash = hash01(`${driver.id}|${dayIndex}|${slot.garageId}`, 7);
  const route = pickPool[Math.floor(pickHash * pickPool.length) % pickPool.length];

  const model = getTruckModel(truckModel);
  const specialtyMods = computeDriverSpecialtyModifiers(driver, {
    distanceKm: route.distanceKm,
    cargoZh: route.cargoZh,
    cargoEn: route.cargoEn,
  });
  const specialtyPrimaryDef = getDriverSpecialtyDef(specialtyMods.primarySpecialty);
  const dayVar = 0.88 + hash01(`${driver.id}|day|${dayIndex}`, 19) * 0.26; // 0.88..1.14
  const skillFactor = 1 + Math.max(0, driver.skill - 1) * 0.055;
  const speedFactor = 1 + Math.max(0, driver.skill - 2) * 0.03;
  const distanceKm = Math.round(route.distanceKm * dayVar * speedFactor * specialtyMods.distanceMult * 10) / 10;

  const baseGrossIncomeNT = round50(route.baseRateNTperKm * distanceKm * skillFactor * (0.92 + dayVar * 0.08));
  const grossIncomeNT = round50(baseGrossIncomeNT * specialtyMods.grossMult);
  const litresPer100km = (29.5 + Math.max(0, model.hp - 460) * 0.006) * model.fuelMult;
  const fuelLitres = (distanceKm / 100) * litresPer100km * (1 + (route.corridorZh.includes("公路") ? 0.09 : 0.03));
  const baseFuelCostNT = round10(fuelLitres * FLEET_DIESEL_PRICE_NT * (0.98 + hash01(`${driver.id}|fuel|${dayIndex}`, 31) * 0.04));
  const fuelCostNT = round10(baseFuelCostNT * specialtyMods.fuelMult);
  const driverWageNT = Math.round(driver.wagePerMonthNT / 30);
  const baseMaintenanceNT = round10(distanceKm * (2.15 + dayVar * 0.25) + 180 + Math.max(0, model.hp - 540) * 0.35);
  const maintenanceNT = round10(baseMaintenanceNT * specialtyMods.maintMult);
  const netProfitNT = grossIncomeNT - fuelCostNT - driverWageNT - maintenanceNT;
  const baselineNetNT = baseGrossIncomeNT - baseFuelCostNT - driverWageNT - baseMaintenanceNT;
  const specialtyNetDeltaNT = netProfitNT - baselineNetNT;

  return {
    driverId: driver.id,
    driverNameZh: driver.nameZh,
    driverNameEn: driver.nameEn,
    skill: driver.skill,
    specialties: specialtyMods.ranks,
    primarySpecialtyId: specialtyMods.primarySpecialty,
    primarySpecialtyZh: specialtyPrimaryDef.nameZh,
    specialtyGrossMult: specialtyMods.grossMult,
    specialtyFuelMult: specialtyMods.fuelMult,
    specialtyMaintMult: specialtyMods.maintMult,
    specialtyNetDeltaNT,
    active: driver.active,
    assigned: true,
    garageId: slot.garageId,
    garageNameZh: garageDef?.nameZh ?? garageDisplayName(slot.garageId),
    slotIndex: slot.slotIndex + 1,
    truckModel,
    truckNameZh: model.nameZh,
    routeId: route.id,
    routeLabelZh: route.labelZh,
    corridorZh: route.corridorZh,
    distanceKm,
    grossIncomeNT,
    fuelCostNT,
    driverWageNT,
    maintenanceNT,
    netProfitNT,
  };
}

/** Compute the complete fleet's itemized ledger for one driving day. */
export function simulateFleetDayLedger(
  phase6: Pick<Phase6ProfileData, "ownedGarages" | "garageSlots" | "trucksOwned" | "hiredDrivers">,
  dayIndex: number,
): FleetDayLedger {
  const day = Math.max(0, Math.floor(dayIndex));
  const plan = resolveFleetDispatchAssignments(phase6 as Pick<Phase6ProfileData, "ownedGarages" | "garageSlots" | "trucksOwned" | "hiredDrivers">);
  const drivers = phase6.hiredDrivers.map((d) =>
    simulateDriverDayRun(d, day, phase6, plan.get(d.id) ?? null),
  );
  let grossIncomeNT = 0, fuelCostNT = 0, driverWageNT = 0, maintenanceNT = 0, totalDistanceKm = 0, specialtyBoostNT = 0;
  let activeDrivers = 0, assignedDrivers = 0;
  for (let i = 0; i < drivers.length; i++) {
    const row = drivers[i];
    if (phase6.hiredDrivers[i]?.active) activeDrivers++;
    if (row.assigned) assignedDrivers++;
    grossIncomeNT += row.grossIncomeNT;
    fuelCostNT += row.fuelCostNT;
    driverWageNT += row.driverWageNT;
    maintenanceNT += row.maintenanceNT;
    totalDistanceKm += row.distanceKm;
    specialtyBoostNT += row.specialtyNetDeltaNT;
  }
  const netProfitNT = grossIncomeNT - fuelCostNT - driverWageNT - maintenanceNT;
  const ownedFleetTrucks = phase6.trucksOwned.length;
  if (assignedDrivers > ownedFleetTrucks) {
    throw new Error(`fleet dispatch invariant violated: ${assignedDrivers} active dispatches > ${ownedFleetTrucks} trucks`);
  }
  return {
    dayIndex: day,
    drivers,
    totals: {
      grossIncomeNT,
      fuelCostNT,
      driverWageNT,
      maintenanceNT,
      netProfitNT,
      activeDrivers,
      assignedDrivers,
      specialtyBoostNT,
      activeDispatchedDrivers: assignedDrivers,
      standbyDrivers: Math.max(0, activeDrivers - assignedDrivers),
      ownedFleetTrucks,
      totalDistanceKm: Math.round(totalDistanceKm * 10) / 10,
    },
  };
}

/** 30-day fleet projection used next to loan/bank figures. */
export function projectFleetMonthLedger(
  phase6: Pick<Phase6ProfileData, "ownedGarages" | "garageSlots" | "trucksOwned" | "hiredDrivers">,
  startDayIndex: number,
): FleetDayLedgerTotals {
  let grossIncomeNT = 0, fuelCostNT = 0, driverWageNT = 0, maintenanceNT = 0, totalDistanceKm = 0, specialtyBoostNT = 0;
  let activeDrivers = 0, assignedDrivers = 0, standbyDrivers = 0;
  for (let i = 0; i < 30; i++) {
    const day = simulateFleetDayLedger(phase6, startDayIndex + i);
    grossIncomeNT += day.totals.grossIncomeNT;
    fuelCostNT += day.totals.fuelCostNT;
    driverWageNT += day.totals.driverWageNT;
    maintenanceNT += day.totals.maintenanceNT;
    totalDistanceKm += day.totals.totalDistanceKm;
    specialtyBoostNT += day.totals.specialtyBoostNT;
    activeDrivers = Math.max(activeDrivers, day.totals.activeDrivers);
    assignedDrivers = Math.max(assignedDrivers, day.totals.assignedDrivers);
    standbyDrivers = Math.max(standbyDrivers, day.totals.standbyDrivers);
  }
  return {
    grossIncomeNT,
    fuelCostNT,
    driverWageNT,
    maintenanceNT,
    netProfitNT: grossIncomeNT - fuelCostNT - driverWageNT - maintenanceNT,
    activeDrivers,
    assignedDrivers,
    specialtyBoostNT,
    activeDispatchedDrivers: assignedDrivers,
    standbyDrivers,
    ownedFleetTrucks: phase6.trucksOwned.length,
    totalDistanceKm: Math.round(totalDistanceKm * 10) / 10,
  };
}

export const FLEET_DAY_NAMES_ZH = ["週一", "週二", "週三", "週四", "週五", "週六", "週日"] as const;
export const FLEET_DAY_NAMES_EN = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
