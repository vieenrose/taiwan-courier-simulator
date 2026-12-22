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

export type LandmarkZoneId =
  | 'hualien_port'
  | 'chishang_paddies'
  | 'chenggong_harbor';

export const LANDMARK_ZONE_IDS: readonly LandmarkZoneId[] = Object.freeze([
  'hualien_port',
  'chishang_paddies',
  'chenggong_harbor',
]);

export interface PointXZ {
  readonly x: number;
  readonly z: number;
}

export const LANDMARK_ZONE_CENTERS: Readonly<Record<LandmarkZoneId, PointXZ>> = Object.freeze({
  hualien_port: Object.freeze({ x: 640, z: 480 }),
  chishang_paddies: Object.freeze({ x: -320, z: -8450 }),
  chenggong_harbor: Object.freeze({ x: 1480, z: -11200 }),
});

export type GamepadProfileId =
  | 'xbox_standard'
  | 'dualshock4'
  | 'dualsense'
  | 'generic';

export const GAMEPAD_PROFILE_IDS: readonly GamepadProfileId[] = Object.freeze([
  'xbox_standard',
  'dualshock4',
  'dualsense',
  'generic',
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

export const CAREER_STORAGE_KEY = 'tts.courier.career.v1' as const;
export const CAREER_SCHEMA_VERSION = 1 as const;
export const DEFAULT_STARTER_ODOMETER_KM = 14286.0 as const;

export const NAV_OFF_ROUTE_TRIGGER_M = 28 as const;
export const NAV_OFF_ROUTE_CLEAR_M = 18 as const;
export const NAV_MINIMAP_FOOTER_TOP_Y = 0.82 as const;
export const YUCHANG_TUNNEL_RULE_BANNER =
  '台30 玉長隧道 <= 50 km/h · 開燈 · 禁變換車道' as const;

export const TRAFFIC_MAX_POOL_SIZE = 10 as const;
export const TRAFFIC_MIN_SAFE_CLEARANCE_M = 4.5 as const;
export const TRAFFIC_HIGH_BEAM_DIP_RANGE_M = 60 as const;

export type NavManeuverKind =
  | 'depart'
  | 'continue_straight'
  | 'turn_right'
  | 'turn_left'
  | 'enter_tunnel'
  | 'curb_stop_right'
  | 'arrive_destination';

export type NavNodeKind =
  | 'depot'
  | 'town_junction'
  | 'tunnel_portal'
  | 'tunnel_interior'
  | 'landmark'
  | 'cvs_curb_bay'
  | 'corridor_anchor';

export interface NavWaypoint {
  readonly id: string;
  readonly labelZh: string;
  readonly kind: NavNodeKind;
  readonly posXZ: PointXZ;
  readonly highway: EastTaiwanHighwayName;
  readonly speedLimitKmh: number;
  readonly isTunnelZone: boolean;
  readonly isCurbBayStop: boolean;
  readonly depotId?: EastTaiwanDepotId;
  readonly landmarkId?: LandmarkZoneId;
}

export interface NavEdge {
  readonly fromId: string;
  readonly toId: string;
  readonly highway: EastTaiwanHighwayName;
  readonly speedLimitKmh: number;
  readonly distanceM: number;
  readonly isTunnelSegment: boolean;
}

export interface NavRouteGraph {
  readonly waypoints: Readonly<Record<string, NavWaypoint>>;
  readonly waypointOrder: readonly string[];
  readonly edges: readonly NavEdge[];
  readonly adjacency: Readonly<Record<string, readonly NavEdge[]>>;
  readonly bounds: {
    readonly minX: number;
    readonly maxX: number;
    readonly minZ: number;
    readonly maxZ: number;
  };
}

export interface MinimapNormalizedPoint {
  readonly x: number;
  readonly y: number;
  readonly nodeId: string;
}

export interface NavOffRouteState {
  readonly isOffRoute: boolean;
  readonly lateralDeviationM: number;
  readonly recalculationCount: number;
}

export interface NavGuidanceFrame {
  readonly resolvedPathIds: readonly string[];
  readonly activeSegmentIndex: number;
  readonly activeHighway: EastTaiwanHighwayName;
  readonly speedLimitKmh: number;
  readonly distanceRemainingM: number;
  readonly nextManeuverDistanceM: number;
  readonly nextManeuverKind: NavManeuverKind;
  readonly nextWaypointId: string;
  readonly instructionZh: string;
  readonly etaSeconds: number;
  readonly tunnelRuleActive: boolean;
  readonly tunnelRuleBannerZh: string | null;
  readonly isOffRoute: boolean;
  readonly lateralDeviationM: number;
  readonly recalculationCount: number;
  readonly offRouteState: NavOffRouteState;
  readonly minimapPolyline: readonly MinimapNormalizedPoint[];
  readonly minimapPlayerPoint: { readonly x: number; readonly y: number };
  readonly minimapFooterMarginTopY: number;
}

export type TrafficTurnIndicator = 'none' | 'left' | 'right' | 'hazard';

export type TrafficSignalPhase = 'green' | 'amber' | 'red' | 'uncontrolled';

export type TrafficYieldReason =
  | 'none'
  | 'lead_vehicle_headway'
  | 'player_ahead_or_curb_park'
  | 'red_or_amber_signal'
  | 'crosswalk_pedestrian'
  | 'opposing_turn_conflict';

export type TrafficLaneDirection = 'southbound' | 'northbound';

export interface TrafficAgentState {
  readonly agentId: string;
  readonly laneDirection: TrafficLaneDirection;
  readonly corridorHighway: EastTaiwanHighwayName;
  readonly splineS: number;
  readonly lateralOffsetM: number;
  readonly speedMps: number;
  readonly speedKmh: number;
  readonly desiredSpeedMps: number;
  readonly accelMps2: number;
  readonly vehicleLengthM: number;
  readonly turnIndicator: TrafficTurnIndicator;
  readonly yieldReason: TrafficYieldReason;
  readonly highBeamActive: boolean;
  readonly lowBeamActive: boolean;
  readonly clearanceAheadM: number;
}

export interface TrafficIntersectionControl {
  readonly splineS: number;
  readonly stopLineRadiusM: number;
  readonly signalPhase: TrafficSignalPhase;
  readonly crosswalkOccupied: boolean;
  readonly turnIntent?: 'straight' | 'left' | 'right';
}

export interface TrafficPoolConfig {
  readonly corridorLengthM?: number;
  readonly southboundCount?: number;
  readonly northboundCount?: number;
  readonly corridorHighway?: EastTaiwanHighwayName;
  readonly coastalOpposingSpacingM?: number;
  readonly desiredSpeedKmh?: number;
}

export interface TrafficStepInput {
  readonly dtSeconds: number;
  readonly corridorLengthM?: number;
  readonly isNight: boolean;
  readonly playerSplineS: number;
  readonly playerSpeedMps: number;
  readonly playerLaneDirection?: TrafficLaneDirection;
  readonly playerCurbParking?: boolean;
  readonly playerHazardLights?: boolean;
  readonly intersections?: readonly TrafficIntersectionControl[];
}

export interface TrafficStepResult {
  readonly agents: readonly TrafficAgentState[];
  readonly minClearanceM: number;
  readonly collisionCount: number;
  readonly opposingMeanSpacingM: number;
  readonly opposingPassIntervalsM: readonly number[];
  readonly dippedHighBeamCount: number;
  readonly yieldingAgentCount: number;
}

export interface KeyValueStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface CareerSavePayloadV1 {
  readonly odometerKm: number;
  readonly walletNtd: number;
  readonly activeDepotId: EastTaiwanDepotId;
  readonly activeVehicleTier: FleetVehicleTier;
  readonly unlockedVehicleTiers: readonly FleetVehicleTier[];
  readonly vehicleConditionByTier: Readonly<Record<FleetVehicleTier, number>>;
  readonly hubReputation: Readonly<Record<EastTaiwanDepotId, number>>;
  readonly completedRouteBadges: readonly string[];
  readonly completedShiftCount: number;
  readonly onboardingCompleted: boolean;
}

export interface CareerSaveEnvelopeV1 {
  readonly schemaVersion: typeof CAREER_SCHEMA_VERSION;
  readonly storageKey: typeof CAREER_STORAGE_KEY;
  readonly savedAtIso: string;
  readonly checksumHex: string;
  readonly payload: CareerSavePayloadV1;
}

export type CareerLoadStatus = 'ok' | 'empty_default' | 'recovered_corrupt';

export interface CareerLoadResult {
  readonly status: CareerLoadStatus;
  readonly payload: CareerSavePayloadV1;
  readonly envelope: CareerSaveEnvelopeV1 | null;
  readonly reason: string | null;
}

export interface ShiftSettlementDelta {
  readonly drivenDistanceKm: number;
  readonly netPayoutNtd: number;
  readonly depotId: EastTaiwanDepotId;
  readonly reputationDelta: number;
  readonly activeVehicleTier?: FleetVehicleTier;
  readonly unlockVehicleTiers?: readonly FleetVehicleTier[];
  readonly repairCostNtd?: number;
  readonly repairedConditionByTier?: Readonly<Partial<Record<FleetVehicleTier, number>>>;
  readonly wearDeltaByTier?: Readonly<Partial<Record<FleetVehicleTier, number>>>;
  readonly earnedRouteBadgeIds?: readonly string[];
  readonly markOnboardingCompleted?: boolean;
}

export type OnboardingStepId =
  | 'choose_hub_or_quickplay'
  | 'cockpit_controls_check'
  | 'legal_bay_park'
  | 'pda_scan_and_deliver'
  | 'shift_settlement_complete';

export type OnboardingEventKind =
  | 'lobby_confirmed'
  | 'cockpit_checked'
  | 'bay_parked'
  | 'parcel_delivered'
  | 'settlement_confirmed'
  | 'step_back';

export type CameraTogglePromptText = 'R3 1P/3P' | 'RS 1P/3P' | 'V 1P/3P';

export interface OnboardingCoachPill {
  readonly stepId: OnboardingStepId;
  readonly stepNumber: number;
  readonly totalSteps: 5;
  readonly titleZh: string;
  readonly hintZh: string;
  readonly cameraPrompt: CameraTogglePromptText;
  readonly primaryActionPromptZh: string;
  readonly nonBlocking: true;
}

export interface OnboardingState {
  readonly currentStepId: OnboardingStepId;
  readonly stepIndex: number;
  readonly completedSteps: readonly OnboardingStepId[];
  readonly isCompleted: boolean;
  readonly isSkipped: boolean;
  readonly replayCount: number;
  readonly gamepadProfile: GamepadProfileId;
  readonly coachPill: OnboardingCoachPill;
}

export interface LaunchQueryFlags {
  readonly autostart: boolean;
  readonly hubId: EastTaiwanDepotId | null;
  readonly landmarkId: LandmarkZoneId | null;
  readonly rawParams: Readonly<Record<string, string>>;
}

export type ShiftLobbyMode =
  | 'continue'
  | 'hub_shift'
  | 'free_roam_landmark'
  | 'controls_calibration';

export interface ShiftLobbySelection {
  readonly mode: ShiftLobbyMode;
  readonly depotId?: EastTaiwanDepotId;
  readonly vehicleTier?: FleetVehicleTier;
  readonly shiftId?: string;
  readonly landmarkId?: LandmarkZoneId;
}

export interface LobbyHubCard {
  readonly depotId: EastTaiwanDepotId;
  readonly hubNameZh: string;
  readonly townshipZh: string;
  readonly primaryHighway: EastTaiwanHighwayName;
  readonly streetAnchorsZh: readonly string[];
  readonly recommendedShiftIds: readonly string[];
  readonly defaultVehicleTier: FleetVehicleTier;
  readonly requiredReputation: number;
  readonly unlockTierRequirement: FleetVehicleTier;
  readonly primaryBrandId: SafeParodyBrandId;
  readonly spawnXZ: PointXZ;
}

export interface LandmarkTourPreset {
  readonly landmarkId: LandmarkZoneId;
  readonly headerZh: string;
  readonly subtitleZh: string;
  readonly highway: EastTaiwanHighwayName;
  readonly centerXZ: PointXZ;
  readonly cullRadiusM: 420;
  readonly recommendedTier: FleetVehicleTier;
  readonly showcaseStopsZh: readonly string[];
}

export interface ManifestSyncStopItem {
  readonly stopId: string;
  readonly labelZh: string;
  readonly addressZh: string;
  readonly brandId: SafeParodyBrandId;
}

export interface LandmarkZoneManifestSync {
  readonly zoneKey: LandmarkZoneId | 'guangfu_zhongzheng_cvs' | EastTaiwanDepotId;
  readonly headerZh: string;
  readonly corridorLabelZh: string;
  readonly activeBrandId: SafeParodyBrandId;
  readonly centerXZ: PointXZ;
  readonly stops: readonly ManifestSyncStopItem[];
}

export interface ResolvedLobbyLaunch {
  readonly allowed: boolean;
  readonly mode: ShiftLobbyMode;
  readonly rejectionReason: string | null;
  readonly resolvedDepotId: EastTaiwanDepotId;
  readonly resolvedVehicleTier: FleetVehicleTier;
  readonly resolvedShiftId: string | null;
  readonly resolvedLandmarkId: LandmarkZoneId | null;
  readonly spawnXZ: PointXZ;
  readonly manifestSync: LandmarkZoneManifestSync;
}
