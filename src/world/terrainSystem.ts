import {
  Scene,
  Mesh,
  VertexData,
  StandardMaterial,
  MaterialPluginBase,
  Texture,
  DynamicTexture,
  Color3,
  Vector3,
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

/** Generate a rich seamless emerald subtropical forest canopy texture (512x512). */
function createForestCanopyTexture(scene: Scene): DynamicTexture {
  const S = 512;
  const tex = new DynamicTexture("terrainForestCanopyTex", { width: S, height: S }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const r = mulberry32(42119);

  // Deep subtropical base emerald-olive
  ctx.fillStyle = "#26512c";
  ctx.fillRect(0, 0, S, S);

  // Layered tree-crown clusters (wrapped seamlessly across borders)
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

  // Shadow hollows under dense canopy
  for (let i = 0; i < 240; i++) {
    drawWrappedDisc(r() * S, r() * S, 10 + r() * 20, "rgba(18, 42, 22, 0.45)");
  }
  // Mid-tone broadleaf emerald crowns
  const greens = [
    "rgba(42, 92, 46, 0.62)",
    "rgba(52, 108, 50, 0.56)",
    "rgba(36, 82, 42, 0.58)",
    "rgba(64, 118, 52, 0.46)",
    "rgba(32, 74, 38, 0.55)",
  ];
  for (let i = 0; i < 620; i++) {
    drawWrappedDisc(r() * S, r() * S, 6 + r() * 16, greens[Math.floor(r() * greens.length)]);
  }
  // Sunlit subtropical crown tips (warm jade/fern highlights)
  for (let i = 0; i < 360; i++) {
    drawWrappedDisc(r() * S, r() * S, 3 + r() * 7, "rgba(92, 146, 62, 0.34)");
  }

  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = IS_LOW ? 2 : 8;
  tex.update();
  return tex;
}

/** Generate a warm coastal East Taiwan pebble/sand beach texture (256x256). */
function createBeachSandTexture(scene: Scene): DynamicTexture {
  const S = 256;
  const tex = new DynamicTexture("terrainBeachSandTex", { width: S, height: S }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const r = mulberry32(99103);

  ctx.fillStyle = "#b8a684";
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 1600; i++) {
    const x = r() * S;
    const y = r() * S;
    const rad = 1 + r() * 3.5;
    ctx.fillStyle = r() > 0.5 ? "rgba(148,136,112,0.42)" : "rgba(210,196,166,0.38)";
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = IS_LOW ? 2 : 4;
  tex.update();
  return tex;
}

/**
 * Custom Babylon MaterialPlugin on StandardMaterial implementing a 4-channel
 * lush subtropical East Taiwan splatmap shader with:
 *  - World-space multi-scale tiling (zero UV seams across spatial chunks!)
 *  - Channel R: Lush emerald subtropical forest canopy (Coastal Range & Central Range)
 *  - Channel G: Stratified cliff rock (`rock-cliff.jpg`, steep >34° cliffs only)
 *  - Channel B: Fertile Rift Valley rice paddies & lowland grass (`grass-field.jpg` + subtle paddy grid)
 *  - Channel A: Coastal sand & pebble beach
 *  - Atmospheric aerial perspective (soft misty blue-emerald haze on distant mountains)
 *  - 100% native CascadedShadowGenerator shadow reception, SSAO2, ACES & Babylon Fog!
 */
class TaiwanTerrainSplatPlugin extends MaterialPluginBase {
  private readonly forestTex: Texture;
  private readonly rockTex: Texture;
  private readonly grassTex: Texture;
  private readonly sandTex: Texture;

  constructor(
    material: StandardMaterial,
    textures: { forest: Texture; rock: Texture; grass: Texture; sand: Texture },
  ) {
    super(material, "TaiwanTerrainSplat", 200, { TAIWAN_TERRAIN_SPLAT: true });
    this.forestTex = textures.forest;
    this.rockTex = textures.rock;
    this.grassTex = textures.grass;
    this.sandTex = textures.sand;
    this._enable(true);
  }

  prepareDefines(defines: MaterialDefines): void {
    defines["TAIWAN_TERRAIN_SPLAT"] = true;
  }

  getClassName(): string {
    return "TaiwanTerrainSplatPlugin";
  }

  getSamplers(samplers: string[]): void {
    samplers.push("uForestSampler", "uRockSampler", "uGrassSampler", "uSandSampler");
  }

  getUniforms() {
    return {
      ubo: [{ name: "uHazeColor", size: 3, type: "vec3" }],
      fragment: `
        #ifdef TAIWAN_TERRAIN_SPLAT
          uniform vec3 uHazeColor;
        #endif
      `,
    };
  }

  bindForSubMesh(uniformBuffer: UniformBuffer): void {
    uniformBuffer.updateColor3("uHazeColor", new Color3(0.64, 0.76, 0.80));
    const eff = this._material.getEffect();
    if (eff) {
      eff.setTexture("uForestSampler", this.forestTex);
      eff.setTexture("uRockSampler", this.rockTex);
      eff.setTexture("uGrassSampler", this.grassTex);
      eff.setTexture("uSandSampler", this.sandTex);
    }
  }

  getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType !== "fragment") return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
        #ifdef TAIWAN_TERRAIN_SPLAT
          uniform sampler2D uForestSampler;
          uniform sampler2D uRockSampler;
          uniform sampler2D uGrassSampler;
          uniform sampler2D uSandSampler;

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

          vec2 wXZ = vPositionW.xz;
          // Macro biome variation breaks up any tiling over kilometres of mountains
          float macroA = ttsNoise2(wXZ * 0.0042);
          float macroB = ttsNoise2(wXZ * 0.0155 + vec2(7.3, -4.1));
          float macroMix = macroA * 0.65 + macroB * 0.35;

          // 1) Lush emerald subtropical forest canopy (rich deep Taiwan rainforest greens!)
          vec3 forestClose = texture2D(uForestSampler, wXZ * 0.024).rgb;
          vec3 forestFar = texture2D(uForestSampler, wXZ * 0.0055 + vec2(0.31, 0.17)).rgb;
          vec3 colForest = mix(forestClose, forestFar, 0.45);
          // Deep lush emerald / jade / cedar greens counteracting warm golden sun so mountains NEVER read tan/olive
          vec3 jadeTint = mix(vec3(0.46, 0.96, 0.52), vec3(0.28, 0.76, 0.44), macroMix);
          colForest *= jadeTint;
          // Higher mountain ridges pick up cooler deep cypress/teal-emerald tone
          float altTint = smoothstep(80.0, 310.0, vPositionW.y);
          colForest = mix(colForest, colForest * vec3(0.72, 0.94, 0.92), altTint * 0.52);

          // 2) Stratified cliff rock (reusing Carbon rock-cliff.jpg ONLY on sheer cliffs >44deg)
          vec2 rockUV = vec2(wXZ.x + wXZ.y, vPositionW.y * 1.45) * 0.028;
          vec3 colRockA = texture2D(uRockSampler, rockUV).rgb;
          vec3 colRockB = texture2D(uRockSampler, wXZ * 0.018).rgb;
          vec3 colRock = mix(colRockB, colRockA, 0.62) * vec3(0.76, 0.80, 0.75);
          // Subtropical moss & fern cling on damp cliff ledges
          colRock = mix(colRock, vec3(0.14, 0.42, 0.20), smoothstep(0.42, 0.82, macroB) * 0.42);

          // 3) Rift Valley rice paddies & lush lowland grass (reusing Carbon grass-field.jpg + crisp emerald paddy patchwork)
          vec3 grassClose = texture2D(uGrassSampler, wXZ * 0.028).rgb;
          vec3 grassFar = texture2D(uGrassSampler, wXZ * 0.007).rgb;
          vec3 colValley = mix(grassClose, grassFar, 0.42) * vec3(0.62, 1.02, 0.56);
          // Huadong Rift Valley checkerboard rice-paddy parcels (X in [-2550..-1480])
          float inRift = smoothstep(-2550.0, -2250.0, wXZ.x) * (1.0 - smoothstep(-1680.0, -1420.0, wXZ.x));
          if (inRift > 0.02) {
            vec2 parcelId = floor(wXZ / vec2(92.0, 66.0));
            vec2 parcelLocal = fract(wXZ / vec2(92.0, 66.0));
            float pRnd = ttsHash21(parcelId);
            // Vibrant East Taiwan Chishang rice palette: young emerald, fresh lime-green, golden-emerald harvest
            vec3 paddyCol = mix(
              vec3(0.18, 0.56, 0.22),
              mix(vec3(0.32, 0.68, 0.24), vec3(0.56, 0.68, 0.24), smoothstep(0.65, 1.0, pRnd)),
              pRnd
            );
            // Crisp narrow raised grass/earth bunds between rice paddies
            float bund = smoothstep(0.012, 0.032, parcelLocal.x) * smoothstep(0.012, 0.032, 1.0 - parcelLocal.x)
                       * smoothstep(0.016, 0.038, parcelLocal.y) * smoothstep(0.016, 0.038, 1.0 - parcelLocal.y);
            paddyCol = mix(vec3(0.28, 0.36, 0.22), paddyCol, bund);
            // Subtle sunlit water reflection inside freshly planted paddies
            float wetPatch = smoothstep(0.82, 0.98, pRnd) * bund;
            paddyCol = mix(paddyCol, vec3(0.28, 0.54, 0.50), wetPatch * 0.32);
            colValley = mix(colValley, paddyCol * (0.86 + 0.26 * grassClose.g), inRift * 0.76);
          }

          // 4) Coastal sand / pebble beach
          vec3 colBeach = texture2D(uSandSampler, wXZ * 0.032).rgb * vec3(0.95, 0.93, 0.86);
          // Darker wet shoreline band near y = 0..1.3 m
          float wetBand = 1.0 - smoothstep(-0.2, 1.6, vPositionW.y);
          colBeach *= mix(1.0, 0.66, wetBand);

          baseColor.rgb = colForest * splatW.r
                        + colRock   * splatW.g
                        + colValley * splatW.b
                        + colBeach  * splatW.a;
        #endif
      `,
      CUSTOM_FRAGMENT_BEFORE_FOG: `
        #ifdef TAIWAN_TERRAIN_SPLAT
          // Gentle ETS2-style subtropical aerial perspective on distant mountain ranges
          float distCam = length(vPositionW - vEyePosition.xyz);
          float altBoost = smoothstep(35.0, 420.0, vPositionW.y);
          float hazeAmt = clamp((distCam - 420.0) / 2900.0, 0.0, 0.58) * (0.55 + 0.45 * altBoost);
          vec3 mountainMist = mix(uHazeColor, vec3(0.46, 0.62, 0.72), altBoost * 0.65);
          color.rgb = mix(color.rgb, mountainMist, hazeAmt);
        #endif
      `,
    };
  }
}

/**
 * Create (or fetch cached) single shared 4-channel splatmap StandardMaterial
 * used across ALL active terrain chunks AND distant mountain super-chunks.
 */
export function getTerrainSplatMaterial(scene: Scene): StandardMaterial {
  return MaterialRegistry.forScene(scene).getOrCreate("taiwanTerrainSplatMat", () => {
    const mat = new StandardMaterial("taiwanTerrainSplatMat", scene);
    mat.diffuseColor = Color3.White();
    mat.specularColor = new Color3(0.05, 0.06, 0.05);
    mat.specularPower = 18;
    mat.emissiveColor = new Color3(0.025, 0.035, 0.025);

    const loadTiled = (rel: string): Texture => {
      const t = new Texture(resolveAssetUrl(rel), scene, false, true, Texture.TRILINEAR_SAMPLINGMODE);
      t.wrapU = Texture.WRAP_ADDRESSMODE;
      t.wrapV = Texture.WRAP_ADDRESSMODE;
      t.anisotropicFilteringLevel = IS_LOW ? 2 : 8;
      return t;
    };

    const forest = createForestCanopyTexture(scene);
    const rock = loadTiled("textures/generated/rock-cliff.jpg");
    const grass = loadTiled("textures/generated/grass-field.jpg");
    const sand = createBeachSandTexture(scene);

    new TaiwanTerrainSplatPlugin(mat, { forest, rock, grass, sand });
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
}

/**
 * Build one heightmapped, vertex-splat-weighted terrain mesh patch for a spatial chunk
 * or distant mountain super-chunk.
 *
 * Automatically omits triangles inside tunnel portal cutout boxes (`cutTunnelPortals: true`)
 * so mountain terrain NEVER clips through `玉長隧道` portals!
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

  // Sample heights onto a padded grid (cols+2 x rows+2) for exact seamless normals across chunk borders!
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

      // Seamless central-difference normal using padded samples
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
      // Omit terrain quad inside tunnel portal openings so mountain never blocks tunnel entrance!
      if (opts.cutTunnelPortals && field.isInTunnelPortalCutout(cx, cz)) {
        continue;
      }
      const i00 = r * cols + c;
      const i10 = i00 + 1;
      const i01 = i00 + cols;
      const i11 = i01 + 1;
      // Babylon LH front-face winding (upward normal +Y): (i00, i10, i11) & (i00, i11, i01)
      indices.push(i00, i10, i11, i00, i11, i01);
    }
  }

  const posList: number[] = Array.from(positions);
  const normList: number[] = Array.from(normals);
  const uvList: number[] = Array.from(uvs);
  const colList: number[] = Array.from(colors);

  // Add subtle downward 5m edge skirts around all 4 patch borders so distant/portal LOD boundaries NEVER show a sky pinhole!
  const skirtDrop = 5.5;
  const addSkirtRun = (verts: number[], flip: boolean) => {
    const base = posList.length / 3;
    for (let k = 0; k < verts.length; k++) {
      const vi = verts[k];
      posList.push(positions[vi * 3], positions[vi * 3 + 1] - skirtDrop, positions[vi * 3 + 2]);
      normList.push(normals[vi * 3], normals[vi * 3 + 1], normals[vi * 3 + 2]);
      uvList.push(uvs[vi * 2], uvs[vi * 2 + 1]);
      colList.push(colors[vi * 4], colors[vi * 4 + 1], colors[vi * 4 + 2], colors[vi * 4 + 3]);
    }
    for (let k = 0; k < verts.length - 1; k++) {
      const t0 = verts[k], t1 = verts[k + 1];
      const b0 = base + k, b1 = base + k + 1;
      if (flip) indices.push(t0, b1, b0, t0, t1, b1);
      else indices.push(t0, b0, b1, t0, b1, t1);
    }
  };
  const topRow: number[] = [];
  const botRow: number[] = [];
  const leftCol: number[] = [];
  const rightCol: number[] = [];
  for (let i = 0; i <= N; i++) {
    botRow.push(i);
    topRow.push(N * cols + i);
    leftCol.push(i * cols);
    rightCol.push(i * cols + N);
  }
  addSkirtRun(botRow, false);
  addSkirtRun(topRow, true);
  addSkirtRun(leftCol, true);
  addSkirtRun(rightCol, false);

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
  mesh.receiveShadows = opts.receiveShadows ?? true;
  mesh.isPickable = false;
  if (!mesh.isVerticesDataPresent(VertexBuffer.ColorKind)) {
    mesh.setVerticesData(VertexBuffer.ColorKind, colList, false, 4);
  }
  mesh.computeWorldMatrix(true);
  mesh.freezeWorldMatrix();
  return mesh;
}
