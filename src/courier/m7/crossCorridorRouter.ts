/**
 * Taiwan Courier Simulator (台灣宅配模擬器) — v1.1-dev Milestone 7
 * Multi-Hub Cross-Corridor Topological Router (`台30 玉長` / `台11甲 光豐` vs Perimeter).
 */

import {
  SAFE_PARODY_FUEL_BRAND_ID,
  SAFE_PARODY_FUEL_BRAND_LABEL_ZH,
  type ClosedLoopNetworkGraph,
  type CrossCorridorRouteOption,
  type EastTaiwanHighwayName,
  type FleetVehicleTier,
  type LoopNetworkEdge,
  type LoopNetworkNodeId,
  type MountainCrossingCorridorId,
  type RouteComparisonInput,
  type RouteComparisonQuote,
  type WeatherStormLevel,
} from './contracts.ts';
import { getVehicleTierMountainSpec } from './mountainGradePhysicsContract.ts';
import { buildClosedLoopNetworkGraph } from './mountainCorridorTopology.ts';

const EAST_OIL_FUEL_PRICE_NTD_PER_LITER = 31.2;

const TIER_MOUNTAIN_SPEED_FACTOR: Readonly<Record<FleetVehicleTier, number>> = Object.freeze({
  TIER_0_SCOOTER_125: 0.86,
  TIER_1_COMPACT_VAN: 0.96,
  TIER_2A_BOX_3T5: 0.89,
  TIER_2B_REEFER_DUAL: 0.87,
});

const WEATHER_SPEED_FACTOR: Readonly<Record<WeatherStormLevel, number>> = Object.freeze({
  CLEAR: 1.0,
  RAIN_BREEZE: 0.9,
  STORM_CROSSWIND: 0.76,
});

interface RawEdgePath {
  readonly nodes: readonly LoopNetworkNodeId[];
  readonly edges: readonly LoopNetworkEdge[];
}

function enumerateSimplePaths(
  graph: ClosedLoopNetworkGraph,
  startNode: LoopNetworkNodeId,
  goalNode: LoopNetworkNodeId,
  maxEdges: number = 9,
): readonly RawEdgePath[] {
  if (startNode === goalNode) {
    return Object.freeze([
      Object.freeze({ nodes: Object.freeze([startNode]), edges: Object.freeze([]) }),
    ]);
  }

  const adj = new Map<LoopNetworkNodeId, LoopNetworkEdge[]>();
  for (const node of graph.nodes) {
    adj.set(node.nodeId, []);
  }
  for (const edge of graph.edges) {
    const list = adj.get(edge.fromNodeId);
    if (list !== undefined) {
      list.push(edge);
    }
  }

  const found: RawEdgePath[] = [];
  const stack: Array<{
    readonly curr: LoopNetworkNodeId;
    readonly nodes: readonly LoopNetworkNodeId[];
    readonly edges: readonly LoopNetworkEdge[];
  }> = [{ curr: startNode, nodes: [startNode], edges: [] }];

  while (stack.length > 0) {
    const frame = stack.pop()!;
    if (frame.curr === goalNode) {
      found.push(
        Object.freeze({
          nodes: Object.freeze(frame.nodes.slice()),
          edges: Object.freeze(frame.edges.slice()),
        }),
      );
      continue;
    }
    if (frame.edges.length >= maxEdges) {
      continue;
    }
    const outgoing = adj.get(frame.curr) ?? [];
    for (const edge of outgoing) {
      if (!frame.nodes.includes(edge.toNodeId)) {
        stack.push({
          curr: edge.toNodeId,
          nodes: frame.nodes.concat(edge.toNodeId),
          edges: frame.edges.concat(edge),
        });
      }
    }
  }

  return Object.freeze(found);
}

function derivePrimaryCorridor(
  edges: readonly LoopNetworkEdge[],
): MountainCrossingCorridorId | null {
  for (const edge of edges) {
    if (edge.mountainCorridorId !== null) {
      return edge.mountainCorridorId;
    }
  }
  return null;
}

function uniqueHighways(edges: readonly LoopNetworkEdge[]): readonly EastTaiwanHighwayName[] {
  const seen: EastTaiwanHighwayName[] = [];
  for (const edge of edges) {
    if (!seen.includes(edge.highwayName)) {
      seen.push(edge.highwayName);
    }
  }
  return Object.freeze(seen);
}

function buildRouteLabelZh(
  highways: readonly EastTaiwanHighwayName[],
  corridorId: MountainCrossingCorridorId | null,
): string {
  if (corridorId === 'TA30_YUCHANG_CROSSING') {
    return `台30線玉長隧道越嶺捷徑（${highways.join(' → ')}）`;
  }
  if (corridorId === 'TA11A_GUANGFENG_CROSSING') {
    return `台11甲光豐公路越嶺線（${highways.join(' → ')}）`;
  }
  if (highways.includes('花64瑞港公路')) {
    return `花64瑞港峽谷聯絡線（${highways.join(' → ')}）`;
  }
  if (highways.includes('台9線') && highways.includes('台11線')) {
    return `花蓮北端環繞外環線（${highways.join(' → ')}）`;
  }
  return `幹線直達路線（${highways.join(' → ')}）`;
}

function scorePathToRouteOption(
  rawPath: RawEdgePath,
  index: number,
  vehicleTier: FleetVehicleTier,
  weather: WeatherStormLevel,
  reeferActive: boolean,
): CrossCorridorRouteOption {
  const spec = getVehicleTierMountainSpec(vehicleTier);
  const tierMountainFactor = TIER_MOUNTAIN_SPEED_FACTOR[vehicleTier];
  const weatherFactor = WEATHER_SPEED_FACTOR[weather];

  let totalDistanceKm = 0;
  let totalMinutes = 0;
  let totalLiters = 0;
  let totalBrakeWearPct = 0;
  let weightedStormExposure = 0;
  let traversesYuchangTunnel = false;
  let usesMountainShortcut = false;

  for (const edge of rawPath.edges) {
    const isSteepMountain = edge.maxGradePct >= 6.0;
    if (edge.mountainCorridorId !== null || edge.highwayName === '花64瑞港公路') {
      usesMountainShortcut = true;
    }
    if (edge.hasTunnelBore) {
      traversesYuchangTunnel = true;
    }

    const gradeSpeedPenalty = isSteepMountain ? tierMountainFactor : 1.0;
    const exposedWeatherFactor =
      weather === 'STORM_CROSSWIND' ? 1.0 - edge.stormExposureFactor01 * 0.34 : weatherFactor;

    const effectiveSpeedKmh = Math.max(
      20,
      edge.nominalSpeedKmh * gradeSpeedPenalty * exposedWeatherFactor,
    );
    const edgeHours = edge.distanceKm / effectiveSpeedKmh;
    const edgeMinutes = edgeHours * 60;

    const gradeFuelMult = 1.0 + edge.maxGradePct * spec.uphillGradeFuelFactor * 0.42;
    const edgeTractionLiters =
      (spec.flatCruiseLitersPer100Km / 100) * edge.distanceKm * gradeFuelMult;
    const edgeReeferLiters =
      spec.supportsDualZoneReefer && reeferActive
        ? spec.nominalReeferPowerKw * edgeHours * 0.34
        : 0;

    const steepWearMult = isSteepMountain ? 1.9 + (edge.maxGradePct - 6.0) * 0.38 : 0.65;
    const tunnelSmoothBonus = edge.hasTunnelBore ? 0.78 : 1.0;
    const edgeWearPct = edge.distanceKm * 0.036 * steepWearMult * tunnelSmoothBonus;

    totalDistanceKm += edge.distanceKm;
    totalMinutes += edgeMinutes;
    totalLiters += edgeTractionLiters + edgeReeferLiters;
    totalBrakeWearPct += edgeWearPct;
    weightedStormExposure += edge.distanceKm * edge.stormExposureFactor01;
  }

  const distanceKm = Math.round(totalDistanceKm * 100) / 100;
  const etaMinutes = Math.round(totalMinutes * 10) / 10;
  const fuelCostNtd = Math.round(totalLiters * EAST_OIL_FUEL_PRICE_NTD_PER_LITER);
  const brakeWearDeltaPct = Math.round(totalBrakeWearPct * 1000) / 1000;

  const baseExposure = distanceKm > 0 ? weightedStormExposure / distanceKm : 0;
  const weatherRiskAmplifier =
    weather === 'STORM_CROSSWIND' ? 1.0 : weather === 'RAIN_BREEZE' ? 0.52 : 0.18;
  const stormCrosswindRisk01 =
    Math.round(Math.min(1, baseExposure * weatherRiskAmplifier) * 1000) / 1000;

  const primaryCrossingCorridorId = derivePrimaryCorridor(rawPath.edges);
  const highwaysTraversed = uniqueHighways(rawPath.edges);
  const routeLabelZh = buildRouteLabelZh(highwaysTraversed, primaryCrossingCorridorId);

  const stormPenaltyWeight = weather === 'STORM_CROSSWIND' ? 240 : 45;
  const compositeUtilityCost =
    Math.round(
      (etaMinutes * 4.2 +
        fuelCostNtd * 0.45 +
        brakeWearDeltaPct * 22 +
        stormCrosswindRisk01 * stormPenaltyWeight) *
        100,
    ) / 100;

  const corridorTag =
    primaryCrossingCorridorId ??
    (highwaysTraversed.includes('花64瑞港公路') ? 'HUA64_RUIGANG' : 'PERIMETER_SPINE');

  return Object.freeze({
    optionId: `ROUTE_${index + 1}_${corridorTag}`,
    routeLabelZh,
    primaryCrossingCorridorId,
    nodePath: rawPath.nodes,
    highwaysTraversed,
    distanceKm,
    etaMinutes,
    fuelCostNtd,
    fuelStationBrandId: SAFE_PARODY_FUEL_BRAND_ID,
    brakeWearDeltaPct,
    stormCrosswindRisk01,
    usesMountainShortcut,
    traversesYuchangTunnel,
    compositeUtilityCost,
  });
}

function buildRecommendationZh(
  best: CrossCorridorRouteOption,
  weather: WeatherStormLevel,
  savedKm: number,
  savedMin: number,
): string {
  const savingsClause =
    savedKm > 0 && savedMin > 0 ? `較外環繞行節省 ${savedKm} km 與 ${savedMin} 分鐘，` : '';
  const fuelClause = `預估於${SAFE_PARODY_FUEL_BRAND_LABEL_ZH}補給油資約 NT$ ${best.fuelCostNtd}。`;

  if (best.primaryCrossingCorridorId === 'TA30_YUCHANG_CROSSING') {
    const stormNote =
      weather === 'STORM_CROSSWIND'
        ? '颱風強側風期間玉長隧道長孔道可避開海岸山脈稜線強陣風；'
        : '';
    return `建議採行台30線玉長公路越嶺捷徑，${savingsClause}${stormNote}進入 2,660 公尺玉長隧道前 150 公尺請開頭燈、維持限速 50 km/h 並禁止變換車道。${fuelClause}`;
  }

  if (best.primaryCrossingCorridorId === 'TA11A_GUANGFENG_CROSSING') {
    return `建議採行台11甲光豐公路（19.2 km 越嶺線），${savingsClause}連續髮夾彎最大坡度近 9%，下坡請切換 D1／D2／L 低速檔啟動引擎煞車以防煞車熱衰退。${fuelClause}`;
  }

  if (weather === 'STORM_CROSSWIND') {
    return `強風豪雨警戒期間建議優先行駛低側風風險幹線（${best.highwaysTraversed.join(' → ')}），避開高暴露海岸髮夾彎路段，預估車程 ${best.etaMinutes} 分鐘。${fuelClause}`;
  }

  return `建議行駛${best.routeLabelZh}，總里程 ${best.distanceKm} km、預估車程 ${best.etaMinutes} 分鐘。${fuelClause}`;
}

export function compareCrossCorridorRoutes(
  input: RouteComparisonInput,
): RouteComparisonQuote {
  const graph = buildClosedLoopNetworkGraph();
  const weather = input.weather ?? 'CLEAR';
  const reeferActive = input.reeferActive ?? input.vehicleTier === 'TIER_2B_REEFER_DUAL';

  const rawPaths = enumerateSimplePaths(graph, input.originDepotId, input.destinationDepotId);

  const evaluated = rawPaths.map((path, idx) =>
    scorePathToRouteOption(path, idx, input.vehicleTier, weather, reeferActive),
  );

  const sorted = evaluated.slice().sort((a, b) => {
    if (a.compositeUtilityCost !== b.compositeUtilityCost) {
      return a.compositeUtilityCost - b.compositeUtilityCost;
    }
    return a.distanceKm - b.distanceKm;
  });

  const bestNonShortcut = sorted.find((opt) => !opt.usesMountainShortcut) ?? null;

  const selected: CrossCorridorRouteOption[] = [];
  const seenSignatures = new Set<string>();
  for (const opt of sorted) {
    const sig = `${opt.primaryCrossingCorridorId ?? 'NONE'}::${opt.highwaysTraversed.join('+')}`;
    if (!seenSignatures.has(sig)) {
      seenSignatures.add(sig);
      selected.push(opt);
    }
    if (selected.length >= 5) {
      break;
    }
  }

  if (bestNonShortcut !== null && !selected.some((opt) => !opt.usesMountainShortcut)) {
    selected.push(bestNonShortcut);
  }

  const recommendedOption = selected[0]!;
  const perimeterBaseline = bestNonShortcut ?? selected[selected.length - 1]!;

  const shortcutDistanceSavedKm =
    recommendedOption.usesMountainShortcut &&
    perimeterBaseline.distanceKm > recommendedOption.distanceKm
      ? Math.round((perimeterBaseline.distanceKm - recommendedOption.distanceKm) * 100) / 100
      : 0;

  const shortcutEtaSavedMinutes =
    recommendedOption.usesMountainShortcut &&
    perimeterBaseline.etaMinutes > recommendedOption.etaMinutes
      ? Math.round((perimeterBaseline.etaMinutes - recommendedOption.etaMinutes) * 10) / 10
      : 0;

  const recommendationZh = buildRecommendationZh(
    recommendedOption,
    weather,
    shortcutDistanceSavedKm,
    shortcutEtaSavedMinutes,
  );

  return Object.freeze({
    originDepotId: input.originDepotId,
    destinationDepotId: input.destinationDepotId,
    vehicleTier: input.vehicleTier,
    weather,
    recommendedOption,
    options: Object.freeze(selected),
    shortcutDistanceSavedKm,
    shortcutEtaSavedMinutes,
    recommendationZh,
  });
}
