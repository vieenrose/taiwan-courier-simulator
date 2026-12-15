import {
  Scene,
  TransformNode,
  MeshBuilder,
  Mesh,
  Vector3,
} from "@babylonjs/core";
import { IS_LOW } from "../quality";
import { MaterialRegistry } from "../engine/materialRegistry";
import { mergeNodeChildrenByMaterial } from "../engine/meshOptimizer";
import { clamp, wrapAngle, worldRightFromYaw } from "../engine/coords";
import type { RoadGraph, RoadEdge } from "./roadGraph";

export interface GraphTrafficVehicle {
  readonly node: TransformNode;
  edge: RoadEdge;
  /** +1 = fromNode -> toNode, -1 = toNode -> fromNode */
  direction: 1 | -1;
  /** Arc length along `edge` in metres. */
  s: number;
  speed: number;
  cruise: number;
  readonly len: number;
  readonly pos: Vector3;
  yaw: number;
  pitch: number;
}

const COLORS = ["#d93829", "#2466a8", "#e8ebee", "#343b42", "#d9a226", "#2c7a52", "#8a929a"];

/**
 * Graph-aware Two-Way Right-Hand AI Traffic System.
 *
 * Fixes the legacy wrong-way single-direction loop bug:
 *  - Spawns a pooled bubble of ~12 lightweight merged Taiwanese vehicles around the player
 *  - Drives in BOTH directions (+1 & -1) on RoadGraph edges
 *  - ALWAYS offsets each vehicle into its OWN right-hand driving lane (+laneOffset along travel right)
 *  - Conforms smoothly to 3D road elevation & pitch (climbing passes, crossing bridges, entering 玉長隧道!)
 */
export class TrafficSystem {
  readonly scene: Scene;
  readonly graph: RoadGraph;
  readonly vehicles: GraphTrafficVehicle[] = [];
  private rngState = 135792468;

  constructor(scene: Scene, graph: RoadGraph, initialX: number, initialZ: number) {
    this.scene = scene;
    this.graph = graph;
    const count = IS_LOW ? 8 : 12;
    for (let i = 0; i < count; i++) {
      const v = this.createVehicle(i);
      this.vehicles.push(v);
    }
    this.seedAround(initialX, initialZ);
  }

  private rand(): number {
    this.rngState = (Math.imul(this.rngState, 1664525) + 1013904223) | 0;
    return (this.rngState >>> 0) / 4294967296;
  }

  private createVehicle(i: number): GraphTrafficVehicle {
    const scene = this.scene;
    const reg = MaterialRegistry.forScene(scene);
    const root = new TransformNode(`aiCar_${i}`, scene);
    const isTruck = i % 3 === 0;
    const bodyHex = isTruck ? "#eff2f4" : COLORS[i % COLORS.length];
    const bodyMat = reg.getSolid(`aiBody_${i}`, bodyHex);
    const darkMat = reg.getSolid("aiDark", "#25292e");
    const glassMat = reg.getSolid("aiGlass", "#557188");
    const headMat = reg.getSolid("aiHead", "#fff6d8", { emissive: "#ffe49c" });
    const tailMat = reg.getSolid("aiTail", "#d42b22", { emissive: "#8a1610" });

    const len = isTruck ? 6.2 : 4.5;
    if (isTruck) {
      // Classic Taiwan small blue/white cab-over box truck (發財車 / 貨車)
      const cab = MeshBuilder.CreateBox("cab", { width: 2.05, height: 1.95, depth: 1.75 }, scene);
      cab.position.set(0, 1.38, 1.95);
      cab.material = reg.getSolid("aiTaiwanBlueTruck", "#2a69b0");
      cab.parent = root;

      const box = MeshBuilder.CreateBox("cargo", { width: 2.15, height: 2.25, depth: 3.9 }, scene);
      box.position.set(0, 1.65, -0.95);
      box.material = bodyMat;
      box.parent = root;

      const ws = MeshBuilder.CreateBox("ws", { width: 1.85, height: 0.85, depth: 0.08 }, scene);
      ws.position.set(0, 1.78, 2.83);
      ws.material = glassMat;
      ws.parent = root;
    } else {
      const lower = MeshBuilder.CreateBox("low", { width: 1.88, height: 0.78, depth: 4.4 }, scene);
      lower.position.set(0, 0.72, 0);
      lower.material = bodyMat;
      lower.parent = root;

      const cabin = MeshBuilder.CreateBox("cabin", { width: 1.66, height: 0.68, depth: 2.25 }, scene);
      cabin.position.set(0, 1.38, -0.18);
      cabin.material = glassMat;
      cabin.parent = root;
    }

    // Wheels
    for (const sx of [-0.92, 0.92]) {
      for (const sz of [-len * 0.3, len * 0.3]) {
        const w = MeshBuilder.CreateCylinder("w", { diameter: 0.72, height: 0.24, tessellation: 8 }, scene);
        w.rotation.z = Math.PI * 0.5;
        w.position.set(sx, 0.36, sz);
        w.material = darkMat;
        w.parent = root;
      }
    }

    // Headlights & taillights
    for (const sx of [-0.66, 0.66]) {
      const hl = MeshBuilder.CreateBox("hl", { width: 0.32, height: 0.2, depth: 0.08 }, scene);
      hl.position.set(sx, 0.78, len * 0.5 + 0.02);
      hl.material = headMat;
      hl.parent = root;

      const tl = MeshBuilder.CreateBox("tl", { width: 0.32, height: 0.2, depth: 0.08 }, scene);
      tl.position.set(sx, 0.78, -len * 0.5 - 0.02);
      tl.material = tailMat;
      tl.parent = root;
    }

    // Merge all parts of this AI vehicle by material with vertex-color baking (~1-2 draw calls per car!)
    mergeNodeChildrenByMaterial(root, `aiVeh_${i}`, { bakeSolidVertexColors: true });

    const edge = this.graph.edges[i % this.graph.edges.length];
    return {
      node: root,
      edge,
      direction: i % 2 === 0 ? 1 : -1,
      s: edge.length * 0.5,
      speed: 13,
      cruise: isTruck ? 12.5 : 15.5,
      len,
      pos: new Vector3(),
      yaw: 0,
      pitch: 0,
    };
  }

  private pickNearbyEdge(px: number, pz: number): { edge: RoadEdge; s: number } {
    const candidates: { edge: RoadEdge; dist: number }[] = [];
    for (const e of this.graph.edges) {
      const cx = (e.aabb.minX + e.aabb.maxX) * 0.5;
      const cz = (e.aabb.minZ + e.aabb.maxZ) * 0.5;
      const d = Math.hypot(cx - px, cz - pz);
      if (d < 1400) candidates.push({ edge: e, dist: d });
    }
    const pool = candidates.length > 0 ? candidates.map((c) => c.edge) : this.graph.edges;
    const edge = pool[Math.floor(this.rand() * pool.length)];
    // Avoid spawning right on top of the player (<85 m)
    for (let attempt = 0; attempt < 8; attempt++) {
      const s = 40 + this.rand() * Math.max(20, edge.length - 80);
      const samp = this.graph.sampleEdgeAtS(edge, s);
      const d = Math.hypot(samp.x - px, samp.z - pz);
      if (d > 95 && d < 780) return { edge, s };
    }
    return { edge, s: edge.length * (0.2 + this.rand() * 0.6) };
  }

  private seedAround(px: number, pz: number): void {
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      const pick = this.pickNearbyEdge(px, pz);
      v.edge = pick.edge;
      v.s = pick.s;
      v.direction = i % 2 === 0 ? 1 : -1;
      v.speed = v.cruise * 0.85;
      this.syncVehiclePose(v);
    }
  }

  private syncVehiclePose(v: GraphTrafficVehicle): void {
    const samp = this.graph.sampleEdgeAtS(v.edge, v.s);
    const travelYaw = v.direction === 1 ? samp.yaw : wrapAngle(samp.yaw + Math.PI);
    const travelRight = worldRightFromYaw(travelYaw);
    // Strict Taiwan right-hand lane center (+laneWidth * 0.56 along travel right normal!)
    const laneOff = v.edge.laneWidth * 0.56;
    const wx = samp.x + travelRight.x * laneOff;
    const wy = samp.y + 0.03;
    const wz = samp.z + travelRight.z * laneOff;
    // Babylon LH pitch: positive pitch angle along travel direction pitches nose UP -> rotation.x = -pitch
    const travelPitch = v.direction === 1 ? samp.pitch : -samp.pitch;

    v.pos.set(wx, wy, wz);
    v.yaw = travelYaw;
    v.pitch = travelPitch;
    v.node.position.copyFrom(v.pos);
    v.node.rotation.set(-travelPitch, travelYaw, 0);
  }

  private transitionAtNode(v: GraphTrafficVehicle, arrivedNodeId: string): void {
    const outgoing = this.graph.getConnectedEdges(arrivedNodeId).filter((a) => a.edge.id !== v.edge.id);
    if (outgoing.length === 0) {
      // Dead end (none in East Taiwan loop, safe fallback: reverse cleanly)
      v.direction = v.direction === 1 ? -1 : 1;
      v.s = clamp(v.s, 5, v.edge.length - 5);
      return;
    }
    // Prefer staying on same routeCode when available, otherwise branch smoothly
    const sameRoute = outgoing.find((a) => a.edge.routeCode === v.edge.routeCode);
    const chosen = sameRoute && this.rand() < 0.72
      ? sameRoute
      : outgoing[Math.floor(this.rand() * outgoing.length)];
    v.edge = chosen.edge;
    v.direction = chosen.direction;
    v.s = chosen.direction === 1 ? 2 : chosen.edge.length - 2;
  }

  update(dt: number, playerX: number, playerZ: number, playerYaw: number): void {
    if (dt <= 0) return;

    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];

      // Recycle vehicles that drift > 920 m away from the player bubble
      const distPlayer = Math.hypot(v.pos.x - playerX, v.pos.z - playerZ);
      if (distPlayer > 920) {
        const pick = this.pickNearbyEdge(playerX, playerZ);
        v.edge = pick.edge;
        v.s = pick.s;
        v.direction = this.rand() > 0.5 ? 1 : -1;
        v.speed = v.cruise * 0.85;
        this.syncVehiclePose(v);
        continue;
      }

      // Compute safe target speed respecting edge speed limit & forward headway
      const edgeMaxMps = Math.min(v.cruise, (v.edge.speedLimitKmh - 4) / 3.6);
      let targetSpeed = edgeMaxMps;

      // Check player truck directly ahead in the same lane
      const toPx = playerX - v.pos.x;
      const toPz = playerZ - v.pos.z;
      const fwdX = Math.sin(v.yaw), fwdZ = Math.cos(v.yaw);
      const aheadDist = toPx * fwdX + toPz * fwdZ;
      const latDist = Math.abs(toPx * Math.cos(v.yaw) - toPz * Math.sin(v.yaw));
      const sameHeading = Math.cos(wrapAngle(playerYaw - v.yaw)) > 0.45;
      if (aheadDist > 0 && aheadDist < 34 && latDist < 3.4 && sameHeading) {
        targetSpeed = aheadDist < 16 ? 0 : edgeMaxMps * ((aheadDist - 16) / 18);
      }

      // Check other AI cars ahead on the same edge & direction
      for (let j = 0; j < this.vehicles.length; j++) {
        if (i === j) continue;
        const o = this.vehicles[j];
        if (o.edge.id !== v.edge.id || o.direction !== v.direction) continue;
        const ds = (o.s - v.s) * v.direction;
        if (ds > 0 && ds < 26) {
          targetSpeed = Math.min(targetSpeed, ds < 12 ? 0 : o.speed * 0.9);
        }
      }

      const accel = targetSpeed > v.speed ? 3.5 : 7.5;
      v.speed += clamp(targetSpeed - v.speed, -accel * dt, accel * dt);
      v.s += v.speed * v.direction * dt;

      if (v.direction === 1 && v.s >= v.edge.length) {
        this.transitionAtNode(v, v.edge.toNode);
      } else if (v.direction === -1 && v.s <= 0) {
        this.transitionAtNode(v, v.edge.fromNode);
      }

      this.syncVehiclePose(v);
    }
  }
}
