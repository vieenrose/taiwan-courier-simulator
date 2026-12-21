/**
 * M4.1–M4.2 Shared Cockpit & East-Taiwan Landmark Atlas (`m4_cockpit_landmark_atlas`).
 *
 * Packs ALL new M4 cockpit gauges, steering emblem, scooter LCD speedo, GPS screen,
 * dashboard grain, and all 3 East-Taiwan landmark surface tiles into ONE single
 * 1024×1024 DynamicTexture + ONE StandardMaterial (`+1` material total across M4.1+M4.2!):
 *
 *   Row 0 (y: 0..256):
 *     - `cab_cluster_gauges`    [0..512, 0..256]    (LHD speedo/tacho/temp/signals)
 *     - `steering_hub_emblem`   [512..768, 0..256]  (safe-parody 山貓 steering horn pad)
 *     - `scooter_speedo`        [768..1024, 0..256] (T0 125cc LCD speedo pod)
 *   Row 1 (y: 256..512):
 *     - `wiper_trim`            [0..256, 256..384]  (anodized wiper blade/arm)
 *     - `cab_dash_grain`        [256..512, 256..384](molded slate dashboard skin)
 *     - `mirror_housing`        [512..768, 256..384](wing mirror shell trim)
 *     - `gps_mini_map`          [768..1024, 256..512](East-Taiwan corridor nav display)
 *     - `harbor_crane_red`      [0..512, 384..512]  (red/white gantry steel truss)
 *     - `boat_hull_white`       [512..768, 384..512](Taiwanese billfish boat hull trim)
 *   Row 2 (y: 512..768):
 *     - `container_side_blue`   [0..512, 512..768]  (ocean-teal shipping container)
 *     - `container_side_orange` [512..1024, 512..768](terracotta shipping container)
 *   Row 3 (y: 768..1024):
 *     - `lighthouse_stripe`     [0..256, 768..1024] (花蓮港 red/white beacon tower)
 *     - `paddy_golden_waves`    [256..512, 768..1024](池上 golden rice paddy waves)
 *     - `pastoral_sign_chishang`[512..768, 768..1024](池上 奉茶樹 wooden sign)
 *     - `auction_sign_chenggong`[768..1024, 768..1024](成功漁港 鏢旗魚拍賣 sign)
 */

import {
  Color3,
  DynamicTexture,
  Mesh,
  Scene,
  StandardMaterial,
} from "@babylonjs/core";

export type M4AtlasRegionId =
  | "cab_cluster_gauges"
  | "steering_hub_emblem"
  | "scooter_speedo"
  | "wiper_trim"
  | "cab_dash_grain"
  | "mirror_housing"
  | "gps_mini_map"
  | "harbor_crane_red"
  | "boat_hull_white"
  | "container_side_blue"
  | "container_side_orange"
  | "lighthouse_stripe"
  | "paddy_golden_waves"
  | "pastoral_sign_chishang"
  | "auction_sign_chenggong";

export interface M4UvRect {
  readonly u0: number;
  readonly u1: number;
  readonly vTop: number;
  readonly vBot: number;
}

const TEX_W = 1024;
const TEX_H = 1024;

function pxRect(x0: number, y0: number, x1: number, y1: number): M4UvRect {
  return {
    u0: x0 / TEX_W + 0.002,
    u1: x1 / TEX_W - 0.002,
    vTop: 1 - y0 / TEX_H - 0.002,
    vBot: 1 - y1 / TEX_H + 0.002,
  };
}

export const M4_ATLAS_RECTS: Readonly<Record<M4AtlasRegionId, M4UvRect>> = {
  cab_cluster_gauges: pxRect(0, 0, 512, 256),
  steering_hub_emblem: pxRect(512, 0, 768, 256),
  scooter_speedo: pxRect(768, 0, 1024, 256),
  wiper_trim: pxRect(0, 256, 256, 384),
  cab_dash_grain: pxRect(256, 256, 512, 384),
  mirror_housing: pxRect(512, 256, 768, 384),
  gps_mini_map: pxRect(768, 256, 1024, 512),
  harbor_crane_red: pxRect(0, 384, 512, 512),
  boat_hull_white: pxRect(512, 384, 768, 512),
  container_side_blue: pxRect(0, 512, 512, 768),
  container_side_orange: pxRect(512, 512, 1024, 768),
  lighthouse_stripe: pxRect(0, 768, 256, 1024),
  paddy_golden_waves: pxRect(256, 768, 512, 1024),
  pastoral_sign_chishang: pxRect(512, 768, 768, 1024),
  auction_sign_chenggong: pxRect(768, 768, 1024, 1024),
};

const ATLAS_BY_SCENE = new WeakMap<Scene, M4CockpitLandmarkAtlas>();

function paintDial(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  maxLabel: string,
  unit: string,
  needleDeg: number,
  accent: string,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = "#0F172A";
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = "#475569";
  ctx.stroke();

  // Ticks
  for (let i = 0; i <= 10; i++) {
    const a = (135 + i * 27) * (Math.PI / 180);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (r - 18), cy + Math.sin(a) * (r - 18));
    ctx.lineTo(cx + Math.cos(a) * (r - 7), cy + Math.sin(a) * (r - 7));
    ctx.strokeStyle = i >= 8 ? "#EF4444" : "#E2E8F0";
    ctx.lineWidth = i % 2 === 0 ? 4 : 2;
    ctx.stroke();
  }

  // Needle
  const na = needleDeg * (Math.PI / 180);
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(na) * (r - 22), cy + Math.sin(na) * (r - 22));
  ctx.strokeStyle = accent;
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 9, 0, Math.PI * 2);
  ctx.fillStyle = "#CBD5E1";
  ctx.fill();

  ctx.fillStyle = "#94A3B8";
  ctx.font = "bold 16px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(unit, cx, cy + 32);
  ctx.fillStyle = "#F8FAFC";
  ctx.font = "bold 13px monospace";
  ctx.fillText(maxLabel, cx, cy + 52);
  ctx.restore();
}

function paintContainer(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  baseHex: string,
  darkHex: string,
  logoText: string,
): void {
  ctx.save();
  ctx.translate(ox, oy);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 256);
  for (let x = 16; x < 496; x += 24) {
    ctx.fillStyle = darkHex;
    ctx.fillRect(x, 12, 8, 232);
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    ctx.fillRect(x + 8, 12, 5, 232);
  }
  ctx.strokeStyle = darkHex;
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, 502, 246);
  // Corner castings
  ctx.fillStyle = "#334155";
  for (const [cx, cy] of [[0, 0], [488, 0], [0, 232], [488, 232]] as const) {
    ctx.fillRect(cx, cy, 24, 24);
  }
  ctx.fillStyle = "#F8FAFC";
  ctx.font = "bold 46px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(logoText, 256, 128);
  ctx.restore();
}

function paintM4Atlas(tex: DynamicTexture): void {
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = "#1E293B";
  ctx.fillRect(0, 0, TEX_W, TEX_H);

  // 1. LHD Cab Instrument Cluster [0..512, 0..256]
  {
    ctx.save();
    ctx.fillStyle = "#0B1218";
    ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, 500, 244);

    // Top blinker & headlight indicator row
    ctx.fillStyle = "#22C55E";
    ctx.font = "bold 28px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("◀", 170, 40);
    ctx.fillText("▶", 342, 40);
    ctx.fillStyle = "#38BDF8";
    ctx.font = "bold 18px sans-serif";
    ctx.fillText("HEADLIGHT · ODO 14286", 256, 36);

    paintDial(ctx, 130, 148, 86, "120", "km/h", 242, "#38BDF8");
    paintDial(ctx, 382, 148, 86, "6000", "RPM", 205, "#F97316");

    // Center digital readout bar
    ctx.fillStyle = "#111C28";
    ctx.fillRect(218, 92, 76, 114);
    ctx.strokeStyle = "#38BDF8";
    ctx.lineWidth = 2;
    ctx.strokeRect(218, 92, 76, 114);
    ctx.fillStyle = "#6FE6BC";
    ctx.font = "bold 26px monospace";
    ctx.fillText("D3", 256, 128);
    ctx.fillStyle = "#F8FAFC";
    ctx.font = "bold 16px monospace";
    ctx.fillText("52", 256, 158);
    ctx.fillStyle = "#94A3B8";
    ctx.font = "bold 12px monospace";
    ctx.fillText("FUEL 78%", 256, 188);
    ctx.restore();
  }

  // 2. Steering Hub Emblem [512..768, 0..256]
  {
    ctx.save();
    ctx.translate(512, 0);
    ctx.fillStyle = "#1F262E";
    ctx.fillRect(0, 0, 256, 256);
    ctx.beginPath();
    ctx.arc(128, 128, 94, 0, Math.PI * 2);
    ctx.fillStyle = "#2A333D";
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = "#64748B";
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(128, 128, 52, 0, Math.PI * 2);
    ctx.fillStyle = "#0F766E";
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = "#FDE68A";
    ctx.stroke();
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 38px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("山貓", 128, 128);
    ctx.restore();
  }

  // 3. T0 125cc Scooter LCD Speedo [768..1024, 0..256]
  {
    ctx.save();
    ctx.translate(768, 0);
    ctx.fillStyle = "#141A21";
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = "#1E3A5F";
    ctx.fillRect(22, 34, 212, 188);
    ctx.strokeStyle = "#94A3B8";
    ctx.lineWidth = 8;
    ctx.strokeRect(22, 34, 212, 188);
    ctx.fillStyle = "#BAE6FD";
    ctx.font = "bold 88px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("24", 128, 118);
    ctx.fillStyle = "#E0F2FE";
    ctx.font = "bold 20px sans-serif";
    ctx.fillText("km/h · E [■■■■■] F", 128, 182);
    ctx.fillStyle = "#22C55E";
    ctx.font = "bold 18px sans-serif";
    ctx.fillText("東華郵務 125", 128, 60);
    ctx.restore();
  }

  // 4. Wiper trim [0..256, 256..384]
  ctx.fillStyle = "#1E242B";
  ctx.fillRect(0, 256, 256, 128);
  ctx.fillStyle = "#3B4450";
  ctx.fillRect(0, 304, 256, 18);

  // 5. Cab dash grain [256..512, 256..384]
  ctx.fillStyle = "#2A323B";
  ctx.fillRect(256, 256, 256, 128);
  for (let i = 0; i < 320; i++) {
    ctx.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.035)" : "rgba(0,0,0,0.08)";
    ctx.fillRect(256 + ((i * 37) % 254), 256 + ((i * 53) % 126), 4, 2);
  }
  ctx.fillStyle = "#3B4652";
  ctx.fillRect(256, 256, 256, 10);

  // 6. Mirror housing + reflective sky-silver glass [512..768, 256..384]
  {
    ctx.save();
    ctx.translate(512, 256);
    ctx.fillStyle = "#1C242C";
    ctx.fillRect(0, 0, 256, 128);
    const mg = ctx.createLinearGradient(0, 0, 256, 128);
    mg.addColorStop(0, "#CBE4F6");
    mg.addColorStop(0.55, "#8AB4D0");
    mg.addColorStop(1, "#4E6F88");
    ctx.fillStyle = mg;
    ctx.fillRect(14, 14, 228, 100);
    ctx.strokeStyle = "#CBD5E1";
    ctx.lineWidth = 6;
    ctx.strokeRect(10, 10, 236, 108);
    ctx.restore();
  }

  // 7. GPS Mini-Map [768..1024, 256..512]
  {
    ctx.save();
    ctx.translate(768, 256);
    ctx.fillStyle = "#0F1E2E";
    ctx.fillRect(0, 0, 256, 256);
    // Pacific ocean on right (east)
    ctx.fillStyle = "#164E63";
    ctx.fillRect(156, 0, 100, 256);
    // Valley terrain
    ctx.fillStyle = "#1E3A2F";
    ctx.fillRect(0, 0, 156, 256);
    // Route lines 台9 & 台11 & 台30
    ctx.strokeStyle = "#38BDF8";
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(148, 20);
    ctx.lineTo(140, 240);
    ctx.stroke();
    ctx.strokeStyle = "#FACC15";
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(64, 20);
    ctx.lineTo(72, 240);
    ctx.stroke();
    ctx.strokeStyle = "#FB923C";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(68, 130);
    ctx.lineTo(144, 152);
    ctx.stroke();
    // Arrow marker
    ctx.fillStyle = "#22C55E";
    ctx.beginPath();
    ctx.moveTo(142, 118);
    ctx.lineTo(156, 142);
    ctx.lineTo(128, 142);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#F8FAFC";
    ctx.font = "bold 18px sans-serif";
    ctx.fillText("花東配送 GPS", 14, 28);
    ctx.font = "bold 14px monospace";
    ctx.fillStyle = "#6FE6BC";
    ctx.fillText("台9 / 台11 / 台30", 14, 240);
    ctx.restore();
  }

  // 8. Harbor Crane Red Truss [0..512, 384..512]
  ctx.fillStyle = "#C8372D";
  ctx.fillRect(0, 384, 512, 128);
  ctx.fillStyle = "#F8FAFC";
  for (let x = 0; x < 512; x += 64) {
    ctx.fillRect(x, 384, 22, 128);
  }

  // 9. Boat Hull White/Teal [512..768, 384..512]
  ctx.fillStyle = "#F1F5F9";
  ctx.fillRect(512, 384, 256, 128);
  ctx.fillStyle = "#0369A1";
  ctx.fillRect(512, 466, 256, 46);
  ctx.fillStyle = "#EA580C";
  ctx.fillRect(512, 452, 256, 14);

  // 10-11. Shipping Containers
  paintContainer(ctx, 0, 512, "#0E7490", "#084D61", "海鷗航運 GULL");
  paintContainer(ctx, 512, 512, "#D95F28", "#9A3D15", "東華貨櫃 PORT");

  // 12. 花蓮港紅燈塔 Red/White Stripes [0..256, 768..1024]
  {
    ctx.save();
    ctx.translate(0, 768);
    for (let y = 0; y < 256; y += 64) {
      ctx.fillStyle = (y / 64) % 2 === 0 ? "#DC2626" : "#F8FAFC";
      ctx.fillRect(0, y, 256, 64);
    }
    ctx.fillStyle = "#1E293B";
    ctx.fillRect(108, 18, 40, 28);
    ctx.fillRect(108, 146, 40, 28);
    ctx.restore();
  }

  // 13. 池上黃金稻浪 Golden Paddy Waves [256..512, 768..1024]
  {
    ctx.save();
    ctx.translate(256, 768);
    ctx.fillStyle = "#B8A938";
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 16) {
      ctx.fillStyle = (y / 16) % 2 === 0 ? "#D4BE45" : "#8FA634";
      ctx.fillRect(0, y, 256, 10);
      ctx.fillStyle = "rgba(255,248,180,0.28)";
      ctx.fillRect(0, y, 256, 3);
    }
    ctx.restore();
  }

  // 14. 池上奉茶樹 Pastoral Sign [512..768, 768..1024]
  {
    ctx.save();
    ctx.translate(512, 768);
    ctx.fillStyle = "#7C5230";
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = "#FDE68A";
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, 236, 236);
    ctx.fillStyle = "#FEF3C7";
    ctx.font = "bold 40px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("池上稻浪", 128, 92);
    ctx.font = "bold 36px sans-serif";
    ctx.fillText("奉茶樹", 128, 148);
    ctx.fillStyle = "#D4BE45";
    ctx.font = "bold 18px sans-serif";
    ctx.fillText("CHISHANG PADDIES", 128, 200);
    ctx.restore();
  }

  // 15. 成功漁港 Auction Sign [768..1024, 768..1024]
  {
    ctx.save();
    ctx.translate(768, 768);
    ctx.fillStyle = "#0C4A6E";
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = "#38BDF8";
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, 236, 236);
    ctx.fillStyle = "#F8FAFC";
    ctx.font = "bold 38px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("成功漁港", 128, 86);
    ctx.fillStyle = "#7DD3FC";
    ctx.font = "bold 28px sans-serif";
    ctx.fillText("鏢旗魚拍賣", 128, 140);
    ctx.fillStyle = "#FDE68A";
    ctx.font = "bold 20px monospace";
    ctx.fillText("-18.0°C 冷鏈場", 128, 198);
    ctx.restore();
  }

  tex.update(true);
}

export class M4CockpitLandmarkAtlas {
  readonly texture: DynamicTexture;
  readonly material: StandardMaterial;

  constructor(scene: Scene) {
    this.texture = new DynamicTexture("m4_cockpit_landmark_atlas_tex", { width: TEX_W, height: TEX_H }, scene, true);
    this.texture.hasAlpha = false;
    this.texture.anisotropicFilteringLevel = 8;
    paintM4Atlas(this.texture);

    const mat = new StandardMaterial("m4_cockpit_landmark_atlas", scene);
    mat.diffuseTexture = this.texture;
    mat.emissiveTexture = this.texture;
    mat.emissiveColor = new Color3(0.55, 0.55, 0.55);
    mat.specularColor = new Color3(0.12, 0.12, 0.14);
    mat.specularPower = 24;
    mat.backFaceCulling = false;
    mat.metadata = { atlas: "m4_cockpit_landmark_atlas" };
    this.material = mat;
  }

  static forScene(scene: Scene): M4CockpitLandmarkAtlas {
    let atlas = ATLAS_BY_SCENE.get(scene);
    if (!atlas) {
      atlas = new M4CockpitLandmarkAtlas(scene);
      ATLAS_BY_SCENE.set(scene, atlas);
    }
    return atlas;
  }

  applyUv(mesh: Mesh, regionId: M4AtlasRegionId): Mesh {
    const r = M4_ATLAS_RECTS[regionId];
    const uvs = mesh.getVerticesData("uv");
    if (uvs) {
      const out = new Float32Array(uvs.length);
      for (let i = 0; i < uvs.length; i += 2) {
        out[i] = r.u0 + uvs[i]! * (r.u1 - r.u0);
        out[i + 1] = r.vBot + uvs[i + 1]! * (r.vTop - r.vBot);
      }
      mesh.setVerticesData("uv", out);
    }
    return mesh;
  }

  applyUvFrontZ(mesh: Mesh, regionId: M4AtlasRegionId, w: number, h: number): Mesh {
    const r = M4_ATLAS_RECTS[regionId];
    const pos = mesh.getVerticesData("position");
    const norm = mesh.getVerticesData("normal");
    const uvs = mesh.getVerticesData("uv");
    if (!pos || !norm || !uvs) return this.applyUv(mesh, regionId);
    const out = new Float32Array(uvs.length);
    for (let i = 0; i < pos.length / 3; i++) {
      const nz = norm[i * 3 + 2]!;
      if (nz < -0.7) {
        const px = pos[i * 3]!;
        const py = pos[i * 3 + 1]!;
        const un = Math.max(0, Math.min(1, (px + w * 0.5) / w));
        const vn = Math.max(0, Math.min(1, (py + h * 0.5) / h));
        out[i * 2] = r.u0 + un * (r.u1 - r.u0);
        out[i * 2 + 1] = r.vBot + vn * (r.vTop - r.vBot);
      } else {
        out[i * 2] = (r.u0 + r.u1) * 0.5;
        out[i * 2 + 1] = (r.vBot + r.vTop) * 0.5;
      }
    }
    mesh.setVerticesData("uv", out);
    return mesh;
  }

  dispose(): void {
    this.material.dispose();
    this.texture.dispose();
  }
}
