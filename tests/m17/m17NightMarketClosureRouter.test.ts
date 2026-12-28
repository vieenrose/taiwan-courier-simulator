// FILE: tests/m17/m17NightMarketClosureRouter.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  ACCESS_STATUS,
  ALTERNATE_PERIMETER_WAYPOINTS_XZ,
  BARRICADE_GATE_XZ,
  BARRICADE_STATE,
  NIGHT_MARKET_PARODY_FLEETS,
  NIGHT_MARKET_WEATHER,
  VEHICLE_CLASS,
  YULI_NIGHT_MARKET_CONFIG,
  createNightMarketClosureState,
  resetClosureRouterState,
  stepClosureRouter,
} from "../../src/courier/m17/m17NightMarketClosureRouter.ts";

test("1. exported const tables define 玉里忠智路 17:30–22:00 window, waypoints, and parody brands only", () => {
  assert.equal(YULI_NIGHT_MARKET_CONFIG.corridorNameZh, "花蓮縣玉里鎮忠智路夜市");
  assert.equal(YULI_NIGHT_MARKET_CONFIG.setupRampStartSec, 17 * 3600 + 30 * 60);
  assert.equal(YULI_NIGHT_MARKET_CONFIG.fullClosureStartSec, 18 * 3600);
  assert.equal(YULI_NIGHT_MARKET_CONFIG.closureEndSec, 22 * 3600);
  assert.equal(YULI_NIGHT_MARKET_CONFIG.walkSpeedLimitKmh, 12);
  assert.equal(BARRICADE_GATE_XZ.length, YULI_NIGHT_MARKET_CONFIG.barricadeGateCount * 2);
  assert.equal(
    ALTERNATE_PERIMETER_WAYPOINTS_XZ.length,
    YULI_NIGHT_MARKET_CONFIG.alternateWaypointCount * 2
  );
  assert.deepEqual(NIGHT_MARKET_PARODY_FLEETS, [
    "東榮速配",
    "東榮貨運",
    "山貓宅急送",
    "太平洋快送",
    "花東急便",
    "好鄰居智取店",
  ]);
});

test("2. non-Friday without event mode stays OPEN during 17:30–22:00 and permits trucks with zero fine", () => {
  const state = createNightMarketClosureState(2, false);
  const res = stepClosureRouter(
    1,
    19 * 3600,
    NIGHT_MARKET_WEATHER.CLEAR,
    0,
    0,
    VEHICLE_CLASS.T2B_REEFER,
    8.0,
    state
  );
  assert.equal(res.barricadeState, BARRICADE_STATE.OPEN);
  assert.equal(res.truckPerimeterExcluded, false);
  assert.equal(res.cumulativeFineNtd, 0);
  assert.equal(res.alternateRouteActive, false);
});

test("3. Friday and event mode ramp barricadeDeployment01 linearly from 17:30 to 18:00", () => {
  const fridayState = createNightMarketClosureState(5, false);
  const rStart = stepClosureRouter(
    1,
    17 * 3600 + 30 * 60,
    NIGHT_MARKET_WEATHER.CLEAR,
    60,
    0,
    VEHICLE_CLASS.T1_FLATBED,
    5,
    fridayState
  );
  assert.equal(rStart.barricadeState, BARRICADE_STATE.STALL_SETUP_RAMP);
  assert.equal(rStart.barricadeDeployment01, 0);

  const rMid = stepClosureRouter(
    1,
    17 * 3600 + 45 * 60,
    NIGHT_MARKET_WEATHER.CLEAR,
    60,
    0,
    VEHICLE_CLASS.T1_FLATBED,
    5,
    fridayState
  );
  assert.equal(rMid.barricadeState, BARRICADE_STATE.STALL_SETUP_RAMP);
  assert.ok(Math.abs(rMid.barricadeDeployment01 - 0.5) < 1e-6);

  const eventWednesdayState = createNightMarketClosureState(3, true);
  const rEvent = stepClosureRouter(
    1,
    17 * 3600 + 45 * 60,
    NIGHT_MARKET_WEATHER.CLEAR,
    60,
    0,
    VEHICLE_CLASS.T1_FLATBED,
    5,
    eventWednesdayState
  );
  assert.equal(rEvent.barricadeState, BARRICADE_STATE.STALL_SETUP_RAMP);
  assert.ok(Math.abs(rEvent.barricadeDeployment01 - 0.5) < 1e-6);
});

test("4. full closure holds from 18:00 to 21:59 and reopens to OPEN at 22:00", () => {
  const state = createNightMarketClosureState(5, false);
  const rFull = stepClosureRouter(
    1,
    18 * 3600,
    NIGHT_MARKET_WEATHER.CLEAR,
    60,
    0,
    VEHICLE_CLASS.T2A_DRYBOX,
    6,
    state
  );
  assert.equal(rFull.barricadeState, BARRICADE_STATE.FULL_CLOSURE);
  assert.equal(rFull.barricadeDeployment01, 1);

  const rAfter = stepClosureRouter(
    1,
    22 * 3600,
    NIGHT_MARKET_WEATHER.CLEAR,
    0,
    0,
    VEHICLE_CLASS.T2A_DRYBOX,
    6,
    state
  );
  assert.equal(rAfter.barricadeState, BARRICADE_STATE.OPEN);
  assert.equal(rAfter.barricadeDeployment01, 0);
});

test("5. T1/T2A/T2B trucks entering perimeter during closure trigger VIOLATION_TRUCK_PERIMETER and 1800 NTD fine", () => {
  const trucks = [
    VEHICLE_CLASS.T1_FLATBED,
    VEHICLE_CLASS.T2A_DRYBOX,
    VEHICLE_CLASS.T2B_REEFER,
  ] as const;

  for (const truckClass of trucks) {
    const state = createNightMarketClosureState(5, false);
    const res = stepClosureRouter(
      1,
      19 * 3600,
      NIGHT_MARKET_WEATHER.CLEAR,
      20,
      100,
      truckClass,
      5,
      state
    );
    assert.equal(res.accessStatus, ACCESS_STATUS.VIOLATION_TRUCK_PERIMETER);
    assert.equal(res.fineIssuedThisTickNtd, YULI_NIGHT_MARKET_CONFIG.truckPerimeterFineNtd);
    assert.equal(res.cumulativeFineNtd, 1800);
    assert.equal(res.violationCount, 1);
  }
});

test("6. fine cooldown prevents per-frame fine spamming and charges again after 30s cooldown", () => {
  const state = createNightMarketClosureState(5, false);
  const r1 = stepClosureRouter(
    1,
    19 * 3600,
    NIGHT_MARKET_WEATHER.CLEAR,
    0,
    0,
    VEHICLE_CLASS.T1_FLATBED,
    4,
    state
  );
  assert.equal(r1.fineIssuedThisTickNtd, 1800);

  const r2 = stepClosureRouter(
    5,
    19 * 3600 + 5,
    NIGHT_MARKET_WEATHER.CLEAR,
    0,
    0,
    VEHICLE_CLASS.T1_FLATBED,
    4,
    state
  );
  assert.equal(r2.fineIssuedThisTickNtd, 0);
  assert.equal(r2.cumulativeFineNtd, 1800);

  for (let i = 0; i < 3; i++) {
    stepClosureRouter(
      10,
      19 * 3600 + 15 + i * 10,
      NIGHT_MARKET_WEATHER.CLEAR,
      0,
      0,
      VEHICLE_CLASS.T1_FLATBED,
      4,
      state
    );
  }
  assert.equal(state.cumulativeFineNtd, 3600);
  assert.equal(state.violationCount, 2);
});

test("7. T0 125cc scooter in vendor-drop corridor at walk speed (<= 12 km/h) is permitted with zero fine", () => {
  const state = createNightMarketClosureState(5, false);
  const rSlow = stepClosureRouter(
    1,
    19 * 3600,
    NIGHT_MARKET_WEATHER.CLEAR,
    15,
    40,
    VEHICLE_CLASS.T0_SCOOTER_125CC,
    2.5,
    state
  );
  assert.equal(rSlow.accessStatus, ACCESS_STATUS.VENDOR_DROP_WALK_SPEED_ALLOWED);
  assert.equal(rSlow.vendorDropAllowed, true);
  assert.equal(rSlow.cumulativeFineNtd, 0);

  const rExactLimit = stepClosureRouter(
    1,
    19 * 3600 + 1,
    NIGHT_MARKET_WEATHER.CLEAR,
    15,
    42,
    VEHICLE_CLASS.T0_SCOOTER_125CC,
    12 / 3.6,
    state
  );
  assert.equal(rExactLimit.accessStatus, ACCESS_STATUS.VENDOR_DROP_WALK_SPEED_ALLOWED);
  assert.equal(rExactLimit.cumulativeFineNtd, 0);
});

test("8. T0 125cc scooter exceeding 12 km/h in vendor-drop corridor triggers VIOLATION_SCOOTER_OVERSPEED", () => {
  const state = createNightMarketClosureState(5, false);
  const res = stepClosureRouter(
    1,
    19 * 3600,
    NIGHT_MARKET_WEATHER.CLEAR,
    15,
    40,
    VEHICLE_CLASS.T0_SCOOTER_125CC,
    4.5,
    state
  );
  assert.equal(res.accessStatus, ACCESS_STATUS.VIOLATION_SCOOTER_OVERSPEED);
  assert.equal(res.vendorDropAllowed, false);
  assert.equal(res.fineIssuedThisTickNtd, YULI_NIGHT_MARKET_CONFIG.scooterOverspeedFineNtd);
  assert.equal(res.cumulativeFineNtd, 900);
});

test("9. T0 125cc scooter entering pedestrian stall core triggers VIOLATION_SCOOTER_CORE_INTRUSION even at walk speed", () => {
  const state = createNightMarketClosureState(5, false);
  const res = stepClosureRouter(
    1,
    19 * 3600,
    NIGHT_MARKET_WEATHER.CLEAR,
    0,
    20,
    VEHICLE_CLASS.T0_SCOOTER_125CC,
    2.0,
    state
  );
  assert.equal(res.accessStatus, ACCESS_STATUS.VIOLATION_SCOOTER_CORE_INTRUSION);
  assert.equal(res.fineIssuedThisTickNtd, YULI_NIGHT_MARKET_CONFIG.scooterCoreFineNtd);
  assert.equal(res.cumulativeFineNtd, 1200);
});

test("10. sustained DOWNPOUR triggers rainout cancellation, retracts barricades, and lifts truck exclusion", () => {
  const state = createNightMarketClosureState(5, false);
  stepClosureRouter(1, 18 * 3600 + 60, NIGHT_MARKET_WEATHER.CLEAR, 60, 0, VEHICLE_CLASS.T2B_REEFER, 5, state);
  assert.equal(state.barricadeDeployment01, 1);

  for (let i = 0; i < 4; i++) {
    stepClosureRouter(
      10,
      18 * 3600 + 70 + i * 10,
      NIGHT_MARKET_WEATHER.DOWNPOUR,
      0,
      0,
      VEHICLE_CLASS.T2B_REEFER,
      5,
      state
    );
  }
  assert.equal(state.stepOut.barricadeState, BARRICADE_STATE.RAINOUT_CANCELLED);
  assert.equal(state.stepOut.rainoutCancelled, true);
  assert.equal(state.stepOut.truckPerimeterExcluded, false);
  assert.equal(state.stepOut.barricadeDeployment01, 0);
  assert.equal(state.stepOut.accessStatus, ACCESS_STATUS.OPEN_ROADWAY);
});

test("11. LIGHT_RAIN and HEAVY_RAIN do not trigger rainout cancellation", () => {
  const state = createNightMarketClosureState(5, false);
  for (let i = 0; i < 10; i++) {
    stepClosureRouter(
      10,
      19 * 3600 + i * 10,
      i % 2 === 0 ? NIGHT_MARKET_WEATHER.LIGHT_RAIN : NIGHT_MARKET_WEATHER.HEAVY_RAIN,
      60,
      0,
      VEHICLE_CLASS.T1_FLATBED,
      5,
      state
    );
  }
  assert.equal(state.stepOut.barricadeState, BARRICADE_STATE.FULL_CLOSURE);
  assert.equal(state.stepOut.rainoutCancelled, false);
  assert.equal(state.stepOut.truckPerimeterExcluded, true);
});

test("12. rainout cancellation latches for the evening and clears on resetClosureRouterState", () => {
  const state = createNightMarketClosureState(5, false);
  for (let i = 0; i < 3; i++) {
    stepClosureRouter(
      10,
      18 * 3600 + i * 10,
      NIGHT_MARKET_WEATHER.DOWNPOUR,
      60,
      0,
      VEHICLE_CLASS.T1_FLATBED,
      5,
      state
    );
  }
  assert.equal(state.rainoutLatched, true);

  const afterClear = stepClosureRouter(
    5,
    19 * 3600,
    NIGHT_MARKET_WEATHER.CLEAR,
    0,
    0,
    VEHICLE_CLASS.T1_FLATBED,
    5,
    state
  );
  assert.equal(afterClear.barricadeState, BARRICADE_STATE.RAINOUT_CANCELLED);

  resetClosureRouterState(5, false, state);
  const afterReset = stepClosureRouter(
    1,
    19 * 3600,
    NIGHT_MARKET_WEATHER.CLEAR,
    60,
    0,
    VEHICLE_CLASS.T1_FLATBED,
    5,
    state
  );
  assert.equal(afterReset.barricadeState, BARRICADE_STATE.FULL_CLOSURE);
});

test("13. alternate perimeter route activates for trucks during closure and picks nearest waypoint deterministically", () => {
  const state = createNightMarketClosureState(5, false);
  const rNorth = stepClosureRouter(
    1,
    19 * 3600,
    NIGHT_MARKET_WEATHER.CLEAR,
    5,
    150,
    VEHICLE_CLASS.T2A_DRYBOX,
    8,
    state
  );
  assert.equal(rNorth.alternateRouteActive, true);
  assert.equal(rNorth.alternateRouteNameZh, YULI_NIGHT_MARKET_CONFIG.alternateRouteNameZh);
  assert.equal(rNorth.nearestDetourWaypointIndex, 4);
  assert.equal(rNorth.detourExtraDistanceM, YULI_NIGHT_MARKET_CONFIG.detourExtraDistanceM);
  assert.equal(rNorth.detourExtraEtaSec, YULI_NIGHT_MARKET_CONFIG.detourExtraEtaSec);

  const rSouth = stepClosureRouter(
    1,
    19 * 3600 + 2,
    NIGHT_MARKET_WEATHER.CLEAR,
    2,
    -160,
    VEHICLE_CLASS.T2A_DRYBOX,
    8,
    state
  );
  assert.equal(rSouth.nearestDetourWaypointIndex, 0);
});

test("14. NaN/Infinity inputs are guarded and 7-arg stepClosureRouter reuses pre-allocated stepOut (zero-GC)", () => {
  resetClosureRouterState(5, false);
  const r1 = stepClosureRouter(
    Number.NaN,
    19 * 3600,
    NIGHT_MARKET_WEATHER.CLEAR,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    VEHICLE_CLASS.T0_SCOOTER_125CC,
    Number.NaN
  );
  const r2 = stepClosureRouter(
    0.5,
    19 * 3600 + 0.5,
    NIGHT_MARKET_WEATHER.CLEAR,
    15,
    0,
    VEHICLE_CLASS.T0_SCOOTER_125CC,
    2.0
  );
  assert.equal(r1, r2);
  assert.ok(Number.isFinite(r2.barricadeDeployment01));
  assert.equal(r2.accessStatus, ACCESS_STATUS.VENDOR_DROP_WALK_SPEED_ALLOWED);
});
