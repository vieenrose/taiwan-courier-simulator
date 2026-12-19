/**
 * Phase-4 Signalized Major Intersections (Taiwan 3-Aspect Traffic Lights).
 *
 * Placed at the 6 major East Taiwan highway junctions:
 *   - 花蓮北 (n_jian)
 *   - 豐濱路口 (n_fengbin)
 *   - 光復路口 (n_guangfu)
 *   - 長濱路口 (n_changbin)
 *   - 玉里路口 (n_yuli)
 *   - 臺東路口 (n_taitung_v)
 *
 * Architecture:
 *  - Pure `TrafficLightController` (zero Babylon deps -> directly unit-tested!)
 *  - Ultra-lightweight `TrafficLightVisuals` using 4 ThinInstance masters TOTAL
 *    across all 6 junctions (1 pole/hood master + 3 glowing Red/Amber/Green lens masters
 *    = <= 4 draw calls and <= 3 extra materials!).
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
import { wrapAngle, worldRightFromYaw } from "../engine/coords";
import { MaterialRegistry } from "../engine/materialRegistry";
import { SignAtlas } from "../engine/signAtlas";
import { bakeHexToVertex } from "../engine/meshOptimizer";
import { SIM_CONFIG } from "../sim";
import type { RoadGraph, RoadEdge, RoadNode } from "./roadGraph";

export type SignalAspect = "green" | "amber" | "red";

/** Phase 12 WP12.2: MOTC horizontal 3-aspect circular signal head dimensions. */
export const MOTC_SIGNAL_SPEC = Object.freeze({
  horizontal: true,
  lensSlots: 3,
  lensDiameterM: 0.30,
  housingWidthM: 1.62,
  housingHeightM: 0.62,
  housingCenterY: 5.10,
  cantileverClearanceM: 4.79,
  clearanceMinM: 4.6,
  clearanceMaxM: 5.6,
  lensOffsetsX: Object.freeze([-0.48, 0, 0.48] as const),
  hoodedVisorsPerHead: 3,
});

export const SIGNALIZED_JUNCTION_IDS: readonly string[] = Object.freeze([
  "n_jian",
  "n_fengbin",
  "n_guangfu",
  "n_changbin",
  "n_yuli",
  "n_taitung_v",
]);

// Authentic Taiwan provincial-highway (省道幹道優先) signal cycle:
// Main N-S highways (台11線 / 台9線) get 16 s green so queues clear cleanly in 1 cycle;
// Cross-corridors & connectors get 8 s green.
const MAIN_GREEN_SEC = 16.0;
const SIDE_GREEN_SEC = 8.0;
const AMBER_SEC = 2.5;
const ALL_RED_SEC = 0.5;
const MAIN_PHASE_SEC = MAIN_GREEN_SEC + AMBER_SEC + ALL_RED_SEC; // 19.0 s
const SIDE_PHASE_SEC = SIDE_GREEN_SEC + AMBER_SEC + ALL_RED_SEC; // 11.0 s
export const SIGNAL_CYCLE_SEC = MAIN_PHASE_SEC + SIDE_PHASE_SEC; // 30.0 s

export interface SignalApproachDef {
  readonly id: string;
  readonly nodeId: string;
  readonly nodeNameZh: string;
  readonly edgeId: string;
  /** Direction along edge when APPROACHING the junction (+1 = heading toward toNode, -1 = heading toward fromNode). */
  readonly approachDirection: 1 | -1;
  /** Phase group 0 = main N-S highway (台11線/台9線), 1 = E-W cross-corridor / connector. */
  readonly phaseGroup: 0 | 1;
  /** Arc length `s` of the stop bar on `edge`. */
  readonly stopBarS: number;
  /** Distance from the junction center to stop bar (m). */
  readonly stopDistFromNodeM: number;
  /** World pose of the stop bar center in the right-hand lane. */
  readonly stopX: number;
  readonly stopY: number;
  readonly stopZ: number;
  /** World travel yaw of approaching traffic. */
  readonly travelYaw: number;
  /** World pose of the cantilevered traffic signal pole mounted on the right curb. */
  readonly poleX: number;
  readonly poleY: number;
  readonly poleZ: number;
}

export interface RedLightViolationEvent {
  readonly nodeId: string;
  readonly nodeNameZh: string;
  readonly edgeId: string;
  readonly fineNT: number;
  readonly speedKmh: number;
}

interface PlayerApproachTracker {
  wasBeforeBar: boolean;
  cooldownUntilSec: number;
}

/**
 * Pure signal-timing & red-light violation controller (zero Babylon dependencies).
 */
export class TrafficLightController {
  readonly graph: RoadGraph;
  readonly approaches: SignalApproachDef[] = [];
  readonly junctionPhaseOffsetSec = new Map<string, number>();
  private readonly approachByKey = new Map<string, SignalApproachDef>();
  private readonly playerTrackers = new Map<string, PlayerApproachTracker>();
  private phaseOverrides = new Map<string, 0 | 1>();
  timeSec = 0;

  constructor(graph: RoadGraph, junctionIds: readonly string[] = SIGNALIZED_JUNCTION_IDS) {
    this.graph = graph;
    junctionIds.forEach((nodeId, jIdx) => {
      const node = graph.getNode(nodeId);
      if (!node) return;
      // Stagger cycles slightly across junctions so traffic waves flow organically
      this.junctionPhaseOffsetSec.set(nodeId, (jIdx * 4.5) % SIGNAL_CYCLE_SEC);
      const connected = graph.getConnectedEdges(nodeId);
      for (const conn of connected) {
        this.registerApproach(node, conn.edge, conn.direction === 1 ? -1 : 1);
      }
    });
  }

  private registerApproach(node: RoadNode, edge: RoadEdge, approachDir: 1 | -1): void {
    // Phase 0: North-South primary corridors (台11線, 台9線); Phase 1: Cross-corridors & connectors
    const phaseGroup: 0 | 1 = (edge.routeCode === "台11線" || edge.routeCode === "台9線") ? 0 : 1;
    const stopDistFromNodeM = Math.max(13.5, node.junctionRadius + 4.5);
    const stopBarS = approachDir === 1
      ? Math.max(10, edge.length - stopDistFromNodeM)
      : Math.min(edge.length - 10, stopDistFromNodeM);

    const samp = this.graph.sampleEdgeAtS(edge, stopBarS);
    const travelYaw = approachDir === 1 ? samp.yaw : wrapAngle(samp.yaw + Math.PI);
    const right = worldRightFromYaw(travelYaw);
    const laneOff = edge.laneWidth * 0.56;
    const stopX = samp.x + right.x * laneOff;
    const stopZ = samp.z + right.z * laneOff;

    // Place signal pole slightly ahead of stop bar on the right-hand curb (clearly visible from cab & chase cam!)
    const poleS = approachDir === 1
      ? Math.max(4, edge.length - Math.max(9.5, node.junctionRadius + 0.5))
      : Math.min(edge.length - 4, Math.max(9.5, node.junctionRadius + 0.5));
    const poleSamp = this.graph.sampleEdgeAtS(edge, poleS);
    const poleOff = edge.asphaltHalfWidth + 1.45;
    const poleX = poleSamp.x + right.x * poleOff;
    const poleZ = poleSamp.z + right.z * poleOff;

    const app: SignalApproachDef = {
      id: `sig_${node.id}_${edge.id}_${approachDir}`,
      nodeId: node.id,
      nodeNameZh: node.nameZh,
      edgeId: edge.id,
      approachDirection: approachDir,
      phaseGroup,
      stopBarS,
      stopDistFromNodeM,
      stopX,
      stopY: samp.y,
      stopZ,
      travelYaw,
      poleX,
      poleY: poleSamp.y,
      poleZ,
    };
    this.approaches.push(app);
    this.approachByKey.set(`${node.id}|${edge.id}|${approachDir}`, app);
  }

  update(dt: number): void {
    if (dt > 0) this.timeSec += dt;
  }

  /** Optional deterministic override (used by QA tests to test Red vs Green cleanly). */
  setPhaseOverride(nodeId: string, activeGreenGroup: 0 | 1 | null): void {
    if (activeGreenGroup === null) this.phaseOverrides.delete(nodeId);
    else this.phaseOverrides.set(nodeId, activeGreenGroup);
  }

  /** Return live aspect (`green | amber | red`) for a specific junction & phase group. */
  getGroupAspect(nodeId: string, phaseGroup: 0 | 1): SignalAspect {
    const ov = this.phaseOverrides.get(nodeId);
    if (ov !== undefined) {
      return ov === phaseGroup ? "green" : "red";
    }
    const offset = this.junctionPhaseOffsetSec.get(nodeId) ?? 0;
    const t = (this.timeSec + offset) % SIGNAL_CYCLE_SEC;
    const activeGroup: 0 | 1 = t < MAIN_PHASE_SEC ? 0 : 1;
    if (activeGroup !== phaseGroup) return "red";
    const localT = activeGroup === 0 ? t : (t - MAIN_PHASE_SEC);
    const greenDur = activeGroup === 0 ? MAIN_GREEN_SEC : SIDE_GREEN_SEC;
    if (localT < greenDur) return "green";
    if (localT < greenDur + AMBER_SEC) return "amber";
    return "red";
  }

  /** Lookup the signal controlling vehicles traveling along `(edgeId, direction)` toward its exit node. */
  getApproachForEdgeTravel(edge: RoadEdge, direction: 1 | -1): {
    approach: SignalApproachDef;
    aspect: SignalAspect;
  } | null {
    const targetNodeId = direction === 1 ? edge.toNode : edge.fromNode;
    const app = this.approachByKey.get(`${targetNodeId}|${edge.id}|${direction}`);
    if (!app) return null;
    return {
      approach: app,
      aspect: this.getGroupAspect(targetNodeId, app.phaseGroup),
    };
  }

  /**
   * Detect if the player truck crossed a stop bar into an active RED signal.
   * Only triggers when moving forward > 5 km/h through an active Red aspect,
   * with a 25 s per-junction cooldown so a single pass never double-fines!
   */
  checkPlayerRedLight(
    playerX: number,
    playerZ: number,
    playerYaw: number,
    speedMps: number,
    nowSec: number,
  ): RedLightViolationEvent | null {
    const speedKmh = speedMps * 3.6;
    const fwdX = Math.sin(playerYaw);
    const fwdZ = Math.cos(playerYaw);

    for (const app of this.approaches) {
      let tr = this.playerTrackers.get(app.id);
      if (!tr) {
        tr = { wasBeforeBar: false, cooldownUntilSec: 0 };
        this.playerTrackers.set(app.id, tr);
      }

      const dx = playerX - app.stopX;
      const dz = playerZ - app.stopZ;
      const distSq = dx * dx + dz * dz;
      if (distSq > 36 * 36) {
        tr.wasBeforeBar = false;
        continue;
      }

      const appFwdX = Math.sin(app.travelYaw);
      const appFwdZ = Math.cos(app.travelYaw);
      const appRightX = Math.cos(app.travelYaw);
      const appRightZ = -Math.sin(app.travelYaw);

      // Signed longitudinal distance past stop bar (<0 = before bar, >0 = entered intersection!)
      const pastBar = dx * appFwdX + dz * appFwdZ;
      const latErr = Math.abs(dx * appRightX + dz * appRightZ);
      const headingDot = fwdX * appFwdX + fwdZ * appFwdZ;

      if (latErr > 4.6 || headingDot < 0.65) {
        tr.wasBeforeBar = false;
        continue;
      }

      if (pastBar < -0.6 && pastBar > -24) {
        tr.wasBeforeBar = true;
      } else if (tr.wasBeforeBar && pastBar >= 0.8 && pastBar <= 12.0) {
        tr.wasBeforeBar = false;
        const aspect = this.getGroupAspect(app.nodeId, app.phaseGroup);
        if (aspect === "red" && speedKmh > 5.0 && nowSec >= tr.cooldownUntilSec) {
          tr.cooldownUntilSec = nowSec + 25;
          return {
            nodeId: app.nodeId,
            nodeNameZh: app.nodeNameZh,
            edgeId: app.edgeId,
            fineNT: SIM_CONFIG.redLightFineNT,
            speedKmh: Math.round(speedKmh),
          };
        }
      }
    }
    return null;
  }

  resetTrackers(): void {
    this.playerTrackers.clear();
  }

  getSummary(): { junctionCount: number; approachCount: number; redCount: number; greenCount: number } {
    let redCount = 0;
    let greenCount = 0;
    for (const a of this.approaches) {
      const asp = this.getGroupAspect(a.nodeId, a.phaseGroup);
      if (asp === "red") redCount++;
      else if (asp === "green") greenCount++;
    }
    return {
      junctionCount: this.junctionPhaseOffsetSec.size,
      approachCount: this.approaches.length,
      redCount,
      greenCount,
    };
  }
}

/**
 * Babylon 3D Renderer for all 6 Signalized East Taiwan Intersections.
 * Renders every cantilevered pole, hood & active 3-aspect lens in ONLY 4 draw calls TOTAL!
 */
export class TrafficLightSystem {
  readonly scene: Scene;
  readonly controller: TrafficLightController;
  private readonly poleMaster: Mesh;
  private readonly redLensMaster: Mesh;
  private readonly amberLensMaster: Mesh;
  private readonly greenLensMaster: Mesh;
  private streetPlateMesh: Mesh | null = null;
  private streetPlateCount = 0;

  private readonly redBuf: Float32Array;
  private readonly amberBuf: Float32Array;
  private readonly greenBuf: Float32Array;
  private readonly zeroMat = Matrix.Scaling(0, 0, 0);
  private lastSignature = "";

  constructor(scene: Scene, graph: RoadGraph) {
    this.scene = scene;
    this.controller = new TrafficLightController(graph);

    const n = this.controller.approaches.length;
    // 2 lenses per approach (overhead horizontal head + eye-level vertical roadside head -> 0 extra draw calls!)
    this.redBuf = new Float32Array(Math.max(1, n * 2) * 16);
    this.amberBuf = new Float32Array(Math.max(1, n * 2) * 16);
    this.greenBuf = new Float32Array(Math.max(1, n * 2) * 16);

    this.poleMaster = this.buildPoleMaster();
    const { red, amber, green } = this.buildLensMasters();
    this.redLensMaster = red;
    this.amberLensMaster = amber;
    this.greenLensMaster = green;

    this.populateStaticPoles();
    this.buildStreetNamePlates(graph);
    this.syncLensStates(true);
  }

  /**
   * Phase 9: small bilingual Traditional-Chinese + English street-name plates
   * suspended under each cantilevered signal boom (merged into 1 SignAtlas draw).
   */
  private buildStreetNamePlates(graph: RoadGraph): void {
    const scene = this.scene;
    const atlas = SignAtlas.forScene(scene);
    const apps = this.controller.approaches;
    if (apps.length === 0) return;
    const parts: Mesh[] = [];
    for (const a of apps) {
      const edge = graph.getEdge(a.edgeId);
      let zh = "市區道路";
      let en = "Town Road";
      if (edge) {
        if (edge.routeCode === "台11線") { zh = "台11線 東海岸公路"; en = "PROV. HWY 11 COASTAL"; }
        else if (edge.routeCode === "台9線") { zh = "台9線 花東縱谷公路"; en = "PROV. HWY 9 RIFT VALLEY"; }
        else if (edge.routeCode === "台30線") { zh = "台30線 玉長公路"; en = "PROV. HWY 30 YUCHANG"; }
        else if (edge.routeCode === "台11甲") { zh = "台11甲 光豐公路"; en = "PROV. HWY 11A GUANGFENG"; }
        else if (edge.routeCode === "connector") { zh = "聯絡道"; en = "DEPOT CONNECTOR"; }
        else { zh = edge.nameZh.replace(/^台\d+線\s*/, ""); en = "EAST TAIWAN ROAD"; }
      }
      const right = worldRightFromYaw(a.travelYaw);
      const fwdX = Math.sin(a.travelYaw), fwdZ = Math.cos(a.travelYaw);
      const px = a.poleX + right.x * -2.95;
      const pz = a.poleZ + right.z * -2.95;
      const py = a.poleY - 0.05 + 5.20;
      for (const flip of [0, Math.PI]) {
        const plate = MeshBuilder.CreatePlane(`sigStreetPlate_${a.id}_${flip ? "b" : "a"}`, { width: 2.45, height: 0.50 }, scene);
        plate.position.set(px + fwdX * (flip ? -0.035 : 0.035), py, pz + fwdZ * (flip ? -0.035 : 0.035));
        plate.rotation.y = a.travelYaw + flip;
        atlas.applySlot(plate, `street:${zh}:${en}`, (ctx, w, h) => {
          ctx.fillStyle = "#0d5b47";
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = "#f4f7f5";
          ctx.lineWidth = 6;
          ctx.strokeRect(5, 5, w - 10, h - 10);
          ctx.fillStyle = "#ffffff";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          let fs = 44;
          ctx.font = `bold ${fs}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
          while (ctx.measureText(zh).width > w - 24 && fs > 20) {
            fs -= 2;
            ctx.font = `bold ${fs}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
          }
          ctx.fillText(zh, w / 2, h * 0.38);
          ctx.font = "bold 19px system-ui,sans-serif";
          ctx.fillStyle = "#d6efe4";
          ctx.fillText(en, w / 2, h * 0.74);
        });
        plate.computeWorldMatrix(true);
        plate.isPickable = false;
        parts.push(plate);
        this.streetPlateCount++;
      }
    }
    if (parts.length > 0) {
      const merged = parts.length > 1 ? Mesh.MergeMeshes(parts, true, true, undefined, false, false) : parts[0];
      if (merged) {
        merged.name = "trafficSignalStreetPlates";
        merged.material = atlas.material;
        merged.isPickable = false;
        merged.receiveShadows = false;
        merged.metadata = { ...(merged.metadata ?? {}), phase9StreetPlates: this.streetPlateCount };
        this.streetPlateMesh = merged;
      }
    }
  }

  getPhase9Stats(): { streetPlates: number; hasStreetPlateMesh: boolean; horizontal3LampHeads: number } {
    return {
      streetPlates: this.streetPlateCount,
      hasStreetPlateMesh: Boolean(this.streetPlateMesh),
      horizontal3LampHeads: this.controller.approaches.length,
    };
  }

  private buildPoleMaster(): Mesh {
    const scene = this.scene;
    const parts: Mesh[] = [];
    const addPart = (m: Mesh, hex: string) => {
      bakeHexToVertex(m, hex, scene);
      m.isPickable = false;
      parts.push(m);
    };

    // Vertical main steel pole on right curb (height 6.2 m)
    const mast = MeshBuilder.CreateCylinder("sigMast", { diameter: 0.24, height: 6.2, tessellation: 10 }, scene);
    mast.position.set(0, 3.1, 0);
    addPart(mast, "#3f464e");

    // High-vis yellow-black base collar
    const collar = MeshBuilder.CreateCylinder("sigCollar", { diameter: 0.30, height: 0.9, tessellation: 10 }, scene);
    collar.position.set(0, 0.95, 0);
    addPart(collar, "#e2b228");

    // Cantilevered horizontal boom extending LEFT (-X) over the driving lane
    const arm = MeshBuilder.CreateCylinder("sigArm", { diameter: 0.17, height: 4.45, tessellation: 10 }, scene);
    arm.rotation.z = Math.PI * 0.5;
    arm.position.set(-2.12, 5.46, 0);
    addPart(arm, "#3f464e");
    // Diagonal brace from mast to boom
    const brace = MeshBuilder.CreateCylinder("sigBrace", { diameter: 0.10, height: 1.30, tessellation: 8 }, scene);
    brace.rotation.z = -Math.PI * 0.27;
    brace.position.set(-0.62, 5.72, 0);
    addPart(brace, "#3f464e");
    // Two hanger straps suspending the MOTC housing below the boom
    for (const hx of [-3.58, -2.32]) {
      const hanger = MeshBuilder.CreateCylinder("sigHanger", { diameter: 0.09, height: 0.24, tessellation: 8 }, scene);
      hanger.position.set(hx, 5.30, 0);
      addPart(hanger, "#4b535a");
    }

    // Horizontal Taiwan-style MOTC 3-aspect signal housing (3 circular 30 cm lenses: R/A/G)
    // Housing center y = 5.10 m, height 0.62 m -> cantilever bottom clearance 4.79 m (4.6..5.6 required).
    const housing = MeshBuilder.CreateBox("sigHousing", { width: 1.62, height: 0.62, depth: 0.36 }, scene);
    housing.position.set(-2.95, 5.10, 0);
    addPart(housing, "#131b19");
    // High-visibility yellow border frame (thin, sits flush on housing perimeter, never a plain black slab)
    for (const y of [5.395, 4.805]) {
      const strip = MeshBuilder.CreateBox("sigHousingStrip", { width: 1.70, height: 0.075, depth: 0.40 }, scene);
      strip.position.set(-2.95, y, 0);
      addPart(strip, "#e2b228");
    }
    for (const dx of [-0.83, 0.83]) {
      const strip = MeshBuilder.CreateBox("sigHousingStripV", { width: 0.06, height: 0.52, depth: 0.39 }, scene);
      strip.position.set(-2.95 + dx, 5.10, 0);
      addPart(strip, "#e2b228");
    }
    // 3 recessed circular lens bezels (30 cm lenses) + hooded visors
    for (const dx of [-0.48, 0, 0.48]) {
      const bezel = MeshBuilder.CreateCylinder("sigBezel", { diameter: 0.44, height: 0.12, tessellation: 20 }, scene);
      bezel.rotation.x = Math.PI * 0.5;
      bezel.position.set(-2.95 + dx, 5.10, -0.19);
      addPart(bezel, "#2b3237");
      // Hooded visor: curved upper brow over each circular lens
      const hoodTop = MeshBuilder.CreateBox("sigHoodTop", { width: 0.44, height: 0.045, depth: 0.26 }, scene);
      hoodTop.position.set(-2.95 + dx, 5.345, -0.32);
      addPart(hoodTop, "#1b2226");
      const hoodSideA = MeshBuilder.CreateBox("sigHoodSide", { width: 0.045, height: 0.26, depth: 0.24 }, scene);
      hoodSideA.position.set(-2.95 + dx - 0.20, 5.22, -0.30);
      addPart(hoodSideA, "#1b2226");
      const hoodSideB = MeshBuilder.CreateBox("sigHoodSide", { width: 0.045, height: 0.26, depth: 0.24 }, scene);
      hoodSideB.position.set(-2.95 + dx + 0.20, 5.22, -0.30);
      addPart(hoodSideB, "#1b2226");
    }

    // Secondary vertical roadside 3-aspect head at driver eye height (circular mini lenses)
    const sideBox = MeshBuilder.CreateBox("sigSideBox", { width: 0.46, height: 1.28, depth: 0.30 }, scene);
    sideBox.position.set(-0.34, 3.65, -0.02);
    addPart(sideBox, "#131b19");
    for (const y of [4.32, 2.98]) {
      const sideRim = MeshBuilder.CreateBox("sigSideRim", { width: 0.52, height: 0.055, depth: 0.32 }, scene);
      sideRim.position.set(-0.34, y, -0.02);
      addPart(sideRim, "#e2b228");
    }
    for (const dy of [0.41, 0, -0.41]) {
      const sideBezel = MeshBuilder.CreateCylinder("sigSideBezel", { diameter: 0.40, height: 0.10, tessellation: 16 }, scene);
      sideBezel.rotation.x = Math.PI * 0.5;
      sideBezel.position.set(-0.34, 3.65 + dy, -0.17);
      addPart(sideBezel, "#2b3237");
    }

    const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
    merged.name = "trafficLightPoleMaster";
    merged.useVertexColors = true;
    merged.isPickable = false;
    merged.alwaysSelectAsActiveMesh = true;
    merged.metadata = {
      phase12Signal: {
        horizontal: true,
        lensSlots: 3,
        lensDiameterM: 0.30,
        housingWidthM: 1.62,
        housingHeightM: 0.62,
        cantileverClearanceM: MOTC_SIGNAL_SPEC.cantileverClearanceM,
        hoodedVisorCount: this.controller.approaches.length * MOTC_SIGNAL_SPEC.hoodedVisorsPerHead,
      },
    };
    return merged;
  }

  private buildLensMasters(): { red: Mesh; amber: Mesh; green: Mesh } {
    const scene = this.scene;
    const reg = MaterialRegistry.forScene(scene);
    const makeLens = (name: string, key: string, hex: string, slot: "red" | "amber" | "green"): Mesh => {
      // Real circular MOTC 30 cm diameter lens disc (cylinder baked to face local -Z).
      const m = MeshBuilder.CreateCylinder(name, { diameter: 0.30, height: 0.035, tessellation: 20 }, scene);
      m.rotation.x = Math.PI * 0.5;
      m.bakeCurrentTransformIntoVertices();
      m.rotation.x = 0;
      const mat = reg.getOrCreate(key, () => {
        const sm = new StandardMaterial(key, scene);
        const col = Color3.FromHexString(hex);
        sm.diffuseColor = col;
        sm.emissiveColor = col;
        sm.disableLighting = true;
        sm.freeze();
        return sm;
      });
      m.material = mat;
      m.isPickable = false;
      m.alwaysSelectAsActiveMesh = true;
      m.metadata = { phase12SignalLens: { shape: "cylinder", diameterM: 0.30, heightM: 0.035, slot } };
      return m;
    };
    return {
      red: makeLens("sigLensRedMaster", "sharedUnlitLampRed", "#ff2a22", "red"),
      amber: makeLens("sigLensAmberMaster", "sharedUnlitLampAmber", "#ffae14", "amber"),
      green: makeLens("sigLensGreenMaster", "sharedUnlitLampGreen", "#1ef272", "green"),
    };
  }

  private populateStaticPoles(): void {
    const n = this.controller.approaches.length;
    if (n === 0) {
      this.poleMaster.setEnabled(false);
      return;
    }
    const buf = new Float32Array(n * 16);
    for (let i = 0; i < n; i++) {
      const a = this.controller.approaches[i];
      const mat = Matrix.Compose(
        Vector3.One(),
        Quaternion.RotationYawPitchRoll(a.travelYaw, 0, 0),
        new Vector3(a.poleX, a.poleY - 0.05, a.poleZ),
      );
      mat.copyToArray(buf, i * 16);
    }
    this.poleMaster.thinInstanceSetBuffer("matrix", buf, 16, true);
  }

  private writeLensMatrix(buf: Float32Array, idx: number, a: SignalApproachDef, localX: number, localY: number, localZ: number, active: boolean): void {
    if (!active) {
      this.zeroMat.copyToArray(buf, idx * 16);
      return;
    }
    const right = worldRightFromYaw(a.travelYaw);
    const fwdX = Math.sin(a.travelYaw);
    const fwdZ = Math.cos(a.travelYaw);
    // localZ is along local +Z (forward travel direction); lenses sit on the -Z front face.
    const wx = a.poleX + right.x * localX + fwdX * localZ;
    const wy = a.poleY - 0.05 + localY;
    const wz = a.poleZ + right.z * localX + fwdZ * localZ;
    const mat = Matrix.Compose(
      Vector3.One(),
      Quaternion.RotationYawPitchRoll(a.travelYaw, 0, 0),
      new Vector3(wx, wy, wz),
    );
    mat.copyToArray(buf, idx * 16);
  }

  private syncLensStates(force = false): void {
    const apps = this.controller.approaches;
    if (apps.length === 0) return;

    let sig = "";
    for (let i = 0; i < apps.length; i++) {
      const a = apps[i];
      const asp = this.controller.getGroupAspect(a.nodeId, a.phaseGroup);
      sig += asp[0];
    }
    if (!force && sig === this.lastSignature) return;
    this.lastSignature = sig;

    for (let i = 0; i < apps.length; i++) {
      const a = apps[i];
      const asp = this.controller.getGroupAspect(a.nodeId, a.phaseGroup);
      // 1) Overhead horizontal MOTC head at y = 5.10 m (clearance 4.79 m):
      //    Left = Red (-3.43), Center = Amber (-2.95), Right = Green (-2.47)
      this.writeLensMatrix(this.redBuf, i * 2, a, -3.43, 5.10, -0.235, asp === "red");
      this.writeLensMatrix(this.amberBuf, i * 2, a, -2.95, 5.10, -0.235, asp === "amber");
      this.writeLensMatrix(this.greenBuf, i * 2, a, -2.47, 5.10, -0.235, asp === "green");
      // 2) Secondary eye-level vertical mast head: Top Red (4.06), Mid Amber (3.65), Bot Green (3.24)
      this.writeLensMatrix(this.redBuf, i * 2 + 1, a, -0.34, 4.06, -0.18, asp === "red");
      this.writeLensMatrix(this.amberBuf, i * 2 + 1, a, -0.34, 3.65, -0.18, asp === "amber");
      this.writeLensMatrix(this.greenBuf, i * 2 + 1, a, -0.34, 3.24, -0.18, asp === "green");
    }

    this.redLensMaster.thinInstanceSetBuffer("matrix", this.redBuf, 16, false);
    this.amberLensMaster.thinInstanceSetBuffer("matrix", this.amberBuf, 16, false);
    this.greenLensMaster.thinInstanceSetBuffer("matrix", this.greenBuf, 16, false);
  }

  /** Phase 12 WP12.2 QA: MOTC 3-aspect circular lens housing geometry spec. */
  getGeometrySpec() {
    const lensMeshes = [this.redLensMaster, this.amberLensMaster, this.greenLensMaster];
    const lensMeta = lensMeshes.map((m) => m.metadata?.phase12SignalLens ?? null);
    return {
      horizontalHeads: this.controller.approaches.length,
      lensSlots: MOTC_SIGNAL_SPEC.lensSlots,
      lensShape: "cylinder",
      lensDiameterM: MOTC_SIGNAL_SPEC.lensDiameterM,
      housingWidthM: MOTC_SIGNAL_SPEC.housingWidthM,
      housingHeightM: MOTC_SIGNAL_SPEC.housingHeightM,
      cantileverClearanceM: MOTC_SIGNAL_SPEC.cantileverClearanceM,
      clearanceMinM: MOTC_SIGNAL_SPEC.clearanceMinM,
      clearanceMaxM: MOTC_SIGNAL_SPEC.clearanceMaxM,
      clearanceInMOTC: MOTC_SIGNAL_SPEC.cantileverClearanceM >= MOTC_SIGNAL_SPEC.clearanceMinM && MOTC_SIGNAL_SPEC.cantileverClearanceM <= MOTC_SIGNAL_SPEC.clearanceMaxM,
      hoodedVisorCount: this.controller.approaches.length * 3,
      lensMetadata: lensMeta,
      lensThinInstanceCounts: lensMeshes.map((m) => m.thinInstanceCount ?? 0),
    };
  }

  update(dt: number): void {
    this.controller.update(dt);
    this.syncLensStates(false);
  }

  getMirrorMeshes(): Mesh[] {
    return [this.poleMaster];
  }
}
