/**
 * Phase-4 Physical Yard Pickup & 3-Tier ETS2 Reverse-Bay Docking Evaluator.
 *
 * Pure TypeScript (zero DOM/Babylon dependencies):
 *  - Computes exact collision-free world poses for every East Taiwan depot's:
 *      1. Pickup / Easy Pull-Through Bay (`easyBay`, parallel to yard apron)
 *      2. Skilled Reverse-Bay Warehouse Loading Dock (`skilledBay`, offset beside
 *         warehouse roller doors, backed flush against concrete dock bumpers!)
 *  - Evaluates geometric alignment of a 40 ft semi-trailer inside a target bay:
 *      - `outside` -> White chevrons
 *      - `partial` -> Amber chevrons
 *      - `aligned` (|localX| <= 0.95 m, |localZ| <= 1.75 m, |yawDiff| <= 10°) -> Bright Green!
 *      - `perfect` (aligned AND |yawDiff| <= 4°) -> Bright Green + +30 XP Perfect Dock!
 */

import { wrapAngle, worldForwardFromYaw, worldRightFromYaw } from "../engine/coords";
import { TRAILER_OBB_LOCAL_Z_FROM_KINGPIN } from "../physics/vehiclePhysics";
import { getDepotLayoutSpec } from "./depotLayout";

export type DockingAlignState = "outside" | "partial" | "aligned" | "perfect";

export interface DepotPoseLike {
  readonly id: string;
  readonly elevation: number;
  readonly zoneCenter: { readonly x: number; readonly y: number; readonly z: number };
  readonly tangent: { readonly x: number; readonly z: number };
  readonly outward: { readonly x: number; readonly z: number };
  readonly yaw: number;
}

export interface DockingBayPose {
  readonly depotId: string;
  readonly kind: "pickup" | "easy_pull" | "skilled_reverse";
  /** World center of the 40 ft trailer target footprint. */
  readonly centerX: number;
  readonly centerY: number;
  readonly centerZ: number;
  /** Desired trailer forward heading (yaw in Babylon LH). */
  readonly yaw: number;
  /** Painted bay width (m) & length (m). */
  readonly widthM: number;
  readonly lengthM: number;
  /** World kingpin pose if a 40 ft trailer is centered ideally inside this bay. */
  readonly idealKingpinX: number;
  readonly idealKingpinZ: number;
}

export interface DockingEvaluation {
  readonly state: DockingAlignState;
  readonly localX: number;     // signed lateral offset (m), + right of bay
  readonly localZ: number;     // signed longitudinal offset (m), + forward of bay
  readonly yawDiffDeg: number; // absolute heading error (0..180 deg)
  readonly absSpeedKmh: number;
  readonly stopped: boolean;
  readonly readyToUncouple: boolean;
  readonly perfect: boolean;
  readonly colorHex: string;
  readonly guidanceZh: string;
}

export const DOCK_TOLERANCE_X_M = 0.95;
export const DOCK_TOLERANCE_Z_M = 1.75;
export const DOCK_TOLERANCE_YAW_DEG = 10.0;
export const DOCK_PERFECT_YAW_DEG = 4.0;
export const DOCK_MAX_STOP_SPEED_KMH = 0.8;

/** Compute world bay center & ideal kingpin pose from depot-local `(localFwd, localOut)` coordinates. */
function makeDepotBay(
  dep: DepotPoseLike,
  kind: DockingBayPose["kind"],
  localFwd: number,
  localOut: number,
  bayYaw: number,
  widthM = 3.8,
  lengthM = 14.2,
): DockingBayPose {
  const centerX = dep.zoneCenter.x + dep.tangent.x * localFwd + dep.outward.x * localOut;
  const centerZ = dep.zoneCenter.z + dep.tangent.z * localFwd + dep.outward.z * localOut;
  const fwd = worldForwardFromYaw(bayYaw);
  // trailerCenter = kingpin + fwd * TRAILER_OBB_LOCAL_Z_FROM_KINGPIN (-5.625 m)
  // => idealKingpin = center - fwd * TRAILER_OBB_LOCAL_Z_FROM_KINGPIN
  const idealKingpinX = centerX - fwd.x * TRAILER_OBB_LOCAL_Z_FROM_KINGPIN;
  const idealKingpinZ = centerZ - fwd.z * TRAILER_OBB_LOCAL_Z_FROM_KINGPIN;
  return {
    depotId: dep.id,
    kind,
    centerX,
    centerY: dep.elevation,
    centerZ,
    yaw: wrapAngle(bayYaw),
    widthM,
    lengthM,
    idealKingpinX,
    idealKingpinZ,
  };
}

/**
 * Return all 3 operational bays for an East Taiwan logistics depot:
 *  - `pickupBay`: apron pickup bay where Freight Market trailers wait on landing gear
 *  - `easyBay`: Tier [2] straight pull-through delivery bay on the concrete apron
 *  - `skilledBay`: Tier [1] Skilled Reverse-Bay Warehouse Loading Dock (offset at
 *    localFwd=+15.5, localOut=+2.9, backed up against concrete dock bumpers at +23.2!)
 */
export function getDepotBays(dep: DepotPoseLike): {
  pickupBay: DockingBayPose;
  easyBay: DockingBayPose;
  skilledBay: DockingBayPose;
} {
  // Phase 8: each of the 8 depots has its own distinct footprint and a true
  // 90° perpendicular dock bay derived from the dock face / open door spec in
  // `depotLayout.ts`. The trailer backs straight into an open recessed dock
  // doorway fitted with rubber bumpers and a steel dock leveler.
  const spec = getDepotLayoutSpec(dep.id);
  const pickupBay = makeDepotBay(
    dep, "pickup",
    spec.bays.pickup.f, spec.bays.pickup.o,
    wrapAngle(dep.yaw + spec.bays.pickup.yawOff),
    3.8, 14.2,
  );
  const easyBay = makeDepotBay(
    dep, "easy_pull",
    spec.bays.easy.f, spec.bays.easy.o,
    wrapAngle(dep.yaw + spec.bays.easy.yawOff),
    4.0, 14.6,
  );
  const skilledBay = makeDepotBay(
    dep, "skilled_reverse",
    spec.bays.skilled.f, spec.bays.skilled.o,
    wrapAngle(dep.yaw + spec.bays.skilled.yawOff),
    3.9, 14.2,
  );
  return { pickupBay, easyBay, skilledBay };
}

/**
 * Compute world center XZ of a 40 ft trailer from its kingpin XZ and yaw.
 */
export function getTrailerCenterWorld(
  trailerKingpinX: number,
  trailerKingpinZ: number,
  trailerYaw: number,
): { x: number; z: number } {
  const fwd = worldForwardFromYaw(trailerYaw);
  return {
    x: trailerKingpinX + fwd.x * TRAILER_OBB_LOCAL_Z_FROM_KINGPIN,
    z: trailerKingpinZ + fwd.z * TRAILER_OBB_LOCAL_Z_FROM_KINGPIN,
  };
}

/**
 * Evaluate geometric alignment of a 40 ft trailer against a target docking bay.
 * Returns exact offsets, alignment tier (`outside / partial / aligned / perfect`),
 * bracket color (`White / Amber / Bright Green`), and zh-TW driver guidance.
 */
export function evaluateDocking(
  bay: DockingBayPose,
  trailerCenterX: number,
  trailerCenterZ: number,
  trailerYaw: number,
  speedKmh: number,
): DockingEvaluation {
  const dx = trailerCenterX - bay.centerX;
  const dz = trailerCenterZ - bay.centerZ;
  const fwd = worldForwardFromYaw(bay.yaw);
  const right = worldRightFromYaw(bay.yaw);

  const localX = dx * right.x + dz * right.z;
  const localZ = dx * fwd.x + dz * fwd.z;
  const yawDiffDeg = (Math.abs(wrapAngle(trailerYaw - bay.yaw)) * 180) / Math.PI;
  const absSpeedKmh = Math.abs(speedKmh);
  const stopped = absSpeedKmh < DOCK_MAX_STOP_SPEED_KMH;

  const posOk = Math.abs(localX) <= DOCK_TOLERANCE_X_M && Math.abs(localZ) <= DOCK_TOLERANCE_Z_M;
  const yawOk = yawDiffDeg <= DOCK_TOLERANCE_YAW_DEG;

  let state: DockingAlignState = "outside";
  if (posOk && yawOk) {
    state = yawDiffDeg <= DOCK_PERFECT_YAW_DEG ? "perfect" : "aligned";
  } else if (Math.abs(localX) <= 2.6 && Math.abs(localZ) <= 4.8 && yawDiffDeg <= 36) {
    state = "partial";
  }

  const perfect = state === "perfect";
  const readyToUncouple = (state === "aligned" || state === "perfect") && stopped;

  const colorHex = state === "aligned" || state === "perfect"
    ? "#26eb78"
    : state === "partial"
      ? "#ffb32c"
      : "#eef5ff";

  let guidanceZh: string;
  if (readyToUncouple) {
    guidanceZh = perfect
      ? "✅ 完美入庫 (≤4°) — 按 T 脫鉤交貨！"
      : "✅ 對準完成 — 按 T 脫鉤交貨 (Press T to uncouple & deliver)";
  } else if (state === "aligned" || state === "perfect") {
    guidanceZh = "🛑 位置已對準 — 請完全煞停後按 T 脫鉤交貨";
  } else if (state === "partial") {
    if (yawDiffDeg > DOCK_TOLERANCE_YAW_DEG) {
      guidanceZh = `↻ 修正拖車角度（目前偏角 ${yawDiffDeg.toFixed(1)}°，需 ≤10°）`;
    } else if (Math.abs(localZ) > DOCK_TOLERANCE_Z_M) {
      guidanceZh = localZ > 0
        ? `⬅ 繼續緩慢倒車 ${Math.abs(localZ).toFixed(1)} m 入庫`
        : `➡ 稍微往前調整 ${Math.abs(localZ).toFixed(1)} m`;
    } else {
      guidanceZh = `↔ 左右微調 ${Math.abs(localX).toFixed(2)} m 對正車格`;
    }
  } else {
    guidanceZh = bay.kind === "skilled_reverse"
      ? "🔄 倒車入庫：對準倉庫月台防撞塊（可按 6 探頭 / 3 俯視 / F2 後視鏡）"
      : "🚚 駛入亮框卸貨車格並停正";
  }

  return {
    state,
    localX: +localX.toFixed(2),
    localZ: +localZ.toFixed(2),
    yawDiffDeg: +yawDiffDeg.toFixed(1),
    absSpeedKmh: +absSpeedKmh.toFixed(1),
    stopped,
    readyToUncouple,
    perfect,
    colorHex,
    guidanceZh,
  };
}

/**
 * Phase 7 3D bay trigger green tolerance: the glowing ground frame flips from
 * amber (approaching) to bright green only when the trailer center is aligned
 * within ±0.4 m laterally and ±5° heading of the bay.
 */
export const BAY_TRIGGER_TOLERANCE_X_M = 0.4;
export const BAY_TRIGGER_TOLERANCE_YAW_DEG = 5.0;
export const BAY_TRIGGER_TOLERANCE_Z_M = 1.6;

export function isDockingTriggerAligned(ev: { localX: number; localZ: number; yawDiffDeg: number } | null | undefined): boolean {
  if (!ev) return false;
  return Math.abs(ev.localX) <= BAY_TRIGGER_TOLERANCE_X_M
    && Math.abs(ev.localZ) <= BAY_TRIGGER_TOLERANCE_Z_M
    && ev.yawDiffDeg <= BAY_TRIGGER_TOLERANCE_YAW_DEG;
}
