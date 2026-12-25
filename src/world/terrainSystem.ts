import {
  Scene,
  Mesh,
  VertexData,
  StandardMaterial,
  MaterialPluginBase,
  Texture,
  DynamicTexture,
  Color3,
  UniformBuffer,
  MaterialDefines,
  VertexBuffer,
} from "@babylonjs/core";
import { IS_LOW, IS_AA_MODE } from "../quality";
import { attachM13TriplanarCoastalToMaterial } from "../rendering/m13AaRuntime";
import { MaterialRegistry } from "../engine/materialRegistry";
import { resolveAssetUrl } from "../engine/assetManager";
import type { TerrainField } from "./terrainField";

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Generate seamless humid subtropical undergrowth / forest floor texture (512x512). */
function createSubtropicalGrassTexture(scene: Scene): DynamicTexture {
  const S = 512;
  const tex = new DynamicTexture("terrainSubtropicalGrassTex", { width: 256, height: 256 }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.scale(0.5, 0.5);
  const r = mulberry32(42119);

  // Humid desaturated East Taiwan jungle foliage & undergrowth base (never neon lawn!)
  ctx.fillStyle = "#2d4528";
  ctx.fillRect(0, 0, S, S);

  const drawWrappedDisc = (cx: number, cy: number, rad: number, color: string) => {
    ctx.fillStyle = color;
    for (const ox of [-S, 0, S]) {
      for (const oy of [-S, 0, S]) {
        const px = cx + ox;
        const py = cy + oy;
        if (px + rad < 0 || px - rad > S || py + rad < 0 || py - rad > S) continue;
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };

  // Shaded humus & fern hollows
  for (let i = 0; i < 260; i++) {
    drawWrappedDisc(r() * S, r() * S, 8 + r() * 20, "rgba(22, 34, 19, 0.42)");
  }
  // Varied humid subtropical vegetation tones (deep olive, fern, moss, dry leaf litter)
  const palette = [
    "rgba(44, 72, 36, 0.56)",
    "rgba(56, 84, 42, 0.50)",
    "rgba(36, 60, 32, 0.54)",
    "rgba(72, 92, 46, 0.36)",
    "rgba(78, 66, 44, 0.24)",
  ];
  for (let i = 0; i < 820; i++) {
    drawWrappedDisc(r() * S, r() * S, 4 + r() * 14, palette[Math.floor(r() * palette.length)]);
  }
  // Fine blade & litter speckle
  for (let i = 0; i < 4200; i++) {
    const x = r() * S, y = r() * S;
    ctx.fillStyle = r() > 0.45 ? "rgba(86, 114, 54, 0.26)" : "rgba(26, 36, 20, 0.28)";
    ctx.fillRect(x, y, 2, 2);
  }

  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = IS_LOW ? 2 : 8;
  tex.update();
  return tex;
}

/** Generate seamless red-brown Taiwanese laterite soil & weathered roadside earth (512x512). */
function createLateriteSoilTexture(scene: Scene): DynamicTexture {
  const S = 512;
  const tex = new DynamicTexture("terrainLateriteSoilTex", { width: 256, height: 256 }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.scale(0.5, 0.5);
  const r = mulberry32(61543);

  ctx.fillStyle = "#6c523c";
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 360; i++) {
    const x = r() * S, y = r() * S, rad = 6 + r() * 24;
    ctx.fillStyle = r() > 0.5 ? "rgba(86, 58, 38, 0.32)" : "rgba(128, 98, 70, 0.28)";
    ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill();
  }
  // Pebbles, roots, eroded clay grit
  for (let i = 0; i < 5400; i++) {
    const x = r() * S, y = r() * S;
    const rad = 1 + r() * 2.8;
    ctx.fillStyle = r() > 0.65 ? "rgba(148,138,124,0.34)" : "rgba(44,32,22,0.36)";
    ctx.fillRect(x, y, rad, rad);
  }
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = IS_LOW ? 2 : 8;
  tex.update();
  return tex;
}

/** Generate authentic dark grey East Taiwan coastal cobble & river gravel texture (512x512). */
function createCoastalCobbleTexture(scene: Scene): DynamicTexture {
  const S = 512;
  const tex = new DynamicTexture("terrainCoastalCobbleTex", { width: 256, height: 256 }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.scale(0.5, 0.5);
  const r = mulberry32(99103);

  // Dark basaltic Pacific sand & grey slate silt base (authentic Qixingtan / Shitiping / Donghe beaches!)
  ctx.fillStyle = "#4d5154";
  ctx.fillRect(0, 0, S, S);

  // Rounded dark grey, slate, and occasional pale quartz river/ocean cobbles
  const cobbleCols = ["#3a3e42", "#595e62", "#686c6e", "#45494d", "#7a7d7b", "#2f3337"];
  const drawWrapped = (cx: number, cy: number, rx: number, ry: number, ang: number, col: string) => {
    ctx.fillStyle = col;
    for (const ox of [-S, 0, S]) {
      for (const oy of [-S, 0, S]) {
        const px = cx + ox, py = cy + oy;
        if (px + rx < 0 || px - rx > S || py + ry < 0 || py - ry > S) continue;
        ctx.beginPath();
        ctx.ellipse(px, py, rx, ry, ang, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };
  for (let i = 0; i < 2400; i++) {
    const cx = r() * S, cy = r() * S;
    const rx = 2.2 + r() * 6.5;
    const ry = rx * (0.55 + r() * 0.42);
    const col = cobbleCols[Math.floor(r() * cobbleCols.length)];
    drawWrapped(cx, cy, rx, ry, r() * Math.PI, col);
  }
  // Fine wet-pebble glint highlights
  for (let i = 0; i < 1600; i++) {
    ctx.fillStyle = "rgba(195,202,208,0.22)";
    ctx.fillRect(r() * S, r() * S, 2, 2);
  }

  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = IS_LOW ? 2 : 8;
  tex.update();
  return tex;
}

/**
 * Phase-5c seamless rock normal maps (main strata/fracture relief + fine
 * aggregate detail) derived from wrapped procedural height canvases. Sampled
 * triplanar in the splat shader so cliffs get real facet shading instead of
 * flat smooth normals, at zero extra draw calls.
 */
function createRockNormalTexture(scene: Scene, name: string, seed: number, strata: boolean, strength: number): DynamicTexture {
  const S = 256;
  const r = mulberry32(seed);
  const hCanvas = document.createElement("canvas");
  hCanvas.width = S; hCanvas.height = S;
  const hctx = hCanvas.getContext("2d", { willReadFrequently: true })!;
  hctx.fillStyle = "#808080";
  hctx.fillRect(0, 0, S, S);
  const wrapped = (fn: (x: number, y: number) => void) => {
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) fn(ox, oy);
  };
  if (strata) {
    // Sedimentary bedding: soft horizontal strata steps (tile-safe in Y by
    // using an integer number of sine periods across the tile).
    for (let y = 0; y < S; y++) {
      const band = 0.5 + 0.5 * Math.sin((y / S) * Math.PI * 2 * 9 + Math.sin(y * 0.22) * 0.7);
      const v = 96 + Math.round(band * 64);
      hctx.fillStyle = `rgb(${v},${v},${v})`;
      hctx.fillRect(0, y, S, 1);
    }
  }
  // Fractured facets / aggregate blotches, drawn wrapped so the tile seams.
  const blotches = strata ? 240 : 900;
  for (let i = 0; i < blotches; i++) {
    const cx = r() * S, cy = r() * S;
    const rad = strata ? 3 + r() * 15 : 1.0 + r() * 3.0;
    const v = 70 + Math.round(r() * 115);
    hctx.fillStyle = `rgba(${v},${v},${v},${strata ? 0.30 : 0.55})`;
    const ry = rad * (0.45 + r() * 0.5);
    const ang = r() * Math.PI;
    wrapped((ox, oy) => {
      const px = cx + ox, py = cy + oy;
      if (px + rad < 0 || px - rad > S || py + rad < 0 || py - rad > S) return;
      hctx.beginPath();
      hctx.ellipse(px, py, rad, ry, ang, 0, Math.PI * 2);
      hctx.fill();
    });
  }
  if (strata) { // dark fracture cracks
    hctx.strokeStyle = "rgba(38,38,38,0.55)";
    hctx.lineWidth = 1.6;
    for (let i = 0; i < 90; i++) {
      let x = r() * S, y = r() * S;
      hctx.beginPath(); hctx.moveTo(x, y);
      for (let k = 0; k < 4; k++) { x += (r() - 0.5) * 60; y += (r() - 0.5) * 34; hctx.lineTo(x, y); }
      hctx.stroke();
    }
  }
  const img = hctx.getImageData(0, 0, S, S).data;
  const lum = new Float32Array(S * S);
  for (let i = 0; i < S * S; i++) lum[i] = img[i * 4] / 255;
  const out = new Uint8ClampedArray(S * S * 4);
  for (let y = 0; y < S; y++) {
    const ym = ((y - 1 + S) % S) * S, y0 = y * S, yp = ((y + 1) % S) * S;
    for (let x = 0; x < S; x++) {
      const xm = (x - 1 + S) % S, xp = (x + 1) % S;
      const dx = (lum[y0 + xp] - lum[y0 + xm]) * strength;
      const dy = (lum[yp + x] - lum[ym + x]) * strength;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const o = (y0 + x) * 4;
      out[o] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      out[o + 1] = Math.round((dy * inv * 0.5 + 0.5) * 255);
      out[o + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      out[o + 3] = 255;
    }
  }
  const tex = new DynamicTexture(name, { width: S, height: S }, scene, true);
  tex.getContext()!.putImageData(new ImageData(out, S, S), 0, 0);
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.gammaSpace = false;
  tex.anisotropicFilteringLevel = IS_LOW ? 2 : 8;
  tex.update();
  return tex;
}

/**
 * Phase 9 Shared 4-Channel Triplanar Terrain Splatmap MaterialPlugin on StandardMaterial:
 *  - R (grass): coastal grass/scrub PBR albedo/normal with subtropical canopy shading
 *  - G (rock):  true 3-axis triplanar fractured East Taiwan slate/basalt PBR
 *               albedo + normal + ORM on steep cliff slopes > 38 deg (zero UV stretch)
 *  - B (paddy): Chishang / Huadong Rift Valley rice-paddy patchwork PBR (flooded/golden/emerald)
 *               with aerial perspective, sunlit variation and subtle water sheen
 *  - A (road):  smooth asphalt/gravel road-bed & shoulder transition skirt PBR
 * ONE shared material across all terrain chunks, LOD ring and distant mountain super-chunks.
 */
class TaiwanTerrainSplatPlugin extends MaterialPluginBase {
  private readonly grassTex: Texture;
  private readonly paddyTex: Texture;
  private readonly rockTex: Texture;
  private readonly roadTex: Texture;
  private readonly rockNormalTex: Texture;
  private readonly rockOrmTex: Texture;
  private readonly roadNormalTex: Texture;
  private readonly sceneRef: Scene;

  constructor(
    scene: Scene,
    material: StandardMaterial,
    textures: {
      grass: Texture;
      paddy: Texture;
      rock: Texture;
      road: Texture;
      rockNormal: Texture;
      rockOrm: Texture;
      roadNormal: Texture;
    },
  ) {
    super(material, "TaiwanTerrainQuadPbrSplat", 200, { TAIWAN_TERRAIN_SPLAT: true });
    this.sceneRef = scene;
    this.grassTex = textures.grass;
    this.paddyTex = textures.paddy;
    this.rockTex = textures.rock;
    this.roadTex = textures.road;
    this.rockNormalTex = textures.rockNormal;
    this.rockOrmTex = textures.rockOrm;
    this.roadNormalTex = textures.roadNormal;
    this._enable(true);
  }

  prepareDefines(defines: MaterialDefines): void {
    defines["TAIWAN_TERRAIN_SPLAT"] = true;
  }

  getClassName(): string {
    return "TaiwanTerrainSplatPlugin";
  }

  getSamplers(samplers: string[]): void {
    samplers.push(
      "uGrassSampler", "uPaddySampler", "uRockSampler", "uRoadSampler",
      "uRockNormalSampler", "uRockOrmSampler", "uRoadNormalSampler",
    );
  }

  getUniforms() {
    return {
      ubo: [
        { name: "uHazeColor", size: 3, type: "vec3" },
        { name: "uTime", size: 1, type: "float" },
        { name: "uDayFill", size: 1, type: "float" },
      ],
      fragment: `
        #ifdef TAIWAN_TERRAIN_SPLAT
          uniform vec3 uHazeColor;
          uniform float uTime;
          uniform float uDayFill;
        #endif
      `,
    };
  }

  bindForSubMesh(uniformBuffer: UniformBuffer): void {
    const fc = this.sceneRef.fogColor ?? new Color3(0.68, 0.78, 0.86);
    uniformBuffer.updateColor3("uHazeColor", fc);
    uniformBuffer.updateFloat("uTime", performance.now() / 1000);
    const dayFill = (this.sceneRef as unknown as { __ttsDayFill?: number }).__ttsDayFill ?? 1;
    uniformBuffer.updateFloat("uDayFill", dayFill);
    const eff = this._material.getEffect();
    if (eff) {
      eff.setTexture("uGrassSampler", this.grassTex);
      eff.setTexture("uPaddySampler", this.paddyTex);
      eff.setTexture("uRockSampler", this.rockTex);
      eff.setTexture("uRoadSampler", this.roadTex);
      eff.setTexture("uRockNormalSampler", this.rockNormalTex);
      eff.setTexture("uRockOrmSampler", this.rockOrmTex);
      eff.setTexture("uRoadNormalSampler", this.roadNormalTex);
    }
  }

  getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType !== "fragment") return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
        #ifdef TAIWAN_TERRAIN_SPLAT
          uniform sampler2D uGrassSampler;
          uniform sampler2D uPaddySampler;
          uniform sampler2D uRockSampler;
          uniform sampler2D uRoadSampler;
          uniform sampler2D uRockNormalSampler;
          uniform sampler2D uRockOrmSampler;
          uniform sampler2D uRoadNormalSampler;

          float ttsHash21(vec2 p) {
            p = fract(p * vec2(123.34, 456.21));
            p += dot(p, p + 45.32);
            return fract(p.x * p.y);
          }

          float ttsNoise2(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            float a = ttsHash21(i);
            float b = ttsHash21(i + vec2(1.0, 0.0));
            float c = ttsHash21(i + vec2(0.0, 1.0));
            float d = ttsHash21(i + vec2(1.0, 1.0));
            return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
          }

          // True 3-axis triplanar sampling (kills ALL cliff & tunnel-wall UV stretching)
          vec3 ttsTriplanar(sampler2D samp, vec3 wPos, vec3 wNorm, float scale) {
            vec3 bw = pow(abs(wNorm), vec3(4.5));
            bw /= max(bw.x + bw.y + bw.z, 0.0001);
            vec3 cx = texture2D(samp, wPos.zy * scale).rgb;
            vec3 cy = texture2D(samp, wPos.xz * scale).rgb;
            vec3 cz = texture2D(samp, wPos.xy * scale).rgb;
            return cx * bw.x + cy * bw.y + cz * bw.z;
          }

          // Triplanar world-space normal reconstruction (whiteout-flavoured)
          vec3 ttsTriplanarNormal(sampler2D samp, vec3 wPos, vec3 wNorm, float scale) {
            vec3 bw = pow(abs(wNorm), vec3(4.5));
            bw /= max(bw.x + bw.y + bw.z, 0.0001);
            vec3 nx = texture2D(samp, wPos.zy * scale).xyz * 2.0 - 1.0;
            vec3 ny = texture2D(samp, wPos.xz * scale).xyz * 2.0 - 1.0;
            vec3 nz = texture2D(samp, wPos.xy * scale).xyz * 2.0 - 1.0;
            vec3 ax = vec3(nx.z, nx.y, nx.x);
            vec3 ay = vec3(ny.x, ny.z, ny.y);
            vec3 az = vec3(nz.x, nz.y, nz.z);
            if (dot(ax, wNorm) < 0.0) ax = -ax;
            if (dot(ay, wNorm) < 0.0) ay = -ay;
            if (dot(az, wNorm) < 0.0) az = -az;
            return normalize(ax * bw.x + ay * bw.y + az * bw.z);
          }

          // Anti-tiling dual-scale rotated planar sample
          vec2 ttsRotate2(vec2 p, float a) {
            float c = cos(a), s = sin(a);
            return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
          }
          vec3 ttsNoTilePlanar(sampler2D samp, vec2 xz, float sNear, float sFar, float macroMix) {
            mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
            vec3 a = texture2D(samp, xz * sNear).rgb;
            vec3 b = texture2D(samp, (rot * xz) * sFar + vec2(0.37, 0.19)).rgb;
            return mix(a, b, 0.30 + 0.32 * macroMix);
          }

          // WP16.1c: 3-octave world-space subtropical canopy micro-relief
          // (16 m / 48 m / 140 m wavelengths, zero extra textures/samplers).
          float ttsCanopyOctaves(vec2 p) {
            float c16 = ttsNoise2(p * (1.0 / 16.0) + vec2(3.7, -1.9));
            float c48 = ttsNoise2(p * (1.0 / 48.0) + vec2(-6.3, 4.1));
            float c140 = ttsNoise2(p * (1.0 / 140.0) + vec2(9.1, 2.7));
            return c16 * 0.50 + c48 * 0.32 + c140 * 0.18;
          }
        #endif
      `,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
        #ifdef TAIWAN_TERRAIN_SPLAT
          // Vertex splat channels: R=coastal grass, G=cliff rock/shore, B=rice paddy, A=road-bed skirt
          vec4 splatW = vec4(0.72, 0.05, 0.08, 0.15);
          #ifdef VERTEXCOLOR
            splatW = vColor;
          #endif
          float wSum = max(splatW.r + splatW.g + splatW.b + splatW.a, 0.001);
          splatW /= wSum;

          vec3 wN = normalize(normalW);
          vec2 wXZ = vPositionW.xz;
          float yH = vPositionW.y;
          float slopeDeg = degrees(acos(clamp(wN.y, 0.0, 1.0)));

          // 4-octave world-space 2D macro variation (no elevation-periodic stripes)
          float macroVLo = ttsNoise2(wXZ * 0.00055 + vec2(-7.3, 5.1));
          float macroLo = ttsNoise2(wXZ * 0.0024 + vec2(2.1, -3.7));
          float macroMd = ttsNoise2(wXZ * 0.0085 + vec2(11.3, 4.9));
          float macroHi = ttsNoise2(wXZ * 0.0320 - vec2(6.4, 8.2));
          float macroMix = macroLo * 0.52 + macroMd * 0.32 + macroHi * 0.16;
          vec3 hueDrift = mix(vec3(0.94, 1.0, 0.84), vec3(0.82, 0.97, 0.93), macroVLo);
          float valleyMaskShader = smoothstep(-2660.0, -2300.0, wXZ.x) * (1.0 - smoothstep(-1680.0, -1340.0, wXZ.x));

          // 1) Subtropical broadleaf forest canopy & lowland scrub (high-frequency ~0.30 m/texel world-space PBR grass!)
          vec3 colGrass = ttsNoTilePlanar(uGrassSampler, wXZ, 0.072, 0.021, macroMix);
          // WP20.5d: crisp near-field world-space grass/clover detail octave (2.2 m tile, rotated) faded in only
          // within ~60 m of the camera so close foreground slopes never magnify into stretched blurry olive.
          float ttsCamDistG = length(vPositionW - vEyePosition.xyz);
          float ttsNearG = 1.0 - smoothstep(16.0, 62.0, ttsCamDistG);
          vec3 ttsGrassNear = texture2D(uGrassSampler, ttsRotate2(wXZ, 0.71) * 0.455 + vec2(0.13, 0.57)).rgb;
          colGrass = mix(colGrass, ttsGrassNear, ttsNearG * 0.62);
          // WP20.5b: Tone down sunlit chartreuse yellow-green cast -> authentic humid subtropical olive-emerald!
          vec3 bioTint = mix(vec3(0.48, 0.64, 0.45), vec3(0.36, 0.56, 0.36), macroLo);
          colGrass *= bioTint * mix(vec3(0.86, 0.94, 0.84), vec3(0.78, 0.90, 0.85), macroVLo) * (0.78 + 0.26 * macroMd) * 1.04;
          float hillCanopy = max(smoothstep(24.0, 120.0, yH) * (1.0 - valleyMaskShader * 0.94),
                                 smoothstep(1.2, 4.5, slopeDeg) * smoothstep(18.0, 60.0, yH) * 0.95);
          float canopyPatch = ttsNoise2(wXZ * 0.022 + vec2(4.7, -9.1));
          // WP16.1c: dual-tone foliage albedo breakup at 16/48/140 m wavelengths,
          // WP20.5d-2: preserve +/-22% contract and layer ridge gully relief for misty coastal massifs.
          float canopyN16 = ttsNoise2(wXZ * (1.0 / 16.0) + vec2(4.1, -2.7));
          float canopyN48 = ttsNoise2(wXZ * (1.0 / 48.0) + vec2(-5.3, 6.1));
          float canopyN140 = ttsNoise2(wXZ * (1.0 / 140.0) + vec2(8.7, 1.9));
          float canopyBlend = canopyN16 * 0.50 + canopyN48 * 0.32 + canopyN140 * 0.18;
          float canopyMod = clamp(1.0 + (canopyBlend - 0.5) * 0.88, 0.78, 1.22); // +/-22% local contrast
          float canopyGully = smoothstep(0.20, 0.80, ttsNoise2(vec2(wXZ.x * 0.024 + wXZ.y * 0.018, wXZ.y * 0.042)));
          vec3 foliageCool = vec3(0.030, 0.078, 0.042);
          vec3 foliageWarm = vec3(0.092, 0.128, 0.046);
          vec3 dualCanopy = mix(foliageCool, foliageWarm, smoothstep(0.26, 0.74, canopyN48 * 0.55 + canopyN140 * 0.45));
          dualCanopy *= canopyMod * (0.76 + 0.36 * canopyGully);
          float dualCanopyLum = dot(dualCanopy, vec3(0.2126, 0.7152, 0.0722));
          if (dualCanopyLum > 0.13) dualCanopy *= 0.13 / dualCanopyLum;
          vec3 deepJungle = mix(vec3(0.026, 0.060, 0.026), vec3(0.060, 0.108, 0.042), canopyPatch);
          colGrass = mix(colGrass, mix(deepJungle * (0.86 + 0.28 * macroHi), dualCanopy * 1.16, 0.84), hillCanopy);
          // Subtle wet mossy grass/gravel variation on close roadside verges (eliminates flat brown slab)
          float vergePatch = ttsNoise2(wXZ * 0.22 + vec2(-2.9, 6.4));
          colGrass = mix(colGrass, mix(colGrass * vec3(0.84, 0.96, 0.78), colGrass * vec3(1.18, 1.14, 1.04), vergePatch), ttsNearG * 0.28);
          float canopyLum = dot(colGrass, vec3(0.2126, 0.7152, 0.0722));
          float maxCanopyLum = mix(0.13, 0.135, hillCanopy);
          if (canopyLum > maxCanopyLum && hillCanopy > 0.03) {
            colGrass *= maxCanopyLum / canopyLum;
          }
          // Steep green ramps: erosion gullies & tussock breakup (2D noise only)
          float rampSlopeW = smoothstep(10.0, 30.0, slopeDeg) * (1.0 - smoothstep(38.0, 50.0, slopeDeg));
          float gully = ttsNoise2(vec2(wXZ.x * 0.085 + wXZ.y * 0.052, wXZ.y * 0.24));
          float tussock = ttsNoise2(wXZ * 0.42 + vec2(3.1, -7.7));
          colGrass *= mix(1.0, 0.78 + 0.40 * gully, rampSlopeW * 0.74);
          colGrass *= mix(1.0, 0.88 + 0.22 * tussock, rampSlopeW * 0.56);
          colGrass = mix(colGrass, colGrass * vec3(0.86, 0.94, 0.80), rampSlopeW * 0.22);

          // 2) Chishang & Huadong Rift Valley rice-paddy patchwork (PBR aerial tile)
          vec3 paddyA = texture2D(uPaddySampler, ttsRotate2(wXZ, 0.19) * 0.0034).rgb;
          vec3 paddyB = texture2D(uPaddySampler, ttsRotate2(wXZ, -0.27) * 0.0067 + vec2(0.31, 0.63)).rgb;
          vec3 colPaddy = mix(paddyA, paddyB, 0.36 + 0.22 * macroMd);
          float paddyLum = dot(colPaddy, vec3(0.299, 0.587, 0.114));
          colPaddy = mix(vec3(paddyLum), colPaddy, 1.26) * 1.06;
          colPaddy *= mix(vec3(0.98, 1.02, 0.94), vec3(1.10, 1.06, 0.92), macroVLo) * (0.94 + 0.20 * macroMd);
          float fieldPatch = ttsNoise2(wXZ * 0.0062 + vec2(-3.1, 7.7));
          colPaddy *= mix(vec3(0.95, 1.03, 0.94), vec3(1.12, 1.08, 0.86), fieldPatch);
          paddyLum = dot(colPaddy, vec3(0.25, 0.55, 0.20));
          float camDistPaddy = length(vPositionW - vEyePosition.xyz);
          float paddyDistFade = smoothstep(70.0, 140.0, camDistPaddy);
          float isFlooded = smoothstep(0.34, 0.16, paddyLum) * smoothstep(0.35, 0.65, macroLo);
          isFlooded *= (1.0 - 0.82 * paddyDistFade);
          vec3 paddyView = normalize(vEyePosition.xyz - vPositionW);
          float paddyFres = pow(1.0 - max(dot(wN, paddyView), 0.0), 3.0);
          float ripple = sin(wXZ.x * 0.42 + uTime * 1.1 + macroMd * 8.0) * sin(wXZ.y * 0.36 - uTime * 0.8) * (1.0 - 0.85 * paddyDistFade);
          colPaddy = mix(colPaddy, mix(colPaddy, uHazeColor * 1.12, 0.40 + 0.44 * paddyFres) + ripple * 0.018, isFlooded * 0.52);
          float bundSeam = smoothstep(0.30, 0.14, paddyLum + 0.04 * macroHi) * (1.0 - 0.90 * paddyDistFade);
          colPaddy *= mix(1.0, 0.82, bundSeam * 0.24);
          // WP16.1c: kill mid-ground rice-row/dotted white moire across 70..140 m;
          // foreground reads as natural cropped green rather than dark tiled stripes.
          vec3 paddySmooth = vec3(0.060, 0.104, 0.066) * (0.86 + 0.28 * macroLo);
          vec3 paddyCropNear = mix(colPaddy, colGrass * vec3(0.90, 1.06, 0.86), 0.16 + 0.22 * paddyDistFade);
          colPaddy = mix(paddyCropNear, paddySmooth, paddyDistFade * 0.78);
          // WP20.5b: Soften bright golden-chartreuse paddy tint into natural sunlit valley olive-emerald!
          colPaddy = colPaddy * 1.16 * vec3(0.76, 0.90, 0.74) + vec3(0.022, 0.032, 0.022) * (0.60 + 0.40 * paddyFres);

          // 3) Weathered dark-slate / landslide rock ONLY where local slope > 38 deg,
          // modulated by 2D noise; desaturated luminance <= 0.22, NO sin(y) contour stripes.
          float rockNoise2D = ttsNoise2(wXZ * 0.028 + vec2(7.1, -3.4));
          float rockGate = smoothstep(30.0, 52.0, slopeDeg);
          float autoRockW = rockGate * max(clamp(splatW.g, 0.0, 1.0), smoothstep(0.34, 0.78, rockNoise2D));
          autoRockW = clamp(autoRockW, 0.0, 1.0);
          vec3 rockClose = ttsTriplanar(uRockSampler, vPositionW, wN, 0.215);
          vec3 rockMacro = ttsTriplanar(uRockSampler, vPositionW + vec3(19.0, 7.0, -13.0), wN, 0.032);
          vec3 rockMid = ttsTriplanar(uRockSampler, vPositionW + vec3(-7.0, 11.0, 5.0), wN, 0.078);
          vec3 colRockTex = mix(mix(rockClose, rockMid, 0.34), rockMacro, 0.26);
          vec3 rockOrm = ttsTriplanar(uRockOrmSampler, vPositionW, wN, 0.105);
          colRockTex *= mix(1.0, rockOrm.r, 0.45);
          float rockLuma = dot(colRockTex, vec3(0.2126, 0.7152, 0.0722));
          // 2D-noise geological strata / weathering (zero elevation sine bands)
          float strataN = ttsNoise2(vec2(wXZ.x * 0.019 + wXZ.y * 0.011, wXZ.y * 0.017 - wXZ.x * 0.008) + vec2(1.7, 4.3));
          float strataN2 = ttsNoise2(wXZ * 0.055 + vec2(-2.3, 7.9));
          vec3 slateDark = vec3(0.032, 0.038, 0.036);
          vec3 slateWarm = vec3(0.058, 0.057, 0.046);
          vec3 rockBase = mix(slateDark, slateWarm, smoothstep(0.24, 0.78, strataN));
          rockBase *= 0.78 + 0.34 * strataN2 + 0.16 * (rockLuma - 0.35);
          float mossW = smoothstep(0.44, 0.80, ttsNoise2(wXZ * 0.041 + vec2(5.1, -2.3)))
                      * (1.0 - smoothstep(46.0, 58.0, slopeDeg));
          vec3 colRock = mix(rockBase, vec3(0.034, 0.060, 0.026), mossW * 0.36);
          float surfWet = (1.0 - smoothstep(0.5, 3.0, yH)) * smoothstep(-0.6, 0.4, yH);
          colRock *= mix(1.0, 0.55, surfWet);
          float colRockLum = dot(colRock, vec3(0.2126, 0.7152, 0.0722));
          if (colRockLum > 0.14) colRock *= 0.14 / colRockLum;

          // 4) Smooth asphalt/gravel road-bed & shoulder transition skirt (PBR, world-space anti-tiling)
          // WP16.2 follow-up: tile shoulder/road aggregate smoothly (no oversized
          // polka-dot pebbles) and mip-fade micro-detail by ~25 m camera distance.
          vec3 roadNear = texture2D(uRoadSampler, wXZ * 0.030).rgb;
          vec3 roadFar = texture2D(uRoadSampler, ttsRotate2(wXZ, 0.37) * 0.011 + vec2(0.17, 0.41)).rgb;
          vec3 colRoad = mix(roadNear, roadFar, 0.32 + 0.26 * macroMd);
          float roadCamDist = length(vPositionW - vEyePosition.xyz);
          colRoad = mix(colRoad, vec3(0.30, 0.30, 0.27), clamp(roadCamDist / 45.0, 0.0, 0.72));
          colRoad = mix(vec3(0.30, 0.29, 0.26), colRoad, 0.58);
          vec3 shoulderDust = vec3(0.40, 0.38, 0.33) * (0.82 + 0.34 * macroHi);
          colRoad = mix(colRoad, shoulderDust, smoothstep(0.55, 0.95, 1.0 - splatW.a) * 0.42);
          colRoad *= mix(0.88, 1.06, macroLo) * (0.90 + 0.20 * macroHi);

          // Combine channels
          float inRiftFloor = smoothstep(-2620.0, -2320.0, wXZ.x) * (1.0 - smoothstep(-1680.0, -1380.0, wXZ.x))
                            * (1.0 - smoothstep(9.0, 17.5, slopeDeg));
          float paddyW = clamp(max(splatW.b, inRiftFloor * 0.96), 0.0, 1.0);
          paddyW *= 1.0 - rockGate * 0.85;
          vec3 landCol = mix(colGrass, colPaddy, paddyW);
          landCol = mix(landCol, colRock, autoRockW);
          float roadW = clamp(splatW.a, 0.0, 1.0);
          baseColor.rgb = mix(landCol, colRoad, roadW);

          // Shoreline splat zone: WP16.1c confines dark wet basalt/pebble strictly to
          // 0 <= Y <= 1.8 m AND shoreDist <= 22 m (encoded in splatW.g) with a 2D-noise
          // feathered transition; above 1.8 m the shoreline fringe reads as muted
          // coastal scrub (not neon green turf), never a wide dark polygon band.
          float shoreNoise = ttsNoise2(wXZ * 0.11 + vec2(2.3, -5.7));
          float shoreVertexMask = clamp(splatW.g * 2.8, 0.0, 1.0) * (1.0 - roadW);
          float shoreBand = smoothstep(0.0, 0.42 + 0.20 * shoreNoise, yH)
                          * (1.0 - smoothstep(1.38 + 0.20 * shoreNoise, 1.8, yH))
                          * shoreVertexMask;
          if (shoreBand > 0.004) {
            float pebbleA = ttsNoise2(wXZ * 0.55 + vec2(1.7, 9.2));
            float pebbleB = ttsNoise2(wXZ * 1.60 - vec2(4.1, 2.6));
            vec3 basalt = mix(vec3(0.055, 0.059, 0.064), vec3(0.082, 0.085, 0.088), pebbleA);
            basalt = mix(basalt, vec3(0.092, 0.094, 0.093), smoothstep(0.68, 0.90, pebbleB) * 0.40);
            basalt *= mix(0.82, 1.0, smoothstep(0.0, 1.8, yH));
            float basaltLum = dot(basalt, vec3(0.2126, 0.7152, 0.0722));
            if (basaltLum > 0.09) basalt *= 0.09 / basaltLum;
            else if (basaltLum < 0.060) basalt *= 0.060 / max(basaltLum, 0.0001);
            baseColor.rgb = mix(baseColor.rgb, basalt, clamp(shoreBand * 1.55, 0.0, 1.0));
          }
          float scrubBand = shoreVertexMask * smoothstep(1.25, 2.1, yH) * (1.0 - smoothstep(18.0, 22.0, yH));
          if (scrubBand > 0.004) {
            float scrubN = ttsNoise2(wXZ * 0.065 + vec2(-3.7, 5.2));
            float scrubHi = ttsNoise2(wXZ * 0.21 + vec2(1.9, -4.3));
            vec3 scrub = mix(vec3(0.070, 0.078, 0.048), vec3(0.118, 0.112, 0.064), smoothstep(0.25, 0.75, scrubN));
            scrub *= 0.85 + 0.22 * scrubHi;
            baseColor.rgb = mix(baseColor.rgb, scrub, clamp(scrubBand * 1.15, 0.0, 1.0));
          }
          // WP16.1c: submerged seafloor / beach shelf terrain reads as dark wet
          // seabed rock (never green turf), so feathered nearshore ocean alpha
          // cannot reveal a neon green strip along the waterline.
          float seabedBand = 1.0 - smoothstep(-0.35, 0.10, yH);
          baseColor.rgb = mix(baseColor.rgb, vec3(0.022, 0.025, 0.028), seabedBand * 0.92);
          // WP16.1c: low coastal-bluff grass transitions into muted 2D-noise coastal
          // scrub (brown-olive, not neon green turf) so no green turf band touches the
          // shoreline; valleys (Chishang ~250 m / Yuli ~155 m) are unaffected.
          float bluffN = ttsNoise2(wXZ * 0.047 + vec2(5.3, -1.1));
          float lowCoastalScrub = smoothstep(-4.0, 0.4, yH)
                                * (1.0 - smoothstep(30.0 + 10.0 * bluffN, 52.0, yH))
                                * (1.0 - paddyW);
          // WP20.5b: Lift dark muddy flat ground under roadside utility poles into sunlit olive-grass + shrub texture!
          if (lowCoastalScrub > 0.004) {
            float bluffHi = ttsNoise2(wXZ * 0.28 + vec2(1.9, -4.3));
            vec3 grassDetail = ttsNoTilePlanar(uGrassSampler, wXZ, 0.095, 0.032, macroMix);
            grassDetail = mix(grassDetail, ttsGrassNear, ttsNearG * 0.62);
            vec3 scrubLow = mix(vec3(0.145, 0.195, 0.115), vec3(0.205, 0.228, 0.142),
                                smoothstep(0.24, 0.76, ttsNoise2(wXZ * 0.065 + vec2(-3.7, 5.2))));
            scrubLow = mix(scrubLow, grassDetail * vec3(0.72, 0.88, 0.60), 0.56);
            scrubLow *= 0.88 + 0.28 * bluffHi;
            baseColor.rgb = mix(baseColor.rgb, scrubLow, lowCoastalScrub * 0.82);
          }

          // Coastal wet-zone darkening near sea level on rock/road skirts
          float wetRockW = (1.0 - smoothstep(0.15, 2.6, yH)) * clamp(autoRockW + roadW, 0.0, 1.0);
          baseColor.rgb *= mix(1.0, 0.72, wetRockW);
          baseColor.rgb = mix(baseColor.rgb, baseColor.rgb * vec3(0.88, 0.96, 0.99), wetRockW * 0.45);
        #endif
      `,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
        #ifdef TAIWAN_TERRAIN_SPLAT
          {
            // Tri-planar cliff normal mapping (strata + fracture relief) faded with distance
            float rockNW = clamp(autoRockW, 0.0, 1.0);
            float camDistN = length(vPositionW - vEyePosition.xyz);
            if (rockNW > 0.01) {
              float nFade = rockNW * clamp(0.34 + 0.66 * exp(-camDistN * 0.0032), 0.0, 1.0);
              vec3 rockN = ttsTriplanarNormal(uRockNormalSampler, vPositionW, normalW, 0.105);
              if (dot(rockN, normalW) < 0.0) rockN = -rockN;
              normalW = normalize(mix(normalW, rockN, 0.50 * nFade));
              // WP16.1b: 2D-noise rock facet perturbation (no elevation-periodic sin/cos bands).
              float strataTilt = (ttsNoise2(wXZ * 0.060 + vec2(2.4, 7.1)) - 0.5) * 0.24 * nFade;
              normalW = normalize(normalW + vec3(
                (ttsNoise2(wXZ * 0.045 + vec2(-4.1, 2.9)) - 0.5) * 0.10,
                strataTilt,
                (ttsNoise2(wXZ * 0.052 + vec2(5.2, 1.3)) - 0.5) * 0.10
              ));
            }
            // Subtle road-bed / shoulder micro-normal via planar XZ texture gradient
            float roadNW = clamp(splatW.a, 0.0, 1.0);
            if (roadNW > 0.01) {
              vec3 rN = texture2D(uRoadNormalSampler, vPositionW.xz * 0.085).xyz * 2.0 - 1.0;
              vec3 roadN = normalize(vec3(normalW.x + rN.x * 0.22, normalW.y, normalW.z + rN.y * 0.22));
              normalW = normalize(mix(normalW, roadN, 0.34 * roadNW * clamp(exp(-camDistN * 0.004), 0.0, 1.0)));
            }
            // WP16.1c: 3-octave (16/48/140 m) procedural canopy normal micro-relief.
            float canopyNW = clamp(splatW.r, 0.0, 1.0) * (1.0 - rockNW) * (1.0 - clamp(splatW.a, 0.0, 1.0));
            if (canopyNW > 0.01) {
              float cEps = 2.0;
              float cH0 = ttsCanopyOctaves(wXZ);
              float cHx = ttsCanopyOctaves(wXZ + vec2(cEps, 0.0));
              float cHz = ttsCanopyOctaves(wXZ + vec2(0.0, cEps));
              vec2 cGrad = vec2(cH0 - cHx, cH0 - cHz) * (10.0 / cEps);
              float canopyNFade = clamp(0.40 + 0.60 * exp(-camDistN * 0.0024), 0.0, 1.0);
              normalW = normalize(normalW + vec3(cGrad.x, 0.0, cGrad.y) * canopyNW * canopyNFade);
            }
          }
        #endif
      `,
      CUSTOM_FRAGMENT_BEFORE_FOG: `
        #ifdef TAIWAN_TERRAIN_SPLAT
          float distCam = length(vPositionW - vEyePosition.xyz);
          // Phase 13 WP13.1/13.3: daylight sky-bounce fill on shadowed rock cliffs and steep
          // green ramps so backlit coastal mountains / tunnel-portal cliffs read as sunlit
          // geological faces (strata detail) instead of a midnight-black skybox.
          float dayFill = clamp(uDayFill, 0.0, 1.0);
          float skyFacing = clamp(normalW.y * 0.5 + 0.5, 0.0, 1.0);
          float steepFill = max(autoRockW, smoothstep(24.0, 38.0, slopeDeg) * 0.9);
          float nearCliff = 1.0 - 0.85 * smoothstep(220.0, 900.0, distCam);
          float cliffLift = steepFill * nearCliff * dayFill * (0.28 + 0.34 * smoothstep(40.0, 420.0, vPositionW.y));
          float rampLift = splatW.r * dayFill * 0.16 * smoothstep(24.0, 110.0, slopeDeg);
          vec3 skyFillTint = mix(vec3(0.16, 0.18, 0.22), vec3(0.24, 0.225, 0.19), smoothstep(0.65, 0.95, vPositionW.y * 0.5 + 0.45));
          color.rgb += (skyFillTint * 0.70 + baseColor.rgb * 1.10) * cliffLift * (0.58 + 0.42 * skyFacing) * 1.15;
          color.rgb += baseColor.rgb * rampLift * skyFacing;
          // WP16.1c: hemisphere sky/bounce ambient floor so away-facing seaward
          // slopes/quads can never crush to near-black (<14/255 RGB).
          float hemiSky = clamp(normalW.y * 0.5 + 0.5, 0.0, 1.0);
          float ambientDay = 0.35 + 0.65 * dayFill;
          float lowCoastal = (1.0 - smoothstep(0.0, 26.0, vPositionW.y)) * smoothstep(-4.0, 2.0, vPositionW.y);
          vec3 ambientFloor = mix(vec3(0.010, 0.012, 0.014), vec3(0.018, 0.021, 0.024), hemiSky) * ambientDay;
          color.rgb += ambientFloor * (0.55 + 1.55 * lowCoastal);
          color.rgb += baseColor.rgb * (0.18 + 0.16 * hemiSky) * ambientDay;
          color.rgb = max(color.rgb, mix(vec3(0.008, 0.009, 0.011), vec3(0.022, 0.023, 0.024), lowCoastal) * ambientDay);
          float hDen = 0.62 + 0.55 * exp(-max(0.0, vPositionW.y - 15.0) * 0.0035);
          float fogTerms = distCam * 0.00050 * hDen;
          float exp2Fog = 1.0 - exp(-fogTerms * fogTerms);
          float ridgeMist = smoothstep(350.0, 1600.0, distCam) * smoothstep(120.0, 720.0, vPositionW.y) * 0.30;
          // Near-cliff atmospheric scatter on tall back-lit faces (> 120 m) keeps them readable by day.
          float nearCliffHaze = autoRockW * dayFill * smoothstep(120.0, 360.0, vPositionW.y) * 0.12;
          float hazeAmt = clamp(exp2Fog * 0.94 + ridgeMist * (1.0 - exp2Fog) + nearCliffHaze, 0.0, 0.90);
          vec3 mistCol = mix(uHazeColor, uHazeColor * vec3(0.80, 0.90, 1.10), smoothstep(90.0, 650.0, vPositionW.y));
          color.rgb = mix(color.rgb, mistCol, hazeAmt);
        #endif
      `,
    };
  }
}

/**
 * Create (or fetch cached) single shared Phase 9 4-channel PBR splat map StandardMaterial
 * used across ALL active terrain chunks, ring stitches AND distant mountain super-chunks.
 */
export function getTerrainSplatMaterial(scene: Scene): StandardMaterial {
  return MaterialRegistry.forScene(scene).getOrCreate("taiwanTerrainSplatMat", () => {
    const mat = new StandardMaterial("taiwanTerrainSplatMat", scene);
    mat.diffuseColor = Color3.White();
    mat.specularColor = new Color3(0.05, 0.055, 0.055);
    mat.specularPower = 24;
    mat.emissiveColor = new Color3(0, 0, 0);
    mat.ambientColor = new Color3(1, 1, 1);
    mat.maxSimultaneousLights = 6;
    mat.backFaceCulling = false;

    const loadTiled = (rel: string, gamma = true): Texture => {
      const t = new Texture(resolveAssetUrl(rel), scene, false, true, Texture.TRILINEAR_SAMPLINGMODE);
      t.wrapU = Texture.WRAP_ADDRESSMODE;
      t.wrapV = Texture.WRAP_ADDRESSMODE;
      t.gammaSpace = gamma;
      t.anisotropicFilteringLevel = IS_LOW ? 2 : 8;
      return t;
    };

    const grass = loadTiled("assets/pbr/terrain-grass-albedo.jpg", true);
    const paddy = loadTiled("assets/pbr/terrain-paddy-albedo.jpg", true);
    const rock = loadTiled("assets/pbr/terrain-rock-albedo.jpg", true);
    const road = loadTiled("assets/pbr/terrain-road-albedo.jpg", true);
    const rockNormal = loadTiled("assets/pbr/terrain-rock-normal.jpg", false);
    const rockOrm = loadTiled("assets/pbr/terrain-rock-orm.jpg", false);
    const roadNormal = loadTiled("assets/pbr/terrain-road-normal.jpg", false);

    new TaiwanTerrainSplatPlugin(scene, mat, { grass, paddy, rock, road, rockNormal, rockOrm, roadNormal });
    if (IS_AA_MODE) {
      attachM13TriplanarCoastalToMaterial(scene, mat, { blendWeight: 0.45, latticeBiasDistM: 5.5 });
    }
    mat.metadata = {
      ...(mat.metadata ?? {}),
      phase13TriplanarCliff: true,
      triplanarAxes: 3,
      rockStrataScale: 0.105,
      rockStrataNormal: true,
      rockStrataAlbedo: true,
      rockStrataBands: true,
      rockStrataNormalPerturb: true,
      greenRampDetail: true,
      daylightSkyFill: true,
      canopy3OctaveMicroRelief: true,
      canopyOctaveWavelengthsM: [16, 48, 140],
      canopyAlbedoLuminanceCap: 0.12,
      canopyLocalContrast: 0.22,
      shorelineBasaltBandM: 1.8,
      shorelineBasaltShoreDistM: 22,
      ambientHemisphereFloor: true,
      paddyRowMipFadeM: [70, 140],
    };
    return mat;
  });
}

export interface BuildTerrainPatchOpts {
  readonly name: string;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly subdivisions: number;
  readonly material: StandardMaterial;
  readonly yOffset?: number;
  readonly cutTunnelPortals?: boolean;
  readonly receiveShadows?: boolean;
  /** Vertical skirt drop around patch borders (closes coarse/fine chunk seams). */
  readonly skirtDrop?: number;
  /** Phase-8: linearly match selected patch border sides to a neighboring coarse mesh of this cell size.
   *  mask bits: 1=minX, 2=maxX, 4=minZ, 8=maxZ. */
  readonly edgeMatchCell?: number;
  readonly edgeMatchSides?: number;
}

/**
 * Build one heightmapped, vertex-splat-weighted terrain mesh patch for a spatial chunk
 * or distant mountain super-chunk.
 */
export function buildTerrainPatchMesh(
  scene: Scene,
  field: TerrainField,
  opts: BuildTerrainPatchOpts,
): Mesh {
  const N = opts.subdivisions;
  const cols = N + 1;
  const rows = N + 1;
  const dx = (opts.maxX - opts.minX) / N;
  const dz = (opts.maxZ - opts.minZ) / N;
  const yOff = opts.yOffset ?? 0;

  const positions = new Float32Array(cols * rows * 3);
  const normals = new Float32Array(cols * rows * 3);
  const uvs = new Float32Array(cols * rows * 2);
  const colors = new Float32Array(cols * rows * 4);

  const pCols = cols + 2;
  const pRows = rows + 2;
  const hGrid = new Float32Array(pCols * pRows);

  for (let r = -1; r <= N + 1; r++) {
    const z = opts.minZ + r * dz;
    const pr = (r + 1) * pCols;
    for (let c = -1; c <= N + 1; c++) {
      const x = opts.minX + c * dx;
      hGrid[pr + (c + 1)] = field.getTerrainHeight(x, z);
    }
  }

  // Phase-8 stitch: force patch border vertices to follow the exact linear edge
  // interpolation of a neighboring coarse terrain mesh (e.g. 90 m distant LOD)
  // so no height gap / dark wedge can open at the LOD seam.
  const edgeCell = opts.edgeMatchCell ?? 0;
  if (edgeCell > 0) {
    const interpAlongX = (x: number, z: number): number => {
      const span = opts.maxX - opts.minX;
      const x0 = opts.minX + Math.min(Math.floor((x - opts.minX) / edgeCell), Math.max(0, Math.ceil(span / edgeCell) - 1)) * edgeCell;
      const x1 = Math.min(opts.maxX, x0 + edgeCell);
      const h0 = field.getTerrainHeight(x0, z);
      const h1 = field.getTerrainHeight(x1, z);
      const t = x1 > x0 ? (x - x0) / (x1 - x0) : 0;
      return h0 + (h1 - h0) * t;
    };
    const interpAlongZ = (x: number, z: number): number => {
      const span = opts.maxZ - opts.minZ;
      const z0 = opts.minZ + Math.min(Math.floor((z - opts.minZ) / edgeCell), Math.max(0, Math.ceil(span / edgeCell) - 1)) * edgeCell;
      const z1 = Math.min(opts.maxZ, z0 + edgeCell);
      const h0 = field.getTerrainHeight(x, z0);
      const h1 = field.getTerrainHeight(x, z1);
      const t = z1 > z0 ? (z - z0) / (z1 - z0) : 0;
      return h0 + (h1 - h0) * t;
    };
    const mask = opts.edgeMatchSides ?? 15;
    if (mask & 4) {
      for (let c = 0; c <= N; c++) {
        const x = opts.minX + c * dx;
        hGrid[1 * pCols + (c + 1)] = interpAlongX(x, opts.minZ);
      }
    }
    if (mask & 8) {
      for (let c = 0; c <= N; c++) {
        const x = opts.minX + c * dx;
        hGrid[(N + 1) * pCols + (c + 1)] = interpAlongX(x, opts.maxZ);
      }
    }
    if (mask & 1) {
      for (let r = 0; r <= N; r++) {
        const z = opts.minZ + r * dz;
        hGrid[(r + 1) * pCols + 1] = interpAlongZ(opts.minX, z);
      }
    }
    if (mask & 2) {
      for (let r = 0; r <= N; r++) {
        const z = opts.minZ + r * dz;
        hGrid[(r + 1) * pCols + (N + 1)] = interpAlongZ(opts.maxX, z);
      }
    }
  }

  for (let r = 0; r <= N; r++) {
    const z = opts.minZ + r * dz;
    const pr = (r + 1) * pCols;
    for (let c = 0; c <= N; c++) {
      const x = opts.minX + c * dx;
      const vi = r * cols + c;
      const h = hGrid[pr + (c + 1)];

      positions[vi * 3] = x;
      positions[vi * 3 + 1] = h + yOff;
      positions[vi * 3 + 2] = z;

      uvs[vi * 2] = c / N;
      uvs[vi * 2 + 1] = r / N;

      const hL = hGrid[pr + c];
      const hR = hGrid[pr + (c + 2)];
      const hD = hGrid[r * pCols + (c + 1)];
      const hU = hGrid[(r + 2) * pCols + (c + 1)];
      const gx = (hR - hL) / (2 * dx);
      const gz = (hU - hD) / (2 * dz);
      const invLen = 1 / (Math.hypot(gx, 1, gz) || 1);
      const nx = -gx * invLen;
      const ny = invLen;
      const nz = -gz * invLen;

      normals[vi * 3] = nx;
      normals[vi * 3 + 1] = ny;
      normals[vi * 3 + 2] = nz;

      const slopeDeg = (Math.acos(Math.max(0, Math.min(1, ny))) * 180) / Math.PI;
      // Smooth road-bed / shoulder transition skirt mask computed from the road graph
      let roadSkirt = 0;
      const rq = field.map.graph.queryNearestRoad(x, z, 44);
      if (rq && rq.style !== "bridge" && rq.style !== "tunnel") {
        const bedHalf = rq.asphaltHalfWidth + rq.edge.shoulderWidth;
        roadSkirt = (1 - smoothstep(bedHalf + 0.08, bedHalf + 4.6, rq.distance))
          * (1 - smoothstep(14, 28, slopeDeg));
      }
      const w = field.getSplatWeights(x, h, z, slopeDeg, roadSkirt);
      colors[vi * 4] = w.grass;
      colors[vi * 4 + 1] = w.rock;
      colors[vi * 4 + 2] = w.paddy;
      colors[vi * 4 + 3] = w.road;
    }
  }

  const indices: number[] = [];
  for (let r = 0; r < N; r++) {
    const cz = opts.minZ + (r + 0.5) * dz;
    for (let c = 0; c < N; c++) {
      const cx = opts.minX + (c + 0.5) * dx;
      if (opts.cutTunnelPortals && field.isInTunnelPortalCutout(cx, cz)) {
        continue;
      }
      const i00 = r * cols + c;
      const i10 = i00 + 1;
      const i01 = i00 + cols;
      const i11 = i01 + 1;
      indices.push(i00, i10, i11, i00, i11, i01);
    }
  }

  const posList: number[] = Array.from(positions);
  const normList: number[] = Array.from(normals);
  const uvList: number[] = Array.from(uvs);
  const colList: number[] = Array.from(colors);

  const addSkirt = (edgeIndices: number[]) => {
    const drop = opts.skirtDrop ?? 6.0;
    const base = posList.length / 3;
    for (let k = 0; k < edgeIndices.length; k++) {
      const vi = edgeIndices[k];
      posList.push(positions[vi * 3], positions[vi * 3 + 1] - drop, positions[vi * 3 + 2]);
      normList.push(normals[vi * 3], normals[vi * 3 + 1], normals[vi * 3 + 2]);
      uvList.push(uvs[vi * 2], uvs[vi * 2 + 1]);
      colList.push(colors[vi * 4], colors[vi * 4 + 1], colors[vi * 4 + 2], colors[vi * 4 + 3]);
    }
    for (let k = 0; k < edgeIndices.length - 1; k++) {
      const t0 = edgeIndices[k];
      const t1 = edgeIndices[k + 1];
      const b0 = base + k;
      const b1 = base + k + 1;
      indices.push(t0, b0, b1, t0, b1, t1);
    }
  };

  const botEdge: number[] = [];
  const topEdge: number[] = [];
  const leftEdge: number[] = [];
  const rightEdge: number[] = [];
  for (let c = 0; c <= N; c++) botEdge.push(c);
  for (let c = N; c >= 0; c--) topEdge.push(N * cols + c);
  for (let r = N; r >= 0; r--) leftEdge.push(r * cols);
  for (let r = 0; r <= N; r++) rightEdge.push(r * cols + N);
  addSkirt(botEdge);
  addSkirt(topEdge);
  addSkirt(leftEdge);
  addSkirt(rightEdge);

  const mesh = new Mesh(opts.name, scene);
  const vd = new VertexData();
  vd.positions = posList;
  vd.normals = normList;
  vd.uvs = uvList;
  vd.colors = colList;
  vd.indices = indices;
  vd.applyToMesh(mesh, false);

  mesh.material = opts.material;
  mesh.useVertexColors = true;
  mesh.hasVertexAlpha = false;
  mesh.isPickable = false;
  mesh.receiveShadows = opts.receiveShadows ?? true;
  mesh.computeWorldMatrix(true);
  mesh.freezeWorldMatrix();
  mesh.removeVerticesData(VertexBuffer.TangentKind);

  return mesh;
}
