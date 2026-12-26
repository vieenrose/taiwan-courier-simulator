import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  AGENT_KIND_COURIER_T2A_DRYBOX,
  AGENT_KIND_SCOOTER_125CC,
  AGENT_KIND_SEDAN,
  HEAVY_COE_RIG_COUNT,
  KMH_TO_MPS,
  M15_TRAFFIC_CONSTANTS,
  MAX_SCOOTERS,
  MAX_TRAFFIC_AGENTS,
  MAX_TRAFFIC_CARS,
  MPS_TO_KMH,
  SCOOTER_STATE_COASTAL_OVERTAKE,
  SCOOTER_STATE_CRUISE_SHOULDER,
  SCOOTER_STATE_CURB_FILTERING,
  SCOOTER_STATE_DAIZHUAN_APPROACH,
  SCOOTER_STATE_DAIZHUAN_BOX_WAIT,
  SCOOTER_STATE_DAIZHUAN_GREEN_RELEASE,
  SCOOTER_STATE_HAZARD_YIELD_TRUCK,
  SCOOTER_STATE_IDM_PLATOON,
  TURN_INTENT_LEFT_DAIZHUAN,
  TURN_INTENT_STRAIGHT,
  ZONE_COASTAL_PASSING,
  ZONE_DAIZHUAN_INTERSECTION,
  ZONE_DOUBLE_YELLOW_CREST,
  ZONE_NO_OVERTAKE_TUNNEL,
  ZONE_QILOU_ARCADE,
} from '../../src/courier/m15/m15LivingWorldContracts';
import {
  computeObbOverlap,
  createSpatialHashPool,
} from '../../src/courier/m15/m15SpatialHashPool';
import {
  type DaizhuanBoxSpec,
  type PlayerTruckTrafficState,
  type TrafficStepContext,
  canExecuteCoastalOvertake,
  computeDaizhuanSlotWorldPose,
  computeIdmAccelerationMps2,
  createTaiwanTrafficPool,
  getScooterStateLabel,
  isObbContainedInDaizhuanBox,
  packInstanceSignalAlpha,
  resetTaiwanTrafficPool,
  spawnTrafficAgent,
  stepTaiwanTrafficPool,
  unpackInstanceSignalAlpha,
  writeThinInstanceMatricesAndSignals,
} from '../../src/courier/m15/m15TaiwanScooterTrafficAi';

function makeDefaultTruck(overrides?: Partial<PlayerTruckTrafficState>): PlayerTruckTrafficState {
  return {
    active: false,
    x: 0.0,
    z: -1.8,
    headingRad: 0.0,
    speedMps: 0.0,
    halfLenM: 3.05,
    halfWidM: 1.08,
    turnSignal: 'OFF',
    hazardLightsOn: false,
    gear: 'D',
    distToDeliveryBayM: 999.0,
    ...overrides,
  };
}

function makeStepCtx(overrides?: Partial<TrafficStepContext>): TrafficStepContext {
  return {
    dtSec: 1.0 / 60.0,
    roadZoneMask: ZONE_QILOU_ARCADE,
    corridorHeadingRad: 0.0,
    mainLaneTrafficSpeedKmh: 36.0,
    clearCurbWidthM: 1.0,
    sightDistanceM: 180.0,
    daizhuanBox: null,
    playerTruck: null,
    ...overrides,
  };
}

describe('M15 TaiwanScooterTrafficAi — 待轉區, Curb Filtering, Yield & Tai-9 IDM', () => {
  it('enforces pool capacities and HEAVY_COE_RIG_COUNT === 0 immutable fleet law', () => {
    const pool = createTaiwanTrafficPool(42);
    assert.equal(pool.maxScooters, MAX_SCOOTERS);
    assert.equal(pool.maxCars, MAX_TRAFFIC_CARS);
    assert.equal(pool.maxAgents, MAX_TRAFFIC_AGENTS);
    assert.equal(pool.heavyCoeRigCount, HEAVY_COE_RIG_COUNT);
    assert.equal(HEAVY_COE_RIG_COUNT, 0);
  });

  it('caps spawned scooters at 48 and 4-wheel traffic cars/trucks at 24', () => {
    const pool = createTaiwanTrafficPool(101);
    for (let i = 0; i < MAX_SCOOTERS; i += 1) {
      const slot = spawnTrafficAgent(pool, {
        kind: AGENT_KIND_SCOOTER_125CC,
        x: -i * 4.0,
        z: -2.4,
        headingRad: 0.0,
        speedMps: 8.0,
        desiredSpeedMps: 10.0,
      });
      assert.ok(slot >= 0 && slot < MAX_SCOOTERS);
    }
    assert.equal(
      spawnTrafficAgent(pool, {
        kind: AGENT_KIND_SCOOTER_125CC,
        x: -300.0,
        z: -2.4,
        headingRad: 0.0,
        speedMps: 8.0,
        desiredSpeedMps: 10.0,
      }),
      -1,
    );

    for (let c = 0; c < MAX_TRAFFIC_CARS; c += 1) {
      const slot = spawnTrafficAgent(pool, {
        kind: c % 2 === 0 ? AGENT_KIND_SEDAN : AGENT_KIND_COURIER_T2A_DRYBOX,
        x: -c * 10.0,
        z: -1.5,
        headingRad: 0.0,
        speedMps: 11.0,
        desiredSpeedMps: 14.0,
      });
      assert.ok(slot >= MAX_SCOOTERS && slot < MAX_TRAFFIC_AGENTS);
    }
    assert.equal(
      spawnTrafficAgent(pool, {
        kind: AGENT_KIND_SEDAN,
        x: -500.0,
        z: -1.5,
        headingRad: 0.0,
        speedMps: 11.0,
        desiredSpeedMps: 14.0,
      }),
      -1,
    );
  });

  it('places all 4 staggered 待轉區 sub-slots strictly inside 4.2m x 2.6m with zero OBB overlap', () => {
    const box: DaizhuanBoxSpec = {
      active: true,
      centerX: 20.0,
      centerZ: -2.6,
      approachHeadingRad: 0.0,
      widthM: 4.2,
      depthM: 2.6,
      signalPhase: 'MAIN_GREEN',
    };

    const poses = [0, 1, 2, 3].map((slot) =>
      computeDaizhuanSlotWorldPose(box, slot, { x: 0, z: 0, releaseHeadingRad: 0 }),
    );

    for (const p of poses) {
      assert.ok(Math.abs(p.releaseHeadingRad - Math.PI * 0.5) < 1e-6);
      assert.equal(
        isObbContainedInDaizhuanBox(box, p.x, p.z, p.releaseHeadingRad, 0.92, 0.36),
        true,
      );
    }

    for (let i = 0; i < poses.length; i += 1) {
      for (let j = i + 1; j < poses.length; j += 1) {
        const ci = Math.cos(poses[i].releaseHeadingRad);
        const si = Math.sin(poses[i].releaseHeadingRad);
        const cj = Math.cos(poses[j].releaseHeadingRad);
        const sj = Math.sin(poses[j].releaseHeadingRad);
        assert.equal(
          computeObbOverlap(
            poses[i].x,
            poses[i].z,
            ci,
            si,
            0.92,
            0.36,
            poses[j].x,
            poses[j].z,
            cj,
            sj,
            0.92,
            0.36,
          ),
          false,
        );
      }
    }
  });

  it('transitions a left-turning 125cc scooter smoothly into DAIZHUAN_BOX_WAIT rotated +90 deg', () => {
    const pool = createTaiwanTrafficPool(202);
    const hash = createSpatialHashPool();
    const box: DaizhuanBoxSpec = {
      active: true,
      centerX: 0.0,
      centerZ: -2.5,
      approachHeadingRad: 0.0,
      signalPhase: 'MAIN_GREEN',
    };

    const s = spawnTrafficAgent(pool, {
      kind: AGENT_KIND_SCOOTER_125CC,
      x: -18.0,
      z: -2.5,
      headingRad: 0.0,
      speedMps: 8.5,
      desiredSpeedMps: 10.0,
      turnIntent: TURN_INTENT_LEFT_DAIZHUAN,
    });

    let sawApproach = false;
    const ctx = makeStepCtx({
      roadZoneMask: ZONE_QILOU_ARCADE | ZONE_DAIZHUAN_INTERSECTION,
      daizhuanBox: box,
    });

    for (let tick = 0; tick < 300; tick += 1) {
      stepTaiwanTrafficPool(pool, hash, ctx);
      if (pool.state[s] === SCOOTER_STATE_DAIZHUAN_APPROACH) {
        sawApproach = true;
        assert.ok(pool.accelMps2[s] >= -M15_TRAFFIC_CONSTANTS.DAIZHUAN_DECEL_MPS2 - 1e-4);
      }
    }

    assert.equal(sawApproach, true);
    assert.equal(pool.state[s], SCOOTER_STATE_DAIZHUAN_BOX_WAIT);
    assert.equal(getScooterStateLabel(pool.state[s]), 'DAIZHUAN_BOX_WAIT');
    assert.equal(pool.speedMps[s], 0.0);
    assert.ok(Math.abs(pool.headingRad[s] - Math.PI * 0.5) < 1e-4);
    assert.equal(pool.diagonalLeftCutViolations, 0);
    assert.equal(
      isObbContainedInDaizhuanBox(box, pool.posX[s], pool.posZ[s], pool.headingRad[s], 0.92, 0.36),
      true,
    );
  });

  it('queues 4 left-turning scooters into 4 non-overlapping 待轉區 slots during Phase A green', () => {
    const pool = createTaiwanTrafficPool(303);
    const hash = createSpatialHashPool();
    const box: DaizhuanBoxSpec = {
      active: true,
      centerX: 0.0,
      centerZ: -2.5,
      approachHeadingRad: 0.0,
      signalPhase: 'MAIN_GREEN',
    };

    const slots: number[] = [];
    for (let k = 0; k < 4; k += 1) {
      slots.push(
        spawnTrafficAgent(pool, {
          kind: AGENT_KIND_SCOOTER_125CC,
          x: -12.0 - k * 4.0,
          z: -2.5,
          headingRad: 0.0,
          speedMps: 8.2,
          desiredSpeedMps: 9.5,
          turnIntent: TURN_INTENT_LEFT_DAIZHUAN,
        }),
      );
    }

    const ctx = makeStepCtx({
      roadZoneMask: ZONE_DAIZHUAN_INTERSECTION,
      daizhuanBox: box,
    });
    for (let tick = 0; tick < 300; tick += 1) {
      stepTaiwanTrafficPool(pool, hash, ctx);
    }

    const claimed = new Set<number>();
    for (const idx of slots) {
      assert.equal(pool.state[idx], SCOOTER_STATE_DAIZHUAN_BOX_WAIT);
      assert.equal(pool.speedMps[idx], 0.0);
      claimed.add(pool.assignedBoxSlot[idx]);
      assert.equal(
        isObbContainedInDaizhuanBox(
          box,
          pool.posX[idx],
          pool.posZ[idx],
          pool.headingRad[idx],
          pool.halfLenM[idx],
          pool.halfWidM[idx],
        ),
        true,
      );
    }
    assert.equal(claimed.size, 4);
    assert.equal(pool.diagonalLeftCutViolations, 0);

    for (let a = 0; a < slots.length; a += 1) {
      for (let b = a + 1; b < slots.length; b += 1) {
        const i = slots[a];
        const j = slots[b];
        assert.equal(
          computeObbOverlap(
            pool.posX[i],
            pool.posZ[i],
            Math.cos(pool.headingRad[i]),
            Math.sin(pool.headingRad[i]),
            pool.halfLenM[i],
            pool.halfWidM[i],
            pool.posX[j],
            pool.posZ[j],
            Math.cos(pool.headingRad[j]),
            Math.sin(pool.headingRad[j]),
            pool.halfLenM[j],
            pool.halfWidM[j],
          ),
          false,
        );
      }
    }
  });

  it('holds queued scooters at zero velocity through MAIN_AMBER and ALL_RED phases', () => {
    const pool = createTaiwanTrafficPool(404);
    const hash = createSpatialHashPool();
    const s = spawnTrafficAgent(pool, {
      kind: AGENT_KIND_SCOOTER_125CC,
      x: -10.0,
      z: -2.5,
      headingRad: 0.0,
      speedMps: 7.5,
      desiredSpeedMps: 9.0,
      turnIntent: TURN_INTENT_LEFT_DAIZHUAN,
    });

    for (let t = 0; t < 240; t += 1) {
      stepTaiwanTrafficPool(
        pool,
        hash,
        makeStepCtx({
          roadZoneMask: ZONE_DAIZHUAN_INTERSECTION,
          daizhuanBox: {
            active: true,
            centerX: 0.0,
            centerZ: -2.5,
            approachHeadingRad: 0.0,
            signalPhase: 'MAIN_GREEN',
          },
        }),
      );
    }
    assert.equal(pool.state[s], SCOOTER_STATE_DAIZHUAN_BOX_WAIT);
    const waitX = pool.posX[s];
    const waitZ = pool.posZ[s];

    for (const phase of ['MAIN_AMBER', 'ALL_RED'] as const) {
      for (let t = 0; t < 30; t += 1) {
        stepTaiwanTrafficPool(
          pool,
          hash,
          makeStepCtx({
            roadZoneMask: ZONE_DAIZHUAN_INTERSECTION,
            daizhuanBox: {
              active: true,
              centerX: 0.0,
              centerZ: -2.5,
              approachHeadingRad: 0.0,
              signalPhase: phase,
            },
          }),
        );
      }
      assert.equal(pool.state[s], SCOOTER_STATE_DAIZHUAN_BOX_WAIT);
      assert.equal(pool.speedMps[s], 0.0);
      assert.equal(pool.posX[s], waitX);
      assert.equal(pool.posZ[s], waitZ);
    }
  });

  it('releases queued scooters orthogonally at +2.4 m/s^2 within one tick of CROSS_GREEN', () => {
    const pool = createTaiwanTrafficPool(505);
    const hash = createSpatialHashPool();
    const s = spawnTrafficAgent(pool, {
      kind: AGENT_KIND_SCOOTER_125CC,
      x: -10.0,
      z: -2.5,
      headingRad: 0.0,
      speedMps: 7.5,
      desiredSpeedMps: 10.0,
      turnIntent: TURN_INTENT_LEFT_DAIZHUAN,
    });

    for (let t = 0; t < 240; t += 1) {
      stepTaiwanTrafficPool(
        pool,
        hash,
        makeStepCtx({
          roadZoneMask: ZONE_DAIZHUAN_INTERSECTION,
          daizhuanBox: {
            active: true,
            centerX: 0.0,
            centerZ: -2.5,
            approachHeadingRad: 0.0,
            signalPhase: 'MAIN_GREEN',
          },
        }),
      );
    }
    const startX = pool.posX[s];
    const startZ = pool.posZ[s];

    // Switch to CROSS_GREEN: must release immediately (< 0.35s) along +Z (+90 deg)
    const crossCtx = makeStepCtx({
      roadZoneMask: ZONE_DAIZHUAN_INTERSECTION,
      daizhuanBox: {
        active: true,
        centerX: 0.0,
        centerZ: -2.5,
        approachHeadingRad: 0.0,
        signalPhase: 'CROSS_GREEN',
      },
    });
    stepTaiwanTrafficPool(pool, hash, crossCtx);
    assert.equal(pool.state[s], SCOOTER_STATE_DAIZHUAN_GREEN_RELEASE);
    assert.ok(
      Math.abs(pool.accelMps2[s] - M15_TRAFFIC_CONSTANTS.DAIZHUAN_RELEASE_ACCEL_MPS2) < 1e-4,
    );
    assert.equal(pool.assignedBoxSlot[s], -1);

    for (let t = 0; t < 59; t += 1) {
      stepTaiwanTrafficPool(pool, hash, crossCtx);
    }
    // Moved orthogonally along +Z with negligible X drift
    assert.ok(pool.posZ[s] - startZ > 1.1);
    assert.ok(Math.abs(pool.posX[s] - startX) < 1e-3);
  });

  it('activates low-speed right-curb filtering capped at <= 28 km/h when main lane < 15 km/h and curb >= 1.35m', () => {
    const pool = createTaiwanTrafficPool(606);
    const hash = createSpatialHashPool();
    const s = spawnTrafficAgent(pool, {
      kind: AGENT_KIND_SCOOTER_125CC,
      x: 0.0,
      z: -2.4,
      headingRad: 0.0,
      speedMps: 6.0,
      desiredSpeedMps: 14.0, // 50.4 km/h free desire
      turnIntent: TURN_INTENT_STRAIGHT,
    });

    const ctx = makeStepCtx({
      mainLaneTrafficSpeedKmh: 11.5,
      clearCurbWidthM: 1.5,
    });
    for (let t = 0; t < 120; t += 1) {
      stepTaiwanTrafficPool(pool, hash, ctx);
    }
    assert.equal(pool.state[s], SCOOTER_STATE_CURB_FILTERING);
    assert.ok(pool.speedMps[s] * MPS_TO_KMH <= 28.001);
    assert.ok(pool.speedMps[s] * MPS_TO_KMH > 26.5);
  });

  it('disallows right-curb filtering when clear curb width < 1.35m, main lane >= 15 km/h, or in tunnel', () => {
    const pool = createTaiwanTrafficPool(707);
    const hash = createSpatialHashPool();
    const s = spawnTrafficAgent(pool, {
      kind: AGENT_KIND_SCOOTER_125CC,
      x: 0.0,
      z: -2.4,
      headingRad: 0.0,
      speedMps: 6.0,
      desiredSpeedMps: 11.0,
    });

    // Narrow curb 1.20m < 1.35m
    stepTaiwanTrafficPool(
      pool,
      hash,
      makeStepCtx({ mainLaneTrafficSpeedKmh: 9.0, clearCurbWidthM: 1.2 }),
    );
    assert.notEqual(pool.state[s], SCOOTER_STATE_CURB_FILTERING);

    // Fast main lane 20 km/h >= 15 km/h
    stepTaiwanTrafficPool(
      pool,
      hash,
      makeStepCtx({ mainLaneTrafficSpeedKmh: 20.0, clearCurbWidthM: 1.8 }),
    );
    assert.notEqual(pool.state[s], SCOOTER_STATE_CURB_FILTERING);

    // Inside Caopu Tunnel
    stepTaiwanTrafficPool(
      pool,
      hash,
      makeStepCtx({
        roadZoneMask: ZONE_NO_OVERTAKE_TUNNEL,
        mainLaneTrafficSpeedKmh: 8.0,
        clearCurbWidthM: 2.0,
      }),
    );
    assert.notEqual(pool.state[s], SCOOTER_STATE_CURB_FILTERING);
  });

  it('triggers mandatory HAZARD_YIELD_TRUCK when player truck signals RIGHT', () => {
    const pool = createTaiwanTrafficPool(808);
    const hash = createSpatialHashPool();
    const s = spawnTrafficAgent(pool, {
      kind: AGENT_KIND_SCOOTER_125CC,
      x: -14.0,
      z: -2.6,
      headingRad: 0.0,
      speedMps: 7.0,
      desiredSpeedMps: 9.0,
    });

    stepTaiwanTrafficPool(
      pool,
      hash,
      makeStepCtx({
        mainLaneTrafficSpeedKmh: 8.0,
        clearCurbWidthM: 1.7,
        playerTruck: makeDefaultTruck({ active: true, x: 0.0, z: -1.8, turnSignal: 'RIGHT' }),
      }),
    );
    assert.equal(pool.state[s], SCOOTER_STATE_HAZARD_YIELD_TRUCK);
    assert.equal(pool.brakeLight[s], 1.0);
  });

  it('triggers mandatory HAZARD_YIELD_TRUCK when player truck activates hazard flashers', () => {
    const pool = createTaiwanTrafficPool(809);
    const hash = createSpatialHashPool();
    const s = spawnTrafficAgent(pool, {
      kind: AGENT_KIND_SCOOTER_125CC,
      x: -12.0,
      z: -2.6,
      headingRad: 0.0,
      speedMps: 6.5,
      desiredSpeedMps: 9.0,
    });

    stepTaiwanTrafficPool(
      pool,
      hash,
      makeStepCtx({
        playerTruck: makeDefaultTruck({ active: true, hazardLightsOn: true }),
      }),
    );
    assert.equal(pool.state[s], SCOOTER_STATE_HAZARD_YIELD_TRUCK);
  });

  it('triggers mandatory HAZARD_YIELD_TRUCK when player truck engages GEAR R', () => {
    const pool = createTaiwanTrafficPool(810);
    const hash = createSpatialHashPool();
    const s = spawnTrafficAgent(pool, {
      kind: AGENT_KIND_SCOOTER_125CC,
      x: -11.0,
      z: -2.2,
      headingRad: 0.0,
      speedMps: 5.0,
      desiredSpeedMps: 8.0,
    });

    stepTaiwanTrafficPool(
      pool,
      hash,
      makeStepCtx({
        playerTruck: makeDefaultTruck({ active: true, gear: 'R' }),
      }),
    );
    assert.equal(pool.state[s], SCOOTER_STATE_HAZARD_YIELD_TRUCK);
  });

  it('triggers mandatory HAZARD_YIELD_TRUCK when player truck is within 6.5m of a delivery bay', () => {
    const pool = createTaiwanTrafficPool(811);
    const hash = createSpatialHashPool();
    const s = spawnTrafficAgent(pool, {
      kind: AGENT_KIND_SCOOTER_125CC,
      x: -13.0,
      z: -2.5,
      headingRad: 0.0,
      speedMps: 6.0,
      desiredSpeedMps: 9.0,
    });

    stepTaiwanTrafficPool(
      pool,
      hash,
      makeStepCtx({
        playerTruck: makeDefaultTruck({ active: true, distToDeliveryBayM: 5.4 }),
      }),
    );
    assert.equal(pool.state[s], SCOOTER_STATE_HAZARD_YIELD_TRUCK);
  });

  it('arrests yielding curb scooter behind courier truck with >= 1.5m bumper-to-bumper clearance', () => {
    const pool = createTaiwanTrafficPool(812);
    const hash = createSpatialHashPool();
    const s = spawnTrafficAgent(pool, {
      kind: AGENT_KIND_SCOOTER_125CC,
      x: -15.0,
      z: -2.4,
      headingRad: 0.0,
      speedMps: 7.2,
      desiredSpeedMps: 9.5,
    });

    const truck = makeDefaultTruck({
      active: true,
      x: 0.0,
      z: -1.8,
      turnSignal: 'RIGHT',
      hazardLightsOn: true,
    });
    const ctx = makeStepCtx({
      mainLaneTrafficSpeedKmh: 9.0,
      clearCurbWidthM: 1.6,
      playerTruck: truck,
    });

    for (let t = 0; t < 210; t += 1) {
      stepTaiwanTrafficPool(pool, hash, ctx);
    }
    assert.equal(pool.state[s], SCOOTER_STATE_HAZARD_YIELD_TRUCK);
    assert.ok(pool.speedMps[s] < 0.05);
    const truckRearBumperX = truck.x - (truck.halfLenM ?? 3.05);
    const scooterFrontBumperX = pool.posX[s] + pool.halfLenM[s];
    const netClearanceM = truckRearBumperX - scooterFrontBumperX;
    assert.ok(netClearanceM >= 1.5, `Expected clearance >= 1.5m, got ${netClearanceM}`);
  });

  it('computes canonical IDM free-road acceleration and jam-gap braking accurately', () => {
    const freeScooter = computeIdmAccelerationMps2(0.0, 12.0, Number.POSITIVE_INFINITY, 0.0, true);
    const freeCar = computeIdmAccelerationMps2(0.0, 16.0, Number.POSITIVE_INFINITY, 0.0, false);
    assert.ok(Math.abs(freeScooter - 2.4) < 1e-6);
    assert.ok(Math.abs(freeCar - 1.9) < 1e-6);

    const jamBrake = computeIdmAccelerationMps2(8.0, 14.0, 2.0, 4.0, false);
    assert.ok(jamBrake < -4.0);
  });

  it('distinguishes scooter s0 = 2.5m from car s0 = 4.5m at tight standstill gaps', () => {
    // At v = 0 and netGap = 3.5m: scooter (s0=2.5 < 3.5) accelerates positively; car (s0=4.5 > 3.5) brakes negatively
    const aScooter = computeIdmAccelerationMps2(0.0, 10.0, 3.5, 0.0, true);
    const aCar = computeIdmAccelerationMps2(0.0, 10.0, 3.5, 0.0, false);
    assert.ok(aScooter > 0.5);
    assert.ok(aCar < -0.5);
  });

  it('maintains collision-free Tai-9 IDM platoon spacing behind a slower coastal truck', () => {
    const pool = createTaiwanTrafficPool(915);
    const hash = createSpatialHashPool();

    const lead = spawnTrafficAgent(pool, {
      kind: AGENT_KIND_COURIER_T2A_DRYBOX,
      x: 35.0,
      z: -1.5,
      headingRad: 0.0,
      speedMps: 9.0,
      desiredSpeedMps: 9.0,
      laneLateralOffsetM: -1.5,
    });
    const followerCar = spawnTrafficAgent(pool, {
      kind: AGENT_KIND_SEDAN,
      x: 15.0,
      z: -1.5,
      headingRad: 0.0,
      speedMps: 14.0,
      desiredSpeedMps: 16.0,
      laneLateralOffsetM: -1.5,
    });

    // Inside no-overtake zone so follower must platoon behind lead via IDM
    const ctx = makeStepCtx({ roadZoneMask: ZONE_DOUBLE_YELLOW_CREST });
    for (let t = 0; t < 360; t += 1) {
      stepTaiwanTrafficPool(pool, hash, ctx);
      const netGap =
        pool.posX[lead] - pool.halfLenM[lead] - (pool.posX[followerCar] + pool.halfLenM[followerCar]);
      assert.ok(netGap >= M15_TRAFFIC_CONSTANTS.IDM_MIN_GAP_CAR_M);
    }
    assert.equal(pool.state[followerCar], SCOOTER_STATE_IDM_PLATOON);
  });

  it('permits coastal overtaking strictly when ZONE_COASTAL_PASSING, sight >= 140m, and TTC >= 9.5s', () => {
    assert.equal(canExecuteCoastalOvertake(ZONE_COASTAL_PASSING, 140.0, 9.5), true);
    assert.equal(canExecuteCoastalOvertake(ZONE_COASTAL_PASSING, 210.0, 18.0), true);
  });

  it('blocks coastal overtaking in tunnel, on double-yellow crest, short sightline, or low opposing TTC', () => {
    assert.equal(
      canExecuteCoastalOvertake(ZONE_COASTAL_PASSING | ZONE_NO_OVERTAKE_TUNNEL, 250.0, 30.0),
      false,
    );
    assert.equal(
      canExecuteCoastalOvertake(ZONE_COASTAL_PASSING | ZONE_DOUBLE_YELLOW_CREST, 250.0, 30.0),
      false,
    );
    assert.equal(canExecuteCoastalOvertake(ZONE_COASTAL_PASSING, 139.5, 30.0), false);
    assert.equal(canExecuteCoastalOvertake(ZONE_COASTAL_PASSING, 200.0, 9.4), false);
    assert.equal(canExecuteCoastalOvertake(ZONE_QILOU_ARCADE, 200.0, 30.0), false);
  });

  it('executes COASTAL_OVERTAKE shift when clear and blocks overtaking when oncoming car TTC < 9.5s', () => {
    const pool = createTaiwanTrafficPool(1020);
    const hash = createSpatialHashPool();

    spawnTrafficAgent(pool, {
      kind: AGENT_KIND_COURIER_T2A_DRYBOX,
      x: 20.0,
      z: -1.5,
      headingRad: 0.0,
      speedMps: 8.5,
      desiredSpeedMps: 8.5,
      laneLateralOffsetM: -1.5,
    });
    const fastCar = spawnTrafficAgent(pool, {
      kind: AGENT_KIND_SEDAN,
      x: 0.0,
      z: -1.5,
      headingRad: 0.0,
      speedMps: 13.0,
      desiredSpeedMps: 17.0,
      laneLateralOffsetM: -1.5,
    });

    // Clear passing zone: enters COASTAL_OVERTAKE and shifts left (+Z)
    for (let t = 0; t < 30; t += 1) {
      stepTaiwanTrafficPool(
        pool,
        hash,
        makeStepCtx({ roadZoneMask: ZONE_COASTAL_PASSING, sightDistanceM: 200.0 }),
      );
    }
    assert.equal(pool.state[fastCar], SCOOTER_STATE_COASTAL_OVERTAKE);
    assert.ok(pool.posZ[fastCar] > -1.0);

    // Now spawn oncoming sedan in passing lane with TTC ~4.0s (< 9.5s): must abort overtake
    spawnTrafficAgent(pool, {
      kind: AGENT_KIND_SEDAN,
      x: pool.posX[fastCar] + 115.0,
      z: 1.7,
      headingRad: Math.PI,
      speedMps: 14.0,
      desiredSpeedMps: 14.0,
      laneLateralOffsetM: 1.7,
    });
    stepTaiwanTrafficPool(
      pool,
      hash,
      makeStepCtx({ roadZoneMask: ZONE_COASTAL_PASSING, sightDistanceM: 200.0 }),
    );
    assert.notEqual(pool.state[fastCar], SCOOTER_STATE_COASTAL_OVERTAKE);
  });

  it('round-trips packed RGBA signal alpha across brake intensity and left/right blinkers in [0, 1]', () => {
    for (const [brake, dir, hot] of [
      [0.0, 0, false],
      [1.0, 0, false],
      [0.5, -1, true],
      [1.0, 1, true],
      [0.0, 1, true],
    ] as const) {
      const alpha = packInstanceSignalAlpha(brake, dir, hot);
      assert.ok(alpha >= 0.0 && alpha <= 1.0);
      const decoded = unpackInstanceSignalAlpha(alpha);
      assert.ok(Math.abs(decoded.brakeIntensity - brake) < 1e-5);
      assert.equal(decoded.leftBlinkerHot, hot && dir > 0);
      assert.equal(decoded.rightBlinkerHot, hot && dir < 0);
    }
  });

  it('writes right-handed orthonormal thin-instance 4x4 matrices and per-kind filtered buffers', () => {
    const pool = createTaiwanTrafficPool(1122);
    spawnTrafficAgent(pool, {
      kind: AGENT_KIND_SCOOTER_125CC,
      x: 12.5,
      y: 0.25,
      z: -3.5,
      headingRad: Math.PI / 3,
      speedMps: 8.0,
      desiredSpeedMps: 10.0,
      tintRgb: [0.9, 0.2, 0.1],
    });
    spawnTrafficAgent(pool, {
      kind: AGENT_KIND_SEDAN,
      x: 40.0,
      y: 0.0,
      z: -1.5,
      headingRad: 0.0,
      speedMps: 12.0,
      desiredSpeedMps: 14.0,
    });

    const matrices = new Float32Array(2 * 16);
    const signals = new Float32Array(2 * 4);

    const scooterCount = writeThinInstanceMatricesAndSignals(
      pool,
      matrices,
      signals,
      AGENT_KIND_SCOOTER_125CC,
    );
    assert.equal(scooterCount, 1);
    assert.ok(Math.abs(matrices[12] - 12.5) < 1e-5);
    assert.ok(Math.abs(matrices[13] - 0.25) < 1e-5);
    assert.ok(Math.abs(matrices[14] - -3.5) < 1e-5);
    assert.equal(matrices[15], 1.0);

    // Upper 3x3 determinant === +1.0 (proper rotation, zero mesh mirror flip)
    const det = matrices[0] * (matrices[5] * matrices[10]) - matrices[8] * (matrices[5] * matrices[2]);
    assert.ok(Math.abs(det - 1.0) < 1e-5);
    assert.ok(Math.abs(signals[0] - 0.9) < 1e-5);

    const allCount = writeThinInstanceMatricesAndSignals(pool, matrices, signals);
    assert.equal(allCount, 2);
  });

  it('produces identical multi-tick trajectories after resetTaiwanTrafficPool with same seed', () => {
    const pool = createTaiwanTrafficPool(7777);
    const hash = createSpatialHashPool();

    const run = (): Float32Array => {
      resetTaiwanTrafficPool(pool, 7777);
      for (let i = 0; i < 6; i += 1) {
        spawnTrafficAgent(pool, {
          kind: i < 4 ? AGENT_KIND_SCOOTER_125CC : AGENT_KIND_SEDAN,
          x: -i * 7.0,
          z: i < 4 ? -2.4 : -1.5,
          headingRad: 0.0,
          speedMps: 7.0 + (i % 3),
          desiredSpeedMps: 10.5,
        });
      }
      const ctx = makeStepCtx({
        mainLaneTrafficSpeedKmh: 12.0,
        clearCurbWidthM: 1.45,
      });
      for (let t = 0; t < 120; t += 1) {
        stepTaiwanTrafficPool(pool, hash, ctx);
      }
      return Float32Array.from(pool.posX.subarray(0, 6));
    };

    const a = run();
    const b = run();
    assert.deepEqual(Array.from(a), Array.from(b));
    assert.equal(getScooterStateLabel(SCOOTER_STATE_CRUISE_SHOULDER), 'CRUISE_SHOULDER');
    assert.ok(KMH_TO_MPS > 0.27);
  });
});
