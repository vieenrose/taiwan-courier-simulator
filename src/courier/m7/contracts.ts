/**
 * Taiwan Courier Simulator (台灣宅配模擬器) — v1.1-dev Milestone 7
 * Canonical Frozen Unions, Constants & Contracts for Mountain Crossings & v1.0.1 Polish.
 * Pure deterministic TypeScript; zero external runtime dependencies.
 */

export type FleetVehicleTier =
  | 'TIER_0_SCOOTER_125'
  | 'TIER_1_COMPACT_VAN'
  | 'TIER_2A_BOX_3T5'
  | 'TIER_2B_REEFER_DUAL';

export const FLEET_VEHICLE_TIERS: readonly FleetVehicleTier[] = Object.freeze([
  'TIER_0_SCOOTER_125',
  'TIER_1_COMPACT_VAN',
  'TIER_2A_BOX_3T5',
  'TIER_2B_REEFER_DUAL',
]);

export const HEAVY_COE_RIG_ALLOWED = false as const;
export const HEAVY_COE_RIG_COUNT = 0 as const;

export type SafeParodyBrandId =
  | 'lynx_home'
  | 'gull_way'
  | 'wind_grid'
  | 'tung_jung'
  | 'jupi_smartbox'
  | 'bobo_swift'
  | 'pcfast_netdash'
  | 'koowind'
  | 'formosa_post'
  | 'mart_8_12'
  | 'all_neighbor'
  | 'lucky_haoke';

export const SAFE_PARODY_BRAND_IDS: readonly SafeParodyBrandId[] = Object.freeze([
  'lynx_home',
  'gull_way',
  'wind_grid',
  'tung_jung',
  'jupi_smartbox',
  'bobo_swift',
  'pcfast_netdash',
  'koowind',
  'formosa_post',
  'mart_8_12',
  'all_neighbor',
  'lucky_haoke',
]);

export type SafeParodyFuelBrandId = 'east_oil';
export const SAFE_PARODY_FUEL_BRAND_ID = 'east_oil' as const;
export const SAFE_PARODY_FUEL_BRAND_LABEL_ZH = '東油加油站' as const;

export type ExtendedSafeParodyBrandId = SafeParodyBrandId | SafeParodyFuelBrandId;

export const SAFE_PARODY_BRAND_LABELS_ZH: Readonly<Record<ExtendedSafeParodyBrandId, string>> =
  Object.freeze({
    lynx_home: '山貓宅急送',
    gull_way: '鷗途冷鏈速運',
    wind_grid: '風格智配',
    tung_jung: '東榮貨運',
    jupi_smartbox: '橘皮智取店',
    bobo_swift: '波波快遞',
    pcfast_netdash: '網速快配',
    koowind: '酷風電商物流',
    formosa_post: '寶島郵務包裹',
    mart_8_12: '八么二超商門市',
    all_neighbor: '全鄰生鮮超市',
    lucky_haoke: '好客來社區門市',
    east_oil: '東油加油站',
  });

export type EastTaiwanDepotId =
  | 'HUALIEN_MEILUN'
  | 'JIAN_ZHONGZHENG'
  | 'GUANGFU_SUGAR'
  | 'RUISUI_STATION'
  | 'YULI_ZHONGSHAN'
  | 'CHISHANG_FUXING'
  | 'CHENGGONG_HARBOR';

export const EAST_TAIWAN_DEPOT_IDS: readonly EastTaiwanDepotId[] = Object.freeze([
  'HUALIEN_MEILUN',
  'JIAN_ZHONGZHENG',
  'GUANGFU_SUGAR',
  'RUISUI_STATION',
  'YULI_ZHONGSHAN',
  'CHISHANG_FUXING',
  'CHENGGONG_HARBOR',
]);

export type EastTaiwanHighwayName =
  | '台9線'
  | '台11線'
  | '台30線玉長公路'
  | '193縣道'
  | '花64瑞港公路'
  | '台11甲光豐公路';

export const EAST_TAIWAN_HIGHWAY_NAMES: readonly EastTaiwanHighwayName[] = Object.freeze([
  '台9線',
  '台11線',
  '台30線玉長公路',
  '193縣道',
  '花64瑞港公路',
  '台11甲光豐公路',
]);

export type GamepadProfileId = 'xbox_standard' | 'dualshock4' | 'dualsense' | 'generic';

export const GAMEPAD_PROFILE_IDS: readonly GamepadProfileId[] = Object.freeze([
  'xbox_standard',
  'dualshock4',
  'dualsense',
  'generic',
]);

export type MountainCrossingCorridorId = 'TA30_YUCHANG_CROSSING' | 'TA11A_GUANGFENG_CROSSING';

export const MOUNTAIN_CROSSING_CORRIDOR_IDS: readonly MountainCrossingCorridorId[] = Object.freeze([
  'TA30_YUCHANG_CROSSING',
  'TA11A_GUANGFENG_CROSSING',
]);

export type CrossingDirection = 'VALLEY_TO_COAST' | 'COAST_TO_VALLEY';

// Exact MOTC 玉長隧道 compliance constants
export const YUCHANG_TUNNEL_BORE_LENGTH_M = 2660 as const;
export const YUCHANG_TUNNEL_WEST_PORTAL_ELEV_M = 215 as const;
export const YUCHANG_TUNNEL_EAST_PORTAL_ELEV_M = 180 as const;
export const YUCHANG_TUNNEL_SPEED_LIMIT_KMH = 50 as const;
export const YUCHANG_TUNNEL_SPEED_GRACE_KMH = 5 as const;
export const YUCHANG_TUNNEL_ENFORCEMENT_KMH = 55 as const;
export const YUCHANG_PRE_PORTAL_LIGHT_PROMPT_M = 150 as const;
export const YUCHANG_HEADLIGHT_VIOLATION_NTD = 1200 as const;
export const YUCHANG_SPEED_VIOLATION_NTD = 1200 as const;
export const YUCHANG_LANE_CHANGE_VIOLATION_NTD = 900 as const;
export const YUCHANG_SAFE_FOLLOWING_DISTANCE_M = 50 as const;

// Exact mountain grade & brake thermal constants
export const MOUNTAIN_AMBIENT_TEMP_C = 35 as const;
export const BRAKE_THERMAL_WARNING_TEMP_C = 220 as const;
export const BRAKE_THERMAL_FADE_TEMP_C = 280 as const;
export const BRAKE_THERMAL_MAX_CAP_TEMP_C = 420 as const;
export const STEEP_GRADE_WEAR_THRESHOLD_PCT = 6.0 as const;
export const TA30_YUCHANG_MAX_GRADE_PCT = 8.5 as const;
export const TA11A_GUANGFENG_MAX_GRADE_PCT = 9.0 as const;
export const TA11A_GUANGFENG_LENGTH_KM = 19.2 as const;
export const TA11A_GUANGFENG_LENGTH_M = 19200 as const;
export const TA11A_ADVISORY_MIN_KMH = 35 as const;
export const TA11A_ADVISORY_MAX_KMH = 40 as const;

// v1.0.1 Polish constants
export const VIOLATION_STAR_RATING_CAP = 4.5 as const;
export const CLEAN_SHIFT_MAX_STARS = 5.0 as const;
export const DRIVING_PILL_DOM_SELECTOR = '#courierDrivingPill' as const;
export const ODOMETER_BASELINE_SUFFIX_ZH = '(含車隊移交里程)' as const;

export type TunnelComplianceBadgeState =
  | '合規 ✓'
  | '請立即開頭燈'
  | '隧道超速警戒'
  | '禁止變換車道';

export type TunnelViolationKind =
  | 'HEADLIGHT_OFF_IN_BORE'
  | 'TUNNEL_OVERSPEED'
  | 'ILLEGAL_LANE_CHANGE';

export interface TunnelComplianceRule {
  readonly corridorId: MountainCrossingCorridorId;
  readonly tunnelNameZh: string;
  readonly boreLengthM: number;
  readonly speedLimitKmh: number;
  readonly speedGraceKmh: number;
  readonly enforcementThresholdKmh: number;
  readonly prePortalLightPromptM: number;
  readonly headlightViolationNtd: number;
  readonly speedViolationNtd: number;
  readonly laneChangeViolationNtd: number;
  readonly safeFollowingDistanceM: number;
  readonly mandatoryHeadlightSignZh: '請開頭燈';
  readonly noLaneChangeSignZh: '禁變換車道';
}

export interface TunnelViolationEvent {
  readonly kind: TunnelViolationKind;
  readonly fineNtd: number;
  readonly timestampMs: number;
  readonly distanceInsideBoreM: number;
  readonly measuredSpeedKmh: number;
  readonly messageZh: string;
}

export interface TunnelComplianceState {
  readonly signedDistanceFromEntryPortalM: number;
  readonly inPrePortalZone: boolean;
  readonly inTunnelBore: boolean;
  readonly distanceInsideBoreM: number;
  readonly headlightsOn: boolean;
  readonly prePortalLightPromptActive: boolean;
  readonly speedKmh: number;
  readonly isSpeedGraceWarning: boolean;
  readonly isOverspeedEnforced: boolean;
  readonly followingDistanceM: number | null;
  readonly isFollowingDistanceSafe: boolean;
  readonly eyeAdaptationLuminance: number;
  readonly badgeState: TunnelComplianceBadgeState;
  readonly stepViolations: readonly TunnelViolationEvent[];
  readonly totalViolationsCount: number;
  readonly totalPenaltyNtd: number;
  readonly headlightFineLatchedInBore: boolean;
  readonly speedFineLatchedInBore: boolean;
}

export interface TunnelComplianceStepInput {
  readonly signedDistanceFromEntryPortalM: number;
  readonly speedKmh: number;
  readonly headlightsOn: boolean;
  readonly laneChangeExecuted: boolean;
  readonly followingDistanceM: number | null;
  readonly timestampMs: number;
  readonly exteriorDaylightFactor?: number;
}

export interface CorridorElevationWaypoint {
  readonly distanceWestToEastM: number;
  readonly elevationM: number;
  readonly isHairpinSection: boolean;
  readonly advisorySpeedKmh: number;
}

export interface MountainGradeProfile {
  readonly corridorId: MountainCrossingCorridorId;
  readonly highwayName: EastTaiwanHighwayName;
  readonly displayNameZh: string;
  readonly westJunctionDepotId: EastTaiwanDepotId;
  readonly eastCoastAnchorLabelZh: string;
  readonly totalLengthM: number;
  readonly totalLengthKm: number;
  readonly hasBoredTunnel: boolean;
  readonly tunnelNameZh: string | null;
  readonly tunnelBoreLengthM: number;
  readonly westPortalDistanceM: number | null;
  readonly eastPortalDistanceM: number | null;
  readonly westPortalElevM: number | null;
  readonly eastPortalElevM: number | null;
  readonly crestElevM: number;
  readonly maxAllowedGradePct: number;
  readonly peakMeasuredGradePct: number;
  readonly advisorySpeedMinKmh: number;
  readonly advisorySpeedMaxKmh: number;
  readonly hairpinCount: number;
  readonly waypoints: readonly CorridorElevationWaypoint[];
}

export interface CorridorElevationSample {
  readonly corridorId: MountainCrossingCorridorId;
  readonly direction: CrossingDirection;
  readonly distanceAlongTraverseM: number;
  readonly canonicalWestToEastM: number;
  readonly elevationM: number;
  readonly signedGradePct: number;
  readonly absGradePct: number;
  readonly inTunnelBore: boolean;
  readonly signedDistanceFromEntryPortalM: number | null;
  readonly isHairpinSection: boolean;
  readonly advisorySpeedKmh: number;
}

export type EngineBrakeGearState = 'D' | 'D2' | 'D1' | 'L';

export type BrakeThermalAlertLevel = 'NOMINAL' | 'WARNING' | 'FADE';

export interface MountainGradeStepInput {
  readonly vehicleTier: FleetVehicleTier;
  readonly signedGradePct: number;
  readonly speedKmh: number;
  readonly dtSeconds: number;
  readonly currentBrakeTempC: number;
  readonly gearState: EngineBrakeGearState;
  readonly serviceBrakePedal01: number;
  readonly cargoLoadRatio01?: number;
  readonly reeferActive?: boolean;
  readonly ambientTempC?: number;
}

export interface MountainGradeStepResult {
  readonly vehicleTier: FleetVehicleTier;
  readonly signedGradePct: number;
  readonly absGradePct: number;
  readonly distanceStepM: number;
  readonly fuelConsumedLiters: number;
  readonly tractionFuelLiters: number;
  readonly reeferExtraFuelLiters: number;
  readonly reeferPowerDrawKw: number;
  readonly previousBrakeTempC: number;
  readonly nextBrakeTempC: number;
  readonly brakeTempDeltaC: number;
  readonly engineBrakeRetardRatio01: number;
  readonly thermalAlertLevel: BrakeThermalAlertLevel;
  readonly isThermalWarning: boolean;
  readonly isBrakeFade: boolean;
  readonly brakeFadeEfficiency01: number;
  readonly isSteepGradeAcceleratedWear: boolean;
  readonly brakeWearDeltaPct: number;
  readonly drivetrainWearDeltaPct: number;
}

export type CoastalJunctionNodeId =
  | 'FENGBIN_COAST_JCT'
  | 'DAGANGKOU_COAST_JCT'
  | 'NINGPU_YUCHANG_JCT';

export type LoopNetworkNodeId = EastTaiwanDepotId | CoastalJunctionNodeId;

export interface LoopNetworkNode {
  readonly nodeId: LoopNetworkNodeId;
  readonly kind: 'DEPOT' | 'COASTAL_JUNCTION';
  readonly depotId: EastTaiwanDepotId | null;
  readonly labelZh: string;
  readonly regionCorridor: 'VALLEY_TA9' | 'COAST_TA11' | 'DUAL_ANCHOR';
  readonly elevationM: number;
}

export interface LoopNetworkEdge {
  readonly edgeId: string;
  readonly fromNodeId: LoopNetworkNodeId;
  readonly toNodeId: LoopNetworkNodeId;
  readonly highwayName: EastTaiwanHighwayName;
  readonly mountainCorridorId: MountainCrossingCorridorId | null;
  readonly distanceKm: number;
  readonly nominalSpeedKmh: number;
  readonly maxGradePct: number;
  readonly hasTunnelBore: boolean;
  readonly stormExposureFactor01: number;
}

export interface ClosedLoopNetworkGraph {
  readonly nodes: readonly LoopNetworkNode[];
  readonly edges: readonly LoopNetworkEdge[];
  readonly depotIds: readonly EastTaiwanDepotId[];
  readonly mountainCorridorIds: readonly MountainCrossingCorridorId[];
  readonly closesTa9ToTa11Loop: boolean;
}

export type WeatherStormLevel = 'CLEAR' | 'RAIN_BREEZE' | 'STORM_CROSSWIND';

export interface CrossCorridorRouteOption {
  readonly optionId: string;
  readonly routeLabelZh: string;
  readonly primaryCrossingCorridorId: MountainCrossingCorridorId | null;
  readonly nodePath: readonly LoopNetworkNodeId[];
  readonly highwaysTraversed: readonly EastTaiwanHighwayName[];
  readonly distanceKm: number;
  readonly etaMinutes: number;
  readonly fuelCostNtd: number;
  readonly fuelStationBrandId: SafeParodyFuelBrandId;
  readonly brakeWearDeltaPct: number;
  readonly stormCrosswindRisk01: number;
  readonly usesMountainShortcut: boolean;
  readonly traversesYuchangTunnel: boolean;
  readonly compositeUtilityCost: number;
}

export interface RouteComparisonInput {
  readonly originDepotId: EastTaiwanDepotId;
  readonly destinationDepotId: EastTaiwanDepotId;
  readonly vehicleTier: FleetVehicleTier;
  readonly weather?: WeatherStormLevel;
  readonly reeferActive?: boolean;
}

export interface RouteComparisonQuote {
  readonly originDepotId: EastTaiwanDepotId;
  readonly destinationDepotId: EastTaiwanDepotId;
  readonly vehicleTier: FleetVehicleTier;
  readonly weather: WeatherStormLevel;
  readonly recommendedOption: CrossCorridorRouteOption;
  readonly options: readonly CrossCorridorRouteOption[];
  readonly shortcutDistanceSavedKm: number;
  readonly shortcutEtaSavedMinutes: number;
  readonly recommendationZh: string;
}

export type CameraPerspectiveMode = 'cockpit_1p' | 'chase_3p' | 'hood_1p' | 'depot_orbit';

export interface CockpitHudVisibilityInput {
  readonly cameraMode: CameraPerspectiveMode;
  readonly isDrivingShiftActive?: boolean;
}

export interface CockpitHudVisibilityPolicy {
  readonly cameraMode: CameraPerspectiveMode;
  readonly drivingPillSelector: typeof DRIVING_PILL_DOM_SELECTOR;
  readonly showDrivingPill: boolean;
  readonly drivingPillCssDisplay: 'none' | 'flex';
  readonly showDiegeticSteeringHubReadout: boolean;
  readonly steeringHubFullyUnoccluded: boolean;
  readonly reasonZh: string;
}

export interface ShiftStarRatingCapInput {
  readonly totalStops: number;
  readonly onTimeStops: number;
  readonly cargoIntegrityPct: number;
  readonly breachPenaltyNtd: number;
  readonly tunnelViolationsCount: number;
}

export interface ShiftStarRatingResult {
  readonly uncappedStars: number;
  readonly finalStars: number;
  readonly maxAllowedStars: number;
  readonly isCappedByViolation: boolean;
  readonly breachPenaltyNtd: number;
  readonly tunnelViolationsCount: number;
  readonly summaryZh: string;
}

export type MountainCrossingMissionId =
  | 'M7_TA30_YULI_CHENGGONG_LOOP'
  | 'M7_TA11A_GUANGFU_FENGBIN_EXPRESS'
  | 'M7_FULL_COAST_VALLEY_RING';

export interface MountainCrossingMissionSpec {
  readonly missionId: MountainCrossingMissionId;
  readonly titleZh: string;
  readonly subtitleZh: string;
  readonly clientBrandId: SafeParodyBrandId;
  readonly refuelPartnerBrandId: SafeParodyFuelBrandId;
  readonly originDepotId: EastTaiwanDepotId;
  readonly destinationDepotId: EastTaiwanDepotId;
  readonly intermediateDepotIds: readonly EastTaiwanDepotId[];
  readonly requiredCorridorIds: readonly MountainCrossingCorridorId[];
  readonly recommendedVehicleTier: FleetVehicleTier;
  readonly allowedVehicleTiers: readonly FleetVehicleTier[];
  readonly targetSlaMinutes: number;
  readonly basePayoutNtd: number;
  readonly mountainHazardBonusNtd: number;
  readonly requiresReeferColdChain: boolean;
  readonly forbidBrakeThermalFade: boolean;
  readonly notesZh: string;
}

export interface MountainMissionCompletionInput {
  readonly elapsedMinutes: number;
  readonly cargoIntegrityPct: number;
  readonly traversedCorridorIds: readonly MountainCrossingCorridorId[];
  readonly vehicleTierUsed: FleetVehicleTier;
  readonly breachPenaltyNtd: number;
  readonly tunnelViolationsCount: number;
  readonly tunnelFineNtd: number;
  readonly peakBrakeTempC: number;
  readonly reeferMaintained?: boolean;
}

export interface MountainMissionCompletionResult {
  readonly missionId: MountainCrossingMissionId;
  readonly completed: boolean;
  readonly failureReasonsZh: readonly string[];
  readonly onTime: boolean;
  readonly netPayoutNtd: number;
  readonly starRating: ShiftStarRatingResult;
}
