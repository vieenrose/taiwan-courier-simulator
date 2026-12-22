/**
 * M3.0 Shared World & Prop Decal Atlas (`m3_world_atlas`).
 *
 * Packs ALL new M3.0 decals into ONE single 1024×1024 DynamicTexture + ONE
 * StandardMaterial (`+1` material total across the entire M3.0 milestone!):
 *
 * UV Layout (cols × rows, pixel coordinates, y=0 at top of canvas -> v=0 top in applyM3AtlasUv):
 *   Row 0 (y: 0..256):
 *     - MOTC Green Highway Directional Sign (`⬆ 瑞穗 玉里 台9線 | ➡ 光豐公路 193縣道`) [0..512, 0..192]
 *     - Scooter Taiwan License Plate `M3-819`                                        [512..768, 0..128]
 *     - Scooter Rubber Footboard Mat (ribbed charcoal)                               [768..1024, 0..128]
 *     - Scooter Safe Parody Livery Emblem (`東華郵務`)                               [512..1024, 128..256]
 *   Row 1 (y: 256..512):
 *     - Glazed `8-TWELVE 便利通` Warm-Lit Interior Drink Cooler & Shelves            [0..512, 256..512]
 *     - Glazed `8-TWELVE 便利通` Storefront Promo Posters / Glass Doors              [512..1024, 256..512]
 *   Row 2 (y: 512..1024) — 4 Unique Smart-Locker Column Faces (ZERO duplicate A1–A8!):
 *     - `locker_L` (L01–L08, orange return bank)                                     [0..256, 512..1024]
 *     - `locker_A` (A01–A08, cream bank A)                                           [256..512, 512..1024]
 *     - `locker_B` (B01–B08, cream bank B)                                           [512..768, 512..1024]
 *     - `locker_M` (M13–M20, center overflow bank M)                                 [768..1024, 512..1024]
 *   Active Door Slot `M19` inside Motc unused strip:                                 [0..256, 192..256]
 *   Storm-drain grate (`水溝蓋`) texture strip:                                      [256..512, 192..256]
 */

import {
  Color3,
  DynamicTexture,
  Mesh,
  Scene,
  StandardMaterial,
} from "@babylonjs/core";

export type M3AtlasRegionId =
  | "motc_guangfu_sign"
  | "scooter_plate"
  | "scooter_mat"
  | "scooter_livery"
  | "cvs_cooler_interior"
  | "cvs_glass_posters"
  | "locker_L"
  | "locker_A"
  | "locker_B"
  | "locker_M"
  | "locker_door_M19"
  | "storm_drain_grate";

export interface M3UvRect {
  /** Pixel rect [x0, y0, x1, y1] on 1024×1024 canvas (y0=0 top). */
  readonly u0: number;
  readonly u1: number;
  readonly vTop: number;
  readonly vBot: number;
}

const TEX_W = 1024;
const TEX_H = 1024;

function pxRect(x0: number, y0: number, x1: number, y1: number): M3UvRect {
  return {
    u0: x0 / TEX_W + 0.002,
    u1: x1 / TEX_W - 0.002,
    // Babylon DynamicTexture invertY=true: canvas y=0 -> v=1, canvas y=H -> v=0
    vTop: 1 - y0 / TEX_H - 0.002,
    vBot: 1 - y1 / TEX_H + 0.002,
  };
}

export const M3_ATLAS_RECTS: Readonly<Record<M3AtlasRegionId, M3UvRect>> = {
  motc_guangfu_sign: pxRect(0, 0, 512, 192),
  scooter_plate: pxRect(512, 0, 768, 128),
  scooter_mat: pxRect(768, 0, 1024, 128),
  scooter_livery: pxRect(512, 128, 1024, 256),
  locker_door_M19: pxRect(0, 192, 256, 256),
  storm_drain_grate: pxRect(256, 192, 512, 256),
  cvs_cooler_interior: pxRect(0, 256, 512, 512),
  cvs_glass_posters: pxRect(512, 256, 1024, 512),
  locker_L: pxRect(0, 512, 256, 1024),
  locker_A: pxRect(256, 512, 512, 1024),
  locker_B: pxRect(512, 512, 768, 1024),
  locker_M: pxRect(768, 512, 1024, 1024),
};

const ATLAS_BY_SCENE = new WeakMap<Scene, M3WorldAtlas>();

function drawLockerBank(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  w: number,
  h: number,
  bgHex: string,
  borderHex: string,
  tagBgHex: string,
  tagTextHex: string,
  prefix: string,
  startNum: number,
  rows = 4,
  cols = 2,
  openSlotLabel?: string,
): void {
  ctx.save();
  ctx.translate(ox, oy);
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, w, h);
  const cw = w / cols;
  const ch = h / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const slotNum = startNum + r * cols + c;
      const label = `${prefix}${String(slotNum).padStart(2, "0")}`;
      const x = c * cw;
      const y = r * ch;

      if (openSlotLabel && label === openSlotLabel) {
        // M5.0: Leave recessed cavity blank for the real in-place 3D open M19 cubby! (NO flat [已開門] duplicate!)
        ctx.fillStyle = "#CBD5E1";
        ctx.fillRect(x + 3, y + 3, cw - 6, ch - 6);
        ctx.strokeStyle = "#64748B";
        ctx.lineWidth = 4;
        ctx.strokeRect(x + 3, y + 3, cw - 6, ch - 6);
        continue;
      }

      // Subtle door recess border
      ctx.strokeStyle = borderHex;
      ctx.lineWidth = 4;
      ctx.strokeRect(x + 3, y + 3, cw - 6, ch - 6);

      // Unique high-contrast slot badge (L01..L08, A01..A08, B01..B08, M13..M20)
      ctx.fillStyle = tagBgHex;
      ctx.fillRect(x + 12, y + 14, 58, 28);
      ctx.fillStyle = tagTextHex;
      ctx.font = "bold 20px monospace";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(label, x + 17, y + 29);

      // Recessed door pull handle / lock cylinder
      ctx.fillStyle = prefix === "L" ? "#9A3412" : "#64748B";
      ctx.fillRect(x + cw - 20, y + ch * 0.42, 10, 32);
      ctx.fillStyle = "#E2E8F0";
      ctx.fillRect(x + cw - 17, y + ch * 0.42 + 6, 4, 12);
    }
  }
  // Base kickplate dark shadow line at bottom
  ctx.fillStyle = "rgba(30,36,42,0.22)";
  ctx.fillRect(0, h - 14, w, 14);
  ctx.restore();
}

function paintM3WorldAtlas(tex: DynamicTexture): void {
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = "#1E293B";
  ctx.fillRect(0, 0, TEX_W, TEX_H);

  // 1. MOTC Green Highway Directional Sign [0..512, 0..192]
  //    `⬆ 瑞穗 玉里 台9線 | ➡ 光豐公路 193縣道`
  {
    ctx.save();
    ctx.fillStyle = "#0B5D3B";
    ctx.fillRect(0, 0, 512, 192);
    ctx.strokeStyle = "#F8FAFC";
    ctx.lineWidth = 7;
    ctx.strokeRect(8, 8, 496, 176);

    // Center white divider line
    ctx.fillStyle = "#F8FAFC";
    ctx.fillRect(268, 22, 4, 148);

    // Left panel: straight ahead `⬆ 瑞穗 玉里 台9線`
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 36px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("⬆ 瑞穗  玉里", 138, 72);
    // Provincial highway shield `台9`
    ctx.fillStyle = "#0A4A9C";
    ctx.beginPath();
    ctx.moveTo(98, 98);
    ctx.lineTo(178, 98);
    ctx.lineTo(164, 152);
    ctx.lineTo(138, 166);
    ctx.lineTo(112, 152);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#FFFFFF";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 28px sans-serif";
    ctx.fillText("台9", 138, 138);

    // Right panel: turn right `➡ 光豐公路 193縣道`
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 32px sans-serif";
    ctx.fillText("➡ 光豐公路", 386, 72);
    ctx.fillStyle = "#FACC15";
    ctx.fillRect(318, 102, 136, 46);
    ctx.fillStyle = "#0F172A";
    ctx.font = "bold 26px sans-serif";
    ctx.fillText("193縣道", 386, 135);
    ctx.restore();
  }

  // 2. Active Locker Door Label `M19` [0..256, 192..256]
  //    M6.0: Match closed neighbors M13–M18/M20 with neutral powder-coated steel door &
  //    compact top-left blue badge (`~38% × 22%`) + small right pull handle!
  {
    ctx.save();
    ctx.translate(0, 192);
    ctx.fillStyle = "#F7F4EE";
    ctx.fillRect(0, 0, 256, 64);
    ctx.strokeStyle = "#D4CEC2";
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 252, 60);
    // Compact top-left `#0284C7` blue badge (`~38%` width × `22%` height)
    ctx.fillStyle = "#0284C7";
    ctx.fillRect(22, 6, 98, 14);
    ctx.save();
    ctx.translate(71, 13.5);
    // Compensate for 4:1 atlas strip mapped to tall portrait locker door (0.29 × 0.525)
    ctx.scale(2.8, 1.0);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 11px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("M19", 0, 0);
    ctx.restore();
    // Subtle recessed door pull handle / lock cylinder on right edge (matches neighbors)
    ctx.fillStyle = "#64748B";
    ctx.fillRect(222, 24, 14, 16);
    ctx.fillStyle = "#E2E8F0";
    ctx.fillRect(226, 27, 6, 7);
    ctx.restore();
  }

  // 3. Storm-drain grate (`水溝蓋`) strip [256..512, 192..256]
  {
    ctx.save();
    ctx.translate(256, 192);
    ctx.fillStyle = "#6B7280";
    ctx.fillRect(0, 0, 256, 64);
    ctx.strokeStyle = "#374151";
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 252, 60);
    ctx.fillStyle = "#1F2937";
    for (let x = 14; x < 246; x += 18) {
      ctx.fillRect(x, 12, 8, 40);
    }
    ctx.restore();
  }

  // 4. Scooter White Taiwan License Plate `M3-819` [512..768, 0..128]
  {
    ctx.save();
    ctx.translate(512, 0);
    ctx.fillStyle = "#F8FAFC";
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = "#1E293B";
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, 240, 112);
    ctx.fillStyle = "#0F172A";
    ctx.font = "bold 56px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("M3-819", 128, 70);
    ctx.restore();
  }

  // 5. Scooter Ribbed Rubber Footboard Mat [768..1024, 0..128]
  {
    ctx.save();
    ctx.translate(768, 0);
    ctx.fillStyle = "#242A30";
    ctx.fillRect(0, 0, 256, 128);
    for (let y = 10; y < 120; y += 16) {
      ctx.fillStyle = "#39424B";
      ctx.fillRect(10, y, 236, 7);
      ctx.fillStyle = "#171B1F";
      ctx.fillRect(10, y + 7, 236, 5);
    }
    ctx.restore();
  }

  // 6. Scooter Safe Parody Livery Emblem (`東華郵務`) [512..1024, 128..256]
  {
    ctx.save();
    ctx.translate(512, 128);
    ctx.fillStyle = "#2D8E62";
    ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = "#F7E9BC";
    ctx.fillRect(0, 96, 512, 18);
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 114, 512, 8);
    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    ctx.arc(76, 54, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#1F6E4C";
    ctx.font = "bold 36px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("郵", 76, 56);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 46px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("東華郵務 速配", 126, 52);
    ctx.fillStyle = "#FEF3C7";
    ctx.font = "bold 18px sans-serif";
    ctx.fillText("FORMOSA POST EXPRESS", 128, 82);
    ctx.restore();
  }

  // 7. Glazed `8-TWELVE 便利通` Warm-Lit Interior Drink Cooler & Shelves [0..512, 256..512]
  {
    ctx.save();
    ctx.translate(0, 256);
    // Warm sunlit interior cream backing
    ctx.fillStyle = "#FFF7E6";
    ctx.fillRect(0, 0, 512, 256);
    // Top warm LED light valance + convenience store stripe bands
    ctx.fillStyle = "#0F766E";
    ctx.fillRect(0, 0, 512, 22);
    ctx.fillStyle = "#F97316";
    ctx.fillRect(0, 22, 512, 12);
    ctx.fillStyle = "#DC2626";
    ctx.fillRect(0, 34, 512, 6);

    // 4 backlit glass-door drink coolers filled with colorful bottle rows
    const bottleColors = ["#2563EB", "#DC2626", "#16A34A", "#F59E0B", "#0EA5E9", "#FDE047", "#A855F7", "#F8FAFC"];
    for (let d = 0; d < 4; d++) {
      const dx = 16 + d * 122;
      ctx.fillStyle = "#E0F2FE";
      ctx.fillRect(dx, 50, 112, 186);
      ctx.strokeStyle = "#94A3B8";
      ctx.lineWidth = 5;
      ctx.strokeRect(dx, 50, 112, 186);

      // 5 shelf rows of chilled bottles/cans
      for (let r = 0; r < 5; r++) {
        const sy = 64 + r * 34;
        for (let b = 0; b < 6; b++) {
          ctx.fillStyle = bottleColors[(d * 3 + r * 2 + b) % bottleColors.length]!;
          ctx.fillRect(dx + 8 + b * 16, sy + 2, 12, 22);
          ctx.fillStyle = "rgba(255,255,255,0.45)";
          ctx.fillRect(dx + 10 + b * 16, sy + 4, 3, 14);
        }
        ctx.fillStyle = "#CBD5E1";
        ctx.fillRect(dx + 4, sy + 25, 104, 4);
      }
      // Subtle vertical cooler handle
      ctx.fillStyle = "#475569";
      ctx.fillRect(dx + 96, 118, 6, 46);
    }
    // Lower kick strip
    ctx.fillStyle = "#334155";
    ctx.fillRect(0, 240, 512, 16);
    ctx.restore();
  }

  // 8. Glazed `8-TWELVE 便利通` Storefront Glass Doors & Warm Promo Posters [512..1024, 256..512]
  {
    ctx.save();
    ctx.translate(512, 256);
    // Warm backlit interior glow visible behind glass
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, "#FEF3C7");
    g.addColorStop(0.55, "#FDE68A");
    g.addColorStop(1, "#CBD5E1");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 256);

    // Classic 3-stripe convenience-store glass band
    ctx.fillStyle = "#0F766E";
    ctx.fillRect(0, 122, 512, 14);
    ctx.fillStyle = "#F97316";
    ctx.fillRect(0, 136, 512, 10);
    ctx.fillStyle = "#DC2626";
    ctx.fillRect(0, 146, 512, 6);

    // Storefront promo posters (Left: coffee, Right: cold-chain pickup)
    ctx.fillStyle = "#FFFBEB";
    ctx.fillRect(28, 34, 110, 82);
    ctx.strokeStyle = "#F97316";
    ctx.lineWidth = 4;
    ctx.strokeRect(28, 34, 110, 82);
    ctx.fillStyle = "#78350F";
    ctx.font = "bold 22px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("現煮咖啡", 83, 68);
    ctx.fillStyle = "#DC2626";
    ctx.font = "bold 24px sans-serif";
    ctx.fillText("買一送一", 83, 100);

    ctx.fillStyle = "#ECFEFF";
    ctx.fillRect(374, 34, 110, 82);
    ctx.strokeStyle = "#0284C7";
    ctx.lineWidth = 4;
    ctx.strokeRect(374, 34, 110, 82);
    ctx.fillStyle = "#0369A1";
    ctx.font = "bold 22px sans-serif";
    ctx.fillText("低溫取貨", 429, 68);
    ctx.fillStyle = "#0F766E";
    ctx.font = "bold 22px sans-serif";
    ctx.fillText("24H 開放", 429, 100);

    // Center automatic sliding glass door aluminum mullions + diagonal sky sheen
    ctx.strokeStyle = "#94A3B8";
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 502, 246);
    ctx.fillStyle = "#64748B";
    ctx.fillRect(164, 0, 10, 256);
    ctx.fillRect(252, 0, 8, 256);
    ctx.fillRect(338, 0, 10, 256);
    // Crisp white specular diagonal glass reflection
    ctx.fillStyle = "rgba(255,255,255,0.22)";
    ctx.beginPath();
    ctx.moveTo(60, 0);
    ctx.lineTo(120, 0);
    ctx.lineTo(40, 256);
    ctx.lineTo(-10, 256);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(290, 0);
    ctx.lineTo(350, 0);
    ctx.lineTo(270, 256);
    ctx.lineTo(210, 256);
    ctx.closePath();
    ctx.fill();

    // Bottom aluminum kickplate
    ctx.fillStyle = "#475569";
    ctx.fillRect(0, 232, 512, 24);
    ctx.restore();
  }

  // 9. 4 Unique Smart-Locker Columns (ZERO duplicate A1–A8 or closed M19!)
  drawLockerBank(ctx, 0, 512, 256, 512, "#F06423", "#C44A12", "#FFFFFF", "#C44A12", "L", 1, 4, 2);
  drawLockerBank(ctx, 256, 512, 256, 512, "#F7F4EE", "#D4CEC2", "#F06423", "#FFFFFF", "A", 1, 4, 2);
  drawLockerBank(ctx, 512, 512, 256, 512, "#F7F4EE", "#D4CEC2", "#F06423", "#FFFFFF", "B", 1, 4, 2);
  drawLockerBank(ctx, 768, 512, 256, 512, "#F7F4EE", "#D4CEC2", "#0284C7", "#FFFFFF", "M", 13, 4, 2, "M19");

  tex.update(true);
}

export class M3WorldAtlas {
  readonly texture: DynamicTexture;
  readonly material: StandardMaterial;

  constructor(scene: Scene) {
    this.texture = new DynamicTexture("m3_world_atlas_tex", { width: TEX_W, height: TEX_H }, scene, true);
    this.texture.hasAlpha = false;
    this.texture.anisotropicFilteringLevel = 8;
    paintM3WorldAtlas(this.texture);

    const mat = new StandardMaterial("m3_world_atlas", scene);
    mat.diffuseTexture = this.texture;
    mat.emissiveTexture = this.texture;
    mat.emissiveColor = new Color3(0.72, 0.72, 0.72);
    mat.specularColor = new Color3(0.14, 0.14, 0.16);
    mat.specularPower = 32;
    mat.backFaceCulling = false;
    mat.metadata = { atlas: "m3_world_atlas" };
    this.material = mat;
  }

  static forScene(scene: Scene): M3WorldAtlas {
    let atlas = ATLAS_BY_SCENE.get(scene);
    if (!atlas) {
      atlas = new M3WorldAtlas(scene);
      ATLAS_BY_SCENE.set(scene, atlas);
    }
    return atlas;
  }

  /** Map all faces of a mesh cleanly to a region of `m3_world_atlas`. */
  applyUv(mesh: Mesh, regionId: M3AtlasRegionId): Mesh {
    const r = M3_ATLAS_RECTS[regionId];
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

  /** Map front (-Z) face upright to `regionId`, rest to region center color. */
  applyUvFrontZ(mesh: Mesh, regionId: M3AtlasRegionId, w: number, h: number): Mesh {
    const r = M3_ATLAS_RECTS[regionId];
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

  /** Map outer (-Z) face upright to `regionId`, and inner (+Z) / edges to neutral powder-coated steel. */
  applyUvBothZ(mesh: Mesh, regionId: M3AtlasRegionId, w: number, h: number): Mesh {
    const r = M3_ATLAS_RECTS[regionId];
    const pos = mesh.getVerticesData("position");
    const norm = mesh.getVerticesData("normal");
    const uvs = mesh.getVerticesData("uv");
    if (!pos || !norm || !uvs) return this.applyUv(mesh, regionId);
    // Neutral light powder-coated steel patch on lower-middle of `locker_door_M19` (away from blue badge)
    const neutralU = r.u0 + (r.u1 - r.u0) * 0.55;
    const neutralV = r.vBot + (r.vTop - r.vBot) * 0.35;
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
        out[i * 2] = neutralU;
        out[i * 2 + 1] = neutralV;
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
