/**
 * WP20.1 + WP20.2 — Modular glTF 2.0 / Binary `.glb` Asset Library (`src/assets/glbAssetLibrary.ts`).
 *
 * Provides cached `SceneLoader.LoadAssetContainerAsync`, instantiation, automatic
 * shadow-caster/receiver registration, `environmentIntensity` & anisotropic filtering
 * setup, and clean disposal — strictly decoupled from lightweight Havok proxy colliders.
 *
 * WP20.2 additions:
 *  - **Shared PBR singleton rebinding**: every glTF placeholder material whose name (exact, or
 *    `pbrV2_*` prefix before an optional `#tag`) matches the `PbrMaterialLibraryV2` pool is
 *    rebound onto the shared singleton at container-load time and the empty placeholder is
 *    disposed immediately, so N assemblies add ZERO unique materials.
 *  - **Thin-instance placement** (`instantiateThin`) so repeated assemblies (4 carrier depots,
 *    multi-bay `騎樓` rows) cost one draw per shared material, with optional per-instance
 *    linear tint multipliers (`instanceColor`) on `*_tint` / `*_tint2` primitives.
 *  - **Local decoders (0 CDN)**: `MeshoptCompression` / `DracoCompression` configuration is
 *    pinned to `import.meta.env.BASE_URL`-relative `assets/decoders/` paths.
 *
 * Zero CDN fetches: all URLs resolve via `resolveAssetUrl()` against Vite `BASE_URL`
 * (`--base ./` compatible).
 */

import {
  AbstractMesh,
  AnimationGroup,
  Color3,
  DracoCompression,
  Matrix,
  Mesh,
  MeshoptCompression,
  PBRMaterial,
  Quaternion,
  Scene,
  SceneLoader,
  Texture,
  TransformNode,
  Vector3,
  type AssetContainer,
} from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import { resolveAssetUrl } from "../engine/assetManager";
import {
  enableReceiveShadowsV2,
  registerShadowCasterV2,
} from "../rendering/pbrLightingV2";
import { PbrMaterialLibraryV2, type PbrV2MaterialId } from "../rendering/pbrMaterialLibraryV2";

export interface InstantiateGlbOptions {
  readonly namePrefix: string;
  readonly parent?: TransformNode;
  readonly position?: readonly [number, number, number];
  readonly rotation?: readonly [number, number, number];
  readonly scaling?: readonly [number, number, number];
  readonly castShadows?: boolean;
  readonly receiveShadows?: boolean;
  readonly isPickable?: boolean;
  readonly environmentIntensity?: number;
  readonly maxAnisotropy?: number;
  /** Skinned meshes need un-instanced clones (`doNotInstantiate: true`) so each skeleton binds cleanly. */
  readonly doNotInstantiate?: boolean;
}

export interface ThinPlacement {
  readonly position: readonly [number, number, number];
  readonly rotationY?: number;
  readonly scaling?: readonly [number, number, number];
  /** sRGB hex multiplier applied (in linear space) to `*_tint` primitives. */
  readonly tint?: string;
  /** sRGB hex multiplier applied (in linear space) to `*_tint2` primitives. */
  readonly tint2?: string;
}

export interface InstantiateThinOptions {
  readonly namePrefix: string;
  readonly parent: TransformNode;
  readonly placements: readonly ThinPlacement[];
  readonly castShadows?: boolean;
  readonly receiveShadows?: boolean;
}

export interface GlbInstanceHandle {
  readonly path: string;
  readonly root: TransformNode;
  readonly meshes: AbstractMesh[];
  readonly vertexCount: number;
  readonly meshCount: number;
  readonly instanceCount: number;
  readonly animationGroups: AnimationGroup[];
  dispose(): void;
}

function splitUrl(url: string): { rootUrl: string; fileName: string } {
  const idx = url.lastIndexOf("/");
  if (idx < 0) return { rootUrl: "./", fileName: url };
  return { rootUrl: url.slice(0, idx + 1), fileName: url.slice(idx + 1) };
}

let decodersConfigured = false;
/** Pin Meshopt / Draco decoder URLs to local `assets/decoders/` (never `cdn.babylonjs.com`). */
export function configureLocalGlbDecoders(): void {
  if (decodersConfigured) return;
  decodersConfigured = true;
  MeshoptCompression.Configuration = {
    decoder: { url: resolveAssetUrl("assets/decoders/meshopt_decoder.js") },
  };
  // No Draco-compressed assets ship in v2.0; pin to local paths so an accidental Draco
  // primitive fails locally instead of silently contacting the public CDN.
  DracoCompression.Configuration = {
    decoder: {
      wasmUrl: resolveAssetUrl("assets/decoders/draco_wasm_wrapper_gltf.js"),
      wasmBinaryUrl: resolveAssetUrl("assets/decoders/draco_decoder_gltf.wasm"),
      fallbackUrl: resolveAssetUrl("assets/decoders/draco_decoder_gltf.js"),
    },
  };
}

/** Resolve a glTF placeholder material name onto a shared singleton id (exact or `pbrV2_*` prefix). */
export function resolveSharedMaterialId(name: string): PbrV2MaterialId | null {
  const base = name.split("#")[0]!.trim();
  if (PbrMaterialLibraryV2.isSharedId(base)) return base;
  const m = /^(pbrV2_[A-Za-z]+)/.exec(base);
  if (m && PbrMaterialLibraryV2.isSharedId(m[1]!)) return m[1] as PbrV2MaterialId;
  return null;
}

export class GlbAssetLibrary {
  readonly scene: Scene;
  private readonly cache = new Map<string, Promise<AssetContainer>>();
  private readonly loadedContainers = new Map<string, AssetContainer>();
  private readonly liveHandles: GlbInstanceHandle[] = [];
  private reboundPrimitiveCount = 0;
  private disposedPlaceholderCount = 0;
  private readonly unboundPlaceholderNames = new Set<string>();

  private static readonly byScene = new WeakMap<Scene, GlbAssetLibrary>();

  constructor(scene: Scene) {
    this.scene = scene;
    configureLocalGlbDecoders();
  }

  static forScene(scene: Scene): GlbAssetLibrary {
    let lib = GlbAssetLibrary.byScene.get(scene);
    if (!lib) {
      lib = new GlbAssetLibrary(scene);
      GlbAssetLibrary.byScene.set(scene, lib);
    }
    return lib;
  }

  /** Rebind placeholder materials onto shared singletons & dispose the empty placeholders. */
  private rebindSharedMaterials(container: AssetContainer): void {
    const lib = PbrMaterialLibraryV2.forScene(this.scene);
    for (const mesh of container.meshes) {
      const mat = mesh.material;
      if (!mat) continue;
      const id = resolveSharedMaterialId(mat.name);
      if (!id) {
        this.unboundPlaceholderNames.add(mat.name);
        continue;
      }
      mesh.material = lib.get(id);
      // glTF VEC4 COLOR_0 sets hasVertexAlpha=true even when every vertex has alpha=1.0,
      // which shunts opaque/alpha-test meshes into Babylon's depth-less transparent queue!
      mesh.hasVertexAlpha = false;
      this.reboundPrimitiveCount++;
    }
    for (const m of [...container.materials]) {
      if (container.meshes.some((ms) => ms.material === m)) continue;
      const idx = container.materials.indexOf(m);
      if (idx >= 0) container.materials.splice(idx, 1);
      m.dispose(true, true);
      this.disposedPlaceholderCount++;
    }
  }

  loadContainer(relativePath: string): Promise<AssetContainer> {
    const key = relativePath.replace(/^\/+/, "");
    const existing = this.cache.get(key);
    if (existing) return existing;

    const url = resolveAssetUrl(key);
    const { rootUrl, fileName } = splitUrl(url);
    // Babylon.js 7 glTFLoader unconditionally bumps `mat.maxSimultaneousLights` to `scene.lights.length`
    // on EVERY material in `scene.materials` upon load. Snapshot pre-existing scene materials so lazy GLB
    // loads (e.g. M16 after M14 adds physical PBR night point/spot lights) never retroactively inject
    // high-intensity PBR lights into StandardMaterial cockpit displays or 4-light calibrated PBR materials.
    const prevMaxLights = new Map<object, number>();
    for (const mat of this.scene.materials) {
      const m = mat as unknown as { maxSimultaneousLights?: number };
      if (typeof m.maxSimultaneousLights === "number") {
        prevMaxLights.set(mat, m.maxSimultaneousLights);
      }
    }
    const promise = SceneLoader.LoadAssetContainerAsync(rootUrl, fileName, this.scene, undefined, ".glb")
      .then((container) => {
        for (const [mat, prev] of prevMaxLights) {
          const m = mat as unknown as { maxSimultaneousLights?: number };
          if (typeof m.maxSimultaneousLights === "number" && m.maxSimultaneousLights !== prev) {
            m.maxSimultaneousLights = prev;
          }
        }
        this.rebindSharedMaterials(container);
        this.loadedContainers.set(key, container);
        return container;
      })
      .catch((err) => {
        this.cache.delete(key);
        throw err;
      });
    this.cache.set(key, promise);
    return promise;
  }

  private prepMesh(ch: AbstractMesh, isPickable: boolean, envInt: number | undefined, maxAniso: number): void {
    ch.isPickable = isPickable;
    ch.checkCollisions = false; // Decoupled from Havok proxy colliders!
    // Never leave glTF VEC4 COLOR_0 (a=1.0) forcing opaque meshes into the transparent queue.
    if (ch.hasVertexAlpha) ch.hasVertexAlpha = false;
    if (ch.material instanceof PBRMaterial) {
      // Shared singletons keep their calibrated environmentIntensity (never mutated per asset).
      const isShared = resolveSharedMaterialId(ch.material.name) !== null;
      if (!isShared && envInt !== undefined) ch.material.environmentIntensity = envInt;
      const texSlots: (Texture | null | undefined)[] = [
        ch.material.albedoTexture as Texture | null,
        ch.material.bumpTexture as Texture | null,
        ch.material.metallicTexture as Texture | null,
        ch.material.emissiveTexture as Texture | null,
      ];
      for (const t of texSlots) {
        if (t && "anisotropicFilteringLevel" in t) t.anisotropicFilteringLevel = maxAniso;
      }
    }
  }

  async instantiate(relativePath: string, opts: InstantiateGlbOptions): Promise<GlbInstanceHandle> {
    const container = await this.loadContainer(relativePath);
    const root = new TransformNode(`${opts.namePrefix}_glbRoot`, this.scene);
    if (opts.parent) root.parent = opts.parent;
    if (opts.position) root.position.set(opts.position[0], opts.position[1], opts.position[2]);
    if (opts.rotation) root.rotation.set(opts.rotation[0], opts.rotation[1], opts.rotation[2]);
    if (opts.scaling) root.scaling.set(opts.scaling[0], opts.scaling[1], opts.scaling[2]);

    const instantiated = container.instantiateModelsToScene(
      (name) => `${opts.namePrefix}_${name}`,
      false,
      opts.doNotInstantiate ? { doNotInstantiate: true } : undefined,
    );
    const maxAniso = opts.maxAnisotropy ?? Math.min(8, this.scene.getEngine().getCaps().maxAnisotropy || 4);
    const meshes: AbstractMesh[] = [];
    let vertexCount = 0;

    for (const rNode of instantiated.rootNodes) {
      rNode.parent = root;
      const children = [rNode, ...rNode.getChildMeshes(false)];
      for (const ch of children) {
        if (!(ch instanceof AbstractMesh)) continue;
        const vc = ch instanceof Mesh ? ch.getTotalVertices() : 0;
        if (vc <= 0) continue;
        this.prepMesh(ch, opts.isPickable ?? false, opts.environmentIntensity, maxAniso);
        meshes.push(ch);
        vertexCount += vc;
      }
    }

    if (opts.castShadows !== false) {
      // Skip shadow-casting on glass/emissive/livery-decal/PVC primitives so high-detail fleets stay <= 380d!
      const casters = meshes.filter((m) => !/glassRefl|vertexEmissive|fleetLiveryAtlas|windshieldRain|pvc_curtain/i.test(m.name));
      registerShadowCasterV2(this.scene, casters);
    }
    if (opts.receiveShadows !== false) enableReceiveShadowsV2(meshes);

    const handle: GlbInstanceHandle = {
      path: relativePath,
      root,
      meshes,
      vertexCount,
      meshCount: meshes.length,
      instanceCount: 1,
      animationGroups: instantiated.animationGroups ?? [],
      dispose: () => {
        instantiated.dispose();
        root.dispose(false, false);
        const idx = this.liveHandles.indexOf(handle);
        if (idx >= 0) this.liveHandles.splice(idx, 1);
      },
    };
    this.liveHandles.push(handle);
    return handle;
  }

  /**
   * Thin-instance N placements of one `.glb` under `parent` (placement space = parent local).
   * Each shared-material primitive renders all placements in a single draw call.
   */
  async instantiateThin(relativePath: string, opts: InstantiateThinOptions): Promise<GlbInstanceHandle> {
    const container = await this.loadContainer(relativePath);
    const root = new TransformNode(`${opts.namePrefix}_glbThinRoot`, this.scene);
    root.parent = opts.parent;
    const instantiated = container.instantiateModelsToScene(
      (name) => `${opts.namePrefix}_${name}`,
      false,
    );
    for (const r of instantiated.rootNodes) r.parent = root;
    opts.parent.computeWorldMatrix(true);
    root.computeWorldMatrix(true);
    const maxAniso = Math.min(8, this.scene.getEngine().getCaps().maxAnisotropy || 4);
    const rootInv = root.getWorldMatrix().clone().invert();
    const placeMats = opts.placements.map((p) =>
      Matrix.Compose(
        new Vector3(p.scaling?.[0] ?? 1, p.scaling?.[1] ?? 1, p.scaling?.[2] ?? 1),
        Quaternion.RotationYawPitchRoll(p.rotationY ?? 0, 0, 0),
        new Vector3(p.position[0], p.position[1], p.position[2]),
      ),
    );
    const meshes: AbstractMesh[] = [];
    let vertexCount = 0;
    for (const rNode of instantiated.rootNodes) {
      rNode.computeWorldMatrix(true);
      for (const ch of [rNode, ...rNode.getChildMeshes(false)]) {
        if (!(ch instanceof Mesh)) continue;
        const vc = ch.getTotalVertices();
        if (vc <= 0) continue;
        ch.computeWorldMatrix(true);
        // L = mesh world relative to the thin root (includes the glTF RH->LH `__root__` mirror).
        const L = ch.getWorldMatrix().multiply(rootInv);
        const Linv = L.clone().invert();
        const buf = new Float32Array(16 * placeMats.length);
        placeMats.forEach((P, i) => {
          // final = I * L * R  ==  L * P * R   =>   I = L * P * L^-1
          L.multiply(P).multiply(Linv).copyToArray(buf, i * 16);
        });
        ch.thinInstanceSetBuffer("matrix", buf, 16, true);
        // Note: `parent.computeWorldMatrix(true)` above ensures `L` only contains the glTF mirror.
        const tintKey = /_tint2$/.test(ch.name) ? "tint2" : /_tint$/.test(ch.name) ? "tint" : null;
        if (tintKey) {
          const cbuf = new Float32Array(4 * placeMats.length);
          opts.placements.forEach((p, i) => {
            const hex = (tintKey === "tint" ? p.tint : p.tint2) ?? "#FFFFFF";
            const c = Color3.FromHexString(hex).toLinearSpace();
            cbuf.set([c.r, c.g, c.b, 1], i * 4);
          });
          ch.thinInstanceSetBuffer("color", cbuf, 4, true);
        }
        ch.thinInstanceRefreshBoundingInfo(false);
        this.prepMesh(ch, false, undefined, maxAniso);
        meshes.push(ch);
        vertexCount += vc;
      }
    }
    if (opts.castShadows !== false) registerShadowCasterV2(this.scene, meshes);
    if (opts.receiveShadows !== false) enableReceiveShadowsV2(meshes);
    const handle: GlbInstanceHandle = {
      path: relativePath,
      root,
      meshes,
      vertexCount,
      meshCount: meshes.length,
      instanceCount: placeMats.length,
      animationGroups: [],
      dispose: () => {
        instantiated.dispose();
        root.dispose(false, false);
        const idx = this.liveHandles.indexOf(handle);
        if (idx >= 0) this.liveHandles.splice(idx, 1);
      },
    };
    this.liveHandles.push(handle);
    return handle;
  }

  getAudit() {
    const glbMaterialNames = new Set<string>();
    for (const h of this.liveHandles) for (const m of h.meshes) if (m.material) glbMaterialNames.add(m.material.name);
    return {
      loadedAssetCount: this.loadedContainers.size,
      liveInstanceCount: this.liveHandles.length,
      reboundPrimitiveCount: this.reboundPrimitiveCount,
      disposedPlaceholderCount: this.disposedPlaceholderCount,
      unboundPlaceholderNames: [...this.unboundPlaceholderNames],
      glbMaterialNames: [...glbMaterialNames].sort(),
      decoderUrls: {
        meshopt: MeshoptCompression.Configuration.decoder?.url ?? null,
      },
      instances: this.liveHandles.map((h) => ({
        path: h.path,
        name: h.root.name,
        meshCount: h.meshCount,
        vertexCount: h.vertexCount,
        instanceCount: h.instanceCount,
        animationGroupCount: h.animationGroups.length,
        animationGroupNames: h.animationGroups.map((a) => a.name),
        enabled: h.root.isEnabled(true),
        castShadowFlag: h.meshes.length > 0,
        receiveShadowCount: h.meshes.filter((m) => m.receiveShadows).length,
        hasTangents: h.meshes.every((m) => m instanceof Mesh && m.isVerticesDataPresent("tangent")),
        hasColors: h.meshes.every((m) => m instanceof Mesh && m.isVerticesDataPresent("color")),
        materials: [...new Set(h.meshes.map((m) => m.material?.name ?? "none"))].sort(),
      })),
    };
  }

  dispose(): void {
    for (const h of [...this.liveHandles]) h.dispose();
    for (const c of this.loadedContainers.values()) c.dispose();
    this.loadedContainers.clear();
    this.cache.clear();
  }
}
