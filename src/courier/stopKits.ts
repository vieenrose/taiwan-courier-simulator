/**
 * Five Budget-Safe Modular 3D Stop & Prop Kits for the East-Taiwan B2C Courier Pivot (M1.3 Craft Pass).
 *
 * Uses ONE rich 1024×1024 procedural `courierCraftAtlasTex` (16 tiles: 二丁掛 ceramic tiles,
 * corrugated kraft carton w/ tape+label, cold-chain snowflake box, louvered oak 鞋櫃,
 * brushed steel door, ribbed blue 採光罩, tiled 騎樓 porch, paved asphalt apron, crisp cream/orange/jade
 * locker banks, dark cubby interior, check-in kiosk front face, concrete skirt) + ONE `signAtlasTex`
 * (8 explicit per-stop slots, upright un-mirrored UVs, plus authentic Taiwanese green/white house plates).
 *
 * Budget: strictly 4 shared materials total across ALL 7 stops (well under <294 draws / <79 mats!).
 */

import {
  Color3,
  DynamicTexture,
  Matrix,
  Mesh,
  MeshBuilder,
  Scene,
  StandardMaterial,
  TransformNode,
} from "@babylonjs/core";
import type { CurbZoneType } from "./curbParkingJudge.ts";
import { getParodyBrandById, type ParodyBrandId, type StopArchetype, type Vec3 } from "./parcelSystem.ts";

export interface CourierStopVisualSet {
  readonly stopId: string;
  readonly archetype: StopArchetype;
  readonly root: TransformNode;
  readonly lockerDoorPivot: TransformNode | null;
  readonly activeLockerDoorMesh: Mesh | null;
  readonly pdaLaserCone: Mesh | null;
  readonly setLockerDoorOpen: (openRatio01: number) => void;
  readonly dispose: () => void;
}

type CraftTileId =
  | "cream_wall"
  | "erdinggua_tile"
  | "kraft_carton"
  | "cold_carton"
  | "shoe_louver"
  | "steel_door"
  | "poly_canopy"
  | "porch_tile"
  | "asphalt_apron"
  | "locker_orange"
  | "locker_cream"
  | "locker_jade"
  | "cubby_dark"
  | "locker_label"
  | "kiosk_front"
  | "concrete_skirt";

const CRAFT_TILE_COORDS: Readonly<Record<CraftTileId, readonly [number, number]>> = {
  cream_wall: [0, 0],
  erdinggua_tile: [1, 0],
  kraft_carton: [2, 0],
  cold_carton: [3, 0],
  shoe_louver: [0, 1],
  steel_door: [1, 1],
  poly_canopy: [2, 1],
  porch_tile: [3, 1],
  asphalt_apron: [0, 2],
  locker_orange: [1, 2],
  locker_cream: [2, 2],
  locker_jade: [3, 2],
  cubby_dark: [0, 3],
  locker_label: [1, 3],
  kiosk_front: [2, 3],
  concrete_skirt: [3, 3],
};

const SIGN_SLOT_MAP = {
  "STOP-01-HUALIEN-DEPOT": 0,
  "STOP-02-GUANGFU-IBOX": 1,
  "STOP-03-GUANGFU-TOUTIAN-COD": 2,
  "STOP-04-GUANGFU-TOUTIAN-ABSENT": 3,
  "STOP-05-GUANGFU-CVS": 4,
  "STOP-06-YULI-SMART-LOCKER": 5,
  "STOP-07-YULI-GUARD-LOBBY": 6,
} as const;

function paintCraftAtlas(tex: DynamicTexture): void {
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const T = 256; // 4×4 grid = 1024×1024

  const tile = (id: CraftTileId, fn: (x0: number, y0: number) => void) => {
    const [col, row] = CRAFT_TILE_COORDS[id];
    const x0 = col * T;
    const y0 = row * T;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, y0, T, T);
    ctx.clip();
    ctx.translate(x0, y0);
    fn(0, 0);
    ctx.restore();
  };

  // [0,0] Clean bright cream-white interior plaster (24h shopfront walls)
  tile("cream_wall", () => {
    ctx.fillStyle = "#F9F6F0";
    ctx.fillRect(0, 0, T, T);
    ctx.fillStyle = "rgba(0,0,0,0.02)";
    ctx.fillRect(0, T - 22, T, 22);
  });

  // [1,0] Classic Taiwanese 二丁掛 warm ceramic facade tiles
  tile("erdinggua_tile", () => {
    ctx.fillStyle = "#C8BFB1"; // grout
    ctx.fillRect(0, 0, T, T);
    const rows = 10;
    const rh = T / rows;
    for (let r = 0; r < rows; r++) {
      const offset = r % 2 === 0 ? 0 : 32;
      for (let c = -1; c < 5; c++) {
        const shade = ((r * 7 + c * 13) & 3) * 4;
        ctx.fillStyle = `rgb(${216 + shade}, ${205 + shade}, ${188 + shade})`;
        ctx.fillRect(c * 64 + offset + 2, r * rh + 2, 60, rh - 4);
      }
    }
  });

  // [2,0] Corrugated kraft-brown parcel carton w/ clear tape & white shipping label
  tile("kraft_carton", () => {
    ctx.fillStyle = "#C89B64";
    ctx.fillRect(0, 0, T, T);
    ctx.fillStyle = "rgba(110,72,30,0.08)";
    for (let y = 0; y < T; y += 6) ctx.fillRect(0, y, T, 2);
    // Clear packing tape across center
    ctx.fillStyle = "rgba(235,212,174,0.68)";
    ctx.fillRect(0, 108, T, 40);
    // White shipping label w/ barcode lines
    ctx.fillStyle = "#FAF8F4";
    ctx.fillRect(46, 26, 118, 72);
    ctx.strokeStyle = "#CBD5E1";
    ctx.lineWidth = 2;
    ctx.strokeRect(46, 26, 118, 72);
    ctx.fillStyle = "#1E293B";
    for (let i = 0; i < 16; i++) {
      ctx.fillRect(58 + i * 6, 46, i % 3 === 0 ? 3 : 2, 32);
    }
    ctx.fillStyle = "#7C4D25";
    ctx.fillRect(182, 32, 46, 18); // fragile stamp hint
  });

  // [3,0] Cold-chain white insulated carton w/ blue snowflake stripe
  tile("cold_carton", () => {
    ctx.fillStyle = "#F0F6FA";
    ctx.fillRect(0, 0, T, T);
    ctx.fillStyle = "#2E8BC0";
    ctx.fillRect(0, 174, T, 46);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 32px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("❄ 低溫冷藏", 128, 208);
    ctx.fillStyle = "#E2E8F0";
    ctx.fillRect(48, 30, 110, 64);
    ctx.fillStyle = "#1E293B";
    for (let i = 0; i < 14; i++) ctx.fillRect(58 + i * 6, 46, 2, 28);
  });

  // [0,1] Louvered oak wood shoe cabinet (鞋櫃)
  tile("shoe_louver", () => {
    ctx.fillStyle = "#8C6239";
    ctx.fillRect(0, 0, T, T);
    ctx.strokeStyle = "#5A3B1E";
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, T - 16, T - 16);
    ctx.beginPath();
    ctx.moveTo(T / 2, 8);
    ctx.lineTo(T / 2, T - 8);
    ctx.stroke();
    for (let y = 26; y < T - 24; y += 16) {
      ctx.fillStyle = "#4A2E14";
      ctx.fillRect(22, y, 92, 6);
      ctx.fillRect(142, y, 92, 6);
      ctx.fillStyle = "#A97B50";
      ctx.fillRect(22, y + 6, 92, 6);
      ctx.fillRect(142, y + 6, 92, 6);
    }
    // Small satin pull handles
    ctx.fillStyle = "#D6DCE2";
    ctx.fillRect(108, 112, 8, 28);
    ctx.fillRect(140, 112, 8, 28);
  });

  // [1,1] Brushed stainless-steel 透天厝 security door
  tile("steel_door", () => {
    ctx.fillStyle = "#5E6B75";
    ctx.fillRect(0, 0, T, T);
    ctx.strokeStyle = "#3E4A52";
    ctx.lineWidth = 12;
    ctx.strokeRect(8, 8, T - 16, T - 16);
    ctx.strokeStyle = "#7D8B96";
    ctx.lineWidth = 4;
    ctx.strokeRect(36, 36, T - 72, 92);
    ctx.strokeRect(36, 146, T - 72, 78);
    // Stainless handle bar & deadbolt
    ctx.fillStyle = "#D7DEE4";
    ctx.fillRect(196, 108, 18, 56);
    ctx.beginPath();
    ctx.arc(205, 92, 8, 0, Math.PI * 2);
    ctx.fill();
  });

  // [2,1] Translucent ribbed blue polycarbonate 採光罩 canopy
  tile("poly_canopy", () => {
    ctx.fillStyle = "#8EC0D6";
    ctx.fillRect(0, 0, T, T);
    for (let x = 0; x < T; x += 28) {
      ctx.fillStyle = "rgba(255,255,255,0.28)";
      ctx.fillRect(x, 0, 8, T);
      ctx.fillStyle = "rgba(40,86,108,0.18)";
      ctx.fillRect(x + 22, 0, 6, T);
    }
  });

  // [3,1] Warm grey 30×30 cm porch / 騎樓 ceramic tiles
  tile("porch_tile", () => {
    ctx.fillStyle = "#B8B5AE";
    ctx.fillRect(0, 0, T, T);
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        const s = ((r + c) % 2) * 5;
        ctx.fillStyle = `rgb(${214 + s}, ${211 + s}, ${205 + s})`;
        ctx.fillRect(c * 64 + 3, r * 64 + 3, 58, 58);
      }
    }
  });

  // [0,2] Paved asphalt pull-off apron (fine charcoal aggregate)
  tile("asphalt_apron", () => {
    ctx.fillStyle = "#484D52";
    ctx.fillRect(0, 0, T, T);
    for (let i = 0; i < 650; i++) {
      const px = (i * 73) % T;
      const py = (i * 137) % T;
      const bright = i % 2 === 0 ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.10)";
      ctx.fillStyle = bright;
      ctx.fillRect(px, py, 3, 3);
    }
  });

  // [1,2] Orange steel locker bank (橘皮智取店 次日/寄件櫃)
  tile("locker_orange", () => {
    ctx.fillStyle = "#F06423";
    ctx.fillRect(0, 0, T, T);
    ctx.strokeStyle = "#C44A12";
    ctx.lineWidth = 6;
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 2; c++) {
        ctx.strokeRect(c * 128 + 4, r * 64 + 4, 120, 56);
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(c * 128 + 14, r * 64 + 14, 34, 14);
        ctx.fillStyle = "#9A3412";
        ctx.fillRect(c * 128 + 98, r * 64 + 26, 12, 18);
      }
    }
  });

  // [2,2] Cream-white steel locker bank (橘皮智取店 標準取件櫃)
  tile("locker_cream", () => {
    ctx.fillStyle = "#F5F2EC";
    ctx.fillRect(0, 0, T, T);
    ctx.strokeStyle = "#D4CEC2";
    ctx.lineWidth = 5;
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 2; c++) {
        ctx.strokeRect(c * 128 + 4, r * 64 + 4, 120, 56);
        // Door ID tag (A01..C12 style)
        ctx.fillStyle = "#F06423";
        ctx.fillRect(c * 128 + 12, r * 64 + 12, 42, 16);
        ctx.fillStyle = "#FFFFFF";
        ctx.font = "bold 11px monospace";
        ctx.fillText(`A${r * 2 + c + 1}`, c * 128 + 18, r * 64 + 24);
        // Recessed latch handle
        ctx.fillStyle = "#8C939A";
        ctx.fillRect(c * 128 + 100, r * 64 + 24, 10, 20);
      }
    }
  });

  // [3,2] Jade-green postal locker (東華郵務 e郵櫃)
  tile("locker_jade", () => {
    ctx.fillStyle = "#1E6B4B";
    ctx.fillRect(0, 0, T, T);
    ctx.strokeStyle = "#F4E3B2";
    ctx.lineWidth = 5;
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 2; c++) {
        ctx.strokeRect(c * 128 + 4, r * 64 + 4, 120, 56);
        ctx.fillStyle = "#F4E3B2";
        ctx.fillRect(c * 128 + 98, r * 64 + 24, 10, 20);
      }
    }
  });

  // [0,3] Dark recessed locker cubby interior
  tile("cubby_dark", () => {
    ctx.fillStyle = "#1E252B";
    ctx.fillRect(0, 0, T, T);
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 10;
    ctx.strokeRect(6, 6, T - 12, T - 12);
  });

  // [1,3] Cream locker single door front w/ ID & latch
  tile("locker_label", () => {
    ctx.fillStyle = "#F9F6EE";
    ctx.fillRect(0, 0, T, T);
    ctx.strokeStyle = "#F06423";
    ctx.lineWidth = 10;
    ctx.strokeRect(6, 6, T - 12, T - 12);
    ctx.fillStyle = "#F06423";
    ctx.fillRect(26, 26, 76, 30);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 20px monospace";
    ctx.fillText("B07", 44, 48);
    ctx.fillStyle = "#64748B";
    ctx.fillRect(204, 96, 22, 62);
  });

  // [2,3] Check-in Cash Kiosk (報到繳費機) front panel
  tile("kiosk_front", () => {
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, T, T);
    ctx.fillStyle = "#F06423";
    ctx.fillRect(0, 0, T, 28);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 18px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("報到繳費機", 128, 21);
    // Glowing touchscreen
    ctx.fillStyle = "#38BDF8";
    ctx.fillRect(36, 44, 184, 92);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 16px sans-serif";
    ctx.fillText("請掃描取件條碼", 128, 96);
    // Barcode scanner glass window
    ctx.fillStyle = "#0F172A";
    ctx.fillRect(68, 152, 120, 26);
    ctx.fillStyle = "#EF4444";
    ctx.fillRect(88, 163, 80, 4);
    // Upper bill-change slot + lower coin cup
    ctx.fillStyle = "#334155";
    ctx.fillRect(54, 192, 64, 14);
    ctx.fillStyle = "#64748B";
    ctx.fillRect(142, 192, 54, 38);
  });

  // [3,3] Concrete apron foundation skirt
  tile("concrete_skirt", () => {
    ctx.fillStyle = "#A2A6A9";
    ctx.fillRect(0, 0, T, T);
    ctx.fillStyle = "rgba(0,0,0,0.08)";
    for (let y = 0; y < T; y += 64) ctx.fillRect(0, y, T, 3);
  });

  tex.update(false);
}

/** Apply single tile UV across all vertices of a mesh (DynamicTexture: row 0 -> v=0, row 3 -> v=1!). */
function applyCraftTile(mesh: Mesh, tileId: CraftTileId, repeatU = 1, repeatV = 1): Mesh {
  void repeatU;
  void repeatV;
  const [col, row] = CRAFT_TILE_COORDS[tileId];
  const u0 = col * 0.25 + 0.008;
  const u1 = (col + 1) * 0.25 - 0.008;
  const vTop = row * 0.25 + 0.008;       // canvas top of tile
  const vBot = (row + 1) * 0.25 - 0.008; // canvas bottom of tile

  const uvs = mesh.getVerticesData("uv");
  if (uvs) {
    const out = new Float32Array(uvs.length);
    for (let i = 0; i < uvs.length; i += 2) {
      out[i] = u0 + uvs[i]! * (u1 - u0);
      out[i + 1] = vBot + uvs[i + 1]! * (vTop - vBot);
    }
    mesh.setVerticesData("uv", out);
  }
  return mesh;
}

/** Apply craft tile strictly upright on the -Z outward front face (DynamicTexture: row 0 -> v=0, row 3 -> v=1!). */
function applyCraftTileFrontZ(mesh: Mesh, tileId: CraftTileId, w: number, h: number): Mesh {
  const [col, row] = CRAFT_TILE_COORDS[tileId];
  const u0 = col * 0.25 + 0.008;
  const u1 = (col + 1) * 0.25 - 0.008;
  const vTop = row * 0.25 + 0.008;       // canvas top of tile
  const vBot = (row + 1) * 0.25 - 0.008; // canvas bottom of tile

  const pos = mesh.getVerticesData("position");
  const norm = mesh.getVerticesData("normal");
  const uvs = mesh.getVerticesData("uv");
  if (!pos || !norm || !uvs) return applyCraftTile(mesh, tileId);
  const out = new Float32Array(uvs.length);
  for (let i = 0; i < pos.length / 3; i++) {
    const nz = norm[i * 3 + 2]!;
    if (nz < -0.7) {
      const px = pos[i * 3]!;
      const py = pos[i * 3 + 1]!;
      const un = Math.max(0, Math.min(1, (px + w * 0.5) / w));
      const vn = Math.max(0, Math.min(1, (py + h * 0.5) / h));
      out[i * 2] = u0 + un * (u1 - u0);
      out[i * 2 + 1] = vBot + vn * (vTop - vBot);
    } else {
      out[i * 2] = (u0 + u1) * 0.5;
      out[i * 2 + 1] = (vBot + vTop) * 0.5;
    }
  }
  mesh.setVerticesData("uv", out);
  return mesh;
}

export class ModularCourierStopKits {
  private readonly scene: Scene;
  private readonly craftAtlasTex: DynamicTexture;
  readonly sharedKitMat: StandardMaterial;
  readonly sharedGlowMat: StandardMaterial;
  readonly sharedCurbMat: StandardMaterial;
  private readonly signAtlasTex: DynamicTexture;
  private readonly signAtlasMat: StandardMaterial;
  private readonly SIGN_ATLAS_SLOTS = 8;

  constructor(scene: Scene) {
    this.scene = scene;

    this.craftAtlasTex = new DynamicTexture("courierCraftAtlasTex", { width: 1024, height: 1024 }, scene, false);
    this.craftAtlasTex.hasAlpha = false;
    paintCraftAtlas(this.craftAtlasTex);

    this.sharedKitMat = new StandardMaterial("courierKit_sharedMat", scene);
    this.sharedKitMat.diffuseTexture = this.craftAtlasTex;
    this.sharedKitMat.emissiveTexture = this.craftAtlasTex;
    this.sharedKitMat.emissiveColor = new Color3(0.56, 0.56, 0.56);
    this.sharedKitMat.specularColor = new Color3(0.08, 0.08, 0.08);
    this.sharedKitMat.backFaceCulling = false;

    this.sharedGlowMat = new StandardMaterial("courierKit_glowMat", scene);
    this.sharedGlowMat.diffuseColor = Color3.White();
    this.sharedGlowMat.emissiveColor = new Color3(0.95, 0.94, 0.88);
    this.sharedGlowMat.specularColor = new Color3(0, 0, 0);
    this.sharedGlowMat.disableLighting = true;

    this.sharedCurbMat = new StandardMaterial("courierKit_curbMat", scene);
    this.sharedCurbMat.diffuseColor = new Color3(0.96, 0.77, 0.19);
    this.sharedCurbMat.emissiveColor = new Color3(0.75, 0.58, 0.12);
    this.sharedCurbMat.specularColor = new Color3(0, 0, 0);
    this.sharedCurbMat.disableLighting = true;

    this.signAtlasTex = new DynamicTexture("courierSignAtlasTex", { width: 1024, height: 1024 }, scene, false);
    this.signAtlasTex.hasAlpha = false;
    this.signAtlasMat = new StandardMaterial("courierKit_signAtlasMat", scene);
    this.signAtlasMat.diffuseTexture = this.signAtlasTex;
    this.signAtlasMat.emissiveTexture = this.signAtlasTex;
    this.signAtlasMat.emissiveColor = new Color3(0.90, 0.90, 0.90);
    this.signAtlasMat.specularColor = new Color3(0, 0, 0);
    this.signAtlasMat.backFaceCulling = false;
    this.signAtlasMat.disableLighting = true;
  }

  private mergeKitMeshes(parts: Mesh[], name: string, mat: StandardMaterial, parent: TransformNode): Mesh {
    const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false);
    if (!merged) throw new Error(`stopKits: failed merging ${name}`);
    merged.name = name;
    merged.material = mat;
    merged.parent = parent;
    merged.receiveShadows = true;
    return merged;
  }

  /**
   * Draw an upright, un-mirrored fascia sign OR Taiwanese green/white house-number address plate
   * mapped explicitly into its own per-stop atlas slot (ZERO cross-stop mixing, ZERO flips!).
   */
  private makeStopSign(params: {
    parent: TransformNode;
    stopId: string;
    bgHex: string;
    accentHex: string;
    textHex: string;
    titleZh: string;
    subZh: string;
    width: number;
    height: number;
    posX: number;
    posY: number;
    posZ: number;
    isHousePlate?: boolean;
  }): Mesh {
    const slotIdx = (SIGN_SLOT_MAP as Record<string, number>)[params.stopId] ?? 7;
    const slotH = 1024 / this.SIGN_ATLAS_SLOTS; // 128 px
    const y0 = slotIdx * slotH;
    const ctx = this.signAtlasTex.getContext() as CanvasRenderingContext2D;

    ctx.save();
    ctx.translate(0, y0);
    ctx.fillStyle = params.bgHex;
    ctx.fillRect(0, 0, 1024, slotH);
    if (params.isHousePlate) {
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = 10;
      ctx.strokeRect(10, 10, 1004, slotH - 20);
      ctx.fillStyle = "#FFFFFF";
      ctx.font = "bold 58px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(params.titleZh, 512, 74);
      ctx.font = "bold 28px sans-serif";
      ctx.fillText(params.subZh, 512, 108);
    } else {
      ctx.fillStyle = params.accentHex;
      ctx.fillRect(0, 104, 1024, 24);
      ctx.fillStyle = params.textHex;
      ctx.font = "bold 52px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(params.titleZh, 512, 58);
      ctx.font = "bold 26px sans-serif";
      ctx.fillText(params.subZh, 512, 92);
    }
    ctx.restore();
    this.signAtlasTex.update(false);

    // DynamicTexture: slot 0 (canvas top y=0..128) => v=0..0.125, slot 7 => v=0.875..1.0!
    const vTop = slotIdx / this.SIGN_ATLAS_SLOTS + 0.004;
    const vBot = (slotIdx + 1) / this.SIGN_ATLAS_SLOTS - 0.004;
    const sign = MeshBuilder.CreateBox("stopFasciaSign", { width: params.width, height: params.height, depth: 0.06 }, this.scene);
    const pos = sign.getVerticesData("position");
    const norm = sign.getVerticesData("normal");
    const uvs = sign.getVerticesData("uv");
    if (pos && norm && uvs) {
      const nextUvs = new Float32Array(uvs.length);
      for (let i = 0; i < pos.length / 3; i++) {
        const px = pos[i * 3]!;
        const py = pos[i * 3 + 1]!;
        const nz = norm[i * 3 + 2]!;
        const uNorm = Math.max(0, Math.min(1, (px + params.width * 0.5) / params.width));
        const vNorm = Math.max(0, Math.min(1, (py + params.height * 0.5) / params.height));
        nextUvs[i * 2] = nz < -0.5 ? uNorm : 1 - uNorm;
        nextUvs[i * 2 + 1] = vBot + vNorm * (vTop - vBot);
      }
      sign.setVerticesData("uv", nextUvs);
    }
    sign.position.set(params.posX, params.posY, params.posZ);
    sign.material = this.signAtlasMat;
    sign.parent = params.parent;
    return sign;
  }

  /**
   * 1. ParcelCartonKit — Thin-instanced clean corrugated kraft cartons (ZERO patchwork swatches!).
   */
  buildParcelCartonCluster(
    parent: TransformNode,
    baseX: number,
    baseY: number,
    baseZ: number,
    count: number,
    useColdTile = false,
  ): Mesh {
    const master = MeshBuilder.CreateBox("parcelCartonCluster", { size: 1 }, this.scene);
    applyCraftTile(master, useColdTile ? "cold_carton" : "kraft_carton");
    master.material = this.sharedKitMat;
    master.parent = parent;
    const matBuf = new Float32Array(count * 16);
    const dims: readonly [number, number, number][] = [
      [0.32, 0.24, 0.34], // S60
      [0.38, 0.28, 0.40], // S90
      [0.42, 0.32, 0.44], // S120
    ];
    for (let i = 0; i < count; i++) {
      const [w, h, d] = dims[i % dims.length]!;
      const m = Matrix.Scaling(w, h, d);
      m.setTranslationFromFloats(
        baseX + (i % 3) * 0.46,
        baseY + Math.floor(i / 3) * 0.30 + h * 0.5,
        baseZ,
      );
      m.copyToArray(matBuf, i * 16);
    }
    master.thinInstanceSetBuffer("matrix", matBuf, 16, false);
    master.thinInstanceCount = count;
    return master;
  }

  /**
   * Paved asphalt roadside pull-off apron + solid concrete foundation skirt extending 4.5 m
   * downward so zero kiosks, porches, or stops ever float over embankments or grass slopes!
   */
  private addPavedPullOffApron(parts: Mesh[], widthM: number, depthM: number, centerZ: number): void {
    const top = MeshBuilder.CreateBox("apronTop", { width: widthM, height: 0.14, depth: depthM }, this.scene);
    top.position.set(0, -0.05, centerZ);
    applyCraftTile(top, "asphalt_apron");
    parts.push(top);

    const skirt = MeshBuilder.CreateBox("apronSkirt", { width: widthM + 0.4, height: 4.5, depth: depthM + 0.4 }, this.scene);
    skirt.position.set(0, -2.35, centerZ);
    applyCraftTile(skirt, "concrete_skirt");
    parts.push(skirt);
  }

  /** Flush painted curb zone decal strip (`yellow_line`, `red_line`, `loading_bay`, `cvs_lot`). */
  addCurbDecal(parent: TransformNode, zoneType: CurbZoneType, lengthM = 8.4, zOffset = -2.35): Mesh {
    const parts: Mesh[] = [];
    const strip = MeshBuilder.CreateBox("curbStrip", { width: lengthM, height: 0.03, depth: 0.24 }, this.scene);
    strip.position.set(0, 0.04, zOffset);
    parts.push(strip);
    if (zoneType === "loading_bay") {
      const borderL = MeshBuilder.CreateBox("bayL", { width: 0.22, height: 0.03, depth: 2.6 }, this.scene);
      borderL.position.set(-lengthM * 0.5, 0.04, zOffset - 1.25);
      parts.push(borderL);
      const borderR = MeshBuilder.CreateBox("bayR", { width: 0.22, height: 0.03, depth: 2.6 }, this.scene);
      borderR.position.set(lengthM * 0.5, 0.04, zOffset - 1.25);
      parts.push(borderR);
    }
    const merged = this.mergeKitMeshes(parts, `curbDecal_${zoneType}`, this.sharedCurbMat, parent);
    return merged;
  }

  /**
   * Build a complete modular stop assembly for any `StopArchetype`.
   */
  buildStopVisual(params: {
    stopId: string;
    archetype: StopArchetype;
    brandId: ParodyBrandId;
    titleZh: string;
    subZh: string;
    position: Vec3;
    yawRad: number;
    curbZoneType?: CurbZoneType;
  }): CourierStopVisualSet {
    const root = new TransformNode(`stop_${params.stopId}`, this.scene);
    root.position.set(params.position.x, params.position.y, params.position.z);
    root.rotation.y = params.yawRad;

    const brand = getParodyBrandById(params.brandId);
    const parts: Mesh[] = [];
    const glowParts: Mesh[] = [];
    let lockerDoorPivot: TransformNode | null = null;
    let activeLockerDoorMesh: Mesh | null = null;

    // Flat paved asphalt pull-off apron + foundation skirt flush under EVERY stop & parked van!
    this.addPavedPullOffApron(parts, 12.6, 10.6, -2.5);
    if (params.curbZoneType) {
      this.addCurbDecal(root, params.curbZoneType, 8.6, -2.35);
    }

    if (params.archetype === "smart_locker" || params.archetype === "ibox") {
      // Bright, clean 24h unmanned smart locker shop (`橘皮智取店` / `東華郵務 e郵櫃`)
      const isIbox = params.archetype === "ibox";

      const floor = MeshBuilder.CreateBox("sl_floor", { width: 6.8, height: 0.14, depth: 4.4 }, this.scene);
      floor.position.set(0, 0.09, 0);
      applyCraftTile(floor, "porch_tile");
      parts.push(floor);

      const backWall = MeshBuilder.CreateBox("sl_back", { width: 6.8, height: 3.15, depth: 0.16 }, this.scene);
      backWall.position.set(0, 1.65, 2.12);
      applyCraftTile(backWall, "cream_wall");
      parts.push(backWall);

      for (const sx of [-3.32, 3.32] as const) {
        const sideW = MeshBuilder.CreateBox(`sl_side_${sx}`, { width: 0.16, height: 3.15, depth: 4.4 }, this.scene);
        sideW.position.set(sx, 1.65, 0);
        applyCraftTile(sideW, "cream_wall");
        parts.push(sideW);
      }

      const roof = MeshBuilder.CreateBox("sl_roof", { width: 7.0, height: 0.28, depth: 4.8 }, this.scene);
      roof.position.set(0, 3.30, -0.1);
      applyCraftTile(roof, isIbox ? "locker_jade" : "locker_orange");
      parts.push(roof);

      // Even warm-white LED ceiling panels for bright crisp 24h interior!
      for (const lx of [-1.8, 0.0, 1.8] as const) {
        const led = MeshBuilder.CreateBox(`sl_led_${lx}`, { width: 1.4, height: 0.05, depth: 2.2 }, this.scene);
        led.position.set(lx, 3.12, 0.25);
        glowParts.push(led);
      }

      // Main white standard locker bank (`locker_cream`) + left orange return bank (`locker_orange`)
      const returnBank = MeshBuilder.CreateBox("sl_retBank", { width: 1.45, height: 2.10, depth: 0.62 }, this.scene);
      returnBank.position.set(-2.45, 1.20, 1.68);
      applyCraftTileFrontZ(returnBank, isIbox ? "locker_jade" : "locker_orange", 1.45, 2.10);
      parts.push(returnBank);

      const standardBank = MeshBuilder.CreateBox("sl_stdBank", { width: 3.55, height: 2.10, depth: 0.62 }, this.scene);
      standardBank.position.set(0.08, 1.20, 1.68);
      applyCraftTileFrontZ(standardBank, isIbox ? "locker_jade" : "locker_cream", 3.55, 2.10);
      parts.push(standardBank);

      // Recessed dark cubby cavity exposed behind active popped-open locker door!
      const cubby = MeshBuilder.CreateBox("sl_cubbyCav", { width: 0.62, height: 0.42, depth: 0.56 }, this.scene);
      cubby.position.set(-0.22, 1.22, 1.64);
      applyCraftTile(cubby, "cubby_dark");
      parts.push(cubby);

      // Central Check-In Cash Kiosk (`報到繳費機`) with screen, barcode window, bill & coin slots
      const kiosk = MeshBuilder.CreateBox("sl_kiosk", { width: 0.72, height: 1.78, depth: 0.52 }, this.scene);
      kiosk.position.set(2.42, 1.04, 1.68);
      applyCraftTileFrontZ(kiosk, "kiosk_front", 0.72, 1.78);
      parts.push(kiosk);

      // Active hinged locker door — rotates ~75° open revealing kraft parcel INSIDE the cubby!
      lockerDoorPivot = new TransformNode("sl_activeDoorPivot", this.scene);
      lockerDoorPivot.parent = root;
      lockerDoorPivot.position.set(0.08, 1.22, 1.36);
      activeLockerDoorMesh = MeshBuilder.CreateBox(
        "sl_activeDoor",
        { width: 0.62, height: 0.42, depth: 0.04 },
        this.scene,
      );
      activeLockerDoorMesh.position.set(-0.31, 0, 0);
      applyCraftTileFrontZ(activeLockerDoorMesh, isIbox ? "locker_jade" : "locker_label", 0.62, 0.42);
      activeLockerDoorMesh.material = this.sharedKitMat;
      activeLockerDoorMesh.parent = lockerDoorPivot;
      lockerDoorPivot.rotation.y = 1.32; // ~75° crisp open default

      // Clean corrugated kraft parcel sitting INSIDE the recessed cubby slot!
      this.buildParcelCartonCluster(root, -0.22, 1.04, 1.56, 1, false);

      this.makeStopSign({
        parent: root,
        stopId: params.stopId,
        bgHex: isIbox ? "#1E6B4B" : "#F06423",
        accentHex: isIbox ? "#F4E3B2" : "#FF9F1C",
        textHex: "#FFFFFF",
        titleZh: isIbox ? "光復糖廠 東華郵務 e郵櫃" : "橘皮智取店 玉里中山門市",
        subZh: isIbox ? "FORMOSA POST 24h e-PostBox" : "JUPI SMARTBOX 24h 無人智取站",
        width: 6.4,
        height: 0.88,
        posX: 0,
        posY: 3.36,
        posZ: -2.52,
      });
    } else if (params.archetype === "toutian") {
      // ResidentialThresholdKit — Authentic Taiwanese 透天厝 with tiled 騎樓 porch,
      // 二丁掛 wall tiles, stainless-steel door, flush mailbox, glowing doorbell,
      // louvered wood 鞋櫃 tucked under translucent ribbed polycarbonate 採光罩 canopy!
      const floor = MeshBuilder.CreateBox("tt_floor", { width: 5.6, height: 0.14, depth: 3.6 }, this.scene);
      floor.position.set(0, 0.09, 0);
      applyCraftTile(floor, "porch_tile");
      parts.push(floor);

      const wall = MeshBuilder.CreateBox("tt_wall", { width: 5.6, height: 3.5, depth: 0.24 }, this.scene);
      wall.position.set(0, 1.82, 1.68);
      applyCraftTile(wall, "erdinggua_tile");
      parts.push(wall);

      // Brushed stainless-steel front door flush in wall
      const door = MeshBuilder.CreateBox("tt_door", { width: 1.24, height: 2.28, depth: 0.09 }, this.scene);
      door.position.set(-0.25, 1.30, 1.54);
      applyCraftTileFrontZ(door, "steel_door", 1.24, 2.28);
      parts.push(door);

      // Steel support posts seated flush onto tiled porch floor (zero floating!)
      for (const sx of [-2.55, 2.55] as const) {
        const post = MeshBuilder.CreateBox(`tt_post_${sx}`, { width: 0.12, height: 2.86, depth: 0.12 }, this.scene);
        post.position.set(sx, 1.56, -1.15);
        applyCraftTile(post, "steel_door");
        parts.push(post);
      }

      // Translucent ribbed polycarbonate 採光罩 canopy
      const canopy = MeshBuilder.CreateBox("tt_canopy", { width: 5.8, height: 0.09, depth: 3.1 }, this.scene);
      canopy.position.set(0, 2.98, 0.24);
      canopy.rotation.x = 0.08;
      applyCraftTile(canopy, "poly_canopy");
      parts.push(canopy);

      // Louvered wood 鞋櫃 tucked safely dry under 採光罩
      const shoeCab = MeshBuilder.CreateBox("tt_shoeCab", { width: 1.48, height: 0.96, depth: 0.44 }, this.scene);
      shoeCab.position.set(1.52, 0.64, 1.34);
      applyCraftTileFrontZ(shoeCab, "shoe_louver", 1.48, 0.96);
      parts.push(shoeCab);

      // Flush-mounted sheet-metal mailbox attached directly onto exterior wall (ZERO floating!)
      const mailbox = MeshBuilder.CreateBox("tt_mailbox", { width: 0.36, height: 0.44, depth: 0.16 }, this.scene);
      mailbox.position.set(-1.52, 1.38, 1.48);
      applyCraftTile(mailbox, "locker_jade");
      parts.push(mailbox);

      // Glowing doorbell beside door frame
      const bell = MeshBuilder.CreateBox("tt_doorbell", { width: 0.12, height: 0.20, depth: 0.05 }, this.scene);
      bell.position.set(-1.08, 1.32, 1.53);
      glowParts.push(bell);

      // Small authentic Taiwanese green-and-white house-number address plate (NO commercial banner!)
      this.makeStopSign({
        parent: root,
        stopId: params.stopId,
        bgHex: "#1E6B4B",
        accentHex: "#FFFFFF",
        textHex: "#FFFFFF",
        titleZh: params.stopId.includes("COD") ? "光復鄉中正路一段 88 號" : "光復鄉中正路二段 12 號",
        subZh: "花蓮縣光復鄉",
        width: 1.05,
        height: 0.36,
        posX: 0.88,
        posY: 1.98,
        posZ: 1.53,
        isHousePlate: true,
      });

      // Clean kraft & cold-chain cartons placed neatly inside the dry safe zone beside 鞋櫃
      this.buildParcelCartonCluster(root, 1.18, 0.16, 0.72, 2, false);
    } else if (params.archetype === "guard_lobby") {
      // 華廈警衛室 — bright security booth window + intercom + parcel shelf
      const floor = MeshBuilder.CreateBox("gl_floor", { width: 7.0, height: 0.14, depth: 4.2 }, this.scene);
      floor.position.set(0, 0.09, 0);
      applyCraftTile(floor, "porch_tile");
      parts.push(floor);
      const booth = MeshBuilder.CreateBox("gl_booth", { width: 3.6, height: 2.85, depth: 2.4 }, this.scene);
      booth.position.set(-1.2, 1.56, 0.7);
      applyCraftTile(booth, "erdinggua_tile");
      parts.push(booth);
      const counter = MeshBuilder.CreateBox("gl_counter", { width: 2.2, height: 0.12, depth: 0.65 }, this.scene);
      counter.position.set(-1.2, 1.18, -0.78);
      applyCraftTile(counter, "shoe_louver");
      parts.push(counter);
      const windowGlow = MeshBuilder.CreateBox("gl_win", { width: 1.85, height: 0.96, depth: 0.06 }, this.scene);
      windowGlow.position.set(-1.2, 1.75, -0.52);
      glowParts.push(windowGlow);
      const intercom = MeshBuilder.CreateBox("gl_intercom", { width: 0.38, height: 0.58, depth: 0.12 }, this.scene);
      intercom.position.set(1.72, 1.42, 1.18);
      applyCraftTileFrontZ(intercom, "kiosk_front", 0.38, 0.58);
      parts.push(intercom);
      const canopy = MeshBuilder.CreateBox("gl_canopy", { width: 7.2, height: 0.24, depth: 4.6 }, this.scene);
      canopy.position.set(0, 3.12, 0);
      applyCraftTile(canopy, "steel_door");
      parts.push(canopy);
      this.makeStopSign({
        parent: root,
        stopId: params.stopId,
        bgHex: "#1F6E58",
        accentHex: "#E8A328",
        textHex: "#FFFFFF",
        titleZh: "玉里山水華廈 警衛管理室",
        subZh: "12:00–13:00 午休｜低溫/COD 請按對講機",
        width: 5.8,
        height: 0.78,
        posX: 0,
        posY: 3.32,
        posZ: -2.35,
      });
      this.buildParcelCartonCluster(root, 0.95, 0.16, 0.30, 3, true);
    } else {
      // Depot (營業所) or CVS (超商) bright shallow 7.0×4.4 m walk-in portal
      const floor = MeshBuilder.CreateBox("sh_floor", { width: 7.0, height: 0.14, depth: 4.4 }, this.scene);
      floor.position.set(0, 0.09, 0);
      applyCraftTile(floor, "porch_tile");
      parts.push(floor);
      const back = MeshBuilder.CreateBox("sh_back", { width: 7.0, height: 3.3, depth: 0.18 }, this.scene);
      back.position.set(0, 1.72, 2.12);
      applyCraftTile(back, "cream_wall");
      parts.push(back);
      for (const sx of [-3.42, 3.42] as const) {
        const sw = MeshBuilder.CreateBox(`sh_s_${sx}`, { width: 0.18, height: 3.3, depth: 4.4 }, this.scene);
        sw.position.set(sx, 1.72, 0);
        applyCraftTile(sw, "cream_wall");
        parts.push(sw);
      }
      const roof = MeshBuilder.CreateBox("sh_roof", { width: 7.4, height: 0.34, depth: 4.8 }, this.scene);
      roof.position.set(0, 3.48, -0.1);
      applyCraftTile(roof, params.brandId === "eight_twelve" ? "locker_orange" : "locker_jade");
      parts.push(roof);
      for (const lx of [-1.8, 0.0, 1.8] as const) {
        const led = MeshBuilder.CreateBox(`sh_led_${lx}`, { width: 1.4, height: 0.05, depth: 1.8 }, this.scene);
        led.position.set(lx, 3.24, 0.1);
        glowParts.push(led);
      }
      const desk = MeshBuilder.CreateBox("sh_desk", { width: 3.6, height: 0.96, depth: 0.72 }, this.scene);
      desk.position.set(-0.6, 0.62, 1.2);
      applyCraftTile(desk, "shoe_louver");
      parts.push(desk);
      this.buildParcelCartonCluster(root, -2.0, 0.16, 0.35, 6, false);
      this.makeStopSign({
        parent: root,
        stopId: params.stopId,
        bgHex: brand.paletteHex.primaryAccent,
        accentHex: brand.paletteHex.secondaryAccent,
        textHex: "#FFFFFF",
        titleZh: params.titleZh,
        subZh: params.subZh,
        width: 6.8,
        height: 0.92,
        posX: 0,
        posY: 3.55,
        posZ: -2.54,
      });
    }

    this.mergeKitMeshes(parts, `stopBody_${params.stopId}`, this.sharedKitMat, root);
    if (glowParts.length > 0) {
      this.mergeKitMeshes(glowParts, `stopGlow_${params.stopId}`, this.sharedGlowMat, root);
    }

    return {
      stopId: params.stopId,
      archetype: params.archetype,
      root,
      lockerDoorPivot,
      activeLockerDoorMesh,
      pdaLaserCone: null,
      setLockerDoorOpen(openRatio01: number) {
        if (lockerDoorPivot) {
          lockerDoorPivot.rotation.y = Math.max(0, Math.min(1, openRatio01)) * 1.32;
        }
      },
      dispose() {
        root.dispose(false, true);
      },
    };
  }

  dispose(): void {
    this.sharedKitMat.dispose();
    this.sharedGlowMat.dispose();
    this.sharedCurbMat.dispose();
    this.craftAtlasTex.dispose();
    this.signAtlasTex.dispose();
    this.signAtlasMat.dispose();
  }
}
