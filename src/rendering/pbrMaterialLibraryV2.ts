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
  Mesh,
  PBRMaterial,
  Scene,
  Texture,
  VertexBuffer,
} from "@babylonjs/core";
import { resolveAssetUrl } from "../engine/assetManager";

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
  | "pbrV2_vertexEmissive";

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
    tintHex: "#1E3044",
    metallic: 0.08,
    roughness: 0.07,
    glass: true,
    envIntensity: 1.35,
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
    metallic: 0.78,
    roughness: 0.36,
    vertexKind: "metal",
    envIntensity: 1.0,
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
      const orm = this.loadTex(
        `assets/pbr-v2/${spec.baseName}_orm.webp`,
        false,
        spec.uScale,
        spec.vScale,
        `${spec.id}_orm`,
      );

      mat.albedoTexture = albedo;
      mat.bumpTexture = normal;
      mat.bumpTexture.level = spec.bumpLevel;
      // OpenGL +Y tangent normals generated by build-pbr-v2-textures.mjs. With `invertY = false`
      // image-up is -dP/dv, so the derivative cotangent frame (meshes without TANGENT) flips Y.
      // glTF meshes ship explicit TANGENT w = sign(cross(N,T)·(-dP/dv)) and match exactly.
      mat.invertNormalMapX = false;
      mat.invertNormalMapY = true;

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

      // Prevent vertex colors from washing out textured PBR unless explicitly authored
      if (spec.alphaCutout) {
        albedo.hasAlpha = true;
        mat.useAlphaFromAlbedoTexture = true;
        mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
        mat.alphaCutOff = 0.45;
        mat.backFaceCulling = false;
        mat.useSpecularOverAlpha = false;
      } else {
        mat.backFaceCulling = true;
      }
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

  getReadinessAudit(): PbrV2ReadinessAudit {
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
