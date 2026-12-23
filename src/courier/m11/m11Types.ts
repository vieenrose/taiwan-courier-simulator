// Copyright (c) 2026 Luigi LIU. Licensed under POSL-NC-1.0.
// Taiwan Courier Simulator (台灣宅配模擬器) v1.4-dev — Milestone 11 Pure Types & Canonical Constants.

export const M11_PACKAGE_NAME = 'pkg-courier-m11-southlink-haptics' as const;
export const M11_VERSION = '1.4.0-dev' as const;
export const M11_HIGHWAY_CORRIDOR_ZH = '台9線南迴公路' as const;

// Fleet & Rendering Safety Caps
export const HEAVY_COE_RIG_ALLOWED = false as const;
export const HEAVY_COE_RIG_COUNT = 0 as const;
export const M11_NEW_DYNAMIC_LIGHT_COUNT = 0 as const;
export const M11_MAX_LAZY_ATLAS_MATERIALS = 1 as const;
export const M11_SOUTH_LINK_SIGN_ATLAS_MAT_ID = 'm11_southLinkSignAtlasMat' as const;

// Approved 7 Safe-Parody Brands ONLY
export const APPROVED_PARODY_BRAND_IDS = [
  'lynxhome',
  'zhufeng',
  'dongrong',
  'seagull',
  'orangepick',
  'donghua_post',
  'east_oil',
] as const;

export type ApprovedParodyBrandId = (typeof APPROVED_PARODY_BRAND_IDS)[number];

export interface ApprovedParodyBrandSpec {
  readonly id: ApprovedParodyBrandId;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly category: 'parcel' | 'freight' | 'coldchain' | 'smart_locker' | 'postal' | 'fuel';
}

export const APPROVED_PARODY_BRANDS: readonly ApprovedParodyBrandSpec[] = [
  {
    id: 'lynxhome',
    nameZh: '山貓宅急送',
    nameEn: 'LYNXHOME EXPRESS',
    category: 'parcel',
  },
  {
    id: 'zhufeng',
    nameZh: '竹風快運',
    nameEn: 'ZHUFENG EXPRESS',
    category: 'freight',
  },
  {
    id: 'dongrong',
    nameZh: '東榮貨運',
    nameEn: 'DONGRONG FREIGHT',
    category: 'freight',
  },
  {
    id: 'seagull',
    nameZh: '台灣海鷗通',
    nameEn: 'TAIWAN SEAGULL COLD-LINK',
    category: 'coldchain',
  },
  {
    id: 'orangepick',
    nameZh: '橘皮智取店',
    nameEn: 'ORANGE-PEEL SMART LOCKER',
    category: 'smart_locker',
  },
  {
    id: 'donghua_post',
    nameZh: '東華郵務',
    nameEn: 'DONGHUA POSTAL SERVICE',
    category: 'postal',
  },
  {
    id: 'east_oil',
    nameZh: '東油加油站',
    nameEn: 'EAST OIL',
    category: 'fuel',
  },
] as const;

export const APPROVED_PARODY_BRAND_NAMES_ZH = [
  '山貓宅急送',
  '竹風快運',
  '東榮貨運',
  '台灣海鷗通',
  '橘皮智取店',
  '東華郵務',
  '東油加油站',
] as const;

// Courier Vehicle Tiers (Light & Medium Courier Fleet ONLY; 0 Heavy COE Rigs)
export const COURIER_VEHICLE_TIER_IDS = ['T0', 'T1', 'T2A', 'T2B'] as const;
export type CourierVehicleTierId = (typeof COURIER_VEHICLE_TIER_IDS)[number];

// South-Link Zone & Tunnel Canonical Constants
export const SOUTH_LINK_ZONE_IDS = [
  'taimali',
  'jinlun_viaduct',
  'dawu',
  'caopu_tunnel',
] as const;

export type SouthLinkZoneId = (typeof SOUTH_LINK_ZONE_IDS)[number];

export const SOUTH_LINK_NORTH_ANCHOR_NODE_ID = 'taitung_city' as const;

export const SOUTH_LINK_NODE_IDS = [
  'taitung_city',
  'taimali',
  'taimali_crossing',
  'jinlun_viaduct',
  'dawu',
  'caopu_tunnel_north',
  'caopu_tunnel',
] as const;

export type SouthLinkNodeId = (typeof SOUTH_LINK_NODE_IDS)[number];

export const CAOPU_TUNNEL_LENGTH_M = 4617 as const;
export const CAOPU_TUNNEL_SPEED_LIMIT_KMH = 70 as const;
export const CAOPU_TUNNEL_HEADLIGHT_MANDATE_ZH = '請開頭燈' as const;
export const CAOPU_TUNNEL_PORTAL_HOOD_TEXT_ZH = '草埔森永隧道 · 長度 4617 公尺' as const;
export const CAOPU_TUNNEL_GANTRY_TEXT_ZH = '請開頭燈 · 速限 70' as const;
export const CAOPU_TUNNEL_MIN_REVERB_WET = 0.85 as const;

export const SOUTH_LINK_MAX_GRADE_PCT = 7.2 as const;
export const SOUTH_LINK_ZONE_LOD_CULL_M = 420 as const;

export const JINLUN_VIADUCT_DECK_LENGTH_M = 3150 as const;
export const JINLUN_VIADUCT_JOINT_SPACING_M = 45 as const;

// South-Link Weather Presets
export const SOUTH_LINK_WEATHER_PRESET_IDS = [
  'clear_pacific',
  'coastal_crosswind',
  'monsoon_downpour',
  'sea_mist',
] as const;

export type SouthLinkWeatherPresetId = (typeof SOUTH_LINK_WEATHER_PRESET_IDS)[number];

// 3D Vector Helper Type
export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

// South-Link Topology Contracts
export interface SouthLinkNode {
  readonly id: SouthLinkNodeId;
  readonly zoneId: SouthLinkZoneId | 'taitung_anchor';
  readonly nameZh: string;
  readonly nameEn: string;
  readonly highwayKm: number;
  readonly elevationM: number;
  readonly positionM: Vec3;
}

export interface ExpansionJointProfile {
  readonly deckLengthM: number;
  readonly spacingM: number;
  readonly jointCount: number;
  readonly gapWidthMm: number;
  readonly baseThumpAmplitude01: number;
}

export interface TunnelAcousticAndRuleProfile {
  readonly tunnelNameZh: string;
  readonly exactLengthM: typeof CAOPU_TUNNEL_LENGTH_M;
  readonly speedLimitKmh: typeof CAOPU_TUNNEL_SPEED_LIMIT_KMH;
  readonly headlightMandateZh: typeof CAOPU_TUNNEL_HEADLIGHT_MANDATE_ZH;
  readonly reverbWet: number;
  readonly cabinLowpassHz: number;
  readonly jetFanPairCount: number;
  readonly ledStripSpacingM: number;
}

export interface SouthLinkSegment {
  readonly id: string;
  readonly fromNodeId: SouthLinkNodeId;
  readonly toNodeId: SouthLinkNodeId;
  readonly zoneId: SouthLinkZoneId;
  readonly nameZh: string;
  readonly lengthM: number;
  readonly speedLimitKmh: number;
  readonly avgGradePct: number;
  readonly maxGradePct: number;
  readonly reverbWet: number;
  readonly headlightsRequired: boolean;
  readonly mandatorySignZh?: string;
  readonly coastalCrosswindExposure01: number;
  readonly expansionJoints?: ExpansionJointProfile;
  readonly tunnelProfile?: TunnelAcousticAndRuleProfile;
}

export interface SouthLinkZoneLodBounds {
  readonly zoneId: SouthLinkZoneId;
  readonly nameZh: string;
  readonly anchorCenterM: Vec3;
  readonly zoneHalfExtentM: number;
  readonly lodCullDistanceM: typeof SOUTH_LINK_ZONE_LOD_CULL_M;
}

export interface SouthLinkZoneLodEvaluation {
  readonly zoneId: SouthLinkZoneId;
  readonly centerDistanceM: number;
  readonly boundaryDistanceM: number;
  readonly isVisible: boolean;
  readonly lodBand: 'near' | 'mid' | 'culled';
}

export interface SouthLinkPlannedRoute {
  readonly originNodeId: SouthLinkNodeId;
  readonly destinationNodeId: SouthLinkNodeId;
  readonly nodePath: readonly SouthLinkNodeId[];
  readonly segmentIds: readonly string[];
  readonly totalDistanceM: number;
  readonly peakGradePct: number;
  readonly traversesCaopuTunnel: boolean;
  readonly caopuTunnelDistanceM: number;
  readonly totalExpansionJoints: number;
  readonly requiresHeadlights: boolean;
}

export interface SouthLinkEtaEstimate {
  readonly totalEtaSeconds: number;
  readonly tunnelTransitSeconds: number;
  readonly weatherPenaltySeconds: number;
  readonly gradePenaltySeconds: number;
  readonly effectiveAverageSpeedKmh: number;
  readonly mandatoryHeadlightsOn: boolean;
}

// Landmarks & Depots Contracts
export const LANDMARK_MATERIAL_MODE_IDS = ['vertex_color_only', 'lazy_sign_atlas'] as const;
export type LandmarkMaterialModeId = (typeof LANDMARK_MATERIAL_MODE_IDS)[number];

export interface CraftMeshPieceDescriptor {
  readonly pieceId: string;
  readonly labelZh: string;
  readonly triangleBudget: number;
  readonly vertexColorHexPalette: readonly string[];
  readonly materialMode: LandmarkMaterialModeId;
  readonly materialId: typeof M11_SOUTH_LINK_SIGN_ATLAS_MAT_ID | null;
  readonly dynamicLightCount: 0;
}

export interface ShorePowerBollardSpec {
  readonly bollardId: string;
  readonly voltageV: 220;
  readonly frequencyHz: 60;
  readonly maxAmps: number;
  readonly supportsT2bReeferStandby: true;
  readonly dieselIdleSmokeWhenConnected: false;
}

export interface SouthLinkDepotDescriptor {
  readonly depotId: string;
  readonly zoneId: SouthLinkZoneId;
  readonly nodeId: SouthLinkNodeId;
  readonly brandId: ApprovedParodyBrandId;
  readonly brandNameZh: string;
  readonly depotNameZh: string;
  readonly addressZh: string;
  readonly supportedTiers: readonly CourierVehicleTierId[];
  readonly heavyCoeRigCount: 0;
  readonly dynamicLightCount: 0;
  readonly shorePowerBollard?: ShorePowerBollardSpec;
  readonly craftPieces: readonly CraftMeshPieceDescriptor[];
}

export interface SouthLinkLandmarkDescriptor {
  readonly landmarkId: string;
  readonly zoneId: SouthLinkZoneId;
  readonly nodeId: SouthLinkNodeId;
  readonly nameZh: string;
  readonly subtitleZh: string;
  readonly signageTextsZh: readonly string[];
  readonly dynamicLightCount: 0;
  readonly heavyCoeRigCount: 0;
  readonly lodCullDistanceM: typeof SOUTH_LINK_ZONE_LOD_CULL_M;
  readonly craftPieces: readonly CraftMeshPieceDescriptor[];
}

// DualSense / Xbox Gamepad Haptics Contracts
export const GAMEPAD_PROFILE_IDS = ['dualsense', 'xbox_standard'] as const;
export type GamepadProfileId = (typeof GAMEPAD_PROFILE_IDS)[number];

export const HAPTIC_CHANNEL_IDS = [
  'low_frequency',
  'high_frequency',
  'adaptive_trigger_left',
  'adaptive_trigger_right',
] as const;

export type HapticChannelId = (typeof HAPTIC_CHANNEL_IDS)[number];

export const HAPTIC_FOLEY_CUE_IDS = [
  'pda_scan',
  'locker_clunk',
  'blinker_tick',
  'shore_power_plug',
  'brake_squeal',
] as const;

export type HapticFoleyCueId = (typeof HAPTIC_FOLEY_CUE_IDS)[number];

export const HAPTIC_MIN_RATE_LIMIT_MS = 16 as const;

export interface GamepadProfileCapabilities {
  readonly profileId: GamepadProfileId;
  readonly displayNameZh: string;
  readonly supportsDualRumble: true;
  readonly supportsAdaptiveTriggers: boolean;
  readonly highFreqCrispnessMultiplier: number;
  readonly lowFreqMassMultiplier: number;
}

export interface HapticsUserSettings {
  readonly enabled: boolean;
  readonly profileId: GamepadProfileId;
  readonly masterIntensity01: number;
  readonly roadAndWeatherGain01: number;
  readonly foleyCueGain01: number;
  readonly adaptiveTriggersEnabled: boolean;
  readonly minUpdateIntervalMs: number;
}

export interface HapticDiscreteCueTrigger {
  readonly cueId: HapticFoleyCueId;
  readonly ageMs: number;
  readonly strength01?: number;
}

export interface GamepadHapticSolverInput {
  readonly timestampMs: number;
  readonly inLobby: boolean;
  readonly isPaused: boolean;
  readonly vehicleTier: CourierVehicleTierId;
  readonly engineRpm: number;
  readonly speedKmh: number;
  readonly throttle01: number;
  readonly brake01: number;
  readonly expansionJointImpulse01: number;
  readonly hydroplaning01: number;
  readonly crosswindBuffeting01: number;
  readonly downhillExhaustBrake01: number;
  readonly shorePowerConnected: boolean;
  readonly activeCues: readonly HapticDiscreteCueTrigger[];
}

export interface GamepadHapticFrame {
  readonly timestampMs: number;
  readonly profileId: GamepadProfileId;
  readonly low_frequency: number;
  readonly high_frequency: number;
  readonly adaptive_trigger_left: number;
  readonly adaptive_trigger_right: number;
  readonly isSilent: boolean;
  readonly rateLimited: boolean;
  readonly dominantChannel: HapticChannelId | 'none';
  readonly activeHapticReasonZh: string;
}

export interface HapticRateLimiterState {
  readonly lastEmitTimestampMs: number;
  readonly lastEmittedFrame: GamepadHapticFrame;
}

// Replay & Photo Director Contracts
export const MAX_REPLAY_FRAMES = 180 as const;
export const REPLAY_WINDOW_SECONDS = 90 as const;
export const REPLAY_FRAME_STEP_SECONDS = 0.5 as const;

export const PHOTO_CAMERA_PRESET_IDS = [
  'chase_hero',
  'low_coastal',
  'tunnel_leading',
  'drone_panorama',
  'cockpit_detail',
] as const;

export type PhotoCameraPresetId = (typeof PHOTO_CAMERA_PRESET_IDS)[number];

export const PHOTO_FOV_MIN_DEG = 35 as const;
export const PHOTO_FOV_MAX_DEG = 75 as const;

export interface ReplayKeyframe {
  readonly frameSeq: number;
  readonly simTimeSeconds: number;
  readonly positionM: Vec3;
  readonly yawRad: number;
  readonly pitchRad: number;
  readonly rollRad: number;
  readonly speedKmh: number;
  readonly steeringRad: number;
  readonly headlightsOn: boolean;
  readonly zoneId: SouthLinkZoneId;
  readonly vehicleTier: CourierVehicleTierId;
}

export interface ReplayRingBuffer {
  readonly capacity: typeof MAX_REPLAY_FRAMES;
  readonly slots: (ReplayKeyframe | undefined)[];
  writeCursor: number;
  count: number;
  totalPushed: number;
}

export interface ReplayInterpolatedState {
  readonly normalizedT01: number;
  readonly simTimeSeconds: number;
  readonly positionM: Vec3;
  readonly yawRad: number;
  readonly pitchRad: number;
  readonly rollRad: number;
  readonly speedKmh: number;
  readonly steeringRad: number;
  readonly headlightsOn: boolean;
  readonly zoneId: SouthLinkZoneId;
  readonly vehicleTier: CourierVehicleTierId;
}

export interface PhotoCameraPresetSpec {
  readonly presetId: PhotoCameraPresetId;
  readonly nameZh: string;
  readonly defaultAzimuthDeg: number;
  readonly defaultElevationDeg: number;
  readonly defaultDistanceM: number;
  readonly defaultFovDeg: number;
  readonly minDistanceM: number;
  readonly maxDistanceM: number;
  readonly minElevationDeg: number;
  readonly maxElevationDeg: number;
  readonly lookAtHeightOffsetM: number;
}

export interface PhotoOrbitAdjustment {
  readonly azimuthDeltaDeg?: number;
  readonly elevationDeltaDeg?: number;
  readonly distanceDeltaM?: number;
  readonly fovOverrideDeg?: number;
}

export interface PhotoSolvedCameraState {
  readonly presetId: PhotoCameraPresetId;
  readonly cameraPositionM: Vec3;
  readonly lookAtTargetM: Vec3;
  readonly azimuthDeg: number;
  readonly elevationDeg: number;
  readonly distanceM: number;
  readonly fovDeg: number;
  readonly hideHud: boolean;
  readonly hudVisible: boolean;
}

export interface PhotoPostcardStamp {
  readonly stampIdHex: string;
  readonly titleZh: string;
  readonly corridorBadgeZh: typeof M11_HIGHWAY_CORRIDOR_ZH;
  readonly zoneId: SouthLinkZoneId;
  readonly zoneNameZh: string;
  readonly presetId: PhotoCameraPresetId;
  readonly presetLabelZh: string;
  readonly carrierBrandId: ApprovedParodyBrandId;
  readonly carrierBrandZh: string;
  readonly dateIso: string;
  readonly fovDeg: number;
  readonly hideHud: boolean;
  readonly watermarkZh: string;
}

// South-Link Waves & Daily Dispatch Seed Contracts
export const SOUTH_LINK_WAVE_IDS = [
  'm11-taimali-sunrise-daylily-express',
  'm11-jinlun-viaduct-ocean-freight',
  'm11-dawu-harbor-south-coldchain',
  'm11-caopu-tunnel-4617m-express',
] as const;

export type SouthLinkWaveId = (typeof SOUTH_LINK_WAVE_IDS)[number];

export interface DualTempColdChainConstraint {
  readonly frozenCompartmentTargetC: -18.0;
  readonly chilledCompartmentTargetC: 3.5;
  readonly toleranceC: number;
  readonly requires220vShorePowerAtHarbor: true;
}

export interface CaopuTunnelComplianceConstraint {
  readonly tunnelLengthM: typeof CAOPU_TUNNEL_LENGTH_M;
  readonly maxSpeedKmh: typeof CAOPU_TUNNEL_SPEED_LIMIT_KMH;
  readonly headlightSignZh: typeof CAOPU_TUNNEL_HEADLIGHT_MANDATE_ZH;
  readonly requiresHeadlightsOn: true;
  readonly complianceBonusNtd: number;
}

export interface SouthLinkWaveSpec {
  readonly waveId: SouthLinkWaveId;
  readonly titleZh: string;
  readonly consignorZh: string;
  readonly carrierBrandId: ApprovedParodyBrandId;
  readonly carrierBrandZh: string;
  readonly dispatchLabelZh: string;
  readonly originNodeId: SouthLinkNodeId;
  readonly destinationNodeId: SouthLinkNodeId;
  readonly destinationDepotId: string;
  readonly allowedTiers: readonly CourierVehicleTierId[];
  readonly basePayoutNtd: number;
  readonly parTimeSeconds: number;
  readonly weatherPreset: SouthLinkWeatherPresetId;
  readonly targetAcousticComfortScore: number;
  readonly coldChainConstraint?: DualTempColdChainConstraint;
  readonly tunnelConstraint?: CaopuTunnelComplianceConstraint;
}

export const EAST_TAIWAN_DAILY_CORRIDOR_IDS = [
  'guanshan_luye_rift_valley',
  'taitung_fugang_harbor_link',
  'taimali_sunrise_daylily_coast',
  'jinlun_viaduct_pacific_span',
  'dawu_harbor_coldchain_express',
  'caopu_tunnel_4617m_crossing',
] as const;

export type EastTaiwanDailyCorridorId = (typeof EAST_TAIWAN_DAILY_CORRIDOR_IDS)[number];

export const DAILY_MEDAL_IDS = ['gold', 'silver', 'bronze', 'completed'] as const;
export type DailyMedalId = (typeof DAILY_MEDAL_IDS)[number];

export interface DailyDispatchParThresholds {
  readonly goldSeconds: number;
  readonly silverSeconds: number;
  readonly bronzeSeconds: number;
}

export interface DailyDispatchRewardTable {
  readonly goldBonusNtd: number;
  readonly silverBonusNtd: number;
  readonly bronzeBonusNtd: number;
  readonly completionBonusNtd: number;
}

export interface DailyDispatchChallengeSpec {
  readonly dateIso: string;
  readonly seedHashU32: number;
  readonly seedHex: string;
  readonly corridorId: EastTaiwanDailyCorridorId;
  readonly corridorNameZh: string;
  readonly originNodeId: SouthLinkNodeId;
  readonly destinationNodeId: SouthLinkNodeId;
  readonly assignedTier: CourierVehicleTierId;
  readonly carrierBrandId: ApprovedParodyBrandId;
  readonly carrierBrandZh: string;
  readonly dispatchLabelZh: string;
  readonly weatherPreset: SouthLinkWeatherPresetId;
  readonly parThresholds: DailyDispatchParThresholds;
  readonly rewardsNtd: DailyDispatchRewardTable;
  readonly ecoTargetScore: number;
  readonly acousticTargetScore: number;
  readonly requiresTunnelHeadlights: boolean;
}

export interface DailyChallengeBestRecord {
  readonly dateIso: string;
  readonly seedHex: string;
  readonly bestElapsedSeconds: number;
  readonly bestMedal: DailyMedalId;
  readonly bestBonusNtd: number;
  readonly ecoGoalMet: boolean;
  readonly acousticGoalMet: boolean;
}

// Career v5 Persistence & Balanced Double-Entry Settlement Contracts
export const CAREER_STORAGE_KEY_V1 = 'tts.courier.career.v1' as const;
export const CAREER_STORAGE_KEY_V2 = 'tts.courier.career.v2' as const;
export const CAREER_STORAGE_KEY_V3 = 'tts.courier.career.v3' as const;
export const CAREER_STORAGE_KEY_V4 = 'tts.courier.career.v4' as const;
export const CAREER_STORAGE_KEY_V5 = 'tts.courier.career.v5' as const;

export const CAREER_SCHEMA_VERSION_V4 = 4 as const;
export const CAREER_SCHEMA_VERSION_V5 = 5 as const;

export interface CareerAudioSettingsV4Compat {
  readonly masterGain01: number;
  readonly engineGain01: number;
  readonly foleyGain01: number;
  readonly ambientGain01: number;
  readonly cabinWindowOpen01: number;
}

export interface CareerSaveV5 {
  readonly storageKey: typeof CAREER_STORAGE_KEY_V5;
  readonly schemaVersion: typeof CAREER_SCHEMA_VERSION_V5;
  readonly driverNameZh: string;
  readonly carrierBrandId: ApprovedParodyBrandId;
  readonly balanceNtd: number;
  readonly totalXp: number;
  readonly ownedVehicleTiers: readonly CourierVehicleTierId[];
  readonly audioSettings: CareerAudioSettingsV4Compat;
  readonly hapticsSettings: HapticsUserSettings;
  readonly unlockedSouthLinkDepots: readonly string[];
  readonly southLinkWavesCompleted: readonly SouthLinkWaveId[];
  readonly legacyCompletedWaveIds: readonly string[];
  readonly dailyChallengeBestRecords: Readonly<Record<string, DailyChallengeBestRecord>>;
  readonly photoGalleryCount: number;
  readonly checksumHex: string;
}

export interface CareerMigrationResultV5 {
  readonly save: CareerSaveV5;
  readonly migratedFromVersion: 1 | 2 | 3 | 4 | 5 | null;
  readonly recoveredFromCorrupt: boolean;
  readonly warnings: readonly string[];
}

export const LEDGER_ENTRY_DIRECTIONS = ['debit', 'credit'] as const;
export type LedgerEntryDirection = (typeof LEDGER_ENTRY_DIRECTIONS)[number];

export interface LedgerPostingLine {
  readonly accountCode: string;
  readonly accountNameZh: string;
  readonly direction: LedgerEntryDirection;
  readonly amountNtd: number;
  readonly memoZh: string;
}

export interface SouthLinkSettlementInput {
  readonly settlementId: string;
  readonly waveId: SouthLinkWaveId;
  readonly baseFreightNtd: number;
  readonly dailyChallengeDateIso?: string;
  readonly dailyChallengeMedal?: DailyMedalId;
  readonly dailyChallengeBonusNtd: number;
  readonly traversedCaopuTunnel: boolean;
  readonly caopuHeadlightsCompliant: boolean;
  readonly caopuPeakSpeedKmh: number;
  readonly acousticComfortScore: number;
  readonly used220vShorePowerStandby: boolean;
  readonly coldChainDualTempMaintained: boolean;
  readonly fuelAndMaintenanceCostNtd: number;
  readonly cargoDamageDeductionNtd: number;
  readonly unlockedDepotId?: string;
  readonly dailyRecordToPersist?: DailyChallengeBestRecord;
  readonly photosCapturedInRun?: number;
}

export interface SouthLinkSettlementReceipt {
  readonly settlementId: string;
  readonly waveId: SouthLinkWaveId;
  readonly grossCreditsNtd: number;
  readonly operatingDeductionsNtd: number;
  readonly netBalanceDeltaNtd: number;
  readonly dailyChallengeBonusAwardedNtd: number;
  readonly caopuTunnelComplianceBonusNtd: number;
  readonly acousticComfortBonusNtd: number;
  readonly shorePowerIsolationBonusNtd: number;
  readonly totalDebitsNtd: number;
  readonly totalCreditsNtd: number;
  readonly discrepancy: 0;
  readonly postings: readonly LedgerPostingLine[];
  readonly updatedSave: CareerSaveV5;
  readonly receiptChecksumHex: string;
}
