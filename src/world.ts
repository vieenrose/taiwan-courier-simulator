import {
  Scene,
  Vector3,
  MeshBuilder,
  TransformNode,
  Mesh,
  AbstractMesh,
} from "@babylonjs/core";
import { wrapAngle, worldForwardFromYaw, worldRightFromYaw } from "./engine/coords";
import type { AssetManager, SpawnGlbTransform } from "./engine/assetManager";
import { MaterialRegistry } from "./engine/materialRegistry";
import { bakeSolidColorToVertex } from "./engine/meshOptimizer";
import type { IWorldMap, MinimapGeometry, RoadQueryResult } from "./systems/interfaces";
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
import { TerrainField } from "./world/terrainField";
import { buildOceanSystem, type OceanSystem } from "./world/oceanSystem";
import { ChunkStreamer } from "./world/chunkStreamer";
import { TrafficSystem, type GraphTrafficVehicle } from "./world/trafficSystem";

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
  kind: "depot" | "fuel";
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
  node: TransformNode;
  x: number;
  y: number;
  z: number;
  knocked: boolean;
  fallDir: number;
  fallAmt: number;
  yaw: number;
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
  readonly trafficSystem: TrafficSystem;

  readonly totalLength: number;
  readonly depots: DepotDef[] = [];
  readonly servicePoints: ServicePointDef[] = [];
  readonly speedCameras: SpeedCameraDef[] = [];
  readonly colliders: Collider[] = [];
  readonly cones: ConeProp[] = [];
  readonly glbPropMeshes: Mesh[] = [];

  time = 0;
  private shadowCallback: ((casters: AbstractMesh[]) => void) | null = null;
  private glbShadowMeshes: AbstractMesh[] = [];

  constructor(scene: Scene, havokEnabled: boolean) {
    this.scene = scene;
    this.havokEnabled = havokEnabled;
    this.map = getEastTaiwanMap();
    this.graph = this.map.graph;
    this.totalLength = this.graph.totalLengthM;
    this.terrainField = new TerrainField(this.map);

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

      // Warehouse building collider positioned along +outward behind loading bay
      this.colliders.push({
        x: d.zoneCenter.x + d.outward.x * 13.5 + d.tangent.x * 2,
        z: d.zoneCenter.z + d.outward.z * 13.5 + d.tangent.z * 2,
        r: 7.4,
        label: `${d.nameZh}倉庫`,
      });
    }

    // 4 Roadside Fuel Stations (includes 'fuel-roadside' along 台11線!)
    for (const fs of this.map.fuelStations) {
      this.servicePoints.push({
        id: fs.id,
        labelZh: fs.labelZh,
        kind: "fuel",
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
    this.ocean = buildOceanSystem(scene, this.terrainField);

    // 360 m Spatial Chunk Streamer + Distant Mountain Super-Chunks + Hero Bridges/Tunnel
    this.chunkStreamer = new ChunkStreamer(scene, this.map, this.terrainField, {
      onShadowCastersChanged: (casters) => this.emitShadowCasters(casters),
    });

    // Spawn initial chunks synchronously around Hualien Port depot so boot frame is 100% populated
    const spawn = this.depots[0];
    this.chunkStreamer.ensureAroundImmediate(spawn.zoneCenter.x, spawn.zoneCenter.z);

    // Two-way right-hand AI traffic bubble around spawn
    this.trafficSystem = new TrafficSystem(scene, this.graph, spawn.zoneCenter.x, spawn.zoneCenter.z);

    // Safety cones at Hualien Port depot perimeter
    this.buildDepotSafetyCones();
  }

  get traffic(): readonly GraphTrafficVehicle[] {
    return this.trafficSystem.vehicles;
  }

  private buildDepotSafetyCones(): void {
    const reg = MaterialRegistry.forScene(this.scene);
    const orangeMat = reg.getSolid("coneOrange", "#eb5a1e");
    const whiteMat = reg.getSolid("coneWhite", "#f0f2f4");

    for (const d of this.depots.slice(0, 3)) {
      for (let i = 0; i < 3; i++) {
        const cx = d.zoneCenter.x + d.tangent.x * (16 + i * 3.5) + d.outward.x * (-7.5);
        const cz = d.zoneCenter.z + d.tangent.z * (16 + i * 3.5) + d.outward.z * (-7.5);
        const cy = d.elevation + 0.03;
        const root = new TransformNode(`cone_${d.id}_${i}`, this.scene);
        root.position.set(cx, cy, cz);

        const body = MeshBuilder.CreateCylinder("cBody", { diameterTop: 0.14, diameterBottom: 0.44, height: 0.72, tessellation: 8 }, this.scene);
        body.position.y = 0.36;
        body.material = orangeMat;
        bakeSolidColorToVertex(body, this.scene);
        body.parent = root;

        const band = MeshBuilder.CreateCylinder("cBand", { diameterTop: 0.24, diameterBottom: 0.30, height: 0.14, tessellation: 8 }, this.scene);
        band.position.y = 0.44;
        band.material = whiteMat;
        bakeSolidColorToVertex(band, this.scene);
        band.parent = root;

        this.cones.push({
          node: root,
          x: cx,
          y: cy,
          z: cz,
          knocked: false,
          fallDir: 0,
          fallAmt: 0,
          yaw: d.yaw,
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
    this.chunkStreamer.ensureAroundImmediate(x, z);
  }

  /**
   * Load committed binary glTF 2.0 (.glb) assets via AssetManager:
   *  - `models/taiwan-freight-container.glb` placed at all 8 East Taiwan depots (stacked cargo yards!)
   *  - `models/taiwan-kilometre-post.glb` placed every ~240 m along all 4 highway corridors!
   */
  async loadGlbProps(assetManager: AssetManager): Promise<void> {
    // 1. Depot freight containers across ALL 8 depots (1 thin-instanced draw batch!)
    const containerTransforms: SpawnGlbTransform[] = [];
    for (const d of this.depots) {
      const fx = d.tangent.x, fz = d.tangent.z;
      const ox = d.outward.x, oz = d.outward.z;
      const baseY = d.elevation + 0.03;
      const place = (lf: number, lo: number, ly: number, dyaw = 0) => {
        containerTransforms.push({
          x: d.zoneCenter.x + fx * lf + ox * lo,
          y: baseY + ly,
          z: d.zoneCenter.z + fz * lf + oz * lo,
          ry: d.yaw + dyaw,
        });
      };
      // Ground pair + 2nd-tier stacked freight container neatly inside each depot yard
      place(-16, 13.5, 0, 0);
      place(-16, 16.5, 0, 0.04);
      place(-16, 13.5, 2.6, 0.02);
      place(19, 13.5, 0, Math.PI * 0.5);
    }

    const containerAsset = await assetManager.loadGlb("models/taiwan-freight-container.glb");
    const spawnedContainers = assetManager.spawnGlbInstances(containerAsset, containerTransforms, {
      namePrefix: "glbFreightContainer",
      mode: "thin",
      receiveShadows: true,
      freezeWorldMatrix: true,
    });
    for (const m of spawnedContainers.meshes) {
      m.alwaysSelectAsActiveMesh = true;
      this.glbPropMeshes.push(m);
      this.glbShadowMeshes.push(m);
    }

    // 2. Roadside Taiwan kilometre posts along all highways (skipping bridges, tunnels, junctions & depots)
    const kmTransforms: SpawnGlbTransform[] = [];
    for (const edge of this.graph.edges) {
      if (edge.style === "bridge" || edge.style === "tunnel") continue;
      for (let s = edge.trimStart + 120; s < edge.length - edge.trimEnd - 120; s += 240) {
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
    const spawnedKm = assetManager.spawnGlbInstances(kmAsset, kmTransforms, {
      namePrefix: "glbKmPost",
      mode: "thin",
      receiveShadows: true,
      freezeWorldMatrix: true,
    });
    for (const m of spawnedKm.meshes) {
      m.alwaysSelectAsActiveMesh = true;
      this.glbPropMeshes.push(m);
    }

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

  getRouteDistance(fromDepotId: string, toDepotId: string, preference: RoutePreference = "fastest"): number {
    const r = this.findRouteBetweenDepots(fromDepotId, toDepotId, preference);
    return r.found && r.totalLengthM > 10 ? r.totalLengthM : 1500;
  }

  /** Return a deterministic clean straight-road pose in the right-hand lane (for testing & resets). */
  getStraightHighwayPose(): { x: number; y: number; z: number; yaw: number; edgeId: string } {
    const edge = this.graph.getEdge("e_ta9_yuli_chishang") ?? this.graph.edges[0];
    const samp = this.graph.sampleEdgeAtS(edge, edge.length * 0.42);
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

  setActiveDepot(depotId: string | null): void {
    this.chunkStreamer.setActiveDepot(depotId);
  }

  knockCone(cone: ConeProp, fromX: number, fromZ: number): void {
    if (cone.knocked) return;
    cone.knocked = true;
    cone.fallDir = Math.atan2(cone.x - fromX, cone.z - fromZ);
  }

  update(
    dt: number,
    vehicleXOrPos: number | Vector3,
    vehicleZOrSpeed: number,
    vehicleSpeedOrYaw: number,
    vehicleYawOrCam?: number,
    cameraPos?: Vector3,
  ): void {
    // Support both IWorldMap signature (dt, x, z, speed, yaw) and Vector3 convenience
    let vx: number, vz: number, vYaw: number;
    if (typeof vehicleXOrPos === "number") {
      vx = vehicleXOrPos;
      vz = vehicleZOrSpeed;
      vYaw = vehicleYawOrCam ?? 0;
    } else {
      vx = vehicleXOrPos.x;
      vz = vehicleXOrPos.z;
      vYaw = vehicleSpeedOrYaw;
    }

    this.time += dt;
    this.chunkStreamer.updateStreaming(vx, vz, false);
    this.chunkStreamer.animateZones(this.time);

    const cam = cameraPos ?? this.scene.activeCamera?.position ?? new Vector3(vx, 20, vz);
    this.ocean.update(this.time, cam);
    this.trafficSystem.update(dt, vx, vz, vYaw);

    // Animate knocked safety cones
    for (const c of this.cones) {
      if (c.knocked && c.fallAmt < 1) {
        c.fallAmt = Math.min(1, c.fallAmt + dt * 4.5);
        c.node.rotation.y = c.fallDir;
        c.node.rotation.x = c.fallAmt * (Math.PI * 0.47);
      }
    }
  }
}
