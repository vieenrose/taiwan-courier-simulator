/**
 * Phase 8 Shared 2048² PBR Trim Atlases & material factory.
 *
 * Atlas layout mirrors scripts/phase8-atlas-layout.json and is shared by:
 *  - scripts/generate-phase8-textures.py (Python PIL/Sobel baking)
 *  - scripts/generate-phase8-models.mjs  (GLB UV authoring)
 *  - runtime mesh UV remapping for depot containers / vehicles
 *
 * UV origin convention: v=0 = top row (matching glTF / textures loaded with invertY=false).
 */
import {
  Scene,
  Texture,
  DynamicTexture,
  PBRMaterial,
  StandardMaterial,
  Material,
  Color3,
  Mesh,
  VertexBuffer,
} from "@babylonjs/core";
import { MaterialRegistry } from "./materialRegistry";
import { resolveAssetUrl } from "./assetManager";
import { IS_LOW, IS_HIGH, IS_AA_MODE } from "../quality";

export type Phase8AtlasName = "interior" | "trailer" | "vehicle";

export type InteriorRegion =
  | "vinyl" | "brushedMetal" | "softPlastic" | "switchPanel" | "leatherWheel"
  | "hornPad" | "ventGrille" | "headliner" | "seatFabric" | "gaugeGlass"
  | "chrome" | "dashTrim" | "amberGlow";
export type TrailerRegion =
  | "reeferSide" | "rearDoors" | "containerSide" | "flatbedDeck"
  | "tankSteel" | "hardwareDark" | "safetyTape";
export type VehicleRegion =
  | "paint" | "glass" | "tireTread" | "chromeAlloy" | "lampWhite"
  | "lampRed" | "darkPlastic" | "corrugatedBed" | "scooterPlastic" | "seatLeather";

export const PHASE8_ATLAS_REGIONS = {
  interior: {
    vinyl: [0.0, 0.0, 0.5, 0.5],
    brushedMetal: [0.5, 0.0, 0.75, 0.25],
    softPlastic: [0.75, 0.0, 1.0, 0.25],
    switchPanel: [0.5, 0.25, 0.75, 0.5],
    leatherWheel: [0.75, 0.25, 1.0, 0.5],
    hornPad: [0.5, 0.5, 0.75, 0.75],
    ventGrille: [0.75, 0.5, 1.0, 0.75],
    headliner: [0.0, 0.5, 0.25, 0.75],
    seatFabric: [0.25, 0.5, 0.5, 0.75],
    gaugeGlass: [0.5, 0.75, 0.75, 1.0],
    chrome: [0.75, 0.75, 1.0, 1.0],
    dashTrim: [0.0, 0.75, 0.25, 1.0],
    amberGlow: [0.25, 0.75, 0.5, 1.0],
  },
  trailer: {
    reeferSide: [0.0, 0.0, 0.5, 0.5],
    rearDoors: [0.5, 0.0, 1.0, 0.5],
    containerSide: [0.0, 0.5, 0.5, 1.0],
    flatbedDeck: [0.5, 0.5, 0.75, 0.75],
    tankSteel: [0.75, 0.5, 1.0, 0.75],
    hardwareDark: [0.5, 0.75, 0.75, 1.0],
    safetyTape: [0.75, 0.75, 1.0, 1.0],
  },
  vehicle: {
    paint: [0.0, 0.0, 0.5, 0.5],
    glass: [0.5, 0.0, 0.75, 0.25],
    tireTread: [0.75, 0.0, 1.0, 0.25],
    chromeAlloy: [0.5, 0.25, 0.75, 0.5],
    lampWhite: [0.75, 0.25, 1.0, 0.5],
    lampRed: [0.5, 0.5, 0.75, 0.75],
    darkPlastic: [0.0, 0.5, 0.5, 0.75],
    corrugatedBed: [0.75, 0.5, 1.0, 0.75],
    scooterPlastic: [0.5, 0.75, 0.75, 1.0],
    seatLeather: [0.75, 0.75, 1.0, 1.0],
  },
} as const;

export interface AtlasRegionUV {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

export function getAtlasRegionUV(atlas: Phase8AtlasName, region: string): AtlasRegionUV {
  const table = PHASE8_ATLAS_REGIONS[atlas] as Record<string, readonly number[]>;
  const r = table[region] ?? table[Object.keys(table)[0]];
  return { u0: r[0], v0: r[1], u1: r[2], v1: r[3] };
}

/** Map a tiled [0..repeat] coordinate into an atlas region cell (wrapped safely inside the cell). */
export function sampleAtlasUV(atlas: Phase8AtlasName, region: string, u: number, v: number, repeat = true, inset = 0.006): [number, number] {
  const r = getAtlasRegionUV(atlas, region);
  let uu = u, vv = v;
  if (repeat) {
    uu = uu - Math.floor(uu);
    vv = vv - Math.floor(vv);
    // wrap margin inside the cell to avoid bleeding into the neighbouring region
    uu = inset + (uu % Math.max(1e-4, 1 - inset * 2));
    vv = inset + (vv % Math.max(1e-4, 1 - inset * 2));
  } else {
    uu = Math.max(inset, Math.min(1 - inset, uu));
    vv = Math.max(inset, Math.min(1 - inset, vv));
  }
  return [r.u0 + (r.u1 - r.u0) * uu, r.v0 + (r.v1 - r.v0) * vv];
}

export interface Phase8AtlasMaterialSet {
  albedo: Texture;
  normal?: Texture;
  orm?: Texture;
  material: PBRMaterial | StandardMaterial;
}

const ATLAS_CACHE = new WeakMap<Scene, Map<Phase8AtlasName, Phase8AtlasMaterialSet>>();

function atlasUrl(atlas: Phase8AtlasName, map: "albedo" | "normal" | "orm"): string {
  return resolveAssetUrl(`assets/pbr/${atlas === "interior" ? "interior-trim" : atlas === "trailer" ? "trailer-atlas" : "vehicle-atlas"}-${map}.jpg`);
}

function loadAtlasTexture(scene: Scene, url: string, name: string, gammaSpace: boolean): Texture {
  // invertY=false -> UV v=0 maps to image top row (matches our glTF/atlas convention)
  const tex = new Texture(url, scene, false, false, Texture.TRILINEAR_SAMPLINGMODE, undefined, undefined);
  tex.name = name;
  // linear vs sRGB color space: Babylon Texture constructor's gammaSpace is derived from scene,
  // so set it explicitly (PBR uses sRGB for albedo, linear for normal/ORM).
  tex.gammaSpace = gammaSpace;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = IS_HIGH ? 8 : 4;
  return tex;
}

/**
 * Create (or reuse) the shared PBR material + atlas textures for an atlas family.
 * Kept to 1 material per atlas across the entire scene so materials stay < 90.
 */
export function getPhase8AtlasMaterial(scene: Scene, atlas: Phase8AtlasName): Phase8AtlasMaterialSet {
  let byScene = ATLAS_CACHE.get(scene);
  if (!byScene) {
    byScene = new Map();
    ATLAS_CACHE.set(scene, byScene);
  }
  const cached = byScene.get(atlas);
  if (cached) return cached;

  const reg = MaterialRegistry.forScene(scene);
  const key = `phase8AtlasMat_${atlas}`;
  // M13.5 AA VRAM budget: in AA Courier mode (HEAVY_COE_RIG_COUNT === 0), Hero Fleet (T0/T1/T2A/T2B)
  // and Hero 1P Cab use dedicated M13 GLBs, so skip heavy 2048² legacy vehicle/trailer/interior maps (-90.4 MB VRAM).
  if (IS_AA_MODE) {
    const tiny = new DynamicTexture(`phase8_${atlas}_aaStub`, { width: 4, height: 4 }, scene, false);
    const ctx = tiny.getContext() as CanvasRenderingContext2D;
    ctx.fillStyle = atlas === "interior" ? "#30363e" : "#b8c0c8";
    ctx.fillRect(0, 0, 4, 4);
    tiny.update(false);
    const mat = new PBRMaterial(key, scene);
    mat.albedoColor = atlas === "interior" ? new Color3(0.22, 0.25, 0.29) : new Color3(0.72, 0.76, 0.80);
    mat.metallic = atlas === "vehicle" ? 0.16 : 0.08;
    mat.roughness = atlas === "vehicle" ? 0.44 : 0.68;
    mat.environmentIntensity = atlas === "interior" ? 0.62 : 0.95;
    mat.maxSimultaneousLights = 4;
    mat.backFaceCulling = true;
    const set: Phase8AtlasMaterialSet = { albedo: tiny, material: mat };
    byScene.set(atlas, set);
    if (!reg.has(key)) reg.getOrCreate(key, () => mat);
    return set;
  }
  const albedo = loadAtlasTexture(scene, atlasUrl(atlas, "albedo"), `phase8_${atlas}_albedo`, true);
  if (IS_LOW) {
    const mat = new StandardMaterial(key, scene);
    mat.diffuseTexture = albedo;
    mat.diffuseColor = new Color3(1, 1, 1);
    mat.specularColor = new Color3(0.22, 0.23, 0.24);
    mat.specularPower = 36;
    const set: Phase8AtlasMaterialSet = { albedo, material: mat };
    byScene.set(atlas, set);
    if (!reg.has(key)) reg.getOrCreate(key, () => mat);
    return set;
  }
  if (IS_AA_MODE) {
    const mat = new PBRMaterial(key, scene);
    mat.albedoTexture = albedo;
    mat.albedoColor = new Color3(1, 1, 1);
    mat.metallic = atlas === "vehicle" ? 0.16 : 0.08;
    mat.roughness = atlas === "vehicle" ? 0.44 : 0.72;
    mat.environmentIntensity = atlas === "interior" ? 0.62 : 1.05;
    mat.maxSimultaneousLights = 4;
    mat.backFaceCulling = true;
    const set: Phase8AtlasMaterialSet = { albedo, material: mat };
    byScene.set(atlas, set);
    if (!reg.has(key)) reg.getOrCreate(key, () => mat);
    return set;
  }
  const normal = loadAtlasTexture(scene, atlasUrl(atlas, "normal"), `phase8_${atlas}_normal`, false);
  const orm = loadAtlasTexture(scene, atlasUrl(atlas, "orm"), `phase8_${atlas}_orm`, false);
  const mat = new PBRMaterial(key, scene);
  mat.albedoTexture = albedo;
  mat.albedoColor = new Color3(1, 1, 1);
  mat.bumpTexture = normal;
  mat.bumpTexture.level = atlas === "interior" ? 0.9 : 1.15;
  mat.metallicTexture = orm;
  mat.useRoughnessFromMetallicTextureGreen = true;
  mat.useMetallnessFromMetallicTextureBlue = true;
  mat.useAmbientOcclusionFromMetallicTextureRed = true;
  mat.metallic = 1.0;
  mat.roughness = 1.0;
  mat.environmentIntensity = atlas === "interior" ? 0.62 : atlas === "trailer" ? 1.0 : 1.15;
  mat.maxSimultaneousLights = 6;
  mat.backFaceCulling = true;
  if (atlas === "vehicle") {
    // crisp automotive highlights on shared traffic/police paint & glass
    mat.clearCoat.isEnabled = true;
    mat.clearCoat.intensity = 0.55;
    mat.clearCoat.roughness = 0.12;
  }
  if (!reg.has(key)) reg.getOrCreate(key, () => mat);
  const set: Phase8AtlasMaterialSet = { albedo, normal, orm, material: mat };
  byScene.set(atlas, set);
  return set;
}

/**
 * Remap a Babylon box/plane mesh's [0..1] UVs onto one atlas region cell
 * (with optional wrapping repeat for tileable cells). Used for textured depot
 * shipping containers, depot banners, and low-poly props sharing the trailer atlas.
 */
export function remapMeshUVToAtlas(
  mesh: Mesh,
  atlas: Phase8AtlasName,
  region: string,
  opts: { uRepeat?: number; vRepeat?: number; tile?: boolean } = {},
): void {
  const uv = mesh.getVerticesData(VertexBuffer.UVKind);
  if (!uv) return;
  const rect = getAtlasRegionUV(atlas, region);
  const ur = opts.uRepeat ?? 1;
  const vr = opts.vRepeat ?? 1;
  const tile = opts.tile ?? (ur !== 1 || vr !== 1);
  const out = new Float32Array(uv.length);
  const wrap01 = (t: number) => {
    const f = t - Math.floor(t);
    return t > 0 && f < 1e-6 ? 1 : f;
  };
  for (let i = 0; i < uv.length; i += 2) {
    let u = uv[i] * ur;
    let v = uv[i + 1] * vr;
    if (tile) {
      u = 0.006 + wrap01(u) * 0.988;
      v = 0.006 + wrap01(v) * 0.988;
    } else {
      u = Math.max(0.004, Math.min(0.996, u));
      v = Math.max(0.004, Math.min(0.996, v));
    }
    out[i] = rect.u0 + (rect.u1 - rect.u0) * u;
    out[i + 1] = rect.v0 + (rect.v1 - rect.v0) * v;
  }
  mesh.setVerticesData(VertexBuffer.UVKind, out, false, 2);
}

/**
 * Bake the manual glTF->Babylon-LH wrapper transform into mesh vertex data so a GLB
 * mesh can serve directly as a ThinInstance master / world-space prop without a parent wrapper.
 */
export function bakeGltfMeshToLH(mesh: Mesh): void {
  const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
  const nrm = mesh.getVerticesData(VertexBuffer.NormalKind);
  const idx = mesh.getIndices();
  if (!pos || !idx) return;
  const p2 = new Float32Array(pos);
  const n2 = nrm ? new Float32Array(nrm) : null;
  for (let i = 0; i < p2.length; i += 3) {
    p2[i] = -p2[i];
    if (n2) n2[i] = -n2[i];
  }
  // reflection flips winding: swap second/third index of each triangle
  const idx2 = new Uint32Array(idx.length);
  for (let i = 0; i < idx.length; i += 3) {
    idx2[i] = idx[i];
    idx2[i + 1] = idx[i + 2];
    idx2[i + 2] = idx[i + 1];
  }
  mesh.updateVerticesData(VertexBuffer.PositionKind, p2, false, false);
  if (n2) mesh.updateVerticesData(VertexBuffer.NormalKind, n2, false, false);
  mesh.setIndices(idx2);
  mesh.sideOrientation = Material.CounterClockWiseSideOrientation;
  mesh.refreshBoundingInfo();
}
