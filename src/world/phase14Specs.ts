/**
 * Phase 14 pure specifications & invariants shared by runtime systems, the
 * browser verification harness (verify-phase14) and tests/phase14.test.ts.
 * Zero Babylon / DOM dependencies.
 */

import type { Aabb2D } from "./phase13Specs";

/** Phase 14 Commit 1 gate: CSM tuning (raise darkness out of 0.02 crush, tighter near bias). */
export const P14_SHADOW_SPEC = Object.freeze({
  darkness: 0.15,
  darknessMin: 0.12,
  darknessMax: 0.18,
  cascade0Bias: 0.00042,
  cascade0NormalBias: 0.022,
  cascade1Bias: 0.00078,
  cascade1NormalBias: 0.036,
  contactAoTireLift: 0.12,
  cascadeLambda: 0.72,
  cascadeBlend: 0.12,
});

/** Phase 14 Commit 1 gate: fine-mist rain / feathered wiper arc / mirror-sightline clear. */
export const P14_RAIN_SPEC = Object.freeze({
  maxDropRadiusPx: 3.35,
  wiperArcHalfAngleRad: 0.80,
  wiperArcFeatherPx: 7,
  mirrorZoneClearFraction: 0.56,
  oversizedDropTolerancePx: 0.25,
});

/** Phase 14 Commit 1 gate: crossed secondary swell breaks 1D horizontal ocean corduroy. */
export const P14_OCEAN_SPEC = Object.freeze({
  crossedSwell: true,
  swellComponentCount: 4,
  crossedSwellAngleDeg: 63,
  crossedSwellAmplitude: 0.26,
  tiledFlatOcean: false,
});

/** Phase 14 Commit 1 gate: paddy polygon exclusion (no trees/scrub inside flooded cells). */
export const P14_PADDY_SPEC = Object.freeze({
  excludeTreesFromPaddyPolygons: true,
  treesInsidePaddyPolygons: 0,
  scrubInsideFloodedPaddy: 0,
  polygonInsetM: 0.1,
});

/** Phase 14 Commit 1 gate: wet concrete aprons/shoulders share the wetness uniform. */
export const P14_WET_SPEC = Object.freeze({
  concreteStandardWet: true,
  shoulderGravelWet: true,
  apronRoughnessMax: 0.20,
  apronAlbedoDarkeningMin: 0.30,
  standardDarkeningMax: 0.80,
  shoulderSpecularBoostMin: 1.5,
});

/** Phase 14 Commit 1 reclamation targets vs 607c405 base peak (298 draws / 77 mats). */
export const P14_RECLAIM_SPEC = Object.freeze({
  basePeakDraws: 298,
  basePeakMats: 77,
  minDrawsFreed: 35,
  maxDrawsFreed: 50,
  minMatsFreed: 10,
  maxMatsFreed: 14,
  csmMaxActiveCasters: 19,
  hardPeakDraws: 350,
  hardPeakMats: 90,
  targetPeakDraws: 300,
  targetPeakMats: 80,
});

/** Phase 14 WP14.1: urban town corridor & enclosed garage / studio specs. */
export const P14_URBAN_SPEC = Object.freeze({
  arcadeRowsBuilt: true,
  convenienceLightboxes: true,
  overheadLanternsWarm: true,
  lowPolyHumanTriCount: 180,
  lowPolyHumanBoxCount: 15,
  lowPolyHumanPoses: 4,
  lowPolyHumanMaterial: "lowPolyHumanSilhouetteMat",
  enclosedGarageBays: 3,
  garageRearWalls: true,
  garageToolCabinets: true,
  garagePitGrates: true,
  garageRollUpDoorsProximity: true,
  configuratorStudioBackdrop: "enclosed-3bay-garage",
});

/** Phase 14 WP14.2: multi-sample diesel/retarder audio + tandem scrub physics. */
export const P14_AUDIO_PHYSICS_SPEC = Object.freeze({
  dieselLayers: 3,
  dieselCrossfade: true,
  turboWhistle: true,
  airBrakeBlowoff: true,
  indicatorRelayClicks: true,
  retarderStages: 3,
  retarderWhine: true,
  pureOscillatorFatigue: false,
  tandemScrubDockReversal: true,
  speedDependentUndersteer: true,
  tactileCabRollDamping: true,
  climbDelta16tVs35tPreserved: true,
  drivetrain12Speed: true,
});

/** Phase 14 WP14.3: ETS2 career depth. */
export const P14_CAREER_SPEC = Object.freeze({
  driverSpecialties: 5,
  specialtyIds: Object.freeze(["longDistance", "heavyOversize", "fragile", "coldChainUrgent", "ecoDriving"] as const),
  specialtyStingsUnique: true,
  hqTrendDays: 7,
  ownedTrailers: Object.freeze(["container40", "reefer", "lowbed"] as const),
  ownedTrailerLiveries: 4,
  cargoMarketContracts: true,
});

export interface PaddyCellRect {
  readonly x: number;
  readonly z: number;
  readonly halfW: number;
  readonly halfD: number;
  readonly water: boolean;
}

/** True when a world point lies inside a Chishang paddy polygon (inset margin allows bund rim). */
export function isPointInPaddyPolygon(
  x: number,
  z: number,
  cells: readonly PaddyCellRect[],
  insetM: number = P14_PADDY_SPEC.polygonInsetM,
): boolean {
  for (const c of cells) {
    const hw = Math.max(0, c.halfW - insetM);
    const hd = Math.max(0, c.halfD - insetM);
    if (Math.abs(x - c.x) <= hw && Math.abs(z - c.z) <= hd) return true;
  }
  return false;
}

export function countPointsInPaddyPolygons(
  points: readonly { x: number; z: number }[],
  cells: readonly PaddyCellRect[],
  insetM: number = P14_PADDY_SPEC.polygonInsetM,
): number {
  let n = 0;
  for (const p of points) if (isPointInPaddyPolygon(p.x, p.z, cells, insetM)) n++;
  return n;
}

export function countPointsInFloodedPaddyPolygons(
  points: readonly { x: number; z: number }[],
  cells: readonly PaddyCellRect[],
  insetM: number = P14_PADDY_SPEC.polygonInsetM,
): number {
  const flooded = cells.filter((c) => c.water);
  return countPointsInPaddyPolygons(points, flooded, insetM);
}

/** Phase 14 gate: verify the shared wetness response darkens concrete/shoulder and brightens specular. */
export function wetApronMatchesRoad(telemetry: {
  wetness: number;
  asphaltRoughness: number;
  asphaltAlbedoDarkening: number;
  apronRoughness: number;
  apronAlbedoDarkening: number;
  apronClearcoat: number;
  concreteStandardDarkening: number;
  shoulderStandardDarkening: number;
  shoulderSpecularBoost: number;
}): boolean {
  if (telemetry.wetness < 0.9) return true;
  return (
    telemetry.apronRoughness <= P14_WET_SPEC.apronRoughnessMax &&
    Math.abs(telemetry.apronRoughness - telemetry.asphaltRoughness) <= 0.08 &&
    telemetry.apronAlbedoDarkening <= 1 - P14_WET_SPEC.apronAlbedoDarkeningMin &&
    telemetry.apronClearcoat >= 0.7 &&
    telemetry.concreteStandardDarkening <= P14_WET_SPEC.standardDarkeningMax &&
    telemetry.shoulderStandardDarkening <= P14_WET_SPEC.standardDarkeningMax &&
    telemetry.shoulderSpecularBoost >= P14_WET_SPEC.shoulderSpecularBoostMin
  );
}
