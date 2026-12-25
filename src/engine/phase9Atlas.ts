/**
 * Phase 9 Shared 2048² Taiwan Shophouse Facade PBR Atlas & material factory.
 *
 * Layout mirrors scripts/phase9-atlas-layout.json (verified by tests/phase9.test.ts)
 * and is shared with scripts/generate-phase9-textures.py.
 *
 * UV origin convention: v=0 = top row (matches textures loaded with invertY=false).
 */
import {
  Scene,
  Texture,
  DynamicTexture,
  PBRMaterial,
  StandardMaterial,
  Color3,
  Mesh,
  VertexData,
  VertexBuffer,
} from "@babylonjs/core";
import { MaterialRegistry } from "./materialRegistry";
import { resolveAssetUrl } from "./assetManager";
import { IS_LOW, IS_HIGH, IS_AA_MODE } from "../quality";

export type Phase9FacadeRegion =
  | "tileWarm" | "tileCool" | "tileTerracotta"
  | "pebbleWash" | "pebbleDark"
  | "metalGreen" | "metalBlue"
  | "shutter" | "shopGlass" | "acUnit"
  | "concrete" | "roofWaterproof" | "windowFrame";

/** Normalized [u0, v0, u1, v1] atlas cell rects (v=0 top). Must match scripts/phase9-atlas-layout.json. */
export const PHASE9_FACADE_REGIONS: Record<Phase9FacadeRegion, readonly [number, number, number, number]> = {
  tileWarm:       [0.0, 0.0, 0.5, 0.5],
  tileCool:       [0.5, 0.0, 0.75, 0.25],
  tileTerracotta: [0.75, 0.0, 1.0, 0.25],
  pebbleWash:     [0.5, 0.25, 0.75, 0.5],
  pebbleDark:     [0.75, 0.25, 1.0, 0.5],
  metalGreen:     [0.5, 0.5, 0.75, 0.75],
  metalBlue:      [0.75, 0.5, 1.0, 0.75],
  shutter:        [0.0, 0.5, 0.25, 0.75],
  shopGlass:      [0.25, 0.5, 0.5, 0.75],
  acUnit:         [0.0, 0.75, 0.25, 1.0],
  concrete:       [0.25, 0.75, 0.5, 1.0],
  roofWaterproof: [0.5, 0.75, 0.75, 1.0],
  windowFrame:    [0.75, 0.75, 1.0, 1.0],
};

export const PHASE9_FACADE_REGION_LIST = Object.keys(PHASE9_FACADE_REGIONS) as Phase9FacadeRegion[];

export interface Phase9FacadeMaterialSet {
  albedo: Texture;
  normal?: Texture;
  orm?: Texture;
  material: PBRMaterial | StandardMaterial;
}

const CACHE = new WeakMap<Scene, Phase9FacadeMaterialSet>();

function atlasUrl(map: "albedo" | "normal" | "orm"): string {
  return resolveAssetUrl(`assets/pbr/facade-atlas-${map}.jpg`);
}

function loadTex(scene: Scene, url: string, name: string, gammaSpace: boolean): Texture {
  const tex = new Texture(url, scene, false, false, Texture.TRILINEAR_SAMPLINGMODE);
  tex.name = name;
  tex.gammaSpace = gammaSpace;
  // Clamp: all tiling is performed by geometry UV mapping within atlas cells (no bleed).
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = IS_HIGH ? 8 : 4;
  return tex;
}

export function getPhase9FacadeMaterial(scene: Scene): Phase9FacadeMaterialSet {
  const cached = CACHE.get(scene);
  if (cached) return cached;
  const reg = MaterialRegistry.forScene(scene);
  const key = "phase9FacadeAtlasMat";
  if (IS_AA_MODE) {
    // M13.5 AA VRAM budget: foreground 騎樓 & storefronts use M13 Streetscape Kit GLBs,
    // so distant chunk facades use a compact 256² procedural Taiwanese mosaic tile (-21.3 MB VRAM!).
    const tiny = new DynamicTexture("phase9_facade_aaTile", { width: 128, height: 128 }, scene, true);
    const ctx = tiny.getContext() as CanvasRenderingContext2D;
    ctx.fillStyle = "#c8c2b6";
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = "#9c968a";
    ctx.lineWidth = 2;
    for (let y = 0; y < 128; y += 16) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(128, y); ctx.stroke();
    }
    tiny.update(true);
    const mat = new PBRMaterial(key, scene);
    mat.albedoTexture = tiny;
    mat.albedoColor = new Color3(0.92, 0.90, 0.86);
    mat.metallic = 0.04;
    mat.roughness = 0.84;
    mat.environmentIntensity = 0.78;
    mat.maxSimultaneousLights = 4;
    mat.backFaceCulling = false;
    if (!reg.has(key)) reg.getOrCreate(key, () => mat);
    const set: Phase9FacadeMaterialSet = { albedo: tiny, material: mat };
    CACHE.set(scene, set);
    return set;
  }
  const albedo = loadTex(scene, atlasUrl("albedo"), "phase9_facade_albedo", true);
  if (IS_LOW) {
    const mat = new StandardMaterial(key, scene);
    mat.diffuseTexture = albedo;
    mat.diffuseColor = new Color3(1, 1, 1);
    mat.specularColor = new Color3(0.12, 0.12, 0.12);
    mat.specularPower = 28;
    mat.backFaceCulling = false;
    mat.maxSimultaneousLights = 6;
    const set: Phase9FacadeMaterialSet = { albedo, material: mat };
    CACHE.set(scene, set);
    if (!reg.has(key)) reg.getOrCreate(key, () => mat);
    return set;
  }
  const normal = loadTex(scene, atlasUrl("normal"), "phase9_facade_normal", false);
  const orm = loadTex(scene, atlasUrl("orm"), "phase9_facade_orm", false);
  const mat = new PBRMaterial(key, scene);
  mat.albedoTexture = albedo;
  mat.albedoColor = new Color3(1, 1, 1);
  mat.bumpTexture = normal;
  mat.bumpTexture.level = 1.0;
  mat.metallicTexture = orm;
  mat.useRoughnessFromMetallicTextureGreen = true;
  mat.useMetallnessFromMetallicTextureBlue = true;
  mat.useAmbientOcclusionFromMetallicTextureRed = true;
  mat.metallic = 1.0;
  mat.roughness = 1.0;
  mat.environmentIntensity = 0.82;
  mat.maxSimultaneousLights = 6;
  // Double-sided so every facade quad (front/back/side) reads from all driving angles.
  mat.backFaceCulling = false;
  if (!reg.has(key)) reg.getOrCreate(key, () => mat);
  const set: Phase9FacadeMaterialSet = { albedo, normal, orm, material: mat };
  CACHE.set(scene, set);
  return set;
}

/** Map normalized cell-local [0..1] UV into an atlas cell (with tiny inset to prevent bleed). */
export function facadeCellUV(region: Phase9FacadeRegion, u: number, v: number, inset = 0.012): [number, number] {
  const [u0, v0, u1, v1] = PHASE9_FACADE_REGIONS[region];
  const uu = inset + Math.max(0, Math.min(1, u)) * (1 - inset * 2);
  const vv = inset + Math.max(0, Math.min(1, v)) * (1 - inset * 2);
  return [u0 + (u1 - u0) * uu, v0 + (v1 - v0) * vv];
}

export interface AtlasFaceSpec {
  readonly region: Phase9FacadeRegion;
  /** Cell repeats across the face's primary horizontal axis (width or depth). */
  readonly tilesU?: number;
  /** Cell repeats vertically. */
  readonly tilesV?: number;
  /** Optional cell sub-rect mapping (u0,v0,u1,v1) inside region for per-face detail crops. */
  readonly subRect?: readonly [number, number, number, number];
}

export interface AtlasBoxOpts {
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly front: AtlasFaceSpec;
  readonly back?: AtlasFaceSpec;
  readonly left?: AtlasFaceSpec;
  readonly right?: AtlasFaceSpec;
  readonly top?: AtlasFaceSpec;
  readonly bottom?: AtlasFaceSpec;
  /** Origin at bottom-centre (default) or centre. */
  readonly centredY?: boolean;
}

/**
 * Build a UV-mapped box whose faces sample repeated cell tiles from the shared
 * Phase 9 facade PBR atlas. Origin: bottom centre (y in [0..height]).
 * Each face is subdivided so the atlas cell repeats cleanly without texture-array tricks.
 */
export function createFacadeAtlasBox(scene: Scene, name: string, opts: AtlasBoxOpts): Mesh {
  const { width: w, height: h, depth: d } = opts;
  const hw = w * 0.5, hd = d * 0.5;
  const y0 = opts.centredY ? -h * 0.5 : 0;
  const y1 = opts.centredY ? h * 0.5 : h;

  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  const addFace = (
    spec: AtlasFaceSpec | undefined,
    normal: [number, number, number],
    origin: [number, number, number],
    uAxis: [number, number, number],
    vAxis: [number, number, number],
    uLen: number,
    vLen: number,
  ) => {
    if (!spec) return;
    const nx = Math.max(1, Math.round(spec.tilesU ?? 1));
    const ny = Math.max(1, Math.round(spec.tilesV ?? 1));
    const baseRect = PHASE9_FACADE_REGIONS[spec.region];
    const sub = spec.subRect;
    const ru0 = sub ? baseRect[0] + (baseRect[2] - baseRect[0]) * sub[0] : baseRect[0];
    const rv0 = sub ? baseRect[1] + (baseRect[3] - baseRect[1]) * sub[1] : baseRect[1];
    const ru1 = sub ? baseRect[0] + (baseRect[2] - baseRect[0]) * sub[2] : baseRect[2];
    const rv1 = sub ? baseRect[1] + (baseRect[3] - baseRect[1]) * sub[3] : baseRect[3];
    const padU = (ru1 - ru0) * 0.012;
    const padV = (rv1 - rv0) * 0.012;
    const cu0 = ru0 + padU, cu1 = ru1 - padU;
    const cv0 = rv0 + padV, cv1 = rv1 - padV;

    for (let iy = 0; iy < ny; iy++) {
      for (let ix = 0; ix < nx; ix++) {
        const base = pos.length / 3;
        const a0 = (ix / nx) * uLen, a1 = ((ix + 1) / nx) * uLen;
        const b0 = (iy / ny) * vLen, b1 = ((iy + 1) / ny) * vLen;
        // BL, BR, TR, TL in face-local space; UV v=0 is image top.
        const corners: { along: number; up: number; u: number; v: number }[] = [
          { along: a0, up: b0, u: cu0, v: cv1 },
          { along: a1, up: b0, u: cu1, v: cv1 },
          { along: a1, up: b1, u: cu1, v: cv0 },
          { along: a0, up: b1, u: cu0, v: cv0 },
        ];
        for (const c of corners) {
          pos.push(
            origin[0] + uAxis[0] * c.along + vAxis[0] * c.up,
            origin[1] + uAxis[1] * c.along + vAxis[1] * c.up,
            origin[2] + uAxis[2] * c.along + vAxis[2] * c.up,
          );
          norm.push(normal[0], normal[1], normal[2]);
          uv.push(c.u, c.v);
        }
        // Babylon LH front faces follow the road convention: (BL, TR, BR) & (BL, TL, TR).
        idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
      }
    }
  };

  // Front (+Z): u along +X, v along +Y
  addFace(opts.front, [0, 0, 1], [-hw, y0, hd], [1, 0, 0], [0, 1, 0], w, h);
  // Back (-Z): origin at (+hw,y0,-hd), u along -X so outside view reads un-mirrored
  addFace(opts.back, [0, 0, -1], [hw, y0, -hd], [-1, 0, 0], [0, 1, 0], w, h);
  // Right (+X): origin at (hw,y0,-hd), u along +Z
  addFace(opts.right, [1, 0, 0], [hw, y0, -hd], [0, 0, 1], [0, 1, 0], d, h);
  // Left (-X): origin at (-hw,y0,+hd), u along -Z
  addFace(opts.left, [-1, 0, 0], [-hw, y0, hd], [0, 0, -1], [0, 1, 0], d, h);
  // Top (+Y): origin (-hw,y1,+hd), u along +X, v along -Z (top surface)
  addFace(opts.top, [0, 1, 0], [-hw, y1, hd], [1, 0, 0], [0, 0, -1], w, d);
  // Bottom (-Y): origin (-hw,y0,-hd), u along +X, v along +Z
  addFace(opts.bottom, [0, -1, 0], [-hw, y0, -hd], [1, 0, 0], [0, 0, 1], w, d);

  const vd = new VertexData();
  vd.positions = pos;
  vd.normals = norm;
  vd.uvs = uv;
  vd.indices = idx;
  const mesh = new Mesh(name, scene);
  vd.applyToMesh(mesh, false);
  mesh.isPickable = false;
  return mesh;
}

/** Single-quad facade/decal panel mapped to one atlas region cell (front-facing +Z in local space). */
export function createFacadeAtlasPanel(
  scene: Scene,
  name: string,
  width: number,
  height: number,
  region: Phase9FacadeRegion,
  subRect?: readonly [number, number, number, number],
): Mesh {
  const hw = width * 0.5, hh = height * 0.5;
  const r = PHASE9_FACADE_REGIONS[region];
  const u0 = subRect ? r[0] + (r[2] - r[0]) * subRect[0] : r[0];
  const v0 = subRect ? r[1] + (r[3] - r[1]) * subRect[1] : r[1];
  const u1 = subRect ? r[0] + (r[2] - r[0]) * subRect[2] : r[2];
  const v1 = subRect ? r[1] + (r[3] - r[1]) * subRect[3] : r[3];
  const insU = (u1 - u0) * 0.012, insV = (v1 - v0) * 0.012;
  const a0 = u0 + insU, a1 = u1 - insU, b0 = v0 + insV, b1 = v1 - insV;
  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = [-hw, -hh, 0, hw, -hh, 0, hw, hh, 0, -hw, hh, 0];
  vd.normals = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1];
  // v=0 is image top: bottom-left vertex -> (a0, b1), top-left -> (a0, b0)
  vd.uvs = [a0, b1, a1, b1, a1, b0, a0, b0];
  vd.indices = [0, 2, 1, 0, 3, 2];
  vd.applyToMesh(mesh, false);
  mesh.isPickable = false;
  return mesh;
}

/** Dispose temporary per-mesh atlas UV helper? No JS-side vertex copies needed. */
export function countFacadeRegionVertices(mesh: Mesh): number {
  return mesh.getTotalVertices();
}

void VertexBuffer;
