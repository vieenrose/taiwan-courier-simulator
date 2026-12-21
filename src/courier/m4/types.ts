/**
 * Pure-TypeScript domain contracts and literal unions for East-Taiwan Courier Milestone 4.
 * Strictly isolated from engine, physics, audio, and browser globals.
 */

export type FleetVehicleTier =
  | 'TIER_0_SCOOTER_125'
  | 'TIER_1_COMPACT_VAN'
  | 'TIER_2A_BOX_3T5'
  | 'TIER_2B_REEFER_DUAL';

export const FLEET_VEHICLE_TIERS: readonly FleetVehicleTier[] = [
  'TIER_0_SCOOTER_125',
  'TIER_1_COMPACT_VAN',
  'TIER_2A_BOX_3T5',
  'TIER_2B_REEFER_DUAL',
] as const;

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

export const SAFE_PARODY_BRAND_IDS: readonly SafeParodyBrandId[] = [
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
] as const;

export type EastTaiwanDepotId =
  | 'HUALIEN_MEILUN'
  | 'JIAN_ZHONGZHENG'
  | 'GUANGFU_SUGAR'
  | 'RUISUI_STATION'
  | 'YULI_ZHONGSHAN'
  | 'CHISHANG_FUXING'
  | 'CHENGGONG_HARBOR';

export const EAST_TAIWAN_DEPOT_IDS: readonly EastTaiwanDepotId[] = [
  'HUALIEN_MEILUN',
  'JIAN_ZHONGZHENG',
  'GUANGFU_SUGAR',
  'RUISUI_STATION',
  'YULI_ZHONGSHAN',
  'CHISHANG_FUXING',
  'CHENGGONG_HARBOR',
] as const;

export type CameraPerspectiveMode = 'chase_3p' | 'cockpit_1p';

export type WiperSpeedMode = 'off' | 'intermittent' | 'low' | 'high';

export type GamepadProfileId = 'xbox_standard' | 'dualshock4' | 'dualsense' | 'generic';

export type DiurnalPhase = 'dawn' | 'morning' | 'golden_hour' | 'dusk' | 'night';

export type LandmarkZoneId = 'hualien_port' | 'chishang_paddies' | 'chenggong_harbor';

export type WeatherKind = 'clear' | 'overcast' | 'light_rain' | 'monsoon_rain';

export type HandoffStage = 'approaching' | 'greeting' | 'scanning' | 'accepted' | 'idle';

export type NpcAnimationState =
  | 'idle_breathe'
  | 'wave_greeting'
  | 'hold_clipboard'
  | 'accept_parcel_bow'
  | 'cvs_door_walk';

export type AmbientAudioCueId = 'harbor_gulls' | 'paddy_wind' | 'fish_auction';

export type RumblePulseReason = 'bridge_joint' | 'tail_lift_latch' | 'parcel_scan';

export type LandmarkBonusSpecialty = 'harbor_priority' | 'agri_heavy' | 'cold_chain_sashimi';

export type NpcCourierRole = 'recipient' | 'guard' | 'cvs_walker';

export interface Vec2XZ {
  readonly x: number;
  readonly z: number;
}

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface Rgb01 {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export interface CockpitPose {
  readonly tierId: FleetVehicleTier;
  readonly isLeftHandDriveCab: boolean;
  readonly baseEyeOffsetLocal: Vec3;
  readonly eyeOffsetLocal: Vec3;
  readonly steeringRatio: number;
  readonly wheelVisualAngleRad: number;
  readonly wheelVisualAngleDeg: number;
  readonly headBobOffsetY: number;
  readonly maxVerticalTravelM: number;
  readonly cabPitchTiltRad: number;
  readonly fovDeg: number;
  readonly withinCabBounds: boolean;
}

export interface WiperWetnessState {
  readonly mode: WiperSpeedMode;
  readonly cyclePhase01: number;
  readonly bladeAngleRad: number;
  readonly sweepDeltaRad: number;
  readonly angularVelocityRadPerSec: number;
  readonly windshieldWetness01: number;
  readonly clearedArcFactor01: number;
  readonly dwellRemainingSec: number;
}

export interface CockpitTelemetryState {
  readonly tierId: FleetVehicleTier;
  readonly perspective: CameraPerspectiveMode;
  readonly cullExteriorCargo: boolean;
  readonly pose: CockpitPose;
  readonly wiper: WiperWetnessState;
  readonly speedDisplayKmh: number;
  readonly headlightsOn: boolean;
  readonly blinkerLeftOn: boolean;
  readonly blinkerRightOn: boolean;
  readonly tailLiftLocked: boolean;
  readonly reeferSetpointCelsius: number | null;
}

export interface GamepadGlyphMap {
  readonly profileId: GamepadProfileId;
  readonly confirm: string;
  readonly cancel: string;
  readonly doorsLift: string;
  readonly enterExit: string;
  readonly brake: string;
  readonly throttle: string;
  readonly blinkerLeft: string;
  readonly blinkerRight: string;
  readonly toggleCamera: string;
  readonly headlights: string;
  readonly wipers: string;
}

export interface RumblePulseEvent {
  readonly strongMagnitude: number;
  readonly weakMagnitude: number;
  readonly durationMs: number;
  readonly reason: RumblePulseReason;
}

export type RawGamepadButtonInput =
  | number
  | boolean
  | {
      readonly pressed?: boolean | undefined;
      readonly value?: number | undefined;
    };

export interface GamepadEventContext {
  readonly onBridgeJoint?: boolean | undefined;
  readonly tailLiftJustLatched?: boolean | undefined;
  readonly parcelJustScanned?: boolean | undefined;
}

export interface ProcessedGamepadFrame {
  readonly profileId: GamepadProfileId;
  readonly glyphs: GamepadGlyphMap;
  readonly rawSteerAxis: number;
  readonly deadzonedSteerAxis: number;
  readonly speedAttenuationFactor: number;
  readonly steering: number;
  readonly throttle: number;
  readonly brake: number;
  readonly vehicleLockedByTailLift: boolean;
  readonly scanConfirmPressed: boolean;
  readonly cancelPressed: boolean;
  readonly doorsTailLiftToggleRequested: boolean;
  readonly enterExitCabRequested: boolean;
  readonly blinkerLeftToggleRequested: boolean;
  readonly blinkerRightToggleRequested: boolean;
  readonly activePerspectiveToggleRequested: boolean;
  readonly headlightsToggleRequested: boolean;
  readonly wiperCycleRequested: boolean;
  readonly pressedButtonsSnapshot: readonly boolean[];
  readonly rumbleEvents: readonly RumblePulseEvent[];
}

export interface DiurnalLightingSample {
  readonly clockMinutes: number;
  readonly weatherKind: WeatherKind;
  readonly inTunnel: boolean;
  readonly phase: DiurnalPhase;
  readonly sunElevationDeg: number;
  readonly sunAzimuthDeg: number;
  readonly skyZenithRgb: Rgb01;
  readonly skyHorizonRgb: Rgb01;
  readonly hemisphericDiffuseIntensity: number;
  readonly hemisphericGroundIntensity: number;
  readonly fogDensityExp2: number;
  readonly emissiveAutoFactor: number;
  readonly headlightsRequired: boolean;
  readonly rainStreakIntensity01: number;
  readonly tireSprayIntensity01: number;
}

export interface LandmarkSpec {
  readonly id: LandmarkZoneId;
  readonly labelZhTw: string;
  readonly subtitleEn: string;
  readonly nearestDepotId: EastTaiwanDepotId;
  readonly partnerBrandId: SafeParodyBrandId;
  readonly centerXZ: Vec2XZ;
  readonly cullRadiusM: number;
  readonly ambientAudioCueId: AmbientAudioCueId;
  readonly bonusSpecialty: LandmarkBonusSpecialty;
  readonly contractBonusMultiplier: number;
}

export interface ActiveLandmarkContractFlags {
  readonly coldChain?: boolean | undefined;
  readonly harborPriority?: boolean | undefined;
  readonly agriHeavy?: boolean | undefined;
}

export interface ActiveLandmarkZoneEntry {
  readonly id: LandmarkZoneId;
  readonly distanceM: number;
  readonly spec: LandmarkSpec;
}

export interface LandmarkProximityResult {
  readonly activeZones: readonly ActiveLandmarkZoneEntry[];
  readonly activeZoneIds: readonly LandmarkZoneId[];
  readonly nearestLandmarkId: LandmarkZoneId | null;
  readonly distanceM: number;
  readonly shouldEnableZoneMap: boolean;
  readonly ambientAudioCueId: AmbientAudioCueId | null;
  readonly bonusMultiplier: number;
}

export interface NpcAgentInput {
  readonly npcId: string;
  readonly stopId: string;
  readonly role: NpcCourierRole;
  readonly positionXZ: Vec2XZ;
  readonly defaultYawRad: number;
  readonly cvsDoorPosXZ?: Vec2XZ | undefined;
}

export interface NpcMicroInteractionState {
  readonly npcId: string;
  readonly stopId: string;
  readonly animationState: NpcAnimationState;
  readonly distanceToCourierM: number;
  readonly facingYawRad: number;
  readonly armRaiseRad: number;
  readonly torsoPitchRad: number;
  readonly headBobY: number;
  readonly walkOffsetLocal: Vec3;
  readonly cvsDoorAperture01: number;
}
