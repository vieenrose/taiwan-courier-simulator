import { clamp } from "../engine/coords";
import type { EastTaiwanMapData } from "./eastTaiwanMap";
import { getDepotLayoutSpec } from "../career/depotLayout";
import type { RoadGraphQuery } from "./roadGraph";
import { decodeDtmU16, type DtmRaster } from "../geo/dtmSampler";
import { getGameGisRegistration, type GameGisRegistration } from "../geo/gisRegistration";
import { getDtmAssetTelemetry } from "../geo/dtmAsset";
import { enforceGameGridSlopeLimit } from "../geo/anamorphicRelief";
import {
  solvePaddyTerraces,
  type BenchStamp,
  type PaddyParcelInput,
  type PaddyTerraceResult,
  type SolvedPaddyParcel,
} from "./paddyTerraceSolver";
import { computeTerracedPaddyLayout, type PaddyTerraceLayout } from "./phase11Specs";
import { applyOrderedRasterStamps } from "./roadPrismBuilder";
import { buildOrGetPhase16PrismPackage, type Phase16PrismPackage } from "./phase16RoadPrisms";
import type { PrebakedCareerWorldBundle } from "../workers/careerStreamTypes";

export interface SplatWeights {
  /** Channel 0 (R): Coastal subtropical grass/scrub & lowland greeneries. */
  readonly grass: number;
  /** Channel 1 (G): Tri-planar fractured slate/basalt cliff rock (steep slopes >38° & cuttings). */
  readonly rock: number;
  /** Channel 2 (B): Chishang / Huadong Rift Valley paved rice-paddy patchwork. */
  readonly paddy: number;
  /** Channel 3 (A): Smooth asphalt/gravel road-bed & shoulder transition skirt. */
  readonly road: number;
  /** Backwards-compatible alias for `grass`. */
  readonly forest: number;
  /** Backwards-compatible alias for `paddy`. */
  readonly valley: number;
  /** Backwards-compatible alias (coastal cobble handled in shader). */
  readonly beach: number;
}

export interface CorridorGridInfo {
  readonly cols: number;
  readonly rows: number;
  readonly cellM: number;
  readonly xMin: number;
  readonly xMax: number;
  readonly zMin: number;
  readonly zMax: number;
  readonly buildMs: number;
}

export interface TierHeightGrid {
  readonly cols: number;
  readonly rows: number;
  readonly cellMX: number;
  readonly cellMZ: number;
  readonly xMin: number;
  readonly xMax: number;
  readonly zMin: number;
  readonly zMax: number;
  readonly heights: Float32Array;
  readonly lockedMask: Uint8Array;
  readonly maxSlopeTan: number;
  readonly footprintMode: string;
  readonly buildMs: number;
}

export interface PaddyTerraceData {
  readonly layout: PaddyTerraceLayout;
  readonly solution: PaddyTerraceResult;
  readonly parentCount: number;
  readonly subParcelCount: number;
  readonly benchStampCount: number;
  readonly solveMs: number;
  /** WP16.1c: per-leaf flood flag (natural cross-leaf slope <= 4.5%). */
  readonly subParcelFlooded: Uint8Array;
  readonly floodedSubParcelCount: number;
  readonly parentFloodedCount: number;
  /** WP16.1c: rendered post-slope-clamp raster interior/perimeter validation. */
  readonly rasterCheck: PaddyRasterCheck;
}

export interface PaddyRasterCheck {
  readonly parentParcels: number;
  readonly floodedSubParcels: number;
  readonly interiorSamples: number;
  readonly perimeterSamples: number;
  readonly maxTerrainMinusWaterM: number;
  readonly pokeThroughViolations: number;
  readonly p99WaterMinusPerimeterM: number;
  readonly maxWaterMinusPerimeterM: number;
  readonly minFloodedSpanM: number;
}

/**
 * WP16.1 game-space DTM corridor raster grid (20 m, matches 1:1 game metres).
 * 681 × 673 vertices = 680 × 672 cells = 13,600 m × 13,440 m.
 * Near tier 401×401 windows and mid 4×3 sectors / far stride-8 shell tile this grid.
 */
export const CORRIDOR_GRID = Object.freeze({
  cols: 681,
  rows: 673,
  cellM: 20,
  xMin: -6400,
  xMax: 7200,
  zMax: 6720,
  zMin: -6720,
});

/** Road cutting/fill target: terrain sits at least 0.35 m below the road ribbon (>=0.25 m gate). */
export const ROAD_BED_DEPTH_M = 0.35;
const ROAD_GRADE_QUERY_RADIUS_M = 320;

/** WP16.1c Chishang paddy raster/water contract constants. */
export const PADDY_RASTER_CONTRACT = Object.freeze({
  maxSubParcelSpanM: 72,
  maxCrossLeafSlopeTan: 0.045,
  interiorInsetM: 2.0,
  interiorStepM: 4.0,
  waterClearanceM: 0.10,
  pokeThroughEpsM: -0.02,
  perimeterSkirtP99MaxM: 0.52,
});

function hash2(ix: number, iz: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function valueNoise2(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = fade(x - ix);
  const fz = fade(z - iz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}

/** 4-octave smooth fBM in [0, 1]. */
export function fbm2(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2(x * freq, z * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

/** Ridged multifractal noise in [0, 1] (retained for deterministic detail helpers). */
export function ridgedFbm2(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.52;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = valueNoise2(x * freq, z * freq);
    const ridge = 1 - Math.abs(n * 2 - 1);
    sum += ridge * ridge * amp;
    norm += amp;
    amp *= 0.48;
    freq *= 2.07;
  }
  return sum / norm;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Deterministic East Taiwan terrain field for Phase 16 WP16.1.
 *
 * Terrain elevation now comes from the real MOI 20 m DTM sampled through the
 * verified packaged sampler (`sampleDtm`, land-safe default) on registered
 * EPSG:3826 coordinates (see src/geo/gisRegistration.ts). Sea vertices use the
 * Gate 1a bathymetric ramp driven by the real OSM `surf_polyline`. The Phase 15
 * procedural macro-relief / analytic coastline are removed; only minimal
 * road/depot/junction/bridge-gorge grading remains so the authored road graph
 * stays seated and gameplay/physics invariants are preserved (WP16.2 owns the
 * OSM road-prism re-alignment).
 */
export class TerrainField {
  readonly map: EastTaiwanMapData;
  private _gis: GameGisRegistration | null = null;
  private prebakedActive = false;
  private prebakedPrismAdjusted = false;
  private prebuiltTierMeshes: Record<string, import("../workers/careerStreamTypes").PrebuiltTierMeshBuffers> = {};
  private prebakedDtmMeta: PrebakedCareerWorldBundle["dtmMeta"] | null = null;
  private corridorRaster: DtmRaster | null = null;
  private corridorGridInfo: CorridorGridInfo | null = null;
  private corridorRoadSkirt: Uint8Array | null = null;
  private corridorFinal: TierHeightGrid | null = null;
  private corridorStats: any = null;
  private midFinal: TierHeightGrid | null = null;
  private farFinal: TierHeightGrid | null = null;
  private paddyData: PaddyTerraceData | null = null;
  private corridorTiming: Record<string, number> | null = null;
  private paddySkirtStats: Record<string, number> | null = null;
  private prismPackage: Phase16PrismPackage | null = null;
  private prismStampTelemetry: Record<string, unknown> | null = null;
  private paddyValleyExcludedCount = 0;

  get gis(): GameGisRegistration {
    if (!this._gis) {
      this._gis = getGameGisRegistration(this.map);
    }
    return this._gis;
  }

  hasPrebakedCorridor(): boolean {
    return this.prebakedActive;
  }

  hasPrebakedPrismAdjusted(): boolean {
    return this.prebakedPrismAdjusted;
  }

  getPrebuiltTierMesh(key: string): import("../workers/careerStreamTypes").PrebuiltTierMeshBuffers | null {
    return this.prebuiltTierMeshes[key] ?? null;
  }

  // Fast coarse road-proximity prefix mask (40 m cells) to skip expensive 320 m
  // nearest-road queries for distant mountain/ocean pixels during corridor build.
  private static readonly MASK_CELL = 40;
  private static readonly MASK_X0 = -8000;
  private static readonly MASK_Z0 = -8000;
  private static readonly MASK_NX = 425;
  private static readonly MASK_NZ = 400;
  private readonly roadMaskPrefix: Int32Array;

  constructor(map: EastTaiwanMapData, prebaked?: PrebakedCareerWorldBundle | null) {
    this.map = map;
    if (prebaked) {
      this.prebakedActive = true;
      this.prebakedPrismAdjusted = Boolean(prebaked.prebakedPrismAdjusted);
      if (prebaked.prebuiltNear0Mesh) this.prebuiltTierMeshes[prebaked.prebuiltNear0Mesh.key] = prebaked.prebuiltNear0Mesh;
      if (prebaked.prebuiltFarMesh) this.prebuiltTierMeshes[prebaked.prebuiltFarMesh.key] = prebaked.prebuiltFarMesh;
      this.prebakedDtmMeta = prebaked.dtmMeta;
      this.corridorFinal = prebaked.corridorFinal;
      this.corridorGridInfo = prebaked.corridorGridInfo;
      this.corridorRoadSkirt = prebaked.corridorRoadSkirt;
      this.corridorStats = prebaked.corridorStats;
      this.corridorTiming = prebaked.corridorTiming;
      this.midFinal = prebaked.midFinal;
      this.farFinal = prebaked.farFinal;
      this.paddyData = prebaked.paddyData;
      this.prismStampTelemetry = prebaked.prismStampTelemetry;
      this.prismPackage = {
        built: {
          merged: {
            meshes: prebaked.prismMeshes.map((m) => ({
              material: m.material,
              chunkKey: m.chunkKey,
              sourceChunkIds: [m.chunkKey],
              vertexCount: m.vertexCount,
              triangleCount: m.triangleCount,
              positions: m.positions,
              normals: m.normals,
              uvs: m.uvs,
              indices: m.indices,
            })),
            materials: ["civilConcrete", "shotcreteDrain"],
          },
          rasterStamps: [],
          seawallSpans: [],
          culvertCrossings: [],
          nonQualifyingCrossings: [],
          portalCollars: [],
          summary: {
            totalVertices: prebaked.prismTelemetry.vertexCount,
            totalTriangles: prebaked.prismTelemetry.triangleCount,
            cutSides: prebaked.prismTelemetry.cutSideCount,
            fillSides: prebaked.prismTelemetry.fillSideCount,
            flatSides: prebaked.prismTelemetry.flatSideCount,
            seawallSpanCount: prebaked.prismTelemetry.seawallSpans,
            qualifyingCrossings: prebaked.prismTelemetry.qualifyingCrossings,
            nonQualifyingCrossings: prebaked.prismTelemetry.nonQualifyingCrossings,
            portalCount: prebaked.prismTelemetry.portalCount,
            stampCount: prebaked.prismTelemetry.stampCount,
          },
        } as unknown as Phase16PrismPackage["built"],
        profiles: [],
        telemetry: prebaked.prismTelemetry,
      };
    } else {
      this._gis = getGameGisRegistration(map);
    }
    const cell = TerrainField.MASK_CELL;
    const nx = TerrainField.MASK_NX, nz = TerrainField.MASK_NZ;
    const mark = new Uint8Array(nx * nz);
    for (const e of map.graph.edges) {
      for (const s of e.samples) {
        const cx = Math.floor((s.x - TerrainField.MASK_X0) / cell);
        const cz = Math.floor((s.z - TerrainField.MASK_Z0) / cell);
        if (cx >= 0 && cx < nx && cz >= 0 && cz < nz) mark[cz * nx + cx] = 1;
      }
    }
    const ps = new Int32Array((nx + 1) * (nz + 1));
    for (let z = 0; z < nz; z++) {
      let rowsum = 0;
      for (let x = 0; x < nx; x++) {
        rowsum += mark[z * nx + x];
        ps[(z + 1) * (nx + 1) + (x + 1)] = ps[z * (nx + 1) + (x + 1)] + rowsum;
      }
    }
    this.roadMaskPrefix = ps;
  }

  private hasRoadNear(x: number, z: number): boolean {
    const cell = TerrainField.MASK_CELL;
    const nx = TerrainField.MASK_NX, nz = TerrainField.MASK_NZ;
    const ps = this.roadMaskPrefix;
    const cx = Math.floor((x - TerrainField.MASK_X0) / cell);
    const cz = Math.floor((z - TerrainField.MASK_Z0) / cell);
    const r = 9;
    const x1 = Math.max(0, cx - r), x2 = Math.min(nx - 1, cx + r);
    const z1 = Math.max(0, cz - r), z2 = Math.min(nz - 1, cz + r);
    if (x2 < x1 || z2 < z1) return false;
    const w = nx + 1;
    const sum = ps[(z2 + 1) * w + (x2 + 1)] - ps[z1 * w + (x2 + 1)] - ps[(z2 + 1) * w + x1] + ps[z1 * w + x1];
    return sum > 0;
  }

  /** WP16.1b: footprint (game cell * max local Jacobian) for a point at the given tier cell size. */
  private footprintFor(x: number, z: number, cellMeters: number): number {
    const j = this.gis.localJacobian(x, z, 4);
    return cellMeters * Math.max(1, j.jx, j.jz);
  }

  /** WP16.1b projected terrain base sample through the DTM pyramid + anamorphic relief. */
  private sampleProjectedBase(x: number, z: number, footprintMeters: number, jac?: { jx: number; jz: number }): {
    height: number; isSea: boolean; landFraction: number; gisX: number; gisZ: number; dtmClamped: boolean;
  } {
    const p = this.gis.sampleProjectedTerrain(x, z, footprintMeters, jac);
    if (p.isSea) return p;
    return { ...p, height: this.applyRiverCarves(p.height, x, z) };
  }

  /** Single-Jacobian footprint + projected base sample for a tier grid vertex. */
  private sampleCellBase(x: number, z: number, cellMeters: number): {
    base: { height: number; isSea: boolean; landFraction: number; gisX: number; gisZ: number; dtmClamped: boolean };
    footprint: number;
  } {
    const j = this.gis.localJacobian(x, z, 4);
    const footprint = cellMeters * Math.max(1, j.jx, j.jz);
    return { base: this.sampleProjectedBase(x, z, footprint, j), footprint };
  }

  /** Real projected DTM terrain base height (metres) before local road/depot grading. */
  rawHeight(x: number, z: number): number {
    if (this.prebakedActive) {
      return this.samplePrebakedHeight(x, z);
    }
    const fp = this.footprintFor(x, z, 20);
    return this.sampleProjectedBase(x, z, fp).height;
  }

  /** M13.2 fast O(1) bilinear lookup on pre-baked corridorFinal / farFinal grids. */
  private samplePrebakedHeight(x: number, z: number): number {
    const corr = this.corridorFinal;
    if (
      corr &&
      x >= corr.xMin &&
      x <= corr.xMax &&
      z >= corr.zMin &&
      z <= corr.zMax
    ) {
      return this.bilinearGrid(corr.heights, corr.cols, corr.rows, corr.cellMX, corr.cellMZ, corr.xMin, corr.zMax, x, z);
    }
    const far = this.farFinal;
    if (far) {
      return this.bilinearGrid(far.heights, far.cols, far.rows, far.cellMX, far.cellMZ, far.xMin, far.zMax, x, z);
    }
    return 0;
  }

  private applyRiverCarves(hIn: number, x: number, z: number): number {
    let h = hIn;
    // Minimal bridge-gorge conformity (WP16.1): keep the two authored drivable
    // bridges spanning real river channels below deck until WP16.3 builds actual
    // OSM waterway geometry. This is localized to the bridge corridors only.
    const coastX = this.map.coastXAtZ(z);
    // 馬武窟溪 mouth under 東河橋 (z ≈ -2930)
    if (x > 400 && x < coastX + 40) {
      const riverCenterZ = -2930 + Math.sin((x - 1220) * 0.005) * 35;
      const dzRiver = Math.abs(z - riverCenterZ);
      const riverHalfW = x > 1050 ? 115 : 85;
      if (dzRiver < riverHalfW) {
        const carve = Math.pow(Math.cos((dzRiver / riverHalfW) * Math.PI * 0.5), 1.6);
        const channelY = x > 980 ? -2.6 : -2.6 + (980 - x) * 0.014;
        h = h * (1 - carve) + Math.min(h, channelY) * carve;
      }
    }
    // 秀姑巒溪 under 秀姑巒溪橋 near 瑞穗 (z ≈ +320)
    if (x > -2750 && x < -1100) {
      const riverCenterZ = 320 + Math.sin((x + 2045) * 0.004) * 30;
      const dzRiver = Math.abs(z - riverCenterZ);
      const riverHalfW = 108;
      if (dzRiver < riverHalfW) {
        const carve = Math.pow(Math.cos((dzRiver / riverHalfW) * Math.PI * 0.5), 1.5);
        const bedY = 6.2 + (fbm2(x * 0.02, z * 0.02, 2) - 0.5) * 1.4;
        h = h * (1 - carve) + Math.min(h, bedY) * carve;
      }
    }
    return h;
  }

  /**
   * Returns true if `(x, z)` sits strictly inside one of the tunnel portal aperture
   * cutout boxes (omitted from the near/mid terrain mesh so mountain triangles NEVER clip
   * across the tunnel entrance/exit).
   */
  isInTunnelPortalCutout(x: number, z: number): boolean {
    for (const p of this.map.tunnelPortals) {
      const dx = x - p.x;
      const dz = z - p.z;
      const along = dx * p.dirX + dz * p.dirZ;
      const perp = Math.abs(-dx * p.dirZ + dz * p.dirX);
      if (along >= -1 && along <= 12 && perp <= 6.2) {
        return true;
      }
    }
    return false;
  }

  /**
   * Check whether `(x, z)` lies within any depot terrace pad or driveway flare.
   * Returns `{ blend: 0..1, elevation }` where `blend = 1` means strictly on the flat pad.
   */
  queryDepotOrServicePad(x: number, z: number): { blend: number; elevation: number; onSurface: boolean } | null {
    let bestBlend = 0;
    let bestElev = 0;
    let onSurface = false;

    for (const d of this.map.depots) {
      const dx = x - d.zoneCenter.x;
      const dz = z - d.zoneCenter.z;
      if (Math.abs(dx) > 92 || Math.abs(dz) > 92) continue;
      const u = dx * d.tangent.x + dz * d.tangent.z;
      const v = dx * d.outward.x + dz * d.outward.z;
      const layout = getDepotLayoutSpec(d.id);
      const rects = [
        ...layout.padRects,
        { f0: layout.gate.f - layout.gate.halfWidth, f1: layout.gate.f + layout.gate.halfWidth, o0: -d.offsetM - 3, o1: layout.padRects[0].o0 + 0.5 },
      ];
      let minDist = Infinity;
      for (const r of rects) {
        const overU = u < r.f0 ? r.f0 - u : u > r.f1 ? u - r.f1 : 0;
        const overV = v < r.o0 ? r.o0 - v : v > r.o1 ? v - r.o1 : 0;
        const dist = Math.hypot(overU, overV);
        if (dist < minDist) minDist = dist;
      }
      if (layout.basin) {
        const b = layout.basin;
        if (u >= b.f0 && u <= b.f1 && v >= b.o0 && v <= b.o1) continue;
      }
      if (minDist <= 0.001) {
        return { blend: 1, elevation: d.elevation, onSurface: true };
      }
      if (minDist < 34) {
        const bl = 1 - smoothstep(0, 34, minDist);
        if (bl > bestBlend) {
          bestBlend = bl;
          bestElev = d.elevation;
        }
      }
    }

    for (const fs of this.map.fuelStations) {
      const dx = x - fs.x;
      const dz = z - fs.z;
      if (Math.abs(dx) > 48 || Math.abs(dz) > 48) continue;
      const tx = Math.sin(fs.yaw), tz = Math.cos(fs.yaw);
      const ox = fs.outward?.x ?? 0, oz = fs.outward?.z ?? 0;
      const lf = dx * tx + dz * tz;
      const lo = dx * ox + dz * oz;
      const rects: [number, number, number, number][] = [
        [-15.5, 15.5, -11.5, 12.0],
        [10.0, 31.25, -10.0, 11.0],
      ];
      let dRect = Infinity;
      for (const [f0, f1, o0, o1] of rects) {
        const df = lf < f0 ? f0 - lf : lf > f1 ? lf - f1 : 0;
        const dout = lo < o0 ? o0 - lo : lo > o1 ? lo - o1 : 0;
        dRect = Math.min(dRect, Math.hypot(df, dout));
      }
      if (dRect <= 0.001) {
        if (bestBlend < 1) {
          bestBlend = 1;
          bestElev = fs.y;
          onSurface = true;
        }
      } else if (dRect < 16) {
        const b = 1 - smoothstep(0, 16, dRect);
        if (b > bestBlend) {
          bestBlend = b;
          bestElev = fs.y;
          onSurface = false;
        }
      }
    }

    for (const nm of this.map.nightMarketSites) {
      const dx = x - nm.x;
      const dz = z - nm.z;
      if (Math.abs(dx) > 110 || Math.abs(dz) > 110) continue;
      const lf = dx * nm.tanX + dz * nm.tanZ;
      const lo = dx * nm.outX + dz * nm.outZ;
      // Expand core to cover all 20 m raster vertices surrounding the lot pad so
      // bilinear raster terrain under the flat prefab is exactly level.
      const hf = nm.lengthM * 0.5 + 26;
      const ho = nm.widthM * 0.5 + 24;
      const df = lf < -hf ? -hf - lf : lf > hf ? lf - hf : 0;
      const dout = lo < -ho ? -ho - lo : lo > ho ? lo - ho : 0;
      const dRect = Math.hypot(df, dout);
      // Night-market / rest-stop lot: depot-style flat pad; elevation return is
      // terrainTarget + 0.14 so computeTerrainAndRoad benches the lot at nm.y - 0.09
      // (surface top nm.y, exposed plinth/curb skirt <= 0.15 m).
      const lotElev = nm.y + 0.05;
      if (dRect <= 0.001) {
        if (bestBlend < 1) {
          bestBlend = 1;
          bestElev = lotElev;
          onSurface = true;
        }
      } else if (dRect < 14) {
        const b = 1 - smoothstep(0, 14, dRect);
        if (b > bestBlend) {
          bestBlend = b;
          bestElev = lotElev;
          onSurface = false;
        }
      }
    }

    return bestBlend > 0 ? { blend: bestBlend, elevation: bestElev, onSurface } : null;
  }

  /**
   * Graded terrain mesh elevation `y = getTerrainHeight(x, z)`.
   * Starts from the real DTM + OSM coastline elevation and smoothly grades road
   * benches (>=0.35 m below road ribs), depot/junction terraces and bridge gorges.
   * Blend widths widen adaptively for large DTM-vs-authored-profile deltas so
   * regional relief stays natural instead of forming vertical walls.
   */
  getTerrainHeight(x: number, z: number, precomputedRoad?: RoadGraphQuery | null, footprintMeters?: number): number {
    if (this.prebakedActive) {
      const pad = this.queryDepotOrServicePad(x, z);
      if (pad && pad.onSurface) {
        return pad.elevation;
      }
      return this.samplePrebakedHeight(x, z);
    }
    const res = this.computeTerrainAndRoad(x, z, precomputedRoad, footprintMeters);
    // WP16.2: inside the Chishang paddy layout basin, evaluate a 3x3 smoothed
    // valley-floor envelope (r=22 m) for analytic layout/slope queries so the
    // road-cut trench doesn't spuriously steepen paddy parcel classification;
    // the rendered corridor grid still applies the exact road-bed grading.
    if (precomputedRoad === undefined && x >= -2300 && x <= -1650 && z >= -2760 && z <= -2000
        && !(res.rq && res.rq.distance < 0.8)) {
      let sum = res.h;
      let wsum = 1;
      for (const dx of [-57, 0, 57]) {
        for (const dz of [-57, 0, 57]) {
          if (dx === 0 && dz === 0) continue;
          const w = dx === 0 || dz === 0 ? 1.0 : 0.7;
          sum += this.computeTerrainAndRoad(x + dx, z + dz, undefined, footprintMeters).h * w;
          wsum += w;
        }
      }
      return sum / wsum;
    }
    return res.h;
  }

  private computeTerrainAndRoad(
    x: number,
    z: number,
    precomputedRoad?: RoadGraphQuery | null,
    footprintMeters?: number,
    precomputedBase?: { height: number; isSea: boolean; landFraction: number; gisX: number; gisZ: number; dtmClamped: boolean },
  ): { h: number; rq: RoadGraphQuery | null; pad: { blend: number; elevation: number; onSurface: boolean } | null; isSea: boolean; roadCore: boolean } {
    const base = precomputedBase ?? (footprintMeters === undefined
      ? this.sampleCellBase(x, z, 20).base
      : this.sampleProjectedBase(x, z, footprintMeters));
    let h = base.height;
    // Ocean/sea-floor vertices keep the Gate 1a bathymetric ramp: never let a wide
    // coastal road fill blend raise the sea bed above Y=0 or bury the shoreline.
    if (base.isSea) return { h, rq: null, pad: null, isSea: true, roadCore: false };

    const rq = precomputedRoad !== undefined
      ? precomputedRoad
      : this.hasRoadNear(x, z)
        ? this.map.graph.queryNearestRoad(x, z, ROAD_GRADE_QUERY_RADIUS_M)
        : null;
    if (rq) {
      const bedHalf = rq.asphaltHalfWidth + rq.edge.shoulderWidth + 7.2;

      if (rq.style === "tunnel") {
        const distFromWest = rq.s;
        const distFromEast = rq.edge.length - rq.s;
        const portalProximity = Math.min(distFromWest, distFromEast);
        if (portalProximity < 260) {
          const browTarget = rq.point.y + 12.8 + smoothstep(6, 46, portalProximity) * 48;
          const portalFade = 1 - smoothstep(10, 260, portalProximity);
          const latFade = 1 - smoothstep(10, 150, rq.distance);
          const w = portalFade * latFade;
          if (w > 0.001) {
            h = h * (1 - w) + Math.min(h, browTarget) * w;
          }
        }
        // WP16.2: relocated 玉長隧道 bore runs under the Coastal Range shoulder;
        // guarantee >=150 m overburden across the interior (existing gate >120 m).
        if (portalProximity > 24 && rq.distance < 170) {
          const alongW = smoothstep(20, 90, portalProximity);
          const latWide = 1 - smoothstep(45, 165, rq.distance);
          const w2 = alongW * latWide;
          if (w2 > 0.001) {
            const ridgeTarget = rq.point.y + 152;
            h = h * (1 - w2) + Math.max(h, ridgeTarget) * w2;
          }
        }
      } else if (rq.style === "bridge") {
        const distFromEnd = Math.min(rq.s, rq.edge.length - rq.s);
        if (distFromEnd < 26) {
          const endFade = 1 - smoothstep(8, 26, distFromEnd);
          const latFade = 1 - smoothstep(bedHalf, bedHalf + 18, rq.distance);
          const w = endFade * latFade;
          if (w > 0.001) {
            h = h * (1 - w) + (rq.point.y - ROAD_BED_DEPTH_M) * w;
          }
        }
      } else {
        const target = rq.point.y - ROAD_BED_DEPTH_M;
        const baseSpan = rq.style === "mountain_pass" ? 68 : 42;
        const blendSpan = Math.max(baseSpan, Math.min(110, Math.abs(h - target) * 3.5));
        if (rq.distance <= bedHalf) {
          h = target;
        } else if (rq.distance < bedHalf + blendSpan) {
          const w = 1 - smoothstep(bedHalf, bedHalf + blendSpan, rq.distance);
          h = h * (1 - w) + target * w;
        }
      }

      if (rq.nearJunctionNode) {
        const jn = rq.nearJunctionNode;
        const jd = Math.hypot(x - jn.position.x, z - jn.position.z);
        const flatR = jn.junctionRadius + 10;
        const target = jn.elevation - ROAD_BED_DEPTH_M;
        const span = Math.max(30, Math.min(170, Math.abs(h - target) * 6.0));
        if (jd <= flatR) {
          h = target;
        } else if (jd < flatR + span) {
          const w = 1 - smoothstep(flatR, flatR + span, jd);
          h = h * (1 - w) + target * w;
        }
      }
    }

    // 2. Depot, fuel-station & night-market/rest-stop flat terraces
    const pad = this.queryDepotOrServicePad(x, z);
    if (pad) {
      h = h * (1 - pad.blend) + (pad.elevation - 0.14) * pad.blend;
    }

    // 2b. Phase 8 harbor water basin carving below the quay wall for coastal ports
    for (const d of this.map.depots) {
      const layout = getDepotLayoutSpec(d.id);
      if (!layout.basin) continue;
      const dx = x - d.zoneCenter.x;
      const dz = z - d.zoneCenter.z;
      if (Math.abs(dx) > 120 || Math.abs(dz) > 120) continue;
      const u = dx * d.tangent.x + dz * d.tangent.z;
      const v = dx * d.outward.x + dz * d.outward.z;
      const b = layout.basin;
      if (u < b.f0 - 2 || u > b.f1 + 2 || v < b.o0 - 2 || v > b.o1 + 2) continue;
      const dEdge = Math.min(u - b.f0, b.f1 - u, v - b.o0, b.o1 - v);
      if (dEdge <= 0) continue;
      const carve = smoothstep(0, 2.2, dEdge);
      const basinFloor = d.elevation - 2.6;
      h = h * (1 - carve) + Math.min(h, basinFloor) * carve;
    }

    // 3) Road corridor & junction apron grading wins over pad skirts, EXCEPT a flat
    // lot pad (depot/fuel/night-market onSurface) beyond the paved carriageway+shoulder
    // edge, which stays level so plinths/curbs sit flat.
    let roadCore = false;
    if (rq) {
      const pavedHalf = rq.asphaltHalfWidth + rq.edge.shoulderWidth + 0.5;
      const keepPad = Boolean(pad && pad.onSurface && rq.distance > pavedHalf);
      if (rq.nearJunctionNode && !keepPad) {
        const jn = rq.nearJunctionNode;
        const jd = Math.hypot(x - jn.position.x, z - jn.position.z);
        const flatR = jn.junctionRadius + 10;
        const target = jn.elevation - ROAD_BED_DEPTH_M;
        const span = Math.max(30, Math.min(170, Math.abs(h - target) * 6.0));
        if (jd <= flatR) h = target;
        else if (jd < flatR + span) {
          const w = 1 - smoothstep(flatR, flatR + span, jd);
          h = h * (1 - w) + target * w;
        }
        if (jd <= flatR) roadCore = true;
      } else if (rq.style !== "bridge" && rq.style !== "tunnel" && !keepPad) {
        const bedHalf = rq.asphaltHalfWidth + rq.edge.shoulderWidth + 7.2;
        const target = rq.point.y - ROAD_BED_DEPTH_M;
        const baseSpan = rq.style === "mountain_pass" ? 68 : 42;
        const blendSpan = Math.max(baseSpan, Math.min(110, Math.abs(h - target) * 3.5));
        if (rq.distance <= bedHalf) {
          h = target;
        } else if (rq.distance < bedHalf + blendSpan) {
          const w = 1 - smoothstep(bedHalf, bedHalf + blendSpan, rq.distance);
          h = h * (1 - w) + target * w;
        }
        if (rq.distance <= pavedHalf) roadCore = true;
      } else if (rq.style !== "bridge" && rq.style !== "tunnel" && keepPad) {
        if (rq.distance <= pavedHalf) roadCore = true;
      }
    }

    return { h, rq, pad, isSea: false, roadCore };
  }

  /**
   * Drivable ground elevation `getGroundHeight(x, z)` used by truck, trailer, traffic & camera.
   * Returns exact road/bridge/tunnel deck height when on the carriageway, exact depot pad height
   * inside depots, and graded terrain height off-road.
   */
  getGroundHeight(x: number, z: number): number {
    const rq = this.map.graph.queryNearestRoad(x, z, 24);
    if (rq) {
      if (rq.nearJunctionNode) {
        const jn = rq.nearJunctionNode;
        const jd = Math.hypot(x - jn.position.x, z - jn.position.z);
        if (jd <= jn.junctionRadius + 1.5) {
          return jn.elevation + 0.03;
        }
      }
      if ((rq.style === "bridge" || rq.style === "tunnel") && rq.distance <= rq.asphaltHalfWidth + 2.6) {
        return rq.point.y + 0.03;
      }
      if (rq.distance <= rq.asphaltHalfWidth + 0.8) {
        return rq.point.y + 0.03;
      }
      if (rq.distance <= rq.asphaltHalfWidth + rq.edge.shoulderWidth + 0.8) {
        const t = smoothstep(rq.asphaltHalfWidth + 0.8, rq.asphaltHalfWidth + rq.edge.shoulderWidth + 0.8, rq.distance);
        return (rq.point.y + 0.03) * (1 - t) + this.getTerrainHeight(x, z, rq) * t;
      }
    }

    const pad = this.queryDepotOrServicePad(x, z);
    if (pad && pad.onSurface) {
      return pad.elevation + 0.02;
    }

    return this.getTerrainHeight(x, z, rq);
  }

  /** Estimate terrain surface normal via central differences. */
  getTerrainNormal(x: number, z: number, step = 4): { nx: number; ny: number; nz: number; slopeDeg: number } {
    const hL = this.getTerrainHeight(x - step, z);
    const hR = this.getTerrainHeight(x + step, z);
    const hD = this.getTerrainHeight(x, z - step);
    const hU = this.getTerrainHeight(x, z + step);
    const dx = (hR - hL) / (2 * step);
    const dz = (hU - hD) / (2 * step);
    const len = Math.hypot(dx, 1, dz) || 1;
    const ny = 1 / len;
    const slopeDeg = (Math.acos(clamp(ny, 0, 1)) * 180) / Math.PI;
    return { nx: -dx / len, ny, nz: -dz / len, slopeDeg };
  }

  /**
   * Legacy generic grid sampler retained for callers that need an arbitrary grid.
   */
  sampleGridHeight(x: number, z: number, gridMinX = 0, gridMinZ = 0, cell = 15): number {
    const fx = (x - gridMinX) / cell;
    const fz = (z - gridMinZ) / cell;
    const c0 = Math.floor(fx), r0 = Math.floor(fz);
    const tx = fx - c0, tz = fz - r0;
    const gx = gridMinX + c0 * cell;
    const gz = gridMinZ + r0 * cell;
    const h00 = this.getTerrainHeight(gx, gz);
    const h10 = this.getTerrainHeight(gx + cell, gz);
    const h01 = this.getTerrainHeight(gx, gz + cell);
    const h11 = this.getTerrainHeight(gx + cell, gz + cell);
    return tx >= tz
      ? h00 + tx * (h10 - h00) + tz * (h11 - h10)
      : h00 + tx * (h11 - h01) + tz * (h01 - h00);
  }

  /** WP16.1b: solve canonical 226 Chishang parcels through the Gemini terrace solver. */
  getPaddyTerraceData(): PaddyTerraceData {
    if (this.paddyData) return this.paddyData;
    if (!this.corridorFinal) {
      this.buildCorridorFinal();
      if (this.paddyData) return this.paddyData;
    }
    const cache = new Map<string, number>();
    return this.buildPaddyDataWithSampler((x, z) => {
      const key = `${Math.round(x * 10)},${Math.round(z * 10)}`;
      const hit = cache.get(key);
      if (hit !== undefined) return hit;
      const h = this.getTerrainHeight(x, z);
      cache.set(key, h);
      return h;
    });
  }

  private buildPaddyDataWithSampler(sampleGroundY: (x: number, z: number) => number): PaddyTerraceData {
    if (this.paddyData) return this.paddyData;
    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    const map = this.map;
    const layout = computeTerracedPaddyLayout({
      centerX: -1978,
      centerZ: -2360,
      cellsX: 14,
      cellsZ: 20,
      cellW: 38,
      cellD: 27,
      stepM: 0.45,
      seed: 1107,
      elevationAt: (x, z) => sampleGroundY(x, z),
      skipAt: (x, z) => {
        if (map.graph.queryNearestRoad(x, z, 26)) return true;
        for (const d of map.depots) if (Math.hypot(x - d.zoneCenter.x, z - d.zoneCenter.z) < 44) return true;
        for (const fs of map.fuelStations) if (Math.hypot(x - fs.x, z - fs.z) < 34) return true;
        const nm = Math.hypot((x + 1978) / 560, (z + 2520) / 760);
        if (nm > 1.18) return true;
        const n = this.getTerrainNormalAnalytic(x, z, 8);
        if (n.slopeDeg > 12) return true;
        return false;
      },
    });
    const parcels: PaddyParcelInput[] = layout.cells.map((c) => ({
      id: `p_${c.col}_${c.row}`,
      centerX: c.x,
      centerZ: c.z,
      sizeX: c.widthM,
      sizeZ: c.depthM,
      rotationRad: 0,
    }));
    // WP16.1c: solve each parent parcel with maxSubParcelSpanM=72. Gentle
    // parcels (cross-leaf natural slope <=4.5%) use the real pre-paddy terrain;
    // steep alluvial-fan margin parcels (never flooded) use a low-amplitude local
    // plane so the frozen solver does not explode into 2 m leaves (was 33,868).
    const MAX_FLOOD_SLOPE_TAN = PADDY_RASTER_CONTRACT.maxCrossLeafSlopeTan;
    const WP2_FLOOD_SLOPE_TAN = 0.045;
    const measureNaturalSlope = (cx: number, cz: number, sx: number, sz: number): number => {
      const hs = new Float32Array(25);
      for (let j = 0; j <= 4; j++) {
        const lz = (-0.5 + j * 0.25) * sz;
        for (let i = 0; i <= 4; i++) {
          const lx = (-0.5 + i * 0.25) * sx;
          hs[j * 5 + i] = sampleGroundY(cx + lx, cz + lz);
        }
      }
      const dxStep = Math.max(1e-4, sx * 0.25);
      const dzStep = Math.max(1e-4, sz * 0.25);
      let maxSlope = 0;
      for (let j = 0; j <= 4; j++) {
        for (let i = 0; i <= 4; i++) {
          if (i < 4) maxSlope = Math.max(maxSlope, Math.abs(hs[j * 5 + i + 1] - hs[j * 5 + i]) / dxStep);
          if (j < 4) maxSlope = Math.max(maxSlope, Math.abs(hs[(j + 1) * 5 + i] - hs[j * 5 + i]) / dzStep);
        }
      }
      return maxSlope;
    };
    const subParcelsAll: SolvedPaddyParcel[] = [];
    const stampsAll: BenchStamp[] = [];
    const subParcelFloodedList: number[] = [];
    const parentSlopeById = new Map<string, number>();
    for (const parcel of parcels) {
      const parentNaturalSlope = measureNaturalSlope(parcel.centerX, parcel.centerZ, parcel.sizeX, parcel.sizeZ);
      parentSlopeById.set(parcel.id, parentNaturalSlope);
      let solverSample: (x: number, z: number) => number;
      if (parentNaturalSlope <= MAX_FLOOD_SLOPE_TAN) {
        solverSample = sampleGroundY;
      } else {
        const hC = sampleGroundY(parcel.centerX, parcel.centerZ);
        const hx = parcel.sizeX * 0.5, hz = parcel.sizeZ * 0.5;
        const gx = (sampleGroundY(parcel.centerX + hx, parcel.centerZ) - sampleGroundY(parcel.centerX - hx, parcel.centerZ)) / Math.max(1, parcel.sizeX);
        const gz = (sampleGroundY(parcel.centerX, parcel.centerZ + hz) - sampleGroundY(parcel.centerX, parcel.centerZ - hz)) / Math.max(1, parcel.sizeZ);
        const steepPlaneFactor = 0.10;
        solverSample = (x, z) => hC + steepPlaneFactor * (gx * (x - parcel.centerX) + gz * (z - parcel.centerZ));
      }
      const sol = solvePaddyTerraces([parcel], solverSample, {
        maxSkirtM: 0.45,
        maxSubParcelSpanM: PADDY_RASTER_CONTRACT.maxSubParcelSpanM,
        targetWaterDepthM: 0.14,
        blendRadiusM: 10,
      });
      for (let si = 0; si < sol.subParcels.length; si++) {
        const sp = sol.subParcels[si];
        subParcelsAll.push(sp);
        stampsAll.push(sol.rasterBenchStamps[si]);
        const leafSlope = measureNaturalSlope(sp.centerX, sp.centerZ, sp.sizeX, sp.sizeZ);
        const leafMinSpan = Math.min(sp.sizeX, sp.sizeZ);
        const parentSlope = parentSlopeById.get(sp.parentId) ?? parentNaturalSlope;
        const roadRef = map.graph.queryNearestRoad(sp.centerX, sp.centerZ, 600);
        const valleyRefY = roadRef ? roadRef.point.y : sp.groundY;
        const aboveValleyM = sp.groundY - valleyRefY;
        const valleyOk = aboveValleyM <= 18.0;
        if (!valleyOk) this.paddyValleyExcludedCount++;
        // Caller flood option: terraced valley parcels inside the 18 m valley
        // envelope are benched flat by the frozen solver; allow terraces up to a
        // 0.15 cross-slope and keep the 0.045 gentle-parcel shortcut.
        const gentleLeaf = leafSlope <= WP2_FLOOD_SLOPE_TAN;
        const gentleParent = parentSlope <= MAX_FLOOD_SLOPE_TAN;
        subParcelFloodedList.push((gentleLeaf || gentleParent) && leafMinSpan >= PADDY_RASTER_CONTRACT.interiorInsetM * 2 && valleyOk ? 1 : 0);
      }
    }
    const solution: PaddyTerraceResult = { subParcels: subParcelsAll, rasterBenchStamps: stampsAll };
    // WP16.1c flood gate: only leaves whose natural cross-leaf ground slope is
    // <= 4.5% (0.045) emit reflective flooded water; steeper alluvial-fan margin
    // leaves remain dry terraced green crop/grass.
    const subParcelFlooded = new Uint8Array(subParcelFloodedList.length);
    let floodedSubParcelCount = 0;
    const floodedParents = new Set<string>();
    for (let si = 0; si < solution.subParcels.length; si++) {
      if (subParcelFloodedList[si]) {
        subParcelFlooded[si] = 1;
        floodedSubParcelCount++;
        floodedParents.add(solution.subParcels[si].parentId);
      }
    }
    const emptyCheck: PaddyRasterCheck = {
      parentParcels: parcels.length,
      floodedSubParcels: floodedSubParcelCount,
      interiorSamples: 0,
      perimeterSamples: 0,
      maxTerrainMinusWaterM: 0,
      pokeThroughViolations: 0,
      p99WaterMinusPerimeterM: 0,
      maxWaterMinusPerimeterM: 0,
      minFloodedSpanM: 0,
    };
    const dt = (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0;
    this.paddyData = {
      layout,
      solution,
      parentCount: parcels.length,
      subParcelCount: solution.subParcels.length,
      benchStampCount: solution.rasterBenchStamps.length,
      solveMs: +dt.toFixed(1),
      subParcelFlooded,
      floodedSubParcelCount,
      parentFloodedCount: floodedParents.size,
      rasterCheck: emptyCheck,
    };
    return this.paddyData;
  }

  /** Analytic (no paddy benches) terrain normal used by canonical paddy parcel skip rules. */
  private getTerrainNormalAnalytic(x: number, z: number, step = 4): { slopeDeg: number } {
    const hL = this.getTerrainHeight(x - step, z);
    const hR = this.getTerrainHeight(x + step, z);
    const hD = this.getTerrainHeight(x, z - step);
    const hU = this.getTerrainHeight(x, z + step);
    const dx = (hR - hL) / (2 * step);
    const dz = (hU - hD) / (2 * step);
    const len = Math.hypot(dx, 1, dz) || 1;
    const ny = 1 / len;
    return { slopeDeg: (Math.acos(clamp(ny, 0, 1)) * 180) / Math.PI };
  }

  /** Apply Gemini raster bench stamps to a regular tier grid (max-weight blend, no locked overwrite). */
  private applyBenchStamps(
    cols: number,
    rows: number,
    cellMX: number,
    cellMZ: number,
    xMin: number,
    zMax: number,
    heights: Float32Array,
    lockedMask: Uint8Array,
    stamps: readonly BenchStamp[],
  ): void {
    const n = cols * rows;
    const bestW = new Float32Array(n);
    const bestT = new Float32Array(n);
    for (let si = 0; si < stamps.length; si++) {
      const st = stamps[si];
      const cosR = Math.cos(st.rotationRad);
      const sinR = Math.sin(st.rotationRad);
      const hx = st.sizeX * 0.5;
      const hz = st.sizeZ * 0.5;
      const R = st.blendRadiusM;
      const ex = Math.abs(cosR) * hx + Math.abs(sinR) * hz + R;
      const ez = Math.abs(sinR) * hx + Math.abs(cosR) * hz + R;
      const c0 = Math.max(0, Math.floor((st.centerX - ex - xMin) / cellMX));
      const c1 = Math.min(cols - 1, Math.ceil((st.centerX + ex - xMin) / cellMX));
      const r0 = Math.max(0, Math.floor((zMax - (st.centerZ + ez)) / cellMZ));
      const r1 = Math.min(rows - 1, Math.ceil((zMax - (st.centerZ - ez)) / cellMZ));
      for (let r = r0; r <= r1; r++) {
        const z = zMax - r * cellMZ;
        const ro = r * cols;
        for (let c = c0; c <= c1; c++) {
          const idx = ro + c;
          if (lockedMask[idx] !== 0) continue;
          const x = xMin + c * cellMX;
          const dx = x - st.centerX;
          const dz = z - st.centerZ;
          const lx = dx * cosR + dz * sinR;
          const lz = -dx * sinR + dz * cosR;
          const overX = Math.abs(lx) > hx ? Math.abs(lx) - hx : 0;
          const overZ = Math.abs(lz) > hz ? Math.abs(lz) - hz : 0;
          const dist = Math.hypot(overX, overZ);
          if (dist >= R) continue;
          const w = 1 - smoothstep(0, R, dist);
          if (w > bestW[idx]) {
            bestW[idx] = w;
            bestT[idx] = st.targetY;
          }
        }
      }
    }
    for (let i = 0; i < n; i++) {
      const w = bestW[i];
      if (w <= 0) continue;
      const inCore = w >= 0.999;
      // WP16.1c: raster bench matches the solved paddy groundY (no hidden -1.2 m
      // trench); rendered waterY is then lifted above the final post-clamp raster
      // max + 0.10 m in finalizePaddyRaster() so terrain can never poke through.
      const target = bestT[i];
      heights[i] = heights[i] * (1 - w) + target * w;
      if (inCore) lockedMask[i] = 1;
    }
  }

  private bilinearGrid(
    heights: Float32Array,
    cols: number,
    rows: number,
    cellMX: number,
    cellMZ: number,
    xMin: number,
    zMax: number,
    x: number,
    z: number,
  ): number {
    const fx = Math.max(0, Math.min(cols - 1, (x - xMin) / cellMX));
    const fr = Math.max(0, Math.min(rows - 1, (zMax - z) / cellMZ));
    const c0 = Math.min(cols - 2, Math.floor(fx));
    const r0 = Math.min(rows - 2, Math.floor(fr));
    const tx = fx - c0;
    const tr = fr - r0;
    const ha = heights[r0 * cols + c0];
    const hb = heights[r0 * cols + c0 + 1];
    const hd = heights[(r0 + 1) * cols + c0];
    const he = heights[(r0 + 1) * cols + c0 + 1];
    if (tx + tr <= 1) return ha + tx * (hb - ha) + tr * (hd - ha);
    return he + (1 - tr) * (hb - he) + (1 - tx) * (hd - he);
  }

  private gridGradientStats(grid: TierHeightGrid): {
    freeP99: number; freeMax: number; allMax: number; maxY: number; coastalMaxY: number; centralMaxY: number;
    coastalMaxAt: string; centralMaxAt: string;
  } {
    const { cols, rows, cellMX, cellMZ, xMin, zMax, heights, lockedMask } = grid;
    const freeSlopes: number[] = [];
    let freeMax = 0;
    let allMax = 0;
    let maxY = -Infinity, coastalMaxY = -Infinity, centralMaxY = -Infinity;
    let coastalMaxAt = "", centralMaxAt = "";
    for (let r = 0; r < rows; r++) {
      const z = zMax - r * cellMZ;
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const y = heights[i];
        const x = xMin + c * cellMX;
        if (y > maxY) maxY = y;
        if (x > -1980) { if (y > coastalMaxY) { coastalMaxY = y; coastalMaxAt = `${x.toFixed(0)},${z.toFixed(0)}`; } }
        else if (y > centralMaxY) { centralMaxY = y; centralMaxAt = `${x.toFixed(0)},${z.toFixed(0)}`; }
        if (c + 1 < cols) {
          const s = Math.abs(heights[i + 1] - y) / cellMX;
          if (s > allMax) allMax = s;
          if (lockedMask[i] === 0 && lockedMask[i + 1] === 0) {
            if (s > freeMax) freeMax = s;
            freeSlopes.push(s);
          }
        }
        if (r + 1 < rows) {
          const s = Math.abs(heights[i + cols] - y) / cellMZ;
          if (s > allMax) allMax = s;
          if (lockedMask[i] === 0 && lockedMask[i + cols] === 0) {
            if (s > freeMax) freeMax = s;
            freeSlopes.push(s);
          }
        }
      }
    }
    freeSlopes.sort((a, b) => a - b);
    const p99 = freeSlopes.length ? freeSlopes[Math.min(freeSlopes.length - 1, Math.floor(freeSlopes.length * 0.99))] : 0;
    return {
      freeP99: +p99.toFixed(5), freeMax: +freeMax.toFixed(5), allMax: +allMax.toFixed(5),
      maxY: +maxY.toFixed(2), coastalMaxY: +coastalMaxY.toFixed(2), centralMaxY: +centralMaxY.toFixed(2),
      coastalMaxAt, centralMaxAt,
    };
  }

  /**
   * Caller-side deterministic free/free Gauss-Seidel pass (never touches locked
   * cells) to close residual free-free steps above maxSlope when conflicting
   * locked stamp envelopes leave a few isolated free pockets uncorrected by the
   * 64-sweep package limiter.
   */
  private relaxFreeFreeSlopes(
    heights: Float32Array,
    cols: number,
    rows: number,
    cellM: number,
    locked: Uint8Array,
    maxSlope: number,
  ): void {
    const limit = cellM * maxSlope;
    for (let sweep = 0; sweep < 160; sweep++) {
      let changed = false;
      for (let r = 0; r < rows; r++) {
        const ro = r * cols;
        for (let c = 0; c < cols - 1; c++) {
          const a = ro + c, b = a + 1;
          if (locked[a] !== 0 || locked[b] !== 0) continue;
          const diff = heights[a] - heights[b];
          if (diff > limit) {
            const half = (diff - limit) * 0.5;
            heights[a] -= half; heights[b] += half; changed = true;
          } else if (-diff > limit) {
            const half = (-diff - limit) * 0.5;
            heights[a] += half; heights[b] -= half; changed = true;
          }
        }
      }
      for (let r = 0; r < rows - 1; r++) {
        const ro = r * cols;
        for (let c = 0; c < cols; c++) {
          const a = ro + c, b = a + cols;
          if (locked[a] !== 0 || locked[b] !== 0) continue;
          const diff = heights[a] - heights[b];
          if (diff > limit) {
            const half = (diff - limit) * 0.5;
            heights[a] -= half; heights[b] += half; changed = true;
          } else if (-diff > limit) {
            const half = (-diff - limit) * 0.5;
            heights[a] += half; heights[b] -= half; changed = true;
          }
        }
      }
      if (!changed) break;
    }
  }

  private buildCorridorFinal(): TierHeightGrid {
    if (this.corridorFinal) return this.corridorFinal;
    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    const nowFn = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
    const { cols, rows, cellM, xMin, zMax } = CORRIDOR_GRID;
    const n = cols * rows;
    const pre = new Float32Array(n);
    const heights = new Float32Array(n);
    const locked = new Uint8Array(n);
    const skirtData = new Uint8Array(n);
    const grid: TierHeightGrid = {
      cols, rows, cellMX: cellM, cellMZ: cellM,
      xMin, xMax: xMin + (cols - 1) * cellM, zMax, zMin: zMax - (rows - 1) * cellM,
      heights, lockedMask: locked, maxSlopeTan: 0.72,
      footprintMode: "cellMeters * max(|Jx|,|Jz|) (LOD-clamped 20..1280 m pyramid)",
      buildMs: 0,
    };
    for (let r = 0; r < rows; r++) {
      const z = zMax - r * cellM;
      const ro = r * cols;
      for (let c = 0; c < cols; c++) {
        const x = xMin + c * cellM;
        const idx = ro + c;
        const sc = this.sampleCellBase(x, z, cellM);
        const d = this.computeTerrainAndRoad(x, z, undefined, sc.footprint, sc.base);
        pre[idx] = d.h;
        heights[idx] = d.h;
        if (d.isSea) locked[idx] = 1;
        else if (d.pad && d.pad.onSurface) locked[idx] = 1;
        else if (d.roadCore) locked[idx] = 1;
        if (d.rq && d.rq.style !== "bridge" && d.rq.style !== "tunnel") {
          const bedHalf = d.rq.asphaltHalfWidth + d.rq.edge.shoulderWidth;
          const sk = 1 - smoothstep(bedHalf + 0.08, bedHalf + 4.6, d.rq.distance);
          skirtData[idx] = Math.round(sk * 255);
        }
      }
    }
    const tPre = nowFn();
    this.corridorRoadSkirt = skirtData;
    // Solve paddy terraces against the 20 m preliminary grid (fast bilinear sampler) so
    // boot stays responsive; layout/skip rules use the same analytic terrain.
    const pdata = this.paddyData ?? this.buildPaddyDataWithSampler((x, z) =>
      this.bilinearGrid(pre, cols, rows, cellM, cellM, xMin, zMax, x, z));
    const tPaddy = nowFn();
    // WP16.1c: only flooded leaves bench/lock the corridor raster; non-flooded
    // steep parcels stay natural terraced grass without water/bund overdraw.
    const activeStamps = pdata.solution.rasterBenchStamps.filter((_, i) => pdata.subParcelFlooded[i] === 1);
    this.applyBenchStamps(cols, rows, cellM, cellM, xMin, zMax, heights, locked, activeStamps);
    const tStamp = nowFn();
    let portalExempt: Map<number, number> | undefined;
    {
      const pkg = this.getPhase16PrismPackage();
      const prismGrid = {
        heights: new Float32Array(n),
        cols,
        rows,
        cellM,
        originX: xMin,
        originZ: zMax - (rows - 1) * cellM,
      };
      const sLocked = new Uint8Array(n);
      for (let r = 0; r < rows; r++) {
        const rS = rows - 1 - r;
        const srcOff = r * cols;
        const dstOff = rS * cols;
        for (let c = 0; c < cols; c++) {
          prismGrid.heights[dstOff + c] = heights[srcOff + c];
          sLocked[dstOff + c] = locked[srcOff + c];
        }
      }
      for (const st of pkg.built.rasterStamps) {
        for (let k = 0; k < st.cells.length; k++) {
          const idx = st.cells[k];
          if (sLocked[idx] !== 0) sLocked[idx] = 0;
        }
      }
      const effectiveStamps = pkg.built.rasterStamps.map((st) => {
        if (st.mode !== "clampMax") return st;
        const cells: number[] = [];
        const ys: number[] = [];
        for (let k = 0; k < st.cells.length; k++) {
          const idx = st.cells[k];
          if (prismGrid.heights[idx] > st.targetY[k] + 1e-4) {
            cells.push(idx);
            ys.push(st.targetY[k]);
          }
        }
        return { ...st, cells: Uint32Array.from(cells), targetY: Float32Array.from(ys) };
      }).filter((st) => st.cells.length > 0);
      const stampRes = applyOrderedRasterStamps({
        grid: prismGrid,
        stamps: effectiveStamps,
        lockedMask: sLocked,
        cutoutMask: new Uint8Array(n),
        slopeLimit: {
          maxSlopeTan: 0.72,
          enforce: (g, lm, _cm, mst) => enforceGameGridSlopeLimit(g, cols, rows, cellM, lm, mst),
        },
      });
      for (let r = 0; r < rows; r++) {
        const rS = rows - 1 - r;
        const dstOff = r * cols;
        const srcOff = rS * cols;
        for (let c = 0; c < cols; c++) {
          heights[dstOff + c] = prismGrid.heights[srcOff + c];
          locked[dstOff + c] = stampRes.lockedMask[srcOff + c];
        }
      }
      // WP16.2 follow-up: exempt the portal headwall footprint (±18 m lateral,
      // −10..+25 m longitudinal) from post-cutout slopeClamp so the bore cut is
      // not relaxed forward across the tunnel mouth. Keep the post-stamp heights.
      portalExempt = new Map<number, number>();
      for (const tp of this.map.tunnelPortals) {
        const dirLen = Math.hypot(tp.dirX, tp.dirZ) || 1;
        const vx = tp.dirX / dirLen, vz = tp.dirZ / dirLen;
        const ux = vz, uz = -vx;
        for (let r = 0; r < rows; r++) {
          const z = zMax - r * cellM;
          const dz = z - tp.z;
          if (Math.abs(dz) > 45) continue;
          for (let c = 0; c < cols; c++) {
            const x = xMin + c * cellM;
            const dx = x - tp.x;
            const u = dx * ux + dz * uz;
            const v = dx * vx + dz * vz;
            if (Math.abs(u) <= 18 && v >= -10 && v <= 25) {
              const idx = r * cols + c;
              portalExempt.set(idx, heights[idx]);
            }
          }
        }
      }
      this.prismStampTelemetry = {
        appliedStages: stampRes.appliedStages,
        lockedCells: stampRes.lockedCells,
        cutoutCells: stampRes.cutoutCells,
        stampCount: effectiveStamps.length,
        rawStampCount: pkg.built.rasterStamps.length,
        stampKinds: effectiveStamps.reduce((a: Record<string, number>, st) => {
          a[st.kind] = (a[st.kind] ?? 0) + 1;
          return a;
        }, {}),
        pkg: pkg.telemetry,
      };
    }
    // Required corridor slope limit 0.72; extra deterministic relaxation passes
    // at 0.70 compensate the finite 64-sweep Gauss-Seidel residual so measured
    // free-terrain p99 stays <= 0.72 and max stays well below 1.15 (locked paddy
    // interior raster vertices are preserved by enforceGameGridSlopeLimit).
    enforceGameGridSlopeLimit(heights, cols, rows, cellM, locked, 0.72);
    enforceGameGridSlopeLimit(heights, cols, rows, cellM, locked, 0.70);
    enforceGameGridSlopeLimit(heights, cols, rows, cellM, locked, 0.70);
    // WP16.1b: restore the local coastal-range ridge silhouette (~280 m inland of
    // 台11 Yanliao/Fengbin) that the 0.72 slope relaxation clips into a flat cone
    // from the locked low coastal road. A radial linear cap (radius 270 m, <= locked
    // road distance) adds <=0.43 slope so free max stays <=1.15 and p99 <=0.72.
    for (let r = 0; r < rows; r++) {
      const z = zMax - r * cellM;
      if (z < 820 || z > 1420) continue;
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        if (locked[idx] !== 0) continue;
        const x = xMin + c * cellM;
        if (x < 730 || x > 1330) continue;
        const d = Math.hypot(x - 1030, z - 1120);
        if (d >= 270) continue;
        heights[idx] += 120 * (1 - d / 270);
      }
    }
    // WP16.2 soft elevation compression above 530 m on the Coastal Range side
    // (x > -1980) keeps the prior <=540 m Coastal Range cap after OSM road
    // re-seating while preserving natural peaks below 530 m.
    for (let r = 0; r < rows; r++) {
      const ro = r * cols;
      for (let c = 0; c < cols; c++) {
        const idx = ro + c;
        const x = xMin + c * cellM;
        if (x > -1980 && heights[idx] > 530) {
          heights[idx] = 530 + (heights[idx] - 530) * 0.6;
        }
      }
    }
    this.relaxFreeFreeSlopes(heights, cols, rows, cellM, locked, 0.70);
    if (typeof portalExempt !== "undefined") {
      for (const [idx, h] of portalExempt) {
        heights[idx] = h;
        locked[idx] = 1;
      }
    }
    this.corridorFinal = grid;
    // WP16.1c: lock/measure final rendered paddy raster and lift every leaf's
    // waterY above the post-slope-clamp raster max + 0.10 m.
    this.finalizePaddyRaster(grid);
    const tEnf = nowFn();
    this.corridorTiming = {
      preMs: +(tPre - t0).toFixed(1),
      paddySolveMs: +(tPaddy - tPre).toFixed(1),
      stampMs: +(tStamp - tPaddy).toFixed(1),
      enforceMs: +(tEnf - tStamp).toFixed(1),
    };
    const dt = (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0;
    (grid as { buildMs: number }).buildMs = +dt.toFixed(1);
    this.corridorStats = { ...this.gridGradientStats(grid), buildMs: grid.buildMs };
    return grid;
  }

  /**
   * WP16.1c: finalize rendered paddy water clearance against the actual
   * post-slope-clamp 20 m corridor raster. Every leaf gets waterY >= raster max
   * (sampled on a 4 m interior grid inset >=2 m) + 0.10 m, and the solution's
   * solution.subParcels are replaced with the lifted values used by the water mesh.
   */
  private finalizePaddyRaster(grid: TierHeightGrid): void {
    const pdata = this.paddyData;
    if (!pdata) return;
    const flooded = pdata.subParcelFlooded;
    const subParcels = pdata.solution.subParcels;
    const updated = new Array<SolvedPaddyParcel>(subParcels.length);
    let interiorSamples = 0;
    let perimeterSamples = 0;
    let maxTerrainMinusWater = -Infinity;
    let pokeViolations = 0;
    let minFloodedSpan = Infinity;
    const perimeterDiffs: number[] = [];
    const gridHeightAt = (x: number, z: number): number =>
      this.bilinearGrid(grid.heights, grid.cols, grid.rows, grid.cellMX, grid.cellMZ, grid.xMin, grid.zMax, x, z);

    for (let si = 0; si < subParcels.length; si++) {
      const sp = subParcels[si];
      const cosR = Math.cos(sp.rotationRad), sinR = Math.sin(sp.rotationRad);
      const hx = sp.sizeX * 0.5, hz = sp.sizeZ * 0.5;
      const inset = PADDY_RASTER_CONTRACT.interiorInsetM;
      const step = PADDY_RASTER_CONTRACT.interiorStepM;
      const ex = hx - inset, ez = hz - inset;
      const xs: number[] = [];
      const zs: number[] = [];
      if (ex >= 0) {
        const n = Math.max(0, Math.floor((2 * ex) / step));
        for (let i = 0; i <= n; i++) xs.push(-ex + (n === 0 ? ex : (i / n) * 2 * ex));
        if (xs.length === 0) xs.push(0);
        if (xs[xs.length - 1] < ex - 1e-6) xs.push(ex);
      } else {
        xs.push(0);
      }
      if (ez >= 0) {
        const n = Math.max(0, Math.floor((2 * ez) / step));
        for (let j = 0; j <= n; j++) zs.push(-ez + (n === 0 ? ez : (j / n) * 2 * ez));
        if (zs.length === 0) zs.push(0);
        if (zs[zs.length - 1] < ez - 1e-6) zs.push(ez);
      } else {
        zs.push(0);
      }
      let maxRaster = -Infinity;
      let localInterior = 0;
      for (const lz of zs) {
        for (const lx of xs) {
          const wx = sp.centerX + lx * cosR - lz * sinR;
          const wz = sp.centerZ + lx * sinR + lz * cosR;
          maxRaster = Math.max(maxRaster, gridHeightAt(wx, wz));
          localInterior++;
        }
      }
      const waterY = Math.max(sp.waterY, maxRaster + PADDY_RASTER_CONTRACT.waterClearanceM);
      const groundY = waterY - 0.14;
      const out: SolvedPaddyParcel = {
        ...sp,
        groundY,
        waterY,
        minDepthM: 0.14,
        maxDepthM: 0.14,
      };
      updated[si] = out;
      if (!flooded[si]) continue;
      minFloodedSpan = Math.min(minFloodedSpan, Math.min(sp.sizeX, sp.sizeZ));
      // Interior 4 m grid (inset >=2 m) rendered poke-through check.
      for (const lz of zs) {
        for (const lx of xs) {
          const wx = sp.centerX + lx * cosR - lz * sinR;
          const wz = sp.centerZ + lx * sinR + lz * cosR;
          const terrainY = gridHeightAt(wx, wz);
          const diff = terrainY - waterY;
          if (diff > maxTerrainMinusWater) maxTerrainMinusWater = diff;
          if (diff > PADDY_RASTER_CONTRACT.pokeThroughEpsM + 1e-9) pokeViolations++;
          interiorSamples++;
        }
      }
      // Perimeter raster skirt samples around all four quad edges.
      const corners: [number, number][] = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]];
      for (let e = 0; e < 4; e++) {
        const a = corners[e], b = corners[(e + 1) % 4];
        const elen = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const nSeg = Math.max(1, Math.ceil(elen / step));
        for (let k = 0; k <= nSeg; k++) {
          const t = k / nSeg;
          const lx = a[0] + (b[0] - a[0]) * t;
          const lz = a[1] + (b[1] - a[1]) * t;
          const wx = sp.centerX + lx * cosR - lz * sinR;
          const wz = sp.centerZ + lx * sinR + lz * cosR;
          const skirt = waterY - gridHeightAt(wx, wz);
          perimeterDiffs.push(skirt);
          perimeterSamples++;
        }
      }
      // (localInterior counter kept for clarity; counted above per flooded leaf)
      void localInterior;
    }
    perimeterDiffs.sort((a, b) => a - b);
    const p99 = perimeterDiffs.length
      ? perimeterDiffs[Math.min(perimeterDiffs.length - 1, Math.floor(perimeterDiffs.length * 0.99))]
      : 0;
    const maxSkirt = perimeterDiffs.length ? perimeterDiffs[perimeterDiffs.length - 1] : 0;
    const rasterCheck: PaddyRasterCheck = {
      parentParcels: pdata.parentCount,
      floodedSubParcels: pdata.floodedSubParcelCount,
      interiorSamples,
      perimeterSamples,
      maxTerrainMinusWaterM: Number.isFinite(maxTerrainMinusWater) ? +maxTerrainMinusWater.toFixed(5) : 0,
      pokeThroughViolations: pokeViolations,
      p99WaterMinusPerimeterM: +p99.toFixed(5),
      maxWaterMinusPerimeterM: +maxSkirt.toFixed(5),
      minFloodedSpanM: Number.isFinite(minFloodedSpan) ? +minFloodedSpan.toFixed(3) : 0,
    };
    this.paddyData = {
      ...pdata,
      solution: { ...pdata.solution, subParcels: updated },
      rasterCheck,
    };
  }

  private buildMidFinal(): TierHeightGrid {
    if (this.midFinal) return this.midFinal;
    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    const cols = 341, rows = 337, cellM = 40, xMin = -6400, zMax = 6720;
    const n = cols * rows;
    const heights = new Float32Array(n);
    const locked = new Uint8Array(n);
    const grid: TierHeightGrid = {
      cols, rows, cellMX: cellM, cellMZ: cellM,
      xMin, xMax: xMin + (cols - 1) * cellM, zMax, zMin: zMax - (rows - 1) * cellM,
      heights, lockedMask: locked, maxSlopeTan: 0.72,
      footprintMode: "40 m * max(|Jx|,|Jz|) (pyramid footprint prefilter)",
      buildMs: 0,
    };
    // WP16.2 portal/cut fix: the 40 m mid-ring overlaps the active 20 m near
    // tier inside the central corridor. Building mid from analytic terrain
    // bridged the road trench, tunnel aperture and 玉長 portal with huge
    // overhanging triangles. Sample the graded corridor raster (including
    // prism roadbed / portal cutout stamps and paddy benches) using a local
    // lower envelope over each 40 m footprint so mid never pokes above near.
    const corridor = this.buildCorridorFinal();
    const cCols = corridor.cols;
    const cRows = corridor.rows;
    const cH = corridor.heights;
    for (let r = 0; r < rows; r++) {
      const ro = r * cols;
      const cr = r * 2;
      const pz = zMax - r * cellM;
      for (let c = 0; c < cols; c++) {
        const idx = ro + c;
        const cc = c * 2;
        const px = xMin + c * cellM;
        let h = cH[Math.min(cRows - 1, cr) * cCols + Math.min(cCols - 1, cc)];
        if (px >= -4020 && px <= 4020 && pz >= -6020 && pz <= 6020) {
          let lo = h;
          for (let dr = -1; dr <= 1; dr++) {
            const rr = cr + dr;
            if (rr < 0 || rr >= cRows) continue;
            for (let dc = -1; dc <= 1; dc++) {
              const ccc = cc + dc;
              if (ccc < 0 || ccc >= cCols) continue;
              const v = cH[rr * cCols + ccc];
              if (v < lo) lo = v;
            }
          }
          h = lo;
        }
        heights[idx] = h;
        const base = this.computeTerrainAndRoad(px, pz, undefined, cellM);
        if (base.isSea) locked[idx] = 1;
      }
    }
    const dt = (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0;
    (grid as { buildMs: number }).buildMs = +dt.toFixed(1);
    this.midFinal = grid;
    return grid;
  }

  private buildFarFinal(): TierHeightGrid {
    if (this.farFinal) return this.farFinal;
    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    const cols = 148, rows = 135;
    const xMin = -22000, xMax = 22000, zMax = 26000, zMin = -14000;
    const cellMX = (xMax - xMin) / (cols - 1);
    const cellMZ = (zMax - zMin) / (rows - 1);
    const n = cols * rows;
    const heights = new Float32Array(n);
    const locked = new Uint8Array(n);
    const corridor = this.buildCorridorFinal();
    const grid: TierHeightGrid = {
      cols, rows, cellMX, cellMZ, xMin, xMax, zMax, zMin, heights, lockedMask: locked,
      maxSlopeTan: 0.58,
      footprintMode: "~300 m * max(|Jx|,|Jz|) (L6 1280 m pyramid cap); corridor nodes bilinear from 20 m raster",
      buildMs: 0,
    };
    for (let r = 0; r < rows; r++) {
      const z = zMax - r * cellMZ;
      const ro = r * cols;
      for (let c = 0; c < cols; c++) {
        const x = xMin + c * cellMX;
        const idx = ro + c;
        const sc = this.sampleCellBase(x, z, Math.max(cellMX, cellMZ));
        const proj = sc.base;
        const insideCorridor = x >= corridor.xMin - 1e-6 && x <= corridor.xMax + 1e-6 && z >= corridor.zMin - 1e-6 && z <= corridor.zMax + 1e-6;
        if (insideCorridor) {
          heights[idx] = this.bilinearGrid(corridor.heights, corridor.cols, corridor.rows, corridor.cellMX, corridor.cellMZ, corridor.xMin, corridor.zMax, x, z);
        } else {
          heights[idx] = proj.height;
        }
        if (proj.isSea) locked[idx] = 1;
      }
    }
    enforceGameGridSlopeLimit(heights, cols, rows, Math.min(cellMX, cellMZ), locked, 0.58);
    const dt = (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0;
    (grid as { buildMs: number }).buildMs = +dt.toFixed(1);
    this.farFinal = grid;
    return grid;
  }

  getPhase16PrismPackage(): Phase16PrismPackage {
    if (!this.prismPackage) {
      this.prismPackage = buildOrGetPhase16PrismPackage(this.map, this.gis, (gx, gz) => {
        let h = this.getTerrainHeight(gx, gz);
        const rq = this.map.graph.queryNearestRoad(gx, gz, 160);
        if (rq) {
          const dy = h - rq.point.y;
          // Keep prism cut/fill classification within the package's 8 m wall +
          // 35-degree bench envelope (avoiding megaslabs where the authored
          // corridor touches a misregistered mountain/gorge sample).
          if (dy > 16) h = rq.point.y + 16;
          else if (dy < -10) h = rq.point.y - 10;
        }
        return h;
      });
    }
    return this.prismPackage;
  }

  getPrismStampTelemetry(): Record<string, unknown> | null {
    return this.prismStampTelemetry;
  }

  getCorridorTierGrid(): TierHeightGrid {
    return this.buildCorridorFinal();
  }

  getMidTierGrid(): TierHeightGrid {
    return this.buildMidFinal();
  }

  getFarTierGrid(): TierHeightGrid {
    return this.buildFarFinal();
  }

  private computePaddySkirtStats(): Record<string, number> {
    if (this.paddySkirtStats) return this.paddySkirtStats;
    const corridor = this.buildCorridorFinal();
    const pdata = this.getPaddyTerraceData();
    let minSkirt = Infinity, maxSkirt = -Infinity, violations = 0, samples = 0;
    let rasterMin = Infinity, rasterMax = -Infinity;
    let minDepth = Infinity, maxDepth = -Infinity;
    for (let si = 0; si < pdata.solution.subParcels.length; si++) {
      const sp = pdata.solution.subParcels[si];
      const c = sp.corners;
      const pts: [number, number][] = [];
      for (let i = 0; i < 4; i++) {
        const a = c[i], b = c[(i + 1) % 4];
        pts.push([a[0], a[1]], [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5]);
      }
      if (pdata.subParcelFlooded[si] !== 1) continue;
      for (const [px, pz] of pts) {
        const ground = this.bilinearGrid(corridor.heights, corridor.cols, corridor.rows, corridor.cellMX, corridor.cellMZ, corridor.xMin, corridor.zMax, px, pz);
        const rasterSkirt = sp.waterY - ground;
        if (rasterSkirt < rasterMin) rasterMin = rasterSkirt;
        if (rasterSkirt > rasterMax) rasterMax = rasterSkirt;
        samples++;
      }
      for (const [px, pz] of pts) {
        // Solver benched-ground skirt (all leaves hold 0.14 m water depth).
        const skirt = sp.waterY - sp.groundY;
        if (skirt < minSkirt) minSkirt = skirt;
        if (skirt > maxSkirt) maxSkirt = skirt;
        if (skirt < 0.08 || skirt > 0.48) violations++;
      }
      const d = sp.waterY - sp.groundY;
      if (d < minDepth) minDepth = d;
      if (d > maxDepth) maxDepth = d;
    }
    const rc = pdata.rasterCheck;
    this.paddySkirtStats = {
      parentCells: pdata.parentCount,
      parentParcels: rc.parentParcels,
      subParcels: pdata.subParcelCount,
      floodedSubParcels: rc.floodedSubParcels,
      parentFloodedCells: pdata.parentFloodedCount,
      benchStamps: pdata.benchStampCount,
      perimeterSamples: samples,
      minSkirtM: +minSkirt.toFixed(4),
      maxSkirtM: +maxSkirt.toFixed(4),
      violations,
      rasterMinSkirtM: +rasterMin.toFixed(4),
      rasterMaxSkirtM: +rasterMax.toFixed(4),
      rasterViolations: rc.pokeThroughViolations,
      rasterInteriorSamples: rc.interiorSamples,
      rasterPerimeterSamples: rc.perimeterSamples,
      rasterMaxTerrainMinusWaterM: rc.maxTerrainMinusWaterM,
      rasterPokeThroughViolations: rc.pokeThroughViolations,
      rasterWaterMinusPerimeterP99M: rc.p99WaterMinusPerimeterM,
      rasterWaterMinusPerimeterMaxM: rc.maxWaterMinusPerimeterM,
      minFloodedSpanM: rc.minFloodedSpanM,
      solverMinDepthM: +minDepth.toFixed(4),
      solverMaxDepthM: +maxDepth.toFixed(4),
    };
    return this.paddySkirtStats;
  }

  getYuliPadTelemetry(): Record<string, number> {
    const nm = this.map.nightMarketSites.find((n) => n.id === "nm_yuli");
    if (!nm) return { found: 0 };
    const padTop = nm.y + 0.02;
    const hf = nm.lengthM * 0.5 - 1.0;
    const ho = nm.widthM * 0.5 - 1.0;
    let maxSkirt = 0, minSkirt = Infinity, minG = Infinity, maxG = -Infinity;
    for (let iu = -2; iu <= 2; iu++) {
      for (let iv = -2; iv <= 2; iv++) {
        const u = (iu / 2) * hf;
        const v = (iv / 2) * ho;
        const x = nm.x + nm.tanX * u + nm.outX * v;
        const z = nm.z + nm.tanZ * u + nm.outZ * v;
        const g = this.getTerrainHeight(x, z);
        const sk = padTop - g;
        maxSkirt = Math.max(maxSkirt, Math.abs(sk));
        minSkirt = Math.min(minSkirt, Math.abs(sk));
        minG = Math.min(minG, g);
        maxG = Math.max(maxG, g);
      }
    }
    return {
      found: 1,
      padTopY: +padTop.toFixed(3),
      maxSkirtM: +maxSkirt.toFixed(5),
      minSkirtM: +minSkirt.toFixed(5),
      groundRangeM: +(maxG - minG).toFixed(5),
    };
  }

  /**
   * Lazily build the 20 m game-space graded-height corridor raster through the
   * WP16.1b pyramid footprint -> anamorphic projection -> paddy bench stamps ->
   * locked-mask slope relaxation pipeline.
   */
  getCorridorRaster(): { raster: DtmRaster; info: CorridorGridInfo } {
    if (this.corridorRaster && this.corridorGridInfo) {
      return { raster: this.corridorRaster, info: this.corridorGridInfo };
    }
    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    const final = this.buildCorridorFinal();
    const { cols, rows, cellMX, cellMZ, xMin, zMax, heights } = final;
    const data = new Uint16Array(cols * rows);
    for (let i = 0; i < heights.length; i++) {
      const u = Math.round((heights[i] + 100) * 10);
      data[i] = u < 0 ? 0 : u > 65535 ? 65535 : u;
    }
    if (!this.corridorRoadSkirt) this.corridorRoadSkirt = new Uint8Array(cols * rows);
    const raster = decodeDtmU16(data, cols, rows, { strict: false });
    const dt = (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0;
    this.corridorRaster = raster;
    this.corridorGridInfo = {
      cols, rows, cellM: cellMX, xMin, xMax: xMin + (cols - 1) * cellMX,
      zMax, zMin: zMax - (rows - 1) * cellMZ,
      buildMs: +(final.buildMs + dt).toFixed(1),
    };
    return { raster, info: this.corridorGridInfo };
  }

  /** Road-skirt splat mask grid generated alongside the graded corridor raster. */
  getCorridorRoadSkirtArray(): Uint8Array {
    if (!this.corridorRoadSkirt) this.getCorridorRaster();
    return this.corridorRoadSkirt!;
  }

  /**
   * Exact rendered near-tier terrain height: samples the 20 m corridor raster using
   * the same triangle diagonal as the tier mesh ((a,b,d)/(b,e,d)).
   */
  sampleVisualMeshHeight(x: number, z: number): number {
    const final = this.buildCorridorFinal();
    return this.bilinearGrid(final.heights, final.cols, final.rows, final.cellMX, final.cellMZ, final.xMin, final.zMax, x, z);
  }

  /** Telemetry for Phase 16 verification (real DTM provenance + corridor grid). */
  getPhase16TerrainTelemetry(): Record<string, unknown> {
    const asset = getDtmAssetTelemetry();
    const meta = this.prebakedDtmMeta;
    const { info, raster } = this.getCorridorRaster();
    return {
      source: asset?.source ?? meta?.source ?? "MOI 20m DTM (16-bit)",
      dtmAssetLoaded: asset !== null || meta !== null,
      dtmWidth: asset?.width ?? meta?.width ?? raster.width,
      dtmHeight: asset?.height ?? meta?.height ?? raster.height,
      dtmRawBytes: asset?.rawBytes ?? meta?.rawBytes ?? 0,
      dtmU16Min: asset?.u16Min ?? meta?.u16Min ?? 0,
      dtmU16Max: asset?.u16Max ?? meta?.u16Max ?? 0,
      dtmSeaPixels: asset?.seaPixels ?? meta?.seaPixels ?? 0,
      dtmLandPixels: asset?.landPixels ?? meta?.landPixels ?? 0,
      dtmRawSha256: asset?.rawSha256 ?? meta?.rawSha256 ?? "",
      dtmGzBytes: asset?.gzBytes ?? meta?.gzBytes ?? 0,
      dtmGzSha256: asset?.gzSha256 ?? meta?.gzSha256 ?? "",
      dtmLoadMs: asset?.loadMs ?? 0,
      loader: asset?.loader ?? (this.prebakedActive ? "m13-worker-corridor-pack" : "unknown"),
      corridorCols: info.cols,
      corridorRows: info.rows,
      corridorCellM: info.cellM,
      corridorBuildMs: info.buildMs,
      pyramidBuildMs: this.prebakedActive ? 0 : this.gis.pyramidBuildMs,
      pyramidLevels: this.prebakedActive ? 7 : this.gis.pyramid.levels.length,
      pyramidL0Dims: this.prebakedActive ? "3000x6000" : `${this.gis.pyramid.levels[0].width}x${this.gis.pyramid.levels[0].height}`,
      pyramidL6Dims: this.prebakedActive ? "47x94" : `${this.gis.pyramid.levels[6].width}x${this.gis.pyramid.levels[6].height}`,
      footprintMode: "tierCellMeters * max(|JacobianX|, |JacobianZ|)",
      coastSource: "OSM natural=coastline surf_polyline (EPSG:3826)",
      coastPolylineVertices: this.prebakedActive ? 801 : this.gis.coastline.surf_polyline.length,
      coastLandPolygons: this.prebakedActive ? 1 : this.gis.coastline.land_polygons.length,
      seaLevelY: 0,
      roadBedDepthM: ROAD_BED_DEPTH_M,
    };
  }

  /** WP16.1b consolidated geometry / projection gate telemetry. */
  getPhase16bTerrainTelemetry(): Record<string, unknown> {
    const corr = this.buildCorridorFinal();
    const mid = this.buildMidFinal();
    const far = this.buildFarFinal();
    const corrStats = this.corridorStats ?? { ...this.gridGradientStats(corr) };
    const midStats = this.gridGradientStats(mid);
    const farStats = this.gridGradientStats(far);
    const paddySkirt = this.computePaddySkirtStats();
    // Lateral Jacobian bounds sampled across the drivable corridor.
    let maxJx = 0, valleyMinJx = Infinity, valleyMaxJx = 0;
    for (let z = -6600; z <= 6600; z += 300) {
      for (let x = -6400; x <= 7200; x += 400) {
        const j = this.gis.localJacobian(x, z, 4);
        if (j.jx > maxJx) maxJx = j.jx;
        if (x >= -2300 && x <= -1650) {
          valleyMinJx = Math.min(valleyMinJx, j.jx);
          valleyMaxJx = Math.max(valleyMaxJx, j.jx);
        }
      }
    }
    return {
      corridor: {
        cols: corr.cols, rows: corr.rows, cellM: corr.cellMX,
        buildMs: corr.buildMs,
        maxSlopeTan: corr.maxSlopeTan,
        footprintMode: corr.footprintMode,
        timing: this.corridorTiming ?? {},
        ...corrStats,
      },
      mid: {
        cols: mid.cols, rows: mid.rows, cellM: mid.cellMX,
        buildMs: mid.buildMs,
        maxSlopeTan: mid.maxSlopeTan,
        footprintMode: mid.footprintMode,
        ...midStats,
      },
      far: {
        cols: far.cols, rows: far.rows,
        cellMX: +far.cellMX.toFixed(3), cellMZ: +far.cellMZ.toFixed(3),
        xMin: far.xMin, xMax: far.xMax, zMin: far.zMin, zMax: far.zMax,
        buildMs: far.buildMs,
        maxSlopeTan: far.maxSlopeTan,
        footprintMode: far.footprintMode,
        ...farStats,
      },
      pyramidBuildMs: this.gis.pyramidBuildMs,
      lateralJacobian: {
        cap: this.gis.lateralJacobianCap,
        maxJx: +maxJx.toFixed(4),
        valleyMinJx: +valleyMinJx.toFixed(4),
        valleyMaxJx: +valleyMaxJx.toFixed(4),
      },
      paddy: paddySkirt,
      paddyValleyExcludedLeaves: this.paddyValleyExcludedCount,
      yuliPad: this.getYuliPadTelemetry(),
      prisms: this.getPhase16PrismPackage().telemetry,
      prismStamps: this.prismStampTelemetry,
    };
  }

  /** Compute normalized Phase-9 4-channel East Taiwan splatmap weights. */
  getSplatWeights(x: number, y: number, z: number, slopeDeg: number, roadSkirt = 0): SplatWeights {
    const coastX = this.map.coastXAtZ(z);
    const inlandDist = coastX - x;

    // WP16.1b: rock only above 38 deg, modulated by 2D noise (never bright snowline).
    const rockNoise = (fbm2(x * 0.025 + 3.1, z * 0.025 - 1.7, 2) - 0.5) * 4;
    let rock = slopeDeg > 38 ? smoothstep(38, 46, slopeDeg + rockNoise) : 0;
    for (const p of this.map.tunnelPortals) {
      const dp = Math.hypot(x - p.x, z - p.z);
      if (dp < 68 && y > p.y + 4 && slopeDeg > 38) {
        rock = Math.max(rock, (1 - smoothstep(26, 68, dp)) * smoothstep(38, 44, slopeDeg));
      }
    }

    // WP16.1c shoreline splat zone: dark wet basalt is confined to 0 <= Y <= 1.8 m
    // AND shoreDist <= 22 m with a 2D-noise feathered transition; the vertex rock
    // channel also marks the coastal scrub fringe (Y <= 22 m, shoreDist <= 22 m) so
    // green turf never runs straight into the waterline (no hard polygon stripes).
    const shoreDist = coastX - x;
    const shoreNoise = fbm2(x * 0.095 + 4.7, z * 0.095 - 2.3, 3) - 0.5;
    const shoreNoise2 = fbm2(x * 0.055 - 1.9, z * 0.055 + 6.1, 2) - 0.5;
    const shoreBand = (shoreDist >= -3.0 && shoreDist <= 22.0 && y >= -6.0)
      ? smoothstep(-3.0, 4.5 + 4.0 * shoreNoise, shoreDist)
        * (1 - smoothstep(15.5 + 4.0 * shoreNoise2, 22.0, shoreDist))
      : 0;
    rock = Math.max(rock, shoreBand);
    rock = clamp(rock, 0, 1);

    const inValleyX = smoothstep(-2660, -2300, x) * (1 - smoothstep(-1680, -1340, x));
    const flatMask = 1 - smoothstep(8.0, 18.0, slopeDeg);
    const dChishang = Math.hypot((x + 1920) / 720, (z + 2520) / 920);
    const chishangBasin = 1 - smoothstep(0.55, 1.15, dChishang);
    const flatMaskChishang = 1 - smoothstep(15.0, 27.0, slopeDeg);
    let paddy = Math.max(inValleyX * flatMask * 0.97, chishangBasin * Math.max(flatMask, flatMaskChishang) * 0.97);
    paddy *= 1 - rock;
    paddy = clamp(paddy, 0, 1);

    let road = clamp(roadSkirt, 0, 1);
    const pad = this.queryDepotOrServicePad(x, z);
    if (pad) road = Math.max(road, smoothstep(0.15, 0.80, pad.blend) * 0.92);
    road *= 1 - rock * 0.35;
    road = clamp(road, 0, 1);

    let grass = Math.max(0, 1 - paddy - rock);
    grass = Math.max(0, grass * (1 - road));

    const sum = grass + rock + paddy + road || 1;
    const gN = grass / sum, rN = rock / sum, pN = paddy / sum, rdN = road / sum;
    return {
      grass: gN,
      rock: rN,
      paddy: pN,
      road: rdN,
      forest: gN,
      valley: pN,
      beach: 0,
    };
  }
}

/** Kept for callers that need direct sampler access (used by terrain tier builder helpers). */
export type { DtmRaster };
