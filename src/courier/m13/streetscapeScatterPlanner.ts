// FILE: src/courier/m13/streetscapeScatterPlanner.ts
/**
 * Taiwan Courier Simulator (台灣宅配模擬器) — Milestone 13 (v2.3-dev)
 * Module 3: Deterministic Taiwanese Streetscape ThinInstance Scatter Planner & PG-05 Clearance Pruner
 * Pure TypeScript — Zero engine, DOM, or Node.js dependencies.
 */

import {
  TAIPOWER_CATENARY_SPEC,
  TW_STREETSCAPE_CATALOG,
  type StreetscapeArchetypeId,
  type Vec3Tuple,
} from './m13AssetContracts.js';

export const PG05_MIN_CLEARANCE_M = 0.45 as const;
export const FLOATS_PER_TRS_MATRIX = 16 as const;

export type CorridorZoneKind =
  | 'urban_arcade'
  | 'suburban_township'
  | 'coastal_highway'
  | 'mountain_gorge';

export interface CorridorCenterlineSample {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly drivableHalfWidthM: number;
  readonly zone: CorridorZoneKind;
  readonly isIntersectionApproach?: boolean;
}

export interface ScatterPropCandidate {
  readonly archetypeId: StreetscapeArchetypeId;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yawRad: number;
  readonly pitchRad: number;
  readonly rollRad: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly scaleZ: number;
  readonly footprintRadiusM: number;
  readonly isObstacle: boolean;
  readonly sideSign?: -1 | 0 | 1;
  readonly stationOrder?: number;
}

export interface CatenaryWireSpanDescriptor {
  readonly spanIndex: number;
  readonly sideSign: -1 | 1;
  readonly poleIndexA: number;
  readonly poleIndexB: number;
  readonly anchorA: Vec3Tuple;
  readonly anchorB: Vec3Tuple;
  readonly midControlPoint: Vec3Tuple;
  readonly spanLengthM: number;
  readonly sagMeters: number;
  readonly conductorCount: number;
}

export interface ArchetypeThinInstanceBuffer {
  readonly archetypeId: StreetscapeArchetypeId;
  readonly instanceCount: number;
  readonly matrixBuffer: Float32Array;
}

export interface PruneClearanceResult {
  readonly kept: readonly ScatterPropCandidate[];
  readonly prunedCount: number;
  readonly minObservedClearanceMarginM: number;
  readonly effectiveMinClearanceM: number;
}

export interface StreetscapeScatterConfig {
  readonly seed: number;
  readonly minClearanceM?: number;
  readonly poleSpacingM?: number;
  readonly arcadeBaySpacingM?: number;
  readonly scooterSpacingM?: number;
  readonly foliageSpacingM?: number;
}

export interface StreetscapeScatterPlan {
  readonly seed: number;
  readonly effectiveMinClearanceM: number;
  readonly buffers: Readonly<Partial<Record<StreetscapeArchetypeId, ArchetypeThinInstanceBuffer>>>;
  readonly catenarySpans: readonly CatenaryWireSpanDescriptor[];
  readonly keptCandidates: readonly ScatterPropCandidate[];
  readonly prunedCount: number;
  readonly minObservedClearanceMarginM: number;
}

export interface StreetscapeScatterSummary {
  readonly totalInstances: number;
  readonly totalMatrixFloats: number;
  readonly countsByArchetype: Readonly<Partial<Record<StreetscapeArchetypeId, number>>>;
  readonly catenarySpanCount: number;
  readonly minCatenarySagM: number;
  readonly maxCatenarySagM: number;
  readonly prunedObstacleCount: number;
  readonly minObservedClearanceMarginM: number;
  readonly pg05Compliant: boolean;
}

export function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createSplitMix32(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x9e3779b9) >>> 0;
    let z = state;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    z = (z ^ (z >>> 16)) >>> 0;
    return z / 4294967296;
  };
}

export function composeColumnMajorTrsMatrix(
  tx: number,
  ty: number,
  tz: number,
  yawRad: number,
  pitchRad: number,
  rollRad: number,
  sx: number,
  sy: number,
  sz: number,
  out: Float32Array,
  offset: number,
): void {
  const cy = Math.cos(yawRad);
  const syaw = Math.sin(yawRad);
  const cp = Math.cos(pitchRad);
  const sp = Math.sin(pitchRad);
  const cr = Math.cos(rollRad);
  const sr = Math.sin(rollRad);

  // R = Ry(yaw) * Rx(pitch) * Rz(roll)
  const r00 = cy * cr + syaw * sp * sr;
  const r10 = cp * sr;
  const r20 = -syaw * cr + cy * sp * sr;

  const r01 = -cy * sr + syaw * sp * cr;
  const r11 = cp * cr;
  const r21 = syaw * sr + cy * sp * cr;

  const r02 = syaw * cp;
  const r12 = -sp;
  const r22 = cy * cp;

  out[offset + 0] = r00 * sx;
  out[offset + 1] = r10 * sx;
  out[offset + 2] = r20 * sx;
  out[offset + 3] = 0;

  out[offset + 4] = r01 * sy;
  out[offset + 5] = r11 * sy;
  out[offset + 6] = r21 * sy;
  out[offset + 7] = 0;

  out[offset + 8] = r02 * sz;
  out[offset + 9] = r12 * sz;
  out[offset + 10] = r22 * sz;
  out[offset + 11] = 0;

  out[offset + 12] = tx;
  out[offset + 13] = ty;
  out[offset + 14] = tz;
  out[offset + 15] = 1;
}

export function computePointToCenterlineMarginXZ(
  px: number,
  pz: number,
  footprintRadiusM: number,
  centerline: readonly CorridorCenterlineSample[],
): number {
  if (centerline.length === 0) {
    return Number.POSITIVE_INFINITY;
  }
  if (centerline.length === 1) {
    const only = centerline[0];
    if (only === undefined) {
      return Number.POSITIVE_INFINITY;
    }
    const dist = Math.hypot(px - only.x, pz - only.z);
    return dist - footprintRadiusM - only.drivableHalfWidthM;
  }

  let worstMarginM = Number.POSITIVE_INFINITY;

  for (let i = 0; i < centerline.length - 1; i++) {
    const a = centerline[i];
    const b = centerline[i + 1];
    if (a === undefined || b === undefined) {
      continue;
    }

    const abX = b.x - a.x;
    const abZ = b.z - a.z;
    const lenSq = abX * abX + abZ * abZ;

    let t = 0;
    if (lenSq > 1e-9) {
      t = ((px - a.x) * abX + (pz - a.z) * abZ) / lenSq;
      if (t < 0) {
        t = 0;
      } else if (t > 1) {
        t = 1;
      }
    }

    const closestX = a.x + abX * t;
    const closestZ = a.z + abZ * t;
    const dist = Math.hypot(px - closestX, pz - closestZ);

    const interpHalfWidth = a.drivableHalfWidthM + (b.drivableHalfWidthM - a.drivableHalfWidthM) * t;
    const conservativeHalfWidth = Math.max(
      interpHalfWidth,
      Math.min(a.drivableHalfWidthM, b.drivableHalfWidthM),
    );
    const margin = dist - footprintRadiusM - conservativeHalfWidth;

    if (margin < worstMarginM) {
      worstMarginM = margin;
    }
  }

  return worstMarginM;
}

export function pruneForLaneClearance(
  candidates: readonly ScatterPropCandidate[],
  centerline: readonly CorridorCenterlineSample[],
  minClearanceM?: number,
): PruneClearanceResult {
  const effectiveMinClearanceM = Math.max(
    PG05_MIN_CLEARANCE_M,
    Number.isFinite(minClearanceM) ? (minClearanceM as number) : PG05_MIN_CLEARANCE_M,
  );

  const kept: ScatterPropCandidate[] = [];
  let prunedCount = 0;
  let minObservedClearanceMarginM = Number.POSITIVE_INFINITY;

  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    if (c === undefined) {
      continue;
    }
    if (
      !Number.isFinite(c.x) ||
      !Number.isFinite(c.y) ||
      !Number.isFinite(c.z) ||
      !Number.isFinite(c.yawRad)
    ) {
      prunedCount++;
      continue;
    }

    if (!c.isObstacle) {
      kept.push(c);
      continue;
    }

    const marginM = computePointToCenterlineMarginXZ(c.x, c.z, c.footprintRadiusM, centerline);
    if (marginM + 1e-6 < effectiveMinClearanceM) {
      prunedCount++;
    } else {
      kept.push(c);
      if (marginM < minObservedClearanceMarginM) {
        minObservedClearanceMarginM = marginM;
      }
    }
  }

  return {
    kept,
    prunedCount,
    minObservedClearanceMarginM,
    effectiveMinClearanceM,
  };
}

function buildCatenarySpans(
  keptCandidates: readonly ScatterPropCandidate[],
): CatenaryWireSpanDescriptor[] {
  const leftPoles: { index: number; prop: ScatterPropCandidate }[] = [];
  const rightPoles: { index: number; prop: ScatterPropCandidate }[] = [];

  let poleCounter = 0;
  for (let i = 0; i < keptCandidates.length; i++) {
    const c = keptCandidates[i];
    if (c !== undefined && c.archetypeId === 'taipower_pole_transformer') {
      const idx = poleCounter++;
      if (c.sideSign === -1) {
        leftPoles.push({ index: idx, prop: c });
      } else {
        rightPoles.push({ index: idx, prop: c });
      }
    }
  }

  const spans: CatenaryWireSpanDescriptor[] = [];
  const sides: readonly {
    sideSign: -1 | 1;
    list: { index: number; prop: ScatterPropCandidate }[];
  }[] = [
    { sideSign: -1, list: leftPoles },
    { sideSign: 1, list: rightPoles },
  ];

  for (let s = 0; s < sides.length; s++) {
    const group = sides[s];
    if (group === undefined) {
      continue;
    }
    group.list.sort((a, b) => (a.prop.stationOrder ?? 0) - (b.prop.stationOrder ?? 0));

    for (let i = 0; i < group.list.length - 1; i++) {
      const a = group.list[i];
      const b = group.list[i + 1];
      if (a === undefined || b === undefined) {
        continue;
      }
      const dx = b.prop.x - a.prop.x;
      const dy = b.prop.y - a.prop.y;
      const dz = b.prop.z - a.prop.z;
      const spanLengthM = Math.hypot(dx, dy, dz);

      if (
        spanLengthM >= TAIPOWER_CATENARY_SPEC.minSpanM &&
        spanLengthM <= TAIPOWER_CATENARY_SPEC.maxSpanM
      ) {
        const rawSag = spanLengthM * TAIPOWER_CATENARY_SPEC.sagRatioPerSpan;
        const sagMeters = Math.max(
          TAIPOWER_CATENARY_SPEC.minSagM,
          Math.min(TAIPOWER_CATENARY_SPEC.maxSagM, rawSag),
        );
        const h = TAIPOWER_CATENARY_SPEC.crossarmAttachHeightM;

        const anchorA: Vec3Tuple = Object.freeze([
          a.prop.x,
          a.prop.y + h * a.prop.scaleY,
          a.prop.z,
        ]);
        const anchorB: Vec3Tuple = Object.freeze([
          b.prop.x,
          b.prop.y + h * b.prop.scaleY,
          b.prop.z,
        ]);
        const midY = 0.5 * (anchorA[1] + anchorB[1]) - sagMeters;
        const midControlPoint: Vec3Tuple = Object.freeze([
          0.5 * (anchorA[0] + anchorB[0]),
          midY,
          0.5 * (anchorA[2] + anchorB[2]),
        ]);

        spans.push({
          spanIndex: spans.length,
          sideSign: group.sideSign,
          poleIndexA: a.index,
          poleIndexB: b.index,
          anchorA,
          anchorB,
          midControlPoint,
          spanLengthM,
          sagMeters,
          conductorCount: TAIPOWER_CATENARY_SPEC.lateralCrossarmOffsetsM.length,
        });
      }
    }
  }

  return spans;
}

function packBuffersByArchetype(
  kept: readonly ScatterPropCandidate[],
): Readonly<Partial<Record<StreetscapeArchetypeId, ArchetypeThinInstanceBuffer>>> {
  const buckets = new Map<StreetscapeArchetypeId, ScatterPropCandidate[]>();

  for (let i = 0; i < kept.length; i++) {
    const c = kept[i];
    if (c === undefined) {
      continue;
    }
    let list = buckets.get(c.archetypeId);
    if (list === undefined) {
      list = [];
      buckets.set(c.archetypeId, list);
    }
    list.push(c);
  }

  const out: Partial<Record<StreetscapeArchetypeId, ArchetypeThinInstanceBuffer>> = {};
  buckets.forEach((items, archetypeId) => {
    const matrixBuffer = new Float32Array(items.length * FLOATS_PER_TRS_MATRIX);
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item === undefined) {
        continue;
      }
      composeColumnMajorTrsMatrix(
        item.x,
        item.y,
        item.z,
        item.yawRad,
        item.pitchRad,
        item.rollRad,
        item.scaleX,
        item.scaleY,
        item.scaleZ,
        matrixBuffer,
        i * FLOATS_PER_TRS_MATRIX,
      );
    }
    out[archetypeId] = Object.freeze({
      archetypeId,
      instanceCount: items.length,
      matrixBuffer,
    });
  });

  return Object.freeze(out);
}

export function planTaiwaneseStreetscapeScatter(
  centerline: readonly CorridorCenterlineSample[],
  config: StreetscapeScatterConfig,
): StreetscapeScatterPlan {
  const effectiveMinClearanceM = Math.max(
    PG05_MIN_CLEARANCE_M,
    config.minClearanceM ?? PG05_MIN_CLEARANCE_M,
  );
  const poleSpacingM = Math.max(20, config.poleSpacingM ?? 32);
  const arcadeSpacingM = Math.max(4, config.arcadeBaySpacingM ?? 8);
  const scooterSpacingM = Math.max(2, config.scooterSpacingM ?? 3.5);
  const foliageSpacingM = Math.max(3, config.foliageSpacingM ?? 6);

  const randPrimary = createMulberry32(config.seed);
  const randJitter = createSplitMix32(config.seed ^ 0xa5a55a5a);

  const candidates: ScatterPropCandidate[] = [];

  let accumPoleM = 0;
  let accumArcadeM = 0;
  let accumScooterM = 0;
  let accumFoliageM = 0;
  let accumMarkingM = 0;
  let stationCounter = 0;

  for (let i = 0; i < centerline.length - 1; i++) {
    const a = centerline[i];
    const b = centerline[i + 1];
    if (a === undefined || b === undefined) {
      continue;
    }

    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const segLenXZ = Math.hypot(dx, dz);
    if (segLenXZ < 1e-4) {
      continue;
    }

    const dirX = dx / segLenXZ;
    const dirZ = dz / segLenXZ;
    const rightX = dirZ;
    const rightZ = -dirX;
    const headingYaw = Math.atan2(dirX, dirZ);
    const segHalfWidth = Math.max(a.drivableHalfWidthM, b.drivableHalfWidthM);

    const stepM = 2.0;
    for (let s = 0; s < segLenXZ; s += stepM) {
      const t = Math.min(1, s / segLenXZ);
      const cx = a.x + dx * t;
      const cy = a.y + dy * t;
      const cz = a.z + dz * t;
      const zone = t < 0.5 ? a.zone : b.zone;
      const isIntersection = Boolean(a.isIntersectionApproach || b.isIntersectionApproach);

      accumPoleM += stepM;
      accumArcadeM += stepM;
      accumScooterM += stepM;
      accumFoliageM += stepM;
      accumMarkingM += stepM;
      stationCounter++;

      // 1. Taipower poles along corridor shoulders
      if (accumPoleM >= poleSpacingM) {
        accumPoleM -= poleSpacingM;
        const poleFootprint = TW_STREETSCAPE_CATALOG.taipower_pole_transformer.footprintRadiusM;
        const lateralOffset = segHalfWidth + effectiveMinClearanceM + poleFootprint + 0.65;
        const sides: readonly (-1 | 1)[] =
          zone === 'urban_arcade' || zone === 'suburban_township' ? [-1, 1] : [1];

        for (let sideIdx = 0; sideIdx < sides.length; sideIdx++) {
          const sideSign = sides[sideIdx] ?? 1;
          candidates.push({
            archetypeId: 'taipower_pole_transformer',
            x: cx + rightX * lateralOffset * sideSign,
            y: cy,
            z: cz + rightZ * lateralOffset * sideSign,
            yawRad: headingYaw + (sideSign === 1 ? 0 : Math.PI),
            pitchRad: 0,
            rollRad: (randJitter() - 0.5) * 0.02,
            scaleX: 1,
            scaleY: 0.97 + randPrimary() * 0.06,
            scaleZ: 1,
            footprintRadiusM: poleFootprint,
            isObstacle: true,
            sideSign,
            stationOrder: stationCounter,
          });
        }
      }

      // 2. Urban / Suburban 騎樓 bays, 鐵捲門, split-AC, 鐵皮屋 rooftops, 白鐵水塔 & parody storefronts
      if (
        (zone === 'urban_arcade' || zone === 'suburban_township') &&
        accumArcadeM >= arcadeSpacingM
      ) {
        accumArcadeM -= arcadeSpacingM;
        const bayFootprint = TW_STREETSCAPE_CATALOG.qilou_arcade_bay_3d.footprintRadiusM;
        const buildingOffset = segHalfWidth + effectiveMinClearanceM + bayFootprint + 2.4;

        for (const sideSign of [-1, 1] as const) {
          const bx = cx + rightX * buildingOffset * sideSign;
          const bz = cz + rightZ * buildingOffset * sideSign;
          const inwardYaw = headingYaw + (sideSign === 1 ? -Math.PI * 0.5 : Math.PI * 0.5);

          const roll = randPrimary();
          let mainBuildingId: StreetscapeArchetypeId = 'qilou_arcade_bay_3d';
          if (roll < 0.08) {
            mainBuildingId = 'storefront_77_plus';
          } else if (roll < 0.15) {
            mainBuildingId = 'storefront_good_neighbor_locker';
          } else if (roll < 0.19) {
            mainBuildingId = 'fudeci_temple_eaves_lanterns';
          }

          candidates.push({
            archetypeId: mainBuildingId,
            x: bx,
            y: cy,
            z: bz,
            yawRad: inwardYaw,
            pitchRad: 0,
            rollRad: 0,
            scaleX: 1,
            scaleY: 1,
            scaleZ: 1,
            footprintRadiusM: TW_STREETSCAPE_CATALOG[mainBuildingId].footprintRadiusM,
            isObstacle: true,
            sideSign,
          });

          if (mainBuildingId === 'qilou_arcade_bay_3d') {
            candidates.push({
              archetypeId: 'rolling_shutter_half',
              x: bx + rightX * 0.6 * sideSign,
              y: cy + 0.05,
              z: bz + rightZ * 0.6 * sideSign,
              yawRad: inwardYaw,
              pitchRad: 0,
              rollRad: 0,
              scaleX: 1,
              scaleY: 0.45 + randJitter() * 0.45,
              scaleZ: 1,
              footprintRadiusM: TW_STREETSCAPE_CATALOG.rolling_shutter_half.footprintRadiusM,
              isObstacle: true,
              sideSign,
            });

            candidates.push({
              archetypeId: 'split_ac_outdoor_unit',
              x: bx - rightX * 0.4 * sideSign,
              y: cy + 3.4 + randJitter() * 0.4,
              z: bz - rightZ * 0.4 * sideSign,
              yawRad: inwardYaw,
              pitchRad: 0,
              rollRad: 0,
              scaleX: 1,
              scaleY: 1,
              scaleZ: 1,
              footprintRadiusM: TW_STREETSCAPE_CATALOG.split_ac_outdoor_unit.footprintRadiusM,
              isObstacle: true,
              sideSign,
            });

            const tinId: StreetscapeArchetypeId =
              randPrimary() < 0.58 ? 'corrugated_rooftop_green' : 'corrugated_rooftop_blue';
            candidates.push({
              archetypeId: tinId,
              x: bx,
              y: cy + 10.2,
              z: bz,
              yawRad: inwardYaw,
              pitchRad: 0,
              rollRad: 0,
              scaleX: 1,
              scaleY: 1,
              scaleZ: 1,
              footprintRadiusM: TW_STREETSCAPE_CATALOG[tinId].footprintRadiusM,
              isObstacle: true,
              sideSign,
            });

            candidates.push({
              archetypeId: 'stainless_water_tower',
              x: bx + rightX * 0.9 * sideSign,
              y: cy + 13.1,
              z: bz + rightZ * 0.9 * sideSign,
              yawRad: randJitter() * Math.PI * 2,
              pitchRad: 0,
              rollRad: 0,
              scaleX: 1,
              scaleY: 1,
              scaleZ: 1,
              footprintRadiusM: TW_STREETSCAPE_CATALOG.stainless_water_tower.footprintRadiusM,
              isObstacle: true,
              sideSign,
            });
          }
        }
      }

      // 3. Parked 125cc scooters neatly angled along curb bays
      if (
        (zone === 'urban_arcade' || zone === 'suburban_township') &&
        accumScooterM >= scooterSpacingM
      ) {
        accumScooterM -= scooterSpacingM;
        if (randPrimary() < 0.75) {
          const scooterRad = TW_STREETSCAPE_CATALOG.parked_scooter_125cc.footprintRadiusM;
          const bayOffset = segHalfWidth + effectiveMinClearanceM + scooterRad + 0.38;
          const sideSign: -1 | 1 = randPrimary() < 0.5 ? -1 : 1;
          const curbAngle = headingYaw + sideSign * (Math.PI / 3) + (randJitter() - 0.5) * 0.08;

          candidates.push({
            archetypeId: 'parked_scooter_125cc',
            x: cx + rightX * bayOffset * sideSign,
            y: cy,
            z: cz + rightZ * bayOffset * sideSign,
            yawRad: curbAngle,
            pitchRad: 0,
            rollRad: 0,
            scaleX: 1,
            scaleY: 1,
            scaleZ: 1,
            footprintRadiusM: scooterRad,
            isObstacle: true,
            sideSign,
          });
        }
      }

      // 4. Subtropical coastal/mountain roadside 芒草 & 姑婆芋 bands
      if (
        (zone === 'coastal_highway' ||
          zone === 'mountain_gorge' ||
          zone === 'suburban_township') &&
        accumFoliageM >= foliageSpacingM
      ) {
        accumFoliageM -= foliageSpacingM;
        for (const sideSign of [-1, 1] as const) {
          const isTaro = zone === 'mountain_gorge' ? randPrimary() < 0.65 : randPrimary() < 0.3;
          const foliageId: StreetscapeArchetypeId = isTaro
            ? 'foliage_giant_taro_patch'
            : 'foliage_silvergrass_clump';
          const folRad = TW_STREETSCAPE_CATALOG[foliageId].footprintRadiusM;
          const vergeOffset =
            segHalfWidth + effectiveMinClearanceM + folRad + 0.55 + randJitter() * 1.8;
          const uniformScale = 0.85 + randPrimary() * 0.4;

          candidates.push({
            archetypeId: foliageId,
            x: cx + rightX * vergeOffset * sideSign,
            y: cy,
            z: cz + rightZ * vergeOffset * sideSign,
            yawRad: randJitter() * Math.PI * 2,
            pitchRad: 0,
            rollRad: 0,
            scaleX: uniformScale,
            scaleY: uniformScale,
            scaleZ: uniformScale,
            footprintRadiusM: folRad * uniformScale,
            isObstacle: true,
            sideSign,
          });
        }
      }

      // 5. Painted Taiwanese road markings (停, 慢, 機慢車優先道, 待轉區) — non-obstacle decals
      if (accumMarkingM >= 18.0) {
        accumMarkingM -= 18.0;
        let markingId: StreetscapeArchetypeId;
        let laneLateralRatio = 0.48;

        if (isIntersection) {
          markingId =
            randPrimary() < 0.5
              ? 'road_marking_stop_ting'
              : 'road_marking_two_stage_turn_box';
          laneLateralRatio = markingId === 'road_marking_two_stage_turn_box' ? 0.68 : 0.42;
        } else if (zone === 'urban_arcade' || zone === 'suburban_township') {
          markingId =
            randPrimary() < 0.65
              ? 'road_marking_scooter_priority_lane'
              : 'road_marking_slow_man';
          laneLateralRatio = 0.72;
        } else {
          markingId = 'road_marking_slow_man';
          laneLateralRatio = 0.45;
        }

        candidates.push({
          archetypeId: markingId,
          x: cx + rightX * (segHalfWidth * laneLateralRatio),
          y: cy + 0.015,
          z: cz + rightZ * (segHalfWidth * laneLateralRatio),
          yawRad: headingYaw,
          pitchRad: 0,
          rollRad: 0,
          scaleX: 1,
          scaleY: 1,
          scaleZ: 1,
          footprintRadiusM: 0,
          isObstacle: false,
          sideSign: 1,
        });
      }
    }
  }

  const pruned = pruneForLaneClearance(candidates, centerline, effectiveMinClearanceM);
  const catenarySpans = buildCatenarySpans(pruned.kept);
  const buffers = packBuffersByArchetype(pruned.kept);

  return {
    seed: config.seed,
    effectiveMinClearanceM: pruned.effectiveMinClearanceM,
    buffers,
    catenarySpans,
    keptCandidates: pruned.kept,
    prunedCount: pruned.prunedCount,
    minObservedClearanceMarginM: pruned.minObservedClearanceMarginM,
  };
}

export function computeScatterSummary(plan: StreetscapeScatterPlan): StreetscapeScatterSummary {
  let totalInstances = 0;
  let totalMatrixFloats = 0;
  const countsByArchetype: Partial<Record<StreetscapeArchetypeId, number>> = {};

  const keys = Object.keys(plan.buffers) as StreetscapeArchetypeId[];
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (key === undefined) {
      continue;
    }
    const buf = plan.buffers[key];
    if (buf !== undefined) {
      countsByArchetype[key] = buf.instanceCount;
      totalInstances += buf.instanceCount;
      totalMatrixFloats += buf.matrixBuffer.length;
    }
  }

  let minCatenarySagM = Number.POSITIVE_INFINITY;
  let maxCatenarySagM = 0;
  for (let i = 0; i < plan.catenarySpans.length; i++) {
    const span = plan.catenarySpans[i];
    if (span !== undefined) {
      if (span.sagMeters < minCatenarySagM) {
        minCatenarySagM = span.sagMeters;
      }
      if (span.sagMeters > maxCatenarySagM) {
        maxCatenarySagM = span.sagMeters;
      }
    }
  }
  if (plan.catenarySpans.length === 0) {
    minCatenarySagM = 0;
  }

  const hasObstacles = plan.keptCandidates.some((c) => c.isObstacle);
  const pg05Compliant =
    plan.effectiveMinClearanceM >= PG05_MIN_CLEARANCE_M &&
    (!hasObstacles || plan.minObservedClearanceMarginM + 1e-6 >= PG05_MIN_CLEARANCE_M);

  return Object.freeze({
    totalInstances,
    totalMatrixFloats,
    countsByArchetype: Object.freeze(countsByArchetype),
    catenarySpanCount: plan.catenarySpans.length,
    minCatenarySagM,
    maxCatenarySagM,
    prunedObstacleCount: plan.prunedCount,
    minObservedClearanceMarginM: hasObstacles
      ? plan.minObservedClearanceMarginM
      : Number.POSITIVE_INFINITY,
    pg05Compliant,
  });
}
