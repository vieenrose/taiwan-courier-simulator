/**
 * Taiwan Courier Simulator (台灣宅配模擬器) v1.3-dev — Milestone 10
 * Taitung Southern Corridor Topology:
 *   池上 → 台9線花東縱谷公路 → 關山 → 東33線鹿野高台 → 台東市南向轉運聚落
 *   → 台11線東海岸南段 → 富岡漁港 → 都蘭 / 東河 → 成功 (北返閉環)
 *
 * Enforces grade cap <= 7.5%, 420 m zone LOD culling bounds, deterministic Dijkstra
 * pathfinding, and tier/payload/weather-aware ETA estimation.
 */

import {
  MAX_CORRIDOR_GRADE_PCT,
  SOUTHERN_ZONE_LOD_RADIUS_M,
  type CorridorRoutePlan,
  type CorridorZoneId,
  type TaitungCorridorNode,
  type TaitungCorridorSegment,
  type VehiclePowertrainTier,
  type ZoneLodBoundSpec,
} from './m10Types.ts';

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) {
    return min;
  }
  return val < min ? min : val > max ? max : val;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

export const TAITUNG_CORRIDOR_NODES: readonly TaitungCorridorNode[] = [
  {
    id: 'node_chishang_south_gate',
    nameZh: '池上南口縱谷起點',
    zoneId: 'chishang_gate',
    highway: '台9線花東縱谷公路',
    kmPostLabel: '台9線 312.0K',
    kmMarker: 312.0,
    offsetM: { eastM: 0, elevM: 268, southM: 0 },
    isPortalOrPass: false,
  },
  {
    id: 'node_guanshan_shunxing',
    nameZh: '關山新福順興轉運節點',
    zoneId: 'guanshan',
    highway: '台9線花東縱谷公路',
    kmPostLabel: '台9線 323.2K',
    kmMarker: 323.2,
    offsetM: { eastM: -1400, elevM: 221, southM: 11100 },
    isPortalOrPass: false,
  },
  {
    id: 'node_luye_ruiyuan_jct',
    nameZh: '鹿野瑞源東33叉口',
    zoneId: 'luye_highland',
    highway: '台9線花東縱谷公路',
    kmPostLabel: '台9線 336.8K',
    kmMarker: 336.8,
    offsetM: { eastM: -2100, elevM: 165, southM: 24600 },
    isPortalOrPass: false,
  },
  {
    id: 'node_luye_highland_plateau',
    nameZh: '鹿野高台茶園熱氣球草坡',
    zoneId: 'luye_highland',
    highway: '東33線鹿野高台支線',
    kmPostLabel: '東33線 4.2K',
    kmMarker: 4.2,
    offsetM: { eastM: -3850, elevM: 350, southM: 27800 },
    isPortalOrPass: true,
  },
  {
    id: 'node_chulu_green_tunnel',
    nameZh: '初鹿綠色隧道北口',
    zoneId: 'taitung_city_south_hub',
    highway: '台9線花東縱谷公路',
    kmPostLabel: '台9線 349.4K',
    kmMarker: 349.4,
    offsetM: { eastM: -1950, elevM: 152, southM: 37100 },
    isPortalOrPass: true,
  },
  {
    id: 'node_taitung_zhongxing_cluster',
    nameZh: '台東市中興路南向轉運聚落',
    zoneId: 'taitung_city_south_hub',
    highway: '台9線花東縱谷公路',
    kmPostLabel: '台9線 358.8K',
    kmMarker: 358.8,
    offsetM: { eastM: 850, elevM: 28, southM: 45900 },
    isPortalOrPass: false,
  },
  {
    id: 'node_taitung_downtown_zhongshan',
    nameZh: '台東市中山傳廣鐵道節點',
    zoneId: 'taitung_city_south_hub',
    highway: '台東市區轉運聯絡道',
    kmPostLabel: '台東市區 3.6K',
    kmMarker: 3.6,
    offsetM: { eastM: 4100, elevM: 14, southM: 47600 },
    isPortalOrPass: false,
  },
  {
    id: 'node_fugang_harbor_pier',
    nameZh: '富岡漁港伽藍離島補給碼頭',
    zoneId: 'fugang_harbor',
    highway: '台11線東海岸南段',
    kmPostLabel: '台11線 159.4K',
    kmMarker: 159.4,
    offsetM: { eastM: 8400, elevM: 6, southM: 44100 },
    isPortalOrPass: false,
  },
  {
    id: 'node_dulan_coastal_terrace',
    nameZh: '都蘭海岸台地節點',
    zoneId: 'east_coast_north_return',
    highway: '台11線東海岸南段',
    kmPostLabel: '台11線 145.5K',
    kmMarker: 145.5,
    offsetM: { eastM: 11900, elevM: 38, southM: 31200 },
    isPortalOrPass: false,
  },
  {
    id: 'node_donghe_bridge_mid',
    nameZh: '東河橋海岸中繼節點',
    zoneId: 'east_coast_north_return',
    highway: '台11線東海岸南段',
    kmPostLabel: '台11線 132.2K',
    kmMarker: 132.2,
    offsetM: { eastM: 15100, elevM: 19, southM: 18500 },
    isPortalOrPass: true,
  },
  {
    id: 'node_chenggong_south_link',
    nameZh: '成功鎮南口台11線銜接點',
    zoneId: 'east_coast_north_return',
    highway: '台11線東海岸南段',
    kmPostLabel: '台11線 114.6K',
    kmMarker: 114.6,
    offsetM: { eastM: 19800, elevM: 24, southM: 1900 },
    isPortalOrPass: false,
  },
] as const;

export const TAITUNG_CORRIDOR_SEGMENTS: readonly TaitungCorridorSegment[] = [
  {
    id: 'seg_chishang_to_guanshan',
    fromNodeId: 'node_chishang_south_gate',
    toNodeId: 'node_guanshan_shunxing',
    bidirectional: true,
    highway: '台9線花東縱谷公路',
    distanceKm: 11.2,
    avgGradePct: -0.42,
    maxAbsGradePct: 2.1,
    speedLimitKmh: 70,
    crosswindExposure01: 0.32,
    surfaceType: 'asphalt_arterial',
  },
  {
    id: 'seg_guanshan_to_luye_jct',
    fromNodeId: 'node_guanshan_shunxing',
    toNodeId: 'node_luye_ruiyuan_jct',
    bidirectional: true,
    highway: '台9線花東縱谷公路',
    distanceKm: 13.6,
    avgGradePct: -0.41,
    maxAbsGradePct: 2.4,
    speedLimitKmh: 70,
    crosswindExposure01: 0.35,
    surfaceType: 'asphalt_arterial',
  },
  {
    id: 'seg_luye_jct_to_highland',
    fromNodeId: 'node_luye_ruiyuan_jct',
    toNodeId: 'node_luye_highland_plateau',
    bidirectional: true,
    highway: '東33線鹿野高台支線',
    distanceKm: 3.8,
    avgGradePct: 4.87,
    maxAbsGradePct: 6.9,
    speedLimitKmh: 45,
    crosswindExposure01: 0.68,
    surfaceType: 'highland_spur',
  },
  {
    id: 'seg_luye_highland_to_chulu',
    fromNodeId: 'node_luye_highland_plateau',
    toNodeId: 'node_chulu_green_tunnel',
    bidirectional: true,
    highway: '東33線鹿野高台支線',
    distanceKm: 9.8,
    avgGradePct: -2.02,
    maxAbsGradePct: 7.2,
    speedLimitKmh: 50,
    crosswindExposure01: 0.58,
    surfaceType: 'highland_spur',
  },
  {
    id: 'seg_luye_jct_to_chulu_main',
    fromNodeId: 'node_luye_ruiyuan_jct',
    toNodeId: 'node_chulu_green_tunnel',
    bidirectional: true,
    highway: '台9線花東縱谷公路',
    distanceKm: 12.6,
    avgGradePct: -0.10,
    maxAbsGradePct: 3.2,
    speedLimitKmh: 70,
    crosswindExposure01: 0.30,
    surfaceType: 'asphalt_arterial',
  },
  {
    id: 'seg_chulu_to_taitung_zhongxing',
    fromNodeId: 'node_chulu_green_tunnel',
    toNodeId: 'node_taitung_zhongxing_cluster',
    bidirectional: true,
    highway: '台9線花東縱谷公路',
    distanceKm: 9.4,
    avgGradePct: -1.32,
    maxAbsGradePct: 3.8,
    speedLimitKmh: 60,
    crosswindExposure01: 0.28,
    surfaceType: 'asphalt_arterial',
  },
  {
    id: 'seg_taitung_zhongxing_to_downtown',
    fromNodeId: 'node_taitung_zhongxing_cluster',
    toNodeId: 'node_taitung_downtown_zhongshan',
    bidirectional: true,
    highway: '台東市區轉運聯絡道',
    distanceKm: 3.6,
    avgGradePct: -0.39,
    maxAbsGradePct: 1.8,
    speedLimitKmh: 50,
    crosswindExposure01: 0.22,
    surfaceType: 'asphalt_arterial',
  },
  {
    id: 'seg_taitung_downtown_to_fugang',
    fromNodeId: 'node_taitung_downtown_zhongshan',
    toNodeId: 'node_fugang_harbor_pier',
    bidirectional: true,
    highway: '台11線東海岸南段',
    distanceKm: 6.2,
    avgGradePct: -0.13,
    maxAbsGradePct: 2.5,
    speedLimitKmh: 60,
    crosswindExposure01: 0.78,
    surfaceType: 'harbor_concrete',
  },
  {
    id: 'seg_taitung_zhongxing_to_fugang_bridge',
    fromNodeId: 'node_taitung_zhongxing_cluster',
    toNodeId: 'node_fugang_harbor_pier',
    bidirectional: true,
    highway: '台11線東海岸南段',
    distanceKm: 8.1,
    avgGradePct: -0.27,
    maxAbsGradePct: 2.6,
    speedLimitKmh: 65,
    crosswindExposure01: 0.74,
    surfaceType: 'asphalt_arterial',
  },
  {
    id: 'seg_fugang_to_dulan',
    fromNodeId: 'node_fugang_harbor_pier',
    toNodeId: 'node_dulan_coastal_terrace',
    bidirectional: true,
    highway: '台11線東海岸南段',
    distanceKm: 13.9,
    avgGradePct: 0.23,
    maxAbsGradePct: 3.9,
    speedLimitKmh: 70,
    crosswindExposure01: 0.82,
    surfaceType: 'asphalt_arterial',
  },
  {
    id: 'seg_dulan_to_donghe',
    fromNodeId: 'node_dulan_coastal_terrace',
    toNodeId: 'node_donghe_bridge_mid',
    bidirectional: true,
    highway: '台11線東海岸南段',
    distanceKm: 13.3,
    avgGradePct: -0.14,
    maxAbsGradePct: 3.6,
    speedLimitKmh: 70,
    crosswindExposure01: 0.80,
    surfaceType: 'asphalt_arterial',
  },
  {
    id: 'seg_donghe_to_chenggong',
    fromNodeId: 'node_donghe_bridge_mid',
    toNodeId: 'node_chenggong_south_link',
    bidirectional: true,
    highway: '台11線東海岸南段',
    distanceKm: 17.6,
    avgGradePct: 0.03,
    maxAbsGradePct: 4.1,
    speedLimitKmh: 70,
    crosswindExposure01: 0.85,
    surfaceType: 'asphalt_arterial',
  },
] as const;

/**
 * 420 m LOD culling bounds per southern corridor zone.
 */
export const TAITUNG_ZONE_LOD_BOUNDS: Readonly<Record<CorridorZoneId, ZoneLodBoundSpec>> = {
  chishang_gate: {
    zoneId: 'chishang_gate',
    anchorNodeId: 'node_chishang_south_gate',
    centerEastM: 0,
    centerSouthM: 0,
    cullRadiusM: SOUTHERN_ZONE_LOD_RADIUS_M,
  },
  guanshan: {
    zoneId: 'guanshan',
    anchorNodeId: 'node_guanshan_shunxing',
    centerEastM: -1400,
    centerSouthM: 11100,
    cullRadiusM: SOUTHERN_ZONE_LOD_RADIUS_M,
  },
  luye_highland: {
    zoneId: 'luye_highland',
    anchorNodeId: 'node_luye_highland_plateau',
    centerEastM: -3850,
    centerSouthM: 27800,
    cullRadiusM: SOUTHERN_ZONE_LOD_RADIUS_M,
  },
  taitung_city_south_hub: {
    zoneId: 'taitung_city_south_hub',
    anchorNodeId: 'node_taitung_zhongxing_cluster',
    centerEastM: 850,
    centerSouthM: 45900,
    cullRadiusM: SOUTHERN_ZONE_LOD_RADIUS_M,
  },
  fugang_harbor: {
    zoneId: 'fugang_harbor',
    anchorNodeId: 'node_fugang_harbor_pier',
    centerEastM: 8400,
    centerSouthM: 44100,
    cullRadiusM: SOUTHERN_ZONE_LOD_RADIUS_M,
  },
  east_coast_north_return: {
    zoneId: 'east_coast_north_return',
    anchorNodeId: 'node_chenggong_south_link',
    centerEastM: 19800,
    centerSouthM: 1900,
    cullRadiusM: SOUTHERN_ZONE_LOD_RADIUS_M,
  },
} as const;

const NODE_BY_ID: ReadonlyMap<string, TaitungCorridorNode> = new Map(
  TAITUNG_CORRIDOR_NODES.map((n) => [n.id, n]),
);

export function getCorridorNodeById(nodeId: string): TaitungCorridorNode | undefined {
  return NODE_BY_ID.get(nodeId);
}

export function isPositionWithinZoneLod(
  zoneId: CorridorZoneId,
  eastM: number,
  southM: number,
): boolean {
  const bound = TAITUNG_ZONE_LOD_BOUNDS[zoneId];
  const dx = eastM - bound.centerEastM;
  const dz = southM - bound.centerSouthM;
  return dx * dx + dz * dz <= bound.cullRadiusM * bound.cullRadiusM;
}

export interface CorridorTopologyAudit {
  readonly nodeCount: number;
  readonly segmentCount: number;
  readonly maxObservedGradePct: number;
  readonly gradeCapRespected: boolean;
  readonly fullyConnected: boolean;
}

/**
 * Verifies all corridor segments respect `MAX_CORRIDOR_GRADE_PCT (7.5%)` and form a single connected graph.
 */
export function auditTaitungCorridorTopology(): CorridorTopologyAudit {
  let maxObservedGradePct = 0;
  for (const seg of TAITUNG_CORRIDOR_SEGMENTS) {
    const absAvg = Math.abs(seg.avgGradePct);
    const peak = Math.max(absAvg, Math.abs(seg.maxAbsGradePct));
    if (peak > maxObservedGradePct) {
      maxObservedGradePct = peak;
    }
  }

  const startNode = TAITUNG_CORRIDOR_NODES[0];
  const visited = new Set<string>();
  if (startNode !== undefined) {
    const queue: string[] = [startNode.id];
    visited.add(startNode.id);
    while (queue.length > 0) {
      const current = queue.shift();
      if (current === undefined) {
        break;
      }
      for (const seg of TAITUNG_CORRIDOR_SEGMENTS) {
        if (seg.fromNodeId === current && !visited.has(seg.toNodeId)) {
          visited.add(seg.toNodeId);
          queue.push(seg.toNodeId);
        } else if (seg.bidirectional && seg.toNodeId === current && !visited.has(seg.fromNodeId)) {
          visited.add(seg.fromNodeId);
          queue.push(seg.fromNodeId);
        }
      }
    }
  }

  return {
    nodeCount: TAITUNG_CORRIDOR_NODES.length,
    segmentCount: TAITUNG_CORRIDOR_SEGMENTS.length,
    maxObservedGradePct: round2(maxObservedGradePct),
    gradeCapRespected: maxObservedGradePct <= MAX_CORRIDOR_GRADE_PCT,
    fullyConnected: visited.size === TAITUNG_CORRIDOR_NODES.length,
  };
}

export type RouteOptimizationMetric = 'fastest_eta' | 'shortest_distance';

/**
 * Deterministic Dijkstra pathfinder between any two Taitung Southern Corridor nodes.
 */
export function findCorridorRoute(
  fromNodeId: string,
  toNodeId: string,
  metric: RouteOptimizationMetric = 'fastest_eta',
): CorridorRoutePlan | null {
  if (!NODE_BY_ID.has(fromNodeId) || !NODE_BY_ID.has(toNodeId)) {
    return null;
  }

  if (fromNodeId === toNodeId) {
    return {
      fromNodeId,
      toNodeId,
      nodeIds: [fromNodeId],
      segmentIds: [],
      totalDistanceKm: 0,
      maxAbsGradePct: 0,
      elevationGainM: 0,
      elevationDropM: 0,
      baseEtaMinutes: 0,
    };
  }

  const distCost = new Map<string, number>();
  const prevNode = new Map<string, string>();
  const prevSeg = new Map<string, TaitungCorridorSegment>();
  const unvisited = new Set<string>();

  for (const node of TAITUNG_CORRIDOR_NODES) {
    distCost.set(node.id, Number.POSITIVE_INFINITY);
    unvisited.add(node.id);
  }
  distCost.set(fromNodeId, 0);

  while (unvisited.size > 0) {
    let bestNodeId: string | null = null;
    let bestCost = Number.POSITIVE_INFINITY;
    for (const candidateId of unvisited) {
      const c = distCost.get(candidateId) ?? Number.POSITIVE_INFINITY;
      if (c < bestCost) {
        bestCost = c;
        bestNodeId = candidateId;
      }
    }

    if (bestNodeId === null || !Number.isFinite(bestCost)) {
      break;
    }
    if (bestNodeId === toNodeId) {
      break;
    }
    unvisited.delete(bestNodeId);

    for (const seg of TAITUNG_CORRIDOR_SEGMENTS) {
      let neighborId: string | null = null;
      if (seg.fromNodeId === bestNodeId) {
        neighborId = seg.toNodeId;
      } else if (seg.bidirectional && seg.toNodeId === bestNodeId) {
        neighborId = seg.fromNodeId;
      }
      if (neighborId === null || !unvisited.has(neighborId)) {
        continue;
      }

      const segMinutes = (seg.distanceKm / Math.max(20, seg.speedLimitKmh * 0.86)) * 60;
      const edgeWeight = metric === 'shortest_distance' ? seg.distanceKm : segMinutes;
      const alt = bestCost + edgeWeight;
      if (alt < (distCost.get(neighborId) ?? Number.POSITIVE_INFINITY)) {
        distCost.set(neighborId, alt);
        prevNode.set(neighborId, bestNodeId);
        prevSeg.set(neighborId, seg);
      }
    }
  }

  if (!prevNode.has(toNodeId)) {
    return null;
  }

  const nodePath: string[] = [];
  const segPath: TaitungCorridorSegment[] = [];
  let cursor: string | undefined = toNodeId;
  while (cursor !== undefined) {
    nodePath.unshift(cursor);
    const seg = prevSeg.get(cursor);
    if (seg !== undefined) {
      segPath.unshift(seg);
    }
    cursor = prevNode.get(cursor);
  }

  let totalDistanceKm = 0;
  let maxAbsGradePct = 0;
  let elevationGainM = 0;
  let elevationDropM = 0;
  let baseEtaMinutes = 0;

  for (let i = 0; i < segPath.length; i += 1) {
    const seg = segPath[i];
    const nAId = nodePath[i];
    const nBId = nodePath[i + 1];
    if (seg === undefined || nAId === undefined || nBId === undefined) {
      continue;
    }
    totalDistanceKm += seg.distanceKm;
    if (seg.maxAbsGradePct > maxAbsGradePct) {
      maxAbsGradePct = seg.maxAbsGradePct;
    }
    const nodeA = NODE_BY_ID.get(nAId);
    const nodeB = NODE_BY_ID.get(nBId);
    if (nodeA !== undefined && nodeB !== undefined) {
      const deltaElev = nodeB.offsetM.elevM - nodeA.offsetM.elevM;
      if (deltaElev > 0) {
        elevationGainM += deltaElev;
      } else {
        elevationDropM += Math.abs(deltaElev);
      }
    }
    baseEtaMinutes += (seg.distanceKm / Math.max(20, seg.speedLimitKmh * 0.86)) * 60;
  }

  return {
    fromNodeId,
    toNodeId,
    nodeIds: nodePath,
    segmentIds: segPath.map((s) => s.id),
    totalDistanceKm: round2(totalDistanceKm),
    maxAbsGradePct: round2(maxAbsGradePct),
    elevationGainM: round2(elevationGainM),
    elevationDropM: round2(elevationDropM),
    baseEtaMinutes: round2(baseEtaMinutes),
  };
}

export interface EtaEstimatorOptions {
  readonly tier: VehiclePowertrainTier;
  readonly cargoLoad01?: number;
  readonly rainfallMmPerHr?: number;
  readonly stopoverCount?: number;
}

/**
 * Deterministic ETA estimator factoring vehicle powertrain tier, highland climb payload penalty,
 * wet-road speed reduction, and parcel handoff stopover dwell time.
 */
export function estimateCorridorEtaMinutes(
  route: CorridorRoutePlan,
  options: EtaEstimatorOptions,
): number {
  if (route.totalDistanceKm <= 0) {
    return 0;
  }
  const cargoLoad01 = clamp(options.cargoLoad01 ?? 0.5, 0, 1);
  const rainfall = clamp(options.rainfallMmPerHr ?? 0, 0, 180);
  const stopoverCount = Math.max(0, Math.trunc(options.stopoverCount ?? 0));

  const tierSpeedFactor =
    options.tier === 'T0'
      ? 1.18
      : options.tier === 'T1'
        ? 1.0
        : options.tier === 'T2A'
          ? 1.08
          : 1.12;

  const climbPenaltyFactor =
    1 + (route.elevationGainM / 1000) * (0.14 + cargoLoad01 * 0.22);
  const weatherSlowdownFactor = 1 + (rainfall / 150) * 0.28;
  const dwellMinutes = stopoverCount * 2.5;

  return round2(
    route.baseEtaMinutes * tierSpeedFactor * climbPenaltyFactor * weatherSlowdownFactor +
      dwellMinutes,
  );
}
