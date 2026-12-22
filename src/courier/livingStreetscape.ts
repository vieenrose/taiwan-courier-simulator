/**
 * Living East-Taiwan Streetscape & `營業所` Yard Kit (M3.2 + M3.4 Visual Polish).
 *
 * Reuses existing `trimMat`, `m3_world_atlas`, and 1 soft alpha-feathered
 * `m3_beamPoolMat` DynamicTexture (zero extra PBR materials!):
 *  - `m3_parkedScootersBody` + `m3_parkedScootersTrim` (2 thin-instanced draws, 24 sculpted 125cc scooters)
 *  - `m3_ambientTraffic` (1 thin-instanced draw, 6 spline-following vehicles strictly in proper lane)
 *  - `m3_pedShirts` + `m3_pedDetails` (2 thin-instanced draws, 8 proper low-poly humans w/ neck, limbs, untinted skin/pants/cap)
 *  - `m3_depotYardKit` (sorting canopy `理貨月台` w/ bay-aligned pillars, `代收結繳機`, pre-trip lines)
 *  - `m3_depotFleetBody` + `m3_depotFleetTrim` (2 thin-instanced draws, 3 Town Ace commercial silhouettes w/ rims & stripes)
 *  - `m3_tunnelBeamPool` (soft alpha-feathered dual warm-white headlight cones for `玉長隧道` approach!)
 */

import {
  Color3,
  DynamicTexture,
  Matrix,
  Mesh,
  MeshBuilder,
  Quaternion,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import type { World } from "../world";
import { getContactBlobMaterial } from "../textures";
import { M3WorldAtlas } from "./m3WorldAtlas.ts";
import { M4CockpitLandmarkAtlas } from "./m4CockpitLandmarkAtlas.ts";
import {
  createTrafficPool,
  stepTrafficBrain,
  type TrafficAgentState,
  type TrafficIntersectionControl,
  type TrafficStepResult,
} from "./m5/index.ts";

export interface ParkedScooterSpec {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly colorHex: string;
}

export interface SplineTrafficAgent {
  readonly edgeId: string;
  s: number;
  readonly dir: 1 | -1;
  speedMps: number;
  readonly laneOffsetM: number;
  readonly colorHex: string;
  readonly scale: readonly [number, number, number];
  turnIndicator?: "none" | "left" | "right" | "hazard";
  yieldReason?: string;
  highBeamActive?: boolean;
  clearanceAheadM?: number;
}

export interface PedestrianSpec {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly shirtHex: string;
  readonly hasParcel?: boolean;
}

function vtx(mesh: Mesh, hex: string): Mesh {
  const c = Color3.FromHexString(hex);
  const n = mesh.getTotalVertices();
  const buf = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    buf[i * 4 + 0] = c.r;
    buf[i * 4 + 1] = c.g;
    buf[i * 4 + 2] = c.b;
    buf[i * 4 + 3] = 1;
  }
  mesh.setVerticesData("color", buf);
  return mesh;
}

function taperBox(m: Mesh, topScaleX: number, topScaleZ = 1, bottomScaleX = 1): Mesh {
  const p = m.getVerticesData("position");
  if (!p) return m;
  let minY = Infinity, maxY = -Infinity;
  for (let i = 1; i < p.length; i += 3) {
    if (p[i]! < minY) minY = p[i]!;
    if (p[i]! > maxY) maxY = p[i]!;
  }
  const span = Math.max(0.01, maxY - minY);
  for (let i = 0; i < p.length; i += 3) {
    const t = (p[i + 1]! - minY) / span;
    p[i] = p[i]! * (bottomScaleX + (topScaleX - bottomScaleX) * t);
    p[i + 2] = p[i + 2]! * (1 + (topScaleZ - 1) * t);
  }
  m.setVerticesData("position", p);
  m.createNormals(false);
  return m;
}

function mergeSafely(parts: Mesh[], name: string): Mesh {
  const m = Mesh.MergeMeshes(
    parts.filter((p) => p.getTotalVertices() > 0),
    true,
    true,
    undefined,
    false,
    false,
  );
  if (!m) throw new Error(`livingStreetscape: failed to merge ${name}`);
  m.name = name;
  m.receiveShadows = true;
  return m;
}

function buildSoftHeadlightConeTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture("m3_softBeamTex", { width: 256, height: 256 }, scene, false);
  tex.hasAlpha = true;
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, 256, 256);

  // Two smooth elliptical radial headlight pools strictly inside the canvas bounds
  // (>= 28 px pure-transparent margin on ALL 4 edges — zero diagonal hard cuts!).
  for (const cx of [100, 156] as const) {
    ctx.save();
    ctx.translate(cx, 150);
    ctx.scale(0.56, 1.0);
    const grad = ctx.createRadialGradient(0, 62, 4, 0, -6, 98);
    grad.addColorStop(0.0, "rgba(255, 244, 198, 0.44)");
    grad.addColorStop(0.35, "rgba(255, 236, 174, 0.22)");
    grad.addColorStop(0.70, "rgba(255, 226, 148, 0.07)");
    grad.addColorStop(1.0, "rgba(255, 220, 140, 0.0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, -6, 98, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  tex.update(false);
  return tex;
}

export class LivingStreetscapeSystem {
  readonly root: TransformNode;
  readonly parkedScootersBodyMesh: Mesh;
  readonly parkedScootersTrimMesh: Mesh;
  readonly ambientTrafficMesh: Mesh;
  readonly ambientTrafficLampsMesh: Mesh;
  readonly ambientTrafficBlinkersMesh: Mesh;
  readonly ambientTrafficBrakeMesh: Mesh;
  readonly pedShirtsMesh: Mesh;
  readonly pedDetailsMesh: Mesh;
  readonly tunnelBeamPool: Mesh;
  readonly tunnelBeamMat: StandardMaterial;
  readonly tunnelBeamTex: DynamicTexture;
  readonly depotYardNodes: TransformNode[] = [];
  readonly fleetBayBodyMesh: Mesh;
  readonly fleetBayTrimMesh: Mesh;
  readonly handoffPropMesh: Mesh;

  readonly parkedScooters: ParkedScooterSpec[] = [];
  readonly trafficAgents: SplineTrafficAgent[] = [];
  readonly agentWorldXZ: { x: number; z: number }[] = [];
  readonly pedestrians: PedestrianSpec[] = [];
  private readonly pedMatBuf: Float32Array;
  private cvsWalker: {
    index: number;
    baseX: number;
    baseY: number;
    baseZ: number;
    axisX: number;
    axisZ: number;
    yawFwd: number;
    yawBack: number;
    phase: number;
  } | null = null;
  readonly contactAoMesh: Mesh;

  private readonly world: World;
  private readonly trafficMatBuf: Float32Array;
  private readonly trafficColBuf: Float32Array;
  private readonly trafficLampMatBuf: Float32Array;
  private readonly trafficBlinkerMatBuf: Float32Array;
  private readonly trafficBrakeMatBuf: Float32Array;
  private trafficPool: readonly TrafficAgentState[] = [];
  private lastTrafficStep: TrafficStepResult | null = null;
  private blinkerPhaseSec = 0;
  private lockedBlinkerAgentIdx: number | null = null;
  private readonly tmpPos = new Vector3();
  private readonly tmpScale = new Vector3();
  private readonly tmpQuat = new Quaternion();
  private readonly tmpMat = new Matrix();

  constructor(
    scene: Scene,
    world: World,
    stops: readonly {
      readonly stopId: string;
      readonly archetype: string;
      readonly position: { x: number; y: number; z: number };
      readonly roadYawRad: number;
      readonly visualYawRad: number;
    }[],
    sharedTrimMat: StandardMaterial,
    sharedGlowMat: StandardMaterial,
  ) {
    this.world = world;
    this.root = new TransformNode("m3_livingStreetscapeRoot", scene);
    const m3Atlas = M3WorldAtlas.forScene(scene);

    // -----------------------------------------------------------------------
    // 1. Sculpted Tapered `騎樓` Parked Scooters (24 instances, 2 draws, +0 mats!)
    //    Split body (tinted per scooter color) vs trim (untinted tires/rims/seat/mirrors/plate).
    // -----------------------------------------------------------------------
    const scBodyParts: Mesh[] = [];
    const scTrimParts: Mesh[] = [];

    // Flat step-through lower deck + belly skirt
    const scDeck = taperBox(vtx(MeshBuilder.CreateBox("ls_scDeck", { width: 0.38, height: 0.09, depth: 0.56 }, scene), "#FFFFFF"), 1.0, 0.96, 0.86);
    scDeck.position.set(0, 0.27, 0.08);
    scDeck.bakeCurrentTransformIntoVertices();
    scBodyParts.push(scDeck);

    // Tapered rear body fairing sweeping back
    const scRear = taperBox(vtx(MeshBuilder.CreateBox("ls_scRear", { width: 0.44, height: 0.30, depth: 0.68 }, scene), "#FFFFFF"), 0.86, 0.92, 0.94);
    scRear.position.set(0, 0.46, -0.32);
    scRear.bakeCurrentTransformIntoVertices();
    scBodyParts.push(scRear);

    // Sloped front legshield apron + upper cowl
    const scShieldLow = taperBox(vtx(MeshBuilder.CreateBox("ls_scShL", { width: 0.44, height: 0.34, depth: 0.22 }, scene), "#FFFFFF"), 1.04, 0.78, 0.82);
    scShieldLow.position.set(0, 0.45, 0.44);
    scShieldLow.rotation.x = -0.28;
    scShieldLow.bakeCurrentTransformIntoVertices();
    scBodyParts.push(scShieldLow);

    const scShieldUp = taperBox(vtx(MeshBuilder.CreateBox("ls_scShU", { width: 0.45, height: 0.34, depth: 0.20 }, scene), "#FFFFFF"), 0.66, 0.74, 1.0);
    scShieldUp.position.set(0, 0.71, 0.39);
    scShieldUp.rotation.x = -0.32;
    scShieldUp.bakeCurrentTransformIntoVertices();
    scBodyParts.push(scShieldUp);

    // Arched front mudguard over front wheel
    const scFender = vtx(MeshBuilder.CreateCylinder("ls_scFend", { diameter: 0.46, height: 0.16, tessellation: 12, arc: 0.45 }, scene), "#FFFFFF");
    scFender.rotation.z = Math.PI / 2;
    scFender.rotation.x = -0.35;
    scFender.position.set(0, 0.24, 0.56);
    scFender.bakeCurrentTransformIntoVertices();
    scBodyParts.push(scFender);

    // Handlebar head pod
    const scPod = taperBox(vtx(MeshBuilder.CreateBox("ls_scPod", { width: 0.30, height: 0.16, depth: 0.18 }, scene), "#FFFFFF"), 0.78, 0.82, 1.0);
    scPod.position.set(0, 0.90, 0.36);
    scPod.bakeCurrentTransformIntoVertices();
    scBodyParts.push(scPod);

    // Untinted trim: contoured seat, dark rubber footboard, handlebar, mirrors, headlamp, white plate, wheels w/ silver rims!
    const scSeat = taperBox(vtx(MeshBuilder.CreateBox("ls_scSeat", { width: 0.35, height: 0.12, depth: 0.64 }, scene), "#2A3036"), 0.86, 0.92, 1.02);
    scSeat.position.set(0, 0.66, -0.24);
    scSeat.bakeCurrentTransformIntoVertices();
    scTrimParts.push(scSeat);

    const scMat = vtx(MeshBuilder.CreateBox("ls_scMat", { width: 0.34, height: 0.02, depth: 0.42 }, scene), "#1E242A");
    scMat.position.set(0, 0.32, 0.10);
    scMat.bakeCurrentTransformIntoVertices();
    scTrimParts.push(scMat);

    const scBar = vtx(MeshBuilder.CreateCylinder("ls_scBar", { diameter: 0.036, height: 0.62, tessellation: 8 }, scene), "#334155");
    scBar.rotation.z = Math.PI / 2;
    scBar.position.set(0, 0.89, 0.34);
    scBar.bakeCurrentTransformIntoVertices();
    scTrimParts.push(scBar);

    for (const sx of [-0.24, 0.24] as const) {
      const st = vtx(MeshBuilder.CreateCylinder(`ls_scSt_${sx}`, { diameter: 0.018, height: 0.20, tessellation: 6 }, scene), "#475569");
      st.position.set(sx, 1.00, 0.33);
      st.rotation.z = sx > 0 ? -0.22 : 0.22;
      st.bakeCurrentTransformIntoVertices();
      scTrimParts.push(st);
      const mir = vtx(MeshBuilder.CreateBox(`ls_scMir_${sx}`, { width: 0.10, height: 0.065, depth: 0.024 }, scene), "#CBD5E1");
      mir.position.set(sx * 1.18, 1.09, 0.32);
      mir.bakeCurrentTransformIntoVertices();
      scTrimParts.push(mir);
    }

    const scHl = vtx(MeshBuilder.CreateBox("ls_scHl", { width: 0.15, height: 0.08, depth: 0.04 }, scene), "#FEF3C7");
    scHl.position.set(0, 0.90, 0.46);
    scHl.bakeCurrentTransformIntoVertices();
    scTrimParts.push(scHl);

    const scPlate = vtx(MeshBuilder.CreateBox("ls_scPl", { width: 0.19, height: 0.10, depth: 0.018 }, scene), "#F8FAFC");
    scPlate.position.set(0, 0.38, -0.71);
    scPlate.rotation.x = -0.2;
    scPlate.bakeCurrentTransformIntoVertices();
    scTrimParts.push(scPlate);

    const scTail = vtx(MeshBuilder.CreateBox("ls_scTl", { width: 0.18, height: 0.065, depth: 0.03 }, scene), "#DC2626");
    scTail.position.set(0, 0.54, -0.68);
    scTail.bakeCurrentTransformIntoVertices();
    scTrimParts.push(scTail);

    for (const sz of [-0.48, 0.54] as const) {
      const tire = vtx(MeshBuilder.CreateCylinder(`ls_scW_${sz}`, { diameter: 0.40, height: 0.11, tessellation: 12 }, scene), "#1E2226");
      tire.rotation.z = Math.PI / 2;
      tire.position.set(0, 0.20, sz);
      tire.bakeCurrentTransformIntoVertices();
      scTrimParts.push(tire);
      const rim = vtx(MeshBuilder.CreateCylinder(`ls_scRim_${sz}`, { diameter: 0.22, height: 0.125, tessellation: 10 }, scene), "#CBD5E1");
      rim.rotation.z = Math.PI / 2;
      rim.position.set(0, 0.20, sz);
      rim.bakeCurrentTransformIntoVertices();
      scTrimParts.push(rim);
    }

    this.parkedScootersBodyMesh = mergeSafely(scBodyParts, "m3_parkedScootersBody");
    this.parkedScootersBodyMesh.material = sharedTrimMat;
    this.parkedScootersBodyMesh.parent = this.root;
    this.parkedScootersBodyMesh.isPickable = false;
    this.parkedScootersBodyMesh.alwaysSelectAsActiveMesh = true;

    this.parkedScootersTrimMesh = mergeSafely(scTrimParts, "m3_parkedScootersTrim");
    this.parkedScootersTrimMesh.material = sharedTrimMat;
    this.parkedScootersTrimMesh.parent = this.root;
    this.parkedScootersTrimMesh.isPickable = false;
    this.parkedScootersTrimMesh.alwaysSelectAsActiveMesh = true;

    const scooterColors = ["#2B7A9E", "#E63946", "#F1F5F9", "#3B9C73", "#475569", "#F59E0B", "#1D4ED8"];
    let scIdx = 0;
    for (const st of stops) {
      const vy = st.visualYawRad;
      const wfx = -Math.sin(vy), wfz = -Math.cos(vy);
      const wrx = Math.cos(vy), wrz = -Math.sin(vy);
      // M4.0: At `cvs`, park 2 scooters visibly inside the right-side painted `機車格` (`lat=+4.28/+5.02, fwd=1.05`)!
      const offsets: readonly [number, number][] =
        st.archetype === "toutian" || st.archetype === "guard_lobby"
          ? [[-5.6, 2.8], [-4.5, 2.8], [5.0, 2.8], [6.1, 2.8]]
          : st.archetype === "cvs"
            ? [[4.28, 0.85], [5.02, 1.25], [-5.6, -1.6]]
            : [[-5.4, 2.4], [-4.3, 2.4], [5.2, 2.4]];
      for (const [lat, fwd] of offsets) {
        this.parkedScooters.push({
          x: st.position.x + wrx * lat + wfx * fwd,
          y: st.position.y,
          z: st.position.z + wrz * lat + wfz * fwd,
          yaw: vy + (scIdx % 2 === 0 ? 0.14 : -0.10),
          colorHex: scooterColors[scIdx % scooterColors.length]!,
        });
        scIdx++;
      }
    }
    const scMatBuf = new Float32Array(this.parkedScooters.length * 16);
    const scColBuf = new Float32Array(this.parkedScooters.length * 4);
    this.parkedScooters.forEach((sc, i) => {
      this.tmpPos.set(sc.x, sc.y, sc.z);
      this.tmpScale.set(1, 1, 1);
      Quaternion.RotationYawPitchRollToRef(sc.yaw, 0, 0, this.tmpQuat);
      Matrix.ComposeToRef(this.tmpScale, this.tmpQuat, this.tmpPos, this.tmpMat);
      this.tmpMat.copyToArray(scMatBuf, i * 16);
      const c = Color3.FromHexString(sc.colorHex);
      scColBuf[i * 4 + 0] = c.r;
      scColBuf[i * 4 + 1] = c.g;
      scColBuf[i * 4 + 2] = c.b;
      scColBuf[i * 4 + 3] = 1;
    });
    this.parkedScootersBodyMesh.thinInstanceSetBuffer("matrix", scMatBuf, 16, false);
    this.parkedScootersBodyMesh.thinInstanceSetBuffer("color", scColBuf, 4, false);
    this.parkedScootersBodyMesh.thinInstanceCount = this.parkedScooters.length;
    this.parkedScootersTrimMesh.thinInstanceSetBuffer("matrix", scMatBuf.slice(), 16, false);
    this.parkedScootersTrimMesh.thinInstanceCount = this.parkedScooters.length;

    // M5.4: Sculpted realistic Taiwan sedan silhouette (sloped hood/trunk, raked cabin & windows,
    // 4 wheel arches + silver alloy hubs, front grille, white plates BKD-5128, dark ground contact AO!)
    const carParts: Mesh[] = [];
    // Soft dark ground contact AO shadow skirt directly under chassis
    const cAo = vtx(MeshBuilder.CreateBox("ls_carAo", { width: 1.54, height: 0.015, depth: 3.60 }, scene), "#161B20");
    cAo.position.set(0, 0.012, 0);
    cAo.bakeCurrentTransformIntoVertices();
    carParts.push(cAo);
    // Lower painted body tub (receives realistic pearl white / silver / slate navy instance color)
    const cLow = taperBox(vtx(MeshBuilder.CreateBox("ls_carLow", { width: 1.74, height: 0.46, depth: 4.24 }, scene), "#FFFFFF"), 0.96, 0.98, 1.0);
    cLow.position.set(0, 0.56, 0);
    cLow.bakeCurrentTransformIntoVertices();
    carParts.push(cLow);
    // Gently sloped front hood deck & rear trunk lip
    const cHood = taperBox(vtx(MeshBuilder.CreateBox("ls_cHood", { width: 1.62, height: 0.16, depth: 1.24 }, scene), "#FFFFFF"), 0.94, 0.96, 1.0);
    cHood.position.set(0, 0.84, 1.44);
    cHood.rotation.x = 0.08;
    cHood.bakeCurrentTransformIntoVertices();
    carParts.push(cHood);
    const cTrunk = taperBox(vtx(MeshBuilder.CreateBox("ls_cTrunk", { width: 1.60, height: 0.18, depth: 0.82 }, scene), "#FFFFFF"), 0.94, 0.94, 1.0);
    cTrunk.position.set(0, 0.86, -1.66);
    cTrunk.rotation.x = -0.05;
    cTrunk.bakeCurrentTransformIntoVertices();
    carParts.push(cTrunk);
    // Raked sedan cabin greenhouse + roof panel
    const cCab = taperBox(vtx(MeshBuilder.CreateBox("ls_carCab", { width: 1.56, height: 0.54, depth: 2.28 }, scene), "#FFFFFF"), 0.84, 0.72, 1.0);
    cCab.position.set(0, 1.06, -0.14);
    cCab.bakeCurrentTransformIntoVertices();
    carParts.push(cCab);
    // Glazed dark tinted windshield, rear glass & side window band
    const cGlass = taperBox(vtx(MeshBuilder.CreateBox("ls_carGlass", { width: 1.58, height: 0.36, depth: 2.02 }, scene), "#1E2D3B"), 0.86, 0.76, 0.98);
    cGlass.position.set(0, 1.06, -0.14);
    cGlass.bakeCurrentTransformIntoVertices();
    carParts.push(cGlass);
    // Front & rear dark bumper trim + front grille recess
    const cGrille = vtx(MeshBuilder.CreateBox("ls_cGrille", { width: 1.02, height: 0.22, depth: 0.08 }, scene), "#0F172A");
    cGrille.position.set(0, 0.58, 2.11);
    cGrille.bakeCurrentTransformIntoVertices();
    carParts.push(cGrille);
    const cRearDiff = vtx(MeshBuilder.CreateBox("ls_cDiff", { width: 1.58, height: 0.14, depth: 0.06 }, scene), "#1E293B");
    cRearDiff.position.set(0, 0.37, -2.09);
    cRearDiff.bakeCurrentTransformIntoVertices();
    carParts.push(cRearDiff);
    // M6.0: Crisp license plate ink + dark frame border on untinted/tinted car body;
    // the bright white plate backing (`>= 0.50` emissive/ambient floor) lives on
    // `m5_ambientTrafficBrakeLights` (untinted `m4Atlas.material`) so white plates stay
    // crisp & legible in trunk self-shadow and against pearl-white or dark sedans!
    for (const pz of [2.16, -2.16] as const) {
      const sign = pz > 0 ? 1 : -1;
      if (pz > 0) {
        const plate = vtx(MeshBuilder.CreateBox(`ls_cPl_${pz}`, { width: 0.46, height: 0.17, depth: 0.03 }, scene), "#F8FAFC");
        plate.position.set(0, 0.56, pz);
        plate.bakeCurrentTransformIntoVertices();
        carParts.push(plate);
      } else {
        // Subtle dark plate frame border behind untinted white rear plate
        const plateFrame = vtx(MeshBuilder.CreateBox(`ls_cPlF_${pz}`, { width: 0.50, height: 0.21, depth: 0.022 }, scene), "#334155");
        plateFrame.position.set(0, 0.56, pz + 0.008);
        plateFrame.bakeCurrentTransformIntoVertices();
        carParts.push(plateFrame);
      }
      // Crisp thin segmented plate glyph dashes (`BKD-5128` silhouette) leaving wide white margin!
      const inkLeft = vtx(MeshBuilder.CreateBox(`ls_cPlIL_${pz}`, { width: 0.13, height: 0.044, depth: 0.032 }, scene), "#1E293B");
      inkLeft.position.set(-0.095, 0.56, pz + sign * 0.010);
      inkLeft.bakeCurrentTransformIntoVertices();
      carParts.push(inkLeft);
      const inkRight = vtx(MeshBuilder.CreateBox(`ls_cPlIR_${pz}`, { width: 0.15, height: 0.044, depth: 0.032 }, scene), "#1E293B");
      inkRight.position.set(0.085, 0.56, pz + sign * 0.010);
      inkRight.bakeCurrentTransformIntoVertices();
      carParts.push(inkRight);
    }
    // 4 wing mirrors + 4 recessed dark wheel arches + tires + bright silver alloy rims!
    for (const sx of [-0.79, 0.79] as const) {
      const mir = vtx(MeshBuilder.CreateBox(`ls_cMir_${sx}`, { width: 0.16, height: 0.10, depth: 0.14 }, scene), "#263038");
      mir.position.set(sx * 1.08, 0.96, 0.56);
      mir.bakeCurrentTransformIntoVertices();
      carParts.push(mir);
      for (const sz of [-1.32, 1.32] as const) {
        const arch = vtx(MeshBuilder.CreateCylinder(`ls_cAr_${sx}_${sz}`, { diameter: 0.72, height: 0.24, tessellation: 12 }, scene), "#0F1418");
        arch.rotation.z = Math.PI / 2;
        arch.position.set(sx * 0.92, 0.34, sz);
        arch.bakeCurrentTransformIntoVertices();
        carParts.push(arch);
        const w = vtx(MeshBuilder.CreateCylinder(`ls_cw_${sx}_${sz}`, { diameter: 0.62, height: 0.22, tessellation: 12 }, scene), "#181C20");
        w.rotation.z = Math.PI / 2;
        w.position.set(sx, 0.31, sz);
        w.bakeCurrentTransformIntoVertices();
        carParts.push(w);
        const hub = vtx(MeshBuilder.CreateCylinder(`ls_ch_${sx}_${sz}`, { diameter: 0.36, height: 0.245, tessellation: 10 }, scene), "#D6DCE5");
        hub.rotation.z = Math.PI / 2;
        hub.position.set(sx, 0.31, sz);
        hub.bakeCurrentTransformIntoVertices();
        carParts.push(hub);
      }
    }
    this.ambientTrafficMesh = mergeSafely(carParts, "m3_ambientTraffic");
    this.ambientTrafficMesh.material = sharedTrimMat;
    this.ambientTrafficMesh.parent = this.root;
    this.ambientTrafficMesh.isPickable = false;
    this.ambientTrafficMesh.alwaysSelectAsActiveMesh = true;

    // M4.1: Unlit glowing oncoming headlamp lenses protruding past +2.11 (sharedGlowMat -> +0 extra mats!)
    const lampParts: Mesh[] = [];
    for (const hx of [-0.60, 0.60] as const) {
      const hl = MeshBuilder.CreateBox(`ls_hlGlow_${hx}`, { width: 0.38, height: 0.14, depth: 0.08 }, scene);
      hl.position.set(hx, 0.70, 2.13);
      hl.bakeCurrentTransformIntoVertices();
      lampParts.push(hl);
    }
    this.ambientTrafficLampsMesh = mergeSafely(lampParts, "m4_ambientTrafficHeadlamps");
    this.ambientTrafficLampsMesh.material = sharedGlowMat;
    this.ambientTrafficLampsMesh.parent = this.root;
    this.ambientTrafficLampsMesh.isPickable = false;
    this.ambientTrafficLampsMesh.alwaysSelectAsActiveMesh = true;

    // M5.4: Crisp glowing LEFT amber turn-indicator lenses (`#FFB347`, reusing m4_cockpit_landmark_atlas -> +0 mats!)
    const m4Atlas = M4CockpitLandmarkAtlas.forScene(scene);
    const blParts: Mesh[] = [];
    for (const bz of [2.14, -2.14] as const) {
      const bl = MeshBuilder.CreateBox(`ls_bl_L_${bz}`, { width: 0.28, height: 0.15, depth: 0.09 }, scene);
      bl.position.set(-0.68, 0.69, bz);
      bl.bakeCurrentTransformIntoVertices();
      m4Atlas.applyUv(bl, "paddy_golden_waves");
      blParts.push(bl);
    }
    this.ambientTrafficBlinkersMesh = mergeSafely(blParts, "m5_ambientTrafficBlinkers");
    this.ambientTrafficBlinkersMesh.material = m4Atlas.material;
    this.ambientTrafficBlinkersMesh.parent = this.root;
    this.ambientTrafficBlinkersMesh.isPickable = false;
    this.ambientTrafficBlinkersMesh.alwaysSelectAsActiveMesh = true;

    // M5.4: Glowing crimson rear brake-light bar (reusing lighthouse_stripe red band on m4_cockpit_landmark_atlas -> +0 mats, +1 draw!)
    const brParts: Mesh[] = [];
    for (const bx of [-0.62, 0.0, 0.62] as const) {
      const w = bx === 0 ? 0.44 : 0.36;
      const h = bx === 0 ? 0.08 : 0.14;
      const y = bx === 0 ? 0.96 : 0.72;
      const br = MeshBuilder.CreateBox(`ls_brk_${bx}`, { width: w, height: h, depth: 0.08 }, scene);
      br.position.set(bx, y, -2.135);
      br.bakeCurrentTransformIntoVertices();
      m4Atlas.applyUv(br, "crane_steel_red");
      brParts.push(br);
    }
    // M6.0: Untinted white rear Taiwan license plate (`>= 0.50` emissive/ambient floor via
    // `m4Atlas.material` lighthouse_stripe pure-white swatch -> +0 draws, +0 mats!)
    {
      const rPlate = MeshBuilder.CreateBox("ls_cRearPlateLit", { width: 0.46, height: 0.17, depth: 0.030 }, scene);
      rPlate.position.set(0, 0.56, -2.160);
      rPlate.bakeCurrentTransformIntoVertices();
      const rpUvs = rPlate.getVerticesData("uv");
      if (rpUvs) {
        const out = new Float32Array(rpUvs.length);
        const u0 = 20 / 2048, u1 = 92 / 2048;
        const vBot = 1 - 888 / 1024, vTop = 1 - 840 / 1024;
        for (let k = 0; k < rpUvs.length; k += 2) {
          out[k] = u0 + rpUvs[k]! * (u1 - u0);
          out[k + 1] = vBot + rpUvs[k + 1]! * (vTop - vBot);
        }
        rPlate.setVerticesData("uv", out);
      }
      brParts.push(rPlate);
    }
    this.ambientTrafficBrakeMesh = mergeSafely(brParts, "m5_ambientTrafficBrakeLights");
    this.ambientTrafficBrakeMesh.material = m4Atlas.material;
    this.ambientTrafficBrakeMesh.parent = this.root;
    this.ambientTrafficBrakeMesh.isPickable = false;
    this.ambientTrafficBrakeMesh.alwaysSelectAsActiveMesh = true;

    // M5.4: Upgraded 9-vehicle East-Taiwan lane-aware traffic pool with realistic sedan colors (pearl white, silver, slate navy!)
    this.trafficAgents.push(
      // TA11 coastal opposing lane cadence + same-lane follower
      { edgeId: "e_ta11_yanliao_fengbin", s: 392, dir: -1, speedMps: 9.0, laneOffsetM: -2.05, colorHex: "#E8EEF5", scale: [1.0, 1.0, 1.0] },
      { edgeId: "e_ta11_yanliao_fengbin", s: 545, dir: -1, speedMps: 12.5, laneOffsetM: -2.05, colorHex: "#465B75", scale: [0.97, 0.96, 0.98] },
      { edgeId: "e_ta11_yanliao_fengbin", s: 260, dir: 1, speedMps: 11.2, laneOffsetM: 2.05, colorHex: "#9AA5B4", scale: [0.98, 0.98, 0.99] },
      // Corridor traffic near 光復 & CVS street (junction turning / yielding — pearl white sedan!)
      { edgeId: "e_ta9_guangfu_ruisui", s: 120, dir: 1, speedMps: 11.5, laneOffsetM: 2.05, colorHex: "#E8EEF5", scale: [1.0, 1.0, 1.0] },
      { edgeId: "e_ta9_guangfu_ruisui", s: 78, dir: 1, speedMps: 11.0, laneOffsetM: 2.05, colorHex: "#465B75", scale: [0.96, 0.96, 0.96] },
      { edgeId: "e_guangfu_cross_w", s: 55, dir: -1, speedMps: 6.2, laneOffsetM: -1.95, colorHex: "#9AA5B4", scale: [0.94, 0.94, 0.94] },
      // Corridor traffic near 玉里 / 池上
      { edgeId: "e_ta9_yuli_chishang", s: 180, dir: -1, speedMps: 12.0, laneOffsetM: -2.05, colorHex: "#E8EEF5", scale: [1.0, 1.06, 1.02] },
      { edgeId: "e_ta9_yuli_chishang", s: 235, dir: 1, speedMps: 11.6, laneOffsetM: 2.05, colorHex: "#6B7C90", scale: [0.96, 0.98, 0.98] },
      // TA30 oncoming vehicle far ahead near tunnel
      { edgeId: "e_ta30_west_climb", s: 280, dir: -1, speedMps: 10.5, laneOffsetM: -2.05, colorHex: "#8C3B3B", scale: [0.96, 0.94, 0.96] },
    );
    this.trafficPool = createTrafficPool({
      corridorLengthM: 1200,
      southboundCount: 5,
      northboundCount: 4,
      corridorHighway: "台11線",
      coastalOpposingSpacingM: 26,
      desiredSpeedKmh: 52,
    });

    this.trafficMatBuf = new Float32Array(this.trafficAgents.length * 16);
    this.trafficColBuf = new Float32Array(this.trafficAgents.length * 4);
    this.trafficLampMatBuf = new Float32Array(this.trafficAgents.length * 16);
    this.trafficBlinkerMatBuf = new Float32Array(this.trafficAgents.length * 16);
    this.trafficBrakeMatBuf = new Float32Array(this.trafficAgents.length * 16);
    this.trafficAgents.forEach((ag, i) => {
      this.agentWorldXZ.push({ x: 0, z: 0 });
      const c = Color3.FromHexString(ag.colorHex);
      this.trafficColBuf[i * 4 + 0] = c.r;
      this.trafficColBuf[i * 4 + 1] = c.g;
      this.trafficColBuf[i * 4 + 2] = c.b;
      this.trafficColBuf[i * 4 + 3] = 1;
    });
    this.ambientTrafficMesh.thinInstanceSetBuffer("matrix", this.trafficMatBuf, 16, false);
    this.ambientTrafficMesh.thinInstanceSetBuffer("color", this.trafficColBuf, 4, false);
    this.ambientTrafficMesh.thinInstanceCount = this.trafficAgents.length;
    this.ambientTrafficLampsMesh.thinInstanceSetBuffer("matrix", this.trafficLampMatBuf, 16, false);
    this.ambientTrafficLampsMesh.thinInstanceCount = this.trafficAgents.length;
    this.ambientTrafficBlinkersMesh.thinInstanceSetBuffer("matrix", this.trafficBlinkerMatBuf, 16, false);
    this.ambientTrafficBlinkersMesh.thinInstanceCount = this.trafficAgents.length;
    this.ambientTrafficBrakeMesh.thinInstanceSetBuffer("matrix", this.trafficBrakeMatBuf, 16, false);
    this.ambientTrafficBrakeMesh.thinInstanceCount = this.trafficAgents.length;
    this.stepTraffic(0);

    // -----------------------------------------------------------------------
    // 3. Low-Poly Taiwan Humans (8 figures, 2 draws, +0 mats!)
    //    `m3_pedShirts` receives per-instance shirt/uniform color.
    //    `m3_pedDetails` is UNTINTED so skin (#F1C7A2), navy trousers (#1E293B),
    //    shoes (#111827), neck cylinder, hands, peaked cap & gold badge stay natural!
    // -----------------------------------------------------------------------
    const pShirtParts: Mesh[] = [];
    const pDetParts: Mesh[] = [];

    // Torso + sloped shoulders + dual upper sleeves
    const torso = taperBox(vtx(MeshBuilder.CreateBox("ls_pTorso", { width: 0.39, height: 0.50, depth: 0.22 }, scene), "#FFFFFF"), 1.06, 1.0, 0.90);
    torso.position.set(0, 1.05, 0);
    torso.bakeCurrentTransformIntoVertices();
    pShirtParts.push(torso);
    for (const sx of [-0.24, 0.24] as const) {
      const slv = vtx(MeshBuilder.CreateCylinder(`ls_pSlv_${sx}`, { diameter: 0.11, height: 0.26, tessellation: 8 }, scene), "#FFFFFF");
      slv.position.set(sx, 1.15, 0.04);
      slv.rotation.x = 0.55;
      slv.bakeCurrentTransformIntoVertices();
      pShirtParts.push(slv);
    }

    // Dual distinct navy trouser legs + dark shoes
    for (const sx of [-0.095, 0.095] as const) {
      const leg = vtx(MeshBuilder.CreateCylinder(`ls_pLeg_${sx}`, { diameterTop: 0.135, diameterBottom: 0.105, height: 0.74, tessellation: 8 }, scene), "#1E293B");
      leg.position.set(sx, 0.43, 0);
      leg.bakeCurrentTransformIntoVertices();
      pDetParts.push(leg);
      const shoe = vtx(MeshBuilder.CreateBox(`ls_pShoe_${sx}`, { width: 0.11, height: 0.08, depth: 0.22 }, scene), "#111827");
      shoe.position.set(sx, 0.04, 0.045);
      shoe.bakeCurrentTransformIntoVertices();
      pDetParts.push(shoe);
    }
    // Forearms & hands extended cleanly forward (+Z) to carry parcel
    for (const sx of [-0.22, 0.22] as const) {
      const arm = vtx(MeshBuilder.CreateCylinder(`ls_pArm_${sx}`, { diameter: 0.082, height: 0.26, tessellation: 8 }, scene), "#F1C7A2");
      arm.position.set(sx * 0.88, 1.05, 0.18);
      arm.rotation.x = 1.25;
      arm.bakeCurrentTransformIntoVertices();
      pDetParts.push(arm);
    }
    // Solid neck cylinder connecting torso cleanly to sculpted head (ZERO floating-head gap!)
    const neck = vtx(MeshBuilder.CreateCylinder("ls_pNeck", { diameter: 0.115, height: 0.14, tessellation: 8 }, scene), "#E8B992");
    neck.position.set(0, 1.33, 0);
    neck.bakeCurrentTransformIntoVertices();
    pDetParts.push(neck);

    const head = vtx(MeshBuilder.CreateSphere("ls_pHead", { diameter: 0.24, segments: 10 }, scene), "#F1C7A2");
    head.position.set(0, 1.48, 0.01);
    head.bakeCurrentTransformIntoVertices();
    pDetParts.push(head);

    // Clean navy hair/peaked cap + forward brim + tiny gold emblem badge
    const hair = vtx(MeshBuilder.CreateSphere("ls_pCap", { diameter: 0.255, segments: 10, slice: 0.52 }, scene), "#1E293B");
    hair.position.set(0, 1.50, 0.0);
    hair.bakeCurrentTransformIntoVertices();
    pDetParts.push(hair);
    const brim = vtx(MeshBuilder.CreateBox("ls_pBrim", { width: 0.18, height: 0.025, depth: 0.12 }, scene), "#0F172A");
    brim.position.set(0, 1.525, 0.13);
    brim.rotation.x = 0.12;
    brim.bakeCurrentTransformIntoVertices();
    pDetParts.push(brim);
    const badge = vtx(MeshBuilder.CreateBox("ls_pBadge", { width: 0.05, height: 0.04, depth: 0.02 }, scene), "#FACC15");
    badge.position.set(-0.09, 1.15, 0.12);
    badge.bakeCurrentTransformIntoVertices();
    pDetParts.push(badge);

    this.pedShirtsMesh = mergeSafely(pShirtParts, "m3_pedShirts");
    this.pedShirtsMesh.material = sharedTrimMat;
    this.pedShirtsMesh.parent = this.root;
    this.pedShirtsMesh.isPickable = false;
    this.pedShirtsMesh.alwaysSelectAsActiveMesh = true;

    this.pedDetailsMesh = mergeSafely(pDetParts, "m3_pedDetails");
    this.pedDetailsMesh.material = sharedTrimMat;
    this.pedDetailsMesh.parent = this.root;
    this.pedDetailsMesh.isPickable = false;
    this.pedDetailsMesh.alwaysSelectAsActiveMesh = true;

    const handoffProps: Mesh[] = [];
    // Realistic Taiwan daytime clothing: sky-blue/cream polos, light-blue guard uniform, coral/teal clerks!
    const pedShirtsByArchetype: Record<string, string> = {
      depot: "#0284C7",
      ibox: "#0F766E",
      toutian: "#F1F5F9",
      cvs: "#16A34A",
      smart_locker: "#EA580C",
      guard_lobby: "#7DD3FC", // crisp light-blue Taiwan security guard shirt!
    };
    stops.forEach((st, idx) => {
      const vy = st.visualYawRad;
      const wfx = -Math.sin(vy), wfz = -Math.cos(vy);
      const wrx = Math.cos(vy), wrz = -Math.sin(vy);
      // M4.1: Shift CVS clerk/walker onto the open glazed doorway walkway clearly past the right roll cage!
      const lat =
        st.archetype === "depot" ? -1.6 :
        st.archetype === "toutian" ? 0.35 :
        st.archetype === "guard_lobby" ? 1.65 :
        st.archetype === "cvs" ? 4.05 :
        1.8;
      const fwd =
        st.archetype === "depot" ? -1.3 :
        st.archetype === "toutian" ? 1.15 :
        st.archetype === "guard_lobby" ? -0.35 :
        st.archetype === "cvs" ? 2.55 :
        1.6;
      const px = st.position.x + wrx * lat + wfx * fwd;
      const pz = st.position.z + wrz * lat + wfz * fwd;
      const faceStreetYaw = vy + Math.PI; // +Z local faces OUT toward the street (`-sin(vy), -cos(vy)`)!
      const shirtHex = pedShirtsByArchetype[st.archetype] ?? (idx % 2 === 0 ? "#93C5FD" : "#F8FAFC");
      this.pedestrians.push({
        x: px,
        y: st.position.y + 0.12,
        z: pz,
        yaw: faceStreetYaw,
        shirtHex,
        hasParcel: st.archetype === "toutian" || st.archetype === "cvs",
      });
      if (st.archetype === "toutian" || st.archetype === "cvs") {
        // Tactile kraft parcel box held cleanly between forearms out front!
        const box = vtx(MeshBuilder.CreateBox(`ls_handoff_${idx}`, { width: 0.30, height: 0.22, depth: 0.26 }, scene), "#C89B64");
        box.position.set(px + wfx * 0.32, st.position.y + 1.16, pz + wfz * 0.32);
        box.rotation.y = faceStreetYaw;
        box.bakeCurrentTransformIntoVertices();
        handoffProps.push(box);
      }
    });
    // M4.1: Extra strolling customer routed visibly across the open glazed `8-TWELVE` front walkway (+1.2m clear of roll cage)
    const cvsStop = stops.find((s) => s.archetype === "cvs");
    if (cvsStop) {
      const vy = cvsStop.visualYawRad;
      const wfx = -Math.sin(vy), wfz = -Math.cos(vy), wrx = Math.cos(vy), wrz = -Math.sin(vy);
      const wx = cvsStop.position.x + wrx * 2.65 + wfx * 2.55;
      const wz = cvsStop.position.z + wrz * 2.65 + wfz * 2.55;
      this.cvsWalker = {
        index: this.pedestrians.length,
        baseX: wx,
        baseY: cvsStop.position.y,
        baseZ: wz,
        axisX: wrx,
        axisZ: wrz,
        yawFwd: vy + Math.PI * 0.5,
        yawBack: vy - Math.PI * 0.5,
        phase: 0.4,
      };
      this.pedestrians.push({
        x: wx,
        y: cvsStop.position.y,
        z: wz,
        yaw: vy + Math.PI * 0.5,
        shirtHex: "#0284C7",
      });
    }
    this.pedMatBuf = new Float32Array(this.pedestrians.length * 16);
    const pMatBuf = this.pedMatBuf;
    const pColBuf = new Float32Array(this.pedestrians.length * 4);
    this.pedestrians.forEach((ped, i) => {
      this.tmpPos.set(ped.x, ped.y, ped.z);
      this.tmpScale.set(1, 1, 1);
      Quaternion.RotationYawPitchRollToRef(ped.yaw, 0, 0, this.tmpQuat);
      Matrix.ComposeToRef(this.tmpScale, this.tmpQuat, this.tmpPos, this.tmpMat);
      this.tmpMat.copyToArray(pMatBuf, i * 16);
      const c = Color3.FromHexString(ped.shirtHex);
      pColBuf[i * 4 + 0] = c.r;
      pColBuf[i * 4 + 1] = c.g;
      pColBuf[i * 4 + 2] = c.b;
      pColBuf[i * 4 + 3] = 1;
    });
    this.pedShirtsMesh.thinInstanceSetBuffer("matrix", pMatBuf, 16, false);
    this.pedShirtsMesh.thinInstanceSetBuffer("color", pColBuf, 4, false);
    this.pedShirtsMesh.thinInstanceCount = this.pedestrians.length;
    this.pedDetailsMesh.thinInstanceSetBuffer("matrix", pMatBuf, 16, false);
    this.pedDetailsMesh.thinInstanceCount = this.pedestrians.length;

    this.handoffPropMesh = mergeSafely(
      handoffProps.length > 0 ? handoffProps : [MeshBuilder.CreateBox("ls_hoEmpty", { size: 0.01 }, scene)],
      "m3_handoffProps",
    );
    this.handoffPropMesh.material = sharedTrimMat;
    this.handoffPropMesh.parent = this.root;
    this.handoffPropMesh.isPickable = false;

    // M4.0: Soft circular contact-AO blobs under parked scooter tires & pedestrian shoes (1 thin-instanced draw, +0 mats!)
    this.contactAoMesh = MeshBuilder.CreateGround("m3_pedScooterContactAo", { width: 1, height: 1 }, scene);
    this.contactAoMesh.material = getContactBlobMaterial(scene);
    this.contactAoMesh.parent = this.root;
    this.contactAoMesh.isPickable = false;
    this.contactAoMesh.receiveShadows = false;
    const aoCount = this.parkedScooters.length + this.pedestrians.length;
    const aoBuf = new Float32Array(aoCount * 16);
    let aoIdx = 0;
    for (const sc of this.parkedScooters) {
      this.tmpPos.set(sc.x, sc.y + 0.015, sc.z);
      this.tmpScale.set(0.68, 1, 1.55);
      Quaternion.RotationYawPitchRollToRef(sc.yaw, 0, 0, this.tmpQuat);
      Matrix.ComposeToRef(this.tmpScale, this.tmpQuat, this.tmpPos, this.tmpMat);
      this.tmpMat.copyToArray(aoBuf, aoIdx++ * 16);
    }
    for (const ped of this.pedestrians) {
      this.tmpPos.set(ped.x, ped.y + 0.012, ped.z);
      this.tmpScale.set(0.56, 1, 0.56);
      this.tmpQuat.set(0, 0, 0, 1);
      Matrix.ComposeToRef(this.tmpScale, this.tmpQuat, this.tmpPos, this.tmpMat);
      this.tmpMat.copyToArray(aoBuf, aoIdx++ * 16);
    }
    this.contactAoMesh.thinInstanceSetBuffer("matrix", aoBuf, 16, false);
    this.contactAoMesh.thinInstanceCount = aoCount;

    // -----------------------------------------------------------------------
    // 4. East-Taiwan `營業所` Yard Kit + Upgraded Town Ace Commercial Fleet Bays
    //    (2 thin-instanced draws, +0 mats: untinted silver rims, glass, headlights, livery stripe!)
    // -----------------------------------------------------------------------
    const fvBodyParts: Mesh[] = [];
    const fvTrimParts: Mesh[] = [];

    const bCargo = vtx(MeshBuilder.CreateBox("ls_fvCargo", { width: 1.72, height: 1.36, depth: 2.86 }, scene), "#FFFFFF");
    bCargo.position.set(0, 1.19, -0.60);
    bCargo.bakeCurrentTransformIntoVertices();
    fvBodyParts.push(bCargo);
    const bCab = taperBox(vtx(MeshBuilder.CreateBox("ls_fvCab", { width: 1.66, height: 0.68, depth: 1.24 }, scene), "#FFFFFF"), 0.94, 0.92, 1.0);
    bCab.position.set(0, 0.84, 1.44);
    bCab.bakeCurrentTransformIntoVertices();
    fvBodyParts.push(bCab);
    const bRoof = taperBox(vtx(MeshBuilder.CreateBox("ls_fvRoof", { width: 1.60, height: 0.60, depth: 0.92 }, scene), "#FFFFFF"), 0.90, 0.82, 1.0);
    bRoof.position.set(0, 1.48, 1.20);
    bRoof.bakeCurrentTransformIntoVertices();
    fvBodyParts.push(bRoof);

    // M4.0: Glazed windshield w/ sky-reflection diagonal bands, rubber frame & wipers (+0 extra draws/mats!)
    const bWinFrame = vtx(MeshBuilder.CreateBox("ls_fvWinFrm", { width: 1.54, height: 0.52, depth: 0.05 }, scene), "#1E293B");
    bWinFrame.position.set(0, 1.46, 1.66);
    bWinFrame.rotation.x = -0.28;
    bWinFrame.bakeCurrentTransformIntoVertices();
    fvTrimParts.push(bWinFrame);
    const bWin = vtx(MeshBuilder.CreateBox("ls_fvWin", { width: 1.44, height: 0.44, depth: 0.058 }, scene), "#6086A8");
    bWin.position.set(0, 1.46, 1.675);
    bWin.rotation.x = -0.28;
    bWin.bakeCurrentTransformIntoVertices();
    fvTrimParts.push(bWin);
    for (const rx of [-0.36, 0.24] as const) {
      const sheen = vtx(MeshBuilder.CreateBox(`ls_fvSheen_${rx}`, { width: 0.14, height: 0.40, depth: 0.064 }, scene), "#CBE4F6");
      sheen.position.set(rx, 1.46, 1.682);
      sheen.rotation.x = -0.28;
      sheen.rotation.z = -0.45;
      sheen.bakeCurrentTransformIntoVertices();
      fvTrimParts.push(sheen);
    }
    for (const wx of [-0.32, 0.28] as const) {
      const wip = vtx(MeshBuilder.CreateBox(`ls_fvWip_${wx}`, { width: 0.36, height: 0.025, depth: 0.03 }, scene), "#0F172A");
      wip.position.set(wx, 1.29, 1.75);
      wip.rotation.z = 0.08;
      wip.bakeCurrentTransformIntoVertices();
      fvTrimParts.push(wip);
    }
    for (const sx of [-0.82, 0.82] as const) {
      const sw = vtx(MeshBuilder.CreateBox(`ls_fvSw_${sx}`, { width: 0.03, height: 0.44, depth: 0.72 }, scene), "#3B556E");
      sw.position.set(sx, 1.45, 1.24);
      sw.bakeCurrentTransformIntoVertices();
      fvTrimParts.push(sw);
      // Carrier teal-green livery stripe along both cargo flanks
      const stripe = vtx(MeshBuilder.CreateBox(`ls_fvStr_${sx}`, { width: 0.03, height: 0.22, depth: 2.74 }, scene), "#0F766E");
      stripe.position.set(sx * 1.06, 0.94, -0.60);
      stripe.bakeCurrentTransformIntoVertices();
      fvTrimParts.push(stripe);
      const stripeGold = vtx(MeshBuilder.CreateBox(`ls_fvStrG_${sx}`, { width: 0.035, height: 0.06, depth: 2.74 }, scene), "#F59E0B");
      stripeGold.position.set(sx * 1.062, 1.08, -0.60);
      stripeGold.bakeCurrentTransformIntoVertices();
      fvTrimParts.push(stripeGold);
      // Side mirrors
      const mir = vtx(MeshBuilder.CreateBox(`ls_fvMir_${sx}`, { width: 0.14, height: 0.22, depth: 0.06 }, scene), "#1E293B");
      mir.position.set(sx * 1.14, 1.38, 1.60);
      mir.bakeCurrentTransformIntoVertices();
      fvTrimParts.push(mir);
    }
    const bBmp = vtx(MeshBuilder.CreateBox("ls_fvBmp", { width: 1.72, height: 0.22, depth: 0.16 }, scene), "#334155");
    bBmp.position.set(0, 0.48, 2.04);
    bBmp.bakeCurrentTransformIntoVertices();
    fvTrimParts.push(bBmp);
    const bGrille = vtx(MeshBuilder.CreateBox("ls_fvGr", { width: 0.92, height: 0.20, depth: 0.08 }, scene), "#1E293B");
    bGrille.position.set(0, 0.72, 2.04);
    bGrille.bakeCurrentTransformIntoVertices();
    fvTrimParts.push(bGrille);
    for (const sx of [-0.62, 0.62] as const) {
      const hl = vtx(MeshBuilder.CreateBox(`ls_fvHl_${sx}`, { width: 0.28, height: 0.15, depth: 0.06 }, scene), "#FEF08A");
      hl.position.set(sx, 0.74, 2.05);
      hl.bakeCurrentTransformIntoVertices();
      fvTrimParts.push(hl);
    }
    for (const sx of [-0.74, 0.74] as const) {
      for (const sz of [-1.25, 1.25] as const) {
        const arch = vtx(MeshBuilder.CreateCylinder(`ls_fvArch_${sx}_${sz}`, { diameter: 0.72, height: 0.24, tessellation: 12 }, scene), "#111827");
        arch.rotation.z = Math.PI / 2;
        arch.position.set(sx * 0.92, 0.34, sz);
        arch.bakeCurrentTransformIntoVertices();
        fvTrimParts.push(arch);
        const tire = vtx(MeshBuilder.CreateCylinder(`ls_fvw_${sx}_${sz}`, { diameter: 0.62, height: 0.22, tessellation: 12 }, scene), "#1E2226");
        tire.rotation.z = Math.PI / 2;
        tire.position.set(sx, 0.31, sz);
        tire.bakeCurrentTransformIntoVertices();
        fvTrimParts.push(tire);
        const rim = vtx(MeshBuilder.CreateCylinder(`ls_fvr_${sx}_${sz}`, { diameter: 0.36, height: 0.24, tessellation: 10 }, scene), "#E2E8F0");
        rim.rotation.z = Math.PI / 2;
        rim.position.set(sx, 0.31, sz);
        rim.bakeCurrentTransformIntoVertices();
        fvTrimParts.push(rim);
      }
    }

    this.fleetBayBodyMesh = mergeSafely(fvBodyParts, "m3_depotFleetBody");
    this.fleetBayBodyMesh.material = sharedTrimMat;
    this.fleetBayBodyMesh.parent = this.root;
    this.fleetBayBodyMesh.isPickable = false;
    this.fleetBayBodyMesh.alwaysSelectAsActiveMesh = true;

    this.fleetBayTrimMesh = mergeSafely(fvTrimParts, "m3_depotFleetTrim");
    this.fleetBayTrimMesh.material = sharedTrimMat;
    this.fleetBayTrimMesh.parent = this.root;
    this.fleetBayTrimMesh.isPickable = false;
    this.fleetBayTrimMesh.alwaysSelectAsActiveMesh = true;

    const fbMatrices: number[] = [];
    const fbColors: number[] = [];
    const fleetColors = ["#F8FAFC", "#FEF08A", "#BAE6FD"];
    for (const st of stops) {
      if (st.archetype !== "depot") continue;
      const node = new TransformNode(`m3_depotYard_${st.stopId}`, scene);
      node.parent = this.root;
      node.position.set(st.position.x, st.position.y, st.position.z);
      node.rotation.y = st.visualYawRad;

      const yParts: Mesh[] = [];
      // Steel sorting canopy extension (`理貨月台`) flanking main depot bay
      const canopy = vtx(MeshBuilder.CreateBox("yd_canopy", { width: 9.2, height: 0.22, depth: 4.8 }, scene), "#1E6B4B");
      canopy.position.set(-7.6, 3.65, -0.2);
      yParts.push(canopy);
      // Canopy pillars aligned strictly BETWEEN the 3 parked van bays (ZERO pillar clipping through yellow van roof!)
      for (const px of [-11.95, -9.18, -6.52, -3.80] as const) {
        const col = vtx(MeshBuilder.CreateBox(`yd_col_${px}`, { width: 0.18, height: 3.65, depth: 0.18 }, scene), "#64748B");
        col.position.set(px, 1.825, -2.35);
        yParts.push(col);
      }
      // Raised sorting platform & yellow edge curb
      const dock = vtx(MeshBuilder.CreateBox("yd_dock", { width: 8.6, height: 0.42, depth: 2.8 }, scene), "#CBD5E1");
      dock.position.set(-7.6, 0.21, 0.7);
      yParts.push(dock);
      const curb = vtx(MeshBuilder.CreateBox("yd_curb", { width: 8.6, height: 0.08, depth: 0.20 }, scene), "#FACC15");
      curb.position.set(-7.6, 0.44, -0.65);
      yParts.push(curb);
      // Pre-trip maintenance/tire-check bay ground lines (`出車前檢點區`)
      for (const mx of [-2.2, 2.2] as const) {
        const ln = vtx(MeshBuilder.CreateBox(`yd_chk_${mx}`, { width: 0.14, height: 0.025, depth: 5.2 }, scene), "#22C55E");
        ln.position.set(mx, 0.018, -4.6);
        yParts.push(ln);
      }
      // M4.0: Low industrial perimeter curb + steel fence rails along dark earthen back wall behind depot
      const backCurb = vtx(MeshBuilder.CreateBox("yd_backCurb", { width: 15.6, height: 0.42, depth: 0.28 }, scene), "#94A3B8");
      backCurb.position.set(-4.6, 0.21, 2.25);
      yParts.push(backCurb);
      for (const ry of [0.85, 1.38] as const) {
        const rail = vtx(MeshBuilder.CreateBox(`yd_backRail_${ry}`, { width: 15.6, height: 0.06, depth: 0.06 }, scene), "#64748B");
        rail.position.set(-4.6, ry, 2.25);
        yParts.push(rail);
      }
      for (let fx = -12.2; fx <= 3.0; fx += 1.9) {
        const fp = vtx(MeshBuilder.CreateBox(`yd_backPost_${fx}`, { width: 0.08, height: 1.45, depth: 0.08 }, scene), "#475569");
        fp.position.set(fx, 0.725, 2.25);
        yParts.push(fp);
      }
      const yardMerged = mergeSafely(yParts, `m3_yard_${st.stopId}`);
      yardMerged.material = sharedTrimMat;
      yardMerged.parent = node;

      // `代收結繳機` COD remittance kiosk inside sorting canopy (`m3_world_atlas`!)
      const codKiosk = MeshBuilder.CreateBox(`yd_codKiosk_${st.stopId}`, { width: 0.78, height: 1.72, depth: 0.56 }, scene);
      codKiosk.position.set(-4.4, 1.28, 1.3);
      m3Atlas.applyUvFrontZ(codKiosk, "cvs_glass_posters", 0.78, 1.72);
      codKiosk.material = m3Atlas.material;
      codKiosk.parent = node;

      // 3 parked depot fleet vans inside clearly separated bays
      const vy = st.visualYawRad;
      const wrx = Math.cos(vy), wrz = -Math.sin(vy);
      const wfx = -Math.sin(vy), wfz = -Math.cos(vy);
      const vanLats = [-10.55, -7.85, -5.18];
      for (let k = 0; k < 3; k++) {
        const lat = vanLats[k]!;
        const fwd = 3.2;
        this.tmpPos.set(st.position.x + wrx * lat + wfx * fwd, st.position.y, st.position.z + wrz * lat + wfz * fwd);
        this.tmpScale.set(0.95, 0.95, 0.95);
        Quaternion.RotationYawPitchRollToRef(vy + Math.PI, 0, 0, this.tmpQuat);
        Matrix.ComposeToRef(this.tmpScale, this.tmpQuat, this.tmpPos, this.tmpMat);
        for (let m = 0; m < 16; m++) fbMatrices.push(this.tmpMat.m[m]!);
        const c = Color3.FromHexString(fleetColors[k % fleetColors.length]!);
        fbColors.push(c.r, c.g, c.b, 1);
      }
      this.depotYardNodes.push(node);
    }
    if (fbMatrices.length > 0) {
      const mBuf = new Float32Array(fbMatrices);
      this.fleetBayBodyMesh.thinInstanceSetBuffer("matrix", mBuf, 16, false);
      this.fleetBayBodyMesh.thinInstanceSetBuffer("color", new Float32Array(fbColors), 4, false);
      this.fleetBayBodyMesh.thinInstanceCount = fbMatrices.length / 16;
      this.fleetBayTrimMesh.thinInstanceSetBuffer("matrix", mBuf.slice(), 16, false);
      this.fleetBayTrimMesh.thinInstanceCount = fbMatrices.length / 16;
    } else {
      this.fleetBayBodyMesh.setEnabled(false);
      this.fleetBayTrimMesh.setEnabled(false);
    }

    // -----------------------------------------------------------------------
    // 5. Soft Alpha-Feathered Dual Headlight Cones (`m3_tunnelBeamPool`)
    //    Replaces sharp-edged beige quad w/ feathered warm-white cones!
    // -----------------------------------------------------------------------
    this.tunnelBeamTex = buildSoftHeadlightConeTexture(scene);
    this.tunnelBeamMat = new StandardMaterial("m3_beamPoolMat", scene);
    this.tunnelBeamMat.diffuseTexture = this.tunnelBeamTex;
    this.tunnelBeamMat.emissiveTexture = this.tunnelBeamTex;
    this.tunnelBeamMat.diffuseColor = Color3.Black();
    this.tunnelBeamMat.emissiveColor = new Color3(1.0, 0.90, 0.64);
    this.tunnelBeamMat.useAlphaFromDiffuseTexture = true;
    this.tunnelBeamMat.disableLighting = true;
    this.tunnelBeamMat.backFaceCulling = false;

    this.tunnelBeamPool = MeshBuilder.CreateGround("m3_tunnelBeamPool", { width: 5.2, height: 14.0 }, scene);
    this.tunnelBeamPool.position.set(0, 0.04, 9.2);
    this.tunnelBeamPool.bakeCurrentTransformIntoVertices();
    this.tunnelBeamPool.material = this.tunnelBeamMat;
    this.tunnelBeamPool.isPickable = false;
    this.tunnelBeamPool.setEnabled(false);

    void sharedGlowMat;
  }

  stepTraffic(
    dt: number,
    playerCtx?: {
      readonly x: number;
      readonly z: number;
      readonly speedMps: number;
      readonly isNight?: boolean;
      readonly curbParking?: boolean;
      readonly hazardOn?: boolean;
      readonly intersections?: readonly TrafficIntersectionControl[];
    },
  ): void {
    const safeDt = Math.max(0, Math.min(0.08, dt));
    this.blinkerPhaseSec += safeDt;
    const blinkOn = Math.floor(this.blinkerPhaseSec * 2.2) % 2 === 0;

    // Step pure M5 IDM-lite traffic brain (headway >= 4.5m, turn signals, night high-beam dip <= 60m)
    const pEdge = this.world.graph.getEdge("e_ta9_guangfu_ruisui") ?? this.world.graph.getEdge("e_ta11_yanliao_fengbin");
    const brainRes = stepTrafficBrain(this.trafficPool, {
      dtSeconds: safeDt,
      corridorLengthM: 1200,
      isNight: Boolean(playerCtx?.isNight),
      playerSplineS: playerCtx?.curbParking ? 420 : 120,
      playerSpeedMps: playerCtx?.speedMps ?? 0,
      playerLaneDirection: "southbound",
      playerCurbParking: Boolean(playerCtx?.curbParking),
      playerHazardLights: Boolean(playerCtx?.hazardOn),
      intersections: playerCtx?.intersections ?? [
        { splineS: 440, stopLineRadiusM: 14, signalPhase: "amber", crosswalkOccupied: false, turnIntent: "right" },
        { splineS: 780, stopLineRadiusM: 14, signalPhase: "green", crosswalkOccupied: false, turnIntent: "left" },
      ],
    });
    this.trafficPool = brainRes.agents;
    this.lastTrafficStep = brainRes;

    let anyAgentNear = false;
    let anyHeadlampVis = false;
    let anyBlinkerVis = false;
    for (let i = 0; i < this.trafficAgents.length; i++) {
      const ag = this.trafficAgents[i]!;
      const brainAg = brainRes.agents[i];
      if (brainAg) {
        ag.turnIndicator = brainAg.turnIndicator;
        ag.yieldReason = brainAg.yieldReason;
        ag.highBeamActive = brainAg.highBeamActive;
        ag.clearanceAheadM = brainAg.clearanceAheadM;
      }
      const edge = this.world.graph.getEdge(ag.edgeId);
      if (!edge) continue;

      // Apply live IDM-lite spacing & stopped-player headway yield directly on spline agents!
      let targetSpeed = ag.speedMps;
      if (playerCtx) {
        const smpNow = this.world.graph.sampleEdgeAtS(edge, ag.s);
        const ax = smpNow.x + smpNow.rx * ag.laneOffsetM;
        const az = smpNow.z + smpNow.rz * ag.laneOffsetM;
        const dPlayer = Math.hypot(playerCtx.x - ax, playerCtx.z - az);
        if (ag.dir === 1 && dPlayer < 24.0) {
          const aheadSmp = this.world.graph.sampleEdgeAtS(edge, Math.min(edge.length, ag.s + 3.0));
          const toPx = playerCtx.x - ax, toPz = playerCtx.z - az;
          const dot = toPx * (aheadSmp.tx * ag.dir) + toPz * (aheadSmp.tz * ag.dir);
          if (dot > 0 && dPlayer < 16.5) {
            targetSpeed = 0;
            ag.turnIndicator = playerCtx.curbParking ? "left" : "hazard";
            ag.yieldReason = "player_ahead_or_curb_park";
          } else if (dot > 0 && dPlayer < 26.0) {
            targetSpeed = Math.min(targetSpeed, Math.max(0, playerCtx.speedMps));
          }
        }
      }
      ag.s += ag.dir * targetSpeed * safeDt;
      if (ag.s > edge.length - 12) ag.s = 12;
      if (ag.s < 12) ag.s = edge.length - 12;
      const smp = this.world.graph.sampleEdgeAtS(edge, ag.s);
      const px = smp.x + smp.rx * ag.laneOffsetM;
      const pz = smp.z + smp.rz * ag.laneOffsetM;
      this.agentWorldXZ[i]!.x = px;
      this.agentWorldXZ[i]!.z = pz;
      const yaw = Math.atan2(smp.tx * ag.dir, smp.tz * ag.dir);
      this.tmpPos.set(px, smp.y, pz);
      this.tmpScale.set(ag.scale[0], ag.scale[1], ag.scale[2]);
      Quaternion.RotationYawPitchRollToRef(yaw, 0, 0, this.tmpQuat);
      Matrix.ComposeToRef(this.tmpScale, this.tmpQuat, this.tmpPos, this.tmpMat);
      this.tmpMat.copyToArray(this.trafficMatBuf, i * 16);

      // M6.0: Gate/attenuate AI headlamp flare sprites when parent vehicle center lies outside
      // camera frustum (eliminates stray edge/bottom-right daytime glare orbs!).
      const cam = this.root.getScene().activeCamera;
      let headlampVisible = true;
      if (cam) {
        const viewProj = cam.getTransformationMatrix();
        const centerV = new Vector3(px, smp.y + 0.85, pz);
        const ndc = Vector3.TransformCoordinates(centerV, viewProj);
        const inFront = ndc.z >= -1 && ndc.z <= 1;
        const inBounds = Math.abs(ndc.x) <= 0.96 && Math.abs(ndc.y) <= 0.96;
        if (!inFront || !inBounds) {
          headlampVisible = false;
        }
        // In daytime, hide headlamp flare sprites on same-direction receding traffic behind/near camera
        if (!playerCtx?.isNight && ag.dir === 1 && Vector3.Distance(cam.position, centerV) < 28) {
          headlampVisible = false;
        }
      }
      if (!headlampVisible) {
        this.tmpScale.set(0.0001, 0.0001, 0.0001);
        this.tmpPos.set(px, smp.y - 4.0, pz);
        Matrix.ComposeToRef(this.tmpScale, this.tmpQuat, this.tmpPos, this.tmpMat);
      } else if (brainAg && !brainAg.highBeamActive && playerCtx?.isNight) {
        anyHeadlampVis = true;
        // High-beam dipping within 60 m at night slightly narrows headlamp bloom scale!
        this.tmpScale.set(ag.scale[0] * 0.86, ag.scale[1] * 0.72, ag.scale[2]);
        Matrix.ComposeToRef(this.tmpScale, this.tmpQuat, this.tmpPos, this.tmpMat);
      } else {
        anyHeadlampVis = true;
      }
      if (!playerCtx || Math.hypot(px - playerCtx.x, pz - playerCtx.z) <= 260) {
        anyAgentNear = true;
      }
      this.tmpMat.copyToArray(this.trafficLampMatBuf, i * 16);

      // Always update rear crimson brake lights (active on yielding/braking/stopped vehicles!)
      this.tmpPos.set(px, smp.y, pz);
      this.tmpScale.set(ag.scale[0], ag.scale[1], ag.scale[2]);
      Quaternion.RotationYawPitchRollToRef(yaw, 0, 0, this.tmpQuat);
      Matrix.ComposeToRef(this.tmpScale, this.tmpQuat, this.tmpPos, this.tmpMat);
      this.tmpMat.copyToArray(this.trafficBrakeMatBuf, i * 16);

      // Render amber LEFT turn-indicator lenses ONLY when blinking on (or locked ON-phase for capture)!
      const forceLit = this.lockedBlinkerAgentIdx === i && ag.turnIndicator && ag.turnIndicator !== "none";
      const showBlink = (blinkOn || forceLit) && ag.turnIndicator && ag.turnIndicator !== "none";
      if (showBlink) {
        anyBlinkerVis = true;
        this.tmpScale.set(ag.scale[0], ag.scale[1], ag.scale[2]);
        Matrix.ComposeToRef(this.tmpScale, this.tmpQuat, this.tmpPos, this.tmpMat);
      } else {
        this.tmpScale.set(0.0001, 0.0001, 0.0001);
        this.tmpPos.set(px, smp.y - 4.0, pz);
        Matrix.ComposeToRef(this.tmpScale, this.tmpQuat, this.tmpPos, this.tmpMat);
      }
      this.tmpMat.copyToArray(this.trafficBlinkerMatBuf, i * 16);
    }
    const forceNear = this.lockedBlinkerAgentIdx !== null && this.lockedBlinkerAgentIdx >= 0;
    const near = anyAgentNear || forceNear;
    this.ambientTrafficMesh.setEnabled(near);
    this.ambientTrafficBrakeMesh.setEnabled(near);
    this.ambientTrafficLampsMesh.setEnabled(near && anyHeadlampVis);
    this.ambientTrafficBlinkersMesh.setEnabled(near && (anyBlinkerVis || forceNear));
    this.ambientTrafficMesh.thinInstanceBufferUpdated("matrix");
    this.ambientTrafficLampsMesh.thinInstanceBufferUpdated("matrix");
    this.ambientTrafficBlinkersMesh.thinInstanceBufferUpdated("matrix");
    this.ambientTrafficBrakeMesh.thinInstanceBufferUpdated("matrix");
    void pEdge;

    // Gently stroll CVS entrance customer across the glazed walkway (0 extra draws/mats)
    if (this.cvsWalker && safeDt > 0) {
      const w = this.cvsWalker;
      w.phase += safeDt * 0.45;
      const offset = Math.sin(w.phase) * 1.15;
      const wx = w.baseX + w.axisX * offset;
      const wz = w.baseZ + w.axisZ * offset;
      const yaw = Math.cos(w.phase) >= 0 ? w.yawFwd : w.yawBack;
      this.tmpPos.set(wx, w.baseY + 0.12, wz);
      this.tmpScale.set(1, 1, 1);
      Quaternion.RotationYawPitchRollToRef(yaw, 0, 0, this.tmpQuat);
      Matrix.ComposeToRef(this.tmpScale, this.tmpQuat, this.tmpPos, this.tmpMat);
      this.tmpMat.copyToArray(this.pedMatBuf, w.index * 16);
      this.pedShirtsMesh.thinInstanceBufferUpdated("matrix");
      this.pedDetailsMesh.thinInstanceBufferUpdated("matrix");
      this.pedestrians[w.index] = { ...this.pedestrians[w.index]!, x: wx, z: wz, yaw };
    }
  }

  /** M4.0: Stage the opposite-lane oncoming hero vehicle strictly ahead of player on `edgeId`. */
  stageOncomingHero(edgeId: string, playerX: number, playerZ: number, aheadM = 26.0): number {
    const edge = this.world.graph.getEdge(edgeId);
    const agIdx = this.trafficAgents.findIndex((a) => a.edgeId === edgeId && a.dir === -1);
    if (!edge || agIdx < 0) return -1;
    // Find nearest edge s to player
    let bestS = 0, bestD = Infinity;
    for (let s = 0; s <= edge.length; s += 2) {
      const smp = this.world.graph.sampleEdgeAtS(edge, s);
      const d = Math.hypot(smp.x - playerX, smp.z - playerZ);
      if (d < bestD) { bestD = d; bestS = s; }
    }
    const targetS = Math.max(14, Math.min(edge.length - 14, bestS + aheadM));
    this.trafficAgents[agIdx]!.s = targetS;
    this.stepTraffic(0);
    return Number(Math.hypot(this.agentWorldXZ[agIdx]!.x - playerX, this.agentWorldXZ[agIdx]!.z - playerZ).toFixed(2));
  }

  /** Closest oncoming opposite-lane distance to player (meters). */
  oncomingHeroDistanceM(playerX: number, playerZ: number, playerFwdX: number, playerFwdZ: number): number {
    let best = 999;
    for (let i = 0; i < this.trafficAgents.length; i++) {
      const ag = this.trafficAgents[i]!;
      const pt = this.agentWorldXZ[i]!;
      const dx = pt.x - playerX;
      const dz = pt.z - playerZ;
      const fwdDot = dx * playerFwdX + dz * playerFwdZ;
      if (fwdDot > 2.0 && ag.dir === -1) {
        const d = Math.hypot(dx, dz);
        if (d < best) best = d;
      }
    }
    return Number(best.toFixed(2));
  }

  /** M5.1/M6.1: Stage same-lane traffic queuing cleanly behind a stopped/curb-parking player for IDM-lite showcase. */
  stageTrafficBehindStoppedPlayer(edgeId: string, playerX: number, playerZ: number, behindDistM = 11.5, lockBlinkerOn = false): {
    readonly clearanceM: number;
    readonly turnIndicator: string;
    readonly yieldReason: string;
  } {
    const edge = this.world.graph.getEdge(edgeId);
    const agIdx = this.trafficAgents.findIndex((a) => a.edgeId === edgeId && a.dir === 1);
    if (!edge || agIdx < 0) return { clearanceM: 999, turnIndicator: "none", yieldReason: "none" };
    let bestS = 0, bestD = Infinity;
    for (let s = 0; s <= edge.length; s += 2) {
      const smp = this.world.graph.sampleEdgeAtS(edge, s);
      const d = Math.hypot(smp.x - playerX, smp.z - playerZ);
      if (d < bestD) { bestD = d; bestS = s; }
    }
    const targetS = Math.max(14, Math.min(edge.length - 14, bestS - behindDistM));
    const ag = this.trafficAgents[agIdx]!;
    ag.s = targetS;
    ag.turnIndicator = "left";
    ag.yieldReason = "player_ahead_or_curb_park";
    this.lockedBlinkerAgentIdx = lockBlinkerOn ? agIdx : null;
    this.blinkerPhaseSec = 0;
    this.stepTraffic(0, { x: playerX, z: playerZ, speedMps: 0, curbParking: true, hazardOn: true });
    // Force explicit visible amber blinker on staged yielding agent (even when dt=0)
    const smp = this.world.graph.sampleEdgeAtS(edge, ag.s);
    const px = smp.x + smp.rx * ag.laneOffsetM;
    const pz = smp.z + smp.rz * ag.laneOffsetM;
    const yaw = Math.atan2(smp.tx * ag.dir, smp.tz * ag.dir);
    this.tmpPos.set(px, smp.y, pz);
    this.tmpScale.set(ag.scale[0], ag.scale[1], ag.scale[2]);
    Quaternion.RotationYawPitchRollToRef(yaw, 0, 0, this.tmpQuat);
    Matrix.ComposeToRef(this.tmpScale, this.tmpQuat, this.tmpPos, this.tmpMat);
    this.tmpMat.copyToArray(this.trafficBlinkerMatBuf, agIdx * 16);
    this.ambientTrafficBlinkersMesh.thinInstanceBufferUpdated("matrix");
    const clr = Number(Math.hypot(px - playerX, pz - playerZ).toFixed(2));
    return { clearanceM: clr, turnIndicator: ag.turnIndicator, yieldReason: ag.yieldReason };
  }

  getTrafficBrainAudit(): {
    readonly poolSize: number;
    readonly minClearanceM: number;
    readonly collisionCount: number;
    readonly opposingMeanSpacingM: number;
    readonly dippedHighBeamCount: number;
    readonly yieldingAgentCount: number;
    readonly turnSignalActiveCount: number;
  } {
    const r = this.lastTrafficStep;
    const tsCount = this.trafficAgents.filter((a) => a.turnIndicator && a.turnIndicator !== "none").length;
    return {
      poolSize: this.trafficAgents.length,
      minClearanceM: r?.minClearanceM ?? 999,
      collisionCount: r?.collisionCount ?? 0,
      opposingMeanSpacingM: r?.opposingMeanSpacingM ?? 0,
      dippedHighBeamCount: r?.dippedHighBeamCount ?? 0,
      yieldingAgentCount: r?.yieldingAgentCount ?? 0,
      turnSignalActiveCount: tsCount,
    };
  }

  minTrafficClearanceM(playerX: number, playerZ: number): number {
    let minD = Infinity;
    for (const pt of this.agentWorldXZ) {
      const d = Math.hypot(pt.x - playerX, pt.z - playerZ);
      if (d < minD) minD = d;
    }
    return Number.isFinite(minD) ? Number(minD.toFixed(2)) : 999;
  }

  setExteriorCulledForBore(inBore: boolean): void {
    const show = !inBore;
    this.parkedScootersBodyMesh.setEnabled(show);
    this.parkedScootersTrimMesh.setEnabled(show);
    this.pedShirtsMesh.setEnabled(show);
    this.pedDetailsMesh.setEnabled(show);
    this.handoffPropMesh.setEnabled(show);
    this.contactAoMesh.setEnabled(show);
    this.fleetBayBodyMesh.setEnabled(show);
    this.fleetBayTrimMesh.setEnabled(show);
  }

  syncTunnelBeam(visible: boolean, x: number, y: number, z: number, yaw: number): void {
    this.tunnelBeamPool.setEnabled(visible);
    if (!visible) return;
    this.tunnelBeamPool.position.set(x, y, z);
    this.tunnelBeamPool.rotation.y = yaw;
  }

  dispose(): void {
    this.root.dispose(false, true);
    this.tunnelBeamPool.dispose();
    this.tunnelBeamMat.dispose();
    this.tunnelBeamTex.dispose();
  }
}
