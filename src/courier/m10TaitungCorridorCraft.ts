/**
 * M10.4 + WP20.1 Taitung Southern Extension 3D Craft (`src/courier/m10TaitungCorridorCraft.ts`).
 *
 * WP20.1 PBR & GLB Overhaul:
 *  - Re-skins all 4 southern hero zones (Guanshan, Luye Highland, Taitung 4-Carrier Gateway,
 *    Fugang Harbor) onto `PbrMaterialLibraryV2` (1024×1024 WebP albedo/normal/ORM) with
 *    world-proportional `applyWorldBoxUv()` tiling:
 *      * Weathered dark-charcoal asphalt aprons (`pbrV2_asphaltApron`)
 *      * Expansion-joint concrete pier & slab skirts (`pbrV2_concretePier`, `pbrV2_concreteWall`)
 *      * Textured building walls & corrugated roofs/shutters (`pbrV2_buildingFacade`, `pbrV2_corrugatedRoof`)
 *      * Weathered steel columns/gangways/shore-power/ferry trim (`pbrV2_weatheredSteel`)
 *      * Lush subtropical grass slopes & Carp Hill (`pbrV2_grassSlope`) & cliffs (`pbrV2_rockCliff`)
 *  - Loads beveled Blender-authored `public/assets/models-v2/jupi_locker_bank.glb` LIVE inside
 *    Chuanguang Smart Locker bay (`橘皮智取店 台東傳廣`) via `GlbAssetLibrary`.
 *  - Registers buildings, roofs, granary, canopies, ferry, pier shelter, Carp Hill & GLB locker
 *    as real-time shadow casters + receivers, with feathered contact-AO quads (`+0.008 m`).
 *  - Preserves ALL safe-parody signs (1:1 3.60:1 aspect ratio, upright front & back faces),
 *    apron elevation queries, keepout zones, 420 m LOD culling, and existing mesh names.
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
  VertexData,
  type Material,
} from "@babylonjs/core";
import type { World } from "../world";
import { CORRIDOR_GRID } from "../world/terrainField";
import {
  SOUTHERN_ZONE_LOD_RADIUS_M,
  type SouthernLandmarkZoneId,
} from "./m10/m10Types.ts";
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
import {
  buildCurbPolyline,
  buildCurbRing,
  buildSkirtPolyline,
  buildTerrainSkirtRing,
  getPaintedLineMaterial,
  zoneToWorld,
  type ZoneFrame,
} from "./v20ApronEdgeKit";
import { V20Wp3AssetsManager } from "./v20Wp3Assets.ts";

export interface M10ZoneAnchor {
  readonly zoneId: SouthernLandmarkZoneId;
  readonly node: TransformNode;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

type SignTileId =
  | "guanshan_lynx"
  | "guanshan_rice"
  | "luye_tea_kiosk"
  | "taitung_lynx"
  | "taitung_zhufeng"
  | "taitung_dongrong"
  | "taitung_seagull"
  | "taitung_jupi_locker"
  | "taitung_rail_village"
  | "fugang_pier"
  | "fugang_shorepower";

const tileRect = (col: number, rowTop: number): readonly [number, number, number, number] => {
  const u0 = col * 0.5 + 0.004;
  const u1 = (col + 1) * 0.5 - 0.004;
  const vTop = 1 - rowTop / 6 - 0.004;
  const vBot = 1 - (rowTop + 1) / 6 + 0.004;
  return [u0, u1, vBot, vTop];
};

const SIGN_UV: Readonly<Record<SignTileId, readonly [number, number, number, number]>> = {
  guanshan_lynx:        tileRect(0, 0),
  guanshan_rice:        tileRect(1, 0),
  luye_tea_kiosk:       tileRect(0, 1),
  taitung_lynx:         tileRect(1, 1),
  taitung_zhufeng:      tileRect(0, 2),
  taitung_dongrong:     tileRect(1, 2),
  taitung_seagull:      tileRect(0, 3),
  taitung_jupi_locker:  tileRect(1, 3),
  taitung_rail_village: tileRect(0, 4),
  fugang_pier:          tileRect(1, 4),
  fugang_shorepower:    tileRect(0, 5),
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

function stripeVtx(mesh: Mesh, paletteHex: readonly string[]): Mesh {
  const pos = mesh.getVerticesData("position");
  const n = mesh.getTotalVertices();
  const buf = new Float32Array(n * 4);
  const cols = paletteHex.map((h) => Color3.FromHexString(h));
  let minY = Infinity;
  let maxY = -Infinity;
  if (pos) {
    for (let i = 0; i < n; i++) {
      const y = pos[i * 3 + 1]!;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  const span = Math.max(0.01, maxY - minY);
  for (let i = 0; i < n; i++) {
    const t = pos ? (pos[i * 3 + 1]! - minY) / span : 0;
    const idx = Math.min(cols.length - 1, Math.floor(t * cols.length));
    const c = cols[idx]!;
    buf[i * 4 + 0] = c.r;
    buf[i * 4 + 1] = c.g;
    buf[i * 4 + 2] = c.b;
    buf[i * 4 + 3] = 1;
  }
  mesh.setVerticesData("color", buf);
  mesh.hasVertexAlpha = false;
  return mesh;
}

function applyUvTile(mesh: Mesh, tile: SignTileId): Mesh {
  const [u0, u1, vBot, vTop] = SIGN_UV[tile];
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

function mergeParts(
  parts: Mesh[],
  name: string,
  mat: Material,
  parent: TransformNode,
  opts?: { receiveShadows?: boolean; castShadows?: boolean; scene?: Scene },
): Mesh {
  const valid = parts.filter((p) => p.getTotalVertices() > 0);
  const m = Mesh.MergeMeshes(valid, true, true, undefined, false, false);
  if (!m) throw new Error(`m10TaitungCorridorCraft: failed to merge ${name}`);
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

/** Merge parts into a PBR mesh with world-proportional UV tiling (preserves crisp texture scale!). */
function mergePbrParts(
  parts: Mesh[],
  name: string,
  mat: PBRMaterial,
  parent: TransformNode,
  metersPerTile: number,
  scene: Scene,
  castShadows: boolean,
  receiveShadows = true,
  rotateUv90 = false,
): Mesh {
  const valid = parts.filter((p) => p.getTotalVertices() > 0);
  const m = Mesh.MergeMeshes(valid, true, true, undefined, false, false);
  if (!m) throw new Error(`m10TaitungCorridorCraft: failed to merge ${name}`);
  applyWorldBoxUv(m, metersPerTile);
  if (rotateUv90) {
    const uvs = m.getVerticesData("uv");
    if (uvs) {
      const rot = new Float32Array(uvs.length);
      for (let i = 0; i < uvs.length; i += 2) {
        rot[i] = uvs[i + 1]!;
        rot[i + 1] = uvs[i]!;
      }
      m.setVerticesData("uv", rot);
    }
  }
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

/**
 * Helper to create a clean box already UV-scaled in world meters before merge
 * (Wait: baking vertices during MergeMeshes handles transforms cleanly when applied post-merge!).
 */
function box(scene: Scene, name: string, w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): Mesh {
  const m = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene);
  m.position.set(x, y, z);
  if (rx || ry || rz) m.rotation.set(rx, ry, rz);
  return m;
}

export class M10TaitungCorridorCraft {
  readonly scene: Scene;
  readonly root: TransformNode;
  private signAtlasTex: DynamicTexture | null = null;
  private signAtlasMat: StandardMaterial | null = null;
  private readonly anchors = new Map<SouthernLandmarkZoneId, M10ZoneAnchor>();
  private forceVisibleZone: SouthernLandmarkZoneId | null = null;
  private balloonPivots: TransformNode[] = [];
  private lockerGlbHandle: GlbInstanceHandle | null = null;
  private lockerGlbLoading = false;
  private lockerGlbFailed = false;
  private legacyLockerFallbackMesh: Mesh | null = null;
  private animTime = 0;
  private active = false;
  // WP20.2 architectural `.glb` kit bookkeeping
  private readonly archHandles = new Map<string, GlbInstanceHandle>();
  private readonly archPending = new Set<string>();
  private readonly archFailed = new Map<string, string>();
  private harborWater: Mesh | null = null;
  private shoreCable: Mesh | null = null;
  private shoreCablePath: Vector3[] = [];
  private shorePowerConnected = false;
  private truckRoot: TransformNode | null = null;
  private lastCableKey = "";
  private qilouRow: { node: TransformNode; x: number; y: number; z: number; yaw: number } | null = null;
  private qilouRowForced = false;
  private gsApronEdge: [number, number][] | null = null;

  constructor(scene: Scene) {
    this.scene = scene;
    this.root = new TransformNode("m10_taitungCorridorRoot", scene);
  }

  private get pbr(): PbrMaterialLibraryV2 {
    const lib = PbrMaterialLibraryV2.forScene(this.scene);
    lib.ensureAll();
    return lib;
  }

  /** Lazily allocate the SINGLE shared M10 sign atlas material (`m10_southSignAtlasMat`). */
  ensureSignAtlasMat(): StandardMaterial {
    if (this.signAtlasMat) return this.signAtlasMat;
    const W = 1536;
    const H = 1280;
    const tex = new DynamicTexture("m10_southSignAtlasTex", { width: W, height: H }, this.scene, true);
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
      ctx.fillRect(x + 22, y + 18, cw - 44, 42);
      ctx.fillStyle = "#FFFFFF";
      ctx.font = "bold 24px 'Noto Sans TC','PingFang TC',sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(badge, x + cw / 2, y + 39, cw - 68);

      const lightBg = bg === "#F8FAFC" || bg === "#FFF7ED";
      ctx.fillStyle = lightBg ? "#0F172A" : "#FFFFFF";
      ctx.font = "bold 54px 'Noto Sans TC','PingFang TC',sans-serif";
      ctx.fillText(title, x + cw / 2, y + 114, cw - 56);

      ctx.fillStyle = lightBg ? "#334155" : "#E2E8F0";
      ctx.font = "600 26px 'Noto Sans TC','PingFang TC',sans-serif";
      ctx.fillText(sub, x + cw / 2, y + 174, cw - 56);
    };

    drawCard(0, 0, "#064E3B", "#FACC15", "LYNXHOME EXPRESS", "#10B981", "山貓宅急送 關山營業所", "關山鎮新福里順興路5之6號");
    drawCard(1, 0, "#78350F", "#FDE68A", "GUANSHAN GRANARY", "#D97706", "關山米倉・環鎮自行車道", "縱谷良米契作產銷園區");
    drawCard(0, 1, "#14532D", "#86EFAC", "DONGHUA POST · 東33線", "#16A34A", "東華郵務 鹿野高台茶農代收亭", "紅烏龍梯田茶園・熱氣球草坡");
    drawCard(1, 1, "#064E3B", "#FACC15", "LYNXHOME EXPRESS", "#10B981", "山貓宅急送 台東營業所", "台東市中山路187號");
    drawCard(0, 2, "#134E4A", "#5EEAD4", "ZHUFENG EXPRESS", "#0D9488", "竹風快運 台東營業所", "台東市中興路三段579巷101弄1號");
    drawCard(1, 2, "#7C2D12", "#FDBA74", "DONGRONG FREIGHT", "#EA580C", "東榮貨運 台東營業所", "台東市中興路四段2巷1號");
    drawCard(0, 3, "#0C4A6E", "#7DD3FC", "TAIWAN SEAGULL LINK", "#0284C7", "台灣海鷗通 台東營業所", "台東市更生路1311巷40號");
    drawCard(1, 3, "#FFF7ED", "#F97316", "JUPI SMART LOCKER", "#EA580C", "橘皮智取店 台東傳廣", "台東市傳廣路451號1樓");
    drawCard(0, 4, "#451A03", "#FBBF24", "TAITUNG RAIL VILLAGE", "#92400E", "台東鐵道藝術村", "舊台東驛月台・鯉魚山意象");
    drawCard(1, 4, "#075985", "#BAE6FD", "FUGANG HARBOR PIER", "#0284C7", "富岡漁港・綠島蘭嶼冷鏈碼頭", "富岡街297號 伽藍漁港");
    drawCard(0, 5, "#0F172A", "#38BDF8", "220V SHORE POWER", "#0369A1", "岸電預冷 220V", "冷凍 -18.0°C · 0kW 怠速隔離");
    drawCard(1, 5, "#1E293B", "#94A3B8", "SOUTH GATEWAY", "#475569", "台東南向轉運聚落", "安全仿冒品牌 · 無重型拖頭");

    tex.update(true);
    this.signAtlasTex = tex;

    const mat = new StandardMaterial("m10_southSignAtlasMat", this.scene);
    mat.diffuseTexture = tex;
    mat.emissiveTexture = tex;
    mat.emissiveColor = new Color3(0.42, 0.42, 0.42);
    mat.specularColor = new Color3(0.10, 0.10, 0.10);
    mat.maxSimultaneousLights = 4;
    this.signAtlasMat = mat;
    return mat;
  }

  private sampleAnchor(world: World, edgeId: string, frac: number, latOffset = 0) {
    const edge = world.graph.getEdge(edgeId);
    if (!edge) return null;
    const s = world.graph.sampleEdgeAtS(edge, edge.length * frac);
    const x = s.x + s.rx * latOffset;
    const z = s.z + s.rz * latOffset;
    return { x, y: s.y, z, yaw: s.yaw, rx: s.rx, rz: s.rz, fx: Math.sin(s.yaw), fz: Math.cos(s.yaw) };
  }

  private makeSign(name: string, tile: SignTileId, w: number, h: number, parent: TransformNode, x: number, y: number, z: number, rotY = 0): Mesh {
    const holder = new TransformNode(`${name}_holder`, this.scene);
    holder.position.set(x, y, z);
    holder.rotation.y = rotY;
    holder.parent = parent;
    const board = MeshBuilder.CreateBox(name, { width: w, height: h, depth: 0.14 }, this.scene);
    applyUvTile(board, tile);
    board.material = this.ensureSignAtlasMat();
    board.isPickable = false;
    board.receiveShadows = true;
    board.parent = holder;
    registerShadowCasterV2(this.scene, board);
    // WP20.5-H: Beveled dark-steel perimeter frame & rear mounting brackets (+0 extra materials!)
    const f = 0.085;
    const fd = 0.20;
    const fParts: Mesh[] = [
      box(this.scene, `${name}_ft`, w + f * 2, f, fd, 0, h * 0.5 + f * 0.5, 0),
      box(this.scene, `${name}_fb`, w + f * 2, f, fd, 0, -h * 0.5 - f * 0.5, 0),
      box(this.scene, `${name}_fl`, f, h, fd, -w * 0.5 - f * 0.5, 0, 0),
      box(this.scene, `${name}_fr`, f, h, fd, w * 0.5 + f * 0.5, 0, 0),
      // WP20.5c-2: Top-mounted steel frame brackets (ZERO front protrusion occluding `廣` or `橘皮`!)
      box(this.scene, `${name}_brL`, 0.14, 0.16, 0.22, -w * 0.32, h * 0.5 + f + 0.08, 0),
      box(this.scene, `${name}_brR`, 0.14, 0.16, 0.22, w * 0.32, h * 0.5 + f + 0.08, 0),
    ];
    mergePbrParts(fParts, `${name}_frame`, this.pbr.get("pbrV2_weatheredSteel"), holder, 1.8, this.scene, true, true);
    return board;
  }

  /** WP20.5-I: Subtle tire-turn scuff & cast-iron storm-drain wear decals (zOffset = -3, below contact AO -4!). */
  private placeApronWearDecals(prefix: string, parent: TransformNode, topY: number, spots: readonly { x: number; z: number; w: number; d: number; rotY?: number; drain?: boolean }[]): Mesh {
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
    merged.name = `${prefix}_wearDecals`;
    merged.material = mat;
    merged.parent = parent;
    merged.isPickable = false;
    merged.receiveShadows = true;
    return merged;
  }

  // -------------------------------------------------------------------------
  // WP20.2 `.glb` mounting helpers
  // -------------------------------------------------------------------------
  private mountArch(key: string, path: string, parent: TransformNode, pos: readonly [number, number, number], rotY = 0, onLoaded?: (h: GlbInstanceHandle) => void): void {
    if (this.archHandles.has(key) || this.archPending.has(key)) return;
    this.archPending.add(key);
    this.archFailed.delete(key);
    GlbAssetLibrary.forScene(this.scene)
      .instantiate(path, { namePrefix: key, parent, position: pos, rotation: [0, rotY, 0], castShadows: true, receiveShadows: true })
      .then((h) => {
        this.archPending.delete(key);
        this.archHandles.set(key, h);
        onLoaded?.(h);
      })
      .catch((err) => {
        this.archPending.delete(key);
        this.archFailed.set(key, String(err));
        console.warn(`[m10Craft] Failed to load ${path}:`, err);
      });
  }

  private mountArchThin(key: string, path: string, parent: TransformNode, placements: readonly ThinPlacement[], onLoaded?: (h: GlbInstanceHandle) => void): void {
    if (this.archHandles.has(key) || this.archPending.has(key)) return;
    this.archPending.add(key);
    this.archFailed.delete(key);
    GlbAssetLibrary.forScene(this.scene)
      .instantiateThin(path, { namePrefix: key, parent, placements, castShadows: true, receiveShadows: true })
      .then((h) => {
        this.archPending.delete(key);
        this.archHandles.set(key, h);
        onLoaded?.(h);
      })
      .catch((err) => {
        this.archPending.delete(key);
        this.archFailed.set(key, String(err));
        console.warn(`[m10Craft] Failed to load ${path}:`, err);
      });
  }

  /** Wait until every requested architectural `.glb` has mounted (verification helper). */
  async waitForArchGlbs(timeoutMs = 20000): Promise<{ loaded: string[]; pending: string[]; failed: string[] }> {
    const t0 = performance.now();
    while (performance.now() - t0 < timeoutMs && this.archPending.size > 0) {
      await new Promise((r) => setTimeout(r, 80));
    }
    return { loaded: [...this.archHandles.keys()], pending: [...this.archPending], failed: [...this.archFailed.keys()] };
  }

  /** Painted bay lines (+0.008 m on the apron top) on the shared zOffset decal material. */
  private paintedLines(name: string, parent: TransformNode, topY: number, hex: string, rects: readonly (readonly [number, number, number, number])[]): Mesh {
    const parts = rects.map(([x, z, w, d], i) => vtx(box(this.scene, `${name}_${i}`, w, 0.008, d, x, topY + 0.004, z), hex));
    const m = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
    m.name = name;
    m.material = getPaintedLineMaterial(this.scene);
    m.receiveShadows = true;
    m.isPickable = false;
    m.parent = parent;
    return m;
  }

  /** Beveled 0.15 m curb ring + 2.5 m terrain-sampled gravel skirt around a local apron rect. */
  private apronEdges(world: World, prefix: string, node: TransformNode, frame: ZoneFrame, x0: number, x1: number, z0: number, z1: number, topY: number, sides?: { n?: boolean; s?: boolean; e?: boolean; w?: boolean }): void {
    buildCurbRing(this.scene, `${prefix}_curbRing`, node, x0, x1, z0, z1, topY, { sides });
    const sample = (lx: number, lz: number): number => {
      const p = zoneToWorld(frame, lx, lz);
      return world.getGroundHeight(p.x, p.z) - frame.y;
    };
    const isGs = prefix === "m10_gs";
    buildTerrainSkirtRing(
      this.scene,
      `${prefix}_skirtRing`,
      node,
      x0 - 0.3,
      x1 + 0.3,
      z0 - 0.3,
      z1 + 0.3,
      topY - 0.01,
      sample,
      isGs ? { width: 4.0, maxY: topY + 1.05 } : undefined,
    );
  }

  /** Asynchronously load the beveled `jupi_locker_bank.glb` (shared singleton materials) into Chuanguang locker bay. */
  private mountJupiLockerGlb(parent: TransformNode): void {
    if (this.lockerGlbHandle || this.lockerGlbLoading || this.lockerGlbFailed) return;
    this.lockerGlbLoading = true;
    GlbAssetLibrary.forScene(this.scene)
      .instantiate("assets/models-v2/jupi_locker_bank.glb", {
        namePrefix: "jupiLockerV2",
        parent,
        position: [-12.5, 0.12, -9.2],
        rotation: [0, 0, 0],
        scaling: [1.0, 1.0, 1.0],
        castShadows: true,
        receiveShadows: true,
      })
      .then((handle) => {
        this.lockerGlbHandle = handle;
        this.lockerGlbLoading = false;
        if (this.legacyLockerFallbackMesh) this.legacyLockerFallbackMesh.setEnabled(false);
        placeContactAoQuadV2(this.scene, { name: "contactShadow_jupiLockerGlb", width: 8.4, depth: 3.4, x: -12.5, y: 0.16, z: -9.0, parent });
        console.info(`[m10Craft] Loaded jupi_locker_bank.glb (${handle.meshCount} meshes, ${handle.vertexCount} verts)`);
      })
      .catch((err) => {
        this.lockerGlbLoading = false;
        this.lockerGlbFailed = true;
        console.warn("[m10Craft] Failed to load jupi_locker_bank.glb (keeping fallback):", err);
      });
  }

  /** Wait until `jupi_locker_bank.glb` finishes loading (useful for verification scripts). */
  async waitForLockerGlb(timeoutMs = 15000): Promise<boolean> {
    const ttAnc = this.anchors.get("taitung_city_south_hub");
    if (ttAnc && !this.lockerGlbHandle && !this.lockerGlbLoading && !this.lockerGlbFailed) {
      this.mountJupiLockerGlb(ttAnc.node);
    }
    const t0 = performance.now();
    while (performance.now() - t0 < timeoutMs) {
      if (this.lockerGlbHandle) return true;
      if (this.lockerGlbFailed) return false;
      await new Promise((r) => setTimeout(r, 80));
    }
    return Boolean(this.lockerGlbHandle);
  }

  /** Build & position Zone 1: `關山` (beveled truss depot `.glb` + `guanshan_granary_compound.glb` + curbs/skirts). */
  stageGuanshanZone(world: World, edgeId = "e_ta9_chishang_guanshan", frac = 0.35): M10ZoneAnchor | null {
    const a = this.sampleAnchor(world, edgeId, frac, 17.5);
    if (!a) return null;
    const baseY = a.y + 0.65;
    let anc = this.anchors.get("guanshan");
    if (!anc) {
      const node = new TransformNode("m10_zone_guanshan", this.scene);
      node.parent = this.root;
      const pbr = this.pbr;
      const solidMat = getWorldSolidVertexMat(this.scene, false);
      const TOP = 0.1;

      // 1. Weathered dark-charcoal asphalt apron (pulled right edge inside hillside cut at x1=9.6 so curb shows cleanly!)
      const apron = box(this.scene, "m10_gs_apron", 25.1, 0.24, 32, -2.95, -0.02, 0);
      mergePbrParts([apron], "m10_guanshan_craft", pbr.get("pbrV2_asphaltApron"), node, 4.0, this.scene, false, true);

      // 2. Concrete foundation skirt (retaining plinth)
      const skirt = box(this.scene, "m10_gs_skirt", 25.6, 2.2, 32.5, -2.95, -1.22, 0);
      mergePbrParts([skirt], "m10_gs_concrete", pbr.get("pbrV2_concretePier"), node, 5.5, this.scene, true, true);

      // 3. WP20.5c-2: Raised 0.24 m beveled curb ring + taller 0.36 m east retaining curb closing Guanshan's right-hand boundary!
      //    Skirt clamps BELOW TOP on the rising right hillside (`maxY: TOP - 0.06`) so ZERO striped grey wedge pokes out!
      buildCurbRing(this.scene, "m10_gs_curbRing", node, -15.5, 9.6, -16, 16, TOP, { height: 0.24, width: 0.40, sides: { n: true, s: true, w: true, e: false } });
      // WP20.5d: Terrain-contour-aware east boundary. Sample where the rising hillside first exceeds the apron
      // top along the right edge; the 0.42 m retaining curb now terminates cleanly (end-capped) at that asphalt
      // corner, and a continuous mitered 0.22 m beveled curb + compacted gravel/grass skirt follows the exact
      // hillside contour down the front-right apron edge past the frame bottom (zero razor seam / wedge).
      // Sample the RENDERED terrain surface (20 m corridor grid + diagonal split, exactly like the chunk mesh)
      const gsLocalGround = (lx: number, lz: number) => {
        const p = zoneToWorld({ x: a.x, y: baseY, z: a.z, yaw: a.yaw }, lx, lz);
        return world.terrainField.sampleGridHeight(p.x, p.z, CORRIDOR_GRID.xMin, CORRIDOR_GRID.zMin, CORRIDOR_GRID.cellM) - baseY;
      };
      const contourX = (lz: number) => {
        for (let lx = 9.6; lx > -2.0; lx -= 0.1) {
          if (gsLocalGround(lx + 0.45, lz) <= TOP - 0.05) return lx;
        }
        return -2.0;
      };
      const contour: [number, number][] = [];
      for (let lz = 16; lz >= -19.0; lz -= 0.75) contour.push([Math.min(9.6, contourX(lz)), lz]);
      // smooth the contour (3-tap) so the curb reads as a deliberate engineered edge
      const cSm: [number, number][] = contour.map((c, i) => {
        const a0 = contour[Math.max(0, i - 1)]!, a2 = contour[Math.min(contour.length - 1, i + 1)]!;
        return [Math.min(9.6, (a0[0] + c[0] * 2 + a2[0]) / 4), c[1]];
      });
      let cornerIdx = cSm.findIndex((c) => c[0] < 9.45);
      if (cornerIdx < 0) cornerIdx = cSm.length - 1;
      const cornerZ = cSm[cornerIdx]![1] + 0.75;
      buildCurbPolyline(this.scene, "m10_gs_eastRetainCurb", node, [[9.6, 16.0], [9.6, cornerZ]], TOP, { height: 0.42, width: 0.48, side: -1, capStart: true, capEnd: true });
      const apronEdge: [number, number][] = [[9.6, cornerZ], ...cSm.slice(cornerIdx)];
      buildCurbPolyline(this.scene, "m10_gs_frontRightCurb", node, apronEdge, TOP, { height: 0.21, width: 0.32, side: -1, capStart: true, capEnd: true });
      buildSkirtPolyline(this.scene, "m10_gs_frontRightSkirt", node, apronEdge, TOP + 0.10, gsLocalGround, { width: 1.8, side: -1, innerOffset: 0.30, rings: 3 });
      // Retain contour samples for grounded outer-skirt shrub clusters
      this.gsApronEdge = apronEdge;
      buildTerrainSkirtRing(
        this.scene,
        "m10_gs_skirtRing",
        node,
        -15.8,
        9.9,
        -16.3,
        16.3,
        TOP - 0.02,
        (lx, lz) => {
          const p = zoneToWorld({ x: a.x, y: baseY, z: a.z, yaw: a.yaw }, lx, lz);
          const gy = world.getGroundHeight(p.x, p.z) - baseY;
          return gy > TOP ? TOP - 0.14 : gy;
        },
        { width: 2.8, maxY: TOP - 0.06 },
      );
      // WP20.5d: 12 grounded 3D shrub/fern clusters strictly OUTSIDE the 2.1 m gravel skirt on the green grass slope
      {
        const tufts: ThinPlacement[] = [];
        const edge = this.gsApronEdge ?? [];
        const edgeXAtZ = (z: number) => {
          let best = 9.6;
          let bestD = Infinity;
          for (const [ex, ez] of edge) {
            const d = Math.abs(ez - z);
            if (d < bestD) { bestD = d; best = ex; }
          }
          return best;
        };
        for (let k = 0; k < 12; k++) {
          const idx = Math.min(edge.length - 1, Math.floor(((k + 0.5) / 12) * edge.length));
          const e = edge[idx] ?? [9.6, 0];
          const ePrev = edge[Math.max(0, idx - 1)] ?? e;
          const eNext = edge[Math.min(edge.length - 1, idx + 1)] ?? e;
          let tx = eNext[0] - ePrev[0], tz = eNext[1] - ePrev[1];
          const tl = Math.hypot(tx, tz) || 1;
          tx /= tl; tz /= tl;
          // side = -1 outward normal: (-tz, +tx) points toward +X / south-east slope
          const nx = -tz, nz = tx;
          const outDist = 2.95 + ((k * 37) % 5) * 0.42;
          const lz = Math.max(-18.2, e[1] + nz * outDist);
          const lx = Math.max(edgeXAtZ(lz) + 2.85, e[0] + nx * outDist);
          const gy = gsLocalGround(lx, lz);
          tufts.push({ position: [lx, gy - 0.05, lz], rotationY: k * 1.37, scaling: [0.46 + (k % 3) * 0.08, 0.28 + (k % 4) * 0.04, 0.46 + (k % 2) * 0.1] });
        }
        this.mountArchThin("m10_gs_slopeTufts", "assets/models-v2/foliage_bamboo_clump.glb", node, tufts);
      }
      this.placeApronWearDecals("m10_gs", node, TOP, [
        { x: 1.5, z: -5.5, w: 4.8, d: 3.4, rotY: 0.25 },
        { x: -3.2, z: -8.6, w: 1.1, d: 0.9, drain: true },
        { x: 6.8, z: -9.2, w: 1.1, d: 0.9, drain: true },
      ]);

      // 4. Painted yellow bay lines (+0.008 m decal tier)
      this.paintedLines("m10_gs_bayLines", node, TOP, "#FACC15", [
        [-3.6, -4.4, 0.14, 7.4],
        [0.8, -4.4, 0.14, 7.4],
        [5.2, -4.4, 0.14, 7.4],
      ]);

      // 5. Timber arch framing the Guanshan granary / cycle-path sign
      const accentParts: Mesh[] = [];
      for (const bx of [-6.4, -10.8]) {
        accentParts.push(vtx(box(this.scene, `m10_gs_barch_${bx}`, 0.28, 3.3, 0.28, bx, 1.65, -12.4), "#78350F"));
      }
      accentParts.push(vtx(box(this.scene, "m10_gs_bbeam", 5.0, 0.42, 0.40, -8.6, 3.35, -12.4), "#92400E"));
      mergeParts(accentParts, "m10_gs_accents", solidMat, node, { receiveShadows: true, castShadows: true, scene: this.scene });

      // 6. Beveled steel-truss carrier depot (`carrier_depot_bay.glb`, emerald trim) + granary compound
      // Use direct `mountArch` for the single Guanshan depot (zero thin-instance ambiguity) and tint its fascia.
      this.mountArch("m10_gs_depotGlb", "assets/models-v2/carrier_depot_bay.glb", node, [2.0, TOP, 0.6], Math.PI, (h) => {
        for (let mi = 0; mi < h.meshes.length; mi++) {
          const m = h.meshes[mi]!;
          if (/_tint$/.test(m.name) && m instanceof Mesh) {
            const vCount = m.getTotalVertices();
            if (vCount > 0) {
              // Build an unshared Mesh copy with solid RGBA linear #065F46 COLOR_0 (glTF COLOR_0 may be VEC3/VEC4)
              // so Taitung's 4 thin-instanced depots keep pure white COLOR_0.
              const vd = VertexData.ExtractFromMesh(m);
              const tc = Color3.FromHexString("#065F46").toLinearSpace();
              const out = new Float32Array(vCount * 4);
              for (let i = 0; i < vCount; i++) {
                out[i * 4 + 0] = tc.r;
                out[i * 4 + 1] = tc.g;
                out[i * 4 + 2] = tc.b;
                out[i * 4 + 3] = 1;
              }
              vd.colors = out;
              const copy = new Mesh(`${m.name}_gsTint`, this.scene);
              vd.applyToMesh(copy, false);
              copy.parent = m.parent;
              copy.position.copyFrom(m.position);
              copy.rotation.copyFrom(m.rotation);
              copy.rotationQuaternion = m.rotationQuaternion ? m.rotationQuaternion.clone() : null;
              copy.scaling.copyFrom(m.scaling);
              copy.material = m.material;
              copy.receiveShadows = m.receiveShadows;
              copy.isPickable = false;
              m.setEnabled(false);
              h.meshes[mi] = copy;
              registerShadowCasterV2(this.scene, copy);
            }
          }
        }
      });
      this.mountArch("m10_gs_granaryGlb", "assets/models-v2/guanshan_granary_compound.glb", node, [-8.6, TOP - 0.02, 0]);

      placeContactAoQuadV2(this.scene, { name: "contactShadow_gsHall", width: 9.4, depth: 10.0, x: 2.0, y: TOP, z: 5.2, parent: node });
      placeContactAoQuadV2(this.scene, { name: "contactShadow_gsGranary", width: 8.8, depth: 11.6, x: -8.6, y: TOP, z: 4.2, parent: node });

      this.makeSign("m10_gs_signDepot", "guanshan_lynx", 7.8, 2.16, node, 2.0, TOP + 6.86, 0.6 - 2.86, 0);
      this.makeSign("m10_gs_signGranary", "guanshan_rice", 5.6, 1.56, node, -8.6, 4.35, -12.4, 0);

      anc = { zoneId: "guanshan", node, x: a.x, y: baseY, z: a.z, yaw: a.yaw };
      this.anchors.set("guanshan", anc);
    }
    anc = { ...anc, x: a.x, y: baseY, z: a.z, yaw: a.yaw };
    this.anchors.set("guanshan", anc);
    anc.node.position.set(a.x, baseY, a.z);
    anc.node.rotation.set(0, a.yaw, 0);
    return anc;
  }

  /** Build & position Zone 2: `鹿野高台` (concrete terrace, cliff skirt, PBR emerald tea slopes, 3 balloons). */
  stageLuyeHighlandZone(world: World, edgeId = "e_ta9_guanshan_taitung", frac = 0.30): M10ZoneAnchor | null {
    const a = this.sampleAnchor(world, edgeId, frac, -18.5);
    if (!a) return null;
    const baseY = a.y + 6.8;
    let anc = this.anchors.get("luye_highland");
    if (!anc) {
      const node = new TransformNode("m10_zone_luye_highland", this.scene);
      node.parent = this.root;
      const pbr = this.pbr;
      const solidMat = getWorldSolidVertexMat(this.scene, false);

      const apron = box(this.scene, "m10_ly_apron", 24, 0.28, 30, 0, -0.02, 0);
      mergePbrParts([apron], "m10_luye_craft", pbr.get("pbrV2_concretePier"), node, 5.5, this.scene, false, true);

      const skirt = box(this.scene, "m10_ly_skirt", 24.4, 9.0, 30.4, 0, -4.62, 0);
      mergePbrParts([skirt], "m10_ly_cliff", pbr.get("pbrV2_rockCliff"), node, 6.0, this.scene, true, true);

      const grassParts: Mesh[] = [];
      for (let t = 0; t < 4; t++) {
        grassParts.push(box(this.scene, `m10_ly_tea_${t}`, 24 - t * 2.4, 1.05 + t * 0.45, 3.4, -7.5 - t * 3.1, 0.48 + t * 0.46, 5.5, 0, Math.PI * 0.5, 0));
      }
      grassParts.push(box(this.scene, "m10_ly_lawn", 14.0, 0.22, 18.0, -5.0, 0.14, 1.0));
      mergePbrParts(grassParts, "m10_ly_grass", pbr.get("pbrV2_grassSlope"), node, 6.5, this.scene, true, true);

      const kiosk = box(this.scene, "m10_ly_kiosk", 6.4, 3.2, 4.8, -3.2, 1.7, 9.2);
      mergePbrParts([kiosk], "m10_ly_kioskWall", pbr.get("pbrV2_buildingFacade"), node, 4.0, this.scene, true, true);
      // WP20.2: tea-green tint now rides COLOR_0 on the shared corrugated singleton (no cloned material)
      const kRoof = vtx(box(this.scene, "m10_ly_kRoof", 7.6, 0.48, 6.0, -3.2, 3.5, 9.2), "#3E9A62");
      mergePbrParts([kRoof], "m10_ly_kioskRoof", pbr.get("pbrV2_corrugatedRoof"), node, 3.0, this.scene, true, true);

      const deck = vtx(box(this.scene, "m10_ly_deck", 10.5, 0.35, 5.5, 5.8, 0.25, 8.8), "#92400E");
      mergeParts([deck], "m10_ly_deckMesh", solidMat, node, { receiveShadows: true, castShadows: true, scene: this.scene });
      placeContactAoQuadV2(this.scene, { name: "contactShadow_lyKiosk", width: 7.4, depth: 5.8, x: -3.2, y: 0.12, z: 9.2, parent: node });

      this.makeSign("m10_ly_signKiosk", "luye_tea_kiosk", 6.8, 1.88, node, -3.2, 4.75, 6.2, 0);

      this.balloonPivots = [];
      const bSpecs: readonly { x: number; y: number; z: number; s: number; cols: readonly string[] }[] = [
        { x: -10.5, y: 12.8, z: 4.0,  s: 1.04, cols: ["#DC2626", "#FACC15", "#FFFFFF", "#EF4444", "#F59E0B"] },
        { x: -2.0,  y: 16.2, z: 12.5, s: 1.22, cols: ["#0284C7", "#38BDF8", "#FACC15", "#0EA5E9", "#FDE68A"] },
        { x: 6.2,   y: 11.8, z: 6.5,  s: 0.94, cols: ["#10B981", "#FDE047", "#F97316", "#059669", "#FEF08A"] },
      ];
      bSpecs.forEach((bs, idx) => {
        const pivot = new TransformNode(`m10_ly_balloon_${idx}`, this.scene);
        pivot.parent = node;
        pivot.position.set(bs.x, bs.y, bs.z);

        const bp: Mesh[] = [];
        const env = stripeVtx(MeshBuilder.CreateSphere(`m10_ly_env_${idx}`, { diameter: 6.0 * bs.s, segments: 12 }, this.scene), bs.cols);
        env.scaling.set(0.95, 1.18, 0.95);
        bp.push(env);
        const skirtB = vtx(MeshBuilder.CreateCylinder(`m10_ly_cone_${idx}`, { diameterTop: 3.6 * bs.s, diameterBottom: 1.5 * bs.s, height: 2.2 * bs.s, tessellation: 10 }, this.scene), bs.cols[0]!);
        skirtB.position.set(0, -3.1 * bs.s, 0);
        bp.push(skirtB);
        const basket = vtx(box(this.scene, `m10_ly_basket_${idx}`, 1.35 * bs.s, 1.15 * bs.s, 1.35 * bs.s, 0, -5.25 * bs.s, 0), "#92400E");
        bp.push(basket);
        for (const cx of [-0.55, 0.55]) {
          for (const cz of [-0.55, 0.55]) {
            const rope = vtx(MeshBuilder.CreateCylinder(`m10_ly_rope_${idx}_${cx}_${cz}`, { diameter: 0.06, height: 1.45 * bs.s, tessellation: 6 }, this.scene), "#E2E8F0");
            rope.position.set(cx * bs.s, -4.3 * bs.s, cz * bs.s);
            bp.push(rope);
          }
        }
        const tetherLen = Math.max(2.0, bs.y - 5.25 * bs.s);
        const tether = vtx(MeshBuilder.CreateCylinder(`m10_ly_tether_${idx}`, { diameter: 0.08, height: tetherLen, tessellation: 6 }, this.scene), "#E2E8F0");
        tether.position.set(0, -5.25 * bs.s - tetherLen * 0.5, 0);
        bp.push(tether);

        mergeParts(bp, `m10_luye_balloonMesh_${idx}`, solidMat, pivot, { receiveShadows: false, castShadows: true, scene: this.scene });
        this.balloonPivots.push(pivot);
      });

      anc = { zoneId: "luye_highland", node, x: a.x, y: baseY, z: a.z, yaw: a.yaw };
      this.anchors.set("luye_highland", anc);
    }
    anc = { ...anc, x: a.x, y: baseY, z: a.z, yaw: a.yaw };
    this.anchors.set("luye_highland", anc);
    anc.node.position.set(a.x, baseY, a.z);
    anc.node.rotation.set(0, a.yaw, 0);
    return anc;
  }

  /** Build & position Zone 3: `台東市南向轉運聚落` (4 thin-instanced truss depots, Carp Hill + TRA canopy, 透天厝 backdrops, locker `.glb`). */
  stageTaitungCityZone(world: World, edgeId = "e_conn_south_taitung", frac = 0.88): M10ZoneAnchor | null {
    const a = this.sampleAnchor(world, edgeId, frac, 16.0);
    if (!a) return null;
    const baseY = a.y + 4.4;
    let anc = this.anchors.get("taitung_city_south_hub");
    if (!anc) {
      const node = new TransformNode("m10_zone_taitung_city", this.scene);
      node.parent = this.root;
      const pbr = this.pbr;
      const solidMat = getWorldSolidVertexMat(this.scene, false);
      const emisMat = getSharedVertexColorPropMat(this.scene);
      const TOP = 0.12;

      // 1. Weathered dark-charcoal Taiwanese asphalt depot apron
      const apron = box(this.scene, "m10_tt_apron", 46, 0.28, 36, 0, -0.02, 0);
      mergePbrParts([apron], "m10_taitung_craft", pbr.get("pbrV2_asphaltApron"), node, 4.0, this.scene, false, true);

      // 2. Concrete retaining skirt, sidewalk edge & locker curb pad
      const skirt = box(this.scene, "m10_tt_skirt", 46.6, 6.0, 36.6, 0, -3.12, 0);
      const lockerPad = box(this.scene, "m10_tt_lockerPad", 9.6, 0.14, 5.2, -12.5, 0.08, -9.2);
      const depotWalk = box(this.scene, "m10_tt_depotWalk", 38.0, 0.16, 2.2, 0, 0.06, 4.4);
      // 透天厝 backdrop plinths (tops at +0.14 so they never coincide with the 0.12 apron plane)
      const rowPlinthBack = box(this.scene, "m10_tt_rowPlinthBack", 19.6, 6.14, 16.6, -13.8, -2.93, 26.1);
      const rowPlinthFront = box(this.scene, "m10_tt_rowPlinthFront", 15.4, 6.14, 13.6, -14.8, -2.93, -27.0);
      mergePbrParts([skirt, lockerPad, depotWalk, rowPlinthBack, rowPlinthFront], "m10_tt_concrete", pbr.get("pbrV2_concretePier"), node, 5.2, this.scene, true, true);

      // 3. WP20.5b: Crisp visible raised beveled curbs + terrain-sampled gravel skirts (incl. outer-right Still 2 edge!)
      const frame: ZoneFrame = { x: a.x, y: baseY, z: a.z, yaw: a.yaw };
      buildCurbRing(this.scene, "m10_tt_curbRing", node, -23, 23, -18, 18, TOP, { height: 0.20, width: 0.36 });
      buildTerrainSkirtRing(
        this.scene,
        "m10_tt_skirtRing",
        node,
        -23.3,
        23.3,
        -18.3,
        18.3,
        TOP - 0.01,
        (lx, lz) => {
          const p = zoneToWorld(frame, lx, lz);
          return world.getGroundHeight(p.x, p.z) - frame.y;
        },
      );
      buildCurbRing(this.scene, "m10_tt_lockerCurb", node, -17.3, -7.7, -11.8, -6.6, TOP + 0.03, { height: 0.14, width: 0.24 });
      this.placeApronWearDecals("m10_tt", node, TOP, [
        { x: -4.2, z: -4.5, w: 5.5, d: 3.8, rotY: -0.3 },
        { x: 6.5, z: -2.0, w: 5.2, d: 3.4, rotY: 0.5 },
        { x: -11.5, z: -2.8, w: 1.2, d: 0.95, drain: true },
        { x: 11.2, z: -6.4, w: 1.2, d: 0.95, drain: true },
      ]);

      // 4. Four safe-parody carrier depots — ONE thin-instanced `carrier_depot_bay.glb` (fascia tinted per carrier)
      const depots: readonly { x: number; trim: string; sign: SignTileId }[] = [
        { x: -13.8, trim: "#065F46", sign: "taitung_lynx" },
        { x: -4.6,  trim: "#0F766E", sign: "taitung_zhufeng" },
        { x: 4.6,   trim: "#EA580C", sign: "taitung_dongrong" },
        { x: 13.8,  trim: "#0284C7", sign: "taitung_seagull" },
      ];
      this.mountArchThin(
        "m10_tt_depotGlb",
        "assets/models-v2/carrier_depot_bay.glb",
        node,
        depots.map((d) => ({ position: [d.x, TOP, 5.0] as const, rotationY: Math.PI, tint: d.trim })),
      );
      depots.forEach((d, idx) => {
        placeContactAoQuadV2(this.scene, { name: `contactShadow_ttDepot_${idx}`, width: 9.0, depth: 10.2, x: d.x, y: TOP, z: 9.4, parent: node });
        // Upright, unclipped parody signboard seated flush on the truss frame (canopy front at z≈2.2)
        this.makeSign(`m10_tt_sign_${idx}`, d.sign, 7.6, 2.11, node, d.x, TOP + 6.86, 5.0 - 2.86, 0);
      });

      // 5. 透天厝 騎樓 shophouse backdrops (thin-instanced, per-bay facade & signboard tints)
      const rowTints = ["#FFFFFF", "#E2ECF3", "#F6E2D6", "#E6F0DE", "#FFF1D2", "#EDE7F4", "#F3F3EC"];
      const signTints = ["#C81E1E", "#1E5FB4", "#1E8C4A", "#E3A21A", "#7A2E8E", "#0E7C86", "#B4471E"];
      const qPlace: ThinPlacement[] = [];
      [-20.7, -16.1, -11.5, -6.9].forEach((x, i) => qPlace.push({ position: [x, 0.14, 22.0], rotationY: Math.PI, tint: rowTints[i]!, tint2: signTints[i]! }));
      [-19.4, -14.8, -10.2].forEach((x, i) => qPlace.push({ position: [x, 0.14, -21.0], rotationY: 0, tint: rowTints[i + 4]!, tint2: signTints[i + 4]! }));
      this.mountArchThin("m10_tt_qilouGlb", "assets/models-v2/taiwan_shophouse_qilou.glb", node, qPlace);

      // 6. Organic double-hump Carp Hill + TRA Rail Village canopy + background ridge treeline silhouettes (+0m!)
      this.mountArch("m10_tt_carpRailGlb", "assets/models-v2/taitung_carp_hill_rail.glb", node, [0, TOP, 0]);
      // WP20.5d: break up the bare smooth convex right-hand hill dome with mid-slope subtropical foliage clusters
      // and a continuous upper ridge treeline, all grounded on the RENDERED terrain-chunk surface (+0 draws).
      const ttGround = (lx: number, lz: number) => {
        const p = zoneToWorld({ x: a.x, y: baseY, z: a.z, yaw: a.yaw }, lx, lz);
        return world.terrainField.sampleGridHeight(p.x, p.z, CORRIDOR_GRID.xMin, CORRIDOR_GRID.zMin, CORRIDOR_GRID.cellM) - baseY;
      };
      const ttHillBanyans: ThinPlacement[] = [];
      const ttHillPalms: ThinPlacement[] = [];
      {
        let k = 0;
        for (let hx = 25; hx <= 66; hx += 6.5) {
          for (let hz = -8; hz <= 52; hz += 8.5) {
            k++;
            const jx = hx + ((k * 37) % 7) * 0.6 - 1.8, jz = hz + ((k * 53) % 9) * 0.5 - 2.0;
            if (jx < 27 && jz < 14) continue; // keep the depot apron & rail platform clear
            const gyv = ttGround(jx, jz);
            if (k % 4 === 0) ttHillPalms.push({ position: [jx, gyv - 0.25, jz], rotationY: k * 1.7, scaling: [1.15, 1.1 + (k % 3) * 0.12, 1.15] });
            else ttHillBanyans.push({ position: [jx, gyv - 0.35, jz], rotationY: k * 2.3, scaling: [1.05 + (k % 3) * 0.2, 0.95 + (k % 4) * 0.16, 1.05 + (k % 2) * 0.2] });
          }
        }
      }
      this.mountArchThin("m10_tt_ridgeBanyans", "assets/models-v2/foliage_banyan.glb", node, [
        { position: [21.5, 4.0, 26.0], rotationY: 0.6, scaling: [1.35, 1.30, 1.35] },
        { position: [26.0, 7.2, 31.0], rotationY: 2.0, scaling: [1.55, 1.50, 1.55] },
        { position: [30.5, 10.6, 35.0], rotationY: 3.8, scaling: [1.65, 1.55, 1.65] },
        { position: [14.5, 5.4, 34.0], rotationY: 1.4, scaling: [1.45, 1.38, 1.45] },
        { position: [5.5, 4.8, 36.0],  rotationY: 4.5, scaling: [1.50, 1.42, 1.50] },
        { position: [-6.0, 3.6, 34.0], rotationY: 2.8, scaling: [1.40, 1.35, 1.40] },
        ...ttHillBanyans,
      ]);
      this.mountArchThin("m10_tt_ridgePalms", "assets/models-v2/foliage_coconut_palm.glb", node, [
        { position: [18.0, 4.8, 29.0], rotationY: 0.9, scaling: [1.25, 1.25, 1.25] },
        { position: [28.0, 8.8, 33.5], rotationY: 2.7, scaling: [1.35, 1.35, 1.35] },
        { position: [9.5, 4.6, 35.5],  rotationY: 4.1, scaling: [1.30, 1.30, 1.30] },
        ...ttHillPalms,
      ]);

      // Painted white 機車格 scooter pickup bay box (+0.008 m decal tier)
      this.paintedLines("m10_tt_bayLines", node, TOP, "#F8FAFC", [
        [-12.5, -4.4, 6.2, 0.14],
        [-12.5, -6.9, 6.2, 0.14],
        [-15.55, -5.65, 0.14, 2.6],
        [-9.45, -5.65, 0.14, 2.6],
        [-12.5, -5.65, 0.12, 2.5],
      ]);

      // Fallback flat box locker (hidden automatically as soon as `jupi_locker_bank.glb` mounts!)
      const fbParts: Mesh[] = [];
      fbParts.push(vtx(box(this.scene, "m10_tt_locker", 7.8, 3.4, 2.6, -12.5, 1.82, -9.2), "#FFF7ED"));
      fbParts.push(vtx(box(this.scene, "m10_tt_lHood", 8.4, 0.65, 3.8, -12.5, 3.65, -8.8), "#EA580C"));
      this.legacyLockerFallbackMesh = mergeParts(fbParts, "m10_tt_lockerFallback", solidMat, node, { receiveShadows: true, castShadows: true, scene: this.scene });

      // Canonical emissive nodes (tucked inside the kiosk plane once the GLB is active)
      const glow = vtx(box(this.scene, "m10_tt_lockerGlow", 0.35, 0.35, 0.04, -12.5, 1.65, -9.62), "#FEF3C7");
      glow.material = emisMat;
      glow.parent = node;
      const screen = vtx(box(this.scene, "m10_tt_kioskScreen", 0.32, 0.42, 0.04, -12.3, 1.68, -9.62), "#38BDF8");
      screen.material = emisMat;
      screen.parent = node;

      this.makeSign("m10_tt_signJupi", "taitung_jupi_locker", 7.4, 2.05, node, -12.5, 4.22, -7.25, 0);
      // Rooftop station-name board seated cleanly above the Rail Village canopy, clear of 海鷗通 sign & right edge
      this.makeSign("m10_tt_signRail", "taitung_rail_village", 4.6, 1.28, node, 12.1, TOP + 5.75, -9.68, 0);

      this.mountJupiLockerGlb(node);

      anc = { zoneId: "taitung_city_south_hub", node, x: a.x, y: baseY, z: a.z, yaw: a.yaw };
      this.anchors.set("taitung_city_south_hub", anc);
    }
    anc = { ...anc, x: a.x, y: baseY, z: a.z, yaw: a.yaw };
    this.anchors.set("taitung_city_south_hub", anc);
    anc.node.position.set(a.x, baseY, a.z);
    anc.node.rotation.set(0, a.yaw, 0);
    return anc;
  }

  /** Build & position Zone 4: `富岡漁港 (伽藍漁港)` open seaward marine basin, breakwater, ferry `.glb`, tidal waterline & shore cable. */
  stageFugangHarborZone(world: World, edgeId = "e_ta11_dulan_fugang", frac = 0.80): M10ZoneAnchor | null {
    // WP20.5-C: Place seaward EAST of 台11線 coastal bluff (`latOffset = -118.0`, `baseY = 1.8`)
    // where terrainField is open ocean (< -0.7 m) -> wide 35–45% open Fresnel harbor basin, ZERO canyon wall or bluff clipping!
    const a = this.sampleAnchor(world, edgeId, frac, -118.0);
    if (!a) return null;
    const baseY = 1.8;
    let anc = this.anchors.get("fugang_harbor");
    if (!anc) {
      const node = new TransformNode("m10_zone_fugang_harbor", this.scene);
      node.parent = this.root;
      const pbr = this.pbr;
      const solidMat = getWorldSolidVertexMat(this.scene, false);
      const emisMat = getSharedVertexColorPropMat(this.scene);

      // 1. Concrete expansion-joint pier deck (keeps canonical mesh name `m10_fugang_craft`!)
      const pier = box(this.scene, "m10_fg_pier", 26, 0.30, 34, 0, 0.01, 0);
      mergePbrParts([pier], "m10_fugang_craft", pbr.get("pbrV2_concretePier"), node, 5.2, this.scene, false, true);

      // 2. Concrete seawall skirt + low distant seaward breakwater (moved ~88 m seaward!) + beacon + tetrapods
      const skirt = box(this.scene, "m10_fg_skirt", 26.6, 3.0, 34.6, 0, -1.62, 0);
      const bBase = MeshBuilder.CreateCylinder("m10_fg_beaconBase", { diameter: 1.65, height: 4.8, tessellation: 12 }, this.scene);
      bBase.position.set(-88.0, 2.5, 18.0);
      const breakwater = box(this.scene, "m10_fg_breakwater", 4.8, 2.8, 118.0, -88.0, -0.35, 0);
      const bwCap = box(this.scene, "m10_fg_bwCap", 5.6, 0.45, 118.4, -88.0, 1.25, 0);
      mergePbrParts([skirt, bBase, breakwater, bwCap], "m10_fg_seawall", pbr.get("pbrV2_concreteWall"), node, 4.8, this.scene, true, true);

      // WP20.5-C: 0.45 m darkened wet-concrete / marine-algae tidal waterline band along lower pier face below bullrail!
      const tidalBand = vtx(box(this.scene, "m10_fg_tidalBand", 0.14, 0.56, 34.7, -13.34, -0.44, 0), "#3B4A42");
      mergePbrParts([tidalBand], "m10_fg_tidalWaterline", pbr.get("pbrV2_concreteWall"), node, 3.0, this.scene, false, true);

      // Closed beveled concrete curbs along non-water rear/right pier edges (skirt clamped to sea bed!)
      buildCurbRing(this.scene, "m10_fg_curbRing", node, -13, 13, -17, 17, 0.16, { sides: { w: false } });
      this.placeApronWearDecals("m10_fg", node, 0.16, [
        { x: -3.2, z: -3.5, w: 4.8, d: 3.2, rotY: 0.18 },
        { x: -6.8, z: 4.5, w: 1.2, d: 0.95, drain: true },
        { x: 1.4, z: -8.2, w: 1.2, d: 0.95, drain: true },
      ]);

      const accentParts: Mesh[] = [];
      const bTop = vtx(MeshBuilder.CreateCylinder("m10_fg_beaconTop", { diameter: 1.78, height: 1.6, tessellation: 12 }, this.scene), "#DC2626");
      bTop.position.set(-88.0, 5.5, 18.0);
      accentParts.push(bTop);
      // WP20.5d: 4-legged cast-concrete tetrapods relocated OFF the deck and densely clustered (16 overlapping units,
      // varied yaw/pitch/roll) down the armour-rock rubble slope & waterline toe of the breakwater, with wet
      // darkened bases where they meet the swell (vertex colours baked by world height, +0m / +0 draws).
      const addTetrapod = (tx: number, ty: number, tz: number, yaw: number, pitch: number, roll: number, scale = 1.0) => {
        const legDirs = [
          [0, 1, 0],
          [0.9428, -0.3333, 0],
          [-0.4714, -0.3333, 0.8165],
          [-0.4714, -0.3333, -0.8165],
        ];
        const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
        const rot = (d: number[]) => {
          // roll (Z) -> pitch (X) -> yaw (Y)
          let x = d[0]! * cr - d[1]! * sr, y = d[0]! * sr + d[1]! * cr, z = d[2]!;
          const y2 = y * cp - z * sp, z2 = y * sp + z * cp;
          y = y2; z = z2;
          return new Vector3(x * cy + z * sy, y, -x * sy + z * cy);
        };
        const parts: Mesh[] = [];
        const hub = MeshBuilder.CreateSphere(`m10_fg_tph_${tx.toFixed(1)}_${tz.toFixed(1)}`, { diameter: 0.80 * scale, segments: 8 }, this.scene);
        hub.position.set(tx, ty, tz);
        parts.push(hub);
        legDirs.forEach((d, li) => {
          const dir = rot(d).normalize();
          const leg = MeshBuilder.CreateCylinder(`m10_fg_tpl_${tx.toFixed(1)}_${tz.toFixed(1)}_${li}`, {
            diameterTop: 0.36 * scale,
            diameterBottom: 0.64 * scale,
            height: 1.50 * scale,
            tessellation: 10,
          }, this.scene);
          leg.position.set(tx + dir.x * 0.70 * scale, ty + dir.y * 0.70 * scale, tz + dir.z * 0.70 * scale);
          const up = Vector3.Up();
          const axis = Vector3.Cross(up, dir);
          const ang = Math.acos(Math.max(-1, Math.min(1, Vector3.Dot(up, dir))));
          if (axis.lengthSquared() > 1e-6) leg.rotate(axis.normalize(), ang);
          else if (dir.y < 0) leg.rotation.x = Math.PI;
          parts.push(leg);
        });
        const shade = 0.92 + ((Math.abs(Math.sin(tx * 3.1 + tz * 1.7)) * 0.16) - 0.08);
        for (const m of parts) {
          m.bakeCurrentTransformIntoVertices();
          const pos = m.getVerticesData("position")!;
          const n = m.getTotalVertices();
          const cols = new Float32Array(n * 4);
          for (let i = 0; i < n; i++) {
            const y = pos[i * 3 + 1]!;
            const wet = Math.max(0, Math.min(1, (0.05 - y) / 0.55));
            const algae = Math.max(0, Math.min(1, (-0.35 - y) / 0.3));
            cols[i * 4 + 0] = (0.60 - wet * 0.26 - algae * 0.06) * shade;
            cols[i * 4 + 1] = (0.62 - wet * 0.24) * shade;
            cols[i * 4 + 2] = (0.62 - wet * 0.25 - algae * 0.04) * shade;
            cols[i * 4 + 3] = 1;
          }
          m.setVerticesData("color", cols);
          accentParts.push(m);
        }
      };
      let tpSeed = 4242;
      const tpRnd = () => ((tpSeed = (tpSeed * 16807) % 2147483647) / 2147483647);
      // Dense visible cluster (z 24..58): upper row tight to the wall, lower row at the wet waterline toe
      for (let ti = 0; ti < 16; ti++) {
        const upper = ti % 2 === 0;
        const tz = 24 + ti * 2.15 + (tpRnd() - 0.5) * 0.9;
        const tx = upper ? -84.7 + tpRnd() * 0.5 : -83.2 + tpRnd() * 0.8;
        const ty = upper ? 0.30 + tpRnd() * 0.25 : -0.52 + tpRnd() * 0.18;
        addTetrapod(tx, ty, tz, tpRnd() * Math.PI * 2, (tpRnd() - 0.5) * 0.9, (tpRnd() - 0.5) * 0.9, 1.25 + tpRnd() * 0.3);
      }
      // Sparser armour units continuing along the rest of the breakwater toe
      for (let ti = 0; ti < 10; ti++) {
        const tz = -52 + ti * 7.6 + (tpRnd() - 0.5) * 2;
        addTetrapod(-83.6 + tpRnd() * 1.2, -0.45 + tpRnd() * 0.5, tz, tpRnd() * 6.28, (tpRnd() - 0.5) * 0.8, (tpRnd() - 0.5) * 0.8, 1.2 + tpRnd() * 0.25);
      }
      // Armour-rock rubble mound sloping from the breakwater wall into the sea (shared rock singleton, 1 draw)
      {
        const mound = MeshBuilder.CreateBox("m10_fg_rubbleMound", { width: 5.2, height: 0.9, depth: 118.0 }, this.scene);
        mound.position.set(-83.4, -0.62, 0);
        mound.rotation.z = -0.24;
        const rubble = mergePbrParts([mound], "m10_fg_rubble", pbr.get("pbrV2_rockCliff"), node, 3.2, this.scene, false, true);
        setUniformVertexColor(rubble, "#7E8580");
      }
      mergeParts(accentParts, "m10_fg_accents", solidMat, node, { receiveShadows: true, castShadows: true, scene: this.scene });

      // 3. WP20.5c-1: ONE unified ocean Fresnel plane spanning pier edge all the way to horizon (-1200..+1200!)
      //    eliminating the horizontal mid-harbor seam at y≈38%!
      //    WP20.5d: the SAME dual-normal Fresnel plane now also spans the entire inner harbour basin behind the pier
      //    (x up to +1200) so the legacy flat ocean wedge & its diagonal seam vanish (terrain/pier occlude it on land).
      this.harborWater = HarborWaterV2.forScene(this.scene).createPlane("m10_fg_harborWater", node, -1200, 1200, -1200, 1200, -0.71);

      // WP20.5d: hull-hugging waterline foam collar now baked into fugang_island_ferry.glb (exact waterline incl. transom).

      // 4. Corrugated cold-storage warehouse, bullnose curb, T-head bollards, NEMA-4X cabinet, gangway
      this.mountArch("m10_fg_coldchainGlb", "assets/models-v2/fugang_coldchain_pier.glb", node, [0, 0, 0]);
      // 5. Lofted tapered inter-island ferry (pier-facing fenders on +X)
      this.mountArch("m10_fg_ferryGlb", "assets/models-v2/fugang_island_ferry.glb", node, [-16.95, -0.71, 1.5]);

      // 6. 8-segment drooping Ø32 mm rubber shore-power cable (re-solved every frame to the reefer inlet)
      this.shoreCablePath = Array.from({ length: 9 }, (_, i) => new Vector3(-8.08 + i * 0.4, 1.0 - i * 0.02, -2.2));
      this.shoreCable = MeshBuilder.CreateTube("m10_fg_shoreCable", { path: this.shoreCablePath, radius: 0.016, tessellation: 8, updatable: true, cap: Mesh.CAP_ALL }, this.scene);
      vtx(this.shoreCable, "#15171A");
      this.shoreCable.material = solidMat;
      this.shoreCable.parent = node;
      this.shoreCable.isPickable = false;
      this.shoreCable.receiveShadows = true;

      placeContactAoQuadV2(this.scene, { name: "contactShadow_fgShelter", width: 10.0, depth: 12.6, x: 5.8, y: 0.16, z: 5.0, parent: node });
      placeContactAoQuadV2(this.scene, { name: "contactShadow_fgShore", width: 1.4, depth: 1.0, x: -8.6, y: 0.16, z: -2.2, parent: node });

      const led = vtx(box(this.scene, "m10_fg_shoreLed", 0.42, 0.2, 0.03, -8.6, 1.62, -2.465), "#22D3EE");
      led.material = emisMat;
      led.parent = node;

      this.makeSign("m10_fg_signPier", "fugang_pier", 8.6, 2.38, node, -2.4, 6.95, -1.6, 0);
      this.makeSign("m10_fg_signShore", "fugang_shorepower", 2.8, 0.78, node, -8.6, 2.62, -2.2, 0);

      enableReceiveShadowsV2(node);
      anc = { zoneId: "fugang_harbor", node, x: a.x, y: baseY, z: a.z, yaw: a.yaw };
      this.anchors.set("fugang_harbor", anc);
    }
    anc = { ...anc, x: a.x, y: baseY, z: a.z, yaw: a.yaw };
    this.anchors.set("fugang_harbor", anc);
    anc.node.position.set(a.x, baseY, a.z);
    anc.node.rotation.set(0, a.yaw, 0);
    return anc;
  }

  /**
   * WP20.2: Hualien multi-bay `騎樓` street row (6 thin-instanced `taiwan_shophouse_qilou.glb` bays)
   * fronting `e_conn_north_hualien` with a concrete street plinth.
   */
  stageQilouStreetRow(world: World, edgeId = "e_conn_north_hualien", frac = 0.33): { x: number; y: number; z: number; yaw: number; lateral: number } | null {
    const edge = world.graph.getEdge(edgeId);
    if (!edge) return null;
    const e = edge as unknown as { asphaltHalfWidth?: number; shoulderWidth?: number };
    const lateral = (e.asphaltHalfWidth ?? 3.5) + (e.shoulderWidth ?? 1.0) + 1.6;
    const a = this.sampleAnchor(world, edgeId, frac, lateral);
    if (!a) return null;
    if (!this.qilouRow) {
      const node = new TransformNode("m10_qilouStreetRow", this.scene);
      node.parent = this.root;
      const plinth = box(this.scene, "m10_qr_plinth", 14.6, 4.0, 29.0, 6.0, -2.0, 0);
      mergePbrParts([plinth], "m10_qr_streetPlinth", this.pbr.get("pbrV2_concretePier"), node, 4.8, this.scene, true, true);
      // WP20.5d: Engineered concrete curb, shallow gutter channel, expansion-joint apron & 3 recessed storm drain grates
      // (+0m net new materials — covers the gravel shoulder + flat teal strip between asphalt white line & 騎樓 step).
      {
        const gutterParts: Mesh[] = [];
        // Flat apron lip tying cleanly flush under the beveled curb into the 騎樓 concrete plinth step
        gutterParts.push(box(this.scene, "m10_qr_gutterFloor", 0.62, 0.14, 34.0, -3.05, 0.015, 0));
        // Subtle raised road-edge gutter lip right outside the white edge line (clear of T2A tires at lx≈-3.46)
        gutterParts.push(box(this.scene, "m10_qr_gutterLip", 0.08, 0.14, 34.0, -3.32, 0.025, 0));
        // Sidewalk apron bridge sealing seamlessly behind the beveled curb to the 騎樓 plinth front
        gutterParts.push(box(this.scene, "m10_qr_sidewalkApron", 1.32, 0.22, 34.0, -1.82, 0.055, 0));
        mergePbrParts(gutterParts, "m10_qr_gutterAndApron", this.pbr.get("pbrV2_concretePier"), node, 2.8, this.scene, false, true);

        // Beveled 35 mm chamfered concrete sidewalk curb + expansion joints along the street edge
        buildCurbPolyline(
          this.scene,
          "m10_qr_sidewalkCurb",
          node,
          [[-2.74, -17.0], [-2.74, 17.0]],
          0.085,
          { height: 0.13, width: 0.28, side: 1, capStart: true, capEnd: true },
        );

        // 3 recessed cast-iron storm drain grates seated flush along the gutter channel (shared weathered steel, 1 draw)
        const grateParts: Mesh[] = [];
        for (const gz of [-9.2, 0.0, 9.2]) {
          // Dark recessed catch-basin backing
          grateParts.push(vtx(box(this.scene, `m10_qr_drainBg_${gz}`, 0.34, 0.018, 0.78, -3.04, 0.086, gz), "#15191F"));
          // Perimeter iron frame
          grateParts.push(vtx(box(this.scene, `m10_qr_drainFL_${gz}`, 0.04, 0.026, 0.86, -3.21, 0.088, gz), "#363D46"));
          grateParts.push(vtx(box(this.scene, `m10_qr_drainFR_${gz}`, 0.04, 0.026, 0.86, -2.87, 0.088, gz), "#363D46"));
          grateParts.push(vtx(box(this.scene, `m10_qr_drainFN_${gz}`, 0.38, 0.026, 0.04, -3.04, 0.088, gz + 0.41), "#363D46"));
          grateParts.push(vtx(box(this.scene, `m10_qr_drainFS_${gz}`, 0.38, 0.026, 0.04, -3.04, 0.088, gz - 0.41), "#363D46"));
          // 7 transverse cast-iron grate bars
          for (let bi = -3; bi <= 3; bi++) {
            grateParts.push(vtx(box(this.scene, `m10_qr_drainB_${gz}_${bi}`, 0.30, 0.024, 0.032, -3.04, 0.090, gz + bi * 0.105), "#4A525C"));
          }
        }
        mergePbrParts(grateParts, "m10_qr_drainGrates", this.pbr.get("pbrV2_weatheredSteel"), node, 1.2, this.scene, false, true);
      }
      const tints = ["#FFFFFF", "#E2ECF3", "#F6E2D6", "#E6F0DE", "#FFF1D2", "#EDE7F4"];
      const signs = ["#C81E1E", "#1E5FB4", "#1E8C4A", "#E3A21A", "#7A2E8E", "#0E7C86"];
      const zs = [-11.5, -6.9, -2.3, 2.3, 6.9, 11.5];
      this.mountArchThin(
        "m10_qr_qilouGlb",
        "assets/models-v2/taiwan_shophouse_qilou.glb",
        node,
        zs.map((z, i) => ({ position: [0, 0.0, z] as const, rotationY: -Math.PI / 2, tint: tints[i]!, tint2: signs[i]! })),
      );
      placeContactAoQuadV2(this.scene, { name: "contactShadow_qilouRow", width: 3.4, depth: 27.6, x: 1.4, y: 0.15, z: 0, parent: node });
      // WP20.3: Generic safe-parody painted vertical Taiwan shop signboards (`便當`, `茶行`, `五金`, `藥局`, `早餐`, `冷飲`) on 1 shared atlas!
      V20Wp3AssetsManager.forScene(this.scene).buildQilouSignboardRow(node);
      this.qilouRow = { node, x: a.x, y: a.y, z: a.z, yaw: a.yaw };
    }
    this.qilouRow = { ...this.qilouRow, x: a.x, y: a.y, z: a.z, yaw: a.yaw };
    this.qilouRow.node.position.set(a.x, a.y, a.z);
    this.qilouRow.node.rotation.set(0, a.yaw, 0);
    this.qilouRow.node.setEnabled(true);
    this.qilouRowForced = true;
    return { x: a.x, y: a.y, z: a.z, yaw: a.yaw, lateral };
  }

  releaseQilouStreetRow(): void {
    this.qilouRowForced = false;
  }

  /** Shore-power state drives the drooping catenary cable visibility. */
  setShorePowerConnected(connected: boolean): void {
    this.shorePowerConnected = connected;
  }

  /** Truck root used to solve the cable endpoint at the T2B reefer inlet. */
  setTruckRoot(root: TransformNode | null): void {
    this.truckRoot = root;
  }

  private updateShoreCable(): void {
    const cable = this.shoreCable;
    const fg = this.anchors.get("fugang_harbor");
    if (!cable || !fg) return;
    const show = this.shorePowerConnected && fg.node.isEnabled() && !!this.truckRoot;
    if (!show) {
      if (cable.isEnabled()) cable.setEnabled(false);
      return;
    }
    fg.node.computeWorldMatrix(true);
    const inv = fg.node.getWorldMatrix().clone().invert();
    const tr = this.truckRoot!;
    tr.computeWorldMatrix(true);
    // T2B reefer side inlet: driver-side (-X) box wall, mid-height, forward of the rear axle.
    const inletW = Vector3.TransformCoordinates(new Vector3(-1.06, 1.18, 0.55), tr.getWorldMatrix());
    const B = Vector3.TransformCoordinates(inletW, inv);
    const A = new Vector3(-8.08, 1.02, -2.2);
    const span = Vector3.Distance(A, B);
    if (span > 14) {
      if (cable.isEnabled()) cable.setEnabled(false);
      return;
    }
    const key = `${B.x.toFixed(2)},${B.y.toFixed(2)},${B.z.toFixed(2)}`;
    if (!cable.isEnabled()) cable.setEnabled(true);
    if (key === this.lastCableKey) return;
    this.lastCableKey = key;
    const k = 1.7;
    const sag = Math.min(0.85, 0.14 + span * 0.11);
    const floorY = 0.2;
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      const p = Vector3.Lerp(A, B, t);
      const c = (Math.cosh(k * (2 * t - 1)) - 1) / (Math.cosh(k) - 1);
      p.y = Math.max(floorY, p.y - sag * (1 - c));
      this.shoreCablePath[i] = p;
    }
    MeshBuilder.CreateTube("m10_fg_shoreCable", { path: this.shoreCablePath, radius: 0.016, tessellation: 8, instance: cable });
  }

  /** Return the elevated concrete apron surface Y if (x, z) lies on an active M10 southern zone pad, else null. */
  getApronSurfaceY(x: number, z: number): number | null {
    const halfBounds: Record<SouthernLandmarkZoneId, { cx: number; cz: number; hx: number; hz: number }> = {
      guanshan: { cx: -1.5, cz: 0, hx: 14.5, hz: 16.5 },
      luye_highland: { cx: 0, cz: 0, hx: 12.5, hz: 15.5 },
      taitung_city_south_hub: { cx: 0, cz: 0, hx: 23.5, hz: 18.5 },
      fugang_harbor: { cx: 0, cz: 0, hx: 13.5, hz: 17.5 },
    };
    for (const [zid, anc] of this.anchors) {
      if (!anc.node.isEnabled()) continue;
      const dx = x - anc.x;
      const dz = z - anc.z;
      const c = Math.cos(anc.yaw);
      const s = Math.sin(anc.yaw);
      const localX = dx * c - dz * s;
      const localZ = dx * s + dz * c;
      const b = halfBounds[zid];
      if (Math.abs(localX - b.cx) <= b.hx && Math.abs(localZ - b.cz) <= b.hz) {
        return anc.y + 0.12;
      }
    }
    return null;
  }

  /** Return keepout circles covering all southern aprons + the Hualien 騎樓 row (grass/tree/structure suppression). */
  static computeKeepoutZones(world: World): { x: number; z: number; r: number }[] {
    const sample = (edgeId: string, frac: number, latOffset: number) => {
      const edge = world.graph.getEdge(edgeId);
      if (!edge) return null;
      const s = world.graph.sampleEdgeAtS(edge, edge.length * frac);
      return { x: s.x + s.rx * latOffset, z: s.z + s.rz * latOffset };
    };
    const out: { x: number; z: number; r: number }[] = [];
    const specs: readonly [string, number, number, number][] = [
      ["e_ta9_chishang_guanshan", 0.35, 17.5, 28],
      ["e_ta9_guanshan_taitung",  0.30, -18.5, 28],
      ["e_conn_south_taitung",    0.88, 16.0, 36],
      ["e_ta11_dulan_fugang",     0.80, -118.0, 30],
      ["e_ta30_east_descent",     0.04, 8.5, 11],
    ];
    for (const [edgeId, frac, lat, r] of specs) {
      const a = sample(edgeId, frac, lat);
      if (a) out.push({ x: a.x, z: a.z, r });
    }
    const edge = world.graph.getEdge("e_conn_north_hualien");
    if (edge) {
      const e = edge as unknown as { asphaltHalfWidth?: number; shoulderWidth?: number };
      const lateral = (e.asphaltHalfWidth ?? 3.5) + (e.shoulderWidth ?? 1.0) + 1.6;
      const a = sample("e_conn_north_hualien", 0.33, lateral + 6.0);
      if (a) out.push({ x: a.x, z: a.z, r: 19 });
    }
    return out;
  }

  getKeepoutZones(world: World): { x: number; z: number; r: number }[] {
    return M10TaitungCorridorCraft.computeKeepoutZones(world);
  }

  private getQilouRowKeepout(world: World): { x: number; z: number; r: number } | null {
    const edge = world.graph.getEdge("e_conn_north_hualien");
    if (!edge) return null;
    const e = edge as unknown as { asphaltHalfWidth?: number; shoulderWidth?: number };
    const lateral = (e.asphaltHalfWidth ?? 3.5) + (e.shoulderWidth ?? 1.0) + 1.6;
    const a = this.sampleAnchor(world, "e_conn_north_hualien", 0.33, lateral + 6.0);
    return a ? { x: a.x, z: a.z, r: 19 } : null;
  }

  /** Structure keepouts (chunk-streamed buildings/parked props never intersect hero zones). */
  getStructureKeepoutZones(world: World): { x: number; z: number; r: number }[] {
    const out: { x: number; z: number; r: number }[] = [];
    const specs: readonly [string, number, number, number][] = [
      ["e_ta9_chishang_guanshan", 0.35, 17.5, 24],
      ["e_conn_south_taitung",    0.88, 16.0, 34],
      ["e_ta11_dulan_fugang",     0.80, -118.0, 26],
    ];
    for (const [edgeId, frac, lat, r] of specs) {
      const a = this.sampleAnchor(world, edgeId, frac, lat);
      if (a) out.push({ x: a.x, z: a.z, r });
    }
    const q = this.getQilouRowKeepout(world);
    if (q) out.push(q);
    return out;
  }

  ensureAllZones(world: World): void {
    this.stageGuanshanZone(world);
    this.stageLuyeHighlandZone(world);
    this.stageTaitungCityZone(world);
    this.stageFugangHarborZone(world);
  }

  setForceVisibleZone(zoneId: SouthernLandmarkZoneId | null): void {
    this.forceVisibleZone = zoneId;
    this.active = zoneId !== null;
    for (const [zid, anc] of this.anchors) {
      anc.node.setEnabled(zoneId === zid);
    }
    if (zoneId !== null) {
      this.qilouRowForced = false;
      this.qilouRow?.node.setEnabled(false);
    }
  }

  hideAll(): void {
    this.forceVisibleZone = null;
    this.active = false;
    for (const anc of this.anchors.values()) {
      anc.node.setEnabled(false);
    }
    this.qilouRowForced = false;
    this.qilouRow?.node.setEnabled(false);
  }

  step(dtSec: number, tx: number, tz: number, m10Active: boolean): void {
    this.animTime += Math.max(0, dtSec);
    if (this.qilouRow) {
      const dxq = tx - this.qilouRow.x;
      const dzq = tz - this.qilouRow.z;
      const visQ = this.qilouRowForced || dxq * dxq + dzq * dzq <= SOUTHERN_ZONE_LOD_RADIUS_M * SOUTHERN_ZONE_LOD_RADIUS_M;
      if (this.qilouRow.node.isEnabled() !== visQ) this.qilouRow.node.setEnabled(visQ);
    }
    const shouldCheck = m10Active || this.active || this.forceVisibleZone !== null;
    if (!shouldCheck) {
      for (const anc of this.anchors.values()) {
        if (anc.node.isEnabled()) anc.node.setEnabled(false);
      }
      return;
    }

    const r2 = SOUTHERN_ZONE_LOD_RADIUS_M * SOUTHERN_ZONE_LOD_RADIUS_M;
    for (const [zid, anc] of this.anchors) {
      const dx = tx - anc.x;
      const dz = tz - anc.z;
      const vis = this.forceVisibleZone === zid || dx * dx + dz * dz <= r2;
      if (anc.node.isEnabled() !== vis) anc.node.setEnabled(vis);
    }

    const fg = this.anchors.get("fugang_harbor");
    if (fg?.node.isEnabled()) {
      HarborWaterV2.forScene(this.scene).step(dtSec);
    }
    this.updateShoreCable();

    const luye = this.anchors.get("luye_highland");
    if (luye?.node.isEnabled()) {
      this.balloonPivots.forEach((p, idx) => {
        const baseY = idx === 0 ? 12.8 : idx === 1 ? 16.2 : 11.8;
        p.position.y = baseY + Math.sin(this.animTime * 0.65 + idx * 1.9) * 0.42;
      });
    }
  }

  /** WP20.2 telemetry: architectural `.glb` kit, water & cable state. */
  getV20Audit() {
    const arch = [...this.archHandles.entries()].map(([key, h]) => ({
      key,
      path: h.path,
      meshCount: h.meshCount,
      vertexCount: h.vertexCount,
      instanceCount: h.instanceCount,
      enabled: h.root.isEnabled(true),
      receiveShadowCount: h.meshes.filter((m) => m.receiveShadows).length,
    }));
    return {
      arch,
      pending: [...this.archPending],
      failed: [...this.archFailed.entries()],
      water: this.harborWater ? { ...HarborWaterV2.forScene(this.scene).getAudit(), enabled: this.harborWater.isEnabled(true) } : null,
      shoreCable: this.shoreCable
        ? { enabled: this.shoreCable.isEnabled(true), segments: this.shoreCablePath.length - 1, path: this.shoreCablePath.map((p) => [Number(p.x.toFixed(2)), Number(p.y.toFixed(2)), Number(p.z.toFixed(2))]) }
        : null,
      qilouRow: this.qilouRow ? { enabled: this.qilouRow.node.isEnabled(), x: this.qilouRow.x, z: this.qilouRow.z } : null,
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
      lodRadiusM: SOUTHERN_ZONE_LOD_RADIUS_M,
      m10MatCount: this.scene.materials.filter((m) => m.name.toLowerCase().startsWith("m10_")).length,
      m10LightCount: this.scene.lights.filter((l) => l.name.toLowerCase().includes("m10")).length,
      balloonCount: this.balloonPivots.length,
      lockerGlbLoaded: Boolean(this.lockerGlbHandle),
      lockerGlbMeshCount: this.lockerGlbHandle?.meshCount ?? 0,
      lockerGlbVertexCount: this.lockerGlbHandle?.vertexCount ?? 0,
      archGlbLoadedCount: this.archHandles.size,
      heavyCoeRigCount: 0,
    };
  }

  dispose(): void {
    this.lockerGlbHandle?.dispose();
    this.lockerGlbHandle = null;
    for (const h of this.archHandles.values()) h.dispose();
    this.archHandles.clear();
    this.root.dispose(false, true);
    this.signAtlasTex?.dispose();
    this.signAtlasMat?.dispose();
  }
}
