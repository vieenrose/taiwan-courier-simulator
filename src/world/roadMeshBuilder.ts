import {
  Scene,
  Mesh,
  MeshBuilder,
  VertexData,
  StandardMaterial,
  PBRMaterial,
  DynamicTexture,
  Texture,
  Color3,
  Vector3,
  Matrix,
  Constants,
  VertexBuffer,
} from "@babylonjs/core";
import { IS_LOW, USE_PBR } from "../quality";
import { MaterialRegistry } from "../engine/materialRegistry";
import { registerWetSurface, setSurfaceWetness, WET_PROFILES } from "../engine/wetSurfaces";
import { SignAtlas } from "../engine/signAtlas";
import { resolveAssetUrl } from "../engine/assetManager";
import { worldRightFromYaw } from "../engine/coords";
import { rockMaterial } from "../textures";
import type { RoadEdge, RoadNode, RoadSample, RoadGraph } from "./roadGraph";
import { computeMoTcCrosswalk } from "./phase9Specs";
import type { EastTaiwanMapData } from "./eastTaiwanMap";
import type { TerrainField } from "./terrainField";

export type AsphaltVariant = "dashed" | "doubleYellow" | "town" | "plain";

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Phase 10: kept for backwards compatibility — delegates to shared wet-surface registry
 *  (asphalt + depot concrete PBR materials). `rainIntensity`/wetness in [0..1]. */
export function setRoadSurfaceWetness(scene: Scene, wetness: number): void {
  setSurfaceWetness(scene, wetness);
}

/** Generate a crisp tiled coarse asphalt aggregate normal map (256x256, linear) shared across all asphalt variants. */
function getAsphaltNormalTexture(scene: Scene): DynamicTexture {
  const key = "__ttsAsphaltNormalTex";
  const cached = (scene as unknown as Record<string, unknown>)[key] as DynamicTexture | undefined;
  if (cached) return cached;

  const S = 256;
  const tex = new DynamicTexture("roadAsphaltNormalTex", { width: S, height: S }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const r = mulberry32(81923);
  const h = new Float32Array(S * S);
  for (let i = 0; i < h.length; i++) h[i] = r();
  // Mix medium aggregate stones + fine grit
  const h2 = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    const ym = ((y - 1 + S) % S) * S, y0 = y * S, yp = ((y + 1) % S) * S;
    for (let x = 0; x < S; x++) {
      const xm = (x - 1 + S) % S, xp = (x + 1) % S;
      h2[y0 + x] = (h[y0 + x] * 2 + h[ym + x] + h[yp + x] + h[y0 + xm] + h[y0 + xp]) / 6;
    }
  }
  const out = new Uint8ClampedArray(S * S * 4);
  for (let y = 0; y < S; y++) {
    const ym = ((y - 1 + S) % S) * S, y0 = y * S, yp = ((y + 1) % S) * S;
    for (let x = 0; x < S; x++) {
      const xm = (x - 1 + S) % S, xp = (x + 1) % S;
      const dx = (h2[y0 + xp] - h2[y0 + xm]) * 2.8;
      const dy = (h2[yp + x] - h2[ym + x]) * 2.8;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const o = (y0 + x) * 4;
      out[o] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      out[o + 1] = Math.round((dy * inv * 0.5 + 0.5) * 255);
      out[o + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      out[o + 3] = 255;
    }
  }
  ctx.putImageData(new ImageData(out, S, S), 0, 0);
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 5;
  tex.vScale = 5;
  tex.gammaSpace = false;
  tex.anisotropicFilteringLevel = IS_LOW ? 2 : 8;
  tex.update();
  (scene as unknown as Record<string, unknown>)[key] = tex;
  return tex;
}

/**
 * Phase 14 gate: shared 4-cell Taiwan asphalt atlas material.
 * All 4 marking variants (dashed / doubleYellow / town / plain) now live in one
 * 2048x512 horizontal atlas sampled by a single PBR material, so a chunk's road
 * ribbons, junction aprons and depot/fuel slips all batch into ONE draw call and
 * ONE shared wet-surface profile (reclaims 3 materials + several draws).
 */
const ASPHALT_VARIANTS: readonly AsphaltVariant[] = ["dashed", "doubleYellow", "town"];

export function asphaltCellIndex(variant: AsphaltVariant): number {
  const i = ASPHALT_VARIANTS.indexOf(variant);
  return i < 0 ? 0 : i;
}

/** Remap a mesh's [0..1] across-road UV into the shared 4-column asphalt atlas cell. */
export function remapAsphaltAtlasUV(mesh: Mesh, variant: AsphaltVariant): void {
  // Plain aprons/slips use their own tiling PBR material (UVs already repeat freely).
  if (variant === "plain") return;
  const uv = mesh.getVerticesData(VertexBuffer.UVKind);
  if (!uv) return;
  const u0 = asphaltCellIndex(variant) / 3;
  const inset = 0.006;
  const out = new Float32Array(uv.length);
  for (let i = 0; i < uv.length; i += 2) {
    out[i] = u0 + inset + Math.max(0, Math.min(1, uv[i])) * (1 / 3 - inset * 2);
    out[i + 1] = uv[i + 1];
  }
  mesh.setVerticesData(VertexBuffer.UVKind, out, false, 2);
}

export function getRoadAsphaltMaterial(
  scene: Scene,
  variant: AsphaltVariant,
): StandardMaterial | PBRMaterial {
  const reg = MaterialRegistry.forScene(scene);
  // Plain aprons/slips keep a dedicated tiling material so their ground UVs repeat cleanly.
  if (variant === "plain") {
    return reg.getOrCreate(`roadAsphalt:plain:${USE_PBR ? "pbr" : "std"}`, () => {
      const W = 512, H = 512;
      const tex = new DynamicTexture("roadAsphaltTex_plain", { width: W, height: H }, scene, false);
      const ctx = tex.getContext() as CanvasRenderingContext2D;
      const r = mulberry32(404);
      ctx.fillStyle = "#484e54";
      ctx.fillRect(0, 0, W, H);
      for (let i = 0; i < 11000; i++) {
        const x = r() * W, y = r() * H, v = 56 + Math.floor(r() * 52);
        ctx.fillStyle = `rgba(${v},${v + 2},${v + 5},0.42)`;
        ctx.fillRect(x, y, r() > 0.8 ? 3 : 2, r() > 0.8 ? 3 : 2);
      }
      for (let i = 0; i < 9; i++) {
        const ox = r() * W, oy = r() * H;
        const og = ctx.createRadialGradient(ox, oy, 1, ox, oy, 26 + r() * 44);
        og.addColorStop(0, `rgba(16,18,21,${0.20 + r() * 0.14})`);
        og.addColorStop(1, "rgba(16,18,21,0)");
        ctx.fillStyle = og;
        ctx.beginPath(); ctx.ellipse(ox, oy, 9 + r() * 15, 30 + r() * 64, 0, 0, Math.PI * 2); ctx.fill();
      }
      for (const edgeX of [0, W]) {
        const eg = ctx.createLinearGradient(edgeX, 0, edgeX === 0 ? 42 : W - 42, 0);
        eg.addColorStop(0, "rgba(24,26,24,0.40)");
        eg.addColorStop(1, "rgba(24,26,24,0)");
        ctx.fillStyle = eg;
        ctx.fillRect(edgeX === 0 ? 0 : W - 42, 0, 42, H);
      }
      for (let i = 0; i < 900; i++) {
        const onLeft = r() < 0.5;
        const mx = onLeft ? r() * 34 : W - r() * 34;
        ctx.fillStyle = `rgba(${38 + r() * 20 | 0},${58 + r() * 26 | 0},${30 + r() * 16 | 0},${0.12 + r() * 0.22})`;
        ctx.fillRect(mx, r() * H, 2 + r() * 3, 2 + r() * 3);
      }
      for (let i = 0; i < 12; i++) {
        ctx.fillStyle = r() > 0.5 ? "rgba(52,56,62,0.22)" : "rgba(86,91,96,0.14)";
        ctx.fillRect(r() * W, r() * H, 28 + r() * 72, 42 + r() * 110);
      }
      ctx.strokeStyle = "rgba(24,26,30,0.45)";
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 7; i++) {
        ctx.beginPath();
        let x = r() * W, y = r() * H;
        ctx.moveTo(x, y);
        for (let k = 0; k < 5; k++) { x += (r() - 0.5) * 34; y += 20 + r() * 48; ctx.lineTo(x, y); }
        ctx.stroke();
      }
      for (let i = 0; i < 600; i++) {
        ctx.fillStyle = "rgba(72,78,84,0.28)";
        ctx.fillRect(r() * W, r() * H, 3, 4);
      }
      tex.wrapU = Texture.WRAP_ADDRESSMODE;
      tex.wrapV = Texture.WRAP_ADDRESSMODE;
      tex.anisotropicFilteringLevel = IS_LOW ? 2 : 8;
      tex.update();
      if (USE_PBR) {
        const m = new PBRMaterial("roadAsphaltPbr_plain", scene);
        m.albedoTexture = tex;
        m.albedoColor = Color3.White();
        m.bumpTexture = getAsphaltNormalTexture(scene);
        m.bumpTexture.level = 0.68;
        m.metallic = 0.0;
        m.roughness = 0.84;
        m.environmentIntensity = 0.56;
        m.maxSimultaneousLights = 6;
        registerWetSurface(scene, m, WET_PROFILES.asphalt);
        return m;
      }
      const m = new StandardMaterial("roadAsphaltStd_plain", scene);
      m.diffuseTexture = tex;
      m.diffuseColor = Color3.White();
      m.specularColor = new Color3(0.08, 0.08, 0.09);
      m.maxSimultaneousLights = 6;
      return m;
    });
  }

  // Dashed / doubleYellow / town marking variants share ONE 3-column atlas PBR material.
  return reg.getOrCreate(`roadAsphalt:shared:${USE_PBR ? "pbr" : "std"}`, () => {
    const W = 1536, H = 512, CW = 512;
    const tex = new DynamicTexture("roadAsphaltTex_shared", { width: W, height: H }, scene, false);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    for (let ci = 0; ci < ASPHALT_VARIANTS.length; ci++) {
      const v = ASPHALT_VARIANTS[ci];
      const ox = ci * CW;
      const r = mulberry32(v === "dashed" ? 101 : v === "doubleYellow" ? 202 : 303);
      ctx.save();
      ctx.beginPath(); ctx.rect(ox, 0, CW, H); ctx.clip();
      ctx.translate(ox, 0);
      const w = CW, h = H;
      ctx.fillStyle = "#484e54"; ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 11000; i++) {
        const x = r() * w, y = r() * h, val = 56 + Math.floor(r() * 52);
        ctx.fillStyle = `rgba(${val},${val + 2},${val + 5},0.42)`;
        ctx.fillRect(x, y, r() > 0.8 ? 3 : 2, r() > 0.8 ? 3 : 2);
      }
      for (let i = 0; i < 9; i++) {
        const dx = r() * w, dy = r() * h;
        const og = ctx.createRadialGradient(dx, dy, 1, dx, dy, 26 + r() * 44);
        og.addColorStop(0, `rgba(16,18,21,${0.20 + r() * 0.14})`);
        og.addColorStop(1, "rgba(16,18,21,0)");
        ctx.fillStyle = og;
        ctx.beginPath(); ctx.ellipse(dx, dy, 9 + r() * 15, 30 + r() * 64, 0, 0, Math.PI * 2); ctx.fill();
      }
      for (const edgeX of [0, w]) {
        const eg = ctx.createLinearGradient(edgeX, 0, edgeX === 0 ? 42 : w - 42, 0);
        eg.addColorStop(0, "rgba(24,26,24,0.40)");
        eg.addColorStop(1, "rgba(24,26,24,0)");
        ctx.fillStyle = eg;
        ctx.fillRect(edgeX === 0 ? 0 : w - 42, 0, 42, h);
      }
      for (let i = 0; i < 900; i++) {
        const onLeft = r() < 0.5;
        const mx = onLeft ? r() * 34 : w - r() * 34;
        ctx.fillStyle = `rgba(${38 + r() * 20 | 0},${58 + r() * 26 | 0},${30 + r() * 16 | 0},${0.12 + r() * 0.22})`;
        ctx.fillRect(mx, r() * h, 2 + r() * 3, 2 + r() * 3);
      }
      for (let i = 0; i < 12; i++) {
        ctx.fillStyle = r() > 0.5 ? "rgba(52,56,62,0.22)" : "rgba(86,91,96,0.14)";
        ctx.fillRect(r() * w, r() * h, 28 + r() * 72, 42 + r() * 110);
      }
      ctx.strokeStyle = "rgba(24,26,30,0.45)"; ctx.lineWidth = 1.6;
      for (let i = 0; i < 7; i++) {
        ctx.beginPath();
        let x = r() * w, y = r() * h; ctx.moveTo(x, y);
        for (let k = 0; k < 5; k++) { x += (r() - 0.5) * 34; y += 20 + r() * 48; ctx.lineTo(x, y); }
        ctx.stroke();
      }
      const leftDust = ctx.createLinearGradient(0, 0, w * 0.14, 0);
      leftDust.addColorStop(0, "rgba(104,98,84,0.34)"); leftDust.addColorStop(1, "rgba(104,98,84,0)");
      ctx.fillStyle = leftDust; ctx.fillRect(0, 0, w * 0.14, h);
      const rightDust = ctx.createLinearGradient(w, 0, w * 0.86, 0);
      rightDust.addColorStop(0, "rgba(104,98,84,0.34)"); rightDust.addColorStop(1, "rgba(104,98,84,0)");
      ctx.fillStyle = rightDust; ctx.fillRect(w * 0.86, 0, w * 0.14, h);
      for (const laneU of [0.30, 0.70]) {
        for (const wheelOff of [-22, 22]) {
          const cx = laneU * w + wheelOff;
          const g = ctx.createLinearGradient(cx - 24, 0, cx + 24, 0);
          g.addColorStop(0, "rgba(26,29,34,0)");
          g.addColorStop(0.5, "rgba(26,29,34,0.34)");
          g.addColorStop(1, "rgba(26,29,34,0)");
          ctx.fillStyle = g; ctx.fillRect(cx - 24, 0, 48, h);
        }
      }
      ctx.fillStyle = "rgba(232, 236, 238, 0.88)";
      ctx.fillRect(w * 0.025, 0, 6, h); ctx.fillRect(w * 0.975 - 6, 0, 6, h);
      const slowInset = v === "town" ? 0.165 : 0.125;
      ctx.fillStyle = "rgba(228, 232, 235, 0.84)";
      ctx.fillRect(w * slowInset, 0, 6, h); ctx.fillRect(w * (1 - slowInset) - 6, 0, 6, h);
      if (v === "dashed") {
        ctx.fillStyle = "#e6b836";
        const seg = h / 2;
        for (let y = 0; y < h; y += seg) ctx.fillRect(w * 0.5 - 4, y + 36, 8, seg - 88);
      } else {
        ctx.fillStyle = "#e8b630";
        ctx.fillRect(w * 0.5 - 10, 0, 6, h); ctx.fillRect(w * 0.5 + 4, 0, 6, h);
      }
      for (let i = 0; i < 600; i++) {
        ctx.fillStyle = "rgba(72,78,84,0.28)";
        ctx.fillRect(r() * w, r() * h, 3, 4);
      }
      ctx.restore();
    }
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    tex.anisotropicFilteringLevel = IS_LOW ? 2 : 8;
    tex.update();
    if (USE_PBR) {
      const m = new PBRMaterial("roadAsphaltPbr_shared", scene);
      m.albedoTexture = tex;
      m.albedoColor = Color3.White();
      m.bumpTexture = getAsphaltNormalTexture(scene);
      m.bumpTexture.level = 0.68;
      m.metallic = 0.0;
      m.roughness = 0.84;
      m.environmentIntensity = 0.56;
      m.maxSimultaneousLights = 6;
      registerWetSurface(scene, m, WET_PROFILES.asphalt);
      return m;
    }
    const m = new StandardMaterial("roadAsphaltStd_shared", scene);
    m.diffuseTexture = tex;
    m.diffuseColor = Color3.White();
    m.specularColor = new Color3(0.08, 0.08, 0.09);
    m.maxSimultaneousLights = 6;
    return m;
  });
}

export function getShoulderMaterial(scene: Scene): StandardMaterial {
  return MaterialRegistry.forScene(scene).getOrCreate("roadShoulderGravelMat", () => {
    const m = new StandardMaterial("roadShoulderGravelMat", scene);
    // Phase-5c review: the generated gravel-dirt.jpg is near-black (avg ~0.12),
    // so the widened ditch skirt rendered as a black sawtooth band. Procedural
    // light aggregate canvas instead (same stones family as gravelMaterial).
    const S = 256;
    const t = new DynamicTexture("roadShoulderGravelTex", { width: S, height: S }, scene, true);
    const c = t.getContext() as CanvasRenderingContext2D;
    const r = mulberry32(31337);
    c.fillStyle = "#8d8271";
    c.fillRect(0, 0, S, S);
    const shades = ["#7a6e5e", "#9a8d78", "#6e6355", "#a89a84", "#857664", "#b3a68e"];
    for (let i = 0; i < 5200; i++) {
      c.fillStyle = shades[Math.floor(r() * shades.length)];
      const sz = 2 + r() * 3;
      c.fillRect(r() * S, r() * S, sz, sz);
    }
    for (let i = 0; i < 500; i++) { // damp darker patches
      c.fillStyle = `rgba(58,52,44,${0.05 + r() * 0.1})`;
      c.fillRect(r() * S, r() * S, 3 + r() * 8, 2 + r() * 5);
    }
    t.wrapU = Texture.WRAP_ADDRESSMODE;
    t.wrapV = Texture.WRAP_ADDRESSMODE;
    t.uScale = 1.5;
    t.vScale = 4;
    t.anisotropicFilteringLevel = IS_LOW ? 2 : 4;
    t.update();
    m.diffuseTexture = t;
    m.diffuseColor = new Color3(1.5, 1.47, 1.4);
    m.specularColor = new Color3(0.04, 0.04, 0.04);
    // No bump map: the strip's long thin triangles + huge v coordinates made
    // derivative bump normals collapse to black in the valley (p5c diag).
    m.ambientColor = new Color3(0.32, 0.32, 0.32);
    m.maxSimultaneousLights = 6;
    registerWetSurface(scene, m, WET_PROFILES.shoulderGravel);
    return m;
  });
}

/** Heavy galvanized W-beam steel guardrail PBR material (metallic specular + weathered zinc tone). */
export function getGuardrailMaterial(scene: Scene): StandardMaterial | PBRMaterial {
  return MaterialRegistry.forScene(scene).getOrCreate(`guardrailGalv:${USE_PBR ? "pbr" : "std"}`, () => {
    if (USE_PBR) {
      const m = new PBRMaterial("guardrailGalvPbr", scene);
      m.albedoColor = Color3.FromHexString("#9aa2a8");
      m.metallic = 0.72;
      m.roughness = 0.36;
      m.environmentIntensity = 0.85;
      m.maxSimultaneousLights = 6;
      return m;
    }
    const m = new StandardMaterial("guardrailSteel", scene);
    m.diffuseColor = Color3.FromHexString("#9ca4aa");
    m.specularColor = new Color3(0.45, 0.48, 0.52);
    m.specularPower = 36;
    return m;
  });
}

export function getBridgeConcreteMaterial(scene: Scene): StandardMaterial {
  return MaterialRegistry.forScene(scene).getOrCreate("bridgeConcreteMat", () => {
    const S = 512;
    const tex = new DynamicTexture("weatheredRetainingConcreteTex", { width: S, height: S }, scene, true);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    const r = mulberry32(49217);
    // Weathered board-formed concrete base (warm grey) for 擋土牆 retaining walls & bridge concrete
    ctx.fillStyle = "#9d9e97";
    ctx.fillRect(0, 0, S, S);
    // Mottled aggregate & rain-leached blotches
    for (let i = 0; i < 2600; i++) {
      const x = r() * S, y = r() * S, rad = 1 + r() * 5;
      ctx.fillStyle = r() > 0.55
        ? `rgba(${120 + r() * 30 | 0},${120 + r() * 28 | 0},${112 + r() * 24 | 0},0.22)`
        : `rgba(${64 + r() * 24 | 0},${66 + r() * 22 | 0},${60 + r() * 20 | 0},0.18)`;
      ctx.fillRect(x, y, rad * 2.2, rad);
    }
    // Subtle horizontal formwork lift lines + vertical expansion/construction panel joints (2x2 panels)
    for (let k = 0; k <= 2; k++) {
      const p = (k % 2) * (S / 2);
      // horizontal lift seam
      ctx.fillStyle = "rgba(38,40,38,0.42)";
      ctx.fillRect(0, (k * S) / 2, S, 3);
      ctx.fillStyle = "rgba(224,224,214,0.22)";
      ctx.fillRect(0, (k * S) / 2 + 3, S, 2);
    }
    for (const x of [0, S / 2, S]) {
      ctx.fillStyle = "rgba(32,34,32,0.48)";
      ctx.fillRect(x - 3, 0, 6, S);
      ctx.fillStyle = "rgba(220,220,212,0.20)";
      ctx.fillRect(x + 3, 0, 2, S);
      // flexible PVC waterstop / sealant bead in the joint
      ctx.fillStyle = "rgba(42,44,42,0.55)";
      ctx.fillRect(x - 1, 0, 2, S);
    }
    // 4x2 form-tie cones + drainage weep holes (PVC pipes) with dark grime drip trails
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 2; col++) {
        for (let tie = 0; tie < 3; tie++) {
          const cx = col * (S / 2) + 34 + tie * ((S / 2 - 68) / 2);
          const cy = row * (S / 2) + 60;
          ctx.fillStyle = "rgba(44,46,44,0.75)";
          ctx.beginPath(); ctx.arc(cx, cy, 4.5, 0, Math.PI * 2); ctx.fill();
          // Weep hole below with moss/grime streak
          const wy = row * (S / 2) + 196;
          ctx.fillStyle = "#1b1e1e";
          ctx.beginPath(); ctx.arc(cx, wy, 7.5, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "#6c6f68";
          ctx.beginPath(); ctx.arc(cx, wy, 9.5, 0, Math.PI * 2); ctx.stroke();
          const grad = ctx.createLinearGradient(0, wy, 0, wy + 78);
          grad.addColorStop(0, "rgba(30,36,28,0.60)");
          grad.addColorStop(0.5, "rgba(42,54,34,0.30)");
          grad.addColorStop(1, "rgba(42,54,34,0)");
          ctx.fillStyle = grad;
          ctx.fillRect(cx - 6, wy + 4, 12, 78);
          // Rust-brown mineral stain lip
          ctx.fillStyle = "rgba(104,84,54,0.20)";
          ctx.fillRect(cx - 2, wy + 4, 4, 46);
        }
      }
    }
    // Footing moss gradient (v near 1 = bottom of wall in UV layout)
    const moss = ctx.createLinearGradient(0, S * 0.72, 0, S);
    moss.addColorStop(0, "rgba(38,58,28,0)");
    moss.addColorStop(1, "rgba(34,56,26,0.45)");
    ctx.fillStyle = moss;
    ctx.fillRect(0, S * 0.72, S, S * 0.28);
    // Vertical rain streak grime
    for (let i = 0; i < 36; i++) {
      const sx = r() * S;
      ctx.fillStyle = `rgba(40,44,38,${0.05 + r() * 0.10})`;
      ctx.fillRect(sx, r() * S * 0.4, 2 + r() * 4, S * (0.3 + r() * 0.6));
    }
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    tex.anisotropicFilteringLevel = IS_LOW ? 2 : 8;
    tex.update();
    const m = new StandardMaterial("bridgeConcreteMat", scene);
    m.diffuseTexture = tex;
    m.diffuseColor = new Color3(0.96, 0.97, 0.94);
    m.ambientColor = new Color3(1, 1, 1);
    m.specularColor = new Color3(0.06, 0.06, 0.06);
    m.backFaceCulling = false;
    m.maxSimultaneousLights = 6;
    registerWetSurface(scene, m, WET_PROFILES.weatheredConcrete);
    return m;
  });
}

/** Shotcrete / concrete lattice slope retaining wall material (台灣噴凝土/格框護坡). */
export function getShotcreteRetainingMaterial(scene: Scene): StandardMaterial {
  return MaterialRegistry.forScene(scene).getOrCreate("shotcreteRetainMat", () => {
    const S = 512;
    const tex = new DynamicTexture("shotcreteLatticeTex", { width: S, height: S }, scene, true);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    const r = mulberry32(31415);

    // Mossy weathered grey rocky backfill inside concrete lattice grid cells
    ctx.fillStyle = "#6e736c";
    ctx.fillRect(0, 0, S, S);
    for (let i = 0; i < 3200; i++) {
      ctx.fillStyle = r() > 0.72 ? "rgba(52,82,42,0.36)" : r() > 0.4 ? "rgba(56,58,56,0.28)" : "rgba(150,152,146,0.28)";
      ctx.fillRect(r() * S, r() * S, 3 + r() * 4, 3 + r() * 4);
    }
    // Weathered concrete lattice grid beams (格框護坡) + drainage weep holes
    const step = S / 4;
    for (let k = 0; k < 4; k++) {
      const p = k * step;
      // Drop shadow under beam
      ctx.fillStyle = "rgba(32,34,34,0.46)";
      ctx.fillRect(0, p + 18, S, 8);
      ctx.fillRect(p + 18, 0, 8, S);
      // Concrete rib
      ctx.fillStyle = "#a6a9a2";
      ctx.fillRect(0, p, S, 18);
      ctx.fillRect(p, 0, 18, S);
      // Highlight bevel
      ctx.fillStyle = "rgba(220,224,218,0.26)";
      ctx.fillRect(0, p, S, 3);
      ctx.fillRect(p, 0, 3, S);
    }
    // Round PVC drainage weep pipes centered in each lattice bay
    for (let gy = 0; gy < 4; gy++) {
      for (let gx = 0; gx < 4; gx++) {
        const cx = gx * step + step * 0.56;
        const cy = gy * step + step * 0.56;
        ctx.fillStyle = "#1c1f21";
        ctx.beginPath(); ctx.arc(cx, cy, 8, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "rgba(32,36,28,0.38)";
        ctx.fillRect(cx - 5, cy + 6, 10, 34); // dark moisture drip streak below weep pipe
      }
    }
    // Phase-5b wall-foot moss gradient (canvas left = u near 0 = wall base in
    // the retaining-wall UV layout) + horizontal rain drip streaks running
    // down-face from the lattice beams toward the footing.
    const mossGrad = ctx.createLinearGradient(0, 0, S * 0.30, 0);
    mossGrad.addColorStop(0, "rgba(26,44,20,0.55)");
    mossGrad.addColorStop(1, "rgba(26,44,20,0)");
    ctx.fillStyle = mossGrad;
    ctx.fillRect(0, 0, S * 0.30, S);
    for (let i = 0; i < 1500; i++) {
      const mx = Math.pow(r(), 1.6) * S * 0.42;
      ctx.fillStyle = `rgba(${30 + r() * 22 | 0},${56 + r() * 30 | 0},${24 + r() * 18 | 0},${0.15 + r() * 0.3})`;
      ctx.fillRect(mx, r() * S, 2 + r() * 4, 2 + r() * 4);
    }
    for (let i = 0; i < 26; i++) {
      const dy0 = r() * S;
      ctx.fillStyle = `rgba(28,32,28,${0.10 + r() * 0.16})`;
      ctx.fillRect(S * (0.25 + r() * 0.3), dy0, S * (0.3 + r() * 0.45), 2 + r() * 4);
    }
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    tex.anisotropicFilteringLevel = IS_LOW ? 2 : 8;
    tex.update();

    const m = new StandardMaterial("shotcreteRetainMat", scene);
    m.diffuseTexture = tex;
    m.ambientColor = new Color3(1.15, 1.15, 1.15); // sky-bounce fill on shaded lattice walls
    m.specularColor = new Color3(0.06, 0.06, 0.06);
    m.maxSimultaneousLights = 6;
    return m;
  });
}

/** Yellow-black diagonal hazard chevron material for tunnel approaches & bridge abutments. */
export function getHazardChevronMaterial(scene: Scene): StandardMaterial {
  return MaterialRegistry.forScene(scene).getOrCreate("hazardChevronMat", () => {
    const S = 256;
    const tex = new DynamicTexture("hazardChevronTex", { width: S, height: S }, scene, true);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.fillStyle = "#ecc024";
    ctx.fillRect(0, 0, S, S);
    ctx.fillStyle = "#181a1c";
    for (let i = -S; i < S * 2; i += 44) {
      ctx.beginPath();
      ctx.moveTo(i, 0); ctx.lineTo(i + 22, 0); ctx.lineTo(i + 22 - S, S); ctx.lineTo(i - S, S);
      ctx.closePath(); ctx.fill();
    }
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    tex.update();
    const m = new StandardMaterial("hazardChevronMat", scene);
    m.diffuseTexture = tex;
    m.emissiveColor = new Color3(0.14, 0.11, 0.02);
    m.specularColor = new Color3(0.18, 0.16, 0.10);
    return m;
  });
}

/** Painted structural steel PBR material for iconic 東河橋 / Changhong-style red arch bridge (specular + plate seams!). */
export function getBridgeArchRedMaterial(scene: Scene): StandardMaterial | PBRMaterial {
  return MaterialRegistry.forScene(scene).getOrCreate(`dongheBridgeRedSteel:${USE_PBR ? "pbr" : "std"}`, () => {
    const S = 256;
    const tex = new DynamicTexture("bridgeSteelPlateTex", { width: S, height: S }, scene, true);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    const r = mulberry32(49012);
    // Phase-5c smooth semi-gloss painted steel: near-uniform red paint with
    // soft sun-fade patches, vertical rain streaks and faint rust weeps at
    // joints — replacing the p5b plate/rivet tile that read as wood grain
    // on the arch rib boxes.
    ctx.fillStyle = "#b43326";
    ctx.fillRect(0, 0, S, S);
    for (let i = 0; i < 90; i++) { // soft tonal patches only (no speckle grain)
      ctx.fillStyle = r() > 0.5 ? "rgba(222,104,82,0.07)" : "rgba(70,18,12,0.08)";
      ctx.beginPath();
      ctx.ellipse(r() * S, r() * S, 20 + r() * 60, 10 + r() * 30, r() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    // (Rain streaks removed in p5c round-3: on the rib boxes the canvas V
    // axis runs along the rib length, so vertical streaks stretched into
    // wood-grain lines. Streaking now lives only in the joint rust weeps.)
    // Two soft plate joints (horizontal) with rust weep staining below each
    for (const jy of [S * 0.33, S * 0.72]) {
      ctx.fillStyle = "rgba(46,13,9,0.5)";
      ctx.fillRect(0, jy, S, 2.5);
      ctx.fillStyle = "rgba(248,160,138,0.16)";
      ctx.fillRect(0, jy + 2.5, S, 1.5);
      for (let i = 0; i < 14; i++) {
        ctx.fillStyle = `rgba(122,58,30,${0.05 + r() * 0.09})`;
        ctx.fillRect(r() * S, jy + 3, 2 + r() * 4, 14 + r() * 44);
      }
    }
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    tex.uScale = 3;
    tex.vScale = 3;
    tex.update();

    if (USE_PBR) {
      const m = new PBRMaterial("dongheBridgeRedPbr", scene);
      m.albedoTexture = tex;
      m.albedoColor = Color3.White();
      m.metallic = 0.18; // painted steel: mostly dielectric paint layer
      m.roughness = 0.4; // semi-gloss paint
      m.clearCoat.isEnabled = true;
      m.clearCoat.intensity = 0.5;
      m.clearCoat.roughness = 0.3;
      m.environmentIntensity = 0.92;
      m.maxSimultaneousLights = 6;
      return m;
    }
    const m = new StandardMaterial("dongheBridgeRedArch", scene);
    m.diffuseTexture = tex;
    m.specularColor = new Color3(0.38, 0.22, 0.20);
    m.specularPower = 36;
    return m;
  });
}

/** Dark weathered soot-stained concrete tunnel ceiling vault (stark ETS2 exposure contrast into the bore!). */
export function getTunnelVaultMaterial(scene: Scene): StandardMaterial {
  return MaterialRegistry.forScene(scene).getOrCreate("tunnelVaultMat", () => {
    const S = 256;
    const tex = new DynamicTexture("tunnelVaultStainTex", { width: S, height: S }, scene, true);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    const r = mulberry32(77301);
    ctx.fillStyle = "#2b2f33";
    ctx.fillRect(0, 0, S, S);
    // Exhaust soot & water seepage streaks across concrete lining segments
    for (let i = 0; i < 420; i++) {
      ctx.fillStyle = r() > 0.5 ? "rgba(14,16,18,0.28)" : "rgba(74,78,82,0.22)";
      ctx.fillRect(r() * S, r() * S, 8 + r() * 24, 14 + r() * 44);
    }
    ctx.strokeStyle = "rgba(12,14,16,0.55)";
    ctx.lineWidth = 3;
    for (let y = 0; y < S; y += 64) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(S, y); ctx.stroke(); }
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    tex.uScale = 6;
    tex.vScale = 24;
    tex.update();

    const m = new StandardMaterial("tunnelVaultMat", scene);
    m.diffuseTexture = tex;
    m.diffuseColor = Color3.FromHexString("#6a7074");
    m.emissiveColor = new Color3(0.035, 0.036, 0.034); // faint bore readability under lamp pools
    m.specularColor = new Color3(0.14, 0.14, 0.15);
    m.specularPower = 28;
    m.backFaceCulling = false;
    m.maxSimultaneousLights = 6;
    return m;
  });
}

/** Lower tiled concrete tunnel dado wall with realistic lower exhaust grime. */
export function getTunnelDadoMaterial(scene: Scene): StandardMaterial {
  return MaterialRegistry.forScene(scene).getOrCreate("tunnelDadoMat", () => {
    const S = 256;
    const tex = new DynamicTexture("tunnelDadoTex", { width: S, height: S }, scene, true);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    const r = mulberry32(88123);
    ctx.fillStyle = "#565c60";
    ctx.fillRect(0, 0, S, S);
    // Glazed tile joints (2 rows per tile) + tonal variation per tile
    for (let ty = 0; ty < 2; ty++) {
      for (let tx = 0; tx < 2; tx++) {
        ctx.fillStyle = `rgba(${70 + r() * 22 | 0},${76 + r() * 22 | 0},${80 + r() * 20 | 0},0.35)`;
        ctx.fillRect(tx * (S / 2) + 2, ty * (S / 2) + 2, S / 2 - 4, S / 2 - 4);
      }
    }
    ctx.strokeStyle = "rgba(22,26,30,0.65)";
    ctx.lineWidth = 3;
    ctx.strokeRect(1, 1, S - 2, S - 2);
    ctx.beginPath(); ctx.moveTo(0, S / 2); ctx.lineTo(S, S / 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(S / 2, 0); ctx.lineTo(S / 2, S); ctx.stroke();
    // Exhaust soot wash rising from the roadway (canvas bottom = v0 = wall base)
    const soot = ctx.createLinearGradient(0, S * 0.45, 0, S);
    soot.addColorStop(0, "rgba(14,15,17,0)");
    soot.addColorStop(1, "rgba(14,15,17,0.62)");
    ctx.fillStyle = soot;
    ctx.fillRect(0, S * 0.45, S, S * 0.55);
    for (let i = 0; i < 260; i++) {
      ctx.fillStyle = `rgba(18,20,20,${0.10 + r() * 0.25})`;
      ctx.fillRect(r() * S, S * 0.55 + r() * S * 0.45, 2 + r() * 5, 2 + r() * 5);
    }
    // Faint vertical water drips down the glazed tiles
    for (let i = 0; i < 18; i++) {
      ctx.fillStyle = `rgba(30,34,32,${0.12 + r() * 0.15})`;
      ctx.fillRect(r() * S, r() * S * 0.3, 2, 40 + r() * 110);
    }
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    tex.update();
    const m = new StandardMaterial("tunnelDadoMat", scene);
    m.diffuseTexture = tex;
    m.diffuseColor = Color3.FromHexString("#9aa0a4");
    m.emissiveColor = new Color3(0.055, 0.057, 0.055);
    m.specularColor = new Color3(0.22, 0.22, 0.24);
    m.specularPower = 38;
    m.backFaceCulling = false;
    m.maxSimultaneousLights = 6;
    return m;
  });
}

/** Bright sodium / LED ceiling strip lights inside 玉長隧道 (bloom-ready glow!). */
export function getTunnelLightMaterial(scene: Scene): StandardMaterial {
  return MaterialRegistry.forScene(scene).getSolid("tunnelCeilingLight", "#fff4d4", {
    emissive: "#ffda85",
    specular: [0, 0, 0],
  });
}

/**
 * Warm additive light-pool decals spilling onto the tunnel roadway under each
 * ceiling lamp row (Phase-5b): sells the sodium/LED pools while sun+IBL are
 * occluded by the smooth bore factor. One merged draw call for the whole bore.
 */
export function getTunnelLightPoolMaterial(scene: Scene): StandardMaterial {
  return MaterialRegistry.forScene(scene).getOrCreate("tunnelLightPoolMat", () => {
    const S = 128;
    const tex = new DynamicTexture("tunnelLightPoolTex", { width: S, height: S }, scene, true);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, S, S);
    const g = ctx.createRadialGradient(S * 0.5, S * 0.5, 2, S * 0.5, S * 0.5, S * 0.48);
    g.addColorStop(0.0, "rgba(255,224,150,0.96)");
    g.addColorStop(0.45, "rgba(255,196,104,0.52)");
    g.addColorStop(1.0, "rgba(255,175,70,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    tex.hasAlpha = true;
    tex.update();
    const m = new StandardMaterial("tunnelLightPoolMat", scene);
    m.diffuseTexture = tex;
    m.opacityTexture = tex;
    m.useAlphaFromDiffuseTexture = true;
    m.diffuseColor = new Color3(1, 0.86, 0.58);
    m.emissiveColor = new Color3(0.96, 0.69, 0.32);
    m.specularColor = new Color3(0, 0, 0);
    m.disableLighting = true;
    m.disableDepthWrite = true;
    m.backFaceCulling = false;
    m.alpha = 0.62;
    m.alpha = 0.9;
    m.alphaMode = Constants.ALPHA_ADD;
    return m;
  });
}

/** Illuminated green overhead tunnel lane arrow material. */
export function getTunnelLaneArrowMaterial(scene: Scene): StandardMaterial {
  return MaterialRegistry.forScene(scene).getOrCreate("tunnelLaneArrowMat", () => {
    const S = 128;
    const tex = new DynamicTexture("tunnelLaneArrowTex", { width: S, height: S }, scene, true);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.fillStyle = "#0e1316";
    ctx.fillRect(0, 0, S, S);
    ctx.strokeStyle = "#3a4248";
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, S - 6, S - 6);
    // Crisp glowing emerald-green downward lane-open arrow (台灣隧道綠燈箭頭)
    ctx.fillStyle = "#22f078";
    ctx.beginPath();
    ctx.moveTo(52, 20); ctx.lineTo(76, 20); ctx.lineTo(76, 66);
    ctx.lineTo(100, 66); ctx.lineTo(64, 108); ctx.lineTo(28, 66); ctx.lineTo(52, 66);
    ctx.closePath(); ctx.fill();
    tex.update();
    const m = new StandardMaterial("tunnelLaneArrowMat", scene);
    m.diffuseTexture = tex;
    m.emissiveTexture = tex;
    m.emissiveColor = new Color3(0.72, 1.0, 0.78);
    m.disableLighting = true;
    return m;
  });
}

export function getRoadMarkingWhiteMaterial(scene: Scene): StandardMaterial {
  return MaterialRegistry.forScene(scene).getSolid("roadMarkingWhite", "#ebeff2", {
    emissive: "#1a1c1e",
    specular: [0.05, 0.05, 0.05],
  });
}

export function getRoadMarkingYellowMaterial(scene: Scene): StandardMaterial {
  return MaterialRegistry.forScene(scene).getSolid("roadMarkingYellow", "#e8be3c", {
    emissive: "#241d06",
    specular: [0.05, 0.05, 0.05],
  });
}

/** Determine asphalt marking variant for an edge. */
export function asphaltVariantForEdge(edge: RoadEdge): AsphaltVariant {
  if (edge.style === "town") return "town";
  if (edge.doubleYellow || edge.style === "mountain_pass" || edge.style === "bridge" || edge.style === "tunnel") {
    return "doubleYellow";
  }
  return "dashed";
}

/** Check whether a guardrail should be gapped at `(edge, s, sideSign)` for depots/fuel/junctions. */
export function isGuardrailGapped(
  map: EastTaiwanMapData,
  edge: RoadEdge,
  s: number,
  sideSign: 1 | -1,
): boolean {
  if (s < edge.trimStart + 18 || s > edge.length - edge.trimEnd - 18) return true;
  for (const d of map.depots) {
    if (d.edgeId === edge.id && d.sideSign === sideSign && Math.abs(s - d.edgeS) < 42) {
      return true;
    }
  }
  for (const fs of map.fuelStations) {
    if (fs.edgeId === edge.id && fs.sideSign === sideSign && Math.abs(s - fs.edgeS) < 28) {
      return true;
    }
  }
  return false;
}

/**
 * Extrude a continuous 3D road asphalt ribbon + shoulders + optional W-beam guardrails
 * for a contiguous slice `[sStart, sEnd]` of `edge`.
 */
export function buildRoadEdgeSlice(
  scene: Scene,
  map: EastTaiwanMapData,
  edge: RoadEdge,
  sStartRaw: number,
  sEndRaw: number,
  namePrefix: string,
  field?: TerrainField,
  terrainGrid?: { minX: number; minZ: number; cell: number },
): { meshes: Mesh[]; shadowCasters: Mesh[] } {
  const sStart = Math.max(edge.trimStart, sStartRaw);
  const sEnd = Math.min(edge.length - edge.trimEnd, sEndRaw);
  if (sEnd - sStart < 1.5) return { meshes: [], shadowCasters: [] };

  const graph = map.graph;
  const stepM = edge.style === "mountain_pass" ? 5.0 : 6.0;
  const count = Math.max(2, Math.ceil((sEnd - sStart) / stepM));
  const sliceSamples: RoadSample[] = [];
  for (let i = 0; i <= count; i++) {
    const s = sStart + ((sEnd - sStart) * i) / count;
    sliceSamples.push(graph.sampleEdgeAtS(edge, s));
  }

  const meshes: Mesh[] = [];
  const shadowCasters: Mesh[] = [];
  const hw = edge.asphaltHalfWidth;
  const shW = edge.shoulderWidth;
  const variant = asphaltVariantForEdge(edge);

  // Phase 13 Commit 1: exact 12 m junction approach blend. The apron at trimStart /
  // trimEnd sits at node.elevation + 0.03; blend the ribbon from that exact pad height
  // to the graded edge profile over 12 m with a C1 ease so there is zero seam step,
  // no tilted-normal lighting crease and no abrupt ramp kink at the zebra crossing.
  const fromNode = graph.getNode(edge.fromNode);
  const toNode = graph.getNode(edge.toNode);
  const fromJct = (fromNode?.junctionRadius ?? 0) > 0 && edge.trimStart > 0;
  const toJct = (toNode?.junctionRadius ?? 0) > 0 && edge.trimEnd > 0;
  const J_BLEND_M = 12;
  const smooth01 = (t: number) => { const c = Math.max(0, Math.min(1, t)); return c * c * (3 - 2 * c); };
  const junctionBlendFactor = (sVal: number): number => {
    let f = 1;
    if (fromJct) f = Math.min(f, smooth01((sVal - edge.trimStart) / J_BLEND_M));
    if (toJct) f = Math.min(f, smooth01((edge.length - edge.trimEnd - sVal) / J_BLEND_M));
    return f;
  };
  const blendedY = (sVal: number, sampleY: number): number => {
    let nodeElev: number | null = null;
    if (fromJct && sVal - edge.trimStart < J_BLEND_M) nodeElev = fromNode!.elevation;
    if (toJct && (edge.length - edge.trimEnd) - sVal < J_BLEND_M) {
      nodeElev = nodeElev === null ? toNode!.elevation : Math.min(nodeElev, toNode!.elevation);
    }
    if (nodeElev === null) return sampleY;
    const f = junctionBlendFactor(sVal);
    return nodeElev * (1 - f) + sampleY * f;
  };

  // 1) Main Asphalt Ribbon (elevated +0.03 m above graded roadbed so terrain never clips through!)
  {
    const n = sliceSamples.length;
    const pos = new Float32Array(n * 2 * 3);
    const norm = new Float32Array(n * 2 * 3);
    const uv = new Float32Array(n * 2 * 2);
    const idx: number[] = [];
    // Precompute blended centreline Y & smooth longitudinal grade for clean normals.
    const sampleY: number[] = sliceSamples.map((sm) => blendedY(sm.s, sm.y));
    const sampleGrade: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      const ds = Math.max(0.01, sliceSamples[b].s - sliceSamples[a].s);
      sampleGrade.push((sampleY[b] - sampleY[a]) / ds);
    }

    for (let i = 0; i < n; i++) {
      const s = sliceSamples[i];
      const baseY = sampleY[i];
      const bankDy = Math.sin(s.bankAngle) * hw;
      // Left edge (index 2*i) and Right edge (index 2*i+1)
      const lx = s.x + s.lx * hw;
      const ly = baseY + 0.03 + bankDy;
      const lz = s.z + s.lz * hw;
      const rx = s.x + s.rx * hw;
      const ry = baseY + 0.03 - bankDy;
      const rz = s.z + s.rz * hw;

      const vL = i * 2;
      const vR = vL + 1;
      pos[vL * 3] = lx; pos[vL * 3 + 1] = ly; pos[vL * 3 + 2] = lz;
      pos[vR * 3] = rx; pos[vR * 3 + 1] = ry; pos[vR * 3 + 2] = rz;

      // Surface normal tilted gently with the blended pitch & bank (flat at pad seam)
      const ty = sampleGrade[i];
      const nx = -s.tx * ty;
      const ny = Math.max(0.5, Math.sqrt(Math.max(0.01, 1 - ty * ty)));
      const nz = -s.tz * ty;
      const nl = Math.hypot(nx, ny, nz) || 1;
      norm[vL * 3] = nx / nl; norm[vL * 3 + 1] = ny / nl; norm[vL * 3 + 2] = nz / nl;
      norm[vR * 3] = nx / nl; norm[vR * 3 + 1] = ny / nl; norm[vR * 3 + 2] = nz / nl;

      const vCoord = s.s / 16.0;
      const isPlain = variant === "plain";
      const aU0 = isPlain ? 0 : asphaltCellIndex(variant) / 3 + 0.006;
      const aU1 = isPlain ? 1 : aU0 + 1 / 3 - 0.012;
      uv[vL * 2] = aU0; uv[vL * 2 + 1] = vCoord;
      uv[vR * 2] = aU1; uv[vR * 2 + 1] = vCoord;

      if (i < n - 1) {
        const aL = vL, aR = vR, bL = vL + 2, bR = vR + 2;
        // Babylon LH upward-facing CCW winding viewed from +Y: (aL, aR, bR) & (aL, bR, bL)
        idx.push(aL, aR, bR, aL, bR, bL);
      }
    }

    const roadMesh = new Mesh(`${namePrefix}_roadMesh`, scene);
    const vd = new VertexData();
    vd.positions = pos;
    vd.normals = norm;
    vd.uvs = uv;
    vd.indices = idx;
    vd.applyToMesh(roadMesh, false);
    roadMesh.material = getRoadAsphaltMaterial(scene, variant);
    roadMesh.receiveShadows = true;
    roadMesh.isPickable = false;
    roadMesh.computeWorldMatrix(true);
    roadMesh.freezeWorldMatrix();
    meshes.push(roadMesh);
  }

  // 2) Paved/Gravel Road Shoulders with Phase-5c ditch skirt: ~1.5 m concrete
  // gutter band (light vertex tint), gravel fade band, and an outer skirt that
  // hugs the sampled terrain height so the road edge melts into the ground
  // instead of ending in a hard floating/clipped line (omitted on bridges/tunnels).
  if (edge.style !== "bridge" && edge.style !== "tunnel") {
    // Phase 8: sample the shoulder strip densely (2.4 m) so its terrain-conformed
    // skirt tracks the 15 m terrain grid smoothly with zero sawtooth silhouette.
    const shCount = Math.max(2, Math.ceil((sEnd - sStart) / 2.4));
    const shSamples: RoadSample[] = [];
    for (let i = 0; i <= shCount; i++) {
      shSamples.push(graph.sampleEdgeAtS(edge, sStart + ((sEnd - sStart) * i) / shCount));
    }
    const n = shSamples.length;
    const pos: number[] = [];
    const norm: number[] = [];
    const uv: number[] = [];
    const cols: number[] = [];
    const idx: number[] = [];
    let vOff = 0;
    // [latOffsetFromAsphaltEdge, dy, uCoord, tintR, tintG, tintB]
    const profBase: [number, number, number, number, number, number][] = [
      [-0.08, 0.015, 0.0, 1.00, 1.00, 0.97],
      [1.5, 0.005, 0.55, 1.18, 1.18, 1.15], // concrete gutter outer lip
    ];
    const P = 4;

    for (const side of [-1, 1] as const) {
      for (let i = 0; i < n; i++) {
        const s = shSamples[i];
        const nxDir = side === 1 ? s.lx : s.rx;
        const nzDir = side === 1 ? s.lz : s.rz;
        const shBaseY = blendedY(s.s, s.y);
        const bankDy = (side === 1 ? 1 : -1) * Math.sin(s.bankAngle) * hw;
        const vCoord = s.s / 10;
        const prof = [...profBase];
        // Terrain-CHUNK-conformed heights (same grid + diagonal split as
        // buildTerrainPatchMesh): both the gravel-fade vertex and the outer
        // skirt vertex are tucked just below the exact chunk triangles they
        // cross, so the strip dives under the surface with no saw-tooth.
        const chunkDyAt = (latOff: number, tuck: number): number | null => {
          if (!field || !terrainGrid) return null;
          const px = s.x + nxDir * (hw + latOff);
          const pz = s.z + nzDir * (hw + latOff);
          const cell = terrainGrid.cell;
          const fx = (px - terrainGrid.minX) / cell;
          const fz = (pz - terrainGrid.minZ) / cell;
          const c0 = Math.floor(fx), r0 = Math.floor(fz);
          const tx2 = fx - c0, tz2 = fz - r0;
          const gx = terrainGrid.minX + c0 * cell;
          const gz = terrainGrid.minZ + r0 * cell;
          const h00 = field.getTerrainHeight(gx, gz);
          const h10 = field.getTerrainHeight(gx + cell, gz);
          const h01 = field.getTerrainHeight(gx, gz + cell);
          const h11 = field.getTerrainHeight(gx + cell, gz + cell);
          const chunkH = tx2 >= tz2
            ? h00 + tx2 * (h10 - h00) + tz2 * (h11 - h10)
            : h00 + tx2 * (h11 - h01) + tz2 * (h01 - h00);
          return chunkH - tuck - shBaseY - bankDy;
        };
        // Phase 8: keep the outer shoulder band slightly ABOVE the exact terrain chunk
        // surface out to a smooth 15 m-grid-following edge (fixes sawtooth teeth where the
        // 15 m terrain triangles previously sliced through the curved shoulder ribbon on
        // banked coastal curves), then drop a near-vertical hidden skirt under the terrain.
        const lipDyRaw = chunkDyAt(1.5, -0.02);
        if (lipDyRaw !== null) {
          prof[1][1] = Math.max(0.005, lipDyRaw);
        }
        const fadeRaw = chunkDyAt(shW + 0.85, -0.05);
        const fadeDy = fadeRaw !== null ? fadeRaw : -0.12;
        prof.push([shW + 0.85, fadeDy, 1.05, 0.92, 0.94, 0.84]);
        const skRaw = chunkDyAt(shW + 0.90, 0.24);
        prof.push([shW + 0.90, skRaw !== null ? skRaw : fadeDy - 0.3, 1.3, 0.72, 0.74, 0.64]);
        for (const [latOff, dy, uC, tr, tg, tb] of prof) {
          const lat = hw + latOff;
          pos.push(s.x + nxDir * lat, shBaseY + dy + bankDy, s.z + nzDir * lat);
          norm.push(0, 1, 0);
          uv.push(uC, vCoord);
          cols.push(tr, tg, tb, 1);
        }
        if (i < n - 1) {
          const a0 = vOff + i * P;
          for (let p = 0; p < P - 1; p++) {
            // Phase 8: stitch each profile band to the SAME profile band in the next
            // sample (previously b omitted +p, skewing outer bands into sawtooth spikes!).
            const a = a0 + p, b = a0 + P + p;
            // Babylon LH upward-facing winding (matches previous shoulder)
            if (side === 1) idx.push(a, b + 1, a + 1, a, b, b + 1);
            else idx.push(a, a + 1, b + 1, a, b + 1, b);
          }
        }
      }
      vOff += n * P;
    }

    const shMesh = new Mesh(`${namePrefix}_roadShoulder`, scene);
    const vd = new VertexData();
    vd.positions = pos;
    vd.normals = norm;
    vd.uvs = uv;
    vd.colors = cols;
    vd.indices = idx;
    vd.applyToMesh(shMesh, false);
    shMesh.useVertexColors = true;
    shMesh.material = getShoulderMaterial(scene);
    shMesh.receiveShadows = false; // flat ground strip: CSM acne on the skirt read as black band
    shMesh.isPickable = false;
    shMesh.computeWorldMatrix(true);
    shMesh.freezeWorldMatrix();
    meshes.push(shMesh);
  }

  // 3) Steel W-Beam Guardrails along coastal cliffs & mountain passes (gapped at depots & junctions!)
  const guardSides: (1 | -1)[] = [];
  if (edge.style === "coastal") {
    // Ocean side is edge LEFT (+1) since 台11線 runs North -> South
    guardSides.push(1);
  } else if (edge.style === "mountain_pass") {
    guardSides.push(1, -1);
  }

  if (guardSides.length > 0) {
    const railPos: number[] = [];
    const railNorm: number[] = [];
    const railIdx: number[] = [];
    let rv = 0;

    const addBox = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, yaw: number) => {
      const m = Matrix.RotationY(yaw);
      const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
      const corners = [
        [-hx, -hy, -hz], [hx, -hy, -hz], [hx, hy, -hz], [-hx, hy, -hz],
        [-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz],
      ];
      const base = rv;
      for (const c of corners) {
        const v = Vector3.TransformCoordinates(new Vector3(c[0], c[1], c[2]), m);
        railPos.push(cx + v.x, cy + v.y, cz + v.z);
        railNorm.push(0, 1, 0);
        rv++;
      }
      const faces = [
        [0, 1, 2, 3], [5, 4, 7, 6], [4, 0, 3, 7],
        [1, 5, 6, 2], [3, 2, 6, 7], [4, 5, 1, 0],
      ];
      for (const f of faces) {
        railIdx.push(base + f[0], base + f[1], base + f[2], base + f[0], base + f[2], base + f[3]);
      }
    };

    for (const side of guardSides) {
      const latDist = hw + 0.62;
      let run: RoadSample[] = [];
      const flushRun = () => {
        if (run.length < 2) { run = []; return; }
        // Heavy profiled Taiwanese galvanized W-beam steel guardrail (6-point corrugated W cross-section!)
        const base = rv;
        const prof: [number, number, number, number][] = [
          // [inwardOffset, yHeight, normIn, normUp]
          [-0.10, 0.40, -0.95, -0.30], // lower wave crest (facing road)
          [-0.03, 0.54, -0.90,  0.00], // middle W valley
          [-0.10, 0.68, -0.95,  0.25], // upper wave crest (facing road)
          [-0.05, 0.80, -0.25,  0.96], // top lip
          [ 0.09, 0.80,  0.40,  0.90], // outer top
          [ 0.09, 0.40,  0.95, -0.20], // outer back
        ];
        const P = prof.length;
        for (let i = 0; i < run.length; i++) {
          const s = run[i];
          const nx = side === 1 ? s.lx : s.rx;
          const nz = side === 1 ? s.lz : s.rz;
          const gx = s.x + nx * latDist;
          const gz = s.z + nz * latDist;
          for (let p = 0; p < P; p++) {
            const [off, py, nIn, nUp] = prof[p];
            railPos.push(gx + nx * off, s.y + py, gz + nz * off);
            railNorm.push(nx * nIn, nUp, nz * nIn);
          }
          rv += P;
          if (i < run.length - 1) {
            const a = base + i * P;
            const b = a + P;
            for (let p = 0; p < P; p++) {
              const pn = (p + 1) % P;
              railIdx.push(a + p, a + pn, b + pn, a + p, b + pn, b + p);
            }
          }
          // Heavy galvanized steel I-beam support posts every ~4.5–5 m + offset spacer block!
          addBox(gx + nx * 0.14, s.y + 0.40, gz + nz * 0.14, 0.15, 0.90, 0.14, s.yaw);
        }
        run = [];
      };

      for (const s of sliceSamples) {
        if (isGuardrailGapped(map, edge, s.s, side)) {
          flushRun();
        } else {
          run.push(s);
        }
      }
      flushRun();
    }

    if (railIdx.length > 0) {
      const gMesh = new Mesh(`${namePrefix}_guardrail`, scene);
      const vd = new VertexData();
      vd.positions = railPos;
      vd.normals = railNorm;
      vd.indices = railIdx;
      vd.applyToMesh(gMesh, false);
      gMesh.material = getGuardrailMaterial(scene);
      gMesh.receiveShadows = true;
      gMesh.isPickable = false;
      gMesh.computeWorldMatrix(true);
      gMesh.freezeWorldMatrix();
      meshes.push(gMesh);
      shadowCasters.push(gMesh);
    }
  }

  // 4) Taiwanese Concrete U-Ditches (側溝) along inland road edge + Coastal Seawalls (海堤) on 台11線!
  if (edge.style !== "bridge" && edge.style !== "tunnel") {
    const concPos: number[] = [];
    const concNorm: number[] = [];
    const concUv: number[] = [];
    const concIdx: number[] = [];
    let cv = 0;

    // Helper to extrude a concrete cross-section profile along non-gapped samples on `side`
    const extrudeConcrete = (side: 1 | -1, prof: [number, number, number, number][]) => {
      const P = prof.length;
      let run: RoadSample[] = [];
      const flush = () => {
        if (run.length < 2) { run = []; return; }
        const base = cv;
        for (let i = 0; i < run.length; i++) {
          const s = run[i];
          const nx = side === 1 ? s.lx : s.rx;
          const nz = side === 1 ? s.lz : s.rz;
          const vC = s.s * 0.18;
          for (let p = 0; p < P; p++) {
            const [lat, dy, nLat, nY] = prof[p];
            concPos.push(s.x + nx * lat, s.y + dy, s.z + nz * lat);
            concNorm.push(nx * nLat, nY, nz * nLat);
            concUv.push(p / (P - 1), vC);
          }
          cv += P;
          if (i < run.length - 1) {
            const a = base + i * P;
            const b = a + P;
            for (let p = 0; p < P - 1; p++) {
              if (side === 1) concIdx.push(a + p, b + p + 1, a + p + 1, a + p, b + p, b + p + 1);
              else concIdx.push(a + p, a + p + 1, b + p + 1, a + p, b + p + 1, b + p);
            }
          }
        }
        run = [];
      };
      for (const s of sliceSamples) {
        if (isGuardrailGapped(map, edge, s.s, side)) flush();
        else run.push(s);
      }
      flush();
    };

    // Concrete U-ditch drainage gutter (台灣道路側溝) on inland side (-1) of every highway!
    const ditchBase = hw + 0.12;
    extrudeConcrete(-1, [
      [ditchBase,        0.04, -0.3, 0.95], // inner road curb lip
      [ditchBase + 0.22, 0.04,  0.0, 1.00], // curb top
      [ditchBase + 0.24, -0.34, 0.9, 0.30], // ditch inner wall
      [ditchBase + 0.72, -0.34, 0.0, 1.00], // ditch floor
      [ditchBase + 0.76,  0.12,-0.9, 0.30], // ditch outer wall
      [ditchBase + 1.02,  0.12, 0.0, 1.00], // outer coping lip
      [ditchBase + 1.08, -0.25, 0.9, 0.20], // outer footing into slope
    ]);

    // Heavy reinforced concrete coastal seawall embankment on ocean side (+1) of 台11線!
    if (edge.style === "coastal") {
      const swLat = hw + 0.74;
      extrudeConcrete(1, [
        [swLat,        0.16, -0.3, 0.95], // seawall coping inner lip
        [swLat + 0.55, 0.16,  0.0, 1.00], // seawall parapet top
        [swLat + 0.95, -0.90, 0.82, 0.55], // sloped concrete armor upper face
        [swLat + 2.35, -3.60, 0.86, 0.50], // concrete seawall batter dropping to coastal slope
      ]);
    }

    if (concIdx.length > 0) {
      const cMesh = new Mesh(`${namePrefix}_roadConcrete`, scene);
      const vd = new VertexData();
      vd.positions = concPos;
      vd.normals = concNorm;
      vd.uvs = concUv;
      vd.indices = concIdx;
      vd.applyToMesh(cMesh, false);
      cMesh.material = getBridgeConcreteMaterial(scene);
      cMesh.receiveShadows = true;
      cMesh.isPickable = false;
      cMesh.computeWorldMatrix(true);
      cMesh.freezeWorldMatrix();
      meshes.push(cMesh);
    }
  }

  // 5) Phase 9 Weathered Concrete Retaining Walls (擋土牆) with panel joints & weep-hole grime
  //    wherever highway cuts meet steep slopes (U-channels, coastal ranges, valley terraces).
  //    Uses the shared concrete material so it merges into the chunk's existing concrete draw call.
  if (edge.style !== "bridge" && edge.style !== "tunnel" && field) {
    const retPos: number[] = [];
    const retNorm: number[] = [];
    const retUv: number[] = [];
    const retIdx: number[] = [];
    let rv2 = 0;

    const flushWallRun = (run: { s: RoadSample; nx: number; nz: number; wallH: number }[]) => {
      if (run.length < 2) return;
      const base = rv2;
      const P = 3;
      for (let i = 0; i < run.length; i++) {
        const rw = run[i];
        const s = rw.s;
        const latFoot = hw + shW + 0.85;
        const latTop = latFoot + 1.55;
        const latCap = latFoot + 2.95;
        const vC = s.s / 3.4;
        const hMax = rw.wallH;
        const pts: [number, number, number, number][] = [
          [latFoot, -0.45, 0.0, 0.35],
          [latTop, hMax, 0.72, 0.42],
          [latCap, hMax + 0.12, 0.94, 0.96],
        ];
        for (const [lat, dy, uC, nY] of pts) {
          retPos.push(s.x + rw.nx * lat, s.y + dy, s.z + rw.nz * lat);
          retNorm.push(-rw.nx * (0.86 - nY * 0.5), nY, -rw.nz * (0.86 - nY * 0.5));
          retUv.push(uC, vC);
        }
        rv2 += P;
        if (i < run.length - 1) {
          const a = base + i * P;
          const b = a + P;
          // face strip (foot->top) + top cap strip (top->cap)
          retIdx.push(a, a + 1, b + 1, a, b + 1, b);
          retIdx.push(a + 1, a + 2, b + 2, a + 1, b + 2, b + 1);
        }
      }
    };

    for (const side of [-1, 1] as const) {
      // Skip ocean side of coastal highway (already has reinforced concrete seawall)
      if (edge.style === "coastal" && side === 1) continue;
      let run: { s: RoadSample; nx: number; nz: number; wallH: number }[] = [];
      for (const s of sliceSamples) {
        const nxDir = side === 1 ? s.lx : s.rx;
        const nzDir = side === 1 ? s.lz : s.rz;
        const latFoot = hw + shW + 0.85;
        // Probe the cut slope beyond the graded bench (one terrain grid cell out) to detect
        // real highway cuts; wall height derives from the rising hillside behind it.
        const probeLat = hw + shW + 18.5;
        const probeX = s.x + nxDir * probeLat;
        const probeZ = s.z + nzDir * probeLat;
        const hillH = field.getTerrainHeight(probeX, probeZ) - s.y;
        const gapped = isGuardrailGapped(map, edge, s.s, side);
        if (!gapped && hillH > 2.8 && hillH < 160) {
          const wallH = Math.max(1.8, Math.min(7.2, hillH * 0.52 + 0.6));
          run.push({ s, nx: nxDir, nz: nzDir, wallH });
        } else {
          flushWallRun(run);
          run = [];
        }
      }
      flushWallRun(run);
    }

    if (retIdx.length > 0) {
      const rMesh = new Mesh(`${namePrefix}_retainingWall`, scene);
      const vd = new VertexData();
      vd.positions = retPos;
      vd.normals = retNorm;
      vd.uvs = retUv;
      vd.indices = retIdx;
      vd.applyToMesh(rMesh, false);
      rMesh.material = getBridgeConcreteMaterial(scene);
      rMesh.receiveShadows = true;
      rMesh.isPickable = false;
      rMesh.metadata = { ...(rMesh.metadata ?? {}), p9RetainingWall: true };
      rMesh.computeWorldMatrix(true);
      rMesh.freezeWorldMatrix();
      meshes.push(rMesh);
      shadowCasters.push(rMesh);
    }
  }

  return { meshes, shadowCasters };
}

/**
 * Build a clean zero-z-fighting intersection apron, stop bars, gore hatch markings,
 * and Taiwan bilingual green cantilever direction signs for one junction node.
 */
export function buildJunctionBundle(
  scene: Scene,
  graph: RoadGraph,
  node: RoadNode,
): {
  meshes: Mesh[];
  shadowCasters: Mesh[];
  phase11: {
    isFourWay: boolean; crosswalkBars: number; leftTurnArrows: number; leftTurnPockets: number;
    padYStdDev?: number; padVertices?: number; rampBlendM?: number; rampMaxStepM?: number;
    padSkirtRing?: boolean; seamStepM?: number;
    directionSignPosts?: number; pocketLabels?: number; thermoplasticArrows?: number;
  };
} {
  const connected = graph.getConnectedEdges(node.id);
  if (connected.length < 2) return { meshes: [], shadowCasters: [], phase11: { isFourWay: false, crosswalkBars: 0, leftTurnArrows: 0, leftTurnPockets: 0 } };

  const meshes: Mesh[] = [];
  const shadowCasters: Mesh[] = [];
  const y = node.elevation + 0.03;

  // Collect exact boundary endpoints of all incoming trimmed road ribbons around the junction
  const ringPts: { x: number; z: number; angle: number }[] = [];
  for (const adj of connected) {
    const e = adj.edge;
    const isStart = adj.direction === 1;
    const trimS = isStart ? e.trimStart : e.length - e.trimEnd;
    const samp = graph.sampleEdgeAtS(e, trimS);
    const hw = e.asphaltHalfWidth;
    const p1x = samp.x + samp.lx * hw;
    const p1z = samp.z + samp.lz * hw;
    const p2x = samp.x + samp.rx * hw;
    const p2z = samp.z + samp.rz * hw;
    ringPts.push({ x: p1x, z: p1z, angle: Math.atan2(p1z - node.position.z, p1x - node.position.x) });
    ringPts.push({ x: p2x, z: p2z, angle: Math.atan2(p2z - node.position.z, p2x - node.position.x) });
  }

  // Sort CCW around node center and add smooth corner fillet points between wide angular gaps
  ringPts.sort((a, b) => a.angle - b.angle);
  const poly: { x: number; z: number }[] = [];
  const filletR = node.junctionRadius * 0.72;
  for (let i = 0; i < ringPts.length; i++) {
    const a = ringPts[i];
    const b = ringPts[(i + 1) % ringPts.length];
    poly.push({ x: a.x, z: a.z });
    let da = b.angle - a.angle;
    if (da < 0) da += Math.PI * 2;
    if (da > 0.72) {
      const midA = a.angle + da * 0.5;
      poly.push({
        x: node.position.x + Math.cos(midA) * filletR,
        z: node.position.z + Math.sin(midA) * filletR,
      });
    }
  }

  // Fan triangulation from junction center (exact coplanar elevation y, zero overlap with trimmed ribbons!)
  const pos: number[] = [node.position.x, y, node.position.z];
  const norm: number[] = [0, 1, 0];
  const uv: number[] = [0.5, 0.5];
  const idx: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    pos.push(p.x, y, p.z);
    norm.push(0, 1, 0);
    // Planar fixed-axis UVs in the tiling plain-asphalt material (never radial fan UVs)
    // so the old two soft longitudinal shading creases across the Yuli/Guangfu pad vanish.
    uv.push((p.x - node.position.x) / 14 + 0.5, (p.z - node.position.z) / 14 + 0.5);
  }
  for (let i = 0; i < poly.length; i++) {
    const a = 1 + i;
    const b = 1 + ((i + 1) % poly.length);
    // Babylon LH upward-facing CCW winding viewed from +Y: positive cross (ax*bz - az*bx > 0) -> (0, a, b)
    const ax = poly[i].x - node.position.x, az = poly[i].z - node.position.z;
    const bx = poly[(i + 1) % poly.length].x - node.position.x, bz = poly[(i + 1) % poly.length].z - node.position.z;
    if (ax * bz - az * bx > 0) idx.push(0, a, b);
    else idx.push(0, b, a);
  }

  // Phase 12 WP12.2: junction apron grade telemetry (flat interior pad Y variance <= 0.015 m).
  // Measured strictly over the top pad vertices (before adding the perimeter skirt ring).
  let padYSum = 0, padYCount = 0;
  for (let i = 1; i < pos.length; i += 3) { padYSum += pos[i]; padYCount++; }
  const padYMean = padYCount > 0 ? padYSum / padYCount : y;
  let padYVar = 0;
  for (let i = 1; i < pos.length; i += 3) { const d = pos[i] - padYMean; padYVar += d * d; }
  const padYStdDev = padYCount > 0 ? Math.sqrt(padYVar / padYCount) : 0;
  let rampMaxStepM = 0;
  for (const adj of connected) {
    const e = adj.edge;
    const isStart = adj.direction === 1;
    const trimS = isStart ? e.trimStart : e.length - e.trimEnd;
    const dirOut = isStart ? 1 : -1;
    let prevY = graph.sampleEdgeAtS(e, trimS).y;
    for (let m = 3; m <= 12; m += 3) {
      const sM = Math.max(0, Math.min(e.length, trimS + dirOut * m));
      const yM = graph.sampleEdgeAtS(e, sM).y;
      rampMaxStepM = Math.max(rampMaxStepM, Math.abs(yM - prevY) / 3);
      prevY = yM;
    }
  }
  // Phase 14 gate: merge the apron edge into approaches with a soft outward-flared
  // blend flange ONLY on non-road corners. The former vertical skirt crossed the
  // road mouths as a bright tan transverse bar — road-mouth edges get a flush
  // 1.6 m asphalt feather instead (same mesh/material -> 0 extra draws).
  {
    const topRingStart = 1;
    const topRingCount = poly.length;
    // Identify polygon vertices that are exact road-ribbon boundary endpoints (road mouths).
    const roadMouth: boolean[] = [];
    for (let i = 0; i < topRingCount; i++) {
      const px = pos[(topRingStart + i) * 3];
      const pz = pos[(topRingStart + i) * 3 + 2];
      let isMouth = false;
      for (const rp of ringPts) {
        if (Math.hypot(px - rp.x, pz - rp.z) < 0.08) { isMouth = true; break; }
      }
      roadMouth.push(isMouth);
    }
    // Outward feather ring (slope down 0.05 m over 1.15 m into shoulder/terrain) for corners,
    // plus flush 0.42 m overlap tongue across each approach mouth to hide the polygon cut.
    const skirtBase = pos.length / 3;
    const skirtDrop = 0.72;
    for (let i = 0; i < topRingCount; i++) {
      const pi = topRingStart + i;
      const px = pos[pi * 3], pz = pos[pi * 3 + 2];
      const dx = px - node.position.x, dz = pz - node.position.z;
      const dl = Math.hypot(dx, dz) || 1;
      const mouthHere = roadMouth[i];
      const nextMouth = roadMouth[(i + 1) % topRingCount];
      const prevMouth = roadMouth[(i + topRingCount - 1) % topRingCount];
      if (mouthHere && (nextMouth || prevMouth)) {
        // Road mouth vertex: tuck vertical skirt under the approach ribbon (never visible).
        pos.push(px, y - skirtDrop, pz);
        norm.push(0, 1, 0);
        uv.push(px / 14, pz / 14);
      } else {
        // Corner vertex: soft outward-flared feathered edge (buried just under terrain at outer edge).
        const outX = (dx / dl) * (1.15 + (i % 3) * 0.12);
        const outZ = (dz / dl) * (1.15 + (i % 3) * 0.12);
        pos.push(px + outX, y - 0.055, pz + outZ);
        norm.push(0, 1, 0);
        uv.push((px + outX) / 14, (pz + outZ) / 14);
      }
    }
    for (let i = 0; i < topRingCount; i++) {
      const a = topRingStart + i;
      const b = topRingStart + ((i + 1) % topRingCount);
      const sa = skirtBase + i;
      const sb = skirtBase + ((i + 1) % topRingCount);
      if (roadMouth[i] && roadMouth[(i + 1) % topRingCount]) {
        // Hidden road-mouth tuck: single-sided inward skirt only.
        idx.push(a, sa, sb, a, sb, b);
      } else {
        // Outward flared apron blend flange (top-facing visible blend).
        idx.push(a, sa, sb, a, sb, b);
        idx.push(b, sb, sa, b, sa, a);
      }
    }
  }

  const apron = new Mesh(`jctApron_${node.id}_roadMesh`, scene);
  const vd = new VertexData();
  vd.positions = pos;
  vd.normals = norm;
  vd.uvs = uv;
  vd.indices = idx;
  vd.applyToMesh(apron, false);
  apron.material = getRoadAsphaltMaterial(scene, "plain");
  remapAsphaltAtlasUV(apron, "plain");
  apron.receiveShadows = true;
  apron.isPickable = false;
  apron.computeWorldMatrix(true);
  apron.freezeWorldMatrix();
  meshes.push(apron);

  // Crisp stop bars + Taiwan bilingual green cantilever direction signs on approaching branches
  const signAtlas = SignAtlas.forScene(scene);
  const metalBackMat = MaterialRegistry.forScene(scene).getSignBackMetal(USE_PBR);
  const poleMat = getGuardrailMaterial(scene);
  const whiteMarkMat = getRoadMarkingWhiteMaterial(scene);
  const yellowMarkMat = getRoadMarkingYellowMaterial(scene);
  const isFourWay = node.kind === "junction_4way" && connected.length >= 4;
  let p11CrosswalkBars = 0;
  let p11LeftTurnArrows = 0;
  let p11LeftTurnPockets = 0;
  let p11DirectionSignPosts = 0;
  let p11PocketLabels = 0;
  let p11ThermoplasticArrows = 0;

  for (let ci = 0; ci < connected.length; ci++) {
    const adj = connected[ci];
    const e = adj.edge;
    const isStart = adj.direction === 1;
    const trimS = isStart ? e.trimStart : e.length - e.trimEnd;
    const samp = graph.sampleEdgeAtS(e, trimS);
    // Approach direction pointing INTO the junction
    const inYaw = isStart ? Math.atan2(-samp.tx, -samp.tz) : samp.yaw;
    const inRight = worldRightFromYaw(inYaw);

    // Stop bar on right-hand approaching lane (raised +0.02 m cleanly above apron)
    const barW = e.laneWidth * 0.92;
    const bar = MeshBuilder.CreateBox(`jctStopBar_${node.id}_${ci}`, { width: barW, height: 0.02, depth: 0.55 }, scene);
    bar.position.set(
      samp.x + inRight.x * (e.laneWidth * 0.52),
      y + 0.018,
      samp.z + inRight.z * (e.laneWidth * 0.52),
    );
    bar.rotation.y = inYaw;
    bar.material = whiteMarkMat;
    bar.receiveShadows = true;
    bar.isPickable = false;
    bar.freezeWorldMatrix();
    meshes.push(bar);

    // Phase 11: true 4-way MOTC urban intersection — 枕木紋 crosswalks across every
    // approach + dedicated left-turn pocket arrows/guide lines on 台9 approaches.
    if (isFourWay) {
      // Crosswalk sits just INSIDE the stop bar toward the junction apron (~13.4 m from node).
      const cwS = isStart ? trimS - 4.8 : trimS + 4.8;
      const cwSamp = graph.sampleEdgeAtS(e, cwS);
      const cwLayout = computeMoTcCrosswalk(e.asphaltHalfWidth, e.laneWidth);
      for (let k = 0; k < cwLayout.bars.length; k++) {
        const cb = cwLayout.bars[k];
        const stripe = MeshBuilder.CreateBox(`jctCrosswalk_${node.id}_${ci}_${k}`, {
          width: cb.width, height: 0.02, depth: cb.length,
        }, scene);
        stripe.position.set(
          cwSamp.x + cwSamp.rx * cb.lat,
          y + 0.024,
          cwSamp.z + cwSamp.rz * cb.lat,
        );
        stripe.rotation.y = cwSamp.yaw;
        stripe.material = whiteMarkMat;
        stripe.receiveShadows = true;
        stripe.isPickable = false;
        stripe.freezeWorldMatrix();
        meshes.push(stripe);
        p11CrosswalkBars++;
      }
      if (e.routeCode === "台9線" || e.routeCode === "台11線") {
        const arrowS = isStart ? trimS + 12.5 : trimS - 12.5;
        const aSamp = graph.sampleEdgeAtS(e, arrowS);
        const fwdAx = Math.sin(inYaw), fwdAz = Math.cos(inYaw);
        const baseArrowLat = e.laneWidth * 0.56;
        // Painted solid left-turn pocket guide line along inner lane edge (yellow thermoplastic).
        const pocketS = isStart ? trimS + 13.2 : trimS - 13.2;
        const pSamp = graph.sampleEdgeAtS(e, pocketS);
        const pLat = e.laneWidth * 0.08;
        const pocketRot = MeshBuilder.CreateBox(`jctLeftPocket_${node.id}_${ci}`, {
          width: 0.16, height: 0.02, depth: 12.5,
        }, scene);
        pocketRot.position.set(pSamp.x + inRight.x * pLat, y + 0.026, pSamp.z + inRight.z * pLat);
        pocketRot.rotation.y = inYaw;
        pocketRot.material = yellowMarkMat;
        pocketRot.isPickable = false;
        pocketRot.freezeWorldMatrix();
        meshes.push(pocketRot);

        // Thermoplastic directional arrows: left-turn (pocket), straight (lane centre), right-turn (outer).
        const mkArrowPart = (tag: string, latM: number, lx: number, lz: number, w: number, d: number, yawOff: number) => {
          const m = MeshBuilder.CreateBox(`jctArrow_${node.id}_${ci}_${tag}`, { width: w, height: 0.022, depth: d }, scene);
          const rx = Math.cos(inYaw), rz = -Math.sin(inYaw);
          m.position.set(
            aSamp.x + inRight.x * latM + rx * lx + fwdAx * lz,
            y + 0.028,
            aSamp.z + inRight.z * latM + rz * lx + fwdAz * lz,
          );
          m.rotation.y = inYaw + yawOff;
          m.material = whiteMarkMat;
          m.isPickable = false;
          m.freezeWorldMatrix();
          meshes.push(m);
        };
        // Left-turn arrow inside pocket
        const leftLat = e.laneWidth * 0.30;
        mkArrowPart("L_stem", leftLat, 0, 0, 0.24, 2.35, 0);
        mkArrowPart("L_headA", leftLat, -0.40, 1.18, 0.22, 1.05, -0.72);
        mkArrowPart("L_headB", leftLat, 0.12, 1.34, 0.20, 0.80, 0.52);
        // Straight arrow lane centre
        mkArrowPart("S_stem", baseArrowLat, 0, 0, 0.25, 2.5, 0);
        mkArrowPart("S_headA", baseArrowLat, -0.34, 1.40, 0.21, 0.95, -0.55);
        mkArrowPart("S_headB", baseArrowLat, 0.34, 1.40, 0.21, 0.95, 0.55);
        // Right-turn arrow toward outer shoulder
        const rightLat = e.laneWidth * 0.78;
        mkArrowPart("R_stem", rightLat, 0, 0, 0.22, 2.15, 0);
        mkArrowPart("R_headA", rightLat, 0.38, 1.12, 0.20, 0.95, 0.66);
        mkArrowPart("R_headB", rightLat, 0.06, 1.30, 0.18, 0.72, 0.18);
        p11ThermoplasticArrows += 3;
        p11LeftTurnArrows++;
        p11LeftTurnPockets++;

        // Painted bilingual "左轉彎專用 LEFT TURN ONLY" thermoplastic lane text near the pocket.
        const labelS = isStart ? arrowS - 3.3 : arrowS + 3.3;
        const labelSamp = graph.sampleEdgeAtS(e, labelS);
        const labelPlane = MeshBuilder.CreatePlane(`jctPocketLabel_${node.id}_${ci}`, { width: 3.4, height: 0.72 }, scene);
        const labelLat = e.laneWidth * 0.34;
        labelPlane.position.set(
          labelSamp.x + inRight.x * labelLat,
          y + 0.034,
          labelSamp.z + inRight.z * labelLat,
        );
        // Lay flat facing up, text top aligned with approach travel direction.
        labelPlane.rotation.x = Math.PI * 0.5;
        labelPlane.rotation.y = inYaw;
        signAtlas.applySlot(labelPlane, `jctPocketLabel:${node.id}:${ci}`, (ctx, w, h) => {
          ctx.fillStyle = "#2a3035"; ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = "#e8bd32"; ctx.lineWidth = 5; ctx.strokeRect(5, 5, w - 10, h - 10);
          ctx.fillStyle = "#f4cf4d"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
          let fs = 46;
          ctx.font = `bold ${fs}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
          while (ctx.measureText("左轉彎專用").width > w - 34 && fs > 20) {
            fs -= 2; ctx.font = `bold ${fs}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
          }
          ctx.fillText("左轉彎專用", w / 2, h * 0.39);
          ctx.font = "bold 22px system-ui,sans-serif";
          ctx.fillStyle = "#f1efe8";
          ctx.fillText("LEFT TURN ONLY", w / 2, h * 0.76);
        });
        labelPlane.isPickable = false;
        meshes.push(labelPlane);
        p11PocketLabels++;
      }
    }

    // Yellow gore hatch strip on mountain/connector branches
    if (e.routeCode === "台11甲" || e.routeCode === "台30線" || e.routeCode === "connector") {
      for (let g = 0; g < 3; g++) {
        const hatch = MeshBuilder.CreateBox(`jctGore_${node.id}_${ci}_${g}`, { width: 1.5, height: 0.02, depth: 0.28 }, scene);
        const shift = -2.2 - g * 1.3;
        hatch.position.set(
          samp.x + Math.sin(inYaw) * shift,
          y + 0.017,
          samp.z + Math.cos(inYaw) * shift,
        );
        hatch.rotation.y = inYaw + 0.45;
        hatch.material = yellowMarkMat;
        hatch.isPickable = false;
        hatch.freezeWorldMatrix();
        meshes.push(hatch);
      }
    }

    // Cantilever green Taiwan highway direction sign placed 26 m BEFORE the junction on driver's right!
    const signS = isStart ? Math.min(e.length - 5, trimS + 26) : Math.max(5, trimS - 26);
    const sSamp = graph.sampleEdgeAtS(e, signS);
    const sRight = worldRightFromYaw(inYaw);
    const poleX = sSamp.x + sRight.x * (e.asphaltHalfWidth + 1.8);
    const poleZ = sSamp.z + sRight.z * (e.asphaltHalfWidth + 1.8);
    const poleY = sSamp.y;

    // Determine other branch destinations for the direction sign
    const otherBranches = connected.filter((c) => c.edge.id !== e.id);
    const signLines: string[] = [];
    for (const ob of otherBranches.slice(0, 2)) {
      const destNode = graph.getNode(ob.toNode);
      const outSamp = graph.sampleEdgeAtS(
        ob.edge,
        ob.direction === 1 ? Math.min(ob.edge.length, 20) : Math.max(0, ob.edge.length - 20),
      );
      const outYaw = ob.direction === 1 ? outSamp.yaw : Math.atan2(-outSamp.tx, -outSamp.tz);
      let dYaw = outYaw - inYaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      const arrow = dYaw > 0.42 ? "→" : dYaw < -0.42 ? "←" : "↑";
      const routeTag = ob.edge.routeCode === "connector" ? "聯絡道" : ob.edge.routeCode;
      const destShort = (destNode?.nameZh ?? ob.edge.nameZh).replace(/路口$/, "");
      signLines.push(`${arrow} ${routeTag} ${destShort}`);
    }

    // Vertical galvanized pole + cantilever horizontal arm
    const pole = MeshBuilder.CreateCylinder(`jctPole_${node.id}_${ci}`, { diameter: 0.24, height: 6.4, tessellation: 8 }, scene);
    pole.position.set(poleX, poleY + 3.2, poleZ);
    pole.material = poleMat;
    pole.isPickable = false;
    pole.freezeWorldMatrix();
    meshes.push(pole);
    shadowCasters.push(pole);

    const arm = MeshBuilder.CreateBox(`jctArm_${node.id}_${ci}`, { width: 4.4, height: 0.2, depth: 0.2 }, scene);
    arm.position.set(poleX - sRight.x * 2.0, poleY + 6.1, poleZ - sRight.z * 2.0);
    arm.rotation.y = inYaw;
    arm.material = poleMat;
    arm.isPickable = false;
    arm.freezeWorldMatrix();
    meshes.push(arm);

    const boardX = poleX - sRight.x * 2.5;
    const boardZ = poleZ - sRight.z * 2.5;
    const boardY = poleY + 5.35;

    // Backing plate (galvanized light metal — never black!)
    const back = MeshBuilder.CreateBox(`jctSignBack_${node.id}_${ci}`, { width: 4.6, height: 1.75, depth: 0.08 }, scene);
    back.position.set(boardX, boardY, boardZ);
    back.rotation.y = inYaw;
    // Phase 12 WP12.2: dark galvanized sign backing (never an untextured white slab) + frame ribs
    back.material = poleMat;
    back.isPickable = false;
    back.freezeWorldMatrix();
    meshes.push(back);
    shadowCasters.push(back);
    // Grounded shoulder support posts + footings anchoring the cantilever direction sign
    // cleanly OUTSIDE the white carriageway edge line (zero lane/edge-stripe intrusion).
    for (const postSide of [-1, 1]) {
      const postH = 6.2;
      const post = MeshBuilder.CreateCylinder(`jctSignPost_${node.id}_${ci}_${postSide > 0 ? "a" : "b"}`, {
        diameter: 0.14, height: postH, tessellation: 8,
      }, scene);
      const latOff = e.asphaltHalfWidth + 1.85 + postSide * 0.36;
      post.position.set(
        sSamp.x + sRight.x * latOff,
        poleY + postH * 0.5 - 0.10,
        sSamp.z + sRight.z * latOff,
      );
      post.material = poleMat;
      post.isPickable = false;
      post.freezeWorldMatrix();
      meshes.push(post);
      shadowCasters.push(post);
      const foot = MeshBuilder.CreateBox(`jctSignFoot_${node.id}_${ci}_${postSide > 0 ? "a" : "b"}`, {
        width: 0.42, height: 0.24, depth: 0.42,
      }, scene);
      foot.position.set(post.position.x, poleY - 0.10, post.position.z);
      foot.material = poleMat;
      foot.isPickable = false;
      foot.freezeWorldMatrix();
      meshes.push(foot);
      p11DirectionSignPosts++;
    }

    // Front sign face facing approaching drivers (-inFwd)
    const face = MeshBuilder.CreatePlane(`jctSignFace_${node.id}_${ci}`, { width: 4.5, height: 1.68 }, scene);
    face.position.set(
      boardX - Math.sin(inYaw) * 0.055,
      boardY,
      boardZ - Math.cos(inYaw) * 0.055,
    );
    face.rotation.y = inYaw;
    signAtlas.applyHighwaySign(face, signLines, `${node.nameZh} · ${node.nameEn.toUpperCase()}`);
    face.isPickable = false;
    face.freezeWorldMatrix();
    meshes.push(face);

    // Populate the reverse highway sign face on the Yuli–Chishang board visible from the
    // Yuli town arcade approach so it never presents a blank dark-grey slab. Scoped to this
    // single gateway sign so SignAtlas stays within its 128-slot / zero-overflow budget.
    if (node.id === "n_yuli" && e.id === "e_ta9_yuli_chishang") {
      const outNodeId = isStart ? e.toNode : e.fromNode;
      const outNode = graph.getNode(outNodeId);
      const outRoute = e.routeCode === "connector" ? "聯絡道" : e.routeCode;
      const outDest = (outNode?.nameZh ?? e.nameZh).replace(/路口$/, "");
      const revLines = [`↑ ${outRoute} ${outDest}`];
      const revSub = e.routeCode === "connector"
        ? "EAST TAIWAN CONNECTOR"
        : `${outRoute} · ${(outNode?.nameEn ?? e.routeCode).replace(/\s+Junction$/i, "").toUpperCase()}`;
      const faceRev = MeshBuilder.CreatePlane(`jctSignFaceRev_${node.id}_${ci}`, { width: 4.5, height: 1.68 }, scene);
      faceRev.position.set(
        boardX + Math.sin(inYaw) * 0.055,
        boardY,
        boardZ + Math.cos(inYaw) * 0.055,
      );
      faceRev.rotation.y = inYaw + Math.PI;
      signAtlas.applyHighwaySign(faceRev, revLines, revSub);
      faceRev.isPickable = false;
      faceRev.freezeWorldMatrix();
      meshes.push(faceRev);
    }
  }

  return {
    meshes,
    shadowCasters,
    phase11: {
      isFourWay, crosswalkBars: p11CrosswalkBars, leftTurnArrows: p11LeftTurnArrows, leftTurnPockets: p11LeftTurnPockets,
      padYStdDev: +padYStdDev.toFixed(5), padVertices: padYCount,
      rampBlendM: 12, rampMaxStepM: +rampMaxStepM.toFixed(4),
      padSkirtRing: true,
      seamStepM: +Math.max(...connected.map((adj) => {
        const e = adj.edge;
        const trimS = adj.direction === 1 ? e.trimStart : e.length - e.trimEnd;
        return Math.abs(graph.sampleEdgeAtS(e, trimS).y - node.elevation);
      })).toFixed(5),
      directionSignPosts: p11DirectionSignPosts, pocketLabels: p11PocketLabels,
      thermoplasticArrows: p11ThermoplasticArrows,
    },
  };
}

/**
 * Build drivable bridge superstructure for `東河橋` (iconic twin red steel arches!)
 * and `秀姑巒溪橋` (concrete valley girder bridge):
 * deck slab, walkways, railings, tall piers grounded in riverbed, and abutments.
 */
export function buildBridgeBundle(
  scene: Scene,
  edge: RoadEdge,
  field: TerrainField,
  withRedArch: boolean,
): { meshes: Mesh[]; shadowCasters: Mesh[] } {
  const meshes: Mesh[] = [];
  const shadowCasters: Mesh[] = [];
  const samples = edge.samples;
  const n = samples.length;
  const deckHW = edge.asphaltHalfWidth + 1.25;
  const concMat = getBridgeConcreteMaterial(scene);
  const railMat = getGuardrailMaterial(scene);

  // 1) Extruded concrete bridge deck box-girder + raised pedestrian curbs
  {
    const pos: number[] = [];
    const norm: number[] = [];
    const idx: number[] = [];
    // Cross-section profile (localX, localY) around bridge underside & curbs (strictly below asphalt y=+0.03!)
    const prof: [number, number][] = [
      [-deckHW, 0.36],
      [-edge.asphaltHalfWidth, 0.36],
      [-edge.asphaltHalfWidth, -0.06],
      [edge.asphaltHalfWidth, -0.06],
      [edge.asphaltHalfWidth, 0.36],
      [deckHW, 0.36],
      [deckHW, -0.58],
      [deckHW - 1.1, -1.78],
      [-(deckHW - 1.1), -1.78],
      [-deckHW, -0.58],
    ];
    const P = prof.length;

    for (let i = 0; i < n; i++) {
      const s = samples[i];
      for (let p = 0; p < P; p++) {
        const [lx, ly] = prof[p];
        const wx = s.x + s.rx * lx;
        const wy = s.y + ly;
        const wz = s.z + s.rz * lx;
        pos.push(wx, wy, wz);
        norm.push(lx === 0 ? 0 : Math.sign(lx) * 0.4, ly >= 0 ? 0.9 : -0.9, 0);
      }
      if (i < n - 1) {
        const rowA = i * P;
        const rowB = (i + 1) * P;
        for (let p = 0; p < P; p++) {
          const pNext = (p + 1) % P;
          idx.push(rowA + p, rowB + p, rowB + pNext, rowA + p, rowB + pNext, rowA + pNext);
        }
      }
    }

    const deck = new Mesh(`bridgeDeck_${edge.id}`, scene);
    const vd = new VertexData();
    vd.positions = pos;
    vd.normals = norm;
    vd.indices = idx;
    vd.applyToMesh(deck, false);
    deck.material = concMat;
    deck.receiveShadows = true;
    deck.isPickable = false;
    deck.freezeWorldMatrix();
    meshes.push(deck);
    shadowCasters.push(deck);
  }

  // 2) Continuous bridge steel handrails along both curbs
  {
    const railMeshes: Mesh[] = [];
    for (let i = 0; i < n - 1; i += 2) {
      const a = samples[i];
      const b = samples[Math.min(n - 1, i + 2)];
      const segLen = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5;
      const mz = (a.z + b.z) * 0.5;
      const yaw = Math.atan2(b.x - a.x, b.z - a.z);
      const pitch = -Math.asin(Math.max(-0.99, Math.min(0.99, (b.y - a.y) / (segLen || 1))));
      const r = worldRightFromYaw(yaw);

      for (const side of [-1, 1]) {
        const lat = deckHW - 0.25;
        const rx = mx + r.x * lat * side;
        const rz = mz + r.z * lat * side;

        const topBar = MeshBuilder.CreateBox("brRail", { width: 0.14, height: 0.14, depth: segLen + 0.15 }, scene);
        topBar.position.set(rx, my + 1.18, rz);
        topBar.rotation.set(pitch, yaw, 0);
        topBar.material = railMat;
        railMeshes.push(topBar);

        const midBar = MeshBuilder.CreateBox("brMidRail", { width: 0.1, height: 0.1, depth: segLen + 0.15 }, scene);
        midBar.position.set(rx, my + 0.78, rz);
        midBar.rotation.set(pitch, yaw, 0);
        midBar.material = railMat;
        railMeshes.push(midBar);

        const post = MeshBuilder.CreateBox("brPost", { width: 0.14, height: 0.9, depth: 0.14 }, scene);
        post.position.set(a.x + a.rx * lat * side, a.y + 0.80, a.z + a.rz * lat * side);
        post.rotation.y = yaw;
        post.material = railMat;
        railMeshes.push(post);
      }
    }
    const mergedRails = Mesh.MergeMeshes(railMeshes, true, true, undefined, false, false);
    if (mergedRails) {
      mergedRails.name = `bridgeRails_${edge.id}`;
      mergedRails.material = railMat;
      mergedRails.receiveShadows = true;
      mergedRails.isPickable = false;
      mergedRails.freezeWorldMatrix();
      meshes.push(mergedRails);
    }
  }

  // 3) Reinforced concrete bridge piers & abutments grounded solidly into the river bed
  {
    const pierMeshes: Mesh[] = [];
    const numPiers = Math.max(3, Math.floor(edge.length / 46));
    for (let k = 0; k <= numPiers; k++) {
      const frac = k / numPiers;
      const s = samples[Math.min(n - 1, Math.round(frac * (n - 1)))];
      const groundY = Math.min(field.getTerrainHeight(s.x, s.z), -3);
      const topY = s.y - 1.85;
      const h = Math.max(6, topY - groundY + 4);
      const isAbutment = k === 0 || k === numPiers;

      if (isAbutment) {
        const abut = MeshBuilder.CreateBox("brAbutment", { width: deckHW * 2.35, height: h, depth: 7.5 }, scene);
        abut.position.set(s.x, topY - h * 0.5 + 1.5, s.z);
        abut.rotation.y = s.yaw;
        abut.material = concMat;
        pierMeshes.push(abut);
      } else {
        // Twin concrete pier columns + pier cap beam strictly below the concrete box-girder!
        const cap = MeshBuilder.CreateBox("brCap", { width: deckHW * 1.9, height: 1.35, depth: 2.5 }, scene);
        cap.position.set(s.x, topY - 0.55, s.z);
        cap.rotation.y = s.yaw;
        cap.material = concMat;
        pierMeshes.push(cap);

        for (const side of [-1, 1]) {
          const col = MeshBuilder.CreateCylinder("brPier", { diameter: 2.2, height: h, tessellation: 10 }, scene);
          col.position.set(
            s.x + s.rx * (deckHW * 0.52) * side,
            topY - h * 0.5,
            s.z + s.rz * (deckHW * 0.52) * side,
          );
          col.material = concMat;
          pierMeshes.push(col);
        }
      }
    }
    const mergedPiers = Mesh.MergeMeshes(pierMeshes, true, true, undefined, false, false);
    if (mergedPiers) {
      mergedPiers.name = `bridgePiers_${edge.id}`;
      mergedPiers.material = concMat;
      mergedPiers.receiveShadows = true;
      mergedPiers.isPickable = false;
      mergedPiers.freezeWorldMatrix();
      meshes.push(mergedPiers);
      shadowCasters.push(mergedPiers);
    }
  }

  // 4) Iconic 東河橋 twin red steel parabolic arch ribs + hangers + overhead struts!
  if (withRedArch) {
    const redMat = getBridgeArchRedMaterial(scene);
    const archParts: Mesh[] = [];
    const spanStart = Math.floor(n * 0.12);
    const spanEnd = Math.floor(n * 0.88);
    const spanCount = spanEnd - spanStart;
    const archRise = 17.5;

    for (let i = spanStart; i < spanEnd; i++) {
      const t0 = (i - spanStart) / spanCount;
      const t1 = (i + 1 - spanStart) / spanCount;
      const yOff0 = Math.sin(t0 * Math.PI) * archRise;
      const yOff1 = Math.sin(t1 * Math.PI) * archRise;
      const s0 = samples[i];
      const s1 = samples[i + 1];

      for (const side of [-1, 1]) {
        const lat = deckHW - 0.35;
        const p0 = new Vector3(s0.x + s0.rx * lat * side, s0.y + 0.4 + yOff0, s0.z + s0.rz * lat * side);
        const p1 = new Vector3(s1.x + s1.rx * lat * side, s1.y + 0.4 + yOff1, s1.z + s1.rz * lat * side);
        const seg = p1.subtract(p0);
        const len = seg.length();
        const mid = p0.add(p1).scale(0.5);
        const yaw = Math.atan2(seg.x, seg.z);
        const pitch = -Math.asin(Math.max(-0.99, Math.min(0.99, seg.y / (len || 1))));

        const rib = MeshBuilder.CreateBox("archRib", { width: 0.72, height: 0.92, depth: len + 0.25 }, scene);
        rib.position.copyFrom(mid);
        rib.rotation.set(pitch, yaw, 0);
        rib.material = redMat;
        archParts.push(rib);

        // Vertical hanger cables every 2 samples + steel gusset plates & cable anchor collars!
        if ((i - spanStart) % 2 === 0 && yOff0 > 1.8) {
          const hanger = MeshBuilder.CreateCylinder("archHanger", { diameter: 0.18, height: yOff0, tessellation: 8 }, scene);
          hanger.position.set(p0.x, s0.y + 0.4 + yOff0 * 0.5, p0.z);
          hanger.material = redMat;
          archParts.push(hanger);

          // Upper gusset collar at arch rib junction
          const topGusset = MeshBuilder.CreateBox("archGussetTop", { width: 0.92, height: 0.72, depth: 0.78 }, scene);
          topGusset.position.set(p0.x, s0.y + 0.4 + yOff0 - 0.18, p0.z);
          topGusset.rotation.y = s0.yaw;
          topGusset.material = redMat;
          archParts.push(topGusset);

          // Lower deck cable anchor socket
          const botAnchor = MeshBuilder.CreateBox("archAnchorBot", { width: 0.56, height: 0.65, depth: 0.56 }, scene);
          botAnchor.position.set(p0.x, s0.y + 0.62, p0.z);
          botAnchor.rotation.y = s0.yaw;
          botAnchor.material = redMat;
          archParts.push(botAnchor);
        }
      }

      // Steel deck expansion joints at bridge ends and arch springpoints
      if (i === spanStart || i === spanEnd - 1 || i === Math.floor((spanStart + spanEnd) * 0.5)) {
        const expJoint = MeshBuilder.CreateBox("bridgeExpJoint", { width: edge.asphaltHalfWidth * 2.02, height: 0.04, depth: 0.42 }, scene);
        expJoint.position.set(s0.x, s0.y + 0.045, s0.z);
        expJoint.rotation.y = s0.yaw;
        expJoint.material = railMat;
        expJoint.receiveShadows = true;
        expJoint.isPickable = false;
        expJoint.freezeWorldMatrix();
        meshes.push(expJoint);
      }

      // Overhead cross-bracing beams where arch clearance > 7.5 m (ample clearance for 4.6 m semi-trucks!)
      if ((i - spanStart) % 4 === 0 && yOff0 > 7.8) {
        const brace = MeshBuilder.CreateBox("archBrace", { width: (deckHW - 0.35) * 2, height: 0.55, depth: 0.55 }, scene);
        brace.position.set(s0.x, s0.y + 0.4 + yOff0, s0.z);
        brace.rotation.y = s0.yaw;
        brace.material = redMat;
        archParts.push(brace);
      }
    }

    const mergedArch = Mesh.MergeMeshes(archParts, true, true, undefined, false, false);
    if (mergedArch) {
      mergedArch.name = `dongheRedArch_${edge.id}`;
      mergedArch.material = redMat;
      mergedArch.receiveShadows = true;
      mergedArch.isPickable = false;
      mergedArch.freezeWorldMatrix();
      meshes.push(mergedArch);
      shadowCasters.push(mergedArch);
    }
  }

  return { meshes, shadowCasters };
}

/**
 * Build the complete 620 m drivable lighted mountain tunnel (`玉長隧道`):
 *  - Vaulted concrete interior tube (lower dado wall + bright arched ceiling + walkways)
 *  - Twin architectural concrete portals sealing the terrain cutout with ZERO clipping
 *  - Bilingual `玉長隧道 YUCHANG TUNNEL` & `限高 4.6m` clearance signage via `SignAtlas`
 *  - Emissive overhead ceiling lamps & wall reflector markers along the entire 620 m interior!
 */
export function buildTunnelBundle(
  scene: Scene,
  edge: RoadEdge,
): { meshes: Mesh[]; shadowCasters: Mesh[] } {
  const meshes: Mesh[] = [];
  const shadowCasters: Mesh[] = [];
  const samples = edge.samples;
  const n = samples.length;
  const vaultMat = getTunnelVaultMaterial(scene);
  const dadoMat = getTunnelDadoMaterial(scene);
  const lightMat = getTunnelLightMaterial(scene);
  const concMat = getBridgeConcreteMaterial(scene);
  const yellowMat = getRoadMarkingYellowMaterial(scene);

  const innerHW = 5.4;
  const walkwayIn = edge.asphaltHalfWidth;
  const archR = innerHW;
  const springY = 2.4;

  // 1) Vaulted upper concrete ceiling shell (horseshoe arch from springY to crown 7.8 m)
  {
    const segs = 10;
    const pos: number[] = [];
    const norm: number[] = [];
    const idx: number[] = [];
    const ringPts: [number, number][] = [];
    for (let k = 0; k <= segs; k++) {
      const a = Math.PI - (k / segs) * Math.PI; // left (-innerHW) over crown to right (+innerHW)
      ringPts.push([Math.cos(a) * archR, springY + Math.sin(a) * 4.1]);
    }
    const P = ringPts.length;
    for (let i = 0; i < n; i++) {
      const s = samples[i];
      for (let p = 0; p < P; p++) {
        const [lx, ly] = ringPts[p];
        pos.push(s.x + s.rx * lx, s.y + ly, s.z + s.rz * lx);
        // Inward-pointing normal toward tunnel center
        const nx = -lx;
        const ny = -(ly - springY);
        const nl = Math.hypot(nx, ny) || 1;
        norm.push((s.rx * nx) / nl, ny / nl, (s.rz * nx) / nl);
      }
      if (i < n - 1) {
        const a = i * P;
        const b = (i + 1) * P;
        for (let p = 0; p < P - 1; p++) {
          idx.push(a + p, a + p + 1, b + p + 1, a + p, b + p + 1, b + p);
        }
      }
    }
    const vault = new Mesh(`tunnelVault_${edge.id}`, scene);
    const vd = new VertexData();
    vd.positions = pos;
    vd.normals = norm;
    // Generate proper vault UVs so soot-stained concrete lining texture wraps along tunnel bore!
    const vaultUvs = new Float32Array((pos.length / 3) * 2);
    for (let i = 0; i < n; i++) {
      for (let p = 0; p < P; p++) {
        const vi = i * P + p;
        vaultUvs[vi * 2] = p / (P - 1);
        vaultUvs[vi * 2 + 1] = i / Math.max(1, n - 1);
      }
    }
    vd.uvs = vaultUvs;
    vd.indices = idx;
    vd.applyToMesh(vault, false);
    vault.material = vaultMat;
    vault.receiveShadows = true;
    vault.isPickable = false;
    vault.freezeWorldMatrix();
    meshes.push(vault);
  }

  // 2) Lower tiled concrete dado walls + emergency walkways (both sides)
  {
    const pos: number[] = [];
    const norm: number[] = [];
    const idx: number[] = [];
    const uvs: number[] = [];
    let vOff = 0;

    for (const side of [-1, 1] as const) {
      // Profile: road edge -> walkway curb -> inner wall bottom -> wall springline
      const prof: [number, number][] = [
        [side * walkwayIn, 0.0],
        [side * walkwayIn, 0.36],
        [side * innerHW, 0.36],
        [side * innerHW, springY + 0.05],
      ];
      const profV = [0.0, 0.16, 0.18, 1.0];
      const P = prof.length;
      for (let i = 0; i < n; i++) {
        const s = samples[i];
        for (let p = 0; p < P; p++) {
          const [lx, ly] = prof[p];
          pos.push(s.x + s.rx * lx, s.y + ly, s.z + s.rz * lx);
          norm.push(-s.rx * side * 0.85, 0.45, -s.rz * side * 0.85);
          uvs.push(s.s * 0.09, profV[p]);
        }
        if (i < n - 1) {
          const a = vOff + i * P;
          const b = vOff + (i + 1) * P;
          for (let p = 0; p < P - 1; p++) {
            if (side === 1) idx.push(a + p, b + p, b + p + 1, a + p, b + p + 1, a + p + 1);
            else idx.push(a + p, a + p + 1, b + p + 1, a + p, b + p + 1, b + p);
          }
        }
      }
      vOff += n * P;
    }

    const dado = new Mesh(`tunnelDado_${edge.id}`, scene);
    const vd = new VertexData();
    vd.positions = pos;
    vd.normals = norm;
    vd.uvs = uvs;
    vd.indices = idx;
    vd.applyToMesh(dado, false);
    dado.material = dadoMat;
    dado.receiveShadows = true;
    dado.isPickable = false;
    dado.freezeWorldMatrix();
    meshes.push(dado);
  }

  // 3) Emissive overhead ceiling lights (twin rows every 22 m) + yellow reflective wall markers
  {
    const lampParts: Mesh[] = [];
    const markerParts: Mesh[] = [];
    const poolParts: Mesh[] = [];
    const poolMat = getTunnelLightPoolMaterial(scene);
    for (let s = 14; s < edge.length - 12; s += 22) {
      const idxS = Math.min(n - 1, Math.round((s / edge.length) * (n - 1)));
      const samp = samples[idxS];
      for (const side of [-1, 1]) {
        const lamp = MeshBuilder.CreateBox("tLamp", { width: 0.45, height: 0.16, depth: 3.4 }, scene);
        lamp.position.set(
          samp.x + samp.rx * 2.2 * side,
          samp.y + 6.0,
          samp.z + samp.rz * 2.2 * side,
        );
        lamp.rotation.y = samp.yaw;
        lamp.material = lightMat;
        lampParts.push(lamp);

        const marker = MeshBuilder.CreateBox("tMarker", { width: 0.12, height: 0.55, depth: 0.4 }, scene);
        marker.position.set(
          samp.x + samp.rx * (innerHW - 0.08) * side,
          samp.y + 1.15,
          samp.z + samp.rz * (innerHW - 0.08) * side,
        );
        marker.rotation.y = samp.yaw;
        marker.material = yellowMat;
        markerParts.push(marker);
      }
      // Warm sodium pool spilling onto the roadway beneath this lamp station
      const pool = MeshBuilder.CreateGround("tLightPool", { width: 9.6, height: 12.5 }, scene);
      pool.position.set(samp.x, samp.y + 0.07, samp.z);
      pool.rotation.y = samp.yaw;
      pool.material = poolMat;
      poolParts.push(pool);
    }
    const mergedLamps = Mesh.MergeMeshes(lampParts, true, true, undefined, false, false);
    if (mergedLamps) {
      mergedLamps.name = `tunnelLights_${edge.id}`;
      mergedLamps.material = lightMat;
      mergedLamps.isPickable = false;
      mergedLamps.freezeWorldMatrix();
      meshes.push(mergedLamps);
    }
    const mergedMarkers = Mesh.MergeMeshes(markerParts, true, true, undefined, false, false);
    if (mergedMarkers) {
      mergedMarkers.name = `tunnelMarkers_${edge.id}`;
      mergedMarkers.material = yellowMat;
      mergedMarkers.isPickable = false;
      mergedMarkers.freezeWorldMatrix();
      meshes.push(mergedMarkers);
    }
    const mergedPools = Mesh.MergeMeshes(poolParts, true, true, undefined, false, false);
    if (mergedPools) {
      mergedPools.name = `tunnelLightPools_${edge.id}`;
      mergedPools.material = poolMat;
      mergedPools.isPickable = false;
      mergedPools.receiveShadows = false;
      mergedPools.freezeWorldMatrix();
      meshes.push(mergedPools);
    }
  }

  // 4) Twin Architectural Concrete Portals (West & East) sealing terrain aperture cleanly + bilingual signage
  const signAtlas = SignAtlas.forScene(scene);
  const portalEndpoints = [
    { label: "west", samp: samples[0], outYaw: Math.atan2(-samples[0].tx, -samples[0].tz) },
    { label: "east", samp: samples[n - 1], outYaw: samples[n - 1].yaw },
  ];

  for (const ep of portalEndpoints) {
    const s = ep.samp;
    const outFwdX = Math.sin(ep.outYaw);
    const outFwdZ = Math.cos(ep.outYaw);
    const r = worldRightFromYaw(ep.outYaw);
    const portalParts: Mesh[] = [];

    // Left & right thick concrete portal piers + wing walls extending into mountain slope
    for (const side of [-1, 1]) {
      const pier = MeshBuilder.CreateBox("pPier", { width: 8.5, height: 18.0, depth: 11.0 }, scene);
      pier.position.set(
        s.x + r.x * (innerHW + 4.15) * side - outFwdX * 3.5,
        s.y + 8.0,
        s.z + r.z * (innerHW + 4.15) * side - outFwdZ * 3.5,
      );
      pier.rotation.y = ep.outYaw;
      pier.material = concMat;
      portalParts.push(pier);

      // Phase 14 gate: flush root buttress matching the headwall plane eliminates the old
      // sharp vertical brightness step where the rotated wing wall met the portal face.
      const wingRoot = MeshBuilder.CreateBox("pWingRoot", { width: 3.0, height: 10.8, depth: 3.4 }, scene);
      wingRoot.position.set(
        s.x + r.x * (innerHW + 3.55) * side + outFwdX * 1.35,
        s.y + 3.1,
        s.z + r.z * (innerHW + 3.55) * side + outFwdZ * 1.35,
      );
      wingRoot.rotation.y = ep.outYaw;
      wingRoot.material = concMat;
      portalParts.push(wingRoot);

      // Approach retaining wing wall (near-parallel to portal, seated into the earthwork berm)
      const wing = MeshBuilder.CreateBox("pWing", { width: 2.2, height: 8.8, depth: 18.0 }, scene);
      wing.position.set(
        s.x + r.x * (innerHW + 3.4) * side + outFwdX * 10.2,
        s.y + 2.55,
        s.z + r.z * (innerHW + 3.4) * side + outFwdZ * 10.2,
      );
      wing.rotation.y = ep.outYaw + side * 0.055;
      wing.material = concMat;
      portalParts.push(wing);

      // Phase 14 gate: earthwork/retaining berm mass seating the wing wall into the cut slope.
      for (const [bw, bh, bd, bLat, bOut, bY] of [
        [8.6, 9.5, 23.0, 12.6, 10.2, 1.9],
        [7.4, 7.2, 19.0, 17.2, 11.6, 3.1],
        [6.0, 4.4, 10.0, 10.4, 2.6, 0.5],
      ] as [number, number, number, number, number, number][]) {
        const berm = MeshBuilder.CreateBox("pWingBerm", { width: bw, height: bh, depth: bd }, scene);
        berm.position.set(
          s.x + r.x * (innerHW + bLat) * side + outFwdX * bOut,
          s.y + bY,
          s.z + r.z * (innerHW + bLat) * side + outFwdZ * bOut,
        );
        berm.rotation.y = ep.outYaw;
        berm.material = concMat;
        portalParts.push(berm);
      }
    }

    // Heavy concrete portal lintel & stepped rockfall catchment parapet sealing mountain hillside cleanly!
    const headwall = MeshBuilder.CreateBox("pHead", { width: (innerHW + 8.6) * 2, height: 11.4, depth: 13.0 }, scene);
    headwall.position.set(
      s.x - outFwdX * 4.2,
      s.y + 11.8,
      s.z - outFwdZ * 4.2,
    );
    headwall.rotation.y = ep.outYaw;
    headwall.material = concMat;
    portalParts.push(headwall);

    // Projecting architectural concrete arch collar hood framing tunnel mouth + upper rockfall catchment coping!
    const collarHood = MeshBuilder.CreateBox("pCollarHood", { width: (innerHW + 1.8) * 2, height: 1.45, depth: 3.6 }, scene);
    collarHood.position.set(s.x + outFwdX * 2.1, s.y + 6.95, s.z + outFwdZ * 2.1);
    collarHood.rotation.y = ep.outYaw;
    collarHood.material = concMat;
    portalParts.push(collarHood);

    const catchCoping = MeshBuilder.CreateBox("pCatchCoping", { width: (innerHW + 9.0) * 2, height: 1.15, depth: 2.4 }, scene);
    catchCoping.position.set(s.x + outFwdX * 2.2, s.y + 17.6, s.z + outFwdZ * 2.2);
    catchCoping.rotation.y = ep.outYaw;
    catchCoping.material = concMat;
    portalParts.push(catchCoping);

    // Concrete collar sleeve extending 18 m INSIDE the portal so terrain cutout edges are 100% sealed!
    const collarRoof = MeshBuilder.CreateBox("pCollarRoof", { width: 22.0, height: 6.5, depth: 26.0 }, scene);
    collarRoof.position.set(s.x - outFwdX * 14.0, s.y + 9.8, s.z - outFwdZ * 14.0);
    collarRoof.rotation.y = ep.outYaw;
    collarRoof.material = concMat;
    portalParts.push(collarRoof);

    const mergedPortal = Mesh.MergeMeshes(portalParts, true, true, undefined, false, false);
    if (mergedPortal) {
      mergedPortal.name = `tunnelPortal_${ep.label}`;
      mergedPortal.material = concMat;
      mergedPortal.receiveShadows = true;
      mergedPortal.isPickable = false;
      mergedPortal.freezeWorldMatrix();
      meshes.push(mergedPortal);
      shadowCasters.push(mergedPortal);
    }

    // Phase-5c brow skirt: sloped rock apron from the lintel top back into the
    // hillside, sealing the jagged triangulation/shadow seam where the graded
    // terrain brow meets the concrete headwall (visible sawtooth in p5b).
    {
      const prof: [number, number, number][] = [ // [distAlongOutFwd, yOff, halfWidth]
        [2.6, 16.9, (innerHW + 8.8)],
        [-2.0, 19.2, (innerHW + 9.6)],
        [-7.0, 22.0, (innerHW + 10.2)],
        [-13.0, 26.0, (innerHW + 10.8)],
        [-20.0, 31.0, (innerHW + 11.4)],
      ];
      const spos: number[] = [], snorm: number[] = [], suv: number[] = [], sidx: number[] = [];
      const nLen = Math.hypot(0.55, 1);
      for (let i = 0; i < prof.length; i++) {
        const [dOut, yOff, hw2] = prof[i];
        for (const side2 of [-1, 1] as const) {
          spos.push(
            s.x + r.x * hw2 * side2 + outFwdX * dOut,
            s.y + yOff,
            s.z + r.z * hw2 * side2 + outFwdZ * dOut,
          );
          snorm.push((-outFwdX * 0.55) / nLen, 1 / nLen, (-outFwdZ * 0.55) / nLen);
          suv.push(side2 * 0.5 + 0.5, -dOut * 0.08);
        }
        if (i < prof.length - 1) {
          const a = i * 2;
          sidx.push(a, a + 1, a + 3, a, a + 3, a + 2);
        }
      }
      const skirt = new Mesh(`tunnelBrowSkirt_${ep.label}`, scene);
      const svd = new VertexData();
      svd.positions = spos; svd.normals = snorm; svd.uvs = suv; svd.indices = sidx;
      svd.applyToMesh(skirt, false);
      skirt.material = rockMaterial(scene, "portalBrowRock");
      skirt.receiveShadows = true;
      skirt.isPickable = false;
      skirt.freezeWorldMatrix();
      meshes.push(skirt);
    }

    // Yellow-and-black hazard chevron approach panels flanking both portal jambs + approach rumble strips!
    const chevMat = getHazardChevronMaterial(scene);
    const chevParts: Mesh[] = [];
    for (const side of [-1, 1]) {
      const jamb = MeshBuilder.CreateBox("pChev", { width: 1.35, height: 3.8, depth: 0.18 }, scene);
      jamb.position.set(
        s.x + r.x * (innerHW + 0.65) * side + outFwdX * 2.55,
        s.y + 2.05,
        s.z + r.z * (innerHW + 0.65) * side + outFwdZ * 2.55,
      );
      jamb.rotation.y = ep.outYaw;
      jamb.material = chevMat;
      chevParts.push(jamb);
    }
    // Raised yellow approach rumble strips 14m, 22m, 30m before portal mouth
    for (const distOut of [14, 22, 30]) {
      const strip = MeshBuilder.CreateBox("pRumble", { width: edge.asphaltHalfWidth * 1.92, height: 0.03, depth: 0.45 }, scene);
      strip.position.set(s.x + outFwdX * distOut, s.y + 0.04, s.z + outFwdZ * distOut);
      strip.rotation.y = ep.outYaw;
      strip.material = chevMat;
      chevParts.push(strip);
    }
    const mergedChev = Mesh.MergeMeshes(chevParts, true, true, undefined, false, false);
    if (mergedChev) {
      mergedChev.name = `tunnelHazard_${ep.label}`;
      mergedChev.material = chevMat;
      mergedChev.receiveShadows = true;
      mergedChev.isPickable = false;
      mergedChev.freezeWorldMatrix();
      meshes.push(mergedChev);
    }

    // Illuminated green overhead lane-open arrow signs (台灣隧道車道管制綠箭頭) over both lanes!
    const laneArrowMat = getTunnelLaneArrowMaterial(scene);
    const arrowParts: Mesh[] = [];
    for (const side of [-1, 1]) {
      const box = MeshBuilder.CreatePlane("pLaneArrow", { width: 0.95, height: 0.95 }, scene);
      box.position.set(
        s.x + r.x * (edge.asphaltHalfWidth * 0.48) * side + outFwdX * 3.92,
        s.y + 6.92,
        s.z + r.z * (edge.asphaltHalfWidth * 0.48) * side + outFwdZ * 3.92,
      );
      box.rotation.y = ep.outYaw + Math.PI;
      box.material = laneArrowMat;
      arrowParts.push(box);
    }
    const mergedArrows = Mesh.MergeMeshes(arrowParts, true, true, undefined, false, false);
    if (mergedArrows) {
      mergedArrows.name = `tunnelLaneArrows_${ep.label}`;
      mergedArrows.material = laneArrowMat;
      mergedArrows.isPickable = false;
      mergedArrows.freezeWorldMatrix();
      meshes.push(mergedArrows);
    }

    // Bilingual Tunnel Portal Header Sign (`玉長隧道 YUCHANG TUNNEL · 620m`) mounted proudly on front of headwall face!
    const signFace = MeshBuilder.CreatePlane(`tunnelSign_${ep.label}`, { width: 7.6, height: 1.85 }, scene);
    signFace.position.set(
      s.x + outFwdX * 2.42,
      s.y + 10.6,
      s.z + outFwdZ * 2.42,
    );
    signFace.rotation.y = ep.outYaw + Math.PI;
    signAtlas.applyHighwaySign(signFace, ["玉長隧道 620m"], "YUCHANG TUNNEL · 台30線");
    signFace.isPickable = false;
    signFace.freezeWorldMatrix();
    meshes.push(signFace);

    // Yellow-black Clearance Sign (`限高 4.6m`) centered on the projecting arch collar hood
    const clearSign = MeshBuilder.CreatePlane(`tunnelClear_${ep.label}`, { width: 3.1, height: 0.96 }, scene);
    clearSign.position.set(
      s.x + outFwdX * 3.94,
      s.y + 6.95,
      s.z + outFwdZ * 3.94,
    );
    clearSign.rotation.y = ep.outYaw + Math.PI;
    signAtlas.applyShopSign(clearSign, "限高 4.6m", "#f2c12e", "#111111");
    clearSign.isPickable = false;
    clearSign.freezeWorldMatrix();
    meshes.push(clearSign);
  }

  return { meshes, shadowCasters };
}

/**
 * Build the iconic offshore `三仙台` (Sanxiantai) 8-arch footbridge reaching from the
 * Chenggong coastal terrace across the Pacific surf to the rocky offshore islet!
 */
export function buildSanxiantaiBridge(
  scene: Scene,
  startX: number,
  z: number,
): { meshes: Mesh[]; shadowCasters: Mesh[] } {
  const concMat = getBridgeConcreteMaterial(scene);
  const parts: Mesh[] = [];
  const numArches = 8;
  const spanPerArch = 21.5;

  for (let a = 0; a < numArches; a++) {
    const x0 = startX + a * spanPerArch;
    const x1 = x0 + spanPerArch;
    const archPeak = 5.2 + (a % 2) * 1.4;

    // Pier column
    const pier = MeshBuilder.CreateBox("sxtPier", { width: 1.8, height: 10, depth: 2.4 }, scene);
    pier.position.set(x0, 1.5, z);
    pier.material = concMat;
    parts.push(pier);

    // Stepped arch deck segments (Phase 7: 4 steps keeps 8 arches well under 500 tris)
    const steps = 4;
    for (let k = 0; k < steps; k++) {
      const t0 = k / steps;
      const t1 = (k + 1) / steps;
      const px0 = x0 + t0 * spanPerArch;
      const px1 = x0 + t1 * spanPerArch;
      const py0 = 2.6 + Math.sin(t0 * Math.PI) * archPeak;
      const py1 = 2.6 + Math.sin(t1 * Math.PI) * archPeak;
      const len = Math.hypot(px1 - px0, py1 - py0);
      const tilt = Math.atan2(py1 - py0, px1 - px0);

      const seg = MeshBuilder.CreateBox("sxtArchSeg", { width: len + 0.3, height: 0.75, depth: 2.4 }, scene);
      seg.position.set((px0 + px1) * 0.5, (py0 + py1) * 0.5, z);
      seg.rotation.z = tilt;
      seg.material = concMat;
      parts.push(seg);
    }
    if (a === numArches - 1) {
      const endPier = MeshBuilder.CreateBox("sxtEndPier", { width: 1.8, height: 10, depth: 2.4 }, scene);
      endPier.position.set(x1, 1.5, z);
      endPier.material = concMat;
      parts.push(endPier);
    }
  }

  const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false);
  if (!merged) return { meshes: [], shadowCasters: [] };
  merged.name = "landmark_sanxiantaiBridge";
  merged.material = concMat;
  merged.receiveShadows = true;
  merged.isPickable = false;
  merged.freezeWorldMatrix();
  return { meshes: [merged], shadowCasters: [merged] };
}
