import {
  Scene,
  Mesh,
  VertexData,
  DynamicTexture,
  Texture,
  PBRMaterial,
  StandardMaterial,
  Color3,
  Vector3,
  Matrix,
  Quaternion,
  Material,
} from "@babylonjs/core";
import { IS_LOW, IS_AA_MODE, USE_PBR } from "../quality";
import { attachM13FoliageWindToMaterial } from "../rendering/m13AaRuntime";
import { MaterialRegistry } from "../engine/materialRegistry";

export type FoliageSpeciesId = "banyan" | "acacia" | "betelPalm" | "palm" | "screwpine" | "bamboo";

export interface FoliageInstance {
  readonly species: FoliageSpeciesId;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly ry: number;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly tintR: number;
  readonly tintG: number;
  readonly tintB: number;
}

/** Dense roadside/hillside grass-tuft & undergrowth instance (Phase-5b).
 * Phase-5c adds `kind: "scrub"` (taro/fern/screwpine-blade roadside scrub
 * master, rendered in its own thin-instance pool with distance scale-fade). */
export interface GrassTuftInstance {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly ry: number;
  readonly s: number;
  readonly tintR: number;
  readonly tintG: number;
  readonly tintB: number;
  readonly kind?: "tuft" | "scrub";
}

const TAU = Math.PI * 2;

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// 1. Procedural 1024x1024 Alpha-Tested East Taiwan 5-Species Foliage + Bark Atlas
// ---------------------------------------------------------------------------
// UV regions (note DynamicTexture invertY=true: canvas y=0 -> v=1, canvas y=H -> v=0):
//   Canvas rect [x0..x1, y0..y1] maps to UV u=[x0/W..x1/W], v=[1-y1/H..1-y0/H]
interface UvBox {
  u0: number; v0: number; u1: number; v1: number;
}
function uvRect(x0: number, y0: number, x1: number, y1: number, W = 1024, H = 1024): UvBox {
  return {
    u0: x0 / W,
    u1: x1 / W,
    v0: 1 - y1 / H,
    v1: 1 - y0 / H,
  };
}

const UV_BANYAN    = uvRect(8, 8, 496, 444);
const UV_ACACIA    = uvRect(524, 8, 1016, 444);
const UV_PALM      = uvRect(8, 464, 500, 884);
const UV_SCREWPINE = uvRect(520, 464, 764, 884);
const UV_BAMBOO    = uvRect(780, 464, 1016, 884);
const UV_BARK_TREE = uvRect(8, 908, 336, 1016);
const UV_BARK_PALM = uvRect(352, 908, 672, 1016);
const UV_BARK_BAMB = uvRect(688, 908, 1016, 1016);

function paintLeaf(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  ang: number,
  fill: string,
  vein?: string,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(-rx, 0);
  ctx.quadraticCurveTo(0, -ry, rx, 0);
  ctx.quadraticCurveTo(0, ry, -rx, 0);
  ctx.closePath();
  ctx.fill();
  // Dark leaf-edge outline: kills bright alpha-mip fringes around cutout leaves
  ctx.strokeStyle = "rgba(8,22,8,0.55)";
  ctx.lineWidth = Math.max(1.0, ry * 0.22);
  ctx.stroke();
  if (vein) {
    ctx.strokeStyle = vein;
    ctx.lineWidth = Math.max(0.8, ry * 0.14);
    ctx.beginPath();
    ctx.moveTo(-rx * 0.85, 0);
    ctx.lineTo(rx * 0.78, 0);
    ctx.stroke();
  }
  ctx.restore();
}

function createFoliageAtlasMaterial(scene: Scene): Material {
  return MaterialRegistry.forScene(scene).getOrCreate(`eastTaiwanFoliageAtlas:${USE_PBR ? "pbr" : "std"}`, () => {
    const W = 1024;
    const H = 1024;
    const texS = 512;
    const tex = new DynamicTexture("foliageAtlasTex", { width: texS, height: texS }, scene, true);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, texS, texS);
    ctx.save();
    ctx.scale(texS / W, texS / H);
    const r = mulberry32(73319);

    // ---- Quadrant 1: Banyan (榕樹) dense glossy subtropical broadleaf cluster ----
    {
      const cx = 252, cy = 226;
      // Branching dark woody twigs inside the leaf cluster
      ctx.strokeStyle = "#3f3326";
      ctx.lineCap = "round";
      for (let b = 0; b < 9; b++) {
        const a = (b / 9) * TAU + (r() - 0.5) * 0.35;
        const len = 85 + r() * 95;
        ctx.lineWidth = 4 + r() * 4;
        ctx.beginPath();
        ctx.moveTo(cx, cy + 40);
        ctx.quadraticCurveTo(cx + Math.cos(a) * len * 0.5, cy + Math.sin(a) * len * 0.45, cx + Math.cos(a) * len, cy + Math.sin(a) * len);
        ctx.stroke();
      }
      // Deep shaded interior leaves
      const darkCols = ["#1c3a1f", "#204322", "#18331a", "#254925"];
      const midCols  = ["#2b592b", "#336630", "#2f612d", "#3a6e32", "#295428"];
      const hiCols   = ["#477d38", "#558c3e", "#4e843a", "#629744"];
      for (let pass = 0; pass < 3; pass++) {
        const count = pass === 0 ? 110 : pass === 1 ? 150 : 85;
        const palette = pass === 0 ? darkCols : pass === 1 ? midCols : hiCols;
        for (let i = 0; i < count; i++) {
          const rad = Math.pow(r(), pass === 2 ? 0.85 : 0.6) * (pass === 0 ? 155 : 198);
          const ang = r() * TAU;
          const lx = cx + Math.cos(ang) * rad * (0.95 + r() * 0.18);
          const ly = cy + Math.sin(ang) * rad * (0.85 + r() * 0.18) - (pass === 2 ? 22 : 0);
          if (lx < 28 || lx > 476 || ly < 26 || ly > 426) continue;
          const rx = 18 + r() * 15;
          const ry = 9 + r() * 7;
          const la = ang + (r() - 0.5) * 1.4;
          paintLeaf(ctx, lx, ly, rx, ry, la, palette[Math.floor(r() * palette.length)], pass > 0 ? "rgba(180,210,130,0.22)" : undefined);
        }
      }
    }

    // ---- Quadrant 2: Acacia / Formosan Koa (相思樹) airy feathery olive-jade sprays ----
    {
      const cx = 770, cy = 226;
      ctx.strokeStyle = "#483a2c";
      ctx.lineCap = "round";
      for (let b = 0; b < 11; b++) {
        const a = (b / 11) * TAU + (r() - 0.5) * 0.3;
        const len = 95 + r() * 105;
        ctx.lineWidth = 3 + r() * 3;
        ctx.beginPath();
        ctx.moveTo(cx, cy + 50);
        ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
        ctx.stroke();
      }
      const cols = ["#264b28", "#315d2f", "#3d6b34", "#4b7939", "#5b8940", "#396432"];
      for (let i = 0; i < 340; i++) {
        const rad = Math.pow(r(), 0.62) * 204;
        const ang = r() * TAU;
        const lx = cx + Math.cos(ang) * rad;
        const ly = cy + Math.sin(ang) * rad * 0.90;
        if (lx < 540 || lx > 1004 || ly < 24 || ly > 428) continue;
        // Narrow sickle-like acacia phyllode leaflets
        const rx = 20 + r() * 16;
        const ry = 4.2 + r() * 3.0;
        const la = ang + (r() - 0.5) * 1.1;
        paintLeaf(ctx, lx, ly, rx, ry, la, cols[Math.floor(r() * cols.length)]);
      }
    }

    // ---- Quadrant 3 (Left): Betel-Nut Palm Frond (檳榔樹羽狀葉) ----
    {
      // Central arching rachis from bottom-center (254, 868) to top-center (254, 482)
      const bx = 254, yBot = 868, yTop = 486;
      ctx.strokeStyle = "#5b7634";
      ctx.lineWidth = 7;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(bx, yBot);
      ctx.lineTo(bx, yTop);
      ctx.stroke();

      const frondCols = ["#26512a", "#2f6229", "#386e2e", "#21451f", "#467a34"];
      const pairs = 34;
      for (let i = 0; i < pairs; i++) {
        const t = i / (pairs - 1);
        const py = yBot - 22 - t * (yBot - yTop - 32);
        const span = Math.sin(Math.pow(t, 0.72) * Math.PI) * 205 + 24;
        for (const side of [-1, 1]) {
          const droop = 0.25 + t * 0.45 + (r() - 0.5) * 0.14;
          const ex = bx + side * span;
          const ey = py - span * 0.28 + side * 0;
          ctx.strokeStyle = frondCols[Math.floor(r() * frondCols.length)];
          ctx.lineWidth = 8.2 - t * 2.6;
          ctx.beginPath();
          ctx.moveTo(bx, py);
          ctx.quadraticCurveTo(bx + side * span * 0.55, py - span * 0.34, ex, ey + span * droop * 0.28);
          ctx.stroke();
          // Feathered leaflet ticks along each frond (Phase-5c: breaks the
          // hard alpha-test strokes into feathery palmlets that survive
          // alpha-to-coverage/mip filtering instead of spiky sticks)
          ctx.strokeStyle = frondCols[Math.floor(r() * frondCols.length)];
          ctx.lineWidth = 1.8;
          for (let lf = 0; lf < 6; lf++) {
            const lt = 0.18 + (lf / 7) * 0.72;
            const lx2 = bx + side * span * lt;
            const ly2 = py - span * 0.34 * Math.sin(lt * Math.PI * 0.5) + span * droop * 0.28 * lt * lt;
            const llen = 16 + span * 0.13 * (1 - lt * 0.5);
            ctx.beginPath();
            ctx.moveTo(lx2, ly2);
            ctx.lineTo(lx2 + side * llen * 0.35, ly2 + llen * 0.55);
            ctx.stroke();
          }
          // Fine leaflet sheen edge
          ctx.strokeStyle = "rgba(104,146,66,0.4)";
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          ctx.moveTo(bx + side * 6, py - 1);
          ctx.quadraticCurveTo(bx + side * span * 0.55, py - span * 0.36, ex * 0.96 + bx * 0.04, ey + span * droop * 0.22);
          ctx.stroke();
        }
      }
    }

    // ---- Quadrant 3 (Mid-Right): Coastal Screwpine (林投) radiating sword-leaf rosette ----
    {
      const cx = 642, cy = 775;
      const bladeCols = ["#2e5a2b", "#3b6b31", "#4a7d39", "#244c25", "#5a8a41"];
      for (let i = 0; i < 42; i++) {
        const spread = (i / 41 - 0.5) * Math.PI * 1.12 + (r() - 0.5) * 0.08;
        const len = 125 + r() * 145;
        const tipX = cx + Math.sin(spread) * len;
        const tipY = cy - Math.cos(spread) * len;
        const ctrlX = cx + Math.sin(spread) * len * 0.55;
        const ctrlY = cy - Math.cos(spread) * len * 0.75;
        const w = 7 + r() * 5;
        ctx.fillStyle = bladeCols[Math.floor(r() * bladeCols.length)];
        ctx.beginPath();
        ctx.moveTo(cx - w * 0.5, cy);
        ctx.quadraticCurveTo(ctrlX - w * 0.35, ctrlY, tipX, tipY);
        ctx.quadraticCurveTo(ctrlX + w * 0.35, ctrlY, cx + w * 0.5, cy);
        ctx.closePath();
        ctx.fill();
      }
    }

    // ---- Quadrant 3 (Far-Right): Bamboo Leaves + Miscanthus Grass Plumes (桂竹 / 五節芒) ----
    {
      const cx = 898, yBase = 870;
      const stemCols = ["#4a6d2d", "#5c7d36", "#3b5d27"];
      const leafCols = ["#386a2f", "#487c35", "#5b8e3e", "#2d5928"];
      // Arched bamboo stalks & grass blades
      for (let s = 0; s < 16; s++) {
        const lean = (r() - 0.5) * 165;
        const topX = cx + lean;
        const topY = 488 + r() * 160;
        ctx.strokeStyle = stemCols[s % stemCols.length];
        ctx.lineWidth = 2.6 + r() * 2.2;
        ctx.beginPath();
        ctx.moveTo(cx + (r() - 0.5) * 45, yBase);
        ctx.quadraticCurveTo(cx + lean * 0.4, (yBase + topY) * 0.52, topX, topY);
        ctx.stroke();

        // Drooping lance-shaped bamboo leaves along upper stalk
        for (let k = 0; k < 14; k++) {
          const t = 0.25 + r() * 0.75;
          const px = cx + lean * t + (r() - 0.5) * 20;
          const py = yBase * (1 - t) + topY * t;
          const a = (r() - 0.5) * 2.2 + (lean > 0 ? 0.45 : -0.45);
          paintLeaf(ctx, px, py, 16 + r() * 16, 3.0 + r() * 2.2, a, leafCols[Math.floor(r() * leafCols.length)]);
        }
        // Subtle feathery beige-silver Taiwanese miscanthus plumes (芒花) on select tips
        if (s % 4 === 0) {
          for (let p = 0; p < 12; p++) {
            const pa = -Math.PI * 0.5 + (r() - 0.5) * 0.95;
            const pl = 14 + r() * 24;
            ctx.strokeStyle = r() > 0.45 ? "rgba(178,172,148,0.5)" : "rgba(152,149,128,0.46)";
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            ctx.moveTo(topX, topY);
            ctx.lineTo(topX + Math.cos(pa) * pl, topY + Math.sin(pa) * pl);
            ctx.stroke();
          }
        }
      }
    }

    // ---- Bottom Opaque Bark Strip (y = 900..1024, alpha = 255) ----
    // 1) Banyan / Acacia gnarly mossy grey-brown bark
    ctx.fillStyle = "#4d4236";
    ctx.fillRect(0, 900, 344, 124);
    for (let i = 0; i < 480; i++) {
      const bx = r() * 344;
      const by = 900 + r() * 124;
      ctx.fillStyle = r() > 0.72 ? "rgba(54,78,42,0.42)" : r() > 0.35 ? "rgba(32,26,20,0.45)" : "rgba(116,104,88,0.34)";
      ctx.fillRect(bx, by, 2 + r() * 4, 10 + r() * 26);
    }
    // 2) Betel-Nut Palm ringed pale grey-tan trunk
    ctx.fillStyle = "#8a8272";
    ctx.fillRect(344, 900, 336, 124);
    for (let ry = 906; ry < 1024; ry += 10) {
      ctx.fillStyle = "rgba(58,52,44,0.52)";
      ctx.fillRect(344, ry, 336, 2.5);
      ctx.fillStyle = "rgba(185,178,162,0.28)";
      ctx.fillRect(344, ry + 3, 336, 2);
    }
    // 3) Bamboo culm / screwpine bark
    ctx.fillStyle = "#5c7538";
    ctx.fillRect(680, 900, 344, 124);
    for (let ry = 910; ry < 1024; ry += 22) {
      ctx.fillStyle = "rgba(38,52,24,0.65)";
      ctx.fillRect(680, ry, 344, 3);
      ctx.fillStyle = "rgba(176,198,118,0.4)";
      ctx.fillRect(680, ry + 3, 344, 2);
    }

    ctx.restore();
    tex.hasAlpha = true;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.anisotropicFilteringLevel = IS_LOW ? 2 : 8;
    tex.update();

    if (USE_PBR) {
      const mat = new PBRMaterial("eastTaiwanFoliagePbrMat", scene);
      mat.albedoTexture = tex;
      mat.useAlphaFromAlbedoTexture = true;
      mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
      mat.alphaCutOff = 0.55; // thinner at mip distance: feathery, not solid discs
      // Alpha-to-coverage style edge smoothing where the engine supports it
      (mat as unknown as { alphaToCoverage?: boolean }).alphaToCoverage = true;
      mat.backFaceCulling = false;
      mat.metallic = 0.0;
      mat.roughness = 0.88;
      mat.specularIntensity = 0.14;
      mat.environmentIntensity = 0.56;
      mat.emissiveColor = new Color3(0.042, 0.078, 0.035); // prevent #050a04 black crush (luma >= 0.06)
      mat.maxSimultaneousLights = 6;
      if (IS_AA_MODE) attachM13FoliageWindToMaterial(scene, mat, { windScale: 1.0 });
      return mat;
    }

    const mat = new StandardMaterial("eastTaiwanFoliageStdMat", scene);
    mat.diffuseTexture = tex;
    mat.useAlphaFromDiffuseTexture = true;
    mat.alphaCutOff = 0.42;
    mat.backFaceCulling = false;
    mat.emissiveColor = new Color3(0.042, 0.078, 0.035);
    mat.specularColor = new Color3(0.06, 0.08, 0.05);
    mat.maxSimultaneousLights = 6;
    if (IS_AA_MODE) attachM13FoliageWindToMaterial(scene, mat, { windScale: 1.0 });
    return mat;
  });
}

// ---------------------------------------------------------------------------
// 2. Distant LOD2 Full-Tree Silhouette Billboard Atlas (512x512, 2x2 species)
// ---------------------------------------------------------------------------
function createDistantBillboardMaterial(scene: Scene): Material {
  return MaterialRegistry.forScene(scene).getOrCreate(`eastTaiwanFoliageBillboard:${USE_PBR ? "pbr" : "std"}`, () => {
    const S = 512;
    const texS = 256;
    const tex = new DynamicTexture("foliageBillboardTex", { width: texS, height: texS }, scene, true);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, texS, texS);
    ctx.save();
    ctx.scale(texS / S, texS / S);
    const r = mulberry32(91823);

    const drawBroadTree = (ox: number, oy: number, cols: string[], wide: number) => {
      // Trunk
      ctx.fillStyle = "#473b2f";
      ctx.fillRect(ox + 118, oy + 160, 20, 88);
      ctx.beginPath();
      ctx.moveTo(ox + 128, oy + 170); ctx.lineTo(ox + 95, oy + 125); ctx.lineTo(ox + 107, oy + 125); ctx.lineTo(ox + 132, oy + 170);
      ctx.moveTo(ox + 128, oy + 170); ctx.lineTo(ox + 164, oy + 128); ctx.lineTo(ox + 152, oy + 128); ctx.lineTo(ox + 124, oy + 170);
      ctx.fill();
      // Ragged organic overlapping foliage clumps
      for (let i = 0; i < 85; i++) {
        const a = r() * TAU;
        const rad = Math.pow(r(), 0.58) * wide;
        const px = ox + 128 + Math.cos(a) * rad;
        const py = oy + 112 + Math.sin(a) * rad * 0.78;
        if (px < ox + 12 || px > ox + 244 || py < oy + 12 || py > oy + 225) continue;
        const rx = 13 + r() * 16;
        const ry = 9 + r() * 11;
        const topBias = Math.max(0, Math.min(cols.length - 1, Math.floor(((oy + 190 - py) / 170) * cols.length + (r() - 0.5) * 1.2)));
        paintLeaf(ctx, px, py, rx, ry, r() * TAU, cols[topBias]);
      }
    };

    // Cell (0,0): Wide Banyan silhouette
    drawBroadTree(0, 0, ["#18341c", "#214626", "#2c5729", "#3d6c31"], 102);
    // Cell (1,0): Taller airy Acacia silhouette
    drawBroadTree(256, 0, ["#1d3d20", "#294f29", "#37612e", "#487336"], 92);
    // Cell (0,1): Tall Betel-Nut Palm silhouette
    {
      const ox = 0, oy = 256;
      ctx.fillStyle = "#7c7465";
      ctx.fillRect(ox + 123, oy + 76, 10, 174);
      ctx.fillStyle = "#486b32";
      ctx.fillRect(ox + 121, oy + 62, 14, 20);
      const pCols = ["#285324", "#376a2d", "#487f36"];
      for (let f = 0; f < 10; f++) {
        const a = -Math.PI * 0.88 + (f / 9) * Math.PI * 1.76;
        const len = 58 + r() * 34;
        ctx.strokeStyle = pCols[f % pCols.length];
        ctx.lineWidth = 10;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(ox + 128, oy + 68);
        ctx.quadraticCurveTo(ox + 128 + Math.cos(a) * len * 0.6, oy + 52 + Math.sin(a) * len * 0.4, ox + 128 + Math.cos(a) * len, oy + 76 + Math.sin(a) * len * 0.8);
        ctx.stroke();
      }
    }
    // Cell (1,1): Dense subtropical hillside thicket / bamboo clump
    drawBroadTree(256, 256, ["#19361b", "#244a24", "#33602c", "#487636"], 108);

    ctx.restore();
    tex.hasAlpha = true;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.anisotropicFilteringLevel = 4;
    tex.update();

    if (USE_PBR) {
      const mat = new PBRMaterial("eastTaiwanBillboardPbrMat", scene);
      mat.albedoTexture = tex;
      mat.useAlphaFromAlbedoTexture = true;
      mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
      mat.alphaCutOff = 0.48;
      (mat as unknown as { alphaToCoverage?: boolean }).alphaToCoverage = true;
      mat.backFaceCulling = false;
      mat.metallic = 0.0;
      mat.roughness = 0.84;
      mat.albedoColor = new Color3(0.78, 0.86, 0.72); // keep rich forest-green chroma on shaded ridges
      mat.emissiveColor = new Color3(0.045, 0.082, 0.038); // warm hemispheric sky-ground bounce
      mat.environmentIntensity = 0.35;
      mat.fogEnabled = true; // harmonize distant canopy crowns with aerial-perspective mist
      return mat;
    }
    const mat = new StandardMaterial("eastTaiwanBillboardStdMat", scene);
    mat.diffuseTexture = tex;
    mat.useAlphaFromDiffuseTexture = true;
    mat.diffuseColor = new Color3(0.78, 0.86, 0.72);
    mat.emissiveColor = new Color3(0.045, 0.082, 0.038);
    mat.fogEnabled = true;
    mat.alphaCutOff = 0.40;
    mat.backFaceCulling = false;
    mat.specularColor = new Color3(0.04, 0.05, 0.04);
    return mat;
  });
}

// ---------------------------------------------------------------------------
// 3. Organic Geometry Builder (Branching Trunks + Spherical-Normal Foliage Cards)
// ---------------------------------------------------------------------------
class FoliageGeoBuilder {
  pos: number[] = [];
  norm: number[] = [];
  uv: number[] = [];
  idx: number[] = [];

  /** Add a tapered hexagonal trunk/branch segment from p0 to p1 with bark UVs. */
  addBranch(
    p0: Vector3,
    p1: Vector3,
    r0: number,
    r1: number,
    barkUv: UvBox,
    sides = 6,
  ): void {
    const dir = p1.subtract(p0);
    const len = dir.length();
    if (len < 0.01) return;
    dir.scaleInPlace(1 / len);

    const upRef = Math.abs(dir.y) > 0.92 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
    const tangent = Vector3.Cross(upRef, dir).normalize();
    const bitangent = Vector3.Cross(dir, tangent).normalize();

    const base = this.pos.length / 3;
    for (let ring = 0; ring <= 1; ring++) {
      const c = ring === 0 ? p0 : p1;
      const rad = ring === 0 ? r0 : r1;
      const v = ring === 0 ? barkUv.v0 : barkUv.v1;
      for (let s = 0; s <= sides; s++) {
        const a = (s / sides) * TAU;
        const ca = Math.cos(a), sa = Math.sin(a);
        const nx = tangent.x * ca + bitangent.x * sa;
        const ny = tangent.y * ca + bitangent.y * sa;
        const nz = tangent.z * ca + bitangent.z * sa;
        this.pos.push(c.x + nx * rad, c.y + ny * rad, c.z + nz * rad);
        this.norm.push(nx, ny, nz);
        const u = barkUv.u0 + (s / sides) * (barkUv.u1 - barkUv.u0);
        this.uv.push(u, v);
      }
    }
    const stride = sides + 1;
    for (let s = 0; s < sides; s++) {
      const a0 = base + s;
      const a1 = base + s + 1;
      const b0 = base + stride + s;
      const b1 = base + stride + s + 1;
      this.idx.push(a0, b0, b1, a0, b1, a1);
    }
  }

  /**
   * Add an alpha-tested foliage card quad centered at `center` with spherical outward vertex normals
   * around `crownCenter` (eliminates harsh flat-card lighting seams and creates soft volumetric canopy shading!).
   */
  addFoliageCard(
    center: Vector3,
    right: Vector3,
    up: Vector3,
    halfW: number,
    halfH: number,
    uvBox: UvBox,
    crownCenter: Vector3,
  ): void {
    const base = this.pos.length / 3;
    const corners: [number, number, number, number][] = [
      [-1, -1, uvBox.u0, uvBox.v0],
      [ 1, -1, uvBox.u1, uvBox.v0],
      [ 1,  1, uvBox.u1, uvBox.v1],
      [-1,  1, uvBox.u0, uvBox.v1],
    ];
    for (const [sx, sy, u, v] of corners) {
      const px = center.x + right.x * (sx * halfW) + up.x * (sy * halfH);
      const py = center.y + right.y * (sx * halfW) + up.y * (sy * halfH);
      const pz = center.z + right.z * (sx * halfW) + up.z * (sy * halfH);
      this.pos.push(px, py, pz);

      // Radial canopy normal biased softly upward so hillside crowns receive warm sky bounce
      let nx = (px - crownCenter.x) * 0.95;
      let ny = (py - crownCenter.y) + 1.05;
      let nz = (pz - crownCenter.z) * 0.95;
      const nl = Math.hypot(nx, ny, nz) || 1;
      this.norm.push(nx / nl, ny / nl, nz / nl);
      this.uv.push(u, v);
    }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** Add a gently arched 2-segment palm/screwpine frond card radiating from `origin`. */
  addArchedFrond(
    origin: Vector3,
    azimuth: number,
    length: number,
    width: number,
    liftY: number,
    droopY: number,
    uvBox: UvBox,
    crownCenter: Vector3,
  ): void {
    const fx = Math.sin(azimuth), fz = Math.cos(azimuth);
    const rx = Math.cos(azimuth), rz = -Math.sin(azimuth);
    const p0 = origin;
    const p1 = new Vector3(origin.x + fx * length * 0.52, origin.y + liftY, origin.z + fz * length * 0.52);
    const p2 = new Vector3(origin.x + fx * length, origin.y + liftY - droopY, origin.z + fz * length);

    const pts = [p0, p1, p2];
    const vVals = [uvBox.v0, (uvBox.v0 + uvBox.v1) * 0.5, uvBox.v1];
    const wScales = [0.65, 1.0, 0.72];

    const base = this.pos.length / 3;
    for (let k = 0; k < 3; k++) {
      const p = pts[k];
      const hw = width * 0.5 * wScales[k];
      for (let side = -1; side <= 1; side += 2) {
        const px = p.x + rx * side * hw;
        const py = p.y - Math.abs(side) * 0.08 * wScales[k];
        const pz = p.z + rz * side * hw;
        this.pos.push(px, py, pz);

        let nx = (px - crownCenter.x) * 0.45;
        let ny = 1.0;
        let nz = (pz - crownCenter.z) * 0.45;
        const nl = Math.hypot(nx, ny, nz) || 1;
        this.norm.push(nx / nl, ny / nl, nz / nl);
        this.uv.push(side < 0 ? uvBox.u0 : uvBox.u1, vVals[k]);
      }
    }
    this.idx.push(base, base + 1, base + 3, base, base + 3, base + 2);
    this.idx.push(base + 2, base + 3, base + 5, base + 2, base + 5, base + 4);
  }

  /**
   * Phase 9: multi-segment curved-frond alpha-cutout card radiating from `origin`
   * (4 segments = 8 tris per frond). Arc lifts then droops organically like a real
   * betel-nut / coconut palm frond, with feathered width profile.
   */
  addCurvedFrond(
    origin: Vector3,
    azimuth: number,
    length: number,
    width: number,
    liftY: number,
    droopY: number,
    uvBox: UvBox,
    crownCenter: Vector3,
    segments = 4,
  ): void {
    const fx = Math.sin(azimuth), fz = Math.cos(azimuth);
    const rx = Math.cos(azimuth), rz = -Math.sin(azimuth);
    const stations = segments + 1;
    const widthProfile = [0.28, 0.66, 0.95, 0.86, 0.44];
    const base = this.pos.length / 3;
    for (let k = 0; k < stations; k++) {
      const t = k / segments;
      const dist = length * t;
      const y = origin.y + liftY * Math.sin(t * Math.PI * 0.82) - droopY * t * t;
      const px = origin.x + fx * dist;
      const pz = origin.z + fz * dist;
      const prof = widthProfile[Math.min(widthProfile.length - 1, k)];
      const hw = width * 0.5 * prof;
      const vv = uvBox.v0 + (uvBox.v1 - uvBox.v0) * t;
      for (let side = -1; side <= 1; side += 2) {
        const ex = px + rx * side * hw;
        const ey = y - Math.abs(side) * hw * 0.16;
        const ez = pz + rz * side * hw;
        this.pos.push(ex, ey, ez);
        let nx = (ex - crownCenter.x) * 0.38 + fx * 0.22;
        let ny = 1.0;
        let nz = (ez - crownCenter.z) * 0.38 + fz * 0.22;
        const nl = Math.hypot(nx, ny, nz) || 1;
        this.norm.push(nx / nl, ny / nl, nz / nl);
        this.uv.push(side < 0 ? uvBox.u0 : uvBox.u1, vv);
      }
    }
    for (let k = 0; k < segments; k++) {
      const a = base + k * 2;
      this.idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
      // double-sided card winding (alpha-cutout material is double-sided anyway)
    }
  }

  toMesh(scene: Scene, name: string, material: Material, receiveShadows = true): Mesh {
    const mesh = new Mesh(name, scene);
    const vd = new VertexData();
    vd.positions = this.pos;
    vd.normals = this.norm;
    vd.uvs = this.uv;
    vd.indices = this.idx;
    vd.applyToMesh(mesh, false);
    mesh.material = material;
    mesh.isPickable = false;
    mesh.receiveShadows = receiveShadows;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.setEnabled(false);
    return mesh;
  }
}

function addCardCluster(
  b: FoliageGeoBuilder,
  center: Vector3,
  radius: number,
  uvBox: UvBox,
  crownCenter: Vector3,
  planes = 3,
  seed = 1,
) {
  const r = mulberry32(seed);
  for (let i = 0; i < planes; i++) {
    const yaw = (i / planes) * Math.PI + (r() - 0.5) * 0.35;
    const tilt = (r() - 0.5) * 0.48;
    const right = new Vector3(Math.cos(yaw), Math.sin(tilt) * 0.35, -Math.sin(yaw)).normalize();
    const fwd = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const up = Vector3.Cross(fwd, right).normalize();
    const w = radius * (0.92 + r() * 0.25);
    const h = radius * (0.76 + r() * 0.26);
    b.addFoliageCard(center, right, up, w, h, uvBox, crownCenter);
  }
  // Horizontal umbrella cap card so overhead/chase views show dense continuous canopy!
  const capAngle = r() * TAU;
  const rCap = new Vector3(Math.cos(capAngle), 0.14, Math.sin(capAngle)).normalize();
  const uCap = new Vector3(-Math.sin(capAngle), 0.12, Math.cos(capAngle)).normalize();
  b.addFoliageCard(center.add(new Vector3(0, radius * 0.14, 0)), rCap, uCap, radius * 0.96, radius * 0.92, uvBox, crownCenter);
}

/** Species 1: Taiwanese Banyan (榕樹) — wide buttressed trunk, spreading branches, dense layered canopy. */
function buildBanyanMesh(scene: Scene, mat: Material, lod: 0 | 1): Mesh {
  const b = new FoliageGeoBuilder();
  const sides = lod === 0 ? 6 : 4;
  const pBase = new Vector3(0, -0.35, 0);
  const pFork = new Vector3(0.08, 2.45, -0.05);
  b.addBranch(pBase, pFork, 0.58, 0.34, UV_BARK_TREE, sides);

  // Aerial root buttresses on LOD0
  if (lod === 0) {
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * TAU + 0.4;
      b.addBranch(
        new Vector3(Math.cos(a) * 0.65, -0.3, Math.sin(a) * 0.65),
        new Vector3(Math.cos(a) * 0.18, 1.85, Math.sin(a) * 0.18),
        0.16, 0.08, UV_BARK_TREE, 4,
      );
    }
  }

  const branchTips = [
    new Vector3(-1.95, 4.4, 0.85),
    new Vector3(2.05, 4.6, -0.75),
    new Vector3(0.35, 4.9, 1.85),
    new Vector3(-0.65, 4.5, -1.85),
    new Vector3(0.10, 5.75, 0.10),
  ];
  for (let i = 0; i < branchTips.length; i++) {
    if (lod === 1 && i === 3) continue;
    b.addBranch(pFork, branchTips[i], 0.24, 0.10, UV_BARK_TREE, sides);
  }

  const crownCenter = new Vector3(0, 4.8, 0);
  if (lod === 0) {
    addCardCluster(b, new Vector3(0.0, 5.65, 0.0), 2.55, UV_BANYAN, crownCenter, 3, 101);
    addCardCluster(b, new Vector3(-1.95, 4.55, 0.90), 2.15, UV_BANYAN, crownCenter, 3, 102);
    addCardCluster(b, new Vector3(2.05, 4.70, -0.80), 2.15, UV_BANYAN, crownCenter, 3, 103);
    addCardCluster(b, new Vector3(0.45, 4.85, 1.90), 2.00, UV_BANYAN, crownCenter, 2, 104);
    addCardCluster(b, new Vector3(-0.70, 4.50, -1.85), 2.05, UV_BANYAN, crownCenter, 2, 105);
  } else {
    addCardCluster(b, new Vector3(0.0, 5.15, 0.0), 3.35, UV_BANYAN, crownCenter, 3, 106);
  }
  return b.toMesh(scene, lod === 0 ? "foliageLod0_banyan" : "foliageLod1_banyan", mat, lod === 0);
}

/** Species 2: Acacia / Formosan Koa (相思樹) — slender crooked branching trunk, airy subtropical dome. */
function buildAcaciaMesh(scene: Scene, mat: Material, lod: 0 | 1): Mesh {
  const b = new FoliageGeoBuilder();
  const sides = lod === 0 ? 5 : 4;
  const p0 = new Vector3(0, -0.35, 0);
  const p1 = new Vector3(0.22, 2.8, 0.10);
  const p2 = new Vector3(-0.15, 5.1, -0.12);
  b.addBranch(p0, p1, 0.34, 0.23, UV_BARK_TREE, sides);
  b.addBranch(p1, p2, 0.22, 0.13, UV_BARK_TREE, sides);
  b.addBranch(p1, new Vector3(1.55, 5.0, 0.95), 0.16, 0.08, UV_BARK_TREE, 4);
  b.addBranch(p1, new Vector3(-1.45, 5.2, -0.85), 0.15, 0.08, UV_BARK_TREE, 4);

  const crownCenter = new Vector3(0, 5.7, 0);
  if (lod === 0) {
    addCardCluster(b, new Vector3(-0.1, 6.25, -0.1), 2.35, UV_ACACIA, crownCenter, 3, 201);
    addCardCluster(b, new Vector3(1.6, 5.25, 0.95), 1.95, UV_ACACIA, crownCenter, 2, 202);
    addCardCluster(b, new Vector3(-1.5, 5.45, -0.85), 1.95, UV_ACACIA, crownCenter, 2, 203);
    addCardCluster(b, new Vector3(0.3, 5.65, -1.35), 1.75, UV_ACACIA, crownCenter, 2, 204);
  } else {
    addCardCluster(b, new Vector3(0.0, 5.75, 0.0), 3.05, UV_ACACIA, crownCenter, 3, 205);
  }
  return b.toMesh(scene, lod === 0 ? "foliageLod0_acacia" : "foliageLod1_acacia", mat, lod === 0);
}

/** Species 3: Taiwanese Betel-Nut Palm (檳榔樹) — tall slender ringed trunk + 12 curved-frond alpha-cutout cards (~144 tris LOD0). */
function buildBetelPalmMesh(scene: Scene, mat: Material, lod: 0 | 1): Mesh {
  const b = new FoliageGeoBuilder();
  const sides = lod === 0 ? 6 : 4;
  // Tall slender gently curving 9.6 m ringed palm trunk (3 ringed segments)
  const segs = [
    new Vector3(0, -0.35, 0),
    new Vector3(0.14, 3.1, 0.04),
    new Vector3(0.34, 6.4, 0.08),
    new Vector3(0.48, 9.2, 0.10),
  ];
  const rads = [0.22, 0.16, 0.13, 0.11];
  for (let i = 0; i < segs.length - 1; i++) {
    b.addBranch(segs[i], segs[i + 1], rads[i], rads[i + 1], UV_BARK_PALM, sides);
  }
  // Pale green crownshaft collar under the frond crown
  const crownTop = new Vector3(0.50, 10.05, 0.10);
  b.addBranch(segs[3], crownTop, 0.15, 0.12, UV_BARK_BAMB, sides);

  const crownCenter = new Vector3(0.50, 10.35, 0.10);
  const fronds = lod === 0 ? 12 : 6;
  for (let f = 0; f < fronds; f++) {
    const az = (f / fronds) * TAU + (f % 2) * 0.21;
    const upper = f % 2 === 0;
    if (lod === 0) {
      b.addCurvedFrond(
        crownTop,
        az,
        upper ? 2.75 : 3.35,
        upper ? 1.28 : 1.48,
        upper ? 0.98 : 0.46,
        upper ? 0.82 : 1.46,
        UV_PALM,
        crownCenter,
        4,
      );
    } else {
      b.addArchedFrond(
        crownTop,
        az,
        upper ? 2.75 : 3.35,
        upper ? 1.28 : 1.48,
        upper ? 0.90 : 0.42,
        upper ? 0.78 : 1.32,
        UV_PALM,
        crownCenter,
      );
    }
  }
  return b.toMesh(scene, lod === 0 ? "foliageLod0_betelPalm" : "foliageLod1_betelPalm", mat, lod === 0);
}

/** Species 3b: Taiwanese Tropical Palm (椰子/大王椰子) — thicker ringed trunk + curved-frond crown (~132 tris LOD0). */
function buildPalmMesh(scene: Scene, mat: Material, lod: 0 | 1): Mesh {
  const b = new FoliageGeoBuilder();
  const sides = lod === 0 ? 6 : 4;
  const segs = [
    new Vector3(0, -0.35, 0),
    new Vector3(0.08, 2.6, 0.02),
    new Vector3(0.22, 5.3, 0.05),
    new Vector3(0.34, 7.8, 0.08),
  ];
  const rads = [0.36, 0.29, 0.25, 0.24];
  for (let i = 0; i < segs.length - 1; i++) {
    b.addBranch(segs[i], segs[i + 1], rads[i], rads[i + 1], UV_BARK_PALM, sides);
  }
  const crownTop = new Vector3(0.36, 8.35, 0.08);
  b.addBranch(segs[3], crownTop, 0.28, 0.22, UV_BARK_BAMB, sides);
  const crownCenter = new Vector3(0.36, 8.75, 0.08);
  const fronds = lod === 0 ? 11 : 5;
  for (let f = 0; f < fronds; f++) {
    const az = (f / fronds) * TAU + (f % 2) * 0.27;
    const outer = f % 3 !== 0;
    if (lod === 0) {
      b.addCurvedFrond(
        crownTop,
        az,
        outer ? 3.85 : 3.15,
        outer ? 1.52 : 1.32,
        outer ? 0.72 : 1.12,
        outer ? 1.82 : 0.92,
        UV_PALM,
        crownCenter,
        4,
      );
    } else {
      b.addArchedFrond(
        crownTop,
        az,
        outer ? 3.85 : 3.15,
        outer ? 1.52 : 1.32,
        outer ? 0.68 : 1.05,
        outer ? 1.72 : 0.88,
        UV_PALM,
        crownCenter,
      );
    }
  }
  return b.toMesh(scene, lod === 0 ? "foliageLod0_palm" : "foliageLod1_palm", mat, lod === 0);
}

/** Species 4: Coastal Screwpine (林投) — gnarled stilt-rooted shrub with spiky radiating sword-leaf rosettes. */
function buildScrewpineMesh(scene: Scene, mat: Material, lod: 0 | 1): Mesh {
  const b = new FoliageGeoBuilder();
  const base0 = new Vector3(0, -0.25, 0);
  const stems = [
    new Vector3(-0.75, 1.55, 0.45),
    new Vector3(0.82, 1.75, -0.35),
    new Vector3(0.12, 2.05, 0.65),
  ];
  for (const tip of stems) {
    b.addBranch(base0, tip, 0.16, 0.10, UV_BARK_PALM, 4);
  }
  const crownCenter = new Vector3(0, 1.9, 0);
  const clusters = lod === 0 ? stems : [stems[0], stems[1]];
  for (let i = 0; i < clusters.length; i++) {
    addCardCluster(b, clusters[i].add(new Vector3(0, 0.45, 0)), lod === 0 ? 1.45 : 1.85, UV_SCREWPINE, crownCenter, lod === 0 ? 3 : 2, 401 + i);
  }
  return b.toMesh(scene, lod === 0 ? "foliageLod0_screwpine" : "foliageLod1_screwpine", mat, lod === 0);
}

/** Species 5: Roadside Bamboo & Miscanthus Clump (桂竹 / 五節芒) — dense arching culms & grass plumes. */
function buildBambooClumpMesh(scene: Scene, mat: Material, lod: 0 | 1): Mesh {
  const b = new FoliageGeoBuilder();
  const culms = lod === 0 ? 6 : 3;
  const crownCenter = new Vector3(0, 3.2, 0);
  for (let i = 0; i < culms; i++) {
    const a = (i / culms) * TAU + 0.3;
    const ox = Math.cos(a) * 0.42;
    const oz = Math.sin(a) * 0.42;
    const h = 3.8 + (i % 3) * 0.95;
    const leanX = ox + Math.cos(a) * 0.95;
    const leanZ = oz + Math.sin(a) * 0.95;
    b.addBranch(new Vector3(ox, -0.25, oz), new Vector3(leanX, h, leanZ), 0.065, 0.032, UV_BARK_BAMB, 4);
    if (lod === 0 || i < 2) {
      addCardCluster(b, new Vector3(leanX * 0.85, h * 0.72, leanZ * 0.85), 1.45, UV_BAMBOO, crownCenter, 2, 501 + i);
    }
  }
  // Low roadside miscanthus grass skirt
  addCardCluster(b, new Vector3(0, 1.25, 0), 1.75, UV_BAMBOO, crownCenter, lod === 0 ? 3 : 2, 520);
  return b.toMesh(scene, lod === 0 ? "foliageLod0_bamboo" : "foliageLod1_bamboo", mat, lod === 0);
}

/**
 * Grass-tuft / undergrowth master (Phase-5b): 3 crossed cards of the bamboo +
 * miscanthus atlas quadrant scaled to a ~1 m roadside shoot cluster. One
 * thin-instanced draw call fills shoulders and hillside understory.
 */
/**
 * Phase-5c roadside scrub master: crossed broad screwpine-blade cards
 * (taro/fern-like rosette silhouette) over a miscanthus core — one extra
 * thin-instanced draw for dense shoulder ribbons of taro, ferns and scrub.
 */
function buildScrubMesh(scene: Scene, mat: Material): Mesh {
  const b = new FoliageGeoBuilder();
  const crown = new Vector3(0, 0.15, 0);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI + i * 0.41;
    const right = new Vector3(Math.cos(a), 0, -Math.sin(a));
    b.addFoliageCard(new Vector3(0, 0.48, 0), right, new Vector3(0, 1, 0), 0.66, 0.52, UV_SCREWPINE, crown);
  }
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI + 0.5 + i * 0.29;
    const right = new Vector3(Math.cos(a), 0, -Math.sin(a));
    b.addFoliageCard(new Vector3(0, 0.44, 0), right, new Vector3(0, 1, 0), 0.48, 0.46, UV_BAMBOO, crown);
  }
  return b.toMesh(scene, "roadsideScrubMaster", mat, false);
}

function buildGrassTuftMesh(scene: Scene, mat: Material): Mesh {
  const b = new FoliageGeoBuilder();
  const crown = new Vector3(0, 0.12, 0);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI + i * 0.37;
    const right = new Vector3(Math.cos(a), 0, -Math.sin(a));
    b.addFoliageCard(new Vector3(0, 0.52, 0), right, new Vector3(0, 1, 0), 0.46, 0.54, UV_BAMBOO, crown);
  }
  return b.toMesh(scene, "grassTuftMaster", mat, false);
}

/** Distant LOD2 Crossed-Billboard Tree Canopy Master (1 draw call for thousands of far hillside trees!). */
function buildDistantBillboardMaster(scene: Scene, mat: Material): Mesh {
  const b = new FoliageGeoBuilder();
  // Use 2 crossed vertical quads mapped to the 2x2 billboard atlas (defaulting to lush broadleaf quadrant;
  // slight organic height bias so distant mountain ridges read as dense overlapping jungle!)
  // Seat crossed billboard cards low enough to touch the hillside (no floating crown gap above bare slopes!)
  const uv = uvRect(6, 6, 250, 250, 512, 512);
  const center = new Vector3(0, 2.35, 0);
  const crownC = new Vector3(0, 3.4, 0);
  b.addFoliageCard(center, new Vector3(1, 0, 0), new Vector3(0, 1, 0), 3.8, 5.1, uv, crownC);
  b.addFoliageCard(center, new Vector3(0, 0, 1), new Vector3(0, 1, 0), 3.8, 5.1, uv, crownC);
  // Subtle angled crown cap so hillside viewing from above looks full!
  b.addFoliageCard(new Vector3(0, 4.2, 0), new Vector3(0.7, 0.25, 0.65).normalize(), new Vector3(-0.65, 0.25, 0.7).normalize(), 3.6, 3.6, uv, crownC);
  return b.toMesh(scene, "foliageLod2_billboards", mat, false);
}

// ---------------------------------------------------------------------------
// 4. Multi-Species Thin-Instanced Foliage Manager (2 LODs + Distant Billboards)
// ---------------------------------------------------------------------------
const SPECIES_LIST: readonly FoliageSpeciesId[] = ["banyan", "acacia", "betelPalm", "palm", "screwpine", "bamboo"];

interface ThinPool {
  readonly mesh: Mesh;
  mats: number[];
  cols: number[];
}

export class EastTaiwanFoliageSystem {
  private readonly scene: Scene;
  private initialized = false;
  private lod0!: Record<FoliageSpeciesId, ThinPool>;
  private lod1!: Record<FoliageSpeciesId, ThinPool>;
  private lod2!: ThinPool;
  private tuftPool!: ThinPool;
  private scrubPool!: ThinPool;

  private lastUpdateX = Number.NaN;
  private lastUpdateZ = Number.NaN;
  private dirty = true;

  // Distance thresholds (metres):
  //  - LOD0: 0 .. 122 m (full branching trees + alpha-tested foliage cards + CSM shadows!)
  //  - LOD1: 122 .. 265 m (simplified mid-distance alpha-tested canopy, no shadow casting)
  //  - LOD2: 265 .. 780 m (broad lush hillside crossed billboards!)
  private readonly lod0DistSq = (IS_LOW ? 75 : 122) ** 2;
  private readonly lod1DistSq = (IS_LOW ? 175 : 265) ** 2;
  private readonly lod2DistSq = (IS_LOW ? 520 : 780) ** 2;
  private readonly tuftDistSq = (IS_LOW ? 62 : 102) ** 2;
  private readonly scrubDistSq = (IS_LOW ? 80 : 150) ** 2;

  constructor(scene: Scene) {
    this.scene = scene;
    if (typeof window === "undefined") {
      this.ensureInitialized();
    }
  }

  ensureInitialized(): void {
    if (this.initialized) return;
    this.initialized = true;
    const scene = this.scene;
    const atlasMat = createFoliageAtlasMaterial(scene);
    const billMat = createDistantBillboardMaterial(scene);

    const makePool = (mesh: Mesh): ThinPool => ({ mesh, mats: [], cols: [] });

    this.lod0 = {
      banyan:    makePool(buildBanyanMesh(scene, atlasMat, 0)),
      acacia:    makePool(buildAcaciaMesh(scene, atlasMat, 0)),
      betelPalm: makePool(buildBetelPalmMesh(scene, atlasMat, 0)),
      palm:      makePool(buildPalmMesh(scene, atlasMat, 0)),
      screwpine: makePool(buildScrewpineMesh(scene, atlasMat, 0)),
      bamboo:    makePool(buildBambooClumpMesh(scene, atlasMat, 0)),
    };
    this.lod1 = {
      banyan:    makePool(buildBanyanMesh(scene, atlasMat, 1)),
      acacia:    makePool(buildAcaciaMesh(scene, atlasMat, 1)),
      betelPalm: makePool(buildBetelPalmMesh(scene, atlasMat, 1)),
      palm:      makePool(buildPalmMesh(scene, atlasMat, 1)),
      screwpine: makePool(buildScrewpineMesh(scene, atlasMat, 1)),
      bamboo:    makePool(buildBambooClumpMesh(scene, atlasMat, 1)),
    };
    this.lod2 = makePool(buildDistantBillboardMaster(scene, billMat));
    this.tuftPool = makePool(buildGrassTuftMesh(scene, atlasMat));
    this.scrubPool = makePool(buildScrubMesh(scene, atlasMat));
  }

  /** Return ONLY LOD0 near-field trees for CSM shadow casting (5 thin-instanced draw calls!). */
  getShadowCasterMeshes(): Mesh[] {
    if (!this.initialized) return [];
    return SPECIES_LIST.map((sp) => this.lod0[sp].mesh);
  }

  /** Return all foliage master meshes (for diagnostics / stats). */
  getAllMeshes(): Mesh[] {
    if (!this.initialized) return [];
    return [
      ...SPECIES_LIST.map((sp) => this.lod0[sp].mesh),
      ...SPECIES_LIST.map((sp) => this.lod1[sp].mesh),
      this.lod2.mesh,
      this.tuftPool.mesh,
      this.scrubPool.mesh,
    ];
  }

  markDirty(): void {
    this.dirty = true;
  }

  /**
   * Re-bucket active chunk foliage instances into LOD0 / LOD1 / LOD2 thin-instance buffers
   * whenever active chunks change or the truck moves >= 28 m.
   */
  rebuildForPosition(
    viewerX: number,
    viewerZ: number,
    instanceChunks: readonly (readonly FoliageInstance[])[],
    force = false,
    tuftChunks?: readonly (readonly GrassTuftInstance[])[],
  ): void {
    const hasAny = instanceChunks.length > 0 || (tuftChunks !== undefined && tuftChunks.length > 0);
    if (!this.initialized && !hasAny) return;
    this.ensureInitialized();
    const movedSq = Number.isNaN(this.lastUpdateX)
      ? Infinity
      : (viewerX - this.lastUpdateX) ** 2 + (viewerZ - this.lastUpdateZ) ** 2;
    if (!force && !this.dirty && movedSq < 28 * 28) return;

    this.lastUpdateX = viewerX;
    this.lastUpdateZ = viewerZ;
    this.dirty = false;

    for (const sp of SPECIES_LIST) {
      this.lod0[sp].mats.length = 0;
      this.lod0[sp].cols.length = 0;
      this.lod1[sp].mats.length = 0;
      this.lod1[sp].cols.length = 0;
    }
    this.lod2.mats.length = 0;
    this.lod2.cols.length = 0;
    this.tuftPool.mats.length = 0;
    this.tuftPool.cols.length = 0;
    this.scrubPool.mats.length = 0;
    this.scrubPool.cols.length = 0;

    const tmpPos = new Vector3();
    const tmpScale = new Vector3();
    const tmpRot = new Quaternion();
    const tmpMat = new Matrix();

    const pushToPool = (pool: ThinPool, inst: FoliageInstance, scaleMul = 1.0) => {
      tmpPos.set(inst.x, inst.y, inst.z);
      tmpScale.set(inst.sx * scaleMul, inst.sy * scaleMul, inst.sz * scaleMul);
      Quaternion.RotationYawPitchRollToRef(inst.ry, 0, 0, tmpRot);
      Matrix.ComposeToRef(tmpScale, tmpRot, tmpPos, tmpMat);
      const arr = tmpMat.m;
      for (let i = 0; i < 16; i++) pool.mats.push(arr[i]);
      pool.cols.push(inst.tintR, inst.tintG, inst.tintB, 1.0);
    };

    for (let ci = 0; ci < instanceChunks.length; ci++) {
      const list = instanceChunks[ci];
      for (let i = 0; i < list.length; i++) {
        const inst = list[i];
        const dx = inst.x - viewerX;
        const dz = inst.z - viewerZ;
        const dSq = dx * dx + dz * dz;
        if (dSq > this.lod2DistSq) continue;

        if (dSq <= this.lod0DistSq) {
          pushToPool(this.lod0[inst.species], inst, 1.0);
        } else if (dSq <= this.lod1DistSq) {
          pushToPool(this.lod1[inst.species], inst, 1.0);
        } else if (inst.species !== "screwpine") {
          // Distant hillsides: broader overlapping cross-billboard canopy silhouettes
          const bScale = inst.species === "betelPalm" ? 1.20 : inst.species === "palm" ? 1.10 : inst.species === "bamboo" ? 0.92 : 1.38;
          pushToPool(this.lod2, inst, bScale);
        }
      }
    }

    if (tuftChunks) {
      for (let ci = 0; ci < tuftChunks.length; ci++) {
        const list = tuftChunks[ci];
        for (let i = 0; i < list.length; i++) {
          const inst = list[i];
          const dx = inst.x - viewerX;
          const dz = inst.z - viewerZ;
          const dSq = dx * dx + dz * dz;
          const isScrub = inst.kind === "scrub";
          if (dSq > (isScrub ? this.scrubDistSq : this.tuftDistSq)) continue;
          // Phase-5c distance fade-by-scale: distant scrub ribbons shrink
          // smoothly instead of popping out at the cull radius.
          let sc = inst.s;
          if (isScrub && dSq > 40 * 40) {
            const d = Math.sqrt(dSq);
            sc *= Math.max(0.5, 1 - ((d - 40) / 110) * 0.5);
          }
          const pool = isScrub ? this.scrubPool : this.tuftPool;
          tmpPos.set(inst.x, inst.y, inst.z);
          tmpScale.set(sc, sc, sc);
          Quaternion.RotationYawPitchRollToRef(inst.ry, 0, 0, tmpRot);
          Matrix.ComposeToRef(tmpScale, tmpRot, tmpPos, tmpMat);
          const arr = tmpMat.m;
          for (let k = 0; k < 16; k++) pool.mats.push(arr[k]);
          pool.cols.push(inst.tintR, inst.tintG, inst.tintB, 1.0);
        }
      }
    }

    const flush = (pool: ThinPool) => {
      if (pool.mats.length === 0) {
        pool.mesh.setEnabled(false);
        return;
      }
      pool.mesh.setEnabled(true);
      pool.mesh.thinInstanceSetBuffer("matrix", new Float32Array(pool.mats), 16, false);
      pool.mesh.thinInstanceSetBuffer("color", new Float32Array(pool.cols), 4, false);
    };

    for (const sp of SPECIES_LIST) {
      flush(this.lod0[sp]);
      flush(this.lod1[sp]);
    }
    flush(this.lod2);
    flush(this.tuftPool);
    flush(this.scrubPool);
  }

  getStats(): { lod0Count: number; lod1Count: number; lod2Count: number; totalInstances: number; speciesCount: number; tuftCount: number } {
    if (!this.initialized) {
      return { lod0Count: 0, lod1Count: 0, lod2Count: 0, totalInstances: 0, speciesCount: SPECIES_LIST.length, tuftCount: 0 };
    }
    let lod0Count = 0;
    let lod1Count = 0;
    for (const sp of SPECIES_LIST) {
      lod0Count += this.lod0[sp].mats.length / 16;
      lod1Count += this.lod1[sp].mats.length / 16;
    }
    const lod2Count = this.lod2.mats.length / 16;
    const tuftCount = this.tuftPool.mats.length / 16 + this.scrubPool.mats.length / 16;
    return {
      lod0Count,
      lod1Count,
      lod2Count,
      totalInstances: lod0Count + lod1Count + lod2Count,
      speciesCount: SPECIES_LIST.length,
      tuftCount,
    };
  }
}
