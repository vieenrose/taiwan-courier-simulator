import {
  Scene, SceneLoader, AssetContainer, Texture, CubeTexture, RawCubeTexture,
  Constants, Mesh, Matrix, TransformNode, Vector3, Quaternion, Color3, VertexBuffer,
} from "@babylonjs/core";
// Register glTF 2.0 / binary GLB loader plugin for Babylon ESM builds.
import "@babylonjs/loaders/glTF";
import { SUN_POS } from "../sky";
import { getWorldSolidVertexMat } from "./meshOptimizer";

export type PbrColorSpace = "srgb" | "linear";

export interface PbrTextureOptions {
  /** sRGB for albedo/emissive maps; linear (gammaSpace=false) for normal & ORM/metallic-roughness maps. */
  colorSpace: PbrColorSpace;
  invertY?: boolean;
  noMipmap?: boolean;
  uScale?: number;
  vScale?: number;
  anisotropicFilteringLevel?: number;
  /** Optional KTX2-compressed sibling path (used when KTX2 is preferred & available). */
  ktx2RelativePath?: string;
}

export interface EnvironmentIblPreset {
  name?: string;
  /** Optional prefiltered .env relative path (e.g. "env/taiwan-coast.env"). */
  envUrl?: string;
  /** Environment IBL intensity applied to scene.environmentIntensity (default 0.92). */
  intensity?: number;
  /** Sun elevation/colour multiplier for the procedural HDR sky-lit IBL fallback. */
  sunBoost?: number;
}

export interface SpawnGlbTransform {
  x: number;
  y: number;
  z: number;
  ry?: number;
  rx?: number;
  rz?: number;
  sx?: number;
  sy?: number;
  sz?: number;
}

export interface SpawnGlbResult {
  mode: "thin" | "instanced";
  roots: TransformNode[];
  meshes: Mesh[];
  instanceCount: number;
}

/**
 * Resolve an asset path relative to Vite's `import.meta.env.BASE_URL` so both
 * `vite dev`, `vite build`, and `vite build --base ./` (GitHub Pages subpath) work
 * without ever emitting broken root-absolute `/models/...` or `/textures/...` fetches.
 */
export function resolveAssetUrl(relativePath: string): string {
  const clean = relativePath.replace(/^\/+/, "");
  let base = "./";
  try {
    const envBase = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL;
    if (typeof envBase === "string" && envBase.length > 0) base = envBase;
  } catch {
    base = "./";
  }
  const normalizedBase = base.endsWith("/") ? base : `${base}/`;
  return `${normalizedBase}${clean}`;
}

function splitUrl(url: string): { rootUrl: string; fileName: string } {
  const idx = url.lastIndexOf("/");
  if (idx < 0) return { rootUrl: "./", fileName: url };
  return { rootUrl: url.slice(0, idx + 1), fileName: url.slice(idx + 1) };
}

/**
 * Phase-0 Asset Pipeline:
 *  - glTF 2.0 / binary GLB loader via Babylon AssetContainer with caching & relative BASE_URL
 *  - Instanced & Thin-Instanced GLB spawner helpers
 *  - PBR texture loader with explicit sRGB vs Linear color-space enforcement + KTX2-ready hook
 *  - HDR-range environment IBL loader (.env preferred + bright HDR procedural sky-lit fallback)
 */
export class AssetManager {
  private readonly scene: Scene;
  private readonly glbCache = new Map<string, Promise<AssetContainer>>();
  private readonly textureCache = new Map<string, Texture>();
  private loadedGlbPaths = new Set<string>();
  private spawnedInstanceTotal = 0;

  constructor(scene: Scene) {
    this.scene = scene;
  }

  /** Number of distinct GLB assets successfully loaded into the scene pipeline. */
  get glbLoadedCount(): number {
    return this.loadedGlbPaths.size;
  }

  /** Total GLB instances spawned via this AssetManager. */
  get glbInstanceCount(): number {
    return this.spawnedInstanceTotal;
  }

  /** Count manually thin-instanced GLB placements (e.g. merged km posts) in the same telemetry total. */
  noteExternalInstances(count: number): void {
    this.spawnedInstanceTotal += Math.max(0, Math.floor(count));
  }

  /**
   * Load a binary glTF 2.0 `.glb` asset as a reusable Babylon `AssetContainer`.
   * Resolves relative to `import.meta.env.BASE_URL` so `--base ./` deployments work cleanly.
   */
  loadGlb(relativePath: string): Promise<AssetContainer> {
    const key = relativePath.replace(/^\/+/, "");
    const cached = this.glbCache.get(key);
    if (cached) return cached;

    const url = resolveAssetUrl(key);
    const { rootUrl, fileName } = splitUrl(url);
    // Babylon.js 7 glTFLoader unconditionally bumps `mat.maxSimultaneousLights` to
    // `scene.lights.length` on EVERY material in `scene.materials` upon load. Snapshot existing
    // scene materials so any lazy GLB load (after M14 adds physical night lights) never retroactively
    // injects extra high-intensity lights into StandardMaterial cockpit displays or calibrated PBR materials.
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
        this.loadedGlbPaths.add(key);
        return container;
      })
      .catch((err) => {
        this.glbCache.delete(key);
        throw err;
      });
    this.glbCache.set(key, promise);
    return promise;
  }

  /**
   * Spawn either thin-instanced (single draw call per primitive, best for static props)
   * or full instanced clones (individual transform nodes, best for movable/selectable props)
   * from a loaded GLB `AssetContainer`.
   */
  spawnGlbInstances(
    container: AssetContainer,
    transforms: SpawnGlbTransform[],
    opts: {
      namePrefix: string;
      mode?: "thin" | "instanced";
      receiveShadows?: boolean;
      freezeWorldMatrix?: boolean;
      isPickable?: boolean;
    },
  ): SpawnGlbResult {
    const mode = opts.mode ?? "thin";
    const receiveShadows = opts.receiveShadows ?? true;
    const isPickable = opts.isPickable ?? false;

    if (transforms.length === 0) {
      return { mode, roots: [], meshes: [], instanceCount: 0 };
    }

    if (mode === "thin") {
      // Instantiate one prototype hierarchy into the scene, then thin-instance every
      // geometry-bearing mesh in the container across all requested world transforms.
      const proto = container.instantiateModelsToScene((n) => `${opts.namePrefix}_${n}`, false);
      const protoRoot = new TransformNode(`${opts.namePrefix}_thinRoot`, this.scene);
      for (const r of proto.rootNodes) r.parent = protoRoot;
      protoRoot.computeWorldMatrix(true);

      const worldMats = transforms.map((t) =>
        Matrix.Compose(
          new Vector3(t.sx ?? 1, t.sy ?? 1, t.sz ?? 1),
          Quaternion.FromEulerAngles(t.rx ?? 0, t.ry ?? 0, t.rz ?? 0),
          new Vector3(t.x, t.y, t.z),
        ),
      );

      const meshes: Mesh[] = [];
      for (const r of proto.rootNodes) {
        const candidates = [r, ...r.getChildMeshes(false)];
        for (const node of candidates) {
          if (!(node instanceof Mesh) || node.getTotalVertices() === 0) continue;
          // Preserve local node transform from the GLB scene graph baked ahead of each instance matrix.
          node.computeWorldMatrix(true);
          const localWorld = node.getWorldMatrix().clone();
          node.parent = null;
          node.position.set(0, 0, 0);
          node.rotationQuaternion = null;
          node.rotation.set(0, 0, 0);
          node.scaling.set(1, 1, 1);

          const buf = new Float32Array(worldMats.length * 16);
          for (let i = 0; i < worldMats.length; i++) {
            const composed = localWorld.multiply(worldMats[i]);
            composed.copyToArray(buf, i * 16);
          }
          node.thinInstanceSetBuffer("matrix", buf, 16, true);
          node.thinInstanceRefreshBoundingInfo(false);
          node.receiveShadows = receiveShadows;
          node.isPickable = isPickable;
          node.alwaysSelectAsActiveMesh = false;
          if (opts.freezeWorldMatrix !== false) node.freezeWorldMatrix();
          meshes.push(node);
        }
      }
      protoRoot.dispose();
      this.spawnedInstanceTotal += transforms.length;
      return { mode: "thin", roots: [], meshes, instanceCount: transforms.length };
    }

    // Instanced clone mode: one TransformNode per placement (useful for dynamic / movable props).
    const roots: TransformNode[] = [];
    const meshes: Mesh[] = [];
    transforms.forEach((t, idx) => {
      const inst = container.instantiateModelsToScene((n) => `${opts.namePrefix}_${idx}_${n}`, false);
      const root = new TransformNode(`${opts.namePrefix}_${idx}`, this.scene);
      root.position.set(t.x, t.y, t.z);
      root.rotation.set(t.rx ?? 0, t.ry ?? 0, t.rz ?? 0);
      root.scaling.set(t.sx ?? 1, t.sy ?? 1, t.sz ?? 1);
      for (const r of inst.rootNodes) {
        r.parent = root;
        for (const m of r.getChildMeshes(false)) {
          if (m instanceof Mesh) {
            m.receiveShadows = receiveShadows;
            m.isPickable = isPickable;
            meshes.push(m);
          }
        }
      }
      if (opts.freezeWorldMatrix) {
        root.computeWorldMatrix(true);
        root.freezeWorldMatrix();
      }
      roots.push(root);
    });
    this.spawnedInstanceTotal += transforms.length;
    return { mode: "instanced", roots, meshes, instanceCount: transforms.length };
  }

  /**
   * Phase 14 gate: spawn a multi-material solid-colour GLB prop (e.g. the 4-primitive
   * freight container) as ONE thin-instanced mesh on the shared vertex-colour world
   * material — reclaims 3 materials and 3 draws per container batch.
   */
  spawnMergedSolidGlbInstances(
    container: AssetContainer,
    transforms: SpawnGlbTransform[],
    opts: { namePrefix: string; receiveShadows?: boolean; freezeWorldMatrix?: boolean },
  ): SpawnGlbResult {
    if (transforms.length === 0) return { mode: "thin", roots: [], meshes: [], instanceCount: 0 };
    const inst = container.instantiateModelsToScene((n) => `${opts.namePrefix}_${n}`, false);
    const protoRoot = new TransformNode(`${opts.namePrefix}_mergedRoot`, this.scene);
    for (const r of inst.rootNodes) r.parent = protoRoot;
    protoRoot.computeWorldMatrix(true);
    const worldMat = getWorldSolidVertexMat(this.scene, false);
    const parts: Mesh[] = [];
    for (const r of inst.rootNodes) {
      const nodes = [r, ...r.getChildMeshes(false)];
      for (const node of nodes) {
        if (!(node instanceof Mesh) || node.getTotalVertices() === 0) continue;
        node.computeWorldMatrix(true);
        const wm = node.getWorldMatrix().clone();
        const part = node.clone(`${opts.namePrefix}_part${parts.length}`, null, true, true) as Mesh;
        if (!part) continue;
        part.parent = null;
        part.rotationQuaternion = null;
        part.position.set(0, 0, 0);
        part.rotation.set(0, 0, 0);
        part.scaling.set(1, 1, 1);
        part.bakeTransformIntoVertices(wm);
        const mat = node.material as unknown as { albedoColor?: Color3; diffuseColor?: Color3 } | null;
        const cRaw = mat?.albedoColor ?? mat?.diffuseColor ?? new Color3(0.7, 0.7, 0.7);
        const c = typeof (cRaw as Color3).toGammaSpace === "function" ? (cRaw as Color3).toGammaSpace() : cRaw;
        const vc = part.getTotalVertices();
        const cols = new Float32Array(vc * 4);
        for (let i = 0; i < vc; i++) {
          cols[i * 4] = c.r; cols[i * 4 + 1] = c.g; cols[i * 4 + 2] = c.b; cols[i * 4 + 3] = 1;
        }
        part.setVerticesData(VertexBuffer.ColorKind, cols, false, 4);
        part.useVertexColors = true;
        part.material = worldMat;
        parts.push(part);
      }
    }
    const merged = parts.length > 0
      ? (parts.length > 1 ? Mesh.MergeMeshes(parts, true, true, undefined, false, false) : parts[0])
      : null;
    for (const r of inst.rootNodes) if (!r.isDisposed()) r.dispose();
    protoRoot.dispose();
    if (!merged) {
      for (const m of parts) if (!m.isDisposed()) m.dispose(false, false);
      return { mode: "thin", roots: [], meshes: [], instanceCount: 0 };
    }
    merged.name = `${opts.namePrefix}_merged`;
    merged.material = worldMat;
    merged.useVertexColors = true;
    merged.receiveShadows = opts.receiveShadows ?? true;
    merged.isPickable = false;
    const worldMats = transforms.map((t) =>
      Matrix.Compose(
        new Vector3(t.sx ?? 1, t.sy ?? 1, t.sz ?? 1),
        Quaternion.FromEulerAngles(t.rx ?? 0, t.ry ?? 0, t.rz ?? 0),
        new Vector3(t.x, t.y, t.z),
      ),
    );
    const buf = new Float32Array(worldMats.length * 16);
    for (let i = 0; i < worldMats.length; i++) worldMats[i].copyToArray(buf, i * 16);
    merged.thinInstanceSetBuffer("matrix", buf, 16, true);
    merged.thinInstanceRefreshBoundingInfo(false);
    merged.computeWorldMatrix(true);
    if (opts.freezeWorldMatrix !== false) merged.freezeWorldMatrix();
    this.spawnedInstanceTotal += transforms.length;
    return { mode: "thin", roots: [], meshes: [merged], instanceCount: transforms.length };
  }

  /**
   * Load a PBR texture with explicit sRGB vs Linear color-space enforcement and KTX2-ready hook.
   *
   * - `colorSpace: "srgb"`   -> albedo / emissive textures (`gammaSpace = true`)
   * - `colorSpace: "linear"` -> normal / ORM / metallic-roughness maps (`gammaSpace = false`)
   */
  loadPbrTexture(relativePath: string, opts: PbrTextureOptions): Texture {
    const effectiveRel = opts.ktx2RelativePath && this.supportsKtx2()
      ? opts.ktx2RelativePath
      : relativePath;
    const key = `${effectiveRel}|${opts.colorSpace}|inv:${opts.invertY ?? true}|u:${opts.uScale ?? 1}|v:${opts.vScale ?? 1}`;
    const cached = this.textureCache.get(key);
    if (cached) return cached;

    const url = resolveAssetUrl(effectiveRel);
    const tex = new Texture(
      url,
      this.scene,
      opts.noMipmap ?? false,
      opts.invertY ?? true,
      Texture.TRILINEAR_SAMPLINGMODE,
    );
    // Explicit color-space contract: never let normal/ORM maps get sRGB-decoded!
    tex.gammaSpace = opts.colorSpace === "srgb";
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    if (opts.uScale !== undefined) tex.uScale = opts.uScale;
    if (opts.vScale !== undefined) tex.vScale = opts.vScale;
    tex.anisotropicFilteringLevel = opts.anisotropicFilteringLevel ?? 8;
    this.textureCache.set(key, tex);
    return tex;
  }

  /** KTX2 / BasisU capability hook ready for Phase 1–3 compressed asset kits. */
  supportsKtx2(): boolean {
    const caps = this.scene.getEngine().getCaps();
    return Boolean(caps.astc || caps.s3tc || caps.etc2 || caps.bptc);
  }

  /**
   * Load environment IBL onto `scene.environmentTexture`.
   *
   * If `preset.envUrl` is provided and reachable, loads the prefiltered `.env` cube.
   * Otherwise builds a bright, natural HDR-range procedural sky-lit radiance cube
   * (128px faces, linear float radiance with HDR sky/sun/ground bounce when supported,
   * gracefully falling back to bright linear-balanced RGBA8) — replacing the dim
   * 64px LDR hack (intensity 0.22) that crushed asphalt and shadows to pitch black.
   */
  async loadEnvironmentIbl(preset: EnvironmentIblPreset = {}): Promise<CubeTexture | RawCubeTexture> {
    const intensity = preset.intensity ?? 0.92;
    if (preset.envUrl) {
      const url = resolveAssetUrl(preset.envUrl);
      try {
        const res = await fetch(url, { method: "HEAD" });
        const ct = res.headers.get("content-type") ?? "";
        if (res.ok && !ct.includes("text/html")) {
          const env = CubeTexture.CreateFromPrefilteredData(url, this.scene);
          env.name = preset.name ?? "prefilteredEnv";
          this.scene.environmentTexture = env;
          this.scene.environmentIntensity = intensity;
          return env;
        }
      } catch {
        // Fall through to bright HDR procedural sky-lit IBL fallback.
      }
    }

    const cube = buildHdrSkyIbl(this.scene, preset.name ?? "taiwanHdrSkyIbl", preset.sunBoost ?? 1.0);
    this.scene.environmentTexture = cube;
    this.scene.environmentIntensity = intensity;
    return cube;
  }
}

/**
 * Generates a bright, natural HDR-range procedural sky-lit cube IBL for East Taiwan
 * coastal daylight (golden-warm horizon, deep tropical-blue zenith, soft sun radiance,
 * warm coastal sand/foliage ground bounce).
 *
 * Uses Float32 RGBA linear HDR faces whenever WebGL supports linear float filtering
 * (preventing clipped sun glare and dark shadow crushes under ACES tone mapping), and
 * falls back cleanly to a bright calibrated RGBA8 cube on software WebGL/limited GPUs.
 */
export function buildHdrSkyIbl(
  scene: Scene,
  name = "taiwanHdrSkyIbl",
  sunBoost = 1.0,
): RawCubeTexture {
  const S = 128;
  const caps = scene.getEngine().getCaps();
  const useFloat = Boolean(caps.textureFloat && caps.textureFloatLinearFiltering);

  // Cube face direction lookup (+X, -X, +Y, -Y, +Z, -Z; row 0 = top)
  const dirFor = (face: number, u: number, v: number): [number, number, number] => {
    switch (face) {
      case 0: return [1, -v, -u];
      case 1: return [-1, -v, u];
      case 2: return [u, 1, v];
      case 3: return [u, -1, -v];
      case 4: return [u, -v, 1];
      default: return [-u, -v, -1];
    }
  };

  const faces: ArrayBufferView[] = [];
  for (let f = 0; f < 6; f++) {
    const fbuf = useFloat ? new Float32Array(S * S * 4) : null;
    const ubuf = useFloat ? null : new Uint8Array(S * S * 4);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const u = ((x + 0.5) / S) * 2 - 1;
        const v = ((y + 0.5) / S) * 2 - 1;
        let [dx, dy, dz] = dirFor(f, u, v);
        const len = Math.hypot(dx, dy, dz) || 1;
        dx /= len; dy /= len; dz /= len;

        // Compute linear HDR radiance values (sky ~0.7..1.6, horizon ~1.4, sun >4.0, ground ~0.32..0.55)
        let r: number, g: number, b: number;
        if (dy >= 0) {
          const t = Math.pow(dy, 0.58);
          // Warm coastal horizon -> crisp subtropical azure zenith (linear radiance)
          r = 1.38 + (0.28 - 1.38) * t;
          g = 1.24 + (0.56 - 1.24) * t;
          b = 1.02 + (1.18 - 1.02) * t;
          const sd = Math.max(0, dx * SUN_POS.x + dy * SUN_POS.y + dz * SUN_POS.z);
          const aureole = Math.pow(sd, 6) * 0.85 * sunBoost;
          const sunCore = Math.pow(sd, 96) * (useFloat ? 5.5 : 1.5) * sunBoost;
          r += (aureole + sunCore) * 1.05;
          g += (aureole + sunCore) * 0.90;
          b += (aureole + sunCore) * 0.62;
        } else {
          // Warm ground + ocean bounce so shadow undersides and asphalt never crush black
          const t = Math.pow(-dy, 0.48);
          const eastOceanBlend = Math.max(0, dx);
          const landR = 0.52 + (0.28 - 0.52) * t;
          const landG = 0.49 + (0.29 - 0.49) * t;
          const landB = 0.39 + (0.23 - 0.39) * t;
          const seaR = 0.24 + (0.12 - 0.24) * t;
          const seaG = 0.46 + (0.28 - 0.46) * t;
          const seaB = 0.58 + (0.40 - 0.58) * t;
          r = landR * (1 - eastOceanBlend * 0.45) + seaR * (eastOceanBlend * 0.45);
          g = landG * (1 - eastOceanBlend * 0.45) + seaG * (eastOceanBlend * 0.45);
          b = landB * (1 - eastOceanBlend * 0.45) + seaB * (eastOceanBlend * 0.45);
          const hz = Math.max(0, 1 - Math.abs(dy) * 5.5);
          r += hz * 0.45;
          g += hz * 0.38;
          b += hz * 0.26;
        }

        const o = (y * S + x) * 4;
        if (fbuf) {
          fbuf[o] = r;
          fbuf[o + 1] = g;
          fbuf[o + 2] = b;
          fbuf[o + 3] = 1.0;
        } else if (ubuf) {
          // Soft Reinhard-like compression into sRGB byte range when float cube textures unavailable
          const encode = (v: number) => Math.round(Math.pow(Math.max(0, Math.min(1, v / (1 + v * 0.35))), 1 / 2.2) * 255);
          ubuf[o] = encode(r);
          ubuf[o + 1] = encode(g);
          ubuf[o + 2] = encode(b);
          ubuf[o + 3] = 255;
        }
      }
    }
    faces.push(fbuf ?? ubuf!);
  }

  const cube = new RawCubeTexture(
    scene,
    faces,
    S,
    Constants.TEXTUREFORMAT_RGBA,
    useFloat ? Constants.TEXTURETYPE_FLOAT : Constants.TEXTURETYPE_UNSIGNED_BYTE,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  cube.name = name;
  // Float cube stores linear HDR radiance; byte fallback stores sRGB-encoded values.
  cube.gammaSpace = !useFloat;
  return cube;
}
