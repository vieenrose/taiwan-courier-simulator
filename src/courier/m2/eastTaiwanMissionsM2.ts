/**
 * @file eastTaiwanMissionsM2.ts
 * @description Milestone 2 deterministic East-Taiwan missions, corridor anchors,
 * 玉長隧道 compliance judge, 雙11 locker overflow fallback ladder, and 馬太鞍 bridge-washout
 * logical route-graph detour + rough-surface fragility checks.
 * Uses strictly Section 5 parody brands (zero real corporate trademarks).
 */

import {
  M2_PARODY_BRANDS,
  type CurbZoneType,
  type FleetVehicleTier,
  type SafeParodyBrandId,
  type SizeTier,
  type StopArchetype,
  type SurfaceCondition,
  type TempTier,
  type TimeSlot,
  type Vec3,
} from './fleetSpecs.ts';
import {
  addParcelToRollCage,
  createRollCage,
  type RollCageContainer,
} from './tailLiftAndRollCage.ts';

export type EastTaiwanMissionIdM2 =
  | 'M2_TA11_COASTAL_WAVE'
  | 'M2_TA30_YUCHANG_COLDCHAIN'
  | 'M2_DOUBLE11_LOCKER_OVERFLOW'
  | 'M2_MATAAN_WASHOUT_DETOUR';

export const ALL_M2_MISSION_IDS: readonly EastTaiwanMissionIdM2[] = Object.freeze([
  'M2_TA11_COASTAL_WAVE',
  'M2_TA30_YUCHANG_COLDCHAIN',
  'M2_DOUBLE11_LOCKER_OVERFLOW',
  'M2_MATAAN_WASHOUT_DETOUR',
] as const);

export interface DeterministicRng {
  nextFloat01(): number;
  nextInt(minInclusive: number, maxInclusive: number): number;
  pick<T>(items: readonly T[]): T;
}

export function createDeterministicRng(seed: number): DeterministicRng {
  let state = (seed >>> 0) || 0x6d2b79f5;
  function nextFloat01(): number {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function nextInt(minInclusive: number, maxInclusive: number): number {
    const span = maxInclusive - minInclusive + 1;
    return minInclusive + Math.floor(nextFloat01() * span);
  }
  function pick<T>(items: readonly T[]): T {
    if (items.length === 0) {
      throw new Error('Cannot pick from empty array');
    }
    const idx = nextInt(0, items.length - 1);
    const chosen = items[idx];
    if (chosen === undefined) {
      throw new Error('RNG pick index out of bounds');
    }
    return chosen;
  }
  return { nextFloat01, nextInt, pick };
}

export interface CorridorAnchorNode {
  readonly nodeId: string;
  readonly townZhTw: string;
  readonly hubLabelZhTw: string;
  readonly highwayCode: '台9' | '台11' | '台30' | '台11甲' | '193縣道';
  readonly pos: Vec3;
}

export const EAST_TAIWAN_CORRIDOR_ANCHORS: Readonly<Record<string, CorridorAnchorNode>> =
  Object.freeze({
    HUALIEN_DEPOT: Object.freeze({
      nodeId: 'HUALIEN_DEPOT',
      townZhTw: '花蓮市',
      hubLabelZhTw: '花蓮山貓・竹風聯合營業所',
      highwayCode: '台11',
      pos: Object.freeze({ x: 1240, y: 14.2, z: 42800 }),
    }),
    YANLIAO: Object.freeze({
      nodeId: 'YANLIAO',
      townZhTw: '壽豐鹽寮',
      hubLabelZhTw: '鹽寮海灣透天厝聚落',
      highwayCode: '台11',
      pos: Object.freeze({ x: 3120, y: 9.8, z: 33600 }),
    }),
    JIQI: Object.freeze({
      nodeId: 'JIQI',
      townZhTw: '豐濱磯崎',
      hubLabelZhTw: '磯崎濱海衛生室與村辦公處',
      highwayCode: '台11',
      pos: Object.freeze({ x: 4280, y: 12.4, z: 21400 }),
    }),
    FENGBIN: Object.freeze({
      nodeId: 'FENGBIN',
      townZhTw: '豐濱鄉',
      hubLabelZhTw: '豐濱 8-TWELVE 便利通 & 東華郵務 e郵櫃',
      highwayCode: '台11',
      pos: Object.freeze({ x: 4860, y: 15.6, z: 12500 }),
    }),
    JINGPU_CHANGBIN: Object.freeze({
      nodeId: 'JINGPU_CHANGBIN',
      townZhTw: '靜浦・長濱',
      hubLabelZhTw: '靜浦北回歸線・長濱全鄰超商理貨點',
      highwayCode: '台11',
      pos: Object.freeze({ x: 5420, y: 18.5, z: -6200 }),
    }),
    CHENGGONG_HARBOR: Object.freeze({
      nodeId: 'CHENGGONG_HARBOR',
      townZhTw: '成功鎮',
      hubLabelZhTw: '成功漁港低溫水產理貨站',
      highwayCode: '台11',
      pos: Object.freeze({ x: 6180, y: 8.4, z: -21800 }),
    }),
    YUCHANG_EAST_PORTAL: Object.freeze({
      nodeId: 'YUCHANG_EAST_PORTAL',
      townZhTw: '長濱南竹湖',
      hubLabelZhTw: '台30 玉長隧道東口',
      highwayCode: '台30',
      pos: Object.freeze({ x: 3450, y: 392.0, z: -10800 }),
    }),
    ANTONG_HOTSPRING: Object.freeze({
      nodeId: 'ANTONG_HOTSPRING',
      townZhTw: '玉里安通',
      hubLabelZhTw: '安通溫泉旅宿與農產集貨點',
      highwayCode: '台30',
      pos: Object.freeze({ x: -1120, y: 215.0, z: -9600 }),
    }),
    YULI_TOWN_CVS: Object.freeze({
      nodeId: 'YULI_TOWN_CVS',
      townZhTw: '玉里鎮',
      hubLabelZhTw: '玉里中山 8-TWELVE 便利通 & 橘皮智取店',
      highwayCode: '台9',
      pos: Object.freeze({ x: -4200, y: 132.0, z: -8400 }),
    }),
    YULI_DEPOT: Object.freeze({
      nodeId: 'YULI_DEPOT',
      townZhTw: '玉里鎮',
      hubLabelZhTw: '玉里山貓低溫營業所',
      highwayCode: '台9',
      pos: Object.freeze({ x: -4560, y: 134.5, z: -9100 }),
    }),
    GUANGFU_NORTH: Object.freeze({
      nodeId: 'GUANGFU_NORTH',
      townZhTw: '光復鄉',
      hubLabelZhTw: '光復中正路橘皮智取店 & 商店街',
      highwayCode: '台9',
      pos: Object.freeze({ x: -2450, y: 112.0, z: 16200 }),
    }),
    GUANGFU_SUGAR_IBOX: Object.freeze({
      nodeId: 'GUANGFU_SUGAR_IBOX',
      townZhTw: '光復鄉',
      hubLabelZhTw: '光復糖廠 東華郵務 e郵櫃',
      highwayCode: '台9',
      pos: Object.freeze({ x: -2520, y: 114.0, z: 14900 }),
    }),
    CTY193_DETOUR_MID: Object.freeze({
      nodeId: 'CTY193_DETOUR_MID',
      townZhTw: '光復・瑞穗東側',
      hubLabelZhTw: '193縣道・光豐繞道防汛管制點',
      highwayCode: '193縣道',
      pos: Object.freeze({ x: -820, y: 148.0, z: 7400 }),
    }),
    RUISUI_PLAZA: Object.freeze({
      nodeId: 'RUISUI_PLAZA',
      townZhTw: '瑞穗鄉',
      hubLabelZhTw: '瑞穗牧香全鄰超商 & 鮮乳集配站',
      highwayCode: '台9',
      pos: Object.freeze({ x: -3380, y: 124.0, z: 2200 }),
    }),
  });

export type CubbySize = 'S' | 'M' | 'L';

export interface MissionParcelM2 {
  readonly trackingId: string;
  readonly stopId: string;
  readonly senderBrandId: SafeParodyBrandId;
  readonly carrierBrandId: SafeParodyBrandId;
  readonly recipientLabelZhTw: string;
  readonly sizeTier: SizeTier;
  readonly requiredCubbySize: CubbySize;
  readonly weightKg: number;
  readonly tempTier: TempTier;
  readonly timeSlot: TimeSlot;
  readonly codAmountNtd: number;
  readonly isFragile: boolean;
  readonly isReverseReturn: boolean;
  readonly moisturePct: number;
  readonly integrityPct: number;
}

export interface MissionCorridorLeg {
  readonly legId: string;
  readonly fromNodeId: string;
  readonly toNodeId: string;
  readonly highwayCode: '台9' | '台11' | '台30' | '台11甲' | '193縣道';
  readonly distanceKm: number;
  readonly maxAbsGradePct: number;
  readonly minRoadElevationM: number;
  readonly surface: SurfaceCondition;
  readonly crosswindSustainedMps: number;
  readonly crosswindGustMps: number;
  readonly isTunnelLeg: boolean;
  readonly tunnelSpeedLimitKmh: number | null;
}

export interface LockerCubbySlot {
  readonly slotCode: string;
  readonly cubbySize: CubbySize;
  readonly occupied: boolean;
  readonly overdueFiveDays: boolean;
  readonly parcelTrackingId: string | null;
}

export interface LockerBankState {
  readonly bankId: string;
  readonly stopId: string;
  readonly brandId: 'jupi_smartbox' | 'formosa_post';
  readonly brandNameZhTw: string;
  readonly partner8TwelveStopId: string | null;
  readonly partner8TwelveRemainingQuota: number;
  readonly cubbies: readonly LockerCubbySlot[];
  readonly initialOccupancyRatio: number;
}

export interface MissionStopM2 {
  readonly stopId: string;
  readonly sequenceIndex: number;
  readonly anchorNodeId: string;
  readonly townZhTw: string;
  readonly stopNameZhTw: string;
  readonly archetype: StopArchetype;
  readonly brandId: SafeParodyBrandId;
  readonly recommendedCurbZone: CurbZoneType;
  readonly slaDeadlineSec: number;
  readonly requiresDryShelterDrop: boolean;
  readonly parcelIds: readonly string[];
}

export interface LogicalCorridorGraphEdge {
  readonly edgeId: string;
  readonly fromNodeId: string;
  readonly toNodeId: string;
  readonly highwayCode: '台9' | '台11' | '台30' | '台11甲' | '193縣道';
  readonly distanceKm: number;
  readonly estTravelSec: number;
  readonly maxGradePct: number;
  readonly surfaceRoughness01: number;
  readonly blocked: boolean;
  readonly blockReasonZhTw: string | null;
}

export interface DetourRouteGraphState {
  readonly edges: readonly LogicalCorridorGraphEdge[];
  readonly washoutTriggered: boolean;
  readonly emergencySlaGraceSec: number;
  readonly barrierSceneAnchor: {
    readonly blockedEdgeId: string;
    readonly anchorNodeId: string;
    readonly warningSignZhTw: string;
  } | null;
}

export interface EastTaiwanMissionPlanM2 {
  readonly missionId: EastTaiwanMissionIdM2;
  readonly titleZhTw: string;
  readonly seed: number;
  readonly allowedVehicleTiers: readonly FleetVehicleTier[];
  readonly selectedVehicleTier: FleetVehicleTier;
  readonly shiftStartClockHHMM: string;
  readonly baseSlaGraceSec: number;
  readonly stops: readonly MissionStopM2[];
  readonly legs: readonly MissionCorridorLeg[];
  readonly parcels: readonly MissionParcelM2[];
  readonly rollCages: readonly RollCageContainer[];
  readonly lockerBanks: readonly LockerBankState[];
  readonly routeGraph: DetourRouteGraphState | null;
}

function sizeTierToCubby(size: SizeTier): CubbySize {
  if (size === 'S60') {
    return 'S';
  }
  if (size === 'S90') {
    return 'M';
  }
  return 'L';
}

function buildLockerBank(
  bankId: string,
  stopId: string,
  brandId: 'jupi_smartbox' | 'formosa_post',
  totalSlots: number,
  targetOccupancyRatio: number,
  overdueCount: number,
  partner8TwelveStopId: string | null,
  partnerQuota: number,
): LockerBankState {
  const occupiedTarget = Math.min(
    totalSlots,
    Math.max(Math.ceil(totalSlots * 0.85), Math.round(totalSlots * targetOccupancyRatio)),
  );

  const cubbies: LockerCubbySlot[] = [];
  for (let i = 0; i < totalSlots; i += 1) {
    const cubbySize: CubbySize = i % 5 < 2 ? 'S' : i % 5 < 4 ? 'M' : 'L';
    const isOccupied = i < occupiedTarget;
    const isOverdue = isOccupied && i < overdueCount;
    cubbies.push(
      Object.freeze({
        slotCode: `${cubbySize}${String(i + 1).padStart(2, '0')}`,
        cubbySize,
        occupied: isOccupied,
        overdueFiveDays: isOverdue,
        parcelTrackingId: isOccupied ? `PRE-OCC-${bankId}-${i + 1}` : null,
      }),
    );
  }

  return Object.freeze({
    bankId,
    stopId,
    brandId,
    brandNameZhTw: M2_PARODY_BRANDS[brandId].nameZhTw,
    partner8TwelveStopId,
    partner8TwelveRemainingQuota: partnerQuota,
    cubbies: Object.freeze(cubbies),
    initialOccupancyRatio: Number((occupiedTarget / totalSlots).toFixed(4)),
  });
}

export function generateCoastalWaveMission(
  seed: number = 20261102,
  requestedTier: 'TIER_1_COMPACT_VAN' | 'TIER_0_SCOOTER_125' = 'TIER_1_COMPACT_VAN',
): EastTaiwanMissionPlanM2 {
  const rng = createDeterministicRng(seed);
  const isScooter = requestedTier === 'TIER_0_SCOOTER_125';

  const stops: MissionStopM2[] = [
    Object.freeze({
      stopId: 'TA11-S0-DEPOT',
      sequenceIndex: 0,
      anchorNodeId: 'HUALIEN_DEPOT',
      townZhTw: '花蓮市',
      stopNameZhTw: '花蓮竹風・山貓聯合營業所（週二・五東海岸定班發車）',
      archetype: 'depot',
      brandId: 'wind_grid',
      recommendedCurbZone: 'depot_dock',
      slaDeadlineSec: 900,
      requiresDryShelterDrop: false,
      parcelIds: Object.freeze([]),
    }),
    Object.freeze({
      stopId: 'TA11-S1-YANLIAO',
      sequenceIndex: 1,
      anchorNodeId: 'YANLIAO',
      townZhTw: '壽豐鹽寮',
      stopNameZhTw: '鹽寮海灣 62 號林宅透天厝（採光罩避雨放置）',
      archetype: 'toutian',
      brandId: 'wind_grid',
      recommendedCurbZone: isScooter ? 'scooter_bay' : 'yellow_line',
      slaDeadlineSec: 2700,
      requiresDryShelterDrop: true,
      parcelIds: Object.freeze([]),
    }),
    Object.freeze({
      stopId: 'TA11-S2-JIQI',
      sequenceIndex: 2,
      anchorNodeId: 'JIQI',
      townZhTw: '豐濱磯崎',
      stopNameZhTw: '磯崎濱海村辦公處與社區衛生室',
      archetype: 'toutian',
      brandId: 'formosa_post',
      recommendedCurbZone: isScooter ? 'narrow_alley' : 'yellow_line',
      slaDeadlineSec: 4200,
      requiresDryShelterDrop: true,
      parcelIds: Object.freeze([]),
    }),
    Object.freeze({
      stopId: 'TA11-S3-FENGBIN',
      sequenceIndex: 3,
      anchorNodeId: 'FENGBIN',
      townZhTw: '豐濱鄉',
      stopNameZhTw: '豐濱 8-TWELVE 便利通 & 東華郵務 e郵櫃',
      archetype: 'cvs',
      brandId: 'mart_8_12',
      recommendedCurbZone: isScooter ? 'scooter_bay' : 'cvs_apron',
      slaDeadlineSec: 5700,
      requiresDryShelterDrop: false,
      parcelIds: Object.freeze([]),
    }),
    Object.freeze({
      stopId: 'TA11-S4-JINGPU',
      sequenceIndex: 4,
      anchorNodeId: 'JINGPU_CHANGBIN',
      townZhTw: '靜浦・長濱',
      stopNameZhTw: '靜浦海風透天厝 & 長濱北端橘皮智取櫃',
      archetype: 'smart_locker',
      brandId: 'jupi_smartbox',
      recommendedCurbZone: isScooter ? 'scooter_bay' : 'loading_bay',
      slaDeadlineSec: 7500,
      requiresDryShelterDrop: true,
      parcelIds: Object.freeze([]),
    }),
  ];

  const parcelCount = isScooter ? 7 : 16;
  const deliveryStops = stops.slice(1);
  const parcels: MissionParcelM2[] = [];
  const stopParcelMap = new Map<string, string[]>();
  const coastalSenders: readonly SafeParodyBrandId[] = [
    'koowind',
    'bobo_swift',
    'pcfast_netdash',
  ];

  for (let i = 0; i < parcelCount; i += 1) {
    const targetStop = deliveryStops[i % deliveryStops.length];
    if (targetStop === undefined) {
      continue;
    }
    const sizeTier: SizeTier = isScooter
      ? i === 0
        ? 'S90'
        : 'S60'
      : rng.pick<SizeTier>(['S60', 'S90', 'S120']);
    const weightKg = isScooter
      ? Number((2.8 + rng.nextFloat01() * 2.4).toFixed(2))
      : Number((2.0 + rng.nextFloat01() * 9.5).toFixed(2));
    const trackingId = `TW-TA11-${seed % 10000}-${String(i + 1).padStart(2, '0')}`;

    parcels.push(
      Object.freeze({
        trackingId,
        stopId: targetStop.stopId,
        senderBrandId: rng.pick(coastalSenders),
        carrierBrandId: 'wind_grid',
        recipientLabelZhTw: `${targetStop.townZhTw}收件戶 #${i + 1}`,
        sizeTier,
        requiredCubbySize: sizeTierToCubby(sizeTier),
        weightKg,
        tempTier: 'ambient',
        timeSlot: i < 4 ? 'before_13' : 'slot_14_18',
        codAmountNtd: i % 4 === 1 ? 680 : 0,
        isFragile: i % 3 === 0,
        isReverseReturn: i === parcelCount - 1,
        moisturePct: 0,
        integrityPct: 100,
      }),
    );
    const list = stopParcelMap.get(targetStop.stopId) ?? [];
    list.push(trackingId);
    stopParcelMap.set(targetStop.stopId, list);
  }

  const hydratedStops = Object.freeze(
    stops.map((s) =>
      Object.freeze({
        ...s,
        parcelIds: Object.freeze(stopParcelMap.get(s.stopId) ?? []),
      }),
    ),
  );

  const legs: readonly MissionCorridorLeg[] = Object.freeze([
    Object.freeze({
      legId: 'LEG-TA11-1',
      fromNodeId: 'HUALIEN_DEPOT',
      toNodeId: 'YANLIAO',
      highwayCode: '台11',
      distanceKm: 13.4,
      maxAbsGradePct: 3.2,
      minRoadElevationM: 8.5,
      surface: 'wet',
      crosswindSustainedMps: 9.2,
      crosswindGustMps: 13.5,
      isTunnelLeg: false,
      tunnelSpeedLimitKmh: null,
    }),
    Object.freeze({
      legId: 'LEG-TA11-2',
      fromNodeId: 'YANLIAO',
      toNodeId: 'JIQI',
      highwayCode: '台11',
      distanceKm: 23.8,
      maxAbsGradePct: 4.4,
      minRoadElevationM: 9.8,
      surface: 'sea_spray',
      crosswindSustainedMps: 11.4,
      crosswindGustMps: 15.8,
      isTunnelLeg: false,
      tunnelSpeedLimitKmh: null,
    }),
    Object.freeze({
      legId: 'LEG-TA11-3',
      fromNodeId: 'JIQI',
      toNodeId: 'FENGBIN',
      highwayCode: '台11',
      distanceKm: 12.6,
      maxAbsGradePct: 4.1,
      minRoadElevationM: 11.2,
      surface: 'wet',
      crosswindSustainedMps: 10.1,
      crosswindGustMps: 14.0,
      isTunnelLeg: false,
      tunnelSpeedLimitKmh: null,
    }),
    Object.freeze({
      legId: 'LEG-TA11-4',
      fromNodeId: 'FENGBIN',
      toNodeId: 'JINGPU_CHANGBIN',
      highwayCode: '台11',
      distanceKm: 21.5,
      maxAbsGradePct: 3.8,
      minRoadElevationM: 7.2,
      surface: 'sea_spray',
      crosswindSustainedMps: 12.0,
      crosswindGustMps: 16.2,
      isTunnelLeg: false,
      tunnelSpeedLimitKmh: null,
    }),
  ]);

  return Object.freeze({
    missionId: 'M2_TA11_COASTAL_WAVE',
    titleZhTw: '台11 週二・五東海岸定班浪潮配（花蓮 → 鹽寮 → 磯崎 → 豐濱 → 靜浦/長濱）',
    seed,
    allowedVehicleTiers: Object.freeze(['TIER_1_COMPACT_VAN', 'TIER_0_SCOOTER_125'] as const),
    selectedVehicleTier: requestedTier,
    shiftStartClockHHMM: '08:00',
    baseSlaGraceSec: 0,
    stops: hydratedStops,
    legs,
    parcels: Object.freeze(parcels),
    rollCages: Object.freeze([]),
    lockerBanks: Object.freeze([]),
    routeGraph: null,
  });
}

export function generateYuchangColdChainMission(
  seed: number = 20261130,
): EastTaiwanMissionPlanM2 {
  const rng = createDeterministicRng(seed);

  const stops: MissionStopM2[] = [
    Object.freeze({
      stopId: 'TA30-S0-HARBOR',
      sequenceIndex: 0,
      anchorNodeId: 'CHENGGONG_HARBOR',
      townZhTw: '成功鎮',
      stopNameZhTw: '成功漁港山貓水產低溫理貨點（-18°C 急凍旗魚上車）',
      archetype: 'depot',
      brandId: 'lynx_home',
      recommendedCurbZone: 'depot_dock',
      slaDeadlineSec: 1200,
      requiresDryShelterDrop: false,
      parcelIds: Object.freeze([]),
    }),
    Object.freeze({
      stopId: 'TA30-S1-CHANGBIN',
      sequenceIndex: 1,
      anchorNodeId: 'JINGPU_CHANGBIN',
      townZhTw: '長濱鄉',
      stopNameZhTw: '長濱全鄰超商集貨區（0–7°C 海岸有機蔬果併籠）',
      archetype: 'cvs',
      brandId: 'all_neighbor',
      recommendedCurbZone: 'cvs_apron',
      slaDeadlineSec: 2700,
      requiresDryShelterDrop: false,
      parcelIds: Object.freeze([]),
    }),
    Object.freeze({
      stopId: 'TA30-S2-ANTONG',
      sequenceIndex: 2,
      anchorNodeId: 'ANTONG_HOTSPRING',
      townZhTw: '玉里安通',
      stopNameZhTw: '安通溫泉山莊廚房（側門單件急凍海產簽收）',
      archetype: 'toutian',
      brandId: 'lynx_home',
      recommendedCurbZone: 'loading_bay',
      slaDeadlineSec: 4800,
      requiresDryShelterDrop: false,
      parcelIds: Object.freeze([]),
    }),
    Object.freeze({
      stopId: 'TA30-S3-YULI-CVS',
      sequenceIndex: 3,
      anchorNodeId: 'YULI_TOWN_CVS',
      townZhTw: '玉里鎮',
      stopNameZhTw: '玉里中山 8-TWELVE 便利通（冷藏蔬果鮮乳籠車下貨）',
      archetype: 'cvs',
      brandId: 'mart_8_12',
      recommendedCurbZone: 'cvs_apron',
      slaDeadlineSec: 6000,
      requiresDryShelterDrop: false,
      parcelIds: Object.freeze([]),
    }),
    Object.freeze({
      stopId: 'TA30-S4-YULI-DEPOT',
      sequenceIndex: 4,
      anchorNodeId: 'YULI_DEPOT',
      townZhTw: '玉里鎮',
      stopNameZhTw: '玉里山貓低溫營業所（冷凍水產籠車轉運入庫）',
      archetype: 'depot',
      brandId: 'lynx_home',
      recommendedCurbZone: 'depot_dock',
      slaDeadlineSec: 7200,
      requiresDryShelterDrop: false,
      parcelIds: Object.freeze([]),
    }),
  ];

  let frozenCage = createRollCage({
    cageId: 'CAGE-TA30-FROZEN-01',
    manifestBarcode: `BC-TA30-FRZ-${seed % 10000}`,
    targetStopId: 'TA30-S4-YULI-DEPOT',
    brandId: 'lynx_home',
    tempTier: 'frozen',
    wheelBrakeLatched: true,
    location: 'truck_bed',
  });

  let chilledCage = createRollCage({
    cageId: 'CAGE-TA30-CHILLED-02',
    manifestBarcode: `BC-TA30-CHL-${seed % 10000}`,
    targetStopId: 'TA30-S3-YULI-CVS',
    brandId: 'mart_8_12',
    tempTier: 'chilled',
    wheelBrakeLatched: true,
    location: 'truck_bed',
  });

  const parcels: MissionParcelM2[] = [];
  const stopParcelMap = new Map<string, string[]>();

  for (let i = 0; i < 10; i += 1) {
    const trackingId = `TW-TA30-FRZ-${String(i + 1).padStart(2, '0')}`;
    const weightKg = Number((8.5 + rng.nextFloat01() * 6.5).toFixed(2));
    const stopId = i < 2 ? 'TA30-S2-ANTONG' : 'TA30-S4-YULI-DEPOT';
    const p: MissionParcelM2 = Object.freeze({
      trackingId,
      stopId,
      senderBrandId: 'lynx_home',
      carrierBrandId: 'lynx_home',
      recipientLabelZhTw: i < 2 ? '安通溫泉主廚' : `玉里冷凍轉運倉 #${i + 1}`,
      sizeTier: 'S90',
      requiredCubbySize: 'M',
      weightKg,
      tempTier: 'frozen',
      timeSlot: 'before_13',
      codAmountNtd: 0,
      isFragile: true,
      isReverseReturn: false,
      moisturePct: 0,
      integrityPct: 100,
    });
    parcels.push(p);
    const list = stopParcelMap.get(stopId) ?? [];
    list.push(trackingId);
    stopParcelMap.set(stopId, list);

    if (stopId === 'TA30-S4-YULI-DEPOT') {
      const added = addParcelToRollCage(frozenCage, {
        trackingId,
        weightKg,
        sizeTier: 'S90',
        tempTier: 'frozen',
        isFragile: true,
        integrityPct: 100,
      });
      frozenCage = added.cage;
    }
  }

  for (let i = 0; i < 10; i += 1) {
    const trackingId = `TW-TA30-CHL-${String(i + 1).padStart(2, '0')}`;
    const weightKg = Number((6.0 + rng.nextFloat01() * 5.5).toFixed(2));
    const stopId = 'TA30-S3-YULI-CVS';
    const p: MissionParcelM2 = Object.freeze({
      trackingId,
      stopId,
      senderBrandId: 'all_neighbor',
      carrierBrandId: 'lynx_home',
      recipientLabelZhTw: `玉里生鮮預購店取 #${i + 1}`,
      sizeTier: 'S90',
      requiredCubbySize: 'M',
      weightKg,
      tempTier: 'chilled',
      timeSlot: 'before_13',
      codAmountNtd: 0,
      isFragile: i % 2 === 0,
      isReverseReturn: false,
      moisturePct: 0,
      integrityPct: 100,
    });
    parcels.push(p);
    const list = stopParcelMap.get(stopId) ?? [];
    list.push(trackingId);
    stopParcelMap.set(stopId, list);

    const added = addParcelToRollCage(chilledCage, {
      trackingId,
      weightKg,
      sizeTier: 'S90',
      tempTier: 'chilled',
      isFragile: i % 2 === 0,
      integrityPct: 100,
    });
    chilledCage = added.cage;
  }

  const hydratedStops = Object.freeze(
    stops.map((s) =>
      Object.freeze({
        ...s,
        parcelIds: Object.freeze(stopParcelMap.get(s.stopId) ?? []),
      }),
    ),
  );

  const legs: readonly MissionCorridorLeg[] = Object.freeze([
    Object.freeze({
      legId: 'LEG-TA30-1-COAST',
      fromNodeId: 'CHENGGONG_HARBOR',
      toNodeId: 'JINGPU_CHANGBIN',
      highwayCode: '台11',
      distanceKm: 15.8,
      maxAbsGradePct: 3.6,
      minRoadElevationM: 8.4,
      surface: 'dry',
      crosswindSustainedMps: 6.5,
      crosswindGustMps: 9.0,
      isTunnelLeg: false,
      tunnelSpeedLimitKmh: null,
    }),
    Object.freeze({
      legId: 'LEG-TA30-2-EAST-CLIMB',
      fromNodeId: 'JINGPU_CHANGBIN',
      toNodeId: 'YUCHANG_EAST_PORTAL',
      highwayCode: '台30',
      distanceKm: 11.2,
      maxAbsGradePct: 8.8,
      minRoadElevationM: 18.5,
      surface: 'dry',
      crosswindSustainedMps: 5.2,
      crosswindGustMps: 8.4,
      isTunnelLeg: false,
      tunnelSpeedLimitKmh: null,
    }),
    Object.freeze({
      legId: 'LEG-TA30-3-YUCHANG-TUNNEL',
      fromNodeId: 'YUCHANG_EAST_PORTAL',
      toNodeId: 'ANTONG_HOTSPRING',
      highwayCode: '台30',
      distanceKm: 8.4,
      maxAbsGradePct: 6.4,
      minRoadElevationM: 215.0,
      surface: 'dry',
      crosswindSustainedMps: 0.5,
      crosswindGustMps: 1.0,
      isTunnelLeg: true,
      tunnelSpeedLimitKmh: 50,
    }),
    Object.freeze({
      legId: 'LEG-TA30-4-VALLEY',
      fromNodeId: 'ANTONG_HOTSPRING',
      toNodeId: 'YULI_TOWN_CVS',
      highwayCode: '台30',
      distanceKm: 7.9,
      maxAbsGradePct: 3.9,
      minRoadElevationM: 132.0,
      surface: 'dry',
      crosswindSustainedMps: 2.5,
      crosswindGustMps: 4.0,
      isTunnelLeg: false,
      tunnelSpeedLimitKmh: null,
    }),
    Object.freeze({
      legId: 'LEG-TA30-5-DEPOT',
      fromNodeId: 'YULI_TOWN_CVS',
      toNodeId: 'YULI_DEPOT',
      highwayCode: '台9',
      distanceKm: 2.1,
      maxAbsGradePct: 1.8,
      minRoadElevationM: 132.0,
      surface: 'dry',
      crosswindSustainedMps: 2.0,
      crosswindGustMps: 3.2,
      isTunnelLeg: false,
      tunnelSpeedLimitKmh: null,
    }),
  ]);

  return Object.freeze({
    missionId: 'M2_TA30_YUCHANG_COLDCHAIN',
    titleZhTw: '台30 玉長隧道山海雙溫層冷鏈專車（成功漁港 → 玉長隧道 → 安通 → 玉里）',
    seed,
    allowedVehicleTiers: Object.freeze(['TIER_2B_REEFER_DUAL'] as const),
    selectedVehicleTier: 'TIER_2B_REEFER_DUAL',
    shiftStartClockHHMM: '07:30',
    baseSlaGraceSec: 0,
    stops: hydratedStops,
    legs,
    parcels: Object.freeze(parcels),
    rollCages: Object.freeze([frozenCage, chilledCage]),
    lockerBanks: Object.freeze([]),
    routeGraph: null,
  });
}

export interface YuchangTunnelTelemetry {
  readonly insideTunnel: boolean;
  readonly speedKmh: number;
  readonly headlightsOn: boolean;
  readonly changedLaneInTunnel: boolean;
}

export interface YuchangTunnelComplianceVerdict {
  readonly compliant: boolean;
  readonly violations: readonly (
    | 'TUNNEL_SPEED_EXCEEDED_50KMH'
    | 'TUNNEL_HEADLIGHTS_REQUIRED'
    | 'TUNNEL_LANE_CHANGE_PROHIBITED'
  )[];
  readonly totalFineNtd: number;
  readonly hudWarningZhTw: string;
}

export const YUCHANG_TUNNEL_RULES = Object.freeze({
  lengthMeters: 2660,
  maxSpeedKmh: 50.0,
  speedToleranceKmh: 2.0,
  headlightsMandatory: true,
  laneChangeAllowed: false,
});

export function evaluateYuchangTunnelCompliance(
  telemetry: YuchangTunnelTelemetry,
): YuchangTunnelComplianceVerdict {
  if (!telemetry.insideTunnel) {
    return Object.freeze({
      compliant: true,
      violations: Object.freeze([]),
      totalFineNtd: 0,
      hudWarningZhTw: '隧道外一般公路路段',
    });
  }

  const violations: (
    | 'TUNNEL_SPEED_EXCEEDED_50KMH'
    | 'TUNNEL_HEADLIGHTS_REQUIRED'
    | 'TUNNEL_LANE_CHANGE_PROHIBITED'
  )[] = [];
  let fine = 0;

  if (
    telemetry.speedKmh >
    YUCHANG_TUNNEL_RULES.maxSpeedKmh + YUCHANG_TUNNEL_RULES.speedToleranceKmh
  ) {
    violations.push('TUNNEL_SPEED_EXCEEDED_50KMH');
    fine += 1800;
  }
  if (!telemetry.headlightsOn) {
    violations.push('TUNNEL_HEADLIGHTS_REQUIRED');
    fine += 1200;
  }
  if (telemetry.changedLaneInTunnel) {
    violations.push('TUNNEL_LANE_CHANGE_PROHIBITED');
    fine += 3000;
  }

  return Object.freeze({
    compliant: violations.length === 0,
    violations: Object.freeze(violations),
    totalFineNtd: fine,
    hudWarningZhTw:
      violations.length === 0
        ? '玉長隧道通行合規（頭燈開啟・時速 <= 50 km/h）'
        : '玉長隧道違規警告：請開啟頭燈、嚴禁變換車道並減速至 50 km/h 以下',
  });
}

export function generateDouble11LockerOverflowMission(
  seed: number = 20261111,
): EastTaiwanMissionPlanM2 {
  const rng = createDeterministicRng(seed);
  const totalParcels = rng.nextInt(28, 36);

  const stops: MissionStopM2[] = [
    Object.freeze({
      stopId: 'D11-S0-GUANGFU-JUPI',
      sequenceIndex: 0,
      anchorNodeId: 'GUANGFU_NORTH',
      townZhTw: '光復鄉',
      stopNameZhTw: '光復中正 橘皮智取店（雙11爆櫃高滿載站）',
      archetype: 'smart_locker',
      brandId: 'jupi_smartbox',
      recommendedCurbZone: 'loading_bay',
      slaDeadlineSec: 2400,
      requiresDryShelterDrop: false,
      parcelIds: Object.freeze([]),
    }),
    Object.freeze({
      stopId: 'D11-S1-GUANGFU-IBOX',
      sequenceIndex: 1,
      anchorNodeId: 'GUANGFU_SUGAR_IBOX',
      townZhTw: '光復鄉',
      stopNameZhTw: '光復糖廠 東華郵務 e郵櫃（滿櫃轉鄰近 8-TWELVE 支援）',
      archetype: 'ibox',
      brandId: 'formosa_post',
      recommendedCurbZone: 'loading_bay',
      slaDeadlineSec: 3600,
      requiresDryShelterDrop: false,
      parcelIds: Object.freeze([]),
    }),
    Object.freeze({
      stopId: 'D11-S2-YULI-JUPI',
      sequenceIndex: 2,
      anchorNodeId: 'YULI_TOWN_CVS',
      townZhTw: '玉里鎮',
      stopNameZhTw: '玉里中山 橘皮智取店 & 鄰接 8-TWELVE 便利通聯防站',
      archetype: 'smart_locker',
      brandId: 'jupi_smartbox',
      recommendedCurbZone: 'cvs_apron',
      slaDeadlineSec: 6000,
      requiresDryShelterDrop: false,
      parcelIds: Object.freeze([]),
    }),
    Object.freeze({
      stopId: 'D11-S3-YULI-DEPOT',
      sequenceIndex: 3,
      anchorNodeId: 'YULI_DEPOT',
      townZhTw: '玉里鎮',
      stopNameZhTw: '玉里山貓營業所（雙11爆櫃異常件回倉核銷）',
      archetype: 'depot',
      brandId: 'lynx_home',
      recommendedCurbZone: 'depot_dock',
      slaDeadlineSec: 7500,
      requiresDryShelterDrop: false,
      parcelIds: Object.freeze([]),
    }),
  ];

  const lockerStops = stops.slice(0, 3);
  const parcels: MissionParcelM2[] = [];
  const stopParcelMap = new Map<string, string[]>();
  const d11Senders: readonly SafeParodyBrandId[] = [
    'jupi_smartbox',
    'bobo_swift',
    'koowind',
    'pcfast_netdash',
  ];

  for (let i = 0; i < totalParcels; i += 1) {
    const targetStop = lockerStops[i % lockerStops.length];
    if (targetStop === undefined) {
      continue;
    }
    const sizeTier: SizeTier = i % 6 === 0 ? 'S120' : i % 3 === 0 ? 'S90' : 'S60';
    const trackingId = `TW-D11-${seed % 10000}-${String(i + 1).padStart(2, '0')}`;
    parcels.push(
      Object.freeze({
        trackingId,
        stopId: targetStop.stopId,
        senderBrandId: rng.pick(d11Senders),
        carrierBrandId: 'lynx_home',
        recipientLabelZhTw: `${targetStop.townZhTw}雙11買家 #${i + 1}`,
        sizeTier,
        requiredCubbySize: sizeTierToCubby(sizeTier),
        weightKg: Number((0.8 + rng.nextFloat01() * 3.8).toFixed(2)),
        tempTier: 'ambient',
        timeSlot: 'slot_14_18',
        codAmountNtd: 0,
        isFragile: i % 5 === 0,
        isReverseReturn: false,
        moisturePct: 0,
        integrityPct: 100,
      }),
    );
    const list = stopParcelMap.get(targetStop.stopId) ?? [];
    list.push(trackingId);
    stopParcelMap.set(targetStop.stopId, list);
  }

  const hydratedStops = Object.freeze(
    stops.map((s) =>
      Object.freeze({
        ...s,
        parcelIds: Object.freeze(stopParcelMap.get(s.stopId) ?? []),
      }),
    ),
  );

  const lockerBanks: readonly LockerBankState[] = Object.freeze([
    buildLockerBank(
      'BANK-GF-JUPI',
      'D11-S0-GUANGFU-JUPI',
      'jupi_smartbox',
      20,
      0.9,
      2,
      'PARTNER-GF-8TWELVE',
      5,
    ),
    buildLockerBank(
      'BANK-GF-IBOX',
      'D11-S1-GUANGFU-IBOX',
      'formosa_post',
      16,
      0.94,
      1,
      'PARTNER-GF-SUGAR-8TWELVE',
      4,
    ),
    buildLockerBank(
      'BANK-YL-JUPI',
      'D11-S2-YULI-JUPI',
      'jupi_smartbox',
      20,
      1.0,
      2,
      'PARTNER-YL-8TWELVE',
      6,
    ),
  ]);

  const legs: readonly MissionCorridorLeg[] = Object.freeze([
    Object.freeze({
      legId: 'LEG-D11-1',
      fromNodeId: 'GUANGFU_NORTH',
      toNodeId: 'GUANGFU_SUGAR_IBOX',
      highwayCode: '台9',
      distanceKm: 1.8,
      maxAbsGradePct: 1.5,
      minRoadElevationM: 112.0,
      surface: 'dry',
      crosswindSustainedMps: 2.2,
      crosswindGustMps: 3.5,
      isTunnelLeg: false,
      tunnelSpeedLimitKmh: null,
    }),
    Object.freeze({
      legId: 'LEG-D11-2',
      fromNodeId: 'GUANGFU_SUGAR_IBOX',
      toNodeId: 'YULI_TOWN_CVS',
      highwayCode: '台9',
      distanceKm: 39.4,
      maxAbsGradePct: 2.8,
      minRoadElevationM: 112.0,
      surface: 'dry',
      crosswindSustainedMps: 3.1,
      crosswindGustMps: 5.0,
      isTunnelLeg: false,
      tunnelSpeedLimitKmh: null,
    }),
    Object.freeze({
      legId: 'LEG-D11-3',
      fromNodeId: 'YULI_TOWN_CVS',
      toNodeId: 'YULI_DEPOT',
      highwayCode: '台9',
      distanceKm: 2.1,
      maxAbsGradePct: 1.8,
      minRoadElevationM: 132.0,
      surface: 'dry',
      crosswindSustainedMps: 2.0,
      crosswindGustMps: 3.0,
      isTunnelLeg: false,
      tunnelSpeedLimitKmh: null,
    }),
  ]);

  return Object.freeze({
    missionId: 'M2_DOUBLE11_LOCKER_OVERFLOW',
    titleZhTw: '雙11 免運爆櫃潮高密度調度（光復 → 玉里 28–36 件智取櫃聯防）',
    seed,
    allowedVehicleTiers: Object.freeze(['TIER_2A_BOX_3T5', 'TIER_1_COMPACT_VAN'] as const),
    selectedVehicleTier: 'TIER_2A_BOX_3T5',
    shiftStartClockHHMM: '13:30',
    baseSlaGraceSec: 0,
    stops: hydratedStops,
    legs,
    parcels: Object.freeze(parcels),
    rollCages: Object.freeze([]),
    lockerBanks,
    routeGraph: null,
  });
}

const CUBBY_UPGRADE_LADDER: Readonly<Record<CubbySize, readonly CubbySize[]>> = Object.freeze({
  S: Object.freeze(['S', 'M', 'L'] as const),
  M: Object.freeze(['M', 'L'] as const),
  L: Object.freeze(['L'] as const),
});

export function clearOverdueLockerCubbies(
  bank: LockerBankState,
  maxToClear: number = 99,
): { readonly clearedCount: number; readonly updatedBank: LockerBankState } {
  let cleared = 0;
  const nextCubbies = bank.cubbies.map((slot) => {
    if (slot.occupied && slot.overdueFiveDays && cleared < maxToClear) {
      cleared += 1;
      return Object.freeze({
        ...slot,
        occupied: false,
        overdueFiveDays: false,
        parcelTrackingId: null,
      });
    }
    return slot;
  });

  return Object.freeze({
    clearedCount: cleared,
    updatedBank: Object.freeze({
      ...bank,
      cubbies: Object.freeze(nextCubbies),
    }),
  });
}

export type LockerOverflowResolutionKind =
  | 'LOCKER_EXACT_FIT'
  | 'LOCKER_AUTO_UPGRADED'
  | 'REROUTED_PARTNER_8TWELVE'
  | 'VERIFIED_OVERFLOW_RETURN_DEPOT'
  | 'UNVERIFIED_OVERFLOW_ABANDONED';

export const DOUBLE11_PARTNER_CVS_GRACE_SEC = 180;

export interface LockerPlacementResult {
  readonly resolution: LockerOverflowResolutionKind;
  readonly assignedSlotCode: string | null;
  readonly assignedCubbySize: CubbySize | null;
  readonly penaltyNtd: number;
  readonly additionalSlaGraceSec: number;
  readonly countsAgainstSla: boolean;
  readonly pdaStatusZhTw: string;
  readonly updatedBank: LockerBankState;
}

export function resolveDouble11LockerPlacement(
  bank: LockerBankState,
  parcelTrackingId: string,
  requiredCubbySize: CubbySize,
  pdaOverflowScanVerified: boolean = true,
): LockerPlacementResult {
  const ladder = CUBBY_UPGRADE_LADDER[requiredCubbySize];

  for (const candidateSize of ladder) {
    const slotIdx = bank.cubbies.findIndex(
      (s) => !s.occupied && s.cubbySize === candidateSize,
    );
    if (slotIdx !== -1) {
      const targetSlot = bank.cubbies[slotIdx];
      if (targetSlot !== undefined) {
        const upgraded = candidateSize !== requiredCubbySize;
        const nextCubbies = bank.cubbies.map((s, idx) =>
          idx === slotIdx
            ? Object.freeze({
                ...s,
                occupied: true,
                overdueFiveDays: false,
                parcelTrackingId,
              })
            : s,
        );
        return Object.freeze({
          resolution: upgraded ? 'LOCKER_AUTO_UPGRADED' : 'LOCKER_EXACT_FIT',
          assignedSlotCode: targetSlot.slotCode,
          assignedCubbySize: candidateSize,
          penaltyNtd: 0,
          additionalSlaGraceSec: 0,
          countsAgainstSla: true,
          pdaStatusZhTw: upgraded
            ? `格位自動升等入櫃 (${requiredCubbySize} -> ${candidateSize} 格 ${targetSlot.slotCode})，免扣款`
            : `標準入櫃完成 (${targetSlot.slotCode})`,
          updatedBank: Object.freeze({
            ...bank,
            cubbies: Object.freeze(nextCubbies),
          }),
        });
      }
    }
  }

  if (bank.partner8TwelveStopId !== null && bank.partner8TwelveRemainingQuota > 0) {
    return Object.freeze({
      resolution: 'REROUTED_PARTNER_8TWELVE',
      assignedSlotCode: bank.partner8TwelveStopId,
      assignedCubbySize: null,
      penaltyNtd: 0,
      additionalSlaGraceSec: DOUBLE11_PARTNER_CVS_GRACE_SEC,
      countsAgainstSla: true,
      pdaStatusZhTw: '智取櫃已滿：已轉鄰近合作 8-TWELVE 便利通櫃台寄放（給予 +180 秒寬限）',
      updatedBank: Object.freeze({
        ...bank,
        partner8TwelveRemainingQuota: bank.partner8TwelveRemainingQuota - 1,
      }),
    });
  }

  if (pdaOverflowScanVerified) {
    return Object.freeze({
      resolution: 'VERIFIED_OVERFLOW_RETURN_DEPOT',
      assignedSlotCode: null,
      assignedCubbySize: null,
      penaltyNtd: 0,
      additionalSlaGraceSec: 0,
      countsAgainstSla: false,
      pdaStatusZhTw: '爆櫃異常回倉已過刷登錄：免計入遲延 SLA 扣分',
      updatedBank: bank,
    });
  }

  return Object.freeze({
    resolution: 'UNVERIFIED_OVERFLOW_ABANDONED',
    assignedSlotCode: null,
    assignedCubbySize: null,
    penaltyNtd: 150,
    additionalSlaGraceSec: 0,
    countsAgainstSla: true,
    pdaStatusZhTw: '警告：未執行爆櫃異常條碼掃描即離站，計入異常扣款',
    updatedBank: bank,
  });
}

export const MATAAN_WASHOUT_EMERGENCY_GRACE_SEC = 420;

export function generateMataanWashoutDetourMission(
  seed: number = 20260918,
): EastTaiwanMissionPlanM2 {
  const rng = createDeterministicRng(seed);

  const stops: MissionStopM2[] = [
    Object.freeze({
      stopId: 'MTN-S0-HUALIEN',
      sequenceIndex: 0,
      anchorNodeId: 'HUALIEN_DEPOT',
      townZhTw: '花蓮市',
      stopNameZhTw: '花蓮山貓營業所（豪雨特報南下班次）',
      archetype: 'depot',
      brandId: 'lynx_home',
      recommendedCurbZone: 'depot_dock',
      slaDeadlineSec: 900,
      requiresDryShelterDrop: false,
      parcelIds: Object.freeze([]),
    }),
    Object.freeze({
      stopId: 'MTN-S1-GUANGFU',
      sequenceIndex: 1,
      anchorNodeId: 'GUANGFU_NORTH',
      townZhTw: '光復鄉',
      stopNameZhTw: '光復中正路來福好客超商（斷橋前最後正常站點）',
      archetype: 'cvs',
      brandId: 'lucky_haoke',
      recommendedCurbZone: 'cvs_apron',
      slaDeadlineSec: 3300,
      requiresDryShelterDrop: false,
      parcelIds: Object.freeze([]),
    }),
    Object.freeze({
      stopId: 'MTN-S2-RUISUI',
      sequenceIndex: 2,
      anchorNodeId: 'RUISUI_PLAZA',
      townZhTw: '瑞穗鄉',
      stopNameZhTw: '瑞穗全鄰超商與易碎伴手禮配點（受馬太鞍斷橋影響站）',
      archetype: 'cvs',
      brandId: 'all_neighbor',
      recommendedCurbZone: 'cvs_apron',
      slaDeadlineSec: 5400,
      requiresDryShelterDrop: true,
      parcelIds: Object.freeze([]),
    }),
    Object.freeze({
      stopId: 'MTN-S3-YULI',
      sequenceIndex: 3,
      anchorNodeId: 'YULI_DEPOT',
      townZhTw: '玉里鎮',
      stopNameZhTw: '玉里山貓營業所（繞道終點簽到）',
      archetype: 'depot',
      brandId: 'lynx_home',
      recommendedCurbZone: 'depot_dock',
      slaDeadlineSec: 7200,
      requiresDryShelterDrop: false,
      parcelIds: Object.freeze([]),
    }),
  ];

  const parcels: MissionParcelM2[] = [];
  const stopParcelMap = new Map<string, string[]>();
  const targetStops = stops.slice(1);
  const mataanSenders: readonly SafeParodyBrandId[] = [
    'pcfast_netdash',
    'gull_way',
    'lynx_home',
  ];

  for (let i = 0; i < 14; i += 1) {
    const st = targetStops[i % targetStops.length];
    if (st === undefined) {
      continue;
    }
    const trackingId = `TW-MTN-${seed % 10000}-${String(i + 1).padStart(2, '0')}`;
    parcels.push(
      Object.freeze({
        trackingId,
        stopId: st.stopId,
        senderBrandId: rng.pick(mataanSenders),
        carrierBrandId: 'lynx_home',
        recipientLabelZhTw: `${st.townZhTw}收件客戶 #${i + 1}`,
        sizeTier: i % 3 === 0 ? 'S120' : 'S90',
        requiredCubbySize: i % 3 === 0 ? 'L' : 'M',
        weightKg: Number((2.5 + rng.nextFloat01() * 7.0).toFixed(2)),
        tempTier: 'ambient',
        timeSlot: 'before_13',
        codAmountNtd: i === 2 ? 1250 : 0,
        isFragile: i % 2 === 0,
        isReverseReturn: false,
        moisturePct: 0,
        integrityPct: 100,
      }),
    );
    const list = stopParcelMap.get(st.stopId) ?? [];
    list.push(trackingId);
    stopParcelMap.set(st.stopId, list);
  }

  const hydratedStops = Object.freeze(
    stops.map((s) =>
      Object.freeze({
        ...s,
        parcelIds: Object.freeze(stopParcelMap.get(s.stopId) ?? []),
      }),
    ),
  );

  const initialEdges: readonly LogicalCorridorGraphEdge[] = Object.freeze([
    Object.freeze({
      edgeId: 'EDGE_TA9_HUALIEN_GUANGFU',
      fromNodeId: 'HUALIEN_DEPOT',
      toNodeId: 'GUANGFU_NORTH',
      highwayCode: '台9',
      distanceKm: 42.5,
      estTravelSec: 2250,
      maxGradePct: 2.6,
      surfaceRoughness01: 0.18,
      blocked: false,
      blockReasonZhTw: null,
    }),
    Object.freeze({
      edgeId: 'EDGE_TA9_MATAAN_BRIDGE',
      fromNodeId: 'GUANGFU_NORTH',
      toNodeId: 'RUISUI_PLAZA',
      highwayCode: '台9',
      distanceKm: 19.2,
      estTravelSec: 1120,
      maxGradePct: 2.8,
      surfaceRoughness01: 0.2,
      blocked: false,
      blockReasonZhTw: null,
    }),
    Object.freeze({
      edgeId: 'EDGE_CTY193_GUANGFENG_LINK',
      fromNodeId: 'GUANGFU_NORTH',
      toNodeId: 'CTY193_DETOUR_MID',
      highwayCode: '台11甲',
      distanceKm: 12.4,
      estTravelSec: 840,
      maxGradePct: 6.2,
      surfaceRoughness01: 0.68,
      blocked: false,
      blockReasonZhTw: null,
    }),
    Object.freeze({
      edgeId: 'EDGE_CTY193_SOUTH_TO_RUISUI',
      fromNodeId: 'CTY193_DETOUR_MID',
      toNodeId: 'RUISUI_PLAZA',
      highwayCode: '193縣道',
      distanceKm: 16.8,
      estTravelSec: 1140,
      maxGradePct: 5.4,
      surfaceRoughness01: 0.74,
      blocked: false,
      blockReasonZhTw: null,
    }),
    Object.freeze({
      edgeId: 'EDGE_TA9_RUISUI_YULI',
      fromNodeId: 'RUISUI_PLAZA',
      toNodeId: 'YULI_DEPOT',
      highwayCode: '台9',
      distanceKm: 22.0,
      estTravelSec: 1260,
      maxGradePct: 2.7,
      surfaceRoughness01: 0.22,
      blocked: false,
      blockReasonZhTw: null,
    }),
  ]);

  const legs: readonly MissionCorridorLeg[] = Object.freeze([
    Object.freeze({
      legId: 'LEG-MTN-1',
      fromNodeId: 'HUALIEN_DEPOT',
      toNodeId: 'GUANGFU_NORTH',
      highwayCode: '台9',
      distanceKm: 42.5,
      maxAbsGradePct: 2.6,
      minRoadElevationM: 112.0,
      surface: 'wet',
      crosswindSustainedMps: 5.5,
      crosswindGustMps: 9.2,
      isTunnelLeg: false,
      tunnelSpeedLimitKmh: null,
    }),
    Object.freeze({
      legId: 'LEG-MTN-2-PRIMARY-OR-193',
      fromNodeId: 'GUANGFU_NORTH',
      toNodeId: 'RUISUI_PLAZA',
      highwayCode: '193縣道',
      distanceKm: 29.2,
      maxAbsGradePct: 6.2,
      minRoadElevationM: 112.0,
      surface: 'wet',
      crosswindSustainedMps: 6.8,
      crosswindGustMps: 11.0,
      isTunnelLeg: false,
      tunnelSpeedLimitKmh: null,
    }),
    Object.freeze({
      legId: 'LEG-MTN-3',
      fromNodeId: 'RUISUI_PLAZA',
      toNodeId: 'YULI_DEPOT',
      highwayCode: '台9',
      distanceKm: 22.0,
      maxAbsGradePct: 2.7,
      minRoadElevationM: 124.0,
      surface: 'wet',
      crosswindSustainedMps: 4.8,
      crosswindGustMps: 7.5,
      isTunnelLeg: false,
      tunnelSpeedLimitKmh: null,
    }),
  ]);

  return Object.freeze({
    missionId: 'M2_MATAAN_WASHOUT_DETOUR',
    titleZhTw: '馬太鞍溪橋豪雨封橋緊急繞道（光復南端封閉 → 193縣道 / 光豐替代走廊）',
    seed,
    allowedVehicleTiers: Object.freeze(['TIER_1_COMPACT_VAN', 'TIER_2A_BOX_3T5'] as const),
    selectedVehicleTier: 'TIER_1_COMPACT_VAN',
    shiftStartClockHHMM: '08:30',
    baseSlaGraceSec: 0,
    stops: hydratedStops,
    legs,
    parcels: Object.freeze(parcels),
    rollCages: Object.freeze([]),
    lockerBanks: Object.freeze([]),
    routeGraph: Object.freeze({
      edges: initialEdges,
      washoutTriggered: false,
      emergencySlaGraceSec: 0,
      barrierSceneAnchor: null,
    }),
  });
}

export function generateEastTaiwanMissionM2(
  missionId: EastTaiwanMissionIdM2,
  seed?: number,
  vehicleTierOverride?: FleetVehicleTier,
): EastTaiwanMissionPlanM2 {
  switch (missionId) {
    case 'M2_TA11_COASTAL_WAVE': {
      const tier =
        vehicleTierOverride === 'TIER_0_SCOOTER_125'
          ? 'TIER_0_SCOOTER_125'
          : 'TIER_1_COMPACT_VAN';
      return generateCoastalWaveMission(seed ?? 20261102, tier);
    }
    case 'M2_TA30_YUCHANG_COLDCHAIN':
      return generateYuchangColdChainMission(seed ?? 20261130);
    case 'M2_DOUBLE11_LOCKER_OVERFLOW':
      return generateDouble11LockerOverflowMission(seed ?? 20261111);
    case 'M2_MATAAN_WASHOUT_DETOUR':
      return generateMataanWashoutDetourMission(seed ?? 20260918);
  }
}

export interface CorridorShortestPathResult {
  readonly reachable: boolean;
  readonly edgeIds: readonly string[];
  readonly nodeSequence: readonly string[];
  readonly totalDistanceKm: number;
  readonly totalEstTravelSec: number;
  readonly uses193Detour: boolean;
}

export function computeActiveCorridorPath(
  graph: DetourRouteGraphState,
  startNodeId: string,
  goalNodeId: string,
): CorridorShortestPathResult {
  const distSec = new Map<string, number>();
  const distKm = new Map<string, number>();
  const prevNode = new Map<string, string>();
  const prevEdge = new Map<string, LogicalCorridorGraphEdge>();
  const unvisited = new Set<string>();

  for (const e of graph.edges) {
    unvisited.add(e.fromNodeId);
    unvisited.add(e.toNodeId);
  }
  unvisited.add(startNodeId);
  unvisited.add(goalNodeId);

  for (const n of unvisited) {
    distSec.set(n, Number.POSITIVE_INFINITY);
    distKm.set(n, Number.POSITIVE_INFINITY);
  }
  distSec.set(startNodeId, 0);
  distKm.set(startNodeId, 0);

  while (unvisited.size > 0) {
    let bestNode: string | null = null;
    let bestVal = Number.POSITIVE_INFINITY;
    for (const n of unvisited) {
      const val = distSec.get(n) ?? Number.POSITIVE_INFINITY;
      if (val < bestVal) {
        bestVal = val;
        bestNode = n;
      }
    }
    if (bestNode === null || !Number.isFinite(bestVal)) {
      break;
    }
    unvisited.delete(bestNode);
    if (bestNode === goalNodeId) {
      break;
    }

    for (const edge of graph.edges) {
      if (edge.blocked || edge.fromNodeId !== bestNode) {
        continue;
      }
      const altSec = bestVal + edge.estTravelSec;
      if (altSec < (distSec.get(edge.toNodeId) ?? Number.POSITIVE_INFINITY)) {
        distSec.set(edge.toNodeId, altSec);
        distKm.set(edge.toNodeId, (distKm.get(bestNode) ?? 0) + edge.distanceKm);
        prevNode.set(edge.toNodeId, bestNode);
        prevEdge.set(edge.toNodeId, edge);
      }
    }
  }

  const totalSec = distSec.get(goalNodeId) ?? Number.POSITIVE_INFINITY;
  if (!Number.isFinite(totalSec)) {
    return Object.freeze({
      reachable: false,
      edgeIds: Object.freeze([]),
      nodeSequence: Object.freeze([]),
      totalDistanceKm: 0,
      totalEstTravelSec: 0,
      uses193Detour: false,
    });
  }

  const edgeIds: string[] = [];
  const nodes: string[] = [goalNodeId];
  let curr = goalNodeId;
  while (curr !== startNodeId) {
    const pNode = prevNode.get(curr);
    const pEdge = prevEdge.get(curr);
    if (pNode === undefined || pEdge === undefined) {
      break;
    }
    edgeIds.unshift(pEdge.edgeId);
    nodes.unshift(pNode);
    curr = pNode;
  }

  const uses193Detour = edgeIds.some((id) => id.includes('CTY193'));
  return Object.freeze({
    reachable: true,
    edgeIds: Object.freeze(edgeIds),
    nodeSequence: Object.freeze(nodes),
    totalDistanceKm: Number((distKm.get(goalNodeId) ?? 0).toFixed(2)),
    totalEstTravelSec: Math.round(totalSec),
    uses193Detour,
  });
}

export function injectMataanBridgeWashout(
  mission: EastTaiwanMissionPlanM2,
): {
  readonly updatedMission: EastTaiwanMissionPlanM2;
  readonly activeDetourPath: CorridorShortestPathResult;
  readonly dispatchAlertZhTw: string;
} {
  if (mission.routeGraph === null) {
    throw new Error('Mission does not carry a detachable Mataan routeGraph');
  }

  const updatedEdges = Object.freeze(
    mission.routeGraph.edges.map((edge) =>
      edge.edgeId === 'EDGE_TA9_MATAAN_BRIDGE'
        ? Object.freeze({
            ...edge,
            blocked: true,
            blockReasonZhTw: '台9線馬太鞍溪橋豪雨溪水暴漲預警性封橋',
          })
        : edge,
    ),
  );

  const nextGraph: DetourRouteGraphState = Object.freeze({
    edges: updatedEdges,
    washoutTriggered: true,
    emergencySlaGraceSec: MATAAN_WASHOUT_EMERGENCY_GRACE_SEC,
    barrierSceneAnchor: Object.freeze({
      blockedEdgeId: 'EDGE_TA9_MATAAN_BRIDGE',
      anchorNodeId: 'GUANGFU_NORTH',
      warningSignZhTw: '前方馬太鞍溪橋封閉・請改道 193縣道 / 光豐方向',
    }),
  });

  const updatedStops = Object.freeze(
    mission.stops.map((st) =>
      st.sequenceIndex >= 2
        ? Object.freeze({
            ...st,
            slaDeadlineSec: st.slaDeadlineSec + MATAAN_WASHOUT_EMERGENCY_GRACE_SEC,
          })
        : st,
    ),
  );

  const activeDetourPath = computeActiveCorridorPath(
    nextGraph,
    'GUANGFU_NORTH',
    'YULI_DEPOT',
  );

  return Object.freeze({
    updatedMission: Object.freeze({
      ...mission,
      baseSlaGraceSec: MATAAN_WASHOUT_EMERGENCY_GRACE_SEC,
      stops: updatedStops,
      routeGraph: nextGraph,
    }),
    activeDetourPath,
    dispatchAlertZhTw:
      '【緊急行控通報】台9線馬太鞍溪橋封閉！已動態改道 193縣道 / 光豐走廊，後續站點自動核予 +420 秒防災 SLA 寬限。',
  });
}

export interface RoughDetourVibrationInput {
  readonly speedKmh: number;
  readonly corneringLateralG: number;
  readonly surfaceRoughness01: number;
  readonly surface: SurfaceCondition;
  readonly dtSec: number;
}

export interface RoughDetourVibrationResult {
  readonly thresholdExceeded: boolean;
  readonly fragileIntegrityLossPct: number;
  readonly standardIntegrityLossPct: number;
  readonly updatedParcels: readonly MissionParcelM2[];
  readonly hudVibrationAlertZhTw: string;
}

export const DETOUR_VIBRATION_THRESHOLDS = Object.freeze({
  safeRoughSpeedKmh: 55.0,
  safeWetCorneringLateralG: 0.36,
  safeDryCorneringLateralG: 0.46,
});

export function evaluateDetourRoughSurfaceFragility(
  parcels: readonly MissionParcelM2[],
  input: RoughDetourVibrationInput,
): RoughDetourVibrationResult {
  if (input.dtSec <= 0 || input.surfaceRoughness01 <= 0.3) {
    return Object.freeze({
      thresholdExceeded: false,
      fragileIntegrityLossPct: 0,
      standardIntegrityLossPct: 0,
      updatedParcels: parcels,
      hudVibrationAlertZhTw: '路面平穩',
    });
  }

  const maxSafeLatG =
    input.surface === 'dry'
      ? DETOUR_VIBRATION_THRESHOLDS.safeDryCorneringLateralG
      : DETOUR_VIBRATION_THRESHOLDS.safeWetCorneringLateralG;

  const speedExcessRatio = Math.max(
    0,
    (input.speedKmh - DETOUR_VIBRATION_THRESHOLDS.safeRoughSpeedKmh) / 25,
  );
  const cornerExcessRatio = Math.max(0, (Math.abs(input.corneringLateralG) - maxSafeLatG) / 0.25);

  if (speedExcessRatio <= 0 && cornerExcessRatio <= 0) {
    return Object.freeze({
      thresholdExceeded: false,
      fragileIntegrityLossPct: 0,
      standardIntegrityLossPct: 0,
      updatedParcels: parcels,
      hudVibrationAlertZhTw: '193縣道濕滑顛簸路段：車速與過彎平穩，易碎品安全',
    });
  }

  const wetAmplifier = input.surface === 'dry' ? 1.0 : 1.25;
  const vibrationRatePerSec =
    (speedExcessRatio * 2.4 + cornerExcessRatio * 3.8) * input.surfaceRoughness01 * wetAmplifier;
  const fragileLoss = Number(Math.min(60, vibrationRatePerSec * input.dtSec).toFixed(2));
  const standardLoss = Number((fragileLoss * 0.25).toFixed(2));

  const updatedParcels = Object.freeze(
    parcels.map((p) => {
      const loss = p.isFragile ? fragileLoss : standardLoss;
      return Object.freeze({
        ...p,
        integrityPct: Number(Math.max(0, p.integrityPct - loss).toFixed(2)),
      });
    }),
  );

  return Object.freeze({
    thresholdExceeded: true,
    fragileIntegrityLossPct: fragileLoss,
    standardIntegrityLossPct: standardLoss,
    updatedParcels,
    hudVibrationAlertZhTw:
      '顛簸震動警告！193縣道濕滑路面車速或過彎G值過高，易碎包裹完整度受損',
  });
}
