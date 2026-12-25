/**
 * WP20.1 — Shared PBR v2 Material Library (`src/rendering/pbrMaterialLibraryV2.ts`).
 *
 * Loads optimized 1024×1024 WebP PBR texture sets (`albedo` sRGB, `normal` linear OpenGL +Y,
 * `orm` linear R=AO / G=Roughness / B=Metallic) from `public/assets/pbr-v2/` via Vite
 * `resolveAssetUrl()` (zero CDN calls, `--base ./` compatible).
 *
 * Exposes 12 named `pbrV2_*` PBRMaterials plus `applyWorldBoxUv()` for crisp,
 * distortion-free world-proportional UV scaling across aprons, piers, walls, roofs,
 * granaries, terraces, and hills.
 */

import {
  Color3,
  DynamicTexture,
  Mesh,
  PBRMaterial,
  Scene,
  Texture,
  VertexBuffer,
} from "@babylonjs/core";
import { resolveAssetUrl } from "../engine/assetManager";
import { IS_AA_MODE } from "../quality";

export type PbrV2MaterialId =
  | "pbrV2_asphaltApron"
  | "pbrV2_concretePier"
  | "pbrV2_concreteWall"
  | "pbrV2_corrugatedRoof"
  | "pbrV2_buildingFacade"
  | "pbrV2_weatheredSteel"
  | "pbrV2_grassSlope"
  | "pbrV2_rockCliff"
  | "pbrV2_gravelShoulder"
  | "pbrV2_foliageAlpha"
  | "pbrV2_vehicleClearcoat"
  | "pbrV2_glassRefl"
  | "pbrV2_vertexPaint"
  | "pbrV2_vertexMetal"
  | "pbrV2_vertexEmissive"
  | "pbrV2_fleetLiveryAtlas"
  | "pbrV2_cockpitLeather"
  | "pbrV2_windshieldRain"
  | "pbrV2_courierUniform"
  | "pbrV2_foliageBark"
  | "pbrV2_qilouSignAtlas"
  | "pbrV2_qilouInteriorAtlas"
  | "pbrV2_apronWearDecal"
  | "pbrV2_cardboardParcel";

/** WP20.2 shared `COLOR_0` vertex-tinted singletons (lazy: allocated on first glTF rebind). */
export const PBR_V2_VERTEX_IDS: readonly PbrV2MaterialId[] = [
  "pbrV2_vertexPaint",
  "pbrV2_vertexMetal",
  "pbrV2_vertexEmissive",
];

export interface PbrV2SetSpec {
  readonly id: PbrV2MaterialId;
  readonly baseName: string | null;
  readonly uScale: number;
  readonly vScale: number;
  readonly bumpLevel: number;
  readonly tintHex?: string;
  readonly alphaCutout?: boolean;
  readonly envIntensity?: number;
  readonly metallic?: number;
  readonly roughness?: number;
  readonly clearcoat?: boolean;
  readonly glass?: boolean;
  /** WP20.2: untextured COLOR_0-driven singleton (`paint` | `metal` | `emissive`). */
  readonly vertexKind?: "paint" | "metal" | "emissive";
  /** WP20.3 + WP20.5a: procedurally synthesized shared singletons (zero external CDN/fetch). */
  readonly procKind?: "fleetLivery" | "cockpitLeather" | "windshieldRain" | "courierUniform" | "foliageBark" | "qilouSign" | "qilouInterior" | "apronWear" | "cardboardParcel";
  /** Lazily created (not part of `ensureAll()` eager pool). */
  readonly lazy?: boolean;
}

const PBR_V2_SPECS: readonly PbrV2SetSpec[] = [
  {
    id: "pbrV2_asphaltApron",
    baseName: "asphalt",
    uScale: 1,
    vScale: 1,
    bumpLevel: 0.45,
    envIntensity: 0.62,
  },
  {
    id: "pbrV2_concretePier",
    baseName: "concrete-apron",
    uScale: 1,
    vScale: 1,
    bumpLevel: 0.92,
    envIntensity: 0.76,
  },
  {
    id: "pbrV2_concreteWall",
    baseName: "concrete-wall",
    uScale: 1,
    vScale: 1,
    bumpLevel: 0.78,
    envIntensity: 0.78,
  },
  {
    id: "pbrV2_corrugatedRoof",
    baseName: "corrugated-metal",
    uScale: 1,
    vScale: 1,
    bumpLevel: 1.05,
    envIntensity: 1.05,
  },
  {
    id: "pbrV2_buildingFacade",
    baseName: "building-facade",
    uScale: 1,
    vScale: 1,
    bumpLevel: 0.82,
    envIntensity: 0.86,
  },
  {
    id: "pbrV2_weatheredSteel",
    baseName: "rusty-steel",
    uScale: 1,
    vScale: 1,
    bumpLevel: 0.95,
    envIntensity: 0.98,
  },
  {
    id: "pbrV2_grassSlope",
    baseName: "grass-field",
    uScale: 1,
    vScale: 1,
    bumpLevel: 0.75,
    envIntensity: 0.65,
  },
  {
    id: "pbrV2_rockCliff",
    baseName: "rock-cliff",
    uScale: 1,
    vScale: 1,
    bumpLevel: 1.08,
    envIntensity: 0.68,
  },
  {
    id: "pbrV2_gravelShoulder",
    baseName: "gravel-dirt",
    uScale: 1,
    vScale: 1,
    bumpLevel: 0.92,
    envIntensity: 0.66,
  },
  {
    id: "pbrV2_foliageAlpha",
    baseName: "tree-foliage",
    uScale: 1,
    vScale: 1,
    bumpLevel: 0.55,
    alphaCutout: true,
    envIntensity: 0.72,
    lazy: true,
  },
  {
    id: "pbrV2_vehicleClearcoat",
    baseName: null,
    uScale: 1,
    vScale: 1,
    bumpLevel: 0,
    tintHex: "#E8EEF4",
    metallic: 0.22,
    roughness: 0.26,
    clearcoat: true,
    envIntensity: 1.15,
    lazy: true,
  },
  {
    id: "pbrV2_glassRefl",
    baseName: null,
    uScale: 1,
    vScale: 1,
    bumpLevel: 0,
    tintHex: "#152336",
    metallic: 0.08,
    roughness: 0.06,
    glass: true,
    envIntensity: 1.48,
  },
  {
    id: "pbrV2_vertexPaint",
    baseName: null,
    uScale: 1,
    vScale: 1,
    bumpLevel: 0,
    metallic: 0.0,
    roughness: 0.52,
    vertexKind: "paint",
    envIntensity: 0.9,
    lazy: true,
  },
  {
    id: "pbrV2_vertexMetal",
    baseName: null,
    uScale: 1,
    vScale: 1,
    bumpLevel: 0,
    metallic: 0.85,
    roughness: 0.24,
    vertexKind: "metal",
    envIntensity: 1.15,
    lazy: true,
  },
  {
    id: "pbrV2_vertexEmissive",
    baseName: null,
    uScale: 1,
    vScale: 1,
    bumpLevel: 0,
    vertexKind: "emissive",
    lazy: true,
  },
  // WP20.3: strictly 6 net new shared singletons
  {
    id: "pbrV2_fleetLiveryAtlas",
    baseName: null,
    uScale: 1,
    vScale: 1,
    bumpLevel: 0,
    metallic: 0.16,
    roughness: 0.24,
    clearcoat: true,
    procKind: "fleetLivery",
    envIntensity: 1.05,
    lazy: true,
  },
  {
    id: "pbrV2_cockpitLeather",
    baseName: null,
    uScale: 12,
    vScale: 12,
    bumpLevel: 0.18,
    metallic: 0.04,
    roughness: 0.62,
    procKind: "cockpitLeather",
    envIntensity: 0.92,
    lazy: true,
  },
  {
    id: "pbrV2_windshieldRain",
    baseName: null,
    uScale: 1,
    vScale: 1,
    bumpLevel: 0.85,
    metallic: 0.06,
    roughness: 0.08,
    procKind: "windshieldRain",
    envIntensity: 1.25,
    lazy: true,
  },
  {
    id: "pbrV2_courierUniform",
    baseName: null,
    uScale: 8,
    vScale: 8,
    bumpLevel: 0.48,
    metallic: 0.0,
    roughness: 0.84,
    procKind: "courierUniform",
    envIntensity: 0.56,
    lazy: true,
  },
  {
    id: "pbrV2_foliageBark",
    baseName: null,
    uScale: 2,
    vScale: 4,
    bumpLevel: 0.85,
    metallic: 0.0,
    roughness: 0.88,
    procKind: "foliageBark",
    envIntensity: 0.62,
    lazy: true,
  },
  {
    id: "pbrV2_qilouSignAtlas",
    baseName: null,
    uScale: 1,
    vScale: 1,
    bumpLevel: 0,
    metallic: 0.05,
    roughness: 0.42,
    procKind: "qilouSign",
    envIntensity: 0.72,
    lazy: true,
  },
  // WP20.5a (+2m exact max under 93m ceiling, leaving +2m free for WP20.5b under 95m cap!)
  {
    id: "pbrV2_qilouInteriorAtlas",
    baseName: null,
    uScale: 1,
    vScale: 1,
    bumpLevel: 0,
    metallic: 0.02,
    roughness: 0.55,
    procKind: "qilouInterior",
    envIntensity: 0.5,
    lazy: true,
  },
  {
    id: "pbrV2_apronWearDecal",
    baseName: null,
    uScale: 1,
    vScale: 1,
    bumpLevel: 0,
    metallic: 0.08,
    roughness: 0.78,
    procKind: "apronWear",
    envIntensity: 0.4,
    lazy: true,
  },
  {
    id: "pbrV2_cardboardParcel",
    baseName: null,
    uScale: 1,
    vScale: 1,
    bumpLevel: 0.42,
    metallic: 0.0,
    roughness: 0.88,
    procKind: "cardboardParcel",
    envIntensity: 0.48,
    lazy: true,
  },
];

export interface PbrV2ReadinessAudit {
  readonly totalMaterials: number;
  readonly texturedMaterialCount: number;
  readonly readyTexturedCount: number;
  readonly readyIds: string[];
  readonly pendingIds: string[];
  readonly failedIds: string[];
}

/**
 * Generate crisp world-proportional triplanar box UVs in meters (`metersPerTile`)
 * on a mesh so boxes/cylinders/aprons never stretch 1×1 UVs across large slabs!
 * Respects existing mesh local `position` and `normal` (works pre- or post-merge).
 */
export function applyWorldBoxUv(mesh: Mesh, metersPerTile: number): Mesh {
  const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
  const norm = mesh.getVerticesData(VertexBuffer.NormalKind);
  if (!pos || !norm) return mesh;
  const count = pos.length / 3;
  const inv = 1 / Math.max(0.25, metersPerTile);
  const out = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const px = pos[i * 3 + 0]!;
    const py = pos[i * 3 + 1]!;
    const pz = pos[i * 3 + 2]!;
    const nx = Math.abs(norm[i * 3 + 0]!);
    const ny = Math.abs(norm[i * 3 + 1]!);
    const nz = Math.abs(norm[i * 3 + 2]!);
    let u = 0;
    let v = 0;
    if (ny >= nx && ny >= nz) {
      // Top / bottom horizontal slab
      u = px * inv;
      v = pz * inv;
    } else if (nx >= nz) {
      // Left / right vertical wall (v = -y: glTF/`invertY = false` top-left UV origin keeps textures upright)
      u = pz * inv;
      v = -py * inv;
    } else {
      // Front / back vertical wall
      u = px * inv;
      v = -py * inv;
    }
    out[i * 2 + 0] = u;
    out[i * 2 + 1] = v;
  }
  mesh.setVerticesData(VertexBuffer.UVKind, out);
  return mesh;
}

/** Paint uniform vertex color (optionally used as subtle tint over neutral concrete/metal). */
export function setUniformVertexColor(mesh: Mesh, hex: string): Mesh {
  const c = Color3.FromHexString(hex);
  const n = mesh.getTotalVertices();
  if (n <= 0) return mesh;
  const buf = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    buf[i * 4 + 0] = c.r;
    buf[i * 4 + 1] = c.g;
    buf[i * 4 + 2] = c.b;
    buf[i * 4 + 3] = 1;
  }
  mesh.setVerticesData(VertexBuffer.ColorKind, buf);
  mesh.hasVertexAlpha = false;
  mesh.useVertexColors = true;
  return mesh;
}

export class PbrMaterialLibraryV2 {
  readonly scene: Scene;
  private readonly materials = new Map<PbrV2MaterialId, PBRMaterial>();
  private readonly texErrors = new Set<string>();
  private readonly maxAniso: number;
  private initialized = false;

  private static readonly byScene = new WeakMap<Scene, PbrMaterialLibraryV2>();

  constructor(scene: Scene) {
    this.scene = scene;
    this.maxAniso = Math.min(8, scene.getEngine().getCaps().maxAnisotropy || 4);
  }

  static forScene(scene: Scene): PbrMaterialLibraryV2 {
    let lib = PbrMaterialLibraryV2.byScene.get(scene);
    if (!lib) {
      lib = new PbrMaterialLibraryV2(scene);
      PbrMaterialLibraryV2.byScene.set(scene, lib);
    }
    return lib;
  }

  /** Eagerly allocate the 12 textured/clearcoat/glass `pbrV2_*` PBRMaterials and kick off WebP loads. */
  ensureAll(): void {
    if (this.initialized) return;
    this.initialized = true;
    for (const spec of PBR_V2_SPECS) {
      if (spec.lazy) continue;
      this.createMaterial(spec);
    }
  }

  /** True if `name` is one of the shared singleton ids (glTF placeholder rebinding). */
  static isSharedId(name: string): name is PbrV2MaterialId {
    return PBR_V2_SPECS.some((s) => s.id === name);
  }

  /** All currently allocated singleton materials (pass as `keep` set to prune passes). */
  allocatedMaterials(): PBRMaterial[] {
    return [...this.materials.values()];
  }

  /** Count of distinct singleton materials currently allocated (telemetry). */
  get allocatedCount(): number {
    return this.materials.size;
  }

  get(id: PbrV2MaterialId): PBRMaterial {
    const existing = this.materials.get(id);
    if (existing) {
      // Keep singleton telemetry honest: re-register if an earlier prune pass detached it.
      if (this.scene.materials.indexOf(existing) < 0) this.scene.addMaterial(existing);
      return existing;
    }
    const spec = PBR_V2_SPECS.find((s) => s.id === id);
    if (!spec) throw new Error(`Unknown PBR v2 material id: ${id}`);
    return this.createMaterial(spec);
  }

  /** Create a tinted variant sharing the same loaded GPU textures (no extra HTTP fetches!). */
  cloneTinted(id: PbrV2MaterialId, variantName: string, hexTint: string, opts?: { roughnessMul?: number; metallic?: number }): PBRMaterial {
    const base = this.get(id);
    const fullName = `pbrV2_${variantName}`;
    const existing = this.scene.getMaterialByName(fullName);
    if (existing instanceof PBRMaterial) return existing;
    const cloned = base.clone(fullName);
    cloned.albedoColor = Color3.FromHexString(hexTint);
    if (opts?.roughnessMul !== undefined) cloned.roughness = opts.roughnessMul;
    if (opts?.metallic !== undefined) cloned.metallic = opts.metallic;
    return cloned;
  }

  private loadTex(relPath: string, isSrgb: boolean, uScale: number, vScale: number, label: string): Texture {
    const url = resolveAssetUrl(relPath);
    // WP20.2: `invertY = false` (glTF top-left UV origin) for ALL shared sets so procedural
    // meshes (applyWorldBoxUv, v = -y) and rebound `.glb` assets sample identically.
    const tex = new Texture(
      url,
      this.scene,
      false,
      false,
      Texture.TRILINEAR_SAMPLINGMODE,
      undefined,
      () => {
        this.texErrors.add(label);
      },
    );
    tex.name = `${label}_tex`;
    tex.gammaSpace = isSrgb;
    tex.uScale = uScale;
    tex.vScale = vScale;
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    tex.anisotropicFilteringLevel = this.maxAniso;
    return tex;
  }

  private createMaterial(spec: PbrV2SetSpec): PBRMaterial {
    const existing = this.scene.getMaterialByName(spec.id);
    if (existing instanceof PBRMaterial) {
      this.materials.set(spec.id, existing);
      return existing;
    }

    const mat = new PBRMaterial(spec.id, this.scene);
    mat.albedoColor = spec.tintHex ? Color3.FromHexString(spec.tintHex) : Color3.White();
    mat.environmentIntensity = spec.envIntensity ?? 0.72;
    mat.directIntensity = 1.45;
    mat.useRadianceOcclusion = true;
    mat.useHorizonOcclusion = true;
    mat.maxSimultaneousLights = 4;

    if (spec.baseName) {
      const albedo = this.loadTex(
        `assets/pbr-v2/${spec.baseName}_albedo.webp`,
        true,
        spec.uScale,
        spec.vScale,
        `${spec.id}_albedo`,
      );
      const normal = this.loadTex(
        `assets/pbr-v2/${spec.baseName}_normal.webp`,
        false,
        spec.uScale,
        spec.vScale,
        `${spec.id}_normal`,
      );
      mat.albedoTexture = albedo;
      mat.bumpTexture = normal;
      mat.bumpTexture.level = spec.bumpLevel;
      // OpenGL +Y tangent normals generated by build-pbr-v2-textures.mjs. With `invertY = false`
      // image-up is -dP/dv, so the derivative cotangent frame (meshes without TANGENT) flips Y.
      // glTF meshes ship explicit TANGENT w = sign(cross(N,T)·(-dP/dv)) and match exactly.
      mat.invertNormalMapX = false;
      mat.invertNormalMapY = true;

      // M13.3 AA VRAM budget: keep full 1024² albedo+normal on every PBR set; skip redundant
      // 1024² ORM maps on purely dielectric sets in AA mode (-47.9 MB VRAM, zero visual loss).
      const skipDielectricOrmInAa = IS_AA_MODE && spec.id !== "pbrV2_weatheredSteel";
      if (skipDielectricOrmInAa) {
        mat.metallic = 0.0;
        mat.roughness =
          spec.id === "pbrV2_asphaltApron" ? 0.78
          : spec.id === "pbrV2_corrugatedRoof" ? 0.56
          : spec.id === "pbrV2_foliageAlpha" ? 0.72
          : 0.86;
      } else {
        const orm = this.loadTex(
          `assets/pbr-v2/${spec.baseName}_orm.webp`,
          false,
          spec.uScale,
          spec.vScale,
          `${spec.id}_orm`,
        );
        // CRITICAL: Babylon multiplies metallicTexture B & G by `metallic` & `roughness`.
        // Keeping both at 1.0 preserves the exact calibrated values packed in *_orm.webp!
        mat.metallicTexture = orm;
        mat.useAmbientOcclusionFromMetallicTextureRed = true;
        mat.useRoughnessFromMetallicTextureGreen = true;
        mat.useMetallnessFromMetallicTextureBlue = true;
        mat.useRoughnessFromMetallicTextureAlpha = false;
        mat.metallic = 1.0;
        mat.roughness = 1.0;
        mat.ambientTextureStrength = 0.85;
      }

      // Prevent vertex colors from washing out textured PBR unless explicitly authored
      if (spec.alphaCutout) {
        albedo.hasAlpha = true;
        mat.useAlphaFromAlbedoTexture = true;
        mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
        mat.alphaCutOff = 0.42;
        mat.backFaceCulling = false;
        mat.twoSidedLighting = true;
        mat.useSpecularOverAlpha = false;
      } else {
        mat.backFaceCulling = true;
      }
    } else if (spec.procKind) {
      this.configureProceduralSingleton(mat, spec);
    } else if (spec.clearcoat) {
      mat.metallic = spec.metallic ?? 0.22;
      mat.roughness = spec.roughness ?? 0.26;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 0.88;
      mat.clearCoat.roughness = 0.14;
      mat.clearCoat.indexOfRefraction = 1.5;
      mat.backFaceCulling = true;
    } else if (spec.vertexKind) {
      // Untextured COLOR_0-driven singleton: vertex colours carry tint × baked self-AO.
      mat.albedoColor = Color3.White();
      mat.backFaceCulling = true;
      if (spec.vertexKind === "emissive") {
        mat.unlit = true;
        mat.disableLighting = true;
        mat.environmentIntensity = 0;
      } else {
        mat.metallic = spec.metallic ?? 0;
        mat.roughness = spec.roughness ?? 0.5;
      }
    } else if (spec.glass) {
      mat.metallic = spec.metallic ?? 0.08;
      mat.roughness = spec.roughness ?? 0.07;
      mat.alpha = 0.48;
      mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
      mat.backFaceCulling = false;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 1.0;
      mat.clearCoat.roughness = 0.05;
    }

    this.materials.set(spec.id, mat);
    return mat;
  }

  private configureProceduralSingleton(mat: PBRMaterial, spec: PbrV2SetSpec): void {
    const s = this.scene;
    const mkBump = (name: string, size: number, fn: (x: number, y: number, s: number) => [number, number, number]) => {
      const tex = new DynamicTexture(name, { width: size, height: size }, s, true);
      const ctx = tex.getContext() as CanvasRenderingContext2D;
      const img = ctx.createImageData(size, size);
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const [nx, ny, nz] = fn(x, y, size);
          const l = Math.hypot(nx, ny, nz) || 1;
          const i = (y * size + x) * 4;
          img.data[i] = Math.round(((nx / l) * 0.5 + 0.5) * 255);
          img.data[i + 1] = Math.round(((ny / l) * 0.5 + 0.5) * 255);
          img.data[i + 2] = Math.round(((nz / l) * 0.5 + 0.5) * 255);
          img.data[i + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      tex.update(false);
      tex.wrapU = Texture.WRAP_ADDRESSMODE;
      tex.wrapV = Texture.WRAP_ADDRESSMODE;
      tex.gammaSpace = false;
      tex.uScale = spec.uScale;
      tex.vScale = spec.vScale;
      return tex;
    };

    if (spec.procKind === "cockpitLeather") {
      // Fine isotropic automotive matte vinyl grain normal (zero coarse corduroy waves!)
      mat.albedoColor = Color3.White();
      mat.metallic = 0.04;
      mat.roughness = 0.62;
      mat.bumpTexture = mkBump("pbrV2_cockpitLeatherNrm", 256, (x, y) => {
        const h1 = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
        const h2 = Math.sin(x * 39.3468 + y * 11.135) * 24634.6345;
        const n1 = (h1 - Math.floor(h1)) * 2 - 1;
        const n2 = (h2 - Math.floor(h2)) * 2 - 1;
        return [n1 * 0.22, n2 * 0.22, 1.0];
      });
      mat.bumpTexture.level = spec.bumpLevel;
      mat.backFaceCulling = true;
    } else if (spec.procKind === "courierUniform") {
      // Woven short-sleeve polo & cargo trouser textile micro-normal (matte cloth, zero plastic sheen!)
      mat.albedoColor = Color3.White();
      mat.metallic = 0.0;
      mat.roughness = 0.84;
      mat.bumpTexture = mkBump("pbrV2_courierUniformNrm", 128, (x, y) => [
        Math.sin(x * Math.PI * 0.5) * 0.16,
        Math.cos(y * Math.PI * 0.5) * 0.16,
        1.0,
      ]);
      mat.bumpTexture.level = spec.bumpLevel;
      mat.backFaceCulling = true;
    } else if (spec.procKind === "foliageBark") {
      mat.albedoColor = Color3.White();
      mat.metallic = 0.0;
      mat.roughness = 0.88;
      mat.bumpTexture = mkBump("pbrV2_foliageBarkNrm", 256, (x, y, sz) => {
        const u = (x / sz) * Math.PI * 2;
        const v = (y / sz) * Math.PI * 2;
        return [
          Math.cos(u * 14 + Math.sin(v * 3) * 1.8) * 0.55 + Math.cos(u * 29) * 0.22,
          Math.sin(v * 18) * 0.20,
          1.0,
        ];
      });
      mat.bumpTexture.level = spec.bumpLevel;
      mat.backFaceCulling = true;
    } else if (spec.procKind === "windshieldRain") {
      // WP20.5b: High-res 1024×512 micro-droplet beaded wet glass w/ polar dual-wiper arcs;
      // dry states stay clear (alpha <= 0.09); M4CockpitRig repaints droplets & swept arcs live.
      const dt = new DynamicTexture("pbrV2_windshieldRainTex", { width: 1024, height: 512 }, s, false);
      dt.hasAlpha = true;
      const ctx = dt.getContext() as CanvasRenderingContext2D;
      ctx.clearRect(0, 0, 1024, 512);
      dt.update(false);
      mat.albedoColor = new Color3(0.92, 0.96, 1.0);
      mat.albedoTexture = dt;
      mat.opacityTexture = dt;
      mat.useAlphaFromAlbedoTexture = true;
      mat.emissiveTexture = dt;
      mat.emissiveColor = new Color3(0.62, 0.72, 0.82);
      mat.unlit = true;
      mat.disableDepthWrite = true;
      mat.metallic = 0.0;
      mat.roughness = 0.14;
      mat.clearCoat.isEnabled = false;
      mat.alpha = 0.55;
      mat.alphaMode = 1; // ALPHA_ADD: pure specular raindrop highlights, ZERO dark windshield dimming!
      mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
      mat.backFaceCulling = false;
    } else if (spec.procKind === "fleetLivery") {
      const W = 1024;
      const H = 512;
      const tex = new DynamicTexture("pbrV2_fleetLiveryAtlasTex", { width: W, height: H }, s, true);
      const ctx = tex.getContext() as CanvasRenderingContext2D;
      const brands: readonly { bg: string; stripe: string; accent: string; zh: string; en: string; plate: string; tag: string }[] = [
        { bg: "#F6F8F7", stripe: "#065F46", accent: "#FACC15", zh: "山貓宅急送", en: "LYNXHOME EXPRESS", plate: "KLC-2074", tag: "東台灣宅配 · 低碳輕型車隊" },
        { bg: "#F2F7F7", stripe: "#0F766E", accent: "#5EEAD4", zh: "竹風快運", en: "ZHUFENG EXPRESS", plate: "TTT-3508", tag: "花東當日配 · 綠色物流" },
        { bg: "#FBF7F5", stripe: "#B91C1C", accent: "#F8FAFC", zh: "東榮貨運", en: "DONGRONG FREIGHT", plate: "HLN-8821", tag: "台9/台11線 · 常溫貨運" },
        { bg: "#F1F6FA", stripe: "#0369A1", accent: "#38BDF8", zh: "台灣海鷗通", en: "TAIWAN SEAGULL LINK", plate: "TTT-9902", tag: "冷凍 -18.0°C / 冷藏 +3.5°C" },
      ];
      brands.forEach((b, idx) => {
        const y0 = idx * 128;
        ctx.fillStyle = b.bg;
        ctx.fillRect(0, y0, W, 128);
        // Bold crisp livery lower band + double accent stripe
        ctx.fillStyle = b.stripe;
        ctx.fillRect(0, y0 + 78, W, 50);
        ctx.fillStyle = b.accent;
        ctx.fillRect(0, y0 + 68, W, 10);
        ctx.fillStyle = b.stripe;
        ctx.fillRect(0, y0, W, 8);
        // Stylized safe-parody wing/cat diamond emblem badge on left
        ctx.fillStyle = b.stripe;
        ctx.beginPath();
        ctx.roundRect(22, y0 + 18, 42, 42, 8);
        ctx.fill();
        ctx.fillStyle = b.accent;
        ctx.beginPath();
        ctx.moveTo(43, y0 + 25);
        ctx.lineTo(56, y0 + 39);
        ctx.lineTo(43, y0 + 53);
        ctx.lineTo(30, y0 + 39);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = b.stripe;
        ctx.font = "bold 46px 'Noto Sans TC','PingFang TC',sans-serif";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(b.zh, 76, y0 + 40);
        ctx.fillStyle = "#1E293B";
        ctx.font = "bold 20px 'Noto Sans TC',sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(b.en, 530, y0 + 42);
        ctx.textAlign = "left";
        // Crisp Taiwan commercial parody license plate (`KLC-2074` etc.)
        ctx.fillStyle = "#FFFFFF";
        ctx.strokeStyle = "#111827";
        ctx.lineWidth = 5;
        ctx.fillRect(776, y0 + 16, 224, 48);
        ctx.strokeRect(776, y0 + 16, 224, 48);
        ctx.fillStyle = "#0F172A";
        ctx.font = "bold 30px monospace";
        ctx.textAlign = "center";
        ctx.fillText(b.plate, 888, y0 + 41);
        ctx.fillStyle = "#FFFFFF";
        ctx.font = "bold 22px 'Noto Sans TC',sans-serif";
        ctx.textAlign = "left";
        ctx.fillText(b.tag, 34, y0 + 104);
      });
      tex.update(false);
      tex.gammaSpace = true;
      mat.albedoTexture = tex;
      mat.metallic = 0.14;
      mat.roughness = 0.24;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 0.86;
      mat.clearCoat.roughness = 0.12;
      mat.backFaceCulling = true;
    } else if (spec.procKind === "qilouSign") {
      const W = 1024;
      const H = 512;
      const tex = new DynamicTexture("pbrV2_qilouSignAtlasTex", { width: W, height: H }, s, true);
      const ctx = tex.getContext() as CanvasRenderingContext2D;
      const shops: readonly { bg: string; fg: string; border: string; chars: readonly [string, string] }[] = [
        { bg: "#B91C1C", fg: "#FEF08A", border: "#FCA5A5", chars: ["便", "當"] },
        { bg: "#1D4ED8", fg: "#FFFFFF", border: "#93C5FD", chars: ["茶", "行"] },
        { bg: "#15803D", fg: "#FEF9C3", border: "#86EFAC", chars: ["五", "金"] },
        { bg: "#D97706", fg: "#FFFFFF", border: "#FDE68A", chars: ["藥", "局"] },
        { bg: "#6D28D9", fg: "#FFFFFF", border: "#DDD6FE", chars: ["早", "餐"] },
        { bg: "#0E7490", fg: "#FFFFFF", border: "#A5F3FC", chars: ["冷", "飲"] },
      ];
      const cw = W / 6;
      shops.forEach((sh, i) => {
        const x0 = i * cw;
        ctx.fillStyle = sh.bg;
        ctx.fillRect(x0, 0, cw, H);
        ctx.strokeStyle = sh.border;
        ctx.lineWidth = 8;
        ctx.strokeRect(x0 + 8, 8, cw - 16, H - 16);
        ctx.fillStyle = sh.fg;
        ctx.font = "bold 112px 'Noto Sans TC','PingFang TC',sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(sh.chars[0], x0 + cw / 2, H * 0.32);
        ctx.fillText(sh.chars[1], x0 + cw / 2, H * 0.68);
      });
      tex.update(false);
      tex.gammaSpace = true;
      mat.albedoTexture = tex;
      mat.emissiveTexture = tex;
      mat.emissiveColor = new Color3(0.20, 0.20, 0.20);
      mat.metallic = 0.05;
      mat.roughness = 0.42;
      mat.backFaceCulling = true;
    } else if (spec.procKind === "qilouInterior") {
      // WP20.5c-2: Deeply shaded, warm-lit recessed Taiwan street-level shopfront interiors (1024×512)
      // Dark ceilings/walls, warm radial pendant falloff, wood/stainless counters, shaded shelves &
      // glass beverage fridges, half-rolled corrugated security shutters, warm floor bounce & Fresnel glass sheen!
      const W = 1024;
      const H = 512;
      const tex = new DynamicTexture("pbrV2_qilouInteriorAtlasTex", { width: W, height: H }, s, true);
      const ctx = tex.getContext() as CanvasRenderingContext2D;
      const bays: readonly {
        wallTop: string; wallBot: string; counter: string; counterTop: string;
        lamp: string; shelfBg: string; label: string; kind: "bento" | "tea" | "hw" | "pharm" | "bfast" | "drink";
      }[] = [
        { wallTop: "#17120E", wallBot: "#2A1F16", counter: "#5A3B22", counterTop: "#8B6947", lamp: "#FFD285", shelfBg: "#1F1610", label: "便當", kind: "bento" },
        { wallTop: "#15120F", wallBot: "#261E17", counter: "#432E1E", counterTop: "#73543A", lamp: "#FFE0A3", shelfBg: "#1B1511", label: "茶",   kind: "tea" },
        { wallTop: "#14181D", wallBot: "#232A32", counter: "#36404A", counterTop: "#5C6874", lamp: "#D8E9FA", shelfBg: "#191E24", label: "五金", kind: "hw" },
        { wallTop: "#192120", wallBot: "#283634", counter: "#5D6E6B", counterTop: "#9AA9A6", lamp: "#E6F8EE", shelfBg: "#1C2725", label: "藥",   kind: "pharm" },
        { wallTop: "#18130E", wallBot: "#2E2116", counter: "#644324", counterTop: "#9E7648", lamp: "#FFE299", shelfBg: "#21170F", label: "早",   kind: "bfast" },
        { wallTop: "#101B20", wallBot: "#1B2E36", counter: "#2B4652", counterTop: "#5A7D8C", lamp: "#CBE8FA", shelfBg: "#132229", label: "飲",   kind: "drink" },
      ];
      const bw = W / 6;
      let seed = 42421;
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 0xffffffff;
      };
      bays.forEach((b, i) => {
        const x0 = i * bw;
        // 1. Deep shadowed interior back wall & recessed ceiling depth gradient
        const bg = ctx.createLinearGradient(x0, 0, x0, H);
        bg.addColorStop(0, "#0A0B0D");
        bg.addColorStop(0.22, b.wallTop);
        bg.addColorStop(0.68, b.wallBot);
        bg.addColorStop(1, "#0E0C0A");
        ctx.fillStyle = bg;
        ctx.fillRect(x0, 0, bw, H);

        // Subtle vertical wall tile / plaster depth streaks
        for (let sx = 0; sx < bw; sx += 18) {
          ctx.fillStyle = sx % 36 === 0 ? "rgba(0,0,0,0.12)" : "rgba(255,245,230,0.025)";
          ctx.fillRect(x0 + sx, 0, 2, H * 0.72);
        }

        // 2. Half-rolled corrugated steel security shutter at top doorway (dark metallic ribs + bottom lip!)
        const shutterH = 74 + (i % 3) * 14;
        for (let ry = 0; ry < shutterH; ry += 7) {
          const g = ry % 14 === 0 ? 46 : 32;
          ctx.fillStyle = `rgb(${g}, ${g + 2}, ${g + 5})`;
          ctx.fillRect(x0, ry, bw, 6);
          ctx.fillStyle = "rgba(0,0,0,0.45)";
          ctx.fillRect(x0, ry + 6, bw, 1);
        }
        ctx.fillStyle = "#191D22";
        ctx.fillRect(x0, shutterH, bw, 9);
        const dropSh = ctx.createLinearGradient(0, shutterH + 9, 0, shutterH + 46);
        dropSh.addColorStop(0, "rgba(0,0,0,0.72)");
        dropSh.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = dropSh;
        ctx.fillRect(x0, shutterH + 9, bw, 37);

        // 3. Soft recessed wall shelves & shaded blurred merchandise / beverage fridge silhouettes
        const shelfTop = shutterH + 42;
        ctx.fillStyle = b.shelfBg;
        ctx.fillRect(x0 + 12, shelfTop, bw - 24, H * 0.56 - shelfTop);
        ctx.strokeStyle = "rgba(0,0,0,0.55)";
        ctx.lineWidth = 3;
        ctx.strokeRect(x0 + 12, shelfTop, bw - 24, H * 0.56 - shelfTop);

        if (b.kind === "drink" || b.kind === "pharm" || b.kind === "bento") {
          // Cool backlit glass beverage fridge on left half + warm shelf on right
          const fx = x0 + 16, fw = bw * 0.42, fy = shelfTop + 6, fh = H * 0.56 - shelfTop - 12;
          const fg = ctx.createLinearGradient(fx, fy, fx, fy + fh);
          fg.addColorStop(0, b.kind === "bento" ? "rgba(255,232,190,0.28)" : "rgba(186,230,253,0.34)");
          fg.addColorStop(1, "rgba(15,28,36,0.55)");
          ctx.fillStyle = fg;
          ctx.fillRect(fx, fy, fw, fh);
          for (let row = 0; row < 4; row++) {
            const ry = fy + 18 + row * (fh / 4.2);
            ctx.fillStyle = "rgba(20,26,30,0.65)";
            ctx.fillRect(fx, ry, fw, 3);
            for (let k = 0; k < 5; k++) {
              const bh = 12 + rand() * 14;
              const palette = ["#4A6B5C", "#7C523A", "#3B5978", "#8A6D3B", "#6B4540"];
              ctx.fillStyle = palette[Math.floor(rand() * palette.length)]!;
              ctx.globalAlpha = 0.65;
              ctx.fillRect(fx + 5 + k * ((fw - 10) / 5), ry - bh, 8, bh);
            }
            ctx.globalAlpha = 1;
          }
          // Vertical fridge frame mullion
          ctx.strokeStyle = "rgba(160,180,190,0.25)";
          ctx.lineWidth = 2;
          ctx.strokeRect(fx, fy, fw, fh);
        }

        // Soft ambient shelving rows across rear
        const sStart = (b.kind === "drink" || b.kind === "pharm" || b.kind === "bento") ? x0 + bw * 0.54 : x0 + 18;
        const sEnd = x0 + bw - 16;
        for (let row = 0; row < 3; row++) {
          const ry = shelfTop + 34 + row * 42;
          if (ry > H * 0.56) break;
          ctx.fillStyle = "rgba(10,8,6,0.75)";
          ctx.fillRect(sStart, ry, sEnd - sStart, 5);
          for (let xx = sStart + 3; xx < sEnd - 10; xx += 11 + rand() * 6) {
            const bh = 10 + rand() * 18;
            const v = Math.floor(55 + rand() * 65);
            ctx.fillStyle = `rgba(${v + 28}, ${v + 16}, ${v}, 0.62)`;
            ctx.fillRect(xx, ry - bh, 7 + rand() * 4, bh);
          }
        }

        // 4. Warm radial glowing pendant lamps casting realistic cone falloff
        for (const px of [x0 + bw * 0.30, x0 + bw * 0.70]) {
          const ly = shutterH + 22;
          ctx.strokeStyle = "rgba(20,18,16,0.9)";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(px, shutterH);
          ctx.lineTo(px, ly - 5);
          ctx.stroke();
          // Lamp shade dome
          ctx.fillStyle = "#1E1B18";
          ctx.beginPath();
          ctx.arc(px, ly, 12, Math.PI, 0);
          ctx.fill();
          // Soft warm volumetric light pool
          const cone = ctx.createRadialGradient(px, ly + 8, 2, px, ly + 115, 118);
          cone.addColorStop(0, "rgba(255,244,210,0.68)");
          cone.addColorStop(0.28, b.lamp === "#D8E9FA" || b.lamp === "#CBE8FA" ? "rgba(205,230,250,0.22)" : "rgba(255,208,132,0.26)");
          cone.addColorStop(1, "rgba(255,190,100,0)");
          ctx.fillStyle = cone;
          ctx.fillRect(x0, shutterH, bw, H * 0.75 - shutterH);
          // Bright bulb core
          ctx.fillStyle = "#FFF8E1";
          ctx.beginPath();
          ctx.arc(px, ly + 3, 4.5, 0, Math.PI * 2);
          ctx.fill();
        }

        // 5. Recessed warm wood / brushed-steel service counter + dark lower kickplate
        const cy = H * 0.62;
        ctx.fillStyle = b.counter;
        ctx.fillRect(x0 + 8, cy, bw - 16, H - cy);
        // Subtle vertical timber slats on counter front
        for (let sx = x0 + 16; sx < x0 + bw - 12; sx += 14) {
          ctx.fillStyle = "rgba(0,0,0,0.22)";
          ctx.fillRect(sx, cy + 10, 2, H - cy - 10);
        }
        // Highlighted countertop lip
        const tg = ctx.createLinearGradient(x0, cy - 8, x0, cy + 10);
        tg.addColorStop(0, b.counterTop);
        tg.addColorStop(1, b.counter);
        ctx.fillStyle = tg;
        ctx.fillRect(x0 + 5, cy - 6, bw - 10, 14);
        // Dark base kickplate AO
        ctx.fillStyle = "rgba(0,0,0,0.62)";
        ctx.fillRect(x0, H - 36, bw, 36);
        // Soft warm counter reflection sheen
        const refl = ctx.createLinearGradient(x0, cy + 12, x0, H - 36);
        refl.addColorStop(0, "rgba(255,220,160,0.14)");
        refl.addColorStop(0.5, "rgba(255,210,140,0.04)");
        refl.addColorStop(1, "rgba(0,0,0,0.28)");
        ctx.fillStyle = refl;
        ctx.fillRect(x0 + 8, cy + 12, bw - 16, H - cy - 48);

        // Subtle muted warm calligraphy shop placard (zero bright loud MS-Paint blocks!)
        ctx.fillStyle = "rgba(250,236,204,0.52)";
        ctx.font = "600 22px 'Noto Sans TC',sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(b.label, x0 + bw * 0.5, cy + 56);

        // 6. Soft diagonal exterior window-glass Fresnel reflection gradient + dark vignette border
        ctx.save();
        ctx.beginPath();
        ctx.rect(x0, 0, bw, H);
        ctx.clip();
        const gl = ctx.createLinearGradient(x0 - 20, 0, x0 + bw + 30, H * 0.85);
        gl.addColorStop(0, "rgba(210,228,242,0.10)");
        gl.addColorStop(0.32, "rgba(220,236,248,0.02)");
        gl.addColorStop(0.46, "rgba(235,244,252,0.11)");
        gl.addColorStop(0.55, "rgba(220,236,248,0.01)");
        gl.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = gl;
        ctx.fillRect(x0, 0, bw, H);
        ctx.restore();

        // Dark recessed side jamb vignette framing each arcade bay
        const vl = ctx.createLinearGradient(x0, 0, x0 + 22, 0);
        vl.addColorStop(0, "rgba(0,0,0,0.72)");
        vl.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = vl;
        ctx.fillRect(x0, 0, 22, H);
        const vr = ctx.createLinearGradient(x0 + bw - 22, 0, x0 + bw, 0);
        vr.addColorStop(0, "rgba(0,0,0,0)");
        vr.addColorStop(1, "rgba(0,0,0,0.72)");
        ctx.fillStyle = vr;
        ctx.fillRect(x0 + bw - 22, 0, 22, H);
      });
      tex.update(false);
      tex.gammaSpace = true;
      mat.albedoTexture = tex;
      mat.emissiveTexture = tex;
      mat.emissiveColor = new Color3(0.66, 0.56, 0.42);
      mat.metallic = 0.04;
      mat.roughness = 0.42;
      mat.backFaceCulling = false;
    } else if (spec.procKind === "cardboardParcel") {
      // WP20.5c-2: Corrugated kraft cardboard PBR (fiber grain, packing tape H-strip, white barcode shipping label!)
      const W = 512, H = 512;
      const tex = new DynamicTexture("pbrV2_cardboardParcelTex", { width: W, height: H }, s, true);
      const ctx = tex.getContext() as CanvasRenderingContext2D;
      ctx.fillStyle = "#B68C5A";
      ctx.fillRect(0, 0, W, H);
      let seed = 88131;
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 0xffffffff;
      };
      // Corrugated horizontal fluting & organic kraft fiber flecks
      for (let y = 0; y < H; y += 6) {
        ctx.fillStyle = y % 12 === 0 ? "rgba(92,62,32,0.10)" : "rgba(235,205,165,0.07)";
        ctx.fillRect(0, y, W, 3);
      }
      for (let i = 0; i < 4200; i++) {
        const fx = rand() * W, fy = rand() * H;
        ctx.fillStyle = rand() > 0.5 ? "rgba(74,48,22,0.16)" : "rgba(238,210,168,0.14)";
        ctx.fillRect(fx, fy, 2 + rand() * 6, 1.2);
      }
      // Subtle flap crease & edge darkening AO
      ctx.strokeStyle = "rgba(62,38,18,0.45)";
      ctx.lineWidth = 4;
      ctx.strokeRect(4, 4, W - 8, H - 8);
      ctx.beginPath();
      ctx.moveTo(0, H * 0.5);
      ctx.lineTo(W, H * 0.5);
      ctx.stroke();
      // Glossy darker-tan packing tape H-strip across center seam & edges
      ctx.fillStyle = "rgba(156, 114, 64, 0.78)";
      ctx.fillRect(0, H * 0.5 - 30, W, 60);
      ctx.fillStyle = "rgba(255, 240, 215, 0.14)";
      ctx.fillRect(0, H * 0.5 - 26, W, 10);
      ctx.fillStyle = "rgba(148, 106, 56, 0.56)";
      ctx.fillRect(0, 0, 28, H);
      ctx.fillRect(W - 28, 0, 28, H);
      // Crisp white parcel barcode shipping label (parody `山貓宅急送`!)
      const lx = 58, ly = 54, lw = 192, lh = 132;
      ctx.fillStyle = "#F5F4F0";
      ctx.fillRect(lx, ly, lw, lh);
      ctx.strokeStyle = "#2C353D";
      ctx.lineWidth = 2;
      ctx.strokeRect(lx + 2, ly + 2, lw - 4, lh - 4);
      ctx.fillStyle = "#065F46";
      ctx.fillRect(lx + 4, ly + 4, lw - 8, 28);
      ctx.fillStyle = "#FACC15";
      ctx.font = "bold 16px 'Noto Sans TC',sans-serif";
      ctx.textAlign = "left";
      ctx.fillText("山貓宅急送", lx + 12, ly + 24);
      ctx.fillStyle = "#1E252B";
      ctx.font = "bold 12px monospace";
      ctx.fillText("TTT-204 · B2C", lx + 12, ly + 50);
      ctx.fillRect(lx + 12, ly + 58, lw - 24, 2);
      // Crisp barcode stripes
      let bx = lx + 14;
      while (bx < lx + lw - 18) {
        const bw2 = rand() > 0.55 ? 4 : 2;
        ctx.fillRect(bx, ly + 68, bw2, 42);
        bx += bw2 + (rand() > 0.5 ? 4 : 2);
      }
      ctx.font = "10px monospace";
      ctx.fillText("8802-4510-2074", lx + 16, ly + 122);
      // Subtle "fragile / this side up" corner handling icons (dark kraft ink)
      ctx.fillStyle = "rgba(52,32,16,0.62)";
      ctx.font = "bold 22px 'Noto Sans TC',sans-serif";
      ctx.fillText("小心輕放 ↑↑", W - 190, H - 46);
      tex.update(false);
      tex.gammaSpace = true;
      mat.albedoTexture = tex;
      mat.albedoColor = Color3.White();
      mat.bumpTexture = mkBump("pbrV2_cardboardParcelNrm", 256, (x, y) => [
        Math.sin(y * 0.65) * 0.22 + (Math.sin(x * 12.7 + y * 53.3) % 1) * 0.08,
        Math.cos(y * 0.65) * 0.30,
        1.0,
      ]);
      mat.bumpTexture.level = spec.bumpLevel;
      mat.metallic = 0.0;
      mat.roughness = 0.88;
      mat.backFaceCulling = true;
    } else if (spec.procKind === "apronWear") {
      // WP20.5a: Subtle tire-turn scuffs (left half) + cast-iron storm-drain grate (right half)
      const W = 512;
      const H = 256;
      const tex = new DynamicTexture("pbrV2_apronWearDecalTex", { width: W, height: H }, s, false);
      tex.hasAlpha = true;
      const ctx = tex.getContext() as CanvasRenderingContext2D;
      ctx.clearRect(0, 0, W, H);
      // Left half: twin curved rubber tire-turn scuff marks + faint oil spot
      for (const off of [0, 38]) {
        ctx.strokeStyle = "rgba(18, 20, 24, 0.38)";
        ctx.lineWidth = 14;
        ctx.beginPath();
        ctx.arc(100 + off * 0.2, 260, 175 - off, -Math.PI * 0.92, -Math.PI * 0.14);
        ctx.stroke();
      }
      const oil = ctx.createRadialGradient(135, 130, 8, 135, 130, 52);
      oil.addColorStop(0, "rgba(16, 18, 20, 0.42)");
      oil.addColorStop(1, "rgba(16, 18, 20, 0)");
      ctx.fillStyle = oil;
      ctx.fillRect(70, 70, 130, 130);
      // Right half: weathered Taiwan cast-iron storm-drain grate
      ctx.fillStyle = "#3A4048";
      ctx.fillRect(300, 56, 168, 144);
      ctx.fillStyle = "#111418";
      for (let gx = 0; gx < 6; gx++) {
        ctx.fillRect(314 + gx * 24, 70, 14, 116);
      }
      ctx.strokeStyle = "#646E78";
      ctx.lineWidth = 6;
      ctx.strokeRect(303, 59, 162, 138);
      tex.update(false);
      tex.gammaSpace = true;
      mat.albedoTexture = tex;
      mat.opacityTexture = tex;
      mat.useAlphaFromAlbedoTexture = true;
      mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
      mat.metallic = 0.08;
      mat.roughness = 0.80;
      mat.zOffset = -3;
      mat.zOffsetUnits = -3;
      mat.backFaceCulling = true;
    }
  }

  getReadinessAudit(): PbrV2ReadinessAudit {
    this.ensureAll();
    const readyIds: string[] = [];
    const pendingIds: string[] = [];
    const failedIds: string[] = [];
    let texturedMaterialCount = 0;

    for (const spec of PBR_V2_SPECS) {
      if (!spec.baseName) continue;
      texturedMaterialCount++;
      const mat = this.materials.get(spec.id);
      if (!mat) {
        pendingIds.push(spec.id);
        continue;
      }
      const a = mat.albedoTexture as Texture | null;
      const n = mat.bumpTexture as Texture | null;
      const o = mat.metallicTexture as Texture | null;
      const failed =
        this.texErrors.has(`${spec.id}_albedo`) ||
        this.texErrors.has(`${spec.id}_normal`) ||
        this.texErrors.has(`${spec.id}_orm`);
      if (failed) {
        failedIds.push(spec.id);
      } else if (a?.isReady() && n?.isReady() && o?.isReady()) {
        readyIds.push(spec.id);
      } else {
        pendingIds.push(spec.id);
      }
    }

    return {
      totalMaterials: this.materials.size,
      texturedMaterialCount,
      readyTexturedCount: readyIds.length,
      readyIds,
      pendingIds,
      failedIds,
    };
  }

  async waitUntilReady(timeoutMs = 15000): Promise<PbrV2ReadinessAudit> {
    this.ensureAll();
    const t0 = performance.now();
    while (performance.now() - t0 < timeoutMs) {
      const aud = this.getReadinessAudit();
      if (aud.pendingIds.length === 0 || aud.failedIds.length > 0 && aud.readyTexturedCount + aud.failedIds.length >= aud.texturedMaterialCount) {
        return aud;
      }
      await new Promise((r) => setTimeout(r, 80));
    }
    return this.getReadinessAudit();
  }

  dispose(): void {
    for (const mat of this.materials.values()) {
      mat.albedoTexture?.dispose();
      mat.bumpTexture?.dispose();
      mat.metallicTexture?.dispose();
      mat.dispose();
    }
    this.materials.clear();
    this.initialized = false;
  }
}
