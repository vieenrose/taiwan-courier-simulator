/**
 * Phase 13 pure specifications & invariants shared by runtime systems, the
 * browser verification harness and tests/phase13.test.ts (zero Babylon/DOM deps).
 */

export interface Aabb2D {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

/** Phase 13 WP13.2: cascaded shadow + oriented contact-AO tuning constants. */
export const P13_SHADOW_SPEC = Object.freeze({
  highCascades: 2,
  mediumCascades: 2,
  highMapSize: 2048,
  cascadeLambda: 0.72,
  cascadeBlend: 0.12,
  contactAoFadeUnderDirectSun: true,
  contactAoDayAlpha: 0.42,
  contactAoNightAlpha: 0.84,
  contactAoTextureShape: "oriented-softbox",
});

/** Phase 13 WP13.2: merged GPU wheel-spray gating thresholds. */
export const P13_SPRAY_GATE = Object.freeze({
  minRainIntensity: 0.15,
  minWetness: 0.22,
  minSpeedMps: 7.5,
  mergedSystemCount: 1,
  maxParticlesHigh: 160,
});

export function shouldEmitWheelSpray(rainIntensity: number, wetness: number, speedMps: number, inTunnel = false): boolean {
  return !inTunnel
    && rainIntensity > P13_SPRAY_GATE.minRainIntensity
    && wetness > P13_SPRAY_GATE.minWetness
    && speedMps > P13_SPRAY_GATE.minSpeedMps;
}

/** Phase 13 WP13.1: night mirror exposure / ambient floor computation. */
export function computeMirrorExposure(nightFactor: number, rainIntensity: number): number {
  const n = Math.max(0, Math.min(1, Number.isFinite(nightFactor) ? nightFactor : 0));
  const r = Math.max(0, Math.min(1, Number.isFinite(rainIntensity) ? rainIntensity : 0));
  return 1.0 + n * 0.45 + r * 0.06;
}

export function computeMirrorAmbientFloor(nightFactor: number): number {
  const n = Math.max(0, Math.min(1, Number.isFinite(nightFactor) ? nightFactor : 0));
  return 0.010 + 0.032 * n;
}

/** Phase 13 WP13.1: projected headlight cookie spec. */
export const P13_HEADLIGHT_SPEC = Object.freeze({
  spotCount: 2,
  falloffTypeStandard: 3,
  exponent: 4,
  projectionCookieNearM: 0.8,
  projectionCookieFarM: 145,
  groundTriangles: 0,
});

/** Phase 13 WP13.3: shared tri-planar cliff shader spec. */
export const P13_CLIFF_SPEC = Object.freeze({
  sharedMaterialName: "taiwanTerrainSplatMat",
  triplanarAxes: 3,
  rockStrataBands: true,
  rockStrataNormalPerturb: true,
  greenRampDetail: true,
  perRockDraws: 0,
});

/** Phase 13 WP13.3: Chishang paddy layout invariants (226 terraces). */
export const P13_PADDY_SPEC = Object.freeze({
  expectedCells: 226,
  floodedReflectiveShader: true,
  organicContourJitter: true,
  flatnessMaxDeltaM: 0,
  ditchAabbMarginM: 0.55,
  bundGeometryUntouched: true,
  ditchGeometryUntouched: true,
});

/** Phase 13 WP13.3: coastal shoreline foam + instanced tetrapod spec. */
export const P13_COASTAL_SPEC = Object.freeze({
  tetrapodMasterName: "globalCoastalTetrapods",
  tetrapodMaterialName: "bridgeConcreteMat",
  foamBreakerTrains: 4,
  tiledFlatOcean: false,
});

export interface PaddyDitchInput {
  readonly x: number;
  readonly z: number;
  readonly lenM: number;
  readonly widthM: number;
  readonly yaw: number;
}

/** Build world-space AABBs around 水圳 concrete irrigation ditches (margin padded). */
export function computePaddyDitchAabbs(
  ditches: readonly PaddyDitchInput[],
  margin: number = P13_PADDY_SPEC.ditchAabbMarginM,
): Aabb2D[] {
  const out: Aabb2D[] = [];
  for (const d of ditches) {
    const alongX = Math.abs(Math.sin(d.yaw)) > 0.5;
    const hx = (alongX ? d.lenM : d.widthM) * 0.5 + margin;
    const hz = (alongX ? d.widthM : d.lenM) * 0.5 + margin;
    out.push({ minX: d.x - hx, maxX: d.x + hx, minZ: d.z - hz, maxZ: d.z + hz });
  }
  return out;
}

export function isPointInDitchAabb(x: number, z: number, aabbs: readonly Aabb2D[], margin = 0): boolean {
  for (const b of aabbs) {
    if (x >= b.minX - margin && x <= b.maxX + margin && z >= b.minZ - margin && z <= b.maxZ + margin) return true;
  }
  return false;
}

/** Count foliage/grass points that fall inside any 水圳 AABB (must be 0). */
export function countPointsInsideDitchAabbs(
  points: readonly { x: number; z: number }[],
  aabbs: readonly Aabb2D[],
): number {
  let n = 0;
  for (const p of points) if (isPointInDitchAabb(p.x, p.z, aabbs)) n++;
  return n;
}

/** Phase 13 WP13.3: deterministic horizontal-only paddy contour jitter hash. */
export function paddyContourHash(a: number, b: number, sd: number): number {
  let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(sd | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Phase 13 WP13.3: horizontal rock strata band function [0..1] (shared with shader tuning). */
export function rockStrataBand(y: number, phaseJitter = 0): number {
  return 0.5 + 0.5 * Math.sin(y * 0.34 + phaseJitter);
}
