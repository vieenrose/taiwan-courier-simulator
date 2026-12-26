/**
 * Milestone 15 (v3.0 Living Taiwan World) — Frozen Contracts, Constants & Deterministic Math.
 * Pure TypeScript module: zero engine, DOM, WebAudio, or Node runtime imports.
 */

export const MAX_SCOOTERS = 48 as const;
export const MAX_TRAFFIC_CARS = 24 as const;
export const MAX_TRAFFIC_AGENTS = 72 as const;
export const PLAYER_TRUCK_SPATIAL_SLOT = 72 as const;
export const MAX_SPATIAL_AGENTS = 96 as const;
export const SPATIAL_HASH_BUCKETS = 256 as const;
export const SPATIAL_HASH_CELL_SIZE_M = 12.0 as const;

/** Immutable Taiwan Courier fleet law: strictly light 125cc..3.5T vehicles, zero heavy rigs. */
export const HEAVY_COE_RIG_COUNT = 0 as const;

export const ZONE_NONE = 0 as const;
export const ZONE_QILOU_ARCADE = 1 << 0;
export const ZONE_DAIZHUAN_INTERSECTION = 1 << 1;
export const ZONE_COASTAL_PASSING = 1 << 2;
export const ZONE_NO_OVERTAKE_TUNNEL = 1 << 3;
export const ZONE_DOUBLE_YELLOW_CREST = 1 << 4;
export const ZONE_DELIVERY_BAY_APRON = 1 << 5;

export const DEG_TO_RAD = Math.PI / 180;
export const RAD_TO_DEG = 180 / Math.PI;
export const GRAVITY_MPS2 = 9.80665;
export const KMH_TO_MPS = 1 / 3.6;
export const MPS_TO_KMH = 3.6;

export const AGENT_KIND_SCOOTER_125CC = 1 as const;
export const AGENT_KIND_SEDAN = 2 as const;
export const AGENT_KIND_COURIER_T1_FLATBED = 3 as const;
export const AGENT_KIND_COURIER_T2A_DRYBOX = 4 as const;
export const AGENT_KIND_COURIER_T2B_REEFER = 5 as const;

export type TrafficAgentKind =
  | typeof AGENT_KIND_SCOOTER_125CC
  | typeof AGENT_KIND_SEDAN
  | typeof AGENT_KIND_COURIER_T1_FLATBED
  | typeof AGENT_KIND_COURIER_T2A_DRYBOX
  | typeof AGENT_KIND_COURIER_T2B_REEFER;

export const SCOOTER_STATE_CRUISE_SHOULDER = 0 as const;
export const SCOOTER_STATE_DAIZHUAN_APPROACH = 1 as const;
export const SCOOTER_STATE_DAIZHUAN_BOX_WAIT = 2 as const;
export const SCOOTER_STATE_DAIZHUAN_GREEN_RELEASE = 3 as const;
export const SCOOTER_STATE_CURB_FILTERING = 4 as const;
export const SCOOTER_STATE_HAZARD_YIELD_TRUCK = 5 as const;
export const SCOOTER_STATE_IDM_PLATOON = 6 as const;
export const SCOOTER_STATE_COASTAL_OVERTAKE = 7 as const;

export type ScooterTrafficStateCode =
  | typeof SCOOTER_STATE_CRUISE_SHOULDER
  | typeof SCOOTER_STATE_DAIZHUAN_APPROACH
  | typeof SCOOTER_STATE_DAIZHUAN_BOX_WAIT
  | typeof SCOOTER_STATE_DAIZHUAN_GREEN_RELEASE
  | typeof SCOOTER_STATE_CURB_FILTERING
  | typeof SCOOTER_STATE_HAZARD_YIELD_TRUCK
  | typeof SCOOTER_STATE_IDM_PLATOON
  | typeof SCOOTER_STATE_COASTAL_OVERTAKE;

export type ScooterTrafficStateLabel =
  | 'CRUISE_SHOULDER'
  | 'DAIZHUAN_APPROACH'
  | 'DAIZHUAN_BOX_WAIT'
  | 'DAIZHUAN_GREEN_RELEASE'
  | 'CURB_FILTERING'
  | 'HAZARD_YIELD_TRUCK'
  | 'IDM_PLATOON'
  | 'COASTAL_OVERTAKE';

export const TURN_INTENT_STRAIGHT = 0 as const;
export const TURN_INTENT_LEFT_DAIZHUAN = 1 as const;
export const TURN_INTENT_RIGHT = 2 as const;

export type TrafficTurnIntent =
  | typeof TURN_INTENT_STRAIGHT
  | typeof TURN_INTENT_LEFT_DAIZHUAN
  | typeof TURN_INTENT_RIGHT;

export type IntersectionSignalPhase = 'MAIN_GREEN' | 'MAIN_AMBER' | 'ALL_RED' | 'CROSS_GREEN';
export type TurnSignalState = 'OFF' | 'LEFT' | 'RIGHT';
export type TruckGearState = 'P' | 'R' | 'N' | 'D';

export const M15_PARODY_BRANDS = Object.freeze([
  '東榮貨運',
  '山貓宅急送',
  '東華郵務',
  '77-PLUS',
  '好鄰居智取店',
  '東台茶行',
  '福德祠',
  'FROSTLINK',
] as const);

export type M15ParodyBrand = (typeof M15_PARODY_BRANDS)[number];

export const M15_CORRIDOR_TOWNS = Object.freeze([
  '台東營業所',
  '太麻里',
  '金崙',
  '大武',
  '草埔',
] as const);

export type M15CorridorTown = (typeof M15_CORRIDOR_TOWNS)[number];

export const M15_REPUTATION_TIERS = Object.freeze([
  '見習司機',
  '花東正職',
  '南迴王牌',
  '東台灣金牌宅配員',
] as const);

export type CourierReputationTier = (typeof M15_REPUTATION_TIERS)[number];

export const M15_TRAFFIC_CONSTANTS = Object.freeze({
  DAIZHUAN_BOX_WIDTH_M: 4.2,
  DAIZHUAN_BOX_DEPTH_M: 2.6,
  DAIZHUAN_SLOT_COUNT: 4,
  DAIZHUAN_APPROACH_DIST_M: 42.0,
  DAIZHUAN_DECEL_MPS2: 2.8,
  DAIZHUAN_RELEASE_ACCEL_MPS2: 2.4,
  CURB_FILTER_MAX_SPEED_KMH: 28.0,
  CURB_FILTER_MAIN_LANE_MAX_KMH: 15.0,
  CURB_FILTER_MIN_CLEAR_WIDTH_M: 1.35,
  TRUCK_BAY_YIELD_RADIUS_M: 6.5,
  TRUCK_MIN_YIELD_CLEARANCE_M: 1.5,
  IDM_MIN_GAP_SCOOTER_M: 2.5,
  IDM_MIN_GAP_CAR_M: 4.5,
  IDM_HEADWAY_SEC: 1.35,
  IDM_MAX_ACCEL_SCOOTER_MPS2: 2.4,
  IDM_MAX_ACCEL_CAR_MPS2: 1.9,
  IDM_COMFORT_DECEL_MPS2: 2.8,
  OVERTAKE_MIN_SIGHT_DIST_M: 140.0,
  OVERTAKE_MIN_OPPOSING_TTC_SEC: 9.5,
  BLINKER_PERIOD_SEC: 0.66,
} as const);

export type EastTaiwanSurfaceProfile =
  | 'HIGHWAY_SMOOTH_ASPHALT'
  | 'TOWNSHIP_PATCHED_QILOU'
  | 'BRIDGE_EXPANSION_JOINT'
  | 'TUNNEL_PORTAL_RUMBLE_STRIP'
  | 'HARBOR_CONCRETE_SLAB_SEAM'
  | 'DEPOT_SPEED_HUMP';

export const M15_CAB_6DOF_CONSTANTS = Object.freeze({
  MAX_SUBSTEP_DT_SEC: 0.05,
  MAX_CALLER_DT_SEC: 0.1,
  HEAVE_LIMIT_M: 0.065,
  PITCH_LIMIT_DEG: 4.8,
  PITCH_LIMIT_RAD: 4.8 * (Math.PI / 180),
  ROLL_LIMIT_DEG: 5.5,
  ROLL_LIMIT_RAD: 5.5 * (Math.PI / 180),
  SURGE_LIMIT_M: 0.045,
  SWAY_LIMIT_M: 0.045,
  DEFAULT_WHEELBASE_M: 2.85,
  EXPANSION_JOINT_SPACING_M: 24.0,
  HARBOR_SLAB_SPACING_M: 6.0,
  DEPOT_HUMP_SPACING_M: 32.0,
  DEPOT_HUMP_WIDTH_M: 0.9,
  DEPOT_HUMP_HEIGHT_M: 0.052,
  RUMBLE_STRIP_HZ_AT_60KMH: 8.5,
  RUMBLE_STRIP_WAVELENGTH_M: 60.0 / 3.6 / 8.5,
  HEAVE_OMEGA_RAD_S: 10.2,
  HEAVE_ZETA: 0.58,
  PITCH_OMEGA_RAD_S: 14.5,
  PITCH_ZETA: 0.62,
  ROLL_OMEGA_RAD_S: 13.5,
  ROLL_ZETA: 0.6,
  SURGE_OMEGA_RAD_S: 12.0,
  SURGE_ZETA: 0.68,
  SWAY_OMEGA_RAD_S: 11.5,
  SWAY_ZETA: 0.68,
  CHARM_LENGTH_M: 0.14,
  CHARM_DAMPING_ZETA: 0.11,
  CHARM_OMEGA_N_RAD_S: 8.37,
  CHARM_ROOF_MOUNT_HEIGHT_M: 0.24,
  CHARM_MAX_ANGLE_RAD: 42.0 * (Math.PI / 180),
} as const);

export interface GamepadHapticsChannels {
  lowFreqHeavy: number;
  highFreqCrisp: number;
  leftTriggerBrakeAbs: number;
  rightTriggerThrottleLoad: number;
}

export const M15_HAPTICS_CONSTANTS = Object.freeze({
  THERMAL_DUTY_CAP: 0.85,
  ABS_PULSE_HZ: 12.0,
  LUGGING_MAX_RPM: 1100,
  LUGGING_MIN_THROTTLE: 0.65,
  WET_ABS_SLIP_THRESHOLD: 0.18,
  WET_ABS_MIN_WETNESS: 0.35,
  WET_ABS_MIN_BRAKE: 0.22,
  MAX_PAYLOAD_MASS_KG: 1450.0,
} as const);

export type CourierStopArchetype =
  | 'DEPOT_LOADOUT'
  | 'TOUTIAN_DOORSTEP'
  | 'SMART_LOCKER_BARCODE'
  | 'POSTAL_COUNTER_BULK'
  | 'HARBOR_FROSTLINK_COD';

export interface CourierParcelSpec {
  readonly parcelId: string;
  readonly stopIndex: number;
  readonly skuTitleZh: string;
  readonly consigneeZh: string;
  readonly brand: M15ParodyBrand;
  readonly massKg: number;
  readonly fragile: boolean;
  readonly requiresColdChain: boolean;
  readonly targetMaxTempC: number | null;
  readonly codAmountNt: number;
  readonly barcode: string;
  readonly lockerSlotId: string | null;
}

export interface CourierManifestStop {
  readonly stopIndex: number;
  readonly stopId: string;
  readonly archetype: CourierStopArchetype;
  readonly town: M15CorridorTown;
  readonly locationNameZh: string;
  readonly brand: M15ParodyBrand;
  readonly routeKmFromOrigin: number;
  readonly bayWorldX: number;
  readonly bayWorldZ: number;
  readonly curbsideQilouHazardRequired: boolean;
  readonly deadlineSec: number;
  readonly baseTariffNt: number;
  readonly parcels: readonly CourierParcelSpec[];
}

export type CourierTruckVariant = 'T1_FLATBED' | 'T2A_DRYBOX' | 'T2B_REEFER';

export interface CourierShiftManifest {
  readonly shiftId: string;
  readonly seed: number;
  readonly truckVariant: CourierTruckVariant;
  readonly originTown: M15CorridorTown;
  readonly totalStops: number;
  readonly totalParcels: number;
  readonly totalMassKg: number;
  readonly expectedTotalCodNt: number;
  readonly stops: readonly CourierManifestStop[];
}

export type OnFootDirectorPhase =
  | 'DRIVING_EN_ROUTE'
  | 'BAY_PARK_ALIGN'
  | 'SAFETY_INTERLOCK_GATE'
  | 'CAB_DISMOUNT'
  | 'ON_FOOT_CARRY'
  | 'STOP_INTERACTION'
  | 'CAB_REMOUNT'
  | 'SHIFT_SETTLEMENT';

export const MAX_ON_FOOT_TETHER_RADIUS_M = 18.0 as const;

export const M15_FRAGILITY_CONSTANTS = Object.freeze({
  VERTICAL_JOUNCE_THRESHOLD_G: 1.65,
  LATERAL_CORNER_THRESHOLD_G: 0.48,
  BRAKING_JERK_THRESHOLD_MPS3: 18.0,
  FROSTLINK_TARGET_MAX_TEMP_C: -16.0,
  SCOOTER_NEAR_MISS_THRESHOLD_M: 0.8,
  REPUTATION_XP_TIERS: Object.freeze([0, 500, 1500, 3200] as const),
} as const);

/** Pre-allocated single-slot Uint32Array container for zero-GC deterministic xorshift32 PRNG. */
export interface Xorshift32Rng {
  readonly state: Uint32Array;
}

const XORSHIFT_NONZERO_FALLBACK = 0x6d2b79f5;

export function stepXorshift32(rawState: number): number {
  let x = rawState >>> 0;
  if (x === 0) {
    x = XORSHIFT_NONZERO_FALLBACK;
  }
  x ^= (x << 13) >>> 0;
  x ^= x >>> 17;
  x ^= (x << 5) >>> 0;
  const out = x >>> 0;
  return out === 0 ? XORSHIFT_NONZERO_FALLBACK : out;
}

export function createRngState(seed: number): Xorshift32Rng {
  const arr = new Uint32Array(1);
  const normalized = (Math.trunc(seed) >>> 0) || XORSHIFT_NONZERO_FALLBACK;
  arr[0] = normalized;
  return { state: arr };
}

export function nextRngUint32(rng: Xorshift32Rng): number {
  const next = stepXorshift32(rng.state[0]);
  rng.state[0] = next;
  return next;
}

export function nextRngFloat(rng: Xorshift32Rng): number {
  return nextRngUint32(rng) / 4294967296.0;
}

export function nextRngRange(rng: Xorshift32Rng, min: number, max: number): number {
  return min + (max - min) * nextRngFloat(rng);
}

export function nextRngInt(rng: Xorshift32Rng, minInclusive: number, maxInclusive: number): number {
  const lo = Math.ceil(Math.min(minInclusive, maxInclusive));
  const hi = Math.floor(Math.max(minInclusive, maxInclusive));
  const span = hi - lo + 1;
  if (span <= 1) {
    return lo;
  }
  return lo + (nextRngUint32(rng) % span);
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  if (value < min) {
    return min;
  }
  if (value > max) {
    return max;
  }
  return value;
}

export function clamp01(value: number): number {
  return clamp(value, 0.0, 1.0);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp01(t);
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 === edge0) {
    return x < edge0 ? 0.0 : 1.0;
  }
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3.0 - 2.0 * t);
}

export function wrapAngleRad(angleRad: number): number {
  if (!Number.isFinite(angleRad)) {
    return 0.0;
  }
  const twoPi = Math.PI * 2.0;
  let wrapped = (angleRad + Math.PI) % twoPi;
  if (wrapped < 0.0) {
    wrapped += twoPi;
  }
  return wrapped - Math.PI;
}

export function shortestAngleDeltaRad(fromRad: number, toRad: number): number {
  return wrapAngleRad(toRad - fromRad);
}

export function moveTowards(current: number, target: number, maxDelta: number): number {
  if (maxDelta <= 0.0) {
    return current;
  }
  const delta = target - current;
  if (Math.abs(delta) <= maxDelta) {
    return target;
  }
  return current + Math.sign(delta) * maxDelta;
}

export function isValidLockerSlotId(slotId: string): boolean {
  if (slotId.length !== 3) {
    return false;
  }
  const bank = slotId.charCodeAt(0);
  if (bank < 65 || bank > 68) {
    return false;
  }
  const tens = slotId.charCodeAt(1) - 48;
  const ones = slotId.charCodeAt(2) - 48;
  if (tens < 0 || tens > 9 || ones < 0 || ones > 9) {
    return false;
  }
  const num = tens * 10 + ones;
  return num >= 1 && num <= 12;
}
