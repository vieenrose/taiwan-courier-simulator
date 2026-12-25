/**
 * Modular 3D Stop & Town Streetscape Kits for the East-Taiwan B2C Courier Pivot (M2.0).
 *
 * Uses ONE crisp 2048×1024 `courierCraftAtlasTex` (8×4 = 32 tiles, 256×256 each) + ONE
 * `signAtlasTex` (8 explicit upright per-stop slots) + reused `getContactBlobMaterial(scene)`:
 * **+0 new materials over M1!**
 *
 * M2.0 Upgrades:
 * - Outward smart-locker hinge (`-1.32 rad`, 15 mm door flange) + REAL 5-sided 45 cm recessed
 *   3D sheet-metal cubby (`cubby_lit`, warm light-grey bounce `luma > 0.70`) with kraft parcel INSIDE!
 * - Bright 500-lux `橘皮智取店` acrylic cladding + 6 LED grid ceiling panels (`輕鋼架平板燈`)
 * - Aspect-ratio-corrected `報到繳費機` kiosk screen (`請掃描取件條碼` un-squashed!)
 * - De-islanded warm-grey concrete sidewalks + yellow curb strips + depot wheel stops (`車輪擋`)
 * - 2.5–3.5F `吳宅透天厝` rowhouse: `二丁掛`/`洗石子`, 2F balcony `鐵窗`, `鐵捲門`, AC condenser,
 *   utility meter, single-family stainless mailbox, authentic ~22×15 cm `門牌` plaque, parked scooter,
 *   and 2 flanking neighbor rowhouse shells!
 * - 6-story `華廈` residential tower shell rising cleanly behind `玉里山水6樓華廈 警衛管理室`
 * - Red-brick & timber `光復糖廠` heritage warehouse backdrop behind `e郵櫃`
 * - Subtle vertical rain-drip + base-mortar AO gradients (zero cloudy Perlin dirt!)
 * - Thin-instanced soft-alpha contact AO decals under shoe cabinet, floor parcels, kiosk & scooter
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
import { getContactBlobMaterial } from "../textures";
import { bakeVertexColor, getSharedVertexColorPropMat } from "../engine/meshOptimizer";
import type { CurbZoneType } from "./curbParkingJudge.ts";
import { M3WorldAtlas, M3_ATLAS_RECTS } from "./m3WorldAtlas.ts";
import { getParodyBrandById, type ParodyBrandId, type StopArchetype, type Vec3 } from "./parcelSystem.ts";

export interface CourierStopVisualSet {
  readonly stopId: string;
  readonly archetype: StopArchetype;
  readonly root: TransformNode;
  readonly lockerDoorPivot: TransformNode | null;
  readonly activeLockerDoorMesh: Mesh | null;
  readonly pdaLaserCone: Mesh | null;
  readonly setLockerDoorOpen: (openRatio01: number) => void;
  readonly setCvsDoorAperture?: (aperture01: number) => void;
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
  | "sidewalk_concrete"
  | "locker_orange"
  | "locker_cream"
  | "locker_jade"
  | "cubby_lit"
  | "locker_label"
  | "kiosk_front"
  | "concrete_skirt"
  | "pebble_wash"
  | "tower_facade"
  | "window_grille"
  | "roller_shutter"
  | "red_brick"
  | "timber_roof"
  | "tin_roof"
  | "ac_unit"
  | "meter_box"
  | "mailbox_ss"
  | "neighbor_beige"
  | "neighbor_mint"
  | "wheel_stop"
  | "scooter_paint"
  | "smart_wall_orange"
  | "door_flange";

const CRAFT_TILE_COORDS: Readonly<Record<CraftTileId, readonly [number, number]>> = {
  // Row 0
  cream_wall: [0, 0],
  erdinggua_tile: [1, 0],
  kraft_carton: [2, 0],
  cold_carton: [3, 0],
  pebble_wash: [4, 0],
  tower_facade: [5, 0],
  neighbor_beige: [6, 0],
  neighbor_mint: [7, 0],
  // Row 1
  shoe_louver: [0, 1],
  steel_door: [1, 1],
  poly_canopy: [2, 1],
  porch_tile: [3, 1],
  window_grille: [4, 1],
  roller_shutter: [5, 1],
  red_brick: [6, 1],
  timber_roof: [7, 1],
  // Row 2
  sidewalk_concrete: [0, 2],
  locker_orange: [1, 2],
  locker_cream: [2, 2],
  locker_jade: [3, 2],
  tin_roof: [4, 2],
  ac_unit: [5, 2],
  meter_box: [6, 2],
  mailbox_ss: [7, 2],
  // Row 3
  cubby_lit: [0, 3],
  locker_label: [1, 3],
  kiosk_front: [2, 3],
  concrete_skirt: [3, 3],
  wheel_stop: [4, 3],
  scooter_paint: [5, 3],
  smart_wall_orange: [6, 3],
  door_flange: [7, 3],
};

const ATLAS_COLS = 8;
const ATLAS_ROWS = 4;

const SIGN_SLOT_MAP = {
  "STOP-01-HUALIEN-DEPOT": 0,
  "STOP-02-GUANGFU-IBOX": 1,
  "STOP-03-GUANGFU-TOUTIAN-COD": 2,
  "STOP-04-GUANGFU-TOUTIAN-ABSENT": 3,
  "STOP-05-GUANGFU-CVS": 4,
  "STOP-06-YULI-SMART-LOCKER": 5,
  "STOP-07-YULI-GUARD-LOBBY": 6,
} as const;

const CUBBY_LIT_HEX = "#CED4DA";

function addSubtleRainDripAndBaseAo(ctx: CanvasRenderingContext2D, T: number, aoAlpha = 0.08): void {
  // Clean bottom mortar AO gradient (ZERO blotchy Perlin clouds!)
  const grad = ctx.createLinearGradient(0, T * 0.72, 0, T);
  grad.addColorStop(0, "rgba(0,0,0,0)");
  grad.addColorStop(1, `rgba(28,32,36,${aoAlpha})`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, T * 0.72, T, T * 0.28);
  // Subtle vertical rain-drip hairline ticks from upper lip
  for (let x = 18; x < T; x += 34) {
    const h = 16 + ((x * 13) % 28);
    const rg = ctx.createLinearGradient(0, 0, 0, h);
    rg.addColorStop(0, "rgba(40,46,52,0.06)");
    rg.addColorStop(1, "rgba(40,46,52,0)");
    ctx.fillStyle = rg;
    ctx.fillRect(x, 0, 4, h);
  }
}

function paintCraftAtlas(tex: DynamicTexture): void {
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const T = 256; // 8×4 logical grid = 2048×1024 (rendered scaled to canvas size)
  const sz = tex.getSize();
  ctx.save();
  ctx.scale(sz.width / 2048, sz.height / 1024);

  const tile = (id: CraftTileId, fn: () => void) => {
    const [col, row] = CRAFT_TILE_COORDS[id];
    const x0 = col * T;
    const y0 = row * T;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, y0, T, T);
    ctx.clip();
    ctx.translate(x0, y0);
    fn();
    ctx.restore();
  };

  // Bright clean 500-lux commercial white wall cladding (for 智取店 / e郵櫃 interiors)
  tile("cream_wall", () => {
    ctx.fillStyle = "#FAF8F5";
    ctx.fillRect(0, 0, T, T);
    // Clean subtle vertical acrylic panel seams
    ctx.fillStyle = "rgba(0,0,0,0.035)";
    for (let x = 64; x < T; x += 64) ctx.fillRect(x, 0, 2, T);
    // Subtle light-grey baseboard kick strip
    ctx.fillStyle = "#DDE2E6";
    ctx.fillRect(0, T - 20, T, 20);
  });

  // Bright 橘皮智取店 orange acrylic dado / wall accent cladding
  tile("smart_wall_orange", () => {
    ctx.fillStyle = "#FAF8F5";
    ctx.fillRect(0, 0, T, T);
    ctx.fillStyle = "#F06423";
    ctx.fillRect(0, 0, T, 34);
    ctx.fillRect(0, T - 48, T, 48);
    ctx.fillStyle = "#FF9F1C";
    ctx.fillRect(0, 34, T, 8);
    ctx.fillRect(0, T - 54, T, 6);
  });

  // Classic Taiwanese 二丁掛 warm ceramic tiles + subtle rain-drip & base AO
  tile("erdinggua_tile", () => {
    ctx.fillStyle = "#C6BEB0";
    ctx.fillRect(0, 0, T, T);
    const rows = 10;
    const rh = T / rows;
    for (let r = 0; r < rows; r++) {
      const offset = r % 2 === 0 ? 0 : 32;
      for (let c = -1; c < 5; c++) {
        const shade = ((r * 7 + c * 13) & 3) * 4;
        ctx.fillStyle = `rgb(${218 + shade}, ${207 + shade}, ${190 + shade})`;
        ctx.fillRect(c * 64 + offset + 2, r * rh + 2, 60, rh - 4);
      }
    }
    addSubtleRainDripAndBaseAo(ctx, T, 0.10);
  });

  // 洗石子 (pebble-wash aggregate stucco for 透天厝 & 華廈 bases)
  tile("pebble_wash", () => {
    ctx.fillStyle = "#C8C3BA";
    ctx.fillRect(0, 0, T, T);
    for (let i = 0; i < 480; i++) {
      const px = (i * 53) % T;
      const py = (i * 97) % T;
      ctx.fillStyle = i % 3 === 0 ? "#B2ACA2" : i % 3 === 1 ? "#DCD8D0" : "#9E9990";
      ctx.fillRect(px, py, 3, 3);
    }
    addSubtleRainDripAndBaseAo(ctx, T, 0.09);
  });

  // Corrugated kraft carton w/ tape & barcode label
  tile("kraft_carton", () => {
    ctx.fillStyle = "#C89B64";
    ctx.fillRect(0, 0, T, T);
    ctx.fillStyle = "rgba(110,72,30,0.08)";
    for (let y = 0; y < T; y += 6) ctx.fillRect(0, y, T, 2);
    ctx.fillStyle = "rgba(235,212,174,0.72)";
    ctx.fillRect(0, 108, T, 40);
    ctx.fillStyle = "#FAF8F4";
    ctx.fillRect(46, 26, 118, 72);
    ctx.strokeStyle = "#CBD5E1";
    ctx.lineWidth = 2;
    ctx.strokeRect(46, 26, 118, 72);
    ctx.fillStyle = "#1E293B";
    for (let i = 0; i < 16; i++) ctx.fillRect(58 + i * 6, 46, i % 3 === 0 ? 3 : 2, 32);
    ctx.fillStyle = "#7C4D25";
    ctx.fillRect(182, 32, 46, 18);
  });

  // Cold-chain white insulated carton w/ blue stripe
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

  // 6F 華廈 warm beige tile residential facade with recessed window bays
  tile("tower_facade", () => {
    ctx.fillStyle = "#D4CBB8";
    ctx.fillRect(0, 0, T, T);
    // Floor slab bands
    for (let r = 0; r < 2; r++) {
      const y = r * 128;
      ctx.fillStyle = "#E8E2D6";
      ctx.fillRect(0, y, T, 14);
      ctx.fillStyle = "#B8AE9A";
      ctx.fillRect(0, y + 14, T, 6);
      // Pair of recessed balcony windows
      for (const x of [24, 148] as const) {
        ctx.fillStyle = "#485C69";
        ctx.fillRect(x, y + 36, 84, 62);
        ctx.strokeStyle = "#F0ECE4";
        ctx.lineWidth = 4;
        ctx.strokeRect(x, y + 36, 84, 62);
        ctx.fillStyle = "rgba(180,215,235,0.28)";
        ctx.fillRect(x + 4, y + 40, 34, 54);
        // Balcony railing bars
        ctx.strokeStyle = "#6B7280";
        ctx.lineWidth = 2;
        for (let bx = x + 6; bx < x + 82; bx += 12) {
          ctx.beginPath();
          ctx.moveTo(bx, y + 72);
          ctx.lineTo(bx, y + 98);
          ctx.stroke();
        }
      }
    }
    addSubtleRainDripAndBaseAo(ctx, T, 0.08);
  });

  // Neighbor town rowhouse — warm beige ceramic tile
  tile("neighbor_beige", () => {
    ctx.fillStyle = "#D6C5AE";
    ctx.fillRect(0, 0, T, T);
    for (let y = 0; y < T; y += 26) {
      ctx.fillStyle = "rgba(0,0,0,0.05)";
      ctx.fillRect(0, y, T, 2);
    }
    for (const x of [36, 144] as const) {
      ctx.fillStyle = "#3E505C";
      ctx.fillRect(x, 60, 74, 92);
      ctx.strokeStyle = "#ECE7DF";
      ctx.lineWidth = 5;
      ctx.strokeRect(x, 60, 74, 92);
      // Classic 鐵窗 grid bars
      ctx.strokeStyle = "#8C959E";
      ctx.lineWidth = 2;
      for (let gx = x + 14; gx < x + 70; gx += 14) {
        ctx.beginPath();
        ctx.moveTo(gx, 60);
        ctx.lineTo(gx, 152);
        ctx.stroke();
      }
    }
    addSubtleRainDripAndBaseAo(ctx, T, 0.08);
  });

  // Neighbor town rowhouse — pale mint-grey East-Taiwan stucco
  tile("neighbor_mint", () => {
    ctx.fillStyle = "#C6D1CC";
    ctx.fillRect(0, 0, T, T);
    ctx.fillStyle = "#A4B3AC";
    ctx.fillRect(0, 0, T, 14);
    for (const x of [36, 144] as const) {
      ctx.fillStyle = "#3B4A54";
      ctx.fillRect(x, 64, 76, 88);
      ctx.strokeStyle = "#F3F5F4";
      ctx.lineWidth = 4;
      ctx.strokeRect(x, 64, 76, 88);
    }
    addSubtleRainDripAndBaseAo(ctx, T, 0.08);
  });

  // Louvered oak wood shoe cabinet (鞋櫃)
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
    ctx.fillStyle = "#D6DCE2";
    ctx.fillRect(108, 112, 8, 28);
    ctx.fillRect(140, 112, 8, 28);
  });

  // Brushed stainless-steel 透天厝 door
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
    ctx.fillStyle = "#D7DEE4";
    ctx.fillRect(196, 108, 18, 56);
    ctx.beginPath();
    ctx.arc(205, 92, 8, 0, Math.PI * 2);
    ctx.fill();
  });

  // Translucent ribbed blue polycarbonate 採光罩 canopy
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

  // Clean 30×30 cm warm-grey porch / 騎樓 ceramic tile
  tile("porch_tile", () => {
    ctx.fillStyle = "#CFCBC3";
    ctx.fillRect(0, 0, T, T);
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        const s = ((r + c) % 2) * 4;
        ctx.fillStyle = `rgb(${224 + s}, ${221 + s}, ${216 + s})`;
        ctx.fillRect(c * 64 + 2, r * 64 + 2, 60, 60);
      }
    }
  });

  // Recessed 2F window with authentic stainless 鐵窗 grille bars
  tile("window_grille", () => {
    ctx.fillStyle = "#3B4D5A";
    ctx.fillRect(0, 0, T, T);
    ctx.fillStyle = "rgba(180,218,240,0.28)";
    ctx.fillRect(16, 16, 104, T - 32);
    ctx.strokeStyle = "#ECEFF1";
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, T - 10, T - 10);
    ctx.strokeStyle = "#9BA6B0";
    ctx.lineWidth = 4;
    for (let x = 36; x < T - 20; x += 28) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, T);
      ctx.stroke();
    }
    for (let y = 52; y < T - 20; y += 52) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(T, y);
      ctx.stroke();
    }
  });

  // Rolling steel 鐵捲門 shutter
  tile("roller_shutter", () => {
    ctx.fillStyle = "#9CA5AC";
    ctx.fillRect(0, 0, T, T);
    for (let y = 0; y < T; y += 16) {
      ctx.fillStyle = "#B4BCC3";
      ctx.fillRect(0, y, T, 10);
      ctx.fillStyle = "#6F7880";
      ctx.fillRect(0, y + 10, T, 6);
    }
    ctx.fillStyle = "#4B545C";
    ctx.fillRect(108, T - 30, 40, 12);
    addSubtleRainDripAndBaseAo(ctx, T, 0.08);
  });

  // Red-brick 光復糖廠 heritage warehouse masonry
  tile("red_brick", () => {
    ctx.fillStyle = "#B8A99A"; // mortar
    ctx.fillRect(0, 0, T, T);
    const rows = 8;
    const rh = T / rows;
    for (let r = 0; r < rows; r++) {
      const off = r % 2 === 0 ? 0 : 32;
      for (let c = -1; c < 5; c++) {
        const shade = ((r * 11 + c * 5) & 3) * 8;
        ctx.fillStyle = `rgb(${152 + shade}, ${74 + shade * 0.5}, ${54 + shade * 0.4})`;
        ctx.fillRect(c * 64 + off + 2, r * rh + 2, 60, rh - 4);
      }
    }
    addSubtleRainDripAndBaseAo(ctx, T, 0.14);
  });

  // Dark weathered timber roof / eaves (`光復糖廠`)
  tile("timber_roof", () => {
    ctx.fillStyle = "#5B4636";
    ctx.fillRect(0, 0, T, T);
    for (let x = 0; x < T; x += 24) {
      ctx.fillStyle = "#473528";
      ctx.fillRect(x, 0, 4, T);
      ctx.fillStyle = "#6D5543";
      ctx.fillRect(x + 6, 0, 8, T);
    }
  });

  // De-islanded flush brushed concrete sidewalk apron (NO dotted charcoal pad!)
  tile("sidewalk_concrete", () => {
    ctx.fillStyle = "#BFC2BF";
    ctx.fillRect(0, 0, T, T);
    ctx.strokeStyle = "rgba(70,74,78,0.22)";
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, T / 2 - 4, T / 2 - 4);
    ctx.strokeRect(T / 2 + 2, 2, T / 2 - 4, T / 2 - 4);
    ctx.strokeRect(2, T / 2 + 2, T / 2 - 4, T / 2 - 4);
    ctx.strokeRect(T / 2 + 2, T / 2 + 2, T / 2 - 4, T / 2 - 4);
    // Subtle hairline aggregate brush
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    for (let y = 0; y < T; y += 8) ctx.fillRect(0, y, T, 2);
  });

  // Orange steel locker bank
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

  // Cream-white steel locker bank
  tile("locker_cream", () => {
    ctx.fillStyle = "#F7F4EE";
    ctx.fillRect(0, 0, T, T);
    ctx.strokeStyle = "#D4CEC2";
    ctx.lineWidth = 5;
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 2; c++) {
        ctx.strokeRect(c * 128 + 4, r * 64 + 4, 120, 56);
        ctx.fillStyle = "#F06423";
        ctx.fillRect(c * 128 + 12, r * 64 + 12, 42, 16);
        ctx.fillStyle = "#FFFFFF";
        ctx.font = "bold 11px monospace";
        ctx.fillText(`A${r * 2 + c + 1}`, c * 128 + 18, r * 64 + 24);
        ctx.fillStyle = "#8C939A";
        ctx.fillRect(c * 128 + 100, r * 64 + 24, 10, 20);
      }
    }
  });

  // Jade-green postal locker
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

  // Corrugated blue/green Taiwanese rooftop tin shed (`頂樓加蓋`)
  tile("tin_roof", () => {
    ctx.fillStyle = "#4B768B";
    ctx.fillRect(0, 0, T, T);
    for (let x = 0; x < T; x += 20) {
      ctx.fillStyle = "#6292A8";
      ctx.fillRect(x, 0, 8, T);
      ctx.fillStyle = "#355769";
      ctx.fillRect(x + 12, 0, 8, T);
    }
  });

  // AC outdoor condenser (`冷氣室外機`)
  tile("ac_unit", () => {
    ctx.fillStyle = "#E5E7EB";
    ctx.fillRect(0, 0, T, T);
    ctx.strokeStyle = "#9CA3AF";
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, T - 12, T - 12);
    ctx.fillStyle = "#374151";
    ctx.beginPath();
    ctx.arc(98, 128, 76, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#9CA3AF";
    ctx.lineWidth = 4;
    for (let y = 64; y < 194; y += 16) {
      ctx.beginPath();
      ctx.moveTo(28, y);
      ctx.lineTo(168, y);
      ctx.stroke();
    }
    ctx.fillStyle = "#CBD5E1";
    ctx.fillRect(190, 42, 46, 170);
  });

  // Electric utility meter (`電表箱`)
  tile("meter_box", () => {
    ctx.fillStyle = "#D1D5DB";
    ctx.fillRect(0, 0, T, T);
    ctx.strokeStyle = "#6B7280";
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, T - 20, T - 20);
    ctx.fillStyle = "#1E293B";
    ctx.fillRect(46, 48, 164, 92);
    ctx.fillStyle = "#94A3B8";
    ctx.beginPath();
    ctx.arc(128, 94, 34, 0, Math.PI * 2);
    ctx.fill();
  });

  // Single-family brushed stainless-steel mailbox
  tile("mailbox_ss", () => {
    ctx.fillStyle = "#C9D1D9";
    ctx.fillRect(0, 0, T, T);
    ctx.strokeStyle = "#64748B";
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, T - 16, T - 16);
    ctx.fillStyle = "#1E293B";
    ctx.fillRect(36, 52, 184, 24);
    ctx.fillStyle = "#94A3B8";
    ctx.fillRect(106, 128, 44, 16);
  });

  // Warm light-grey 3D recessed cubby interior (`luma > 0.70`, ZERO #000 void!)
  tile("cubby_lit", () => {
    ctx.fillStyle = CUBBY_LIT_HEX;
    ctx.fillRect(0, 0, T, T);
    // Subtle inner corner fold highlight & lip shadow (warm light-grey bounce)
    const g = ctx.createRadialGradient(T / 2, T / 2, 24, T / 2, T / 2, T * 0.72);
    g.addColorStop(0, "rgba(255,255,255,0.22)");
    g.addColorStop(1, "rgba(85,95,105,0.24)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, T, T);
    ctx.strokeStyle = "#A0A8B0";
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, T - 10, T - 10);
  });

  // Cream locker single active door front w/ ID & latch
  tile("locker_label", () => {
    ctx.fillStyle = "#FAF7F0";
    ctx.fillRect(0, 0, T, T);
    ctx.strokeStyle = "#F06423";
    ctx.lineWidth = 10;
    ctx.strokeRect(6, 6, T - 12, T - 12);
    ctx.fillStyle = "#F06423";
    ctx.fillRect(24, 24, 80, 34);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 22px monospace";
    ctx.fillText("B07", 44, 48);
    ctx.fillStyle = "#64748B";
    ctx.fillRect(204, 96, 22, 62);
  });

  // Aspect-ratio-compensated Check-In Cash Kiosk (`報到繳費機`, box 0.72×1.78 => ratio 0.404!)
  tile("kiosk_front", () => {
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, T, T);
    ctx.fillStyle = "#F06423";
    ctx.fillRect(0, 0, T, 28);
    ctx.save();
    ctx.translate(128, 19);
    ctx.scale(1, 0.72 / 1.78);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 40px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("報到繳費機", 0, 12);
    ctx.restore();

    // Glowing touchscreen — aspect-corrected crisp text with generous horizontal padding!
    ctx.fillStyle = "#0EA5E9";
    ctx.fillRect(24, 40, 208, 92);
    ctx.strokeStyle = "#38BDF8";
    ctx.lineWidth = 4;
    ctx.strokeRect(24, 40, 208, 92);
    ctx.save();
    ctx.translate(128, 86);
    ctx.scale(1, 0.72 / 1.78);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 25px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("請掃描取件條碼", 0, 6);
    ctx.fillStyle = "#E0F2FE";
    ctx.font = "bold 18px sans-serif";
    ctx.fillText("JUPI SMARTBOX", 0, 48);
    ctx.restore();

    // Barcode scanner glass window
    ctx.fillStyle = "#0F172A";
    ctx.fillRect(62, 148, 132, 26);
    ctx.fillStyle = "#EF4444";
    ctx.fillRect(82, 159, 92, 4);
    // Bill slot + coin cup
    ctx.fillStyle = "#334155";
    ctx.fillRect(48, 192, 70, 14);
    ctx.fillStyle = "#64748B";
    ctx.fillRect(142, 190, 62, 40);
  });

  // Clean concrete apron foundation skirt
  tile("concrete_skirt", () => {
    ctx.fillStyle = "#9FA4A8";
    ctx.fillRect(0, 0, T, T);
    ctx.fillStyle = "rgba(0,0,0,0.08)";
    for (let y = 0; y < T; y += 64) ctx.fillRect(0, y, T, 3);
  });

  // Depot yellow/black wheel stop (`車輪擋`)
  tile("wheel_stop", () => {
    ctx.fillStyle = "#1E2429";
    ctx.fillRect(0, 0, T, T);
    ctx.fillStyle = "#F4C430";
    for (let x = 0; x < T; x += 64) ctx.fillRect(x, 0, 32, T);
  });

  // Parked scooter paint
  tile("scooter_paint", () => {
    ctx.fillStyle = "#2E6D9E";
    ctx.fillRect(0, 0, T, T);
    ctx.fillStyle = "#1E2429";
    ctx.fillRect(0, 180, T, 76);
  });

  // Locker door inner flange grey metal
  tile("door_flange", () => {
    ctx.fillStyle = "#D8DDE2";
    ctx.fillRect(0, 0, T, T);
    ctx.strokeStyle = "#AEB6BE";
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, T - 8, T - 8);
  });

  ctx.restore();
  tex.update(false);
}

function applyCraftTile(mesh: Mesh, tileId: CraftTileId): Mesh {
  const [col, row] = CRAFT_TILE_COORDS[tileId];
  const u0 = col / ATLAS_COLS + 0.004;
  const u1 = (col + 1) / ATLAS_COLS - 0.004;
  const vTop = row / ATLAS_ROWS + 0.008;
  const vBot = (row + 1) / ATLAS_ROWS - 0.008;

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

function applyCraftTileFrontZ(mesh: Mesh, tileId: CraftTileId, w: number, h: number): Mesh {
  const [col, row] = CRAFT_TILE_COORDS[tileId];
  const u0 = col / ATLAS_COLS + 0.004;
  const u1 = (col + 1) / ATLAS_COLS - 0.004;
  const vTop = row / ATLAS_ROWS + 0.008;
  const vBot = (row + 1) / ATLAS_ROWS - 0.008;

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
  private signAtlasDirty = false;
  readonly signAtlasMat: StandardMaterial;
  readonly m3Atlas: M3WorldAtlas;
  private readonly SIGN_ATLAS_SLOTS = 8;

  constructor(scene: Scene) {
    this.scene = scene;
    this.m3Atlas = M3WorldAtlas.forScene(scene);

    this.craftAtlasTex = new DynamicTexture(
      "courierCraftAtlasTex",
      { width: 1024, height: 512 },
      scene,
      false,
    );
    this.craftAtlasTex.hasAlpha = false;
    paintCraftAtlas(this.craftAtlasTex);

    this.sharedKitMat = new StandardMaterial("courierKit_sharedMat", scene);
    this.sharedKitMat.diffuseTexture = this.craftAtlasTex;
    this.sharedKitMat.emissiveTexture = this.craftAtlasTex;
    this.sharedKitMat.emissiveColor = new Color3(0.62, 0.62, 0.62); // Bright crisp daylight/500-lux response
    this.sharedKitMat.specularColor = new Color3(0.08, 0.08, 0.08);
    this.sharedKitMat.backFaceCulling = false;

    this.sharedGlowMat = new StandardMaterial("courierKit_glowMat", scene);
    this.sharedGlowMat.diffuseColor = Color3.White();
    this.sharedGlowMat.emissiveColor = new Color3(0.98, 0.97, 0.93);
    this.sharedGlowMat.specularColor = new Color3(0, 0, 0);
    this.sharedGlowMat.disableLighting = true;

    this.sharedCurbMat = getSharedVertexColorPropMat(scene);

    this.signAtlasTex = new DynamicTexture("courierSignAtlasTex", { width: 1024, height: 1024 }, scene, false);
    this.signAtlasTex.hasAlpha = false;
    scene.onBeforeRenderObservable.add(() => {
      if (this.signAtlasDirty) {
        this.signAtlasDirty = false;
        this.signAtlasTex.update(false);
      }
    });
    this.signAtlasMat = new StandardMaterial("courierKit_signAtlasMat", scene);
    this.signAtlasMat.diffuseTexture = this.signAtlasTex;
    this.signAtlasMat.emissiveTexture = this.signAtlasTex;
    this.signAtlasMat.emissiveColor = new Color3(0.92, 0.92, 0.92);
    this.signAtlasMat.specularColor = new Color3(0, 0, 0);
    this.signAtlasMat.backFaceCulling = false;
    this.signAtlasMat.disableLighting = true;
  }

  /** Rec 709 relative luminance of the recessed 3D cubby interior tile (asserted > 0.22). */
  getCubbyInteriorLuma(): number {
    const c = Color3.FromHexString(CUBBY_LIT_HEX);
    return Number((0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b).toFixed(4));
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

  private addContactAoDecals(
    parent: TransformNode,
    stopId: string,
    patches: readonly [number, number, number, number, number][], // [x, y, z, w, l]
  ): void {
    if (patches.length === 0) return;
    const master = MeshBuilder.CreateGround(`contactShadow_stop_${stopId}`, { width: 1, height: 1 }, this.scene);
    master.material = getContactBlobMaterial(this.scene);
    master.parent = parent;
    master.isPickable = false;
    master.receiveShadows = false;
    master.metadata = { contactAoKind: "oriented-softbox", fadeUnderShadow: true, patchCount: patches.length };
    const buf = new Float32Array(patches.length * 16);
    patches.forEach(([x, y, z, w, l], i) => {
      const m = Matrix.Scaling(w, 1, l);
      m.setTranslationFromFloats(x, y + 0.015, z);
      m.copyToArray(buf, i * 16);
    });
    master.thinInstanceSetBuffer("matrix", buf, 16, false);
    master.thinInstanceCount = patches.length;
  }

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
    const slotH = 1024 / this.SIGN_ATLAS_SLOTS;
    const y0 = slotIdx * slotH;
    const ctx = this.signAtlasTex.getContext() as CanvasRenderingContext2D;

    ctx.save();
    ctx.translate(0, y0);
    ctx.fillStyle = params.bgHex;
    ctx.fillRect(0, 0, 1024, slotH);
    if (params.isHousePlate) {
      // Compact authentic Taiwanese green/white 門牌 proportions (aspect-compensated!)
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = 14;
      ctx.strokeRect(14, 10, 996, slotH - 20);
      ctx.fillStyle = "#FFFFFF";
      ctx.font = "bold 54px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(params.titleZh, 512, 68);
      ctx.font = "bold 28px sans-serif";
      ctx.fillText(params.subZh, 512, 104);
    } else {
      ctx.fillStyle = params.accentHex;
      ctx.fillRect(0, 104, 1024, 24);
      ctx.fillStyle = params.textHex;
      ctx.font = "bold 46px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(params.titleZh, 512, 56, 920);
      ctx.font = "bold 24px sans-serif";
      ctx.fillText(params.subZh, 512, 90, 920);
    }
    ctx.restore();
    this.signAtlasDirty = true;

    const vTop = slotIdx / this.SIGN_ATLAS_SLOTS + 0.004;
    const vBot = (slotIdx + 1) / this.SIGN_ATLAS_SLOTS - 0.004;
    const sign = MeshBuilder.CreateBox("stopFasciaSign", { width: params.width, height: params.height, depth: 0.04 }, this.scene);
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
      [0.32, 0.24, 0.34],
      [0.38, 0.28, 0.40],
      [0.42, 0.32, 0.44],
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
   * M3.0 De-islanded flush concrete sidewalk apron wrapped with a merged 12° sloped
   * driveway ramp, concrete curb, storm-drain grate (`水溝蓋`), and sloped embankment
   * skirts extending -1.5 m below terrain grade (ZERO sheer 90° vertical concrete cliffs!).
   */
  private addConcreteSidewalkApron(
    parts: Mesh[],
    m3Parts: Mesh[],
    widthM: number,
    depthM: number,
    centerZ: number,
  ): void {
    const hw = widthM * 0.5;
    const zFront = centerZ - depthM * 0.5;
    const zBack = centerZ + depthM * 0.5;

    const top = MeshBuilder.CreateBox("apronTop", { width: widthM, height: 0.06, depth: depthM }, this.scene);
    top.position.set(0, -0.03, centerZ);
    applyCraftTile(top, "sidewalk_concrete");
    parts.push(top);

    // Front 12° sloped drive-on asphalt ramp (drop 0.34 m over ~1.6 m => tan(12°) ≈ 0.213)
    const rampDepth = 1.6;
    const rampDrop = 0.34;
    const ramp = MeshBuilder.CreateBox("apronRampFront", { width: widthM + 0.4, height: 0.08, depth: rampDepth }, this.scene);
    ramp.position.set(0, -rampDrop * 0.5 - 0.02, zFront - rampDepth * 0.5 + 0.05);
    ramp.rotation.x = Math.atan2(rampDrop, rampDepth); // ~12° downward slope toward road
    applyCraftTile(ramp, "concrete_skirt");
    parts.push(ramp);

    // Front concrete curb lip + recessed storm-drain grate (`水溝蓋`) on m3_world_atlas
    const curbFront = MeshBuilder.CreateBox("apronCurbF", { width: widthM, height: 0.14, depth: 0.22 }, this.scene);
    curbFront.position.set(0, -0.06, zFront - 0.04);
    applyCraftTile(curbFront, "sidewalk_concrete");
    parts.push(curbFront);

    for (const gx of [-hw * 0.55, 0, hw * 0.55] as const) {
      const grate = MeshBuilder.CreateBox(`apronGrate_${gx}`, { width: 1.15, height: 0.04, depth: 0.34 }, this.scene);
      grate.position.set(gx, -0.045, zFront - 0.32);
      this.m3Atlas.applyUv(grate, "storm_drain_grate");
      m3Parts.push(grate);
    }

    // Sloped embankment skirts on left, right, back & front base extending -1.5 m below grade
    const skirtDrop = 1.5;
    const skirtFlare = 2.6; // smooth angled berm instead of vertical cliff wall!
    const slopeLen = Math.hypot(skirtDrop, skirtFlare);
    const slopeAngle = Math.atan2(skirtDrop, skirtFlare);

    const skirtL = MeshBuilder.CreateBox("apronSkirtL", { width: slopeLen, height: 0.14, depth: depthM + skirtFlare * 1.4 }, this.scene);
    skirtL.position.set(-hw - skirtFlare * 0.45, -skirtDrop * 0.5 - 0.02, centerZ);
    skirtL.rotation.z = slopeAngle;
    applyCraftTile(skirtL, "concrete_skirt");
    parts.push(skirtL);

    const skirtR = MeshBuilder.CreateBox("apronSkirtR", { width: slopeLen, height: 0.14, depth: depthM + skirtFlare * 1.4 }, this.scene);
    skirtR.position.set(hw + skirtFlare * 0.45, -skirtDrop * 0.5 - 0.02, centerZ);
    skirtR.rotation.z = -slopeAngle;
    applyCraftTile(skirtR, "concrete_skirt");
    parts.push(skirtR);

    const skirtB = MeshBuilder.CreateBox("apronSkirtB", { width: widthM + skirtFlare * 1.6, height: 0.14, depth: slopeLen }, this.scene);
    skirtB.position.set(0, -skirtDrop * 0.5 - 0.02, zBack + skirtFlare * 0.45);
    skirtB.rotation.x = -slopeAngle;
    applyCraftTile(skirtB, "concrete_skirt");
    parts.push(skirtB);

    // Sub-grade foundation toe wall tucked below the front ramp (-0.34 .. -1.50 m)
    const toeF = MeshBuilder.CreateBox("apronToeF", { width: widthM + 0.6, height: 1.25, depth: 0.35 }, this.scene);
    toeF.position.set(0, -0.92, zFront - rampDepth + 0.1);
    applyCraftTile(toeF, "concrete_skirt");
    parts.push(toeF);
  }

  addCurbDecal(parent: TransformNode, zoneType: CurbZoneType, lengthM = 7.4, zOffset = -2.35): Mesh {
    const parts: Mesh[] = [];
    const strip = MeshBuilder.CreateBox("curbStrip", { width: lengthM, height: 0.025, depth: 0.22 }, this.scene);
    strip.position.set(0, 0.015, zOffset);
    parts.push(strip);
    if (zoneType === "loading_bay") {
      const borderL = MeshBuilder.CreateBox("bayL", { width: 0.20, height: 0.025, depth: 2.5 }, this.scene);
      borderL.position.set(-lengthM * 0.5, 0.015, zOffset - 1.25);
      parts.push(borderL);
      const borderR = MeshBuilder.CreateBox("bayR", { width: 0.20, height: 0.025, depth: 2.5 }, this.scene);
      borderR.position.set(lengthM * 0.5, 0.015, zOffset - 1.25);
      parts.push(borderR);
    }
    const curbColor = new Color3(0.96, 0.77, 0.19);
    for (const part of parts) bakeVertexColor(part, curbColor);
    return this.mergeKitMeshes(parts, `curbDecal_${zoneType}`, this.sharedCurbMat, parent);
  }

  private addParkedScooter(parts: Mesh[], x: number, y: number, z: number, yaw: number): void {
    const body = MeshBuilder.CreateBox("sc_body", { width: 0.44, height: 0.44, depth: 1.48 }, this.scene);
    body.position.set(x, y + 0.46, z);
    body.rotation.y = yaw;
    applyCraftTile(body, "scooter_paint");
    parts.push(body);

    const apron = MeshBuilder.CreateBox("sc_apron", { width: 0.46, height: 0.62, depth: 0.24 }, this.scene);
    apron.position.set(x + Math.sin(yaw) * 0.54, y + 0.68, z + Math.cos(yaw) * 0.54);
    apron.rotation.y = yaw;
    applyCraftTile(apron, "scooter_paint");
    parts.push(apron);

    const seat = MeshBuilder.CreateBox("sc_seat", { width: 0.34, height: 0.14, depth: 0.62 }, this.scene);
    seat.position.set(x - Math.sin(yaw) * 0.18, y + 0.72, z - Math.cos(yaw) * 0.18);
    seat.rotation.y = yaw;
    applyCraftTile(seat, "wheel_stop");
    parts.push(seat);

    for (const sz of [-0.52, 0.56] as const) {
      const wheel = MeshBuilder.CreateCylinder(`sc_w_${sz}`, { diameter: 0.40, height: 0.12, tessellation: 10 }, this.scene);
      wheel.rotation.z = Math.PI / 2;
      wheel.rotation.y = yaw;
      wheel.position.set(x + Math.sin(yaw) * sz, y + 0.20, z + Math.cos(yaw) * sz);
      applyCraftTile(wheel, "wheel_stop");
      parts.push(wheel);
    }
  }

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
    const m3Parts: Mesh[] = [];
    const glowParts: Mesh[] = [];
    const aoPatches: [number, number, number, number, number][] = [];
    let lockerDoorPivot: TransformNode | null = null;
    let activeLockerDoorMesh: Mesh | null = null;
    let cvsSlidingDoorPivot: TransformNode | null = null;

    // De-islanded flush concrete sidewalk apron (widen toutian apron & guard_lobby so flanking shells never overhang!)
    const apronW = params.archetype === "toutian" ? 16.0 : params.archetype === "guard_lobby" ? 14.4 : params.archetype === "cvs" ? 11.4 : 10.6;
    const apronD = params.archetype === "toutian" ? 10.2 : params.archetype === "guard_lobby" ? 11.2 : 8.8;
    const apronZ = params.archetype === "toutian" ? -0.4 : params.archetype === "guard_lobby" ? 0.6 : -1.6;
    this.addConcreteSidewalkApron(parts, m3Parts, apronW, apronD, apronZ);
    if (params.curbZoneType) {
      this.addCurbDecal(root, params.curbZoneType, 7.6, -2.35);
    }

    if (params.archetype === "smart_locker" || params.archetype === "ibox") {
      const isIbox = params.archetype === "ibox";
      const wallTile: CraftTileId = isIbox ? "cream_wall" : "smart_wall_orange";

      const floor = MeshBuilder.CreateBox("sl_floor", { width: 6.8, height: 0.12, depth: 4.4 }, this.scene);
      floor.position.set(0, 0.06, 0);
      applyCraftTile(floor, "porch_tile");
      parts.push(floor);

      const backWall = MeshBuilder.CreateBox("sl_back", { width: 6.8, height: 3.18, depth: 0.16 }, this.scene);
      backWall.position.set(0, 1.66, 2.12);
      applyCraftTile(backWall, wallTile);
      parts.push(backWall);

      for (const sx of [-3.32, 3.32] as const) {
        const sideW = MeshBuilder.CreateBox(`sl_side_${sx}`, { width: 0.16, height: 3.18, depth: 4.4 }, this.scene);
        sideW.position.set(sx, 1.66, 0);
        applyCraftTile(sideW, wallTile);
        parts.push(sideW);
      }

      const roof = MeshBuilder.CreateBox("sl_roof", { width: 7.0, height: 0.26, depth: 4.7 }, this.scene);
      roof.position.set(0, 3.30, -0.05);
      applyCraftTile(roof, isIbox ? "locker_jade" : "locker_orange");
      parts.push(roof);

      // 6 Bright LED Grid Ceiling Panels (`輕鋼架平板燈`, 500-lux commercial aesthetic!)
      for (const lx of [-1.95, 0.0, 1.95] as const) {
        for (const lz of [-0.65, 0.95] as const) {
          const led = MeshBuilder.CreateBox(`sl_led_${lx}_${lz}`, { width: 1.32, height: 0.04, depth: 0.95 }, this.scene);
          led.position.set(lx, 3.14, lz);
          glowParts.push(led);
        }
      }

      // M3.0: 4 UNIQUE Smart-Locker Column Banks (ZERO duplicate A1–A8!)
      // Bank L (L01–L08 orange return bank) + Bank A (A01–A08) + Bank B (B01–B08) + Bank M (M13–M20)
      const bankD = 0.62;
      const bankZ = 1.68;
      const frontZ = bankZ - bankD * 0.5; // 1.37
      let cubW = 0.62, cubH = 0.42, cubD = 0.45, cx = -0.22, cy = 1.20;
      if (isIbox) {
        const returnBank = MeshBuilder.CreateBox("sl_retBank", { width: 1.45, height: 2.10, depth: bankD }, this.scene);
        returnBank.position.set(-2.45, 1.17, bankZ);
        applyCraftTileFrontZ(returnBank, "locker_jade", 1.45, 2.10);
        parts.push(returnBank);

        const bkLeft = MeshBuilder.CreateBox("sl_bkLeft", { width: 1.16, height: 2.10, depth: bankD }, this.scene);
        bkLeft.position.set(-1.11, 1.17, bankZ);
        applyCraftTileFrontZ(bkLeft, "locker_jade", 1.16, 2.10);
        parts.push(bkLeft);

        const bkRight = MeshBuilder.CreateBox("sl_bkRight", { width: 1.76, height: 2.10, depth: bankD }, this.scene);
        bkRight.position.set(0.97, 1.17, bankZ);
        applyCraftTileFrontZ(bkRight, "locker_jade", 1.76, 2.10);
        parts.push(bkRight);

        // Top header & bottom base around center cubby on e郵櫃
        const bkTop = MeshBuilder.CreateBox("sl_bkTop", { width: 0.62, height: 0.81, depth: bankD }, this.scene);
        bkTop.position.set(-0.22, 1.815, bankZ);
        applyCraftTileFrontZ(bkTop, "locker_jade", 0.62, 0.81);
        parts.push(bkTop);
        const bkBot = MeshBuilder.CreateBox("sl_bkBot", { width: 0.62, height: 0.87, depth: bankD }, this.scene);
        bkBot.position.set(-0.22, 0.555, bankZ);
        applyCraftTileFrontZ(bkBot, "locker_jade", 0.62, 0.87);
        parts.push(bkBot);
      } else {
        // M5.0: Flush 4-bank contiguous layout with ZERO grey breakout column!
        // The real 3D recessed open M19 cubby lives strictly IN-PLACE at Bank M bottom-left (r=3, c=0).
        const bankL = MeshBuilder.CreateBox("sl_bank_L", { width: 1.45, height: 2.10, depth: bankD }, this.scene);
        bankL.position.set(-2.125, 1.17, bankZ);
        this.m3Atlas.applyUvFrontZ(bankL, "locker_L", 1.45, 2.10);
        m3Parts.push(bankL);

        const bankA = MeshBuilder.CreateBox("sl_bank_A", { width: 1.16, height: 2.10, depth: bankD }, this.scene);
        bankA.position.set(-0.82, 1.17, bankZ);
        this.m3Atlas.applyUvFrontZ(bankA, "locker_A", 1.16, 2.10);
        m3Parts.push(bankA);

        // Bank M (x: -0.24..+0.92, w=1.16, y: 0.12..2.22, h=2.10) sliced cleanly around M19 notch!
        const mW = 1.16, mH = 2.10, mCellW = mW * 0.5, mCellH = mH * 0.25;
        const mRect = M3_ATLAS_RECTS.locker_M;
        const mMidU = (mRect.u0 + mRect.u1) * 0.5;
        const mBotTopV = mRect.vBot + (mRect.vTop - mRect.vBot) * 0.25;
        const mapSubRect = (mesh: Mesh, w: number, h: number, u0: number, u1: number, vBot: number, vTop: number) => {
          const pos = mesh.getVerticesData("position");
          const norm = mesh.getVerticesData("normal");
          const uvs = mesh.getVerticesData("uv");
          if (!pos || !norm || !uvs) return;
          const out = new Float32Array(uvs.length);
          for (let i = 0; i < pos.length / 3; i++) {
            if (norm[i * 3 + 2]! < -0.7) {
              const un = Math.max(0, Math.min(1, (pos[i * 3]! + w * 0.5) / w));
              const vn = Math.max(0, Math.min(1, (pos[i * 3 + 1]! + h * 0.5) / h));
              out[i * 2] = u0 + un * (u1 - u0);
              out[i * 2 + 1] = vBot + vn * (vTop - vBot);
            } else {
              out[i * 2] = (u0 + u1) * 0.5;
              out[i * 2 + 1] = (vBot + vTop) * 0.5;
            }
          }
          mesh.setVerticesData("uv", out);
        };
        // Upper 3 rows (M13..M18)
        const mTopH = mH - mCellH;
        const bankMTop = MeshBuilder.CreateBox("sl_bank_M_top", { width: mW, height: mTopH, depth: bankD }, this.scene);
        bankMTop.position.set(0.34, 0.12 + mCellH + mTopH * 0.5, bankZ);
        mapSubRect(bankMTop, mW, mTopH, mRect.u0, mRect.u1, mBotTopV, mRect.vTop);
        m3Parts.push(bankMTop);
        // Bottom-right cell (M20)
        const bankM20 = MeshBuilder.CreateBox("sl_bank_M20", { width: mCellW, height: mCellH, depth: bankD }, this.scene);
        bankM20.position.set(-0.24 + mCellW * 1.5, 0.12 + mCellH * 0.5, bankZ);
        mapSubRect(bankM20, mCellW, mCellH, mMidU, mRect.u1, mRect.vBot, mBotTopV);
        m3Parts.push(bankM20);
        // Rear cabinet backing strictly behind the recessed M19 cavity
        const mBackD = bankD - cubD;
        const bankMBack = MeshBuilder.CreateBox("sl_bank_M_back", { width: mCellW, height: mCellH, depth: mBackD }, this.scene);
        bankMBack.position.set(-0.24 + mCellW * 0.5, 0.12 + mCellH * 0.5, frontZ + cubD + mBackD * 0.5);
        mapSubRect(bankMBack, mCellW, mCellH, mRect.u0, mMidU, mRect.vBot, mBotTopV);
        m3Parts.push(bankMBack);

        // Bank B (B01–B08 right column)
        const bankB = MeshBuilder.CreateBox("sl_bank_B", { width: 1.00, height: 2.10, depth: bankD }, this.scene);
        bankB.position.set(1.42, 1.17, bankZ);
        this.m3Atlas.applyUvFrontZ(bankB, "locker_B", 1.00, 2.10);
        m3Parts.push(bankB);

        // Unify M19 3D recessed cubby dimensions & position directly into M19 slot!
        cubW = mCellW;
        cubH = mCellH;
        cx = -0.24 + mCellW * 0.5; // +0.05
        cy = 0.12 + mCellH * 0.5;  // +0.3825

        root.metadata = {
          ...(root.metadata ?? {}),
          lockerBankLabels: ["L01-L08", "A01-A08", "M13-M20", "B01-B08"],
          activeCubbyLabel: "M19",
          openLockerDoorLabel: "M19",
          singleInPlaceLockerM19SlotCount: 1,
          openM19DoorUsesCompactBadgeUv: true,
          openM19DoorBadgeSpec: { widthFrac: 0.38, heightFrac: 0.22, innerFaceNeutral: true },
          closedLockerLabels: [
            "L01", "L02", "L03", "L04", "L05", "L06", "L07", "L08",
            "A01", "A02", "A03", "A04", "A05", "A06", "A07", "A08",
            "M13", "M14", "M15", "M16", "M17", "M18", "M20",
            "B01", "B02", "B03", "B04", "B05", "B06", "B07", "B08",
          ],
          duplicateLockerSlotLabels: 0,
        };
      }

      // REAL 5-Sided 45 cm Recessed 3D Sheet-Metal Cubby Cavity (`cubby_lit`, warm grey luma ~0.76!)
      const midZ = frontZ + cubD * 0.5;   // 1.595
      const cubBot = MeshBuilder.CreateBox("sl_cubBot", { width: cubW, height: 0.02, depth: cubD }, this.scene);
      cubBot.position.set(cx, cy - cubH * 0.5 + 0.01, midZ);
      applyCraftTile(cubBot, "cubby_lit");
      parts.push(cubBot);
      const cubTop = MeshBuilder.CreateBox("sl_cubTop", { width: cubW, height: 0.02, depth: cubD }, this.scene);
      cubTop.position.set(cx, cy + cubH * 0.5 - 0.01, midZ);
      applyCraftTile(cubTop, "cubby_lit");
      parts.push(cubTop);
      const cubL = MeshBuilder.CreateBox("sl_cubL", { width: 0.02, height: cubH, depth: cubD }, this.scene);
      cubL.position.set(cx - cubW * 0.5 + 0.01, cy, midZ);
      applyCraftTile(cubL, "cubby_lit");
      parts.push(cubL);
      const cubR = MeshBuilder.CreateBox("sl_cubR", { width: 0.02, height: cubH, depth: cubD }, this.scene);
      cubR.position.set(cx + cubW * 0.5 - 0.01, cy, midZ);
      applyCraftTile(cubR, "cubby_lit");
      parts.push(cubR);
      const cubBack = MeshBuilder.CreateBox("sl_cubBack", { width: cubW, height: cubH, depth: 0.02 }, this.scene);
      cubBack.position.set(cx, cy, frontZ + cubD - 0.01);
      applyCraftTile(cubBack, "cubby_lit");
      parts.push(cubBack);

      // Subtle LED shelf bounce inside the active cubby so parcel pops cleanly!
      const cubGlow = MeshBuilder.CreateBox("sl_cubLed", { width: 0.42, height: 0.012, depth: 0.06 }, this.scene);
      cubGlow.position.set(cx, cy + cubH * 0.5 - 0.024, frontZ + 0.14);
      glowParts.push(cubGlow);

      // Crisp kraft parcel visibly SEATED INSIDE the recessed 3D cubby!
      this.buildParcelCartonCluster(root, cx, cy - cubH * 0.5 + 0.022, frontZ + 0.22, 1, false);

      // Check-In Cash Kiosk (`報到繳費機`) w/ aspect-ratio-corrected screen!
      const kiosk = MeshBuilder.CreateBox("sl_kiosk", { width: 0.72, height: 1.78, depth: 0.52 }, this.scene);
      kiosk.position.set(2.42, 1.01, 1.68);
      applyCraftTileFrontZ(kiosk, "kiosk_front", 0.72, 1.78);
      parts.push(kiosk);

      // Outward-opening hinged locker door (`-1.18 rad` `< -1.10 rad`, 15 mm flange thickness!)
      // M5.0: anchored RIGHT ON the right edge of the in-place cubby (`cx + cubW * 0.5`)!
      lockerDoorPivot = new TransformNode("sl_activeDoorPivot", this.scene);
      lockerDoorPivot.parent = root;
      lockerDoorPivot.position.set(cx + cubW * 0.5, cy, frontZ - 0.008);
      activeLockerDoorMesh = MeshBuilder.CreateBox(
        "sl_activeDoor",
        { width: cubW, height: cubH, depth: 0.015 },
        this.scene,
      );
      activeLockerDoorMesh.position.set(-cubW * 0.5, 0, 0);
      if (isIbox) {
        applyCraftTileFrontZ(activeLockerDoorMesh, "locker_jade", cubW, cubH);
        activeLockerDoorMesh.material = this.sharedKitMat;
      } else {
        // M4.0: Label BOTH outer & inner door faces clearly with `M19` matching live PDA toast!
        this.m3Atlas.applyUvBothZ(activeLockerDoorMesh, "locker_door_M19", cubW, cubH);
        activeLockerDoorMesh.material = this.m3Atlas.material;
      }
      activeLockerDoorMesh.parent = lockerDoorPivot;
      lockerDoorPivot.rotation.y = -1.18; // OUTWARD swing (< -1.10 rad) revealing lit cubby & legible M19 label!

      // Soft ~8–10 cm floor-wall contact AO strip directly beneath locker kickplates & kiosk!
      aoPatches.push([2.42, 0.125, 1.50, 0.98, 0.82]);
      aoPatches.push([-0.68, 0.125, 1.38, 5.20, 0.28]);
      aoPatches.push([2.42, 0.125, 1.36, 0.96, 0.24]);

      // Sugar-Mill Heritage red-brick & timber warehouse backdrop behind 光復糖廠 e郵櫃!
      if (isIbox) {
        const millWall = MeshBuilder.CreateBox("mill_wall", { width: 14.0, height: 5.8, depth: 3.6 }, this.scene);
        millWall.position.set(0, 2.9, 7.6);
        applyCraftTile(millWall, "red_brick");
        parts.push(millWall);
        const millRoof = MeshBuilder.CreateBox("mill_roof", { width: 14.8, height: 0.45, depth: 4.8 }, this.scene);
        millRoof.position.set(0, 6.0, 7.6);
        millRoof.rotation.x = 0.14;
        applyCraftTile(millRoof, "timber_roof");
        parts.push(millRoof);
        for (const wx of [-4.5, -1.5, 1.5, 4.5] as const) {
          const mWin = MeshBuilder.CreateBox(`mill_win_${wx}`, { width: 1.4, height: 2.0, depth: 0.16 }, this.scene);
          mWin.position.set(wx, 3.2, 5.75);
          applyCraftTile(mWin, "window_grille");
          parts.push(mWin);
        }
      }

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
        posZ: -2.42,
      });
    } else if (params.archetype === "toutian") {
      // Authentic 2.5–3.5F East-Taiwan Rowhouse (`透天厝`) flanked by adjacent party-wall neighbors!
      const floor = MeshBuilder.CreateBox("tt_floor", { width: 5.2, height: 0.12, depth: 3.6 }, this.scene);
      floor.position.set(0, 0.06, 0);
      applyCraftTile(floor, "porch_tile");
      parts.push(floor);

      const wall = MeshBuilder.CreateBox("tt_wall", { width: 5.2, height: 3.4, depth: 0.24 }, this.scene);
      wall.position.set(0, 1.78, 1.68);
      applyCraftTile(wall, "erdinggua_tile");
      parts.push(wall);

      // 2F & 3F Upper Story Shell (`二丁掛` facade) + 3.5F Rooftop Tin Shed (`頂樓加蓋`)
      const upper = MeshBuilder.CreateBox("tt_upper", { width: 5.2, height: 6.2, depth: 3.8 }, this.scene);
      upper.position.set(0, 6.5, 3.2);
      applyCraftTile(upper, "erdinggua_tile");
      parts.push(upper);

      // 2F & 3F Recessed Windows w/ Stainless `鐵窗` Grilles
      for (const wy of [4.85, 7.75] as const) {
        const winL = MeshBuilder.CreateBox(`tt_winL_${wy}`, { width: 1.55, height: 1.55, depth: 0.14 }, this.scene);
        winL.position.set(-1.18, wy, 1.26);
        applyCraftTile(winL, "window_grille");
        parts.push(winL);
        const winR = MeshBuilder.CreateBox(`tt_winR_${wy}`, { width: 1.55, height: 1.55, depth: 0.14 }, this.scene);
        winR.position.set(1.18, wy, 1.26);
        applyCraftTile(winR, "window_grille");
        parts.push(winR);
      }

      // 2F Balcony Concrete Slab & Railing
      const balc = MeshBuilder.CreateBox("tt_balc", { width: 5.2, height: 0.18, depth: 0.95 }, this.scene);
      balc.position.set(0, 3.52, 1.05);
      applyCraftTile(balc, "pebble_wash");
      parts.push(balc);
      const rail = MeshBuilder.CreateBox("tt_rail", { width: 5.2, height: 0.85, depth: 0.08 }, this.scene);
      rail.position.set(0, 4.02, 0.62);
      applyCraftTile(rail, "window_grille");
      parts.push(rail);

      // 3.5F Rooftop Blue-Green Corrugated Tin Shed (`頂樓加蓋`)
      const roofShed = MeshBuilder.CreateBox("tt_tinShed", { width: 5.0, height: 2.1, depth: 3.6 }, this.scene);
      roofShed.position.set(0, 10.6, 3.3);
      applyCraftTile(roofShed, "tin_roof");
      parts.push(roofShed);

      // AC Outdoor Condenser (`冷氣室外機`) + Utility Electric Meter (`電表箱`)
      const ac = MeshBuilder.CreateBox("tt_ac", { width: 0.78, height: 0.56, depth: 0.34 }, this.scene);
      ac.position.set(-1.95, 4.05, 1.15);
      applyCraftTileFrontZ(ac, "ac_unit", 0.78, 0.56);
      parts.push(ac);

      const meter = MeshBuilder.CreateBox("tt_meter", { width: 0.34, height: 0.44, depth: 0.16 }, this.scene);
      meter.position.set(-1.98, 1.68, 1.50);
      applyCraftTileFrontZ(meter, "meter_box", 0.34, 0.44);
      parts.push(meter);

      // Single-family stainless mailbox (replaces 6-unit apartment gang box!)
      const mailbox = MeshBuilder.CreateBox("tt_mailbox", { width: 0.28, height: 0.34, depth: 0.12 }, this.scene);
      mailbox.position.set(-1.42, 1.32, 1.50);
      applyCraftTileFrontZ(mailbox, "mailbox_ss", 0.28, 0.34);
      parts.push(mailbox);

      // Brushed stainless door + side rolling shutter (`鐵捲門`)
      const door = MeshBuilder.CreateBox("tt_door", { width: 1.22, height: 2.24, depth: 0.09 }, this.scene);
      door.position.set(-0.22, 1.24, 1.54);
      applyCraftTileFrontZ(door, "steel_door", 1.22, 2.24);
      parts.push(door);

      for (const sx of [-2.42, 2.42] as const) {
        const post = MeshBuilder.CreateBox(`tt_post_${sx}`, { width: 0.18, height: 2.86, depth: 0.18 }, this.scene);
        post.position.set(sx, 1.54, -1.18);
        applyCraftTile(post, "pebble_wash");
        parts.push(post);
      }

      const canopy = MeshBuilder.CreateBox("tt_canopy", { width: 5.4, height: 0.09, depth: 3.1 }, this.scene);
      canopy.position.set(0, 2.98, 0.24);
      canopy.rotation.x = 0.08;
      applyCraftTile(canopy, "poly_canopy");
      parts.push(canopy);

      const shoeCab = MeshBuilder.CreateBox("tt_shoeCab", { width: 1.44, height: 0.94, depth: 0.44 }, this.scene);
      shoeCab.position.set(1.42, 0.59, 1.34);
      applyCraftTileFrontZ(shoeCab, "shoe_louver", 1.44, 0.94);
      parts.push(shoeCab);

      const bell = MeshBuilder.CreateBox("tt_doorbell", { width: 0.11, height: 0.18, depth: 0.04 }, this.scene);
      bell.position.set(-1.02, 1.32, 1.53);
      glowParts.push(bell);

      // Parked Taiwanese scooter prop tucked under 騎樓!
      this.addParkedScooter(parts, -1.48, 0.12, 0.10, 0.18);

      // Flanking neighbor 2–3F party-wall rowhouse shells (kill isolated-bunker syndrome!)
      for (const side of [-1, 1] as const) {
        const nbTile: CraftTileId = side < 0 ? "neighbor_beige" : "neighbor_mint";
        const nbH = side < 0 ? 7.6 : 9.4;
        const nb = MeshBuilder.CreateBox(`tt_nb_${side}`, { width: 4.8, height: nbH, depth: 4.2 }, this.scene);
        nb.position.set(side * 5.0, nbH * 0.5, 3.0);
        applyCraftTile(nb, nbTile);
        parts.push(nb);
        const nbShut = MeshBuilder.CreateBox(`tt_nbShut_${side}`, { width: 3.6, height: 2.6, depth: 0.14 }, this.scene);
        nbShut.position.set(side * 5.0, 1.4, 0.88);
        applyCraftTileFrontZ(nbShut, "roller_shutter", 3.6, 2.6);
        parts.push(nbShut);
      }

      // Authentic compact Taiwanese ~22×15 cm `門牌` address plaque (NOT a stretched 1.1 m banner!)
      this.makeStopSign({
        parent: root,
        stopId: params.stopId,
        bgHex: "#1E6B4B",
        accentHex: "#FFFFFF",
        textHex: "#FFFFFF",
        titleZh: params.stopId.includes("COD") ? "中正路一段 88 號" : "中正路二段 12 號",
        subZh: "花蓮縣光復鄉",
        width: 0.34,
        height: 0.22,
        posX: 0.62,
        posY: 1.72,
        posZ: 1.54,
        isHousePlate: true,
      });

      // White painted `機車格` legal scooter parking bay right beside the `騎樓` curb (+0 mats, +1 draw!)
      const mbParts: Mesh[] = [];
      const mbW = 2.45, mbD = 1.25, mbX = 0.0, mbZ = -3.45, mbY = 0.018;
      const b1 = MeshBuilder.CreateBox("mb_front", { width: mbW, height: 0.02, depth: 0.10 }, this.scene);
      b1.position.set(mbX, mbY, mbZ - mbD * 0.5); mbParts.push(b1);
      const b2 = MeshBuilder.CreateBox("mb_back", { width: mbW, height: 0.02, depth: 0.10 }, this.scene);
      b2.position.set(mbX, mbY, mbZ + mbD * 0.5); mbParts.push(b2);
      const b3 = MeshBuilder.CreateBox("mb_left", { width: 0.10, height: 0.02, depth: mbD }, this.scene);
      b3.position.set(mbX - mbW * 0.5, mbY, mbZ); mbParts.push(b3);
      const b4 = MeshBuilder.CreateBox("mb_right", { width: 0.10, height: 0.02, depth: mbD }, this.scene);
      b4.position.set(mbX + mbW * 0.5, mbY, mbZ); mbParts.push(b4);
      glowParts.push(...mbParts);

      this.buildParcelCartonCluster(root, 1.18, 0.12, 0.72, 2, false);
      aoPatches.push([1.42, 0.12, 1.34, 1.75, 0.68]);
      aoPatches.push([1.41, 0.12, 0.72, 1.15, 0.60]);
      aoPatches.push([-1.48, 0.12, 0.10, 0.75, 1.75]);
    } else if (params.archetype === "guard_lobby") {
      // 6-Story `華廈` Residential Tower Shell rising behind/above `玉里山水6樓華廈 警衛管理室`!
      const floor = MeshBuilder.CreateBox("gl_floor", { width: 13.4, height: 0.14, depth: 8.6 }, this.scene);
      floor.position.set(0, 0.07, 1.8);
      applyCraftTile(floor, "porch_tile");
      parts.push(floor);
      const booth = MeshBuilder.CreateBox("gl_booth", { width: 3.6, height: 2.85, depth: 2.4 }, this.scene);
      booth.position.set(-1.2, 1.54, 0.7);
      applyCraftTile(booth, "pebble_wash");
      parts.push(booth);
      // Glazed residential lobby entrance right beside the guardhouse (clean architectural glass, NO CVS posters!)
      const lobbyGlass = MeshBuilder.CreateBox("gl_lobbyDoor", { width: 2.45, height: 2.45, depth: 0.08 }, this.scene);
      lobbyGlass.position.set(2.35, 1.35, 1.92);
      applyCraftTileFrontZ(lobbyGlass, "window_grille", 2.45, 2.45);
      parts.push(lobbyGlass);
      const lobbyFrame = MeshBuilder.CreateBox("gl_lobbyFrame", { width: 2.68, height: 2.60, depth: 0.14 }, this.scene);
      lobbyFrame.position.set(2.35, 1.42, 1.96);
      applyCraftTile(lobbyFrame, "steel_door");
      parts.push(lobbyFrame);
      const counter = MeshBuilder.CreateBox("gl_counter", { width: 2.2, height: 0.12, depth: 0.65 }, this.scene);
      counter.position.set(-1.2, 1.18, -0.78);
      applyCraftTile(counter, "shoe_louver");
      parts.push(counter);
      // M4.0: Glazed architectural guardhouse counter window (replaces flat solid white box!)
      const windowGlazed = MeshBuilder.CreateBox("gl_win", { width: 1.85, height: 0.96, depth: 0.06 }, this.scene);
      windowGlazed.position.set(-1.2, 1.75, -0.52);
      applyCraftTileFrontZ(windowGlazed, "window_grille", 1.85, 0.96);
      parts.push(windowGlazed);
      const intercom = MeshBuilder.CreateBox("gl_intercom", { width: 0.38, height: 0.58, depth: 0.12 }, this.scene);
      intercom.position.set(1.72, 1.42, 1.18);
      applyCraftTileFrontZ(intercom, "kiosk_front", 0.38, 0.58);
      parts.push(intercom);
      const canopy = MeshBuilder.CreateBox("gl_canopy", { width: 7.2, height: 0.24, depth: 4.6 }, this.scene);
      canopy.position.set(0, 3.10, 0);
      applyCraftTile(canopy, "steel_door");
      parts.push(canopy);

      // 6-Story `華廈` apartment tower (6 floors × ~3.0 m = 18 m tall behind lobby!)
      const tower = MeshBuilder.CreateBox("gl_tower6F", { width: 12.8, height: 18.2, depth: 5.8 }, this.scene);
      tower.position.set(0, 9.1, 4.9);
      applyCraftTile(tower, "tower_facade");
      parts.push(tower);
      const parapet = MeshBuilder.CreateBox("gl_parapet", { width: 13.2, height: 0.85, depth: 6.1 }, this.scene);
      parapet.position.set(0, 18.55, 4.9);
      applyCraftTile(parapet, "pebble_wash");
      parts.push(parapet);
      const waterTank = MeshBuilder.CreateCylinder("gl_waterTank", { diameter: 1.6, height: 2.0, tessellation: 12 }, this.scene);
      waterTank.position.set(3.4, 19.9, 5.2);
      applyCraftTile(waterTank, "mailbox_ss");
      parts.push(waterTank);

      this.makeStopSign({
        parent: root,
        stopId: params.stopId,
        bgHex: "#1F6E58",
        accentHex: "#E8A328",
        textHex: "#FFFFFF",
        titleZh: "玉里山水6樓華廈 警衛管理室",
        subZh: "12:00–13:00 午休｜低溫/COD 請按對講機",
        width: 6.0,
        height: 0.78,
        posX: 0,
        posY: 3.32,
        posZ: -2.35,
      });
      this.buildParcelCartonCluster(root, 0.95, 0.12, 0.30, 3, true);
      aoPatches.push([1.41, 0.12, 0.30, 1.55, 0.65]);
    } else if (params.archetype === "cvs") {
      // M3.0 Glazed Warm-Lit `8-TWELVE 便利通` Convenience-Store Storefront!
      // NO residential wooden shoe cabinets inside convenience stores!
      const floor = MeshBuilder.CreateBox("cvs_floor", { width: 7.4, height: 0.12, depth: 4.6 }, this.scene);
      floor.position.set(0, 0.06, 0);
      applyCraftTile(floor, "porch_tile");
      parts.push(floor);
      const back = MeshBuilder.CreateBox("cvs_back", { width: 7.4, height: 3.3, depth: 0.18 }, this.scene);
      back.position.set(0, 1.72, 2.22);
      applyCraftTile(back, "cream_wall");
      parts.push(back);
      for (const sx of [-3.62, 3.62] as const) {
        const sw = MeshBuilder.CreateBox(`cvs_s_${sx}`, { width: 0.18, height: 3.3, depth: 4.6 }, this.scene);
        sw.position.set(sx, 1.72, 0);
        applyCraftTile(sw, "cream_wall");
        parts.push(sw);
      }
      const roof = MeshBuilder.CreateBox("cvs_roof", { width: 7.8, height: 0.34, depth: 5.0 }, this.scene);
      roof.position.set(0, 3.50, -0.1);
      applyCraftTile(roof, "locker_orange");
      parts.push(roof);
      for (const lx of [-2.0, 0.0, 2.0] as const) {
        const led = MeshBuilder.CreateBox(`cvs_led_${lx}`, { width: 1.5, height: 0.04, depth: 1.8 }, this.scene);
        led.position.set(lx, 3.24, 0.0);
        glowParts.push(led);
      }

      // Backlit interior drink-cooler wall (`m3_world_atlas` — colorful bottles + warm cream LED glow!)
      const coolerWall = MeshBuilder.CreateBox("cvs_coolerWall", { width: 6.8, height: 2.85, depth: 0.14 }, this.scene);
      coolerWall.position.set(0, 1.55, 1.98);
      this.m3Atlas.applyUvFrontZ(coolerWall, "cvs_cooler_interior", 6.8, 2.85);
      m3Parts.push(coolerWall);

      // Glazed storefront sliding-door & poster flank panels (recessed clean convenience-store bay!)
      const glassLeft = MeshBuilder.CreateBox("cvs_glassLeft", { width: 2.35, height: 2.85, depth: 0.06 }, this.scene);
      glassLeft.position.set(-2.32, 1.55, -1.62);
      this.m3Atlas.applyUvFrontZ(glassLeft, "cvs_glass_posters", 2.35, 2.85);
      m3Parts.push(glassLeft);
      const glassRight = MeshBuilder.CreateBox("cvs_glassRight", { width: 2.35, height: 2.85, depth: 0.06 }, this.scene);
      glassRight.position.set(2.32, 1.55, -1.62);
      this.m3Atlas.applyUvFrontZ(glassRight, "cvs_glass_posters", 2.35, 2.85);
      m3Parts.push(glassRight);

      // M4.2: Animated sliding glass center door driven by `npcInteractionDirector.cvsDoorAperture01` (+0 extra mats!)
      cvsSlidingDoorPivot = new TransformNode("cvs_slidingDoorPivot", this.scene);
      cvsSlidingDoorPivot.parent = root;
      cvsSlidingDoorPivot.position.set(0.0, 1.48, -1.58);
      const sDoor = MeshBuilder.CreateBox("cvs_slidingDoor", { width: 1.95, height: 2.70, depth: 0.05 }, this.scene);
      this.m3Atlas.applyUvFrontZ(sDoor, "cvs_glass_posters", 1.95, 2.70);
      sDoor.material = this.m3Atlas.material;
      sDoor.parent = cvsSlidingDoorPivot;

      // Clean white convenience-store checkout counter (NO wooden residential shoe cabinet!)
      const counter = MeshBuilder.CreateBox("cvs_counter", { width: 2.6, height: 0.94, depth: 0.64 }, this.scene);
      counter.position.set(-1.1, 0.59, 0.92);
      applyCraftTile(counter, "cream_wall");
      parts.push(counter);
      const counterBand = MeshBuilder.CreateBox("cvs_counterBand", { width: 2.64, height: 0.16, depth: 0.68 }, this.scene);
      counterBand.position.set(-1.1, 0.88, 0.92);
      applyCraftTile(counterBand, "locker_orange");
      parts.push(counterBand);

      // M4.0: Painted white `機車格` scooter parking bay on right side of `8-TWELVE 便利通` (+0 mats, +0 extra draws!)
      const cvsMbX = 4.65, cvsMbZ = -1.05, cvsMbW = 1.65, cvsMbD = 2.10, cvsMbY = 0.018;
      const cmb1 = MeshBuilder.CreateBox("cvs_mb_f", { width: cvsMbW, height: 0.02, depth: 0.09 }, this.scene);
      cmb1.position.set(cvsMbX, cvsMbY, cvsMbZ - cvsMbD * 0.5); glowParts.push(cmb1);
      const cmb2 = MeshBuilder.CreateBox("cvs_mb_b", { width: cvsMbW, height: 0.02, depth: 0.09 }, this.scene);
      cmb2.position.set(cvsMbX, cvsMbY, cvsMbZ + cvsMbD * 0.5); glowParts.push(cmb2);
      const cmb3 = MeshBuilder.CreateBox("cvs_mb_l", { width: 0.09, height: 0.02, depth: cvsMbD }, this.scene);
      cmb3.position.set(cvsMbX - cvsMbW * 0.5, cvsMbY, cvsMbZ); glowParts.push(cmb3);
      const cmb4 = MeshBuilder.CreateBox("cvs_mb_r", { width: 0.09, height: 0.02, depth: cvsMbD }, this.scene);
      cmb4.position.set(cvsMbX + cvsMbW * 0.5, cvsMbY, cvsMbZ); glowParts.push(cmb4);
      const cmbDiv = MeshBuilder.CreateBox("cvs_mb_div", { width: 0.07, height: 0.02, depth: cvsMbD }, this.scene);
      cmbDiv.position.set(cvsMbX, cvsMbY, cvsMbZ); glowParts.push(cmbDiv);

      this.buildParcelCartonCluster(root, 1.4, 0.12, 0.55, 3, true);
      aoPatches.push([-1.1, 0.125, 0.92, 2.9, 0.88]);
      aoPatches.push([1.86, 0.125, 0.55, 1.5, 0.62]);
      this.makeStopSign({
        parent: root,
        stopId: params.stopId,
        bgHex: brand.paletteHex.primaryAccent,
        accentHex: brand.paletteHex.secondaryAccent,
        textHex: "#FFFFFF",
        titleZh: params.titleZh,
        subZh: params.subZh,
        width: 7.2,
        height: 0.94,
        posX: 0,
        posY: 3.58,
        posZ: -2.62,
      });
    } else {
      // Depot (營業所) bright shallow walk-in portal + wheel stops (`車輪擋`)!
      const floor = MeshBuilder.CreateBox("sh_floor", { width: 7.0, height: 0.12, depth: 4.4 }, this.scene);
      floor.position.set(0, 0.06, 0);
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
      const roof = MeshBuilder.CreateBox("sh_roof", { width: 7.4, height: 0.32, depth: 4.8 }, this.scene);
      roof.position.set(0, 3.48, -0.1);
      applyCraftTile(roof, "locker_jade");
      parts.push(roof);
      for (const lx of [-1.8, 0.0, 1.8] as const) {
        const led = MeshBuilder.CreateBox(`sh_led_${lx}`, { width: 1.4, height: 0.04, depth: 1.6 }, this.scene);
        led.position.set(lx, 3.24, 0.1);
        glowParts.push(led);
      }
      const desk = MeshBuilder.CreateBox("sh_desk", { width: 3.6, height: 0.96, depth: 0.72 }, this.scene);
      desk.position.set(-0.6, 0.60, 1.2);
      applyCraftTile(desk, "cream_wall");
      parts.push(desk);
      // Depot yellow/black wheel stops (`車輪擋`)
      for (const wx of [-1.8, 1.8] as const) {
        const ws = MeshBuilder.CreateBox(`dp_wstop_${wx}`, { width: 1.6, height: 0.14, depth: 0.22 }, this.scene);
        ws.position.set(wx, 0.07, -2.15);
        applyCraftTile(ws, "wheel_stop");
        parts.push(ws);
      }
      this.buildParcelCartonCluster(root, -2.0, 0.12, 0.35, 6, false);
      aoPatches.push([-0.6, 0.12, 1.2, 3.9, 0.95]);
      aoPatches.push([-1.54, 0.12, 0.35, 1.6, 0.65]);
      const isHualienMain = params.stopId === "STOP-01-HUALIEN-DEPOT";
      this.makeStopSign({
        parent: root,
        stopId: params.stopId,
        bgHex: brand.paletteHex.primaryAccent,
        accentHex: brand.paletteHex.secondaryAccent,
        textHex: "#FFFFFF",
        titleZh: isHualienMain ? "花蓮山貓營業所" : params.titleZh,
        subZh: isHualienMain ? "花蓮市美崙工業區美工九街5號" : params.subZh,
        width: 6.8,
        height: 0.92,
        posX: 0,
        posY: 3.55,
        posZ: -2.54,
      });
    }

    this.mergeKitMeshes(parts, `stopBody_${params.stopId}`, this.sharedKitMat, root);
    if (m3Parts.length > 0) {
      this.mergeKitMeshes(m3Parts, `stopM3_${params.stopId}`, this.m3Atlas.material, root);
    }
    if (glowParts.length > 0) {
      this.mergeKitMeshes(glowParts, `stopGlow_${params.stopId}`, this.sharedGlowMat, root);
    }
    this.addContactAoDecals(root, params.stopId, aoPatches);

    return {
      stopId: params.stopId,
      archetype: params.archetype,
      root,
      lockerDoorPivot,
      activeLockerDoorMesh,
      pdaLaserCone: null,
      setLockerDoorOpen(openRatio01: number) {
        if (lockerDoorPivot) {
          // M2.0/M4.0: NEGATIVE Y rotation swings door OUTWARD revealing lit cubby & M19 badge!
          lockerDoorPivot.rotation.y = -Math.max(0, Math.min(1, openRatio01)) * 1.18;
        }
      },
      setCvsDoorAperture(aperture01: number) {
        if (cvsSlidingDoorPivot) {
          cvsSlidingDoorPivot.position.x = Math.max(0, Math.min(1, aperture01)) * 1.48;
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
    this.craftAtlasTex.dispose();
    this.signAtlasTex.dispose();
    this.signAtlasMat.dispose();
  }
}
