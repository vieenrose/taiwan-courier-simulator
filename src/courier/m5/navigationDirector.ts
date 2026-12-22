import {
  LANDMARK_ZONE_CENTERS,
  NAV_MINIMAP_FOOTER_TOP_Y,
  NAV_OFF_ROUTE_CLEAR_M,
  NAV_OFF_ROUTE_TRIGGER_M,
  YUCHANG_TUNNEL_RULE_BANNER,
  type EastTaiwanHighwayName,
  type MinimapNormalizedPoint,
  type NavEdge,
  type NavGuidanceFrame,
  type NavManeuverKind,
  type NavOffRouteState,
  type NavRouteGraph,
  type NavWaypoint,
  type PointXZ,
} from './contracts.ts';

export type PrevOffRouteInput =
  | boolean
  | Readonly<{
      readonly isOffRoute: boolean;
      readonly recalculationCount?: number;
    }>;

interface EdgeDef {
  readonly a: string;
  readonly b: string;
  readonly highway: EastTaiwanHighwayName;
  readonly speedLimitKmh: number;
  readonly isTunnelSegment: boolean;
}

function distXZ(a: PointXZ, b: PointXZ): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

function clamp(v: number, lo: number, hi: number): number {
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

const RAW_WAYPOINTS: readonly NavWaypoint[] = [
  Object.freeze({
    id: 'HUALIEN_PORT',
    labelZh: '花蓮港碼頭',
    kind: 'landmark',
    posXZ: LANDMARK_ZONE_CENTERS.hualien_port,
    highway: '台11線',
    speedLimitKmh: 50,
    isTunnelZone: false,
    isCurbBayStop: false,
    landmarkId: 'hualien_port',
  }),
  Object.freeze({
    id: 'HUALIEN_MEILUN',
    labelZh: '花蓮美崙營業所',
    kind: 'depot',
    posXZ: Object.freeze({ x: 320, z: 360 }),
    highway: '台9線',
    speedLimitKmh: 60,
    isTunnelZone: false,
    isCurbBayStop: false,
    depotId: 'HUALIEN_MEILUN',
  }),
  Object.freeze({
    id: 'JIAN_ZHONGZHENG',
    labelZh: '吉安中正營業所',
    kind: 'depot',
    posXZ: Object.freeze({ x: 120, z: -650 }),
    highway: '台9線',
    speedLimitKmh: 60,
    isTunnelZone: false,
    isCurbBayStop: false,
    depotId: 'JIAN_ZHONGZHENG',
  }),
  Object.freeze({
    id: 'COUNTY_193_RIVERBANK',
    labelZh: '193縣道河東段',
    kind: 'corridor_anchor',
    posXZ: Object.freeze({ x: 180, z: -3800 }),
    highway: '193縣道',
    speedLimitKmh: 50,
    isTunnelZone: false,
    isCurbBayStop: false,
  }),
  Object.freeze({
    id: 'GUANGFU_JUNCTION',
    labelZh: '光復台9路口',
    kind: 'town_junction',
    posXZ: Object.freeze({ x: -110, z: -3150 }),
    highway: '台9線',
    speedLimitKmh: 60,
    isTunnelZone: false,
    isCurbBayStop: false,
  }),
  Object.freeze({
    id: 'GUANGFU_DOWNTOWN',
    labelZh: '光復市區',
    kind: 'town_junction',
    posXZ: Object.freeze({ x: 40, z: -3220 }),
    highway: '台11甲光豐公路',
    speedLimitKmh: 40,
    isTunnelZone: false,
    isCurbBayStop: false,
  }),
  Object.freeze({
    id: 'GUANGFU_CVS_BAY',
    labelZh: '光復中正超商臨停格',
    kind: 'cvs_curb_bay',
    posXZ: Object.freeze({ x: 85, z: -3260 }),
    highway: '台9線',
    speedLimitKmh: 30,
    isTunnelZone: false,
    isCurbBayStop: true,
  }),
  Object.freeze({
    id: 'GUANGFU_SUGAR',
    labelZh: '光復糖廠營業所',
    kind: 'depot',
    posXZ: Object.freeze({ x: -120, z: -3400 }),
    highway: '台9線',
    speedLimitKmh: 60,
    isTunnelZone: false,
    isCurbBayStop: false,
    depotId: 'GUANGFU_SUGAR',
  }),
  Object.freeze({
    id: 'FENGBIN_COAST',
    labelZh: '豐濱海岸',
    kind: 'corridor_anchor',
    posXZ: Object.freeze({ x: 1120, z: -3600 }),
    highway: '台11線',
    speedLimitKmh: 70,
    isTunnelZone: false,
    isCurbBayStop: false,
  }),
  Object.freeze({
    id: 'RUISUI_STATION',
    labelZh: '瑞穗車站營業所',
    kind: 'depot',
    posXZ: Object.freeze({ x: -210, z: -5200 }),
    highway: '台9線',
    speedLimitKmh: 60,
    isTunnelZone: false,
    isCurbBayStop: false,
    depotId: 'RUISUI_STATION',
  }),
  Object.freeze({
    id: 'DAGANGKOU_COAST',
    labelZh: '大港口石梯坪',
    kind: 'corridor_anchor',
    posXZ: Object.freeze({ x: 1240, z: -5350 }),
    highway: '台11線',
    speedLimitKmh: 70,
    isTunnelZone: false,
    isCurbBayStop: false,
  }),
  Object.freeze({
    id: 'YULI_ZHONGSHAN',
    labelZh: '玉里中山營業所',
    kind: 'depot',
    posXZ: Object.freeze({ x: -260, z: -6900 }),
    highway: '台9線',
    speedLimitKmh: 60,
    isTunnelZone: false,
    isCurbBayStop: false,
    depotId: 'YULI_ZHONGSHAN',
  }),
  Object.freeze({
    id: 'ANTONG_JUNCTION',
    labelZh: '安通台30路口',
    kind: 'town_junction',
    posXZ: Object.freeze({ x: -180, z: -7250 }),
    highway: '台30線玉長公路',
    speedLimitKmh: 60,
    isTunnelZone: false,
    isCurbBayStop: false,
  }),
  Object.freeze({
    id: 'YUCHANG_TUNNEL_WEST',
    labelZh: '玉長隧道西口',
    kind: 'tunnel_portal',
    posXZ: Object.freeze({ x: 260, z: -7520 }),
    highway: '台30線玉長公路',
    speedLimitKmh: 50,
    isTunnelZone: true,
    isCurbBayStop: false,
  }),
  Object.freeze({
    id: 'YUCHANG_TUNNEL',
    labelZh: '玉長隧道',
    kind: 'tunnel_interior',
    posXZ: Object.freeze({ x: 620, z: -7740 }),
    highway: '台30線玉長公路',
    speedLimitKmh: 50,
    isTunnelZone: true,
    isCurbBayStop: false,
  }),
  Object.freeze({
    id: 'YUCHANG_TUNNEL_EAST',
    labelZh: '玉長隧道東口',
    kind: 'tunnel_portal',
    posXZ: Object.freeze({ x: 980, z: -7960 }),
    highway: '台30線玉長公路',
    speedLimitKmh: 50,
    isTunnelZone: true,
    isCurbBayStop: false,
  }),
  Object.freeze({
    id: 'NINGPU_COAST_JUNCTION',
    labelZh: '寧埔台11路口',
    kind: 'town_junction',
    posXZ: Object.freeze({ x: 1360, z: -8200 }),
    highway: '台11線',
    speedLimitKmh: 70,
    isTunnelZone: false,
    isCurbBayStop: false,
  }),
  Object.freeze({
    id: 'CHISHANG_FUXING',
    labelZh: '池上復興營業所',
    kind: 'depot',
    posXZ: Object.freeze({ x: -300, z: -8320 }),
    highway: '台9線',
    speedLimitKmh: 60,
    isTunnelZone: false,
    isCurbBayStop: false,
    depotId: 'CHISHANG_FUXING',
  }),
  Object.freeze({
    id: 'CHISHANG_PADDIES',
    labelZh: '池上伯朗稻浪',
    kind: 'landmark',
    posXZ: LANDMARK_ZONE_CENTERS.chishang_paddies,
    highway: '台9線',
    speedLimitKmh: 40,
    isTunnelZone: false,
    isCurbBayStop: false,
    landmarkId: 'chishang_paddies',
  }),
  Object.freeze({
    id: 'CHENGGONG_HARBOR',
    labelZh: '成功漁港營業所',
    kind: 'depot',
    posXZ: Object.freeze({ x: 1460, z: -11080 }),
    highway: '台11線',
    speedLimitKmh: 60,
    isTunnelZone: false,
    isCurbBayStop: false,
    depotId: 'CHENGGONG_HARBOR',
  }),
  Object.freeze({
    id: 'CHENGGONG_HARBOR_PIER',
    labelZh: '成功漁港旗魚碼頭',
    kind: 'landmark',
    posXZ: LANDMARK_ZONE_CENTERS.chenggong_harbor,
    highway: '台11線',
    speedLimitKmh: 40,
    isTunnelZone: false,
    isCurbBayStop: true,
    landmarkId: 'chenggong_harbor',
  }),
];

const BIDIRECTIONAL_EDGES: readonly EdgeDef[] = [
  { a: 'HUALIEN_PORT', b: 'HUALIEN_MEILUN', highway: '台11線', speedLimitKmh: 50, isTunnelSegment: false },
  { a: 'HUALIEN_PORT', b: 'FENGBIN_COAST', highway: '台11線', speedLimitKmh: 70, isTunnelSegment: false },
  { a: 'HUALIEN_MEILUN', b: 'JIAN_ZHONGZHENG', highway: '台9線', speedLimitKmh: 60, isTunnelSegment: false },
  { a: 'JIAN_ZHONGZHENG', b: 'GUANGFU_JUNCTION', highway: '台9線', speedLimitKmh: 70, isTunnelSegment: false },
  { a: 'JIAN_ZHONGZHENG', b: 'COUNTY_193_RIVERBANK', highway: '193縣道', speedLimitKmh: 50, isTunnelSegment: false },
  { a: 'COUNTY_193_RIVERBANK', b: 'YULI_ZHONGSHAN', highway: '193縣道', speedLimitKmh: 50, isTunnelSegment: false },
  { a: 'GUANGFU_JUNCTION', b: 'GUANGFU_SUGAR', highway: '台9線', speedLimitKmh: 60, isTunnelSegment: false },
  { a: 'GUANGFU_JUNCTION', b: 'GUANGFU_DOWNTOWN', highway: '台11甲光豐公路', speedLimitKmh: 40, isTunnelSegment: false },
  { a: 'GUANGFU_DOWNTOWN', b: 'GUANGFU_CVS_BAY', highway: '台9線', speedLimitKmh: 30, isTunnelSegment: false },
  { a: 'GUANGFU_CVS_BAY', b: 'GUANGFU_SUGAR', highway: '台9線', speedLimitKmh: 40, isTunnelSegment: false },
  { a: 'GUANGFU_DOWNTOWN', b: 'FENGBIN_COAST', highway: '台11甲光豐公路', speedLimitKmh: 50, isTunnelSegment: false },
  { a: 'GUANGFU_SUGAR', b: 'RUISUI_STATION', highway: '台9線', speedLimitKmh: 70, isTunnelSegment: false },
  { a: 'FENGBIN_COAST', b: 'DAGANGKOU_COAST', highway: '台11線', speedLimitKmh: 70, isTunnelSegment: false },
  { a: 'RUISUI_STATION', b: 'DAGANGKOU_COAST', highway: '花64瑞港公路', speedLimitKmh: 50, isTunnelSegment: false },
  { a: 'RUISUI_STATION', b: 'YULI_ZHONGSHAN', highway: '台9線', speedLimitKmh: 70, isTunnelSegment: false },
  { a: 'DAGANGKOU_COAST', b: 'NINGPU_COAST_JUNCTION', highway: '台11線', speedLimitKmh: 70, isTunnelSegment: false },
  { a: 'YULI_ZHONGSHAN', b: 'ANTONG_JUNCTION', highway: '台9線', speedLimitKmh: 60, isTunnelSegment: false },
  { a: 'ANTONG_JUNCTION', b: 'CHISHANG_FUXING', highway: '台9線', speedLimitKmh: 70, isTunnelSegment: false },
  { a: 'CHISHANG_FUXING', b: 'CHISHANG_PADDIES', highway: '台9線', speedLimitKmh: 40, isTunnelSegment: false },
  { a: 'ANTONG_JUNCTION', b: 'YUCHANG_TUNNEL_WEST', highway: '台30線玉長公路', speedLimitKmh: 60, isTunnelSegment: false },
  { a: 'YUCHANG_TUNNEL_WEST', b: 'YUCHANG_TUNNEL', highway: '台30線玉長公路', speedLimitKmh: 50, isTunnelSegment: true },
  { a: 'YUCHANG_TUNNEL', b: 'YUCHANG_TUNNEL_EAST', highway: '台30線玉長公路', speedLimitKmh: 50, isTunnelSegment: true },
  { a: 'YUCHANG_TUNNEL_EAST', b: 'NINGPU_COAST_JUNCTION', highway: '台30線玉長公路', speedLimitKmh: 60, isTunnelSegment: false },
  { a: 'NINGPU_COAST_JUNCTION', b: 'CHENGGONG_HARBOR', highway: '台11線', speedLimitKmh: 70, isTunnelSegment: false },
  { a: 'CHENGGONG_HARBOR', b: 'CHENGGONG_HARBOR_PIER', highway: '台11線', speedLimitKmh: 40, isTunnelSegment: false },
];

const NODE_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  hualien_port: 'HUALIEN_PORT',
  chishang_paddies: 'CHISHANG_PADDIES',
  chenggong_harbor: 'CHENGGONG_HARBOR_PIER',
  花蓮港: 'HUALIEN_PORT',
  光復市區: 'GUANGFU_DOWNTOWN',
  光復中正門市: 'GUANGFU_CVS_BAY',
  玉長隧道: 'YUCHANG_TUNNEL',
  池上: 'CHISHANG_PADDIES',
  成功漁港: 'CHENGGONG_HARBOR_PIER',
});

export function buildEastTaiwanNavGraph(): NavRouteGraph {
  const waypointsMap: Record<string, NavWaypoint> = {};
  const waypointOrder: string[] = [];
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;

  for (const wp of RAW_WAYPOINTS) {
    waypointsMap[wp.id] = wp;
    waypointOrder.push(wp.id);
    if (wp.posXZ.x < minX) minX = wp.posXZ.x;
    if (wp.posXZ.x > maxX) maxX = wp.posXZ.x;
    if (wp.posXZ.z < minZ) minZ = wp.posXZ.z;
    if (wp.posXZ.z > maxZ) maxZ = wp.posXZ.z;
  }

  const edges: NavEdge[] = [];
  const adjacencyMutable: Record<string, NavEdge[]> = {};
  for (const id of waypointOrder) {
    adjacencyMutable[id] = [];
  }

  for (const def of BIDIRECTIONAL_EDGES) {
    const wpA = waypointsMap[def.a];
    const wpB = waypointsMap[def.b];
    if (!wpA || !wpB) {
      continue;
    }
    const distanceM = Math.round(distXZ(wpA.posXZ, wpB.posXZ) * 100) / 100;
    const forwardEdge: NavEdge = Object.freeze({
      fromId: def.a,
      toId: def.b,
      highway: def.highway,
      speedLimitKmh: def.speedLimitKmh,
      distanceM,
      isTunnelSegment: def.isTunnelSegment,
    });
    const reverseEdge: NavEdge = Object.freeze({
      fromId: def.b,
      toId: def.a,
      highway: def.highway,
      speedLimitKmh: def.speedLimitKmh,
      distanceM,
      isTunnelSegment: def.isTunnelSegment,
    });
    edges.push(forwardEdge, reverseEdge);
    adjacencyMutable[def.a]?.push(forwardEdge);
    adjacencyMutable[def.b]?.push(reverseEdge);
  }

  const adjacencyFrozen: Record<string, readonly NavEdge[]> = {};
  for (const id of waypointOrder) {
    adjacencyFrozen[id] = Object.freeze(adjacencyMutable[id] ?? []);
  }

  return Object.freeze({
    waypoints: Object.freeze(waypointsMap),
    waypointOrder: Object.freeze(waypointOrder),
    edges: Object.freeze(edges),
    adjacency: Object.freeze(adjacencyFrozen),
    bounds: Object.freeze({
      minX,
      maxX,
      minZ,
      maxZ,
    }),
  });
}

export function resolveNavStopId(graph: NavRouteGraph, rawId: string): string | null {
  if (graph.waypoints[rawId]) {
    return rawId;
  }
  const aliasTarget = NODE_ALIASES[rawId];
  if (aliasTarget && graph.waypoints[aliasTarget]) {
    return aliasTarget;
  }
  const upper = rawId.toUpperCase();
  if (graph.waypoints[upper]) {
    return upper;
  }
  return null;
}

function findNearestWaypointId(graph: NavRouteGraph, pos: PointXZ): string {
  let bestId = graph.waypointOrder[0] ?? 'HUALIEN_MEILUN';
  let bestDist = Number.POSITIVE_INFINITY;
  for (const id of graph.waypointOrder) {
    const wp = graph.waypoints[id];
    if (!wp) continue;
    const d = distXZ(pos, wp.posXZ);
    if (d < bestDist) {
      bestDist = d;
      bestId = id;
    }
  }
  return bestId;
}

function findShortestNodePath(
  graph: NavRouteGraph,
  startId: string,
  goalId: string,
): readonly string[] {
  if (startId === goalId) {
    return [startId];
  }
  const distMap: Record<string, number> = {};
  const prevMap: Record<string, string | null> = {};
  const visited: Record<string, boolean> = {};

  for (const id of graph.waypointOrder) {
    distMap[id] = Number.POSITIVE_INFINITY;
    prevMap[id] = null;
    visited[id] = false;
  }
  distMap[startId] = 0;

  for (let step = 0; step < graph.waypointOrder.length; step += 1) {
    let u: string | null = null;
    let best = Number.POSITIVE_INFINITY;
    for (const id of graph.waypointOrder) {
      if (!visited[id] && (distMap[id] ?? Number.POSITIVE_INFINITY) < best) {
        best = distMap[id] ?? Number.POSITIVE_INFINITY;
        u = id;
      }
    }
    if (u === null || u === goalId) {
      break;
    }
    visited[u] = true;
    const outgoing = graph.adjacency[u] ?? [];
    for (const edge of outgoing) {
      if (visited[edge.toId]) continue;
      const alt = (distMap[u] ?? Number.POSITIVE_INFINITY) + edge.distanceM;
      if (alt < (distMap[edge.toId] ?? Number.POSITIVE_INFINITY)) {
        distMap[edge.toId] = alt;
        prevMap[edge.toId] = u;
      }
    }
  }

  if ((distMap[goalId] ?? Number.POSITIVE_INFINITY) === Number.POSITIVE_INFINITY) {
    return [startId, goalId];
  }

  const rev: string[] = [];
  let cur: string | null = goalId;
  while (cur !== null) {
    rev.push(cur);
    cur = prevMap[cur] ?? null;
  }
  rev.reverse();
  return rev;
}

function findDirectEdge(
  graph: NavRouteGraph,
  fromId: string,
  toId: string,
): NavEdge | undefined {
  const list = graph.adjacency[fromId] ?? [];
  for (const edge of list) {
    if (edge.toId === toId) {
      return edge;
    }
  }
  return undefined;
}

export function projectWorldXZToMinimap(
  graph: NavRouteGraph,
  pos: PointXZ,
): { readonly x: number; readonly y: number } {
  const spanX = Math.max(1, graph.bounds.maxX - graph.bounds.minX);
  const spanZ = Math.max(1, graph.bounds.maxZ - graph.bounds.minZ);

  const rawNormX = 0.08 + ((pos.x - graph.bounds.minX) / spanX) * 0.84;
  const rawNormY = 0.06 + ((graph.bounds.maxZ - pos.z) / spanZ) * 0.74;

  return Object.freeze({
    x: Math.round(clamp(rawNormX, 0, 1) * 10000) / 10000,
    y: Math.round(clamp(rawNormY, 0, NAV_MINIMAP_FOOTER_TOP_Y) * 10000) / 10000,
  });
}

function computeTurnDirection(
  a: PointXZ,
  b: PointXZ,
  c: PointXZ,
): 'straight' | 'right' | 'left' {
  const v1x = b.x - a.x;
  const v1z = b.z - a.z;
  const v2x = c.x - b.x;
  const v2z = c.z - b.z;
  const len1 = Math.hypot(v1x, v1z);
  const len2 = Math.hypot(v2x, v2z);
  if (len1 < 1e-3 || len2 < 1e-3) {
    return 'straight';
  }
  const rightDot = (-v1z * v2x + v1x * v2z) / (len1 * len2);
  if (rightDot > 0.25) {
    return 'right';
  }
  if (rightDot < -0.25) {
    return 'left';
  }
  return 'straight';
}

export function computeNavigationGuidance(
  graph: NavRouteGraph,
  routeStopIds: readonly string[],
  playerPosXZ: PointXZ,
  playerSpeedKmh: number,
  prevOffRoute?: PrevOffRouteInput,
): NavGuidanceFrame {
  const normalizedStops: string[] = [];
  for (const rawStop of routeStopIds) {
    const resolved = resolveNavStopId(graph, rawStop);
    if (resolved !== null) {
      normalizedStops.push(resolved);
    }
  }

  if (normalizedStops.length === 0) {
    const fallbackId = findNearestWaypointId(graph, playerPosXZ);
    normalizedStops.push(fallbackId);
  }

  if (normalizedStops.length === 1) {
    const nearestId = findNearestWaypointId(graph, playerPosXZ);
    const onlyStop = normalizedStops[0] ?? nearestId;
    if (nearestId !== onlyStop) {
      normalizedStops.unshift(nearestId);
    }
  }

  const resolvedPathIds: string[] = [];
  for (let i = 0; i < normalizedStops.length - 1; i += 1) {
    const segStart = normalizedStops[i];
    const segGoal = normalizedStops[i + 1];
    if (!segStart || !segGoal) continue;
    const subPath = findShortestNodePath(graph, segStart, segGoal);
    for (const nodeId of subPath) {
      if (resolvedPathIds[resolvedPathIds.length - 1] !== nodeId) {
        resolvedPathIds.push(nodeId);
      }
    }
  }
  if (resolvedPathIds.length === 0 && normalizedStops[0]) {
    resolvedPathIds.push(normalizedStops[0]);
  }

  const minimapPolyline: MinimapNormalizedPoint[] = resolvedPathIds.map((nodeId) => {
    const wp = graph.waypoints[nodeId];
    const pt = projectWorldXZToMinimap(
      graph,
      wp ? wp.posXZ : playerPosXZ,
    );
    return Object.freeze({
      x: pt.x,
      y: pt.y,
      nodeId,
    });
  });
  const minimapPlayerPoint = projectWorldXZToMinimap(graph, playerPosXZ);

  if (resolvedPathIds.length === 1) {
    const singleId = resolvedPathIds[0] ?? 'HUALIEN_MEILUN';
    const wp = graph.waypoints[singleId];
    const d = wp ? distXZ(playerPosXZ, wp.posXZ) : 0;
    const prevIsOff =
      typeof prevOffRoute === 'boolean'
        ? prevOffRoute
        : (prevOffRoute?.isOffRoute ?? false);
    const prevCount =
      typeof prevOffRoute === 'object' && prevOffRoute !== null
        ? (prevOffRoute.recalculationCount ?? 0)
        : 0;
    const isOffRoute =
      d > NAV_OFF_ROUTE_TRIGGER_M
        ? true
        : d <= NAV_OFF_ROUTE_CLEAR_M
          ? false
          : prevIsOff;
    const recalculationCount = !prevIsOff && isOffRoute ? prevCount + 1 : prevCount;
    const speedLimitKmh = wp?.speedLimitKmh ?? 50;
    const effKmh = Math.max(
      12,
      Number.isFinite(playerSpeedKmh) && playerSpeedKmh > 3
        ? playerSpeedKmh
        : speedLimitKmh * 0.75,
    );
    const etaSeconds = Math.round((d / (effKmh / 3.6)) * 100) / 100;
    const tunnelRuleActive = Boolean(wp?.isTunnelZone);
    const offRouteState: NavOffRouteState = Object.freeze({
      isOffRoute,
      lateralDeviationM: Math.round(d * 100) / 100,
      recalculationCount,
    });

    return Object.freeze({
      resolvedPathIds: Object.freeze(resolvedPathIds),
      activeSegmentIndex: 0,
      activeHighway: wp?.highway ?? '台9線',
      speedLimitKmh: tunnelRuleActive ? Math.min(50, speedLimitKmh) : speedLimitKmh,
      distanceRemainingM: Math.round(d * 100) / 100,
      nextManeuverDistanceM: Math.round(d * 100) / 100,
      nextManeuverKind: d <= 10 ? 'arrive_destination' : 'continue_straight',
      nextWaypointId: singleId,
      instructionZh: wp?.isCurbBayStop
        ? '前方 150m 靠右停靠超商格'
        : '已抵達目的地停靠區',
      etaSeconds,
      tunnelRuleActive,
      tunnelRuleBannerZh: tunnelRuleActive ? YUCHANG_TUNNEL_RULE_BANNER : null,
      isOffRoute,
      lateralDeviationM: offRouteState.lateralDeviationM,
      recalculationCount,
      offRouteState,
      minimapPolyline: Object.freeze(minimapPolyline),
      minimapPlayerPoint,
      minimapFooterMarginTopY: NAV_MINIMAP_FOOTER_TOP_Y,
    });
  }

  const segLengths: number[] = [];
  let bestSegIdx = 0;
  let bestT = 0;
  let bestDist = Number.POSITIVE_INFINITY;

  for (let i = 0; i < resolvedPathIds.length - 1; i += 1) {
    const idA = resolvedPathIds[i];
    const idB = resolvedPathIds[i + 1];
    const wpA = idA ? graph.waypoints[idA] : undefined;
    const wpB = idB ? graph.waypoints[idB] : undefined;
    if (!wpA || !wpB) {
      segLengths.push(0);
      continue;
    }
    const dx = wpB.posXZ.x - wpA.posXZ.x;
    const dz = wpB.posXZ.z - wpA.posXZ.z;
    const lenSq = dx * dx + dz * dz;
    const len = Math.sqrt(lenSq);
    segLengths.push(len);

    const t =
      lenSq > 1e-6
        ? clamp(
            ((playerPosXZ.x - wpA.posXZ.x) * dx +
              (playerPosXZ.z - wpA.posXZ.z) * dz) /
              lenSq,
            0,
            1,
          )
        : 0;
    const projX = wpA.posXZ.x + t * dx;
    const projZ = wpA.posXZ.z + t * dz;
    const d = Math.hypot(playerPosXZ.x - projX, playerPosXZ.z - projZ);
    if (d < bestDist - 1e-6) {
      bestDist = d;
      bestSegIdx = i;
      bestT = t;
    }
  }

  const activeFromId = resolvedPathIds[bestSegIdx] ?? resolvedPathIds[0]!;
  const activeToId =
    resolvedPathIds[bestSegIdx + 1] ??
    resolvedPathIds[resolvedPathIds.length - 1]!;
  const activeFromWp = graph.waypoints[activeFromId]!;
  const activeToWp = graph.waypoints[activeToId]!;
  const activeEdge = findDirectEdge(graph, activeFromId, activeToId);

  const activeSegLen = segLengths[bestSegIdx] ?? distXZ(activeFromWp.posXZ, activeToWp.posXZ);
  const activeSegRemainingM = (1 - bestT) * activeSegLen;

  let downstreamM = 0;
  let downstreamEtaSeconds = 0;
  for (let k = bestSegIdx + 1; k < segLengths.length; k += 1) {
    const segLen = segLengths[k] ?? 0;
    downstreamM += segLen;
    const kFrom = resolvedPathIds[k];
    const kTo = resolvedPathIds[k + 1];
    const kEdge = kFrom && kTo ? findDirectEdge(graph, kFrom, kTo) : undefined;
    const kSpeedKmh = (kEdge?.speedLimitKmh ?? 60) * 0.85;
    downstreamEtaSeconds += segLen / (kSpeedKmh / 3.6);
  }

  const distanceRemainingM = Math.round((activeSegRemainingM + downstreamM) * 100) / 100;
  const nextManeuverDistanceM = Math.round(activeSegRemainingM * 100) / 100;

  const prevIsOffRoute =
    typeof prevOffRoute === 'boolean'
      ? prevOffRoute
      : (prevOffRoute?.isOffRoute ?? false);
  const prevRecalcCount =
    typeof prevOffRoute === 'object' && prevOffRoute !== null
      ? (prevOffRoute.recalculationCount ?? 0)
      : 0;

  let isOffRoute: boolean;
  if (bestDist > NAV_OFF_ROUTE_TRIGGER_M) {
    isOffRoute = true;
  } else if (bestDist <= NAV_OFF_ROUTE_CLEAR_M) {
    isOffRoute = false;
  } else {
    isOffRoute = prevIsOffRoute;
  }
  const recalculationCount =
    !prevIsOffRoute && isOffRoute ? prevRecalcCount + 1 : prevRecalcCount;

  const approachingTunnelPortal =
    activeToWp.isTunnelZone && activeSegRemainingM <= 400;
  const tunnelRuleActive = Boolean(
    activeEdge?.isTunnelSegment ||
      activeFromWp.isTunnelZone ||
      approachingTunnelPortal,
  );

  const activeHighway: EastTaiwanHighwayName =
    activeEdge?.highway ?? activeFromWp.highway;
  const rawSpeedLimit = activeEdge?.speedLimitKmh ?? activeFromWp.speedLimitKmh;
  const speedLimitKmh = tunnelRuleActive ? Math.min(50, rawSpeedLimit) : rawSpeedLimit;

  const activeEffSpeedKmh = Math.max(
    12,
    Number.isFinite(playerSpeedKmh) && playerSpeedKmh > 3
      ? playerSpeedKmh
      : speedLimitKmh * 0.8,
  );
  const etaSeconds =
    Math.round(
      (activeSegRemainingM / (activeEffSpeedKmh / 3.6) + downstreamEtaSeconds) *
        100,
    ) / 100;

  const nextAfterId = resolvedPathIds[bestSegIdx + 2];
  const nextAfterWp = nextAfterId ? graph.waypoints[nextAfterId] : undefined;
  const finalStopId = resolvedPathIds[resolvedPathIds.length - 1]!;
  const finalWp = graph.waypoints[finalStopId];

  let nextManeuverKind: NavManeuverKind = 'continue_straight';
  let instructionZh = activeHighway === '台9線' ? '直行台9' : `直行${activeHighway}`;

  if (distanceRemainingM <= 8) {
    nextManeuverKind = 'arrive_destination';
    instructionZh = '已抵達目的地停靠區';
  } else if (
    tunnelRuleActive ||
    activeToId === 'YUCHANG_TUNNEL_WEST' ||
    activeToId === 'YUCHANG_TUNNEL'
  ) {
    nextManeuverKind = 'enter_tunnel';
    instructionZh = '進入玉長隧道請開頭燈';
  } else if (
    activeToWp.isCurbBayStop ||
    (finalWp?.isCurbBayStop && distanceRemainingM <= 300)
  ) {
    nextManeuverKind = 'curb_stop_right';
    instructionZh = '前方 150m 靠右停靠超商格';
  } else if (
    activeToId === 'GUANGFU_DOWNTOWN' ||
    nextAfterId === 'GUANGFU_DOWNTOWN'
  ) {
    nextManeuverKind = 'turn_right';
    instructionZh = '右轉入光復市區';
  } else if (nextAfterWp) {
    const turnDir = computeTurnDirection(
      activeFromWp.posXZ,
      activeToWp.posXZ,
      nextAfterWp.posXZ,
    );
    const nextEdge = findDirectEdge(graph, activeToId, nextAfterWp.id);
    const targetHighway = nextEdge?.highway ?? nextAfterWp.highway;
    if (turnDir === 'right' || (targetHighway !== activeHighway && turnDir !== 'left')) {
      nextManeuverKind = 'turn_right';
      instructionZh = `右轉進入${targetHighway}`;
    } else if (turnDir === 'left') {
      nextManeuverKind = 'turn_left';
      instructionZh = `左轉進入${targetHighway}`;
    } else {
      nextManeuverKind = 'continue_straight';
      instructionZh = activeHighway === '台9線' ? '直行台9' : `直行${activeHighway}`;
    }
  }

  if (isOffRoute) {
    instructionZh = `偏離路線，重新規劃返回${activeHighway}`;
  }

  const lateralDeviationM = Math.round(bestDist * 100) / 100;
  const offRouteState: NavOffRouteState = Object.freeze({
    isOffRoute,
    lateralDeviationM,
    recalculationCount,
  });

  return Object.freeze({
    resolvedPathIds: Object.freeze(resolvedPathIds),
    activeSegmentIndex: bestSegIdx,
    activeHighway,
    speedLimitKmh,
    distanceRemainingM,
    nextManeuverDistanceM,
    nextManeuverKind,
    nextWaypointId: activeToId,
    instructionZh,
    etaSeconds,
    tunnelRuleActive,
    tunnelRuleBannerZh: tunnelRuleActive ? YUCHANG_TUNNEL_RULE_BANNER : null,
    isOffRoute,
    lateralDeviationM,
    recalculationCount,
    offRouteState,
    minimapPolyline: Object.freeze(minimapPolyline),
    minimapPlayerPoint,
    minimapFooterMarginTopY: NAV_MINIMAP_FOOTER_TOP_Y,
  });
}
