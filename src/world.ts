import {
  Scene,
  Vector3,
  MeshBuilder,
  TransformNode,
  Mesh,
  AbstractMesh,
  PhysicsAggregate,
  PhysicsShapeType,
  Matrix,
  Quaternion,
  VertexBuffer,
} from "@babylonjs/core";
import { getContactBlobMaterial } from "./textures";
import { wrapAngle, worldForwardFromYaw, worldRightFromYaw } from "./engine/coords";
import type { AssetManager, SpawnGlbTransform } from "./engine/assetManager";
import { MaterialRegistry } from "./engine/materialRegistry";
import { bakeHexToVertex, bakeSolidColorToVertex, getWorldSolidVertexMat } from "./engine/meshOptimizer";
import type { IWorldMap, MinimapGeometry, RoadQueryResult } from "./systems/interfaces";
import type { Obb2D } from "./physics/obbCollision";
import type { DynamicPropCollider, PropHitEvent } from "./physics/vehiclePhysics";
import {
  getEastTaiwanMap,
  type EastTaiwanMapData,
} from "./world/eastTaiwanMap";
import type {
  RoadGraph,
  RoadGraphQuery,
  RoutePreference,
  RouteResult,
  RoadRouteCode,
} from "./world/roadGraph";
import { isGuardrailGapped } from "./world/roadMeshBuilder";
import { setSurfaceWetness, getWetSurfaceTelemetry } from "./engine/wetSurfaces";
import type { SkyAtmosphereState } from "./sky";
import { TerrainField } from "./world/terrainField";
import type { PrebakedCareerWorldBundle } from "./workers/careerStreamTypes";
import { buildOceanSystem, type OceanSystem } from "./world/oceanSystem";
import { ChunkStreamer } from "./world/chunkStreamer";
import { TrafficSystem, type GraphTrafficVehicle, type PlayerObstacleInfo } from "./world/trafficSystem";
import { TrafficLightSystem } from "./world/trafficLights";
import { buildPoiSystem, type PoiSystem } from "./world/poiSystem";
import { stationFuelPriceNTperLitre } from "./career/phase6";
import { SignAtlas } from "./engine/signAtlas";
import type { DockingBayPose } from "./career/dockingController";
import { getDepotLayoutSpec, getDepotContainerSlots } from "./career/depotLayout";

export interface DepotDef {
  id: string;
  nameZh: string;
  nameEn: string;
  nodeId: string;
  edgeId: string;
  edgeS: number;
  elevation: number;
  corridor: RoadRouteCode;
  roadPoint: Vector3;
  tangent: Vector3;
  outward: Vector3;
  zoneCenter: Vector3;
  yaw: number;
}

export interface Collider {
  x: number;
  z: number;
  r: number;
  label: string;
}

export interface ServicePointDef {
  id: string;
  labelZh: string;
  kind: "depot" | "fuel" | "rest";
  /** Phase-6 per-station diesel price (NT$/L); depots use the eco-discounted base price. */
  fuelPriceNTperLitre?: number;
  depotId?: string;
  x: number;
  y: number;
  z: number;
  radiusM: number;
  yaw: number;
}

export interface SpeedCameraDef {
  id: string;
  labelZh: string;
  edgeId: string;
  edgeS: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  limitKmh: number;
  radiusM: number;
}

export interface ConeProp {
  id: string;
  kind: "cone" | "crate";
  node: TransformNode;
  mesh: Mesh;
  x: number;
  y: number;
  z: number;
  radius: number;
  massKg: number;
  knocked: boolean;
  fallDir: number;
  fallAmt: number;
  yaw: number;
  havokAgg?: PhysicsAggregate | null;
}

export function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Phase-1 Multi-Corridor East Taiwan World implementing `IWorldMap`:
 *  - ~30 km RoadGraph (台11線 Pacific Coast + 台9線 Rift Valley + 台11甲 光豐公路 + 台30線 玉長公路 & 玉長隧道)
 *  - Continuous sculpted heightfield + 4-channel lush subtropical splatmap terrain
 *  - Animated custom GLSL Pacific Ocean shader
 *  - 360 m spatial chunk streaming + distant mountain super-chunks
 *  - 8 graded depots, 4 roadside fuel stops, 2 drivable bridges, 1 lighted mountain tunnel
 *  - Two-way right-hand AI traffic conforming to 3D road elevation & pitch
 */
export class World implements IWorldMap {
  readonly scene: Scene;
  readonly havokEnabled: boolean;
  readonly map: EastTaiwanMapData;
  readonly graph: RoadGraph;
  readonly terrainField: TerrainField;
  readonly ocean: OceanSystem;
  readonly chunkStreamer: ChunkStreamer;
  readonly trafficLights: TrafficLightSystem;
  readonly trafficSystem: TrafficSystem;
  poiSystem!: PoiSystem;
  private poiHydrated = false;
  private hydratePoiFn: (() => void) | null = null;

  readonly totalLength: number;
  readonly depots: DepotDef[] = [];
  readonly servicePoints: ServicePointDef[] = [];
  readonly speedCameras: SpeedCameraDef[] = [];
  readonly colliders: Collider[] = [];
  readonly warehouseObbs: Obb2D[] = [];
  readonly cones: ConeProp[] = [];
  readonly glbPropMeshes: Mesh[] = [];
  readonly buildSubTimings: Record<string, number> = {};

  time = 0;
  private shadowCallback: ((casters: AbstractMesh[]) => void) | null = null;
  private glbShadowMeshes: AbstractMesh[] = [];

  constructor(scene: Scene, havokEnabled: boolean, prebakedBundle?: PrebakedCareerWorldBundle | null) {
    const wt0 = performance.now();
    this.scene = scene;
    this.havokEnabled = havokEnabled;
    this.map = getEastTaiwanMap();
    const wtMap = performance.now();
    this.graph = this.map.graph;
    this.totalLength = this.graph.totalLengthM;
    this.terrainField = new TerrainField(this.map, prebakedBundle);
    const wtField = performance.now();
    this.buildSubTimings.mapMs = +(wtMap - wt0).toFixed(1);
    this.buildSubTimings.fieldMs = +(wtField - wtMap).toFixed(1);

    // Populate DepotDefs (8 East Taiwan depots across both corridors)
    for (const d of this.map.depots) {
      const def: DepotDef = {
        id: d.id,
        nameZh: d.nameZh,
        nameEn: d.nameEn,
        nodeId: d.nodeId,
        edgeId: d.edgeId,
        edgeS: d.edgeS,
        elevation: d.elevation,
        corridor: d.corridor,
        roadPoint: new Vector3(d.roadPoint.x, d.roadPoint.y, d.roadPoint.z),
        tangent: new Vector3(d.tangent.x, 0, d.tangent.z),
        outward: new Vector3(d.outward.x, 0, d.outward.z),
        zoneCenter: new Vector3(d.zoneCenter.x, d.zoneCenter.y, d.zoneCenter.z),
        yaw: d.yaw,
      };
      this.depots.push(def);

      // Depot service bay (located right next to loading bay at localFwd = -12)
      this.servicePoints.push({
        id: `svc-${d.id}`,
        labelZh: `${d.nameZh} 貨運站服務區（維修・加油・休息）`,
        kind: "depot",
        depotId: d.id,
        x: d.zoneCenter.x - d.tangent.x * 13,
        y: d.elevation,
        z: d.zoneCenter.z - d.tangent.z * 13,
        radiusM: 12.5,
        yaw: d.yaw,
      });

      // Warehouse building collider (legacy circle + exact oriented Phase-2 OBB)
      // matched to this depot's distinct Phase-8 footprint.
      const layout = getDepotLayoutSpec(d.id);
      const wh = layout.warehouse;
      const whX = d.zoneCenter.x + d.outward.x * wh.o + d.tangent.x * wh.f;
      const whZ = d.zoneCenter.z + d.outward.z * wh.o + d.tangent.z * wh.f;
      this.colliders.push({
        x: whX,
        z: whZ,
        r: Math.max(wh.wF, wh.wO) * 0.42,
        label: `${d.nameZh}倉庫`,
      });
      this.warehouseObbs.push({
        cx: whX,
        cz: whZ,
        halfW: wh.wO * 0.5 + 0.45,
        halfL: wh.wF * 0.5 + 0.45,
        yaw: d.yaw,
        kind: "building",
        label: `${d.nameZh}倉庫`,
      });
    }

    // 4 Roadside Fuel Stations (includes 'fuel-roadside' along 台11線!)
    for (const fs of this.map.fuelStations) {
      this.servicePoints.push({
        id: fs.id,
        labelZh: fs.labelZh,
        kind: "fuel",
        fuelPriceNTperLitre: stationFuelPriceNTperLitre(fs.id),
        x: fs.x,
        y: fs.y,
        z: fs.z,
        radiusM: fs.radiusM,
        yaw: fs.yaw,
      });
    }

    // 6 Speed Cameras across 台11線, 台9線 & 玉長隧道 (includes 'hwy-0' at 80 km/h!)
    for (const cs of this.map.speedCameras) {
      this.speedCameras.push({
        id: cs.id,
        labelZh: cs.labelZh,
        edgeId: cs.edgeId,
        edgeS: cs.edgeS,
        x: cs.x,
        y: cs.y,
        z: cs.z,
        yaw: cs.yaw,
        limitKmh: cs.limitKmh,
        radiusM: cs.radiusM,
      });
    }

    // Animated custom GLSL Pacific Ocean + Xiuguluan Valley River
    const wtOcean0 = performance.now();
    this.ocean = buildOceanSystem(scene, this.terrainField);
    const wtOcean1 = performance.now();

    // 360 m Spatial Chunk Streamer + Distant Mountain Super-Chunks + Hero Bridges/Tunnel
    this.chunkStreamer = new ChunkStreamer(scene, this.map, this.terrainField, {
      onShadowCastersChanged: (casters) => this.emitShadowCasters(casters),
    });
    const wtChunk1 = performance.now();

    // Phase-6/7 POI layer: night markets, rest areas, tolls, police checkpoints.
    // M13.2: Stream heavy 3D POI meshes asynchronously right after spawn (hydrated synchronously on any teleport/ensureLoadedAround).
    const hydratePoi = (): void => {
      if (this.poiHydrated) return;
      this.poiHydrated = true;
      const realPoi = buildPoiSystem(scene, this.map, this.terrainField);
      this.poiSystem = realPoi;
      for (const ra of realPoi.restAreas) {
        this.servicePoints.push({
          id: ra.id,
          labelZh: `${ra.labelZh}（休息）`,
          kind: "rest",
          x: ra.x, y: ra.y, z: ra.z, radiusM: ra.radiusM, yaw: ra.yaw,
        });
        this.chunkStreamer.pavingMask.stampExternalRect(ra.x, ra.z, Math.sin(ra.yaw), Math.cos(ra.yaw), 12, 11);
      }
      for (const nm of realPoi.nightMarkets) {
        this.servicePoints.push({
          id: `svc-${nm.id}`,
          labelZh: `${nm.labelZh}（夜市美食・休息）`,
          kind: "rest",
          x: nm.x, y: nm.y, z: nm.z, radiusM: 26, yaw: nm.yaw,
        });
        const pad = nm.pad;
        this.chunkStreamer.pavingMask.stampExternalRect(pad.cx, pad.cz, pad.tanX, pad.tanZ, pad.length * 0.5 + 3, pad.width * 0.5 + 3.2);
      }
      {
        const mats: number[] = [];
        const pushScooter = (x: number, y: number, z: number, yaw: number, scale = 0.94) => {
          const m = Matrix.Compose(
            new Vector3(scale, scale, scale),
            Quaternion.RotationYawPitchRoll(yaw, 0, 0),
            new Vector3(x, y, z),
          );
          const arr = m.m;
          for (let i = 0; i < 16; i++) mats.push(arr[i]);
        };
        for (const sc of realPoi.nightMarketScooters) pushScooter(sc.x, sc.y, sc.z, sc.yaw);

        for (const fs of this.map.fuelStations) {
          const fx = Math.sin(fs.yaw), fz = Math.cos(fs.yaw);
          const ox = fs.outward?.x ?? 0, oz = fs.outward?.z ?? 0;
          for (let k = 0; k < 2; k++) {
            const along = 17.2 + k * 1.15;
            const out = 5.35 + (k % 2) * 0.55;
            pushScooter(
              fs.x + fx * along + ox * out,
              fs.y + 0.075,
              fs.z + fz * along + oz * out,
              fs.yaw + Math.PI * 0.5 + k * 0.12,
            );
          }
        }
        const hualienDep = this.map.depots.find((d) => d.id === "hualien");
        if (hualienDep) {
          const tx = hualienDep.tangent.x, tz = hualienDep.tangent.z;
          const ox = hualienDep.outward.x, oz = hualienDep.outward.z;
          for (let k = 0; k < 5; k++) {
            const f = -28.5 + k * 1.15;
            const o = -8.65;
            pushScooter(
              hualienDep.zoneCenter.x + tx * f + ox * o,
              hualienDep.elevation + 0.075,
              hualienDep.zoneCenter.z + tz * f + oz * o,
              hualienDep.yaw + Math.PI * 0.5,
            );
          }
        }
        this.chunkStreamer.setExternalScooters(mats);
      }
      {
        const pm = this.chunkStreamer.pavingMask;
        for (const sw of realPoi.speedWarnings) {
          const camSpec = this.map.speedCameras.find((c) => c.id === sw.cameraId);
          const edge = camSpec ? this.map.graph.getEdge(camSpec.edgeId) : undefined;
          const sideOff = (edge ? edge.asphaltHalfWidth + edge.shoulderWidth : 7.2) + 1.15;
          const signX = sw.x + Math.cos(sw.yaw) * sideOff;
          const signZ = sw.z - Math.sin(sw.yaw) * sideOff;
          pm.stampClearSightline(signX, signZ, 8.0);
        }
        for (const cp of realPoi.checkpoints) {
          const rx = Math.cos(cp.yaw), rz = -Math.sin(cp.yaw);
          const tx = Math.sin(cp.yaw), tz = Math.cos(cp.yaw);
          pm.stampClearSightline(cp.x + rx * 10.5 + tx * 4, cp.z + rz * 10.5 + tz * 4, 12.0);
        }
        for (const az of realPoi.avgSpeedZones) {
          pm.stampClearSightline(az.entryX, az.entryZ, 9.0);
          pm.stampClearSightline(az.exitX, az.exitZ, 9.0);
        }
        for (const fs of this.map.fuelStations) {
          const edge = this.map.graph.getEdge(fs.edgeId);
          const shoulderLat = edge ? edge.asphaltHalfWidth + edge.shoulderWidth + 1.6 : 8.2;
          const inward = Math.max(2.0, (fs.offsetM ?? 17.5) - shoulderLat);
          const tx = Math.sin(fs.yaw), tz = Math.cos(fs.yaw);
          pm.stampClearSightline(fs.x - fs.outward.x * inward + tx * 12, fs.z - fs.outward.z * inward + tz * 12, 6.0);
        }
      }
    };
    this.hydratePoiFn = hydratePoi;
    if (this.terrainField.hasPrebakedCorridor() && typeof window !== "undefined") {
      // Lightweight placeholder proxy until background POI hydration fires (~380 ms) or on-demand ensurePoiHydrated().
      this.poiSystem = {
        restAreas: [],
        tolls: [],
        checkpoints: [],
        nightMarkets: [],
        nightMarketScooters: [],
        speedWarnings: [],
        avgSpeedZones: [],
        setPoliceAlert: (on: boolean) => { hydratePoi(); this.poiSystem.setPoliceAlert(on); },
        setClockHours: (h: number) => { hydratePoi(); this.poiSystem.setClockHours(h); },
        getState: () => { hydratePoi(); return this.poiSystem.getState(); },
        update: (t: number) => { if (this.poiHydrated) this.poiSystem.update(t); },
        loadPoliceCruiser: async (am) => { hydratePoi(); return this.poiSystem.loadPoliceCruiser(am); },
        dispose: () => { if (this.poiHydrated) this.poiSystem.dispose(); },
      };
    } else {
      hydratePoi();
    }
    const wtPoi1 = performance.now();
    this.buildSubTimings.oceanMs = +(wtOcean1 - wtOcean0).toFixed(1);
    this.buildSubTimings.chunkCtorMs = +(wtChunk1 - wtOcean1).toFixed(1);
    this.buildSubTimings.poiMs = +(wtPoi1 - wtChunk1).toFixed(1);

    // Spawn initial chunks around Hualien Port depot (progressive streaming in prebaked mode)
    const spawn = this.depots[0];
    const wtSpawn0 = performance.now();
    if (!this.terrainField.hasPrebakedCorridor()) {
      this.chunkStreamer.ensureAroundImmediate(spawn.zoneCenter.x, spawn.zoneCenter.z);
    }
    const wtSpawn1 = performance.now();

    // Signalized Major Intersections (6 junctions, <= 4 ThinInstance draw calls!)
    this.trafficLights = new TrafficLightSystem(scene, this.graph);

    // Living Two-Way IDM AI Traffic + Taiwan Slow-Lane Scooters (40-54 pooled ThinInstanced agents)
    this.trafficSystem = new TrafficSystem(scene, this.graph, spawn.zoneCenter.x, spawn.zoneCenter.z, this.trafficLights.controller);

    // Safety cones at Hualien Port depot perimeter
    this.buildDepotSafetyCones();
    this.chunkStreamer.pruneUnusedMaterials();
    const wtEnd = performance.now();
    this.buildSubTimings.spawnChunksMs = +(wtSpawn1 - wtSpawn0).toFixed(1);
    this.buildSubTimings.trafficAndConesMs = +(wtEnd - wtSpawn1).toFixed(1);
  }

  /** Phase 8: prune material cache entries baked away by chunk/merge passes. */
  pruneUnusedMaterials(): number {
    return this.chunkStreamer.pruneUnusedMaterials();
  }

  get traffic(): readonly GraphTrafficVehicle[] {
    return this.trafficSystem.vehicles;
  }

  /** Phase-8 live traffic density (0.4..1.5) without reload. */
  setTrafficDensity(multiplier: number): number {
    return this.trafficSystem.setDensity(multiplier);
  }

  getTrafficDensity(): number {
    return this.trafficSystem.getDensity();
  }

  private buildDepotSafetyCones(): void {
    const reg = MaterialRegistry.forScene(this.scene);
    const orangeMat = reg.getSolid("coneOrange", "#eb5a1e");
    const whiteMat = reg.getSolid("coneWhite", "#f0f2f4");
    const crateWoodMat = reg.getSolid("depotCrateWood", "#b88752");
    const crateBandMat = reg.getSolid("depotCrateBand", "#5c4632");

    for (const d of this.depots.slice(0, 3)) {
      // Static invisible Havok apron floor slab under each depot's dynamic props so cones & crates roll/tumble physically!
      if (this.havokEnabled) {
        try {
          const floorPad = MeshBuilder.CreateBox(`havokDepotFloor_${d.id}`, { width: 58, height: 0.4, depth: 76 }, this.scene);
          floorPad.position.set(d.zoneCenter.x, d.elevation - 0.17, d.zoneCenter.z);
          floorPad.rotation.y = d.yaw;
          floorPad.isVisible = false;
          floorPad.isPickable = false;
          new PhysicsAggregate(floorPad, PhysicsShapeType.BOX, { mass: 0, restitution: 0.12, friction: 0.72 }, this.scene);
        } catch {
          /* Havok floor fallback safe */
        }
      }

      // 3 Roadside Safety Cones along yard perimeter
      for (let i = 0; i < 3; i++) {
        const cx = d.zoneCenter.x + d.tangent.x * (16 + i * 3.5) + d.outward.x * (-7.5);
        const cz = d.zoneCenter.z + d.tangent.z * (16 + i * 3.5) + d.outward.z * (-7.5);
        const cy = d.elevation + 0.39; // center of 0.72m cone sitting on y = d.elevation + 0.03

        const body = MeshBuilder.CreateCylinder(`cBody_${d.id}_${i}`, { diameterTop: 0.14, diameterBottom: 0.44, height: 0.72, tessellation: 8 }, this.scene);
        body.material = orangeMat;
        bakeSolidColorToVertex(body, this.scene);

        const band = MeshBuilder.CreateCylinder(`cBand_${d.id}_${i}`, { diameterTop: 0.24, diameterBottom: 0.30, height: 0.14, tessellation: 8 }, this.scene);
        band.position.y = 0.08;
        band.material = whiteMat;
        bakeSolidColorToVertex(band, this.scene);

        const merged = Mesh.MergeMeshes([body, band], true, true, undefined, false, false)!;
        merged.name = `cone_${d.id}_${i}`;
        merged.useVertexColors = true;
        merged.position.set(cx, cy, cz);
        merged.isPickable = false;

        let agg: PhysicsAggregate | null = null;
        if (this.havokEnabled) {
          try {
            agg = new PhysicsAggregate(merged, PhysicsShapeType.CYLINDER, { mass: 4.5, restitution: 0.28, friction: 0.58 }, this.scene);
          } catch {
            agg = null;
          }
        }

        this.cones.push({
          id: `cone_${d.id}_${i}`,
          kind: "cone",
          node: merged,
          mesh: merged,
          x: cx,
          y: cy,
          z: cz,
          radius: 0.36,
          massKg: 4.5,
          knocked: false,
          fallDir: 0,
          fallAmt: 0,
          yaw: d.yaw,
          havokAgg: agg,
        });
      }

      // 2 Loose Wooden Depot Crates (Havok dynamic rigid bodies along side of yard — never blocking loading zone!)
      for (let ci = 0; ci < 2; ci++) {
        const kx = d.zoneCenter.x + d.tangent.x * (-21 - ci * 2.2) + d.outward.x * (-6.8);
        const kz = d.zoneCenter.z + d.tangent.z * (-21 - ci * 2.2) + d.outward.z * (-6.8);
        const ky = d.elevation + 0.50;

        const cBox = MeshBuilder.CreateBox(`crateCore_${d.id}_${ci}`, { width: 0.92, height: 0.92, depth: 0.92 }, this.scene);
        cBox.material = crateWoodMat;
        bakeSolidColorToVertex(cBox, this.scene);

        const strap = MeshBuilder.CreateBox(`crateStrap_${d.id}_${ci}`, { width: 0.96, height: 0.14, depth: 0.96 }, this.scene);
        strap.material = crateBandMat;
        bakeSolidColorToVertex(strap, this.scene);

        const crate = Mesh.MergeMeshes([cBox, strap], true, true, undefined, false, false)!;
        crate.name = `looseCrate_${d.id}_${ci}`;
        crate.useVertexColors = true;
        crate.position.set(kx, ky, kz);
        crate.rotation.y = d.yaw + ci * 0.25;
        crate.isPickable = false;

        let agg: PhysicsAggregate | null = null;
        if (this.havokEnabled) {
          try {
            agg = new PhysicsAggregate(crate, PhysicsShapeType.BOX, { mass: 26, restitution: 0.16, friction: 0.68 }, this.scene);
          } catch {
            agg = null;
          }
        }

        this.cones.push({
          id: `crate_${d.id}_${ci}`,
          kind: "crate",
          node: crate,
          mesh: crate,
          x: kx,
          y: ky,
          z: kz,
          radius: 0.62,
          massKg: 26,
          knocked: false,
          fallDir: 0,
          fallAmt: 0,
          yaw: d.yaw + ci * 0.25,
          havokAgg: agg,
        });
      }
    }
  }

  setShadowCasterCallback(cb: (casters: AbstractMesh[]) => void): void {
    this.shadowCallback = cb;
    this.emitShadowCasters(this.chunkStreamer.getActiveShadowCasters());
  }

  private emitShadowCasters(chunkCasters: AbstractMesh[]): void {
    if (!this.shadowCallback) return;
    this.shadowCallback([...chunkCasters, ...this.glbShadowMeshes]);
  }

  getStaticShadowCandidates(): AbstractMesh[] {
    return [...this.chunkStreamer.getActiveShadowCasters(), ...this.glbShadowMeshes];
  }

  /** Ensure chunks around `(x, z)` are built immediately (called on teleport/reset!). */
  ensureLoadedAround(x: number, z: number): void {
    this.hydratePoiFn?.();
    this.chunkStreamer.ensureOuterStructuresBuilt();
    this.chunkStreamer.ensureAroundImmediate(x, z);
    this.chunkStreamer.startBackgroundTierPump();
  }

  /** M13.2: Staggered post-boot background hydration strictly after frame 1 renders. */
  schedulePostBootStreaming(): void {
    if (typeof window === "undefined") return;
    window.setTimeout(() => this.chunkStreamer.startBackgroundTierPump(), 80);
    window.setTimeout(() => this.chunkStreamer.ensureOuterStructuresBuilt(), 260);
    window.setTimeout(() => this.hydratePoiFn?.(), 440);
  }

  /**
   * Load committed binary glTF 2.0 (.glb) assets via AssetManager:
   *  - `models/taiwan-freight-container.glb` placed at all 8 East Taiwan depots (stacked cargo yards!)
   *  - `models/taiwan-kilometre-post.glb` placed every ~150 m along all 4 highway corridors!
   */
  async loadGlbProps(assetManager: AssetManager): Promise<void> {
    // 1. Depot freight containers across ALL 8 depots (1 thin-instanced draw batch!)
    const containerTransforms: SpawnGlbTransform[] = [];
    const containerBlobMats: number[] = [];
    for (const d of this.depots) {
      const fx = d.tangent.x, fz = d.tangent.z;
      const ox = d.outward.x, oz = d.outward.z;
      const baseY = d.elevation + 0.03;
      for (const slot of getDepotContainerSlots(d.id)) {
        const cx = d.zoneCenter.x + fx * slot.f + ox * slot.o;
        const cz = d.zoneCenter.z + fz * slot.f + oz * slot.o;
        containerTransforms.push({ x: cx, y: baseY + slot.ly, z: cz, ry: d.yaw + slot.yawOff });
        if (slot.ly < 0.1) {
          const rot = Quaternion.RotationYawPitchRoll(d.yaw + slot.yawOff, 0, 0);
          const m = Matrix.Compose(new Vector3(3.8, 1, 7.2), rot, new Vector3(cx, baseY + 0.045, cz));
          for (let i = 0; i < 16; i++) containerBlobMats.push(m.m[i]);
        }
      }
    }

    const containerAsset = await assetManager.loadGlb("models/taiwan-freight-container.glb");
    if (containerTransforms.length > 0) {
      const spawnedContainers = assetManager.spawnMergedSolidGlbInstances(containerAsset, containerTransforms, {
        namePrefix: "glbFreightContainer",
        receiveShadows: true,
        freezeWorldMatrix: true,
      });
      for (const m of spawnedContainers.meshes) {
        m.alwaysSelectAsActiveMesh = true;
        this.glbPropMeshes.push(m);
        this.glbShadowMeshes.push(m);
      }
    }
    if (containerBlobMats.length > 0) {
      const blobMesh = MeshBuilder.CreateGround("contactShadow_freightContainers", { width: 1, height: 1 }, this.scene);
      blobMesh.material = getContactBlobMaterial(this.scene);
      blobMesh.thinInstanceSetBuffer("matrix", new Float32Array(containerBlobMats), 16, false);
      blobMesh.isPickable = false;
      blobMesh.receiveShadows = false;
      blobMesh.alwaysSelectAsActiveMesh = true;
      blobMesh.freezeWorldMatrix();
      this.glbPropMeshes.push(blobMesh);
    }

    // 2. Roadside Taiwan kilometre posts along all highways (skipping bridges, tunnels, junctions & depots)
    const kmTransforms: SpawnGlbTransform[] = [];
    for (const edge of this.graph.edges) {
      if (edge.style === "bridge" || edge.style === "tunnel") continue;
      for (let s = edge.trimStart + 90; s < edge.length - edge.trimEnd - 90; s += 150) {
        const samp = this.graph.sampleEdgeAtS(edge, s);
        const lat = edge.asphaltHalfWidth + 1.35;
        const px = samp.x + samp.rx * lat;
        const pz = samp.z + samp.rz * lat;
        if (this.terrainField.queryDepotOrServicePad(px, pz)) continue;
        kmTransforms.push({
          x: px,
          y: samp.y - 0.04,
          z: pz,
          ry: samp.yaw,
        });
      }
    }

    const kmAsset = await assetManager.loadGlb("models/taiwan-kilometre-post.glb");
    // Phase-6 budget pack: the km-post GLB has NO materials (vertex colours +
    // UVs only), so assign the shared vertex-colour material (preserving the
    // baked per-part colours) and merge into ONE thin-instanced mesh
    // (was 4 separate always-selected thin draws at every pose).
    {
      const proto = kmAsset.instantiateModelsToScene((n) => `glbKmPost_${n}`, false);
      const protoRoot = new TransformNode("glbKmPost_thinRoot", this.scene);
      for (const r of proto.rootNodes) r.parent = protoRoot;
      protoRoot.setEnabled(true);
      protoRoot.computeWorldMatrix(true);
      const vertexMat = getWorldSolidVertexMat(this.scene, false);
      const assignKmPart = (m: Mesh) => {
        if (m.isVerticesDataPresent(VertexBuffer.ColorKind)) {
          m.useVertexColors = true;
          m.material = vertexMat;
        } else {
          bakeHexToVertex(m, "#cccccc", this.scene);
        }
      };
      for (const r of proto.rootNodes) {
        for (const m of r.getChildMeshes(false)) assignKmPart(m as Mesh);
        if ((r as Mesh).getTotalVertices?.() > 0) assignKmPart(r as Mesh);
      }
      // Manual merge (mergeNodeChildrenByMaterial only sees DIRECT children
      // of protoRoot; GLB parts are grandchildren under __root__).
      const kmParts: Mesh[] = [];
      for (const r of proto.rootNodes) {
        if (r instanceof Mesh && r.getTotalVertices() > 0) kmParts.push(r);
        for (const m of r.getChildMeshes(false)) kmParts.push(m as Mesh);
      }
      for (const m of kmParts) { m.computeWorldMatrix(true); m.parent = null; }
      const kmMesh = kmParts.length > 0
        ? Mesh.MergeMeshes(kmParts, true, true, undefined, false, true)
        : null;
      if (kmMesh) {
        kmMesh.name = "glbKmPostMerged";
        kmMesh.material = vertexMat;
        kmMesh.useVertexColors = true;
        // WP20.5d-2: Weather/tone down bright pale-cream roadside km-post concrete so it sits naturally in mist/rain.
        const kc = kmMesh.getVerticesData(VertexBuffer.ColorKind);
        if (kc) {
          const kp = kmMesh.getVerticesData(VertexBuffer.PositionKind);
          const stride = kc.length / kmMesh.getTotalVertices();
          for (let i = 0; i < kmMesh.getTotalVertices(); i++) {
            const ly = kp ? kp[i * 3 + 1]! : 1.0;
            const grime = 0.78 + 0.22 * Math.max(0, Math.min(1, ly / 1.4));
            kc[i * stride] = kc[i * stride]! * 0.64 * grime;
            kc[i * stride + 1] = kc[i * stride + 1]! * 0.65 * grime;
            kc[i * stride + 2] = kc[i * stride + 2]! * 0.63 * grime;
          }
          kmMesh.setVerticesData(VertexBuffer.ColorKind, kc);
        }
      }
      for (const orphanMatName of ["KmPostConcrete", "KmPostWhiteEnamel", "KmPostHighwayBlueShield", "KmPostSafetyReflector"]) {
        const orphan = this.scene.getMaterialByName(orphanMatName);
        if (orphan && !this.scene.meshes.some((m) => m.material === orphan)) orphan.dispose(false, false);
      }
      if (kmMesh && kmTransforms.length > 0) {
        const buf = new Float32Array(kmTransforms.length * 16);
        kmTransforms.forEach((t, i) => {
          Matrix.Compose(
            new Vector3(1, 1, 1),
            Quaternion.FromEulerAngles(0, t.ry ?? 0, 0),
            new Vector3(t.x, t.y, t.z),
          ).copyToArray(buf, i * 16);
        });
        kmMesh.thinInstanceSetBuffer("matrix", buf, 16, true);
        assetManager.noteExternalInstances(kmTransforms.length);
        kmMesh.thinInstanceRefreshBoundingInfo(false);
        kmMesh.receiveShadows = true;
        kmMesh.isPickable = false;
        kmMesh.freezeWorldMatrix();
        this.glbPropMeshes.push(kmMesh);
        kmMesh.parent = null;
      } else if (!kmMesh) {
        for (const m of kmParts) m.dispose(false, false);
      }
      protoRoot.dispose(false, false);
    }

    // Phase 8: swap AI traffic masters to beveled GLBs + shared vehicle PBR atlas
    await this.trafficSystem.loadVehicleModels(assetManager);
    // Phase 8: load beveled police cruiser GLB at every checkpoint
    await this.poiSystem.loadPoliceCruiser(assetManager);
    // Phase 9: swap parked town/night-market scooters to the beveled ai-scooter GLB (vehicle atlas)
    await assetManager.loadGlb("assets/models/ai-scooter.glb").then((c) => this.chunkStreamer.installParkedScooterGlb(c)).catch(() => undefined);

    this.emitShadowCasters(this.chunkStreamer.getActiveShadowCasters());
  }

  // ---- IWorldMap Implementation -------------------------------------------

  getGroundHeight(x: number, z: number): number {
    return this.terrainField.getGroundHeight(x, z);
  }

  /** Rich RoadGraph nearest-road query (returns exact elevation, slope, bridge/tunnel flags). */
  queryRoadGraph(x: number, z: number): RoadGraphQuery | null {
    return this.graph.queryNearestRoad(x, z);
  }

  queryRoad(x: number, z: number, headingYaw: number, speedMps: number): RoadQueryResult {
    const q = this.graph.queryNearestRoad(x, z);
    if (!q) {
      return {
        x,
        z,
        headingYaw,
        lateralOffset: 0,
        speedLimitKmh: null,
        offroad: true,
        wrongWay: false,
      };
    }

    const onDepotPad = this.terrainField.queryDepotOrServicePad(x, z)?.onSurface ?? false;
    const onJunction = q.nearJunctionNode !== null;
    const pavedHalf = q.asphaltHalfWidth + q.edge.shoulderWidth + 0.6;
    const offroad = !onDepotPad && !onJunction && q.distance > pavedHalf;

    // Two-way highway right-hand driving check:
    // Determine whether driver is traveling roughly along edge (+1) or opposite (-1).
    // Only flag wrongWay if driving steadily on the WRONG (left) lane of the road for > 4 m/s!
    let wrongWay = false;
    if (!offroad && !onDepotPad && !onJunction && speedMps > 4.5) {
      const fwd = worldForwardFromYaw(headingYaw);
      const dotEdge = fwd.x * q.tangent.x + fwd.z * q.tangent.z;
      if (Math.abs(dotEdge) > 0.55) {
        const travelDir = dotEdge >= 0 ? 1 : -1;
        // Signed offset on driver's own right:
        // If travelDir === +1, edge right is -lateralOffset.
        // If travelDir === -1, driver's right is +lateralOffset.
        const driverRightOffset = travelDir === 1 ? -q.lateralOffset : q.lateralOffset;
        // Flag wrongWay only when clearly straddling well into the oncoming lane (left > 1.8 m past centerline)
        wrongWay = driverRightOffset < -1.9;
      }
    }

    return {
      x: q.point.x,
      z: q.point.z,
      headingYaw: q.yaw,
      lateralOffset: q.lateralOffset,
      speedLimitKmh: q.speedLimitKmh,
      offroad,
      wrongWay,
      roadEdgeId: q.edgeId,
    };
  }

  getDepots(): readonly DepotDef[] {
    return this.depots;
  }

  getServicePoints(): readonly ServicePointDef[] {
    return this.servicePoints;
  }

  getSpeedCameras(): readonly SpeedCameraDef[] {
    return this.speedCameras;
  }

  getMinimapGeometry(): MinimapGeometry {
    const polylineXZ: { x: number; z: number }[] = [];
    for (const e of this.graph.edges) {
      for (let i = 0; i < e.samples.length; i += 4) {
        polylineXZ.push({ x: e.samples[i].x, z: e.samples[i].z });
      }
    }
    return {
      polylineXZ,
      bounds: this.graph.bounds,
    };
  }

  // ---- Route Planning Helpers ---------------------------------------------

  findRouteBetweenDepots(
    fromDepotId: string,
    toDepotId: string,
    preference: RoutePreference = "fastest",
  ): RouteResult {
    const fromDep = this.map.depots.find((d) => d.id === fromDepotId);
    const toDep = this.map.depots.find((d) => d.id === toDepotId);
    if (!fromDep || !toDep) {
      return this.graph.findRoute("", "", preference);
    }
    return this.graph.findRouteToDepot(fromDep.roadPoint.x, fromDep.roadPoint.z, toDep, preference);
  }

  findRouteFromPosToDepot(
    x: number,
    z: number,
    toDepotId: string,
    preference: RoutePreference = "fastest",
  ): RouteResult {
    const toDep = this.map.depots.find((d) => d.id === toDepotId);
    if (!toDep) return this.graph.findRoute("", "", preference);
    return this.graph.findRouteToDepot(x, z, toDep, preference);
  }

  /** Phase 12 WP12.3: directed forward A* reroute (+25 km reverse-edge penalty). */
  findForwardRouteFromPosToDepot(
    x: number,
    z: number,
    toDepotId: string,
    preference: RoutePreference = "fastest",
    explicitDir?: 1 | -1,
    headingHint?: { x: number; z: number },
  ) {
    const toDep = this.map.depots.find((d) => d.id === toDepotId);
    if (!toDep) {
      return {
        route: this.graph.findRoute("", "", preference),
        forwardFound: false,
        fallbackUturn: false,
        currentEdgeId: "",
        currentDirection: explicitDir ?? 1,
        startNodeId: "",
        deadEndSpur: false,
        reversePenaltySec: 0,
        usedReverseEdge: false,
      };
    }
    return this.graph.findForwardRouteToDepot(x, z, toDep, preference, explicitDir, headingHint);
  }

  getRouteDistance(fromDepotId: string, toDepotId: string, preference: RoutePreference = "fastest"): number {
    const r = this.findRouteBetweenDepots(fromDepotId, toDepotId, preference);
    return r.found && r.totalLengthM > 10 ? r.totalLengthM : 1500;
  }

  /** Phase 7: town speed drops to 50 km/h inside any town zone. */
  townSpeedLimitAt(x: number, z: number): number | null {
    for (const t of this.map.towns) {
      const dx = x - t.x, dz = z - t.z;
      if (dx * dx + dz * dz <= t.radiusM * t.radiusM) return 50;
    }
    return null;
  }

  /** Effective speed limit at a position: 50 km/h inside town zones, else the road edge limit. */
  effectiveSpeedLimitAt(x: number, z: number, edgeLimit: number | null | undefined): number | null {
    const town = this.townSpeedLimitAt(x, z);
    if (town !== null) return Math.min(town, edgeLimit ?? town);
    return edgeLimit ?? null;
  }

  /** Return 0..1 proximity to the Pacific Ocean shoreline along 東海岸 台11線 (for ocean surf audio). */
  getCoastalProximity(x: number, z: number): number {
    const coastX = this.map.coastXAtZ(z);
    const distFromShore = Math.max(0, coastX - x);
    if (distFromShore > 260) return 0;
    return Math.max(0, Math.min(1, 1 - distFromShore / 260));
  }

  /**
   * Curated lightweight mesh list for Phase-3 3D RTT mirror cameras:
   * sky dome + Pacific ocean + nearby terrain/roads/depots/bridges + nearby AI traffic
   * (strictly omits foliage cards, distant mountain super-chunks & cockpit internals!).
   */
  getMirrorRenderList(x: number, z: number): AbstractMesh[] {
    const list: AbstractMesh[] = [];
    const sky = this.scene.getMeshByName("skyDome");
    if (sky && sky.isEnabled()) list.push(sky);
    if (this.ocean.mesh && this.ocean.mesh.isEnabled()) list.push(this.ocean.mesh);

    // Phase 9 draw-call budget: mirrors render a curated nearby subset (terrain, road ribbons,
    // guardrails/concrete, AI vehicle bodies, traffic masts) instead of every chunk structure,
    // sign, wire and warehouse — mirrors stay crisp while High Cab + 4 RTT drops below 300 draws.
    const chunkMeshes = this.chunkStreamer.getMirrorMeshesAround(x, z, 230);
    const distOf = (m: AbstractMesh): number => {
      try {
        m.computeWorldMatrix(true);
        const c = m.getBoundingInfo().boundingBox.centerWorld;
        return Math.hypot(c.x - x, c.z - z);
      } catch {
        return 9999;
      }
    };
    const terrain: AbstractMesh[] = [];
    const roadish: AbstractMesh[] = [];
    for (const m of chunkMeshes) {
      if (!m || m.isDisposed() || !m.isEnabled() || !m.isVisible) continue;
      if (/^terrainChunk_|^ringTerrain_|^distantTerrain_/.test(m.name)) terrain.push(m);
      else if (/roadMesh|roadShoulder|roadConcrete|guardrail/i.test(m.name)) roadish.push(m);
    }
    // Phase 16: include the shared DTM 3-tier terrain meshes (active near + far + 2 nearest mid)
    const tiers = this.chunkStreamer.getTerrainTierMeshes();
    const nearTier = tiers.find((m) => /^terrainChunk_/.test(m.name));
    const farTier = tiers.find((m) => /^distantTerrain_/.test(m.name));
    const midTiers = tiers.filter((m) => /^ringTerrain_/.test(m.name)).sort((a, b) => distOf(a) - distOf(b));
    if (nearTier) terrain.push(nearTier);
    if (farTier) terrain.push(farTier);
    for (const m of midTiers.slice(0, 2)) terrain.push(m);
    terrain.sort((a, b) => distOf(a) - distOf(b));
    roadish.sort((a, b) => distOf(a) - distOf(b));
    for (const m of terrain.slice(0, 4)) list.push(m);
    for (const m of roadish.slice(0, 10)) list.push(m);

    for (const m of this.trafficSystem.getMirrorMeshes()) {
      if (!m.isDisposed() && m.isEnabled() && m.isVisible && /^aiBody_/.test(m.name)) list.push(m);
    }
    for (const m of this.trafficLights.getMirrorMeshes()) {
      if (!m.isDisposed() && m.isEnabled() && m.isVisible) list.push(m);
    }
    return list;
  }

  /** Return a deterministic clean straight-road pose in the right-hand lane (for testing & resets). */
  getStraightHighwayPose(): { x: number; y: number; z: number; yaw: number; edgeId: string } {
    // Phase 7: e_ta9_yuli_chishang is now a real +8% Rift Valley climb; pick the dead-flat,
    // straight coastal highway stretch (e_ta11_changbin_chenggong: grade ~-0.5%, zero cameras/towns).
    const edge = this.graph.getEdge("e_ta11_changbin_chenggong") ?? this.graph.edges[0];
    const samp = this.graph.sampleEdgeAtS(edge, edge.length * 0.45);
    const r = worldRightFromYaw(samp.yaw);
    const laneOff = edge.laneWidth * 0.56;
    return {
      x: samp.x + r.x * laneOff,
      y: samp.y + 0.03,
      z: samp.z + r.z * laneOff,
      yaw: samp.yaw,
      edgeId: edge.id,
    };
  }

  /** Phase 7: propagate compressed game-clock hours to time-dependent POI systems. */
  setClockHours(hours: number): void {
    this.poiSystem.setClockHours(hours);
  }

  setActiveDepot(depotId: string | null): void {
    this.chunkStreamer.setActiveDepot(depotId);
  }

  /** Phase 10: sync owned-garage fascia signs, warm lighting & 1→3 bay markers in the 3D world. */
  setOwnedGarages(owned: readonly string[], slots: Readonly<Record<string, number>>, companyName: string): void {
    this.chunkStreamer.setOwnedGarages(owned, slots, companyName);
  }

  /** Phase 12 WP12.2/12.1 consolidated world telemetry for verification. */
  getPhase12Stats() {
    const chunk = this.chunkStreamer.getPhase12Stats();
    return {
      ...chunk,
      signalGeometry: this.trafficLights.getGeometrySpec(),
      garageLotDepots: this.chunkStreamer.getGarageLotDepots().sort(),
      garages: this.chunkStreamer.getGarageOverlayState(),
      trafficRider: this.trafficSystem.getRiderTelemetry(),
    };
  }

  /** Phase 13 WP13.1: night-active emissive meshes attached to RTT mirror passes. */
  getNightLightMeshes(): import("@babylonjs/core").AbstractMesh[] {
    const out: import("@babylonjs/core").AbstractMesh[] = [];
    const cs = (this.chunkStreamer as unknown as { getNightLightMeshes?: () => import("@babylonjs/core").AbstractMesh[] }).getNightLightMeshes?.() ?? [];
    const ts = (this.trafficSystem as unknown as { getNightLightMeshes?: () => import("@babylonjs/core").AbstractMesh[] }).getNightLightMeshes?.() ?? [];
    for (const m of [...cs, ...ts]) if (m && !m.isDisposed() && m.isEnabled()) out.push(m);
    return out;
  }

  /** Phase 13 consolidated telemetry (WP13.1/13.2/13.3). */
  /** Phase 14 consolidated telemetry (gate fixes, urban corridors, enclosed garage, crowd). */
  getPhase14Stats(): Record<string, unknown> {
    const chunk = (this.chunkStreamer as unknown as { getPhase14Stats?: () => Record<string, unknown> }).getPhase14Stats?.() ?? {};
    const poi = this.poiSystem.getState();
    return {
      ...chunk,
      poi: {
        nightMarketArcadeModules: poi.nightMarketArcadeModules,
        nightMarketArcadeLightboxes: poi.nightMarketArcadeLightboxes,
        nightMarketArcadeLanterns: poi.nightMarketArcadeLanterns,
        lowPolyHumanCount: poi.lowPolyHumanCount,
        lowPolyHumanTrianglesPerFigure: poi.lowPolyHumanTrianglesPerFigure,
        lowPolyHumanBoxCount: poi.lowPolyHumanBoxCount,
        lowPolyHumanPoseCount: poi.lowPolyHumanPoseCount,
        crowdTriangleCount: poi.crowdTriangleCount,
        crowdMaterialName: poi.crowdMaterialName,
        patronCount: poi.patronCount,
        nightMarketPatronCards: poi.nightMarketPatronCards,
        nightMarketVendorCards: poi.nightMarketVendorCards,
      },
    };
  }

  getPhase13Stats(mirrors?: Record<string, unknown>) {
    const chunk = this.chunkStreamer as unknown as { getPhase13Stats?: () => Record<string, unknown> };
    const base = chunk.getPhase13Stats?.() ?? {};
    return {
      ...base,
      mirrors: mirrors ?? {},
      wetSurfaces: getWetSurfaceTelemetry(this.scene),
      ocean: (this.ocean as unknown as { getStats?: () => Record<string, unknown> }).getStats?.() ?? {},
      nightLightMeshCount: this.getNightLightMeshes().length,
      tunnelSky: (() => {
        const a = this.lastAtmosphere;
        return {
          skyDayFactor: a ? +a.dayFactor.toFixed(3) : 0,
          tunnelFactor: a ? +(1 - a.dayFactor).toFixed(3) : 0,
          skyTintLuma: a ? +(a.skyTint.r * 0.299 + a.skyTint.g * 0.587 + a.skyTint.b * 0.114).toFixed(3) : 0,
          horizonLuma: a ? +(a.horizonColor.r * 0.299 + a.horizonColor.g * 0.587 + a.horizonColor.b * 0.114).toFixed(3) : 0,
          cliffDaylightLift: a ? +(0.07 + 0.22 * a.dayFactor).toFixed(3) : 0,
        };
      })(),
    };
  }

  /** Phase 16 WP16.1/WP16.2 real DTM + OSM coastline + prisms telemetry for verification. */
  getPortalAudit(): Record<string, unknown> {
    return this.chunkStreamer.getPortalAudit();
  }

  getPhase16Stats(): Record<string, unknown> {
    const chunk = this.chunkStreamer.getPhase16TerrainTierTelemetry();
    const oceanStats = (this.ocean as unknown as { getStats?: () => Record<string, unknown> }).getStats?.() ?? {};
    return {
      terrain: this.terrainField.getPhase16TerrainTelemetry(),
      tiers: chunk,
      prisms: this.chunkStreamer.getPhase16PrismMeshTelemetry(),
      roadReseat: this.map.reseatTelemetry ?? null,
      ocean: {
        ...oceanStats,
        seaPlaneY: this.ocean.mesh?.position?.y ?? 0,
        seaLevelY: 0,
      },
      coastXAtZSample: {
        z0: +this.map.coastXAtZ(0).toFixed(2),
        z2000: +this.map.coastXAtZ(2000).toFixed(2),
        zMinus2000: +this.map.coastXAtZ(-2000).toFixed(2),
      },
    };
  }

  setActiveDockingBay(bay: DockingBayPose | null, colorHex = "#ffb32c", aligned = false): void {
    this.chunkStreamer.setActiveDockingBay(bay, colorHex, aligned);
  }

  getActiveBayTriggerState() {
    return this.chunkStreamer.getActiveBayTriggerState();
  }

  reseedTrafficAround(x: number, z: number): void {
    this.trafficSystem.reseedAround(x, z);
  }

  clearTrafficSpawnBubble(x: number, z: number, yaw: number): void {
    this.trafficSystem.clearSpawnBubble(x, z, yaw);
  }

  /**
   * Collect all local oriented bounding boxes (OBBs) near `(x, z)` for Phase-2 SAT collision:
   *  - Depot warehouses
   *  - Coastal / mountain-pass W-beam guardrails (respecting depot/fuel/junction gaps!)
   *  - Bridge railings (`東河橋`, `秀姑巒溪橋`)
   *  - Tunnel interior walls (`玉長隧道`)
   *  - Nearby moving two-way AI traffic vehicles (with live world velocity!)
   */
  getNearbyObstacles(x: number, z: number): Obb2D[] {
    const out: Obb2D[] = [];

    // 1) Depot warehouse OBBs
    for (const wh of this.warehouseObbs) {
      const dx = wh.cx - x;
      const dz = wh.cz - z;
      if (dx * dx + dz * dz < 88 * 88) {
        out.push(wh);
      }
    }

    // 2) Active AI traffic vehicle OBBs (per-class widths: sedans, blue trucks, coaches, dump trucks, scooters)
    for (const v of this.trafficSystem.vehicles) {
      const dx = v.pos.x - x;
      const dz = v.pos.z - z;
      if (dx * dx + dz * dz < 75 * 75) {
        const fwd = worldForwardFromYaw(v.yaw);
        out.push({
          cx: v.pos.x,
          cz: v.pos.z,
          halfW: v.vehicleClass === "scooter" ? 0.34 : Math.max(0.5, v.width * 0.5),
          halfL: v.len * 0.5,
          yaw: v.yaw,
          kind: "traffic",
          label: v.vehicleClass === "scooter" ? "機車" : "AI 車輛",
          vx: fwd.x * v.speed,
          vz: fwd.z * v.speed,
        });
      }
    }

    // 3) Local road barrier OBBs (guardrails, bridge railings, tunnel walls) matched 1:1 with roadMeshBuilder
    const rq = this.graph.queryNearestRoad(x, z, 28);
    if (rq && rq.distance < 24) {
      const edge = rq.edge;
      let sides: (1 | -1)[] = [];
      let barrierLat = 0;
      let kind: Obb2D["kind"] = "guardrail";
      let halfW = 0.45;
      let checkGaps = false;

      if (edge.style === "tunnel") {
        sides = [1, -1];
        barrierLat = 5.4 + 0.50; // matches innerHW = 5.4 in buildTunnelBundle
        kind = "tunnel_wall";
        halfW = 0.50;
      } else if (edge.style === "bridge") {
        sides = [1, -1];
        barrierLat = edge.asphaltHalfWidth + 0.85; // matches concrete bridge curb + steel rail
        kind = "bridge_rail";
        halfW = 0.50;
      } else if (edge.style === "coastal") {
        sides = [1]; // Pacific cliff side (+1 edge left southbound)
        barrierLat = edge.asphaltHalfWidth + 0.65 + 0.45;
        kind = "guardrail";
        checkGaps = true;
      } else if (edge.style === "mountain_pass") {
        sides = [1, -1];
        barrierLat = edge.asphaltHalfWidth + 0.65 + 0.45;
        kind = "guardrail";
        checkGaps = true;
      }

      if (sides.length > 0) {
        // Generate 3 overlapping tangent segments spanning [s - 18, s + 18] so curves seal seamlessly
        for (const ds of [-12, 0, 12]) {
          const sPos = rq.s + ds;
          if (sPos < 2 || sPos > edge.length - 2) continue;
          const samp = this.graph.sampleEdgeAtS(edge, sPos);
          for (const side of sides) {
            if (checkGaps && isGuardrailGapped(this.map, edge, sPos, side)) continue;
            const nx = side === 1 ? samp.lx : samp.rx;
            const nz = side === 1 ? samp.lz : samp.rz;
            out.push({
              cx: samp.x + nx * barrierLat,
              cz: samp.z + nz * barrierLat,
              halfW,
              halfL: 8.0,
              yaw: samp.yaw,
              kind,
              label: kind === "tunnel_wall" ? "隧道壁" : kind === "bridge_rail" ? "橋梁護欄" : "道路護欄",
            });
          }
        }
      }
    }

    return out;
  }

  /** Return nearby dynamic physical props (safety cones & loose crates) for tractor/trailer OBB contact. */
  getDynamicPropColliders(x: number, z: number): DynamicPropCollider[] {
    const out: DynamicPropCollider[] = [];
    for (const c of this.cones) {
      // Sync live Havok world position so knocked props can be pushed again accurately
      if (c.havokAgg && c.mesh) {
        c.x = c.mesh.position.x;
        c.z = c.mesh.position.z;
      }
      const dx = c.x - x;
      const dz = c.z - z;
      if (dx * dx + dz * dz < 42 * 42) {
        out.push({
          id: c.id,
          x: c.x,
          z: c.z,
          radius: c.radius,
          active: !c.knocked || Boolean(c.havokAgg),
        });
      }
    }
    return out;
  }

  /** Apply real Havok dynamic impulse (or smooth animation fallback) when truck OBB strikes a cone/crate. */
  applyPropHit(hit: PropHitEvent): void {
    const prop = this.cones.find((c) => c.id === hit.id);
    if (!prop) return;
    prop.knocked = true;
    prop.fallDir = Math.atan2(hit.impulseX, hit.impulseZ);

    if (prop.havokAgg?.body) {
      try {
        const scale = prop.kind === "cone" ? prop.massKg * 0.72 : prop.massKg * 0.55;
        const imp = new Vector3(
          hit.impulseX * scale,
          prop.massKg * (prop.kind === "cone" ? 2.4 : 1.15),
          hit.impulseZ * scale,
        );
        const pt = new Vector3(hit.contactX, prop.y + 0.15, hit.contactZ);
        prop.havokAgg.body.applyImpulse(imp, pt);
      } catch {
        /* ignore transient Havok wake errors */
      }
    }
  }

  knockCone(cone: ConeProp, fromX: number, fromZ: number): void {
    if (cone.knocked) return;
    cone.knocked = true;
    cone.fallDir = Math.atan2(cone.x - fromX, cone.z - fromZ);
    if (cone.havokAgg?.body) {
      try {
        const dx = cone.x - fromX;
        const dz = cone.z - fromZ;
        const len = Math.hypot(dx, dz) || 1;
        cone.havokAgg.body.applyImpulse(
          new Vector3((dx / len) * cone.massKg * 4.5, cone.massKg * 2.2, (dz / len) * cone.massKg * 4.5),
          cone.mesh.position,
        );
      } catch {
        /* ignore */
      }
    }
  }

  private lastAtmosphere?: SkyAtmosphereState;

  setAtmosphereAndWeather(atmo: SkyAtmosphereState, rainIntensity: number, wetness?: number): void {
    this.lastAtmosphere = atmo;
    const night01 = Math.max(0, Math.min(1, 1 - atmo.dayFactor * 1.25));
    this.chunkStreamer.setNightFactor(night01);
    this.trafficSystem.setNightFactor(night01);
    SignAtlas.forScene(this.scene).setNightGlow(Math.max(night01, rainIntensity * 0.55));
    setSurfaceWetness(this.scene, wetness ?? rainIntensity);
  }

  getFoliageStats() {
    return this.chunkStreamer.getStats().foliage;
  }

  update(
    dt: number,
    vehicleXOrPos: number | Vector3,
    vehicleZOrSpeed: number,
    vehicleSpeedOrYaw: number,
    vehicleYawOrCam?: number,
    cameraPos?: Vector3,
    playerInfo?: PlayerObstacleInfo,
  ): void {
    // Support both IWorldMap signature (dt, x, z, speed, yaw) and Vector3 convenience
    let vx: number, vz: number, vYaw: number, vSpeed: number;
    if (typeof vehicleXOrPos === "number") {
      vx = vehicleXOrPos;
      vz = vehicleZOrSpeed;
      vSpeed = vehicleSpeedOrYaw;
      vYaw = vehicleYawOrCam ?? 0;
    } else {
      vx = vehicleXOrPos.x;
      vz = vehicleXOrPos.z;
      vSpeed = vehicleZOrSpeed;
      vYaw = vehicleSpeedOrYaw;
    }

    this.time += dt;
    this.chunkStreamer.updateStreaming(vx, vz, false);
    this.chunkStreamer.animateZones(this.time, vx, vz);

    const cam = cameraPos ?? this.scene.activeCamera?.position ?? new Vector3(vx, 20, vz);
    this.ocean.update(this.time, cam, this.lastAtmosphere);
    this.trafficLights.update(dt);
    this.trafficSystem.update(dt, vx, vz, vYaw, playerInfo ?? { x: vx, z: vz, yaw: vYaw, speedMps: vSpeed });

    // Fallback animation for knocked safety cones/crates ONLY when Havok dynamic body is absent
    for (const c of this.cones) {
      // Phase 7: distance-cull loose physics props owned by far-away depots (frees draws at every pose)
      const nearProp = Math.hypot(c.x - vx, c.z - vz) < 320;
      if (c.node.isEnabled() !== nearProp) c.node.setEnabled(nearProp);
      if (!c.havokAgg && c.knocked && c.fallAmt < 1) {
        c.fallAmt = Math.min(1, c.fallAmt + dt * 4.5);
        c.node.rotation.y = c.fallDir;
        c.node.rotation.x = c.fallAmt * (Math.PI * 0.47);
      }
    }
  }
}
