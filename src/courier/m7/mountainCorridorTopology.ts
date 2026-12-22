/**
 * Taiwan Courier Simulator (台灣宅配模擬器) — v1.1-dev Milestone 7
 * Authentic East-Taiwan Cross-Range Mountain Corridor Topology (`台30 玉長` + `台11甲 光豐`).
 */

import {
  EAST_TAIWAN_DEPOT_IDS,
  MOUNTAIN_CROSSING_CORRIDOR_IDS,
  TA11A_ADVISORY_MAX_KMH,
  TA11A_ADVISORY_MIN_KMH,
  TA11A_GUANGFENG_LENGTH_KM,
  TA11A_GUANGFENG_LENGTH_M,
  TA11A_GUANGFENG_MAX_GRADE_PCT,
  TA30_YUCHANG_MAX_GRADE_PCT,
  YUCHANG_TUNNEL_BORE_LENGTH_M,
  YUCHANG_TUNNEL_EAST_PORTAL_ELEV_M,
  YUCHANG_TUNNEL_SPEED_LIMIT_KMH,
  YUCHANG_TUNNEL_WEST_PORTAL_ELEV_M,
  type ClosedLoopNetworkGraph,
  type CorridorElevationSample,
  type CorridorElevationWaypoint,
  type CrossingDirection,
  type EastTaiwanDepotId,
  type LoopNetworkEdge,
  type LoopNetworkNode,
  type LoopNetworkNodeId,
  type MountainCrossingCorridorId,
  type MountainGradeProfile,
} from './contracts.ts';

const TA30_WEST_PORTAL_DIST_M = 5800;
const TA30_EAST_PORTAL_DIST_M = TA30_WEST_PORTAL_DIST_M + YUCHANG_TUNNEL_BORE_LENGTH_M; // 8460 m
const TA30_TOTAL_LENGTH_M = 16220;

const TA30_WAYPOINTS: readonly CorridorElevationWaypoint[] = Object.freeze([
  Object.freeze({ distanceWestToEastM: 0, elevationM: 85, isHairpinSection: false, advisorySpeedKmh: 50 }),
  Object.freeze({ distanceWestToEastM: 2800, elevationM: 103, isHairpinSection: false, advisorySpeedKmh: 50 }),
  Object.freeze({ distanceWestToEastM: 4300, elevationM: 145, isHairpinSection: false, advisorySpeedKmh: 45 }),
  Object.freeze({ distanceWestToEastM: 5300, elevationM: 213, isHairpinSection: true, advisorySpeedKmh: 40 }),
  Object.freeze({
    distanceWestToEastM: TA30_WEST_PORTAL_DIST_M,
    elevationM: YUCHANG_TUNNEL_WEST_PORTAL_ELEV_M,
    isHairpinSection: false,
    advisorySpeedKmh: YUCHANG_TUNNEL_SPEED_LIMIT_KMH,
  }),
  Object.freeze({
    distanceWestToEastM: TA30_EAST_PORTAL_DIST_M,
    elevationM: YUCHANG_TUNNEL_EAST_PORTAL_ELEV_M,
    isHairpinSection: false,
    advisorySpeedKmh: YUCHANG_TUNNEL_SPEED_LIMIT_KMH,
  }),
  Object.freeze({ distanceWestToEastM: 8860, elevationM: 172, isHairpinSection: false, advisorySpeedKmh: 45 }),
  Object.freeze({ distanceWestToEastM: 10360, elevationM: 49, isHairpinSection: true, advisorySpeedKmh: 40 }),
  Object.freeze({ distanceWestToEastM: 12600, elevationM: 32, isHairpinSection: false, advisorySpeedKmh: 50 }),
  Object.freeze({ distanceWestToEastM: TA30_TOTAL_LENGTH_M, elevationM: 18, isHairpinSection: false, advisorySpeedKmh: 50 }),
]);

const TA11A_WAYPOINTS: readonly CorridorElevationWaypoint[] = Object.freeze([
  Object.freeze({ distanceWestToEastM: 0, elevationM: 128, isHairpinSection: false, advisorySpeedKmh: 40 }),
  Object.freeze({ distanceWestToEastM: 2400, elevationM: 152, isHairpinSection: false, advisorySpeedKmh: 40 }),
  Object.freeze({ distanceWestToEastM: 4900, elevationM: 214, isHairpinSection: true, advisorySpeedKmh: 38 }),
  Object.freeze({ distanceWestToEastM: 6400, elevationM: 346, isHairpinSection: true, advisorySpeedKmh: 35 }),
  Object.freeze({ distanceWestToEastM: 7200, elevationM: 340, isHairpinSection: true, advisorySpeedKmh: 35 }),
  Object.freeze({ distanceWestToEastM: 9200, elevationM: 164, isHairpinSection: true, advisorySpeedKmh: 35 }),
  Object.freeze({ distanceWestToEastM: 12200, elevationM: 80, isHairpinSection: true, advisorySpeedKmh: 38 }),
  Object.freeze({ distanceWestToEastM: 15700, elevationM: 38, isHairpinSection: false, advisorySpeedKmh: 40 }),
  Object.freeze({
    distanceWestToEastM: TA11A_GUANGFENG_LENGTH_M,
    elevationM: 16,
    isHairpinSection: false,
    advisorySpeedKmh: 40,
  }),
]);

function computePeakGradePct(waypoints: readonly CorridorElevationWaypoint[]): number {
  let peak = 0;
  for (let i = 1; i < waypoints.length; i += 1) {
    const prev = waypoints[i - 1];
    const curr = waypoints[i];
    if (prev !== undefined && curr !== undefined) {
      const dx = curr.distanceWestToEastM - prev.distanceWestToEastM;
      if (dx > 0) {
        const gradePct = Math.abs(((curr.elevationM - prev.elevationM) / dx) * 100);
        if (gradePct > peak) {
          peak = gradePct;
        }
      }
    }
  }
  return Math.round(peak * 100) / 100;
}

const CORRIDOR_PROFILES: Readonly<Record<MountainCrossingCorridorId, MountainGradeProfile>> = Object.freeze({
  TA30_YUCHANG_CROSSING: Object.freeze({
    corridorId: 'TA30_YUCHANG_CROSSING',
    highwayName: '台30線玉長公路',
    displayNameZh: '台30線玉長公路（安通—玉長隧道—寧埔）',
    westJunctionDepotId: 'YULI_ZHONGSHAN',
    eastCoastAnchorLabelZh: '長濱寧埔（台11線96K）',
    totalLengthM: TA30_TOTAL_LENGTH_M,
    totalLengthKm: 16.22,
    hasBoredTunnel: true,
    tunnelNameZh: '玉長隧道',
    tunnelBoreLengthM: YUCHANG_TUNNEL_BORE_LENGTH_M,
    westPortalDistanceM: TA30_WEST_PORTAL_DIST_M,
    eastPortalDistanceM: TA30_EAST_PORTAL_DIST_M,
    westPortalElevM: YUCHANG_TUNNEL_WEST_PORTAL_ELEV_M,
    eastPortalElevM: YUCHANG_TUNNEL_EAST_PORTAL_ELEV_M,
    crestElevM: YUCHANG_TUNNEL_WEST_PORTAL_ELEV_M,
    maxAllowedGradePct: TA30_YUCHANG_MAX_GRADE_PCT,
    peakMeasuredGradePct: computePeakGradePct(TA30_WAYPOINTS),
    advisorySpeedMinKmh: 40,
    advisorySpeedMaxKmh: 50,
    hairpinCount: 5,
    waypoints: TA30_WAYPOINTS,
  }),
  TA11A_GUANGFENG_CROSSING: Object.freeze({
    corridorId: 'TA11A_GUANGFENG_CROSSING',
    highwayName: '台11甲光豐公路',
    displayNameZh: '台11甲線光豐公路（光復糖廠—海岸山脈越嶺—豐濱）',
    westJunctionDepotId: 'GUANGFU_SUGAR',
    eastCoastAnchorLabelZh: '豐濱市區（台11線51K）',
    totalLengthM: TA11A_GUANGFENG_LENGTH_M,
    totalLengthKm: TA11A_GUANGFENG_LENGTH_KM,
    hasBoredTunnel: false,
    tunnelNameZh: null,
    tunnelBoreLengthM: 0,
    westPortalDistanceM: null,
    eastPortalDistanceM: null,
    westPortalElevM: null,
    eastPortalElevM: null,
    crestElevM: 346,
    maxAllowedGradePct: TA11A_GUANGFENG_MAX_GRADE_PCT,
    peakMeasuredGradePct: computePeakGradePct(TA11A_WAYPOINTS),
    advisorySpeedMinKmh: TA11A_ADVISORY_MIN_KMH,
    advisorySpeedMaxKmh: TA11A_ADVISORY_MAX_KMH,
    hairpinCount: 14,
    waypoints: TA11A_WAYPOINTS,
  }),
});

export function getMountainCrossingProfile(
  corridorId: MountainCrossingCorridorId,
): MountainGradeProfile {
  return CORRIDOR_PROFILES[corridorId];
}

export function sampleCorridorElevationAndGrade(
  corridorId: MountainCrossingCorridorId,
  distanceM: number,
  direction: CrossingDirection = 'VALLEY_TO_COAST',
): CorridorElevationSample {
  const profile = CORRIDOR_PROFILES[corridorId];
  const clampedTraverseM = Math.max(0, Math.min(profile.totalLengthM, distanceM));
  const canonicalM =
    direction === 'VALLEY_TO_COAST'
      ? clampedTraverseM
      : profile.totalLengthM - clampedTraverseM;

  const waypoints = profile.waypoints;
  let segStart = waypoints[0]!;
  let segEnd = waypoints[waypoints.length - 1]!;

  for (let i = 1; i < waypoints.length; i += 1) {
    const prev = waypoints[i - 1]!;
    const curr = waypoints[i]!;
    if (canonicalM <= curr.distanceWestToEastM || i === waypoints.length - 1) {
      segStart = prev;
      segEnd = curr;
      break;
    }
  }

  const segSpanM = segEnd.distanceWestToEastM - segStart.distanceWestToEastM;
  const ratio = segSpanM > 0 ? (canonicalM - segStart.distanceWestToEastM) / segSpanM : 0;
  const elevationM =
    Math.round((segStart.elevationM + (segEnd.elevationM - segStart.elevationM) * ratio) * 100) /
    100;
  const westToEastGradePct =
    segSpanM > 0 ? ((segEnd.elevationM - segStart.elevationM) / segSpanM) * 100 : 0;
  const rawSignedGrade =
    direction === 'VALLEY_TO_COAST' ? westToEastGradePct : -westToEastGradePct;
  const signedGradePct = Math.round(rawSignedGrade * 1000) / 1000;
  const absGradePct = Math.abs(signedGradePct);

  let inTunnelBore = false;
  let signedDistanceFromEntryPortalM: number | null = null;

  if (
    profile.hasBoredTunnel &&
    profile.westPortalDistanceM !== null &&
    profile.eastPortalDistanceM !== null
  ) {
    inTunnelBore =
      canonicalM >= profile.westPortalDistanceM && canonicalM <= profile.eastPortalDistanceM;
    if (direction === 'VALLEY_TO_COAST') {
      signedDistanceFromEntryPortalM =
        Math.round((clampedTraverseM - profile.westPortalDistanceM) * 100) / 100;
    } else {
      const eastPortalFromEastM = profile.totalLengthM - profile.eastPortalDistanceM;
      signedDistanceFromEntryPortalM =
        Math.round((clampedTraverseM - eastPortalFromEastM) * 100) / 100;
    }
  }

  const isHairpinSection =
    !inTunnelBore && (segStart.isHairpinSection || segEnd.isHairpinSection);
  const advisorySpeedKmh = inTunnelBore
    ? YUCHANG_TUNNEL_SPEED_LIMIT_KMH
    : Math.min(segStart.advisorySpeedKmh, segEnd.advisorySpeedKmh);

  return Object.freeze({
    corridorId,
    direction,
    distanceAlongTraverseM: clampedTraverseM,
    canonicalWestToEastM: canonicalM,
    elevationM,
    signedGradePct,
    absGradePct,
    inTunnelBore,
    signedDistanceFromEntryPortalM,
    isHairpinSection,
    advisorySpeedKmh,
  });
}

const NETWORK_NODES: readonly LoopNetworkNode[] = Object.freeze([
  Object.freeze({
    nodeId: 'HUALIEN_MEILUN',
    kind: 'DEPOT',
    depotId: 'HUALIEN_MEILUN',
    labelZh: '花蓮美崙營業所',
    regionCorridor: 'DUAL_ANCHOR',
    elevationM: 22,
  }),
  Object.freeze({
    nodeId: 'JIAN_ZHONGZHENG',
    kind: 'DEPOT',
    depotId: 'JIAN_ZHONGZHENG',
    labelZh: '吉安中正營業所',
    regionCorridor: 'DUAL_ANCHOR',
    elevationM: 28,
  }),
  Object.freeze({
    nodeId: 'GUANGFU_SUGAR',
    kind: 'DEPOT',
    depotId: 'GUANGFU_SUGAR',
    labelZh: '光復糖廠營業所',
    regionCorridor: 'VALLEY_TA9',
    elevationM: 128,
  }),
  Object.freeze({
    nodeId: 'RUISUI_STATION',
    kind: 'DEPOT',
    depotId: 'RUISUI_STATION',
    labelZh: '瑞穗車站營業所',
    regionCorridor: 'VALLEY_TA9',
    elevationM: 112,
  }),
  Object.freeze({
    nodeId: 'YULI_ZHONGSHAN',
    kind: 'DEPOT',
    depotId: 'YULI_ZHONGSHAN',
    labelZh: '玉里中山營業所',
    regionCorridor: 'VALLEY_TA9',
    elevationM: 132,
  }),
  Object.freeze({
    nodeId: 'CHISHANG_FUXING',
    kind: 'DEPOT',
    depotId: 'CHISHANG_FUXING',
    labelZh: '池上復興營業所',
    regionCorridor: 'VALLEY_TA9',
    elevationM: 262,
  }),
  Object.freeze({
    nodeId: 'CHENGGONG_HARBOR',
    kind: 'DEPOT',
    depotId: 'CHENGGONG_HARBOR',
    labelZh: '成功漁港營業所',
    regionCorridor: 'COAST_TA11',
    elevationM: 14,
  }),
  Object.freeze({
    nodeId: 'FENGBIN_COAST_JCT',
    kind: 'COASTAL_JUNCTION',
    depotId: null,
    labelZh: '豐濱台11線／光豐路口',
    regionCorridor: 'COAST_TA11',
    elevationM: 16,
  }),
  Object.freeze({
    nodeId: 'DAGANGKOU_COAST_JCT',
    kind: 'COASTAL_JUNCTION',
    depotId: null,
    labelZh: '大港口台11線／瑞港路口',
    regionCorridor: 'COAST_TA11',
    elevationM: 12,
  }),
  Object.freeze({
    nodeId: 'NINGPU_YUCHANG_JCT',
    kind: 'COASTAL_JUNCTION',
    depotId: null,
    labelZh: '長濱寧埔台11線／玉長東口',
    regionCorridor: 'COAST_TA11',
    elevationM: 18,
  }),
]);

interface UndirectedSegmentSeed {
  readonly baseId: string;
  readonly a: LoopNetworkNodeId;
  readonly b: LoopNetworkNodeId;
  readonly highwayName: LoopNetworkEdge['highwayName'];
  readonly mountainCorridorId: MountainCrossingCorridorId | null;
  readonly distanceKm: number;
  readonly nominalSpeedKmh: number;
  readonly maxGradePct: number;
  readonly hasTunnelBore: boolean;
  readonly stormExposureFactor01: number;
}

const SEGMENT_SEEDS: readonly UndirectedSegmentSeed[] = Object.freeze([
  // 台9線縱谷主幹線
  {
    baseId: 'TA9_MEILUN_JIAN',
    a: 'HUALIEN_MEILUN',
    b: 'JIAN_ZHONGZHENG',
    highwayName: '台9線',
    mountainCorridorId: null,
    distanceKm: 7.4,
    nominalSpeedKmh: 55,
    maxGradePct: 1.8,
    hasTunnelBore: false,
    stormExposureFactor01: 0.2,
  },
  {
    baseId: 'TA9_JIAN_GUANGFU',
    a: 'JIAN_ZHONGZHENG',
    b: 'GUANGFU_SUGAR',
    highwayName: '台9線',
    mountainCorridorId: null,
    distanceKm: 39.6,
    nominalSpeedKmh: 65,
    maxGradePct: 2.5,
    hasTunnelBore: false,
    stormExposureFactor01: 0.22,
  },
  {
    baseId: 'TA9_GUANGFU_RUISUI',
    a: 'GUANGFU_SUGAR',
    b: 'RUISUI_STATION',
    highwayName: '台9線',
    mountainCorridorId: null,
    distanceKm: 20.8,
    nominalSpeedKmh: 65,
    maxGradePct: 3.1,
    hasTunnelBore: false,
    stormExposureFactor01: 0.24,
  },
  {
    baseId: 'TA9_RUISUI_YULI',
    a: 'RUISUI_STATION',
    b: 'YULI_ZHONGSHAN',
    highwayName: '台9線',
    mountainCorridorId: null,
    distanceKm: 23.4,
    nominalSpeedKmh: 65,
    maxGradePct: 3.4,
    hasTunnelBore: false,
    stormExposureFactor01: 0.24,
  },
  {
    baseId: 'TA9_YULI_CHISHANG',
    a: 'YULI_ZHONGSHAN',
    b: 'CHISHANG_FUXING',
    highwayName: '台9線',
    mountainCorridorId: null,
    distanceKm: 27.5,
    nominalSpeedKmh: 65,
    maxGradePct: 2.8,
    hasTunnelBore: false,
    stormExposureFactor01: 0.22,
  },
  // 193縣道縱谷東側平行景觀線
  {
    baseId: 'CH193_RUISUI_YULI',
    a: 'RUISUI_STATION',
    b: 'YULI_ZHONGSHAN',
    highwayName: '193縣道',
    mountainCorridorId: null,
    distanceKm: 26.2,
    nominalSpeedKmh: 50,
    maxGradePct: 4.0,
    hasTunnelBore: false,
    stormExposureFactor01: 0.28,
  },
  // 台11線花東海岸主幹線
  {
    baseId: 'TA11_JIAN_FENGBIN',
    a: 'JIAN_ZHONGZHENG',
    b: 'FENGBIN_COAST_JCT',
    highwayName: '台11線',
    mountainCorridorId: null,
    distanceKm: 48.5,
    nominalSpeedKmh: 58,
    maxGradePct: 5.2,
    hasTunnelBore: false,
    stormExposureFactor01: 0.86,
  },
  {
    baseId: 'TA11_FENGBIN_DAGANGKOU',
    a: 'FENGBIN_COAST_JCT',
    b: 'DAGANGKOU_COAST_JCT',
    highwayName: '台11線',
    mountainCorridorId: null,
    distanceKm: 16.4,
    nominalSpeedKmh: 60,
    maxGradePct: 3.5,
    hasTunnelBore: false,
    stormExposureFactor01: 0.88,
  },
  {
    baseId: 'TA11_DAGANGKOU_NINGPU',
    a: 'DAGANGKOU_COAST_JCT',
    b: 'NINGPU_YUCHANG_JCT',
    highwayName: '台11線',
    mountainCorridorId: null,
    distanceKm: 30.2,
    nominalSpeedKmh: 62,
    maxGradePct: 3.2,
    hasTunnelBore: false,
    stormExposureFactor01: 0.85,
  },
  {
    baseId: 'TA11_NINGPU_CHENGGONG',
    a: 'NINGPU_YUCHANG_JCT',
    b: 'CHENGGONG_HARBOR',
    highwayName: '台11線',
    mountainCorridorId: null,
    distanceKm: 19.8,
    nominalSpeedKmh: 60,
    maxGradePct: 2.9,
    hasTunnelBore: false,
    stormExposureFactor01: 0.82,
  },
  // 橫貫海岸山脈聯絡道 (閉合台9線 <-> 台11線環狀路網)
  {
    baseId: 'TA11A_GUANGFENG',
    a: 'GUANGFU_SUGAR',
    b: 'FENGBIN_COAST_JCT',
    highwayName: '台11甲光豐公路',
    mountainCorridorId: 'TA11A_GUANGFENG_CROSSING',
    distanceKm: TA11A_GUANGFENG_LENGTH_KM,
    nominalSpeedKmh: 38,
    maxGradePct: 8.8,
    hasTunnelBore: false,
    stormExposureFactor01: 0.78,
  },
  {
    baseId: 'HUA64_RUIGANG',
    a: 'RUISUI_STATION',
    b: 'DAGANGKOU_COAST_JCT',
    highwayName: '花64瑞港公路',
    mountainCorridorId: null,
    distanceKm: 22.5,
    nominalSpeedKmh: 36,
    maxGradePct: 7.9,
    hasTunnelBore: false,
    stormExposureFactor01: 0.74,
  },
  {
    baseId: 'TA30_YUCHANG',
    a: 'YULI_ZHONGSHAN',
    b: 'NINGPU_YUCHANG_JCT',
    highwayName: '台30線玉長公路',
    mountainCorridorId: 'TA30_YUCHANG_CROSSING',
    distanceKm: 22.4,
    nominalSpeedKmh: 48,
    maxGradePct: 8.2,
    hasTunnelBore: true,
    stormExposureFactor01: 0.34,
  },
]);

function materializeBidirectionalEdges(): readonly LoopNetworkEdge[] {
  const edges: LoopNetworkEdge[] = [];
  for (const seed of SEGMENT_SEEDS) {
    edges.push(
      Object.freeze({
        edgeId: `${seed.baseId}_FWD`,
        fromNodeId: seed.a,
        toNodeId: seed.b,
        highwayName: seed.highwayName,
        mountainCorridorId: seed.mountainCorridorId,
        distanceKm: seed.distanceKm,
        nominalSpeedKmh: seed.nominalSpeedKmh,
        maxGradePct: seed.maxGradePct,
        hasTunnelBore: seed.hasTunnelBore,
        stormExposureFactor01: seed.stormExposureFactor01,
      }),
      Object.freeze({
        edgeId: `${seed.baseId}_REV`,
        fromNodeId: seed.b,
        toNodeId: seed.a,
        highwayName: seed.highwayName,
        mountainCorridorId: seed.mountainCorridorId,
        distanceKm: seed.distanceKm,
        nominalSpeedKmh: seed.nominalSpeedKmh,
        maxGradePct: seed.maxGradePct,
        hasTunnelBore: seed.hasTunnelBore,
        stormExposureFactor01: seed.stormExposureFactor01,
      }),
    );
  }
  return Object.freeze(edges);
}

const CLOSED_LOOP_EDGES = materializeBidirectionalEdges();

export function buildClosedLoopNetworkGraph(): ClosedLoopNetworkGraph {
  return Object.freeze({
    nodes: NETWORK_NODES,
    edges: CLOSED_LOOP_EDGES,
    depotIds: EAST_TAIWAN_DEPOT_IDS,
    mountainCorridorIds: MOUNTAIN_CROSSING_CORRIDOR_IDS,
    closesTa9ToTa11Loop: true,
  });
}

export function verifyDepotReachabilityAndLoop(graph: ClosedLoopNetworkGraph): {
  readonly allSevenDepotsReachable: boolean;
  readonly reachableDepotCount: number;
  readonly hasTa9Ta30Ta11Ta11aClosedRing: boolean;
} {
  const adj = new Map<LoopNetworkNodeId, LoopNetworkNodeId[]>();
  for (const node of graph.nodes) {
    adj.set(node.nodeId, []);
  }
  for (const edge of graph.edges) {
    const list = adj.get(edge.fromNodeId);
    if (list !== undefined) {
      list.push(edge.toNodeId);
    }
  }

  const visited = new Set<LoopNetworkNodeId>();
  const queue: LoopNetworkNodeId[] = ['HUALIEN_MEILUN'];
  visited.add('HUALIEN_MEILUN');

  while (queue.length > 0) {
    const curr = queue.shift()!;
    const neighbors = adj.get(curr) ?? [];
    for (const next of neighbors) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }

  let reachableDepotCount = 0;
  for (const depotId of EAST_TAIWAN_DEPOT_IDS as readonly EastTaiwanDepotId[]) {
    if (visited.has(depotId)) {
      reachableDepotCount += 1;
    }
  }

  const ringCycle: readonly LoopNetworkNodeId[] = [
    'GUANGFU_SUGAR',
    'RUISUI_STATION',
    'YULI_ZHONGSHAN',
    'NINGPU_YUCHANG_JCT',
    'DAGANGKOU_COAST_JCT',
    'FENGBIN_COAST_JCT',
    'GUANGFU_SUGAR',
  ];

  let ringValid = true;
  for (let i = 1; i < ringCycle.length; i += 1) {
    const from = ringCycle[i - 1]!;
    const to = ringCycle[i]!;
    const exists = graph.edges.some((e) => e.fromNodeId === from && e.toNodeId === to);
    if (!exists) {
      ringValid = false;
      break;
    }
  }

  return Object.freeze({
    allSevenDepotsReachable: reachableDepotCount === EAST_TAIWAN_DEPOT_IDS.length,
    reachableDepotCount,
    hasTa9Ta30Ta11Ta11aClosedRing: ringValid,
  });
}
