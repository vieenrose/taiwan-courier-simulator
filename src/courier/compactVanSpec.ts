/**
 * Tier 1 Compact Van Spec (Toyota Town Ace Van / CMC J Space 1.5L Mini-Box Class)
 * & VehicleCargoBayState (24 LIFO slots, 6-slot Eutectic Cold Box, Collapsible Hand Trolley,
 * and Sliding-Door / Rear Top-Hinged Tailgate 0..1 Animation State Machine).
 *
 * Vehicle-local coordinate frame (Babylon.js 7 Y-up, Taiwan Left-Hand Drive):
 * - +X: Right / Curbside (靠右臨停路緣側, where 照地鏡 is mounted)
 * - -X: Left / Driver Cab Door (左駕駕駛座側)
 * - +Y: Up from ground contact plane
 * - +Z: Forward toward front bumper
 */

import type { ParcelItem, Vec3 } from './parcelSystem.ts';

export type VanTransmissionType = '5MT' | '4AT';

export interface RpmTorqueSample {
  readonly rpm: number;
  readonly torqueNm: number;
}

export interface TransmissionGearSpec {
  readonly type: VanTransmissionType;
  readonly forwardGears: readonly number[];
  readonly reverseGear: number;
  readonly finalDrive: number;
  readonly shiftTimeSec: number;
  readonly drivetrainEfficiency: number;
}

export interface CurbMirrorSpec {
  readonly nameZh: string;
  readonly mountLocalOffset: Vec3;
  readonly lookTargetLocalOffset: Vec3;
  readonly fovDeg: number;
}

export interface CargoDoorApertureSpec {
  readonly doorId: CargoDoorId;
  readonly nameZh: string;
  readonly mechanism: 'sliding' | 'top_hinged_tailgate';
  readonly hingeOrTrackLocalOffset: Vec3;
  readonly clearWidthM: number;
  readonly clearHeightM: number;
  readonly openDurationSec: number;
  readonly closeDurationSec: number;
  readonly rainCanopyWhenOpen: boolean;
}

export interface CompactVanSpec {
  readonly id: 'tier1_compact_van_1500';
  readonly classNameZh: string;
  readonly lengthM: number;
  readonly widthM: number;
  readonly heightM: number;
  readonly wheelbaseM: number;
  readonly trackWidthM: number;
  readonly curbMassKg: number;
  readonly maxPayloadKg: number;
  readonly gvwKg: number;
  readonly turningRadiusM: number;
  readonly maxSteerAngleRad: number;
  readonly tireRadiusM: number;
  readonly cabEyeHeightM: number;
  readonly driverSeatEyeLocalOffset: Vec3;
  readonly rightCurbMirror: CurbMirrorSpec;
  readonly engine: {
    readonly displacementCc: number;
    readonly configuration: string;
    readonly idleRpm: number;
    readonly redlineRpm: number;
    readonly peakPowerKw: number;
    readonly peakTorqueNm: number;
    readonly torqueCurve: readonly RpmTorqueSample[];
  };
  readonly transmissions: Readonly<Record<VanTransmissionType, TransmissionGearSpec>>;
  readonly doors: Readonly<Record<CargoDoorId, CargoDoorApertureSpec>>;
  readonly cargoCapacity: {
    readonly totalLifoSlots: number;
    readonly curbsideZoneSlots: number;
    readonly rearTailgateZoneSlots: number;
    readonly optionalEutecticBoxSlots: number;
    readonly trolleyTareMassKg: number;
    readonly eutecticBoxTareMassKg: number;
  };
}

export type CargoDoorId =
  | 'curbside_right_sliding'
  | 'street_left_sliding'
  | 'rear_tailgate';

export type CargoBayZone = 'curbside_door' | 'rear_tailgate';

export const COMPACT_VAN_SPEC: CompactVanSpec = {
  id: 'tier1_compact_van_1500',
  classNameZh: '1.5L 輕型廂式貨車 (小發財廂車級)',
  lengthM: 4.27,
  widthM: 1.68,
  heightM: 1.92,
  wheelbaseM: 2.65,
  trackWidthM: 1.46,
  curbMassKg: 1200,
  maxPayloadKg: 850,
  gvwKg: 2050,
  turningRadiusM: 4.9,
  maxSteerAngleRad: Number(Math.asin(2.65 / 4.9).toFixed(5)),
  tireRadiusM: 0.308,
  cabEyeHeightM: 1.48,
  driverSeatEyeLocalOffset: { x: -0.38, y: 1.48, z: 0.64 },
  rightCurbMirror: {
    nameZh: '右側車頭照地鏡',
    mountLocalOffset: { x: 0.86, y: 1.36, z: 1.54 },
    lookTargetLocalOffset: { x: 0.94, y: 0.0, z: 0.92 },
    fovDeg: 58,
  },
  engine: {
    displacementCc: 1496,
    configuration: '1.5L DOHC 16V Inline-4 VVT',
    idleRpm: 750,
    redlineRpm: 6200,
    peakPowerKw: 72,
    peakTorqueNm: 134,
    torqueCurve: [
      { rpm: 750, torqueNm: 86 },
      { rpm: 1200, torqueNm: 104 },
      { rpm: 2000, torqueNm: 119 },
      { rpm: 2800, torqueNm: 127 },
      { rpm: 3600, torqueNm: 131 },
      { rpm: 4400, torqueNm: 134 },
      { rpm: 5200, torqueNm: 128 },
      { rpm: 6000, torqueNm: 115 },
      { rpm: 6200, torqueNm: 106 },
    ],
  },
  transmissions: {
    '5MT': {
      type: '5MT',
      forwardGears: [3.769, 2.045, 1.376, 1.0, 0.838],
      reverseGear: -4.128,
      finalDrive: 4.777,
      shiftTimeSec: 0.28,
      drivetrainEfficiency: 0.9,
    },
    '4AT': {
      type: '4AT',
      forwardGears: [2.731, 1.526, 1.0, 0.696],
      reverseGear: -2.29,
      finalDrive: 5.125,
      shiftTimeSec: 0.22,
      drivetrainEfficiency: 0.85,
    },
  },
  doors: {
    curbside_right_sliding: {
      doorId: 'curbside_right_sliding',
      nameZh: '右側路緣滑門',
      mechanism: 'sliding',
      hingeOrTrackLocalOffset: { x: 0.84, y: 1.05, z: -0.15 },
      clearWidthM: 0.78,
      clearHeightM: 1.24,
      openDurationSec: 0.85,
      closeDurationSec: 0.85,
      rainCanopyWhenOpen: false,
    },
    street_left_sliding: {
      doorId: 'street_left_sliding',
      nameZh: '左側車道滑門',
      mechanism: 'sliding',
      hingeOrTrackLocalOffset: { x: -0.84, y: 1.05, z: -0.15 },
      clearWidthM: 0.78,
      clearHeightM: 1.24,
      openDurationSec: 0.85,
      closeDurationSec: 0.85,
      rainCanopyWhenOpen: false,
    },
    rear_tailgate: {
      doorId: 'rear_tailgate',
      nameZh: '上掀式防雨尾門',
      mechanism: 'top_hinged_tailgate',
      hingeOrTrackLocalOffset: { x: 0.0, y: 1.84, z: -2.135 },
      clearWidthM: 1.38,
      clearHeightM: 1.28,
      openDurationSec: 1.2,
      closeDurationSec: 1.0,
      rainCanopyWhenOpen: true,
    },
  },
  cargoCapacity: {
    totalLifoSlots: 24,
    curbsideZoneSlots: 12,
    rearTailgateZoneSlots: 12,
    optionalEutecticBoxSlots: 6,
    trolleyTareMassKg: 9.5,
    eutecticBoxTareMassKg: 18.0,
  },
} as const;

/** Piecewise-linear engine torque interpolation across the 1.5L torque curve. */
export function sampleCompactVanTorqueNm(rpm: number): number {
  const curve = COMPACT_VAN_SPEC.engine.torqueCurve;
  const first = curve[0]!;
  const last = curve[curve.length - 1]!;
  if (rpm <= first.rpm) {
    return first.torqueNm;
  }
  if (rpm >= last.rpm) {
    return last.torqueNm;
  }
  for (let i = 0; i < curve.length - 1; i += 1) {
    const a = curve[i]!;
    const b = curve[i + 1]!;
    if (rpm >= a.rpm && rpm <= b.rpm) {
      const t = (rpm - a.rpm) / (b.rpm - a.rpm);
      return Number((a.torqueNm + t * (b.torqueNm - a.torqueNm)).toFixed(3));
    }
  }
  return last.torqueNm;
}

/** Computes drive wheel force (Newtons) at a given RPM, transmission mode, and 1-indexed gear (0 = neutral, -1 = reverse). */
export function computeCompactVanWheelForceN(
  rpm: number,
  transmission: VanTransmissionType,
  gearIndex: number,
  throttle01: number = 1.0,
): number {
  if (gearIndex === 0) {
    return 0;
  }
  const tx = COMPACT_VAN_SPEC.transmissions[transmission];
  const gearRatio =
    gearIndex === -1
      ? tx.reverseGear
      : (tx.forwardGears[gearIndex - 1] ?? 0);
  if (gearRatio === 0) {
    return 0;
  }
  const clampedThrottle = Math.min(1, Math.max(0, throttle01));
  const engineTorque = sampleCompactVanTorqueNm(rpm) * clampedThrottle;
  const wheelTorque =
    engineTorque * gearRatio * tx.finalDrive * tx.drivetrainEfficiency;
  return Number((wheelTorque / COMPACT_VAN_SPEC.tireRadiusM).toFixed(3));
}

// ---------------------------------------------------------------------------
// Cargo Doors, 24 LIFO Slots, 6-Slot Eutectic Cold Box & Collapsible Trolley
// ---------------------------------------------------------------------------

export type DoorAnimPhase = 'closed' | 'opening' | 'open' | 'closing';

export interface DoorAnimationState {
  readonly doorId: CargoDoorId;
  readonly phase: DoorAnimPhase;
  readonly openRatio01: number;
}

export interface EutecticColdBoxState {
  readonly installed: boolean;
  readonly capacitySlots: number;
  readonly lidOpen: boolean;
  readonly internalTempC: number;
  /** Insulated passive thermal drift while closed (~0.00045 °C/s => <3.3°C rise over 2 hours). */
  readonly insulatedDriftDegCPerSec: number;
  /** Active thermal drift when lid/cargo doors stand open (~0.0833 °C/s = +5°C/min). */
  readonly openDoorDriftDegCPerSec: number;
  readonly parcels: readonly ParcelItem[];
}

export interface CollapsibleTrolleyBayState {
  readonly stowedInRearBay: boolean;
  readonly transitionProgress01: number; // 0 = stowed, 1 = deployed outside van
  readonly targetDeployed: boolean;
}

export interface VehicleCargoBayState {
  readonly curbsideLifoStack: readonly ParcelItem[]; // Max 12 LIFO slots
  readonly rearTailgateLifoStack: readonly ParcelItem[]; // Max 12 LIFO slots
  readonly coldBox: EutecticColdBoxState; // Optional 6-slot eutectic cold box
  readonly trolley: CollapsibleTrolleyBayState;
  readonly doors: Readonly<Record<CargoDoorId, DoorAnimationState>>;
  readonly totalCargoMassKg: number;
  readonly totalVehicleMassKg: number;
}

export const EUTECTIC_HOLD_DRIFT_DEGC_PER_SEC = 0.00045;
export const EUTECTIC_OPEN_DRIFT_DEGC_PER_SEC = 5.0 / 60.0; // +5.0 °C/min (= 0.08333 °C/s)
export const TROLLEY_DEPLOY_DURATION_SEC = 1.5;
export const AUTO_SORT_PENALTY_SECONDS = 120;

export interface CreateCargoBayOptions {
  readonly installEutecticColdBox?: boolean;
  readonly initialColdBoxTempC?: number;
  readonly trolleyStowed?: boolean;
}

export function recomputeCargoMasses(
  curbside: readonly ParcelItem[],
  rear: readonly ParcelItem[],
  coldBox: EutecticColdBoxState,
  trolleyStowed: boolean,
): { readonly totalCargoMassKg: number; readonly totalVehicleMassKg: number } {
  const dryMass =
    curbside.reduce((s, p) => s + p.weightKg, 0) +
    rear.reduce((s, p) => s + p.weightKg, 0);
  const coldMass = coldBox.installed
    ? COMPACT_VAN_SPEC.cargoCapacity.eutecticBoxTareMassKg +
      coldBox.parcels.reduce((s, p) => s + p.weightKg, 0)
    : 0;
  const trolleyMass = trolleyStowed
    ? COMPACT_VAN_SPEC.cargoCapacity.trolleyTareMassKg
    : 0;
  const totalCargoMassKg = Number((dryMass + coldMass + trolleyMass).toFixed(4));
  const totalVehicleMassKg = Number(
    (COMPACT_VAN_SPEC.curbMassKg + totalCargoMassKg).toFixed(4),
  );
  return { totalCargoMassKg, totalVehicleMassKg };
}

export function createVehicleCargoBayState(
  options: CreateCargoBayOptions = {},
): VehicleCargoBayState {
  const installCold = options.installEutecticColdBox ?? true;
  const trolleyStowed = options.trolleyStowed ?? true;
  const coldBox: EutecticColdBoxState = {
    installed: installCold,
    capacitySlots: COMPACT_VAN_SPEC.cargoCapacity.optionalEutecticBoxSlots,
    lidOpen: false,
    internalTempC: options.initialColdBoxTempC ?? -14.0,
    insulatedDriftDegCPerSec: EUTECTIC_HOLD_DRIFT_DEGC_PER_SEC,
    openDoorDriftDegCPerSec: EUTECTIC_OPEN_DRIFT_DEGC_PER_SEC,
    parcels: [],
  };
  const masses = recomputeCargoMasses([], [], coldBox, trolleyStowed);

  return {
    curbsideLifoStack: [],
    rearTailgateLifoStack: [],
    coldBox,
    trolley: {
      stowedInRearBay: trolleyStowed,
      transitionProgress01: trolleyStowed ? 0 : 1,
      targetDeployed: !trolleyStowed,
    },
    doors: {
      curbside_right_sliding: {
        doorId: 'curbside_right_sliding',
        phase: 'closed',
        openRatio01: 0,
      },
      street_left_sliding: {
        doorId: 'street_left_sliding',
        phase: 'closed',
        openRatio01: 0,
      },
      rear_tailgate: {
        doorId: 'rear_tailgate',
        phase: 'closed',
        openRatio01: 0,
      },
    },
    ...masses,
  };
}

export function setCargoDoorTarget(
  state: VehicleCargoBayState,
  doorId: CargoDoorId,
  target: 'open' | 'closed',
): VehicleCargoBayState {
  const current = state.doors[doorId];
  let nextPhase: DoorAnimPhase = current.phase;
  if (target === 'open') {
    nextPhase = current.openRatio01 >= 1 ? 'open' : 'opening';
  } else {
    nextPhase = current.openRatio01 <= 0 ? 'closed' : 'closing';
  }
  return {
    ...state,
    doors: {
      ...state.doors,
      [doorId]: {
        ...current,
        phase: nextPhase,
      },
    },
  };
}

export function setColdBoxLidOpen(
  state: VehicleCargoBayState,
  lidOpen: boolean,
): VehicleCargoBayState {
  if (!state.coldBox.installed) {
    return state;
  }
  return {
    ...state,
    coldBox: {
      ...state.coldBox,
      lidOpen,
    },
  };
}

export interface CargoMutationResult {
  readonly ok: boolean;
  readonly state: VehicleCargoBayState;
  readonly parcel?: ParcelItem;
  readonly penaltySeconds?: number;
  readonly reasonZh: string;
}

function isZoneDoorAccessible(
  state: VehicleCargoBayState,
  zone: CargoBayZone,
): boolean {
  if (zone === 'curbside_door') {
    return (
      state.doors.curbside_right_sliding.openRatio01 >= 0.8 ||
      state.doors.street_left_sliding.openRatio01 >= 0.8
    );
  }
  return state.doors.rear_tailgate.openRatio01 >= 0.8;
}

/**
 * Stows a parcel into either the 24-slot dry bay (12 curbside LIFO + 12 rear tailgate LIFO)
 * or the optional 6-slot eutectic cold box, enforcing 850 kg payload & open-door rules.
 */
export function stowParcelInCargoBay(
  state: VehicleCargoBayState,
  parcel: ParcelItem,
  target: CargoBayZone | 'cold_box',
  requireOpenDoor: boolean = true,
): CargoMutationResult {
  if (
    state.totalCargoMassKg + parcel.weightKg >
    COMPACT_VAN_SPEC.maxPayloadKg
  ) {
    return {
      ok: false,
      state,
      reasonZh: `超過車廂最大載重上限(${COMPACT_VAN_SPEC.maxPayloadKg} kg)`,
    };
  }

  if (target === 'cold_box') {
    if (!state.coldBox.installed) {
      return {
        ok: false,
        state,
        reasonZh: '本車未加裝蓄冷保冷箱',
      };
    }
    if (parcel.sizeTier === 'S150') {
      return {
        ok: false,
        state,
        reasonZh: 'S150特大包裹無法放入6格蓄冷保冷箱',
      };
    }
    if (
      requireOpenDoor &&
      !isZoneDoorAccessible(state, 'curbside_door') &&
      !isZoneDoorAccessible(state, 'rear_tailgate')
    ) {
      return {
        ok: false,
        state,
        reasonZh: '請先拉開側滑門或尾門再存取保冷箱',
      };
    }
    if (state.coldBox.parcels.length >= state.coldBox.capacitySlots) {
      return {
        ok: false,
        state,
        reasonZh: `蓄冷保冷箱已滿(${state.coldBox.capacitySlots}格上限)`,
      };
    }
    const nextCold: EutecticColdBoxState = {
      ...state.coldBox,
      parcels: [...state.coldBox.parcels, parcel],
    };
    const masses = recomputeCargoMasses(
      state.curbsideLifoStack,
      state.rearTailgateLifoStack,
      nextCold,
      state.trolley.stowedInRearBay,
    );
    return {
      ok: true,
      state: {
        ...state,
        coldBox: nextCold,
        ...masses,
      },
      parcel,
      reasonZh: '已放入蓄冷保冷箱',
    };
  }

  if (requireOpenDoor && !isZoneDoorAccessible(state, target)) {
    return {
      ok: false,
      state,
      reasonZh:
        target === 'curbside_door'
          ? '請先拉開側滑門(開度>=80%)再裝卸包裹'
          : '請先掀開後尾門(開度>=80%)再裝卸包裹',
    };
  }

  const totalDryUsed =
    state.curbsideLifoStack.length + state.rearTailgateLifoStack.length;
  if (totalDryUsed >= COMPACT_VAN_SPEC.cargoCapacity.totalLifoSlots) {
    return {
      ok: false,
      state,
      reasonZh: '車廂24格LIFO貨位已滿',
    };
  }

  if (target === 'curbside_door') {
    if (
      state.curbsideLifoStack.length >=
      COMPACT_VAN_SPEC.cargoCapacity.curbsideZoneSlots
    ) {
      return {
        ok: false,
        state,
        reasonZh: '側滑門快取區(12格)已滿，請改放後尾門區',
      };
    }
    const nextCurb = [...state.curbsideLifoStack, parcel];
    const masses = recomputeCargoMasses(
      nextCurb,
      state.rearTailgateLifoStack,
      state.coldBox,
      state.trolley.stowedInRearBay,
    );
    return {
      ok: true,
      state: {
        ...state,
        curbsideLifoStack: nextCurb,
        ...masses,
      },
      parcel,
      reasonZh: '已依LIFO順序放入側滑門快取區',
    };
  }

  if (
    state.rearTailgateLifoStack.length >=
    COMPACT_VAN_SPEC.cargoCapacity.rearTailgateZoneSlots
  ) {
    return {
      ok: false,
      state,
      reasonZh: '後尾門深艙區(12格)已滿，請改放側滑門區',
    };
  }
  const nextRear = [...state.rearTailgateLifoStack, parcel];
  const masses = recomputeCargoMasses(
    state.curbsideLifoStack,
    nextRear,
    state.coldBox,
    state.trolley.stowedInRearBay,
  );
  return {
    ok: true,
    state: {
      ...state,
      rearTailgateLifoStack: nextRear,
      ...masses,
    },
    parcel,
    reasonZh: '已依LIFO順序放入後尾門貨艙區',
  };
}

/** Pops the top LIFO parcel from the requested cargo zone (Last-In, First-Out). */
export function popLifoParcelFromZone(
  state: VehicleCargoBayState,
  zone: CargoBayZone,
  requireOpenDoor: boolean = true,
): CargoMutationResult {
  if (requireOpenDoor && !isZoneDoorAccessible(state, zone)) {
    return {
      ok: false,
      state,
      reasonZh:
        zone === 'curbside_door'
          ? '側滑門未開啟，無法取出包裹'
          : '後尾門未開啟，無法取出包裹',
    };
  }

  const stack =
    zone === 'curbside_door'
      ? state.curbsideLifoStack
      : state.rearTailgateLifoStack;
  if (stack.length === 0) {
    return {
      ok: false,
      state,
      reasonZh: '該貨艙分區目前已無包裹',
    };
  }

  const popped = stack[stack.length - 1]!;
  const remaining = stack.slice(0, stack.length - 1);
  const nextCurb = zone === 'curbside_door' ? remaining : state.curbsideLifoStack;
  const nextRear =
    zone === 'rear_tailgate' ? remaining : state.rearTailgateLifoStack;
  const masses = recomputeCargoMasses(
    nextCurb,
    nextRear,
    state.coldBox,
    state.trolley.stowedInRearBay,
  );

  return {
    ok: true,
    state: {
      ...state,
      curbsideLifoStack: nextCurb,
      rearTailgateLifoStack: nextRear,
      ...masses,
    },
    parcel: popped,
    reasonZh: `已從${zone === 'curbside_door' ? '側滑門區' : '後尾門區'}取出最外層LIFO包裹`,
  };
}

export function retrieveColdBoxParcelById(
  state: VehicleCargoBayState,
  trackingId: string,
): CargoMutationResult {
  if (!state.coldBox.installed) {
    return { ok: false, state, reasonZh: '未安裝蓄冷保冷箱' };
  }
  const idx = state.coldBox.parcels.findIndex((p) => p.trackingId === trackingId);
  if (idx < 0) {
    return { ok: false, state, reasonZh: '蓄冷保冷箱內找不到指定單號包裹' };
  }
  const found = state.coldBox.parcels[idx]!;
  const nextParcels = state.coldBox.parcels.filter((_, i) => i !== idx);
  const nextCold: EutecticColdBoxState = {
    ...state.coldBox,
    parcels: nextParcels,
  };
  const masses = recomputeCargoMasses(
    state.curbsideLifoStack,
    state.rearTailgateLifoStack,
    nextCold,
    state.trolley.stowedInRearBay,
  );
  return {
    ok: true,
    state: {
      ...state,
      coldBox: nextCold,
      ...masses,
    },
    parcel: found,
    reasonZh: '已從蓄冷保冷箱取出低溫包裹',
  };
}

/**
 * Auto-sorts dry-bay parcels into strict reverse-stop LIFO order so the earliest stops
 * sit at the top (end) of the curbside/rear stacks, incurring the 2-minute (120 s) penalty.
 */
export function autoSortCargoBayLifo(
  state: VehicleCargoBayState,
  stopSequenceById: Readonly<Record<string, number>>,
): CargoMutationResult {
  const allDry = [...state.curbsideLifoStack, ...state.rearTailgateLifoStack];
  allDry.sort((a, b) => {
    const seqA = stopSequenceById[a.stopId] ?? 999;
    const seqB = stopSequenceById[b.stopId] ?? 999;
    return seqB - seqA;
  });

  const curbsideCount = Math.min(
    COMPACT_VAN_SPEC.cargoCapacity.curbsideZoneSlots,
    allDry.length,
  );
  const rearSlice = allDry.slice(0, allDry.length - curbsideCount);
  const curbSlice = allDry.slice(allDry.length - curbsideCount);
  const masses = recomputeCargoMasses(
    curbSlice,
    rearSlice,
    state.coldBox,
    state.trolley.stowedInRearBay,
  );

  return {
    ok: true,
    state: {
      ...state,
      curbsideLifoStack: curbSlice,
      rearTailgateLifoStack: rearSlice,
      ...masses,
    },
    penaltySeconds: AUTO_SORT_PENALTY_SECONDS,
    reasonZh: '已完成全艙LIFO自動理貨排序（耗時2分鐘）',
  };
}

/** Starts deploying or stowing the collapsible 4-wheel hand trolley via the rear tailgate. */
export function requestCollapsibleTrolleyDeploy(
  state: VehicleCargoBayState,
  deploy: boolean,
): CargoMutationResult {
  if (state.doors.rear_tailgate.openRatio01 < 0.85) {
    return {
      ok: false,
      state,
      reasonZh: '需先掀開上掀式後尾門(開度>=85%)才能收放折疊手推車',
    };
  }
  return {
    ok: true,
    state: {
      ...state,
      trolley: {
        ...state.trolley,
        targetDeployed: deploy,
      },
    },
    reasonZh: deploy ? '開始從後艙拉出折疊手推車' : '開始將折疊手推車摺疊收回後艙',
  };
}

/**
 * Advances door animations (0..1), trolley 1.5 s deploy/stow progress, and eutectic cold-box
 * thermal drift (insulated hold vs door-open +5°C/min spike).
 */
export function stepVehicleCargoBay(
  state: VehicleCargoBayState,
  dtSeconds: number,
  ambientTempC: number = 28.0,
): VehicleCargoBayState {
  if (dtSeconds <= 0) {
    return state;
  }

  const nextDoors: Record<CargoDoorId, DoorAnimationState> = {
    curbside_right_sliding: state.doors.curbside_right_sliding,
    street_left_sliding: state.doors.street_left_sliding,
    rear_tailgate: state.doors.rear_tailgate,
  };

  for (const doorId of [
    'curbside_right_sliding',
    'street_left_sliding',
    'rear_tailgate',
  ] as const) {
    const dState = state.doors[doorId];
    const spec = COMPACT_VAN_SPEC.doors[doorId];
    if (dState.phase === 'opening') {
      const nextRatio = Math.min(
        1,
        Number((dState.openRatio01 + dtSeconds / spec.openDurationSec).toFixed(5)),
      );
      nextDoors[doorId] = {
        doorId,
        openRatio01: nextRatio,
        phase: nextRatio >= 1 ? 'open' : 'opening',
      };
    } else if (dState.phase === 'closing') {
      const nextRatio = Math.max(
        0,
        Number((dState.openRatio01 - dtSeconds / spec.closeDurationSec).toFixed(5)),
      );
      nextDoors[doorId] = {
        doorId,
        openRatio01: nextRatio,
        phase: nextRatio <= 0 ? 'closed' : 'closing',
      };
    }
  }

  let nextTrolley = state.trolley;
  if (nextDoors.rear_tailgate.openRatio01 >= 0.85) {
    const delta = dtSeconds / TROLLEY_DEPLOY_DURATION_SEC;
    if (state.trolley.targetDeployed && state.trolley.transitionProgress01 < 1) {
      const prog = Math.min(
        1,
        Number((state.trolley.transitionProgress01 + delta).toFixed(5)),
      );
      nextTrolley = {
        ...state.trolley,
        transitionProgress01: prog,
        stowedInRearBay: prog < 1,
      };
    } else if (
      !state.trolley.targetDeployed &&
      state.trolley.transitionProgress01 > 0
    ) {
      const prog = Math.max(
        0,
        Number((state.trolley.transitionProgress01 - delta).toFixed(5)),
      );
      nextTrolley = {
        ...state.trolley,
        transitionProgress01: prog,
        stowedInRearBay: prog <= 0,
      };
    }
  }

  let nextColdBox = state.coldBox;
  if (state.coldBox.installed && ambientTempC > state.coldBox.internalTempC) {
    const maxDoorExposure = Math.max(
      nextDoors.rear_tailgate.openRatio01 * 1.0,
      nextDoors.curbside_right_sliding.openRatio01 * 0.45,
      nextDoors.street_left_sliding.openRatio01 * 0.45,
    );
    const activeExposure = state.coldBox.lidOpen
      ? Math.max(0.65, maxDoorExposure)
      : maxDoorExposure * 0.25;

    const effectiveRateDegPerSec =
      state.coldBox.insulatedDriftDegCPerSec +
      activeExposure *
        (state.coldBox.openDoorDriftDegCPerSec -
          state.coldBox.insulatedDriftDegCPerSec);

    const nextInternalTempC = Math.min(
      ambientTempC,
      Number(
        (
          state.coldBox.internalTempC +
          effectiveRateDegPerSec * dtSeconds
        ).toFixed(4),
      ),
    );

    const updatedColdParcels = state.coldBox.parcels.map((p) => ({
      ...p,
      currentTempC: Math.min(
        ambientTempC,
        Number(
          (
            p.currentTempC +
            Math.max(0, nextInternalTempC - state.coldBox.internalTempC) * 0.85
          ).toFixed(4),
        ),
      ),
    }));

    nextColdBox = {
      ...state.coldBox,
      internalTempC: nextInternalTempC,
      parcels: updatedColdParcels,
    };
  }

  const warmUninsulated = (p: ParcelItem): ParcelItem => {
    if (p.tempTier === 'ambient' || p.currentTempC >= ambientTempC) {
      return p;
    }
    const nextTemp = Math.min(
      ambientTempC,
      Number((p.currentTempC + 0.12 * dtSeconds).toFixed(4)),
    );
    return { ...p, currentTempC: nextTemp };
  };

  const nextCurb = state.curbsideLifoStack.map(warmUninsulated);
  const nextRear = state.rearTailgateLifoStack.map(warmUninsulated);
  const masses = recomputeCargoMasses(
    nextCurb,
    nextRear,
    nextColdBox,
    nextTrolley.stowedInRearBay,
  );

  return {
    curbsideLifoStack: nextCurb,
    rearTailgateLifoStack: nextRear,
    coldBox: nextColdBox,
    trolley: nextTrolley,
    doors: nextDoors,
    ...masses,
  };
}
