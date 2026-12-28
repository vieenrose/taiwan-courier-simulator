// FILE: src/courier/m17/m17NightMarketClosureRouter.ts
// M17: 玉里忠智路夜市 17:30–22:00 週五／活動管制與繞道路由器（純 TypeScript、零 GC 熱路徑）

export const BARRICADE_STATE = {
  OPEN: 0,
  STALL_SETUP_RAMP: 1,
  FULL_CLOSURE: 2,
  RAINOUT_CANCELLED: 3,
} as const;

export type BarricadeStateId = (typeof BARRICADE_STATE)[keyof typeof BARRICADE_STATE];

export const NIGHT_MARKET_WEATHER = {
  CLEAR: 0,
  LIGHT_RAIN: 1,
  HEAVY_RAIN: 2,
  DOWNPOUR: 3,
} as const;

export type NightMarketWeatherKind = (typeof NIGHT_MARKET_WEATHER)[keyof typeof NIGHT_MARKET_WEATHER];

export const VEHICLE_CLASS = {
  T0_SCOOTER_125CC: 0,
  T1_FLATBED: 1,
  T2A_DRYBOX: 2,
  T2B_REEFER: 3,
} as const;

export type VehicleClassId = (typeof VEHICLE_CLASS)[keyof typeof VEHICLE_CLASS];

export const ACCESS_STATUS = {
  OPEN_ROADWAY: 0,
  DETOUR_PERIMETER_RECOMMENDED: 1,
  VENDOR_DROP_WALK_SPEED_ALLOWED: 2,
  VIOLATION_TRUCK_PERIMETER: 3,
  VIOLATION_SCOOTER_OVERSPEED: 4,
  VIOLATION_SCOOTER_CORE_INTRUSION: 5,
} as const;

export type AccessStatusId = (typeof ACCESS_STATUS)[keyof typeof ACCESS_STATUS];

export const YULI_NIGHT_MARKET_CONFIG = {
  corridorNameZh: "花蓮縣玉里鎮忠智路夜市",
  alternateRouteNameZh: "玉里外環替代路線（中山路二段→民權街→光復路）",
  fridayDayOfWeek: 5,
  setupRampStartSec: 17 * 3600 + 30 * 60, // 17:30 (63000)
  fullClosureStartSec: 18 * 3600,         // 18:00 (64800)
  closureEndSec: 22 * 3600,               // 22:00 (79200)
  walkSpeedLimitKmh: 12,
  walkSpeedLimitMps: 12 / 3.6,            // 3.3333333... m/s
  truckPerimeterFineNtd: 1800,
  scooterOverspeedFineNtd: 900,
  scooterCoreFineNtd: 1200,
  fineCooldownSec: 30,
  rainoutTriggerSec: 30,
  rainoutRetractRatePerSec: 0.2,
  maxDtSec: 10,
  detourExtraDistanceM: 680,
  detourExtraEtaSec: 115,
  barricadeGateCount: 4,
  alternateWaypointCount: 5,
} as const;

export const MARKET_CORE_BOUNDS = {
  minX: -18,
  maxX: 18,
  minZ: -120,
  maxZ: 120,
} as const;

export const TRUCK_PERIMETER_BOUNDS = {
  minX: -26,
  maxX: 26,
  minZ: -135,
  maxZ: 135,
} as const;

export const VENDOR_DROP_CORRIDOR_BOUNDS = {
  minX: 12,
  maxX: 18,
  minZ: -120,
  maxZ: 120,
} as const;

// 4 處實體拒馬閘口座標 [x0, z0, x1, z1, ...]
export const BARRICADE_GATE_XZ: Float32Array = new Float32Array([
  0, -135,  // 南口（忠智路／中山路口）
  0, 135,   // 北口（忠智路／光復路口）
  -26, 0,   // 西側巷口
  26, 0,    // 東側外環口
]);

// 5 點玉里外環替代路線座標 [x0, z0, ...]
export const ALTERNATE_PERIMETER_WAYPOINTS_XZ: Float32Array = new Float32Array([
  0, -155,
  55, -145,
  65, 0,
  55, 145,
  0, 155,
]);

export const BARRICADE_STATE_LABELS_ZH: readonly string[] = [
  "忠智路正常開放通行",
  "玉里忠智路夜市攤商進場架設中（17:30–18:00）",
  "玉里忠智路夜市全面交通管制（18:00–22:00）",
  "豪雨取消玉里忠智路夜市管制，道路恢復通行",
];

export const ACCESS_STATUS_MESSAGES_ZH: readonly string[] = [
  "道路暢通，依速限正常配送",
  "夜市管制生效中，請改行玉里外環替代路線",
  "T0 輕型機車於徒步速限（12 km/h 以下）內允許進入攤商卸貨通道",
  "違規：貨車禁止進入玉里忠智路夜市外圍管制區",
  "違規：夜市攤商卸貨通道超速（限速 12 km/h）",
  "違規：禁止騎入夜市行人攤位主道",
];

export const NIGHT_MARKET_PARODY_FLEETS: readonly string[] = [
  "東榮速配",
  "東榮貨運",
  "山貓宅急送",
  "太平洋快送",
  "花東急便",
  "好鄰居智取店",
];

export interface NightMarketStepOutput {
  barricadeState: BarricadeStateId;
  barricadeLabelZh: string;
  barricadeDeployment01: number;
  rainoutCancelled: boolean;
  truckPerimeterExcluded: boolean;
  vendorDropAllowed: boolean;
  accessStatus: AccessStatusId;
  accessMessageZh: string;
  fineIssuedThisTickNtd: number;
  cumulativeFineNtd: number;
  violationCount: number;
  alternateRouteActive: boolean;
  alternateRouteNameZh: string;
  nearestDetourWaypointIndex: number;
  detourExtraDistanceM: number;
  detourExtraEtaSec: number;
}

export interface NightMarketClosureState {
  dayOfWeek: number; // 0=日..5=五..6=六
  eventModeEnabled: boolean;
  barricadeState: BarricadeStateId;
  barricadeDeployment01: number;
  downpourAccumSec: number;
  rainoutLatched: boolean;
  fineCooldownRemainingSec: number;
  cumulativeFineNtd: number;
  violationCount: number;
  readonly gateDeployment01: Float32Array;
  readonly stepOut: NightMarketStepOutput;
}

function clampFinite(value: number, minVal: number, maxVal: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  if (value < minVal) {
    return minVal;
  }
  if (value > maxVal) {
    return maxVal;
  }
  return value;
}

function insideAabb(
  x: number,
  z: number,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number
): boolean {
  return x >= minX && x <= maxX && z >= minZ && z <= maxZ;
}

function findNearestWaypointIndex(posX: number, posZ: number): number {
  const count = YULI_NIGHT_MARKET_CONFIG.alternateWaypointCount;
  let bestIdx = 0;
  let bestDistSq = Number.POSITIVE_INFINITY;
  for (let i = 0; i < count; i++) {
    const wx = ALTERNATE_PERIMETER_WAYPOINTS_XZ[i * 2];
    const wz = ALTERNATE_PERIMETER_WAYPOINTS_XZ[i * 2 + 1];
    const dx = posX - wx;
    const dz = posZ - wz;
    const distSq = dx * dx + dz * dz;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function createNightMarketClosureState(
  dayOfWeek: number = YULI_NIGHT_MARKET_CONFIG.fridayDayOfWeek,
  eventModeEnabled: boolean = false
): NightMarketClosureState {
  const safeDay = Math.floor(clampFinite(dayOfWeek, 0, 6, YULI_NIGHT_MARKET_CONFIG.fridayDayOfWeek));
  return {
    dayOfWeek: safeDay,
    eventModeEnabled: Boolean(eventModeEnabled),
    barricadeState: BARRICADE_STATE.OPEN,
    barricadeDeployment01: 0,
    downpourAccumSec: 0,
    rainoutLatched: false,
    fineCooldownRemainingSec: 0,
    cumulativeFineNtd: 0,
    violationCount: 0,
    gateDeployment01: new Float32Array(YULI_NIGHT_MARKET_CONFIG.barricadeGateCount),
    stepOut: {
      barricadeState: BARRICADE_STATE.OPEN,
      barricadeLabelZh: BARRICADE_STATE_LABELS_ZH[BARRICADE_STATE.OPEN],
      barricadeDeployment01: 0,
      rainoutCancelled: false,
      truckPerimeterExcluded: false,
      vendorDropAllowed: true,
      accessStatus: ACCESS_STATUS.OPEN_ROADWAY,
      accessMessageZh: ACCESS_STATUS_MESSAGES_ZH[ACCESS_STATUS.OPEN_ROADWAY],
      fineIssuedThisTickNtd: 0,
      cumulativeFineNtd: 0,
      violationCount: 0,
      alternateRouteActive: false,
      alternateRouteNameZh: "",
      nearestDetourWaypointIndex: 0,
      detourExtraDistanceM: 0,
      detourExtraEtaSec: 0,
    },
  };
}

export function resetClosureRouterState(
  dayOfWeek: number = YULI_NIGHT_MARKET_CONFIG.fridayDayOfWeek,
  eventModeEnabled: boolean = false,
  state: NightMarketClosureState = DEFAULT_CLOSURE_ROUTER_STATE
): void {
  state.dayOfWeek = Math.floor(clampFinite(dayOfWeek, 0, 6, YULI_NIGHT_MARKET_CONFIG.fridayDayOfWeek));
  state.eventModeEnabled = Boolean(eventModeEnabled);
  state.barricadeState = BARRICADE_STATE.OPEN;
  state.barricadeDeployment01 = 0;
  state.downpourAccumSec = 0;
  state.rainoutLatched = false;
  state.fineCooldownRemainingSec = 0;
  state.cumulativeFineNtd = 0;
  state.violationCount = 0;
  state.gateDeployment01.fill(0);
}

export function stepClosureRouter(
  dt: number,
  clockSec: number,
  weatherKind: NightMarketWeatherKind,
  posX: number,
  posZ: number,
  vehicleClass: VehicleClassId,
  speedMps: number,
  state: NightMarketClosureState = DEFAULT_CLOSURE_ROUTER_STATE
): NightMarketStepOutput {
  const safeDt = clampFinite(dt, 0, YULI_NIGHT_MARKET_CONFIG.maxDtSec, 0);
  const safeClock = clampFinite(clockSec, 0, 86400, 0);
  const safeX = clampFinite(posX, -10000, 10000, 0);
  const safeZ = clampFinite(posZ, -10000, 10000, 0);
  const safeSpeedMps = clampFinite(speedMps, 0, 80, 0);
  const safeWeather =
    weatherKind === NIGHT_MARKET_WEATHER.CLEAR ||
    weatherKind === NIGHT_MARKET_WEATHER.LIGHT_RAIN ||
    weatherKind === NIGHT_MARKET_WEATHER.HEAVY_RAIN ||
    weatherKind === NIGHT_MARKET_WEATHER.DOWNPOUR
      ? weatherKind
      : NIGHT_MARKET_WEATHER.CLEAR;

  const isScheduledDay =
    state.dayOfWeek === YULI_NIGHT_MARKET_CONFIG.fridayDayOfWeek || state.eventModeEnabled;
  const inWindow =
    safeClock >= YULI_NIGHT_MARKET_CONFIG.setupRampStartSec &&
    safeClock < YULI_NIGHT_MARKET_CONFIG.closureEndSec;

  if (state.fineCooldownRemainingSec > 0 && safeDt > 0) {
    state.fineCooldownRemainingSec = Math.max(0, state.fineCooldownRemainingSec - safeDt);
  }

  let nextBarricadeState: BarricadeStateId = BARRICADE_STATE.OPEN;
  let deployment01 = 0;

  if (!isScheduledDay || !inWindow) {
    nextBarricadeState = BARRICADE_STATE.OPEN;
    deployment01 = 0;
    state.downpourAccumSec = 0;
  } else {
    if (safeWeather === NIGHT_MARKET_WEATHER.DOWNPOUR) {
      state.downpourAccumSec += safeDt;
      if (state.downpourAccumSec >= YULI_NIGHT_MARKET_CONFIG.rainoutTriggerSec) {
        state.rainoutLatched = true;
      }
    } else if (!state.rainoutLatched && safeDt > 0) {
      state.downpourAccumSec = Math.max(0, state.downpourAccumSec - safeDt * 0.5);
    }

    if (state.rainoutLatched) {
      nextBarricadeState = BARRICADE_STATE.RAINOUT_CANCELLED;
      deployment01 = Math.max(
        0,
        state.barricadeDeployment01 - safeDt * YULI_NIGHT_MARKET_CONFIG.rainoutRetractRatePerSec
      );
    } else if (safeClock < YULI_NIGHT_MARKET_CONFIG.fullClosureStartSec) {
      nextBarricadeState = BARRICADE_STATE.STALL_SETUP_RAMP;
      const rampSpan =
        YULI_NIGHT_MARKET_CONFIG.fullClosureStartSec - YULI_NIGHT_MARKET_CONFIG.setupRampStartSec;
      deployment01 = (safeClock - YULI_NIGHT_MARKET_CONFIG.setupRampStartSec) / rampSpan;
    } else {
      nextBarricadeState = BARRICADE_STATE.FULL_CLOSURE;
      deployment01 = 1;
    }
  }

  state.barricadeState = nextBarricadeState;
  state.barricadeDeployment01 = clampFinite(deployment01, 0, 1, 0);

  const gateCount = state.gateDeployment01.length;
  for (let i = 0; i < gateCount; i++) {
    state.gateDeployment01[i] = state.barricadeDeployment01;
  }

  const closureActive =
    nextBarricadeState === BARRICADE_STATE.STALL_SETUP_RAMP ||
    nextBarricadeState === BARRICADE_STATE.FULL_CLOSURE;

  const isTruck =
    vehicleClass === VEHICLE_CLASS.T1_FLATBED ||
    vehicleClass === VEHICLE_CLASS.T2A_DRYBOX ||
    vehicleClass === VEHICLE_CLASS.T2B_REEFER;

  const inTruckPerimeter = insideAabb(
    safeX,
    safeZ,
    TRUCK_PERIMETER_BOUNDS.minX,
    TRUCK_PERIMETER_BOUNDS.maxX,
    TRUCK_PERIMETER_BOUNDS.minZ,
    TRUCK_PERIMETER_BOUNDS.maxZ
  );
  const inMarketCore = insideAabb(
    safeX,
    safeZ,
    MARKET_CORE_BOUNDS.minX,
    MARKET_CORE_BOUNDS.maxX,
    MARKET_CORE_BOUNDS.minZ,
    MARKET_CORE_BOUNDS.maxZ
  );
  const inVendorDropCorridor = insideAabb(
    safeX,
    safeZ,
    VENDOR_DROP_CORRIDOR_BOUNDS.minX,
    VENDOR_DROP_CORRIDOR_BOUNDS.maxX,
    VENDOR_DROP_CORRIDOR_BOUNDS.minZ,
    VENDOR_DROP_CORRIDOR_BOUNDS.maxZ
  );

  let accessStatus: AccessStatusId = ACCESS_STATUS.OPEN_ROADWAY;
  let fineThisTick = 0;
  let vendorDropAllowed = true;

  if (closureActive) {
    if (isTruck) {
      vendorDropAllowed = false;
      if (inTruckPerimeter) {
        accessStatus = ACCESS_STATUS.VIOLATION_TRUCK_PERIMETER;
        if (state.fineCooldownRemainingSec <= 0) {
          fineThisTick = YULI_NIGHT_MARKET_CONFIG.truckPerimeterFineNtd;
          state.cumulativeFineNtd += fineThisTick;
          state.violationCount += 1;
          state.fineCooldownRemainingSec = YULI_NIGHT_MARKET_CONFIG.fineCooldownSec;
        }
      } else {
        accessStatus = ACCESS_STATUS.DETOUR_PERIMETER_RECOMMENDED;
      }
    } else {
      if (inVendorDropCorridor) {
        if (safeSpeedMps <= YULI_NIGHT_MARKET_CONFIG.walkSpeedLimitMps + 1e-6) {
          accessStatus = ACCESS_STATUS.VENDOR_DROP_WALK_SPEED_ALLOWED;
          vendorDropAllowed = true;
        } else {
          accessStatus = ACCESS_STATUS.VIOLATION_SCOOTER_OVERSPEED;
          vendorDropAllowed = false;
          if (state.fineCooldownRemainingSec <= 0) {
            fineThisTick = YULI_NIGHT_MARKET_CONFIG.scooterOverspeedFineNtd;
            state.cumulativeFineNtd += fineThisTick;
            state.violationCount += 1;
            state.fineCooldownRemainingSec = YULI_NIGHT_MARKET_CONFIG.fineCooldownSec;
          }
        }
      } else if (inMarketCore) {
        accessStatus = ACCESS_STATUS.VIOLATION_SCOOTER_CORE_INTRUSION;
        vendorDropAllowed = false;
        if (state.fineCooldownRemainingSec <= 0) {
          fineThisTick = YULI_NIGHT_MARKET_CONFIG.scooterCoreFineNtd;
          state.cumulativeFineNtd += fineThisTick;
          state.violationCount += 1;
          state.fineCooldownRemainingSec = YULI_NIGHT_MARKET_CONFIG.fineCooldownSec;
        }
      } else {
        accessStatus = ACCESS_STATUS.OPEN_ROADWAY;
        vendorDropAllowed = true;
      }
    }
  }

  const alternateRouteActive = closureActive && isTruck;
  const nearestWaypoint = alternateRouteActive ? findNearestWaypointIndex(safeX, safeZ) : 0;

  const out = state.stepOut;
  out.barricadeState = nextBarricadeState;
  out.barricadeLabelZh = BARRICADE_STATE_LABELS_ZH[nextBarricadeState];
  out.barricadeDeployment01 = state.barricadeDeployment01;
  out.rainoutCancelled = nextBarricadeState === BARRICADE_STATE.RAINOUT_CANCELLED;
  out.truckPerimeterExcluded = closureActive;
  out.vendorDropAllowed = vendorDropAllowed;
  out.accessStatus = accessStatus;
  out.accessMessageZh = ACCESS_STATUS_MESSAGES_ZH[accessStatus];
  out.fineIssuedThisTickNtd = fineThisTick;
  out.cumulativeFineNtd = state.cumulativeFineNtd;
  out.violationCount = state.violationCount;
  out.alternateRouteActive = alternateRouteActive;
  out.alternateRouteNameZh = alternateRouteActive
    ? YULI_NIGHT_MARKET_CONFIG.alternateRouteNameZh
    : "";
  out.nearestDetourWaypointIndex = nearestWaypoint;
  out.detourExtraDistanceM = alternateRouteActive
    ? YULI_NIGHT_MARKET_CONFIG.detourExtraDistanceM
    : 0;
  out.detourExtraEtaSec = alternateRouteActive
    ? YULI_NIGHT_MARKET_CONFIG.detourExtraEtaSec
    : 0;

  return out;
}

export const DEFAULT_CLOSURE_ROUTER_STATE: NightMarketClosureState = createNightMarketClosureState(
  YULI_NIGHT_MARKET_CONFIG.fridayDayOfWeek,
  false
);
