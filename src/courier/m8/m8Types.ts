export const COLD_ZONE_IDS = ['frozen_minus18', 'chilled_plus35'] as const;
export type ColdZoneId = (typeof COLD_ZONE_IDS)[number];

export const REEFER_MODES = [
  'eco_auto',
  'continuous_max',
  'defrost',
  'standby_off',
] as const;
export type ReeferMode = (typeof REEFER_MODES)[number];

export const EXCURSION_STAGES = [
  'nominal',
  'warn',
  'critical',
  'spoiled',
] as const;
export type ExcursionStage = (typeof EXCURSION_STAGES)[number];

export const NIGHT_WAVE_IDS = [
  'chenggong_sashimi_evening',
  'yuchang_night_crossing',
  'hualien_harbor_dongdamen',
  'tai11a_midnight_dairy_loop',
] as const;
export type NightWaveId = (typeof NIGHT_WAVE_IDS)[number];

export const INSULATED_DOOR_IDS = ['rear_tailgate', 'right_sliding'] as const;
export type InsulatedDoorId = (typeof INSULATED_DOOR_IDS)[number];

export const UNLOAD_TIMER_BANDS = ['green', 'amber', 'critical'] as const;
export type UnloadTimerBand = (typeof UNLOAD_TIMER_BANDS)[number];

export const HEADLIGHT_BEAM_MODES = ['low_beam', 'high_beam'] as const;
export type HeadlightBeamMode = (typeof HEADLIGHT_BEAM_MODES)[number];

export const TUNNEL_PORTAL_HEADINGS = ['eastbound', 'westbound'] as const;
export type TunnelPortalHeading = (typeof TUNNEL_PORTAL_HEADINGS)[number];

export const SAFE_PARODY_BRANDS = [
  '山貓宅急送',
  '竹風快運',
  '台灣海鷗通',
  '東油加油站',
] as const;
export type SafeParodyBrand = (typeof SAFE_PARODY_BRANDS)[number];

export const REEFER_VEHICLE_TIERS = ['T2B_DUAL_ZONE_REEFER'] as const;
export type ReeferVehicleTier = (typeof REEFER_VEHICLE_TIERS)[number];

export const HEAVY_COE_RIG_ALLOWED = false as const;
export const HEAVY_COE_RIG_COUNT = 0 as const;
export const PRECOOL_SERVICE_PRICE_NTD = 180 as const;
export const CAREER_STORAGE_KEY_V2 = 'tts.courier.career.v2' as const;
export const CAREER_SCHEMA_VERSION_V2 = 2 as const;

export const FROZEN_TARGET_TEMP_C = -18.0 as const;
export const FROZEN_WARN_ABOVE_C = -15.5 as const;
export const FROZEN_CRITICAL_ABOVE_C = -13.5 as const;
export const FROZEN_SPOIL_ABOVE_C = -12.0 as const;
export const FROZEN_SPOIL_SUSTAINED_SEC = 90 as const;

export const CHILLED_TARGET_TEMP_C = 3.5 as const;
export const CHILLED_WARN_ABOVE_C = 6.2 as const;
export const CHILLED_WARN_BELOW_C = 0.5 as const;
export const CHILLED_CRITICAL_ABOVE_C = 7.4 as const;
export const CHILLED_CRITICAL_BELOW_C = 0.0 as const;
export const CHILLED_SPOIL_ABOVE_C = 8.5 as const;
export const CHILLED_FREEZE_DAMAGE_BELOW_C = -0.5 as const;
export const CHILLED_SPOIL_SUSTAINED_SEC = 90 as const;

export interface ColdZoneSlaBand {
  readonly zoneId: ColdZoneId;
  readonly labelZhTw: string;
  readonly targetTempC: number;
  readonly warnAboveC: number;
  readonly warnBelowC: number | null;
  readonly criticalAboveC: number;
  readonly criticalBelowC: number | null;
  readonly spoilAboveC: number;
  readonly freezeDamageBelowC: number | null;
  readonly spoilSustainedSec: number;
}

export const COLD_CHAIN_SLA_BANDS: Readonly<Record<ColdZoneId, ColdZoneSlaBand>> = {
  frozen_minus18: {
    zoneId: 'frozen_minus18',
    labelZhTw: '冷凍',
    targetTempC: FROZEN_TARGET_TEMP_C,
    warnAboveC: FROZEN_WARN_ABOVE_C,
    warnBelowC: null,
    criticalAboveC: FROZEN_CRITICAL_ABOVE_C,
    criticalBelowC: null,
    spoilAboveC: FROZEN_SPOIL_ABOVE_C,
    freezeDamageBelowC: null,
    spoilSustainedSec: FROZEN_SPOIL_SUSTAINED_SEC,
  },
  chilled_plus35: {
    zoneId: 'chilled_plus35',
    labelZhTw: '冷藏',
    targetTempC: CHILLED_TARGET_TEMP_C,
    warnAboveC: CHILLED_WARN_ABOVE_C,
    warnBelowC: CHILLED_WARN_BELOW_C,
    criticalAboveC: CHILLED_CRITICAL_ABOVE_C,
    criticalBelowC: CHILLED_CRITICAL_BELOW_C,
    spoilAboveC: CHILLED_SPOIL_ABOVE_C,
    freezeDamageBelowC: CHILLED_FREEZE_DAMAGE_BELOW_C,
    spoilSustainedSec: CHILLED_SPOIL_SUSTAINED_SEC,
  },
} as const;

export interface ColdZoneThermalNodeState {
  readonly zoneId: ColdZoneId;
  readonly airTempC: number;
  readonly coreTempC: number;
  readonly stage: ExcursionStage;
  readonly sustainedExcursionSec: number;
  readonly sustainedSpoilSec: number;
  readonly spoiledLatched: boolean;
}

export interface DualZoneThermalState {
  readonly frozen: ColdZoneThermalNodeState;
  readonly chilled: ColdZoneThermalNodeState;
  readonly reeferMode: ReeferMode;
  readonly autoDefrostActive: boolean;
  readonly frostBuildUpPct: number;
  readonly defrostElapsedSec: number;
  readonly elapsedSimSec: number;
  readonly lastFrozenCoolingWatts: number;
  readonly lastChilledCoolingWatts: number;
  readonly lastBulkheadHeatFlowWatts: number;
}

export interface DualZoneThermalEnv {
  readonly ambientTempC: number;
  readonly doorIngressFrozenWatts?: number | undefined;
  readonly doorIngressChilledWatts?: number | undefined;
  readonly doorHumidityPct?: number | undefined;
  readonly condenserAirflowFactor?: number | undefined;
  readonly shorePowerActive?: boolean | undefined;
}

export interface ReeferParasiticLoadResult {
  readonly mode: ReeferMode;
  readonly compressorRunning: boolean;
  readonly extraFuelLph: number;
  readonly parasiticPowerKw: number;
  readonly condenserAirflowFactor: number;
  readonly effectiveCoolingEfficiency: number;
  readonly engineTorqueDragNm: number;
  readonly gradeClimbPenaltyKw: number;
}

export interface PrecoolServiceQuote {
  readonly stationBrand: '東油加油站';
  readonly priceNtd: typeof PRECOOL_SERVICE_PRICE_NTD;
  readonly shorePowerKw: number;
  readonly estimatedPullDownMin: number;
  readonly targetFrozenTempC: number;
  readonly targetChilledTempC: number;
  readonly vehicleDieselBurnL: 0;
}

export interface DoorIngressState {
  readonly rearDoorOpen: boolean;
  readonly sideDoorOpen: boolean;
  readonly pvcStripCurtainFitted: boolean;
  readonly vehicleSpeedKmh: number;
  readonly continuousOpenSec: number;
  readonly remainingGreenSec: number;
  readonly timerBand: UnloadTimerBand;
  readonly latchForgotOpenAlarm: boolean;
  readonly frozenIngressWatts: number;
  readonly chilledIngressWatts: number;
  readonly airSpikeRateFrozenCPerMin: number;
  readonly airSpikeRateChilledCPerMin: number;
  readonly coreSpikeRateFrozenCPerMin: number;
  readonly coreSpikeRateChilledCPerMin: number;
}

export interface StopExcursionIntegral {
  readonly stopId: string;
  readonly frozenDegMin: number;
  readonly chilledDegMin: number;
  readonly peakFrozenTempC: number;
  readonly peakChilledTempC: number;
  readonly minChilledTempC: number;
  readonly worstFrozenStage: ExcursionStage;
  readonly worstChilledStage: ExcursionStage;
  readonly sampleDurationSec: number;
}

export interface ColdChainSlaEvalInput {
  readonly stops: readonly StopExcursionIntegral[];
  readonly baseFreightNtd: number;
  readonly deliveredOnTime: boolean;
  readonly baseDriverStarScore?: number | undefined;
  readonly compressorFuelLiters: number;
  readonly dieselPriceNtdPerLiter?: number | undefined;
  readonly usedDongyouPrecool?: boolean | undefined;
}

export interface ColdChainSlaOutcome {
  readonly overallStage: ExcursionStage;
  readonly totalFrozenDegMin: number;
  readonly totalChilledDegMin: number;
  readonly cleanColdChain: boolean;
  readonly hadWarning: boolean;
  readonly hadSpoilage: boolean;
  readonly warningStopCount: number;
  readonly spoiledStopCount: number;
  readonly starRatingCap: number;
  readonly uncappedStarRating: number;
  readonly finalStarRating: number;
  readonly baseFreightNtd: number;
  readonly onTimeBonusNtd: number;
  readonly compressorFuelReserveNtd: number;
  readonly precoolServiceFeeNtd: number;
  readonly excursionDiscountPenaltyNtd: number;
  readonly spoilageClaimPenaltyNtd: number;
}

export const LEDGER_LINE_LABELS_ZH_TW = [
  '基本夜間趟次運費',
  '夜間冷鏈準點加成',
  '冷鏈壓縮機油資提列',
  '東油加油站預冷插電費',
  '失溫折價扣款',
  '貨損退貨理賠',
  '駕駛淨結算入帳',
  '貨損超額駕駛補繳',
] as const;
export type LedgerLineLabelZhTw = (typeof LEDGER_LINE_LABELS_ZH_TW)[number];

export const LEDGER_ENTRY_SIDES = ['debit', 'credit'] as const;
export type LedgerEntrySide = (typeof LEDGER_ENTRY_SIDES)[number];

export interface SettlementLedgerPosting {
  readonly entryId: string;
  readonly labelZhTw: LedgerLineLabelZhTw;
  readonly side: LedgerEntrySide;
  readonly accountCode: string;
  readonly amountNtd: number;
}

export interface ColdChainSettlementLedger {
  readonly postings: readonly SettlementLedgerPosting[];
  readonly lineAmountsByLabel: Readonly<Record<LedgerLineLabelZhTw, number>>;
  readonly totalDebitsNtd: number;
  readonly totalCreditsNtd: number;
  readonly discrepancy: 0;
  readonly netDriverSettlementNtd: number;
}

export interface CourierCareerColdChainExtension {
  readonly reeferShiftsCompleted: number;
  readonly cleanColdChainRate: number;
  readonly excursionPenaltiesNtd: number;
  readonly coldChainBonusesNtd: number;
  readonly totalCompressorFuelNtd: number;
}

export interface CourierCareerV1LegacyRecord {
  readonly schemaVersion?: 1 | undefined;
  readonly driverId: string;
  readonly balanceNtd: number;
  readonly completedShifts: number;
  readonly averageRating: number;
  readonly unlockedVehicleTiers?: readonly string[] | undefined;
  readonly mountainCrossingsCompleted?: number | undefined;
  readonly legacyMetadata?: Readonly<Record<string, string | number | boolean>> | undefined;
}

export interface CourierCareerV2Record extends CourierCareerColdChainExtension {
  readonly storageKey: typeof CAREER_STORAGE_KEY_V2;
  readonly schemaVersion: typeof CAREER_SCHEMA_VERSION_V2;
  readonly driverId: string;
  readonly balanceNtd: number;
  readonly completedShifts: number;
  readonly cleanReeferShiftsCompleted: number;
  readonly averageRating: number;
  readonly unlockedVehicleTiers: readonly string[];
  readonly mountainCrossingsCompleted: number;
  readonly legacyMetadata: Readonly<Record<string, string | number | boolean>>;
}

export interface SerializedCareerV2Envelope {
  readonly storageKey: typeof CAREER_STORAGE_KEY_V2;
  readonly schemaVersion: typeof CAREER_SCHEMA_VERSION_V2;
  readonly checksumHex: string;
  readonly record: CourierCareerV2Record;
}

export interface NightWaveStopSpec {
  readonly stopId: string;
  readonly sequence: number;
  readonly publicLandmarkZhTw: string;
  readonly consigneeParodyNameZhTw: string;
  readonly brand: SafeParodyBrand;
  readonly elevationM: number;
  readonly windowOpenClockMin: number;
  readonly windowCloseClockMin: number;
  readonly frozenCargoKg: number;
  readonly chilledCargoKg: number;
  readonly cargoSummaryZhTw: string;
  readonly expectedUnloadSec: number;
}

export interface NightWaveSpec {
  readonly waveId: NightWaveId;
  readonly titleZhTw: string;
  readonly operatorBrand: SafeParodyBrand;
  readonly corridorSummaryZhTw: string;
  readonly dispatchClockMin: number;
  readonly deadlineClockMin: number;
  readonly shiftSpanLabel: string;
  readonly distanceKm: number;
  readonly peakGradePct: number;
  readonly traversesYuchangTunnel: boolean;
  readonly recommendedVehicleTier: ReeferVehicleTier;
  readonly precoolRequired: boolean;
  readonly pvcCurtainRecommended: boolean;
  readonly baseFreightNtd: number;
  readonly onTimeColdBonusNtd: number;
  readonly heavyCoeRigCount: typeof HEAVY_COE_RIG_COUNT;
  readonly stops: readonly NightWaveStopSpec[];
}

export const DRIVETRAIN_GEARS = ['P', 'R', 'N', 'D', '3', '2', '1'] as const;
export type DrivetrainGear = (typeof DRIVETRAIN_GEARS)[number];

export interface M8VehicleHudInput {
  readonly gear: DrivetrainGear;
  readonly speedKmh: number;
  readonly engineRpm: number;
  readonly fuelPct: number;
  readonly gradePct: number;
  readonly inPitStop: boolean;
  readonly clockMin: number;
  readonly requestedBeam: HeadlightBeamMode;
  readonly oncomingTrafficDistM: number | null;
  readonly streetLitUrbanZone: boolean;
}

export interface M8ReeferHudInput {
  readonly mode: ReeferMode;
  readonly frozenAirTempC: number;
  readonly frozenCoreTempC: number;
  readonly chilledAirTempC: number;
  readonly chilledCoreTempC: number;
  readonly frozenStage: ExcursionStage;
  readonly chilledStage: ExcursionStage;
  readonly doorAlarmActive: boolean;
  readonly extraFuelLph: number;
}

export interface M8TunnelHudInput {
  readonly inTunnelBore: boolean;
  readonly tunnelNameZhTw: string;
  readonly heading: TunnelPortalHeading;
  readonly boreLengthM: number;
  readonly distanceIntoBoreM: number;
  readonly distanceSinceExitM: number | null;
}

export interface M8RouteNavHudInput {
  readonly activeWaveId: NightWaveId;
  readonly nextStopNameZhTw: string;
  readonly remainingRouteMeters: number;
}

export interface M8UnifiedHudSnapshot {
  readonly canonicalGear: DrivetrainGear;
  readonly canonicalFuelPct: number;
  readonly canonicalFuelText: string;
  readonly canonicalGradePct: number;
  readonly canonicalGradeText: string;
  readonly canonicalDualZoneText: string;
  readonly skyLuminanceNorm: number;
  readonly fogLuminanceNorm: number;
  readonly eyeAdaptationExposure: number;
  readonly activeBeam: HeadlightBeamMode;
  readonly advisoryBeam: HeadlightBeamMode;
  readonly beamCompliant: boolean;
  readonly glareCourtesyViolation: boolean;
  readonly courierDrivingPill: {
    readonly domId: '#courierDrivingPill';
    readonly gear: DrivetrainGear;
    readonly speedKmhText: string;
    readonly fuelPct: number;
    readonly fuelText: string;
    readonly beamMode: HeadlightBeamMode;
  };
  readonly courierMountainTelemetry: {
    readonly domId: '#courierMountainTelemetry';
    readonly gear: DrivetrainGear;
    readonly fuelPct: number;
    readonly fuelText: string;
    readonly gradePct: number;
    readonly gradeText: string;
    readonly navStatusText: string;
  };
  readonly courierColdChainPill: {
    readonly domId: '#courierColdChainPill';
    readonly dualZoneTempText: string;
    readonly reeferMode: ReeferMode;
    readonly worstStage: ExcursionStage;
    readonly doorAlarmActive: boolean;
    readonly compressorFuelText: string;
  };
  readonly cockpitMfd: {
    readonly gear: DrivetrainGear;
    readonly fuelPct: number;
    readonly fuelText: string;
    readonly gradePct: number;
    readonly gradeText: string;
    readonly dualZoneTempText: string;
    readonly navBannerText: string;
  };
}
