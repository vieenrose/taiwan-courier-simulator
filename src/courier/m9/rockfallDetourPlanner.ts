import {
  EAST_TAIWAN_CORRIDOR_EDGES,
  findDirectEdgeBetween,
  getNodeSpec,
  type CorridorEdgeId,
  type CorridorEdgeState,
  type CorridorGraphSnapshot,
  type CorridorHighwayId,
  type CorridorNodeId,
} from './corridorClosureGraph.ts';

export const DETOUR_PLAN_STATUSES = [
  'on_route',
  'rerouted',
  'hold_at_turnaround',
] as const;

export type DetourPlanStatus = (typeof DETOUR_PLAN_STATUSES)[number];

export interface ActiveRouteRequest {
  readonly routeId: string;
  readonly waypoints: readonly CorridorNodeId[];
  readonly currentWaypointIndex: number;
  readonly originalEtaSec: number;
  readonly originalSlaDeadlineSec: number;
  readonly currentElapsedSec: number;
}

export interface DetourPlanResult {
  readonly routeId: string;
  readonly status: DetourPlanStatus;
  readonly blockedEdgeIdsAhead: readonly CorridorEdgeId[];
  readonly splicedWaypoints: readonly CorridorNodeId[];
  readonly traversedEdgeIds: readonly CorridorEdgeId[];
  readonly primaryDetourHighway: CorridorHighwayId | null;
  readonly baselineRemainingKm: number;
  readonly revisedRemainingKm: number;
  readonly detourDistanceDeltaKm: number;
  readonly revisedTravelDurationSec: number;
  readonly revisedEtaSec: number;
  readonly slaGraceWindowSec: number;
  readonly revisedSlaDeadlineSec: number;
  readonly turnaroundNodeId: CorridorNodeId | null;
  readonly holdingBayNodeId: CorridorNodeId | null;
  readonly pdaPromptZh: string;
  readonly pdaSubPromptZh: string;
  readonly isDestinationReachable: boolean;
  readonly isHoldSafe: boolean;
}

interface ShortestPathResult {
  readonly reachable: boolean;
  readonly nodes: readonly CorridorNodeId[];
  readonly edgeIds: readonly CorridorEdgeId[];
  readonly totalDistanceKm: number;
  readonly totalDurationSec: number;
  readonly alternatingGateCount: number;
}

function normalizeZero(v: number): number {
  return v === 0 || Object.is(v, -0) ? 0 : v;
}

function computeBaselineSegmentMetrics(waypoints: readonly CorridorNodeId[]): {
  readonly distanceKm: number;
  readonly durationSec: number;
} {
  let distanceKm = 0;
  let durationSec = 0;
  for (let i = 0; i + 1 < waypoints.length; i += 1) {
    const a = waypoints[i];
    const b = waypoints[i + 1];
    if (a === undefined || b === undefined || a === b) {
      continue;
    }
    const spec = EAST_TAIWAN_CORRIDOR_EDGES.find(
      (e) => (e.from === a && e.to === b) || (e.from === b && e.to === a),
    );
    if (spec !== undefined) {
      distanceKm += spec.distanceKm;
      durationSec += (spec.distanceKm / spec.baseSpeedKmh) * 3600;
    } else {
      const path = solveShortestPathOnNominalSpecs(a, b);
      distanceKm += path.distanceKm;
      durationSec += path.durationSec;
    }
  }
  return {
    distanceKm: normalizeZero(Number(distanceKm.toFixed(2))),
    durationSec: normalizeZero(Number(durationSec.toFixed(2))),
  };
}

function solveShortestPathOnNominalSpecs(
  start: CorridorNodeId,
  goal: CorridorNodeId,
): { readonly distanceKm: number; readonly durationSec: number } {
  if (start === goal) {
    return { distanceKm: 0, durationSec: 0 };
  }
  const bestTime = new Map<CorridorNodeId, number>();
  const bestDist = new Map<CorridorNodeId, number>();
  const visited = new Set<CorridorNodeId>();
  bestTime.set(start, 0);
  bestDist.set(start, 0);

  while (true) {
    let current: CorridorNodeId | null = null;
    let currentCost = Number.POSITIVE_INFINITY;
    for (const [node, cost] of bestTime.entries()) {
      if (!visited.has(node) && (cost < currentCost || (cost === currentCost && current !== null && node < current))) {
        current = node;
        currentCost = cost;
      }
    }
    if (current === null || current === goal) {
      break;
    }
    visited.add(current);
    const curDist = bestDist.get(current) ?? 0;

    for (const spec of EAST_TAIWAN_CORRIDOR_EDGES) {
      let next: CorridorNodeId | null = null;
      if (spec.from === current) {
        next = spec.to;
      } else if (spec.to === current) {
        next = spec.from;
      }
      if (next === null || visited.has(next)) {
        continue;
      }
      const stepSec = (spec.distanceKm / spec.baseSpeedKmh) * 3600;
      const candCost = currentCost + stepSec;
      const prevCost = bestTime.get(next);
      if (prevCost === undefined || candCost < prevCost - 1e-9) {
        bestTime.set(next, candCost);
        bestDist.set(next, curDist + spec.distanceKm);
      }
    }
  }

  return {
    distanceKm: bestDist.get(goal) ?? 0,
    durationSec: bestTime.get(goal) ?? 0,
  };
}

export function solvePassableShortestPath(
  graph: CorridorGraphSnapshot,
  start: CorridorNodeId,
  goal: CorridorNodeId,
): ShortestPathResult {
  if (start === goal) {
    return {
      reachable: true,
      nodes: [start],
      edgeIds: [],
      totalDistanceKm: 0,
      totalDurationSec: 0,
      alternatingGateCount: 0,
    };
  }

  const bestTime = new Map<CorridorNodeId, number>();
  const prevNode = new Map<CorridorNodeId, CorridorNodeId>();
  const prevEdge = new Map<CorridorNodeId, CorridorEdgeState>();
  const visited = new Set<CorridorNodeId>();

  bestTime.set(start, 0);

  while (true) {
    let current: CorridorNodeId | null = null;
    let currentCost = Number.POSITIVE_INFINITY;
    for (const [node, cost] of bestTime.entries()) {
      if (visited.has(node)) {
        continue;
      }
      if (cost < currentCost || (cost === currentCost && current !== null && node < current)) {
        current = node;
        currentCost = cost;
      }
    }
    if (current === null || current === goal) {
      break;
    }
    visited.add(current);

    for (const edge of graph.edges) {
      if (!edge.passable) {
        continue;
      }
      let neighbor: CorridorNodeId | null = null;
      if (edge.spec.from === current) {
        neighbor = edge.spec.to;
      } else if (edge.spec.to === current) {
        neighbor = edge.spec.from;
      }
      if (neighbor === null || visited.has(neighbor)) {
        continue;
      }
      const candCost = currentCost + edge.traversalTimeSec;
      const existing = bestTime.get(neighbor);
      if (
        existing === undefined ||
        candCost < existing - 1e-6 ||
        (Math.abs(candCost - existing) <= 1e-6 && current < (prevNode.get(neighbor) ?? current))
      ) {
        bestTime.set(neighbor, candCost);
        prevNode.set(neighbor, current);
        prevEdge.set(neighbor, edge);
      }
    }
  }

  if (!bestTime.has(goal)) {
    return {
      reachable: false,
      nodes: [],
      edgeIds: [],
      totalDistanceKm: 0,
      totalDurationSec: 0,
      alternatingGateCount: 0,
    };
  }

  const revNodes: CorridorNodeId[] = [goal];
  const revEdges: CorridorEdgeId[] = [];
  let totalDistanceKm = 0;
  let totalDurationSec = 0;
  let alternatingGateCount = 0;
  let cursor: CorridorNodeId = goal;

  while (cursor !== start) {
    const pNode = prevNode.get(cursor);
    const pEdge = prevEdge.get(cursor);
    if (pNode === undefined || pEdge === undefined) {
      return {
        reachable: false,
        nodes: [],
        edgeIds: [],
        totalDistanceKm: 0,
        totalDurationSec: 0,
        alternatingGateCount: 0,
      };
    }
    revNodes.push(pNode);
    revEdges.push(pEdge.spec.id);
    totalDistanceKm += pEdge.spec.distanceKm;
    totalDurationSec += pEdge.traversalTimeSec;
    if (pEdge.status === 'single_lane_alternating') {
      alternatingGateCount += 1;
    }
    cursor = pNode;
  }

  revNodes.reverse();
  revEdges.reverse();

  return {
    reachable: true,
    nodes: revNodes,
    edgeIds: revEdges,
    totalDistanceKm: normalizeZero(Number(totalDistanceKm.toFixed(2))),
    totalDurationSec: normalizeZero(Number(totalDurationSec.toFixed(2))),
    alternatingGateCount,
  };
}

function findNearestReachableHoldingBay(
  graph: CorridorGraphSnapshot,
  currentNode: CorridorNodeId,
): {
  readonly holdingNodeId: CorridorNodeId;
  readonly pathNodes: readonly CorridorNodeId[];
  readonly pathEdges: readonly CorridorEdgeId[];
  readonly distanceKm: number;
  readonly durationSec: number;
} {
  const currentSpec = getNodeSpec(currentNode);
  if (currentSpec.hasHoldingBay) {
    return {
      holdingNodeId: currentNode,
      pathNodes: [currentNode],
      pathEdges: [],
      distanceKm: 0,
      durationSec: 0,
    };
  }

  let bestCandidate: {
    readonly holdingNodeId: CorridorNodeId;
    readonly pathNodes: readonly CorridorNodeId[];
    readonly pathEdges: readonly CorridorEdgeId[];
    readonly distanceKm: number;
    readonly durationSec: number;
  } | null = null;

  for (const node of graph.nodes) {
    if (!node.hasHoldingBay) {
      continue;
    }
    const path = solvePassableShortestPath(graph, currentNode, node.id);
    if (!path.reachable) {
      continue;
    }
    if (bestCandidate === null || path.totalDurationSec < bestCandidate.durationSec) {
      bestCandidate = {
        holdingNodeId: node.id,
        pathNodes: path.nodes,
        pathEdges: path.edgeIds,
        distanceKm: path.totalDistanceKm,
        durationSec: path.totalDurationSec,
      };
    }
  }

  if (bestCandidate !== null) {
    return bestCandidate;
  }

  return {
    holdingNodeId: currentNode,
    pathNodes: [currentNode],
    pathEdges: [],
    distanceKm: 0,
    durationSec: 0,
  };
}

function selectPrimaryDetourHighway(
  traversedEdgeIds: readonly CorridorEdgeId[],
  graph: CorridorGraphSnapshot,
): CorridorHighwayId | null {
  let usesT30 = false;
  let usesT9 = false;
  let usesT11a = false;
  let usesT11 = false;

  for (const id of traversedEdgeIds) {
    const edge = graph.edgeMap[id];
    if (edge.spec.highway === '台30線玉長公路') {
      usesT30 = true;
    } else if (edge.spec.highway === '台9線') {
      usesT9 = true;
    } else if (edge.spec.highway === '台11甲線光豐公路') {
      usesT11a = true;
    } else if (edge.spec.highway === '台11線') {
      usesT11 = true;
    }
  }

  if (usesT30) {
    return '台30線玉長公路';
  }
  if (usesT11a) {
    return '台11甲線光豐公路';
  }
  if (usesT9) {
    return '台9線';
  }
  if (usesT11) {
    return '台11線';
  }
  return null;
}

function buildReroutePromptZh(
  blockedEdgeIds: readonly CorridorEdgeId[],
  primaryDetourHighway: CorridorHighwayId | null,
  graph: CorridorGraphSnapshot,
  requiresTurnaround: boolean,
): { readonly mainPromptZh: string; readonly subPromptZh: string } {
  const firstBlockedId = blockedEdgeIds[0];
  const firstBlocked = firstBlockedId !== undefined ? graph.edgeMap[firstBlockedId] : undefined;
  const isRockfall = firstBlocked?.spec.hazardKind === 'mudslide_rockfall';
  const closureNoun = isRockfall ? '前方落石道路封閉' : '前方長浪越波道路封閉';

  let detourShort = '台30線';
  if (primaryDetourHighway === '台30線玉長公路') {
    detourShort = '台30線';
  } else if (primaryDetourHighway === '台9線') {
    detourShort = '台9線';
  } else if (primaryDetourHighway === '台11甲線光豐公路') {
    detourShort = '台11甲線';
  } else if (primaryDetourHighway === '台11線') {
    detourShort = '台11線';
  }

  const mainPromptZh = `${closureNoun} 請改道${detourShort}`;
  const subPromptZh = requiresTurnaround
    ? `請於鄰近迴轉點折返並切入${detourShort}替代走廊（已套用不可抗力SLA寬限）`
    : `PDA已自動重算替代航點並展延SLA寬限時窗`;

  return { mainPromptZh, subPromptZh };
}

export function planRockfallDetour(
  request: ActiveRouteRequest,
  graph: CorridorGraphSnapshot,
): DetourPlanResult {
  const safeWaypoints = request.waypoints.length > 0
    ? request.waypoints
    : (['hualien_port'] as const);
  const clampedIdx = Math.min(
    Math.max(0, Math.trunc(request.currentWaypointIndex)),
    safeWaypoints.length - 1,
  );
  const remainingPlanned = safeWaypoints.slice(clampedIdx);
  const currentNode = remainingPlanned[0] ?? 'hualien_port';
  const destinationNode = remainingPlanned[remainingPlanned.length - 1] ?? currentNode;
  const baselineMetrics = computeBaselineSegmentMetrics(remainingPlanned);
  const safeElapsed = Math.max(0, Number.isFinite(request.currentElapsedSec) ? request.currentElapsedSec : 0);

  const blockedEdgeIdsAhead: CorridorEdgeId[] = [];
  const nominalEdgeIds: CorridorEdgeId[] = [];
  let nominalTravelSec = 0;
  let nominalDistanceKm = 0;
  let nominalAlternatingCount = 0;
  let missingDirectLink = false;

  for (let i = 0; i + 1 < remainingPlanned.length; i += 1) {
    const a = remainingPlanned[i];
    const b = remainingPlanned[i + 1];
    if (a === undefined || b === undefined || a === b) {
      continue;
    }
    const edge = findDirectEdgeBetween(graph, a, b);
    if (edge === null) {
      missingDirectLink = true;
      continue;
    }
    if (!edge.passable) {
      if (!blockedEdgeIdsAhead.includes(edge.spec.id)) {
        blockedEdgeIdsAhead.push(edge.spec.id);
      }
    } else {
      nominalEdgeIds.push(edge.spec.id);
      nominalTravelSec += edge.traversalTimeSec;
      nominalDistanceKm += edge.spec.distanceKm;
      if (edge.status === 'single_lane_alternating') {
        nominalAlternatingCount += 1;
      }
    }
  }

  if (blockedEdgeIdsAhead.length === 0 && !missingDirectLink) {
    const alternatingGraceSec = nominalAlternatingCount * 240;
    const revisedEtaSec = normalizeZero(Number((safeElapsed + nominalTravelSec).toFixed(2)));
    const pdaPromptZh = nominalAlternatingCount > 0
      ? '前方單線雙向管制 請依號誌減速通行'
      : '目前走廊正常通行 請注意颱風側風與積水';
    const pdaSubPromptZh = nominalAlternatingCount > 0
      ? `途經 ${nominalAlternatingCount} 處管制哨，SLA已自動展延 ${alternatingGraceSec} 秒`
      : '維持原定配送路線';

    return {
      routeId: request.routeId,
      status: 'on_route',
      blockedEdgeIdsAhead: [],
      splicedWaypoints: [
        ...safeWaypoints.slice(0, clampedIdx),
        ...remainingPlanned,
      ],
      traversedEdgeIds: nominalEdgeIds,
      primaryDetourHighway: null,
      baselineRemainingKm: baselineMetrics.distanceKm,
      revisedRemainingKm: normalizeZero(Number(nominalDistanceKm.toFixed(2))),
      detourDistanceDeltaKm: 0,
      revisedTravelDurationSec: normalizeZero(Number(nominalTravelSec.toFixed(2))),
      revisedEtaSec,
      slaGraceWindowSec: alternatingGraceSec,
      revisedSlaDeadlineSec: request.originalSlaDeadlineSec + alternatingGraceSec,
      turnaroundNodeId: null,
      holdingBayNodeId: null,
      pdaPromptZh,
      pdaSubPromptZh,
      isDestinationReachable: true,
      isHoldSafe: true,
    };
  }

  const detourPath = solvePassableShortestPath(graph, currentNode, destinationNode);

  if (detourPath.reachable) {
    const splicedWaypoints: CorridorNodeId[] = [
      ...safeWaypoints.slice(0, clampedIdx),
      ...detourPath.nodes,
    ];
    const rawDeltaKm = Number((detourPath.totalDistanceKm - baselineMetrics.distanceKm).toFixed(2));
    const detourDistanceDeltaKm = normalizeZero(Math.max(0, rawDeltaKm));
    const primaryDetourHighway = selectPrimaryDetourHighway(detourPath.edgeIds, graph);

    const prevNodeBeforeCurrent = clampedIdx > 0 ? safeWaypoints[clampedIdx - 1] : undefined;
    const firstNextDetourNode = detourPath.nodes[1];
    const requiresTurnaround =
      (prevNodeBeforeCurrent !== undefined && firstNextDetourNode === prevNodeBeforeCurrent) ||
      (remainingPlanned[1] !== undefined && firstNextDetourNode !== undefined && firstNextDetourNode !== remainingPlanned[1]);

    const slaGraceWindowSec =
      blockedEdgeIdsAhead.length > 0
        ? Math.round(600 + detourDistanceDeltaKm * 75 + detourPath.alternatingGateCount * 240)
        : detourPath.alternatingGateCount * 240;

    const { mainPromptZh, subPromptZh } = blockedEdgeIdsAhead.length > 0
      ? buildReroutePromptZh(blockedEdgeIdsAhead, primaryDetourHighway, graph, requiresTurnaround)
      : {
          mainPromptZh: 'PDA路徑自動補齊完成 請依導航行駛',
          subPromptZh: '全線維持可通行走廊',
        };

    return {
      routeId: request.routeId,
      status: blockedEdgeIdsAhead.length > 0 ? 'rerouted' : 'on_route',
      blockedEdgeIdsAhead,
      splicedWaypoints,
      traversedEdgeIds: detourPath.edgeIds,
      primaryDetourHighway,
      baselineRemainingKm: baselineMetrics.distanceKm,
      revisedRemainingKm: detourPath.totalDistanceKm,
      detourDistanceDeltaKm,
      revisedTravelDurationSec: detourPath.totalDurationSec,
      revisedEtaSec: normalizeZero(Number((safeElapsed + detourPath.totalDurationSec).toFixed(2))),
      slaGraceWindowSec,
      revisedSlaDeadlineSec: request.originalSlaDeadlineSec + slaGraceWindowSec,
      turnaroundNodeId: requiresTurnaround ? currentNode : null,
      holdingBayNodeId: null,
      pdaPromptZh: mainPromptZh,
      pdaSubPromptZh: subPromptZh,
      isDestinationReachable: true,
      isHoldSafe: true,
    };
  }

  const holding = findNearestReachableHoldingBay(graph, currentNode);
  const holdSlaGraceSec = 1800;
  const splicedHoldWaypoints: CorridorNodeId[] = [
    ...safeWaypoints.slice(0, clampedIdx),
    ...holding.pathNodes,
  ];
  const holdNodeName = getNodeSpec(holding.holdingNodeId).nameZh;

  return {
    routeId: request.routeId,
    status: 'hold_at_turnaround',
    blockedEdgeIdsAhead,
    splicedWaypoints: splicedHoldWaypoints,
    traversedEdgeIds: holding.pathEdges,
    primaryDetourHighway: null,
    baselineRemainingKm: baselineMetrics.distanceKm,
    revisedRemainingKm: holding.distanceKm,
    detourDistanceDeltaKm: 0,
    revisedTravelDurationSec: holding.durationSec,
    revisedEtaSec: normalizeZero(Number((safeElapsed + holding.durationSec).toFixed(2))),
    slaGraceWindowSec: holdSlaGraceSec,
    revisedSlaDeadlineSec: request.originalSlaDeadlineSec + holdSlaGraceSec,
    turnaroundNodeId: currentNode,
    holdingBayNodeId: holding.holdingNodeId,
    pdaPromptZh: '前方道路雙向封閉 請於鄰近迴轉點折返待命',
    pdaSubPromptZh: `請停靠 ${holdNodeName} 避險待命區，已啟動不可抗力SLA豁免保護`,
    isDestinationReachable: false,
    isHoldSafe: true,
  };
}
