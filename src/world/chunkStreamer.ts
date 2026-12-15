import {
  Scene,
  Mesh,
  MeshBuilder,
  Matrix,
  Quaternion,
  Vector3,
  StandardMaterial,
  Color3,
  TransformNode,
  AbstractMesh,
  VertexBuffer,
} from "@babylonjs/core";
import { IS_LOW, USE_DENSE_SCENERY } from "../quality";
import { MaterialRegistry } from "../engine/materialRegistry";
import { SignAtlas } from "../engine/signAtlas";
import { bakeHexToVertex, bakeSolidColorToVertex } from "../engine/meshOptimizer";
import {
  buildingMaterial,
  depotApronMaterial,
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
} from "./roadMeshBuilder";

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
  readonly broadleafMats: number[];
  readonly palmMats: number[];
  readonly poleMats: number[];
  active: boolean;
  lastUsedSeq: number;
}

function hashSeed(cx: number, cz: number, salt: number): number {
  let s = (Math.imul(cx, 374761393) ^ Math.imul(cz, 668265263) ^ Math.imul(salt, 2246822519)) | 0;
  return s;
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

function pushMatrix(out: number[], x: number, y: number, z: number, ry: number, sx: number, sy: number, sz: number) {
  const m = Matrix.Compose(
    new Vector3(sx, sy, sz),
    Quaternion.RotationYawPitchRoll(ry, 0, 0),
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
      merged.name = `${prefix}_m${gi++}`;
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

/** Build the reusable lush subtropical broadleaf tree master mesh (1 draw call via ThinInstances!). */
function createBroadleafTreeMaster(scene: Scene): Mesh {
  const reg = MaterialRegistry.forScene(scene);
  const trunkMat = reg.getSolid("treeTrunkBrown", "#5a422b");
  const canopyDark = reg.getSolid("treeCanopyDeep", "#245728");
  const canopyMid = reg.getSolid("treeCanopyMid", "#357834");
  const canopySun = reg.getSolid("treeCanopySun", "#4e963d");

  const parts: Mesh[] = [];
  const trunk = MeshBuilder.CreateCylinder("tTr", { diameterTop: 0.34, diameterBottom: 0.62, height: 3.4, tessellation: 6 }, scene);
  trunk.position.y = 1.7;
  trunk.material = trunkMat;
  parts.push(trunk);

  const crowns: [number, number, number, number, StandardMaterial][] = [
    [0, 4.4, 0, 4.4, canopyDark],
    [-1.1, 4.9, 0.7, 3.2, canopyMid],
    [1.2, 4.6, -0.6, 3.3, canopyMid],
    [0.2, 6.2, 0.2, 3.1, canopySun],
  ];
  for (const [x, y, z, d, mat] of crowns) {
    const s = MeshBuilder.CreateIcoSphere("tCr", { radius: d * 0.5, subdivisions: 1 }, scene);
    s.position.set(x, y, z);
    s.scaling.set(1.08, 0.78, 1.05);
    s.material = mat;
    parts.push(s);
  }
  for (const p of parts) bakeSolidColorToVertex(p, scene);
  const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
  merged.name = "globalBroadleafTrees";
  merged.useVertexColors = true;
  merged.isPickable = false;
  merged.receiveShadows = true;
  merged.alwaysSelectAsActiveMesh = true;
  merged.setEnabled(false);
  return merged;
}

/** Build the reusable drooping East Taiwan coastal palm master mesh (1 draw call via ThinInstances!). */
function createCoastalPalmMaster(scene: Scene): Mesh {
  const reg = MaterialRegistry.forScene(scene);
  const trunkMat = reg.getSolid("palmTrunk", "#7a6750");
  const frondMat = reg.getSolid("palmFrond", "#3f8236", { backFaceCulling: false });

  const parts: Mesh[] = [];
  // Gently curved 3-segment palm trunk
  const segs: [number, number, number, number, number][] = [
    [0, 1.6, 0, 0.42, 0.04],
    [0.18, 4.6, 0, 0.34, 0.08],
    [0.45, 7.2, 0, 0.26, 0.06],
  ];
  for (const [x, y, z, dia, tilt] of segs) {
    const t = MeshBuilder.CreateCylinder("pTr", { diameterTop: dia * 0.85, diameterBottom: dia, height: 3.1, tessellation: 6 }, scene);
    t.position.set(x, y, z);
    t.rotation.z = -tilt;
    t.material = trunkMat;
    parts.push(t);
  }
  // 7 radiating arched palm fronds
  for (let i = 0; i < 7; i++) {
    const ang = (i / 7) * Math.PI * 2;
    const f1 = MeshBuilder.CreateBox("pFr1", { width: 0.72, height: 0.08, depth: 2.6 }, scene);
    f1.position.set(0.55 + Math.sin(ang) * 1.15, 8.65, Math.cos(ang) * 1.15);
    f1.rotation.set(0.18, ang, 0);
    f1.material = frondMat;
    parts.push(f1);

    const f2 = MeshBuilder.CreateBox("pFr2", { width: 0.56, height: 0.07, depth: 2.2 }, scene);
    f2.position.set(0.55 + Math.sin(ang) * 2.9, 7.85, Math.cos(ang) * 2.9);
    f2.rotation.set(0.58, ang, 0);
    f2.material = frondMat;
    parts.push(f2);
  }

  for (const p of parts) bakeSolidColorToVertex(p, scene);
  const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
  merged.name = "globalCoastalPalms";
  merged.useVertexColors = true;
  merged.isPickable = false;
  merged.receiveShadows = true;
  merged.alwaysSelectAsActiveMesh = true;
  merged.setEnabled(false);
  return merged;
}

/** Build the reusable Taiwan concrete utility pole master mesh (1 draw call via ThinInstances!). */
function createUtilityPoleMaster(scene: Scene): Mesh {
  const reg = MaterialRegistry.forScene(scene);
  const poleMat = reg.getSolid("utilPoleConcrete", "#9da09a");
  const armMat = reg.getSolid("utilPoleArm", "#6e7377");

  const parts: Mesh[] = [];
  const p = MeshBuilder.CreateCylinder("uPole", { diameterTop: 0.22, diameterBottom: 0.34, height: 8.6, tessellation: 6 }, scene);
  p.position.y = 4.3;
  p.material = poleMat;
  parts.push(p);

  const arm = MeshBuilder.CreateBox("uArm", { width: 2.1, height: 0.14, depth: 0.16 }, scene);
  arm.position.y = 8.1;
  arm.material = armMat;
  parts.push(arm);

  for (const m of parts) bakeSolidColorToVertex(m, scene);
  const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
  merged.name = "globalUtilityPoles";
  merged.useVertexColors = true;
  merged.isPickable = false;
  merged.receiveShadows = false;
  merged.alwaysSelectAsActiveMesh = true;
  merged.setEnabled(false);
  return merged;
}

/**
 * Spatial Chunk Streaming Engine for the 30 km East Taiwan world:
 *  - Streams 360 m × 360 m terrain + road + junction + depot + town + vegetation chunks
 *    within active radius (~1,180 m Med/High, ~820 m Low) with LRU caching & clean disposal.
 *  - Keeps distant 1,440 m mountain backdrop super-chunks visible for majestic 4+ km
 *    Coastal Range & Central Mountain Range silhouettes.
 *  - Batches ALL active trees, coastal palms, and utility poles into 3 global ThinInstance
 *    draw calls, keeping total scene draw calls well under 350 on Medium & High!
 */
export class ChunkStreamer {
  readonly scene: Scene;
  readonly map: EastTaiwanMapData;
  readonly field: TerrainField;
  readonly activeRadiusM: number;

  private readonly terrainMat: StandardMaterial;
  private readonly chunkMetaMap = new Map<string, ChunkMeta>();
  private readonly builtChunks = new Map<string, BuiltChunk>();
  private readonly distantChunks: { scx: number; scz: number; cx: number; cz: number; mesh: Mesh }[] = [];
  private readonly heroStructMeshes: Mesh[] = [];
  private readonly heroStructShadowCasters: Mesh[] = [];

  // 3 global ThinInstance masters for all active vegetation + utility poles (3 draw calls total!)
  private readonly broadleafMaster: Mesh;
  private readonly palmMaster: Mesh;
  private readonly poleMaster: Mesh;

  // Phase-4 ETS2 low-profile glowing corner chevron bay indicator (1 draw call, 1 material — ZERO arcade discs/pillars!)
  private readonly activeBayRoot: TransformNode;
  private readonly activeBayMesh: Mesh;
  private readonly activeBayMat: StandardMaterial;
  private activeDepotId: string | null = null;
  private explicitDockBay: DockingBayPose | null = null;
  private activeBayColorHex = "#eef5ff";

  private lastCenterCx = Number.NaN;
  private lastCenterCz = Number.NaN;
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
    this.activeBayMat = reg.getSolid("ets2BayBracket", "#eef5ff", {
      emissive: "#eef5ff",
      alpha: 0.90,
      backFaceCulling: false,
      mutableKey: "ets2BayBracket",
    });
    this.activeBayMat.disableLighting = true;
    this.activeBayRoot = new TransformNode("activeDockBayRoot", scene);
    this.activeBayMesh = this.buildCornerChevronBracketMesh();
    this.activeBayMesh.parent = this.activeBayRoot;
    this.activeBayRoot.setEnabled(false);

    this.broadleafMaster = createBroadleafTreeMaster(scene);
    this.palmMaster = createCoastalPalmMaster(scene);
    this.poleMaster = createUtilityPoleMaster(scene);

    this.indexWorldIntoChunks();
    this.buildDistantMountainBackdrop();
    this.buildGlobalHeroStructures();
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
    // 1. Slice every RoadEdge cleanly into contiguous per-chunk arc-length spans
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
          // Overlap 6 m into boundary so zero hairline seam appears between road chunks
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

    // 2. Index junctions, depots, fuel stations, towns, tunnel portals & Sanxiantai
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
      // Also flag adjacent chunk on portal interior side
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

  /**
   * Build 720 m (2x2 detail chunks) distant mountain backdrop super-chunks spanning
   * Central Mountain Range (中央山脈) & Coastal Range (海岸山脈).
   * Mutually exclusive with active 360 m detail chunks -> ZERO coarse triangles ever
   * overlap roads, depots, junctions, bridges, or tunnel portals!
   */
  private buildDistantMountainBackdrop(): void {
    const superSize = CHUNK_SIZE_M * 2; // 720 m = exact 2x2 detail chunks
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

  /**
   * Build the 3 hero civil-engineering structures ONCE (always frustum-culled by Babylon):
   *  - 東河橋 (iconic twin red arch bridge over 馬武窟溪)
   *  - 秀姑巒溪橋 (valley bridge near 瑞穗)
   *  - 玉長隧道 (620 m lighted vaulted mountain tunnel + twin concrete portals)
   *  - 三仙台 (8-arch offshore footbridge near 成功漁港)
   */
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

  /**
   * Build 1 single merged low-profile ETS2 corner L-chevron bracket mesh
   * (4 corners + subtle rear stop bar, height 0.52 m — ZERO sky pillars or arcade discs!).
   */
  private buildCornerChevronBracketMesh(): Mesh {
    const scene = this.scene;
    const parts: Mesh[] = [];
    const hw = 2.05; // half bay width (unit-scaled around 4.1 m)
    const hl = 7.25; // half bay length (unit-scaled around 14.5 m)
    const armX = 1.15;
    const armZ = 1.65;
    const thick = 0.14;
    const h = 0.44;

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        // Low glowing ground border arm along X
        const bx = MeshBuilder.CreateBox("cbx", { width: armX, height: 0.08, depth: thick }, scene);
        bx.position.set(sx * (hw - armX * 0.5), 0.10, sz * hl);
        parts.push(bx);

        // Low glowing ground border arm along Z
        const bz = MeshBuilder.CreateBox("cbz", { width: thick, height: 0.08, depth: armZ }, scene);
        bz.position.set(sx * hw, 0.10, sz * (hl - armZ * 0.5));
        parts.push(bz);

        // Crisp upright corner L-post (only 0.48 m tall, authentic ETS2 ground-hugging chevron!)
        const post = MeshBuilder.CreateBox("cbp", { width: 0.14, height: h, depth: 0.14 }, scene);
        post.position.set(sx * hw, h * 0.5 + 0.08, sz * hl);
        parts.push(post);
      }
    }

    // Rear bumper alignment bar (at -hl, where trailer rear doors back up!)
    const rearBar = MeshBuilder.CreateBox("cbrear", { width: hw * 1.55, height: 0.10, depth: 0.16 }, scene);
    rearBar.position.set(0, 0.11, -hl);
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
    this.activeBayMat.emissiveColor.copyFrom(col);
  }

  setActiveDepot(depotId: string | null): void {
    this.activeDepotId = depotId;
    if (!this.explicitDockBay) {
      this.activeBayColorHex = "#eef5ff";
      this.applyActiveBayTransform();
    }
  }

  /** Set explicit ETS2 pickup/delivery docking bay & dynamic alignment color (White -> Amber -> Bright Green). */
  setActiveDockingBay(bay: DockingBayPose | null, colorHex = "#eef5ff"): void {
    this.explicitDockBay = bay;
    this.activeBayColorHex = colorHex;
    this.applyActiveBayTransform();
  }

  /** Subtle breathing glow on the active low-profile ETS2 bay corner chevrons. */
  animateZones(timeSec: number): void {
    if (!this.activeBayRoot.isEnabled()) return;
    const pulse = 0.78 + 0.22 * Math.sin(timeSec * 3.6);
    this.activeBayMat.alpha = pulse;
  }

  /** Ensure all chunks around `(x, z)` are built synchronously (used on boot & teleport!). */
  ensureAroundImmediate(x: number, z: number): void {
    this.updateStreaming(x, z, true);
  }

  /** Update active spatial chunks around `(x, z)` aligned to exact 720 m (2x2) super-cells. */
  updateStreaming(x: number, z: number, immediate = false): void {
    const superSize = CHUNK_SIZE_M * 2;
    const pscx = Math.floor(x / superSize);
    const pscz = Math.floor(z / superSize);
    if (!immediate && pscx === this.lastCenterCx && pscz === this.lastCenterCz && !this.activeSetDirty) {
      return;
    }

    this.seq++;
    // 3x3 super-cells (6x6 = 36 detail 360 m chunks -> 720..1,440 m full detail around truck!)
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
            // Skip pure deep-ocean chunks far east of coastline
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

    // Build nearest missing chunks (all if immediate, up to 4/frame while driving so zero hitch!)
    missingToBuild.sort((a, b) => a.distSq - b.distSq);
    const maxBuildThisFrame = immediate ? missingToBuild.length : 4;
    for (let i = 0; i < Math.min(maxBuildThisFrame, missingToBuild.length); i++) {
      const item = missingToBuild[i];
      const built = this.buildChunk(item.cx, item.cz);
      built.lastUsedSeq = this.seq;
      this.builtChunks.set(built.meta.key, built);
      this.activeSetDirty = true;
    }

    // Deactivate detail chunks outside the active 3x3 super-cell block
    for (const [, chunk] of this.builtChunks) {
      if (!desiredKeys.has(chunk.meta.key) && chunk.active) {
        this.setChunkActive(chunk, false);
        this.activeSetDirty = true;
      }
    }

    // Toggle distant 720 m super-chunks: strictly OFF whenever covered by active detail block,
    // ON strictly outside up to 4,600 m so majestic mountain ranges fill the horizon with ZERO overlap!
    const distantMaxDistSq = (IS_LOW ? 2800 : 4600) ** 2;
    for (const dc of this.distantChunks) {
      const inDetailBlock =
        Math.abs(dc.scx - pscx) <= superRad && Math.abs(dc.scz - pscz) <= superRad;
      if (inDetailBlock) {
        // Hide coarse distant tile as soon as its child detail chunks exist
        const k00 = this.chunkKey(dc.scx * 2, dc.scz * 2);
        const k10 = this.chunkKey(dc.scx * 2 + 1, dc.scz * 2);
        const k01 = this.chunkKey(dc.scx * 2, dc.scz * 2 + 1);
        const k11 = this.chunkKey(dc.scx * 2 + 1, dc.scz * 2 + 1);
        const anyBuilt =
          this.builtChunks.has(k00) ||
          this.builtChunks.has(k10) ||
          this.builtChunks.has(k01) ||
          this.builtChunks.has(k11);
        dc.mesh.setEnabled(!anyBuilt);
      } else {
        const dSq = (dc.cx - x) * (dc.cx - x) + (dc.cz - z) * (dc.cz - z);
        dc.mesh.setEnabled(dSq <= distantMaxDistSq);
      }
    }

    // Evict stale inactive chunks when cache exceeds 85 entries to cap memory
    if (this.builtChunks.size > 85) {
      const inactive = Array.from(this.builtChunks.values())
        .filter((c) => !c.active)
        .sort((a, b) => a.lastUsedSeq - b.lastUsedSeq);
      const toEvict = this.builtChunks.size - 72;
      for (let i = 0; i < Math.min(toEvict, inactive.length); i++) {
        this.disposeChunk(inactive[i]);
      }
    }

    if (missingToBuild.length <= maxBuildThisFrame) {
      this.lastCenterCx = pscx;
      this.lastCenterCz = pscz;
    }

    if (this.activeSetDirty) {
      this.activeSetDirty = false;
      this.rebuildGlobalInstancedBuffers();
      this.refreshActiveShadowCasters();
    }
  }

  private setChunkActive(chunk: BuiltChunk, active: boolean): void {
    chunk.active = active;
    for (const m of chunk.meshes) {
      if (!m.isDisposed()) m.setEnabled(active);
    }
  }

  private disposeChunk(chunk: BuiltChunk): void {
    for (const m of chunk.meshes) {
      if (!m.isDisposed()) m.dispose(false, false);
    }
    this.builtChunks.delete(chunk.meta.key);
  }

  private buildChunk(cx: number, cz: number): BuiltChunk {
    const meta = this.getOrCreateMeta(cx, cz);
    const meshes: Mesh[] = [];
    const shadowCasters: Mesh[] = [];
    const rawMergeable: Mesh[] = [];
    const broadleafMats: number[] = [];
    const palmMats: number[] = [];
    const poleMats: number[] = [];

    // 1. Heightmapped 4-channel splatmap terrain patch
    // Uniform edge subdivision (24 on Med/High, 16 on Low; 36 only on tunnel portal chunks) prevents T-junction cracks!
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

    // 2. Road ribbons, shoulders & guardrails inside this chunk
    for (let i = 0; i < meta.roadSlices.length; i++) {
      const sl = meta.roadSlices[i];
      const built = buildRoadEdgeSlice(
        this.scene,
        this.map,
        sl.edge,
        sl.sStart,
        sl.sEnd,
        `rd_${cx}_${cz}_${i}`,
      );
      rawMergeable.push(...built.meshes);
      shadowCasters.push(...built.shadowCasters);

      // Roadside utility poles along non-bridge, non-tunnel stretches
      if (sl.edge.style !== "bridge" && sl.edge.style !== "tunnel") {
        const step = IS_LOW ? 90 : 65;
        for (let s = Math.max(sl.edge.trimStart + 25, sl.sStart); s < Math.min(sl.edge.length - sl.edge.trimEnd - 25, sl.sEnd); s += step) {
          const samp = this.map.graph.sampleEdgeAtS(sl.edge, s);
          if (Math.floor(samp.x / CHUNK_SIZE_M) !== cx || Math.floor(samp.z / CHUNK_SIZE_M) !== cz) continue;
          // Place poles on inland side (-1 = right side heading south)
          const px = samp.x + samp.rx * (sl.edge.asphaltHalfWidth + sl.edge.shoulderWidth + 2.4);
          const pz = samp.z + samp.rz * (sl.edge.asphaltHalfWidth + sl.edge.shoulderWidth + 2.4);
          if (this.field.queryDepotOrServicePad(px, pz)) continue;
          const py = this.field.getTerrainHeight(px, pz);
          if (py > 2) {
            pushMatrix(poleMats, px, py - 0.1, pz, samp.yaw, 1, 1, 1);
          }
        }
      }
    }

    // 3. Clean intersections & bilingual direction gantries
    for (const jn of meta.junctions) {
      const jb = buildJunctionBundle(this.scene, this.map.graph, jn);
      rawMergeable.push(...jb.meshes);
      shadowCasters.push(...jb.shadowCasters);
    }

    // 4. Graded Depots (concrete terrace, driveway flare, warehouse, weighbridge, service bay, zone disc)
    for (const dep of meta.depots) {
      const db = this.buildDepotStructures(dep);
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

    // Merge static road/junction/building/sign meshes inside this chunk by material (huge draw-call win!)
    const mergedStatics = mergeByMaterial(this.scene, rawMergeable, `chunk_${cx}_${cz}`);
    meshes.push(...mergedStatics);
    // Keep structural merged meshes as chunk shadow casters (skipping asphalt/shoulders/lines via NEVER_CAST_RE)
    for (const m of mergedStatics) {
      if (!/roadMesh|roadShoulder|jctStopBar|jctGore/i.test(m.name)) {
        shadowCasters.push(m);
      }
    }

    // 7. Instanced Subtropical Vegetation (broadleaf canopy trees + drooping coastal palms)
    this.populateChunkVegetation(meta, broadleafMats, palmMats);

    return {
      meta,
      meshes,
      shadowCasters,
      broadleafMats,
      palmMats,
      poleMats,
      active: true,
      lastUsedSeq: this.seq,
    };
  }

  private buildDepotStructures(dep: DepotPlacement): {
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

    const place = (localFwd: number, localOut: number, localY: number) =>
      new Vector3(
        dep.zoneCenter.x + fwdX * localFwd + outX * localOut,
        y + localY,
        dep.zoneCenter.z + fwdZ * localFwd + outZ * localOut,
      );

    // 1) Paved asphalt driveway flare bridging cleanly from road edge (not overlapping asphalt!) to concrete yard
    const roadEdgeOut = -dep.offsetM + 5.2; // starts just outside road asphalt edge -> zero coplanar z-fighting!
    const flareDepth = dep.offsetM - 13.5;
    if (flareDepth > 2) {
      const flare = MeshBuilder.CreateBox(
        `depotFlare_${dep.id}_roadMesh`,
        { width: flareDepth, height: 0.04, depth: 34 },
        scene,
      );
      flare.position.copyFrom(place(0, roadEdgeOut + flareDepth * 0.5, 0.015));
      flare.rotation.y = dep.yaw;
      flare.material = getRoadAsphaltMaterial(scene, "plain");
      flare.receiveShadows = true;
      flare.isPickable = false;
      mergeableMeshes.push(flare);
    }

    // 2) Flat concrete depot terrace pad (strictly off active traffic lanes!)
    const reg = MaterialRegistry.forScene(scene);
    const sharedApronMat = reg.getOrCreate("chunkDepotApronMat", () => depotApronMaterial(scene, "depotApronShared"));
    const sharedWhMat = reg.getOrCreate("chunkDepotWhMat", () => buildingMaterial(scene, "depotWhMat", "#d9d4c7", 2, 6));
    const sharedRoofMat = reg.getOrCreate("chunkDepotRoofMat", () => roofMaterial(scene, "depotRoofShared", "#6e747a"));
    const sharedDoorMat = reg.getOrCreate("chunkDepotDoorMat", () => rollerDoorMaterial(scene, "depotRollerDoorShared"));

    const pad = MeshBuilder.CreateBox(`depotPad_${dep.id}_pad`, { width: 32, height: 0.06, depth: 54 }, scene);
    pad.position.copyFrom(place(0, 4.5, 0.01));
    pad.rotation.y = dep.yaw;
    pad.material = sharedApronMat;
    pad.receiveShadows = true;
    pad.isPickable = false;
    mergeableMeshes.push(pad);

    // 3) Weighbridge deck plate strictly inside the yard (off active highway lanes!)
    const wbDeck = MeshBuilder.CreateBox(`depotWeighbridge_${dep.id}`, { width: 4.2, height: 0.06, depth: 15.5 }, scene);
    wbDeck.position.copyFrom(place(-1.5, -1.2, 0.05));
    wbDeck.rotation.y = dep.yaw;
    wbDeck.material = reg.getSolid("weighbridgeGreen", "#1c6b42");
    wbDeck.receiveShadows = true;
    mergeableMeshes.push(wbDeck);

    // 4) Main Taiwan Freight Warehouse building (positioned along +outward behind zoneCenter -> matches collision geometry!)
    const wh = MeshBuilder.CreateBox(`depotWarehouse_${dep.id}`, { width: 13.5, height: 8.6, depth: 26 }, scene);
    wh.position.copyFrom(place(2, 13.5, 4.3));
    wh.rotation.y = dep.yaw;
    wh.material = sharedWhMat;
    wh.receiveShadows = true;
    mergeableMeshes.push(wh);
    shadowCasters.push(wh);

    const roof = MeshBuilder.CreateBox(`depotRoof_${dep.id}`, { width: 14.3, height: 0.7, depth: 26.8 }, scene);
    roof.position.copyFrom(place(2, 13.5, 8.95));
    roof.rotation.y = dep.yaw;
    roof.material = sharedRoofMat;
    mergeableMeshes.push(roof);

    // Loading bay roller door facing the yard (-outward)
    const faceYaw = Math.atan2(outX, outZ);
    const door = MeshBuilder.CreateBox(`depotDoor_${dep.id}`, { width: 6.4, height: 5.0, depth: 0.2 }, scene);
    door.position.copyFrom(place(2, 6.72, 2.5));
    door.rotation.y = faceYaw;
    door.material = sharedDoorMat;
    mergeableMeshes.push(door);

    // Bilingual Green Depot Header Sign mounted above roller door (via SignAtlas)
    const signAtlas = SignAtlas.forScene(scene);
    const header = MeshBuilder.CreatePlane(`depotSign_${dep.id}`, { width: 9.2, height: 2.1 }, scene);
    header.position.copyFrom(place(2, 6.62, 6.8));
    header.rotation.y = faceYaw;
    signAtlas.applyHighwaySign(header, [`${dep.nameZh}貨運站`], dep.nameEn.toUpperCase());
    mergeableMeshes.push(header);

    // Service bay canopy sign (`加油 · 維修 · 休息`)
    const svcPost = MeshBuilder.CreateCylinder(`depotSvcPost_${dep.id}`, { diameter: 0.16, height: 3.4, tessellation: 6 }, scene);
    svcPost.position.copyFrom(place(-17, 2.5, 1.7));
    svcPost.material = getGuardrailMaterial(scene);
    mergeableMeshes.push(svcPost);

    const svcBoard = MeshBuilder.CreatePlane(`depotSvcSign_${dep.id}`, { width: 3.6, height: 1.2 }, scene);
    svcBoard.position.copyFrom(place(-17, 2.4, 3.6));
    svcBoard.rotation.y = dep.yaw;
    signAtlas.applyShopSign(svcBoard, "加油·維修·休息", "#125c3a", "#ffffff");
    mergeableMeshes.push(svcBoard);

    // 5) Phase-4 Authentic Taiwan Industrial Depot Markings (ZERO arcade neon discs, pillars, or extra materials!)
    //    - Crisp painted yellow/white Pickup & Pull-Through Bay (Bay A)
    //    - Skilled Reverse-Bay Warehouse Loading Dock (Bay B) + concrete dock deck, rubber bumpers & wheel stops
    //    - Subtle painted Service Bay decals (Fuel / Repair / Rest)
    const addPaintedBay = (tag: string, cf: number, co: number, bayW: number, bayL: number, lineHex: string) => {
      const hw = bayW * 0.5;
      const hl = bayL * 0.5;
      const stripeW = 0.16;
      const sy = 0.055;
      for (const s of [-1, 1]) {
        const side = MeshBuilder.CreateBox(`baySide_${dep.id}_${tag}_${s}`, { width: stripeW, height: 0.015, depth: bayL }, scene);
        side.position.copyFrom(place(cf, co + s * hw, sy));
        side.rotation.y = dep.yaw;
        bakeHexToVertex(side, lineHex, scene);
        mergeableMeshes.push(side);

        const end = MeshBuilder.CreateBox(`bayEnd_${dep.id}_${tag}_${s}`, { width: bayW + stripeW, height: 0.015, depth: stripeW }, scene);
        end.position.copyFrom(place(cf + s * hl, co, sy));
        end.rotation.y = dep.yaw;
        bakeHexToVertex(end, lineHex, scene);
        mergeableMeshes.push(end);
      }
      for (const df of [-hl * 0.55, 0, hl * 0.55]) {
        const dash = MeshBuilder.CreateBox(`bayDash_${dep.id}_${tag}_${df}`, { width: 0.12, height: 0.014, depth: 2.0 }, scene);
        dash.position.copyFrom(place(cf + df, co, sy));
        dash.rotation.y = dep.yaw;
        bakeHexToVertex(dash, "#e6ebf0", scene);
        mergeableMeshes.push(dash);
      }
    };

    // Bay A: Apron Pickup / Easy Pull-Through Bay (localFwd = +1.5, localOut = -1.8)
    addPaintedBay("apron", 1.5, -1.8, 3.8, 14.2, "#e6ebf0");

    // Bay B: Skilled Reverse-Bay Warehouse Loading Dock (localFwd = +15.6, localOut = +2.9)
    addPaintedBay("dock", 15.6, 2.9, 3.9, 14.2, "#e5b82e");

    // Raised concrete loading dock platform & rubber dock bumpers right at rear of Bay B
    const dockPlat = MeshBuilder.CreateBox(`dockPlat_${dep.id}`, { width: 4.8, height: 1.25, depth: 2.2 }, scene);
    dockPlat.position.copyFrom(place(23.9, 2.9, 0.62));
    dockPlat.rotation.y = dep.yaw;
    bakeHexToVertex(dockPlat, "#8b9094", scene);
    dockPlat.receiveShadows = true;
    mergeableMeshes.push(dockPlat);
    shadowCasters.push(dockPlat);

    const dockLip = MeshBuilder.CreateBox(`dockLip_${dep.id}`, { width: 4.84, height: 0.16, depth: 0.14 }, scene);
    dockLip.position.copyFrom(place(22.78, 2.9, 1.18));
    dockLip.rotation.y = dep.yaw;
    bakeHexToVertex(dockLip, "#e5b82e", scene);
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
      bakeHexToVertex(stop, "#e5b82e", scene);
      mergeableMeshes.push(stop);
    }

    // Subtle ground decal frame for Fuel / Repair / Rest Service Bay (localFwd = -13, localOut = 0)
    addPaintedBay("svc", -13.0, 0.0, 4.2, 10.0, "#2c7ab8");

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

    // CPC-inspired crisp blue-white-red station canopy
    const canopy = MeshBuilder.CreateBox(`fuelCanopy_${fs.id}`, { width: 11.5, height: 1.0, depth: 15.5 }, scene);
    canopy.position.set(fs.x, y + 5.7, fs.z);
    canopy.rotation.y = fs.yaw;
    canopy.material = reg.getSolid("cpcBlue", "#14539a");
    meshes.push(canopy);
    shadowCasters.push(canopy);

    const stripe = MeshBuilder.CreateBox(`fuelStripe_${fs.id}`, { width: 11.7, height: 0.34, depth: 15.7 }, scene);
    stripe.position.set(fs.x, y + 5.2, fs.z);
    stripe.rotation.y = fs.yaw;
    stripe.material = reg.getSolid("cpcRed", "#cc2d26");
    meshes.push(stripe);

    const colMat = reg.getSolid("cpcWhite", "#e6e8ea");
    const fx = Math.sin(fs.yaw), fz = Math.cos(fs.yaw);
    const rx = Math.cos(fs.yaw), rz = -Math.sin(fs.yaw);
    for (const df of [-4.6, 4.6]) {
      for (const dr of [-3.6, 3.6]) {
        const col = MeshBuilder.CreateBox(`fuelCol_${fs.id}`, { width: 0.55, height: 5.2, depth: 0.55 }, scene);
        col.position.set(fs.x + fx * df + rx * dr, y + 2.6, fs.z + fz * df + rz * dr);
        col.rotation.y = fs.yaw;
        col.material = colMat;
        meshes.push(col);
      }
    }

    // Fuel pump island
    const pump = MeshBuilder.CreateBox(`fuelPump_${fs.id}`, { width: 0.9, height: 1.7, depth: 2.2 }, scene);
    pump.position.set(fs.x + rx * 3.2, y + 0.85, fs.z + rz * 3.2);
    pump.rotation.y = fs.yaw;
    pump.material = reg.getSolid("fuelPumpGreen", "#26824a");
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
    const rMat = reg.getOrCreate("chunkDepotRoofMat", () => roofMaterial(scene, "depotRoofShared", "#6e747a"));

    for (let i = 0; i < count; i++) {
      const ang = r() * Math.PI * 2;
      const rad = 24 + r() * (town.radiusM - 24);
      const bx = town.x + Math.cos(ang) * rad;
      const bz = town.z + Math.sin(ang) * rad;

      // Stay strictly inside this chunk and inland of the coastal bluff
      if (Math.floor(bx / CHUNK_SIZE_M) !== cx || Math.floor(bz / CHUNK_SIZE_M) !== cz) continue;
      if (bx > this.map.coastXAtZ(bz) - 55) continue;
      // Never overlap roads, depots, fuel stations, beaches, or steep hills!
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

  private populateChunkVegetation(meta: ChunkMeta, broadleafMats: number[], palmMats: number[]): void {
    const r = mulberry32(hashSeed(meta.cx, meta.cz, 5519));
    // Rich lush subtropical canopy on hills & palm-lined coast (ZERO extra draw calls — 2 ThinInstance buffers!)
    const attempts = IS_LOW ? 56 : USE_DENSE_SCENERY ? 165 : 110;

    for (let i = 0; i < attempts; i++) {
      const tx = meta.minX + r() * CHUNK_SIZE_M;
      const tz = meta.minZ + r() * CHUNK_SIZE_M;

      // Skip ocean & beach
      const coastX = this.map.coastXAtZ(tz);
      if (tx > coastX - 18) continue;

      // Never place trees inside or directly above tunnel portal openings!
      if (this.field.isInTunnelPortalCutout(tx, tz)) continue;
      let nearPortal = false;
      for (const tp of this.map.tunnelPortals) {
        if (Math.hypot(tx - tp.x, tz - tp.z) < 42) { nearPortal = true; break; }
      }
      if (nearPortal) continue;

      const ty = this.field.getTerrainHeight(tx, tz);
      if (ty < 4.0) continue;

      // Skip sheer rock cliffs
      const n = this.field.getTerrainNormal(tx, tz, 6);
      if (n.slopeDeg > 40) continue;

      // Strictly exclude all road corridors, bridges, tunnels, junctions, depots & fuel pads!
      const rq = this.map.graph.queryNearestRoad(tx, tz, 28);
      if (rq) {
        if (rq.nearJunctionNode) continue;
        const clearDist = rq.asphaltHalfWidth + rq.edge.shoulderWidth + 8.5;
        if (rq.distance < clearDist) continue;
      }
      if (this.field.queryDepotOrServicePad(tx, tz)) continue;

      // Keep Rift Valley rice paddies largely open with lush windbreak tree clusters along edges
      const inRiftFloor = tx > -2450 && tx < -1580 && n.slopeDeg < 6;
      if (inRiftFloor && r() < 0.78) continue;

      const ry = r() * Math.PI * 2;
      const nearCoast = coastX - tx < 180 && ty < 52;
      if (nearCoast && r() < 0.45) {
        const sc = 0.88 + r() * 0.52;
        pushMatrix(palmMats, tx, ty - 0.3, tz, ry, sc, sc, sc);
      } else {
        const sc = 1.05 + r() * 1.15;
        pushMatrix(broadleafMats, tx, ty - 0.4, tz, ry, sc, sc * (0.92 + r() * 0.3), sc);
      }
    }
  }

  private rebuildGlobalInstancedBuffers(): void {
    const bAll: number[] = [];
    const pAll: number[] = [];
    const uAll: number[] = [];

    for (const [, ch] of this.builtChunks) {
      if (!ch.active) continue;
      for (let i = 0; i < ch.broadleafMats.length; i++) bAll.push(ch.broadleafMats[i]);
      for (let i = 0; i < ch.palmMats.length; i++) pAll.push(ch.palmMats[i]);
      for (let i = 0; i < ch.poleMats.length; i++) uAll.push(ch.poleMats[i]);
    }

    const applyBuf = (mesh: Mesh, data: number[]) => {
      if (data.length === 0) {
        mesh.setEnabled(false);
        return;
      }
      mesh.setEnabled(true);
      mesh.thinInstanceSetBuffer("matrix", new Float32Array(data), 16, false);
    };

    applyBuf(this.broadleafMaster, bAll);
    applyBuf(this.palmMaster, pAll);
    applyBuf(this.poleMaster, uAll);
  }

  private refreshActiveShadowCasters(): void {
    const casters: AbstractMesh[] = [...this.heroStructShadowCasters];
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

  /**
   * Lightweight subset of active nearby terrain, road, depot, bridge & tunnel meshes
   * for Phase-3 RTT rear-view mirrors (strictly excludes foliage cards, distant super-chunks
   * and tiny decorative props so each mirror pass stays ~25-40 draw calls!).
   */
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
        if (/zone|beacon|sign/i.test(m.name)) continue;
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

  getStats(): { activeChunks: number; cachedChunks: number; distantChunks: number } {
    let activeChunks = 0;
    for (const [, ch] of this.builtChunks) {
      if (ch.active) activeChunks++;
    }
    return {
      activeChunks,
      cachedChunks: this.builtChunks.size,
      distantChunks: this.distantChunks.length,
    };
  }
}
