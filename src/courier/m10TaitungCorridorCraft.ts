/**
 * M10.1 Taitung Southern Extension 3D Craft (`src/courier/m10TaitungCorridorCraft.ts`).
 *
 * Strictly budgeted for zero impact on M1–M9 harnesses:
 *  - **<= 1 lazy material** (`m10_southSignAtlasMat`, allocated ONLY when a southern zone is
 *    staged or the truck approaches within `420 m`).
 *  - **0 new dynamic lights** (`m10LightCount === 0`), **0 shadow casters**.
 *  - Reuses `getWorldSolidVertexMat(scene, false)` & `getWorldEmissiveVertexMat(scene)` (+0 mats!)
 *    for ALL aprons, foundation skirts, granary, tea terraces, hot-air balloons, 4-carrier depots,
 *    橘皮智取店 outward-swinging cubbies, inter-island ferry, and 220V shore-power post.
 *  - Strict **`420 m` LOD culling** per zone (`SOUTHERN_ZONE_LOD_RADIUS_M = 420`).
 *  - Safe-parody brands ONLY (`0` real corporate trademarks), `heavyCoeRigCount === 0`.
 */

import {
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  Scene,
  StandardMaterial,
  TransformNode,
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

const SIGN_UV: Readonly<Record<SignTileId, readonly [number, number, number, number]>> = {
  // 4 cols × 3 rows in 1024×768 canvas -> [u0, u1, vBot, vTop]
  guanshan_lynx:       [0.00, 0.25, 2 / 3, 1.0],
  guanshan_rice:       [0.25, 0.50, 2 / 3, 1.0],
  luye_tea_kiosk:      [0.50, 0.75, 2 / 3, 1.0],
  taitung_lynx:        [0.75, 1.00, 2 / 3, 1.0],
  taitung_zhufeng:     [0.00, 0.25, 1 / 3, 2 / 3],
  taitung_dongrong:    [0.25, 0.50, 1 / 3, 2 / 3],
  taitung_seagull:     [0.50, 0.75, 1 / 3, 2 / 3],
  taitung_jupi_locker: [0.75, 1.00, 1 / 3, 2 / 3],
  taitung_rail_village:[0.00, 0.25, 0.0,   1 / 3],
  fugang_pier:         [0.25, 0.50, 0.0,   1 / 3],
  fugang_shorepower:   [0.50, 0.75, 0.0,   1 / 3],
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
    const isFront = !norm || Math.abs(norm[vi * 3 + 2]!) > 0.7;
    if (isFront) {
      out[i] = u0 + uvs[i]! * (u1 - u0);
      out[i + 1] = vBot + uvs[i + 1]! * (vTop - vBot);
    } else {
      out[i] = u0 + 0.006;
      out[i + 1] = vBot + 0.006;
    }
  }
  mesh.setVerticesData("uv", out);
  return mesh;
}

function mergeParts(parts: Mesh[], name: string, mat: StandardMaterial, parent: TransformNode): Mesh {
  const valid = parts.filter((p) => p.getTotalVertices() > 0);
  const m = Mesh.MergeMeshes(valid, true, true, undefined, false, false);
  if (!m) throw new Error(`m10TaitungCorridorCraft: failed to merge ${name}`);
  m.name = name;
  m.material = mat;
  m.receiveShadows = false;
  m.isPickable = false;
  m.parent = parent;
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
  private animTime = 0;
  private active = false;

  constructor(scene: Scene) {
    this.scene = scene;
    this.root = new TransformNode("m10_taitungCorridorRoot", scene);
  }

  /** Lazily allocate the SINGLE shared M10 sign atlas material (`m10_southSignAtlasMat`, max +1 mat). */
  ensureSignAtlasMat(): StandardMaterial {
    if (this.signAtlasMat) return this.signAtlasMat;
    const W = 1024;
    const H = 768;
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
      const cw = W / 4;
      const ch = H / 3;
      const x = col * cw;
      const y = rowTop * ch;
      ctx.fillStyle = bg;
      ctx.fillRect(x, y, cw, ch);
      ctx.strokeStyle = border;
      ctx.lineWidth = 8;
      ctx.strokeRect(x + 6, y + 6, cw - 12, ch - 12);

      // Top badge strip
      ctx.fillStyle = badgeBg;
      ctx.fillRect(x + 14, y + 16, cw - 28, 48);
      ctx.fillStyle = "#FFFFFF";
      ctx.font = "bold 20px 'Noto Sans TC','PingFang TC',sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(badge, x + cw / 2, y + 40, cw - 36);

      // Main zh-TW headline
      ctx.fillStyle = bg === "#F8FAFC" || bg === "#FFF7ED" ? "#0F172A" : "#FFFFFF";
      ctx.font = "bold 24px 'Noto Sans TC','PingFang TC',sans-serif";
      ctx.fillText(title, x + cw / 2, y + 124, cw - 28);

      // Public address / subtitle
      ctx.fillStyle = bg === "#F8FAFC" || bg === "#FFF7ED" ? "#334155" : "#E2E8F0";
      ctx.font = "600 16px 'Noto Sans TC','PingFang TC',sans-serif";
      ctx.fillText(sub, x + cw / 2, y + 184, cw - 28);
    };

    // Row 0 (top in canvas => vTop=1.0)
    drawCard(0, 0, "#064E3B", "#FACC15", "LYNXHOME EXPRESS", "#10B981", "山貓宅急送 關山所", "關山鎮新福里順興路5之6號");
    drawCard(1, 0, "#78350F", "#FDE68A", "GUANSHAN GRANARY", "#D97706", "關山米倉・環鎮車道", "縱谷良米契作產銷園區");
    drawCard(2, 0, "#14532D", "#86EFAC", "DONGHUA POST · 東33", "#16A34A", "鹿野高台茶農代收亭", "紅烏龍茶園・熱氣球草坡");
    drawCard(3, 0, "#064E3B", "#FACC15", "LYNXHOME EXPRESS", "#10B981", "山貓宅急送 台東所", "台東市中山路187號");

    // Row 1
    drawCard(0, 1, "#134E4A", "#5EEAD4", "ZHUFENG EXPRESS", "#0D9488", "竹風快運 台東營業所", "中興路三段579巷101弄1號");
    drawCard(1, 1, "#7C2D12", "#FDBA74", "DONGRONG FREIGHT", "#EA580C", "東榮貨運 台東營業所", "中興路四段2巷1號");
    drawCard(2, 1, "#0C4A6E", "#7DD3FC", "TAIWAN SEAGULL", "#0284C7", "台灣海鷗通 台東所", "更生路1311巷40號");
    drawCard(3, 1, "#FFF7ED", "#F97316", "JUPI SMART LOCKER", "#EA580C", "橘皮智取店 台東傳廣", "台東市傳廣路451號1樓");

    // Row 2 (bottom in canvas => vBot=0.0)
    drawCard(0, 2, "#451A03", "#FBBF24", "TAITUNG HERITAGE", "#92400E", "台東鐵道藝術村", "舊台東驛・鯉魚山意象");
    drawCard(1, 2, "#075985", "#BAE6FD", "FUGANG HARBOR PIER", "#0284C7", "綠島・蘭嶼冷鏈碼頭", "富岡街297號 伽藍漁港");
    drawCard(2, 2, "#0F172A", "#38BDF8", "220V SHORE POWER", "#0369A1", "岸電預冷 220V", "冷凍-18°C / 0kW 怠速隔離");
    drawCard(3, 2, "#1E293B", "#94A3B8", "SOUTH GATEWAY", "#475569", "台東南向轉運聚落", "安全仿冒品牌・無重型拖頭");

    tex.update(true);
    this.signAtlasTex = tex;

    const mat = new StandardMaterial("m10_southSignAtlasMat", this.scene);
    mat.diffuseTexture = tex;
    mat.emissiveTexture = tex;
    mat.emissiveColor = new Color3(0.52, 0.52, 0.52);
    mat.specularColor = new Color3(0.06, 0.06, 0.06);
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
    const board = MeshBuilder.CreateBox(name, { width: w, height: h, depth: 0.14 }, this.scene);
    applyUvTile(board, tile);
    board.position.set(x, y, z);
    board.rotation.y = rotY;
    board.material = this.ensureSignAtlasMat();
    board.isPickable = false;
    board.receiveShadows = false;
    board.parent = parent;
    return board;
  }

  /** Build & position Zone 1: `關山` (`山貓宅急送 關山營業所` + `關山米倉與環鎮自行車道`). */
  stageGuanshanZone(world: World, edgeId = "e_ta9_chishang_guanshan", frac = 0.35): M10ZoneAnchor | null {
    const a = this.sampleAnchor(world, edgeId, frac, 17.5);
    if (!a) return null;
    const baseY = a.y + 0.65;
    let anc = this.anchors.get("guanshan");
    if (!anc) {
      const node = new TransformNode("m10_zone_guanshan", this.scene);
      node.parent = this.root;
      const solidMat = getWorldSolidVertexMat(this.scene, false);
      const parts: Mesh[] = [];

      // Flat paved apron + -1.8 m foundation skirt
      const apron = vtx(MeshBuilder.CreateBox("m10_gs_apron", { width: 22, height: 0.24, depth: 30 }, this.scene), "#475569");
      apron.position.set(0, -0.02, 0);
      parts.push(apron);
      const skirt = vtx(MeshBuilder.CreateBox("m10_gs_skirt", { width: 22.4, height: 2.0, depth: 30.4 }, this.scene), "#334155");
      skirt.position.set(0, -1.12, 0);
      parts.push(skirt);

      // Painted parking bay border strips
      for (const bx of [-4.2, 0.2, 4.6]) {
        const line = vtx(MeshBuilder.CreateBox(`m10_gs_bay_${bx}`, { width: 0.14, height: 0.03, depth: 7.2 }, this.scene), "#FACC15");
        line.position.set(bx, 0.115, -4.5);
        parts.push(line);
      }

      // 山貓宅急送 關山營業所 depot building + loading canopy
      const hall = vtx(MeshBuilder.CreateBox("m10_gs_hall", { width: 13.5, height: 5.2, depth: 9.2 }, this.scene), "#E2E8F0");
      hall.position.set(2.4, 2.6, 5.2);
      parts.push(hall);
      const fascia = vtx(MeshBuilder.CreateBox("m10_gs_fascia", { width: 14.2, height: 0.9, depth: 12.6 }, this.scene), "#065F46");
      fascia.position.set(2.4, 5.35, 3.8);
      parts.push(fascia);
      const stripe = vtx(MeshBuilder.CreateBox("m10_gs_stripe", { width: 14.3, height: 0.24, depth: 12.7 }, this.scene), "#FACC15");
      stripe.position.set(2.4, 4.92, 3.8);
      parts.push(stripe);
      for (const px of [-3.6, 8.4]) {
        const post = vtx(MeshBuilder.CreateBox(`m10_gs_post_${px}`, { width: 0.28, height: 4.8, depth: 0.28 }, this.scene), "#334155");
        post.position.set(px, 2.4, -2.0);
        parts.push(post);
      }

      // 關山米倉 (gabled rice granary) + golden paddy blocks + bikeway wooden arch
      const granary = vtx(MeshBuilder.CreateBox("m10_gs_granary", { width: 7.0, height: 4.6, depth: 10.0 }, this.scene), "#D6C5A8");
      granary.position.set(-7.2, 2.3, 4.6);
      parts.push(granary);
      const roofL = vtx(MeshBuilder.CreateBox("m10_gs_roofL", { width: 4.6, height: 0.28, depth: 10.8 }, this.scene), "#9A3412");
      roofL.position.set(-8.8, 5.35, 4.6);
      roofL.rotation.z = 0.42;
      parts.push(roofL);
      const roofR = vtx(MeshBuilder.CreateBox("m10_gs_roofR", { width: 4.6, height: 0.28, depth: 10.8 }, this.scene), "#9A3412");
      roofR.position.set(-5.6, 5.35, 4.6);
      roofR.rotation.z = -0.42;
      parts.push(roofR);

      // Rice terrace color blocks beside granary
      const riceA = vtx(MeshBuilder.CreateBox("m10_gs_riceA", { width: 6.4, height: 0.16, depth: 8.5 }, this.scene), "#D4A373");
      riceA.position.set(-7.2, 0.12, -7.2);
      parts.push(riceA);
      const riceB = vtx(MeshBuilder.CreateBox("m10_gs_riceB", { width: 3.0, height: 0.20, depth: 8.0 }, this.scene), "#65A30D");
      riceB.position.set(-8.9, 0.14, -7.2);
      parts.push(riceB);

      // Bikeway wooden arch
      for (const bx of [-5.2, -9.2]) {
        const bp = vtx(MeshBuilder.CreateBox(`m10_gs_barch_${bx}`, { width: 0.28, height: 3.3, depth: 0.28 }, this.scene), "#78350F");
        bp.position.set(bx, 1.65, -12.0);
        parts.push(bp);
      }
      const beam = vtx(MeshBuilder.CreateBox("m10_gs_bbeam", { width: 4.6, height: 0.42, depth: 0.40 }, this.scene), "#92400E");
      beam.position.set(-7.2, 3.35, -12.0);
      parts.push(beam);

      mergeParts(parts, "m10_guanshan_craft", solidMat, node);
      this.makeSign("m10_gs_signDepot", "guanshan_lynx", 7.8, 2.2, node, 2.4, 6.25, -2.55, 0);
      this.makeSign("m10_gs_signGranary", "guanshan_rice", 4.6, 1.45, node, -7.2, 4.15, -12.0, 0);

      anc = { zoneId: "guanshan", node, x: a.x, y: baseY, z: a.z, yaw: a.yaw };
      this.anchors.set("guanshan", anc);
    }
    anc = { ...anc, x: a.x, y: baseY, z: a.z, yaw: a.yaw };
    this.anchors.set("guanshan", anc);
    anc.node.position.set(a.x, baseY, a.z);
    anc.node.rotation.set(0, a.yaw, 0);
    return anc;
  }

  /** Build & position Zone 2: `鹿野高台` (tea terraces, 3 tethered vertex-colored hot-air balloons, tea kiosk). */
  stageLuyeHighlandZone(world: World, edgeId = "e_ta9_guanshan_taitung", frac = 0.30): M10ZoneAnchor | null {
    const a = this.sampleAnchor(world, edgeId, frac, -21.0);
    if (!a) return null;
    const baseY = a.y + 3.4;
    let anc = this.anchors.get("luye_highland");
    if (!anc) {
      const node = new TransformNode("m10_zone_luye_highland", this.scene);
      node.parent = this.root;
      const solidMat = getWorldSolidVertexMat(this.scene, false);
      const parts: Mesh[] = [];

      // Flat highland pull-out apron + -2.2 m foundation skirt
      const apron = vtx(MeshBuilder.CreateBox("m10_ly_apron", { width: 22, height: 0.24, depth: 26 }, this.scene), "#57534E");
      apron.position.set(0, -0.02, 0);
      parts.push(apron);
      const skirt = vtx(MeshBuilder.CreateBox("m10_ly_skirt", { width: 22.4, height: 2.6, depth: 26.4 }, this.scene), "#3F3F46");
      skirt.position.set(0, -1.42, 0);
      parts.push(skirt);

      // Terraced red-oolong green tea slopes rising behind the pull-out
      const teaPalette = ["#3A5A40", "#4D7C0F", "#3F6212", "#65A30D"];
      for (let t = 0; t < 4; t++) {
        const terrace = vtx(
          MeshBuilder.CreateBox(`m10_ly_tea_${t}`, { width: 32 - t * 3.2, height: 1.5 + t * 1.15, depth: 5.5 }, this.scene),
          teaPalette[t % teaPalette.length]!,
        );
        terrace.position.set(-14 - t * 4.4, 0.55 + t * 0.72, 2.0);
        terrace.rotation.y = Math.PI * 0.5;
        parts.push(terrace);
      }

      // Tea-farm wooden kiosk (東華郵務 鹿野高台茶農代收亭)
      const kiosk = vtx(MeshBuilder.CreateBox("m10_ly_kiosk", { width: 6.2, height: 3.1, depth: 4.8 }, this.scene), "#D9B382");
      kiosk.position.set(-2.5, 1.6, 7.2);
      parts.push(kiosk);
      const kRoof = vtx(MeshBuilder.CreateBox("m10_ly_kRoof", { width: 7.4, height: 0.45, depth: 6.0 }, this.scene), "#14532D");
      kRoof.position.set(-2.5, 3.35, 7.2);
      parts.push(kRoof);

      // Viewing deck
      const deck = vtx(MeshBuilder.CreateBox("m10_ly_deck", { width: 11.5, height: 0.35, depth: 6.0 }, this.scene), "#92400E");
      deck.position.set(-9.5, 0.30, -5.0);
      parts.push(deck);

      mergeParts(parts, "m10_luye_craft", solidMat, node);
      this.makeSign("m10_ly_signKiosk", "luye_tea_kiosk", 5.8, 1.85, node, -2.5, 4.35, 4.3, 0);

      // 3 stylized tethered colorful vertex-colored hot-air balloons (+0 extra materials!)
      this.balloonPivots = [];
      const bSpecs: readonly { x: number; y: number; z: number; s: number; cols: readonly string[] }[] = [
        { x: -12.5, y: 11.5, z: 3.5, s: 1.08, cols: ["#DC2626", "#FACC15", "#FFFFFF", "#EF4444", "#F59E0B"] },
        { x: -18.5, y: 14.8, z: -6.0, s: 1.25, cols: ["#0284C7", "#38BDF8", "#FACC15", "#0EA5E9", "#FDE68A"] },
        { x: -9.0,  y: 9.8,  z: 11.5, s: 0.92, cols: ["#10B981", "#FDE047", "#F97316", "#059669", "#FEF08A"] },
      ];
      bSpecs.forEach((bs, idx) => {
        const pivot = new TransformNode(`m10_ly_balloon_${idx}`, this.scene);
        pivot.parent = node;
        pivot.position.set(bs.x, bs.y, bs.z);

        const bp: Mesh[] = [];
        const env = stripeVtx(
          MeshBuilder.CreateSphere(`m10_ly_env_${idx}`, { diameter: 6.2 * bs.s, segments: 12 }, this.scene),
          bs.cols,
        );
        env.scaling.set(0.95, 1.18, 0.95);
        bp.push(env);

        const skirtB = vtx(
          MeshBuilder.CreateCylinder(`m10_ly_cone_${idx}`, { diameterTop: 3.8 * bs.s, diameterBottom: 1.6 * bs.s, height: 2.3 * bs.s, tessellation: 10 }, this.scene),
          bs.cols[0]!,
        );
        skirtB.position.set(0, -3.2 * bs.s, 0);
        bp.push(skirtB);

        const basket = vtx(
          MeshBuilder.CreateBox(`m10_ly_basket_${idx}`, { width: 1.3 * bs.s, height: 1.1 * bs.s, depth: 1.3 * bs.s }, this.scene),
          "#78350F",
        );
        basket.position.set(0, -5.2 * bs.s, 0);
        bp.push(basket);

        // Vertical tether cable reaching lawn below
        const tether = vtx(
          MeshBuilder.CreateCylinder(`m10_ly_tether_${idx}`, { diameter: 0.08, height: bs.y - 3.5, tessellation: 6 }, this.scene),
          "#CBD5E1",
        );
        tether.position.set(0, -5.2 * bs.s - (bs.y - 3.5) * 0.5, 0);
        bp.push(tether);

        mergeParts(bp, `m10_luye_balloonMesh_${idx}`, solidMat, pivot);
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

  /** Build & position Zone 3: `台東市南向轉運聚落` (4-carrier depot cluster + 橘皮智取店 + 鐵道藝術村/鯉魚山). */
  stageTaitungCityZone(world: World, edgeId = "e_conn_south_taitung", frac = 0.88): M10ZoneAnchor | null {
    const a = this.sampleAnchor(world, edgeId, frac, 22.0);
    if (!a) return null;
    const baseY = a.y + 2.4;
    let anc = this.anchors.get("taitung_city_south_hub");
    if (!anc) {
      const node = new TransformNode("m10_zone_taitung_city", this.scene);
      node.parent = this.root;
      const solidMat = getWorldSolidVertexMat(this.scene, false);
      const emisMat = getSharedVertexColorPropMat(this.scene);
      const parts: Mesh[] = [];

      // Wide paved urban gateway apron + -1.8 m foundation skirt
      const apron = vtx(MeshBuilder.CreateBox("m10_tt_apron", { width: 42, height: 0.24, depth: 34 }, this.scene), "#475569");
      apron.position.set(0, -0.02, 0);
      parts.push(apron);
      const skirt = vtx(MeshBuilder.CreateBox("m10_tt_skirt", { width: 42.6, height: 2.0, depth: 34.6 }, this.scene), "#334155");
      skirt.position.set(0, -1.12, 0);
      parts.push(skirt);

      // 4 Safe-Parody Carrier Depot Bays side-by-side
      const depots: readonly { x: number; body: string; trim: string; sign: SignTileId }[] = [
        { x: -13.5, body: "#E2E8F0", trim: "#065F46", sign: "taitung_lynx" },
        { x: -4.5,  body: "#F1F5F9", trim: "#0F766E", sign: "taitung_zhufeng" },
        { x: 4.5,   body: "#E2E8F0", trim: "#EA580C", sign: "taitung_dongrong" },
        { x: 13.5,  body: "#F8FAFC", trim: "#0284C7", sign: "taitung_seagull" },
      ];
      depots.forEach((d, idx) => {
        const b = vtx(MeshBuilder.CreateBox(`m10_tt_hall_${idx}`, { width: 7.8, height: 5.0, depth: 9.0 }, this.scene), d.body);
        b.position.set(d.x, 2.5, 9.5);
        parts.push(b);
        const f = vtx(MeshBuilder.CreateBox(`m10_tt_fas_${idx}`, { width: 8.2, height: 1.0, depth: 11.4 }, this.scene), d.trim);
        f.position.set(d.x, 5.2, 8.2);
        parts.push(f);
        const shutter = vtx(MeshBuilder.CreateBox(`m10_tt_shut_${idx}`, { width: 4.4, height: 3.1, depth: 0.2 }, this.scene), "#94A3B8");
        shutter.position.set(d.x, 1.65, 4.95);
        parts.push(shutter);
        this.makeSign(`m10_tt_sign_${idx}`, d.sign, 7.2, 2.0, node, d.x, 6.25, 2.6, 0);
      });

      // 橘皮智取店 台東傳廣 (台東市傳廣路451號1樓) — outward-swinging cubby doors + painted scooter bay!
      const lockerBody = vtx(MeshBuilder.CreateBox("m10_tt_locker", { width: 7.4, height: 3.4, depth: 2.8 }, this.scene), "#FFF7ED");
      lockerBody.position.set(-12.5, 1.8, -9.2);
      parts.push(lockerBody);
      const lockerHood = vtx(MeshBuilder.CreateBox("m10_tt_lHood", { width: 8.0, height: 0.72, depth: 3.8 }, this.scene), "#EA580C");
      lockerHood.position.set(-12.5, 3.65, -9.0);
      parts.push(lockerHood);
      // Outward-swinging orange cubby doors
      for (let k = 0; k < 3; k++) {
        const door = vtx(MeshBuilder.CreateBox(`m10_tt_cubbyDoor_${k}`, { width: 0.56, height: 0.62, depth: 0.08 }, this.scene), "#F97316");
        door.position.set(-14.6 + k * 1.4, 1.25 + (k % 2) * 0.7, -7.52);
        door.rotation.y = -0.68;
        parts.push(door);
      }
      // Painted orange scooter pickup bay
      const scBay = vtx(MeshBuilder.CreateBox("m10_tt_scBay", { width: 6.4, height: 0.04, depth: 2.6 }, this.scene), "#FDBA74");
      scBay.position.set(-12.5, 0.12, -5.8);
      parts.push(scBay);

      // 鯉魚山 / 台東鐵道藝術村 green hill & station canopy truss backdrop
      const railCanopy = vtx(MeshBuilder.CreateBox("m10_tt_railCanopy", { width: 14.0, height: 0.35, depth: 4.5 }, this.scene), "#78350F");
      railCanopy.position.set(11.0, 4.1, -9.5);
      parts.push(railCanopy);
      for (const px of [5.8, 16.2]) {
        const rp = vtx(MeshBuilder.CreateBox(`m10_tt_railPost_${px}`, { width: 0.26, height: 4.0, depth: 0.26 }, this.scene), "#451A03");
        rp.position.set(px, 2.0, -9.5);
        parts.push(rp);
      }
      const carpHill = vtx(MeshBuilder.CreateCylinder("m10_tt_carpHill", { diameterTop: 9, diameterBottom: 26, height: 10.5, tessellation: 10 }, this.scene), "#166534");
      carpHill.position.set(20.0, 4.8, 19.5);
      parts.push(carpHill);

      mergeParts(parts, "m10_taitung_craft", solidMat, node);

      // Emissive illuminated cubby interior backing (0 dynamic lights!)
      const glow = vtx(MeshBuilder.CreateBox("m10_tt_lockerGlow", { width: 5.8, height: 1.9, depth: 0.1 }, this.scene), "#FEF08A");
      glow.position.set(-12.5, 1.75, -7.76);
      glow.material = emisMat;
      glow.parent = node;

      this.makeSign("m10_tt_signJupi", "taitung_jupi_locker", 7.2, 1.95, node, -12.5, 4.65, -7.3, 0);
      this.makeSign("m10_tt_signRail", "taitung_rail_village", 6.2, 1.75, node, 11.0, 4.85, -7.3, 0);

      anc = { zoneId: "taitung_city_south_hub", node, x: a.x, y: baseY, z: a.z, yaw: a.yaw };
      this.anchors.set("taitung_city_south_hub", anc);
    }
    anc = { ...anc, x: a.x, y: baseY, z: a.z, yaw: a.yaw };
    this.anchors.set("taitung_city_south_hub", anc);
    anc.node.position.set(a.x, baseY, a.z);
    anc.node.rotation.set(0, a.yaw, 0);
    return anc;
  }

  /** Build & position Zone 4: `富岡漁港 (伽藍漁港)` concrete cold-chain pier, ferry & 220V shore-power post. */
  stageFugangHarborZone(world: World, edgeId = "e_ta11_dulan_fugang", frac = 0.60): M10ZoneAnchor | null {
    const a = this.sampleAnchor(world, edgeId, frac, 22.0);
    if (!a) return null;
    const baseY = a.y + 0.65;
    let anc = this.anchors.get("fugang_harbor");
    if (!anc) {
      const node = new TransformNode("m10_zone_fugang_harbor", this.scene);
      node.parent = this.root;
      const solidMat = getWorldSolidVertexMat(this.scene, false);
      const emisMat = getSharedVertexColorPropMat(this.scene);
      const parts: Mesh[] = [];

      // Concrete pier deck (ZERO grass tufts!) + -2.8 m seawall skirt
      const pier = vtx(MeshBuilder.CreateBox("m10_fg_pier", { width: 26, height: 0.30, depth: 34 }, this.scene), "#94A3B8");
      pier.position.set(0, 0.01, 0);
      parts.push(pier);
      const skirt = vtx(MeshBuilder.CreateBox("m10_fg_skirt", { width: 26.6, height: 3.0, depth: 34.6 }, this.scene), "#475569");
      skirt.position.set(0, -1.62, 0);
      parts.push(skirt);

      // Harbor basin water plate beside pier
      const water = vtx(MeshBuilder.CreateBox("m10_fg_water", { width: 28, height: 0.14, depth: 44 }, this.scene), "#0369A1");
      water.position.set(-26.0, -0.78, 0);
      parts.push(water);

      // Pier curb + T2B cold-chain loading bay striping
      const curb = vtx(MeshBuilder.CreateBox("m10_fg_curb", { width: 0.65, height: 0.32, depth: 34 }, this.scene), "#FACC15");
      curb.position.set(-12.6, 0.28, 0);
      parts.push(curb);
      for (const bz of [-6.0, 2.0]) {
        const stripe = vtx(MeshBuilder.CreateBox(`m10_fg_bay_${bz}`, { width: 6.2, height: 0.03, depth: 0.16 }, this.scene), "#38BDF8");
        stripe.position.set(-5.5, 0.175, bz);
        parts.push(stripe);
      }

      // Stylized Inter-Island Ferry (`綠島・蘭嶼交通輪`) moored at pier
      const hull = vtx(MeshBuilder.CreateBox("m10_fg_ferryHull", { width: 7.4, height: 2.3, depth: 21.0 }, this.scene), "#0284C7");
      hull.position.set(-17.8, 0.65, 1.5);
      parts.push(hull);
      const deck1 = vtx(MeshBuilder.CreateBox("m10_fg_ferryDeck1", { width: 6.8, height: 2.2, depth: 15.0 }, this.scene), "#F8FAFC");
      deck1.position.set(-17.8, 2.85, 1.8);
      parts.push(deck1);
      const bridge = vtx(MeshBuilder.CreateBox("m10_fg_ferryBridge", { width: 5.6, height: 1.9, depth: 7.2 }, this.scene), "#E0F2FE");
      bridge.position.set(-17.8, 4.85, 4.4);
      parts.push(bridge);
      const stripeF = vtx(MeshBuilder.CreateBox("m10_fg_ferryStripe", { width: 7.5, height: 0.42, depth: 21.2 }, this.scene), "#F97316");
      stripeF.position.set(-17.8, 1.62, 1.5);
      parts.push(stripeF);
      const gangway = vtx(MeshBuilder.CreateBox("m10_fg_gangway", { width: 5.2, height: 0.18, depth: 2.2 }, this.scene), "#334155");
      gangway.position.set(-13.4, 0.55, -2.5);
      gangway.rotation.z = -0.14;
      parts.push(gangway);

      // 台灣海鷗通 cold-chain pier shelter + 220V shore-power post
      const shelter = vtx(MeshBuilder.CreateBox("m10_fg_shelter", { width: 9.0, height: 4.6, depth: 10.5 }, this.scene), "#E0F2FE");
      shelter.position.set(5.6, 2.4, 5.0);
      parts.push(shelter);
      const roof = vtx(MeshBuilder.CreateBox("m10_fg_roof", { width: 11.4, height: 0.65, depth: 12.6 }, this.scene), "#0369A1");
      roof.position.set(4.8, 4.9, 5.0);
      parts.push(roof);

      const post = vtx(MeshBuilder.CreateBox("m10_fg_shorePost", { width: 0.85, height: 1.95, depth: 0.65 }, this.scene), "#0F172A");
      post.position.set(-8.6, 1.12, -2.2);
      parts.push(post);
      const cable = vtx(MeshBuilder.CreateCylinder("m10_fg_cable", { diameter: 0.10, height: 3.4, tessellation: 6 }, this.scene), "#38BDF8");
      cable.position.set(-6.9, 0.45, -2.2);
      cable.rotation.z = Math.PI * 0.44;
      parts.push(cable);

      // Breakwater red/white beacon pillar (vertex-color only, 0 dynamic lights!)
      const bBase = vtx(MeshBuilder.CreateCylinder("m10_fg_beaconBase", { diameter: 1.6, height: 5.2, tessellation: 8 }, this.scene), "#F8FAFC");
      bBase.position.set(-11.2, 2.7, 14.5);
      parts.push(bBase);
      const bTop = vtx(MeshBuilder.CreateCylinder("m10_fg_beaconTop", { diameter: 1.75, height: 1.8, tessellation: 8 }, this.scene), "#DC2626");
      bTop.position.set(-11.2, 5.8, 14.5);
      parts.push(bTop);

      mergeParts(parts, "m10_fugang_craft", solidMat, node);

      // Emissive 220V shore-power status LED panel (0 dynamic lights!)
      const led = vtx(MeshBuilder.CreateBox("m10_fg_shoreLed", { width: 0.55, height: 0.28, depth: 0.08 }, this.scene), "#22D3EE");
      led.position.set(-8.6, 1.62, -2.55);
      led.material = emisMat;
      led.parent = node;

      this.makeSign("m10_fg_signPier", "fugang_pier", 8.6, 2.2, node, 4.8, 6.25, -1.2, 0);
      this.makeSign("m10_fg_signShore", "fugang_shorepower", 2.4, 0.95, node, -8.6, 2.65, -2.2, 0);

      anc = { zoneId: "fugang_harbor", node, x: a.x, y: baseY, z: a.z, yaw: a.yaw };
      this.anchors.set("fugang_harbor", anc);
    }
    anc = { ...anc, x: a.x, y: baseY, z: a.z, yaw: a.yaw };
    this.anchors.set("fugang_harbor", anc);
    anc.node.position.set(a.x, baseY, a.z);
    anc.node.rotation.set(0, a.yaw, 0);
    return anc;
  }

  /** Ensure all 4 southern extension zones are anchored on the East-Taiwan road graph. */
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

  /** Enforce strict `420 m` LOD culling per zone & animate tethered hot-air balloons gently. */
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

    // Gentle bobbing on Luye hot-air balloons when Luye zone is visible
    const luye = this.anchors.get("luye_highland");
    if (luye?.node.isEnabled()) {
      this.balloonPivots.forEach((p, idx) => {
        const baseY = idx === 0 ? 11.5 : idx === 1 ? 14.8 : 9.8;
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
      heavyCoeRigCount: 0,
    };
  }

  dispose(): void {
    this.root.dispose(false, true);
    this.signAtlasTex?.dispose();
    this.signAtlasMat?.dispose();
  }
}
