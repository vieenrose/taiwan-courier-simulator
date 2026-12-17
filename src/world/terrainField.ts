import { clamp } from "../engine/coords";
import type { EastTaiwanMapData } from "./eastTaiwanMap";
import { getDepotLayoutSpec } from "../career/depotLayout";
import type { RoadGraphQuery } from "./roadGraph";

export interface SplatWeights {
  /** Channel 0 (R): Lush emerald subtropical mountain forest canopy. */
  readonly forest: number;
  /** Channel 1 (G): Stratified cliff rock (ONLY on steep slopes >35° & cuttings). */
  readonly rock: number;
  /** Channel 2 (B): Fertile Rift Valley rice paddies & lowland grass. */
  readonly valley: number;
  /** Channel 3 (A): Coastal beach sand & river gravel. */
  readonly beach: number;
}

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

/** Ridged multifractal noise in [0, 1] for crisp East Taiwan mountain ridges. */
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
 * Deterministic continuous East Taiwan heightfield & biome splat evaluator.
 *
 * Pure TypeScript (no WebGL/Babylon dependency) so terrain height, depot flatness,
 * tunnel portal clearances, bridge river gorges, and ocean-left coastline checks
 * are 100% unit-testable in Node AND shared cleanly across terrain, ocean, road,
 * vegetation, and vehicle elevation queries.
 */
export class TerrainField {
  readonly map: EastTaiwanMapData;
  /** Sorted (z, roadY) profile sampled from 台9線 Rift Valley so the valley floor follows real terraces. */
  private readonly valleyProfile: { z: number; y: number }[] = [];

  constructor(map: EastTaiwanMapData) {
    this.map = map;
    // Build a north→south valley elevation profile from 台9線 road samples (Phase 7 real profiles:
    // Hualien ~15 m → Fenglin ~95 → Guangfu ~130 → Ruisui ~220 → Yuli ~140 → Chishang ~270 → Taitung ~20).
    const pts: { z: number; y: number }[] = [];
    for (const e of map.graph.edges) {
      if (e.routeCode !== "台9線") continue;
      for (const sm of e.samples) pts.push({ z: sm.z, y: sm.y });
    }
    pts.sort((a, b) => a.z - b.z);
    // Downsample into 12 m z-bins averaging y to avoid road-wiggle artifacts
    const bins = new Map<number, { sum: number; n: number }>();
    for (const p of pts) {
      const k = Math.round(p.z / 12);
      const b = bins.get(k);
      if (b) { b.sum += p.y; b.n += 1; } else bins.set(k, { sum: p.y, n: 1 });
    }
    const sorted = [...bins.entries()].sort((a, b) => a[0] - b[0]);
    let lastY = 20;
    for (const [k, b] of sorted) {
      lastY = b.sum / b.n;
      this.valleyProfile.push({ z: k * 12, y: lastY });
    }
    if (this.valleyProfile.length === 0) this.valleyProfile.push({ z: 0, y: lastY });
  }

  /** Smooth Rift Valley floor elevation as a function of z (interpolated from the 台9線 profile). */
  valleyProfileY(z: number): number {
    const p = this.valleyProfile;
    if (p.length === 1) return p[0].y;
    if (z <= p[0].z) return p[0].y;
    if (z >= p[p.length - 1].z) return p[p.length - 1].y;
    let lo = 0, hi = p.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (p[mid].z <= z) lo = mid; else hi = mid;
    }
    const a = p[lo], b = p[hi];
    const t = b.z > a.z ? (z - a.z) / (b.z - a.z) : 0;
    const st = t * t * (3 - 2 * t);
    return a.y + (b.y - a.y) * st;
  }

  /**
   * Unmodified natural East Taiwan macro relief before road/depot grading:
   *  - East (+X > coastX): Pacific Ocean seabed sloping cleanly to -24 m
   *  - Coastal terrace & beach: gentle coastal shelf
   *  - Coastal Range (海岸山脈, -1450 < X < +950): lush 180-340 m emerald ridges
   *    (rising high OVER 玉長隧道 at z=-960, tapering at Hualien & Taitung ends)
   *  - Rift Valley (花東縱谷, -2600 < X < -1500): flat fertile rice-paddy plain (18-26 m)
   *  - Central Mountain Range (中央山脈, X < -2500): towering 440-760 m misty peaks
   *  - Carved river gorges under 東河橋 (z ≈ -2930) and 秀姑巒溪橋 (z ≈ +320)
   */
  rawHeight(x: number, z: number): number {
    const coastX = this.map.coastXAtZ(z);
    const inlandDist = coastX - x; // >0 inland, <0 out at sea

    // --- Offshore Pacific seabed & Sanxiantai rocky islet ---
    if (inlandDist <= 0) {
      const seaDist = -inlandDist;
      let seabed = -Math.min(26, seaDist * 0.14 + Math.pow(seaDist * 0.025, 1.35));
      // Subtle seabed shoals near shore
      seabed += (fbm2(x * 0.008, z * 0.008, 2) - 0.5) * 1.4;

      // Iconic Sanxiantai (三仙台) offshore islet east of Chenggong (z ≈ -1960)
      const isletX = coastX + 185;
      const isletZ = -1960;
      const dIslet = Math.hypot((x - isletX) * 0.9, (z - isletZ) * 0.65);
      if (dIslet < 115) {
        const hump = Math.pow(Math.cos((dIslet / 115) * (Math.PI * 0.5)), 1.6);
        const crag = 0.72 + 0.45 * ridgedFbm2(x * 0.015, z * 0.015, 3);
        seabed = Math.max(seabed, -2 + hump * 28 * crag);
      }
      return seabed;
    }

    // --- Base coastal shelf rising from sea level ---
    let h = smoothstep(0, 68, inlandDist) * 13.5 + smoothstep(68, 180, inlandDist) * 5.0;

    // --- Coastal Range (海岸山脈): X in [-1620, coastX - 105], Z in [-4000, +4000] ---
    const zRangeFade =
      smoothstep(-4150, -3350, z) * (1 - smoothstep(3350, 4150, z));
    // Steep dramatic coastal foothills rising rapidly inland to jagged 260–490 m emerald ridges!
    const crEast = smoothstep(95, 480, inlandDist);
    const crWest = smoothstep(-1650, -1080, x);
    const crMask = crEast * crWest * zRangeFade;

    if (crMask > 0.001) {
      const ridgeBig = ridgedFbm2(x * 0.00125 + 3.1, z * 0.00105 + 1.7, 4);
      const ridgeMed = ridgedFbm2(x * 0.0031 - 4.2, z * 0.0026 + 5.1, 3);
      const cragFine = ridgedFbm2(x * 0.0078 + 1.4, z * 0.0072 - 2.9, 2);
      const detail = fbm2(x * 0.0065, z * 0.0065, 3) - 0.5;
      // Dramatic 220–480 m coastal range peaks towering over Highway 11 and framing the eastern Rift Valley wall
      let crHeight = (155 + ridgeBig * 245 + ridgeMed * 78 + cragFine * 28 + detail * 20) * crMask;

      // Extra steep slate mountain massif right over 玉長隧道 core (x ∈ [-460..0], z ≈ -960)
      const dTunnelSpine = Math.hypot((x - -230) / 360, (z - -960) / 520);
      if (dTunnelSpine < 1) {
        const massif = Math.pow(Math.cos(dTunnelSpine * Math.PI * 0.5), 1.35);
        crHeight += massif * 135;
      }

      // Natural scenic mountain gorge trough along 台11甲 光豐公路
      const dPass = Math.abs(z - 1680);
      if (dPass < 460 && x > -1750 && x < 1050) {
        const saddle = 1 - 0.48 * Math.pow(Math.cos((dPass / 460) * Math.PI * 0.5), 1.8);
        crHeight *= saddle;
      }

      // Valley approach shelves outside both 玉長隧道 portals (West x < -540, East x > +80)
      const dTa30 = Math.abs(z - -960);
      if (dTa30 < 360 && (x < -500 || x > 40)) {
        const endShelf = 1 - 0.46 * Math.pow(Math.cos((dTa30 / 360) * Math.PI * 0.5), 1.8);
        crHeight *= endShelf;
      }

      h += crHeight;
    }

    // --- Hualien-Taitung Rift Valley (花東縱谷): X in [-2520, -1520] ---
    const valleyMask = smoothstep(-2640, -2300, x) * (1 - smoothstep(-1720, -1380, x));
    if (valleyMask > 0.001) {
      // Phase 7 real Rift Valley terraces: Hualien ~15 m → Fenglin ~95 → Guangfu ~130 →
      // Ruisui/Wuhe ~220 → Yuli ~140 → Chishang ~270 → Guanshan → Taitung ~20 m.
      // The floor follows the 台9線 profile with subtle natural micro-relief.
      const valleyFloor =
        this.valleyProfileY(z) +
        (fbm2(x * 0.003, z * 0.003, 2) - 0.5) * 2.0 -
        smoothstep(-1800, -1400, x) * 0; // keep lateral flatness
      h = h * (1 - valleyMask) + valleyFloor * valleyMask;
    }

    // --- Central Mountain Range (中央山脈): towering 850–1,350 m steep alpine wall West of X = -2320 ---
    const centralMask = smoothstep(-2260, -2950, x);
    if (centralMask > 0.001) {
      const cRidge1 = ridgedFbm2(x * 0.00082 - 8.4, z * 0.00078 + 2.3, 4);
      const cRidge2 = ridgedFbm2(x * 0.0023 + 1.9, z * 0.0021 - 6.1, 3);
      const cCrag   = ridgedFbm2(x * 0.0056 - 2.1, z * 0.0052 + 4.7, 2);
      const foothills = smoothstep(-2260, -2680, x) * 270;
      const highPeaks = smoothstep(-2580, -4200, x) * (420 + cRidge1 * 640 + cRidge2 * 185 + cCrag * 65);
      h += foothills * (0.62 + 0.58 * cRidge1) + highPeaks;
    }

    // --- River Gorge 1: 馬武窟溪 (Mawuku River mouth under 東河橋, z ≈ -2930) ---
    if (x > 400 && x < coastX + 40) {
      const riverCenterZ = -2930 + Math.sin((x - 1220) * 0.005) * 35;
      const dzRiver = Math.abs(z - riverCenterZ);
      const riverHalfW = x > 1050 ? 115 : 85;
      if (dzRiver < riverHalfW) {
        const carve = Math.pow(Math.cos((dzRiver / riverHalfW) * Math.PI * 0.5), 1.6);
        const channelY = x > 980 ? -2.6 : -2.6 + (980 - x) * 0.014;
        h = h * (1 - carve) + channelY * carve;
      }
    }

    // --- River Gorge 2: 秀姑巒溪 (Xiuguluan River under 秀姑巒溪橋 near 瑞穗, z ≈ +320) ---
    if (x > -2750 && x < -1100) {
      const riverCenterZ = 320 + Math.sin((x + 2045) * 0.004) * 30;
      const dzRiver = Math.abs(z - riverCenterZ);
      const riverHalfW = 108;
      if (dzRiver < riverHalfW) {
        const carve = Math.pow(Math.cos((dzRiver / riverHalfW) * Math.PI * 0.5), 1.5);
        const bedY = 6.2 + (fbm2(x * 0.02, z * 0.02, 2) - 0.5) * 1.4;
        h = h * (1 - carve) + bedY * carve;
      }
    }

    // Gentle lowland micro-undulation away from steep mountains
    h += (fbm2(x * 0.011, z * 0.011, 2) - 0.5) * 1.6 * (1 - valleyMask * 0.6);

    return h;
  }

  /**
   * Returns true if `(x, z)` sits strictly inside one of the tunnel portal aperture
   * cutout boxes (omitted from the heightfield mesh so mountain triangles NEVER clip
   * across the tunnel entrance/exit!).
   */
  isInTunnelPortalCutout(x: number, z: number): boolean {
    for (const p of this.map.tunnelPortals) {
      const dx = x - p.x;
      const dz = z - p.z;
      const along = dx * p.dirX + dz * p.dirZ; // >0 = inside tunnel
      const perp = Math.abs(-dx * p.dirZ + dz * p.dirX);
      // Tight aperture right behind the concrete portal brow (10 m deep, completely sealed by concrete headwall!)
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
      // Local coordinates relative to depot center: along highway (u=f) and outward from highway (v=o)
      const u = dx * d.tangent.x + dz * d.tangent.z;
      const v = dx * d.outward.x + dz * d.outward.z;
      const layout = getDepotLayoutSpec(d.id);
      const rects = [
        ...layout.padRects,
        // Flat driveway corridor bridging the highway shoulder to the gate mouth
        { f0: layout.gate.f - layout.gate.halfWidth, f1: layout.gate.f + layout.gate.halfWidth, o0: -d.offsetM - 3, o1: layout.padRects[0].o0 + 0.5 },
      ];
      let minDist = Infinity;
      for (const r of rects) {
        const overU = u < r.f0 ? r.f0 - u : u > r.f1 ? u - r.f1 : 0;
        const overV = v < r.o0 ? r.o0 - v : v > r.o1 ? v - r.o1 : 0;
        const dist = Math.hypot(overU, overV);
        if (dist < minDist) minDist = dist;
      }
      // Harbor water basin is never a driveable pad surface (carved below in getTerrainHeight)
      if (layout.basin) {
        const b = layout.basin;
        if (u >= b.f0 && u <= b.f1 && v >= b.o0 && v <= b.o1) {
          continue;
        }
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
      // Phase 8: flatten the full main forecourt + adjacent rest-stop parking apron
      // plus generous perimeter clearance so 8m terrain triangles never clip concrete edges.
      const rects: [number, number, number, number][] = [
        [-15.5, 15.5, -11.5, 12.0],
        [21.5 - 10.5, 21.5 + 10.5, 2.0 - 7.5, 2.0 + 9.0],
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

    return bestBlend > 0 ? { blend: bestBlend, elevation: bestElev, onSurface } : null;
  }

  /**
   * Graded terrain mesh elevation `y = getTerrainHeight(x, z)`.
   * Smoothly grades terrain just beneath roads (`roadY - 0.11 m`), flattens depot & junction
   * terraces, carves river valleys under bridges, and preserves the towering mountain over
   * `玉長隧道` while opening crisp approach cuttings right to both tunnel portals!
   */
  getTerrainHeight(x: number, z: number, precomputedRoad?: RoadGraphQuery | null): number {
    let h = this.rawHeight(x, z);

    // 1. Check nearby road grading (generous 88 m influence radius for graceful scenic slopes!)
    const rq = precomputedRoad !== undefined ? precomputedRoad : this.map.graph.queryNearestRoad(x, z, 88);
    if (rq) {
      // Wide graded road bench (+7 m beyond shoulder) guarantees terrain mesh triangles NEVER slice across asphalt or guardrails!
      const bedHalf = rq.asphaltHalfWidth + rq.edge.shoulderWidth + 7.2;

      if (rq.style === "tunnel") {
        // Keep towering mountain OVER tunnel core, while forming a crisp natural hillside brow right over the concrete portal!
        const distFromWest = rq.s;
        const distFromEast = rq.edge.length - rq.s;
        const portalProximity = Math.min(distFromWest, distFromEast);
        if (portalProximity < 46) {
          // Right at portal mouth (0..10m): grade down to roadY + 12.5m (sits flush on top of portal concrete lintel!),
          // then smoothly rise up into the massive 250m Coastal Range crest!
          const browTarget = rq.point.y + 12.8 + smoothstep(6, 46, portalProximity) * 48;
          const portalFade = 1 - smoothstep(10, 46, portalProximity);
          const latFade = 1 - smoothstep(10, 42, rq.distance);
          const w = portalFade * latFade;
          if (w > 0.001) {
            h = h * (1 - w) + Math.min(h, browTarget) * w;
          }
        }
      } else if (rq.style === "bridge") {
        // Only grade up to the bridge abutments at both ends (s < 24 m or > length - 24 m)
        const distFromEnd = Math.min(rq.s, rq.edge.length - rq.s);
        if (distFromEnd < 26) {
          const endFade = 1 - smoothstep(8, 26, distFromEnd);
          const latFade = 1 - smoothstep(bedHalf, bedHalf + 18, rq.distance);
          const w = endFade * latFade;
          if (w > 0.001) {
            h = h * (1 - w) + (rq.point.y - 0.16) * w;
          }
        }
      } else {
        // Normal highway / mountain pass / town / coastal road grading with wide scenic slopes
        const blendSpan = rq.style === "mountain_pass" ? 68 : 42;
        if (rq.distance <= bedHalf) {
          h = rq.point.y - 0.18;
        } else if (rq.distance < bedHalf + blendSpan) {
          const w = 1 - smoothstep(bedHalf, bedHalf + blendSpan, rq.distance);
          h = h * (1 - w) + (rq.point.y - 0.18) * w;
        }
      }

      // Junction apron flat terrace
      if (rq.nearJunctionNode) {
        const jn = rq.nearJunctionNode;
        const jd = Math.hypot(x - jn.position.x, z - jn.position.z);
        const flatR = jn.junctionRadius + 10;
        if (jd <= flatR) {
          h = jn.elevation - 0.18;
        } else if (jd < flatR + 30) {
          const w = 1 - smoothstep(flatR, flatR + 30, jd);
          h = h * (1 - w) + (jn.elevation - 0.18) * w;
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
      // Keep the solid land pad (padRects[0]) intact; jetty arm slabs bridge above the carved basin.
      const carve = smoothstep(0, 2.2, dEdge);
      const basinFloor = d.elevation - 2.6;
      h = h * (1 - carve) + Math.min(h, basinFloor) * carve;
    }

    return h;
  }

  /**
   * Drivable ground elevation `getGroundHeight(x, z)` used by truck, trailer, traffic & camera.
   * Returns exact road/bridge/tunnel deck height when on the carriageway, exact depot pad height
   * inside depots, and graded terrain height off-road.
   */
  getGroundHeight(x: number, z: number): number {
    const rq = this.map.graph.queryNearestRoad(x, z, 24);
    if (rq) {
      // Junction apron exact flat deck
      if (rq.nearJunctionNode) {
        const jn = rq.nearJunctionNode;
        const jd = Math.hypot(x - jn.position.x, z - jn.position.z);
        if (jd <= jn.junctionRadius + 1.5) {
          return jn.elevation + 0.03;
        }
      }
      // On bridge or inside tunnel: always track the exact road deck elevation
      if ((rq.style === "bridge" || rq.style === "tunnel") && rq.distance <= rq.asphaltHalfWidth + 2.6) {
        return rq.point.y + 0.03;
      }
      // On normal paved road + shoulder: follow exact spline surface + subtle curve bank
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
   * Compute normalized 4-channel lush East Taiwan splatmap weights:
   *  - R (forest): lush emerald subtropical forest canopy on hills & mountains (<38° slope)
   *  - G (rock):   stratified cliff rock ONLY on steep slopes >35° & rock cuttings
   *  - B (valley): fertile Rift Valley rice paddies & coastal lowland grass
   *  - A (beach):  coastal sand / pebble beach & river gravel bars
   */
  getSplatWeights(x: number, y: number, z: number, slopeDeg: number): SplatWeights {
    const coastX = this.map.coastXAtZ(z);
    const inlandDist = coastX - x;

    // 1. Coastal dark cobble beach & river gravel bars (low elevation near ocean or river beds)
    let beach = 0;
    if (inlandDist < 95 && y < 8.5) {
      beach = (1 - smoothstep(1.2, 8.2, y)) * (1 - smoothstep(32, 95, inlandDist));
    }
    // River gravel bars in Donghe / Mawuku estuary (z ≈ -2930, x > 450)
    if (x > 450 && Math.abs(z + 2930) < 135 && y < 7.5) {
      beach = Math.max(beach, 1 - smoothstep(1.5, 7.5, y));
    }
    // River gravel bars in Xiuguluan valley gorge (z ≈ 320, x < -1200)
    if (x < -1200 && Math.abs(z - 320) < 115 && y < 12.5) {
      beach = Math.max(beach, 1 - smoothstep(7, 12.5, y));
    }

    // 2. Fractured grey Taiwanese slate rock on steep slopes > ~36 deg & tunnel/pass cuttings!
    const rockNoise = (fbm2(x * 0.015, z * 0.015, 2) - 0.5) * 6;
    let rock = smoothstep(35, 48, slopeDeg + rockNoise);
    // Coastal sea-cliff rock exposure immediately above cobble shoreline
    if (inlandDist > -12 && inlandDist < 95 && y > 2.5) {
      rock = Math.max(rock, smoothstep(30, 44, slopeDeg) * 0.85);
    }
    // Tunnel portal slate cliff headwalls around 玉長隧道 portals
    for (const p of this.map.tunnelPortals) {
      const dp = Math.hypot(x - p.x, z - p.z);
      if (dp < 65 && y > p.y + 4) {
        rock = Math.max(rock, (1 - smoothstep(25, 65, dp)) * smoothstep(24, 38, slopeDeg));
      }
    }

    // 3. Rift Valley rice paddies & lowland grass (Phase 7: follows real terraces up to ~270 m!)
    const inValley = smoothstep(-2660, -2300, x) * (1 - smoothstep(-1680, -1350, x));
    const flatMask = 1 - smoothstep(9, 20, slopeDeg);
    // Coastal plain lowlands only near the shore (east of the valley)
    const lowElevationMask = (1 - smoothstep(20, 38, y)) * (1 - inValley);
    let valley = Math.max(inValley * flatMask * 0.97, lowElevationMask * flatMask * 0.65);
    valley *= 1 - beach;
    valley *= 1 - rock;

    // 4. Lush emerald subtropical forest canopy (dominant across ALL Coastal Range & Central Mountains!)
    let forest = Math.max(0, 1 - beach - rock - valley);
    if (y > 24 && slopeDeg < 48) {
      forest = Math.max(forest, 0.72 * (1 - rock));
    }

    const sum = forest + rock + valley + beach || 1;
    return {
      forest: forest / sum,
      rock: rock / sum,
      valley: valley / sum,
      beach: beach / sum,
    };
  }
}
