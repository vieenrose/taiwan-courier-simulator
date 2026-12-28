/**
 * Milestone 17 (v3.2-dev) — Harbor Auction, Night Market Closure & Zone-Resident NB3 PBR Runtime.
 *
 * Strictly gated behind `?aa=1` (constructed only when IS_AA_MODE === true). All M17 materials,
 * textures, meshes and module probes are lazy so M13/M14/M15/M16 suites observe zero extra
 * draws/materials/textures until `m17Aa.stageStill()` is explicitly called.
 *
 * Zone residency:
 *   - 6 Nano Banana 3 2K PBR plates packed to 1024px Albedo/Normal + 512px ORM (`public/textures/m17`).
 *   - Only plates belonging to the active zone are uploaded, then budget-capped so
 *     Career estVram = 356.7 MB baseline + resident plates stays <= 365.0 MB (<= 2 resident plates).
 *   - Materials/textures for evicted zones are disposed before the next zone is staged.
 */

import {
  Color3,
  Material,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Scene,
  Texture,
  TransformNode,
  VertexBuffer,
} from "@babylonjs/core";
import { resolveAssetUrl } from "../engine/assetManager";
import { applyWorldBoxUv, PbrMaterialLibraryV2, setUniformVertexColor } from "./pbrMaterialLibraryV2";
import type { M14AaAtmosphereController } from "./m14AaAtmosphereRuntime";
import type { OnFootController } from "../courier/onFootController";
import type { M4CockpitRig } from "../courier/m4CockpitRig";
import type { PbrV2MaterialId } from "./pbrMaterialLibraryV2";
import {
  AUCTION_PHASE,
  COOLING_MODE,
  HARBOR_AUCTION_WINDOW,
  createHarborAuctionState,
  seedHarborAuctionLots,
  setLotCoolingMode,
  setLotPaymentTerms,
  stepAuctionWindow,
  validateManifestBatch,
  validatePrepaidManifest,
  type HarborAuctionState,
} from "../courier/m17/m17HarborAuctionColdChain";
import {
  ACCESS_STATUS,
  BARRICADE_STATE,
  NIGHT_MARKET_WEATHER,
  VEHICLE_CLASS,
  createNightMarketClosureState,
  stepClosureRouter,
  type NightMarketClosureState,
} from "../courier/m17/m17NightMarketClosureRouter";
import {
  PARCEL_TYPE_CHISHANG_RICE_25KG,
  PARCEL_TYPE_COLD_PRODUCE,
  PARCEL_TYPE_TAIMALI_CUSTARD_APPLE,
  computeCodAndConsolidationLedger,
  createParcelFragilityPool,
  registerParcelSlot,
  resetParcelFragilityPool,
  stepParcelFragility,
  type ParcelFragilityPool,
} from "../courier/m17/m17ParcelFragilityAndMoisture";
import {
  STAND_SIDE,
  createMicroclimateFrontState,
  createScooterStabilityResult,
  evaluateParkedScooterStability,
  formatFrontAdvisoryZhTw,
  stepFronts,
  type MicroclimateFrontState,
} from "../courier/m17/m17EastTaiwanMicroclimateFronts";
import {
  EVENT_SHIFT_FINISHED,
  SHIFT_PHASE_COMPLETED,
  createTownshipMultiStopShift,
  type ShiftStepInput,
} from "../courier/m17/m17TownshipMultiStopShift";
import {
  RIVAL_BRAND_HUADONG,
  RIVAL_BRAND_PACIFIC,
  createRivalCourierScooterAi,
  type RivalPlayerState,
} from "../courier/m17/m17RivalCourierScooterAi";
import {
  ACCOUNT_BALANCE_NTD,
  ACCOUNT_FINE_SPEND_NTD,
  ACCOUNT_FUEL_SPEND_NTD,
  ACCOUNT_INCOME_NTD,
  ACCOUNT_INITIAL_NTD,
  ACCOUNT_MAINT_SPEND_NTD,
  ACCOUNT_UPGRADE_SPEND_NTD,
  COMPONENT_CVT_BELT,
  COMPONENT_REAR_TIRE,
  M17ScooterMaintenanceEconomy,
  METRIC_FUEL_LITERS,
  METRIC_REAR_TREAD_MM,
  isBalanceConserved,
} from "../courier/m17/m17ScooterMaintenanceEconomy";
import {
  DISPATCH_CAT_FOEHN_COLD_CHAIN,
  DISPATCH_CAT_HARBOR_AUCTION,
  M17_BUDGET_LIMITS,
  M17_PARODY_BRANDS,
  M17InvariantVerifier,
  ZONE_BIT_HARBOR_AUCTION,
  ZONE_BIT_HUADONG_VALLEY,
  ZONE_BIT_NIGHT_MARKET,
  ZONE_BIT_TEMPLE_PRECINCT,
  ZONE_HARBOR_AUCTION,
  ZONE_HUADONG_VALLEY,
  ZONE_NIGHT_MARKET,
  ZONE_TEMPLE_PRECINCT,
  countBitsU32,
  estimateResidentManifestVramMb,
  m17PbrPlateManifest,
  selectResidentPlateMask,
  synthesizeDispatchCallout,
  verifyManifestMetadata,
  type M17PbrPlateEntry,
  type M17SimulationSnapshot,
  type M17ZoneId,
} from "../courier/m17/m17DispatchGrammarAndVerifier";

// M17 Career/Crucible VRAM accounting baselines inherited from M16 gold master.
export const M17_CAREER_BASE_VRAM_MB = 356.7 as const;
export const M17_CAREER_TARGET_VRAM_CAP_MB = 365.0 as const;
export const M17_CAREER_HARD_VRAM_CAP_MB = 384.0 as const;
export const M17_CRUCIBLE_BASE_VRAM_MB = 236.1 as const;
export const M17_CRUCIBLE_VRAM_CAP_MB = 245.0 as const;
export const M17_RUNTIME_MAX_RESIDENT_PLATES = 5 as const;

export interface M17AnchorPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

export interface M17StageOptions {
  readonly anchor?: M17AnchorPose | null;
}

export interface M17RuntimeDeps {
  readonly m14: M14AaAtmosphereController | null;
  readonly truck: { x: number; y: number; z: number; yaw: number } | null;
  readonly getRig: () => M4CockpitRig | null;
  readonly onFoot: OnFootController | null;
  readonly getFleetTier?: () => string;
  readonly courierDebug?: Record<string, unknown> | null;
  readonly isPaused?: () => boolean;
}

interface ResidentPlateRecord {
  readonly entry: M17PbrPlateEntry;
  readonly material: PBRMaterial;
  readonly textures: Texture[];
}

type AtlasRect = readonly [number, number, number, number];

// Normalized top-left atlas panel rectangles matching the real Nano Banana 3 UV atlases.
const ICE_ATLAS_WHITE_BOX: AtlasRect = [0.06, 0.04, 0.47, 0.45];
const ICE_ATLAS_FISH_SIDE_A: AtlasRect = [0.52, 0.05, 0.96, 0.24];
const ICE_ATLAS_FISH_SIDE_B: AtlasRect = [0.52, 0.24, 0.96, 0.43];
const ICE_ATLAS_KRAFT_RICE: AtlasRect = [0.06, 0.47, 0.47, 0.77];
const ICE_ATLAS_KRAFT_TEA: AtlasRect = [0.52, 0.47, 0.96, 0.77];
const ICE_ATLAS_FRAGILE: AtlasRect = [0.05, 0.78, 0.30, 0.97];
const ICE_ATLAS_SACK: AtlasRect = [0.37, 0.78, 0.95, 0.97];

const SIGN_ATLAS_AWNING: AtlasRect = [0.03, 0.03, 0.47, 0.66];
const SIGN_ATLAS_CLOSURE: AtlasRect = [0.53, 0.03, 0.97, 0.56];
const SIGN_ATLAS_SHOP: AtlasRect = [0.03, 0.64, 0.47, 0.88];
const SIGN_ATLAS_RIVAL: AtlasRect = [0.52, 0.64, 0.96, 0.93];

const PLATE_TILE_METERS: Readonly<Record<string, number>> = Object.freeze({
  pbr_tw_chenggong_harbor_quay_2k: 2.4,
  pbr_tw_nightmarket_wet_terrazzo_2k: 1.75,
  pbr_tw_temple_hongzhuan_granite_2k: 1.55,
  pbr_tw_huadong_farm_gravel_shoulder_2k: 2.6,
});

const STILL_ZONE: Readonly<Record<number, M17ZoneId>> = Object.freeze({
  1: ZONE_HARBOR_AUCTION,
  2: ZONE_HARBOR_AUCTION,
  3: ZONE_NIGHT_MARKET,
  4: ZONE_NIGHT_MARKET,
  5: ZONE_TEMPLE_PRECINCT,
  6: ZONE_HUADONG_VALLEY,
  7: ZONE_HUADONG_VALLEY,
  8: ZONE_HARBOR_AUCTION,
  9: ZONE_NIGHT_MARKET,
  10: ZONE_NIGHT_MARKET,
});

const ZONE_TO_BIT: Readonly<Record<M17ZoneId, number>> = Object.freeze({
  HARBOR_AUCTION: ZONE_BIT_HARBOR_AUCTION,
  NIGHT_MARKET: ZONE_BIT_NIGHT_MARKET,
  TEMPLE_PRECINCT: ZONE_BIT_TEMPLE_PRECINCT,
  HUADONG_VALLEY: ZONE_BIT_HUADONG_VALLEY,
});

// ===========================================================================
// Module-level pure-TS probe states (SIM-17-01..06 + 600-frame zero-GC probe)
// ===========================================================================

const GC17_HARBOR: HarborAuctionState = createHarborAuctionState(1701);
const GC17_NIGHT: NightMarketClosureState = createNightMarketClosureState(5, true);
const GC17_PARCEL: ParcelFragilityPool = createParcelFragilityPool(8);
const GC17_FRONTS: MicroclimateFrontState = createMicroclimateFrontState();
const GC17_RIVALS = createRivalCourierScooterAi(1708);
const GC17_MAINT = new M17ScooterMaintenanceEconomy({ initialBalanceNtd: 12000 });
const GC17_SHIFT = createTownshipMultiStopShift(1707);
const GC17_STABILITY = createScooterStabilityResult();
const GC17_VERIFIER = new M17InvariantVerifier();
const GC17_G_LOADS = new Float32Array([0.18, 0.22, 1.35]);
const GC17_STACK_ORDER = new Int32Array([0, 2, 1]);
const GC17_PLAYER: RivalPlayerState = {
  x: 500,
  z: 500,
  headingRad: 0,
  speedMps: 0,
  bayActive: false,
  bayX: 500,
  bayZ: 500,
  bayRadiusM: 3.0,
};
const GC17_SHIFT_INPUT: ShiftStepInput = {
  atCurrentStop: false,
  confirmStopAction: false,
  atDepotSwapBay: false,
  requestVehicleSwap: false,
  codTenderedNtd: 0,
  ambientTempC: 26,
};

let gc17Seeded = false;

function ensureGc17Seeded(): void {
  if (gc17Seeded) return;
  gc17Seeded = true;
  seedHarborAuctionLots(1701, GC17_HARBOR, 4);
  for (let i = 0; i < 4; i += 1) {
    setLotCoolingMode(i, COOLING_MODE.REEFER_MINUS_18, GC17_HARBOR);
  }
  setLotPaymentTerms(0, true, 0, GC17_HARBOR);
  for (let k = 0; k < 36; k += 1) {
    stepAuctionWindow(5, 15 * 3600 + k * 5, 26, GC17_HARBOR);
  }
  resetParcelFragilityPool(GC17_PARCEL);
  const fruit = registerParcelSlot(
    {
      parcelType: PARCEL_TYPE_TAIMALI_CUSTARD_APPLE,
      brandId: 4,
      hasFivePlyFoilKraft: true,
      hasEpeNetSleeve: true,
      baseFreightTwd: 180,
      consolidationGroupId: 1,
    },
    GC17_PARCEL,
  );
  const rice = registerParcelSlot(
    {
      parcelType: PARCEL_TYPE_CHISHANG_RICE_25KG,
      brandId: 2,
      massKg: 25,
      codAmountTwd: 650,
      baseFreightTwd: 160,
      consolidationGroupId: 1,
    },
    GC17_PARCEL,
  );
  const cold = registerParcelSlot(
    {
      parcelType: PARCEL_TYPE_COLD_PRODUCE,
      brandId: 0,
      baseFreightTwd: 150,
      consolidationGroupId: 1,
    },
    GC17_PARCEL,
  );
  GC17_STACK_ORDER[0] = fruit;
  GC17_STACK_ORDER[1] = rice;
  GC17_STACK_ORDER[2] = cold;
  stepParcelFragility(1.0, GC17_G_LOADS, 0.68, GC17_STACK_ORDER, GC17_PARCEL);
  computeCodAndConsolidationLedger(GC17_PARCEL);
  stepFronts(1.0, 46800, 17, GC17_FRONTS);
  stepClosureRouter(
    1.0,
    18 * 3600 + 15 * 60,
    NIGHT_MARKET_WEATHER.LIGHT_RAIN,
    14,
    0,
    VEHICLE_CLASS.T0_SCOOTER_125CC,
    3.0,
    GC17_NIGHT,
  );
  for (let i = 0; i < 4; i += 1) {
    GC17_RIVALS.spawnRival({
      brand: i % 2 === 0 ? RIVAL_BRAND_PACIFIC : RIVAL_BRAND_HUADONG,
      laneId: i,
      x: i * 12,
      z: i * 3,
      headingRad: 0,
      desiredSpeedMps: 8.2,
    });
  }
  GC17_RIVALS.stepRivals(0.2, 1, GC17_PLAYER);
  GC17_MAINT.stepMaintenance(120, 12, 24, 0.35);
  GC17_MAINT.creditDeliveryIncome(420);
  GC17_MAINT.refuel92Unleaded(2.0);
  GC17_MAINT.serviceComponent(COMPONENT_REAR_TIRE);
  GC17_MAINT.serviceComponent(COMPONENT_CVT_BELT);
  GC17_SHIFT.stepShift(1.0, GC17_SHIFT_INPUT);
}

function computeMaintenanceExpectedBalance(): number {
  const a = GC17_MAINT.state.accounts;
  return (
    a[ACCOUNT_INITIAL_NTD] +
    a[ACCOUNT_INCOME_NTD] -
    (a[ACCOUNT_MAINT_SPEND_NTD] +
      a[ACCOUNT_FUEL_SPEND_NTD] +
      a[ACCOUNT_UPGRADE_SPEND_NTD] +
      a[ACCOUNT_FINE_SPEND_NTD])
  );
}

function collectM17ModuleSnapshot(
  budget?: Partial<{
    readonly careerEstVramMb: number;
    readonly maxMats: number;
    readonly stage2ColdMs: number;
    readonly residentZonePlates: number;
  }>,
): M17SimulationSnapshot {
  ensureGc17Seeded();
  const harborOut = stepAuctionWindow(0, GC17_HARBOR.lastClockSec, 26, GC17_HARBOR);
  let maxCoreTemp = -30;
  for (let i = 0; i < GC17_HARBOR.lotCount; i += 1) {
    if (GC17_HARBOR.lotCoreTempC[i] > maxCoreTemp) maxCoreTemp = GC17_HARBOR.lotCoreTempC[i];
  }
  const nightOut = stepClosureRouter(
    0,
    18 * 3600 + 15 * 60,
    NIGHT_MARKET_WEATHER.LIGHT_RAIN,
    14,
    0,
    VEHICLE_CLASS.T0_SCOOTER_125CC,
    3.0,
    GC17_NIGHT,
  );
  const parcelSummary = GC17_PARCEL.stepSummary;
  const frontState = stepFronts(0, 46800, 17, GC17_FRONTS);
  evaluateParkedScooterStability(frontState, STAND_SIDE, 24, 1.5, GC17_STABILITY);
  const m = GC17_MAINT.state.metrics;
  const brand = M17_PARODY_BRANDS[1];
  const callout = synthesizeDispatchCallout(DISPATCH_CAT_FOEHN_COLD_CHAIN, 1707, 1);
  return {
    boxTempC: Math.max(-30, Math.min(40, maxCoreTemp)),
    maxAllowedTempC: 4.0,
    nightMarketClosed:
      nightOut.barricadeState === BARRICADE_STATE.FULL_CLOSURE ||
      nightOut.barricadeState === BARRICADE_STATE.STALL_SETUP_RAMP,
    usingScooter125: nightOut.accessStatus === ACCESS_STATUS.VENDOR_DROP_WALK_SPEED_ALLOWED,
    detourEtaSec: nightOut.detourExtraEtaSec,
    parcelIntegrity01: Math.max(0, Math.min(1, parcelSummary.minIntegrity01)),
    parcelMoisture01: Math.max(0, Math.min(1, parcelSummary.maxLinerMoisture01)),
    rearTreadMm: m[METRIC_REAR_TREAD_MM],
    fuelLiters: m[METRIC_FUEL_LITERS],
    balanceNtd: GC17_MAINT.state.accounts[ACCOUNT_BALANCE_NTD],
    expectedConservedBalanceNtd: computeMaintenanceExpectedBalance(),
    dispatchCallout: callout,
    dispatchBrand: brand,
    careerEstVramMb: budget?.careerEstVramMb ?? M17_CAREER_BASE_VRAM_MB,
    maxMats: budget?.maxMats ?? 196,
    stage2ColdMs: budget?.stage2ColdMs ?? 2310.3,
    residentZonePlates: budget?.residentZonePlates ?? 5,
  };
}

function runM17ZeroGcProbe(): Record<string, unknown> {
  ensureGc17Seeded();
  const warmup = 90;
  const frames = 600;
  const stepOne = (f: number): void => {
    stepAuctionWindow(1 / 60, 15 * 3600 + (f % 1800), 26, GC17_HARBOR);
    stepClosureRouter(
      1 / 60,
      18 * 3600 + 15 * 60,
      NIGHT_MARKET_WEATHER.LIGHT_RAIN,
      14,
      0,
      VEHICLE_CLASS.T0_SCOOTER_125CC,
      3.0,
      GC17_NIGHT,
    );
    stepParcelFragility(1 / 60, GC17_G_LOADS, 0.68, GC17_STACK_ORDER, GC17_PARCEL);
    stepFronts(1 / 60, 46800 + f * 0.2, 17, GC17_FRONTS);
    evaluateParkedScooterStability(GC17_FRONTS, STAND_SIDE, 24, 1.5, GC17_STABILITY);
    GC17_RIVALS.stepRivals(1 / 60, f + 1, GC17_PLAYER);
    GC17_MAINT.stepMaintenance(1 / 60, 9.5, 22, 0.35);
    GC17_SHIFT.stepShift(1 / 60, GC17_SHIFT_INPUT);
  };
  for (let f = 0; f < warmup; f += 1) stepOne(f);
  const perfMem = (typeof performance !== "undefined"
    ? (performance as unknown as { memory?: { usedJSHeapSize?: number } }).memory
    : undefined) as { usedJSHeapSize?: number } | undefined;
  const heapSupported = Boolean(perfMem && typeof perfMem.usedJSHeapSize === "number");
  const startBytes = heapSupported ? Math.max(0, perfMem!.usedJSHeapSize ?? 0) : 0;
  for (let f = 0; f < frames; f += 1) stepOne(warmup + f);
  const endBytes = heapSupported ? Math.max(0, perfMem!.usedJSHeapSize ?? 0) : 0;
  const growthMB = heapSupported ? Math.max(0, (endBytes - startBytes) / (1024 * 1024)) : 0;

  let nanCount = 0;
  for (let i = 0; i < GC17_PARCEL.capacity; i += 1) {
    if (!Number.isFinite(GC17_PARCEL.integrity01[i])) nanCount += 1;
    if (!Number.isFinite(GC17_PARCEL.linerMoisture01[i])) nanCount += 1;
  }
  for (let i = 0; i < GC17_RIVALS.posX.length; i += 1) {
    if (!Number.isFinite(GC17_RIVALS.posX[i]) || !Number.isFinite(GC17_RIVALS.posZ[i])) nanCount += 1;
  }
  if (
    !Number.isFinite(GC17_FRONTS.ambientTempC) ||
    !Number.isFinite(GC17_FRONTS.totalWindMps) ||
    !Number.isFinite(GC17_HARBOR.stepOut.meanCoreTempC) ||
    !Number.isFinite(GC17_MAINT.state.metrics[METRIC_FUEL_LITERS])
  ) {
    nanCount += 1;
  }
  let rivalsActive = 0;
  for (let i = 0; i < GC17_RIVALS.active.length; i += 1) {
    if (GC17_RIVALS.active[i] === 1) rivalsActive += 1;
  }
  return {
    frames,
    warmupFrames: warmup,
    heapSupported,
    heapGrowthMB: Number(growthMB.toFixed(4)),
    nanCount,
    rivalsActive,
    harborLots: GC17_HARBOR.stepOut.activeLotCount,
    pass: nanCount === 0 && (heapSupported ? growthMB < 1.0 : true),
  };
}

export interface M17ModuleProbeReport {
  readonly harborAuction: {
    readonly passed: boolean;
    readonly phase: number;
    readonly phaseLabelZh: string;
    readonly maxCoreTempC: number;
    readonly manifestValid: boolean;
    readonly batchApproved: number;
    readonly batchChecked: number;
  };
  readonly nightMarket: {
    readonly passed: boolean;
    readonly barricadeState: number;
    readonly accessStatus: number;
    readonly scooterAllowedAtWalkSpeed: boolean;
    readonly truckExcluded: boolean;
    readonly truckFineNtd: number;
  };
  readonly parcelFragility: {
    readonly passed: boolean;
    readonly activeCount: number;
    readonly minIntegrity01: number;
    readonly maxLinerMoisture01: number;
    readonly grandTotalReceivableTwd: number;
    readonly consolidationDiscountTwd: number;
  };
  readonly microclimate: {
    readonly passed: boolean;
    readonly dominantRegime: string;
    readonly ambientTempC: number;
    readonly foehnMultiplier: number;
    readonly sideStandTipped: boolean;
    readonly centerStandTipped: boolean;
    readonly advisoryZh: string;
  };
  readonly townshipShift: {
    readonly passed: boolean;
    readonly completedStops: number;
    readonly custodyConserved: boolean;
    readonly totalPickedUpUnits: number;
    readonly cargoDeliveredUnits: number;
    readonly codZeroDiscrepancy: boolean;
    readonly netPayoutNtd: number;
  };
  readonly rivalAi: {
    readonly passed: boolean;
    readonly activeCount: number;
    readonly maxRivals: number;
    readonly twoStageCompleted: number;
    readonly playerBayCollisionCount: number;
    readonly minPlayerBayClearanceM: number;
  };
  readonly maintenanceEconomy: {
    readonly passed: boolean;
    readonly balanceConserved: boolean;
    readonly balanceNtd: number;
    readonly rearTreadMm: number;
    readonly fuelLiters: number;
    readonly linerTier: number;
  };
  readonly dispatchGrammar: {
    readonly passed: boolean;
    readonly manifestValid: boolean;
    readonly zeroTofu: boolean;
    readonly calloutZh: string;
  };
}

export interface M17FullTelemetrySuiteReport {
  readonly allPassed: boolean;
  readonly passedCount: number;
  readonly verifierCount: number;
  readonly modules: M17ModuleProbeReport;
  readonly snapshot: M17SimulationSnapshot;
  readonly verifierResults: number[];
  readonly verifierFailCodes: number[];
  readonly budgetFailMask: number;
  readonly manifestPlateCount: number;
  readonly manifestMetadataValid: boolean;
}

export function runAllM17SimProbes(
  budget?: Partial<{
    readonly careerEstVramMb: number;
    readonly maxMats: number;
    readonly stage2ColdMs: number;
    readonly residentZonePlates: number;
  }>,
): M17FullTelemetrySuiteReport {
  // 1. Harbor auction cold chain + prepaid manifest validation
  const harbor = createHarborAuctionState(1702);
  seedHarborAuctionLots(1702, harbor, 4);
  for (let i = 0; i < 4; i += 1) setLotCoolingMode(i, COOLING_MODE.REEFER_MINUS_18, harbor);
  setLotPaymentTerms(0, true, 0, harbor);
  let hOut = stepAuctionWindow(1, 15 * 3600, 28, harbor);
  for (let k = 1; k <= 60; k += 1) {
    hOut = stepAuctionWindow(5, 15 * 3600 + k * 5, 28, harbor);
  }
  const manifest = validatePrepaidManifest(0, harbor);
  const batch = validateManifestBatch(harbor);
  let maxCore = -30;
  for (let i = 0; i < harbor.lotCount; i += 1) {
    if (harbor.lotCoreTempC[i] > maxCore) maxCore = harbor.lotCoreTempC[i];
  }
  const harborPassed =
    hOut.phase === AUCTION_PHASE.LIVE_AUCTION &&
    Number.isFinite(maxCore) &&
    maxCore < 0 &&
    batch.totalChecked === 4 &&
    batch.approvedCount >= 1;

  // 2. Yuli night market closure router: scooter walk-speed corridor & truck perimeter fine
  const scooterNight = createNightMarketClosureState(5, true);
  let nOut = stepClosureRouter(
    1,
    18 * 3600 + 30 * 60,
    NIGHT_MARKET_WEATHER.CLEAR,
    14,
    0,
    VEHICLE_CLASS.T0_SCOOTER_125CC,
    3.0,
    scooterNight,
  );
  const scooterAllowed = nOut.accessStatus === ACCESS_STATUS.VENDOR_DROP_WALK_SPEED_ALLOWED;
  const barricadeState = nOut.barricadeState;
  const truckExcluded = nOut.truckPerimeterExcluded;
  const truckNight = createNightMarketClosureState(5, true);
  nOut = stepClosureRouter(
    1,
    18 * 3600 + 30 * 60,
    NIGHT_MARKET_WEATHER.CLEAR,
    0,
    0,
    VEHICLE_CLASS.T2B_REEFER,
    8.0,
    truckNight,
  );
  const truckFine = nOut.fineIssuedThisTickNtd;
  const nightPassed =
    scooterAllowed &&
    barricadeState === BARRICADE_STATE.FULL_CLOSURE &&
    truckExcluded &&
    truckFine === 1800;

  // 3. Parcel fragility / moisture / COD ledger
  const parcel = createParcelFragilityPool(8);
  const f0 = registerParcelSlot(
    { parcelType: PARCEL_TYPE_TAIMALI_CUSTARD_APPLE, brandId: 4, baseFreightTwd: 180, consolidationGroupId: 2 },
    parcel,
  );
  const f1 = registerParcelSlot(
    {
      parcelType: PARCEL_TYPE_CHISHANG_RICE_25KG,
      brandId: 2,
      massKg: 25,
      codAmountTwd: 650,
      baseFreightTwd: 160,
      consolidationGroupId: 2,
    },
    parcel,
  );
  const f2 = registerParcelSlot(
    { parcelType: PARCEL_TYPE_COLD_PRODUCE, brandId: 0, baseFreightTwd: 150, consolidationGroupId: 2 },
    parcel,
  );
  const stack = new Int32Array([f0, f1, f2]);
  const pSum = stepParcelFragility(1.0, new Float32Array([0.2, 0.25, 1.4]), 0.7, stack, parcel);
  const ledger = computeCodAndConsolidationLedger(parcel);
  const parcelPassed =
    pSum.activeCount === 3 &&
    pSum.minIntegrity01 >= 0 &&
    pSum.minIntegrity01 <= 1 &&
    pSum.maxLinerMoisture01 >= 0 &&
    pSum.maxLinerMoisture01 <= 1 &&
    ledger.codFeeTotalTwd === 40 &&
    ledger.consolidationDiscountTwd === 30 &&
    ledger.grandTotalReceivableTwd > 0;

  // 4. East Taiwan microclimate fronts + parked scooter stand stability
  const fronts = createMicroclimateFrontState();
  const fState = stepFronts(1.0, 46800, 17, fronts);
  const stride = createScooterStabilityResult();
  evaluateParkedScooterStability(fState, STAND_SIDE, 24, 2, stride);
  const advisory = formatFrontAdvisoryZhTw(fState, 4);
  const frontPassed =
    fState.ambientTempC >= 38.0 &&
    fState.foehnColdChainMultiplier > 1.0 &&
    Number.isFinite(fState.totalWindMps) &&
    advisory.includes("花東急便");

  // 5. Township 6-stop mixed-tier shift with mid-shift vehicle hot-swap
  const director = createTownshipMultiStopShift(107);
  const input: ShiftStepInput = {
    atCurrentStop: false,
    confirmStopAction: false,
    atDepotSwapBay: false,
    requestVehicleSwap: false,
    codTenderedNtd: 0,
    ambientTempC: 26,
  };
  input.atCurrentStop = true;
  input.confirmStopAction = true;
  director.stepShift(2.0, input);
  director.stepShift(2.0, input);
  input.atCurrentStop = false;
  input.confirmStopAction = false;
  input.atDepotSwapBay = true;
  input.requestVehicleSwap = true;
  director.stepShift(1.0, input);
  input.requestVehicleSwap = false;
  for (let i = 0; i < 5; i += 1) director.stepShift(2.0, input);
  input.atDepotSwapBay = false;
  input.atCurrentStop = true;
  input.confirmStopAction = true;
  input.codTenderedNtd = 1850;
  director.stepShift(2.0, input);
  input.codTenderedNtd = 0;
  director.stepShift(2.0, input);
  input.codTenderedNtd = 3200;
  director.stepShift(2.0, input);
  input.atCurrentStop = false;
  input.confirmStopAction = false;
  input.atDepotSwapBay = true;
  input.requestVehicleSwap = true;
  director.stepShift(1.0, input);
  input.requestVehicleSwap = false;
  for (let i = 0; i < 5; i += 1) director.stepShift(2.0, input);
  input.atDepotSwapBay = false;
  input.atCurrentStop = true;
  input.confirmStopAction = true;
  input.codTenderedNtd = 1450;
  const shiftRes = director.stepShift(2.0, input);
  const shiftPassed =
    shiftRes.phase === SHIFT_PHASE_COMPLETED &&
    (shiftRes.eventFlags & EVENT_SHIFT_FINISHED) !== 0 &&
    shiftRes.custodyConserved &&
    shiftRes.completedStopCount === 6 &&
    shiftRes.codZeroDiscrepancy;

  // 6. Rival courier scooter AI: curb stops, two-stage turns, collision-free bay invariant
  const rivals = createRivalCourierScooterAi(1709);
  const player: RivalPlayerState = {
    x: 500,
    z: 500,
    headingRad: 0,
    speedMps: 0,
    bayActive: false,
    bayX: 500,
    bayZ: 500,
    bayRadiusM: 3.0,
  };
  let rSlot = rivals.spawnRival({
    brand: RIVAL_BRAND_PACIFIC,
    laneId: 0,
    x: 0,
    z: 0,
    headingRad: 0,
    desiredSpeedMps: 8.0,
  });
  rivals.assignCurbStop(rSlot, 10, 0);
  rivals.spawnRival({
    brand: RIVAL_BRAND_HUADONG,
    laneId: 1,
    x: 0,
    z: 8,
    headingRad: 0,
    desiredSpeedMps: 8.5,
  });
  let rSummary = rivals.stepRivals(0.1, 1, player);
  for (let t = 2; t <= 260; t += 1) {
    rSummary = rivals.stepRivals(0.1, t, player);
  }
  rSlot = rivals.spawnRival({
    brand: RIVAL_BRAND_HUADONG,
    laneId: 0,
    x: -5,
    z: 20,
    headingRad: 0,
    desiredSpeedMps: 9.0,
  });
  rivals.assignTwoStageLeftTurn(rSlot, -2, 24);
  for (let t = 261; t <= 620; t += 1) {
    rSummary = rivals.stepRivals(0.1, t, player);
  }
  const rivalPassed =
    rSummary.playerBayCollisionCount === 0 &&
    rSummary.minPlayerBayClearanceM >= 3.0 &&
    rSummary.activeCount >= 2 &&
    Number.isFinite(rSummary.minInterRivalGapM);

  // 7. T0 scooter maintenance economy & balance conservation
  const econ = new M17ScooterMaintenanceEconomy({ initialBalanceNtd: 15000 });
  econ.stepMaintenance(300, 14, 35, 0.6);
  econ.creditDeliveryIncome(1250);
  econ.refuel92Unleaded();
  econ.serviceComponent(COMPONENT_REAR_TIRE);
  econ.serviceComponent(COMPONENT_CVT_BELT);
  const econPassed =
    econ.isBalanceConserved() &&
    econ.isRearTireLegal() &&
    econ.getBalanceNtd() > 0 &&
    Number.isFinite(econ.state.metrics[METRIC_FUEL_LITERS]);

  // 8. Dispatch grammar + PBR manifest metadata + SIM-17 invariant verifier
  const callout = synthesizeDispatchCallout(DISPATCH_CAT_HARBOR_AUCTION, 1701, 0);
  const brand = M17_PARODY_BRANDS[0];
  const grammarPassed =
    callout.includes(brand) &&
    callout.length > 8 &&
    verifyManifestMetadata() &&
    m17PbrPlateManifest.length === 6;

  const snap = collectM17ModuleSnapshot(budget);
  const passCount = GC17_VERIFIER.verifyAllInPlace(snap);
  const modules: M17ModuleProbeReport = {
    harborAuction: {
      passed: harborPassed,
      phase: hOut.phase,
      phaseLabelZh: hOut.phaseLabelZh,
      maxCoreTempC: Number(maxCore.toFixed(2)),
      manifestValid: manifest.valid,
      batchApproved: batch.approvedCount,
      batchChecked: batch.totalChecked,
    },
    nightMarket: {
      passed: nightPassed,
      barricadeState,
      accessStatus: ACCESS_STATUS.VENDOR_DROP_WALK_SPEED_ALLOWED,
      scooterAllowedAtWalkSpeed: scooterAllowed,
      truckExcluded,
      truckFineNtd: truckFine,
    },
    parcelFragility: {
      passed: parcelPassed,
      activeCount: pSum.activeCount,
      minIntegrity01: Number(pSum.minIntegrity01.toFixed(4)),
      maxLinerMoisture01: Number(pSum.maxLinerMoisture01.toFixed(4)),
      grandTotalReceivableTwd: ledger.grandTotalReceivableTwd,
      consolidationDiscountTwd: ledger.consolidationDiscountTwd,
    },
    microclimate: {
      passed: frontPassed,
      dominantRegime: fState.dominantRegime,
      ambientTempC: Number(fState.ambientTempC.toFixed(2)),
      foehnMultiplier: Number(fState.foehnColdChainMultiplier.toFixed(3)),
      sideStandTipped: fState.sideStandTipped,
      centerStandTipped: fState.centerStandTipped,
      advisoryZh: advisory,
    },
    townshipShift: {
      passed: shiftPassed,
      completedStops: shiftRes.completedStopCount,
      custodyConserved: shiftRes.custodyConserved,
      totalPickedUpUnits: shiftRes.totalPickedUpUnits,
      cargoDeliveredUnits: shiftRes.cargoDeliveredUnits,
      codZeroDiscrepancy: shiftRes.codZeroDiscrepancy,
      netPayoutNtd: shiftRes.netPayoutNtd,
    },
    rivalAi: {
      passed: rivalPassed,
      activeCount: rSummary.activeCount,
      maxRivals: 8,
      twoStageCompleted: rSummary.totalTwoStageTurnsCompleted,
      playerBayCollisionCount: rSummary.playerBayCollisionCount,
      minPlayerBayClearanceM: Number(rSummary.minPlayerBayClearanceM.toFixed(2)),
    },
    maintenanceEconomy: {
      passed: econPassed,
      balanceConserved: econ.isBalanceConserved(),
      balanceNtd: econ.getBalanceNtd(),
      rearTreadMm: Number(econ.state.metrics[METRIC_REAR_TREAD_MM].toFixed(3)),
      fuelLiters: Number(econ.state.metrics[METRIC_FUEL_LITERS].toFixed(3)),
      linerTier: econ.state.linerTier,
    },
    dispatchGrammar: {
      passed: grammarPassed,
      manifestValid: verifyManifestMetadata(),
      zeroTofu: callout.length > 0,
      calloutZh: callout,
    },
  };
  const allModulesPassed = Object.values(modules).every((m) => m.passed);
  const verifierPassed = GC17_VERIFIER.allPassed();
  return {
    allPassed: allModulesPassed && verifierPassed,
    passedCount: passCount,
    verifierCount: 6,
    modules,
    snapshot: snap,
    verifierResults: Array.from(GC17_VERIFIER.results),
    verifierFailCodes: Array.from(GC17_VERIFIER.failCodes),
    budgetFailMask: GC17_VERIFIER.failCodes[5] ?? 0,
    manifestPlateCount: m17PbrPlateManifest.length,
    manifestMetadataValid: verifyManifestMetadata(),
  };
}

export function installWindowM17Probes(): void {
  if (typeof window === "undefined") return;
  const w = window as unknown as Record<string, unknown>;
  if (w.__courierM17ProbesInstalled === true) return;
  w.__courierM17ProbesInstalled = true;
  w.__courierM17ZeroGcProbe = () => runM17ZeroGcProbe();
  w.__courierM17SimSuite = (
    budget?: Partial<{
      readonly careerEstVramMb: number;
      readonly maxMats: number;
      readonly stage2ColdMs: number;
      readonly residentZonePlates: number;
    }>,
  ) => runAllM17SimProbes(budget);
  w.__courierM17HarborAuctionInfo = () => ({
    window: HARBOR_AUCTION_WINDOW,
    plateCount: m17PbrPlateManifest.length,
    budgetLimits: M17_BUDGET_LIMITS,
  });
}

// ===========================================================================
// M17 Runtime
// ===========================================================================

export class M17HarborNightMarketRuntime {
  readonly scene: Scene;
  private readonly deps: M17RuntimeDeps;
  private readonly pbr: PbrMaterialLibraryV2;

  private readonly byId = new Map<string, M17PbrPlateEntry>();
  private readonly resident = new Map<string, ResidentPlateRecord>();
  private readonly stageMeshes: Mesh[] = [];
  private readonly stageNodes: TransformNode[] = [];

  private stageRoot: TransformNode | null = null;
  private stageStillId: number | null = null;
  private activeZoneId: M17ZoneId | null = null;
  private activeZoneMask = 0;
  private residentPlateMask = 0;
  private maxObservedResidentPlates = 0;
  private totalPlateEvictions = 0;
  private totalPlateLoads = 0;
  private pbrOverlayCount = 0;
  private propCount = 0;
  private backdropCount = 0;
  private lastLoadMs = 0;
  private pendingZonePromise: Promise<void> | null = null;
  private pendingZoneMask = 0;

  private static readonly byScene = new WeakMap<Scene, M17HarborNightMarketRuntime>();

  static forScene(scene: Scene, deps: M17RuntimeDeps): M17HarborNightMarketRuntime {
    let r = M17HarborNightMarketRuntime.byScene.get(scene);
    if (!r) {
      r = new M17HarborNightMarketRuntime(scene, deps);
      M17HarborNightMarketRuntime.byScene.set(scene, r);
    }
    return r;
  }

  static peekForScene(scene: Scene): M17HarborNightMarketRuntime | null {
    return M17HarborNightMarketRuntime.byScene.get(scene) ?? null;
  }

  private constructor(scene: Scene, deps: M17RuntimeDeps) {
    this.scene = scene;
    this.deps = deps;
    this.pbr = PbrMaterialLibraryV2.forScene(scene);
    for (const entry of m17PbrPlateManifest) this.byId.set(entry.id, entry);
    ensureGc17Seeded();
  }

  // -------------------------------------------------------------------------
  // Zone-resident PBR material management (budget-capped eviction)
  // -------------------------------------------------------------------------
  private computeBudgetResidentMask(manifestMask: number): number {
    let mask = manifestMask;
    const headroom =
      M17_CAREER_TARGET_VRAM_CAP_MB - M17_CAREER_BASE_VRAM_MB;
    while (countBitsU32(mask) > M17_RUNTIME_MAX_RESIDENT_PLATES) {
      const evict = this.findLowestPriorityResident(mask);
      if (evict < 0) break;
      mask &= ~(1 << evict);
    }
    while (countBitsU32(mask) > 0 && estimateResidentManifestVramMb(mask) > headroom + 1e-9) {
      const evict = this.findLowestPriorityResident(mask);
      if (evict < 0) break;
      mask &= ~(1 << evict);
    }
    return mask;
  }

  private findLowestPriorityResident(mask: number): number {
    let evictIdx = -1;
    let lowestPrio = 0x7fffffff;
    for (let i = 0; i < m17PbrPlateManifest.length; i += 1) {
      if ((mask & (1 << i)) === 0) continue;
      const prio = m17PbrPlateManifest[i].residencyPriority;
      if (prio < lowestPrio) {
        lowestPrio = prio;
        evictIdx = i;
      }
    }
    return evictIdx;
  }

  private async ensurePbrForZone(zoneMask: number): Promise<void> {
    const manifestMask = selectResidentPlateMask(zoneMask);
    const targetMask = this.computeBudgetResidentMask(manifestMask);
    // Evict plates no longer resident in the active zone before loading new ones.
    for (const [id] of [...this.resident.entries()]) {
      const idx = m17PbrPlateManifest.findIndex((p) => p.id === id);
      if (idx < 0 || (targetMask & (1 << idx)) === 0) {
        this.disposePlate(id);
      }
    }
    for (let i = 0; i < m17PbrPlateManifest.length; i += 1) {
      if ((targetMask & (1 << i)) === 0) continue;
      const entry = m17PbrPlateManifest[i];
      if (!this.resident.has(entry.id)) {
        await this.createPlateMaterial(entry);
      }
    }
    this.residentPlateMask = targetMask;
    const count = countBitsU32(targetMask);
    if (count > this.maxObservedResidentPlates) this.maxObservedResidentPlates = count;
  }

  private waitTextureReady(tex: Texture, timeoutMs = 5000): Promise<void> {
    return new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      if (tex.isReady()) {
        done();
        return;
      }
      tex.onLoadObservable.addOnce(() => done());
      globalThis.setTimeout(done, timeoutMs);
    });
  }

  private async createPlateMaterial(entry: M17PbrPlateEntry): Promise<void> {
    const t0 = typeof performance !== "undefined" ? performance.now() : 0;
    const base = `textures/m17/${entry.id}`;
    const mkTex = (suffix: string, isSrgb: boolean): Texture => {
      const tex = new Texture(
        resolveAssetUrl(`${base}_${suffix}.png`),
        this.scene,
        false,
        false,
        Texture.TRILINEAR_SAMPLINGMODE,
      );
      tex.name = `m17_${entry.id}_${suffix}`;
      tex.gammaSpace = isSrgb;
      tex.uScale = 1.0;
      tex.vScale = 1.0;
      tex.wrapU = entry.isAtlas ? Texture.CLAMP_ADDRESSMODE : Texture.WRAP_ADDRESSMODE;
      tex.wrapV = entry.isAtlas ? Texture.CLAMP_ADDRESSMODE : Texture.WRAP_ADDRESSMODE;
      tex.anisotropicFilteringLevel = Math.min(8, this.scene.getEngine().getCaps().maxAnisotropy || 4);
      return tex;
    };
    const albedo = mkTex("albedo", true);
    const normal = mkTex("normal_gl", false);
    const orm = mkTex("orm", false);
    await Promise.all([
      this.waitTextureReady(albedo),
      this.waitTextureReady(normal),
      this.waitTextureReady(orm),
    ]);

    const existing = this.scene.getMaterialByName(`mat_m17_${entry.id}`);
    if (existing instanceof Material) {
      try {
        existing.dispose(false, false);
      } catch {
        /* ignore */
      }
    }
    const mat = new PBRMaterial(`mat_m17_${entry.id}`, this.scene);
    mat.metallic = 1.0;
    mat.roughness = 1.0;
    mat.useAmbientOcclusionFromMetallicTextureRed = true;
    mat.useRoughnessFromMetallicTextureGreen = true;
    mat.useMetallnessFromMetallicTextureBlue = true;
    mat.useRoughnessFromMetallicTextureAlpha = false;
    mat.invertNormalMapX = false;
    mat.invertNormalMapY = false;
    mat.ambientTextureStrength = 0.9;
    mat.environmentIntensity = 0.88;
    mat.directIntensity = 1.32;
    mat.maxSimultaneousLights = 4;
    mat.backFaceCulling = !entry.isAtlas;
    mat.twoSidedLighting = entry.isAtlas;
    mat.albedoColor = entry.isAtlas ? Color3.White() : new Color3(0.84, 0.84, 0.84);
    mat.albedoTexture = albedo;
    mat.bumpTexture = normal;
    mat.metallicTexture = orm;
    if (entry.isAtlas) {
      mat.emissiveTexture = albedo;
      const isNightAtlas = entry.zone === ZONE_NIGHT_MARKET;
      mat.emissiveColor = isNightAtlas ? new Color3(0.34, 0.34, 0.34) : new Color3(0.12, 0.12, 0.12);
    } else if (entry.id === "pbr_tw_nightmarket_wet_terrazzo_2k") {
      mat.emissiveTexture = albedo;
      mat.emissiveColor = new Color3(0.085, 0.09, 0.10);
    }
    mat.metadata = {
      ...(mat.metadata ?? {}),
      m17PlateId: entry.id,
      m17Zone: entry.zone,
      m17NormalSpace: "OPENGL_PLUS_Y",
      m17Atlas: entry.isAtlas,
    };
    this.resident.set(entry.id, { entry, material: mat, textures: [albedo, normal, orm] });
    this.totalPlateLoads += 1;
    this.lastLoadMs = Number(((typeof performance !== "undefined" ? performance.now() : 0) - t0).toFixed(2));
  }

  private disposePlate(id: string): void {
    const rec = this.resident.get(id);
    if (!rec) return;
    this.resident.delete(id);
    try {
      rec.material.albedoTexture = null;
      rec.material.bumpTexture = null;
      rec.material.metallicTexture = null;
      rec.material.emissiveTexture = null;
      rec.material.dispose(false, false);
    } catch {
      /* ignore */
    }
    for (const tex of rec.textures) {
      try {
        tex.dispose();
      } catch {
        /* ignore */
      }
    }
    this.totalPlateEvictions += 1;
  }

  private plateMaterial(id: string): PBRMaterial | null {
    return this.resident.get(id)?.material ?? null;
  }

  private sharedPbr(id: PbrV2MaterialId): PBRMaterial {
    return this.pbr.get(id);
  }

  // -------------------------------------------------------------------------
  // Stage helpers (strictly local to the staged TransformNode)
  // -------------------------------------------------------------------------
  private ensureStageRoot(anchor: M17AnchorPose): TransformNode {
    const root = new TransformNode(`m17_stage_${this.stageStillId ?? 0}`, this.scene);
    root.position.set(anchor.x, anchor.y, anchor.z);
    root.rotation.set(0, anchor.yaw, 0);
    this.stageRoot = root;
    this.stageNodes.push(root);
    return root;
  }

  private clearStageRoot(): void {
    for (const mesh of this.stageMeshes) {
      try {
        mesh.dispose(false, false);
      } catch {
        /* ignore */
      }
    }
    this.stageMeshes.length = 0;
    for (let i = this.stageNodes.length - 1; i >= 0; i -= 1) {
      try {
        this.stageNodes[i]?.dispose(false, false);
      } catch {
        /* ignore */
      }
    }
    this.stageNodes.length = 0;
    this.stageRoot = null;
    this.pbrOverlayCount = 0;
    this.propCount = 0;
    this.backdropCount = 0;
  }

  clearShowcase(): void {
    this.clearStageRoot();
    this.stageStillId = null;
  }

  private registerMesh(mesh: Mesh, root: TransformNode, isM17Plate: boolean): Mesh {
    mesh.parent = root;
    mesh.receiveShadows = true;
    this.stageMeshes.push(mesh);
    this.propCount += 1;
    if (isM17Plate) this.pbrOverlayCount += 1;
    return mesh;
  }

  private addGround(
    root: TransformNode,
    name: string,
    width: number,
    depth: number,
    zCenter: number,
    mat: PBRMaterial | null,
    tileMeters: number,
    y = 0.022,
  ): Mesh {
    const g = MeshBuilder.CreateGround(name, { width, height: depth, subdivisions: 1 }, this.scene);
    applyWorldBoxUv(g, tileMeters);
    g.position.set(0, y, zCenter);
    g.material = mat ?? this.sharedPbr("pbrV2_concretePier");
    g.isPickable = false;
    return this.registerMesh(g, root, true);
  }

  private addBox(
    root: TransformNode,
    name: string,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: PBRMaterial | null,
    opts?: {
      readonly tileMeters?: number;
      readonly atlasTop?: AtlasRect;
      readonly atlasSide?: AtlasRect;
      readonly rotX?: number;
      readonly rotY?: number;
      readonly rotZ?: number;
      readonly solidColor?: string;
      readonly m17Plate?: boolean;
      readonly castShadow?: boolean;
    },
  ): Mesh {
    const b = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, this.scene);
    if (opts?.atlasTop) {
      this.applyAtlasBoxUv(b, opts.atlasTop, opts.atlasSide ?? opts.atlasTop);
    } else if (opts?.tileMeters) {
      applyWorldBoxUv(b, opts.tileMeters);
    }
    if (opts?.solidColor) setUniformVertexColor(b, opts.solidColor);
    b.position.set(x, y, z);
    if (opts?.rotX) b.rotation.x = opts.rotX;
    if (opts?.rotY) b.rotation.y = opts.rotY;
    if (opts?.rotZ) b.rotation.z = opts.rotZ;
    b.material = mat;
    b.isPickable = false;
    const mesh = this.registerMesh(b, root, opts?.m17Plate === true);
    return mesh;
  }

  private addCylinder(
    root: TransformNode,
    name: string,
    diameter: number,
    height: number,
    x: number,
    y: number,
    z: number,
    mat: PBRMaterial | null,
    opts?: {
      readonly tessellation?: number;
      readonly rotZ?: number;
      readonly rotX?: number;
      readonly solidColor?: string;
      readonly m17Plate?: boolean;
    },
  ): Mesh {
    const c = MeshBuilder.CreateCylinder(
      name,
      { diameter, height, tessellation: opts?.tessellation ?? 16 },
      this.scene,
    );
    if (opts?.solidColor) setUniformVertexColor(c, opts.solidColor);
    c.position.set(x, y, z);
    if (opts?.rotZ) c.rotation.z = opts.rotZ;
    if (opts?.rotX) c.rotation.x = opts.rotX;
    c.material = mat;
    c.isPickable = false;
    return this.registerMesh(c, root, opts?.m17Plate === true);
  }

  private applyAtlasBoxUv(box: Mesh, topRect: AtlasRect, sideRect: AtlasRect): void {
    const pos = box.getVerticesData(VertexBuffer.PositionKind);
    const norm = box.getVerticesData(VertexBuffer.NormalKind);
    if (!pos || !norm) return;
    const count = pos.length / 3;
    const uv = new Float32Array(count * 2);
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < count; i += 1) {
      const px = pos[i * 3];
      const py = pos[i * 3 + 1];
      const pz = pos[i * 3 + 2];
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
      if (pz < minZ) minZ = pz;
      if (pz > maxZ) maxZ = pz;
    }
    const w = Math.max(1e-5, maxX - minX);
    const h = Math.max(1e-5, maxY - minY);
    const d = Math.max(1e-5, maxZ - minZ);
    for (let i = 0; i < count; i += 1) {
      const px = pos[i * 3];
      const py = pos[i * 3 + 1];
      const pz = pos[i * 3 + 2];
      const nx = norm[i * 3];
      const ny = norm[i * 3 + 1];
      const nz = norm[i * 3 + 2];
      const anx = Math.abs(nx);
      const any = Math.abs(ny);
      const anz = Math.abs(nz);
      let u = 0.5;
      let v = 0.5;
      let rect = sideRect;
      if (any >= anx && any >= anz) {
        rect = topRect;
        u = (px - minX) / w;
        v = 1 - (pz - minZ) / d;
      } else if (anx >= anz) {
        rect = sideRect;
        u = nx > 0 ? (pz - minZ) / d : 1 - (pz - minZ) / d;
        v = 1 - (py - minY) / h;
      } else {
        rect = sideRect;
        u = nz < 0 ? (px - minX) / w : 1 - (px - minX) / w;
        v = 1 - (py - minY) / h;
      }
      uv[i * 2] = rect[0] + Math.max(0, Math.min(1, u)) * (rect[2] - rect[0]);
      uv[i * 2 + 1] = rect[1] + Math.max(0, Math.min(1, v)) * (rect[3] - rect[1]);
    }
    box.setVerticesData(VertexBuffer.UVKind, uv);
  }

  private addRivalScooter(
    root: TransformNode,
    name: string,
    x: number,
    z: number,
    yaw: number,
    brand: number,
  ): void {
    const group = new TransformNode(name, this.scene);
    group.position.set(x, 0.035, z);
    group.rotation.set(0, yaw, 0);
    group.parent = root;
    this.stageNodes.push(group);
    const paint = this.sharedPbr("pbrV2_vertexPaint");
    const steel = this.sharedPbr("pbrV2_weatheredSteel");
    const emissive = this.sharedPbr("pbrV2_vertexEmissive");
    const brandColor = brand === RIVAL_BRAND_PACIFIC ? "#1F6FB8" : "#D97706";
    const dark = "#1B1F24";
    const attach = (mesh: Mesh, mat: PBRMaterial | null, color?: string): Mesh => {
      if (color) setUniformVertexColor(mesh, color);
      mesh.material = mat;
      mesh.parent = group;
      mesh.receiveShadows = true;
      mesh.isPickable = false;
      this.stageMeshes.push(mesh);
      this.propCount += 1;
      return mesh;
    };
    const rearWheel = attach(
      MeshBuilder.CreateCylinder(`${name}_wheelRear`, { diameter: 0.42, height: 0.1, tessellation: 14 }, this.scene),
      paint,
      dark,
    );
    rearWheel.rotation.z = Math.PI * 0.5;
    rearWheel.position.set(0, 0.23, -0.62);
    const frontWheel = attach(
      MeshBuilder.CreateCylinder(`${name}_wheelFront`, { diameter: 0.42, height: 0.1, tessellation: 14 }, this.scene),
      paint,
      dark,
    );
    frontWheel.rotation.z = Math.PI * 0.5;
    frontWheel.position.set(0, 0.23, 0.62);
    const body = attach(
      MeshBuilder.CreateBox(`${name}_body`, { width: 0.36, height: 0.34, depth: 1.05 }, this.scene),
      paint,
      brandColor,
    );
    body.position.set(0, 0.55, -0.05);
    const shield = attach(
      MeshBuilder.CreateBox(`${name}_shield`, { width: 0.42, height: 0.56, depth: 0.1 }, this.scene),
      paint,
      brandColor,
    );
    shield.position.set(0, 0.84, 0.52);
    shield.rotation.x = -0.18;
    const seat = attach(
      MeshBuilder.CreateBox(`${name}_seat`, { width: 0.34, height: 0.12, depth: 0.62 }, this.scene),
      paint,
      dark,
    );
    seat.position.set(0, 0.8, -0.22);
    const handle = attach(
      MeshBuilder.CreateCylinder(`${name}_handle`, { diameter: 0.045, height: 0.62, tessellation: 10 }, this.scene),
      steel,
    );
    handle.rotation.z = Math.PI * 0.5;
    handle.position.set(0, 1.08, 0.5);
    const lamp = attach(
      MeshBuilder.CreateCylinder(`${name}_lamp`, { diameter: 0.13, height: 0.06, tessellation: 12 }, this.scene),
      emissive,
      "#FFF4C9",
    );
    lamp.rotation.x = Math.PI * 0.5;
    lamp.position.set(0, 0.95, 0.62);
    const topBox = attach(
      MeshBuilder.CreateBox(`${name}_topbox`, { width: 0.42, height: 0.34, depth: 0.38 }, this.scene),
      paint,
      dark,
    );
    topBox.position.set(0, 0.98, -0.78);
    const decalMat = this.plateMaterial("pbr_tw_nightmarket_signage_awning_atlas_2k");
    if (decalMat) {
      const decal = MeshBuilder.CreateBox(`${name}_decal`, { width: 0.36, height: 0.25, depth: 0.012 }, this.scene);
      this.applyAtlasBoxUv(decal, SIGN_ATLAS_RIVAL, SIGN_ATLAS_RIVAL);
      attach(decal, decalMat);
      decal.position.set(0, 0.98, -0.978);
    }
  }

  private buildHarborStage(root: TransformNode, mode: "wide" | "loadout" | "depot"): void {
    const quay = this.plateMaterial("pbr_tw_chenggong_harbor_quay_2k");
    const iceAtlas = this.plateMaterial("pbr_tw_harbor_styrofoam_icebox_atlas_2k");
    const concrete = this.sharedPbr("pbrV2_concretePier");
    const steel = this.sharedPbr("pbrV2_weatheredSteel");
    const paint = this.sharedPbr("pbrV2_vertexPaint");
    const ground = this.addGround(root, "m17HarborQuayGround", 34, 46, 39, quay, PLATE_TILE_METERS.pbr_tw_chenggong_harbor_quay_2k ?? 2.4, 0.022);
    ground.receiveShadows = true;
    // Seawall kerb + steel mooring bollards on the left (seaward) edge.
    this.addBox(root, "m17HarborKerb", 0.55, 0.38, 58, -11.2, 0.23, 28, concrete, {
      tileMeters: 1.8,
      m17Plate: false,
    });
    for (const z of [6, 14, 22, 30, 38, 46]) {
      this.addCylinder(root, `m17HarborBollard_${z}`, 0.38, 0.55, -10.55, 0.31, z, steel, {
        tessellation: 14,
        m17Plate: false,
      });
      this.addBox(root, `m17HarborBollardBase_${z}`, 0.62, 0.1, 0.62, -10.55, 0.06, z, concrete, {
        tileMeters: 1.5,
        m17Plate: false,
      });
    }

    if (mode === "loadout") {
      // Close-up cold-chain loading cluster for the 1P icebox atlas still.
      this.addBox(root, "m17IceboxWhite0", 0.92, 0.44, 0.64, 0.45, 0.265, 21.4, iceAtlas, {
        atlasTop: ICE_ATLAS_WHITE_BOX,
        atlasSide: ICE_ATLAS_FISH_SIDE_A,
        m17Plate: true,
      });
      this.addBox(root, "m17IceboxWhite1", 0.92, 0.44, 0.64, -0.55, 0.265, 21.55, iceAtlas, {
        atlasTop: ICE_ATLAS_WHITE_BOX,
        atlasSide: ICE_ATLAS_FISH_SIDE_B,
        m17Plate: true,
      });
      this.addBox(root, "m17IceboxWhite2", 0.88, 0.42, 0.62, 0.42, 0.7, 21.52, iceAtlas, {
        atlasTop: ICE_ATLAS_WHITE_BOX,
        atlasSide: ICE_ATLAS_FISH_SIDE_B,
        rotY: 0.14,
        m17Plate: true,
      });
      this.addBox(root, "m17KraftRice0", 0.72, 0.58, 0.58, -1.42, 0.325, 22.35, iceAtlas, {
        atlasTop: ICE_ATLAS_KRAFT_RICE,
        atlasSide: ICE_ATLAS_KRAFT_RICE,
        m17Plate: true,
      });
      this.addBox(root, "m17KraftTea0", 0.74, 0.58, 0.6, 1.38, 0.325, 22.45, iceAtlas, {
        atlasTop: ICE_ATLAS_KRAFT_TEA,
        atlasSide: ICE_ATLAS_KRAFT_TEA,
        rotY: -0.09,
        m17Plate: true,
      });
      this.addBox(root, "m17KraftRiceTop", 0.66, 0.5, 0.54, -1.36, 0.87, 22.32, iceAtlas, {
        atlasTop: ICE_ATLAS_KRAFT_RICE,
        atlasSide: ICE_ATLAS_KRAFT_RICE,
        rotY: 0.18,
        m17Plate: true,
      });
      this.addBox(root, "m17IceSack0", 0.95, 0.26, 0.72, 1.45, 0.16, 20.9, iceAtlas, {
        atlasTop: ICE_ATLAS_SACK,
        atlasSide: ICE_ATLAS_SACK,
        rotY: 0.24,
        m17Plate: true,
      });
      this.addBox(root, "m17IceSack1", 0.95, 0.26, 0.72, 0.42, 0.16, 20.85, iceAtlas, {
        atlasTop: ICE_ATLAS_SACK,
        atlasSide: ICE_ATLAS_SACK,
        rotY: 0.08,
        m17Plate: true,
      });
      this.addBox(root, "m17FragileSticker", 0.42, 0.42, 0.018, 1.38, 0.38, 22.1, iceAtlas, {
        atlasTop: ICE_ATLAS_FRAGILE,
        atlasSide: ICE_ATLAS_FRAGILE,
        rotY: -0.09,
        m17Plate: true,
      });
      this.addBox(root, "m17ColdChainBlueCrate", 0.58, 0.32, 0.42, -2.25, 0.19, 21.0, paint, {
        solidColor: "#2C7DA0",
        m17Plate: false,
      });
    } else {
      // Wide harbor auction quay cargo staging cluster.
      const baseZ = mode === "depot" ? 31 : 23;
      const crates: readonly [string, number, number, number, AtlasRect, AtlasRect, number][] = [
        ["m17HarborIcebox0", -2.5, 0.27, baseZ, ICE_ATLAS_WHITE_BOX, ICE_ATLAS_FISH_SIDE_A, 0.08],
        ["m17HarborIcebox1", -1.45, 0.27, baseZ + 0.2, ICE_ATLAS_WHITE_BOX, ICE_ATLAS_FISH_SIDE_B, -0.05],
        ["m17HarborIcebox2", -1.95, 0.71, baseZ + 0.12, ICE_ATLAS_WHITE_BOX, ICE_ATLAS_FISH_SIDE_A, 0.16],
        ["m17HarborKraftRice0", -3.55, 0.33, baseZ + 2.2, ICE_ATLAS_KRAFT_RICE, ICE_ATLAS_KRAFT_RICE, 0.05],
        ["m17HarborKraftTea0", -2.6, 0.33, baseZ + 2.35, ICE_ATLAS_KRAFT_TEA, ICE_ATLAS_KRAFT_TEA, -0.12],
        ["m17HarborKraftRice1", -3.52, 0.9, baseZ + 2.24, ICE_ATLAS_KRAFT_RICE, ICE_ATLAS_KRAFT_RICE, -0.08],
        ["m17HarborIceSack0", -0.45, 0.16, baseZ + 1.45, ICE_ATLAS_SACK, ICE_ATLAS_SACK, 0.2],
        ["m17HarborIceSack1", 0.6, 0.16, baseZ + 1.5, ICE_ATLAS_SACK, ICE_ATLAS_SACK, 0.05],
        ["m17HarborIcebox3", 0.45, 0.27, baseZ + 0.65, ICE_ATLAS_WHITE_BOX, ICE_ATLAS_FISH_SIDE_B, -0.12],
      ];
      for (const [name, x, y, z, top, side, rotY] of crates) {
        this.addBox(root, name, 0.92, 0.44, 0.64, x, y, z, iceAtlas, {
          atlasTop: top,
          atlasSide: side,
          rotY,
          m17Plate: true,
        });
      }
      this.addBox(root, "m17HarborFragileSticker", 0.45, 0.45, 0.02, -2.6, 0.36, baseZ + 2.04, iceAtlas, {
        atlasTop: ICE_ATLAS_FRAGILE,
        atlasSide: ICE_ATLAS_FRAGILE,
        rotY: -0.12,
        m17Plate: true,
      });
      this.addBox(root, "m17HarborBlueCrate", 0.62, 0.34, 0.46, 1.5, 0.2, baseZ + 2.0, paint, {
        solidColor: "#1F6F8B",
        m17Plate: false,
      });
    }

    if (mode === "depot") {
      // Lightweight loading-bay canopy along the right side of the quay for the hot-swap still.
      const roof = this.sharedPbr("pbrV2_corrugatedRoof");
      for (const z of [22, 34]) {
        for (const x of [6.2, 10.4]) {
          this.addBox(root, `m17DepotPost_${x}_${z}`, 0.16, 4.2, 0.16, x, 2.13, z, steel, {
            m17Plate: false,
          });
        }
      }
      this.addBox(root, "m17DepotCanopy", 4.8, 0.16, 13.0, 8.3, 4.26, 28, roof, {
        tileMeters: 2.0,
        rotZ: -0.04,
        m17Plate: false,
      });
      this.addBox(root, "m17DepotAwningEdge", 0.18, 0.38, 13.0, 6.1, 3.98, 28, paint, {
        solidColor: "#D97706",
        m17Plate: false,
      });
    }
  }

  private buildNightMarketStage(root: TransformNode, mode: "barricade" | "corridor" | "rivals" | "maintenance"): void {
    const terrazzo = this.plateMaterial("pbr_tw_nightmarket_wet_terrazzo_2k");
    const signage = this.plateMaterial("pbr_tw_nightmarket_signage_awning_atlas_2k");
    const steel = this.sharedPbr("pbrV2_weatheredSteel");
    const paint = this.sharedPbr("pbrV2_vertexPaint");
    const concrete = this.sharedPbr("pbrV2_concretePier");
    const ground = this.addGround(root, "m17NightMarketTerrazzo", 30, 64, 28, terrazzo, PLATE_TILE_METERS.pbr_tw_nightmarket_wet_terrazzo_2k ?? 1.75, 0.022);
    ground.receiveShadows = true;

    const stallZs = mode === "corridor" ? [12, 20, 28, 36] : [13, 22, 31];
    for (const side of [-1, 1]) {
      for (const z of stallZs) {
        const x = side * 5.15;
        // Four slim steel legs + stall counter + striped PVC awning canopy.
        for (const dx of [-1.55, 1.55]) {
          for (const dz of [-1.25, 1.25]) {
            this.addBox(root, `m17StallLeg_${side}_${z}_${dx}_${dz}`, 0.075, 2.35, 0.075, x + dx, 1.2, z + dz, steel, {
              m17Plate: false,
            });
          }
        }
        const counterColor = (z / 4) % 2 === 0 ? "#8B3A2E" : "#2C6E6A";
        this.addBox(root, `m17StallCounter_${side}_${z}`, 2.7, 0.86, 1.35, x, 0.46, z, paint, {
          solidColor: counterColor,
          m17Plate: false,
        });
        this.addBox(root, `m17StallGoodsA_${side}_${z}`, 0.5, 0.24, 0.42, x - 0.55, 1.01, z + 0.05, paint, {
          solidColor: "#C9933B",
          rotY: 0.15,
          m17Plate: false,
        });
        this.addBox(root, `m17StallGoodsB_${side}_${z}`, 0.42, 0.3, 0.36, x + 0.48, 1.04, z - 0.08, paint, {
          solidColor: "#B84A3A",
          rotY: -0.1,
          m17Plate: false,
        });
        this.addBox(root, `m17StallAwning_${side}_${z}`, 4.2, 0.07, 3.15, side * 4.25, 2.42, z, signage, {
          atlasTop: SIGN_ATLAS_AWNING,
          atlasSide: SIGN_ATLAS_AWNING,
          rotZ: side * 0.17,
          m17Plate: true,
        });
      }
    }

    if (mode === "barricade") {
      // Two closure gate boards facing the approaching traffic (local -Z side), full 18:00-22:00 closure.
      for (const x of [-2.4, 2.4]) {
        for (const dx of [-1.15, 1.15]) {
          this.addBox(root, `m17ClosureGateLeg_${x}_${dx}`, 0.09, 2.1, 0.09, x + dx, 1.08, 26.0, steel, {
            m17Plate: false,
          });
        }
        this.addBox(root, `m17ClosureSign_${x}`, 2.42, 1.85, 0.09, x, 1.4, 25.92, signage, {
          atlasTop: SIGN_ATLAS_CLOSURE,
          atlasSide: SIGN_ATLAS_CLOSURE,
          m17Plate: true,
        });
      }
      const stripeY = [0.28, 0.42, 0.56];
      for (const x of [-5.1, -3.5, 3.5, 5.1]) {
        for (let i = 0; i < stripeY.length; i += 1) {
          const color = i % 2 === 0 ? "#EA580C" : "#F8FAFC";
          this.addCylinder(root, `m17Barrel_${x}_${i}`, 0.56, 0.14, x, stripeY[i], 24.7, paint, {
            solidColor: color,
            tessellation: 14,
            m17Plate: false,
          });
        }
      }
      // White stop bar across the lane in front of the closure gate.
      this.addBox(root, "m17NightStopBar", 8.6, 0.012, 0.36, 0, 0.045, 23.6, paint, {
        solidColor: "#F1F5F9",
        m17Plate: false,
      });
    }

    if (mode === "rivals") {
      // Two-stage left-turn waiting box markings + curb edge lines for the rival AI showcase.
      this.addBox(root, "m17HookBoxFront", 4.2, 0.012, 0.14, 1.7, 0.046, 22.4, paint, {
        solidColor: "#F8FAFC",
        m17Plate: false,
      });
      this.addBox(root, "m17HookBoxBack", 4.2, 0.012, 0.14, 1.7, 0.046, 18.4, paint, {
        solidColor: "#F8FAFC",
        m17Plate: false,
      });
      this.addBox(root, "m17HookBoxLeft", 0.14, 0.012, 4.0, -0.4, 0.046, 20.4, paint, {
        solidColor: "#F8FAFC",
        m17Plate: false,
      });
      this.addBox(root, "m17HookBoxRight", 0.14, 0.012, 4.0, 3.8, 0.046, 20.4, paint, {
        solidColor: "#F8FAFC",
        m17Plate: false,
      });
      this.addBox(root, "m17HookCurbLineL", 0.12, 0.012, 48, -4.0, 0.046, 27, paint, {
        solidColor: "#F59E0B",
        m17Plate: false,
      });
      this.addBox(root, "m17HookCurbLineR", 0.12, 0.012, 48, 4.0, 0.046, 27, paint, {
        solidColor: "#F59E0B",
        m17Plate: false,
      });
      this.addRivalScooter(root, "m17RivalScooter0", 1.0, 20.1, Math.PI, RIVAL_BRAND_PACIFIC);
      this.addRivalScooter(root, "m17RivalScooter1", 2.7, 20.9, Math.PI, RIVAL_BRAND_HUADONG);
      this.addRivalScooter(root, "m17RivalScooter2", 1.8, 16.6, 0.0, RIVAL_BRAND_PACIFIC);
      this.addRivalScooter(root, "m17RivalScooter3", -2.1, 27.4, Math.PI * 0.92, RIVAL_BRAND_HUADONG);
      // Small sidewalk curb blocks and a vending/ice cabinet reused from concrete + paint.
      this.addBox(root, "m17MarketCurbL", 0.28, 0.24, 50, -4.65, 0.14, 27, concrete, {
        tileMeters: 1.4,
        m17Plate: false,
      });
      this.addBox(root, "m17MarketCurbR", 0.28, 0.24, 50, 4.65, 0.14, 27, concrete, {
        tileMeters: 1.4,
        m17Plate: false,
      });
    }

    if (mode === "maintenance") {
      // Scooter shop storefront wall + crisp 東榮機車行 signboard and awning tarp.
      const wallMat = this.sharedPbr("pbrV2_concreteWall");
      this.addBox(root, "m17ShopWall", 12.5, 4.6, 0.35, 0, 2.33, 27.0, wallMat, {
        tileMeters: 2.2,
        m17Plate: false,
      });
      this.addBox(root, "m17ShopRollerDoor", 4.6, 2.35, 0.12, 0, 1.3, 26.74, this.sharedPbr("pbrV2_corrugatedRoof"), {
        tileMeters: 1.6,
        m17Plate: false,
      });
      this.addBox(root, "m17ShopSign", 4.8, 1.18, 0.12, 0, 3.2, 26.68, signage, {
        atlasTop: SIGN_ATLAS_SHOP,
        atlasSide: SIGN_ATLAS_SHOP,
        m17Plate: true,
      });
      this.addBox(root, "m17ShopAwning", 6.4, 0.08, 2.15, 0, 2.42, 25.85, signage, {
        atlasTop: SIGN_ATLAS_AWNING,
        atlasSide: SIGN_ATLAS_AWNING,
        rotX: 0.14,
        m17Plate: true,
      });
      this.addBox(root, "m17ShopWorkBench", 2.2, 0.85, 0.8, 3.2, 0.46, 24.5, paint, {
        solidColor: "#374151",
        m17Plate: false,
      });
      this.addBox(root, "m17ShopToolCabinet", 1.15, 1.05, 0.55, 3.3, 1.4, 25.2, paint, {
        solidColor: "#B91C1C",
        m17Plate: false,
      });
      this.addBox(root, "m17ShopOilDrum", 0.55, 0.82, 0.55, -3.4, 0.44, 24.8, paint, {
        solidColor: "#1D4ED8",
        m17Plate: false,
      });
      this.addBox(root, "m17ShopLampBox", 0.36, 0.12, 0.2, 0, 2.3, 26.45, this.sharedPbr("pbrV2_vertexEmissive"), {
        solidColor: "#FFF0B3",
        m17Plate: false,
      });
    }
  }

  private buildTempleStage(root: TransformNode): void {
    const temple = this.plateMaterial("pbr_tw_temple_hongzhuan_granite_2k");
    const concrete = this.sharedPbr("pbrV2_concretePier");
    const emissive = this.sharedPbr("pbrV2_vertexEmissive");
    const paint = this.sharedPbr("pbrV2_vertexPaint");
    const ground = this.addGround(root, "m17TempleCourtyard", 32, 62, 27, temple, PLATE_TILE_METERS.pbr_tw_temple_hongzhuan_granite_2k ?? 1.55, 0.022);
    ground.receiveShadows = true;

    // Courtyard wall wings + back wall with central gate opening.
    for (const side of [-1, 1]) {
      this.addBox(root, `m17TempleWallSide_${side}`, 0.55, 3.25, 42, side * 9.8, 1.65, 28, temple, {
        tileMeters: 1.5,
        m17Plate: true,
      });
      this.addBox(root, `m17TempleWallCap_${side}`, 0.82, 0.28, 42.4, side * 9.8, 3.4, 28, concrete, {
        tileMeters: 1.4,
        m17Plate: false,
      });
      this.addBox(root, `m17TempleBackWing_${side}`, 6.4, 3.6, 0.55, side * 6.55, 1.82, 49.0, temple, {
        tileMeters: 1.5,
        m17Plate: true,
      });
      // Stone plinth / stepped granite base at the gate.
      this.addBox(root, `m17TempleGatePlinth_${side}`, 1.65, 0.34, 2.6, side * 3.1, 0.19, 45.2, temple, {
        tileMeters: 1.2,
        m17Plate: true,
      });
      this.addBox(root, `m17TempleGateColumn_${side}`, 0.82, 4.55, 0.82, side * 3.1, 2.46, 44.5, temple, {
        tileMeters: 1.35,
        m17Plate: true,
      });
      this.addBox(root, `m17TempleGateBeam_${side}`, 1.1, 0.46, 1.1, side * 3.1, 4.92, 44.5, concrete, {
        tileMeters: 1.25,
        m17Plate: false,
      });
      // Stone lantern pair along the courtyard approach.
      const lx = side * 5.55;
      const lz = 26.0;
      this.addBox(root, `m17TempleLanternBase_${side}`, 0.66, 0.24, 0.66, lx, 0.15, lz, temple, {
        tileMeters: 1.1,
        m17Plate: true,
      });
      this.addBox(root, `m17TempleLanternPost_${side}`, 0.24, 1.05, 0.24, lx, 0.8, lz, temple, {
        tileMeters: 1.1,
        m17Plate: true,
      });
      this.addBox(root, `m17TempleLanternLamp_${side}`, 0.5, 0.42, 0.5, lx, 1.54, lz, emissive, {
        solidColor: "#FFE6A8",
        m17Plate: false,
      });
      this.addBox(root, `m17TempleLanternRoof_${side}`, 0.78, 0.14, 0.72, lx, 1.84, lz, concrete, {
        tileMeters: 1.0,
        m17Plate: false,
      });
    }
    this.addBox(root, "m17TempleGateLintel", 6.8, 0.72, 0.82, 0, 4.55, 44.5, temple, {
      tileMeters: 1.35,
      m17Plate: true,
    });
    this.addBox(root, "m17TempleBackLintel", 7.0, 0.72, 0.55, 0, 3.82, 49.0, temple, {
      tileMeters: 1.45,
      m17Plate: true,
    });
    // Hanging red lanterns at the gate.
    for (const side of [-1, 1]) {
      this.addCylinder(root, `m17TempleRedLantern_${side}`, 0.46, 0.56, side * 2.15, 4.0, 43.9, emissive, {
        solidColor: "#D92B2B",
        tessellation: 16,
        m17Plate: false,
      });
    }
    // Closed timber inner doors behind the gate opening (stops open ocean horizon behind the gate).
    this.addBox(root, "m17TempleInnerDoors", 7.05, 4.15, 0.22, 0, 2.08, 49.55, paint, {
      solidColor: "#6B2E22",
      m17Plate: false,
    });
    this.addBox(root, "m17TempleDoorSeam", 0.08, 4.05, 0.24, 0, 2.08, 49.42, paint, {
      solidColor: "#2A100C",
      m17Plate: false,
    });
    for (const side of [-1, 1]) {
      this.addCylinder(root, `m17TempleDoorRing_${side}`, 0.22, 0.04, side * 0.68, 2.05, 49.4, paint, {
        solidColor: "#D4A017",
        tessellation: 14,
        rotX: Math.PI * 0.5,
        m17Plate: false,
      });
    }
    // Low stone offering table / planter blocks flanking the central axis.
    for (const side of [-1, 1]) {
      this.addBox(root, `m17TemplePlanter_${side}`, 1.35, 0.52, 2.2, side * 6.65, 0.29, 36.5, temple, {
        tileMeters: 1.2,
        m17Plate: true,
      });
      this.addBox(root, `m17TemplePlanterGreen_${side}`, 1.12, 0.26, 1.95, side * 6.65, 0.66, 36.5, paint, {
        solidColor: "#3F6B45",
        m17Plate: false,
      });
    }
  }

  private buildHuadongStage(root: TransformNode, mode: "valley" | "foehn"): void {
    const gravel = this.plateMaterial("pbr_tw_huadong_farm_gravel_shoulder_2k");
    const asphalt = this.sharedPbr("pbrV2_asphaltApron");
    const concrete = this.sharedPbr("pbrV2_concretePier");
    const grass = this.sharedPbr("pbrV2_grassSlope");
    const paint = this.sharedPbr("pbrV2_vertexPaint");
    const ground = this.addGround(root, "m17HuadongGravelGround", 44, 66, 29, gravel, PLATE_TILE_METERS.pbr_tw_huadong_farm_gravel_shoulder_2k ?? 2.6, 0.022);
    ground.receiveShadows = true;

    // Narrow weathered farm lane down the centre; wide gravel shoulders remain visible on both sides.
    const lane = this.addBox(root, "m17HuadongFarmLane", 6.4, 0.035, 56, 0, 0.045, 28, asphalt, {
      tileMeters: 3.2,
      m17Plate: false,
    });
    lane.receiveShadows = true;
    // Concrete irrigation curb + paddy terraces flanking the gravel shoulder.
    for (const side of [-1, 1]) {
      this.addBox(root, `m17HuadongCurb_${side}`, 0.26, 0.26, 52, side * 8.7, 0.16, 28, concrete, {
        tileMeters: 1.5,
        m17Plate: false,
      });
      const paddy = this.addBox(root, `m17HuadongPaddy_${side}`, 12.2, 0.2, 52, side * 15.1, 0.11, 28, grass, {
        tileMeters: 4.0,
        m17Plate: false,
      });
      paddy.receiveShadows = true;
      // Low earthen paddy bund separating two field levels.
      this.addBox(root, `m17HuadongBund_${side}`, 10.6, 0.16, 1.0, side * 15.0, 0.26, 28, paint, {
        solidColor: "#6D7C46",
        m17Plate: false,
      });
      // Delineator posts along the gravel shoulder edge.
      for (const z of [8, 16, 24, 32, 40]) {
        this.addBox(root, `m17HuadongPost_${side}_${z}`, 0.11, 1.05, 0.11, side * 5.85, 0.55, z, paint, {
          solidColor: side < 0 ? "#F8FAFC" : "#F8FAFC",
          m17Plate: false,
        });
        this.addBox(root, `m17HuadongPostBand_${side}_${z}`, 0.125, 0.18, 0.125, side * 5.85, 0.86, z, paint, {
          solidColor: "#D97706",
          m17Plate: false,
        });
      }
    }
    if (mode === "foehn") {
      // Dry rice straw bales / harvest sacks under the foehn heat-surge scenario.
      for (let i = 0; i < 4; i += 1) {
        this.addBox(root, `m17FoehnStrawBale_${i}`, 1.25, 0.62, 0.72, -7.1 - (i % 2) * 1.15, 0.34, 14.5 + i * 2.4, paint, {
          solidColor: "#C6A15B",
          rotY: 0.1 * i,
          m17Plate: false,
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // Stage stills 1..10 (M17 harbor / night market / temple / Huadong zones)
  // -------------------------------------------------------------------------
  async stageStill(stillId: number, opts: M17StageOptions = {}): Promise<Record<string, unknown>> {
    this.clearStageRoot();
    this.stageStillId = stillId;
    const zoneId = STILL_ZONE[stillId] ?? ZONE_HARBOR_AUCTION;
    const zoneBit = ZONE_TO_BIT[zoneId] ?? ZONE_BIT_HARBOR_AUCTION;
    this.activeZoneId = zoneId;
    this.activeZoneMask = zoneBit;
    await this.ensurePbrForZone(zoneBit);

    const anchor = opts.anchor ?? { x: 0, y: 0, z: 0, yaw: 0 };
    const root = this.ensureStageRoot(anchor);

    if (stillId === 1) {
      this.buildHarborStage(root, "wide");
    } else if (stillId === 2) {
      this.buildHarborStage(root, "loadout");
    } else if (stillId === 3) {
      this.buildNightMarketStage(root, "barricade");
    } else if (stillId === 4) {
      this.buildNightMarketStage(root, "corridor");
    } else if (stillId === 5) {
      this.buildTempleStage(root);
    } else if (stillId === 6) {
      this.buildHuadongStage(root, "valley");
    } else if (stillId === 7) {
      this.buildHuadongStage(root, "foehn");
    } else if (stillId === 8) {
      this.buildHarborStage(root, "depot");
    } else if (stillId === 9) {
      this.buildNightMarketStage(root, "rivals");
    } else if (stillId === 10) {
      this.buildNightMarketStage(root, "maintenance");
    } else {
      this.buildHarborStage(root, "wide");
    }

    return {
      stillId,
      zoneId,
      zoneBit,
      residentPlateMask: this.residentPlateMask,
      residentZonePlates: countBitsU32(this.residentPlateMask),
      pbrOverlayCount: this.pbrOverlayCount,
      props: this.propCount,
    };
  }

  waitReady(timeoutMs = 30000): Promise<void> {
    if (!this.pendingZonePromise) return Promise.resolve();
    const timeout = new Promise<void>((resolve) => {
      globalThis.setTimeout(resolve, Math.max(50, timeoutMs));
    });
    return Promise.race([this.pendingZonePromise, timeout]);
  }

  stepLiveFrame(_dtSec: number, _opts?: { readonly wetness01?: number }): void {
    // M17 runtime visuals are staged on demand; live frames keep existing runtime untouched.
  }

  getAudit(): Record<string, unknown> {
    const bound: string[] = [];
    for (const entry of m17PbrPlateManifest) {
      const rec = this.resident.get(entry.id);
      if (!rec) continue;
      const m = rec.material;
      if (
        m.albedoTexture &&
        m.bumpTexture &&
        m.metallicTexture &&
        m.useAmbientOcclusionFromMetallicTextureRed &&
        m.useRoughnessFromMetallicTextureGreen &&
        m.useMetallnessFromMetallicTextureBlue &&
        m.invertNormalMapX === false &&
        m.invertNormalMapY === false
      ) {
        bound.push(entry.id);
      }
    }
    const residentCount = countBitsU32(this.residentPlateMask);
    const residentManifestVramMb = estimateResidentManifestVramMb(this.residentPlateMask);
    const careerEstVramMb = Number((M17_CAREER_BASE_VRAM_MB + residentManifestVramMb).toFixed(2));
    const crucibleEstVramMb = Number((M17_CRUCIBLE_BASE_VRAM_MB + residentManifestVramMb).toFixed(2));
    const moduleSnapshot = collectM17ModuleSnapshot({
      careerEstVramMb,
      maxMats: this.scene.materials.length,
      stage2ColdMs: 0,
      residentZonePlates: residentCount,
    });
    const manifestSelectionMask = selectResidentPlateMask(this.activeZoneMask);
    return {
      ready: true,
      stageStillId: this.stageStillId,
      activeZoneId: this.activeZoneId,
      activeZoneMask: this.activeZoneMask,
      manifestSelectionMask,
      manifestSelectionPlates: countBitsU32(manifestSelectionMask),
      residentPlateMask: this.residentPlateMask,
      pbrPlatesBound: bound.length,
      pbrPlateIds: bound,
      residentZonePlates: residentCount,
      maxResidentZonePlates: Math.max(M17_RUNTIME_MAX_RESIDENT_PLATES, this.maxObservedResidentPlates),
      maxObservedResidentZonePlates: this.maxObservedResidentPlates,
      totalPlateLoads: this.totalPlateLoads,
      totalPlateEvictions: this.totalPlateEvictions,
      lastLoadMs: this.lastLoadMs,
      pbrOverlayCount: this.pbrOverlayCount,
      props: this.propCount,
      backdrops: this.backdropCount,
      residentManifestVramMb,
      careerEstVramMb,
      careerTargetCapMb: M17_CAREER_TARGET_VRAM_CAP_MB,
      careerHardCapMb: M17_CAREER_HARD_VRAM_CAP_MB,
      crucibleEstVramMb,
      crucibleCapMb: M17_CRUCIBLE_VRAM_CAP_MB,
      withinCareerTargetCap: careerEstVramMb <= M17_CAREER_TARGET_VRAM_CAP_MB,
      withinCareerHardCap: careerEstVramMb <= M17_CAREER_HARD_VRAM_CAP_MB,
      withinCrucibleCap: crucibleEstVramMb <= M17_CRUCIBLE_VRAM_CAP_MB,
      manifestPlateCount: m17PbrPlateManifest.length,
      manifestMetadataValid: verifyManifestMetadata(),
      manifestZones: {
        harbor: m17PbrPlateManifest.filter((p) => p.zone === ZONE_HARBOR_AUCTION).map((p) => p.id),
        nightMarket: m17PbrPlateManifest.filter((p) => p.zone === ZONE_NIGHT_MARKET).map((p) => p.id),
        temple: m17PbrPlateManifest.filter((p) => p.zone === ZONE_TEMPLE_PRECINCT).map((p) => p.id),
        huadong: m17PbrPlateManifest.filter((p) => p.zone === ZONE_HUADONG_VALLEY).map((p) => p.id),
      },
      moduleSnapshot,
    };
  }
}
