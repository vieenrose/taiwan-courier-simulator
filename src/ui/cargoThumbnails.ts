/**
 * Phase 12 WP12.4: Boot-time 128x72 cargo/trailer thumbnail renderer.
 *
 * Generates crisp 3/4-view cargo thumbnails once on a small off-screen Canvas
 * (2x-supersampled internally, exported at native 128x72) for the actual trailer
 * + cargo prefabs used by the East Taiwan Freight Market:
 *   40ft corrugated container, refrigerated box (reefer), strapped timber flatbed,
 *   tapered wind-turbine blade oversize lowbed & gravel tipper (plus ISO tank).
 *
 * The resulting data URLs are cached for the lifetime of the page and reused in
 * the Job Board rows and detail inspector (zero GPU draws, zero runtime fetches).
 */

export type CargoThumbKey = "container" | "reefer" | "timber" | "wind_blade" | "tipper" | "tank";

export const CARGO_THUMB_WIDTH = 128;
export const CARGO_THUMB_HEIGHT = 72;

export const REQUIRED_CARGO_THUMB_KEYS: readonly CargoThumbKey[] = Object.freeze([
  "container",
  "reefer",
  "timber",
  "wind_blade",
  "tipper",
]);

const CACHE = new Map<CargoThumbKey, string>();
const RENDER_COUNTS = new Map<CargoThumbKey, number>();
let generationPasses = 0;

interface Ctx2D extends CanvasRenderingContext2D {}

function rr(ctx: Ctx2D, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function fillRR(ctx: Ctx2D, x: number, y: number, w: number, h: number, r: number, fill: string | CanvasGradient, stroke?: string, lw = 1): void {
  rr(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

function poly(ctx: Ctx2D, pts: readonly [number, number][], fill: string | CanvasGradient, stroke?: string, lw = 1): void {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.lineJoin = "round";
    ctx.stroke();
  }
}

function wheel(ctx: Ctx2D, x: number, y: number, r = 6.2): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = "#14181d";
  ctx.fill();
  ctx.strokeStyle = "#07090b";
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, r * 0.54, 0, Math.PI * 2);
  ctx.fillStyle = "#aeb7be";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y, r * 0.25, 0, Math.PI * 2);
  ctx.fillStyle = "#3a4249";
  ctx.fill();
  // lug nuts ring
  ctx.fillStyle = "#dfe5e8";
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    ctx.beginPath();
    ctx.arc(x + Math.cos(a) * r * 0.38, y + Math.sin(a) * r * 0.38, 0.85, 0, Math.PI * 2);
    ctx.fill();
  }
}

function baseBackdrop(ctx: Ctx2D): void {
  const sky = ctx.createLinearGradient(0, 0, 0, 72);
  sky.addColorStop(0, "#142837");
  sky.addColorStop(0.62, "#0d1c28");
  sky.addColorStop(1, "#08121b");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 128, 72);
  // Subtle showroom perspective floor grid / horizon glow
  const glow = ctx.createRadialGradient(66, 61, 2, 66, 61, 55);
  glow.addColorStop(0, "rgba(92,150,184,0.22)");
  glow.addColorStop(1, "rgba(92,150,184,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 48, 128, 24);
  ctx.strokeStyle = "rgba(154,207,235,0.12)";
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.moveTo(0, 58.5);
  ctx.lineTo(128, 58.5);
  ctx.stroke();
  // Ground contact shadow under trailer
  const sh = ctx.createRadialGradient(62, 60, 4, 62, 60, 48);
  sh.addColorStop(0, "rgba(0,0,0,0.55)");
  sh.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = sh;
  ctx.beginPath();
  ctx.ellipse(64, 60.5, 48, 5.2, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawChassis(ctx: Ctx2D, x0 = 10, x1 = 101, y = 51.2): void {
  // Dark ladder frame + landing gear / side guards
  fillRR(ctx, x0, y, x1 - x0, 3.4, 1.2, "#232a30");
  fillRR(ctx, x0 + 4, y + 0.6, x1 - x0 - 8, 1.3, 0.5, "#3c464e");
  // Rear bumper bar + red/amber lamp block
  fillRR(ctx, x0 - 0.5, y + 1.0, 2.6, 2.0, 0.6, "#1b2025");
  ctx.fillStyle = "#ff3a2d";
  ctx.fillRect(x0 - 0.2, y + 1.4, 1.4, 1.1);
  ctx.fillStyle = "#ffb224";
  ctx.fillRect(x0 + 1.0, y + 1.4, 0.9, 1.1);
  // Landing gear
  ctx.strokeStyle = "#59636b";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(x0 + 13.5, y + 3.2);
  ctx.lineTo(x0 + 13.5, y + 7.4);
  ctx.moveTo(x0 + 16.0, y + 3.2);
  ctx.lineTo(x0 + 16.0, y + 7.4);
  ctx.stroke();
  fillRR(ctx, x0 + 12.4, y + 7.0, 4.8, 1.4, 0.5, "#77828a");
  // Axles / bogie dark bar
  fillRR(ctx, x0 + 5.5, y + 2.0, 28.5, 2.5, 1.0, "#181d22");
}

function drawWheelsRow(ctx: Ctx2D, xs: readonly number[], y = 55.8, r = 6.2): void {
  for (const x of xs) wheel(ctx, x, y, r);
}

function drawTractorNose(ctx: Ctx2D, x = 100, y = 37.2): void {
  // Compact stylised cab stub at the right edge so the thumbnail reads as a complete rig.
  const body = ctx.createLinearGradient(x, 24, x + 22, 51);
  body.addColorStop(0, "#3d86b8");
  body.addColorStop(1, "#1c5d86");
  fillRR(ctx, x, y - 6.5, 17.5, 19.5, 4.2, body, "rgba(178,224,248,0.35)", 0.8);
  // Curved panoramic windshield
  const glass = ctx.createLinearGradient(x + 8, y - 4, x + 17, y + 7);
  glass.addColorStop(0, "#7fc2de");
  glass.addColorStop(0.55, "#28495d");
  glass.addColorStop(1, "#12232f");
  fillRR(ctx, x + 8.2, y - 3.6, 8.0, 8.4, 1.8, glass, "rgba(210,240,255,0.4)", 0.6);
  // White lower stripe / bumper
  fillRR(ctx, x - 0.8, y + 7.5, 19.2, 4.2, 1.5, "#d6dee3");
  fillRR(ctx, x + 12.6, y + 8.6, 4.8, 2.1, 0.9, "#fff3c4");
  // Mirror
  ctx.fillStyle = "#1e252b";
  ctx.fillRect(x + 17.0, y - 3.2, 2.1, 4.6);
  // Wheel
  wheel(ctx, x + 6.2, y + 12.8, 6.0);
}

function drawTyreRibs(ctx: Ctx2D, x: number, y: number, w: number, h: number, cols: number, colA: string, colB: string, ribW = 1.2): void {
  for (let i = 0; i < cols; i++) {
    const px = x + (i / cols) * w;
    ctx.fillStyle = i % 2 === 0 ? colA : colB;
    ctx.fillRect(px, y, Math.max(1, ribW), h);
  }
}

function drawContainer(ctx: Ctx2D): void {
  // 40ft corrugated maritime container (teal-green, weathered ribs + corner castings)
  const boxGrad = ctx.createLinearGradient(0, 18, 0, 52);
  boxGrad.addColorStop(0, "#3f9078");
  boxGrad.addColorStop(0.5, "#2c735f");
  boxGrad.addColorStop(1, "#1d5647");
  fillRR(ctx, 11, 18.5, 88, 32.5, 1.8, boxGrad, "#8ec9b7", 0.9);
  // Corrugated side ribs
  for (let x = 13.5; x < 97.5; x += 3.3) {
    ctx.fillStyle = "rgba(12,42,33,0.48)";
    ctx.fillRect(x, 19.7, 1.25, 30.0);
    ctx.fillStyle = "rgba(170,226,208,0.20)";
    ctx.fillRect(x + 1.25, 19.7, 0.9, 30.0);
  }
  // Top/bottom rails and corner castings
  fillRR(ctx, 10.5, 17.8, 89, 2.1, 0.8, "#1a3b33");
  fillRR(ctx, 10.5, 49.8, 89, 2.0, 0.8, "#16332c");
  for (const sx of [10.3, 95.9]) for (const sy of [17.4, 49.5]) fillRR(ctx, sx, sy, 3.2, 3.0, 0.7, "#d5a92d");
  // Front/top highlight + small ID plate
  fillRR(ctx, 22, 22.8, 16, 6.0, 1.2, "rgba(238,246,244,0.88)");
  ctx.fillStyle = "#1f4d40";
  ctx.fillRect(24, 24.6, 7, 1.4);
  ctx.fillRect(24, 26.8, 11, 1.1);
  // Door lock rods at rear end (left side is rear in our view? cab at right, rear at left)
  ctx.strokeStyle = "#aebdba";
  ctx.lineWidth = 0.9;
  for (const dx of [13.6, 16.0]) {
    ctx.beginPath();
    ctx.moveTo(dx, 20.5);
    ctx.lineTo(dx, 49.2);
    ctx.stroke();
  }
  drawChassis(ctx, 10, 101);
  drawWheelsRow(ctx, [31, 39, 86.5]);
  drawTractorNose(ctx, 100.2, 37.0);
}

function drawReefer(ctx: Ctx2D): void {
  // 40ft refrigerated box trailer — pale insulated sidewall, cyan cold-chain band, nose cooling unit.
  const boxGrad = ctx.createLinearGradient(0, 17, 0, 52);
  boxGrad.addColorStop(0, "#f2f6f7");
  boxGrad.addColorStop(0.46, "#dce7ea");
  boxGrad.addColorStop(1, "#b7c8cf");
  fillRR(ctx, 12, 17.5, 86, 33.5, 2.6, boxGrad, "#ffffff", 0.9);
  // Insulated panel seams & subtle vertical ribs
  for (let x = 15; x < 96; x += 5.4) {
    ctx.fillStyle = "rgba(127,158,171,0.28)";
    ctx.fillRect(x, 19.0, 0.9, 30.2);
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    ctx.fillRect(x + 0.9, 19.0, 0.6, 30.2);
  }
  // Cold-chain cyan stripe + corporate green lower skirt
  fillRR(ctx, 12.2, 30.2, 85.6, 3.0, 0.2, "#2a9ec9");
  fillRR(ctx, 12.2, 43.6, 85.6, 5.3, 1.0, "#1f7d57");
  // White fleet brand band
  fillRR(ctx, 31, 32.5, 40, 7.5, 1.3, "rgba(247,251,251,0.92)");
  ctx.fillStyle = "#165f45";
  ctx.fillRect(34, 34.6, 19, 1.5);
  ctx.fillStyle = "#3e6f84";
  ctx.fillRect(34, 37.0, 28, 1.0);
  // Rear refrigerated doors (left) with locking bars
  fillRR(ctx, 12.5, 18.4, 5.4, 31.2, 0.8, "#c7d5da", "rgba(90,116,126,0.6)", 0.6);
  ctx.strokeStyle = "#7d929b";
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.moveTo(14.2, 19.2);
  ctx.lineTo(14.2, 48.8);
  ctx.moveTo(16.2, 19.2);
  ctx.lineTo(16.2, 48.8);
  ctx.stroke();
  // Nose cooling unit (right/front upper) with grille fan
  fillRR(ctx, 89.5, 15.8, 10.8, 11.6, 2.1, "#e8eef0", "#8aa2ae", 0.8);
  fillRR(ctx, 91.0, 17.2, 7.8, 5.6, 1.0, "#27343d");
  ctx.strokeStyle = "#9fb4be";
  ctx.lineWidth = 0.6;
  for (let y = 18.2; y < 22.6; y += 1.3) {
    ctx.beginPath();
    ctx.moveTo(91.4, y);
    ctx.lineTo(98.4, y);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(94.9, 25.4, 1.5, 0, Math.PI * 2);
  ctx.fillStyle = "#3d4f5b";
  ctx.fill();
  drawChassis(ctx, 10.5, 101, 51.2);
  drawWheelsRow(ctx, [31, 39, 87.0]);
  drawTractorNose(ctx, 100.4, 37.0);
}

function drawTimber(ctx: Ctx2D): void {
  // Timber flatbed: headache rack, timber deck, 3 tiers of strapped sawn lumber packs + dunnage.
  // Flatbed deck & side rails
  fillRR(ctx, 10, 47.5, 90, 4.2, 1.0, "#8a6a3f");
  fillRR(ctx, 10, 46.1, 90, 2.0, 0.8, "#c39a5d");
  // Headache rack at front (right side, behind cab)
  fillRR(ctx, 88.5, 21.2, 2.2, 26.0, 0.7, "#5c6570");
  for (const bx of [89.1, 91.2, 93.3]) {
    ctx.fillStyle = "#6a7480";
    ctx.fillRect(bx, 21.0, 1.2, 26.5);
  }
  ctx.fillStyle = "#8e99a4";
  ctx.fillRect(88.5, 21.0, 6.0, 1.3);
  // Cross dunnage timbers
  for (const dx of [19, 32, 46, 60, 74, 84]) {
    fillRR(ctx, dx, 45.2, 2.0, 2.6, 0.4, "#6f5230");
  }
  // Stacked timber packs (3 tiers, warm sawn wood tones)
  const packs: [number, number, number, string][] = [
    [15, 38.2, 45.4, "#c99b5e"],
    [18, 34.0, 42.4, "#b88a50"],
    [13, 29.6, 40.8, "#d2a569"],
    [21, 25.3, 38.0, "#b07f47"],
  ];
  for (const [x, y, w, col] of packs) {
    const g = ctx.createLinearGradient(0, y, 0, y + 6.5);
    g.addColorStop(0, col);
    g.addColorStop(1, "#7c5a32");
    fillRR(ctx, x, y, w, 6.5, 0.9, g, "rgba(244,216,169,0.45)", 0.6);
    // board end-grain + plank seams
    ctx.fillStyle = "rgba(75,50,24,0.55)";
    for (let px = x + 3; px < x + w - 2; px += 4.2) ctx.fillRect(px, y + 0.8, 0.55, 4.9);
    fillRR(ctx, x, y + 3.1, w, 0.5, 0.2, "rgba(70,45,20,0.4)");
  }
  // Orange ratchet straps wrapping the stack
  for (const sx of [27, 55, 79]) {
    fillRR(ctx, sx, 24.6, 2.2, 22.0, 0.6, "#e07c1d", "rgba(255,207,130,0.55)", 0.5);
    // tie-down ratchet buckle
    fillRR(ctx, sx - 1.0, 34.0, 4.2, 2.7, 0.6, "#303840");
    fillRR(ctx, sx - 0.4, 34.7, 3.0, 1.3, 0.3, "#c8d0d6");
  }
  drawChassis(ctx, 10, 101, 51.6);
  drawWheelsRow(ctx, [31, 39, 87.0]);
  drawTractorNose(ctx, 100.4, 37.0);
}

function drawWindBlade(ctx: Ctx2D): void {
  // Oversize tapered wind-turbine blade on cradles + lowbed deck (recognisable airfoil taper).
  // Lowbed deck (lower, longer) & rear steer bogie
  fillRR(ctx, 7, 48.0, 95, 3.2, 0.9, "#48525a");
  fillRR(ctx, 7, 46.8, 95, 1.7, 0.7, "#8b979f");
  // Blade body: tapered curved airfoil from thick root (right) to slender tip (left)
  const blade: [number, number][] = [
    [11, 37.8], // tip upper
    [17, 32.4],
    [30, 27.8],
    [48, 24.6],
    [67, 23.0],
    [84, 22.6],
    [93, 24.0], // root upper
    [96, 29.4], // root leading edge
    [94, 34.6], // root lower
    [82, 36.2],
    [64, 36.8],
    [44, 38.2],
    [26, 41.2],
    [14, 42.0],
  ];
  // Phase 13 Commit 1: match the actual hauled dark-grey composite blade on yellow cradles
  // (was a bright white rounded blade that clashed with the 3D flatbed cargo mesh).
  const bgrad = ctx.createLinearGradient(0, 22, 0, 43);
  bgrad.addColorStop(0, "#7b8792");
  bgrad.addColorStop(0.44, "#5e6a74");
  bgrad.addColorStop(0.78, "#46515a");
  bgrad.addColorStop(1, "#323b42");
  poly(ctx, blade, bgrad, "rgba(190,205,216,0.55)", 0.7);
  // Subtle structural spar line + green tip band
  ctx.strokeStyle = "rgba(160,178,190,0.45)";
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(18, 37.0);
  ctx.quadraticCurveTo(52, 28.6, 91, 28.4);
  ctx.stroke();
  poly(ctx, [[11, 37.8], [17.2, 32.2], [19.2, 34.2], [14, 41.8]], "#2f9f73");
  // Root metal pitch hub ring
  ctx.beginPath();
  ctx.ellipse(94.2, 29.6, 2.5, 5.2, 0.1, 0, Math.PI * 2);
  ctx.fillStyle = "#3a434a";
  ctx.fill();
  ctx.strokeStyle = "#9aa8b1";
  ctx.lineWidth = 0.8;
  ctx.stroke();
  // Yellow transport cradles (3) + orange straps
  for (const cx of [26, 53, 80]) {
    poly(ctx, [[cx - 4.6, 47.6], [cx - 2.4, 36.4], [cx + 2.4, 36.4], [cx + 4.6, 47.6]], "#e6b41f", "rgba(255,230,140,0.75)", 0.7);
    fillRR(ctx, cx - 2.8, 35.2, 5.6, 2.0, 0.6, "#f4c83b");
    // orange ratchet strap
    fillRR(ctx, cx - 0.7, 24.0, 1.6, 23.4, 0.4, "#e27f1f");
    fillRR(ctx, cx - 1.5, 32.0, 4.2, 1.9, 0.4, "#333b42");
  }
  // Rear oversize marker board (red/white)
  fillRR(ctx, 7.2, 39.6, 7.4, 5.8, 1.0, "#f5f5ef", "#d63b2e", 1.2);
  ctx.fillStyle = "#d63b2e";
  for (let i = 0; i < 3; i++) ctx.fillRect(8.2 + i * 2.1, 40.3, 1.0, 4.4);
  drawChassis(ctx, 8, 101, 51.6);
  drawWheelsRow(ctx, [32, 40, 88.0]);
  drawTractorNose(ctx, 100.4, 37.0);
}

function drawTipper(ctx: Ctx2D): void {
  // Heavy aggregate tipper with ribbed steel trapezoid body & gravel crest mound.
  // Hydraulic front ram + chassis
  fillRR(ctx, 86.5, 40.0, 2.5, 11.2, 0.7, "#6e7a82");
  // Tipper body trapezoid
  const bodyGrad = ctx.createLinearGradient(0, 20, 0, 52);
  bodyGrad.addColorStop(0, "#6d6a62");
  bodyGrad.addColorStop(0.5, "#55524b");
  bodyGrad.addColorStop(1, "#3c3a35");
  poly(ctx, [[15, 27.0], [90, 23.2], [96, 42.2], [94, 50.5], [12, 50.5], [10, 41.0]], bodyGrad, "#b2b1a8", 0.8);
  // Welded side ribs
  ctx.strokeStyle = "rgba(190,192,186,0.42)";
  ctx.lineWidth = 1.2;
  for (const sx of [23, 37, 51, 65, 79]) {
    ctx.beginPath();
    ctx.moveTo(sx, 27.0 - (sx - 15) * 0.05);
    ctx.lineTo(sx - (sx - 50) * 0.08, 50.0);
    ctx.stroke();
  }
  // Top rail + gravel heap crest
  fillRR(ctx, 14.5, 26.2, 76.0, 2.4, 0.8, "#9b9a92");
  const gravel: [number, number][] = [
    [20, 27.0], [31, 21.2], [47, 18.6], [63, 19.8], [79, 22.7], [88, 25.8], [76, 25.6], [60, 23.1], [44, 22.8], [30, 25.0],
  ];
  const gg = ctx.createLinearGradient(0, 18, 0, 27);
  gg.addColorStop(0, "#b9b4a8");
  gg.addColorStop(1, "#77736a");
  poly(ctx, gravel, gg, "rgba(43,42,40,0.45)", 0.6);
  // Gravel specks
  ctx.fillStyle = "rgba(72,69,63,0.55)";
  for (const [gx, gy] of [[29, 24.2], [39, 21.7], [49, 20.6], [57, 21.0], [67, 21.9], [74, 23.4], [34, 22.8], [44, 24.0], [61, 23.8]]) {
    ctx.beginPath();
    ctx.arc(gx, gy, 0.7, 0, Math.PI * 2);
    ctx.fill();
  }
  // Tarp/hazard stripe & tailgate latch
  fillRR(ctx, 86, 36.8, 8.0, 11.0, 1.0, "rgba(24,27,30,0.45)");
  fillRR(ctx, 11.2, 46.2, 83, 2.2, 0.7, "#2f3438");
  // Mudguard & rear lamp bar
  fillRR(ctx, 10.0, 51.0, 88, 2.2, 0.8, "#242a2f");
  ctx.fillStyle = "#ff3b2e";
  ctx.fillRect(8.2, 51.6, 1.8, 1.3);
  ctx.fillStyle = "#ffb224";
  ctx.fillRect(10.2, 51.6, 1.2, 1.3);
  // Wheels repeated due heavy bogie
  drawWheelsRow(ctx, [30, 38.5, 47, 86.5], 56.2, 6.4);
  drawTractorNose(ctx, 100.4, 37.0);
}

function drawTank(ctx: Ctx2D): void {
  // ISO stainless tank trailer with rings, valve cabinet & hazard stripe.
  fillRR(ctx, 11, 19.0, 88, 8.0, 3.0, "#a9b5bc");
  // Stainless cylindrical tank body
  const lg = ctx.createLinearGradient(0, 18, 0, 46);
  lg.addColorStop(0, "#f3f7f9");
  lg.addColorStop(0.36, "#c5d1d7");
  lg.addColorStop(0.72, "#8f9da5");
  lg.addColorStop(1, "#637077");
  fillRR(ctx, 12.5, 17.2, 84.5, 28.6, 13.0, lg, "#eef4f6", 0.9);
  // Tank rings & longitudinal rails
  for (const rx of [23, 41, 59, 77]) {
    ctx.fillStyle = "rgba(63,76,84,0.55)";
    ctx.fillRect(rx, 17.6, 1.5, 27.8);
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    ctx.fillRect(rx + 1.5, 17.6, 0.8, 27.8);
  }
  // Hazard/warning stripe along side
  fillRR(ctx, 14, 36.4, 81, 2.3, 0.5, "#d4352d");
  fillRR(ctx, 14, 39.0, 81, 1.1, 0.4, "#e5b830");
  // Tank frame rails & rear ladder
  fillRR(ctx, 12, 46.0, 86, 2.8, 0.9, "#353d42");
  ctx.strokeStyle = "#aeb9bf";
  ctx.lineWidth = 0.8;
  for (const lx of [14.2, 16.2]) {
    ctx.beginPath();
    ctx.moveTo(lx, 21.0);
    ctx.lineTo(lx, 47.0);
    ctx.stroke();
  }
  for (let ly = 23.0; ly < 46; ly += 4.4) {
    ctx.beginPath();
    ctx.moveTo(14.2, ly);
    ctx.lineTo(16.2, ly);
    ctx.stroke();
  }
  drawChassis(ctx, 10, 101, 51.2);
  drawWheelsRow(ctx, [31, 39, 87.0]);
  drawTractorNose(ctx, 100.4, 37.0);
}

function drawKey(ctx: Ctx2D, key: CargoThumbKey): void {
  baseBackdrop(ctx);
  switch (key) {
    case "container": drawContainer(ctx); break;
    case "reefer": drawReefer(ctx); break;
    case "timber": drawTimber(ctx); break;
    case "wind_blade": drawWindBlade(ctx); break;
    case "tipper": drawTipper(ctx); break;
    case "tank": drawTank(ctx); break;
  }
}

/** Render (or return cached) 128x72 PNG data URL for a cargo prefab key. */
export function getCargoThumbnail(key: CargoThumbKey): string {
  const hit = CACHE.get(key);
  if (hit) return hit;
  if (typeof document === "undefined") return "";
  // Draw at 2x for crisp downsampled edges, export exactly 128x72.
  const ss = 2;
  const hi = document.createElement("canvas");
  hi.width = CARGO_THUMB_WIDTH * ss;
  hi.height = CARGO_THUMB_HEIGHT * ss;
  const hctx = hi.getContext("2d");
  if (!hctx) return "";
  hctx.imageSmoothingEnabled = true;
  hctx.imageSmoothingQuality = "high";
  hctx.scale(ss, ss);
  drawKey(hctx as Ctx2D, key);

  const out = document.createElement("canvas");
  out.width = CARGO_THUMB_WIDTH;
  out.height = CARGO_THUMB_HEIGHT;
  const octx = out.getContext("2d");
  if (!octx) return "";
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = "high";
  octx.drawImage(hi, 0, 0, CARGO_THUMB_WIDTH, CARGO_THUMB_HEIGHT);
  const url = out.toDataURL("image/png");
  CACHE.set(key, url);
  RENDER_COUNTS.set(key, (RENDER_COUNTS.get(key) ?? 0) + 1);
  return url;
}

/** Warm all required prefab thumbnails once at boot / first modal construction. */
export function warmCargoThumbnails(extraKeys: readonly CargoThumbKey[] = []): void {
  generationPasses++;
  const keys = [...REQUIRED_CARGO_THUMB_KEYS, ...extraKeys];
  for (const key of keys) {
    if (!CACHE.has(key)) getCargoThumbnail(key);
  }
}

/** Map a trailer variant + cargo text to the matching prefab thumbnail key. */
export function cargoThumbKeyFor(trailer: string, cargoZh = "", cargoEn = ""): CargoThumbKey {
  if (trailer === "container") return "container";
  if (trailer === "reefer") return "reefer";
  if (trailer === "tipper") return "tipper";
  if (trailer === "iso_tank") return "tank";
  const txt = `${cargoZh} ${cargoEn}`.toLowerCase();
  if (txt.includes("風機") || txt.includes("風塔") || txt.includes("葉片") || txt.includes("turbine") || txt.includes("blade") || txt.includes("wind tower")) {
    return "wind_blade";
  }
  if (txt.includes("平板") || txt.includes("原木") || txt.includes("timber") || txt.includes("lumber") || txt.includes("plank")) {
    return "timber";
  }
  return "timber";
}

/** Thumbnail markup as an inline SVG <image> (keeps legacy SVG icon selectors valid). */
export function cargoThumbInlineSvg(trailer: string, cargoZh = "", cargoEn = "", altLabel = "", large = false): string {
  const key = cargoThumbKeyFor(trailer, cargoZh, cargoEn);
  const url = getCargoThumbnail(key) || getCargoThumbnail(key);
  return `<svg class="${large ? "fmThumbSvgLarge" : "fmThumbSvg"}" viewBox="0 0 ${CARGO_THUMB_WIDTH} ${CARGO_THUMB_HEIGHT}" data-cargo-thumb="${key}" role="img" aria-label="${altLabel || key}"><image href="${url}" x="0" y="0" width="${CARGO_THUMB_WIDTH}" height="${CARGO_THUMB_HEIGHT}" preserveAspectRatio="xMidYMid slice"/></svg>`;
}

export interface CargoThumbCacheStats {
  readonly width: number;
  readonly height: number;
  readonly requiredKeys: readonly CargoThumbKey[];
  readonly cachedKeys: string[];
  readonly generationPasses: number;
  readonly renderCounts: Record<string, number>;
  readonly allCached: boolean;
  readonly byteLengths: Record<string, number>;
}

export function getCargoThumbCacheStats(): CargoThumbCacheStats {
  const renderCounts: Record<string, number> = {};
  const byteLengths: Record<string, number> = {};
  for (const k of REQUIRED_CARGO_THUMB_KEYS) {
    renderCounts[k] = RENDER_COUNTS.get(k) ?? 0;
    const url = CACHE.get(k);
    if (url) {
      const comma = url.indexOf(",");
      byteLengths[k] = comma >= 0 ? Math.floor(((url.length - comma - 1) * 3) / 4) : url.length;
    }
  }
  return {
    width: CARGO_THUMB_WIDTH,
    height: CARGO_THUMB_HEIGHT,
    requiredKeys: REQUIRED_CARGO_THUMB_KEYS,
    cachedKeys: Array.from(CACHE.keys()),
    generationPasses,
    renderCounts,
    allCached: REQUIRED_CARGO_THUMB_KEYS.every((k) => CACHE.has(k)),
    byteLengths,
  };
}
