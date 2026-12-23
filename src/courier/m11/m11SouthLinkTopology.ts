// Copyright (c) 2026 Luigi LIU. Licensed under POSL-NC-1.0.
// Taiwan Courier Simulator (台灣宅配模擬器) v1.4-dev — Provincial Highway 9 South-Link Topology & Planner.

import {
  CAOPU_TUNNEL_HEADLIGHT_MANDATE_ZH,
  CAOPU_TUNNEL_LENGTH_M,
  CAOPU_TUNNEL_MIN_REVERB_WET,
  CAOPU_TUNNEL_SPEED_LIMIT_KMH,
  JINLUN_VIADUCT_DECK_LENGTH_M,
  JINLUN_VIADUCT_JOINT_SPACING_M,
  SOUTH_LINK_MAX_GRADE_PCT,
  SOUTH_LINK_NODE_IDS,
  SOUTH_LINK_ZONE_IDS,
  SOUTH_LINK_ZONE_LOD_CULL_M,
} from './m11Types.ts';

import type {
  CourierVehicleTierId,
  ExpansionJointProfile,
  SouthLinkEtaEstimate,
  SouthLinkNode,
  SouthLinkNodeId,
  SouthLinkPlannedRoute,
  SouthLinkSegment,
  SouthLinkWeatherPresetId,
  SouthLinkZoneId,
  SouthLinkZoneLodBounds,
  SouthLinkZoneLodEvaluation,
  TunnelAcousticAndRuleProfile,
  Vec3,
} from './m11Types.ts';

export const JINLUN_EXPANSION_JOINT_PROFILE: ExpansionJointProfile = {
  deckLengthM: JINLUN_VIADUCT_DECK_LENGTH_M,
  spacingM: JINLUN_VIADUCT_JOINT_SPACING_M,
  jointCount: JINLUN_VIADUCT_DECK_LENGTH_M / JINLUN_VIADUCT_JOINT_SPACING_M,
  gapWidthMm: 65,
  baseThumpAmplitude01: 0.74,
} as const;

export const CAOPU_TUNNEL_ACOUSTIC_AND_RULE_PROFILE: TunnelAcousticAndRuleProfile = {
  tunnelNameZh: '草埔森永隧道',
  exactLengthM: CAOPU_TUNNEL_LENGTH_M,
  speedLimitKmh: CAOPU_TUNNEL_SPEED_LIMIT_KMH,
  headlightMandateZh: CAOPU_TUNNEL_HEADLIGHT_MANDATE_ZH,
  reverbWet: 0.91,
  cabinLowpassHz: 1450,
  jetFanPairCount: 16,
  ledStripSpacingM: 12,
} as const;

export const SOUTH_LINK_NODES: readonly SouthLinkNode[] = [
  {
    id: 'taitung_city',
    zoneId: 'taitung_anchor',
    nameZh: '台東市南迴起點樞紐',
    nameEn: 'Taitung City South-Link North Anchor',
    highwayKm: 375.0,
    elevationM: 18,
    positionM: { x: 0, y: 18, z: 0 },
  },
  {
    id: 'taimali',
    zoneId: 'taimali',
    nameZh: '太麻里北橋市街樞紐',
    nameEn: 'Taimali Beiqiao Township Hub',
    highwayKm: 398.4,
    elevationM: 26,
    positionM: { x: -420, y: 26, z: -2340 },
  },
  {
    id: 'taimali_crossing',
    zoneId: 'taimali',
    nameZh: '太麻里平交道觀海坡道',
    nameEn: 'Taimali Rail Crossing Pacific Vista',
    highwayKm: 399.6,
    elevationM: 54,
    positionM: { x: -510, y: 54, z: -2460 },
  },
  {
    id: 'jinlun_viaduct',
    zoneId: 'jinlun_viaduct',
    nameZh: '金崙高架橋太平洋海岸段',
    nameEn: 'Jinlun Coastal Viaduct',
    highwayKm: 412.5,
    elevationM: 42,
    positionM: { x: -980, y: 42, z: -3750 },
  },
  {
    id: 'dawu',
    zoneId: 'dawu',
    nameZh: '大武漁港尚武冷鏈樞紐',
    nameEn: 'Dawu Fishing Harbor Cold-Chain Hub',
    highwayKm: 432.0,
    elevationM: 8,
    positionM: { x: -1520, y: 8, z: -5700 },
  },
  {
    id: 'caopu_tunnel_north',
    zoneId: 'caopu_tunnel',
    nameZh: '草埔森永隧道安朔北洞口',
    nameEn: 'Caopu-Senyong Tunnel Anshuo North Portal',
    highwayKm: 455.3,
    elevationM: 158,
    positionM: { x: -2450, y: 158, z: -8030 },
  },
  {
    id: 'caopu_tunnel',
    zoneId: 'caopu_tunnel',
    nameZh: '草埔森永隧道南口森永端',
    nameEn: 'Caopu-Senyong Tunnel South Portal',
    highwayKm: 459.917,
    elevationM: 184,
    positionM: { x: -3120, y: 184, z: -12598 },
  },
] as const;

export const SOUTH_LINK_SEGMENTS: readonly SouthLinkSegment[] = [
  {
    id: 'seg_taitung_to_taimali',
    fromNodeId: 'taitung_city',
    toNodeId: 'taimali',
    zoneId: 'taimali',
    nameZh: '台9線知本—太麻里北橋海岸段',
    lengthM: 23400,
    speedLimitKmh: 70,
    avgGradePct: 1.4,
    maxGradePct: 3.6,
    reverbWet: 0.14,
    headlightsRequired: false,
    coastalCrosswindExposure01: 0.42,
  },
  {
    id: 'seg_taimali_to_crossing_spur',
    fromNodeId: 'taimali',
    toNodeId: 'taimali_crossing',
    zoneId: 'taimali',
    nameZh: '太麻里平交道與金針山觀海連絡坡',
    lengthM: 1200,
    speedLimitKmh: 50,
    avgGradePct: 4.8,
    maxGradePct: 6.6,
    reverbWet: 0.12,
    headlightsRequired: false,
    coastalCrosswindExposure01: 0.35,
  },
  {
    id: 'seg_taimali_to_jinlun_viaduct',
    fromNodeId: 'taimali',
    toNodeId: 'jinlun_viaduct',
    zoneId: 'jinlun_viaduct',
    nameZh: '台9線香蘭—金崙高架橋跨海段',
    lengthM: 14100,
    speedLimitKmh: 70,
    avgGradePct: 1.9,
    maxGradePct: 4.5,
    reverbWet: 0.18,
    headlightsRequired: false,
    coastalCrosswindExposure01: 0.88,
    expansionJoints: JINLUN_EXPANSION_JOINT_PROFILE,
  },
  {
    id: 'seg_crossing_to_jinlun_viaduct',
    fromNodeId: 'taimali_crossing',
    toNodeId: 'jinlun_viaduct',
    zoneId: 'jinlun_viaduct',
    nameZh: '太麻里南坡匯入金崙高架橋引道',
    lengthM: 13300,
    speedLimitKmh: 60,
    avgGradePct: -2.6,
    maxGradePct: 5.2,
    reverbWet: 0.16,
    headlightsRequired: false,
    coastalCrosswindExposure01: 0.84,
    expansionJoints: JINLUN_EXPANSION_JOINT_PROFILE,
  },
  {
    id: 'seg_jinlun_to_dawu',
    fromNodeId: 'jinlun_viaduct',
    toNodeId: 'dawu',
    zoneId: 'dawu',
    nameZh: '台9線多良—大溪—大武漁港海岸段',
    lengthM: 19500,
    speedLimitKmh: 70,
    avgGradePct: -1.7,
    maxGradePct: 4.8,
    reverbWet: 0.15,
    headlightsRequired: false,
    coastalCrosswindExposure01: 0.72,
  },
  {
    id: 'seg_dawu_to_caopu_north',
    fromNodeId: 'dawu',
    toNodeId: 'caopu_tunnel_north',
    zoneId: 'caopu_tunnel',
    nameZh: '台9線達仁—安朔高架引道爬坡段',
    lengthM: 23300,
    speedLimitKmh: 70,
    avgGradePct: 4.9,
    maxGradePct: 6.9,
    reverbWet: 0.22,
    headlightsRequired: false,
    coastalCrosswindExposure01: 0.54,
  },
  {
    id: 'seg_caopu_tunnel_bore',
    fromNodeId: 'caopu_tunnel_north',
    toNodeId: 'caopu_tunnel',
    zoneId: 'caopu_tunnel',
    nameZh: '台9線草埔森永隧道主線全段',
    lengthM: CAOPU_TUNNEL_LENGTH_M,
    speedLimitKmh: CAOPU_TUNNEL_SPEED_LIMIT_KMH,
    avgGradePct: 1.2,
    maxGradePct: 2.1,
    reverbWet: 0.91,
    headlightsRequired: true,
    mandatorySignZh: CAOPU_TUNNEL_HEADLIGHT_MANDATE_ZH,
    coastalCrosswindExposure01: 0.0,
    tunnelProfile: CAOPU_TUNNEL_ACOUSTIC_AND_RULE_PROFILE,
  },
] as const;

export const SOUTH_LINK_ZONE_LOD_BOUNDS: readonly SouthLinkZoneLodBounds[] = [
  {
    zoneId: 'taimali',
    nameZh: '太麻里曙光海岸區',
    anchorCenterM: { x: -450, y: 34, z: -2380 },
    zoneHalfExtentM: 180,
    lodCullDistanceM: SOUTH_LINK_ZONE_LOD_CULL_M,
  },
  {
    zoneId: 'jinlun_viaduct',
    nameZh: '金崙高架橋跨海區',
    anchorCenterM: { x: -980, y: 42, z: -3750 },
    zoneHalfExtentM: 220,
    lodCullDistanceM: SOUTH_LINK_ZONE_LOD_CULL_M,
  },
  {
    zoneId: 'dawu',
    nameZh: '大武漁港尚武冷鏈區',
    anchorCenterM: { x: -1520, y: 8, z: -5700 },
    zoneHalfExtentM: 170,
    lodCullDistanceM: SOUTH_LINK_ZONE_LOD_CULL_M,
  },
  {
    zoneId: 'caopu_tunnel',
    nameZh: '草埔森永隧道門戶區',
    anchorCenterM: { x: -2785, y: 171, z: -10314 },
    zoneHalfExtentM: 240,
    lodCullDistanceM: SOUTH_LINK_ZONE_LOD_CULL_M,
  },
] as const;

export function euclideanDistance3dM(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function getSouthLinkNodeById(nodeId: SouthLinkNodeId): SouthLinkNode {
  for (const node of SOUTH_LINK_NODES) {
    if (node.id === nodeId) {
      return node;
    }
  }
  throw new Error(`Unknown South-Link nodeId: ${nodeId}`);
}

export function getSouthLinkSegmentById(segmentId: string): SouthLinkSegment {
  for (const seg of SOUTH_LINK_SEGMENTS) {
    if (seg.id === segmentId) {
      return seg;
    }
  }
  throw new Error(`Unknown South-Link segmentId: ${segmentId}`);
}

export function validateSouthLinkTopologyInvariants(): {
  readonly connected: boolean;
  readonly maxObservedGradePct: number;
  readonly gradeWithinCap: boolean;
  readonly caopuLengthM: number;
  readonly caopuSpeedLimitKmh: number;
  readonly caopuReverbWet: number;
  readonly allZonesPresent: boolean;
} {
  let maxObservedGradePct = 0;
  let caopuLengthM = 0;
  let caopuSpeedLimitKmh = 0;
  let caopuReverbWet = 0;

  const presentZones = new Set<SouthLinkZoneId>();
  for (const seg of SOUTH_LINK_SEGMENTS) {
    presentZones.add(seg.zoneId);
    const absAvg = Math.abs(seg.avgGradePct);
    const peak = Math.max(absAvg, Math.abs(seg.maxGradePct));
    if (peak > maxObservedGradePct) {
      maxObservedGradePct = peak;
    }
    if (seg.tunnelProfile !== undefined) {
      caopuLengthM = seg.lengthM;
      caopuSpeedLimitKmh = seg.speedLimitKmh;
      caopuReverbWet = seg.reverbWet;
    }
  }

  // BFS reachability from taitung_city across undirected Highway 9 edges
  const visited = new Set<SouthLinkNodeId>(['taitung_city']);
  const queue: SouthLinkNodeId[] = ['taitung_city'];
  while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined) {
      break;
    }
    for (const seg of SOUTH_LINK_SEGMENTS) {
      if (seg.fromNodeId === current && !visited.has(seg.toNodeId)) {
        visited.add(seg.toNodeId);
        queue.push(seg.toNodeId);
      } else if (seg.toNodeId === current && !visited.has(seg.fromNodeId)) {
        visited.add(seg.fromNodeId);
        queue.push(seg.fromNodeId);
      }
    }
  }

  const allZonesPresent = SOUTH_LINK_ZONE_IDS.every((z) => presentZones.has(z));
  const connected = visited.size === SOUTH_LINK_NODE_IDS.length;
  const gradeWithinCap =
    maxObservedGradePct <= SOUTH_LINK_MAX_GRADE_PCT &&
    caopuReverbWet >= CAOPU_TUNNEL_MIN_REVERB_WET;

  return {
    connected,
    maxObservedGradePct,
    gradeWithinCap,
    caopuLengthM,
    caopuSpeedLimitKmh,
    caopuReverbWet,
    allZonesPresent,
  };
}

export function evaluateSouthLinkZoneLod(
  viewerPositionM: Vec3,
  zoneId: SouthLinkZoneId,
): SouthLinkZoneLodEvaluation {
  const bounds = SOUTH_LINK_ZONE_LOD_BOUNDS.find((b) => b.zoneId === zoneId);
  if (bounds === undefined) {
    throw new Error(`Unknown South-Link zoneId: ${zoneId}`);
  }
  const centerDistanceM = euclideanDistance3dM(viewerPositionM, bounds.anchorCenterM);
  const boundaryDistanceM = Math.max(0, centerDistanceM - bounds.zoneHalfExtentM);
  const isVisible = boundaryDistanceM <= bounds.lodCullDistanceM;
  const lodBand: 'near' | 'mid' | 'culled' = !isVisible
    ? 'culled'
    : boundaryDistanceM <= 180
      ? 'near'
      : 'mid';

  return {
    zoneId,
    centerDistanceM,
    boundaryDistanceM,
    isVisible,
    lodBand,
  };
}

export function evaluateAllSouthLinkZonesLod(
  viewerPositionM: Vec3,
): readonly SouthLinkZoneLodEvaluation[] {
  return SOUTH_LINK_ZONE_IDS.map((zoneId) => evaluateSouthLinkZoneLod(viewerPositionM, zoneId));
}

export function planSouthLinkRoute(
  originNodeId: SouthLinkNodeId,
  destinationNodeId: SouthLinkNodeId,
): SouthLinkPlannedRoute {
  // Validate node existence
  getSouthLinkNodeById(originNodeId);
  getSouthLinkNodeById(destinationNodeId);

  if (originNodeId === destinationNodeId) {
    return {
      originNodeId,
      destinationNodeId,
      nodePath: [originNodeId],
      segmentIds: [],
      totalDistanceM: 0,
      peakGradePct: 0,
      traversesCaopuTunnel: false,
      caopuTunnelDistanceM: 0,
      totalExpansionJoints: 0,
      requiresHeadlights: false,
    };
  }

  const dist = new Map<SouthLinkNodeId, number>();
  const prevNode = new Map<SouthLinkNodeId, SouthLinkNodeId>();
  const prevSeg = new Map<SouthLinkNodeId, SouthLinkSegment>();
  const unvisited = new Set<SouthLinkNodeId>(SOUTH_LINK_NODE_IDS);

  for (const id of SOUTH_LINK_NODE_IDS) {
    dist.set(id, Number.POSITIVE_INFINITY);
  }
  dist.set(originNodeId, 0);

  while (unvisited.size > 0) {
    let bestNode: SouthLinkNodeId | undefined;
    let bestDist = Number.POSITIVE_INFINITY;

    // Lexicographical tie-break for pure determinism
    for (const candidate of SOUTH_LINK_NODE_IDS) {
      if (!unvisited.has(candidate)) {
        continue;
      }
      const d = dist.get(candidate) ?? Number.POSITIVE_INFINITY;
      if (d < bestDist || (d === bestDist && bestNode !== undefined && candidate < bestNode)) {
        bestDist = d;
        bestNode = candidate;
      }
    }

    if (bestNode === undefined || !Number.isFinite(bestDist)) {
      break;
    }
    unvisited.delete(bestNode);
    if (bestNode === destinationNodeId) {
      break;
    }

    for (const seg of SOUTH_LINK_SEGMENTS) {
      let neighbor: SouthLinkNodeId | undefined;
      if (seg.fromNodeId === bestNode) {
        neighbor = seg.toNodeId;
      } else if (seg.toNodeId === bestNode) {
        neighbor = seg.fromNodeId;
      }
      if (neighbor === undefined || !unvisited.has(neighbor)) {
        continue;
      }

      const candidateDist = bestDist + seg.lengthM;
      const existingDist = dist.get(neighbor) ?? Number.POSITIVE_INFINITY;
      const existingSegId = prevSeg.get(neighbor)?.id ?? '';
      if (
        candidateDist < existingDist ||
        (candidateDist === existingDist && seg.id < existingSegId)
      ) {
        dist.set(neighbor, candidateDist);
        prevNode.set(neighbor, bestNode);
        prevSeg.set(neighbor, seg);
      }
    }
  }

  const finalDistance = dist.get(destinationNodeId) ?? Number.POSITIVE_INFINITY;
  if (!Number.isFinite(finalDistance)) {
    throw new Error(`No South-Link route from ${originNodeId} to ${destinationNodeId}`);
  }

  const reversedNodes: SouthLinkNodeId[] = [destinationNodeId];
  const reversedSegments: SouthLinkSegment[] = [];
  let cursor: SouthLinkNodeId = destinationNodeId;
  while (cursor !== originNodeId) {
    const pNode = prevNode.get(cursor);
    const pSeg = prevSeg.get(cursor);
    if (pNode === undefined || pSeg === undefined) {
      throw new Error(`Broken Dijkstra backpointer at ${cursor}`);
    }
    reversedNodes.push(pNode);
    reversedSegments.push(pSeg);
    cursor = pNode;
  }

  const nodePath = reversedNodes.reverse();
  const orderedSegments = reversedSegments.reverse();

  let peakGradePct = 0;
  let traversesCaopuTunnel = false;
  let caopuTunnelDistanceM = 0;
  let totalExpansionJoints = 0;
  let requiresHeadlights = false;

  for (const seg of orderedSegments) {
    if (seg.maxGradePct > peakGradePct) {
      peakGradePct = seg.maxGradePct;
    }
    if (seg.headlightsRequired) {
      requiresHeadlights = true;
    }
    if (seg.tunnelProfile !== undefined) {
      traversesCaopuTunnel = true;
      caopuTunnelDistanceM += seg.lengthM;
    }
    if (seg.expansionJoints !== undefined) {
      totalExpansionJoints += seg.expansionJoints.jointCount;
    }
  }

  return {
    originNodeId,
    destinationNodeId,
    nodePath,
    segmentIds: orderedSegments.map((s) => s.id),
    totalDistanceM: finalDistance,
    peakGradePct,
    traversesCaopuTunnel,
    caopuTunnelDistanceM,
    totalExpansionJoints,
    requiresHeadlights,
  };
}

const TIER_CRUISE_SPEED_FACTOR: Readonly<Record<CourierVehicleTierId, number>> = {
  T0: 0.82,
  T1: 0.94,
  T2A: 0.9,
  T2B: 0.88,
};

const WEATHER_SPEED_FACTOR: Readonly<Record<SouthLinkWeatherPresetId, number>> = {
  clear_pacific: 1.0,
  coastal_crosswind: 0.91,
  monsoon_downpour: 0.82,
  sea_mist: 0.89,
};

export interface EstimateSouthLinkEtaOptions {
  readonly vehicleTier: CourierVehicleTierId;
  readonly weatherPreset: SouthLinkWeatherPresetId;
  readonly payloadRatio01?: number;
}

export function estimateSouthLinkEta(
  route: SouthLinkPlannedRoute,
  options: EstimateSouthLinkEtaOptions,
): SouthLinkEtaEstimate {
  if (route.segmentIds.length === 0 || route.totalDistanceM <= 0) {
    return {
      totalEtaSeconds: 0,
      tunnelTransitSeconds: 0,
      weatherPenaltySeconds: 0,
      gradePenaltySeconds: 0,
      effectiveAverageSpeedKmh: 0,
      mandatoryHeadlightsOn: false,
    };
  }

  const payload01 = Math.min(1, Math.max(0, options.payloadRatio01 ?? 0.65));
  const tierFactor = TIER_CRUISE_SPEED_FACTOR[options.vehicleTier];
  const weatherFactor = WEATHER_SPEED_FACTOR[options.weatherPreset];

  let totalSeconds = 0;
  let tunnelTransitSeconds = 0;
  let weatherPenaltySeconds = 0;
  let gradePenaltySeconds = 0;
  let mandatoryHeadlightsOn = route.requiresHeadlights;

  if (options.weatherPreset === 'monsoon_downpour' || options.weatherPreset === 'sea_mist') {
    mandatoryHeadlightsOn = true;
  }

  for (const segId of route.segmentIds) {
    const seg = getSouthLinkSegmentById(segId);
    const isTunnel = seg.tunnelProfile !== undefined;

    // Inside Caopu Tunnel, wind/rain do not slow surface grip directly, and speed is strictly <= 70 km/h
    const baseCruiseKmh = Math.min(seg.speedLimitKmh, seg.speedLimitKmh * tierFactor);
    const idealSegmentSeconds = seg.lengthM / ((baseCruiseKmh * 1000) / 3600);

    const climbDragRatio =
      1 + (Math.abs(seg.avgGradePct) / 100) * (1.8 + payload01 * 0.9);
    const gradedSeconds = idealSegmentSeconds * climbDragRatio;
    const segGradePenalty = Math.max(0, gradedSeconds - idealSegmentSeconds);

    const effectiveWeatherMultiplier = isTunnel
      ? 1.0
      : weatherFactor - seg.coastalCrosswindExposure01 * (options.weatherPreset === 'coastal_crosswind' ? 0.05 : 0);
    const safeWeatherMultiplier = Math.max(0.55, Math.min(1.0, effectiveWeatherMultiplier));

    const weatherAdjustedSeconds = gradedSeconds / safeWeatherMultiplier;
    const segWeatherPenalty = Math.max(0, weatherAdjustedSeconds - gradedSeconds);

    totalSeconds += weatherAdjustedSeconds;
    gradePenaltySeconds += segGradePenalty;
    weatherPenaltySeconds += segWeatherPenalty;
    if (isTunnel) {
      tunnelTransitSeconds += weatherAdjustedSeconds;
    }
  }

  const roundedTotal = Math.round(totalSeconds * 100) / 100;
  const effectiveAverageSpeedKmh =
    roundedTotal > 0
      ? Math.round(((route.totalDistanceM / 1000) / (roundedTotal / 3600)) * 100) / 100
      : 0;

  return {
    totalEtaSeconds: roundedTotal,
    tunnelTransitSeconds: Math.round(tunnelTransitSeconds * 100) / 100,
    weatherPenaltySeconds: Math.round(weatherPenaltySeconds * 100) / 100,
    gradePenaltySeconds: Math.round(gradePenaltySeconds * 100) / 100,
    effectiveAverageSpeedKmh,
    mandatoryHeadlightsOn,
  };
}

export interface ExpansionJointTraversalSample {
  readonly crossedJoint: boolean;
  readonly jointsCrossedCount: number;
  readonly latestJointIndex: number;
  readonly hapticImpulse01: number;
}

export function sampleJinlunExpansionJointTraversal(
  previousDeckOffsetM: number,
  currentDeckOffsetM: number,
  speedKmh: number,
): ExpansionJointTraversalSample {
  const deckMax = JINLUN_EXPANSION_JOINT_PROFILE.deckLengthM;
  const spacing = JINLUN_EXPANSION_JOINT_PROFILE.spacingM;

  const clampedPrev = Math.max(0, Math.min(deckMax, previousDeckOffsetM));
  const clampedCurr = Math.max(0, Math.min(deckMax, currentDeckOffsetM));

  const minPos = Math.min(clampedPrev, clampedCurr);
  const maxPos = Math.max(clampedPrev, clampedCurr);

  const startBucket = Math.floor(minPos / spacing);
  const endBucket = Math.floor(maxPos / spacing);
  const jointsCrossedCount = Math.max(0, endBucket - startBucket);

  if (jointsCrossedCount === 0 || speedKmh <= 1) {
    return {
      crossedJoint: false,
      jointsCrossedCount: 0,
      latestJointIndex: startBucket,
      hapticImpulse01: 0,
    };
  }

  const speedScale = Math.min(1, Math.max(0.15, speedKmh / 75));
  const rawImpulse = JINLUN_EXPANSION_JOINT_PROFILE.baseThumpAmplitude01 * speedScale;
  const hapticImpulse01 = Math.round(Math.min(1, Math.max(0, rawImpulse)) * 1000) / 1000;

  return {
    crossedJoint: true,
    jointsCrossedCount,
    latestJointIndex: Math.min(JINLUN_EXPANSION_JOINT_PROFILE.jointCount, endBucket),
    hapticImpulse01,
  };
}
