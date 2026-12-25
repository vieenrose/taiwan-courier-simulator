/**
 * Phase 7 2D Spatial Paving Occupancy Mask.
 *
 * Precomputes a coarse spatial hash/bitmask covering every paved surface in
 * the East Taiwan world:
 *   - Bit 0: asphalt road ribbons + shoulders (half-width + shoulder + 1.5 m)
 *   - Bit 1: depot concrete pads + driveway aprons
 *   - Bit 2: gas station pads + slip lanes
 *   - Bit 3: town sidewalks / paved aprons
 *   - Bit 4: junction aprons / bridge decks / tunnel carriageways
 *
 * `isPaved(x, z)` is O(1) and used by the procedural foliage scatterer so
 * zero grass, weeds, shrubs or trees ever poke through asphalt lanes,
 * shoulder lines, depot concrete, fuel pads or town sidewalks.
 */

import type { EastTaiwanMapData } from "./eastTaiwanMap";
import type { TerrainField } from "./terrainField";
import { getDepotLayoutSpec } from "../career/depotLayout";

export const PAVED_ROAD = 1 << 0;
export const PAVED_DEPOT = 1 << 1;
export const PAVED_FUEL = 1 << 2;
export const PAVED_TOWN = 1 << 3;
export const PAVED_JUNCTION = 1 << 4;
/** Foliage-free roadside sightline clearing around enforcement signs, checkpoints & fuel totems. */
export const PAVED_SIGHTLINE = 1 << 5;

const CELL_M = 3;
/** Extra conservative buffer stamped into the occupancy grid so no blade can overhang a kerb. */
const STAMP_BUFFER_M = 1.1;

function keyOf(ix: number, iz: number): number {
  return (ix + 131072) * 262144 + (iz + 131072);
}

export class PavingMask {
  readonly map: EastTaiwanMapData;
  readonly field: TerrainField;
  readonly cellSize = CELL_M;
  private readonly grid = new Map<number, number>();
  private built = false;
  private readonly pendingExternalRects: Array<[number, number, number, number, number, number, number]> = [];
  private readonly pendingSightlines: Array<[number, number, number]> = [];

  constructor(map: EastTaiwanMapData, field: TerrainField) {
    this.map = map;
    this.field = field;
    if (typeof window === "undefined") {
      this.ensureBuilt();
    }
  }

  private ensureBuilt(): void {
    if (this.built) return;
    this.built = true;
    this.build();
    for (const r of this.pendingExternalRects) {
      this.stampRotRect(r[0], r[1], r[2], r[3], r[4], r[5], r[6]);
    }
    this.pendingExternalRects.length = 0;
    for (const s of this.pendingSightlines) {
      this.stampDisc(s[0], s[1], s[2], PAVED_SIGHTLINE);
    }
    this.pendingSightlines.length = 0;
  }

  private stampDisc(cx: number, cz: number, radius: number, bit: number): void {
    const r = radius + STAMP_BUFFER_M;
    const minIx = Math.floor((cx - r) / CELL_M);
    const maxIx = Math.floor((cx + r) / CELL_M);
    const minIz = Math.floor((cz - r) / CELL_M);
    const maxIz = Math.floor((cz + r) / CELL_M);
    const r2 = r * r;
    for (let iz = minIz; iz <= maxIz; iz++) {
      for (let ix = minIx; ix <= maxIx; ix++) {
        const px = (ix + 0.5) * CELL_M - cx;
        const pz = (iz + 0.5) * CELL_M - cz;
        if (px * px + pz * pz > r2) continue;
        const k = keyOf(ix, iz);
        this.grid.set(k, (this.grid.get(k) ?? 0) | bit);
      }
    }
  }

  private stampRotRect(
    cx: number, cz: number,
    axisFwdX: number, axisFwdZ: number,
    halfFwd: number, halfLat: number,
    bit: number,
  ): void {
    const rightX = axisFwdZ;
    const rightZ = -axisFwdX;
    const rad = Math.hypot(halfFwd, halfLat) + STAMP_BUFFER_M;
    const minIx = Math.floor((cx - rad) / CELL_M);
    const maxIx = Math.floor((cx + rad) / CELL_M);
    const minIz = Math.floor((cz - rad) / CELL_M);
    const maxIz = Math.floor((cz + rad) / CELL_M);
    const hf = halfFwd + STAMP_BUFFER_M;
    const hl = halfLat + STAMP_BUFFER_M;
    for (let iz = minIz; iz <= maxIz; iz++) {
      for (let ix = minIx; ix <= maxIx; ix++) {
        const px = (ix + 0.5) * CELL_M - cx;
        const pz = (iz + 0.5) * CELL_M - cz;
        const u = px * axisFwdX + pz * axisFwdZ;
        const v = px * rightX + pz * rightZ;
        if (Math.abs(u) <= hf && Math.abs(v) <= hl) {
          const k = keyOf(ix, iz);
          this.grid.set(k, (this.grid.get(k) ?? 0) | bit);
        }
      }
    }
  }

  private build(): void {
    const { graph, depots, fuelStations, towns, graph: g } = this.map;

    // 1) Road ribbons: asphalt + shoulders + 1.5 m (junction aprons, bridges & tunnels included)
    for (const edge of graph.edges) {
      const halfPaved = edge.asphaltHalfWidth + edge.shoulderWidth + 1.5;
      const samples = edge.samples;
      for (let i = 0; i < samples.length; i += 1) {
        const s = samples[i];
        const bit = PAVED_ROAD | (edge.style === "bridge" || edge.style === "tunnel" ? PAVED_JUNCTION : 0);
        // Stamp along straights on the grid; sample spacing is ~5.5 m, so use halfPaved
        // radius discs which overlap seamlessly and generously cover the full ribbon.
        this.stampDisc(s.x, s.z, halfPaved, bit);
      }
    }

    // 2) Junction paved aprons (wider radius than ribbon)
    for (const jn of graph.getJunctionNodes()) {
      this.stampDisc(jn.position.x, jn.position.z, jn.junctionRadius + 3.5, PAVED_ROAD | PAVED_JUNCTION);
    }

    // 3) Depot concrete pads, L-shaped quays/jetties, harbor water basins & gate driveways
    for (const d of depots) {
      const fwdX = d.tangent.x, fwdZ = d.tangent.z;
      const layout = getDepotLayoutSpec(d.id);
      const stampLocalRect = (f0: number, f1: number, o0: number, o1: number, expand = 0) => {
        const fMid = (f0 + f1) * 0.5, oMid = (o0 + o1) * 0.5;
        this.stampRotRect(
          d.zoneCenter.x + fwdX * fMid + d.outward.x * oMid,
          d.zoneCenter.z + fwdZ * fMid + d.outward.z * oMid,
          fwdX, fwdZ, (f1 - f0) * 0.5 + expand, (o1 - o0) * 0.5 + expand, PAVED_DEPOT,
        );
      };
      for (const r of layout.padRects) stampLocalRect(r.f0, r.f1, r.o0, r.o1, 0.4);
      if (layout.basin) stampLocalRect(layout.basin.f0, layout.basin.f1, layout.basin.o0, layout.basin.o1, 1.0);
      // Driveway corridor from highway shoulder to pad gate mouth (flared at road edge)
      const padO0 = layout.padRects[0].o0;
      const roadStart = -d.offsetM - 2;
      const g = layout.gate;
      stampLocalRect(g.f - g.halfWidth - 1.6, g.f + g.halfWidth + 1.6, roadStart, roadStart + 9, 0.2);
      stampLocalRect(g.f - g.halfWidth, g.f + g.halfWidth, roadStart + 6, padO0 + 0.6, 0.4);
      // Warehouse footprint
      const w = layout.warehouse;
      stampLocalRect(w.f - w.wF * 0.5, w.f + w.wF * 0.5, w.o - w.wO * 0.5, w.o + w.wO * 0.5, 0.6);
    }

    // 4) Fuel station pads + slip lanes
    for (const fs of fuelStations) {
      const fwdX = Math.sin(fs.yaw), fwdZ = Math.cos(fs.yaw);
      // Concrete pad (18 m lateral × 26 m along road)
      this.stampRotRect(fs.x, fs.z, fwdX, fwdZ, 13.5, 9.5, PAVED_FUEL);
      // Asphalt slip lane from the highway shoulder into the station pad
      const slipCx = fs.x - fs.outward.x * 8.5;
      const slipCz = fs.z - fs.outward.z * 8.5;
      this.stampRotRect(slipCx, slipCz, fwdX, fwdZ, 10.5, 5.5, PAVED_FUEL);
      // Adjacent rest-stop concrete parking apron + apron extension to highway slip lane
      const parkCx = fs.x + fwdX * 20.75 + fs.outward.x * 0.75;
      const parkCz = fs.z + fwdZ * 20.75 + fs.outward.z * 0.75;
      this.stampRotRect(parkCx, parkCz, fwdX, fwdZ, 10.5, 10.25, PAVED_FUEL);
    }

    // 5) Town sidewalks / paved aprons along each town's street frontage
    for (const town of towns) {
      const edge = graph.getEdge(town.edgeId);
      if (!edge) continue;
      const lo = Math.max(edge.trimStart + 8, town.edgeS - town.radiusM * 1.15);
      const hi = Math.min(edge.length - edge.trimEnd - 8, town.edgeS + town.radiusM * 1.15);
      const step = 6;
      for (let s = lo; s <= hi; s += step) {
        const samp = graph.sampleEdgeAtS(edge, s);
        // Town sidewalk band extends 6.8 m beyond shoulder edge on both sides
        const halfLat = edge.asphaltHalfWidth + edge.shoulderWidth + 6.4;
        this.stampDisc(samp.x, samp.z, halfLat, PAVED_ROAD | PAVED_TOWN);
        // Slight street-front apron where shophouse rows sit (frontLat + depth ~12 m)
        for (const side of [-1, 1] as const) {
          const lat = edge.asphaltHalfWidth + edge.shoulderWidth + 8.5;
          const nx = side === 1 ? samp.lx : samp.rx;
          const nz = side === 1 ? samp.lz : samp.rz;
          this.stampDisc(samp.x + nx * lat, samp.z + nz * lat, 8.0, PAVED_TOWN);
        }
      }
      // Town centre paved square / crossing apron
      this.stampDisc(town.x, town.z, Math.min(34, town.radiusM * 0.32), PAVED_ROAD | PAVED_TOWN);
    }
    void g;
  }

  /** Public stamp for dynamic paved pads (night-market side streets, rest areas) created after boot. */
  stampExternalRect(cx: number, cz: number, axisX: number, axisZ: number, halfFwd: number, halfLat: number, bit = PAVED_TOWN): void {
    if (!this.built) {
      this.pendingExternalRects.push([cx, cz, axisX, axisZ, halfFwd, halfLat, bit]);
      return;
    }
    this.stampRotRect(cx, cz, axisX, axisZ, halfFwd, halfLat, bit);
  }

  /** Keep roadside foliage from overhanging signs, gantries, checkpoints & fuel totems. */
  stampClearSightline(cx: number, cz: number, radius: number): void {
    if (!this.built) {
      this.pendingSightlines.push([cx, cz, radius]);
      return;
    }
    this.stampDisc(cx, cz, radius, PAVED_SIGHTLINE);
  }

  /** Raw occupancy bitmask at cell containing `(x, z)` (0 = vegetated, non-zero = paved). */
  cellMask(x: number, z: number): number {
    this.ensureBuilt();
    return this.grid.get(keyOf(Math.floor(x / CELL_M), Math.floor(z / CELL_M))) ?? 0;
  }

  /** Returns true when `(x, z)` hits any paved occupancy cell (road, depot, fuel, town sidewalk). */
  isPaved(x: number, z: number): boolean {
    return this.cellMask(x, z) !== 0;
  }

  /** Detailed bitmask classification for diagnostics/tests. */
  pavedKinds(x: number, z: number): {
    road: boolean; depot: boolean; fuel: boolean; town: boolean; junction: boolean; sightline: boolean;
  } {
    const m = this.cellMask(x, z);
    return {
      road: (m & PAVED_ROAD) !== 0,
      depot: (m & PAVED_DEPOT) !== 0,
      fuel: (m & PAVED_FUEL) !== 0,
      town: (m & PAVED_TOWN) !== 0,
      junction: (m & PAVED_JUNCTION) !== 0,
      sightline: (m & PAVED_SIGHTLINE) !== 0,
    };
  }

  get occupiedCellCount(): number {
    this.ensureBuilt();
    return this.grid.size;
  }
}


/**
 * Phase 7 foliage exclusion predicate used by the procedural scatterer:
 * discards EVERY foliage placement hitting a paved occupancy cell, and excludes
 * trees on steep cliff faces (>40°) while leaving grass non-tree slope tolerant.
 */
export function shouldDiscardFoliage(
  mask: PavingMask,
  x: number,
  z: number,
  slopeDeg: number,
  isTree: boolean,
): boolean {
  if (mask.isPaved(x, z)) return true;
  if (isTree && slopeDeg > 40) return true;
  return false;
}
