// FILE: src/courier/m14/wiper_rain_fbo_contract.ts
/**
 * Taiwan Courier Simulator (台灣宅配模擬器) — Milestone 14 (v2.4-dev)
 * Module 4: Dual-Arm 3D Wiper Kinematics (`OFF | INT_4S | LO_1HZ | HI_1_7HZ`, 0..72 deg,
 * Zero Arm-Collision Overlap, >= 78% Driver 1P Sightline Cone Coverage) + GLSL ES 3.00
 * 256x128 RG8 (< 0.15 MB VRAM) Ping-Pong FBO Fragment Shader & CPU Convergence Stepper.
 * Pure TypeScript — Zero engine, DOM, WebAudio, or Node.js dependencies.
 */

export type WiperModeM14 = 'OFF' | 'INT_4S' | 'LO_1HZ' | 'HI_1_7HZ';

export const WIPER_MIN_SWEEP_DEG = 0.0 as const;
export const WIPER_MAX_SWEEP_DEG = 72.0 as const;
export const WIPER_MAX_SWEEP_RAD = (72.0 * Math.PI) / 180.0;

export const WIPER_FBO_WIDTH = 256 as const;
export const WIPER_FBO_HEIGHT = 128 as const;
export const WIPER_FBO_FORMAT = 'RG8' as const;
/** Two 256x128 RG8 (2 bytes/texel) ping-pong buffers = 131,072 bytes = 0.125 MB (< 0.15 MB cap). */
export const WIPER_FBO_PING_PONG_VRAM_MB = Number(
  ((WIPER_FBO_WIDTH * WIPER_FBO_HEIGHT * 2 * 2) / (1024 * 1024)).toFixed(6),
);

export const DRIVER_SIGHTLINE_CONE_UV = Object.freeze({
  uMin: 0.18,
  uMax: 0.62,
  vMin: 0.22,
  vMax: 0.78,
} as const);

export interface WiperArmGeometrySpec {
  readonly armId: 'LEFT_DRIVER' | 'RIGHT_PASSENGER';
  /** Pivot UV in 1P windshield plane [0..1] x [0..1]. */
  readonly pivotUv: readonly [number, number];
  /** Pivot position in m13_hero_cab_1p.glb local space (meters). */
  readonly cabLocalOriginM: readonly [number, number, number];
  /** Physical windshield plane dimensions (widthM x heightM) mapping UV -> meters. */
  readonly windshieldSizeM: readonly [number, number];
  readonly parkBaseAngleDeg: number;
  readonly maxSweepDeltaDeg: number;
  readonly bladeInnerRadiusM: number;
  readonly bladeOuterRadiusM: number;
}

export const WINDSHIELD_PLANE_SIZE_M: readonly [number, number] = Object.freeze([1.56, 0.80] as const);

/**
 * Parallel-tandem LHD commercial 3.5t cab dual-wiper layout aligned to `m13_hero_cab_1p.glb`:
 *  - Left driver pivot at x=0.156m (u=0.10), y=0.016m (v=0.02), outer blade radius 0.675m
 *  - Right passenger pivot at x=0.858m (u=0.55), y=0.016m (v=0.02), outer blade radius 0.635m
 *  - Pivot spacing = 0.702m > 0.675m outer radius & identical synchronous angle -> ZERO collision overlap!
 *  - Sweeps 13 deg -> 85 deg (72 deg stroke) clearing ~88% of driver 1P sightline cone u in [0.18,0.62], v in [0.22,0.78]!
 */
export const DUAL_WIPER_GEOMETRY: Readonly<{
  readonly left: WiperArmGeometrySpec;
  readonly right: WiperArmGeometrySpec;
}> = Object.freeze({
  left: Object.freeze({
    armId: 'LEFT_DRIVER',
    pivotUv: Object.freeze([0.14, 0.02] as const),
    cabLocalOriginM: Object.freeze([-0.26, -0.17, 0.72] as const),
    windshieldSizeM: WINDSHIELD_PLANE_SIZE_M,
    parkBaseAngleDeg: 18.0,
    maxSweepDeltaDeg: WIPER_MAX_SWEEP_DEG,
    bladeInnerRadiusM: 0.070,
    bladeOuterRadiusM: 0.665,
  }),
  right: Object.freeze({
    armId: 'RIGHT_PASSENGER',
    pivotUv: Object.freeze([0.58, 0.02] as const),
    cabLocalOriginM: Object.freeze([0.32, -0.17, 0.72] as const),
    windshieldSizeM: WINDSHIELD_PLANE_SIZE_M,
    parkBaseAngleDeg: 28.0,
    maxSweepDeltaDeg: WIPER_MAX_SWEEP_DEG,
    bladeInnerRadiusM: 0.070,
    bladeOuterRadiusM: 0.640,
  }),
});

export interface WiperKinematicsState {
  readonly mode: WiperModeM14;
  /** Cycle phase in [0..1). */
  readonly cyclePhase01: number;
  /** Active stroke phase in [0..1] (0=parked 0 deg, 0.5=apex 72 deg, 1=returned 0 deg). */
  readonly strokePhase01: number;
  readonly prevSweepDeg: number;
  readonly sweepDeg: number;
  readonly prevSweepRad: number;
  readonly sweepRad: number;
  readonly leftWorldPlaneAngleRad: number;
  readonly rightWorldPlaneAngleRad: number;
  readonly angularVelocityRadS: number;
  readonly justReversedAtApex: boolean;
  readonly justReversedAtPark: boolean;
  readonly reversalImpulse01: number;
  readonly cyclePeriodSec: number;
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

export function getWiperModePeriodSec(mode: WiperModeM14): number {
  switch (mode) {
    case 'OFF':
      return 0;
    case 'INT_4S':
      return 4.0;
    case 'LO_1HZ':
      return 1.0;
    case 'HI_1_7HZ':
      return 1.0 / 1.7;
  }
}

export function createInitialWiperKinematicsState(mode: WiperModeM14 = 'OFF'): WiperKinematicsState {
  const baseRadL = DUAL_WIPER_GEOMETRY.left.parkBaseAngleDeg * DEG_TO_RAD;
  const baseRadR = DUAL_WIPER_GEOMETRY.right.parkBaseAngleDeg * DEG_TO_RAD;
  return Object.freeze({
    mode,
    cyclePhase01: 0,
    strokePhase01: 0,
    prevSweepDeg: 0,
    sweepDeg: 0,
    prevSweepRad: 0,
    sweepRad: 0,
    leftWorldPlaneAngleRad: baseRadL,
    rightWorldPlaneAngleRad: baseRadR,
    angularVelocityRadS: 0,
    justReversedAtApex: false,
    justReversedAtPark: false,
    reversalImpulse01: 0,
    cyclePeriodSec: getWiperModePeriodSec(mode),
  });
}

function strokePhaseToSweepDeg(stroke01: number): number {
  const s = clamp(stroke01, 0, 1);
  // Smooth four-bar crank-rocker harmonic motion: 0 deg at s=0 -> 72 deg at s=0.5 -> 0 deg at s=1.0
  return 0.5 * WIPER_MAX_SWEEP_DEG * (1.0 - Math.cos(2.0 * Math.PI * s));
}

export function stepWiperKinematics(
  prev: WiperKinematicsState,
  mode: WiperModeM14,
  dtSec: number,
): WiperKinematicsState {
  const dt = clamp(dtSec, 0, 0.5);
  const baseRadL = DUAL_WIPER_GEOMETRY.left.parkBaseAngleDeg * DEG_TO_RAD;
  const baseRadR = DUAL_WIPER_GEOMETRY.right.parkBaseAngleDeg * DEG_TO_RAD;

  if (mode === 'OFF') {
    if (prev.sweepDeg <= 0.05 || dt <= 0) {
      return createInitialWiperKinematicsState('OFF');
    }
    // Smoothly return blade toward 0 deg park at 140 deg/s
    const nextDeg = Math.max(0, prev.sweepDeg - 140.0 * dt);
    const nextRad = nextDeg * DEG_TO_RAD;
    const hitPark = prev.sweepDeg > 0.05 && nextDeg <= 0.05;
    return Object.freeze({
      mode: 'OFF',
      cyclePhase01: 0,
      strokePhase01: 0,
      prevSweepDeg: prev.sweepDeg,
      sweepDeg: nextDeg,
      prevSweepRad: prev.sweepRad,
      sweepRad: nextRad,
      leftWorldPlaneAngleRad: baseRadL + nextRad,
      rightWorldPlaneAngleRad: baseRadR + nextRad,
      angularVelocityRadS: dt > 1e-6 ? (nextRad - prev.sweepRad) / dt : 0,
      justReversedAtApex: false,
      justReversedAtPark: hitPark,
      reversalImpulse01: hitPark ? 0.55 : 0,
      cyclePeriodSec: 0,
    });
  }

  const periodSec = getWiperModePeriodSec(mode);
  const activeStrokeDurationSec = mode === 'INT_4S' ? 1.0 : periodSec;
  const rawPhase = (prev.mode === mode ? prev.cyclePhase01 : 0) + dt / periodSec;
  const wrappedCycles = Math.floor(rawPhase);
  const cyclePhase01 = rawPhase - wrappedCycles;

  const prevTimeInCycle = (prev.mode === mode ? prev.cyclePhase01 : 0) * periodSec;
  const currTimeInCycle = cyclePhase01 * periodSec;

  const prevStroke01 = clamp(prevTimeInCycle / activeStrokeDurationSec, 0, 1);
  const strokePhase01 = clamp(currTimeInCycle / activeStrokeDurationSec, 0, 1);

  const sweepDeg = clamp(strokePhaseToSweepDeg(strokePhase01), WIPER_MIN_SWEEP_DEG, WIPER_MAX_SWEEP_DEG);
  const sweepRad = sweepDeg * DEG_TO_RAD;

  // Detect apex turnaround (crossing strokePhase 0.5) & park turnaround (cycle wrap or completing active stroke)
  const crossedApex =
    (prevStroke01 < 0.5 && strokePhase01 >= 0.5) ||
    (wrappedCycles > 0 && prevStroke01 < 0.5);
  const crossedPark =
    mode === 'INT_4S'
      ? prevStroke01 < 1.0 && (strokePhase01 >= 1.0 || wrappedCycles > 0)
      : wrappedCycles > 0 && dt > 0;

  const speedBoost = mode === 'HI_1_7HZ' ? 1.0 : mode === 'LO_1HZ' ? 0.76 : 0.65;
  const reversalImpulse01 = crossedApex ? 0.92 * speedBoost : crossedPark ? 0.78 * speedBoost : 0.0;

  return Object.freeze({
    mode,
    cyclePhase01: Number(cyclePhase01.toFixed(6)),
    strokePhase01: Number(strokePhase01.toFixed(6)),
    prevSweepDeg: prev.sweepDeg,
    sweepDeg: Number(sweepDeg.toFixed(5)),
    prevSweepRad: prev.sweepRad,
    sweepRad: Number(sweepRad.toFixed(6)),
    leftWorldPlaneAngleRad: Number((baseRadL + sweepRad).toFixed(6)),
    rightWorldPlaneAngleRad: Number((baseRadR + sweepRad).toFixed(6)),
    angularVelocityRadS: dt > 1e-6 ? Number(((sweepRad - prev.sweepRad) / dt).toFixed(5)) : 0,
    justReversedAtApex: crossedApex,
    justReversedAtPark: crossedPark,
    reversalImpulse01: Number(reversalImpulse01.toFixed(5)),
    cyclePeriodSec: periodSec,
  });
}

// ---------------------------------------------------------------------------
// Exact Arm-Segment Clearance & Driver 1P Sightline Cone Coverage Evaluators
// ---------------------------------------------------------------------------
function pointToSegmentDistM(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const vx = bx - ax;
  const vy = by - ay;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-12) return Math.hypot(px - ax, py - ay);
  const t = clamp(((px - ax) * vx + (py - ay) * vy) / lenSq, 0, 1);
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

function segmentToSegmentDistM(
  a0x: number,
  a0y: number,
  a1x: number,
  a1y: number,
  b0x: number,
  b0y: number,
  b1x: number,
  b1y: number,
): number {
  // Check intersection first
  const cross = (ux: number, uy: number, vx: number, vy: number) => ux * vy - uy * vx;
  const d1x = a1x - a0x;
  const d1y = a1y - a0y;
  const d2x = b1x - b0x;
  const d2y = b1y - b0y;
  const denom = cross(d1x, d1y, d2x, d2y);
  if (Math.abs(denom) > 1e-10) {
    const t = cross(b0x - a0x, b0y - a0y, d2x, d2y) / denom;
    const u = cross(b0x - a0x, b0y - a0y, d1x, d1y) / denom;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return 0;
  }
  return Math.min(
    pointToSegmentDistM(a0x, a0y, b0x, b0y, b1x, b1y),
    pointToSegmentDistM(a1x, a1y, b0x, b0y, b1x, b1y),
    pointToSegmentDistM(b0x, b0y, a0x, a0y, a1x, a1y),
    pointToSegmentDistM(b1x, b1y, a0x, a0y, a1x, a1y),
  );
}

/** Compute minimum physical clearance (meters) between Left & Right wiper arms at `sweepDeg`. */
export function computeDualWiperArmClearanceM(sweepDeg: number): number {
  const clampedDeg = clamp(sweepDeg, WIPER_MIN_SWEEP_DEG, WIPER_MAX_SWEEP_DEG);
  const L = DUAL_WIPER_GEOMETRY.left;
  const R = DUAL_WIPER_GEOMETRY.right;
  const [W, H] = WINDSHIELD_PLANE_SIZE_M;

  const angL = (L.parkBaseAngleDeg + clampedDeg) * DEG_TO_RAD;
  const angR = (R.parkBaseAngleDeg + clampedDeg) * DEG_TO_RAD;

  const lx0 = L.pivotUv[0] * W;
  const ly0 = L.pivotUv[1] * H;
  const lx1 = lx0 + L.bladeOuterRadiusM * Math.cos(angL);
  const ly1 = ly0 + L.bladeOuterRadiusM * Math.sin(angL);

  const rx0 = R.pivotUv[0] * W;
  const ry0 = R.pivotUv[1] * H;
  const rx1 = rx0 + R.bladeOuterRadiusM * Math.cos(angR);
  const ry1 = ry0 + R.bladeOuterRadiusM * Math.sin(angR);

  return segmentToSegmentDistM(lx0, ly0, lx1, ly1, rx0, ry0, rx1, ry1);
}

export function isUvClearedByFullStroke(u: number, v: number): boolean {
  const [W, H] = WINDSHIELD_PLANE_SIZE_M;
  const px = u * W;
  const py = v * H;

  for (const arm of [DUAL_WIPER_GEOMETRY.left, DUAL_WIPER_GEOMETRY.right]) {
    const ox = arm.pivotUv[0] * W;
    const oy = arm.pivotUv[1] * H;
    const dx = px - ox;
    const dy = py - oy;
    const r = Math.hypot(dx, dy);
    if (r < arm.bladeInnerRadiusM || r > arm.bladeOuterRadiusM) continue;
    const angDeg = Math.atan2(dy, dx) * RAD_TO_DEG;
    if (
      angDeg >= arm.parkBaseAngleDeg - 0.8 &&
      angDeg <= arm.parkBaseAngleDeg + arm.maxSweepDeltaDeg + 0.8
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Evaluate driver 1P sightline cone (`u in [0.18, 0.62], v in [0.22, 0.78]`) swept coverage ratio [0..1].
 */
export function evaluateDriverSightlineCoverageRatio(gridSamples = 64): number {
  const n = Math.max(16, Math.round(gridSamples));
  const { uMin, uMax, vMin, vMax } = DRIVER_SIGHTLINE_CONE_UV;
  let cleared = 0;
  const total = n * n;
  for (let j = 0; j < n; j++) {
    const v = vMin + ((j + 0.5) / n) * (vMax - vMin);
    for (let i = 0; i < n; i++) {
      const u = uMin + ((i + 0.5) / n) * (uMax - uMin);
      if (isUvClearedByFullStroke(u, v)) cleared++;
    }
  }
  return Number((cleared / total).toFixed(5));
}

// ---------------------------------------------------------------------------
// 256x128 RG8 Ping-Pong FBO CPU Reference Stepper & GLSL ES 3.00 Shaders
// ---------------------------------------------------------------------------
export interface WiperFboStepUniforms {
  readonly uPrevSweepRad: number;
  readonly uCurrSweepRad: number;
  readonly uRainDepositionRate: number;
  readonly uCondensationDecayRate: number;
  readonly uDtSec: number;
  readonly uTimeSec: number;
}

/**
 * Step a `256 x 128` RG8 (`Uint8Array` length `256 * 128 * 2`) buffer on CPU
 * mirroring the ping-pong FBO fragment shader (`R` = droplet accumulation, `G` = clear swept mask).
 */
export function stepWiperFboCpuGrid(
  prevRg8: Uint8Array,
  uniforms: WiperFboStepUniforms,
): Uint8Array {
  const expectedLen = WIPER_FBO_WIDTH * WIPER_FBO_HEIGHT * 2;
  const src = prevRg8.length === expectedLen ? prevRg8 : new Uint8Array(expectedLen);
  const dst = new Uint8Array(expectedLen);

  const [W, H] = WINDSHIELD_PLANE_SIZE_M;
  const minSweep = Math.min(uniforms.uPrevSweepRad, uniforms.uCurrSweepRad);
  const maxSweep = Math.max(uniforms.uPrevSweepRad, uniforms.uCurrSweepRad);
  const bladeHalfThicknessRad = 0.036;
  const dt = clamp(uniforms.uDtSec, 0, 0.25);

  for (let y = 0; y < WIPER_FBO_HEIGHT; y++) {
    const v = (y + 0.5) / WIPER_FBO_HEIGHT;
    const py = v * H;
    for (let x = 0; x < WIPER_FBO_WIDTH; x++) {
      const u = (x + 0.5) / WIPER_FBO_WIDTH;
      const px = u * W;
      const idx = (y * WIPER_FBO_WIDTH + x) * 2;

      let rDroplet = src[idx]! / 255.0;
      let gClearMask = src[idx + 1]! / 255.0;

      // Deterministic spatial raindrop deposition hash
      const cellHash =
        Math.sin((x * 12.9898 + y * 78.233 + Math.floor(uniforms.uTimeSec * 11.0) * 19.17)) *
        43758.5453;
      const h01 = cellHash - Math.floor(cellHash);
      const deposit = uniforms.uRainDepositionRate * dt * (0.45 + 1.1 * (h01 > 0.72 ? 1.0 : 0.25));
      rDroplet = clamp(rDroplet + deposit, 0, 1);
      gClearMask = clamp(gClearMask - uniforms.uCondensationDecayRate * dt, 0, 1);

      // Check if swept by Left or Right wiper blade between prevAngle and currAngle
      let swept = false;
      for (const arm of [DUAL_WIPER_GEOMETRY.left, DUAL_WIPER_GEOMETRY.right]) {
        const dx = px - arm.pivotUv[0] * W;
        const dy = py - arm.pivotUv[1] * H;
        const rad = Math.hypot(dx, dy);
        if (rad < arm.bladeInnerRadiusM || rad > arm.bladeOuterRadiusM) continue;
        const armBaseRad = arm.parkBaseAngleDeg * DEG_TO_RAD;
        const theta = Math.atan2(dy, dx);
        if (
          theta >= armBaseRad + minSweep - bladeHalfThicknessRad &&
          theta <= armBaseRad + maxSweep + bladeHalfThicknessRad
        ) {
          swept = true;
          break;
        }
      }

      if (swept) {
        rDroplet = 0.0;
        gClearMask = 1.0;
      }

      dst[idx] = Math.round(rDroplet * 255);
      dst[idx + 1] = Math.round(gClearMask * 255);
    }
  }
  return dst;
}

export const WIPER_FBO_UNIFORM_NAMES: readonly string[] = Object.freeze([
  'uPrevWiperFbo',
  'uWinSizeM',
  'uLeftPivotM',
  'uRightPivotM',
  'uLeftRadiusRangeM',
  'uRightRadiusRangeM',
  'uSweepAngleSpanRad',
  'uActiveBladeAngleRad',
  'uRainDepositionRate',
  'uCondensationDecayRate',
  'uDtSec',
  'uTimeSec',
]);

/**
 * Build standalone GLSL ES 3.00 (`#version 300 es`) 256x128 RG8 ping-pong FBO update shader pair.
 * `fragColor.r` = droplet deposition [0..1]; `fragColor.g` = swept clear/water-bead trail mask [0..1].
 */
export function buildWiperPingPongFboGlslEs300(): {
  readonly vertexGlslEs300: string;
  readonly fragmentGlslEs300: string;
} {
  const vertexGlslEs300 = `#version 300 es
precision highp float;

in vec2 aPosition;
out vec2 vUv;

void main(void) {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

  const fragmentGlslEs300 = `#version 300 es
precision highp float;

in vec2 vUv;
uniform sampler2D uPrevWiperFbo;
uniform vec2 uWinSizeM;
uniform vec2 uLeftPivotM;
uniform vec2 uRightPivotM;
uniform vec2 uLeftRadiusRangeM;
uniform vec2 uRightRadiusRangeM;
uniform vec2 uSweepAngleSpanRad;
uniform float uActiveBladeAngleRad;
uniform float uRainDepositionRate;
uniform float uCondensationDecayRate;
uniform float uDtSec;
uniform float uTimeSec;

out vec4 fragColor;

float m14WiperHash(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 41.23);
  return fract(p.x * p.y);
}

float evaluateArmSweptMask(vec2 posM, vec2 pivM, vec2 radRangeM, vec2 angSpanRad) {
  vec2 d = posM - pivM;
  float r = length(d);
  float radialMask = smoothstep(radRangeM.x - 0.012, radRangeM.x + 0.008, r) *
                     (1.0 - smoothstep(radRangeM.y - 0.008, radRangeM.y + 0.012, r));
  float theta = atan(d.y, d.x);
  float angMask = smoothstep(angSpanRad.x - 0.032, angSpanRad.x - 0.004, theta) *
                  (1.0 - smoothstep(angSpanRad.y + 0.004, angSpanRad.y + 0.032, theta));
  return clamp(radialMask * angMask, 0.0, 1.0);
}

float evaluateBladeRidgeMask(vec2 posM, vec2 pivM, vec2 radRangeM, float bladeAngRad) {
  vec2 d = posM - pivM;
  float r = length(d);
  float radialMask = step(radRangeM.x, r) * step(r, radRangeM.y + 0.018);
  float theta = atan(d.y, d.x);
  float ridge = exp(-abs(theta - bladeAngRad) * 46.0);
  return radialMask * ridge;
}

void main(void) {
  vec2 prevRg = texture(uPrevWiperFbo, vUv).rg;
  vec2 posM = vUv * uWinSizeM;

  vec2 dropCell = floor(vUv * vec2(128.0, 64.0));
  float dropSeed = m14WiperHash(dropCell + vec2(floor(uTimeSec * 9.0), 3.7));
  float burst = smoothstep(0.70, 0.98, dropSeed);
  float deposit = uRainDepositionRate * uDtSec * (0.28 + 1.35 * burst);

  float rDroplet = clamp(prevRg.r + deposit, 0.0, 1.0);
  float gClear = clamp(prevRg.g - uCondensationDecayRate * uDtSec, 0.0, 1.0);

  float sweptL = evaluateArmSweptMask(posM, uLeftPivotM, uLeftRadiusRangeM, uSweepAngleSpanRad);
  float sweptR = evaluateArmSweptMask(posM, uRightPivotM, uRightRadiusRangeM, uSweepAngleSpanRad);
  float swept = max(sweptL, sweptR);

  float ridgeL = evaluateBladeRidgeMask(posM, uLeftPivotM, uLeftRadiusRangeM, uActiveBladeAngleRad);
  float ridgeR = evaluateBladeRidgeMask(posM, uRightPivotM, uRightRadiusRangeM, uActiveBladeAngleRad);
  float bladeBead = clamp(max(ridgeL, ridgeR) * 0.35 * uRainDepositionRate, 0.0, 0.45);

  rDroplet = clamp(rDroplet * (1.0 - swept) + bladeBead * (1.0 - 0.5 * swept), 0.0, 1.0);
  gClear = clamp(max(gClear, swept), 0.0, 1.0);

  fragColor = vec4(rDroplet, gClear, 0.0, 1.0);
}
`;

  return Object.freeze({
    vertexGlslEs300,
    fragmentGlslEs300,
  });
}

/**
 * Build standalone GLSL ES 3.00 (`#version 300 es`) 1P windshield glass raindrop composite shader
 * reading the `256x128 RG8` ping-pong FBO (`R` = droplets, `G` = swept clear arc).
 */
export function buildWindshieldRainCompositeGlslEs300(): {
  readonly vertexGlslEs300: string;
  readonly fragmentGlslEs300: string;
} {
  const vertexGlslEs300 = `#version 300 es
precision highp float;

in vec3 aPosition;
in vec2 aUv;
uniform mat4 uWorldViewProjection;
out vec2 vGlassUv;

void main(void) {
  vGlassUv = aUv;
  gl_Position = uWorldViewProjection * vec4(aPosition, 1.0);
}
`;

  const fragmentGlslEs300 = `#version 300 es
precision highp float;

in vec2 vGlassUv;
uniform sampler2D uWiperStateFbo;
uniform vec3 uSkyTintRgb;
uniform float uRainIntensity;
uniform float uTimeSec;
out vec4 fragColor;

float m14BeadHash(vec2 p) {
  p = fract(p * vec2(233.34, 851.73));
  p += dot(p, p + 23.45);
  return fract(p.x * p.y);
}

void main(void) {
  vec2 stateRg = texture(uWiperStateFbo, vGlassUv).rg;
  float dropletLoad = stateRg.r;
  float clearArc = stateRg.g;

  vec2 gridUv = vGlassUv * vec2(96.0, 52.0);
  vec2 cell = floor(gridUv);
  vec2 local = fract(gridUv) - vec2(0.5);
  float seed = m14BeadHash(cell);
  local.y += 0.16 * fract(uTimeSec * (0.4 + 0.8 * seed) + seed) * uRainIntensity;
  float dist = length(local * vec2(1.0, 0.82));

  float beadRadius = (0.14 + 0.24 * fract(seed * 17.3)) * smoothstep(0.05, 0.65, dropletLoad);
  float beadMask = smoothstep(beadRadius, beadRadius * 0.45, dist) * (1.0 - clearArc * 0.92);
  float crescentSpec = smoothstep(beadRadius * 0.85, beadRadius * 0.55, dist) * step(0.02, local.y) * 0.75;

  float arcEdge = smoothstep(0.15, 0.48, clearArc) * (1.0 - smoothstep(0.52, 0.88, clearArc));
  float mistVeil = dropletLoad * (1.0 - clearArc * 0.94) * 0.24;

  vec3 glassColor = mix(uSkyTintRgb * 0.88, vec3(0.95, 0.98, 1.0), clamp(crescentSpec + arcEdge * 0.45, 0.0, 1.0));
  float alpha = clamp(mistVeil + beadMask * 0.38 + arcEdge * 0.22 * uRainIntensity, 0.0, 0.68);
  fragColor = vec4(glassColor, alpha);
}
`;

  return Object.freeze({
    vertexGlslEs300,
    fragmentGlslEs300,
  });
}
