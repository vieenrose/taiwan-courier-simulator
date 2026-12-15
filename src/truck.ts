import {
  Scene, Vector3, MeshBuilder, StandardMaterial, Color3, TransformNode,
  Color4, DynamicTexture, Mesh, VertexData, Quaternion, Plane, Texture, Constants,
  AbstractMesh,
} from "@babylonjs/core";
import {
  solidMaterial, trailerSideMaterial, shopSignMaterial, plateMaterial,
  pbrFromCanvas, pbrSolid, pbrGlass, type SurfaceMaterial,
} from "./textures";
import { USE_PBR, USE_SURFACE_DETAIL } from "./quality";
import type { Collider, ConeProp } from "./world";
import { LHD_DRIVER_LOCAL_X, clamp, wrapAngle } from "./engine/coords";
import { mergeNodeChildrenByMaterial, pruneUnusedMaterials } from "./engine/meshOptimizer";
import { SignAtlas } from "./engine/signAtlas";
import {
  VehiclePhysics,
  type BlinkerState,
  type CouplingActionResult,
  type CouplingCheck,
  type DynamicPropCollider,
  type PhysicsSnapshot,
  type PropHitEvent,
} from "./physics/vehiclePhysics";
import type { GearIndex, TransmissionMode } from "./physics/drivetrainModel";
import type { Obb2D } from "./physics/obbCollision";
export { clamp, wrapAngle };

export interface DriveInput {
  throttle: number; // 0..1
  brake: number;    // 0..1 (brake, or reverse when stopped in Auto mode)
  steer: number;    // -1 (player RIGHT / D) .. +1 (player LEFT / A), screen-relative.
                    // Truck.update negates it into steerAngle (Babylon rotation.y+ = screen-right).
  handbrake: boolean;
  /** True when steering comes from digital keyboard keys (progressive shaping). */
  steerIsDigital?: boolean;
}

export interface TruckTelemetry {
  speed: number;          // m/s signed
  speedKmh: number;
  rpm: number;
  gear: string;
  gearIndex: GearIndex;
  transmissionMode: TransmissionMode;
  turboBar: number;
  airPressureBar: number;
  lowAirWarning: boolean;
  retarderStage: 0 | 1 | 2 | 3;
  cruiseEnabled: boolean;
  cruiseTargetKmh: number;
  handbrake: boolean;
  coupled: boolean;
  landingGearDeploy: number;
  cargoMassTonnes: number;
  totalMassTonnes: number;
  blinker: BlinkerState;
  blinkerFlashOn: boolean;
  lightsOn: boolean;
  steeringAngle: number;  // rad, visual front wheel pivot rotation.y (+ = wheel pointing screen-right)
  heading: number;        // yaw tractor
  pitch: number;
  roll: number;
  cabHeaveY: number;
  cabPitch: number;
  cabRoll: number;
  trailerHeading: number;
  x: number; z: number;
  trailerX: number; trailerZ: number;
  offroad: boolean;
  wrongWay: boolean;
  jackknife: number;      // rad between tractor and trailer
  jackknifeWarning: boolean;
  hitSomething: boolean;  // this step
  glancingScrape: boolean;
  knockedCone: boolean;
  impactKmh: number;      // closing speed (km/h) of this step's collision, 0 if none
  couplingStatus: CouplingCheck;
}

/**
 * Custom arcade vehicle constraint (documented Havok fallback for the vehicle):
 *  - Tractor: kinematic bicycle model with speed-sensitive steering,
 *    engine/brake/drag curves tuned for a heavy truck.
 *  - Trailer: articulated constraint — the trailer axle is kept a fixed
 *    kingpin distance from the fifth wheel and rolls along its own heading,
 *    which produces natural trailer follow / jackknife behaviour when reversing.
 * Havok (when available) still powers static world bodies and dynamic
 * props (crates, barrels, cones); see havok.ts / world.ts.
 */
/** Shared steel-wheel materials (v4): tread-band tyre texture + dished
 *  rim-face canvas (vent holes, dish shading, hub ring). */
function wheelMaterials(scene: Scene, prefix: string) {
  const tyreTex = new DynamicTexture(prefix + "TyreTread", { width: 256, height: 64 }, scene, true);
  {
    const c = tyreTex.getContext() as CanvasRenderingContext2D;
    c.fillStyle = "#17181b"; c.fillRect(0, 0, 256, 64);
    c.strokeStyle = "#26292e"; c.lineWidth = 9;
    for (let i = -2; i < 10; i++) { c.beginPath(); c.moveTo(i * 32, 66); c.lineTo(i * 32 + 30, -2); c.stroke(); }
    c.fillStyle = "rgba(255,255,255,0.05)"; c.fillRect(0, 28, 256, 7);
    tyreTex.uScale = 7; tyreTex.wrapU = 1; tyreTex.update();
  }
  const tyreMat = USE_PBR
    ? pbrFromCanvas(scene, prefix + "Tyre", tyreTex, {
      metallic: 0, roughness: 0.9, roughContrast: 0.16, normalStrength: 3.4, bumpLevel: 1.0,
      envIntensity: 0.55, uScale: 7, vScale: 1,
    })
    : (() => { const m = new StandardMaterial(prefix + "TyreMat", scene); m.diffuseTexture = tyreTex; m.specularColor = new Color3(0.06, 0.06, 0.06); return m; })();
  if (tyreMat.name.endsWith("TyreMat")) tyreMat.name = prefix + "TyreMat";
  else tyreMat.name = prefix + "TyreMat";
  const rimTex = new DynamicTexture(prefix + "RimFace", { width: 256, height: 256 }, scene, true);
  {
    const c = rimTex.getContext() as CanvasRenderingContext2D;
    c.fillStyle = "#8f969d"; c.fillRect(0, 0, 256, 256);
    const circ = (r: number, style: string) => { c.fillStyle = style; c.beginPath(); c.arc(128, 128, r, 0, Math.PI * 2); c.fill(); };
    circ(127, "#c9ced3"); circ(114, "#a3aab0"); circ(96, "#878e95"); circ(64, "#9ba2a8"); circ(58, "#a8aeb4");
    const grad = c.createLinearGradient(0, 20, 0, 236);
    grad.addColorStop(0, "rgba(255,255,255,0.10)"); grad.addColorStop(0.55, "rgba(0,0,0,0)"); grad.addColorStop(1, "rgba(0,0,0,0.16)");
    c.fillStyle = grad; c.beginPath(); c.arc(128, 128, 96, 0, Math.PI * 2); c.fill();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.31;
      const hx = 128 + Math.cos(a) * 78, hy = 128 + Math.sin(a) * 78;
      c.fillStyle = "#c3c9ce"; c.beginPath(); c.arc(hx, hy - 2, 12, 0, Math.PI * 2); c.fill();
      c.fillStyle = "#272b2f"; c.beginPath(); c.arc(hx, hy, 11, 0, Math.PI * 2); c.fill();
    }
    circ(44, "#6d747a"); circ(30, "#7d848b"); circ(19, "#4c5257");
    rimTex.update();
  }
  const rimFaceMat: SurfaceMaterial = USE_PBR
    ? pbrFromCanvas(scene, prefix + "RimFace", rimTex, { metallic: 0.75, roughness: 0.34, roughContrast: 0.2, normalStrength: 1.6, bumpLevel: 0.7, envIntensity: 1.3 })
    : (() => { const m = new StandardMaterial(prefix + "RimFaceMat", scene); m.diffuseTexture = rimTex; m.specularColor = new Color3(0.4, 0.42, 0.44); return m; })();
  rimFaceMat.name = prefix + "RimFaceMat";
  const rimMat = USE_PBR
    ? pbrSolid(scene, prefix + "RimMat", "#939aa0", { metallic: 0.8, roughness: 0.3, envIntensity: 1.2 })
    : (() => { const m = solidMaterial(scene, prefix + "RimMat", "#939aa0", { specular: [0.35, 0.37, 0.38] }); return m; })();
  return { tyreMat, rimFaceMat, rimMat };
}
type WheelMats = ReturnType<typeof wheelMaterials>;

/**
 * Instanced wheel factory shared across all 12 tractor + trailer wheels.
 * Collapses 156 individual meshes (including 96 individual lug nuts) into
 * 3 batched master meshes (tyre, rim face, merged steel hub+barrel+8 lugs)
 * instantiated via createInstance() -> 3 draw calls total for all 12 wheels!
 */
class SharedWheelFactory {
  private readonly tyreProto: Mesh;
  private readonly rimFaceProto: Mesh;
  private readonly steelProto: Mesh;
  private usedMaster = false;
  readonly tyreShadowMeshes: AbstractMesh[] = [];

  constructor(scene: Scene, mats: WheelMats, width = 0.34) {
    const hw = width / 2;
    const profile = [
      [0.29, -0.13], [0.38, -0.16], [0.46, -0.145], [0.505, -0.10], [0.525, -0.045],
      [0.525, 0.045], [0.505, 0.10], [0.46, 0.145], [0.38, 0.16], [0.29, 0.13],
    ].map(([r, a]) => new Vector3(r, a, 0));
    const tyre = MeshBuilder.CreateLathe("wheelTyreProto", { shape: profile, tessellation: 24 }, scene);
    tyre.material = mats.tyreMat;
    tyre.rotation.z = Math.PI / 2;
    tyre.bakeCurrentTransformIntoVertices();
    tyre.receiveShadows = true;
    tyre.isPickable = false;
    this.tyreProto = tyre;

    const faceAxial = hw - 0.07;
    const face = MeshBuilder.CreateCylinder("wheelRimFaceProto", { diameter: 0.56, height: 0.03, tessellation: 20 }, scene);
    face.material = mats.rimFaceMat;
    face.rotation.z = Math.PI / 2;
    face.position.x = faceAxial;
    face.bakeCurrentTransformIntoVertices();
    face.isPickable = false;
    this.rimFaceProto = face;

    // Merge barrel + lip + hub + cap + inner disc + 8 lug nuts into ONE steel mesh
    const steelParts: Mesh[] = [];
    const barrel = MeshBuilder.CreateCylinder("rimBarrel", { diameter: 0.56, height: width - 0.08, tessellation: 18 }, scene);
    barrel.rotation.z = Math.PI / 2;
    steelParts.push(barrel);
    const lip = MeshBuilder.CreateTorus("rimLip", { diameter: 0.545, thickness: 0.035, tessellation: 18 }, scene);
    lip.rotation.y = Math.PI / 2; lip.position.x = faceAxial - 0.012;
    steelParts.push(lip);
    const hub = MeshBuilder.CreateCylinder("hub", { diameter: 0.24, height: 0.13, tessellation: 12 }, scene);
    hub.rotation.z = Math.PI / 2; hub.position.x = hw - 0.04;
    steelParts.push(hub);
    const cap = MeshBuilder.CreateCylinder("hubCap", { diameter: 0.15, height: 0.06, tessellation: 12 }, scene);
    cap.rotation.z = Math.PI / 2; cap.position.x = hw + 0.005;
    steelParts.push(cap);
    const inner = MeshBuilder.CreateCylinder("rimInner", { diameter: 0.57, height: 0.03, tessellation: 18 }, scene);
    inner.rotation.z = Math.PI / 2; inner.position.x = -(hw - 0.07);
    steelParts.push(inner);
    for (let li = 0; li < 8; li++) {
      const a = (li / 8) * Math.PI * 2 + 0.2;
      const lug = MeshBuilder.CreateCylinder("lugNut", { diameter: 0.048, height: 0.055, tessellation: 6 }, scene);
      lug.rotation.z = Math.PI / 2;
      lug.position.set(hw + 0.002, Math.cos(a) * 0.155, Math.sin(a) * 0.155);
      steelParts.push(lug);
    }
    const mergedSteel = Mesh.MergeMeshes(steelParts, true, true, undefined, false, false)!;
    mergedSteel.name = "wheelSteelProto";
    mergedSteel.material = mats.rimMat;
    mergedSteel.isPickable = false;
    this.steelProto = mergedSteel;
  }

  /** Create one spinning wheel node oriented with its outer rim/lugs facing `side` (+1 = +X, -1 = -X). */
  spawn(scene: Scene, side: number, tag: string): TransformNode {
    const spin = new TransformNode(`wheelSpin_${tag}`, scene);
    const orient = new TransformNode(`wheelOrient_${tag}`, scene);
    orient.parent = spin;
    if (side < 0) orient.rotation.y = Math.PI; // positive-scale flip: outer face now points -X

    if (!this.usedMaster) {
      this.usedMaster = true;
      this.tyreProto.parent = orient;
      this.rimFaceProto.parent = orient;
      this.steelProto.parent = orient;
      this.tyreShadowMeshes.push(this.tyreProto);
    } else {
      const t = this.tyreProto.createInstance(`wheelTyre_${tag}`);
      t.parent = orient;
      t.receiveShadows = true;
      t.isPickable = false;
      const f = this.rimFaceProto.createInstance(`wheelRimFace_${tag}`);
      f.parent = orient;
      f.isPickable = false;
      const s = this.steelProto.createInstance(`wheelSteel_${tag}`);
      s.parent = orient;
      s.isPickable = false;
      this.tyreShadowMeshes.push(t);
    }
    return spin;
  }
}

export class Truck {
  scene: Scene;
  /** Fixed-120 Hz 3D sprung articulated vehicle physics core. */
  readonly physics: VehiclePhysics = new VehiclePhysics();

  // Synchronized public state mirrors (kept for backwards compatibility with Phase 0-1 callers & QA)
  x = 0; y = 0; z = 0; yaw = 0; pitch = 0; roll = 0;
  trailerX = 0; trailerY = 0; trailerZ = 0; trailerYaw = 0; trailerPitch = 0; trailerRoll = 0; trailerSpeed = 0;
  private groundHeightFn: (x: number, z: number) => number = () => 0;
  wheelbase = 3.9;          // front axle to rear tandem midpoint
  kingpinToTrailerAxle = 7.4;
  hitchAheadOfRearAxle = 0.5; // fifth wheel ahead of tractor origin
  steerAngle = 0;
  wheelSpin = 0; trailerWheelSpin = 0;
  offroad = false; wrongWay = false;
  hitSomething = false; knockedConeFlag = false;
  lastImpactKmh = 0;
  private lastSnap: PhysicsSnapshot;

  get speed(): number { return this.physics.speed; }
  set speed(v: number) {
    this.physics.setSpeedMps(v);
    this.lastSnap = this.physics.getSnapshot();
    this.syncStateFromPhysics(this.lastSnap);
  }

  get coupled(): boolean { return this.physics.coupled; }

  tractorRoot!: TransformNode;
  trailerRoot!: TransformNode;
  cabGroup!: TransformNode;
  private cabAirRideNode!: TransformNode;
  private landingGearNode!: TransformNode;
  private frontWheelPivots: TransformNode[] = [];
  private tractorWheelMounts: TransformNode[] = [];
  private trailerWheelMounts: TransformNode[] = [];
  private wheelSpinners: TransformNode[] = [];
  private trailerSpinners: TransformNode[] = [];
  private bodyRollNode!: TransformNode;
  private steeringPivot!: TransformNode;
  private cabInterior!: TransformNode;
  private cabInteriorFrame!: TransformNode;
  private steeringSpin!: TransformNode;
  private brakeLightMats: { mat: StandardMaterial; base: Color3; isTrailer: boolean }[] = [];
  private brakeGlowMeshes: Mesh[] = [];
  private brakeGlowMat: StandardMaterial | null = null;
  private amberLeftMat!: StandardMaterial;
  private amberRightMat!: StandardMaterial;
  private trailerAmberLeftMat!: StandardMaterial;
  private trailerAmberRightMat!: StandardMaterial;
  private trailerRedLightMat!: StandardMaterial;
  private headLightMat!: StandardMaterial;
  private headLightBase = new Color3(0.45, 0.38, 0.22);
  private blinkerGlowMat: StandardMaterial | null = null;
  private blinkerLeftGlows: Mesh[] = [];
  private blinkerRightGlows: Mesh[] = [];
  private trailerBlinkerLeftGlows: Mesh[] = [];
  private trailerBlinkerRightGlows: Mesh[] = [];
  private contactShadowMat!: StandardMaterial;
  private sharedPlateMat!: StandardMaterial;
  private sharedFlapLogoMat!: StandardMaterial;
  private sharedRedLightMat!: StandardMaterial;
  private sharedAmberLightMat!: StandardMaterial;
  private wheelFactory!: SharedWheelFactory;
  private heroShadowCasters: AbstractMesh[] = [];

  constructor(scene: Scene) {
    this.scene = scene;
    this.wheelFactory = new SharedWheelFactory(scene, wheelMaterials(scene, "tw"));
    this.buildTractor();
    this.buildTrailer();
    this.optimizeStaticSubmeshes();
    this.lastSnap = this.physics.getSnapshot();
    this.syncStateFromPhysics(this.lastSnap);
  }

  /** Structural hero meshes eligible to cast shadows (cab shell, chassis, trailer hull & tyres — ZERO lugs/decals). */
  getHeroShadowCasters(): AbstractMesh[] {
    return this.heroShadowCasters;
  }

  private optimizeStaticSubmeshes() {
    const exclude = new Set<Mesh>([
      ...this.brakeGlowMeshes,
      ...this.blinkerLeftGlows,
      ...this.blinkerRightGlows,
      ...this.trailerBlinkerLeftGlows,
      ...this.trailerBlinkerRightGlows,
    ]);
    const excludeRe = /contactShadow|archShadow|PanelDecal|brakeGlow|blinkerGlow/i;
    // Keep animated brake/indicator/headlight materials untouched during vertex-colour baking
    const skipBakeMaterials = new Set<any>([
      ...this.brakeLightMats.map((b) => b.mat),
      this.amberLeftMat,
      this.amberRightMat,
      this.trailerAmberLeftMat,
      this.trailerAmberRightMat,
      this.trailerRedLightMat,
      this.headLightMat,
    ]);
    const mergeOpts = {
      exclude,
      excludePattern: excludeRe,
      bakeSolidVertexColors: true,
      skipBakeMaterials,
    };
    const cabMerged = mergeNodeChildrenByMaterial(this.cabGroup, "truckCab", mergeOpts);
    const chassisMerged = mergeNodeChildrenByMaterial(this.bodyRollNode, "truckChassis", mergeOpts);
    mergeNodeChildrenByMaterial(this.cabInterior, "truckInterior", mergeOpts);
    mergeNodeChildrenByMaterial(this.cabInteriorFrame, "truckInteriorFrame", mergeOpts);
    mergeNodeChildrenByMaterial(this.steeringSpin, "truckSteeringWheel", mergeOpts);
    mergeNodeChildrenByMaterial(this.landingGearNode, "truckLandingGear", mergeOpts);
    const trailerMerged = mergeNodeChildrenByMaterial(this.trailerRoot, "truckTrailer", mergeOpts);

    // Pick ONLY major structural hull/box meshes (maxDim >= 1.8m) + batched tyres as shadow casters
    const isMajorHull = (m: Mesh) => {
      if (excludeRe.test(m.name) || m.name === "windshield") return false;
      m.computeWorldMatrix(true);
      const ext = m.getBoundingInfo().boundingBox.extendSize;
      const maxDim = Math.max(ext.x, ext.y, ext.z) * 2;
      return maxDim >= 1.8 && m.getTotalVertices() >= 24;
    };
    const casters: AbstractMesh[] = [];
    for (const m of [...cabMerged, ...chassisMerged, ...trailerMerged]) {
      if (isMajorHull(m)) casters.push(m);
    }
    casters.push(...this.wheelFactory.tyreShadowMeshes);
    this.heroShadowCasters = casters;

    // Prune any orphaned solid StandardMaterials left behind by vertex-colour baking
    const keep = new Set<any>(skipBakeMaterials);
    if (this.brakeGlowMat) keep.add(this.brakeGlowMat);
    if (this.blinkerGlowMat) keep.add(this.blinkerGlowMat);
    pruneUnusedMaterials(this.scene, keep);
  }

  private buildTractor() {
    const scene = this.scene;
    const root = new TransformNode("tractor", scene);
    this.tractorRoot = root;
    const roll = new TransformNode("tractorBodyRoll", scene);
    roll.parent = root;
    this.bodyRollNode = roll;

    // --- Tractor visual remodel (v3) ---
    // ONE fictional design language: current-generation Japanese wide-cab
    // COE 6x4 (Profia / Super Great / Quon class, no badges), ivory-white
    // cab with a deep-green fleet lower band + pinstripe, black-band
    // grille with chrome-edged horizontal slats, blank centre plate.
    // Real-spec proportions (manufacturer sheets, see
    // docs/taiwan-realism-research.md §3 + coordinator COE notes):
    //   overall length 6.80 m (bumper z5.01 to rear underrun z-1.85;
    //   real 6x4 ≈ 6.77 m), width 2.49 m, cab roof 3.36 m incl. cap
    //   (real high-roof ≈3.30 m), steer axle z3.90 (physics wheelbase
    //   reference, unchanged), bogie axles z+0.75 / z-0.62 — i.e. 3.15 m
    //   and 4.52 m behind the steer axle, 1.37 m spread, bogie centre
    //   ≈ tractor origin as the physics assumes. Fifth wheel stays at
    //   hitchAheadOfRearAxle (+0.5). Tyres Ø1.05 m (295/80R22.5 class),
    //   front tread centres ±1.02, rear ±0.95 (real 2.05 / 1.85 m).
    //   Number heights below are local metres above the road surface
    //   (tractorRoot sits at road level +0.12 in syncMeshes).
    // off-white fleet paint (#eef0ee class) with fine canvas panel
    // shading + roughness grain so large panels never read flat
    const cabPaint = (() => {
      const tex = new DynamicTexture("cabPaintTex", { width: 512, height: 512 }, scene, true);
      const c = tex.getContext() as CanvasRenderingContext2D;
      c.fillStyle = "#eef0ee"; c.fillRect(0, 0, 512, 512);
      let s = 777;
      const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) | 0; return ((s >>> 0) / 4294967296); };
      for (let i = 0; i < 46; i++) { // broad tonal patches
        c.fillStyle = rnd() < 0.5 ? "rgba(120,128,126,0.05)" : "rgba(255,255,255,0.06)";
        c.beginPath(); c.ellipse(rnd() * 512, rnd() * 512, 30 + rnd() * 110, 20 + rnd() * 70, rnd() * 3, 0, Math.PI * 2); c.fill();
      }
      for (let i = 0; i < 2600; i++) { // fine grain
        c.fillStyle = rnd() < 0.5 ? "rgba(90,98,96,0.05)" : "rgba(255,255,255,0.05)";
        c.fillRect(rnd() * 512, rnd() * 512, 2, 2);
      }
      c.strokeStyle = "rgba(105,112,110,0.10)"; c.lineWidth = 2; // faint panel falls
      for (const x of [128, 256, 384]) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 512); c.stroke(); }
      tex.wrapU = 1; tex.wrapV = 1; tex.update();
      if (USE_PBR) {
        const m = pbrFromCanvas(scene, "cabPaint", tex, {
          metallic: 0.06, roughness: 0.34, roughContrast: 0.1, normalStrength: 1.15,
          bumpLevel: 0.4, envIntensity: 1.15, clearCoat: true, clearCoatRoughness: 0.08,
        });
        m.name = "cabPaint";
        return m;
      }
      const m = new StandardMaterial("cabPaint", scene);
      m.diffuseTexture = tex; m.bumpTexture = tex;
      m.specularColor = new Color3(0.34, 0.34, 0.33);
      return m;
    })();
    const greenMat: SurfaceMaterial = USE_PBR
      ? pbrSolid(scene, "cabGreen", "#0b6b3a", { metallic: 0.08, roughness: 0.36, clearCoat: true, clearCoatRoughness: 0.12, envIntensity: 1.0 })
      : solidMaterial(scene, "cabGreen", "#0b6b3a");
    if (!USE_PBR) (greenMat as StandardMaterial).specularColor = new Color3(0.3, 0.34, 0.3);
    const aluMatT: SurfaceMaterial = USE_PBR
      ? pbrSolid(scene, "cabAluMat", "#9ea6ad", { metallic: 0.85, roughness: 0.28, envIntensity: 1.35 })
      : solidMaterial(scene, "cabAluMat", "#9ea6ad", { specular: [0.55, 0.57, 0.6] });
    const steelMat: SurfaceMaterial = aluMatT;
    const shieldMat: SurfaceMaterial = aluMatT;
    const darkMat = solidMaterial(scene, "chassisMat", "#2b2e33");
    const chromeMat: SurfaceMaterial = USE_PBR
      ? pbrSolid(scene, "chromeMat", "#cdd4da", { metallic: 1.0, roughness: 0.08, envIntensity: 1.7 })
      : solidMaterial(scene, "chromeMat", "#bcc3c9", { specular: [0.7, 0.7, 0.7] });
    const glassMat: SurfaceMaterial = USE_PBR
      ? pbrGlass(scene, "cabGlass", "#3b4c5e", 0.5)
      : solidMaterial(scene, "cabGlass", "#2e3e4f");
    if (USE_PBR) {
      (glassMat as any).emissiveColor = new Color3(0.012, 0.018, 0.028);
    } else {
      (glassMat as StandardMaterial).specularColor = new Color3(0.16, 0.2, 0.25);
      (glassMat as StandardMaterial).emissiveColor = new Color3(0.02, 0.03, 0.04);
      (glassMat as StandardMaterial).backFaceCulling = false;
    }
    // Windshield canvas: semi-reflective blue-grey glass with an interior
    // hint painted in (dark dash band at the base, seat headrests, the
    // left-seat steering-wheel silhouette, pale rear-window light patch)
    // so the curved screen never reads as a flat blue slab.
    const glassHintMat = (() => {
      const tex = new DynamicTexture("windshieldHint", { width: 1024, height: 512 }, scene, true);
      const c = tex.getContext() as CanvasRenderingContext2D;
      const g = c.createLinearGradient(0, 0, 0, 512);
      g.addColorStop(0, "#cfe4ee"); g.addColorStop(0.45, "#adc7d4"); g.addColorStop(1, "#809eac");
      c.fillStyle = g; c.fillRect(0, 0, 1024, 512);
      // soft sky reflection streaks
      c.globalAlpha = 0.16; c.fillStyle = "#ffffff";
      for (const [x, w] of [[150, 90], [430, 60], [720, 110]] as const) { c.beginPath(); c.ellipse(x, 150, w, 210, 0.25, 0, Math.PI * 2); c.fill(); }
      c.globalAlpha = 1;
      // pale rear-window light patch between the headrests (ref cue)
      c.fillStyle = "rgba(196,212,216,0.55)";
      c.beginPath(); c.roundRect(390, 108, 250, 150, 26); c.fill();
      // seat headrests + backrests (dark silhouettes through the tint)
      c.fillStyle = "rgba(38,48,58,0.48)";
      for (const hx of [212, 694]) {
        c.beginPath(); c.roundRect(hx, 150, 122, 96, 26); c.fill();
        c.beginPath(); c.roundRect(hx - 20, 238, 162, 190, 30); c.fill();
      }
      c.fillStyle = "rgba(30,40,50,0.5)"; // centre console hump between seats
      c.beginPath(); c.roundRect(452, 300, 126, 110, 24); c.fill();
      // steering wheel silhouette, true Taiwan LHD vehicle-left seat (-X side):
      // ARCPANEL maps x=-halfW (vehicle LEFT) to u=0, x=+halfW (vehicle RIGHT) to u=1,
      // so vehicle-left (-0.62 m) sits at u ≈ 0.29 (cx = 298) — viewer's RIGHT in a front shot!
      c.strokeStyle = "rgba(24,30,38,0.74)"; c.lineWidth = 15;
      c.beginPath(); c.ellipse(298, 318, 74, 58, 0, Math.PI * 0.08, Math.PI * 0.92); c.stroke();
      c.lineWidth = 11; c.beginPath(); c.moveTo(298, 350); c.lineTo(298, 396); c.stroke();
      // dark dash band across the glass base
      const dg = c.createLinearGradient(0, 392, 0, 512);
      dg.addColorStop(0, "rgba(26,31,38,0)"); dg.addColorStop(0.35, "rgba(26,31,38,0.88)"); dg.addColorStop(1, "#161a1f");
      c.fillStyle = dg; c.fillRect(0, 392, 1024, 120);
      c.fillStyle = "rgba(140,160,170,0.35)"; c.fillRect(0, 400, 1024, 4); // dash top edge catch-light
      // broad diagonal sky reflection across the upper-right glass
      c.save();
      c.globalAlpha = 0.16;
      c.fillStyle = "#ffffff";
      c.beginPath();
      c.moveTo(430, 0); c.lineTo(760, 0); c.lineTo(470, 512); c.lineTo(250, 512); c.closePath(); c.fill();
      c.globalAlpha = 0.08;
      c.beginPath();
      c.moveTo(790, 0); c.lineTo(890, 0); c.lineTo(620, 512); c.lineTo(540, 512); c.closePath(); c.fill();
      c.restore();
      // black frit border
      c.strokeStyle = "#14181d"; c.lineWidth = 26; c.strokeRect(0, 0, 1024, 512);
      tex.update();
      // IMPORTANT (v6): this is an unlit painted windscreen impostor, not a
      // PBR glass surface. The canvas already contains the interior hint and
      // the sky reflection; as a PBRMaterial the custom arc panel rendered
      // pure black in every backlit angle (measured: albedo/emissive texture
      // pixels are light, material still black), which is why v5/v6 cab
      // fronts read as a black hole. An unlit StandardMaterial samples the
      // same canvas identically on all presets and lighting angles.
      const m = new StandardMaterial("windshieldHintMat", scene);
      m.diffuseTexture = tex;
      m.emissiveTexture = tex;
      m.emissiveColor = new Color3(1, 1, 1);
      m.disableLighting = true;
      m.specularColor = new Color3(0, 0, 0);
      m.alpha = 1;
      m.backFaceCulling = false;
      return m;
    })();
    const smokedMat: SurfaceMaterial = USE_PBR
      ? pbrSolid(scene, "visorSmokedMat", "#262d34", { metallic: 0.35, roughness: 0.2, envIntensity: 1.2 })
      : solidMaterial(scene, "visorSmokedMat", "#262d34");
    if (!USE_PBR) (smokedMat as StandardMaterial).specularColor = new Color3(0.55, 0.62, 0.68);
    smokedMat.backFaceCulling = false;
    const frameDarkMat = solidMaterial(scene, "glassFrameDarkMat", "#1d2126");
    frameDarkMat.backFaceCulling = false;
    const grilleDarkMat = solidMaterial(scene, "grilleDarkMat", "#2e343c");
    grilleDarkMat.specularColor = new Color3(0.25, 0.27, 0.3); grilleDarkMat.backFaceCulling = false;
    const slotDarkMat = solidMaterial(scene, "grilleSlotMat", "#14171b");
    const trimMat = solidMaterial(scene, "cabTrimMat", "#1e2126");
    const amberLeftMat = solidMaterial(scene, "amberLeftMat", "#e08a1e", { emissive: "#5c3104", mutable: true });
    const amberRightMat = solidMaterial(scene, "amberRightMat", "#e08a1e", { emissive: "#5c3104", mutable: true });
    this.amberLeftMat = amberLeftMat;
    this.amberRightMat = amberRightMat;
    this.sharedAmberLightMat = amberLeftMat;
    const amberSide = (sx: number) => (sx < 0 ? amberLeftMat : amberRightMat);

    // Shared additive amber turn-signal halo texture & material (0 draws when off!)
    {
      const gTex = new DynamicTexture("blinkerGlowTex", { width: 96, height: 96 }, scene, false);
      const gc = gTex.getContext() as CanvasRenderingContext2D;
      gc.clearRect(0, 0, 96, 96);
      const grad = gc.createRadialGradient(48, 48, 2, 48, 48, 46);
      grad.addColorStop(0, "rgba(255,244,195,1)");
      grad.addColorStop(0.26, "rgba(255,176,34,0.95)");
      grad.addColorStop(0.62, "rgba(245,126,12,0.45)");
      grad.addColorStop(1, "rgba(180,70,0,0)");
      gc.fillStyle = grad; gc.fillRect(0, 0, 96, 96);
      gTex.hasAlpha = true; gTex.update();
      const bm = new StandardMaterial("blinkerGlowMat", scene);
      bm.diffuseTexture = gTex; bm.emissiveTexture = gTex; bm.opacityTexture = gTex;
      bm.useAlphaFromDiffuseTexture = true;
      bm.emissiveColor = new Color3(1.0, 0.65, 0.12);
      bm.diffuseColor = new Color3(1.0, 0.65, 0.12);
      bm.disableLighting = true;
      bm.alphaMode = Constants.ALPHA_ADD;
      bm.backFaceCulling = false;
      bm.alpha = 0.92;
      this.blinkerGlowMat = bm;
    }

    const redLightMat = solidMaterial(scene, "redLightMat", "#c0392b", { emissive: "#5c0d06", mutable: true });
    this.sharedRedLightMat = redLightMat;
    this.brakeLightMats.push({ mat: redLightMat, base: (redLightMat.emissiveColor ?? new Color3(0, 0, 0)).clone(), isTrailer: false });
    const headMat = solidMaterial(scene, "headlightMat", "#fff6d8", { emissive: "#786234", mutable: true });
    this.headLightMat = headMat;
    this.headLightBase = (headMat.emissiveColor ?? new Color3(0.45, 0.38, 0.22)).clone();
    const drlMat = solidMaterial(scene, "drlMat", "#f4f8ff", { emissive: "#cfe0f4" });
    const fogMat = solidMaterial(scene, "fogLightMat", "#ffe9b0", { emissive: "#8a6d1e" });
    const dashHintMat = solidMaterial(scene, "dashHintMat", "#23262b");
    const grimeMat = solidMaterial(scene, "cabGrimeMat", "#4a4238", { alpha: 0.24 });
    const grimeMat2 = grimeMat;
    const mudMat = solidMaterial(scene, "mudguardMat", "#33363a");
    const plateMat = plateMaterial(scene, "AW·2688");
    this.sharedPlateMat = plateMat;
    // (wheel tyre/rim materials now come from wheelMaterials() above)
    // mudflap lettering (fictional fleet name only, shared by all tractor + trailer flaps)
    const flapLogoMat = (() => {
      const tex = new DynamicTexture("flapLogo", { width: 256, height: 128 }, scene, true);
      const c = tex.getContext() as CanvasRenderingContext2D;
      c.fillStyle = "#1e2126"; c.fillRect(0, 0, 256, 128);
      c.fillStyle = "#d8d8d2"; c.textAlign = "center";
      c.font = 'bold 58px "Noto Sans TC","Microsoft JhengHei",sans-serif';
      c.fillText("榮聯", 128, 62);
      c.font = "bold 26px sans-serif";
      c.fillText("RONGLIAN", 128, 102);
      tex.update();
      const m = new StandardMaterial("flapLogoMat", scene);
      m.diffuseTexture = tex; m.specularColor = new Color3(0.1, 0.1, 0.1);
      return m;
    })();
    this.sharedFlapLogoMat = flapLogoMat;
    // door fleet lettering on an ivory decal plate (matches cab paint)
    const doorLogoMat = (() => {
      const tex = new DynamicTexture("doorLogo", { width: 512, height: 224 }, scene, true);
      const c = tex.getContext() as CanvasRenderingContext2D;
      c.fillStyle = "#eef0ee"; c.fillRect(0, 0, 512, 224);
      c.fillStyle = "#0b6b3a"; c.textAlign = "center";
      c.font = 'bold 92px "Noto Sans TC","Microsoft JhengHei",sans-serif';
      c.fillText("榮聯貨運", 256, 100);
      c.font = "bold 42px sans-serif"; c.fillStyle = "#2b2e33";
      c.fillText("RONGLIAN FREIGHT", 256, 166);
      c.font = "32px sans-serif"; c.fillStyle = "#5a6068";
      c.fillText("東海岸冷鏈運輸", 256, 206);
      tex.update();
      const m = new StandardMaterial("doorLogoMat", scene);
      m.diffuseTexture = tex; m.specularColor = new Color3(0.25, 0.25, 0.25);
      return m;
    })();
    // v5 surface detail: shut-line / rub-rail / lower-grime decal sheet on
    // each cab side (transparent except the lines + bottom dirt gradient)
    const panelDecalMat = (() => {
      const tex = new DynamicTexture("cabPanelDecal", { width: 1024, height: 512 }, scene, true);
      const c = tex.getContext() as CanvasRenderingContext2D;
      c.clearRect(0, 0, 1024, 512);
      c.strokeStyle = "rgba(32,38,44,0.55)";
      c.lineWidth = 3;
      // door shut lines (front/rear/top/bottom)
      for (const x of [250, 770]) { c.beginPath(); c.moveTo(x, 44); c.lineTo(x, 470); c.stroke(); }
      for (const y of [44, 470]) { c.beginPath(); c.moveTo(250, y); c.lineTo(770, y); c.stroke(); }
      // horizontal body seam / rub rail below the glass
      c.strokeStyle = "rgba(52,58,62,0.34)";
      c.lineWidth = 2;
      c.beginPath(); c.moveTo(0, 300); c.lineTo(1024, 300); c.stroke();
      c.beginPath(); c.moveTo(0, 214); c.lineTo(1024, 214); c.stroke();
      // sleeper panel seam at the rear
      c.beginPath(); c.moveTo(880, 60); c.lineTo(880, 300); c.stroke();
      // fastener dots
      c.fillStyle = "rgba(44,50,56,0.32)";
      for (const [x, y] of [[268, 62], [752, 62], [268, 452], [752, 452]]) { c.beginPath(); c.arc(x, y, 3, 0, Math.PI * 2); c.fill(); }
      // low grime gradient + speckle spray from the steer tyre
      const gr = c.createLinearGradient(0, 512, 0, 300);
      gr.addColorStop(0, "rgba(56,48,36,0.46)");
      gr.addColorStop(0.45, "rgba(56,48,36,0.18)");
      gr.addColorStop(1, "rgba(56,48,36,0)");
      c.fillStyle = gr;
      c.fillRect(0, 300, 1024, 212);
      let s = 4242;
      const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) | 0; return ((s >>> 0) / 4294967296); };
      for (let i = 0; i < 700; i++) {
        c.fillStyle = `rgba(50,44,34,${0.05 + rnd() * 0.12})`;
        c.fillRect(rnd() * 1024, 330 + rnd() * 180, 2 + rnd() * 5, 2);
      }
      tex.hasAlpha = true;
      tex.update();
      const m = new StandardMaterial("cabPanelDecalMat", scene);
      m.diffuseTexture = tex;
      m.useAlphaFromDiffuseTexture = true;
      m.transparencyMode = StandardMaterial.MATERIAL_ALPHABLEND;
      m.backFaceCulling = false;
      m.specularColor = new Color3(0.12, 0.12, 0.12);
      m.disableLighting = true;
      m.emissiveColor = new Color3(0.55, 0.55, 0.55);
      return m;
    })();
    // soft contact shadow under the tractor (PBR shadows are crisp at
    // contact; this grounds the wheels at chase distance)
    this.contactShadowMat = (() => {
      const tex = new DynamicTexture("contactShadow", { width: 128, height: 128 }, scene, true);
      const c = tex.getContext() as CanvasRenderingContext2D;
      const g = c.createRadialGradient(64, 64, 6, 64, 64, 62);
      g.addColorStop(0, "rgba(0,0,0,0.62)");
      g.addColorStop(0.55, "rgba(0,0,0,0.28)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      c.fillStyle = g;
      c.fillRect(0, 0, 128, 128);
      tex.hasAlpha = true; tex.update();
      const m = new StandardMaterial("contactShadowMat", scene);
      m.diffuseColor = new Color3(0, 0, 0);
      m.opacityTexture = tex;
      m.useAlphaFromDiffuseTexture = true;
      m.disableLighting = true;
      m.emissiveColor = new Color3(0, 0, 0);
      m.specularColor = new Color3(0, 0, 0);
      m.alpha = 0.55;
      return m;
    })();
    const B = (name: string, w: number, h: number, d: number, mat: any, x: number, y: number, z: number, parent: TransformNode, rx = 0, ry = 0, rz = 0) => {
      const m = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene);
      m.material = mat; m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.parent = parent; m.receiveShadows = true;
      return m;
    };
    const CYL = (name: string, dTop: number, dBot: number, h: number, mat: any, x: number, y: number, z: number, parent: TransformNode, rx = 0, ry = 0, rz = 0, tess = 14) => {
      const m = MeshBuilder.CreateCylinder(name, { diameterTop: dTop, diameterBottom: dBot, height: h, tessellation: tess }, scene);
      m.material = mat; m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.parent = parent; m.receiveShadows = true;
      return m;
    };
    // tube between two points (mirror arms, rails): cylinder Y-axis aligned to dir
    const TUBE = (name: string, a: number[], b: number[], diam: number, mat: any, parent: TransformNode) => {
      const A = new Vector3(a[0], a[1], a[2]), Bv = new Vector3(b[0], b[1], b[2]);
      const dir = Bv.subtract(A); const len = dir.length(); dir.normalize();
      const m = MeshBuilder.CreateCylinder(name, { diameter: diam, height: len, tessellation: 10 }, scene);
      m.material = mat; m.parent = parent; m.receiveShadows = true;
      m.position.copyFrom(A).addInPlace(dir.multiplyByFloats(len / 2, len / 2, len / 2));
      const up = new Vector3(0, 1, 0); const axis = Vector3.Cross(up, dir);
      if (axis.lengthSquared() > 1e-6) {
        axis.normalize();
        m.rotationQuaternion = Quaternion.RotationAxis(axis, Math.acos(Math.max(-1, Math.min(1, dir.y))));
      } else if (dir.y < 0) m.rotation.z = Math.PI;
      return m;
    };
    // curved front panel: horizontal arc (radius R about a centre behind
    // the cab) lofted through rows of [y, centreFrontZ] — windshield,
    // its black surround and the thin tinted visor strip.
    const ARC_R = 3.4;
    const arcZ = (x: number, fcZ: number) => fcZ - ARC_R + Math.sqrt(Math.max(0.01, ARC_R * ARC_R - x * x));
    const ARCPANEL = (name: string, halfW: number, rows: [number, number][], mat: any, parent: TransformNode, segX = 12) => {
      const pos: number[] = [], uv: number[] = [], idx: number[] = [];
      rows.forEach(([y, fcZ], r) => {
        for (let cj = 0; cj <= segX; cj++) {
          const x = -halfW + (2 * halfW * cj) / segX;
          pos.push(x, y, arcZ(x, fcZ)); uv.push(cj / segX, r / (rows.length - 1));
        }
      });
      const W = segX + 1;
      for (let r = 0; r < rows.length - 1; r++) for (let cj = 0; cj < segX; cj++) {
        const a = r * W + cj, b = a + 1, cc = a + W, d = cc + 1;
        idx.push(a, b, cc, b, d, cc);
      }
      const nrm: number[] = []; VertexData.ComputeNormals(pos, idx, nrm);
      const m = new Mesh(name, scene);
      const vd = new VertexData(); vd.positions = pos; vd.normals = nrm; vd.uvs = uv; vd.indices = idx; vd.applyToMesh(m);
      m.material = mat; m.parent = parent; m.receiveShadows = true;
      return m;
    };
    // flat quadrilateral in a constant-x plane from [z,y] corners (door glass)
    const QUADZY = (name: string, x: number, pts: [number, number][], mat: any, parent: TransformNode) => {
      const pos: number[] = [], uv: number[] = [];
      pts.forEach(([z, y], i) => { pos.push(x, y, z); uv.push(i === 1 || i === 2 ? 1 : 0, i >= 2 ? 1 : 0); });
      const idx = [0, 1, 2, 0, 2, 3];
      const sn = x >= 0 ? 1 : -1; const nrm: number[] = [];
      for (let i = 0; i < 4; i++) nrm.push(sn, 0, 0); // outward side normal (door planes)
      const m = new Mesh(name, scene);
      const vd = new VertexData(); vd.positions = pos; vd.normals = nrm; vd.uvs = uv; vd.indices = idx; vd.applyToMesh(m);
      m.material = mat; m.parent = parent; m.receiveShadows = true;
      return m;
    };
    // prism: closed side profile ([z,y] polygon) extruded across x0..x1
    // (roof deflector fairing + its side cheeks). Winding auto-fixed by
    // signed volume so cap/side normals point outward either way.
    const PRISMZY = (name: string, profile: [number, number][], x0: number, x1: number, mat: any, parent: TransformNode) => {
      const n = profile.length; const pos: number[] = [], uv: number[] = [], idx: number[] = [];
      for (const x of [x0, x1]) profile.forEach(([z, y], i) => { pos.push(x, y, z); uv.push(i / n, x === x0 ? 0 : 1); });
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        idx.push(i, n + i, j, j, n + i, n + j); // side quad
        if (i >= 1 && i < n - 1) { idx.push(0, i, i + 1); idx.push(n, n + i + 1, n + i); } // caps (fan)
      }
      let vol = 0;
      for (let t = 0; t < idx.length; t += 3) {
        const ax = pos[idx[t] * 3], ay = pos[idx[t] * 3 + 1], az = pos[idx[t] * 3 + 2];
        const bx = pos[idx[t + 1] * 3], by = pos[idx[t + 1] * 3 + 1], bz = pos[idx[t + 1] * 3 + 2];
        const cxp = pos[idx[t + 2] * 3], cyp = pos[idx[t + 2] * 3 + 1], czp = pos[idx[t + 2] * 3 + 2];
        vol += ax * (by * czp - bz * cyp) - ay * (bx * czp - bz * cxp) + az * (bx * cyp - by * cxp);
      }
      if (vol < 0) for (let t = 0; t < idx.length; t += 3) { const tmp = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = tmp; }
      const nrm: number[] = []; VertexData.ComputeNormals(pos, idx, nrm);
      const m = new Mesh(name, scene);
      const vd = new VertexData(); vd.positions = pos; vd.normals = nrm; vd.uvs = uv; vd.indices = idx; vd.applyToMesh(m);
      m.material = mat; m.parent = parent; m.receiveShadows = true;
      return m;
    };
    // cab shell loft (v4): rounded-rectangle rings (top-view) stacked in
    // y — bevelled/rounded front corners wrap the windshield, the front
    // face rakes back above the glass base, roof edge crowns over. Flat
    // sides/front keep every v3 attachment plane (door z, grille z4.80).
    const SHELL = (rings: { y: number; hw: number; zF: number; zB: number; rF: number; rB: number }[]) => {
      const ringPts = (r: typeof rings[0]): [number, number][] => {
        const { hw, zF, zB, rF, rB } = r; const pts: [number, number][] = []; const SEG = 4;
        const push = (x: number, z: number) => { pts.push([x, z]); };
        for (let i = 0; i <= 2; i++) push(-(hw - rF) + (2 * (hw - rF) * i) / 2, zF);
        const arc = (cx: number, cz: number, rr: number, a0: number, a1: number, count: number, skipFirst: boolean, skipLast: boolean) => {
          for (let k = skipFirst ? 1 : 0; k <= count - (skipLast ? 1 : 0); k++) {
            const th = ((a0 + ((a1 - a0) * k) / count) * Math.PI) / 180;
            push(cx + rr * Math.cos(th), cz + rr * Math.sin(th));
          }
        };
        arc(hw - rF, zF - rF, rF, 90, 0, SEG, true, false);       // FR corner
        push(hw, zB + rB);                                        // right side end
        arc(hw - rB, zB + rB, rB, 0, -90, SEG, true, false);     // BR corner
        push(0, zB); push(-(hw - rB), zB);                        // back edge
        arc(-(hw - rB), zB + rB, rB, -90, -180, SEG, true, false); // BL corner
        push(-hw, zF - rF);                                       // left side end
        arc(-(hw - rF), zF - rF, rF, 180, 90, SEG, true, true);   // FL corner (close)
        return pts;
      };
      const all = rings.map(ringPts); const n = all[0].length;
      const pos: number[] = [], uv: number[] = [], idx: number[] = [];
      rings.forEach((r, ri) => all[ri].forEach(([x, z], j) => { pos.push(x, r.y, z); uv.push(j / n, ri / (rings.length - 1)); }));
      for (let ri = 0; ri < rings.length - 1; ri++) for (let j = 0; j < n; j++) {
        const a = ri * n + j, b = ri * n + ((j + 1) % n), c = (ri + 1) * n + j, d = (ri + 1) * n + ((j + 1) % n);
        // Babylon LH outward-facing winding (front +Z, sides ±X, roof +Y)
        idx.push(a, c, b, b, c, d);
      }
      const top = rings[rings.length - 1], bot = rings[0];
      const topC = pos.length / 3; pos.push(0, top.y + 0.055, (top.zF + top.zB) / 2); uv.push(0.5, 1);
      const botC = pos.length / 3; pos.push(0, bot.y - 0.02, (bot.zF + bot.zB) / 2); uv.push(0.5, 0);
      const topOff = (rings.length - 1) * n;
      for (let j = 0; j < n; j++) {
        idx.push(topC, topOff + ((j + 1) % n), topOff + j);
        idx.push(botC, j, ((j + 1) % n));
      }
      const nrm: number[] = []; VertexData.ComputeNormals(pos, idx, nrm);
      const m = new Mesh("cabShell", scene);
      const vd = new VertexData(); vd.positions = pos; vd.normals = nrm; vd.uvs = uv; vd.indices = idx; vd.applyToMesh(m);
      m.material = cabPaint; m.parent = cab; m.receiveShadows = true;
      return m;
    };

    const cabAirRide = new TransformNode("cabAirRide", scene);
    cabAirRide.parent = roll;
    this.cabAirRideNode = cabAirRide;

    const cab = new TransformNode("cabGroup", scene);
    cab.parent = cabAirRide;
    this.cabGroup = cab;

    // chassis rails + crossmembers (visible between tanks and wheels)
    B("chassis", 1.9, 0.55, 6.4, darkMat, 0, 0.95, 1.35, roll);
    for (const sx of [-1, 1]) B("chassisRail", 0.26, 0.5, 6.2, darkMat, sx * 0.55, 0.95, 1.35, roll);
    for (const cz of [3.4, 1.9, 0.4, -1.2]) B("chassisCross", 1.35, 0.2, 0.24, darkMat, 0, 0.98, cz, roll);

    // cab main shell (v4 loft): envelope unchanged from v3 — front face
    // z4.80, back z2.05, sides x±1.25 (2.50 m), roof edge y3.28 + crown
    // 3.335 (roofCap top was 3.36). Rounded front corners (r0.30 low →
    // r0.42 at the glass band) wrap the windshield; front face rakes
    // from z4.80 at y2.00 to z4.64 at the glass top; sides fall straight
    // so door/step/tank attachment planes are unchanged. Steer tyre
    // top (1.05) still clears the shell base (1.10).
    SHELL([
      { y: 1.02, hw: 1.24, zF: 4.78, zB: 2.06, rF: 0.26, rB: 0.10 },
      { y: 1.10, hw: 1.25, zF: 4.80, zB: 2.05, rF: 0.30, rB: 0.12 },
      { y: 2.00, hw: 1.25, zF: 4.80, zB: 2.05, rF: 0.40, rB: 0.12 },
      { y: 2.60, hw: 1.25, zF: 4.74, zB: 2.05, rF: 0.42, rB: 0.12 },
      { y: 3.14, hw: 1.24, zF: 4.64, zB: 2.05, rF: 0.42, rB: 0.12 },
      { y: 3.28, hw: 1.22, zF: 4.58, zB: 2.06, rF: 0.40, rB: 0.14 },
    ]);
    // v5 fix: the loft's front quads are inward-wound in the v4 shell, so
    // the whole face below the windshield was an open hole (in v4 the hidden
    // interior + white rear wall masked it; with the v5 chase-view interior
    // it read as a cut-away). A solid body-colour backing panel closes
    // y1.02..2.02 behind the grille/headlights/bumper.
    const frontBacking = MeshBuilder.CreateBox("cabFrontPanel", { width: 2.34, height: 1.02, depth: 0.09 }, scene);
    frontBacking.material = cabPaint;
    frontBacking.position.set(0, 1.52, 4.745);
    frontBacking.parent = cab;
    frontBacking.receiveShadows = true;
    // thin green lower band (y1.10..1.34) + pinstripe — green is now
    // only this low band/stripe and the small door fleet name.
    for (const sx of [-1, 1]) {
      B("cabBandRear", 0.05, 0.24, 1.25, greenMat, sx * 1.255, 1.22, 2.67, cab);
      B("cabBandArchHeader", 0.05, 0.24, 1.25, greenMat, sx * 1.255, 1.22, 3.9, cab);
      B("cabBandFront", 0.05, 0.24, 0.24, greenMat, sx * 1.255, 1.22, 4.38, cab);
      B("cabSideStripe", 0.045, 0.09, 2.30, greenMat, sx * 1.255, 1.72, 3.24, cab);
      // cab suspension shadow gap at the cab/chassis interface
      B("cabGapShadow", 0.05, 0.1, 2.30, trimMat, sx * 1.26, 1.13, 3.24, cab);
      // dark wheel-well backing inboard of the steer tyre (x±0.80,
      // tyre inner face at ±0.85): darkness seen through the arch gap
      B("wheelWellBacking", 0.06, 1.25, 1.45, trimMat, sx * 0.8, 0.88, 3.9, cab);
      // black wheel-arch trim band: five tangent segments over the tyre
      for (const aDeg of [25, 55, 90, 125, 155]) {
        const a = (aDeg * Math.PI) / 180;
        B("archTrim", 0.07, 0.14, 0.44, trimMat, sx * 1.26, 0.92 + Math.sin(a) * 0.62, 3.9 + Math.cos(a) * 0.62, cab, a - Math.PI / 2);
      }
      // v6: pressed-steel bevel strips on the cab's vertical front corner
      // and a bright lip around the steer fender (catch-light at chase range)
      for (const aDeg of [22, 45, 68]) {
        const a = (aDeg * Math.PI) / 180;
        const r = 0.38;
        B("cabCornerBevel", 0.035, 2.02, 0.035, aluMatT,
          sx * (1.25 - r + Math.cos(a) * r), 2.06, 4.80 - r + Math.sin(a) * r, cab, 0, sx > 0 ? -a : a, 0);
      }
      for (const aDeg of [25, 55, 90, 125, 155]) {
        const a = (aDeg * Math.PI) / 180;
        B("steerFenderLip", 0.05, 0.06, 0.33, aluMatT, sx * 1.262,
          0.92 + Math.sin(a) * 0.68, 3.9 + Math.cos(a) * 0.68, cab, a - Math.PI / 2);
      }
      // subtle grime low on the cab sides (two stepped alpha bands),
      // kept clear of the arch opening
      B("cabGrimeLow", 0.03, 0.3, 1.2, grimeMat, sx * 1.27, 1.0, 2.68, cab);
      B("cabGrimeLow2", 0.03, 0.22, 1.2, grimeMat2, sx * 1.265, 1.33, 2.68, cab);
      B("cabGrimeFront", 0.03, 0.3, 0.34, grimeMat, sx * 1.27, 1.0, 4.63, cab);
    }
    // front valance ahead of the steer tyre: thin green stripe only,
    // body-colour below (front flat between the corner arcs ~1.8 m)
    B("cabValanceFront", 1.78, 0.07, 0.06, greenMat, 0, 1.20, 4.815, cab);
    B("cabValanceLow", 1.78, 0.18, 0.06, cabPaint, 0, 1.05, 4.81, cab);

    // ---- windshield (v4): ONE curved cylinder-segment glass surface
    // (R3.4 m arc wrapping into the shell's rounded front corners) with
    // the interior-hint canvas, on a thin black surround ribbon. The
    // painted shell corners outside the surround are the thin pillars.
    // Slight rake: centre-front z 4.88 at the base (y2.06) → 4.74 at the
    // top (y3.16), matching the shell front rake behind it. ----
    ARCPANEL("windshieldSurround", 1.19, [[2.00, 4.845], [2.60, 4.775], [3.20, 4.695]], trimMat, cab);
    ARCPANEL("windshield", 1.12, [[2.06, 4.88], [2.60, 4.815], [3.16, 4.74]], glassHintMat, cab);
    // wipers parked horizontally at the glass base (pivot inboard,
    // blade outboard along the base curve)
    for (const sx of [-1, 1]) {
      const zAt = (x: number) => arcZ(x, 4.868);
      CYL("wiperPivot", 0.045, 0.045, 0.06, trimMat, sx * 0.44, 2.12, zAt(0.44) + 0.02, cab, Math.PI / 2, 0, 0, 10);
      TUBE("wiperArm", [sx * 0.44, 2.13, zAt(0.44) + 0.045], [sx * 0.72, 2.155, zAt(0.72) + 0.045], 0.035, chromeMat, cab);
      B("wiperBlade", 0.58, 0.06, 0.035, trimMat, sx * 0.82, 2.165, zAt(0.82) + 0.045, cab, 0, -sx * 0.24, 0);
    }
    // thin integrated tinted visor strip following the roof edge (no
    // protruding slab): smoked ribbon hugging the glass arc above the
    // screen, brow edge ~0.10 ahead of the glass top, marker lights
    // inset at both ends.
    ARCPANEL("sunVisorStrip", 1.17, [[3.18, 4.835], [3.245, 4.79], [3.30, 4.72]], smokedMat, cab);
    for (const sx of [-1, 1]) {
      const mz = arcZ(0.94, 4.83);
      B("visorMarker", 0.17, 0.055, 0.04, drlMat, sx * 0.94, 3.235, mz + 0.015, cab, -0.35, -sx * 0.28, 0);
    }

    // ---- doors, windows, steps, mirrors (per side) ----
    for (const sx of [-1, 1]) {
      // door shut lines: thin dark strips around the door
      B("doorSeamFront", 0.04, 1.86, 0.05, trimMat, sx * 1.26, 2.09, 4.26, cab);
      B("doorSeamRear", 0.04, 1.86, 0.05, trimMat, sx * 1.26, 2.09, 2.87, cab);
      B("doorSeamTop", 0.04, 0.05, 1.40, trimMat, sx * 1.26, 3.03, 3.56, cab);
      B("doorSeamBottom", 0.04, 0.05, 1.40, trimMat, sx * 1.26, 1.16, 3.56, cab);
      // door panel (white, proud of the shell, below the window line)
      B("cabDoor", 0.06, 1.86, 1.34, cabPaint, sx * 1.275, 2.09, 3.55, cab);
      B("doorHandle", 0.07, 0.08, 0.28, chromeMat, sx * 1.33, 1.94, 3.08, cab);
      const logo = MeshBuilder.CreatePlane("doorLogo", { width: 0.80, height: 0.30 }, scene);
      logo.material = doorLogoMat;
      logo.position.set(sx * 1.315, 1.50, 3.42);
      logo.rotation.y = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
      logo.parent = cab;
      // v5 shut-line/grime decal sheet (transparent except seams + dirt)
      if (USE_SURFACE_DETAIL) {
        const decal = MeshBuilder.CreatePlane("cabPanelDecal", { width: 2.7, height: 2.06 }, scene);
        decal.material = panelDecalMat;
        decal.position.set(sx * 1.2815, 2.11, 3.42);
        decal.rotation.y = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
        decal.parent = cab;
        decal.isPickable = false;
        // soft arch shadow behind the steer tyre (seen around the tyre)
        const arch = MeshBuilder.CreatePlane("wheelArchShadow", { width: 1.5, height: 1.28 }, scene);
        arch.material = this.contactShadowMat;
        arch.position.set(sx * 0.798, 0.92, 3.9);
        arch.rotation.y = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
        arch.parent = cab;
        arch.isPickable = false;
      }
      // two-part door glass (ref layout): upper window follows the
      // slanted A-pillar (front-top corner cut back), thin black seals;
      // lower small window with slanted front edge + black surround.
      // Flat quads on the side plane, frame sheet 0.018 inboard/behind.
      QUADZY("sideWindowFrame", sx * 1.302, [[4.37, 2.05], [4.00, 3.02], [2.93, 3.02], [2.93, 2.05]], frameDarkMat, cab);
      QUADZY("sideWindow", sx * 1.320, [[4.30, 2.12], [4.03, 2.95], [2.99, 2.95], [2.99, 2.12]], glassMat, cab);
      QUADZY("lowerWindowFrame", sx * 1.304, [[4.28, 1.58], [4.04, 1.99], [3.38, 1.99], [3.38, 1.58]], frameDarkMat, cab);
      QUADZY("lowerWindowGlass", sx * 1.322, [[4.21, 1.64], [4.02, 1.93], [3.45, 1.93], [3.45, 1.64]], glassMat, cab);
      // sleeper window + storage door on the cab rear side panel
      B("sleeperWindowFrame", 0.05, 0.54, 0.56, trimMat, sx * 1.26, 2.62, 2.36, cab);
      B("sleeperWindow", 0.04, 0.44, 0.47, glassMat, sx * 1.285, 2.62, 2.36, cab);
      B("sleeperStorageDoor", 0.04, 0.5, 0.6, cabPaint, sx * 1.27, 1.38, 2.36, cab);
      B("sleeperStorageSeam", 0.045, 0.54, 0.05, greenMat, sx * 1.27, 1.38, 2.68, cab);
      // mirrors (ref close-up loop arms): thin tubes from the A-pillar
      // top, mid and lower door front corner out to a vertical drop rod;
      // stacked main + wide-angle rectangular heads at windshield height,
      // glass facing rearward. Every arm visibly connects cab to head.
      TUBE("mirrorArmTop", [sx * 1.22, 3.20, 4.40], [sx * 1.62, 3.24, 4.48], 0.05, darkMat, cab);
      TUBE("mirrorArmMid", [sx * 1.26, 2.62, 4.44], [sx * 1.62, 2.62, 4.48], 0.045, darkMat, cab);
      TUBE("mirrorArmLow", [sx * 1.27, 2.28, 4.38], [sx * 1.62, 2.30, 4.48], 0.05, darkMat, cab);
      TUBE("mirrorDrop", [sx * 1.62, 3.26, 4.48], [sx * 1.62, 2.28, 4.48], 0.05, darkMat, cab);
      B("mirrorMainHousing", 0.15, 0.46, 0.24, trimMat, sx * 1.63, 2.94, 4.48, cab);
      B("mirrorMainGlass", 0.12, 0.40, 0.03, chromeMat, sx * 1.63, 2.94, 4.345, cab);
      B("mirrorWideHousing", 0.15, 0.27, 0.24, trimMat, sx * 1.63, 2.52, 4.48, cab);
      B("mirrorWideGlass", 0.12, 0.21, 0.03, chromeMat, sx * 1.63, 2.52, 4.345, cab);
      B("mirrorMountTop", 0.10, 0.14, 0.10, darkMat, sx * 1.24, 3.20, 4.40, cab);
      B("mirrorMountLow", 0.10, 0.14, 0.10, darkMat, sx * 1.27, 2.38, 4.40, cab);
      // three aluminium access steps below the door (staggered outboard,
      // clear of the steer tyre outer face at |x|1.19)
      B("cabStep1", 0.3, 0.07, 0.95, aluMatT, sx * 1.38, 1.0, 3.3, cab);
      B("cabStep1Tread", 0.28, 0.04, 0.9, trimMat, sx * 1.38, 1.05, 3.3, cab);
      B("cabStep2", 0.32, 0.07, 0.9, aluMatT, sx * 1.42, 0.66, 3.3, cab);
      B("cabStep2Tread", 0.3, 0.04, 0.85, trimMat, sx * 1.42, 0.71, 3.3, cab);
      B("cabStep3", 0.32, 0.07, 0.85, aluMatT, sx * 1.44, 0.34, 3.3, cab);
      B("cabStep3Tread", 0.3, 0.04, 0.8, trimMat, sx * 1.44, 0.39, 3.3, cab);
      for (const bz of [3.02, 3.58]) B("cabStepBracket", 0.07, 0.62, 0.07, darkMat, sx * 1.3, 0.78, bz, cab);
      // grab rail at the door rear edge
      CYL("grabRail", 0.05, 0.05, 1.45, chromeMat, sx * 1.33, 1.95, 2.84, cab, 0, 0, 0, 8);
      // side repeater indicator on the front corner of the cab
      B("sideRepeater", 0.04, 0.09, 0.2, amberSide(sx), sx * 1.27, 1.5, 4.42, cab);
    }
    // round kerb mirror on the front-left top-corner arm (local +X,
    // image-left in the front view as in the close-up ref): tube from
    // the A-pillar top reaching forward over the windshield corner,
    // disc tilted down-forward.
    TUBE("kerbArm", [1.24, 3.22, 4.46], [1.44, 3.32, 4.92], 0.045, darkMat, cab);
    TUBE("kerbArmBrace", [1.38, 3.28, 4.72], [1.44, 3.32, 4.92], 0.035, darkMat, cab);
    CYL("kerbMirror", 0.155, 0.155, 0.06, trimMat, 1.46, 3.30, 4.97, cab, Math.PI / 2 - 0.7, 0, 0, 18);
    CYL("kerbMirrorGlass", 0.132, 0.132, 0.025, chromeMat, 1.46, 3.335, 5.005, cab, Math.PI / 2 - 0.7, 0, 0, 18);

    // ---- front face below the glass (v4, ref close-up layout): a large
    // BLANK body-colour panel (the shell itself, y2.00 down to the
    // grille) with fine shut seams — no black band. Grille is a centre
    // inset, trapezoidal (wider at top), 3 chrome bars over dark slots,
    // plain dark blank badge recess in the middle bar. Vertical black
    // intake slots sit on the rounded corners either side. ----
    B("frontPanelSeamTop", 1.76, 0.025, 0.03, trimMat, 0, 1.985, 4.812, cab);
    for (const sx of [-1, 1]) {
      B("frontPanelSeamV", 0.025, 0.68, 0.03, trimMat, sx * 0.87, 1.66, 4.812, cab);
      // corner intake slot following the corner arc at 45°
      B("cornerIntake", 0.17, 0.52, 0.05, slotDarkMat, sx * 1.155, 1.48, 4.705, cab, 0, sx * 0.75, 0);
      for (const ry of [1.34, 1.48, 1.62]) B("cornerIntakeRib", 0.14, 0.04, 0.03, grilleDarkMat, sx * 1.17, ry, 4.72, cab, 0, sx * 0.75, 0);
    }
    {
      // trapezoidal grille panel (top 1.34 wide @y1.82 → bottom 1.14 @y1.16,
      // z 4.845 top slanting back to 4.815 at the base)
      const gpos = [-0.67, 1.82, 4.845, 0.67, 1.82, 4.845, -0.57, 1.16, 4.815, 0.57, 1.16, 4.815];
      const gidx = [0, 2, 1, 0, 3, 2]; const gnrm: number[] = [];
      VertexData.ComputeNormals(gpos, gidx, gnrm);
      const gpanel = new Mesh("grillePanel", scene);
      const gvd = new VertexData(); gvd.positions = gpos; gvd.normals = gnrm; gvd.uvs = [0, 1, 1, 1, 0, 0, 1, 0]; gvd.indices = gidx; gvd.applyToMesh(gpanel);
      gpanel.material = grilleDarkMat; gpanel.parent = cab; gpanel.receiveShadows = true;
      const gw = (y: number) => 1.06 + ((y - 1.16) / 0.66) * 0.20;
      const gz = (y: number) => 4.815 + ((y - 1.16) / 0.66) * 0.03;
      for (const sy of [1.68, 1.50, 1.32]) {
        B("grilleSlot", gw(sy + 0.075) - 0.04, 0.085, 0.025, slotDarkMat, 0, sy + 0.075, gz(sy + 0.075) + 0.012, cab);
        B("grilleSlat", gw(sy), 0.075, 0.035, aluMatT, 0, sy, gz(sy) + 0.018, cab);
      }
      // plain dark blank badge recess breaking the middle bar (no plate)
      B("grilleBadgeRecess", 0.38, 0.115, 0.03, slotDarkMat, 0, 1.50, gz(1.50) + 0.032, cab);
    }
    // black slot between grille and bumper
    B("grilleLowerSlot", 1.66, 0.07, 0.05, trimMat, 0, 1.085, 4.815, cab);
    // ---- bumper: full-width body-colour, low under the grille line,
    // black centre recess with the plate, step tread on top corners.
    // Headlights sit LOW in the bumper corners: flush rectangular units
    // (~0.45×0.30 m) — one projector circle in a clear housing with an
    // indicator strip below the main lamp. Front face stays z5.01. ----
    B("bumper", 2.52, 0.44, 0.24, cabPaint, 0, 0.80, 4.89, cab);
    for (const sx of [-1, 1]) {
      B("bumperStepPad", 0.55, 0.04, 0.20, trimMat, sx * 0.92, 1.03, 4.90, cab); // step tread on bumper top edge
      const sgn = sx;
      B("headlightFrame", 0.49, 0.33, 0.05, chromeMat, sx * 0.97, 0.84, 5.005, cab);
      B("headlightHousing", 0.45, 0.30, 0.06, slotDarkMat, sx * 0.97, 0.84, 5.015, cab);
      B("headlightLensPanel", 0.41, 0.17, 0.03, slotDarkMat, sx * 0.97, 0.915, 5.04, cab);
      // single projector: chrome ring + emissive lens, inboard-top
      CYL("projectorLens", 0.155, 0.155, 0.05, headMat, sx * 0.97 - sgn * 0.095, 0.915, 5.055, cab, Math.PI / 2, 0, 0, 16);
      const pring = MeshBuilder.CreateTorus("projectorRing", { diameter: 0.185, thickness: 0.032, tessellation: 16 }, scene);
      pring.material = chromeMat; pring.position.set(sx * 0.97 - sgn * 0.095, 0.915, 5.06); pring.parent = cab;
      B("headlightReflector", 0.15, 0.13, 0.025, aluMatT, sx * 0.97 + sgn * 0.115, 0.915, 5.045, cab);
      // indicator strip below the main lamp (+ subtle additive blinker halo when flashing!)
      B("headlightIndicator", 0.41, 0.075, 0.035, amberSide(sx), sx * 0.97, 0.745, 5.045, cab);
      B("bumperSideMarker", 0.05, 0.09, 0.14, amberSide(sx), sx * 1.30, 0.80, 4.72, cab, 0, sx * 0.45, 0);
      if (this.blinkerGlowMat) {
        const bgFront = MeshBuilder.CreatePlane("blinkerGlowFront", { width: 0.78, height: 0.42 }, scene);
        bgFront.material = this.blinkerGlowMat;
        bgFront.position.set(sx * 0.98, 0.745, 5.10);
        bgFront.rotation.y = Math.PI;
        bgFront.parent = cab;
        bgFront.isPickable = false;
        bgFront.setEnabled(false);
        (sx < 0 ? this.blinkerLeftGlows : this.blinkerRightGlows).push(bgFront);

        const bgSide = MeshBuilder.CreatePlane("blinkerGlowSide", { width: 0.56, height: 0.38 }, scene);
        bgSide.material = this.blinkerGlowMat;
        bgSide.position.set(sx * 1.33, 1.50, 4.42);
        bgSide.rotation.y = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
        bgSide.parent = cab;
        bgSide.isPickable = false;
        bgSide.setEnabled(false);
        (sx < 0 ? this.blinkerLeftGlows : this.blinkerRightGlows).push(bgSide);
      }
    }
    B("plateRecess", 1.08, 0.28, 0.04, trimMat, 0, 0.80, 5.012, cab);
    const plate = MeshBuilder.CreatePlane("frontPlate", { width: 0.62, height: 0.22 }, scene);
    plate.material = plateMat; plate.position.set(0, 0.80, 5.038); plate.rotation.y = Math.PI; plate.parent = cab;
    // lower intake below the bumper line, behind the front underrun bar
    B("frontIntake", 1.66, 0.20, 0.08, trimMat, 0, 0.48, 4.80, cab);
    for (let ii = -3; ii <= 3; ii++) B("intakeSlat", 0.05, 0.16, 0.04, darkMat, ii * 0.22, 0.48, 4.845, cab);
    B("frontUnderrun", 2.3, 0.14, 0.09, steelMat, 0, 0.36, 4.88, cab);
    for (const sx of [-0.85, 0.85]) B("frontUnderrunSupport", 0.09, 0.30, 0.09, darkMat, sx, 0.52, 4.84, cab, 0.25);

    // (sun visor is now the thin smoked strip above the windshield;
    // its end marker lights are inset there — see windshield block)
    // twin air horns on the roof front corners (Taiwan owner-driver cue)
    for (const sx of [-1, 1]) {
      CYL("airHorn", 0.035, 0.11, 0.52, chromeMat, sx * 0.85, 3.44, 4.35, cab, Math.PI / 2 - 0.12, 0, 0, 10);
      B("airHornMount", 0.07, 0.12, 0.07, darkMat, sx * 0.85, 3.38, 4.18, cab);
    }

    // ---- cab rear: vents on the back panel (seen through the gap) ----
    for (let vi = 0; vi < 3; vi++) B("cabRearVent", 1.25, 0.12, 0.06, trimMat, 0, 2.35 + vi * 0.22, 2.03, cab);

    // ---- roof air deflector (v4): smooth sculpted fairing — extruded
    // side profile with a curved top line from mid-roof rising back to
    // trailer-top height (top y3.96 ≈ trailer roof 3.98), underside
    // returning to the foot; side cheeks close it to the roof. From the
    // front it reads as a rounded roof extension, not stacked slabs.
    // Rear edge z1.46 stays clear of the trailer front (z0.75 rel. to
    // kingpin / ~1.25 in tractor frame when coupled) — unchanged gap. ----
    PRISMZY("roofDeflector", [[2.55, 3.30], [2.38, 3.46], [2.16, 3.64], [1.96, 3.79], [1.78, 3.89], [1.64, 3.95], [1.52, 3.96], [1.46, 3.84], [1.62, 3.80], [1.86, 3.70], [2.10, 3.55], [2.32, 3.40], [2.48, 3.26]], -1.20, 1.20, cabPaint, cab);
    for (const sx of [-1, 1]) {
      B("roofDeflectorStrut", 0.09, 0.6, 0.09, darkMat, sx * 0.92, 3.46, 2.08, cab, 0.35);
      B("roofDeflectorStrut2", 0.09, 0.55, 0.09, darkMat, sx * 0.92, 3.62, 1.78, cab, 0.7);
      PRISMZY("deflectorCheek", [[2.52, 3.28], [2.32, 3.48], [2.02, 3.72], [1.72, 3.88], [1.52, 3.92], [1.50, 3.30]], sx > 0 ? 1.20 : -1.25, sx > 0 ? 1.25 : -1.20, cabPaint, cab);
      // cab side extenders / gap deflectors behind the sleeper corners
      B("cabSideDeflector", 0.05, 1.55, 0.34, cabPaint, sx * 1.28, 2.35, 1.92, cab, 0, sx * 0.2, 0);
      B("cabSideDeflectorTrim", 0.055, 1.55, 0.06, greenMat, sx * 1.28, 2.35, 1.76, cab, 0, sx * 0.2, 0);
    }

    // --- cab interior (visible in cab camera; cabGroup is hidden then,
    // this group is parented to roll so it stays). True Taiwan LHD: driver
    // seat, cluster, steering wheel & cab eye sit at local -X (LHD_DRIVER_LOCAL_X = -0.62,
    // vehicle LEFT in Babylon LH). ---
    const interior = new TransformNode("cabInterior", scene);
    interior.parent = cabAirRide;
    interior.setEnabled(false); // enabled by setCabVisible(false) in cab cam
    this.cabInterior = interior;
    const dashMat = solidMaterial(scene, "dashMat", "#31353b", { emissive: "#121417" });
    const seatMat = solidMaterial(scene, "seatMat", "#3d4a63", { emissive: "#1a1f28" });
    const driverX = LHD_DRIVER_LOCAL_X;
    B("dashPanel", 2.3, 0.52, 0.45, dashMat, 0, 2.6, 4.36, interior);
    B("dashCluster", 0.62, 0.3, 0.08, trimMat, driverX, 2.72, 4.2, interior, -0.35);
    B("dashCentre", 0.7, 0.34, 0.06, trimMat, -0.05, 2.64, 4.16, interior, -0.2);
    // Interior A-pillars + top header frame in dedicated sub-node enabled ONLY in cab view
    // (tucked cleanly inside cab roof height y <= 3.24 so nothing protrudes in exterior views!)
    const interiorFrame = new TransformNode("cabInteriorFrame", scene);
    interiorFrame.parent = interior;
    interiorFrame.setEnabled(false);
    this.cabInteriorFrame = interiorFrame;
    const pillarMat = solidMaterial(scene, "cabInteriorPillarMat", "#2d3238", { emissive: "#0f1113" });
    B("interiorPillarL", 0.11, 1.05, 0.12, pillarMat, -1.14, 3.06, 4.38, interiorFrame, -0.14);
    B("interiorPillarR", 0.11, 1.05, 0.12, pillarMat, 1.14, 3.06, 4.38, interiorFrame, -0.14);
    B("interiorHeader", 2.38, 0.14, 0.20, pillarMat, 0, 3.55, 4.28, interiorFrame);
    // low warm dome light + a pale dash top so the cab reads through the glass
    const cabDomeMat = solidMaterial(scene, "cabDomeMat", "#ffe6b8", { emissive: "#ffd9a0" });
    B("cabDome", 0.34, 0.05, 0.5, cabDomeMat, 0, 3.08, 2.5, interior);
    const dashTopMat = solidMaterial(scene, "dashTopMat", "#6b6f75", { emissive: "#1f2124" });
    B("dashTop", 2.24, 0.03, 0.34, dashTopMat, 0, 2.87, 4.22, interior, -0.18);
    for (const sx of [driverX, -driverX]) {
      B("seatBase", 0.62, 0.22, 0.6, seatMat, sx, 1.93, 3.08, interior);
      B("seatBack", 0.62, 1.05, 0.18, seatMat, sx, 2.52, 2.78, interior, -0.12);
      B("seatBasePedestal", 0.4, 0.8, 0.4, darkMat, sx, 1.48, 3.08, interior);
    }
    const wheelPivot = new TransformNode("steeringPivot", scene);
    wheelPivot.position.set(driverX, 2.68, 4.02); wheelPivot.rotation.x = -0.5; wheelPivot.parent = interior;
    const wheelSpinNode = new TransformNode("steeringSpin", scene);
    wheelSpinNode.parent = wheelPivot;
    const steerWheel = MeshBuilder.CreateTorus("steeringWheel", { diameter: 0.52, thickness: 0.05, tessellation: 16 }, scene);
    steerWheel.material = trimMat; steerWheel.rotation.x = Math.PI / 2; steerWheel.parent = wheelSpinNode;
    B("steeringSpoke", 0.48, 0.06, 0.04, trimMat, 0, 0, 0.02, wheelSpinNode);
    this.steeringSpin = wheelSpinNode;
    const steerCol = MeshBuilder.CreateCylinder("steeringColumn", { diameter: 0.09, height: 0.55, tessellation: 8 }, scene);
    steerCol.material = darkMat; steerCol.rotation.x = Math.PI / 2 - 0.5;
    steerCol.position.set(driverX, 2.58, 4.26); steerCol.parent = interior;
    this.steeringPivot = wheelPivot;

    // --- chassis equipment (v3): catwalk behind the cab, air tanks,
    // spare wheel, horizontal muffler/DPF under the cab (right side),
    // big aluminium fuel tank (left), battery box, side guards.
    // NO vertical exhaust stack — Japanese COE tractors tuck the
    // aftertreatment low on the chassis side. ---
    B("catwalkPlate", 1.7, 0.07, 0.95, trimMat, 0, 1.16, 1.62, roll);
    CYL("airTank", 0.17, 0.17, 1.25, darkMat, 0, 0.68, 1.55, roll, 0, 0, Math.PI / 2, 10);
    CYL("airTank2", 0.15, 0.15, 1.0, darkMat, 0, 0.68, 0.05, roll, 0, 0, Math.PI / 2, 10);
    CYL("spareWheelTractor", 0.5, 0.5, 0.28, darkMat, 0, 0.55, -1.38, roll, 0, 0, 0, 14);
    // fuel tank, vehicle left (+X): aluminium barrel Ø0.56 x 1.3 m
    // (350 L class) between cab and bogie-1 tyre, straps + filler
    CYL("fuelTank", 0.28, 0.28, 1.3, aluMatT, 1.0, 0.86, 2.07, roll, Math.PI / 2, 0, 0, 16);
    for (const ez of [1.42, 2.72]) {
      const capEnd = MeshBuilder.CreateSphere("fuelTankCap", { diameter: 0.56, segments: 10 }, scene);
      capEnd.material = aluMatT; capEnd.scaling.z = 0.35; capEnd.position.set(1.0, 0.86, ez); capEnd.parent = roll;
    }
    for (const sz of [1.68, 2.46]) CYL("fuelTankStrap", 0.3, 0.3, 0.09, darkMat, 1.0, 0.86, sz, roll, Math.PI / 2, 0, 0, 16);
    CYL("fuelFiller", 0.065, 0.065, 0.14, trimMat, 1.0, 1.16, 1.58, roll, 0, 0, 0, 8);
    B("tankTopStep", 0.44, 0.05, 0.5, trimMat, 1.0, 1.16, 1.85, roll);
    // battery box under the cab, left side ahead of the fuel tank
    B("batteryBox", 0.48, 0.52, 0.72, darkMat, 1.03, 0.7, 2.95, roll);
    B("batteryLid", 0.52, 0.07, 0.76, trimMat, 1.03, 0.99, 2.95, roll);
    B("batteryHandle", 0.2, 0.05, 0.06, steelMat, 1.03, 1.05, 2.95, roll);
    // exhaust aftertreatment, vehicle right (-X): DPF box ahead, long
    // horizontal muffler barrel with heat shield, short downturned
    // outlet ahead of the bogie-1 tyre — all tucked under the cab side
    B("dpfBox", 0.52, 0.44, 0.38, shieldMat, -1.0, 0.6, 3.11, roll);
    B("dpfBoxBand", 0.56, 0.1, 0.4, darkMat, -1.0, 0.6, 3.11, roll);
    CYL("mufflerInlet", 0.09, 0.09, 0.3, steelMat, -1.01, 0.66, 2.88, roll, Math.PI / 2, 0, 0, 10);
    CYL("mufflerBarrel", 0.21, 0.21, 1.5, aluMatT, -1.01, 0.6, 2.2, roll, Math.PI / 2, 0, 0, 14);
    for (const ez of [1.45, 2.95]) {
      const capEnd = MeshBuilder.CreateSphere("mufflerCap", { diameter: 0.42, segments: 10 }, scene);
      capEnd.material = aluMatT; capEnd.scaling.z = 0.4; capEnd.position.set(-1.01, 0.6, ez); capEnd.parent = roll;
    }
    CYL("mufflerShield", 0.235, 0.235, 0.85, shieldMat, -1.01, 0.6, 2.42, roll, Math.PI / 2, 0, 0, 14);
    for (const sz of [2.12, 2.42, 2.72]) CYL("mufflerBand", 0.245, 0.245, 0.06, darkMat, -1.01, 0.6, sz, roll, Math.PI / 2, 0, 0, 14);
    CYL("exhaustDownpipe", 0.065, 0.065, 0.42, steelMat, -1.01, 0.43, 1.36, roll, 1.15, 0, 0, 10);
    CYL("exhaustTip", 0.06, 0.055, 0.24, chromeMat, -1.01, 0.29, 1.31, roll, 1.35, 0, 0, 10);
    // side guards under the tank / muffler, plus a short rear segment
    B("sideGuardTractorL1", 0.06, 0.09, 1.55, darkMat, 1.34, 0.66, 2.07, roll);
    B("sideGuardTractorL2", 0.06, 0.09, 1.55, darkMat, 1.34, 0.46, 2.07, roll);
    B("sideGuardTractorR1", 0.06, 0.09, 1.6, darkMat, -1.32, 0.62, 2.1, roll);
    B("sideGuardTractorR2", 0.06, 0.09, 1.6, darkMat, -1.32, 0.42, 2.1, roll);
    for (const sx of [-1, 1]) for (const gz of [1.5, 2.65]) B("sideGuardPostT2", 0.06, 0.34, 0.06, darkMat, sx * 1.32, 0.56, gz, roll);
    for (const sx of [-1, 1]) {
      B("sideGuardRear", 0.06, 0.26, 0.55, aluMatT, sx * 1.24, 0.55, -1.58, roll);
      B("sideMarker", 0.05, 0.09, 0.18, amberSide(sx), sx * 1.36, 0.52, 2.8, roll);
    }
    // fifth wheel plate + pivot + release handle (hitch point unchanged
    // at z+0.5; plate top y1.28 meets the trailer coupler plate)
    CYL("fifthWheel", 0.7, 0.75, 0.16, darkMat, 0, 1.2, this.hitchAheadOfRearAxle, roll, 0, 0, 0, 18);
    B("fifthPivot", 0.7, 0.24, 0.5, darkMat, 0, 1.02, this.hitchAheadOfRearAxle - 0.5, roll);
    B("fifthHandle", 0.07, 0.07, 0.7, chromeMat, 0.92, 1.14, this.hitchAheadOfRearAxle - 0.15, roll, 0, 0.5, 0);
    // bogie mudguard tray over the drive tyres (top y1.05, tray 1.095)
    for (const sx of [-1, 1]) {
      B("mudguard", 0.52, 0.07, 2.45, mudMat, sx * 0.97, 1.13, 0.06, roll);
      // mudflap with fleet lettering behind the rear bogie axle
      B("mudflap", 0.55, 0.62, 0.06, trimMat, sx * 1.0, 0.45, -1.28, roll);
      const flapLogo = MeshBuilder.CreatePlane("mudflapLogo", { width: 0.42, height: 0.21 }, scene);
      flapLogo.material = flapLogoMat;
      flapLogo.position.set(sx * 1.0, 0.42, -1.325);
      flapLogo.parent = roll;
    }
    // rear underrun panel + segmented tail-light clusters
    B("tractorRearPanel", 2.3, 0.32, 0.09, darkMat, 0, 0.88, -1.82, roll);
    B("rearUnderrun", 2.25, 0.16, 0.09, steelMat, 0, 0.5, -1.85, roll);
    for (const sx of [-1, 1]) {
      B("tailHousing", 0.52, 0.22, 0.08, trimMat, sx * 0.9, 0.88, -1.88, roll);
      B("tailLight", 0.2, 0.15, 0.05, redLightMat, sx * 0.9 - 0.14, 0.88, -1.93, roll);
      B("tailAmber", 0.13, 0.15, 0.05, amberSide(sx), sx * 0.9 + 0.06, 0.88, -1.93, roll);
      B("tailClear", 0.1, 0.15, 0.05, drlMat, sx * 0.9 + 0.19, 0.88, -1.93, roll);
      if (this.blinkerGlowMat) {
        const bgRear = MeshBuilder.CreatePlane("blinkerGlowTractorRear", { width: 0.52, height: 0.42 }, scene);
        bgRear.material = this.blinkerGlowMat;
        bgRear.position.set(sx * 0.9 + 0.06, 0.88, -2.01);
        bgRear.parent = roll;
        bgRear.isPickable = false;
        bgRear.setEnabled(false);
        (sx < 0 ? this.blinkerLeftGlows : this.blinkerRightGlows).push(bgRear);
      }
    }
    const rearPlateT = MeshBuilder.CreatePlane("tractorRearPlate", { width: 0.5, height: 0.17 }, scene);
    rearPlateT.material = plateMat; rearPlateT.position.set(0, 0.88, -1.885); rearPlateT.parent = roll;

    // ---- wheels: Ø1.05 m tyres (295/80R22.5 class) with tread-band
    // texture, sidewall rings, recessed Ø0.57 steel rim (22.5 in),
    // hub + cap + 8 lug nuts on the outer face only. Steer at the
    // physics wheelbase z3.90; bogies at real 6x4 stations. ----
    let twIdx = 0;
    const makeWheel = (x: number, z: number, steered: boolean) => {
      const pivot = new TransformNode("wheelPivot", scene);
      pivot.position.set(x, 0.525, z); pivot.parent = root;
      const side = x < 0 ? -1 : 1;
      const spin = this.wheelFactory.spawn(scene, side, `tr_${twIdx++}`);
      spin.parent = pivot;
      if (steered) this.frontWheelPivots.push(pivot);
      this.tractorWheelMounts.push(pivot);
      this.wheelSpinners.push(spin);
      return pivot;
    };
    makeWheel(-1.02, this.wheelbase, true);
    makeWheel(1.02, this.wheelbase, true);
    makeWheel(-0.95, 0.75, false);
    makeWheel(0.95, 0.75, false);
    makeWheel(-0.95, -0.62, false);
    makeWheel(0.95, -0.62, false);
    // soft contact shadow under the tractor (PBR shadows alone leave the
    // lowest contact unreadable at chase distance)
    const contact = MeshBuilder.CreatePlane("tractorContactShadow", { width: 3.9, height: 7.4 }, scene);
    contact.material = this.contactShadowMat;
    contact.rotation.x = Math.PI / 2;
    contact.position.set(0, -0.108, 1.55);
    contact.parent = root;
    contact.isPickable = false;
  }


  private buildTrailer() {
    const scene = this.scene;
    const root = new TransformNode("trailer", scene);
    this.trailerRoot = root;
    const sideMat = trailerSideMaterial(scene);
    const plainMat = solidMaterial(scene, "trailerPlain", "#f0ede6");
    const darkMat = solidMaterial(scene, "trailerDark", "#2b2e33");
    const redMat = solidMaterial(scene, "trailerRedLightMat", "#c0392b", { emissive: "#5c0d06", mutable: true });
    this.trailerRedLightMat = redMat;
    this.brakeLightMats.push({ mat: redMat, base: (redMat.emissiveColor ?? new Color3(0, 0, 0)).clone(), isTrailer: true });
    const trailerAmberLeft = solidMaterial(scene, "trailerAmberLeftMat", "#e08a1e", { emissive: "#5c3104", mutable: true });
    const trailerAmberRight = solidMaterial(scene, "trailerAmberRightMat", "#e08a1e", { emissive: "#5c3104", mutable: true });
    this.trailerAmberLeftMat = trailerAmberLeft;
    this.trailerAmberRightMat = trailerAmberRight;
    const trailerAmberSide = (sx: number) => (sx < 0 ? trailerAmberLeft : trailerAmberRight);
    const aluMat = solidMaterial(scene, "trailerAluMat", "#b9bfc4", { specular: [0.5, 0.5, 0.5] });
    const postMat = solidMaterial(scene, "trailerPostMat", "#dcd6ca");
    const plateMatT = this.sharedPlateMat;
    const flapLogoTMat = this.sharedFlapLogoMat;

    // --- Trailer visual (v3): 40 ft-class box semi, level on the fifth
    // wheel. Box front +0.75 ahead of the kingpin, rear -12.0 behind it
    // (12.75 m box; combination with the 6.80 m tractor ≈ 16.5 m).
    // Physics reference unchanged: bogie midpoint stays exactly
    // kingpinToTrailerAxle (7.4 m) behind the kingpin; axles at
    // -6.10 / -7.40 / -8.70 (1.30 m spread), rear overhang 3.30 m.
    // Box floor y1.105, roof y3.855 (+0.08 roof slab ≈3.9 m class).
    // The procedural livery side panels (Carbon container texture
    // integration on the depot containers is untouched) are broken
    // into visible panels by physical vertical posts + rubbing rails.
    const TB = (name: string, w: number, h: number, d: number, mat: any, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
      const m = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene);
      m.material = mat; m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.parent = root; m.receiveShadows = true;
      return m;
    };
    const box = MeshBuilder.CreateBox("trailerBox", { width: 2.6, height: 2.75, depth: 12.75 }, scene);
    box.material = plainMat; box.position.set(0, 2.48, -5.625); box.parent = root; box.receiveShadows = true;
    for (const sx of [-1, 1]) {
      const panel = MeshBuilder.CreatePlane("trailerPanel", { width: 12.65, height: 2.68 }, scene);
      panel.material = sideMat;
      panel.position.set(sx * 1.315, 2.48, -5.625);
      panel.rotation.y = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
      panel.parent = root;
    }
    const roof = MeshBuilder.CreateBox("trailerRoof", { width: 2.65, height: 0.09, depth: 12.8 }, scene);
    roof.material = plainMat; roof.position.set(0, 3.9, -5.625); roof.parent = root;
    // vertical panel posts segmenting the livery slab (8 bays)
    for (const sx of [-1, 1]) {
      for (let pi = 0; pi < 9; pi++) {
        TB("trailerPanelPost", 0.035, 2.34, 0.07, postMat, sx * 1.308, 2.45, 0.62 - pi * 1.58);
      }
    }
    // rear doors at z-12.0: two panels, hinges, vertical lock rods,
    // chevron conspicuity strip, plate, segmented tail lights
    for (const sx of [-1, 1]) {
      TB("trailerRearDoor", 1.18, 2.55, 0.09, plainMat, sx * 0.6, 2.48, -12.02);
      for (let hi = 0; hi < 4; hi++) TB("rearDoorHinge", 0.16, 0.2, 0.06, aluMat, sx * 1.24, 1.55 + hi * 0.62, -12.09);
      for (const rodOff of [-0.28, 0.28]) {
        const rod = MeshBuilder.CreateCylinder("rearLockRod", { diameter: 0.055, height: 2.35, tessellation: 8 }, scene);
        rod.material = aluMat; rod.position.set(sx * 0.6 + rodOff, 2.48, -12.12); rod.parent = root;
        TB("rearLockHandle", 0.22, 0.07, 0.07, darkMat, sx * 0.6 + rodOff, 1.72, -12.16);
        TB("rearLockCamTop", 0.12, 0.16, 0.06, darkMat, sx * 0.6 + rodOff, 3.62, -12.11);
        TB("rearLockCamMid", 0.1, 0.12, 0.06, darkMat, sx * 0.6 + rodOff, 2.48, -12.11);
      }
      TB("trailerCornerPost", 0.15, 2.75, 0.15, aluMat, sx * 1.28, 2.48, -11.98);
      TB("trailerFrontPost", 0.15, 2.75, 0.15, aluMat, sx * 1.28, 2.48, 0.72);
      // segmented tail-light clusters in the rear corners
      TB("trailerTailHousing", 0.55, 0.24, 0.1, darkMat, sx * 1.02, 1.22, -12.06);
      TB("trailerTail", 0.22, 0.16, 0.05, redMat, sx * 1.02 - 0.13, 1.22, -12.13);
      TB("trailerTailAmber", 0.14, 0.16, 0.05, trailerAmberSide(sx), sx * 1.02 + 0.06, 1.22, -12.13);
      TB("trailerTailClear", 0.1, 0.16, 0.05, plainMat, sx * 1.02 + 0.19, 1.22, -12.13);
      if (this.blinkerGlowMat) {
        const tbg = MeshBuilder.CreatePlane("blinkerGlowTrailerRear", { width: 0.62, height: 0.44 }, scene);
        tbg.material = this.blinkerGlowMat;
        tbg.position.set(sx * 1.02 + 0.06, 1.22, -12.22);
        tbg.rotation.y = Math.PI;
        tbg.parent = root;
        tbg.isPickable = false;
        tbg.setEnabled(false);
        (sx < 0 ? this.trailerBlinkerLeftGlows : this.trailerBlinkerRightGlows).push(tbg);
      }
    }
    // additive brake-light halos (enabled by setBrakeGlow) so the lamps read
    // in staged/documentation rear shots as well as at night
    {
      const glowTex = new DynamicTexture("brakeGlowTex", { width: 128, height: 128 }, scene, false);
      const gctx = glowTex.getContext() as CanvasRenderingContext2D;
      gctx.clearRect(0, 0, 128, 128);
      const grd = gctx.createRadialGradient(64, 64, 2, 64, 64, 62);
      grd.addColorStop(0, "rgba(255,245,230,1)");
      grd.addColorStop(0.16, "rgba(255,110,70,0.98)");
      grd.addColorStop(0.48, "rgba(225,34,20,0.62)");
      grd.addColorStop(1, "rgba(110,0,0,0)");
      gctx.fillStyle = grd; gctx.fillRect(0, 0, 128, 128);
      glowTex.hasAlpha = true; glowTex.update();
      const gm = new StandardMaterial("brakeGlowMat", scene);
      gm.diffuseTexture = glowTex; gm.emissiveTexture = glowTex; gm.opacityTexture = glowTex;
      gm.useAlphaFromDiffuseTexture = true;
      gm.emissiveColor = new Color3(1, 0.28, 0.18);
      gm.diffuseColor = new Color3(1, 0.28, 0.18);
      gm.disableLighting = true;
      gm.alphaMode = Constants.ALPHA_ADD;
      gm.backFaceCulling = false;
      gm.alpha = 0.92;
      this.brakeGlowMat = gm;
      for (const sx of [-1, 1]) {
        const glow = MeshBuilder.CreatePlane("trailerBrakeGlow", { width: 1.05, height: 0.62 }, scene);
        glow.material = gm; glow.position.set(sx * 1.02, 1.22, -12.2);
        glow.rotation.y = Math.PI; glow.parent = root; glow.isPickable = false;
        glow.setEnabled(false); this.brakeGlowMeshes.push(glow);
      }
    }
    TB("rearDoorSeam", 0.05, 2.55, 0.05, darkMat, 0, 2.48, -12.08);
    // small fleet name high on the rear doors (was a big red sign)
    const rearSign = MeshBuilder.CreatePlane("trailerRearSign", { width: 1.15, height: 0.30 }, scene);
    SignAtlas.forScene(scene).applyShopSign(rearSign, "榮聯貨運", "#f0ede6", "#0b6b3a");
    rearSign.position.set(0, 3.42, -12.09); rearSign.parent = root;
    TB("rearDoorTopRail", 2.5, 0.12, 0.06, aluMat, 0, 3.78, -12.08);
    // reflective chevrons on the lower doors
    for (let ci = 0; ci < 4; ci++) {
      const cx = -0.9 + ci * 0.6;
      TB("rearChevron", 0.34, 0.13, 0.04, ci % 2 ? plainMat : redMat, cx, 1.82, -12.1, 0, 0, ci % 2 ? 0.6 : -0.6);
    }
    const rearPlate = MeshBuilder.CreatePlane("trailerRearPlate", { width: 0.66, height: 0.22 }, scene);
    rearPlate.material = plateMatT; rearPlate.position.set(0, 1.05, -12.12); rearPlate.parent = root;
    // rear underrun bar + supports
    TB("rearUnderrunBar", 2.4, 0.18, 0.1, darkMat, 0, 0.62, -12.05);
    for (const sx of [-0.8, 0.8]) TB("underrunSupport", 0.1, 0.5, 0.1, darkMat, sx, 0.8, -11.8, 0.5);
    // rubbing rails + reflective side markers
    for (const sx of [-1, 1]) {
      TB("trailerRubRailTop", 0.07, 0.14, 12.6, aluMat, sx * 1.33, 3.62, -5.62);
      TB("trailerRubRailLow", 0.07, 0.16, 12.6, aluMat, sx * 1.33, 1.28, -5.62);
      for (const mz of [-2.2, -5.4, -8.6, -11.4]) {
        TB("sideMarkerT", 0.05, 0.09, 0.18, trailerAmberSide(sx), sx * 1.34, 1.28, mz);
      }
      // side guard between landing gear and the bogie (twin rails)
      TB("sideGuardTop", 0.07, 0.1, 4.0, aluMat, sx * 1.3, 0.84, -3.9);
      TB("sideGuardLow", 0.07, 0.1, 4.0, aluMat, sx * 1.3, 0.58, -3.9);
      for (const gz of [-2.2, -3.9, -5.6]) TB("sideGuardPost", 0.08, 0.52, 0.08, darkMat, sx * 1.28, 0.72, gz);
      // mudflaps with fleet lettering behind the last bogie axle
      TB("trailerMudflap", 0.66, 0.62, 0.07, darkMat, sx * 1.1, 0.52, -9.45);
      const flap = MeshBuilder.CreatePlane("trailerMudflapLogo", { width: 0.5, height: 0.25 }, scene);
      flap.material = flapLogoTMat;
      flap.position.set(sx * 1.1, 0.5, -9.5);
      flap.parent = root;
      // mudguard tray over the bogie
      TB("trailerMudguard", 0.56, 0.08, 4.3, darkMat, sx * 1.08, 1.12, -7.4);
    }
    for (let bi = 0; bi < 9; bi++) TB("trailerRoofBow", 2.66, 0.06, 0.14, aluMat, 0, 3.96, -0.4 - bi * 1.45);
    for (const bx of [-0.65, 0, 0.65]) TB("frontBulkheadRib", 0.12, 2.6, 0.06, aluMat, bx, 2.48, 0.78);
    // frame + front bolster + kingpin plate resting on the fifth wheel
    // (tractor fifth plate top y1.28; coupler plate bottom y1.28)
    TB("trailerFrame", 2.0, 0.35, 12.5, darkMat, 0, 0.92, -5.7);
    TB("frontBolster", 1.9, 0.55, 2.2, darkMat, 0, 1.02, -0.4);
    TB("kingpinPlate", 1.6, 0.1, 1.8, darkMat, 0, 1.33, 0);
    const pin = MeshBuilder.CreateCylinder("kingpin", { diameter: 0.14, height: 0.3, tessellation: 8 }, scene);
    pin.material = darkMat; pin.position.set(0, 1.18, 0); pin.parent = root;
    // landing gear (1.6 m behind the kingpin): outer sleeves stay fixed on frame,
    // telescoping inner legs + steel shoes animate smoothly down to ground on uncouple (`T`)!
    const lgNode = new TransformNode("trailerLandingGear", scene);
    lgNode.parent = root;
    lgNode.position.y = 0.36; // retracted road clearance while coupled
    this.landingGearNode = lgNode;

    for (const sx of [-0.7, 0.7]) {
      TB("landingLeg", 0.16, 0.78, 0.16, darkMat, sx, 0.56, -1.6);
      const inner = MeshBuilder.CreateBox("landingInner", { width: 0.11, height: 0.54, depth: 0.11 }, scene);
      inner.material = aluMat; inner.position.set(sx, 0.28, -1.6); inner.parent = lgNode; inner.receiveShadows = true;
      const foot = MeshBuilder.CreateBox("landingFoot", { width: 0.36, height: 0.09, depth: 0.36 }, scene);
      foot.material = darkMat; foot.position.set(sx, 0.045, -1.6); foot.parent = lgNode; foot.receiveShadows = true;
    }
    const landingShaft = MeshBuilder.CreateCylinder("landingShaft", { diameter: 0.09, height: 1.5, tessellation: 8 }, scene);
    landingShaft.material = aluMat; landingShaft.rotation.z = Math.PI / 2; landingShaft.position.set(0, 0.68, -1.6); landingShaft.parent = root;
    TB("landingGearbox", 0.3, 0.28, 0.24, darkMat, 0.85, 0.68, -1.6);
    TB("landingCrank", 0.06, 0.06, 0.4, aluMat, 1.05, 0.68, -1.35, 0, 0.6, 0);
    // spare wheel slung under the rear frame
    const spare = MeshBuilder.CreateCylinder("spareTyre", { diameter: 1.0, height: 0.28, tessellation: 16 }, scene);
    spare.material = darkMat; spare.position.set(0, 0.52, -4.6); spare.parent = root;
    // tri-axle bogie at -6.10 / -7.40 / -8.70 (midpoint -7.40 = the
    // physics kingpin->axle reference). Same Ø1.05 wheel build as the
    // tractor: tread texture, sidewall rings, recessed steel rim,
    // hub + 8 lug nuts on the outer face.
    let trwIdx = 0;
    const makeWheel = (x: number, z: number) => {
      const mount = new TransformNode(`trailerWheelMount_${trwIdx}`, scene);
      mount.position.set(x, 0.525, z);
      mount.parent = root;
      const spin = this.wheelFactory.spawn(scene, x < 0 ? -1 : 1, `tl_${trwIdx++}`);
      spin.parent = mount;
      this.trailerWheelMounts.push(mount);
      this.trailerSpinners.push(spin);
    };
    makeWheel(-1.05, -6.1); makeWheel(1.05, -6.1);
    makeWheel(-1.05, -7.4); makeWheel(1.05, -7.4);
    makeWheel(-1.05, -8.7); makeWheel(1.05, -8.7);
    const contactT = MeshBuilder.CreatePlane("trailerContactShadow", { width: 3.7, height: 13.6 }, scene);
    contactT.material = this.contactShadowMat;
    contactT.rotation.x = Math.PI / 2;
    contactT.position.set(0, -0.108, -5.6);
    contactT.parent = root;
    contactT.isPickable = false;
  }


  setGroundHeightProvider(fn: (x: number, z: number) => number) {
    this.groundHeightFn = fn;
    this.physics.setPose(this.physics.x, this.physics.z, this.physics.yaw, fn, !this.physics.coupled);
    this.lastSnap = this.physics.getSnapshot();
    this.syncStateFromPhysics(this.lastSnap);
    this.syncMeshes();
  }

  setPose(x: number, z: number, yaw: number, keepUncoupled = false) {
    this.physics.setPose(x, z, yaw, this.groundHeightFn, keepUncoupled);
    this.lastSnap = this.physics.getSnapshot();
    this.syncStateFromPhysics(this.lastSnap);
    this.syncMeshes();
  }

  setCargoMassTonnes(tonnes: number) {
    this.physics.setCargoMassTonnes(tonnes);
    this.lastSnap = this.physics.getSnapshot();
  }

  setTransmissionMode(mode: TransmissionMode) {
    this.physics.setTransmissionMode(mode);
    this.lastSnap = this.physics.getSnapshot();
  }

  toggleTransmissionMode(): TransmissionMode {
    const mode = this.physics.toggleTransmissionMode();
    this.lastSnap = this.physics.getSnapshot();
    return mode;
  }

  shiftUp(): boolean { return this.physics.shiftUp(); }
  shiftDown(): boolean { return this.physics.shiftDown(); }
  retarderUp(): 0 | 1 | 2 | 3 { return this.physics.retarderUp(); }
  retarderDown(): 0 | 1 | 2 | 3 { return this.physics.retarderDown(); }
  setRetarderStage(s: 0 | 1 | 2 | 3): void { this.physics.setRetarderStage(s); this.lastSnap = this.physics.getSnapshot(); }
  toggleCruise(): boolean { const r = this.physics.toggleCruise(); this.lastSnap = this.physics.getSnapshot(); return r; }
  adjustCruise(deltaKmh: number): number { const r = this.physics.adjustCruise(deltaKmh); this.lastSnap = this.physics.getSnapshot(); return r; }
  toggleBlinker(side: "left" | "right" | "hazard"): BlinkerState {
    const b = this.physics.toggleBlinker(side);
    this.lastSnap = this.physics.getSnapshot();
    this.updateLightsAndSignals(0);
    return b;
  }
  toggleLights(): boolean {
    const on = this.physics.toggleLights();
    this.lastSnap = this.physics.getSnapshot();
    this.updateLightsAndSignals(0);
    return on;
  }
  toggleCoupling(): CouplingActionResult {
    const res = this.physics.toggleCoupling();
    this.lastSnap = this.physics.getSnapshot();
    this.syncStateFromPhysics(this.lastSnap);
    this.syncMeshes();
    return res;
  }

  private syncStateFromPhysics(s: PhysicsSnapshot) {
    this.x = s.x;
    this.y = s.y;
    this.z = s.z;
    this.yaw = s.yaw;
    this.pitch = s.pitch;
    this.roll = s.roll;
    this.trailerX = s.trailerX;
    this.trailerY = s.trailerY;
    this.trailerZ = s.trailerZ;
    this.trailerYaw = s.trailerYaw;
    this.trailerPitch = s.trailerPitch;
    this.trailerRoll = s.trailerRoll;
    this.trailerSpeed = s.trailerSpeed;
    this.steerAngle = s.steerAngle;
    this.wheelSpin = s.wheelSpin;
    this.trailerWheelSpin = s.trailerWheelSpin;
    this.offroad = s.offroad;
    this.wrongWay = s.wrongWay;
    this.hitSomething = s.hitSomething;
    this.lastImpactKmh = s.impactKmh;
    this.knockedConeFlag = s.propHits.length > 0;
  }

  update(dt: number, input: DriveInput, opts: {
    offroad: boolean; wrongWay: boolean;
    colliders?: Collider[]; cones?: ConeProp[];
    obstacles?: readonly Obb2D[];
    dynamicProps?: readonly DynamicPropCollider[];
    onPropHit?: (hit: PropHitEvent) => void;
    onKnockCone?: (c: ConeProp, x: number, z: number) => void;
    getGroundHeight?: (x: number, z: number) => number;
  }): PhysicsSnapshot {
    if (opts.getGroundHeight) this.groundHeightFn = opts.getGroundHeight;

    // Fallback: if caller passed only legacy circular colliders, convert to OBBs
    let obstacles = opts.obstacles;
    if (!obstacles && opts.colliders && opts.colliders.length > 0) {
      obstacles = opts.colliders.map((c) => ({
        cx: c.x, cz: c.z, halfW: c.r, halfL: c.r, yaw: 0, kind: "building" as const, label: c.label,
      }));
    }

    const snap = this.physics.step(
      dt,
      {
        throttle: input.throttle,
        brake: input.brake,
        steer: input.steer,
        handbrake: input.handbrake,
        steerIsDigital: input.steerIsDigital,
      },
      {
        offroad: opts.offroad,
        wrongWay: opts.wrongWay,
        getGroundHeight: this.groundHeightFn,
        obstacles,
        dynamicProps: opts.dynamicProps,
      },
    );

    // Forward dynamic prop hits to World (real Havok rigid body impulses!)
    if (snap.propHits.length > 0) {
      for (const hit of snap.propHits) {
        if (opts.onPropHit) {
          opts.onPropHit(hit);
        } else if (opts.cones && opts.onKnockCone) {
          const cone = opts.cones.find((c) => c.id === hit.id);
          if (cone) opts.onKnockCone(cone, this.x, this.z);
        }
      }
    }

    this.lastSnap = snap;
    this.syncStateFromPhysics(snap);
    this.syncMeshes();
    this.updateLightsAndSignals(input.brake);
    return snap;
  }

  private syncMeshes() {
    const p = this.physics;
    this.tractorRoot.position.set(p.x, p.y + 0.12, p.z);
    // Babylon LH Euler order Y-X-Z: yaw around Y, -pitch around local X tilts nose UP on uphill, +roll leans roof toward -X
    this.tractorRoot.rotation.set(-p.pitch, p.yaw, p.roll);

    // Independent Cab Air-Ride secondary suspension relative to tractor chassis
    this.bodyRollNode.rotation.set(0, 0, 0);
    if (this.cabAirRideNode) {
      this.cabAirRideNode.position.set(0, p.cabHeaveY, 0);
      this.cabAirRideNode.rotation.set(-p.cabPitch, 0, p.cabRoll);
    }

    // Per-wheel vertical suspension hub articulation + steering + rolling spin (all 6 tractor wheels)
    for (let i = 0; i < this.tractorWheelMounts.length; i++) {
      const st = p.tractorWheels[i];
      if (st) this.tractorWheelMounts[i].position.y = 0.525 + st.hubOffsetY;
    }
    for (const piv of this.frontWheelPivots) piv.rotation.y = p.steerAngle;
    if (this.steeringSpin) this.steeringSpin.rotation.z = -p.steerAngle * 2.4;
    for (const s of this.wheelSpinners) s.rotation.x = p.wheelSpin;

    // Independent Trailer 3D pose (anchored at world kingpin whether coupled or parked on landing gear!)
    this.trailerRoot.position.set(p.trailerKingpinX, p.trailerY + 0.12, p.trailerKingpinZ);
    this.trailerRoot.rotation.set(-p.trailerPitch, p.trailerYaw, p.trailerRoll);

    // Animated telescoping landing gear legs (retracted +0.36 coupled -> extended -0.11 flush on road uncoupled)
    if (this.landingGearNode) {
      this.landingGearNode.position.y = 0.36 - p.landingGearDeploy * 0.47;
    }

    // Per-wheel vertical suspension hub articulation + spin (all 6 trailer wheels)
    for (let i = 0; i < this.trailerWheelMounts.length; i++) {
      const st = p.trailerWheels[i];
      if (st) this.trailerWheelMounts[i].position.y = 0.525 + st.hubOffsetY;
    }
    for (const s of this.trailerSpinners) s.rotation.x = p.trailerWheelSpin;
  }

  setCabVisible(v: boolean) {
    this.cabGroup.setEnabled(v);
    // On Medium/High the simplified interior seats/dash stay enabled behind the glass in chase view,
    // while cabInteriorFrame (A-pillars + header) is shown ONLY in cab camera view.
    this.cabInterior?.setEnabled(!v || USE_SURFACE_DETAIL);
    this.cabInteriorFrame?.setEnabled(!v);
  }

  /** Brake-light glow driven by real brake / retarder input (0..1); trailer lights go dark when uncoupled! */
  setBrakeGlow(k: number) {
    const p = this.physics;
    const retarderBrake = p.drivetrain.retarderStage >= 2 && Math.abs(p.speed) > 2 ? 0.55 : 0;
    const amt = Math.max(0, Math.min(1, Math.max(k, retarderBrake)));
    const lightsBoost = p.lightsOn ? 0.45 : 0;

    for (const b of this.brakeLightMats) {
      if (b.isTrailer && !p.coupled) {
        b.mat.emissiveColor = new Color3(0.04, 0.01, 0.01);
      } else {
        b.mat.emissiveColor = b.base.scale(1 + lightsBoost).add(new Color3(2.0, 0.16, 0.06).scale(amt));
      }
    }
    const trailerGlowOn = p.coupled && amt > 0.04;
    if (this.brakeGlowMat) this.brakeGlowMat.alpha = trailerGlowOn ? 0.72 + 0.22 * amt : 0;
    for (const g of this.brakeGlowMeshes) {
      g.setEnabled(trailerGlowOn);
      const sc = 0.82 + 0.26 * amt;
      g.scaling.set(sc, sc, sc);
    }
  }

  /** Update left/right/hazard turn signals, marker lights & headlights (`L` key). */
  updateLightsAndSignals(brakeAmt = 0) {
    const p = this.physics;
    const leftLit = p.blinkerFlashOn && (p.blinker === "left" || p.blinker === "hazard");
    const rightLit = p.blinkerFlashOn && (p.blinker === "right" || p.blinker === "hazard");

    const baseAmber = p.lightsOn ? new Color3(0.42, 0.22, 0.03) : new Color3(0.24, 0.12, 0.015);
    const brightAmber = new Color3(1.95, 1.02, 0.08);
    const darkAmber = new Color3(0.05, 0.03, 0.005);

    this.amberLeftMat.emissiveColor = leftLit ? brightAmber : baseAmber;
    this.amberRightMat.emissiveColor = rightLit ? brightAmber : baseAmber;

    if (p.coupled) {
      this.trailerAmberLeftMat.emissiveColor = leftLit ? brightAmber : baseAmber;
      this.trailerAmberRightMat.emissiveColor = rightLit ? brightAmber : baseAmber;
    } else {
      this.trailerAmberLeftMat.emissiveColor = darkAmber;
      this.trailerAmberRightMat.emissiveColor = darkAmber;
    }

    for (const g of this.blinkerLeftGlows) g.setEnabled(leftLit);
    for (const g of this.blinkerRightGlows) g.setEnabled(rightLit);
    for (const g of this.trailerBlinkerLeftGlows) g.setEnabled(p.coupled && leftLit);
    for (const g of this.trailerBlinkerRightGlows) g.setEnabled(p.coupled && rightLit);

    // Headlight toggle (`L` key): crisp bright low-beam emissive vs warm DRL
    if (this.headLightMat) {
      this.headLightMat.emissiveColor = p.lightsOn
        ? new Color3(1.55, 1.45, 1.12)
        : this.headLightBase;
    }

    if (brakeAmt >= 0) this.setBrakeGlow(brakeAmt);
  }

  /** Legacy compatibility wrapper (blinker state is now driven by `[`/`]`/`X` in VehiclePhysics). */
  setIndicator(_steer: number) {
    this.updateLightsAndSignals(-1);
  }

  telemetry(): TruckTelemetry {
    const s = this.physics.getSnapshot();
    return {
      speed: s.speed,
      speedKmh: s.speedKmh,
      rpm: s.rpm,
      gear: s.gear,
      gearIndex: s.gearIndex,
      transmissionMode: s.transmissionMode,
      turboBar: s.turboBar,
      airPressureBar: s.airPressureBar,
      lowAirWarning: s.lowAirWarning,
      retarderStage: s.retarderStage,
      cruiseEnabled: s.cruiseEnabled,
      cruiseTargetKmh: s.cruiseTargetKmh,
      handbrake: s.handbrake,
      coupled: s.coupled,
      landingGearDeploy: s.landingGearDeploy,
      cargoMassTonnes: s.cargoMassTonnes,
      totalMassTonnes: s.totalMassTonnes,
      blinker: s.blinker,
      blinkerFlashOn: s.blinkerFlashOn,
      lightsOn: s.lightsOn,
      steeringAngle: s.steerAngle,
      heading: s.yaw,
      pitch: s.pitch,
      roll: s.roll,
      cabHeaveY: s.cabHeaveY,
      cabPitch: s.cabPitch,
      cabRoll: s.cabRoll,
      trailerHeading: s.trailerYaw,
      x: s.x,
      z: s.z,
      trailerX: s.trailerX,
      trailerZ: s.trailerZ,
      offroad: s.offroad,
      wrongWay: s.wrongWay,
      jackknife: s.jackknifeRad,
      jackknifeWarning: s.jackknifeWarning,
      hitSomething: s.hitSomething,
      glancingScrape: s.glancingScrape,
      knockedCone: this.knockedConeFlag,
      impactKmh: s.impactKmh,
      couplingStatus: s.couplingStatus,
    };
  }
}
