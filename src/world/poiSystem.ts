/**
 * Phase-6 Points of Interest layer: night-market stalls, rest areas,
 * toll gantries, police checkpoints with patrol cars, and fuel-station
 * price totems — all merged into just TWO draw calls (one opaque
 * vertex-coloured mesh + one emissive mesh) reusing the shared
 * worldSolidVertexMat / worldEmissiveVertexMat materials, so the
 * Phase-5 material budget (<90) and draw-call budget (<350) hold.
 *
 * Gameplay hooks exported for SimSession:
 *  - restAreas  -> registered as "rest" service points (hold E to rest)
 *  - tolls      -> drive-through toll charges
 *  - checkpoints-> police pull-over when speeding through
 */
import { Scene, Mesh, MeshBuilder, Vector3 } from "@babylonjs/core";
import type { EastTaiwanMapData } from "./eastTaiwanMap";
import type { TerrainField } from "./terrainField";
import { bakeHexToVertex } from "../engine/meshOptimizer";
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface PoiPointDef {
  id: string;
  labelZh: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  radiusM: number;
}

export interface TollDef extends PoiPointDef {
  feeNT: number;
}

export interface CheckpointDef extends PoiPointDef {
  limitKmh: number;
}

export interface PoiSystem {
  restAreas: PoiPointDef[];
  tolls: TollDef[];
  checkpoints: CheckpointDef[];
  nightMarkets: PoiPointDef[];
  /** Flash the patrol-car lightbars (called by SimSession during a pull-over). */
  setPoliceAlert(on: boolean): void;
  update(timeSec: number): void;
  dispose(): void;
}

interface Samp { x: number; y: number; z: number; yaw: number; tx: number; tz: number; lx: number; lz: number; rx: number; rz: number }

function roadside(map: EastTaiwanMapData, edgeId: string, s: number, sideSign: 1 | -1, offsetM: number): Samp & { ox: number; oz: number } {
  const edge = map.graph.getEdge(edgeId)!;
  const samp = map.graph.sampleEdgeAtS(edge, s);
  const ox = sideSign === 1 ? samp.lx : samp.rx;
  const oz = sideSign === 1 ? samp.lz : samp.rz;
  return { ...samp, ox, oz };
}

export function buildPoiSystem(scene: Scene, map: EastTaiwanMapData, field: TerrainField): PoiSystem {
  const solidParts: Mesh[] = [];
  const emissiveParts: Mesh[] = [];
  const policeLightbarsBlue: Mesh[] = [];
  const policeLightbarsRed: Mesh[] = [];

  const groundY = (x: number, z: number, roadY: number) => {
    try {
      const y = field.getTerrainHeight(x, z);
      return Number.isFinite(y) ? y : roadY;
    } catch {
      return roadY;
    }
  };

  /**
   * Terrain height clamped to within `tol` of the adjacent road level.
   * POI pads sit on road shoulders/embankments where raw terrain can fall
   * >1 m away within a few metres — unclamped placement buried the police
   * cars and night-market stalls (seen in the first p6 stills). Foundation
   * skirts on stalls/cars bridge any remaining gap.
   */
  const clampedY = (x: number, z: number, roadY: number, tol = 0.9) => {
    const y = groundY(x, z, roadY);
    return Math.max(roadY - tol, Math.min(roadY + tol, y));
  };

  function box(name: string, w: number, h: number, d: number, x: number, y: number, z: number, yaw: number, hex: string, emissive = false, tiltX = 0): Mesh {
    const m = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene);
    m.position.set(x, y, z);
    m.rotation.y = yaw;
    if (tiltX) m.rotation.x = tiltX;
    bakeHexToVertex(m, hex, scene, emissive);
    (emissive ? emissiveParts : solidParts).push(m);
    return m;
  }

  function sphere(name: string, diameter: number, x: number, y: number, z: number, hex: string): Mesh {
    const m = MeshBuilder.CreateSphere(name, { diameter, segments: 8 }, scene);
    m.position.set(x, y, z);
    bakeHexToVertex(m, hex, scene, true);
    emissiveParts.push(m);
    return m;
  }

  // ---------- Night markets (Hualien City 東大門-style + Taitung) ----------
  const nightMarkets: PoiPointDef[] = [];
  const marketSpecs = [
    { id: "nm_hualien", labelZh: "東大門夜市", edgeId: "e_ta11_hualien_yanliao", edgeS: 150, side: -1 as const },
    { id: "nm_taitung", labelZh: "鐵道藝術村夜市", edgeId: "e_ta11_dulan_fugang", edgeS: 260, side: -1 as const },
    { id: "nm_yuli", labelZh: "玉里夜市", edgeId: "e_ta9_yuli_chishang", edgeS: 180, side: 1 as const },
  ];
  const stallColors = ["#c2573b", "#2e7d6b", "#d9a441", "#7a4a8c", "#3b6ea5", "#b53a5e"];
  for (const ms of marketSpecs) {
    const base = roadside(map, ms.edgeId, ms.edgeS, ms.side, 15);
    const y = clampedY(base.x + base.ox * 4, base.z + base.oz * 4, base.y);
    nightMarkets.push({ id: ms.id, labelZh: ms.labelZh, x: base.x + base.ox * 6, y, z: base.z + base.oz * 6, yaw: base.yaw, radiusM: 26 });
    const r = mulberry32(ms.id.length * 131 + 17);
    for (let i = 0; i < 7; i++) {
      const along = (i - 3) * 5.2;
      const cx = base.x + base.ox * 11.5 + base.tx * along;
      const cz = base.z + base.oz * 11.5 + base.tz * along;
      const cy = clampedY(cx, cz, base.y, 1.0);
      // stone foundation skirt (bridges downhill terrain so stalls never sink/float)
      box(`${ms.id}_found${i}`, 3.4, 1.8, 1.8, cx, cy - 0.8, cz, base.yaw, "#6e6257");
      // stall counter + canopy + lantern string
      box(`${ms.id}_stall${i}`, 3.6, 1.1, 2.0, cx, cy + 0.55, cz, base.yaw, "#8a6a4a");
      box(`${ms.id}_canopy${i}`, 4.2, 0.12, 2.8, cx, cy + 2.9, cz, base.yaw, stallColors[i % stallColors.length], false, 0.18);
      for (const px of [-1.7, 1.7]) {
        box(`${ms.id}_post${i}_${px}`, 0.12, 2.9, 0.12, cx + base.tx * px, cy + 1.45, cz + base.tz * px, base.yaw, "#5c4a36");
      }
      for (let l = 0; l < 3; l++) {
        sphere(`${ms.id}_lant${i}_${l}`, 0.34, cx + base.tx * (l - 1) * 1.3, cy + 2.55 - Math.abs(l - 1) * -0.12, cz + base.tz * (l - 1) * 1.3, l % 2 ? "#ffb84d" : "#ff7a59");
      }
      void r;
    }
    // entrance arch
    const ax = base.x + base.ox * 9, az = base.z + base.oz * 9;
    const ay = clampedY(ax, az, base.y, 1.0);
    box(`${ms.id}_archL`, 0.35, 4.6, 0.35, ax - base.tx * 3.4, ay + 2.3, az - base.tz * 3.4, base.yaw, "#a52f26");
    box(`${ms.id}_archR`, 0.35, 4.6, 0.35, ax + base.tx * 3.4, ay + 2.3, az + base.tz * 3.4, base.yaw, "#a52f26");
    box(`${ms.id}_archTop`, 7.6, 0.5, 0.4, ax, ay + 4.6, az, base.yaw, "#ffcf5c", true);
  }

  // ---------- Rest areas (service points) ----------
  const restAreas: PoiPointDef[] = [];
  const restSpecs = [
    { id: "rest-yanliao", labelZh: "台11線 鹽寮休息區", edgeId: "e_ta11_yanliao_fengbin", edgeS: 320, side: 1 as const },
    { id: "rest-ruisui", labelZh: "台9線 瑞穗休息區", edgeId: "e_ta9_guangfu_ruisui", edgeS: 420, side: -1 as const },
    { id: "rest-guangfeng", labelZh: "光豐公路 觀景休息區", edgeId: "e_ta11a_west_climb", edgeS: 500, side: 1 as const },
    { id: "rest-chishang", labelZh: "台9線 池上休息區", edgeId: "e_ta9_chishang_guanshan", edgeS: 380, side: 1 as const },
  ];
  for (const rs of restSpecs) {
    const c = roadside(map, rs.edgeId, rs.edgeS, rs.side, 16);
    const px = c.x + c.ox * 16, pz = c.z + c.oz * 16;
    const y = clampedY(px, pz, c.y, 1.1);
    restAreas.push({ id: rs.id, labelZh: rs.labelZh, x: px, y, z: pz, yaw: c.yaw, radiusM: 13 });
    // apron pad
    box(`${rs.id}_pad`, 22, 0.12, 14, px, y + 0.06, pz, c.yaw, "#9aa0a3");
    // shelter: posts + roof
    const sx = px + c.ox * 5, sz = pz + c.oz * 5;
    const sy = clampedY(sx, sz, c.y, 1.1);
    for (const [dx, dz] of [[-4, -2.4], [4, -2.4], [-4, 2.4], [4, 2.4]]) {
      box(`${rs.id}_post${dx}_${dz}`, 0.28, 3.0, 0.28, sx + c.tx * dx + c.ox * dz, sy + 1.5, sz + c.tz * dx + c.oz * dz, c.yaw, "#6b7280");
    }
    box(`${rs.id}_roof`, 10, 0.18, 6.4, sx, sy + 3.1, sz, c.yaw, "#14539a");
    // benches + vending machine + sign board
    box(`${rs.id}_bench`, 3.2, 0.5, 0.7, sx, sy + 0.45, sz, c.yaw, "#8a6a4a");
    box(`${rs.id}_vend`, 1.1, 1.9, 0.8, sx + c.tx * 5.2, sy + 0.95, sz + c.tz * 5.2, c.yaw, "#cc2d26");
    box(`${rs.id}_sign`, 0.18, 2.6, 2.6, px - c.ox * 6, y + 1.8, pz - c.oz * 6, c.yaw, "#0c6b4f");
    box(`${rs.id}_signFace`, 0.06, 2.0, 2.2, px - c.ox * 6.1, y + 1.9, pz - c.oz * 6.1, c.yaw, "#e8f3ec", true);
  }

  // ---------- Toll gantries ----------
  const tolls: TollDef[] = [];
  const tollSpecs = [
    { id: "toll-ta9-jian", labelZh: "台9線 壽豐收費站", edgeId: "e_ta9_jian_fenglin", edgeS: 430, feeNT: 120 },
    { id: "toll-ta11-donghe", labelZh: "台11線 東河收費站", edgeId: "e_ta11_chenggong_donghe", edgeS: 520, feeNT: 100 },
  ];
  for (const ts of tollSpecs) {
    const c = roadside(map, ts.edgeId, ts.edgeS, -1, 0);
    tolls.push({ id: ts.id, labelZh: ts.labelZh, x: c.x, y: c.y, z: c.z, yaw: c.yaw, radiusM: 20, feeNT: ts.feeNT });
    const ly = c.y;
    // two pillars either side of carriageway + overhead beam + ETC panel
    box(`${ts.id}_pilL`, 0.7, 6.4, 0.7, c.x + c.lx * 8, ly + 3.2, c.z + c.lz * 8, c.yaw, "#8b95a1");
    box(`${ts.id}_pilR`, 0.7, 6.4, 0.7, c.x + c.rx * 8, ly + 3.2, c.z + c.rz * 8, c.yaw, "#8b95a1");
    box(`${ts.id}_beam`, 0.8, 0.9, 17.5, c.x, ly + 6.2, c.z, c.yaw + Math.PI / 2, "#5f6b78");
    box(`${ts.id}_panel`, 3.6, 1.1, 0.25, c.x, ly + 5.1, c.z, c.yaw + Math.PI / 2, "#ffd23e", true);
    // toll island booths at the shoulders
    box(`${ts.id}_boothL`, 1.4, 2.6, 2.6, c.x + c.lx * 6.4, ly + 1.3, c.z + c.lz * 6.4, c.yaw, "#dfe3e6");
    box(`${ts.id}_boothR`, 1.4, 2.6, 2.6, c.x + c.rx * 6.4, ly + 1.3, c.z + c.rz * 6.4, c.yaw, "#dfe3e6");
    box(`${ts.id}_boothTop`, 1.7, 0.25, 2.9, c.x + c.lx * 6.4, ly + 2.75, c.z + c.lz * 6.4, c.yaw, "#14539a");
  }

  // ---------- Police checkpoints + patrol cars ----------
  const checkpoints: CheckpointDef[] = [];
  const cpSpecs = [
    { id: "cp-fengbin", labelZh: "台11線 豐濱警察攔查點", edgeId: "e_ta11_fengbin_shitiping", edgeS: 300, limitKmh: 60 },
    { id: "cp-yuli", labelZh: "台9線 玉里警察攔查點", edgeId: "e_ta9_yuli_chishang", edgeS: 430, limitKmh: 60 },
    { id: "cp-tunnel", labelZh: "玉長隧道東口警查點", edgeId: "e_ta30_east_descent", edgeS: 200, limitKmh: 50 },
  ];
  for (const cs of cpSpecs) {
    const c = roadside(map, cs.edgeId, cs.edgeS, -1, 10);
    // Patrol car sits just off the shoulder (~8.4 m from centreline) where
    // graded terrain tracks road level; 11.5 m put it half-buried in the
    // embankment slope in the first p6 stills.
    const px = c.x + c.ox * 8.4, pz = c.z + c.oz * 8.4;
    const y = clampedY(px, pz, c.y, 0.6);
    checkpoints.push({ id: cs.id, labelZh: cs.labelZh, x: c.x, y: c.y, z: c.z, yaw: c.yaw, radiusM: 45, limitKmh: cs.limitKmh });
    // patrol car (merged boxes; lightbar halves kept separate for flashing)
    // NOTE: yaw = road yaw (length along the road). The original +90° put
    // the car broadside across the shoulder — a flat slab in stills.
    const carYaw = c.yaw;
    const cxp = px, czp = pz;
    box(`${cs.id}_carBody`, 1.9, 0.62, 4.6, cxp, y + 0.92, czp, carYaw, "#eef1f3");
    box(`${cs.id}_carCabin`, 1.7, 0.55, 2.3, cxp, y + 1.48, czp - c.tz * 0.2, carYaw, "#1d2f45");
    box(`${cs.id}_carStripe`, 1.94, 0.2, 4.64, cxp, y + 1.02, czp, carYaw, "#1c4ed8");
    box(`${cs.id}_carNose`, 1.86, 0.4, 0.5, cxp + Math.sin(carYaw) * 2.45, y + 0.85, czp + Math.cos(carYaw) * 2.45, carYaw, "#eef1f3");
    for (const [wx, wz] of [[-1.0, -1.5], [1.0, -1.5], [-1.0, 1.5], [1.0, 1.5]]) {
      box(`${cs.id}_wheel${wx}_${wz}`, 0.36, 0.8, 0.36, cxp + Math.cos(carYaw) * wx + Math.sin(carYaw) * wz, y + 0.4, czp - Math.sin(carYaw) * wx + Math.cos(carYaw) * wz, carYaw, "#14171c");
    }
    const lbB = box(`${cs.id}_lightBlue`, 0.58, 0.22, 0.42, cxp - Math.cos(carYaw) * 0.31, y + 1.88, czp + Math.sin(carYaw) * 0.31, carYaw, "#2d6bff", true);
    const lbR = box(`${cs.id}_lightRed`, 0.58, 0.22, 0.42, cxp + Math.cos(carYaw) * 0.31, y + 1.88, czp - Math.sin(carYaw) * 0.31, carYaw, "#ff3b30", true);
    policeLightbarsBlue.push(lbB);
    policeLightbarsRed.push(lbR);
    // checkpoint booth + cones (booth sits downstream of the car so the patrol car reads first)
    const bx = px + c.ox * 1.6 + c.tx * 7.5, bz = pz + c.oz * 1.6 + c.tz * 7.5;
    const by = clampedY(bx, bz, c.y, 0.6);
    box(`${cs.id}_booth`, 2.2, 2.8, 2.2, bx, by + 1.4, bz, c.yaw, "#dfe3e6");
    box(`${cs.id}_boothRoof`, 2.7, 0.22, 2.7, bx, by + 2.95, bz, c.yaw, "#1c4ed8");
    for (let i = 0; i < 4; i++) {
      const kx = c.x + c.tx * (i - 1.5) * 7 + c.ox * 7.4;
      const kz = c.z + c.tz * (i - 1.5) * 7 + c.oz * 7.4;
      const cone = MeshBuilder.CreateCylinder(`${cs.id}_cone${i}`, { diameterTop: 0.14, diameterBottom: 0.52, height: 0.75, tessellation: 10 }, scene);
      cone.position.set(kx, clampedY(kx, kz, c.y, 0.5) + 0.37, kz);
      cone.rotation.y = c.yaw;
      bakeHexToVertex(cone, "#eb5a1e", scene);
      solidParts.push(cone);
    }
  }

  // ---------- Speed cameras (gantry/pole + housing + warning sign) ----------
  // Fines existed since Phase 1 but the cameras themselves had NO meshes —
  // players were ticketed by invisible cameras. These merge into the same
  // 2 POI draws (0 extra draws/materials). Tunnel unit is a compact
  // wall-side mount (clearance < gantry height).
  for (const cam of map.speedCameras) {
    const c = roadside(map, cam.edgeId, cam.edgeS, -1, 0);
    const edge = map.graph.getEdge(cam.edgeId);
    const halfW = edge ? edge.asphaltHalfWidth : 6.6;
    const inTunnel = cam.edgeId.includes("tunnel");
    const poleOff = halfW + 1.4;
    const poleX = c.x + c.rx * poleOff, poleZ = c.z + c.rz * poleOff;
    const baseY = c.y - 0.3; // pole foot buried 0.3 m into the shoulder
    const poleH = inTunnel ? 3.6 : 5.6;
    box(`${cam.id}_scPole`, 0.34, poleH, 0.34, poleX, baseY + poleH / 2, poleZ, c.yaw, "#9aa4ae");
    // vertical warning board on the pole, facing approaching right-lane traffic (-tangent)
    const signYaw = c.yaw + Math.PI;
    box(`${cam.id}_scSignBg`, 1.15, 1.15, 0.08, poleX - c.tx * 0.28, baseY + 2.45, poleZ - c.tz * 0.28, signYaw, "#f7c948", true);
    box(`${cam.id}_scSignCore`, 0.78, 0.78, 0.1, poleX - c.tx * 0.3, baseY + 2.45, poleZ - c.tz * 0.3, signYaw, "#22252a", true);
    box(`${cam.id}_scSignCam`, 0.5, 0.3, 0.12, poleX - c.tx * 0.31, baseY + 2.5, poleZ - c.tz * 0.31, signYaw, "#f2f4f6", true);
    if (!inTunnel) {
      // cantilever arm from pole over the right lane + camera housing under it
      const armLen = poleOff + edge!.laneWidth * 0.56;
      // arm spans LATERALLY (local X at road yaw) from pole over the lane
      box(`${cam.id}_scArm`, armLen + 1.2, 0.22, 0.22, poleX - c.rx * ((armLen + 1.2) / 2 - 0.2), baseY + poleH - 0.15, poleZ - c.rz * ((armLen + 1.2) / 2 - 0.2), c.yaw, "#9aa4ae");
      const camX = c.x + c.rx * edge!.laneWidth * 0.56, camZ = c.z + c.rz * edge!.laneWidth * 0.56;
      box(`${cam.id}_scHousing`, 0.55, 0.38, 1.0, camX, baseY + poleH - 0.55, camZ, c.yaw, "#e8ebee");
      box(`${cam.id}_scLens`, 0.4, 0.26, 0.1, camX - c.tx * 0.52, baseY + poleH - 0.55, camZ - c.tz * 0.52, c.yaw, "#14181f", true);
    } else {
      // compact wall-side mount inside the tunnel
      const camX = poleX - c.rx * 0.9, camZ = poleZ - c.rz * 0.9;
      box(`${cam.id}_scHousing`, 0.55, 0.38, 1.0, camX, baseY + poleH - 0.3, camZ, c.yaw, "#e8ebee");
      box(`${cam.id}_scLens`, 0.4, 0.26, 0.1, camX - c.tx * 0.52, baseY + poleH - 0.3, camZ - c.tz * 0.52, c.yaw, "#14181f", true);
    }
  }

  // ---------- Fuel-station price totems ----------
  for (const fs of map.fuelStations) {
    const txp = fs.x + (fs.outward?.x ?? 0) * 6 - Math.sin(fs.yaw) * 9;
    const tzp = fs.z + (fs.outward?.z ?? 0) * 6 - Math.cos(fs.yaw) * 9;
    const ty = clampedY(txp, tzp, fs.y, 0.8);
    box(`${fs.id}_totem`, 0.5, 5.2, 0.5, txp, ty + 2.6, tzp, fs.yaw, "#14539a");
    box(`${fs.id}_totemFace`, 2.0, 1.6, 0.18, txp, ty + 4.3, tzp, fs.yaw + Math.PI / 2, "#e8ff9a", true);
  }

  // Merge everything into 2 draws. Lightbars get their own merged meshes so
  // they can flash alternately without any extra materials.
  const removeFrom = (list: Mesh[], m: Mesh) => { const i = list.indexOf(m); if (i >= 0) list.splice(i, 1); };
  const lightbarSet = new Set<Mesh>([...policeLightbarsBlue, ...policeLightbarsRed]);
  const solidMerged = solidParts.length > 1 ? Mesh.MergeMeshes(solidParts, true, true, undefined, false, false) : solidParts[0] ?? null;
  if (solidMerged) {
    solidMerged.name = "poiSolidMerged";
    solidMerged.isPickable = false;
  }
  const emissiveStatic = emissiveParts.filter((m) => !lightbarSet.has(m));
  const emissiveMerged = emissiveStatic.length > 1 ? Mesh.MergeMeshes(emissiveStatic, true, true, undefined, false, false) : emissiveStatic[0] ?? null;
  if (emissiveMerged) {
    emissiveMerged.name = "poiEmissiveMerged";
    emissiveMerged.isPickable = false;
  }
  const mergeLightbars = (list: Mesh[], name: string): Mesh | null => {
    if (list.length === 0) return null;
    const m = list.length > 1 ? Mesh.MergeMeshes(list, true, true, undefined, false, false) : list[0];
    if (m) { m.name = name; m.isPickable = false; m.isVisible = false; }
    return m;
  };
  const blueMesh = mergeLightbars(policeLightbarsBlue, "poiPoliceLightBlue");
  const redMesh = mergeLightbars(policeLightbarsRed, "poiPoliceLightRed");
  void removeFrom;

  let alertOn = false;
  return {
    restAreas,
    tolls,
    checkpoints,
    nightMarkets,
    setPoliceAlert(on: boolean) {
      alertOn = on;
      if (!on && blueMesh) blueMesh.isVisible = false;
      if (!on && redMesh) redMesh.isVisible = false;
    },
    update(timeSec: number) {
      if (!alertOn) return;
      const phase = Math.floor(timeSec * 4) % 2 === 0;
      if (blueMesh) blueMesh.isVisible = phase;
      if (redMesh) redMesh.isVisible = !phase;
    },
    dispose() {
      for (const m of [solidMerged, emissiveMerged, blueMesh, redMesh]) m?.dispose();
    },
  };
}
