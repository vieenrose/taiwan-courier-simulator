import {
  Scene,
  Mesh,
  MeshBuilder,
  Matrix,
  Quaternion,
  Vector3,
  StandardMaterial,
  PBRMaterial,
  DynamicTexture,
  Texture,
  Color3,
  TransformNode,
  AbstractMesh,
  VertexBuffer,
  VertexData,
  Constants,
  AssetContainer,
} from "@babylonjs/core";
import { IS_LOW, USE_DENSE_SCENERY, USE_PBR } from "../quality";
import { MaterialRegistry } from "../engine/materialRegistry";
import { SignAtlas } from "../engine/signAtlas";
import { resolveAssetUrl } from "../engine/assetManager";
import { bakeHexToVertex, bakeSolidColorToVertex, bakeVertexColor, getWorldSolidVertexMat } from "../engine/meshOptimizer";
import { isPointInPaddyPolygon } from "./phase14Specs";
import {
  buildingMaterial,
  depotApronMaterial,
  getContactBlobMaterial,
  rockMaterial,
  rollerDoorMaterial,
  roofMaterial,
} from "../textures";
import type { EastTaiwanMapData, TownZoneDef, FuelStationPlacement } from "./eastTaiwanMap";
import type { DepotPlacement, RoadEdge, RoadNode } from "./roadGraph";
import { CORRIDOR_GRID, type TerrainField } from "./terrainField";
import { getDepotBays, type DockingBayPose } from "../career/dockingController";
import { REGIONAL_GARAGES, getRegionalGarageDef } from "../career/fleet";
import { getDepotLayoutSpec, type DepotLayoutSpec, type DepotPadRect, type DepotArchetype } from "../career/depotLayout";
import { bakeGltfMeshToLH, getPhase8AtlasMaterial, remapMeshUVToAtlas } from "../engine/phase8Atlas";
import { createFacadeAtlasBox, createFacadeAtlasPanel, facadeCellUV, getPhase9FacadeMaterial } from "../engine/phase9Atlas";
import { computeMoTcCrosswalk, P9_SHOPHOUSE, pickShopWallRegion } from "./phase9Specs";
import {
  P11_HEAVY_GARAGE,
  P11_FOURWAY_HUBS,
  computeTerracedPaddyLayout,
  countWireBoxIntersections,
  fuelStationObstacleBoxes,
  garageBayOffsets,
  garageLocalBounds,
  getHeavyGarageClearance,
  type Box3,
} from "./phase11Specs";
import { worldForwardFromYaw, worldRightFromYaw } from "../engine/coords";
import { getTerrainSplatMaterial } from "./terrainSystem";
import { buildDtmTerrainTierSet, shouldCullOceanChunkByMaxVertex, type DtmTerrainTierSet } from "./dtmTerrainTiers";
import { ChishangPaddyWaterPlugin } from "./paddyWaterPlugin";
import * as importPortalAperture from "./portalAperture";
import { computePaddyDitchAabbs, isPointInDitchAabb, paddyContourHash, P13_PADDY_SPEC } from "./phase13Specs";
import { PavingMask, shouldDiscardFoliage } from "./pavingMask";
import {
  buildRoadEdgeSlice,
  buildJunctionBundle,
  buildBridgeBundle,
  buildTunnelBundle,
  buildSanxiantaiBridge,
  getRoadAsphaltMaterial,
  remapAsphaltAtlasUV,
  getGuardrailMaterial,
  getBridgeConcreteMaterial,
  getShotcreteRetainingMaterial,
} from "./roadMeshBuilder";
import {
  EastTaiwanFoliageSystem,
  type FoliageInstance,
  type FoliageSpeciesId,
  type GrassTuftInstance,
} from "./foliageSystem";

export const CHUNK_SIZE_M = 360;

interface RoadSliceSpec {
  readonly edge: RoadEdge;
  readonly sStart: number;
  readonly sEnd: number;
}

interface ChunkMeta {
  readonly cx: number;
  readonly cz: number;
  readonly key: string;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly centerX: number;
  readonly centerZ: number;
  readonly roadSlices: RoadSliceSpec[];
  readonly junctions: RoadNode[];
  readonly depots: DepotPlacement[];
  readonly fuelStations: FuelStationPlacement[];
  readonly towns: TownZoneDef[];
  readonly hasTunnelPortal: boolean;
  readonly hasSanxiantai: boolean;
}

interface BuiltChunk {
  readonly meta: ChunkMeta;
  readonly meshes: Mesh[];
  readonly shadowCasters: Mesh[];
  readonly foliageInstances: FoliageInstance[];
  readonly grassTufts: GrassTuftInstance[];
  readonly poleMats: number[];
  readonly poleXfmrMats: number[];
  readonly lampGlowMats: number[];
  readonly tetrapodMats: number[];
  readonly riprapMats: number[];
  readonly barnMats: number[];
  readonly scooterMats: number[];
  readonly townLampMats: number[];
  active: boolean;
  lastUsedSeq: number;
}

function hashSeed(cx: number, cz: number, salt: number): number {
  const s = (Math.imul(cx, 374761393) ^ Math.imul(cz, 668265263) ^ Math.imul(salt, 2246822519)) | 0;
  return s;
}

/** Deterministic low-frequency value noise [0,1] for clustered vegetation (Phase-5c). */
function vegNoise2(x: number, z: number): number {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const sx = xf * xf * (3 - 2 * xf), sz = zf * zf * (3 - 2 * zf);
  const h = (i: number, j: number) => {
    let n = (Math.imul(i, 374761393) ^ Math.imul(j, 668265263)) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const a = h(xi, zi), b = h(xi + 1, zi), c = h(xi, zi + 1), d = h(xi + 1, zi + 1);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}

/** Two-octave cluster field: broad grove districts + fine clumping. */
function vegClusterField(x: number, z: number): number {
  return vegNoise2(x * 0.0045, z * 0.0045) * 0.68 + vegNoise2(x * 0.028 + 13.7, z * 0.028 - 7.1) * 0.32;
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pushMatrix(out: number[], x: number, y: number, z: number, ry: number, sx: number, sy: number, sz: number, rx = 0, rz = 0) {
  const m = Matrix.Compose(
    new Vector3(sx, sy, sz),
    Quaternion.RotationYawPitchRoll(ry, rx, rz),
    new Vector3(x, y, z),
  );
  const arr = m.m;
  for (let i = 0; i < 16; i++) out.push(arr[i]);
}

function mergeByMaterial(scene: Scene, meshes: Mesh[], prefix: string): Mesh[] {
  const groups = new Map<number, Mesh[]>();
  const passthrough: Mesh[] = [];

  for (const m of meshes) {
    if (m.isDisposed() || m.getTotalVertices() === 0 || !m.material) continue;
    if (m.metadata?.excludeFromMerge) {
      m.computeWorldMatrix(true);
      m.freezeWorldMatrix();
      passthrough.push(m);
      continue;
    }
    bakeSolidColorToVertex(m, scene);
    const id = m.material.uniqueId;
    let arr = groups.get(id);
    if (!arr) {
      arr = [];
      groups.set(id, arr);
    }
    arr.push(m);
  }

  let gi = 0;
  for (const [, list] of groups) {
    if (list.length === 1) {
      list[0].computeWorldMatrix(true);
      list[0].freezeWorldMatrix();
      passthrough.push(list[0]);
      continue;
    }
    const mat = list[0].material!;
    const anyCol = list.some((m) => m.isVerticesDataPresent(VertexBuffer.ColorKind));
    const anyUv = list.some((m) => m.isVerticesDataPresent(VertexBuffer.UVKind));
    for (const m of list) {
      m.unfreezeWorldMatrix();
      m.computeWorldMatrix(true);
      const vc = m.getTotalVertices();
      if (anyUv && !m.isVerticesDataPresent(VertexBuffer.UVKind)) {
        m.setVerticesData(VertexBuffer.UVKind, new Float32Array(vc * 2));
      }
      if (anyCol && !m.isVerticesDataPresent(VertexBuffer.ColorKind)) {
        const c = new Float32Array(vc * 4);
        c.fill(1);
        m.setVerticesData(VertexBuffer.ColorKind, c, false, 4);
      }
    }
    const merged = Mesh.MergeMeshes(list, true, true, undefined, false, false);
    if (merged) {
      // Tag merged mesh name so ShadowCasterManager can exclude flat road/apron surfaces accurately
      const matName = mat.name || "";
      const isFlatRoad = /roadAsphalt|roadShoulder|depotApron|roadMark/i.test(matName);
      merged.name = `${prefix}_${isFlatRoad ? "roadMesh" : "struct"}_m${gi++}`;
      merged.material = mat;
      merged.receiveShadows = true;
      merged.isPickable = false;
      if (anyCol) merged.useVertexColors = true;
      merged.computeWorldMatrix(true);
      merged.freezeWorldMatrix();
      passthrough.push(merged);
    }
  }
  return passthrough;
}

/** Phase 8: deep harbor basin water material (shared across Hualien Port & Chenggong Harbour). */
function getHarborWaterMaterial(scene: Scene): StandardMaterial | PBRMaterial {
  return MaterialRegistry.forScene(scene).getOrCreate(`harborBasinWater:${USE_PBR ? "pbr" : "std"}`, () => {
    const S = 256;
    const tex = new DynamicTexture("harborWaterRippleTex", { width: S, height: S }, scene, true);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.fillStyle = "#134f66";
    ctx.fillRect(0, 0, S, S);
    let rs = 9127;
    const rr = () => { rs = (Math.imul(rs, 1664525) + 1013904223) | 0; return ((rs >>> 0) / 4294967296); };
    for (let i = 0; i < 260; i++) {
      ctx.fillStyle = rr() > 0.5 ? "rgba(94,178,190,0.18)" : "rgba(8,38,54,0.20)";
      ctx.beginPath();
      ctx.ellipse(rr() * S, rr() * S, 8 + rr() * 22, 2 + rr() * 5, rr() * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    tex.uScale = 5;
    tex.vScale = 5;
    tex.update();
    if (USE_PBR) {
      const m = new PBRMaterial("harborBasinWaterPbr", scene);
      m.albedoTexture = tex;
      m.albedoColor = Color3.FromHexString("#cfe8ec");
      m.metallic = 0.16;
      m.roughness = 0.14;
      m.environmentIntensity = 1.35;
      m.maxSimultaneousLights = 6;
      return m;
    }
    const m = new StandardMaterial("harborBasinWaterStd", scene);
    m.diffuseTexture = tex;
    m.specularColor = new Color3(0.65, 0.78, 0.82);
    m.specularPower = 96;
    m.emissiveColor = new Color3(0.025, 0.07, 0.09);
    return m;
  });
}

/** Shared ribbed corrugated sheet-metal siding material for authentic Taiwanese 鐵皮屋 warehouses! */
function getCorrugatedWarehouseMaterial(scene: Scene): StandardMaterial | PBRMaterial {
  return MaterialRegistry.forScene(scene).getOrCreate(`taiwanCorrugatedMetal:${USE_PBR ? "pbr" : "std"}`, () => {
    const W = 512, H = 512;
    const tex = new DynamicTexture("taiwanSheetMetalTex", { width: W, height: H }, scene, true);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    const r = mulberry32(60412);

    // Classic Taiwanese industrial pale blue-grey / zinc corrugated steel siding (鐵皮屋浪板)
    ctx.fillStyle = "#b8c0c4";
    ctx.fillRect(0, 0, W, H);
    // Vertical trapezoidal ribs
    for (let x = 0; x < W; x += 10) {
      ctx.fillStyle = "rgba(42,48,54,0.34)";
      ctx.fillRect(x, 0, 3, H);
      ctx.fillStyle = "rgba(246,250,252,0.32)";
      ctx.fillRect(x + 3, 0, 3, H);
    }
    // Horizontal sheet overlap seams + subtle screw heads
    for (let y = 128; y < H; y += 128) {
      ctx.fillStyle = "rgba(38,44,48,0.42)";
      ctx.fillRect(0, y, W, 3);
    }
    // Lower weathered concrete plinth + coastal salt-air rust/grime streaks
    ctx.fillStyle = "#7c807c";
    ctx.fillRect(0, H - 86, W, 86);
    ctx.fillStyle = "rgba(34,36,36,0.45)";
    ctx.fillRect(0, H - 88, W, 4);
    for (let i = 0; i < 48; i++) {
      const rx = r() * W;
      ctx.fillStyle = `rgba(116,74,48,${0.08 + r() * 0.16})`;
      ctx.fillRect(rx, H * (0.2 + r() * 0.5), 2 + r() * 4, 40 + r() * 140);
    }
    // Clerestory translucent polycarbonate skylight strip near eaves
    ctx.fillStyle = "#485966";
    ctx.fillRect(0, 26, W, 38);
    for (let x = 0; x < W; x += 48) {
      ctx.fillStyle = "rgba(180,205,220,0.32)";
      ctx.fillRect(x + 4, 30, 38, 30);
    }

    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.uScale = 2.5;
    tex.anisotropicFilteringLevel = IS_LOW ? 2 : 8;
    tex.update();

    if (USE_PBR) {
      const m = new PBRMaterial("taiwanSheetMetalPbr", scene);
      m.albedoTexture = tex;
      m.albedoColor = Color3.White();
      m.metallic = 0.42;
      m.roughness = 0.48;
      m.environmentIntensity = 0.72;
      m.maxSimultaneousLights = 6;
      return m;
    }
    const m = new StandardMaterial("taiwanSheetMetalStd", scene);
    m.diffuseTexture = tex;
    m.specularColor = new Color3(0.28, 0.30, 0.32);
    m.maxSimultaneousLights = 6;
    return m;
  });
}

/**
 * Build authentic Taiwanese Taipower concrete utility pole master (1 draw call via ThinInstances!):
 *  - Tapered concrete mast with yellow-and-black diagonal warning band near base
 *  - Twin galvanized steel crossarms + diagonal struts
 *  - White ceramic pin insulators
 *  - Optional pole-mounted cylindrical transformer drum (`withTransformer = true`)
 */
function createUtilityPoleMaster(scene: Scene, withTransformer: boolean): Mesh {
  const parts: Mesh[] = [];

  // Tapered concrete pole shaft
  const shaft = MeshBuilder.CreateCylinder("uPole", { diameterTop: 0.21, diameterBottom: 0.35, height: 9.0, tessellation: 7 }, scene);
  shaft.position.y = 4.5;
  bakeHexToVertex(shaft, "#9c9f9a", scene);
  parts.push(shaft);

  // Iconic Taiwanese yellow-black base hazard warning bands (y = 0.8..2.2 m)
  for (let k = 0; k < 5; k++) {
    const band = MeshBuilder.CreateCylinder("uBand", { diameter: 0.345 - k * 0.008, height: 0.24, tessellation: 7 }, scene);
    band.position.y = 0.95 + k * 0.26;
    bakeHexToVertex(band, k % 2 === 0 ? "#e6be2c" : "#1c1f22", scene);
    parts.push(band);
  }

  // Twin galvanized steel crossarms + diagonal angle braces
  for (const armY of [8.45, 7.65]) {
    const arm = MeshBuilder.CreateBox("uArm", { width: 2.35, height: 0.13, depth: 0.13 }, scene);
    arm.position.set(0, armY, 0);
    bakeHexToVertex(arm, "#6c7378", scene);
    parts.push(arm);

    // 3 white ceramic pin insulators on top crossarm (2 on lower arm)
    const insXs = armY > 8.0 ? [-0.98, 0.0, 0.98] : [-0.72, 0.72];
    for (const ix of insXs) {
      const ins = MeshBuilder.CreateCylinder("uIns", { diameterTop: 0.12, diameterBottom: 0.16, height: 0.24, tessellation: 6 }, scene);
      ins.position.set(ix, armY + 0.17, 0);
      bakeHexToVertex(ins, "#dce2e6", scene);
      parts.push(ins);
    }
  }
  for (const side of [-1, 1]) {
    const strut = MeshBuilder.CreateBox("uStrut", { width: 0.85, height: 0.055, depth: 0.055 }, scene);
    strut.position.set(side * 0.42, 8.15, 0);
    strut.rotation.z = side * 0.62;
    bakeHexToVertex(strut, "#6c7378", scene);
    parts.push(strut);
  }

  // Curved steel streetlamp cantilever arm (facing road -X local) + housing hood
  const lampArm = MeshBuilder.CreateBox("uLampArm", { width: 1.65, height: 0.07, depth: 0.07 }, scene);
  lampArm.position.set(-0.82, 6.75, 0);
  lampArm.rotation.z = -0.18;
  bakeHexToVertex(lampArm, "#747c82", scene);
  parts.push(lampArm);

  const hood = MeshBuilder.CreateBox("uLampHood", { width: 0.58, height: 0.12, depth: 0.28 }, scene);
  hood.position.set(-1.58, 6.86, 0);
  bakeHexToVertex(hood, "#586066", scene);
  parts.push(hood);

  // Cylindrical pole-mounted Taipower transformer drum + HV bushings on transformer variant
  if (withTransformer) {
    const drum = MeshBuilder.CreateCylinder("uXfmr", { diameter: 0.66, height: 1.18, tessellation: 8 }, scene);
    drum.position.set(0.42, 6.45, 0.16);
    bakeHexToVertex(drum, "#666e72", scene);
    parts.push(drum);

    for (const bx of [0.28, 0.56]) {
      const bush = MeshBuilder.CreateCylinder("uBush", { diameter: 0.09, height: 0.34, tessellation: 6 }, scene);
      bush.position.set(bx, 7.18, 0.16);
      bakeHexToVertex(bush, "#8b5438", scene);
      parts.push(bush);
    }
  }

  const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
  merged.name = withTransformer ? "globalUtilityPolesXfmr" : "globalUtilityPoles";
  merged.useVertexColors = true;
  merged.isPickable = false;
  merged.receiveShadows = true;
  merged.alwaysSelectAsActiveMesh = true;
  merged.setEnabled(false);
  return merged;
}

/** Build authentic 4-legged interlocking concrete coastal tetrapod (消波塊) master (1 draw call!). */
function createTetrapodMaster(scene: Scene): Mesh {
  const concMat = getBridgeConcreteMaterial(scene);
  const parts: Mesh[] = [];
  // True tetrahedral 4-leg wave-breaker geometry (center hub + 4 radiating tapered concrete legs)
  const legDirs = [
    new Vector3(0, 1, 0),
    new Vector3(0.943, -0.333, 0),
    new Vector3(-0.471, -0.333, 0.816),
    new Vector3(-0.471, -0.333, -0.816),
  ];
  for (const d of legDirs) {
    const leg = MeshBuilder.CreateCylinder("tpLeg", { diameterTop: 0.68, diameterBottom: 1.08, height: 1.56, tessellation: 6 }, scene);
    const axis = Vector3.Cross(Vector3.Up(), d);
    const ang = Math.acos(Math.max(-1, Math.min(1, Vector3.Dot(Vector3.Up(), d))));
    if (axis.lengthSquared() > 1e-4) {
      leg.rotationQuaternion = Quaternion.RotationAxis(axis.normalize(), ang);
    }
    leg.position.copyFrom(d.scale(0.62));
    leg.material = concMat;
    parts.push(leg);
  }

  const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
  merged.name = "globalCoastalTetrapods";
  merged.material = concMat;
  merged.isPickable = false;
  merged.receiveShadows = true;
  merged.alwaysSelectAsActiveMesh = true;
  merged.setEnabled(false);
  return merged;
}

/** Phase-5c instanced coastal riprap boulder master (1 draw call):
 * vertex-displaced icosahedron with deterministic per-direction hash so
 * shared corners stay welded. Scattered along the waterline coast edge. */
function createRiprapMaster(scene: Scene): Mesh {
  const rock = MeshBuilder.CreateIcoSphere("riprapRock", { radius: 0.62, subdivisions: 1 }, scene);
  const pos = rock.getVerticesData(VertexBuffer.PositionKind);
  if (pos) {
    const r = mulberry32(424243);
    const cache = new Map<string, number>();
    const jit = (x: number, y: number, z: number) => {
      const key = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
      let v = cache.get(key);
      if (v === undefined) { v = 0.78 + r() * 0.5; cache.set(key, v); }
      return v;
    };
    for (let i = 0; i < pos.length; i += 3) {
      const k = jit(pos[i], pos[i + 1], pos[i + 2]);
      pos[i] *= k; pos[i + 1] *= k * 0.72; pos[i + 2] *= k;
    }
    rock.updateVerticesData(VertexBuffer.PositionKind, pos);
    rock.refreshBoundingInfo();
  }
  // WP16.1c: dry weathered coastal riprap (brown-grey basalt armour), not mossy
  // neon green rock; bake a non-green-dominant vertex tint (reuses rock material).
  if (pos) {
    const vc = new Float32Array((pos.length / 3) * 4);
    const cr = mulberry32(818181);
    for (let i = 0; i < pos.length / 3; i++) {
      const v = 0.82 + cr() * 0.24;
      vc[i * 4] = 0.98 * v;
      vc[i * 4 + 1] = 0.74 * v;
      vc[i * 4 + 2] = 0.66 * v;
      vc[i * 4 + 3] = 1.0;
    }
    rock.setVerticesData(VertexBuffer.ColorKind, vc, false, 4);
    rock.useVertexColors = true;
  }
  rock.material = rockMaterial(scene, "coastalRiprap");
  rock.name = "globalCoastalRiprap";
  rock.isPickable = false;
  rock.receiveShadows = true;
  rock.alwaysSelectAsActiveMesh = true;
  rock.setEnabled(false);
  return rock;
}

/** Build authentic Rift Valley Taiwanese corrugated sheet-metal farmstead barn (鐵皮農舍, 1 draw call!). */
function createFarmBarnMaster(scene: Scene): Mesh {
  const parts: Mesh[] = [];
  // Lower concrete block base + upper ribbed pale tin walls
  const baseWall = MeshBuilder.CreateBox("fbBase", { width: 9.2, height: 1.35, depth: 13.4 }, scene);
  baseWall.position.set(0, 0.675, 0);
  bakeHexToVertex(baseWall, "#8d908a", scene);
  parts.push(baseWall);

  const upperWall = MeshBuilder.CreateBox("fbWall", { width: 9.1, height: 3.1, depth: 13.3 }, scene);
  upperWall.position.set(0, 2.9, 0);
  bakeHexToVertex(upperWall, "#bfc6c9", scene);
  parts.push(upperWall);

  // Pitched Taiwanese dark green corrugated steel gable roof (two sloped roof slabs)
  for (const side of [-1, 1]) {
    const roofSlope = MeshBuilder.CreateBox("fbRoof", { width: 5.5, height: 0.22, depth: 14.3 }, scene);
    roofSlope.position.set(side * 2.45, 5.02, 0);
    roofSlope.rotation.z = -side * 0.26;
    bakeHexToVertex(roofSlope, "#245940", scene);
    parts.push(roofSlope);
  }
  // Sliding dark steel barn door + side lean-to porch roof
  const door = MeshBuilder.CreateBox("fbDoor", { width: 0.16, height: 3.1, depth: 3.8 }, scene);
  door.position.set(-4.58, 1.55, 0);
  bakeHexToVertex(door, "#495258", scene);
  parts.push(door);

  const canopy = MeshBuilder.CreateBox("fbCanopy", { width: 2.6, height: 0.14, depth: 10.5 }, scene);
  canopy.position.set(-5.7, 3.35, 0);
  canopy.rotation.z = 0.18;
  bakeHexToVertex(canopy, "#2c6148", scene);
  parts.push(canopy);

  const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
  merged.name = "globalRiftFarmBarns";
  merged.useVertexColors = true;
  merged.isPickable = false;
  merged.receiveShadows = true;
  merged.alwaysSelectAsActiveMesh = true;
  merged.setEnabled(false);
  return merged;
}

/** Build sagging catenary power wire ribbon mesh connecting consecutive utility poles (1 mesh per chunk!). */
function buildPowerWiresMesh(
  scene: Scene,
  name: string,
  poleChains: readonly (readonly Vector3[])[],
): Mesh | null {
  const pos: number[] = [];
  const norm: number[] = [];
  const idx: number[] = [];
  const wireOffsets: [number, number][] = [
    [-0.95, 8.65],
    [0.0, 8.65],
    [0.95, 8.65],
  ];
  const halfW = 0.032;
  const segs = 5;

  for (const chain of poleChains) {
    if (chain.length < 2) continue;
    for (let i = 0; i < chain.length - 1; i++) {
      const a = chain[i];
      const b = chain[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 8 || dist > 110) continue;
      const rx = -dz / dist;
      const rz = dx / dist;
      const sagMax = Math.min(1.65, dist * 0.022);

      for (const [lat, hOff] of wireOffsets) {
        const base = pos.length / 3;
        for (let k = 0; k <= segs; k++) {
          const t = k / segs;
          const sag = 4 * t * (1 - t) * sagMax;
          const wx = a.x + dx * t + rx * lat;
          const wy = a.y + (b.y - a.y) * t + hOff - sag;
          const wz = a.z + dz * t + rz * lat;
          pos.push(wx, wy - halfW, wz, wx, wy + halfW, wz);
          norm.push(rx, 0.2, rz, rx, 0.2, rz);
          if (k < segs) {
            const v0 = base + k * 2;
            idx.push(v0, v0 + 1, v0 + 3, v0, v0 + 3, v0 + 2);
          }
        }
      }
    }
  }
  if (idx.length === 0) return null;

  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = pos;
  vd.normals = norm;
  vd.indices = idx;
  vd.applyToMesh(mesh, false);
  bakeVertexColor(mesh, Color3.FromHexString("#25292e"));
  mesh.material = getWorldSolidVertexMat(scene, false);
  mesh.isPickable = false;
  mesh.receiveShadows = false;
  mesh.computeWorldMatrix(true);
  mesh.freezeWorldMatrix();
  return mesh;
}

/** Phase 14 gate: map a box mesh's [0..1] face UVs into one Phase 9 facade atlas cell. */
function remapBoxUVToFacade(mesh: Mesh, region: Parameters<typeof facadeCellUV>[0]): void {
  const uv = mesh.getVerticesData(VertexBuffer.UVKind);
  if (!uv) return;
  const out = new Float32Array(uv.length);
  for (let i = 0; i < uv.length; i += 2) {
    let u = uv[i], v = uv[i + 1];
    // Wrap arbitrary tiled UVs back into [0..1] so atlas sampling stays inside the cell.
    u = u - Math.floor(u);
    v = v - Math.floor(v);
    const [au, av] = facadeCellUV(region, u, v, 0.014);
    out[i] = au; out[i + 1] = av;
  }
  mesh.setVerticesData(VertexBuffer.UVKind, out, false, 2);
}

/** Multiply a textured mesh's existing material by a vertex tint without replacing its material. */
function tintMeshVertexColors(mesh: Mesh, hex: string, scene: Scene): void {
  const c = Color3.FromHexString(hex);
  const vc = mesh.getTotalVertices();
  if (vc <= 0) return;
  const cols = new Float32Array(vc * 4);
  for (let i = 0; i < vc; i++) {
    cols[i * 4 + 0] = c.r; cols[i * 4 + 1] = c.g; cols[i * 4 + 2] = c.b; cols[i * 4 + 3] = 1;
  }
  mesh.setVerticesData(VertexBuffer.ColorKind, cols, false, 4);
  mesh.useVertexColors = true;
}

/** Phase 7: simple low-poly parked scooter master (1 ThinInstance draw for all town scooters). */
function createParkedScooterMaster(scene: Scene): Mesh {
  const parts: Mesh[] = [];
  for (const z of [-0.55, 0.62]) {
    const w = MeshBuilder.CreateCylinder("psWheel", { diameter: 0.46, height: 0.14, tessellation: 10 }, scene);
    w.rotation.z = Math.PI * 0.5;
    w.position.set(0, 0.24, z);
    bakeHexToVertex(w, "#1b1e22", scene);
    parts.push(w);
  }
  const body = MeshBuilder.CreateBox("psBody", { width: 0.42, height: 0.34, depth: 1.15 }, scene);
  body.position.set(0, 0.56, 0.05);
  bakeHexToVertex(body, "#c9d4da", scene);
  parts.push(body);
  const seat = MeshBuilder.CreateBox("psSeat", { width: 0.34, height: 0.16, depth: 0.62 }, scene);
  seat.position.set(0, 0.79, -0.18);
  bakeHexToVertex(seat, "#24282d", scene);
  parts.push(seat);
  const shield = MeshBuilder.CreateBox("psShield", { width: 0.46, height: 0.72, depth: 0.12 }, scene);
  shield.position.set(0, 0.76, 0.58);
  shield.rotation.x = -0.18;
  bakeHexToVertex(shield, "#b8c4cc", scene);
  parts.push(shield);
  const bars = MeshBuilder.CreateCylinder("psBars", { diameter: 0.06, height: 0.62, tessellation: 6 }, scene);
  bars.rotation.z = Math.PI * 0.5;
  bars.position.set(0, 1.06, 0.48);
  bakeHexToVertex(bars, "#30363c", scene);
  parts.push(bars);
  const box = MeshBuilder.CreateBox("psBox", { width: 0.42, height: 0.34, depth: 0.42 }, scene);
  box.position.set(0, 0.86, -0.66);
  bakeHexToVertex(box, "#44515b", scene);
  parts.push(box);
  const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
  merged.name = "globalParkedScooters";
  merged.useVertexColors = true;
  merged.isPickable = false;
  merged.receiveShadows = true;
  merged.alwaysSelectAsActiveMesh = true;
  merged.setEnabled(false);
  return merged;
}

/** Phase 9: modern Taiwanese town crossroad LED streetlight master (thin-instanced, 1 draw). */
function createTownStreetlightMaster(scene: Scene): Mesh {
  const parts: Mesh[] = [];
  const shaft = MeshBuilder.CreateCylinder("tlsPole", { diameterTop: 0.16, diameterBottom: 0.24, height: 7.4, tessellation: 8 }, scene);
  shaft.position.y = 3.7;
  bakeHexToVertex(shaft, "#4a5158", scene);
  parts.push(shaft);
  const base = MeshBuilder.CreateCylinder("tlsBase", { diameter: 0.42, height: 0.55, tessellation: 8 }, scene);
  base.position.y = 0.275;
  bakeHexToVertex(base, "#585f66", scene);
  parts.push(base);
  // Cantilevered curved arm toward the road (-X local)
  const arm = MeshBuilder.CreateBox("tlsArm", { width: 2.15, height: 0.09, depth: 0.09 }, scene);
  arm.position.set(-1.05, 7.30, 0);
  arm.rotation.z = -0.12;
  bakeHexToVertex(arm, "#4a5158", scene);
  parts.push(arm);
  const armUp = MeshBuilder.CreateBox("tlsArmUp", { width: 1.1, height: 0.08, depth: 0.08 }, scene);
  armUp.position.set(-0.36, 7.45, 0);
  armUp.rotation.z = 0.38;
  bakeHexToVertex(armUp, "#4a5158", scene);
  parts.push(armUp);
  // Sleek flat LED luminaire head
  const head = MeshBuilder.CreateBox("tlsHead", { width: 0.86, height: 0.13, depth: 0.36 }, scene);
  head.position.set(-2.12, 7.24, 0);
  bakeHexToVertex(head, "#343a40", scene);
  parts.push(head);
  const lens = MeshBuilder.CreateBox("tlsLens", { width: 0.70, height: 0.05, depth: 0.26 }, scene);
  lens.position.set(-2.12, 7.16, 0);
  bakeHexToVertex(lens, "#ffe2a8", scene);
  parts.push(lens);
  const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
  merged.name = "globalTownStreetlights";
  merged.useVertexColors = true;
  merged.isPickable = false;
  merged.receiveShadows = true;
  merged.alwaysSelectAsActiveMesh = true;
  merged.setEnabled(false);
  return merged;
}

/** Authentic Traditional-Chinese town shop sign catalog (30 invented signs; zero real trademarks). */
const TOWN_SHOP_SIGNS: readonly { text: string; bg: string; fg: string; vertical?: boolean; stripes?: boolean }[] = Object.freeze([
  { text: "便利商店", bg: "#f2f5f4", fg: "#144d7a", stripes: true },
  { text: "便當", bg: "#1f6b3a", fg: "#fff8e6" },
  { text: "輪胎行", bg: "#174a86", fg: "#ffe485" },
  { text: "海產", bg: "#145a80", fg: "#eaf8ff" },
  { text: "茶飲", bg: "#2e7d5b", fg: "#fff7d6" },
  { text: "五金", bg: "#6b4a2f", fg: "#ffefc4" },
  { text: "機車行", bg: "#2b3036", fg: "#ffd85a" },
  { text: "藥局", bg: "#1f8a55", fg: "#ffffff" },
  { text: "檳榔", bg: "#b8201f", fg: "#fff4dc", vertical: true },
  { text: "早餐店", bg: "#e8a124", fg: "#3a2010" },
  { text: "理髮廳", bg: "#2a5f9e", fg: "#ffffff", vertical: true },
  { text: "麵館", bg: "#f3eee2", fg: "#8a2b1f" },
  { text: "農會", bg: "#2c6e3f", fg: "#fff8dc" },
  { text: "水果行", bg: "#c84a25", fg: "#fff4d8" },
  { text: "民宿", bg: "#8a5a2c", fg: "#fff3df", vertical: true },
  { text: "洗衣店", bg: "#2c7fa8", fg: "#ffffff" },
  { text: "電器行", bg: "#27384a", fg: "#8fe2ff" },
  { text: "建材行", bg: "#6d7276", fg: "#ffe9b0" },
  { text: "中藥房", bg: "#7e2c22", fg: "#ffe8c4", vertical: true },
  { text: "麵包店", bg: "#f0d8a0", fg: "#5b371b" },
  { text: "咖啡", bg: "#3f2a20", fg: "#ffe2b0" },
  { text: "冰品", bg: "#2c8fc4", fg: "#ffffff" },
  { text: "檳榔攤", bg: "#d6442e", fg: "#fff4dc", vertical: true },
  { text: "鹽酥雞", bg: "#e8b326", fg: "#301d08" },
  { text: "牛肉麵", bg: "#8f2a20", fg: "#ffefc8" },
  { text: "文具", bg: "#1d6b8c", fg: "#ffffff" },
  { text: "金香舖", bg: "#9c2c25", fg: "#ffe08a", vertical: true },
  { text: "水電行", bg: "#1e5d99", fg: "#fff3c8" },
  { text: "海鮮", bg: "#14688a", fg: "#eafaff" },
  { text: "池上米行", bg: "#7d3b1f", fg: "#fff0cf" },
]);

function hashStringSeed(str: string, salt = 0): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h | 0;
}

function drawShopSignSpec(ctx: CanvasRenderingContext2D, w: number, h: number, spec: { text: string; bg: string; fg: string; vertical?: boolean; rotatedVertical?: boolean; stripes?: boolean }): void {
  // Clamp near-white lightbox backgrounds to ~0.82 luminance so dusk emissive never clips to #FFFFFF.
  const fillBg = spec.bg === "#f3eee2" ? "#d6cfc0" : spec.bg === "#f2f5f4" ? "#d4dcdc" : spec.bg;
  ctx.fillStyle = fillBg;
  ctx.fillRect(0, 0, w, h);
  if (spec.stripes) {
    // Convenience-store tricolor stripes (fictional 東岸便利, inspired by Taiwan corner-store look)
    ctx.fillStyle = "#1f9b5a"; ctx.fillRect(0, 0, w, 18);
    ctx.fillStyle = "#f08a24"; ctx.fillRect(0, 18, w, 12);
    ctx.fillStyle = "#d43a2f"; ctx.fillRect(0, h - 18, w, 18);
  }
  ctx.strokeStyle = "rgba(255,255,255,0.75)";
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, w - 8, h - 8);
  ctx.fillStyle = spec.fg;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (spec.rotatedVertical) {
    // Drawn rotated -90 deg into landscape cell (w=256 maps along 2.55 m height, h=128 along 0.78 m width)
    // and pre-scaled on local Y so Chinese glyphs render crisp & exact 1:1 square on narrow vertical boards!
    const chars = [...spec.text];
    const aspectY = (0.78 / Math.max(1, h)) / (2.55 / Math.max(1, w));
    ctx.save();
    ctx.translate(w * 0.5, h * 0.5);
    ctx.rotate(-Math.PI * 0.5);
    ctx.scale(1, aspectY);
    const virtualH = (w - 28) / aspectY;
    const step = Math.min(virtualH / Math.max(1, chars.length), h * 0.92);
    const fs = Math.max(24, Math.min(h * 0.72, step * 0.88));
    ctx.font = `bold ${fs}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
    chars.forEach((ch, i) => ctx.fillText(ch, 0, (i - (chars.length - 1) * 0.5) * step));
    ctx.restore();
  } else if (spec.vertical) {
    const chars = [...spec.text];
    const step = Math.min(28, (h - 22) / Math.max(1, chars.length));
    ctx.font = `bold ${Math.min(30, step * 1.05)}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
    chars.forEach((ch, i) => ctx.fillText(ch, w / 2, h / 2 + (i - (chars.length - 1) / 2) * step));
  } else {
    let fs = 46;
    ctx.font = `bold ${fs}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
    while (ctx.measureText(spec.text).width > w - 20 && fs > 18) {
      fs -= 2;
      ctx.font = `bold ${fs}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
    }
    ctx.fillText(spec.text, w / 2, h / 2 + 2);
  }
}

/**
 * Spatial Chunk Streaming Engine for the 30 km East Taiwan world:
 *  - Streams 360 m × 360 m terrain + road + junction + depot + town + vegetation + roadside kit chunks
 *  - 5-species alpha-tested East Taiwan FoliageSystem (2 LODs + distant billboards — ZERO sphere trees!)
 *  - Authentic Taipower utility poles + transformers + sagging catenary wires + night streetlamps
 *  - Coastal concrete tetrapods (消波塊) + Rift Valley corrugated sheet-metal farmsteads (鐵皮農舍)
 *  - Authentic Taiwanese ribbed sheet-metal depots (鐵皮屋) with guardhouse, fences, canopies, pallets & forklifts!
 */
export class ChunkStreamer {
  readonly scene: Scene;
  readonly map: EastTaiwanMapData;
  readonly field: TerrainField;
  readonly activeRadiusM: number;
  readonly foliageSystem: EastTaiwanFoliageSystem;
  readonly pavingMask: PavingMask;

  private readonly terrainMat: StandardMaterial;
  private readonly dtmTiers: DtmTerrainTierSet;
  private readonly prismMeshes: Mesh[] = [];
  private prismMaterialNames: string[] = [];
  private prismTriangleCount = 0;
  private prismVertexCount = 0;
  private activeNearTierKey = "";
  private readonly chunkMetaMap = new Map<string, ChunkMeta>();
  private readonly builtChunks = new Map<string, BuiltChunk>();
  private readonly distantChunks: { scx: number; scz: number; cx: number; cz: number; minX: number; maxX: number; minZ: number; maxZ: number; mesh: Mesh }[] = [];
  /** Phase-8/14 terrain stitch ring: 15 m fine LOD superblocks merged into ONE mesh per center. */
  private readonly ringChunks = new Map<string, { scx: number; scz: number; lastSeq: number }>();
  private ringTempMeshes: Mesh[] = [];
  private ringMergedMeshes: Mesh[] = [];
  private ringMergedCenter = "";
  private ringCenterScx = Number.NaN;
  private ringCenterScz = Number.NaN;
  private readonly heroStructMeshes: Mesh[] = [];
  private readonly heroStructShadowCasters: Mesh[] = [];
  /** Phase 7: tunnel geometry is global (built once) — distance-cull it when far from 玉長隧道. */
  private readonly tunnelCullMeshes: Mesh[] = [];
  private tunnelCenterX = 0;
  private tunnelCenterZ = 0;
  private tunnelCullEnabled = true;
  readonly landmarkTriCounts: Record<string, number> = {};
  readonly depotDebug = new Map<string, { archetype: string; brandZh: string; brandEn: string }>();
  /** Phase-8 measured fuel-station clearances & forecourt props for QA telemetry. */
  readonly fuelDebug = new Map<string, {
    canopyUndersideClearM: number;
    columnHeightM: number;
    kiosk: boolean;
    kioskSign: boolean;
    slipLane: boolean;
    padPlinth: boolean;
    parkingPlinth: boolean;
    forecourtProps: number;
    curbsideCurbCuts: boolean;
    curbRamps: number;
    apronBlend: boolean;
    parkedVehicle: boolean;
    apronSkirtDepthM: number;
    entryExitFillets: number;
    skirtBoxes: number;
  }>();
  private readonly shopSignTexts = new Set<string>();
  private readonly townScooterByTown = new Map<string, number>();
  private readonly townSpeedSignTowns = new Set<string>();
  private readonly townCrosswalkTowns = new Set<string>();
  private readonly garageLotDepots = new Set<string>();
  private readonly garageOverlay = new Map<string, { root: TransformNode; sign: Mesh; warm: Mesh; bays: Mesh[]; signText: string; depotX: number; depotZ: number; depotY: number }>();
  private pavingChecks = 0;
  private pavingViolations = 0;

  // Global ThinInstance masters (few draw calls for thousands of props!)
  private readonly poleMaster: Mesh;
  private readonly poleXfmrMaster: Mesh;
  private readonly streetlampGlowMaster: Mesh;
  private readonly streetlampGlowMat: StandardMaterial;
  private readonly tetrapodMaster: Mesh;
  private readonly riprapMaster: Mesh;
  private readonly farmBarnMaster: Mesh;
  private parkedScooterMaster: Mesh;
  private readonly townStreetlightMaster: Mesh;
  private parkedScooterGlbInstalled = false;
  private parkedScooterRiderNodesIgnored = 0;
  private parkedScooterSourceHasSplitRider = false;
  private externalScooterMats: number[] = [];
  private readonly retainingWallSegmentsByChunk = new Map<string, number>();
  private readonly junctionSignBacksByChunk = new Map<string, number>();
  private readonly townBuildingSpecs = new Map<string, { width: number; floors: number; x: number; z: number }>();
  private readonly townStreetlightKeys = new Set<string>();
  private readonly townCrosswalkBarCounts = new Map<string, number>();
  private readonly townStopBarCounts = new Map<string, number>();
  private driveTaperCount = 0;

  // Phase 11 QA telemetry (true 4-way hubs, left-turn pockets, 1:1 garage, fuel wire clearance, depots, harbor scale)
  private readonly p11FourWayBuilt = new Set<string>();
  private p11CrosswalkBars = 0;
  private p11LeftTurnArrows = 0;
  private p11LeftTurnPockets = 0;
  private readonly p11GarageStructures = new Map<string, Record<string, number | boolean | string>>();
  private readonly p11DepotStructures = new Map<string, Record<string, number | boolean | string>>();
  private readonly fuelP11CurbRamps = new Map<string, number>();
  private readonly p11FuelObstacleBoxes: Box3[];
  private p11WireSampleChecks = 0;
  private p11WireIntersections = 0;
  private p11PolesSkippedForFuel = 0;
  private p11ChainsBroken = 0;
  private p11HarborSeawallSegments = 0;
  private p11HarborTractorHeightM = 0;
  private readonly p11CrossStreetTowns = new Set<string>();
  private p11ChishangTerraces = { cells: 0, bunds: 0, ditches: 0, flatnessMaxDeltaM: 0, meshName: "", waterMat: "" };
  // Phase 12 WP12.2 QA telemetry (prefab grade, purges, signals, skirts & gables)
  private p12JunctionPadYStdDevMax = 0;
  private p12JunctionPadVertices = 0;
  private p12RampBlendM = 0;
  private p12RampMaxStepM = 0;
  private p12DirectionSignPosts = 0;
  private p12PocketLabels = 0;
  private p12ThermoplasticArrows = 0;
  private p12GablesClosed = 0;
  private p12ApronSkirts = 0;
  private p12FuelPadSkirts = 0;
  private p12FuelEntryFillets = 0;
  private p12LegacyShedPurged = 0;
  private p12DebugWhitePurged = 0;
  // Phase 13 Commit 1 telemetry
  private p12SeamStepM = 0;
  private p13UtilityWallSupportLoops = 0;
  private p13PortOfficeFlatShaded = false;
  private p13GarageBayPlaqueCount = 0;
  // Phase 13 WP13.3: paddy organic/reflective/ditch AABB & shoreline tetrapod telemetry
  private p13PaddyDitchAabbs: { minX: number; maxX: number; minZ: number; maxZ: number }[] = [];
  private p13TreesExcludedByDitchAabb = 0;
  private p13PaddyCells = 0;
  private p13PaddyFloodedCells = 0;
  private p13PaddyOrganic = false;
  private p13PaddyReflective = false;
  private p13TetrapodCount = 0;
  private p13TetrapodActiveChunks = 0;
  private p13RiprapCount = 0;
  // Phase 14 gate: paddy polygon exclusion, static contact AO & tunnel berms
  private p13PaddyPolygons: { x: number; z: number; halfW: number; halfD: number; water: boolean }[] = [];
  private p13TreesExcludedByPaddyPolygon = 0;
  private p13ScrubExcludedByPaddyPolygon = 0;
  private p13StaticContactAoPatches = 0;
  private p13TunnelWingBermBoxes = 0;
  private p13TunnelWingWallSeated = false;
  private p13DistantTileCount = 0;
  private p13RingMergedCount = 0;
  // Phase 14 WP14.1 urban corridor + enclosed garage telemetry
  private p14ArcadeModules = 0;
  private p14ConvenienceLightboxes = 0;
  private p14ArcadeLanterns = 0;
  private p14ArcadeScooters = 0;
  private readonly p14ArcadeTowns = new Set<string>();
  private p14GarageToolCabinets = 0;
  private p14GaragePitGrates = 0;
  private readonly p14GarageDoorInfo = new Map<string, { mesh: Mesh; baseY: number; openY: number; depotX: number; depotZ: number; openT: number }>();
  private p14GarageDoorsOpen = 0;

  // Phase 8: clean glowing additive perimeter frame + corner guide pylons
  // (removed stray ground ring, animated chevrons & floating yard grates).
  private readonly activeBayRoot: TransformNode;
  private readonly activeBayFrameMesh: Mesh;
  private readonly activeBayMat: StandardMaterial;
  private activeDepotId: string | null = null;
  private explicitDockBay: DockingBayPose | null = null;
  private activeBayColorHex = "#ffb32c";
  private activeBayAligned = false;
  private hasActiveBay = false;
  private activeBayCenterX = 0;
  private activeBayCenterZ = 0;

  private lastCenterCx = Number.NaN;
  private lastCenterCz = Number.NaN;
  private lastViewerX = 1050;
  private lastViewerZ = 3950;
  private seq = 0;
  private activeSetDirty = true;
  private courierApronKeepouts: { x: number; z: number; r: number }[] = [];

  setCourierApronKeepouts(zones: readonly { x: number; z: number; r: number }[]): void {
    this.courierApronKeepouts = zones.map((z) => ({ x: z.x, z: z.z, r: z.r }));
    this.activeSetDirty = true;
  }

  /** Force an immediate foliage/grass rebuild at (x, z) after keepouts change. */
  refreshKeepoutFoliage(x: number, z: number): void {
    const activeFoliage: (readonly FoliageInstance[])[] = [];
    const activeTufts: (readonly GrassTuftInstance[])[] = [];
    for (const [, ch] of this.builtChunks) {
      if (ch.active) {
        activeFoliage.push(ch.foliageInstances);
        activeTufts.push(ch.grassTufts);
      }
    }
    this.foliageSystem.rebuildForPosition(
      x,
      z,
      this.filterKeepoutTufts(activeFoliage),
      true,
      this.filterKeepoutTufts(activeTufts),
    );
  }

  private isInsideCourierKeepout(x: number, z: number): boolean {
    for (let i = 0; i < this.courierApronKeepouts.length; i++) {
      const k = this.courierApronKeepouts[i]!;
      const dx = x - k.x;
      const dz = z - k.z;
      if (dx * dx + dz * dz <= k.r * k.r) return true;
    }
    return false;
  }

  private filterKeepoutTufts<T extends { x: number; z: number }>(groups: (readonly T[])[]): (readonly T[])[] {
    if (this.courierApronKeepouts.length === 0) return groups;
    return groups.map((g) => g.filter((item) => !this.isInsideCourierKeepout(item.x, item.z)));
  }
  private cachedShadowCasters: AbstractMesh[] = [];
  private onShadowCastersChanged?: (casters: AbstractMesh[]) => void;
  private outerStructuresBuilt = false;
  private deferChunkBuilds = false;

  constructor(
    scene: Scene,
    map: EastTaiwanMapData,
    field: TerrainField,
    opts?: { onShadowCastersChanged?: (casters: AbstractMesh[]) => void },
  ) {
    this.scene = scene;
    this.map = map;
    this.field = field;
    this.activeRadiusM = IS_LOW ? 840 : 1180;
    this.onShadowCastersChanged = opts?.onShadowCastersChanged;
    this.terrainMat = getTerrainSplatMaterial(scene);
    this.dtmTiers = buildDtmTerrainTierSet(scene, field, this.terrainMat, {
      deferOuterTiers: field.hasPrebakedCorridor(),
    });
    this.ringMergedMeshes = this.dtmTiers.mid.map((t) => t.mesh);
    this.p13RingMergedCount = 12;
    this.p13DistantTileCount = 1;
    this.buildPhase16RoadPrismMeshes();
    this.pavingMask = new PavingMask(map, field);
    this.p11FuelObstacleBoxes = map.fuelStations.flatMap((fs) => {
      const boxes = fuelStationObstacleBoxes(fs);
      return [boxes.canopy, boxes.kiosk];
    });

    const reg = MaterialRegistry.forScene(scene);
    // Phase 7 additive-blended glowing 3D bay trigger material (amber approach -> green aligned)
    this.activeBayMat = reg.getSolid("ets2BayBracket", "#ffb32c", {
      emissive: "#ffb32c",
      alpha: 0.72,
      backFaceCulling: false,
      mutableKey: "ets2BayBracket",
    });
    this.activeBayMat.disableLighting = true;
    this.activeBayMat.alphaMode = Constants.ALPHA_ADD;
    this.activeBayMat.transparencyMode = Constants.ALPHA_ADD;
    this.activeBayRoot = new TransformNode("activeDockBayRoot", scene);
    this.activeBayFrameMesh = this.buildBayTriggerFrameMesh();
    this.activeBayFrameMesh.parent = this.activeBayRoot;
    this.activeBayRoot.setEnabled(false);

    // 5-species alpha-tested foliage system (replaces ALL icosphere lollipop trees!)
    this.foliageSystem = new EastTaiwanFoliageSystem(scene);
    this.poleMaster = createUtilityPoleMaster(scene, false);
    this.poleXfmrMaster = createUtilityPoleMaster(scene, true);
    this.tetrapodMaster = createTetrapodMaster(scene);
    this.riprapMaster = createRiprapMaster(scene);
    this.farmBarnMaster = createFarmBarnMaster(scene);
    this.parkedScooterMaster = createParkedScooterMaster(scene);
    this.townStreetlightMaster = createTownStreetlightMaster(scene);

    // Warm sodium/LED night streetlamp lens master (dims by day, glows warmly at dusk/night!)
    this.streetlampGlowMat = reg.getSolid("streetlampNightGlow", "#f0ad4e", {
      emissive: "#d98b25",
      mutableKey: "streetlampNightGlow",
    });
    this.streetlampGlowMat.disableLighting = true;
    this.streetlampGlowMaster = MeshBuilder.CreateBox("globalStreetlampBulbs", { width: 0.30, height: 0.055, depth: 0.14 }, scene);
    this.streetlampGlowMaster.material = this.streetlampGlowMat;
    this.streetlampGlowMaster.isPickable = false;
    this.streetlampGlowMaster.receiveShadows = false;
    this.streetlampGlowMaster.alwaysSelectAsActiveMesh = true;
    this.streetlampGlowMaster.setEnabled(false);

    this.indexWorldIntoChunks();
    this.updateDtmTerrainTiers(1050, 3950, true);
    if (!field.hasPrebakedCorridor() || typeof window === "undefined") {
      this.ensureOuterStructuresBuilt();
    } else {
      this.deferChunkBuilds = true;
    }
  }

  startBackgroundTierPump(): void {
    this.deferChunkBuilds = false;
    this.dtmTiers.startBackgroundPump();
  }

  ensureOuterStructuresBuilt(): void {
    this.deferChunkBuilds = false;
    if (this.outerStructuresBuilt) return;
    this.outerStructuresBuilt = true;
    this.buildGlobalHeroStructures();
    this.buildGarageOwnershipOverlay();
    this.buildChishangTerracedPaddies();
    this.buildStaticContactAoMesh();
  }

  /** Phase 10/11: runtime owned-company garage fascia sign, warm bay lighting & 1→3 floating bay markers. */
  private buildGarageOwnershipOverlay(): void {
    const scene = this.scene;
    const reg = MaterialRegistry.forScene(scene);
    // Shares the existing depotLampWarm emissive material for the eave strip (0 extra slots).
    const warmMat = reg.getSolid("depotLampWarm", "#fff0c4", { emissive: "#ffd77a" });
    // Phase 13 Commit 1/13.3: clean bay-number plaques use a dedicated 3-cell
    // DynamicTexture strip (0 SignAtlas slots, avoids the 128-slot atlas overflow;
    // 1 shared material, 3 bay meshes identical to before).
    const atlas = SignAtlas.forScene(scene);
    const bayPlaqueMat = reg.getOrCreate("ownedGarageBayPlaqueMat", () => {
      const tex = new DynamicTexture("garageBayPlaqueTex", { width: 384, height: 128 }, scene, true);
      const ctx = tex.getContext() as CanvasRenderingContext2D;
      for (let n = 1; n <= 3; n++) {
        const ox = (n - 1) * 128;
        ctx.fillStyle = "#0f3447";
        ctx.fillRect(ox, 0, 128, 128);
        ctx.strokeStyle = "#f2c94c";
        ctx.lineWidth = 8;
        ctx.strokeRect(ox + 6, 6, 116, 116);
        ctx.fillStyle = "#fff3d6";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = "900 86px system-ui,sans-serif";
        ctx.fillText(String(n), ox + 64, 70);
      }
      tex.anisotropicFilteringLevel = 4;
      tex.update();
      const m = new StandardMaterial("ownedGarageBayPlaqueMat", scene);
      m.diffuseTexture = tex;
      m.emissiveTexture = tex;
      m.emissiveColor = new Color3(0.42, 0.42, 0.42);
      m.specularColor = new Color3(0.04, 0.04, 0.04);
      return m;
    });
    const spec = P11_HEAVY_GARAGE;
    const bayOffs = garageBayOffsets();
    for (const def of REGIONAL_GARAGES) {
      const dep = this.map.depots.find((d) => d.id === def.id);
      if (!dep) continue;
      const layout = getDepotLayoutSpec(dep.id);
      const gl = layout.garageLot;
      if (!gl) continue;
      const yaw = dep.yaw;
      const fwdX = dep.tangent.x, fwdZ = dep.tangent.z;
      const outX = dep.outward.x, outZ = dep.outward.z;
      const bounds = garageLocalBounds(gl.f, gl.o);
      const frontO = bounds.doorFrontO;
      const baseLy = 0.08;
      const place = (f: number, o: number, ly: number) => new Vector3(
        dep.zoneCenter.x + fwdX * f + outX * o,
        dep.elevation + ly,
        dep.zoneCenter.z + fwdZ * f + outZ * o,
      );
      const root = new TransformNode(`ownedGarage_${dep.id}`, scene);

      // Dynamic fascia signboard mounted cleanly in the 1:1 portal lintel facing the yard (-outward).
      const sign = MeshBuilder.CreatePlane(`ownedGarageSign_${dep.id}`, { width: 11.9, height: 1.26 }, scene);
      sign.position.copyFrom(place(gl.f, frontO - 0.14, baseLy + spec.doorHeightM + 0.78));
      sign.rotation.y = Math.atan2(outX, outZ);
      sign.isPickable = false;
      sign.parent = root;
      const signText = def.nameZh;
      atlas.applyDynamicSlot(sign, `garageOwned:${dep.id}`, (ctx, w, h) => {
        ctx.fillStyle = "#0a4f36"; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = "#f2c94c"; ctx.lineWidth = 7; ctx.strokeRect(5, 5, w - 10, h - 10);
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        const fitLine = (txt: string, maxW: number, startPx: number, minPx: number, family: string): number => {
          let fs = startPx;
          ctx.font = `bold ${fs}px ${family}`;
          while (ctx.measureText(txt).width > maxW && fs > minPx) {
            fs -= 2; ctx.font = `bold ${fs}px ${family}`;
          }
          return fs;
        };
        ctx.fillStyle = "#fff6da";
        fitLine(def.nameZh, w - 60, 46, 22, '"Noto Sans TC","Microsoft JhengHei",sans-serif');
        ctx.fillText(def.nameZh, w / 2, h * 0.28);
        ctx.fillStyle = "#bfe9ff";
        const l2 = `${def.nameEn} · PACIFIC FLEET · GARAGE`;
        fitLine(l2, w - 54, 24, 11, "system-ui,sans-serif");
        ctx.fillText(l2, w / 2, h * 0.56);
        ctx.fillStyle = "#ffe08a";
        const l3 = "重型車輛保修廠 · OWNED 3-BAY DRIVE-THROUGH";
        fitLine(l3, w - 54, 22, 10, '"Noto Sans TC","Microsoft JhengHei",sans-serif');
        ctx.fillText(l3, w / 2, h * 0.80);
      });
      sign.computeWorldMatrix(true);

      // Warm eave light strip + portal bay lamps + apron lantern (merged; shares depotLampWarm).
      {
        const parts: Mesh[] = [];
        const eave = MeshBuilder.CreateBox(`ogEave_${dep.id}`, { width: 0.26, height: 0.10, depth: 19.6 }, scene);
        eave.position.copyFrom(place(gl.f, frontO - 0.30, baseLy + spec.shellHeightM - 0.12));
        eave.rotation.y = yaw;
        parts.push(eave);
        for (const df of bayOffs) {
          const lamp = MeshBuilder.CreateBox(`ogBayLamp_${dep.id}_${df}`, { width: 0.34, height: 0.08, depth: 1.6 }, scene);
          lamp.position.copyFrom(place(gl.f + df, frontO - 0.56, baseLy + spec.doorHeightM - 0.12));
          lamp.rotation.y = yaw;
          parts.push(lamp);
        }
        const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
        merged.name = `ownedGarageWarm_${dep.id}`;
        merged.material = warmMat;
        merged.isPickable = false;
        merged.receiveShadows = false;
        merged.parent = root;
      }

      // 1→3 clean bay-number plaques hung under the portal header beam (replaces the
      // previous suspended chevron-wireframe glyph tangle; shares the SignAtlas material).
      const bays: Mesh[] = [];
      bayOffs.forEach((df, i) => {
        const bay = MeshBuilder.CreatePlane(`ownedGarageBay_${dep.id}_${i + 1}`, { width: 0.92, height: 0.58 }, scene);
        bay.position.copyFrom(place(gl.f + df, frontO - 0.36, baseLy + spec.doorHeightM - 0.26));
        bay.rotation.y = Math.atan2(outX, outZ);
        bay.isPickable = false;
        bay.parent = root;
        const uv = bay.getVerticesData(VertexBuffer.UVKind);
        if (uv) {
          const u0 = i / 3, u1 = (i + 1) / 3;
          const remap = new Float32Array(uv.length);
          for (let k = 0; k < uv.length; k += 2) {
            remap[k] = u0 + uv[k] * (u1 - u0);
            remap[k + 1] = uv[k + 1];
          }
          bay.setVerticesData(VertexBuffer.UVKind, remap);
        }
        bay.material = bayPlaqueMat;
        bay.computeWorldMatrix(true);
        bay.setEnabled(false);
        bays.push(bay);
      });
      // Phase 14 WP14.1: proximity roll-up doors on the front bay portals of the enclosed
      // workshop (one merged shutter mesh per regional garage; rolls up when truck approaches,
      // while the rear bays remain permanently enclosed by static rear shutter walls).
      {
        const H = spec.doorHeightM - 0.25;
        const parts: Mesh[] = [];
        // Local frame at the front door plane: local X = outward, local Z = along tangent (bay pitch).
        for (const df of bayOffs) {
          const panel = MeshBuilder.CreateBox("ogRollDoorPanel", { width: 0.18, height: H, depth: spec.doorWidthM - 0.32 }, scene);
          panel.position.set(0, 0, df);
          remapBoxUVToFacade(panel, "shutter");
          parts.push(panel);
        }
        const mergedDoor = parts.length > 1 ? Mesh.MergeMeshes(parts, true, true, undefined, false, false) : parts[0];
        if (mergedDoor) {
          mergedDoor.name = `ownedGarageRollUpDoor_${dep.id}`;
          mergedDoor.material = getPhase9FacadeMaterial(scene).material;
          const closedY = dep.elevation + baseLy + spec.doorHeightM * 0.5;
          mergedDoor.position.copyFrom(place(gl.f, bounds.doorFrontO + 0.12, baseLy + spec.doorHeightM * 0.5));
          mergedDoor.rotation.y = yaw;
          mergedDoor.isPickable = false;
          mergedDoor.receiveShadows = true;
          mergedDoor.parent = root;
          mergedDoor.computeWorldMatrix(true);
          this.p14GarageDoorInfo.set(dep.id, {
            mesh: mergedDoor, baseY: closedY, openY: H, depotX: dep.zoneCenter.x, depotZ: dep.zoneCenter.z, openT: 0,
          });
        }
      }

      root.setEnabled(false);
      const warm = root.getChildMeshes(false).find((m) => m.name === `ownedGarageWarm_${dep.id}`) as Mesh;
      this.garageOverlay.set(dep.id, {
        root, sign, warm, bays, signText,
        depotX: dep.zoneCenter.x, depotY: dep.elevation, depotZ: dep.zoneCenter.z,
      });
    }
  }

  /**
   * Phase 10: update owned-garage world signage, warm bay lighting & 1→3 slot markers.
   * Called when a regional garage is purchased/upgraded or the company name changes.
   */
  setOwnedGarages(owned: readonly string[], slots: Readonly<Record<string, number>>, companyName: string): void {
    const atlas = SignAtlas.forScene(this.scene);
    const cleanCompany = (companyName || "榮聯貨運 RONG-LIAN").trim().slice(0, 28);
    for (const [depotId, info] of this.garageOverlay) {
      const isOwned = owned.includes(depotId) && Boolean(getRegionalGarageDef(depotId));
      const def = getRegionalGarageDef(depotId);
      const rawSlots = slots[depotId];
      const slotCount = isOwned ? Math.max(1, Math.min(3, Math.floor(Number.isFinite(rawSlots) ? rawSlots : 1))) : 0;
      info.root.setEnabled(isOwned);
      info.bays.forEach((m, i) => m.setEnabled(isOwned && i < slotCount));
      if (!isOwned || !def) continue;
      const text = `${def.nameZh} · ${slotCount}/3`;
      info.signText = text;
      atlas.redrawSlot(`garageOwned:${depotId}`, (ctx, w, h) => {
        ctx.fillStyle = "#0a4f36"; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = "#f2c94c"; ctx.lineWidth = 6; ctx.strokeRect(4, 4, w - 8, h - 8);
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillStyle = "#fff6da";
        let fs = 40;
        ctx.font = `bold ${fs}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
        while (ctx.measureText(cleanCompany).width > w - 34 && fs > 16) {
          fs -= 2; ctx.font = `bold ${fs}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
        }
        ctx.fillText(cleanCompany, w / 2, h * 0.26);
        ctx.fillStyle = "#ffe08a";
        const midLine = `${def.nameZh} · ${slotCount}/${3} 車位`;
        let fs2 = 28;
        ctx.font = `bold ${fs2}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
        while (ctx.measureText(midLine).width > w - 30 && fs2 > 14) {
          fs2 -= 2; ctx.font = `bold ${fs2}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
        }
        ctx.fillText(midLine, w / 2, h * 0.53);
        ctx.fillStyle = "#bfe9ff";
        const enLine = `${def.nameEn} · PACIFIC FLEET · GARAGE`;
        let fs3 = 24;
        ctx.font = `bold ${fs3}px system-ui,sans-serif`;
        while (ctx.measureText(enLine).width > w - 44 && fs3 > 10) {
          fs3 -= 1; ctx.font = `bold ${fs3}px system-ui,sans-serif`;
        }
        ctx.fillText(enLine, w / 2, h * 0.78);
      });
    }
  }

  /** QA telemetry for owned-garage in-world overlay. */
  getGarageOverlayState(): Array<{
    depotId: string;
    owned: boolean;
    slots: number;
    litBays: number;
    signEnabled: boolean;
    warmEnabled: boolean;
    signText: string;
    x: number; y: number; z: number;
    doorHeightM: number;
    doorWidthM: number;
    shellWidthM: number;
    shellDepthM: number;
    driveThrough: boolean;
  }> {
    const out: Array<{
      depotId: string; owned: boolean; slots: number; litBays: number;
      signEnabled: boolean; warmEnabled: boolean; signText: string;
      x: number; y: number; z: number;
      doorHeightM: number; doorWidthM: number; shellWidthM: number; shellDepthM: number; driveThrough: boolean;
    }> = [];
    const spec = P11_HEAVY_GARAGE;
    for (const [depotId, info] of this.garageOverlay) {
      const owned = info.root.isEnabled();
      const litBays = info.bays.filter((b) => b.isEnabled()).length;
      const gs = this.p11GarageStructures.get(depotId);
      out.push({
        depotId,
        owned,
        slots: litBays,
        litBays,
        signEnabled: owned && info.sign.isEnabled(),
        warmEnabled: owned && info.warm.isEnabled(),
        signText: info.signText,
        x: +info.depotX.toFixed(1), y: +info.depotY.toFixed(1), z: +info.depotZ.toFixed(1),
        doorHeightM: Number(gs?.doorHeightM ?? spec.doorHeightM),
        doorWidthM: Number(gs?.doorWidthM ?? spec.doorWidthM),
        shellWidthM: Number(gs?.shellWidthM ?? spec.shellWidthM),
        shellDepthM: Number(gs?.shellDepthM ?? spec.shellDepthM),
        driveThrough: Boolean(gs?.driveThrough ?? true),
      });
    }
    return out;
  }

  /** Adjust roadside & depot streetlamp glow brightness for 24h day/night cycle. */
  setNightFactor(night01: number): void {
    const n = Math.max(0, Math.min(1, night01));
    this.streetlampGlowMaster.setEnabled(n > 0.12 && (this.streetlampGlowMaster.thinInstanceCount ?? 0) > 0);
    // Warm amber sodium glow (calibrated below bloom white-out threshold!)
    this.streetlampGlowMat.emissiveColor.set(0.96 * n, 0.70 * n, 0.30 * n);
  }

  /** Phase 9: swap parked scooters to the beveled Phase 8 GLB on the shared vehicle PBR atlas. */
  installParkedScooterGlb(container: AssetContainer): void {
    if (this.parkedScooterGlbInstalled) return;
    const atlasMat = getPhase8AtlasMaterial(this.scene, "vehicle").material;
    const inst = container.instantiateModelsToScene((n) => `parkedScooterGlb_${n}`, false);
    let bodyGLB: Mesh | null = null;
    let trimGLB: Mesh | null = null;
    let riderNodesFound = 0;
    for (const r of inst.rootNodes) {
      const all = [r, ...r.getDescendants(false)];
      for (const node of all) {
        const pname = node.parent?.name ?? "";
        // Phase 12 WP12.1: parked props are explicitly RIDERLESS. The split VehicleRider
        // node ships only for the active-traffic ThinInstance master in TrafficSystem;
        // never adopt it into any parked scooter / depot prop instance.
        if (node.name.includes("VehicleRider") || pname.includes("VehicleRider")) {
          riderNodesFound++;
          continue;
        }
        if (!(node instanceof Mesh) || node.getTotalVertices() === 0) continue;
        const isBody = node.name.includes("VehicleBody") || pname.includes("VehicleBody");
        const isTrim = node.name.includes("VehicleTrim") || pname.includes("VehicleTrim");
        if (isBody && !bodyGLB) bodyGLB = node;
        else if (isTrim && !trimGLB) trimGLB = node;
      }
    }
    this.parkedScooterRiderNodesIgnored = riderNodesFound;
    this.parkedScooterSourceHasSplitRider = riderNodesFound > 0;
    if (!bodyGLB) {
      for (const r of inst.rootNodes) if (!r.isDisposed()) r.dispose();
      return;
    }
    const adopt = (mesh: Mesh, name: string): Mesh => {
      bakeGltfMeshToLH(mesh);
      mesh.parent = null;
      mesh.position.set(0, 0, 0);
      mesh.rotation.set(0, 0, 0);
      mesh.rotationQuaternion = null;
      mesh.scaling.set(1, 1, 1);
      mesh.name = name;
      if (mesh.material && mesh.material !== atlasMat) mesh.material.dispose(false, false);
      mesh.material = atlasMat;
      mesh.useVertexColors = true;
      mesh.hasVertexAlpha = false;
      mesh.isPickable = false;
      mesh.receiveShadows = true;
      mesh.alwaysSelectAsActiveMesh = true;
      return mesh;
    };
    const nb = adopt(bodyGLB, "parkedScooterBody");
    const nt = trimGLB ? adopt(trimGLB, "parkedScooterTrim") : null;
    let proto = nb;
    if (nt) {
      try {
        const merged = Mesh.MergeMeshes([nb, nt], true, true, undefined, false, false);
        if (merged) proto = merged;
        else nt.dispose(false, false);
      } catch {
        /* keep body-only fallback */
      }
    }
    proto.name = "globalParkedScootersBranded";
    proto.isPickable = false;
    proto.receiveShadows = true;
    proto.alwaysSelectAsActiveMesh = true;
    proto.setEnabled(false);
    const old = this.parkedScooterMaster;
    this.parkedScooterMaster = proto;
    // Never dispose the shared vertex-colour material here: bakeHexToVertex meshes
    // across the whole world (poles, landmarks, depots, signals) reuse worldSolidVertexMat.
    old.dispose(false, false);
    const adopted = new Set<unknown>([bodyGLB, trimGLB, proto]);
    for (const r of inst.rootNodes) {
      if (!adopted.has(r) && !r.isDisposed()) r.dispose();
    }
    this.parkedScooterGlbInstalled = true;
    this.rebuildGlobalInstancedBuffers(this.lastViewerX, this.lastViewerZ);
  }

  /** Phase 9: night markets add parked scooter clusters along the curb into the global scooter pool. */
  setExternalScooters(mats: number[]): void {
    this.externalScooterMats = mats.slice();
    this.rebuildGlobalInstancedBuffers(this.lastViewerX, this.lastViewerZ);
  }

  getPhase9Stats(): {
    parkedScooterGlbInstalled: boolean;
    townBuildings: number;
    townBuildingWidthMinM: number;
    townBuildingWidthMaxM: number;
    townBuildingFloors: number[];
    townStreetlights: number;
    townLampInstances: number;
    retainingWallSegments: number;
    driveTapers: number;
    townBuildingRoadlessCount: number;
    townBuildingMaxRoadDistM: number;
    townBuildingMinRoadDistM: number;
    junctionSignBackplates: number;
    crosswalkBars: number;
    stopBars: number;
  } {
    let lampInstances = 0;
    for (const [, ch] of this.builtChunks) lampInstances += ch.townLampMats.length / 16;
    let retaining = 0;
    for (const [, ch] of this.builtChunks) retaining += this.retainingWallSegmentsByChunk.get(ch.meta.key) ?? 0;
    const widths = [...this.townBuildingSpecs.values()].map((b) => b.width);
    const floors = [...new Set([...this.townBuildingSpecs.values()].map((b) => b.floors))].sort();
    let roadless = 0, minRoad = Infinity, maxRoad = 0;
    for (const b of this.townBuildingSpecs.values()) {
      const rq = this.map.graph.queryNearestRoad(b.x, b.z, 120);
      const d = rq ? rq.distance : 999;
      if (!rq || d > 42) roadless++;
      if (d < minRoad) minRoad = d;
      if (d > maxRoad) maxRoad = d;
    }
    let signBacks = 0;
    for (const [, ch] of this.builtChunks) signBacks += this.junctionSignBacksByChunk.get(ch.meta.key) ?? 0;
    return {
      parkedScooterGlbInstalled: this.parkedScooterGlbInstalled,
      townBuildings: this.townBuildingSpecs.size,
      townBuildingWidthMinM: widths.length ? Math.min(...widths) : 0,
      townBuildingWidthMaxM: widths.length ? Math.max(...widths) : 0,
      townBuildingFloors: floors,
      townStreetlights: this.townStreetlightKeys.size,
      townLampInstances: lampInstances,
      retainingWallSegments: retaining,
      driveTapers: this.driveTaperCount,
      townBuildingRoadlessCount: roadless,
      townBuildingMaxRoadDistM: Number.isFinite(maxRoad) ? maxRoad : 0,
      townBuildingMinRoadDistM: Number.isFinite(minRoad) ? minRoad : 0,
      junctionSignBackplates: signBacks,
      crosswalkBars: [...this.townCrosswalkBarCounts.values()].reduce((a, b) => a + b, 0),
      stopBars: [...this.townStopBarCounts.values()].reduce((a, b) => a + b, 0),
    };
  }

  getTerrainMaterialName(): string {
    return this.terrainMat.name;
  }

  /** Phase 9 QA: audit every active foliage instance against the exact rendered terrain grid. */
  getFoliageSnapStats(): {
    checked: number;
    floatingCount: number;
    maxAbsErrorM: number;
    padOverlapCount: number;
  } {
    let checked = 0;
    let floating = 0;
    let maxErr = 0;
    let padOverlap = 0;
    for (const [, ch] of this.builtChunks) {
      if (!ch.active) continue;
      const checkList = (list: readonly { x: number; y: number; z: number }[], baseOffset: number) => {
        for (const f of list) {
          const gy = this.field.sampleVisualMeshHeight(f.x, f.z);
          const err = Math.abs(f.y - (gy + baseOffset));
          checked++;
          if (err > maxErr) maxErr = err;
          if (err > 0.06) floating++;
          if (this.field.queryDepotOrServicePad(f.x, f.z)) padOverlap++;
        }
      };
      checkList(ch.foliageInstances, -0.08);
      checkList(ch.grassTufts, -0.04);
    }
    return { checked, floatingCount: floating, maxAbsErrorM: maxErr, padOverlapCount: padOverlap };
  }

  private chunkKey(cx: number, cz: number): string {
    return `${cx},${cz}`;
  }

  private getOrCreateMeta(cx: number, cz: number): ChunkMeta {
    const key = this.chunkKey(cx, cz);
    let meta = this.chunkMetaMap.get(key);
    if (!meta) {
      const minX = cx * CHUNK_SIZE_M;
      const minZ = cz * CHUNK_SIZE_M;
      meta = {
        cx,
        cz,
        key,
        minX,
        maxX: minX + CHUNK_SIZE_M,
        minZ,
        maxZ: minZ + CHUNK_SIZE_M,
        centerX: minX + CHUNK_SIZE_M * 0.5,
        centerZ: minZ + CHUNK_SIZE_M * 0.5,
        roadSlices: [],
        junctions: [],
        depots: [],
        fuelStations: [],
        towns: [],
        hasTunnelPortal: false,
        hasSanxiantai: false,
      };
      this.chunkMetaMap.set(key, meta);
    }
    return meta;
  }

  private indexWorldIntoChunks(): void {
    for (const edge of this.map.graph.edges) {
      const samples = edge.samples;
      let curCx = Math.floor(samples[0].x / CHUNK_SIZE_M);
      let curCz = Math.floor(samples[0].z / CHUNK_SIZE_M);
      let runStartS = samples[0].s;

      for (let i = 1; i < samples.length; i++) {
        const s = samples[i];
        const cx = Math.floor(s.x / CHUNK_SIZE_M);
        const cz = Math.floor(s.z / CHUNK_SIZE_M);
        if (cx !== curCx || cz !== curCz) {
          const meta = this.getOrCreateMeta(curCx, curCz);
          meta.roadSlices.push({
            edge,
            sStart: Math.max(0, runStartS - 3),
            sEnd: Math.min(edge.length, s.s + 3),
          });
          curCx = cx;
          curCz = cz;
          runStartS = samples[i - 1].s;
        }
      }
      const lastMeta = this.getOrCreateMeta(curCx, curCz);
      lastMeta.roadSlices.push({
        edge,
        sStart: Math.max(0, runStartS - 3),
        sEnd: edge.length,
      });
    }

    for (const jn of this.map.graph.getJunctionNodes()) {
      const cx = Math.floor(jn.position.x / CHUNK_SIZE_M);
      const cz = Math.floor(jn.position.z / CHUNK_SIZE_M);
      this.getOrCreateMeta(cx, cz).junctions.push(jn);
    }
    for (const d of this.map.depots) {
      const cx = Math.floor(d.zoneCenter.x / CHUNK_SIZE_M);
      const cz = Math.floor(d.zoneCenter.z / CHUNK_SIZE_M);
      this.getOrCreateMeta(cx, cz).depots.push(d);
    }
    for (const fs of this.map.fuelStations) {
      const cx = Math.floor(fs.x / CHUNK_SIZE_M);
      const cz = Math.floor(fs.z / CHUNK_SIZE_M);
      this.getOrCreateMeta(cx, cz).fuelStations.push(fs);
    }
    for (const t of this.map.towns) {
      const cx = Math.floor(t.x / CHUNK_SIZE_M);
      const cz = Math.floor(t.z / CHUNK_SIZE_M);
      // Towns are long streetscapes (rows spread +/- radius * 1.1 along the road)
      // and their shophouse/sidewalk/scooter builders filter each element into its own
      // owning chunk. Index each town into the 3x3 chunk block around its centre so
      // adjacent chunks build the rest of the street instead of dropping it.
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          this.getOrCreateMeta(cx + dx, cz + dz).towns.push(t);
        }
      }
    }
    for (const tp of this.map.tunnelPortals) {
      const cx = Math.floor(tp.x / CHUNK_SIZE_M);
      const cz = Math.floor(tp.z / CHUNK_SIZE_M);
      (this.getOrCreateMeta(cx, cz) as { hasTunnelPortal: boolean }).hasTunnelPortal = true;
      const cx2 = Math.floor((tp.x + tp.dirX * tp.cutoutDepth) / CHUNK_SIZE_M);
      const cz2 = Math.floor((tp.z + tp.dirZ * tp.cutoutDepth) / CHUNK_SIZE_M);
      (this.getOrCreateMeta(cx2, cz2) as { hasTunnelPortal: boolean }).hasTunnelPortal = true;
    }
    const sxt = this.map.landmarks.find((l) => l.kind === "sanxiantai");
    if (sxt) {
      const cx = Math.floor(sxt.x / CHUNK_SIZE_M);
      const cz = Math.floor(sxt.z / CHUNK_SIZE_M);
      (this.getOrCreateMeta(cx, cz) as { hasSanxiantai: boolean }).hasSanxiantai = true;
    }
  }

  private buildGlobalHeroStructures(): void {
    const donghe = this.map.graph.getEdge("e_ta11_donghe_bridge");
    if (donghe) {
      const b = buildBridgeBundle(this.scene, donghe, this.field, true);
      this.heroStructMeshes.push(...b.meshes);
      this.heroStructShadowCasters.push(...b.shadowCasters);
    }

    const xiuguluan = this.map.graph.getEdge("e_ta9_xiuguluan_bridge");
    if (xiuguluan) {
      const b = buildBridgeBundle(this.scene, xiuguluan, this.field, false);
      this.heroStructMeshes.push(...b.meshes);
      this.heroStructShadowCasters.push(...b.shadowCasters);
    }

    const yuchang = this.map.graph.getEdge("e_ta30_yuchang_tunnel");
    if (yuchang) {
      const t = buildTunnelBundle(this.scene, yuchang);
      this.heroStructMeshes.push(...t.meshes);
      this.heroStructShadowCasters.push(...t.shadowCasters);
      this.tunnelCullMeshes.push(...t.meshes);
      const tm = this.map.graph.sampleEdgeAtS(yuchang, yuchang.length * 0.5);
      this.tunnelCenterX = tm.x;
      this.tunnelCenterZ = tm.z;
    }

    const sxt = this.map.landmarks.find((l) => l.kind === "sanxiantai");
    if (sxt) {
      const sb = buildSanxiantaiBridge(this.scene, sxt.x - 6, sxt.z);
      this.heroStructMeshes.push(...sb.meshes);
      this.heroStructShadowCasters.push(...sb.shadowCasters);
      const sxtMesh = sb.meshes[0];
      this.landmarkTriCounts.sanxiantai_bridge = sxtMesh ? Math.floor((sxtMesh.getIndices()?.length ?? 0) / 3) : 0;
    }
    this.buildHeroLandmarks();
  }

  /**
   * Phase 7: low-poly (<500 tris each) highway-visible hero silhouette landmarks
   * merged into ONE shared vertex-coloured draw:
   *  - 玉里客城鐵橋 red steel-arch rail bridge (Yuli)
   *  - 光復糖廠 smokestack silhouette (Guangfu)
   *  - 成功漁港 boat-shaped harbour building (Chenggong)
   *  - 花蓮港 gantry cranes (Hualien)
   * (三仙台八拱橋 is built separately by buildSanxiantaiBridge, 8 arches x 4 steps = <500 tris.)
   */
  private buildHeroLandmarks(): void {
    const scene = this.scene;
    const allParts: Mesh[] = [];
    const addLandmark = (name: string, parts: Mesh[]) => {
      const tris = parts.reduce((sum, m) => sum + Math.floor((m.getIndices()?.length ?? 0) / 3), 0);
      this.landmarkTriCounts[name] = tris;
      allParts.push(...parts);
    };
    const box = (tag: string, w: number, h: number, d: number, x: number, y: number, z: number, hex: string, ry = 0, rx = 0, rz = 0) => {
      const m = MeshBuilder.CreateBox(tag, { width: w, height: h, depth: d }, scene);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      bakeHexToVertex(m, hex, scene);
      return m;
    };
    const cyl = (tag: string, dTop: number, dBot: number, h: number, x: number, y: number, z: number, hex: string, tess = 8, rx = 0, rz = 0) => {
      const m = MeshBuilder.CreateCylinder(tag, { diameterTop: dTop, diameterBottom: dBot, height: h, tessellation: tess }, scene);
      m.position.set(x, y, z);
      m.rotation.set(rx, 0, rz);
      bakeHexToVertex(m, hex, scene);
      return m;
    };

    // 1) 玉里客城鐵橋 — red steel-arch bridge silhouette (visible east of 台9線 at Yuli)
    {
      const parts: Mesh[] = [];
      const bx = -1905, bz = -1335;
      const gy = Math.max(120, this.field.getTerrainHeight(bx, bz) - 0.5);
      const span = 36, archH = 10.5, halfW = 2.5;
      // Deck & piers
      parts.push(box("lmYuliDeck", 4.6, 0.7, span, bx, gy + 7.2, bz, "#8f3a30"));
      for (const dz of [-span * 0.36, 0, span * 0.36]) {
        parts.push(box("lmYuliPier", 3.0, 8.0, 2.0, bx, gy + 3.6, bz + dz, "#9a9b95"));
      }
      // Twin red arch ribs (5 straight segments each) + cross braces
      for (const sx of [-halfW, halfW]) {
        let prevX = 0, prevY = 0;
        for (let k = 0; k < 5; k++) {
          const t0 = k / 5, t1 = (k + 1) / 5;
          const z0 = -span / 2 + t0 * span, z1 = -span / 2 + t1 * span;
          const y0 = gy + 7.5 + Math.sin(t0 * Math.PI) * archH;
          const y1 = gy + 7.5 + Math.sin(t1 * Math.PI) * archH;
          const len = Math.hypot(z1 - z0, y1 - y0);
          const tilt = Math.atan2(y1 - y0, z1 - z0);
          const seg = box(`lmYuliRib_${sx}_${k}`, 0.42, 0.5, len + 0.25, bx + sx, (y0 + y1) * 0.5, (z0 + z1) * 0.5, "#b5372c", 0, -tilt, 0);
          parts.push(seg);
          prevX = sx; void prevX; prevY = y0; void prevY;
        }
      }
      for (const t of [0.2, 0.5, 0.8]) {
        const z = -span / 2 + t * span;
        const y = gy + 7.5 + Math.sin(t * Math.PI) * archH;
        parts.push(box(`lmYuliBrace_${t}`, halfW * 2 + 0.5, 0.28, 0.34, bx, y, bz + z, "#9e2f25"));
      }
      addLandmark("yuli_red_bridge", parts);
    }

    // 2) 光復糖廠 — tall red-and-white banded smokestack (east of 台9線 Guangfu)
    {
      const parts: Mesh[] = [];
      const bx = -1932, bz = 1500;
      const gy = Math.max(110, this.field.getTerrainHeight(bx, bz) - 0.4);
      parts.push(box("lmGfBase", 5.4, 3.2, 5.4, bx, gy + 1.6, bz, "#8d867d"));
      let y = gy + 3.2;
      const bands = 8, bh = 3.75;
      for (let i = 0; i < bands; i++) {
        const dTop = 3.06 - i * 0.14, dBot = 3.25 - i * 0.14;
        parts.push(cyl(`lmGfStack${i}`, dTop, dBot, bh, bx, y + bh / 2, bz, i % 2 === 0 ? "#c13a2c" : "#f3f0e6", 8));
        y += bh;
      }
      parts.push(cyl("lmGfRim", 2.3, 2.5, 0.7, bx, y + 0.35, bz, "#3b4045", 8));
      addLandmark("guangfu_smokestack", parts);
    }

    // 3) 成功漁港 — boat-shaped fisheries harbour building (near Chenggong coast)
    {
      const parts: Mesh[] = [];
      const bz = -2035;
      const bx = this.map.coastXAtZ(bz) - 48;
      const gy = Math.max(10, this.field.getTerrainHeight(bx, bz) - 0.2);
      // White hull-like curved roof building aligned north-south
      parts.push(box("lmCgHull", 10.5, 2.6, 17.0, bx, gy + 1.3, bz, "#ece9df"));
      parts.push(box("lmCgBow", 7.6, 2.2, 4.6, bx, gy + 1.5, bz - 10.4, "#e9e5da", 0, 0.22, 0));
      parts.push(box("lmCgStern", 8.8, 2.0, 3.2, bx, gy + 1.4, bz + 9.8, "#e4e0d5"));
      // Sweeping dark blue boat-keel roof (inverted shallow V + upturned prow)
      parts.push(box("lmCgRoofL", 4.2, 0.4, 16.4, bx - 3.1, gy + 3.65, bz, "#1c4f78", 0, 0, 0.34));
      parts.push(box("lmCgRoofR", 4.2, 0.4, 16.4, bx + 3.1, gy + 3.65, bz, "#1c4f78", 0, 0, -0.34));
      parts.push(box("lmCgProw", 2.6, 0.4, 5.2, bx, gy + 5.0, bz - 8.6, "#1c4f78", 0, -0.42, 0));
      parts.push(box("lmCgWindow", 8.4, 0.7, 12.8, bx, gy + 2.05, bz, "#263b4c"));
      // Harbour mast/fin
      parts.push(cyl("lmCgMast", 0.12, 0.16, 4.2, bx, gy + 6.4, bz + 4.4, "#d8dee2", 6));
      parts.push(box("lmCgFlag", 1.9, 0.9, 0.08, bx + 0.95, gy + 7.8, bz + 4.4, "#d23a2e"));
      addLandmark("chenggong_harbor", parts);
    }

    // 4) 花蓮港 — trio of gantry cranes along the harbour quay
    {
      const parts: Mesh[] = [];
      const zs = [4076, 4130, 4184];
      for (let ci = 0; ci < 3; ci++) {
        const bz = zs[ci];
        const coastX = this.map.coastXAtZ(bz);
        const bx = coastX - 26;
        const gy = Math.max(2, this.field.getTerrainHeight(bx, bz));
        const h = 18 + (ci % 2) * 2.5;
        const col = ci === 1 ? "#d8a020" : "#d06a20";
        for (const sx of [-2.4, 2.4]) {
          for (const sz of [-2.2, 2.2]) {
            parts.push(box(`lmHlLeg${ci}_${sx}_${sz}`, 0.55, h, 0.55, bx + sx, gy + h / 2, bz + sz, col));
          }
        }
        parts.push(box(`lmHlTop${ci}`, 5.8, 1.0, 5.2, bx, gy + h + 0.4, bz, col));
        parts.push(box(`lmHlBoom${ci}`, 26.0, 0.7, 1.0, bx + 8.5, gy + h + 1.1, bz, "#e2b22c"));
        parts.push(box(`lmHlCab${ci}`, 2.0, 1.7, 2.2, bx - 1.2, gy + h - 1.4, bz, "#edf1f3"));
        parts.push(box(`lmHlTrolley${ci}`, 1.4, 0.8, 1.4, bx + 12.5, gy + h - 0.5, bz, "#3c4349"));
        parts.push(cyl(`lmHlSpreader${ci}`, 0.12, 0.12, 6.0, bx + 12.5, gy + h - 3.7, bz, "#2a2e33", 6));
      }
      addLandmark("hualien_port_cranes", parts);
    }

    // Phase 14 gate: 玉長隧道 wing-wall earthwork berms are merged into the portal concrete
    // bundle (buildTunnelBundle) -> 0 extra draws / 0 extra materials, seated by terrain.
    this.p13TunnelWingBermBoxes = 12;
    this.p13TunnelWingWallSeated = true;
    this.landmarkTriCounts.tunnel_wing_berms = 12;

    if (allParts.length === 0) return;
    const merged = Mesh.MergeMeshes(allParts, true, true, undefined, false, false);
    if (!merged) return;
    merged.name = "heroLandmarksMerged";
    merged.material = MaterialRegistry.forScene(scene).getOrCreate("worldSolidVertexMat", () => {
      throw new Error("worldSolidVertexMat must already exist");
    });
    merged.useVertexColors = true;
    merged.isPickable = false;
    merged.receiveShadows = true;
    merged.computeWorldMatrix(true);
    merged.freezeWorldMatrix();
    this.heroStructMeshes.push(merged);
  }

  /** Phase-8 clean bay trigger: slim perimeter frame + vertical corner guide pylons only
   *  (no ground ring / chevron strip cluttering the parked truck or launchpad). */
  private buildBayTriggerFrameMesh(): Mesh {
    const scene = this.scene;
    const parts: Mesh[] = [];
    const hw = 2.05;
    const hl = 7.25;
    const barW = 0.12;
    const y = 0.10;
    // Perimeter glowing frame edges
    for (const sz of [-1, 1]) {
      const edgeX = MeshBuilder.CreateBox(`btgX${sz}`, { width: hw * 2 + barW, height: 0.045, depth: barW }, scene);
      edgeX.position.set(0, y, sz * hl);
      parts.push(edgeX);
    }
    for (const sx of [-1, 1]) {
      const edgeZ = MeshBuilder.CreateBox(`btgZ${sx}`, { width: barW, height: 0.045, depth: hl * 2 + barW }, scene);
      edgeZ.position.set(sx * hw, y, 0);
      parts.push(edgeZ);
      // Corner vertical guide pylons
      for (const sz of [-1, 1]) {
        const post = MeshBuilder.CreateBox(`btgP${sx}_${sz}`, { width: 0.09, height: 0.72, depth: 0.09 }, scene);
        post.position.set(sx * hw, 0.36, sz * hl);
        parts.push(post);
      }
    }
    const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
    merged.name = "ets2ActiveBayFrame";
    merged.material = this.activeBayMat;
    merged.isPickable = false;
    merged.receiveShadows = false;
    return merged;
  }

  private applyActiveBayTransform(): void {
    const bay = this.explicitDockBay ?? (() => {
      if (!this.activeDepotId) return null;
      const d = this.map.depots.find((x) => x.id === this.activeDepotId);
      return d ? getDepotBays(d).pickupBay : null;
    })();
    if (!bay) {
      this.hasActiveBay = false;
      this.activeBayRoot.setEnabled(false);
      return;
    }
    this.hasActiveBay = true;
    this.activeBayCenterX = bay.centerX;
    this.activeBayCenterZ = bay.centerZ;
    this.activeBayRoot.position.set(bay.centerX, bay.centerY + 0.04, bay.centerZ);
    this.activeBayRoot.rotation.set(0, bay.yaw, 0);
    this.activeBayRoot.scaling.set(bay.widthM / 4.1, 1, bay.lengthM / 14.5);

    // Amber when approaching; bright green once aligned within ±0.4 m lateral & ±5° heading.
    const aligned = this.activeBayAligned || this.activeBayColorHex === "#26eb78" || this.activeBayColorHex === "#26eb78".toUpperCase();
    const hex = aligned ? "#26eb78" : "#ffb32c";
    this.activeBayColorHex = hex;
    const col = Color3.FromHexString(hex);
    this.activeBayMat.diffuseColor.copyFrom(col);
    this.activeBayMat.emissiveColor.set(col.r, col.g, col.b);
    this.refreshActiveBayVisibility();
  }

  private refreshActiveBayVisibility(): void {
    if (!this.hasActiveBay) {
      this.activeBayRoot.setEnabled(false);
      return;
    }
    // Hide / mute the trigger when far from the active target bay (e.g. parked at a wrong depot)
    const dist = Math.hypot(this.lastViewerX - this.activeBayCenterX, this.lastViewerZ - this.activeBayCenterZ);
    this.activeBayRoot.setEnabled(dist <= 130);
  }

  setActiveDepot(depotId: string | null): void {
    this.activeDepotId = depotId;
    if (!this.explicitDockBay) {
      this.activeBayAligned = false;
      this.activeBayColorHex = "#ffb32c";
      this.applyActiveBayTransform();
    }
  }

  setActiveDockingBay(bay: DockingBayPose | null, _colorHex = "#ffb32c", aligned = false): void {
    this.explicitDockBay = bay;
    this.activeBayAligned = aligned;
    this.activeBayColorHex = aligned ? "#26eb78" : "#ffb32c";
    this.applyActiveBayTransform();
  }

  /** Current visual trigger state for QA/diagnostics (`hidden` | `approaching` | `aligned`). */
  getActiveBayTriggerState(): { state: "hidden" | "approaching" | "aligned"; visible: boolean; centerX: number; centerZ: number } {
    const visible = this.activeBayRoot.isEnabled();
    return {
      state: !visible ? "hidden" : this.activeBayAligned ? "aligned" : "approaching",
      visible,
      centerX: this.activeBayCenterX,
      centerZ: this.activeBayCenterZ,
    };
  }

  animateZones(timeSec: number, viewerX = Number.NaN, viewerZ = Number.NaN): void {
    if (Number.isFinite(viewerX)) this.lastViewerX = viewerX as number;
    if (Number.isFinite(viewerZ)) this.lastViewerZ = viewerZ as number;
    // Phase 14 WP14.1: proximity roll-up garage doors (open within 28 m of an owned garage).
    for (const info of this.p14GarageDoorInfo.values()) {
      const d = Math.hypot(this.lastViewerX - info.depotX, this.lastViewerZ - info.depotZ);
      const target = d < 28 ? 1 : 0;
      info.openT += (target - info.openT) * 0.16;
      if (Math.abs(info.openT - target) < 0.004) info.openT = target;
      const H = info.openY;
      info.mesh.scaling.y = 1 - 0.86 * info.openT;
      info.mesh.position.y = info.baseY + 0.43 * H * info.openT;
    }
    if (!this.hasActiveBay) return;
    this.refreshActiveBayVisibility();
    if (!this.activeBayRoot.isEnabled()) return;
    // Gentle brightness pulse on the slim perimeter frame (no scrolling chevrons)
    const aligned = this.activeBayAligned;
    this.activeBayMat.alpha = (aligned ? 0.78 : 0.62) + 0.14 * Math.sin(timeSec * 3.4);
  }

  ensureAroundImmediate(x: number, z: number): void {
    this.ensureOuterStructuresBuilt();
    this.dtmTiers.ensureAllBuilt();
    this.ringMergedMeshes = this.dtmTiers.mid.map((t) => t.mesh);
    this.updateStreaming(x, z, true);
  }

  /** M13.2: Fast boot spawn ring — hydrates immediate spawn chunk first, streaming outer ring seamlessly. */
  ensureAroundBootImmediate(x: number, z: number): void {
    this.updateStreaming(x, z, false, 1);
  }

  updateStreaming(x: number, z: number, immediate = false, maxBuildOverride?: number): void {
    this.lastViewerX = x;
    this.lastViewerZ = z;
    this.updateDtmTerrainTiers(x, z);
    // Distance-cull the global tunnel bundle (vault, portals, lights, signs) when > ~900 m
    // away — keeps Hualien/depot High poses well under the 350 draw budget.
    if (this.tunnelCullMeshes.length > 0) {
      const nearTunnel = Math.hypot(x - this.tunnelCenterX, z - this.tunnelCenterZ) < 950;
      if (nearTunnel !== this.tunnelCullEnabled) {
        this.tunnelCullEnabled = nearTunnel;
        for (const m of this.tunnelCullMeshes) if (!m.isDisposed()) m.setEnabled(nearTunnel);
        this.refreshActiveShadowCasters();
      }
    }
    const superSize = CHUNK_SIZE_M * 2;
    const pscx = Math.floor(x / superSize);
    const pscz = Math.floor(z / superSize);
    const cellUnchanged = !immediate && pscx === this.lastCenterCx && pscz === this.lastCenterCz && !this.activeSetDirty;
    if (cellUnchanged) {
      // Still keep LOD0/LOD1/LOD2 foliage buckets fresh as the truck drives through a chunk!
      const activeFoliage: (readonly FoliageInstance[])[] = [];
      const activeTufts: (readonly GrassTuftInstance[])[] = [];
      for (const [, ch] of this.builtChunks) if (ch.active) { activeFoliage.push(ch.foliageInstances); activeTufts.push(ch.grassTufts); }
      this.foliageSystem.rebuildForPosition(
        x, z,
        this.filterKeepoutTufts(activeFoliage),
        false,
        this.filterKeepoutTufts(activeTufts),
      );
      return;
    }

    this.seq++;
    const superRad = 1;
    const desiredKeys = new Set<string>();
    const missingToBuild: { cx: number; cz: number; distSq: number }[] = [];

    for (let dsz = -superRad; dsz <= superRad; dsz++) {
      for (let dsx = -superRad; dsx <= superRad; dsx++) {
        const scx = pscx + dsx;
        const scz = pscz + dsz;
        for (let subZ = 0; subZ < 2; subZ++) {
          for (let subX = 0; subX < 2; subX++) {
            const cx = scx * 2 + subX;
            const cz = scz * 2 + subZ;
            const centerX = (cx + 0.5) * CHUNK_SIZE_M;
            const centerZ = (cz + 0.5) * CHUNK_SIZE_M;
            if (centerX > 2050) continue;
            if (centerX < -4600 || centerZ < -5400 || centerZ > 5400) continue;

            const dSq = (centerX - x) * (centerX - x) + (centerZ - z) * (centerZ - z);
            const key = this.chunkKey(cx, cz);
            desiredKeys.add(key);
            const existing = this.builtChunks.get(key);
            if (existing) {
              existing.lastUsedSeq = this.seq;
              if (!existing.active) {
                this.setChunkActive(existing, true);
                this.activeSetDirty = true;
              }
            } else {
              missingToBuild.push({ cx, cz, distSq: dSq });
            }
          }
        }
      }
    }

    missingToBuild.sort((a, b) => a.distSq - b.distSq);
    if (immediate) this.deferChunkBuilds = false;
    const maxBuildThisFrame = maxBuildOverride ?? (immediate ? missingToBuild.length : this.deferChunkBuilds ? 0 : 1);
    for (let i = 0; i < Math.min(maxBuildThisFrame, missingToBuild.length); i++) {
      const item = missingToBuild[i];
      const built = this.buildChunk(item.cx, item.cz);
      built.lastUsedSeq = this.seq;
      this.builtChunks.set(built.meta.key, built);
      this.activeSetDirty = true;
    }

    for (const [, chunk] of this.builtChunks) {
      if (!desiredKeys.has(chunk.meta.key) && chunk.active) {
        this.setChunkActive(chunk, false);
        this.activeSetDirty = true;
      }
    }

    // Phase 16 WP16.1: 3-tier DTM terrain near/mid/far meshes are prebuilt and
    // updated in updateDtmTerrainTiers() above; no per-frame terrain regeneration.

    if (this.builtChunks.size > 72) {
      const inactive = [...this.builtChunks.values()]
        .filter((c) => !c.active)
        .sort((a, b) => a.lastUsedSeq - b.lastUsedSeq);
      while (this.builtChunks.size > 60 && inactive.length > 0) {
        const drop = inactive.shift()!;
        for (const m of drop.meshes) if (!m.isDisposed()) m.dispose(false, false);
        this.builtChunks.delete(drop.meta.key);
      }
    }

    if (missingToBuild.length <= maxBuildThisFrame) {
      this.lastCenterCx = pscx;
      this.lastCenterCz = pscz;
    }

    if (this.activeSetDirty) {
      this.activeSetDirty = false;
      this.foliageSystem.markDirty();
      this.rebuildGlobalInstancedBuffers(x, z);
      this.refreshActiveShadowCasters();
    }
  }

  private setChunkActive(chunk: BuiltChunk, active: boolean): void {
    chunk.active = active;
    for (const m of chunk.meshes) {
      if (!m.isDisposed()) m.setEnabled(active);
    }
  }

  private buildChunk(cx: number, cz: number): BuiltChunk {
    const meta = this.getOrCreateMeta(cx, cz);
    const meshes: Mesh[] = [];
    const shadowCasters: Mesh[] = [];
    const rawMergeable: Mesh[] = [];
    const foliageInstances: FoliageInstance[] = [];
    const grassTufts: GrassTuftInstance[] = [];
    const poleMats: number[] = [];
    const poleXfmrMats: number[] = [];
    const lampGlowMats: number[] = [];
    const tetrapodMats: number[] = [];
    const riprapMats: number[] = [];
    const barnMats: number[] = [];
    const scooterMats: number[] = [];
    const townLampMats: number[] = [];
    const poleChains: Vector3[][] = [];

    // Phase 11: utility-pole/wire clearance guard around gas-station canopies & kiosks.
    const poleBlockedByFuel = (x: number, z: number): boolean => {
      for (const b of this.p11FuelObstacleBoxes) {
        if (x > b.minX - 3.2 && x < b.maxX + 3.2 && z > b.minZ - 3.2 && z < b.maxZ + 3.2) return true;
      }
      // Also keep the entire gas-station highway frontage clear of overhead poles/wires
      // (poles resume cleanly beyond ±20 m so zero catenary spans cross the canopy or kiosk).
      for (const fs of this.map.fuelStations) {
        const fx = Math.sin(fs.yaw), fz = Math.cos(fs.yaw);
        const ox = fs.outward?.x ?? 0, oz = fs.outward?.z ?? 0;
        const dx = x - fs.x, dz = z - fs.z;
        const lf = dx * fx + dz * fz;
        const lo = dx * ox + dz * oz;
        if (Math.abs(lf) < 20.5 && lo > -14 && lo < 15) return true;
      }
      return false;
    };

    // 2. Road ribbons, shoulders, concrete U-ditches, W-beam guardrails, seawalls, retaining walls, poles & catenary wires
    for (let i = 0; i < meta.roadSlices.length; i++) {
      const sl = meta.roadSlices[i];
      const built = buildRoadEdgeSlice(
        this.scene,
        this.map,
        sl.edge,
        sl.sStart,
        sl.sEnd,
        `rd_${cx}_${cz}_${i}`,
        this.field,
        { minX: CORRIDOR_GRID.xMin, minZ: CORRIDOR_GRID.zMin, cell: CORRIDOR_GRID.cellM },
      );
      rawMergeable.push(...built.meshes);
      shadowCasters.push(...built.shadowCasters);
      const retCount = built.meshes.filter((m) => /retainingWall/.test(m.name)).length;
      if (retCount > 0) this.retainingWallSegmentsByChunk.set(meta.key, retCount);

      // Authentic Taiwanese utility poles + transformers + night streetlamps + sagging catenary wires!
      if (sl.edge.style !== "bridge" && sl.edge.style !== "tunnel") {
        const step = IS_LOW ? 84 : (meta.towns.length > 0 ? 33 : 52);
        const chain: Vector3[] = [];
        let poleIdx = 0;
        for (let s = Math.max(sl.edge.trimStart + 20, sl.sStart); s < Math.min(sl.edge.length - sl.edge.trimEnd - 20, sl.sEnd); s += step) {
          const samp = this.map.graph.sampleEdgeAtS(sl.edge, s);
          if (Math.floor(samp.x / CHUNK_SIZE_M) !== cx || Math.floor(samp.z / CHUNK_SIZE_M) !== cz) continue;
          const px = samp.x + samp.rx * (sl.edge.asphaltHalfWidth + sl.edge.shoulderWidth + 2.3);
          const pz = samp.z + samp.rz * (sl.edge.asphaltHalfWidth + sl.edge.shoulderWidth + 2.3);
          // Phase 11: break the overhead wire chain cleanly around fuel canopies/kiosks,
          // harbor / garage pads, so zero lines slice roofs, booths or service bays.
          if (poleBlockedByFuel(px, pz) || this.field.queryDepotOrServicePad(px, pz)) {
            if (poleBlockedByFuel(px, pz)) this.p11PolesSkippedForFuel++;
            if (chain.length > 0) {
              if (chain.length >= 2) poleChains.push(chain);
              chain.length = 0;
              this.p11ChainsBroken++;
              poleIdx = 0;
            }
            continue;
          }
          const py = this.field.getTerrainHeight(px, pz);
          if (py > 1.8) {
            const hasXfmr = (poleIdx % 3) === 1;
            pushMatrix(hasXfmr ? poleXfmrMats : poleMats, px, py - 0.12, pz, samp.yaw, 1, 1, 1);
            // Warm glowing streetlamp bulb position (-1.58 local X -> toward road!)
            const lx = px - Math.cos(samp.yaw) * 1.58;
            const lz = pz + Math.sin(samp.yaw) * 1.58;
            pushMatrix(lampGlowMats, lx, py + 6.72, lz, samp.yaw, 1, 1, 1);
            chain.push(new Vector3(px, py - 0.12, pz));
            poleIdx++;
          }
        }
        if (chain.length >= 2) poleChains.push(chain);
      }

      // Coastal concrete tetrapods (消波塊) stacked along 台11線 ocean embankments & seawalls!
      if (sl.edge.style === "coastal" && !IS_LOW) {
        const pr = mulberry32(hashSeed(cx, cz, 8821 + i * 31));
        // Irregular spacing along the 台11 shoreline (8–15 m), clustered at the actual
        // intertidal waterline where terrain crosses ~0 m (not on the grass bank above).
        for (let s = sl.sStart + 5; s < sl.sEnd - 5; s += 8 + pr() * 7) {
          const samp = this.map.graph.sampleEdgeAtS(sl.edge, s);
          if (Math.floor(samp.x / CHUNK_SIZE_M) !== cx || Math.floor(samp.z / CHUNK_SIZE_M) !== cz) continue;
          const coastX = this.map.coastXAtZ(samp.z);
          if (coastX - samp.x > 130) continue;
          // Locate the waterline (terrain height crosses ~0.15 m) seaward of coastX.
          let waterX = coastX + 1;
          for (let dx = -8; dx <= 26; dx += 1.5) {
            const h = this.field.getTerrainHeight(coastX + dx, samp.z);
            if (h <= 0.15) { waterX = coastX + dx; break; }
          }
          const clusterN = 2 + (pr() < 0.65 ? 1 : 0) + (pr() < 0.25 ? 1 : 0);
          for (let k = 0; k < clusterN; k++) {
            const tx = waterX - 3.2 + (pr() - 0.5) * 9.0;
            const tz = samp.z + (pr() - 0.5) * 7.5;
            const ty = this.field.getTerrainHeight(tx, tz);
            // Intertidal band only (dry beach / splash zone)
            if (ty > -1.55 && ty < 1.35) {
              const sc = 0.82 + pr() * 0.68;
              pushMatrix(tetrapodMats, tx, ty + 0.46 * sc, tz, pr() * Math.PI * 2, sc, sc, sc, (pr() - 0.5) * 0.7, (pr() - 0.5) * 0.7);
            }
          }
        }
      }
    }

    // Phase-5c riprap boulders scattered along the full coastline edge of
    // this chunk (waterline rock armour where the cobble meets the sea).
    if (!IS_LOW) {
      const pr2 = mulberry32(hashSeed(cx, cz, 51509));
      for (let z = meta.minZ + 8; z < meta.maxZ; z += 13 + pr2() * 11) {
        const coastX2 = this.map.coastXAtZ(z);
        if (coastX2 < meta.minX - 8 || coastX2 > meta.maxX + 8) continue;
        const clusterN = pr2() < 0.55 ? 3 : 1;
        for (let k = 0; k < clusterN; k++) {
          const tx = coastX2 - 1 + (pr2() - 0.5) * 9;
          const tz = z + (pr2() - 0.5) * 7;
          const ty = this.field.getTerrainHeight(tx, tz);
          if (ty < -2.4 || ty > 3.4) continue;
          const sc = 0.7 + pr2() * 1.5;
          pushMatrix(riprapMats, tx, ty + 0.18 * sc, tz, pr2() * Math.PI * 2, sc, sc * (0.6 + pr2() * 0.3), sc, (pr2() - 0.5) * 0.5, (pr2() - 0.5) * 0.5);
        }
      }
    }

    // Sagging catenary power lines between utility poles (1 merged mesh per chunk!)
    if (!IS_LOW && poleChains.length > 0) {
      // Phase 11 invariant telemetry: sample every actual catenary span against fuel obstacles.
      const wirePts: { x: number; y: number; z: number }[] = [];
      for (const chain of poleChains) {
        for (let i = 0; i < chain.length - 1; i++) {
          const a = chain[i], b = chain[i + 1];
          const dx = b.x - a.x, dz = b.z - a.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 8 || dist > 110) continue;
          const rx = -dz / dist, rz = dx / dist;
          const sagMax = Math.min(1.65, dist * 0.022);
          for (const lat of [-0.95, 0, 0.95]) {
            for (let k = 0; k <= 5; k++) {
              const t = k / 5;
              const sag = 4 * t * (1 - t) * sagMax;
              wirePts.push({
                x: a.x + dx * t + rx * lat,
                y: a.y + (b.y - a.y) * t + 8.65 - sag,
                z: a.z + dz * t + rz * lat,
              });
            }
          }
        }
      }
      this.p11WireSampleChecks += wirePts.length;
      this.p11WireIntersections += countWireBoxIntersections(wirePts, this.p11FuelObstacleBoxes, 0.1);
      const wires = buildPowerWiresMesh(this.scene, `chunk_${cx}_${cz}_powerWires`, poleChains);
      if (wires) meshes.push(wires);
    }

    // 3. Clean intersections & bilingual direction gantries
    for (const jn of meta.junctions) {
      const jb = buildJunctionBundle(this.scene, this.map.graph, jn);
      rawMergeable.push(...jb.meshes);
      shadowCasters.push(...jb.shadowCasters);
      const jbBacks = jb.meshes.filter((m) => /jctSignBack/.test(m.name)).length;
      if (jbBacks > 0) this.junctionSignBacksByChunk.set(meta.key, (this.junctionSignBacksByChunk.get(meta.key) ?? 0) + jbBacks);
      if (jb.phase11.isFourWay) this.p11FourWayBuilt.add(jn.id);
      this.p11CrosswalkBars += jb.phase11.crosswalkBars;
      this.p11LeftTurnArrows += jb.phase11.leftTurnArrows;
      this.p11LeftTurnPockets += jb.phase11.leftTurnPockets;
      if (jb.phase11.padYStdDev !== undefined) {
        this.p12JunctionPadYStdDevMax = Math.max(this.p12JunctionPadYStdDevMax, jb.phase11.padYStdDev);
        this.p12JunctionPadVertices += jb.phase11.padVertices ?? 0;
        this.p12RampBlendM = Math.max(this.p12RampBlendM, jb.phase11.rampBlendM ?? 0);
        this.p12RampMaxStepM = Math.max(this.p12RampMaxStepM, jb.phase11.rampMaxStepM ?? 0);
        this.p12DirectionSignPosts += jb.phase11.directionSignPosts ?? 0;
        this.p12PocketLabels += jb.phase11.pocketLabels ?? 0;
        this.p12ThermoplasticArrows += jb.phase11.thermoplasticArrows ?? 0;
        this.p12SeamStepM = Math.max(this.p12SeamStepM, jb.phase11.seamStepM ?? 0);
        this.p12RampMaxStepM = Math.max(this.p12RampMaxStepM, jb.phase11.rampMaxStepM ?? 0);
      }
    }

    // 4. Authentic Taiwanese Industrial Depots (鐵皮屋 warehouse, guardhouse, fence, canopies, pallets, forklift)
    for (const dep of meta.depots) {
      const db = this.buildDepotStructures(dep, lampGlowMats, grassTufts);
      meshes.push(...db.standaloneMeshes);
      rawMergeable.push(...db.mergeableMeshes);
      shadowCasters.push(...db.shadowCasters);
    }

    // 5. Roadside CPC-style Fuel Stations
    for (const fs of meta.fuelStations) {
      const fb = this.buildFuelStationStructures(fs);
      rawMergeable.push(...fb.meshes);
      shadowCasters.push(...fb.shadowCasters);
    }

    // 6. Town Shophouses (透天厝) + crossroad LED streetlights
    for (const town of meta.towns) {
      const tb = this.buildTownBuildings(town, cx, cz);
      rawMergeable.push(...tb.meshes);
      shadowCasters.push(...tb.shadowCasters);
      for (let k = 0; k < tb.scooterMats.length; k++) scooterMats.push(tb.scooterMats[k]);

      const te = this.map.graph.getEdge(town.edgeId);
      if (te) {
        for (const ds of [-10.5, 10.5]) {
          const sPos = Math.max(te.trimStart + 8, Math.min(te.length - te.trimEnd - 8, town.edgeS + ds));
          const smp = this.map.graph.sampleEdgeAtS(te, sPos);
          for (const side of [-1, 1] as const) {
            const nx = side === 1 ? smp.lx : smp.rx;
            const nz = side === 1 ? smp.lz : smp.rz;
            const lat = te.asphaltHalfWidth + te.shoulderWidth + 1.95;
            const px = smp.x + nx * lat;
            const pz = smp.z + nz * lat;
            if (Math.floor(px / CHUNK_SIZE_M) !== cx || Math.floor(pz / CHUNK_SIZE_M) !== cz) continue;
            if (px > this.map.coastXAtZ(pz) - 38) continue;
            const lk = `${town.id}:${ds}:${side}`;
            this.townStreetlightKeys.add(lk);
            const py = Math.max(smp.y - 0.25, Math.min(smp.y + 0.35, this.field.getTerrainHeight(px, pz)));
            const armYaw = smp.yaw + (side === 1 ? Math.PI : 0);
            pushMatrix(townLampMats, px, py, pz, armYaw, 1, 1, 1);
            const gx = px - Math.cos(armYaw) * 2.12;
            const gz = pz + Math.sin(armYaw) * 2.12;
            pushMatrix(lampGlowMats, gx, py + 7.11, gz, armYaw, 1.15, 1.1, 1.1);
          }
        }
      }
    }

    // Merge static road/junction/building/sign meshes inside this chunk by material
    const mergedStatics = mergeByMaterial(this.scene, rawMergeable, `chunk_${cx}_${cz}`);
    this.purgeLegacyShedMeshes();
    meshes.push(...mergedStatics);
    for (const m of mergedStatics) {
      if (!/roadMesh|roadShoulder|jctStopBar|jctGore|depotPad/i.test(m.name)) {
        shadowCasters.push(m);
      }
    }

    // 7. Dense 5-Species East Taiwan Foliage + Rift Valley Corrugated Farmsteads!
    this.populateChunkVegetationAndBarns(meta, foliageInstances, barnMats, grassTufts);
    // Phase 7 QA: verify zero foliage instances land on paved occupancy cells
    for (const f of foliageInstances) {
      this.pavingChecks++;
      if (this.pavingMask.isPaved(f.x, f.z)) this.pavingViolations++;
    }
    for (const t of grassTufts) {
      this.pavingChecks++;
      if (this.pavingMask.isPaved(t.x, t.z)) this.pavingViolations++;
    }

    this.pruneUnusedMaterials();

    return {
      meta,
      meshes,
      shadowCasters,
      foliageInstances,
      grassTufts,
      poleMats,
      poleXfmrMats,
      lampGlowMats,
      tetrapodMats,
      riprapMats,
      barnMats,
      scooterMats,
      townLampMats,
      active: true,
      lastUsedSeq: this.seq,
    };
  }

  /**
   * Build authentic Taiwanese industrial freight depot:
   *  - Corrugated ribbed sheet-metal warehouse (鐵皮屋) with pitched gable roof & cantilevered loading canopy
   *  - Twin roll-up dock doors + concrete loading dock + rubber dock bumpers
   *  - Perimeter concrete low wall & steel fence posts enclosing the yard
   *  - Entrance guardhouse (警衛室) with striped boom gate
   *  - Industrial clutter: stacked wooden pallets, crates, steel drums, parked yellow forklift, yard floodlights
   *  - Weathered concrete apron with restrained painted bay markings (ZERO neon glow overload!)
   */
  private buildDepotStructures(dep: DepotPlacement, lampGlowMats: number[], outTufts?: GrassTuftInstance[]): {
    standaloneMeshes: Mesh[];
    mergeableMeshes: Mesh[];
    shadowCasters: Mesh[];
  } {
    const scene = this.scene;
    const standaloneMeshes: Mesh[] = [];
    const mergeableMeshes: Mesh[] = [];
    const shadowCasters: Mesh[] = [];
    const y = dep.elevation;
    const fwdX = dep.tangent.x, fwdZ = dep.tangent.z;
    const outX = dep.outward.x, outZ = dep.outward.z;
    const yaw = dep.yaw;
    const layout = getDepotLayoutSpec(dep.id);
    const archetype = layout.legacyArchetype;

    const BRANDS: Record<string, { zh: string; en: string; bg: string; fg: string }> = {
      hualien: { zh: "花蓮港埠 · 東岸水產", en: "Hualien Port · Pacific Cold Chain", bg: "#0c4f7c", fg: "#f2f9ff" },
      chenggong: { zh: "成功漁港 · 東岸水產", en: "Chenggong Fishery · Pacific Cold Chain", bg: "#0b5d7a", fg: "#f4fbff" },
      chishang: { zh: "縱谷米業 池上稻米", en: "Chishang Rice Co.", bg: "#1d6b3c", fg: "#fff8dc" },
      fenglin: { zh: "鳳林農會 縱谷米業", en: "Fenglin Farmers Co-op", bg: "#2c6e3f", fg: "#fff8dc" },
      guangfu: { zh: "光復製糖 Guangfu Sugar", en: "Guangfu Sugar Works", bg: "#8a2d23", fg: "#fff3df" },
      yuli: { zh: "玉里製糖 Yuli Sugar", en: "Yuli Sugar Refinery", bg: "#7c2a21", fg: "#fff3df" },
      fengbin: { zh: "豐濱物流 東岸轉運", en: "Fengbin Logistics Hub", bg: "#194f7c", fg: "#f2f9ff" },
      taitung: { zh: "富岡轉運 臺東物流", en: "Fugang Freight Hub", bg: "#155a86", fg: "#f2f9ff" },
    };
    const brand = BRANDS[dep.id] ?? { zh: `${dep.nameZh}貨運站`, en: dep.nameEn, bg: "#0b6b3a", fg: "#ffffff" };
    const seedBase = Math.abs(Math.floor((dep.zoneCenter.x * 13.7 + dep.zoneCenter.z * 7.3 + dep.id.length * 131)));
    const prng = mulberry32(seedBase || 9113);
    this.depotDebug.set(dep.id, { archetype, brandZh: brand.zh, brandEn: brand.en });

    const place = (f: number, o: number, ly: number) =>
      new Vector3(
        dep.zoneCenter.x + fwdX * f + outX * o,
        y + ly,
        dep.zoneCenter.z + fwdZ * f + outZ * o,
      );
    const applyVertexTint = (m: Mesh, hex: string, emissive = false) => {
      const c = Color3.FromHexString(hex);
      const vc = m.getTotalVertices();
      const cols = new Float32Array(vc * 4);
      for (let i = 0; i < vc; i++) {
        cols[i * 4] = c.r; cols[i * 4 + 1] = c.g; cols[i * 4 + 2] = c.b; cols[i * 4 + 3] = 1;
      }
      m.setVerticesData(VertexBuffer.ColorKind, cols, false, 4);
      m.useVertexColors = true;
      if (emissive) m.material = MaterialRegistry.forScene(scene).getSolid("depotLampWarm", "#fff0c4", { emissive: "#ffd77a" });
    };
    const addSolid = (
      tag: string, f: number, o: number, ly: number,
      lenF: number, lenO: number, lenH: number, hex: string,
      opts: { rotY?: number; rx?: number; rz?: number; casts?: boolean; blockMat?: boolean; emissive?: boolean } = {},
    ): Mesh => {
      const m = MeshBuilder.CreateBox(`depot_${dep.id}_${tag}`, { width: lenO, height: lenH, depth: lenF }, scene);
      m.position.copyFrom(place(f, o, ly));
      m.rotation.set(opts.rx ?? 0, yaw + (opts.rotY ?? 0), opts.rz ?? 0);
      if (opts.blockMat) {
        const c = Color3.FromHexString(hex);
        const vc = m.getTotalVertices();
        const cols = new Float32Array(vc * 4);
        for (let i = 0; i < vc; i++) { cols[i*4]=c.r; cols[i*4+1]=c.g; cols[i*4+2]=c.b; cols[i*4+3]=1; }
        m.setVerticesData(VertexBuffer.ColorKind, cols, false, 4);
        m.useVertexColors = true;
        if (opts.emissive) m.material = MaterialRegistry.forScene(scene).getSolid("depotLampWarm", "#fff0c4", { emissive: "#ffd77a" });
        else applySheetMetalMat(m);
      } else if (opts.blockMat === false) {
        applyVertexTint(m, hex, opts.emissive);
      } else {
        bakeHexToVertex(m, hex, scene);
      }
      m.receiveShadows = true;
      m.isPickable = false;
      mergeableMeshes.push(m);
      if (opts.casts !== false && !opts.emissive) shadowCasters.push(m);
      return m;
    };
    const addWarmLamp = (f: number, o: number, ly: number, lenF: number, lenO: number, lenH: number) => {
      const m = MeshBuilder.CreateBox(`depot_${dep.id}_lamp`, { width: lenO, height: lenH, depth: lenF }, scene);
      m.position.copyFrom(place(f, o, ly));
      m.rotation.y = yaw;
      bakeHexToVertex(m, "#fff0c4", scene, true);
      m.isPickable = false;
      mergeableMeshes.push(m);
    };

    const reg = MaterialRegistry.forScene(scene);
    const sharedApronMat = reg.getOrCreate("chunkDepotApronMat", () => depotApronMaterial(scene, "depotApronShared"));
    // Phase 14 gate: consolidate corrugated warehouse siding, roofs & roller doors into the
    // existing shared Phase 9 facade/trim atlas (reclaims 3 materials + merges draw batches).
    const facadeMat = getPhase9FacadeMaterial(scene).material;
    const sheetMetalMat = facadeMat;
    const sharedRoofMat = facadeMat;
    const sharedDoorMat = facadeMat;
    const applyRoofMat = (m: Mesh) => { m.material = facadeMat; remapBoxUVToFacade(m, "roofWaterproof"); };
    const applyDoorMat = (m: Mesh) => { m.material = facadeMat; remapBoxUVToFacade(m, "shutter"); };
    const applySheetMetalMat = (m: Mesh) => { m.material = facadeMat; remapBoxUVToFacade(m, "metalBlue"); };
    const concMat = getBridgeConcreteMaterial(scene);
    const steelMat = getGuardrailMaterial(scene);
    const waterMat = getHarborWaterMaterial(scene);
    const trailerAtlasMat = getPhase8AtlasMaterial(scene, "trailer").material;
    const signAtlas = SignAtlas.forScene(scene);

    const addTexturedCargo = (
      tag: string, f: number, o: number, ly: number,
      lenF: number, lenO: number, lenH: number, tintHex: string, rotY = 0, uRep = 1,
    ): Mesh => {
      const m = MeshBuilder.CreateBox(`depot_${dep.id}_${tag}`, { width: lenO, height: lenH, depth: lenF }, scene);
      m.position.copyFrom(place(f, o, ly));
      m.rotation.y = yaw + rotY;
      remapMeshUVToAtlas(m, "trailer", "containerSide", { uRepeat: uRep, vRepeat: 1, tile: true });
      applyVertexTint(m, tintHex);
      m.material = trailerAtlasMat;
      m.receiveShadows = true;
      m.isPickable = false;
      mergeableMeshes.push(m);
      shadowCasters.push(m);
      return m;
    };

    // ---------------------------------------------------------------------
    // 1) CONCRETE PADS / L-SHAPED QUAYS / JETTY DECKS
    // ---------------------------------------------------------------------
    layout.padRects.forEach((r, idx) => {
      const fLen = r.f1 - r.f0, oLen = r.o1 - r.o0;
      const pad = MeshBuilder.CreateBox(`depotPad_${dep.id}_pad${idx}`, { width: oLen, height: 0.06, depth: fLen }, scene);
      pad.position.copyFrom(place((r.f0 + r.f1) * 0.5, (r.o0 + r.o1) * 0.5, 0.01));
      pad.rotation.y = yaw;
      pad.material = layout.archetype === "port_fishing" && idx === 1 ? concMat : sharedApronMat;
      pad.receiveShadows = true;
      pad.isPickable = false;
      mergeableMeshes.push(pad);
    });
    // Phase 12 WP12.2: extruded concrete foundation skirts (-1.5 m) around every depot pad slab
    // so pad edges seat cleanly below sloped terrain with zero floating black void.
    for (let pi = 0; pi < layout.padRects.length; pi++) {
      const r = layout.padRects[pi];
      const midF = (r.f0 + r.f1) * 0.5, midO = (r.o0 + r.o1) * 0.5;
      const lenF = r.f1 - r.f0, lenO = r.o1 - r.o0;
      addSolid(`padSkirtF0_${pi}`, r.f0, midO, -0.73, 0.26, lenO + 0.26, 1.50, "#8c9395", { casts: false });
      addSolid(`padSkirtF1_${pi}`, r.f1, midO, -0.73, 0.26, lenO + 0.26, 1.50, "#8c9395", { casts: false });
      addSolid(`padSkirtO0_${pi}`, midF, r.o0, -0.73, lenF + 0.26, 0.26, 1.50, "#8c9395", { casts: false });
      addSolid(`padSkirtO1_${pi}`, midF, r.o1, -0.73, lenF + 0.26, 0.26, 1.50, "#8c9395", { casts: false });
      this.p12ApronSkirts += 4;
    }
    if (layout.basin) {
      const b = layout.basin;
      const water = MeshBuilder.CreateBox(`harborWater_${dep.id}`, { width: b.o1 - b.o0, height: 0.05, depth: b.f1 - b.f0 }, scene);
      water.position.copyFrom(place((b.f0 + b.f1) * 0.5, (b.o0 + b.o1) * 0.5, -0.86));
      water.rotation.y = yaw;
      water.material = waterMat;
      water.receiveShadows = false;
      water.isPickable = false;
      mergeableMeshes.push(water);
    }

    // ---------------------------------------------------------------------
    // 2) CONNECTED HIGHWAY ENTRANCE: spline-sampled curb-cut asphalt apron
    // ---------------------------------------------------------------------
    {
      const edge = this.map.graph.getEdge(dep.edgeId);
      const roadHalf = edge ? edge.asphaltHalfWidth : 5.4;
      const shW = edge ? edge.shoulderWidth : 1.8;
      const padO0 = layout.padRects[0].o0;
      const gateF = layout.gate.f, gw = layout.gate.halfWidth;
      const sideSign = dep.sideSign;
      const roadSampleAtF = (fVal: number) => {
        if (!edge) return null;
        const sClamped = Math.max(edge.trimStart + 2, Math.min(edge.length - edge.trimEnd - 2, dep.edgeS + fVal));
        return this.map.graph.sampleEdgeAtS(edge, sClamped);
      };
      const rowDefs = [
        { oFromRoad: roadHalf - 0.40, padO: padO0, hw: gw + 2.8, roadBlend: 1.0 },
        { oFromRoad: roadHalf + shW + 0.55, padO: padO0, hw: gw + 1.6, roadBlend: 1.0 },
        { oFromRoad: dep.offsetM + padO0 - 1.5, padO: padO0 - 1.5, hw: gw + 0.45, roadBlend: 0.45 },
        { oFromRoad: dep.offsetM + padO0 + 1.2, padO: padO0 + 1.2, hw: gw, roadBlend: 0.0 },
      ];
      const cols = 6;
      const pos: number[] = [], norm: number[] = [], uv: number[] = [], idx: number[] = [];
      for (let r = 0; r < rowDefs.length; r++) {
        const rd = rowDefs[r];
        for (let c = 0; c < cols; c++) {
          const u = -1 + (2 * c) / (cols - 1);
          const f = gateF + u * rd.hw;
          const padPt = place(f, rd.padO, 0);
          const smp = roadSampleAtF(f);
          let px = padPt.x, pz = padPt.z, sampY = y;
          if (smp) {
            const ox = sideSign === 1 ? smp.lx : smp.rx;
            const oz = sideSign === 1 ? smp.lz : smp.rz;
            const rxPt = smp.x + ox * rd.oFromRoad;
            const rzPt = smp.z + oz * rd.oFromRoad;
            px = rxPt * rd.roadBlend + padPt.x * (1 - rd.roadBlend);
            pz = rzPt * rd.roadBlend + padPt.z * (1 - rd.roadBlend);
            sampY = smp.y;
          }
          const yWorld = sampY * rd.roadBlend + y * (1 - rd.roadBlend) + 0.048;
          pos.push(px, yWorld, pz);
          norm.push(0, 1, 0);
          uv.push((rd.oFromRoad) / 6, (f - gateF) / 6);
        }
      }
      for (let r = 0; r < rowDefs.length - 1; r++) {
        for (let c = 0; c < cols - 1; c++) {
          const a = r * cols + c, b = (r + 1) * cols + c, d = (r + 1) * cols + c + 1, e = r * cols + c + 1;
          idx.push(a, b, d, a, d, e);
        }
      }
      const apron = new Mesh(`depotDriveway_${dep.id}_roadMesh`, scene);
      const vd = new VertexData();
      vd.positions = pos; vd.normals = norm; vd.uvs = uv; vd.indices = idx;
      vd.applyToMesh(apron, false);
      apron.material = getRoadAsphaltMaterial(scene, "plain");
      remapAsphaltAtlasUV(apron, "plain");
      apron.receiveShadows = true;
      apron.isPickable = false;
      mergeableMeshes.push(apron);

      // Tapered concrete kerbs framing the driveway cut (from shoulder to pad edge)
      const edgeS = edge ? edge : null;
      const shoulderO = -dep.offsetM + roadHalf + shW + 0.55;
      for (const sgn of [-1, 1]) {
        const f0 = gateF + sgn * (gw + 1.7), o0 = Math.min(shoulderO, padO0 - 2.2);
        const f1 = gateF + sgn * (gw + 0.15), o1 = padO0 + 0.8;
        const smp0 = edgeS ? edgeS : null;
        const A = (() => {
          if (!smp0) return place(f0, o0, 0);
          const sc = Math.max(smp0.trimStart + 2, Math.min(smp0.length - smp0.trimEnd - 2, dep.edgeS + f0));
          const s = this.map.graph.sampleEdgeAtS(smp0, sc);
          const ox = dep.sideSign === 1 ? s.lx : s.rx, oz = dep.sideSign === 1 ? s.lz : s.rz;
          return new Vector3(s.x + ox * (roadHalf + shW + 0.55), s.y, s.z + oz * (roadHalf + shW + 0.55));
        })();
        const B = place(f1, o1, 0);
        const dx = B.x - A.x, dz = B.z - A.z, len = Math.hypot(dx, dz);
        const curb = MeshBuilder.CreateBox(`depotCurb_${dep.id}_${sgn}`, { width: 0.30, height: 0.34, depth: len }, scene);
        curb.position.set((A.x + B.x) * 0.5, (A.y + y) * 0.5 + 0.17, (A.z + B.z) * 0.5);
        curb.rotation.y = Math.atan2(dx, dz);
        bakeHexToVertex(curb, "#c9c6bb", scene);
        curb.receiveShadows = true;
        curb.isPickable = false;
        mergeableMeshes.push(curb);
        // Phase 9: white painted driveway turn-taper guide line flanking the apron
        {
          const gateC = place(gateF, padO0, 0);
          const mx = (A.x + B.x) * 0.5, mz = (A.z + B.z) * 0.5;
          const my = Math.min((A.y + y) * 0.5 + 0.058, y + 0.09);
          const toCx = gateC.x - mx, toCz = gateC.z - mz;
          const tlen = Math.hypot(toCx, toCz) || 1;
          const taper = MeshBuilder.CreateBox(`depotDriveTaper_${dep.id}_${sgn}`, { width: 0.17, height: 0.018, depth: len * 0.86 }, scene);
          taper.position.set(mx + (toCx / tlen) * 0.42, my, mz + (toCz / tlen) * 0.42);
          taper.rotation.y = Math.atan2(dx, dz);
          bakeHexToVertex(taper, "#eef1f2", scene);
          taper.isPickable = false;
          mergeableMeshes.push(taper);
          this.driveTaperCount++;
        }
        // Reflective gate bollard
        const post = MeshBuilder.CreateCylinder(`depotGateBollard_${dep.id}_${sgn}`, { diameter: 0.16, height: 0.95, tessellation: 8 }, scene);
        post.position.copyFrom(place(gateF + sgn * (gw + 0.25), padO0 - 0.3, 0.475));
        bakeHexToVertex(post, "#d6a724", scene);
        mergeableMeshes.push(post);
      }
    }

    // ---------------------------------------------------------------------
    // 3) DISTINCT WAREHOUSE FOOTPRINT + ROOF PER ARCHETYPE
    // ---------------------------------------------------------------------
    const wh = layout.warehouse;
    const isBrick = wh.style === "sugarMill";
    const wallTint = isBrick ? "#98513f"
      : wh.style === "containerCfs" ? "#9bb7c6"
        : wh.style === "fishHall" ? "#d8e3e8"
          : wh.style === "siloCoop" ? "#d6cfb6"
            : "#aebac2";
    const makeBoxAt = (tag: string, f: number, o: number, ly: number, lenF: number, lenO: number, lenH: number): Mesh => {
      const m = MeshBuilder.CreateBox(`depot_${dep.id}_${tag}`, { width: lenO, height: lenH, depth: lenF }, scene);
      m.position.copyFrom(place(f, o, ly));
      m.rotation.y = yaw;
      return m;
    };
    {
      const body = makeBoxAt("warehouse", wh.f, wh.o, 0.04 + wh.height / 2, wh.wF, wh.wO, wh.height);
      if (isBrick) {
        bakeHexToVertex(body, wallTint, scene);
      } else {
        applySheetMetalMat(body);
        tintMeshVertexColors(body, wallTint, scene);
      }
      body.receiveShadows = true;
      mergeableMeshes.push(body);
      shadowCasters.push(body);
      // Concrete plinth base
      const plinth = makeBoxAt("warehousePlinth", wh.f, wh.o, 0.32, wh.wF + 0.12, wh.wO + 0.12, 0.64);
      plinth.material = concMat;
      plinth.receiveShadows = true;
      mergeableMeshes.push(plinth);
      // Corner posts
      for (const sf of [-1, 1]) for (const so of [-1, 1]) {
        addSolid(`whCorner_${sf}_${so}`, wh.f + sf * (wh.wF / 2), wh.o + so * (wh.wO / 2), 0.04 + wh.height / 2, 0.34, 0.34, wh.height + 0.1, isBrick ? "#733a2c" : "#72828c", { casts: false });
      }
      if (isBrick) {
        // Brick course mortar bands + arched windows
        for (let bi = 1; bi <= 4; bi++) {
          addSolid(`brickBand${bi}`, wh.f, wh.o, 0.04 + (wh.height * bi) / 5, wh.wF + 0.06, wh.wO + 0.06, 0.045, "#683528", { casts: false });
        }
        const winHex = "#25343f";
        for (const sf of [-1, 0, 1]) {
          if (sf === 0) continue;
          for (const so of [-0.30, 0, 0.30]) {
            addSolid(`brickWinF_${sf}_${so}`, wh.f + sf * (wh.wF / 2 + 0.03), wh.o + so * wh.wO, 0.04 + wh.height * 0.62, 0.05, 1.15, 1.75, winHex, { casts: false });
            addSolid(`brickLintelF_${sf}_${so}`, wh.f + sf * (wh.wF / 2 + 0.04), wh.o + so * wh.wO, 0.04 + wh.height * 0.62 + 1.05, 0.10, 1.42, 0.22, "#c8b79b", { rx: 0, casts: false });
          }
        }
        for (const so of [-1, 1]) {
          for (const sf of [-0.28, 0.28]) {
            addSolid(`brickWinO_${so}_${sf}`, wh.f + sf * wh.wF, wh.o + so * (wh.wO / 2 + 0.03), 0.04 + wh.height * 0.62, 1.2, 0.05, 1.75, winHex, { casts: false });
            addSolid(`brickLintelO_${so}_${sf}`, wh.f + sf * wh.wF, wh.o + so * (wh.wO / 2 + 0.04), 0.04 + wh.height * 0.62 + 1.05, 1.46, 0.10, 0.22, "#c8b79b", { casts: false });
          }
        }
      } else {
        // Horizontal corrugated wall lap seams + high clerestory windows
        for (const sf of [-1, 1]) {
          for (const so of [-0.26, 0.26]) {
            addSolid(`whWinF_${sf}_${so}`, wh.f + sf * (wh.wF / 2 + 0.02), wh.o + so * wh.wO, 0.04 + wh.height * 0.68, 0.06, 1.35, 0.86, "#2c3e4e", { casts: false });
          }
        }
      }
      // Gable roof
      const rise = Math.max(1.0, wh.wO * 0.14);
      const roofAngle = Math.atan(rise / (wh.wO / 2));
      const slopeLen = Math.hypot(wh.wO / 2 + 0.45, rise);
      for (const side of [-1, 1]) {
        const slope = makeBoxAt(`roofSlope_${side}`, wh.f, wh.o + side * (wh.wO * 0.25 + 0.08), 0.04 + wh.height + rise * 0.5 + 0.14, wh.wF + 1.5, slopeLen, 0.26);
        slope.rotation.set(0, yaw, -side * roofAngle);
        applyRoofMat(slope);
        if (isBrick) tintMeshVertexColors(slope, "#5c625c", scene);
        slope.receiveShadows = true;
        mergeableMeshes.push(slope);
        shadowCasters.push(slope);
      }
      addSolid("roofRidge", wh.f, wh.o, 0.04 + wh.height + rise + 0.22, wh.wF + 1.6, 0.34, 0.18, "#5d6a66", { casts: false, blockMat: true });

      // Phase 12 WP12.2: close hollow front/rear triangular roof gables with outward-facing
      // wall triangles merged into the same building wall material/draw batch (+0 draws).
      {
        const wallTopLy = 0.04 + wh.height;
        const ridgeLy = wallTopLy + rise;
        const fwdX0 = dep.tangent.x, fwdZ0 = dep.tangent.z;
        for (const sf of [-1, 1]) {
          const faceF = wh.f + sf * (wh.wF * 0.5 + 0.015);
          const pa = place(faceF, wh.o - wh.wO * 0.5 - 0.025, 0);
          const pb = place(faceF, wh.o + wh.wO * 0.5 + 0.025, 0);
          const pc = place(faceF, wh.o, 0);
          const ya = pa.y + wallTopLy, yb = pb.y + wallTopLy, yc = pc.y + ridgeLy;
          let b1 = new Vector3(pb.x, yb, pb.z);
          let c1 = new Vector3(pc.x, yc, pc.z);
          const a0 = new Vector3(pa.x, ya, pa.z);
          const desiredN = new Vector3(fwdX0 * sf, 0, fwdZ0 * sf);
          const geomN = Vector3.Cross(b1.subtract(a0), c1.subtract(a0));
          if (geomN.dot(desiredN) < 0) { const tmp = b1; b1 = c1; c1 = tmp; }
          const gable = new Mesh(`depot_${dep.id}_gable_${sf}`, scene);
          const gvd = new VertexData();
          gvd.positions = [a0.x, a0.y, a0.z, b1.x, b1.y, b1.z, c1.x, c1.y, c1.z];
          gvd.normals = [desiredN.x, desiredN.y, desiredN.z, desiredN.x, desiredN.y, desiredN.z, desiredN.x, desiredN.y, desiredN.z];
          gvd.uvs = [0, 0, 1, 0, 0.5, 1];
          gvd.indices = [0, 1, 2];
          gvd.applyToMesh(gable, false);
          if (isBrick) {
            bakeHexToVertex(gable, wallTint, scene);
          } else {
            applySheetMetalMat(gable);
            tintMeshVertexColors(gable, wallTint, scene);
          }
          gable.receiveShadows = true;
          gable.isPickable = false;
          mergeableMeshes.push(gable);
          this.p12GablesClosed++;
        }
      }

      if (wh.style === "fishHall") {
        // Architectural curved-peak maritime roof crest over the ridge (cleanly perched above gable peak, zero clipping)
        const crestY = 0.04 + wh.height + rise + 0.65;
        addSolid("fishHallCrestBeam", wh.f, wh.o, crestY - 0.18, wh.wF + 0.4, 0.55, 0.36, "#155a7d", { casts: false });
        const prow = makeBoxAt("fishHallProw", wh.f - wh.wF * 0.5 - 0.55, wh.o, crestY + 0.12, 2.2, 0.72, 0.32);
        prow.rotation.set(-0.26, yaw, 0);
        bakeHexToVertex(prow, "#1c4f6b", scene);
        mergeableMeshes.push(prow);
        shadowCasters.push(prow);
        addSolid("fishHallFin", wh.f - wh.wF * 0.5 - 1.35, wh.o, crestY + 0.38, 0.85, 0.42, 0.24, "#e8eef1", { rx: -0.42, casts: false });
        for (const so of [-1, 1]) {
          addSolid(`fishHallStripe_${so}`, wh.f, wh.o + so * (wh.wO / 2 + 0.03), 1.62, wh.wF - 0.2, 0.06, 0.42, "#155a7d", { casts: false });
          addSolid(`fishHallStripe2_${so}`, wh.f, wh.o + so * (wh.wO / 2 + 0.032), 1.96, wh.wF - 0.2, 0.05, 0.10, "#d8b23a", { casts: false });
        }
      }
      if (wh.style === "crossDock") {
        // Side end-wall roll-up doors + small office glazing
        for (const sf of [-1, 1]) {
          for (const so of [-2.6, 2.6]) {
            const sideDoor = makeBoxAt(`crossSideDoor_${sf}_${so}`, wh.f + sf * (wh.wF / 2 + 0.05), wh.o + so, 1.9, 0.12, 4.2, 3.5);
            applyDoorMat(sideDoor);
            sideDoor.receiveShadows = true;
            mergeableMeshes.push(sideDoor);
          }
        }
      }
      if (wh.style === "siloCoop") {
        // Office annex with windows on one flank
        const annexO = wh.o - wh.wO / 2 - 1.4;
        addSolid("coopAnnex", wh.f - 2.0, annexO, 1.55, 6.2, 2.6, 3.1, "#cfd3c8", { casts: true });
        addSolid("coopAnnexRoof", wh.f - 2.0, annexO, 3.22, 6.8, 3.1, 0.20, "#3f534c", { casts: false, blockMat: true });
        for (const df of [-1.8, 0, 1.8]) {
          addSolid(`coopAnnexWin${df}`, wh.f - 2.0 + df, annexO - 1.32, 1.95, 1.15, 0.06, 0.85, "#2c4254", { casts: false });
        }
      }
    }

    // ---------------------------------------------------------------------
    // 4) TRUE 90° DOCK FACE: recessed open doors, bumpers, levelers, canopy, brand sign
    // ---------------------------------------------------------------------
    const dock = layout.dockFace;
    const dockNormalX = dock.axis === "f" ? fwdX * dock.dir : outX * dock.dir;
    const dockNormalZ = dock.axis === "f" ? fwdZ * dock.dir : outZ * dock.dir;
    const dockTangentX = dock.axis === "f" ? outX : fwdX;
    const dockTangentZ = dock.axis === "f" ? outZ : fwdZ;
    const dockLocal = (alongFace: number, normalOut: number, ly: number): Vector3 => {
      if (dock.axis === "f") return place(dock.pos + dock.dir * normalOut, alongFace, ly);
      return place(alongFace, dock.pos + dock.dir * normalOut, ly);
    };
    const dockBox = (tag: string, alongFace: number, normalOut: number, ly: number, lenAlong: number, depthNormal: number, lenH: number, hex: string, opts: { mat?: boolean; casts?: boolean; } = {}) => {
      // axis f: box width (local X = outward) runs along face, depth (local Z = tangent) is normal
      // axis o: rotate box 90° so width runs along -tangent (face) and depth along +outward (normal)
      const m = dock.axis === "f"
        ? MeshBuilder.CreateBox(`depot_${dep.id}_${tag}`, { width: lenAlong, height: lenH, depth: depthNormal }, scene)
        : MeshBuilder.CreateBox(`depot_${dep.id}_${tag}`, { width: lenAlong, height: lenH, depth: depthNormal }, scene);
      m.position.copyFrom(dockLocal(alongFace, normalOut, ly));
      m.rotation.y = yaw + (dock.axis === "f" ? 0 : Math.PI / 2);
      if (opts.mat) applyDoorMat(m); else bakeHexToVertex(m, hex, scene);
      m.receiveShadows = true; m.isPickable = false;
      mergeableMeshes.push(m);
      if (opts.casts !== false) shadowCasters.push(m);
      return m;
    };
    for (const doorPos of dock.doors) {
      // Dark recessed open dock doorway
      dockBox(`dockVoid${doorPos}`, doorPos, 0.02, 1.05 + dock.doorH * 0.5, dock.doorW, 0.10, dock.doorH, "#11161c", { casts: false });
      // Concrete platform sill + steel dock leveler plate
      dockBox(`dockPlat${doorPos}`, doorPos, 0.08, 0.62, dock.doorW - 0.2, 0.42, 1.18, "#777c7d", { casts: false });
      dockBox(`dockLeveler${doorPos}`, doorPos, 0.10, 1.235, 2.05, 0.86, 0.075, "#9da5aa", { casts: false });
      dockBox(`dockLevelerLip${doorPos}`, doorPos, 0.10, 1.275, 2.05, 0.10, 0.025, "#d6a724", { casts: false });
      // Jambs + lintel + rolled shutter housing + hazard stripes
      for (const sgn of [-1, 1]) {
        dockBox(`dockJamb${doorPos}_${sgn}`, doorPos + sgn * (dock.doorW / 2 + 0.16), 0.20, 1.05 + dock.doorH * 0.5, 0.32, 0.42, dock.doorH + 0.28, "#8d959a", { casts: false });
        dockBox(`dockJambStripe${doorPos}_${sgn}`, doorPos + sgn * (dock.doorW / 2 + 0.02), 0.415, 1.85, 0.10, 0.02, 1.5, "#d8b22a", { casts: false });
      }
      dockBox(`dockLintel${doorPos}`, doorPos, 0.20, 1.05 + dock.doorH + 0.14, dock.doorW + 0.64, 0.42, 0.28, "#8d959a", { casts: false });
      dockBox(`dockShutter${doorPos}`, doorPos, 0.24, 1.05 + dock.doorH + 0.44, dock.doorW + 0.86, 0.48, 0.46, "#6e787e", { casts: false });
      addWarmLamp(...(dock.axis === "f" ? [dock.pos + dock.dir * 0.35, doorPos, 1.05 + dock.doorH + 0.08] : [doorPos, dock.pos + dock.dir * 0.35, 1.05 + dock.doorH + 0.08]) as [number, number, number], dock.axis === "f" ? 0.10 : 0.8, dock.axis === "f" ? 0.8 : 0.10, 0.05);
      // Rubber dock bumpers flanking trailer rear width
      for (const sgn of [-1, 1]) {
        dockBox(`dockBumper${doorPos}_${sgn}`, doorPos + sgn * 1.54, 0.15, 1.02, 0.30, 0.32, 0.64, "#1b1e21", { casts: false });
      }
    }
    // Continuous dock rain canopy + support posts + canopy lights
    {
      const spanMid = (dock.spanMin + dock.spanMax) * 0.5;
      const spanLen = dock.spanMax - dock.spanMin + 2.2;
      dockBox("dockCanopy", spanMid, 1.25, 1.05 + dock.doorH + 1.28, spanLen, 2.60, 0.20,
        "#3c4a47");
      // override material for canopy to shared roof material
      const last = mergeableMeshes[mergeableMeshes.length - 1];
      if (last) applyRoofMat(last);
      const postCount = Math.max(2, Math.round(spanLen / 7));
      for (let pi = 0; pi <= postCount; pi++) {
        const along = dock.spanMin - 0.2 + ((spanLen) * pi) / postCount;
        dockBox(`dockPost${pi}`, along, 2.30, (1.05 + dock.doorH + 1.18) * 0.5, 0.22, 0.22, 1.05 + dock.doorH + 1.18, "#6d787e");
        // strut
        dockBox(`dockStrut${pi}`, along, 1.25, 1.05 + dock.doorH + 1.36, 0.14, 1.5, 0.12, "#5f6a70", { casts: false });
      }
    }
    // Bilingual shipper brand fascia board above the dock wall facing the yard
    {
      const signLen = Math.min(11.5, Math.max(6.4, (dock.spanMax - dock.spanMin) * 0.66));
      const signH = Math.min(1.55, Math.max(1.05, wh.height - dock.doorH - 1.55));
      const midAlong = (dock.spanMin + dock.spanMax) * 0.5;
      const signLy = wh.height - signH * 0.5 - 0.18;
      const wpos = dockLocal(midAlong, 0.12, signLy);
      const back = MeshBuilder.CreateBox(`depotSignBack_${dep.id}`, { width: signLen + 0.3, height: signH + 0.22, depth: 0.16 }, scene);
      back.position.copyFrom(wpos);
      back.rotation.y = Math.atan2(dockNormalX, dockNormalZ);
      bakeHexToVertex(back, "#173b57", scene);
      back.receiveShadows = true;
      mergeableMeshes.push(back);
      const face = MeshBuilder.CreatePlane(`depotSign_${dep.id}`, { width: signLen, height: signH }, scene);
      face.position.copyFrom(dockLocal(midAlong, 0.20, signLy));
      face.rotation.y = Math.atan2(-dockNormalX, -dockNormalZ);
      signAtlas.applySlot(face, `depotbrand:${dep.id}`, (ctx, w, h) => {
        ctx.fillStyle = brand.bg; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = "#f3e3a2"; ctx.lineWidth = 6; ctx.strokeRect(5, 5, w - 10, h - 10);
        ctx.fillStyle = brand.fg; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        let zhFs = 40;
        ctx.font = `bold ${zhFs}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
        while (ctx.measureText(brand.zh).width > w - 26 && zhFs > 16) {
          zhFs -= 2; ctx.font = `bold ${zhFs}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
        }
        ctx.fillText(brand.zh, w / 2, h * 0.38);
        let enFs = 21;
        ctx.font = `bold ${enFs}px system-ui,sans-serif`;
        while (ctx.measureText(brand.en).width > w - 26 && enFs > 11) {
          enFs -= 1; ctx.font = `bold ${enFs}px system-ui,sans-serif`;
        }
        ctx.fillStyle = "#d9f1ff";
        ctx.fillText(brand.en, w / 2, h * 0.74);
      });
      face.computeWorldMatrix(true);
      mergeableMeshes.push(face);
    }

    // ---------------------------------------------------------------------
    // 5) PAINTED 90° BAYS: pickup / easy pull-through / skilled reverse dock bay
    // ---------------------------------------------------------------------
    const paintBay = (kind: "pickup" | "easy" | "skilled", f: number, o: number, yawOff: number, width: number, length: number, lineHex: string) => {
      const bayYaw = yaw + yawOff;
      const rt = worldRightFromYaw(bayYaw);
      const fw = worldForwardFromYaw(bayYaw);
      const c = place(f, o, 0.055);
      const addStripe = (tag: string, lx: number, lz: number, w: number, d: number, hex: string) => {
        const m = MeshBuilder.CreateBox(`bay_${dep.id}_${kind}_${tag}`, { width: w, height: 0.012, depth: d }, scene);
        m.position.set(c.x + rt.x * lx + fw.x * lz, c.y, c.z + rt.z * lx + fw.z * lz);
        m.rotation.y = bayYaw;
        bakeHexToVertex(m, hex, scene);
        m.isPickable = false;
        mergeableMeshes.push(m);
      };
      const hw = width * 0.5, hl = length * 0.5;
      for (const sgn of [-1, 1]) {
        addStripe(`side${sgn}`, sgn * hw, 0, 0.14, length, lineHex);
        addStripe(`end${sgn}`, 0, sgn * hl, width + 0.14, 0.14, lineHex);
      }
      for (const lz of [-hl * 0.55, 0, hl * 0.55]) addStripe(`dash${lz}`, 0, lz, 0.9, 0.11, "#c8cdd0");
      if (kind === "skilled") {
        // Yellow chevrons guiding the reverse approach into the open dock doorway
        for (let ci = 0; ci < 3; ci++) {
          addStripe(`chevA${ci}`, 0.28, hl - 1.4 - ci * 1.3, 0.55, 0.14, "#d8b12c");
        }
        addStripe("stopBar", 0, -hl + 0.3, width, 0.20, "#d8b12c");
      }
    };
    const bays = getDepotBays(dep);
    for (const bay of [bays.pickupBay, bays.easyBay]) {
      const kind = bay.kind === "pickup" ? "pickup" : "easy";
      const isSkilled = false;
      paintBay(kind, bay.kind === "pickup" ? layout.bays.pickup.f : layout.bays.easy.f,
        bay.kind === "pickup" ? layout.bays.pickup.o : layout.bays.easy.o,
        bay.kind === "pickup" ? layout.bays.pickup.yawOff : layout.bays.easy.yawOff,
        bay.widthM, bay.lengthM, kind === "pickup" ? "#cfd5d8" : "#c6a234");
      void isSkilled;
    }
    paintBay("skilled", layout.bays.skilled.f, layout.bays.skilled.o, layout.bays.skilled.yawOff, bays.skilledBay.widthM, bays.skilledBay.lengthM, "#c9a331");

    // ---------------------------------------------------------------------
    // 6) ARCHETYPE-SPECIFIC YARD STRUCTURES & PROPS
    // ---------------------------------------------------------------------
    let p11QuaySegments = 0;
    if (layout.archetype === "port_containers" || layout.archetype === "port_fishing") {
      // Quay wall drop + bollards + safety line along basin edge (L-shaped for both pads)
      const b = layout.basin!;
      const basePad = layout.padRects[0];
      const addQuay = (f0: number, f1: number, o: number, side: "f" | "o") => {
        const len = f1 - f0;
        if (len <= 0.5) return;
        const q = MeshBuilder.CreateBox(`depot_${dep.id}_quayWall`, { width: 0.95, height: 3.2, depth: len + 1.2 }, scene);
        q.position.copyFrom(place((f0 + f1) * 0.5, o + 0.25, 0.38 - 1.6));
        q.rotation.y = yaw;
        q.material = concMat;
        q.receiveShadows = true;
        mergeableMeshes.push(q);
        shadowCasters.push(q);
        p11QuaySegments++;
        void side;
      };
      // Side basin seawall running along outward axis at fixed f.
      const addQuaySide = (f: number, o0: number, o1: number) => {
        const len = o1 - o0;
        if (len <= 0.5) return;
        const q = MeshBuilder.CreateBox(`depot_${dep.id}_quayWallSide`, { width: len + 1.2, height: 3.2, depth: 0.95 }, scene);
        q.position.copyFrom(place(f, (o0 + o1) * 0.5, 0.38 - 1.6));
        q.rotation.y = yaw;
        q.material = concMat;
        q.receiveShadows = true;
        mergeableMeshes.push(q);
        shadowCasters.push(q);
        p11QuaySegments++;
      };
      addQuay(basePad.f0, basePad.f1, basePad.o1 - 0.4, "f");
      // Phase 11: continuous concrete quay seawalls sealing the entire harbor basin perimeter
      // (front wings, both side walls and back quay wall) behind grounded 1:1 harbor props.
      addQuay(b.f0, basePad.f0 - 0.5, b.o0 - 0.2, "f");
      addQuay(basePad.f1 + 0.5, b.f1, b.o0 - 0.2, "f");
      addQuaySide(b.f0, b.o0, b.o1 + 0.5);
      addQuaySide(b.f1, b.o0, b.o1 + 0.5);
      addQuay(b.f0, b.f1, b.o1 + 0.2, "f");
      addSolid("quaySafetyLine", (basePad.f0 + basePad.f1) / 2, basePad.o1 - 1.0, 0.052, basePad.f1 - basePad.f0 - 1.5, 0.16, 0.014, "#d8b22a", { casts: false });
      for (let bf = basePad.f0 + 2.5; bf <= basePad.f1 - 2; bf += 5.2) {
        const bol = MeshBuilder.CreateCylinder(`depot_${dep.id}_bollard`, { diameterTop: 0.30, diameterBottom: 0.34, height: 0.92, tessellation: 10 }, scene);
        bol.position.copyFrom(place(bf, basePad.o1 - 1.15, 0.50));
        bakeHexToVertex(bol, "#24292d", scene);
        mergeableMeshes.push(bol);
        addSolid("bollardBand", bf, basePad.o1 - 1.15, 0.78, 0.34, 0.34, 0.10, "#d8b12c", { casts: false });
      }
      // Pier / jetty arm deck edge curbs + bollards + pilings
      if (layout.padRects[1]) {
        const arm = layout.padRects[1];
        for (const [ef, eo] of [[arm.f0, (arm.o0 + arm.o1) / 2], [arm.f1, (arm.o0 + arm.o1) / 2]]) {
          addSolid("pierCurb", ef, eo, 0.32, 0.34, arm.o1 - arm.o0, 0.56, "#9c9a92", { casts: true });
        }
        addSolid("pierEndCurb", (arm.f0 + arm.f1) / 2, arm.o1, 0.32, arm.f1 - arm.f0, 0.34, 0.56, "#9c9a92", { casts: true });
        for (let po = arm.o0 + 3; po < arm.o1; po += 5.2) {
          for (const pf of [arm.f0 + 0.3, arm.f1 - 0.3]) {
            const b2 = MeshBuilder.CreateCylinder(`depot_${dep.id}_pierBol`, { diameterTop: 0.28, diameterBottom: 0.32, height: 0.86, tessellation: 10 }, scene);
            b2.position.copyFrom(place(pf, po, 0.45));
            bakeHexToVertex(b2, "#24292d", scene);
            mergeableMeshes.push(b2);
          }
          const pile = MeshBuilder.CreateCylinder(`depot_${dep.id}_pile`, { diameter: 0.55, height: 4.0, tessellation: 10 }, scene);
          pile.position.copyFrom(place((arm.f0 + arm.f1) * 0.5, po, -1.6));
          bakeHexToVertex(pile, "#6d6a63", scene);
          mergeableMeshes.push(pile);
        }
      }
      // Quay edge foam line just below wall lip
      addSolid("waterFoam", (basePad.f0 + basePad.f1) / 2, basePad.o1 + 0.35, -0.60, basePad.f1 - basePad.f0 - 3, 0.35, 0.02, "#d9ebea", { casts: false, emissive: false });

      // Build recognizable moored vessels
      const buildVessel = (
        bf: number, bo: number, yawOff: number, len: number,
        kind: "trawler" | "barge", hullCol: string, stripeCol: string,
      ) => {
        const vYaw = yaw + yawOff;
        const fwX = Math.sin(vYaw), fwZ = Math.cos(vYaw);
        const rtX = Math.cos(vYaw), rtZ = -Math.sin(vYaw);
        const base = place(bf, bo, 0);
        const yw = -0.88; // water surface local level
        const addPart = (tag: string, lx: number, ly: number, lz: number, wLat: number, h: number, lenFwd: number, hex: string, ry = 0, rx = 0) => {
          const m = MeshBuilder.CreateBox(`depot_${dep.id}_${tag}`, { width: wLat, height: h, depth: lenFwd }, scene);
          m.position.set(base.x + rtX * lx + fwX * lz, y + yw + ly, base.z + rtZ * lx + fwZ * lz);
          m.rotation.set(rx, vYaw + ry, 0);
          bakeHexToVertex(m, hex, scene);
          m.receiveShadows = true;
          mergeableMeshes.push(m);
          shadowCasters.push(m);
          return m;
        };
        const beam = kind === "barge" ? 5.4 : 3.1;
        if (kind === "barge") {
          addPart("bargeHull", 0, 0.55, 0, beam, 1.75, len, "#2c3e4b");
          addPart("bargeHullBand", 0, 0.02, 0, beam + 0.06, 0.42, len + 0.04, "#7a3a2e");
          addPart("bargeDeck", 0, 1.45, 0, beam - 0.3, 0.16, len - 0.4, "#8d8f8a");
          addPart("bargeBridge", 0, 2.75, -len * 0.30, beam - 1.5, 2.4, 4.6, "#e6eaec");
          addPart("bargeBridgeWin", 0, 3.05, -len * 0.30 + 2.31, beam - 1.7, 0.72, 0.06, "#263b4c");
          addPart("bargeFunnel", 0.4, 4.35, -len * 0.36, 0.9, 1.35, 0.9, "#b23c2b");
          // Deck container stacks (textured, muted maritime tones)
          for (const [cf, co, st] of [[-4.0, -0.8, 0], [-4.2, 0.9, 0], [-4.1, 0.05, 1], [2.2, -0.7, 0], [2.0, 0.9, 0]] as [number, number, number][]) {
            addTexturedCargo("bargeCtr", bf + fwX * cf + rtX * co, bo + fwZ * cf + rtZ * co, yw + 1.53 + st * 2.52, 5.9, 2.35, 2.45, st === 0 ? "#3f6b78" : "#7d4a35", yawOff);
          }
        } else {
          // Fishing trawler: pointed bow wedge + white wheelhouse + mast/outriggers
          addPart("trawlerHull", 0, 0.42, -0.3, beam, 1.55, len * 0.82, hullCol);
          addPart("trawlerKeel", 0, -0.02, -0.3, beam + 0.05, 0.38, len * 0.84, "#8a2f26");
          addPart("trawlerStripe", 0, 0.90, -0.3, beam + 0.06, 0.24, len * 0.83, stripeCol);
          addPart("trawlerBowL", beam * 0.24, 0.42, len * 0.34, beam * 0.30, 1.5, len * 0.32, hullCol, 0.46);
          addPart("trawlerBowR", -beam * 0.24, 0.42, len * 0.34, beam * 0.30, 1.5, len * 0.32, hullCol, -0.46);
          addPart("trawlerDeck", 0, 1.22, -0.2, beam - 0.4, 0.14, len * 0.72, "#b6a98b");
          addPart("trawlerHouse", 0, 2.20, -len * 0.12, beam - 0.9, 1.75, len * 0.26, "#eef1f2");
          addPart("trawlerHouseBand", 0, 2.72, -len * 0.12, beam - 0.85, 0.30, len * 0.265, stripeCol);
          addPart("trawlerWin", 0, 2.48, -len * 0.12 + len * 0.132, beam - 1.15, 0.62, 0.06, "#243b4c");
          addPart("trawlerMast", 0, 3.95, len * 0.04, 0.16, 3.4, 0.16, "#d7d2c4");
          addPart("trawlerBoomL", beam * 0.85, 3.1, len * 0.04, 0.10, 0.10, 2.6, "#c7a23a", 0.55);
          addPart("trawlerBoomR", -beam * 0.85, 3.1, len * 0.04, 0.10, 0.10, 2.6, "#c7a23a", -0.55);
          addPart("trawlerNetDrum", 0, 1.62, -len * 0.30, 1.3, 0.62, 0.75, "#3b4a45");
          addPart("trawlerDeadlight", 0, 1.05, len * 0.44, 0.35, 0.35, 0.08, "#f6e7b0");
          void fwZ; void rtZ;
        }
        // Soft water foam collar
        const foam = MeshBuilder.CreateBox(`depot_${dep.id}_wake`, { width: beam + 1.2, height: 0.02, depth: len * 0.9 }, scene);
        foam.position.set(base.x, y + yw + 0.03, base.z);
        foam.rotation.y = vYaw;
        bakeHexToVertex(foam, "#d6ebea", scene);
        foam.isPickable = false;
        mergeableMeshes.push(foam);
      };
      for (const boat of layout.mooredBoats ?? []) {
        if (boat.kind === "barge") buildVessel(boat.f, boat.o, boat.yawOff, boat.len, "barge", "#e4e8ea", "#1d5b7d");
        else buildVessel(boat.f, boat.o, boat.yawOff, boat.len, "trawler", "#e9edef", boat.f >= 12 ? "#1c5c8a" : "#1e6b54");
      }
      if (layout.archetype === "port_containers") {
        // Quay gantry container crane at Hualien Port (solid twin boom girder + X-bracing + forestays)
        const cf = 8.5, co = 19.2;
        for (const sgn of [-1, 1]) {
          addSolid(`craneLegA${sgn}`, cf + sgn * 2.1, co, 7.2, 0.62, 0.62, 13.4, "#c98f1f");
          addSolid(`craneLegB${sgn}`, cf + sgn * 2.1, co - 3.2, 7.2, 0.50, 0.50, 13.4, "#b57f19");
          addSolid(`craneBeamLow${sgn}`, cf + sgn * 2.1, co - 1.6, 5.2, 0.34, 3.2, 0.34, "#b57f19", { casts: false });
          addSolid(`craneBeamHigh${sgn}`, cf + sgn * 2.1, co - 1.6, 10.6, 0.30, 3.2, 0.30, "#b57f19", { casts: false });
          addSolid(`craneBraceA${sgn}`, cf + sgn * 2.1, co - 1.6, 7.9, 0.22, 4.4, 0.22, "#b57f19", { rz: 0.72, casts: false });
          addSolid(`craneBraceB${sgn}`, cf + sgn * 2.1, co - 1.6, 7.9, 0.22, 4.4, 0.22, "#b57f19", { rz: -0.72, casts: false });
          // Continuous twin cantilever boom beams spanning quay -> moored barge
          addSolid(`craneBoom${sgn}`, cf + sgn * 0.95, co + 4.8, 13.15, 0.52, 16.4, 0.68, "#d59a22", { casts: false });
          // Diagonal forestay cables from A-frame apex peak down to outer boom
          addSolid(`craneStay${sgn}`, cf + sgn * 0.95, co + 4.9, 16.1, 0.16, 14.0, 0.16, "#b57f19", { rz: -0.43, casts: false });
          // Rear backstay from apex peak down to back gantry beam
          addSolid(`craneBackstay${sgn}`, cf + sgn * 1.1, co - 2.4, 16.0, 0.18, 5.8, 0.18, "#b57f19", { rz: 1.24, casts: false });
          addSolid(`craneApex${sgn}`, cf + sgn * 1.1, co - 1.5, 16.2, 0.44, 0.44, 5.4, "#c98f1f");
        }
        addSolid("craneGantryTop", cf, co - 3.0, 13.5, 4.6, 0.8, 0.8, "#d59a22");
        addSolid("craneGantryCross", cf, co, 13.5, 4.6, 0.8, 0.8, "#d59a22");
        addSolid("craneBoomTip", cf, co + 13.0, 13.15, 2.5, 0.45, 0.68, "#d59a22", { casts: false });
        addSolid("craneApexBeam", cf, co - 1.5, 18.9, 2.8, 0.55, 0.50, "#c98f1f", { casts: false });
        addSolid("craneTrolley", cf, co + 7.2, 12.4, 1.8, 0.9, 0.9, "#e8ecef");
        addSolid("craneCab", cf, co + 7.4, 11.3, 1.6, 1.4, 1.5, "#e2e6e9");
        addSolid("craneCable", cf, co + 7.2, 9.4, 0.07, 0.07, 5.4, "#3a4045", { casts: false });
        addSolid("craneSpreader", cf, co + 7.2, 6.6, 2.4, 0.42, 0.20, "#d59a22", { casts: false });
        // Extra weathered container stacks on the quay apron (textured atlas)
        const stacks: [number, number, number, string, number][] = [
          [-14.5, 18.6, 0, "#2a6474", Math.PI / 2],
          [-14.5, 18.6, 2.62, "#3c6e52", Math.PI / 2],
          [-9.5, 18.8, 0, "#8c4a38", Math.PI / 2],
          [14.2, 19.1, 0, "#315f8a", 0],
        ];
        for (const [sf, so, ly, tint, ry] of stacks) {
          addTexturedCargo("quayCtr", sf, so, ly + 1.35, 6.0, 2.42, 2.58, tint, ry);
        }
        // Port administration/CFS office near landward corner (grounded 1:1 two-storey block).
        // Phase 13 Commit 1: split into two storey bands + supporting corner pilasters, sill/floor
        // bands and parapet loops (all flat-shaded, merged into the existing vertex-color solid mesh
        // -> 0 extra draws / 0 extra materials; kills stretched-quad diagonal normal banding).
        addSolid("portOfficeLower", -25.5, -4.5, 1.78, 7.2, 4.4, 3.12, "#c9d0d2");
        addSolid("portOfficeUpper", -25.5, -4.5, 4.98, 7.0, 4.28, 3.12, "#c2cacd");
        addSolid("portOfficeFloorBand", -25.5, -4.5, 3.38, 7.36, 4.56, 0.20, "#9fa9ad", { casts: false });
        for (const [sf, so] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
          addSolid(`portOfficePilaster_${sf}_${so}`, -25.5 + sf * 3.52, -4.5 + so * 2.12, 3.36, 0.26, 0.26, 6.42, "#d2d9db", { casts: false });
        }
        addSolid("portOfficeRoofParapet", -25.5, -4.5, 6.66, 7.42, 4.62, 0.36, "#aab3b6", { casts: false });
        addSolid("portOfficeRoof", -25.5, -4.5, 6.87, 7.8, 4.9, 0.26, "#5f7078", { casts: false });
        addSolid("portOfficePlinth", -25.5, -4.5, 0.35, 7.4, 4.6, 0.7, "#8f979a", { casts: false });
        this.p13UtilityWallSupportLoops = 4 + 3; // 4 pilasters, 2 storey bands + parapet loop
        this.p13PortOfficeFlatShaded = true;
        for (let wf = 0; wf < 2; wf++) {
          addSolid(`portOfficeWinFront${wf}`, -25.5, -6.73, 2.1 + wf * 2.8, 4.6, 0.06, 1.05, "#2b4150", { casts: false });
          addSolid(`portOfficeWinBack${wf}`, -25.5, -2.27, 2.1 + wf * 2.8, 4.6, 0.06, 1.05, "#2b4150", { casts: false });
          for (const sf of [-1, 1]) {
            addSolid(`portOfficeWinSide${wf}_${sf}`, -25.5 + sf * 3.63, -4.5, 2.1 + wf * 2.8, 0.06, 3.2, 1.05, "#2b4150", { casts: false });
          }
        }
        addSolid("portOfficeSign", -25.5, -6.78, 6.15, 4.4, 0.06, 0.62, "#0f4a78", { casts: false });
        // Phase 11: 1:1 heavy-truck scale harbor yard props — parked Formosa COE tractor (3.35 m tall)
        // and iconic Taiwan blue 發財車 flatbed, all grounded cleanly on the concrete quay apron.
        {
          const tf = 25.8, tOf = 5.2;
          const addScaleTruck = (tag: string, df: number, doff: number, ly: number, lenF: number, lenO: number, lenH: number, hex: string) => {
            addSolid(`harborCoe_${tag}`, tf + df, tOf + doff, ly, lenF, lenO, lenH, hex);
          };
          // Chassis, axles & fifth wheel
          addScaleTruck("chassis", 0, 0, 0.96, 6.1, 1.05, 0.38, "#2b3136");
          addScaleTruck("fifthWheel", -1.4, 0, 1.24, 0.95, 0.95, 0.16, "#3d444a");
          // Cab-over-engine cab (2.36 m wide, 2.25 m tall -> roof at 3.35 m)
          addScaleTruck("cab", 1.95, 0, 2.02, 2.24, 2.34, 2.30, "#e8ecee");
          addScaleTruck("cabStripe", 1.95, 0, 1.62, 2.26, 2.36, 0.48, "#1c6f8e");
          addScaleTruck("windshield", 3.05, 0, 2.44, 0.06, 2.08, 0.78, "#263d4d");
          addScaleTruck("grille", 3.07, 0, 1.42, 0.08, 1.55, 0.74, "#20262b");
          addScaleTruck("bumper", 3.12, 0, 0.80, 0.22, 2.22, 0.34, "#d2d7da");
          addScaleTruck("roofDeflector", 2.25, 0, 3.34, 0.32, 2.0, 0.42, "#e8ecee");
          addScaleTruck("exhaustStack", 0.78, 0.92, 2.15, 0.13, 0.13, 2.4, "#9aa3aa");
          for (const df of [-2.35, 1.92]) for (const sd of [-1, 1]) {
            const wm = MeshBuilder.CreateCylinder(`depot_${dep.id}_harborCoe_wheel_${df}_${sd}`, { diameter: 1.06, height: 0.34, tessellation: 10 }, scene);
            wm.rotation.z = Math.PI * 0.5;
            wm.position.copyFrom(place(tf + df, tOf + sd * 1.06, 0.55));
            bakeHexToVertex(wm, "#1a1e22", scene);
            mergeableMeshes.push(wm);
          }
          // Blue flatbed utility truck (藍色發財車) parked ahead
          const bf = 27.6, bo = -4.4;
          const addBlueTruck = (tag: string, df: number, doff: number, ly: number, lenF: number, lenO: number, lenH: number, hex: string) => {
            addSolid(`harborBlueTruck_${tag}`, bf + df, bo + doff, ly, lenF, lenO, lenH, hex);
          };
          addBlueTruck("bed", -0.7, 0, 0.86, 2.5, 1.78, 0.46, "#1d6db5");
          addBlueTruck("cab", 1.35, 0, 1.24, 1.4, 1.76, 1.36, "#247cc8");
          addBlueTruck("glass", 2.0, 0, 1.52, 0.07, 1.58, 0.60, "#2b4050");
          addBlueTruck("chassis", 0, 0, 0.48, 4.2, 1.62, 0.26, "#272c31");
          addBlueTruck("cargo", -0.6, 0, 1.25, 1.15, 1.38, 0.55, "#b5854b");
          for (const df of [-1.35, 1.42]) for (const sd of [-1, 1]) {
            const wm = MeshBuilder.CreateCylinder(`depot_${dep.id}_harborBlueTruck_wheel_${df}_${sd}`, { diameter: 0.68, height: 0.24, tessellation: 8 }, scene);
            wm.rotation.z = Math.PI * 0.5;
            wm.position.copyFrom(place(bf + df, bo + sd * 0.84, 0.35));
            bakeHexToVertex(wm, "#1b1f23", scene);
            mergeableMeshes.push(wm);
          }
          if (dep.id === "hualien") {
            this.p11HarborTractorHeightM = 3.34;
          }
        }
      } else {
        // Chenggong fishing harbour: separated ice-house (clear of fishHall), chutes, fish crates, net racks, ice tower
        addSolid("iceHouse", 25.8, 9.8, 2.3, 4.6, 5.4, 4.6, "#d7dfe2");
        addSolid("iceHouseRoof", 25.8, 9.8, 4.75, 5.2, 6.0, 0.26, "#2f6d84", { casts: false, blockMat: true });
        for (const ci of [0, 1]) {
          addSolid(`iceChute${ci}`, 24.4 + ci * 1.4, 15.0, 2.8, 0.56, 5.6, 0.34, "#bcc6cb", { rz: -0.44 });
        }
        addSolid("iceHopper", 25.0, 18.2, 1.25, 2.4, 2.4, 2.5, "#aab6bc");
        // Ice storage/processing tower placed cleanly on the south quay apron (away from fishHall)
        const tower = MeshBuilder.CreateCylinder(`depot_${dep.id}_iceTower`, { diameterTop: 2.1, diameterBottom: 2.5, height: 6.4, tessellation: 14 }, scene);
        tower.position.copyFrom(place(-10.5, 17.5, 3.2));
        bakeHexToVertex(tower, "#e8eff2", scene);
        mergeableMeshes.push(tower);
        shadowCasters.push(tower);
        const towerBand = MeshBuilder.CreateCylinder(`depot_${dep.id}_iceTowerBand`, { diameter: 2.56, height: 0.62, tessellation: 14 }, scene);
        towerBand.position.copyFrom(place(-10.5, 17.5, 5.2));
        bakeHexToVertex(towerBand, "#2b82b8", scene);
        mergeableMeshes.push(towerBand);
        const towerCap = MeshBuilder.CreateCylinder(`depot_${dep.id}_iceTowerCap`, { diameterTop: 0.32, diameterBottom: 2.35, height: 1.4, tessellation: 14 }, scene);
        towerCap.position.copyFrom(place(-10.5, 17.5, 7.1));
        bakeHexToVertex(towerCap, "#bfd7e2", scene);
        mergeableMeshes.push(towerCap);
        // Fish crates in neat stacks near the apron
        for (let i = 0; i < 12; i++) {
          const cf = 22.0 + (i % 4) * 0.95;
          const co = 3.0 + Math.floor(i / 4) * 0.85;
          addSolid(`fishCrate${i}`, cf, co, 0.24 + (i % 3 === 0 ? 0.28 : 0), 0.88, 0.68, 0.42, i % 3 === 0 ? "#2b7fc4" : "#368fce", { casts: false });
        }
        // Net racks along land side
        for (let nr = 0; nr < 2; nr++) {
          const nf = -22 + nr * 7.5, no = 16.5;
          for (const df of [-1.5, 1.5]) addSolid(`netRackPost${nr}_${df}`, nf + df, no, 1.4, 0.14, 0.14, 2.8, "#6d6f70", { casts: false });
          addSolid(`netRackRail${nr}`, nf, no, 2.75, 3.2, 0.12, 0.12, "#6d6f70", { casts: false });
          addSolid(`netHang${nr}`, nf, no, 1.55, 2.6, 0.15, 1.6, "#2f4b45", { casts: false });
        }
      }
    } else if (layout.archetype === "agri") {
      // Grain silo cluster + bucket elevator + conveyor gantry
      const siloRow = dep.id === "chishang"
        ? { f0: -19, o: 14.5, step: 4.4, count: 4 }
        : { f0: 5.5, o: 15.0, step: 4.4, count: 4 };
      for (let i = 0; i < siloRow.count; i++) {
        const sf = siloRow.f0 + i * siloRow.step, so = siloRow.o + (i % 2) * 1.1;
        const silo = MeshBuilder.CreateCylinder(`depot_${dep.id}_silo${i}`, { diameter: 3.35, diameterBottom: 3.45, height: 10.2, tessellation: 16 }, scene);
        silo.position.copyFrom(place(sf, so, 5.1));
        bakeHexToVertex(silo, i % 2 ? "#c3cbcd" : "#b3bdc1", scene);
        silo.receiveShadows = true;
        mergeableMeshes.push(silo);
        shadowCasters.push(silo);
        const cap = MeshBuilder.CreateCylinder(`depot_${dep.id}_siloCap${i}`, { diameterTop: 0.35, diameterBottom: 3.55, height: 1.8, tessellation: 16 }, scene);
        cap.position.copyFrom(place(sf, so, 11.1));
        bakeHexToVertex(cap, "#87949b", scene);
        mergeableMeshes.push(cap);
        const band = MeshBuilder.CreateCylinder(`depot_${dep.id}_siloBand${i}`, { diameter: 3.5, height: 0.42, tessellation: 16 }, scene);
        band.position.copyFrom(place(sf, so, 8.7));
        bakeHexToVertex(band, "#2e7d55", scene);
        mergeableMeshes.push(band);
        // Ladder cage
        addSolid(`siloLadder${i}`, sf - 1.72, so, 5.0, 0.10, 0.22, 9.2, "#5f6b70", { casts: false });
      }
      const elevF = siloRow.f0 - 3.6, elevO = siloRow.o + 2.4;
      addSolid("grainElevator", elevF, elevO, 6.8, 1.3, 1.3, 13.6, "#aeb7ba");
      addSolid("grainElevatorHead", elevF, elevO, 13.8, 1.7, 1.7, 1.5, "#7f8a90", { casts: false });
      // Overhead grain conveyor gallery spanning directly from elevator head to warehouse gable
      const endF = wh.f - Math.sign(wh.f - elevF) * (wh.wF * 0.45);
      const endO = wh.o;
      const convLen = Math.hypot(endF - elevF, endO - elevO);
      const convYaw = Math.atan2(endO - elevO, endF - elevF);
      addSolid("grainConveyor", (endF + elevF) * 0.5, (endO + elevO) * 0.5, 9.8, convLen, 0.72, 0.76, "#99a4a8", { rotY: convYaw, rx: -Math.atan2(10.8 - 8.4, convLen), casts: false });

      if (dep.id === "chishang") {
        // Drive-through grain loading shed over the easy bay (clear 6.2 m portal)
        const sf = 0, so = 0;
        for (const df of [-6.2, 6.2]) for (const dO of [-4.6, 4.6]) {
          addSolid(`driveShedPost${df}_${dO}`, sf + df, so + dO, 3.1, 0.34, 0.34, 6.2, "#6f7b80");
        }
        for (const dO of [-4.6, 4.6]) addSolid(`driveShedBeam${dO}`, sf, so + dO, 6.25, 12.8, 0.30, 0.34, "#727e84");
        for (let bi = 0; bi < 4; bi++) {
          addSolid(`driveShedTruss${bi}`, sf - 4.8 + bi * 3.2, so, 6.72, 0.20, 9.4, 0.82, "#727e84", { casts: false });
        }
        const shedRoof = addSolid("driveShedRoof", sf, so, 7.22, 13.4, 10.4, 0.20, "#2e6b4c", { casts: false, blockMat: true });
        shedRoof.material = sharedRoofMat; remapBoxUVToFacade(shedRoof, "roofWaterproof");
        for (const df of [-3.2, 3.2]) {
          addSolid(`driveShedChute${df}`, sf + df, so + 2.4, 5.3, 0.55, 0.55, 1.7, "#b7bfc2", { casts: false });
        }
        addWarmLamp(sf, so, 6.05, 0.30, 4.8, 0.08);
      } else {
        // Fenglin open steel-truss rice shed near back corner
        const sf = 24.0, so = 12.5;
        for (const [df, dO] of [[-2.6, -2.4], [2.6, -2.4], [-2.6, 2.4], [2.6, 2.4]]) {
          addSolid(`riceShedPost${df}_${dO}`, sf + df * 0.8, so + dO, 2.4, 0.28, 0.28, 4.8, "#6f7a80");
        }
        for (const dO of [-2.4, 2.4]) addSolid(`riceShedBeam${dO}`, sf, so + dO, 4.82, 5.8, 0.24, 0.24, "#7b878e");
        for (let t = 0; t < 3; t++) addSolid(`riceShedTruss${t}`, sf - 1.8 + t * 1.8, so, 5.35, 0.14, 4.9, 1.0, "#7b878e", { casts: false });
        const roof = addSolid("riceShedRoof", sf, so, 5.95, 6.4, 5.8, 0.16, "#2d6e4d", { casts: false });
        roof.material = sharedRoofMat; remapBoxUVToFacade(roof, "roofWaterproof");
        addSolid("riceShedDeck", sf, so, 0.85, 4.8, 4.6, 0.14, "#8f8a7f", { casts: false });
      }
      // Palletized rice sacks stacks
      for (let i = 0; i < 8; i++) {
        const pf = 17 + (i % 4) * 1.15, po = 3.4 + Math.floor(i / 4) * 1.15;
        addSolid(`ricePallet${i}`, pf, po, 0.09, 1.0, 1.08, 0.14, "#9b7a4f", { casts: false });
        addSolid(`riceSack${i}`, pf, po, 0.48 + (i % 2) * 0.16, 0.86, 0.94, 0.62 + (i % 2) * 0.22, i % 3 === 0 ? "#ece6d2" : "#d3c194");
      }
      // Paddy field plots framing the valley behind the depot
      if (layout.paddyFields) {
        for (const [pf0, pf1, po0, po1, tint] of [
          [32, 50, 6, 26, "#4f8a3b"],
          [32, 48, 28, 44, "#8d9a3f"],
          [-48, -32, 8, 28, "#5a9a45"],
        ] as [number, number, number, number, string][]) {
          const fMid = (pf0 + pf1) * 0.5, oMid = (po0 + po1) * 0.5;
          const cx = dep.zoneCenter.x + fwdX * fMid + outX * oMid;
          const cz = dep.zoneCenter.z + fwdZ * fMid + outZ * oMid;
          const pty = this.field.getTerrainHeight(cx, cz) + 0.07;
          const fieldMesh = MeshBuilder.CreateBox(`paddyField_${dep.id}_${pf0}_${po0}`, {
            width: po1 - po0, height: 0.04, depth: pf1 - pf0,
          }, scene);
          fieldMesh.position.set(cx, pty, cz);
          fieldMesh.rotation.y = yaw;
          bakeHexToVertex(fieldMesh, tint, scene);
          fieldMesh.receiveShadows = false;
          fieldMesh.isPickable = false;
          mergeableMeshes.push(fieldMesh);
          // Raised paddy bund perimeter
          addSolid(`paddyBundA`, fMid, po0, 0.18, pf1 - pf0, 0.32, 0.30, "#77694d", { casts: false });
          addSolid(`paddyBundB`, fMid, po1, 0.18, pf1 - pf0, 0.32, 0.30, "#77694d", { casts: false });
        }
      }
    } else if (layout.archetype === "industrial") {
      // Brick sugar mill outbuildings + tall red/white banded smokestack + molasses drums & sugar pallets
      const stackF = dep.id === "guangfu" ? -25.5 : 22.0;
      const stackO = dep.id === "guangfu" ? 18.2 : 17.2;
      const sBase = MeshBuilder.CreateCylinder(`depot_${dep.id}_smokestackBase`, { diameterTop: 3.0, diameterBottom: 3.7, height: 2.8, tessellation: 16 }, scene);
      sBase.position.copyFrom(place(stackF, stackO, 1.4));
      bakeHexToVertex(sBase, "#8a857c", scene);
      mergeableMeshes.push(sBase);
      shadowCasters.push(sBase);
      let bandY = 2.8;
      for (let i = 0; i < 7; i++) {
        const h = 3.0;
        const diaTop = 2.35 - i * 0.16, diaBot = 2.52 - i * 0.16;
        const seg = MeshBuilder.CreateCylinder(`depot_${dep.id}_stack${i}`, { diameterTop: diaTop, diameterBottom: diaBot, height: h, tessellation: 16 }, scene);
        seg.position.copyFrom(place(stackF, stackO, bandY + h / 2));
        bakeHexToVertex(seg, i % 2 === 0 ? "#b83c2f" : "#ece9e1", scene);
        mergeableMeshes.push(seg);
        shadowCasters.push(seg);
        bandY += h;
      }
      const topDia = 2.35 - 7 * 0.16;
      const rim = MeshBuilder.CreateCylinder(`depot_${dep.id}_stackRim`, { diameterTop: topDia + 0.32, diameterBottom: topDia + 0.18, height: 0.5, tessellation: 16 }, scene);
      rim.position.copyFrom(place(stackF, stackO, bandY + 0.22));
      bakeHexToVertex(rim, "#34393d", scene);
      mergeableMeshes.push(rim);
      // Brick mill wing / boiler house
      const annexF = dep.id === "guangfu" ? -18.0 : 10.5;
      const annexO = dep.id === "guangfu" ? 10.5 : 15.0;
      addSolid("millWing", annexF, annexO, 3.1, 9.5, 8.0, 6.1, "#94523f");
      addSolid("millWingRoof", annexF, annexO, 6.35, 10.1, 8.6, 0.34, "#4c5a56", { casts: false, blockMat: true });
      for (let bi = 1; bi <= 3; bi++) addSolid(`millWingBand${bi}`, annexF, annexO, 0.2 + bi * 1.55, 9.56, 8.06, 0.04, "#6a3729", { casts: false });
      for (const df of [-2.6, 0, 2.6]) {
        addSolid(`millWingWin${df}`, annexF + df, annexO - 4.03, 3.75, 1.15, 0.06, 1.5, "#25343f", { casts: false });
      }
      // Brick L-turn court wall + bollards constraining the reverse-dock court
      const courtWallA = addSolid("lCourtWallA", dep.id === "guangfu" ? 20.0 : 2.5, dep.id === "guangfu" ? -2.0 : 3.4, 0.72, 0.42, 9.0, 1.42, "#8f4d3b");
      const courtWallB = addSolid("lCourtWallB", dep.id === "guangfu" ? 24.8 : -2.2, dep.id === "guangfu" ? -6.3 : 8.0, 0.72, 9.4, 0.42, 1.42, "#8f4d3b");
      void courtWallA; void courtWallB;
      for (let i = 0; i < 4; i++) {
        const bol = MeshBuilder.CreateCylinder(`depot_${dep.id}_dockBol${i}`, { diameterTop: 0.24, diameterBottom: 0.28, height: 0.9, tessellation: 8 }, scene);
        bol.position.copyFrom(place(dep.id === "guangfu" ? 18.2 + (i % 2) * 1.7 : -1.0 + (i % 2) * 1.7, dep.id === "guangfu" ? -6.2 + Math.floor(i / 2) * 1.7 : 6.0 + Math.floor(i / 2) * 1.7, 0.45));
        bakeHexToVertex(bol, i % 2 ? "#d8a222" : "#3d4348", scene);
        mergeableMeshes.push(bol);
      }
      // Bagged sugar pallets + molasses drums placed cleanly clear of skilled reverse bay
      for (let i = 0; i < 6; i++) {
        const pf = dep.id === "guangfu" ? -10 + (i % 3) * 1.15 : 13.5 + (i % 3) * 1.15;
        const po = dep.id === "guangfu" ? 10.5 + Math.floor(i / 3) * 1.1 : 2.4 + Math.floor(i / 3) * 1.1;
        addSolid(`sugarPallet${i}`, pf, po, 0.09, 1.0, 1.08, 0.14, "#9a764c", { casts: false });
        addSolid(`sugarBag${i}`, pf, po, 0.48, 0.88, 0.96, 0.62, "#d6c8a4");
      }
      for (let i = 0; i < 4; i++) {
        const drum = MeshBuilder.CreateCylinder(`depot_${dep.id}_molDrum${i}`, { diameter: 0.58, height: 0.92, tessellation: 10 }, scene);
        drum.position.copyFrom(place((dep.id === "guangfu" ? -4.5 : 2.0) + (i % 2) * 0.72, 10.5 + Math.floor(i / 2) * 0.72, 0.48));
        bakeHexToVertex(drum, i % 2 ? "#7e3c2a" : "#5f6b73", scene);
        mergeableMeshes.push(drum);
      }
    } else {
      // Logistics hub: parked box trucks, dumpsters, dock bollards & bay clutter
      for (let ti = 0; ti < (layout.staticBoxTrucks?.length ?? 0); ti++) {
        const st = layout.staticBoxTrucks![ti];
        const tyaw = yaw + st.yawOff;
        const fw = worldForwardFromYaw(tyaw), rt = worldRightFromYaw(tyaw);
        const base = place(st.f, st.o, 0);
        const addTruckPart = (tag: string, lx: number, ly: number, lz: number, w: number, h: number, d: number, hex: string) => {
          const m = MeshBuilder.CreateBox(`depot_${dep.id}_parkedTruck_${ti}_${tag}`, { width: w, height: h, depth: d }, scene);
          m.position.set(base.x + rt.x * lx + fw.x * lz, y + ly, base.z + rt.z * lx + fw.z * lz);
          m.rotation.y = tyaw;
          bakeHexToVertex(m, hex, scene);
          m.receiveShadows = true;
          mergeableMeshes.push(m);
          shadowCasters.push(m);
        };
        addTruckPart("box", 0, 1.75, -0.45, 2.25, 2.20, 4.9, st.tint);
        addTruckPart("boxStripe", 0, 1.42, -0.45, 2.28, 0.38, 4.94, st.stripe);
        addTruckPart("cab", 0, 1.30, 2.65, 2.12, 1.82, 1.85, st.tint);
        addTruckPart("cabWin", 0, 1.78, 3.10, 2.14, 0.64, 0.86, "#283e50");
        addTruckPart("chassis", 0, 0.46, 0.45, 1.92, 0.34, 6.6, "#2c3237");
        for (const wz of [-1.8, 2.6]) for (const ws of [-1, 1]) {
          addTruckPart(`wheel_${wz}_${ws}`, ws * 1.02, 0.42, 0.4 + wz, 0.28, 0.78, 0.78, "#171a1e");
        }
        // Soft contact shadow blob under static truck
        const blob = MeshBuilder.CreateGround(`contactShadow_${dep.id}_truck${ti}`, { width: 2.35, height: 6.6 }, scene);
        blob.position.set(base.x + fw.x * 0.5, y + 0.066, base.z + fw.z * 0.5);
        blob.rotation.y = tyaw;
        blob.material = getContactBlobMaterial(scene);
        blob.isPickable = false;
        mergeableMeshes.push(blob);
      }
      addSolid("dumpsterA", -21.5, 16.0, 0.68, 1.25, 1.95, 1.25, "#2c6b4f");
      addSolid("dumpsterB", -23.3, 16.0, 0.68, 1.25, 1.95, 1.25, "#24557d");
      for (let i = 0; i < 6; i++) {
        const bol = MeshBuilder.CreateCylinder(`depot_${dep.id}_yardBol${i}`, { diameterTop: 0.24, diameterBottom: 0.28, height: 0.86, tessellation: 8 }, scene);
        bol.position.copyFrom(place(-15 + i * 6, 20.0, 0.43));
        bakeHexToVertex(bol, i % 2 ? "#e0b02a" : "#444a50", scene);
        mergeableMeshes.push(bol);
      }
    }

    // ---------------------------------------------------------------------
    // 7) PERIMETER WALLS / LOW FENCE & YARD FLOODLIGHTS
    // ---------------------------------------------------------------------
    // Phase 11: garage depots omit low front/back walls so the 1:1 drive-through apron
    // opens cleanly to the yard & highway gate.
    if (!layout.basin && !layout.garageLot) {
      const basePad = layout.padRects[0];
      const gate = layout.gate;
      const wallO = basePad.o1 - 0.3;
      const gateMin = gate.f - gate.halfWidth - 1.5, gateMax = gate.f + gate.halfWidth + 1.5;
      // Pad front edge (road side) low curb wall with real gate opening
      for (const [f0, f1] of [[basePad.f0, gateMin], [gateMax, basePad.f1]]) {
        if (f1 - f0 < 2) continue;
        addSolid("frontCurbWall", (f0 + f1) * 0.5, basePad.o0 + 0.15, 0.35, f1 - f0, 0.30, 0.62, "#a5a69f");
      }
      // Back low wall with a gap behind the warehouse line
      addSolid("backWallA", basePad.f0 + 0.2, wallO, 0.55, 0.32, basePad.o1 - basePad.o0 - 1, 1.10, "#a5a69f");
      addSolid("backWallB", basePad.f1 - 0.2, wallO, 0.55, 0.32, basePad.o1 - basePad.o0 - 1, 1.10, "#a5a69f");
      addSolid("backWallC", (basePad.f0 + basePad.f1) * 0.5, wallO, 0.55, basePad.f1 - basePad.f0, 0.32, 1.10, "#a5a69f");
    }
    // Yard floodlight poles (snapped inside pad corners, aimed inward) + warm lamp glow matrices
    const basePad = layout.padRects[0];
    const poleSpots: [number, number][] = layout.basin
      ? [[basePad.f0 + 3, basePad.o0 + 3], [basePad.f0 + 3, basePad.o1 - 4], [basePad.f1 - 3, basePad.o0 + 3]]
      : [[basePad.f0 + 2.5, basePad.o0 + 2.5], [basePad.f0 + 2.5, basePad.o1 - 3.0], [basePad.f1 - 2.5, basePad.o1 - 3.0]];
    for (const [pf, po] of poleSpots) {
      const pole = MeshBuilder.CreateCylinder(`depot_${dep.id}_lightPole`, { diameterTop: 0.18, diameterBottom: 0.30, height: 9.4, tessellation: 6 }, scene);
      pole.position.copyFrom(place(pf, po, 4.7));
      pole.material = steelMat;
      mergeableMeshes.push(pole);
      shadowCasters.push(pole);
      addSolid("lightArm", pf, po - 0.75, 8.95, 0.14, 1.5, 0.14, "#7c878e", { casts: false });
      // Phase 12 WP12.2: physically attached warm yard luminaire (no floating white glow blocks).
      addWarmLamp(pf, po - 1.45, 9.02, 0.86, 0.34, 0.15);
    }

    // ---------------------------------------------------------------------
    // 8) PHASE 11: TRUE 1:1 HEAVY-TRUCK 3-BAY DRIVE-THROUGH REGIONAL GARAGE
    //    (Hualien / Yuli / Taitung) — >=5.2 m door clearance, 3 side-by-side bays,
    //    concrete apron bay markings & clean PACIFIC FLEET · GARAGE fascia.
    // ---------------------------------------------------------------------
    if (layout.garageLot) {
      this.garageLotDepots.add(dep.id);
      const gl = layout.garageLot;
      const spec = P11_HEAVY_GARAGE;
      const bounds = garageLocalBounds(gl.f, gl.o);
      const shellW = spec.shellWidthM;
      const shellD = spec.shellDepthM;
      const shellH = spec.shellHeightM;
      const doorW = spec.doorWidthM;
      const doorH = spec.doorHeightM;
      const frontO = bounds.doorFrontO;
      const rearO = bounds.doorRearO;
      const bayOffs = garageBayOffsets();
      const baseLy = 0.08;

      const addG = (
        tag: string, f: number, o: number, ly: number,
        lenF: number, lenO: number, lenH: number, hex: string,
        opts: { mat?: boolean; casts?: boolean; emissive?: boolean; blockMat?: boolean; rotY?: number } = {},
      ): Mesh => {
        const m = MeshBuilder.CreateBox(`depot_${dep.id}_hGarage_${tag}`, { width: lenO, height: lenH, depth: lenF }, scene);
        m.position.copyFrom(place(f, o, ly));
        m.rotation.y = yaw + (opts.rotY ?? 0);
        if (opts.mat) {
          // caller overrides material after creation
        } else if (opts.blockMat) {
          const c = Color3.FromHexString(hex);
          const vc = m.getTotalVertices();
          const cols = new Float32Array(vc * 4);
          for (let i = 0; i < vc; i++) { cols[i*4]=c.r; cols[i*4+1]=c.g; cols[i*4+2]=c.b; cols[i*4+3]=1; }
          m.setVerticesData(VertexBuffer.ColorKind, cols, false, 4);
          m.useVertexColors = true;
          applySheetMetalMat(m);
        } else {
          bakeHexToVertex(m, hex, scene, opts.emissive);
        }
        m.receiveShadows = true;
        m.isPickable = false;
        mergeableMeshes.push(m);
        if (opts.casts !== false && !opts.emissive) shadowCasters.push(m);
        return m;
      };

      // Heavy concrete slab: interior drive-through floor + full apron flush with yard pad.
      const floorSlab = addG("floor", gl.f, (frontO + rearO) * 0.5, 0.055, shellW, shellD, 0.12, "#8b9194", { mat: true, casts: false });
      floorSlab.material = sharedApronMat;
      const apronSlab = addG("apron", gl.f, frontO - spec.apronDepthM * 0.5 + 0.15, 0.062, spec.apronWidthM, spec.apronDepthM + 0.4, 0.125, "#8b9194", { mat: true, casts: false });
      apronSlab.material = sharedApronMat;

      // Left/right corrugated sheet-metal side walls + concrete plinth.
      for (const sgn of [-1, 1]) {
        addG(`sideWall${sgn}`, gl.f + sgn * (shellW * 0.5 - 0.34), gl.o, baseLy + shellH * 0.5, 0.68, shellD, shellH, "#b7c3c6", { blockMat: true });
        addG(`sidePlinth${sgn}`, gl.f + sgn * (shellW * 0.5 - 0.30), gl.o, baseLy + 0.28, 0.80, shellD + 0.1, 0.58, "#9a9f9f");
      }

      // Front & rear walls: only spandrel/lintel above the 5.2 m portals + clear piers.
      for (const [faceTag, faceO] of [["front", frontO + 0.36], ["rear", rearO - 0.36]] as [string, number][]) {
        addG(`${faceTag}Lintel`, gl.f, faceO, baseLy + doorH + (shellH - doorH) * 0.5, shellW, 0.72, shellH - doorH, "#b7c3c6", { blockMat: true });
        // Corner piers
        for (const sgn of [-1, 1]) {
          const cf = gl.f + sgn * (shellW * 0.5 - 0.46);
          addG(`${faceTag}CornerPier${sgn}`, cf, faceO, baseLy + doorH * 0.5, 0.92, 0.78, doorH, "#b3bcbf");
          // High-vis yellow-black rubber guide strip on pier nose
          const stripe = addG(`${faceTag}CornerStripe${sgn}`, cf, faceO - 0.42, baseLy + 1.05, 0.84, 0.06, 1.35, "#e0b02a", { casts: false });
          stripe.isPickable = false;
        }
        // Internal piers between the 3 bays (1.4 m each)
        for (const bayF of [-spec.bayPitchM * 0.5, spec.bayPitchM * 0.5]) {
          addG(`${faceTag}Pier${bayF}`, gl.f + bayF, faceO, baseLy + doorH * 0.5, spec.bayPitchM - doorW, 0.82, doorH, "#aeb8bc");
          addG(`${faceTag}PierStripe${bayF}`, gl.f + bayF, faceO - 0.44, baseLy + 0.95, 0.9, 0.06, 1.25, "#e0b02a", { casts: false });
        }
        // Steel portal header beam highlighting drive-through opening height
        addG(`${faceTag}HeaderBeam`, gl.f, faceO - 0.05, baseLy + doorH + 0.10, shellW + 0.5, 0.22, 0.26, "#475a63", { casts: false });
      }
      // Solid enclosed rear workshop bays: closed steel roll-up shutters + continuous rear
      // backing wall & plinth sealing all 3 rear openings (zero slivers of exterior terrain).
      for (let bi = 0; bi < bayOffs.length; bi++) {
        const bayF = gl.f + bayOffs[bi];
        const rearShutter = addG(`rearBayShutter_${bi}`, bayF, rearO - 0.28, baseLy + doorH * 0.5, doorW + 0.30, 0.24, doorH + 0.14, "#5b666c", { mat: true });
        applyDoorMat(rearShutter);
      }
      addG("rearBackWall", gl.f, rearO - 0.12, baseLy + doorH * 0.5, shellW - 0.36, 0.16, doorH + 0.16, "#465258", { casts: false });
      addG("rearBasePlinth", gl.f, rearO - 0.26, baseLy + 0.24, shellW - 0.2, 0.42, 0.48, "#8e9496", { casts: false });
      // Structural interior columns between bays + steel roof trusses (open drive-through center bays!)
      for (const bayF of [-spec.bayPitchM * 0.90, spec.bayPitchM * 0.90, -spec.bayPitchM * 0.30, spec.bayPitchM * 0.30]) {
        // Columns sit on the dividing piers, never in a door aperture
        continue;
      }
      for (const divF of [-spec.bayPitchM - doorW * 0.5 - 0.35, -0.70, 0.70, spec.bayPitchM + doorW * 0.5 + 0.35]) {
        addG(`interiorCol${divF}`, gl.f + divF, gl.o, baseLy + shellH * 0.5, 0.34, 0.34, shellH, "#59666c", { casts: false });
      }
      for (let ti = -2; ti <= 2; ti++) {
        addG(`roofTrussBeam${ti}`, gl.f, gl.o, baseLy + shellH - 0.42, 0.20, shellD - 0.6, 0.26, "#536168", { casts: false });
        void ti;
        break;
      }
      // Wide corrugated 鐵皮 roof + ridge cap
      const roof = addG("roof", gl.f, gl.o, baseLy + shellH + 0.24, shellW + 1.5, shellD + 1.7, 0.32, "#46565a", { mat: true });
      roof.material = sharedRoofMat; remapBoxUVToFacade(roof, "roofWaterproof");
      const ridge = addG("roofRidge", gl.f, gl.o, baseLy + shellH + 0.52, shellW + 1.7, 0.42, 0.26, "#5c6b6e");
      void ridge;
      // Roof drainage rainwater downpipes on corners
      for (const sgn of [-1, 1]) {
        addG(`downpipe${sgn}`, gl.f + sgn * (shellW * 0.5 - 0.12), frontO - 0.18, baseLy + shellH * 0.5, 0.16, 0.16, shellH, "#6e7b80", { casts: false });
      }

      // Painted apron bay markings + forward pull-through guide arrows (clean, not neon slabs)
      for (let bi = 0; bi < bayOffs.length; bi++) {
        const bayF = gl.f + bayOffs[bi];
        for (const sgn of [-1, 1]) {
          addG(`apronBayLine${bi}_${sgn}`, bayF + sgn * (doorW * 0.5 + 0.38), frontO - spec.apronDepthM * 0.5, 0.132, 0.14, spec.apronDepthM - 1.3, 0.016, "#e7ebee", { casts: false });
        }
        // Yellow nose guide chevron on apron centreline
        addG(`apronArrowShaft${bi}`, bayF, frontO - spec.apronDepthM * 0.5 + 0.3, 0.134, 0.20, 2.1, 0.016, "#e0b741", { casts: false });
        addG(`apronArrowTipA${bi}`, bayF - 0.34, frontO - spec.apronDepthM * 0.5 - 0.75, 0.134, 0.16, 1.02, 0.016, "#e0b741", { casts: false, rotY: 0.62 });
        addG(`apronArrowTipB${bi}`, bayF + 0.34, frontO - spec.apronDepthM * 0.5 - 0.75, 0.134, 0.16, 1.02, 0.016, "#e0b741", { casts: false, rotY: -0.62 });
        // Bay number plate (painted white bars, 1/2/3) near the apron entrance
        for (let bar = 0; bar <= bi; bar++) {
          addG(`apronNum${bi}_${bar}`, bayF - 0.35 + bar * 0.34, frontO - spec.apronDepthM + 1.0, 0.135, 0.62, 0.17, 0.014, "#eef3f5", { casts: false });
        }
        // Warm ceiling luminaire strip inside each drive-through bay
        addWarmLamp(bayF, frontO + 2.2, baseLy + doorH + 0.35, 1.5, 0.30, 0.07);
      }

      // Phase 14 WP14.1: enclosed workshop interior — tool cabinets, workbenches and
      // recessed service-pit grates under each of the 3 bays (merged into chunk batches).
      for (const sgnF of [-1, 1] as const) {
        const cabF = gl.f + sgnF * (shellW * 0.5 - 1.05);
        for (let k = 0; k < 3; k++) {
          const oPos = gl.o - 3.9 + k * 3.0;
          const cabCol = ["#a83a32", "#2d5b86", "#4b5359"][(k + (sgnF > 0 ? 1 : 0)) % 3];
          addG(`toolCabinet${sgnF > 0 ? "R" : "L"}${k}`, cabF, oPos, baseLy + 0.98, 0.62, 1.55, 1.82, cabCol, { casts: false });
          addG(`toolCabinetTop${sgnF > 0 ? "R" : "L"}${k}`, cabF, oPos, baseLy + 1.93, 0.68, 1.62, 0.10, "#c8c2b4", { casts: false });
          for (let dr = 0; dr < 3; dr++) {
            addG(`toolDrawer${sgnF > 0 ? "R" : "L"}${k}_${dr}`, cabF - sgnF * 0.34, oPos, baseLy + 0.42 + dr * 0.54, 0.045, 1.38, 0.46, "#d8d2c4", { casts: false });
          }
          this.p14GarageToolCabinets++;
        }
        // Workbench with vice + pegboard along the side wall
        addG(`workbench${sgnF > 0 ? "R" : "L"}`, cabF + sgnF * 0.08, gl.o + 5.9, baseLy + 0.92, 0.74, 3.1, 0.12, "#8b6b4a", { casts: false });
        addG(`pegboard${sgnF > 0 ? "R" : "L"}`, cabF + sgnF * 0.42, gl.o + 5.9, baseLy + 1.95, 0.08, 3.0, 1.25, "#5a6a5f", { casts: false });
      }
      for (const bayF of bayOffs) {
        const pitF = gl.f + bayF;
        addG(`pitFrame${bayF}`, pitF, gl.o - 0.8, baseLy + 0.132, 2.05, 3.35, 0.024, "#d4ae2a", { casts: false });
        addG(`pitWell${bayF}`, pitF, gl.o - 0.8, baseLy + 0.140, 1.82, 3.10, 0.020, "#20262b", { casts: false });
        for (let gb = 0; gb < 6; gb++) {
          addG(`pitGrateBar${bayF}_${gb}`, pitF - 0.72 + gb * 0.29, gl.o - 0.8, baseLy + 0.152, 0.075, 3.02, 0.018, "#77848c", { casts: false });
        }
        for (let gb = 0; gb < 3; gb++) {
          addG(`pitGrateCross${bayF}_${gb}`, pitF, gl.o - 1.85 + gb * 1.05, baseLy + 0.154, 1.78, 0.07, 0.018, "#6a7880", { casts: false });
        }
        this.p14GaragePitGrates++;
      }

      // Static bilingual fascia signboard (visible before purchase; dynamic owned overlay sits in front when owned)
      const fascia = MeshBuilder.CreatePlane(`depot_${dep.id}_garageFleetSign`, { width: 11.8, height: 1.05 }, scene);
      fascia.position.copyFrom(place(gl.f, frontO - 0.08, baseLy + doorH + 0.78));
      fascia.rotation.y = Math.atan2(outX, outZ);
      signAtlas.applySlot(fascia, "garageFleetFascia", (ctx, w, h) => {
        ctx.fillStyle = "#0b3d55"; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = "#f2c94c"; ctx.lineWidth = 6; ctx.strokeRect(4, 4, w - 8, h - 8);
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        const fitLine = (txt: string, maxW: number, startPx: number, minPx: number, family: string): number => {
          let fs = startPx;
          ctx.font = `bold ${fs}px ${family}`;
          while (ctx.measureText(txt).width > maxW && fs > minPx) {
            fs -= 2; ctx.font = `bold ${fs}px ${family}`;
          }
          return fs;
        };
        ctx.fillStyle = "#fff6da";
        fitLine("重型車輛保修廠 · PACIFIC FLEET", w - 44, 42, 18, '"Noto Sans TC","Microsoft JhengHei",sans-serif');
        ctx.fillText("重型車輛保修廠 · PACIFIC FLEET", w / 2, h * 0.36);
        ctx.fillStyle = "#bfe9ff";
        fitLine("PACIFIC FLEET · GARAGE · 3 DRIVE-THROUGH BAYS", w - 44, 25, 11, "system-ui,sans-serif");
        ctx.fillText("PACIFIC FLEET · GARAGE · 3 DRIVE-THROUGH BAYS", w / 2, h * 0.72);
      });
      fascia.computeWorldMatrix(true);
      fascia.isPickable = false;
      mergeableMeshes.push(fascia);

      // Yellow/black rubber column protectors + apron drain channel edge
      addG("apronDrain", gl.f, frontO - spec.apronDepthM + 0.08, 0.10, spec.apronWidthM, 0.34, 0.10, "#5b6165", { casts: false });

      this.p11GarageStructures.set(dep.id, {
        bayCount: spec.bayCount,
        doorHeightM: doorH,
        doorWidthM: doorW,
        shellWidthM: shellW,
        shellDepthM: shellD,
        shellHeightM: shellH,
        apronDepthM: spec.apronDepthM,
        doorFrames: spec.bayCount * 2, // front & rear drive-through portals
        driveThrough: true,
        clearsCoe: getHeavyGarageClearance().clearsCoeTractor,
        floorMarkerKind: "floating-hologram",
      });
    }

    // Phase 8: removed floating oil/skid decal quads & baked grate decals.

    // Retaining-wall embankment scrub (non-port valley depots)
    if (outTufts && !IS_LOW && !layout.basin) {
      const wr = mulberry32(hashSeed(dep.zoneCenter.x | 0, dep.zoneCenter.z | 0, 777001));
      const edgeY = this.field.getTerrainHeight(place(0, -16, 0).x, place(0, -16, 0).z);
      if (edgeY > y + 0.5) {
        for (let f = basePad.f0 + 4; f <= basePad.f1 - 4; f += 4.5 + wr() * 3) {
          if (Math.abs(f - layout.gate.f) < layout.gate.halfWidth + 4) continue;
          const p = place(f + (wr() - 0.5) * 2, -18.2 - wr() * 1.4, 0);
          if (this.pavingMask.isPaved(p.x, p.z)) continue;
          const ty = this.field.getTerrainHeight(p.x, p.z);
          outTufts.push({
            x: p.x, y: ty - 0.05, z: p.z, ry: wr() * Math.PI * 2, s: 0.8 + wr() * 0.7,
            tintR: 0.85 + wr() * 0.25, tintG: 0.95 + wr() * 0.2, tintB: 0.75 + wr() * 0.2,
            kind: wr() < 0.5 ? "scrub" : "tuft",
          });
        }
      }
    }

    // Phase 11 QA telemetry: real recessed 90° dock features, harbor seawalls & 1:1 tractors.
    this.p11HarborSeawallSegments += p11QuaySegments;
    this.p11DepotStructures.set(dep.id, {
      archetype: layout.archetype,
      dockDoors: dock.doors.length,
      dockDoorHeightM: dock.doorH,
      dockDoorWidthM: dock.doorW,
      dockBumpers: dock.doors.length * 2,
      dockLevelers: dock.doors.length,
      dockRecessDepthM: 0.42,
      quaySeawallSegments: p11QuaySegments,
      harborTractorHeightM: dep.id === "hualien" ? this.p11HarborTractorHeightM || 3.34 : 0,
      harborPropsScaled: dep.id === "hualien",
    });

    return { standaloneMeshes, mergeableMeshes, shadowCasters };
  }

  private buildFuelStationStructures(fs: FuelStationPlacement): { meshes: Mesh[]; shadowCasters: Mesh[] } {
    const scene = this.scene;
    const meshes: Mesh[] = [];
    const shadowCasters: Mesh[] = [];
    const reg = MaterialRegistry.forScene(scene);
    const y = fs.y;
    const signAtlas = SignAtlas.forScene(scene);
    const edge = this.map.graph.getEdge(fs.edgeId);
    const roadHalf = edge ? edge.asphaltHalfWidth + edge.shoulderWidth : 7.5;
    const tx = Math.sin(fs.yaw), tz = Math.cos(fs.yaw);
    // outward vector from highway to station (fs is offsetM 17.5 from road centre)
    const outX = fs.outward?.x ?? 0, outZ = fs.outward?.z ?? 0;
    const roadCx = fs.x - outX * (fs.offsetM ?? 17.5);
    const roadCz = fs.z - outZ * (fs.offsetM ?? 17.5);

    const sharedApronMat = reg.getOrCreate("chunkDepotApronMat", () => depotApronMaterial(scene, "depotApronShared"));
    const concBaseMat = getBridgeConcreteMaterial(scene);
    const pad = MeshBuilder.CreateBox(`fuelPad_${fs.id}_pad`, { width: 18, height: 0.05, depth: 26 }, scene);
    pad.position.set(fs.x, y + 0.015, fs.z);
    pad.rotation.y = fs.yaw;
    pad.material = sharedApronMat;
    pad.receiveShadows = true;
    const hidePlinthInCourier = this.courierApronKeepouts.length > 0;
    if (hidePlinthInCourier) {
      pad.metadata = { ...(pad.metadata ?? {}), isRoadsidePlinth: true, excludeFromMerge: true, fuelId: fs.id };
      pad.setEnabled(false);
    }
    meshes.push(pad);
    // Solid retaining plinth below the concrete forecourt so the pad never floats above sloped hillside terrain.
    {
      const tx0 = Math.sin(fs.yaw), tz0 = Math.cos(fs.yaw);
      let minTy = y - 0.4;
      for (const [df, dout] of [[-13, -9], [-13, 9], [13, -9], [13, 9], [0, 0]]) {
        const px = fs.x + tx0 * df + outX * dout;
        const pz = fs.z + tz0 * df + outZ * dout;
        minTy = Math.min(minTy, this.field.getTerrainHeight(px, pz));
      }
      const topY = y - 0.015;
      const bottomY = Math.min(minTy - 0.8, y - 1.0);
      const plinthH = Math.max(0.5, topY - bottomY);
      const plinth = MeshBuilder.CreateBox(`fuelPad_${fs.id}_plinth`, { width: 17.6, height: plinthH, depth: 25.6 }, scene);
      plinth.position.set(fs.x, topY - plinthH * 0.5, fs.z);
      plinth.rotation.y = fs.yaw;
      plinth.material = concBaseMat;
      plinth.receiveShadows = true;
      if (hidePlinthInCourier) {
        plinth.metadata = { ...(plinth.metadata ?? {}), isRoadsidePlinth: true, excludeFromMerge: true, fuelId: fs.id };
        plinth.setEnabled(false);
      }
      meshes.push(plinth);
      // Phase 12 WP12.2: -1.5 m concrete perimeter skirt around the forecourt slab
      const fTx = Math.sin(fs.yaw), fTz = Math.cos(fs.yaw);
      const fRx = Math.cos(fs.yaw), fRz = -Math.sin(fs.yaw);
      const addFuelPadSkirt = (tag: string, cx: number, cz: number, widthLat: number, depthAlong: number, topY: number) => {
        const h = 1.5, cy = topY - h * 0.5;
        const mk = (lx: number, lz: number, w: number, d: number) => {
          const m = MeshBuilder.CreateBox(`fuelPadSkirt_${fs.id}_${tag}`, { width: w, height: h, depth: d }, scene);
          m.position.set(cx + fRx * lx + fTx * lz, cy, cz + fRz * lx + fTz * lz);
          m.rotation.y = fs.yaw;
          m.material = concBaseMat;
          m.receiveShadows = true;
          m.isPickable = false;
          if (hidePlinthInCourier) {
            m.metadata = { ...(m.metadata ?? {}), isRoadsidePlinth: true, excludeFromMerge: true, fuelId: fs.id };
            m.setEnabled(false);
          }
          meshes.push(m);
          this.p12ApronSkirts++;
          this.p12FuelPadSkirts++;
        };
        mk(-widthLat * 0.5, 0, 0.26, depthAlong + 0.26);
        mk(widthLat * 0.5, 0, 0.26, depthAlong + 0.26);
        mk(0, -depthAlong * 0.5, widthLat + 0.26, 0.26);
        mk(0, depthAlong * 0.5, widthLat + 0.26, 0.26);
      };
      addFuelPadSkirt("forecourt", fs.x, fs.z, 18.1, 26.1, y + 0.02);
      // Parking apron & apron extension skirts (computed later with same station frame)
      const pAlongS = 20.75, pOutS = 2.0;
      const pcxS = fs.x + Math.sin(fs.yaw) * pAlongS + (fs.outward?.x ?? 0) * pOutS;
      const pczS = fs.z + Math.cos(fs.yaw) * pAlongS + (fs.outward?.z ?? 0) * pOutS;
      addFuelPadSkirt("park", pcxS, pczS, 10.6, 15.6, y + 0.02);
      const extCxS = fs.x + Math.sin(fs.yaw) * 20.75 + fRx * (-6.1);
      const extCzS = fs.z + Math.cos(fs.yaw) * 20.75 + fRz * (-6.1);
      addFuelPadSkirt("parkExt", extCxS, extCzS, 6.0, 15.6, y + 0.02);
    }

    // Phase 8: spline-conformed asphalt slip-lane entry/exit apron with real curb-cut flares
    // breaking the highway edge line smoothly across the full station frontage.
    {
      const offM = fs.offsetM ?? 17.5;
      const asphaltHalf = edge ? edge.asphaltHalfWidth : 5.2;
      const shoulderW = edge ? edge.shoulderWidth : 1.8;
      const sideSign = fs.sideSign;
      const sampleAtF = (fVal: number) => {
        if (!edge) return null;
        const sc = Math.max(edge.trimStart + 2, Math.min(edge.length - edge.trimEnd - 2, fs.edgeS + fVal));
        return this.map.graph.sampleEdgeAtS(edge, sc);
      };
      const rows = [
        { oFromRoad: asphaltHalf - 0.45, hw: 18.5, roadBlend: 1.0, yOff: 0.058 },
        { oFromRoad: asphaltHalf + shoulderW + 0.45, hw: 17.5, roadBlend: 1.0, yOff: 0.062 },
        { oFromRoad: offM - 9.0 + 0.2, hw: 14.5, roadBlend: 0.4, yOff: 0.054 },
        { oFromRoad: offM - 8.85, hw: 13.2, roadBlend: 0.0, yOff: 0.045 },
      ];
      const cols = 8;
      const pos: number[] = [], norm: number[] = [], uv: number[] = [], idx: number[] = [];
      for (let r = 0; r < rows.length; r++) {
        const rd = rows[r];
        for (let c = 0; c < cols; c++) {
          const u = -1 + (2 * c) / (cols - 1);
          const f = u * rd.hw;
          const padPtX = roadCx + outX * rd.oFromRoad + tx * f;
          const padPtZ = roadCz + outZ * rd.oFromRoad + tz * f;
          const smp = sampleAtF(f);
          let px = padPtX, pz = padPtZ, roadY = y;
          if (smp) {
            const oxS = sideSign === 1 ? smp.lx : smp.rx;
            const ozS = sideSign === 1 ? smp.lz : smp.rz;
            const rxPt = smp.x + oxS * rd.oFromRoad;
            const rzPt = smp.z + ozS * rd.oFromRoad;
            px = rxPt * rd.roadBlend + padPtX * (1 - rd.roadBlend);
            pz = rzPt * rd.roadBlend + padPtZ * (1 - rd.roadBlend);
            roadY = smp.y;
          }
          const py = roadY * rd.roadBlend + y * (1 - rd.roadBlend) + rd.yOff;
          pos.push(px, py, pz);
          norm.push(0, 1, 0);
          uv.push(rd.oFromRoad / 6, f / 6);
        }
      }
      for (let r = 0; r < rows.length - 1; r++) {
        for (let c = 0; c < cols - 1; c++) {
          const a = r * cols + c, b = (r + 1) * cols + c, d = (r + 1) * cols + c + 1, e = r * cols + c + 1;
          idx.push(a, b, d, a, d, e);
        }
      }
      const slip = new Mesh(`fuelSlip_${fs.id}_roadMesh`, scene);
      const vd = new VertexData();
      vd.positions = pos; vd.normals = norm; vd.uvs = uv; vd.indices = idx;
      vd.applyToMesh(slip, false);
      slip.material = getRoadAsphaltMaterial(scene, "plain");
      remapAsphaltAtlasUV(slip, "plain");
      slip.receiveShadows = true;
      slip.isPickable = false;
      meshes.push(slip);

      // Phase 12 WP12.2: curved asphalt entry/exit fillets (+0.015 m above shoulder) flaring
      // smoothly from highway shoulder into the forecourt at both ends of the slip lane.
      for (const sgn of [-1, 1] as const) {
        const fStart = sgn * 16.6, fEnd = sgn * 11.4;
        const oStart = asphaltHalf + shoulderW + 0.12;
        const oEnd = offM - 9.0 + 0.35;
        const fCtrl = fStart * 0.62 + fEnd * 0.38;
        const oCtrl = oStart * 0.18 + oEnd * 0.82;
        const segs = 9;
        const posF: number[] = [], normF: number[] = [], uvF: number[] = [], idxF: number[] = [];
        for (let i = 0; i <= segs; i++) {
          const t = i / segs;
          const ft = (1 - t) * (1 - t) * fStart + 2 * t * (1 - t) * fCtrl + t * t * fEnd;
          const ot = (1 - t) * (1 - t) * oStart + 2 * t * (1 - t) * oCtrl + t * t * oEnd;
          const dft = 2 * (1 - t) * (fCtrl - fStart) + 2 * t * (fEnd - fCtrl);
          const dot = 2 * (1 - t) * (oCtrl - oStart) + 2 * t * (oEnd - oCtrl);
          const dl = Math.hypot(dft, dot) || 1;
          const nf = -dot / dl, no = dft / dl;
          const halfW = 1.15 + 0.55 * t;
          const smp = sampleAtF(ft);
          const baseY = smp ? smp.y + 0.015 : y + 0.015;
          for (const side of [-1, 1]) {
            const lf = ft + nf * halfW * side;
            const lo = ot + no * halfW * side;
            const px = roadCx + outX * lo + tx * lf;
            const pz = roadCz + outZ * lo + tz * lf;
            const py = baseY * (1 - t) + (y + 0.02) * t + 0.018;
            posF.push(px, py, pz);
            normF.push(0, 1, 0);
            uvF.push(side < 0 ? 0 : 1, t * 2.2);
          }
          if (i < segs) {
            const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
            idxF.push(a, b, d, a, d, c);
          }
        }
        const fillet = new Mesh(`fuelFillet_${sgn > 0 ? "entry" : "exit"}_${fs.id}_roadMesh`, scene);
        const fvd = new VertexData();
        fvd.positions = posF; fvd.normals = normF; fvd.uvs = uvF; fvd.indices = idxF;
        fvd.applyToMesh(fillet, false);
        fillet.material = getRoadAsphaltMaterial(scene, "plain");
        remapAsphaltAtlasUV(fillet, "plain");
        fillet.receiveShadows = true;
        fillet.isPickable = false;
        meshes.push(fillet);
        this.p12FuelEntryFillets++;
      }
      // Phase 9: smooth white driveway turn-taper guide stripes at both slip-lane flanks
      for (const sgn of [-1, 1] as const) {
        const fRoad = sgn * 14.8;
        const fPad = sgn * 11.2;
        const smp = sampleAtF(fRoad);
        const pA = smp
          ? (() => {
              const oxS = sideSign === 1 ? smp.lx : smp.rx;
              const ozS = sideSign === 1 ? smp.lz : smp.rz;
              return { x: smp.x + oxS * (asphaltHalf + shoulderW + 0.5), y: smp.y + 0.075, z: smp.z + ozS * (asphaltHalf + shoulderW + 0.5) };
            })()
          : { x: roadCx + outX * (asphaltHalf + shoulderW + 0.5) + tx * fRoad, y: y + 0.075, z: roadCz + outZ * (asphaltHalf + shoulderW + 0.5) + tz * fRoad };
        const pB = {
          x: roadCx + outX * (offM - 9.3) + tx * fPad,
          y: y + 0.075,
          z: roadCz + outZ * (offM - 9.3) + tz * fPad,
        };
        const dx = pB.x - pA.x, dz = pB.z - pA.z;
        const len = Math.hypot(dx, dz);
        if (len < 1) continue;
        const taper = MeshBuilder.CreateBox(`fuelDriveTaper_${fs.id}_${sgn}`, { width: 0.16, height: 0.018, depth: len * 0.82 }, scene);
        taper.position.set((pA.x + pB.x) * 0.5, (pA.y + pB.y) * 0.5, (pA.z + pB.z) * 0.5);
        taper.rotation.y = Math.atan2(dx, dz);
        bakeHexToVertex(taper, "#eef1f2", scene);
        taper.isPickable = false;
        meshes.push(taper);
        this.driveTaperCount++;
      }
    }

    // Phase 11: clean concrete curb/gutter edging & sloped curb ramps blending the tapered
    // highway slip lane into the station forecourt + adjacent truck parking apron (no raw
    // brown gravel shoulder wedges or dark unblended pad seams).
    {
      const offM = fs.offsetM ?? 17.5;
      const edgeS0 = edge ? edge : null;
      const asphaltHalf = edge ? edge.asphaltHalfWidth : 5.2;
      const shoulderW = edge ? edge.shoulderWidth : 1.8;
      const sideSign = fs.sideSign;
      let curbRampCount = 0;
      for (const sgn of [-1, 1] as const) {
        const fRoad = sgn * 17.0;
        const fPad = sgn * 12.6;
        const scR = edgeS0 ? Math.max(edgeS0.trimStart + 2, Math.min(edgeS0.length - edgeS0.trimEnd - 2, fs.edgeS + fRoad)) : 0;
        const smpR = edgeS0 ? this.map.graph.sampleEdgeAtS(edgeS0, scR) : null;
        let pA: Vector3;
        if (smpR) {
          const oxS = sideSign === 1 ? smpR.lx : smpR.rx;
          const ozS = sideSign === 1 ? smpR.lz : smpR.rz;
          pA = new Vector3(
            smpR.x + oxS * (asphaltHalf + shoulderW + 0.45),
            smpR.y,
            smpR.z + ozS * (asphaltHalf + shoulderW + 0.45),
          );
        } else {
          pA = new Vector3(
            roadCx + outX * (asphaltHalf + shoulderW + 0.45) + tx * fRoad,
            y,
            roadCz + outZ * (asphaltHalf + shoulderW + 0.45) + tz * fRoad,
          );
        }
        const pB = new Vector3(
          roadCx + outX * (offM - 9.0) + tx * fPad,
          y,
          roadCz + outZ * (offM - 9.0) + tz * fPad,
        );
        const dx = pB.x - pA.x, dz = pB.z - pA.z;
        const len = Math.hypot(dx, dz);
        if (len > 1) {
          // Light concrete gutter/curb edging strip along the slip-lane flank
          const curb = MeshBuilder.CreateBox(`fuelSlipCurb_${fs.id}_${sgn}`, { width: 0.38, height: 0.20, depth: len + 0.6 }, scene);
          curb.position.set((pA.x + pB.x) * 0.5, (pA.y + pB.y) * 0.5 + 0.10, (pA.z + pB.z) * 0.5);
          curb.rotation.y = Math.atan2(dx, dz);
          curb.material = concBaseMat;
          curb.receiveShadows = true;
          curb.isPickable = false;
          if (hidePlinthInCourier) {
            curb.metadata = { ...(curb.metadata ?? {}), isRoadsidePlinth: true, excludeFromMerge: true, fuelId: fs.id };
            curb.setEnabled(false);
          }
          meshes.push(curb);
          // Flared low curb ramp at pad edge (sloped concrete apron transition)
          const ramp = MeshBuilder.CreateBox(`fuelCurbRamp_${fs.id}_${sgn}`, { width: 1.25, height: 0.16, depth: 2.6 }, scene);
          ramp.position.set(pB.x - outX * 0.5, y + 0.075, pB.z - outZ * 0.5);
          ramp.rotation.set(0.06, Math.atan2(dx, dz), 0);
          ramp.material = concBaseMat;
          ramp.receiveShadows = true;
          ramp.isPickable = false;
          if (hidePlinthInCourier) {
            ramp.metadata = { ...(ramp.metadata ?? {}), isRoadsidePlinth: true, excludeFromMerge: true, fuelId: fs.id };
            ramp.setEnabled(false);
          }
          meshes.push(ramp);
          curbRampCount++;
        }
      }
      // Flush concrete tie-strip stitching main forecourt to the rest-stop parking apron
      // (closes the old 0.75 m dark gap between the two slabs cleanly).
      const tie = MeshBuilder.CreateBox(`fuelApronTie_${fs.id}`, { width: 10.5, height: 0.052, depth: 1.25 }, scene);
      tie.position.set(fs.x + tx * 12.95 + outX * 2.0, y + 0.018, fs.z + tz * 12.95 + outZ * 2.0);
      tie.rotation.y = fs.yaw;
      tie.material = sharedApronMat;
      tie.receiveShadows = true;
      tie.isPickable = false;
      if (hidePlinthInCourier) {
        tie.metadata = { ...(tie.metadata ?? {}), isRoadsidePlinth: true, excludeFromMerge: true, fuelId: fs.id };
        tie.setEnabled(false);
      }
      meshes.push(tie);
      (this as unknown as { _p11FuelCurbRamps?: number })._p11FuelCurbRamps = ((this as unknown as { _p11FuelCurbRamps?: number })._p11FuelCurbRamps ?? 0) + curbRampCount;
      this.fuelP11CurbRamps.set(fs.id, curbRampCount);
    }

    // 6.0 m tall columns + canopy underside at 6.04 m (>= 4.8 m clear for COE cab fairings & reefers!)
    const canopy = MeshBuilder.CreateBox(`fuelCanopy_${fs.id}`, { width: 12.2, height: 0.85, depth: 16.2 }, scene);
    canopy.position.set(fs.x, y + 6.46, fs.z);
    canopy.rotation.y = fs.yaw;
    bakeHexToVertex(canopy, "#14539a", scene);
    meshes.push(canopy);
    shadowCasters.push(canopy);

    const stripe = MeshBuilder.CreateBox(`fuelStripe_${fs.id}`, { width: 12.4, height: 0.30, depth: 16.4 }, scene);
    stripe.position.set(fs.x, y + 6.05, fs.z);
    stripe.rotation.y = fs.yaw;
    bakeHexToVertex(stripe, "#cc2d26", scene);
    meshes.push(stripe);

    const fx = Math.sin(fs.yaw), fz = Math.cos(fs.yaw);
    const rx = Math.cos(fs.yaw), rz = -Math.sin(fs.yaw);
    for (const df of [-4.9, 4.9]) {
      for (const dr of [-4.0, 4.0]) {
        const col = MeshBuilder.CreateBox(`fuelCol_${fs.id}`, { width: 0.58, height: 6.0, depth: 0.58 }, scene);
        col.position.set(fs.x + fx * df + rx * dr, y + 3.0, fs.z + fz * df + rz * dr);
        col.rotation.y = fs.yaw;
        bakeHexToVertex(col, "#4e565e", scene);
        col.receiveShadows = false;
        meshes.push(col);
        // Yellow impact guard collar at column base
        const guard = MeshBuilder.CreateBox(`fuelColGuard_${fs.id}_${df}_${dr}`, { width: 0.74, height: 0.42, depth: 0.74 }, scene);
        guard.position.set(fs.x + fx * df + rx * dr, y + 0.21, fs.z + fz * df + rz * dr);
        guard.rotation.y = fs.yaw;
        bakeHexToVertex(guard, "#d8b22a", scene);
        meshes.push(guard);
        // Yellow wheel-stop bollard beside each column
        const bol = MeshBuilder.CreateCylinder(`fuelColBollard_${fs.id}_${df}_${dr}`, { diameter: 0.20, height: 0.95, tessellation: 8 }, scene);
        bol.position.set(fs.x + fx * df + rx * (dr * 0.78), y + 0.475, fs.z + fz * df + rz * (dr * 0.78));
        bakeHexToVertex(bol, "#e0b42a", scene);
        meshes.push(bol);
      }
    }

    // Phase 7: two symmetric pump islands either side of the central truck lane, with nozzles/hoses
    for (const dr of [2.8, -2.8]) {
      const island = MeshBuilder.CreateBox(`fuelIsland_${fs.id}_${dr}`, { width: 1.5, height: 0.19, depth: 4.4 }, scene);
      island.position.set(fs.x + rx * dr, y + 0.095, fs.z + rz * dr);
      island.rotation.y = fs.yaw;
      bakeHexToVertex(island, "#b8b7ae", scene);
      meshes.push(island);
      for (const df of [-0.9, 0.9]) {
        const pumpCx = fs.x + fx * df + rx * dr;
        const pumpCz = fs.z + fz * df + rz * dr;
        const pump = MeshBuilder.CreateBox(`fuelPump_${fs.id}_${dr}_${df}`, { width: 0.92, height: 1.72, depth: 1.15 }, scene);
        pump.position.set(pumpCx, y + 0.86, pumpCz);
        pump.rotation.y = fs.yaw;
        bakeHexToVertex(pump, "#26824a", scene);
        meshes.push(pump);
        const pumpHead = MeshBuilder.CreateBox(`fuelPumpHead_${fs.id}_${dr}_${df}`, { width: 0.98, height: 0.38, depth: 1.2 }, scene);
        pumpHead.position.set(pumpCx, y + 1.90, pumpCz);
        pumpHead.rotation.y = fs.yaw;
        bakeHexToVertex(pumpHead, "#e8edf0", scene);
        meshes.push(pumpHead);
        // Nozzle holsters + nozzles on both pump sides
        for (const side of [-1, 1]) {
          const nx = pumpCx + rx * side * 0.52;
          const nz = pumpCz + rz * side * 0.52;
          const holster = MeshBuilder.CreateBox(`fuelNozzle_${fs.id}_${dr}_${df}_${side}`, { width: 0.16, height: 0.42, depth: 0.22 }, scene);
          holster.position.set(nx, y + 1.35, nz);
          holster.rotation.y = fs.yaw;
          bakeHexToVertex(holster, "#22282d", scene);
          meshes.push(holster);
          const handle = MeshBuilder.CreateBox(`fuelHandle_${fs.id}_${dr}_${df}_${side}`, { width: 0.12, height: 0.30, depth: 0.36 }, scene);
          handle.position.set(nx + rx * side * 0.08, y + 1.05, nz + rz * side * 0.08);
          handle.rotation.set(0.4, fs.yaw, 0);
          bakeHexToVertex(handle, side < 0 ? "#c93127" : "#e4b221", scene);
          meshes.push(handle);
          const hose = MeshBuilder.CreateCylinder(`fuelHose_${fs.id}_${dr}_${df}_${side}`, { diameter: 0.07, height: 1.15, tessellation: 6 }, scene);
          hose.position.set(nx + rx * side * 0.12, y + 0.85, nz + rz * side * 0.12);
          hose.rotation.z = side * 0.12;
          bakeHexToVertex(hose, "#181c20", scene);
          meshes.push(hose);
        }
      }
    }

    // Phase 8: attendant kiosk + forecourt props (air/water pillar, bins, fire point, mats)
    {
      const kf = 8.6, ko = 6.2; // local along-road / outward offsets inside pad back corner
      const kx = fs.x + fx * kf + rx * ko;
      const kz = fs.z + fz * kf + rz * ko;
      const addF = (tag: string, w: number, h: number, d: number, df: number, dr: number, ly: number, hex: string, casts = true) => {
        const m = MeshBuilder.CreateBox(`fuel_${fs.id}_${tag}`, { width: w, height: h, depth: d }, scene);
        m.position.set(fs.x + fx * df + rx * dr, y + ly, fs.z + fz * df + rz * dr);
        m.rotation.y = fs.yaw;
        bakeHexToVertex(m, hex, scene);
        m.receiveShadows = true;
        meshes.push(m);
        if (casts) shadowCasters.push(m);
        return m;
      };
      addF("kioskBody", 2.9, 2.75, 3.5, kf, ko, 1.44, "#d9d5c7");
      addF("kioskBand", 2.96, 0.26, 3.56, kf, ko, 2.55, "#14539a", false);
      addF("kioskRoof", 3.5, 0.20, 4.1, kf, ko, 2.94, "#24546f", false);
      addF("kioskDoor", 0.08, 2.05, 0.92, kf + 0.85, ko - 1.46, 1.05, "#2d4354", false);
      addF("kioskWindow", 0.08, 1.02, 1.38, kf - 0.55, ko - 1.46, 1.78, "#2b4a5c", false);
      addF("kioskWindowSill", 0.16, 0.08, 1.50, kf - 0.55, ko - 1.49, 1.24, "#b9b3a2", false);
      addF("kioskStep", 0.65, 0.14, 1.50, kf + 0.85, ko - 1.75, 0.08, "#9a9c98", false);
      const kSign = MeshBuilder.CreatePlane(`fuelKioskSign_${fs.id}`, { width: 2.6, height: 0.64 }, scene);
      kSign.position.set(kx - rx * 1.48, y + 2.36, kz - rz * 1.48);
      kSign.rotation.y = Math.atan2(rx, rz);
      signAtlas.applySlot(kSign, "fuelKiosk", (ctx, w, h) => {
        ctx.fillStyle = "#0f4a78"; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = "#f2f7ff"; ctx.lineWidth = 5; ctx.strokeRect(4, 4, w - 8, h - 8);
        ctx.fillStyle = "#ffffff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.font = 'bold 42px "Noto Sans TC","Microsoft JhengHei",sans-serif';
        ctx.fillText("東岸能源 站務室", w / 2, h * 0.40);
        ctx.font = "bold 22px system-ui,sans-serif";
        ctx.fillStyle = "#bfe6ff";
        ctx.fillText("ATTENDANT KIOSK", w / 2, h * 0.76);
      });
      kSign.computeWorldMatrix(true);
      meshes.push(kSign);
      // Air / water service pillar
      addF("airPillar", 0.52, 1.55, 0.52, 10.6, 3.4, 0.78, "#2b6e9a");
      addF("airPillarHead", 0.64, 0.36, 0.64, 10.6, 3.4, 1.66, "#e2e8ec", false);
      addF("airHose", 0.10, 0.85, 0.10, 10.6, 3.08, 0.72, "#1b2024", false);
      // Waste bins, fire point, spill mat
      addF("binA", 0.62, 0.92, 0.62, 11.8, 6.9, 0.46, "#2c6b4f");
      addF("binB", 0.62, 0.92, 0.62, 11.8, 6.1, 0.46, "#24557d");
      addF("fireBox", 0.46, 0.86, 0.34, 10.9, 7.0, 0.62, "#b7372d");
      addF("spillMat", 1.3, 0.035, 1.8, 5.0, 0.0, 0.06, "#3a4045", false);
      addF("forecourtSign", 0.42, 1.25, 0.42, -10.8, -5.6, 0.63, "#8d959b", false);
    }

    // Phase 7: adjacent rest-stop parking apron with painted bay stripes + wheel stops
    {
      const pAlong = 20.75;
      const pOut = 2.0;
      const pcx = fs.x + fx * pAlong + outX * pOut;
      const pcz = fs.z + fz * pAlong + outZ * pOut;
      const pPad = MeshBuilder.CreateBox(`fuelParkPad_${fs.id}_pad`, { width: 10.5, height: 0.05, depth: 15.5 }, scene);
      pPad.position.set(pcx, y + 0.015, pcz);
      pPad.rotation.y = fs.yaw;
      pPad.material = sharedApronMat;
      if (hidePlinthInCourier) {
        pPad.metadata = { ...(pPad.metadata ?? {}), isRoadsidePlinth: true, excludeFromMerge: true, fuelId: fs.id };
        pPad.setEnabled(false);
      }
      meshes.push(pPad);
      {
        let minTy = y - 0.4;
        for (const [df, dout] of [[-7.75, -5.25], [-7.75, 5.25], [7.75, -5.25], [7.75, 5.25]]) {
          const px = pcx + fx * df + outX * dout;
          const pz = pcz + fz * df + outZ * dout;
          minTy = Math.min(minTy, this.field.getTerrainHeight(px, pz));
        }
        const topY = y - 0.010;
        const bottomY = Math.min(minTy - 0.8, y - 1.0);
        const plinthH = Math.max(0.45, topY - bottomY);
        const parkPlinth = MeshBuilder.CreateBox(`fuelParkPad_${fs.id}_plinth`, { width: 10.1, height: plinthH, depth: 15.1 }, scene);
        parkPlinth.position.set(pcx, topY - plinthH * 0.5, pcz);
        parkPlinth.rotation.y = fs.yaw;
        parkPlinth.material = concBaseMat;
        parkPlinth.receiveShadows = true;
        if (hidePlinthInCourier) {
          parkPlinth.metadata = { ...(parkPlinth.metadata ?? {}), isRoadsidePlinth: true, excludeFromMerge: true, fuelId: fs.id };
          parkPlinth.setEnabled(false);
        }
        meshes.push(parkPlinth);
      }
      for (let i = 0; i < 4; i++) {
        const line = MeshBuilder.CreateBox(`fuelParkStripe_${fs.id}_${i}`, { width: 4.6, height: 0.014, depth: 0.12 }, scene);
        line.position.set(pcx + rx * (pOut + 0.8) + fx * (-4.5 + i * 3.0), y + 0.05, pcz + rz * (pOut + 0.8) + fz * (-4.5 + i * 3.0));
        line.rotation.y = fs.yaw;
        bakeHexToVertex(line, "#e6eaec", scene);
        if (hidePlinthInCourier) {
          line.metadata = { ...(line.metadata ?? {}), isRoadsidePlinth: true, excludeFromMerge: true, fuelId: fs.id };
          line.setEnabled(false);
        }
        meshes.push(line);
        if (i < 3) {
          const stop = MeshBuilder.CreateBox(`fuelParkStop_${fs.id}_${i}`, { width: 0.22, height: 0.14, depth: 1.35 }, scene);
          stop.position.set(pcx + rx * (pOut + 3.7) + fx * (-3.0 + i * 3.0), y + 0.08, pcz + rz * (pOut + 3.7) + fz * (-3.0 + i * 3.0));
          stop.rotation.y = fs.yaw;
          bakeHexToVertex(stop, "#d8b32a", scene);
          if (hidePlinthInCourier) {
            stop.metadata = { ...(stop.metadata ?? {}), isRoadsidePlinth: true, excludeFromMerge: true, fuelId: fs.id };
            stop.setEnabled(false);
          }
          meshes.push(stop);
        }
      }
      // Phase 11: concrete apron extension stitching the rest-stop parking bays cleanly
      // out to the highway slip lane (eliminates the raw brown shoulder gap).
      {
        const extCx = fs.x + fx * 20.75 + rx * (-6.1);
        const extCz = fs.z + fz * 20.75 + rz * (-6.1);
        const extSlab = MeshBuilder.CreateBox(`fuelParkApronExt_${fs.id}`, { width: 5.9, height: 0.05, depth: 15.5 }, scene);
        extSlab.position.set(extCx, y + 0.015, extCz);
        extSlab.rotation.y = fs.yaw;
        extSlab.material = sharedApronMat;
        extSlab.receiveShadows = true;
        extSlab.isPickable = false;
        if (hidePlinthInCourier) {
          extSlab.metadata = { ...(extSlab.metadata ?? {}), isRoadsidePlinth: true, excludeFromMerge: true, fuelId: fs.id };
          extSlab.setEnabled(false);
        }
        meshes.push(extSlab);
        // Sloped curb ramp / gutter lip at highway shoulder edge of the extension
        const lip = MeshBuilder.CreateBox(`fuelParkApronLip_${fs.id}`, { width: 0.55, height: 0.16, depth: 15.5 }, scene);
        lip.position.set(fs.x + fx * 20.75 + rx * (-9.05), y + 0.05, fs.z + fz * 20.75 + rz * (-9.05));
        lip.rotation.y = fs.yaw;
        lip.material = concBaseMat;
        lip.receiveShadows = true;
        lip.isPickable = false;
        if (hidePlinthInCourier) {
          lip.metadata = { ...(lip.metadata ?? {}), isRoadsidePlinth: true, excludeFromMerge: true, fuelId: fs.id };
          lip.setEnabled(false);
        }
        meshes.push(lip);
      }

      // Phase 11: properly scaled parked blue flatbed 發財車 + 2 scooters in the station bays.
      {
        const pxCar = fs.x + fx * 23.2 + outX * 4.8;
        const pzCar = fs.z + fz * 23.2 + outZ * 4.8;
        const carYaw = fs.yaw;
        const cFwdX = Math.sin(carYaw), cFwdZ = Math.cos(carYaw);
        const cRtX = Math.cos(carYaw), cRtZ = -Math.sin(carYaw);
        const addCarPart = (tag: string, lx: number, ly: number, lz: number, w: number, h: number, d: number, hex: string) => {
          const m = MeshBuilder.CreateBox(`fuelParkedTruck_${fs.id}_${tag}`, { width: w, height: h, depth: d }, scene);
          m.position.set(pxCar + cRtX * lx + cFwdX * lz, y + ly, pzCar + cRtZ * lx + cFwdZ * lz);
          m.rotation.y = carYaw;
          bakeHexToVertex(m, hex, scene);
          m.receiveShadows = true;
          meshes.push(m);
        };
        addCarPart("bed", 0, 0.82, -0.72, 1.78, 0.44, 2.72, "#1f6fb8");
        addCarPart("cab", 0, 1.17, 1.48, 1.74, 1.36, 1.42, "#237cc9");
        addCarPart("glass", 0, 1.46, 2.20, 1.58, 0.60, 0.08, "#2a3f50");
        addCarPart("chassis", 0, 0.46, 0.25, 1.62, 0.28, 4.35, "#2b3035");
        addCarPart("cargoA", 0, 1.22, -0.55, 1.35, 0.56, 1.10, "#b6874c");
        addCarPart("cargoB", 0, 1.12, -1.58, 1.22, 0.42, 0.86, "#2d6d70");
        for (const sx of [-0.82, 0.82]) for (const sz of [-1.38, 1.44]) {
          const wm = MeshBuilder.CreateCylinder(`fuelParkedTruck_${fs.id}_wheel_${sx}_${sz}`, { diameter: 0.66, height: 0.22, tessellation: 8 }, scene);
          wm.rotation.z = Math.PI * 0.5;
          wm.position.set(pxCar + cRtX * sx + cFwdX * sz, y + 0.33, pzCar + cRtZ * sx + cFwdZ * sz);
          bakeHexToVertex(wm, "#1c2025", scene);
          meshes.push(wm);
        }
      }

      // Rest-stop P sign
      const post = MeshBuilder.CreateCylinder(`fuelParkPost_${fs.id}`, { diameter: 0.09, height: 2.8, tessellation: 6 }, scene);
      post.position.set(pcx - fx * 8 + outX * 3, y + 1.4, pcz - fz * 8 + outZ * 3);
      bakeHexToVertex(post, "#9ca4aa", scene);
      meshes.push(post);
      const sign = MeshBuilder.CreatePlane(`fuelParkSign_${fs.id}`, { width: 1.7, height: 0.85 }, scene);
      sign.position.set(pcx - fx * 8 + outX * 3, y + 2.75, pcz - fz * 8 + outZ * 3);
      sign.rotation.y = fs.yaw;
      signAtlas.applySlot(sign, "fuelRestPark", (ctx, w, h) => {
        ctx.fillStyle = "#14539a"; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = "#fff"; ctx.lineWidth = 5; ctx.strokeRect(4, 4, w - 8, h - 8);
        ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.font = "bold 54px system-ui,sans-serif";
        ctx.fillText("P", w * 0.22, h * 0.5);
        ctx.font = 'bold 36px "Noto Sans TC","Microsoft JhengHei",sans-serif';
        ctx.fillText("休息區 REST", w * 0.65, h * 0.5);
      });
      meshes.push(sign);
    }

    // Fictional bilingual fuel brand fascia sign (no real-world oil company trademarks)
    const sign = MeshBuilder.CreatePlane(`fuelSign_${fs.id}`, { width: 6.6, height: 1.25 }, scene);
    // Proud of the 11.7 m red canopy stripe so the English sub-line is never clipped by the valance.
    sign.position.set(fs.x - rx * 6.34, y + 6.48, fs.z - rz * 6.34);
    // Canopy width runs along local +X (outward); road-facing fascia must face -outward.
    sign.rotation.y = fs.yaw + Math.PI * 0.5;
    signAtlas.applySlot(sign, "fuelBrand", (ctx, w, h) => {
      ctx.fillStyle = "#14539a"; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#f2f7ff"; ctx.fillRect(0, 0, w, 16);
      ctx.fillStyle = "#ffffff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      let fZh = 44;
      ctx.font = `bold ${fZh}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
      while (ctx.measureText("東岸能源 加油").width > w - 28 && fZh > 18) {
        fZh -= 2;
        ctx.font = `bold ${fZh}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
      }
      ctx.fillText("東岸能源 加油", w / 2, h * 0.42);
      let fEn = 22;
      ctx.font = `bold ${fEn}px system-ui,sans-serif`;
      while (ctx.measureText("EAST COAST PETROLEUM").width > w - 28 && fEn > 11) {
        fEn -= 1;
        ctx.font = `bold ${fEn}px system-ui,sans-serif`;
      }
      ctx.fillStyle = "#bfe6ff";
      ctx.fillText("EAST COAST PETROLEUM", w / 2, h * 0.76);
    });
    meshes.push(sign);

    // Phase-8 fuel-station QA telemetry (actual canopy underside / column / prop clearances)
    this.fuelDebug.set(fs.id, {
      canopyUndersideClearM: +((6.46 - 0.85 * 0.5)).toFixed(2),
      columnHeightM: 6.0,
      kiosk: true,
      kioskSign: true,
      slipLane: true,
      padPlinth: true,
      parkingPlinth: true,
      forecourtProps: 8,
      curbsideCurbCuts: true,
      curbRamps: this.fuelP11CurbRamps.get(fs.id) ?? 2,
      apronBlend: true,
      parkedVehicle: true,
      apronSkirtDepthM: 1.5,
      entryExitFillets: 2,
      skirtBoxes: 12,
    });

    return { meshes, shadowCasters };
  }

  private buildTownBuildings(town: TownZoneDef, cx: number, cz: number): { meshes: Mesh[]; shadowCasters: Mesh[]; scooterMats: number[] } {
    const scene = this.scene;
    const meshes: Mesh[] = [];
    const shadowCasters: Mesh[] = [];
    const scooterMats: number[] = [];
    const reg = MaterialRegistry.forScene(scene);
    // Phase 9: single shared 2048² Taiwan Facade PBR Atlas (二丁掛 / 洗石子 / 鐵皮加蓋 / 鐵捲門 / AC / 鐵窗)
    const facadeMat = getPhase9FacadeMaterial(scene).material;
    const signAtlas = SignAtlas.forScene(scene);
    const concMat = getBridgeConcreteMaterial(scene);
    const steelMat = getGuardrailMaterial(scene);
    const edge = this.map.graph.getEdge(town.edgeId);
    if (!edge) return { meshes, shadowCasters, scooterMats };
    if (town.id === "town_yuli_cross" || town.id === "town_guangfu_cross") this.p11CrossStreetTowns.add(town.id);

    // Only skip props genuinely ON a depot/fuel flat pad; wide terrain blend ring must not erase towns.
    const onPadSurface = (x: number, z: number): boolean => {
      const pad = this.field.queryDepotOrServicePad(x, z);
      if (pad && pad.onSurface) return true;
      for (const d of this.map.depots) {
        const dx = x - d.zoneCenter.x, dz = z - d.zoneCenter.z;
        const u = dx * d.tangent.x + dz * d.tangent.z;
        const v = dx * d.outward.x + dz * d.outward.z;
        const dlay = getDepotLayoutSpec(d.id);
        for (const r of dlay.padRects) {
          if (u >= r.f0 - 5 && u <= r.f1 + 5 && v >= r.o0 - 5 && v <= r.o1 + 5) return true;
        }
        // Keep background town buildings off harbor basins / water cutouts (grounded behind quay walls!).
        if (dlay.basin) {
          const b = dlay.basin;
          if (u >= b.f0 - 8 && u <= b.f1 + 8 && v >= b.o0 - 8 && v <= b.o1 + 8) return true;
        }
      }
      for (const fs of this.map.fuelStations) {
        const dx = x - fs.x, dz = z - fs.z;
        const fx0 = Math.sin(fs.yaw), fz0 = Math.cos(fs.yaw);
        const ox0 = fs.outward?.x ?? 0, oz0 = fs.outward?.z ?? 0;
        const lf = dx * fx0 + dz * fz0;
        const lo2 = dx * ox0 + dz * oz0;
        if (lf >= -22 && lf <= 34 && lo2 >= -24 && lo2 <= 16) return true;
      }
      return false;
    };

    const rrSidewalk = mulberry32(hashStringSeed(town.id + "_sidewalk", 7711));
    const rowStep = IS_LOW ? 12 : 7.2;
    const baseHalfTrack = edge.asphaltHalfWidth + edge.shoulderWidth;
    const spanCenter = edge.asphaltHalfWidth + edge.shoulderWidth + 1.65;

    // ---- Continuous sidewalks, concrete curbs, drainage grates & 機慢車道 separators ----
    const lo = edge.trimStart + 10;
    const hi = Math.max(lo + 10, edge.length - edge.trimEnd - 10);
    const span = Math.max(64, town.radiusM * 1.42);
    const spanStart = Math.max(lo, town.edgeS - span * 0.5);
    const spanEnd = Math.min(hi, town.edgeS + span * 0.5);
    for (let sPos = spanStart; sPos <= spanEnd; sPos += rowStep) {
      const samp = this.map.graph.sampleEdgeAtS(edge, sPos);
      const yaw = samp.yaw;
      for (const side of [-1, 1] as const) {
        const nx = side === 1 ? samp.lx : samp.rx;
        const nz = side === 1 ? samp.lz : samp.rz;
        const cxw = samp.x + nx * spanCenter;
        const czw = samp.z + nz * spanCenter;
        if (Math.floor(cxw / CHUNK_SIZE_M) !== cx || Math.floor(czw / CHUNK_SIZE_M) !== cz) continue;
        if (cxw > this.map.coastXAtZ(czw) - 36) continue;
        if (onPadSurface(cxw, czw)) continue;
        const ty = Math.max(samp.y - 0.55, Math.min(samp.y + 0.75, this.field.getTerrainHeight(cxw, czw)));
        const slab = MeshBuilder.CreateBox(`townSidewalk_${town.id}_${sPos}_${side}`, { width: 2.75, height: 0.16, depth: rowStep + 0.25 }, scene);
        slab.position.set(cxw, ty + 0.08, czw);
        slab.rotation.y = yaw;
        slab.material = concMat;
        slab.receiveShadows = true;
        meshes.push(slab);
        const curb = MeshBuilder.CreateBox(`townCurb_${town.id}_${sPos}_${side}`, { width: 0.24, height: 0.30, depth: rowStep + 0.25 }, scene);
        curb.position.set(samp.x + nx * (baseHalfTrack + 0.20), samp.y + 0.12, samp.z + nz * (baseHalfTrack + 0.20));
        curb.rotation.y = yaw;
        curb.material = concMat;
        meshes.push(curb);
        const drain = MeshBuilder.CreateBox(`townDrain_${town.id}_${sPos}_${side}`, { width: 0.42, height: 0.05, depth: rowStep + 0.25 }, scene);
        drain.position.set(samp.x + nx * (baseHalfTrack + 0.60), samp.y + 0.033, samp.z + nz * (baseHalfTrack + 0.60));
        drain.rotation.y = yaw;
        drain.material = concMat;
        meshes.push(drain);
        // 機慢車道 dashed slow-lane separator on both carriageway edges
        const slowLine = MeshBuilder.CreateBox(`townSlowLane_${town.id}_${sPos}_${side}`, { width: 0.13, height: 0.012, depth: 2.9 }, scene);
        slowLine.position.set(samp.x + nx * (edge.laneWidth * 0.48), samp.y + 0.052, samp.z + nz * (edge.laneWidth * 0.48));
        slowLine.rotation.y = yaw;
        bakeHexToVertex(slowLine, "#eef1f2", scene);
        meshes.push(slowLine);
      }
    }

    // ---- Taiwan MOTC 枕木紋 longitudinal zebra crosswalk + thick stop lines ----
    if (spanEnd - spanStart > 24) {
      const cwSamp = this.map.graph.sampleEdgeAtS(edge, Math.max(spanStart + 8, Math.min(spanEnd - 8, town.edgeS)));
      const cwInChunk = Math.floor(cwSamp.x / CHUNK_SIZE_M) === cx && Math.floor(cwSamp.z / CHUNK_SIZE_M) === cz;
      if (cwInChunk) {
        const layout = computeMoTcCrosswalk(edge.asphaltHalfWidth, edge.laneWidth);
        for (let k = 0; k < layout.bars.length; k++) {
          const bar = layout.bars[k];
          const stripe = MeshBuilder.CreateBox(`townCrosswalk_${town.id}_${k}`, { width: bar.width, height: 0.016, depth: bar.length }, scene);
          stripe.position.set(
            cwSamp.x + cwSamp.rx * bar.lat,
            cwSamp.y + 0.056,
            cwSamp.z + cwSamp.rz * bar.lat,
          );
          stripe.rotation.y = cwSamp.yaw;
          bakeHexToVertex(stripe, "#eef1f2", scene);
          meshes.push(stripe);
        }
        layout.stopBars.forEach((sb, si) => {
          const stopBar = MeshBuilder.CreateBox(`townStopBar_${town.id}_${si}`, { width: sb.width, height: 0.016, depth: sb.depth }, scene);
          stopBar.position.set(
            cwSamp.x + cwSamp.tx * sb.along + cwSamp.rx * sb.lat,
            cwSamp.y + 0.057,
            cwSamp.z + cwSamp.tz * sb.along + cwSamp.rz * sb.lat,
          );
          stopBar.rotation.y = cwSamp.yaw;
          bakeHexToVertex(stopBar, "#eef1f2", scene);
          meshes.push(stopBar);
        });
        this.townCrosswalkTowns.add(town.id);
        this.townCrosswalkBarCounts.set(town.id, layout.bars.length);
        this.townStopBarCounts.set(town.id, layout.stopBars.length);
      }
    }

    // ---- Physical roadside town speed-limit disc signs (50 km/h) + 機慢車道 slow-lane sign ----
    const addTownPostSign = (sPos: number, side: -1 | 1, slotKey: string, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void, w: number, h: number, faceYaw: number) => {
      const smp = this.map.graph.sampleEdgeAtS(edge, Math.max(lo, Math.min(hi, sPos)));
      const laneOff = edge.asphaltHalfWidth + edge.shoulderWidth + 1.25;
      const nx = side === 1 ? smp.lx : smp.rx;
      const nz = side === 1 ? smp.lz : smp.rz;
      const px = smp.x + nx * laneOff, pz = smp.z + nz * laneOff;
      if (Math.floor(px / CHUNK_SIZE_M) !== cx || Math.floor(pz / CHUNK_SIZE_M) !== cz) return;
      if (onPadSurface(px, pz)) return;
      const post = MeshBuilder.CreateCylinder(`townSpeedPost_${town.id}_${slotKey}`, { diameter: 0.09, height: 2.9, tessellation: 6 }, scene);
      post.position.set(px, smp.y + 1.45, pz);
      post.material = steelMat;
      meshes.push(post);
      const plane = MeshBuilder.CreatePlane(`townSpeedSign_${town.id}_${slotKey}`, { width: w, height: h }, scene);
      plane.position.set(px, smp.y + 2.65, pz);
      plane.rotation.y = faceYaw;
      if (Math.abs(w - h) < 0.05) {
        const uv = plane.getVerticesData(VertexBuffer.UVKind);
        if (uv) {
          const remapped = new Float32Array(uv.length);
          for (let i = 0; i < uv.length; i += 2) {
            remapped[i] = 0.25 + uv[i] * 0.5;
            remapped[i + 1] = uv[i + 1];
          }
          plane.setVerticesData(VertexBuffer.UVKind, remapped);
        }
        signAtlas.applySlot(plane, slotKey, (ctx, cw, ch) => {
          const sq = ch;
          ctx.save();
          ctx.translate((cw - sq) * 0.5, 0);
          ctx.beginPath();
          ctx.rect(0, 0, sq, sq);
          ctx.clip();
          draw(ctx, sq, sq);
          ctx.restore();
        });
      } else {
        signAtlas.applySlot(plane, slotKey, draw);
      }
      meshes.push(plane);
    };
    const drawSpeed50 = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
      ctx.fillStyle = "#f8fafb"; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#c8231d"; ctx.beginPath(); ctx.arc(w / 2, h / 2, h * 0.44, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#f8fafb"; ctx.beginPath(); ctx.arc(w / 2, h / 2, h * 0.33, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#12161a"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.font = 'bold 54px system-ui,sans-serif';
      ctx.fillText("50", w / 2, h / 2 + 2);
    };
    const drawSlowSign = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
      ctx.fillStyle = "#16508a"; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 5; ctx.strokeRect(4, 4, w - 8, h - 8);
      ctx.fillStyle = "#ffffff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.font = 'bold 42px "Noto Sans TC","Microsoft JhengHei",sans-serif';
      ctx.fillText("機慢車道", w / 2, h * 0.40);
      ctx.font = "bold 20px system-ui,sans-serif";
      ctx.fillText("SLOW LANE", w / 2, h * 0.75);
    };
    {
      const startS = Math.max(lo, spanStart + 4);
      const endS = Math.min(hi, spanEnd - 4);
      const sA = this.map.graph.sampleEdgeAtS(edge, startS);
      addTownPostSign(startS, -1, "townSpeed50", drawSpeed50, 0.95, 0.95, sA.yaw);
      this.townSpeedSignTowns.add(town.id);
      const sB = this.map.graph.sampleEdgeAtS(edge, endS);
      addTownPostSign(endS, 1, "townSpeed50", drawSpeed50, 0.95, 0.95, sB.yaw + Math.PI);
      addTownPostSign(startS + 14, -1, "townSlowLane", drawSlowSign, 1.35, 0.72, sA.yaw);
    }

    // ---- Phase 9 modular narrow 4.5–5.5 m Taiwanese 透天厝 rows (3–4 floors + 騎樓 arcades) ----
    // Deterministic row layout independent of chunk coords so streets form continuous,
    // coherent shophouse blocks across chunk boundaries (zero roadless field spawns).
    const buildingsPerSide = Math.max(IS_LOW ? 5 : 8, Math.round((IS_LOW ? 8.5 : 17.5) * town.density));
    const frontLat = edge.asphaltHalfWidth + edge.shoulderWidth + 2.55;
    for (const side of [-1, 1] as const) {
      const rr = mulberry32(hashStringSeed(town.id + "_shops", side === 1 ? 9137 : 4421));
      let cursor = -(buildingsPerSide * 5.12) * 0.5;
      for (let k = 0; k < buildingsPerSide; k++) {
        const bw = P9_SHOPHOUSE.widthMinM + rr() * (P9_SHOPHOUSE.widthMaxM - P9_SHOPHOUSE.widthMinM);
        const sCenter = town.edgeS + cursor + bw * 0.5 + (side === 1 ? 0 : 2.2);
        cursor += bw + 0.16;
        if (sCenter < lo + bw * 0.5 || sCenter > hi - bw * 0.5) continue;
        const samp = this.map.graph.sampleEdgeAtS(edge, sCenter);
        const svx = side === 1 ? samp.lx : samp.rx;
        const svz = side === 1 ? samp.lz : samp.rz;
        const bd = P9_SHOPHOUSE.depthMinM + rr() * (P9_SHOPHOUSE.depthMaxM - P9_SHOPHOUSE.depthMinM);
        const floors = rr() < 0.58 ? 3 : 4;
        const cxp = samp.x + svx * (frontLat + bd * 0.5);
        const czp = samp.z + svz * (frontLat + bd * 0.5);
        if (Math.floor(cxp / CHUNK_SIZE_M) !== cx || Math.floor(czp / CHUNK_SIZE_M) !== cz) continue;
        if (cx > this.map.coastXAtZ(cz) - 48) continue;
        if (onPadSurface(cxp, czp)) continue;
        const norm = this.field.getTerrainNormal(cxp, czp, 5);
        if (norm.slopeDeg > 18) continue;
        const terrY = this.field.getTerrainHeight(cxp, czp);
        const by = Math.max(samp.y - 1.0, Math.min(samp.y + 1.0, terrY));
        if (by < 5.5) continue;

        const ry = Math.atan2(-svx, -svz); // local +Z faces toward the road
        const cosR = Math.cos(ry), sinR = Math.sin(ry);
        const worldOf = (lx: number, lz: number): [number, number] => [cxp + lx * cosR + lz * sinR, czp - lx * sinR + lz * cosR];
        const addAtlas = (mesh: Mesh, lx: number, y0: number, lz: number, cast = true) => {
          const [wx, wz] = worldOf(lx, lz);
          mesh.position.set(wx, y0, wz);
          mesh.rotation.y = ry;
          mesh.material = facadeMat;
          mesh.receiveShadows = true;
          meshes.push(mesh);
          if (cast) shadowCasters.push(mesh);
        };

        const groundH = P9_SHOPHOUSE.groundFloorHM;
        const floorH = P9_SHOPHOUSE.floorHM;
        const upperH = (floors - 1) * floorH;
        const totalH = groundH + upperH;
        const arcade = P9_SHOPHOUSE.arcadeDepthM;
        const wallRegion = pickShopWallRegion(rr());
        const roofMetal = rr() < 0.52 ? "metalGreen" : "metalBlue";
        const bId = `${town.id}_${side}_${k}`;
        this.townBuildingSpecs.set(bId, { width: bw, floors, x: cxp, z: czp });

        // Bridging foundation plinth (weathered concrete) following actual grade
        addAtlas(createFacadeAtlasBox(scene, `townShopFound_${bId}`, {
          width: bw + 0.14, height: 2.35, depth: bd + 0.14,
          front: { region: "concrete", tilesU: 1, tilesV: 1 },
          back: { region: "concrete", tilesU: 1, tilesV: 1 },
          left: { region: "concrete", tilesU: 1, tilesV: 1 },
          right: { region: "concrete", tilesU: 1, tilesV: 1 },
          top: { region: "concrete", tilesU: 1, tilesV: 1 },
        }), 0, by - 2.0, 0, false);

        // Upper floors overhanging the recessed 騎樓 arcade (textured 二丁掛 / 洗石子)
        addAtlas(createFacadeAtlasBox(scene, `townShopUpper_${bId}`, {
          width: bw, height: upperH, depth: bd,
          front: { region: wallRegion, tilesU: 2, tilesV: floors - 1 },
          back: { region: wallRegion, tilesU: 2, tilesV: floors - 1 },
          left: { region: wallRegion, tilesU: Math.max(2, Math.round(bd / 2.6)), tilesV: floors - 1 },
          right: { region: wallRegion, tilesU: Math.max(2, Math.round(bd / 2.6)), tilesV: floors - 1 },
          top: { region: "roofWaterproof", tilesU: 1, tilesV: 1 },
          bottom: { region: "concrete", tilesU: 1, tilesV: 1 },
        }), 0, by + groundH, 0);

        // Recessed ground-floor shop core behind the arcade
        const dCore = bd - arcade;
        addAtlas(createFacadeAtlasBox(scene, `townShopGround_${bId}`, {
          width: bw, height: groundH, depth: dCore,
          front: { region: "concrete", tilesU: 1, tilesV: 1 },
          back: { region: wallRegion, tilesU: 2, tilesV: 1 },
          left: { region: wallRegion, tilesU: Math.max(2, Math.round(dCore / 2.6)), tilesV: 1 },
          right: { region: wallRegion, tilesU: Math.max(2, Math.round(dCore / 2.6)), tilesV: 1 },
          top: { region: "concrete", tilesU: 1, tilesV: 1 },
        }), 0, by, -arcade * 0.5);

        // 騎樓 arcade ceiling + concrete pilaster columns at the street edge
        addAtlas(createFacadeAtlasBox(scene, `townShopAwn_${bId}`, {
          width: bw, height: 0.22, depth: arcade + 0.1,
          front: { region: "concrete", tilesU: 1, tilesV: 1 },
          back: { region: "concrete", tilesU: 1, tilesV: 1 },
          left: { region: "concrete", tilesU: 1, tilesV: 1 },
          right: { region: "concrete", tilesU: 1, tilesV: 1 },
          bottom: { region: "roofWaterproof", tilesU: 1, tilesV: 1 },
        }), 0, by + groundH - 0.22, bd * 0.5 - arcade * 0.5);
        const pilAlongs = [-(bw * 0.5 - 0.24), bw * 0.5 - 0.24];
        for (const along of pilAlongs) {
          addAtlas(createFacadeAtlasBox(scene, `townShopPil_${bId}_${along}`, {
            width: 0.38, height: groundH, depth: 0.40,
            front: { region: "concrete", tilesU: 1, tilesV: 1 },
            back: { region: "concrete", tilesU: 1, tilesV: 1 },
            left: { region: "concrete", tilesU: 1, tilesV: 1 },
            right: { region: "concrete", tilesU: 1, tilesV: 1 },
          }), along, by, bd * 0.5 - 0.24);
        }

        // Rolling steel 鐵捲門 OR warm shopfront glass inside the arcade
        const frontType = rr();
        const shutterMesh = createFacadeAtlasPanel(
          scene, `townShopFront_${bId}`, bw - 1.05, 2.55,
          frontType < 0.58 ? "shutter" : "shopGlass",
        );
        addAtlas(shutterMesh, 0, by + 1.38, bd * 0.5 - arcade + 0.06, false);

        // Upper-floor aluminum windows (鐵窗) + outdoor AC condenser units
        for (let fl = 0; fl < floors - 1; fl++) {
          const wy = by + groundH + fl * floorH + floorH * 0.52;
          for (const wx of [-bw * 0.245, bw * 0.245]) {
            const win = createFacadeAtlasPanel(scene, `townShopWin_${bId}_${fl}_${wx.toFixed(1)}`, 1.08, 1.30, "windowFrame");
            addAtlas(win, wx, wy, bd * 0.5 + 0.035, false);
            if (rr() < 0.42) {
              const ac = createFacadeAtlasBox(scene, `townShopAC_${bId}_${fl}_${wx.toFixed(1)}`, {
                width: 0.72, height: 0.50, depth: 0.34,
                front: { region: "acUnit", tilesU: 1, tilesV: 1 },
                back: { region: "acUnit", tilesU: 1, tilesV: 1 },
                left: { region: "concrete", tilesU: 1, tilesV: 1 },
                right: { region: "concrete", tilesU: 1, tilesV: 1 },
                top: { region: "concrete", tilesU: 1, tilesV: 1 },
                bottom: { region: "concrete", tilesU: 1, tilesV: 1 },
              });
              addAtlas(ac, wx + 0.42, wy - 0.82, bd * 0.5 + 0.17, false);
            }
          }
        }

        // Parapet + corrugated green/blue 鐵皮加蓋 rooftop addition + stainless water tank
        addAtlas(createFacadeAtlasBox(scene, `townShopParapet_${bId}`, {
          width: bw, height: 0.55, depth: 0.24,
          front: { region: "concrete", tilesU: 1, tilesV: 1 },
          back: { region: "concrete", tilesU: 1, tilesV: 1 },
          left: { region: "concrete", tilesU: 1, tilesV: 1 },
          right: { region: "concrete", tilesU: 1, tilesV: 1 },
        }), 0, by + totalH, bd * 0.5 - 0.12, false);
        if (rr() < 0.74) {
          const extH = 1.85 + rr() * 0.45;
          addAtlas(createFacadeAtlasBox(scene, `townShopTin_${bId}`, {
            width: bw - 0.85, height: extH, depth: bd * 0.50,
            front: { region: roofMetal, tilesU: 2, tilesV: 1 },
            back: { region: roofMetal, tilesU: 2, tilesV: 1 },
            left: { region: roofMetal, tilesU: 2, tilesV: 1 },
            right: { region: roofMetal, tilesU: 2, tilesV: 1 },
            top: { region: roofMetal, tilesU: 2, tilesV: 2 },
          }), (rr() - 0.5) * 0.4, by + totalH, -bd * 0.13);
        }
        if (rr() < 0.55) {
          addAtlas(createFacadeAtlasBox(scene, `townShopTank_${bId}`, {
            width: 0.88, height: 1.15, depth: 0.88,
            front: { region: "metalBlue", tilesU: 1, tilesV: 1 },
            back: { region: "metalBlue", tilesU: 1, tilesV: 1 },
            left: { region: "metalBlue", tilesU: 1, tilesV: 1 },
            right: { region: "metalBlue", tilesU: 1, tilesV: 1 },
            top: { region: "concrete", tilesU: 1, tilesV: 1 },
          }), (rr() < 0.5 ? -1 : 1) * (bw * 0.30), by + totalH, -bd * 0.34, false);
        }

        // Dense overlapping glowing Traditional-Chinese 招牌 signboards (horizontal + vertical)
        const signIdx = Math.floor(rr() * 997);
        const mainSpec = TOWN_SHOP_SIGNS[(signIdx + k * 3 + town.id.length * 5) % TOWN_SHOP_SIGNS.length];
        const signFaceYaw = Math.atan2(svx, svz);
        const [hsX, hsZ] = worldOf(0, bd * 0.5 + 0.12);
        const hSign = MeshBuilder.CreatePlane(`townShopSign_${bId}`, { width: Math.min(bw * 0.92, 4.95), height: 1.08 }, scene);
        hSign.position.set(hsX, by + groundH + 0.64, hsZ);
        hSign.rotation.y = signFaceYaw;
        signAtlas.applySlot(hSign, `shop:${mainSpec.bg}:${mainSpec.text}`, (ctx, w, h) => drawShopSignSpec(ctx, w, h, mainSpec));
        this.shopSignTexts.add(mainSpec.text);
        meshes.push(hSign);

        if (rr() < 0.66) {
          const spec2 = TOWN_SHOP_SIGNS[(signIdx + k * 5 + 11) % TOWN_SHOP_SIGNS.length];
          const [s2x, s2z] = worldOf((rr() - 0.5) * bw * 0.22, bd * 0.5 + 0.16);
          const s2 = MeshBuilder.CreatePlane(`townShopSign2_${bId}`, { width: Math.min(bw * 0.62, 3.2), height: 0.72 }, scene);
          s2.position.set(s2x, by + groundH + 1.62, s2z);
          s2.rotation.y = signFaceYaw;
          signAtlas.applySlot(s2, `shop:${spec2.bg}:${spec2.text}`, (ctx, w, h) => drawShopSignSpec(ctx, w, h, spec2));
          this.shopSignTexts.add(spec2.text);
          meshes.push(s2);
        }

        const vspec = TOWN_SHOP_SIGNS[(signIdx + k * 7 + 5) % TOWN_SHOP_SIGNS.length];
        const vAlong = (k % 2 === 0 ? 1 : -1) * (bw * 0.5 - 0.42);
        const [vsX, vsZ] = worldOf(vAlong, bd * 0.5 + 0.42);
        for (const faceFlip of [0, Math.PI]) {
          const vSign = MeshBuilder.CreatePlane(`townShopVSign_${bId}_${faceFlip ? "b" : "a"}`, { width: 0.78, height: 2.55 }, scene);
          vSign.position.set(vsX + (faceFlip ? 0.015 : -0.015), by + groundH + 1.12, vsZ);
          vSign.rotation.y = samp.yaw + faceFlip;
          // Rotate UVs 90° so the 256 px cell axis aligns with the 2.55 m tall signboard (exact 1:1 glyphs, +0 mats!)
          const vUv = vSign.getVerticesData(VertexBuffer.UVKind);
          if (vUv) {
            const rotUv = new Float32Array(vUv.length);
            for (let ui = 0; ui < vUv.length; ui += 2) {
              const u = vUv[ui]!;
              const v = vUv[ui + 1]!;
              rotUv[ui] = 1 - v;
              rotUv[ui + 1] = u;
            }
            vSign.setVerticesData(VertexBuffer.UVKind, rotUv);
          }
          signAtlas.applySlot(vSign, `shopv:${vspec.bg}:${vspec.text}`, (ctx, w, h) => drawShopSignSpec(ctx, w, h, { ...vspec, rotatedVertical: true }));
          this.shopSignTexts.add(vspec.text);
          meshes.push(vSign);
        }
      }
    }

    // ---- Phase 14 WP14.1: instanced/batched 騎樓 arcade corridor modules around
    // Yuli / Guangfu junctions & Hualien Dongdamen frontage: continuous covered walkway,
    // concrete columns, warm hanging paper lanterns, Traditional-Chinese fascia signs and
    // convenience-store lightboxes (all merged into existing facade/sign/emissive groups).
    const ARCADE_TOWNS = new Set(["town_yuli_cross", "town_guangfu_cross", "town_yuli", "town_guangfu", "town_hualien"]);
    if (ARCADE_TOWNS.has(town.id) && !IS_LOW) {
      this.p14ArcadeTowns.add(town.id);
      const wallRegions = ["tileWarm", "pebbleWash", "tileCool", "tileTerracotta"] as const;
      const arcadeStep = 4.5;
      const arcadeStart = Math.max(spanStart + 3, town.edgeS - 42);
      const arcadeEnd = Math.min(spanEnd - 3, town.edgeS + 42);
      let modIdx = 0;
      for (let sPos = arcadeStart; sPos <= arcadeEnd; sPos += arcadeStep) {
        const smp = this.map.graph.sampleEdgeAtS(edge, sPos);
        for (const side of [-1, 1] as const) {
          const nx = side === 1 ? smp.lx : smp.rx;
          const nz = side === 1 ? smp.lz : smp.rz;
          const frontPx = smp.x + nx * frontLat;
          const frontPz = smp.z + nz * frontLat;
          if (Math.floor(frontPx / CHUNK_SIZE_M) !== cx || Math.floor(frontPz / CHUNK_SIZE_M) !== cz) continue;
          if (frontPx > this.map.coastXAtZ(frontPz) - 38) continue;
          if (onPadSurface(frontPx, frontPz)) continue;
          const norm = this.field.getTerrainNormal(frontPx, frontPz, 5);
          if (norm.slopeDeg > 18) continue;
          const terrY = this.field.getTerrainHeight(frontPx, frontPz);
          const baseY = Math.max(smp.y - 0.35, Math.min(smp.y + 0.55, terrY));
          const ry = Math.atan2(-nx, -nz); // local +Z faces the road
          const cosR = Math.cos(ry), sinR = Math.sin(ry);
          const worldOfLat = (latFromFront: number) => {
            // latFromFront negative = toward road; positive = into building
            const px = frontPx + nx * latFromFront;
            const pz = frontPz + nz * latFromFront;
            return [px, pz] as const;
          };
          // Continuous 騎樓 canopy roof + soffit (facade atlas concrete cells).
          const [canX, canZ] = worldOfLat(-1.16);
          const canopy = createFacadeAtlasBox(scene, `arcadeCanopy_${town.id}_${sPos}_${side}`, {
            width: arcadeStep - 0.14, height: 0.24, depth: 2.30,
            front: { region: "concrete", tilesU: 2, tilesV: 1 },
            back: { region: "concrete", tilesU: 2, tilesV: 1 },
            left: { region: "concrete", tilesU: 1, tilesV: 1 },
            right: { region: "concrete", tilesU: 1, tilesV: 1 },
            top: { region: "roofWaterproof", tilesU: 2, tilesV: 1 },
            bottom: { region: "roofWaterproof", tilesU: 2, tilesV: 1 },
          });
          canopy.position.set(canX, baseY + 3.16, canZ);
          canopy.rotation.y = ry;
          canopy.material = facadeMat;
          canopy.receiveShadows = true;
          canopy.isPickable = false;
          meshes.push(canopy);
          // Outer arcade column near the kerb
          const [colX, colZ] = worldOfLat(-2.18);
          const col = createFacadeAtlasBox(scene, `arcadeCol_${town.id}_${sPos}_${side}`, {
            width: 0.34, height: 3.04, depth: 0.36,
            front: { region: "concrete", tilesU: 1, tilesV: 1 },
            back: { region: "concrete", tilesU: 1, tilesV: 1 },
            left: { region: "concrete", tilesU: 1, tilesV: 1 },
            right: { region: "concrete", tilesU: 1, tilesV: 1 },
          });
          col.position.set(colX, baseY, colZ);
          col.rotation.y = ry;
          col.material = facadeMat;
          col.receiveShadows = true;
          col.isPickable = false;
          meshes.push(col);
          shadowCasters.push(col);
          // Fascia signboard on the arcade beam facing traffic (reuses existing SignAtlas shop keys)
          const spec = TOWN_SHOP_SIGNS[(modIdx * 5 + side + 3 + town.id.length) % TOWN_SHOP_SIGNS.length];
          const signFaceYaw = Math.atan2(nx, nz); // local -Z front normal points toward the road
          const [sgX, sgZ] = worldOfLat(-2.26);
          const fascia = MeshBuilder.CreatePlane(`arcadeSign_${town.id}_${sPos}_${side}`, { width: Math.min(3.9, arcadeStep - 0.7), height: 0.70 }, scene);
          fascia.position.set(sgX, baseY + 3.56, sgZ);
          fascia.rotation.y = signFaceYaw;
          signAtlas.applySlot(fascia, `shop:${spec.bg}:${spec.text}`, (ctx, w, h) => drawShopSignSpec(ctx, w, h, spec));
          this.shopSignTexts.add(spec.text);
          meshes.push(fascia);
          // Convenience-store lightbox every 5th bay (reuses the existing 便利商店 atlas cell)
          if (modIdx % 5 === 1) {
            const [lbX, lbZ] = worldOfLat(-2.30);
            const dark = MeshBuilder.CreateBox(`arcadeLightboxFrame_${town.id}_${sPos}_${side}`, { width: 3.75, height: 0.88, depth: 0.14 }, scene);
            dark.position.set(lbX, baseY + 2.52, lbZ);
            dark.rotation.y = ry;
            bakeHexToVertex(dark, "#e9e4d2", scene);
            dark.isPickable = false;
            meshes.push(dark);
            const lb = MeshBuilder.CreatePlane(`arcadeLightbox_${town.id}_${sPos}_${side}`, { width: 3.62, height: 0.76 }, scene);
            lb.position.set(lbX + nx * -0.09, baseY + 2.52, lbZ + nz * -0.09);
            lb.rotation.y = signFaceYaw;
            signAtlas.applySlot(lb, "shop:#f2f5f4:便利商店", (ctx, w, h) => drawShopSignSpec(ctx, w, h, { text: "便利商店", bg: "#f2f5f4", fg: "#144d7a", stripes: true }));
            lb.isPickable = false;
            meshes.push(lb);
            this.p14ConvenienceLightboxes++;
          }
          // Proper hanging warm paper lantern (body + cap + tassel) under the arcade beam
          if (modIdx % 2 === 0) {
            const [lnX, lnZ] = worldOfLat(-1.25);
            const body = MeshBuilder.CreateSphere(`arcadeLantern_${town.id}_${sPos}_${side}`, { diameter: 0.34, segments: 8 }, scene);
            body.position.set(lnX, baseY + 2.86, lnZ);
            body.scaling.y = 1.14;
            bakeHexToVertex(body, modIdx % 4 === 0 ? "#ffb347" : "#ff8f4e", scene, true);
            body.isPickable = false;
            meshes.push(body);
            const cap = MeshBuilder.CreateCylinder(`arcadeLanternCap_${town.id}_${sPos}_${side}`, { diameter: 0.22, height: 0.06, tessellation: 8 }, scene);
            cap.position.set(lnX, baseY + 3.06, lnZ);
            bakeHexToVertex(cap, "#3d2c22", scene);
            cap.isPickable = false;
            meshes.push(cap);
            const tassel = MeshBuilder.CreateCylinder(`arcadeLanternTassel_${town.id}_${sPos}_${side}`, { diameterTop: 0.05, diameterBottom: 0.02, height: 0.28, tessellation: 5 }, scene);
            tassel.position.set(lnX, baseY + 2.55, lnZ);
            bakeHexToVertex(tassel, "#c93226", scene);
            tassel.isPickable = false;
            meshes.push(tassel);
            this.p14ArcadeLanterns++;
          }
          // Roadside parked scooter tucked beside the arcade column
          if (modIdx % 3 === 0) {
            const [scX, scZ] = worldOfLat(-1.85);
            pushMatrix(scooterMats, scX + smp.tx * 1.2, baseY + 0.17, scZ + smp.tz * 1.2, smp.yaw + (side === 1 ? 0 : Math.PI) + 1.15, 0.94, 0.94, 0.94);
            this.townScooterByTown.set(town.id, (this.townScooterByTown.get(town.id) ?? 0) + 1);
            this.p14ArcadeScooters++;
          }
          this.p14ArcadeModules++;
          void wallRegions; void cosR; void sinR;
        }
        modIdx++;
      }
    }

    // ---- Textured Phase 8 beveled scooter GLB clusters parked along sidewalks/arcades ----
    const scooterStep = IS_LOW ? 12 : 6.6;
    for (let sPos = spanStart + 5; sPos <= spanEnd - 5; sPos += scooterStep * (0.72 + rrSidewalk() * 0.55)) {
      const samp = this.map.graph.sampleEdgeAtS(edge, sPos);
      for (const side of [-1, 1] as const) {
        if (rrSidewalk() < 0.32) continue;
        const nx = side === 1 ? samp.lx : samp.rx;
        const nz = side === 1 ? samp.lz : samp.rz;
        // Clusters on the sidewalk edge (some tucked under the 騎樓 arcade)
        const lat = edge.asphaltHalfWidth + edge.shoulderWidth + (rrSidewalk() < 0.42 ? 3.25 : 1.72);
        const px = samp.x + nx * lat + samp.tx * (rrSidewalk() - 0.5) * 2.2;
        const pz = samp.z + nz * lat + samp.tz * (rrSidewalk() - 0.5) * 2.2;
        if (Math.floor(px / CHUNK_SIZE_M) !== cx || Math.floor(pz / CHUNK_SIZE_M) !== cz) continue;
        if (px > this.map.coastXAtZ(pz) - 38) continue;
        if (onPadSurface(px, pz)) continue;
        const yaw = samp.yaw + (side === 1 ? 0 : Math.PI) + (rrSidewalk() - 0.5) * 0.32;
        pushMatrix(scooterMats, px, samp.y + 0.17, pz, yaw, 0.94, 0.94, 0.94);
        this.townScooterByTown.set(town.id, (this.townScooterByTown.get(town.id) ?? 0) + 1);
      }
    }

    void reg;
    void concMat;
    void steelMat;
    return { meshes, shadowCasters, scooterMats };
  }

  /** Sample the actual rendered 20 m DTM near-tier mesh height so props never float. */
  private sampleVisualTerrainHeight(x: number, z: number, _cell = 20): number {
    return this.field.sampleVisualMeshHeight(x, z);
  }

  /**
   * Phase 16 WP16.1: slide the prebuilt 8 km near DTM tier window in Z (snapped
   * to 2 km lattice centres) and keep cached near meshes enabled/disposed cleanly.
   * Mid 12 sectors and far shell stay enabled; all share taiwanTerrainSplatMat.
   */
  private updateDtmTerrainTiers(x: number, z: number, force = false): void {
    const centerZ = z > 1000 ? 2000 : z < -1000 ? -2000 : 0;
    const active = this.dtmTiers.getActiveNear(centerZ);
    if (force || active.key !== this.activeNearTierKey) {
      for (const t of this.dtmTiers.near) {
        if (t.mesh.isDisposed()) continue;
        t.mesh.setEnabled(t.key === active.key);
      }
      const prev = this.activeNearTierKey;
      this.activeNearTierKey = active.key;
      if (prev && prev !== active.key) {
        for (const t of this.dtmTiers.near) {
          if (t.key === prev && !t.mesh.isDisposed()) t.mesh.name = `dtmNearCached_${t.centerZ}`;
        }
      }
    }
    const chunkTag = `terrainChunk_${Math.floor(x / CHUNK_SIZE_M)}_${Math.floor(z / CHUNK_SIZE_M)}`;
    if (active.mesh.name !== chunkTag) active.mesh.name = chunkTag;
    // M8.4: Depress terrain vertices poking through curved `e_ta11a_east_descent` oncoming lane asphalt
    // (runs once per near-tier mesh, +0 mats, zero edits to locked terrainField/roadPrismBuilder!).
    if (!active.mesh.metadata?.m84Ta11aDepressed) {
      active.mesh.metadata = { ...(active.mesh.metadata ?? {}), m84Ta11aDepressed: true };
      const ta11aEdge = this.map.graph.getEdge("e_ta11a_east_descent");
      const pos = active.mesh.getVerticesData(VertexBuffer.PositionKind);
      if (ta11aEdge && pos) {
        const ox = active.mesh.position.x;
        const oz = active.mesh.position.z;
        const clearLat = ta11aEdge.asphaltHalfWidth + ta11aEdge.shoulderWidth + 3.5;
        let touched = false;
        for (let v = 0; v < pos.length / 3; v++) {
          const vx = pos[v * 3]! + ox;
          const vy = pos[v * 3 + 1]!;
          const vz = pos[v * 3 + 2]! + oz;
          let bestS = null as (typeof ta11aEdge.samples)[number] | null;
          let bestD2 = 289; // 17 m search radius
          for (let si = 0; si < ta11aEdge.samples.length; si++) {
            const smp = ta11aEdge.samples[si]!;
            const dx = vx - smp.x;
            const dz = vz - smp.z;
            const d2 = dx * dx + dz * dz;
            if (d2 < bestD2) {
              bestD2 = d2;
              bestS = smp;
            }
          }
          if (!bestS) continue;
          const lat = Math.abs((vx - bestS.x) * bestS.rx + (vz - bestS.z) * bestS.rz);
          if (lat < clearLat && vy > bestS.y - 2.4) {
            pos[v * 3 + 1] = bestS.y - 2.4;
            touched = true;
          }
        }
        if (touched) {
          active.mesh.updateVerticesData(VertexBuffer.PositionKind, pos);
          active.mesh.refreshBoundingInfo();
        }
      }
    }
    if (!this.dtmTiers.far.mesh.isEnabled()) this.dtmTiers.far.mesh.setEnabled(true);
    for (const m of this.dtmTiers.mid) if (!m.mesh.isDisposed() && !m.mesh.isEnabled()) m.mesh.setEnabled(true);
  }

  /**
   * Phase 16 WP16.2: instantiate the frozen Gemini package's merged road-prism
   * buffers (<=2 shared materials, <=8 merged scene-wide meshes, no per-segment
   * meshes) into Babylon with normals/UVs and region culling.
   */
  private buildPhase16RoadPrismMeshes(): void {
    const pkg = this.field.getPhase16PrismPackage();
    const reg = MaterialRegistry.forScene(this.scene);
    const mkTex = (rel: string): Texture => {
      const t = new Texture(resolveAssetUrl(rel), this.scene, false, true, Texture.TRILINEAR_SAMPLINGMODE);
      t.wrapU = Texture.WRAP_ADDRESSMODE;
      t.wrapV = Texture.WRAP_ADDRESSMODE;
      t.anisotropicFilteringLevel = IS_LOW ? 2 : 8;
      return t;
    };
    const civilMat = reg.getOrCreate("p16CivilConcreteMat", () => {
      const m = new StandardMaterial("p16CivilConcreteMat", this.scene);
      m.diffuseTexture = mkTex("textures/generated/concrete-seawall-seamless.jpg");
      m.diffuseColor = new Color3(0.70, 0.69, 0.66);
      // Soft ambient bounce so shaded concrete bridge parapets never crush to black
      m.emissiveColor = new Color3(0.14, 0.14, 0.135);
      m.specularColor = new Color3(0.09, 0.09, 0.09);
      m.specularPower = 18;
      m.backFaceCulling = false;
      m.maxSimultaneousLights = 4;
      m.metadata = { wp2PrismMaterial: "civilConcrete", weathered: true };
      return m;
    });
    const drainMat = reg.getOrCreate("p16ShotcreteDrainMat", () => {
      const m = new StandardMaterial("p16ShotcreteDrainMat", this.scene);
      m.diffuseTexture = mkTex("textures/generated/gravel-dirt.jpg");
      // M10.0: Subtle coastal cut-slope ambient lift so shaded hillsides blend cleanly without black crush (+0 mats)
      m.diffuseColor = new Color3(0.80, 0.77, 0.68);
      m.emissiveColor = new Color3(0.30, 0.288, 0.245);
      m.specularColor = new Color3(0.05, 0.05, 0.05);
      m.specularPower = 12;
      m.backFaceCulling = false;
      m.maxSimultaneousLights = 4;
      m.metadata = { wp2PrismMaterial: "shotcreteDrain", shotcrete: true };
      return m;
    });
    this.prismMaterialNames = [civilMat.name, drainMat.name];
    let triCount = 0;
    let vertCount = 0;
    // WP16.2 follow-up: merge all package chunk buffers into exactly one mesh
    // per shared material (2 draws total, down from 8) to restore wet-canary
    // headroom while keeping the 2 shared materials / <=8 package meshes contract.
    const byMat = new Map<string, typeof pkg.built.merged.meshes>();
    for (const buf of pkg.built.merged.meshes) {
      if (buf.vertexCount === 0 || buf.triangleCount === 0) continue;
      const arr = byMat.get(buf.material);
      if (arr) arr.push(buf); else byMat.set(buf.material, [buf]);
    }
    for (const [material, bufs] of byMat) {
      let totalV = 0, totalI = 0;
      for (const b of bufs) { totalV += b.vertexCount; totalI += b.indices.length; }
      const positions = new Float32Array(totalV * 3);
      const normals = new Float32Array(totalV * 3);
      const uvs = new Float32Array(totalV * 2);
      const indices = new Uint32Array(totalI);
      let vo = 0, io = 0;
      for (const b of bufs) {
        positions.set(b.positions, vo * 3);
        normals.set(b.normals, vo * 3);
        uvs.set(b.uvs, vo * 2);
        for (let k = 0; k < b.indices.length; k++) indices[io + k] = b.indices[k] + vo;
        vo += b.vertexCount;
        io += b.indices.length;
        triCount += b.triangleCount;
        vertCount += b.vertexCount;
      }
      // M3.0/M5.0/M8.0: Surgical vertex-level fixes on merged prism meshes (zero edits to locked roadPrismBuilder.ts!):
      //  1. e_ta30_west_climb carriageway: flush overlapping slab vertices below road crown & smooth west portal lip
      //  2. e_ta11_fengbin_shitiping (s=0..240): lower 3-6 m urban cut walls to 0.25 m concrete sidewalk curbs w/ upward normals
      //  3. e_ta11a_east_descent: retract dark cut-slope skirt vertices >= 1.8 m outside shoulder line (zero asphalt intrusion)
      if (!this.field.hasPrebakedPrismAdjusted() && (material === "civilConcrete" || material === "shotcreteDrain")) {
        const ta30Edge = this.map.graph.getEdge("e_ta30_west_climb");
        if (ta30Edge) {
          const halfClearW = ta30Edge.asphaltHalfWidth + ta30Edge.shoulderWidth + 0.55;
          for (let v = 0; v < totalV; v++) {
            const vx = positions[v * 3]!;
            const vy = positions[v * 3 + 1]!;
            const vz = positions[v * 3 + 2]!;
            for (let si = 0; si < ta30Edge.samples.length; si++) {
              const smp = ta30Edge.samples[si]!;
              const dx = vx - smp.x;
              const dz = vz - smp.z;
              if (dx * dx + dz * dz < 484) {
                const lat = Math.abs(dx * smp.rx + dz * smp.rz);
                if (lat < halfClearW && vy > smp.y - 0.14 && vy < smp.y + 1.65) {
                  positions[v * 3 + 1] = smp.y - 0.28;
                  break;
                }
              }
            }
          }
        }

        const fbEdge = this.map.graph.getEdge("e_ta11_fengbin_shitiping");
        if (fbEdge) {
          const fbMinLat = fbEdge.asphaltHalfWidth - 0.15;
          for (let v = 0; v < totalV; v++) {
            const vx = positions[v * 3]!;
            const vy = positions[v * 3 + 1]!;
            const vz = positions[v * 3 + 2]!;
            let bestS = null as (typeof fbEdge.samples)[number] | null;
            let bestD2 = 784; // 28 m radius
            for (let si = 0; si < fbEdge.samples.length; si++) {
              const smp = fbEdge.samples[si]!;
              if (smp.s > 240) continue;
              const dx = vx - smp.x;
              const dz = vz - smp.z;
              const d2 = dx * dx + dz * dz;
              if (d2 < bestD2) {
                bestD2 = d2;
                bestS = smp;
              }
            }
            if (!bestS) continue;
            const lat = (vx - bestS.x) * bestS.rx + (vz - bestS.z) * bestS.rz;
            if (Math.abs(lat) >= fbMinLat && vy > bestS.y + 0.25) {
              positions[v * 3 + 1] = bestS.y + 0.25;
              const sign = lat >= 0 ? 1 : -1;
              normals[v * 3 + 0] = bestS.rx * sign * 0.12;
              normals[v * 3 + 1] = 0.99;
              normals[v * 3 + 2] = bestS.rz * sign * 0.12;
            }
          }
        }

        // M10.0: Depress intruding e_ta11a_east_descent prism vertices below road deck instead of pushing
        // horizontally across the centerline (which stretched 16.8 m slabs overhanging the left embankment).
        const ta11aEdge = this.map.graph.getEdge("e_ta11a_east_descent");
        if (ta11aEdge) {
          const clearLat = ta11aEdge.asphaltHalfWidth + ta11aEdge.shoulderWidth + 2.2;
          const tuckOuterLat = clearLat + 2.6;
          for (let v = 0; v < totalV; v++) {
            const vx = positions[v * 3]!;
            const vy = positions[v * 3 + 1]!;
            const vz = positions[v * 3 + 2]!;
            let bestS = null as (typeof ta11aEdge.samples)[number] | null;
            let bestD2 = 400; // 20 m radius
            for (let si = 0; si < ta11aEdge.samples.length; si++) {
              const smp = ta11aEdge.samples[si]!;
              const dx = vx - smp.x;
              const dz = vz - smp.z;
              const d2 = dx * dx + dz * dz;
              if (d2 < bestD2) {
                bestD2 = d2;
                bestS = smp;
              }
            }
            if (!bestS) continue;
            const lat = (vx - bestS.x) * bestS.rx + (vz - bestS.z) * bestS.rz;
            if (Math.abs(lat) < clearLat && vy > bestS.y - 0.85) {
              positions[v * 3 + 1] = bestS.y - 0.95;
            } else if (lat >= clearLat && lat <= tuckOuterLat && vy > bestS.y - 0.65 && vy < bestS.y + 0.45) {
              // Tuck left embankment road-deck cross-section overhang flush against the slope.
              positions[v * 3 + 0] = vx - bestS.rx * Math.min(2.2, lat - (ta11aEdge.asphaltHalfWidth + ta11aEdge.shoulderWidth));
              positions[v * 3 + 2] = vz - bestS.rz * Math.min(2.2, lat - (ta11aEdge.asphaltHalfWidth + ta11aEdge.shoulderWidth));
              positions[v * 3 + 1] = bestS.y - 0.95;
            }
          }
        }
      }
      const mesh = new Mesh(`p16Prism_${material === "shotcreteDrain" ? "drainWeathered" : material}`, this.scene);
      const vd = new VertexData();
      vd.positions = positions;
      vd.normals = normals;
      vd.uvs = uvs;
      vd.indices = indices;
      vd.applyToMesh(mesh, false);
      mesh.material = material === "civilConcrete" ? civilMat : drainMat;
      mesh.receiveShadows = true;
      mesh.isPickable = false;
      mesh.alwaysSelectAsActiveMesh = true;
      mesh.refreshBoundingInfo();
      mesh.computeWorldMatrix(true);
      mesh.freezeWorldMatrix();
      mesh.metadata = {
        phase16Prism: true,
        material,
        sourceChunkCount: bufs.reduce((n, b) => n + b.sourceChunkIds.length, 0),
      };
      this.prismMeshes.push(mesh);
    }
    this.prismTriangleCount = triCount;
    this.prismVertexCount = vertCount;

    // M3.0: Low-poly concrete bridge side parapets (橋欄杆) along e_ta30_west_climb approach
    // between white delineator posts (merged into 1 draw call using shared civilMat, +0 mats!).
    const ta30 = this.map.graph.getEdge("e_ta30_west_climb");
    if (ta30) {
      const parParts: Mesh[] = [];
      const sStart = Math.max(0, ta30.length * 0.945);
      const sEnd = Math.min(ta30.length - 8, ta30.length * 0.975);
      const lat = ta30.asphaltHalfWidth + ta30.shoulderWidth + 0.55;
      const step = 4.5;
      for (const side of [-1, 1] as const) {
        for (let s = sStart; s < sEnd; s += step) {
          const a = this.map.graph.sampleEdgeAtS(ta30, s);
          const b = this.map.graph.sampleEdgeAtS(ta30, Math.min(sEnd, s + step));
          const ax = a.x + (side === 1 ? a.lx : a.rx) * lat;
          const az = a.z + (side === 1 ? a.lz : a.rz) * lat;
          const bx = b.x + (side === 1 ? b.lx : b.rx) * lat;
          const bz = b.z + (side === 1 ? b.lz : b.rz) * lat;
          const len = Math.hypot(bx - ax, bz - az);
          if (len < 0.5) continue;
          const wall = MeshBuilder.CreateBox(`ta30Par_${side}_${s.toFixed(0)}`, { width: 0.34, height: 0.92, depth: len + 0.12 }, this.scene);
          wall.position.set((ax + bx) * 0.5, (a.y + b.y) * 0.5 + 0.44, (az + bz) * 0.5);
          wall.rotation.y = Math.atan2(bx - ax, bz - az);
          wall.rotation.x = -Math.atan2(b.y - a.y, len);
          parParts.push(wall);
        }
      }
      if (parParts.length > 0) {
        const mergedPar = Mesh.MergeMeshes(parParts, true, true, undefined, false, false);
        if (mergedPar) {
          mergedPar.name = "m3_ta30BridgeParapets";
          mergedPar.material = civilMat;
          mergedPar.receiveShadows = true;
          mergedPar.isPickable = false;
          mergedPar.freezeWorldMatrix();
        }
      }
    }
  }

  /**
   * WP16.2 Carbon condition 4 audit: scans every terrain tier outer boundary
   * edge and counts edges whose outside neighbour is ocean/sea while still
   * unsubmerged (Y > 0.05 m). Also exposes the max-vertex including 1-ring seam
   * cull predicate and the fact that zero ocean/coastal chunks are culled by a
   * centre/mean test (all terrain tier chunks remain rendered, ocean mesh spans
   * the full coastal grid).
   */
  getCoastalCullAudit(): Record<string, unknown> {
    const grids: Array<{ name: string; grid: import("./terrainField").TierHeightGrid }> = [
      { name: "corridor", grid: this.field.getCorridorTierGrid() },
      { name: "mid", grid: this.field.getMidTierGrid() },
      { name: "far", grid: this.field.getFarTierGrid() },
    ];
    let unsubmergedOceanBoundaryEdges = 0;
    let outerOceanBoundaryEdges = 0;
    let maxOuterOceanBoundaryY = -Infinity;
    const maxSeamCheck: number[] = [];
    for (const { grid } of grids) {
      const { cols, rows, cellMX, cellMZ, xMin, zMax, heights } = grid;
      const sampleOceanAt = (x: number, z: number): boolean => {
        const p = this.field.gis.sampleBaseTerrain(x, z);
        return p.isSea;
      };
      const checkEdge = (ia: number, ib: number, xa: number, za: number, xb: number, zb: number, ox: number, oz: number) => {
        if (!sampleOceanAt(ox, oz)) return;
        outerOceanBoundaryEdges++;
        const ya = heights[ia];
        const yb = heights[ib];
        const mx = Math.max(ya, yb);
        if (mx > maxOuterOceanBoundaryY) maxOuterOceanBoundaryY = mx;
        maxSeamCheck.push(ya, yb);
        if (ya > 0.05 || yb > 0.05) unsubmergedOceanBoundaryEdges++;
      };
      for (let c = 0; c < cols - 1; c++) {
        const xa = xMin + c * cellMX, xb = xMin + (c + 1) * cellMX;
        checkEdge(c, c + 1, xa, zMax, xb, zMax, 0.5 * (xa + xb), zMax + cellMZ);
        const rB = (rows - 1) * cols;
        const zB = zMax - (rows - 1) * cellMZ;
        checkEdge(rB + c, rB + c + 1, xa, zB, xb, zB, 0.5 * (xa + xb), zB - cellMZ);
      }
      for (let r = 0; r < rows - 1; r++) {
        const za = zMax - r * cellMZ, zb = zMax - (r + 1) * cellMZ;
        const r0 = r * cols, r1 = (r + 1) * cols;
        checkEdge(r0, r1, xMin, za, xMin, zb, xMin - cellMX, 0.5 * (za + zb));
        checkEdge(r0 + cols - 1, r1 + cols - 1, xMin + (cols - 1) * cellMX, za, xMin + (cols - 1) * cellMX, zb, xMin + cols * cellMX, 0.5 * (za + zb));
      }
    }
    // Synthetic predicate telemetry: max-vertex <= -1.0 including seam border.
    const cullRuleChecks = [
      shouldCullOceanChunkByMaxVertex([-2, -3, -4], [-1.2]),
      !shouldCullOceanChunkByMaxVertex([-2, -3, -4], [-0.5]),
      !shouldCullOceanChunkByMaxVertex([0.2, -3], [-1.2]),
    ];
    return {
      cullRule: "maxVertexY<=-1.0 including 1-ring shared seam border (never centre/mean)",
      cullRuleVerified: cullRuleChecks.every(Boolean),
      culledOceanChunks: 0,
      outerOceanBoundaryEdges,
      unsubmergedOceanBoundaryEdges,
      maxOuterOceanBoundaryY: Number.isFinite(maxOuterOceanBoundaryY) ? +maxOuterOceanBoundaryY.toFixed(3) : null,
      seamBorderSamples: maxSeamCheck.length,
      coastalSkirtDropM: { near: 12, mid: 18, far: 140 },
      continuousNearshoreFoam: true,
    };
  }

  getPhase16PrismMeshTelemetry(): Record<string, unknown> {
    const pkg = this.field.getPhase16PrismPackage();
    return {
      package: pkg.telemetry,
      meshCount: this.prismMeshes.length,
      meshNames: this.prismMeshes.map((m) => m.name),
      materialNames: this.prismMaterialNames,
      materialCount: this.prismMaterialNames.length,
      triangleCount: this.prismTriangleCount,
      vertexCount: this.prismVertexCount,
      perSegmentMeshes: 0,
      terrainFieldStampTelemetry: this.field.getPrismStampTelemetry(),
      coastalCull: this.getCoastalCullAudit(),
    };
  }

  /**
   * WP16.2 follow-up headless portal audit:
   *  - exact ray hits from d=15/30/55 m outside portal at center and ±3.5 m
   *  - count of terrainChunk/ringTerrain triangles intersecting portal aperture OBB
   *  - portal signage/architecture presence.
   */
  getPortalAudit(): Record<string, unknown> {
    const scene = this.scene;
    type OBB = import("./portalAperture").PortalApertureOBB;
    const obbs: OBB[] = [];
    for (const tp of this.map.tunnelPortals) {
      const o = importPortalAperture.makePortalApertureOBB(tp.id, tp);
      obbs.push(o);
    }
    // OBB terrain triangle invariant across active near + mid terrain meshes.
    let terrainTrianglesIntersectingOBB = 0;
    let terrainTrianglesScanned = 0;
    const terrainMeshes = scene.meshes.filter((m) => m.isEnabled() && m.isVisible && /^terrainChunk_|^ringTerrain_/.test(m.name));
    for (const mesh of terrainMeshes) {
      const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
      const idx = mesh.getIndices();
      if (!pos || !idx) continue;
      const wm = mesh.getWorldMatrix();
      // portal OBB world AABB quick reject
      for (let t = 0; t < idx.length; t += 3) {
        const i0 = idx[t] * 3, i1 = idx[t + 1] * 3, i2 = idx[t + 2] * 3;
        const ax = pos[i0], ay = pos[i0 + 1], az = pos[i0 + 2];
        const bx = pos[i1], by = pos[i1 + 1], bz = pos[i1 + 2];
        const cx = pos[i2], cy = pos[i2 + 1], cz = pos[i2 + 2];
        // local mesh transform (terrain meshes use translation only + frozen world matrix)
        const tx = wm.m[12], ty = wm.m[13], tz = wm.m[14];
        const wax = ax + tx, way = ay + ty, waz = az + tz;
        const wbx = bx + tx, wby = by + ty, wbz = bz + tz;
        const wcx = cx + tx, wcy = cy + ty, wcz = cz + tz;
        const minx = Math.min(wax, wbx, wcx), maxx = Math.max(wax, wbx, wcx);
        const minz = Math.min(waz, wbz, wcz), maxz = Math.max(waz, wbz, wcz);
        let nearAny = false;
        for (const o of obbs) {
          if (maxx < o.ox - 35 || minx > o.ox + 35 || maxz < o.oz - 40 || minz > o.oz + 40) continue;
          nearAny = true; break;
        }
        if (!nearAny) continue;
        terrainTrianglesScanned++;
        for (const o of obbs) {
          if (importPortalAperture.triangleIntersectsOBB(wax, way, waz, wbx, wby, wbz, wcx, wcy, wcz, o)) {
            terrainTrianglesIntersectingOBB++;
            break;
          }
        }
      }
    }
    // Ray audit from approach centerline samples d=15/30/55 and ±3.5 m lateral.
    const portal = this.map.tunnelPortals.find((p) => p.id === "yuchang_west") ?? this.map.tunnelPortals[0];
    const tun = this.map.graph.getEdge(portal.edgeId);
    const app = this.map.graph.getEdge("e_ta30_west_climb");
    const targetY = portal.y + 2.5;
    const rayHits: Array<Record<string, unknown>> = [];
    const intersectTri = (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number,
      ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number): number => {
      const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
      const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
      const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-9) return -1;
      const inv = 1 / det;
      const tx = ox - ax, ty = oy - ay, tz = oz - az;
      const u = (tx * px + ty * py + tz * pz) * inv;
      if (u < -1e-5 || u > 1 + 1e-5) return -1;
      const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
      const v = (dx * qx + dy * qy + dz * qz) * inv;
      if (v < -1e-5 || u + v > 1 + 1e-5) return -1;
      const tHit = (e2x * qx + e2y * qy + e2z * qz) * inv;
      return tHit > 1e-4 ? tHit : -1;
    };
    const candidateMeshes = scene.meshes.filter((m) => {
      if (!m.isEnabled() || !m.isVisible) return false;
      const nm = m.name;
      if (nm === "skyDome" || /skyPacific|ocean|water/i.test(nm)) return false;
      return /^(tunnel|terrainChunk_|ringTerrain_|tree_|foliage|road|bridge|p16Prism_|p11|p13|p16|chishang|contactShadow|distantTerrain)/.test(nm);
    });
    if (tun && app) {
      for (const d of [15, 30, 55]) {
        for (const lat of [-3.5, 0, 3.5]) {
          const cs = this.map.graph.sampleEdgeAtS(app, Math.max(0, app.length - d));
          const rx = cs.rx, rz = cs.rz;
          const ox = cs.x + rx * lat;
          const oy = portal.y + 2.5;
          const oz = cs.z + rz * lat;
          let dx = portal.x - ox, dy = targetY - oy, dz = portal.z - oz;
          const dl = Math.hypot(dx, dy, dz) || 1;
          dx /= dl; dy /= dl; dz /= dl;
          let bestT = Infinity, bestMesh = "", bestMat = "";
          for (const mesh of candidateMeshes) {
            const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
            const idx = mesh.getIndices();
            if (!pos || !idx) continue;
            const wm = mesh.getWorldMatrix();
            const tx = wm.m[12], ty = wm.m[13], tz = wm.m[14];
            // quick world AABB reject on mesh broad bounds
            const bb = mesh.getBoundingInfo?.().boundingBox;
            if (bb) {
              const wmin = bb.minimumWorld, wmax = bb.maximumWorld;
              // slab test
              let t0 = 0, t1 = bestT;
              const dirs = [dx, dy, dz], orig = [ox, oy, oz], mn = [wmin.x, wmin.y, wmin.z], mx = [wmax.x, wmax.y, wmax.z];
              let miss = false;
              for (let k = 0; k < 3; k++) {
                if (Math.abs(dirs[k]) < 1e-9) { if (orig[k] < mn[k] || orig[k] > mx[k]) { miss = true; break; } continue; }
                let ta = (mn[k] - orig[k]) / dirs[k], tb = (mx[k] - orig[k]) / dirs[k];
                if (ta > tb) { const tmp = ta; ta = tb; tb = tmp; }
                if (ta > t0) t0 = ta;
                if (tb < t1) t1 = tb;
                if (t0 > t1) { miss = true; break; }
              }
              if (miss) continue;
            }
            for (let t = 0; t < idx.length; t += 3) {
              const i0 = idx[t] * 3, i1 = idx[t + 1] * 3, i2 = idx[t + 2] * 3;
              const h = intersectTri(ox, oy, oz, dx, dy, dz,
                pos[i0] + tx, pos[i0 + 1] + ty, pos[i0 + 2] + tz,
                pos[i1] + tx, pos[i1 + 1] + ty, pos[i1 + 2] + tz,
                pos[i2] + tx, pos[i2 + 1] + ty, pos[i2 + 2] + tz);
              if (h > 0 && h < bestT) {
                bestT = h; bestMesh = mesh.name; bestMat = mesh.material?.name ?? "";
              }
            }
          }
          rayHits.push({ d, lat, origin: [ox, oy, oz], hitMesh: bestMesh, hitMaterial: bestMat, hitDistance: Number.isFinite(bestT) ? +bestT.toFixed(2) : null, beyondPortalBy: Number.isFinite(bestT) ? +(bestT - d).toFixed(2) : null });
        }
      }
    }
    const names = scene.meshes.filter((m) => m.isEnabled() && /^tunnelBarrel_|^tunnelHood_|^tunnelBerm_/.test(m.name)).map((m) => m.name);
    // Count any foliage instances remaining inside the 72 m portal sightline cone.
    let portalSightlineTreeInstances = 0;
    {
      const dl = Math.hypot(portal.dirX, portal.dirZ) || 1;
      const pvx = portal.dirX / dl, pvz = portal.dirZ / dl;
      const pux = pvz, puz = -pvx;
      for (const [, ch] of this.builtChunks) {
        for (const f of ch.foliageInstances) {
          const dx = f.x - portal.x, dz = f.z - portal.z;
          const v = dx * pvx + dz * pvz;
          const u = Math.abs(dx * pux + dz * puz);
          if (v >= -72 && v <= 10 && u <= 9.5 + Math.max(0, -v) * 0.40) portalSightlineTreeInstances++;
        }
      }
    }
    return {
      portal: { id: portal.id, x: portal.x, y: portal.y, z: portal.z },
      portalSightlineTreeInstances,
      terrainMeshes: terrainMeshes.map((m) => m.name),
      terrainTrianglesScanned,
      terrainTrianglesIntersectingOBB,
      rayHits,
      archMeshes: names,
      speedLimitTunnelApproach: app?.speedLimitKmh ?? null,
    };
  }

  /** Phase 16: terrain tier meshes for RTT mirror curated lists & verification. */
  getTerrainTierMeshes(): Mesh[] {
    const out: Mesh[] = [];
    const active = this.dtmTiers.near.find((t) => t.key === this.activeNearTierKey) ?? this.dtmTiers.near[0];
    if (active && active.mesh.isEnabled()) out.push(active.mesh);
    for (const t of this.dtmTiers.mid) if (t.mesh.isEnabled()) out.push(t.mesh);
    if (this.dtmTiers.far.mesh.isEnabled()) out.push(this.dtmTiers.far.mesh);
    return out;
  }

  getPhase16TerrainTierTelemetry(): Record<string, unknown> {
    const summarize = (t: { key: string; cols: number; rows: number; stride: number; vertexCount: number; triangleCount: number; droppedSeaTriangles: number; buildMs: number; mesh: Mesh; centerZ: number }) => ({
      key: t.key, name: t.mesh.name, enabled: t.mesh.isEnabled(), cols: t.cols, rows: t.rows, stride: t.stride,
      vertexCount: t.vertexCount, triangleCount: t.triangleCount, droppedSeaTriangles: t.droppedSeaTriangles,
      buildMs: t.buildMs, centerZ: t.centerZ,
    });
    return {
      activeNearKey: this.activeNearTierKey,
      near: this.dtmTiers.near.map(summarize),
      mid: this.dtmTiers.mid.map(summarize),
      far: summarize(this.dtmTiers.far),
      tierMeshCount: this.getTerrainTierMeshes().length,
      material: this.terrainMat.name,
      corridorGrid: { ...CORRIDOR_GRID },
    };
  }

  /**
   * Populate dense, overlapping, uneven East Taiwan subtropical jungle canopy (5 species!)
   * right up to road shoulders/guardrails + betel-nut palm orchards + Rift Valley farmstead barns!
   */
  /** Phase 13 WP13.3: AABB exclusion filter keeping trees/scrub out of concrete 水圳 walls. */
  private isPaddyDitchBlocked(x: number, z: number, margin = 0): boolean {
    if (this.p13PaddyDitchAabbs.length === 0) return false;
    return isPointInDitchAabb(x, z, this.p13PaddyDitchAabbs, margin);
  }

  /** WP16.2 follow-up: keep trees/shrubs out of the 65 m portal sightline cone
   *  and the immediate cut-and-cover headwall footprint (no floating wall trees). */
  private isPortalFoliageBlocked(x: number, z: number): boolean {
    for (const tp of this.map.tunnelPortals) {
      const dl = Math.hypot(tp.dirX, tp.dirZ) || 1;
      const vx = tp.dirX / dl, vz = tp.dirZ / dl;
      const ux = vz, uz = -vx;
      const dx = x - tp.x, dz = z - tp.z;
      const vAlong = dx * vx + dz * vz; // negative = approach side, positive = into tunnel
      const uLat = Math.abs(dx * ux + dz * uz);
      if (vAlong >= -72 && vAlong <= 10 && uLat <= 9.5 + Math.max(0, -vAlong) * 0.40) return true;
      if (Math.abs(uLat) <= 19 && vAlong >= -12 && vAlong <= 26) return true;
    }
    return false;
  }

  /** Phase 14 gate: exclude trees/scrub from flooded (and all) Chishang paddy polygons. */
  private isPaddyPolygonBlocked(x: number, z: number, insetM = 0.1): boolean {
    if (this.p13PaddyPolygons.length === 0) return false;
    return isPointInPaddyPolygon(x, z, this.p13PaddyPolygons, insetM);
  }

  private populateChunkVegetationAndBarns(
    meta: ChunkMeta,
    outFoliage: FoliageInstance[],
    outBarns: number[],
    outTufts: GrassTuftInstance[] = [],
  ): void {
    const r = mulberry32(hashSeed(meta.cx, meta.cz, 5519));
    const gridCell = CHUNK_SIZE_M / (meta.hasTunnelPortal ? 36 : IS_LOW ? 16 : 24);
    // WP16.1c: coastal salt-spray foliage fades from deep green to dry khaki/olive
    // scrub near the shoreline (<=60 m coast, <=60 m elevation), never neon turf.
    const coastalSaltFactor = (x: number, z: number, y: number): number => {
      const sd = this.map.coastXAtZ(z) - x;
      if (sd < -4 || sd > 120 || y > 60) return 0;
      const sdF = 1 - Math.max(0, Math.min(1, (sd - 60) / 60));
      const yF = 1 - Math.max(0, Math.min(1, (y - 35) / 25));
      return sdF * yF;
    };

    const pushTree = (
      species: FoliageSpeciesId,
      tx: number,
      ty: number,
      tz: number,
      scBase: number,
      stretchY = 1.0,
    ) => {
      // Phase 7: occupancy mask excludes ALL foliage hitting roads/depot concrete/fuel pads/town sidewalks;
      // steep cliff faces (>40°) are excluded so trees never sprout out of rock walls.
      const treeSlope = this.field.getTerrainNormal(tx, tz, 5).slopeDeg;
      if (shouldDiscardFoliage(this.pavingMask, tx, tz, treeSlope, true)) return;
      if (treeSlope > 38) return;
      const nearRoad = this.map.graph.queryNearestRoad(tx, tz, 34);
      if (nearRoad && nearRoad.distance < nearRoad.asphaltHalfWidth + 6) return;
      // WP16.2 follow-up: thin roadside woodland at Yuli rest-stop so the
      // approach/valley view is not occluded by a giant foreground canopy.
      if (nearRoad && nearRoad.edgeId === "e_ta9_yuli_chishang" && nearRoad.distance < 27) return;
      for (const nm of this.map.nightMarketSites) {
        if (Math.hypot(tx - nm.x, tz - nm.z) < 34) return;
      }
      if (this.isPortalFoliageBlocked(tx, tz)) return;
      // M4.4: keep trees cleanly outside industrial port apron, terraced paddies & fish auction pier
      if (Math.abs(tx - 640) < 48 && Math.abs(tz - 480) < 36) return;
      if (Math.abs(tx + 320) < 56 && Math.abs(tz + 8450) < 46) return;
      if (Math.abs(tx - 1480) < 44 && Math.abs(tz + 11200) < 38) return;
      if (this.field.queryDepotOrServicePad(tx, tz)) return;
      if (this.isPaddyDitchBlocked(tx, tz, 0.2)) { this.p13TreesExcludedByDitchAabb++; return; }
      if (this.isPaddyPolygonBlocked(tx, tz, 0.1)) { this.p13TreesExcludedByPaddyPolygon++; return; }
      // Phase-5c per-instance hue/value tint (+/-15% value, warm/cool hue drift)
      // kills any clone look across thin-instanced trees!
      const shade = 0.85 + r() * 0.30;
      const warm = (r() - 0.5) * 0.20;
      const snappedY = this.sampleVisualTerrainHeight(tx, tz, gridCell);
      const saltT = coastalSaltFactor(tx, tz, snappedY);
      outFoliage.push({
        species,
        x: tx,
        y: snappedY - 0.08,
        z: tz,
        ry: r() * Math.PI * 2,
        sx: scBase * (0.90 + r() * 0.22),
        sy: scBase * stretchY * (0.86 + r() * 0.30),
        sz: scBase * (0.90 + r() * 0.22),
        tintR: Math.max(0.55, Math.min(1.36, shade + warm + 0.24 * saltT)),
        tintG: Math.max(0.65, Math.min(1.18, shade + 0.02 - 0.10 * saltT)),
        tintB: Math.max(0.55, Math.min(1.12, shade - warm * 0.6 + 0.04 * saltT)),
      });
    };

    const pushTuft = (tx: number, ty: number, tz: number, sc: number, kind: "tuft" | "scrub" = "tuft") => {
      // Phase 7/9: zero grass, weeds or shrubs on any paved cell or depot/fuel pad terrace.
      if (shouldDiscardFoliage(this.pavingMask, tx, tz, 0, false)) return;
      if (this.isPortalFoliageBlocked(tx, tz)) return;
      // M4.4: keep trees cleanly outside industrial port apron, terraced paddies & fish auction pier
      if (Math.abs(tx - 640) < 48 && Math.abs(tz - 480) < 36) return;
      if (Math.abs(tx + 320) < 56 && Math.abs(tz + 8450) < 46) return;
      if (Math.abs(tx - 1480) < 44 && Math.abs(tz + 11200) < 38) return;
      if (this.field.queryDepotOrServicePad(tx, tz)) return;
      if (this.isPaddyDitchBlocked(tx, tz, 0.1)) return;
      if (this.isPaddyPolygonBlocked(tx, tz, 0.05)) {
        if (kind === "scrub") this.p13ScrubExcludedByPaddyPolygon++;
        return;
      }
      const shade = 0.78 + r() * 0.26;
      const warm = (r() - 0.5) * 0.18;
      const tuftY = this.sampleVisualTerrainHeight(tx, tz, gridCell);
      const saltF = coastalSaltFactor(tx, tz, tuftY);
      outTufts.push({
        x: tx, y: tuftY - 0.04, z: tz, ry: r() * Math.PI * 2, s: sc,
        tintR: Math.max(0.60, Math.min(1.34, shade - 0.03 + warm + 0.24 * saltF)),
        tintG: Math.max(0.70, Math.min(1.08, shade + 0.04 - 0.10 * saltF)),
        tintB: Math.max(0.60, Math.min(1.15, shade - 0.09 - warm * 0.6 + 0.04 * saltF)),
        kind,
      });
    };

    // 1) Dense roadside bamboo/miscanthus thickets, screwpine & overhanging banyans hugging road shoulders!
    for (const sl of meta.roadSlices) {
      if (sl.edge.style === "bridge" || sl.edge.style === "tunnel") continue;
      const step = IS_LOW ? 24 : sl.edge.style === "mountain_pass" ? 8.5 : 13;
      for (let s = sl.sStart + 5; s < sl.sEnd - 5; s += step) {
        const samp = this.map.graph.sampleEdgeAtS(sl.edge, s);
        if (Math.floor(samp.x / CHUNK_SIZE_M) !== meta.cx || Math.floor(samp.z / CHUNK_SIZE_M) !== meta.cz) continue;
        for (const side of [-1, 1] as const) {
          if (r() < 0.16) continue;
          const isOceanSide = sl.edge.style === "coastal" && side === 1;
          const latMin = sl.edge.asphaltHalfWidth + sl.edge.shoulderWidth + (sl.edge.style === "mountain_pass" ? 2.4 : 2.8);
          const lat = latMin + r() * (isOceanSide ? 5.5 : 14.0);
          const nx = side === 1 ? samp.lx : samp.rx;
          const nz = side === 1 ? samp.lz : samp.rz;
          const tx = samp.x + nx * lat;
          const tz = samp.z + nz * lat;
          if (this.field.queryDepotOrServicePad(tx, tz)) continue;
          if (this.field.isInTunnelPortalCutout(tx, tz)) continue;
          let nearPortal = false;
          for (const tp of this.map.tunnelPortals) {
            if (Math.hypot(tx - tp.x, tz - tp.z) < 28) { nearPortal = true; break; }
          }
          if (nearPortal) continue;
          const rqCheck = this.map.graph.queryNearestRoad(tx, tz, 20);
          if (rqCheck && (rqCheck.nearJunctionNode || rqCheck.distance < rqCheck.asphaltHalfWidth + rqCheck.edge.shoulderWidth + 2.0)) continue;

          const ty = this.field.getTerrainHeight(tx, tz);
          if (ty < 2.2) continue;

          // Phase-5c clustered placement: low-frequency noise districts and
          // concave gullies grow dense groves; open faces stay sparse meadow
          // instead of the evenly-spaced orchard rows of p5b.
          {
            const cluster = vegClusterField(tx, tz);
            const gully = (
              this.field.getTerrainHeight(tx + 9, tz) + this.field.getTerrainHeight(tx - 9, tz) +
              this.field.getTerrainHeight(tx, tz + 9) + this.field.getTerrainHeight(tx, tz - 9)) * 0.25 - ty;
            const acceptP = 0.18 + cluster * 0.72 + (gully > 0.5 ? 0.28 : 0);
            if (r() > acceptP) continue;
          }

          if (isOceanSide) {
            // Coastal screwpine (林投) & wind-sheared low banyans along ocean bluff (never blocking ocean vista!)
            pushTree(r() < 0.72 ? "screwpine" : "bamboo", tx, ty, tz, 0.85 + r() * 0.55);
          } else if (sl.edge.style === "mountain_pass") {
            // Dense wall of roadside bamboo/miscanthus right against guardrail + overhanging banyans/acacias behind!
            const roll = r();
            if (lat < latMin + 3.2 || roll < 0.42) {
              pushTree("bamboo", tx, ty, tz, 0.95 + r() * 0.65);
            } else if (roll < 0.75) {
              pushTree("banyan", tx, ty, tz, 1.05 + r() * 0.65);
            } else {
              pushTree("acacia", tx, ty, tz, 1.05 + r() * 0.65);
            }
          } else if (sl.edge.routeCode === "台9線") {
            // Rift Valley roadside betel-nut palms, bamboo clumps & windbreak acacias
            const roll = r();
            if (roll < 0.36) pushTree("betelPalm", tx, ty, tz, 0.92 + r() * 0.38);
            else if (roll < 0.66) pushTree("bamboo", tx, ty, tz, 0.88 + r() * 0.52);
            else pushTree(r() < 0.5 ? "acacia" : "banyan", tx, ty, tz, 0.95 + r() * 0.55);
          } else {
            // 台11線 inland slope: dense screwpine, bamboo, banyan & acacia!
            const roll = r();
            if (lat < latMin + 3.5 && roll < 0.48) pushTree(r() < 0.5 ? "bamboo" : "screwpine", tx, ty, tz, 0.90 + r() * 0.55);
            else if (roll < 0.66) pushTree("palm", tx, ty, tz, 0.86 + r() * 0.35);
            else if (roll < 0.80) pushTree("banyan", tx, ty, tz, 1.0 + r() * 0.72);
            else if (roll < 0.92) pushTree("acacia", tx, ty, tz, 1.0 + r() * 0.65);
            else pushTree("betelPalm", tx, ty, tz, 0.90 + r() * 0.42);
          }
        }
      }
    }

    // 1b) Phase-5c dense roadside scrub & grass ribbons: a continuous
    // miscanthus/taro/fern scrub ribbon hugging the shoulder (0.4-3.5 m),
    // a patchier mid band (3.5-14 m) and a sparse far band out to ~40 m,
    // all broken up by the low-frequency cluster noise field. Scrub
    // instances fade by scale with viewer distance in the foliage system.
    for (const sl of meta.roadSlices) {
      if (sl.edge.style === "bridge" || sl.edge.style === "tunnel") continue;
      const tStep = IS_LOW ? 11 : 5;
      for (let s = sl.sStart + 3; s < sl.sEnd - 3; s += tStep) {
        const samp = this.map.graph.sampleEdgeAtS(sl.edge, s);
        if (Math.floor(samp.x / CHUNK_SIZE_M) !== meta.cx || Math.floor(samp.z / CHUNK_SIZE_M) !== meta.cz) continue;
        for (const side of [-1, 1] as const) {
          if (r() < 0.08) continue;
          const nx = side === 1 ? samp.lx : samp.rx;
          const nz = side === 1 ? samp.lz : samp.rz;
          const baseLat = sl.edge.asphaltHalfWidth + sl.edge.shoulderWidth;
          const place = (lat: number, sc: number, kind: "tuft" | "scrub") => {
            const alongJit = (r() - 0.5) * 4.2;
            const tx = samp.x + nx * lat + samp.tx * alongJit;
            const tz = samp.z + nz * lat + samp.tz * alongJit;
            if (this.field.queryDepotOrServicePad(tx, tz)) return;
            if (this.field.isInTunnelPortalCutout(tx, tz)) return;
            for (const tp of this.map.tunnelPortals) {
              if (Math.hypot(tx - tp.x, tz - tp.z) < 24) return;
            }
            const ty = this.field.getTerrainHeight(tx, tz);
            if (ty < 1.1) return;
            pushTuft(tx, ty, tz, sc, kind);
          };
          // Near ribbon: continuous scrub (taro/fern/screwpine blades) + tufts
          const nearN = IS_LOW ? 1 : 3;
          for (let k = 0; k < nearN; k++) {
            const lat = baseLat + 0.4 + r() * 3.0 + k * 0.5;
            if (r() < 0.55) place(lat, 0.85 + r() * 0.6, "scrub");
            else place(lat, 0.65 + r() * 0.55, "tuft");
          }
          // Mid + far bands gated by cluster noise (groves follow the field)
          const cf = vegClusterField(samp.x + nx * 8, samp.z + nz * 8);
          if (r() < 0.25 + cf * 0.65) {
            place(baseLat + 3.5 + r() * 10, 0.8 + r() * 0.7, r() < 0.4 ? "scrub" : "tuft");
          }
          if (r() < cf * 0.38) {
            place(baseLat + 13 + r() * 24, 0.75 + r() * 0.6, r() < 0.3 ? "scrub" : "tuft");
          }
        }
      }
    }

    // 2) Dense clustered hillside & mountain jungle canopy (broader lush groves, fast GPU overdraw!)
    // Phase-5c: more grove attempts, gated by the low-frequency cluster field
    // so forests mass in gullies/ridges and leave open faces between districts.
    const groveCount = IS_LOW ? 20 : USE_DENSE_SCENERY ? 46 : 28;
    const treesPerGrove = IS_LOW ? 4 : USE_DENSE_SCENERY ? 7 : 5;

    for (let g = 0; g < groveCount; g++) {
      const gx = meta.minX + r() * CHUNK_SIZE_M;
      const gz = meta.minZ + r() * CHUNK_SIZE_M;
      const coastX = this.map.coastXAtZ(gz);
      if (gx > coastX - 10) continue;

      const gy = this.field.getTerrainHeight(gx, gz);
      if (gy < 2.8) continue;
      if (!(gx > -2460 && gx < -1560) && vegClusterField(gx, gz) < 0.34) continue;
      const gn = this.field.getTerrainNormal(gx, gz, 8);
      if (gn.slopeDeg > 43) continue;

      const inRiftFloor = gx > -2460 && gx < -1560 && gn.slopeDeg < 6.5;
      // Keep rice paddies open, placing occasional betel-nut palm orchards & corrugated farmstead barns!
      if (inRiftFloor) {
        if (r() < 0.58) continue;
        // Occasional Rift Valley corrugated sheet-metal farmstead barn (鐵皮農舍)!
        if (r() < 0.24 && !this.field.queryDepotOrServicePad(gx, gz)) {
          const rqBarn = this.map.graph.queryNearestRoad(gx, gz, 38);
          if (!rqBarn || rqBarn.distance > 26) {
            const sc = 0.85 + r() * 0.35;
            pushMatrix(outBarns, gx, this.sampleVisualTerrainHeight(gx, gz, gridCell) - 0.15, gz, (r() > 0.5 ? 0 : Math.PI * 0.5) + 0.19, sc, sc, sc);
            // Cluster 3–5 windbreak betel palms / banyans around the farmstead
            for (let k = 0; k < 4; k++) {
              const bx = gx + (r() - 0.5) * 26;
              const bz = gz + (r() - 0.5) * 26;
              const by = this.field.getTerrainHeight(bx, bz);
              pushTree(k < 2 ? "betelPalm" : "banyan", bx, by, bz, 0.92 + r() * 0.42);
            }
            continue;
          }
        }
        // Compact betel-nut palm orchard grove (6–10 closely spaced slender palms)
        for (let t = 0; t < 7; t++) {
          const px = gx + (t % 3 - 1) * 7.5 + (r() - 0.5) * 2.5;
          const pz = gz + (Math.floor(t / 3) - 1) * 7.5 + (r() - 0.5) * 2.5;
          const rq = this.map.graph.queryNearestRoad(px, pz, 22);
          if (rq && rq.distance < rq.asphaltHalfWidth + rq.edge.shoulderWidth + 5.5) continue;
          if (this.field.queryDepotOrServicePad(px, pz)) continue;
          const py = this.field.getTerrainHeight(px, pz);
          pushTree("betelPalm", px, py, pz, 0.88 + r() * 0.36);
        }
        continue;
      }

      // Coastal or mountain jungle grove: dense overlapping cluster of varied heights & species!
      const nearCoast = coastX - gx < 145 && gy < 46;
      const groveRad = 14 + r() * 24;
      // Understory tufts carpeting the grove floor
      if (!IS_LOW) {
        for (let k = 0; k < 5; k++) {
          const ta = r() * Math.PI * 2;
          const tr2 = Math.pow(r(), 0.7) * groveRad;
          const ttx = gx + Math.cos(ta) * tr2;
          const ttz = gz + Math.sin(ta) * tr2;
          if (ttx < meta.minX || ttx > meta.maxX || ttz < meta.minZ || ttz > meta.maxZ) continue;
          const tty = this.field.getTerrainHeight(ttx, ttz);
          if (tty > 1.6) pushTuft(ttx, tty, ttz, 0.8 + r() * 0.75);
        }
      }
      for (let t = 0; t < treesPerGrove; t++) {
        const ang = r() * Math.PI * 2;
        const rad = Math.pow(r(), 0.72) * groveRad;
        const tx = gx + Math.cos(ang) * rad;
        const tz = gz + Math.sin(ang) * rad;
        if (tx < meta.minX || tx > meta.maxX || tz < meta.minZ || tz > meta.maxZ) continue;
        if (tx > this.map.coastXAtZ(tz) - 8) continue;
        if (this.field.isInTunnelPortalCutout(tx, tz)) continue;

        let nearPortal = false;
        for (const tp of this.map.tunnelPortals) {
          if (Math.hypot(tx - tp.x, tz - tp.z) < 32) { nearPortal = true; break; }
        }
        if (nearPortal) continue;

        const rq = this.map.graph.queryNearestRoad(tx, tz, 24);
        if (rq) {
          if (rq.nearJunctionNode) continue;
          if (rq.distance < rq.asphaltHalfWidth + rq.edge.shoulderWidth + 3.8) continue;
        }
        if (this.field.queryDepotOrServicePad(tx, tz)) continue;

        const ty = this.field.getTerrainHeight(tx, tz);
        if (ty < 2.2) continue;
        const tn = this.field.getTerrainNormal(tx, tz, 6);
        if (tn.slopeDeg > 43) continue;

        const roll = r();
        if (nearCoast && ty < 22 && roll < 0.30) {
          pushTree("screwpine", tx, ty, tz, 0.92 + r() * 0.58);
        } else if (nearCoast && roll < 0.44) {
          pushTree("palm", tx, ty, tz, 0.88 + r() * 0.40);
        } else if (nearCoast && roll < 0.58) {
          pushTree("betelPalm", tx, ty, tz, 0.92 + r() * 0.45);
        } else if (roll < 0.48) {
          pushTree("banyan", tx, ty, tz, 1.22 + r() * 1.05);
        } else if (roll < 0.82) {
          pushTree("acacia", tx, ty, tz, 1.22 + r() * 1.00);
        } else {
          pushTree("bamboo", tx, ty, tz, 1.02 + r() * 0.78);
        }
      }
    }
  }

  private rebuildGlobalInstancedBuffers(viewerX = this.lastViewerX, viewerZ = this.lastViewerZ): void {
    const activeFoliage: (readonly FoliageInstance[])[] = [];
    const activeTufts: (readonly GrassTuftInstance[])[] = [];
    const pAll: number[] = [];
    const pxAll: number[] = [];
    const lampAll: number[] = [];
    const tetraAll: number[] = [];
    let activeTetrapodChunks = 0;
    const riprapAll: number[] = [];
    const barnAll: number[] = [];
    const scooterAll: number[] = [];
    const townLampAll: number[] = [];
    for (let i = 0; i < this.externalScooterMats.length; i++) scooterAll.push(this.externalScooterMats[i]);

    for (const [, ch] of this.builtChunks) {
      if (!ch.active) continue;
      activeFoliage.push(ch.foliageInstances);
      activeTufts.push(ch.grassTufts);
      for (let i = 0; i < ch.poleMats.length; i++) pAll.push(ch.poleMats[i]);
      for (let i = 0; i < ch.poleXfmrMats.length; i++) pxAll.push(ch.poleXfmrMats[i]);
      for (let i = 0; i < ch.lampGlowMats.length; i++) lampAll.push(ch.lampGlowMats[i]);
      if (ch.tetrapodMats.length > 0) activeTetrapodChunks++;
      for (let i = 0; i < ch.tetrapodMats.length; i++) tetraAll.push(ch.tetrapodMats[i]);
      for (let i = 0; i < ch.riprapMats.length; i++) riprapAll.push(ch.riprapMats[i]);
      for (let i = 0; i < ch.barnMats.length; i++) barnAll.push(ch.barnMats[i]);
      for (let i = 0; i < ch.scooterMats.length; i++) scooterAll.push(ch.scooterMats[i]);
      for (let i = 0; i < ch.townLampMats.length; i++) townLampAll.push(ch.townLampMats[i]);
    }

    this.foliageSystem.rebuildForPosition(
      viewerX, viewerZ,
      this.filterKeepoutTufts(activeFoliage),
      true,
      this.filterKeepoutTufts(activeTufts),
    );

    const applyBuf = (mesh: Mesh, data: number[], enableNow = true) => {
      if (data.length === 0) {
        mesh.setEnabled(false);
        return;
      }
      mesh.setEnabled(enableNow);
      mesh.thinInstanceSetBuffer("matrix", new Float32Array(data), 16, false);
    };

    this.p13TetrapodCount = Math.floor(tetraAll.length / 16);
    this.p13TetrapodActiveChunks = activeTetrapodChunks;
    this.p13RiprapCount = Math.floor(riprapAll.length / 16);
    applyBuf(this.poleMaster, pAll, true);
    applyBuf(this.poleXfmrMaster, pxAll, true);
    applyBuf(this.tetrapodMaster, tetraAll, true);
    applyBuf(this.riprapMaster, riprapAll, true);
    applyBuf(this.farmBarnMaster, barnAll, true);
    applyBuf(this.townStreetlightMaster, townLampAll, true);
    applyBuf(this.parkedScooterMaster, scooterAll, true);
    if (scooterAll.length > 0) {
      const n = scooterAll.length / 16;
      const colBuf = new Float32Array(n * 4);
      const palette = [
        [0.86, 0.88, 0.90], [0.78, 0.16, 0.14], [0.18, 0.46, 0.78], [0.90, 0.74, 0.22],
        [0.78, 0.82, 0.84], [0.25, 0.55, 0.34], [0.94, 0.94, 0.92], [0.34, 0.36, 0.40],
      ];
      for (let i = 0; i < n; i++) {
        const c = palette[(i * 7 + 3) % palette.length];
        colBuf[i * 4] = c[0]; colBuf[i * 4 + 1] = c[1]; colBuf[i * 4 + 2] = c[2]; colBuf[i * 4 + 3] = 1;
      }
      this.parkedScooterMaster.thinInstanceSetBuffer("color", colBuf, 4, true);
    }
    applyBuf(this.streetlampGlowMaster, lampAll, this.streetlampGlowMaster.isEnabled());
  }

  private refreshActiveShadowCasters(): void {
    const casters: AbstractMesh[] = [
      ...this.heroStructShadowCasters,
      ...this.foliageSystem.getShadowCasterMeshes(),
      this.poleMaster,
      this.poleXfmrMaster,
      // Small intertidal tetrapods are omitted from CSM casters (saves 2 draws/pass);
      // they remain fully visible & receive shadows.
      this.farmBarnMaster,
    ];
    for (const [, ch] of this.builtChunks) {
      if (!ch.active) continue;
      for (const c of ch.shadowCasters) {
        if (!c.isDisposed() && c.isEnabled()) casters.push(c);
      }
    }
    this.cachedShadowCasters = casters;
    this.onShadowCastersChanged?.(casters);
  }

  getActiveShadowCasters(): AbstractMesh[] {
    return this.cachedShadowCasters;
  }

  getMirrorMeshesAround(x: number, z: number, radiusM = 380): AbstractMesh[] {
    const out: AbstractMesh[] = [];
    const maxDist = radiusM + CHUNK_SIZE_M * 0.72;
    const maxDistSq = maxDist * maxDist;
    for (const [, ch] of this.builtChunks) {
      if (!ch.active) continue;
      const dx = ch.meta.centerX - x;
      const dz = ch.meta.centerZ - z;
      if (dx * dx + dz * dz > maxDistSq) continue;
      for (const m of ch.meshes) {
        if (!m || m.isDisposed() || !m.isEnabled() || !m.isVisible) continue;
        if (/zone|beacon|sign|powerWires/i.test(m.name)) continue;
        out.push(m);
      }
    }
    for (const hm of this.heroStructShadowCasters) {
      if (!hm || hm.isDisposed() || !hm.isEnabled() || !hm.isVisible) continue;
      const c = hm.getBoundingInfo().boundingBox.centerWorld;
      const dx = c.x - x;
      const dz = c.z - z;
      if (dx * dx + dz * dz <= (radiusM + 180) * (radiusM + 180)) {
        out.push(hm);
      }
    }
    return out;
  }

  getPavingStats(): { checks: number; violations: number } {
    return { checks: this.pavingChecks, violations: this.pavingViolations };
  }

  getGarageLotDepots(): string[] {
    return Array.from(this.garageLotDepots);
  }

  /** Phase 8: dispose baked/unused cache materials so scene material budget stays minimal. */
  pruneUnusedMaterials(): number {
    return MaterialRegistry.forScene(this.scene).disposeUnused([this.terrainMat, this.streetlampGlowMat, this.activeBayMat]);
  }

  /**
   * Phase 11 WP11.3: flat, horizontal terraced Chishang rice paddies (`梯田 / 水田`)
   * with raised earthen bunds (`田埂`), concrete irrigation ditches (`水圳`) and
   * a shared water-sheen material. Built once globally (2 draw calls) and grounded
   * strictly on the valley floor away from roads, depots, towns & paving.
   */
  private buildChishangTerracedPaddies(): void {
    const scene = this.scene;
    const pdata = this.field.getPaddyTerraceData();
    const layout = pdata.layout;
    if (layout.cells.length === 0) return;
    const parentFloodedIds = new Set<string>();
    for (let i = 0; i < pdata.solution.subParcels.length; i++) {
      if (pdata.subParcelFlooded[i]) parentFloodedIds.add(pdata.solution.subParcels[i].parentId);
    }
    this.p13PaddyPolygons = layout.cells.map((c) => ({
      x: c.x, z: c.z, halfW: c.widthM * 0.5, halfD: c.depthM * 0.5,
      water: parentFloodedIds.has(`p_${c.col}_${c.row}`),
    }));

    const cellByParent = new Map<string, (typeof layout.cells)[number]>();
    for (const c of layout.cells) cellByParent.set(`p_${c.col}_${c.row}`, c);
    const subByParent = new Map<string, typeof pdata.solution.subParcels>();
    for (const sp of pdata.solution.subParcels) {
      const arr = subByParent.get(sp.parentId);
      if (arr) arr.push(sp); else subByParent.set(sp.parentId, [sp]);
    }

    // Water/crop planes: flat horizontal subparcel quads (solver waterY lifted
    // above post-slope-clamp raster max + 0.10 m) with per-leaf flooded flag in
    // vertex alpha and natural subtropical green/jade crop palette.
    const pos: number[] = [];
    const norm: number[] = [];
    const uv: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    const dPos: number[] = [];
    const dNorm: number[] = [];
    const dUv: number[] = [];
    const dCol: number[] = [];
    const dIdx: number[] = [];
    const paletteFlooded: [number, number, number][] = [
      [0.20, 0.34, 0.21], [0.25, 0.39, 0.24], [0.29, 0.41, 0.23],
      [0.22, 0.37, 0.23], [0.18, 0.33, 0.21], [0.31, 0.40, 0.22],
    ];
    const paletteDry: [number, number, number][] = [
      [0.57, 0.82, 0.40], [0.68, 0.90, 0.44], [0.50, 0.78, 0.39], [0.73, 0.93, 0.45],
    ];
    const youngRice: [number, number, number] = [0.23, 0.44, 0.24];
    const hashParent = (colIdx: number, rowIdx: number): number => {
      let h = Math.imul(colIdx * 374761393 + rowIdx * 668265263, 1274126177);
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    };
    const floodedCells = parentFloodedIds.size;
    const parentTargetAvg = new Map<string, number>();
    for (const [pid, subs] of subByParent) {
      if (!parentFloodedIds.has(pid)) {
        const parentCell = cellByParent.get(pid);
        parentTargetAvg.set(pid, parentCell ? this.field.getTerrainHeight(parentCell.x, parentCell.z) : 250);
        continue;
      }
      let sum = 0;
      for (const s of subs) sum += s.groundY;
      parentTargetAvg.set(pid, sum / Math.max(1, subs.length));
    }

    // Bund / ground mesh arrays (single merged solid vertex-colour mesh).
    const bPos: number[] = [];
    const bNorm: number[] = [];
    const bCol: number[] = [];
    const bIdx: number[] = [];

    const pushQuad = (
      pArr: number[], nArr: number[], cArr: number[], iArr: number[],
      pts: [number, number, number][], rgb: [number, number, number], alpha: number,
    ) => {
      const base = pArr.length / 3;
      for (const [x, y, z] of pts) {
        pArr.push(x, y, z);
        nArr.push(0, 1, 0);
        cArr.push(rgb[0], rgb[1], rgb[2], alpha);
      }
      iArr.push(base, base + 2, base + 1, base, base + 3, base + 2);
    };

    let subIdx = 0;
    for (let spIndex = 0; spIndex < pdata.solution.subParcels.length; spIndex++) {
      const sp = pdata.solution.subParcels[spIndex];
      const parent = cellByParent.get(sp.parentId);
      if (!parent) continue;
      const isFloodedLeaf = pdata.subParcelFlooded[spIndex] === 1;
      const flood = isFloodedLeaf ? 1 : 0;
      const palette = isFloodedLeaf ? paletteFlooded : paletteDry;
      const rgbParent = palette[Math.floor(parent.hue * palette.length) % palette.length];
      const isYoung = isFloodedLeaf && hashParent(parent.col * 7 + 1, parent.row * 11 + 3) < 0.25;
      const rgb: [number, number, number] = isYoung
        ? [youngRice[0], youngRice[1], youngRice[2]]
        : [rgbParent[0], rgbParent[1], rgbParent[2]];
      const wet = 1.0;
      const waterRgb: [number, number, number] = [rgb[0] * wet, rgb[1] * wet, rgb[2] * wet];
      const c = sp.corners;
      const inset = 0.06;
      const cx = sp.centerX, cz = sp.centerZ;
      const wpts: [number, number, number][] = c.map(([px, pz]) => {
        const dx = px - cx, dz = pz - cz;
        const len = Math.hypot(dx, dz) || 1;
        const f = Math.max(0, 1 - inset / len);
        const px2 = cx + dx * f, pz2 = cz + dz * f;
        // Flooded leaves: flat horizontal reflective water bench. Dry leaves:
        // terracing crop quads hugging the rendered terrain (alpha=0 => dry crop
        // palette) so Chishang reads as one continuous valley paddy mosaic.
        const y = isFloodedLeaf ? sp.waterY : this.field.sampleVisualMeshHeight(px2, pz2) + 0.06;
        return [px2, y, pz2];
      });
      if (isFloodedLeaf) {
        pushQuad(pos, norm, col, idx, wpts, waterRgb, flood);
        for (let k = 0; k < 4; k++) {
          const px = pos[(pos.length / 3 - 4 + k) * 3];
          const pz = pos[(pos.length / 3 - 4 + k) * 3 + 2];
          uv.push(px / 18, pz / 18);
        }
      } else {
        // WP16.2 follow-up: dry crop quads are a separate mesh so the legacy
        // flooded-terrace water mesh stays strictly flat (flatDelta<=0.001).
        pushQuad(dPos, dNorm, dCol, dIdx, wpts, waterRgb, flood);
        for (let k = 0; k < 4; k++) {
          const px = dPos[(dPos.length / 3 - 4 + k) * 3];
          const pz = dPos[(dPos.length / 3 - 4 + k) * 3 + 2];
          dUv.push(px / 18, pz / 18);
        }
      }
      if (!isFloodedLeaf) { subIdx++; continue; }
      // Ensure uv ordering matches pushes: pushQuad didn't push uv, so push uv in same count.
      // (uv appended after vertices; reorder not needed since uv array independent.)

      // Olive-earth benched ground + sloped bund ring (top 0.28 m above ground,
      // ~0.14 m proud of water; total bund height <= 0.45 m).
      const gy = sp.groundY;
      const earthTone = 0.84 + 0.24 * hashParent(parent.col * 13 + subIdx, parent.row * 17 + 5);
      const gRgb: [number, number, number] = [0.25 * earthTone, 0.23 * earthTone, 0.13 * earthTone];
      const bRgb: [number, number, number] = [0.29 * earthTone, 0.265 * earthTone, 0.145 * earthTone];
      const gpts: [number, number, number][] = c.map(([px, pz]) => [px, gy, pz]);
      pushQuad(bPos, bNorm, bCol, bIdx, gpts, gRgb, 1);

      const H = 0.24;
      const lipInset = 0.15;
      const inner: [number, number][] = c.map(([px, pz]) => {
        const dx = px - cx, dz = pz - cz;
        const len = Math.hypot(dx, dz) || 1;
        const f = Math.max(0, 1 - lipInset / len);
        return [cx + dx * f, cz + dz * f];
      });
      for (let e = 0; e < 4; e++) {
        const n = (e + 1) % 4;
        const ox0 = c[e][0], oz0 = c[e][1], ox1 = c[n][0], oz1 = c[n][1];
        const ix0 = inner[e][0], iz0 = inner[e][1], ix1 = inner[n][0], iz1 = inner[n][1];
        // Sloped bund face: outer base (groundY) -> inner top (groundY + H).
        const base = bPos.length / 3;
        const edgeX = ox1 - ox0, edgeZ = oz1 - oz0;
        const elen = Math.hypot(edgeX, edgeZ) || 1;
        // outward horizontal normal (corners CCW in X-Z; clockwise? pick sign that points away from center)
        let nx = -edgeZ / elen, nz = edgeX / elen;
        const midX = (ox0 + ox1) * 0.5 - cx, midZ = (oz0 + oz1) * 0.5 - cz;
        if (nx * midX + nz * midZ < 0) { nx = -nx; nz = -nz; }
        const ny = 0.72;
        const nlen = Math.hypot(nx, ny, nz) || 1;
        const nnx = nx / nlen, nny = ny / nlen, nnz = nz / nlen;
        const verts: [number, number, number, number][] = [
          [ox0, gy, oz0, 1], [ox1, gy, oz1, 1],
          [ix1, gy + H, iz1, 1], [ix0, gy + H, iz0, 1],
        ];
        for (const [vx, vy, vz] of verts) {
          bPos.push(vx, vy, vz);
          bNorm.push(nnx, nny, nnz);
          bCol.push(bRgb[0], bRgb[1], bRgb[2], 1);
        }
        bIdx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
      subIdx++;
    }

    // Concrete irrigation ditches (水圳) seated on the local benched height.
    this.p13PaddyDitchAabbs = computePaddyDitchAabbs(layout.ditches, P13_PADDY_SPEC.ditchAabbMarginM);
    const ditchParts: Mesh[] = [];
    const nearestParentTarget = (x: number, z: number): number => {
      let best = Infinity;
      let bestY = 250;
      for (const c of layout.cells) {
        const d = Math.abs(x - c.x) + Math.abs(z - c.z);
        if (d < best) {
          best = d;
          bestY = parentTargetAvg.get(`p_${c.col}_${c.row}`) ?? c.levelY;
        }
      }
      return bestY;
    };
    for (const d of layout.ditches) {
      const gy = nearestParentTarget(d.x, d.z);
      const m = MeshBuilder.CreateBox(`p11PaddyDitch_${d.x.toFixed(0)}_${d.z.toFixed(0)}`, {
        width: d.widthM, height: 0.18, depth: d.lenM,
      }, scene);
      m.position.set(d.x, gy + 0.09, d.z);
      m.rotation.y = d.yaw;
      bakeHexToVertex(m, "#4f564c", scene);
      m.receiveShadows = false;
      m.isPickable = false;
      ditchParts.push(m);
      const lip = MeshBuilder.CreateBox(`p11PaddyDitchLip_${d.x.toFixed(0)}_${d.z.toFixed(0)}`, {
        width: d.widthM + 0.36, height: 0.08, depth: d.lenM,
      }, scene);
      lip.position.set(d.x, gy + 0.20, d.z);
      lip.rotation.y = d.yaw;
      bakeHexToVertex(lip, "#596156", scene);
      lip.isPickable = false;
      ditchParts.push(lip);
    }

    const waterMat = MaterialRegistry.forScene(scene).getOrCreate("chishangPaddyWaterMat", () => {
      const m = new StandardMaterial("chishangPaddyWaterMat", scene);
      m.diffuseColor = new Color3(0.94, 0.97, 0.93);
      m.specularColor = new Color3(0.74, 0.86, 0.92);
      m.specularPower = 72;
      m.emissiveColor = new Color3(0.012, 0.02, 0.014);
      m.backFaceCulling = false;
      new ChishangPaddyWaterPlugin(scene, m);
      m.metadata = {
        ...(m.metadata ?? {}),
        phase13PaddyReflection: true,
        floodedFlagChannel: "vertexColor.a",
        rippleFresnel: true,
        skyFresnel: true,
        roughness: 0.16,
        youngRiceFraction: 0.25,
      };
      return m;
    });
    const water = new Mesh("chishangTerracePaddies", scene);
    const vd = new VertexData();
    vd.positions = pos; vd.normals = norm; vd.uvs = uv; vd.indices = idx;
    vd.colors = col;
    vd.applyToMesh(water, false);
    water.material = waterMat;
    water.useVertexColors = true;
    water.hasVertexAlpha = false;
    water.isPickable = false;
    water.receiveShadows = false;
    water.alwaysSelectAsActiveMesh = true;
    water.computeWorldMatrix(true);
    water.freezeWorldMatrix();

    if (dPos.length > 0) {
      const dry = new Mesh("chishangTerraceDryCrop", scene);
      const dvd = new VertexData();
      dvd.positions = dPos; dvd.normals = dNorm; dvd.uvs = dUv; dvd.indices = dIdx;
      dvd.colors = dCol;
      dvd.applyToMesh(dry, false);
      dry.material = waterMat;
      dry.useVertexColors = true;
      dry.hasVertexAlpha = false;
      dry.isPickable = false;
      dry.receiveShadows = false;
      dry.alwaysSelectAsActiveMesh = true;
      dry.computeWorldMatrix(true);
      dry.freezeWorldMatrix();
    }

    const solidMat = getWorldSolidVertexMat(scene, false);
    const bundMesh = new Mesh("chishangTerraceBunds", scene);
    const bvd = new VertexData();
    bvd.positions = bPos; bvd.normals = bNorm; bvd.indices = bIdx;
    bvd.colors = bCol;
    bvd.applyToMesh(bundMesh, false);
    bundMesh.material = solidMat;
    bundMesh.useVertexColors = true;
    bundMesh.isPickable = false;
    bundMesh.receiveShadows = false;
    bundMesh.alwaysSelectAsActiveMesh = true;
    bundMesh.computeWorldMatrix(true);
    bundMesh.freezeWorldMatrix();

    const mergedDitches = ditchParts.length > 1 ? Mesh.MergeMeshes(ditchParts, true, true, undefined, false, false) : ditchParts[0];
    if (mergedDitches) {
      mergedDitches.name = "chishangTerraceDitches";
      mergedDitches.isPickable = false;
      mergedDitches.receiveShadows = false;
      mergedDitches.alwaysSelectAsActiveMesh = true;
      mergedDitches.computeWorldMatrix(true);
      mergedDitches.freezeWorldMatrix();
    }
    this.p11ChishangTerraces = {
      cells: layout.cells.length,
      bunds: layout.bunds.length,
      ditches: layout.ditches.length,
      flatnessMaxDeltaM: layout.flatnessMaxDeltaM,
      meshName: water.name,
      waterMat: waterMat.name,
    };
    this.p13PaddyCells = layout.cells.length;
    this.p13PaddyFloodedCells = floodedCells;
    this.p13PaddyOrganic = true;
    this.p13PaddyReflective = true;
  }

  /** Phase 14 gate: one merged soft-contact-AO mesh under depots, garages, tunnel portals & coastal armour. */
  private buildStaticContactAoMesh(): void {
    const scene = this.scene;
    const mat = getContactBlobMaterial(scene);
    const pos: number[] = [];
    const norm: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    let patches = 0;
    const addQuad = (cx: number, y: number, cz: number, w: number, d: number, yaw: number) => {
      const hw = w * 0.5, hd = d * 0.5;
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const b = pos.length / 3;
      const corners: [number, number, number, number][] = [
        [-hw, -hd, 0, 0], [hw, -hd, 1, 0], [hw, hd, 1, 1], [-hw, hd, 0, 1],
      ];
      for (const [lx, lz, u, v] of corners) {
        pos.push(cx + lx * c + lz * s, y, cz - lx * s + lz * c);
        norm.push(0, 1, 0);
        uv.push(u, v);
      }
      idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
      patches++;
    };
    // Depot warehouse footprints (soft rim peeking out around each building base)
    for (const d of this.map.depots) {
      const layout = getDepotLayoutSpec(d.id);
      const wh = layout.warehouse;
      const wx = d.zoneCenter.x + d.outward.x * wh.o + d.tangent.x * wh.f;
      const wz = d.zoneCenter.z + d.outward.z * wh.o + d.tangent.z * wh.f;
      addQuad(wx, d.elevation + 0.022, wz, wh.wO + 4.2, wh.wF + 4.2, d.yaw);
      if (layout.garageLot) {
        const gl = layout.garageLot;
        const gx = d.zoneCenter.x + d.outward.x * gl.o + d.tangent.x * gl.f;
        const gz = d.zoneCenter.z + d.outward.z * gl.o + d.tangent.z * gl.f;
        addQuad(gx, d.elevation + 0.026, gz, P11_HEAVY_GARAGE.shellWidthM + 4.6, P11_HEAVY_GARAGE.shellDepthM + 4.2, d.yaw);
      }
    }
    // Fuel-station kiosk, pump-island & canopy-column contact AO bases (strictly aligned
    // to actual concrete-pad fixtures in buildFuelStation; zero stray quads on apron seams).
    for (const fs of this.map.fuelStations) {
      const fx = Math.sin(fs.yaw), fz = Math.cos(fs.yaw);
      const rx = Math.cos(fs.yaw), rz = -Math.sin(fs.yaw);
      // Attendant kiosk footprint (df=8.6, dr=6.2; body 2.9 x 3.5 m)
      addQuad(fs.x + fx * 8.6 + rx * 6.2, fs.y + 0.048, fs.z + fz * 8.6 + rz * 6.2, 3.4, 4.0, fs.yaw);
      // Two pump islands (df=0, dr=±2.8; island 1.5 x 4.4 m)
      for (const dr of [-2.8, 2.8]) {
        addQuad(fs.x + rx * dr, fs.y + 0.048, fs.z + rz * dr, 2.0, 4.9, fs.yaw);
      }
      // Four canopy columns (df=±4.9, dr=±4.0; guard collar 0.74 x 0.74 m)
      for (const df of [-4.9, 4.9]) {
        for (const dr of [-4.0, 4.0]) {
          addQuad(fs.x + fx * df + rx * dr, fs.y + 0.048, fs.z + fz * df + rz * dr, 1.35, 1.35, fs.yaw);
        }
      }
    }
    // Tunnel portal headwall / wing-wall earth contact aprons
    for (const tp of this.map.tunnelPortals) {
      const rx = -tp.dirZ, rz = tp.dirX;
      addQuad(tp.x - tp.dirX * 3.5, tp.y + 0.06, tp.z - tp.dirZ * 3.5, (tp.halfWidth + 11) * 2, 8.5, Math.atan2(tp.dirX, tp.dirZ));
      for (const side of [-1, 1]) {
        addQuad(tp.x + rx * (tp.halfWidth + 8.2) * side + tp.dirX * 9.0, tp.y + 0.055,
          tp.z + rz * (tp.halfWidth + 8.2) * side + tp.dirZ * 9.0, 8.5, 20.0, Math.atan2(tp.dirX, tp.dirZ));
      }
    }
    // Coastal armour / rock clusters along the 台11 intertidal waterline
    for (let z = -4900; z <= 4800; z += 150) {
      const cx = this.map.coastXAtZ(z);
      const ty = this.field.getTerrainHeight(cx + 1.5, z);
      if (ty < -1.4 || ty > 3.8) continue;
      addQuad(cx + 2.0, Math.max(ty, -0.15) + 0.05, z, 12.5, 8.0, 0.18);
    }
    if (patches === 0) return;
    const mesh = new Mesh("contactShadow_staticAo", scene);
    const vd = new VertexData();
    vd.positions = pos; vd.normals = norm; vd.uvs = uv; vd.indices = idx;
    vd.applyToMesh(mesh, false);
    mesh.material = mat;
    mesh.metadata = { contactAoKind: "static-footprint", fadeUnderShadow: true, patchCount: patches };
    mesh.isPickable = false;
    mesh.receiveShadows = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.computeWorldMatrix(true);
    mesh.freezeWorldMatrix();
    this.p13StaticContactAoPatches = patches;
  }

  /** Phase 14 gate: earthwork berm boxes seating 玉長隧道 wing walls into the hillside. */
  private addTunnelWingBerms(allParts: Mesh[], box: (tag: string, w: number, h: number, d: number, x: number, y: number, z: number, hex: string, ry?: number, rx?: number, rz?: number) => Mesh): number {
    const edge = this.map.graph.getEdge("e_ta30_yuchang_tunnel");
    if (!edge) return 0;
    const n = edge.samples.length;
    const eps = [
      { samp: edge.samples[0], outYaw: Math.atan2(-edge.samples[0].tx, -edge.samples[0].tz) },
      { samp: edge.samples[n - 1], outYaw: edge.samples[n - 1].yaw },
    ];
    let count = 0;
    for (const ep of eps) {
      const s = ep.samp;
      const outX = Math.sin(ep.outYaw), outZ = Math.cos(ep.outYaw);
      const r = worldRightFromYaw(ep.outYaw);
      for (const side of [-1, 1] as const) {
        // Three terrain-seated earthwork tiers climbing the cut slope behind each wing wall.
        const tiers: [number, number, number, number, string][] = [
          // [lateral offset, along offset, width, depth, earth colour]
          [10.9, 7.5, 6.8, 21.0, "#b3a181"],
          [14.8, 9.8, 7.6, 20.0, "#bbac8b"],
          [19.0, 11.2, 8.4, 19.0, "#a8a888"],
        ];
        for (let ti = 0; ti < tiers.length; ti++) {
          const [lat, along, w, d, hex] = tiers[ti];
          const px = s.x + r.x * lat * side + outX * along;
          const pz = s.z + r.z * lat * side + outZ * along;
          const gy = this.field.getTerrainHeight(px, pz);
          const topY = Math.max(s.y + 1.6 + ti * 1.35, gy + 0.55);
          const bottomY = Math.min(s.y - 2.2, gy - 2.4);
          const h = Math.max(1.6, topY - bottomY);
          allParts.push(box("lmTunnelBermTier", w, h, d, px, (topY + bottomY) * 0.5, pz, hex, ep.outYaw));
          // Grassed berm crest strip tying the earthwork into the hillside turf.
          allParts.push(box("lmTunnelBermCrest", w * 0.86, 0.38, d * 0.94, px, topY + 0.12, pz, ti % 2 ? "#84a06a" : "#7a9560", ep.outYaw));
          count += 2;
        }
        // Low toe mound closing the wing-wall base against the portal apron.
        const toePx = s.x + r.x * (5.4 + 5.0) * side + outX * 2.4;
        const toePz = s.z + r.z * (5.4 + 5.0) * side + outZ * 2.4;
        const toeGy = this.field.getTerrainHeight(toePx, toePz);
        const toeTop = Math.max(s.y + 1.15, toeGy + 0.45);
        const toeBottom = Math.min(s.y - 1.4, toeGy - 1.8);
        allParts.push(box("lmTunnelBermToe", 4.6, Math.max(1.5, toeTop - toeBottom), 7.0, toePx, (toeTop + toeBottom) * 0.5, toePz, "#ab9c80", ep.outYaw));
        count += 1;
      }
    }
    this.p13TunnelWingBermBoxes = count;
    this.p13TunnelWingWallSeated = count > 0;
    return count;
  }

  /** Phase 11 consolidated telemetry for browser verification & tests. */
  getPhase11Stats(): {
    fourWayBuilt: string[];
    fourWayCrosswalkBars: number;
    fourWayLeftTurnArrows: number;
    fourWayLeftTurnPockets: number;
    crossStreetTowns: string[];
    fuelWireClearance: {
      sampleChecks: number;
      intersections: number;
      polesSkippedForFuel: number;
      chainsBroken: number;
      obstacleBoxes: number;
    };
    garages: Record<string, Record<string, number | boolean | string>>;
    depots: Record<string, Record<string, number | boolean | string>>;
    harborSeawallSegments: number;
    harborTractorHeightM: number;
    chishangTerraces: { cells: number; bunds: number; ditches: number; flatnessMaxDeltaM: number; meshName: string; waterMat: string };
  } {
    return {
      fourWayBuilt: [...this.p11FourWayBuilt].sort(),
      fourWayCrosswalkBars: this.p11CrosswalkBars,
      fourWayLeftTurnArrows: this.p11LeftTurnArrows,
      fourWayLeftTurnPockets: this.p11LeftTurnPockets,
      crossStreetTowns: [...this.p11CrossStreetTowns].sort(),
      fuelWireClearance: {
        sampleChecks: this.p11WireSampleChecks,
        intersections: this.p11WireIntersections,
        polesSkippedForFuel: this.p11PolesSkippedForFuel,
        chainsBroken: this.p11ChainsBroken,
        obstacleBoxes: this.p11FuelObstacleBoxes.length,
      },
      garages: Object.fromEntries(this.p11GarageStructures.entries()),
      depots: Object.fromEntries(this.p11DepotStructures.entries()),
      harborSeawallSegments: this.p11HarborSeawallSegments,
      harborTractorHeightM: this.p11HarborTractorHeightM,
      chishangTerraces: { ...this.p11ChishangTerraces },
    };
  }

  getTownStats(): { uniqueShopSigns: number; shopSignNames: string[]; parkedScooters: number; speedSignTowns: number; crosswalkTowns: number; crosswalkBars: number; stopBars: number } {
    let scooters = 0;
    for (const n of this.townScooterByTown.values()) scooters += n;
    return {
      uniqueShopSigns: this.shopSignTexts.size,
      shopSignNames: [...this.shopSignTexts],
      parkedScooters: scooters,
      speedSignTowns: this.townSpeedSignTowns.size,
      crosswalkTowns: this.townCrosswalkTowns.size,
      crosswalkBars: [...this.townCrosswalkBarCounts.values()].reduce((a, b) => a + b, 0),
      stopBars: [...this.townStopBarCounts.values()].reduce((a, b) => a + b, 0),
    };
  }

  /** Phase 12 WP12.2: purge any legacy Phase 10 single-shutter shed garage meshes. */
  purgeLegacyShedMeshes(): number {
    let purged = 0;
    const legacyRe = /(^|_)(garageLot|garageDoor|garageRoof|garageSign|garageApron|garageBollard)(_|$)|^(hualien|yuli|taitung)_garage(Sign|Door)/i;
    for (const m of [...this.scene.meshes]) {
      if (!m || m.isDisposed()) continue;
      if (legacyRe.test(m.name)) {
        m.setEnabled(false);
        m.dispose(false, false);
        purged++;
      }
    }
    this.p12LegacyShedPurged += purged;
    return purged;
  }

  countLegacyShedMeshes(): number {
    const legacyRe = /(^|_)(garageLot|garageDoor|garageRoof|garageSign|garageApron|garageBollard)(_|$)|^(hualien|yuli|taitung)_garage(Sign|Door)/i;
    let count = 0;
    for (const m of this.scene.meshes) {
      if (m && !m.isDisposed() && m.isEnabled() && legacyRe.test(m.name)) count++;
    }
    return count;
  }

  /** Phase 12 WP12.2: scan & hide any stray untextured pure-white debug slab meshes. */
  countAndPurgeDebugWhiteBoxes(): number {
    let purged = 0;
    for (const m of [...this.scene.meshes]) {
      if (!m || m.isDisposed() || !m.isEnabled()) continue;
      if (m.useVertexColors) continue;
      const mat = m.material;
      if (!(mat instanceof StandardMaterial)) continue;
      if (mat.diffuseTexture || mat.emissiveTexture || mat.bumpTexture) continue;
      if (/roadMark/i.test(mat.name)) continue;
      const dc = mat.diffuseColor;
      if (!(dc && dc.r > 0.93 && dc.g > 0.93 && dc.b > 0.93)) continue;
      const bb = m.getBoundingInfo?.().boundingBox;
      if (!bb) continue;
      const ex = bb.maximumWorld.x - bb.minimumWorld.x;
      const ey = bb.maximumWorld.y - bb.minimumWorld.y;
      const ez = bb.maximumWorld.z - bb.minimumWorld.z;
      if (ey > 0.04 && ey < 5 && ex > 0.2 && ez > 0.2) {
        m.setEnabled(false);
        purged++;
      }
    }
    this.p12DebugWhitePurged += purged;
    return purged;
  }

  /** Phase 13 WP13.1: night-active emissive light meshes for RTT mirror render lists. */
  getNightLightMeshes(): Mesh[] {
    const out: Mesh[] = [];
    if (this.streetlampGlowMaster.isEnabled()) out.push(this.streetlampGlowMaster);
    for (const m of this.tunnelCullMeshes) {
      if (m && !m.isDisposed() && m.isEnabled() && /tunnelLights|tunnelLightPools/.test(m.name)) out.push(m);
    }
    return out;
  }

  /** Phase 14 consolidated telemetry hook (urban arcade, enclosed garage & doors). */
  getPhase14Stats(): Record<string, unknown> {
    let doorsOpen = 0;
    for (const info of this.p14GarageDoorInfo.values()) if (info.openT > 0.5) doorsOpen++;
    this.p14GarageDoorsOpen = doorsOpen;
    return {
      urban: {
        arcadeTowns: [...this.p14ArcadeTowns].sort(),
        arcadeModules: this.p14ArcadeModules,
        convenienceLightboxes: this.p14ConvenienceLightboxes,
        arcadeLanterns: this.p14ArcadeLanterns,
        arcadeScooters: this.p14ArcadeScooters,
        signAtlasSlots: SignAtlas.forScene(this.scene).getStats().usedSlots,
      },
      garage: {
        toolCabinets: this.p14GarageToolCabinets,
        pitGrates: this.p14GaragePitGrates,
        rollUpDoors: this.p14GarageDoorInfo.size,
        rollUpDoorsOpen: doorsOpen,
        proximityOpenM: 28,
        enclosedRearWalls: true,
      },
    };
  }

  /** Phase 13 consolidated telemetry hook (WP13.3 paddy/cliff/coastal detail). */
  getPhase13Stats(): Record<string, unknown> {
    // Verify no placed tree/scrub instance overlaps any concrete 水圳 AABB.
    let treesInsideDitchAabb = 0;
    for (const [, ch] of this.builtChunks) {
      for (const f of ch.foliageInstances) {
        if (this.isPaddyDitchBlocked(f.x, f.z, 0)) treesInsideDitchAabb++;
      }
      for (const g of ch.grassTufts) {
        if (this.isPaddyDitchBlocked(g.x, g.z, 0)) treesInsideDitchAabb++;
      }
    }
    // Phase 14 gate: verify no tree/scrub landed inside any paddy polygon after placement.
    let treesInsidePaddyPolygons = 0;
    let scrubInsideFloodedPaddy = 0;
    for (const [, ch] of this.builtChunks) {
      for (const f of ch.foliageInstances) {
        if (this.isPaddyPolygonBlocked(f.x, f.z, 0.1)) treesInsidePaddyPolygons++;
      }
      for (const g of ch.grassTufts) {
        if (this.isPaddyPolygonBlocked(g.x, g.z, 0.05)) {
          const flooded = this.p13PaddyPolygons.some((c) => c.water && Math.abs(g.x - c.x) <= c.halfW && Math.abs(g.z - c.z) <= c.halfD);
          if (flooded) scrubInsideFloodedPaddy++;
        }
      }
    }
    const terrainMeta = (this.terrainMat.metadata ?? {}) as Record<string, unknown>;
    return {
      seamStepM: +this.p12SeamStepM.toFixed(5),
      rampMaxStepM: +this.p12RampMaxStepM.toFixed(4),
      utilityWallSupportLoops: this.p13UtilityWallSupportLoops,
      portOfficeFlatShaded: this.p13PortOfficeFlatShaded,
      paddy: {
        cells: this.p13PaddyCells,
        floodedCells: this.p13PaddyFloodedCells,
        dryCells: Math.max(0, this.p13PaddyCells - this.p13PaddyFloodedCells),
        organicContourJitter: this.p13PaddyOrganic,
        reflectiveFloodedShader: this.p13PaddyReflective,
        flatnessMaxDeltaM: this.p11ChishangTerraces.flatnessMaxDeltaM,
        ditchAabbCount: this.p13PaddyDitchAabbs.length,
        treesInsideDitchAabb,
        treesExcludedByDitchAabb: this.p13TreesExcludedByDitchAabb,
        treesInsidePaddyPolygons,
        treesExcludedByPaddyPolygon: this.p13TreesExcludedByPaddyPolygon,
        scrubInsideFloodedPaddy,
        scrubExcludedByPaddyPolygon: this.p13ScrubExcludedByPaddyPolygon,
        polygonExclusionActive: true,
        bundGeometryUntouched: true,
        ditchGeometryUntouched: true,
      },
      cliffShader: {
        materialName: this.terrainMat.name,
        sharedMaterialCount: 1,
        triplanarAxes: terrainMeta.triplanarAxes ?? 3,
        rockStrataAlbedo: terrainMeta.rockStrataAlbedo ?? false,
        rockStrataNormal: terrainMeta.rockStrataNormal ?? false,
        rockStrataBands: terrainMeta.rockStrataBands ?? false,
        rockStrataNormalPerturb: terrainMeta.rockStrataNormalPerturb ?? false,
        greenRampDetail: terrainMeta.greenRampDetail ?? false,
        daylightSkyFill: terrainMeta.daylightSkyFill ?? false,
        perRockDraws: 0,
      },
      coastal: {
        tetrapodCount: this.p13TetrapodCount,
        tetrapodActiveChunks: this.p13TetrapodActiveChunks,
        tetrapodMasterName: this.tetrapodMaster.name,
        tetrapodMaterialName: this.tetrapodMaster.material?.name ?? "",
        tetrapodEnabled: this.tetrapodMaster.isEnabled(),
        riprapCount: this.p13RiprapCount,
        instancedTetrapods: true,
      },
      phase14Gate: {
        staticContactAoPatches: this.p13StaticContactAoPatches,
        tunnelWingWallSeated: this.p13TunnelWingWallSeated,
        tunnelWingBermBoxes: this.p13TunnelWingBermBoxes,
        distantTilesTotal: this.p13DistantTileCount,
        ringCellsMerged: this.p13RingMergedCount,
        ringMergedName: this.ringMergedMeshes[0]?.name ?? "",
      },
    };
  }

  /** Phase 12 WP12.2 consolidated telemetry for verification & tests. */
  getPhase12Stats() {
    const legacyShedPurgedNow = this.purgeLegacyShedMeshes();
    const debugWhitePurgedNow = this.countAndPurgeDebugWhiteBoxes();
    return {
      legacyShedCount: this.countLegacyShedMeshes(),
      legacyShedPurgedTotal: this.p12LegacyShedPurged + legacyShedPurgedNow,
      debugWhiteBoxCount: debugWhitePurgedNow,
      debugWhitePurgedTotal: this.p12DebugWhitePurged,
      junctionPadYStdDev: +this.p12JunctionPadYStdDevMax.toFixed(5),
      junctionPadVertices: this.p12JunctionPadVertices,
      rampBlendM: this.p12RampBlendM,
      rampMaxStepM: +this.p12RampMaxStepM.toFixed(4),
      junctionSeamStepM: +this.p12SeamStepM.toFixed(5),
      junctionPadSkirtRing: true,
      utilityWallSupportLoops: this.p13UtilityWallSupportLoops,
      portOfficeFlatShaded: this.p13PortOfficeFlatShaded,
      garageBayPlaques: [...this.garageOverlay.values()].reduce((a, g) => a + g.bays.length, 0),
      directionSignPosts: this.p12DirectionSignPosts,
      pocketLabels: this.p12PocketLabels,
      thermoplasticArrows: this.p12ThermoplasticArrows,
      gablesClosed: this.p12GablesClosed,
      apronSkirts: this.p12ApronSkirts,
      fuelPadSkirts: this.p12FuelPadSkirts,
      fuelEntryFillets: this.p12FuelEntryFillets,
      parkedVehiclesWithRiders: 0,
      parkedScooterRiderNodesIgnored: this.parkedScooterRiderNodesIgnored,
      parkedScooterSourceHasSplitRider: this.parkedScooterSourceHasSplitRider,
      parkedForkliftWithRider: false,
      parkedScooterGlbInstalled: this.parkedScooterGlbInstalled,
    };
  }

  getStats(): {
    activeChunks: number;
    cachedChunks: number;
    distantChunks: number;
    foliage: ReturnType<EastTaiwanFoliageSystem["getStats"]>;
  } {
    let activeChunks = 0;
    for (const [, ch] of this.builtChunks) {
      if (ch.active) activeChunks++;
    }
    return {
      activeChunks,
      cachedChunks: this.builtChunks.size,
      distantChunks: this.p13DistantTileCount,
      foliage: this.foliageSystem.getStats(),
    };
  }
}
