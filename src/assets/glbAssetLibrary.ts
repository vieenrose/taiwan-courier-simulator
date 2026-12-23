/**
 * WP20.1 — Modular glTF 2.0 / Binary `.glb` Asset Library (`src/assets/glbAssetLibrary.ts`).
 *
 * Provides cached `SceneLoader.LoadAssetContainerAsync`, instantiation, automatic
 * shadow-caster/receiver registration, `environmentIntensity` & anisotropic filtering
 * setup, and clean disposal — strictly decoupled from lightweight Havok proxy colliders.
 *
 * Zero CDN fetches: all URLs resolve via `resolveAssetUrl()` against Vite `BASE_URL`
 * (`--base ./` compatible).
 */

import {
  AbstractMesh,
  Mesh,
  PBRMaterial,
  Scene,
  SceneLoader,
  Texture,
  TransformNode,
  type AssetContainer,
} from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import { resolveAssetUrl } from "../engine/assetManager";
import {
  enableReceiveShadowsV2,
  registerShadowCasterV2,
} from "../rendering/pbrLightingV2";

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
}

export interface GlbInstanceHandle {
  readonly path: string;
  readonly root: TransformNode;
  readonly meshes: AbstractMesh[];
  readonly vertexCount: number;
  readonly meshCount: number;
  dispose(): void;
}

function splitUrl(url: string): { rootUrl: string; fileName: string } {
  const idx = url.lastIndexOf("/");
  if (idx < 0) return { rootUrl: "./", fileName: url };
  return { rootUrl: url.slice(0, idx + 1), fileName: url.slice(idx + 1) };
}

export class GlbAssetLibrary {
  readonly scene: Scene;
  private readonly cache = new Map<string, Promise<AssetContainer>>();
  private readonly loadedContainers = new Map<string, AssetContainer>();
  private readonly liveHandles: GlbInstanceHandle[] = [];

  private static readonly byScene = new WeakMap<Scene, GlbAssetLibrary>();

  constructor(scene: Scene) {
    this.scene = scene;
  }

  static forScene(scene: Scene): GlbAssetLibrary {
    let lib = GlbAssetLibrary.byScene.get(scene);
    if (!lib) {
      lib = new GlbAssetLibrary(scene);
      GlbAssetLibrary.byScene.set(scene, lib);
    }
    return lib;
  }

  loadContainer(relativePath: string): Promise<AssetContainer> {
    const key = relativePath.replace(/^\/+/, "");
    const existing = this.cache.get(key);
    if (existing) return existing;

    const url = resolveAssetUrl(key);
    const { rootUrl, fileName } = splitUrl(url);
    const promise = SceneLoader.LoadAssetContainerAsync(
      rootUrl,
      fileName,
      this.scene,
      undefined,
      ".glb",
    )
      .then((container) => {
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

  async instantiate(
    relativePath: string,
    opts: InstantiateGlbOptions,
  ): Promise<GlbInstanceHandle> {
    const container = await this.loadContainer(relativePath);
    const root = new TransformNode(`${opts.namePrefix}_glbRoot`, this.scene);
    if (opts.parent) root.parent = opts.parent;
    if (opts.position) root.position.set(opts.position[0], opts.position[1], opts.position[2]);
    if (opts.rotation) root.rotation.set(opts.rotation[0], opts.rotation[1], opts.rotation[2]);
    if (opts.scaling) root.scaling.set(opts.scaling[0], opts.scaling[1], opts.scaling[2]);

    const instantiated = container.instantiateModelsToScene(
      (name) => `${opts.namePrefix}_${name}`,
      false,
    );

    const maxAniso = opts.maxAnisotropy ?? Math.min(8, this.scene.getEngine().getCaps().maxAnisotropy || 4);
    const envInt = opts.environmentIntensity ?? 1.0;
    const meshes: AbstractMesh[] = [];
    let vertexCount = 0;

    for (const rNode of instantiated.rootNodes) {
      rNode.parent = root;
      const children = [rNode, ...rNode.getChildMeshes(false)];
      for (const ch of children) {
        if (!(ch instanceof AbstractMesh)) continue;
        // Skip empty glTF transform root dummies from mesh geometry counts
        const vc = ch instanceof Mesh ? ch.getTotalVertices() : 0;
        if (vc <= 0) continue;

        ch.isPickable = opts.isPickable ?? false;
        ch.checkCollisions = false; // Decoupled from Havok proxy colliders!
        if (ch.material instanceof PBRMaterial) {
          ch.material.environmentIntensity = envInt;
          const texSlots: (Texture | null | undefined)[] = [
            ch.material.albedoTexture as Texture | null,
            ch.material.bumpTexture as Texture | null,
            ch.material.metallicTexture as Texture | null,
            ch.material.emissiveTexture as Texture | null,
          ];
          for (const t of texSlots) {
            if (t && "anisotropicFilteringLevel" in t) {
              t.anisotropicFilteringLevel = maxAniso;
            }
          }
        }
        meshes.push(ch);
        vertexCount += vc;
      }
    }

    if (opts.castShadows !== false) {
      registerShadowCasterV2(this.scene, meshes);
    }
    if (opts.receiveShadows !== false) {
      enableReceiveShadowsV2(meshes);
    }

    const handle: GlbInstanceHandle = {
      path: relativePath,
      root,
      meshes,
      vertexCount,
      meshCount: meshes.length,
      dispose: () => {
        instantiated.dispose();
        root.dispose(false, true);
        const idx = this.liveHandles.indexOf(handle);
        if (idx >= 0) this.liveHandles.splice(idx, 1);
      },
    };
    this.liveHandles.push(handle);
    return handle;
  }

  getAudit() {
    return {
      loadedAssetCount: this.loadedContainers.size,
      liveInstanceCount: this.liveHandles.length,
      instances: this.liveHandles.map((h) => ({
        path: h.path,
        name: h.root.name,
        meshCount: h.meshCount,
        vertexCount: h.vertexCount,
        enabled: h.root.isEnabled(true),
        castShadowFlag: h.meshes.length > 0,
        receiveShadowCount: h.meshes.filter((m) => m.receiveShadows).length,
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
