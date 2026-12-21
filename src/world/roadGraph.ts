import { clamp, wrapAngle, worldRightFromYaw, worldLeftFromYaw, type Vec2XZ, type Vec3 } from "../engine/coords";

export type RoadNodeKind =
  | "junction_t"
  | "junction_y"
  | "junction_4way"
  | "depot"
  | "tunnel_portal"
  | "bridge_abutment"
  | "town";

export type RoadRouteCode = "台11線" | "台9線" | "台11甲" | "台30線" | "connector";

export type RoadStyle = "coastal" | "valley" | "mountain_pass" | "bridge" | "tunnel" | "town";

export type RoutePreference = "fastest" | "coastal" | "valley";

export interface RoadNode {
  readonly id: string;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly position: Vec3;
  readonly kind: RoadNodeKind;
  readonly elevation: number;
  /** Flat paved apron radius (m) at intersections where ribbons trim cleanly. */
  readonly junctionRadius: number;
}

export interface RoadSample {
  readonly s: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Unit 3D forward tangent from fromNode -> toNode. */
  readonly tx: number;
  readonly ty: number;
  readonly tz: number;
  /** Babylon LH heading yaw (0 = +Z North, +π/2 = +X East). */
  readonly yaw: number;
  /** Vertical pitch angle in radians (+ = uphill along edge direction). */
  readonly pitch: number;
  /** Signed slope rise/run along edge direction. */
  readonly grade: number;
  /** Unit horizontal right normal in Babylon LH (cos(yaw), -sin(yaw)). */
  readonly rx: number;
  readonly rz: number;
  /** Unit horizontal left normal in Babylon LH (-cos(yaw), sin(yaw)). */
  readonly lx: number;
  readonly lz: number;
  /** Gentle curve banking cross-slope in radians (0 near junctions/depots/bridges/tunnels). */
  readonly bankAngle: number;
  /** Road curvature (rad/m) for speed/marking choices. */
  readonly curvature: number;
}

export interface EdgeAABB {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface RoadEdgeInput {
  readonly id: string;
  readonly nameZh: string;
  readonly routeCode: RoadRouteCode;
  readonly fromNode: string;
  readonly toNode: string;
  /** Intermediate waypoints (start & end node positions are automatically prepended/appended). */
  readonly waypoints: readonly Vec3[];
  readonly laneCount?: number;
  readonly laneWidth?: number;
  readonly speedLimitKmh: number;
  readonly style: RoadStyle;
  /** Optional explicit horizontal tangent override at start/end for smooth C¹ corridor continuity. */
  readonly startTangent?: Vec2XZ;
  readonly endTangent?: Vec2XZ;
  /** Optional double-yellow override (auto-true on mountain_pass, tunnel, bridge). */
  readonly doubleYellow?: boolean;
  /** Phase 16 WP16.2: optional game-space arc vertical profile (metres above sea) applied after
   *  horizontal spline sampling; anchors pin solved OSM corridor heights & depot aprons. */
  readonly verticalProfile?: readonly { readonly s: number; readonly y: number }[];
}

export interface RoadEdge {
  readonly id: string;
  readonly nameZh: string;
  readonly routeCode: RoadRouteCode;
  readonly fromNode: string;
  readonly toNode: string;
  readonly waypoints: readonly Vec3[];
  readonly samples: readonly RoadSample[];
  readonly length: number;
  readonly laneCount: number;
  readonly laneWidth: number;
  readonly asphaltHalfWidth: number;
  readonly shoulderWidth: number;
  readonly speedLimitKmh: number;
  readonly style: RoadStyle;
  readonly doubleYellow: boolean;
  readonly aabb: EdgeAABB;
  /** Arc length trimmed at start/end so ribbons meet junction aprons with zero overlap. */
  readonly trimStart: number;
  readonly trimEnd: number;
  readonly maxGrade: number;
}

export interface RoadGraphQuery {
  readonly edge: RoadEdge;
  readonly edgeId: string;
  readonly s: number;
  readonly point: Vec3;
  readonly tangent: Vec3;
  readonly yaw: number;
  readonly pitch: number;
  readonly grade: number;
  readonly rightNormal: Vec2XZ;
  readonly leftNormal: Vec2XZ;
  /** Signed lateral offset from road centreline (+ = edge left, - = edge right). */
  readonly lateralOffset: number;
  /** Horizontal distance from road centreline (m). */
  readonly distance: number;
  readonly laneWidth: number;
  readonly asphaltHalfWidth: number;
  readonly speedLimitKmh: number;
  readonly style: RoadStyle;
  readonly inTunnel: boolean;
  readonly onBridge: boolean;
  readonly nearJunctionNode: RoadNode | null;
}

export interface RouteStep {
  readonly edgeId: string;
  readonly edge: RoadEdge;
  /** +1 = fromNode -> toNode, -1 = toNode -> fromNode */
  readonly direction: 1 | -1;
  readonly startNodeId: string;
  readonly endNodeId: string;
  readonly startS: number;
  readonly endS: number;
  readonly lengthM: number;
}

export type TurnAction = "straight" | "left" | "right" | "arrive";

export interface RouteInstruction {
  readonly nodeId: string;
  readonly nodeNameZh: string;
  readonly nodeNameEn: string;
  readonly action: TurnAction;
  readonly distanceAlongRouteM: number;
  readonly nextRouteCode: RoadRouteCode;
  readonly nextEdgeNameZh: string;
  readonly position: Vec3;
}

export interface RoutePolylinePoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly distAlongRouteM: number;
  readonly edgeId: string;
  readonly speedLimitKmh: number;
  readonly curvature: number;
  readonly style: RoadStyle;
}

export interface RouteResult {
  readonly found: boolean;
  readonly preference: RoutePreference;
  readonly fromNodeId: string;
  readonly toNodeId: string;
  readonly steps: readonly RouteStep[];
  readonly totalLengthM: number;
  readonly estimatedTimeSec: number;
  readonly weightedCost: number;
  readonly instructions: readonly RouteInstruction[];
  /** Dense right-hand-lane polyline following the full route for GPS rendering & autopilot. */
  readonly polyline: readonly RoutePolylinePoint[];
}

export interface DepotPlacement {
  readonly id: string;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly nodeId: string;
  readonly edgeId: string;
  /** Arc-length along edgeId where the depot driveway connects. */
  readonly edgeS: number;
  /** Side of the edge (+1 = edge left, -1 = edge right). */
  readonly sideSign: 1 | -1;
  /** Distance from road centreline to loading zone centre (m). */
  readonly offsetM: number;
  readonly padWidthM: number;
  readonly padDepthM: number;
  readonly elevation: number;
  readonly roadPoint: Vec3;
  readonly tangent: Vec3;
  /** Horizontal unit vector pointing from highway into depot yard. */
  readonly outward: Vec3;
  readonly zoneCenter: Vec3;
  /** Truck spawn/parking yaw facing parallel to highway (or into yard lane). */
  readonly yaw: number;
  readonly corridor: RoadRouteCode;
}

interface SegmentRef {
  readonly edgeIdx: number;
  readonly segIdx: number;
}

interface AdjEntry {
  readonly edge: RoadEdge;
  readonly toNode: string;
  readonly direction: 1 | -1;
}

function isJunctionKind(kind: RoadNodeKind): boolean {
  return kind === "junction_t" || kind === "junction_y" || kind === "junction_4way";
}

/** Smooth Catmull-Rom interpolation between p1 and p2 given p0 and p3, t in [0, 1]. */
function catmullRom3(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, t: number): Vec3 {
  const t2 = t * t;
  const t3 = t2 * t;
  const x =
    0.5 *
    (2 * p1.x +
      (-p0.x + p2.x) * t +
      (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
      (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
  const y =
    0.5 *
    (2 * p1.y +
      (-p0.y + p2.y) * t +
      (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
      (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
  const z =
    0.5 *
    (2 * p1.z +
      (-p0.z + p2.z) * t +
      (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 +
      (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3);
  return { x, y, z };
}

function defaultWidthsForStyle(style: RoadStyle, laneCount: number, laneWidth: number): {
  asphaltHalfWidth: number;
  shoulderWidth: number;
} {
  switch (style) {
    case "town":
      return { asphaltHalfWidth: laneCount * laneWidth * 0.5 + 1.9, shoulderWidth: 1.6 };
    case "mountain_pass":
      return { asphaltHalfWidth: laneCount * laneWidth * 0.5 + 1.0, shoulderWidth: 1.4 };
    case "tunnel":
      return { asphaltHalfWidth: laneCount * laneWidth * 0.5 + 0.85, shoulderWidth: 0.9 };
    case "bridge":
      return { asphaltHalfWidth: laneCount * laneWidth * 0.5 + 1.0, shoulderWidth: 0.9 };
    case "coastal":
    case "valley":
    default:
      return { asphaltHalfWidth: laneCount * laneWidth * 0.5 + 1.25, shoulderWidth: 1.85 };
  }
}

/**
 * Pure TypeScript directed/bidirectional Multi-Corridor Road Graph with:
 *  - C¹ spline resampling & exact elevation grade tables
 *  - O(1) spatial hash grid lookup (`queryNearestRoad`)
 *  - Corridor-weighted A* shortest-path route planner (`findRoute`, `findRouteFromPos`)
 *  - Turn-by-turn instruction & right-hand-lane polyline builder
 */
export interface DirectedLaneQuery {
  readonly edge: RoadEdge;
  readonly edgeId: string;
  readonly direction: 1 | -1;
  readonly s: number;
  readonly lateralOffset: number;
  readonly distance: number;
  readonly onCarriageway: boolean;
  readonly fromNodeId: string;
  readonly toNodeId: string;
  /** Legal forward unit tangent XZ on the occupied side of the carriageway. */
  readonly tx: number;
  readonly tz: number;
  readonly yaw: number;
}

export interface DirectedRouteResult {
  readonly route: RouteResult;
  readonly forwardFound: boolean;
  readonly fallbackUturn: boolean;
  readonly currentEdgeId: string;
  readonly currentDirection: 1 | -1;
  readonly startNodeId: string;
  readonly deadEndSpur: boolean;
  readonly reversePenaltySec: number;
  readonly usedReverseEdge: boolean;
}

export interface EdgeTravelPenalty {
  readonly edgeId: string;
  readonly direction: 1 | -1;
  /** Virtual cost in seconds added when traversing this directed edge. */
  readonly costSec: number;
}

export class RoadGraph {
  readonly nodes: readonly RoadNode[];
  readonly edges: readonly RoadEdge[];
  readonly totalLengthM: number;
  readonly bounds: { minX: number; maxX: number; minZ: number; maxZ: number };

  private readonly nodeById = new Map<string, RoadNode>();
  private readonly edgeById = new Map<string, RoadEdge>();
  private readonly adjacency = new Map<string, AdjEntry[]>();
  private readonly cellSize = 45;
  private readonly grid = new Map<string, SegmentRef[]>();
  private readonly junctionNodes: RoadNode[] = [];

  constructor(nodeInputs: readonly Omit<RoadNode, "elevation" | "junctionRadius">[], edgeInputs: readonly RoadEdgeInput[]) {
    const builtNodes: RoadNode[] = nodeInputs.map((n) => ({
      ...n,
      elevation: n.position.y,
      junctionRadius: isJunctionKind(n.kind) ? 18 : 0,
    }));
    this.nodes = builtNodes;
    for (const n of builtNodes) {
      this.nodeById.set(n.id, n);
      this.adjacency.set(n.id, []);
      if (isJunctionKind(n.kind)) this.junctionNodes.push(n);
    }

    const builtEdges: RoadEdge[] = [];
    let totalLen = 0;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;

    for (const inp of edgeInputs) {
      const from = this.nodeById.get(inp.fromNode);
      const to = this.nodeById.get(inp.toNode);
      if (!from || !to) {
        throw new Error(`RoadEdge ${inp.id} references unknown node (${inp.fromNode} -> ${inp.toNode})`);
      }

      const edge = this.buildEdge(inp, from, to);
      builtEdges.push(edge);
      this.edgeById.set(edge.id, edge);
      this.adjacency.get(from.id)!.push({ edge, toNode: to.id, direction: 1 });
      this.adjacency.get(to.id)!.push({ edge, toNode: from.id, direction: -1 });
      totalLen += edge.length;
      if (edge.aabb.minX < minX) minX = edge.aabb.minX;
      if (edge.aabb.maxX > maxX) maxX = edge.aabb.maxX;
      if (edge.aabb.minZ < minZ) minZ = edge.aabb.minZ;
      if (edge.aabb.maxZ > maxZ) maxZ = edge.aabb.maxZ;
    }

    this.edges = builtEdges;
    this.totalLengthM = totalLen;
    this.bounds = { minX, maxX, minZ, maxZ };
    this.buildSpatialGrid();
  }

  private buildEdge(inp: RoadEdgeInput, from: RoadNode, to: RoadNode): RoadEdge {
    const pts: Vec3[] = [from.position, ...inp.waypoints, to.position];
    // Phantom endpoints for smooth C¹ tangent behavior at start & end
    const firstDir = inp.startTangent
      ? {
          x: inp.startTangent.x,
          y: 0,
          z: inp.startTangent.z,
        }
      : {
          x: pts[1].x - pts[0].x,
          y: pts[1].y - pts[0].y,
          z: pts[1].z - pts[0].z,
        };
    const firstSpan = Math.hypot(pts[1].x - pts[0].x, pts[1].z - pts[0].z) || 1;
    const fLen = Math.hypot(firstDir.x, firstDir.z) || 1;
    const pStartPhantom: Vec3 = {
      x: pts[0].x - (firstDir.x / fLen) * firstSpan,
      y: isJunctionKind(from.kind) ? pts[0].y : pts[0].y - (pts[1].y - pts[0].y),
      z: pts[0].z - (firstDir.z / fLen) * firstSpan,
    };

    const lastIdx = pts.length - 1;
    const lastDir = inp.endTangent
      ? {
          x: inp.endTangent.x,
          y: 0,
          z: inp.endTangent.z,
        }
      : {
          x: pts[lastIdx].x - pts[lastIdx - 1].x,
          y: pts[lastIdx].y - pts[lastIdx - 1].y,
          z: pts[lastIdx].z - pts[lastIdx - 1].z,
        };
    const lastSpan = Math.hypot(pts[lastIdx].x - pts[lastIdx - 1].x, pts[lastIdx].z - pts[lastIdx - 1].z) || 1;
    const lLen = Math.hypot(lastDir.x, lastDir.z) || 1;
    const pEndPhantom: Vec3 = {
      x: pts[lastIdx].x + (lastDir.x / lLen) * lastSpan,
      y: isJunctionKind(to.kind) ? pts[lastIdx].y : pts[lastIdx].y + (pts[lastIdx].y - pts[lastIdx - 1].y),
      z: pts[lastIdx].z + (lastDir.z / lLen) * lastSpan,
    };

    const extPts: Vec3[] = [pStartPhantom, ...pts, pEndPhantom];

    // Dense raw sampling first
    const dense: Vec3[] = [];
    for (let seg = 0; seg < pts.length - 1; seg++) {
      const p0 = extPts[seg];
      const p1 = extPts[seg + 1];
      const p2 = extPts[seg + 2];
      const p3 = extPts[seg + 3];
      const chord = Math.hypot(p2.x - p1.x, p2.y - p1.y, p2.z - p1.z);
      const subSteps = Math.max(8, Math.ceil(chord / 2.5));
      for (let k = 0; k < subSteps; k++) {
        if (seg > 0 && k === 0) continue;
        dense.push(catmullRom3(p0, p1, p2, p3, k / subSteps));
      }
    }
    dense.push({ ...to.position });

    // Phase 16 WP16.2: optional solved game-space vertical profile overrides the
    // spline Y while leaving the horizontal X/Z geometry untouched.
    if (inp.verticalProfile && inp.verticalProfile.length >= 2) {
      const anchors = [...inp.verticalProfile].sort((a, b) => a.s - b.s);
      const horizCum: number[] = [0];
      for (let i = 1; i < dense.length; i++) {
        horizCum.push(horizCum[i - 1] + Math.hypot(dense[i].x - dense[i - 1].x, dense[i].z - dense[i - 1].z));
      }
      let ai = 0;
      for (let i = 0; i < dense.length; i++) {
        const s = horizCum[i];
        while (ai < anchors.length - 2 && anchors[ai + 1].s < s) ai++;
        const a = anchors[ai];
        const b = anchors[Math.min(anchors.length - 1, ai + 1)];
        const span = b.s - a.s;
        const t = span > 1e-9 ? clamp((s - a.s) / span, 0, 1) : 0;
        dense[i] = { ...dense[i], y: a.y + (b.y - a.y) * t };
      }
    }

    // Flatten elevation smoothly across junction aprons so intersections are perfectly horizontal
    const denseCum: number[] = [0];
    for (let i = 1; i < dense.length; i++) {
      const a = dense[i - 1], b = dense[i];
      denseCum.push(denseCum[i - 1] + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z));
    }
    const rawLen = denseCum[denseCum.length - 1];

    const smooth01 = (t: number) => {
      const c = clamp(t, 0, 1);
      return c * c * (3 - 2 * c);
    };

    // Phase 13 Commit 1: hold the pad elevation 2 m past the apron trim then blend
    // smoothly over 40 m so junction approaches never kink into an 8.6% ridge right
    // at the trim seam (keeps signal/crosswalk/stop-bar pad heights untouched).
    const jFlatHold = 2.0;
    const jBlendSpan = 40.0;
    for (let i = 0; i < dense.length; i++) {
      const s = denseCum[i];
      if (from.junctionRadius > 0 && s < from.junctionRadius + jFlatHold + jBlendSpan) {
        const w = smooth01((s - from.junctionRadius - jFlatHold) / jBlendSpan);
        dense[i] = { x: dense[i].x, y: from.elevation * (1 - w) + dense[i].y * w, z: dense[i].z };
      }
      const sRem = rawLen - s;
      if (to.junctionRadius > 0 && sRem < to.junctionRadius + jFlatHold + jBlendSpan) {
        const w = smooth01((sRem - to.junctionRadius - jFlatHold) / jBlendSpan);
        dense[i] = { x: dense[i].x, y: to.elevation * (1 - w) + dense[i].y * w, z: dense[i].z };
      }
    }

    // Phase 7: realistic grade slew limiter (runs AFTER junction flattening). Catmull-Rom
    // + apron flattening can overshoot near endpoints; cap every dense segment at a
    // drivable safe grade (<= 8.8%) while pinning both node endpoints exactly.
    if (dense.length > 2) {
      const MAX_DENSE_GRADE = 0.084;
      for (let pass = 0; pass < 32; pass++) {
        dense[0] = { ...dense[0], y: from.position.y };
        dense[dense.length - 1] = { ...dense[dense.length - 1], y: to.position.y };
        for (let i = 1; i < dense.length - 1; i++) {
          const a = dense[i - 1], b = dense[i];
          const ds = Math.hypot(b.x - a.x, b.z - a.z) || 0.001;
          const maxDy = MAX_DENSE_GRADE * ds;
          const dy = b.y - a.y;
          if (dy > maxDy) dense[i] = { ...b, y: a.y + maxDy };
          else if (dy < -maxDy) dense[i] = { ...b, y: a.y - maxDy };
        }
        for (let i = dense.length - 2; i >= 1; i--) {
          const a = dense[i + 1], b = dense[i];
          const ds = Math.hypot(a.x - b.x, a.z - b.z) || 0.001;
          const maxDy = MAX_DENSE_GRADE * ds;
          const dy = b.y - a.y;
          if (dy > maxDy) dense[i] = { ...b, y: a.y + maxDy };
          else if (dy < -maxDy) dense[i] = { ...b, y: a.y - maxDy };
        }
      }
    }

    // Recompute exact arc lengths after junction flattening
    denseCum[0] = 0;
    for (let i = 1; i < dense.length; i++) {
      const a = dense[i - 1], b = dense[i];
      denseCum[i] = denseCum[i - 1] + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    }
    const totalLength = denseCum[denseCum.length - 1];

    // Uniform resampling every ~5 m
    const stepTarget = inp.style === "mountain_pass" ? 4.5 : 5.5;
    const count = Math.max(4, Math.round(totalLength / stepTarget));
    const uniformPts: { s: number; x: number; y: number; z: number }[] = [];
    let cursor = 0;
    for (let i = 0; i <= count; i++) {
      const targetS = (i / count) * totalLength;
      while (cursor < denseCum.length - 2 && denseCum[cursor + 1] < targetS) cursor++;
      const s0 = denseCum[cursor], s1 = denseCum[cursor + 1];
      const frac = s1 > s0 ? clamp((targetS - s0) / (s1 - s0), 0, 1) : 0;
      const a = dense[cursor], b = dense[cursor + 1];
      uniformPts.push({
        s: targetS,
        x: a.x + (b.x - a.x) * frac,
        y: a.y + (b.y - a.y) * frac,
        z: a.z + (b.z - a.z) * frac,
      });
    }

    // Compute tangents, yaws, pitch, grades, curvature, and gentle curve cross-slope banking
    const samples: RoadSample[] = [];
    let maxGrade = 0;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    const yaws: number[] = [];

    for (let i = 0; i < uniformPts.length; i++) {
      const prev = uniformPts[Math.max(0, i - 1)];
      const next = uniformPts[Math.min(uniformPts.length - 1, i + 1)];
      const dx = next.x - prev.x;
      const dz = next.z - prev.z;
      yaws.push(Math.atan2(dx, dz));
    }

    const allowBank = inp.style === "coastal" || inp.style === "mountain_pass" || inp.style === "valley";

    for (let i = 0; i < uniformPts.length; i++) {
      const cur = uniformPts[i];
      const prev = uniformPts[Math.max(0, i - 1)];
      const next = uniformPts[Math.min(uniformPts.length - 1, i + 1)];
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      const dz = next.z - prev.z;
      const len3 = Math.hypot(dx, dy, dz) || 1;
      const horiz = Math.hypot(dx, dz) || 1;
      const tx = dx / len3;
      const ty = dy / len3;
      const tz = dz / len3;
      const yaw = Math.atan2(dx, dz);
      const pitch = Math.asin(clamp(ty, -0.99, 0.99));
      const grade = dy / horiz;
      if (Math.abs(grade) > maxGrade) maxGrade = Math.abs(grade);

      const r = worldRightFromYaw(yaw);
      const l = worldLeftFromYaw(yaw);

      const prevYaw = yaws[Math.max(0, i - 2)];
      const nextYaw = yaws[Math.min(yaws.length - 1, i + 2)];
      const ds = Math.max(1, uniformPts[Math.min(uniformPts.length - 1, i + 2)].s - uniformPts[Math.max(0, i - 2)].s);
      const curvature = wrapAngle(nextYaw - prevYaw) / ds;

      // Taper banking cleanly to 0 near endpoints/junctions
      const endFade = Math.min(smooth01((cur.s - 18) / 28), smooth01((totalLength - cur.s - 18) / 28));
      const bankAngle = allowBank ? clamp(curvature * 1.4, -0.028, 0.028) * endFade : 0;

      samples.push({
        s: cur.s,
        x: cur.x,
        y: cur.y,
        z: cur.z,
        tx,
        ty,
        tz,
        yaw,
        pitch,
        grade,
        rx: r.x,
        rz: r.z,
        lx: l.x,
        lz: l.z,
        bankAngle,
        curvature,
      });

      if (cur.x < minX) minX = cur.x;
      if (cur.x > maxX) maxX = cur.x;
      if (cur.y < minY) minY = cur.y;
      if (cur.y > maxY) maxY = cur.y;
      if (cur.z < minZ) minZ = cur.z;
      if (cur.z > maxZ) maxZ = cur.z;
    }

    const laneCount = inp.laneCount ?? 2;
    const laneWidth = inp.laneWidth ?? (inp.style === "mountain_pass" ? 3.5 : 3.6);
    const { asphaltHalfWidth, shoulderWidth } = defaultWidthsForStyle(inp.style, laneCount, laneWidth);
    const pad = asphaltHalfWidth + shoulderWidth + 4;

    const doubleYellow =
      inp.doubleYellow ??
      (inp.style === "mountain_pass" || inp.style === "tunnel" || inp.style === "bridge");

    return {
      id: inp.id,
      nameZh: inp.nameZh,
      routeCode: inp.routeCode,
      fromNode: inp.fromNode,
      toNode: inp.toNode,
      waypoints: pts,
      samples,
      length: totalLength,
      laneCount,
      laneWidth,
      asphaltHalfWidth,
      shoulderWidth,
      speedLimitKmh: inp.speedLimitKmh,
      style: inp.style,
      doubleYellow,
      aabb: {
        minX: minX - pad,
        maxX: maxX + pad,
        minY: minY - 4,
        maxY: maxY + 8,
        minZ: minZ - pad,
        maxZ: maxZ + pad,
      },
      trimStart: from.junctionRadius > 0 ? Math.min(from.junctionRadius, totalLength * 0.25) : 0,
      trimEnd: to.junctionRadius > 0 ? Math.min(to.junctionRadius, totalLength * 0.25) : 0,
      maxGrade,
    };
  }

  private gridKey(cx: number, cz: number): string {
    return `${cx},${cz}`;
  }

  private buildSpatialGrid(): void {
    const cs = this.cellSize;
    for (let eIdx = 0; eIdx < this.edges.length; eIdx++) {
      const edge = this.edges[eIdx];
      const pad = edge.asphaltHalfWidth + edge.shoulderWidth + 24;
      for (let i = 0; i < edge.samples.length - 1; i++) {
        const a = edge.samples[i];
        const b = edge.samples[i + 1];
        const minCx = Math.floor((Math.min(a.x, b.x) - pad) / cs);
        const maxCx = Math.floor((Math.max(a.x, b.x) + pad) / cs);
        const minCz = Math.floor((Math.min(a.z, b.z) - pad) / cs);
        const maxCz = Math.floor((Math.max(a.z, b.z) + pad) / cs);
        const ref: SegmentRef = { edgeIdx: eIdx, segIdx: i };
        for (let cx = minCx; cx <= maxCx; cx++) {
          for (let cz = minCz; cz <= maxCz; cz++) {
            const k = this.gridKey(cx, cz);
            let list = this.grid.get(k);
            if (!list) {
              list = [];
              this.grid.set(k, list);
            }
            list.push(ref);
          }
        }
      }
    }
  }

  getNode(id: string): RoadNode | undefined {
    return this.nodeById.get(id);
  }

  getEdge(id: string): RoadEdge | undefined {
    return this.edgeById.get(id);
  }

  getConnectedEdges(nodeId: string): readonly AdjEntry[] {
    return this.adjacency.get(nodeId) ?? [];
  }

  getJunctionNodes(): readonly RoadNode[] {
    return this.junctionNodes;
  }

  /** Interpolate an exact sample along `edge` at arc-length `s` (clamped to `[0, edge.length]`). */
  sampleEdgeAtS(edge: RoadEdge, s: number): RoadSample {
    const ss = clamp(s, 0, edge.length);
    const arr = edge.samples;
    if (ss <= 0) return arr[0];
    if (ss >= edge.length) return arr[arr.length - 1];

    // Binary search on monotonically increasing `s`
    let lo = 0;
    let hi = arr.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid].s <= ss) lo = mid;
      else hi = mid;
    }
    const a = arr[lo];
    const b = arr[hi];
    const span = b.s - a.s;
    const t = span > 1e-6 ? clamp((ss - a.s) / span, 0, 1) : 0;

    const tx = a.tx + (b.tx - a.tx) * t;
    const ty = a.ty + (b.ty - a.ty) * t;
    const tz = a.tz + (b.tz - a.tz) * t;
    const tl = Math.hypot(tx, ty, tz) || 1;
    const ntx = tx / tl, nty = ty / tl, ntz = tz / tl;
    const yaw = Math.atan2(ntx, ntz);
    const r = worldRightFromYaw(yaw);
    const l = worldLeftFromYaw(yaw);
    const horiz = Math.hypot(ntx, ntz) || 1;

    return {
      s: ss,
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t,
      tx: ntx,
      ty: nty,
      tz: ntz,
      yaw,
      pitch: Math.asin(clamp(nty, -0.99, 0.99)),
      grade: nty / horiz,
      rx: r.x,
      rz: r.z,
      lx: l.x,
      lz: l.z,
      bankAngle: a.bankAngle + (b.bankAngle - a.bankAngle) * t,
      curvature: a.curvature + (b.curvature - a.curvature) * t,
    };
  }

  /**
   * Grid-accelerated O(1) nearest road lookup in world XZ.
   * When `maxRadiusM` is provided, returns `null` if no road lies within `maxRadiusM`.
   */
  queryNearestRoad(x: number, z: number, maxRadiusM?: number): RoadGraphQuery | null {
    const cs = this.cellSize;
    const baseCx = Math.floor(x / cs);
    const baseCz = Math.floor(z / cs);

    let bestDistSq = maxRadiusM !== undefined ? maxRadiusM * maxRadiusM : Infinity;
    let bestEdgeIdx = -1;
    let bestSegIdx = -1;
    let bestT = 0;

    const evaluateList = (list: SegmentRef[] | undefined) => {
      if (!list) return;
      for (let i = 0; i < list.length; i++) {
        const ref = list[i];
        const edge = this.edges[ref.edgeIdx];
        const a = edge.samples[ref.segIdx];
        const b = edge.samples[ref.segIdx + 1];
        const abx = b.x - a.x;
        const abz = b.z - a.z;
        const abLenSq = abx * abx + abz * abz;
        const t = abLenSq > 1e-8 ? clamp(((x - a.x) * abx + (z - a.z) * abz) / abLenSq, 0, 1) : 0;
        const px = a.x + abx * t;
        const pz = a.z + abz * t;
        const dx = x - px;
        const dz = z - pz;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestEdgeIdx = ref.edgeIdx;
          bestSegIdx = ref.segIdx;
          bestT = t;
        }
      }
    };

    // Fast path: check immediate cell first (segments were padded by ~30 m)
    evaluateList(this.grid.get(this.gridKey(baseCx, baseCz)));

    // Expand rings if nothing found yet or if a closer segment could sit in an adjacent cell
    const maxRing = maxRadiusM !== undefined ? Math.ceil(maxRadiusM / cs) + 1 : 6;
    if (bestEdgeIdx < 0 || bestDistSq > (cs * 0.45) * (cs * 0.45)) {
      for (let ring = 1; ring <= maxRing; ring++) {
        for (let dx = -ring; dx <= ring; dx++) {
          evaluateList(this.grid.get(this.gridKey(baseCx + dx, baseCz - ring)));
          evaluateList(this.grid.get(this.gridKey(baseCx + dx, baseCz + ring)));
        }
        for (let dz = -ring + 1; dz <= ring - 1; dz++) {
          evaluateList(this.grid.get(this.gridKey(baseCx - ring, baseCz + dz)));
          evaluateList(this.grid.get(this.gridKey(baseCx + ring, baseCz + dz)));
        }
        if (bestEdgeIdx >= 0 && Math.sqrt(bestDistSq) < ring * cs) break;
      }
    }

    // Global fallback when far offroad and no maxRadiusM limit was requested
    if (bestEdgeIdx < 0 && maxRadiusM === undefined) {
      for (let eIdx = 0; eIdx < this.edges.length; eIdx++) {
        const edge = this.edges[eIdx];
        for (let i = 0; i < edge.samples.length - 1; i++) {
          const a = edge.samples[i];
          const b = edge.samples[i + 1];
          const abx = b.x - a.x, abz = b.z - a.z;
          const abLenSq = abx * abx + abz * abz;
          const t = abLenSq > 1e-8 ? clamp(((x - a.x) * abx + (z - a.z) * abz) / abLenSq, 0, 1) : 0;
          const px = a.x + abx * t, pz = a.z + abz * t;
          const dSq = (x - px) * (x - px) + (z - pz) * (z - pz);
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestEdgeIdx = eIdx;
            bestSegIdx = i;
            bestT = t;
          }
        }
      }
    }

    if (bestEdgeIdx < 0) return null;

    const edge = this.edges[bestEdgeIdx];
    const a = edge.samples[bestSegIdx];
    const b = edge.samples[bestSegIdx + 1];
    const s = a.s + (b.s - a.s) * bestT;
    const samp = this.sampleEdgeAtS(edge, s);

    // Signed lateral offset: + = road left, - = road right
    const lateralOffset = (x - samp.x) * samp.lx + (z - samp.z) * samp.lz;
    const distance = Math.sqrt(bestDistSq);

    let nearJunctionNode: RoadNode | null = null;
    for (const jn of this.junctionNodes) {
      const jd = Math.hypot(x - jn.position.x, z - jn.position.z);
      if (jd <= jn.junctionRadius + 4) {
        nearJunctionNode = jn;
        break;
      }
    }

    return {
      edge,
      edgeId: edge.id,
      s,
      point: { x: samp.x, y: samp.y, z: samp.z },
      tangent: { x: samp.tx, y: samp.ty, z: samp.tz },
      yaw: samp.yaw,
      pitch: samp.pitch,
      grade: samp.grade,
      rightNormal: { x: samp.rx, z: samp.rz },
      leftNormal: { x: samp.lx, z: samp.lz },
      lateralOffset,
      distance,
      laneWidth: edge.laneWidth,
      asphaltHalfWidth: edge.asphaltHalfWidth,
      speedLimitKmh: edge.speedLimitKmh,
      style: edge.style,
      inTunnel: edge.style === "tunnel" && distance <= edge.asphaltHalfWidth + 3.5,
      onBridge: edge.style === "bridge" && distance <= edge.asphaltHalfWidth + 3.5,
      nearJunctionNode,
    };
  }

  /** Corridor cost weight for A* route preference. */
  private edgeCost(edge: RoadEdge, pref: RoutePreference, lengthOverride?: number): number {
    const len = lengthOverride ?? edge.length;
    const baseSec = len / (edge.speedLimitKmh / 3.6);
    if (pref === "coastal") {
      if (edge.routeCode === "台11線") return baseSec * 0.60;
      if (edge.routeCode === "台9線") return baseSec * 2.10;
      return baseSec * 1.15;
    }
    if (pref === "valley") {
      if (edge.routeCode === "台9線") return baseSec * 0.60;
      if (edge.routeCode === "台11線") return baseSec * 2.15;
      return baseSec * 0.95;
    }
    return baseSec;
  }

  /**
   * Bidirectional A* route planner between two RoadNodes.
   * Supports corridor preferences ("fastest" | "coastal" | "valley") and optional edge exclusion.
   */
  findRoute(
    fromNodeId: string,
    toNodeId: string,
    preference: RoutePreference = "fastest",
    excludeEdgeIds?: ReadonlySet<string>,
    penalty?: EdgeTravelPenalty,
  ): RouteResult {
    const startNode = this.nodeById.get(fromNodeId);
    const goalNode = this.nodeById.get(toNodeId);
    if (!startNode || !goalNode) {
      return {
        found: false,
        preference,
        fromNodeId,
        toNodeId,
        steps: [],
        totalLengthM: 0,
        estimatedTimeSec: 0,
        weightedCost: Infinity,
        instructions: [],
        polyline: [],
      };
    }

    if (fromNodeId === toNodeId) {
      return {
        found: true,
        preference,
        fromNodeId,
        toNodeId,
        steps: [],
        totalLengthM: 0,
        estimatedTimeSec: 0,
        weightedCost: 0,
        instructions: [],
        polyline: [],
      };
    }

    const maxSpeedMps = 95 / 3.6;
    const heuristic = (nodeId: string) => {
      const n = this.nodeById.get(nodeId)!;
      return (
        (Math.hypot(n.position.x - goalNode.position.x, n.position.z - goalNode.position.z) / maxSpeedMps) *
        0.55
      );
    };

    const gScore = new Map<string, number>([[fromNodeId, 0]]);
    const fScore = new Map<string, number>([[fromNodeId, heuristic(fromNodeId)]]);
    const cameFrom = new Map<string, { prevNode: string; edge: RoadEdge; direction: 1 | -1 }>();
    const open = new Set<string>([fromNodeId]);
    const closed = new Set<string>();

    while (open.size > 0) {
      let current = "";
      let bestF = Infinity;
      for (const id of open) {
        const f = fScore.get(id) ?? Infinity;
        if (f < bestF) {
          bestF = f;
          current = id;
        }
      }
      if (!current) break;
      if (current === toNodeId) {
        const steps: RouteStep[] = [];
        let cur = toNodeId;
        while (cur !== fromNodeId) {
          const prev = cameFrom.get(cur)!;
          steps.push({
            edgeId: prev.edge.id,
            edge: prev.edge,
            direction: prev.direction,
            startNodeId: prev.prevNode,
            endNodeId: cur,
            startS: prev.direction === 1 ? 0 : prev.edge.length,
            endS: prev.direction === 1 ? prev.edge.length : 0,
            lengthM: prev.edge.length,
          });
          cur = prev.prevNode;
        }
        steps.reverse();
        return this.finalizeRoute(fromNodeId, toNodeId, preference, steps);
      }

      open.delete(current);
      closed.add(current);

      const curG = gScore.get(current) ?? Infinity;
      for (const adj of this.getConnectedEdges(current)) {
        if (excludeEdgeIds?.has(adj.edge.id)) continue;
        if (closed.has(adj.toNode)) continue;
        let stepCost = this.edgeCost(adj.edge, preference);
        if (penalty && adj.edge.id === penalty.edgeId && adj.direction === penalty.direction) {
          stepCost += Math.max(0, penalty.costSec);
        }
        const tentativeG = curG + stepCost;
        if (tentativeG < (gScore.get(adj.toNode) ?? Infinity)) {
          cameFrom.set(adj.toNode, { prevNode: current, edge: adj.edge, direction: adj.direction });
          gScore.set(adj.toNode, tentativeG);
          fScore.set(adj.toNode, tentativeG + heuristic(adj.toNode));
          open.add(adj.toNode);
        }
      }
    }

    return {
      found: false,
      preference,
      fromNodeId,
      toNodeId,
      steps: [],
      totalLengthM: 0,
      estimatedTimeSec: 0,
      weightedCost: Infinity,
      instructions: [],
      polyline: [],
    };
  }

  /**
   * Compute an optimal A* route from an arbitrary world XZ position to a destination node or depot node.
   * Evaluates starting along BOTH directions of the nearest road edge using corridor-weighted cost!
   */
  findRouteFromPos(
    x: number,
    z: number,
    destNodeId: string,
    preference: RoutePreference = "fastest",
  ): RouteResult {
    const q = this.queryNearestRoad(x, z);
    const goal = this.nodeById.get(destNodeId);
    if (!q || !goal) {
      return {
        found: false,
        preference,
        fromNodeId: "",
        toNodeId: destNodeId,
        steps: [],
        totalLengthM: 0,
        estimatedTimeSec: 0,
        weightedCost: Infinity,
        instructions: [],
        polyline: [],
      };
    }

    // Option A: head forward along q.edge toward q.edge.toNode
    const remForward = Math.max(0, q.edge.length - q.s);
    const routeA = this.findRoute(q.edge.toNode, destNodeId, preference);
    const costA = routeA.found
      ? this.edgeCost(q.edge, preference, remForward) + routeA.weightedCost
      : Infinity;

    // Option B: head backward along q.edge toward q.edge.fromNode
    const remBack = Math.max(0, q.s);
    const routeB = this.findRoute(q.edge.fromNode, destNodeId, preference);
    const costB = routeB.found
      ? this.edgeCost(q.edge, preference, remBack) + routeB.weightedCost
      : Infinity;

    if (!Number.isFinite(costA) && !Number.isFinite(costB)) {
      return routeA;
    }

    const useForward = costA <= costB;
    const baseRoute = useForward ? routeA : routeB;
    const firstStepLen = useForward ? remForward : remBack;
    const steps: RouteStep[] = [];
    if (firstStepLen > 6) {
      // Avoid immediate back-and-forth on the same edge if baseRoute starts by reversing it
      if (baseRoute.steps.length > 0 && baseRoute.steps[0].edgeId === q.edge.id) {
        const next = baseRoute.steps[0];
        steps.push({
          ...next,
          startS: q.s,
          lengthM: Math.abs(next.endS - q.s),
        });
        steps.push(...baseRoute.steps.slice(1));
      } else {
        steps.push({
          edgeId: q.edge.id,
          edge: q.edge,
          direction: useForward ? 1 : -1,
          startNodeId: useForward ? q.edge.fromNode : q.edge.toNode,
          endNodeId: useForward ? q.edge.toNode : q.edge.fromNode,
          startS: q.s,
          endS: useForward ? q.edge.length : 0,
          lengthM: firstStepLen,
        });
        steps.push(...baseRoute.steps);
      }
    } else {
      steps.push(...baseRoute.steps);
    }

    return this.finalizeRoute(
      useForward ? q.edge.toNode : q.edge.fromNode,
      destNodeId,
      preference,
      steps,
    );
  }

  /**
   * Phase 12 WP12.3: resolve the nearest legal directed right-hand lane at XZ.
   * Side of carriageway determines legal direction: lateralOffset < 0 (right of
   * base direction) => +1; lateralOffset > 0 => -1.
   */
  queryDirectedLane(x: number, z: number, maxRadiusM = 24, headingDotHint?: { x: number; z: number }): DirectedLaneQuery | null {
    const q = this.queryNearestRoad(x, z, maxRadiusM);
    if (!q) return null;
    let direction: 1 | -1 = q.lateralOffset > 0.15 ? -1 : 1;
    if (Math.abs(q.lateralOffset) <= 0.15 && headingDotHint) {
      const dPlus = q.tangent.x * headingDotHint.x + q.tangent.z * headingDotHint.z;
      if (dPlus < 0) direction = -1;
    }
    const edge = q.edge;
    const samp = this.sampleEdgeAtS(edge, q.s);
    let tx = samp.tx, tz = samp.tz;
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl; tz /= tl;
    if (direction === -1) { tx = -tx; tz = -tz; }
    const onCarriageway = q.distance <= edge.asphaltHalfWidth + Math.min(1.4, edge.shoulderWidth * 0.5);
    return {
      edge,
      edgeId: edge.id,
      direction,
      s: q.s,
      lateralOffset: q.lateralOffset,
      distance: q.distance,
      onCarriageway,
      fromNodeId: direction === 1 ? edge.fromNode : edge.toNode,
      toNodeId: direction === 1 ? edge.toNode : edge.fromNode,
      tx,
      tz,
      yaw: Math.atan2(tx, tz),
    };
  }

  /**
   * Phase 12 WP12.3: directed forward A* reroute from current position to a depot.
   * Starts at `currentDirectedEdge.toNode` and adds a +25 km virtual penalty on
   * reverseEdge(currentDirectedEdge). True degree-1 dead-end spurs report
   * `fallbackUturn: true` so the HUD can show a genuine U-turn instead.
   */
  findForwardRouteToDepot(
    x: number,
    z: number,
    depot: DepotPlacement,
    preference: RoutePreference = "fastest",
    explicitDir?: 1 | -1,
    headingHint?: { x: number; z: number },
  ): DirectedRouteResult {
    const empty = (msgDir: 1 | -1 = 1): RouteResult => ({
      found: false, preference, fromNodeId: "", toNodeId: depot.nodeId,
      steps: [], totalLengthM: 0, estimatedTimeSec: 0, weightedCost: Infinity,
      instructions: [], polyline: [],
    });
    const lane = this.queryDirectedLane(x, z, 28, headingHint);
    if (!lane) {
      return {
        route: empty(), forwardFound: false, fallbackUturn: false,
        currentEdgeId: "", currentDirection: explicitDir ?? 1, startNodeId: "",
        deadEndSpur: false, reversePenaltySec: 0, usedReverseEdge: false,
      };
    }
    const dir: 1 | -1 = explicitDir ?? lane.direction;
    const edge = lane.edge;
    const q = this.queryNearestRoad(x, z, 40);
    const curS = q ? q.s : lane.s;
    const startNodeId = dir === 1 ? edge.toNode : edge.fromNode;
    const destEdge = this.edgeById.get(depot.edgeId);
    const deadEndSpur = this.getConnectedEdges(startNodeId).length <= 1;
    const revDir: 1 | -1 = dir === 1 ? -1 : 1;
    // +25 km virtual penalty expressed as equivalent travel seconds at edge limit.
    const speedMps = Math.max(5, edge.speedLimitKmh / 3.6);
    const reversePenaltySec = 25000 / speedMps;
    const penalty: EdgeTravelPenalty = { edgeId: edge.id, direction: revDir, costSec: reversePenaltySec };
    if (!destEdge) {
      return {
        route: empty(dir), forwardFound: false, fallbackUturn: true,
        currentEdgeId: edge.id, currentDirection: dir, startNodeId,
        deadEndSpur, reversePenaltySec, usedReverseEdge: false,
      };
    }
    if (deadEndSpur) {
      // No legal forward path leaves a degree-1 spur; surface the U-turn fallback.
      const fallback = this.findRoute(startNodeId, depot.nodeId, preference, undefined, penalty);
      return {
        route: fallback, forwardFound: false, fallbackUturn: true,
        currentEdgeId: edge.id, currentDirection: dir, startNodeId,
        deadEndSpur: true, reversePenaltySec, usedReverseEdge: false,
      };
    }

    // Current edge partial first leg in the legal direction to `startNodeId`.
    const remLen = dir === 1 ? Math.max(0, edge.length - curS) : Math.max(0, curS);
    const destLeg = (endNodeId: string): { steps: RouteStep[]; cost: number; usedRev: boolean }[] => {
      // Candidate final approach into the destination depot edge from each endpoint.
      const out: { steps: RouteStep[]; cost: number; usedRev: boolean }[] = [];
      for (const approachDir of [1, -1] as const) {
        const approachStart = approachDir === 1 ? destEdge.fromNode : destEdge.toNode;
        const finalLen = approachDir === 1 ? depot.edgeS : destEdge.length - depot.edgeS;
        const base = endNodeId === approachStart
          ? { found: true, steps: [] as RouteStep[], weightedCost: 0, usedRev: false }
          : (() => {
              const r = this.findRoute(endNodeId, approachStart, preference, undefined, penalty);
              let usedRev = false;
              for (const st of r.steps) {
                if (st.edgeId === edge.id && st.direction === revDir) usedRev = true;
              }
              return { found: r.found, steps: [...r.steps], weightedCost: r.weightedCost, usedRev };
            })();
        if (!base.found) continue;
        let cost = base.weightedCost + this.edgeCost(destEdge, preference, finalLen);
        let usedRev = base.usedRev;
        if (destEdge.id === edge.id && approachDir === revDir) {
          cost += reversePenaltySec;
          usedRev = true;
        }
        const steps = [...base.steps];
        if (finalLen > 1.5) {
          steps.push({
            edgeId: destEdge.id,
            edge: destEdge,
            direction: approachDir,
            startNodeId: approachDir === 1 ? destEdge.fromNode : destEdge.toNode,
            endNodeId: depot.nodeId,
            startS: approachDir === 1 ? 0 : destEdge.length,
            endS: depot.edgeS,
            lengthM: finalLen,
          });
        }
        out.push({ steps, cost, usedRev });
      }
      return out;
    };
    const candidates = destLeg(startNodeId).sort((a, b) => a.cost - b.cost);
    if (candidates.length === 0) {
      const fallback = this.findRoute(startNodeId, depot.nodeId, preference, undefined, penalty);
      return {
        route: fallback, forwardFound: false, fallbackUturn: true,
        currentEdgeId: edge.id, currentDirection: dir, startNodeId,
        deadEndSpur: false, reversePenaltySec, usedReverseEdge: false,
      };
    }
    const chosen = candidates[0];
    const steps: RouteStep[] = [];
    if (remLen > 4) {
      steps.push({
        edgeId: edge.id,
        edge,
        direction: dir,
        startNodeId: dir === 1 ? edge.fromNode : edge.toNode,
        endNodeId: startNodeId,
        startS: curS,
        endS: dir === 1 ? edge.length : 0,
        lengthM: remLen,
      });
    }
    steps.push(...chosen.steps);
    const firstNode = dir === 1 ? edge.fromNode : edge.toNode;
    const route = this.finalizeRoute(firstNode, depot.nodeId, preference, steps);
    return {
      route,
      forwardFound: route.found && chosen.steps.length >= 0 && !deadEndSpur,
      fallbackUturn: false,
      currentEdgeId: edge.id,
      currentDirection: dir,
      startNodeId,
      deadEndSpur: false,
      reversePenaltySec,
      usedReverseEdge: chosen.usedRev,
    };
  }

  /**
   * Compute an optimal A* route from an arbitrary world XZ position to a DepotPlacement
   * (stopping right at the depot's exact `edgeId` & `edgeS` driveway point!).
   */
  findRouteToDepot(
    x: number,
    z: number,
    depot: DepotPlacement,
    preference: RoutePreference = "fastest",
  ): RouteResult {
    const q = this.queryNearestRoad(x, z);
    const destEdge = this.edgeById.get(depot.edgeId);
    if (!q || !destEdge) {
      return this.findRouteFromPos(x, z, depot.nodeId, preference);
    }

    // Special case: already on the destination depot's edge
    if (q.edge.id === destEdge.id && Math.abs(depot.edgeS - q.s) < destEdge.length) {
      const dir: 1 | -1 = depot.edgeS >= q.s ? 1 : -1;
      const directLen = Math.abs(depot.edgeS - q.s);
      const step: RouteStep = {
        edgeId: destEdge.id,
        edge: destEdge,
        direction: dir,
        startNodeId: dir === 1 ? destEdge.fromNode : destEdge.toNode,
        endNodeId: depot.nodeId,
        startS: q.s,
        endS: depot.edgeS,
        lengthM: directLen,
      };
      return this.finalizeRoute(q.edge.fromNode, depot.nodeId, preference, [step]);
    }

    // Evaluate approaching depot.edgeS from destEdge.fromNode vs destEdge.toNode
    const rFrom = this.findRouteFromPos(x, z, destEdge.fromNode, preference);
    const rTo = this.findRouteFromPos(x, z, destEdge.toNode, preference);

    const buildWithFinal = (base: RouteResult, dir: 1 | -1, finalLen: number): RouteResult => {
      if (!base.found) return base;
      const steps = base.steps.slice();
      if (steps.length > 0 && steps[steps.length - 1].edgeId === destEdge.id) {
        const last = steps[steps.length - 1];
        steps[steps.length - 1] = {
          ...last,
          endS: depot.edgeS,
          lengthM: Math.abs(depot.edgeS - last.startS),
        };
      } else if (finalLen > 4) {
        steps.push({
          edgeId: destEdge.id,
          edge: destEdge,
          direction: dir,
          startNodeId: dir === 1 ? destEdge.fromNode : destEdge.toNode,
          endNodeId: depot.nodeId,
          startS: dir === 1 ? 0 : destEdge.length,
          endS: depot.edgeS,
          lengthM: finalLen,
        });
      }
      return this.finalizeRoute(base.fromNodeId, depot.nodeId, preference, steps);
    };

    const candA = buildWithFinal(rFrom, 1, depot.edgeS);
    const candB = buildWithFinal(rTo, -1, destEdge.length - depot.edgeS);
    if (!candA.found) return candB;
    if (!candB.found) return candA;
    return candA.weightedCost <= candB.weightedCost ? candA : candB;
  }

  private finalizeRoute(
    fromNodeId: string,
    toNodeId: string,
    preference: RoutePreference,
    steps: RouteStep[],
  ): RouteResult {
    let totalLengthM = 0;
    let estimatedTimeSec = 0;
    let weightedCost = 0;
    const instructions: RouteInstruction[] = [];
    const polyline: RoutePolylinePoint[] = [];

    for (let si = 0; si < steps.length; si++) {
      const step = steps[si];
      const edge = step.edge;

      // Turn instruction at transition into this step (from previous step)
      if (si > 0) {
        const prev = steps[si - 1];
        const viaNode = this.nodeById.get(step.startNodeId);
        const deg = this.getConnectedEdges(step.startNodeId).length;
        if (viaNode && (deg >= 3 || prev.edge.routeCode !== edge.routeCode)) {
          const prevEndS = prev.direction === 1 ? Math.max(0, prev.edge.length - 10) : Math.min(prev.edge.length, 10);
          const nextStartS = step.direction === 1 ? Math.min(edge.length, 10) : Math.max(0, edge.length - 10);
          const inSample = this.sampleEdgeAtS(prev.edge, prevEndS);
          const outSample = this.sampleEdgeAtS(edge, nextStartS);
          const inYaw = prev.direction === 1 ? inSample.yaw : wrapAngle(inSample.yaw + Math.PI);
          const outYaw = step.direction === 1 ? outSample.yaw : wrapAngle(outSample.yaw + Math.PI);
          const delta = wrapAngle(outYaw - inYaw);
          const action: TurnAction =
            delta > 0.42 ? "right" : delta < -0.42 ? "left" : "straight";
          instructions.push({
            nodeId: viaNode.id,
            nodeNameZh: viaNode.nameZh,
            nodeNameEn: viaNode.nameEn,
            action,
            distanceAlongRouteM: totalLengthM,
            nextRouteCode: edge.routeCode,
            nextEdgeNameZh: edge.nameZh,
            position: viaNode.position,
          });
        }
      }

      // Build dense right-hand-lane polyline points along this step (~10 m spacing)
      const stepDist = Math.abs(step.endS - step.startS);
      const numPts = Math.max(2, Math.ceil(stepDist / 10));
      const laneOffset = edge.laneWidth * 0.56; // centre of Taiwan right-hand lane (~2.0 m)
      for (let k = 0; k <= numPts; k++) {
        if (si > 0 && k === 0) continue;
        const frac = k / numPts;
        const s = step.startS + (step.endS - step.startS) * frac;
        const samp = this.sampleEdgeAtS(edge, s);
        const travelYaw = step.direction === 1 ? samp.yaw : wrapAngle(samp.yaw + Math.PI);
        const travelRight = worldRightFromYaw(travelYaw);
        polyline.push({
          x: samp.x + travelRight.x * laneOffset,
          y: samp.y,
          z: samp.z + travelRight.z * laneOffset,
          yaw: travelYaw,
          distAlongRouteM: totalLengthM + frac * stepDist,
          edgeId: edge.id,
          speedLimitKmh: edge.speedLimitKmh,
          curvature: Math.abs(samp.curvature),
          style: edge.style,
        });
      }

      totalLengthM += stepDist;
      estimatedTimeSec += stepDist / (edge.speedLimitKmh / 3.6);
      weightedCost += this.edgeCost(edge, preference, stepDist);
    }

    const goal = this.nodeById.get(toNodeId);
    if (goal) {
      instructions.push({
        nodeId: goal.id,
        nodeNameZh: goal.nameZh,
        nodeNameEn: goal.nameEn,
        action: "arrive",
        distanceAlongRouteM: totalLengthM,
        nextRouteCode: steps[steps.length - 1]?.edge.routeCode ?? "台11線",
        nextEdgeNameZh: goal.nameZh,
        position: goal.position,
      });
    }

    return {
      found: true,
      preference,
      fromNodeId,
      toNodeId,
      steps,
      totalLengthM,
      estimatedTimeSec,
      weightedCost,
      instructions,
      polyline,
    };
  }
}
