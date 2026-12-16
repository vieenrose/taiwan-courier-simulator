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
} from "@babylonjs/core";
import { IS_LOW, USE_DENSE_SCENERY, USE_PBR } from "../quality";
import { MaterialRegistry } from "../engine/materialRegistry";
import { SignAtlas } from "../engine/signAtlas";
import { bakeHexToVertex, bakeSolidColorToVertex } from "../engine/meshOptimizer";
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
import type { TerrainField } from "./terrainField";
import { getDepotBays, type DockingBayPose } from "../career/dockingController";
import { buildTerrainPatchMesh, getTerrainSplatMaterial } from "./terrainSystem";
import {
  buildRoadEdgeSlice,
  buildJunctionBundle,
  buildBridgeBundle,
  buildTunnelBundle,
  buildSanxiantaiBridge,
  getRoadAsphaltMaterial,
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
  const mat = MaterialRegistry.forScene(scene).getSolid("powerWireDark", "#25292e", { backFaceCulling: false });
  mesh.material = mat;
  mesh.isPickable = false;
  mesh.receiveShadows = false;
  mesh.computeWorldMatrix(true);
  mesh.freezeWorldMatrix();
  return mesh;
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

  private readonly terrainMat: StandardMaterial;
  private readonly chunkMetaMap = new Map<string, ChunkMeta>();
  private readonly builtChunks = new Map<string, BuiltChunk>();
  private readonly distantChunks: { scx: number; scz: number; cx: number; cz: number; mesh: Mesh }[] = [];
  private readonly heroStructMeshes: Mesh[] = [];
  private readonly heroStructShadowCasters: Mesh[] = [];

  // Global ThinInstance masters (few draw calls for thousands of props!)
  private readonly poleMaster: Mesh;
  private readonly poleXfmrMaster: Mesh;
  private readonly streetlampGlowMaster: Mesh;
  private readonly streetlampGlowMat: StandardMaterial;
  private readonly tetrapodMaster: Mesh;
  private readonly riprapMaster: Mesh;
  private readonly farmBarnMaster: Mesh;

  // Low-profile painted ETS2 corner bay indicator (toned down so bays read as clean painted lines!)
  private readonly activeBayRoot: TransformNode;
  private readonly activeBayMesh: Mesh;
  private readonly activeBayMat: StandardMaterial;
  private activeDepotId: string | null = null;
  private explicitDockBay: DockingBayPose | null = null;
  private activeBayColorHex = "#dce6ef";

  private lastCenterCx = Number.NaN;
  private lastCenterCz = Number.NaN;
  private lastViewerX = 1050;
  private lastViewerZ = 3950;
  private seq = 0;
  private activeSetDirty = true;
  private cachedShadowCasters: AbstractMesh[] = [];
  private onShadowCastersChanged?: (casters: AbstractMesh[]) => void;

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

    const reg = MaterialRegistry.forScene(scene);
    // Subtle weathered-paint bay chevron indicator (never garish neon!)
    this.activeBayMat = reg.getSolid("ets2BayBracket", "#dce6ef", {
      emissive: "#9bb2c6",
      alpha: 0.62,
      backFaceCulling: false,
      mutableKey: "ets2BayBracket",
    });
    this.activeBayMat.disableLighting = true;
    this.activeBayRoot = new TransformNode("activeDockBayRoot", scene);
    this.activeBayMesh = this.buildCornerChevronBracketMesh();
    this.activeBayMesh.parent = this.activeBayRoot;
    this.activeBayRoot.setEnabled(false);

    // 5-species alpha-tested foliage system (replaces ALL icosphere lollipop trees!)
    this.foliageSystem = new EastTaiwanFoliageSystem(scene);
    this.poleMaster = createUtilityPoleMaster(scene, false);
    this.poleXfmrMaster = createUtilityPoleMaster(scene, true);
    this.tetrapodMaster = createTetrapodMaster(scene);
    this.riprapMaster = createRiprapMaster(scene);
    this.farmBarnMaster = createFarmBarnMaster(scene);

    // Warm sodium/LED night streetlamp lens master (dims by day, glows warmly at dusk/night!)
    this.streetlampGlowMat = reg.getSolid("streetlampNightGlow", "#ffd88a", {
      emissive: "#ffbd52",
      mutableKey: "streetlampNightGlow",
    });
    this.streetlampGlowMat.disableLighting = true;
    this.streetlampGlowMaster = MeshBuilder.CreateBox("globalStreetlampBulbs", { width: 0.44, height: 0.08, depth: 0.22 }, scene);
    this.streetlampGlowMaster.material = this.streetlampGlowMat;
    this.streetlampGlowMaster.isPickable = false;
    this.streetlampGlowMaster.receiveShadows = false;
    this.streetlampGlowMaster.alwaysSelectAsActiveMesh = true;
    this.streetlampGlowMaster.setEnabled(false);

    this.indexWorldIntoChunks();
    this.buildDistantMountainBackdrop();
    this.buildGlobalHeroStructures();
  }

  /** Adjust roadside & depot streetlamp glow brightness for 24h day/night cycle. */
  setNightFactor(night01: number): void {
    const n = Math.max(0, Math.min(1, night01));
    this.streetlampGlowMaster.setEnabled(n > 0.12 && (this.streetlampGlowMaster.thinInstanceCount ?? 0) > 0);
    // Warm amber sodium glow (calibrated below bloom white-out threshold!)
    this.streetlampGlowMat.emissiveColor.set(0.96 * n, 0.70 * n, 0.30 * n);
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
      this.getOrCreateMeta(cx, cz).towns.push(t);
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

  private buildDistantMountainBackdrop(): void {
    const superSize = CHUNK_SIZE_M * 2;
    const minScx = Math.floor(-4680 / superSize);
    const maxScx = Math.floor(1800 / superSize);
    const minScz = Math.floor(-5400 / superSize);
    const maxScz = Math.floor(5400 / superSize);
    const subs = IS_LOW ? 6 : 8;

    for (let scx = minScx; scx <= maxScx; scx++) {
      const minX = scx * superSize;
      for (let scz = minScz; scz <= maxScz; scz++) {
        const minZ = scz * superSize;
        const patch = buildTerrainPatchMesh(this.scene, this.field, {
          name: `distantTerrain_${scx}_${scz}`,
          minX,
          maxX: minX + superSize,
          minZ,
          maxZ: minZ + superSize,
          subdivisions: subs,
          material: this.terrainMat,
          yOffset: 0,
          cutTunnelPortals: false,
          receiveShadows: false,
        });
        this.distantChunks.push({
          scx,
          scz,
          cx: minX + superSize * 0.5,
          cz: minZ + superSize * 0.5,
          mesh: patch,
        });
      }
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
    }

    const sxt = this.map.landmarks.find((l) => l.kind === "sanxiantai");
    if (sxt) {
      const sb = buildSanxiantaiBridge(this.scene, sxt.x - 6, sxt.z);
      this.heroStructMeshes.push(...sb.meshes);
      this.heroStructShadowCasters.push(...sb.shadowCasters);
    }
  }

  private buildCornerChevronBracketMesh(): Mesh {
    const scene = this.scene;
    const parts: Mesh[] = [];
    const hw = 2.05;
    const hl = 7.25;
    const armX = 1.05;
    const armZ = 1.55;
    const thick = 0.12;
    const h = 0.34;

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const bx = MeshBuilder.CreateBox("cbx", { width: armX, height: 0.05, depth: thick }, scene);
        bx.position.set(sx * (hw - armX * 0.5), 0.07, sz * hl);
        parts.push(bx);

        const bz = MeshBuilder.CreateBox("cbz", { width: thick, height: 0.05, depth: armZ }, scene);
        bz.position.set(sx * hw, 0.07, sz * (hl - armZ * 0.5));
        parts.push(bz);

        const post = MeshBuilder.CreateBox("cbp", { width: 0.10, height: h, depth: 0.10 }, scene);
        post.position.set(sx * hw, h * 0.5 + 0.05, sz * hl);
        parts.push(post);
      }
    }

    const rearBar = MeshBuilder.CreateBox("cbrear", { width: hw * 1.45, height: 0.06, depth: 0.14 }, scene);
    rearBar.position.set(0, 0.07, -hl);
    parts.push(rearBar);

    const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
    merged.name = "ets2ActiveBayBrackets";
    merged.material = this.activeBayMat;
    merged.isPickable = false;
    return merged;
  }

  private applyActiveBayTransform(): void {
    const bay = this.explicitDockBay ?? (() => {
      if (!this.activeDepotId) return null;
      const d = this.map.depots.find((x) => x.id === this.activeDepotId);
      return d ? getDepotBays(d).pickupBay : null;
    })();
    if (!bay) {
      this.activeBayRoot.setEnabled(false);
      return;
    }
    this.activeBayRoot.setEnabled(true);
    this.activeBayRoot.position.set(bay.centerX, bay.centerY + 0.04, bay.centerZ);
    this.activeBayRoot.rotation.set(0, bay.yaw, 0);
    this.activeBayRoot.scaling.set(bay.widthM / 4.1, 1, bay.lengthM / 14.5);

    const col = Color3.FromHexString(this.activeBayColorHex);
    this.activeBayMat.diffuseColor.copyFrom(col);
    this.activeBayMat.emissiveColor.set(col.r * 0.72, col.g * 0.72, col.b * 0.72);
  }

  setActiveDepot(depotId: string | null): void {
    this.activeDepotId = depotId;
    if (!this.explicitDockBay) {
      this.activeBayColorHex = "#dce6ef";
      this.applyActiveBayTransform();
    }
  }

  setActiveDockingBay(bay: DockingBayPose | null, colorHex = "#dce6ef"): void {
    this.explicitDockBay = bay;
    this.activeBayColorHex = colorHex;
    this.applyActiveBayTransform();
  }

  animateZones(timeSec: number): void {
    if (!this.activeBayRoot.isEnabled()) return;
    // Subtle restrained pulse so bay markers read as painted industrial markings unless actively docking
    const base = this.explicitDockBay ? 0.68 : 0.44;
    this.activeBayMat.alpha = base + 0.14 * Math.sin(timeSec * 3.0);
  }

  ensureAroundImmediate(x: number, z: number): void {
    this.updateStreaming(x, z, true);
  }

  updateStreaming(x: number, z: number, immediate = false): void {
    this.lastViewerX = x;
    this.lastViewerZ = z;
    const superSize = CHUNK_SIZE_M * 2;
    const pscx = Math.floor(x / superSize);
    const pscz = Math.floor(z / superSize);
    const cellUnchanged = !immediate && pscx === this.lastCenterCx && pscz === this.lastCenterCz && !this.activeSetDirty;
    if (cellUnchanged) {
      // Still keep LOD0/LOD1/LOD2 foliage buckets fresh as the truck drives through a chunk!
      const activeFoliage: (readonly FoliageInstance[])[] = [];
      const activeTufts: (readonly GrassTuftInstance[])[] = [];
      for (const [, ch] of this.builtChunks) if (ch.active) { activeFoliage.push(ch.foliageInstances); activeTufts.push(ch.grassTufts); }
      this.foliageSystem.rebuildForPosition(x, z, activeFoliage, false, activeTufts);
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
    const maxBuildThisFrame = immediate ? missingToBuild.length : 4;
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

    const distantMaxDistSq = (IS_LOW ? 3000 : 5200) ** 2;
    for (const dc of this.distantChunks) {
      const inDetailBlock =
        Math.abs(dc.scx - pscx) <= superRad && Math.abs(dc.scz - pscz) <= superRad;
      if (inDetailBlock) {
        const k00 = this.chunkKey(dc.scx * 2, dc.scz * 2);
        const k10 = this.chunkKey(dc.scx * 2 + 1, dc.scz * 2);
        const k01 = this.chunkKey(dc.scx * 2, dc.scz * 2 + 1);
        const k11 = this.chunkKey(dc.scx * 2 + 1, dc.scz * 2 + 1);
        const anyBuilt =
          this.builtChunks.has(k00) || this.builtChunks.has(k10) ||
          this.builtChunks.has(k01) || this.builtChunks.has(k11);
        dc.mesh.setEnabled(!anyBuilt);
      } else {
        const dSq = (dc.cx - x) * (dc.cx - x) + (dc.cz - z) * (dc.cz - z);
        dc.mesh.setEnabled(dSq <= distantMaxDistSq);
      }
    }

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
    const poleChains: Vector3[][] = [];

    // 1. Heightmapped 4-channel triplanar splatmap terrain patch
    const subs = meta.hasTunnelPortal ? 36 : IS_LOW ? 16 : 24;
    const terrainPatch = buildTerrainPatchMesh(this.scene, this.field, {
      name: `terrainChunk_${cx}_${cz}`,
      minX: meta.minX,
      maxX: meta.maxX,
      minZ: meta.minZ,
      maxZ: meta.maxZ,
      subdivisions: subs,
      material: this.terrainMat,
      yOffset: 0,
      cutTunnelPortals: meta.hasTunnelPortal,
      receiveShadows: true,
    });
    meshes.push(terrainPatch);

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
        { minX: meta.minX, minZ: meta.minZ, cell: CHUNK_SIZE_M / (meta.hasTunnelPortal ? 36 : IS_LOW ? 16 : 24) },
      );
      rawMergeable.push(...built.meshes);
      shadowCasters.push(...built.shadowCasters);

      // Authentic Taiwanese utility poles + transformers + night streetlamps + sagging catenary wires!
      if (sl.edge.style !== "bridge" && sl.edge.style !== "tunnel") {
        const step = IS_LOW ? 84 : 52;
        const chain: Vector3[] = [];
        let poleIdx = 0;
        for (let s = Math.max(sl.edge.trimStart + 20, sl.sStart); s < Math.min(sl.edge.length - sl.edge.trimEnd - 20, sl.sEnd); s += step) {
          const samp = this.map.graph.sampleEdgeAtS(sl.edge, s);
          if (Math.floor(samp.x / CHUNK_SIZE_M) !== cx || Math.floor(samp.z / CHUNK_SIZE_M) !== cz) continue;
          const px = samp.x + samp.rx * (sl.edge.asphaltHalfWidth + sl.edge.shoulderWidth + 2.3);
          const pz = samp.z + samp.rz * (sl.edge.asphaltHalfWidth + sl.edge.shoulderWidth + 2.3);
          if (this.field.queryDepotOrServicePad(px, pz)) continue;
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
        for (let s = sl.sStart + 6; s < sl.sEnd - 6; s += 14) {
          const samp = this.map.graph.sampleEdgeAtS(sl.edge, s);
          if (Math.floor(samp.x / CHUNK_SIZE_M) !== cx || Math.floor(samp.z / CHUNK_SIZE_M) !== cz) continue;
          const coastX = this.map.coastXAtZ(samp.z);
          // Place clusters along rocky seawall toe / shoreline east of 台11線
          if (coastX - samp.x > 130) continue;
          for (let k = 0; k < 2; k++) {
            const tx = coastX - 2 + (pr() - 0.5) * 14;
            const tz = samp.z + (pr() - 0.5) * 10;
            const ty = this.field.getTerrainHeight(tx, tz);
            if (ty > -1.4 && ty < 4.5) {
              const sc = 0.85 + pr() * 0.45;
              pushMatrix(tetrapodMats, tx, ty + 0.55 * sc, tz, pr() * Math.PI * 2, sc, sc, sc, (pr() - 0.5) * 0.6, (pr() - 0.5) * 0.6);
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
      const wires = buildPowerWiresMesh(this.scene, `chunk_${cx}_${cz}_powerWires`, poleChains);
      if (wires) meshes.push(wires);
    }

    // 3. Clean intersections & bilingual direction gantries
    for (const jn of meta.junctions) {
      const jb = buildJunctionBundle(this.scene, this.map.graph, jn);
      rawMergeable.push(...jb.meshes);
      shadowCasters.push(...jb.shadowCasters);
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

    // 6. Town Shophouses (透天厝)
    for (const town of meta.towns) {
      const tb = this.buildTownBuildings(town, cx, cz);
      rawMergeable.push(...tb.meshes);
      shadowCasters.push(...tb.shadowCasters);
    }

    // Merge static road/junction/building/sign meshes inside this chunk by material
    const mergedStatics = mergeByMaterial(this.scene, rawMergeable, `chunk_${cx}_${cz}`);
    meshes.push(...mergedStatics);
    for (const m of mergedStatics) {
      if (!/roadMesh|roadShoulder|jctStopBar|jctGore|depotPad/i.test(m.name)) {
        shadowCasters.push(m);
      }
    }

    // 7. Dense 5-Species East Taiwan Foliage + Rift Valley Corrugated Farmsteads!
    this.populateChunkVegetationAndBarns(meta, foliageInstances, barnMats, grassTufts);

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
    const faceYaw = Math.atan2(outX, outZ);

    const place = (localFwd: number, localOut: number, localY: number) =>
      new Vector3(
        dep.zoneCenter.x + fwdX * localFwd + outX * localOut,
        y + localY,
        dep.zoneCenter.z + fwdZ * localFwd + outZ * localOut,
      );

    // 1) Paved asphalt driveway flare bridging cleanly from road edge
    const edge = this.map.graph.getEdge(dep.edgeId);
    const roadHalfW = edge ? edge.asphaltHalfWidth : 6.6;
    const apronEdgeOut = 4.5 - 16.0;
    const roadEdgeOut = -dep.offsetM + roadHalfW - 0.25;
    const gapW = Math.max(2.0, apronEdgeOut - roadEdgeOut + 1.2);
    const gapCenterOut = (roadEdgeOut + apronEdgeOut) * 0.5;
    {
      const flare = MeshBuilder.CreateBox(`depotDriveway_${dep.id}_roadMesh`, { width: gapW, height: 0.05, depth: 36 }, scene);
      flare.position.copyFrom(place(0, gapCenterOut, 0.008));
      flare.rotation.y = dep.yaw;
      flare.material = getRoadAsphaltMaterial(scene, "plain");
      flare.receiveShadows = true;
      flare.isPickable = false;
      mergeableMeshes.push(flare);
    }

    // 2) Weathered concrete depot yard apron (tire tracks, oil stains, expansion joints!)
    const reg = MaterialRegistry.forScene(scene);
    const sharedApronMat = reg.getOrCreate("chunkDepotApronMat", () => depotApronMaterial(scene, "depotApronShared"));
    const sheetMetalMat = getCorrugatedWarehouseMaterial(scene);
    const sharedRoofMat = reg.getOrCreate("chunkDepotRoofMat", () => roofMaterial(scene, "depotRoofShared", "#3f534c"));
    const sharedDoorMat = reg.getOrCreate("chunkDepotDoorMat", () => rollerDoorMaterial(scene, "depotRollerDoorShared"));
    const concMat = getBridgeConcreteMaterial(scene);
    const steelMat = getGuardrailMaterial(scene);

    const pad = MeshBuilder.CreateBox(`depotPad_${dep.id}_pad`, { width: 32, height: 0.06, depth: 54 }, scene);
    pad.position.copyFrom(place(0, 4.5, 0.01));
    pad.rotation.y = dep.yaw;
    pad.material = sharedApronMat;
    pad.receiveShadows = true;
    pad.isPickable = false;
    mergeableMeshes.push(pad);

    // 2b) Phase-5c shotcrete retaining wall on the highway cut edge of the
    // pad (lattice slope protection) with embankment weed scrub at its toe.
    {
      const roadSideY = this.field.getTerrainHeight(place(0, -16, 0).x, place(0, -16, 0).z);
      const wallH = Math.max(1.1, Math.min(4.2, roadSideY - y + 1.4));
      const retWall = MeshBuilder.CreateBox(`depotRetainingWall_${dep.id}`, { width: 0.55, height: wallH, depth: 50 }, scene);
      retWall.position.copyFrom(place(0, -11.9, wallH * 0.5 - 0.45));
      retWall.rotation.y = dep.yaw;
      retWall.material = getShotcreteRetainingMaterial(scene);
      retWall.receiveShadows = true;
      retWall.isPickable = false;
      mergeableMeshes.push(retWall);
      shadowCasters.push(retWall);
      if (outTufts && !IS_LOW) {
        const wr = mulberry32(hashSeed(dep.zoneCenter.x | 0, dep.zoneCenter.z | 0, 777001));
        for (let f = -23; f <= 23; f += 3.5 + wr() * 3) {
          const p = place(f + (wr() - 0.5) * 2, -12.7 - wr() * 1.2, 0);
          const ty = this.field.getTerrainHeight(p.x, p.z);
          outTufts.push({
            x: p.x, y: ty - 0.05, z: p.z, ry: wr() * Math.PI * 2, s: 0.8 + wr() * 0.7,
            tintR: 0.85 + wr() * 0.25, tintG: 0.95 + wr() * 0.2, tintB: 0.75 + wr() * 0.2,
            kind: wr() < 0.5 ? "scrub" : "tuft",
          });
        }
      }
    }

    // 3) Weighbridge weathered steel deck plate + subtle yellow safety curbs
    const wbDeck = MeshBuilder.CreateBox(`depotWeighbridge_${dep.id}_pad`, { width: 4.2, height: 0.06, depth: 15.5 }, scene);
    wbDeck.position.copyFrom(place(-1.5, -1.2, 0.045));
    wbDeck.rotation.y = dep.yaw;
    bakeHexToVertex(wbDeck, "#5c6266", scene);
    wbDeck.receiveShadows = true;
    mergeableMeshes.push(wbDeck);

    // 4) Taiwanese Ribbed Sheet-Metal Warehouse (鐵皮屋) + Pitched Gable Roof + Loading Canopy!
    const wh = MeshBuilder.CreateBox(`depotWarehouse_${dep.id}`, { width: 13.5, height: 8.2, depth: 26 }, scene);
    wh.position.copyFrom(place(2, 13.5, 4.1));
    wh.rotation.y = dep.yaw;
    wh.material = sheetMetalMat;
    wh.receiveShadows = true;
    mergeableMeshes.push(wh);
    shadowCasters.push(wh);

    // Pitched two-slope corrugated steel gable roof overhanging eaves
    for (const side of [-1, 1]) {
      const slope = MeshBuilder.CreateBox(`depotRoofSlope_${dep.id}_${side}`, { width: 8.2, height: 0.32, depth: 27.4 }, scene);
      slope.position.copyFrom(place(2, 13.5 + side * 3.65, 9.05));
      slope.rotation.set(0, dep.yaw, -side * 0.22);
      slope.material = sharedRoofMat;
      slope.receiveShadows = true;
      mergeableMeshes.push(slope);
      shadowCasters.push(slope);
    }

    // Cantilevered steel loading bay rain canopy projecting out over roll-up dock doors!
    const canopy = MeshBuilder.CreateBox(`depotCanopy_${dep.id}`, { width: 4.6, height: 0.24, depth: 22.0 }, scene);
    canopy.position.copyFrom(place(2, 4.65, 5.75));
    canopy.rotation.set(0, dep.yaw, 0.14);
    canopy.material = sharedRoofMat;
    canopy.receiveShadows = true;
    mergeableMeshes.push(canopy);
    shadowCasters.push(canopy);

    // Steel canopy support struts
    for (const df of [-8.0, 2.0, 12.0]) {
      const strut = MeshBuilder.CreateBox(`depotStrut_${dep.id}_${df}`, { width: 3.4, height: 0.14, depth: 0.14 }, scene);
      strut.position.copyFrom(place(df, 5.2, 6.25));
      strut.rotation.set(0, dep.yaw, -0.35);
      strut.material = steelMat;
      mergeableMeshes.push(strut);
    }

    // Twin roll-up warehouse dock doors facing the yard (-outward)
    for (const df of [-3.2, 6.8]) {
      const door = MeshBuilder.CreateBox(`depotDoor_${dep.id}_${df}`, { width: 5.2, height: 4.8, depth: 0.22 }, scene);
      door.position.copyFrom(place(df, 6.70, 2.4));
      door.rotation.y = faceYaw;
      door.material = sharedDoorMat;
      mergeableMeshes.push(door);
    }

    // Bilingual Green Depot Header Sign mounted cleanly ABOVE the cantilevered loading canopy!
    const signAtlas = SignAtlas.forScene(scene);
    const header = MeshBuilder.CreatePlane(`depotSign_${dep.id}`, { width: 9.6, height: 2.0 }, scene);
    header.position.copyFrom(place(2, 6.56, 7.72));
    header.rotation.y = faceYaw;
    signAtlas.applyHighwaySign(header, [`${dep.nameZh}貨運站`], dep.nameEn.toUpperCase());
    mergeableMeshes.push(header);

    // 5) Perimeter Concrete Low Wall & Industrial Fence Posts (enclosing back & both ends cleanly!)
    {
      // North & South end perimeter concrete walls (localFwd = ±26.5 m)
      for (const endF of [-26.5, 26.5]) {
        const wall = MeshBuilder.CreateBox(`depotWallEnd_${dep.id}_${endF}`, { width: 31.0, height: 1.55, depth: 0.32 }, scene);
        wall.position.copyFrom(place(endF, 4.5, 0.78));
        wall.rotation.y = dep.yaw;
        wall.material = concMat;
        wall.receiveShadows = true;
        mergeableMeshes.push(wall);
        shadowCasters.push(wall);

        // Chain-link top fence posts & horizontal top rail above low concrete wall
        const topRail = MeshBuilder.CreateBox(`depotFenceTop_${dep.id}_${endF}`, { width: 31.0, height: 0.08, depth: 0.08 }, scene);
        topRail.position.copyFrom(place(endF, 4.5, 2.55));
        topRail.rotation.y = dep.yaw;
        topRail.material = steelMat;
        mergeableMeshes.push(topRail);

        for (let lo = -10.5; lo <= 19.5; lo += 5.0) {
          const post = MeshBuilder.CreateBox(`depotFPost_${dep.id}`, { width: 0.09, height: 1.15, depth: 0.09 }, scene);
          post.position.copyFrom(place(endF, lo, 2.02));
          post.rotation.y = dep.yaw;
          post.material = steelMat;
          mergeableMeshes.push(post);
        }
      }
      // Front highway-side short wing walls flanking the wide 26 m entrance gate!
      for (const sEnd of [-1, 1]) {
        const fWall = MeshBuilder.CreateBox(`depotFrontWall_${dep.id}_${sEnd}`, { width: 0.34, height: 1.55, depth: 12.5 }, scene);
        fWall.position.copyFrom(place(sEnd * 20.2, -11.2, 0.78));
        fWall.rotation.y = dep.yaw;
        fWall.material = concMat;
        fWall.receiveShadows = true;
        mergeableMeshes.push(fWall);
        shadowCasters.push(fWall);
      }
    }

    // 6) Taiwanese Entrance Guardhouse (警衛室) + Boom Barrier Gate at entrance corner (localFwd = -17.5, localOut = -8.6)!
    {
      const ghBody = MeshBuilder.CreateBox(`depotGuard_${dep.id}`, { width: 2.8, height: 2.65, depth: 3.4 }, scene);
      ghBody.position.copyFrom(place(-17.8, -8.5, 1.32));
      ghBody.rotation.y = dep.yaw;
      bakeHexToVertex(ghBody, "#d2d4cc", scene);
      ghBody.receiveShadows = true;
      mergeableMeshes.push(ghBody);
      shadowCasters.push(ghBody);

      const ghWin = MeshBuilder.CreateBox(`depotGuardWin_${dep.id}`, { width: 2.92, height: 0.95, depth: 2.6 }, scene);
      ghWin.position.copyFrom(place(-17.8, -8.5, 1.72));
      ghWin.rotation.y = dep.yaw;
      bakeHexToVertex(ghWin, "#2b3d4a", scene);
      mergeableMeshes.push(ghWin);

      const ghRoof = MeshBuilder.CreateBox(`depotGuardRoof_${dep.id}`, { width: 3.5, height: 0.28, depth: 4.1 }, scene);
      ghRoof.position.copyFrom(place(-17.8, -8.5, 2.76));
      ghRoof.rotation.y = dep.yaw;
      bakeHexToVertex(ghRoof, "#275b44", scene);
      mergeableMeshes.push(ghRoof);

      // Raised boom barrier post + upright red/white gate arm
      const gatePost = MeshBuilder.CreateBox(`depotGatePost_${dep.id}`, { width: 0.35, height: 1.15, depth: 0.35 }, scene);
      gatePost.position.copyFrom(place(-15.5, -8.6, 0.58));
      gatePost.rotation.y = dep.yaw;
      bakeHexToVertex(gatePost, "#d6a424", scene);
      mergeableMeshes.push(gatePost);

      const gateArm = MeshBuilder.CreateBox(`depotGateArm_${dep.id}`, { width: 0.10, height: 4.2, depth: 0.12 }, scene);
      gateArm.position.copyFrom(place(-15.5, -8.6, 2.85));
      gateArm.rotation.set(0.18, dep.yaw, 0);
      bakeHexToVertex(gateArm, "#d8382c", scene);
      mergeableMeshes.push(gateArm);
    }

    // 7) Industrial Yard Clutter: Parked Yellow Forklift, Stacked Wooden Pallets & Steel Drums, Yard Floodlight Poles!
    {
      // Parked Yellow Industrial Forklift near loading dock (localFwd = -8.5, localOut = 4.6)
      const fkBody = MeshBuilder.CreateBox(`depotForkBody_${dep.id}`, { width: 1.35, height: 1.15, depth: 2.35 }, scene);
      fkBody.position.copyFrom(place(-8.5, 4.6, 0.72));
      fkBody.rotation.y = dep.yaw + 0.32;
      bakeHexToVertex(fkBody, "#df9c1e", scene);
      mergeableMeshes.push(fkBody);
      shadowCasters.push(fkBody);

      const fkCage = MeshBuilder.CreateBox(`depotForkCage_${dep.id}`, { width: 1.18, height: 1.15, depth: 1.25 }, scene);
      fkCage.position.copyFrom(place(-8.5, 4.6, 1.78));
      fkCage.rotation.y = dep.yaw + 0.32;
      bakeHexToVertex(fkCage, "#25292e", scene);
      mergeableMeshes.push(fkCage);

      const fkMast = MeshBuilder.CreateBox(`depotForkMast_${dep.id}`, { width: 0.92, height: 2.65, depth: 0.24 }, scene);
      fkMast.position.copyFrom(place(-7.3, 4.25, 1.35));
      fkMast.rotation.y = dep.yaw + 0.32;
      bakeHexToVertex(fkMast, "#2b3036", scene);
      mergeableMeshes.push(fkMast);

      // Stacked Wooden Pallets & Wrapped Freight Crates near warehouse wall (clear of Bay A & Bay B!)
      const palletSpots: [number, number, number][] = [
        [-11.8, 5.2, 0.1],
        [-11.8, 6.7, -0.05],
        [-13.4, 5.6, 0.22],
        [10.2, 5.4, -0.1],
      ];
      for (let pi = 0; pi < palletSpots.length; pi++) {
        const [pf, po, dYaw] = palletSpots[pi];
        const pal = MeshBuilder.CreateBox(`depotPallet_${dep.id}_${pi}`, { width: 1.2, height: 0.16, depth: 1.2 }, scene);
        pal.position.copyFrom(place(pf, po, 0.10));
        pal.rotation.y = dep.yaw + dYaw;
        bakeHexToVertex(pal, "#9a764c", scene);
        mergeableMeshes.push(pal);

        if (pi < 3) {
          const crate = MeshBuilder.CreateBox(`depotCrate_${dep.id}_${pi}`, { width: 1.05, height: 0.95 + (pi % 2) * 0.35, depth: 1.05 }, scene);
          crate.position.copyFrom(place(pf, po, 0.65 + (pi % 2) * 0.17));
          crate.rotation.y = dep.yaw + dYaw;
          bakeHexToVertex(crate, pi === 1 ? "#c6b99c" : "#8e6b44", scene);
          mergeableMeshes.push(crate);
          shadowCasters.push(crate);
        }
      }

      // Blue steel chemical/oil drums beside service bay
      for (const df of [-19.2, -19.9, -19.5]) {
        const drum = MeshBuilder.CreateCylinder(`depotDrum_${dep.id}`, { diameter: 0.60, height: 0.92, tessellation: 8 }, scene);
        drum.position.copyFrom(place(df, 5.8 + (df === -19.5 ? 0.62 : 0), 0.48));
        bakeHexToVertex(drum, df === -19.5 ? "#8b3124" : "#22537a", scene);
        mergeableMeshes.push(drum);
      }

      // Twin tall yard floodlight poles illuminating depot apron at night!
      for (const lf of [-23.5, 23.5]) {
        const lPole = MeshBuilder.CreateCylinder(`depotLightPole_${dep.id}`, { diameterTop: 0.18, diameterBottom: 0.28, height: 9.2, tessellation: 6 }, scene);
        const lp = place(lf, -7.2, 4.6);
        lPole.position.copyFrom(lp);
        lPole.material = steelMat;
        mergeableMeshes.push(lPole);
        shadowCasters.push(lPole);

        const bulbPos = place(lf, -6.5, 9.15);
        pushMatrix(lampGlowMats, bulbPos.x, bulbPos.y, bulbPos.z, dep.yaw, 1.8, 1.4, 1.8);
      }
    }

    // Phase-5b soft contact-AO blobs grounding warehouse, forklift, pallets & drums
    // (merged into one draw call with the shared blob material)
    {
      const blobMat = getContactBlobMaterial(scene);
      const addBlob = (tag: string, lf: number, lo: number, w: number, d: number, yawOff = 0) => {
        const b = MeshBuilder.CreateGround(`contactShadow_${dep.id}_${tag}`, { width: w, height: d }, scene);
        b.position.copyFrom(place(lf, lo, 0.062));
        b.rotation.y = dep.yaw + yawOff;
        b.material = blobMat;
        b.isPickable = false;
        b.receiveShadows = false;
        mergeableMeshes.push(b);
      };
      addBlob("warehouse", 2, 13.5, 16.5, 29.5);
      addBlob("forklift", -8.5, 4.6, 3.6, 4.2, 0.32);
      addBlob("pallets", -12.4, 5.9, 4.6, 3.4, 0.1);
      addBlob("drums", -19.5, 6.0, 2.6, 2.2);
      addBlob("guardhouse", -17.8, -8.5, 4.2, 5.0);
    }

    // Service bay canopy sign (`加油 · 維修 · 休息`)
    const svcPost = MeshBuilder.CreateCylinder(`depotSvcPost_${dep.id}`, { diameter: 0.16, height: 3.4, tessellation: 6 }, scene);
    svcPost.position.copyFrom(place(-17, 2.5, 1.7));
    svcPost.material = steelMat;
    mergeableMeshes.push(svcPost);

    const svcBoard = MeshBuilder.CreatePlane(`depotSvcSign_${dep.id}`, { width: 3.6, height: 1.2 }, scene);
    svcBoard.position.copyFrom(place(-17, 2.4, 3.6));
    svcBoard.rotation.y = dep.yaw;
    signAtlas.applyShopSign(svcBoard, "加油·維修·休息", "#125c3a", "#ffffff");
    mergeableMeshes.push(svcBoard);

    // 8) Weathered Painted Depot Bay Markings (subtle painted concrete stripes — ZERO neon overlays!)
    const addPaintedBay = (tag: string, cf: number, co: number, bayW: number, bayL: number, lineHex: string) => {
      const hw = bayW * 0.5;
      const hl = bayL * 0.5;
      const stripeW = 0.14;
      const sy = 0.052;
      for (const s of [-1, 1]) {
        const side = MeshBuilder.CreateBox(`baySide_${dep.id}_${tag}_${s}`, { width: stripeW, height: 0.012, depth: bayL }, scene);
        side.position.copyFrom(place(cf, co + s * hw, sy));
        side.rotation.y = dep.yaw;
        bakeHexToVertex(side, lineHex, scene);
        mergeableMeshes.push(side);

        const end = MeshBuilder.CreateBox(`bayEnd_${dep.id}_${tag}_${s}`, { width: bayW + stripeW, height: 0.012, depth: stripeW }, scene);
        end.position.copyFrom(place(cf + s * hl, co, sy));
        end.rotation.y = dep.yaw;
        bakeHexToVertex(end, lineHex, scene);
        mergeableMeshes.push(end);
      }
      for (const df of [-hl * 0.55, 0, hl * 0.55]) {
        const dash = MeshBuilder.CreateBox(`bayDash_${dep.id}_${tag}_${df}`, { width: 0.10, height: 0.011, depth: 1.9 }, scene);
        dash.position.copyFrom(place(cf + df, co, sy));
        dash.rotation.y = dep.yaw;
        bakeHexToVertex(dash, "#cfd5d8", scene);
        mergeableMeshes.push(dash);
      }
    };

    addPaintedBay("apron", 1.5, -1.8, 3.8, 14.2, "#cfd5d8");
    addPaintedBay("dock", 15.6, 2.9, 3.9, 14.2, "#c6a234");

    // Raised concrete loading dock platform & rubber dock bumpers right at rear of Bay B
    const dockPlat = MeshBuilder.CreateBox(`dockPlat_${dep.id}`, { width: 4.8, height: 1.25, depth: 2.2 }, scene);
    dockPlat.position.copyFrom(place(23.9, 2.9, 0.62));
    dockPlat.rotation.y = dep.yaw;
    bakeHexToVertex(dockPlat, "#84898d", scene);
    dockPlat.receiveShadows = true;
    mergeableMeshes.push(dockPlat);
    shadowCasters.push(dockPlat);

    const dockLip = MeshBuilder.CreateBox(`dockLip_${dep.id}`, { width: 4.84, height: 0.16, depth: 0.14 }, scene);
    dockLip.position.copyFrom(place(22.78, 2.9, 1.18));
    dockLip.rotation.y = dep.yaw;
    bakeHexToVertex(dockLip, "#c6a234", scene);
    mergeableMeshes.push(dockLip);

    for (const doff of [-1.05, 1.05]) {
      const bumper = MeshBuilder.CreateBox(`dockBump_${dep.id}_${doff}`, { width: 0.36, height: 0.52, depth: 0.24 }, scene);
      bumper.position.copyFrom(place(22.70, 2.9 + doff, 0.96));
      bumper.rotation.y = dep.yaw;
      bakeHexToVertex(bumper, "#202429", scene);
      mergeableMeshes.push(bumper);

      const stop = MeshBuilder.CreateBox(`wheelStop_${dep.id}_${doff}`, { width: 1.15, height: 0.16, depth: 0.26 }, scene);
      stop.position.copyFrom(place(22.15, 2.9 + doff, 0.11));
      stop.rotation.y = dep.yaw;
      bakeHexToVertex(stop, "#c6a234", scene);
      mergeableMeshes.push(stop);
    }

    addPaintedBay("svc", -13.0, 0.0, 4.2, 10.0, "#4e7c9e");

    return { standaloneMeshes, mergeableMeshes, shadowCasters };
  }

  private buildFuelStationStructures(fs: FuelStationPlacement): { meshes: Mesh[]; shadowCasters: Mesh[] } {
    const scene = this.scene;
    const meshes: Mesh[] = [];
    const shadowCasters: Mesh[] = [];
    const reg = MaterialRegistry.forScene(scene);
    const y = fs.y;

    const sharedApronMat = reg.getOrCreate("chunkDepotApronMat", () => depotApronMaterial(scene, "depotApronShared"));
    const pad = MeshBuilder.CreateBox(`fuelPad_${fs.id}_pad`, { width: 18, height: 0.05, depth: 26 }, scene);
    pad.position.set(fs.x, y + 0.015, fs.z);
    pad.rotation.y = fs.yaw;
    pad.material = sharedApronMat;
    pad.receiveShadows = true;
    meshes.push(pad);

    const canopy = MeshBuilder.CreateBox(`fuelCanopy_${fs.id}`, { width: 11.5, height: 1.0, depth: 15.5 }, scene);
    canopy.position.set(fs.x, y + 5.7, fs.z);
    canopy.rotation.y = fs.yaw;
    // Phase-6: bake solids to the shared vertex-colour material (frees 4 registry materials vs the <90 budget)
    bakeHexToVertex(canopy, "#14539a", scene);
    meshes.push(canopy);
    shadowCasters.push(canopy);

    const stripe = MeshBuilder.CreateBox(`fuelStripe_${fs.id}`, { width: 11.7, height: 0.34, depth: 15.7 }, scene);
    stripe.position.set(fs.x, y + 5.2, fs.z);
    stripe.rotation.y = fs.yaw;
    bakeHexToVertex(stripe, "#cc2d26", scene);
    meshes.push(stripe);

    const colMat = null; // (baked per-column below)
    const fx = Math.sin(fs.yaw), fz = Math.cos(fs.yaw);
    const rx = Math.cos(fs.yaw), rz = -Math.sin(fs.yaw);
    for (const df of [-4.6, 4.6]) {
      for (const dr of [-3.6, 3.6]) {
        const col = MeshBuilder.CreateBox(`fuelCol_${fs.id}`, { width: 0.55, height: 5.2, depth: 0.55 }, scene);
        col.position.set(fs.x + fx * df + rx * dr, y + 2.6, fs.z + fz * df + rz * dr);
        col.rotation.y = fs.yaw;
        void colMat;
        bakeHexToVertex(col, "#e6e8ea", scene);
        meshes.push(col);
      }
    }

    const pump = MeshBuilder.CreateBox(`fuelPump_${fs.id}`, { width: 0.9, height: 1.7, depth: 2.2 }, scene);
    pump.position.set(fs.x + rx * 3.2, y + 0.85, fs.z + rz * 3.2);
    pump.rotation.y = fs.yaw;
    bakeHexToVertex(pump, "#26824a", scene);
    meshes.push(pump);

    const sign = MeshBuilder.CreatePlane(`fuelSign_${fs.id}`, { width: 5.5, height: 1.1 }, scene);
    sign.position.set(fs.x - rx * 5.82, y + 5.7, fs.z - rz * 5.82);
    sign.rotation.y = fs.yaw - Math.PI * 0.5;
    SignAtlas.forScene(scene).applyShopSign(sign, "台灣中油 CPC", "#14539a", "#ffffff");
    meshes.push(sign);

    return { meshes, shadowCasters };
  }

  private buildTownBuildings(town: TownZoneDef, cx: number, cz: number): { meshes: Mesh[]; shadowCasters: Mesh[] } {
    const scene = this.scene;
    const meshes: Mesh[] = [];
    const shadowCasters: Mesh[] = [];
    const r = mulberry32(hashSeed(cx, cz, 7711) ^ town.id.length * 91);
    const count = Math.round((IS_LOW ? 6 : 12) * town.density);

    const reg = MaterialRegistry.forScene(scene);
    const bldgPalette = ["#dcd7cc", "#cfd5d8", "#d7cbb8", "#c8cec5"];
    const bldgMats = bldgPalette.map((hex, idx) =>
      reg.getOrCreate(`chunkTownBldgMat_${idx}`, () => buildingMaterial(scene, `townShophouseMat_${idx}`, hex, 3, 4)),
    );
    const rMat = reg.getOrCreate("chunkDepotRoofMat", () => roofMaterial(scene, "depotRoofShared", "#3f534c"));

    // ---- Phase-6 shophouse street rows (騎樓透天厝) ----
    // The scattered blocks below keep 11 m clear of the carriageway, so
    // towns had no street frontage at all. Row houses now line the town's
    // edge on both sides: narrow frontage, 2-3 floors, ground-floor arcade
    // (awning slab on pilasters) + dark sign band, all reusing the existing
    // facade/roof materials (merged per chunk: 0 extra draws/materials).
    {
      const edge = this.map.graph.getEdge(town.edgeId);
      if (edge) {
        const rr = mulberry32(hashSeed(town.id.length * 7 + 1, 99, 9137));
        const rowCount = Math.round((IS_LOW ? 5 : 9) * town.density);
        const span = Math.max(60, town.radiusM * 1.1);
        const lo = edge.trimStart + 20;
        const hi = Math.max(lo + 10, edge.length - edge.trimEnd - 20);
        for (let i = 0; i < rowCount; i++) {
          const sPos = town.edgeS - span / 2 + (i + 0.5) * (span / rowCount) + (rr() - 0.5) * 6;
          const s = Math.max(lo, Math.min(hi, sPos));
          const samp = this.map.graph.sampleEdgeAtS(edge, s);
          const side = i % 2 === 0 ? 1 : -1;
          const svx = side === 1 ? samp.lx : samp.rx;
          const svz = side === 1 ? samp.lz : samp.rz;
          const bw = 6.5 + rr() * 3; // frontage along road
          const bd = 7 + rr() * 3.5; // depth away from road
          const floors = 2 + Math.floor(rr() * 2);
          const bh = floors * 3.35;
          const frontLat = edge.asphaltHalfWidth + edge.shoulderWidth + 2.2;
          const cxp = samp.x + svx * (frontLat + bd / 2);
          const czp = samp.z + svz * (frontLat + bd / 2);
          if (Math.floor(cxp / CHUNK_SIZE_M) !== cx || Math.floor(czp / CHUNK_SIZE_M) !== cz) continue;
          if (cxp > this.map.coastXAtZ(czp) - 55) continue;
          if (this.field.queryDepotOrServicePad(cxp, czp)) continue;
          const norm = this.field.getTerrainNormal(cxp, czp, 5);
          if (norm.slopeDeg > 18) continue;
          const terrY = this.field.getTerrainHeight(cxp, czp);
          const by = Math.max(samp.y - 1.2, Math.min(samp.y + 1.2, terrY));
          if (by < 5.5) continue;
          // Single facade material for ALL row houses: merged per chunk this
          // stays 1 draw (cycling 4 mats added up to 4 draws/chunk and pushed
          // the High depot pose over the 350 draw budget in verify-phase1).
          const mat = bldgMats[0];
          const frontX = samp.x + svx * frontLat;
          const frontZ = samp.z + svz * frontLat;
          const at = (along: number, out: number) => ({
            x: frontX + samp.tx * along + svx * out,
            z: frontZ + samp.tz * along + svz * out,
          });
          // main block (width = lateral depth, depth = along-road frontage at yaw)
          const main = MeshBuilder.CreateBox(`townShop_${town.id}_${i}`, { width: bd, height: bh, depth: bw }, scene);
          main.position.set(cxp, by + bh * 0.5 - 0.6, czp);
          main.rotation.y = samp.yaw;
          main.material = mat;
          main.receiveShadows = true;
          meshes.push(main);
          shadowCasters.push(main);
          // plinth/foundation bridging shoulder grade to terrain
          const found = MeshBuilder.CreateBox(`townShopFound_${town.id}_${i}`, { width: bd + 0.3, height: 1.6, depth: bw + 0.3 }, scene);
          found.position.set(cxp, by - 0.75, czp);
          found.rotation.y = samp.yaw;
          found.material = mat;
          meshes.push(found);
          // roof slab
          const rf = MeshBuilder.CreateBox(`townShopRoof_${town.id}_${i}`, { width: bd + 0.4, height: 0.45, depth: bw + 0.4 }, scene);
          rf.position.set(cxp, by + bh - 0.35, czp);
          rf.rotation.y = samp.yaw;
          rf.material = rMat;
          meshes.push(rf);
          // arcade awning slab projecting toward the road over the walkway
          const awnC = at(0, -0.95);
          const awn = MeshBuilder.CreateBox(`townShopAwn_${town.id}_${i}`, { width: 2.1, height: 0.16, depth: bw + 0.5 }, scene);
          awn.position.set(awnC.x, by + 2.95, awnC.z);
          awn.rotation.y = samp.yaw;
          awn.material = rMat;
          meshes.push(awn);
          shadowCasters.push(awn);
          // dark-green sign band across the shopfront
          const signC = at(0, -0.14);
          const sign = MeshBuilder.CreateBox(`townShopSign_${town.id}_${i}`, { width: 0.24, height: 0.8, depth: bw * 0.94 }, scene);
          sign.position.set(signC.x, by + 3.7, signC.z);
          sign.rotation.y = samp.yaw;
          sign.material = rMat;
          meshes.push(sign);
          // arcade pilasters at the outer awning corners
          for (const along of [-(bw / 2 - 0.35), bw / 2 - 0.35]) {
            const pC = at(along, -1.75);
            const pil = MeshBuilder.CreateBox(`townShopPil_${town.id}_${i}_${along > 0 ? 1 : 0}`, { width: 0.35, height: 2.95, depth: 0.35 }, scene);
            pil.position.set(pC.x, by + 1.47, pC.z);
            pil.rotation.y = samp.yaw;
            pil.material = mat;
            meshes.push(pil);
          }
        }
      }
    }

    for (let i = 0; i < count; i++) {
      const ang = r() * Math.PI * 2;
      const rad = 24 + r() * (town.radiusM - 24);
      const bx = town.x + Math.cos(ang) * rad;
      const bz = town.z + Math.sin(ang) * rad;

      if (Math.floor(bx / CHUNK_SIZE_M) !== cx || Math.floor(bz / CHUNK_SIZE_M) !== cz) continue;
      if (bx > this.map.coastXAtZ(bz) - 55) continue;
      const rq = this.map.graph.queryNearestRoad(bx, bz, 28);
      if (rq && rq.distance < rq.asphaltHalfWidth + rq.edge.shoulderWidth + 11) continue;
      if (this.field.queryDepotOrServicePad(bx, bz)) continue;
      const by = this.field.getTerrainHeight(bx, bz);
      if (by < 5.5) continue;
      const norm = this.field.getTerrainNormal(bx, bz, 5);
      if (norm.slopeDeg > 16) continue;

      const bw = 7.5 + r() * 6.5;
      const bd = 7.5 + r() * 6.5;
      const floors = 2 + Math.floor(r() * 3);
      const bh = floors * 3.35;
      const yaw = rq ? rq.yaw : r() * Math.PI;

      const box = MeshBuilder.CreateBox(`townBldg_${town.id}_${i}`, { width: bw, height: bh, depth: bd }, scene);
      box.position.set(bx, by + bh * 0.5 - 0.6, bz);
      box.rotation.y = yaw;
      box.material = bldgMats[i % bldgMats.length];
      box.receiveShadows = true;
      meshes.push(box);
      shadowCasters.push(box);

      const rf = MeshBuilder.CreateBox(`townRoof_${town.id}_${i}`, { width: bw + 0.4, height: 0.45, depth: bd + 0.4 }, scene);
      rf.position.set(bx, by + bh - 0.35, bz);
      rf.rotation.y = yaw;
      rf.material = rMat;
      meshes.push(rf);
    }

    return { meshes, shadowCasters };
  }

  /**
   * Populate dense, overlapping, uneven East Taiwan subtropical jungle canopy (5 species!)
   * right up to road shoulders/guardrails + betel-nut palm orchards + Rift Valley farmstead barns!
   */
  private populateChunkVegetationAndBarns(
    meta: ChunkMeta,
    outFoliage: FoliageInstance[],
    outBarns: number[],
    outTufts: GrassTuftInstance[] = [],
  ): void {
    const r = mulberry32(hashSeed(meta.cx, meta.cz, 5519));

    const pushTree = (
      species: FoliageSpeciesId,
      tx: number,
      ty: number,
      tz: number,
      scBase: number,
      stretchY = 1.0,
    ) => {
      // Phase-5c per-instance hue/value tint (+/-15% value, warm/cool hue drift)
      // kills any clone look across thin-instanced trees!
      const shade = 0.85 + r() * 0.30;
      const warm = (r() - 0.5) * 0.20;
      outFoliage.push({
        species,
        x: tx,
        y: ty - 0.25,
        z: tz,
        ry: r() * Math.PI * 2,
        sx: scBase * (0.90 + r() * 0.22),
        sy: scBase * stretchY * (0.86 + r() * 0.30),
        sz: scBase * (0.90 + r() * 0.22),
        tintR: Math.max(0.55, Math.min(1.18, shade + warm)),
        tintG: Math.max(0.60, Math.min(1.18, shade + 0.02)),
        tintB: Math.max(0.50, Math.min(1.12, shade - warm * 0.6)),
      });
    };

    const pushTuft = (tx: number, ty: number, tz: number, sc: number, kind: "tuft" | "scrub" = "tuft") => {
      const shade = 0.78 + r() * 0.26;
      const warm = (r() - 0.5) * 0.18;
      outTufts.push({
        x: tx, y: ty - 0.06, z: tz, ry: r() * Math.PI * 2, s: sc,
        tintR: Math.max(0.6, Math.min(1.18, shade - 0.03 + warm)),
        tintG: Math.max(0.65, Math.min(1.08, shade + 0.04)),
        tintB: Math.max(0.55, Math.min(1.15, shade - 0.09 - warm * 0.6)),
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
            if (lat < latMin + 3.5 && roll < 0.55) pushTree(r() < 0.5 ? "bamboo" : "screwpine", tx, ty, tz, 0.90 + r() * 0.55);
            else if (roll < 0.72) pushTree("banyan", tx, ty, tz, 1.0 + r() * 0.72);
            else if (roll < 0.90) pushTree("acacia", tx, ty, tz, 1.0 + r() * 0.65);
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
    const groveCount = IS_LOW ? 16 : USE_DENSE_SCENERY ? 46 : 28;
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
            pushMatrix(outBarns, gx, gy - 0.15, gz, (r() > 0.5 ? 0 : Math.PI * 0.5) + 0.19, sc, sc, sc);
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
        if (nearCoast && ty < 22 && roll < 0.38) {
          pushTree("screwpine", tx, ty, tz, 0.92 + r() * 0.58);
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
    const riprapAll: number[] = [];
    const barnAll: number[] = [];

    for (const [, ch] of this.builtChunks) {
      if (!ch.active) continue;
      activeFoliage.push(ch.foliageInstances);
      activeTufts.push(ch.grassTufts);
      for (let i = 0; i < ch.poleMats.length; i++) pAll.push(ch.poleMats[i]);
      for (let i = 0; i < ch.poleXfmrMats.length; i++) pxAll.push(ch.poleXfmrMats[i]);
      for (let i = 0; i < ch.lampGlowMats.length; i++) lampAll.push(ch.lampGlowMats[i]);
      for (let i = 0; i < ch.tetrapodMats.length; i++) tetraAll.push(ch.tetrapodMats[i]);
      for (let i = 0; i < ch.riprapMats.length; i++) riprapAll.push(ch.riprapMats[i]);
      for (let i = 0; i < ch.barnMats.length; i++) barnAll.push(ch.barnMats[i]);
    }

    this.foliageSystem.rebuildForPosition(viewerX, viewerZ, activeFoliage, true, activeTufts);

    const applyBuf = (mesh: Mesh, data: number[], enableNow = true) => {
      if (data.length === 0) {
        mesh.setEnabled(false);
        return;
      }
      mesh.setEnabled(enableNow);
      mesh.thinInstanceSetBuffer("matrix", new Float32Array(data), 16, false);
    };

    applyBuf(this.poleMaster, pAll, true);
    applyBuf(this.poleXfmrMaster, pxAll, true);
    applyBuf(this.tetrapodMaster, tetraAll, true);
    applyBuf(this.riprapMaster, riprapAll, true);
    applyBuf(this.farmBarnMaster, barnAll, true);
    applyBuf(this.streetlampGlowMaster, lampAll, this.streetlampGlowMaster.isEnabled());
  }

  private refreshActiveShadowCasters(): void {
    const casters: AbstractMesh[] = [
      ...this.heroStructShadowCasters,
      ...this.foliageSystem.getShadowCasterMeshes(),
      this.poleMaster,
      this.poleXfmrMaster,
      this.tetrapodMaster,
      this.riprapMaster,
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
      distantChunks: this.distantChunks.length,
      foliage: this.foliageSystem.getStats(),
    };
  }
}
