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
import { PavingMask, shouldDiscardFoliage } from "./pavingMask";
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
  readonly scooterMats: number[];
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

/** Authentic Traditional-Chinese town shop sign catalog (30 invented signs; zero real trademarks). */
const TOWN_SHOP_SIGNS: readonly { text: string; bg: string; fg: string; vertical?: boolean; stripes?: boolean }[] = Object.freeze([
  { text: "檳榔", bg: "#b8201f", fg: "#fff4dc", vertical: true },
  { text: "池上便當", bg: "#1f6b3a", fg: "#fff8e6" },
  { text: "輪胎行", bg: "#174a86", fg: "#ffe485" },
  { text: "東岸便利", bg: "#f2f5f4", fg: "#144d7a", stripes: true },
  { text: "機車行", bg: "#2b3036", fg: "#ffd85a" },
  { text: "早餐店", bg: "#e8a124", fg: "#3a2010" },
  { text: "藥局", bg: "#1f8a55", fg: "#ffffff" },
  { text: "五金行", bg: "#6b4a2f", fg: "#ffefc4" },
  { text: "理髮廳", bg: "#2a5f9e", fg: "#ffffff", vertical: true },
  { text: "麵館", bg: "#f3eee2", fg: "#8a2b1f" },
  { text: "茶飲", bg: "#2e7d5b", fg: "#fff7d6" },
  { text: "農會", bg: "#2c6e3f", fg: "#fff8dc" },
  { text: "水果行", bg: "#c84a25", fg: "#fff4d8" },
  { text: "海產店", bg: "#145a80", fg: "#eaf8ff" },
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
  { text: "豆花", bg: "#f2e7c8", fg: "#6a4218" },
]);

function drawShopSignSpec(ctx: CanvasRenderingContext2D, w: number, h: number, spec: { text: string; bg: string; fg: string; vertical?: boolean; stripes?: boolean }): void {
  ctx.fillStyle = spec.bg;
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
  if (spec.vertical) {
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
  private readonly chunkMetaMap = new Map<string, ChunkMeta>();
  private readonly builtChunks = new Map<string, BuiltChunk>();
  private readonly distantChunks: { scx: number; scz: number; cx: number; cz: number; mesh: Mesh }[] = [];
  private readonly heroStructMeshes: Mesh[] = [];
  private readonly heroStructShadowCasters: Mesh[] = [];
  /** Phase 7: tunnel geometry is global (built once) — distance-cull it when far from 玉長隧道. */
  private readonly tunnelCullMeshes: Mesh[] = [];
  private tunnelCenterX = 0;
  private tunnelCenterZ = 0;
  private tunnelCullEnabled = true;
  readonly landmarkTriCounts: Record<string, number> = {};
  readonly depotDebug = new Map<string, { archetype: string; brandZh: string; brandEn: string }>();
  private readonly shopSignTexts = new Set<string>();
  private readonly townScooterByTown = new Map<string, number>();
  private readonly townSpeedSignTowns = new Set<string>();
  private readonly townCrosswalkTowns = new Set<string>();
  private readonly garageLotDepots = new Set<string>();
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
  private readonly parkedScooterMaster: Mesh;

  // Phase 7: glowing additive-blended 3D bay triggers (perimeter frame + ground ring + animated chevrons)
  private readonly activeBayRoot: TransformNode;
  private readonly activeBayFrameMesh: Mesh;
  private readonly activeBayChevronMesh: Mesh;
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
    this.pavingMask = new PavingMask(map, field);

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
    this.activeBayChevronMesh = this.buildBayChevronStripMesh();
    this.activeBayChevronMesh.parent = this.activeBayRoot;
    this.activeBayRoot.setEnabled(false);

    // 5-species alpha-tested foliage system (replaces ALL icosphere lollipop trees!)
    this.foliageSystem = new EastTaiwanFoliageSystem(scene);
    this.poleMaster = createUtilityPoleMaster(scene, false);
    this.poleXfmrMaster = createUtilityPoleMaster(scene, true);
    this.tetrapodMaster = createTetrapodMaster(scene);
    this.riprapMaster = createRiprapMaster(scene);
    this.farmBarnMaster = createFarmBarnMaster(scene);
    this.parkedScooterMaster = createParkedScooterMaster(scene);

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

  /** Phase 7 bay trigger perimeter wireframe + vertical corner pylons + ground ring. */
  private buildBayTriggerFrameMesh(): Mesh {
    const scene = this.scene;
    const parts: Mesh[] = [];
    const hw = 2.05;
    const hl = 7.25;
    const barW = 0.16;
    const y = 0.10;
    // Perimeter glowing frame edges
    for (const sz of [-1, 1]) {
      const edgeX = MeshBuilder.CreateBox(`btgX${sz}`, { width: hw * 2 + barW, height: 0.05, depth: barW }, scene);
      edgeX.position.set(0, y, sz * hl);
      parts.push(edgeX);
    }
    for (const sx of [-1, 1]) {
      const edgeZ = MeshBuilder.CreateBox(`btgZ${sx}`, { width: barW, height: 0.05, depth: hl * 2 + barW }, scene);
      edgeZ.position.set(sx * hw, y, 0);
      parts.push(edgeZ);
      // Corner vertical guide pylons
      for (const sz of [-1, 1]) {
        const post = MeshBuilder.CreateBox(`btgP${sx}_${sz}`, { width: 0.12, height: 0.95, depth: 0.12 }, scene);
        post.position.set(sx * hw, 0.48, sz * hl);
        parts.push(post);
      }
    }
    // Ground alignment ring in the bay center
    const ring = MeshBuilder.CreateTorus("btgRing", { diameter: 2.7, thickness: 0.11, tessellation: 24 }, scene);
    ring.rotation.x = Math.PI * 0.5;
    ring.position.set(0, 0.11, 0);
    parts.push(ring);
    // Center crosshair tick
    for (const sx of [-1, 1]) {
      const tick = MeshBuilder.CreateBox(`btgTick${sx}`, { width: 0.75, height: 0.04, depth: 0.08 }, scene);
      tick.position.set(sx * 0.32, 0.11, 0);
      parts.push(tick);
    }
    const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
    merged.name = "ets2ActiveBayFrame";
    merged.material = this.activeBayMat;
    merged.isPickable = false;
    merged.receiveShadows = false;
    return merged;
  }

  /** Animated chevron strip mesh (scrolled along the bay approach axis in animateZones). */
  private buildBayChevronStripMesh(): Mesh {
    const scene = this.scene;
    const parts: Mesh[] = [];
    for (let i = 0; i < 6; i++) {
      const z = 1.2 + i * 1.65;
      for (const sx of [-1, 1]) {
        const arm = MeshBuilder.CreateBox(`btgChev${i}_${sx}`, { width: 1.15, height: 0.045, depth: 0.20 }, scene);
        arm.position.set(sx * 0.48, 0.09, z);
        arm.rotation.y = sx * 0.62;
        parts.push(arm);
      }
    }
    const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
    merged.name = "ets2ActiveBayChevrons";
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
    if (!this.hasActiveBay) return;
    this.refreshActiveBayVisibility();
    if (!this.activeBayRoot.isEnabled()) return;
    // Animated chevron strip flowing along the approach axis + gentle brightness pulse
    const flow = (timeSec * 2.1) % 1;
    this.activeBayChevronMesh.position.z = -3.2 + flow * 3.2;
    const aligned = this.activeBayAligned;
    this.activeBayMat.alpha = (aligned ? 0.72 : 0.58) + 0.16 * Math.sin(timeSec * 3.4);
  }

  ensureAroundImmediate(x: number, z: number): void {
    this.updateStreaming(x, z, true);
  }

  updateStreaming(x: number, z: number, immediate = false): void {
    this.lastViewerX = x;
    this.lastViewerZ = z;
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
    const scooterMats: number[] = [];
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
      for (let k = 0; k < tb.scooterMats.length; k++) scooterMats.push(tb.scooterMats[k]);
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
    // Phase 7 QA: verify zero foliage instances land on paved occupancy cells
    for (const f of foliageInstances) {
      this.pavingChecks++;
      if (this.pavingMask.isPaved(f.x, f.z)) this.pavingViolations++;
    }
    for (const t of grassTufts) {
      this.pavingChecks++;
      if (this.pavingMask.isPaved(t.x, t.z)) this.pavingViolations++;
    }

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

    // Phase 7: 4 modular depot archetypes + invented bilingual Taiwanese shipper brands
    type DepotArchetype = "port" | "agri" | "industrial" | "logistics";
    const archetypeOf = (id: string): DepotArchetype =>
      id === "hualien" || id === "chenggong" ? "port"
        : id === "chishang" || id === "fenglin" ? "agri"
          : id === "guangfu" || id === "yuli" ? "industrial"
            : "logistics";
    const archetype = archetypeOf(dep.id);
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
    const paintBox = (m: Mesh, hex: string): Mesh => { bakeHexToVertex(m, hex, scene); return m; };
    this.depotDebug.set(dep.id, { archetype, brandZh: brand.zh, brandEn: brand.en });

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
    if (archetype === "industrial") tintMeshVertexColors(wh, "#b57a64", scene); // brick-red sugar factory warehouse
    else if (archetype === "agri") tintMeshVertexColors(wh, "#d8d0ba", scene);
    else if (archetype === "port") tintMeshVertexColors(wh, "#a9c4d4", scene);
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

    // Phase 7: Bilingual invented shipper brand on the upper fascia (DynamicTexture SignAtlas, 0 blank boards)
    // Mounted just proud of the gable eave (localOut 5.3) on a steel fascia board so the full brand
    // reads cleanly from the highway instead of being clipped by the roof overhang.
    const signAtlas = SignAtlas.forScene(scene);
    const headerBack = MeshBuilder.CreateBox(`depotSignBack_${dep.id}`, { width: 0.20, height: 3.0, depth: 12.85 }, scene);
    headerBack.position.copyFrom(place(2, 5.43, 8.1));
    headerBack.rotation.y = dep.yaw;
    bakeHexToVertex(headerBack, "#173b57", scene);
    headerBack.receiveShadows = true;
    mergeableMeshes.push(headerBack);
    shadowCasters.push(headerBack);
    const header = MeshBuilder.CreatePlane(`depotSign_${dep.id}`, { width: 12.4, height: 2.7 }, scene);
    header.position.copyFrom(place(2, 5.28, 8.1));
    header.rotation.y = faceYaw;
    signAtlas.applySlot(header, `depotbrand:${dep.id}`, (ctx, w, h) => {
      ctx.fillStyle = brand.bg;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#f3e3a2";
      ctx.lineWidth = 6;
      ctx.strokeRect(5, 5, w - 10, h - 10);
      ctx.fillStyle = brand.fg;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      // Auto-fit long bilingual brand names inside the 256 px atlas cell (never clip 花蓮/縱谷/光復).
      let zhFs = 40;
      ctx.font = `bold ${zhFs}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
      while (ctx.measureText(brand.zh).width > w - 26 && zhFs > 16) {
        zhFs -= 2;
        ctx.font = `bold ${zhFs}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
      }
      ctx.fillText(brand.zh, w / 2, h * 0.38);
      let enFs = 21;
      ctx.font = `bold ${enFs}px system-ui,sans-serif`;
      while (ctx.measureText(brand.en).width > w - 26 && enFs > 11) {
        enFs -= 1;
        ctx.font = `bold ${enFs}px system-ui,sans-serif`;
      }
      ctx.fillStyle = "#d9f1ff";
      ctx.fillText(brand.en, w / 2, h * 0.74);
    });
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

      // Phase 7: Twin tall yard floodlight poles SNAPPED to the perimeter walls (no aprons obstacles)
      for (const lf of [-26.0, 26.0]) {
        const lPole = MeshBuilder.CreateCylinder(`depotLightPole_${dep.id}_${lf}`, { diameterTop: 0.18, diameterBottom: 0.28, height: 9.2, tessellation: 6 }, scene);
        const lp = place(lf, 20.0, 4.6);
        lPole.position.copyFrom(lp);
        lPole.material = steelMat;
        mergeableMeshes.push(lPole);
        shadowCasters.push(lPole);
        // Short wall bracket arm aimed inward over the yard
        const arm = MeshBuilder.CreateBox(`depotLightArm_${dep.id}_${lf}`, { width: 0.14, height: 0.14, depth: 2.2 }, scene);
        arm.position.copyFrom(place(lf, 19.0, 8.7));
        arm.rotation.y = dep.yaw;
        arm.material = steelMat;
        mergeableMeshes.push(arm);

        const bulbPos = place(lf, 18.0, 9.05);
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

    // 9) Phase 7 deterministic oil-stain & tire-skid decals seeded from town/depot ID (3–6 varied quads)
    {
      const blobMat = getContactBlobMaterial(scene);
      const nDecals = 3 + Math.floor(prng() * 4); // 3..6
      for (let di = 0; di < nDecals; di++) {
        const isSkid = di % 3 === 1;
        let lf = -21 + prng() * 42;
        let lo = -7.5 + prng() * 14.5;
        // Shift off ideal loading bay centre so markings stay crisp while guaranteeing 3..6 unique decals
        if (Math.abs(lf - 1.5) < 4.5 && Math.abs(lo + 1.8) < 4.5) {
          lf = lf < 1.5 ? -14 - prng() * 7 : 12 + prng() * 8;
        }
        const q = MeshBuilder.CreateGround(`contactShadow_${dep.id}_stain${di}`, {
          width: isSkid ? 0.65 + prng() * 0.40 : 1.5 + prng() * 2.1,
          height: isSkid ? 4.8 + prng() * 4.2 : 1.2 + prng() * 1.8,
        }, scene);
        q.position.copyFrom(place(lf, lo, 0.066 + di * 0.0005));
        q.rotation.y = dep.yaw + (prng() - 0.5) * (isSkid ? 0.35 : Math.PI);
        q.material = blobMat;
        q.isPickable = false;
        q.receiveShadows = false;
        mergeableMeshes.push(q);
        if (isSkid) {
          const q2 = MeshBuilder.CreateGround(`contactShadow_${dep.id}_skid${di}b`, {
            width: 0.6 + prng() * 0.35,
            height: 4.5 + prng() * 4.0,
          }, scene);
          q2.position.copyFrom(place(lf, lo + 1.35, 0.066 + di * 0.0005));
          q2.rotation.y = q.rotation.y;
          q2.material = blobMat;
          q2.isPickable = false;
          q2.receiveShadows = false;
          mergeableMeshes.push(q2);
        }
      }
    }

    // 10) Phase 7 modular archetype props & yard clusters (all vertex-coloured & merged: ~0 extra draws/mats)
    this.buildDepotArchetypeExtras(dep, archetype, prng, brand, place, paintBox, mergeableMeshes, shadowCasters);

    return { standaloneMeshes, mergeableMeshes, shadowCasters };
  }

  /** Phase 7: distinct props per modular depot archetype (port / agri / industrial / logistics). */
  private buildDepotArchetypeExtras(
    dep: DepotPlacement,
    archetype: "port" | "agri" | "industrial" | "logistics",
    prng: () => number,
    brand: { zh: string; en: string; bg: string; fg: string },
    place: (lf: number, lo: number, ly: number) => Vector3,
    paintBox: (m: Mesh, hex: string) => Mesh,
    mergeable: Mesh[],
    casters: Mesh[],
  ): void {
    const scene = this.scene;
    const addBox = (tag: string, w: number, h: number, d: number, lf: number, lo: number, ly: number, hex: string, yawOff = 0, casts = true) => {
      const m = MeshBuilder.CreateBox(`${dep.id}_${tag}`, { width: w, height: h, depth: d }, scene);
      m.position.copyFrom(place(lf, lo, ly));
      m.rotation.y = dep.yaw + yawOff;
      paintBox(m, hex);
      mergeable.push(m);
      if (casts) casters.push(m);
      return m;
    };
    const addCyl = (tag: string, dTop: number, dBot: number, h: number, lf: number, lo: number, ly: number, hex: string, tess = 10, casts = true) => {
      const m = MeshBuilder.CreateCylinder(`${dep.id}_${tag}`, { diameterTop: dTop, diameterBottom: dBot, height: h, tessellation: tess }, scene);
      m.position.copyFrom(place(lf, lo, ly));
      paintBox(m, hex);
      mergeable.push(m);
      if (casts) casters.push(m);
      return m;
    };

    if (archetype === "port") {
      // Quay wall + harbor water access along the seaward/back apron edge
      addBox("quayWall", 2.2, 1.8, 50, 2, 21.6, 0.55, "#9a9d98");
      addBox("quayWater", 5.6, 0.12, 54, 2, 25.2, -0.62, "#1b5f86", 0, false);
      // Stacked colored shipping containers (fictional Taiwan freight colors)
      const cCols = ["#b63d2d", "#27608c", "#2e7a55", "#d19a2c", "#7a4d8c"];
      for (let i = 0; i < 5; i++) {
        const lf = -25 + (i % 3) * 4.6 + prng() * 1.2;
        const lo = 9.5 + Math.floor(i / 3) * 3.2 + prng() * 0.8;
        const col = cCols[(i + dep.id.length) % cCols.length];
        addBox(`container${i}`, 2.5, 2.55, 6.0, lf, lo, 1.3, col);
        if (i === 0 || i === 3) addBox(`containerTop${i}`, 2.45, 2.45, 5.9, lf, lo, 3.82, cCols[(i + 2) % cCols.length], 0.03);
      }
      // Tall harbour gantry crane truss silhouette
      const cLf = -22.5, cLo = 18.6;
      for (const sgn of [-1, 1]) {
        addBox(`craneLeg${sgn}`, 0.55, 13.5, 0.55, cLf + sgn * 1.7, cLo, 6.75, "#d99b21");
        addBox(`craneLegB${sgn}`, 0.36, 13.5, 0.36, cLf + sgn * 1.7, cLo + 2.4, 6.75, "#c98a18");
      }
      addBox("craneBoom", 12.0, 0.55, 0.7, cLf + 2.4, cLo + 1.2, 13.2, "#e0a626");
      addBox("craneTop", 3.9, 0.45, 3.4, cLf, cLo + 1.2, 13.6, "#d99b21");
      addBox("craneCab", 1.5, 1.4, 1.8, cLf + 4.2, cLo + 1.2, 11.8, "#e8edf1");
      // Ice tower / harbour cold-chain tank (white & blue)
      addCyl("iceTower", 2.2, 2.5, 7.2, 20, 17.6, 3.6, "#eaf2f6", 14);
      addCyl("iceBand", 2.35, 2.35, 0.7, 20, 17.6, 5.9, "#2c8fc4", 14);
      addCyl("iceCap", 0.3, 2.45, 1.5, 20, 17.6, 7.95, "#c5dce8", 14);
      // Blue plastic fish crates cluster near the apron side
      for (let i = 0; i < 6; i++) {
        const lf = -17.5 + (i % 3) * 1.15 + prng() * 0.25;
        const lo = 3.0 + Math.floor(i / 3) * 1.1;
        addBox(`fishCrate${i}`, 0.95, 0.42, 0.72, lf, lo, 0.24 + (i % 2) * 0.04, i % 3 === 0 ? "#2b7fc4" : "#3a95d6");
      }
    } else if (archetype === "agri") {
      // Cylindrical rice/grain silos (galvanized steel with conical caps)
      for (let i = 0; i < 4; i++) {
        const lf = -24 + i * 4.2;
        const lo = 15.2 + (i % 2) * 1.4;
        addCyl(`silo${i}`, 3.1, 3.1, 8.8, lf, lo, 4.4, i % 2 ? "#c8d0d2" : "#b6c0c4", 14);
        addCyl(`siloCap${i}`, 0.35, 3.3, 2.2, lf, lo, 9.9, "#8f9aa0", 14);
        addCyl(`siloBand${i}`, 3.18, 3.18, 0.5, lf, lo, 7.6, "#2e7d55", 14);
      }
      // Open steel-truss rice shed / awning in the free corner
      const sfLf = 20.5, sfLo = 13.8;
      for (const [a, b] of [[-3.2, -2.4], [3.2, -2.4], [-3.2, 2.4], [3.2, 2.4]]) {
        addBox(`shedPost${a}_${b}`, 0.26, 4.6, 0.26, sfLf + a, sfLo + b, 2.3, "#6f7a80");
      }
      for (const b of [-2.4, 2.4]) addBox(`shedBeam${b}`, 6.6, 0.22, 0.22, sfLf, sfLo + b, 4.62, "#7b878e");
      for (let t = 0; t < 3; t++) {
        addBox(`shedTruss${t}`, 0.14, 1.15, 4.9, sfLf - 2.2 + t * 2.2, sfLo, 5.2, "#7b878e");
      }
      addBox("shedRoof", 7.2, 0.14, 5.8, sfLf, sfLo, 5.85, "#2d6e4d", 0, false);
      // Palletized rice sacks (tan / white sacks on wooden pallets)
      for (let i = 0; i < 8; i++) {
        const lf = -17.5 + (i % 4) * 1.25;
        const lo = 2.2 + Math.floor(i / 4) * 1.35;
        addBox(`ricePallet${i}`, 1.1, 0.14, 1.0, lf, lo, 0.09, "#9b7a4f", 0, false);
        addBox(`riceSack${i}`, 0.98, 0.62 + (i % 2) * 0.28, 0.88, lf, lo, 0.48 + (i % 2) * 0.14, i % 3 === 0 ? "#efe9d6" : "#d8c79a");
      }
    } else if (archetype === "industrial") {
      // Tall red-and-white banded sugar-factory smokestack (highly visible from the highway)
      const smLf = -21.5, smLo = 17.2;
      addCyl("smokestackBase", 3.0, 3.6, 3.0, smLf, smLo, 1.5, "#8f8a82", 16);
      let bandY = 3.0;
      for (let i = 0; i < 7; i++) {
        const h = 3.15;
        const diaTop = 2.35 - i * 0.16;
        const diaBot = 2.52 - i * 0.16;
        addCyl(`smokestack${i}`, diaTop, diaBot, h, smLf, smLo, bandY + h / 2, i % 2 === 0 ? "#c23b2e" : "#f1efe8", 16);
        bandY += h;
      }
      const topDia = 2.35 - 7 * 0.16;
      addCyl("smokestackRim", topDia + 0.35, topDia + 0.15, 0.55, smLf, smLo, bandY + 0.25, "#3a3f44", 16);
      // Brick warehouse loading wing + tight L-turn dock walls
      addBox("sugarBrickWing", 8.2, 6.2, 12.0, -18.2, 12.6, 3.1, "#9c5843");
      addBox("sugarWingRoof", 8.6, 0.45, 12.4, -18.2, 12.6, 6.45, "#4b5a55", 0, false);
      // L-turn dock concrete retaining wall & bollards (tight manoeuvre cue, clear of bays)
      addBox("lTurnWallA", 0.55, 1.1, 8.0, 22.8, 8.4, 0.55, "#8f9494");
      addBox("lTurnWallB", 5.5, 1.1, 0.55, 20.2, 12.2, 0.55, "#8f9494");
      for (let i = 0; i < 4; i++) {
        addCyl(`dockBollard${i}`, 0.28, 0.32, 0.95, 19.8 + (i % 2) * 1.7, 8.4 + Math.floor(i / 2) * 1.7, 0.48, i % 2 ? "#d8a222" : "#3d4348", 8);
      }
      // Sugar cane / molasses drums cluster
      for (let i = 0; i < 5; i++) {
        addCyl(`sugarDrum${i}`, 0.58, 0.58, 0.92, 18.5 + (i % 3) * 0.72, 4.6 + Math.floor(i / 3) * 0.72, 0.48, i % 2 ? "#7e3c2a" : "#5f6b73", 10);
      }
    } else {
      // Urban / coastal logistics hub: multi-bay cross-dock & tight walled courtyard
      // Cross-dock side doors + cantilevered canopy on the warehouse south face
      for (let i = 0; i < 3; i++) {
        addBox(`crossDockDoor${i}`, 4.2, 3.8, 0.22, -11.16, 10.5 + i * 3.4, 2.0, "#d7dde2", Math.PI / 2);
      }
      addBox("crossDockCanopy", 2.6, 0.20, 11.4, -12.9, 13.9, 4.35, "#3f534c", 0, false);
      // Parked static box trucks (recognizable Taiwan 廂型貨車; merged vertex-coloured)
      const truckCols = [["#e9edf0", "#1c5b9c"], ["#f0f1ec", "#2e7d55"]];
      for (let ti = 0; ti < 2; ti++) {
        const tLf = 20.5, tLo = 11.5 + ti * 3.5;
        const [bodyC, stripeC] = truckCols[(ti + dep.id.length) % 2];
        addBox(`parkedTruckBox${ti}`, 2.25, 2.25, 5.2, tLf, tLo, 1.65, bodyC);
        addBox(`parkedTruckStripe${ti}`, 2.28, 0.38, 5.24, tLf, tLo, 1.35, stripeC, 0, false);
        addBox(`parkedTruckCab${ti}`, 2.15, 1.85, 1.85, tLf + 3.75, tLo, 1.28, bodyC);
        addBox(`parkedTruckCabWin${ti}`, 2.17, 0.62, 0.9, tLf + 4.22, tLo, 1.76, "#263b4c", 0, false);
        addBox(`parkedTruckChassis${ti}`, 1.95, 0.36, 6.6, tLf + 0.7, tLo, 0.42, "#2d3237", 0, false);
        for (const wl of [-1.9, 2.6]) for (const ws of [-1, 1]) {
          addBox(`parkedTruckWheel${ti}_${wl}_${ws}`, 0.28, 0.78, 0.78, tLf + 0.7 + wl, tLo + ws * 1.05, 0.39, "#181b1f", 0, false);
        }
      }
      // Dumpsters + wheel chocks + bollards along tight courtyard wall
      for (let i = 0; i < 2; i++) {
        addBox(`dumpster${i}`, 1.9, 1.25, 1.25, -21.2, 9.0 + i * 1.8, 0.66, i === 0 ? "#2c6b4f" : "#24557d");
      }
      for (let i = 0; i < 4; i++) {
        addCyl(`yardBollard${i}`, 0.26, 0.3, 0.9, 23.6, 4.2 + i * 2.8, 0.45, i % 2 ? "#e0b02a" : "#444a50", 8);
      }
    }
    // Phase 7: buyable garage lots with roll-up doors in the 3 major hubs (Hualien, Yuli, Taitung)
    if (dep.id === "hualien" || dep.id === "yuli" || dep.id === "taitung") {
      this.garageLotDepots.add(dep.id);
      const reg = MaterialRegistry.forScene(scene);
      const doorMat = reg.getOrCreate("chunkDepotDoorMat", () => rollerDoorMaterial(scene, "depotRollerDoorShared"));
      const doorMesh = MeshBuilder.CreateBox(`${dep.id}_garageDoor`, { width: 0.22, height: 3.1, depth: 4.6 }, scene);
      doorMesh.position.copyFrom(place(-19.5, 13.6, 1.75));
      doorMesh.rotation.y = dep.yaw;
      doorMesh.material = doorMat;
      doorMesh.computeWorldMatrix(true);
      mergeable.push(doorMesh);
      // Garage lot shell + concrete apron + twin roller doors
      addBox("garageLot", 4.6, 4.0, 9.0, -19.5, 16.0, 2.0, "#b7b3a8");
      addBox("garageRoof", 5.0, 0.30, 9.4, -19.5, 16.0, 4.15, "#3f534c", 0, false);
      addBox("garageApron", 6.0, 0.06, 11.2, -19.5, 10.3, 0.04, "#8f9290", 0, false);
      addBox("garageBollard", 0.26, 0.95, 0.26, -17.4, 10.4, 0.48, "#e0b02a");
      const gSign = MeshBuilder.CreatePlane(`${dep.id}_garageSign`, { width: 3.4, height: 0.85 }, scene);
      gSign.position.copyFrom(place(-19.5, 9.55, 3.9));
      gSign.rotation.y = Math.atan2(dep.outward.x, dep.outward.z);
      const atlas = SignAtlas.forScene(scene);
      atlas.applySlot(gSign, "garageLot", (ctx, w, h) => {
        ctx.fillStyle = "#173b5c"; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = "#f2c94c"; ctx.lineWidth = 5; ctx.strokeRect(4, 4, w - 8, h - 8);
        ctx.fillStyle = "#fff3cf"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.font = 'bold 42px "Noto Sans TC","Microsoft JhengHei",sans-serif';
        ctx.fillText("生涯車庫 GARAGE LOT", w / 2, h * 0.38);
        ctx.font = "bold 20px system-ui,sans-serif";
        ctx.fillStyle = "#9fd7f0";
        ctx.fillText("可於生涯分頁購置 · BUYABLE", w / 2, h * 0.74);
      });
      gSign.computeWorldMatrix(true);
      mergeable.push(gSign);
    }
    // Seeded wheel chocks & small clutter common to all depots (deterministic from town id)
    for (let i = 0; i < 3; i++) {
      const lf = -19 + prng() * 38;
      const lo = -7 + prng() * 8;
      if (Math.abs(lf - 1.5) < 4.5 && Math.abs(lo + 1.8) < 4.5) continue;
      addBox(`chock${i}`, 0.46, 0.16, 0.24, lf, lo, 0.09, "#e0b02a", prng() * 0.6, false);
    }
    // Re-seed a little clutter at the opposite yard edge (dumpster or pallet stack)
    const clLf = 20 + prng() * 4;
    const clLo = 2 + prng() * 5;
    addBox("clutterCrateA", 1.15, 0.85, 1.15, clLf, clLo, 0.46, "#a57e52");
    addBox("clutterCrateB", 0.95, 0.72, 0.95, clLf + 1.35, clLo + 0.2, 0.38, "#b99568", 0.2);
    void brand;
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
    const pad = MeshBuilder.CreateBox(`fuelPad_${fs.id}_pad`, { width: 18, height: 0.05, depth: 26 }, scene);
    pad.position.set(fs.x, y + 0.015, fs.z);
    pad.rotation.y = fs.yaw;
    pad.material = sharedApronMat;
    pad.receiveShadows = true;
    meshes.push(pad);

    // Phase 7: asphalt slip-lane + dropped-curb cut tying the station smoothly into the highway
    {
      const slipCenterOut = roadHalf + 1.6;
      const slip = MeshBuilder.CreateBox(`fuelSlip_${fs.id}_roadMesh`, { width: 6.4, height: 0.05, depth: 20 }, scene);
      slip.position.set(roadCx + outX * slipCenterOut, y + 0.012, roadCz + outZ * slipCenterOut);
      slip.rotation.y = fs.yaw;
      slip.material = getRoadAsphaltMaterial(scene, "plain");
      slip.receiveShadows = true;
      slip.isPickable = false;
      meshes.push(slip);
      // Flared curb-cut wedges at both edges of the driveway mouth
      for (const sgn of [-1, 1]) {
        const cut = MeshBuilder.CreateBox(`fuelCurbCut_${fs.id}_${sgn}`, { width: 1.5, height: 0.16, depth: 5.2 }, scene);
        cut.position.set(roadCx + outX * (roadHalf + 0.4) + tx * sgn * 8.6, y + 0.08, roadCz + outZ * (roadHalf + 0.4) + tz * sgn * 8.6);
        cut.rotation.y = fs.yaw + sgn * 0.28;
        bakeHexToVertex(cut, "#c7c3b7", scene);
        meshes.push(cut);
      }
    }

    const canopy = MeshBuilder.CreateBox(`fuelCanopy_${fs.id}`, { width: 11.5, height: 1.0, depth: 15.5 }, scene);
    canopy.position.set(fs.x, y + 5.7, fs.z);
    canopy.rotation.y = fs.yaw;
    bakeHexToVertex(canopy, "#14539a", scene);
    meshes.push(canopy);
    shadowCasters.push(canopy);

    const stripe = MeshBuilder.CreateBox(`fuelStripe_${fs.id}`, { width: 11.7, height: 0.34, depth: 15.7 }, scene);
    stripe.position.set(fs.x, y + 5.2, fs.z);
    stripe.rotation.y = fs.yaw;
    bakeHexToVertex(stripe, "#cc2d26", scene);
    meshes.push(stripe);

    const fx = Math.sin(fs.yaw), fz = Math.cos(fs.yaw);
    const rx = Math.cos(fs.yaw), rz = -Math.sin(fs.yaw);
    for (const df of [-4.6, 4.6]) {
      for (const dr of [-3.6, 3.6]) {
        const col = MeshBuilder.CreateBox(`fuelCol_${fs.id}`, { width: 0.55, height: 5.2, depth: 0.55 }, scene);
        col.position.set(fs.x + fx * df + rx * dr, y + 2.6, fs.z + fz * df + rz * dr);
        col.rotation.y = fs.yaw;
        bakeHexToVertex(col, "#e6e8ea", scene);
        meshes.push(col);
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

    // Phase 7: adjacent rest-stop parking apron with painted bay stripes + wheel stops
    {
      const pAlong = 21.5;
      const pOut = 2.0;
      const pcx = fs.x + fx * pAlong + outX * pOut;
      const pcz = fs.z + fz * pAlong + outZ * pOut;
      const pPad = MeshBuilder.CreateBox(`fuelParkPad_${fs.id}_pad`, { width: 10.5, height: 0.05, depth: 15.5 }, scene);
      pPad.position.set(pcx, y + 0.012, pcz);
      pPad.rotation.y = fs.yaw;
      pPad.material = sharedApronMat;
      meshes.push(pPad);
      for (let i = 0; i < 4; i++) {
        const line = MeshBuilder.CreateBox(`fuelParkStripe_${fs.id}_${i}`, { width: 4.6, height: 0.014, depth: 0.12 }, scene);
        line.position.set(pcx + rx * (pOut + 0.8) + fx * (-4.5 + i * 3.0), y + 0.05, pcz + rz * (pOut + 0.8) + fz * (-4.5 + i * 3.0));
        line.rotation.y = fs.yaw;
        bakeHexToVertex(line, "#e6eaec", scene);
        meshes.push(line);
        if (i < 3) {
          const stop = MeshBuilder.CreateBox(`fuelParkStop_${fs.id}_${i}`, { width: 0.22, height: 0.14, depth: 1.35 }, scene);
          stop.position.set(pcx + rx * (pOut + 3.7) + fx * (-3.0 + i * 3.0), y + 0.08, pcz + rz * (pOut + 3.7) + fz * (-3.0 + i * 3.0));
          stop.rotation.y = fs.yaw;
          bakeHexToVertex(stop, "#d8b32a", scene);
          meshes.push(stop);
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
    sign.position.set(fs.x - rx * 5.98, y + 5.72, fs.z - rz * 5.98);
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

    return { meshes, shadowCasters };
  }

  private buildTownBuildings(town: TownZoneDef, cx: number, cz: number): { meshes: Mesh[]; shadowCasters: Mesh[]; scooterMats: number[] } {
    const scene = this.scene;
    const meshes: Mesh[] = [];
    const shadowCasters: Mesh[] = [];
    const scooterMats: number[] = [];
    const r = mulberry32(hashSeed(cx, cz, 7711) ^ town.id.length * 91);
    const count = Math.round((IS_LOW ? 6 : 12) * town.density);

    const reg = MaterialRegistry.forScene(scene);
    // Single facade material + per-building vertex tints keeps 1 draw/chunk and varied streetscapes!
    const facadeMat = reg.getOrCreate("chunkTownBldgMat_0", () => buildingMaterial(scene, "townShophouseMat_0", "#dcd7cc", 3, 4));
    const facadeTints = ["#f6efe2", "#e9eff1", "#f4e3cf", "#e3eee3", "#f3e5e6", "#ebe5d6", "#dfe8ee"];
    const rMat = reg.getOrCreate("chunkDepotRoofMat", () => roofMaterial(scene, "depotRoofShared", "#3f534c"));
    const signAtlas = SignAtlas.forScene(scene);
    const concMat = getBridgeConcreteMaterial(scene);
    const steelMat = getGuardrailMaterial(scene);

    const edge = this.map.graph.getEdge(town.edgeId);
    // Only skip props genuinely ON a depot/fuel flat pad; the wide 34 m terrain blend ring
    // must not erase an entire town block next door to a depot.
    const onPadSurface = (x: number, z: number): boolean => {
      const pad = this.field.queryDepotOrServicePad(x, z);
      return Boolean(pad && pad.onSurface);
    };

    // ---- Phase 7: Taiwanese 騎樓 shophouse street rows ----
    if (edge) {
      const rr = mulberry32(hashSeed(town.id.length * 7 + 1, 99, 9137));
      const rowCount = Math.round((IS_LOW ? 9 : 18) * town.density);
      const span = Math.max(60, town.radiusM * 1.1);
      const lo = edge.trimStart + 20;
      const hi = Math.max(lo + 10, edge.length - edge.trimEnd - 20);

      // Paved town sidewalks + concrete curbs + drainage grates + slow-lane markings + crosswalk
      const spanStart = Math.max(lo, town.edgeS - span * 0.5);
      const spanEnd = Math.min(hi, town.edgeS + span * 0.5);
      for (let sPos = spanStart; sPos <= spanEnd; sPos += 7.5) {
        const samp = this.map.graph.sampleEdgeAtS(edge, sPos);
        const yaw = samp.yaw;
        const frontLat = edge.asphaltHalfWidth + edge.shoulderWidth;
        for (const side of [-1, 1] as const) {
          const nx = side === 1 ? samp.lx : samp.rx;
          const nz = side === 1 ? samp.lz : samp.rz;
          const cxw = samp.x + nx * (frontLat + 1.65);
          const czw = samp.z + nz * (frontLat + 1.65);
          if (Math.floor(cxw / CHUNK_SIZE_M) !== cx || Math.floor(czw / CHUNK_SIZE_M) !== cz) continue;
          if (cxw > this.map.coastXAtZ(czw) - 38) continue;
          if (onPadSurface(cxw, czw)) continue;
          const ty = Math.max(samp.y - 0.6, Math.min(samp.y + 0.9, this.field.getTerrainHeight(cxw, czw)));
          // Paved sidewalk slab
          const sw = MeshBuilder.CreateBox(`townSidewalk_${town.id}_${sPos}_${side}`, { width: 2.7, height: 0.16, depth: 7.6 }, scene);
          sw.position.set(cxw, ty + 0.08, czw);
          sw.rotation.y = yaw;
          bakeHexToVertex(sw, side === 1 ? "#b9b6ab" : "#b3b0a5", scene);
          sw.receiveShadows = true;
          meshes.push(sw);
          // Concrete curb edge
          const curb = MeshBuilder.CreateBox(`townCurb_${town.id}_${sPos}_${side}`, { width: 0.24, height: 0.30, depth: 7.6 }, scene);
          curb.position.set(samp.x + nx * (frontLat + 0.22), samp.y + 0.13, samp.z + nz * (frontLat + 0.22));
          curb.rotation.y = yaw;
          bakeHexToVertex(curb, "#d3d0c5", scene);
          meshes.push(curb);
          // Concrete drainage channel + periodic grate
          const drain = MeshBuilder.CreateBox(`townDrain_${town.id}_${sPos}_${side}`, { width: 0.42, height: 0.06, depth: 7.6 }, scene);
          drain.position.set(samp.x + nx * (frontLat + 0.62), samp.y + 0.035, samp.z + nz * (frontLat + 0.62));
          drain.rotation.y = yaw;
          bakeHexToVertex(drain, "#565d61", scene);
          meshes.push(drain);
          // Slow-lane dashed separator on the carriageway edge (both sides)
          const slowLine = MeshBuilder.CreateBox(`townSlowLane_${town.id}_${sPos}_${side}`, { width: 0.12, height: 0.012, depth: 2.6 }, scene);
          slowLine.position.set(samp.x + nx * (edge.laneWidth * 0.48), samp.y + 0.052, samp.z + nz * (edge.laneWidth * 0.48));
          slowLine.rotation.y = yaw;
          bakeHexToVertex(slowLine, "#e6eaed", scene);
          meshes.push(slowLine);
        }
      }

      // Crosswalk zebra stripes + stop line across the town centre
      if (spanEnd - spanStart > 24) {
        const cwSamp = this.map.graph.sampleEdgeAtS(edge, Math.max(spanStart + 8, Math.min(spanEnd - 8, town.edgeS)));
        const cwInChunk = Math.floor(cwSamp.x / CHUNK_SIZE_M) === cx && Math.floor(cwSamp.z / CHUNK_SIZE_M) === cz;
        if (cwInChunk) {
        for (let k = -2; k <= 2; k++) {
          const stripe = MeshBuilder.CreateBox(`townCrosswalk_${town.id}_${k}`, { width: edge.asphaltHalfWidth * 1.7, height: 0.016, depth: 0.48 }, scene);
          stripe.position.set(cwSamp.x + cwSamp.tx * k * 1.05, cwSamp.y + 0.056, cwSamp.z + cwSamp.tz * k * 1.05);
          stripe.rotation.y = cwSamp.yaw;
          bakeHexToVertex(stripe, "#eef1f2", scene);
          meshes.push(stripe);
        }
        this.townCrosswalkTowns.add(town.id);
        const stopBar = MeshBuilder.CreateBox(`townStopBar_${town.id}`, { width: edge.asphaltHalfWidth * 0.9, height: 0.016, depth: 0.42 }, scene);
        stopBar.position.set(cwSamp.x + cwSamp.tx * 3.6 - cwSamp.lx * edge.laneWidth * 0.48, cwSamp.y + 0.056, cwSamp.z + cwSamp.tz * 3.6 - cwSamp.lz * edge.laneWidth * 0.48);
        stopBar.rotation.y = cwSamp.yaw;
        bakeHexToVertex(stopBar, "#eef1f2", scene);
        meshes.push(stopBar);
        }
      }

      // Physical roadside town speed-limit disc signs (50 km/h) + 機慢車道 slow-lane sign
      const addTownPostSign = (sPos: number, side: -1 | 1, slotKey: string, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void, w: number, h: number, faceYaw: number) => {
        const smp = this.map.graph.sampleEdgeAtS(edge, Math.max(lo, Math.min(hi, sPos)));
        const laneOff = edge.asphaltHalfWidth + edge.shoulderWidth + 1.2;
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
          // Square signs (50 km/h speed disc) crop the atlas cell to its central square so the disc stays round.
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
      if (edge) {
        const startS = Math.max(lo, spanStart + 4);
        const endS = Math.min(hi, spanEnd - 4);
        const sA = this.map.graph.sampleEdgeAtS(edge, startS);
        addTownPostSign(startS, -1, "townSpeed50", drawSpeed50, 0.95, 0.95, sA.yaw);
        this.townSpeedSignTowns.add(town.id);
        const sB = this.map.graph.sampleEdgeAtS(edge, endS);
        addTownPostSign(endS, 1, "townSpeed50", drawSpeed50, 0.95, 0.95, sB.yaw + Math.PI);
        addTownPostSign(startS + 14, -1, "townSlowLane", drawSlowSign, 1.35, 0.72, sA.yaw);
      }

      // Shophouse rows with recessed 騎樓 arcades, corrugated tin rooftop structures & 30-sign atlas
      for (let i = 0; i < rowCount; i++) {
        const sPos = town.edgeS - span / 2 + (i + 0.5) * (span / rowCount) + (rr() - 0.5) * 6;
        const s = Math.max(lo, Math.min(hi, sPos));
        const samp = this.map.graph.sampleEdgeAtS(edge, s);
        const side = i % 2 === 0 ? 1 : -1;
        const svx = side === 1 ? samp.lx : samp.rx;
        const svz = side === 1 ? samp.lz : samp.rz;
        const bw = 6.4 + rr() * 3.2; // frontage along road
        const bd = 7.6 + rr() * 3.4; // depth away from road
        const floors = 2 + Math.floor(rr() * 2);
        const bh = 3.05 + (floors - 1) * 3.25;
        const frontLat = edge.asphaltHalfWidth + edge.shoulderWidth + 2.6;
        const cxp = samp.x + svx * (frontLat + bd / 2);
        const czp = samp.z + svz * (frontLat + bd / 2);
        if (Math.floor(cxp / CHUNK_SIZE_M) !== cx || Math.floor(czp / CHUNK_SIZE_M) !== cz) continue;
        if (cxp > this.map.coastXAtZ(czp) - 55) continue;
        if (onPadSurface(cxp, czp)) continue;
        const norm = this.field.getTerrainNormal(cxp, czp, 5);
        if (norm.slopeDeg > 18) continue;
        const terrY = this.field.getTerrainHeight(cxp, czp);
        const by = Math.max(samp.y - 1.0, Math.min(samp.y + 1.0, terrY));
        if (by < 5.5) continue;
        const tintHex = facadeTints[Math.floor(rr() * facadeTints.length) % facadeTints.length];
        const frontX = samp.x + svx * frontLat;
        const frontZ = samp.z + svz * frontLat;
        const at = (along: number, out: number) => ({
          x: frontX + samp.tx * along + svx * out,
          z: frontZ + samp.tz * along + svz * out,
        });

        // Foundation plinth bridging grade
        const found = MeshBuilder.CreateBox(`townShopFound_${town.id}_${i}`, { width: bd + 0.3, height: 2.2, depth: bw + 0.3 }, scene);
        found.position.set(cxp, by - 0.85, czp);
        found.rotation.y = samp.yaw;
        found.material = facadeMat;
        tintMeshVertexColors(found, "#9c978c", scene);
        meshes.push(found);

        // Upper floors (overhanging the recessed arcade)
        const upperH = Math.max(3.35, bh - 3.05);
        const upper = MeshBuilder.CreateBox(`townShopUpper_${town.id}_${i}`, { width: bd, height: upperH, depth: bw }, scene);
        upper.position.set(cxp, by + 3.05 + upperH * 0.5, czp);
        upper.rotation.y = samp.yaw;
        upper.material = facadeMat;
        tintMeshVertexColors(upper, tintHex, scene);
        meshes.push(upper);
        shadowCasters.push(upper);

        // Recessed ground-floor shopfront core (creates the 騎樓 covered arcade void)
        const arcadeDepth = 1.95;
        const gCenter = at(0, (arcadeDepth + bd) * 0.5);
        const ground = MeshBuilder.CreateBox(`townShopGround_${town.id}_${i}`, { width: bd - arcadeDepth, height: 3.0, depth: bw - 0.2 }, scene);
        ground.position.set(gCenter.x, by + 1.5, gCenter.z);
        ground.rotation.y = samp.yaw;
        ground.material = facadeMat;
        tintMeshVertexColors(ground, tintHex, scene);
        meshes.push(ground);

        // Dark glass shopfront inside the arcade
        const glassC = at(0, arcadeDepth - 0.05);
        const glass = MeshBuilder.CreateBox(`townShopGlass_${town.id}_${i}`, { width: 0.10, height: 2.3, depth: bw * 0.82 }, scene);
        glass.position.set(glassC.x, by + 1.35, glassC.z);
        glass.rotation.y = samp.yaw;
        bakeHexToVertex(glass, "#23323c", scene);
        meshes.push(glass);

        // Arcade awning/ceiling slab over the walkway
        const awnC = at(0, 0.9);
        const awn = MeshBuilder.CreateBox(`townShopAwn_${town.id}_${i}`, { width: 2.6, height: 0.16, depth: bw + 0.5 }, scene);
        awn.position.set(awnC.x, by + 3.02, awnC.z);
        awn.rotation.y = samp.yaw;
        awn.material = rMat;
        meshes.push(awn);
        shadowCasters.push(awn);
        // Arcade pilaster columns at the street edge
        const pilAlongs = [-(bw / 2 - 0.3), 0, bw / 2 - 0.3];
        for (const along of pilAlongs) {
          const pC = at(along, 0.16);
          const pil = MeshBuilder.CreateBox(`townShopPil_${town.id}_${i}_${along}`, { width: 0.34, height: 3.0, depth: 0.34 }, scene);
          pil.position.set(pC.x, by + 1.5, pC.z);
          pil.rotation.y = samp.yaw;
          pil.material = facadeMat;
          tintMeshVertexColors(pil, "#e2ddd0", scene);
          meshes.push(pil);
        }

        // Corrugated tin rooftop additions (鐵皮屋) + water tower
        const tinC = at((rr() - 0.5) * bw * 0.3, bd * 0.58);
        const tin = MeshBuilder.CreateBox(`townShopTin_${town.id}_${i}`, { width: bd * 0.48, height: 1.55, depth: bw * 0.46 }, scene);
        tin.position.set(tinC.x, by + bh + 0.78, tinC.z);
        tin.rotation.y = samp.yaw;
        tin.material = rMat;
        tintMeshVertexColors(tin, rr() < 0.5 ? "#8a969d" : "#7d8a86", scene);
        meshes.push(tin);
        shadowCasters.push(tin);
        const tankC = at((rr() - 0.5) * bw * 0.5, bd * 0.36);
        const tank = MeshBuilder.CreateCylinder(`townTank_${town.id}_${i}`, { diameterTop: 0.95, diameterBottom: 0.95, height: 1.3, tessellation: 8 }, scene);
        tank.position.set(tankC.x, by + bh + 0.65, tankC.z);
        bakeHexToVertex(tank, "#d7dee2", scene);
        meshes.push(tank);

        // Horizontal shop sign facing the street (large, above the 騎樓 awning)
        const signSpec = TOWN_SHOP_SIGNS[(Math.floor(rr() * 997) + i * 3 + town.id.length * 5) % TOWN_SHOP_SIGNS.length];
        const signFaceYaw = Math.atan2(svx, svz);
        const signC = at((rr() - 0.5) * bw * 0.25, -0.09);
        const hSign = MeshBuilder.CreatePlane(`townShopSign_${town.id}_${i}`, { width: Math.min(bw * 0.9, 5.2), height: 1.15 }, scene);
        hSign.position.set(signC.x, by + 3.86, signC.z);
        hSign.rotation.y = signFaceYaw;
        signAtlas.applySlot(hSign, `shop:${signSpec.bg}:${signSpec.text}`, (ctx, w, h) => drawShopSignSpec(ctx, w, h, signSpec));
        this.shopSignTexts.add(signSpec.text);
        meshes.push(hSign);

        // Vertical protruding shop sign (visible from both driving directions)
        const vspec = TOWN_SHOP_SIGNS[(Math.floor(rr() * 997) + i * 7 + 11) % TOWN_SHOP_SIGNS.length];
        const vAlong = (i % 2 === 0 ? 1 : -1) * (bw / 2 - 0.55);
        const vC = at(vAlong, -0.42);
        for (const faceFlip of [0, Math.PI]) {
          const vSign = MeshBuilder.CreatePlane(`townShopVSign_${town.id}_${i}_${faceFlip ? "b" : "a"}`, { width: 0.74, height: 2.45 }, scene);
          vSign.position.set(vC.x + (faceFlip ? 0.015 : -0.015), by + 4.72, vC.z);
          vSign.rotation.y = samp.yaw + faceFlip;
          signAtlas.applySlot(vSign, `shop:${vspec.bg}:${vspec.text}`, (ctx, w, h) => drawShopSignSpec(ctx, w, h, { ...vspec, vertical: true }));
          this.shopSignTexts.add(vspec.text);
          meshes.push(vSign);
        }
      }

      // Instanced parked scooters along the town arcades/sidewalks (favors towns, zero extra draw call class)
      const scooterStep = IS_LOW ? 13 : 7.4;
      for (let sPos = spanStart + 6; sPos <= spanEnd - 6; sPos += scooterStep * (0.7 + rr() * 0.6)) {
        const samp = this.map.graph.sampleEdgeAtS(edge, sPos);
        for (const side of [-1, 1] as const) {
          if (rr() < 0.42) continue;
          const nx = side === 1 ? samp.lx : samp.rx;
          const nz = side === 1 ? samp.lz : samp.rz;
          const lat = edge.asphaltHalfWidth + edge.shoulderWidth + 1.35;
          const px = samp.x + nx * lat + samp.tx * (rr() - 0.5) * 2.2;
          const pz = samp.z + nz * lat + samp.tz * (rr() - 0.5) * 2.2;
          if (Math.floor(px / CHUNK_SIZE_M) !== cx || Math.floor(pz / CHUNK_SIZE_M) !== cz) continue;
          if (px > this.map.coastXAtZ(pz) - 40) continue;
          if (onPadSurface(px, pz)) continue;
          const py = Math.max(samp.y - 0.3, Math.min(samp.y + 0.5, this.field.getTerrainHeight(px, pz)));
          // Scooters parked mostly parallel to the arcade, some angled
          const yaw = samp.yaw + (side === 1 ? 0 : Math.PI) + (rr() - 0.5) * 0.35;
          pushMatrix(scooterMats, px, py + 0.04, pz, yaw, 1, 1, 1);
          this.townScooterByTown.set(town.id, (this.townScooterByTown.get(town.id) ?? 0) + 1);
        }
      }
    }

    // ---- Scattered town blocks (kept 11 m clear of carriageway) with facade tints & tin additions ----
    for (let i = 0; i < count; i++) {
      const ang = r() * Math.PI * 2;
      const rad = 26 + r() * (town.radiusM - 26);
      const bx = town.x + Math.cos(ang) * rad;
      const bz = town.z + Math.sin(ang) * rad;

      if (Math.floor(bx / CHUNK_SIZE_M) !== cx || Math.floor(bz / CHUNK_SIZE_M) !== cz) continue;
      if (bx > this.map.coastXAtZ(bz) - 55) continue;
      const rq = this.map.graph.queryNearestRoad(bx, bz, 28);
      if (rq && rq.distance < rq.asphaltHalfWidth + rq.edge.shoulderWidth + 11) continue;
      if (onPadSurface(bx, bz)) continue;
      if (this.pavingMask.isPaved(bx, bz)) continue;
      const by = this.field.getTerrainHeight(bx, bz);
      if (by < 5.5) continue;
      const norm = this.field.getTerrainNormal(bx, bz, 5);
      if (norm.slopeDeg > 16) continue;

      const bw = 7.5 + r() * 6.5;
      const bd = 7.5 + r() * 6.5;
      const floors = 2 + Math.floor(r() * 3);
      const bh = floors * 3.35;
      const yaw = rq ? rq.yaw : r() * Math.PI;
      const tint = facadeTints[Math.floor(r() * facadeTints.length) % facadeTints.length];

      const box = MeshBuilder.CreateBox(`townBldg_${town.id}_${i}`, { width: bw, height: bh, depth: bd }, scene);
      box.position.set(bx, by + bh * 0.5 - 0.6, bz);
      box.rotation.y = yaw;
      box.material = facadeMat;
      tintMeshVertexColors(box, tint, scene);
      box.receiveShadows = true;
      meshes.push(box);
      shadowCasters.push(box);

      const rf = MeshBuilder.CreateBox(`townRoof_${town.id}_${i}`, { width: bw + 0.4, height: 0.45, depth: bd + 0.4 }, scene);
      rf.position.set(bx, by + bh - 0.35, bz);
      rf.rotation.y = yaw;
      rf.material = rMat;
      meshes.push(rf);
      // Corrugated tin rooftop shed on some scattered blocks
      if (r() < 0.6) {
        const tin = MeshBuilder.CreateBox(`townTinBlock_${town.id}_${i}`, { width: bw * 0.55, height: 1.6, depth: bd * 0.5 }, scene);
        tin.position.set(bx + (r() - 0.5) * 2, by + bh + 0.75, bz + (r() - 0.5) * 2);
        tin.rotation.y = yaw + (r() - 0.5) * 0.2;
        tin.material = rMat;
        tintMeshVertexColors(tin, "#8d989c", scene);
        meshes.push(tin);
      }
      // Occasional shop sign on scattered blocks too
      if (r() < 0.45 && rq) {
        const sp = TOWN_SHOP_SIGNS[Math.floor(r() * TOWN_SHOP_SIGNS.length) % TOWN_SHOP_SIGNS.length];
        const sn = MeshBuilder.CreatePlane(`townBldgSign_${town.id}_${i}`, { width: 3.0, height: 0.8 }, scene);
        const towardX = rq.rightNormal.x, towardZ = rq.rightNormal.z;
        const signYaw = Math.atan2(towardX, towardZ);
        sn.position.set(bx + towardX * (bw * 0.5 + 0.08), by + 3.6, bz + towardZ * (bw * 0.5 + 0.08));
        sn.rotation.y = signYaw;
        signAtlas.applySlot(sn, `shop:${sp.bg}:${sp.text}`, (ctx, w, h) => drawShopSignSpec(ctx, w, h, sp));
        meshes.push(sn);
      }
    }

    void count;
    void concMat;
    void steelMat;
    return { meshes, shadowCasters, scooterMats };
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
      // Phase 7: occupancy mask excludes ALL foliage hitting roads/depot concrete/fuel pads/town sidewalks;
      // steep cliff faces (>40°) are excluded so trees never sprout out of rock walls.
      const treeSlope = this.field.getTerrainNormal(tx, tz, 5).slopeDeg;
      if (shouldDiscardFoliage(this.pavingMask, tx, tz, treeSlope, true)) return;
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
      // Phase 7: zero grass, weeds or shrubs on any paved cell.
      if (shouldDiscardFoliage(this.pavingMask, tx, tz, 0, false)) return;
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
    const scooterAll: number[] = [];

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
      for (let i = 0; i < ch.scooterMats.length; i++) scooterAll.push(ch.scooterMats[i]);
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
    applyBuf(this.parkedScooterMaster, scooterAll, true);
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

  getPavingStats(): { checks: number; violations: number } {
    return { checks: this.pavingChecks, violations: this.pavingViolations };
  }

  getGarageLotDepots(): string[] {
    return Array.from(this.garageLotDepots);
  }

  getTownStats(): { uniqueShopSigns: number; parkedScooters: number; speedSignTowns: number; crosswalkTowns: number } {
    let scooters = 0;
    for (const n of this.townScooterByTown.values()) scooters += n;
    return {
      uniqueShopSigns: this.shopSignTexts.size,
      parkedScooters: scooters,
      speedSignTowns: this.townSpeedSignTowns.size,
      crosswalkTowns: this.townCrosswalkTowns.size,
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
      distantChunks: this.distantChunks.length,
      foliage: this.foliageSystem.getStats(),
    };
  }
}
