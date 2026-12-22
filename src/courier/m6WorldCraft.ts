/**
 * M6.1 East-Taiwan Highway Furniture, Seeded Road Events & Night Retroreflective Craft.
 *
 * Strictly zero new materials on legacy M1–M5 harnesses:
 *  - Reuses caller-provided `m6_additiveBeamMat` (single shared ALPHA_ADD mat) for roadwork
 *    amber warning strobes & `測速照相` camera flash burst!
 *  - Lazily creates ONE compact `m6_signAtlasMat` ONLY when `ensureM6RoadsideAssets()` is
 *    called in M6 roadwork / speedcam / `東油加油站` scenes (74m + 2 = 76m <= 77m!).
 *  - Reuses `sharedTrimMat` + `sharedGlowMat` for poles, barriers, fuel pumps, and `貓眼石`
 *    retroreflective road studs (+0 extra mats!).
 *  - Safe-parody service station brand strictly `東油加油站` (`east_oil`).
 */

import {
  Color3,
  DynamicTexture,
  Matrix,
  Mesh,
  MeshBuilder,
  Quaternion,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import type { World } from "../world";
import {
  SAFE_SERVICE_STATION_DISPLAY_NAME,
  SPEED_CAMERA_WARN_BANNER,
  sampleRoadworkSignalState,
  type RoadworkSignalPhase,
} from "./m6/index.ts";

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
  return mesh;
}

function mergeSafely(parts: Mesh[], name: string): Mesh {
  const m = Mesh.MergeMeshes(
    parts.filter((p) => p.getTotalVertices() > 0),
    true,
    true,
    undefined,
    false,
    false,
  );
  if (!m) throw new Error(`m6WorldCraft: failed to merge ${name}`);
  m.name = name;
  m.receiveShadows = true;
  return m;
}

function applyUvRect(
  mesh: Mesh,
  u0: number,
  u1: number,
  vBot: number,
  vTop: number,
  frontOnlyZ = false,
): Mesh {
  const uvs = mesh.getVerticesData("uv");
  const norm = mesh.getVerticesData("normal");
  if (!uvs) return mesh;
  const out = new Float32Array(uvs.length);
  for (let i = 0; i < uvs.length; i += 2) {
    const vi = i / 2;
    const isFront = !frontOnlyZ || (norm && Math.abs(norm[vi * 3 + 2]!) > 0.7);
    if (isFront) {
      out[i] = u0 + uvs[i]! * (u1 - u0);
      out[i + 1] = vBot + uvs[i + 1]! * (vTop - vBot);
    } else {
      out[i] = u0 + 0.02;
      out[i + 1] = vBot + 0.02;
    }
  }
  mesh.setVerticesData("uv", out);
  return mesh;
}

export const M6_SIGN_ATLAS_HEIGHT = 2048;

export const M8_SIGN_UV = {
  dongdamenBanner: [0.002, 0.498, 1 - 1182 / M6_SIGN_ATLAS_HEIGHT, 1 - 1026 / M6_SIGN_ATLAS_HEIGHT] as const,
  chenggongAuction: [0.502, 0.998, 1 - 1182 / M6_SIGN_ATLAS_HEIGHT, 1 - 1026 / M6_SIGN_ATLAS_HEIGHT] as const,
  freshColdZone: [0.002, 0.498, 1 - 1342 / M6_SIGN_ATLAS_HEIGHT, 1 - 1186 / M6_SIGN_ATLAS_HEIGHT] as const,
  reeferTempLed: [0.502, 0.998, 1 - 1342 / M6_SIGN_ATLAS_HEIGHT, 1 - 1186 / M6_SIGN_ATLAS_HEIGHT] as const,
  pvcStripCurtain: [0.002, 0.498, 1 - 1534 / M6_SIGN_ATLAS_HEIGHT, 1 - 1346 / M6_SIGN_ATLAS_HEIGHT] as const,
  eastOilPrecool: [0.502, 0.998, 1 - 1534 / M6_SIGN_ATLAS_HEIGHT, 1 - 1346 / M6_SIGN_ATLAS_HEIGHT] as const,
} as const;

export const M9_SIGN_UV = {
  rockfallDetourBoard: [0.002, 0.498, 1 - 1706 / M6_SIGN_ATLAS_HEIGHT, 1 - 1538 / M6_SIGN_ATLAS_HEIGHT] as const,
  strongCrosswindWarn: [0.502, 0.998, 1 - 1706 / M6_SIGN_ATLAS_HEIGHT, 1 - 1538 / M6_SIGN_ATLAS_HEIGHT] as const,
  singleLaneControl: [0.002, 0.498, 1 - 1878 / M6_SIGN_ATLAS_HEIGHT, 1 - 1710 / M6_SIGN_ATLAS_HEIGHT] as const,
  yuliShelterBanner: [0.502, 0.998, 1 - 1878 / M6_SIGN_ATLAS_HEIGHT, 1 - 1710 / M6_SIGN_ATLAS_HEIGHT] as const,
  barricadeChevron: [0.002, 0.498, 1 - 2046 / M6_SIGN_ATLAS_HEIGHT, 1 - 1882 / M6_SIGN_ATLAS_HEIGHT] as const,
  windSockStripe: [0.502, 0.998, 1 - 2046 / M6_SIGN_ATLAS_HEIGHT, 1 - 1882 / M6_SIGN_ATLAS_HEIGHT] as const,
} as const;

function paintM8ReeferLedTile(
  ctx: CanvasRenderingContext2D,
  frozenTempC: number,
  chilledTempC: number,
  alarmActive = false,
): void {
  ctx.save();
  ctx.translate(512, 1184);
  ctx.fillStyle = "#06101B";
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = alarmActive ? "#EF4444" : "#38BDF8";
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 500, 148);
  ctx.fillStyle = "#0F172A";
  ctx.fillRect(14, 14, 484, 34);
  ctx.fillStyle = alarmActive ? "#FCA5A5" : "#7DD3FC";
  ctx.font = "bold 20px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(alarmActive ? "⚠ 雙溫冷鏈失溫警戒 · 請速關門" : "T2B 雙溫冷鏈即時箱溫 · LIVE", 256, 32);
  ctx.fillStyle = "#334155";
  ctx.fillRect(254, 58, 4, 86);
  // Frozen zone left
  ctx.fillStyle = "#93C5FD";
  ctx.font = "bold 18px sans-serif";
  ctx.fillText("冷凍室 (FROZEN)", 132, 74);
  ctx.fillStyle = frozenTempC > -15.5 ? "#F87171" : "#38BDF8";
  ctx.font = "bold 38px monospace";
  ctx.fillText(`${frozenTempC.toFixed(1)}°C`, 132, 118);
  // Chilled zone right
  ctx.fillStyle = "#86EFAC";
  ctx.font = "bold 18px sans-serif";
  ctx.fillText("冷藏室 (CHILLED)", 380, 74);
  const cSign = chilledTempC >= 0 ? "+" : "";
  ctx.fillStyle = chilledTempC > 6.2 || chilledTempC < 0.5 ? "#FBBF24" : "#4ADE80";
  ctx.font = "bold 38px monospace";
  ctx.fillText(`${cSign}${chilledTempC.toFixed(1)}°C`, 380, 118);
  ctx.restore();
}

function paintM6SignAtlas(tex: DynamicTexture): void {
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const W = 1024, H = M6_SIGN_ATLAS_HEIGHT;
  ctx.fillStyle = "#0F172A";
  ctx.fillRect(0, 0, W, H);

  // Tile 1 [0..512, 0..160]: `東油加油站` Safe-Parody Canopy Fascia (`east_oil`)
  {
    ctx.save();
    ctx.fillStyle = "#005BAC";
    ctx.fillRect(0, 0, 512, 160);
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 122, 512, 16);
    ctx.fillStyle = "#DC2626";
    ctx.fillRect(0, 138, 512, 22);
    // Clean stylized oil-flame emblem (safe parody, zero corporate trademark)
    ctx.beginPath();
    ctx.arc(74, 62, 38, 0, Math.PI * 2);
    ctx.fillStyle = "#FACC15";
    ctx.fill();
    ctx.fillStyle = "#005BAC";
    ctx.font = "bold 40px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("東", 74, 64);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 44px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(SAFE_SERVICE_STATION_DISPLAY_NAME, 128, 56);
    ctx.fillStyle = "#BFDBFE";
    ctx.font = "bold 20px sans-serif";
    ctx.fillText("EAST OIL · 92 / 95 / 98 / 柴油 · 胎壓檢修", 128, 96);
    ctx.restore();
  }

  // Tile 2 [512..1024, 0..160]: Green MOTC Overhead Sign (`花蓮 / 台東 / 玉長公路`)
  {
    ctx.save();
    ctx.translate(512, 0);
    ctx.fillStyle = "#0B5D3B";
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = "#F8FAFC";
    ctx.lineWidth = 7;
    ctx.strokeRect(8, 8, 496, 144);
    ctx.fillStyle = "#F8FAFC";
    ctx.fillRect(268, 20, 4, 120);
    ctx.textAlign = "center";
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 32px sans-serif";
    ctx.fillText("⬆ 花蓮   台東", 138, 62);
    ctx.fillStyle = "#0A4A9C";
    ctx.fillRect(72, 84, 62, 42);
    ctx.fillStyle = "#DC2626";
    ctx.fillRect(142, 84, 62, 42);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 22px sans-serif";
    ctx.fillText("台9", 103, 113);
    ctx.fillText("台11", 173, 113);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 30px sans-serif";
    ctx.fillText("➡ 玉長公路", 386, 62);
    ctx.fillStyle = "#FACC15";
    ctx.fillRect(324, 84, 124, 42);
    ctx.fillStyle = "#0F172A";
    ctx.font = "bold 24px sans-serif";
    ctx.fillText("台30線", 386, 113);
    ctx.restore();
  }

  // Tile 3 [0..512, 160..320]: `前方 250 m 測速照相` High-Contrast Warning Plaque
  {
    ctx.save();
    ctx.translate(0, 160);
    ctx.fillStyle = "#FACC15";
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = "#111827";
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, 496, 144);
    ctx.fillStyle = "#111827";
    ctx.font = "bold 40px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(SPEED_CAMERA_WARN_BANNER, 256, 70);
    ctx.fillStyle = "#B91C1C";
    ctx.font = "bold 28px sans-serif";
    ctx.fillText("速限 50 / 60 · 違者舉發 NT$ 1,200", 256, 122);
    ctx.restore();
  }

  // Tile 4 [512..1024, 160..320]: `單線雙向施工號誌管制` Workzone Sign
  {
    ctx.save();
    ctx.translate(512, 160);
    ctx.fillStyle = "#EA580C";
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = "#FFFFFF";
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, 496, 144);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 36px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("單線雙向施工號誌管制", 256, 68);
    ctx.fillStyle = "#FEF3C7";
    ctx.font = "bold 26px sans-serif";
    ctx.fillText("減速慢行 · 依倒數紅綠燈停等", 256, 120);
    ctx.restore();
  }

  // Tile 5 [0..512, 320..512]: Crisp horizontal Fuel/Service Price Pylon (`92/95/柴油/胎壓打氣`)
  {
    ctx.save();
    ctx.translate(0, 320);
    ctx.fillStyle = "#0F172A";
    ctx.fillRect(0, 0, 512, 192);
    ctx.strokeStyle = "#38BDF8";
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, 504, 184);
    ctx.fillStyle = "#005BAC";
    ctx.fillRect(10, 10, 492, 42);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 24px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("東油加油站 · 自助／保養", 256, 32);
    const items: readonly [string, string, string][] = [
      ["92 無鉛", "29.5", "#4ADE80"],
      ["95 無鉛", "31.0", "#FACC15"],
      ["超級柴油", "28.0", "#38BDF8"],
      ["胎壓打氣", "FREE", "#F8FAFC"],
    ];
    items.forEach(([lbl, price, col], idx) => {
      const y = 72 + idx * 30;
      ctx.fillStyle = "#E2E8F0";
      ctx.font = "bold 21px sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(lbl, 28, y);
      ctx.fillStyle = col;
      ctx.font = "bold 23px monospace";
      ctx.textAlign = "right";
      ctx.fillText(price, 484, y);
    });
    ctx.restore();
  }

  // Tile 6 [512..1024, 320..512]: High-contrast black-yellow chevron stripe for speedcam pole
  {
    ctx.save();
    ctx.translate(512, 320);
    ctx.beginPath();
    ctx.rect(0, 0, 512, 192);
    ctx.clip();
    ctx.fillStyle = "#FACC15";
    ctx.fillRect(0, 0, 512, 192);
    ctx.fillStyle = "#111827";
    for (let x = -192; x < 640; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 32, 0);
      ctx.lineTo(x + 128, 192);
      ctx.lineTo(x + 96, 192);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // M7.1 East-Taiwan Mountain Crossings Tiles (y = 512..1024, +0 new materials!)
  // -------------------------------------------------------------------------
  // Tile 7 [0..1024, 512..672]: `玉長隧道 · 長度 2660 公尺 · 限速 50 · 請開頭燈 · 禁變換車道`
  {
    ctx.save();
    ctx.translate(0, 512);
    ctx.fillStyle = "#0B5D3B";
    ctx.fillRect(0, 0, 1024, 160);
    ctx.strokeStyle = "#F8FAFC";
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, 1008, 144);
    ctx.fillStyle = "#F8FAFC";
    ctx.font = "bold 44px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("玉長隧道  長度 2660 公尺  限速 50", 512, 54);
    ctx.fillStyle = "#FACC15";
    ctx.fillRect(28, 96, 968, 44);
    ctx.fillStyle = "#111827";
    ctx.font = "bold 30px sans-serif";
    ctx.fillText("請開頭燈  ·  禁變換車道  ·  保持安全距離 50 公尺", 512, 119);
    ctx.restore();
  }

  // Tile 8 [0..512, 672..832]: `險降坡 9% · 請用低速檔`
  {
    ctx.save();
    ctx.translate(0, 672);
    ctx.fillStyle = "#FACC15";
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = "#111827";
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, 496, 144);
    ctx.fillStyle = "#B91C1C";
    ctx.font = "bold 44px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("⚠ 險降坡 9%", 256, 56);
    ctx.fillStyle = "#111827";
    ctx.font = "bold 34px sans-serif";
    ctx.fillText("請用低速檔 (L / D2)", 256, 116);
    ctx.restore();
  }

  // Tile 9 [512..1024, 672..832]: `彎道減速 35 km/h`
  {
    ctx.save();
    ctx.translate(512, 672);
    ctx.fillStyle = "#EA580C";
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = "#FFFFFF";
    ctx.lineWidth = 9;
    ctx.strokeRect(8, 8, 496, 144);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 42px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("彎道減速 35 km/h", 256, 56);
    ctx.fillStyle = "#FEF3C7";
    ctx.font = "bold 28px sans-serif";
    ctx.fillText("台11甲 連續髮夾彎注意", 256, 116);
    ctx.restore();
  }

  // Tile 10 [0..512, 832..1024]: `豐濱` loop-closure gantry (`← 光復 台11甲 | ↑ 花蓮 台11 | ↓ 成功 台11`)
  {
    ctx.save();
    ctx.translate(0, 832);
    ctx.fillStyle = "#0B5D3B";
    ctx.fillRect(0, 0, 512, 192);
    ctx.strokeStyle = "#F8FAFC";
    ctx.lineWidth = 7;
    ctx.strokeRect(6, 6, 500, 180);
    ctx.fillStyle = "#F8FAFC";
    ctx.fillRect(174, 18, 3, 156);
    ctx.fillRect(340, 18, 3, 156);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    // Left column: ← 光復 台11甲
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 28px sans-serif";
    ctx.fillText("← 光復", 90, 58);
    ctx.fillStyle = "#DC2626";
    ctx.fillRect(32, 92, 116, 46);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 26px sans-serif";
    ctx.fillText("台11甲", 90, 116);
    ctx.fillStyle = "#CBD5E1";
    ctx.font = "bold 16px sans-serif";
    ctx.fillText("光豐公路 19.2K", 90, 158);
    // Center column: ↑ 花蓮 台11
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 28px sans-serif";
    ctx.fillText("↑ 花蓮", 257, 58);
    ctx.fillStyle = "#0A4A9C";
    ctx.fillRect(204, 92, 106, 46);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 26px sans-serif";
    ctx.fillText("台11", 257, 116);
    ctx.fillStyle = "#CBD5E1";
    ctx.font = "bold 16px sans-serif";
    ctx.fillText("北上海岸線", 257, 158);
    // Right column: ↓ 成功 台11
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 28px sans-serif";
    ctx.fillText("↓ 成功", 424, 58);
    ctx.fillStyle = "#0A4A9C";
    ctx.fillRect(371, 92, 106, 46);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 26px sans-serif";
    ctx.fillText("台11", 424, 116);
    ctx.fillStyle = "#CBD5E1";
    ctx.font = "bold 16px sans-serif";
    ctx.fillText("南下漁港線", 424, 158);
    ctx.restore();
  }

  // Tile 11a [512..768, 832..1024]: Red/White MOTC Hairpin Curve Chevron
  {
    ctx.save();
    ctx.translate(512, 832);
    ctx.fillStyle = "#DC2626";
    ctx.fillRect(0, 0, 256, 192);
    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    ctx.moveTo(44, 0);
    ctx.lineTo(132, 0);
    ctx.lineTo(222, 96);
    ctx.lineTo(132, 192);
    ctx.lineTo(44, 192);
    ctx.lineTo(134, 96);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Tile 11b-top [768..1024, 832..928]: `台11甲 10K` Milestone Plaque
  {
    ctx.save();
    ctx.translate(768, 832);
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, 256, 96);
    ctx.fillStyle = "#DC2626";
    ctx.fillRect(0, 0, 256, 34);
    ctx.strokeStyle = "#0B5D3B";
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, 250, 90);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 22px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("省道 台11甲", 128, 19);
    ctx.fillStyle = "#0F172A";
    ctx.font = "bold 36px monospace";
    ctx.fillText("10 K", 128, 66);
    ctx.restore();
  }

  // Tile 11b-bot [768..1024, 928..1024]: `玉長隧道 1200m` Bore Marker
  {
    ctx.save();
    ctx.translate(768, 928);
    ctx.fillStyle = "#0B5D3B";
    ctx.fillRect(0, 0, 256, 96);
    ctx.strokeStyle = "#F8FAFC";
    ctx.lineWidth = 5;
    ctx.strokeRect(3, 3, 250, 90);
    ctx.fillStyle = "#FACC15";
    ctx.font = "bold 20px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("玉長隧道 SOS", 128, 28);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 34px monospace";
    ctx.fillText("1200 m", 128, 68);
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // M8.1 Nocturnal Cold-Chain Banners, LED Decal & PVC Curtains (y = 1024..1536, +0 mats!)
  // -------------------------------------------------------------------------
  // Tile 12 [0..512, 1024..1184]: `東大門夜市冷鏈卸貨區`
  {
    ctx.save();
    ctx.translate(0, 1024);
    ctx.fillStyle = "#2E1019";
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = "#F59E0B";
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, 496, 144);
    for (const lx of [42, 470] as const) {
      ctx.fillStyle = "#DC2626";
      ctx.beginPath();
      ctx.arc(lx, 56, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#FDE68A";
      ctx.beginPath();
      ctx.arc(lx, 56, 9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "#FEF3C7";
    ctx.font = "bold 36px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("東大門夜市冷鏈卸貨區", 256, 58);
    ctx.fillStyle = "#F59E0B";
    ctx.fillRect(36, 98, 440, 38);
    ctx.fillStyle = "#1E1B18";
    ctx.font = "bold 22px sans-serif";
    ctx.fillText("生鮮 / 冰品夜間補給 · 限停 45 秒綠燈", 256, 118);
    ctx.restore();
  }

  // Tile 13 [512..1024, 1024..1184]: `成功漁港晚市拍賣場`
  {
    ctx.save();
    ctx.translate(512, 1024);
    ctx.fillStyle = "#0A2540";
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = "#38BDF8";
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, 496, 144);
    ctx.fillStyle = "#F8FAFC";
    ctx.font = "bold 38px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("成功漁港晚市拍賣場", 256, 58);
    ctx.fillStyle = "#0284C7";
    ctx.fillRect(36, 98, 440, 38);
    ctx.fillStyle = "#E0F2FE";
    ctx.font = "bold 22px sans-serif";
    ctx.fillText("現流旗魚 / 急凍鬼頭刀 · 雙溫冷鏈月台", 256, 118);
    ctx.restore();
  }

  // Tile 14 [0..512, 1184..1344]: `生鮮冷凍專區`
  {
    ctx.save();
    ctx.translate(0, 1184);
    ctx.fillStyle = "#0C4A6E";
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = "#7DD3FC";
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, 496, 144);
    ctx.fillStyle = "#E0F2FE";
    ctx.font = "bold 44px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("❄ 生鮮冷凍專區", 256, 62);
    ctx.fillStyle = "#BAE6FD";
    ctx.font = "bold 24px monospace";
    ctx.fillText("-18.0°C FROZEN  |  +3.5°C CHILLED", 256, 116);
    ctx.restore();
  }

  // Tile 15 [512..1024, 1184..1344]: Dynamic T2B rear-box dual-zone LED temp decal
  paintM8ReeferLedTile(ctx, -18.0, 3.5, false);

  // Tile 16 [0..512, 1344..1536]: Frosted translucent PVC strip-curtain slats
  {
    ctx.save();
    ctx.translate(0, 1344);
    ctx.fillStyle = "#1E293B";
    ctx.fillRect(0, 0, 512, 192);
    ctx.fillStyle = "#94A3B8";
    ctx.fillRect(0, 0, 512, 18);
    const slats = 10;
    const sw = 512 / slats;
    for (let i = 0; i < slats; i++) {
      const x = i * sw;
      ctx.fillStyle = i % 2 === 0 ? "#CBD5E1" : "#E0F2FE";
      ctx.fillRect(x + 3, 18, sw - 6, 174);
      ctx.fillStyle = "#38BDF8";
      ctx.fillRect(x + 3, 18, 3, 174);
      ctx.fillStyle = "#475569";
      ctx.fillRect(x + sw - 3, 18, 3, 174);
      ctx.fillStyle = "#334155";
      ctx.fillRect(x + sw * 0.3, 6, 5, 6);
      ctx.fillRect(x + sw * 0.65, 6, 5, 6);
    }
    ctx.restore();
  }

  // Tile 17 [512..1024, 1344..1536]: `東油加油站 · 岸電預冷充電格`
  {
    ctx.save();
    ctx.translate(512, 1344);
    ctx.fillStyle = "#003B73";
    ctx.fillRect(0, 0, 512, 192);
    ctx.strokeStyle = "#FACC15";
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, 496, 176);
    ctx.fillStyle = "#FACC15";
    ctx.fillRect(16, 16, 480, 44);
    ctx.fillStyle = "#003B73";
    ctx.font = "bold 28px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("東油加油站 · 岸電預冷充電格", 256, 39);
    ctx.fillStyle = "#4ADE80";
    ctx.font = "bold 36px monospace";
    ctx.fillText("7.5 kW  ·  NT$ 180", 256, 102);
    ctx.fillStyle = "#BAE6FD";
    ctx.font = "bold 22px sans-serif";
    ctx.fillText("快速預冷至 冷凍 -18.0°C / 冷藏 +3.5°C", 256, 152);
    ctx.restore();
  }

  // =========================================================================
  // M9.1 MOTC Typhoon Dispatch Signage & Chevron Tiles (y = 1536..2048, +0 mats!)
  // =========================================================================

  // Tile 18 [0..512, 1536..1708]: `預警性封閉 · 前方落石請改道台30線`
  {
    ctx.save();
    ctx.translate(0, 1536);
    ctx.fillStyle = "#111827";
    ctx.fillRect(0, 0, 512, 172);
    ctx.strokeStyle = "#F59E0B";
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, 496, 156);
    ctx.fillStyle = "#B91C1C";
    ctx.fillRect(16, 16, 480, 46);
    ctx.fillStyle = "#FEF08A";
    ctx.font = "bold 28px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("⚠ 預警性封閉 · MOTC 公路總局管制", 256, 40);
    ctx.fillStyle = "#FBBF24";
    ctx.font = "bold 34px sans-serif";
    ctx.fillText("前方落石請改道台30線", 256, 98);
    ctx.fillStyle = "#E2E8F0";
    ctx.font = "bold 20px monospace";
    ctx.fillText("台11甲封閉 · 改行 台9 / 玉長隧道", 256, 140);
    ctx.restore();
  }

  // Tile 19 [512..1024, 1536..1708]: `強風路段 · 注意側風`
  {
    ctx.save();
    ctx.translate(512, 1536);
    ctx.fillStyle = "#D97706";
    ctx.fillRect(0, 0, 512, 172);
    ctx.strokeStyle = "#111827";
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, 496, 156);
    ctx.fillStyle = "#111827";
    ctx.font = "bold 44px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("強風路段 · 注意側風", 256, 68);
    ctx.fillStyle = "#FEF3C7";
    ctx.fillRect(28, 108, 456, 42);
    ctx.fillStyle = "#7C2D12";
    ctx.font = "bold 24px sans-serif";
    ctx.fillText("強陣風 ≥ 8級 · 降速握緊方向盤", 256, 130);
    ctx.restore();
  }

  // Tile 20 [0..512, 1708..1880]: `單線雙向管制`
  {
    ctx.save();
    ctx.translate(0, 1708);
    ctx.fillStyle = "#0F172A";
    ctx.fillRect(0, 0, 512, 172);
    ctx.strokeStyle = "#FB923C";
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, 496, 156);
    ctx.fillStyle = "#EA580C";
    ctx.fillRect(16, 16, 480, 44);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 26px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("颱風浪襲搶修 · 臨時號誌", 256, 39);
    ctx.fillStyle = "#FDE047";
    ctx.font = "bold 44px sans-serif";
    ctx.fillText("單線雙向管制", 256, 102);
    ctx.fillStyle = "#94A3B8";
    ctx.font = "bold 19px sans-serif";
    ctx.fillText("依綠燈通行 · 禁超車 · 注意水漂", 256, 144);
    ctx.restore();
  }

  // Tile 21 [512..1024, 1708..1880]: `玉里防災收容所 · 物資卸貨區`
  {
    ctx.save();
    ctx.translate(512, 1708);
    ctx.fillStyle = "#064E3B";
    ctx.fillRect(0, 0, 512, 172);
    ctx.strokeStyle = "#6EE7B7";
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, 496, 156);
    ctx.fillStyle = "#ECFDF5";
    ctx.font = "bold 36px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("玉里防災收容所", 256, 58);
    ctx.fillStyle = "#FDE68A";
    ctx.font = "bold 28px sans-serif";
    ctx.fillText("緊急救災物資 · 卸貨區", 256, 106);
    ctx.fillStyle = "#A7F3D0";
    ctx.font = "bold 18px sans-serif";
    ctx.fillText("乾糧 / 飲水 / 冷鏈醫療專配優先", 256, 144);
    ctx.restore();
  }

  // Tile 22 [0..512, 1880..2048]: Orange/White MOTC Barricade Chevron Stripes
  {
    ctx.save();
    ctx.translate(0, 1880);
    ctx.fillStyle = "#EA580C";
    ctx.fillRect(0, 0, 512, 168);
    ctx.fillStyle = "#F8FAFC";
    for (let x = -180; x < 640; x += 96) {
      ctx.beginPath();
      ctx.moveTo(x, 168);
      ctx.lineTo(x + 48, 168);
      ctx.lineTo(x + 112, 0);
      ctx.lineTo(x + 64, 0);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = "#1E293B";
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, 506, 162);
    ctx.restore();
  }

  // Tile 23 [512..1024, 1880..2048]: Red/White Aviation Windsock Cone Stripes
  {
    ctx.save();
    ctx.translate(512, 1880);
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 === 0 ? "#DC2626" : "#F8FAFC";
      ctx.fillRect(i * (512 / 6), 0, Math.ceil(512 / 6), 168);
    }
    ctx.restore();
  }

  tex.update(true);
}

export class M6WorldCraftSystem {
  readonly scene: Scene;
  readonly root: TransformNode;
  readonly sharedTrimMat: StandardMaterial;
  readonly sharedGlowMat: StandardMaterial;
  private getAdditiveBeamMat: () => StandardMaterial;

  private signAtlasTex: DynamicTexture | null = null;
  private signAtlasMat: StandardMaterial | null = null;

  private roadworkRoot: TransformNode | null = null;
  private roadworkLampRed: Mesh | null = null;
  private roadworkLampAmber: Mesh | null = null;
  private roadworkLampGreen: Mesh | null = null;
  private roadworkStrobeMesh: Mesh | null = null;
  private speedcamFlashMesh: Mesh | null = null;
  private eastOilRoot: TransformNode | null = null;
  private nightStudsMesh: Mesh | null = null;

  private signalPhase: RoadworkSignalPhase = "red";
  private elapsedSec = 0;
  private flashRemainingSec = 0;
  private roadworkAnchor: { x: number; y: number; z: number; yaw: number } | null = null;
  private speedcamAnchor: { x: number; y: number; z: number; yaw: number } | null = null;
  private eastOilAnchor: { x: number; y: number; z: number; yaw: number } | null = null;

  constructor(
    scene: Scene,
    sharedTrimMat: StandardMaterial,
    sharedGlowMat: StandardMaterial,
    getAdditiveBeamMat: () => StandardMaterial,
  ) {
    this.scene = scene;
    this.sharedTrimMat = sharedTrimMat;
    this.sharedGlowMat = sharedGlowMat;
    this.getAdditiveBeamMat = getAdditiveBeamMat;
    this.root = new TransformNode("m6_worldCraftRoot", scene);
  }

  private lastReeferLedKey = "-18.0|3.5|0";

  getSignAtlasMat(): StandardMaterial {
    return this.ensureSignAtlas();
  }

  /** M8.1: Dynamically repaint the T2B rear-box dual-zone LED temperature decal inside `m6_signAtlasTex` (+0 mats!). */
  updateReeferLedDecal(frozenTempC: number, chilledTempC: number, alarmActive = false): void {
    if (!this.signAtlasTex) return;
    const f = Math.round(frozenTempC * 10) / 10;
    const c = Math.round(chilledTempC * 10) / 10;
    const key = `${f.toFixed(1)}|${c.toFixed(1)}|${alarmActive ? 1 : 0}`;
    if (key === this.lastReeferLedKey) return;
    this.lastReeferLedKey = key;
    const ctx = this.signAtlasTex.getContext() as CanvasRenderingContext2D;
    paintM8ReeferLedTile(ctx, f, c, alarmActive);
    this.signAtlasTex.update(true);
  }

  private ensureSignAtlas(): StandardMaterial {
    if (this.signAtlasMat) return this.signAtlasMat;
    const tex = new DynamicTexture("m6_signAtlasTex", { width: 1024, height: M6_SIGN_ATLAS_HEIGHT }, this.scene, true);
    tex.hasAlpha = false;
    tex.anisotropicFilteringLevel = 8;
    paintM6SignAtlas(tex);
    const mat = new StandardMaterial("m6_signAtlasMat", this.scene);
    mat.diffuseTexture = tex;
    mat.emissiveTexture = tex;
    mat.emissiveColor = new Color3(0.58, 0.58, 0.58);
    mat.specularColor = new Color3(0.08, 0.08, 0.10);
    mat.backFaceCulling = false;
    this.signAtlasTex = tex;
    this.signAtlasMat = mat;
    return mat;
  }

  /** Place deterministic single-lane roadwork barrier + 25s countdown signal + speed camera + green overhead sign! */
  stageRoadworkAndSpeedcamAt(
    world: World,
    edgeId: string,
    playerX: number,
    playerZ: number,
    aheadM = 19.0,
    speedcamAheadM = 34.0,
  ): {
    readonly roadworkPos: { x: number; y: number; z: number };
    readonly speedcamPos: { x: number; y: number; z: number };
  } | null {
    const edge = world.graph.getEdge(edgeId);
    if (!edge) return null;
    let bestS = 0, bestD = Infinity;
    for (let s = 0; s <= edge.length; s += 2) {
      const smp = world.graph.sampleEdgeAtS(edge, s);
      const d = Math.hypot(smp.x - playerX, smp.z - playerZ);
      if (d < bestD) { bestD = d; bestS = s; }
    }
    const rwSmp = world.graph.sampleEdgeAtS(edge, Math.min(edge.length - 8, bestS + aheadM));
    const scSmp = world.graph.sampleEdgeAtS(edge, Math.min(edge.length - 6, bestS + speedcamAheadM));
    const rwYaw = Math.atan2(rwSmp.tx, rwSmp.tz);
    const scYaw = Math.atan2(scSmp.tx, scSmp.tz);

    const signMat = this.ensureSignAtlas();
    const beamMat = this.getAdditiveBeamMat();

    if (!this.roadworkRoot) {
      const rNode = new TransformNode("m6_roadworkSite", this.scene);
      rNode.parent = this.root;

      // M6.4: Crisp high-contrast orange/white diagonal-striped `施工圍籬` panels (NOT dark brown blocks!)
      const rwParts: Mesh[] = [];
      for (const zOff of [-2.4, -0.4, 1.8, 4.0] as const) {
        // Steel frame legs & concrete base shoe
        const base = vtx(MeshBuilder.CreateBox(`m6_rwBase_${zOff}`, { width: 1.98, height: 0.22, depth: 0.56 }, this.scene), "#CBD5E1");
        base.position.set(1.65, 0.11, zOff);
        base.rotation.y = 0.08;
        rwParts.push(base);
        // Alternating vivid safety orange + crisp reflective white horizontal barrier slats
        for (let si = 0; si < 3; si++) {
          const isOrange = si % 2 === 0;
          const slat = vtx(MeshBuilder.CreateBox(`m6_rwSlat_${zOff}_${si}`, { width: 1.94, height: 0.24, depth: 0.34 }, this.scene), isOrange ? "#FF6B00" : "#FFFFFF");
          slat.position.set(1.65, 0.34 + si * 0.26, zOff);
          slat.rotation.y = 0.08;
          rwParts.push(slat);
        }
      }
      for (const zOff of [-5.2, -3.8, -1.6] as const) {
        const cone = vtx(MeshBuilder.CreateCylinder(`m6_rwCone_${zOff}`, { diameterTop: 0.12, diameterBottom: 0.46, height: 0.82, tessellation: 8 }, this.scene), "#FF6B00");
        cone.position.set(0.55 + (zOff + 5.2) * 0.22, 0.41, zOff);
        rwParts.push(cone);
        const stripe = vtx(MeshBuilder.CreateCylinder(`m6_rwCnS_${zOff}`, { diameterTop: 0.20, diameterBottom: 0.26, height: 0.18, tessellation: 8 }, this.scene), "#FFFFFF");
        stripe.position.set(0.55 + (zOff + 5.2) * 0.22, 0.54, zOff);
        rwParts.push(stripe);
      }
      // Portable countdown signal stand + dark signal head box (kept clearly separated from speedcam!)
      const sigPole = vtx(MeshBuilder.CreateCylinder("m6_sigPole", { diameter: 0.14, height: 3.1, tessellation: 8 }, this.scene), "#334155");
      sigPole.position.set(3.25, 1.55, -2.2);
      rwParts.push(sigPole);
      const sigBox = vtx(MeshBuilder.CreateBox("m6_sigBox", { width: 0.46, height: 1.24, depth: 0.34 }, this.scene), "#0F172A");
      sigBox.position.set(3.25, 3.1, -2.2);
      rwParts.push(sigBox);
      // Speedcam post & twin-lens housing box staggered further down shoulder (+0.5m right clear of signal lamp!)
      const scBox = vtx(MeshBuilder.CreateBox("m6_scCamHead", { width: 0.62, height: 0.92, depth: 0.48 }, this.scene), "#E2E8F0");
      scBox.position.set(5.05, 4.45, speedcamAheadM - aheadM);
      rwParts.push(scBox);
      const scLens = vtx(MeshBuilder.CreateCylinder("m6_scLens", { diameter: 0.24, height: 0.14, tessellation: 10 }, this.scene), "#0F172A");
      scLens.rotation.x = Math.PI / 2;
      scLens.position.set(5.05, 4.55, speedcamAheadM - aheadM - 0.26);
      rwParts.push(scLens);
      // Dedicated shoulder post for advance `前方 250m 測速照相` plaque (20m upstream of roadwork signal!)
      const scWarnPost = vtx(MeshBuilder.CreateCylinder("m6_scWarnPost", { diameter: 0.12, height: 2.6, tessellation: 8 }, this.scene), "#475569");
      scWarnPost.position.set(4.85, 1.3, -22.2);
      rwParts.push(scWarnPost);
      // Overhead MOTC green sign gantry steel arch spanning road cleanly!
      for (const sx of [-5.2, 5.2] as const) {
        const leg = vtx(MeshBuilder.CreateCylinder(`m6_gLeg_${sx}`, { diameter: 0.32, height: 6.8, tessellation: 8 }, this.scene), "#64748B");
        leg.position.set(sx, 3.4, 8.2);
        rwParts.push(leg);
      }
      const truss = vtx(MeshBuilder.CreateBox("m6_gTruss", { width: 10.8, height: 0.34, depth: 0.34 }, this.scene), "#64748B");
      truss.position.set(0, 6.4, 8.2);
      rwParts.push(truss);
      const rwTrimMesh = mergeSafely(rwParts, "m6_roadworkStructure");
      rwTrimMesh.material = this.sharedTrimMat;
      rwTrimMesh.parent = rNode;

      // Crisp Traditional Chinese signboards merged into 1 draw (`m6_signAtlasMat`)!
      const sParts: Mesh[] = [];
      const rwSign = MeshBuilder.CreateBox("m6_rwSign", { width: 2.35, height: 0.78, depth: 0.08 }, this.scene);
      rwSign.position.set(2.85, 2.02, -2.45);
      applyUvRect(rwSign, 0.502, 0.998, 1 - 318 / M6_SIGN_ATLAS_HEIGHT, 1 - 162 / M6_SIGN_ATLAS_HEIGHT, true);
      sParts.push(rwSign);
      const scSign = MeshBuilder.CreateBox("m6_scWarnSign", { width: 2.2, height: 0.74, depth: 0.08 }, this.scene);
      scSign.position.set(4.85, 2.45, -22.28);
      applyUvRect(scSign, 0.002, 0.498, 1 - 318 / M6_SIGN_ATLAS_HEIGHT, 1 - 162 / M6_SIGN_ATLAS_HEIGHT, true);
      sParts.push(scSign);
      const scPoleStriped = MeshBuilder.CreateBox("m6_scPoleStr", { width: 0.24, height: 4.1, depth: 0.24 }, this.scene);
      scPoleStriped.position.set(5.05, 2.05, speedcamAheadM - aheadM);
      applyUvRect(scPoleStriped, 0.502, 0.998, 1 - 510 / M6_SIGN_ATLAS_HEIGHT, 1 - 322 / M6_SIGN_ATLAS_HEIGHT, false);
      sParts.push(scPoleStriped);
      const ovSign = MeshBuilder.CreateBox("m6_overheadSign", { width: 6.4, height: 2.0, depth: 0.14 }, this.scene);
      ovSign.position.set(0, 6.25, 7.95);
      applyUvRect(ovSign, 0.502, 0.998, 1 - 158 / M6_SIGN_ATLAS_HEIGHT, 1 - 2 / M6_SIGN_ATLAS_HEIGHT, true);
      sParts.push(ovSign);
      const rwSignsMesh = mergeSafely(sParts, "m6_roadworkSigns");
      rwSignsMesh.material = signMat;
      rwSignsMesh.parent = rNode;

      // Portable countdown signal lenses (red / amber / green sharing `m6_additiveBeamMat`!)
      const mkLamp = (name: string, ly: number, hex: string) => {
        const lm = vtx(MeshBuilder.CreateCylinder(name, { diameter: 0.30, height: 0.12, tessellation: 12 }, this.scene), hex);
        lm.rotation.x = Math.PI / 2;
        lm.position.set(3.25, ly, -2.38);
        lm.material = this.sharedGlowMat;
        lm.parent = rNode;
        lm.isPickable = false;
        return lm;
      };
      this.roadworkLampRed = mkLamp("m6_rwLampRed", 3.45, "#EF4444");
      this.roadworkLampAmber = mkLamp("m6_rwLampAmber", 3.10, "#F59E0B");
      this.roadworkLampGreen = mkLamp("m6_rwLampGreen", 2.75, "#22C55E");

      // Additive amber warning strobe halo over workzone barrier (`m6_additiveBeamMat`, +0 extra mats!)
      const strobe = MeshBuilder.CreatePlane("m6_rwStrobeHalo", { width: 1.5, height: 1.5 }, this.scene);
      strobe.position.set(3.25, 3.85, -2.2);
      strobe.material = beamMat;
      strobe.parent = rNode;
      strobe.isPickable = false;
      this.roadworkStrobeMesh = strobe;

      // Additive speedcam camera flash burst plane (`m6_additiveBeamMat`, +0 extra mats!)
      const flash = MeshBuilder.CreatePlane("m6_scFlashBurst", { width: 3.6, height: 3.6 }, this.scene);
      flash.position.set(5.05, 4.5, speedcamAheadM - aheadM - 0.5);
      flash.material = beamMat;
      flash.parent = rNode;
      flash.isPickable = false;
      flash.setEnabled(false);
      this.speedcamFlashMesh = flash;

      this.roadworkRoot = rNode;
    }

    this.roadworkAnchor = { x: rwSmp.x, y: rwSmp.y, z: rwSmp.z, yaw: rwYaw };
    this.speedcamAnchor = { x: scSmp.x, y: scSmp.y, z: scSmp.z, yaw: scYaw };
    this.roadworkRoot.position.set(rwSmp.x, rwSmp.y, rwSmp.z);
    this.roadworkRoot.rotation.y = rwYaw;
    this.roadworkRoot.setEnabled(true);
    this.syncSignalLamps("red");

    return {
      roadworkPos: { x: rwSmp.x, y: rwSmp.y, z: rwSmp.z },
      speedcamPos: { x: scSmp.x, y: scSmp.y, z: scSmp.z },
    };
  }

  /** Place safe-parody `東油加油站` (`east_oil`) roadside pit-stop canopy + pump islands! */
  stageEastOilStationAt(world: World, edgeId: string, frac = 0.60): { x: number; y: number; z: number; yaw: number; gradePitch: number } | null {
    const edge = world.graph.getEdge(edgeId);
    if (!edge) return null;
    const smp = world.graph.sampleEdgeAtS(edge, edge.length * frac);
    const yaw = Math.atan2(smp.tx, smp.tz);
    const sx = smp.x + smp.rx * 12.2;
    const sz = smp.z + smp.rz * 12.2;
    const sy = Math.max(smp.y, world.getGroundHeight(sx, sz));
    // Measure slight road grade so the station forecourt hugs the highway slope flush!
    const smpBack = world.graph.sampleEdgeAtS(edge, Math.max(0, edge.length * frac - 8));
    const smpAhead = world.graph.sampleEdgeAtS(edge, Math.min(edge.length, edge.length * frac + 8));
    const gradePitch = -Math.atan2(smpAhead.y - smpBack.y, 16);
    const signMat = this.ensureSignAtlas();

    if (!this.eastOilRoot) {
      const node = new TransformNode("m6_eastOilStation", this.scene);
      node.parent = this.root;
      const parts: Mesh[] = [];

      // M6.4: Solid grounded concrete forecourt slab + low chamfered aprons seamlessly anchored into grass & road shoulder!
      const pad = vtx(MeshBuilder.CreateBox("eo_pad", { width: 13.0, height: 1.6, depth: 20.6 }, this.scene), "#94A3B8");
      pad.position.set(0, -0.72, 0);
      parts.push(pad);
      // Clean flush driveway apron extending right up to the road shoulder edge (no cliff or curb wall blocking entry!)
      const apronW = vtx(MeshBuilder.CreateBox("eo_apronW", { width: 2.2, height: 0.16, depth: 19.8 }, this.scene), "#8A94A0");
      apronW.position.set(-6.9, -0.02, 0);
      apronW.rotation.z = 0.08;
      parts.push(apronW);
      // M8.0: 2-quad tapered concrete driveway ramps connecting the 0.9 m forecourt plinth smoothly to the highway shoulder (+0 mats!)
      const makeDriveRamp = (rName: string, z0: number, z1: number, xInner: number, xOuter: number, yTop: number, yBot: number): Mesh => {
        const ramp = new Mesh(rName, this.scene);
        const pos = [
          xInner, yTop, z0,
          xInner, yTop, z1,
          xOuter, yBot, z1,
          xOuter, yBot, z0,
        ];
        const dx = xOuter - xInner;
        const dy = yBot - yTop;
        const len = Math.hypot(dx, dy) || 1;
        const nx = dy / len;
        const ny = -dx / len;
        const nSign = ny >= 0 ? 1 : -1;
        const norm = [
          nx * nSign, ny * nSign, 0,
          nx * nSign, ny * nSign, 0,
          nx * nSign, ny * nSign, 0,
          nx * nSign, ny * nSign, 0,
        ];
        const uv = [0, 0, 1, 0, 1, 1, 0, 1];
        const idx = [0, 1, 2, 0, 2, 3];
        ramp.setVerticesData("position", pos);
        ramp.setVerticesData("normal", norm);
        ramp.setVerticesData("uv", uv);
        ramp.setIndices(idx);
        return vtx(ramp, "#9AA4B0");
      };
      // Entry ramp (south-west road edge) & exit ramp (north-west road edge), plus full-edge apron blend
      parts.push(makeDriveRamp("eo_rampEntry", -10.3, -3.5, -6.5, -9.2, 0.08, -0.82));
      parts.push(makeDriveRamp("eo_rampExit", 3.5, 10.3, -6.5, -9.2, 0.08, -0.82));
      parts.push(makeDriveRamp("eo_rampCenter", -3.5, 3.5, -6.5, -9.2, 0.08, -0.82));
      // Subtle grass-side concrete footing skirt buried cleanly into slope
      const footing = vtx(MeshBuilder.CreateBox("eo_footing", { width: 14.0, height: 2.0, depth: 21.6 }, this.scene), "#7C8794");
      footing.position.set(0.3, -1.55, 0);
      parts.push(footing);
      // Wider canopy roof + 4 white steel columns leaving open road-side drive-through fuel lane!
      const roof = vtx(MeshBuilder.CreateBox("eo_roof", { width: 11.6, height: 0.45, depth: 17.0 }, this.scene), "#E2E8F0");
      roof.position.set(0, 5.1, 0);
      parts.push(roof);
      for (const cx of [-4.6, 4.4] as const) {
        for (const cz of [-6.0, 6.0] as const) {
          const col = vtx(MeshBuilder.CreateBox(`eo_col_${cx}_${cz}`, { width: 0.54, height: 5.0, depth: 0.54 }, this.scene), "#F8FAFC");
          col.position.set(cx, 2.55, cz);
          parts.push(col);
          const boot = vtx(MeshBuilder.CreateBox(`eo_bt_${cx}_${cz}`, { width: 0.68, height: 0.72, depth: 0.68 }, this.scene), "#005BAC");
          boot.position.set(cx, 0.42, cz);
          parts.push(boot);
        }
      }
      // Twin fuel pump islands shifted cleanly right (`x = -0.4`) so road-side lane (`x = -2.85`) is 100% open!
      for (const pz of [-2.8, 2.8] as const) {
        const curb = vtx(MeshBuilder.CreateBox(`eo_curb_${pz}`, { width: 1.25, height: 0.20, depth: 3.2 }, this.scene), "#CBD5E1");
        curb.position.set(-0.4, 0.14, pz);
        parts.push(curb);
        const pump = vtx(MeshBuilder.CreateBox(`eo_pump_${pz}`, { width: 0.90, height: 1.85, depth: 0.62 }, this.scene), "#F8FAFC");
        pump.position.set(-0.4, 1.12, pz);
        parts.push(pump);
        const cap = vtx(MeshBuilder.CreateBox(`eo_pCap_${pz}`, { width: 0.96, height: 0.34, depth: 0.66 }, this.scene), "#005BAC");
        cap.position.set(-0.4, 2.04, pz);
        parts.push(cap);
        const stripe = vtx(MeshBuilder.CreateBox(`eo_pStr_${pz}`, { width: 0.92, height: 0.16, depth: 0.64 }, this.scene), "#DC2626");
        stripe.position.set(-0.4, 1.54, pz);
        parts.push(stripe);
      }
      // Air / tire-pressure & quick-maintenance service bay shed along rear right edge
      const bay = vtx(MeshBuilder.CreateBox("eo_bay", { width: 3.8, height: 3.6, depth: 8.6 }, this.scene), "#E2E8F0");
      bay.position.set(4.1, 1.85, 0);
      parts.push(bay);
      const bayDoor = vtx(MeshBuilder.CreateBox("eo_bayDoor", { width: 0.14, height: 2.5, depth: 3.8 }, this.scene), "#334155");
      bayDoor.position.set(2.18, 1.32, 0);
      parts.push(bayDoor);
      const bayStripe = vtx(MeshBuilder.CreateBox("eo_bayStr", { width: 3.9, height: 0.38, depth: 8.7 }, this.scene), "#005BAC");
      bayStripe.position.set(4.1, 3.45, 0);
      parts.push(bayStripe);
      // Sleek twin steel posts tucked cleanly BEHIND the horizontal fuel price pylon (zero z-clipping across text!)
      for (const px of [-2.4, -0.4] as const) {
        const pp = vtx(MeshBuilder.CreateCylinder(`eo_pyPost_${px}`, { diameter: 0.14, height: 2.5, tessellation: 8 }, this.scene), "#334155");
        pp.position.set(px, 1.25, -8.56);
        parts.push(pp);
      }

      const eoStruct = mergeSafely(parts, "m6_eastOilStructure");
      eoStruct.material = this.sharedTrimMat;
      eoStruct.parent = node;

      // Crisp `東油加油站` illuminated fascia signs + aspect-matched horizontal price pylon (`m6_signAtlasMat`)!
      const sParts: Mesh[] = [];
      const fasciaW = MeshBuilder.CreateBox("eo_fasciaW", { width: 0.16, height: 1.48, depth: 17.0 }, this.scene);
      fasciaW.position.set(-5.82, 5.15, 0);
      {
        const pos = fasciaW.getVerticesData("position");
        const norm = fasciaW.getVerticesData("normal");
        const uvs = fasciaW.getVerticesData("uv");
        if (pos && norm && uvs) {
          const out = new Float32Array(uvs.length);
          const u0 = 0.002, u1 = 0.498, vBot = 1 - 158 / M6_SIGN_ATLAS_HEIGHT, vTop = 1 - 2 / M6_SIGN_ATLAS_HEIGHT;
          for (let i = 0; i < pos.length / 3; i++) {
            const nx = norm[i * 3]!;
            const py = pos[i * 3 + 1]!;
            const pz = pos[i * 3 + 2]!;
            if (Math.abs(nx) > 0.7) {
              const unRaw = Math.max(0, Math.min(1, (pz + 8.5) / 17.0));
              const un = nx < 0 ? 1 - unRaw : unRaw;
              const vn = Math.max(0, Math.min(1, (py + 0.74) / 1.48));
              out[i * 2] = u0 + un * (u1 - u0);
              out[i * 2 + 1] = vBot + vn * (vTop - vBot);
            } else {
              out[i * 2] = u0 + 0.02;
              out[i * 2 + 1] = vBot + 0.02;
            }
          }
          fasciaW.setVerticesData("uv", out);
        }
      }
      sParts.push(fasciaW);
      const fasciaS = MeshBuilder.CreateBox("eo_fasciaS", { width: 11.6, height: 1.48, depth: 0.16 }, this.scene);
      fasciaS.position.set(0, 5.15, -8.52);
      applyUvRect(fasciaS, 0.002, 0.498, 1 - 158 / M6_SIGN_ATLAS_HEIGHT, 1 - 2 / M6_SIGN_ATLAS_HEIGHT, true);
      sParts.push(fasciaS);
      // Aspect-matched horizontal price pylon (2.67:1 ratio matching Tile 5 512x192 -> ZERO squishing!)
      const pylon = MeshBuilder.CreateBox("eo_pylon", { width: 3.2, height: 1.2, depth: 0.22 }, this.scene);
      pylon.position.set(-1.4, 2.3, -8.8);
      applyUvRect(pylon, 0.002, 0.498, 1 - 510 / M6_SIGN_ATLAS_HEIGHT, 1 - 322 / M6_SIGN_ATLAS_HEIGHT, true);
      sParts.push(pylon);
      const eoSigns = mergeSafely(sParts, "m6_eastOilSigns");
      eoSigns.material = signMat;
      eoSigns.parent = node;

      this.eastOilRoot = node;
    }

    this.eastOilAnchor = { x: sx, y: sy, z: sz, yaw };
    this.eastOilRoot.position.set(sx, sy, sz);
    this.eastOilRoot.rotation.set(gradePitch, yaw, 0);
    this.eastOilRoot.setEnabled(true);
    return { x: sx, y: sy, z: sz, yaw, gradePitch };
  }

  /** Build thin-instanced retroreflective `貓眼石` road studs along night `台30` / `台11` (+0 mats!). */
  buildNightRoadStudsAlongEdge(world: World, edgeId: string, count = 24): void {
    const edge = world.graph.getEdge(edgeId);
    if (!edge) return;
    if (!this.nightStudsMesh) {
      const stud = MeshBuilder.CreateBox("m6_nightRoadStuds", { width: 0.16, height: 0.05, depth: 0.22 }, this.scene);
      stud.material = this.sharedGlowMat;
      stud.parent = this.root;
      stud.isPickable = false;
      this.nightStudsMesh = stud;
    }
    const buf = new Float32Array(count * 16);
    const q = new Quaternion();
    const s = new Vector3(1, 1, 1);
    const p = new Vector3();
    const m = new Matrix();
    for (let i = 0; i < count; i++) {
      const frac = 0.08 + (i / Math.max(1, count - 1)) * 0.84;
      const smp = world.graph.sampleEdgeAtS(edge, edge.length * frac);
      p.set(smp.x, smp.y + 0.04, smp.z);
      Quaternion.RotationYawPitchRollToRef(Math.atan2(smp.tx, smp.tz), 0, 0, q);
      Matrix.ComposeToRef(s, q, p, m);
      m.copyToArray(buf, i * 16);
    }
    this.nightStudsMesh.thinInstanceSetBuffer("matrix", buf, 16, false);
    this.nightStudsMesh.thinInstanceCount = count;
    this.nightStudsMesh.setEnabled(true);
  }

  syncSignalLamps(phase: RoadworkSignalPhase): void {
    this.signalPhase = phase;
    if (this.roadworkLampRed) this.roadworkLampRed.visibility = phase === "red" ? 1.0 : 0.18;
    if (this.roadworkLampAmber) this.roadworkLampAmber.visibility = phase === "amber" ? 1.0 : 0.18;
    if (this.roadworkLampGreen) this.roadworkLampGreen.visibility = phase === "green" ? 1.0 : 0.18;
  }

  triggerSpeedcamFlash(durationSec = 0.45): void {
    this.flashRemainingSec = Math.max(this.flashRemainingSec, durationSec);
    if (this.speedcamFlashMesh) this.speedcamFlashMesh.setEnabled(true);
  }

  getEastOilAnchor(): { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number } | null {
    return this.eastOilAnchor;
  }

  getSignalPhase(): RoadworkSignalPhase {
    return this.signalPhase;
  }

  isSpeedcamFlashActive(): boolean {
    return Boolean(this.speedcamFlashMesh?.isEnabled());
  }

  hideAll(): void {
    this.roadworkRoot?.setEnabled(false);
    this.eastOilRoot?.setEnabled(false);
    this.nightStudsMesh?.setEnabled(false);
    this.speedcamFlashMesh?.setEnabled(false);
  }

  step(dtSec: number, playerX: number, playerZ: number, phaseOverride?: RoadworkSignalPhase): void {
    const safeDt = Math.max(0, Math.min(0.08, dtSec));
    this.elapsedSec += safeDt;

    if (this.roadworkRoot && this.roadworkAnchor) {
      const dist = Math.hypot(playerX - this.roadworkAnchor.x, playerZ - this.roadworkAnchor.z);
      const visible = dist <= 420;
      this.roadworkRoot.setEnabled(visible);
      if (visible) {
        const sig = sampleRoadworkSignalState(this.elapsedSec, 0);
        this.syncSignalLamps(phaseOverride ?? sig.phase);
        if (this.roadworkStrobeMesh) {
          const pulse = 0.85 + 0.35 * Math.sin(this.elapsedSec * 7.5);
          this.roadworkStrobeMesh.scaling.set(pulse, pulse, 1);
          this.roadworkStrobeMesh.rotation.y = Math.atan2(
            playerX - this.roadworkAnchor.x,
            playerZ - this.roadworkAnchor.z,
          );
        }
      }
    }

    if (this.eastOilRoot && this.eastOilAnchor) {
      const dist = Math.hypot(playerX - this.eastOilAnchor.x, playerZ - this.eastOilAnchor.z);
      this.eastOilRoot.setEnabled(dist <= 420);
    }

    if (this.flashRemainingSec > 0) {
      this.flashRemainingSec -= safeDt;
      if (this.flashRemainingSec <= 0 && this.speedcamFlashMesh) {
        this.speedcamFlashMesh.setEnabled(false);
      }
    }
  }

  dispose(): void {
    this.root.dispose(false, true);
    this.signAtlasMat?.dispose();
    this.signAtlasTex?.dispose();
  }
}
