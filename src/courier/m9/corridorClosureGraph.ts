import {
  msToBeaufort,
  sampleTyphoonWeather,
  type BeaufortScale,
  type TyphoonWeatherSnapshot,
} from './typhoonWeatherTimeline.ts';

export const CORRIDOR_HIGHWAYS = [
  '台11線',
  '台11甲線光豐公路',
  '台30線玉長公路',
  '台9線',
] as const;

export type CorridorHighwayId = (typeof CORRIDOR_HIGHWAYS)[number];

export const CORRIDOR_NODE_IDS = [
  'hualien_port',
  'yanliao_t11',
  'jiqi_t11',
  'fengbin_t11',
  'shitiping_t11',
  'changbin_t11',
  'chenggong_port',
  'shoufeng_t9',
  'guangfu_t9',
  'ruisui_t9',
  'yuli_market',
  'chishang_t9',
] as const;

export type CorridorNodeId = (typeof CORRIDOR_NODE_IDS)[number];

export const CORRIDOR_EDGE_IDS = [
  't11_hualien_yanliao',
  't11_yanliao_jiqi',
  't11_jiqi_fengbin',
  't11_fengbin_shitiping',
  't11_shitiping_changbin',
  't11_changbin_chenggong',
  't11a_guangfu_fengbin',
  't30_yuli_changbin',
  't9_hualien_shoufeng',
  't9_shoufeng_guangfu',
  't9_guangfu_ruisui',
  't9_ruisui_yuli',
  't9_yuli_chishang',
] as const;

export type CorridorEdgeId = (typeof CORRIDOR_EDGE_IDS)[number];

export const CORRIDOR_CONTROL_STATUSES = [
  'open',
  'single_lane_alternating',
  'precautionary_closed',
  'hazard_blocked',
] as const;

export type CorridorControlStatus = (typeof CORRIDOR_CONTROL_STATUSES)[number];

export const CORRIDOR_CONTROL_LABELS_ZH: Readonly<Record<CorridorControlStatus, string>> = {
  open: '正常通行',
  single_lane_alternating: '單線雙向管制',
  precautionary_closed: '預警性封閉',
  hazard_blocked: '災害阻斷封閉',
} as const;

export const CORRIDOR_HAZARD_KINDS = [
  'wave_overtopping',
  'mudslide_rockfall',
  'tunnel_portal_crosswind',
  'valley_flood_watch',
] as const;

export type CorridorHazardKind = (typeof CORRIDOR_HAZARD_KINDS)[number];

export type CorridorRegion = 'coast' | 'transverse' | 'valley';

export interface CorridorNodeSpec {
  readonly id: CorridorNodeId;
  readonly nameZh: string;
  readonly highway: CorridorHighwayId;
  readonly region: CorridorRegion;
  readonly kilometerMarker: string;
  readonly hasHoldingBay: boolean;
  readonly turnaroundCapable: boolean;
}

export interface CorridorEdgeSpec {
  readonly id: CorridorEdgeId;
  readonly from: CorridorNodeId;
  readonly to: CorridorNodeId;
  readonly highway: CorridorHighwayId;
  readonly labelZh: string;
  readonly distanceKm: number;
  readonly baseSpeedKmh: number;
  readonly hazardKind: CorridorHazardKind;
  readonly alternatingRainThresholdMmHr: number;
  readonly alternatingBeaufortThreshold: BeaufortScale;
  readonly closureRainThresholdMmHr: number;
  readonly closureBeaufortThreshold: BeaufortScale;
  readonly alternatingCyclePeriodSec: number;
  readonly isProtectedTransverseSpine: boolean;
}

export type AlternatingSignalPhase = 'forward_green' | 'clearance_all_red' | 'reverse_green';

export interface AlternatingControlGate {
  readonly edgeId: CorridorEdgeId;
  readonly highway: CorridorHighwayId;
  readonly gateNameZh: string;
  readonly controlLabelZh: '單線雙向管制';
  readonly cyclePeriodSec: number;
  readonly signalPhase: AlternatingSignalPhase;
  readonly estimatedWaitSec: number;
  readonly speedCapKmh: number;
}

export interface CorridorEdgeState {
  readonly spec: CorridorEdgeSpec;
  readonly status: CorridorControlStatus;
  readonly statusLabelZh: string;
  readonly passable: boolean;
  readonly effectiveSpeedKmh: number;
  readonly traversalTimeSec: number;
  readonly motcBannerZh: string;
  readonly alternatingGate: AlternatingControlGate | null;
}

export interface CorridorGraphSnapshot {
  readonly seed: number;
  readonly elapsedSec: number;
  readonly nodes: readonly CorridorNodeSpec[];
  readonly edges: readonly CorridorEdgeState[];
  readonly edgeMap: Readonly<Record<CorridorEdgeId, CorridorEdgeState>>;
  readonly openEdgeIds: readonly CorridorEdgeId[];
  readonly passableEdgeIds: readonly CorridorEdgeId[];
  readonly closedEdgeIds: readonly CorridorEdgeId[];
  readonly alternatingGates: readonly AlternatingControlGate[];
  readonly transverseReachabilityGuaranteed: boolean;
}

export type ManualCorridorOverrides = Partial<Record<CorridorEdgeId, CorridorControlStatus>>;

export const EAST_TAIWAN_CORRIDOR_NODES: readonly CorridorNodeSpec[] = [
  {
    id: 'hualien_port',
    nameZh: '花蓮港',
    highway: '台11線',
    region: 'coast',
    kilometerMarker: '台11線 0.0K',
    hasHoldingBay: true,
    turnaroundCapable: true,
  },
  {
    id: 'yanliao_t11',
    nameZh: '鹽寮海堤段',
    highway: '台11線',
    region: 'coast',
    kilometerMarker: '台11線 15.2K',
    hasHoldingBay: true,
    turnaroundCapable: true,
  },
  {
    id: 'jiqi_t11',
    nameZh: '磯崎浪襲管制點',
    highway: '台11線',
    region: 'coast',
    kilometerMarker: '台11線 36.6K',
    hasHoldingBay: true,
    turnaroundCapable: true,
  },
  {
    id: 'fengbin_t11',
    nameZh: '豐濱',
    highway: '台11線',
    region: 'coast',
    kilometerMarker: '台11線 51.4K',
    hasHoldingBay: true,
    turnaroundCapable: true,
  },
  {
    id: 'shitiping_t11',
    nameZh: '石梯坪越波段',
    highway: '台11線',
    region: 'coast',
    kilometerMarker: '台11線 65.0K',
    hasHoldingBay: true,
    turnaroundCapable: true,
  },
  {
    id: 'changbin_t11',
    nameZh: '長濱',
    highway: '台11線',
    region: 'coast',
    kilometerMarker: '台11線 87.5K',
    hasHoldingBay: true,
    turnaroundCapable: true,
  },
  {
    id: 'chenggong_port',
    nameZh: '成功漁港',
    highway: '台11線',
    region: 'coast',
    kilometerMarker: '台11線 103.9K',
    hasHoldingBay: true,
    turnaroundCapable: true,
  },
  {
    id: 'shoufeng_t9',
    nameZh: '壽豐',
    highway: '台9線',
    region: 'valley',
    kilometerMarker: '台9線 204.5K',
    hasHoldingBay: true,
    turnaroundCapable: true,
  },
  {
    id: 'guangfu_t9',
    nameZh: '光復',
    highway: '台9線',
    region: 'valley',
    kilometerMarker: '台9線 232.1K',
    hasHoldingBay: true,
    turnaroundCapable: true,
  },
  {
    id: 'ruisui_t9',
    nameZh: '瑞穗',
    highway: '台9線',
    region: 'valley',
    kilometerMarker: '台9線 252.5K',
    hasHoldingBay: true,
    turnaroundCapable: true,
  },
  {
    id: 'yuli_market',
    nameZh: '玉里鎮公有市場',
    highway: '台9線',
    region: 'valley',
    kilometerMarker: '台9線 276.3K',
    hasHoldingBay: true,
    turnaroundCapable: true,
  },
  {
    id: 'chishang_t9',
    nameZh: '池上',
    highway: '台9線',
    region: 'valley',
    kilometerMarker: '台9線 304.5K',
    hasHoldingBay: true,
    turnaroundCapable: true,
  },
] as const;

export const EAST_TAIWAN_CORRIDOR_EDGES: readonly CorridorEdgeSpec[] = [
  {
    id: 't11_hualien_yanliao',
    from: 'hualien_port',
    to: 'yanliao_t11',
    highway: '台11線',
    labelZh: '台11線 花蓮港－鹽寮段',
    distanceKm: 15.2,
    baseSpeedKmh: 58,
    hazardKind: 'wave_overtopping',
    alternatingRainThresholdMmHr: 52,
    alternatingBeaufortThreshold: 8,
    closureRainThresholdMmHr: 98,
    closureBeaufortThreshold: 11,
    alternatingCyclePeriodSec: 120,
    isProtectedTransverseSpine: false,
  },
  {
    id: 't11_yanliao_jiqi',
    from: 'yanliao_t11',
    to: 'jiqi_t11',
    highway: '台11線',
    labelZh: '台11線 鹽寮－磯崎長浪越波段',
    distanceKm: 21.4,
    baseSpeedKmh: 52,
    hazardKind: 'wave_overtopping',
    alternatingRainThresholdMmHr: 42,
    alternatingBeaufortThreshold: 7,
    closureRainThresholdMmHr: 74,
    closureBeaufortThreshold: 9,
    alternatingCyclePeriodSec: 150,
    isProtectedTransverseSpine: false,
  },
  {
    id: 't11_jiqi_fengbin',
    from: 'jiqi_t11',
    to: 'fengbin_t11',
    highway: '台11線',
    labelZh: '台11線 磯崎－豐濱浪襲段',
    distanceKm: 14.8,
    baseSpeedKmh: 50,
    hazardKind: 'wave_overtopping',
    alternatingRainThresholdMmHr: 44,
    alternatingBeaufortThreshold: 7,
    closureRainThresholdMmHr: 76,
    closureBeaufortThreshold: 9,
    alternatingCyclePeriodSec: 140,
    isProtectedTransverseSpine: false,
  },
  {
    id: 't11_fengbin_shitiping',
    from: 'fengbin_t11',
    to: 'shitiping_t11',
    highway: '台11線',
    labelZh: '台11線 豐濱－石梯坪越波段',
    distanceKm: 13.6,
    baseSpeedKmh: 52,
    hazardKind: 'wave_overtopping',
    alternatingRainThresholdMmHr: 45,
    alternatingBeaufortThreshold: 8,
    closureRainThresholdMmHr: 78,
    closureBeaufortThreshold: 10,
    alternatingCyclePeriodSec: 150,
    isProtectedTransverseSpine: false,
  },
  {
    id: 't11_shitiping_changbin',
    from: 'shitiping_t11',
    to: 'changbin_t11',
    highway: '台11線',
    labelZh: '台11線 石梯坪－長濱海岸段',
    distanceKm: 22.5,
    baseSpeedKmh: 55,
    hazardKind: 'wave_overtopping',
    alternatingRainThresholdMmHr: 48,
    alternatingBeaufortThreshold: 8,
    closureRainThresholdMmHr: 84,
    closureBeaufortThreshold: 10,
    alternatingCyclePeriodSec: 150,
    isProtectedTransverseSpine: false,
  },
  {
    id: 't11_changbin_chenggong',
    from: 'changbin_t11',
    to: 'chenggong_port',
    highway: '台11線',
    labelZh: '台11線 長濱－成功漁港海濱段',
    distanceKm: 16.4,
    baseSpeedKmh: 56,
    hazardKind: 'wave_overtopping',
    alternatingRainThresholdMmHr: 60,
    alternatingBeaufortThreshold: 9,
    closureRainThresholdMmHr: 112,
    closureBeaufortThreshold: 12,
    alternatingCyclePeriodSec: 120,
    isProtectedTransverseSpine: true,
  },
  {
    id: 't11a_guangfu_fengbin',
    from: 'guangfu_t9',
    to: 'fengbin_t11',
    highway: '台11甲線光豐公路',
    labelZh: '台11甲線 光豐公路落石坍方管制段',
    distanceKm: 19.2,
    baseSpeedKmh: 42,
    hazardKind: 'mudslide_rockfall',
    alternatingRainThresholdMmHr: 36,
    alternatingBeaufortThreshold: 7,
    closureRainThresholdMmHr: 64,
    closureBeaufortThreshold: 9,
    alternatingCyclePeriodSec: 180,
    isProtectedTransverseSpine: false,
  },
  {
    id: 't30_yuli_changbin',
    from: 'yuli_market',
    to: 'changbin_t11',
    highway: '台30線玉長公路',
    labelZh: '台30線 玉長公路玉長隧道橫貫段',
    distanceKm: 16.3,
    baseSpeedKmh: 54,
    hazardKind: 'tunnel_portal_crosswind',
    alternatingRainThresholdMmHr: 68,
    alternatingBeaufortThreshold: 9,
    closureRainThresholdMmHr: 115,
    closureBeaufortThreshold: 12,
    alternatingCyclePeriodSec: 140,
    isProtectedTransverseSpine: true,
  },
  {
    id: 't9_hualien_shoufeng',
    from: 'hualien_port',
    to: 'shoufeng_t9',
    highway: '台9線',
    labelZh: '台9線 花蓮－壽豐縱谷幹道',
    distanceKm: 18.5,
    baseSpeedKmh: 64,
    hazardKind: 'valley_flood_watch',
    alternatingRainThresholdMmHr: 82,
    alternatingBeaufortThreshold: 10,
    closureRainThresholdMmHr: 120,
    closureBeaufortThreshold: 12,
    alternatingCyclePeriodSec: 110,
    isProtectedTransverseSpine: true,
  },
  {
    id: 't9_shoufeng_guangfu',
    from: 'shoufeng_t9',
    to: 'guangfu_t9',
    highway: '台9線',
    labelZh: '台9線 壽豐－光復縱谷幹道',
    distanceKm: 27.6,
    baseSpeedKmh: 64,
    hazardKind: 'valley_flood_watch',
    alternatingRainThresholdMmHr: 80,
    alternatingBeaufortThreshold: 10,
    closureRainThresholdMmHr: 120,
    closureBeaufortThreshold: 12,
    alternatingCyclePeriodSec: 110,
    isProtectedTransverseSpine: true,
  },
  {
    id: 't9_guangfu_ruisui',
    from: 'guangfu_t9',
    to: 'ruisui_t9',
    highway: '台9線',
    labelZh: '台9線 光復－瑞穗縱谷幹道',
    distanceKm: 20.4,
    baseSpeedKmh: 62,
    hazardKind: 'valley_flood_watch',
    alternatingRainThresholdMmHr: 78,
    alternatingBeaufortThreshold: 10,
    closureRainThresholdMmHr: 120,
    closureBeaufortThreshold: 12,
    alternatingCyclePeriodSec: 110,
    isProtectedTransverseSpine: true,
  },
  {
    id: 't9_ruisui_yuli',
    from: 'ruisui_t9',
    to: 'yuli_market',
    highway: '台9線',
    labelZh: '台9線 瑞穗－玉里縱谷幹道',
    distanceKm: 23.8,
    baseSpeedKmh: 64,
    hazardKind: 'valley_flood_watch',
    alternatingRainThresholdMmHr: 80,
    alternatingBeaufortThreshold: 10,
    closureRainThresholdMmHr: 120,
    closureBeaufortThreshold: 12,
    alternatingCyclePeriodSec: 110,
    isProtectedTransverseSpine: true,
  },
  {
    id: 't9_yuli_chishang',
    from: 'yuli_market',
    to: 'chishang_t9',
    highway: '台9線',
    labelZh: '台9線 玉里－池上縱谷幹道',
    distanceKm: 28.2,
    baseSpeedKmh: 65,
    hazardKind: 'valley_flood_watch',
    alternatingRainThresholdMmHr: 82,
    alternatingBeaufortThreshold: 10,
    closureRainThresholdMmHr: 120,
    closureBeaufortThreshold: 12,
    alternatingCyclePeriodSec: 110,
    isProtectedTransverseSpine: true,
  },
] as const;

export function isStatusPassable(status: CorridorControlStatus): boolean {
  return status === 'open' || status === 'single_lane_alternating';
}

function buildAlternatingGate(spec: CorridorEdgeSpec, elapsedSec: number): AlternatingControlGate {
  const safeElapsed = Math.max(0, Number.isFinite(elapsedSec) ? elapsedSec : 0);
  const period = Math.max(40, spec.alternatingCyclePeriodSec);
  const mod = safeElapsed % period;
  const greenSlot = period * 0.4;
  const redSlot = period * 0.1;

  let signalPhase: AlternatingSignalPhase;
  let estimatedWaitSec: number;

  if (mod < greenSlot) {
    signalPhase = 'forward_green';
    estimatedWaitSec = 0;
  } else if (mod < greenSlot + redSlot) {
    signalPhase = 'clearance_all_red';
    estimatedWaitSec = Number((greenSlot + redSlot - mod).toFixed(2));
  } else if (mod < greenSlot * 2 + redSlot) {
    signalPhase = 'reverse_green';
    estimatedWaitSec = Number((period - mod).toFixed(2));
  } else {
    signalPhase = 'clearance_all_red';
    estimatedWaitSec = Number((period - mod).toFixed(2));
  }

  const speedCapKmh = Math.max(25, Math.round(spec.baseSpeedKmh * 0.58));

  return {
    edgeId: spec.id,
    highway: spec.highway,
    gateNameZh: `${spec.labelZh} 管制哨`,
    controlLabelZh: '單線雙向管制',
    cyclePeriodSec: period,
    signalPhase,
    estimatedWaitSec: estimatedWaitSec === 0 ? 0 : estimatedWaitSec,
    speedCapKmh,
  };
}

function computeRawEdgeStatus(
  spec: CorridorEdgeSpec,
  weather: TyphoonWeatherSnapshot,
): CorridorControlStatus {
  const beaufort = Math.max(weather.sustainedBeaufort, msToBeaufort(weather.gustWindMs * 0.88)) as BeaufortScale;
  const rain = weather.rainRateMmPerHr;

  if (
    weather.phase === 'peak_squall' &&
    (rain >= spec.closureRainThresholdMmHr + 10 || beaufort >= Math.min(12, spec.closureBeaufortThreshold + 1))
  ) {
    return 'hazard_blocked';
  }
  if (rain >= spec.closureRainThresholdMmHr || beaufort >= spec.closureBeaufortThreshold) {
    return 'precautionary_closed';
  }
  if (rain >= spec.alternatingRainThresholdMmHr || beaufort >= spec.alternatingBeaufortThreshold) {
    return 'single_lane_alternating';
  }
  if (weather.phase === 'post_front' && weather.intensity01 > 0.52 && !spec.isProtectedTransverseSpine) {
    return 'single_lane_alternating';
  }
  return 'open';
}

function formatMotcBannerZh(spec: CorridorEdgeSpec, status: CorridorControlStatus): string {
  if (status === 'open') {
    return `公路局東區養護工程分局｜${spec.labelZh} 正常通行`;
  }
  if (status === 'single_lane_alternating') {
    return `公路局東區養護工程分局｜${spec.labelZh} 實施單線雙向管制`;
  }
  if (status === 'precautionary_closed') {
    const reason = spec.hazardKind === 'mudslide_rockfall' ? '邊坡落石泥流警戒' : '長浪越波強風警戒';
    return `公路局東區養護工程分局｜${spec.labelZh} ${reason}預警性封閉`;
  }
  const blockReason = spec.hazardKind === 'mudslide_rockfall' ? '落石坍方阻斷' : '巨浪越波封閉';
  return `公路局東區養護工程分局｜${spec.labelZh} ${blockReason}禁止通行`;
}

function buildEdgeState(
  spec: CorridorEdgeSpec,
  status: CorridorControlStatus,
  elapsedSec: number,
): CorridorEdgeState {
  const passable = isStatusPassable(status);
  const alternatingGate = status === 'single_lane_alternating'
    ? buildAlternatingGate(spec, elapsedSec)
    : null;
  const effectiveSpeedKmh = !passable
    ? 0
    : alternatingGate !== null
      ? alternatingGate.speedCapKmh
      : spec.baseSpeedKmh;
  const baseDriveSec = passable ? (spec.distanceKm / Math.max(1, effectiveSpeedKmh)) * 3600 : Number.POSITIVE_INFINITY;
  const waitPenaltySec = alternatingGate !== null ? alternatingGate.estimatedWaitSec + 25 : 0;
  const traversalTimeSec = passable ? Number((baseDriveSec + waitPenaltySec).toFixed(2)) : Number.POSITIVE_INFINITY;

  return {
    spec,
    status,
    statusLabelZh: CORRIDOR_CONTROL_LABELS_ZH[status],
    passable,
    effectiveSpeedKmh,
    traversalTimeSec,
    motcBannerZh: formatMotcBannerZh(spec, status),
    alternatingGate,
  };
}

export function areNodesConnected(
  edges: readonly CorridorEdgeState[],
  startNode: CorridorNodeId,
  targetNode: CorridorNodeId,
): boolean {
  if (startNode === targetNode) {
    return true;
  }
  const visited = new Set<CorridorNodeId>([startNode]);
  const queue: CorridorNodeId[] = [startNode];
  while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined) {
      break;
    }
    for (const edge of edges) {
      if (!edge.passable) {
        continue;
      }
      let neighbor: CorridorNodeId | null = null;
      if (edge.spec.from === current) {
        neighbor = edge.spec.to;
      } else if (edge.spec.to === current) {
        neighbor = edge.spec.from;
      }
      if (neighbor !== null && !visited.has(neighbor)) {
        if (neighbor === targetNode) {
          return true;
        }
        visited.add(neighbor);
        queue.push(neighbor);
      }
    }
  }
  return false;
}

export function verifyTransverseReachability(edges: readonly CorridorEdgeState[]): boolean {
  const valleyNodes: readonly CorridorNodeId[] = [
    'hualien_port',
    'shoufeng_t9',
    'guangfu_t9',
    'ruisui_t9',
    'yuli_market',
    'chishang_t9',
  ];
  for (let i = 1; i < valleyNodes.length; i += 1) {
    const target = valleyNodes[i];
    if (target !== undefined && !areNodesConnected(edges, 'hualien_port', target)) {
      return false;
    }
  }

  const transversePairs: readonly (readonly [CorridorNodeId, CorridorNodeId])[] = [
    ['hualien_port', 'changbin_t11'],
    ['hualien_port', 'chenggong_port'],
    ['guangfu_t9', 'changbin_t11'],
    ['guangfu_t9', 'chenggong_port'],
    ['yuli_market', 'changbin_t11'],
    ['yuli_market', 'chenggong_port'],
    ['chishang_t9', 'chenggong_port'],
  ];

  for (const [origin, dest] of transversePairs) {
    if (!areNodesConnected(edges, origin, dest)) {
      return false;
    }
  }
  return true;
}

function enforceStructuralReachability(
  rawStatuses: Record<CorridorEdgeId, CorridorControlStatus>,
): void {
  const t11OrT11aClosed = EAST_TAIWAN_CORRIDOR_EDGES.some((spec) => {
    if (spec.highway !== '台11線' && spec.highway !== '台11甲線光豐公路') {
      return false;
    }
    return !isStatusPassable(rawStatuses[spec.id]);
  });

  const valleySpineIds: readonly CorridorEdgeId[] = [
    't9_hualien_shoufeng',
    't9_shoufeng_guangfu',
    't9_guangfu_ruisui',
    't9_ruisui_yuli',
    't9_yuli_chishang',
  ];

  if (t11OrT11aClosed) {
    for (const id of valleySpineIds) {
      if (!isStatusPassable(rawStatuses[id])) {
        rawStatuses[id] = 'single_lane_alternating';
      }
    }
    if (!isStatusPassable(rawStatuses.t11_changbin_chenggong)) {
      rawStatuses.t11_changbin_chenggong = 'single_lane_alternating';
    }
    const t30Passable = isStatusPassable(rawStatuses.t30_yuli_changbin);
    const t11aAndSouthCoastPassable =
      isStatusPassable(rawStatuses.t11a_guangfu_fengbin) &&
      isStatusPassable(rawStatuses.t11_fengbin_shitiping) &&
      isStatusPassable(rawStatuses.t11_shitiping_changbin);

    if (!t30Passable && !t11aAndSouthCoastPassable) {
      rawStatuses.t30_yuli_changbin = 'single_lane_alternating';
    }
  } else {
    for (const id of valleySpineIds) {
      if (!isStatusPassable(rawStatuses[id])) {
        rawStatuses[id] = 'single_lane_alternating';
      }
    }
    if (
      !isStatusPassable(rawStatuses.t30_yuli_changbin) &&
      !isStatusPassable(rawStatuses.t11a_guangfu_fengbin)
    ) {
      rawStatuses.t30_yuli_changbin = 'single_lane_alternating';
    }
  }
}

export function evaluateCorridorClosureGraph(
  weather: TyphoonWeatherSnapshot,
  overrides?: ManualCorridorOverrides,
): CorridorGraphSnapshot {
  const statusMap = {} as Record<CorridorEdgeId, CorridorControlStatus>;

  for (const spec of EAST_TAIWAN_CORRIDOR_EDGES) {
    const manual = overrides?.[spec.id];
    statusMap[spec.id] = manual !== undefined ? manual : computeRawEdgeStatus(spec, weather);
  }

  enforceStructuralReachability(statusMap);

  const edges: CorridorEdgeState[] = [];
  const edgeMap = {} as Record<CorridorEdgeId, CorridorEdgeState>;
  const openEdgeIds: CorridorEdgeId[] = [];
  const passableEdgeIds: CorridorEdgeId[] = [];
  const closedEdgeIds: CorridorEdgeId[] = [];
  const alternatingGates: AlternatingControlGate[] = [];

  for (const spec of EAST_TAIWAN_CORRIDOR_EDGES) {
    const st = buildEdgeState(spec, statusMap[spec.id], weather.elapsedSec);
    edges.push(st);
    edgeMap[spec.id] = st;
    if (st.status === 'open') {
      openEdgeIds.push(spec.id);
    }
    if (st.passable) {
      passableEdgeIds.push(spec.id);
    } else {
      closedEdgeIds.push(spec.id);
    }
    if (st.alternatingGate !== null) {
      alternatingGates.push(st.alternatingGate);
    }
  }

  return {
    seed: weather.seed,
    elapsedSec: weather.elapsedSec,
    nodes: EAST_TAIWAN_CORRIDOR_NODES,
    edges,
    edgeMap,
    openEdgeIds,
    passableEdgeIds,
    closedEdgeIds,
    alternatingGates,
    transverseReachabilityGuaranteed: verifyTransverseReachability(edges),
  };
}

export function sampleCorridorGraphAtTime(
  seed: number,
  elapsedSec: number,
  overrides?: ManualCorridorOverrides,
): CorridorGraphSnapshot {
  const weather = sampleTyphoonWeather(seed, elapsedSec);
  return evaluateCorridorClosureGraph(weather, overrides);
}

export function findDirectEdgeBetween(
  graph: CorridorGraphSnapshot,
  nodeA: CorridorNodeId,
  nodeB: CorridorNodeId,
): CorridorEdgeState | null {
  for (const edge of graph.edges) {
    if (
      (edge.spec.from === nodeA && edge.spec.to === nodeB) ||
      (edge.spec.from === nodeB && edge.spec.to === nodeA)
    ) {
      return edge;
    }
  }
  return null;
}

export function getNodeSpec(nodeId: CorridorNodeId): CorridorNodeSpec {
  for (const node of EAST_TAIWAN_CORRIDOR_NODES) {
    if (node.id === nodeId) {
      return node;
    }
  }
  return EAST_TAIWAN_CORRIDOR_NODES[0]!;
}
