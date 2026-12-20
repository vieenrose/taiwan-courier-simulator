import { clamp } from "../engine/coords";
import type { EastTaiwanMapData } from "./eastTaiwanMap";
import { getDepotLayoutSpec } from "../career/depotLayout";
import type { RoadGraphQuery } from "./roadGraph";
import { decodeDtmU16, type DtmRaster } from "../geo/dtmSampler";
import { getGameGisRegistration, type GameGisRegistration } from "../geo/gisRegistration";
import { getDtmAssetTelemetry } from "../geo/dtmAsset";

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
  readonly gis: GameGisRegistration;
  private corridorRaster: DtmRaster | null = null;
  private corridorGridInfo: CorridorGridInfo | null = null;
  private corridorRoadSkirt: Uint8Array | null = null;

  // Fast coarse road-proximity prefix mask (40 m cells) to skip expensive 320 m
  // nearest-road queries for distant mountain/ocean pixels during corridor build.
  private static readonly MASK_CELL = 40;
  private static readonly MASK_X0 = -8000;
  private static readonly MASK_Z0 = -8000;
  private static readonly MASK_NX = 425;
  private static readonly MASK_NZ = 400;
  private readonly roadMaskPrefix: Int32Array;

  constructor(map: EastTaiwanMapData) {
    this.map = map;
    this.gis = getGameGisRegistration(map);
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

  /** Real DTM terrain base height (metres) before local road/depot grading. */
  rawHeight(x: number, z: number): number {
    return this.applyRiverCarves(this.gis.sampleBaseTerrainHeight(x, z), x, z);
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
      if (Math.abs(dx) > 52 || Math.abs(dz) > 52) continue;
      const lf = dx * nm.tanX + dz * nm.tanZ;
      const lo = dx * nm.outX + dz * nm.outZ;
      const hf = nm.lengthM * 0.5 + 2.5;
      const ho = nm.widthM * 0.5 + 2.0;
      const df = lf < -hf ? -hf - lf : lf > hf ? lf - hf : 0;
      const dout = lo < -ho ? -ho - lo : lo > ho ? lo - ho : 0;
      const dRect = Math.hypot(df, dout);
      if (dRect <= 0.001) {
        if (bestBlend < 1) {
          bestBlend = 1;
          bestElev = nm.y;
          onSurface = true;
        }
      } else if (dRect < 14) {
        const b = 1 - smoothstep(0, 14, dRect);
        if (b > bestBlend) {
          bestBlend = b;
          bestElev = nm.y;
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
  getTerrainHeight(x: number, z: number, precomputedRoad?: RoadGraphQuery | null): number {
    return this.computeTerrainAndRoad(x, z, precomputedRoad).h;
  }

  private computeTerrainAndRoad(x: number, z: number, precomputedRoad?: RoadGraphQuery | null): { h: number; rq: RoadGraphQuery | null } {
    const base = this.gis.sampleBaseTerrain(x, z);
    let h = this.applyRiverCarves(base.height, x, z);
    // Ocean/sea-floor vertices keep the Gate 1a bathymetric ramp: never let a wide
    // coastal road fill blend raise the sea bed above Y=0 or bury the shoreline.
    if (base.isSea) return { h, rq: null };

    const rq = precomputedRoad !== undefined
      ? precomputedRoad
      : this.hasRoadNear(x, z)
        ? this.map.graph.queryNearestRoad(x, z, ROAD_GRADE_QUERY_RADIUS_M)
        : null;
    if (rq) {
      const bedHalf = rq.asphaltHalfWidth + rq.edge.shoulderWidth + 7.2;

      if (rq.style === "tunnel") {
        // Keep the DTM mountain mass over the tunnel bore (>120 m overburden) while
        // opening a broad, smooth approach cut around the authored portal mouths.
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
        const blendSpan = Math.max(baseSpan, Math.min(280, Math.abs(h - target) * 8.5));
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

    // 2. Depot & roadside fuel station flat terraces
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

    // 3) Road corridor & junction apron grading ALWAYS wins over broad depot/fuel pad skirts
    if (rq) {
      if (rq.nearJunctionNode) {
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
      } else if (rq.style !== "bridge" && rq.style !== "tunnel") {
        const bedHalf = rq.asphaltHalfWidth + rq.edge.shoulderWidth + 7.2;
        const target = rq.point.y - ROAD_BED_DEPTH_M;
        const baseSpan = rq.style === "mountain_pass" ? 68 : 42;
        const blendSpan = Math.max(baseSpan, Math.min(280, Math.abs(h - target) * 8.5));
        if (rq.distance <= bedHalf) {
          h = target;
        } else if (rq.distance < bedHalf + blendSpan) {
          const w = 1 - smoothstep(bedHalf, bedHalf + blendSpan, rq.distance);
          h = h * (1 - w) + target * w;
        }
      }
    }

    return { h, rq };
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

  /**
   * Lazily build the 20 m game-space graded-height corridor raster that feeds the
   * Gemini `buildTerrainTile` near/mid/far mesh tiers. Elevation values are stored
   * with the DTM's native 0.1 m u16 encoding (h = 0.1*u16 − 100).
   */
  getCorridorRaster(): { raster: DtmRaster; info: CorridorGridInfo } {
    if (this.corridorRaster && this.corridorGridInfo) {
      return { raster: this.corridorRaster, info: this.corridorGridInfo };
    }
    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    const { cols, rows, cellM, xMin, zMax } = CORRIDOR_GRID;
    const data = new Uint16Array(cols * rows);
    const skirtData = new Uint8Array(cols * rows);
    for (let r = 0; r < rows; r++) {
      const z = zMax - r * cellM;
      const ro = r * cols;
      for (let c = 0; c < cols; c++) {
        const x = xMin + c * cellM;
        const { h, rq } = this.computeTerrainAndRoad(x, z, undefined);
        const u = Math.round((h + 100) * 10);
        data[ro + c] = u < 0 ? 0 : u > 65535 ? 65535 : u;
        if (rq && rq.style !== "bridge" && rq.style !== "tunnel") {
          const bedHalf = rq.asphaltHalfWidth + rq.edge.shoulderWidth;
          const sk = 1 - smoothstep(bedHalf + 0.08, bedHalf + 4.6, rq.distance);
          skirtData[ro + c] = Math.round(sk * 255);
        }
      }
    }
    this.corridorRoadSkirt = skirtData;
    // Structural DTM raster (not strict 3000×6000; the real DTM asset was strictly validated at load).
    const raster = decodeDtmU16(data, cols, rows, { strict: false });
    const dt = typeof performance !== "undefined" ? performance.now() - t0 : Date.now() - t0;
    this.corridorRaster = raster;
    this.corridorGridInfo = {
      cols, rows, cellM, xMin, xMax: xMin + (cols - 1) * cellM,
      zMax, zMin: zMax - (rows - 1) * cellM,
      buildMs: +dt.toFixed(1),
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
   * the same triangle diagonal as buildTerrainTile ((a,b,d)/(b,e,d)) so foliage/props
   * snapped to this value never float above the rendered mesh.
   */
  sampleVisualMeshHeight(x: number, z: number): number {
    const { raster, info } = this.getCorridorRaster();
    const fx = (x - info.xMin) / info.cellM;
    const fr = (info.zMax - z) / info.cellM;
    const maxC = info.cols - 1, maxR = info.rows - 1;
    const cx = Math.max(0, Math.min(maxC, fx));
    const cr = Math.max(0, Math.min(maxR, fr));
    const c0 = Math.min(maxC - 1, Math.floor(cx));
    const r0 = Math.min(maxR - 1, Math.floor(cr));
    const tx = cx - c0;
    const tr = cr - r0;
    const d = raster.data;
    const stride = info.cols;
    const ha = d[r0 * stride + c0];
    const hb = d[r0 * stride + c0 + 1];
    const hd = d[(r0 + 1) * stride + c0];
    const he = d[(r0 + 1) * stride + c0 + 1];
    let u: number;
    if (tx + tr <= 1) u = ha + tx * (hb - ha) + tr * (hd - ha);
    else u = he + (1 - tx) * (hb - he) + (1 - tr) * (hd - he);
    return u * 0.1 - 100;
  }

  /** Telemetry for Phase 16 verification (real DTM provenance + corridor grid). */
  getPhase16TerrainTelemetry(): Record<string, unknown> {
    const asset = getDtmAssetTelemetry();
    const { info, raster } = this.getCorridorRaster();
    return {
      source: asset?.source ?? "MOI 20m DTM (16-bit)",
      dtmAssetLoaded: asset !== null,
      dtmWidth: asset?.width ?? raster.width,
      dtmHeight: asset?.height ?? raster.height,
      dtmRawBytes: asset?.rawBytes ?? 0,
      dtmU16Min: asset?.u16Min ?? 0,
      dtmU16Max: asset?.u16Max ?? 0,
      dtmSeaPixels: asset?.seaPixels ?? 0,
      dtmLandPixels: asset?.landPixels ?? 0,
      dtmRawSha256: asset?.rawSha256 ?? "",
      dtmGzBytes: asset?.gzBytes ?? 0,
      dtmGzSha256: asset?.gzSha256 ?? "",
      dtmLoadMs: asset?.loadMs ?? 0,
      loader: asset?.loader ?? "unknown",
      corridorCols: info.cols,
      corridorRows: info.rows,
      corridorCellM: info.cellM,
      corridorBuildMs: info.buildMs,
      coastSource: "OSM natural=coastline surf_polyline (EPSG:3826)",
      coastPolylineVertices: this.gis.coastline.surf_polyline.length,
      coastLandPolygons: this.gis.coastline.land_polygons.length,
      seaLevelY: 0,
      roadBedDepthM: ROAD_BED_DEPTH_M,
    };
  }

  /** Compute normalized Phase-9 4-channel East Taiwan splatmap weights. */
  getSplatWeights(x: number, y: number, z: number, slopeDeg: number, roadSkirt = 0): SplatWeights {
    const coastX = this.map.coastXAtZ(z);
    const inlandDist = coastX - x;

    const rockNoise = (fbm2(x * 0.015, z * 0.015, 2) - 0.5) * 5;
    let rock = smoothstep(38, 48, slopeDeg + rockNoise);
    if (inlandDist > -12 && inlandDist < 110 && y > 2.5) {
      rock = Math.max(rock, smoothstep(34, 46, slopeDeg) * 0.9);
    }
    for (const p of this.map.tunnelPortals) {
      const dp = Math.hypot(x - p.x, z - p.z);
      if (dp < 68 && y > p.y + 4) {
        rock = Math.max(rock, (1 - smoothstep(26, 68, dp)) * smoothstep(26, 40, slopeDeg));
      }
    }
    rock = clamp(rock, 0, 1);

    const inValleyX = smoothstep(-2660, -2300, x) * (1 - smoothstep(-1680, -1340, x));
    const flatMask = 1 - smoothstep(8.0, 18.0, slopeDeg);
    const dChishang = Math.hypot((x + 1920) / 720, (z + 2520) / 920);
    const chishangBasin = 1 - smoothstep(0.55, 1.15, dChishang);
    let paddy = Math.max(inValleyX * flatMask * 0.97, chishangBasin * flatMask * 0.96);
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
