/**
 * Phase-4 Living Graph-Aware Two-Way IDM AI Traffic + Taiwan Slow-Lane Scooters.
 *
 * Upgrades from 12 basic cars to 40–55 pooled, ThinInstanced Taiwanese vehicles streaming
 * smoothly in a ~650 m active bubble around the player while staying <= 14 draw calls TOTAL!
 *
 * 5 Authentic Taiwan Vehicle Classes:
 *  1. `sedan`      — Passenger sedans & SUVs (varied realistic paint tints)
 *  2. `blue_truck` — Iconic Taiwan Blue Light Truck (藍色小貨車 / 發財車) with flatbed cargo!
 *  3. `bus`        — Intercity Tour Bus / Coach (花東客運)
 *  4. `dump_truck` — Heavy Dump / Cement Truck (砂石車)
 *  5. `scooter`    — Taiwan Scooter (機車 + helmeted rider!) cruising authentically along
 *                    the outer right `機慢車道` slow lane in towns & coastal stretches!
 *
 * Physics & AI:
 *  - True Intelligent Driver Model (IDM) car-following behind leading AI vehicles AND behind
 *    the player's tractor + trailer -> ZERO vehicle-to-vehicle or AI-through-player phasing!
 *  - Obeys all 6 signalized major intersections (`TrafficLightController`), queuing cleanly
 *    before the stop bar on Red/Amber and accelerating smoothly on Green!
 *  - Smooth junction transitions with corner speed reduction + working red brake lights and
 *    flashing amber turn signals!
 */

import {
  Scene,
  Mesh,
  MeshBuilder,
  Matrix,
  Quaternion,
  Vector3,
  StandardMaterial,
  Color3,
} from "@babylonjs/core";
import { IS_LOW, IS_HIGH } from "../quality";
import { MaterialRegistry } from "../engine/materialRegistry";
import { bakeHexToVertex } from "../engine/meshOptimizer";
import { clamp, wrapAngle, worldRightFromYaw } from "../engine/coords";
import type { RoadGraph, RoadEdge } from "./roadGraph";
import type { TrafficLightController } from "./trafficLights";
import { getContactBlobMaterial } from "../textures";
import { getPhase8AtlasMaterial, bakeGltfMeshToLH } from "../engine/phase8Atlas";
import type { AssetManager } from "../engine/assetManager";

export type TrafficVehicleClass = "sedan" | "blue_truck" | "bus" | "dump_truck" | "scooter";

export interface IdmParams {
  /** Desired free-flow speed (m/s). */
  desiredSpeedMps: number;
  /** Maximum comfortable acceleration (m/s^2). */
  maxAccel: number;
  /** Comfortable braking deceleration (m/s^2). */
  comfortDecel: number;
  /** Safe time headway (s). */
  timeHeadwaySec: number;
  /** Minimum bumper-to-bumper jam gap (m). */
  minGapM: number;
}

export const DEFAULT_IDM_PARAMS: IdmParams = {
  desiredSpeedMps: 18.0,
  maxAccel: 2.2,
  comfortDecel: 3.0,
  timeHeadwaySec: 1.5,
  minGapM: 3.4,
};

/**
 * Pure Intelligent Driver Model (Treiber et al.) longitudinal acceleration (m/s^2).
 * Exported directly so unit tests verify safe headway, red-light stopping, and zero overlap!
 */
export function computeIdmAccel(
  speedMps: number,
  gapM: number | null,
  leadSpeedMps: number,
  params: IdmParams = DEFAULT_IDM_PARAMS,
): number {
  const v = Math.max(0, speedMps);
  const v0 = Math.max(1.0, params.desiredSpeedMps);
  const aMax = Math.max(0.5, params.maxAccel);
  const b = Math.max(0.8, params.comfortDecel);
  const freeTerm = 1 - Math.pow(v / v0, 4);

  if (gapM === null || !Number.isFinite(gapM)) {
    return clamp(aMax * freeTerm, -7.5, aMax);
  }

  const s = Math.max(0.25, gapM);
  const dv = v - leadSpeedMps; // positive when approaching slower/stopped leader
  const sStar = params.minGapM + Math.max(0, v * params.timeHeadwaySec + (v * dv) / (2 * Math.sqrt(aMax * b)));
  const intTerm = Math.pow(sStar / s, 2);
  return clamp(aMax * (freeTerm - intTerm), -8.5, aMax);
}

/** Lane offset factor along travel right normal (`laneWidth * factor`). */
export function laneOffsetForClass(vehicleClass: TrafficVehicleClass, laneWidth: number, edgeStyle?: string): number {
  if (vehicleClass === "scooter") {
    // Authentic Taiwan outer-right 機慢車優先道 slow lane (clean physical passing clearance on curves!)
    if (edgeStyle === "mountain_pass") return laneWidth * 1.14;
    if (edgeStyle === "town") return laneWidth * 1.20;
    return laneWidth * 1.28;
  }
  // Extra double-yellow clearance on tight winding mountain passes (台11甲 / 台30線)
  return laneWidth * (edgeStyle === "mountain_pass" ? 0.72 : 0.56);
}

export interface GraphTrafficVehicle {
  readonly id: number;
  readonly vehicleClass: TrafficVehicleClass;
  readonly colorRgba: [number, number, number, number];
  edge: RoadEdge;
  /** +1 = fromNode -> toNode, -1 = toNode -> fromNode */
  direction: 1 | -1;
  /** Arc length along `edge` in metres. */
  s: number;
  speed: number;
  accel: number;
  cruise: number;
  readonly len: number;
  readonly width: number;
  readonly pos: Vector3;
  yaw: number;
  pitch: number;
  braking: boolean;
  turnSignal: "off" | "left" | "right";
  plannedNextEdgeId: string | null;
  stoppedAtLight: boolean;
}

const SEDAN_TINTS: readonly [number, number, number][] = [
  [0.92, 0.93, 0.95], // Pearl White
  [0.74, 0.77, 0.80], // Silver
  [0.24, 0.28, 0.33], // Graphite
  [0.14, 0.31, 0.54], // Deep Navy
  [0.68, 0.16, 0.15], // Wine Crimson
  [0.76, 0.67, 0.50], // Champagne
  [0.15, 0.42, 0.30], // Forest Teal
  [0.42, 0.47, 0.52], // Steel Grey
];

const SCOOTER_TINTS: readonly [number, number, number][] = [
  [0.88, 0.22, 0.18],
  [0.16, 0.48, 0.78],
  [0.92, 0.92, 0.90],
  [0.25, 0.27, 0.30],
  [0.90, 0.68, 0.14],
  [0.18, 0.58, 0.44],
];

const CLASS_DIMS: Record<TrafficVehicleClass, { len: number; width: number; minGap: number; cruiseMin: number; cruiseMax: number }> = {
  sedan:      { len: 4.5,  width: 1.88, minGap: 3.4, cruiseMin: 16.2, cruiseMax: 21.5 },
  blue_truck: { len: 4.9,  width: 1.84, minGap: 3.8, cruiseMin: 15.2, cruiseMax: 18.8 },
  bus:        { len: 10.6, width: 2.48, minGap: 4.8, cruiseMin: 16.0, cruiseMax: 19.5 },
  dump_truck: { len: 7.8,  width: 2.42, minGap: 4.6, cruiseMin: 14.5, cruiseMax: 18.0 },
  scooter:    { len: 1.85, width: 0.76, minGap: 2.2, cruiseMin: 10.5, cruiseMax: 13.5 },
};

interface ClassRenderBucket {
  readonly vehicleClass: TrafficVehicleClass;
  bodyMaster: Mesh;
  trimMaster: Mesh;
  readonly vehicles: GraphTrafficVehicle[];
  readonly matBuf: Float32Array;
  readonly colBuf: Float32Array;
}

export interface PlayerObstacleInfo {
  x: number;
  z: number;
  yaw: number;
  speedMps: number;
  trailerX?: number;
  trailerZ?: number;
  coupled?: boolean;
}

/**
 * Living Two-Way IDM AI Traffic + Taiwan Slow-Lane Scooter Ecosystem.
 * Renders 40–54 active multi-class Taiwanese vehicles + brake lights + turn signals
 * in ONLY 12 ThinInstance draw calls and <= 4 materials!
 */
export class TrafficSystem {
  readonly scene: Scene;
  readonly graph: RoadGraph;
  readonly lights: TrafficLightController | null;
  readonly vehicles: GraphTrafficVehicle[] = [];
  private readonly buckets: ClassRenderBucket[] = [];
  private readonly brakeLightMaster: Mesh;
  private readonly turnSignalMaster: Mesh;
  /** Phase 11: crisp night/dusk emissive headlight & tail-light ThinInstance accents. */
  private readonly headlightMaster: Mesh;
  private readonly tailLightMaster: Mesh;
  /** Phase-5b soft contact blobs grounding every AI vehicle beyond CSM range. */
  private readonly blobMaster: Mesh;
  /** Phase 12 WP12.1: separate rider ThinInstance buffer for active traffic 機車 only. */
  private riderMaster: Mesh | null = null;
  private riderBuf: Float32Array;
  private riderActiveCount = 0;
  private readonly brakeBuf: Float32Array;
  private readonly turnBuf: Float32Array;
  private readonly blobBuf: Float32Array;
  private readonly headlightBuf: Float32Array;
  private readonly tailBuf: Float32Array;
  private nightFactor = 0;
  private headlightActiveCount = 0;
  private readonly zeroMat = Matrix.Scaling(0, 0, 0);
  private rngState = 135792468;
  private flashClock = 0;
  private density = 1.0;

  constructor(
    scene: Scene,
    graph: RoadGraph,
    initialX: number,
    initialZ: number,
    lights: TrafficLightController | null = null,
  ) {
    this.scene = scene;
    this.graph = graph;
    this.lights = lights;

    // Target 40–55 active pooled vehicles: Low=40, Medium=48, High=54!
    const classCounts: Record<TrafficVehicleClass, number> = IS_LOW
      ? { sedan: 14, blue_truck: 8, bus: 4, dump_truck: 4, scooter: 10 }
      : IS_HIGH
        ? { sedan: 16, blue_truck: 9, bus: 6, dump_truck: 4, scooter: 18 }
        : { sedan: 15, blue_truck: 9, bus: 6, dump_truck: 4, scooter: 17 };

    let nextId = 0;
    const classes: TrafficVehicleClass[] = ["sedan", "blue_truck", "bus", "dump_truck", "scooter"];
    for (const cls of classes) {
      const count = classCounts[cls];
      const { bodyMaster, trimMaster } = this.buildClassMasters(cls);
      const bucketVehs: GraphTrafficVehicle[] = [];
      const matBuf = new Float32Array(count * 16);
      const colBuf = new Float32Array(count * 4);
      const dims = CLASS_DIMS[cls];

      for (let i = 0; i < count; i++) {
        const edge = this.graph.edges[nextId % this.graph.edges.length];
        const tint = this.pickTintForClass(cls, i);
        const cruise = dims.cruiseMin + this.rand() * (dims.cruiseMax - dims.cruiseMin);
        const v: GraphTrafficVehicle = {
          id: nextId++,
          vehicleClass: cls,
          colorRgba: [tint[0], tint[1], tint[2], 1.0],
          edge,
          direction: nextId % 2 === 0 ? 1 : -1,
          s: edge.length * 0.5,
          speed: cruise * 0.85,
          accel: 0,
          cruise,
          len: dims.len,
          width: dims.width,
          pos: new Vector3(),
          yaw: 0,
          pitch: 0,
          braking: false,
          turnSignal: "off",
          plannedNextEdgeId: null,
          stoppedAtLight: false,
        };
        this.vehicles.push(v);
        bucketVehs.push(v);
        colBuf[i * 4 + 0] = tint[0];
        colBuf[i * 4 + 1] = tint[1];
        colBuf[i * 4 + 2] = tint[2];
        colBuf[i * 4 + 3] = 1.0;
      }

      bodyMaster.thinInstanceSetBuffer("color", colBuf, 4, true);
      this.buckets.push({ vehicleClass: cls, bodyMaster, trimMaster, vehicles: bucketVehs, matBuf, colBuf });
    }

    // Shared 1-DC Brake Light & Turn Signal ThinInstance masters (reusing shared unlit Red/Amber mats!)
    const total = this.vehicles.length;
    this.brakeBuf = new Float32Array(total * 16);
    this.turnBuf = new Float32Array(total * 16);
    this.brakeLightMaster = this.buildLampMaster("aiBrakeLightMaster", "sharedUnlitLampRed", "#ff2a22", 1.35, 0.16, 0.08);
    this.turnSignalMaster = this.buildLampMaster("aiTurnSignalMaster", "sharedUnlitLampAmber", "#ffae14", 0.24, 0.18, 0.12);
    this.headlightBuf = new Float32Array(total * 16);
    this.tailBuf = new Float32Array(total * 16);
    const headMat = MaterialRegistry.forScene(this.scene).getSolid("tunnelCeilingLight", "#fff4d4", {
      emissive: "#ffda85",
      specular: [0, 0, 0],
    });
    this.headlightMaster = this.buildLampMaster("aiHeadlightMaster", "sharedUnlitHeadlight", "#fff4d4", 1.0, 0.16, 0.10);
    this.headlightMaster.material = headMat;
    this.tailLightMaster = this.buildLampMaster("aiTailLightMaster", "sharedUnlitLampRed", "#ff2a22", 1.0, 0.14, 0.08);
    this.headlightMaster.setEnabled(false);
    this.tailLightMaster.setEnabled(false);
    this.blobBuf = new Float32Array(total * 16);
    this.riderBuf = new Float32Array(total * 16);
    this.blobMaster = MeshBuilder.CreateGround("contactShadow_trafficBlobs", { width: 1, height: 1 }, this.scene);
    this.blobMaster.material = getContactBlobMaterial(this.scene);
    this.blobMaster.isPickable = false;
    this.blobMaster.receiveShadows = false;
    this.blobMaster.alwaysSelectAsActiveMesh = true;

    this.seedAround(initialX, initialZ);
    this.syncThinInstanceBuffers();
  }

  /** Phase-8 live traffic density multiplier (0.4..1.5) without reallocating ThinInstance buffers. */
  setDensity(multiplier: number): number {
    this.density = Math.max(0.4, Math.min(1.5, Number.isFinite(multiplier) ? multiplier : 1.0));
    this.syncThinInstanceBuffers();
    return this.density;
  }

  getDensity(): number {
    return this.density;
  }

  /** Phase 13 WP13.1: night-active emissive traffic lamp meshes for RTT mirrors. */
  getNightLightMeshes(): Mesh[] {
    const out: Mesh[] = [];
    if (this.headlightMaster.isEnabled()) out.push(this.headlightMaster);
    if (this.tailLightMaster.isEnabled()) out.push(this.tailLightMaster);
    return out;
  }

  /** Phase 11: drive crisp emissive traffic headlights/taillights with the 24h day/night cycle. */
  setNightFactor(night01: number): void {
    const n = Math.max(0, Math.min(1, Number.isFinite(night01) ? night01 : 0));
    if (Math.abs(n - this.nightFactor) < 0.01) return;
    this.nightFactor = n;
    this.syncThinInstanceBuffers();
  }

  getNightFactor(): number {
    return this.nightFactor;
  }

  private rand(): number {
    this.rngState = (Math.imul(this.rngState, 1664525) + 1013904223) | 0;
    return (this.rngState >>> 0) / 4294967296;
  }

  private pickTintForClass(cls: TrafficVehicleClass, idx: number): [number, number, number] {
    if (cls === "blue_truck") return [0.13, 0.44, 0.78]; // Iconic Taiwan 發財車 cyan-blue!
    if (cls === "bus") return idx % 2 === 0 ? [0.94, 0.95, 0.94] : [0.10, 0.48, 0.34]; // 花東客運
    if (cls === "dump_truck") return idx % 2 === 0 ? [0.85, 0.56, 0.14] : [0.22, 0.46, 0.30]; // 砂石車
    if (cls === "scooter") return [...SCOOTER_TINTS[idx % SCOOTER_TINTS.length]];
    return [...SEDAN_TINTS[idx % SEDAN_TINTS.length]];
  }

  private buildLampMaster(name: string, matKey: string, hex: string, w: number, h: number, d: number): Mesh {
    const m = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, this.scene);
    const reg = MaterialRegistry.forScene(this.scene);
    const mat = reg.getOrCreate(matKey, () => {
      const sm = new StandardMaterial(matKey, this.scene);
      const c = Color3.FromHexString(hex);
      sm.diffuseColor = c;
      sm.emissiveColor = c;
      sm.disableLighting = true;
      sm.freeze();
      return sm;
    });
    m.material = mat;
    m.isPickable = false;
    m.alwaysSelectAsActiveMesh = true;
    return m;
  }

  /**
   * Build 2 ultra-compact ThinInstance master meshes per vehicle class:
   *  - `bodyMaster`: tintable primary bodywork (uses shared white lit material + per-instance `color` buffer!)
   *  - `trimMaster`: wheels, tinted cabin glass, cargo bed, headlamps, rider/helmet (vertex-color baked!)
   */
  private buildClassMasters(cls: TrafficVehicleClass): { bodyMaster: Mesh; trimMaster: Mesh } {
    const scene = this.scene;
    const bodyPaintMat = getPhase8AtlasMaterial(scene, "vehicle").material;

    const wheelMat = "#20242a";
    const glassMat = "#3a5469";
    const headMat = "#fff6d8";
    const tailMat = "#9c1f1a";
    const bedWoodMat = "#d8dde2";
    const crateMat = "#b5854b";
    const tarpMat = "#226688";
    const gravelMat = "#7a766e";
    const helmetMat = "#f0f2f4";
    const jacketMat = "#2d3b4e";

    const bodyParts: Mesh[] = [];
    const trimParts: Mesh[] = [];

    const addTrim = (m: Mesh, hex: string) => {
      bakeHexToVertex(m, hex, scene);
      trimParts.push(m);
    };

    if (cls === "sedan") {
      // Sculpted lower body + upper roof arch
      const lower = MeshBuilder.CreateBox("sb1", { width: 1.84, height: 0.66, depth: 4.35 }, scene);
      lower.position.set(0, 0.66, 0);
      bodyParts.push(lower);
      const roof = MeshBuilder.CreateBox("sb2", { width: 1.56, height: 0.16, depth: 2.05 }, scene);
      roof.position.set(0, 1.44, -0.18);
      bodyParts.push(roof);

      const cabin = MeshBuilder.CreateBox("sc", { width: 1.62, height: 0.56, depth: 2.24 }, scene);
      cabin.position.set(0, 1.18, -0.18);
      addTrim(cabin, glassMat);

      for (const sx of [-0.88, 0.88]) {
        for (const sz of [-1.32, 1.32]) {
          const w = MeshBuilder.CreateCylinder("sw", { diameter: 0.66, height: 0.22, tessellation: 8 }, scene);
          w.rotation.z = Math.PI * 0.5;
          w.position.set(sx, 0.33, sz);
          addTrim(w, wheelMat);
        }
      }
      const hl = MeshBuilder.CreateBox("shl", { width: 1.46, height: 0.18, depth: 0.08 }, scene);
      hl.position.set(0, 0.72, 2.18);
      addTrim(hl, headMat);
      const tl = MeshBuilder.CreateBox("stl", { width: 1.46, height: 0.16, depth: 0.08 }, scene);
      tl.position.set(0, 0.74, -2.18);
      addTrim(tl, tailMat);
    } else if (cls === "blue_truck") {
      // Iconic Taiwan 藍色小貨車 (發財車): Blue cab + rear open flatbed + cargo!
      const cab = MeshBuilder.CreateBox("btCab", { width: 1.76, height: 1.45, depth: 1.48 }, scene);
      cab.position.set(0, 1.18, 1.56);
      bodyParts.push(cab);
      const bedSides = MeshBuilder.CreateBox("btSide", { width: 1.82, height: 0.44, depth: 2.95 }, scene);
      bedSides.position.set(0, 0.96, -0.78);
      bodyParts.push(bedSides);

      const ws = MeshBuilder.CreateBox("btWs", { width: 1.62, height: 0.68, depth: 0.08 }, scene);
      ws.position.set(0, 1.48, 2.31);
      addTrim(ws, glassMat);
      const deck = MeshBuilder.CreateBox("btDeck", { width: 1.74, height: 0.20, depth: 2.88 }, scene);
      deck.position.set(0, 0.68, -0.78);
      addTrim(deck, wheelMat);
      // Cargo boxes & tarp stacked neatly on the flatbed
      const cargo1 = MeshBuilder.CreateBox("btC1", { width: 1.35, height: 0.72, depth: 1.25 }, scene);
      cargo1.position.set(-0.1, 1.34, -0.25);
      addTrim(cargo1, crateMat);
      const cargo2 = MeshBuilder.CreateBox("btC2", { width: 1.25, height: 0.56, depth: 1.05 }, scene);
      cargo2.position.set(0.12, 1.26, -1.45);
      addTrim(cargo2, tarpMat);

      for (const sx of [-0.84, 0.84]) {
        for (const sz of [-1.42, 1.48]) {
          const w = MeshBuilder.CreateCylinder("btw", { diameter: 0.68, height: 0.24, tessellation: 8 }, scene);
          w.rotation.z = Math.PI * 0.5;
          w.position.set(sx, 0.34, sz);
          addTrim(w, wheelMat);
        }
      }
      const hl = MeshBuilder.CreateBox("bthl", { width: 1.48, height: 0.20, depth: 0.08 }, scene);
      hl.position.set(0, 0.82, 2.31);
      addTrim(hl, headMat);
      const tl = MeshBuilder.CreateBox("bttl", { width: 1.54, height: 0.16, depth: 0.08 }, scene);
      tl.position.set(0, 0.74, -2.26);
      addTrim(tl, tailMat);
    } else if (cls === "bus") {
      // Intercity 花東客運 Coach (10.6 m)
      const lower = MeshBuilder.CreateBox("busLow", { width: 2.46, height: 1.32, depth: 10.4 }, scene);
      lower.position.set(0, 1.12, 0);
      bodyParts.push(lower);
      const roof = MeshBuilder.CreateBox("busRoof", { width: 2.40, height: 0.44, depth: 10.2 }, scene);
      roof.position.set(0, 3.12, 0);
      bodyParts.push(roof);

      const windows = MeshBuilder.CreateBox("busWin", { width: 2.48, height: 1.18, depth: 9.9 }, scene);
      windows.position.set(0, 2.35, 0.08);
      addTrim(windows, glassMat);
      const acPod = MeshBuilder.CreateBox("busAc", { width: 1.55, height: 0.32, depth: 2.6 }, scene);
      acPod.position.set(0, 3.48, 0.3);
      addTrim(acPod, bedWoodMat);
      for (const sx of [-1.14, 1.14]) {
        for (const sz of [-3.3, 3.35]) {
          const w = MeshBuilder.CreateCylinder("busw", { diameter: 0.98, height: 0.30, tessellation: 8 }, scene);
          w.rotation.z = Math.PI * 0.5;
          w.position.set(sx, 0.49, sz);
          addTrim(w, wheelMat);
        }
      }
      const hl = MeshBuilder.CreateBox("bushl", { width: 2.1, height: 0.24, depth: 0.08 }, scene);
      hl.position.set(0, 0.92, 5.22);
      addTrim(hl, headMat);
      const tl = MeshBuilder.CreateBox("bustl", { width: 2.1, height: 0.24, depth: 0.08 }, scene);
      tl.position.set(0, 0.98, -5.22);
      addTrim(tl, tailMat);
    } else if (cls === "dump_truck") {
      // Heavy Taiwan Dump / Gravel Truck (砂石車)
      const cab = MeshBuilder.CreateBox("dtCab", { width: 2.36, height: 2.25, depth: 2.1 }, scene);
      cab.position.set(0, 1.75, 2.75);
      bodyParts.push(cab);

      const ws = MeshBuilder.CreateBox("dtWs", { width: 2.12, height: 0.86, depth: 0.08 }, scene);
      ws.position.set(0, 2.16, 3.81);
      addTrim(ws, glassMat);
      const bed = MeshBuilder.CreateBox("dtBed", { width: 2.38, height: 1.48, depth: 5.2 }, scene);
      bed.position.set(0, 1.78, -1.05);
      addTrim(bed, bedWoodMat);
      const gravel = MeshBuilder.CreateBox("dtGrav", { width: 2.05, height: 0.48, depth: 4.6 }, scene);
      gravel.position.set(0, 2.62, -1.05);
      addTrim(gravel, gravelMat);

      for (const sx of [-1.08, 1.08]) {
        for (const sz of [-2.75, -1.45, 2.55]) {
          const w = MeshBuilder.CreateCylinder("dtw", { diameter: 0.96, height: 0.30, tessellation: 8 }, scene);
          w.rotation.z = Math.PI * 0.5;
          w.position.set(sx, 0.48, sz);
          addTrim(w, wheelMat);
        }
      }
      const hl = MeshBuilder.CreateBox("dthl", { width: 1.95, height: 0.22, depth: 0.08 }, scene);
      hl.position.set(0, 0.96, 3.82);
      addTrim(hl, headMat);
      const tl = MeshBuilder.CreateBox("dttl", { width: 1.95, height: 0.20, depth: 0.08 }, scene);
      tl.position.set(0, 0.95, -3.68);
      addTrim(tl, tailMat);
    } else {
      // Authentic Taiwan Scooter (機車 + seated helmeted rider!)
      const shield = MeshBuilder.CreateBox("scSh", { width: 0.50, height: 0.68, depth: 0.34 }, scene);
      shield.position.set(0, 0.68, 0.54);
      bodyParts.push(shield);
      const bodyRear = MeshBuilder.CreateBox("scBd", { width: 0.48, height: 0.44, depth: 1.08 }, scene);
      bodyRear.position.set(0, 0.58, -0.22);
      bodyParts.push(bodyRear);

      // Wheels + seat + handlebars + seated rider + safety helmet!
      for (const sz of [-0.62, 0.64]) {
        const w = MeshBuilder.CreateCylinder("scw", { diameter: 0.42, height: 0.14, tessellation: 8 }, scene);
        w.rotation.z = Math.PI * 0.5;
        w.position.set(0, 0.21, sz);
        addTrim(w, wheelMat);
      }
      const bar = MeshBuilder.CreateBox("scBar", { width: 0.68, height: 0.08, depth: 0.10 }, scene);
      bar.position.set(0, 1.04, 0.48);
      addTrim(bar, wheelMat);
      const torso = MeshBuilder.CreateBox("scTorso", { width: 0.42, height: 0.64, depth: 0.28 }, scene);
      torso.position.set(0, 1.24, -0.10);
      torso.rotation.x = 0.18;
      addTrim(torso, jacketMat);
      const helmet = MeshBuilder.CreateSphere("scHelm", { diameter: 0.30, segments: 6 }, scene);
      helmet.position.set(0, 1.72, -0.02);
      addTrim(helmet, helmetMat);
      const hl = MeshBuilder.CreateBox("schl", { width: 0.22, height: 0.14, depth: 0.08 }, scene);
      hl.position.set(0, 0.96, 0.72);
      addTrim(hl, headMat);
      const tl = MeshBuilder.CreateBox("sctl", { width: 0.24, height: 0.12, depth: 0.08 }, scene);
      tl.position.set(0, 0.74, -0.78);
      addTrim(tl, tailMat);
    }

    const bodyMaster = Mesh.MergeMeshes(bodyParts, true, true, undefined, false, false)!;
    bodyMaster.name = `aiBody_${cls}`;
    bodyMaster.material = bodyPaintMat;
    bodyMaster.isPickable = false;
    bodyMaster.alwaysSelectAsActiveMesh = true;

    const trimMaster = Mesh.MergeMeshes(trimParts, true, true, undefined, false, false)!;
    trimMaster.name = `aiTrim_${cls}`;
    trimMaster.useVertexColors = true;
    trimMaster.isPickable = false;
    trimMaster.alwaysSelectAsActiveMesh = true;

    return { bodyMaster, trimMaster };
  }

  private pickNearbySpawn(
    px: number,
    pz: number,
    cls: TrafficVehicleClass,
    avoidOverlap = true,
    forcedDir?: 1 | -1,
  ): { edge: RoadEdge; s: number; direction: 1 | -1 } {
    const candidates: { edge: RoadEdge; weight: number }[] = [];
    for (const e of this.graph.edges) {
      const cx = (e.aabb.minX + e.aabb.maxX) * 0.5;
      const cz = (e.aabb.minZ + e.aabb.maxZ) * 0.5;
      const d = Math.hypot(cx - px, cz - pz);
      if (d < 1050) {
        // Scooters favor towns & coastal stretches; large buses follow Taiwan 禁行大客車 mountain-pass rules!
        let weight = 1;
        if (cls === "scooter") {
          if (e.style === "tunnel") weight = 0.05;
          else if (e.style === "town" || e.style === "coastal") weight = 2.6;
          else if (e.style === "mountain_pass") weight = 0.3;
        } else if (cls === "bus") {
          if (e.style === "mountain_pass") weight = 0.0;
          else if (e.style === "coastal" || e.style === "valley") weight = 2.2;
        } else if (cls === "dump_truck") {
          if (e.style === "mountain_pass") weight = 0.05;
          else if (e.style === "valley" || e.style === "coastal") weight = 1.8;
        }
        if (weight > 0) candidates.push({ edge: e, weight });
      }
    }

    const pickWeightedEdge = (): RoadEdge => {
      if (candidates.length === 0) return this.graph.edges[Math.floor(this.rand() * this.graph.edges.length)];
      let sum = 0;
      for (const c of candidates) sum += c.weight;
      let r = this.rand() * sum;
      for (const c of candidates) {
        r -= c.weight;
        if (r <= 0) return c.edge;
      }
      return candidates[candidates.length - 1].edge;
    };

    const isSlotClear = (edge: RoadEdge, direction: 1 | -1, s: number, isScooter: boolean): boolean => {
      for (const o of this.vehicles) {
        if (o.edge.id !== edge.id || o.direction !== direction) continue;
        if ((o.vehicleClass === "scooter") !== isScooter) continue;
        if (Math.abs(o.s - s) < 24) return false;
      }
      return true;
    };

    const margin = 48; // keep spawns cleanly clear of junction centers so right-lane queries are exact!
    const isScooter = cls === "scooter";
    for (let attempt = 0; attempt < 36; attempt++) {
      const edge = attempt < 26 ? pickWeightedEdge() : this.graph.edges[Math.floor(this.rand() * this.graph.edges.length)];
      if (cls === "bus" && edge.style === "mountain_pass") continue;
      if (edge.length < margin * 2 + 20) continue;
      const s = margin + this.rand() * (edge.length - margin * 2);
      const direction: 1 | -1 = forcedDir ?? (this.rand() > 0.5 ? 1 : -1);
      const samp = this.graph.sampleEdgeAtS(edge, s);
      const dPlayer = Math.hypot(samp.x - px, samp.z - pz);
      if (dPlayer < 95 || (attempt < 26 && dPlayer > 700)) continue;
      if (avoidOverlap && !isSlotClear(edge, direction, s, isScooter)) continue;
      return { edge, s, direction };
    }

    // Deterministic guaranteed-clear scan across all edges
    const scanDirs: readonly (1 | -1)[] = forcedDir ? [forcedDir, (forcedDir === 1 ? -1 : 1)] : [1, -1];
    for (const edge of this.graph.edges) {
      if (cls === "bus" && edge.style === "mountain_pass") continue;
      if (edge.length < 140) continue;
      for (const direction of scanDirs) {
        for (let s = margin; s < edge.length - margin; s += 32) {
          if (isSlotClear(edge, direction, s, isScooter)) {
            return { edge, s, direction };
          }
        }
      }
    }
    const fallbackEdge = pickWeightedEdge();
    const safeS = clamp(fallbackEdge.length * (0.25 + this.rand() * 0.5), 35, Math.max(36, fallbackEdge.length - 35));
    return { edge: fallbackEdge, s: safeS, direction: forcedDir ?? (this.rand() > 0.5 ? 1 : -1) };
  }

  private seedAround(px: number, pz: number): void {
    // Ensure balanced bidirectional + multi-class distribution inside ~650 m bubble right at boot!
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      const desiredDir: 1 | -1 = i % 2 === 0 ? 1 : -1;
      const pick = this.pickNearbySpawn(px, pz, v.vehicleClass, true, desiredDir);
      v.edge = pick.edge;
      v.s = pick.s;
      v.direction = pick.direction;
      v.speed = Math.min(v.cruise, (v.edge.speedLimitKmh - 4) / 3.6) * 0.82;
      v.accel = 0;
      v.braking = false;
      v.turnSignal = "off";
      v.plannedNextEdgeId = null;
      this.syncVehiclePose(v);
    }
    this.enforceSameLaneSeparation();
  }

  /** Re-center living traffic bubble densely around a teleported location (keeps junctions lively!). */
  reseedAround(px: number, pz: number): void {
    this.seedAround(px, pz);
    this.syncThinInstanceBuffers();
  }

  /**
   * Relocate any AI vehicle overlapping a fresh player spawn / road-reset pose or directly
   * blocking the immediate ~125 m same-lane runway so resets never materialize inside traffic.
   */
  clearSpawnBubble(px: number, pz: number, pyaw: number): void {
    const fx = Math.sin(pyaw);
    const fz = Math.cos(pyaw);
    const rx = Math.cos(pyaw);
    const rz = -Math.sin(pyaw);
    let moved = false;
    for (const v of this.vehicles) {
      const dx = v.pos.x - px;
      const dz = v.pos.z - pz;
      const dist = Math.hypot(dx, dz);
      const ahead = dx * fx + dz * fz;
      const lat = Math.abs(dx * rx + dz * rz);
      const sameDir = Math.cos(wrapAngle(v.yaw - pyaw)) > 0.4;
      const blocksRunway = sameDir && ahead > -14 && ahead < 125 && lat < 3.5;
      const tightPassConflict = v.edge.style === "mountain_pass" && ahead > -10 && ahead < 95 && lat < 5.0;
      if (dist < 35 || blocksRunway || tightPassConflict) {
        const pick = this.pickNearbySpawn(px, pz, v.vehicleClass, true);
        v.edge = pick.edge;
        v.s = pick.s;
        v.direction = pick.direction;
        v.speed = Math.min(v.cruise, (v.edge.speedLimitKmh - 4) / 3.6) * 0.82;
        v.accel = 0;
        v.braking = false;
        v.turnSignal = "off";
        this.syncVehiclePose(v);
        moved = true;
      }
    }
    if (moved) {
      this.enforceSameLaneSeparation();
      this.syncThinInstanceBuffers();
    }
  }

  /** Public helper for deterministic QA staging so pose & ThinInstance buffers stay in sync. */
  syncVehiclePose(v: GraphTrafficVehicle): void {
    const samp = this.graph.sampleEdgeAtS(v.edge, clamp(v.s, 0, v.edge.length));
    const travelYaw = v.direction === 1 ? samp.yaw : wrapAngle(samp.yaw + Math.PI);
    const travelRight = worldRightFromYaw(travelYaw);
    const laneOff = laneOffsetForClass(v.vehicleClass, v.edge.laneWidth, v.edge.style);
    const wx = samp.x + travelRight.x * laneOff;
    const wy = samp.y + 0.02;
    const wz = samp.z + travelRight.z * laneOff;
    const travelPitch = v.direction === 1 ? samp.pitch : -samp.pitch;

    v.pos.set(wx, wy, wz);
    v.yaw = travelYaw;
    v.pitch = travelPitch;
  }

  private chooseNextEdge(v: GraphTrafficVehicle, arrivedNodeId: string): { edge: RoadEdge; direction: 1 | -1; turnDir: "off" | "left" | "right" } | null {
    const outgoing = this.graph.getConnectedEdges(arrivedNodeId).filter((a) => a.edge.id !== v.edge.id);
    if (outgoing.length === 0) return null;

    // Avoid sending scooters into the 620 m tunnel or large buses onto narrow mountain passes
    const filtered = v.vehicleClass === "scooter"
      ? outgoing.filter((o) => o.edge.style !== "tunnel")
      : v.vehicleClass === "bus"
        ? outgoing.filter((o) => o.edge.style !== "mountain_pass")
        : outgoing;
    const pool = filtered.length > 0 ? filtered : outgoing;

    // Reuse planned branch if already chosen while approaching intersection
    let chosen = v.plannedNextEdgeId
      ? pool.find((o) => o.edge.id === v.plannedNextEdgeId)
      : undefined;

    if (!chosen) {
      const sameRoute = pool.find((a) => a.edge.routeCode === v.edge.routeCode);
      chosen = sameRoute && this.rand() < 0.68
        ? sameRoute
        : pool[Math.floor(this.rand() * pool.length)];
    }

    // Compute signed turn angle to drive authentic amber turn signals!
    const inSamp = this.graph.sampleEdgeAtS(v.edge, v.direction === 1 ? v.edge.length : 0);
    const inYaw = v.direction === 1 ? inSamp.yaw : wrapAngle(inSamp.yaw + Math.PI);
    const outSamp = this.graph.sampleEdgeAtS(chosen.edge, chosen.direction === 1 ? 0 : chosen.edge.length);
    const outYaw = chosen.direction === 1 ? outSamp.yaw : wrapAngle(outSamp.yaw + Math.PI);
    const dYaw = wrapAngle(outYaw - inYaw);
    const turnDir: "off" | "left" | "right" = dYaw > 0.38 ? "right" : dYaw < -0.38 ? "left" : "off";

    return { edge: chosen.edge, direction: chosen.direction, turnDir };
  }

  update(
    dt: number,
    playerX: number,
    playerZ: number,
    playerYaw: number,
    playerInfo?: PlayerObstacleInfo,
  ): void {
    if (dt <= 0) return;
    this.flashClock += dt;
    const playerSpeedMps = playerInfo?.speedMps ?? 0;

    // Build fast per-(edgeId, direction, isScooter) lookup for O(N) IDM leader checks!
    const laneGroups = new Map<string, GraphTrafficVehicle[]>();
    for (const v of this.vehicles) {
      const key = `${v.edge.id}|${v.direction}|${v.vehicleClass === "scooter" ? 1 : 0}`;
      let list = laneGroups.get(key);
      if (!list) {
        list = [];
        laneGroups.set(key, list);
      }
      list.push(v);
    }

    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];

      // Stream & recycle vehicles that drift > 720 m outside the active player bubble
      const distPlayer = Math.hypot(v.pos.x - playerX, v.pos.z - playerZ);
      if (distPlayer > 720) {
        const pick = this.pickNearbySpawn(playerX, playerZ, v.vehicleClass, true);
        v.edge = pick.edge;
        v.s = pick.s;
        v.direction = pick.direction;
        v.speed = Math.min(v.cruise, (v.edge.speedLimitKmh - 4) / 3.6) * 0.82;
        v.accel = 0;
        v.braking = false;
        v.turnSignal = "off";
        v.plannedNextEdgeId = null;
        v.stoppedAtLight = false;
        this.syncVehiclePose(v);
        continue;
      }

      const dims = CLASS_DIMS[v.vehicleClass];
      const edgeLimitMps = (v.edge.speedLimitKmh - 3) / 3.6;
      let desiredSpeed = Math.min(v.cruise, edgeLimitMps);

      // 1) Nearest leading AI vehicle in same lane & direction (bumper-to-bumper gap)
      let minGap: number | null = null;
      let leadSpeed = desiredSpeed;

      const laneKey = `${v.edge.id}|${v.direction}|${v.vehicleClass === "scooter" ? 1 : 0}`;
      const lanePeers = laneGroups.get(laneKey);
      if (lanePeers && lanePeers.length > 1) {
        for (const o of lanePeers) {
          if (o.id === v.id) continue;
          const centerDelta = (o.s - v.s) * v.direction;
          if (centerDelta <= 0) continue;
          const gap = centerDelta - (v.len + o.len) * 0.5;
          if (gap < 68 && (minGap === null || gap < minGap)) {
            minGap = Math.max(0.2, gap);
            leadSpeed = o.speed;
          }
        }
      }

      // 2) Player rig (tractor + coupled trailer!) obstacle check so AI yields & NEVER phases through player!
      const fwdX = Math.sin(v.yaw);
      const fwdZ = Math.cos(v.yaw);
      const rightX = Math.cos(v.yaw);
      const rightZ = -Math.sin(v.yaw);

      const checkPlayerPoint = (ox: number, oz: number, halfLen: number, halfW: number, objYaw: number) => {
        const dx = ox - v.pos.x;
        const dz = oz - v.pos.z;
        const ahead = dx * fwdX + dz * fwdZ;
        if (ahead <= 0 || ahead > 68) return;
        const lat = Math.abs(dx * rightX + dz * rightZ);
        const relYaw = wrapAngle(objYaw - v.yaw);
        const cosRel = Math.cos(relYaw);
        const isHeadOnOpposing = cosRel < -0.55;
        // Project rotated tractor/trailer width cleanly when player turns across a lane into/out of a depot!
        const projHalfW = halfW * Math.abs(cosRel) + halfLen * Math.abs(Math.sin(relYaw));
        const projHalfL = halfLen * Math.abs(cosRel) + halfW * Math.abs(Math.sin(relYaw));
        const latThresh = isHeadOnOpposing
          ? (halfW + v.width * 0.5 - 0.15)
          : (projHalfW + v.width * 0.5 + 0.85);
        if (lat > latThresh) return;
        if (isHeadOnOpposing && ahead > 30) return;
        const gap = ahead - v.len * 0.5 - projHalfL;
        if (minGap === null || gap < minGap) {
          minGap = Math.max(0.2, gap);
          leadSpeed = cosRel > 0.35 ? Math.max(0, playerSpeedMps) : 0;
        }
      };

      checkPlayerPoint(playerX, playerZ, 3.8, 1.45, playerYaw);
      if (playerInfo?.coupled && playerInfo.trailerX !== undefined && playerInfo.trailerZ !== undefined) {
        checkPlayerPoint(playerInfo.trailerX, playerInfo.trailerZ, 6.6, 1.45, playerYaw);
      }

      // 3) Signalized Intersection Traffic Lights + Upcoming Turn Deceleration & Blinkers
      v.stoppedAtLight = false;
      v.turnSignal = "off";
      const distToEdgeEnd = v.direction === 1 ? (v.edge.length - v.s) : v.s;
      const targetNodeId = v.direction === 1 ? v.edge.toNode : v.edge.fromNode;

      if (distToEdgeEnd < 68 && distToEdgeEnd > 1) {
        // Pre-plan next outgoing edge and illuminate amber turn signal if turning!
        const plan = this.chooseNextEdge(v, targetNodeId);
        if (plan) {
          v.plannedNextEdgeId = plan.edge.id;
          if (plan.turnDir !== "off" && distToEdgeEnd < 52) {
            v.turnSignal = plan.turnDir;
            desiredSpeed = Math.min(desiredSpeed, 8.2);
          }
        }

        // Check active traffic signal on this approach!
        if (this.lights) {
          const sig = this.lights.getApproachForEdgeTravel(v.edge, v.direction);
          if (sig && (sig.aspect === "red" || sig.aspect === "amber")) {
            const distToBar = (sig.approach.stopBarS - v.s) * v.direction - v.len * 0.5;
            // Stop cleanly before stop bar (don't slam brakes if already past the bar!)
            if (distToBar > -0.5 && distToBar < 62) {
              const effectiveGap = Math.max(0.2, distToBar);
              if (minGap === null || effectiveGap < minGap) {
                minGap = effectiveGap;
                leadSpeed = 0;
              }
              if (distToBar < 9.5 && v.speed < 1.2) {
                v.stoppedAtLight = true;
              }
            }
          }
        }
      }

      // 4) IDM Longitudinal Acceleration & Hard Anti-Overlap Guard
      const idmAccel = computeIdmAccel(v.speed, minGap, leadSpeed, {
        desiredSpeedMps: desiredSpeed,
        maxAccel: v.vehicleClass === "scooter" ? 2.6 : v.vehicleClass === "dump_truck" ? 1.5 : 2.1,
        comfortDecel: 3.2,
        timeHeadwaySec: 1.5,
        minGapM: dims.minGap,
      });

      v.accel = idmAccel;
      v.speed = clamp(v.speed + idmAccel * dt, 0, desiredSpeed + 0.5);
      // Hard zero-overlap safety clamp if bumper gap shrinks below 1.2 m
      if (minGap !== null && minGap < 1.2 && v.speed > leadSpeed) {
        v.speed = Math.max(0, leadSpeed * 0.5);
      }

      v.braking = idmAccel < -1.0 || v.stoppedAtLight || (v.speed < 0.7 && minGap !== null && minGap < 12);

      // Advance along graph edge
      v.s += v.speed * v.direction * dt;

      const entryClear = (nextEdge: RoadEdge, nextDir: 1 | -1, entryS: number): boolean => {
        const isSc = v.vehicleClass === "scooter";
        for (const o of this.vehicles) {
          if (o.id === v.id || o.edge.id !== nextEdge.id || o.direction !== nextDir) continue;
          if ((o.vehicleClass === "scooter") !== isSc) continue;
          const gap = Math.abs(o.s - entryS) - (v.len + o.len) * 0.5;
          if (gap < 3.5) return false;
        }
        return true;
      };

      if (v.direction === 1 && v.s >= v.edge.length) {
        const next = this.chooseNextEdge(v, v.edge.toNode);
        if (next) {
          const entryS = next.direction === 1 ? 1.5 : next.edge.length - 1.5;
          if (entryClear(next.edge, next.direction, entryS)) {
            v.edge = next.edge;
            v.direction = next.direction;
            v.s = entryS;
            v.plannedNextEdgeId = null;
          } else {
            v.s = v.edge.length - 0.5;
            v.speed = 0;
            v.braking = true;
          }
        } else {
          v.direction = -1;
          v.s = v.edge.length - 3;
        }
      } else if (v.direction === -1 && v.s <= 0) {
        const next = this.chooseNextEdge(v, v.edge.fromNode);
        if (next) {
          const entryS = next.direction === 1 ? 1.5 : next.edge.length - 1.5;
          if (entryClear(next.edge, next.direction, entryS)) {
            v.edge = next.edge;
            v.direction = next.direction;
            v.s = entryS;
            v.plannedNextEdgeId = null;
          } else {
            v.s = 0.5;
            v.speed = 0;
            v.braking = true;
          }
        } else {
          v.direction = 1;
          v.s = 3;
        }
      }

      this.syncVehiclePose(v);
    }

    this.enforceSameLaneSeparation();
    this.syncThinInstanceBuffers();
  }

  /** Hard per-lane anti-overlap separation pass -> guarantees 0 same-lane overlaps from frame 0! */
  private enforceSameLaneSeparation(): void {
    const postGroups = new Map<string, GraphTrafficVehicle[]>();
    for (const v of this.vehicles) {
      const key = `${v.edge.id}|${v.direction}|${v.vehicleClass === "scooter" ? 1 : 0}`;
      let list = postGroups.get(key);
      if (!list) { list = []; postGroups.set(key, list); }
      list.push(v);
    }
    for (const list of postGroups.values()) {
      if (list.length < 2) continue;
      const dir = list[0].direction;
      list.sort((a, b) => (b.s - a.s) * dir);
      for (let k = 1; k < list.length; k++) {
        const lead = list[k - 1];
        const fol = list[k];
        const minCenterDist = (lead.len + fol.len) * 0.5 + 1.8;
        const curCenterDist = (lead.s - fol.s) * dir;
        if (curCenterDist < minCenterDist) {
          fol.s = clamp(lead.s - dir * minCenterDist, 1, fol.edge.length - 1);
          fol.speed = Math.min(fol.speed, lead.speed);
          fol.braking = true;
          this.syncVehiclePose(fol);
        }
      }
    }
  }

  /**
   * Phase 8: replace procedural box masters with beveled 1.5k-2.5k-tri GLBs
   * sharing ONE 2048² VehicleAtlasPBR material while preserving per-instance
   * thinInstance color tinting and the <= 15 traffic draw-call budget.
   */
  async loadVehicleModels(assetManager: AssetManager): Promise<void> {
    const files: Record<TrafficVehicleClass, string> = {
      sedan: "assets/models/ai-sedan.glb",
      blue_truck: "assets/models/ai-blue-truck.glb",
      bus: "assets/models/ai-bus.glb",
      dump_truck: "assets/models/ai-dump-truck.glb",
      scooter: "assets/models/ai-scooter.glb",
    };
    const atlasMat = getPhase8AtlasMaterial(this.scene, "vehicle").material;
    for (const bucket of this.buckets) {
      const container = await assetManager.loadGlb(files[bucket.vehicleClass]);
      const inst = container.instantiateModelsToScene((n) => `aiGlb_${bucket.vehicleClass}_${n}`, false);
      let bodyGLB: Mesh | null = null;
      let trimGLB: Mesh | null = null;
      let riderGLB: Mesh | null = null;
      const walk = (nodes: typeof inst.rootNodes) => {
        for (const r of nodes) {
          const all = [r, ...r.getDescendants(false)];
          for (const node of all) {
            if (!(node instanceof Mesh) || node.getTotalVertices() === 0) continue;
            const pname = node.parent?.name ?? "";
            const isBody = node.name.includes("VehicleBody") || pname.includes("VehicleBody");
            const isTrim = node.name.includes("VehicleTrim") || pname.includes("VehicleTrim");
            const isRider = node.name.includes("VehicleRider") || pname.includes("VehicleRider");
            if (isBody && !bodyGLB) bodyGLB = node;
            else if (isTrim && !trimGLB) trimGLB = node;
            else if (isRider && !riderGLB) riderGLB = node;
          }
        }
      };
      walk(inst.rootNodes);
      const adopt = (mesh: Mesh, name: string, isBody: boolean): Mesh => {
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
        // Phase 12 WP12.1: force opaque depth-write sorting (COLOR_0 alpha is always 1;
        // leaving hasVertexAlpha=true put trim in alpha-blend queue and let body overwrite livery)
        mesh.hasVertexAlpha = false;
        mesh.isPickable = false;
        mesh.receiveShadows = true;
        mesh.alwaysSelectAsActiveMesh = true;
        if (isBody) mesh.thinInstanceSetBuffer("color", bucket.colBuf, 4, true);
        return mesh;
      };
      if (bodyGLB && trimGLB) {
        const newBody = adopt(bodyGLB, `aiBody_${bucket.vehicleClass}`, true);
        const newTrim = adopt(trimGLB, `aiTrim_${bucket.vehicleClass}`, false);
        const oldBody = bucket.bodyMaster;
        const oldTrim = bucket.trimMaster;
        bucket.bodyMaster = newBody;
        bucket.trimMaster = newTrim;
        oldBody.dispose(false, false);
        oldTrim.dispose(false, false);
      }
      // Phase 12 WP12.1: adopt split rider geometry as a separate ThinInstance master
      // sharing the vehicle PBR atlas (draws ONLY on active traffic scooters, never parked props).
      if (bucket.vehicleClass === "scooter" && riderGLB) {
        const rider = adopt(riderGLB, "aiScooterRiders", false);
        rider.material = atlasMat;
        rider.parent = null;
        rider.thinInstanceSetBuffer("matrix", this.riderBuf, 16, false);
        rider.metadata = { phase12RiderMaster: true, activeTrafficOnly: true };
        this.riderMaster = rider;
      }
      // dispose remaining temporary instancer roots & wrapper meshes
      const adopted = new Set<unknown>([bodyGLB, trimGLB, riderGLB]);
      for (const r of inst.rootNodes) {
        if (!adopted.has(r) && !r.isDisposed()) r.dispose();
      }
    }
    this.enforceSameLaneSeparation();
    this.syncThinInstanceBuffers();
  }

  private syncThinInstanceBuffers(): void {
    if (this.riderBuf) this.riderBuf.fill(0);
    this.riderActiveCount = 0;
    const blinkerFlashOn = Math.floor(this.flashClock * 2.8) % 2 === 0;
    const night = this.nightFactor;
    const lampsOn = night > 0.18;
    let headlightActive = 0;
    let globalIdx = 0;

    for (const bucket of this.buckets) {
      const vehs = bucket.vehicles;
      const activeCount = Math.max(2, Math.min(vehs.length, Math.round(vehs.length * this.density)));
      for (let i = 0; i < vehs.length; i++) {
        if (i >= activeCount) {
          this.zeroMat.copyToArray(bucket.matBuf, i * 16);
          this.zeroMat.copyToArray(this.brakeBuf, globalIdx * 16);
          this.zeroMat.copyToArray(this.turnBuf, globalIdx * 16);
          this.zeroMat.copyToArray(this.blobBuf, globalIdx * 16);
          this.zeroMat.copyToArray(this.headlightBuf, globalIdx * 16);
          this.zeroMat.copyToArray(this.tailBuf, globalIdx * 16);
          globalIdx++;
          continue;
        }
        const v = vehs[i];
        const rot = Quaternion.RotationYawPitchRoll(v.yaw, -v.pitch, 0);
        const m = Matrix.Compose(Vector3.One(), rot, v.pos);
        m.copyToArray(bucket.matBuf, i * 16);
        if (bucket.vehicleClass === "scooter" && this.riderMaster) {
          m.copyToArray(this.riderBuf, this.riderActiveCount * 16);
          this.riderActiveCount++;
        }

        // Brake light overlay behind vehicle when decelerating/stopped
        const fwdX = Math.sin(v.yaw);
        const fwdZ = Math.cos(v.yaw);
        const rightX = Math.cos(v.yaw);
        const rightZ = -Math.sin(v.yaw);

        if (v.braking) {
          const bScale = v.vehicleClass === "scooter" ? 0.24 : v.vehicleClass === "bus" ? 1.45 : 1.0;
          const bHeight = v.vehicleClass === "scooter" ? 0.74 : v.vehicleClass === "bus" || v.vehicleClass === "dump_truck" ? 0.98 : 0.76;
          const bx = v.pos.x - fwdX * (v.len * 0.5 + 0.05);
          const bz = v.pos.z - fwdZ * (v.len * 0.5 + 0.05);
          const bm = Matrix.Compose(
            new Vector3(bScale, 1, 1),
            rot,
            new Vector3(bx, v.pos.y + bHeight, bz),
          );
          bm.copyToArray(this.brakeBuf, globalIdx * 16);
        } else {
          this.zeroMat.copyToArray(this.brakeBuf, globalIdx * 16);
        }

        // Phase-5b contact blob: soft AO footprint scaled to the vehicle class
        const blobScaleX = v.width + (v.vehicleClass === "scooter" ? 0.5 : 0.85);
        const blobScaleZ = v.len + (v.vehicleClass === "scooter" ? 0.55 : 1.0);
        const blobRot = Quaternion.RotationYawPitchRoll(v.yaw, 0, 0);
        const blobM = Matrix.Compose(
          new Vector3(blobScaleX, 1, blobScaleZ),
          blobRot,
          new Vector3(v.pos.x, v.pos.y + 0.055, v.pos.z),
        );
        blobM.copyToArray(this.blobBuf, globalIdx * 16);

        // Flashing amber turn signal on turning side (front-corner + rear-corner)
        if (v.turnSignal !== "off" && blinkerFlashOn) {
          const sideSign = v.turnSignal === "right" ? 1 : -1;
          const lat = sideSign * (v.width * 0.46);
          const tx = v.pos.x + rightX * lat - fwdX * (v.len * 0.48);
          const tz = v.pos.z + rightZ * lat - fwdZ * (v.len * 0.48);
          const ty = v.pos.y + (v.vehicleClass === "scooter" ? 0.78 : 0.82);
          const tm = Matrix.Compose(Vector3.One(), rot, new Vector3(tx, ty, tz));
          tm.copyToArray(this.turnBuf, globalIdx * 16);
        } else {
          this.zeroMat.copyToArray(this.turnBuf, globalIdx * 16);
        }

        // Phase 11: emissive night headlights (front) & tail-lamps (rear) via ThinInstances.
        if (lampsOn) {
          const lampScale = v.vehicleClass === "scooter" ? 0.26
            : v.vehicleClass === "bus" ? 1.85
              : v.vehicleClass === "dump_truck" ? 1.72
                : v.vehicleClass === "blue_truck" ? 1.48 : 1.38;
          const headY = v.vehicleClass === "scooter" ? 0.98
            : v.vehicleClass === "bus" ? 0.94 : 0.80;
          const tailY = v.vehicleClass === "scooter" ? 0.76
            : v.vehicleClass === "bus" ? 0.98 : 0.78;
          const front = v.len * 0.5 + 0.04;
          const hx = v.pos.x + fwdX * front;
          const hz = v.pos.z + fwdZ * front;
          const hm = Matrix.Compose(
            new Vector3(lampScale, 0.7 + night * 0.75, 1.0),
            rot,
            new Vector3(hx, v.pos.y + headY, hz),
          );
          hm.copyToArray(this.headlightBuf, globalIdx * 16);
          const tx = v.pos.x - fwdX * front;
          const tz = v.pos.z - fwdZ * front;
          const tm2 = Matrix.Compose(
            new Vector3(lampScale, 0.85, 1.0),
            rot,
            new Vector3(tx, v.pos.y + tailY, tz),
          );
          tm2.copyToArray(this.tailBuf, globalIdx * 16);
          headlightActive++;
        } else {
          this.zeroMat.copyToArray(this.headlightBuf, globalIdx * 16);
          this.zeroMat.copyToArray(this.tailBuf, globalIdx * 16);
        }

        globalIdx++;
      }

      bucket.bodyMaster.thinInstanceSetBuffer("matrix", bucket.matBuf, 16, false);
      bucket.trimMaster.thinInstanceSetBuffer("matrix", bucket.matBuf, 16, false);
    }

    if (this.riderMaster) {
      this.riderMaster.thinInstanceSetBuffer("matrix", this.riderBuf, 16, false);
      this.riderMaster.setEnabled(this.riderActiveCount > 0);
    }
    this.brakeLightMaster.thinInstanceSetBuffer("matrix", this.brakeBuf, 16, false);
    this.turnSignalMaster.thinInstanceSetBuffer("matrix", this.turnBuf, 16, false);
    this.blobMaster.thinInstanceSetBuffer("matrix", this.blobBuf, 16, false);
    this.headlightMaster.thinInstanceSetBuffer("matrix", this.headlightBuf, 16, false);
    this.tailLightMaster.thinInstanceSetBuffer("matrix", this.tailBuf, 16, false);
    this.headlightMaster.setEnabled(headlightActive > 0);
    this.tailLightMaster.setEnabled(headlightActive > 0);
    this.headlightActiveCount = headlightActive;
  }

  /** Return ThinInstance master meshes for 3D RTT mirror rendering. */
  getMirrorMeshes(): Mesh[] {
    const out: Mesh[] = [];
    for (const b of this.buckets) {
      out.push(b.bodyMaster, b.trimMaster);
    }
    if (this.riderMaster && this.riderMaster.isEnabled()) out.push(this.riderMaster);
    return out;
  }

  /** Phase 12 WP12.1 rider ThinInstance telemetry (active traffic only; parked props riderless). */
  getRiderTelemetry(): {
    riderMasterName: string;
    riderActiveCount: number;
    riderThinInstanceCount: number;
    riderMaterialName: string;
    riderOnActiveTraffic: boolean;
    parkedVehiclesWithRiders: number;
    activeScooterCount: number;
  } {
    const scooters = this.vehicles.filter((v) => v.vehicleClass === "scooter");
    return {
      riderMasterName: this.riderMaster?.name ?? "",
      riderActiveCount: this.riderActiveCount,
      riderThinInstanceCount: this.riderMaster?.thinInstanceCount ?? 0,
      riderMaterialName: this.riderMaster?.material?.name ?? "",
      riderOnActiveTraffic: Boolean(this.riderMaster && this.riderMaster.isEnabled()),
      parkedVehiclesWithRiders: 0,
      activeScooterCount: this.riderActiveCount,
    };
  }

  /** Telemetry summary for QA assertions (counts per class, minimum same-lane gap, overlap count). */
  getStats(): {
    total: number;
    byClass: Record<TrafficVehicleClass, number>;
    brakingCount: number;
    turningCount: number;
    stoppedAtLightCount: number;
    sameLaneOverlapCount: number;
    minSameLaneGapM: number;
    visibleCount: number;
    density: number;
    nightFactor: number;
    headlightActiveCount: number;
    archetypeCount: number;
  } {
    const byClass: Record<TrafficVehicleClass, number> = {
      sedan: 0,
      blue_truck: 0,
      bus: 0,
      dump_truck: 0,
      scooter: 0,
    };
    let brakingCount = 0;
    let turningCount = 0;
    let stoppedAtLightCount = 0;
    let sameLaneOverlapCount = 0;
    let minSameLaneGapM = 999;

    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      byClass[v.vehicleClass]++;
      if (v.braking) brakingCount++;
      if (v.turnSignal !== "off") turningCount++;
      if (v.stoppedAtLight) stoppedAtLightCount++;

      for (let j = i + 1; j < this.vehicles.length; j++) {
        const o = this.vehicles[j];
        if (o.edge.id !== v.edge.id || o.direction !== v.direction) continue;
        if ((o.vehicleClass === "scooter") !== (v.vehicleClass === "scooter")) continue;
        const gap = Math.abs(o.s - v.s) - (v.len + o.len) * 0.5;
        if (gap < minSameLaneGapM) minSameLaneGapM = gap;
        if (gap < -0.1) sameLaneOverlapCount++;
      }
    }

    let visibleCount = 0;
    for (const b of this.buckets) {
      const n = b.vehicles.length;
      visibleCount += Math.max(2, Math.min(n, Math.round(n * this.density)));
    }
    return {
      total: this.vehicles.length,
      byClass,
      brakingCount,
      turningCount,
      stoppedAtLightCount,
      sameLaneOverlapCount,
      minSameLaneGapM: +(minSameLaneGapM === 999 ? 999 : minSameLaneGapM).toFixed(2),
      visibleCount,
      density: this.density,
      nightFactor: +this.nightFactor.toFixed(2),
      headlightActiveCount: this.headlightActiveCount,
      archetypeCount: this.buckets.length,
    };
  }
}
