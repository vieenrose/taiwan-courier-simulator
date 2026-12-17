import {
  Scene, Material, StandardMaterial, PBRMaterial, Color3,
} from "@babylonjs/core";

export interface SolidMatOpts {
  emissive?: string;
  alpha?: number;
  backFaceCulling?: boolean;
  specular?: [number, number, number];
  /** Provide a unique key when the caller will mutate this material per-frame (e.g. brake/indicator lights). */
  mutableKey?: string;
}

export interface MaterialRegistryStats {
  registeredCount: number;
  sceneMaterialCount: number;
  cacheHits: number;
  cacheMisses: number;
}

const REGISTRY_BY_SCENE = new WeakMap<object, MaterialRegistry>();

function normHex(hex: string): string {
  return hex.trim().toLowerCase();
}

/**
 * Centralized cache & deduplication registry for shared Babylon PBR/Standard materials.
 *
 * Eliminates the v6 524-material explosion where loops created fresh materials per prop,
 * collapsing the scene to <50 shared materials and enabling aggressive draw-call batching.
 */
export class MaterialRegistry {
  private readonly scene: Scene | null;
  private readonly cache = new Map<string, Material>();
  private hits = 0;
  private misses = 0;

  constructor(scene: Scene | null) {
    this.scene = scene;
  }

  /** Returns the singleton MaterialRegistry bound to a Babylon Scene. */
  static forScene(scene: Scene): MaterialRegistry {
    let reg = REGISTRY_BY_SCENE.get(scene);
    if (!reg) {
      reg = new MaterialRegistry(scene);
      REGISTRY_BY_SCENE.set(scene, reg);
    }
    return reg;
  }

  /** Retrieve a cached material by key, or create and register it once. */
  getOrCreate<T extends Material>(key: string, factory: () => T): T {
    const existing = this.cache.get(key);
    if (existing) {
      this.hits++;
      return existing as T;
    }
    this.misses++;
    const created = factory();
    this.cache.set(key, created);
    return created;
  }

  has(key: string): boolean {
    return this.cache.has(key);
  }

  get(key: string): Material | undefined {
    return this.cache.get(key);
  }

  /**
   * Deduplicated StandardMaterial factory keyed by visual properties rather than caller mesh name.
   * Pass `mutableKey` if the caller dynamically mutates emissive/alpha on this instance.
   */
  getSolid(nameHint: string, colorHex: string, opts?: SolidMatOpts): StandardMaterial {
    const c = normHex(colorHex);
    const e = opts?.emissive ? normHex(opts.emissive) : "";
    const a = opts?.alpha !== undefined ? opts.alpha.toFixed(3) : "1";
    const bfc = opts?.backFaceCulling === false ? "0" : "1";
    const sp = opts?.specular ? opts.specular.map((v) => v.toFixed(2)).join(",") : "0.10,0.10,0.10";
    const key = opts?.mutableKey
      ? `solid:mut:${opts.mutableKey}`
      : `solid:${c}|e:${e}|a:${a}|bfc:${bfc}|s:${sp}`;

    return this.getOrCreate(key, () => {
      if (!this.scene) {
        throw new Error("MaterialRegistry.getSolid requires a Babylon Scene");
      }
      const mat = new StandardMaterial(opts?.mutableKey ? nameHint : `reg_${nameHint}`, this.scene);
      mat.diffuseColor = Color3.FromHexString(colorHex);
      if (opts?.emissive) mat.emissiveColor = Color3.FromHexString(opts.emissive);
      if (opts?.alpha !== undefined) {
        mat.alpha = opts.alpha;
        mat.transparencyMode = StandardMaterial.MATERIAL_ALPHABLEND;
      }
      if (opts?.backFaceCulling === false) mat.backFaceCulling = false;
      const spec = opts?.specular ?? [0.1, 0.1, 0.1];
      mat.specularColor = new Color3(spec[0], spec[1], spec[2]);
      return mat;
    });
  }

  /**
   * Shared light galvanized aluminum/steel sign-backing material so roadside signs
   * never read as pitch-black slabs when viewed from behind.
   */
  getSignBackMetal(usePbr: boolean): StandardMaterial | PBRMaterial {
    return this.getOrCreate(`signBackMetal:${usePbr ? "pbr" : "std"}`, () => {
      if (!this.scene) {
        throw new Error("MaterialRegistry.getSignBackMetal requires a Babylon Scene");
      }
      if (usePbr) {
        const m = new PBRMaterial("reg_signBackMetalPBR", this.scene);
        m.albedoColor = Color3.FromHexString("#adb4ba");
        m.metallic = 0.45;
        m.roughness = 0.52;
        m.environmentIntensity = 0.85;
        return m;
      }
      const m = new StandardMaterial("reg_signBackMetal", this.scene);
      m.diffuseColor = Color3.FromHexString("#adb4ba");
      m.specularColor = new Color3(0.25, 0.27, 0.29);
      m.emissiveColor = new Color3(0.06, 0.065, 0.07);
      return m;
    });
  }

  /** Canonical registry key count and hit/miss counters. */
  stats(): MaterialRegistryStats {
    return {
      registeredCount: this.cache.size,
      sceneMaterialCount: this.scene ? this.scene.materials.length : this.cache.size,
      cacheHits: this.hits,
      cacheMisses: this.misses,
    };
  }

  /**
   * Phase 8: drop cached materials that are no longer referenced by any scene mesh
   * (e.g. one-off solid colours baked into shared vertex-colour batches). Safe to
   * call after chunk builds; future getOrCreate/getSolid calls recreate on demand.
   */
  disposeUnused(protectedMats: readonly Material[] = []): number {
    if (!this.scene) return 0;
    const used = new Set<Material>();
    for (const mesh of this.scene.meshes) {
      const mat = mesh.material;
      if (!mat) continue;
      if (Array.isArray(mat)) for (const m of mat) used.add(m);
      else used.add(mat);
      if (mesh.subMeshes) {
        for (const sm of mesh.subMeshes) {
          const smMat = typeof sm.getMaterial === "function" ? sm.getMaterial(false) : null;
          if (smMat) used.add(smMat);
        }
      }
    }
    const keep = new Set<Material>(protectedMats);
    let disposed = 0;
    for (const [key, mat] of Array.from(this.cache.entries())) {
      if (keep.has(mat) || used.has(mat)) continue;
      this.cache.delete(key);
      mat.dispose(false, false);
      disposed++;
    }
    return disposed;
  }

  clear(): void {
    this.cache.clear();
    this.hits = 0;
    this.misses = 0;
  }
}
