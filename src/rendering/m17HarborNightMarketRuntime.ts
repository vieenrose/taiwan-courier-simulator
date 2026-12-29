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
  Color4,
  DynamicTexture,
  Material,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Scene,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
  VertexBuffer,
} from "@babylonjs/core";
import { resolveAssetUrl } from "../engine/assetManager";
import { GlbAssetLibrary } from "../assets/glbAssetLibrary";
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
  METRIC_BRAKE_PAD_MM,
  METRIC_CVT_HEALTH,
  METRIC_FUEL_LITERS,
  METRIC_LINER_INTEGRITY,
  METRIC_ODOMETER_KM,
  METRIC_REAR_TREAD_MM,
  METRIC_THERMAL_RETENTION,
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

// M17 Career/Crucible VRAM accounting baselines inherited from M16 gold master (-5.0 MB from M16 512px ORM repack in WP18.2).
export const M17_CAREER_BASE_VRAM_MB = 351.7 as const;
export const M17_CAREER_TARGET_VRAM_CAP_MB = 365.0 as const;
export const M17_CAREER_HARD_VRAM_CAP_MB = 384.0 as const;
export const M17_CRUCIBLE_BASE_VRAM_MB = 231.1 as const;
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

// Normalized top-left atlas panel rectangles measured from the real Nano Banana 3 atlases.
// Every panel is inset by a full 2% margin inside its dark gutter to prevent any UV bleed.
const ICE_ATLAS_WHITE_BOX: AtlasRect = [0.068, 0.069, 0.468, 0.374];
const ICE_ATLAS_FISH_SIDE_A: AtlasRect = [0.532, 0.070, 0.931, 0.192];
const ICE_ATLAS_FISH_SIDE_B: AtlasRect = [0.532, 0.250, 0.931, 0.374];
const ICE_ATLAS_KRAFT_RICE: AtlasRect = [0.069, 0.438, 0.469, 0.644];
const ICE_ATLAS_KRAFT_TEA: AtlasRect = [0.532, 0.438, 0.930, 0.644];
const ICE_ATLAS_FRAGILE: AtlasRect = [0.069, 0.711, 0.238, 0.931];
const ICE_ATLAS_SACK: AtlasRect = [0.471, 0.711, 0.931, 0.931];

const SIGN_ATLAS_AWNING: AtlasRect = [0.044, 0.044, 0.586, 0.662];
const SIGN_ATLAS_CLOSURE: AtlasRect = [0.651, 0.044, 0.956, 0.544];
const SIGN_ATLAS_SHOP: AtlasRect = [0.044, 0.727, 0.586, 0.955];
const SIGN_ATLAS_RIVAL: AtlasRect = [0.651, 0.610, 0.956, 0.957];

// Dynamic M17 auxiliary atlas rectangles (sign atlas / stencil atlas / rival vest atlas).
const SIGN_PANEL_PLAQUE: AtlasRect = [0.02, 0.02, 0.48, 0.20];
const SIGN_PANEL_DEPOT: AtlasRect = [0.52, 0.02, 0.98, 0.16];
const SIGN_PANEL_BARRICADE: AtlasRect = [0.02, 0.58, 0.98, 0.68];
const SIGN_BANNER_PANELS: readonly AtlasRect[] = [
  [0.02, 0.24, 0.32, 0.36],
  [0.34, 0.24, 0.64, 0.36],
  [0.66, 0.24, 0.96, 0.36],
  [0.02, 0.40, 0.32, 0.52],
  [0.34, 0.40, 0.64, 0.52],
  [0.66, 0.40, 0.96, 0.52],
];
const STENCIL_PANEL_TURNBOX: AtlasRect = [0.0, 0.0, 0.5, 0.25];
const STENCIL_PANEL_T2B: AtlasRect = [0.5, 0.0, 1.0, 0.12];
const STENCIL_PANEL_T0: AtlasRect = [0.5, 0.12, 1.0, 0.24];
const STENCIL_PANEL_TWOSTAGE_SIGN: AtlasRect = [0.0, 0.25, 0.5, 0.75];
const VEST_PANEL_PACIFIC: AtlasRect = [0.02, 0.04, 0.48, 0.96];
const VEST_PANEL_HUADONG: AtlasRect = [0.52, 0.04, 0.98, 0.96];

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
  private readonly stageHandles: { dispose(): void }[] = [];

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
      // Slightly wetter rain-slicked terrazzo (lower roughness + subtle clear-coat sheen).
      mat.roughness = 0.62;
      mat.environmentIntensity = 1.08;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 0.3;
      mat.clearCoat.roughness = 0.18;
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

  private getM16AsphaltMaterial(): PBRMaterial | null {
    let direct = this.scene.getMaterialByName("mat_m16_tai9_weathered_asphalt");
    if (!(direct instanceof PBRMaterial)) {
      direct = this.scene.getMaterialByName("mat_m16_tai9_weathered_asphalt_2k");
    }
    if (!(direct instanceof PBRMaterial)) return null;
    // M17 rural/intersection road grade: dark matte weathered basalt asphalt (~0.9 roughness), not glossy M16 show-car sheen.
    direct.albedoColor = new Color3(0.48, 0.49, 0.51);
    direct.metallic = 0.0;
    direct.roughness = 0.96;
    direct.useRoughnessFromMetallicTextureGreen = false;
    direct.useMetallnessFromMetallicTextureBlue = false;
    direct.environmentIntensity = 0.24;
    direct.directIntensity = 1.08;
    if (direct.bumpTexture) direct.bumpTexture.level = 1.35;
    return direct;
  }

  public evictAllPlates(): number {
    const ids = [...this.resident.keys()];
    for (const id of ids) {
      this.disposePlate(id);
    }
    this.residentPlateMask = 0;
    return ids.length;
  }

  private getM16DarkTrimMat(): PBRMaterial {
    const direct = this.scene.getMaterialByName("m16_scooterDarkTrimMat");
    if (direct instanceof PBRMaterial) return direct;
    return this.sharedPbr("pbrV2_weatheredSteel");
  }

  private makeDynamicTexture(
    name: string,
    w: number,
    h: number,
    draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
    hasAlpha = false,
  ): DynamicTexture {
    const tex = new DynamicTexture(name, { width: w, height: h }, this.scene, true, Texture.TRILINEAR_SAMPLINGMODE, undefined, false);
    tex.hasAlpha = hasAlpha;
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    if (hasAlpha) ctx.clearRect(0, 0, w, h);
    draw(ctx, w, h);
    tex.update(true);
    // Canvas-backed DynamicTextures sample with an inverted Y axis relative to our top-left
    // atlas rectangle convention; flip sampling so text/quadrant rects render upright.
    tex.vScale = -1;
    tex.vOffset = 1;
    return tex;
  }

  private getBrickWallMat(): PBRMaterial {
    const existing = this.scene.getMaterialByName("m17_brickWallMat");
    if (existing instanceof PBRMaterial) return existing;
    const tex = this.makeDynamicTexture("m17_brickWallTex", 512, 512, (ctx, w, h) => {
      ctx.fillStyle = "#9D9488";
      ctx.fillRect(0, 0, w, h);
      const rows = 12;
      const cols = 6;
      const bh = h / rows;
      const bw = w / cols;
      let seed = 0x17b21c;
      const rnd = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      for (let r = 0; r < rows; r += 1) {
        const off = r % 2 === 0 ? 0 : bw * 0.5;
        for (let c = -1; c <= cols; c += 1) {
          const x = c * bw + off;
          const y = r * bh;
          const shade = Math.floor(126 + rnd() * 38);
          ctx.fillStyle = `rgb(${shade + 52},${shade - 4},${shade - 28})`;
          ctx.fillRect(x + 3, y + 3, bw - 6, bh - 6);
          ctx.fillStyle = "rgba(255,225,190,0.14)";
          ctx.fillRect(x + 5, y + 4, bw - 10, 3);
          ctx.fillStyle = "rgba(45,22,18,0.16)";
          ctx.fillRect(x + 5, y + bh - 8, bw - 10, 4);
        }
      }
      for (let i = 0; i < 900; i += 1) {
        ctx.fillStyle = rnd() > 0.5 ? "rgba(255,235,210,0.08)" : "rgba(40,22,18,0.10)";
        ctx.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 3, 1 + rnd() * 2);
      }
    });
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    const mat = new PBRMaterial("m17_brickWallMat", this.scene);
    mat.albedoTexture = tex;
    mat.albedoColor = new Color3(0.94, 0.9, 0.86);
    mat.roughness = 0.84;
    mat.metallic = 0.0;
    mat.environmentIntensity = 0.78;
    mat.directIntensity = 1.1;
    mat.maxSimultaneousLights = 4;
    return mat;
  }

  private getTempleRoofMat(): PBRMaterial {
    const existing = this.scene.getMaterialByName("m17_templeRoofMat");
    if (existing instanceof PBRMaterial) return existing;
    const tex = this.makeDynamicTexture("m17_templeRoofTex", 512, 512, (ctx, w, h) => {
      ctx.fillStyle = "#2E1712";
      ctx.fillRect(0, 0, w, h);
      const rows = 8;
      const cols = 10;
      const th = h / rows;
      const tw = w / cols;
      let seed = 0x1716a0;
      const rnd = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      for (let r = 0; r < rows; r += 1) {
        const off = r % 2 === 0 ? 0 : tw * 0.5;
        for (let c = -1; c <= cols; c += 1) {
          const x = c * tw + off;
          const y = r * th;
          const g = ctx.createLinearGradient(x, 0, x + tw, 0);
          g.addColorStop(0.0, "#6E2D1D");
          g.addColorStop(0.32, "#B95D35");
          g.addColorStop(0.55, "#D57E44");
          g.addColorStop(0.78, "#9B4426");
          g.addColorStop(1.0, "#4B1D15");
          ctx.fillStyle = g;
          ctx.fillRect(x + 1, y + 2, tw - 2, th - 4);
          ctx.fillStyle = "rgba(255,205,140,0.22)";
          ctx.fillRect(x + tw * 0.25, y + 5, tw * 0.16, th - 10);
          const m = Math.floor(60 + rnd() * 20);
          ctx.fillStyle = `rgb(${m + 60},${m + 12},${m - 4})`;
          ctx.fillRect(x, y + th - 4, tw, 4);
        }
      }
    });
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    const mat = new PBRMaterial("m17_templeRoofMat", this.scene);
    mat.albedoTexture = tex;
    mat.albedoColor = new Color3(0.95, 0.9, 0.82);
    mat.roughness = 0.36;
    mat.metallic = 0.06;
    mat.environmentIntensity = 1.15;
    mat.directIntensity = 1.25;
    mat.maxSimultaneousLights = 4;
    return mat;
  }

  private getTempleDoorMat(): PBRMaterial {
    const existing = this.scene.getMaterialByName("m17_templeDoorMat");
    if (existing instanceof PBRMaterial) return existing;
    const tex = this.makeDynamicTexture("m17_templeDoorTex", 512, 512, (ctx, w, h) => {
      ctx.fillStyle = "#3E0E0A";
      ctx.fillRect(0, 0, w, h);
      const planks = 5;
      const pw = w / planks;
      for (let i = 0; i < planks; i += 1) {
        const g = ctx.createLinearGradient(i * pw, 0, (i + 1) * pw, 0);
        g.addColorStop(0, "#6D1B13");
        g.addColorStop(0.5, "#8E281B");
        g.addColorStop(1, "#5A130D");
        ctx.fillStyle = g;
        ctx.fillRect(i * pw + 2, 0, pw - 4, h);
        ctx.strokeStyle = "rgba(40,8,4,0.5)";
        ctx.lineWidth = 2;
        for (let k = 0; k < 6; k += 1) {
          const gx = i * pw + 8 + ((k * 73 + i * 31) % (pw - 16));
          ctx.beginPath();
          ctx.moveTo(gx, 0);
          ctx.bezierCurveTo(gx + 7, h * 0.3, gx - 6, h * 0.7, gx + 2, h);
          ctx.stroke();
        }
      }
      // Horizontal timber rails
      for (const y of [40, 250, 460]) {
        ctx.fillStyle = "rgba(50,10,6,0.55)";
        ctx.fillRect(0, y, w, 18);
        ctx.fillStyle = "rgba(215,125,75,0.16)";
        ctx.fillRect(0, y + 2, w, 3);
      }
      // Brass door studs (門釘) 5 x 5 grid with specular highlight
      const cols = 5;
      const rows = 5;
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          const cx = ((c + 0.5) / cols) * w;
          const cy = 72 + (r / (rows - 1)) * (h - 144);
          const rad = 15;
          const gr = ctx.createRadialGradient(cx - 5, cy - 5, 2, cx, cy, rad);
          gr.addColorStop(0, "#FFE49A");
          gr.addColorStop(0.42, "#D6A33C");
          gr.addColorStop(0.82, "#8A5C18");
          gr.addColorStop(1, "rgba(40,22,6,0.9)");
          ctx.fillStyle = gr;
          ctx.beginPath();
          ctx.arc(cx, cy, rad, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // Central brass ring handle on one leaf
      ctx.strokeStyle = "#D9A947";
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.arc(w * 0.5, h * 0.5, 46, 0.15 * Math.PI, 1.15 * Math.PI);
      ctx.stroke();
      ctx.fillStyle = "#8E5F1D";
      ctx.beginPath();
      ctx.arc(w * 0.5, h * 0.44, 17, 0, Math.PI * 2);
      ctx.fill();
    });
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    const mat = new PBRMaterial("m17_templeDoorMat", this.scene);
    mat.albedoTexture = tex;
    mat.albedoColor = new Color3(1, 1, 1);
    mat.roughness = 0.46;
    mat.metallic = 0.18;
    mat.environmentIntensity = 1.05;
    mat.directIntensity = 1.15;
    mat.bumpTexture = null;
    mat.maxSimultaneousLights = 4;
    return mat;
  }

  private getBronzeMat(): PBRMaterial {
    const existing = this.scene.getMaterialByName("m17_bronzeMat");
    if (existing instanceof PBRMaterial) return existing;
    const mat = new PBRMaterial("m17_bronzeMat", this.scene);
    mat.albedoColor = new Color3(0.48, 0.34, 0.145);
    mat.metallic = 0.8;
    mat.roughness = 0.38;
    mat.environmentIntensity = 1.18;
    mat.directIntensity = 1.2;
    mat.maxSimultaneousLights = 4;
    return mat;
  }

  private getStallWoodMat(): PBRMaterial {
    const existing = this.scene.getMaterialByName("m17_stallWoodMat");
    if (existing instanceof PBRMaterial) return existing;
    const tex = this.makeDynamicTexture("m17_stallWoodTex", 256, 256, (ctx, w, h) => {
      ctx.fillStyle = "#5E3B22";
      ctx.fillRect(0, 0, w, h);
      const rows = 4;
      const bh = h / rows;
      let seed = 0x51a110;
      const rnd = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      for (let r = 0; r < rows; r += 1) {
        const y = r * bh;
        const base = 86 + Math.floor(rnd() * 38);
        ctx.fillStyle = `rgb(${base + 36},${base - 8},${base - 42})`;
        ctx.fillRect(0, y + 2, w, bh - 4);
        ctx.fillStyle = "rgba(35,18,8,0.32)";
        ctx.fillRect(0, y, w, 3);
        for (let k = 0; k < 12; k += 1) {
          const gy = y + 6 + rnd() * (bh - 12);
          ctx.strokeStyle = `rgba(${rnd() > 0.5 ? "245,205,160" : "35,18,8"},${(0.08 + rnd() * 0.14).toFixed(2)})`;
          ctx.lineWidth = 1 + rnd() * 1.5;
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.bezierCurveTo(w * 0.3, gy + (rnd() - 0.5) * 8, w * 0.7, gy + (rnd() - 0.5) * 8, w, gy);
          ctx.stroke();
        }
      }
    });
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    const mat = new PBRMaterial("m17_stallWoodMat", this.scene);
    mat.albedoTexture = tex;
    mat.albedoColor = new Color3(0.92, 0.88, 0.82);
    mat.roughness = 0.72;
    mat.metallic = 0.0;
    mat.environmentIntensity = 0.85;
    mat.directIntensity = 1.1;
    mat.maxSimultaneousLights = 4;
    return mat;
  }

  private getTireRubberMat(): PBRMaterial {
    const existing = this.scene.getMaterialByName("m17_tireRubberMat");
    if (existing instanceof PBRMaterial) return existing;
    const albedo = this.makeDynamicTexture("m17_tireRubberAlbedoTex", 256, 256, (ctx, w, h) => {
      ctx.fillStyle = "#2A2C30";
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 32) {
        ctx.fillStyle = "#17191D";
        ctx.fillRect(0, y, w, 9);
        ctx.fillStyle = "#3B3E44";
        ctx.fillRect(0, y + 11, w, 4);
        ctx.fillStyle = "#202226";
        ctx.fillRect(0, y + 19, w, 5);
      }
      for (let x = 0; x < w; x += 32) {
        ctx.fillStyle = "#131519";
        ctx.fillRect(x, 0, 6, h);
        ctx.fillStyle = "rgba(128,134,142,0.28)";
        ctx.fillRect(x + 22, 0, 3, h);
      }
      ctx.fillStyle = "rgba(160,166,174,0.30)";
      ctx.fillRect(0, 96, w, 4);
      ctx.fillRect(0, 158, w, 4);
      for (let i = 0; i < 500; i += 1) {
        ctx.fillStyle = "rgba(190,194,200,0.10)";
        ctx.fillRect((i * 97) % w, (i * 53) % h, 2, 1);
      }
    });
    albedo.wrapU = Texture.WRAP_ADDRESSMODE;
    albedo.wrapV = Texture.WRAP_ADDRESSMODE;
    const normal = this.makeDynamicTexture("m17_tireRubberNormalTex", 256, 256, (ctx, w, h) => {
      ctx.fillStyle = "#8080ff";
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 32) {
        ctx.fillStyle = "#8080ff";
        ctx.fillRect(0, y, w, 9);
        ctx.fillStyle = "#60a0ff";
        ctx.fillRect(0, y - 1, w, 3);
        ctx.fillStyle = "#a060ff";
        ctx.fillRect(0, y + 10, w, 3);
      }
      for (let x = 0; x < w; x += 32) {
        ctx.fillStyle = "#8880ff";
        ctx.fillRect(x, 0, 4, h);
        ctx.fillStyle = "#7880ff";
        ctx.fillRect(x + 26, 0, 4, h);
      }
    });
    normal.wrapU = Texture.WRAP_ADDRESSMODE;
    normal.wrapV = Texture.WRAP_ADDRESSMODE;
    const mat = new PBRMaterial("m17_tireRubberMat", this.scene);
    mat.albedoTexture = albedo;
    mat.bumpTexture = normal;
    mat.albedoColor = new Color3(0.95, 0.95, 0.95);
    mat.metallic = 0.0;
    mat.roughness = 0.88;
    mat.environmentIntensity = 0.45;
    mat.directIntensity = 1.05;
    mat.maxSimultaneousLights = 4;
    return mat;
  }

  private getSignAtlasMat(): PBRMaterial {
    const existing = this.scene.getMaterialByName("m17_signAtlasMat");
    if (existing instanceof PBRMaterial) return existing;
    const tex = this.makeDynamicTexture("m17_signAtlasTex", 1024, 1024, (ctx, w, h) => {
      ctx.fillStyle = "#18202A";
      ctx.fillRect(0, 0, w, h);
      // Gilded temple plaque
      ctx.fillStyle = "#2B0D09";
      ctx.fillRect(20, 20, 470, 190);
      ctx.strokeStyle = "#D9A441";
      ctx.lineWidth = 10;
      ctx.strokeRect(30, 30, 450, 170);
      ctx.fillStyle = "#F5C451";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = "bold 86px serif";
      ctx.fillText("玉里協天宮", 255, 118);
      // Depot fascia
      ctx.fillStyle = "#0E2A47";
      ctx.fillRect(532, 20, 470, 144);
      ctx.strokeStyle = "#F4C24C";
      ctx.lineWidth = 8;
      ctx.strokeRect(540, 28, 454, 128);
      ctx.fillStyle = "#F8FAFC";
      ctx.font = "bold 64px sans-serif";
      ctx.fillText("東榮冷鏈轉運站", 767, 82);
      ctx.fillStyle = "#F4C24C";
      ctx.font = "bold 26px sans-serif";
      ctx.fillText("DONGRONG COLD-CHAIN DEPOT", 767, 134);
      // Six night-market stall banners
      const labels = ["烤香腸", "珍珠奶茶", "臭豆腐", "地瓜球", "鹽酥雞", "木瓜牛奶"];
      const cols = [20, 348, 676];
      const rowsY = [246, 410];
      const bw = 308;
      const bh = 122;
      for (let i = 0; i < 6; i += 1) {
        const x = cols[i % 3]!;
        const y = rowsY[Math.floor(i / 3)]!;
        ctx.fillStyle = i % 2 === 0 ? "#8B1E1A" : "#0F3A59";
        ctx.fillRect(x, y, bw, bh);
        ctx.strokeStyle = i % 2 === 0 ? "#F6D37A" : "#8FD3F4";
        ctx.lineWidth = 6;
        ctx.strokeRect(x + 5, y + 5, bw - 10, bh - 10);
        ctx.fillStyle = "#FFF6D8";
        ctx.font = "bold 58px sans-serif";
        ctx.fillText(labels[i]!, x + bw / 2, y + bh / 2 + 2);
      }
      // Red-white reflective barricade stripe band
      ctx.fillStyle = "#F8FAFC";
      ctx.fillRect(20, 594, 984, 102);
      ctx.fillStyle = "#C81E1E";
      for (let x = -80; x < 1040; x += 120) {
        ctx.beginPath();
        ctx.moveTo(x, 696);
        ctx.lineTo(x + 64, 696);
        ctx.lineTo(x + 124, 594);
        ctx.lineTo(x + 60, 594);
        ctx.closePath();
        ctx.fill();
      }
      ctx.strokeStyle = "#7F1D1D";
      ctx.lineWidth = 8;
      ctx.strokeRect(20, 594, 984, 102);
    });
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    const mat = new PBRMaterial("m17_signAtlasMat", this.scene);
    mat.albedoTexture = tex;
    mat.albedoColor = new Color3(1, 1, 1);
    mat.emissiveTexture = tex;
    mat.emissiveColor = new Color3(0.82, 0.82, 0.82);
    mat.metallic = 0.0;
    mat.roughness = 0.62;
    mat.environmentIntensity = 0.8;
    mat.directIntensity = 1.1;
    mat.backFaceCulling = false;
    mat.maxSimultaneousLights = 4;
    mat.metadata = { m17SignAtlas: true };
    return mat;
  }

  private getStencilMat(): StandardMaterial {
    const existing = this.scene.getMaterialByName("m17_stencilMat");
    if (existing instanceof StandardMaterial) return existing;
    const tex = this.makeDynamicTexture(
      "m17_stencilTex",
      1024,
      1024,
      (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        // Turn-box road stencil (panel 512 x 256)
        ctx.fillStyle = "rgba(248,250,252,0.98)";
        ctx.font = "bold 64px sans-serif";
        ctx.fillText("機慢車左轉待轉區", 256, 80);
        ctx.font = "bold 92px sans-serif";
        ctx.fillText("待 轉 區", 256, 184);
        // Depot bay stencils (right column, panels 512 x 123) with dark outline for crisp contrast.
        ctx.lineJoin = "round";
        ctx.strokeStyle = "rgba(8,15,24,0.92)";
        ctx.lineWidth = 10;
        ctx.font = "bold 76px sans-serif";
        ctx.strokeText("T2B 冷鏈轉運", 768, 62);
        ctx.fillStyle = "#FFE45C";
        ctx.fillText("T2B 冷鏈轉運", 768, 62);
        ctx.strokeText("T0 機車接駁", 768, 184);
        ctx.fillStyle = "#F8FAFC";
        ctx.fillText("T0 機車接駁", 768, 184);
        // Blue circular two-stage-left-turn sign (512 x 512 panel)
        ctx.save();
        ctx.translate(256, 512);
        ctx.fillStyle = "#0B5AA8";
        ctx.beginPath();
        ctx.arc(0, 0, 196, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#F8FAFC";
        ctx.lineWidth = 18;
        ctx.beginPath();
        ctx.arc(0, 0, 180, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = "#F8FAFC";
        ctx.lineWidth = 24;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(-82, 88);
        ctx.lineTo(-82, 14);
        ctx.lineTo(72, 14);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(46, -34);
        ctx.lineTo(96, 14);
        ctx.lineTo(46, 62);
        ctx.stroke();
        ctx.fillStyle = "#F8FAFC";
        ctx.font = "bold 56px sans-serif";
        ctx.fillText("機慢車", 0, -106);
        ctx.font = "bold 42px sans-serif";
        ctx.fillText("兩段式左轉", 0, 142);
        ctx.restore();
      },
      true,
    );
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    const mat = new StandardMaterial("m17_stencilMat", this.scene);
    mat.diffuseTexture = tex;
    mat.emissiveTexture = tex;
    mat.diffuseColor = new Color3(1.0, 1.0, 1.0);
    mat.emissiveColor = new Color3(0.46, 0.46, 0.46);
    mat.specularColor = Color3.Black();
    mat.useAlphaFromDiffuseTexture = true;
    mat.backFaceCulling = false;
    mat.disableLighting = false;
    mat.alpha = 1.0;
    return mat;
  }

  private getRivalVestMat(): PBRMaterial {
    const existing = this.scene.getMaterialByName("m17_rivalVestMat");
    if (existing instanceof PBRMaterial) return existing;
    const tex = this.makeDynamicTexture("m17_rivalVestTex", 512, 256, (ctx, w, h) => {
      ctx.fillStyle = "#0B1D33";
      ctx.fillRect(0, 0, w, h);
      const drawVest = (x0: number, base: string, stripe: string, text: string, sub: string) => {
        ctx.fillStyle = base;
        ctx.fillRect(x0 + 8, 12, 236, 232);
        ctx.fillStyle = stripe;
        ctx.fillRect(x0 + 8, 44, 236, 22);
        ctx.fillRect(x0 + 8, 190, 236, 22);
        ctx.fillRect(x0 + 46, 12, 22, 232);
        ctx.fillRect(x0 + 184, 12, 22, 232);
        ctx.fillStyle = "#0B1220";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = "bold 52px sans-serif";
        ctx.fillText(text, x0 + 126, 112);
        ctx.font = "bold 30px sans-serif";
        ctx.fillStyle = "#F8FAFC";
        ctx.fillText(sub, x0 + 126, 162);
      };
      drawVest(0, "#1565B0", "#E2E8F0", "太平洋快送", "PACIFIC EXPRESS");
      drawVest(256, "#D97706", "#FFF7ED", "花東急便", "HUADONG EXPRESS");
    });
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    const mat = new PBRMaterial("m17_rivalVestMat", this.scene);
    mat.albedoTexture = tex;
    mat.albedoColor = new Color3(1, 1, 1);
    mat.emissiveTexture = tex;
    mat.emissiveColor = new Color3(0.16, 0.16, 0.16);
    mat.roughness = 0.62;
    mat.metallic = 0.0;
    mat.environmentIntensity = 0.9;
    mat.maxSimultaneousLights = 4;
    return mat;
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
    for (let i = this.stageHandles.length - 1; i >= 0; i -= 1) {
      try {
        this.stageHandles[i]?.dispose();
      } catch {
        /* ignore */
      }
    }
    this.stageHandles.length = 0;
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
    this.disposeUnusedStageMaterials();
  }

  private disposeUnusedStageMaterials(): void {
    const stageCachedNames = new Set([
      "m17_brickWallMat",
      "m17_templeRoofMat",
      "m17_templeDoorMat",
      "m17_bronzeMat",
      "m17_stallWoodMat",
      "m17_tireRubberMat",
      "m17_signAtlasMat",
      "m17_stencilMat",
      "m17_rivalVestMat",
    ]);
    const inUse = new Set<Material>();
    for (const mesh of this.scene.meshes) {
      if (mesh.material) inUse.add(mesh.material);
    }
    for (const mat of [...this.scene.materials]) {
      if (!stageCachedNames.has(mat.name)) continue;
      if (inUse.has(mat)) continue;
      try {
        mat.dispose(false, true);
      } catch {
        /* ignore */
      }
    }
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
    mat: PBRMaterial | StandardMaterial | null,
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
    mat: PBRMaterial | StandardMaterial | null,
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
    mat: PBRMaterial | StandardMaterial | null,
    opts?: {
      readonly tessellation?: number;
      readonly rotZ?: number;
      readonly rotX?: number;
      readonly rotY?: number;
      readonly solidColor?: string;
      readonly m17Plate?: boolean;
      readonly diameterTop?: number;
      readonly diameterBottom?: number;
    },
  ): Mesh {
    const c = MeshBuilder.CreateCylinder(
      name,
      opts?.diameterTop !== undefined || opts?.diameterBottom !== undefined
        ? {
            diameterTop: opts?.diameterTop ?? diameter,
            diameterBottom: opts?.diameterBottom ?? diameter,
            height,
            tessellation: opts?.tessellation ?? 16,
          }
        : { diameter, height, tessellation: opts?.tessellation ?? 16 },
      this.scene,
    );
    if (opts?.solidColor) setUniformVertexColor(c, opts.solidColor);
    c.position.set(x, y, z);
    if (opts?.rotZ) c.rotation.z = opts.rotZ;
    if (opts?.rotX) c.rotation.x = opts.rotX;
    if (opts?.rotY) c.rotation.y = opts.rotY;
    c.material = mat;
    c.isPickable = false;
    return this.registerMesh(c, root, opts?.m17Plate === true);
  }

  private addSphere(
    root: TransformNode,
    name: string,
    diameter: number,
    x: number,
    y: number,
    z: number,
    mat: PBRMaterial | StandardMaterial | null,
    opts?: {
      readonly segments?: number;
      readonly scaling?: readonly [number, number, number];
      readonly solidColor?: string;
      readonly rotX?: number;
      readonly rotY?: number;
      readonly m17Plate?: boolean;
    },
  ): Mesh {
    const m = MeshBuilder.CreateSphere(name, { diameter, segments: opts?.segments ?? 12 }, this.scene);
    if (opts?.scaling) m.scaling.set(opts.scaling[0], opts.scaling[1], opts.scaling[2]);
    if (opts?.solidColor) setUniformVertexColor(m, opts.solidColor);
    m.position.set(x, y, z);
    if (opts?.rotX) m.rotation.x = opts.rotX;
    if (opts?.rotY) m.rotation.y = opts.rotY;
    m.material = mat;
    m.isPickable = false;
    return this.registerMesh(m, root, opts?.m17Plate === true);
  }

  private addCapsule(
    root: TransformNode,
    name: string,
    radius: number,
    height: number,
    x: number,
    y: number,
    z: number,
    mat: PBRMaterial | StandardMaterial | null,
    opts?: {
      readonly rotX?: number;
      readonly rotZ?: number;
      readonly rotY?: number;
      readonly scaling?: readonly [number, number, number];
      readonly solidColor?: string;
      readonly m17Plate?: boolean;
    },
  ): Mesh {
    const c = MeshBuilder.CreateCapsule(name, { radius, height, tessellation: 12, subdivisions: 4 }, this.scene);
    if (opts?.scaling) c.scaling.set(opts.scaling[0], opts.scaling[1], opts.scaling[2]);
    if (opts?.solidColor) setUniformVertexColor(c, opts.solidColor);
    c.position.set(x, y, z);
    if (opts?.rotX) c.rotation.x = opts.rotX;
    if (opts?.rotZ) c.rotation.z = opts.rotZ;
    if (opts?.rotY) c.rotation.y = opts.rotY;
    c.material = mat;
    c.isPickable = false;
    return this.registerMesh(c, root, opts?.m17Plate === true);
  }

  private addAtlasPanelBox(
    root: TransformNode,
    name: string,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: PBRMaterial | StandardMaterial | null,
    rect: AtlasRect,
    opts?: {
      readonly rotX?: number;
      readonly rotY?: number;
      readonly rotZ?: number;
      readonly m17Plate?: boolean;
    },
  ): Mesh {
    const b = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, this.scene);
    this.applyAtlasBoxUv(b, rect, rect);
    b.position.set(x, y, z);
    if (opts?.rotX) b.rotation.x = opts.rotX;
    if (opts?.rotY) b.rotation.y = opts.rotY;
    if (opts?.rotZ) b.rotation.z = opts.rotZ;
    b.material = mat;
    b.isPickable = false;
    return this.registerMesh(b, root, opts?.m17Plate === true);
  }

  private applyGroundRectUv(mesh: Mesh, rect: AtlasRect): void {
    const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
    if (!pos) return;
    const count = pos.length / 3;
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < count; i += 1) {
      const px = pos[i * 3]!;
      const pz = pos[i * 3 + 2]!;
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (pz < minZ) minZ = pz;
      if (pz > maxZ) maxZ = pz;
    }
    const w = Math.max(1e-5, maxX - minX);
    const d = Math.max(1e-5, maxZ - minZ);
    const uv = new Float32Array(count * 2);
    for (let i = 0; i < count; i += 1) {
      const u = (pos[i * 3]! - minX) / w;
      const v = 1 - (pos[i * 3 + 2]! - minZ) / d;
      uv[i * 2] = rect[0] + Math.max(0, Math.min(1, u)) * (rect[2] - rect[0]);
      uv[i * 2 + 1] = rect[1] + Math.max(0, Math.min(1, v)) * (rect[3] - rect[1]);
    }
    mesh.setVerticesData(VertexBuffer.UVKind, uv);
  }

  private addGroundDecal(
    root: TransformNode,
    name: string,
    width: number,
    depth: number,
    x: number,
    z: number,
    mat: PBRMaterial | StandardMaterial | null,
    rect: AtlasRect,
    y = 0.064,
    rotY = 0,
  ): Mesh {
    const g = MeshBuilder.CreateGround(name, { width, height: depth, subdivisions: 1 }, this.scene);
    this.applyGroundRectUv(g, rect);
    g.position.set(x, y, z);
    g.rotation.y = rotY;
    g.material = mat;
    g.isPickable = false;
    g.receiveShadows = false;
    return this.registerMesh(g, root, false);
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

  private getM16ScooterMaterial(meshName: string, matName: string): Material | null {
    const mn = meshName.toLowerCase();
    const nm = matName.toLowerCase();
    const pm = /primitive(\d+)/.exec(mn);
    const idx = pm ? Number(pm[1]) : 0;
    const atlas = (() => {
      const m16Atlas = this.scene.getMaterialByName("mat_m16_scooter_topbox_atlas");
      return m16Atlas instanceof Material ? m16Atlas : this.sharedPbr("pbrV2_fleetLiveryAtlas");
    })();
    const dark = this.getM16DarkTrimMat();
    const steel = this.sharedPbr("pbrV2_weatheredSteel");
    const glass = this.sharedPbr("pbrV2_glassRefl");
    const emissive = this.sharedPbr("pbrV2_vertexEmissive");
    if (nm.includes("atlas_body") && !mn.includes("primitive")) return atlas;
    if (mn.includes("topbox_body")) return idx === 0 ? atlas : idx === 1 ? dark : steel;
    if (mn.includes("topbox_lid")) return idx === 0 ? atlas : dark;
    if (mn.includes("topbox_latch") || mn.includes("rear_rack") || mn.includes("brake_lever")) return steel;
    if (mn.includes("handlebar_grip")) return dark;
    if (mn.includes("scooter_lean_pivot") || mn.includes("chassis")) {
      if (idx === 0) return atlas;
      if (idx === 1 || idx === 2 || idx === 3) return dark;
      if (idx === 4) return steel;
      if (idx === 5) return emissive;
    }
    if (mn.includes("scooter_fork")) {
      if (idx === 0) return atlas;
      if (idx === 1 || idx === 3) return dark;
      if (idx === 2) return steel;
    }
    if (mn.includes("windscreen")) return glass;
    if (mn.includes("mirror")) return glass;
    if (mn.includes("dash_lcd")) return glass;
    return dark;
  }

  private applyUvRect(mesh: Mesh, rect: AtlasRect): void {
    const uv = mesh.getVerticesData(VertexBuffer.UVKind);
    if (!uv) return;
    for (let i = 0; i < uv.length; i += 2) {
      const u = Math.max(0, Math.min(1, uv[i]!));
      const v = Math.max(0, Math.min(1, uv[i + 1]!));
      uv[i] = rect[0] + u * (rect[2] - rect[0]);
      uv[i + 1] = rect[1] + v * (rect[3] - rect[1]);
    }
    mesh.setVerticesData(VertexBuffer.UVKind, uv);
  }

  private addRiderFigure(
    group: TransformNode,
    name: string,
    brand: number,
  ): void {
    const suit = this.getRivalVestMat();
    const dark = this.getM16DarkTrimMat();
    const glass = this.sharedPbr("pbrV2_glassRefl");
    const paint = this.sharedPbr("pbrV2_vertexPaint");
    const suitRect = brand === RIVAL_BRAND_PACIFIC ? VEST_PANEL_PACIFIC : VEST_PANEL_HUADONG;
    const jersey = brand === RIVAL_BRAND_PACIFIC ? "#1B6DB5" : "#C96B14";
    const jerseyDark = brand === RIVAL_BRAND_PACIFIC ? "#124B7E" : "#8F4A0C";
    const helmetShell = brand === RIVAL_BRAND_PACIFIC ? "#2B5F86" : "#8A5A18";

    // Tapered torso with collar and shoulder yoke instead of a rigid cylinder.
    this.addCapsule(group, `${name}_torso`, 0.17, 0.56, 0, 1.18, -0.20, paint, {
      rotX: 0.16,
      scaling: [1.08, 1.0, 0.82],
      solidColor: jersey,
    });
    this.addBox(group, `${name}_collar`, 0.27, 0.085, 0.19, 0, 1.44, -0.18, paint, {
      solidColor: jerseyDark,
      rotX: 0.16,
    });
    this.addBox(group, `${name}_hem`, 0.31, 0.075, 0.2, 0, 0.94, -0.28, paint, {
      solidColor: jerseyDark,
      rotX: 0.1,
    });
    for (const side of [-1, 1]) {
      this.addBox(group, `${name}_shoulder_${side}`, 0.15, 0.11, 0.2, side * 0.2, 1.35, -0.16, paint, {
        solidColor: jerseyDark,
        rotZ: side * -0.2,
      });
    }
    // Narrow upright jacket-crest decal instead of a wide cardboard-like back box.
    this.addAtlasPanelBox(group, `${name}_backLogo`, 0.2, 0.24, 0.022, 0, 1.24, -0.355, suit, suitRect, {
      rotX: 0.16,
    });
    this.addBox(group, `${name}_backStripe`, 0.22, 0.04, 0.025, 0, 1.08, -0.35, paint, {
      solidColor: "#E2E8F0",
      rotX: 0.16,
    });
    this.addCapsule(group, `${name}_pelvis`, 0.15, 0.3, 0, 0.88, -0.30, dark, {
      rotX: 0.1,
      scaling: [1.1, 0.86, 0.94],
    });
    for (const side of [-1, 1]) {
      const shX = side * 0.2;
      const elbowX = side * 0.26;
      const elbowY = 1.14;
      const elbowZ = 0.12;
      const handX = side * 0.22;
      const handY = 0.98;
      const handZ = 0.38;
      const upper = this.addLimb(group, `${name}_upperArm_${side}`, shX, 1.36, -0.12, elbowX, elbowY, elbowZ, 0.06, paint);
      setUniformVertexColor(upper, jersey);
      const fore = this.addLimb(group, `${name}_forearm_${side}`, elbowX, elbowY, elbowZ, handX, handY, handZ, 0.052, paint);
      setUniformVertexColor(fore, jerseyDark);
      this.addSphere(group, `${name}_elbow_${side}`, 0.115, elbowX, elbowY, elbowZ, paint, {
        segments: 8,
        solidColor: jerseyDark,
      });
      this.addSphere(group, `${name}_glove_${side}`, 0.12, handX, handY, handZ + 0.02, dark, { segments: 10 });
      this.addLimb(group, `${name}_thigh_${side}`, side * 0.145, 0.89, -0.28, side * 0.17, 0.63, 0.04, 0.08, dark);
      this.addLimb(group, `${name}_shin_${side}`, side * 0.17, 0.63, 0.04, side * 0.18, 0.4, 0.27, 0.065, dark);
      this.addBox(group, `${name}_boot_${side}`, 0.14, 0.11, 0.28, side * 0.18, 0.38, 0.29, dark, {
        rotX: 0.08,
      });
    }
    // Elongated matte helmet with dark wraparound visor band and chin guard.
    this.addSphere(group, `${name}_helmet`, 0.3, 0, 1.65, -0.05, paint, {
      segments: 14,
      scaling: [0.94, 1.08, 1.04],
      solidColor: helmetShell,
    });
    this.addBox(group, `${name}_helmetStripe`, 0.065, 0.04, 0.28, 0, 1.79, -0.05, paint, {
      solidColor: jersey,
    });
    this.addBox(group, `${name}_helmetVisorBand`, 0.26, 0.085, 0.09, 0, 1.67, 0.105, glass, {
      rotX: 0.06,
    });
    this.addBox(group, `${name}_helmetChinGuard`, 0.2, 0.075, 0.11, 0, 1.56, 0.1, dark, {
      rotX: 0.08,
    });
    for (const side of [-1, 1]) {
      this.addBox(group, `${name}_helmetSideVent_${side}`, 0.035, 0.09, 0.14, side * 0.145, 1.66, -0.02, dark, {});
    }
  }

  private addLimb(
    root: TransformNode,
    name: string,
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    radius: number,
    mat: PBRMaterial | StandardMaterial | null,
  ): Mesh {
    const tube = MeshBuilder.CreateTube(
      name,
      {
        path: [new Vector3(ax, ay, az), new Vector3(bx, by, bz)],
        radius,
        tessellation: 16,
        cap: Mesh.CAP_ALL,
      },
      this.scene,
    );
    tube.material = mat;
    tube.isPickable = false;
    return this.registerMesh(tube, root, false);
  }

  private async addRivalScooterReal(
    root: TransformNode,
    name: string,
    x: number,
    z: number,
    yaw: number,
    brand: number,
  ): Promise<void> {
    const group = new TransformNode(name, this.scene);
    group.position.set(x, 0.032, z);
    group.rotation.set(0, yaw, 0);
    group.parent = root;
    this.stageNodes.push(group);
    const lib = GlbAssetLibrary.forScene(this.scene);
    try {
      const handle = await lib.instantiate("models/m16/m16_hero_scooter_1p.glb", {
        namePrefix: name,
        parent: group,
        position: [0, 0.012, 0],
        rotation: [0, 0, 0],
        castShadows: false,
        receiveShadows: true,
        isPickable: false,
      });
      this.stageHandles.push(handle);
      for (const mesh of handle.meshes) {
        if (!(mesh instanceof Mesh)) continue;
        const mn = mesh.name.toLowerCase();
        const oldMat = mesh.material;
        const matName = oldMat?.name ?? "";
        if (mn.includes("dash_lcd_screen")) {
          mesh.setEnabled(false);
          continue;
        }
        if (mn.includes("mirror_rtt_") || mn.includes("windscreen_rain")) {
          // Rival display bikes: hide loose mirror/windscreen decal planes for clean silhouette.
          mesh.setEnabled(false);
          continue;
        }
        const nextMat = this.getM16ScooterMaterial(mesh.name, matName);
        if (nextMat) mesh.material = nextMat;
        if (matName.toLowerCase().includes("led_taillight")) {
          setUniformVertexColor(mesh, "#FF2E1F");
        }
        mesh.hasVertexAlpha = false;
        mesh.isPickable = false;
        mesh.receiveShadows = true;
      }
    } catch {
      // Fallback minimal chassis if GLB instantiation fails (keeps still legible).
      this.addBox(group, `${name}_fallbackBody`, 0.34, 0.32, 1.0, 0, 0.55, 0, this.sharedPbr("pbrV2_weatheredSteel"), { rotY: 0 });
    }

    // Rival courier top-box livery decal + seated helmeted rider.
    const vest = this.getRivalVestMat();
    const vestRect = brand === RIVAL_BRAND_PACIFIC ? VEST_PANEL_PACIFIC : VEST_PANEL_HUADONG;
    this.addAtlasPanelBox(group, `${name}_topboxDecalRear`, 0.36, 0.25, 0.018, 0, 0.92, -1.0, vest, vestRect);
    this.addAtlasPanelBox(group, `${name}_topboxDecalL`, 0.018, 0.24, 0.32, -0.245, 0.92, -0.78, vest, vestRect);
    this.addAtlasPanelBox(group, `${name}_topboxDecalR`, 0.018, 0.24, 0.32, 0.245, 0.92, -0.78, vest, vestRect);
    this.addRiderFigure(group, `${name}_rider`, brand);
  }

  // -------------------------------------------------------------------------
  // Harbor quay stage (S1, S2, S8)
  // -------------------------------------------------------------------------
  private buildHarborStage(root: TransformNode, mode: "wide" | "loadout" | "depot"): void {
    const quay = this.plateMaterial("pbr_tw_chenggong_harbor_quay_2k");
    const iceAtlas = this.plateMaterial("pbr_tw_harbor_styrofoam_icebox_atlas_2k");
    const concrete = this.sharedPbr("pbrV2_concretePier");
    const steel = this.sharedPbr("pbrV2_weatheredSteel");
    const corr = this.sharedPbr("pbrV2_corrugatedRoof");
    const signAtlas = this.getSignAtlasMat();
    const stencil = this.getStencilMat();
    const emissive = this.sharedPbr("pbrV2_vertexEmissive");
    const paint = this.sharedPbr("pbrV2_vertexPaint");
    const ground = this.addGround(
      root,
      "m17HarborQuayGround",
      38,
      54,
      42,
      quay,
      6.2,
      0.022,
    );
    ground.receiveShadows = true;
    // Seawall kerb + steel mooring bollards along the seaward edge.
    this.addBox(root, "m17HarborKerb", 0.6, 0.42, 52, -12.4, 0.23, 38, concrete, {
      tileMeters: 1.8,
      m17Plate: false,
    });
    this.addBox(root, "m17HarborKerbCap", 0.78, 0.1, 52.2, -12.4, 0.49, 38, concrete, {
      tileMeters: 1.2,
      m17Plate: false,
    });
    for (const z of [16, 24, 32, 40, 48, 56]) {
      this.addCylinder(root, `m17HarborBollard_${z}`, 0.38, 0.58, -11.75, 0.34, z, steel, {
        tessellation: 14,
      });
      this.addBox(root, `m17HarborBollardBase_${z}`, 0.64, 0.12, 0.64, -11.75, 0.08, z, concrete, {
        tileMeters: 1.5,
      });
    }

    const addIcebox = (
      name: string,
      x: number,
      y: number,
      z: number,
      rect: AtlasRect,
      w = 0.92,
      h = 0.44,
      d = 0.64,
      rotY = 0,
    ) => {
      this.addAtlasPanelBox(root, name, w, h, d, x, y, z, iceAtlas, rect, {
        rotY,
        m17Plate: true,
      });
    };

    if (mode === "loadout") {
      // Close-up cold-chain loading cluster: each mesh is isolated to ONE inset atlas panel.
      addIcebox("m17IceboxFishA0", 0.45, 0.265, 21.4, ICE_ATLAS_FISH_SIDE_A, 0.92, 0.44, 0.64, 0.03);
      addIcebox("m17IceboxFishB1", -0.55, 0.265, 21.55, ICE_ATLAS_FISH_SIDE_B, 0.92, 0.44, 0.64, -0.06);
      addIcebox("m17IceboxFishA2", 0.42, 0.7, 21.52, ICE_ATLAS_FISH_SIDE_A, 0.88, 0.42, 0.62, 0.14);
      addIcebox("m17KraftRice0", -1.42, 0.325, 22.35, ICE_ATLAS_KRAFT_RICE, 0.72, 0.58, 0.58, 0.04);
      addIcebox("m17KraftTea0", 1.38, 0.325, 22.45, ICE_ATLAS_KRAFT_TEA, 0.74, 0.58, 0.6, -0.09);
      addIcebox("m17KraftRiceTop", -1.36, 0.87, 22.32, ICE_ATLAS_KRAFT_RICE, 0.66, 0.5, 0.54, 0.18);
      addIcebox("m17IceSack0", 1.45, 0.17, 20.9, ICE_ATLAS_SACK, 0.95, 0.26, 0.72, 0.24);
      addIcebox("m17IceSack1", 0.42, 0.17, 20.85, ICE_ATLAS_SACK, 0.95, 0.26, 0.72, 0.08);
      // Replace raw cyan cube with a proper UV-mapped fragile-label cold-chain carton.
      addIcebox("m17ColdChainStickerCarton", -2.25, 0.32, 21.0, ICE_ATLAS_FRAGILE, 0.56, 0.54, 0.46, 0.12);
    } else {
      const baseZ = mode === "depot" ? 32 : 22.5;
      addIcebox("m17HarborIceboxA0", -2.5, 0.27, baseZ, ICE_ATLAS_FISH_SIDE_A, 0.92, 0.44, 0.64, 0.08);
      addIcebox("m17HarborIceboxB1", -1.45, 0.27, baseZ + 0.2, ICE_ATLAS_FISH_SIDE_B, 0.92, 0.44, 0.64, -0.05);
      addIcebox("m17HarborIceboxA2", -1.95, 0.71, baseZ + 0.12, ICE_ATLAS_FISH_SIDE_A, 0.9, 0.42, 0.62, 0.16);
      addIcebox("m17HarborKraftRice0", -3.55, 0.33, baseZ + 2.2, ICE_ATLAS_KRAFT_RICE, 0.74, 0.58, 0.6, 0.05);
      addIcebox("m17HarborKraftTea0", -2.6, 0.33, baseZ + 2.35, ICE_ATLAS_KRAFT_TEA, 0.74, 0.58, 0.6, -0.12);
      addIcebox("m17HarborKraftRice1", -3.52, 0.9, baseZ + 2.24, ICE_ATLAS_KRAFT_RICE, 0.68, 0.5, 0.54, -0.08);
      addIcebox("m17HarborIceSack0", -0.45, 0.17, baseZ + 1.45, ICE_ATLAS_SACK, 0.95, 0.26, 0.72, 0.2);
      addIcebox("m17HarborIceSack1", 0.6, 0.17, baseZ + 1.5, ICE_ATLAS_SACK, 0.95, 0.26, 0.72, 0.05);
      addIcebox("m17HarborIceboxB3", 0.45, 0.27, baseZ + 0.65, ICE_ATLAS_FISH_SIDE_B, 0.92, 0.44, 0.64, -0.12);
      addIcebox("m17HarborFragileCarton", 1.5, 0.3, baseZ + 2.0, ICE_ATLAS_FRAGILE, 0.56, 0.52, 0.48, 0.14);
      addIcebox("m17HarborFragileLid", -2.6, 0.38, baseZ + 2.02, ICE_ATLAS_FRAGILE, 0.42, 0.07, 0.42, -0.12);
    }

    if (mode === "wide") {
      // Clean grounded steel gantry posts/beam behind M11's 大武漁港冷鏈點 board (right post clear of 冷).
      for (const px of [-2.65, 5.05]) {
        this.addBox(root, `m17HarborSignPost_${px}`, 0.28, 6.65, 0.28, px, 3.325, -2.62, steel, {});
        this.addBox(root, `m17HarborSignFoot_${px}`, 0.62, 0.22, 0.62, px, 0.12, -2.62, concrete, { tileMeters: 1.4 });
      }
      this.addBox(root, "m17HarborSignBeam", 8.15, 0.24, 0.22, 1.2, 6.32, -2.62, steel, {});
      // Yellow quay safety line + drainage grates break up the foreground apron.
      this.addBox(root, "m17HarborSafetyLine", 0.18, 0.012, 48, -11.15, 0.034, 38, paint, { solidColor: "#EAB308" });
      for (const z of [27.5, 30.5, 33.5]) {
        this.addBox(root, `m17HarborDrainGrate_${z}`, 1.55, 0.02, 0.42, -2.2, 0.034, z, steel, { tileMeters: 0.6 });
      }
    }

    if (mode === "depot") {
      // 東榮冷鏈轉運站 loading canopy with branded fascia, warm under-lights and bay stencils.
      for (const z of [23, 35]) {
        for (const x of [6.2, 10.6]) {
          this.addBox(root, `m17DepotPost_${x}_${z}`, 0.18, 4.2, 0.18, x, 2.13, z, steel, {});
        }
      }
      this.addBox(root, "m17DepotCanopy", 5.1, 0.16, 13.2, 8.4, 4.26, 29, corr, {
        tileMeters: 2.0,
        rotZ: -0.035,
      });
      this.addAtlasPanelBox(root, "m17DepotFasciaSign", 4.75, 0.88, 0.12, 8.4, 3.86, 22.35, signAtlas, SIGN_PANEL_DEPOT);
      this.addBox(root, "m17DepotFasciaBacking", 5.05, 1.04, 0.16, 8.4, 3.86, 22.44, steel, {});
      // Ground bay stencils (M16-style depot markings).
      this.addGroundDecal(root, "m17DepotBayStencilT2B", 5.8, 1.35, 7.6, 26.2, stencil, STENCIL_PANEL_T2B, 0.058, 0);
      this.addGroundDecal(root, "m17DepotBayStencilT0", 4.6, 1.15, 0.15, 24.05, stencil, STENCIL_PANEL_T0, 0.058, 0);
      // Reused yard props on the right loading pad: pallet stack, cartons, hand-truck and cones.
      const yardWood = this.getStallWoodMat();
      const cardboard = this.sharedPbr("pbrV2_cardboardParcel");
      for (let p = 0; p < 3; p += 1) {
        this.addBox(root, `m17DepotPallet_${p}`, 1.28, 0.14, 1.02, 11.25, 0.09 + p * 0.15, 24.8, yardWood, {
          tileMeters: 1.0,
          rotY: 0.08,
        });
      }
      this.addBox(root, "m17DepotCartonA", 0.62, 0.5, 0.55, 11.05, 0.7, 24.65, cardboard, { tileMeters: 1.0, rotY: 0.14 });
      this.addBox(root, "m17DepotCartonB", 0.52, 0.42, 0.48, 11.55, 0.66, 25.05, cardboard, { tileMeters: 1.0, rotY: -0.18 });
      this.addBox(root, "m17DepotCartonC", 0.48, 0.38, 0.44, 11.25, 1.12, 24.82, cardboard, { tileMeters: 1.0, rotY: 0.3 });
      // Hand-truck silhouette near the ramp.
      this.addBox(root, "m17DepotHandTruckRailL", 0.07, 1.32, 0.07, 9.45, 0.72, 22.9, steel, { rotX: -0.12 });
      this.addBox(root, "m17DepotHandTruckRailR", 0.07, 1.32, 0.07, 10.05, 0.72, 22.9, steel, { rotX: -0.12 });
      this.addBox(root, "m17DepotHandTruckTop", 0.66, 0.08, 0.08, 9.75, 1.36, 22.82, steel, {});
      this.addBox(root, "m17DepotHandTruckToe", 0.72, 0.07, 0.42, 9.75, 0.12, 23.12, steel, {});
      this.addCylinder(root, "m17DepotHandTruckWheelL", 0.28, 0.1, 9.45, 0.18, 23.05, steel, { tessellation: 12, rotZ: Math.PI * 0.5 });
      this.addCylinder(root, "m17DepotHandTruckWheelR", 0.28, 0.1, 10.05, 0.18, 23.05, steel, { tessellation: 12, rotZ: Math.PI * 0.5 });
      this.addTrafficCone(root, "m17DepotConeA", 4.75, 28.9);
      this.addTrafficCone(root, "m17DepotConeB", 11.9, 27.8);
      // Warm under-canopy work lights.
      for (const z of [25.5, 31.5]) {
        this.addBox(root, `m17DepotLampHousing_${z}`, 0.72, 0.12, 0.26, 8.3, 4.12, z, steel, {});
        this.addBox(root, `m17DepotLampGlow_${z}`, 0.6, 0.04, 0.18, 8.3, 4.04, z, emissive, {
          solidColor: "#FFE1A6",
        });
      }
      // Yellow/black safety edge strip + cargo loading ramp on the quay.
      this.addBox(root, "m17DepotRamp", 3.0, 0.22, 2.1, 8.2, 0.12, 20.9, concrete, { tileMeters: 1.6 });
      this.addBox(root, "m17DepotRampEdge", 3.0, 0.08, 0.22, 8.2, 0.26, 19.95, steel, {});
    }
  }

  // -------------------------------------------------------------------------
  // Night market (S3, S4, S9) & 東榮機車行 maintenance bay (S10)
  // -------------------------------------------------------------------------
  private addMarketStall(
    root: TransformNode,
    side: -1 | 1,
    z: number,
    stallIndex: number,
  ): void {
    const wood = this.getStallWoodMat();
    const steel = this.sharedPbr("pbrV2_weatheredSteel");
    const corr = this.sharedPbr("pbrV2_corrugatedRoof");
    const signage = this.plateMaterial("pbr_tw_nightmarket_signage_awning_atlas_2k");
    const signAtlas = this.getSignAtlasMat();
    const emissive = this.sharedPbr("pbrV2_vertexEmissive");
    const x = side * 5.05;
    for (const dx of [-0.72, 0.72]) {
      for (const dz of [-1.32, 1.32]) {
        this.addBox(root, `m17StallLeg_${side}_${z}_${dx}_${dz}`, 0.075, 2.35, 0.075, x + dx, 1.2, z + dz, steel, {});
      }
    }
    // Textured timber counter + brushed stainless top slab.
    this.addBox(root, `m17StallCounter_${side}_${z}`, 1.32, 0.82, 2.55, x, 0.46, z, wood, {
      tileMeters: 1.0,
    });
    this.addBox(root, `m17StallCounterTop_${side}_${z}`, 1.5, 0.085, 2.75, x, 0.91, z, corr, {
      tileMeters: 1.4,
    });
    // Illuminated fabric banner on the street-facing counter front.
    const bannerRect = SIGN_BANNER_PANELS[stallIndex % SIGN_BANNER_PANELS.length]!;
    this.addAtlasPanelBox(
      root,
      `m17StallBanner_${side}_${z}`,
      0.045,
      0.74,
      2.35,
      side * 4.35,
      0.58,
      z,
      signAtlas,
      bannerRect,
    );
    // PVC striped awning canopy (atlas-mapped, tilted toward the street).
    this.addAtlasPanelBox(
      root,
      `m17StallAwning_${side}_${z}`,
      2.55,
      0.07,
      3.15,
      side * 4.35,
      2.43,
      z,
      signage,
      SIGN_ATLAS_AWNING,
      {
        rotZ: side * 0.18,
        m17Plate: true,
      },
    );
    // Warm double pendant bulbs under the awning + wire stems.
    for (const dz of [-0.72, 0.72]) {
      this.addCylinder(root, `m17StallWire_${side}_${z}_${dz}`, 0.025, 0.36, x, 2.13, z + dz, steel, {
        tessellation: 6,
      });
      this.addSphere(root, `m17StallBulb_${side}_${z}_${dz}`, 0.22, x, 1.94, z + dz, emissive, {
        segments: 10,
        scaling: [1.0, 1.25, 1.0],
        solidColor: "#FFD08A",
      });
      this.addCylinder(root, `m17StallBulbShade_${side}_${z}_${dz}`, 0.32, 0.12, x, 2.06, z + dz, wood, {
        tessellation: 12,
        diameterTop: 0.12,
        diameterBottom: 0.34,
      });
    }
    // Textured food-service props: bamboo steamers, stockpot, cartons (zero pastel cubes).
    const yTop = 0.96;
    for (let s = 0; s < 2; s += 1) {
      this.addCylinder(root, `m17StallSteamer_${side}_${z}_${s}`, 0.44, 0.22, x - 0.02, yTop + 0.11 + s * 0.2, z - 0.62, wood, {
        tessellation: 16,
      });
    }
    this.addCylinder(root, `m17StallSteamerLid_${side}_${z}`, 0.46, 0.05, x - 0.02, yTop + 0.54, z - 0.62, wood, {
      tessellation: 16,
      diameterTop: 0.12,
      diameterBottom: 0.46,
    });
    this.addCylinder(root, `m17StallPot_${side}_${z}`, 0.46, 0.32, x + 0.05, yTop + 0.16, z + 0.72, corr, {
      tessellation: 16,
    });
    this.addBox(root, `m17StallCartonA_${side}_${z}`, 0.46, 0.4, 0.52, x + 0.18, yTop + 0.2, z - 0.05, this.sharedPbr("pbrV2_cardboardParcel"), {
      tileMeters: 1.0,
      rotY: 0.16,
    });
  }

  private addAframeBarricade(root: TransformNode, name: string, x: number, z: number, rotY = 0): void {
    const signAtlas = this.getSignAtlasMat();
    const steel = this.sharedPbr("pbrV2_weatheredSteel");
    const board = this.addAtlasPanelBox(root, `${name}_board`, 1.35, 0.34, 0.09, x, 0.82, z, signAtlas, SIGN_PANEL_BARRICADE, {
      rotY,
    });
    board.receiveShadows = true;
    for (const sx of [-0.52, 0.52]) {
      this.addBox(root, `${name}_legA_${sx}`, 0.07, 1.0, 0.07, x + sx, 0.5, z - 0.16, steel, {
        rotX: -0.22,
        rotY,
      });
      this.addBox(root, `${name}_legB_${sx}`, 0.07, 1.0, 0.07, x + sx, 0.5, z + 0.16, steel, {
        rotX: 0.22,
        rotY,
      });
    }
  }

  private addTrafficCone(root: TransformNode, name: string, x: number, z: number): void {
    const paint = this.sharedPbr("pbrV2_vertexPaint");
    this.addBox(root, `${name}_base`, 0.42, 0.045, 0.42, x, 0.03, z, paint, { solidColor: "#111827" });
    this.addCylinder(root, `${name}_body`, 0.34, 0.62, x, 0.35, z, paint, {
      tessellation: 14,
      diameterTop: 0.045,
      diameterBottom: 0.34,
      solidColor: "#EA580C",
    });
    this.addCylinder(root, `${name}_band`, 0.2, 0.11, x, 0.4, z, paint, {
      tessellation: 14,
      diameterTop: 0.14,
      diameterBottom: 0.23,
      solidColor: "#F8FAFC",
    });
  }

  private addTempleRoof(
    root: TransformNode,
    name: string,
    cx: number,
    eaveY: number,
    cz: number,
    width: number,
    depth: number,
    roofMat: PBRMaterial,
    ridgeMat: PBRMaterial,
    withMainRidge = true,
  ): void {
    const slopeDepth = depth * 0.62;
    const rise = depth * 0.24;
    this.addBox(root, `${name}_slopeFront`, width, 0.17, slopeDepth, cx, eaveY + rise * 0.45, cz - depth * 0.26, roofMat, {
      rotX: -0.47,
      tileMeters: 1.15,
    });
    this.addBox(root, `${name}_slopeBack`, width, 0.17, slopeDepth, cx, eaveY + rise * 0.45, cz + depth * 0.26, roofMat, {
      rotX: 0.47,
      tileMeters: 1.15,
    });
    if (withMainRidge) {
      const ridgeY = eaveY + rise;
      this.addBox(root, `${name}_ridge`, width + 0.35, 0.26, 0.22, cx, ridgeY, cz, ridgeMat, {
        tileMeters: 0.9,
      });
      // Curved 燕尾脊 swallowtail horns rising at both ends.
      for (const side of [-1, 1]) {
        const x0 = cx + side * (width * 0.5 + 0.12);
        for (let seg = 0; seg < 3; seg += 1) {
          const segW = 0.52 - seg * 0.08;
          const ox = side * (0.23 + seg * 0.31);
          const oy = 0.11 + seg * 0.2 + seg * seg * 0.045;
          this.addBox(
            root,
            `${name}_horn_${side}_${seg}`,
            segW,
            0.16 - seg * 0.025,
            0.19,
            x0 + ox,
            ridgeY + oy,
            cz,
            ridgeMat,
            { rotZ: side * (0.55 + seg * 0.34), tileMeters: 0.8 },
          );
        }
      }
    }
    // Eave tile lips along front/back with upturned corner accents.
    for (const dz of [-1, 1]) {
      const eaveZ = cz + dz * depth * 0.52;
      this.addCylinder(root, `${name}_eaveBar_${dz}`, 0.14, width + 0.25, cx, eaveY - 0.05, eaveZ, roofMat, {
        tessellation: 8,
        rotZ: Math.PI * 0.5,
      });
    }
  }

  private async buildNightMarketStage(
    root: TransformNode,
    mode: "barricade" | "corridor" | "rivals" | "maintenance",
  ): Promise<void> {
    const terrazzo = this.plateMaterial("pbr_tw_nightmarket_wet_terrazzo_2k");
    const signage = this.plateMaterial("pbr_tw_nightmarket_signage_awning_atlas_2k");
    const steel = this.sharedPbr("pbrV2_weatheredSteel");
    const concrete = this.sharedPbr("pbrV2_concretePier");
    const paint = this.sharedPbr("pbrV2_vertexPaint");
    const emissive = this.sharedPbr("pbrV2_vertexEmissive");
    const signAtlas = this.getSignAtlasMat();
    const stencil = this.getStencilMat();
    const ground = this.addGround(
      root,
      "m17NightMarketTerrazzo",
      36,
      68,
      29,
      terrazzo,
      1.75,
      0.022,
    );
    ground.receiveShadows = true;

    if (mode === "barricade" || mode === "corridor") {
      const leftZs = mode === "barricade" ? [12, 33] : [11.5, 21, 30.5];
      const rightZs = mode === "barricade" ? [13, 24, 34] : [12.5, 22, 31.5];
      let idx = 0;
      for (const z of leftZs) {
        this.addMarketStall(root, -1, z, idx);
        idx += 1;
      }
      for (const z of rightZs) {
        this.addMarketStall(root, 1, z, idx);
        idx += 1;
      }
      // Sidewalk curb strips + tactile paving band for grounded streetscape.
      this.addBox(root, "m17MarketCurbL", 0.28, 0.23, 52, -6.35, 0.14, 28, concrete, { tileMeters: 1.4 });
      this.addBox(root, "m17MarketCurbR", 0.28, 0.23, 52, 6.35, 0.14, 28, concrete, { tileMeters: 1.4 });
    }

    if (mode === "barricade") {
      // Two crisp closure signage boards across the street (clear of left awning & right truck).
      for (const x of [-1.35, 1.25]) {
        for (const dx of [-1.15, 1.15]) {
          this.addBox(root, `m17ClosureGateLeg_${x}_${dx}`, 0.085, 2.35, 0.085, x + dx, 1.18, 25.6, steel, {});
        }
        this.addAtlasPanelBox(root, `m17ClosureSign_${x}`, 2.42, 1.85, 0.09, x, 1.62, 25.52, signage, SIGN_ATLAS_CLOSURE, {
          m17Plate: true,
        });
      }
      // Physical red-white A-frame barricades + orange cones replace any flat glowing strip.
      for (const [i, x] of [-2.65, 0, 2.65].entries()) {
        this.addAframeBarricade(root, `m17Aframe_${i}`, x, 22.8);
      }
      for (const [i, x] of [-3.4, -1.65, 1.65, 3.4].entries()) {
        this.addTrafficCone(root, `m17Cone_${i}`, x, 23.6 + (i % 2) * 0.3);
      }
    }

    if (mode === "rivals") {
      // Real T-intersection: cross street, zebra crosswalks, traffic signal, painted 待轉區 and blue sign.
      const asphalt = this.getM16AsphaltMaterial() ?? this.sharedPbr("pbrV2_asphaltApron");
      this.addBox(root, "m17CrossStreet", 30, 0.04, 6.4, 0, 0.048, 22.2, asphalt, {
        tileMeters: 6.5,
        m17Plate: false,
      });
      // Crosswalk across the main street (near/far bars).
      for (const z of [17.5, 27.0]) {
        for (let i = -4; i <= 4; i += 1) {
          this.addBox(root, `m17Crosswalk_${z}_${i}`, 0.46, 0.012, 2.35, i * 0.86, 0.066, z, paint, {
            solidColor: "#F1F5F9",
          });
        }
      }
      // Crosswalk across the side street.
      for (let i = -3; i <= 3; i += 1) {
        this.addBox(root, `m17CrosswalkX_${i}`, 2.2, 0.012, 0.42, 5.4, 0.066, 22.2 + i * 0.82, paint, {
          solidColor: "#F1F5F9",
        });
      }
      // Stop lines and lane arrows.
      this.addBox(root, "m17StopLineCross", 0.32, 0.012, 2.4, 8.4, 0.067, 24.0, paint, { solidColor: "#F1F5F9" });
      // White two-stage turn waiting box (機慢車左轉待轉區) with crisp stencil text.
      const bx0 = 0.1;
      const bx1 = 4.7;
      const bz0 = 19.0;
      const bz1 = 24.3;
      const bw = bx1 - bx0;
      const bd = bz1 - bz0;
      const cx = (bx0 + bx1) * 0.5;
      const cz = (bz0 + bz1) * 0.5;
      this.addBox(root, "m17TurnBoxFront", bw, 0.013, 0.15, cx, 0.07, bz1, paint, { solidColor: "#F8FAFC" });
      this.addBox(root, "m17TurnBoxBack", bw, 0.013, 0.15, cx, 0.07, bz0, paint, { solidColor: "#F8FAFC" });
      this.addBox(root, "m17TurnBoxLeft", 0.15, 0.013, bd, bx0, 0.07, cz, paint, { solidColor: "#F8FAFC" });
      this.addBox(root, "m17TurnBoxRight", 0.15, 0.013, bd, bx1, 0.07, cz, paint, { solidColor: "#F8FAFC" });
      this.addGroundDecal(root, "m17TurnBoxStencil", 4.15, 2.08, cx, bz0 + 1.35, stencil, STENCIL_PANEL_TURNBOX, 0.074, 0);
      // Blue circular 機慢車兩段式左轉 sign hung from the signal mast, clear of the shop awning.
      this.addBox(root, "m17TwoStageHanger", 0.08, 0.38, 0.08, -3.55, 3.31, 25.3, steel, {});
      this.addBox(root, "m17TwoStageArm", 1.0, 0.08, 0.08, -3.55, 3.53, 25.3, steel, {});
      this.addAtlasPanelBox(root, "m17TwoStageBlueSign", 1.05, 1.05, 0.06, -3.55, 2.92, 25.2, stencil, STENCIL_PANEL_TWOSTAGE_SIGN);
      // Traffic signal on intersection corner with visible red/yellow/green lenses.
      this.addCylinder(root, "m17SignalPole", 0.16, 3.7, -5.0, 1.88, 25.4, steel, { tessellation: 12 });
      this.addBox(root, "m17SignalArm", 3.6, 0.1, 0.1, -3.3, 3.55, 25.4, steel, {});
      this.addBox(root, "m17SignalHousing", 0.42, 1.12, 0.24, -1.65, 3.1, 25.3, steel, {});
      // Mutually exclusive signal phase: solid red active, amber/green unlit dark lenses.
      for (let i = 0; i < 3; i += 1) {
        const active = i === 0;
        this.addCylinder(root, `m17SignalLens_${i}`, 0.26, 0.06, -1.65, 3.44 - i * 0.34, 25.15, active ? emissive : paint, {
          tessellation: 14,
          rotX: Math.PI * 0.5,
          solidColor: active ? "#FF2A1E" : "#11151B",
        });
      }
      // Four real 125cc rival scooters with seated helmeted riders in/near the turn box.
      await this.addRivalScooterReal(root, "m17Rival0Pacific", 2.35, 22.1, -Math.PI * 0.5, RIVAL_BRAND_PACIFIC);
      await this.addRivalScooterReal(root, "m17Rival1Huadong", 2.55, 23.95, -Math.PI * 0.5, RIVAL_BRAND_HUADONG);
      await this.addRivalScooterReal(root, "m17Rival2Pacific", 3.55, 20.15, -Math.PI * 0.5, RIVAL_BRAND_PACIFIC);
      await this.addRivalScooterReal(root, "m17Rival3Huadong", -1.55, 18.9, 0.12, RIVAL_BRAND_HUADONG);
    }

    if (mode === "maintenance") {
      const wood = this.getStallWoodMat();
      const corr = this.sharedPbr("pbrV2_corrugatedRoof");
      const wall = this.sharedPbr("pbrV2_concreteWall");
      // Open-bay shop facade with raised roll-up shutter and warm-lit interior.
      const shopWallZ = 27.0;
      this.addBox(root, "m17ShopWallL", 3.85, 4.7, 0.38, -4.68, 2.35, shopWallZ, wall, { tileMeters: 2.2 });
      this.addBox(root, "m17ShopWallR", 3.85, 4.7, 0.38, 4.68, 2.35, shopWallZ, wall, { tileMeters: 2.2 });
      this.addBox(root, "m17ShopWallTop", 5.6, 1.95, 0.38, 0, 3.73, shopWallZ, wall, { tileMeters: 2.2 });
      // Break up the monolithic concrete facade with brick cladding, neighbouring shophouses, shutters, AC units and lamps.
      const brick = this.getBrickWallMat();
      this.addBox(root, "m17ShopBrickL", 3.72, 4.56, 0.08, -4.68, 2.35, 26.79, brick, { tileMeters: 1.25 });
      this.addBox(root, "m17ShopBrickR", 3.72, 4.56, 0.08, 4.68, 2.35, 26.79, brick, { tileMeters: 1.25 });
      for (const side of [-1, 1]) {
        this.addBox(root, `m17ShopBrickAc_${side}`, 0.82, 0.52, 0.34, side * 4.65, 2.72, 26.62, steel, {});
        this.addBox(root, `m17ShopBrickAcGrille_${side}`, 0.58, 0.36, 0.04, side * 4.65, 2.72, 26.43, corr, { tileMeters: 0.8 });
        this.addBox(root, `m17ShopBrickConduit_${side}`, 0.06, 3.8, 0.06, side * 6.05, 2.15, 26.68, steel, {});
        this.addBox(root, `m17ShopBrickMeter_${side}`, 0.3, 0.42, 0.16, side * 5.55, 1.95, 26.68, steel, {});
        // Neutral barred utility window instead of food-stall signage on the scooter shop brick wall.
        this.addBox(root, `m17ShopBrickWindowFrame_${side}`, 1.05, 1.28, 0.08, side * 4.55, 1.55, 26.72, concrete, { tileMeters: 1.0 });
        this.addBox(root, `m17ShopBrickWindowGlass_${side}`, 0.86, 1.08, 0.05, side * 4.55, 1.55, 26.66, this.sharedPbr("pbrV2_glassRefl"), {});
        for (let g = -1; g <= 1; g += 1) {
          this.addBox(root, `m17ShopBrickWindowBarV_${side}_${g}`, 0.045, 1.08, 0.05, side * 4.55 + g * 0.24, 1.55, 26.61, steel, {});
          this.addBox(root, `m17ShopBrickWindowBarH_${side}_${g}`, 0.86, 0.045, 0.05, side * 4.55, 1.55 + g * 0.3, 26.61, steel, {});
        }
      }
      this.addBox(root, "m17ShopPilasterL", 0.34, 4.72, 0.34, -6.55, 2.36, 26.72, concrete, { tileMeters: 1.6 });
      this.addBox(root, "m17ShopPilasterR", 0.34, 4.72, 0.34, 6.55, 2.36, 26.72, concrete, { tileMeters: 1.6 });
      for (const side of [-1, 1]) {
        const nx = side * 10.6;
        this.addBox(root, `m17ShopNeighborWall_${side}`, 8.0, 5.0, 6.0, nx, 2.5, 30.0, brick, { tileMeters: 1.3 });
        this.addBox(root, `m17ShopNeighborRoof_${side}`, 8.3, 0.16, 6.3, nx, 5.08, 30.0, corr, { tileMeters: 2.0 });
        this.addBox(root, `m17ShopNeighborShutter_${side}`, 3.5, 3.05, 0.12, nx - side * 0.4, 1.62, 26.94, corr, { tileMeters: 1.1 });
        this.addBox(root, `m17ShopNeighborShutterBox_${side}`, 3.7, 0.34, 0.28, nx - side * 0.4, 3.26, 26.86, steel, {});
        this.addAtlasPanelBox(root, `m17ShopNeighborAwning_${side}`, 4.1, 0.07, 1.25, nx - side * 0.4, 3.62, 26.3, signage, SIGN_ATLAS_AWNING, {
          rotX: 0.16,
          m17Plate: true,
        });
        this.addBox(root, `m17ShopNeighborSign_${side}`, 2.55, 0.64, 0.09, nx - side * 0.4, 4.22, 26.88, steel, {});
        this.addBox(root, `m17ShopNeighborSignFace_${side}`, 2.35, 0.46, 0.04, nx - side * 0.4, 4.22, 26.82, corr, { tileMeters: 1.4 });
        // AC outdoor unit + bracket + meter box.
        this.addBox(root, `m17ShopAcUnit_${side}`, 0.86, 0.56, 0.36, nx + side * 2.55, 3.45, 26.62, steel, {});
        this.addBox(root, `m17ShopAcGrille_${side}`, 0.62, 0.4, 0.04, nx + side * 2.55, 3.45, 26.42, corr, { tileMeters: 0.8 });
        this.addBox(root, `m17ShopMeter_${side}`, 0.34, 0.46, 0.18, nx + side * 1.9, 2.05, 26.72, steel, {});
        this.addBox(root, `m17ShopUtilityPanel_${side}`, 0.78, 1.05, 0.05, nx - side * 2.35, 2.15, 26.88, corr, { tileMeters: 1.0 });
      }
      // Right-edge streetlamp silhouette and warm lamp pool kill the black void.
      this.addCylinder(root, "m17ShopStreetLampPole", 0.14, 4.9, 8.35, 2.45, 25.55, steel, { tessellation: 10 });
      this.addBox(root, "m17ShopStreetLampArm", 1.15, 0.09, 0.09, 7.82, 4.78, 25.55, steel, {});
      this.addSphere(root, "m17ShopStreetLampHead", 0.32, 7.32, 4.62, 25.55, emissive, {
        segments: 10,
        scaling: [1.0, 0.72, 1.0],
        solidColor: "#FFE2A8",
      });
      this.addBox(root, "m17ShopWallLamp", 0.34, 0.14, 0.16, -5.85, 3.05, 26.62, emissive, { solidColor: "#FFE2A8" });
      this.addBox(root, "m17ShopWallLampR", 0.34, 0.14, 0.16, 5.85, 3.05, 26.62, emissive, { solidColor: "#FFE2A8" });
      this.addBox(root, "m17ShopInteriorFloor", 5.45, 0.12, 7.4, 0, 0.075, 30.55, concrete, { tileMeters: 1.6 });
      this.addBox(root, "m17ShopBackWall", 5.6, 2.95, 0.34, 0, 1.48, 34.1, wall, { tileMeters: 2.0 });
      this.addBox(root, "m17ShopInteriorL", 0.28, 2.95, 7.3, -2.72, 1.48, 30.55, wall, { tileMeters: 2.0 });
      this.addBox(root, "m17ShopInteriorR", 0.28, 2.95, 7.3, 2.72, 1.48, 30.55, wall, { tileMeters: 2.0 });
      this.addBox(root, "m17ShopCeiling", 5.7, 0.18, 7.4, 0, 2.91, 30.55, wall, { tileMeters: 2.4 });
      // Rolled-up corrugated shutter drum at the top of the open bay.
      this.addCylinder(root, "m17ShopShutterRoll", 0.46, 5.2, 0, 2.66, 26.78, corr, {
        tessellation: 16,
        rotZ: Math.PI * 0.5,
      });
      this.addBox(root, "m17ShopShutterSlat", 5.2, 0.26, 0.08, 0, 2.43, 26.78, corr, { tileMeters: 1.2 });
      // 東榮機車行 main signboard + awning clearly below signboard.
      this.addAtlasPanelBox(root, "m17ShopSign", 4.75, 1.12, 0.13, 0, 3.45, 26.74, signage, SIGN_ATLAS_SHOP, {
        m17Plate: true,
      });
      this.addAtlasPanelBox(root, "m17ShopAwning", 5.55, 0.07, 1.92, 0, 2.72, 26.05, signage, SIGN_ATLAS_AWNING, {
        rotX: 0.16,
        m17Plate: true,
      });
      // Interior warm light trough + tool pegboard & workbench.
      this.addBox(root, "m17ShopCeilingLamp", 3.4, 0.05, 0.24, 0, 2.79, 29.8, emissive, {
        solidColor: "#FFE2A8",
      });
      this.addBox(root, "m17ShopWorkbench", 2.15, 0.86, 0.78, 1.5, 0.56, 31.6, wood, { tileMeters: 1.2 });
      this.addBox(root, "m17ShopWorkbenchTop", 2.3, 0.08, 0.9, 1.5, 1.02, 31.6, steel, {});
      this.addBox(root, "m17ShopToolCabinet", 1.15, 1.35, 0.56, 1.75, 0.78, 33.55, steel, { tileMeters: 1.2 });
      for (let d = 0; d < 3; d += 1) {
        this.addBox(root, `m17ShopDrawer_${d}`, 1.02, 0.3, 0.05, 1.75, 0.38 + d * 0.36, 33.25, corr, { tileMeters: 0.8 });
        this.addBox(root, `m17ShopDrawerHandle_${d}`, 0.42, 0.035, 0.05, 1.75, 0.4 + d * 0.36, 33.21, steel, {});
      }
      // Oil-drum rack + visible oil-bottle shelf on the left front side of the bay.
      this.addBox(root, "m17ShopOilRack", 1.55, 0.22, 0.8, -1.65, 0.25, 31.55, steel, {});
      for (const [i, dx] of [-0.36, 0.36].entries()) {
        this.addCylinder(root, `m17ShopOilDrum_${i}`, 0.52, 0.82, -1.65 + dx, 0.77, 31.55, steel, { tessellation: 14 });
        this.addCylinder(root, `m17ShopOilDrumRim_${i}`, 0.54, 0.06, -1.65 + dx, 1.18, 31.55, steel, { tessellation: 14 });
      }
      this.addBox(root, "m17ShopOilBottleShelf", 1.45, 0.08, 0.36, -1.65, 1.34, 30.35, wood, { tileMeters: 1.0 });
      for (let i = 0; i < 4; i += 1) {
        this.addCylinder(root, `m17ShopOilBottle_${i}`, 0.16, 0.42, -2.2 + i * 0.36, 1.59, 30.35, this.sharedPbr("pbrV2_glassRefl"), {
          tessellation: 10,
        });
        this.addCylinder(root, `m17ShopOilCap_${i}`, 0.09, 0.09, -2.2 + i * 0.36, 1.84, 30.35, wood, { tessellation: 8 });
        this.addCylinder(root, `m17ShopOilLabel_${i}`, 0.165, 0.16, -2.2 + i * 0.36, 1.57, 30.35, wood, { tessellation: 10 });
      }
      // Tire stand on the left back wall with 3 textured tires clearly visible above the drums.
      this.addBox(root, "m17ShopTireRackFrame", 1.85, 0.14, 0.6, -1.35, 0.35, 32.95, steel, {});
      for (const sx of [-0.92, 0.92]) {
        this.addBox(root, `m17ShopTireRackPost_${sx}`, 0.1, 2.25, 0.1, -1.35 + sx, 1.45, 32.95, steel, {});
      }
      for (let i = 0; i < 3; i += 1) {
        this.addBox(root, `m17ShopTireRackBar_${i}`, 1.95, 0.08, 0.08, -1.35, 1.25 + i * 0.5, 32.95, steel, {});
      }
      const tireMat = this.getTireRubberMat();
      for (let i = 0; i < 3; i += 1) {
        const tx = -1.35 + (i - 1) * 0.6;
        const ty = 1.28 + i * 0.5;
        const torus = MeshBuilder.CreateTorus(`m17ShopTire_${i}`, { diameter: 0.5, thickness: 0.2, tessellation: 22 }, this.scene);
        torus.position.set(tx, ty, 32.7);
        torus.rotation.x = Math.PI * 0.5;
        torus.material = tireMat;
        torus.isPickable = false;
        this.registerMesh(torus, root, false);
        this.addCylinder(root, `m17ShopTireRim_${i}`, 0.34, 0.17, tx, ty, 32.66, steel, {
          tessellation: 18,
          rotX: Math.PI * 0.5,
        });
        this.addCylinder(root, `m17ShopTireHub_${i}`, 0.13, 0.2, tx, ty, 32.62, steel, {
          tessellation: 12,
          rotX: Math.PI * 0.5,
        });
      }
      // Hydraulic scooter lift platform (the scooter itself is staged by M16 at local y=0.39).
      this.addBox(root, "m17ShopLiftBase", 1.65, 0.14, 2.65, 0.2, 0.15, 29.3, steel, { tileMeters: 1.4 });
      this.addBox(root, "m17ShopLiftDeck", 1.55, 0.12, 2.5, 0.2, 0.32, 29.3, corr, { tileMeters: 1.2 });
      this.addBox(root, "m17ShopLiftPost", 0.26, 0.26, 0.26, 0.2, 0.23, 30.25, steel, {});
      this.addBox(root, "m17ShopLiftRamp", 1.45, 0.08, 0.9, 0.2, 0.19, 27.75, steel, { rotX: 0.2 });
      // Relaxed veteran mechanic: slate polo, tan apron, amber cap, bent elbows holding a wrench.
      const mechGroup = new TransformNode("m17ShopMechanicGroup", this.scene);
      mechGroup.position.set(-1.2, 0.04, 29.55);
      mechGroup.rotation.y = Math.PI * 0.5;
      mechGroup.parent = root;
      this.stageNodes.push(mechGroup);
      const paintMat = this.sharedPbr("pbrV2_vertexPaint");
      const darkGear = this.getM16DarkTrimMat();
      const polo = "#3E5F7A";
      this.addCapsule(mechGroup, "m17ShopMechanicTorso", 0.18, 0.62, 0, 1.16, 0.02, paintMat, {
        rotX: 0.1,
        scaling: [1.08, 1.0, 0.84],
        solidColor: polo,
      });
      this.addBox(mechGroup, "m17ShopMechanicCollar", 0.3, 0.09, 0.2, 0, 1.43, 0.04, paintMat, {
        solidColor: "#2B465C",
        rotX: 0.1,
      });
      this.addBox(mechGroup, "m17ShopMechanicHem", 0.34, 0.08, 0.2, 0, 0.91, 0.03, paintMat, {
        solidColor: "#2B465C",
      });
      for (const side of [-1, 1]) {
        this.addBox(mechGroup, `m17ShopMechanicShoulder_${side}`, 0.16, 0.12, 0.22, side * 0.2, 1.34, 0.03, paintMat, {
          solidColor: "#34536E",
          rotZ: side * -0.18,
        });
      }
      this.addCapsule(mechGroup, "m17ShopMechanicApron", 0.2, 0.46, 0, 1.08, 0.18, paintMat, {
        rotX: 0.1,
        scaling: [1.0, 1.0, 0.22],
        solidColor: "#8A5C35",
      });
      this.addBox(mechGroup, "m17ShopMechanicApronBib", 0.27, 0.26, 0.055, 0, 1.46, 0.18, paintMat, {
        solidColor: "#9A6B3F",
        rotX: 0.1,
      });
      this.addBox(mechGroup, "m17ShopMechanicApronStrapL", 0.045, 0.46, 0.035, -0.11, 1.32, 0.12, paintMat, {
        solidColor: "#4B3320",
        rotX: -0.42,
      });
      this.addBox(mechGroup, "m17ShopMechanicApronStrapR", 0.045, 0.46, 0.035, 0.11, 1.32, 0.12, paintMat, {
        solidColor: "#4B3320",
        rotX: -0.42,
      });
      this.addCylinder(mechGroup, "m17ShopMechanicNeck", 0.11, 0.12, 0, 1.5, 0.03, paintMat, {
        tessellation: 8,
        solidColor: "#B9835F",
      });
      this.addSphere(mechGroup, "m17ShopMechanicHead", 0.27, 0, 1.63, 0.04, paintMat, {
        segments: 12,
        scaling: [0.94, 1.08, 0.98],
        solidColor: "#A97656",
      });
      this.addBox(mechGroup, "m17ShopMechanicSafetyGlasses", 0.23, 0.06, 0.07, 0, 1.67, 0.16, this.sharedPbr("pbrV2_glassRefl"), {});
      this.addBox(mechGroup, "m17ShopMechanicChinStrap", 0.2, 0.045, 0.12, 0, 1.55, 0.08, darkGear, {});
      this.addSphere(mechGroup, "m17ShopMechanicCap", 0.29, 0, 1.76, 0.02, paintMat, {
        segments: 12,
        scaling: [1.0, 0.52, 1.0],
        solidColor: "#96611E",
      });
      this.addBox(mechGroup, "m17ShopMechanicCapBrim", 0.25, 0.035, 0.18, 0, 1.73, 0.19, paintMat, {
        solidColor: "#22262C",
      });
      for (const side of [-1, 1]) {
        const elbowX = side * 0.26;
        const elbowY = 1.12;
        const elbowZ = 0.18;
        const handX = side * 0.17;
        const handY = 0.98;
        const handZ = 0.39;
        const upper = this.addLimb(mechGroup, `m17ShopMechanicUpperArm_${side}`, side * 0.2, 1.35, 0.02, elbowX, elbowY, elbowZ, 0.062, paintMat);
        setUniformVertexColor(upper, polo);
        const fore = this.addLimb(mechGroup, `m17ShopMechanicForearm_${side}`, elbowX, elbowY, elbowZ, handX, handY, handZ, 0.052, paintMat);
        setUniformVertexColor(fore, "#B9835F");
        this.addSphere(mechGroup, `m17ShopMechanicElbow_${side}`, 0.115, elbowX, elbowY, elbowZ, paintMat, {
          segments: 8,
          solidColor: polo,
        });
        this.addSphere(mechGroup, `m17ShopMechanicHand_${side}`, 0.105, handX, handY, handZ + 0.02, paintMat, {
          segments: 8,
          solidColor: "#B9835F",
        });
        const legX = side * 0.16;
        const legZ = side < 0 ? 0.08 : -0.06;
        this.addLimb(mechGroup, `m17ShopMechanicLeg_${side}`, side * 0.14, 0.88, 0, legX, 0.14, legZ, 0.072, darkGear);
        this.addBox(mechGroup, `m17ShopMechanicBoot_${side}`, 0.15, 0.13, 0.28, legX, 0.075, legZ + 0.04, darkGear, {});
      }
      // Steel combination wrench held in the right hand toward the scooter.
      this.addBox(mechGroup, "m17ShopMechanicWrench", 0.055, 0.36, 0.045, 0.17, 1.02, 0.46, steel, { rotX: 0.35, rotZ: 0.18 });
      this.addBox(mechGroup, "m17ShopMechanicWrenchJaw", 0.12, 0.09, 0.05, 0.17, 1.2, 0.52, steel, { rotX: 0.35, rotZ: 0.18 });
      // Small red toolbox on the workbench.
      this.addBox(root, "m17ShopToolbox", 0.62, 0.28, 0.36, 1.35, 1.2, 31.5, corr, { tileMeters: 0.8 });
      this.addBox(root, "m17ShopToolboxLatch", 0.12, 0.06, 0.04, 1.35, 1.34, 31.3, steel, {});
    }
  }

  // -------------------------------------------------------------------------
  // Taiwanese 廟埕 temple courtyard (S5)
  // -------------------------------------------------------------------------
  private buildTempleStage(root: TransformNode): void {
    const temple = this.plateMaterial("pbr_tw_temple_hongzhuan_granite_2k");
    const brickWall = this.getBrickWallMat();
    const roofMat = this.getTempleRoofMat();
    const doorMat = this.getTempleDoorMat();
    const bronze = this.getBronzeMat();
    const signAtlas = this.getSignAtlasMat();
    const concrete = this.sharedPbr("pbrV2_concretePier");
    const emissive = this.sharedPbr("pbrV2_vertexEmissive");
    const wood = this.getStallWoodMat();
    const ground = this.addGround(root, "m17TempleCourtyard", 34, 80, 27, temple, 1.75, 0.022);
    ground.receiveShadows = true;

    // Courtyard side walls in dedicated running-bond red brick (no granite bands).
    for (const side of [-1, 1]) {
      this.addBox(root, `m17TempleWallSide_${side}`, 0.55, 3.2, 60, side * 10.4, 1.62, 33, brickWall, {
        tileMeters: 1.25,
      });
      this.addBox(root, `m17TempleWallBase_${side}`, 0.72, 0.42, 60.2, side * 10.4, 0.21, 33, concrete, {
        tileMeters: 1.5,
      });
      this.addBox(root, `m17TempleWallCap_${side}`, 0.86, 0.2, 60.4, side * 10.4, 3.32, 33, concrete, {
        tileMeters: 1.4,
      });
      // Front wall wings beside the gate.
      this.addBox(root, `m17TempleFrontWing_${side}`, 6.9, 3.2, 0.55, side * 7.0, 1.62, 43.9, brickWall, {
        tileMeters: 1.25,
      });
      this.addBox(root, `m17TempleFrontWingBase_${side}`, 7.05, 0.42, 0.7, side * 7.0, 0.21, 43.9, concrete, {
        tileMeters: 1.5,
      });
      this.addBox(root, `m17TempleFrontWingCap_${side}`, 7.1, 0.2, 0.84, side * 7.0, 3.32, 43.9, concrete, {
        tileMeters: 1.4,
      });
      // Gate columns & plinths.
      this.addBox(root, `m17TempleGatePlinth_${side}`, 1.35, 0.55, 1.35, side * 3.15, 0.29, 43.85, concrete, {
        tileMeters: 1.3,
      });
      this.addCylinder(root, `m17TempleGateColumn_${side}`, 0.76, 4.45, side * 3.15, 2.75, 43.85, concrete, {
        tessellation: 16,
      });
      this.addBox(root, `m17TempleGateColumnCap_${side}`, 1.06, 0.26, 1.06, side * 3.15, 5.08, 43.85, concrete, {
        tileMeters: 1.2,
      });
    }
    // Perimeter wall trim: brick pilasters, warm wall lanterns and leafy trees peeking over the walls.
    const wallFoliage = this.sharedPbr("pbrV2_foliageAlpha");
    for (const side of [-1, 1]) {
      for (const z of [8, 16, 24, 32, 40, 48]) {
        this.addBox(root, `m17TempleWallPilaster_${side}_${z}`, 0.36, 3.34, 0.64, side * 10.12, 1.67, z, concrete, {
          tileMeters: 1.4,
        });
        this.addBox(root, `m17TempleWallPilasterCap_${side}_${z}`, 0.48, 0.18, 0.78, side * 10.12, 3.42, z, concrete, {
          tileMeters: 1.2,
        });
      }
      for (const z of [20, 34, 48]) {
        this.addCylinder(root, `m17TempleWallLanternChain_${side}_${z}`, 0.035, 0.34, side * 9.92, 3.12, z, concrete, { tessellation: 6 });
        this.addSphere(root, `m17TempleWallLantern_${side}_${z}`, 0.46, side * 9.92, 2.84, z, emissive, {
          segments: 12,
          scaling: [0.95, 1.2, 0.95],
          solidColor: "#B91C1C",
        });
        this.addCylinder(root, `m17TempleWallLanternCap_${side}_${z}`, 0.2, 0.08, side * 9.92, 3.09, z, bronze, { tessellation: 10 });
        this.addCylinder(root, `m17TempleWallLanternTassel_${side}_${z}`, 0.055, 0.3, side * 9.92, 2.52, z, emissive, {
          tessellation: 8,
          solidColor: "#B91C1C",
        });
      }
      for (const z of [10, 26, 42]) {
        for (let c = 0; c < 2; c += 1) {
          const pl = MeshBuilder.CreatePlane(
            `m17TempleWallFoliage_${side}_${z}_${c}`,
            { width: 4.4, height: 4.2, sideOrientation: Mesh.DOUBLESIDE },
            this.scene,
          );
          pl.position.set(side * 11.8, 4.55, z);
          pl.rotation.y = c * Math.PI * 0.5 + (z % 7) * 0.13;
          pl.material = wallFoliage;
          pl.isPickable = false;
          this.registerMesh(pl, root, false);
        }
      }
    }
    this.addBox(root, "m17TempleGateLintel", 7.45, 0.72, 0.7, 0, 4.72, 43.85, brickWall, {
      tileMeters: 1.25,
    });
    // Roofed gate with curved 燕尾脊 tiles + gilded plaque.
    this.addTempleRoof(root, "m17TempleGateRoof", 0, 5.56, 43.85, 9.1, 3.05, roofMat, roofMat, true);
    this.addAtlasPanelBox(root, "m17TemplePlaque", 2.75, 1.12, 0.14, 0, 4.35, 43.42, signAtlas, SIGN_PANEL_PLAQUE);
    // Red double timber doors with brass studs / ring.
    this.addBox(root, "m17TempleDoorThreshold", 5.35, 0.16, 1.2, 0, 0.09, 43.65, concrete, { tileMeters: 1.1 });
    this.addAtlasPanelBox(root, "m17TempleDoorL", 2.62, 4.06, 0.16, -1.32, 2.12, 43.62, doorMat, [0, 0, 1, 1]);
    this.addAtlasPanelBox(root, "m17TempleDoorR", 2.62, 4.06, 0.16, 1.32, 2.12, 43.62, doorMat, [0, 0, 1, 1]);
    this.addBox(root, "m17TempleDoorSeam", 0.09, 4.05, 0.2, 0, 2.12, 43.55, concrete, { tileMeters: 0.6 });

    // Main hall volume behind the gate wall + ornate Taiwanese temple facade, warm lacquer columns & double-eave roof.
    const paint = this.sharedPbr("pbrV2_vertexPaint");
    const columnRed = "#9B2E25";
    const goldTrim = "#D4A23C";
    const beamRed = "#6E1F18";
    this.addBox(root, "m17TempleMainHallBody", 15.2, 6.1, 7.2, 0, 3.07, 54.2, brickWall, {
      tileMeters: 1.35,
    });
    this.addBox(root, "m17TempleMainHallBase", 15.8, 0.55, 7.8, 0, 0.28, 54.2, concrete, {
      tileMeters: 1.7,
    });
    // Side columns: warm vermilion lacquer shafts with stone plinths and gilded bronze collars.
    for (const side of [-1, 1]) {
      for (const z of [51.1, 54.2, 57.3]) {
        this.addCylinder(root, `m17TempleHallColBase_${side}_${z}`, 0.84, 0.34, side * 7.05, 0.46, z, concrete, {
          tessellation: 14,
        });
        this.addCylinder(root, `m17TempleHallColumn_${side}_${z}`, 0.62, 5.45, side * 7.05, 3.33, z, paint, {
          tessellation: 16,
          solidColor: columnRed,
        });
        this.addCylinder(root, `m17TempleHallColCollar_${side}_${z}`, 0.72, 0.14, side * 7.05, 1.18, z, bronze, {
          tessellation: 16,
        });
        this.addCylinder(root, `m17TempleHallColCollarTop_${side}_${z}`, 0.74, 0.16, side * 7.05, 5.58, z, bronze, {
          tessellation: 16,
        });
      }
    }
    // Front portico: four red lacquer columns on stone drums carrying the front eave beam.
    for (const cx of [-6.35, -2.85, 2.85, 6.35]) {
      this.addCylinder(root, `m17TempleHallPorticoDrum_${cx}`, 0.82, 0.3, cx, 0.42, 50.2, concrete, { tessellation: 14 });
      this.addCylinder(root, `m17TempleHallPorticoCol_${cx}`, 0.56, 5.35, cx, 3.24, 50.2, paint, {
        tessellation: 16,
        solidColor: columnRed,
      });
      this.addCylinder(root, `m17TempleHallPorticoCollar_${cx}`, 0.66, 0.13, cx, 1.16, 50.2, bronze, { tessellation: 14 });
      this.addCylinder(root, `m17TempleHallPorticoCap_${cx}`, 0.76, 0.2, cx, 5.94, 50.2, bronze, { tessellation: 14 });
    }
    // Carved front entablature / frieze across the portico.
    this.addBox(root, "m17TempleHallVerandaBeam", 13.9, 0.42, 0.46, 0, 5.18, 50.38, paint, { solidColor: beamRed });
    this.addBox(root, "m17TempleHallVerandaGoldBand", 13.5, 0.1, 0.5, 0, 5.18, 50.33, bronze, {});
    this.addBox(root, "m17TempleHallVerandaLintel", 13.6, 0.34, 0.4, 0, 4.74, 50.48, wood, { tileMeters: 1.2 });
    // Painted frieze panels between portico columns (red / teal / ochre heritage palette).
    const friezeColors = ["#A83328", "#1F5F78", "#C08A2F", "#1F5F78", "#A83328"];
    for (let i = 0; i < 5; i += 1) {
      const fx = -5.1 + i * 2.55;
      this.addBox(root, `m17TempleHallFrieze_${i}`, 1.92, 0.44, 0.12, fx, 4.74, 50.26, paint, {
        solidColor: friezeColors[i]!,
      });
      this.addBox(root, `m17TempleHallFriezeTrim_${i}`, 2.04, 0.08, 0.12, fx, 4.96, 50.2, bronze, {});
      this.addBox(root, `m17TempleHallFriezeTrimB_${i}`, 2.04, 0.08, 0.12, fx, 4.52, 50.2, bronze, {});
    }
    // Carved timber lattice windows flanking the red double doors.
    for (const side of [-1, 1]) {
      for (const wx of [3.55, 5.95]) {
        const x = side * wx;
        this.addBox(root, `m17TempleHallWindowFrame_${side}_${wx}`, 1.55, 2.05, 0.14, x, 2.72, 50.53, wood, { tileMeters: 1.0 });
        this.addBox(root, `m17TempleHallWindowGlass_${side}_${wx}`, 1.26, 1.74, 0.08, x, 2.72, 50.44, paint, { solidColor: "#19222B" });
        for (let g = -1; g <= 1; g += 1) {
          this.addBox(root, `m17TempleHallWindowBarV_${side}_${wx}_${g}`, 0.055, 1.74, 0.06, x + g * 0.4, 2.72, 50.39, bronze, {});
          this.addBox(root, `m17TempleHallWindowBarH_${side}_${wx}_${g}`, 1.26, 0.055, 0.06, x, 2.72 + g * 0.52, 50.39, bronze, {});
        }
      }
    }
    // Carved cypress double doors with bronze studs.
    this.addAtlasPanelBox(root, "m17TempleHallDoorL", 1.65, 3.5, 0.14, -0.86, 2.05, 50.56, doorMat, [0, 0, 1, 1]);
    this.addAtlasPanelBox(root, "m17TempleHallDoorR", 1.65, 3.5, 0.14, 0.86, 2.05, 50.56, doorMat, [0, 0, 1, 1]);
    this.addBox(root, "m17TempleHallDoorPilaster", 0.18, 3.7, 0.24, 0, 2.2, 50.48, bronze, {});
    // Dougong bracket clusters under the lower front eave.
    for (let i = 0; i < 11; i += 1) {
      const bx = -6.5 + i * 1.3;
      this.addBox(root, `m17TempleHallDougongA_${i}`, 0.46, 0.16, 0.42, bx, 5.92, 49.95, paint, { solidColor: "#8E2A20" });
      this.addBox(root, `m17TempleHallDougongB_${i}`, 0.7, 0.15, 0.36, bx, 6.08, 49.86, wood, { tileMeters: 0.8 });
      this.addBox(root, `m17TempleHallDougongC_${i}`, 0.3, 0.16, 0.45, bx, 6.23, 49.78, paint, {
        solidColor: goldTrim,
      });
    }
    this.addTempleRoof(root, "m17TempleMainHallRoofLower", 0, 6.2, 54.2, 18.4, 9.0, roofMat, roofMat, true);
    // Upper storey: timbered front frieze + carved plaque + lattice panels + smaller upper roof.
    this.addBox(root, "m17TempleMainHallUpperTier", 10.6, 2.4, 4.4, 0, 8.45, 54.2, brickWall, {
      tileMeters: 1.3,
    });
    this.addBox(root, "m17TempleHallUpperBeam", 10.3, 0.3, 0.32, 0, 7.58, 51.94, paint, { solidColor: beamRed });
    this.addBox(root, "m17TempleHallUpperBeamGold", 10.0, 0.09, 0.34, 0, 7.58, 51.9, bronze, {});
    for (const side of [-1, 1]) {
      this.addBox(root, `m17TempleHallUpperPanel_${side}`, 2.1, 1.18, 0.16, side * 3.35, 8.72, 51.93, wood, { tileMeters: 1.0 });
      this.addBox(root, `m17TempleHallUpperPanelGlass_${side}`, 1.78, 0.9, 0.08, side * 3.35, 8.72, 51.84, paint, {
        solidColor: "#17232E",
      });
      for (let g = -1; g <= 1; g += 1) {
        this.addBox(root, `m17TempleHallUpperBar_${side}_${g}`, 0.055, 0.9, 0.06, side * 3.35 + g * 0.52, 8.72, 51.79, bronze, {});
      }
      this.addBox(root, `m17TempleHallUpperPost_${side}`, 0.26, 2.28, 0.36, side * 5.02, 8.45, 51.94, paint, {
        solidColor: columnRed,
      });
      this.addBox(root, `m17TempleHallUpperPostIn_${side}`, 0.22, 2.28, 0.32, side * 1.75, 8.45, 51.94, paint, {
        solidColor: columnRed,
      });
    }
    this.addBox(root, "m17TempleHallUpperPlaqueFrame", 2.3, 1.02, 0.18, 0, 8.82, 51.9, wood, { tileMeters: 1.0 });
    this.addBox(root, "m17TempleHallUpperPlaque", 1.98, 0.74, 0.12, 0, 8.82, 51.78, bronze, {});
    for (let i = 0; i < 7; i += 1) {
      const bx = -5.1 + i * 1.7;
      this.addBox(root, `m17TempleHallUpperDougongA_${i}`, 0.44, 0.14, 0.38, bx, 9.28, 51.26, paint, { solidColor: "#8E2A20" });
      this.addBox(root, `m17TempleHallUpperDougongB_${i}`, 0.66, 0.13, 0.32, bx, 9.42, 51.18, wood, { tileMeters: 0.8 });
    }
    this.addTempleRoof(root, "m17TempleMainHallRoofUpper", 0, 9.58, 54.2, 13.2, 6.0, roofMat, roofMat, true);
    // Ridge 剪黏 ornaments: central gilded pearl, colourful ceramic finials & ridge-end curls.
    this.addSphere(root, "m17TempleUpperRidgePearl", 0.62, 0, 11.46, 54.2, bronze, { segments: 14 });
    this.addCylinder(root, "m17TempleUpperRidgePearlBase", 0.74, 0.16, 0, 11.14, 54.2, wood, { tessellation: 14 });
    for (const side of [-1, 1]) {
      this.addSphere(root, `m17TempleUpperRidgeFinial_${side}`, 0.34, side * 4.6, 11.2, 54.2, bronze, { segments: 12 });
      this.addSphere(root, `m17TempleUpperRidgeOrb_${side}`, 0.26, side * 2.7, 11.18, 54.2, paint, {
        segments: 12,
        solidColor: side < 0 ? "#1F6F8B" : "#C05621",
      });
      this.addCylinder(root, `m17TempleUpperRidgeCurl_${side}`, 0.16, 0.72, side * 6.45, 11.34, 54.2, bronze, {
        tessellation: 10,
        rotZ: side * -0.55,
      });
      this.addSphere(root, `m17TempleLowerEaveTip_${side}`, 0.22, side * 9.1, 6.72, 49.65, bronze, { segments: 10 });
    }

    // Hanging crimson lanterns with gold caps & tassels at gate and main hall.
    for (const x of [-2.15, 2.15]) {
      this.addCylinder(root, `m17TempleLanternChain_${x}`, 0.035, 0.35, x, 4.86, 42.7, concrete, { tessellation: 6 });
      this.addSphere(root, `m17TempleLantern_${x}`, 0.58, x, 4.34, 42.7, emissive, {
        segments: 16,
        scaling: [0.95, 1.25, 0.95],
        solidColor: "#B91C1C",
      });
      this.addCylinder(root, `m17TempleLanternCapTop_${x}`, 0.24, 0.09, x, 4.66, 42.7, bronze, { tessellation: 12 });
      this.addCylinder(root, `m17TempleLanternCapBot_${x}`, 0.22, 0.09, x, 4.1, 42.7, bronze, { tessellation: 12 });
      this.addCylinder(root, `m17TempleLanternTassel_${x}`, 0.065, 0.42, x, 3.85, 42.7, emissive, {
        tessellation: 8,
        solidColor: "#B91C1C",
      });
    }
    for (const x of [-4.6, 4.6]) {
      this.addCylinder(root, `m17TempleHallLanternChain_${x}`, 0.035, 0.42, x, 5.92, 50.3, concrete, { tessellation: 6 });
      this.addSphere(root, `m17TempleHallLantern_${x}`, 0.74, x, 5.28, 50.3, emissive, {
        segments: 16,
        scaling: [0.95, 1.25, 0.95],
        solidColor: "#B91C1C",
      });
      this.addCylinder(root, `m17TempleHallLanternCap_${x}`, 0.3, 0.1, x, 5.68, 50.3, bronze, { tessellation: 12 });
      this.addCylinder(root, `m17TempleHallLanternTassel_${x}`, 0.075, 0.46, x, 4.72, 50.3, emissive, {
        tessellation: 8,
        solidColor: "#B91C1C",
      });
    }

    // Stone lanterns flanking the approach (stone frames + small warm amber glow).
    for (const side of [-1, 1]) {
      const lx = side * 6.1;
      const lz = 27.5;
      this.addBox(root, `m17TempleStoneLanternBase_${side}`, 0.74, 0.23, 0.74, lx, 0.135, lz, concrete, { tileMeters: 1.0 });
      this.addCylinder(root, `m17TempleStoneLanternPost_${side}`, 0.24, 0.95, lx, 0.72, lz, concrete, { tessellation: 10 });
      this.addBox(root, `m17TempleStoneLanternSeat_${side}`, 0.58, 0.12, 0.58, lx, 1.25, lz, concrete, { tileMeters: 0.9 });
      for (const dx of [-0.23, 0.23]) {
        for (const dz of [-0.23, 0.23]) {
          this.addBox(root, `m17TempleStoneLanternBar_${side}_${dx}_${dz}`, 0.07, 0.46, 0.07, lx + dx, 1.52, lz + dz, concrete, {});
        }
      }
      this.addSphere(root, `m17TempleStoneLanternGlow_${side}`, 0.32, lx, 1.52, lz, emissive, {
        segments: 10,
        scaling: [1.0, 0.95, 1.0],
        solidColor: "#FFE0A0",
      });
      this.addTempleRoof(root, `m17TempleStoneLanternRoof_${side}`, lx, 1.77, lz, 0.86, 0.78, roofMat, roofMat, false);
      this.addSphere(root, `m17TempleStoneLanternFinial_${side}`, 0.15, lx, 2.02, lz, concrete, { segments: 8 });
    }

    // Cast patinated bronze 天公爐 incense burner on a stone plinth in the courtyard.
    const censerX = -2.6;
    const censerZ = 21.8;
    this.addBox(root, "m17TempleCenserPlinth", 1.7, 0.18, 1.7, censerX, 0.11, censerZ, concrete, { tileMeters: 1.2 });
    for (let i = 0; i < 3; i += 1) {
      const ang = (i / 3) * Math.PI * 2 + 0.5;
      this.addCylinder(
        root,
        `m17TempleCenserLeg_${i}`,
        0.18,
        0.48,
        censerX + Math.cos(ang) * 0.34,
        0.42,
        censerZ + Math.sin(ang) * 0.34,
        bronze,
        { tessellation: 12 },
      );
    }
    this.addSphere(root, "m17TempleCenserBowl", 1.08, censerX, 0.86, censerZ, bronze, {
      segments: 20,
      scaling: [1.0, 0.74, 1.0],
    });
    this.addCylinder(root, "m17TempleCenserRim", 1.2, 0.14, censerX, 1.15, censerZ, bronze, { tessellation: 20 });
    this.addCylinder(root, "m17TempleCenserFootRing", 0.92, 0.1, censerX, 0.58, censerZ, bronze, { tessellation: 18 });
    this.addCylinder(root, "m17TempleCenserAshBed", 0.96, 0.05, censerX, 1.17, censerZ, paint, {
      tessellation: 18,
      solidColor: "#7A746B",
    });
    this.addBox(root, "m17TempleCenserEarL", 0.14, 0.32, 0.16, censerX - 0.58, 1.29, censerZ, bronze, {});
    this.addBox(root, "m17TempleCenserEarR", 0.14, 0.32, 0.16, censerX + 0.58, 1.29, censerZ, bronze, {});
    // Realistic slim joss sticks with tiny glowing embers.
    for (let i = 0; i < 3; i += 1) {
      const ix = censerX - 0.1 + i * 0.1;
      this.addCylinder(root, `m17TempleIncense_${i}`, 0.012, 0.36, ix, 1.38, censerZ, wood, {
        tessellation: 6,
        rotZ: (i - 1) * 0.09,
      });
      this.addSphere(root, `m17TempleIncenseEmber_${i}`, 0.022, ix + (i - 1) * -0.033, 1.57, censerZ, emissive, {
        segments: 6,
        solidColor: "#FF7A2D",
      });
    }
  }

  // -------------------------------------------------------------------------
  // Huadong valley gravel shoulder, asphalt carriageway & textured paddies (S6, S7)
  // -------------------------------------------------------------------------
  private addHillRidge(
    root: TransformNode,
    name: string,
    cx: number,
    cz: number,
    width: number,
    depth: number,
    baseY: number,
    peakH: number,
    mat: PBRMaterial | null,
    phase: number,
  ): void {
    const g = MeshBuilder.CreateGround(name, { width, height: depth, subdivisions: 56 }, this.scene);
    const pos = g.getVerticesData(VertexBuffer.PositionKind);
    if (pos) {
      for (let i = 0; i < pos.length; i += 3) {
        const lx = pos[i]!;
        const lz = pos[i + 2]!;
        const nx = lx / (width * 0.5);
        const nz = lz / (depth * 0.5);
        const envX = Math.pow(Math.max(0, 1 - nx * nx), 0.62);
        const envZ = Math.pow(Math.max(0, 1 - nz * nz), 0.78);
        const ridge =
          0.52 +
          0.24 * Math.sin(lx * 0.042 + phase) +
          0.13 * Math.sin(lx * 0.095 + phase * 1.7) +
          0.08 * Math.sin(lz * 0.07 + phase * 0.6) +
          0.06 * Math.sin((lx + lz) * 0.16 + phase * 2.3);
        const crag =
          0.035 * Math.sin(lx * 0.37 + phase) * Math.sin(lz * 0.29 + phase * 1.3) +
          0.02 * Math.sin(lx * 0.73 + phase * 2.1);
        pos[i + 1] = baseY + peakH * envX * envZ * Math.max(0.06, ridge + crag);
      }
      g.setVerticesData(VertexBuffer.PositionKind, pos);
      g.createNormals(false);
      g.refreshBoundingInfo();
    }
    applyWorldBoxUv(g, 11.0);
    g.position.set(cx, 0, cz);
    g.material = mat ?? this.sharedPbr("pbrV2_rockCliff");
    g.receiveShadows = false;
    g.isPickable = false;
    this.registerMesh(g, root, false);
  }

  private addRoadSegment(
    root: TransformNode,
    name: string,
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    width: number,
    mat: PBRMaterial | null,
  ): void {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz) + 0.7;
    const yaw = Math.atan2(dx, dz);
    const cx = (x0 + x1) * 0.5;
    const cz = (z0 + z1) * 0.5;
    this.addBox(root, name, width, 0.08, len, cx, 0.09, cz, mat, {
      rotY: yaw,
      tileMeters: 3.2,
      m17Plate: false,
    });
    // White edge lines + yellow dashed centerline following segment.
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    const edgeMat = this.sharedPbr("pbrV2_vertexPaint");
    for (const side of [-1, 1]) {
      this.addBox(root, `${name}_edge_${side}`, 0.14, 0.012, len - 0.1, cx + rx * side * (width * 0.5 - 0.34), 0.136, cz + rz * side * (width * 0.5 - 0.34), edgeMat, {
        rotY: yaw,
        solidColor: "#F1F5F9",
      });
    }
    const steps = Math.max(1, Math.floor(len / 5.2));
    for (let i = 0; i < steps; i += 1) {
      const t = (i + 0.5) / steps;
      const px = x0 + dx * t;
      const pz = z0 + dz * t;
      this.addBox(root, `${name}_dash_${i}`, 0.14, 0.012, 2.5, px, 0.138, pz, edgeMat, {
        rotY: yaw,
        solidColor: "#EAB308",
      });
    }
  }

  private buildHuadongStage(root: TransformNode, mode: "valley" | "foehn"): void {
    const gravel = this.plateMaterial("pbr_tw_huadong_farm_gravel_shoulder_2k");
    const asphalt = this.getM16AsphaltMaterial() ?? this.sharedPbr("pbrV2_asphaltApron");
    const concrete = this.sharedPbr("pbrV2_concretePier");
    const grass = this.sharedPbr("pbrV2_grassSlope");
    const rock = this.sharedPbr("pbrV2_rockCliff");
    const paint = this.sharedPbr("pbrV2_vertexPaint");
    const foliage = this.sharedPbr("pbrV2_foliageAlpha");
    const ground = this.addGround(root, "m17HuadongGravelGround", 96, 224, 92, gravel, 3.4, 0.022);
    // Deeper subtropical valley greens and darker weathered rock tint (shared materials only).
    grass.albedoColor = new Color3(0.53, 0.64, 0.45);
    grass.environmentIntensity = 0.48;
    rock.albedoColor = new Color3(0.41, 0.41, 0.39);
    rock.environmentIntensity = 0.42;
    ground.receiveShadows = true;

    const addFoliageCard = (
      name: string,
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      yaw: number,
    ): void => {
      const pl = MeshBuilder.CreatePlane(name, { width: w, height: h, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
      pl.position.set(x, y, z);
      pl.rotation.y = yaw;
      pl.material = foliage;
      pl.isPickable = false;
      this.registerMesh(pl, root, false);
    };
    const addFoliageBush = (name: string, x: number, z: number, scale: number, yawSeed: number): void => {
      const w = 2.7 * scale;
      const h = 2.15 * scale;
      addFoliageCard(`${name}_a`, x, 0.06 + h * 0.44, z, w, h, yawSeed);
      addFoliageCard(`${name}_b`, x, 0.06 + h * 0.44, z, w, h, yawSeed + Math.PI * 0.5);
    };

    // Smooth weathered-asphalt farm road curving around the valley bend.
    const roadPts: readonly [number, number][] = [
      [0, -12],
      [0, 38],
      [0, 52],
      [-1.4, 64],
      [-4.8, 77],
      [-10.0, 90],
      [-14.5, 104],
      [-17.2, 118],
      [-17.7, 126],
      [-17.6, 132],
      [-16.6, 139],
      [-14.0, 146],
      [-10.5, 152],
      [-6.0, 157],
      [0.0, 161.5],
      [6.0, 165],
      [12.0, 168],
      [18.0, 171],
      [23.0, 174],
      [28.0, 177],
      [31.0, 179],
      [34.0, 181],
      [40.0, 187],
    ];
    for (let i = 0; i < roadPts.length - 1; i += 1) {
      const [x0, z0] = roadPts[i]!;
      const [x1, z1] = roadPts[i + 1]!;
      this.addRoadSegment(root, `m17HuadongRoad_${i}`, x0, z0, x1, z1, 6.4, asphalt);
      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dz) + 0.5;
      const yaw = Math.atan2(dx, dz);
      const rx = Math.cos(yaw);
      const rz = -Math.sin(yaw);
      for (const side of [-1, 1]) {
        this.addBox(
          root,
          `m17HuadongShoulderFeather_${i}_${side}`,
          0.86,
          0.018,
          len,
          (x0 + x1) * 0.5 + rx * side * 3.4,
          0.058,
          (z0 + z1) * 0.5 + rz * side * 3.4,
          gravel,
          { rotY: yaw, tileMeters: 2.2, m17Plate: true },
        );
      }
    }

    // Terraced paddies: grass/soil blend with irregular micro-relief and no cyan water stripes.
    for (const side of [-1, 1]) {
      for (let tier = 0; tier < 3; tier += 1) {
        const px = side * (17.5 + tier * 13.0);
        const py = 0.11 + tier * 0.32;
        const field = MeshBuilder.CreateGround(`m17HuadongPaddy_${side}_${tier}`, {
          width: 13.2,
          height: 90,
          subdivisions: 24,
        }, this.scene);
        const pos = field.getVerticesData(VertexBuffer.PositionKind);
        if (pos) {
          for (let i = 0; i < pos.length; i += 3) {
            const lx = pos[i]!;
            const lz = pos[i + 2]!;
            const ripple =
              0.045 * Math.sin(lz * 0.13 + tier * 1.7) +
              0.026 * Math.sin(lx * 0.45 + lz * 0.06) +
              0.018 * Math.sin(lx * 0.9 + lz * 0.21 + tier);
            pos[i + 1] = ripple;
          }
          field.setVerticesData(VertexBuffer.PositionKind, pos);
          field.createNormals(false);
          field.refreshBoundingInfo();
        }
        applyWorldBoxUv(field, 4.2 + tier * 0.9);
        field.position.set(px, py, 35);
        field.material = grass;
        field.receiveShadows = true;
        field.isPickable = false;
        this.registerMesh(field, root, false);
        for (let row = -2; row <= 1; row += 1) {
          const rowW = 0.95 + ((row + 2) % 3) * 0.17;
          const rowBand = this.addGround(
            root,
            `m17HuadongPaddyRow_${side}_${tier}_${row}`,
            rowW,
            86 - ((row + 2) % 2) * 4,
            35,
            grass,
            2.2,
            py + 0.08,
          );
          rowBand.position.x = px + row * 2.35 + ((row + 2) % 2) * 0.12;
          rowBand.receiveShadows = false;
          if (row % 2 === 0) {
            const soilStrip = this.addGround(
              root,
              `m17HuadongPaddySoil_${side}_${tier}_${row}`,
              0.34,
              80,
              35,
              gravel,
              2.0,
              py + 0.062,
            );
            soilStrip.position.x = px + row * 2.35 + 1.08;
            soilStrip.receiveShadows = false;
          }
        }
        if (tier === 0) {
          const fallow = this.addGround(
            root,
            `m17HuadongPaddyFallow_${side}`,
            2.4,
            9.5,
            22 + (side > 0 ? 4 : 0),
            gravel,
            2.2,
            py + 0.07,
          );
          fallow.position.x = px + (side > 0 ? -2.1 : 2.0);
          fallow.receiveShadows = false;
        }
        this.addBox(
          root,
          `m17HuadongBund_${side}_${tier}`,
          0.36,
          0.34,
          92,
          side * (11.0 + tier * 13.0),
          0.22 + tier * 0.1,
          35,
          concrete,
          { tileMeters: 1.8 },
        );
      }
      for (const z of [6, 14, 22, 30, 38, 46, 54]) {
        this.addCylinder(root, `m17HuadongPost_${side}_${z}`, 0.13, 1.05, side * 5.82, 0.56, z, paint, {
          tessellation: 10,
          solidColor: "#F8FAFC",
        });
        this.addCylinder(root, `m17HuadongPostBand_${side}_${z}`, 0.138, 0.22, side * 5.82, 0.88, z, paint, {
          tessellation: 10,
          solidColor: "#D97706",
        });
      }
      // Leafy roadside shrub cards replace green-capped sphere boulders.
      for (let i = 0; i < 6; i += 1) {
        const bz = 20 + i * 24 + (i % 2) * 5;
        const bx = side * (7.2 + (i % 3) * 1.2);
        addFoliageBush(`m17HuadongScrub_${side}_${i}`, bx, bz, 0.92 + (i % 3) * 0.14, i * 0.7 + (side > 0 ? 0.4 : 0));
      }
    }

    // Layered Coastal Range ridges: green foothill layer in front of displaced rocky summit ridge.
    this.addHillRidge(root, "m17HuadongRidgeNearL", -94, 146, 132, 96, 0.1, 22, grass, 0.8);
    this.addHillRidge(root, "m17HuadongRidgeNearR", 98, 142, 128, 98, 0.1, 21, grass, 1.7);
    this.addHillRidge(root, "m17HuadongRidgeFarGreen", -10, 250, 380, 140, 0.1, 24, grass, 1.3);
    this.addHillRidge(root, "m17HuadongRidgeFar", 45, 270, 420, 170, -1.0, 32, rock, 2.1);
    this.addHillRidge(root, "m17HuadongRidgeFarR", 150, 285, 200, 140, -1.0, 26, rock, 0.9);
    this.addHillRidge(root, "m17HuadongSideHillL", -64, 82, 58, 210, -0.4, 17, grass, 1.4);
    this.addHillRidge(root, "m17HuadongSideHillR", 64, 82, 58, 210, -0.4, 19, rock, 2.7);
    this.addHillRidge(root, "m17HuadongSideHillRGreen", 58, 82, 50, 205, -0.1, 6.5, grass, 2.2);
    this.addHillRidge(root, "m17HuadongBendKnoll", 35, 176, 30, 34, 0.05, 10.0, grass, 1.2);
    // Foliage clusters on the green hill slopes break up smooth pastel mounds.
    const hillY = (
      cx: number, cz: number, width: number, depth: number,
      baseY: number, peakH: number, phase: number, wx: number, wz: number,
    ): number => {
      const lx = wx - cx;
      const lz = wz - cz;
      const nx = lx / (width * 0.5);
      const nz = lz / (depth * 0.5);
      const envX = Math.pow(Math.max(0, 1 - nx * nx), 0.62);
      const envZ = Math.pow(Math.max(0, 1 - nz * nz), 0.78);
      const ridge =
        0.52 +
        0.24 * Math.sin(lx * 0.042 + phase) +
        0.13 * Math.sin(lx * 0.095 + phase * 1.7) +
        0.08 * Math.sin(lz * 0.07 + phase * 0.6) +
        0.06 * Math.sin((lx + lz) * 0.16 + phase * 2.3);
      const crag =
        0.035 * Math.sin(lx * 0.37 + phase) * Math.sin(lz * 0.29 + phase * 1.3) +
        0.02 * Math.sin(lx * 0.73 + phase * 2.1);
      return baseY + peakH * envX * envZ * Math.max(0.06, ridge + crag);
    };
    const hillFoliage: readonly [string, number, number, number, number, number, number, number, number, number, number][] = [
      ["SL", -64, 82, 58, 210, -0.4, 17, 1.4, -8, -30, 5.2],
      ["SL", -64, 82, 58, 210, -0.4, 17, 1.4, -4, -12, 4.8],
      ["SL", -64, 82, 58, 210, -0.4, 17, 1.4, 2, 6, 5.4],
      ["SL", -64, 82, 58, 210, -0.4, 17, 1.4, -10, 20, 5.0],
      ["SL", -64, 82, 58, 210, -0.4, 17, 1.4, 6, 34, 5.6],
      ["SL", -64, 82, 58, 210, -0.4, 17, 1.4, -2, 48, 5.2],
      ["SL", -64, 82, 58, 210, -0.4, 17, 1.4, 10, -4, 4.8],
      ["SL", -64, 82, 58, 210, -0.4, 17, 1.4, -12, 4, 5.0],
      ["SL", -64, 82, 58, 210, -0.4, 17, 1.4, 4, -22, 5.2],
      ["SL", -64, 82, 58, 210, -0.4, 17, 1.4, -6, 60, 5.4],
      ["SL", -64, 82, 58, 210, -0.4, 17, 1.4, -6, -42, 4.8],
      ["SL", -64, 82, 58, 210, -0.4, 17, 1.4, 8, -14, 5.0],
      ["SL", -64, 82, 58, 210, -0.4, 17, 1.4, -10, 38, 4.8],
      ["SL", -64, 82, 58, 210, -0.4, 17, 1.4, 2, 20, 5.2],
      ["FG", -10, 250, 380, 140, 0.1, 24, 1.3, -70, -8, 7.0],
      ["FG", -10, 250, 380, 140, 0.1, 24, 1.3, 10, -12, 6.8],
    ];
    for (let hi = 0; hi < hillFoliage.length; hi += 1) {
      const [tag, cx, cz, w, d, base, peak, phase, ox, oz, size] = hillFoliage[hi]!;
      const wx = cx + ox;
      const wz = cz + oz;
      const wy = hillY(cx, cz, w, d, base, peak, phase, wx, wz);
      addFoliageCard(`m17HuadongHillFoliage_${tag}_${hi}`, wx, wy + size * 0.34, wz, size, size * 0.95, hi * 0.71);
    }

    // Multi-plane alpha foliage trees (existing shared foliage/bark materials, zero new materials).
    const treeSpots: readonly [number, number, number][] = [
      [-11, 132, 0.88], [-7, 147, 0.9],
      [-14, 158, 0.92], [1, 158, 1.02],
      [-2, 166, 0.95], [12, 166, 1.0],
      [16, 169, 1.04], [20, 172, 1.05], [24, 174, 1.08],
      [18, 176, 1.06], [23, 179, 1.1], [29, 181, 1.12],
      [38, 183, 1.12], [27, 169, 1.02], [31, 173, 1.06],
      [8, 159, 1.45], [12, 162, 1.5], [16, 165, 1.55], [20, 167, 1.6],
      [24, 169, 1.6], [28, 171, 1.6], [17, 170, 1.5],
    ];
    for (let ti = 0; ti < treeSpots.length; ti += 1) {
      const [tx, tz, ts] = treeSpots[ti]!;
      const cypress = ti % 7 === 0;
      const th = (cypress ? 4.4 : 3.0 + (ti % 4) * 0.24) * ts;
      this.addCylinder(root, `m17HuadongTreeTrunk_${ti}`, 0.34 * ts, th, tx, th * 0.5, tz, paint, {
        tessellation: 8,
        diameterTop: 0.14 * ts,
        diameterBottom: 0.3 * ts,
        solidColor: ti % 3 === 0 ? "#4A3B2C" : ti % 3 === 1 ? "#3E3226" : "#55432F",
      });
      const cw = (cypress ? 2.15 : 3.85) * ts;
      const ch = (cypress ? 5.1 : 4.25) * ts;
      const cy = th + ch * 0.28;
      for (let c = 0; c < 3; c += 1) {
        const small = c === 2;
        addFoliageCard(
          `m17HuadongTreeCanopy_${ti}_${c}`,
          tx + (small ? (ti % 2 === 0 ? 0.45 : -0.4) * ts : 0),
          cy + (small ? 0.35 * ts : 0),
          tz + (small ? 0.3 * ts : 0),
          cw * (small ? 0.72 : 1),
          ch * (small ? 0.72 : 1),
          c * Math.PI / 3 + (ti % 5) * 0.27,
        );
      }
    }

    // Dense leafy hedge bank masking the far bend behind the knoll.
    const hedgeSpots: readonly [number, number, number][] = [
      [-22.0, 137.0, 1.25], [-19.0, 141.0, 1.22], [-24.0, 142.0, 1.15],
      [-17.0, 146.0, 1.25], [-11.0, 144.0, 1.18], [-20.0, 148.0, 1.15],
      [-14.0, 149.0, 1.2], [-5.5, 151.0, 1.15], [-2.0, 155.0, 1.22], [-10.0, 155.0, 1.15],
      [1.5, 159.0, 1.2], [-7.0, 159.0, 1.15],
    ];
    for (let hi = 0; hi < hedgeSpots.length; hi += 1) {
      const [hx, hz, hs] = hedgeSpots[hi]!;
      addFoliageBush(`m17HuadongBendHedge_${hi}`, hx, hz, hs, hi * 0.63);
    }

    if (mode === "foehn") {
      for (let i = 0; i < 6; i += 1) {
        this.addCylinder(root, `m17FoehnStrawBale_${i}`, 1.05, 0.78, -7.4 - (i % 2) * 1.15, 0.42, 14.0 + i * 3.4, this.getStallWoodMat(), {
          tessellation: 14,
          rotZ: Math.PI * 0.5,
        });
      }
      this.addGroundDecal(root, "m17FoehnDryPatchL", 3.2, 12, -7.2, 26, this.getStencilMat(), [0, 0, 0.001, 0.001], 0.058, 0);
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
      await this.buildNightMarketStage(root, "barricade");
    } else if (stillId === 4) {
      await this.buildNightMarketStage(root, "corridor");
    } else if (stillId === 5) {
      this.buildTempleStage(root);
    } else if (stillId === 6) {
      this.buildHuadongStage(root, "valley");
    } else if (stillId === 7) {
      this.buildHuadongStage(root, "foehn");
    } else if (stillId === 8) {
      this.buildHarborStage(root, "depot");
    } else if (stillId === 9) {
      await this.buildNightMarketStage(root, "rivals");
    } else if (stillId === 10) {
      await this.buildNightMarketStage(root, "maintenance");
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

  getMaintenanceHudState(): Record<string, number> {
    ensureGc17Seeded();
    const st = GC17_MAINT.state;
    const m = st.metrics;
    const a = st.accounts;
    const maintCost =
      a[ACCOUNT_MAINT_SPEND_NTD] +
      a[ACCOUNT_FUEL_SPEND_NTD] +
      a[ACCOUNT_UPGRADE_SPEND_NTD] +
      a[ACCOUNT_FINE_SPEND_NTD];
    return {
      fuelLiters: Number(m[METRIC_FUEL_LITERS].toFixed(2)),
      rearTreadMm: Number(m[METRIC_REAR_TREAD_MM].toFixed(2)),
      brakePadMm: Number(m[METRIC_BRAKE_PAD_MM].toFixed(2)),
      cvtHealth01: Number(m[METRIC_CVT_HEALTH].toFixed(2)),
      linerIntegrity01: Number(m[METRIC_LINER_INTEGRITY].toFixed(2)),
      thermalRetention01: Number(m[METRIC_THERMAL_RETENTION].toFixed(2)),
      maintenanceCostNtd: Math.round(maintCost),
      balanceNtd: a[ACCOUNT_BALANCE_NTD],
      odometerKm: Number(m[METRIC_ODOMETER_KM] ?? 0),
    };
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
