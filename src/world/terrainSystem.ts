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
import { IS_LOW } from "../quality";
import { MaterialRegistry } from "../engine/materialRegistry";
import { resolveAssetUrl } from "../engine/assetManager";
import type { TerrainField } from "./terrainField";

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
  const tex = new DynamicTexture("terrainSubtropicalGrassTex", { width: S, height: S }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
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
  const tex = new DynamicTexture("terrainLateriteSoilTex", { width: S, height: S }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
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
  const tex = new DynamicTexture("terrainCoastalCobbleTex", { width: S, height: S }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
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
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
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
  const S = 512;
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
      const band = 0.5 + 0.5 * Math.sin((y / S) * Math.PI * 2 * 9 + Math.sin(y * 0.11) * 0.7);
      const v = 96 + Math.round(band * 64);
      hctx.fillStyle = `rgb(${v},${v},${v})`;
      hctx.fillRect(0, y, S, 1);
    }
  }
  // Fractured facets / aggregate blotches, drawn wrapped so the tile seams.
  const blotches = strata ? 420 : 2600;
  for (let i = 0; i < blotches; i++) {
    const cx = r() * S, cy = r() * S;
    const rad = strata ? 6 + r() * 30 : 1.5 + r() * 5;
    const v = 70 + Math.round(r() * 115);
    hctx.fillStyle = `rgba(${v},${v},${v},${strata ? 0.30 : 0.55})`;
    wrapped((ox, oy) => {
      hctx.beginPath();
      hctx.ellipse(cx + ox, cy + oy, rad, rad * (0.45 + r() * 0.5), r() * Math.PI, 0, Math.PI * 2);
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
 * Phase-5 Slope-Based Triplanar Terrain Splatmap MaterialPlugin on StandardMaterial:
 *  - True 3-axis triplanar world-space rock projection on steep slopes > ~36° (ZERO cliff/tunnel UV stretching!)
 *  - 4 East Taiwan biomes: subtropical forest/grass, red-brown laterite soil (22°–38°),
 *    fractured grey Taiwanese slate rock (>38°), dark grey coastal cobble & river gravel
 *  - Multi-scale rotated macro-noise eliminates ALL visible rectangular grid tiling
 *  - Flooded & terraced Huadong Rift Valley rice paddies with organic rotated parcels + live sky-reflection water sheen
 *  - Height-attenuated humid blue-grey exponential aerial perspective dynamically synced to scene.fogColor
 *  - 100% native CascadedShadowGenerator shadow reception, SSAO2, ACES, LUT, and Night Headlights!
 */
class TaiwanTerrainSplatPlugin extends MaterialPluginBase {
  private readonly grassTex: Texture;
  private readonly soilTex: Texture;
  private readonly rockTex: Texture;
  private readonly rockNormalTex: Texture;
  private readonly rockDetailNormalTex: Texture;
  private readonly cobbleTex: Texture;
  private readonly sceneRef: Scene;

  constructor(
    scene: Scene,
    material: StandardMaterial,
    textures: { grass: Texture; soil: Texture; rock: Texture; rockNormal: Texture; rockDetailNormal: Texture; cobble: Texture },
  ) {
    super(material, "TaiwanTerrainTriplanarSplat", 200, { TAIWAN_TERRAIN_SPLAT: true });
    this.sceneRef = scene;
    this.grassTex = textures.grass;
    this.soilTex = textures.soil;
    this.rockTex = textures.rock;
    this.rockNormalTex = textures.rockNormal;
    this.rockDetailNormalTex = textures.rockDetailNormal;
    this.cobbleTex = textures.cobble;
    this._enable(true);
  }

  prepareDefines(defines: MaterialDefines): void {
    defines["TAIWAN_TERRAIN_SPLAT"] = true;
  }

  getClassName(): string {
    return "TaiwanTerrainSplatPlugin";
  }

  getSamplers(samplers: string[]): void {
    samplers.push("uGrassSampler", "uSoilSampler", "uRockSampler", "uRockNormalSampler", "uRockDetailNormalSampler", "uCobbleSampler");
  }

  getUniforms() {
    return {
      ubo: [
        { name: "uHazeColor", size: 3, type: "vec3" },
        { name: "uTime", size: 1, type: "float" },
      ],
      fragment: `
        #ifdef TAIWAN_TERRAIN_SPLAT
          uniform vec3 uHazeColor;
          uniform float uTime;
        #endif
      `,
    };
  }

  bindForSubMesh(uniformBuffer: UniformBuffer): void {
    const fc = this.sceneRef.fogColor ?? new Color3(0.68, 0.78, 0.86);
    uniformBuffer.updateColor3("uHazeColor", fc);
    uniformBuffer.updateFloat("uTime", performance.now() / 1000);
    const eff = this._material.getEffect();
    if (eff) {
      eff.setTexture("uGrassSampler", this.grassTex);
      eff.setTexture("uSoilSampler", this.soilTex);
      eff.setTexture("uRockSampler", this.rockTex);
      eff.setTexture("uRockNormalSampler", this.rockNormalTex);
      eff.setTexture("uRockDetailNormalSampler", this.rockDetailNormalTex);
      eff.setTexture("uCobbleSampler", this.cobbleTex);
    }
  }

  getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType !== "fragment") return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
        #ifdef TAIWAN_TERRAIN_SPLAT
          uniform sampler2D uGrassSampler;
          uniform sampler2D uSoilSampler;
          uniform sampler2D uRockSampler;
          uniform sampler2D uRockNormalSampler;
          uniform sampler2D uRockDetailNormalSampler;
          uniform sampler2D uCobbleSampler;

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

          // True 3-axis triplanar sampling (kills ALL vertical cliff & tunnel-wall UV stretching!)
          vec3 ttsTriplanar(sampler2D samp, vec3 wPos, vec3 wNorm, float scale) {
            vec3 bw = pow(abs(wNorm), vec3(4.5));
            bw /= max(bw.x + bw.y + bw.z, 0.0001);
            vec3 cx = texture2D(samp, wPos.zy * scale).rgb;
            vec3 cy = texture2D(samp, wPos.xz * scale).rgb;
            vec3 cz = texture2D(samp, wPos.xy * scale).rgb;
            return cx * bw.x + cy * bw.y + cz * bw.z;
          }

          // Triplanar world-space normal reconstruction (Phase-5c): swizzle each
          // plane's tangent-space normal into world space, sign-align to the
          // geometric normal, and blend with pow-4.5 weights (whiteout-flavoured).
          vec3 ttsTriplanarNormal(sampler2D samp, vec3 wPos, vec3 wNorm, float scale) {
            vec3 bw = pow(abs(wNorm), vec3(4.5));
            bw /= max(bw.x + bw.y + bw.z, 0.0001);
            vec3 nx = texture2D(samp, wPos.zy * scale).xyz * 2.0 - 1.0;
            vec3 ny = texture2D(samp, wPos.xz * scale).xyz * 2.0 - 1.0;
            vec3 nz = texture2D(samp, wPos.xy * scale).xyz * 2.0 - 1.0;
            vec3 ax = vec3(nx.z, nx.y, nx.x); // X plane: T=+Z B=+Y N=+X
            vec3 ay = vec3(ny.x, ny.z, ny.y); // Y plane: T=+X B=+Z N=+Y
            vec3 az = vec3(nz.x, nz.y, nz.z); // Z plane: T=+X B=+Y N=+Z
            if (dot(ax, wNorm) < 0.0) ax = -ax;
            if (dot(ay, wNorm) < 0.0) ay = -ay;
            if (dot(az, wNorm) < 0.0) az = -az;
            return normalize(ax * bw.x + ay * bw.y + az * bw.z);
          }

          // Anti-tiling dual-scale rotated planar sample
          vec3 ttsNoTilePlanar(sampler2D samp, vec2 xz, float sNear, float sFar, float macroMix) {
            mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
            vec3 a = texture2D(samp, xz * sNear).rgb;
            vec3 b = texture2D(samp, (rot * xz) * sFar + vec2(0.37, 0.19)).rgb;
            return mix(a, b, 0.36 + 0.28 * macroMix);
          }
        #endif
      `,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
        #ifdef TAIWAN_TERRAIN_SPLAT
          vec4 splatW = vec4(0.65, 0.05, 0.25, 0.05);
          #ifdef VERTEXCOLOR
            splatW = vColor;
          #endif
          float wSum = max(splatW.r + splatW.g + splatW.b + splatW.a, 0.001);
          splatW /= wSum;

          vec3 wN = normalize(normalW);
          vec2 wXZ = vPositionW.xz;
          float slopeDeg = degrees(acos(clamp(wN.y, 0.0, 1.0)));

          // 4-octave world-space macro variation: very-low-frequency hue drift
          // (warm sunlit slopes vs cool shaded valleys) kills any visible grid
          // or tiling repetition across triplanar textures.
          float macroVLo = ttsNoise2(wXZ * 0.00055 + vec2(-7.3, 5.1));
          float macroLo = ttsNoise2(wXZ * 0.0024 + vec2(2.1, -3.7));
          float macroMd = ttsNoise2(wXZ * 0.0085 + vec2(11.3, 4.9));
          float macroHi = ttsNoise2(wXZ * 0.0320 - vec2(6.4, 8.2));
          float macroMix = macroLo * 0.52 + macroMd * 0.32 + macroHi * 0.16;
          vec3 hueDrift = mix(vec3(1.07, 1.0, 0.82), vec3(0.82, 1.02, 0.98), macroVLo);

          // 1) Subtropical humid grass & velvety East Taiwan mountain jungle canopy
          vec3 colGrass = ttsNoTilePlanar(uGrassSampler, wXZ, 0.055, 0.013, macroMix);
          vec3 bioTint = mix(vec3(0.76, 0.94, 0.68), vec3(0.50, 0.78, 0.52), macroLo);
          colGrass *= bioTint * hueDrift * (0.80 + 0.38 * macroMd);
          // Rift Valley spatial mask: keeps elevated valley terraces (~270 m) as bright rice plain
          // instead of darkening them with the mountain-canopy / high-altitude shader.
          float valleyMaskShader = smoothstep(-2640.0, -2280.0, wXZ.x) * (1.0 - smoothstep(-1700.0, -1380.0, wXZ.x));
          // Rich multi-toned tropical canopy clumping on mountain hillsides (outside the valley floor)
          float hillCanopy = smoothstep(28.0, 120.0, vPositionW.y) * (1.0 - valleyMaskShader * 0.92);
          float canopyPatch = ttsNoise2(wXZ * 0.022 + vec2(4.7, -9.1));
          vec3 deepJungle = mix(vec3(0.11, 0.24, 0.11), vec3(0.22, 0.37, 0.16), canopyPatch);
          colGrass = mix(colGrass, deepJungle * (0.86 + 0.30 * macroHi), hillCanopy * 0.54);
          // High-altitude alpine ridges (>360 m, outside valley) cool into deep cypress blue-green
          float altTint = smoothstep(360.0, 860.0, vPositionW.y) * (1.0 - valleyMaskShader * 0.85);
          colGrass = mix(colGrass, colGrass * vec3(0.72, 0.88, 0.90), altTint * 0.52);

          // 2) Red-brown Taiwanese laterite soil / weathered cut-slope clay (24°–40° transition)
          vec3 colSoil = ttsTriplanar(uSoilSampler, vPositionW, wN, 0.068) * (0.84 + 0.28 * macroHi);
          float soilSlopeW = smoothstep(24.0, 35.0, slopeDeg) * (1.0 - smoothstep(40.0, 50.0, slopeDeg));
          soilSlopeW *= (0.38 + 0.52 * macroMd);

          // 3) Fractured grey Taiwanese slate/schist rock (TRUE TRIPLANAR above ~35° slope — ZERO zebra banding!)
          vec3 rockClose = ttsTriplanar(uRockSampler, vPositionW, wN, 0.085);
          vec3 rockMacro = ttsTriplanar(uRockSampler, vPositionW + vec3(19.0, 7.0, -13.0), wN, 0.014);
          vec3 colRock = mix(rockClose, rockMacro, 0.30);
          float rockLuma = dot(colRock, vec3(0.299, 0.587, 0.114));
          // Noise-broken fracture tone + faint geological bedding (broad, soft)
          float rockVar = 0.86 + 0.26 * macroHi + 0.05 * sin(vPositionW.y * 0.18 + vPositionW.x * 0.04 + macroLo * 14.0)
                        + 0.045 * sin(vPositionW.y * 0.55 + macroLo * 7.0);
          colRock = mix(vec3(rockLuma), colRock, 0.34) * vec3(0.78, 0.82, 0.84) * rockVar;
          colRock *= mix(vec3(0.92, 0.98, 1.07), vec3(1.06, 0.98, 0.87), macroVLo);
          // Humid subtropical moss & ferns clinging to fractured cliff ledges
          float mossW = smoothstep(0.38, 0.78, macroMd) * (1.0 - smoothstep(46.0, 66.0, slopeDeg));
          colRock = mix(colRock, vec3(0.16, 0.30, 0.14), mossW * 0.52);
          // Phase-5c fern/moss mats specifically on near-horizontal ledges and
          // fracture benches (35-52 deg): brighter yellow-green high-frequency
          // speckle that reads as fern growth from the road, not camo blobs.
          float ledgeFern = smoothstep(30.0, 40.0, slopeDeg) * (1.0 - smoothstep(50.0, 64.0, slopeDeg))
                          * smoothstep(0.42, 0.75, ttsNoise2(wXZ * 0.14 + vec2(-3.3, 9.4)));
          float fernSpeckle = ttsNoise2(vPositionW.xz * 0.9 + vPositionW.yy * 0.7);
          colRock = mix(colRock, vec3(0.20, 0.38, 0.15) * (0.75 + 0.5 * fernSpeckle), ledgeFern * 0.42);

          // 4) Dark grey coastal cobble & river gravel bars
          vec3 colCobble = ttsNoTilePlanar(uCobbleSampler, wXZ, 0.085, 0.022, macroHi);
          float wetBand = 1.0 - smoothstep(0.0, 2.0, vPositionW.y);
          colCobble *= mix(0.95, 0.54, wetBand);

          // 5) Huadong Rift Valley flooded & terraced rice paddies (X in [-2560..-1460], gentle slopes!)
          vec3 colValley = colGrass * vec3(0.96, 1.04, 0.88);
          float inRift = smoothstep(-2580.0, -2260.0, wXZ.x) * (1.0 - smoothstep(-1680.0, -1420.0, wXZ.x))
                       * (1.0 - smoothstep(5.0, 14.0, slopeDeg));
          float paddyWaterSheen = 0.0;
          if (inRift > 0.02) {
            mat2 farmRot = mat2(0.981, -0.191, 0.191, 0.981);
            vec2 fUV0 = farmRot * wXZ;
            // Noise-wobbled parcel coordinates: bunds follow the land instead
            // of razor-straight grid lines (real Chishang/Yuli field shapes).
            vec2 wob = vec2(ttsNoise2(fUV0 * 0.045 + vec2(3.1, 8.7)), ttsNoise2(fUV0 * 0.045 + vec2(-5.2, 1.4))) - 0.5;
            vec2 fUV = fUV0 + wob * 5.5;
            vec2 cellSz = vec2(74.0, 48.0);
            vec2 parcelId = floor(fUV / cellSz);
            vec2 pLoc = fract(fUV / cellSz);
            float pRnd = ttsHash21(parcelId);
            float pRnd2 = ttsHash21(parcelId + vec2(37.2, -19.4));
            // Secondary sub-parcels split some fields into paired crop strips
            vec2 subId = parcelId * 7.0 + floor(pLoc * vec2(2.0, 1.0));
            float subRnd = ttsHash21(subId + vec2(11.7, 4.3));

            // Authentic Chishang / Yuli patchwork: flooded / young-shoot /
            // mature / golden parcels, each with its own crop state.
            vec3 cFlood  = vec3(0.16, 0.31, 0.27);
            vec3 cYoung  = vec3(0.42, 0.72, 0.20);
            vec3 cMature = vec3(0.25, 0.52, 0.18);
            vec3 cGolden = vec3(0.70, 0.64, 0.20);
            float stateRnd = mix(pRnd, subRnd, step(0.5, pRnd2) * 0.55);
            vec3 paddyCol = stateRnd < 0.30
              ? mix(cFlood, cYoung, stateRnd / 0.30)
              : stateRnd < 0.62
                ? mix(cYoung, cMature, (stateRnd - 0.30) / 0.32)
                : mix(cMature, cGolden, clamp((stateRnd - 0.62) / 0.24, 0.0, 1.0));
            float isFloodedRaw = 1.0 - smoothstep(0.0, 0.34, stateRnd);

            // Young-shoot rows: wavy planting stripes along the parcel's long
            // axis, broken by noise so they read as seedlings, not texture.
            float shootRow = fract(pLoc.y * 11.0 + ttsNoise2(fUV * 0.35) * 0.35);
            float shootMask = smoothstep(0.18, 0.42, shootRow) * smoothstep(0.85, 0.6, shootRow);
            float shootAmt = (1.0 - isFloodedRaw) * (stateRnd > 0.34 && stateRnd < 0.62 ? 1.0 : 0.35);
            paddyCol *= 1.0 - shootAmt * shootMask * 0.30;
            paddyCol += vec3(0.03, 0.06, 0.015) * shootAmt * shootMask;

            float bx = min(pLoc.x, 1.0 - pLoc.x);
            float by = min(pLoc.y, 1.0 - pLoc.y);
            float bundWob = (ttsNoise2(fUV * 0.12) - 0.5) * 0.012;
            float bund = smoothstep(0.015 + bundWob, 0.045 + bundWob, bx) * smoothstep(0.018 + bundWob, 0.05 + bundWob, by);
            vec3 bundCol = mix(vec3(0.22, 0.30, 0.16), vec3(0.34, 0.27, 0.18), pRnd2) * (0.82 + 0.3 * macroHi);
            // Damp inner bund shadow line just inside the field edge
            float bundShadow = smoothstep(0.045, 0.10, bx) * smoothstep(0.05, 0.11, by);
            paddyCol *= mix(0.78, 1.0, bundShadow);
            paddyCol = mix(bundCol, paddyCol * (0.86 + 0.26 * macroHi), bund);

            // Flooded mirror parcels: animated ripple sheen over deep centre
            // water, fresnel sky reflection synced to the live horizon colour.
            float isFlooded = isFloodedRaw * bund;
            if (isFlooded > 0.01) {
              vec2 cellC = (pLoc - 0.5) * vec2(2.0, 2.0);
              float centreDepth = 1.0 - clamp(dot(cellC, cellC), 0.0, 1.0);
              float ripple = sin(pLoc.x * 46.0 - uTime * 1.4 + ttsNoise2(fUV * 0.16) * 9.0)
                           * sin(pLoc.y * 34.0 + uTime * 0.9);
              vec3 floodCol = mix(vec3(0.20, 0.34, 0.34), vec3(0.10, 0.22, 0.24), centreDepth * 0.7);
              floodCol *= 0.92 + 0.10 * ripple;
              // Sparse young shoots poking through the floodwater
              floodCol = mix(floodCol, cYoung * 1.15, shootMask * 0.35);
              vec3 viewDir = normalize(vEyePosition.xyz - vPositionW);
              float fres = pow(1.0 - max(dot(wN, viewDir), 0.0), 3.0);
              paddyWaterSheen = isFlooded * (0.26 + 0.62 * fres + 0.06 * sin(uTime * 0.8 + pRnd * 20.0));
              vec3 skyWater = mix(floodCol, uHazeColor * 1.12, 0.52 + 0.48 * fres);
              paddyCol = mix(paddyCol, skyWater, clamp(paddyWaterSheen, 0.0, 1.0) * 0.78);
            }

            colValley = mix(colValley, paddyCol, inRift * 0.86);
          }

          // Combine base biome weights + physical slope rock/soil overrides (cliffs rock out smoothly above ~41°)
          float autoRockW = max(splatW.g * 0.85, smoothstep(35.0, 48.0, slopeDeg + (macroMd - 0.5) * 6.0));
          vec3 vegCol = mix(colGrass, colValley, clamp(splatW.b / max(splatW.r + splatW.b, 0.001), 0.0, 1.0));
          vegCol = mix(vegCol, colSoil, soilSlopeW * 0.68);
          vec3 landCol = mix(vegCol, colRock, clamp(autoRockW, 0.0, 1.0));

          // Final blend with dark grey coastal cobble shoreline & river gravel bars
          float cobbleW = clamp(splatW.a * (1.0 - autoRockW * 0.5), 0.0, 1.0);
          baseColor.rgb = mix(landCol, colCobble, cobbleW);
          // Phase-5c wet-rock darkening just above sea level (splash/tide zone):
          // rock & cobble within ~2.5 m of the waterline darken & saturate.
          float wetRockW = (1.0 - smoothstep(0.15, 2.6, vPositionW.y)) * clamp(autoRockW + cobbleW, 0.0, 1.0);
          baseColor.rgb *= mix(1.0, 0.66, wetRockW);
          baseColor.rgb = mix(baseColor.rgb, baseColor.rgb * vec3(0.85, 0.96, 0.99), wetRockW * 0.5);
        #endif
      `,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
        #ifdef TAIWAN_TERRAIN_SPLAT
          // Phase-5c triplanar rock normals: main strata/facet relief at the
          // diffuse tile scale plus a fine aggregate detail normal, blended
          // UDN-style and faded with distance to avoid shimmer. autoRockW was
          // computed in UPDATE_DIFFUSE (same main scope).
          {
            float rockNW = clamp(autoRockW, 0.0, 1.0);
            if (rockNW > 0.01) {
              float camDistN = length(vPositionW - vEyePosition.xyz);
              float nFade = rockNW * clamp(0.30 + 0.70 * exp(-camDistN * 0.0035), 0.0, 1.0);
              vec3 mainN = ttsTriplanarNormal(uRockNormalSampler, vPositionW, normalW, 0.085);
              vec3 detN = ttsTriplanarNormal(uRockDetailNormalSampler, vPositionW + vec3(13.7, 3.1, -7.9), normalW, 0.55);
              if (dot(detN, mainN) < 0.0) detN = -detN;
              vec3 rockN = normalize(mix(mainN, detN, 0.25 * exp(-camDistN * 0.012)));
              if (dot(rockN, normalW) < 0.0) rockN = -rockN;
              normalW = normalize(mix(normalW, rockN, 0.40 * nFade));
            }
          }
        #endif
      `,
      CUSTOM_FRAGMENT_BEFORE_FOG: `
        #ifdef TAIWAN_TERRAIN_SPLAT
          // Phase-5b exp2 height+distance haze tinted to the live horizon sky colour:
          // denser in the humid lowlands, thinner over alpine ridges, yet far
          // mountains still dissolve into blue-grey aerial perspective and the
          // shoreline melts into the ocean horizon (mirrors scene.fogDensity).
          float distCam = length(vPositionW - vEyePosition.xyz);
          float hDen = 0.62 + 0.55 * exp(-max(0.0, vPositionW.y - 15.0) * 0.0035);
          float fogTerms = distCam * 0.00050 * hDen;
          float exp2Fog = 1.0 - exp(-fogTerms * fogTerms);
          float ridgeMist = smoothstep(350.0, 1600.0, distCam) * smoothstep(120.0, 720.0, vPositionW.y) * 0.30;
          float hazeAmt = clamp(exp2Fog * 0.94 + ridgeMist * (1.0 - exp2Fog), 0.0, 0.90);
          vec3 mistCol = mix(uHazeColor, uHazeColor * vec3(0.80, 0.90, 1.10), smoothstep(90.0, 650.0, vPositionW.y));
          color.rgb = mix(color.rgb, mistCol, hazeAmt);
        #endif
      `,
    };
  }
}

/**
 * Create (or fetch cached) single shared 4-channel triplanar splatmap StandardMaterial
 * used across ALL active terrain chunks AND distant mountain super-chunks.
 */
export function getTerrainSplatMaterial(scene: Scene): StandardMaterial {
  return MaterialRegistry.forScene(scene).getOrCreate("taiwanTerrainSplatMat", () => {
    const mat = new StandardMaterial("taiwanTerrainSplatMat", scene);
    mat.diffuseColor = Color3.White();
    mat.specularColor = new Color3(0.05, 0.055, 0.055);
    mat.specularPower = 24;
    mat.emissiveColor = new Color3(0, 0, 0);
    // Receives the time-of-day driven sky-bounce ambient (scene.ambientColor) so back-lit cliffs stay legible.
    mat.ambientColor = new Color3(1, 1, 1);
    mat.maxSimultaneousLights = 6;
    mat.backFaceCulling = false;

    const loadTiled = (rel: string): Texture => {
      const t = new Texture(resolveAssetUrl(rel), scene, false, true, Texture.TRILINEAR_SAMPLINGMODE);
      t.wrapU = Texture.WRAP_ADDRESSMODE;
      t.wrapV = Texture.WRAP_ADDRESSMODE;
      t.anisotropicFilteringLevel = IS_LOW ? 2 : 8;
      return t;
    };

    const grass = createSubtropicalGrassTexture(scene);
    const soil = createLateriteSoilTexture(scene);
    const rock = loadTiled("textures/generated/rock-cliff.jpg");
    const rockNormal = createRockNormalTexture(scene, "terrainRockNormalTex", 8103, true, 2.0);
    const rockDetailNormal = createRockNormalTexture(scene, "terrainRockDetailNormalTex", 8104, false, 1.1);
    const cobble = createCoastalCobbleTexture(scene);

    new TaiwanTerrainSplatPlugin(scene, mat, { grass, soil, rock, rockNormal, rockDetailNormal, cobble });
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
      const w = field.getSplatWeights(x, h, z, slopeDeg);
      colors[vi * 4] = w.forest;
      colors[vi * 4 + 1] = w.rock;
      colors[vi * 4 + 2] = w.valley;
      colors[vi * 4 + 3] = w.beach;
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
