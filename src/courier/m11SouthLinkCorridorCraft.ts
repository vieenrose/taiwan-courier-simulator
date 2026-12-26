/**
 * M11.2 — Full v2.0 PBR South-Link Corridor 3D Craft (`src/courier/m11SouthLinkCorridorCraft.ts`).
 *
 * Implements all 4 Provincial Highway 9 South-Link (`台9線南迴公路`) hero PBR zones reusing
 * `PbrMaterialLibraryV2` singletons, beveled `.glb` kits (`GlbAssetLibrary`), CSM shadow casters/
 * receivers (`pbrLightingV2.ts`), unified dual-normal Fresnel ocean/harbor water (`HarborWaterV2`),
 * beveled concrete curbs & gravel transition skirts (`v20ApronEdgeKit.ts`), and `CORRIDOR_GRID`
 * height grounding:
 *   1. `taimali` & `taimali_crossing` — 太麻里營業所 / 東華郵務支局 / 太麻里平交道太平洋觀海意象
 *   2. `jinlun_viaduct` — 金崙高架橋 (3,150 m curved oceanfront segmental box-girder viaduct)
 *   3. `dawu` — 大武漁港冷鏈點 + 220V 岸電樁 & live drooping cable + ferry + slope tetrapods
 *   4. `caopu_tunnel_north` & `caopu_tunnel` — 草埔森永隧道 (4,617 m, 70 km/h, 請開頭燈)
 *
 * Budgets:
 *   - Strictly <= 1 new lazy material (`m11_southLinkSignAtlasMat`)
 *   - Strictly 0 new dynamic lights
 *   - 420 m LOD culling across all 4 zones
 *   - heavyCoeRigCount === 0, zero real corporate trademarks
 */

import {
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
  type Material,
} from "@babylonjs/core";
import type { World } from "../world";
import { CORRIDOR_GRID } from "../world/terrainField";
import {
  M11_NEW_DYNAMIC_LIGHT_COUNT,
  M11_SOUTH_LINK_SIGN_ATLAS_MAT_ID,
  SOUTH_LINK_ZONE_LOD_CULL_M,
  type SouthLinkZoneId,
} from "./m11/m11Types.ts";
import {
  getSharedVertexColorPropMat,
  getWorldSolidVertexMat,
} from "../engine/meshOptimizer";
import {
  applyWorldBoxUv,
  setUniformVertexColor,
  PbrMaterialLibraryV2,
} from "../rendering/pbrMaterialLibraryV2";
import {
  enableReceiveShadowsV2,
  placeContactAoQuadV2,
  registerShadowCasterV2,
} from "../rendering/pbrLightingV2";
import {
  GlbAssetLibrary,
  type GlbInstanceHandle,
  type ThinPlacement,
} from "../assets/glbAssetLibrary";
import { HarborWaterV2 } from "../rendering/harborWaterV2";
import { buildCurbRing } from "./v20ApronEdgeKit";

export interface M11ZoneAnchor {
  readonly zoneId: SouthLinkZoneId;
  readonly node: TransformNode;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

type M11SignTileId =
  | "taimali_lynx"
  | "taimali_post"
  | "taimali_crossing"
  | "jinlun_wind"
  | "dawu_seagull"
  | "dawu_shorepower"
  | "caopu_lintel"
  | "caopu_length"
  | "caopu_gantry_speed"
  | "caopu_gantry_lights"
  | "anshuo_jupi"
  | "ta9_shield";

const m11TileRect = (col: number, rowTop: number): readonly [number, number, number, number] => {
  const u0 = col * 0.5 + 0.004;
  const u1 = (col + 1) * 0.5 - 0.004;
  const vTop = 1 - rowTop / 6 - 0.004;
  const vBot = 1 - (rowTop + 1) / 6 + 0.004;
  return [u0, u1, vBot, vTop];
};

const M11_SIGN_UV: Readonly<Record<M11SignTileId, readonly [number, number, number, number]>> = {
  taimali_lynx:        m11TileRect(0, 0),
  taimali_post:        m11TileRect(1, 0),
  taimali_crossing:    m11TileRect(0, 1),
  jinlun_wind:         m11TileRect(1, 1),
  dawu_seagull:        m11TileRect(0, 2),
  dawu_shorepower:     m11TileRect(1, 2),
  caopu_lintel:        m11TileRect(0, 3),
  caopu_length:        m11TileRect(1, 3),
  caopu_gantry_speed:  m11TileRect(0, 4),
  caopu_gantry_lights: m11TileRect(1, 4),
  anshuo_jupi:         m11TileRect(0, 5),
  ta9_shield:          m11TileRect(1, 5),
};

function vtx(mesh: Mesh, hex: string): Mesh {
  const c = Color3.FromHexString(hex);
  const n = mesh.getTotalVertices();
  const buf = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    buf[i * 4 + 0] = c.r;
    buf[i * 4 + 1] = c.g;
    buf[i * 4 + 2] = c.b;
    buf[i * 4 + 3] = 1;
  }
  mesh.setVerticesData("color", buf);
  mesh.hasVertexAlpha = false;
  return mesh;
}

function smooth01(edge0: number, edge1: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function paintSlopeVariation(mesh: Mesh, baseHex: string, phase = 0): void {
  const base = Color3.FromHexString(baseHex);
  const pos = mesh.getVerticesData("position");
  if (!pos) return;
  const cols = new Float32Array(mesh.getTotalVertices() * 4);
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i]!, y = pos[i + 1]!, z = pos[i + 2]!;
    const shade = Math.max(0.72, Math.min(1.12, 0.91 + Math.sin(x * 0.093 + z * 0.057 + phase) * 0.12 + Math.cos(z * 0.117 - y * 0.09) * 0.07));
    const vi = (i / 3) * 4;
    cols[vi] = Math.min(1, base.r * shade);
    cols[vi + 1] = Math.min(1, base.g * (shade + 0.025));
    cols[vi + 2] = Math.min(1, base.b * (shade * 0.96));
    cols[vi + 3] = 1;
  }
  mesh.setVerticesData("color", cols);
  mesh.hasVertexAlpha = false;
}

function applyM11UvTile(mesh: Mesh, tile: M11SignTileId): Mesh {
  const [u0, u1, vBot, vTop] = M11_SIGN_UV[tile];
  const uvs = mesh.getVerticesData("uv");
  const norm = mesh.getVerticesData("normal");
  if (!uvs) return mesh;
  const out = new Float32Array(uvs.length);
  for (let i = 0; i < uvs.length; i += 2) {
    const vi = i / 2;
    const nz = norm ? norm[vi * 3 + 2]! : -1;
    if (nz < -0.7) {
      out[i] = u0 + uvs[i]! * (u1 - u0);
      out[i + 1] = vBot + uvs[i + 1]! * (vTop - vBot);
    } else if (nz > 0.7) {
      out[i] = u1 - uvs[i]! * (u1 - u0);
      out[i + 1] = vTop - uvs[i + 1]! * (vTop - vBot);
    } else {
      out[i] = u0 + 0.004;
      out[i + 1] = vBot + 0.004;
    }
  }
  mesh.setVerticesData("uv", out);
  return mesh;
}

function box(
  scene: Scene,
  name: string,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): Mesh {
  const m = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene);
  m.position.set(x, y, z);
  if (rx || ry || rz) m.rotation.set(rx, ry, rz);
  return m;
}

function mergeParts(
  parts: Mesh[],
  name: string,
  mat: Material,
  parent: TransformNode,
  opts?: { receiveShadows?: boolean; castShadows?: boolean; scene?: Scene },
): Mesh {
  const valid = parts.filter((p) => p.getTotalVertices() > 0);
  const m = Mesh.MergeMeshes(valid, true, true, undefined, false, false);
  if (!m) throw new Error(`m11SouthLinkCorridorCraft: failed to merge ${name}`);
  m.name = name;
  m.material = mat;
  m.receiveShadows = opts?.receiveShadows ?? true;
  m.isPickable = false;
  m.parent = parent;
  if (opts?.castShadows && opts.scene) {
    registerShadowCasterV2(opts.scene, m);
  }
  return m;
}

function mergePbrParts(
  parts: Mesh[],
  name: string,
  mat: PBRMaterial,
  parent: TransformNode,
  metersPerTile: number,
  scene: Scene,
  castShadows: boolean,
  receiveShadows = true,
): Mesh {
  const valid = parts.filter((p) => p.getTotalVertices() > 0);
  const m = Mesh.MergeMeshes(valid, true, true, undefined, false, false);
  if (!m) throw new Error(`m11SouthLinkCorridorCraft: failed to merge ${name}`);
  applyWorldBoxUv(m, metersPerTile);
  m.name = name;
  m.material = mat;
  m.receiveShadows = receiveShadows;
  m.isPickable = false;
  m.parent = parent;
  if (castShadows) {
    registerShadowCasterV2(scene, m);
  }
  return m;
}

export class M11SouthLinkCorridorCraft {
  readonly scene: Scene;
  readonly root: TransformNode;
  private signAtlasTex: DynamicTexture | null = null;
  private signAtlasMat: StandardMaterial | null = null;
  private readonly anchors = new Map<SouthLinkZoneId, M11ZoneAnchor>();
  private forceVisibleZone: SouthLinkZoneId | null = null;
  private active = false;
  private readonly archHandles = new Map<string, GlbInstanceHandle>();
  private readonly archPending = new Set<string>();
  private readonly archFailed = new Map<string, string>();
  private dawuWater: Mesh | null = null;
  private jinlunWater: Mesh | null = null;
  private taimaliWater: Mesh | null = null;
  private shoreCable: Mesh | null = null;
  private shoreCablePath: Vector3[] = [];
  private shorePowerConnected = true;
  private truckRoot: TransformNode | null = null;
  private lastCableKey = "";

  constructor(scene: Scene) {
    this.scene = scene;
    this.root = new TransformNode("m11_southLinkCorridorRoot", scene);
  }

  private get pbr(): PbrMaterialLibraryV2 {
    const lib = PbrMaterialLibraryV2.forScene(this.scene);
    lib.ensureAll();
    return lib;
  }

  /** Lazily allocate the SINGLE shared M11 sign atlas material (`m11_southLinkSignAtlasMat`). */
  ensureSignAtlasMat(): StandardMaterial {
    if (this.signAtlasMat) return this.signAtlasMat;
    const W = 1536;
    const H = 1280;
    const tex = new DynamicTexture("m11_southLinkSignAtlasTex", { width: W, height: H }, this.scene, true);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, W, H);

    const drawCard = (
      col: number,
      rowTop: number,
      bg: string,
      border: string,
      badge: string,
      badgeBg: string,
      title: string,
      sub: string,
      titleSize = 52,
    ) => {
      const cw = W / 2;
      const ch = H / 6;
      const x = col * cw;
      const y = rowTop * ch;
      ctx.fillStyle = bg;
      ctx.fillRect(x, y, cw, ch);
      ctx.strokeStyle = border;
      ctx.lineWidth = 8;
      ctx.strokeRect(x + 6, y + 6, cw - 12, ch - 12);

      ctx.fillStyle = badgeBg;
      ctx.fillRect(x + 22, y + 16, cw - 44, 42);
      ctx.fillStyle = "#FFFFFF";
      ctx.font = "bold 24px 'Noto Sans TC','PingFang TC',sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(badge, x + cw / 2, y + 37, cw - 68);

      const lightBg = bg === "#F8FAFC" || bg === "#FFF7ED" || bg === "#FEF9C3" || bg === "#FFFFFF";
      ctx.fillStyle = lightBg ? "#0F172A" : "#FFFFFF";
      ctx.font = `bold ${titleSize}px 'Noto Sans TC','PingFang TC',sans-serif`;
      ctx.fillText(title, x + cw / 2, y + 114, cw - 52);

      ctx.fillStyle = lightBg ? "#334155" : "#E2E8F0";
      ctx.font = "600 25px 'Noto Sans TC','PingFang TC',sans-serif";
      ctx.fillText(sub, x + cw / 2, y + 174, cw - 52);
    };

    // Row 0: Taimali depots
    drawCard(0, 0, "#064E3B", "#FACC15", "LYNXHOME EXPRESS · 台9線南迴", "#10B981", "山貓宅急送 太麻里營業所", "太麻里鄉泰和村北橋81號");
    drawCard(1, 0, "#14532D", "#86EFAC", "DONGHUA POSTAL SERVICE", "#16A34A", "東華郵務 太麻里支局", "太麻里鄉泰和村太麻里街192號");
    // Row 1: Taimali Crossing + Jinlun Viaduct
    drawCard(0, 1, "#FEF9C3", "#DC2626", "TRA SOUTH-LINK · 停 看 聽", "#DC2626", "太麻里平交道 · 當心火車", "太平洋觀海意象 · 台9線399.6K", 48);
    drawCard(1, 1, "#0C4A6E", "#FACC15", "JINLUN VIADUCT · 3,150 m", "#0284C7", "金崙高架橋 · 注意強陣風", "45m 鋼製伸縮縫 · 太平洋海岸段", 48);
    // Row 2: Dawu Harbor
    drawCard(0, 2, "#075985", "#BAE6FD", "TAIWAN SEAGULL COLD-LINK", "#0284C7", "台灣海鷗通 大武漁港冷鏈點", "大武鄉尚武村漁港路18號", 46);
    drawCard(1, 2, "#0F172A", "#38BDF8", "220V SHORE POWER · 60Hz", "#0369A1", "岸電待機 220V", "T2B 雙溫冷鏈 -18°C / +3.5°C");
    // Row 3: Caopu Tunnel portal lintel + length plaque
    drawCard(0, 3, "#14532D", "#FFFFFF", "省道台9線 · 南迴改善工程", "#1D4ED8", "草埔森永隧道", "Caopu-Senyong Tunnel · 455.3K", 64);
    drawCard(1, 3, "#15803D", "#FFFFFF", "MOTC HIGHWAY BUREAU", "#0F766E", "長度 4617 公尺", "雙孔雙向 · 縱流式噴流風機換氣", 58);
    // Row 4: Caopu overhead gantries
    drawCard(0, 4, "#FFFFFF", "#DC2626", "隧道速限規定 · SPEED LIMIT", "#DC2626", "速限 70", "最高速限 70 km/h · 請保持車距", 72);
    drawCard(1, 4, "#15803D", "#FACC15", "TUNNEL SAFETY MANDATE", "#D97706", "請開頭燈", "進入隧道全程開啟頭燈 · 0.91 混響區", 66);
    // Row 5: Anshuo relay + MOTC Provincial Highway Green Panel w/ Blue 台9 Shield (P0-B.2!)
    drawCard(0, 5, "#FFF7ED", "#EA580C", "ORANGE-PEEL SMART LOCKER", "#EA580C", "橘皮智取店 安朔南迴聯運站", "達仁鄉安朔村復興路66號", 46);
    {
      const cw = W / 2;
      const ch = H / 6;
      const x = cw;
      const y = 5 * ch;
      // Authentic Taiwan MOTC provincial-highway green (#006B3F) directional gantry panel carrying the blue 台9 shield!
      ctx.fillStyle = "#006B3F";
      ctx.fillRect(x, y, cw, ch);
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = 10;
      ctx.strokeRect(x + 8, y + 8, cw - 16, ch - 16);
      const sx = x + 148;
      const sy = y + ch / 2;
      ctx.fillStyle = "#1D4ED8";
      ctx.beginPath();
      ctx.moveTo(sx - 64, sy - 62);
      ctx.lineTo(sx + 64, sy - 62);
      ctx.lineTo(sx + 56, sy + 24);
      ctx.lineTo(sx, sy + 72);
      ctx.lineTo(sx - 56, sy + 24);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.fillStyle = "#FFFFFF";
      ctx.font = "bold 46px 'Noto Sans TC','PingFang TC',sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("台9", sx, sy - 4);
      ctx.font = "bold 52px 'Noto Sans TC','PingFang TC',sans-serif";
      ctx.fillText("台9線 南迴公路", x + cw * 0.62, sy - 22, cw * 0.62);
      ctx.fillStyle = "#DCFCE7";
      ctx.font = "600 26px 'Noto Sans TC','PingFang TC',sans-serif";
      ctx.fillText("台東 — 太麻里 — 金崙 — 大武 — 草埔", x + cw * 0.62, sy + 36, cw * 0.64);
    }

    tex.update(true);
    this.signAtlasTex = tex;

    const mat = new StandardMaterial(M11_SOUTH_LINK_SIGN_ATLAS_MAT_ID, this.scene);
    mat.diffuseTexture = tex;
    mat.emissiveTexture = tex;
    mat.emissiveColor = new Color3(0.45, 0.45, 0.45);
    mat.specularColor = new Color3(0.10, 0.10, 0.10);
    mat.maxSimultaneousLights = 4;
    this.signAtlasMat = mat;
    return mat;
  }

  private makeSign(
    name: string,
    tile: M11SignTileId,
    w: number,
    h: number,
    parent: TransformNode,
    x: number,
    y: number,
    z: number,
    rotY = 0,
  ): Mesh {
    const holder = new TransformNode(`${name}_holder`, this.scene);
    holder.position.set(x, y, z);
    holder.rotation.y = rotY;
    holder.parent = parent;
    const board = MeshBuilder.CreateBox(name, { width: w, height: h, depth: 0.14 }, this.scene);
    applyM11UvTile(board, tile);
    board.material = this.ensureSignAtlasMat();
    board.isPickable = false;
    board.receiveShadows = true;
    board.parent = holder;
    registerShadowCasterV2(this.scene, board);
    const f = 0.08;
    const fd = 0.22;
    const fParts: Mesh[] = [
      box(this.scene, `${name}_ft`, w + f * 2, f, fd, 0, h * 0.5 + f * 0.5, 0),
      box(this.scene, `${name}_fb`, w + f * 2, f, fd, 0, -h * 0.5 - f * 0.5, 0),
      box(this.scene, `${name}_fl`, f, h, fd, -w * 0.5 - f * 0.5, 0, 0),
      box(this.scene, `${name}_fr`, f, h, fd, w * 0.5 + f * 0.5, 0, 0),
    ];
    mergePbrParts(fParts, `${name}_frame`, this.pbr.get("pbrV2_weatheredSteel"), holder, 1.8, this.scene, true, true);
    return board;
  }

  private mountArch(
    key: string,
    path: string,
    parent: TransformNode,
    pos: readonly [number, number, number],
    rot: readonly [number, number, number] = [0, 0, 0],
    scaling: readonly [number, number, number] = [1, 1, 1],
  ): void {
    if (this.archHandles.has(key) || this.archPending.has(key)) return;
    this.archPending.add(key);
    GlbAssetLibrary.forScene(this.scene)
      .instantiate(path, {
        namePrefix: key,
        parent,
        position: pos,
        rotation: rot,
        scaling,
        castShadows: true,
        receiveShadows: true,
      })
      .then((h) => {
        this.archPending.delete(key);
        this.archHandles.set(key, h);
      })
      .catch((err) => {
        this.archPending.delete(key);
        this.archFailed.set(key, String(err));
      });
  }

  private mountArchThin(
    key: string,
    path: string,
    parent: TransformNode,
    placements: readonly ThinPlacement[],
  ): void {
    if (this.archHandles.has(key) || this.archPending.has(key)) return;
    this.archPending.add(key);
    GlbAssetLibrary.forScene(this.scene)
      .instantiateThin(path, {
        namePrefix: key,
        parent,
        placements,
        castShadows: true,
        receiveShadows: true,
      })
      .then((h) => {
        this.archPending.delete(key);
        this.archHandles.set(key, h);
      })
      .catch((err) => {
        this.archPending.delete(key);
        this.archFailed.set(key, String(err));
      });
  }

  private placeApronWearDecals(
    prefix: string,
    parent: TransformNode,
    topY: number,
    spots: readonly { x: number; z: number; w: number; d: number; rotY?: number; drain?: boolean }[],
  ): Mesh {
    const mat = this.pbr.get("pbrV2_apronWearDecal");
    const parts: Mesh[] = spots.map((sp, i) => {
      const m = MeshBuilder.CreateGround(`${prefix}_wear_${i}`, { width: sp.w, height: sp.d }, this.scene);
      m.position.set(sp.x, topY + 0.009, sp.z);
      m.rotation.y = sp.rotY ?? 0;
      const u0 = sp.drain ? 0.54 : 0.01;
      const u1 = sp.drain ? 0.96 : 0.49;
      const uvs = m.getVerticesData("uv");
      if (uvs) {
        const out = new Float32Array(uvs.length);
        for (let k = 0; k < uvs.length; k += 2) {
          out[k] = u0 + uvs[k]! * (u1 - u0);
          out[k + 1] = uvs[k + 1]!;
        }
        m.setVerticesData("uv", out);
      }
      return m;
    });
    const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
    merged.name = `${prefix}_apronWear`;
    merged.material = mat;
    merged.receiveShadows = true;
    merged.isPickable = false;
    merged.parent = parent;
    return merged;
  }

  private addTetrapodParts(
    out: Mesh[],
    tx: number,
    ty: number,
    tz: number,
    yaw: number,
    pitch: number,
    roll: number,
    scale = 1.0,
  ): void {
    const legDirs = [
      [0, 1, 0],
      [0.9428, -0.3333, 0],
      [-0.4714, -0.3333, 0.8165],
      [-0.4714, -0.3333, -0.8165],
    ];
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const cr = Math.cos(roll), sr = Math.sin(roll);
    const rot = (d: number[]) => {
      const x = d[0]! * cr - d[1]! * sr;
      let y = d[0]! * sr + d[1]! * cr;
      let z = d[2]!;
      const y2 = y * cp - z * sp;
      const z2 = y * sp + z * cp;
      y = y2;
      z = z2;
      return new Vector3(x * cy + z * sy, y, -x * sy + z * cy);
    };
    const parts: Mesh[] = [];
    const hub = MeshBuilder.CreateSphere(`m11_tp_h_${tx.toFixed(1)}_${tz.toFixed(1)}`, { diameter: 0.78 * scale, segments: 7 }, this.scene);
    hub.position.set(tx, ty, tz);
    parts.push(hub);
    legDirs.forEach((d, li) => {
      const dir = rot(d).normalize();
      const leg = MeshBuilder.CreateCylinder(
        `m11_tp_l_${tx.toFixed(1)}_${tz.toFixed(1)}_${li}`,
        { diameterTop: 0.34 * scale, diameterBottom: 0.62 * scale, height: 1.48 * scale, tessellation: 9 },
        this.scene,
      );
      leg.position.set(tx + dir.x * 0.68 * scale, ty + dir.y * 0.68 * scale, tz + dir.z * 0.68 * scale);
      const axis = Vector3.Cross(Vector3.Up(), dir);
      const ang = Math.acos(Math.max(-1, Math.min(1, Vector3.Dot(Vector3.Up(), dir))));
      if (axis.lengthSquared() > 1e-6) leg.rotate(axis.normalize(), ang);
      else if (dir.y < 0) leg.rotation.x = Math.PI;
      parts.push(leg);
    });
    const shade = 0.92 + (Math.abs(Math.sin(tx * 2.9 + tz * 1.4)) * 0.14 - 0.07);
    for (const m of parts) {
      m.bakeCurrentTransformIntoVertices();
      const pos = m.getVerticesData("position")!;
      const n = m.getTotalVertices();
      const cols = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        const y = pos[i * 3 + 1]!;
        const wet = Math.max(0, Math.min(1, (0.08 - y) / 0.58));
        cols[i * 4 + 0] = (0.62 - wet * 0.28) * shade;
        cols[i * 4 + 1] = (0.64 - wet * 0.26) * shade;
        cols[i * 4 + 2] = (0.64 - wet * 0.26) * shade;
        cols[i * 4 + 3] = 1;
      }
      m.setVerticesData("color", cols);
      out.push(m);
    }
  }

  /**
   * Zone 1: `taimali` & `taimali_crossing` — 太麻里營業所, 東華郵務支局 & Iconic Pacific Railway Crossing.
   */
  stageTaimaliZone(_world: World): M11ZoneAnchor {
    const wx = 1360;
    const wz = -4760;
    const baseY = 2.4;
    const yaw = 0;
    let anc = this.anchors.get("taimali");
    if (!anc) {
      const node = new TransformNode("m11_zone_taimali", this.scene);
      node.parent = this.root;
      const pbr = this.pbr;
      const solidMat = getWorldSolidVertexMat(this.scene, false);
      const TOP = 0.16;

      // 1. Weathered asphalt apron + raised concrete seawall foundation
      const apron = box(this.scene, "m11_tm_apron", 40, 0.32, 44, 0, 0.0, 0);
      mergePbrParts([apron], "m11_tm_apronMesh", pbr.get("pbrV2_asphaltApron"), node, 5.2, this.scene, false, true);

      const foundation = box(this.scene, "m11_tm_found", 40.8, 4.2, 44.8, 0, -2.26, 0);
      // M12 polish (c): low-draw beveled concrete tree collars around the 2 Taimali crossing trees (+0m shared pbrV2_concreteWall).
      const collarA = MeshBuilder.CreateCylinder("m11_tm_treeCollarA", { diameterTop: 1.56, diameterBottom: 1.78, height: 0.2, tessellation: 14 }, this.scene);
      collarA.position.set(14.8, TOP + 0.02, 17.5);
      const collarB = MeshBuilder.CreateCylinder("m11_tm_treeCollarB", { diameterTop: 1.50, diameterBottom: 1.72, height: 0.2, tessellation: 14 }, this.scene);
      collarB.position.set(17.2, TOP + 0.02, 6.8);
      mergePbrParts([foundation, collarA, collarB], "m11_tm_foundation", pbr.get("pbrV2_concreteWall"), node, 4.8, this.scene, true, true);

      // Continuous seaward concrete parapet + cap: the asphalt never ends raw against the Pacific.
      const seaParapetParts = [
        box(this.scene, "m11_tm_seaParapetWall", 0.46, 1.02, 44.4, 20.10, TOP + 0.51, 0),
        box(this.scene, "m11_tm_seaParapetCap", 0.66, 0.16, 44.6, 20.10, TOP + 1.08, 0),
      ];
      mergePbrParts(seaParapetParts, "m11_tm_seawardParapet", pbr.get("pbrV2_concretePier"), node, 3.2, this.scene, true, true);

      // Compact landward gravel embankment behind depots (-X side ONLY — zero slab sticking into ocean!)
      const gravelBank = box(this.scene, "m11_tm_gravelBank", 12.0, 1.4, 52.0, -24.0, -0.5, 0);
      mergePbrParts([gravelBank], "m11_tm_gravelSkirtMesh", pbr.get("pbrV2_gravelShoulder"), node, 4.5, this.scene, false, true);

      buildCurbRing(this.scene, "m11_tm_curbRing", node, -20, 20, -22, 22, TOP, { sides: { e: false } });
      this.placeApronWearDecals("m11_tm", node, TOP, [
        { x: -3.5, z: -2.0, w: 6.2, d: 3.4, rotY: 0.12 },
        { x: 6.5, z: 7.5, w: 1.25, d: 1.0, drain: true },
        { x: -10.0, z: -8.5, w: 1.25, d: 1.0, drain: true },
      ]);

      // 2. Carrier depots facing cleanly toward the apron & crossing (+X/-Z open storefronts!)
      // NOTE: carrier_depot_bay.glb & taiwan_shophouse_qilou.glb open faces point toward +Z locally,
      // so rotationY = Math.PI faces -Z (toward camera at z=-28), rotationY = Math.PI*0.75 faces SE.
      this.mountArch("m11_tm_lynxDepotGlb", "assets/models-v2/carrier_depot_bay.glb", node, [-7.2, TOP, 9.6], [0, Math.PI, 0]);
      placeContactAoQuadV2(this.scene, { name: "m11_tm_lynxAO", width: 9.2, depth: 10.6, x: -7.2, y: TOP, z: 9.6, parent: node });
      this.makeSign("m11_tm_signLynx", "taimali_lynx", 7.2, 2.0, node, -6.2, TOP + 7.15, 6.2, 0);

      this.mountArchThin("m11_tm_postQilouGlb", "assets/models-v2/taiwan_shophouse_qilou.glb", node, [
        { position: [-14.2, TOP, 2.8], rotationY: Math.PI, tint: "#E6F2EC", tint2: "#15803D" },
        { position: [-14.2, TOP, -1.8], rotationY: Math.PI, tint: "#F3F4F6", tint2: "#15803D" },
      ]);
      placeContactAoQuadV2(this.scene, { name: "m11_tm_postAO", width: 7.2, depth: 10.2, x: -14.2, y: TOP, z: 0.5, parent: node });

      // M13.5 P0-B.1: Enclose the hollow Taimali Post Office portico back with a solid 3D storefront volume facing +X (EAST)
      // toward the parking bays, T1 pickup & green/red postboxes!
      // Concrete west back wall (-X), south/north end walls, solid storefront interior counter & flush east parapet fascia!
      const postWallParts: Mesh[] = [
        // Solid concrete enclosure sealing west (-X), south (-Z) & north (+Z) portico back so ZERO green hillside bleeds through!
        box(this.scene, "m11_tm_postWestWall", 0.42, 4.2, 10.6, -16.85, TOP + 2.10, 0.50),
        box(this.scene, "m11_tm_postSouthWall", 5.8, 4.2, 0.40, -14.10, TOP + 2.10, -4.60),
        box(this.scene, "m11_tm_postNorthWall", 5.8, 4.2, 0.40, -14.10, TOP + 2.10, 5.60),
        // Upper east-facing parapet mounting fascia backing cleanly behind 東華郵務 太麻里支局 sign (x=-11.42, flush on facade!)
        box(this.scene, "m11_tm_postParapetBack", 0.36, 1.54, 5.4, -11.42, TOP + 4.68, 0.50),
      ];
      mergePbrParts(postWallParts, "m11_tm_postEnclosure", pbr.get("pbrV2_concreteWall"), node, 3.5, this.scene, true, true);

      // Aluminum door mullions, recessed ATM surround & structural steel sign mounting brackets facing +X (EAST)!
      const postTrimParts: Mesh[] = [
        // Aluminum sliding door frame facing +X entrance (at x = -12.35, spanning z = -1.7 .. +2.9)
        box(this.scene, "m11_tm_doorTop", 0.14, 0.14, 4.7, -12.35, TOP + 2.86, 0.60),
        box(this.scene, "m11_tm_doorMullS", 0.14, 2.86, 0.12, -12.35, TOP + 1.43, -1.72),
        box(this.scene, "m11_tm_doorMullC1", 0.14, 2.86, 0.10, -12.35, TOP + 1.43, -0.20),
        box(this.scene, "m11_tm_doorMullC2", 0.14, 2.86, 0.10, -12.35, TOP + 1.43, 1.40),
        box(this.scene, "m11_tm_doorMullN", 0.14, 2.86, 0.12, -12.35, TOP + 1.43, 2.92),
        box(this.scene, "m11_tm_doorMidBar", 0.12, 0.08, 4.7, -12.35, TOP + 1.08, 0.60),
        // Recessed ATM enclosure bezel on north end of portico
        box(this.scene, "m11_tm_atmBezel", 0.24, 1.55, 0.96, -12.28, TOP + 1.25, 3.68),
        // Twin structural steel truss brackets bolting the signboard solidly into the east concrete parapet
        box(this.scene, "m11_tm_signBrkS", 0.42, 0.16, 0.16, -11.30, TOP + 4.68, -1.20),
        box(this.scene, "m11_tm_signBrkN", 0.42, 0.16, 0.16, -11.30, TOP + 4.68, 2.20),
      ];
      mergePbrParts(postTrimParts, "m11_tm_postDoorMullions", pbr.get("pbrV2_weatheredSteel"), node, 1.8, this.scene, true, true);

      // Dark-tinted reflective glass sliding doors + green 東華郵務 transom band + warm interior counter wall + ATM screen (all facing +X!)
      const postGlass = box(this.scene, "m11_tm_postDoorGlass", 0.06, 2.74, 4.56, -12.35, TOP + 1.40, 0.60);
      postGlass.material = pbr.get("pbrV2_glassRefl");
      postGlass.parent = node;
      const postAccents: Mesh[] = [
        vtx(box(this.scene, "m11_tm_postTransom", 0.16, 0.52, 4.9, -12.30, TOP + 3.18, 0.60), "#15803D"),
        vtx(box(this.scene, "m11_tm_postTransomStripe", 0.17, 0.08, 4.9, -12.29, TOP + 2.94, 0.60), "#86EFAC"),
        vtx(box(this.scene, "m11_tm_postInteriorWarm", 0.10, 3.40, 8.6, -13.65, TOP + 1.70, 0.60), "#E6D8BC"),
        vtx(box(this.scene, "m11_tm_postCounterDesk", 0.60, 0.92, 4.0, -13.25, TOP + 0.46, 0.60), "#166534"),
        vtx(box(this.scene, "m11_tm_atmScreen", 0.04, 0.36, 0.46, -12.14, TOP + 1.46, 3.68), "#38BDF8"),
      ];
      mergeParts(postAccents, "m11_tm_postInteriorAccents", solidMat, node, { receiveShadows: true, castShadows: false });

      // Signboard mounted FLUSH onto the EAST (+X) concrete parapet fascia (rotY=-PI/2 faces +X squarely toward S5 camera — ZERO floating overhang!)
      this.makeSign("m11_tm_signPost", "taimali_post", 5.2, 1.42, node, -11.08, TOP + 4.68, 0.50, -Math.PI * 0.5);

      // M13.5 P0-B.2 / F4: Curb-mounted galvanized steel F-cantilever 台9線 gantry!
      // Positioned at shZ=14.55 so its vertical steel column stands 100% clear of BOTH the 77-PLUS signbox (z=18)
      // AND the brushed stainless breakfast cart (z=11.8) in S6!
      const shColX = 4.35;
      const shZ = 14.55;
      const shieldFoot = MeshBuilder.CreateCylinder("m11_tm_shFoot", { diameter: 0.56, height: 0.32, tessellation: 12 }, this.scene);
      shieldFoot.position.set(shColX, TOP + 0.16, shZ);
      const shieldPost = MeshBuilder.CreateCylinder("m11_tm_shPost", { diameter: 0.32, height: 5.95, tessellation: 12 }, this.scene);
      shieldPost.position.set(shColX, TOP + 3.05, shZ);
      const shieldArmTop = box(this.scene, "m11_tm_shArmTop", 4.55, 0.14, 0.14, shColX - 2.15, TOP + 5.65, shZ);
      const shieldArmBot = box(this.scene, "m11_tm_shArmBot", 4.55, 0.14, 0.14, shColX - 2.15, TOP + 4.92, shZ);
      const shieldStrut1 = box(this.scene, "m11_tm_shStrut1", 1.15, 0.10, 0.10, shColX - 0.52, TOP + 4.46, shZ, 0, 0, 0.72);
      const shieldStrut2 = box(this.scene, "m11_tm_shStrut2", 0.10, 0.74, 0.10, shColX - 1.45, TOP + 5.28, shZ);
      const shieldStrut3 = box(this.scene, "m11_tm_shStrut3", 0.10, 0.74, 0.10, shColX - 2.95, TOP + 5.28, shZ);
      const shieldStrut4 = box(this.scene, "m11_tm_shStrut4", 0.96, 0.08, 0.08, shColX - 2.20, TOP + 5.28, shZ, 0, 0, 0.62);
      mergePbrParts(
        [shieldFoot, shieldPost, shieldArmTop, shieldArmBot, shieldStrut1, shieldStrut2, shieldStrut3, shieldStrut4],
        "m11_tm_shieldPost",
        pbr.get("pbrV2_weatheredSteel"),
        node,
        1.8,
        this.scene,
        true,
        true,
      );
      placeContactAoQuadV2(this.scene, { name: "m11_tm_shFootAO", width: 1.1, depth: 1.1, x: shColX, y: TOP, z: shZ, parent: node });
      this.makeSign("m11_tm_signTa9", "ta9_shield", 4.4, 1.24, node, shColX - 2.25, TOP + 5.30, shZ - 0.18, 0);

      // 3. Iconic 太麻里平交道太平洋觀海意象 (elevated crossing deck overlooking unified Fresnel Pacific ocean!)
      const deckParts: Mesh[] = [];
      deckParts.push(box(this.scene, "m11_tm_xSlab", 8.6, 0.28, 42.0, 12.2, TOP + 0.08, 0));
      deckParts.push(box(this.scene, "m11_tm_xWalk", 2.4, 0.24, 42.0, 17.6, TOP + 0.16, 0));
      const ballast = box(this.scene, "m11_tm_ballast", 6.0, 0.20, 44.0, 12.2, TOP + 0.04, 0);
      mergePbrParts([ballast], "m11_tm_ballastMesh", pbr.get("pbrV2_gravelShoulder"), node, 3.0, this.scene, false, true);
      mergePbrParts(deckParts, "m11_tm_crossingDeck", pbr.get("pbrV2_concretePier"), node, 3.6, this.scene, true, true);

      const steelParts: Mesh[] = [];
      steelParts.push(box(this.scene, "m11_tm_railL", 0.12, 0.16, 44.0, 11.42, TOP + 0.29, 0));
      steelParts.push(box(this.scene, "m11_tm_railR", 0.12, 0.16, 44.0, 12.98, TOP + 0.29, 0));
      steelParts.push(box(this.scene, "m11_tm_seaRailTop", 0.10, 0.08, 41.8, 18.65, TOP + 1.24, 0));
      steelParts.push(box(this.scene, "m11_tm_seaRailMid", 0.07, 0.06, 41.8, 18.65, TOP + 0.78, 0));
      for (let rz = -20.0; rz <= 20.0; rz += 4.0) {
        steelParts.push(box(this.scene, `m11_tm_seaPost_${rz}`, 0.09, 1.15, 0.09, 18.65, TOP + 0.72, rz));
      }
      steelParts.push(box(this.scene, "m11_tm_poleN", 0.22, 4.4, 0.22, 9.2, TOP + 2.2, 5.2));
      steelParts.push(box(this.scene, "m11_tm_poleS", 0.22, 4.4, 0.22, 9.2, TOP + 2.2, -5.2));
      steelParts.push(box(this.scene, "m11_tm_gateBoxN", 0.52, 1.1, 0.52, 9.2, TOP + 0.55, 5.2));
      steelParts.push(box(this.scene, "m11_tm_gateBoxS", 0.52, 1.1, 0.52, 9.2, TOP + 0.55, -5.2));
      mergePbrParts(steelParts, "m11_tm_crossingSteel", pbr.get("pbrV2_weatheredSteel"), node, 2.0, this.scene, true, true);

      const accentParts: Mesh[] = [];
      for (let sz = -20.5; sz <= 20.5; sz += 1.4) {
        accentParts.push(vtx(box(this.scene, `m11_tm_slp_${sz}`, 2.55, 0.12, 0.28, 12.2, TOP + 0.20, sz), "#574C42"));
      }
      for (const gz of [5.2, -5.2]) {
        for (let bi = 0; bi < 8; bi++) {
          const bx = 9.6 + bi * 0.78;
          const by = TOP + 1.08 + bi * 0.04;
          accentParts.push(vtx(box(this.scene, `m11_tm_arm_${gz}_${bi}`, 0.76, 0.13, 0.08, bx, by, gz, 0, 0, 0.05), bi % 2 === 0 ? "#FACC15" : "#111827"));
        }
        accentParts.push(vtx(box(this.scene, `m11_tm_xb1_${gz}`, 0.08, 1.38, 0.20, 9.02, TOP + 3.45, gz, 0.78, 0, 0), "#F8FAFC"));
        accentParts.push(vtx(box(this.scene, `m11_tm_xb2_${gz}`, 0.08, 1.38, 0.20, 9.02, TOP + 3.45, gz, -0.78, 0, 0), "#DC2626"));
        const hood = vtx(MeshBuilder.CreateCylinder(`m11_tm_sigHood_${gz}`, { diameter: 0.44, height: 0.24, tessellation: 10 }, this.scene), "#1F2937");
        hood.position.set(9.05, TOP + 2.55, gz);
        hood.rotation.z = Math.PI * 0.5;
        accentParts.push(hood);
      }
      mergeParts(accentParts, "m11_tm_crossingAccents", solidMat, node, { receiveShadows: true, castShadows: true, scene: this.scene });

      const lampParts: Mesh[] = [];
      for (const gz of [5.2, -5.2]) {
        for (const dz of [-0.30, 0.30]) {
          const lens = vtx(MeshBuilder.CreateSphere(`m11_tm_lamp_${gz}_${dz}`, { diameter: 0.24, segments: 8 }, this.scene), "#EF4444");
          lens.position.set(8.92, TOP + 2.55, gz + dz);
          lampParts.push(lens);
        }
      }
      mergeParts(lampParts, "m11_tm_crossingLamps", getSharedVertexColorPropMat(this.scene), node, { receiveShadows: false, castShadows: false });

      this.makeSign("m11_tm_signCrossing", "taimali_crossing", 4.6, 1.28, node, 9.2, TOP + 4.95, 5.2, 0);

      // 4. Daylily hillside terraces (-X west backdrop): SOLID rising slope toward -X!
      //    (positive rotation.z raises -X left edge, wait: in Babylon LH +Z rotates +X toward +Y,
      //     so NEGATIVE rotation.z raises +X and lowers -X! Build solid stepped flat-topped + sloped blocks directly!)
      const terrParts: Mesh[] = [];
      terrParts.push(box(this.scene, "m11_tm_hill1", 16.0, 5.4, 56.0, -28.0, 0.2, 2.0));
      terrParts.push(box(this.scene, "m11_tm_hill2", 18.0, 10.6, 62.0, -43.0, 2.8, 2.0));
      terrParts.push(box(this.scene, "m11_tm_hill3", 22.0, 15.6, 68.0, -61.0, 5.2, 2.0));
      const daylilySlope = mergePbrParts(terrParts, "m11_tm_daylilySlope", pbr.get("pbrV2_grassSlope"), node, 7.0, this.scene, true, true);
      setUniformVertexColor(daylilySlope, "#9AB656");

      // Terrace blooms are carried by the ground texture only; no detached orange geometry at the frame edge.

      // EVERY single banyan & coconut palm rooted solidly (-0.30 m embed) on apron TOP or terrace interior (strictly clear of 東華郵務 sign & porch sightline!)
      this.mountArchThin("m11_tm_banyans", "assets/models-v2/foliage_banyan.glb", node, [
        { position: [-18.2, TOP - 0.25, 16.5], rotationY: 0.4, scaling: [1.30, 1.25, 1.30] },
        { position: [-29.5, 2.55 - 0.55, 18.0], rotationY: 2.1, scaling: [1.45, 1.40, 1.45] },
        { position: [-29.0, 2.55 - 0.55, 24.0], rotationY: 3.4, scaling: [1.42, 1.35, 1.42] },
        { position: [-39.5, 8.1 - 0.30, 16.0], rotationY: 1.5, scaling: [1.65, 1.55, 1.65] },
        { position: [-42.0, 8.1 - 0.55, 24.0], rotationY: 4.8, scaling: [1.55, 1.48, 1.55] },
        { position: [14.8, TOP - 0.25, 17.5], rotationY: 1.1, scaling: [1.02, 1.02, 1.02] },
      ]);
      this.mountArchThin("m11_tm_palms", "assets/models-v2/foliage_coconut_palm.glb", node, [
        { position: [15.8, TOP - 0.25, -15.5], rotationY: 0.8, scaling: [1.18, 1.22, 1.18] },
        { position: [7.8, TOP - 0.25, -17.5], rotationY: 4.2, scaling: [1.12, 1.15, 1.12] },
        { position: [-17.5, TOP - 0.25, 19.5], rotationY: 1.5, scaling: [1.22, 1.20, 1.22] },
      ]);
      this.mountArch("m11_tm_crossingBanyan", "assets/models-v2/foliage_banyan.glb", node, [17.2, TOP - 0.25, 6.8], [0, 2.4, 0], [0.94, 0.98, 0.94]);
      this.mountArch("m11_tm_terraceBanyanA", "assets/models-v2/foliage_banyan.glb", node, [-35.0, 2.05, 22.0], [0, 1.3, 0], [1.75, 1.55, 1.75]);
      this.mountArch("m11_tm_terraceBanyanB", "assets/models-v2/foliage_banyan.glb", node, [-32.0, 2.10, 14.5], [0, 3.8, 0], [1.65, 1.48, 1.65]);

      // 5. Unified seamless dual-normal Fresnel Pacific ocean plane (`worldY = 1.09`)
      this.taimaliWater = HarborWaterV2.forScene(this.scene).createPlane("m11_tm_pacificWater", node, -1200, 1200, -1200, 1200, 1.09 - baseY);

      enableReceiveShadowsV2(node);
      anc = { zoneId: "taimali", node, x: wx, y: baseY, z: wz, yaw };
      this.anchors.set("taimali", anc);
    }
    anc.node.position.set(wx, baseY, wz);
    anc.node.rotation.set(0, yaw, 0);
    return anc;
  }

  /**
   * Zone 2: `jinlun_viaduct` — 金崙高架橋 (3,150 m curved oceanfront segmental box-girder viaduct).
   */
  stageJinlunViaductZone(_world: World): M11ZoneAnchor {
    const wx = 1520;
    const wz = -5220;
    const baseY = 1.6;
    const yaw = 0;
    let anc = this.anchors.get("jinlun_viaduct");
    if (!anc) {
      const node = new TransformNode("m11_zone_jinlun_viaduct", this.scene);
      node.parent = this.root;
      const pbr = this.pbr;
      const DECK_Y = 11.2;
      const DECK_W = 12.6;
      const SEG_COUNT = 16;
      const ARC_LEN = 225.0;
      const segLen = ARC_LEN / SEG_COUNT;
      const curvePoint = (s: number) => {
        const u = s / ARC_LEN - 0.5;
        const z = u * ARC_LEN;
        const x = -Math.sin(u * Math.PI * 0.9) * 28.0 + u * u * 18.0;
        return new Vector3(x, DECK_Y, z);
      };

      const asphaltParts: Mesh[] = [];
      const concParts: Mesh[] = [];
      const pierParts: Mesh[] = [];
      const steelParts: Mesh[] = [];
      const markParts: Mesh[] = [];

      // M13.5 P0-C.1: Continuous vertex-welded stitched ribbons for Jinlun viaduct road deck, parapets & edge lines!
      // Eliminates 100% of overlapping coplanar box z-fighting cracks across chunk/segment seams (S1 73%,52% & S10 43%,69%)!
      const TOTAL_SEGS = SEG_COUNT + 3;
      const roadL: Vector3[] = [];
      const roadR: Vector3[] = [];
      const parLIn: Vector3[] = [];
      const parLTopIn: Vector3[] = [];
      const parLTopOut: Vector3[] = [];
      const parLOut: Vector3[] = [];
      const parRIn: Vector3[] = [];
      const parRTopIn: Vector3[] = [];
      const parRTopOut: Vector3[] = [];
      const parROut: Vector3[] = [];
      const edgeLL: Vector3[] = [];
      const edgeLR: Vector3[] = [];
      const edgeRL: Vector3[] = [];
      const edgeRR: Vector3[] = [];
      const ribbonSamples = 44;
      const totalArc = ARC_LEN + 3 * segLen;
      const hwRd = (DECK_W - 0.56) * 0.5;
      const hwParIn = DECK_W * 0.5 - 0.62;
      const hwParOut = DECK_W * 0.5;
      const hwEdge = DECK_W * 0.5 - 0.95;

      for (let i = 0; i <= ribbonSamples; i++) {
        const s = (i / ribbonSamples) * totalArc;
        const p = curvePoint(s);
        const pNext = curvePoint(s + 0.5);
        const pPrev = curvePoint(s - 0.5);
        const dx = pNext.x - pPrev.x;
        const dz = pNext.z - pPrev.z;
        const invL = 1 / Math.max(1e-5, Math.hypot(dx, dz));
        const rx = dz * invL;
        const rz = -dx * invL;
        const yDeck = DECK_Y + 0.22;

        roadL.push(new Vector3(p.x - rx * hwRd, yDeck, p.z - rz * hwRd));
        roadR.push(new Vector3(p.x + rx * hwRd, yDeck, p.z + rz * hwRd));

        parLIn.push(new Vector3(p.x - rx * hwParIn, DECK_Y - 0.10, p.z - rz * hwParIn));
        parLTopIn.push(new Vector3(p.x - rx * hwParIn, DECK_Y + 1.06, p.z - rz * hwParIn));
        parLTopOut.push(new Vector3(p.x - rx * hwParOut, DECK_Y + 1.06, p.z - rz * hwParOut));
        parLOut.push(new Vector3(p.x - rx * hwParOut, DECK_Y - 0.18, p.z - rz * hwParOut));

        parRIn.push(new Vector3(p.x + rx * hwParIn, DECK_Y - 0.10, p.z + rz * hwParIn));
        parRTopIn.push(new Vector3(p.x + rx * hwParIn, DECK_Y + 1.06, p.z + rz * hwParIn));
        parRTopOut.push(new Vector3(p.x + rx * hwParOut, DECK_Y + 1.06, p.z + rz * hwParOut));
        parROut.push(new Vector3(p.x + rx * hwParOut, DECK_Y - 0.18, p.z + rz * hwParOut));

        edgeLL.push(new Vector3(p.x - rx * (hwEdge + 0.07), yDeck + 0.012, p.z - rz * (hwEdge + 0.07)));
        edgeLR.push(new Vector3(p.x - rx * (hwEdge - 0.07), yDeck + 0.012, p.z - rz * (hwEdge - 0.07)));
        edgeRL.push(new Vector3(p.x + rx * (hwEdge - 0.07), yDeck + 0.012, p.z + rz * (hwEdge - 0.07)));
        edgeRR.push(new Vector3(p.x + rx * (hwEdge + 0.07), yDeck + 0.012, p.z + rz * (hwEdge + 0.07)));
      }

      const roadRibbon = MeshBuilder.CreateRibbon("m11_jl_roadRibbon", { pathArray: [roadL, roadR], sideOrientation: Mesh.DOUBLESIDE }, this.scene);
      asphaltParts.push(roadRibbon);
      const parLRibbon = MeshBuilder.CreateRibbon("m11_jl_parLRibbon", { pathArray: [parLOut, parLTopOut, parLTopIn, parLIn], sideOrientation: Mesh.DOUBLESIDE }, this.scene);
      const parRRibbon = MeshBuilder.CreateRibbon("m11_jl_parRRibbon", { pathArray: [parRIn, parRTopIn, parRTopOut, parROut], sideOrientation: Mesh.DOUBLESIDE }, this.scene);
      concParts.push(parLRibbon, parRRibbon);
      markParts.push(
        vtx(MeshBuilder.CreateRibbon("m11_jl_edgeLRib", { pathArray: [edgeLL, edgeLR], sideOrientation: Mesh.DOUBLESIDE }, this.scene), "#CFCBC2"),
        vtx(MeshBuilder.CreateRibbon("m11_jl_edgeRRib", { pathArray: [edgeRL, edgeRR], sideOrientation: Mesh.DOUBLESIDE }, this.scene), "#CFCBC2"),
      );

      for (let i = 0; i < TOTAL_SEGS; i++) {
        const p0 = curvePoint(i * segLen);
        const p1 = curvePoint((i + 1) * segLen);
        const mid = Vector3.Lerp(p0, p1, 0.5);
        const dir = p1.subtract(p0);
        const len = dir.length() + 0.25;
        const segYaw = Math.atan2(dir.x, dir.z);
        const rx = Math.cos(segYaw);
        const rz = -Math.sin(segYaw);

        concParts.push(box(this.scene, `m11_jl_slab_${i}`, DECK_W, 0.86, len, mid.x, DECK_Y - 0.44, mid.z, 0, segYaw, 0));
        if (i < SEG_COUNT) {
          concParts.push(box(this.scene, `m11_jl_girder_${i}`, 6.8, 2.25, len, mid.x, DECK_Y - 1.98, mid.z, 0, segYaw, 0));
          steelParts.push(box(this.scene, `m11_jl_railL_${i}`, 0.09, 0.08, len, mid.x - rx * (DECK_W * 0.5 - 0.29), DECK_Y + 1.38, mid.z - rz * (DECK_W * 0.5 - 0.29), 0, segYaw, 0));
          steelParts.push(box(this.scene, `m11_jl_railR_${i}`, 0.09, 0.08, len, mid.x + rx * (DECK_W * 0.5 - 0.29), DECK_Y + 1.38, mid.z + rz * (DECK_W * 0.5 - 0.29), 0, segYaw, 0));
        }
        if (i % 2 === 0 || i >= SEG_COUNT) {
          markParts.push(vtx(box(this.scene, `m11_jl_cl_${i}`, 0.16, 0.016, len * 0.52, mid.x, DECK_Y + 0.232, mid.z, 0, segYaw, 0), "#9E7F24"));
        }
      }

      // Tapered elliptical concrete bridge piers grounded on the coastal beach/cobble slope every 45 m!
      for (let s = 22.5; s <= ARC_LEN - 20; s += 45.0) {
        const p = curvePoint(s);
        const pNext = curvePoint(Math.min(ARC_LEN, s + 2.0));
        const pYaw = Math.atan2(pNext.x - p.x, pNext.z - p.z);
        // M13.5b F1: Sub-deck expansion joint bearing plate tucked beneath continuous asphalt wearing course (eliminates dark S10 road seam!)
        steelParts.push(box(this.scene, `m11_jl_joint_${s}`, DECK_W - 1.24, 0.04, 0.30, p.x, DECK_Y + 0.14, p.z, 0, pYaw, 0));
        pierParts.push(box(this.scene, `m11_jl_cap_${s}`, 8.6, 1.35, 3.0, p.x, DECK_Y - 3.65, p.z, 0, pYaw, 0));
        const col = MeshBuilder.CreateCylinder(
          `m11_jl_pier_${s}`,
          { diameterTop: 2.85, diameterBottom: 3.95, height: 11.4, tessellation: 14 },
          this.scene,
        );
        col.scaling.set(1.38, 1.0, 0.72);
        col.position.set(p.x, DECK_Y - 9.3, p.z);
        col.rotation.y = pYaw;
        pierParts.push(col);
        const foot = MeshBuilder.CreateCylinder(
          `m11_jl_foot_${s}`,
          { diameter: 6.4, height: 2.8, tessellation: 12 },
          this.scene,
        );
        foot.scaling.set(1.25, 1.0, 0.85);
        foot.position.set(p.x, -0.5, p.z);
        foot.rotation.y = pYaw;
        pierParts.push(foot);
      }

      mergePbrParts(asphaltParts, "m11_jl_asphaltDeck", pbr.get("pbrV2_asphaltApron"), node, 6.0, this.scene, false, true);
      mergePbrParts(concParts, "m11_jl_boxGirder", pbr.get("pbrV2_concreteWall"), node, 5.2, this.scene, true, true);
      mergePbrParts(pierParts, "m11_jl_piers", pbr.get("pbrV2_concretePier"), node, 4.4, this.scene, true, true);
      mergePbrParts(steelParts, "m11_jl_jointsAndRails", pbr.get("pbrV2_weatheredSteel"), node, 2.2, this.scene, true, true);
      // M12.7b (+0m): use live PBR vertexPaint singleton instead of StandardMaterial so parapet-shadowed edge lines stay neutral shaded off-white rather than turning neon sky-blue.
      mergeParts(markParts, "m11_jl_laneMarks", pbr.get("pbrV2_vertexPaint"), node, { receiveShadows: true, castShadows: false });

      // Smooth sloped coastal cobble beach descending gently into Pacific waves under the viaduct piers!
      const beach = MeshBuilder.CreateGround("m11_jl_beachSlope", { width: 92.0, height: 340.0, subdivisions: 12 }, this.scene);
      {
        const pos = beach.getVerticesData("position")!;
        for (let i = 0; i < pos.length; i += 3) {
          const lx = pos[i]!;
          const lz = pos[i + 2]!;
          const t = Math.max(0, Math.min(1, (-lx + 18) / 64));
          const wave = Math.sin(lz * 0.04) * 0.25;
          pos[i + 1] = -1.6 + t * 5.2 + wave;
        }
        beach.updateVerticesData("position", pos);
        beach.createNormals(false);
        beach.position.set(-22.0, 0.0, 0.0);
      }
      const cobbleMesh = mergePbrParts([beach], "m11_jl_cobbleBeach", pbr.get("pbrV2_gravelShoulder"), node, 9.0, this.scene, false, true);
      paintSlopeVariation(cobbleMesh, "#5A6058", 0.9);

      // Gentle rolling green coastal hillside on landward (-X) side (zero flat boxy walls!)
      const hill = MeshBuilder.CreateGround("m11_jl_hillSlope", { width: 120.0, height: 420.0, subdivisions: 12 }, this.scene);
      const hillHeightAt = (wxLocal: number, wzLocal: number) => {
        const dx = wxLocal - (-98.0);
        const t = Math.max(0, Math.min(1, (-dx + 60.0) / 110.0)); // 0 at x=-38 -> 1 at x=-148
        const ridge = Math.sin(wzLocal * 0.021 + 0.5) * 4.5 + Math.cos(wzLocal * 0.039) * 2.2;
        return -0.8 + Math.pow(t, 1.35) * (36.0 + ridge);
      };
      {
        const pos = hill.getVerticesData("position")!;
        for (let i = 0; i < pos.length; i += 3) {
          const wxLocal = pos[i]! - 98.0;
          const wzLocal = pos[i + 2]!;
          pos[i + 1] = hillHeightAt(wxLocal, wzLocal);
        }
        hill.updateVerticesData("position", pos);
        hill.createNormals(false);
        hill.position.set(-98.0, 0.0, 0.0);
      }
      const mtn = mergePbrParts([hill], "m11_jl_coastalMountain", pbr.get("pbrV2_grassSlope"), node, 14.0, this.scene, true, true);
      paintSlopeVariation(mtn, "#80A054", 0.3);

      // Organically undulating headland rises beneath the final deck, cleanly depressed below the viaduct road corridor
      // so ZERO green grass ever bulges over the left concrete parapet or onto the asphalt lane in S1/S3/S10 (M13.5b F1)!
      const headlandHeightAt = (x: number, z: number): number => {
        const transverse = Math.exp(-Math.pow((x + 38.0) / 74.0, 2));
        const longitudinal = Math.exp(-Math.pow((z - 125.0) / 118.0, 2));
        const eastFade = smooth01(0, 28, 23 - x);
        const farFade = smooth01(0, 38, 220 - z);
        const nearFade = smooth01(0, 28, z - 10);
        const shelf = -1.2 + 13.0 * transverse * longitudinal * eastFade * farFade * nearFade
          + Math.sin(x * 0.11 + z * 0.035) * 0.65 * transverse * farFade;
        const rawH = Math.max(hillHeightAt(x, z), shelf);
        // Depress terrain cleanly beneath viaduct deck & left parapet corridor (dist < DECK_W*0.5 + 3.2m)!
        const sApprox = Math.max(0, Math.min(totalArc, z + ARC_LEN * 0.5));
        const rp = curvePoint(sApprox);
        const distToRoad = Math.hypot(x - rp.x, z - rp.z);
        const roadClearance = DECK_W * 0.5 + 2.6;
        if (distToRoad < roadClearance + 5.5) {
          const blend = smooth01(roadClearance, roadClearance + 5.5, distToRoad);
          const safeDeckUnderY = DECK_Y - 0.95;
          return Math.min(rawH, safeDeckUnderY + (rawH - safeDeckUnderY) * blend);
        }
        return rawH;
      };
      const headland = MeshBuilder.CreateGround("m11_jl_headlandTerrain", { width: 185, height: 210, subdivisions: 32 }, this.scene);
      {
        const pos = headland.getVerticesData("position")!;
        for (let i = 0; i < pos.length; i += 3) {
          const x = pos[i]! - 55.0;
          const z = pos[i + 2]! + 115.0;
          pos[i + 1] = headlandHeightAt(x, z);
        }
        headland.updateVerticesData("position", pos);
        headland.createNormals(false);
        headland.position.set(-55.0, 0, 115.0);
      }
      const headlandMesh = mergePbrParts([headland], "m11_jl_coastalHeadland", pbr.get("pbrV2_grassSlope"), node, 11.0, this.scene, true, true);
      paintSlopeVariation(headlandMesh, "#78934F", 1.7);
      // M13.5 P0-C.1 & P0-C.3:
      // 1. Replace the bare flat grey-striped triangular apron at z < 60 with organic grassy coastal embankment
      //    (no hard horizontal beam cutting across a ruled-stripe apron at S10 15%,87%!)
      // 2. Add a wide 7.0 m dark wet basalt-gravel shoreline apron + continuous white surf-foam rim + smooth-shaded
      //    rounded weathered dark basalt coastal boulders deeply sunk into gravel along east bluff waterline (S10 79%,75%)!
      const shelfL: Vector3[] = [];
      const shelfR: Vector3[] = [];
      const foamIn: Vector3[] = [];
      const foamOut: Vector3[] = [];
      const ripParts: Mesh[] = [];
      for (let ri = 0; ri < 18; ri++) {
        const rz = 40 + ri * 7.0;
        const rx = 23.0 - ri * 0.68 + Math.sin(ri * 1.2) * 1.2;
        // M15 S2 Carbon: lower shoreline gravel/surf-foam berm spline ~0.18 m below the riprap rock crests
        shelfL.push(new Vector3(rx - 4.4, 1.37, rz));
        shelfR.push(new Vector3(rx + 3.4, -1.13, rz));
        foamIn.push(new Vector3(rx + 0.8, -0.62, rz));
        foamOut.push(new Vector3(rx + 4.2, -0.66, rz));

        const radBase = 2.1 + (ri % 3) * 0.72;
        // M15 S2 Carbon: bevel/subdivide flat-topped coastal riprap rock clusters (subdiv 4 + rounded crown bevel profile)
        const bld = MeshBuilder.CreateIcoSphere(`m11_jl_rip_${ri}`, { radius: radBase, subdivisions: 4, flat: false }, this.scene);
        const pos = bld.getVerticesData("position");
        if (pos) {
          for (let vi = 0; vi < pos.length; vi += 3) {
            const px = pos[vi]!, py = pos[vi + 1]!, pz = pos[vi + 2]!;
            const n = 0.84 + 0.22 * Math.sin(px * 1.4 + ri * 1.1) * Math.cos(pz * 1.3 - py * 0.9);
            const rho = Math.min(1, Math.hypot(px, pz) / (radBase * 1.42));
            const crownBevel = 1.0 - 0.24 * Math.pow(Math.max(0, (rho - 0.40) / 0.60), 1.5);
            pos[vi] = px * n * 1.38;
            pos[vi + 1] = py * n * 0.48 * crownBevel + (py >= 0 ? 1 : -1) * (1.0 - crownBevel) * 0.10;
            pos[vi + 2] = pz * n * 1.22;
          }
          bld.updateVerticesData("position", pos);
          bld.createNormals(false);
        }
        // Sink boulders deeply (-0.52 m) into the dark wet basalt-gravel shoreline apron!
        bld.position.set(rx - 0.6 + (ri % 2) * 0.9, -0.18 + (ri % 3) * 0.16, rz);
        bld.rotation.set((ri % 3 - 1) * 0.10, ri * 1.1, (ri % 2 - 0.5) * 0.10);
        ripParts.push(bld);
        // Secondary submerged tidal cobble rock nestled along surf line
        const sub = MeshBuilder.CreateIcoSphere(`m11_jl_ripSub_${ri}`, { radius: radBase * 0.58, subdivisions: 3, flat: false }, this.scene);
        sub.scaling.set(1.25, 0.46, 1.10);
        sub.position.set(rx + 1.25 - (ri % 2) * 0.45, -0.42, rz + 2.8);
        sub.rotation.set(0.12, ri * 2.1, -0.08);
        ripParts.push(sub);
      }
      const gravelShelf = MeshBuilder.CreateRibbon("m11_jl_wetGravelShelf", { pathArray: [shelfL, shelfR], sideOrientation: Mesh.DOUBLESIDE }, this.scene);
      const shelfMerged = mergePbrParts([gravelShelf], "m11_jl_shorelineGravelShelf", pbr.get("pbrV2_gravelShoulder"), node, 4.5, this.scene, false, true);
      setUniformVertexColor(shelfMerged, "#34393E");
      const surfFoam = MeshBuilder.CreateRibbon("m11_jl_surfFoamRim", { pathArray: [foamIn, foamOut], sideOrientation: Mesh.DOUBLESIDE }, this.scene);
      vtx(surfFoam, "#DCECF2");
      mergeParts([surfFoam], "m11_jl_shorelineSurfFoam", pbr.get("pbrV2_vertexPaint"), node, { receiveShadows: false, castShadows: false });
      const ripMerged = mergePbrParts(ripParts, "m11_jl_shorelineRiprap", pbr.get("pbrV2_rockCliff"), node, 4.5, this.scene, true, true);
      setUniformVertexColor(ripMerged, "#383E43");
      const endP = curvePoint(ARC_LEN);
      const endNext = curvePoint(ARC_LEN + 2);
      const endYaw = Math.atan2(endNext.x - endP.x, endNext.z - endP.z);
      const abutment = box(this.scene, "m11_jl_headlandAbutment", 15.4, 11.4, 5.6, endP.x, 5.50, endP.z + 1.8, 0, endYaw, 0);
      mergePbrParts([abutment], "m11_jl_buriedHeadlandAbutment", pbr.get("pbrV2_concreteWall"), node, 4.6, this.scene, true, true);

      // Coastal warning sign along deck entry
      const entryP = curvePoint(54);
      this.makeSign("m11_jl_signWind", "jinlun_wind", 6.8, 1.88, node, entryP.x + 2.0, DECK_Y + 4.4, entryP.z, Math.PI * 0.14);

      // Palms rooted solidly along cobble beach / vegetated verge; banyans pulled safely inland off viaduct parapet!
      const beachYAt = (x: number) => -1.6 + Math.max(0, Math.min(1, (-(x + 22) + 18) / 64)) * 5.2;
      const jlPalms: readonly [number, number, number, number][] = [
        [-28, -72, 0.5, 1.30], [-26, -36, 2.2, 1.25], [-34, 4, 4.1, 1.35],
        [-38, 42, 1.4, 1.22], [-42, 84, 3.1, 1.30],
      ];
      jlPalms.forEach(([px, pz, ry, sc], idx) => {
        const py = pz >= 40 ? headlandHeightAt(px, pz) - 0.35 : beachYAt(px) - 0.35;
        this.mountArch(`m11_jl_palm_${idx}`, "assets/models-v2/foliage_coconut_palm.glb", node, [px, py, pz], [0, ry, 0], [sc, sc * 1.04, sc]);
      });
      // Exactly 24 staggered coastal trees: 16 direct banyans + 5 beach palms + 3 bamboo clumps.
      // Pull [-20, 138] -> [-25.5, 138] so zero banyan trunk hugs the viaduct parapet edge!
      const jlBanyans: readonly [number, number, number, number][] = [
        [-48, -128, 0.7, 1.55], [-62, -92, 2.1, 1.75], [-54, -58, 0.7, 1.65],
        [-74, -36, 3.3, 1.85], [-64, -10, 2.5, 1.75], [-88, 8, 4.8, 1.95],
        [-60, 36, 4.2, 1.70], [-94, 48, 1.2, 1.90], [-68, 82, 1.6, 1.65],
        [-106, 94, 5.1, 2.00], [-82, 122, 2.8, 1.85], [-50, 108, 0.4, 1.60],
        [-25.5, 138, 3.8, 1.80], [-38, 158, 1.9, 1.90], [-72, 166, 4.4, 1.85],
        [-112, -72, 5.6, 2.05],
      ];
      jlBanyans.forEach(([bx, bz, ry, sc], idx) => {
        this.mountArch(
          `m11_jl_banyan_${idx}`,
          "assets/models-v2/foliage_banyan.glb",
          node,
          [bx, headlandHeightAt(bx, bz) - 0.65, bz],
          [0, ry, 0],
          [sc, sc * 0.94, sc],
        );
      });
      const jlBamboo: readonly [number, number, number][] = [[-52, -112, 0.8], [-72, 28, 2.7], [-42, 142, 4.1]];
      jlBamboo.forEach(([bx, bz, ry], idx) => {
        this.mountArch(`m11_jl_bamboo_${idx}`, "assets/models-v2/foliage_bamboo_clump.glb", node, [bx, headlandHeightAt(bx, bz) - 0.25, bz], [0, ry, 0], [1.45, 1.30, 1.45]);
      });

      // Unified seamless dual-normal Fresnel Pacific water (`worldY = 1.09`)
      this.jinlunWater = HarborWaterV2.forScene(this.scene).createPlane("m11_jl_pacificWater", node, -1200, 1200, -1200, 1200, 1.09 - baseY);

      enableReceiveShadowsV2(node);
      anc = { zoneId: "jinlun_viaduct", node, x: wx, y: baseY, z: wz, yaw };
      this.anchors.set("jinlun_viaduct", anc);
    }
    anc.node.position.set(wx, baseY, wz);
    anc.node.rotation.set(0, yaw, 0);
    return anc;
  }

  /**
   * Zone 3: `dawu` — 大武漁港冷鏈點 + 220V 岸電樁 + live cable + ferry + slope tetrapods.
   */
  stageDawuHarborZone(_world: World): M11ZoneAnchor {
    const wx = 1360;
    const wz = -5680;
    const baseY = 1.8;
    const yaw = 0;
    let anc = this.anchors.get("dawu");
    if (!anc) {
      const node = new TransformNode("m11_zone_dawu", this.scene);
      node.parent = this.root;
      const pbr = this.pbr;
      const solidMat = getWorldSolidVertexMat(this.scene, false);
      const emisMat = getSharedVertexColorPropMat(this.scene);

      const pier = box(this.scene, "m11_dw_pier", 28, 0.30, 36, 0, 0.01, 0);
      mergePbrParts([pier], "m11_dw_pierDeck", pbr.get("pbrV2_concretePier"), node, 5.0, this.scene, false, true);

      const skirt = box(this.scene, "m11_dw_skirt", 28.6, 3.0, 36.6, 0, -1.62, 0);
      const bw = box(this.scene, "m11_dw_breakwater", 4.8, 2.8, 118.0, 48.0, -0.35, 16.0);
      const bwCap = box(this.scene, "m11_dw_bwCap", 5.6, 0.45, 118.4, 48.0, 1.25, 16.0);
      const beaconBase = MeshBuilder.CreateCylinder("m11_dw_bBase", { diameter: 1.65, height: 4.8, tessellation: 12 }, this.scene);
      beaconBase.position.set(48.0, 2.5, -18.0);
      mergePbrParts([skirt, bw, bwCap, beaconBase], "m11_dw_seawall", pbr.get("pbrV2_concreteWall"), node, 4.8, this.scene, true, true);

      const tidalBands = [
        vtx(box(this.scene, "m11_dw_tidalE", 0.14, 0.68, 36.7, 14.34, -0.48, 0), "#293E39"),
        vtx(box(this.scene, "m11_dw_tidalW", 0.14, 0.68, 36.7, -14.34, -0.48, 0), "#293E39"),
        vtx(box(this.scene, "m11_dw_tidalS", 28.7, 0.68, 0.14, 0, -0.48, -18.34), "#293E39"),
        vtx(box(this.scene, "m11_dw_tidalN", 28.7, 0.68, 0.14, 0, -0.48, 18.34), "#293E39"),
      ];
      mergePbrParts(tidalBands, "m11_dw_tidalWaterline", pbr.get("pbrV2_concreteWall"), node, 3.0, this.scene, false, true);

      buildCurbRing(this.scene, "m11_dw_curbRing", node, -14, 14, -18, 18, 0.16, { sides: { e: false } });
      this.placeApronWearDecals("m11_dw", node, 0.16, [
        { x: 4.0, z: -2.0, w: 5.0, d: 3.2, rotY: -0.15 },
        { x: 8.0, z: 5.2, w: 1.2, d: 0.95, drain: true },
        { x: -1.2, z: -8.0, w: 1.2, d: 0.95, drain: true },
      ]);

      // Armour-rock rubble slopes DOWN the seaward (+X) face to the tidal toe, never onto the pier cap.
      const mound = box(this.scene, "m11_dw_rubbleMound", 6.4, 1.1, 118.0, 43.8, -0.76, 16.0, 0, 0, -0.24);
      const rubble = mergePbrParts([mound], "m11_dw_rubble", pbr.get("pbrV2_rockCliff"), node, 3.2, this.scene, false, true);
      setUniformVertexColor(rubble, "#7E8580");

      const accentParts: Mesh[] = [];
      // Flush yellow quay beam on the actual x=14 m deck edge (the GLB bullrail sits slightly inset).
      accentParts.push(vtx(box(this.scene, "m11_dw_quayEdgeBeam", 0.24, 0.16, 36.0, 14.0, 0.24, 0), "#E7BD28"));
      const bTop = vtx(MeshBuilder.CreateCylinder("m11_dw_bTop", { diameter: 1.78, height: 1.5, tessellation: 12 }, this.scene), "#16A34A");
      bTop.position.set(48.0, 5.4, -18.0);
      accentParts.push(bTop);
      let seed = 8821;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (let ti = 0; ti < 18; ti++) {
        const upper = ti % 2 === 0;
        const tz = -16 + ti * 3.4 + (rnd() - 0.5) * 1.0;
        const tx = upper ? 44.15 + rnd() * 0.45 : 42.55 + rnd() * 0.65;
        const ty = upper ? -0.48 + rnd() * 0.14 : -0.88 + rnd() * 0.12;
        this.addTetrapodParts(accentParts, tx, ty, tz, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.9, (rnd() - 0.5) * 0.9, 1.25 + rnd() * 0.28);
      }
      mergeParts(accentParts, "m11_dw_tetrapods", solidMat, node, { receiveShadows: true, castShadows: true, scene: this.scene });

      this.mountArch("m11_dw_pierGlb", "assets/models-v2/fugang_coldchain_pier.glb", node, [0, 0, 0], [0, Math.PI, 0]);
      this.mountArch("m11_dw_depotGlb", "assets/models-v2/carrier_depot_bay.glb", node, [-7.2, 0.16, 10.2], [0, Math.PI * 0.5, 0]);
      this.mountArch("m11_dw_ferryGlb", "assets/models-v2/fugang_island_ferry.glb", node, [17.95, -0.71, 1.5], [0, Math.PI, 0]);
      // Dark hull-contact AO complements the ferry GLB's baked hull-hugging frothy foam collar.
      placeContactAoQuadV2(this.scene, { name: "m11_dw_ferryContactAO", width: 7.6, depth: 15.8, x: 17.95, y: -0.695, z: 1.5, parent: node });

      // 220V shore-power kiosk & glowing LED + drooping catenary cable into T2B reefer!
      const kioskParts: Mesh[] = [];
      kioskParts.push(box(this.scene, "m11_dw_kiosk", 0.9, 1.85, 0.72, 8.6, 1.08, -2.2));
      kioskParts.push(box(this.scene, "m11_dw_kioskCap", 1.12, 0.14, 0.94, 8.6, 2.06, -2.2));
      mergePbrParts(kioskParts, "m11_dw_shoreKiosk", pbr.get("pbrV2_weatheredSteel"), node, 1.6, this.scene, true, true);
      placeContactAoQuadV2(this.scene, { name: "m11_dw_shoreAO", width: 1.5, depth: 1.1, x: 8.6, y: 0.16, z: -2.2, parent: node });

      const led = vtx(box(this.scene, "m11_dw_shoreLed", 0.44, 0.22, 0.04, 8.13, 1.62, -2.2), "#22D3EE");
      led.material = emisMat;
      led.parent = node;

      this.shoreCablePath = Array.from({ length: 9 }, (_, i) => new Vector3(8.12 - i * 0.4, 1.08 - i * 0.02, -2.2));
      this.shoreCable = MeshBuilder.CreateTube(
        "m11_dw_shoreCable",
        { path: this.shoreCablePath, radius: 0.024, tessellation: 8, updatable: true, cap: Mesh.CAP_ALL },
        this.scene,
      );
      vtx(this.shoreCable, "#111827");
      this.shoreCable.material = solidMat;
      this.shoreCable.parent = node;
      this.shoreCable.isPickable = false;
      this.shoreCable.receiveShadows = true;

      // Cleanly shifted FORWARD/HIGHER so zero gantry truss cuts across 台灣海鷗通 characters!
      this.makeSign("m11_dw_signDepot", "dawu_seagull", 8.2, 2.28, node, 1.2, 7.65, -2.15, 0);
      this.makeSign("m11_dw_signShore", "dawu_shorepower", 2.9, 0.80, node, 8.6, 2.66, -2.2, 0);

      this.dawuWater = HarborWaterV2.forScene(this.scene).createPlane("m11_dw_harborWater", node, -1200, 1200, -1200, 1200, 1.09 - baseY);

      enableReceiveShadowsV2(node);
      anc = { zoneId: "dawu", node, x: wx, y: baseY, z: wz, yaw };
      this.anchors.set("dawu", anc);
    }
    anc.node.position.set(wx, baseY, wz);
    anc.node.rotation.set(0, yaw, 0);
    return anc;
  }

  /**
   * Zone 4: `caopu_tunnel_north` & `caopu_tunnel` — 草埔森永隧道 (4,617 m, 70 km/h, 請開頭燈).
   */
  stageCaopuTunnelZone(world: World): M11ZoneAnchor {
    // High mountain saddle south-west of Taitung Valley (`CORRIDOR_GRID` inland zone, zero ocean!)
    const wx = -2080;
    const wz = -4920;
    // Sample max terrain height across portal & bore footprint so ZERO hillside ever pokes inside the vaulted bore!
    let maxH = -Infinity;
    for (let dx = -16; dx <= 16; dx += 16) {
      for (let dz = -40; dz <= 100; dz += 20) {
        const h = world.terrainField.sampleGridHeight(wx + dx, wz + dz, CORRIDOR_GRID.xMin, CORRIDOR_GRID.zMin, CORRIDOR_GRID.cellM);
        if (Number.isFinite(h) && h > maxH) maxH = h;
      }
    }
    const baseY = Math.max(48.0, Math.min(220.0, (Number.isFinite(maxH) ? maxH : 165.0) + 4.5));
    const yaw = Math.PI; // Zone +Z faces world -Z (approach road from world -Z into tunnel bore toward world +Z!)
    let anc = this.anchors.get("caopu_tunnel");
    if (!anc) {
      const node = new TransformNode("m11_zone_caopu_tunnel", this.scene);
      node.parent = this.root;
      const pbr = this.pbr;
      const solidMat = getWorldSolidVertexMat(this.scene, false);
      const emisMat = getSharedVertexColorPropMat(this.scene);

      // 1. Approach asphalt roadway (from z=+68 down to portal z=0 and straight inside bore z=-96!)
      const road = box(this.scene, "m11_cp_road", 12.8, 0.42, 168.0, 0, -0.05, -14.0);
      mergePbrParts([road], "m11_cp_roadDeck", pbr.get("pbrV2_asphaltApron"), node, 5.5, this.scene, false, true);

      // Raised solid mountain embankment foundation beneath approach & bore (seals cleanly to terrain!)
      const pad = box(this.scene, "m11_cp_pad", 52.0, 14.0, 176.0, 0, -7.25, -14.0);
      mergePbrParts([pad], "m11_cp_gravelPad", pbr.get("pbrV2_gravelShoulder"), node, 6.0, this.scene, false, true);

      // Beveled concrete raised sidewalks / inspection curbs + lane markings
      const curbParts: Mesh[] = [];
      curbParts.push(box(this.scene, "m11_cp_cwL", 1.35, 0.42, 168.0, -5.85, 0.28, -14.0));
      curbParts.push(box(this.scene, "m11_cp_cwR", 1.35, 0.42, 168.0, 5.85, 0.28, -14.0));
      mergePbrParts(curbParts, "m11_cp_curbs", pbr.get("pbrV2_concretePier"), node, 4.0, this.scene, true, true);

      const markParts: Mesh[] = [];
      for (let mz = -88; mz <= 62; mz += 7.5) {
        markParts.push(vtx(box(this.scene, `m11_cp_cl_${mz}`, 0.16, 0.03, 3.6, 0, 0.175, mz), "#FACC15"));
      }
      markParts.push(vtx(box(this.scene, "m11_cp_el", 0.14, 0.03, 164.0, -4.65, 0.175, -14.0), "#F8FAFC"));
      markParts.push(vtx(box(this.scene, "m11_cp_er", 0.14, 0.03, 164.0, 4.65, 0.175, -14.0), "#F8FAFC"));
      mergeParts(markParts, "m11_cp_laneMarks", solidMat, node, { receiveShadows: true, castShadows: false });

      // 2. Sculpted beveled concrete portal hood + stepped wingwalls + vaulted tunnel barrel (0..-96 m)
      const portalParts: Mesh[] = [];
      portalParts.push(box(this.scene, "m11_cp_wwL1", 1.6, 8.2, 14.0, -7.8, 3.9, 6.2, 0, -0.22, 0));
      portalParts.push(box(this.scene, "m11_cp_wwL2", 1.6, 5.2, 12.0, -10.8, 2.4, 17.6, 0, -0.34, 0));
      portalParts.push(box(this.scene, "m11_cp_wwR1", 1.6, 8.2, 14.0, 7.8, 3.9, 6.2, 0, 0.22, 0));
      portalParts.push(box(this.scene, "m11_cp_wwR2", 1.6, 5.2, 12.0, 10.8, 2.4, 17.6, 0, 0.34, 0));
      portalParts.push(box(this.scene, "m11_cp_headTop", 19.6, 3.8, 3.6, 0, 9.2, 0.8));
      portalParts.push(box(this.scene, "m11_cp_headL", 3.2, 8.8, 3.6, -8.2, 4.2, 0.8));
      portalParts.push(box(this.scene, "m11_cp_headR", 3.2, 8.8, 3.6, 8.2, 4.2, 0.8));
      portalParts.push(box(this.scene, "m11_cp_hood", 16.4, 1.15, 7.8, 0, 7.75, 3.4, -0.10, 0, 0));
      const BORE_LEN = 96.0;
      const ARCH_R = 6.95;
      const ARCH_CY = 1.6;
      const ARCH_SEGS = 10;
      for (let i = 0; i <= ARCH_SEGS; i++) {
        const a = (i / ARCH_SEGS) * Math.PI;
        const ax = Math.cos(a) * ARCH_R;
        const ay = ARCH_CY + Math.sin(a) * (ARCH_R * 0.86);
        const tangentAngle = a - Math.PI * 0.5;
        portalParts.push(box(this.scene, `m11_cp_arch_${i}`, 2.45, 0.65, BORE_LEN, ax, ay, -BORE_LEN * 0.5, 0, 0, tangentAngle));
      }
      portalParts.push(box(this.scene, "m11_cp_bwL", 0.75, 6.0, BORE_LEN, -6.9, 2.8, -BORE_LEN * 0.5));
      portalParts.push(box(this.scene, "m11_cp_bwR", 0.75, 6.0, BORE_LEN, 6.9, 2.8, -BORE_LEN * 0.5));
      mergePbrParts(portalParts, "m11_cp_portalAndBarrel", pbr.get("pbrV2_concreteWall"), node, 4.8, this.scene, true, true);

      // Solid dark inner end bulkhead so zero sky leaks through the far bore
      const endCap = vtx(box(this.scene, "m11_cp_endCap", 14.5, 9.5, 0.6, 0, 3.8, -BORE_LEN + 0.6), "#080B10");
      mergeParts([endCap], "m11_cp_boreBack", solidMat, node, { receiveShadows: false, castShadows: false });

      // 3. Overhead steel portal gantry + twin-row longitudinal jet-fans inside bore!
      const steelParts: Mesh[] = [];
      steelParts.push(box(this.scene, "m11_cp_gColL", 0.42, 7.6, 0.42, -7.2, 3.8, 18.5));
      steelParts.push(box(this.scene, "m11_cp_gColR", 0.42, 7.6, 0.42, 7.2, 3.8, 18.5));
      steelParts.push(box(this.scene, "m11_cp_gBeamTop", 15.2, 0.48, 0.48, 0, 7.35, 18.5));
      steelParts.push(box(this.scene, "m11_cp_gBeamBot", 15.2, 0.32, 0.32, 0, 6.05, 18.5));
      for (const fz of [-10, -28, -46, -64, -82]) {
        for (const fx of [-2.35, 2.35]) {
          const fan = MeshBuilder.CreateCylinder(`m11_cp_jf_${fz}_${fx}`, { diameter: 1.08, height: 2.8, tessellation: 12 }, this.scene);
          fan.rotation.x = Math.PI * 0.5;
          fan.position.set(fx, 6.18, fz);
          steelParts.push(fan);
          steelParts.push(box(this.scene, `m11_cp_jfh_${fz}_${fx}`, 0.14, 1.05, 0.18, fx, 6.95, fz));
        }
      }
      mergePbrParts(steelParts, "m11_cp_gantryAndFans", pbr.get("pbrV2_weatheredSteel"), node, 2.4, this.scene, true, true);

      // 4. Rhythmic linear LED luminaire strips (`pbrV2_vertexEmissive`, 0 dynamic lights!) + amber delineators
      const ledParts: Mesh[] = [];
      for (let lz = -4; lz >= -90; lz -= 8.0) {
        ledParts.push(vtx(box(this.scene, `m11_cp_ledL_${lz}`, 0.42, 0.14, 5.2, -3.95, 5.55, lz), "#FFFBEB"));
        ledParts.push(vtx(box(this.scene, `m11_cp_ledR_${lz}`, 0.42, 0.14, 5.2, 3.95, 5.55, lz), "#FFFBEB"));
        ledParts.push(vtx(box(this.scene, `m11_cp_mkL_${lz}`, 0.12, 0.20, 0.32, -5.18, 0.92, lz), "#FBBF24"));
        ledParts.push(vtx(box(this.scene, `m11_cp_mkR_${lz}`, 0.12, 0.20, 0.32, 5.18, 0.92, lz), "#FBBF24"));
      }
      mergeParts(ledParts, "m11_cp_ledStrips", emisMat, node, { receiveShadows: false, castShadows: false });

      // 5. Upright MOTC signage (`台9線` blue shield + `草埔森永隧道` lintel + `長度 4617 公尺` + `速限 70` + `請開頭燈`)
      this.makeSign("m11_cp_signLintel", "caopu_lintel", 8.6, 2.38, node, 0, 9.65, 2.75, Math.PI);
      this.makeSign("m11_cp_signShield", "ta9_shield", 3.6, 1.0, node, -6.2, 9.45, 2.75, Math.PI);
      this.makeSign("m11_cp_signLength", "caopu_length", 4.6, 1.28, node, 6.2, 9.45, 2.75, Math.PI);
      this.makeSign("m11_cp_signSpeed", "caopu_gantry_speed", 4.2, 1.16, node, -2.55, 6.72, 18.85, Math.PI);
      this.makeSign("m11_cp_signLights", "caopu_gantry_lights", 4.6, 1.28, node, 2.75, 6.72, 18.85, Math.PI);

      // 6. Level beveled concrete pull-off bay + clean curb seating the Anshuo relay kiosk.
      const pullOff = box(this.scene, "m11_cp_pullOffBay", 14.0, 0.32, 16.0, -16.0, 0.0, 28.0);
      mergePbrParts([pullOff], "m11_cp_pullOffConcrete", pbr.get("pbrV2_concretePier"), node, 3.8, this.scene, false, true);
      buildCurbRing(this.scene, "m11_cp_pullOffCurb", node, -23, -9, 20, 36, 0.16, { sides: { e: false } });
      this.mountArch("m11_cp_lockerGlb", "assets/models-v2/jupi_locker_bank.glb", node, [-13.0, 0.16, 26.5], [0, Math.PI * 0.65, 0]);
      placeContactAoQuadV2(this.scene, { name: "m11_cp_lockerAO", width: 5.8, depth: 6.6, x: -13.0, y: 0.16, z: 26.5, parent: node });
      this.makeSign("m11_cp_signJupi", "anshuo_jupi", 5.0, 1.38, node, -11.4, 4.15, 24.5, Math.PI);

      // 7. Continuous sculpted mountain slopes replace the old three-box cliff silhouette.
      // The surface extends beyond BOTH frame edges and stays above (never inside) the vaulted bore.
      const mountainHeightAt = (x: number, z: number): number => {
        const ax = Math.abs(x);
        const rear = 1 - smooth01(-2, 32, z);
        const flank = smooth01(7, 32, ax);
        const outer = smooth01(20, 75, ax);
        const rolls = Math.sin(x * 0.105 + z * 0.041) * 2.1 + Math.cos(z * 0.083 - x * 0.037) * 1.25;
        let h = Math.max(
          rear * (12.8 + rolls + flank * 7.5),
          flank * (1.4 + rear * 12.0 + outer * 17.0 + rolls * 0.55),
        );
        // Leave the full road/bore corridor open; feather slopes outward over 16 m instead of
        // triangulating a grass wall across the portal face.
        if (z < 5 || ax < 24) h = 0;
        h *= smooth01(24, 42, ax);
        const wingWallMask = (1 - smooth01(12, 16, ax)) * smooth01(3, 7, z) * (1 - smooth01(23, 29, z));
        h *= 1 - wingWallMask;
        const pullOffMask = (1 - smooth01(7, 12, Math.abs(x + 16))) * smooth01(16, 21, z) * (1 - smooth01(35, 42, z));
        h *= 1 - pullOffMask;
        return Math.max(-0.25, h - 0.18);
      };
      // Independent above-lintel ridge ribbon: every bore-spanning vertex stays >=11.8 m
      // (lintel top 11.1 m + 0.7 m), so no front slope can descend into the opening.
      // It shares the mountain's single merged draw/material and supports the crest trees.
      const ridgeCrownHeightAt = (x: number, z: number): number => {
        const ax = Math.abs(x);
        const depth = smooth01(0, 1, (-z - 2) / 35);
        const rolls = Math.sin(x * 0.105 + z * 0.041) * 0.55 + Math.cos(z * 0.083 - x * 0.037) * 0.35;
        // M12 polish (a): pull the outer crown flanks down ~2.5 m just behind the stepped wingwall shoulders
        // so the rear ridge silhouette closes the thin sky sliver without dipping into the portal opening.
        const flankLower = smooth01(8, 15, ax) * 2.5;
        const edgeDrop = smooth01(8, 18, ax) * 1.4 + flankLower;
        const shoulderFloor = ax <= 9 ? 11.8 : 8.6 - flankLower;
        return Math.max(shoulderFloor, 11.8 + depth * 8.0 + rolls - edgeDrop);
      };
      const scenicHeightAt = (x: number, z: number): number =>
        z < -2 && Math.abs(x) < 18 ? ridgeCrownHeightAt(x, z) : mountainHeightAt(x, z);
      const mountain = MeshBuilder.CreateGround("m11_cp_undulatingMountain", { width: 190, height: 190, subdivisions: 42 }, this.scene);
      {
        const pos = mountain.getVerticesData("position")!;
        for (let i = 0; i < pos.length; i += 3) {
          pos[i + 1] = mountainHeightAt(pos[i]!, pos[i + 2]! - 32.0);
        }
        mountain.updateVerticesData("position", pos);
        mountain.createNormals(false);
        mountain.position.set(0, 0, -32.0);
      }
      const ridgeCrown = MeshBuilder.CreateGround("m11_cp_ridgeCrown", { width: 36, height: 90, subdivisions: 12 }, this.scene);
      {
        const pos = ridgeCrown.getVerticesData("position")!;
        for (let i = 0; i < pos.length; i += 3) {
          pos[i + 1] = ridgeCrownHeightAt(pos[i]!, pos[i + 2]! - 47.0);
        }
        ridgeCrown.updateVerticesData("position", pos);
        ridgeCrown.createNormals(false);
        ridgeCrown.position.set(0, 0, -47.0);
      }
      const mountainMesh = mergePbrParts([mountain, ridgeCrown], "m11_cp_sculptedMountainSlopes", pbr.get("pbrV2_grassSlope"), node, 12.0, this.scene, true, true);
      paintSlopeVariation(mountainMesh, "#6F874C", 2.3);

      // Overlapping fractured Taroko outcrops are embedded in the slopes, never exposed as 90° boxes.
      const cpCliffs: ThinPlacement[] = [
        { position: [-25, scenicHeightAt(-25, -18) - 4.5, -18], rotationY: -0.42, scaling: [1.45, 1.55, 1.35] },
        { position: [25, scenicHeightAt(25, -18) - 4.5, -18], rotationY: 0.38, scaling: [1.40, 1.50, 1.35] },
        { position: [-37, scenicHeightAt(-37, -42) - 4.0, -42], rotationY: 0.31, scaling: [1.55, 1.60, 1.45] },
        { position: [37, scenicHeightAt(37, -42) - 4.0, -42], rotationY: -0.35, scaling: [1.55, 1.60, 1.45] },
      ];
      this.mountArchThin("m11_cp_tarokoCliffs", "assets/models-v2/taroko_cliff_face.glb", node, cpCliffs);

      // Dense multi-row forest: direct banyan mounts avoid thin-instance X-mirroring at the hero crest.
      const cpBanyans: readonly [number, number, number][] = [
        [-18, 8, 0.4], [18, 8, 2.3], [-27, 16, 1.2], [27, 16, 4.1],
        [-35, 2, 3.1], [35, 2, 0.9], [-18, -5, 2.8], [18, -5, 1.7],
        [-10, -12, 0.8], [10, -12, 4.5], [0, -8, 1.7], [-29, -25, 3.6],
        [29, -25, 2.2], [-14, -31, 5.1], [14, -31, 0.2], [0, -38, 3.9],
        [-44, -16, 1.4], [44, -16, 4.8],
      ];
      cpBanyans.forEach(([bx, bz, ry], idx) => {
        const sc = 1.22 + (idx % 4) * 0.13;
        this.mountArch(
          `m11_cp_banyan_${idx}`,
          "assets/models-v2/foliage_banyan.glb",
          node,
          [bx, scenicHeightAt(bx, bz) - 0.50, bz],
          [0, ry, 0],
          [sc, sc * 0.96, sc],
        );
      });
      const cpBamboo: ThinPlacement[] = [
        [-12, 12], [12, 12], [-20, 20], [20, 20], [-28, 7], [28, 7],
        [-23, -7], [23, -7], [-38, -28], [38, -28],
      ].map(([x, z], i) => ({ position: [x!, scenicHeightAt(x!, z!) - 0.25, z!], rotationY: i * 1.37, scaling: [1.35, 1.22 + (i % 2) * 0.15, 1.35] }));
      this.mountArchThin("m11_cp_bamboos", "assets/models-v2/foliage_bamboo_clump.glb", node, cpBamboo);
      const cpPalms: ThinPlacement[] = [
        [-22, 30], [22, 30], [-33, 22], [33, 22], [-42, 8], [42, 8],
      ].map(([x, z], i) => ({ position: [x!, scenicHeightAt(x!, z!) - 0.35, z!], rotationY: i * 1.91, scaling: [1.12, 1.20, 1.12] }));
      this.mountArchThin("m11_cp_palms", "assets/models-v2/foliage_coconut_palm.glb", node, cpPalms);

      enableReceiveShadowsV2(node);
      anc = { zoneId: "caopu_tunnel", node, x: wx, y: baseY, z: wz, yaw };
      this.anchors.set("caopu_tunnel", anc);
    }
    anc.node.position.set(wx, baseY, wz);
    anc.node.rotation.set(0, yaw, 0);
    return anc;
  }

  ensureAllZones(world: World): void {
    this.stageTaimaliZone(world);
    this.stageJinlunViaductZone(world);
    this.stageDawuHarborZone(world);
    this.stageCaopuTunnelZone(world);
  }

  stageZone(world: World, zoneId: SouthLinkZoneId): M11ZoneAnchor {
    switch (zoneId) {
      case "taimali":
        return this.stageTaimaliZone(world);
      case "jinlun_viaduct":
        return this.stageJinlunViaductZone(world);
      case "dawu":
        return this.stageDawuHarborZone(world);
      case "caopu_tunnel":
        return this.stageCaopuTunnelZone(world);
    }
  }

  /** Return the elevated apron/deck surface Y if (x, z) lies on an active M11 South-Link zone pad, else null. */
  getApronSurfaceY(x: number, z: number): number | null {
    const specs: Record<SouthLinkZoneId, { hx: number; hz: number; dy: number }> = {
      taimali: { hx: 22, hz: 24, dy: 0.16 },
      jinlun_viaduct: { hx: 48, hz: 120, dy: 11.42 },
      dawu: { hx: 16, hz: 20, dy: 0.16 },
      caopu_tunnel: { hx: 24, hz: 92, dy: 0.16 },
    };
    for (const [zid, anc] of this.anchors) {
      if (!anc.node.isEnabled()) continue;
      const dx = x - anc.x;
      const dz = z - anc.z;
      const s = specs[zid];
      if (Math.abs(dx) <= s.hx && Math.abs(dz) <= s.hz) {
        return anc.y + s.dy;
      }
    }
    return null;
  }

  setShorePowerConnected(connected: boolean): void {
    this.shorePowerConnected = connected;
  }

  setTruckRoot(root: TransformNode | null): void {
    this.truckRoot = root;
  }

  private updateShoreCable(): void {
    const cable = this.shoreCable;
    const dw = this.anchors.get("dawu");
    if (!cable || !dw) return;
    const show = this.shorePowerConnected && dw.node.isEnabled() && !!this.truckRoot;
    if (!show) {
      if (cable.isEnabled()) cable.setEnabled(false);
      return;
    }
    dw.node.computeWorldMatrix(true);
    const inv = dw.node.getWorldMatrix().clone().invert();
    const tr = this.truckRoot!;
    tr.computeWorldMatrix(true);
    const inletW = Vector3.TransformCoordinates(new Vector3(1.06, 1.18, 0.55), tr.getWorldMatrix());
    const B = Vector3.TransformCoordinates(inletW, inv);
    const A = new Vector3(8.12, 1.08, -2.2);
    const span = Vector3.Distance(A, B);
    if (span > 16) {
      if (cable.isEnabled()) cable.setEnabled(false);
      return;
    }
    const key = `${B.x.toFixed(2)},${B.y.toFixed(2)},${B.z.toFixed(2)}`;
    if (!cable.isEnabled()) cable.setEnabled(true);
    if (key === this.lastCableKey) return;
    this.lastCableKey = key;
    const k = 1.7;
    const sag = Math.min(0.85, 0.14 + span * 0.11);
    const floorY = 0.22;
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      const p = Vector3.Lerp(A, B, t);
      const c = (Math.cosh(k * (2 * t - 1)) - 1) / (Math.cosh(k) - 1);
      p.y = Math.max(floorY, p.y - sag * (1 - c));
      this.shoreCablePath[i] = p;
    }
    MeshBuilder.CreateTube("m11_dw_shoreCable", { path: this.shoreCablePath, radius: 0.024, tessellation: 8, instance: cable });
  }

  setForceVisibleZone(zoneId: SouthLinkZoneId | null): void {
    this.forceVisibleZone = zoneId;
    this.active = zoneId !== null;
    for (const [zid, anc] of this.anchors) {
      anc.node.setEnabled(zoneId === zid);
    }
  }

  hideAll(): void {
    this.forceVisibleZone = null;
    this.active = false;
    for (const anc of this.anchors.values()) {
      anc.node.setEnabled(false);
    }
  }

  step(dtSec: number, tx: number, tz: number, m11Active: boolean): void {
    const shouldCheck = m11Active || this.active || this.forceVisibleZone !== null;
    if (!shouldCheck) {
      for (const anc of this.anchors.values()) {
        if (anc.node.isEnabled()) anc.node.setEnabled(false);
      }
      return;
    }
    const r2 = SOUTH_LINK_ZONE_LOD_CULL_M * SOUTH_LINK_ZONE_LOD_CULL_M;
    for (const [zid, anc] of this.anchors) {
      const dx = tx - anc.x;
      const dz = tz - anc.z;
      const vis = this.forceVisibleZone === zid || dx * dx + dz * dz <= r2;
      if (anc.node.isEnabled() !== vis) anc.node.setEnabled(vis);
    }
    const anyWaterVis =
      Boolean(this.taimaliWater?.isEnabled(true)) ||
      Boolean(this.jinlunWater?.isEnabled(true)) ||
      Boolean(this.dawuWater?.isEnabled(true));
    if (anyWaterVis) {
      HarborWaterV2.forScene(this.scene).step(dtSec);
    }
    this.updateShoreCable();
  }

  async waitForArchGlbs(timeoutMs = 20000): Promise<{ loaded: string[]; pending: string[]; failed: [string, string][] }> {
    const t0 = Date.now();
    while (this.archPending.size > 0 && Date.now() - t0 < timeoutMs) {
      await new Promise((r) => setTimeout(r, 80));
    }
    return {
      loaded: [...this.archHandles.keys()],
      pending: [...this.archPending],
      failed: [...this.archFailed.entries()],
    };
  }

  getAudit() {
    const visibleZones: string[] = [];
    for (const [zid, anc] of this.anchors) {
      if (anc.node.isEnabled()) visibleZones.push(zid);
    }
    return {
      stagedZones: [...this.anchors.keys()],
      visibleZones,
      lodRadiusM: SOUTH_LINK_ZONE_LOD_CULL_M,
      m11MatCount: this.scene.materials.filter((m) => m.name.toLowerCase().startsWith("m11_")).length,
      m11LightCount:
        this.scene.lights.filter((l) => l.name.toLowerCase().includes("m11")).length +
        M11_NEW_DYNAMIC_LIGHT_COUNT,
      archGlbLoadedCount: this.archHandles.size,
      archGlbPendingCount: this.archPending.size,
      archGlbFailedCount: this.archFailed.size,
      shorePowerConnected: this.shorePowerConnected,
      shoreCableEnabled: Boolean(this.shoreCable?.isEnabled(true)),
      heavyCoeRigCount: 0,
      sampleZones: [...this.anchors.values()].map((a) => ({
        zoneId: a.zoneId,
        x: Math.round(a.x),
        y: Number(a.y.toFixed(2)),
        z: Math.round(a.z),
        enabled: a.node.isEnabled(),
      })),
    };
  }

  dispose(): void {
    for (const h of this.archHandles.values()) h.dispose();
    this.archHandles.clear();
    this.root.dispose(false, true);
    this.signAtlasTex?.dispose();
    this.signAtlasMat?.dispose();
  }
}
