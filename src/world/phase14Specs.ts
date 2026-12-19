/**
 * Phase 14 pure specifications & invariants shared by runtime systems, the
 * browser verification harness (verify-phase14) and tests/phase14.test.ts.
 * Zero Babylon / DOM dependencies.
 */

import type { Aabb2D } from "./phase13Specs";

/** Phase 14 Commit 1 gate: CSM tuning (raise darkness out of 0.02 crush, tighter near bias). */
export const P14_SHADOW_SPEC = Object.freeze({
  // Lower edge of the 0.12-0.18 gate band keeps Phase-5 A/B shadow contrast >2.5
  // while avoiding the Phase-13 0.02 black crush (verify-phase14 checks the band).
  darkness: 0.12,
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

/** Phase 14 WP14.2: pure understeer / tandem scrub / cab roll damping model. */
export const P14_PHYSICS_TUNING = Object.freeze({
  understeerMinFactor: 0.62,
  understeerSpeedGain: 0.16,
  understeerLateralGain: 0.12,
  understeerLoadGain: 0.05,
  understeerWetGain: 0.10,
  tandemScrubMaxN: 14500,
  tandemScrubReverseFactor: 1.0,
  tandemScrubForwardFactor: 0.25,
  tandemScrubYawDamp: 0.18,
  cabRollDamping: 11.8,
  cabRollStiffness: 36,
});

export function computeUndersteerFactor(opts: {
  speedMps: number;
  steerAngleRad: number;
  wetGripFactor: number;
  cargoTonnes: number;
}): number {
  const speed = Math.abs(Number.isFinite(opts.speedMps) ? opts.speedMps : 0);
  const speedNorm = Math.max(0, Math.min(1, (speed - 4) / 22));
  const steer = Math.abs(Number.isFinite(opts.steerAngleRad) ? opts.steerAngleRad : 0);
  const latDemand = Math.max(0, Math.min(1.5, (steer * speed * speed) / (3.9 * 9.81)));
  const loadNorm = Math.max(0, Math.min(1, (Number.isFinite(opts.cargoTonnes) ? opts.cargoTonnes : 0) / 35));
  const wet = 1 - Math.max(0.55, Math.min(1, Number.isFinite(opts.wetGripFactor) ? opts.wetGripFactor : 1));
  const factor = 1
    - speedNorm * P14_PHYSICS_TUNING.understeerSpeedGain
    - Math.min(1, latDemand) * P14_PHYSICS_TUNING.understeerLateralGain
    - loadNorm * P14_PHYSICS_TUNING.understeerLoadGain
    - (wet / 0.45) * P14_PHYSICS_TUNING.understeerWetGain;
  return Math.max(P14_PHYSICS_TUNING.understeerMinFactor, Math.min(1, factor));
}

export function computeTandemScrub(opts: {
  coupled: boolean;
  speedMps: number;
  articulationRad: number;
  steerAngleRad: number;
  cargoTonnes: number;
}): { scrub: number; resistanceN: number; active: boolean; reverse: boolean } {
  if (!opts.coupled) return { scrub: 0, resistanceN: 0, active: false, reverse: false };
  const speed = Number.isFinite(opts.speedMps) ? opts.speedMps : 0;
  const reverse = speed < -0.15;
  const absRel = Math.abs(Number.isFinite(opts.articulationRad) ? opts.articulationRad : 0);
  const relNorm = Math.max(0, Math.min(1, absRel / ((75 * Math.PI) / 180)));
  const steerNorm = Math.max(0, Math.min(1, Math.abs(Number.isFinite(opts.steerAngleRad) ? opts.steerAngleRad : 0) / 0.55));
  const loadNorm = 0.55 + Math.max(0, Math.min(1, (Number.isFinite(opts.cargoTonnes) ? opts.cargoTonnes : 0) / 35)) * 0.65;
  const dirFactor = reverse ? P14_PHYSICS_TUNING.tandemScrubReverseFactor : P14_PHYSICS_TUNING.tandemScrubForwardFactor;
  const scrub = Math.max(0, Math.min(1, relNorm * dirFactor * (0.35 + 0.65 * steerNorm) * loadNorm));
  const resistanceN = scrub * P14_PHYSICS_TUNING.tandemScrubMaxN;
  return { scrub: +scrub.toFixed(4), resistanceN: Math.round(resistanceN), active: scrub > 0.06, reverse };
}

/** Phase 14 WP14.2: idle/mid/load diesel sample crossfade (weights sum to 1). */
export function computeDieselSampleMix(rpm: number, throttle: number, climbLoad: number): { idle: number; mid: number; load: number } {
  const r = Math.max(550, Math.min(2350, Number.isFinite(rpm) ? rpm : 625));
  const thr = Math.max(0, Math.min(1, Number.isFinite(throttle) ? throttle : 0));
  const climb = Math.max(0, Math.min(1, Number.isFinite(climbLoad) ? climbLoad : 0));
  const rpmNorm = Math.max(0, Math.min(1, (r - 625) / (2200 - 625)));
  // Idle fades out above ~760 RPM; mid carries cruising; load fades in with throttle / grade.
  const idle = Math.max(0, Math.min(1, 1 - Math.max(0, (r - 700) / 520))) * (1 - thr * 0.72) * (1 - climb * 0.5);
  const load = Math.max(0, Math.min(1, thr * 0.62 + climb * 0.46 + rpmNorm * 0.16));
  const mid = Math.max(0, 1 - idle - load);
  const sum = idle + mid + load || 1;
  return { idle: +(idle / sum).toFixed(4), mid: +(mid / sum).toFixed(4), load: +(load / sum).toFixed(4) };
}

/** Phase 14 WP14.2: 3-stage sampled retarder whine harmonic balance. */
export function computeRetarderWhineStage(stage: number, speedRatio: number): {
  active: boolean; stage: number; mainGain: number; hiGain: number; loGain: number; rate: number;
} {
  const s = Math.max(0, Math.min(3, Math.floor(Number.isFinite(stage) ? stage : 0)));
  if (s <= 0) return { active: false, stage: 0, mainGain: 0, hiGain: 0, loGain: 0, rate: 0.75 };
  const speed = Math.max(0, Math.min(1, Number.isFinite(speedRatio) ? speedRatio : 0));
  const mainGain = (s / 3) * 0.24 * speed;
  const hiGain = mainGain * (0.06 + (s - 1) * 0.16);
  const loGain = mainGain * (0.20 + (3 - s) * 0.06);
  const rate = 0.75 + speed * 0.55 + s * 0.08;
  return { active: true, stage: s, mainGain: +mainGain.toFixed(4), hiGain: +hiGain.toFixed(4), loGain: +loGain.toFixed(4), rate: +rate.toFixed(3) };
}
