/**
 * M10.4 Taitung Southern Extension 3D Craft (`src/courier/m10TaitungCorridorCraft.ts`).
 *
 * Strictly budgeted for zero impact on M1–M9 harnesses:
 *  - **<= 1 lazy material** (`m10_southSignAtlasMat`, 1536×1280 2×6 atlas => 768×213 ≈ 3.60:1
 *    true signboard aspect ratio, generous padding, upright front AND back faces!).
 *  - **0 new dynamic lights** (`m10LightCount === 0`), **0 shadow casters**.
 *  - Reuses `getWorldSolidVertexMat(scene, false)` & `getSharedVertexColorPropMat(scene)` (+0 mats!)
 *    for ALL aprons, skirts, bay doors, granary, tea terraces, 3 complete hot-air balloons with
 *    baskets & tethers, 4-carrier depots, 橘皮智取店 grid cubbies/kiosk/scooter bay, ferry & shore power.
 *  - Strict **`420 m` LOD culling** per zone (`SOUTHERN_ZONE_LOD_RADIUS_M = 420`).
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

// 2 cols × 6 rows in 1536×1280 => each tile 768×213.3 (3.60:1 matching real sign aspect ratios!)
// DynamicTexture invertY=true => rowTop=0 is v=[5/6, 1.0], rowTop=5 is v=[0.0, 1/6].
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

/**
 * Maps BOTH -Z and +Z faces of a thin box upright & unmirrored when viewed from the outside!
 */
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
      // -Z face (viewed looking toward +Z)
      out[i] = u0 + uvs[i]! * (u1 - u0);
      out[i + 1] = vBot + uvs[i + 1]! * (vTop - vBot);
    } else if (nz > 0.7) {
      // +Z face (viewed looking toward -Z): flip u/v so CreateBox back face reads upright & left-to-right!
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

      // Top badge strip with generous padding
      ctx.fillStyle = badgeBg;
      ctx.fillRect(x + 22, y + 18, cw - 44, 42);
      ctx.fillStyle = "#FFFFFF";
      ctx.font = "bold 24px 'Noto Sans TC','PingFang TC',sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(badge, x + cw / 2, y + 39, cw - 68);

      // Main zh-TW headline (1:1 crisp, unstretched)
      const lightBg = bg === "#F8FAFC" || bg === "#FFF7ED";
      ctx.fillStyle = lightBg ? "#0F172A" : "#FFFFFF";
      ctx.font = "bold 54px 'Noto Sans TC','PingFang TC',sans-serif";
      ctx.fillText(title, x + cw / 2, y + 114, cw - 56);

      // Public address / subtitle
      ctx.fillStyle = lightBg ? "#334155" : "#E2E8F0";
      ctx.font = "600 26px 'Noto Sans TC','PingFang TC',sans-serif";
      ctx.fillText(sub, x + cw / 2, y + 174, cw - 56);
    };

    // 2 cols × 6 rows (1:1 native ratio ~3.60:1!)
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
    mat.emissiveColor = new Color3(0.55, 0.55, 0.55);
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

  /** Build & position Zone 1: `關山` (`山貓宅急送 關山營業所` + roll-up bay door + `關山米倉` + golden paddy). */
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

      // Flat paved apron + -2.2 m foundation skirt
      const apron = vtx(MeshBuilder.CreateBox("m10_gs_apron", { width: 28, height: 0.24, depth: 32 }, this.scene), "#475569");
      apron.position.set(-1.5, -0.02, 0);
      parts.push(apron);
      const skirt = vtx(MeshBuilder.CreateBox("m10_gs_skirt", { width: 28.4, height: 2.2, depth: 32.4 }, this.scene), "#334155");
      skirt.position.set(-1.5, -1.22, 0);
      parts.push(skirt);

      // Painted parking bay border strips
      for (const bx of [-3.6, 0.8, 5.2]) {
        const line = vtx(MeshBuilder.CreateBox(`m10_gs_bay_${bx}`, { width: 0.14, height: 0.03, depth: 7.4 }, this.scene), "#FACC15");
        line.position.set(bx, 0.115, -4.4);
        parts.push(line);
      }

      // 山貓宅急送 關山營業所 depot building + loading canopy + roll-up bay door slats!
      const hall = vtx(MeshBuilder.CreateBox("m10_gs_hall", { width: 13.5, height: 5.2, depth: 9.2 }, this.scene), "#E2E8F0");
      hall.position.set(2.8, 2.6, 5.2);
      parts.push(hall);
      // Roll-up shutter frame & corrugated horizontal slats on the loading wall (z = 0.56)
      for (const dx of [0.2, 5.4]) {
        const frame = vtx(MeshBuilder.CreateBox(`m10_gs_dframe_${dx}`, { width: 4.8, height: 3.4, depth: 0.18 }, this.scene), "#1E293B");
        frame.position.set(dx, 1.8, 0.55);
        parts.push(frame);
        for (let sl = 0; sl < 6; sl++) {
          const slat = vtx(MeshBuilder.CreateBox(`m10_gs_slat_${dx}_${sl}`, { width: 4.3, height: 0.36, depth: 0.12 }, this.scene), sl % 2 === 0 ? "#CBD5E1" : "#94A3B8");
          slat.position.set(dx, 0.45 + sl * 0.48, 0.48);
          parts.push(slat);
        }
        const dock = vtx(MeshBuilder.CreateBox(`m10_gs_dock_${dx}`, { width: 5.0, height: 0.22, depth: 0.9 }, this.scene), "#FACC15");
        dock.position.set(dx, 0.20, 0.15);
        parts.push(dock);
      }
      const fascia = vtx(MeshBuilder.CreateBox("m10_gs_fascia", { width: 14.2, height: 0.9, depth: 12.6 }, this.scene), "#065F46");
      fascia.position.set(2.8, 5.35, 3.8);
      parts.push(fascia);
      const stripe = vtx(MeshBuilder.CreateBox("m10_gs_stripe", { width: 14.3, height: 0.24, depth: 12.7 }, this.scene), "#FACC15");
      stripe.position.set(2.8, 4.92, 3.8);
      parts.push(stripe);
      for (const px of [-3.2, 8.8]) {
        const post = vtx(MeshBuilder.CreateBox(`m10_gs_post_${px}`, { width: 0.28, height: 4.8, depth: 0.28 }, this.scene), "#334155");
        post.position.set(px, 2.4, -2.0);
        parts.push(post);
      }

      // 關山米倉 (gabled timber/terracotta granary) + golden paddy blocks + bikeway wooden arch
      const granary = vtx(MeshBuilder.CreateBox("m10_gs_granary", { width: 7.4, height: 4.6, depth: 10.2 }, this.scene), "#E5D3B3");
      granary.position.set(-8.6, 2.3, 4.2);
      parts.push(granary);
      const gDoor = vtx(MeshBuilder.CreateBox("m10_gs_gDoor", { width: 2.6, height: 2.8, depth: 0.16 }, this.scene), "#78350F");
      gDoor.position.set(-8.6, 1.5, -0.92);
      parts.push(gDoor);
      const roofL = vtx(MeshBuilder.CreateBox("m10_gs_roofL", { width: 4.8, height: 0.28, depth: 11.0 }, this.scene), "#9A3412");
      roofL.position.set(-10.3, 5.35, 4.2);
      roofL.rotation.z = 0.42;
      parts.push(roofL);
      const roofR = vtx(MeshBuilder.CreateBox("m10_gs_roofR", { width: 4.8, height: 0.28, depth: 11.0 }, this.scene), "#9A3412");
      roofR.position.set(-6.9, 5.35, 4.2);
      roofR.rotation.z = -0.42;
      parts.push(roofR);

      // Golden rice paddy color blocks & bund beside granary
      const riceA = vtx(MeshBuilder.CreateBox("m10_gs_riceA", { width: 7.6, height: 0.18, depth: 9.2 }, this.scene), "#EAB308");
      riceA.position.set(-8.8, 0.12, -6.8);
      parts.push(riceA);
      const riceB = vtx(MeshBuilder.CreateBox("m10_gs_riceB", { width: 3.4, height: 0.20, depth: 8.6 }, this.scene), "#84CC16");
      riceB.position.set(-10.6, 0.15, -6.8);
      parts.push(riceB);

      // Bikeway wooden arch
      for (const bx of [-6.4, -10.8]) {
        const bp = vtx(MeshBuilder.CreateBox(`m10_gs_barch_${bx}`, { width: 0.28, height: 3.3, depth: 0.28 }, this.scene), "#78350F");
        bp.position.set(bx, 1.65, -12.4);
        parts.push(bp);
      }
      const beam = vtx(MeshBuilder.CreateBox("m10_gs_bbeam", { width: 5.0, height: 0.42, depth: 0.40 }, this.scene), "#92400E");
      beam.position.set(-8.6, 3.35, -12.4);
      parts.push(beam);

      mergeParts(parts, "m10_guanshan_craft", solidMat, node);
      // 3.60:1 aspect ratio matching atlas tile exactly!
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

  /** Build & position Zone 2: `鹿野高台` (emerald tea terraces, sky-framed 3 balloons with full baskets & tethers, kiosk). */
  stageLuyeHighlandZone(world: World, edgeId = "e_ta9_guanshan_taitung", frac = 0.30): M10ZoneAnchor | null {
    // Open highland plateau offset with generous sky clearance behind the 3 balloons!
    const a = this.sampleAnchor(world, edgeId, frac, -18.5);
    if (!a) return null;
    const baseY = a.y + 6.8;
    let anc = this.anchors.get("luye_highland");
    if (!anc) {
      const node = new TransformNode("m10_zone_luye_highland", this.scene);
      node.parent = this.root;
      const solidMat = getWorldSolidVertexMat(this.scene, false);
      const parts: Mesh[] = [];

      // Flat highland pull-out terrace + -8.5 m retaining skirt grounded cleanly into the slope
      const apron = vtx(MeshBuilder.CreateBox("m10_ly_apron", { width: 24, height: 0.28, depth: 30 }, this.scene), "#57534E");
      apron.position.set(0, -0.02, 0);
      parts.push(apron);
      const skirt = vtx(MeshBuilder.CreateBox("m10_ly_skirt", { width: 24.4, height: 9.0, depth: 30.4 }, this.scene), "#44403C");
      skirt.position.set(0, -4.62, 0);
      parts.push(skirt);

      // Emerald terraced red-oolong tea hedges flanking the highland lawn
      const teaPalette = ["#15803D", "#16A34A", "#22C55E", "#4D7C0F"];
      for (let t = 0; t < 4; t++) {
        const terrace = vtx(
          MeshBuilder.CreateBox(`m10_ly_tea_${t}`, { width: 24 - t * 2.4, height: 1.05 + t * 0.45, depth: 3.4 }, this.scene),
          teaPalette[t % teaPalette.length]!,
        );
        terrace.position.set(-7.5 - t * 3.1, 0.48 + t * 0.46, 5.5);
        terrace.rotation.y = Math.PI * 0.5;
        parts.push(terrace);
      }

      // Grass viewing lawn beside the 東33 road edge
      const lawn = vtx(MeshBuilder.CreateBox("m10_ly_lawn", { width: 14.0, height: 0.22, depth: 18.0 }, this.scene), "#4D7C0F");
      lawn.position.set(-5.0, 0.14, 1.0);
      parts.push(lawn);

      // Tea-farm wooden kiosk (東華郵務 鹿野高台茶農代收亭)
      const kiosk = vtx(MeshBuilder.CreateBox("m10_ly_kiosk", { width: 6.4, height: 3.2, depth: 4.8 }, this.scene), "#E5D3B3");
      kiosk.position.set(-3.2, 1.7, 9.2);
      parts.push(kiosk);
      const kRoof = vtx(MeshBuilder.CreateBox("m10_ly_kRoof", { width: 7.6, height: 0.48, depth: 6.0 }, this.scene), "#14532D");
      kRoof.position.set(-3.2, 3.5, 9.2);
      parts.push(kRoof);

      // Wooden viewing deck along open edge
      const deck = vtx(MeshBuilder.CreateBox("m10_ly_deck", { width: 10.5, height: 0.35, depth: 5.5 }, this.scene), "#92400E");
      deck.position.set(5.8, 0.25, 8.8);
      parts.push(deck);

      mergeParts(parts, "m10_luye_craft", solidMat, node);
      this.makeSign("m10_ly_signKiosk", "luye_tea_kiosk", 6.8, 1.88, node, -3.2, 4.75, 6.2, 0);

      // 3 stylized tethered colorful vertex-colored hot-air balloons ALL elevated clear of terrain with COMPLETE baskets & tethers (+0 mats!)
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
        const env = stripeVtx(
          MeshBuilder.CreateSphere(`m10_ly_env_${idx}`, { diameter: 6.0 * bs.s, segments: 12 }, this.scene),
          bs.cols,
        );
        env.scaling.set(0.95, 1.18, 0.95);
        bp.push(env);

        const skirtB = vtx(
          MeshBuilder.CreateCylinder(`m10_ly_cone_${idx}`, { diameterTop: 3.6 * bs.s, diameterBottom: 1.5 * bs.s, height: 2.2 * bs.s, tessellation: 10 }, this.scene),
          bs.cols[0]!,
        );
        skirtB.position.set(0, -3.1 * bs.s, 0);
        bp.push(skirtB);

        // Complete wicker basket + 4 corner rigging struts + tether cable down to plateau!
        const basket = vtx(
          MeshBuilder.CreateBox(`m10_ly_basket_${idx}`, { width: 1.35 * bs.s, height: 1.15 * bs.s, depth: 1.35 * bs.s }, this.scene),
          "#92400E",
        );
        basket.position.set(0, -5.25 * bs.s, 0);
        bp.push(basket);

        for (const cx of [-0.55, 0.55]) {
          for (const cz of [-0.55, 0.55]) {
            const rope = vtx(
              MeshBuilder.CreateCylinder(`m10_ly_rope_${idx}_${cx}_${cz}`, { diameter: 0.06, height: 1.45 * bs.s, tessellation: 6 }, this.scene),
              "#E2E8F0",
            );
            rope.position.set(cx * bs.s, -4.3 * bs.s, cz * bs.s);
            bp.push(rope);
          }
        }

        const tetherLen = Math.max(2.0, bs.y - 5.25 * bs.s);
        const tether = vtx(
          MeshBuilder.CreateCylinder(`m10_ly_tether_${idx}`, { diameter: 0.08, height: tetherLen, tessellation: 6 }, this.scene),
          "#E2E8F0",
        );
        tether.position.set(0, -5.25 * bs.s - tetherLen * 0.5, 0);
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

  /** Build & position Zone 3: `台東市南向轉運聚落` (elevated flat plaza clearing mountain toe + 4 depots + upgraded 橘皮智取店). */
  stageTaitungCityZone(world: World, edgeId = "e_conn_south_taitung", frac = 0.88): M10ZoneAnchor | null {
    const a = this.sampleAnchor(world, edgeId, frac, 16.0);
    if (!a) return null;
    // Elevated cleanly above the hillside toe so zero dark terrain slices across 台灣海鷗通 / 台東鐵道藝術村!
    const baseY = a.y + 4.4;
    let anc = this.anchors.get("taitung_city_south_hub");
    if (!anc) {
      const node = new TransformNode("m10_zone_taitung_city", this.scene);
      node.parent = this.root;
      const solidMat = getWorldSolidVertexMat(this.scene, false);
      const emisMat = getSharedVertexColorPropMat(this.scene);
      const parts: Mesh[] = [];

      // Wide paved urban gateway apron + -5.6 m foundation skirt
      const apron = vtx(MeshBuilder.CreateBox("m10_tt_apron", { width: 46, height: 0.28, depth: 36 }, this.scene), "#475569");
      apron.position.set(0, -0.02, 0);
      parts.push(apron);
      const skirt = vtx(MeshBuilder.CreateBox("m10_tt_skirt", { width: 46.6, height: 6.0, depth: 36.6 }, this.scene), "#334155");
      skirt.position.set(0, -3.12, 0);
      parts.push(skirt);

      // 4 Safe-Parody Carrier Depot Bays side-by-side (clean unoccluded frontage!)
      const depots: readonly { x: number; body: string; trim: string; sign: SignTileId }[] = [
        { x: -13.8, body: "#E2E8F0", trim: "#065F46", sign: "taitung_lynx" },
        { x: -4.6,  body: "#F1F5F9", trim: "#0F766E", sign: "taitung_zhufeng" },
        { x: 4.6,   body: "#E2E8F0", trim: "#EA580C", sign: "taitung_dongrong" },
        { x: 13.8,  body: "#F8FAFC", trim: "#0284C7", sign: "taitung_seagull" },
      ];
      depots.forEach((d, idx) => {
        const b = vtx(MeshBuilder.CreateBox(`m10_tt_hall_${idx}`, { width: 8.0, height: 5.0, depth: 9.0 }, this.scene), d.body);
        b.position.set(d.x, 2.5, 9.5);
        parts.push(b);
        const f = vtx(MeshBuilder.CreateBox(`m10_tt_fas_${idx}`, { width: 8.4, height: 0.95, depth: 11.4 }, this.scene), d.trim);
        f.position.set(d.x, 5.2, 8.2);
        parts.push(f);
        const shutter = vtx(MeshBuilder.CreateBox(`m10_tt_shut_${idx}`, { width: 4.6, height: 3.1, depth: 0.2 }, this.scene), "#94A3B8");
        shutter.position.set(d.x, 1.65, 4.95);
        parts.push(shutter);
        this.makeSign(`m10_tt_sign_${idx}`, d.sign, 7.6, 2.11, node, d.x, 6.75, 2.55, 0);
      });

      // Upgraded 橘皮智取店 台東傳廣 (台東市傳廣路451號1樓):
      // grid dividers + recessed glowing cubbies + open parcel inside cubby + touchscreen kiosk + painted white 機車格!
      const lockerBody = vtx(MeshBuilder.CreateBox("m10_tt_locker", { width: 7.8, height: 3.4, depth: 2.6 }, this.scene), "#FFF7ED");
      lockerBody.position.set(-12.5, 1.82, -9.2);
      parts.push(lockerBody);
      const lockerHood = vtx(MeshBuilder.CreateBox("m10_tt_lHood", { width: 8.4, height: 0.65, depth: 3.8 }, this.scene), "#EA580C");
      lockerHood.position.set(-12.5, 3.65, -8.8);
      parts.push(lockerHood);

      // 3D locker compartment grid dividers (vertical & horizontal orange-grey mullions on +Z face z=-7.82)
      for (let c = 0; c <= 4; c++) {
        const divV = vtx(MeshBuilder.CreateBox(`m10_tt_divV_${c}`, { width: 0.08, height: 2.1, depth: 0.14 }, this.scene), "#C2410C");
        divV.position.set(-15.5 + c * 1.45, 1.82, -7.82);
        parts.push(divV);
      }
      for (let r = 0; r <= 3; r++) {
        const divH = vtx(MeshBuilder.CreateBox(`m10_tt_divH_${r}`, { width: 5.9, height: 0.08, depth: 0.14 }, this.scene), "#C2410C");
        divH.position.set(-12.6, 0.78 + r * 0.68, -7.82);
        parts.push(divH);
      }
      // Outward-swinging orange cubby doors + parcel sitting inside open cubby
      for (let k = 0; k < 2; k++) {
        const dx = -14.78 + k * 2.9;
        const dy = 1.15 + k * 0.68;
        const door = vtx(MeshBuilder.CreateBox(`m10_tt_cubbyDoor_${k}`, { width: 0.64, height: 0.56, depth: 0.06 }, this.scene), "#F97316");
        door.position.set(dx + 0.34, dy, -7.52);
        door.rotation.y = -0.82;
        parts.push(door);
      }
      const parcelBox = vtx(MeshBuilder.CreateBox("m10_tt_cubbyParcel", { width: 0.44, height: 0.34, depth: 0.40 }, this.scene), "#D97706");
      parcelBox.position.set(-14.78, 1.06, -7.86);
      parts.push(parcelBox);

      // Touchscreen kiosk column right beside cubby bank
      const kioskPed = vtx(MeshBuilder.CreateBox("m10_tt_kioskPed", { width: 0.72, height: 2.0, depth: 0.42 }, this.scene), "#1E293B");
      kioskPed.position.set(-9.15, 1.12, -7.82);
      parts.push(kioskPed);

      // Painted white 機車格 scooter pickup bay box (flush on apron surface)
      for (const [bx, bz, bw, bd] of [
        [-12.5, -4.4, 6.2, 0.14],
        [-12.5, -6.9, 6.2, 0.14],
        [-15.55, -5.65, 0.14, 2.6],
        [-9.45, -5.65, 0.14, 2.6],
        [-12.5, -5.65, 0.12, 2.5],
      ] as const) {
        const line = vtx(MeshBuilder.CreateBox(`m10_tt_scLine_${bx}_${bz}`, { width: bw, height: 0.03, depth: bd }, this.scene), "#F8FAFC");
        line.position.set(bx, 0.14, bz);
        parts.push(line);
      }

      // 台東鐵道藝術村 canopy truss & 鯉魚山 green crest
      const railCanopy = vtx(MeshBuilder.CreateBox("m10_tt_railCanopy", { width: 13.0, height: 0.35, depth: 4.5 }, this.scene), "#78350F");
      railCanopy.position.set(11.5, 4.1, -9.5);
      parts.push(railCanopy);
      for (const px of [6.5, 16.5]) {
        const rp = vtx(MeshBuilder.CreateBox(`m10_tt_railPost_${px}`, { width: 0.26, height: 4.0, depth: 0.26 }, this.scene), "#451A03");
        rp.position.set(px, 2.0, -9.5);
        parts.push(rp);
      }
      const carpHill = vtx(MeshBuilder.CreateCylinder("m10_tt_carpHill", { diameterTop: 9, diameterBottom: 26, height: 11.5, tessellation: 10 }, this.scene), "#166534");
      carpHill.position.set(20.0, 5.2, 19.0);
      parts.push(carpHill);

      mergeParts(parts, "m10_taitung_craft", solidMat, node);

      // Emissive illuminated cubby backing + kiosk touchscreen (0 dynamic lights!)
      const glow = vtx(MeshBuilder.CreateBox("m10_tt_lockerGlow", { width: 5.8, height: 2.0, depth: 0.08 }, this.scene), "#FEF3C7");
      glow.position.set(-12.6, 1.82, -7.88);
      glow.material = emisMat;
      glow.parent = node;
      const screen = vtx(MeshBuilder.CreateBox("m10_tt_kioskScreen", { width: 0.50, height: 0.68, depth: 0.05 }, this.scene), "#38BDF8");
      screen.position.set(-9.15, 1.56, -7.58);
      screen.material = emisMat;
      screen.parent = node;

      // Double-sided upright 1:1 橘皮智取店 sign (facing BOTH -Z and +Z upright!)
      this.makeSign("m10_tt_signJupi", "taitung_jupi_locker", 7.4, 2.05, node, -12.5, 4.98, -7.2, 0);
      this.makeSign("m10_tt_signRail", "taitung_rail_village", 6.8, 1.88, node, 11.5, 5.25, -7.2, 0);

      anc = { zoneId: "taitung_city_south_hub", node, x: a.x, y: baseY, z: a.z, yaw: a.yaw };
      this.anchors.set("taitung_city_south_hub", anc);
    }
    anc = { ...anc, x: a.x, y: baseY, z: a.z, yaw: a.yaw };
    this.anchors.set("taitung_city_south_hub", anc);
    anc.node.position.set(a.x, baseY, a.z);
    anc.node.rotation.set(0, a.yaw, 0);
    return anc;
  }

  /** Build & position Zone 4: `富岡漁港 (伽藍漁港)` concrete cold-chain pier, ferry, clean 220V shore-power cable & unoccluded sign. */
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

      // Concrete pier deck (ZERO grass tufts!) + -3.0 m seawall skirt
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

      // Yellow pier edge safety curb (NO stray cyan bar behind rear wheels!)
      const curb = vtx(MeshBuilder.CreateBox("m10_fg_curb", { width: 0.65, height: 0.30, depth: 34 }, this.scene), "#FACC15");
      curb.position.set(-12.6, 0.24, 0);
      parts.push(curb);

      // Stylized Inter-Island Ferry (`綠島・蘭嶼交通輪`) moored cleanly at pier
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
      // Gangway ramp seated flush onto the pier concrete curb
      const gangway = vtx(MeshBuilder.CreateBox("m10_fg_gangway", { width: 4.8, height: 0.16, depth: 2.4 }, this.scene), "#334155");
      gangway.position.set(-13.8, 0.26, -3.5);
      parts.push(gangway);

      // 台灣海鷗通 cold-chain pier shelter + centered unoccluded gantry sign posts
      const shelter = vtx(MeshBuilder.CreateBox("m10_fg_shelter", { width: 9.0, height: 4.6, depth: 10.5 }, this.scene), "#E0F2FE");
      shelter.position.set(5.6, 2.4, 5.2);
      parts.push(shelter);
      const roof = vtx(MeshBuilder.CreateBox("m10_fg_roof", { width: 11.4, height: 0.65, depth: 12.6 }, this.scene), "#0369A1");
      roof.position.set(4.8, 4.9, 5.2);
      parts.push(roof);

      // Single clean 220V shore-power post & single taut cable to T2B reefer side
      const post = vtx(MeshBuilder.CreateBox("m10_fg_shorePost", { width: 0.85, height: 1.95, depth: 0.65 }, this.scene), "#0F172A");
      post.position.set(-8.6, 1.12, -2.2);
      parts.push(post);
      const cable = vtx(MeshBuilder.CreateCylinder("m10_fg_cable", { diameter: 0.09, height: 3.3, tessellation: 6 }, this.scene), "#38BDF8");
      cable.position.set(-6.9, 0.56, -2.2);
      cable.rotation.z = Math.PI * 0.45;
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

      // Centered, lifted, 100% unoccluded gantry sign (3.60:1 aspect!)
      this.makeSign("m10_fg_signPier", "fugang_pier", 8.6, 2.38, node, -2.4, 6.95, -1.6, 0);
      this.makeSign("m10_fg_signShore", "fugang_shorepower", 2.8, 0.78, node, -8.6, 2.65, -2.2, 0);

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
      // Still 4 right A-pillar sightline clearance at e_ta30_east_descent frac=0.04
      ["e_ta30_east_descent",     0.04, 8.5, 11],
    ];
    for (const [edgeId, frac, lat, r] of specs) {
      const a = this.sampleAnchor(world, edgeId, frac, lat);
      if (a) out.push({ x: a.x, z: a.z, r });
    }
    return out;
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
      heavyCoeRigCount: 0,
    };
  }

  dispose(): void {
    this.root.dispose(false, true);
    this.signAtlasTex?.dispose();
    this.signAtlasMat?.dispose();
  }
}
