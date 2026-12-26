/**
 * M4.1–M4.4 Shared Cockpit & East-Taiwan Landmark Atlas (`m4_cockpit_landmark_atlas`).
 *
 * Packs ALL M4 cockpit gauges, steering emblem, dynamic scooter LCD speedo, GPS screen,
 * dashboard grain, and all 3 East-Taiwan landmark surface tiles (including weathered
 * harbor concrete, terraced golden-green paddies, paved rural farm lane, industrial steel
 * crane truss, port yard apron, and detailed billfish boat hulls) into ONE single
 * 2048×1024 DynamicTexture + ONE StandardMaterial (`0` extra materials!).
 */

import {
  Color3,
  DynamicTexture,
  Mesh,
  Scene,
  StandardMaterial,
} from "@babylonjs/core";
import type { NavGuidanceFrame } from "./m5/index.ts";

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
  | "auction_sign_chenggong"
  | "harbor_concrete_apron"
  | "paddy_terraced_grid"
  | "rural_farm_lane"
  | "crane_steel_red"
  | "port_yard_apron"
  | "boat_hull_detailed";

export interface M4UvRect {
  readonly u0: number;
  readonly u1: number;
  readonly vTop: number;
  readonly vBot: number;
}

const TEX_W = 2048;
const TEX_H = 1024;

function pxRect(x0: number, y0: number, x1: number, y1: number): M4UvRect {
  return {
    u0: x0 / TEX_W + 0.001,
    u1: x1 / TEX_W - 0.001,
    vTop: 1 - y0 / TEX_H - 0.002,
    vBot: 1 - y1 / TEX_H + 0.002,
  };
}

export const M4_ATLAS_RECTS: Readonly<Record<M4AtlasRegionId, M4UvRect>> = {
  // Left half (0..1024): M4.1–M4.2 cockpit & core tiles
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
  // Right half (1024..2048): M4.4 high-craft landmark surface tiles (0 extra mats!)
  harbor_concrete_apron: pxRect(1024, 0, 1536, 512),
  paddy_terraced_grid: pxRect(1536, 0, 2048, 512),
  rural_farm_lane: pxRect(1024, 512, 1536, 768),
  crane_steel_red: pxRect(1536, 512, 2048, 768),
  port_yard_apron: pxRect(1024, 768, 1536, 1024),
  boat_hull_detailed: pxRect(1536, 768, 2048, 1024),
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

  for (let i = 0; i <= 10; i++) {
    const a = (135 + i * 27) * (Math.PI / 180);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (r - 18), cy + Math.sin(a) * (r - 18));
    ctx.lineTo(cx + Math.cos(a) * (r - 7), cy + Math.sin(a) * (r - 7));
    ctx.strokeStyle = i >= 8 ? "#EF4444" : "#E2E8F0";
    ctx.lineWidth = i % 2 === 0 ? 4 : 2;
    ctx.stroke();
  }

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
  ctx.font = "bold 15px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(unit, cx, cy + 23);
  ctx.fillStyle = "#F8FAFC";
  ctx.font = "bold 12px monospace";
  ctx.fillText(maxLabel, cx, cy + 39);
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
  for (let x = 16; x < 496; x += 22) {
    ctx.fillStyle = darkHex;
    ctx.fillRect(x, 12, 7, 232);
    ctx.fillStyle = "rgba(255,255,255,0.13)";
    ctx.fillRect(x + 7, 12, 4, 232);
  }
  ctx.strokeStyle = darkHex;
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, 502, 246);
  // Subtle coastal salt grime band at bottom
  const grime = ctx.createLinearGradient(0, 190, 0, 256);
  grime.addColorStop(0, "rgba(0,0,0,0)");
  grime.addColorStop(1, "rgba(15,23,42,0.34)");
  ctx.fillStyle = grime;
  ctx.fillRect(0, 190, 512, 66);
  // Corner castings
  ctx.fillStyle = "#334155";
  for (const [cx, cy] of [[0, 0], [488, 0], [0, 232], [488, 232]] as const) {
    ctx.fillRect(cx, cy, 24, 24);
  }
  ctx.fillStyle = "#F8FAFC";
  ctx.font = "bold 46px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(logoText, 256, 124);
  ctx.restore();
}

function paintScooterSpeedoTile(ctx: CanvasRenderingContext2D, speedKmh: number): void {
  const spd = Math.max(0, Math.min(120, Math.round(speedKmh)));
  const txt = spd < 10 ? `0${spd}` : `${spd}`;
  ctx.save();
  ctx.translate(768, 0);
  ctx.fillStyle = "#141A21";
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = "#163050";
  ctx.fillRect(22, 34, 212, 188);
  ctx.strokeStyle = "#94A3B8";
  ctx.lineWidth = 8;
  ctx.strokeRect(22, 34, 212, 188);
  ctx.fillStyle = "#38BDF8";
  ctx.font = "bold 17px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("東華郵務 125", 128, 60);
  ctx.fillStyle = "#E0F2FE";
  ctx.font = "bold 92px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(txt, 128, 124);
  ctx.fillStyle = "#BAE6FD";
  ctx.font = "bold 18px sans-serif";
  ctx.fillText("km/h · E [■■■■■] F", 128, 184);
  ctx.fillStyle = spd === 0 ? "#4ADE80" : "#FACC15";
  ctx.font = "bold 15px monospace";
  ctx.fillText(spd === 0 ? "P / N · 待命" : "DRIVE · 行駛中", 128, 206);
  ctx.restore();
}

function paintConcreteSlabTile(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  w: number,
  h: number,
  baseHex: string,
  withSafetyEdge: boolean,
  withLaneLines: boolean,
): void {
  ctx.save();
  ctx.translate(ox, oy);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, w, h);

  // Subtle concrete aggregate noise & weathering patches
  let seed = ox * 17 + oy * 31 + 907;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
  for (let i = 0; i < 650; i++) {
    const px = rand() * w;
    const py = rand() * h;
    const sz = 2 + rand() * 8;
    ctx.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.045)" : "rgba(15,23,42,0.055)";
    ctx.fillRect(px, py, sz, sz * 0.7);
  }
  for (let i = 0; i < 14; i++) {
    const rx = rand() * w;
    const ry = rand() * h;
    const rr = 22 + rand() * 48;
    const g = ctx.createRadialGradient(rx, ry, 2, rx, ry, rr);
    g.addColorStop(0, "rgba(30,41,59,0.12)");
    g.addColorStop(1, "rgba(30,41,59,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(rx, ry, rr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Expansion joint grid lines
  ctx.strokeStyle = "rgba(30,41,59,0.34)";
  ctx.lineWidth = 3;
  for (let x = 0; x <= w; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y <= h; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  if (withSafetyEdge) {
    // Bold yellow harbor pier safety stripe along top & bottom edges
    ctx.fillStyle = "#EAB308";
    ctx.fillRect(0, 12, w, 14);
    ctx.fillRect(0, h - 26, w, 14);
    // Hazard diagonal tick marks on outer seawall band
    ctx.fillStyle = "#1E293B";
    for (let x = 0; x < w; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, h - 26);
      ctx.lineTo(x + 18, h - 26);
      ctx.lineTo(x + 6, h - 12);
      ctx.lineTo(x - 12, h - 12);
      ctx.closePath();
      ctx.fill();
    }
  }

  if (withLaneLines) {
    // Crisp yellow dispatch truck lane lines across the container yard
    ctx.fillStyle = "#FACC15";
    ctx.fillRect(0, 48, w, 8);
    ctx.fillRect(0, h - 56, w, 8);
    ctx.setLineDash([28, 22]);
    ctx.strokeStyle = "#E2E8F0";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(0, h * 0.5);
    ctx.lineTo(w, h * 0.5);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}

function paintCabClusterTile(
  ctx: CanvasRenderingContext2D,
  odoKm = 14286,
  gearLabel = "D3",
  speedKmh = 52,
  fuelPct = 100,
  reeferTempText: string | null = null,
  rpm = 1500,
): void {
  ctx.save();
  ctx.fillStyle = "#0B1218";
  ctx.fillRect(0, 0, 512, 256);
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 500, 244);

  // Top blinker & headlight indicator row cleanly spaced with zero glyph overlap
  ctx.fillStyle = "#22C55E";
  ctx.font = "bold 24px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("◀", 112, 46);
  ctx.fillText("▶", 400, 46);
  ctx.fillStyle = "#38BDF8";
  ctx.font = "bold 15px sans-serif";
  ctx.fillText(`HEADLIGHT · ODO ${Math.max(0, Math.round(odoKm))}`, 256, 44);

  const clampedSpd = Math.max(0, Math.min(120, speedKmh));
  const spdDeg = 135 + (clampedSpd / 120) * 270;
  const clampedRpm = Math.max(650, Math.min(6000, rpm));
  const rpmDeg = 135 + (clampedRpm / 6000) * 240;

  paintDial(ctx, 130, 144, 78, "120", "km/h", spdDeg, "#38BDF8");
  paintDial(ctx, 382, 144, 78, "6000", "RPM", rpmDeg, "#F97316");
  // Live numeric gauge read-outs (40-100 km/h and 2000-5000 RPM arc context stays legible above wheel rim)
  ctx.fillStyle = "#E2E8F0";
  ctx.font = "bold 13px monospace";
  ctx.textAlign = "center";
  ctx.fillText(`${Math.round(clampedSpd)} km/h`, 130, 228);
  ctx.fillText(`${Math.round(clampedRpm)} RPM`, 382, 228);

  ctx.fillStyle = "#111C28";
  ctx.fillRect(218, 70, 76, 100);
  ctx.strokeStyle = "#38BDF8";
  ctx.lineWidth = 2;
  ctx.strokeRect(218, 70, 76, 100);
  ctx.fillStyle = gearLabel === "R" ? "#FBBF24" : "#6FE6BC";
  ctx.font = "bold 28px monospace";
  ctx.fillText(gearLabel, 256, 100);
  ctx.fillStyle = "#F8FAFC";
  ctx.font = "bold 17px monospace";
  ctx.fillText(`${Math.round(clampedSpd)}`, 256, 128);
  ctx.fillStyle = "#CBD5E1";
  ctx.font = "bold 12px monospace";
  ctx.fillText(`RPM ${Math.round(clampedRpm)}`, 256, 148);
  ctx.fillStyle = "#94A3B8";
  ctx.font = "bold 10px monospace";
  ctx.fillText(`FUEL ${Math.max(0, Math.min(100, Math.round(fuelPct)))}%`, 256, 162);
  if (reeferTempText) {
    // M8.4: Render compact dual-zone temp pill cleanly ABOVE `HEADLIGHT · ODO` and steering wheel rim (>110 px clear!)
    ctx.fillStyle = "#082F49";
    ctx.fillRect(136, 10, 240, 20);
    ctx.strokeStyle = "#38BDF8";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(136, 10, 240, 20);
    ctx.fillStyle = "#7DD3FC";
    ctx.font = "bold 11.5px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillText(reeferTempText, 256, 20);
  }
  ctx.restore();
}

function paintLiveGpsTile(
  ctx: CanvasRenderingContext2D,
  guidance: NavGuidanceFrame | null,
): void {
  // WP20.5c-1: Richly shaded dark-slate East-Taiwan topographic mini-map (contours, ocean shelf,
  // glowing route ribbon, compass rose, road shields & distance/ETA badge — zero flat MS-Paint lines!)
  ctx.save();
  ctx.translate(768, 256);
  const bg = ctx.createLinearGradient(0, 0, 256, 256);
  bg.addColorStop(0, "#0E1C28");
  bg.addColorStop(1, "#09131C");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 256);

  // Header bar (clean +14px top breathing room inside driver-canted 3D bezel; zero slicing of 花東配送 GPS)
  ctx.fillStyle = guidance?.isOffRoute ? "#451A03" : "#08141F";
  ctx.fillRect(0, 0, 256, 52);
  ctx.fillStyle = guidance?.isOffRoute ? "#FCD34D" : "#E2F1F8";
  ctx.font = "bold 15px sans-serif";
  ctx.textAlign = "left";
  ctx.fillText("花東配送 GPS", 12, 38);
  if (guidance) {
    const distTxt = guidance.tunnelRuleActive && guidance.nextManeuverDistanceM >= 1000
      ? `${Math.round(guidance.nextManeuverDistanceM).toLocaleString("en-US")}m`
      : guidance.nextManeuverDistanceM >= 1000
        ? `${(guidance.nextManeuverDistanceM / 1000).toFixed(1)}km`
        : `${Math.round(guidance.nextManeuverDistanceM)}m`;
    ctx.fillStyle = guidance.tunnelRuleActive ? "#38BDF8" : guidance.isOffRoute ? "#FBBF24" : "#5EEAD4";
    ctx.font = "bold 13px monospace";
    ctx.textAlign = "right";
    ctx.fillText(guidance.isOffRoute ? `偏離 ${Math.round(guidance.lateralDeviationM)}m` : distTxt, 244, 38);
    ctx.textAlign = "left";
  }

  // Shaded topographic map viewport [y: 52..206]
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 52, 256, 154);
  ctx.clip();

  // Base terrain elevation bands (Central Mountain Range -> Rift Valley -> Coastal Range -> Pacific!)
  const landGrad = ctx.createLinearGradient(0, 36, 180, 206);
  landGrad.addColorStop(0, "#1E2D24");
  landGrad.addColorStop(0.45, "#233A2E");
  landGrad.addColorStop(0.75, "#1E342A");
  landGrad.addColorStop(1, "#162A2C");
  ctx.fillStyle = landGrad;
  ctx.fillRect(0, 36, 256, 170);

  // Topographic elevation contour polygons (subtle shaded ridges)
  const contours: readonly { pts: readonly (readonly [number, number])[]; fill: string; stroke: string }[] = [
    { pts: [[0, 36], [96, 36], [78, 92], [58, 142], [44, 206], [0, 206]], fill: "rgba(48, 72, 54, 0.42)", stroke: "rgba(116, 152, 120, 0.22)" },
    { pts: [[0, 36], [68, 36], [52, 86], [34, 150], [22, 206], [0, 206]], fill: "rgba(64, 92, 68, 0.36)", stroke: "rgba(142, 178, 144, 0.24)" },
    { pts: [[0, 36], [42, 36], [28, 108], [14, 176], [0, 206]], fill: "rgba(86, 114, 88, 0.28)", stroke: "rgba(168, 202, 168, 0.22)" },
    { pts: [[112, 36], [142, 36], [134, 102], [126, 162], [120, 206], [100, 206]], fill: "rgba(50, 78, 60, 0.34)", stroke: "rgba(120, 158, 126, 0.20)" },
  ];
  for (const c of contours) {
    ctx.beginPath();
    c.pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    ctx.closePath();
    ctx.fillStyle = c.fill;
    ctx.fill();
    ctx.strokeStyle = c.stroke;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Pacific Ocean coastal wedge with subtle bathymetric depth bands
  const seaGrad = ctx.createLinearGradient(148, 36, 256, 206);
  seaGrad.addColorStop(0, "#1A5670");
  seaGrad.addColorStop(0.35, "#123C54");
  seaGrad.addColorStop(1, "#0B2436");
  ctx.fillStyle = seaGrad;
  ctx.beginPath();
  ctx.moveTo(166, 36);
  ctx.bezierCurveTo(154, 78, 162, 128, 146, 206);
  ctx.lineTo(256, 206);
  ctx.lineTo(256, 36);
  ctx.closePath();
  ctx.fill();
  // Shoreline surf line
  ctx.strokeStyle = "rgba(125, 211, 252, 0.42)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(166, 36);
  ctx.bezierCurveTo(154, 78, 162, 128, 146, 206);
  ctx.stroke();

  // Subtle lat/lon navigation graticule
  ctx.strokeStyle = "rgba(148, 184, 206, 0.09)";
  ctx.lineWidth = 1;
  for (let gx = 32; gx < 256; gx += 32) {
    ctx.beginPath(); ctx.moveTo(gx, 36); ctx.lineTo(gx, 206); ctx.stroke();
  }
  for (let gy = 68; gy < 206; gy += 32) {
    ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(256, gy); ctx.stroke();
  }

  // Highway network casing + cores (台9 Rift Valley, 台11 Coast, 台30 Yuchang Tunnel!)
  const strokeRoad = (pts: readonly (readonly [number, number])[], w: number, col: string) => {
    ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.beginPath(); pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y))); ctx.stroke();
  };
  const ta9 = [[64, 38], [68, 86], [76, 134], [84, 204]] as const;
  const ta11 = [[154, 38], [148, 92], [144, 146], [134, 204]] as const;
  const ta30 = [[74, 126], [108, 130], [144, 138]] as const;
  strokeRoad(ta9, 7, "rgba(0,0,0,0.55)");
  strokeRoad(ta11, 7, "rgba(0,0,0,0.55)");
  strokeRoad(ta30, 6, "rgba(0,0,0,0.55)");
  strokeRoad(ta9, 3.8, "#F5B841");
  strokeRoad(ta11, 3.8, "#38BDF8");
  strokeRoad(ta30, 3.4, "#FB923C");

  // Compact road shield pills directly on map
  const drawShield = (cx: number, cy: number, txt: string, bgCol: string) => {
    ctx.fillStyle = bgCol;
    ctx.beginPath(); ctx.roundRect(cx - 14, cy - 8, 28, 16, 4); ctx.fill();
    ctx.strokeStyle = "#FFFFFF"; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = "#08141F"; ctx.font = "bold 9px sans-serif"; ctx.textAlign = "center";
    ctx.fillText(txt, cx, cy + 3);
  };
  drawShield(56, 74, "台9", "#FCD34D");
  drawShield(158, 82, "台11", "#7DD3FC");
  drawShield(108, 114, "台30", "#FDBA74");

  // Glowing active navigation route ribbon + turn chevron + destination beacon
  const mapX = (nx: number) => 24 + Math.max(0, Math.min(1, nx)) * 208;
  const mapY = (ny: number) => 46 + Math.max(0, Math.min(0.80, ny) / 0.80) * 148;
  if (guidance && guidance.minimapPolyline.length >= 2) {
    const pts = guidance.minimapPolyline.map((pt) => [mapX(pt.x), mapY(pt.y)] as const);
    strokeRoad(pts, 10, guidance.isOffRoute ? "rgba(249,115,22,0.28)" : "rgba(45,212,191,0.30)");
    strokeRoad(pts, 4.2, guidance.isOffRoute ? "#F97316" : "#2DD4BF");

    const lastPt = pts[pts.length - 1]!;
    ctx.fillStyle = "rgba(239,68,68,0.35)";
    ctx.beginPath(); ctx.arc(lastPt[0], lastPt[1], 10, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#EF4444";
    ctx.beginPath(); ctx.arc(lastPt[0], lastPt[1], 5.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#FFFFFF"; ctx.lineWidth = 1.8; ctx.stroke();

    const plx = mapX(guidance.minimapPlayerPoint.x);
    const ply = mapY(guidance.minimapPlayerPoint.y);
    ctx.fillStyle = "rgba(52,211,153,0.35)";
    ctx.beginPath(); ctx.arc(plx, ply, 11, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#22C55E";
    ctx.beginPath();
    ctx.moveTo(plx, ply - 9); ctx.lineTo(plx + 8, ply + 7); ctx.lineTo(plx, ply + 3); ctx.lineTo(plx - 8, ply + 7);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "#ECFDF5"; ctx.lineWidth = 1.4; ctx.stroke();
  } else {
    strokeRoad([[74, 126], [108, 130], [144, 138], [139, 174]], 8, "rgba(45,212,191,0.28)");
    strokeRoad([[74, 126], [108, 130], [144, 138], [139, 174]], 3.8, "#2DD4BF");
    ctx.fillStyle = "#22C55E";
    ctx.beginPath(); ctx.moveTo(108, 122); ctx.lineTo(116, 138); ctx.lineTo(100, 138); ctx.closePath(); ctx.fill();
  }

  // Subtle compass rose (`N`) in upper-right corner
  ctx.fillStyle = "rgba(8,20,31,0.72)";
  ctx.beginPath(); ctx.arc(232, 56, 13, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "rgba(125,211,252,0.5)"; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = "#F87171";
  ctx.beginPath(); ctx.moveTo(232, 46); ctx.lineTo(235.5, 56); ctx.lineTo(228.5, 56); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#E2E8F0"; ctx.font = "bold 8px sans-serif"; ctx.textAlign = "center";
  ctx.fillText("N", 232, 66);
  ctx.restore();

  // Crisp dark legend footer bar separated cleanly from route lines
  ctx.fillStyle = "#08121B";
  ctx.fillRect(0, 206, 256, 50);
  ctx.fillStyle = guidance?.tunnelRuleActive ? "#38BDF8" : "rgba(45,212,191,0.45)";
  ctx.fillRect(0, 206, 256, 2);
  ctx.font = "bold 12px monospace";
  ctx.fillStyle = "#6FE6BC";
  ctx.textAlign = "left";
  ctx.fillText("台9 / 台11 / 台30", 12, 236);
  if (guidance) {
    ctx.fillStyle = "#CBD5E1";
    ctx.font = "bold 11px monospace";
    ctx.textAlign = "right";
    const mins = Math.floor(guidance.etaSeconds / 60);
    const secs = Math.floor(guidance.etaSeconds % 60);
    ctx.fillText(`ETA ${mins}:${String(secs).padStart(2, "0")}`, 244, 235);
    ctx.textAlign = "left";
  }
  ctx.restore();
}

function paintM4Atlas(tex: DynamicTexture): void {
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = "#1E293B";
  ctx.fillRect(0, 0, TEX_W, TEX_H);

  // 1. LHD Cab Instrument Cluster [0..512, 0..256]
  paintCabClusterTile(ctx, 14286, "D3", 52);

  // 2. Steering Hub Emblem [512..768, 0..256]
  {
    ctx.save();
    ctx.translate(512, 0);
    ctx.fillStyle = "#1F262E";
    ctx.fillRect(0, 0, 256, 256);
    ctx.beginPath();
    ctx.arc(128, 128, 98, 0, Math.PI * 2);
    ctx.fillStyle = "#2A333D";
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = "#64748B";
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(128, 128, 62, 0, Math.PI * 2);
    ctx.fillStyle = "#0F766E";
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = "#FDE68A";
    ctx.stroke();
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 46px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("山貓", 128, 130);
    ctx.restore();
  }

  // 3. T0 125cc Scooter LCD Speedo [768..1024, 0..256] (default 00 parked!)
  paintScooterSpeedoTile(ctx, 0);

  // 4. Wiper trim [0..256, 256..384]
  ctx.fillStyle = "#1E242B";
  ctx.fillRect(0, 256, 256, 128);
  ctx.fillStyle = "#3B4450";
  ctx.fillRect(0, 304, 256, 18);

  // 5. Cab dash grain (M5.0: fine multi-tone leatherette micro-grain + subtle bevel highlight) [256..512, 256..384]
  {
    ctx.fillStyle = "#2A323B";
    ctx.fillRect(256, 256, 256, 128);
    let gs = 19013;
    const gr = () => {
      gs = (gs * 1664525 + 1013904223) >>> 0;
      return gs / 0xffffffff;
    };
    for (let i = 0; i < 950; i++) {
      const gx = 256 + gr() * 253;
      const gy = 256 + gr() * 125;
      const gw = 1.5 + gr() * 2.5;
      const gh = 1.0 + gr() * 1.5;
      ctx.fillStyle =
        i % 3 === 0
          ? "rgba(226,232,240,0.055)"
          : i % 3 === 1
            ? "rgba(15,23,42,0.10)"
            : "rgba(100,116,139,0.05)";
      ctx.fillRect(gx, gy, gw, gh);
    }
    ctx.fillStyle = "#434F5C";
    ctx.fillRect(256, 256, 256, 7);
    ctx.fillStyle = "rgba(15,23,42,0.28)";
    ctx.fillRect(256, 376, 256, 8);
  }

  // 6. Mirror housing + reflective sky/horizon/building banding glass [512..768, 256..384]
  {
    ctx.save();
    ctx.translate(512, 256);
    ctx.fillStyle = "#1C242C";
    ctx.fillRect(0, 0, 256, 128);
    ctx.save();
    ctx.beginPath();
    ctx.rect(14, 14, 228, 100);
    ctx.clip();
    // Upper sky reflection gradient
    const skyG = ctx.createLinearGradient(0, 14, 0, 74);
    skyG.addColorStop(0, "#B7D6EE");
    skyG.addColorStop(0.65, "#DDEBF5");
    skyG.addColorStop(1, "#9AB6CC");
    ctx.fillStyle = skyG;
    ctx.fillRect(14, 14, 228, 56);
    // Subtle distant coastal mountain & town building silhouettes along horizon
    ctx.fillStyle = "#6E8596";
    ctx.beginPath();
    ctx.moveTo(14, 70);
    ctx.lineTo(48, 56);
    ctx.lineTo(94, 62);
    ctx.lineTo(138, 50);
    ctx.lineTo(188, 60);
    ctx.lineTo(242, 54);
    ctx.lineTo(242, 74);
    ctx.lineTo(14, 74);
    ctx.closePath();
    ctx.fill();
    // Low shophouse roofline blocks
    ctx.fillStyle = "#526575";
    ctx.fillRect(28, 58, 26, 16);
    ctx.fillRect(62, 52, 20, 22);
    ctx.fillRect(156, 56, 28, 18);
    ctx.fillRect(194, 50, 24, 24);
    // Lower road & curb reflection band
    const rdG = ctx.createLinearGradient(0, 70, 0, 114);
    rdG.addColorStop(0, "#5C6B78");
    rdG.addColorStop(1, "#37444F");
    ctx.fillStyle = rdG;
    ctx.fillRect(14, 70, 228, 44);
    // Faint converging road shoulder streak + diagonal glass sheen
    ctx.strokeStyle = "rgba(226,232,240,0.34)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(120, 70);
    ctx.lineTo(74, 114);
    ctx.moveTo(192, 70);
    ctx.lineTo(222, 114);
    ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    ctx.beginPath();
    ctx.moveTo(42, 14);
    ctx.lineTo(86, 14);
    ctx.lineTo(38, 114);
    ctx.lineTo(14, 114);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = "#CBD5E1";
    ctx.lineWidth = 6;
    ctx.strokeRect(10, 10, 236, 108);
    ctx.restore();
  }

  // 7. GPS Mini-Map (M5.1: live moving-map route canvas strictly clipped above #09131E legend footer!) [768..1024, 256..512]
  paintLiveGpsTile(ctx, null);

  // 8. Legacy Harbor Crane Red Truss (now solid steel red w/ subtle gusset panel seams) [0..512, 384..512]
  ctx.fillStyle = "#B92B27";
  ctx.fillRect(0, 384, 512, 128);
  ctx.fillStyle = "#8C1E1B";
  for (let x = 0; x < 512; x += 64) {
    ctx.fillRect(x, 384, 4, 128);
  }
  ctx.fillStyle = "rgba(255,255,255,0.08)";
  ctx.fillRect(0, 384, 512, 10);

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
      ctx.fillStyle = (y / 64) % 2 === 0 ? "#C8232C" : "#F1F5F9";
      ctx.fillRect(0, y, 256, 64);
    }
    // Subtle weathering & vertical ladder band
    ctx.fillStyle = "rgba(15,23,42,0.14)";
    ctx.fillRect(0, 224, 256, 32);
    ctx.fillStyle = "#1E293B";
    ctx.fillRect(114, 20, 28, 22);
    ctx.fillRect(114, 148, 28, 22);
    ctx.restore();
  }

  // 13. Unused legacy paddy slot -> M5.0 warm sodium-amber streetlamp bulb swatch (`#ffb347`) [256..512, 768..1024]
  ctx.fillStyle = "#FFB347";
  ctx.fillRect(256, 768, 256, 256);
  {
    const bg = ctx.createRadialGradient(384, 896, 12, 384, 896, 120);
    bg.addColorStop(0, "#FFE4A3");
    bg.addColorStop(0.55, "#FFB347");
    bg.addColorStop(1, "#E88B28");
    ctx.fillStyle = bg;
    ctx.fillRect(256, 768, 256, 256);
  }

  // 14. 池上奉茶樹 Pastoral Sign [512..768, 768..1024]
  {
    ctx.save();
    ctx.translate(512, 768);
    ctx.fillStyle = "#6F4728";
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 14) {
      ctx.fillStyle = "rgba(40,24,10,0.14)";
      ctx.fillRect(0, y, 256, 2);
    }
    ctx.strokeStyle = "#FDE68A";
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, 236, 236);
    ctx.fillStyle = "#FEF3C7";
    ctx.font = "bold 40px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("池上稻浪", 128, 92);
    ctx.font = "bold 36px sans-serif";
    ctx.fillText("奉茶樹", 128, 148);
    ctx.fillStyle = "#E5C658";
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

  // 16. M4.4/M5.0 Weathered Concrete Harbor Apron w/ Safety Edge, Unloading-Bay Stripes & Wet Puddles [1024..1536, 0..512]
  paintConcreteSlabTile(ctx, 1024, 0, 512, 512, "#959FA8", true, false);
  {
    ctx.save();
    ctx.translate(1024, 0);
    // Subtle wet-concrete rainwater/ice-melt puddles reflecting cool coastal sky
    const puddles: readonly [number, number, number, number][] = [
      [148, 178, 72, 34],
      [356, 290, 92, 42],
      [252, 396, 68, 26],
      [410, 128, 56, 28],
    ];
    for (const [px, py, rx, ry] of puddles) {
      const pg = ctx.createRadialGradient(px, py, 6, px, py, rx);
      pg.addColorStop(0, "rgba(38,56,74,0.34)");
      pg.addColorStop(0.65, "rgba(56,82,104,0.22)");
      pg.addColorStop(1, "rgba(56,82,104,0)");
      ctx.save();
      ctx.translate(px, py);
      ctx.scale(1, ry / rx);
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      // Subtle specular sky glint inside puddle
      ctx.fillStyle = "rgba(214,234,248,0.16)";
      ctx.beginPath();
      ctx.arc(-rx * 0.2, -rx * 0.16, rx * 0.36, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // Painted white unloading-bay stripes framing apron zone
    ctx.strokeStyle = "rgba(241,245,249,0.78)";
    ctx.lineWidth = 7;
    ctx.strokeRect(112, 138, 176, 148);
    ctx.setLineDash([18, 14]);
    ctx.strokeRect(306, 152, 154, 184);
    ctx.setLineDash([]);
    // White bay tick bars along apron
    ctx.fillStyle = "rgba(241,245,249,0.68)";
    for (let bx = 132; bx < 280; bx += 32) {
      ctx.fillRect(bx, 138, 12, 18);
    }
    ctx.restore();
  }

  // 17. M4.4 Realistic Terraced Golden-Green Rice Paddies w/ Dirt Bunds (`田埂`) [1536..2048, 0..512]
  {
    ctx.save();
    ctx.translate(1536, 0);
    const plots: readonly [number, number, number, number, string, string][] = [
      [0, 0, 176, 168, "#C9B444", "#B39D36"],
      [176, 0, 168, 168, "#93AA3B", "#7E942E"],
      [344, 0, 168, 168, "#D4BE4A", "#BCA63C"],
      [0, 168, 176, 176, "#88A038", "#738A2B"],
      [176, 168, 168, 176, "#CEB642", "#B59E34"],
      [344, 168, 168, 176, "#9DB040", "#869A32"],
      [0, 344, 176, 168, "#BFA93F", "#A99331"],
      [176, 344, 168, 168, "#8CA236", "#778D29"],
      [344, 344, 168, 168, "#D0B946", "#B6A037"],
    ];
    let ps = 55109;
    const pr = () => {
      ps = (ps * 1664525 + 1013904223) >>> 0;
      return ps / 0xffffffff;
    };
    for (const [px, py, pw, ph, c1, c2] of plots) {
      ctx.fillStyle = c1;
      ctx.fillRect(px, py, pw, ph);
      // Fine dense rice-plant rows (subtle tonal ripple, zero candy stripes!)
      for (let ry = py + 2; ry < py + ph - 2; ry += 5) {
        ctx.fillStyle = pr() > 0.45 ? c2 : "rgba(255,244,175,0.22)";
        ctx.fillRect(px + 2, ry, pw - 4, 2);
      }
      // Fine shimmering irrigation water glints
      for (let g = 0; g < 18; g++) {
        ctx.fillStyle = "rgba(218,236,240,0.16)";
        ctx.fillRect(px + 6 + pr() * (pw - 22), py + 6 + pr() * (ph - 12), 14 + pr() * 14, 1.5);
      }
      // Dark earthy dirt bund (`田埂`) border framing every paddy plot
      ctx.strokeStyle = "#5D5236";
      ctx.lineWidth = 7;
      ctx.strokeRect(px + 2, py + 2, pw - 4, ph - 4);
      ctx.strokeStyle = "#7D704B";
      ctx.lineWidth = 2;
      ctx.strokeRect(px + 5, py + 5, pw - 10, ph - 10);
    }
    ctx.restore();
  }

  // 18. M4.4 Narrow Paved Rural Asphalt Farm Lane (`伯朗大道`) [1024..1536, 512..768]
  {
    ctx.save();
    ctx.translate(1024, 512);
    ctx.fillStyle = "#485058";
    ctx.fillRect(0, 0, 512, 256);
    let as = 7721;
    const ar = () => {
      as = (as * 1664525 + 1013904223) >>> 0;
      return as / 0xffffffff;
    };
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.045)" : "rgba(0,0,0,0.08)";
      ctx.fillRect(ar() * 512, ar() * 256, 3, 2);
    }
    // Slight darker dual tire wear tracks
    ctx.fillStyle = "rgba(18,22,28,0.16)";
    ctx.fillRect(0, 58, 512, 34);
    ctx.fillRect(0, 164, 512, 34);
    // Crisp white rural shoulder lines
    ctx.fillStyle = "#E2E8F0";
    ctx.fillRect(0, 14, 512, 10);
    ctx.fillRect(0, 232, 512, 10);
    ctx.restore();
  }

  // 19. M4.4 Industrial Solid Safety-Red Crane Steel [1536..2048, 512..768]
  {
    ctx.save();
    ctx.translate(1536, 512);
    ctx.fillStyle = "#B62824";
    ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = "#8C1E1B";
    for (let x = 0; x < 512; x += 64) {
      ctx.fillRect(x, 0, 4, 256);
    }
    for (let y = 0; y < 256; y += 64) {
      ctx.fillRect(0, y, 512, 4);
    }
    // Subtle brushed steel specular ridge + bottom flange shade
    ctx.fillStyle = "rgba(255,235,230,0.10)";
    ctx.fillRect(0, 0, 512, 16);
    ctx.fillStyle = "rgba(20,10,10,0.22)";
    ctx.fillRect(0, 234, 512, 22);
    ctx.restore();
  }

  // 20. M4.4 Port Container-Yard Concrete Apron w/ Dispatch Lanes [1024..1536, 768..1024]
  paintConcreteSlabTile(ctx, 1024, 768, 512, 256, "#7A848E", false, true);

  // 21. M4.4 Detailed Taiwanese Billfish Boat Hull & Cabin (`鏢旗魚漁船`) [1536..2048, 768..1024]
  {
    ctx.save();
    ctx.translate(1536, 768);
    // Clean off-white superstructure & upper hull
    ctx.fillStyle = "#EEF2F6";
    ctx.fillRect(0, 0, 512, 256);
    // Dark cabin tinted windows row (upper band)
    ctx.fillStyle = "#0F172A";
    for (let x = 36; x <= 410; x += 88) {
      ctx.fillRect(x, 34, 68, 44);
      ctx.strokeStyle = "#CBD5E1";
      ctx.lineWidth = 3;
      ctx.strokeRect(x, 34, 68, 44);
    }
    // Bold safety orange gunwale accent stripe
    ctx.fillStyle = "#EA580C";
    ctx.fillRect(0, 146, 512, 24);
    // Ocean-blue hull waterline band
    ctx.fillStyle = "#0B5C8A";
    ctx.fillRect(0, 170, 512, 62);
    // Deep anti-fouling red-brown lower keel stripe
    ctx.fillStyle = "#7F1D1D";
    ctx.fillRect(0, 232, 512, 24);
    // Painted registration bow mark
    ctx.fillStyle = "#1E293B";
    ctx.font = "bold 28px monospace";
    ctx.fillText("CT-4186", 24, 128);
    ctx.restore();
  }

  tex.update(true);
}

export class M4CockpitLandmarkAtlas {
  readonly texture: DynamicTexture;
  readonly material: StandardMaterial;
  private lastScooterSpeedInt = 0;
  private lastOdoInt = 14286;
  private lastClusterSpeedInt = 52;
  private lastClusterGear = "D3";
  private lastClusterFuelPct = 78;
  private lastClusterRpmInt = 1500;
  private lastClusterReeferText: string | null = null;
  private lastCrucibleGpsKey = "";
  private lastGpsKey = "";
  private lastGpsEtaSeconds = 0;
  private m15SettlementPinned = false;

  constructor(scene: Scene) {
    this.texture = new DynamicTexture("m4_cockpit_landmark_atlas_tex", { width: TEX_W, height: TEX_H }, scene, true);
    this.texture.hasAlpha = false;
    this.texture.anisotropicFilteringLevel = 8;
    paintM4Atlas(this.texture);

    const mat = new StandardMaterial("m4_cockpit_landmark_atlas", scene);
    mat.diffuseTexture = this.texture;
    mat.emissiveTexture = this.texture;
    mat.emissiveColor = new Color3(0.50, 0.50, 0.50);
    mat.specularColor = new Color3(0.10, 0.10, 0.12);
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

  /** Dynamically repaint only the T0 scooter LCD speedo sub-rect when rounded km/h changes. */
  updateScooterSpeedo(speedKmh: number): void {
    const rounded = Math.max(0, Math.min(120, Math.round(speedKmh)));
    if (rounded === this.lastScooterSpeedInt) return;
    this.lastScooterSpeedInt = rounded;
    const ctx = this.texture.getContext() as CanvasRenderingContext2D;
    paintScooterSpeedoTile(ctx, rounded);
    this.texture.update(true);
  }

  /** M5.1/M5.2/M8.0/M8.2: Dynamically repaint 1P cab cluster ODO, gear, fuel %, dial needles & dual-zone temps. */
  /** M15.2: Pin/clear the diegetic in-cab MFD + 花東配送 GPS settlement readout. */
  setM15SettlementPinned(pinned: boolean): void {
    this.m15SettlementPinned = pinned;
  }

  /** M15.3 P0-7: Paint backlit analog speedo (0 km/h) & tach (IDLE) inside the 3D chrome rings +
   *  strictly unclipped central rectangular MFD settlement + full 5-stop card on 花東配送 GPS tablet! */
  paintM15SettlementReadout(_summaryZh: string, _lines: readonly string[]): void {
    this.m15SettlementPinned = true;
    const ctx = this.texture.getContext() as CanvasRenderingContext2D;
    // 1. MFD cluster tile 512x256 at (0,0) — preserve crisp analog speedo & tach dials inside left/right chrome rings!
    ctx.save();
    ctx.translate(0, 0);
    ctx.fillStyle = "#08121B";
    ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, 500, 244);

    // Top header cleanly above the two 3D chrome bezel rings
    ctx.textAlign = "center";
    ctx.fillStyle = "#22C55E";
    ctx.font = "bold 20px sans-serif";
    ctx.fillText("<", 104, 38);
    ctx.fillText(">", 408, 38);
    ctx.fillStyle = "#FDE047";
    ctx.font = "bold 17px sans-serif";
    ctx.fillText("東榮貨運 · 花東班次結算", 256, 36);

    // Crisp backlit analog speedometer (0 km/h) & tachometer (750 RPM / IDLE) seated inside the 3D chrome rings!
    paintDial(ctx, 130, 144, 78, "0 km/h", "km/h", 135, "#38BDF8");
    paintDial(ctx, 382, 144, 78, "IDLE 750", "RPM", 135 + (750 / 6000) * 240, "#F97316");

    // Central rectangular MFD window strictly inside x=[212..300] (width=88px) — ZERO overlap with left/right chrome rings!
    ctx.fillStyle = "#0D1D2B";
    ctx.fillRect(212, 58, 88, 174);
    ctx.strokeStyle = "#22D3EE";
    ctx.lineWidth = 2;
    ctx.strokeRect(212, 58, 88, 174);

    ctx.fillStyle = "#FBBF24";
    ctx.font = "bold 18px monospace";
    ctx.fillText("GEAR R", 256, 82);
    ctx.fillStyle = "#F8FAFC";
    ctx.font = "bold 13px sans-serif";
    ctx.fillText("5/5 站完成", 256, 110);
    ctx.fillStyle = "#6EE7B7";
    ctx.font = "bold 12.5px sans-serif";
    ctx.fillText("準時 · 冷鏈", 256, 138);
    ctx.fillStyle = "#FCA5A5";
    ctx.font = "bold 12px sans-serif";
    ctx.fillText("COD 零誤差", 256, 166);
    ctx.strokeStyle = "#1E3A4C";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(222, 182);
    ctx.lineTo(290, 182);
    ctx.stroke();
    ctx.fillStyle = "#67E8F9";
    ctx.font = "bold 14px monospace";
    ctx.fillText("NT$4,240", 256, 206);
    ctx.fillStyle = "#94A3B8";
    ctx.font = "bold 10px sans-serif";
    ctx.fillText("南迴王牌", 256, 224);
    ctx.restore();

    // 2. Full readable 5-stop summary card on canted 花東配送 GPS tablet (256x256 at 768,256)
    ctx.save();
    ctx.translate(768, 256);
    const g1 = ctx.createLinearGradient(0, 0, 256, 256);
    g1.addColorStop(0, "#0A1E2A");
    g1.addColorStop(1, "#07141C");
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = "#34D399";
    ctx.lineWidth = 3;
    ctx.strokeRect(4, 4, 248, 248);
    ctx.fillStyle = "#0F2D3A";
    ctx.fillRect(6, 6, 244, 46);
    ctx.textAlign = "center";
    ctx.fillStyle = "#FDE047";
    ctx.font = "bold 22px sans-serif";
    ctx.fillText("花東配送 GPS · 結算", 128, 37);
    ctx.fillStyle = "#F8FAFC";
    ctx.font = "bold 20px sans-serif";
    ctx.fillText("5/5 站 全數完成", 128, 82);
    ctx.fillStyle = "#A7F3D0";
    ctx.font = "bold 19px sans-serif";
    ctx.fillText("準時送達 · 100%", 128, 114);
    ctx.fillText("冷鏈完好 -18.0°C", 128, 144);
    ctx.fillStyle = "#FCA5A5";
    ctx.font = "bold 19px sans-serif";
    ctx.fillText("COD 結算零誤差", 128, 178);
    ctx.fillStyle = "#CBD5E1";
    ctx.font = "bold 15px sans-serif";
    ctx.fillText("茶行/智取/郵務/漁港/營業所", 128, 208);
    ctx.fillStyle = "#67E8F9";
    ctx.font = "bold 20px monospace";
    ctx.fillText("實領 NT$ 4,240", 128, 238);
    ctx.restore();
    this.texture.update(true);
  }

  updateCabCluster(
    odoKm: number,
    gearLabel: string,
    speedKmh: number,
    fuelPct = 100,
    reeferTempText: string | null = null,
    rpm = 1500,
  ): void {
    if (this.m15SettlementPinned) return;
    const odoInt = Math.max(0, Math.round(odoKm));
    const spdInt = Math.max(0, Math.min(120, Math.round(speedKmh)));
    const fuelInt = Math.max(0, Math.min(100, Math.round(fuelPct)));
    const rpmInt = Math.max(650, Math.min(6000, Math.round(rpm)));
    if (
      odoInt === this.lastOdoInt &&
      spdInt === this.lastClusterSpeedInt &&
      gearLabel === this.lastClusterGear &&
      fuelInt === this.lastClusterFuelPct &&
      rpmInt === this.lastClusterRpmInt &&
      reeferTempText === this.lastClusterReeferText
    ) return;
    this.lastOdoInt = odoInt;
    this.lastClusterSpeedInt = spdInt;
    this.lastClusterGear = gearLabel;
    this.lastClusterFuelPct = fuelInt;
    this.lastClusterRpmInt = rpmInt;
    this.lastClusterReeferText = reeferTempText;
    const ctx = this.texture.getContext() as CanvasRenderingContext2D;
    paintCabClusterTile(ctx, odoInt, gearLabel, spdInt, fuelInt, reeferTempText, rpmInt);
    this.texture.update(true);
  }

  /** M12.6: Live Crucible/GPS mini-map with moving station chevron & live gear/speed header. */
  updateCrucibleGpsTile(stationM: number, totalM: number, gearLabel: string, speedKmh: number, bearingDeg = 0): void {
    if (this.m15SettlementPinned) return;
    const st = Math.max(0, Math.min(totalM, stationM));
    const key = `${Math.round(st)}|${gearLabel}|${Math.round(speedKmh)}|${Math.round(bearingDeg)}`;
    if (key === this.lastCrucibleGpsKey) return;
    this.lastCrucibleGpsKey = key;
    const ctx = this.texture.getContext() as CanvasRenderingContext2D;
    ctx.save();
    ctx.translate(768, 256);
    ctx.fillStyle = "#09131C";
    ctx.fillRect(0, 0, 256, 256);
    const bg = ctx.createLinearGradient(0, 36, 256, 206);
    bg.addColorStop(0, "#132532");
    bg.addColorStop(0.55, "#0F1D28");
    bg.addColorStop(1, "#0A141C");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 36, 256, 170);
    // Ocean shelf left, coastal hills right
    const sea = ctx.createLinearGradient(0, 36, 120, 206);
    sea.addColorStop(0, "#0E3D55");
    sea.addColorStop(1, "#0B2B3E");
    ctx.fillStyle = sea;
    ctx.beginPath();
    ctx.moveTo(0, 36); ctx.lineTo(74, 36); ctx.bezierCurveTo(96, 92, 88, 150, 62, 206); ctx.lineTo(0, 206); ctx.closePath(); ctx.fill();
    const hill = ctx.createLinearGradient(130, 36, 256, 206);
    hill.addColorStop(0, "#1E3B2A");
    hill.addColorStop(1, "#14271D");
    ctx.fillStyle = hill;
    ctx.beginPath();
    ctx.moveTo(122, 36); ctx.lineTo(256, 36); ctx.lineTo(256, 206); ctx.lineTo(94, 206); ctx.bezierCurveTo(124, 146, 116, 86, 122, 36); ctx.closePath(); ctx.fill();
    // Coast road polyline with 5 beat markers
    const pathPts: [number, number][] = [[44, 198], [48, 160], [66, 126], [114, 108], [150, 78], [146, 46]];
    ctx.strokeStyle = "rgba(0,0,0,0.65)"; ctx.lineWidth = 11; ctx.lineJoin = "round"; ctx.beginPath();
    pathPts.forEach(([x,y],i)=> i===0?ctx.moveTo(x,y):ctx.lineTo(x,y)); ctx.stroke();
    ctx.strokeStyle = "#2DD4BF"; ctx.lineWidth = 5.5; ctx.beginPath();
    pathPts.forEach(([x,y],i)=> i===0?ctx.moveTo(x,y):ctx.lineTo(x,y)); ctx.stroke();
    for (let bi = 0; bi < 5; bi++) {
      const p = pathPts[Math.min(pathPts.length-1, Math.round((bi/4)*(pathPts.length-1)))]!;
      ctx.fillStyle = bi <= Math.floor((st/totalM)*4.999) ? "#FDE047" : "#64748B";
      ctx.beginPath(); ctx.arc(p[0], p[1], 5.5, 0, Math.PI*2); ctx.fill();
      ctx.strokeStyle = "#0B1218"; ctx.lineWidth = 2; ctx.stroke();
    }
    // Live player chevron interpolated along route
    const t = Math.max(0, Math.min(1, st / Math.max(1, totalM))) * (pathPts.length - 1);
    const i0 = Math.floor(t), i1 = Math.min(pathPts.length - 1, i0 + 1), f = t - i0;
    const px = pathPts[i0]![0] + (pathPts[i1]![0] - pathPts[i0]![0]) * f;
    const py = pathPts[i0]![1] + (pathPts[i1]![1] - pathPts[i0]![1]) * f;
    ctx.save(); ctx.translate(px, py); ctx.rotate((bearingDeg * Math.PI) / 180);
    ctx.fillStyle = "#38BDF8"; ctx.strokeStyle = "#FFFFFF"; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(0, -15); ctx.lineTo(11, 11); ctx.lineTo(0, 6); ctx.lineTo(-11, 11); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    // Header
    ctx.fillStyle = "#08141F"; ctx.fillRect(0, 0, 256, 52);
    ctx.fillStyle = "#E2F1F8"; ctx.font = "bold 15px sans-serif"; ctx.textAlign = "left"; ctx.fillText("花東配送 GPS", 12, 38);
    ctx.fillStyle = "#5EEAD4"; ctx.font = "bold 13px monospace"; ctx.textAlign = "right"; ctx.fillText(`${Math.round(st)} m`, 244, 38);
    // Footer
    ctx.fillStyle = "#08121B"; ctx.fillRect(0, 206, 256, 50);
    ctx.fillStyle = "#2DD4BF"; ctx.fillRect(0, 206, 256, 2);
    ctx.textAlign = "left"; ctx.fillStyle = "#6FE6BC"; ctx.font = "bold 13px monospace";
    ctx.fillText(`GEAR ${gearLabel} · ${Math.round(speedKmh)} km/h`, 12, 236);
    ctx.textAlign = "right"; ctx.fillStyle = "#CBD5E1"; ctx.font = "bold 11px monospace";
    ctx.fillText(`B${Math.min(5, Math.floor(st / 85) + 1)}/5`, 244, 236);
    ctx.restore();
    this.texture.update(true);
  }

  getLastClusterReeferText(): string | null {
    return this.lastClusterReeferText;
  }

  getLastClusterFuelPct(): number {
    return this.lastClusterFuelPct;
  }

  getLastClusterGear(): string {
    return this.lastClusterGear;
  }

  /** M5.1: Dynamically repaint live 1P `花東配送 GPS` moving-map sub-rect clipped above footer legend. */
  updateLiveGpsMiniMap(guidance: NavGuidanceFrame | null): void {
    const etaSec = guidance ? Math.max(0, Math.round(guidance.etaSeconds)) : 0;
    const key = guidance
      ? `${Math.round(guidance.nextManeuverDistanceM / 5)}|${etaSec}|${Math.round(guidance.minimapPlayerPoint.x * 100)}|${Math.round(guidance.minimapPlayerPoint.y * 100)}|${guidance.isOffRoute ? 1 : 0}|${guidance.tunnelRuleActive ? 1 : 0}|${guidance.nextWaypointId}`
      : "idle";
    if (key === this.lastGpsKey) return;
    this.lastGpsKey = key;
    this.lastGpsEtaSeconds = etaSec;
    const ctx = this.texture.getContext() as CanvasRenderingContext2D;
    paintLiveGpsTile(ctx, guidance);
    this.texture.update(true);
  }

  getLastCabGpsEtaSeconds(): number {
    return this.lastGpsEtaSeconds;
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
