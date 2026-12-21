/**
 * @file index.ts
 * @description Clean public barrel export for pkg-courier-m2-fleet.
 * Pure TypeScript, zero DOM, zero @babylonjs/*, zero Havok, zero external runtime deps.
 */

export const PKG_COURIER_M2_FLEET_VERSION = '0.2.0' as const;
export const HEAVY_COE_RIG_COUNT = 0 as const;

export type {
  Vec3,
  Aabb2D,
  FleetVehicleTier,
  SizeTier,
  TempTier,
  TimeSlot,
  StopArchetype,
  SurfaceCondition,
  CurbZoneType,
  SafeParodyBrandId,
  ParodyBrandMeta,
  EnergyUnit,
  EnergyConsumptionCurve,
  WetSurfaceDynamics,
  FleetVehicleSpec,
  CurbZoneRule,
  Taiwan5tComplianceResult,
  CurbEvaluationInput,
  CurbEvaluationVerdict,
  ManifestLoadCandidate,
  PayloadFitValidation,
  SegmentEnergyInput,
  SegmentEnergyResult,
} from './fleetSpecs.ts';

export {
  M2_PARODY_BRANDS,
  ALL_FLEET_VEHICLE_TIERS,
  SIZE_TIER_RANK,
  TAIWAN_5T_REFORM_LIMITS,
  FLEET_VEHICLE_SPECS,
  CURB_LEGALITY_MATRIX,
  validateTaiwan5tReformCompliance,
  evaluateFleetCurbLegality,
  validateFleetPayloadFit,
  evaluateSegmentEnergyConsumption,
  getEffectiveTractionMu,
  computeStoppingDistanceMeters,
} from './fleetSpecs.ts';

export type {
  ScooterCargoZone,
  ScooterStowedParcel,
  ScooterCargoState,
  ScooterParcelLoadInput,
  ScooterLoadResult,
  ScooterStabilityInput,
  ScooterStabilityStatus,
  ScooterStabilityAssessment,
} from './scooterDynamicsContract.ts';

export {
  SCOOTER_CARGO_LIMITS,
  SCOOTER_DISMOUNT_TIMING,
  createInitialScooterCargoState,
  loadParcelOntoScooter,
  unloadParcelFromScooter,
  evaluateScooterStability,
  tickScooterCargoMoisture,
  computeDismountTimeSavingsSec,
} from './scooterDynamicsContract.ts';

export type {
  ReeferZoneId,
  ColdChainSpoilageStage,
  ReeferZoneSpec,
  ReeferZoneThermalState,
  DualZoneReeferState,
  CreateReeferOptions,
  BulkheadAdjustResult,
  ReeferStepInput,
  PreCoolInspectionVerdict,
} from './reeferThermodynamics.ts';

export {
  REEFER_BULKHEAD_LIMITS,
  ZONE_FROZEN_SPEC,
  ZONE_CHILLED_SPEC,
  SPOILAGE_DEGREE_MINUTE_THRESHOLDS,
  clampBulkheadRatio,
  createInitialDualZoneReeferState,
  setReeferBulkheadRatio,
  computeCompressorCapacityFactor,
  stepReeferThermodynamics,
  inspectInboundColdParcelPreCool,
} from './reeferThermodynamics.ts';

export type {
  TailLiftState,
  ActiveTailLiftTransition,
  HydraulicTailLiftStatus,
  TailLiftSafetyContext,
  TailLiftCommandError,
  TailLiftCommandResult,
  RollCageLocation,
  RollCageParcelItem,
  RollCageContainer,
  CreateRollCageParams,
  RollCageAddResult,
  RollCageGradeHazardEvaluation,
  BatchDockTransferInput,
  BatchDockTransferResult,
} from './tailLiftAndRollCage.ts';

export {
  TAIL_LIFT_MIN_REAR_CLEARANCE_M,
  TAIL_LIFT_APRON_ZONES,
  TAIL_LIFT_TRANSITION_DURATIONS_SEC,
  ROLL_CAGE_CONSTANTS,
  createInitialTailLiftStatus,
  commandTailLiftTransition,
  stepTailLift,
  setTailLiftPlatformCage,
  canDriveWithTailLift,
  createRollCage,
  addParcelToRollCage,
  setRollCageWheelBrake,
  moveRollCageLocation,
  evaluateRollCageGradeSafety,
  executeRollCageBatchDockTransfer,
} from './tailLiftAndRollCage.ts';

export type {
  EastTaiwanMissionIdM2,
  DeterministicRng,
  CorridorAnchorNode,
  CubbySize,
  MissionParcelM2,
  MissionCorridorLeg,
  LockerCubbySlot,
  LockerBankState,
  MissionStopM2,
  LogicalCorridorGraphEdge,
  DetourRouteGraphState,
  EastTaiwanMissionPlanM2,
  YuchangTunnelTelemetry,
  YuchangTunnelComplianceVerdict,
  LockerOverflowResolutionKind,
  LockerPlacementResult,
  CorridorShortestPathResult,
  RoughDetourVibrationInput,
  RoughDetourVibrationResult,
} from './eastTaiwanMissionsM2.ts';

export {
  ALL_M2_MISSION_IDS,
  EAST_TAIWAN_CORRIDOR_ANCHORS,
  YUCHANG_TUNNEL_RULES,
  DOUBLE11_PARTNER_CVS_GRACE_SEC,
  MATAAN_WASHOUT_EMERGENCY_GRACE_SEC,
  DETOUR_VIBRATION_THRESHOLDS,
  createDeterministicRng,
  generateCoastalWaveMission,
  generateYuchangColdChainMission,
  evaluateYuchangTunnelCompliance,
  generateDouble11LockerOverflowMission,
  clearOverdueLockerCubbies,
  resolveDouble11LockerPlacement,
  generateMataanWashoutDetourMission,
  generateEastTaiwanMissionM2,
  computeActiveCorridorPath,
  injectMataanBridgeWashout,
  evaluateDetourRoughSurfaceFragility,
} from './eastTaiwanMissionsM2.ts';

export type {
  DeliveryChannelCategory,
  ParcelDeliveryOutcomeM2,
  RollCageDockSummary,
  FleetShiftSettlementInput,
  FleetShiftSettlementReport,
} from './fleetSettlementScoring.ts';

export {
  M2_SETTLEMENT_RATES,
  calculateFleetShiftSettlement,
} from './fleetSettlementScoring.ts';
