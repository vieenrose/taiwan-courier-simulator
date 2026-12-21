/**
 * Living East-Taiwan Streetscape & `營業所` Yard Kit (M3.2).
 *
 * Zero new materials (strictly reuses `trimMat`, `sharedKitMat`, `m3_world_atlas`,
 * `sharedGlowMat`, and `getContactBlobMaterial`!), minimal thin-instanced draw calls:
 *  - `m3_parkedScooters` (1 thin-instanced draw, 22 colorful `騎樓` scooters along 光復/玉里/花蓮)
 *  - `m3_ambientTraffic` (1 thin-instanced draw, 6 spline-following Town Ace / sedans / scooters)
 *  - `m3_pedestrians` (1 thin-instanced draw, 8 figures: clerks, recipients, `警衛`, pedestrians)
 *  - `m3_depotYardKit` (merged sorting canopy `理貨月台`, `代收結繳機` COD kiosk, pre-trip bay markings,
 *    and 3 thin-instanced parked fleet vans at `花蓮美崙` / `玉里中山` depots)
 *  - `m3_tunnelBeamPool` (subtle warm headlight ground cone ahead of Tier 2B on `玉長隧道` approach!)
 */

import {
  Color3,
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
import { M3WorldAtlas } from "./m3WorldAtlas.ts";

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
  readonly speedMps: number;
  readonly laneOffsetM: number;
  readonly colorHex: string;
  readonly scale: readonly [number, number, number];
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

export class LivingStreetscapeSystem {
  readonly root: TransformNode;
  readonly parkedScootersMesh: Mesh;
  readonly ambientTrafficMesh: Mesh;
  readonly pedestriansMesh: Mesh;
  readonly tunnelBeamPool: Mesh;
  readonly tunnelBeamMat: StandardMaterial;
  readonly depotYardNodes: TransformNode[] = [];
  readonly fleetBayMesh: Mesh;
  readonly handoffPropMesh: Mesh;

  readonly parkedScooters: ParkedScooterSpec[] = [];
  readonly trafficAgents: SplineTrafficAgent[] = [];
  readonly pedestrians: PedestrianSpec[] = [];

  private readonly world: World;
  private readonly trafficMatBuf: Float32Array;
  private readonly trafficColBuf: Float32Array;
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
    // 1. Instanced `騎樓` Parked Scooters (22 instances, 1 draw, +0 mats!)
    // -----------------------------------------------------------------------
    const scParts: Mesh[] = [];
    const scBody = vtx(MeshBuilder.CreateBox("ls_scBody", { width: 0.44, height: 0.38, depth: 1.48 }, scene), "#FFFFFF");
    scBody.position.set(0, 0.46, 0);
    scBody.bakeCurrentTransformIntoVertices();
    scParts.push(scBody);
    const scApron = vtx(MeshBuilder.CreateBox("ls_scApron", { width: 0.46, height: 0.62, depth: 0.24 }, scene), "#FFFFFF");
    scApron.position.set(0, 0.66, 0.54);
    scApron.bakeCurrentTransformIntoVertices();
    scParts.push(scApron);
    const scSeat = vtx(MeshBuilder.CreateBox("ls_scSeat", { width: 0.34, height: 0.14, depth: 0.64 }, scene), "#2A3036");
    scSeat.position.set(0, 0.72, -0.18);
    scSeat.bakeCurrentTransformIntoVertices();
    scParts.push(scSeat);
    for (const sz of [-0.52, 0.56] as const) {
      const w = vtx(MeshBuilder.CreateCylinder(`ls_scW_${sz}`, { diameter: 0.40, height: 0.12, tessellation: 10 }, scene), "#1E2226");
      w.rotation.z = Math.PI / 2;
      w.position.set(0, 0.20, sz);
      w.bakeCurrentTransformIntoVertices();
      scParts.push(w);
    }
    this.parkedScootersMesh = mergeSafely(scParts, "m3_parkedScooters");
    this.parkedScootersMesh.material = sharedTrimMat;
    this.parkedScootersMesh.parent = this.root;
    this.parkedScootersMesh.isPickable = false;
    this.parkedScootersMesh.alwaysSelectAsActiveMesh = true;

    const scooterColors = ["#2B7A9E", "#E63946", "#F8FAFC", "#3B9C73", "#475569", "#F59E0B", "#1E3A8A"];
    let scIdx = 0;
    for (const st of stops) {
      const vy = st.visualYawRad;
      const wfx = -Math.sin(vy), wfz = -Math.cos(vy);
      const wrx = Math.cos(vy), wrz = -Math.sin(vy);
      // Place 3–4 parked commuter scooters cleanly flanking each stop curb!
      const offsets: readonly [number, number][] =
        st.archetype === "toutian" || st.archetype === "guard_lobby"
          ? [[-5.6, 2.8], [-4.5, 2.8], [5.0, 2.8], [6.1, 2.8]]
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
    this.parkedScootersMesh.thinInstanceSetBuffer("matrix", scMatBuf, 16, false);
    this.parkedScootersMesh.thinInstanceSetBuffer("color", scColBuf, 4, false);
    this.parkedScootersMesh.thinInstanceCount = this.parkedScooters.length;

    // -----------------------------------------------------------------------
    // 2. Spline-Following AI Ambient Traffic (6 vehicles, 1 draw, +0 mats!)
    // -----------------------------------------------------------------------
    const carParts: Mesh[] = [];
    const cLow = vtx(MeshBuilder.CreateBox("ls_carLow", { width: 1.72, height: 0.68, depth: 4.10 }, scene), "#FFFFFF");
    cLow.position.set(0, 0.64, 0);
    cLow.bakeCurrentTransformIntoVertices();
    carParts.push(cLow);
    const cCab = vtx(MeshBuilder.CreateBox("ls_carCab", { width: 1.56, height: 0.62, depth: 2.15 }, scene), "#FFFFFF");
    cCab.position.set(0, 1.24, -0.18);
    cCab.bakeCurrentTransformIntoVertices();
    carParts.push(cCab);
    const cGlass = vtx(MeshBuilder.CreateBox("ls_carGlass", { width: 1.60, height: 0.42, depth: 1.85 }, scene), "#243442");
    cGlass.position.set(0, 1.24, -0.16);
    cGlass.bakeCurrentTransformIntoVertices();
    carParts.push(cGlass);
    for (const sx of [-0.78, 0.78] as const) {
      for (const sz of [-1.25, 1.25] as const) {
        const w = vtx(MeshBuilder.CreateCylinder(`ls_cw_${sx}_${sz}`, { diameter: 0.62, height: 0.22, tessellation: 10 }, scene), "#1B1F23");
        w.rotation.z = Math.PI / 2;
        w.position.set(sx, 0.31, sz);
        w.bakeCurrentTransformIntoVertices();
        carParts.push(w);
      }
    }
    this.ambientTrafficMesh = mergeSafely(carParts, "m3_ambientTraffic");
    this.ambientTrafficMesh.material = sharedTrimMat;
    this.ambientTrafficMesh.parent = this.root;
    this.ambientTrafficMesh.isPickable = false;
    this.ambientTrafficMesh.alwaysSelectAsActiveMesh = true;

    this.trafficAgents.push(
      // Oncoming Town Ace / sedan right downrange on wet 台11!
      { edgeId: "e_ta11_yanliao_fengbin", s: 625, dir: -1, speedMps: 14.5, laneOffsetM: -1.85, colorHex: "#E2E8F0", scale: [1.0, 1.0, 1.0] },
      { edgeId: "e_ta11_yanliao_fengbin", s: 470, dir: 1, speedMps: 13.0, laneOffsetM: 1.85, colorHex: "#2563EB", scale: [0.95, 0.92, 0.98] },
      // Corridor traffic near 光復 & CVS street
      { edgeId: "e_ta9_guangfu_ruisui", s: 120, dir: 1, speedMps: 11.5, laneOffsetM: 1.85, colorHex: "#F59E0B", scale: [0.98, 1.05, 1.0] },
      { edgeId: "e_guangfu_cross_w", s: 55, dir: -1, speedMps: 6.2, laneOffsetM: -1.75, colorHex: "#38BDF8", scale: [0.92, 0.92, 0.92] },
      // Corridor traffic near 玉里
      { edgeId: "e_ta9_yuli_chishang", s: 180, dir: -1, speedMps: 12.0, laneOffsetM: -1.85, colorHex: "#CBD5E1", scale: [1.0, 1.12, 1.04] },
      // TA30 oncoming vehicle far ahead near tunnel
      { edgeId: "e_ta30_west_climb", s: 280, dir: -1, speedMps: 10.5, laneOffsetM: -1.85, colorHex: "#DC2626", scale: [0.94, 0.92, 0.94] },
    );

    this.trafficMatBuf = new Float32Array(this.trafficAgents.length * 16);
    this.trafficColBuf = new Float32Array(this.trafficAgents.length * 4);
    this.trafficAgents.forEach((ag, i) => {
      const c = Color3.FromHexString(ag.colorHex);
      this.trafficColBuf[i * 4 + 0] = c.r;
      this.trafficColBuf[i * 4 + 1] = c.g;
      this.trafficColBuf[i * 4 + 2] = c.b;
      this.trafficColBuf[i * 4 + 3] = 1;
    });
    this.ambientTrafficMesh.thinInstanceSetBuffer("matrix", this.trafficMatBuf, 16, false);
    this.ambientTrafficMesh.thinInstanceSetBuffer("color", this.trafficColBuf, 4, false);
    this.ambientTrafficMesh.thinInstanceCount = this.trafficAgents.length;
    this.stepTraffic(0);

    // -----------------------------------------------------------------------
    // 3. Low-Poly Pedestrians, Store Clerks, Recipients & `警衛` (8 figures, 1 draw!)
    // -----------------------------------------------------------------------
    const pedParts: Mesh[] = [];
    const legs = vtx(MeshBuilder.CreateBox("ls_pedLegs", { width: 0.30, height: 0.78, depth: 0.22 }, scene), "#334155");
    legs.position.set(0, 0.39, 0);
    legs.bakeCurrentTransformIntoVertices();
    pedParts.push(legs);
    const torso = vtx(MeshBuilder.CreateBox("ls_pedTorso", { width: 0.38, height: 0.56, depth: 0.24 }, scene), "#FFFFFF");
    torso.position.set(0, 1.06, 0);
    torso.bakeCurrentTransformIntoVertices();
    pedParts.push(torso);
    const head = vtx(MeshBuilder.CreateSphere("ls_pedHead", { diameter: 0.26, segments: 8 }, scene), "#F1C7A2");
    head.position.set(0, 1.50, 0);
    head.bakeCurrentTransformIntoVertices();
    pedParts.push(head);
    const cap = vtx(MeshBuilder.CreateBox("ls_pedCap", { width: 0.24, height: 0.08, depth: 0.28 }, scene), "#1E293B");
    cap.position.set(0, 1.62, 0.03);
    cap.bakeCurrentTransformIntoVertices();
    pedParts.push(cap);
    this.pedestriansMesh = mergeSafely(pedParts, "m3_pedestrians");
    this.pedestriansMesh.material = sharedTrimMat;
    this.pedestriansMesh.parent = this.root;
    this.pedestriansMesh.isPickable = false;
    this.pedestriansMesh.alwaysSelectAsActiveMesh = true;

    const handoffProps: Mesh[] = [];
    const pedShirts = ["#0EA5E9", "#1E40AF", "#F97316", "#15803D", "#64748B", "#DC2626", "#1D4ED8", "#0F766E"];
    stops.forEach((st, idx) => {
      const vy = st.visualYawRad;
      const wfx = -Math.sin(vy), wfz = -Math.cos(vy);
      const wrx = Math.cos(vy), wrz = -Math.sin(vy);
      const lat = st.archetype === "toutian" ? -0.25 : st.archetype === "guard_lobby" ? -1.1 : st.archetype === "cvs" ? 0.6 : 1.8;
      const fwd = st.archetype === "toutian" ? 1.85 : st.archetype === "guard_lobby" ? 0.9 : 1.6;
      const px = st.position.x + wrx * lat + wfx * fwd;
      const pz = st.position.z + wrz * lat + wfz * fwd;
      this.pedestrians.push({
        x: px,
        y: st.position.y + 0.12,
        z: pz,
        yaw: vy,
        shirtHex: pedShirts[idx % pedShirts.length]!,
        hasParcel: st.archetype === "toutian" || st.archetype === "cvs",
      });
      if (st.archetype === "toutian" || st.archetype === "cvs") {
        // Tactile parcel/COD handoff box held in front of recipient!
        const box = vtx(MeshBuilder.CreateBox(`ls_handoff_${idx}`, { width: 0.28, height: 0.20, depth: 0.28 }, scene), "#C89B64");
        box.position.set(px + wfx * 0.26, st.position.y + 1.12, pz + wfz * 0.26);
        box.rotation.y = vy;
        box.bakeCurrentTransformIntoVertices();
        handoffProps.push(box);
      }
    });
    // Extra strolling pedestrian near 光復 CVS curb
    const cvsStop = stops.find((s) => s.archetype === "cvs");
    if (cvsStop) {
      const vy = cvsStop.visualYawRad;
      const wfx = -Math.sin(vy), wfz = -Math.cos(vy), wrx = Math.cos(vy), wrz = -Math.sin(vy);
      this.pedestrians.push({
        x: cvsStop.position.x - wrx * 3.8 + wfx * 2.2,
        y: cvsStop.position.y,
        z: cvsStop.position.z - wrz * 3.8 + wfz * 2.2,
        yaw: vy + Math.PI * 0.5,
        shirtHex: "#E11D48",
      });
    }
    const pMatBuf = new Float32Array(this.pedestrians.length * 16);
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
    this.pedestriansMesh.thinInstanceSetBuffer("matrix", pMatBuf, 16, false);
    this.pedestriansMesh.thinInstanceSetBuffer("color", pColBuf, 4, false);
    this.pedestriansMesh.thinInstanceCount = this.pedestrians.length;

    this.handoffPropMesh = mergeSafely(
      handoffProps.length > 0 ? handoffProps : [MeshBuilder.CreateBox("ls_hoEmpty", { size: 0.01 }, scene)],
      "m3_handoffProps",
    );
    this.handoffPropMesh.material = sharedTrimMat;
    this.handoffPropMesh.parent = this.root;
    this.handoffPropMesh.isPickable = false;

    // -----------------------------------------------------------------------
    // 4. East-Taiwan `營業所` Yard Kit at depot stops (sorting canopy `理貨月台`,
    //    `代收結繳機` COD kiosk, pre-trip maintenance bay markings, parked fleet vans!)
    // -----------------------------------------------------------------------
    // Realistic stepped Town Ace / delivery van silhouette for parked depot fleet bays!
    const bayParts: Mesh[] = [];
    const bCargo = vtx(MeshBuilder.CreateBox("ls_fvCargo", { width: 1.72, height: 1.38, depth: 2.95 }, scene), "#FFFFFF");
    bCargo.position.set(0, 1.18, -0.58);
    bCargo.bakeCurrentTransformIntoVertices();
    bayParts.push(bCargo);
    const bCab = vtx(MeshBuilder.CreateBox("ls_fvCab", { width: 1.66, height: 0.72, depth: 1.18 }, scene), "#FFFFFF");
    bCab.position.set(0, 0.85, 1.46);
    bCab.bakeCurrentTransformIntoVertices();
    bayParts.push(bCab);
    const bRoof = vtx(MeshBuilder.CreateBox("ls_fvRoof", { width: 1.62, height: 0.62, depth: 0.92 }, scene), "#FFFFFF");
    bRoof.position.set(0, 1.50, 1.24);
    bRoof.bakeCurrentTransformIntoVertices();
    bayParts.push(bRoof);
    const bWin = vtx(MeshBuilder.CreateBox("ls_fvWin", { width: 1.56, height: 0.52, depth: 0.08 }, scene), "#243442");
    bWin.position.set(0, 1.48, 1.72);
    bWin.rotation.x = -0.22;
    bWin.bakeCurrentTransformIntoVertices();
    bayParts.push(bWin);
    const bGrille = vtx(MeshBuilder.CreateBox("ls_fvGrille", { width: 1.10, height: 0.24, depth: 0.08 }, scene), "#1E293B");
    bGrille.position.set(0, 0.72, 2.06);
    bGrille.bakeCurrentTransformIntoVertices();
    bayParts.push(bGrille);
    for (const sx of [-0.74, 0.74] as const) {
      for (const sz of [-1.25, 1.25] as const) {
        const w = vtx(MeshBuilder.CreateCylinder(`ls_fvw_${sx}_${sz}`, { diameter: 0.62, height: 0.22, tessellation: 10 }, scene), "#1E2226");
        w.rotation.z = Math.PI / 2;
        w.position.set(sx, 0.31, sz);
        w.bakeCurrentTransformIntoVertices();
        bayParts.push(w);
      }
    }
    this.fleetBayMesh = mergeSafely(bayParts, "m3_depotFleetBays");
    this.fleetBayMesh.material = sharedTrimMat;
    this.fleetBayMesh.parent = this.root;
    this.fleetBayMesh.isPickable = false;
    this.fleetBayMesh.alwaysSelectAsActiveMesh = true;

    const fbMatrices: number[] = [];
    const fbColors: number[] = [];
    const fleetColors = ["#F8FAFC", "#FDE68A", "#BFDBFE"];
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
      for (const px of [-11.8, -7.6, -3.6] as const) {
        const col = vtx(MeshBuilder.CreateBox(`yd_col_${px}`, { width: 0.22, height: 3.65, depth: 0.22 }, scene), "#64748B");
        col.position.set(px, 1.825, -2.3);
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
      const yardMerged = mergeSafely(yParts, `m3_yard_${st.stopId}`);
      yardMerged.material = sharedTrimMat;
      yardMerged.parent = node;

      // `代收結繳機` COD remittance kiosk inside sorting canopy (`m3_world_atlas`!)
      const codKiosk = MeshBuilder.CreateBox(`yd_codKiosk_${st.stopId}`, { width: 0.78, height: 1.72, depth: 0.56 }, scene);
      codKiosk.position.set(-4.4, 1.28, 1.3);
      m3Atlas.applyUvFrontZ(codKiosk, "cvs_glass_posters", 0.78, 1.72);
      codKiosk.material = m3Atlas.material;
      codKiosk.parent = node;

      // 3 parked depot fleet vans inside sorting bays
      const vy = st.visualYawRad;
      const wrx = Math.cos(vy), wrz = -Math.sin(vy);
      const wfx = -Math.sin(vy), wfz = -Math.cos(vy);
      for (let k = 0; k < 3; k++) {
        const lat = -10.5 + k * 2.65;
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
      this.fleetBayMesh.thinInstanceSetBuffer("matrix", new Float32Array(fbMatrices), 16, false);
      this.fleetBayMesh.thinInstanceSetBuffer("color", new Float32Array(fbColors), 4, false);
      this.fleetBayMesh.thinInstanceCount = fbMatrices.length / 16;
    } else {
      this.fleetBayMesh.setEnabled(false);
    }

    // -----------------------------------------------------------------------
    // 5. Subtle Warm Headlight Cone Pool (`m3_tunnelBeamPool`) for 玉長隧道!
    //    (1 tiny translucent material; NOT named headlightBeamFloor/Triangle)
    // -----------------------------------------------------------------------
    this.tunnelBeamMat = new StandardMaterial("m3_beamPoolMat", scene);
    this.tunnelBeamMat.diffuseColor = Color3.Black();
    this.tunnelBeamMat.emissiveColor = new Color3(1.0, 0.90, 0.58);
    this.tunnelBeamMat.alpha = 0.38;
    this.tunnelBeamMat.disableLighting = true;
    this.tunnelBeamMat.backFaceCulling = false;

    const beamL = MeshBuilder.CreateGround("m3_beamL", { width: 3.2, height: 15.0 }, scene);
    beamL.position.set(-1.15, 0.14, 10.6);
    beamL.bakeCurrentTransformIntoVertices();
    const beamR = MeshBuilder.CreateGround("m3_beamR", { width: 3.2, height: 15.0 }, scene);
    beamR.position.set(1.15, 0.14, 10.6);
    beamR.bakeCurrentTransformIntoVertices();
    this.tunnelBeamPool = mergeSafely([beamL, beamR], "m3_tunnelBeamPool");
    this.tunnelBeamPool.material = this.tunnelBeamMat;
    this.tunnelBeamPool.isPickable = false;
    this.tunnelBeamPool.setEnabled(false);

    void sharedGlowMat;
  }

  stepTraffic(dt: number): void {
    const safeDt = Math.max(0, Math.min(0.08, dt));
    for (let i = 0; i < this.trafficAgents.length; i++) {
      const ag = this.trafficAgents[i]!;
      const edge = this.world.graph.getEdge(ag.edgeId);
      if (!edge) continue;
      ag.s += ag.dir * ag.speedMps * safeDt;
      if (ag.s > edge.length - 12) ag.s = 12;
      if (ag.s < 12) ag.s = edge.length - 12;
      const smp = this.world.graph.sampleEdgeAtS(edge, ag.s);
      const px = smp.x + smp.rx * ag.laneOffsetM;
      const pz = smp.z + smp.rz * ag.laneOffsetM;
      const yaw = Math.atan2(smp.tx * ag.dir, smp.tz * ag.dir);
      this.tmpPos.set(px, smp.y, pz);
      this.tmpScale.set(ag.scale[0], ag.scale[1], ag.scale[2]);
      Quaternion.RotationYawPitchRollToRef(yaw, 0, 0, this.tmpQuat);
      Matrix.ComposeToRef(this.tmpScale, this.tmpQuat, this.tmpPos, this.tmpMat);
      this.tmpMat.copyToArray(this.trafficMatBuf, i * 16);
    }
    this.ambientTrafficMesh.thinInstanceBufferUpdated("matrix");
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
  }
}
