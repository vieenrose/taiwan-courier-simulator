/**
 * Master East-Taiwan B2C Courier M2.1–M2.2 Gameplay Manager.
 *
 * Integrates:
 * - M1 Morning Sweep (7 stops, Compact Van, On-Foot controller, PDA/COD/curb parking)
 * - M2.1 Multi-Tier Fleet (`TIER_0_SCOOTER_125`, `TIER_1_COMPACT_VAN`, `TIER_2A_BOX_3T5`,
 *   `TIER_2B_REEFER_DUAL`), shared PBR materials, 4-state hydraulic tail-lift w/ throttle lock,
 *   thin-instanced roll cages (`<= 2` exterior) w/ grade-brake safety, dual-zone reefer ODE,
 *   and Tier 0 crosswind lean-angle clamp.
 * - M2.2 hook slots for all 4 East-Taiwan M2 missions (`M2_TA11_COASTAL_WAVE`,
 *   `M2_TA30_YUCHANG_COLDCHAIN`, `M2_DOUBLE11_LOCKER_OVERFLOW`, `M2_MATAAN_WASHOUT_DETOUR`),
 *   `馬太鞍` flood-barrier props, and `calculateFleetShiftSettlement`.
 */

import { CORRIDOR_GRID } from "../world/terrainField";
import { Mesh, MeshBuilder, StandardMaterial, TransformNode, Vector3 } from "@babylonjs/core";
import type { Scene } from "@babylonjs/core";
import type { World } from "../world";
import type { Truck } from "../truck";
import {
  clearOverdueLockerCabinets,
  createCodWaistPouch,
  createCurbParkingJudgeState,
  createPdaScannerState,
  createVehicleCargoBayState,
  evaluateGuardLobbyStop,
  generateMorningSweepShift,
  getParodyBrandById,
  reconcileCodWaistPouch,
  requestCollapsibleTrolleyDeploy,
  scoreShiftSettlement,
  setCargoDoorTarget,
  settleCodCashPayment,
  stepCurbParkingJudge,
  stepPdaBarcodeScanner,
  stowParcelInCargoBay,
  verifyDropPhotoDryZone,
  type CargoDoorId,
  type CodWaistPouchState,
  type CurbParkingHudAlert,
  type CurbParkingJudgeState,
  type CurbZoneType,
  type DeliveryStop,
  type LockerCabinetSlot,
  type MorningSweepShiftManifest,
  type ParodyBrandId,
  type PdaBarcodeScannerState,
  type ShiftSettlementSummary,
  type TwDenomination,
  type Vec3,
  type WorldInteractableTarget,
} from "./index.ts";
import {
  FLEET_VEHICLE_SPECS,
  calculateFleetShiftSettlement,
  canDriveWithTailLift,
  commandTailLiftTransition,
  createInitialDualZoneReeferState,
  createInitialScooterCargoState,
  createInitialTailLiftStatus,
  evaluateDetourRoughSurfaceFragility,
  evaluateRollCageGradeSafety,
  evaluateScooterStability,
  evaluateYuchangTunnelCompliance,
  generateEastTaiwanMissionM2,
  getEffectiveTractionMu,
  injectMataanBridgeWashout,
  resolveDouble11LockerPlacement,
  stepReeferThermodynamics,
  stepTailLift,
  type DualZoneReeferState,
  type EastTaiwanMissionIdM2,
  type EastTaiwanMissionPlanM2,
  type FleetShiftSettlementReport,
  type FleetVehicleTier,
  type HydraulicTailLiftStatus,
  type SafeParodyBrandId,
  type ScooterCargoState,
  type SurfaceCondition,
  type TailLiftState,
} from "./m2/index.ts";
import { buildMataanBarrierProp, type MataanBarrierProp } from "./m2BarrierProp.ts";
import { FleetVisualManager, TIER_WHEEL_RADIUS_M } from "./fleetVehicles.ts";
import { LivingStreetscapeSystem } from "./livingStreetscape.ts";
import { CourierAudioEngine } from "./courierAudio.ts";
import { M4CockpitRig } from "./m4CockpitRig.ts";
import { M4GamepadBridge, type SyntheticGamepadInjection } from "./m4GamepadBridge.ts";
import { M4WorldImmersionSystem } from "./m4WorldImmersion.ts";
import {
  EAST_TAIWAN_M4_LANDMARKS,
  cycleWiperSpeedMode,
  type CameraPerspectiveMode,
  type GamepadProfileId,
  type HandoffStage,
  type LandmarkZoneId,
  type NpcAgentInput,
  type WeatherKind,
  type WiperSpeedMode,
} from "./m4/index.ts";
import {
  CAREER_STORAGE_KEY,
  advanceOnboardingOnEvent,
  applyShiftSettlementToCareer,
  buildEastTaiwanNavGraph,
  computeNavigationGuidance,
  createDefaultCareerPayload,
  createOnboardingState,
  deserializeCareerEnvelope,
  loadCareerFromStorage,
  parseLaunchQueryFlags,
  replayOnboarding as replayOnboardingState,
  resolveLobbySelection,
  saveCareerToStorage,
  serializeCareerEnvelope,
  skipOnboarding as skipOnboardingState,
  syncManifestToZone as syncManifestToZoneM5,
  type CareerLoadStatus,
  type CareerSavePayloadV1,
  type NavGuidanceFrame,
  type NavOffRouteState,
  type NavRouteGraph,
  type OnboardingEventKind,
  type OnboardingState,
  type ShiftLobbySelection,
  type ShiftSettlementDelta,
} from "./m5/index.ts";
import { M5CareerLobbyUi } from "./m5CareerLobbyUi.ts";
import { M6WorldCraftSystem } from "./m6WorldCraft.ts";
import { M7MountainCrossingsCraft } from "./m7MountainCrossingsCraft.ts";
import { M8ColdChainNightshiftCraft } from "./m8ColdChainNightshiftCraft.ts";
import { M9TyphoonDispatchCraft } from "./m9TyphoonDispatchCraft.ts";
import { M10WebAudioEngine } from "./m10WebAudioEngine.ts";
import { M10TaitungCorridorCraft } from "./m10TaitungCorridorCraft.ts";
import { M11SouthLinkCorridorCraft } from "./m11SouthLinkCorridorCraft.ts";
import { M11GamepadHapticsAdapter } from "./m11GamepadHapticsAdapter.ts";
import { M11ReplayPhotoRuntime } from "./m11ReplayPhotoRuntime.ts";
import {
  CAOPU_TUNNEL_HEADLIGHT_MANDATE_ZH,
  CAOPU_TUNNEL_LENGTH_M,
  CAOPU_TUNNEL_SPEED_LIMIT_KMH,
  CAREER_STORAGE_KEY_V5,
  type CareerSaveV5,
  type CourierVehicleTierId,
  type DailyDispatchChallengeSpec,
  type HapticFoleyCueId,
  type HapticsUserSettings,
  type PhotoCameraPresetId,
  type SouthLinkSettlementReceipt,
  type SouthLinkWaveId,
  type SouthLinkZoneId,
} from "./m11/m11Types.ts";
import {
  evaluateAllSouthLinkZonesLod,
  planSouthLinkRoute,
  sampleJinlunExpansionJointTraversal,
  validateSouthLinkTopologyInvariants,
} from "./m11/m11SouthLinkTopology.ts";
import {
  auditSouthLinkLandmarksAndDepots,
  SOUTH_LINK_DEPOTS,
  SOUTH_LINK_LANDMARKS,
} from "./m11/m11SouthLinkLandmarksAndDepots.ts";
import {
  evaluateDailyDispatchRun,
  generateDailyDispatchChallenge,
  getSouthLinkWaveById,
  SOUTH_LINK_DISPATCH_WAVES,
} from "./m11/m11SouthLinkMissionsAndDailySeed.ts";
import {
  createDefaultCareerSaveV5,
  migrateCareerSaveToV5,
  serializeCareerSaveV5,
  settleSouthLinkDispatchV5,
  updateCareerHapticsSettingsV5,
} from "./m11/m11CareerV5AndDailyLedger.ts";
import { V20Wp3AssetsManager, type CourierAnimName } from "./v20Wp3Assets.ts";
import {
  enableReceiveShadowsV2,
  placeContactAoQuadV2,
  registerShadowCasterV2,
} from "../rendering/pbrLightingV2";
import {
  CAREER_STORAGE_KEY_V4,
  type AudioBusId,
  type AudioBusSettings,
  type AudioPresetId,
  type CabDbaExposureSample,
  type CareerSaveV4,
  type DoubleEntrySettlementResult,
  type FoleyCueId,
  type ListenerPerspective,
  type SouthernLandmarkZoneId,
  type SouthernWaveId,
  type VehiclePowertrainTier,
} from "./m10/m10Types.ts";
import {
  FOLEY_CUE_RECIPES,
  listAllFoleyCueRecipes,
} from "./m10/m10FoleyAndCabAudioMixer.ts";
import {
  TAITUNG_CORRIDOR_NODES,
  TAITUNG_CORRIDOR_SEGMENTS,
  auditTaitungCorridorTopology,
  findCorridorRoute,
} from "./m10/m10TaitungCorridorTopology.ts";
import {
  SOUTHERN_DEPOT_CATALOG,
  SOUTHERN_LANDMARK_CATALOG,
  auditSouthernCraftBudget,
} from "./m10/m10TaitungLandmarksAndDepots.ts";
import {
  getSouthernMissionWave,
  listSouthernMissionWaves,
  planSouthCorridorTour,
} from "./m10/m10SouthernMissionsAndTour.ts";
import {
  applySouthernWaveSettlementToSaveV4,
  calculateAcousticComfortBonus,
  createDefaultCareerSaveV4,
  migrateCareerSaveToV4,
  serializeCareerSaveV4,
  settleSouthernWaveDoubleEntry,
  updateCareerAudioSettingsV4,
} from "./m10/m10CareerV4AndAcousticLedger.ts";
import {
  sampleTyphoonTimelineSeries,
  sampleTyphoonWeather,
  type TyphoonWeatherSnapshot,
} from "./m9/typhoonWeatherTimeline.ts";
import {
  evaluateCorridorClosureGraph,
  verifyTransverseReachability,
  type AlternatingSignalPhase,
  type CorridorGraphSnapshot,
  type ManualCorridorOverrides,
} from "./m9/corridorClosureGraph.ts";
import {
  planRockfallDetour,
  solvePassableShortestPath,
  type ActiveRouteRequest,
  type DetourPlanResult,
} from "./m9/rockfallDetourPlanner.ts";
import {
  computePortalShearProfile,
  stepCrosswindFromWeather,
  type CoastalBridgeZone,
  type CourierVehicleClass,
  type CrosswindImpulseOutput,
  type PortalShearZone,
} from "./m9/crosswindImpulseModel.ts";
import {
  createInitialWetTractionState,
  stepWetHydroplaneTraction,
  type WetTractionState,
  type WetTractionStepOutput,
} from "./m9/wetHydroplaneTraction.ts";
import {
  EMERGENCY_RELIEF_WAVES,
  evaluateReliefEligibility,
  getFleetCatalogSummary,
  getReliefWaveById,
  quoteReliefDispatchPay,
} from "./m9/emergencyReliefDispatch.ts";
import {
  CAREER_SCHEMA_V3,
  deserializeCareerSave,
  migrateCareerV2ToV3,
  serializeCareerV2,
  serializeCareerV3,
  settleTyphoonHazardShift,
  type CareerProfilePayloadV2,
  type CareerProfilePayloadV3,
  type HazardSettlementReceipt,
} from "./m9/typhoonHazardLedger.ts";
import {
  computeAmbientTempC,
  createInitialDualZoneThermalState,
  stepDualZoneThermal,
} from "./m8/m8DualZoneThermalSim.ts";
import {
  applyDongyouShorePrecool,
  computeReeferParasiticLoad,
  quoteDongyouPrecoolService,
} from "./m8/m8CompressorFuelAndGradeLoad.ts";
import {
  createInitialDoorIngressState,
  stepDoorOpenIngress,
} from "./m8/m8DoorIngressAndUnloadTimer.ts";
import {
  accumulateStopExcursionSample,
  applyColdChainShiftToCareerV2,
  computeColdChainSettlementLedger,
  computeColdChainSlaOutcome,
  createStopExcursionIntegral,
  deserializeCareerV2 as deserializeM8CareerV2,
  migrateCareerV1ToV2 as migrateM8CareerV1ToV2,
  serializeCareerV2 as serializeM8CareerV2,
} from "./m8/m8ExcursionLedgerAndSla.ts";
import {
  auditNightShiftCatalogSafety,
  getNightShiftWaveById,
  listNightShiftWaves,
} from "./m8/m8NightShiftCatalog.ts";
import {
  buildM8UnifiedHudSnapshot,
  computeNightTunnelEyeAdaptation,
  computeNocturnalLuminanceSchedule,
  evaluateHeadlightBeamCompliance,
  formatDualZoneHudTempText,
} from "./m8/m8NightVisibilityAndHudContract.ts";
import type {
  ColdChainSettlementLedger,
  ColdChainSlaOutcome,
  CourierCareerV1LegacyRecord,
  CourierCareerV2Record,
  DoorIngressState,
  DrivetrainGear,
  DualZoneThermalState,
  HeadlightBeamMode,
  NightWaveId,
  ReeferMode,
  ReeferParasiticLoadResult,
  StopExcursionIntegral,
} from "./m8/m8Types.ts";
import {
  MOUNTAIN_AMBIENT_TEMP_C,
  YUCHANG_TUNNEL_BORE_LENGTH_M,
  compareCrossCorridorRoutes,
  computeCappedShiftStarRating,
  computePortalEyeAdaptationLuminance,
  createInitialTunnelComplianceState,
  evaluateMountainMissionCompletion,
  getMountainCrossingMissionSpec,
  getMountainCrossingProfile,
  getYuchangTunnelComplianceRule,
  listMountainCrossingMissions,
  sampleCorridorElevationAndGrade,
  stepMountainGradeThermalAndFuel,
  stepTunnelCompliance,
  type CrossingDirection,
  type EastTaiwanDepotId as M7DepotId,
  type EngineBrakeGearState,
  type MountainCrossingCorridorId,
  type MountainCrossingMissionId,
  type MountainGradeStepResult,
  type MountainMissionCompletionInput,
  type TunnelComplianceState,
  type WeatherStormLevel,
} from "./m7/index.ts";
import {
  CAREER_V2_STORAGE_KEY,
  ROADWORK_BANNER_LABEL,
  SPEED_CAMERA_WARN_BANNER,
  applyWorkshopStateToCareerV2,
  buildReconciledSettlementLedger,
  computeUnifiedRouteEta,
  computeWetBrakingDistanceMultiplier,
  createDefaultCareerPayloadV2,
  createZeroCabKinematicsState,
  evaluateCargoIntegrity,
  evaluateSpeedCameraZone,
  generateSeededRoadsideEvents,
  loadCareerV2WithV1Migration,
  markLandmarkDiscovered,
  migrateCareerV1ToV2,
  normalizeControlsSettings,
  purchaseCourierUpgrade,
  resolveB2cDeliveryException,
  resolveCourierUpgradeEffects,
  sampleRoadworkSignalState,
  serializeCareerV2Envelope,
  serviceVehicleAtPitStop,
  shouldTrafficYield,
  stepCabKinematics,
  type B2cDeliveryExceptionInput,
  type CabKinematicsState,
  type CargoIntegrityInput,
  type CareerSavePayloadV2,
  type ControlsCalibrationSettings,
  type CourierUpgradeId,
  type DiscoveryLandmarkId,
  type EastTaiwanHighwayName,
  type LoadCareerV2Status,
  type RoadworkSignalPhase,
} from "./m6/index.ts";
import {
  ALL_EAST_TAIWAN_DEPOT_IDS,
  DRIVER_RANK_TITLES_ZHTW,
  EAST_TAIWAN_DEPOTS,
  M3_PARODY_BRAND_META,
  createInitialCareerState,
  evaluatePreTripCheck,
  formatNtdZhTw,
  generateContractOffers,
  getActiveVehicle,
  isPayoutBlockedByCod,
  stepCareerEvent,
  type AbsentResolutionAction,
  type CareerState,
  type EastTaiwanDepotId,
  type ReversePickupTicket,
  type SafeParodyBrandId as M3SafeBrandId,
} from "./m3/index.ts";
import {
  getActiveEastTaiwanDepots,
  resolveEastTaiwanDepotsOnGraph,
  type SnappedEastTaiwanDepot,
} from "./eastTaiwanDepots.ts";
import { OnFootController } from "./onFootController.ts";
import { ModularCourierStopKits, type CourierStopVisualSet } from "./stopKits.ts";
import { CourierHud, type CourierHudSettlementOverride, type CourierHudStopRow } from "./courierHud.ts";
import { HudSubtractionController, type DispatchClipboardSummary } from "../ui/hudSubtractionController";
import { HavokVehicleBridge } from "../physics/havokVehicleBridge";
import { AvhRuntimeDispatcher } from "../audio/avhRuntimeDispatcher";
import { GfTelemetryAggregator } from "./m12/telemetryAggregator";
import type { VehicleTierId, WeatherRegimeId } from "./m12/steeringResponseCurves";

export interface SnappedMorningStop extends DeliveryStop {
  readonly realDepotId: string;
  readonly roadYawRad: number;
  readonly curbZoneType: CurbZoneType;
}

const STOP_DEPOT_BINDINGS: readonly {
  readonly edgeId: string;
  readonly edgeFrac: number;
  readonly lateralOffsetM: number;
  readonly forwardOffsetM?: number;
  readonly realDepotId: string;
  readonly curbZoneType: CurbZoneType;
}[] = [
  { edgeId: "e_conn_north_hualien", edgeFrac: 0.62, lateralOffsetM: -11.0, realDepotId: "DEPOT-HL-LYNX-MEILUN", curbZoneType: "loading_bay" },
  { edgeId: "e_guangfu_cross_w", edgeFrac: 1.0, forwardOffsetM: 18, lateralOffsetM: 9.0, realDepotId: "DEPOT-GF-POST-SUGARMILL", curbZoneType: "yellow_line" },
  { edgeId: "e_guangfu_cross_w", edgeFrac: 1.0, forwardOffsetM: 18, lateralOffsetM: -9.0, realDepotId: "DEPOT-GF-LYNX-SAT", curbZoneType: "yellow_line" },
  { edgeId: "e_guangfu_cross_w", edgeFrac: 1.0, forwardOffsetM: 42, lateralOffsetM: -9.0, realDepotId: "DEPOT-GF-LYNX-SAT", curbZoneType: "yellow_line" },
  { edgeId: "e_guangfu_cross_w", edgeFrac: 1.0, forwardOffsetM: 42, lateralOffsetM: 9.0, realDepotId: "LOCKER-GF-ZHONGSHAN", curbZoneType: "cvs_lot" },
  { edgeId: "e_yuli_cross_w", edgeFrac: 1.0, forwardOffsetM: 20, lateralOffsetM: 9.0, realDepotId: "LOCKER-YL-ZHONGSHAN", curbZoneType: "cvs_lot" },
  { edgeId: "e_yuli_cross_w", edgeFrac: 1.0, forwardOffsetM: 20, lateralOffsetM: -9.0, realDepotId: "DEPOT-YL-LYNX-ZHONGHUA", curbZoneType: "loading_bay" },
];

export class CourierManager {
  readonly scene: Scene;
  readonly world: World;
  readonly truck: Truck;
  readonly onFoot: OnFootController;
  private _stopKits: ModularCourierStopKits | null = null;
  private _buildAllStopVisualsFn: (() => void) | null = null;
  private _bootReadyForHeavyCraft = typeof window === "undefined";

  public markBootPlayable(): void {
    this._bootReadyForHeavyCraft = true;
  }
  get stopKits(): ModularCourierStopKits {
    if (!this._stopKits) {
      this._stopKits = new ModularCourierStopKits(this.scene);
    }
    return this._stopKits;
  }
  ensureStopKitsBuilt(): void {
    this._buildAllStopVisualsFn?.();
  }
  readonly hud: CourierHud;
  fleetVisuals: FleetVisualManager | null = null;
  livingStreetscape: LivingStreetscapeSystem | null = null;
  m4Cockpit: M4CockpitRig | null = null;
  m4World: M4WorldImmersionSystem | null = null;
  readonly gamepadBridge = new M4GamepadBridge();
  perspectiveMode: CameraPerspectiveMode = "chase_3p";
  wiperMode: WiperSpeedMode = "off";
  private activeLandmarkDeck: { x: number; z: number; rx: number; rz: number; y: number } | null = null;
  private exteriorCargoCulledIn1p = false;
  private showGamepadGlyphsHud = false;
  private npcAgents: NpcAgentInput[] = [];
  private handoffStage: HandoffStage = "greeting";

  readonly snappedDepots: readonly SnappedEastTaiwanDepot[];
  readonly manifest: MorningSweepShiftManifest;
  readonly stops: readonly SnappedMorningStop[];
  private readonly stopVisuals = new Map<string, CourierStopVisualSet>();

  activeStopIndex = 0;
  completedStopIds: string[] = [];
  parkingState: CurbParkingJudgeState;
  lastParkingAlerts: readonly CurbParkingHudAlert[] = [];
  pdaScanner: PdaBarcodeScannerState;
  pdaRaised = true;
  pdaStatusZh = "待命";
  photoProofVerified = false;
  codPouch: CodWaistPouchState;
  codVisible = false;
  codDueNtd = 0;
  settlement: ShiftSettlementSummary | null = null;
  settlementOverride: CourierHudSettlementOverride | null = null;
  activeLockerCabinets: LockerCabinetSlot[] = [];
  manifestCollapsed = false;
  hudDebugPillsVisible = false;

  // M2.1 Fleet state
  activeFleetTier: FleetVehicleTier = "TIER_1_COMPACT_VAN";
  scooterCargo: ScooterCargoState = createInitialScooterCargoState(false);
  reeferState: DualZoneReeferState = createInitialDualZoneReeferState({
    initialFrozenTempC: -18.0,
    initialChilledTempC: 3.5,
  });
  tailLiftStatus: HydraulicTailLiftStatus = createInitialTailLiftStatus();
  rollCageBrakeLatched = true;
  rollCagesDeployedAtApron = false;
  rollCageHazardZh: string | null = null;
  scooterWindAlertZh: string | null = null;
  crosswindSpeedKmh = 0;
  surfaceCondition: SurfaceCondition = "dry";
  activeRoadGradePct = 0;

  // M2.2 Mission HUD slots
  missionTitleZh = "晨間掃街路線";
  activeMissionIdM2: EastTaiwanMissionIdM2 | null = null;
  activeMissionPlanM2: EastTaiwanMissionPlanM2 | null = null;
  lastFleetSettlementM2: FleetShiftSettlementReport | null = null;
  mataanBarrier: MataanBarrierProp | null = null;
  customHudStops: readonly CourierHudStopRow[] | null = null;
  overflowPromptZh: string | null = null;
  detourBannerZh: string | null = null;
  tunnelBannerZh: string | null = null;

  // M3.1 Career & WebAudio state (sandboxFreeSwitch defaults false!)
  readonly audio = new CourierAudioEngine();
  careerState: CareerState = createInitialCareerState({
    worldSeed: 20261222,
    startingDepotId: "HUALIEN_MEILUN",
  });
  devHarnessFreeSwitch = false;
  careerCrosswindBannerZh: string | null = null;
  careerWorkflowCardZh: string | null = null;
  careerContractBoardVisible = false;
  careerDepotPreviewId: EastTaiwanDepotId = "HUALIEN_MEILUN";
  private lastHazardFlash = false;
  private lastCvsChimeStopId: string | null = null;

  private activeLockerOpenRatio = 1.0;
  private hudThrottleAccum = 0;
  private reeferAccum = 0;
  private scanPulseActive = false;

  // M5.1 Live Navigation Graph & Grounded Waypoint Chevron Guide (+1 mat -> max 77m, <= +2 draws!)
  readonly navGraph: NavRouteGraph = buildEastTaiwanNavGraph();
  lastNavGuidance: NavGuidanceFrame | null = null;
  private navOffRouteState: NavOffRouteState = { isOffRoute: false, lateralDeviationM: 0, recalculationCount: 0 };
  private waypointGuideMat: StandardMaterial | null = null;
  private waypointChevronMesh: Mesh | null = null;
  private waypointRingMesh: Mesh | null = null;
  private navAccum = 0;
  private navPulseSec = 0;

  // M5.2 Multi-Shift Career Persistence, Cold-Start Dispatch Lobby & 5-Step Onboarding (`0d / 0m`)
  careerSavePayload: CareerSavePayloadV1 = createDefaultCareerPayload();
  careerLoadStatus: CareerLoadStatus = "empty_default";
  careerLoadReason: string | null = null;
  onboardingState: OnboardingState = createOnboardingState("generic", false);
  readonly lobbyUi: M5CareerLobbyUi;
  private lastOdoTickX = 0;
  private lastOdoTickZ = 0;
  private odoInitialized = false;
  private lastNavEdgeId = "";
  private emaCruiseKmh = 48;
  private startGameCallback: (() => void) | null = null;

  // M6.1/M6.2 Roadside events, fragile cargo integrity, v2 persistence, workshop, controls & cab suspension nod
  m6WorldCraft: M6WorldCraftSystem | null = null;
  m7Craft: M7MountainCrossingsCraft | null = null;
  m8Craft: M8ColdChainNightshiftCraft | null = null;
  m9Craft: M9TyphoonDispatchCraft | null = null;
  m10Craft: M10TaitungCorridorCraft | null = null;
  m10Audio: M10WebAudioEngine = new M10WebAudioEngine();
  // M10.2 Taitung Southern Extension & WebAudio DSP live state
  m10Active = false;
  m10WaveId: SouthernWaveId | null = null;
  m10StagedZoneId: SouthernLandmarkZoneId | null = null;
  m10ShorePowerConnected = false;
  m10LastSettlement: DoubleEntrySettlementResult | null = null;
  m10DbaSamples: CabDbaExposureSample[] = [];
  m10CareerV4: CareerSaveV4 = createDefaultCareerSaveV4();
  m10AudioPillEnabled = true;
  // M11.2 South-Link PBR Corridor, Gamepad Haptics, 90s Replay/Photo & Career v5
  m11Craft: M11SouthLinkCorridorCraft | null = null;
  m11Haptics: M11GamepadHapticsAdapter = new M11GamepadHapticsAdapter();
  m11ReplayPhoto: M11ReplayPhotoRuntime | null = null;
  m11Active = false;
  m11WaveId: SouthLinkWaveId | null = null;
  m11StagedZoneId: SouthLinkZoneId | null = null;
  m11ShorePowerConnected = false;
  private m11DriveTelemetrySpeedKmh: number | null = null;
  m11DailyChallenge: DailyDispatchChallengeSpec = generateDailyDispatchChallenge("2026-12-24");
  m11LastSettlement: SouthLinkSettlementReceipt | null = null;
  m11CareerV5: CareerSaveV5 = createDefaultCareerSaveV5();
  m11HapticsPillEnabled = true;
  // M12 Kinesthetics & HUD Subtraction runtime (career mode, non-invasive to M1–M11 physics/camera)
  m12Hud!: HudSubtractionController;
  m12Bridge!: HavokVehicleBridge;
  m12Avh!: AvhRuntimeDispatcher;
  m12Telemetry: GfTelemetryAggregator = new GfTelemetryAggregator();
  private m12ChassisRoot: TransformNode | null = null;
  private m12ScenarioKey = "";
  private m12LastStagedStopId: string | null = null;
  m11CaopuTunnelReverbWet = 0.0;
  m11CaopuHeadlightsRequired = false;
  m11JinlunDeckOffsetM = 0;
  // M9.2 Live Typhoon Dispatch State (hard-disabled unless typhoon mode is active)
  m9TyphoonActive = false;
  m9Seed = 20261222;
  m9ElapsedSec = 980;
  m9ManualOverrides: ManualCorridorOverrides = {};
  m9Weather: TyphoonWeatherSnapshot = sampleTyphoonWeather(20261222, 980);
  m9ClosureGraph: CorridorGraphSnapshot = evaluateCorridorClosureGraph(this.m9Weather);
  m9DetourPlan: DetourPlanResult | null = null;
  m9CrosswindOut: CrosswindImpulseOutput | null = null;
  m9WetState: WetTractionState = createInitialWetTractionState();
  m9WetOut: WetTractionStepOutput | null = null;
  m9PortalZone: PortalShearZone = "none";
  m9PortalDistM = 200;
  m9BridgeZone: CoastalBridgeZone = "none";
  m9SubmergedApronMm = 0;
  m9TireWear01 = 0.3;
  m9TirePressureKpa = 280;
  m9ActiveWaveId: string | null = null;
  m9GateCountdownSec: number | null = null;
  m9GateSlaGraceSec: number | null = null;
  m9LastReceipt: HazardSettlementReceipt | null = null;
  m9CareerV3: CareerProfilePayloadV3 = {
    driverId: "DRV-EAST-TW-01",
    balanceTwd: 17150,
    completedShifts: 1,
    reputationScore: 480,
    unlockedVehicles: ["T0", "T1", "T2A", "T2B"],
    coldChainStats: { completedNightShifts: 1, shorePowerPrecoolCount: 1, zeroExcursionStreak: 1 },
    customTags: { region: "east_taiwan" },
    typhoonShiftsCompleted: 0,
    cumulativeHazardAllowanceTwd: 0,
    cumulativeMotcSubsidyTwd: 0,
    forceMajeureWaiverCount: 0,
    typhoonLedgerHistory: [],
  };
  // M8.2 Live Cold-Chain & Night-Shift State
  m8ThermalState: DualZoneThermalState = createInitialDualZoneThermalState();
  m8DoorIngress: DoorIngressState = createInitialDoorIngressState({ pvcStripCurtainFitted: true });
  m8LastParasiticLoad: ReeferParasiticLoadResult = computeReeferParasiticLoad("eco_auto", 22, 900, 0, 0);
  m8ExcursionStop: StopExcursionIntegral = createStopExcursionIntegral("STOP-M8-ACTIVE", -18.0, 3.5);
  m8CompressorFuelLiters = 0;
  m8UsedDongyouPrecool = false;
  m8ActiveWaveId: NightWaveId | null = null;
  m8ShorePowerActive = false;
  m8RequestedBeam: HeadlightBeamMode = "low_beam";
  m8StreetLitZone = false;
  m8OncomingDistM: number | null = null;
  m8LastClockMin = 1080;
  m8ElevationM = 12;
  m8ColdChainHudEnabled = false;
  m8CareerV2: CourierCareerV2Record = migrateM8CareerV1ToV2({
    schemaVersion: 1,
    driverId: "DRV-EAST-001",
    balanceNtd: 15000,
    completedShifts: 0,
    averageRating: 4.8,
    unlockedVehicleTiers: ["TIER_0_SCOOTER_125", "TIER_1_COMPACT_VAN", "TIER_2A_BOX_3T5", "TIER_2B_REEFER_DUAL"],
    mountainCrossingsCompleted: 1,
  });
  tunnelCompliance: TunnelComplianceState = createInitialTunnelComplianceState();
  brakeTempC: number = MOUNTAIN_AMBIENT_TEMP_C;
  engineBrakeGear: EngineBrakeGearState = "D";
  lastMountainGradeStep: MountainGradeStepResult | null = null;
  private mountainTelemetryActive = false;
  private mountainCorridorLabelZh = "台30線 玉長公路";
  private mountainGradePct = 0;
  private activeM7MissionId: MountainCrossingMissionId | null = null;
  cargoIntegrityPct: number | null = null;
  b2cExceptionLabelZh: string | null = null;
  speedcamBannerZh: string | null = null;
  roadworkBannerZh: string | null = null;
  private roadworkPhaseOverride: RoadworkSignalPhase | undefined = undefined;
  private lastSpeedcamFineNtd = 0;
  careerSavePayloadV2: CareerSavePayloadV2 = createDefaultCareerPayloadV2();
  careerV2LoadStatus: LoadCareerV2Status = "created_fresh";
  careerV2MigratedFromV1 = false;
  cabKinematics: CabKinematicsState = createZeroCabKinematicsState();
  private prevSimSpeedMps = 0;
  private prevSimYawRad = 0;
  private m6AudioAccumSec = 0;

  private static readonly WORLD_EDGE_TO_NAV_SEGMENT: Readonly<Record<string, readonly [string, string, number, number]>> = {
    e_ta11_hualien_yanliao: ["HUALIEN_PORT", "FENGBIN_COAST", 0.0, 0.4],
    e_ta11_yanliao_fengbin: ["HUALIEN_PORT", "FENGBIN_COAST", 0.4, 1.0],
    e_ta11_fengbin_shitiping: ["FENGBIN_COAST", "DAGANGKOU_COAST", 0.0, 1.0],
    e_ta11_shitiping_changbin: ["DAGANGKOU_COAST", "NINGPU_COAST_JUNCTION", 0.0, 1.0],
    e_ta11_changbin_chenggong: ["NINGPU_COAST_JUNCTION", "CHENGGONG_HARBOR", 0.0, 1.0],
    e_ta11_chenggong_donghe: ["CHENGGONG_HARBOR", "CHENGGONG_HARBOR_PIER", 0.0, 1.0],
    e_ta9_jian_fenglin: ["JIAN_ZHONGZHENG", "GUANGFU_JUNCTION", 0.0, 1.0],
    e_ta9_fenglin_guangfu: ["GUANGFU_JUNCTION", "GUANGFU_SUGAR", 0.0, 1.0],
    e_ta9_guangfu_ruisui: ["GUANGFU_SUGAR", "RUISUI_STATION", 0.0, 1.0],
    e_ta9_xiuguluan_bridge: ["RUISUI_STATION", "YULI_ZHONGSHAN", 0.0, 0.25],
    e_ta9_ruisui_yuli: ["RUISUI_STATION", "YULI_ZHONGSHAN", 0.25, 1.0],
    e_ta9_yuli_chishang: ["YULI_ZHONGSHAN", "CHISHANG_FUXING", 0.0, 1.0],
    e_ta9_chishang_guanshan: ["CHISHANG_FUXING", "CHISHANG_PADDIES", 0.0, 1.0],
    e_ta30_west_climb: ["ANTONG_JUNCTION", "YUCHANG_TUNNEL_WEST", 0.0, 0.96],
    e_ta30_yuchang_tunnel: ["YUCHANG_TUNNEL_WEST", "YUCHANG_TUNNEL_EAST", 0.0, 1.0],
    e_ta30_east_descent: ["YUCHANG_TUNNEL_EAST", "NINGPU_COAST_JUNCTION", 0.0, 1.0],
    e_ta11a_west_climb: ["GUANGFU_SUGAR", "FENGBIN_COAST", 0.0, 0.45],
    e_ta11a_east_descent: ["GUANGFU_SUGAR", "FENGBIN_COAST", 0.45, 1.0],
    e_guangfu_cross_w: ["GUANGFU_DOWNTOWN", "GUANGFU_CVS_BAY", 0.0, 1.0],
    e_conn_north_hualien: ["HUALIEN_MEILUN", "HUALIEN_PORT", 0.0, 1.0],
  };

  /**
   * M7.4/M8.0: Override static corridor copy on `e_ta30_yuchang_tunnel`, `e_ta30_east_descent`,
   * and `e_ta11a_*` so inside-bore navigation counts down remaining bore distance to the east portal
   * (`出玉長隧道東口 · 剩餘 <N> m`) and eastbound exit / Guangfeng Pass never show stale warnings.
   */
  private applyMountainNavGuidanceCopy(
    g: NavGuidanceFrame,
    edgeId: string | null,
    edgeS?: number,
  ): NavGuidanceFrame {
    if (edgeId === "e_ta30_yuchang_tunnel" || this.tunnelCompliance.inTunnelBore) {
      const tunEdge = this.world.graph.getEdge("e_ta30_yuchang_tunnel");
      const progressM = this.tunnelCompliance.inTunnelBore
        ? this.tunnelCompliance.distanceInsideBoreM
        : tunEdge && typeof edgeS === "number" && tunEdge.length > 0
          ? Math.max(0, Math.min(1, edgeS / tunEdge.length)) * YUCHANG_TUNNEL_BORE_LENGTH_M
          : YUCHANG_TUNNEL_BORE_LENGTH_M * 0.5;
      const remainingM = Math.max(0, Math.round(YUCHANG_TUNNEL_BORE_LENGTH_M - progressM));
      const remLabel = remainingM.toLocaleString("en-US");
      return {
        ...g,
        activeHighway: "台30線玉長公路",
        nextManeuverDistanceM: remainingM,
        instructionZh: "出玉長隧道東口 · 維持開燈限速 50 km/h",
        tunnelRuleBannerZh: `剩餘 ${remLabel} m · 禁變換車道`,
        tunnelRuleActive: true,
        isOffRoute: false,
        lateralDeviationM: 0,
        offRouteState: { ...g.offRouteState, isOffRoute: false, lateralDeviationM: 0 },
      };
    }
    if (edgeId === "e_ta30_east_descent") {
      return {
        ...g,
        activeHighway: "台30線玉長公路",
        instructionZh: "玉長東口下坡 · 請用低速檔引擎煞車",
        tunnelRuleBannerZh: "往成功漁港 / 台11線 · 注意煞車溫度",
        isOffRoute: false,
        lateralDeviationM: 0,
        offRouteState: { ...g.offRouteState, isOffRoute: false, lateralDeviationM: 0 },
      };
    }
    if (edgeId === "e_ta11a_west_climb" || edgeId === "e_ta11a_east_descent") {
      return {
        ...g,
        activeHighway: "台11甲光豐公路",
        instructionZh: "海岸山脈髮夾彎 · 彎道減速 35 km/h",
        tunnelRuleBannerZh: "光復 ↔ 豐濱 19.2K · 險降坡 9% 請用低速檔",
        isOffRoute: false,
        lateralDeviationM: 0,
        offRouteState: { ...g.offRouteState, isOffRoute: false, lateralDeviationM: 0 },
      };
    }
    return g;
  }

  /** M8.0: Single canonical active vehicle gear & fuel telemetry shared across all HUD pills & 1P MFD. */
  private getCanonicalGearState(): {
    readonly gearNumber: number;
    readonly gearCode: string;
    readonly gearLabel: string;
    readonly isParked: boolean;
    readonly speedKmh: number;
  } {
    const tx = this.truck.vanTransmission;
    const speedKmh = this.m11DriveTelemetrySpeedKmh ?? Math.abs(this.truck.speed) * 3.6;
    if (this.m11DriveTelemetrySpeedKmh === null && this.truck.speed < -0.1) {
      return { gearNumber: -1, gearCode: "R", gearLabel: "R", isParked: false, speedKmh };
    }
    if (speedKmh < 1) {
      return { gearNumber: 0, gearCode: "P/N", gearLabel: "P/N", isParked: true, speedKmh };
    }
    const gNum =
      tx === "5MT"
        ? Math.min(5, Math.max(1, Math.ceil(speedKmh / 18)))
        : Math.min(4, Math.max(1, Math.ceil(speedKmh / 22)));
    const gearCode = `D${gNum}`;
    const gearLabel = tx === "5MT" ? `${gNum}檔` : gearCode;
    return { gearNumber: gNum, gearCode, gearLabel, isParked: false, speedKmh };
  }

  private getActiveFuelPct(): number {
    return Math.max(0, Math.min(100, Math.round((this.careerSavePayloadV2.fuelByTier01[this.activeFleetTier] ?? 1) * 100)));
  }

  private isAtEastOilPitStop(): boolean {
    const anc = this.m6WorldCraft?.getEastOilAnchor() ?? null;
    if (!anc) return false;
    return Math.hypot(this.truck.x - anc.x, this.truck.z - anc.z) < 28;
  }

  /**
   * M5.4: Project actual `world.graph` road-edge pose + lateral offset onto the locked
   * `navigationDirector.ts` corridor segment so on-road driving produces authentic
   * `isOffRoute === false` guidance while preserving real `> 28 m` off-route hysteresis!
   */
  projectWorldPoseToNavCoord(worldX: number, worldZ: number): {
    readonly navXZ: { readonly x: number; readonly z: number };
    readonly edgeId: string | null;
    readonly edgeS: number;
    readonly lateralM: number;
    readonly suggestedStopIds: readonly string[] | null;
  } {
    let bestEdgeId: string | null = null;
    let bestEdgeS = 0;
    let bestDistSq = Infinity;
    let bestT = 0;
    let bestSignedLat = 0;
    for (const edgeId of Object.keys(CourierManager.WORLD_EDGE_TO_NAV_SEGMENT)) {
      const edge = this.world.graph.getEdge(edgeId);
      if (!edge) continue;
      const samples = edge.samples;
      for (let i = 0; i < samples.length; i++) {
        const s = samples[i]!;
        const dx = worldX - s.x;
        const dz = worldZ - s.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestEdgeId = edgeId;
          bestEdgeS = s.s;
          bestT = samples.length > 1 ? i / (samples.length - 1) : 0;
          bestSignedLat = dx * s.rx + dz * s.rz;
        }
      }
    }
    const bestDist = Math.sqrt(bestDistSq);
    if (!bestEdgeId || bestDist > 64) {
      return { navXZ: { x: worldX, z: worldZ }, edgeId: null, edgeS: 0, lateralM: bestDist, suggestedStopIds: null };
    }
    const seg = CourierManager.WORLD_EDGE_TO_NAV_SEGMENT[bestEdgeId]!;
    const wa = this.navGraph.waypoints[seg[0]];
    const wb = this.navGraph.waypoints[seg[1]];
    if (!wa || !wb) {
      return { navXZ: { x: worldX, z: worldZ }, edgeId: bestEdgeId, edgeS: bestEdgeS, lateralM: bestDist, suggestedStopIds: null };
    }
    const u = seg[2] + (seg[3] - seg[2]) * Math.max(0, Math.min(1, bestT));
    const sx = wb.posXZ.x - wa.posXZ.x;
    const sz = wb.posXZ.z - wa.posXZ.z;
    const len = Math.hypot(sx, sz) || 1;
    const rx = sz / len;
    const rz = -sx / len;
    // Keep genuine lateral offset for real > 28m off-route hysteresis!
    const latClamped = Math.max(-180, Math.min(180, bestSignedLat));
    return {
      navXZ: {
        x: wa.posXZ.x + sx * u + rx * latClamped,
        z: wa.posXZ.z + sz * u + rz * latClamped,
      },
      edgeId: bestEdgeId,
      edgeS: bestEdgeS,
      lateralM: Math.abs(bestSignedLat),
      suggestedStopIds: [seg[0], seg[1]],
    };
  }

  setOnStartGame(cb: () => void): void {
    this.startGameCallback = cb;
  }
  private static readonly NT_FMT = new Intl.NumberFormat("zh-TW");

  constructor(scene: Scene, world: World, truck: Truck, havokEnabled: boolean) {
    this.scene = scene;
    this.world = world;
    this.truck = truck;

    this.snappedDepots = resolveEastTaiwanDepotsOnGraph(world.graph);
    this.manifest = generateMorningSweepShift(20261221, { enableGhostParcelFlag: true });
    this.stops = this.snapStopsToRoadGraph(this.manifest.stops);

    this.parkingState = createCurbParkingJudgeState(20261221);
    this.pdaScanner = createPdaScannerState();
    this.codPouch = createCodWaistPouch();

    const lockerStop = this.stops.find((s) => s.archetype === "smart_locker");
    if (lockerStop?.lockerRule) {
      this.activeLockerCabinets = [...lockerStop.lockerRule.cabinets];
    }

    this.onFoot = new OnFootController(
      scene,
      havokEnabled,
      { x: truck.x, y: truck.y, z: truck.z },
      truck.yaw,
    );

    let bay = createVehicleCargoBayState({
      installEutecticColdBox: true,
      initialColdBoxTempC: -12.0,
      trolleyStowed: true,
    });
    bay = {
      ...bay,
      doors: {
        ...bay.doors,
        rear_tailgate: { ...bay.doors.rear_tailgate, phase: "open", openRatio01: 1 },
      },
    };
    this.manifest.outboundParcels.forEach((p, idx) => {
      if (p.tempTier !== "ambient") {
        const res = stowParcelInCargoBay(bay, p, "cold_box", false);
        if (res.ok) bay = res.state;
      } else {
        const zone = idx % 2 === 0 ? "curbside_door" : "rear_tailgate";
        const res = stowParcelInCargoBay(bay, p, zone, false);
        if (res.ok) bay = res.state;
      }
    });
    bay = {
      ...bay,
      doors: {
        ...bay.doors,
        rear_tailgate: { ...bay.doors.rear_tailgate, phase: "closed", openRatio01: 0 },
      },
    };
    this.truck.setCargoBayState(bay);

    if (typeof world.chunkStreamer.setCourierApronKeepouts === "function") {
      const m10Keepouts = M10TaitungCorridorCraft.computeKeepoutZones(world);
      world.chunkStreamer.setCourierApronKeepouts([
        ...this.stops.map((st) => ({ x: st.position.x, z: st.position.z, r: 15.0 })),
        ...m10Keepouts,
      ]);
    }

    const buildStopAt = (st: SnappedMorningStop): void => {
      if (this.stopVisuals.has(st.stopId)) return;
      const bind = STOP_DEPOT_BINDINGS[st.sequenceIndex] ?? STOP_DEPOT_BINDINGS[0]!;
      const visYaw = st.roadYawRad + (bind.lateralOffsetM > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
      const vis = this.stopKits.buildStopVisual({
        stopId: st.stopId,
        archetype: st.archetype,
        brandId: st.brandId,
        titleZh: st.nameZh,
        subZh: `${st.townZh} · ${st.addressZh}`,
        position: st.position,
        yawRad: visYaw,
        curbZoneType: st.curbZoneType,
      });
      this.stopVisuals.set(st.stopId, vis);
    };
    // M13.2: Defer stop kits until post-boot streaming (or immediately on non-browser tests / on-demand ensureStopKitsBuilt).
    if (typeof window === "undefined") {
      for (let i = 0; i < this.stops.length; i++) buildStopAt(this.stops[i]!);
    }
    this._buildAllStopVisualsFn = () => {
      for (let i = 0; i < this.stops.length; i++) buildStopAt(this.stops[i]!);
    };

    this.hud = new CourierHud({
      onToggleHazard: () => this.truck.toggleBlinker("hazard"),
      onToggleDoor: (door) => this.toggleVanDoor(door),
      onToggleTrolley: () => this.toggleTrolley(),
      onTogglePda: () => {
        this.pdaRaised = !this.pdaRaised;
        this.renderHud();
      },
      onScanPda: () => this.triggerBarcodeScanComplete(),
      onCodGiveChange: (denom) => this.handleCodQuickChange(denom),
      onCloseSettlement: () => {
        this.settlement = null;
        this.settlementOverride = null;
        this.renderHud();
      },
      onSelectStop: (idx) => {
        this.activeStopIndex = Math.max(0, Math.min(this.stops.length - 1, idx));
        this.renderHud();
      },
      onToggleManifestCollapsed: () => {
        this.manifestCollapsed = !this.manifestCollapsed;
        this.renderHud();
      },
      onSelectFleetTier: (tier) => this.setFleetTier(tier),
      onToggleAudioMute: () => {
        this.m10Audio.unlockFromUserGesture();
        const next = this.m10Audio.setMasterMuted(!this.m10Audio.getSettings().masterMuted);
        this.persistM10AudioSettings(next);
        this.renderHud();
      },
    });
    this.hud.setVisible(false);

    // M12: HUD subtraction, dynamic cargo/weather bridge & AVH dispatcher (career mode).
    this.m12Hud = new HudSubtractionController({
      initialHudVisible: true,
      initialDebugVisible: false,
      crucibleHudSubtraction: false,
      attachKeyboardHooks: false,
      onSinglePressDispatchAccepted: (summary) => {
        this.careerWorkflowCardZh = `${summary.carrierParodyName}｜${summary.routeTitle}（${summary.parcelCount} 件・${Math.round(summary.payloadKg)} kg）已簽收出發`;
        this.renderHud();
      },
    });
    try {
      this.hudDebugPillsVisible = new URLSearchParams(location.search).get("debug") === "1";
    } catch { /* non-browser */ }
    this.m12ChassisRoot = new TransformNode("m12_career_chassis_root", scene);
    this.m12Avh = new AvhRuntimeDispatcher({
      getTelemetryAggregator: () => this.m12Telemetry,
    });
    this.m12Bridge = new HavokVehicleBridge({
      scene,
      chassisNode: this.m12ChassisRoot,
      initialTier: this.fleetTierToM12Tier(),
      initialPayloadRatio: 0.45,
      initialWeather: this.resolveM12Weather(),
      onKinestheticEvent: (ev) => {
        this.m12Avh.triggerEvent({
          eventKind: ev.kind,
          tier: this.fleetTierToM12Tier(),
          speedKmh: ev.speedKmh,
          intensity: ev.intensity,
          includeRearAxleFollowUp: ev.includeRearAxleFollowUp,
        });
      },
    });

    // M5.2 + M6.2: Load persisted career save (`v1` legacy compat + `v1 → v2` migration to `tts.courier.career.v2`)!
    const storage = this.getSafeLocalStorage();
    if (storage) {
      const loadedV2 = loadCareerV2WithV1Migration(storage, new Date().toISOString());
      this.careerSavePayloadV2 = loadedV2.payload;
      this.careerV2LoadStatus = loadedV2.status;
      this.careerV2MigratedFromV1 = loadedV2.migratedFromV1;
      const loaded = loadCareerFromStorage(storage);
      this.careerSavePayload = loaded.payload;
      this.careerLoadStatus = loaded.status;
      this.careerLoadReason = loaded.reason;
    } else {
      this.careerSavePayload = createDefaultCareerPayload();
      this.careerLoadStatus = "empty_default";
      this.careerSavePayloadV2 = createDefaultCareerPayloadV2();
      this.careerV2LoadStatus = "created_fresh";
    }
    this.onboardingState = createOnboardingState(
      this.gamepadBridge.getProfileId(),
      this.careerSavePayload.onboardingCompleted,
    );

    this.lobbyUi = new M5CareerLobbyUi({
      onLaunchSelection: (sel) => {
        this.applyLobbySelection(sel);
      },
      onDismissLobby: () => {
        this.dismissLobby();
      },
      onToggleDrawer: () => {
        this.syncLobbyUi();
      },
      onExportJson: () => this.exportCareerJson(),
      onImportJson: (raw) => this.importCareerJson(raw),
      onResetSave: () => this.resetCareerSave(),
      onSkipOnboarding: () => {
        this.onboardingState = skipOnboardingState(this.onboardingState);
        this.syncLobbyUi();
      },
      onReplayOnboarding: () => {
        this.onboardingState = replayOnboardingState(this.onboardingState, this.gamepadBridge.getProfileId());
        this.syncLobbyUi();
      },
      onSelectGamepadProfile: (profileId) => {
        this.gamepadBridge.forceProfile(profileId);
        this.onboardingState = createOnboardingState(profileId, this.onboardingState.isCompleted);
        this.renderHud();
        this.syncLobbyUi();
      },
      onPitStopService: (req) => {
        this.serviceAtEastOil(req);
      },
      onPurchaseUpgrade: (upgradeId) => {
        this.purchaseFleetUpgrade(upgradeId);
      },
      onUpdateControls: (partial) => {
        this.updateControlsSettings(partial);
      },
      onLaunchDiscoveryLandmark: (landmarkId) => {
        this.markDiscoveryStamp(landmarkId);
        if (landmarkId === "yuchang_tunnel") {
          this.dismissLobby();
          this.startGameCallback?.();
          this.setHudVisible(true);
          this.syncLobbyUi();
        } else {
          this.applyLobbySelection({ mode: "free_roam_landmark", landmarkId });
        }
      },
      onLaunchM7Mission: (missionId) => {
        this.activateM7Mission(missionId);
        this.dismissLobby();
      },
      onLaunchM8Wave: (waveId) => {
        this.activateM8NightWave(waveId, this.lobbyUi.getM8PrecoolEnabled());
        this.dismissLobby();
      },
      onLaunchM9Wave: (waveId) => {
        this.activateM9TyphoonWave(waveId);
        this.dismissLobby();
      },
      onLaunchM10Wave: (waveId) => {
        this.m10Audio.unlockFromUserGesture();
        this.activateM10SouthernWave(waveId);
        this.dismissLobby();
      },
      onUpdateM10Audio: (settings) => {
        this.m10Audio.unlockFromUserGesture();
        this.m10Audio.setSettings(settings);
        this.persistM10AudioSettings(settings);
        this.renderHud();
      },
      onLaunchM11Wave: (waveId) => {
        this.m10Audio.unlockFromUserGesture();
        this.activateM11SouthLinkWave(waveId);
        this.dismissLobby();
      },
      onLaunchM11Daily: (challenge) => {
        this.m10Audio.unlockFromUserGesture();
        this.m11DailyChallenge = challenge;
        this.activateM11SouthLinkWave(
          challenge.requiresTunnelHeadlights
            ? "m11-caopu-tunnel-4617m-express"
            : challenge.assignedTier === "T2B"
              ? "m11-dawu-harbor-south-coldchain"
              : "m11-taimali-sunrise-daylily-express",
        );
        this.dismissLobby();
      },
      onUpdateM11Haptics: (patch) => {
        const next = this.m11Haptics.setSettings(patch);
        this.m11CareerV5 = updateCareerHapticsSettingsV5(this.m11CareerV5, next);
        try {
          this.getSafeLocalStorage()?.setItem(CAREER_STORAGE_KEY_V5, serializeCareerSaveV5(this.m11CareerV5));
        } catch { /* ignore */ }
        this.syncM11LobbyContext();
        this.renderHud();
      },
    });

    // M11.2: Load / migrate Career v5 (`tts.courier.career.v5` <- `v4` <- `v3` <- `v2` <- `v1` <- default)
    if (storage) {
      const rawV5 = storage.getItem(CAREER_STORAGE_KEY_V5);
      const rawV4m = storage.getItem(CAREER_STORAGE_KEY_V4);
      const rawV3m = storage.getItem("tts.courier.career.v3");
      const rawV2m = storage.getItem("tts.courier.career.v2");
      const rawV1m = storage.getItem("tts.courier.career.v1");
      if (rawV5) {
        this.m11CareerV5 = migrateCareerSaveToV5(rawV5, CAREER_STORAGE_KEY_V5).save;
      } else if (rawV4m) {
        this.m11CareerV5 = migrateCareerSaveToV5(rawV4m, CAREER_STORAGE_KEY_V4).save;
      } else if (rawV3m) {
        this.m11CareerV5 = migrateCareerSaveToV5(rawV3m, "tts.courier.career.v3").save;
      } else if (rawV2m) {
        this.m11CareerV5 = migrateCareerSaveToV5(rawV2m, "tts.courier.career.v2").save;
      } else if (rawV1m) {
        this.m11CareerV5 = migrateCareerSaveToV5(rawV1m, "tts.courier.career.v1").save;
      } else {
        this.m11CareerV5 = createDefaultCareerSaveV5();
      }
    }
    this.m11Haptics.setSettings(this.m11CareerV5.hapticsSettings);
    this.syncM11LobbyContext();

    // M10.2: Load / migrate Career v4 (`tts.courier.career.v4` <- `v3` <- default)
    if (storage) {
      const rawV4 = storage.getItem(CAREER_STORAGE_KEY_V4);
      const rawV3 = storage.getItem("tts.courier.career.v3");
      if (rawV4) {
        const res = migrateCareerSaveToV4(rawV4);
        this.m10CareerV4 = res.save;
      } else if (rawV3) {
        const res = migrateCareerSaveToV4(rawV3);
        this.m10CareerV4 = res.save;
        try { storage.setItem(CAREER_STORAGE_KEY_V4, serializeCareerSaveV4(this.m10CareerV4)); } catch { /* ignore */ }
      } else {
        this.m10CareerV4 = createDefaultCareerSaveV4();
      }
    }
    this.m10Audio.setSettings(this.m10CareerV4.audioSettings);
    this.lobbyUi.setM10AudioContext(this.m10Audio.getSettings(), this.m10Audio.getTelemetry());
    if (typeof window !== "undefined") {
      const unlockOnce = () => { this.m10Audio.unlockFromUserGesture(); };
      window.addEventListener("pointerdown", unlockOnce, { once: true, passive: true });
      window.addEventListener("keydown", unlockOnce, { once: true, passive: true });
    }

    if (this.careerLoadStatus === "recovered_corrupt") {
      this.lobbyUi.showNotice(`偵測到損毀存檔，已安全重設為預設職涯（${this.careerLoadReason ?? "recovered_corrupt"}）`);
    }

    // Parse `?autostart=1` query flag via locked M5 RC helper (`parseLaunchQueryFlags`)
    const flags = parseLaunchQueryFlags(typeof window !== "undefined" ? window.location.search : "");
    if (!flags.autostart && typeof window !== "undefined") {
      this.lobbyUi.setLobbyVisible(true);
      this.syncLobbyUi();
    } else if (typeof window === "undefined") {
      this.syncLobbyUi();
    }
  }

  private getSafeLocalStorage(): Storage | null {
    try {
      return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
    } catch {
      return null;
    }
  }

  private computeUnifiedEtaSeconds(g: NavGuidanceFrame, liveSpeedKmh: number): number {
    if (g.distanceRemainingM <= 8) return 0;
    const rawLimit = g.speedLimitKmh > 0 ? g.speedLimitKmh : 60;
    const prevEma = liveSpeedKmh > 5 && Math.abs(liveSpeedKmh - this.emaCruiseKmh) > 14 ? liveSpeedKmh : this.emaCruiseKmh;
    const unified = computeUnifiedRouteEta(
      g.distanceRemainingM,
      liveSpeedKmh > 5 ? liveSpeedKmh : this.emaCruiseKmh,
      prevEma,
      rawLimit,
      this.onFoot.isOnFootOrTransitioning(),
    );
    this.emaCruiseKmh = unified.emaCruiseKmh > 0 ? unified.emaCruiseKmh : this.emaCruiseKmh;
    return unified.etaSec;
  }

  private ensureM6WorldCraft(): M6WorldCraftSystem | null {
    if (this.m6WorldCraft) return this.m6WorldCraft;
    const cv = this.truck.compactVan;
    const m4w = this.ensureM4World();
    if (!cv?.materials[1] || !m4w) return null;
    this.m6WorldCraft = new M6WorldCraftSystem(
      this.scene,
      cv.materials[1],
      this.stopKits.sharedGlowMat,
      () => m4w.ensureAdditiveBeamMat(),
    );
    return this.m6WorldCraft;
  }

  private ensureM7Craft(): M7MountainCrossingsCraft | null {
    if (this.m7Craft) {
      this.m7Craft.ensureBuilt(this.world);
      return this.m7Craft;
    }
    const cv = this.truck.compactVan;
    const m6c = this.ensureM6WorldCraft();
    if (!cv?.materials[1] || !m6c) return null;
    this.m7Craft = new M7MountainCrossingsCraft(
      this.scene,
      cv.materials[1],
      this.stopKits.sharedGlowMat,
      () => m6c.getSignAtlasMat(),
    );
    this.m7Craft.ensureBuilt(this.world);
    return this.m7Craft;
  }

  private ensureM11Craft(): M11SouthLinkCorridorCraft | null {
    this._bootReadyForHeavyCraft = true;
    if (this.m11Craft) return this.m11Craft;
    this.m11Craft = new M11SouthLinkCorridorCraft(this.scene);
    this.m11Craft.setTruckRoot(this.truck.tractorRoot);
    this.m11Craft.setShorePowerConnected(this.m11ShorePowerConnected);
    this.m11Craft.ensureAllZones(this.world);
    return this.m11Craft;
  }

  private ensureM11ReplayPhoto(): M11ReplayPhotoRuntime {
    if (!this.m11ReplayPhoto) {
      this.m11ReplayPhoto = new M11ReplayPhotoRuntime(() => {
        this.lobbyUi?.setPhotoReplayActive(false);
        this.renderHud();
      });
    }
    return this.m11ReplayPhoto;
  }

  private syncM11LobbyContext(): void {
    const hs = this.m11Haptics.getSettings();
    const ht = this.m11Haptics.getTelemetry();
    this.lobbyUi.setM11Context({
      dailyDateIso: this.m11DailyChallenge.dateIso,
      profileId: hs.profileId,
      enabled: hs.enabled,
      masterIntensity01: hs.masterIntensity01,
      activeReasonZh: ht.activeHapticReasonZh,
    });
  }

  private fleetTierToM11Tier(): CourierVehicleTierId {
    if (this.activeFleetTier === "TIER_0_SCOOTER_125") return "T0";
    if (this.activeFleetTier === "TIER_2A_BOX_3T5") return "T2A";
    if (this.activeFleetTier === "TIER_2B_REEFER_DUAL") return "T2B";
    return "T1";
  }

  private makeM11NavGuidance(zoneId: SouthLinkZoneId = this.m11StagedZoneId ?? "taimali"): NavGuidanceFrame {
    const nav = {
      taimali: { waypoint: "taimali_crossing", instruction: "太麻里平交道 · 太平洋觀海段", distanceM: 0, speedKmh: 50 },
      jinlun_viaduct: { waypoint: "jinlun_viaduct", instruction: "金崙高架橋 · 3150m 海岸巡航", distanceM: 3150, speedKmh: 60 },
      dawu: { waypoint: "dawu_coldchain", instruction: "大武漁港冷鏈點 · 220V 岸電預冷", distanceM: 0, speedKmh: 40 },
      caopu_tunnel: { waypoint: "caopu_senyong_tunnel", instruction: "草埔森永隧道 · 南向安朔南迴聯運站", distanceM: 4617, speedKmh: 70 },
    } as const;
    const n = nav[zoneId];
    const tunnel = zoneId === "caopu_tunnel";
    return {
      resolvedPathIds: [n.waypoint],
      activeSegmentIndex: 0,
      activeHighway: "台9線",
      speedLimitKmh: n.speedKmh,
      distanceRemainingM: n.distanceM,
      nextManeuverDistanceM: n.distanceM,
      nextManeuverKind: "continue_straight",
      nextWaypointId: n.waypoint,
      instructionZh: n.instruction,
      etaSeconds: n.distanceM > 0 ? Math.round((n.distanceM / n.speedKmh) * 3.6) : 0,
      tunnelRuleActive: tunnel,
      tunnelRuleBannerZh: tunnel ? "剩餘 4617 m · 請開頭燈 速限 70" : null,
      isOffRoute: false,
      lateralDeviationM: 0,
      recalculationCount: 0,
      offRouteState: { isOffRoute: false, lateralDeviationM: 0, recalculationCount: 0 },
      minimapPolyline: [
        { x: 0.34, y: 0.18, nodeId: "taimali_crossing" },
        { x: 0.46, y: 0.38, nodeId: "jinlun_viaduct" },
        { x: 0.50, y: 0.60, nodeId: "dawu_coldchain" },
        { x: 0.64, y: 0.82, nodeId: "caopu_senyong_tunnel" },
      ],
      minimapPlayerPoint: { x: tunnel ? 0.64 : zoneId === "dawu" ? 0.50 : zoneId === "jinlun_viaduct" ? 0.46 : 0.34, y: tunnel ? 0.82 : zoneId === "dawu" ? 0.60 : zoneId === "jinlun_viaduct" ? 0.38 : 0.18 },
      minimapFooterMarginTopY: 0.82,
    };
  }

  private activateM11SouthLinkWave(waveId: SouthLinkWaveId): void {
    const wave = getSouthLinkWaveById(waveId);
    this.m11Active = true;
    this.m11WaveId = waveId;
    this.m11ShorePowerConnected = Boolean(wave.coldChainConstraint?.requires220vShorePowerAtHarbor);
    this.m11CaopuHeadlightsRequired = Boolean(wave.tunnelConstraint?.requiresHeadlightsOn);
    this.m11CaopuTunnelReverbWet = wave.tunnelConstraint ? 0.91 : 0.0;
    this.m11Craft?.setShorePowerConnected(this.m11ShorePowerConnected);
    this.missionTitleZh = wave.titleZh;
    this.customHudStops = [
      { stopId: "m11_taimali_lynxhome", townZh: "太麻里", nameZh: "泰和村北橋81號" },
      { stopId: "m11_taimali_post", townZh: "太麻里", nameZh: "東華郵務 太麻里支局" },
      { stopId: "m11_jinlun_viaduct", townZh: "金崙", nameZh: "金崙高架橋" },
      { stopId: "m11_dawu_coldchain", townZh: "大武", nameZh: "大武漁港冷鏈點" },
      { stopId: "m11_caopu_tunnel", townZh: "草埔", nameZh: "草埔森永隧道 4617m" },
      { stopId: "m11_anshuo_relay", townZh: "安朔", nameZh: "安朔南迴聯運站" },
    ];
    this.completedStopIds = [];
    this.activeStopIndex = 0;
    const tierMap: Record<CourierVehicleTierId, FleetVehicleTier> = {
      T0: "TIER_0_SCOOTER_125",
      T1: "TIER_1_COMPACT_VAN",
      T2A: "TIER_2A_BOX_3T5",
      T2B: "TIER_2B_REEFER_DUAL",
    };
    const nextTier = wave.allowedTiers[0] ?? "T1";
    this.setFleetTier(tierMap[nextTier]);
    this.m8ColdChainHudEnabled = Boolean(wave.coldChainConstraint);
    this.m10Craft?.hideAll();
    this.ensureM11Craft();
    this.m11Haptics.triggerCue(wave.coldChainConstraint ? "shore_power_plug" : "pda_scan");
    this.m10Audio.triggerCue(wave.coldChainConstraint ? "shore_power_plug" : "pda_scan");
    this.renderHud();
  }

  private showM11SouthLinkSettlement(opts: {
    waveId?: SouthLinkWaveId;
    dailyChallengeDateIso?: string;
    dailyElapsedSeconds?: number;
    caopuPeakSpeedKmh?: number;
    caopuHeadlightsCompliant?: boolean;
    acousticComfortScore?: number;
    used220vShorePowerStandby?: boolean;
    fuelAndMaintenanceCostNtd?: number;
    cargoDamageDeductionNtd?: number;
  } = {}): SouthLinkSettlementReceipt {
    const waveId = opts.waveId ?? this.m11WaveId ?? "m11-caopu-tunnel-4617m-express";
    const wave = getSouthLinkWaveById(waveId);
    const dailyDate = opts.dailyChallengeDateIso ?? this.m11DailyChallenge.dateIso;
    const dailySpec = generateDailyDispatchChallenge(dailyDate);
    const dailyEval = evaluateDailyDispatchRun(dailySpec, {
      elapsedSeconds: opts.dailyElapsedSeconds ?? Math.round(dailySpec.parThresholds.goldSeconds * 0.96),
      achievedEcoScore: 89,
      achievedAcousticScore: opts.acousticComfortScore ?? 88,
      tunnelHeadlightsCompliant: opts.caopuHeadlightsCompliant ?? true,
    });
    const receipt = settleSouthLinkDispatchV5(this.m11CareerV5, {
      settlementId: `m11_${waveId}_${dailyDate}`,
      waveId,
      baseFreightNtd: wave.basePayoutNtd,
      dailyChallengeDateIso: dailyDate,
      dailyChallengeMedal: dailyEval.medal,
      dailyChallengeBonusNtd: dailyEval.totalDailyBonusNtd,
      traversedCaopuTunnel: Boolean(wave.tunnelConstraint) || true,
      caopuHeadlightsCompliant: opts.caopuHeadlightsCompliant ?? true,
      caopuPeakSpeedKmh: opts.caopuPeakSpeedKmh ?? 68,
      acousticComfortScore: opts.acousticComfortScore ?? 88,
      used220vShorePowerStandby: opts.used220vShorePowerStandby ?? true,
      coldChainDualTempMaintained: true,
      fuelAndMaintenanceCostNtd: opts.fuelAndMaintenanceCostNtd ?? 420,
      cargoDamageDeductionNtd: opts.cargoDamageDeductionNtd ?? 0,
      dailyRecordToPersist: dailyEval.record,
      photosCapturedInRun: 1,
    });
    this.m11LastSettlement = receipt;
    this.m11CareerV5 = receipt.updatedSave;
    try {
      this.getSafeLocalStorage()?.setItem(CAREER_STORAGE_KEY_V5, serializeCareerSaveV5(this.m11CareerV5));
    } catch { /* ignore */ }

    const fmt = (n: number) => Math.round(n).toLocaleString("zh-TW");
    const activeStops = this.customHudStops ?? this.stops;
    this.completedStopIds = activeStops.map((s) => s.stopId);
    this.settlementOverride = {
      titleZh: "台9線南迴結算單（v5 複式帳本）",
      subtitleZh: `${wave.titleZh} · ${wave.dispatchLabelZh}`,
      starsAvg: 4.96,
      netPayoutNtd: receipt.netBalanceDeltaNtd,
      lines: [
        { labelZh: "南迴幹線基本運費", valueZh: `NT$ ${fmt(wave.basePayoutNtd)}` },
        { labelZh: `每日限時挑戰獎金 (${dailyDate} · ${dailyEval.medal.toUpperCase()})`, valueZh: `+ NT$ ${fmt(receipt.dailyChallengeBonusAwardedNtd)}`, color: "#d97706" },
        { labelZh: `草埔隧道合規獎勵 (${CAOPU_TUNNEL_LENGTH_M}m · ${CAOPU_TUNNEL_SPEED_LIMIT_KMH}km/h)`, valueZh: `+ NT$ ${fmt(receipt.caopuTunnelComplianceBonusNtd)}`, color: "#1b7a57" },
        { labelZh: "隔音平順駕駛獎勵", valueZh: `+ NT$ ${fmt(receipt.acousticComfortBonusNtd)}`, color: "#0f766e" },
        { labelZh: "220V岸電冷鏈節能獎勵", valueZh: `+ NT$ ${fmt(receipt.shorePowerIsolationBonusNtd)}`, color: "#0284c7" },
        { labelZh: "南迴燃油與輪胎保養", valueZh: `- NT$ ${fmt(receipt.operatingDeductionsNtd)}`, color: "#b83227" },
        { labelZh: "複式帳務差異", valueZh: `NT$ ${receipt.discrepancy} ✓`, color: "#1b7a57" },
      ],
      doubleEntry: {
        grossNtd: receipt.grossCreditsNtd,
        totalDeductionsNtd: receipt.operatingDeductionsNtd,
        netNtd: receipt.netBalanceDeltaNtd,
        discrepancyNtd: receipt.discrepancy,
      },
      footerSchemaLabel: `已自動存檔 ✓ (tts.courier.career.v5) <small style="opacity:0.7;font-weight:500;">← v1..v4 · FNV-1a ${this.m11CareerV5.checksumHex}</small>`,
      footerShiftCount: this.m11CareerV5.southLinkWavesCompleted.length,
      footerWalletNtd: this.m11CareerV5.balanceNtd,
      footerUnlockedCount: this.m11CareerV5.ownedVehicleTiers.length,
    };
    this.m10Audio.triggerCue("cod_chime");
    this.renderHud();
    return receipt;
  }

  private ensureM10Craft(): M10TaitungCorridorCraft | null {
    if (this.m10Craft) return this.m10Craft;
    this.m10Craft = new M10TaitungCorridorCraft(this.scene);
    this.m10Craft.setTruckRoot(this.truck.tractorRoot);
    this.m10Craft.setShorePowerConnected(this.m10ShorePowerConnected);
    this.m10Craft.ensureAllZones(this.world);
    return this.m10Craft;
  }

  private persistM10AudioSettings(settings: AudioBusSettings): void {
    this.m10CareerV4 = updateCareerAudioSettingsV4(this.m10CareerV4, settings);
    this.lobbyUi.setM10AudioContext(this.m10Audio.getSettings(), this.m10Audio.getTelemetry());
    try {
      this.getSafeLocalStorage()?.setItem(CAREER_STORAGE_KEY_V4, serializeCareerSaveV4(this.m10CareerV4));
    } catch { /* ignore storage errors */ }
  }

  private fleetTierToM10Tier(): VehiclePowertrainTier {
    if (this.activeFleetTier === "TIER_0_SCOOTER_125") return "T0";
    if (this.activeFleetTier === "TIER_2A_BOX_3T5") return "T2A";
    if (this.activeFleetTier === "TIER_2B_REEFER_DUAL") return "T2B";
    return "T1";
  }

  private activateM10SouthernWave(waveId: SouthernWaveId): void {
    const wave = getSouthernMissionWave(waveId);
    this.m10Active = true;
    this.m10WaveId = waveId;
    this.m10ShorePowerConnected = waveId === "m10-fugang-island-ferry-coldchain";
    this.m10Craft?.setShorePowerConnected(this.m10ShorePowerConnected);
    this.m10DbaSamples = [];
    this.missionTitleZh = wave.titleZh;
    this.customHudStops = wave.stops.map((st, idx) => {
      const depot = SOUTHERN_DEPOT_CATALOG.find((d) => d.id === st.depotId);
      return {
        stopId: `m10_${waveId}_${idx}`,
        townZh: depot?.zoneId === "fugang_harbor" ? "富岡漁港" : depot?.zoneId === "luye_highland" ? "鹿野高台" : depot?.zoneId === "guanshan" ? "關山" : "台東市",
        nameZh: depot?.depotTitleZh ?? st.depotId,
      };
    });
    this.completedStopIds = [];
    this.activeStopIndex = 0;
    const tierMap: Record<VehiclePowertrainTier, FleetVehicleTier> = {
      T0: "TIER_0_SCOOTER_125",
      T1: "TIER_1_COMPACT_VAN",
      T2A: "TIER_2A_BOX_3T5",
      T2B: "TIER_2B_REEFER_DUAL",
    };
    this.setFleetTier(tierMap[wave.primaryTier]);
    if (wave.dualZoneReefer) {
      this.m8ColdChainHudEnabled = true;
    }
    this.ensureM10Craft();
    this.m10Audio.triggerCue(wave.dualZoneReefer ? "shore_power_plug" : "pda_scan");
    this.renderHud();
  }

  private showM10SouthernSettlement(opts: {
    waveId?: SouthernWaveId;
    shorePowerUsedAtPier?: boolean;
    fuelCostNtd?: number;
    reeferDieselCostNtd?: number;
    slaPenaltyNtd?: number;
  } = {}): DoubleEntrySettlementResult {
    const waveId = opts.waveId ?? this.m10WaveId ?? "m10-fugang-island-ferry-coldchain";
    const wave = getSouthernMissionWave(waveId);
    const shoreUsed = opts.shorePowerUsedAtPier ?? this.m10ShorePowerConnected;
    const samples =
      this.m10DbaSamples.length > 0
        ? this.m10DbaSamples
        : [{ durationSec: 180, cabDba: 71.4 }];
    const comfort = calculateAcousticComfortBonus({
      samples,
      maxBonusNtd: wave.maxAcousticBonusNtd,
      requiresShorePowerAtPier: Boolean(wave.dualZoneReefer?.shorePowerAtDestination),
      shorePowerUsedAtPier: shoreUsed,
    });
    const receipt = settleSouthernWaveDoubleEntry({
      waveId,
      baseFreightNtd: wave.basePayoutNtd,
      coldChainBonusNtd: wave.dualZoneReefer ? 480 : 0,
      acousticBonusNtd: comfort.awardedBonusNtd,
      fuelCostNtd: opts.fuelCostNtd ?? 340,
      reeferDieselCostNtd: opts.reeferDieselCostNtd ?? (wave.dualZoneReefer ? 180 : 0),
      slaPenaltyNtd: opts.slaPenaltyNtd ?? 0,
      shorePowerConnectedAtPier: shoreUsed,
    });
    this.m10LastSettlement = receipt;
    this.m10CareerV4 = applySouthernWaveSettlementToSaveV4(
      this.m10CareerV4,
      receipt,
      320,
      wave.unlocksDepotIds,
    );
    try {
      this.getSafeLocalStorage()?.setItem(CAREER_STORAGE_KEY_V4, serializeCareerSaveV4(this.m10CareerV4));
    } catch { /* ignore */ }

    const activeStops = this.customHudStops ?? this.stops;
    const brandZh = getParodyBrandById(this.truck.activeParodyBrand).zhName.split(" / ")[0]!;
    const subConsignor = wave.waveId === "m10-fugang-island-ferry-coldchain" ? "綠島蘭嶼生鮮醫材聯社" : wave.consignorZh;
    this.completedStopIds = activeStops.map((s) => s.stopId);
    const fmt = (n: number) => Math.round(n).toLocaleString("zh-TW");
    const nextWalletNtd = this.careerSavePayload.walletNtd + receipt.netDriverDeltaNtd;
    const nextShiftCount = this.careerSavePayload.completedShiftCount + 1;
    this.settlementOverride = {
      titleZh: "台東南延結算單（隔音舒適與岸電覆核）",
      subtitleZh: `${wave.titleZh.split("：")[0]} · 委託：${subConsignor} · 承運：${brandZh}`,
      starsAvg: comfort.comfortCompliance01 >= 0.85 ? 4.94 : 4.45,
      netPayoutNtd: receipt.netDriverDeltaNtd,
      lines: [
        { labelZh: "南迴走廊基本運費", valueZh: `NT$ ${fmt(wave.basePayoutNtd)}` },
        ...(wave.dualZoneReefer
          ? [{ labelZh: "雙溫層冷鏈達標獎勵", valueZh: `+ NT$ ${fmt(480)}`, color: "#0284c7" }]
          : []),
        {
          labelZh: "隔音平順駕駛獎勵",
          valueZh: `+ NT$ ${fmt(comfort.awardedBonusNtd)} (${Math.round(comfort.comfortCompliance01 * 100)}%)`,
          color: "#1b7a57",
        },
        { labelZh: "東油燃油攤提", valueZh: `- NT$ ${fmt(opts.fuelCostNtd ?? 340)}`, color: "#b83227" },
        {
          labelZh: "冷鏈岸電／怠速成本",
          valueZh: shoreUsed ? "NT$ 0 ✓ (220V 岸電隔離)" : `- NT$ ${fmt(opts.reeferDieselCostNtd ?? 180)}`,
          color: shoreUsed ? "#0f766e" : "#b83227",
        },
        { labelZh: "複式帳務差異", valueZh: `NT$ ${receipt.discrepancy} ✓`, color: "#1b7a57" },
      ],
      doubleEntry: {
        grossNtd: receipt.totalCreditsNtd,
        totalDeductionsNtd: receipt.totalCreditsNtd - receipt.netDriverDeltaNtd,
        netNtd: receipt.netDriverDeltaNtd,
        discrepancyNtd: receipt.discrepancy,
      },
      footerSchemaLabel: `已自動存檔 ✓ (tts.courier.career.v4) <small style="opacity:0.7;font-weight:500;">← tts.courier.career.v3 · FNV-1a ${this.m10CareerV4.checksumFnv1a}</small>`,
      footerShiftCount: nextShiftCount,
      footerWalletNtd: nextWalletNtd,
      footerUnlockedCount: this.careerSavePayload.unlockedVehicleTiers.length,
    };
    this.m10Audio.triggerCue("cod_chime");
    this.renderHud();
    return receipt;
  }

  private ensureM9Craft(): M9TyphoonDispatchCraft | null {
    if (this.m9Craft) return this.m9Craft;
    const cv = this.truck.compactVan;
    const m6c = this.ensureM6WorldCraft();
    if (!cv?.materials[1] || !m6c) return null;
    this.m9Craft = new M9TyphoonDispatchCraft(
      this.scene,
      cv.materials[1],
      () => m6c.getSignAtlasMat(),
    );
    return this.m9Craft;
  }

  private fleetTierToM9Class(): CourierVehicleClass {
    switch (this.activeFleetTier) {
      case "TIER_0_SCOOTER_125": return "T0";
      case "TIER_2A_BOX_3T5": return "T2A";
      case "TIER_2B_REEFER_DUAL": return "T2B";
      default: return "T1";
    }
  }

  private activateM9TyphoonWave(waveId: string, elapsedSec = 980): void {
    const wave = getReliefWaveById(waveId);
    if (!wave) return;
    this.m9TyphoonActive = true;
    this.m9ActiveWaveId = wave.waveId;
    this.m9ElapsedSec = elapsedSec;
    this.m9GateCountdownSec = null;
    this.m9GateSlaGraceSec = null;
    // M9.4: Sync active M9 Typhoon Relief wave title & stops into top-left manifest (never stale 晨間掃街路線!)
    this.missionTitleZh = wave.titleZh;
    const NODE_LABEL_ZH: Readonly<Record<string, [string, string]>> = {
      hualien_port: ["花蓮港", "花蓮港海事防颱碼頭"],
      yanliao_t11: ["鹽寮", "台11線 鹽寮觀測點"],
      jiqi_t11: ["磯崎", "台11線 磯崎管制站"],
      fengbin_t11: ["豐濱", "豐濱收容所補給點"],
      shitiping_t11: ["石梯坪", "石梯坪海線管制點"],
      changbin_t11: ["長濱", "長濱台11／台30交匯口"],
      chenggong_port: ["成功漁港", "成功漁港衛生所／防颱碼頭"],
      shoufeng_t9: ["壽豐", "台9線 壽豐救災集運站"],
      guangfu_t9: ["光復", "光復防颱物資轉運站"],
      ruisui_t9: ["瑞穗", "瑞穗台9線中繼點"],
      yuli_market: ["玉里", "玉里防災收容所／公有市場"],
      chishang_t9: ["池上", "池上米糧戰備倉庫"],
    };
    this.customHudStops = wave.defaultWaypoints.map((nid, idx) => {
      const [townZh, nameZh] = NODE_LABEL_ZH[nid] ?? [nid, nid];
      return { stopId: `m9_${wave.waveId}_${idx}`, townZh, nameZh };
    });
    this.completedStopIds = [];
    this.activeStopIndex = 0;
    this.m9Weather = sampleTyphoonWeather(this.m9Seed, this.m9ElapsedSec);
    this.m9ClosureGraph = evaluateCorridorClosureGraph(this.m9Weather, this.m9ManualOverrides);
    this.m9DetourPlan = planRockfallDetour(
      {
        routeId: wave.waveId,
        waypoints: [...wave.defaultWaypoints],
        currentWaypointIndex: 0,
        originalEtaSec: Math.round(wave.nominalDistanceKm * 65),
        originalSlaDeadlineSec: Math.round(wave.nominalDistanceKm * 65) + 900,
        currentElapsedSec: this.m9ElapsedSec,
      },
      this.m9ClosureGraph,
    );
    this.m9WetState = createInitialWetTractionState({
      waterFilmDepthMm: this.m9SubmergedApronMm > 0 ? this.m9SubmergedApronMm : 4.2,
      brakeRotorTempC: this.brakeTempC,
      rotorWetness01: 0.72,
    });
    this.m9WetOut = stepWetHydroplaneTraction({
      state: this.m9WetState,
      dtSec: 0.5,
      rainRateMmPerHr: this.m9Weather.rainRateMmPerHr,
      drainageEfficiency01: 0.58,
      speedKmh: Math.max(0, Math.abs(this.truck.speed) * 3.6),
      tireWear01: 0.25,
      submergedApronDepthMm: this.m9SubmergedApronMm,
    });
    this.m9WetState = this.m9WetOut.nextState;
    this.m9CrosswindOut = stepCrosswindFromWeather(this.m9Weather, {
      vehicleClass: this.fleetTierToM9Class(),
      cargoFillRatio: 0.85,
      vehicleSpeedKmh: Math.max(0, Math.abs(this.truck.speed) * 3.6),
      vehicleHeadingDeg: (this.truck.yaw * 180) / Math.PI,
      dtSec: 0.25,
      bridgeZone: this.m9BridgeZone,
      portalZone: this.m9PortalZone,
      distancePastPortalM: this.m9PortalDistM,
    });
    if (wave.requiresColdChain) {
      this.setFleetTier("TIER_2B_REEFER_DUAL");
      this.m8ColdChainHudEnabled = true;
    } else if (this.activeFleetTier === "TIER_0_SCOOTER_125" && this.m9Weather.gustBeaufort > 7) {
      this.setFleetTier("TIER_1_COMPACT_VAN");
    }
    this.ensureM9Craft();
    this.lobbyUi.setM9TyphoonContext(this.m9Seed, this.m9ElapsedSec);
    this.renderHud();
  }

  private showM9TyphoonSettlement(opts: {
    waveId?: string;
    detourExtraKm?: number;
    windRainDamageRatio01?: number;
    rawLateMinutes?: number;
    forceMajeureActive?: boolean;
  } = {}): HazardSettlementReceipt {
    const wave = getReliefWaveById(opts.waveId ?? this.m9ActiveWaveId ?? "M9-RELIEF-03") ?? EMERGENCY_RELIEF_WAVES[0]!;
    const vClass = this.fleetTierToM9Class();
    const quote = quoteReliefDispatchPay({
      waveId: wave.waveId,
      vehicleClass: vClass === "T0" ? "T1" : vClass,
      beaufort: this.m9Weather.gustBeaufort,
      detourExtraKm: opts.detourExtraKm ?? (this.m9DetourPlan?.detourDistanceDeltaKm ?? 0),
    });
    const receipt = settleTyphoonHazardShift({
      shiftId: wave.waveId,
      baseFreightTwd: quote.basePayTwd,
      typhoonHazardAllowanceTwd: quote.typhoonHazardAllowanceTwd,
      detourDistanceKm: opts.detourExtraKm ?? (this.m9DetourPlan?.detourDistanceDeltaKm ?? 0),
      cargoValueTwd: wave.requiresColdChain ? 24000 : 12000,
      windRainDamageRatio01: opts.windRainDamageRatio01 ?? 0,
      rawLateMinutes: opts.rawLateMinutes ?? 18,
      forceMajeureActive: opts.forceMajeureActive ?? (this.m9DetourPlan?.status !== "on_route" || this.m9Weather.gustBeaufort >= 8),
    });
    this.m9LastReceipt = receipt;

    // Migrate v2 -> v3 losslessly and persist FNV-1a envelope into localStorage!
    const v2Base: CareerProfilePayloadV2 = {
      driverId: this.m9CareerV3.driverId,
      balanceTwd: this.m9CareerV3.balanceTwd,
      completedShifts: this.m9CareerV3.completedShifts,
      reputationScore: this.m9CareerV3.reputationScore,
      unlockedVehicles: [...this.m9CareerV3.unlockedVehicles],
      coldChainStats: { ...this.m9CareerV3.coldChainStats },
      customTags: { ...this.m9CareerV3.customTags },
    };
    const v2Env = JSON.parse(serializeCareerV2(v2Base));
    const migrated = migrateCareerV2ToV3(v2Env);
    this.m9CareerV3 = {
      ...migrated.payload,
      balanceTwd: migrated.payload.balanceTwd + receipt.netDriverPayoutTwd,
      completedShifts: migrated.payload.completedShifts + 1,
      typhoonShiftsCompleted: migrated.payload.typhoonShiftsCompleted + 1,
      cumulativeHazardAllowanceTwd: migrated.payload.cumulativeHazardAllowanceTwd + receipt.hazardAllowanceTwd,
      cumulativeMotcSubsidyTwd: migrated.payload.cumulativeMotcSubsidyTwd + receipt.motcDetourSubsidyTwd,
      forceMajeureWaiverCount: migrated.payload.forceMajeureWaiverCount + (receipt.forceMajeureSlaWaiverTwd > 0 ? 1 : 0),
      typhoonLedgerHistory: [
        ...migrated.payload.typhoonLedgerHistory,
        {
          shiftId: receipt.shiftId,
          netDriverPayoutTwd: receipt.netDriverPayoutTwd,
          hazardAllowanceTwd: receipt.hazardAllowanceTwd,
          motcDetourSubsidyTwd: receipt.motcDetourSubsidyTwd,
          cargoDamageDeductionTwd: receipt.cargoDamageDeductionTwd,
          forceMajeureSlaWaiverTwd: receipt.forceMajeureSlaWaiverTwd,
        },
      ],
    };
    try {
      localStorage.setItem(CAREER_SCHEMA_V3, serializeCareerV3(this.m9CareerV3, "tts.courier.career.v2"));
    } catch {
      /* ignore storage errors */
    }

    const activeStops = this.customHudStops ?? this.stops;
    this.completedStopIds = activeStops.map((s) => s.stopId);
    const fmt = (n: number) => Math.round(n).toLocaleString("zh-TW");
    const prevBaseWallet = this.careerSavePayload.walletNtd;
    const prevBaseShifts = this.careerSavePayload.completedShiftCount;
    const nextWalletNtd = prevBaseWallet + receipt.netDriverPayoutTwd;
    const nextShiftCount = prevBaseShifts + 1;
    this.settlementOverride = {
      titleZh: "颱風救災結算單（不可抗力覆核）",
      subtitleZh: `${wave.titleZh} · ${wave.sponsorBrand} · ${this.m9Weather.gustBeaufort}級陣風`,
      starsAvg: receipt.cargoDamageDeductionTwd > 0 ? 4.35 : 4.92,
      netPayoutNtd: receipt.netDriverPayoutTwd,
      lines: [
        { labelZh: "救災基本運費", valueZh: `NT$ ${fmt(receipt.baseFreightTwd)}` },
        { labelZh: "颱風天災出勤津貼", valueZh: `+ NT$ ${fmt(receipt.hazardAllowanceTwd)}`, color: "#1b7a57" },
        { labelZh: "MOTC 改道里程補貼", valueZh: `+ NT$ ${fmt(receipt.motcDetourSubsidyTwd)}`, color: "#0284c7" },
        { labelZh: "強風／豪雨貨損扣款", valueZh: receipt.cargoDamageDeductionTwd > 0 ? `- NT$ ${fmt(receipt.cargoDamageDeductionTwd)}` : "NT$ 0 ✓", color: receipt.cargoDamageDeductionTwd > 0 ? "#b83227" : "#1b7a57" },
        { labelZh: "不可抗力 SLA 豁免", valueZh: receipt.forceMajeureSlaWaiverTwd > 0 ? `豁免 NT$ ${fmt(receipt.forceMajeureSlaWaiverTwd)}` : "無遲到", color: "#0f766e" },
        { labelZh: "複式帳務差異", valueZh: `NT$ ${receipt.discrepancy} ✓`, color: "#1b7a57" },
      ],
      doubleEntry: {
        grossNtd: receipt.totalCreditsTwd,
        totalDeductionsNtd: receipt.cargoDamageDeductionTwd + receipt.effectiveSlaPenaltyTwd,
        netNtd: receipt.netDriverPayoutTwd,
        discrepancyNtd: receipt.discrepancy,
      },
      footerSchemaLabel: `已自動存檔 ✓ (tts.courier.career.v3) <small style="opacity:0.7;font-weight:500;">← tts.courier.career.v2 · FNV-1a</small>`,
      footerShiftCount: nextShiftCount,
      footerWalletNtd: nextWalletNtd,
      footerUnlockedCount: this.careerSavePayload.unlockedVehicleTiers.length,
    };
    this.renderHud();
    return receipt;
  }

  private ensureM8Craft(): M8ColdChainNightshiftCraft | null {
    if (this.m8Craft) return this.m8Craft;
    const cv = this.truck.compactVan;
    const m6c = this.ensureM6WorldCraft();
    const m4w = this.ensureM4World();
    if (!cv?.materials[1] || !m6c || !m4w) return null;
    this.m8Craft = new M8ColdChainNightshiftCraft(
      this.scene,
      cv.materials[1],
      this.stopKits.sharedGlowMat,
      () => m6c.getSignAtlasMat(),
      () => m4w.ensureAdditiveBeamMat(),
    );
    this.m8Craft.ensureVehicleColdChainOverlays(this.truck.tractorRoot);
    return this.m8Craft;
  }

  activateM8NightWave(waveId: NightWaveId, withPrecool = true) {
    const wave = getNightShiftWaveById(waveId);
    this.m8ActiveWaveId = waveId;
    this.missionTitleZh = wave.titleZhTw;
    this.setFleetTier("TIER_2B_REEFER_DUAL");
    this.m8ColdChainHudEnabled = true;
    this.m8ThermalState = createInitialDualZoneThermalState({
      reeferMode: "eco_auto",
    });
    this.m8DoorIngress = createInitialDoorIngressState({ pvcStripCurtainFitted: wave.pvcCurtainRecommended });
    this.m8ExcursionStop = createStopExcursionIntegral(wave.stops[0]?.stopId ?? waveId, -18.0, 3.5);
    this.m8CompressorFuelLiters = 0;
    this.m8UsedDongyouPrecool = withPrecool;
    if (withPrecool) {
      this.m8ThermalState = applyDongyouShorePrecool(this.m8ThermalState);
    }
    this.m8LastClockMin = wave.dispatchClockMin;
    this.m8ElevationM = wave.stops[0]?.elevationM ?? 10;
    this.customHudStops = wave.stops.map((s) => ({
      stopId: s.stopId,
      townZh: s.publicLandmarkZhTw,
      nameZh: s.consigneeParodyNameZhTw,
    }));
    this.activeStopIndex = 0;
    this.completedStopIds = [];
    this.ensureM8Craft();
    this.mountainCorridorLabelZh = wave.traversesYuchangTunnel ? "台30線 玉長公路" : "台11/台11甲 夜間冷鏈";
    this.mountainTelemetryActive = true;
    this.renderHud();
    return wave;
  }

  private getM8ReeferDisplayText(): string | null {
    if (!this.m8ColdChainHudEnabled && this.activeFleetTier !== "TIER_2B_REEFER_DUAL") return null;
    return formatDualZoneHudTempText(this.m8ThermalState.frozen.coreTempC, this.m8ThermalState.chilled.coreTempC);
  }

  private showM8ColdChainSettlement(opts: {
    waveId: NightWaveId;
    deliveredOnTime?: boolean;
    stopsOverride?: readonly StopExcursionIntegral[];
    compressorFuelLiters?: number;
    usedDongyouPrecool?: boolean;
  }): { outcome: ColdChainSlaOutcome; ledger: ColdChainSettlementLedger; careerV2: CourierCareerV2Record } {
    const wave = getNightShiftWaveById(opts.waveId);
    const stops = opts.stopsOverride ?? [this.m8ExcursionStop];
    const outcome = computeColdChainSlaOutcome({
      stops,
      baseFreightNtd: wave.baseFreightNtd,
      deliveredOnTime: opts.deliveredOnTime ?? true,
      compressorFuelLiters: opts.compressorFuelLiters ?? Math.max(0.8, this.m8CompressorFuelLiters),
      usedDongyouPrecool: opts.usedDongyouPrecool ?? this.m8UsedDongyouPrecool,
    });
    const ledger = computeColdChainSettlementLedger(outcome);
    this.m8CareerV2 = applyColdChainShiftToCareerV2(this.m8CareerV2, outcome, ledger);
    const storage = this.getSafeLocalStorage();
    if (storage) {
      try {
        storage.setItem("tts.courier.career.v2.m8", serializeM8CareerV2(this.m8CareerV2));
      } catch { /* ignore */ }
    }
    const fmt = (n: number) => `NT$ ${Math.round(n).toLocaleString("zh-TW")}`;
    const lines: { readonly labelZh: string; readonly valueZh: string; readonly color?: string }[] = [
      { labelZh: "基本夜間趟次運費", valueZh: fmt(ledger.lineAmountsByLabel["基本夜間趟次運費"]) },
      { labelZh: "夜間冷鏈準點加成", valueZh: `+ ${fmt(ledger.lineAmountsByLabel["夜間冷鏈準點加成"])}`, color: "#15803d" },
      { labelZh: "冷鏈壓縮機油資提列", valueZh: `- ${fmt(ledger.lineAmountsByLabel["冷鏈壓縮機油資提列"])}`, color: "#b83227" },
    ];
    if (ledger.lineAmountsByLabel["東油加油站預冷插電費"] > 0) {
      lines.push({ labelZh: "東油加油站預冷插電費", valueZh: `- ${fmt(ledger.lineAmountsByLabel["東油加油站預冷插電費"])}`, color: "#b83227" });
    }
    if (ledger.lineAmountsByLabel["失溫折價扣款"] > 0) {
      lines.push({ labelZh: "失溫折價扣款", valueZh: `- ${fmt(ledger.lineAmountsByLabel["失溫折價扣款"])}`, color: "#b83227" });
    }
    if (ledger.lineAmountsByLabel["貨損退貨理賠"] > 0) {
      lines.push({ labelZh: "貨損退貨理賠", valueZh: `- ${fmt(ledger.lineAmountsByLabel["貨損退貨理賠"])}`, color: "#b83227" });
    }
    lines.push(
      { labelZh: "失溫積分 (冷凍/冷藏)", valueZh: `${outcome.totalFrozenDegMin.toFixed(1)} / ${outcome.totalChilledDegMin.toFixed(1)} °C·min`, color: outcome.cleanColdChain ? "#15803d" : "#b45309" },
      { labelZh: "雙溫品質判定", valueZh: outcome.cleanColdChain ? "全程達標 ✓" : outcome.hadSpoilage ? "貨損退貨 (封頂 4.10★)" : "失溫警戒 (封頂 4.40★)", color: outcome.cleanColdChain ? "#15803d" : "#b83227" },
      { labelZh: "複式帳務差異", valueZh: `NT$ ${ledger.discrepancy} ✓`, color: "#0f766e" },
    );
    const grossInflow = ledger.lineAmountsByLabel["基本夜間趟次運費"] + ledger.lineAmountsByLabel["夜間冷鏈準點加成"];
    const totalDed =
      ledger.lineAmountsByLabel["冷鏈壓縮機油資提列"] +
      ledger.lineAmountsByLabel["東油加油站預冷插電費"] +
      ledger.lineAmountsByLabel["失溫折價扣款"] +
      ledger.lineAmountsByLabel["貨損退貨理賠"];
    const activeList = this.customHudStops ?? this.stops;
    this.completedStopIds = activeList.map((s) => s.stopId);
    this.activeStopIndex = Math.max(0, activeList.length - 1);
    this.settlementOverride = {
      titleZh: "夜間冷鏈雙溫結算單",
      subtitleZh: `${wave.titleZhTw} · ${wave.shiftSpanLabel} · ${wave.operatorBrand}`,
      starsAvg: outcome.finalStarRating,
      lines,
      netPayoutNtd: ledger.netDriverSettlementNtd,
      doubleEntry: {
        grossNtd: grossInflow,
        totalDeductionsNtd: totalDed,
        netNtd: ledger.netDriverSettlementNtd,
        discrepancyNtd: ledger.discrepancy,
      },
    };
    this.renderHud();
    return { outcome, ledger, careerV2: this.m8CareerV2 };
  }

  activateM7Mission(missionId: MountainCrossingMissionId) {
    const spec = getMountainCrossingMissionSpec(missionId);
    const DEPOT_ZH: Readonly<Record<string, string>> = {
      HUALIEN_MEILUN: "花蓮美崙營業所",
      JIAN_ZHONGZHENG: "吉安中正營業所",
      GUANGFU_SUGAR: "光復糖廠營業所",
      RUISUI_STATION: "瑞穗站前營業所",
      YULI_ZHONGSHAN: "玉里中山營業所",
      CHISHANG_FUXING: "池上復興營業所",
      CHENGGONG_HARBOR: "成功漁港營業所",
    };
    const labelOf = (id: string) => DEPOT_ZH[id] ?? id;
    this.activeM7MissionId = missionId;
    this.missionTitleZh = spec.titleZh;
    this.setFleetTier(spec.recommendedVehicleTier);
    this.ensureM7Craft();
    this.customHudStops = [
      { stopId: `${missionId}-O`, townZh: "起點", nameZh: labelOf(spec.originDepotId) },
      ...spec.intermediateDepotIds.map((d, i) => ({
        stopId: `${missionId}-M${i + 1}`,
        townZh: "越嶺",
        nameZh: labelOf(d),
      })),
      { stopId: `${missionId}-D`, townZh: "終點", nameZh: labelOf(spec.destinationDepotId) },
    ];
    this.activeStopIndex = 0;
    this.completedStopIds = [];
    this.mountainCorridorLabelZh = spec.requiredCorridorIds.includes("TA30_YUCHANG_CROSSING")
      ? "台30線 玉長公路"
      : "台11甲 光豐公路";
    this.mountainTelemetryActive = true;
    this.renderHud();
    return spec;
  }

  private getMirrorSkyHorizonRgb(): { readonly r: number; readonly g: number; readonly b: number } | undefined {
    const s = this.m4World?.lastSample;
    if (!s) return undefined;
    if (s.phase === "night") return { r: 0.086, g: 0.133, b: 0.220 };
    if (s.phase === "golden_hour") return { r: 0.68, g: 0.56, b: 0.46 };
    return s.skyHorizonRgb;
  }

  private syncLobbyUi(): void {
    const modalOpen = this.settlement !== null || this.settlementOverride !== null;
    this.lobbyUi.update(this.careerSavePayload, this.onboardingState, this.gamepadBridge.getProfileId(), modalOpen, this.careerSavePayloadV2);
  }

  private saveCareerV2Now(): void {
    const storage = this.getSafeLocalStorage();
    if (storage) {
      try {
        storage.setItem(
          CAREER_V2_STORAGE_KEY,
          serializeCareerV2Envelope(this.careerSavePayloadV2, new Date().toISOString()),
        );
      } catch {
        // Ignore quota errors gracefully
      }
    }
  }

  serviceAtEastOil(req: { refuelToFull?: boolean; replaceTires?: boolean; replaceBrakePads?: boolean }) {
    const tier = this.activeFleetTier;
    const out = serviceVehicleAtPitStop(
      {
        walletNtd: this.careerSavePayloadV2.walletNtd,
        fuelByTier01: this.careerSavePayloadV2.fuelByTier01,
        tireTreadByTier01: this.careerSavePayloadV2.tireTreadByTier01,
        brakePadByTier01: this.careerSavePayloadV2.brakePadByTier01,
        ownedUpgradeIds: this.careerSavePayloadV2.ownedUpgradeIds,
      },
      { tier, ...req },
    );
    if (out.ok) {
      this.careerSavePayloadV2 = applyWorkshopStateToCareerV2(this.careerSavePayloadV2, out.state);
      this.careerSavePayload = { ...this.careerSavePayload, walletNtd: out.state.walletNtd };
      this.saveCareerV2Now();
      this.persistCareerDelta();
      this.audio.playPitstopServiceChime();
      this.lobbyUi.showNotice(`東油加油站進站保養完成：油量 ${Math.round(out.state.fuelByTier01[tier] * 100)}% · 胎紋 ${Math.round(out.state.tireTreadByTier01[tier] * 100)}% · 煞車 ${Math.round(out.state.brakePadByTier01[tier] * 100)}%（實付 NT$ ${out.totalCostNtd.toLocaleString("zh-TW")}）`);
    } else {
      this.lobbyUi.showNotice(`餘額不足（需 NT$ ${out.totalCostNtd.toLocaleString("zh-TW")}）`);
    }
    this.syncLobbyUi();
    this.renderHud();
    return out;
  }

  purchaseFleetUpgrade(upgradeId: CourierUpgradeId) {
    const out = purchaseCourierUpgrade(
      {
        walletNtd: this.careerSavePayloadV2.walletNtd,
        fuelByTier01: this.careerSavePayloadV2.fuelByTier01,
        tireTreadByTier01: this.careerSavePayloadV2.tireTreadByTier01,
        brakePadByTier01: this.careerSavePayloadV2.brakePadByTier01,
        ownedUpgradeIds: this.careerSavePayloadV2.ownedUpgradeIds,
      },
      upgradeId,
    );
    if (out.ok && !out.alreadyOwned) {
      this.careerSavePayloadV2 = applyWorkshopStateToCareerV2(this.careerSavePayloadV2, out.state);
      this.careerSavePayload = { ...this.careerSavePayload, walletNtd: out.state.walletNtd };
      this.saveCareerV2Now();
      this.persistCareerDelta();
      this.audio.playBarcodeChirp();
      this.lobbyUi.showNotice(`已安裝升級裝備 ✓（扣款 NT$ ${out.chargedNtd.toLocaleString("zh-TW")}）`);
    } else if (!out.ok) {
      this.lobbyUi.showNotice(`餘額不足，無法購買裝備`);
    }
    this.syncLobbyUi();
    this.renderHud();
    return out;
  }

  updateControlsSettings(partial: Partial<ControlsCalibrationSettings>): ControlsCalibrationSettings {
    const next = normalizeControlsSettings({
      ...this.careerSavePayloadV2.controlsSettings,
      ...partial,
    });
    this.careerSavePayloadV2 = {
      ...this.careerSavePayloadV2,
      controlsSettings: next,
    };
    this.saveCareerV2Now();
    this.syncLobbyUi();
    return next;
  }

  markDiscoveryStamp(landmarkId: DiscoveryLandmarkId) {
    const res = markLandmarkDiscovered(this.careerSavePayloadV2.discoveredLandmarkIds, landmarkId);
    this.careerSavePayloadV2 = {
      ...this.careerSavePayloadV2,
      discoveredLandmarkIds: res.discoveredLandmarkIds,
    };
    this.saveCareerV2Now();
    this.syncLobbyUi();
    return res;
  }

  dismissLobby(): void {
    if (this.lobbyUi.isLobbyVisible()) {
      this.lobbyUi.setLobbyVisible(false);
    }
    if (this.onboardingState.currentStepId === "choose_hub_or_quickplay" && !this.onboardingState.isCompleted && !this.onboardingState.isSkipped) {
      this.onboardingState = advanceOnboardingOnEvent(this.onboardingState, "lobby_confirmed", this.gamepadBridge.getProfileId());
      this.syncLobbyUi();
    }
  }

  applyLobbySelection(sel: ShiftLobbySelection) {
    const resolved = resolveLobbySelection(this.careerSavePayload, sel);
    this.dismissLobby();
    this.startGameCallback?.();
    this.setHudVisible(true);
    if (resolved.resolvedLandmarkId) {
      this.syncManifestToZone(resolved.resolvedLandmarkId);
      const lmNode = this.ensureM4World()?.landmarkRoots.get(resolved.resolvedLandmarkId);
      lmNode?.setEnabled(true);
      this.ensureM4World()?.setClockAndWeather(
        resolved.resolvedLandmarkId === "hualien_port" ? 1085 : resolved.resolvedLandmarkId === "chishang_paddies" ? 1040 : 540,
        "clear",
        false,
      );
    } else {
      const m5Sync = syncManifestToZoneM5(resolved.resolvedDepotId);
      this.missionTitleZh = m5Sync.headerZh;
      this.customHudStops = m5Sync.stops.map((s) => ({
        stopId: s.stopId,
        townZh: m5Sync.corridorLabelZh,
        nameZh: s.labelZh,
      }));
      this.activeStopIndex = 0;
    }
    this.onboardingState = advanceOnboardingOnEvent(this.onboardingState, "lobby_confirmed", this.gamepadBridge.getProfileId());
    this.renderHud();
    this.syncLobbyUi();
    return resolved;
  }

  persistCareerDelta(delta?: ShiftSettlementDelta): CareerSavePayloadV1 {
    if (delta) {
      this.careerSavePayload = applyShiftSettlementToCareer(this.careerSavePayload, delta);
      this.careerSavePayloadV2 = {
        ...this.careerSavePayloadV2,
        odometerKm: this.careerSavePayload.odometerKm,
        walletNtd: this.careerSavePayload.walletNtd,
        activeDepotId: this.careerSavePayload.activeDepotId,
        activeVehicleTier: this.careerSavePayload.activeVehicleTier,
        unlockedVehicleTiers: this.careerSavePayload.unlockedVehicleTiers,
        hubReputation: this.careerSavePayload.hubReputation,
        completedShiftCount: this.careerSavePayload.completedShiftCount,
        onboardingCompleted: this.careerSavePayload.onboardingCompleted,
      };
      this.saveCareerV2Now();
    }
    const storage = this.getSafeLocalStorage();
    if (storage) {
      try {
        saveCareerToStorage(storage, this.careerSavePayload, new Date().toISOString());
      } catch {
        // Ignore quota errors gracefully
      }
    }
    const gsInit = this.getCanonicalGearState();
    this.m4Cockpit?.atlas.updateCabCluster(
      this.careerSavePayload.odometerKm,
      gsInit.gearCode,
      gsInit.speedKmh,
      this.getActiveFuelPct(),
      this.getM8ReeferDisplayText(),
    );
    this.syncLobbyUi();
    return this.careerSavePayload;
  }

  exportCareerJson(): string {
    return serializeCareerEnvelope(this.careerSavePayload, new Date().toISOString());
  }

  importCareerJson(raw: string): { ok: boolean; status: CareerLoadStatus; reason: string | null } {
    const res = deserializeCareerEnvelope(raw);
    if (res.status === "ok") {
      this.careerSavePayload = res.payload;
      this.careerLoadStatus = "ok";
      this.careerLoadReason = null;
      const storage = this.getSafeLocalStorage();
      if (storage) saveCareerToStorage(storage, res.payload, new Date().toISOString());
      this.syncLobbyUi();
      this.renderHud();
      return { ok: true, status: res.status, reason: null };
    }
    return { ok: false, status: res.status, reason: res.reason };
  }

  resetCareerSave(): CareerSavePayloadV1 {
    this.careerSavePayload = createDefaultCareerPayload();
    this.careerSavePayloadV2 = migrateCareerV1ToV2(this.careerSavePayload);
    this.careerLoadStatus = "empty_default";
    this.careerLoadReason = null;
    this.saveCareerV2Now();
    const storage = this.getSafeLocalStorage();
    if (storage) {
      try {
        saveCareerToStorage(storage, this.careerSavePayload, new Date().toISOString());
      } catch { /* ignore */ }
    }
    this.onboardingState = createOnboardingState(this.gamepadBridge.getProfileId(), false);
    this.syncLobbyUi();
    this.renderHud();
    return this.careerSavePayload;
  }

  private ensureFleetVisuals(): FleetVisualManager | null {
    if (this.fleetVisuals) return this.fleetVisuals;
    const cv = this.truck.compactVan;
    if (!cv) return null;
    const [_, trimMat, glassMat, lampMat, blinkMat, brakeMat] = cv.materials;
    if (!trimMat || !glassMat || !lampMat || !blinkMat || !brakeMat) return null;
    const cartonMat = trimMat;
    this.fleetVisuals = new FleetVisualManager(this.scene, cv.root, {
      trimMat,
      glassMat,
      lampMat,
      blinkMat,
      brakeMat,
      cartonMat,
    });
    // WP20.1: Register hero T1 compact van & T0/T2A/T2B fleet meshes as real-time shadow casters + grounded AO!
    registerShadowCasterV2(this.scene, cv.root);
    enableReceiveShadowsV2(cv.root);
    registerShadowCasterV2(this.scene, this.fleetVisuals.scooter.root);
    registerShadowCasterV2(this.scene, this.fleetVisuals.boxTruck2A.root);
    registerShadowCasterV2(this.scene, this.fleetVisuals.reeferTruck2B.root);
    placeContactAoQuadV2(this.scene, {
      name: "contactShadow_heroCompactVanV2",
      width: 2.35,
      depth: 4.85,
      x: 0,
      y: 0.0,
      z: 0,
      parent: cv.root,
      alpha: 0.82,
    });
    // WP20.3: Mount sculpted B2C fleet GLBs (T0/T1/T2A/T2B) on top of live vehicle roots (Havok proxies untouched!).
    void V20Wp3AssetsManager.forScene(this.scene).mountHeroFleet({
      scooterRoot: this.fleetVisuals.scooter.root,
      vanRoot: cv.root,
      box2ARoot: this.fleetVisuals.boxTruck2A.root,
      reefer2BRoot: this.fleetVisuals.reeferTruck2B.root,
      syncVisibility: () => this.syncHeroFleetVisibility(),
    });
    return this.fleetVisuals;
  }

  private ensureLivingStreetscape(): LivingStreetscapeSystem | null {
    if (this.livingStreetscape) return this.livingStreetscape;
    const cv = this.truck.compactVan;
    if (!cv?.materials[1]) return null;
    const stopInfos = this.stops.map((s, idx) => {
      const bind = STOP_DEPOT_BINDINGS[idx] ?? STOP_DEPOT_BINDINGS[0]!;
      return {
        stopId: s.stopId,
        archetype: s.archetype,
        position: s.position,
        roadYawRad: s.roadYawRad,
        visualYawRad: s.roadYawRad + (bind.lateralOffsetM > 0 ? Math.PI * 0.5 : -Math.PI * 0.5),
      };
    });
    this.livingStreetscape = new LivingStreetscapeSystem(
      this.scene,
      this.world,
      stopInfos,
      cv.materials[1],
      this.stopKits.sharedGlowMat,
    );
    return this.livingStreetscape;
  }

  private ensureM4Cockpit(): M4CockpitRig | null {
    if (this.m4Cockpit) return this.m4Cockpit;
    const cv = this.truck.compactVan;
    if (!cv?.materials[1]) return null;
    this.m4Cockpit = new M4CockpitRig(this.scene, this.truck.tractorRoot, cv.materials[1]);
    this.m4Cockpit.setLiveWorldMirrorMode(true);
    return this.m4Cockpit;
  }

  private ensureM4World(): M4WorldImmersionSystem | null {
    if (this.m4World) return this.m4World;
    const cv = this.truck.compactVan;
    if (!cv?.materials[1]) return null;
    this.m4World = new M4WorldImmersionSystem(
      this.scene,
      cv.materials[1],
      this.stopKits.sharedGlowMat,
      (x, z) => this.world.getGroundHeight(x, z),
      [this.stopKits.sharedGlowMat, this.stopKits.sharedKitMat, this.stopKits.signAtlasMat],
      (() => {
        // Anchor portal lamps to the straight tunnel mouth (`e_ta30_yuchang_tunnel` s=0) so poles never enter road curve!
        const edge = this.world.graph.getEdge("e_ta30_yuchang_tunnel") ?? this.world.graph.getEdge("e_ta30_west_climb");
        if (!edge) return undefined;
        const sVal = edge.id === "e_ta30_yuchang_tunnel" ? 0 : edge.length;
        const smp = this.world.graph.sampleEdgeAtS(edge, sVal);
        return { x: smp.x, y: smp.y, z: smp.z, tx: smp.tx, tz: smp.tz, rx: smp.rx, rz: smp.rz };
      })(),
    );
    // Register stop NPC agents for deterministic M4.2 micro-interactions!
    this.npcAgents = this.stops.map((st, idx) => {
      const bind = STOP_DEPOT_BINDINGS[idx] ?? STOP_DEPOT_BINDINGS[0]!;
      const vy = st.roadYawRad + (bind.lateralOffsetM > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
      const role = st.archetype === "guard_lobby" ? "guard" : st.archetype === "cvs" ? "cvs_walker" : "recipient";
      return {
        npcId: `npc_${st.stopId}`,
        stopId: st.stopId,
        role,
        positionXZ: { x: st.position.x, z: st.position.z },
        defaultYawRad: vy + Math.PI,
        cvsDoorPosXZ: st.archetype === "cvs" ? { x: st.position.x, z: st.position.z } : undefined,
      };
    });
    return this.m4World;
  }

  /** WP20.4: Enforce active fleet tier & 1P exterior culling even after async GLB mounts resolve. */
  private syncHeroFleetVisibility(): void {
    const in1p = this.perspectiveMode === "cockpit_1p";
    const tier = this.activeFleetTier;
    const isVan = tier === "TIER_1_COMPACT_VAN";
    const cv = this.truck.compactVan;
    if (cv) {
      this.truck.hideCompactVanBody = !isVan || in1p;
      for (const ch of cv.root.getChildren(undefined, true)) {
        const nm = ch.name;
        if (nm === "tier0ScooterRoot" || nm.startsWith("tier2Root_")) continue;
        ch.setEnabled(isVan && !in1p);
      }
      if (!isVan || in1p) {
        for (const m of this.scene.meshes) {
          if (m.name === "compactVan_cargoCartons" || m.name === "compactVan_trolley" || (!isVan && m.name.startsWith("cv_tr"))) {
            m.setEnabled(false);
          }
        }
      }
    }
    const fv = this.fleetVisuals;
    if (fv) {
      fv.scooter.root.setEnabled(tier === "TIER_0_SCOOTER_125" && !in1p);
      fv.boxTruck2A.root.setEnabled(tier === "TIER_2A_BOX_3T5" && !in1p);
      fv.reeferTruck2B.root.setEnabled(tier === "TIER_2B_REEFER_DUAL" && !in1p);
    }
  }

  setPerspectiveMode(mode: CameraPerspectiveMode): void {
    this.perspectiveMode = mode;
    const rig = this.ensureM4Cockpit();
    if (rig) {
      const cull = mode === "cockpit_1p" && this.activeFleetTier !== "TIER_0_SCOOTER_125";
      this.exteriorCargoCulledIn1p = cull;
      const cv = this.truck.compactVan;
      if (cv && this.activeFleetTier === "TIER_1_COMPACT_VAN") {
        // WP20.4: Hide ALL exterior van meshes (including wp3_hero_t1 GLB!) while inside 1P cab
        // so zero curved exterior hood/windshield/mirrors poke into the cockpit view!
        for (const ch of cv.root.getChildren(undefined, true)) {
          const nm = ch.name;
          if (nm === "tier0ScooterRoot" || nm.startsWith("tier2Root_")) continue;
          ch.setEnabled(!cull);
        }
        for (const m of this.scene.meshes) {
          if (m.name === "compactVan_cargoCartons" || m.name === "compactVan_trolley") {
            m.setEnabled(!cull);
          }
        }
      }
      if (this.activeFleetTier === "TIER_0_SCOOTER_125") {
        // Hide exterior 3P scooter in 1P handlebar view so right mirror/body never clips bottom-right corner!
        this.fleetVisuals?.scooter.root.setEnabled(mode !== "cockpit_1p");
      }
      if (this.activeFleetTier === "TIER_2A_BOX_3T5" || this.activeFleetTier === "TIER_2B_REEFER_DUAL") {
        const fv = this.fleetVisuals;
        if (fv) {
          fv.boxTruck2A.root.setEnabled(!cull && this.activeFleetTier === "TIER_2A_BOX_3T5");
          fv.reeferTruck2B.root.setEnabled(!cull && this.activeFleetTier === "TIER_2B_REEFER_DUAL");
          if (cull) fv.rollCages.syncCages([]);
        }
      }
    }
    this.renderHud();
  }

  setFleetTier(tier: FleetVehicleTier): void {
    this.dismissLobby();
    this.activeFleetTier = tier;
    // M3.0: Reset stale PDA exception strings on vehicle transitions!
    this.overflowPromptZh = null;
    if (this.pdaStatusZh.includes("格位升等") || this.pdaStatusZh.includes("轉超商")) {
      this.pdaStatusZh = "待命";
    }
    const cv = this.truck.compactVan;
    const fv = this.ensureFleetVisuals();
    const spec = FLEET_VEHICLE_SPECS[tier];

    const in1p = this.perspectiveMode === "cockpit_1p";
    if (cv) {
      // directDescendantsOnly = true! Only toggle direct Compact Van children, NEVER fleetVisuals subtrees!
      const isVan = tier === "TIER_1_COMPACT_VAN";
      this.truck.hideCompactVanBody = !isVan || in1p;
      for (const ch of cv.root.getChildren(undefined, true)) {
        const nm = ch.name;
        if (nm === "tier0ScooterRoot" || nm.startsWith("tier2Root_")) continue;
        ch.setEnabled(isVan && !in1p);
      }
      // Extra explicit guard against thin-instance cargo cartons or trolley leaking onto Scooter!
      if (!isVan || in1p) {
        for (const m of this.scene.meshes) {
          if (m.name === "compactVan_cargoCartons" || m.name === "compactVan_trolley" || (!isVan && m.name.startsWith("cv_tr"))) {
            m.setEnabled(false);
          }
        }
      }
    }

    if (fv) {
      fv.scooter.root.setEnabled(tier === "TIER_0_SCOOTER_125" && !in1p);
      fv.boxTruck2A.root.setEnabled(tier === "TIER_2A_BOX_3T5" && !in1p);
      fv.reeferTruck2B.root.setEnabled(tier === "TIER_2B_REEFER_DUAL" && !in1p);

      if (tier === "TIER_2A_BOX_3T5") {
        fv.setFleetLivery("wind_grid", false);
        fv.boxTruck2A.syncTailLift(this.tailLiftStatus);
      } else if (tier === "TIER_2B_REEFER_DUAL") {
        fv.setFleetLivery("lynx_home", true, this.reeferState.frozen.tempC, this.reeferState.chilled.tempC);
        fv.reeferTruck2B.syncTailLift(this.tailLiftStatus);
      } else {
        this.tailLiftStatus = createInitialTailLiftStatus();
      }

      if (tier !== "TIER_2A_BOX_3T5" && tier !== "TIER_2B_REEFER_DUAL") {
        this.rollCagesDeployedAtApron = false;
        fv.rollCages.syncCages([]);
      }
    }

    // Bind Havok / vehicle physics override from FLEET_VEHICLE_SPECS[tier]
    const tractionMu = getEffectiveTractionMu(tier, this.surfaceCondition);
    this.truck.activeFleetTierOverride = {
      totalMassKg: spec.curbMassKg + Math.round(spec.maxPayloadKg * 0.45),
      wheelbaseM: spec.wheelbaseM,
      maxSteerRad: Math.min(0.68, Math.atan(spec.wheelbaseM / Math.max(2.2, spec.turningRadiusM))),
      tireRadiusM: TIER_WHEEL_RADIUS_M[tier],
      halfW: spec.widthM * 0.5,
      halfL: spec.lengthM * 0.5,
      tractionMu,
    };
    this.truck.throttleLockedByTailLift = !canDriveWithTailLift(this.tailLiftStatus);
    this.truck.syncCompactVanPhysicsOverride();
    this.renderHud();
  }

  getActiveTier2Visual() {
    const fv = this.ensureFleetVisuals();
    if (!fv) return null;
    if (this.activeFleetTier === "TIER_2A_BOX_3T5") return fv.boxTruck2A;
    if (this.activeFleetTier === "TIER_2B_REEFER_DUAL") return fv.reeferTruck2B;
    return null;
  }

  commandTailLift(targetState: TailLiftState, rearClearanceM = 3.2, curbZone: string = "cvs_apron") {
    const res = commandTailLiftTransition(this.tailLiftStatus, targetState, {
      rearClearanceM,
      vehicleSpeedKmh: Math.abs(this.truck.speed) * 3.6,
      parkingBrakeOn: this.truck.physics.drivetrain.handbrakeEngaged || Math.abs(this.truck.speed) <= 0.1,
      curbZone: curbZone as never,
    });
    this.tailLiftStatus = res.status;
    this.truck.throttleLockedByTailLift = !canDriveWithTailLift(this.tailLiftStatus);
    this.getActiveTier2Visual()?.syncTailLift(this.tailLiftStatus);
    if (res.ok) this.audio.playTailLiftPump();
    this.renderHud();
    return res;
  }

  setTailLiftStateImmediate(state: TailLiftState): void {
    this.tailLiftStatus = { state, transition: null, cageOnPlatformId: null };
    this.truck.throttleLockedByTailLift = !canDriveWithTailLift(this.tailLiftStatus);
    this.getActiveTier2Visual()?.syncTailLift(this.tailLiftStatus);
    this.renderHud();
  }

  deployRollCagesBehindTruck(count = 2, brakeLatched = true): void {
    const fv = this.ensureFleetVisuals();
    if (!fv) return;
    this.rollCagesDeployedAtApron = count > 0;
    this.rollCageBrakeLatched = brakeLatched;
    const fx = Math.sin(this.truck.yaw);
    const fz = Math.cos(this.truck.yaw);
    const rx = Math.cos(this.truck.yaw);
    const rz = -Math.sin(this.truck.yaw);
    const y = this.getSurfaceHeightAt(this.truck.x, this.truck.z);
    const poses = Array.from({ length: Math.min(2, Math.max(0, count)) }, (_, i) => ({
      x: this.truck.x - fx * (4.9 + i * 1.15) + rx * (i === 0 ? -0.42 : 0.48),
      y,
      z: this.truck.z - fz * (4.9 + i * 1.15) + rz * (i === 0 ? -0.42 : 0.48),
      yaw: this.truck.yaw + (i === 0 ? 0.08 : -0.14),
      brakeLatched,
      hasColdTotes: this.activeFleetTier === "TIER_2B_REEFER_DUAL",
    }));
    fv.rollCages.syncCages(poses);
    this.evaluateAndUpdateRollCageHazard();
    this.renderHud();
  }

  private evaluateAndUpdateRollCageHazard(): void {
    if (!this.rollCagesDeployedAtApron) {
      this.rollCageHazardZh = null;
      return;
    }
    const check = evaluateRollCageGradeSafety(
      {
        cageId: "RC-01",
        manifestBarcode: "BC-RC01",
        targetStopId: "STOP-DOCK",
        brandId: "lynx_home",
        tempTier: "chilled",
        capacityKg: 250,
        maxParcels: 16,
        wheelBrakeLatched: this.rollCageBrakeLatched,
        location: "ground_apron",
        parcels: [],
        currentMassKg: 120,
      },
      this.activeRoadGradePct,
    );
    this.rollCageHazardZh = check.rollAwayHazard ? check.hudWarningZhTw : null;
  }

  private snapStopsToRoadGraph(stops: readonly DeliveryStop[]): SnappedMorningStop[] {
    return stops.map((st, idx) => {
      const bind = STOP_DEPOT_BINDINGS[Math.min(idx, STOP_DEPOT_BINDINGS.length - 1)]!;
      const edge = this.world.graph.getEdge(bind.edgeId);
      if (!edge) {
        return {
          ...st,
          realDepotId: bind.realDepotId,
          roadYawRad: 0,
          curbZoneType: bind.curbZoneType,
        };
      }
      const s = Math.max(0, Math.min(edge.length, edge.length * bind.edgeFrac));
      const pt = this.world.graph.sampleEdgeAtS(edge, s);
      const rightX = pt.tz;
      const rightZ = -pt.tx;
      const fwdOff = bind.forwardOffsetM ?? 0;
      const wx = pt.x + pt.tx * fwdOff + rightX * bind.lateralOffsetM;
      const wz = pt.z + pt.tz * fwdOff + rightZ * bind.lateralOffsetM;
      return {
        ...st,
        position: { x: Number(wx.toFixed(3)), y: Number(pt.y.toFixed(3)), z: Number(wz.toFixed(3)) },
        realDepotId: bind.realDepotId,
        roadYawRad: Math.atan2(pt.tx, pt.tz),
        curbZoneType: bind.curbZoneType,
      };
    });
  }

  getSurfaceHeightAt(x: number, z: number): number {
    const base = this.world.getGroundHeight(x, z);
    let top = base;
    for (const st of this.stops) {
      if (Math.abs(x - st.position.x) <= 7.2 && Math.abs(z - st.position.z) <= 7.2) {
        top = Math.max(top, st.position.y);
      }
    }
    if (this.m10Active && this.m10Craft) {
      const m10Y = this.m10Craft.getApronSurfaceY(x, z);
      if (m10Y !== null) top = Math.max(top, m10Y);
    }
    if (this.m11Active && this.m11Craft) {
      const m11Y = this.m11Craft.getApronSurfaceY(x, z);
      if (m11Y !== null) top = Math.max(top, m11Y);
    }
    return top;
  }

  private hudVisibleState = false;

  setDebugPillsVisible(v: boolean): boolean {
    this.hudDebugPillsVisible = v;
    this.renderHud();
    return this.hudDebugPillsVisible;
  }

  toggleDebugPills(): boolean {
    return this.setDebugPillsVisible(!this.hudDebugPillsVisible);
  }

  setHudVisible(v: boolean): void {
    const changed = this.hudVisibleState !== v;
    this.hudVisibleState = v;
    this.hud.setVisible(v);
    if (v && changed) {
      this.renderHud();
      this.syncLobbyUi();
    }
  }

  toggleVanDoor(doorId: CargoDoorId): number {
    const cur = this.truck.cargoBay.doors[doorId];
    const target = cur.openRatio01 > 0.5 ? "closed" : "open";
    this.truck.setCargoBayState(setCargoDoorTarget(this.truck.cargoBay, doorId, target));
    const t2 = this.getActiveTier2Visual();
    if (t2) {
      if (doorId === "rear_tailgate") t2.setRearDoorsOpen(target === "open" ? 1 : 0);
      if (doorId === "curbside_right_sliding") t2.setCurbDoorOpen(target === "open" ? 1 : 0);
    }
    this.m10Audio.triggerCue(target === "open" ? "door_open" : "door_close");
    this.renderHud();
    return target === "open" ? 1 : 0;
  }

  setVanDoorImmediate(doorId: CargoDoorId, openRatio01: number): void {
    const r = Math.max(0, Math.min(1, openRatio01));
    this.truck.setCargoBayState({
      ...this.truck.cargoBay,
      doors: {
        ...this.truck.cargoBay.doors,
        [doorId]: { doorId, openRatio01: r, phase: r >= 1 ? "open" : r <= 0 ? "closed" : "opening" },
      },
    });
    const t2 = this.getActiveTier2Visual();
    if (t2) {
      if (doorId === "rear_tailgate") t2.setRearDoorsOpen(r);
      if (doorId === "curbside_right_sliding") t2.setCurbDoorOpen(r);
    }
    this.renderHud();
  }

  toggleTrolley(): boolean {
    const deploy = this.truck.cargoBay.trolley.targetDeployed === false;
    if (deploy && this.truck.cargoBay.doors.rear_tailgate.openRatio01 < 0.85) {
      this.setVanDoorImmediate("rear_tailgate", 1);
    }
    const res = requestCollapsibleTrolleyDeploy(this.truck.cargoBay, deploy);
    this.truck.setCargoBayState(res.state);
    this.onFoot.pushingTrolley = deploy && this.onFoot.isOnFoot();
    this.onFoot.syncVisualPose();
    this.renderHud();
    return deploy;
  }

  setTrolleyImmediate(deployed: boolean): void {
    this.truck.setCargoBayState({
      ...this.truck.cargoBay,
      trolley: { stowedInRearBay: !deployed, targetDeployed: deployed, transitionProgress01: deployed ? 1 : 0 },
    });
    this.onFoot.pushingTrolley = deployed && this.onFoot.isOnFoot();
    this.onFoot.syncVisualPose();
    this.renderHud();
  }

  handleCabToggleF(): { accepted: boolean; messageZh: string } {
    const res = this.onFoot.tryToggleCab({
      vanPosition: { x: this.truck.x, y: this.truck.y, z: this.truck.z },
      vanYawRad: this.truck.yaw,
      vanSpeedMps: this.truck.speed,
      parkingBrakeOn: this.truck.physics.drivetrain.handbrakeEngaged || Math.abs(this.truck.speed) <= 0.5,
    });
    if (res.accepted && this.onFoot.isOnFootOrTransitioning()) {
      this.truck.physics.drivetrain.handbrakeEngaged = true;
    }
    this.renderHud();
    return { accepted: res.accepted, messageZh: res.messageZh };
  }

  triggerBarcodeScanComplete(): boolean {
    const activeStop = this.stops[this.activeStopIndex];
    const parcelId = activeStop?.outboundParcelIds[0] ?? `STOP-SCAN-${this.activeStopIndex}`;
    const step = stepPdaBarcodeScanner(this.pdaScanner, {
      dtSeconds: 0.35,
      pdaRaised: true,
      pdaFree: this.onFoot.getCarryState().encumbrance.pdaFree || true,
      targetBarcodeId: parcelId,
      distanceToLabelM: 0.25,
      crosshairAngleErrorDeg: 3.0,
    });
    this.pdaScanner = step.state;
    if (step.scanJustCompleted || step.progress01 >= 1) {
      this.audio.playBarcodeChirp();
      this.m10Audio.triggerCue("pda_scan");
      this.pdaStatusZh = "掃描成功 ✓";
      this.photoProofVerified = true;
      if (activeStop && !this.completedStopIds.includes(activeStop.stopId)) {
        this.completedStopIds.push(activeStop.stopId);
      }
      this.renderHud();
      return true;
    }
    return false;
  }

  handleCodQuickChange(denom: TwDenomination): void {
    void denom;
    if (this.codDueNtd <= 0) this.codDueNtd = 1340;
    const res = settleCodCashPayment(this.codPouch, this.codDueNtd, { 1000: 1, 500: 1 });
    if (res.ok && res.updatedPouch) {
      this.codPouch = res.updatedPouch;
      this.m10Audio.triggerCue("cod_chime");
      this.pdaStatusZh = `找零 NT$${res.changeDueNtd} ✓`;
      this.codDueNtd = 0;
    }
    this.renderHud();
  }

  clearSmartLockerOverdue(): { clearedCount: number; clearedParcelIds: readonly string[] } {
    const res = clearOverdueLockerCabinets(this.activeLockerCabinets);
    this.activeLockerCabinets = [...res.updatedCabinets];
    this.activeLockerOpenRatio = 1.0;
    for (const vis of this.stopVisuals.values()) {
      if (vis.archetype === "smart_locker" || vis.archetype === "ibox") {
        vis.setLockerDoorOpen(1.0);
      }
    }
    this.pdaStatusZh = `已清櫃 ${res.clearedParcelIds.length} 件逾期`;
    this.renderHud();
    return { clearedCount: res.clearedParcelIds.length, clearedParcelIds: res.clearedParcelIds };
  }

  computeAndShowSettlement(): ShiftSettlementSummary {
    this.onFoot.heldParcels = [];
    this.onFoot.pushingTrolley = false;
    this.onFoot.primaryPromptE = null;
    this.onFoot.cabPromptF = null;
    this.onFoot.syncVisualPose();
    this.codVisible = false;
    this.settlementOverride = null;
    this.completedStopIds = this.stops.map((s) => s.stopId);

    const records = this.manifest.outboundParcels.map((p) => ({
      parcel: p,
      outcome: p.isScamSuspect ? ("advised_scam_refusal" as const) : ("delivered" as const),
      completedAtMinutes: 615,
      thawed: false,
    }));
    const rec = reconcileCodWaistPouch(this.codPouch, this.codPouch.recordedCashCodNtd);
    const summary = scoreShiftSettlement({
      records,
      trafficTicketFinesNtd: this.parkingState.totalTickets.map((t) => t.fineNtd),
      codShortfallNtd: rec.shortfallDeductionNtd,
      initialTownStars: { 光復: 4.5, 玉里: 4.5 },
    });
    this.settlement = summary;
    this.renderHud();
    return summary;
  }

  private buildInteractables(): WorldInteractableTarget[] {
    const out: WorldInteractableTarget[] = [];
    const active = this.stops[this.activeStopIndex];
    const pPos = this.onFoot.state.playerPosition;
    const fx = Math.sin(this.truck.yaw);
    const fz = Math.cos(this.truck.yaw);
    const rx = Math.cos(this.truck.yaw);
    const rz = -Math.sin(this.truck.yaw);

    let insideStorefront = false;
    if (active && (active.archetype === "smart_locker" || active.archetype === "ibox" || active.archetype === "cvs" || active.archetype === "depot")) {
      if (Math.hypot(pPos.x - active.position.x, pPos.z - active.position.z) < 3.6) {
        insideStorefront = true;
      }
    }

    if (!insideStorefront) {
      const rearX = this.truck.x - fx * 2.14;
      const rearZ = this.truck.z - fz * 2.14;
      const dxR = pPos.x - rearX;
      const dzR = pPos.z - rearZ;
      const distRear = Math.hypot(dxR, dzR);
      const behindDot = distRear > 1e-3 ? (dxR * -fx + dzR * -fz) / distRear : 1;
      if (distRear < 1.8 && behindDot > 0.35) {
        out.push({ id: "VAN_REAR_DOOR", kind: "van_rear_door", position: { x: rearX, y: this.truck.y + 1.1, z: rearZ } });
      }
      const sideX = this.truck.x + rx * 0.88 - fx * 0.1;
      const sideZ = this.truck.z + rz * 0.88 - fz * 0.1;
      if (Math.hypot(pPos.x - sideX, pPos.z - sideZ) < 1.8) {
        out.push({ id: "VAN_RIGHT_DOOR", kind: "van_side_door", position: { x: sideX, y: this.truck.y + 1.0, z: sideZ } });
      }
    }
    if (active) {
      out.push({
        id: `STOP_ACT_${active.stopId}`,
        kind:
          active.archetype === "smart_locker" || active.archetype === "ibox"
            ? "locker_slot"
            : active.archetype === "toutian"
              ? "doorbell"
              : active.archetype === "guard_lobby"
                ? "guard_window"
                : "pos_counter",
        position: { x: active.position.x, y: active.position.y + 1.2, z: active.position.z },
      });
    }
    return out;
  }

  stepFrame(
    dt: number,
    keys: Set<string>,
    camera: { position: { x: number; y: number; z: number }; setTarget: (v: never) => void; fov: number },
    skipCameraApply = false,
  ): void {
    const safeDt = Math.max(0, Math.min(0.05, dt));
    const px = this.onFoot.isOnFoot() ? this.onFoot.state.playerPosition.x : this.truck.x;
    const pz = this.onFoot.isOnFoot() ? this.onFoot.state.playerPosition.z : this.truck.z;

    // 1. 120 m distance culling of modular stop kits & inactive highway roadside plinths
    for (const st of this.stops) {
      const vis = this.stopVisuals.get(st.stopId);
      if (!vis) continue;
      vis.root.setEnabled(Math.hypot(st.position.x - px, st.position.z - pz) <= 120);
      if (vis.archetype === "smart_locker" || vis.archetype === "ibox") {
        vis.setLockerDoorOpen(this.activeLockerOpenRatio);
      }
    }
    for (const m of this.scene.meshes) {
      if (m.metadata?.isRoadsidePlinth) {
        // Suppress inactive roadside fuel plinth slabs outside active town radius on highways!
        m.setEnabled(false);
      }
    }

    // 2. Keep parked vehicle level & wheels flush on stop apron (and ALWAYS level behind settlement modal!)
    const modalOpenLevel = this.settlement !== null || this.settlementOverride !== null;
    if (modalOpenLevel || Math.abs(this.truck.speed) < 0.2) {
      const apronY = this.getSurfaceHeightAt(this.truck.x, this.truck.z);
      let onApron =
        (this.m10Active && this.m10Craft ? this.m10Craft.getApronSurfaceY(this.truck.x, this.truck.z) !== null : false) ||
        (this.m11Active && this.m11Craft ? this.m11Craft.getApronSurfaceY(this.truck.x, this.truck.z) !== null : false);
      for (const st of this.stops) {
        if (Math.abs(this.truck.x - st.position.x) <= 7.2 && Math.abs(this.truck.z - st.position.z) <= 7.2) {
          onApron = true;
          break;
        }
      }
      if (onApron || modalOpenLevel) {
        this.truck.physics.pitch = 0;
        this.truck.physics.roll = 0;
        this.truck.physics.cabPitch = 0;
        this.truck.physics.cabRoll = 0;
        this.truck.physics.cabHeaveY = 0;
        this.truck.pitch = 0;
        this.truck.roll = 0;
        this.truck.physics.y = apronY;
        this.truck.y = apronY;
        this.truck.tractorRoot.position.y = apronY + 0.12;
        this.truck.tractorRoot.rotation.set(0, this.truck.yaw, 0);
      } else if (this.truck.physics.y < apronY - 0.002) {
        this.truck.physics.y = apronY;
        this.truck.y = apronY;
        this.truck.tractorRoot.position.y = apronY + 0.12;
      }
    }

    // 3. M2.1: Step Hydraulic Tail-Lift & Steering/Spin for active Tier 0/2A/2B visuals
    this.tailLiftStatus = stepTailLift(this.tailLiftStatus, safeDt);
    this.truck.throttleLockedByTailLift = !canDriveWithTailLift(this.tailLiftStatus);
    const fv = this.fleetVisuals;
    if (fv) {
      if (this.activeFleetTier === "TIER_0_SCOOTER_125") {
        fv.scooter.setSteeringAndSpin(this.truck.physics.steerAngle, this.truck.physics.wheelSpin);
        const windMps = this.crosswindSpeedKmh / 3.6;
        const stability = evaluateScooterStability({
          speedKmh: Math.abs(this.truck.speed) * 3.6,
          commandedLeanAngleDeg: (-this.truck.physics.steerAngle * 0.65 * 180) / Math.PI,
          crosswindSustainedMps: windMps * 0.7,
          crosswindGustMps: windMps * 0.5,
          surface: this.surfaceCondition,
          wearingRainPoncho: this.surfaceCondition !== "dry",
          cargoState: this.scooterCargo,
        });
        const maxLeanRad = (stability.maxSafeLeanAngleDeg * Math.PI) / 180;
        const desiredLean = -this.truck.physics.steerAngle * 0.65;
        fv.scooter.setBankAngle(Math.max(-maxLeanRad, Math.min(maxLeanRad, desiredLean)));
        this.scooterWindAlertZh =
          stability.status !== "STABLE"
            ? `側風警報 · 限速 ${stability.safeMaxSpeedKmh} km/h`
            : null;
      } else {
        this.scooterWindAlertZh = null;
        const t2 = this.getActiveTier2Visual();
        if (t2) {
          t2.setSteeringAndSpin(this.truck.physics.steerAngle, this.truck.physics.wheelSpin);
          t2.syncTailLift(this.tailLiftStatus);
        }
      }
    }

    // 4. M2.1: Step Dual-Zone Reefer ODE at ~4 Hz
    this.reeferAccum += safeDt;
    if (this.reeferAccum >= 0.25) {
      const dtStep = this.reeferAccum;
      this.reeferAccum = 0;
      if (this.activeFleetTier === "TIER_2B_REEFER_DUAL") {
        const rearOpen = this.truck.cargoBay.doors.rear_tailgate.openRatio01 > 0.2;
        const sideOpen = this.truck.cargoBay.doors.curbside_right_sliding.openRatio01 > 0.2;
        this.reeferState = stepReeferThermodynamics(
          this.reeferState,
          {
            ambientTempC: 29.5,
            engineRpm: Math.abs(this.truck.speed) > 1 ? 1850 : 720,
            roadGradePct: this.activeRoadGradePct,
            vehicleSpeedKmh: Math.abs(this.truck.speed) * 3.6,
            rearDoorOpen: rearOpen,
            sideDoorOpen: sideOpen,
            solarLoad01: this.surfaceCondition === "dry" ? 0.8 : 0.25,
          },
          dtStep,
        );
        // M8.2 Live Dual-Zone Thermal, Door Ingress, Compressor Load & PVC Overlay sync
        const spdKmh = Math.abs(this.truck.speed) * 3.6;
        const ambC = computeAmbientTempC(this.m8LastClockMin, this.m8ElevationM, this.tunnelCompliance.inTunnelBore);
        this.m8DoorIngress = stepDoorOpenIngress(
          {
            ...this.m8DoorIngress,
            rearDoorOpen: rearOpen,
            sideDoorOpen: sideOpen,
            vehicleSpeedKmh: spdKmh,
          },
          ambC,
          78,
          dtStep,
        );
        this.m8LastParasiticLoad = computeReeferParasiticLoad(
          this.m8ThermalState.reeferMode,
          ambC,
          spdKmh > 1 ? 1950 : 750,
          spdKmh,
          Math.max(0, this.mountainGradePct),
        );
        this.m8CompressorFuelLiters += (this.m8LastParasiticLoad.extraFuelLph * dtStep) / 3600;
        this.m8ThermalState = stepDualZoneThermal(
          this.m8ThermalState,
          {
            ambientTempC: ambC,
            doorIngressFrozenWatts: this.m8DoorIngress.frozenIngressWatts,
            doorIngressChilledWatts: this.m8DoorIngress.chilledIngressWatts,
            doorHumidityPct: 78,
            condenserAirflowFactor: this.m8LastParasiticLoad.condenserAirflowFactor,
          },
          dtStep,
        );
        this.m8ExcursionStop = accumulateStopExcursionSample(
          this.m8ExcursionStop,
          this.m8ThermalState.frozen.coreTempC,
          this.m8ThermalState.chilled.coreTempC,
          this.m8ThermalState.frozen.stage,
          this.m8ThermalState.chilled.stage,
          dtStep,
        );
        this.m6WorldCraft?.updateReeferLedDecal(
          this.m8ThermalState.frozen.coreTempC,
          this.m8ThermalState.chilled.coreTempC,
          this.m8ThermalState.frozen.stage !== "nominal" || this.m8ThermalState.chilled.stage !== "nominal" || this.m8DoorIngress.latchForgotOpenAlarm,
        );
        this.m8Craft?.syncVehicleOverlays({
          isT2bReefer: true,
          rearDoorOpen: rearOpen,
          sideDoorOpen: sideOpen,
          pvcCurtainFitted: this.m8DoorIngress.pvcStripCurtainFitted,
        });
      } else {
        this.m8Craft?.syncVehicleOverlays({
          isT2bReefer: false,
          rearDoorOpen: false,
          sideDoorOpen: false,
          pvcCurtainFitted: false,
        });
      }
    }

    // 5. Curb parking judge (pick CLOSEST stop; Tier 0 Scooter gets legal `scooter_bay` at `toutian` stops!)
    let matchedZone: CurbZoneType | null = null;
    let matchedZoneId: string | undefined;
    let bestStopDist = 16.0;
    for (const st of this.stops) {
      const d = Math.hypot(st.position.x - this.truck.x, st.position.z - this.truck.z);
      if (d <= bestStopDist) {
        bestStopDist = d;
        matchedZone =
          this.activeFleetTier === "TIER_0_SCOOTER_125" && st.archetype === "toutian"
            ? "scooter_bay"
            : st.curbZoneType;
        matchedZoneId = st.stopId;
      }
    }
    const parkRes = stepCurbParkingJudge(this.parkingState, {
      dtSeconds: safeDt,
      zoneType: matchedZone,
      zoneId: matchedZoneId,
      vehicleClass: this.activeFleetTier === "TIER_0_SCOOTER_125" ? "scooter" : "compact_van",
      speedMps: Math.abs(this.truck.speed),
      hazardFlashersOn: this.truck.physics.blinker === "hazard",
      clockMinutesFromMidnight: 9 * 60 + 25,
    });
    this.parkingState = parkRes.state;
    this.lastParkingAlerts = parkRes.hudAlerts;

    // 6. On-foot controller
    if (this.onFoot.isOnFootOrTransitioning()) {
      const fwd = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0);
      const right = (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0);
      this.onFoot.step({
        dtSeconds: safeDt,
        forwardAxis: fwd,
        rightAxis: right,
        yawDeltaRad: 0,
        pitchDeltaRad: 0,
        isSprinting: keys.has("ShiftLeft") || keys.has("ShiftRight"),
        vanPosition: { x: this.truck.x, y: this.truck.y, z: this.truck.z },
        vanYawRad: this.truck.yaw,
        vanSpeedMps: this.truck.speed,
        interactables: this.buildInteractables(),
        getGroundHeight: (x, z) => this.getSurfaceHeightAt(x, z),
      });
      if (this.settlement !== null || this.settlementOverride !== null) {
        this.onFoot.primaryPromptE = null;
        this.onFoot.cabPromptF = null;
      }
      if (!skipCameraApply) {
        this.onFoot.applyToCamera(
          camera as never,
          { x: this.truck.x, y: this.truck.y, z: this.truck.z },
          this.truck.yaw,
        );
      }
    }

    if (this.scanPulseActive) {
      const res = stepPdaBarcodeScanner(this.pdaScanner, {
        dtSeconds: safeDt,
        pdaRaised: this.pdaRaised,
        pdaFree: true,
        targetBarcodeId: this.stops[this.activeStopIndex]?.outboundParcelIds[0] ?? "SCAN",
        distanceToLabelM: 0.25,
        crosshairAngleErrorDeg: 2.0,
      });
      this.pdaScanner = res.state;
      if (res.scanJustCompleted) {
        this.scanPulseActive = false;
        this.pdaStatusZh = "掃描成功 ✓";
      }
    }

    // 6b. M3.1 WebAudio continuous beds + CVS proximity chime + hazard relay tick
    const speedKmhAudio = Math.abs(this.truck.speed) * 3.6;
    this.audio.updateContinuous({
      tier: this.activeFleetTier,
      speedKmh: speedKmhAudio,
      reeferRunning: this.activeFleetTier === "TIER_2B_REEFER_DUAL",
      rainIntensity01: this.surfaceCondition === "dry" ? 0 : 0.72,
    });
    if (this.truck.physics.blinker === "hazard" && this.truck.physics.blinkerFlashOn !== this.lastHazardFlash) {
      this.lastHazardFlash = this.truck.physics.blinkerFlashOn;
      this.audio.playHazardRelayTick(this.lastHazardFlash);
    }
    for (const st of this.stops) {
      if (st.archetype === "cvs" && Math.hypot(st.position.x - px, st.position.z - pz) < 6.5) {
        if (this.lastCvsChimeStopId !== st.stopId) {
          this.lastCvsChimeStopId = st.stopId;
          this.audio.playCvsChime();
        }
      }
    }

    // 6c. M4.1: Poll Xbox / PS4 DualShock 4 / PS5 DualSense gamepad bridge
    const gpFrame = this.gamepadBridge.poll(speedKmhAudio, this.truck.throttleLockedByTailLift);
    if (gpFrame) {
      this.showGamepadGlyphsHud = true;
      if (gpFrame.blinkerLeftToggleRequested) this.truck.toggleBlinker("left");
      if (gpFrame.blinkerRightToggleRequested) this.truck.toggleBlinker("right");
      if (gpFrame.headlightsToggleRequested) {
        this.truck.physics.lightsOn = !this.truck.physics.lightsOn;
        this.truck.updateLightsAndSignals(0);
      }
      if (gpFrame.wiperCycleRequested) this.wiperMode = cycleWiperSpeedMode(this.wiperMode);
      if (gpFrame.activePerspectiveToggleRequested) {
        this.setPerspectiveMode(this.perspectiveMode === "cockpit_1p" ? "chase_3p" : "cockpit_1p");
      }
      if (gpFrame.enterExitCabRequested) this.handleCabToggleF();
      if (gpFrame.scanConfirmPressed) this.triggerBarcodeScanComplete();
      if (gpFrame.doorsTailLiftToggleRequested) this.toggleVanDoor("rear_tailgate");
    }

    // 6d. M4.1: Step 1P cockpit rig, wipers/raindrops & 30 Hz left wing-mirror RTT
    // Lazy-init strictly when entering `cockpit_1p` so `m4_leftMirrorRtt` never races SSAO2 prePass init on `?autostart=1`!
    const rig = this.perspectiveMode === "cockpit_1p" || this.m4Cockpit ? this.ensureM4Cockpit() : null;
    if (rig) {
      const blk = this.truck.physics.blinker;
      const wk = this.m4World?.lastSample.weatherKind;
      const rain01 =
        wk === "monsoon_rain" || this.surfaceCondition === "sea_spray"
          ? 0.92
          : wk === "light_rain" || this.surfaceCondition !== "dry"
            ? 0.72
            : 0;
      // M11.2: Use activeLandmarkDeck height immediately before 1P cockpit camera update so camera stays flush on elevated decks!
      const deckForCam =
        this.activeLandmarkDeck &&
        Math.abs(this.truck.x - this.activeLandmarkDeck.x) <= this.activeLandmarkDeck.rx &&
        Math.abs(this.truck.z - this.activeLandmarkDeck.z) <= this.activeLandmarkDeck.rz
          ? this.activeLandmarkDeck
          : null;
      if (deckForCam) {
        this.truck.y = deckForCam.y;
        this.truck.physics.y = deckForCam.y + 0.12;
        this.truck.tractorRoot.position.y = deckForCam.y + 0.12;
      }
      const cOut = rig.update({
        tierId: this.activeFleetTier,
        perspective: this.perspectiveMode,
        steerRad: this.truck.physics.steerAngle,
        speedKmh: speedKmhAudio,
        rainIntensity01: rain01,
        wiperMode: this.wiperMode,
        headlightsOn: this.truck.physics.lightsOn,
        blinkerLeftOn: blk === "left" || blk === "hazard",
        blinkerRightOn: blk === "right" || blk === "hazard",
        tailLiftLocked: this.truck.throttleLockedByTailLift,
        reeferSetpointCelsius: this.activeFleetTier === "TIER_2B_REEFER_DUAL" ? this.reeferState.frozen.tempC : null,
        dtSec: safeDt,
        vehicleX: this.truck.x,
        vehicleY: this.truck.y,
        vehicleZ: this.truck.z,
        vehicleYaw: this.truck.yaw,
        skyHorizonRgb: this.getMirrorSkyHorizonRgb(),
        isNight: (this.m4World?.lastSample.emissiveAutoFactor ?? 0) >= 0.5,
        boreExposure01: this.tunnelCompliance.inTunnelBore ? this.tunnelCompliance.eyeAdaptationLuminance : 1.0,
      });
      // M6.2: Spring-damped ±0.75° 1P cab pitch/roll suspension nod (hard-zeroed 0.0000/0.0000 on modal!)
      const modalNow = this.settlement !== null || this.settlementOverride !== null;
      const longAccel = safeDt > 0 ? (this.truck.speed - this.prevSimSpeedMps) / safeDt : 0;
      let dyaw = this.truck.yaw - this.prevSimYawRad;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      const latAccel = safeDt > 0 ? (dyaw / safeDt) * Math.abs(this.truck.speed) : 0;
      this.prevSimSpeedMps = this.truck.speed;
      this.prevSimYawRad = this.truck.yaw;
      this.cabKinematics = stepCabKinematics(this.cabKinematics, {
        longitudinalAccelMps2: longAccel,
        lateralAccelMps2: latAccel,
        dtSec: safeDt,
        modalOpen: modalNow,
      });
      if (modalNow) {
        this.truck.physics.pitch = 0;
        this.truck.physics.roll = 0;
        this.truck.physics.cabPitch = 0;
        this.truck.physics.cabRoll = 0;
      }

      // M6.2: Schedule procedural turn_signal_tick / t2_reverse_buzzer cues cleanly
      this.m6AudioAccumSec += safeDt;
      if (this.m6AudioAccumSec >= 0.5 && (blk !== "off" || this.truck.speed < -0.25)) {
        this.audio.scheduleAndPlayM6Cues({
          frameStartSec: this.m6AudioAccumSec - safeDt,
          frameDurationSec: safeDt,
          vehicleTier: this.activeFleetTier,
          turnSignalActive: blk !== "off",
          reverseGearEngaged: this.truck.speed < -0.25,
        });
      }

      this.exteriorCargoCulledIn1p = cOut.cullExteriorCargo;
      if (this.perspectiveMode === "cockpit_1p" && !skipCameraApply && !this.onFoot.isOnFootOrTransitioning()) {
        const pitchNodRad = (this.cabKinematics.pitchDeg * Math.PI) / 180;
        const rollNodRad = (this.cabKinematics.rollDeg * Math.PI) / 180;
        rig.cab1pRoot.rotation.x = pitchNodRad * 0.5;
        rig.cab1pRoot.rotation.z = rollNodRad * 0.65;
        camera.position.x = cOut.eyeWorld.x;
        camera.position.y = cOut.eyeWorld.y;
        camera.position.z = cOut.eyeWorld.z;
        // M12.7 P0-A: unified calibrated 1P FOV & target matching Crucible (cab-local eye 0.12, axis -8.93 deg).
        camera.fov = this.activeFleetTier === "TIER_0_SCOOTER_125"
          ? (this.careerSavePayloadV2.controlsSettings.cockpitFovDeg * Math.PI) / 180
          : 1.14;
        camera.setTarget(cOut.targetWorld as never);
      }
    }

    // 6e. M4.2/M4.4: Keep parked vehicle tires strictly flush on landmark elevated decks/lanes
    // (prevents terrain gravity from pulling trucks under concrete piers or farm lane!).
    if (this.activeLandmarkDeck) {
      const dk = this.activeLandmarkDeck;
      if (Math.abs(this.truck.x - dk.x) <= dk.rx && Math.abs(this.truck.z - dk.z) <= dk.rz) {
        this.truck.y = dk.y;
        this.truck.physics.y = dk.y + 0.12;
        this.truck.pitch = 0;
        this.truck.roll = 0;
        this.truck.physics.pitch = 0;
        this.truck.physics.roll = 0;
        this.truck.physics.cabPitch = 0;
        this.truck.physics.cabRoll = 0;
        this.truck.tractorRoot.position.set(this.truck.x, dk.y + 0.12, this.truck.z);
        this.truck.tractorRoot.rotation.set(0, this.truck.yaw, 0);
      } else {
        this.activeLandmarkDeck = null;
      }
    }

    // 6e. M4.2: Diurnal weather, 420m-culled landmarks & NPC micro-interactions (+CVS sliding door!)
    const m4w = this._bootReadyForHeavyCraft || this.m4World ? this.ensureM4World() : null;
    if (m4w) {
      if (m4w.diurnalEnabled) {
        // Re-apply every frame after `session.stepFrame()` so renderPipeline doesn't overwrite dusk/night/golden-hour!
        m4w.applyAtmosphere(this.tunnelBannerZh !== null);
      }
      const wRes = m4w.step({
        dtSec: safeDt,
        advanceClock: false,
        inTunnel: this.tunnelBannerZh !== null,
        playerX: px,
        playerY: this.truck.y,
        playerZ: pz,
        playerYaw: this.truck.yaw,
        speedKmh: speedKmhAudio,
        activeStopId: this.stops[this.activeStopIndex]?.stopId ?? null,
        handoffStage: this.handoffStage,
        npcs: this.npcAgents,
        onLandmarkAudioCue: (cue) => this.audio.playLandmarkAmbientCue(cue),
      });
      const cvsNpc = wRes.npcStates.find((n) => n.stopId.includes("CVS"));
      if (cvsNpc) {
        const cvsVis = this.stopVisuals.get(cvsNpc.stopId);
        cvsVis?.setCvsDoorAperture?.(cvsNpc.cvsDoorAperture01);
      }
    }

    // 6f. M3.2/M5.1 Living streetscape: 9-vehicle lane-aware IDM-lite traffic AI + warm tunnel headlight pool!
    const ls = this._bootReadyForHeavyCraft || this.livingStreetscape ? this.ensureLivingStreetscape() : null;
    if (ls) {
      const m4wNow = this.m4World;
      ls.stepTraffic(safeDt, {
        x: this.truck.x,
        z: this.truck.z,
        speedMps: Math.abs(this.truck.speed),
        isNight: (m4wNow?.lastSample.emissiveAutoFactor ?? 0) >= 0.5,
        curbParking: Math.abs(this.truck.speed) < 0.8 && this.lastParkingAlerts.length > 0,
        hazardOn: this.truck.physics.blinker === "hazard",
      });
      ls.syncTunnelBeam(
        this.tunnelBannerZh !== null && this.truck.physics.lightsOn,
        this.truck.x,
        this.truck.y,
        this.truck.z,
        this.truck.yaw,
      );
      // Show depot yard kit only within 120 m of its depot stop
      for (const node of ls.depotYardNodes) {
        const dx = node.position.x - px;
        const dz = node.position.z - pz;
        node.setEnabled(Math.hypot(dx, dz) <= 120);
      }
    }

    // 6g. M5.1/M5.2 Live ODO Accumulation + Turn-by-Turn Navigation & 1P Moving-Map GPS Canvas + Waypoint Guide!
    if (!this.odoInitialized) {
      this.odoInitialized = true;
      this.lastOdoTickX = this.truck.x;
      this.lastOdoTickZ = this.truck.z;
    } else {
      const stepDistM = Math.hypot(this.truck.x - this.lastOdoTickX, this.truck.z - this.lastOdoTickZ);
      this.lastOdoTickX = this.truck.x;
      this.lastOdoTickZ = this.truck.z;
      if (stepDistM > 0.05 && stepDistM < 80) {
        this.careerSavePayload = {
          ...this.careerSavePayload,
          odometerKm: Number((this.careerSavePayload.odometerKm + stepDistM / 1000).toFixed(3)),
        };
      }
    }
    const gsTick = this.getCanonicalGearState();
    this.m4Cockpit?.atlas.updateCabCluster(
      this.careerSavePayload.odometerKm,
      gsTick.gearCode,
      gsTick.speedKmh,
      this.getActiveFuelPct(),
      this.getM8ReeferDisplayText(),
      Math.max(700, 760 + Math.abs(gsTick.speedKmh) * 34),
    );
    this.navPulseSec += safeDt;
    this.navAccum += safeDt;
    if (this.navAccum >= 0.10 || this.lastNavGuidance === null) {
      this.navAccum = 0;
      const proj = this.projectWorldPoseToNavCoord(this.truck.x, this.truck.z);
      if (proj.edgeId && proj.edgeId !== this.lastNavEdgeId) {
        this.lastNavEdgeId = proj.edgeId;
        this.navOffRouteState = { isOffRoute: false, lateralDeviationM: 0, recalculationCount: this.navOffRouteState.recalculationCount };
      }
      const activeSt = this.stops[this.activeStopIndex];
      const stopIds: string[] = [];
      if (this.activeMissionIdM2 === "M2_TA30_YUCHANG_COLDCHAIN") {
        stopIds.push("ANTONG_JUNCTION", "YUCHANG_TUNNEL_WEST", "YUCHANG_TUNNEL_EAST", "CHENGGONG_HARBOR");
      } else if (this.activeMissionIdM2 === "M2_TA11_COASTAL_WAVE") {
        stopIds.push("HUALIEN_PORT", "FENGBIN_COAST", "DAGANGKOU_COAST", "CHENGGONG_HARBOR");
      } else if (proj.suggestedStopIds && proj.suggestedStopIds.length > 0 && this.activeLandmarkDeck === null) {
        stopIds.push(...proj.suggestedStopIds);
      } else if (activeSt) {
        stopIds.push(activeSt.stopId);
      } else {
        stopIds.push("YULI_ZHONGSHAN");
      }
      const gRaw = computeNavigationGuidance(
        this.navGraph,
        stopIds,
        proj.navXZ,
        speedKmhAudio,
        this.navOffRouteState,
      );
      const unifiedEta = this.computeUnifiedEtaSeconds(gRaw, speedKmhAudio);
      const g = this.m11Active && this.m11StagedZoneId
        ? this.makeM11NavGuidance(this.m11StagedZoneId)
        : this.applyMountainNavGuidanceCopy({ ...gRaw, etaSeconds: unifiedEta }, proj.edgeId, proj.edgeS);
      this.lastNavGuidance = g;
      this.navOffRouteState = g.offRouteState;
      this.m4Cockpit?.atlas.updateLiveGpsMiniMap(g);
      // M6.1: Flush HUD nav pill on the exact same tick as the 3D cab GPS canvas (0 s delta!)
      this.renderHud();
    }
    if (this.m6WorldCraft) {
      this.m6WorldCraft.step(safeDt, this.truck.x, this.truck.z, this.roadworkPhaseOverride);
    }
    if (this.m7Craft) {
      this.m7Craft.step(this.truck.x, this.truck.z);
    }
    if (this.m8Craft) {
      this.m8Craft.step(this.truck.x, this.truck.z, this.tunnelCompliance.inTunnelBore, this.m8ColdChainHudEnabled);
    }
    if (this.m9TyphoonActive) {
      const speedKmhNow = Math.max(0, Math.abs(this.truck.speed) * 3.6);
      this.m9Weather = sampleTyphoonWeather(this.m9Seed, this.m9ElapsedSec);
      this.m9ClosureGraph = evaluateCorridorClosureGraph(this.m9Weather, this.m9ManualOverrides);
      this.m9CrosswindOut = stepCrosswindFromWeather(this.m9Weather, {
        vehicleClass: this.fleetTierToM9Class(),
        cargoFillRatio: 0.85,
        vehicleSpeedKmh: speedKmhNow,
        vehicleHeadingDeg: (this.truck.yaw * 180) / Math.PI,
        dtSec: safeDt,
        bridgeZone: this.m9BridgeZone,
        portalZone: this.m9PortalZone,
        distancePastPortalM: this.m9PortalDistM,
      });
      this.m9WetOut = stepWetHydroplaneTraction({
        state: this.m9WetState,
        dtSec: safeDt,
        rainRateMmPerHr: this.m9Weather.rainRateMmPerHr,
        drainageEfficiency01: 0.55,
        speedKmh: speedKmhNow,
        tireWear01: this.m9TireWear01,
        tirePressureKpa: this.m9TirePressureKpa,
        submergedApronDepthMm: this.m9SubmergedApronMm,
        brakePedal01: this.truck.physics.drivetrain.handbrakeEngaged ? 1 : 0,
        downhillGradePct: Math.max(0, -this.mountainGradePct),
        vehicleMassKg: this.m9CrosswindOut.totalMassKg,
      });
      this.m9WetState = this.m9WetOut.nextState;
      // Apply Havok lateral crosswind impulse + kinematic sway when moving outside the tunnel bore!
      if (!this.tunnelCompliance.inTunnelBore && speedKmhNow > 4 && Math.abs(this.m9CrosswindOut.lateralImpulseNs) > 1) {
        const rx = Math.cos(this.truck.yaw);
        const rz = -Math.sin(this.truck.yaw);
        const physAny = this.truck.physics as unknown as {
          body?: { applyImpulse?: (f: unknown, p: unknown) => void };
        };
        if (physAny.body && typeof physAny.body.applyImpulse === "function") {
          const impVec = new Vector3(
            rx * this.m9CrosswindOut.lateralImpulseNs * 0.25,
            0,
            rz * this.m9CrosswindOut.lateralImpulseNs * 0.25,
          );
          physAny.body.applyImpulse(impVec, this.truck.tractorRoot.position);
        } else {
          // Kinematic lateral drift & subtle steering counter-torque feedback
          const driftM = Math.max(-0.04, Math.min(0.04, this.m9CrosswindOut.lateralAccelMs2 * safeDt * 0.22));
          this.truck.x += rx * driftM;
          this.truck.z += rz * driftM;
          const yawDrift = Math.max(-0.008, Math.min(0.008, (this.m9CrosswindOut.yawTorqueNm / 120000) * safeDt));
          this.truck.yaw += yawDrift;
        }
      }
      if (this.m9Craft) {
        this.m9Craft.step(safeDt, this.truck.x, this.truck.y, this.truck.z, {
          typhoonActive: true,
          inTunnelBore: this.tunnelCompliance.inTunnelBore,
          windSpeedMs: this.m9Weather.gustWindMs,
          windDirRad: (this.m9Weather.windDirectionDeg * Math.PI) / 180,
          rainRateMmPerHr: this.m9Weather.rainRateMmPerHr,
        });
      }
    } else if (this.m9Craft) {
      this.m9Craft.step(safeDt, this.truck.x, this.truck.y, this.truck.z, {
        typhoonActive: false,
        inTunnelBore: this.tunnelCompliance.inTunnelBore,
      });
    }
    this.livingStreetscape?.setExteriorCulledForBore(this.tunnelCompliance.inTunnelBore);
    // M10.2: Step procedural 7-bus WebAudio engine & Taitung Southern Extension 420 m LOD culling
    const m10Persp: ListenerPerspective = this.onFoot.isOnFootOrTransitioning()
      ? "on_foot_open_air"
      : this.perspectiveMode === "cockpit_1p"
        ? "cab_1p_closed"
        : "cab_1p_window_ajar";
    this.m10Audio.setPerspective(m10Persp);
    this.m10Audio.setSceneMode(
      this.lobbyUi.isLobbyVisible()
        ? "lobby_ducked"
        : this.onFoot.isOnFootOrTransitioning()
          ? "on_foot_delivery"
          : "active_drive",
    );
    const liveSpeedKmh = Math.max(0, Math.abs(this.truck.speed) * 3.6);
    const liveRpm = Math.max(700, 760 + liveSpeedKmh * 34);
    const liveGear = liveSpeedKmh < 1 ? 0 : Math.min(5, Math.max(1, Math.ceil(liveSpeedKmh / 18)));
    const isRaining = this.m9TyphoonActive || this.wiperMode !== "off";
    const m10Tel = this.m10Audio.step(
      safeDt,
      {
        tier: this.fleetTierToM10Tier(),
        speedKmh: liveSpeedKmh,
        rpm: liveRpm,
        throttle01: this.truck.physics.drivetrain.handbrakeEngaged ? 0 : Math.min(1, liveSpeedKmh / 68),
        cargoLoad01: 0.65,
        gear: liveGear,
        gradePct: this.mountainGradePct,
        exhaustBrakeRequested: this.mountainGradePct <= -2.5 && liveSpeedKmh > 18,
        tick: 0,
      },
      {
        rainfallMmPerHr: this.m9TyphoonActive ? this.m9Weather.rainRateMmPerHr : isRaining ? 22 : 0,
        wiperCpm: this.wiperMode === "high" ? 72 : this.wiperMode === "low" ? 42 : this.wiperMode === "intermittent" ? 18 : 0,
        wiperPhase01: (performance.now() * 0.001) % 1,
        crosswindN: this.m9TyphoonActive ? Math.abs(this.m9CrosswindOut?.lateralForceN ?? 0) : 0,
        tunnelDepth01: this.m11CaopuTunnelReverbWet > 0 ? this.m11CaopuTunnelReverbWet : this.tunnelCompliance.inTunnelBore ? 0.92 : 0,
        portalProximity01: this.m9PortalZone !== "none" ? 0.85 : 0,
        waterFilmMm: this.m9TyphoonActive ? (this.m9WetOut?.effectiveWaterDepthMm ?? 0) : 0,
        speedKmh: liveSpeedKmh,
        reeferActive: this.activeFleetTier === "TIER_2B_REEFER_DUAL" || this.m8ColdChainHudEnabled,
        compressorLoadKw: this.activeFleetTier === "TIER_2B_REEFER_DUAL" ? 3.2 : 0,
        shorePowerConnected: this.m10ShorePowerConnected,
        tick: 0,
      },
    );
    if (this.m10Active && this.m10DbaSamples.length < 300) {
      this.m10DbaSamples.push({ durationSec: safeDt, cabDba: m10Tel.cabDba });
    }
    this.m10Craft?.step(safeDt, this.truck.x, this.truck.z, this.m10Active);
    this.m11Craft?.step(safeDt, this.truck.x, this.truck.z, this.m11Active);
    // M11.2: Step DualSense / Xbox gamepad haptics & 90s replay ring buffer
    const jointSample =
      this.m11Active && this.m11StagedZoneId === "jinlun_viaduct"
        ? (() => {
            const prevOff = this.m11JinlunDeckOffsetM;
            this.m11JinlunDeckOffsetM = (this.m11JinlunDeckOffsetM + liveSpeedKmh * (1000 / 3600) * safeDt) % 3150;
            return sampleJinlunExpansionJointTraversal(prevOff, this.m11JinlunDeckOffsetM, liveSpeedKmh);
          })()
        : null;
    this.m11Haptics.step({
      inLobby: this.lobbyUi.isLobbyVisible(),
      isPaused: false,
      vehicleTier: this.fleetTierToM11Tier(),
      engineRpm: liveRpm,
      speedKmh: liveSpeedKmh,
      throttle01: this.truck.physics.drivetrain.handbrakeEngaged ? 0 : Math.min(1, liveSpeedKmh / 68),
      brake01: this.truck.physics.drivetrain.handbrakeEngaged ? 0.25 : 0,
      expansionJointImpulse01: jointSample?.hapticImpulse01 ?? 0,
      hydroplaning01: this.m9TyphoonActive ? Math.min(1, Math.max(0, this.m9WetOut?.hydroplaneRatio ?? 0)) : 0,
      crosswindBuffeting01: this.m9TyphoonActive ? Math.min(1, Math.abs(this.m9CrosswindOut?.lateralForceN ?? 0) / 4000) : 0,
      downhillExhaustBrake01: this.mountainGradePct <= -2.5 && liveSpeedKmh > 18 ? 0.65 : 0,
      shorePowerConnected: this.m11ShorePowerConnected || this.m10ShorePowerConnected,
    });
    if (this.m11ReplayPhoto && !this.m11ReplayPhoto.isActive()) {
      this.m11ReplayPhoto.recordFrame(safeDt, {
        positionM: { x: this.truck.x, y: this.truck.y, z: this.truck.z },
        yawRad: this.truck.yaw,
        pitchRad: this.truck.physics.pitch,
        rollRad: this.truck.physics.roll,
        speedKmh: liveSpeedKmh,
        steeringRad: this.truck.physics.steerAngle,
        headlightsOn: this.m11CaopuHeadlightsRequired || this.tunnelCompliance.inTunnelBore,
        zoneId: this.m11StagedZoneId ?? "taimali",
        vehicleTier: this.fleetTierToM11Tier(),
      });
    }
    this.syncM12CareerRuntime(safeDt, liveSpeedKmh);
    this.syncWaypointGuide();

    this.hudThrottleAccum += safeDt;
    if (this.hudThrottleAccum >= 0.12) {
      this.hudThrottleAccum = 0;
      this.renderHud();
    }
  }

  teleportToStop(index: number): SnappedMorningStop {
    this.dismissLobby();
    const idx = Math.max(0, Math.min(this.stops.length - 1, index));
    this.activeStopIndex = idx;
    const st = this.stops[idx]!;
    const bind = STOP_DEPOT_BINDINGS[idx] ?? STOP_DEPOT_BINDINGS[0]!;
    const visYaw = st.roadYawRad + (bind.lateralOffsetM > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
    const wfx = -Math.sin(visYaw);
    const wfz = -Math.cos(visYaw);
    const curX = st.position.x + wfx * 4.2;
    const curZ = st.position.z + wfz * 4.2;
    const apronY = Math.max(
      st.position.y,
      this.world.getGroundHeight(curX, curZ),
      this.world.getGroundHeight(curX + 1.4, curZ),
      this.world.getGroundHeight(curX - 1.4, curZ),
      this.world.getGroundHeight(curX, curZ + 1.4),
      this.world.getGroundHeight(curX, curZ - 1.4),
    );
    const faceYaw = st.roadYawRad;

    this.truck.physics.setPose(curX, curZ, faceYaw, () => apronY, true);
    // M4.0: Zero residual pitch/roll/cab inertia so parked vehicle sits dead-level on stop apron
    this.truck.speed = 0;
    this.truck.physics.speed = 0;
    this.truck.physics.pitch = 0;
    this.truck.physics.roll = 0;
    this.truck.physics.cabPitch = 0;
    this.truck.physics.cabRoll = 0;
    this.truck.physics.cabHeaveY = 0;
    this.truck.pitch = 0;
    this.truck.roll = 0;
    this.truck.x = curX;
    this.truck.y = apronY;
    this.truck.z = curZ;
    this.truck.yaw = faceYaw;
    this.truck.tractorRoot.position.set(curX, apronY + 0.12, curZ);
    this.truck.tractorRoot.rotation.set(0, faceYaw, 0);
    this.truck.physics.drivetrain.handbrakeEngaged = true;

    this.onFoot.forceInCab({ x: curX, y: apronY, z: curZ }, faceYaw);
    this.world.ensureLoadedAround(curX, curZ);
    for (const [id, vis] of this.stopVisuals.entries()) {
      vis.root.setEnabled(id === st.stopId);
    }
    this.renderHud();
    return st;
  }

  setParodyBrand(brandId: ParodyBrandId): void {
    this.truck.setParodyBrand(brandId);
    const fv = this.fleetVisuals;
    if (fv && (this.activeFleetTier === "TIER_2A_BOX_3T5" || this.activeFleetTier === "TIER_2B_REEFER_DUAL")) {
      const m2Brand: SafeParodyBrandId = brandId === "jupi_mall" ? "jupi_smartbox" : brandId === "eight_twelve" ? "mart_8_12" : "lynx_home";
      fv.setFleetLivery(m2Brand, this.activeFleetTier === "TIER_2B_REEFER_DUAL", this.reeferState.frozen.tempC, this.reeferState.chilled.tempC);
    }
    this.renderHud();
  }

  measureWheelGroundPenetrationMeters(tierOverride?: FleetVehicleTier): number {
    const tier = tierOverride ?? this.activeFleetTier;
    this.truck.tractorRoot.computeWorldMatrix(true);
    const prefix =
      tier === "TIER_0_SCOOTER_125"
        ? "sc0_wheel_"
        : tier === "TIER_2A_BOX_3T5"
          ? "t2_wheel_TIER_2A_BOX_3T5_"
          : tier === "TIER_2B_REEFER_DUAL"
            ? "t2_wheel_TIER_2B_REEFER_DUAL_"
            : "cv_wheel_";
    const wheelMeshes = this.scene.meshes.filter((m) => m.name.startsWith(prefix));
    if (wheelMeshes.length === 0) return 0;
    const tireR = TIER_WHEEL_RADIUS_M[tier];
    let maxPen = 0;
    for (const wm of wheelMeshes) {
      wm.computeWorldMatrix(true);
      const center = wm.getAbsolutePosition();
      const surfY = this.getSurfaceHeightAt(center.x, center.z);
      const pen = Math.max(0, surfY - (center.y - tireR));
      if (pen > maxPen) maxPen = pen;
    }
    return Number(maxPen.toFixed(4));
  }

  getActiveLockerDoorAngleRad(): number {
    const active = this.stops[this.activeStopIndex];
    const vis = active ? this.stopVisuals.get(active.stopId) : undefined;
    if (vis?.lockerDoorPivot) return vis.lockerDoorPivot.rotation.y;
    for (const v of this.stopVisuals.values()) {
      if (v.lockerDoorPivot) return v.lockerDoorPivot.rotation.y;
    }
    return 0;
  }

  renderHud(): void {
    const brand = getParodyBrandById(this.truck.activeParodyBrand);
    const carry = this.onFoot.getCarryState();
    const carryLabelZh =
      this.onFoot.state.phase === "in_cab"
        ? "雙手空著 (包裹已入艙)"
        : this.onFoot.pushingTrolley
          ? "推拉折疊手推車"
          : carry.heldParcels.length > 0
            ? carry.encumbrance.mode === "two_hand"
              ? `雙手搬運 ${carry.encumbrance.totalWeightKg.toFixed(1)} kg (鎖PDA)`
              : `單手搬運 ${carry.encumbrance.totalWeightKg.toFixed(1)} kg`
            : "雙手空著 (PDA 可用)";
    const gs = this.getCanonicalGearState();
    const speedKmh = gs.speedKmh;
    const gearLabel = gs.gearLabel;
    const activeFuelPct = this.getActiveFuelPct();
    const isPitStop = this.isAtEastOilPitStop();
    const reeferTempText = this.getM8ReeferDisplayText();
    this.m4Cockpit?.atlas.updateCabCluster(
      this.careerSavePayload.odometerKm,
      gs.gearCode,
      speedKmh,
      activeFuelPct,
      reeferTempText,
    );

    const blk = this.truck.physics.blinker;
    const modalOpen = this.settlement !== null || this.settlementOverride !== null;
    this.hud.render({
      activeStopIndex: this.activeStopIndex,
      completedStopIds: this.completedStopIds,
      stops: this.customHudStops ?? this.stops,
      parkingAlerts: this.lastParkingAlerts,
      hazardFlashersOn: blk === "hazard",
      leftBlinkOn: blk === "left",
      rightBlinkOn: blk === "right",
      blinkerFlashOn: this.truck.physics.blinkerFlashOn,
      speedKmh,
      phase: this.onFoot.state.phase,
      staminaPct: this.onFoot.state.staminaPct,
      carryLabelZh,
      pdaVisible: true,
      pdaRaised: this.pdaRaised,
      pdaScanProgress01: this.pdaScanner.completedScanIds.length > 0 ? 1 : this.pdaScanner.alignedHoldSec / 0.3,
      pdaStatusZh: this.pdaStatusZh,
      codVisible: this.codVisible,
      codDueNtd: this.codDueNtd,
      codPouch: this.codPouch,
      photoProofVerified: this.photoProofVerified,
      primaryPromptE: modalOpen ? null : this.onFoot.primaryPromptE,
      cabPromptF: modalOpen ? null : this.onFoot.cabPromptF,
      vanDoorsOpen: {
        right: this.truck.cargoBay.doors.curbside_right_sliding.openRatio01,
        left: this.truck.cargoBay.doors.street_left_sliding.openRatio01,
        rear: this.truck.cargoBay.doors.rear_tailgate.openRatio01,
      },
      coldBoxTempC: this.truck.cargoBay.coldBox.internalTempC,
      hasInsulatedColdTote: false,
      activeFleetTier: this.activeFleetTier,
      reeferFrozenTempC: this.m8ColdChainHudEnabled ? this.m8ThermalState.frozen.coreTempC : this.reeferState.frozen.tempC,
      reeferChilledTempC: this.m8ColdChainHudEnabled ? this.m8ThermalState.chilled.coreTempC : this.reeferState.chilled.tempC,
      tailLiftStateLabelZh: this.tailLiftStatus.state,
      throttleLockedByTailLift: this.truck.throttleLockedByTailLift,
      rollCageHazardZh: this.rollCageHazardZh,
      scooterWindAlertZh: this.scooterWindAlertZh,
      overflowPromptZh: this.overflowPromptZh,
      detourBannerZh: this.detourBannerZh,
      tunnelBannerZh: this.tunnelBannerZh,
      missionTitleZh: this.missionTitleZh,
      trolleyDeployed: this.truck.cargoBay.trolley.transitionProgress01 > 0.5,
      brandLabelZh: brand.zhName.split(" / ")[0]!,
      consignorLabelZh: this.m9TyphoonActive && this.m9ActiveWaveId
        ? (getReliefWaveById(this.m9ActiveWaveId)?.sponsorBrand ?? null)
        : this.m10Active && this.m10WaveId
          ? getSouthernMissionWave(this.m10WaveId).consignorZh
          : null,
      gearLabel,
      settlement: this.settlement,
      settlementOverride: this.settlementOverride,
      activeDepotIdsCount: this.m11Active ? (this.customHudStops?.length ?? 6) : getActiveEastTaiwanDepots().length,
      manifestCollapsed: this.manifestCollapsed,
      debugPillsVisible: this.hudDebugPillsVisible,
      careerCrosswindBannerZh: this.careerCrosswindBannerZh,
      careerWorkflowCardZh: this.careerWorkflowCardZh,
      gamepadGlyphs: this.showGamepadGlyphsHud || this.gamepadBridge.isConnected() ? this.gamepadBridge.getGlyphs() : null,
      cameraPerspectiveLabel: this.perspectiveMode === "cockpit_1p" ? "1P" : "3P",
      wiperModeLabel: this.wiperMode,
      navGuidance: this.m11Active && this.m11StagedZoneId
        ? (() => {
            const g = this.makeM11NavGuidance(this.m11StagedZoneId!);
            return {
              highwayZh: "台9線南迴公路",
              nextManeuverDistanceM: g.nextManeuverDistanceM,
              distanceRemainingM: g.distanceRemainingM,
              instructionZh: g.instructionZh,
              etaSeconds: g.etaSeconds,
              isOffRoute: false,
              lateralDeviationM: 0,
              tunnelRuleBannerZh: g.tunnelRuleBannerZh,
            };
          })()
        : this.m10Active && this.m10StagedZoneId
        ? (() => {
            const NAV_MAP: Readonly<Record<SouthernLandmarkZoneId, { hwy: string; ins: string }>> = {
              guanshan: { hwy: "台9線 關山段", ins: "關山順興營業所" },
              luye_highland: { hwy: "東33線 鹿野高台", ins: "茶園高台代收亭" },
              taitung_city_south_hub: { hwy: "台9線 台東市南向聚落", ins: "中興轉運・傳廣智取" },
              fugang_harbor: { hwy: "台11線 富岡漁港碼頭", ins: "綠島・蘭嶼冷鏈船席" },
            };
            const m = NAV_MAP[this.m10StagedZoneId];
            return {
              highwayZh: m.hwy,
              nextManeuverDistanceM: 0,
              distanceRemainingM: 0,
              instructionZh: m.ins,
              etaSeconds: 0,
              isOffRoute: false,
              lateralDeviationM: 0,
              tunnelRuleBannerZh: null,
            };
          })()
        : this.lastNavGuidance
        ? {
            highwayZh: this.lastNavGuidance.activeHighway,
            nextManeuverDistanceM: this.lastNavGuidance.nextManeuverDistanceM,
            distanceRemainingM: this.lastNavGuidance.distanceRemainingM,
            instructionZh: this.lastNavGuidance.instructionZh,
            etaSeconds: this.lastNavGuidance.etaSeconds,
            isOffRoute: this.lastNavGuidance.isOffRoute,
            lateralDeviationM: this.lastNavGuidance.lateralDeviationM,
            tunnelRuleBannerZh: this.lastNavGuidance.tunnelRuleBannerZh,
          }
        : null,
      careerPersistenceSummary: {
        odometerKm: this.careerSavePayload.odometerKm,
        walletNtd: this.careerSavePayload.walletNtd,
        completedShiftCount: this.careerSavePayload.completedShiftCount,
        unlockedCount: this.careerSavePayload.unlockedVehicleTiers.length,
        storageKey: CAREER_STORAGE_KEY,
        autoSaved: true,
      },
      cargoIntegrityPct: this.cargoIntegrityPct,
      b2cExceptionLabelZh: this.b2cExceptionLabelZh,
      speedcamBannerZh: this.speedcamBannerZh,
      roadworkBannerZh: this.roadworkBannerZh,
      mountainTelemetry: this.mountainTelemetryActive
        ? {
            corridorLabelZh: this.mountainCorridorLabelZh,
            gradePct: (isPitStop || this.onFoot.isOnFoot() || this.m8ActiveWaveId !== null) && gs.isParked ? 0.0 : this.mountainGradePct,
            brakeTempC: this.brakeTempC,
            engineBrakeGear: this.engineBrakeGear,
            gearLabel: gs.gearCode,
            gearNumber: gs.gearNumber,
            isParked: gs.isParked,
            isPitStop: isPitStop || (this.onFoot.isOnFoot() && gs.isParked),
            thermalAlertLevel: this.lastMountainGradeStep?.thermalAlertLevel ?? "NOMINAL",
            fuelPct: activeFuelPct,
            tunnelBadgeZh:
              this.tunnelCompliance.inPrePortalZone || this.tunnelCompliance.inTunnelBore
                ? `玉長隧道 · ${this.tunnelCompliance.badgeState}`
                : null,
          }
        : null,
      coldChainPill: this.m8ColdChainHudEnabled
        ? (() => {
            const anyOpen = this.m8DoorIngress.rearDoorOpen || this.m8DoorIngress.sideDoorOpen;
            const m10Shore = this.m10Active && this.m10ShorePowerConnected;
            const m11Shore = this.m11Active && this.m11ShorePowerConnected;
            const m8Shore = isPitStop && gs.isParked && this.m8ShorePowerActive;
            const worst =
              this.m8ThermalState.frozen.stage === "spoiled" || this.m8ThermalState.chilled.stage === "spoiled"
                ? "spoiled"
                : this.m8ThermalState.frozen.stage === "critical" || this.m8ThermalState.chilled.stage === "critical"
                  ? "critical"
                  : this.m8ThermalState.frozen.stage === "warn" || this.m8ThermalState.chilled.stage === "warn"
                    ? "warn"
                    : "nominal";
            return {
              dualZoneTempText: formatDualZoneHudTempText(
                this.m8ThermalState.frozen.coreTempC,
                this.m8ThermalState.chilled.coreTempC,
              ),
              reeferMode: this.m8ThermalState.reeferMode,
              worstStage: worst,
              compressorFuelText: m10Shore || m11Shore
                ? "220V 岸電預冷 · 0.00 L/h"
                : m8Shore
                  ? "岸電供電 0.00 L/h"
                  : `+${this.m8LastParasiticLoad.extraFuelLph.toFixed(2)} L/h`,
              doorOpenSec: this.m8DoorIngress.continuousOpenSec,
              timerBand: this.m8DoorIngress.timerBand,
              anyDoorOpen: anyOpen,
              doorAlarmActive: this.m8DoorIngress.latchForgotOpenAlarm,
              pvcCurtainFitted: this.m8DoorIngress.pvcStripCurtainFitted,
              chilledTempC: this.m8ThermalState.chilled.coreTempC,
              frozenTempC: this.m8ThermalState.frozen.coreTempC,
            };
          })()
        : null,
      typhoonPill: this.m9TyphoonActive
        ? (() => {
            const phaseZh =
              this.m9Weather.phase === "outer_rainband"
                ? "外圍環流"
                : this.m9Weather.phase === "landfall_warning"
                  ? "陸上警報"
                  : this.m9Weather.phase === "peak_squall"
                    ? "眼牆強陣風"
                    : "過後轉弱";
            const detourBannerZh =
              this.m9DetourPlan && this.m9DetourPlan.status !== "on_route"
                ? "預警性封閉 · 改道台30線"
                : this.m9ClosureGraph.edges.some((e) => e.status === "single_lane_alternating")
                  ? "單線雙向管制"
                  : null;
            return {
              alertLabelZh: "海上陸上颱風警報",
              phaseLabelZh: phaseZh,
              gustBeaufort: this.m9Weather.gustBeaufort,
              gustWindMs: this.m9Weather.gustWindMs,
              rainRateMmPerHr: this.m9Weather.rainRateMmPerHr,
              crosswindForceN: this.m9CrosswindOut?.lateralForceN ?? 0,
              portalShearSpike: Boolean(this.m9CrosswindOut?.portalShearSpikeActive),
              hydroplaneActive: Boolean(this.m9WetOut?.isHydroplaning),
              lateralMu: this.m9WetOut?.lateralMu ?? 0.88,
              waterFilmDepthMm: this.m9WetOut?.effectiveWaterDepthMm ?? 0,
              detourBannerZh,
              t0Locked: this.m9Weather.gustBeaufort > 7,
              gateCountdownSec: this.m9GateCountdownSec,
              slaGraceSec: this.m9GateSlaGraceSec,
            };
          })()
        : null,
      audioPill: this.m10AudioPillEnabled
        ? (() => {
            const st = this.m10Audio.getState();
            const CUE_SHORT_ZH: Readonly<Record<FoleyCueId, string>> = {
              pda_scan: "條碼掃描成功",
              pda_error: "掃描異常",
              blinker_tick: "方向燈繼電",
              wiper_sweep: "雨刷膠條刮水",
              door_open: "車門開啟",
              door_close: "車門閉合",
              locker_clunk: "開櫃解鎖",
              cod_chime: "貨款收訖",
              footstep_asphalt: "柏油步伐",
              footstep_gravel: "茶園碎石",
              handtruck_roll: "手推車滾輪",
              brake_squeal: "煞車高頻",
              typhoon_gust: "強陣風呼嘯",
              shore_power_plug: "220V 岸電接合",
            };
            const cueZh = st.lastCueId ? CUE_SHORT_ZH[st.lastCueId] : null;
            return {
              cabDba: st.telemetry.cabDba,
              lowpassCutoffHz: st.telemetry.lowpassCutoffHz,
              activeCueLabelZh: cueZh,
              masterMuted: st.settings.masterMuted,
              activeVoiceCount: st.telemetry.activeVoiceCount,
            };
          })()
        : null,
      hapticsPill:
        this.m11HapticsPillEnabled && !this.m11ReplayPhoto?.isActive()
          ? (() => {
              const ht = this.m11Haptics.getTelemetry();
              return {
                activeHapticReasonZh: ht.activeHapticReasonZh,
                strongMagnitude: ht.strongMagnitude,
                weakMagnitude: ht.weakMagnitude,
                profileId: ht.profileId,
                isSilent: ht.isSilent,
                rumbleEvents: ht.rumbleEvents,
              };
            })()
          : null,
      photoReplayActive: Boolean(this.m11ReplayPhoto?.isActive()),
      careerContractBoard: this.careerContractBoardVisible
        ? (() => {
            const dep = EAST_TAIWAN_DEPOTS[this.careerDepotPreviewId];
            const veh = getActiveVehicle(this.careerState);
            const preTrip = evaluatePreTripCheck(veh);
            const offers = generateContractOffers(
              this.careerState.worldSeed,
              {
                dayIndex: this.careerState.calendar.dayIndex,
                driverRank: this.careerState.driverRank,
                coldChainCertified: this.careerState.coldChainCertified,
                activeVehicleTier: veh.tier,
                reputations: this.careerState.carrierReputations,
              },
              dep.depotId,
              3,
            );
            return {
              titleZh: `📋 ${dep.nameZhTw} · 派單佈告欄`,
              subtitleZh: `${DRIVER_RANK_TITLES_ZHTW[this.careerState.driverRank]} · 7 座花東營業所連線`,
              bankrollZh: formatNtdZhTw(this.careerState.bankrollNtd),
              preTripZh: preTrip.roadworthy
                ? `出車前檢點 ✓ 胎況 ${Math.round(veh.tireHealth01 * 100)}% · 煞車 ${Math.round(veh.brakeHealth01 * 100)}% · ${veh.plateNumber}`
                : `出車前檢點 ⚠ 需駐場保養`,
              contracts: offers.slice(0, 3).map((o) => ({
                titleZh: `${M3_PARODY_BRAND_META[o.carrierId].labelZhTw} · ${EAST_TAIWAN_DEPOTS[o.destinationDepotId].nameZhTw}`,
                metaZh: `${o.stopCount} 站 · ${o.estimatedTotalWeightKg} kg · ${o.requiredSlaTier}`,
                payZh: formatNtdZhTw(o.basePayoutNtd + o.slaBonusNtd),
                badgeZh: o.kind.replace(/_/g, " "),
              })),
            };
          })()
        : null,
    });
  }

  private ensureWaypointGuide(): void {
    if (this.waypointChevronMesh && this.waypointRingMesh) return;
    // Reuse sharedGlowMat (+0 new materials so M2's strict <=74m budget stays intact!).
    const mat = this.stopKits.sharedGlowMat;
    this.waypointGuideMat = mat;

    // Crisp V-shaped chevron guide arrow (merged from 2 angled strips, 1 draw!)
    const barL = MeshBuilder.CreateBox("m5_chevL", { width: 0.34, height: 0.04, depth: 1.55 }, this.scene);
    barL.position.set(-0.48, 0, 0);
    barL.rotation.y = 0.62;
    const barR = MeshBuilder.CreateBox("m5_chevR", { width: 0.34, height: 0.04, depth: 1.55 }, this.scene);
    barR.position.set(0.48, 0, 0);
    barR.rotation.y = -0.62;
    const chevron = Mesh.MergeMeshes([barL, barR], true, true, undefined, false, false)!;
    chevron.name = "m5_waypointChevron";
    chevron.material = mat;
    chevron.isPickable = false;
    chevron.setEnabled(false);
    this.waypointChevronMesh = chevron;

    const ring = MeshBuilder.CreateTorus("m5_waypointRing", { diameter: 3.4, thickness: 0.14, tessellation: 24 }, this.scene);
    ring.material = mat;
    ring.isPickable = false;
    ring.setEnabled(false);
    this.waypointRingMesh = ring;
  }

  private syncWaypointGuide(): void {
    const activeSt = this.stops[this.activeStopIndex];
    const modalOpen = this.settlement !== null || this.settlementOverride !== null;
    // M5.4: Hide grounded road curb waypoint ring/chevron whenever on-foot inside an indoor locker/shop stop!
    if (!activeSt || modalOpen || this.activeLandmarkDeck !== null || this.onFoot.isOnFootOrTransitioning()) {
      this.waypointChevronMesh?.setEnabled(false);
      this.waypointRingMesh?.setEnabled(false);
      return;
    }
    const dist = Math.hypot(activeSt.position.x - this.truck.x, activeSt.position.z - this.truck.z);
    if (dist > 280 || dist < 1.5) {
      this.waypointChevronMesh?.setEnabled(false);
      this.waypointRingMesh?.setEnabled(false);
      return;
    }
    this.ensureWaypointGuide();
    const bob = Math.sin(this.navPulseSec * 3.2) * 0.04;
    if (this.waypointRingMesh) {
      this.waypointRingMesh.setEnabled(true);
      this.waypointRingMesh.position.set(activeSt.position.x, activeSt.position.y + 0.08 + bob * 0.5, activeSt.position.z);
    }
    if (this.waypointChevronMesh) {
      const ang = Math.atan2(activeSt.position.x - this.truck.x, activeSt.position.z - this.truck.z);
      const ahead = Math.min(dist * 0.5, 10.5);
      this.waypointChevronMesh.setEnabled(true);
      this.waypointChevronMesh.position.set(
        this.truck.x + Math.sin(ang) * ahead,
        this.truck.y + 0.10 + bob,
        this.truck.z + Math.cos(ang) * ahead,
      );
      this.waypointChevronMesh.rotation.y = ang;
    }
  }

  private ensureMataanBarrier(): MataanBarrierProp | null {
    if (this.mataanBarrier) return this.mataanBarrier;
    const cv = this.truck.compactVan;
    if (!cv?.materials[1]) return null;
    this.mataanBarrier = buildMataanBarrierProp(this.scene, cv.materials[1]);
    return this.mataanBarrier;
  }

  /** M5.0: Sync top-left manifest header & active stop rows cleanly to a landmark or CVS showcase zone. */
  syncManifestToZone(zoneId: LandmarkZoneId | "cvs_guangfu"): void {
    if (zoneId === "chishang_paddies") {
      this.missionTitleZh = "台9 縱谷池上稻浪農產專線";
      this.customHudStops = [
        { stopId: "LM-CS-01", townZh: "池上", nameZh: "池上稻浪・奉茶樹農產集貨點" },
        { stopId: "LM-CS-02", townZh: "池上", nameZh: "池上復興農會穀倉營業所" },
        { stopId: "LM-CS-03", townZh: "關山", nameZh: "關山台9線米倉轉運站" },
      ];
      this.activeStopIndex = 0;
    } else if (zoneId === "chenggong_harbor") {
      this.missionTitleZh = "台11 成功漁港鮮魚冷鏈專線";
      this.customHudStops = [
        { stopId: "LM-CG-01", townZh: "成功", nameZh: "成功漁港鏢旗魚拍賣低溫場 (-18°C)" },
        { stopId: "LM-CG-02", townZh: "成功", nameZh: "成功台11線水產冷鏈營業所" },
        { stopId: "LM-CG-03", townZh: "東河", nameZh: "東河橋北端冷藏便利通" },
      ];
      this.activeStopIndex = 0;
    } else if (zoneId === "hualien_port") {
      this.missionTitleZh = "花蓮港碼頭貨櫃聯運調度";
      this.customHudStops = [
        { stopId: "LM-HP-01", townZh: "花蓮", nameZh: "花蓮港貨櫃碼頭・紅燈塔" },
        { stopId: "LM-HP-02", townZh: "花蓮", nameZh: "美崙海鷗航運 GULL 調度站" },
        { stopId: "LM-HP-03", townZh: "花蓮", nameZh: "花蓮山貓聯合營業所" },
      ];
      this.activeStopIndex = 0;
    } else if (zoneId === "cvs_guangfu") {
      this.customHudStops = null;
      this.missionTitleZh = "晨間掃街路線";
      const cvsIdx = this.stops.findIndex((s) => s.archetype === "cvs");
      if (cvsIdx >= 0) {
        this.activeStopIndex = cvsIdx;
      }
    }
    this.renderHud();
  }

  activateMissionM2(missionId: EastTaiwanMissionIdM2, seed = 20261222): EastTaiwanMissionPlanM2 {
    this.dismissLobby();
    const plan = generateEastTaiwanMissionM2(missionId, seed);
    this.activeMissionIdM2 = missionId;
    this.activeMissionPlanM2 = plan;
    this.missionTitleZh = plan.titleZhTw;
    this.customHudStops = plan.stops.map((st) => ({
      stopId: st.stopId,
      townZh: st.townZhTw,
      nameZh: st.stopNameZhTw,
    }));
    this.activeStopIndex = 0;
    this.completedStopIds = [];
    this.overflowPromptZh = null;
    this.detourBannerZh = null;
    this.tunnelBannerZh = null;
    // M3.0: Reset stale PDA exception strings on mission transitions!
    this.pdaStatusZh = "待命";
    this.ensureMataanBarrier()?.setVisible(false);

    if (missionId === "M2_TA30_YUCHANG_COLDCHAIN") {
      this.setFleetTier("TIER_2B_REEFER_DUAL");
      this.reeferState = createInitialDualZoneReeferState({
        initialFrozenTempC: -18.0,
        initialChilledTempC: 3.5,
      });
      this.activeRoadGradePct = 7.2;
      this.surfaceCondition = "dry";
      this.crosswindSpeedKmh = 0;
    } else if (missionId === "M2_TA11_COASTAL_WAVE") {
      this.surfaceCondition = "sea_spray";
      this.crosswindSpeedKmh = 42;
      this.activeRoadGradePct = 3.2;
    } else if (missionId === "M2_DOUBLE11_LOCKER_OVERFLOW") {
      this.setFleetTier("TIER_1_COMPACT_VAN");
      this.surfaceCondition = "dry";
      this.crosswindSpeedKmh = 0;
      this.activeRoadGradePct = 0.5;
    } else if (missionId === "M2_MATAAN_WASHOUT_DETOUR") {
      this.setFleetTier("TIER_1_COMPACT_VAN");
      this.surfaceCondition = "wet";
      this.crosswindSpeedKmh = 18;
      this.activeRoadGradePct = 1.8;
    }
    this.renderHud();
    return plan;
  }

  triggerDouble11OverflowDemo() {
    if (!this.activeMissionPlanM2 || this.activeMissionIdM2 !== "M2_DOUBLE11_LOCKER_OVERFLOW") {
      this.activateMissionM2("M2_DOUBLE11_LOCKER_OVERFLOW");
    }
    const plan = this.activeMissionPlanM2!;
    const bank = plan.lockerBanks[0];
    if (!bank) return null;
    const sampleParcel = plan.parcels[0];
    const res = resolveDouble11LockerPlacement(
      bank,
      sampleParcel?.trackingId ?? "D11-001",
      "S",
      true,
    );
    this.overflowPromptZh = `雙11爆櫃處理：${res.pdaStatusZhTw}`;
    this.pdaStatusZh = "格位升等 / 轉超商";
    this.renderHud();
    return res;
  }

  triggerMataanWashout() {
    if (!this.activeMissionPlanM2 || this.activeMissionIdM2 !== "M2_MATAAN_WASHOUT_DETOUR") {
      this.activateMissionM2("M2_MATAAN_WASHOUT_DETOUR");
    }
    const res = injectMataanBridgeWashout(this.activeMissionPlanM2!);
    this.activeMissionPlanM2 = res.updatedMission;
    this.detourBannerZh = "⚠ 馬太鞍溪橋封閉 · 改道 193縣道 / 光豐 · SLA +07:00";

    // Place flood-barrier & warning signage cleanly on 台9 south of 光復 (ZERO DTM/road-prism edits!)
    const edge = this.world.graph.getEdge("e_ta9_guangfu_ruisui");
    if (edge) {
      const pt = this.world.graph.sampleEdgeAtS(edge, Math.min(edge.length, 48));
      const yaw = Math.atan2(pt.tx, pt.tz);
      const barrier = this.ensureMataanBarrier();
      if (barrier) {
        barrier.placeAt(pt.x, pt.y, pt.z, yaw);
        barrier.setVisible(true);
      }
      this.world.ensureLoadedAround(pt.x, pt.z);
    }
    this.renderHud();
    return res;
  }

  evaluateTunnelCheck(insideTunnel: boolean, speedKmh: number, headlightsOn: boolean, changedLane = false) {
    const verdict = evaluateYuchangTunnelCompliance({
      insideTunnel,
      speedKmh,
      headlightsOn,
      changedLaneInTunnel: changedLane,
    });
    this.tunnelBannerZh = insideTunnel
      ? `台30 玉長隧道 (<=50 km/h · 開燈 · 禁變換車道)｜${verdict.compliant ? "合規 ✓" : verdict.hudWarningZhTw}`
      : null;
    if (insideTunnel && headlightsOn) {
      // M3.0/M3.2: Light active red rear tail/marker lamps + subtle tunnel headlight ground cone!
      this.truck.physics.lightsOn = true;
      this.truck.setHeadlightEnvironment(0.85, true);
      this.truck.updateLightsAndSignals(0);
      this.ensureLivingStreetscape()?.syncTunnelBeam(true, this.truck.x, this.truck.y, this.truck.z, this.truck.yaw);
    } else {
      this.ensureLivingStreetscape()?.syncTunnelBeam(false, 0, 0, 0, 0);
    }
    this.renderHud();
    return verdict;
  }

  testDetourRoughFragility(speedKmh: number, latG: number) {
    const parcels = this.activeMissionPlanM2?.parcels ?? [];
    return evaluateDetourRoughSurfaceFragility(parcels, {
      speedKmh,
      corneringLateralG: latG,
      surfaceRoughness01: 0.72,
      surface: "wet",
      dtSec: 2.0,
    });
  }

  showFleetSettlementM2(): FleetShiftSettlementReport {
    this.onFoot.heldParcels = [];
    this.onFoot.pushingTrolley = false;
    this.onFoot.primaryPromptE = null;
    this.onFoot.cabPromptF = null;
    this.onFoot.syncVisualPose();
    this.codVisible = false;
    this.settlement = null;

    const plan = this.activeMissionPlanM2 ?? this.activateMissionM2("M2_TA30_YUCHANG_COLDCHAIN");
    this.completedStopIds = plan.stops.map((s) => s.stopId);

    const outcomes = plan.parcels.map((p, idx) => ({
      trackingId: p.trackingId,
      townZhTw: idx % 2 === 0 ? "成功鎮" : "玉里鎮",
      category: p.tempTier !== "ambient" ? ("cold_chain" as const) : ("standard_home" as const),
      tempTier: p.tempTier,
      delivered: true,
      arrivalSec: 3600,
      baseSlaDeadlineSec: 4200,
      moisturePct: 0,
      integrityPct: 98,
      affectedByBridgeDetour: this.activeMissionIdM2 === "M2_MATAAN_WASHOUT_DETOUR",
    }));

    const report = calculateFleetShiftSettlement({
      missionTitleZhTw: plan.titleZhTw,
      parcelOutcomes: outcomes,
      parkingFinesNtd: [],
      codExpectedTotalNtd: 0,
      codActualCountedNtd: 0,
      reeferFinalState: this.reeferState,
      rollCageDockTransfers: [
        { cageId: "RC-01", parcelCount: 8, turnaroundSec: 85, completedCleanly: true },
        { cageId: "RC-02", parcelCount: 6, turnaroundSec: 110, completedCleanly: true },
      ],
      rollCageRunawayIncidents: 0,
      bridgeWashoutDetourActive: this.activeMissionIdM2 === "M2_MATAAN_WASHOUT_DETOUR",
      bridgeWashoutGraceSec: 420,
    });
    this.lastFleetSettlementM2 = report;
    const fmt = (n: number) => CourierManager.NT_FMT.format(Math.round(n));
    this.settlementOverride = {
      titleZh: "班次結算單（M2 機隊）",
      subtitleZh: `${plan.titleZhTw}（${plan.stops.length}/${plan.stops.length} 站點已完成）`,
      starsAvg: report.corridorStarRating,
      lines: [
        { labelZh: `件數基本報酬（${report.slaOnTimeCount}/${report.slaApplicableCount} 準時 SLA）`, valueZh: `NT$ ${fmt(report.basePiecePayNtd)}` },
        { labelZh: "準時 SLA 加成 (+20%)", valueZh: `+ NT$ ${fmt(report.slaComplianceBonusNtd)}`, color: "#1b7a57" },
        { labelZh: "物流籠車快速月台週轉獎金", valueZh: `+ NT$ ${fmt(report.rollCageTurnaroundBonusNtd)}`, color: "#1b7a57" },
        ...(report.bridgeDetourStipendNtd > 0
          ? [{ labelZh: "馬太鞍改道 193縣道 防災津貼", valueZh: `+ NT$ ${fmt(report.bridgeDetourStipendNtd)}`, color: "#0369a1" }]
          : []),
        { labelZh: `雙溫冷鏈失溫理賠（${report.worstColdChainStage}）`, valueZh: `- NT$ ${fmt(report.coldChainExcursionClaimNtd)}`, color: report.coldChainExcursionClaimNtd > 0 ? "#b83227" : "#1b7a57" },
        { labelZh: "路邊違停／濕損壓損扣除", valueZh: `- NT$ ${fmt(report.trafficAndParkingDeductionNtd + report.wetAndFragileClaimDeductionNtd)}`, color: "#1b7a57" },
      ],
      netPayoutNtd: report.netPayoutNtd,
    };
    this.renderHud();
    this.persistCareerDelta({
      drivenDistanceKm: 18.4,
      netPayoutNtd: report.netPayoutNtd,
      depotId: this.careerSavePayload.activeDepotId,
      reputationDelta: 4,
      activeVehicleTier: this.activeFleetTier,
      unlockVehicleTiers: ["TIER_2A_BOX_3T5"],
      markOnboardingCompleted: true,
    });
    return report;
  }


  private fleetTierToM12Tier(): VehicleTierId {
    if (this.activeFleetTier === "TIER_0_SCOOTER_125") return "T0";
    if (this.activeFleetTier === "TIER_2A_BOX_3T5") return "T2A";
    if (this.activeFleetTier === "TIER_2B_REEFER_DUAL") return "T2B";
    return "T1";
  }

  private resolveM12Weather(): WeatherRegimeId {
    if (this.m9TyphoonActive) return "typhoon";
    return this.surfaceCondition === "dry" ? "dry" : "wet";
  }

  private resolveM12PayloadRatio(): number {
    const ov = this.truck.activeFleetTierOverride;
    const spec = FLEET_VEHICLE_SPECS[this.activeFleetTier];
    if (ov && spec && spec.maxPayloadKg > 0) {
      const ratio = (ov.totalMassKg - spec.curbMassKg) / spec.maxPayloadKg;
      return Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0.45));
    }
    return 0.45;
  }

  private mapM12Maneuver(kind: string): "straight" | "slight_left" | "slight_right" | "hairpin_right" | "hairpin_left" | "reverse_bay" {
    if (kind.includes("reverse")) return "reverse_bay";
    if (kind.includes("u_turn") || kind.includes("hairpin")) return "hairpin_right";
    if (kind.includes("left")) return "slight_left";
    if (kind.includes("right")) return "slight_right";
    return "straight";
  }

  private mapM12CarrierName(): DispatchClipboardSummary["carrierParodyName"] {
    switch (this.truck.activeParodyBrand) {
      case "jupi_mall": return "橘皮智取店";
      case "gull_way": return "台灣海鷗通";
      case "formosa_post": return "東華郵務";
      case "tung_jung": return "東榮貨運";
      default: return "山貓宅急送";
    }
  }

  private syncM12CareerRuntime(safeDt: number, liveSpeedKmh: number): void {
    const tier = this.fleetTierToM12Tier();
    const weather = this.resolveM12Weather();
    const payloadRatio = this.resolveM12PayloadRatio();
    const scenarioKey = `${tier}|${weather}|${payloadRatio.toFixed(2)}`;
    if (scenarioKey !== this.m12ScenarioKey) {
      this.m12ScenarioKey = scenarioKey;
      this.m12Bridge.configureVehicleScenario(tier, payloadRatio, weather);
      this.m12Telemetry.setScenario({ activeTier: tier, payloadRatio, weather });
    }
    const is1p = this.perspectiveMode === "cockpit_1p";
    this.m12Hud.setCameraPerspective(is1p);
    const isReverse = this.truck.speed < -0.05;
    if (this.lastNavGuidance) {
      const g = this.lastNavGuidance;
      this.m12Hud.pushRouteGuidance({
        nextTurnDistanceM: g.nextManeuverDistanceM,
        maneuverKind: this.mapM12Maneuver(g.nextManeuverKind ?? "continue_straight"),
        corridorLabel: g.instructionZh || "台9線南迴公路",
        salience: 0.85,
      });
    }
    if (this.activeFleetTier === "TIER_2B_REEFER_DUAL") {
      const frozen = this.m8ColdChainHudEnabled ? this.m8ThermalState.frozen.coreTempC : this.reeferState.frozen.tempC;
      const chilled = this.m8ColdChainHudEnabled ? this.m8ThermalState.chilled.coreTempC : this.reeferState.chilled.tempC;
      this.m12Hud.pushReeferStatus({ frozenZoneTempC: frozen, chilledZoneTempC: chilled });
    }
    this.m12Hud.updateFrame({
      speedKmh: liveSpeedKmh,
      isCockpit1P: is1p,
      isReverse,
      isStalledOrPinned: Math.abs(this.truck.speed) < 0.05 && this.truck.physics.drivetrain.handbrakeEngaged && this.onFoot.state.phase === "in_cab",
      dtSec: safeDt,
    });
    // Stage 1-press clipboard dispatch once when pulling into the active stop trigger zone.
    const activeStop = this.stops[this.activeStopIndex];
    if (
      activeStop &&
      this.onFoot.state.phase === "in_cab" &&
      this.m12LastStagedStopId !== activeStop.stopId &&
      Math.hypot(this.truck.x - activeStop.position.x, this.truck.z - activeStop.position.z) <= 12
    ) {
      this.m12LastStagedStopId = activeStop.stopId;
      this.m12Hud.stageDispatchForSinglePress({
        dispatchId: activeStop.stopId,
        carrierParodyName: this.mapM12CarrierName(),
        routeTitle: `${activeStop.townZh} ${activeStop.nameZh}`,
        parcelCount: Math.max(1, this.manifest.outboundParcels.length),
        payloadKg: Math.round(this.resolveM12PayloadRatio() * FLEET_VEHICLE_SPECS[this.activeFleetTier].maxPayloadKg),
      });
    }
  }

  public stageM12SinglePressDispatch(summary: DispatchClipboardSummary): void {
    this.m12Hud.stageDispatchForSinglePress(summary);
  }

  public confirmM12SinglePressDispatch(): DispatchClipboardSummary | null {
    return this.m12Hud.confirmDispatchSinglePress();
  }

  getDebugApi() {
    return {
      heavyCoeRigCount: () => this.truck.heavyCoeRigCount,
      depotIds: () => this.snappedDepots.map((d) => d.id),
      stops: () =>
        this.stops.map((s, idx) => {
          const bind = STOP_DEPOT_BINDINGS[idx] ?? STOP_DEPOT_BINDINGS[0]!;
          return {
            stopId: s.stopId,
            realDepotId: s.realDepotId,
            archetype: s.archetype,
            townZh: s.townZh,
            position: s.position,
            roadYawRad: s.roadYawRad,
            visualYawRad: s.roadYawRad + (bind.lateralOffsetM > 0 ? Math.PI * 0.5 : -Math.PI * 0.5),
          };
        }),
      teleportToStop: (idx: number) => this.teleportToStop(idx),
      setParodyBrand: (b: ParodyBrandId) => this.setParodyBrand(b),
      setDoor: (id: CargoDoorId, ratio: number) => this.setVanDoorImmediate(id, ratio),
      setTrolley: (dep: boolean) => this.setTrolleyImmediate(dep),
      setManifestCollapsed: (v: boolean) => {
        this.manifestCollapsed = v;
        this.renderHud();
      },
      setFleetTier: (t: FleetVehicleTier) => this.setFleetTier(t),
      setScooterTrunkOpen: (r: number) => {
        this.ensureFleetVisuals()?.scooter.setTrunkOpen(r);
      },
      setScooterFootboardParcel: (v: boolean) => {
        this.ensureFleetVisuals()?.scooter.setFootboardParcelVisible(v);
      },
      setCrosswind: (kmh: number, surf: SurfaceCondition = "sea_spray") => {
        this.crosswindSpeedKmh = kmh;
        this.surfaceCondition = surf;
      },
      commandTailLift: (target: TailLiftState, clearanceM = 3.2, zone: string = "cvs_apron") =>
        this.commandTailLift(target, clearanceM, zone),
      setTailLiftImmediate: (st: TailLiftState) => this.setTailLiftStateImmediate(st),
      deployRollCages: (count = 2, latched = true) => this.deployRollCagesBehindTruck(count, latched),
      setRoadGradePct: (g: number) => {
        this.activeRoadGradePct = g;
        this.evaluateAndUpdateRollCageHazard();
        this.renderHud();
      },
      activateMissionM2: (id: EastTaiwanMissionIdM2, seed = 20261222) => this.activateMissionM2(id, seed),
      triggerDouble11Overflow: () => this.triggerDouble11OverflowDemo(),
      triggerMataanWashout: () => this.triggerMataanWashout(),
      getMataanBarrierPose: () => {
        const b = this.mataanBarrier;
        if (!b) return null;
        return { visible: b.root.isEnabled(), x: b.root.position.x, y: b.root.position.y, z: b.root.position.z, yaw: b.root.rotation.y };
      },
      evaluateTunnelCheck: (inside: boolean, kmh: number, lights: boolean, changed = false) =>
        this.evaluateTunnelCheck(inside, kmh, lights, changed),
      testDetourRoughFragility: (kmh: number, latG: number) => this.testDetourRoughFragility(kmh, latG),
      showFleetSettlementM2: () => this.showFleetSettlementM2(),
      clearMissionOverrides: () => {
        this.dismissLobby();
        this.activeLandmarkDeck = null;
        this.activeMissionIdM2 = null;
        this.activeMissionPlanM2 = null;
        this.customHudStops = null;
        this.missionTitleZh = "晨間掃街路線";
        this.overflowPromptZh = null;
        this.detourBannerZh = null;
        this.tunnelBannerZh = null;
        this.careerCrosswindBannerZh = null;
        this.careerWorkflowCardZh = null;
        this.careerContractBoardVisible = false;
        this.pdaStatusZh = "待命";
        this.settlementOverride = null;
        this.mataanBarrier?.setVisible(false);
        this.renderHud();
      },
      // M3.1 Career & WebAudio API hooks
      m3Career: {
        depotIds: () => [...ALL_EAST_TAIWAN_DEPOT_IDS],
        state: () => this.careerState,
        setDevHarnessFreeSwitch: (on: boolean) => {
          this.devHarnessFreeSwitch = on;
          this.careerState = { ...this.careerState, sandboxFreeSwitch: on };
        },
        resetCareer: (startingDepotId: "HUALIEN_MEILUN" | "YULI_ZHONGSHAN" = "HUALIEN_MEILUN", startingXp = 0, bankroll = 6500) => {
          this.careerState = createInitialCareerState({
            worldSeed: 20261222,
            startingDepotId,
            startingXp,
            startingBankrollNtd: bankroll,
          });
          this.careerWorkflowCardZh = null;
          this.careerCrosswindBannerZh = null;
          this.careerContractBoardVisible = false;
          this.renderHud();
          return this.careerState;
        },
        setContractBoardVisible: (visible: boolean, depotId: EastTaiwanDepotId = "HUALIEN_MEILUN") => {
          this.careerContractBoardVisible = visible;
          this.careerDepotPreviewId = depotId;
          this.renderHud();
        },
        setCrosswindSurge: (active: boolean) => {
          this.crosswindSpeedKmh = active ? 48 : 0;
          this.surfaceCondition = active ? "sea_spray" : "dry";
          this.careerCrosswindBannerZh = active
            ? "🌬 東北季風台11線強側風驟雨 · 限速 55 km/h · 運價加成 ×1.25"
            : null;
          this.renderHud();
        },
        startShift: (opts: {
          shiftId?: string;
          depotId?: EastTaiwanDepotId;
          destinationDepotId?: EastTaiwanDepotId;
          carrierId?: M3SafeBrandId;
          plannedStops?: number;
          initialCargoKg?: number;
          initialCargoSlots?: number;
        } = {}) => {
          const res = stepCareerEvent(this.careerState, {
            type: "SHIFT_STARTED",
            shiftId: opts.shiftId ?? "SHIFT-M3-01",
            depotId: opts.depotId ?? "HUALIEN_MEILUN",
            destinationDepotId: opts.destinationDepotId ?? "YULI_ZHONGSHAN",
            carrierId: opts.carrierId ?? "lynx_home",
            plannedStops: opts.plannedStops ?? 3,
            initialCargoKg: opts.initialCargoKg ?? 12,
            initialCargoSlots: opts.initialCargoSlots ?? 3,
            slaBonusNtd: 380,
          });
          if (res.ok) this.careerState = res.state;
          this.renderHud();
          return res;
        },
        completeCodHandoff: (stopId: string, feeNtd: number, codAmountNtd: number, kg = 4, slots = 1) => {
          const res = stepCareerEvent(this.careerState, {
            type: "STOP_HANDOFF_COMPLETED",
            stopId,
            serviceType: "COD_CASH",
            parcelWeightKg: kg,
            parcelSlots: slots,
            feeNtd,
            onTime: true,
            codAmountNtd,
          });
          if (res.ok) {
            this.careerState = res.state;
            this.audio.playBarcodeChirp();
            this.careerWorkflowCardZh = `COD 貨到付款已收 ${formatNtdZhTw(codAmountNtd)} · 待繳回 ${formatNtdZhTw(res.state.codPouch.expectedRemittanceNtd)}`;
          }
          this.renderHud();
          return res;
        },
        logAbsentRecipient: (opts: {
          stopId?: string;
          action: AbsentResolutionAction;
          callAttempts: number;
          isGuardedStop: boolean;
          hasSmsConsentToken: boolean;
          baseFeeNtd?: number;
        }) => {
          const res = stepCareerEvent(this.careerState, {
            type: "RECIPIENT_ABSENT_LOGGED",
            stopId: opts.stopId ?? "STOP-ABS-01",
            action: opts.action,
            callAttempts: opts.callAttempts,
            isGuardedStop: opts.isGuardedStop,
            hasSmsConsentToken: opts.hasSmsConsentToken,
            parcelWeightKg: 3,
            parcelSlots: 1,
            baseFeeNtd: opts.baseFeeNtd ?? 85,
          });
          if (res.ok) {
            this.careerState = res.state;
            this.careerWorkflowCardZh = `不在府（${opts.callAttempts} 通未接）→ ${opts.action === "BUILDING_GUARD_DROP" ? "警衛管理室代收 ✓" : opts.action}`;
          }
          this.renderHud();
          return res;
        },
        attemptReturnPickup: (ticket: ReversePickupTicket) => {
          const res = stepCareerEvent(this.careerState, {
            type: "RETURN_PARCEL_PICKED_UP",
            ticket,
          });
          if (res.ok) {
            this.careerState = res.state;
            this.audio.playBarcodeChirp();
            this.careerWorkflowCardZh = `退貨取件已收妥：${ticket.itemLabelZhTw}（+${formatNtdZhTw(ticket.pickupFeeNtd)}）`;
          } else {
            this.careerWorkflowCardZh = `退貨取件受阻：${res.errorCode ?? "CARGO_FULL"}`;
          }
          this.renderHud();
          return res;
        },
        tickWear: (distanceKm: number, curbStrikes = 0) => {
          const res = stepCareerEvent(this.careerState, {
            type: "VEHICLE_WEAR_TICK",
            distanceKm,
            curbStrikes,
          });
          if (res.ok) this.careerState = res.state;
          return res;
        },
        remitCod: (amountNtd: number) => {
          const res = stepCareerEvent(this.careerState, {
            type: "COD_REMITTED_AT_DEPOT",
            remittedAmountNtd: amountNtd,
          });
          if (res.ok) {
            this.careerState = res.state;
            this.careerWorkflowCardZh = isPayoutBlockedByCod(res.state.codPouch)
              ? `代收部分繳回 · 尚餘 ${formatNtdZhTw(res.state.codPouch.expectedRemittanceNtd)}`
              : `代收貨款全數結清 ✓（${formatNtdZhTw(amountNtd)}）`;
          }
          this.renderHud();
          return res;
        },
        showCareerSettlement: () => {
          const preShift = this.careerState.activeShift;
          const onTimeRatio = preShift && preShift.completedStops > 0
            ? preShift.onTimeStops / preShift.completedStops
            : 1;
          const penaltyStars = preShift
            ? preShift.unauthorizedSkipCount * 0.6 + preShift.parcelDamageCount * 0.5 + (preShift.coldChainBreach ? 0.8 : 0)
            : 0;
          const res = stepCareerEvent(this.careerState, { type: "SHIFT_SETTLED", actualShiftHours: 3.2 });
          if (!res.ok) return res;
          this.careerState = res.state;
          const entry = res.state.ledgerHistory[res.state.ledgerHistory.length - 1]!;
          const rep = res.state.carrierReputations[entry.carrierId];
          const veh = getActiveVehicle(res.state);
          const codPenalty = entry.withheldByCodNtd > 0 ? 0.6 : 0;
          const tunnelFineNtd = this.tunnelCompliance.totalPenaltyNtd;
          const totalBreachNtd = entry.breachPenaltyDeductionNtd + entry.curbViolationDeductionNtd;
          const cappedRating = computeCappedShiftStarRating({
            totalStops: Math.max(1, preShift?.plannedStops ?? 4),
            onTimeStops: Math.max(0, Math.round(onTimeRatio * Math.max(1, preShift?.plannedStops ?? 4))),
            cargoIntegrityPct: this.cargoIntegrityPct ?? 100,
            breachPenaltyNtd: totalBreachNtd,
            tunnelViolationsCount: this.tunnelCompliance.totalViolationsCount,
          });
          // Keep clean penalty-free shifts able to earn exact 5.00; clamp penalized shifts strictly <= 4.40!
          const shiftStars =
            totalBreachNtd > 0 || this.tunnelCompliance.totalViolationsCount > 0
              ? Math.min(4.4, cappedRating.finalStars)
              : Math.max(1.0, Math.min(5.0, Number((onTimeRatio * 5.0 - penaltyStars - codPenalty).toFixed(2))));
          const unlockLine = entry.withheldByCodNtd === 0 && (rep.reputation >= 45 || shiftStars >= 4.5)
            ? { labelZh: "下一階解鎖 / 新合約", valueZh: `已解鎖新合約：${M3_PARODY_BRAND_META[entry.carrierId].labelZhTw} ${rep.slaTier} 固定波次 ✓`, color: "#1b7a57" }
            : { labelZh: "下一階解鎖", valueZh: "T1 廂車合約（需見習升等 Rank 2 · NT$ 18,000）", color: "#0f766e" };
          // M6.2/M7.2: Reconcile double-entry voucher via locked `buildReconciledSettlementLedger` (`discrepancy === 0`!)
          const fuelAndMaintNtd = entry.fuelDeductionNtd + entry.maintenanceReserveNtd;
          const totalFinesNtd = entry.curbViolationDeductionNtd + entry.breachPenaltyDeductionNtd + this.lastSpeedcamFineNtd + tunnelFineNtd;
          const ledgerReceipt = buildReconciledSettlementLedger({
            baseFreightNtd: entry.grossAdjustedPayoutNtd,
            surgeBonusNtd: 0,
            fragileCargoBonusNtd: 0,
            codCollectedNtd: 0,
            codRemittanceNtd: 0,
            leaseFixedFeeNtd: entry.leaseOrFinanceDeductionNtd,
            fuelWearReserveNtd: fuelAndMaintNtd,
            trafficFinesNtd: entry.curbViolationDeductionNtd + entry.breachPenaltyDeductionNtd,
            speedcamFinesNtd: this.lastSpeedcamFineNtd + tunnelFineNtd,
          });
          const deductionLines: { labelZh: string; valueZh: string; color?: string }[] = [
            { labelZh: "租賃／分期固定費用", valueZh: `- ${formatNtdZhTw(entry.leaseOrFinanceDeductionNtd)}`, color: "#475569" },
            { labelZh: "油資與車輛折舊保養提列", valueZh: `- ${formatNtdZhTw(fuelAndMaintNtd)}`, color: "#b83227" },
          ];
          if (entry.curbViolationDeductionNtd > 0) {
            deductionLines.push({
              labelZh: "路邊違停罰單扣除",
              valueZh: `- ${formatNtdZhTw(entry.curbViolationDeductionNtd)}`,
              color: "#b83227",
            });
          }
          if (entry.breachPenaltyDeductionNtd > 0) {
            deductionLines.push({
              labelZh: "違約／未完成站點扣款",
              valueZh: `- ${formatNtdZhTw(entry.breachPenaltyDeductionNtd)}`,
              color: "#b83227",
            });
          }
          if (this.lastSpeedcamFineNtd > 0) {
            deductionLines.push({
              labelZh: "測速照相超速罰鍰",
              valueZh: `- ${formatNtdZhTw(this.lastSpeedcamFineNtd)}`,
              color: "#b83227",
            });
          }
          if (tunnelFineNtd > 0) {
            deductionLines.push({
              labelZh: "玉長隧道違規罰鍰",
              valueZh: `- ${formatNtdZhTw(tunnelFineNtd)}`,
              color: "#b83227",
            });
          }
          const displayedDeductionsNtd = ledgerReceipt.totalDeductionsNtd;
          const displayedNetNtd = ledgerReceipt.displayedNetNtd;
          const discrepancyNtd = ledgerReceipt.unitemizedDeltaNtd;
          void totalFinesNtd;
          this.settlement = null;
          this.settlementOverride = {
            titleZh: "生涯班次結算與聲望單",
            subtitleZh: `${M3_PARODY_BRAND_META[entry.carrierId].labelZhTw} · ${DRIVER_RANK_TITLES_ZHTW[res.state.driverRank]} · 第 ${entry.dayIndex} 日`,
            starsAvg: shiftStars,
            lines: [
              { labelZh: "配送件數與激增總報酬", valueZh: formatNtdZhTw(ledgerReceipt.displayedGrossNtd) },
              ...deductionLines,
              { labelZh: "COD 代收帳務狀態", valueZh: entry.withheldByCodNtd > 0 ? `凍結 ${formatNtdZhTw(entry.withheldByCodNtd)}` : "已入帳 ✓", color: entry.withheldByCodNtd > 0 ? "#b83227" : "#1b7a57" },
              { labelZh: `承運商聲望（${M3_PARODY_BRAND_META[entry.carrierId].labelZhTw}）`, valueZh: `${Math.round(rep.reputation)} / 100 (${rep.slaTier})`, color: "#0369a1" },
              { labelZh: `車況耗損（${veh.plateNumber}）`, valueZh: `胎紋 ${Math.round(veh.tireHealth01 * 100)}% · 煞車 ${Math.round(veh.brakeHealth01 * 100)}%`, color: "#475569" },
              unlockLine,
            ],
            netPayoutNtd: displayedNetNtd,
            doubleEntry: {
              grossNtd: ledgerReceipt.displayedGrossNtd,
              totalDeductionsNtd: displayedDeductionsNtd,
              netNtd: displayedNetNtd,
              discrepancyNtd,
            },
          };
          this.completedStopIds = (this.customHudStops ?? this.stops).map((s) => s.stopId);
          this.persistCareerDelta({
            drivenDistanceKm: 24.5,
            netPayoutNtd: displayedNetNtd,
            depotId: this.careerSavePayload.activeDepotId,
            reputationDelta: 6,
            activeVehicleTier: this.activeFleetTier,
            unlockVehicleTiers: ["TIER_2A_BOX_3T5", "TIER_2B_REEFER_DUAL"],
            markOnboardingCompleted: true,
          });
          this.renderHud();
          return res;
        },
        audioStatus: () => {
          this.audio.init();
          return this.audio.getStatus();
        },
        syncTunnelBeamNow: (visible: boolean) => {
          this.ensureLivingStreetscape()?.syncTunnelBeam(
            visible,
            this.truck.x,
            this.truck.y,
            this.truck.z,
            this.truck.yaw,
          );
        },
        stageOncomingHero: (edgeId: string, aheadM = 26.0) =>
          this.ensureLivingStreetscape()?.stageOncomingHero(edgeId, this.truck.x, this.truck.z, aheadM) ?? -1,
      },
      // M5.1/M5.2 Live Navigation, Traffic AI, Persistence, Lobby & Onboarding APIs
      m5: {
        getNavGuidance: () => this.lastNavGuidance,
        clearNotice: () => this.lobbyUi.clearNotice(),
        recomputeNav: (stopIds?: readonly string[], overridePosXZ?: { x: number; z: number }, resetOffRoute = false) => {
          this.dismissLobby();
          const proj = overridePosXZ
            ? { navXZ: overridePosXZ, edgeId: null, edgeS: 0, lateralM: 0, suggestedStopIds: null }
            : this.projectWorldPoseToNavCoord(this.truck.x, this.truck.z);
          const ids = stopIds ?? proj.suggestedStopIds ?? [this.stops[this.activeStopIndex]?.stopId ?? "YULI_ZHONGSHAN"];
          const prev = resetOffRoute ? { isOffRoute: false, lateralDeviationM: 0, recalculationCount: 0 } : this.navOffRouteState;
          const gRaw = computeNavigationGuidance(
            this.navGraph,
            ids,
            proj.navXZ,
            Math.abs(this.truck.speed) * 3.6,
            prev,
          );
          const unifiedEta = this.computeUnifiedEtaSeconds(gRaw, Math.abs(this.truck.speed) * 3.6);
          const g = this.applyMountainNavGuidanceCopy({ ...gRaw, etaSeconds: unifiedEta }, proj.edgeId, proj.edgeS);
          this.lastNavGuidance = g;
          this.navOffRouteState = g.offRouteState;
          this.m4Cockpit?.atlas.updateLiveGpsMiniMap(g);
          this.renderHud();
          return g;
        },
        getEtaSyncAudit: () => ({
          hudEtaSeconds: Math.round(this.lastNavGuidance?.etaSeconds ?? 0),
          cabGpsEtaSeconds: this.m4Cockpit?.atlas.getLastCabGpsEtaSeconds() ?? 0,
          effectiveSpeedKmh: Number(Math.max(22, Math.min(this.lastNavGuidance?.speedLimitKmh ?? 60, this.emaCruiseKmh)).toFixed(1)),
        }),
        stageTrafficBehindStoppedPlayer: (edgeId: string, behindDistM = 11.5, lockBlinkerOn = false) => {
          this.dismissLobby();
          return this.ensureLivingStreetscape()?.stageTrafficBehindStoppedPlayer(edgeId, this.truck.x, this.truck.z, behindDistM, lockBlinkerOn) ?? null;
        },
        getTrafficBrainAudit: () => this.ensureLivingStreetscape()?.getTrafficBrainAudit() ?? null,
        waypointGuideVisible: () => Boolean(this.waypointChevronMesh?.isEnabled() || this.waypointRingMesh?.isEnabled()),
        getLobbyVisible: () => this.lobbyUi.isLobbyVisible(),
        setLobbyVisible: (v: boolean) => {
          this.lobbyUi.setLobbyVisible(v);
          this.syncLobbyUi();
        },
        launchLobbySelection: (sel: ShiftLobbySelection) => this.applyLobbySelection(sel),
        setCareerDrawerVisible: (v: boolean) => this.lobbyUi.setDrawerOpen(v),
        getCareerSaveState: () => ({
          status: this.careerLoadStatus,
          reason: this.careerLoadReason,
          payload: this.careerSavePayload,
          storageKey: CAREER_STORAGE_KEY,
        }),
        reloadCareerFromStorage: () => {
          const storage = this.getSafeLocalStorage();
          if (!storage) return null;
          const loaded = loadCareerFromStorage(storage);
          this.careerSavePayload = loaded.payload;
          this.careerLoadStatus = loaded.status;
          this.careerLoadReason = loaded.reason;
          if (loaded.status === "recovered_corrupt") {
            this.lobbyUi.showNotice(`偵測到損毀存檔，已安全重設為預設職涯（${loaded.reason ?? "recovered_corrupt"}）`);
          }
          this.syncLobbyUi();
          this.renderHud();
          return loaded;
        },
        saveCareerDelta: (delta: ShiftSettlementDelta) => this.persistCareerDelta(delta),
        exportCareerJson: () => this.exportCareerJson(),
        importCareerJson: (raw: string) => this.importCareerJson(raw),
        resetCareerSave: () => this.resetCareerSave(),
        corruptSaveAndRecover: () => {
          const storage = this.getSafeLocalStorage();
          if (!storage) return null;
          storage.setItem(CAREER_STORAGE_KEY, "{broken-json-tampered!!");
          const loaded = loadCareerFromStorage(storage);
          this.careerSavePayload = loaded.payload;
          this.careerLoadStatus = loaded.status;
          this.careerLoadReason = loaded.reason;
          if (loaded.status === "recovered_corrupt") {
            this.lobbyUi.showNotice(`偵測到損毀存檔，已安全重設為預設職涯（${loaded.reason ?? "recovered_corrupt"}）`);
          }
          this.syncLobbyUi();
          this.renderHud();
          return loaded;
        },
        getOnboardingState: () => this.onboardingState,
        advanceOnboarding: (ev: OnboardingEventKind) => {
          this.onboardingState = advanceOnboardingOnEvent(this.onboardingState, ev, this.gamepadBridge.getProfileId());
          this.syncLobbyUi();
          return this.onboardingState;
        },
        skipOnboarding: () => {
          this.onboardingState = skipOnboardingState(this.onboardingState);
          this.syncLobbyUi();
          return this.onboardingState;
        },
        replayOnboarding: () => {
          this.onboardingState = replayOnboardingState(this.onboardingState, this.gamepadBridge.getProfileId());
          this.syncLobbyUi();
          return this.onboardingState;
        },
        syncManifestToZone: (zone: string) => {
          const res = syncManifestToZoneM5(zone);
          this.missionTitleZh = res.headerZh;
          this.customHudStops = res.stops.map((s) => ({
            stopId: s.stopId,
            townZh: res.corridorLabelZh,
            nameZh: s.labelZh,
          }));
          this.activeStopIndex = 0;
          this.renderHud();
          return res;
        },
      },
      // M6.1–M6.2 Final GA API namespace (additive beams, road events, speedcam, 東油, B2C, integrity!)
      m6: {
        v2StorageKey: CAREER_V2_STORAGE_KEY,
        setVolumetricBeaconEnabled: (enabled: boolean) => {
          this.ensureM4World()?.setVolumetricBeaconEnabled(enabled);
          return this.ensureM4World()?.getHualienBeaconStatus() ?? null;
        },
        stageRoadworkAndSpeedcam: (edgeId: string, aheadM = 19, speedcamAheadM = 34, phase: RoadworkSignalPhase = "red") => {
          this.dismissLobby();
          this.roadworkPhaseOverride = phase;
          const res = this.ensureM6WorldCraft()?.stageRoadworkAndSpeedcamAt(
            this.world,
            edgeId,
            this.truck.x,
            this.truck.z,
            aheadM,
            speedcamAheadM,
          ) ?? null;
          this.roadworkBannerZh = `${ROADWORK_BANNER_LABEL} · 紅燈停等 12s`;
          this.speedcamBannerZh = null;
          this.renderHud();
          return res;
        },
        setRoadworkPhase: (phase: RoadworkSignalPhase | undefined) => {
          this.roadworkPhaseOverride = phase;
          if (phase) this.m6WorldCraft?.syncSignalLamps(phase);
        },
        stageEastOilStation: (edgeId: string, frac = 0.60) => {
          this.dismissLobby();
          return this.ensureM6WorldCraft()?.stageEastOilStationAt(this.world, edgeId, frac) ?? null;
        },
        buildNightRoadStuds: (edgeId: string, count = 24) => {
          this.ensureM6WorldCraft()?.buildNightRoadStudsAlongEdge(this.world, edgeId, count);
        },
        hideWorldCraft: () => {
          this.roadworkBannerZh = null;
          this.speedcamBannerZh = null;
          this.m6WorldCraft?.hideAll();
          this.renderHud();
        },
        generateRoadsideEvents: (seed: number, highway: EastTaiwanHighwayName, lenM: number) =>
          generateSeededRoadsideEvents(seed, highway, lenM),
        sampleRoadworkSignal: (elapsedSec: number, offsetSec = 0) =>
          sampleRoadworkSignalState(elapsedSec, offsetSec),
        shouldTrafficYieldAtRoadwork: (phase: RoadworkSignalPhase, distM: number, spdKmh: number) =>
          shouldTrafficYield(phase, distM, spdKmh),
        evaluateSpeedcam: (opts: { prevDistM: number; distM: number; speedKmh: number; limitKmh?: 50 | 60 }) => {
          const res = evaluateSpeedCameraZone({
            prevDistanceToCameraM: opts.prevDistM,
            distanceToCameraM: opts.distM,
            currentSpeedKmh: opts.speedKmh,
            postedLimitKmh: opts.limitKmh ?? 50,
          });
          this.speedcamBannerZh = res.warningBannerActive ? SPEED_CAMERA_WARN_BANNER : null;
          if (res.cameraFlash) {
            this.lastSpeedcamFineNtd += res.fineNtd;
            this.m6WorldCraft?.triggerSpeedcamFlash(0.5);
          }
          this.renderHud();
          return res;
        },
        getSpeedcamFlashActive: () => this.m6WorldCraft?.isSpeedcamFlashActive() ?? false,
        getLastSpeedcamFineNtd: () => this.lastSpeedcamFineNtd,
        clearEventBanners: () => {
          this.roadworkBannerZh = null;
          this.speedcamBannerZh = null;
          this.b2cExceptionLabelZh = null;
          this.renderHud();
        },
        resolveB2cException: (input: B2cDeliveryExceptionInput) => {
          const out = resolveB2cDeliveryException(input);
          this.b2cExceptionLabelZh = `${out.categoryLabel}：${out.selectedResolutionLabel}`;
          this.renderHud();
          return out;
        },
        assessCargoIntegrity: (input: CargoIntegrityInput) => {
          const out = evaluateCargoIntegrity(input);
          this.cargoIntegrityPct = out.cargoIntegrityPct;
          this.renderHud();
          return out;
        },
        setCargoIntegrityDisplay: (pct: number | null) => {
          this.cargoIntegrityPct = pct;
          this.renderHud();
        },
        getEtaSyncAudit: () => ({
          hudEtaSeconds: Math.round(this.lastNavGuidance?.etaSeconds ?? 0),
          cabGpsEtaSeconds: this.m4Cockpit?.atlas.getLastCabGpsEtaSeconds() ?? 0,
          effectiveSpeedKmh: Number(Math.max(22, Math.min(this.lastNavGuidance?.speedLimitKmh ?? 60, this.emaCruiseKmh)).toFixed(1)),
        }),
        getCareerV2State: () => ({
          status: this.careerV2LoadStatus,
          migratedFromV1: this.careerV2MigratedFromV1,
          storageKey: CAREER_V2_STORAGE_KEY,
          payload: this.careerSavePayloadV2,
        }),
        reloadCareerV2FromStorage: () => {
          const storage = this.getSafeLocalStorage();
          if (!storage) return null;
          const loaded = loadCareerV2WithV1Migration(storage, new Date().toISOString());
          this.careerSavePayloadV2 = loaded.payload;
          this.careerV2LoadStatus = loaded.status;
          this.careerV2MigratedFromV1 = loaded.migratedFromV1;
          this.syncLobbyUi();
          this.renderHud();
          return loaded;
        },
        seedLegacyV1AndMigrate: (v1RawJson: string) => {
          const storage = this.getSafeLocalStorage();
          if (!storage) return null;
          storage.removeItem?.(CAREER_V2_STORAGE_KEY);
          storage.setItem(CAREER_STORAGE_KEY, v1RawJson);
          let loaded = loadCareerV2WithV1Migration(storage, new Date().toISOString());
          // Bridge M5's canonical v1 checksum wrapper (which includes schemaVersion/storageKey)
          // without editing either locked M5 or locked M6 module!
          if (loaded.status === "recovered_corrupt") {
            const v1Check = deserializeCareerEnvelope(v1RawJson);
            if (v1Check.status === "ok") {
              const migrated = migrateCareerV1ToV2(v1Check.payload);
              const envStr = serializeCareerV2Envelope(migrated, new Date().toISOString());
              storage.setItem(CAREER_V2_STORAGE_KEY, envStr);
              const envObj = JSON.parse(envStr);
              loaded = {
                status: "migrated_from_v1",
                migratedFromV1: true,
                envelope: envObj,
                payload: migrated,
              };
            }
          }
          this.careerSavePayloadV2 = loaded.payload;
          this.careerV2LoadStatus = loaded.status;
          this.careerV2MigratedFromV1 = loaded.migratedFromV1;
          this.syncLobbyUi();
          this.renderHud();
          return loaded;
        },
        corruptV2AndRecover: () => {
          const storage = this.getSafeLocalStorage();
          if (!storage) return null;
          storage.setItem(CAREER_V2_STORAGE_KEY, "{broken-v2-tampered");
          const loaded = loadCareerV2WithV1Migration(storage, new Date().toISOString());
          this.careerSavePayloadV2 = loaded.payload;
          this.careerV2LoadStatus = loaded.status;
          this.careerV2MigratedFromV1 = false;
          this.syncLobbyUi();
          this.renderHud();
          return loaded;
        },
        setWearForTest: (tier: FleetVehicleTier, fuel01: number, tire01: number, brake01: number) => {
          this.careerSavePayloadV2 = {
            ...this.careerSavePayloadV2,
            fuelByTier01: { ...this.careerSavePayloadV2.fuelByTier01, [tier]: fuel01 },
            tireTreadByTier01: { ...this.careerSavePayloadV2.tireTreadByTier01, [tier]: tire01 },
            brakePadByTier01: { ...this.careerSavePayloadV2.brakePadByTier01, [tier]: brake01 },
          };
          this.saveCareerV2Now();
          this.syncLobbyUi();
          this.renderHud();
          return this.careerSavePayloadV2;
        },
        serviceAtEastOil: (req: { refuelToFull?: boolean; replaceTires?: boolean; replaceBrakePads?: boolean }) =>
          this.serviceAtEastOil(req),
        purchaseUpgrade: (id: CourierUpgradeId) => this.purchaseFleetUpgrade(id),
        getUpgradeEffects: () => resolveCourierUpgradeEffects(this.careerSavePayloadV2.ownedUpgradeIds),
        getWetBrakingMultiplier: (isWetRoad: boolean) =>
          computeWetBrakingDistanceMultiplier(
            this.careerSavePayloadV2.tireTreadByTier01[this.activeFleetTier],
            this.careerSavePayloadV2.brakePadByTier01[this.activeFleetTier],
            isWetRoad,
          ),
        updateControls: (partial: Partial<ControlsCalibrationSettings>) => this.updateControlsSettings(partial),
        markLandmarkDiscovered: (id: DiscoveryLandmarkId) => this.markDiscoveryStamp(id),
        setLobbyTab: (tab: "hubs" | "landmarks" | "controls" | "workshop") => this.lobbyUi.setActiveTab(tab),
        getCabKinematics: () => this.cabKinematics,
        stepCabKinematicsForTest: (longAccel: number, latAccel: number, dtSec: number, modalOpen = false) => {
          this.cabKinematics = stepCabKinematics(this.cabKinematics, {
            longitudinalAccelMps2: longAccel,
            lateralAccelMps2: latAccel,
            dtSec,
            modalOpen,
          });
          return this.cabKinematics;
        },
        playSpeedcamChime: () => { this.audio.playSpeedcamWarnChime(); return this.audio.getStatus(); },
        playPitstopChime: () => { this.audio.playPitstopServiceChime(); return this.audio.getStatus(); },
        resetSpeedcamFines: () => { this.lastSpeedcamFineNtd = 0; },
      },
      m7: {
        ensureCraft: () => {
          const c7 = this.ensureM7Craft();
          return c7?.getAnchorPositions() ?? null;
        },
        setCraftForceVisible: (v: boolean) => {
          this.ensureM7Craft()?.setForceVisible(v);
        },
        hideCraft: () => {
          this.m7Craft?.hideAll();
        },
        getCorridorProfile: (id: MountainCrossingCorridorId) => getMountainCrossingProfile(id),
        sampleElevationAndGrade: (id: MountainCrossingCorridorId, distM: number, dir: CrossingDirection = "VALLEY_TO_COAST") =>
          sampleCorridorElevationAndGrade(id, distM, dir),
        getTunnelRule: () => getYuchangTunnelComplianceRule(),
        computeEyeAdaptation: (signedDistM: number, boreLenM?: number, daylight?: number) =>
          computePortalEyeAdaptationLuminance(signedDistM, boreLenM, daylight),
        stepTunnelCompliance: (opts: {
          signedDistM: number;
          speedKmh: number;
          headlightsOn: boolean;
          laneChangeExecuted?: boolean;
          followingDistanceM?: number | null;
          daylightFactor?: number;
        }) => {
          this.tunnelCompliance = stepTunnelCompliance(this.tunnelCompliance, {
            signedDistanceFromEntryPortalM: opts.signedDistM,
            speedKmh: opts.speedKmh,
            headlightsOn: opts.headlightsOn,
            laneChangeExecuted: Boolean(opts.laneChangeExecuted),
            followingDistanceM: opts.followingDistanceM ?? null,
            timestampMs: Date.now(),
            exteriorDaylightFactor: opts.daylightFactor ?? 1.0,
          });
          if (this.tunnelCompliance.inPrePortalZone || this.tunnelCompliance.inTunnelBore) {
            this.tunnelBannerZh = `玉長隧道 2,660m · 限速50 · ${this.tunnelCompliance.badgeState}`;
          } else {
            this.tunnelBannerZh = null;
          }
          this.renderHud();
          return this.tunnelCompliance;
        },
        resetTunnelCompliance: () => {
          this.tunnelCompliance = createInitialTunnelComplianceState();
          this.tunnelBannerZh = null;
          this.renderHud();
          return this.tunnelCompliance;
        },
        getTunnelComplianceState: () => this.tunnelCompliance,
        setEngineBrakeGear: (gear: EngineBrakeGearState) => {
          this.engineBrakeGear = gear;
          this.renderHud();
          return gear;
        },
        stepGradePhysics: (opts: {
          corridorLabelZh?: string;
          signedGradePct: number;
          speedKmh: number;
          dtSeconds: number;
          serviceBrakePedal01: number;
          gearState?: EngineBrakeGearState;
          cargoLoadRatio01?: number;
          reeferActive?: boolean;
        }) => {
          if (opts.gearState) this.engineBrakeGear = opts.gearState;
          if (opts.corridorLabelZh) this.mountainCorridorLabelZh = opts.corridorLabelZh;
          this.mountainGradePct = opts.signedGradePct;
          this.mountainTelemetryActive = true;
          const res = stepMountainGradeThermalAndFuel({
            vehicleTier: this.activeFleetTier,
            signedGradePct: opts.signedGradePct,
            speedKmh: opts.speedKmh,
            dtSeconds: opts.dtSeconds,
            currentBrakeTempC: this.brakeTempC,
            gearState: this.engineBrakeGear,
            serviceBrakePedal01: opts.serviceBrakePedal01,
            cargoLoadRatio01: opts.cargoLoadRatio01,
            reeferActive: opts.reeferActive,
          });
          this.brakeTempC = res.nextBrakeTempC;
          this.lastMountainGradeStep = res;
          const curFuel = this.careerSavePayloadV2.fuelByTier01[this.activeFleetTier] ?? 1;
          const curBrake = this.careerSavePayloadV2.brakePadByTier01[this.activeFleetTier] ?? 1;
          const tankL = this.activeFleetTier === "TIER_0_SCOOTER_125" ? 6.5 : this.activeFleetTier === "TIER_1_COMPACT_VAN" ? 45 : 85;
          this.careerSavePayloadV2 = {
            ...this.careerSavePayloadV2,
            fuelByTier01: {
              ...this.careerSavePayloadV2.fuelByTier01,
              [this.activeFleetTier]: Math.max(0.05, Number((curFuel - res.fuelConsumedLiters / tankL).toFixed(4))),
            },
            brakePadByTier01: {
              ...this.careerSavePayloadV2.brakePadByTier01,
              [this.activeFleetTier]: Math.max(0.05, Number((curBrake - res.brakeWearDeltaPct / 100).toFixed(4))),
            },
          };
          this.renderHud();
          return res;
        },
        resetGradePhysics: () => {
          this.brakeTempC = MOUNTAIN_AMBIENT_TEMP_C;
          this.engineBrakeGear = "D";
          this.lastMountainGradeStep = null;
          this.mountainTelemetryActive = false;
          this.mountainGradePct = 0;
          this.renderHud();
        },
        setMountainTelemetryVisible: (v: boolean, corridorLabelZh?: string, gradePct?: number) => {
          this.mountainTelemetryActive = v;
          if (corridorLabelZh) this.mountainCorridorLabelZh = corridorLabelZh;
          if (typeof gradePct === "number") this.mountainGradePct = gradePct;
          this.renderHud();
        },
        getMountainTelemetry: () => {
          const gs = this.getCanonicalGearState();
          const pit = this.isAtEastOilPitStop();
          return {
            active: this.mountainTelemetryActive,
            brakeTempC: this.brakeTempC,
            engineBrakeGear: this.engineBrakeGear,
            gearCode: gs.gearCode,
            gearLabel: gs.gearLabel,
            gearNumber: gs.gearNumber,
            isParked: gs.isParked,
            isPitStop: pit,
            fuelPct: this.getActiveFuelPct(),
            cabClusterFuelPct: this.m4Cockpit?.atlas.getLastClusterFuelPct() ?? this.getActiveFuelPct(),
            cabClusterGear: this.m4Cockpit?.atlas.getLastClusterGear() ?? gs.gearCode,
            gradePct: pit && gs.isParked ? 0.0 : this.mountainGradePct,
            lastStep: this.lastMountainGradeStep,
          };
        },
        compareRoutes: (origin: M7DepotId, dest: M7DepotId, weather: WeatherStormLevel = "CLEAR") =>
          compareCrossCorridorRoutes({
            originDepotId: origin,
            destinationDepotId: dest,
            vehicleTier: this.activeFleetTier,
            weather,
            reeferActive: this.activeFleetTier === "TIER_2B_REEFER_DUAL",
          }),
        listMissions: () => listMountainCrossingMissions(),
        activateMission: (missionId: MountainCrossingMissionId) => this.activateM7Mission(missionId),
        evaluateMission: (missionId: MountainCrossingMissionId, input: MountainMissionCompletionInput) =>
          evaluateMountainMissionCompletion(missionId, input),
        setLobbyPlannerTab: () => this.lobbyUi.setActiveTab("planner"),
        getActiveMissionId: () => this.activeM7MissionId,
      },
      m8: {
        listWaves: () => listNightShiftWaves(),
        auditCatalog: () => auditNightShiftCatalogSafety(),
        setLobbyNightShiftTab: () => this.lobbyUi.setActiveTab("nightshift"),
        activateWave: (waveId: NightWaveId, withPrecool = true) => this.activateM8NightWave(waveId, withPrecool),
        setColdChainHudVisible: (v: boolean) => {
          this.m8ColdChainHudEnabled = v;
          this.renderHud();
        },
        ensureCraft: () => this.ensureM8Craft()?.getAnchors() ?? null,
        stageChenggongAuction: (edgeId?: string, frac?: number) => this.ensureM8Craft()?.stageChenggongAuctionAt(this.world, edgeId, frac) ?? null,
        stageDongdamenColdDrop: (edgeId?: string, frac?: number) => this.ensureM8Craft()?.stageDongdamenColdDropAt(this.world, edgeId, frac) ?? null,
        stageEastOilPrecool: (anchor: { x: number; y: number; z: number; yaw: number }) => this.ensureM8Craft()?.stageEastOilPrecoolAt(anchor) ?? null,
        setCraftForceVisible: (v: boolean) => this.ensureM8Craft()?.setForceVisible(v),
        hideCraft: () => this.m8Craft?.hideAll(),
        syncOverlays: (opts: { isT2bReefer: boolean; rearDoorOpen: boolean; sideDoorOpen: boolean; pvcCurtainFitted: boolean }) => {
          this.ensureM8Craft()?.syncVehicleOverlays(opts);
        },
        computeAmbient: (clockMin: number, elevM: number, inBore: boolean) => computeAmbientTempC(clockMin, elevM, inBore),
        setClockAndElevation: (clockMin: number, elevM: number) => {
          this.m8LastClockMin = clockMin;
          this.m8ElevationM = elevM;
        },
        setReeferMode: (mode: ReeferMode) => {
          this.m8ThermalState = { ...this.m8ThermalState, reeferMode: mode };
          this.m8LastParasiticLoad = computeReeferParasiticLoad(mode, computeAmbientTempC(this.m8LastClockMin, this.m8ElevationM, this.tunnelCompliance.inTunnelBore), 1800, Math.abs(this.truck.speed) * 3.6, Math.max(0, this.mountainGradePct));
          this.renderHud();
          return this.m8ThermalState;
        },
        resetThermal: (opts?: { frozenC?: number; chilledC?: number; mode?: ReeferMode }) => {
          this.m8ThermalState = createInitialDualZoneThermalState({
            frozenAirTempC: opts?.frozenC,
            frozenCoreTempC: opts?.frozenC,
            chilledAirTempC: opts?.chilledC,
            chilledCoreTempC: opts?.chilledC,
            reeferMode: opts?.mode ?? "eco_auto",
          });
          this.m8DoorIngress = createInitialDoorIngressState({ pvcStripCurtainFitted: true });
          this.m8ExcursionStop = createStopExcursionIntegral("STOP-M8-ACTIVE", this.m8ThermalState.frozen.coreTempC, this.m8ThermalState.chilled.coreTempC);
          this.m6WorldCraft?.updateReeferLedDecal(this.m8ThermalState.frozen.coreTempC, this.m8ThermalState.chilled.coreTempC, false);
          this.renderHud();
          return this.m8ThermalState;
        },
        stepThermal: (ambientC: number, dtSec: number, doorFrozenW = 0, doorChilledW = 0) => {
          this.m8ThermalState = stepDualZoneThermal(this.m8ThermalState, { ambientTempC: ambientC, doorIngressFrozenWatts: doorFrozenW, doorIngressChilledWatts: doorChilledW }, dtSec);
          this.m8ExcursionStop = accumulateStopExcursionSample(this.m8ExcursionStop, this.m8ThermalState.frozen.coreTempC, this.m8ThermalState.chilled.coreTempC, this.m8ThermalState.frozen.stage, this.m8ThermalState.chilled.stage, dtSec);
          this.m6WorldCraft?.updateReeferLedDecal(this.m8ThermalState.frozen.coreTempC, this.m8ThermalState.chilled.coreTempC, this.m8ThermalState.frozen.stage !== "nominal" || this.m8ThermalState.chilled.stage !== "nominal");
          this.renderHud();
          return this.m8ThermalState;
        },
        computeParasiticLoad: (mode: ReeferMode, ambientC: number, rpm: number, speedKmh: number, gradePct = 0) => {
          const r = computeReeferParasiticLoad(mode, ambientC, rpm, speedKmh, gradePct);
          this.m8LastParasiticLoad = r;
          this.renderHud();
          return r;
        },
        quotePrecool: () => quoteDongyouPrecoolService(this.m8ThermalState.frozen.coreTempC, this.m8ThermalState.chilled.coreTempC),
        applyPrecool: () => {
          this.m8ThermalState = applyDongyouShorePrecool(this.m8ThermalState);
          this.m8UsedDongyouPrecool = true;
          this.m8ShorePowerActive = true;
          this.m6WorldCraft?.updateReeferLedDecal(this.m8ThermalState.frozen.coreTempC, this.m8ThermalState.chilled.coreTempC, false);
          this.lobbyUi.showNotice("東油加油站岸電預冷完成：冷凍 -18.0°C / 冷藏 +3.5°C（實付 NT$ 180）");
          this.renderHud();
          return this.m8ThermalState;
        },
        setShorePowerActive: (v: boolean) => {
          this.m8ShorePowerActive = v;
          this.renderHud();
        },
        stageOnFootUnloading: (x: number, y: number, z: number, yawRad: number, withTrolley = true) => {
          this.onFoot.forceOnFootAt({ x, y, z }, yawRad, "third_person");
          this.onFoot.pushingTrolley = withTrolley;
          this.onFoot.syncVisualPose();
          this.renderHud();
          return { onFoot: this.onFoot.isOnFoot(), phase: this.onFoot.state.phase };
        },
        forceInCabAt: (x: number, y: number, z: number, yawRad: number) => {
          this.onFoot.forceInCab({ x, y, z }, yawRad);
          this.renderHud();
        },
        setDoorState: (opts: { rearOpen: boolean; sideOpen?: boolean; pvcFitted?: boolean; speedKmh?: number; openSec?: number }) => {
          const sideOpen = Boolean(opts.sideOpen);
          this.truck.cargoBay = setCargoDoorTarget(this.truck.cargoBay, "rear_tailgate", opts.rearOpen ? "open" : "closed");
          this.truck.cargoBay = setCargoDoorTarget(this.truck.cargoBay, "curbside_right_sliding", sideOpen ? "open" : "closed");
          this.truck.cargoBay = {
            ...this.truck.cargoBay,
            doors: {
              ...this.truck.cargoBay.doors,
              rear_tailgate: { ...this.truck.cargoBay.doors.rear_tailgate, openRatio01: opts.rearOpen ? 1 : 0 },
              curbside_right_sliding: { ...this.truck.cargoBay.doors.curbside_right_sliding, openRatio01: sideOpen ? 1 : 0 },
            },
          };
          const t2 = this.getActiveTier2Visual();
          if (t2) {
            t2.setRearDoorsOpen(opts.rearOpen ? 1 : 0);
            t2.setCurbDoorOpen(sideOpen ? 1 : 0);
          }
          this.m8DoorIngress = createInitialDoorIngressState({
            rearDoorOpen: opts.rearOpen,
            sideDoorOpen: sideOpen,
            pvcStripCurtainFitted: opts.pvcFitted ?? true,
            vehicleSpeedKmh: opts.speedKmh ?? Math.abs(this.truck.speed) * 3.6,
            continuousOpenSec: opts.openSec ?? 0,
          });
          this.ensureM8Craft()?.syncVehicleOverlays({
            isT2bReefer: this.activeFleetTier === "TIER_2B_REEFER_DUAL",
            rearDoorOpen: opts.rearOpen,
            sideDoorOpen: sideOpen,
            pvcCurtainFitted: opts.pvcFitted ?? true,
          });
          this.renderHud();
          return this.m8DoorIngress;
        },
        stepDoorIngress: (ambientC: number, humidityPct: number, dtSec: number) => {
          this.m8DoorIngress = stepDoorOpenIngress(this.m8DoorIngress, ambientC, humidityPct, dtSec);
          this.m8ThermalState = stepDualZoneThermal(this.m8ThermalState, {
            ambientTempC: ambientC,
            doorIngressFrozenWatts: this.m8DoorIngress.frozenIngressWatts,
            doorIngressChilledWatts: this.m8DoorIngress.chilledIngressWatts,
            doorHumidityPct: humidityPct,
          }, dtSec);
          this.m6WorldCraft?.updateReeferLedDecal(this.m8ThermalState.frozen.coreTempC, this.m8ThermalState.chilled.coreTempC, this.m8DoorIngress.timerBand !== "green" || this.m8DoorIngress.latchForgotOpenAlarm);
          this.renderHud();
          return { door: this.m8DoorIngress, thermal: this.m8ThermalState };
        },
        getThermalState: () => this.m8ThermalState,
        getDoorState: () => this.m8DoorIngress,
        getUnifiedHudSnapshot: (opts?: { gear?: DrivetrainGear; inPitStop?: boolean; requestedBeam?: HeadlightBeamMode; oncomingDistM?: number | null; streetLit?: boolean; boreIntoM?: number; boreExitM?: number | null }) => {
          const gs = this.getCanonicalGearState();
          const gearMap: Record<number, DrivetrainGear> = { [-1]: "R", 0: "P", 1: "1", 2: "2", 3: "3", 4: "D", 5: "D" };
          return buildM8UnifiedHudSnapshot(
            {
              gear: opts?.gear ?? gearMap[gs.gearNumber] ?? "D",
              speedKmh: gs.speedKmh,
              engineRpm: gs.isParked ? 750 : 2100,
              fuelPct: this.getActiveFuelPct(),
              gradePct: this.mountainGradePct,
              inPitStop: opts?.inPitStop ?? this.isAtEastOilPitStop(),
              clockMin: this.m8LastClockMin,
              requestedBeam: opts?.requestedBeam ?? this.m8RequestedBeam,
              oncomingTrafficDistM: opts?.oncomingDistM ?? this.m8OncomingDistM,
              streetLitUrbanZone: opts?.streetLit ?? this.m8StreetLitZone,
            },
            {
              mode: this.m8ThermalState.reeferMode,
              frozenAirTempC: this.m8ThermalState.frozen.airTempC,
              frozenCoreTempC: this.m8ThermalState.frozen.coreTempC,
              chilledAirTempC: this.m8ThermalState.chilled.airTempC,
              chilledCoreTempC: this.m8ThermalState.chilled.coreTempC,
              frozenStage: this.m8ThermalState.frozen.stage,
              chilledStage: this.m8ThermalState.chilled.stage,
              doorAlarmActive: this.m8DoorIngress.latchForgotOpenAlarm,
              extraFuelLph: this.m8LastParasiticLoad.extraFuelLph,
            },
            {
              inTunnelBore: this.tunnelCompliance.inTunnelBore,
              tunnelNameZhTw: "玉長隧道",
              heading: "eastbound",
              boreLengthM: YUCHANG_TUNNEL_BORE_LENGTH_M,
              distanceIntoBoreM: opts?.boreIntoM ?? this.tunnelCompliance.distanceInsideBoreM,
              distanceSinceExitM: opts?.boreExitM ?? null,
            },
            {
              activeWaveId: this.m8ActiveWaveId ?? "yuchang_night_crossing",
              nextStopNameZhTw: "玉里鎮公有市場",
              remainingRouteMeters: 1420,
            },
          );
        },
        computeNocturnalLum: (clockMin: number) => computeNocturnalLuminanceSchedule(clockMin),
        computeNightEyeAdaptation: (inBore: boolean, boreLenM: number, intoM: number, exitM: number | null) =>
          computeNightTunnelEyeAdaptation({ inTunnelBore: inBore, boreLengthM: boreLenM, distanceIntoBoreM: intoM, distanceSinceExitM: exitM }),
        evalBeamCompliance: (beam: HeadlightBeamMode, inBore: boolean, oncomingM: number | null, streetLit: boolean) =>
          evaluateHeadlightBeamCompliance(beam, inBore, oncomingM, streetLit),
        showSettlement: (opts: { waveId: NightWaveId; deliveredOnTime?: boolean; stopsOverride?: readonly StopExcursionIntegral[]; compressorFuelLiters?: number; usedDongyouPrecool?: boolean }) =>
          this.showM8ColdChainSettlement(opts),
        evalExcursionSla: (stops: readonly StopExcursionIntegral[], baseFreightNtd: number, onTime: boolean, fuelL: number, usedPrecool: boolean) => {
          const outcome = computeColdChainSlaOutcome({ stops, baseFreightNtd, deliveredOnTime: onTime, compressorFuelLiters: fuelL, usedDongyouPrecool: usedPrecool });
          return { outcome, ledger: computeColdChainSettlementLedger(outcome) };
        },
        migrateLegacyV1: (v1: CourierCareerV1LegacyRecord) => migrateM8CareerV1ToV2(v1),
        roundTripCareerV2: (rec: CourierCareerV2Record) => {
          const json = serializeM8CareerV2(rec);
          return { json, parsed: deserializeM8CareerV2(json) };
        },
        getCareerV2: () => this.m8CareerV2,
        getCabClusterReeferText: () => this.m4Cockpit?.atlas.getLastClusterReeferText() ?? null,
      },
      m9: {
        setLobbyTyphoonTab: (seed = 20261222, elapsedSec = 980) => {
          this.m9Seed = seed;
          this.m9ElapsedSec = elapsedSec;
          this.m9Weather = sampleTyphoonWeather(seed, elapsedSec);
          this.m9ClosureGraph = evaluateCorridorClosureGraph(this.m9Weather, this.m9ManualOverrides);
          this.lobbyUi.setM9TyphoonContext(seed, elapsedSec);
          this.lobbyUi.setActiveTab("typhoon");
        },
        activateWave: (waveId: string, elapsedSec = 980) => {
          this.activateM9TyphoonWave(waveId, elapsedSec);
          return this.m9DetourPlan;
        },
        setTyphoonActive: (active: boolean, elapsedSec?: number) => {
          this.m9TyphoonActive = active;
          if (typeof elapsedSec === "number") this.m9ElapsedSec = elapsedSec;
          this.m9Weather = sampleTyphoonWeather(this.m9Seed, this.m9ElapsedSec);
          this.m9ClosureGraph = evaluateCorridorClosureGraph(this.m9Weather, this.m9ManualOverrides);
          if (!active) this.m9Craft?.hideAll();
          this.renderHud();
        },
        sampleWeather: (seed: number, elapsedSec: number) => sampleTyphoonWeather(seed, elapsedSec),
        sampleTimeline: (seed: number, durSec: number, stepSec: number) => sampleTyphoonTimelineSeries(seed, durSec, stepSec),
        evalClosures: (weather?: TyphoonWeatherSnapshot, overrides?: ManualCorridorOverrides) =>
          evaluateCorridorClosureGraph(weather ?? this.m9Weather, overrides ?? this.m9ManualOverrides),
        verifyTransverseReachability: (edges?: CorridorGraphSnapshot["edges"]) =>
          verifyTransverseReachability(edges ?? this.m9ClosureGraph.edges),
        planDetour: (req: ActiveRouteRequest, graph?: CorridorGraphSnapshot) =>
          planRockfallDetour(req, graph ?? this.m9ClosureGraph),
        solveShortestPath: (start: Parameters<typeof solvePassableShortestPath>[1], goal: Parameters<typeof solvePassableShortestPath>[2]) =>
          solvePassableShortestPath(this.m9ClosureGraph, start, goal),
        setDetourOverride: (overrides: ManualCorridorOverrides, req?: ActiveRouteRequest) => {
          this.m9ManualOverrides = overrides;
          this.m9ClosureGraph = evaluateCorridorClosureGraph(this.m9Weather, overrides);
          if (req) this.m9DetourPlan = planRockfallDetour(req, this.m9ClosureGraph);
          this.renderHud();
          return this.m9DetourPlan;
        },
        setPortalAndBridgeContext: (opts: { portalZone?: PortalShearZone; distPastPortalM?: number; bridgeZone?: CoastalBridgeZone; submergedApronMm?: number; speedKmh?: number; tireWear01?: number; tirePressureKpa?: number }) => {
          if (opts.portalZone !== undefined) this.m9PortalZone = opts.portalZone;
          if (opts.distPastPortalM !== undefined) this.m9PortalDistM = opts.distPastPortalM;
          if (opts.bridgeZone !== undefined) this.m9BridgeZone = opts.bridgeZone;
          if (opts.submergedApronMm !== undefined) this.m9SubmergedApronMm = opts.submergedApronMm;
          if (opts.tireWear01 !== undefined) this.m9TireWear01 = opts.tireWear01;
          if (opts.tirePressureKpa !== undefined) this.m9TirePressureKpa = opts.tirePressureKpa;
          this.m9CrosswindOut = stepCrosswindFromWeather(this.m9Weather, {
            vehicleClass: this.fleetTierToM9Class(),
            cargoFillRatio: 0.85,
            vehicleSpeedKmh: opts.speedKmh ?? Math.max(0, Math.abs(this.truck.speed) * 3.6),
            vehicleHeadingDeg: (this.truck.yaw * 180) / Math.PI,
            dtSec: 0.25,
            bridgeZone: this.m9BridgeZone,
            portalZone: this.m9PortalZone,
            distancePastPortalM: this.m9PortalDistM,
          });
          this.m9WetOut = stepWetHydroplaneTraction({
            state: this.m9WetState,
            dtSec: 1.0,
            rainRateMmPerHr: this.m9Weather.rainRateMmPerHr,
            drainageEfficiency01: 0.55,
            speedKmh: opts.speedKmh ?? Math.max(0, Math.abs(this.truck.speed) * 3.6),
            tireWear01: this.m9TireWear01,
            tirePressureKpa: this.m9TirePressureKpa,
            submergedApronDepthMm: this.m9SubmergedApronMm,
          });
          this.m9WetState = this.m9WetOut.nextState;
          this.renderHud();
          return { crosswind: this.m9CrosswindOut, wet: this.m9WetOut };
        },
        setSingleLaneCountdown: (countdownSec: number | null, slaGraceSec: number | null = null) => {
          this.m9GateCountdownSec = countdownSec;
          this.m9GateSlaGraceSec = slaGraceSec;
          this.renderHud();
        },
        setAmbientTrafficVisible: (vis: boolean) => {
          this.livingStreetscape?.ambientTrafficMesh.setEnabled(vis);
          this.livingStreetscape?.ambientTrafficLampsMesh.setEnabled(vis);
          this.livingStreetscape?.ambientTrafficBlinkersMesh.setEnabled(vis);
          this.livingStreetscape?.ambientTrafficBrakeMesh.setEnabled(vis);
        },
        computePortalShear: (zone: PortalShearZone, distM: number) => computePortalShearProfile(zone, distM),
        evalReliefEligibility: (waveId: string, vClass: CourierVehicleClass, beaufortOrWeather?: TyphoonWeatherSnapshot | { windSpeedMs: number }) =>
          evaluateReliefEligibility(waveId, vClass, beaufortOrWeather ?? this.m9Weather),
        getFleetCatalogSummary: () => getFleetCatalogSummary(),
        listWaves: () => EMERGENCY_RELIEF_WAVES,
        quotePay: (waveId: string, vClass: CourierVehicleClass, beaufort: Parameters<typeof quoteReliefDispatchPay>[0]["beaufort"], detourExtraKm = 0) =>
          quoteReliefDispatchPay({ waveId, vehicleClass: vClass, beaufort, detourExtraKm }),
        ensureCraft: () => this.ensureM9Craft(),
        stageTa11aRockfall: (edgeId?: string, frac?: number) => {
          const craft = this.ensureM9Craft();
          craft?.ensureStormRainCurtain();
          return craft?.stageTa11aRockfallGateAt(this.world, edgeId, frac) ?? null;
        },
        stageSingleLaneGate: (edgeId?: string, frac?: number, phase?: AlternatingSignalPhase) => {
          const craft = this.ensureM9Craft();
          craft?.ensureStormRainCurtain();
          return craft?.stageTa11SingleLaneGateAt(this.world, edgeId, frac, phase) ?? null;
        },
        stageWaveSpray: (edgeId?: string, frac?: number) => {
          const craft = this.ensureM9Craft();
          craft?.ensureStormRainCurtain();
          return craft?.stageCoastalWaveSprayAt(this.world, edgeId, frac) ?? null;
        },
        stageWindSock: (edgeId: string, frac: number, latOffset: number, label: string, poleHeightM?: number) =>
          this.ensureM9Craft()?.stagePortalWindSockAt(this.world, edgeId, frac, latOffset, label, poleHeightM) ?? null,
        stageYuliShelter: (edgeId?: string, frac?: number) => {
          const craft = this.ensureM9Craft();
          craft?.ensureStormRainCurtain();
          return craft?.stageYuliShelterDropAt(this.world, edgeId, frac) ?? null;
        },
        stageHarborEvac: (edgeId?: string, frac?: number) => {
          const craft = this.ensureM9Craft();
          craft?.ensureStormRainCurtain();
          return craft?.stageHualienHarborEvacAt(this.world, edgeId, frac) ?? null;
        },
        stepCraft: (dt: number) => {
          this.m9Craft?.step(dt, this.truck.x, this.truck.y, this.truck.z, {
            typhoonActive: this.m9TyphoonActive,
            inTunnelBore: this.tunnelCompliance.inTunnelBore,
            windSpeedMs: this.m9Weather.gustWindMs,
            windDirRad: (this.m9Weather.windDirectionDeg * Math.PI) / 180,
            rainRateMmPerHr: this.m9Weather.rainRateMmPerHr,
          });
        },
        setCraftForceVisible: (v: boolean) => this.m9Craft?.setForceVisible(v),
        hideCraft: () => this.m9Craft?.hideAll(),
        craftAudit: () => this.m9Craft?.getAudit() ?? null,
        showSettlement: (opts?: { waveId?: string; detourExtraKm?: number; windRainDamageRatio01?: number; rawLateMinutes?: number; forceMajeureActive?: boolean }) =>
          this.showM9TyphoonSettlement(opts),
        migrateV2ToV3: (v2Payload: CareerProfilePayloadV2) =>
          migrateCareerV2ToV3(JSON.parse(serializeCareerV2(v2Payload))),
        roundTripV3: (v3Payload: CareerProfilePayloadV3) => {
          const json = serializeCareerV3(v3Payload, "tts.courier.career.v2");
          return { json, res: deserializeCareerSave(json) };
        },
        deserializeSave: (raw: unknown) => deserializeCareerSave(raw),
        getCareerV3: () => this.m9CareerV3,
        getState: () => ({
          active: this.m9TyphoonActive,
          waveId: this.m9ActiveWaveId,
          weather: this.m9Weather,
          closureGraph: this.m9ClosureGraph,
          detourPlan: this.m9DetourPlan,
          crosswind: this.m9CrosswindOut,
          wet: this.m9WetOut,
          receipt: this.m9LastReceipt,
        }),
      },
      m10: {
        setLobbySouthAudioTab: () => {
          this.lobbyUi.setM10AudioContext(this.m10Audio.getSettings(), this.m10Audio.getTelemetry());
          this.lobbyUi.setActiveTab("south_audio");
        },
        activateWave: (waveId: SouthernWaveId) => this.activateM10SouthernWave(waveId),
        listWaves: () => listSouthernMissionWaves(),
        planTour: (opts?: Parameters<typeof planSouthCorridorTour>[0]) => planSouthCorridorTour(opts),
        auditTopology: () => auditTaitungCorridorTopology(),
        auditCraftBudget: () => auditSouthernCraftBudget(),
        listDepots: () => SOUTHERN_DEPOT_CATALOG,
        listLandmarks: () => SOUTHERN_LANDMARK_CATALOG,
        listCorridorNodes: () => TAITUNG_CORRIDOR_NODES,
        listCorridorSegments: () => TAITUNG_CORRIDOR_SEGMENTS,
        findRoute: (a: string, b: string) => findCorridorRoute(a, b, "fastest_eta"),
        stageZone: (zoneId: SouthernLandmarkZoneId) => {
          const craft = this.ensureM10Craft();
          if (!craft) return null;
          craft.setForceVisibleZone(zoneId);
          const anc =
            zoneId === "guanshan"
              ? craft.stageGuanshanZone(this.world)
              : zoneId === "luye_highland"
                ? craft.stageLuyeHighlandZone(this.world)
                : zoneId === "taitung_city_south_hub"
                  ? craft.stageTaitungCityZone(this.world)
                  : craft.stageFugangHarborZone(this.world);
          this.m10Active = true;
          this.m10StagedZoneId = zoneId;
          if (anc && typeof this.world.chunkStreamer.refreshKeepoutFoliage === "function") {
            this.world.chunkStreamer.refreshKeepoutFoliage(anc.x, anc.z);
          }
          this.renderHud();
          return anc ? { zoneId: anc.zoneId, x: anc.x, y: anc.y, z: anc.z, yaw: anc.yaw } : null;
        },
        hideAllZones: () => {
          this.m10Active = false;
          this.m10StagedZoneId = null;
          this.m10Craft?.hideAll();
          this.renderHud();
        },
        setManifestTitle: (titleZh: string) => {
          this.missionTitleZh = titleZh;
          this.renderHud();
        },
        refreshFoliageAt: (x: number, z: number) => {
          this.world.chunkStreamer.refreshKeepoutFoliage?.(x, z);
        },
        craftAudit: () => this.m10Craft?.getAudit() ?? null,
        v20Audit: () => this.m10Craft?.getV20Audit() ?? null,
        waitForLockerGlb: (ms = 15000) => this.ensureM10Craft()?.waitForLockerGlb(ms) ?? Promise.resolve(false),
        waitForArchGlbs: (ms = 20000) => this.ensureM10Craft()?.waitForArchGlbs(ms) ?? Promise.resolve({ loaded: [], pending: [], failed: [] }),
        stageQilouRow: (edgeId = "e_conn_north_hualien", frac = 0.33) => {
          const craft = this.ensureM10Craft();
          const row = craft?.stageQilouStreetRow(this.world, edgeId, frac) ?? null;
          if (row && typeof this.world.chunkStreamer.refreshKeepoutFoliage === "function") {
            this.world.chunkStreamer.refreshKeepoutFoliage(row.x, row.z);
          }
          return row;
        },
        releaseQilouRow: () => {
          this.m10Craft?.releaseQilouStreetRow();
        },
        setShorePower: (connected: boolean) => {
          this.m10ShorePowerConnected = connected;
          this.m10Craft?.setShorePowerConnected(connected);
          if (connected) this.m10Audio.triggerCue("shore_power_plug");
          this.renderHud();
        },
        setAudioPreset: (preset: AudioPresetId) => {
          const next = this.m10Audio.setPreset(preset);
          this.persistM10AudioSettings(next);
          this.renderHud();
          return next;
        },
        setBusVolume: (busId: AudioBusId, vol01: number) => {
          const next = this.m10Audio.setBusVolume(busId, vol01);
          this.persistM10AudioSettings(next);
          this.renderHud();
          return next;
        },
        setBusMuted: (busId: AudioBusId, muted: boolean) => {
          const next = this.m10Audio.setBusMuted(busId, muted);
          this.persistM10AudioSettings(next);
          this.renderHud();
          return next;
        },
        setMasterMuted: (muted: boolean) => {
          const next = this.m10Audio.setMasterMuted(muted);
          this.persistM10AudioSettings(next);
          this.renderHud();
          return next;
        },
        triggerCue: (cueId: FoleyCueId, gainScale = 1.0) => {
          const pool = this.m10Audio.triggerCue(cueId, gainScale);
          this.renderHud();
          return pool;
        },
        listFoleyCues: () => listAllFoleyCueRecipes(),
        stepAudio: (dtSec: number, eng: Parameters<M10WebAudioEngine["step"]>[1], w: Parameters<M10WebAudioEngine["step"]>[2]) => {
          const t = this.m10Audio.step(dtSec, eng, w);
          this.renderHud();
          return t;
        },
        unlockAudio: () => this.m10Audio.unlockFromUserGesture(),
        renderOfflineAcousticProbe: (durSec?: number, sr?: number) => this.m10Audio.renderOfflineAcousticProbe(durSec, sr),
        getAudioState: () => this.m10Audio.getState(),
        showSettlement: (opts?: Parameters<CourierManager["showM10SouthernSettlement"]>[0]) => this.showM10SouthernSettlement(opts),
        migrateV4: (raw: unknown) => migrateCareerSaveToV4(raw),
        saveV4ToStorage: () => {
          try {
            this.getSafeLocalStorage()?.setItem(CAREER_STORAGE_KEY_V4, serializeCareerSaveV4(this.m10CareerV4));
            return this.m10CareerV4;
          } catch {
            return null;
          }
        },
        getCareerV4: () => this.m10CareerV4,
        getState: () => ({
          active: this.m10Active,
          waveId: this.m10WaveId,
          shorePowerConnected: this.m10ShorePowerConnected,
          settlement: this.m10LastSettlement,
          audio: this.m10Audio.getState(),
          craft: this.m10Craft?.getAudit() ?? null,
        }),
      },
      m11: {
        setLobbySouthLinkTab: () => {
          this.syncM11LobbyContext();
          this.lobbyUi.setActiveTab("southlink");
        },
        activateWave: (waveId: SouthLinkWaveId) => this.activateM11SouthLinkWave(waveId),
        listWaves: () => SOUTH_LINK_DISPATCH_WAVES,
        listDepots: () => SOUTH_LINK_DEPOTS,
        listLandmarks: () => SOUTH_LINK_LANDMARKS,
        auditTopology: () => validateSouthLinkTopologyInvariants(),
        auditCraftBudget: () => auditSouthLinkLandmarksAndDepots(),
        planRoute: (a: Parameters<typeof planSouthLinkRoute>[0], b: Parameters<typeof planSouthLinkRoute>[1]) => planSouthLinkRoute(a, b),
        evalLod: (pos: Parameters<typeof evaluateAllSouthLinkZonesLod>[0]) => evaluateAllSouthLinkZonesLod(pos),
        generateDaily: (dateIso: string) => generateDailyDispatchChallenge(dateIso),
        stageZone: (zoneId: SouthLinkZoneId) => {
          this.m10Craft?.hideAll();
          const craft = this.ensureM11Craft();
          if (!craft) return null;
          craft.setForceVisibleZone(zoneId);
          const anc = craft.stageZone(this.world, zoneId);
          this.m11Active = true;
          this.m11StagedZoneId = zoneId;
          this.lastNavGuidance = this.makeM11NavGuidance(zoneId);
          this.m4Cockpit?.atlas.updateLiveGpsMiniMap(this.lastNavGuidance);
          const deckDy = zoneId === "jinlun_viaduct" ? 11.42 : 0.16;
          this.activeLandmarkDeck = {
            x: anc.x,
            y: anc.y + deckDy - 0.12,
            z: anc.z,
            rx: zoneId === "jinlun_viaduct" ? 48 : 30,
            rz: zoneId === "jinlun_viaduct" ? 120 : zoneId === "caopu_tunnel" ? 92 : 30,
          };
          if (zoneId === "caopu_tunnel") {
            this.m11CaopuTunnelReverbWet = 0.91;
            this.m11CaopuHeadlightsRequired = true;
          } else {
            this.m11CaopuTunnelReverbWet = 0.0;
            this.m11CaopuHeadlightsRequired = false;
          }
          if (typeof this.world.chunkStreamer.refreshKeepoutFoliage === "function") {
            this.world.chunkStreamer.refreshKeepoutFoliage(anc.x, anc.z);
          }
          this.renderHud();
          return { zoneId: anc.zoneId, x: anc.x, y: anc.y, z: anc.z, yaw: anc.yaw };
        },
        hideAllZones: () => {
          this.m11Active = false;
          this.m11StagedZoneId = null;
          this.m11CaopuTunnelReverbWet = 0.0;
          this.m11CaopuHeadlightsRequired = false;
          this.m11Craft?.hideAll();
          this.renderHud();
        },
        setDriveTelemetryOverride: (speedKmh: number | null) => {
          this.m11DriveTelemetrySpeedKmh = speedKmh === null ? null : Math.max(0, Math.min(70, speedKmh));
          this.renderHud();
          return this.getCanonicalGearState();
        },
        setShorePower: (connected: boolean) => {
          this.m11ShorePowerConnected = connected;
          this.m11Craft?.setShorePowerConnected(connected);
          if (connected) {
            this.m11Haptics.triggerCue("shore_power_plug");
            this.m10Audio.triggerCue("shore_power_plug");
          }
          this.renderHud();
        },
        triggerHapticCue: (cueId: HapticFoleyCueId, strength01 = 1.0) => {
          this.m11Haptics.triggerCue(cueId, strength01);
          this.m11Haptics.step({
            inLobby: false,
            isPaused: false,
            vehicleTier: this.fleetTierToM11Tier(),
            engineRpm: 2200,
            speedKmh: 58,
            throttle01: 0.5,
            brake01: 0,
            expansionJointImpulse01: 0,
            hydroplaning01: 0,
            crosswindBuffeting01: 0,
            downhillExhaustBrake01: 0,
            shorePowerConnected: this.m11ShorePowerConnected,
          });
          this.renderHud();
          return this.m11Haptics.getTelemetry();
        },
        setHapticsOverride: (override: Parameters<M11GamepadHapticsAdapter["setSyntheticOverride"]>[0]) => {
          this.m11Haptics.setSyntheticOverride(override);
          const f = this.m11Haptics.step({
            inLobby: false,
            isPaused: false,
            vehicleTier: this.fleetTierToM11Tier(),
            engineRpm: 2400,
            speedKmh: 62,
            throttle01: 0.6,
            brake01: 0,
            expansionJointImpulse01: 0,
            hydroplaning01: 0,
            crosswindBuffeting01: 0,
            downhillExhaustBrake01: 0,
            shorePowerConnected: this.m11ShorePowerConnected,
          });
          this.renderHud();
          return f;
        },
        getHapticsTelemetry: () => this.m11Haptics.getTelemetry(),
        setHapticsSettings: (patch: Partial<HapticsUserSettings>) => this.m11Haptics.setSettings(patch),
        openPhotoReplay: (opts?: { presetId?: PhotoCameraPresetId; zoneId?: SouthLinkZoneId; scrubT01?: number; hideHud?: boolean; fovDeg?: number; seedDemo?: boolean }) => {
          const rt = this.ensureM11ReplayPhoto();
          if (opts?.seedDemo) {
            rt.seedDemoTrack(
              { x: this.truck.x, y: this.truck.y, z: this.truck.z },
              this.truck.yaw,
              opts.zoneId ?? this.m11StagedZoneId ?? "jinlun_viaduct",
              this.fleetTierToM11Tier(),
            );
          }
          const snap = rt.open(opts);
          this.lobbyUi.setPhotoReplayActive(true);
          this.renderHud();
          return snap;
        },
        setPhotoPreset: (presetId: PhotoCameraPresetId) => this.ensureM11ReplayPhoto().setPreset(presetId),
        setReplayScrub: (t01: number) => this.ensureM11ReplayPhoto().setScrub(t01),
        closePhotoReplay: () => {
          this.m11ReplayPhoto?.close();
          this.lobbyUi.setPhotoReplayActive(false);
          this.renderHud();
        },
        getPhotoReplaySnapshot: () => this.ensureM11ReplayPhoto().getSnapshot(),
        showSettlement: (opts?: Parameters<CourierManager["showM11SouthLinkSettlement"]>[0]) => this.showM11SouthLinkSettlement(opts),
        migrateV5: (raw: unknown, hint?: string) => migrateCareerSaveToV5(raw, hint),
        getCareerV5: () => this.m11CareerV5,
        waitForArchGlbs: (ms = 20000) => this.ensureM11Craft()?.waitForArchGlbs(ms) ?? Promise.resolve({ loaded: [], pending: [], failed: [] }),
        craftAudit: () => this.m11Craft?.getAudit() ?? null,
        getState: () => ({
          active: this.m11Active,
          waveId: this.m11WaveId,
          stagedZoneId: this.m11StagedZoneId,
          shorePowerConnected: this.m11ShorePowerConnected,
          caopuTunnelReverbWet: this.m11CaopuTunnelReverbWet,
          caopuHeadlightsRequired: this.m11CaopuHeadlightsRequired,
          caopuHeadlightMandateZh: CAOPU_TUNNEL_HEADLIGHT_MANDATE_ZH,
          dailyChallenge: this.m11DailyChallenge,
          haptics: this.m11Haptics.getTelemetry(),
          craft: this.m11Craft?.getAudit() ?? null,
          settlement: this.m11LastSettlement,
        }),
      },
      wp3: {
        mountHeroFleet: () => {
          const cv = this.truck.compactVan;
          const fv = this.ensureFleetVisuals();
          return V20Wp3AssetsManager.forScene(this.scene).mountHeroFleet({
            scooterRoot: fv?.scooter.root ?? null,
            vanRoot: cv?.root ?? null,
            box2ARoot: fv?.boxTruck2A.root ?? null,
            reefer2BRoot: fv?.reeferTruck2B.root ?? null,
            syncVisibility: () => this.syncHeroFleetVisibility(),
          });
        },
        stageLineup: (x: number, y: number, z: number, yaw: number) =>
          V20Wp3AssetsManager.forScene(this.scene).stageFleetLineup(x, y, z, yaw, (lx, lz) => {
            // WP20.5d: rendered terrain-chunk height in lineup-local frame (for backdrop hill / retaining wall)
            const c = Math.cos(yaw), s = Math.sin(yaw);
            const wx = x + lx * c + lz * s;
            const wz = z - lx * s + lz * c;
            return this.world.terrainField.sampleGridHeight(wx, wz, CORRIDOR_GRID.xMin, CORRIDOR_GRID.zMin, CORRIDOR_GRID.cellM) - (y + 0.35);
          }),
        hideLineup: () => V20Wp3AssetsManager.forScene(this.scene).hideFleetLineup(),
        stageFoliage: (x: number, y: number, z: number, yaw: number) =>
          V20Wp3AssetsManager.forScene(this.scene).stageFoliageGrove(x, y, z, yaw, (lx, lz) => {
            const c = Math.cos(yaw), s = Math.sin(yaw);
            const wx = x + lx * c + lz * s;
            const wz = z - lx * s + lz * c;
            return this.world.getGroundHeight(wx, wz) - y;
          }, (lx, lz) => {
            // WP20.5d: rendered terrain-chunk surface (20 m corridor grid) for meshes that must hug the visible ground
            const c = Math.cos(yaw), s = Math.sin(yaw);
            const wx = x + lx * c + lz * s;
            const wz = z - lx * s + lz * c;
            return this.world.terrainField.sampleGridHeight(wx, wz, CORRIDOR_GRID.xMin, CORRIDOR_GRID.zMin, CORRIDOR_GRID.cellM) - y;
          }),
        hideFoliage: () => V20Wp3AssetsManager.forScene(this.scene).hideFoliageGrove(),
        stageTraffic: (x: number, y: number, z: number, yaw: number) =>
          V20Wp3AssetsManager.forScene(this.scene).ensureTrafficGlbsAt(x, y, z, yaw),
        stageTrafficOnEdge: (edgeId: string, startFrac: number) => {
          const edge = this.world.graph.getEdge(edgeId);
          if (!edge) return Promise.resolve();
          return V20Wp3AssetsManager.forScene(this.scene).ensureTrafficOnEdge(
            (s) => {
              const sp = this.world.graph.sampleEdgeAtS(edge, Math.min(edge.length - 4, Math.max(4, s)));
              return { x: sp.x, y: sp.y, z: sp.z, yaw: sp.yaw, rx: sp.rx, rz: sp.rz };
            },
            edge.length * startFrac,
          );
        },
        hideTraffic: () => V20Wp3AssetsManager.forScene(this.scene).hideTrafficShowcase(),
        playCourierAnim: (name: CourierAnimName) =>
          V20Wp3AssetsManager.forScene(this.scene).playCourierAnim(name),
        waitAll: (ms = 25000) => V20Wp3AssetsManager.forScene(this.scene).waitAll(ms),
        audit: () => V20Wp3AssetsManager.forScene(this.scene).getAudit(),
      },
      m4: {
        setPerspective: (mode: CameraPerspectiveMode) => this.setPerspectiveMode(mode),
        getPerspective: () => this.perspectiveMode,
        setWiperMode: (mode: WiperSpeedMode) => {
          this.wiperMode = mode;
          this.renderHud();
        },
        forceWiperMidSweep: (mode: WiperSpeedMode = "high", wetness01 = 0.88) =>
          this.ensureM4Cockpit()?.forceWiperMidSweep(mode, wetness01) ?? null,
        parkWipers: () => this.ensureM4Cockpit()?.parkWipers() ?? null,
        setAaShowcaseOverride: (
          ov: Parameters<M4CockpitRig["setAaShowcaseOverride"]>[0],
        ) => this.ensureM4Cockpit()?.setAaShowcaseOverride(ov),
        getRig: () => this.ensureM4Cockpit(),
        getCockpitCameraPose: () => {
          const rig = this.ensureM4Cockpit();
          if (!rig) return null;
          const out = rig.update({
            tierId: this.activeFleetTier,
            perspective: this.perspectiveMode,
            steerRad: this.truck.physics.steerAngle,
            speedKmh: Math.abs(this.truck.speed) * 3.6,
            rainIntensity01: this.surfaceCondition === "dry" ? 0 : 0.9,
            wiperMode: this.wiperMode,
            headlightsOn: this.truck.physics.lightsOn,
            blinkerLeftOn: this.truck.physics.blinker === "left",
            blinkerRightOn: this.truck.physics.blinker === "right",
            tailLiftLocked: this.truck.throttleLockedByTailLift,
            dtSec: 0,
            vehicleX: this.truck.x,
            vehicleY: this.truck.y,
            vehicleZ: this.truck.z,
            vehicleYaw: this.truck.yaw,
            skyHorizonRgb: this.getMirrorSkyHorizonRgb(),
            isNight: (this.m4World?.lastSample.emissiveAutoFactor ?? 0) >= 0.5,
          });
          return {
            eye: [out.eyeWorld.x, out.eyeWorld.y, out.eyeWorld.z],
            target: [out.targetWorld.x, out.targetWorld.y, out.targetWorld.z],
            fovRad: (out.pose.fovDeg * Math.PI) / 180,
            cullExteriorCargo: out.cullExteriorCargo,
            pose: out.pose,
            wiper: rig.getWiperState(),
          };
        },
        injectSyntheticGamepad: (inj: SyntheticGamepadInjection | null) => {
          this.gamepadBridge.setSyntheticState(inj);
          if (inj) this.showGamepadGlyphsHud = true;
          this.renderHud();
        },
        forceGamepadProfile: (profileId: GamepadProfileId) => {
          const g = this.gamepadBridge.forceProfile(profileId);
          this.showGamepadGlyphsHud = true;
          this.renderHud();
          return g;
        },
        pollGamepadNow: (speedKmh: number, tailLiftLocked = false) =>
          this.gamepadBridge.poll(speedKmh, tailLiftLocked),
        getGamepadGlyphs: () => this.gamepadBridge.getGlyphs(),
        setShowGamepadGlyphs: (v: boolean) => {
          this.showGamepadGlyphsHud = v;
          this.renderHud();
        },
        cockpitAudits: () => {
          const rig = this.ensureM4Cockpit();
          // M6.0: Verify `FUEL 78%` sits cleanly above steering wheel rim top (>= 8 px equivalent in 1P cluster!)
          let cockpitFuelLabelClearOfSteeringRim = false;
          if (rig) {
            // Cluster box: center y=-0.120, height=0.19 -> bottom y=-0.215, top y=-0.025 (canvas y=0..256)
            // M6.4b: FUEL 78% drawn at canvas y=148 (bottom ~150) inside compact LCD box y=70..160
            // Steering wheel pivot: y=-0.288, rim radius 0.17+0.017=0.187 tilted -0.42 rad
            const clusterBottomY = -0.025 - (150 / 256) * 0.19;
            const clusterZ = 0.49;
            const rimTopY = -0.288 + (0.17 + 0.017) * Math.cos(0.42);
            const rimZ = 0.42 - (0.17 + 0.017) * Math.sin(0.42);
            // Eye is near (0, +0.12, 0.0) in cab1pRoot local space (`eyeOffsetLocal.y - 0.12`)
            const eyeY = 0.12;
            const slopeFuel = (clusterBottomY - eyeY) / clusterZ;
            const slopeRim = (rimTopY - eyeY) / rimZ;
            cockpitFuelLabelClearOfSteeringRim = slopeFuel > slopeRim + 0.02;
          }
          return {
            cockpit1pInteriorVisible: !!(
              rig &&
              (this.activeFleetTier === "TIER_0_SCOOTER_125"
                ? rig.scooter1pRoot.isEnabled()
                : rig.cab1pRoot.isEnabled())
            ),
            cockpitWiperSweepDeltaRad: Number((rig?.getMaxWiperBladeAngleRad() ?? 0).toFixed(4)),
            cockpitMirrorRttActiveDraws: rig?.getMirrorRttActiveDraws() ?? 0,
            exteriorCargoCulledIn1p: this.exteriorCargoCulledIn1p,
            cockpitFuelLabelClearOfSteeringRim,
          };
        },
        setClockAndWeather: (clockMinutes: number, weatherKind: WeatherKind, inTunnel = false) =>
          this.ensureM4World()?.setClockAndWeather(clockMinutes, weatherKind, inTunnel) ?? null,
        getDiurnalSample: () => this.ensureM4World()?.lastSample ?? null,
        diurnalNightEmissiveActive: () => (this.ensureM4World()?.lastSample.emissiveAutoFactor ?? 0) >= 0.9,
        getHualienBeaconStatus: () => this.ensureM4World()?.getHualienBeaconStatus() ?? { visible: false, flareEnabled: false, emissiveAutoFactor: 0, activeAtDusk: false },
        syncManifestToZone: (zoneId: LandmarkZoneId | "cvs_guangfu") => this.syncManifestToZone(zoneId),
        getManifestSummary: () => {
          const rows = this.customHudStops ?? this.stops;
          return {
            missionTitleZh: this.missionTitleZh,
            activeStopIndex: this.activeStopIndex,
            activeStop: rows[this.activeStopIndex] ?? null,
            rowsCount: rows.length,
          };
        },
        setHandoffStage: (stage: HandoffStage) => {
          this.handoffStage = stage;
        },
        getLandmarkPositions: () => EAST_TAIWAN_M4_LANDMARKS.map((l) => ({ ...l })),
        getLandmarkStatus: () => {
          const w = this.ensureM4World();
          if (!w) return null;
          const activeNodes: string[] = [];
          for (const [id, node] of w.landmarkRoots.entries()) {
            if (node.isEnabled()) activeNodes.push(id);
          }
          return { proximity: w.lastProximity, activeNodes };
        },
        teleportNearLandmark: (id: LandmarkZoneId, offsetDistM = 46, yawRad = 0, lateralOffsetM = 0) => {
          this.dismissLobby();
          const spec = EAST_TAIWAN_M4_LANDMARKS.find((l) => l.id === id);
          if (!spec) return null;
          const w = this.ensureM4World();
          this.world.ensureLoadedAround(spec.centerXZ.x, spec.centerXZ.z);
          // Sample a 9-point grid across the landmark footprint so NO hillside terrain pokes through the apron!
          const sampleR = id === "hualien_port" ? 44 : id === "chishang_paddies" ? 36 : 28;
          let maxGroundY = id === "chishang_paddies" ? 0 : 1.8;
          for (const dx of [-sampleR, 0, sampleR]) {
            for (const dz of [-sampleR * 0.65, 0, sampleR * 0.65]) {
              const gy = this.world.getGroundHeight(spec.centerXZ.x + dx, spec.centerXZ.z + dz);
              if (Number.isFinite(gy) && gy > maxGroundY) maxGroundY = gy;
            }
          }
          const deckBaseY = id === "hualien_port" ? maxGroundY + 1.2 : maxGroundY + 0.2;
          const node = w?.landmarkRoots.get(id);
          if (node) {
            node.position.set(spec.centerXZ.x, deckBaseY, spec.centerXZ.z);
            node.setEnabled(true);
          }
          const lx = spec.centerXZ.x + lateralOffsetM;
          const lz = spec.centerXZ.z - offsetDistM;
          this.world.ensureLoadedAround(lx, lz);
          // Match exact top deck height of each landmark apron/lane so ALL tires sit flush!
          const ly = id === "chenggong_harbor" || id === "hualien_port"
            ? deckBaseY + 0.60
            : id === "chishang_paddies"
              ? deckBaseY + 0.34
              : deckBaseY;
          this.activeLandmarkDeck = {
            x: spec.centerXZ.x,
            z: spec.centerXZ.z,
            rx: id === "hualien_port" ? 46 : id === "chishang_paddies" ? 46 : 34,
            rz: id === "hualien_port" ? 30 : id === "chishang_paddies" ? 48 : 20,
            y: ly,
          };
          this.truck.physics.setPose(lx, lz, yawRad, () => ly, true);
          this.truck.speed = 0;
          this.truck.physics.speed = 0;
          this.truck.physics.pitch = 0;
          this.truck.physics.roll = 0;
          this.truck.pitch = 0;
          this.truck.roll = 0;
          this.truck.x = lx;
          this.truck.y = ly;
          this.truck.z = lz;
          this.truck.yaw = yawRad;
          this.truck.tractorRoot.position.set(lx, ly + 0.12, lz);
          this.truck.tractorRoot.rotation.set(0, yawRad, 0);
          this.syncManifestToZone(id);
          return { center: spec.centerXZ, truck: { x: lx, y: ly, z: lz }, spec };
        },
        getNpcInteractions: () => this.ensureM4World()?.lastNpcStates ?? [],
        getCvsDoorAperture: () => {
          const w = this.ensureM4World();
          const cvsNpc = w?.lastNpcStates.find((n) => n.stopId.includes("CVS"));
          return Math.max(cvsNpc?.cvsDoorAperture01 ?? 0, w?.maxCvsDoorAperture01 ?? 0);
        },
      },
      getReeferState: () => this.reeferState,
      getTailLiftStatus: () => this.tailLiftStatus,
      throttleLockedByTailLift: () => this.truck.throttleLockedByTailLift,
      setHazard: (on: boolean) => {
        this.truck.physics.blinker = on ? "hazard" : "off";
        this.truck.physics.blinkerFlashOn = on;
        this.truck.updateLightsAndSignals(0);
        this.renderHud();
      },
      forceParkingAlert: (zone: CurbZoneType, hazardOn: boolean, dwellSec = 25, vehClass: "compact_van" | "scooter" = "compact_van") => {
        this.parkingState = createCurbParkingJudgeState(20261221);
        const r = stepCurbParkingJudge(this.parkingState, {
          dtSeconds: dwellSec,
          zoneType: zone,
          zoneId: `DBG-${zone}`,
          vehicleClass: vehClass,
          speedMps: 0,
          hazardFlashersOn: hazardOn,
        });
        this.parkingState = r.state;
        this.lastParkingAlerts = r.hudAlerts;
        this.renderHud();
        return r;
      },
      scooterVanCargoHidden: () => {
        const prevTier = this.activeFleetTier;
        this.setFleetTier("TIER_0_SCOOTER_125");
        const cartons = this.scene.meshes.find((m) => m.name === "compactVan_cargoCartons");
        const trolley = this.scene.meshes.find((m) => m.name === "compactVan_trolley");
        const hidden = (!cartons || !cartons.isEnabled()) && (!trolley || !trolley.isEnabled());
        this.setFleetTier(prevTier);
        return hidden;
      },
      exitCab: () => this.handleCabToggleF(),
      forceOnFootAt: (pos: Vec3, yaw: number, persp: "first_person" | "third_person" = "third_person") => {
        this.onFoot.forceOnFootAt(pos, yaw, persp);
        this.onFoot.primaryPromptE = null;
        this.onFoot.cabPromptF = null;
        this.renderHud();
      },
      forceInCab: () => {
        this.onFoot.forceInCab({ x: this.truck.x, y: this.truck.y, z: this.truck.z }, this.truck.yaw);
        this.onFoot.primaryPromptE = null;
        this.onFoot.cabPromptF = null;
        this.renderHud();
      },
      setCodVisible: (v: boolean, due = 1340) => {
        this.codVisible = v;
        this.codDueNtd = due;
        this.renderHud();
      },
      giveCodChange: (d: TwDenomination) => this.handleCodQuickChange(d),
      giveHeldParcel: (idx = 0) => {
        const p = this.manifest.outboundParcels[idx % this.manifest.outboundParcels.length]!;
        this.onFoot.heldParcels = [p];
        this.onFoot.syncVisualPose();
        this.renderHud();
        return p.trackingId;
      },
      clearHeldParcels: () => {
        this.onFoot.heldParcels = [];
        this.onFoot.syncVisualPose();
        this.renderHud();
      },
      scanBarcode: () => this.triggerBarcodeScanComplete(),
      verifyDropPhoto: (pos: Vec3) => {
        const st = this.stops[this.activeStopIndex]!;
        const zone = st.drySafeZone ?? {
          minX: st.position.x - 4,
          minZ: st.position.z - 4,
          maxX: st.position.x + 4,
          maxZ: st.position.z + 4,
        };
        const res = verifyDropPhotoDryZone({
          parcelPosition: pos,
          parcelMoisturePct: 0,
          drySafeZone: zone,
          isRaining: false,
          cameraPosition: { x: pos.x, y: pos.y + 1.4, z: pos.z - 1.8 },
          cameraForward: { x: 0, y: -0.45, z: 0.9 },
          housePlatePosition: { x: pos.x, y: pos.y + 1.0, z: pos.z + 0.5 },
        });
        this.photoProofVerified = res.verified;
        this.renderHud();
        return res;
      },
      clearLocker: () => this.clearSmartLockerOverdue(),
      evaluateGuardLunch: () => {
        const g = this.stops.find((s) => s.archetype === "guard_lobby");
        if (!g?.guardLobbyRule) return null;
        return evaluateGuardLobbyStop(g.guardLobbyRule, this.manifest.outboundParcels.slice(0, 3), 12 * 60 + 20);
      },
      showSettlement: () => this.computeAndShowSettlement(),
      hideSettlement: () => {
        this.settlement = null;
        this.settlementOverride = null;
        this.renderHud();
      },
      wheelGroundPenetrationMeters: (tier?: FleetVehicleTier) => this.measureWheelGroundPenetrationMeters(tier),
      activeLockerDoorAngleRad: () => this.getActiveLockerDoorAngleRad(),
      cubbyLuma: () => this.stopKits.getCubbyInteriorLuma(),
      heldPreviewHiddenWhenEmpty: () => {
        const prevHeld = this.onFoot.heldParcels;
        const prevPhase = this.onFoot.state.phase;
        const prevPersp = this.onFoot.state.cameraPerspective;
        this.onFoot.heldParcels = [];
        this.onFoot.syncVisualPose();
        const emptyHidden = !this.onFoot.isHeldPreviewVisible();
        this.onFoot.heldParcels = prevHeld.length > 0 ? prevHeld : [this.manifest.outboundParcels[0]!];
        this.onFoot.state = { ...this.onFoot.state, phase: "on_foot", cameraPerspective: "third_person" };
        this.onFoot.syncVisualPose();
        const thirdPersonHidden = !this.onFoot.isHeldPreviewVisible();
        this.onFoot.heldParcels = prevHeld;
        this.onFoot.state = { ...this.onFoot.state, phase: prevPhase, cameraPerspective: prevPersp };
        this.onFoot.syncVisualPose();
        return emptyHidden && thirdPersonHidden;
      },
      hudBackdropScrimVisible: () => {
        const el = document.getElementById("courierModalScrim");
        return !!el && el.style.display !== "none" && el.style.display !== "";
      },
      interactPromptsHiddenUnderModal: () => {
        const el = document.getElementById("courierInteractPrompt");
        return !el || el.style.display === "none";
      },
      hasHudStateContradiction: () => {
        const pdaText = document.getElementById("courierPdaHud")?.textContent ?? "";
        const cabAndCarrying = pdaText.includes("駕駛座") && pdaText.includes("雙手搬運");
        const manifestText = document.getElementById("courierManifest")?.textContent ?? "";
        const modalActive = this.settlement !== null || this.settlementOverride !== null;
        const expectedLen = (this.customHudStops ?? this.stops).length;
        const modalMismatch = modalActive && !manifestText.includes(`(${expectedLen}/${expectedLen})`);
        return cabAndCarrying || modalMismatch;
      },
      m3Audits: () => {
        // 1. Inactive roadside plinths visible while driving highway outside town radius
        let inactiveRoadsidePlinthsVisibleOnHighway = 0;
        const px = this.truck.x, pz = this.truck.z;
        const onAnyStop = this.stops.some((st) => Math.hypot(st.position.x - px, st.position.z - pz) <= 95);
        if (!onAnyStop) {
          for (const m of this.scene.meshes) {
            if (m.metadata?.isRoadsidePlinth && m.isEnabled() && m.isVisible) {
              inactiveRoadsidePlinthsVisibleOnHighway++;
            }
          }
        }
        // 2. Unmapped blank overhead signboard meshes (`jctSignBack_*` without matching `jctSignFaceRev_*`)
        const backMeshes = this.scene.meshes.filter((m) => /^jctSignBack_n_guangfu_/.test(m.name));
        const revMeshes = this.scene.meshes.filter((m) => /^jctSignFaceRev_n_guangfu_/.test(m.name));
        const unmappedBlankSignboardMeshes = this.scene.meshes.filter((m) => {
          if (/^jctSignBack_n_guangfu_/.test(m.name)) return revMeshes.length === 0;
          return m.metadata?.isMotcGantrySign === true && !m.metadata?.mapped;
        }).length + (backMeshes.length > 0 && revMeshes.length === 0 ? 1 : 0);

        // 3. Duplicate locker slot labels on smart_locker stop
        let duplicateLockerSlotLabels = 0;
        for (const v of this.stopVisuals.values()) {
          const labels: string[] | undefined = v.root.metadata?.lockerBankLabels;
          if (labels) {
            const seen = new Set<string>();
            for (const lb of labels) {
              if (seen.has(lb)) duplicateLockerSlotLabels++;
              seen.add(lb);
            }
          }
        }
        // 4. Dry-tier cold-chain pill hidden unless explicitly carrying cold-tote
        const pillText = document.getElementById("courierDrivingPill")?.textContent ?? "";
        const manifestText = document.getElementById("courierManifest")?.textContent ?? "";
        const isDryTier = this.activeFleetTier !== "TIER_2B_REEFER_DUAL";
        const dryTierColdChainPillVisible =
          isDryTier && (pillText.includes("-12.0°C") || manifestText.includes("冷箱 -12.0°C"));
        // 5. Settlement modal scrim strictly above BOTH manifest & PDA
        const scrimEl = document.getElementById("courierModalScrim");
        const manEl = document.getElementById("courierManifest");
        const pdaEl = document.getElementById("courierPdaHud");
        const scrimZ = Number(scrimEl?.style.zIndex || 0);
        const manZ = Number(manEl?.style.zIndex || 0);
        const pdaZ = Number(pdaEl?.style.zIndex || 0);
        const modalScrimCoversManifestAndPda =
          scrimZ > manZ && scrimZ > pdaZ && scrimEl?.style.display !== "none";
        // 6. Scooter mirror & center kickstand submesh flag
        const scRoot = this.scene.getTransformNodeByName("tier0ScooterRoot");
        const scooterMirrorAndStandSubmeshPresent = Boolean(scRoot?.metadata?.scooterMirrorAndStandSubmeshPresent);
        // 7. Minimum lit foliage luma (material emissive + diffuse floor estimate)
        let foliageMinLitLuma = 1;
        for (const mName of ["p16PortalForestMat", "eastTaiwanBillboardPbrMat", "eastTaiwanBillboardStdMat", "eastTaiwanFoliagePbrMat", "eastTaiwanFoliageStdMat"]) {
          const mat = this.scene.getMaterialByName(mName) as { emissiveColor?: { r: number; g: number; b: number } } | null;
          if (!mat?.emissiveColor) continue;
          const e = mat.emissiveColor;
          const lum = 0.2126 * e.r + 0.7152 * e.g + 0.0722 * e.b;
          if (lum < foliageMinLitLuma) foliageMinLitLuma = lum;
        }
        if (foliageMinLitLuma === 1) foliageMinLitLuma = 0;
        // 8. M4.0/M5.0: Literal open cubby door label matches live PDA toast & zero duplicate closed M19
        let openLockerDoorLabelMatchesToast = false;
        let singleInPlaceLockerM19SlotCount = 0;
        let openM19DoorUsesCompactBadgeUv = false;
        const pdaToast = `${this.overflowPromptZh ?? ""} ${document.getElementById("courierPdaHud")?.textContent ?? ""}`;
        const toastMatch = pdaToast.match(/M\d{2}/);
        const toastLabel = toastMatch ? toastMatch[0] : "M19";
        for (const v of this.stopVisuals.values()) {
          if (v.archetype !== "smart_locker") continue;
          const openLbl = v.root.metadata?.openLockerDoorLabel as string | undefined;
          const closedLbls = (v.root.metadata?.closedLockerLabels as string[] | undefined) ?? [];
          if (openLbl === toastLabel && !closedLbls.includes(toastLabel)) {
            openLockerDoorLabelMatchesToast = true;
          }
          const inPlaceCnt = Number(v.root.metadata?.singleInPlaceLockerM19SlotCount ?? 0);
          singleInPlaceLockerM19SlotCount += inPlaceCnt;
          if (v.root.metadata?.openM19DoorUsesCompactBadgeUv === true) {
            openM19DoorUsesCompactBadgeUv = true;
          }
        }
        // 9. M4.0: CVS visible parked scooters & entrance pedestrian in active camera frustum
        const ls = this.ensureLivingStreetscape();
        let cvsVisibleScooterAndPedestrianInFrustum = 0;
        const cam = this.scene.activeCamera;
        const cvsStop = this.stops.find((s) => s.archetype === "cvs");
        if (ls && cam && cvsStop) {
          cam.getViewMatrix(true);
          cam.getProjectionMatrix(true);
          const inFrustum = (wx: number, wy: number, wz: number) => {
            const p = cam.getForwardRay().direction;
            const dx = wx - cam.position.x, dy = wy - cam.position.y, dz = wz - cam.position.z;
            const d = Math.hypot(dx, dy, dz);
            if (d < 0.5 || d > 28) return false;
            const dot = (dx * p.x + dy * p.y + dz * p.z) / d;
            return dot > Math.cos(Math.max(0.5, cam.fov * 0.85));
          };
          for (const sc of ls.parkedScooters) {
            if (Math.hypot(sc.x - cvsStop.position.x, sc.z - cvsStop.position.z) <= 8.5 && inFrustum(sc.x, sc.y + 0.5, sc.z)) {
              cvsVisibleScooterAndPedestrianInFrustum++;
            }
          }
          for (const ped of ls.pedestrians) {
            if (Math.hypot(ped.x - cvsStop.position.x, ped.z - cvsStop.position.z) <= 8.5 && inFrustum(ped.x, ped.y + 1.0, ped.z)) {
              cvsVisibleScooterAndPedestrianInFrustum++;
            }
          }
        }
        // 10. M4.0: Mid-ground oncoming hero traffic longitudinal distance ahead
        const oncomingTrafficHeroDistanceM = ls
          ? ls.oncomingHeroDistanceM(this.truck.x, this.truck.z, Math.sin(this.truck.yaw), Math.cos(this.truck.yaw))
          : 999;
        return {
          inactiveRoadsidePlinthsVisibleOnHighway,
          unmappedBlankSignboardMeshes,
          duplicateLockerSlotLabels,
          dryTierColdChainPillVisible,
          modalScrimCoversManifestAndPda,
          scooterMirrorAndStandSubmeshPresent,
          foliageMinLitLuma: Number(foliageMinLitLuma.toFixed(4)),
          activeAmbientTrafficCount: ls?.trafficAgents.length ?? 0,
          instancedParkedScooterCount: ls?.parkedScooters.length ?? 0,
          pedestrianFigureCount: ls?.pedestrians.length ?? 0,
          ambientTrafficMinPlayerClearanceM: ls?.minTrafficClearanceM(this.truck.x, this.truck.z) ?? 999,
          openLockerDoorLabelMatchesToast,
          singleInPlaceLockerM19SlotCount,
          openM19DoorUsesCompactBadgeUv,
          cvsVisibleScooterAndPedestrianInFrustum,
          oncomingTrafficHeroDistanceM,
        };
      },
      m12: {
        hudSnapshot: () => this.m12Hud.getSnapshot(),
        telemetry: () => this.m12Telemetry.evaluateGates(),
        bridgeKinematics: () => this.m12Bridge.getKinematicsSnapshot(),
        stageDispatch: (summary: DispatchClipboardSummary) => this.stageM12SinglePressDispatch(summary),
        confirmDispatch: () => this.confirmM12SinglePressDispatch(),
        notifyPrompt: (id: 'instant_recovery' | 'reverse_mirror' | null, durMs = 4000) => this.m12Hud.notifyContextualPrompt(id, durMs),
        setSubtractionHudVisible: (v: boolean) => this.m12Hud.setHudVisible(v),
        setDebugPillsVisible: (v: boolean) => this.m12Hud.toggleDebugTelemetryPills(v),
        setScenario: (tier: VehicleTierId, payloadRatio: number, weather: WeatherRegimeId) => {
          this.m12Bridge.configureVehicleScenario(tier, payloadRatio, weather);
          return this.m12Bridge.getKinematicsSnapshot().massGripProfile;
        },
      },
      state: () => ({
        phase: this.onFoot.state.phase,
        perspective: this.onFoot.state.cameraPerspective,
        activeStopIndex: this.activeStopIndex,
        completedStopIds: this.completedStopIds,
        heavyCoeRigCount: this.truck.heavyCoeRigCount,
        activeFleetTier: this.activeFleetTier,
        hazardOn: this.truck.physics.blinker === "hazard",
        parkingAlerts: this.lastParkingAlerts,
        completedScans: this.pdaScanner.completedScanIds,
        codDueNtd: this.codDueNtd,
        doors: this.truck.cargoBay.doors,
        trolleyProgress: this.truck.cargoBay.trolley.transitionProgress01,
        settlementVisible: this.settlement !== null || this.settlementOverride !== null,
      }),
    };
  }

  dispose(): void {
    this.m12Hud?.dispose();
    this.m12Bridge?.dispose();
    this.m12Avh?.dispose();
    this.m11Craft?.dispose();
    this.m11ReplayPhoto?.dispose();
    this.m10Craft?.dispose();
    this.m10Audio.dispose();
    this.m9Craft?.dispose();
    this.m8Craft?.dispose();
    this.m6WorldCraft?.dispose();
    this.m4World?.dispose();
    this.m4Cockpit?.dispose();
    this.livingStreetscape?.dispose();
    this.audio.dispose();
    this.mataanBarrier?.dispose();
    this.fleetVisuals?.dispose();
    this.hud.dispose();
    this.onFoot.dispose();
    for (const v of this.stopVisuals.values()) v.dispose();
    this.stopKits.dispose();
  }
}
