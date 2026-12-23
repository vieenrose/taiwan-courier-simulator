/**
 * Taiwan Courier Simulator (台灣宅配模擬器) v1.3-dev — Milestone 10
 * Pure-TypeScript contracts for Procedural WebAudio/Foley DSP, Taitung Southern Corridor,
 * safe-parody brand hygiene, and Career Save v4 + Acoustic Comfort Ledger.
 */

export const HEAVY_COE_RIG_ALLOWED = false as const;
export const HEAVY_COE_RIG_COUNT = 0 as const;

export const APPROVED_PARODY_BRAND_IDS = [
  'lynxhome_express',
  'zhufeng_express',
  'dongrong_freight',
  'taiwan_seagull_link',
  'jupi_smart_locker',
  'donghua_post',
  'east_oil',
] as const;

export type ApprovedParodyBrandId = (typeof APPROVED_PARODY_BRAND_IDS)[number];

export interface ParodyBrandSpec {
  readonly id: ApprovedParodyBrandId;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly serviceCategory: 'parcel_express' | 'regional_freight' | 'smart_locker' | 'postal_kiosk' | 'energy_station';
}

export const APPROVED_PARODY_BRANDS: Readonly<Record<ApprovedParodyBrandId, ParodyBrandSpec>> = {
  lynxhome_express: {
    id: 'lynxhome_express',
    nameZh: '山貓宅急送',
    nameEn: 'LYNXHOME EXPRESS',
    serviceCategory: 'parcel_express',
  },
  zhufeng_express: {
    id: 'zhufeng_express',
    nameZh: '竹風快運',
    nameEn: 'ZHUFENG EXPRESS',
    serviceCategory: 'regional_freight',
  },
  dongrong_freight: {
    id: 'dongrong_freight',
    nameZh: '東榮貨運',
    nameEn: 'DONGRONG FREIGHT',
    serviceCategory: 'regional_freight',
  },
  taiwan_seagull_link: {
    id: 'taiwan_seagull_link',
    nameZh: '台灣海鷗通',
    nameEn: 'TAIWAN SEAGULL LINK',
    serviceCategory: 'parcel_express',
  },
  jupi_smart_locker: {
    id: 'jupi_smart_locker',
    nameZh: '橘皮智取店',
    nameEn: 'JUPI SMART LOCKER',
    serviceCategory: 'smart_locker',
  },
  donghua_post: {
    id: 'donghua_post',
    nameZh: '東華郵務',
    nameEn: 'DONGHUA POSTAL SERVICE',
    serviceCategory: 'postal_kiosk',
  },
  east_oil: {
    id: 'east_oil',
    nameZh: '東油加油站',
    nameEn: 'EAST OIL',
    serviceCategory: 'energy_station',
  },
} as const;

// ============================================================================
// (a) Procedural WebAudio Bus Topology, Foley Cues & Acoustic Telemetry
// ============================================================================

export const AUDIO_BUS_IDS = [
  'master',
  'engine',
  'weather',
  'reefer',
  'foley',
  'ui',
  'ambience',
] as const;

export type AudioBusId = (typeof AUDIO_BUS_IDS)[number];

export const FOLEY_CUE_IDS = [
  'pda_scan',
  'pda_error',
  'blinker_tick',
  'wiper_sweep',
  'door_open',
  'door_close',
  'locker_clunk',
  'cod_chime',
  'footstep_asphalt',
  'footstep_gravel',
  'handtruck_roll',
  'brake_squeal',
  'typhoon_gust',
  'shore_power_plug',
] as const;

export type FoleyCueId = (typeof FOLEY_CUE_IDS)[number];

export const VEHICLE_POWERTRAIN_TIERS = ['T0', 'T1', 'T2A', 'T2B'] as const;
export type VehiclePowertrainTier = (typeof VEHICLE_POWERTRAIN_TIERS)[number];

export const AUDIO_PRESET_IDS = [
  'balanced_cab',
  'night_quiet',
  'open_window',
  'broadcast_clean',
] as const;
export type AudioPresetId = (typeof AUDIO_PRESET_IDS)[number];

export type SynthWaveform = 'sine' | 'triangle' | 'sawtooth' | 'square';
export type NoiseColor = 'white' | 'pink' | 'brown';
export type BiquadFilterMode = 'lowpass' | 'highpass' | 'bandpass' | 'notch';

export type ListenerPerspective = 'cab_1p_closed' | 'cab_1p_window_ajar' | 'on_foot_open_air';
export type AudioSceneMode = 'active_drive' | 'on_foot_delivery' | 'lobby_ducked' | 'paused_muted';
export type AutoplayUnlockStage = 'locked_suspended' | 'gesture_pending' | 'unlocked_running';

export const MAX_ACTIVE_VOICES = 16 as const;
export const CAB_COMFORT_DBA_THRESHOLD = 78.0 as const;

export interface HarmonicPartialSpec {
  readonly orderRatio: number;
  readonly waveform: SynthWaveform;
  readonly gain: number;
  readonly detuneCents: number;
}

export interface EngineSynthInput {
  readonly tier: VehiclePowertrainTier;
  readonly speedKmh: number;
  readonly rpm: number;
  readonly throttle01: number;
  readonly cargoLoad01: number;
  readonly gear: number;
  readonly gradePct: number;
  readonly exhaustBrakeRequested: boolean;
  readonly tick: number;
}

export interface EngineSynthSnapshot {
  readonly tier: VehiclePowertrainTier;
  readonly fundamentalHz: number;
  readonly harmonics: readonly HarmonicPartialSpec[];
  readonly cvtBuzzGain: number;
  readonly turboWhistleHz: number;
  readonly turboWhistleGain: number;
  readonly dieselIdleClatterGain: number;
  readonly exhaustBrakeActive: boolean;
  readonly exhaustBrakeGrowlGain: number;
  readonly lowpassCutoffHz: number;
  readonly masterEngineGain: number;
  readonly mechanicalLoadKw: number;
  readonly estimatedSourceDba: number;
}

export interface WeatherReeferSynthInput {
  readonly rainfallMmPerHr: number;
  readonly wiperCpm: number;
  readonly wiperPhase01: number;
  readonly crosswindN: number;
  readonly tunnelDepth01: number;
  readonly portalProximity01: number;
  readonly waterFilmMm: number;
  readonly speedKmh: number;
  readonly reeferActive: boolean;
  readonly compressorLoadKw: number;
  readonly shorePowerConnected: boolean;
  readonly tick: number;
}

export interface WeatherReeferSynthSnapshot {
  readonly rainPatterDensityHz: number;
  readonly rainBandpassCutoffHz: number;
  readonly rainPatterGain: number;
  readonly wiperSweepEnvelope01: number;
  readonly wiperBandpassHz: number;
  readonly windRoarGain: number;
  readonly windBuffetLfoHz: number;
  readonly portalRoarGain: number;
  readonly tunnelReverbWet: number;
  readonly tunnelDecaySec: number;
  readonly hydroplaneHissGain: number;
  readonly hydroplaneHighpassHz: number;
  readonly compressorHz: number;
  readonly condenserFanHz: number;
  readonly reeferHumGain: number;
  readonly reeferAlternatorLoadKw: number;
  readonly shorePowerZeroEngineLoad: boolean;
}

export interface FoleyOscillatorRecipe {
  readonly waveform: SynthWaveform;
  readonly startHz: number;
  readonly endHz: number;
  readonly pitchExponent: number;
}

export interface FoleyNoiseFilterRecipe {
  readonly color: NoiseColor;
  readonly noiseMix01: number;
  readonly filterMode: BiquadFilterMode;
  readonly centerHz: number;
  readonly qFactor: number;
}

export interface FoleyEnvelopeRecipe {
  readonly attackMs: number;
  readonly decayMs: number;
  readonly sustainLevel01: number;
  readonly releaseMs: number;
  readonly durationMs: number;
}

export interface FoleyCueRecipe {
  readonly cueId: FoleyCueId;
  readonly labelZh: string;
  readonly targetBus: AudioBusId;
  readonly priority: number;
  readonly exteriorOrigin: boolean;
  readonly peakGain: number;
  readonly oscillator: FoleyOscillatorRecipe;
  readonly noiseFilter: FoleyNoiseFilterRecipe;
  readonly envelope: FoleyEnvelopeRecipe;
}

export interface ActiveFoleyVoice {
  readonly voiceSerial: number;
  readonly cueId: FoleyCueId;
  readonly targetBus: AudioBusId;
  readonly priority: number;
  readonly exteriorOrigin: boolean;
  readonly startTickMs: number;
  readonly endTickMs: number;
  readonly peakGain: number;
}

export interface VoicePoolState {
  readonly nextSerial: number;
  readonly droppedCount: number;
  readonly stolenCount: number;
  readonly voices: readonly ActiveFoleyVoice[];
}

export interface AudioBusSettings {
  readonly preset: AudioPresetId;
  readonly masterMuted: boolean;
  readonly busVolumes: Readonly<Record<AudioBusId, number>>;
  readonly busMuted: Readonly<Record<AudioBusId, boolean>>;
}

export interface AcousticTelemetrySnapshot {
  readonly cabDba: number;
  readonly tunnelReverbWet: number;
  readonly windRoarGain: number;
  readonly rainPatterGain: number;
  readonly compressorHz: number;
  readonly activeVoiceCount: number;
  readonly lowpassCutoffHz: number;
  readonly duckingGain: number;
  readonly autoplayUnlocked: boolean;
  readonly busPeakGains: Readonly<Record<AudioBusId, number>>;
}

// ============================================================================
// (b) Taitung Southern Corridor Topology, Landmarks, Depots & Missions
// ============================================================================

export const MAX_CORRIDOR_GRADE_PCT = 7.5 as const;
export const SOUTHERN_ZONE_LOD_RADIUS_M = 420 as const;

export const SOUTHERN_LANDMARK_ZONE_IDS = [
  'guanshan',
  'luye_highland',
  'taitung_city_south_hub',
  'fugang_harbor',
] as const;

export type SouthernLandmarkZoneId = (typeof SOUTHERN_LANDMARK_ZONE_IDS)[number];

export const CORRIDOR_ZONE_IDS = [
  'chishang_gate',
  'guanshan',
  'luye_highland',
  'taitung_city_south_hub',
  'fugang_harbor',
  'east_coast_north_return',
] as const;

export type CorridorZoneId = (typeof CORRIDOR_ZONE_IDS)[number];

export type CorridorHighwayName =
  | '台9線花東縱谷公路'
  | '東33線鹿野高台支線'
  | '台東市區轉運聯絡道'
  | '台11線東海岸南段';

export interface CorridorVec3M {
  readonly eastM: number;
  readonly elevM: number;
  readonly southM: number;
}

export interface TaitungCorridorNode {
  readonly id: string;
  readonly nameZh: string;
  readonly zoneId: CorridorZoneId;
  readonly highway: CorridorHighwayName;
  readonly kmPostLabel: string;
  readonly kmMarker: number;
  readonly offsetM: CorridorVec3M;
  readonly isPortalOrPass: boolean;
}

export interface TaitungCorridorSegment {
  readonly id: string;
  readonly fromNodeId: string;
  readonly toNodeId: string;
  readonly bidirectional: boolean;
  readonly highway: CorridorHighwayName;
  readonly distanceKm: number;
  readonly avgGradePct: number;
  readonly maxAbsGradePct: number;
  readonly speedLimitKmh: number;
  readonly crosswindExposure01: number;
  readonly surfaceType: 'asphalt_arterial' | 'highland_spur' | 'harbor_concrete';
}

export interface ZoneLodBoundSpec {
  readonly zoneId: CorridorZoneId;
  readonly anchorNodeId: string;
  readonly centerEastM: number;
  readonly centerSouthM: number;
  readonly cullRadiusM: typeof SOUTHERN_ZONE_LOD_RADIUS_M;
}

export interface CorridorRoutePlan {
  readonly fromNodeId: string;
  readonly toNodeId: string;
  readonly nodeIds: readonly string[];
  readonly segmentIds: readonly string[];
  readonly totalDistanceKm: number;
  readonly maxAbsGradePct: number;
  readonly elevationGainM: number;
  readonly elevationDropM: number;
  readonly baseEtaMinutes: number;
}

export interface StylizedCraftDescriptor {
  readonly sharedVertexColorMaterialId: 'm6_sharedVertexColorMat';
  readonly reusedSignAtlasId: 'm6_signAtlasTex';
  readonly lazyMaterialId: 'm10_luyeBalloonCanopyLazyMat' | null;
  readonly lazyMaterialCount: 0 | 1;
  readonly dynamicLightCount: 0;
  readonly estimatedDrawCalls: number;
  readonly triangleCount: number;
  readonly paletteHexStops: readonly string[];
}

export interface SouthernDepotRecord {
  readonly id: string;
  readonly zoneId: SouthernLandmarkZoneId;
  readonly brandId: ApprovedParodyBrandId;
  readonly brandNameZh: string;
  readonly depotTitleZh: string;
  readonly publicAddressZh: string;
  readonly nodeId: string;
  readonly localOffsetM: CorridorVec3M;
  readonly supportsColdChain: boolean;
  readonly supportsShorePower: boolean;
  readonly supportsSmartLocker: boolean;
  readonly unlockByDefault: boolean;
  readonly craft: StylizedCraftDescriptor;
}

export interface SouthernLandmarkRecord {
  readonly id: string;
  readonly zoneId: SouthernLandmarkZoneId;
  readonly titleZh: string;
  readonly subtitleZh: string;
  readonly nodeId: string;
  readonly localOffsetM: CorridorVec3M;
  readonly lodCullRadiusM: typeof SOUTHERN_ZONE_LOD_RADIUS_M;
  readonly motifsZh: readonly string[];
  readonly tetheredBalloonCount: number;
  readonly craft: StylizedCraftDescriptor;
}

export const SOUTHERN_WAVE_IDS = [
  'm10-guanshan-rice-express',
  'm10-luye-highland-tea-climb',
  'm10-taitung-south-gateway-cluster',
  'm10-fugang-island-ferry-coldchain',
] as const;

export type SouthernWaveId = (typeof SOUTHERN_WAVE_IDS)[number];

export interface DualZoneReeferContract {
  readonly frozenTargetC: number;
  readonly chilledTargetC: number;
  readonly allowedExcursionC: number;
  readonly compressorLoadKw: number;
  readonly shorePowerAtDestination: boolean;
}

export interface SouthernManifestStop {
  readonly stopIndex: number;
  readonly depotId: string;
  readonly nodeId: string;
  readonly actionType: 'pickup' | 'dropoff' | 'locker_drop' | 'coldchain_pier_handoff';
  readonly parcelCount: number;
  readonly cargoMassKg: number;
  readonly foleyCueOnComplete: FoleyCueId;
}

export interface SouthernMissionWaveSpec {
  readonly waveId: SouthernWaveId;
  readonly titleZh: string;
  readonly primaryTier: VehiclePowertrainTier;
  readonly allowedTiers: readonly VehiclePowertrainTier[];
  readonly originNodeId: string;
  readonly destinationNodeId: string;
  readonly consignorZh: string;
  readonly carrierBrandId: ApprovedParodyBrandId;
  readonly carrierNameZh: string;
  readonly consignorCarrierLabel: string;
  readonly cargoSummaryZh: string;
  readonly totalCargoMassKg: number;
  readonly timeLimitMinutes: number;
  readonly basePayoutNtd: number;
  readonly maxAcousticBonusNtd: number;
  readonly unlocksDepotIds: readonly string[];
  readonly dualZoneReefer: DualZoneReeferContract | null;
  readonly stops: readonly SouthernManifestStop[];
}

export interface SouthCorridorTourLeg {
  readonly orderIndex: number;
  readonly waveId: SouthernWaveId;
  readonly tier: VehiclePowertrainTier;
  readonly consignorCarrierLabel: string;
  readonly route: CorridorRoutePlan;
  readonly adjustedEtaMinutes: number;
  readonly shorePowerStopover: boolean;
  readonly projectedBasePayoutNtd: number;
}

export interface SouthCorridorTourPlan {
  readonly tourId: string;
  readonly legs: readonly SouthCorridorTourLeg[];
  readonly includeEastCoastReturnToChenggong: boolean;
  readonly returnRoute: CorridorRoutePlan | null;
  readonly totalDistanceKm: number;
  readonly totalProjectedMinutes: number;
  readonly totalProjectedBasePayoutNtd: number;
  readonly maxCorridorGradePct: number;
}

// ============================================================================
// (c) Career Save Schema v4 (tts.courier.career.v4) & Acoustic Double-Entry Ledger
// ============================================================================

export const CAREER_STORAGE_KEY_V3 = 'tts.courier.career.v3' as const;
export const CAREER_STORAGE_KEY_V4 = 'tts.courier.career.v4' as const;
export const CAREER_SCHEMA_VERSION_V3 = 3 as const;
export const CAREER_SCHEMA_VERSION_V4 = 4 as const;

export interface CareerSaveV4 {
  readonly schemaVersion: typeof CAREER_SCHEMA_VERSION_V4;
  readonly storageKey: typeof CAREER_STORAGE_KEY_V4;
  readonly driverAlias: string;
  readonly balanceNtd: number;
  readonly xp: number;
  readonly completedMissionIds: readonly string[];
  readonly unlockedTiers: readonly VehiclePowertrainTier[];
  readonly unlockedSouthDepots: readonly string[];
  readonly southernWavesCompleted: readonly SouthernWaveId[];
  readonly audioSettings: AudioBusSettings;
  readonly migratedFromVersion: 0 | 1 | 2 | 3 | 4;
  readonly checksumFnv1a: string;
}

export interface CareerMigrationResultV4 {
  readonly save: CareerSaveV4;
  readonly migrated: boolean;
  readonly recoveredFromCorrupt: boolean;
  readonly sourceVersion: 0 | 1 | 2 | 3 | 4;
  readonly previousChecksumValid: boolean;
}

export interface CabDbaExposureSample {
  readonly durationSec: number;
  readonly cabDba: number;
}

export interface AcousticComfortAuditInput {
  readonly samples: readonly CabDbaExposureSample[];
  readonly maxBonusNtd: number;
  readonly thresholdDba?: number;
  readonly shorePowerUsedAtPier: boolean;
  readonly requiresShorePowerAtPier: boolean;
}

export interface AcousticComfortBonusResult {
  readonly totalDurationSec: number;
  readonly overThresholdSec: number;
  readonly timeWeightedAvgDba: number;
  readonly peakDba: number;
  readonly excessDbaSeconds: number;
  readonly comfortCompliance01: number;
  readonly shorePowerCompliant: boolean;
  readonly awardedBonusNtd: number;
  readonly penaltyReasonZh: string | null;
}

export type LedgerAccountCode =
  | 'ASSET_DRIVER_WALLET'
  | 'EXPENSE_FUEL_AND_TRACTION'
  | 'EXPENSE_REEFER_DIESEL_DRAW'
  | 'EXPENSE_CARGO_SLA_PENALTY'
  | 'REVENUE_FREIGHT_DISPATCH'
  | 'REVENUE_COLDCHAIN_INTEGRITY'
  | 'REVENUE_ACOUSTIC_COMFORT_BONUS';

export interface LedgerJournalLine {
  readonly lineNo: number;
  readonly account: LedgerAccountCode;
  readonly side: 'DEBIT' | 'CREDIT';
  readonly amountNtd: number;
  readonly memoZh: string;
}

export interface WaveSettlementInput {
  readonly waveId: SouthernWaveId;
  readonly baseFreightNtd: number;
  readonly coldChainBonusNtd: number;
  readonly acousticBonusNtd: number;
  readonly fuelCostNtd: number;
  readonly reeferDieselCostNtd: number;
  readonly slaPenaltyNtd: number;
  readonly shorePowerConnectedAtPier: boolean;
}

export interface DoubleEntrySettlementResult {
  readonly waveId: SouthernWaveId;
  readonly entries: readonly LedgerJournalLine[];
  readonly totalDebitsNtd: number;
  readonly totalCreditsNtd: number;
  readonly netDriverDeltaNtd: number;
  readonly discrepancy: 0;
}
