import {
  TRAFFIC_HIGH_BEAM_DIP_RANGE_M,
  TRAFFIC_MAX_POOL_SIZE,
  type EastTaiwanHighwayName,
  type TrafficAgentState,
  type TrafficIntersectionControl,
  type TrafficLaneDirection,
  type TrafficPoolConfig,
  type TrafficStepInput,
  type TrafficStepResult,
  type TrafficTurnIndicator,
  type TrafficYieldReason,
} from './contracts.ts';

const DEFAULT_CORRIDOR_LENGTH_M = 1200;
const DEFAULT_COASTAL_OPPOSING_SPACING_M = 26;
const DEFAULT_DESIRED_SPEED_KMH = 54;
const VEHICLE_LENGTH_M = 4.6;
const VEHICLE_WIDTH_M = 2.0;
const SOUTHBOUND_LATERAL_M = 3.6;
const NORTHBOUND_LATERAL_M = -3.6;
const SAFE_STANDSTILL_GAP_M = 5.2;
const IDM_TIME_HEADWAY_S = 1.5;
const IDM_MAX_ACCEL_MPS2 = 2.2;
const IDM_COMFORT_DECEL_MPS2 = 3.0;
const IDM_MAX_BRAKE_MPS2 = 8.5;

function clamp(v: number, lo: number, hi: number): number {
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function computeIdmAccel(
  speedMps: number,
  desiredSpeedMps: number,
  gapM: number,
  leaderSpeedMps: number,
): number {
  const v0 = Math.max(1, desiredSpeedMps);
  const v = Math.max(0, speedMps);
  const freeTerm = 1 - Math.pow(v / v0, 4);
  if (!Number.isFinite(gapM) || gapM > 220) {
    return clamp(
      IDM_MAX_ACCEL_MPS2 * freeTerm,
      -IDM_MAX_BRAKE_MPS2,
      IDM_MAX_ACCEL_MPS2,
    );
  }
  const dv = v - Math.max(0, leaderSpeedMps);
  const denom = 2 * Math.sqrt(IDM_MAX_ACCEL_MPS2 * IDM_COMFORT_DECEL_MPS2);
  const sStar =
    SAFE_STANDSTILL_GAP_M +
    Math.max(0, v * IDM_TIME_HEADWAY_S + (v * dv) / denom);
  const safeGap = Math.max(0.25, gapM);
  const interactionTerm = Math.pow(sStar / safeGap, 2);
  return clamp(
    IDM_MAX_ACCEL_MPS2 * (freeTerm - interactionTerm),
    -IDM_MAX_BRAKE_MPS2,
    IDM_MAX_ACCEL_MPS2,
  );
}

export function createTrafficPool(
  config: TrafficPoolConfig = {},
): readonly TrafficAgentState[] {
  const corridorHighway: EastTaiwanHighwayName =
    config.corridorHighway ?? '台11線';
  const corridorLengthM = Math.max(
    200,
    config.corridorLengthM ?? DEFAULT_CORRIDOR_LENGTH_M,
  );
  const desiredSpeedKmh = clamp(
    config.desiredSpeedKmh ?? DEFAULT_DESIRED_SPEED_KMH,
    20,
    90,
  );
  const desiredSpeedMps = round3(desiredSpeedKmh / 3.6);

  const requestedSouth = Math.max(0, Math.floor(config.southboundCount ?? 5));
  const requestedNorth = Math.max(0, Math.floor(config.northboundCount ?? 5));
  const southboundCount = Math.min(TRAFFIC_MAX_POOL_SIZE, requestedSouth);
  const northboundCount = Math.min(
    TRAFFIC_MAX_POOL_SIZE - southboundCount,
    requestedNorth,
  );

  const coastalSpacingM = clamp(
    config.coastalOpposingSpacingM ?? DEFAULT_COASTAL_OPPOSING_SPACING_M,
    18,
    35,
  );

  const agents: TrafficAgentState[] = [];

  const southSpacingM = Math.max(
    36,
    Math.floor(corridorLengthM / Math.max(1, southboundCount + 2)),
  );
  for (let i = 0; i < southboundCount; i += 1) {
    const splineS = round3(24 + i * southSpacingM);
    agents.push(
      Object.freeze({
        agentId: `traffic_sb_${i + 1}`,
        laneDirection: 'southbound',
        corridorHighway,
        splineS,
        lateralOffsetM: SOUTHBOUND_LATERAL_M,
        speedMps: desiredSpeedMps,
        speedKmh: round3(desiredSpeedMps * 3.6),
        desiredSpeedMps,
        accelMps2: 0,
        vehicleLengthM: VEHICLE_LENGTH_M,
        turnIndicator: 'none',
        yieldReason: 'none',
        highBeamActive: false,
        lowBeamActive: false,
        clearanceAheadM: round3(southSpacingM - VEHICLE_LENGTH_M),
      }),
    );
  }

  for (let j = 0; j < northboundCount; j += 1) {
    const splineS = round3(30 + j * coastalSpacingM);
    agents.push(
      Object.freeze({
        agentId: `traffic_nb_${j + 1}`,
        laneDirection: 'northbound',
        corridorHighway,
        splineS,
        lateralOffsetM: NORTHBOUND_LATERAL_M,
        speedMps: desiredSpeedMps,
        speedKmh: round3(desiredSpeedMps * 3.6),
        desiredSpeedMps,
        accelMps2: 0,
        vehicleLengthM: VEHICLE_LENGTH_M,
        turnIndicator: 'none',
        yieldReason: 'none',
        highBeamActive: false,
        lowBeamActive: false,
        clearanceAheadM: round3(coastalSpacingM - VEHICLE_LENGTH_M),
      }),
    );
  }

  return Object.freeze(agents);
}

interface ObstacleConstraint {
  readonly obstacleS: number;
  readonly obstacleLengthM: number;
  readonly obstacleSpeedMps: number;
  readonly reason: TrafficYieldReason;
  readonly isCurbOrHazardPlayer: boolean;
  readonly intersectionTurnIntent: 'straight' | 'left' | 'right' | undefined;
}

function evaluateIntersectionForAgent(
  laneDirection: TrafficLaneDirection,
  agentS: number,
  agentLengthM: number,
  intersections: readonly TrafficIntersectionControl[],
  opposingAgents: readonly TrafficAgentState[],
): {
  readonly stopS: number | null;
  readonly reason: TrafficYieldReason;
  readonly turnIntent: 'straight' | 'left' | 'right' | undefined;
} {
  let nearestStopDist = Number.POSITIVE_INFINITY;
  let nearestIntentDist = Number.POSITIVE_INFINITY;
  let stopS: number | null = null;
  let reason: TrafficYieldReason = 'none';
  let turnIntent: 'straight' | 'left' | 'right' | undefined;

  for (const ctrl of intersections) {
    const signedDist =
      laneDirection === 'southbound'
        ? ctrl.splineS - agentS
        : agentS - ctrl.splineS;
    if (signedDist < 0 || signedDist > ctrl.stopLineRadiusM) {
      continue;
    }

    if (signedDist < nearestIntentDist) {
      nearestIntentDist = signedDist;
      turnIntent = ctrl.turnIntent;
    }

    if (signedDist < nearestStopDist) {
      let mustYield = false;
      let localReason: TrafficYieldReason = 'none';

      if (ctrl.crosswalkOccupied) {
        mustYield = true;
        localReason = 'crosswalk_pedestrian';
      } else if (
        ctrl.signalPhase === 'red' ||
        (ctrl.signalPhase === 'amber' && signedDist > 6.5)
      ) {
        mustYield = true;
        localReason = 'red_or_amber_signal';
      } else if (ctrl.turnIntent === 'left') {
        for (const opp of opposingAgents) {
          if (Math.abs(opp.splineS - ctrl.splineS) <= 36 && opp.speedMps > 0.5) {
            mustYield = true;
            localReason = 'opposing_turn_conflict';
            break;
          }
        }
      }

      if (mustYield) {
        nearestStopDist = signedDist;
        stopS =
          laneDirection === 'southbound'
            ? ctrl.splineS + 0.5 * agentLengthM
            : ctrl.splineS - 0.5 * agentLengthM;
        reason = localReason;
      }
    }
  }

  return { stopS, reason, turnIntent };
}

function selectTurnIndicator(
  turnIntent: 'straight' | 'left' | 'right' | undefined,
  yieldReason: TrafficYieldReason,
  isCurbOrHazardPlayer: boolean,
  gapAheadM: number,
  speedMps: number,
  accelMps2: number,
): TrafficTurnIndicator {
  if (turnIntent === 'left') {
    return 'left';
  }
  if (turnIntent === 'right') {
    return 'right';
  }
  if (
    (isCurbOrHazardPlayer && gapAheadM <= 14 && speedMps <= 2.0) ||
    accelMps2 <= -4.5
  ) {
    return 'hazard';
  }
  if (
    yieldReason === 'player_ahead_or_curb_park' &&
    isCurbOrHazardPlayer &&
    gapAheadM > 14 &&
    gapAheadM <= 26
  ) {
    return 'left';
  }
  return 'none';
}

export function stepTrafficBrain(
  pool: readonly TrafficAgentState[],
  input: TrafficStepInput,
): TrafficStepResult {
  const cappedPool = pool.slice(0, TRAFFIC_MAX_POOL_SIZE);
  const dt = clamp(
    Number.isFinite(input.dtSeconds) ? input.dtSeconds : 0.05,
    0.001,
    1.0,
  );
  const corridorLengthM = Math.max(
    200,
    input.corridorLengthM ?? DEFAULT_CORRIDOR_LENGTH_M,
  );
  const playerLane: TrafficLaneDirection =
    input.playerLaneDirection ?? 'southbound';
  const playerSpeedMps = Math.max(
    0,
    Number.isFinite(input.playerSpeedMps) ? input.playerSpeedMps : 0,
  );
  const playerNextS =
    input.playerSplineS +
    (playerLane === 'southbound' ? 1 : -1) * playerSpeedMps * dt;
  const isCurbOrHazardPlayer = Boolean(
    input.playerCurbParking || input.playerHazardLights,
  );
  const intersections = input.intersections ?? [];

  const southboundInitial = cappedPool
    .filter((a) => a.laneDirection === 'southbound')
    .sort((a, b) => b.splineS - a.splineS);

  const northboundInitial = cappedPool
    .filter((a) => a.laneDirection === 'northbound')
    .sort((a, b) => a.splineS - b.splineS);

  let inferredOpposingSpacingM = DEFAULT_COASTAL_OPPOSING_SPACING_M;
  if (northboundInitial.length >= 2) {
    let sumGaps = 0;
    for (let i = 0; i < northboundInitial.length - 1; i += 1) {
      const cur = northboundInitial[i]!;
      const nxt = northboundInitial[i + 1]!;
      sumGaps += nxt.splineS - cur.splineS;
    }
    inferredOpposingSpacingM = clamp(
      sumGaps / (northboundInitial.length - 1),
      18,
      35,
    );
  }
  const northboundRingSpanM =
    Math.max(1, northboundInitial.length) * inferredOpposingSpacingM;

  const updatedById: Record<string, TrafficAgentState> = {};

  const updatedSouthbound: TrafficAgentState[] = [];
  for (let i = 0; i < southboundInitial.length; i += 1) {
    const agent = southboundInitial[i]!;
    const candidates: ObstacleConstraint[] = [];

    const prevUpdatedLeader = updatedSouthbound[updatedSouthbound.length - 1];
    if (prevUpdatedLeader && prevUpdatedLeader.splineS > agent.splineS) {
      candidates.push({
        obstacleS: prevUpdatedLeader.splineS,
        obstacleLengthM: prevUpdatedLeader.vehicleLengthM,
        obstacleSpeedMps: prevUpdatedLeader.speedMps,
        reason: 'lead_vehicle_headway',
        isCurbOrHazardPlayer: false,
        intersectionTurnIntent: undefined,
      });
    }

    if (playerLane === 'southbound' && agent.splineS <= input.playerSplineS) {
      candidates.push({
        obstacleS: Math.min(input.playerSplineS, playerNextS),
        obstacleLengthM: VEHICLE_LENGTH_M,
        obstacleSpeedMps: input.playerCurbParking ? 0 : playerSpeedMps,
        reason: 'player_ahead_or_curb_park',
        isCurbOrHazardPlayer,
        intersectionTurnIntent: undefined,
      });
    }

    const interEval = evaluateIntersectionForAgent(
      'southbound',
      agent.splineS,
      agent.vehicleLengthM,
      intersections,
      northboundInitial,
    );
    if (interEval.stopS !== null) {
      candidates.push({
        obstacleS: interEval.stopS,
        obstacleLengthM: 0,
        obstacleSpeedMps: 0,
        reason: interEval.reason,
        isCurbOrHazardPlayer: false,
        intersectionTurnIntent: interEval.turnIntent,
      });
    }

    let nearest: ObstacleConstraint | null = null;
    let nearestGapM = Number.POSITIVE_INFINITY;
    for (const c of candidates) {
      const gap =
        c.obstacleS -
        agent.splineS -
        0.5 * (c.obstacleLengthM + agent.vehicleLengthM);
      if (gap < nearestGapM) {
        nearestGapM = gap;
        nearest = c;
      }
    }

    const accelRaw =
      nearest !== null
        ? computeIdmAccel(
            agent.speedMps,
            agent.desiredSpeedMps,
            nearestGapM,
            nearest.obstacleSpeedMps,
          )
        : computeIdmAccel(
            agent.speedMps,
            agent.desiredSpeedMps,
            Number.POSITIVE_INFINITY,
            agent.desiredSpeedMps,
          );

    let nextSpeed = Math.max(0, agent.speedMps + accelRaw * dt);
    let nextS = agent.splineS + 0.5 * (agent.speedMps + nextSpeed) * dt;

    if (nearest !== null) {
      const maxAllowedS =
        nearest.obstacleS -
        0.5 * (nearest.obstacleLengthM + agent.vehicleLengthM) -
        SAFE_STANDSTILL_GAP_M;
      if (nextS > maxAllowedS) {
        nextS = maxAllowedS;
        const maxKinematicV = Math.max(0, (nextS - agent.splineS) / dt);
        nextSpeed = Math.max(
          0,
          Math.min(nextSpeed, nearest.obstacleSpeedMps, maxKinematicV),
        );
      }
    }

    if (playerLane === 'southbound' && agent.splineS > input.playerSplineS) {
      const minClearAheadOfPlayerS =
        Math.max(input.playerSplineS, playerNextS) +
        0.5 * (VEHICLE_LENGTH_M + agent.vehicleLengthM) +
        SAFE_STANDSTILL_GAP_M;
      if (nextS < minClearAheadOfPlayerS) {
        nextS = minClearAheadOfPlayerS;
        nextSpeed = Math.max(nextSpeed, playerSpeedMps);
      }
    }

    const appliedAccel = clamp(
      (nextSpeed - agent.speedMps) / dt,
      -IDM_MAX_BRAKE_MPS2,
      IDM_MAX_ACCEL_MPS2,
    );

    const clearanceAheadM =
      nearest !== null
        ? Math.max(
            SAFE_STANDSTILL_GAP_M,
            nearest.obstacleS -
              nextS -
              0.5 * (nearest.obstacleLengthM + agent.vehicleLengthM),
          )
        : corridorLengthM;

    const yieldReason: TrafficYieldReason =
      nearest !== null &&
      (nearestGapM <= 42 ||
        appliedAccel < -0.25 ||
        nextSpeed < agent.desiredSpeedMps * 0.75)
        ? nearest.reason
        : 'none';

    const turnIndicator = selectTurnIndicator(
      interEval.turnIntent,
      yieldReason,
      nearest?.isCurbOrHazardPlayer ?? false,
      clearanceAheadM,
      nextSpeed,
      appliedAccel,
    );

    const nextState: TrafficAgentState = Object.freeze({
      agentId: agent.agentId,
      laneDirection: 'southbound',
      corridorHighway: agent.corridorHighway,
      splineS: round3(nextS),
      lateralOffsetM: SOUTHBOUND_LATERAL_M,
      speedMps: round3(nextSpeed),
      speedKmh: round3(nextSpeed * 3.6),
      desiredSpeedMps: agent.desiredSpeedMps,
      accelMps2: round3(appliedAccel),
      vehicleLengthM: agent.vehicleLengthM,
      turnIndicator,
      yieldReason,
      highBeamActive: false,
      lowBeamActive: input.isNight,
      clearanceAheadM: round3(clearanceAheadM),
    });

    updatedSouthbound.push(nextState);
    updatedById[nextState.agentId] = nextState;
  }

  const updatedNorthbound: TrafficAgentState[] = [];
  for (let j = 0; j < northboundInitial.length; j += 1) {
    const agent = northboundInitial[j]!;
    const candidates: ObstacleConstraint[] = [];

    const prevUpdatedLeader = updatedNorthbound[updatedNorthbound.length - 1];
    if (prevUpdatedLeader && prevUpdatedLeader.splineS < agent.splineS) {
      candidates.push({
        obstacleS: prevUpdatedLeader.splineS,
        obstacleLengthM: prevUpdatedLeader.vehicleLengthM,
        obstacleSpeedMps: prevUpdatedLeader.speedMps,
        reason: 'lead_vehicle_headway',
        isCurbOrHazardPlayer: false,
        intersectionTurnIntent: undefined,
      });
    }

    if (playerLane === 'northbound' && agent.splineS >= input.playerSplineS) {
      candidates.push({
        obstacleS: Math.max(input.playerSplineS, playerNextS),
        obstacleLengthM: VEHICLE_LENGTH_M,
        obstacleSpeedMps: input.playerCurbParking ? 0 : playerSpeedMps,
        reason: 'player_ahead_or_curb_park',
        isCurbOrHazardPlayer,
        intersectionTurnIntent: undefined,
      });
    }

    const interEval = evaluateIntersectionForAgent(
      'northbound',
      agent.splineS,
      agent.vehicleLengthM,
      intersections,
      updatedSouthbound,
    );
    if (interEval.stopS !== null) {
      candidates.push({
        obstacleS: interEval.stopS,
        obstacleLengthM: 0,
        obstacleSpeedMps: 0,
        reason: interEval.reason,
        isCurbOrHazardPlayer: false,
        intersectionTurnIntent: interEval.turnIntent,
      });
    }

    let nearest: ObstacleConstraint | null = null;
    let nearestGapM = Number.POSITIVE_INFINITY;
    for (const c of candidates) {
      const gap =
        agent.splineS -
        c.obstacleS -
        0.5 * (c.obstacleLengthM + agent.vehicleLengthM);
      if (gap < nearestGapM) {
        nearestGapM = gap;
        nearest = c;
      }
    }

    const accelRaw =
      nearest !== null
        ? computeIdmAccel(
            agent.speedMps,
            agent.desiredSpeedMps,
            nearestGapM,
            nearest.obstacleSpeedMps,
          )
        : computeIdmAccel(
            agent.speedMps,
            agent.desiredSpeedMps,
            Number.POSITIVE_INFINITY,
            agent.desiredSpeedMps,
          );

    let nextSpeed = Math.max(0, agent.speedMps + accelRaw * dt);
    let nextS = agent.splineS - 0.5 * (agent.speedMps + nextSpeed) * dt;

    if (nearest !== null) {
      const minAllowedS =
        nearest.obstacleS +
        0.5 * (nearest.obstacleLengthM + agent.vehicleLengthM) +
        SAFE_STANDSTILL_GAP_M;
      if (nextS < minAllowedS) {
        nextS = minAllowedS;
        const maxKinematicV = Math.max(0, (agent.splineS - nextS) / dt);
        nextSpeed = Math.max(
          0,
          Math.min(nextSpeed, nearest.obstacleSpeedMps, maxKinematicV),
        );
      }
    }

    if (playerLane === 'northbound' && agent.splineS < input.playerSplineS) {
      const maxClearAheadOfPlayerS =
        Math.min(input.playerSplineS, playerNextS) -
        0.5 * (VEHICLE_LENGTH_M + agent.vehicleLengthM) -
        SAFE_STANDSTILL_GAP_M;
      if (nextS > maxClearAheadOfPlayerS) {
        nextS = maxClearAheadOfPlayerS;
        nextSpeed = Math.max(nextSpeed, playerSpeedMps);
      }
    }

    if (nearest === null && intersections.length === 0 && nextS < 0) {
      nextS += northboundRingSpanM;
    }

    const appliedAccel = clamp(
      (nextSpeed - agent.speedMps) / dt,
      -IDM_MAX_BRAKE_MPS2,
      IDM_MAX_ACCEL_MPS2,
    );

    const clearanceAheadM =
      nearest !== null
        ? Math.max(
            SAFE_STANDSTILL_GAP_M,
            nextS -
              nearest.obstacleS -
              0.5 * (nearest.obstacleLengthM + agent.vehicleLengthM),
          )
        : round3(inferredOpposingSpacingM - agent.vehicleLengthM);

    const yieldReason: TrafficYieldReason =
      nearest !== null &&
      (nearestGapM <= 42 ||
        appliedAccel < -0.25 ||
        nextSpeed < agent.desiredSpeedMps * 0.75)
        ? nearest.reason
        : 'none';

    const turnIndicator = selectTurnIndicator(
      interEval.turnIntent,
      yieldReason,
      nearest?.isCurbOrHazardPlayer ?? false,
      clearanceAheadM,
      nextSpeed,
      appliedAccel,
    );

    const nextState: TrafficAgentState = Object.freeze({
      agentId: agent.agentId,
      laneDirection: 'northbound',
      corridorHighway: agent.corridorHighway,
      splineS: round3(nextS),
      lateralOffsetM: NORTHBOUND_LATERAL_M,
      speedMps: round3(nextSpeed),
      speedKmh: round3(nextSpeed * 3.6),
      desiredSpeedMps: agent.desiredSpeedMps,
      accelMps2: round3(appliedAccel),
      vehicleLengthM: agent.vehicleLengthM,
      turnIndicator,
      yieldReason,
      highBeamActive: false,
      lowBeamActive: input.isNight,
      clearanceAheadM: round3(clearanceAheadM),
    });

    updatedNorthbound.push(nextState);
    updatedById[nextState.agentId] = nextState;
  }

  const allPreliminary: TrafficAgentState[] = cappedPool.map(
    (orig) => updatedById[orig.agentId]!,
  );

  let dippedHighBeamCount = 0;
  let yieldingAgentCount = 0;

  const finalAgents: TrafficAgentState[] = allPreliminary.map((agent) => {
    if (agent.yieldReason !== 'none') {
      yieldingAgentCount += 1;
    }
    if (!input.isNight) {
      return agent;
    }

    let mustDipHighBeam = false;
    const distToPlayerLongitudinal = Math.abs(agent.splineS - playerNextS);
    if (distToPlayerLongitudinal <= TRAFFIC_HIGH_BEAM_DIP_RANGE_M) {
      mustDipHighBeam = true;
    } else {
      for (const other of allPreliminary) {
        if (other.agentId === agent.agentId) continue;
        const forwardDist =
          agent.laneDirection === 'southbound'
            ? other.splineS - agent.splineS
            : agent.splineS - other.splineS;
        if (forwardDist >= 0 && forwardDist <= TRAFFIC_HIGH_BEAM_DIP_RANGE_M) {
          mustDipHighBeam = true;
          break;
        }
      }
    }

    if (mustDipHighBeam) {
      dippedHighBeamCount += 1;
    }

    return Object.freeze({
      agentId: agent.agentId,
      laneDirection: agent.laneDirection,
      corridorHighway: agent.corridorHighway,
      splineS: agent.splineS,
      lateralOffsetM: agent.lateralOffsetM,
      speedMps: agent.speedMps,
      speedKmh: agent.speedKmh,
      desiredSpeedMps: agent.desiredSpeedMps,
      accelMps2: agent.accelMps2,
      vehicleLengthM: agent.vehicleLengthM,
      turnIndicator: agent.turnIndicator,
      yieldReason: agent.yieldReason,
      highBeamActive: !mustDipHighBeam,
      lowBeamActive: true,
      clearanceAheadM: agent.clearanceAheadM,
    });
  });

  const playerLateralM =
    playerLane === 'southbound' ? SOUTHBOUND_LATERAL_M : NORTHBOUND_LATERAL_M;
  let minClearanceM = Number.POSITIVE_INFINITY;
  let collisionCount = 0;

  for (let i = 0; i < finalAgents.length; i += 1) {
    const a = finalAgents[i]!;
    const longGapPlayer =
      Math.abs(a.splineS - playerNextS) -
      0.5 * (a.vehicleLengthM + VEHICLE_LENGTH_M);
    const latGapPlayer =
      Math.abs(a.lateralOffsetM - playerLateralM) - VEHICLE_WIDTH_M;
    const netClearancePlayer =
      a.laneDirection === playerLane
        ? longGapPlayer
        : Math.hypot(Math.max(0, longGapPlayer), Math.max(0, latGapPlayer));

    if (netClearancePlayer < minClearanceM) {
      minClearanceM = netClearancePlayer;
    }
    if (longGapPlayer < 0 && latGapPlayer < 0) {
      collisionCount += 1;
    }

    for (let k = i + 1; k < finalAgents.length; k += 1) {
      const b = finalAgents[k]!;
      const longGap =
        Math.abs(a.splineS - b.splineS) -
        0.5 * (a.vehicleLengthM + b.vehicleLengthM);
      const latGap =
        Math.abs(a.lateralOffsetM - b.lateralOffsetM) - VEHICLE_WIDTH_M;
      const netClearance =
        a.laneDirection === b.laneDirection
          ? longGap
          : Math.hypot(Math.max(0, longGap), Math.max(0, latGap));

      if (netClearance < minClearanceM) {
        minClearanceM = netClearance;
      }
      if (longGap < 0 && latGap < 0) {
        collisionCount += 1;
      }
    }
  }

  if (!Number.isFinite(minClearanceM)) {
    minClearanceM = corridorLengthM;
  }

  const sortedNorth = finalAgents
    .filter((a) => a.laneDirection === 'northbound')
    .sort((a, b) => a.splineS - b.splineS);
  const opposingPassIntervalsM: number[] = [];
  for (let i = 0; i < sortedNorth.length - 1; i += 1) {
    const gapCenter = sortedNorth[i + 1]!.splineS - sortedNorth[i]!.splineS;
    opposingPassIntervalsM.push(round3(gapCenter));
  }
  const opposingMeanSpacingM =
    opposingPassIntervalsM.length > 0
      ? round3(
          opposingPassIntervalsM.reduce((acc, v) => acc + v, 0) /
            opposingPassIntervalsM.length,
        )
      : round3(inferredOpposingSpacingM);

  return Object.freeze({
    agents: Object.freeze(finalAgents),
    minClearanceM: round3(minClearanceM),
    collisionCount,
    opposingMeanSpacingM,
    opposingPassIntervalsM: Object.freeze(opposingPassIntervalsM),
    dippedHighBeamCount,
    yieldingAgentCount,
  });
}
