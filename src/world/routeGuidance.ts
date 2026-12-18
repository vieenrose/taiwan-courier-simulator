/**
 * Phase 11 directed route-guidance evaluator (pure TypeScript, zero DOM/Babylon).
 *
 * Fixes the systemic false `請迴轉 U-turn 返回路線` prompt observed while driving
 * forward on valid ~/台11/台9/台11甲/台30 lanes:
 *  - Projects the rig onto the right-hand directed route polyline (windowed cursor
 *    with a full fallback scan when far off-route).
 *  - Derives the local directed spline tangent from the polyline chord (not a
 *    single fragile point look-ahead at junctions / route end).
 *  - Only raises `uTurn` when the rig genuinely faces opposite the directed travel
 *    tangent (`dot < -0.35`) for a sustained interval, or when it has overshot /
 *    missed a turn instruction into a side corridor.
 */

import { wrapAngle } from "../engine/coords";

export interface GuidancePolyPoint {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly distAlongRouteM: number;
}

export interface GuidanceInstruction {
  readonly action: "straight" | "left" | "right" | "arrive";
  readonly distanceAlongRouteM: number;
  readonly nodeNameZh: string;
  readonly nextRouteCode: string;
  readonly nextEdgeNameZh: string;
}

export interface RouteGuidanceState {
  cursor: number;
  wrongWaySec: number;
  progressM: number;
  bestIdx: number;
  bestDistM: number;
  routeDirYaw: number;
  yawDot: number;
  uTurn: boolean;
  missedJunction: boolean;
}

export interface RouteGuidanceResult extends RouteGuidanceState {
  readonly bestIdx: number;
  readonly progressM: number;
  readonly remainingM: number;
  readonly nextInstruction: GuidanceInstruction | null;
}

export function createRouteGuidanceState(): RouteGuidanceState {
  return {
    cursor: 0,
    wrongWaySec: 0,
    progressM: 0,
    bestIdx: 0,
    bestDistM: 0,
    routeDirYaw: 0,
    yawDot: 1,
    uTurn: false,
    missedJunction: false,
  };
}

export function resetRouteGuidanceState(st: RouteGuidanceState): void {
  st.cursor = 0;
  st.wrongWaySec = 0;
  st.progressM = 0;
  st.bestIdx = 0;
  st.bestDistM = 0;
  st.routeDirYaw = 0;
  st.yawDot = 1;
  st.uTurn = false;
  st.missedJunction = false;
}

/** Directed local tangent yaw at polyline index `idx` (chord-average, end-safe). */
export function directedRouteYawAt(poly: readonly GuidancePolyPoint[], idx: number): number {
  const n = poly.length;
  if (n === 0) return 0;
  if (n === 1) return poly[0].yaw;
  const i0 = Math.max(0, Math.min(n - 2, idx));
  const i1 = Math.min(n - 1, i0 + 1);
  const dx = poly[i1].x - poly[i0].x;
  const dz = poly[i1].z - poly[i0].z;
  if (Math.hypot(dx, dz) > 0.05) return Math.atan2(dx, dz);
  // Fallback to authored yaw when adjacent polyline points collapse (sharp switchback)
  return idx < n - 1 ? poly[idx].yaw : poly[n - 2].yaw;
}

/**
 * Evaluate guidance against the directed route polyline. Mutates `state` and returns
 * a snapshot used by SimSession for HUD/Route Advisor turn prompts.
 */
export function evaluateRouteGuidance(
  poly: readonly GuidancePolyPoint[],
  instructions: readonly GuidanceInstruction[],
  x: number,
  z: number,
  truckYaw: number,
  dtSec: number,
  state: RouteGuidanceState,
): RouteGuidanceResult {
  if (poly.length === 0) {
    state.uTurn = false;
    state.missedJunction = false;
    return {
      ...state,
      remainingM: 0,
      nextInstruction: null,
    };
  }

  // 1) Nearest polyline projection in a local window around the monotonic cursor.
  let bestIdx = Math.max(0, Math.min(poly.length - 1, state.cursor));
  let bestDistSq = Infinity;
  const lo = Math.max(0, state.cursor - 14);
  const hi = Math.min(poly.length - 1, state.cursor + 48);
  for (let i = lo; i <= hi; i++) {
    const dx = poly[i].x - x;
    const dz = poly[i].z - z;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestIdx = i;
    }
  }
  if (bestDistSq > 95 * 95) {
    for (let i = 0; i < poly.length; i++) {
      const dx = poly[i].x - x;
      const dz = poly[i].z - z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }
  }
  const bestDistM = Math.sqrt(bestDistSq);

  // 2) Directed local tangent along the route polyline (end-safe chord tangent).
  const routeDirYaw = directedRouteYawAt(poly, bestIdx);
  // If the rig is right at the route origin node and the first chord is tiny,
  // blend with the authored polyline yaw so spawn/teleport isn't flagged.
  const authoredYaw = poly[bestIdx].yaw;
  const yawDot = Math.cos(wrapAngle(truckYaw - routeDirYaw));
  const authoredDot = Math.cos(wrapAngle(truckYaw - authoredYaw));
  const effectiveDot = Math.max(yawDot, authoredDot);

  // 3) Sustained opposite direction (dot < -0.35) triggers U-turn; momentary
  //    heading wiggle at a junction does not.
  const opposite = effectiveDot < -0.35;
  const dt = Math.max(0, Math.min(0.5, Number.isFinite(dtSec) ? dtSec : 0));
  if (dt > 0) {
    if (opposite) state.wrongWaySec = Math.min(1.5, state.wrongWaySec + dt);
    else state.wrongWaySec = Math.max(0, state.wrongWaySec - dt * 2.8);
  }

  const progressM = poly[bestIdx].distAlongRouteM;
  const remainingM = Math.max(0, (poly[poly.length - 1]?.distAlongRouteM ?? progressM) - progressM);

  // 4) Next upcoming turn instruction ahead of current progress.
  let nextInstruction: GuidanceInstruction | null = null;
  for (const inst of instructions) {
    const dAhead = inst.distanceAlongRouteM - progressM;
    if (dAhead >= -2.5) {
      nextInstruction = inst;
      break;
    }
  }

  // 5) Missed active junction: a left/right turn was passed by 3–40 m while the
  //    rig is already off the directed polyline (overshot straight past the turn).
  let missedJunction = false;
  if (bestDistM > 8.5) {
    for (const inst of instructions) {
      if (inst.action !== "left" && inst.action !== "right") continue;
      const passedBy = progressM - inst.distanceAlongRouteM;
      if (passedBy > 3.0 && passedBy < 40.0) {
        missedJunction = true;
        break;
      }
    }
  }

  state.cursor = bestIdx;
  state.progressM = progressM;
  state.bestIdx = bestIdx;
  state.bestDistM = bestDistM;
  state.routeDirYaw = routeDirYaw;
  state.yawDot = effectiveDot;
  state.missedJunction = missedJunction;
  state.uTurn = state.wrongWaySec >= 0.24 || missedJunction;

  return {
    ...state,
    remainingM,
    nextInstruction,
  };
}
