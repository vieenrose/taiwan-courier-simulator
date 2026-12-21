/**
 * Phase 16 WP16.2 follow-up: exact 3D portal aperture OBB used by terrain
 * triangle culling and automated portal gates.
 */
export interface PortalApertureSource {
  x: number; y: number; z: number;
  dirX: number; dirZ: number;
}
export interface PortalApertureOBB {
  id: string;
  // world-space portal origin (road surface at mouth centre)
  ox: number; oy: number; oz: number;
  // unit lateral (U), vertical (Y) and depth into tunnel (V) axes
  ux: number; uz: number;
  vx: number; vz: number;
  // half extents in local (u, y, v) coordinates relative to OBB centre
  cx: number; cy: number; cz: number; // local centre (u, yAboveRoad, v)
  hx: number; hy: number; hz: number;
  halfWidth: number; yMin: number; yMax: number; vMin: number; vMax: number;
}

export const PORTAL_CLEAR_WIDTH_M = 10.8;
export const PORTAL_ARCH_HEIGHT_M = 6.85;
export const PORTAL_OBB_MARGIN_M = 1.6;
export const PORTAL_OBB_Y_BELOW_M = 1.0;
export const PORTAL_OBB_Y_ABOVE_M = 0.8;
export const PORTAL_OBB_V_BEHIND_M = 4.0;
export const PORTAL_OBB_V_DEPTH_M = 24.0;

export function makePortalApertureOBB(id: string, p: PortalApertureSource): PortalApertureOBB {
  const len = Math.hypot(p.dirX, p.dirZ) || 1;
  const vx = p.dirX / len, vz = p.dirZ / len;
  const ux = vz, uz = -vx;
  const halfWidth = (PORTAL_CLEAR_WIDTH_M + PORTAL_OBB_MARGIN_M) * 0.5;
  const yMin = -PORTAL_OBB_Y_BELOW_M;
  const yMax = PORTAL_ARCH_HEIGHT_M + PORTAL_OBB_Y_ABOVE_M;
  const vMin = -PORTAL_OBB_V_BEHIND_M;
  const vMax = PORTAL_OBB_V_DEPTH_M;
  return {
    id,
    ox: p.x, oy: p.y, oz: p.z,
    ux, uz, vx, vz,
    cx: 0, cy: (yMin + yMax) * 0.5, cz: (vMin + vMax) * 0.5,
    hx: halfWidth, hy: (yMax - yMin) * 0.5, hz: (vMax - vMin) * 0.5,
    halfWidth, yMin, yMax, vMin, vMax,
  };
}

export function getPortalApertureOBBs(portals: readonly PortalApertureSource[]): PortalApertureOBB[] {
  return portals.map((p, i) => makePortalApertureOBB((p as unknown as { id?: string }).id ?? `portal_${i}`, p));
}

/** Terrain culling volume: aperture OBB extended 80 m into the bore so coarse
 *  20/40 m terrain triangles never bridge the tunnel path ahead of the 60 m barrel. */
export function getPortalCullOBBs(portals: readonly PortalApertureSource[]): PortalApertureOBB[] {
  return portals.map((p, i) => {
    const base = makePortalApertureOBB((p as unknown as { id?: string }).id ?? `portal_${i}`, p);
    const vMax = 80.0;
    return { ...base, vMax, cz: (base.vMin + vMax) * 0.5, hz: (vMax - base.vMin) * 0.5 };
  });
}

function toLocal(obb: PortalApertureOBB, x: number, y: number, z: number): [number, number, number] {
  const dx = x - obb.ox, dy = y - obb.oy, dz = z - obb.oz;
  const u = dx * obb.ux + dz * obb.uz;
  const v = dx * obb.vx + dz * obb.vz;
  const yy = dy;
  return [u - obb.cx, yy - obb.cy, v - obb.cz];
}

/**
 * Exact triangle vs OBB (AABB in OBB local frame) overlap via SAT (13 axes).
 * Conservative-conservative: returns true on touch or overlap.
 */
export function triangleIntersectsOBB(
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number,
  obb: PortalApertureOBB,
): boolean {
  const A = toLocal(obb, ax, ay, az);
  const B = toLocal(obb, bx, by, bz);
  const C = toLocal(obb, cx, cy, cz);
  const hx = obb.hx, hy = obb.hy, hz = obb.hz;
  const eps = 1e-7;
  // 3 box axes
  const minX = Math.min(A[0], B[0], C[0]), maxX = Math.max(A[0], B[0], C[0]);
  if (minX > hx + eps || maxX < -hx - eps) return false;
  const minY = Math.min(A[1], B[1], C[1]), maxY = Math.max(A[1], B[1], C[1]);
  if (minY > hy + eps || maxY < -hy - eps) return false;
  const minZ = Math.min(A[2], B[2], C[2]), maxZ = Math.max(A[2], B[2], C[2]);
  if (minZ > hz + eps || maxZ < -hz - eps) return false;
  // triangle normal
  const e0x = B[0] - A[0], e0y = B[1] - A[1], e0z = B[2] - A[2];
  const e1x = C[0] - A[0], e1y = C[1] - A[1], e1z = C[2] - A[2];
  const nx = e0y * e1z - e0z * e1y;
  const ny = e0z * e1x - e0x * e1z;
  const nz = e0x * e1y - e0y * e1x;
  const nlen = Math.hypot(nx, ny, nz);
  if (nlen > 1e-10) {
    const d = nx * A[0] + ny * A[1] + nz * A[2];
    const r = hx * Math.abs(nx) + hy * Math.abs(ny) + hz * Math.abs(nz);
    if (Math.abs(d) > r + 1e-6) return false;
  }
  // 9 cross-product axes between box axes and triangle edges
  const edges: [number, number, number][] = [
    [e0x, e0y, e0z],
    [e1x, e1y, e1z],
    [e1x - e0x, e1y - e0y, e1z - e0z],
  ];
  const axes: [number, number, number][] = [];
  for (const e of edges) {
    // box X x e
    axes.push([0, -e[2], e[1]]);
    // box Y x e
    axes.push([e[2], 0, -e[0]]);
    // box Z x e
    axes.push([-e[1], e[0], 0]);
  }
  for (const a of axes) {
    const len = Math.hypot(a[0], a[1], a[2]);
    if (len < 1e-10) continue;
    const px = a[0] / len, py = a[1] / len, pz = a[2] / len;
    const p0 = px * A[0] + py * A[1] + pz * A[2];
    const p1 = px * B[0] + py * B[1] + pz * B[2];
    const p2 = px * C[0] + py * C[1] + pz * C[2];
    const tmin = Math.min(p0, p1, p2), tmax = Math.max(p0, p1, p2);
    const r = hx * Math.abs(px) + hy * Math.abs(py) + hz * Math.abs(pz);
    if (tmin > r + 1e-6 || tmax < -r - 1e-6) return false;
  }
  return true;
}
