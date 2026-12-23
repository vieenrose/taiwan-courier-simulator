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
  type Material,
} from "@babylonjs/core";
import type { World } from "../world";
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
} from "../assets/glbAssetLibrary";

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
    const board = MeshBuilder.CreateBox(name, { width: w, height: h, depth: 0.16 }, this.scene);
    applyUvTile(board, tile);
    board.position.set(x, y, z);
    board.rotation.y = rotY;
    board.material = this.ensureSignAtlasMat();
    board.isPickable = false;
    board.receiveShadows = true;
    board.parent = parent;
    registerShadowCasterV2(this.scene, board);
    return board;
  }

  /** Asynchronously load the Blender-beveled `jupi_locker_bank.glb` into Chuanguang locker bay. */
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
        environmentIntensity: 0.95,
      })
      .then((handle) => {
        this.lockerGlbHandle = handle;
        this.lockerGlbLoading = false;
        // Hide fallback flat box locker once the beveled GLB mounts cleanly!
        if (this.legacyLockerFallbackMesh) {
          this.legacyLockerFallbackMesh.setEnabled(false);
        }
        // Subtle grounded contact-AO quad tucked flush beneath the smart-locker bank
        placeContactAoQuadV2(this.scene, {
          name: "contactShadow_jupiLockerGlb",
          width: 8.4,
          depth: 3.4,
          x: -12.5,
          y: 0.12,
          z: -9.0,
          parent,
        });
        console.info(
          `[m10Craft] Loaded jupi_locker_bank.glb (${handle.meshCount} meshes, ${handle.vertexCount} verts)`,
        );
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

  /** Build & position Zone 1: `關山` (`山貓宅急送 關山營業所` + corrugated shutters + `關山米倉` + golden paddy). */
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

      // 1. Weathered dark-charcoal asphalt apron (fine grain scale 4.0m!)
      const apron = box(this.scene, "m10_gs_apron", 28, 0.24, 32, -1.5, -0.02, 0);
      mergePbrParts([apron], "m10_guanshan_craft", pbr.get("pbrV2_asphaltApron"), node, 4.0, this.scene, false, true);

      // 2. Concrete foundation skirt + apron edge curb
      const skirt = box(this.scene, "m10_gs_skirt", 28.5, 2.2, 32.5, -1.5, -1.22, 0);
      const curbN = box(this.scene, "m10_gs_curbN", 28.2, 0.22, 0.45, -1.5, 0.08, 15.8);
      const curbS = box(this.scene, "m10_gs_curbS", 28.2, 0.22, 0.45, -1.5, 0.08, -15.8);
      mergePbrParts([skirt, curbN, curbS], "m10_gs_concrete", pbr.get("pbrV2_concretePier"), node, 5.5, this.scene, true, true);

      // 3. Depot hall walls (clean warm-gray industrial concrete!) + granary plaster
      const hall = box(this.scene, "m10_gs_hall", 13.5, 5.2, 9.2, 2.8, 2.6, 5.2);
      mergePbrParts([hall], "m10_gs_facade", pbr.cloneTinted("pbrV2_concreteWall", "depotLightConcrete", "#E4E7EA", { roughnessMul: 0.88 }), node, 4.8, this.scene, true, true);

      const granary = box(this.scene, "m10_gs_granary", 7.4, 4.6, 10.2, -8.6, 2.3, 4.2);
      mergePbrParts([granary], "m10_gs_granaryWalls", pbr.cloneTinted("pbrV2_concreteWall", "granaryPlaster", "#DFC8A2"), node, 4.5, this.scene, true, true);

      // 4. Horizontal corrugated roll-up shutters + canopy roof deck
      const shutterPartsGs: Mesh[] = [];
      for (const dx of [0.2, 5.4]) {
        for (let sl = 0; sl < 6; sl++) {
          shutterPartsGs.push(box(this.scene, `m10_gs_slat_${dx}_${sl}`, 4.3, 0.38, 0.14, dx, 0.45 + sl * 0.48, 0.48));
        }
      }
      mergePbrParts(shutterPartsGs, "m10_gs_shutters", pbr.get("pbrV2_corrugatedRoof"), node, 2.2, this.scene, true, true, true);
      const roofParts: Mesh[] = [box(this.scene, "m10_gs_canopyDeck", 14.4, 0.28, 12.8, 2.8, 5.75, 3.8)];
      mergePbrParts(roofParts, "m10_gs_corrugated", pbr.get("pbrV2_corrugatedRoof"), node, 3.2, this.scene, true, true);

      // Granary terracotta gabled corrugated roof
      const gRoofL = box(this.scene, "m10_gs_roofL", 4.9, 0.28, 11.2, -10.3, 5.35, 4.2, 0, 0, 0.42);
      const gRoofR = box(this.scene, "m10_gs_roofR", 4.9, 0.28, 11.2, -6.9, 5.35, 4.2, 0, 0, -0.42);
      mergePbrParts(
        [gRoofL, gRoofR],
        "m10_gs_granaryRoof",
        pbr.cloneTinted("pbrV2_corrugatedRoof", "terracottaRoof", "#B84C27", { roughnessMul: 0.72, metallic: 0.35 }),
        node,
        3.0,
        this.scene,
        true,
        true,
      );

      // 5. Steel shutter frames, support columns & door trim
      const steelParts: Mesh[] = [];
      for (const dx of [0.2, 5.4]) {
        steelParts.push(box(this.scene, `m10_gs_dframe_${dx}`, 4.85, 3.45, 0.22, dx, 1.8, 0.56));
      }
      for (const px of [-3.2, 8.8]) {
        steelParts.push(box(this.scene, `m10_gs_post_${px}`, 0.30, 5.0, 0.30, px, 2.5, -2.0));
      }
      mergePbrParts(steelParts, "m10_gs_steel", pbr.get("pbrV2_weatheredSteel"), node, 2.5, this.scene, true, true);

      // 6. Painted accents (parody emerald fascia, yellow dock bumpers/lines, timber arch, rice paddies)
      const accentParts: Mesh[] = [];
      accentParts.push(vtx(box(this.scene, "m10_gs_fascia", 14.3, 0.85, 12.7, 2.8, 5.32, 3.8), "#065F46"));
      accentParts.push(vtx(box(this.scene, "m10_gs_stripe", 14.4, 0.24, 12.8, 2.8, 4.88, 3.8), "#FACC15"));
      for (const bx of [-3.6, 0.8, 5.2]) {
        accentParts.push(vtx(box(this.scene, `m10_gs_bay_${bx}`, 0.14, 0.03, 7.4, bx, 0.115, -4.4), "#FACC15"));
      }
      for (const dx of [0.2, 5.4]) {
        accentParts.push(vtx(box(this.scene, `m10_gs_dock_${dx}`, 5.0, 0.22, 0.9, dx, 0.20, 0.15), "#FACC15"));
      }
      accentParts.push(vtx(box(this.scene, "m10_gs_gDoor", 2.6, 2.8, 0.18, -8.6, 1.5, -0.92), "#78350F"));
      accentParts.push(vtx(box(this.scene, "m10_gs_riceA", 7.6, 0.18, 9.2, -8.8, 0.12, -6.8), "#D9A820"));
      accentParts.push(vtx(box(this.scene, "m10_gs_riceB", 3.4, 0.20, 8.6, -10.6, 0.15, -6.8), "#6EA82A"));
      for (const bx of [-6.4, -10.8]) {
        accentParts.push(vtx(box(this.scene, `m10_gs_barch_${bx}`, 0.28, 3.3, 0.28, bx, 1.65, -12.4), "#78350F"));
      }
      accentParts.push(vtx(box(this.scene, "m10_gs_bbeam", 5.0, 0.42, 0.40, -8.6, 3.35, -12.4), "#92400E"));
      mergeParts(accentParts, "m10_gs_accents", solidMat, node, { receiveShadows: true, castShadows: true, scene: this.scene });

      // Contact AO quads flush under depot hall & granary
      placeContactAoQuadV2(this.scene, { name: "contactShadow_gsHall", width: 15.0, depth: 10.6, x: 2.8, y: 0.10, z: 5.2, parent: node });
      placeContactAoQuadV2(this.scene, { name: "contactShadow_gsGranary", width: 8.6, depth: 11.4, x: -8.6, y: 0.10, z: 4.2, parent: node });

      this.makeSign("m10_gs_signDepot", "guanshan_lynx", 7.8, 2.16, node, 2.8, 6.95, -2.45, 0);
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

      // 1. Expansion-joint concrete highland apron
      const apron = box(this.scene, "m10_ly_apron", 24, 0.28, 30, 0, -0.02, 0);
      mergePbrParts([apron], "m10_luye_craft", pbr.get("pbrV2_concretePier"), node, 5.5, this.scene, false, true);

      // 2. Rock-cliff retaining skirt grounding plateau into slope
      const skirt = box(this.scene, "m10_ly_skirt", 24.4, 9.0, 30.4, 0, -4.62, 0);
      mergePbrParts([skirt], "m10_ly_cliff", pbr.get("pbrV2_rockCliff"), node, 6.0, this.scene, true, true);

      // 3. Textured emerald tea terraces & viewing lawn
      const grassParts: Mesh[] = [];
      for (let t = 0; t < 4; t++) {
        grassParts.push(box(this.scene, `m10_ly_tea_${t}`, 24 - t * 2.4, 1.05 + t * 0.45, 3.4, -7.5 - t * 3.1, 0.48 + t * 0.46, 5.5, 0, Math.PI * 0.5, 0));
      }
      grassParts.push(box(this.scene, "m10_ly_lawn", 14.0, 0.22, 18.0, -5.0, 0.14, 1.0));
      mergePbrParts(grassParts, "m10_ly_grass", pbr.get("pbrV2_grassSlope"), node, 6.5, this.scene, true, true);

      // 4. Kiosk facade + corrugated deep-green roof
      const kiosk = box(this.scene, "m10_ly_kiosk", 6.4, 3.2, 4.8, -3.2, 1.7, 9.2);
      mergePbrParts([kiosk], "m10_ly_kioskWall", pbr.get("pbrV2_buildingFacade"), node, 4.0, this.scene, true, true);
      const kRoof = box(this.scene, "m10_ly_kRoof", 7.6, 0.48, 6.0, -3.2, 3.5, 9.2);
      mergePbrParts(
        [kRoof],
        "m10_ly_kioskRoof",
        pbr.cloneTinted("pbrV2_corrugatedRoof", "teaGreenRoof", "#1F6E42", { roughnessMul: 0.65, metallic: 0.45 }),
        node,
        3.0,
        this.scene,
        true,
        true,
      );

      // 5. Timber viewing deck accent
      const deck = vtx(box(this.scene, "m10_ly_deck", 10.5, 0.35, 5.5, 5.8, 0.25, 8.8), "#92400E");
      mergeParts([deck], "m10_ly_deckMesh", solidMat, node, { receiveShadows: true, castShadows: true, scene: this.scene });
      placeContactAoQuadV2(this.scene, { name: "contactShadow_lyKiosk", width: 7.4, depth: 5.8, x: -3.2, y: 0.12, z: 9.2, parent: node });

      this.makeSign("m10_ly_signKiosk", "luye_tea_kiosk", 6.8, 1.88, node, -3.2, 4.75, 6.2, 0);

      // 3 vibrant tethered hot-air balloons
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

  /** Build & position Zone 3: `台東市南向轉運聚落` (PBR asphalt depot plaza + 4 depots + live beveled `.glb` smart locker + PBR Carp Hill). */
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

      // 1. Weathered dark-charcoal Taiwanese asphalt depot apron (fine grain scale 4.0m!)
      const apron = box(this.scene, "m10_tt_apron", 46, 0.28, 36, 0, -0.02, 0);
      mergePbrParts([apron], "m10_taitung_craft", pbr.get("pbrV2_asphaltApron"), node, 4.0, this.scene, false, true);

      // 2. Concrete expansion-joint apron skirt, sidewalk edge & locker curb pad
      const skirt = box(this.scene, "m10_tt_skirt", 46.6, 6.0, 36.6, 0, -3.12, 0);
      const lockerPad = box(this.scene, "m10_tt_lockerPad", 9.6, 0.14, 5.2, -12.5, 0.08, -9.2);
      const depotWalk = box(this.scene, "m10_tt_depotWalk", 38.0, 0.16, 2.2, 0, 0.06, 4.4);
      mergePbrParts([skirt, lockerPad, depotWalk], "m10_tt_concrete", pbr.get("pbrV2_concretePier"), node, 5.2, this.scene, true, true);

      // 3. Four Safe-Parody Carrier Depot Halls (clean industrial concrete + HORIZONTAL corrugated shutters + canopy overhang!)
      const hallParts: Mesh[] = [];
      const shutterOnlyParts: Mesh[] = [];
      const roofOnlyParts: Mesh[] = [];
      const steelParts: Mesh[] = [];
      const accentParts: Mesh[] = [];

      const depots: readonly { x: number; trim: string; sign: SignTileId }[] = [
        { x: -13.8, trim: "#065F46", sign: "taitung_lynx" },
        { x: -4.6,  trim: "#0F766E", sign: "taitung_zhufeng" },
        { x: 4.6,   trim: "#EA580C", sign: "taitung_dongrong" },
        { x: 13.8,  trim: "#0284C7", sign: "taitung_seagull" },
      ];
      depots.forEach((d, idx) => {
        hallParts.push(box(this.scene, `m10_tt_hall_${idx}`, 8.0, 5.0, 9.0, d.x, 2.5, 9.5));
        // Horizontal roll-up shutters + cantilevered corrugated roof deck
        shutterOnlyParts.push(box(this.scene, `m10_tt_shut_${idx}`, 4.6, 3.1, 0.24, d.x, 1.65, 4.94));
        roofOnlyParts.push(box(this.scene, `m10_tt_roof_${idx}`, 8.6, 0.26, 11.8, d.x, 5.68, 8.1));
        steelParts.push(box(this.scene, `m10_tt_jambL_${idx}`, 0.22, 3.3, 0.36, d.x - 2.4, 1.72, 4.92));
        steelParts.push(box(this.scene, `m10_tt_jambR_${idx}`, 0.22, 3.3, 0.36, d.x + 2.4, 1.72, 4.92));
        steelParts.push(box(this.scene, `m10_tt_hdr_${idx}`, 5.0, 0.24, 0.42, d.x, 3.34, 4.90));
        steelParts.push(box(this.scene, `m10_tt_postL_${idx}`, 0.20, 5.0, 0.20, d.x - 3.85, 2.5, 2.8));
        steelParts.push(box(this.scene, `m10_tt_postR_${idx}`, 0.20, 5.0, 0.20, d.x + 3.85, 2.5, 2.8));
        accentParts.push(vtx(box(this.scene, `m10_tt_fas_${idx}`, 8.5, 0.88, 11.6, d.x, 5.20, 8.15), d.trim));
        placeContactAoQuadV2(this.scene, {
          name: `contactShadow_ttDepot_${idx}`,
          width: 9.0,
          depth: 10.2,
          x: d.x,
          y: 0.12,
          z: 9.3,
          parent: node,
        });
        this.makeSign(`m10_tt_sign_${idx}`, d.sign, 7.6, 2.11, node, d.x, 6.75, 2.55, 0);
      });

      // Rail village canopy roof & steel columns
      roofOnlyParts.push(box(this.scene, "m10_tt_railCanopy", 13.4, 0.32, 4.8, 11.5, 4.15, -9.5));
      for (const px of [6.5, 16.5]) {
        steelParts.push(box(this.scene, `m10_tt_railPost_${px}`, 0.28, 4.1, 0.28, px, 2.05, -9.5));
      }

      mergePbrParts(hallParts, "m10_tt_depotsFacade", pbr.cloneTinted("pbrV2_concreteWall", "depotLightConcrete", "#E4E7EA", { roughnessMul: 0.88 }), node, 4.8, this.scene, true, true);
      mergePbrParts(shutterOnlyParts, "m10_tt_shutters", pbr.get("pbrV2_corrugatedRoof"), node, 2.2, this.scene, true, true, true);
      mergePbrParts(roofOnlyParts, "m10_tt_corrugated", pbr.get("pbrV2_corrugatedRoof"), node, 3.0, this.scene, true, true);
      mergePbrParts(steelParts, "m10_tt_steel", pbr.get("pbrV2_weatheredSteel"), node, 2.2, this.scene, true, true);

      // Painted white 機車格 scooter pickup bay box (flush on apron surface)
      for (const [bx, bz, bw, bd] of [
        [-12.5, -4.4, 6.2, 0.14],
        [-12.5, -6.9, 6.2, 0.14],
        [-15.55, -5.65, 0.14, 2.6],
        [-9.45, -5.65, 0.14, 2.6],
        [-12.5, -5.65, 0.12, 2.5],
      ] as const) {
        accentParts.push(vtx(box(this.scene, `m10_tt_scLine_${bx}_${bz}`, bw, 0.03, bd, bx, 0.14, bz), "#F8FAFC"));
      }
      mergeParts(accentParts, "m10_tt_accents", solidMat, node, { receiveShadows: true, castShadows: true, scene: this.scene });

      // 4. Carp Hill frustum re-skinned onto lush PBR grass slope (`pbrV2_grassSlope`) with real shadows!
      const carpHill = MeshBuilder.CreateCylinder("m10_tt_carpHill", { diameterTop: 9.5, diameterBottom: 26, height: 11.5, tessellation: 14 }, this.scene);
      carpHill.position.set(20.0, 5.2, 19.0);
      mergePbrParts([carpHill], "m10_tt_carpHillPbr", pbr.get("pbrV2_grassSlope"), node, 7.0, this.scene, true, true);

      // Fallback flat box locker (hidden automatically as soon as `jupi_locker_bank.glb` mounts!)
      const fbParts: Mesh[] = [];
      fbParts.push(vtx(box(this.scene, "m10_tt_locker", 7.8, 3.4, 2.6, -12.5, 1.82, -9.2), "#FFF7ED"));
      fbParts.push(vtx(box(this.scene, "m10_tt_lHood", 8.4, 0.65, 3.8, -12.5, 3.65, -8.8), "#EA580C"));
      this.legacyLockerFallbackMesh = mergeParts(fbParts, "m10_tt_lockerFallback", solidMat, node, { receiveShadows: true, castShadows: true, scene: this.scene });

      // Keep canonical emissive nodes present (subtle, tucked cleanly inside kiosk plane if GLB active)
      const glow = vtx(box(this.scene, "m10_tt_lockerGlow", 0.35, 0.35, 0.04, -12.5, 1.65, -9.62), "#FEF3C7");
      glow.material = emisMat;
      glow.parent = node;
      const screen = vtx(box(this.scene, "m10_tt_kioskScreen", 0.32, 0.42, 0.04, -12.3, 1.68, -9.62), "#38BDF8");
      screen.material = emisMat;
      screen.parent = node;

      // Double-sided upright 1:1 橘皮智取店 signboard seated flush atop the orange canopy fascia!
      this.makeSign("m10_tt_signJupi", "taitung_jupi_locker", 7.4, 2.05, node, -12.5, 4.22, -7.25, 0);
      this.makeSign("m10_tt_signRail", "taitung_rail_village", 6.8, 1.88, node, 11.5, 5.25, -7.2, 0);

      // Load beveled Blender smart-locker bank GLB live!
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

  /** Build & position Zone 4: `富岡漁港 (伽藍漁港)` expansion-joint concrete pier, ferry, corrugated shelter & 220V shore power. */
  stageFugangHarborZone(world: World, edgeId = "e_ta11_dulan_fugang", frac = 0.60): M10ZoneAnchor | null {
    const a = this.sampleAnchor(world, edgeId, frac, 22.0);
    if (!a) return null;
    const baseY = a.y + 0.65;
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

      // 2. Concrete seawall skirt + breakwater pillar base
      const skirt = box(this.scene, "m10_fg_skirt", 26.6, 3.0, 34.6, 0, -1.62, 0);
      const bBase = MeshBuilder.CreateCylinder("m10_fg_beaconBase", { diameter: 1.65, height: 5.2, tessellation: 12 }, this.scene);
      bBase.position.set(-11.2, 2.7, 14.5);
      mergePbrParts([skirt, bBase], "m10_fg_seawall", pbr.get("pbrV2_concreteWall"), node, 4.5, this.scene, true, true);

      // 3. Cold-chain pier shelter facade + corrugated steel roof
      const shelter = box(this.scene, "m10_fg_shelter", 9.0, 4.6, 10.5, 5.6, 2.4, 5.2);
      mergePbrParts([shelter], "m10_fg_shelterWall", pbr.get("pbrV2_buildingFacade"), node, 4.8, this.scene, true, true);

      const roof = box(this.scene, "m10_fg_roof", 11.4, 0.45, 12.6, 4.8, 4.95, 5.2);
      mergePbrParts(
        [roof],
        "m10_fg_shelterRoof",
        pbr.cloneTinted("pbrV2_corrugatedRoof", "harborBlueRoof", "#1870A8", { roughnessMul: 0.58, metallic: 0.58 }),
        node,
        3.2,
        this.scene,
        true,
        true,
      );

      // 4. Weathered steel gangway, shore-power post, bollards & ferry hull lower skirt
      const steelParts: Mesh[] = [];
      steelParts.push(box(this.scene, "m10_fg_gangway", 4.8, 0.18, 2.4, -13.8, 0.26, -3.5));
      steelParts.push(box(this.scene, "m10_fg_shorePost", 0.85, 1.95, 0.65, -8.6, 1.12, -2.2));
      for (const bz of [-11.5, -6.5, 2.5, 8.5]) {
        const boll = MeshBuilder.CreateCylinder(`m10_fg_mBoll_${bz}`, { diameter: 0.36, height: 0.65, tessellation: 10 }, this.scene);
        boll.position.set(-12.2, 0.52, bz);
        steelParts.push(boll);
      }
      mergePbrParts(steelParts, "m10_fg_steel", pbr.get("pbrV2_weatheredSteel"), node, 2.2, this.scene, true, true);

      // 5. Inter-Island Ferry (`綠島・蘭嶼交通輪`) with crisp painted marine metal hull & bridge windows!
      const ferryUpper = box(this.scene, "m10_fg_ferryDeck1", 6.8, 2.2, 15.0, -17.8, 2.85, 1.8);
      const ferryBridge = box(this.scene, "m10_fg_ferryBridge", 5.6, 1.9, 7.2, -17.8, 4.85, 4.4);
      mergePbrParts(
        [ferryUpper, ferryBridge],
        "m10_fg_ferryWhite",
        pbr.cloneTinted("pbrV2_vehicleClearcoat", "ferryMarineWhite", "#F2F6FA", { roughnessMul: 0.28, metallic: 0.22 }),
        node,
        4.0,
        this.scene,
        true,
        true,
      );
      const hull = box(this.scene, "m10_fg_ferryHull", 7.4, 2.3, 21.0, -17.8, 0.65, 1.5);
      mergePbrParts(
        [hull],
        "m10_fg_ferryHullPbr",
        pbr.cloneTinted("pbrV2_vehicleClearcoat", "ferryMarineBlue", "#0B78B4", { roughnessMul: 0.30, metallic: 0.32 }),
        node,
        4.5,
        this.scene,
        true,
        true,
      );
      const ferryWin = box(this.scene, "m10_fg_ferryBridgeWin", 5.75, 0.68, 7.32, -17.8, 5.05, 4.4);
      const ferryDeckWin = box(this.scene, "m10_fg_ferryDeckWin", 6.92, 0.56, 12.2, -17.8, 3.05, 1.8);
      mergePbrParts([ferryWin, ferryDeckWin], "m10_fg_ferryGlass", pbr.get("pbrV2_glassRefl"), node, 3.0, this.scene, false, false);

      // 6. Painted accents (yellow safety curb, ferry orange stripe, beacon red top, water plate, shore cable)
      const accentParts: Mesh[] = [];
      accentParts.push(vtx(box(this.scene, "m10_fg_water", 28, 0.14, 44, -26.0, -0.78, 0), "#045E8C"));
      accentParts.push(vtx(box(this.scene, "m10_fg_curb", 0.65, 0.30, 34, -12.6, 0.24, 0), "#FACC15"));
      accentParts.push(vtx(box(this.scene, "m10_fg_ferryStripe", 7.52, 0.44, 21.2, -17.8, 1.62, 1.5), "#F97316"));
      const cable = vtx(MeshBuilder.CreateCylinder("m10_fg_cable", { diameter: 0.09, height: 3.3, tessellation: 8 }, this.scene), "#38BDF8");
      cable.position.set(-6.9, 0.56, -2.2);
      cable.rotation.z = Math.PI * 0.45;
      accentParts.push(cable);
      const bTop = vtx(MeshBuilder.CreateCylinder("m10_fg_beaconTop", { diameter: 1.78, height: 1.8, tessellation: 12 }, this.scene), "#DC2626");
      bTop.position.set(-11.2, 5.8, 14.5);
      accentParts.push(bTop);
      mergeParts(accentParts, "m10_fg_accents", solidMat, node, { receiveShadows: true, castShadows: true, scene: this.scene });

      // Contact AO quads under cold-chain shelter & shore power post
      placeContactAoQuadV2(this.scene, { name: "contactShadow_fgShelter", width: 10.6, depth: 12.0, x: 5.6, y: 0.16, z: 5.2, parent: node });
      placeContactAoQuadV2(this.scene, { name: "contactShadow_fgShore", width: 1.9, depth: 1.6, x: -8.6, y: 0.16, z: -2.2, parent: node });

      const led = vtx(box(this.scene, "m10_fg_shoreLed", 0.55, 0.28, 0.08, -8.6, 1.62, -2.55), "#22D3EE");
      led.material = emisMat;
      led.parent = node;

      this.makeSign("m10_fg_signPier", "fugang_pier", 8.6, 2.38, node, -2.4, 6.95, -1.6, 0);
      this.makeSign("m10_fg_signShore", "fugang_shorepower", 2.8, 0.78, node, -8.6, 2.65, -2.2, 0);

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

  /** Return keepout circles covering all 4 southern aprons so chunkStreamer suppresses grass/trees on concrete. */
  getKeepoutZones(world: World): { x: number; z: number; r: number }[] {
    const out: { x: number; z: number; r: number }[] = [];
    const specs: readonly [string, number, number, number][] = [
      ["e_ta9_chishang_guanshan", 0.35, 17.5, 28],
      ["e_ta9_guanshan_taitung",  0.30, -18.5, 28],
      ["e_conn_south_taitung",    0.88, 16.0, 36],
      ["e_ta11_dulan_fugang",     0.60, 22.0, 30],
      ["e_ta30_east_descent",     0.04, 8.5, 11],
    ];
    for (const [edgeId, frac, lat, r] of specs) {
      const a = this.sampleAnchor(world, edgeId, frac, lat);
      if (a) out.push({ x: a.x, z: a.z, r });
    }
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
  }

  hideAll(): void {
    this.forceVisibleZone = null;
    this.active = false;
    for (const anc of this.anchors.values()) {
      anc.node.setEnabled(false);
    }
  }

  step(dtSec: number, tx: number, tz: number, m10Active: boolean): void {
    this.animTime += Math.max(0, dtSec);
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

    const luye = this.anchors.get("luye_highland");
    if (luye?.node.isEnabled()) {
      this.balloonPivots.forEach((p, idx) => {
        const baseY = idx === 0 ? 12.8 : idx === 1 ? 16.2 : 11.8;
        p.position.y = baseY + Math.sin(this.animTime * 0.65 + idx * 1.9) * 0.42;
      });
    }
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
      heavyCoeRigCount: 0,
    };
  }

  dispose(): void {
    this.lockerGlbHandle?.dispose();
    this.lockerGlbHandle = null;
    this.root.dispose(false, true);
    this.signAtlasTex?.dispose();
    this.signAtlasMat?.dispose();
  }
}
